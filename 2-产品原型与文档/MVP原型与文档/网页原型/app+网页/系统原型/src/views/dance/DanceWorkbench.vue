<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import * as THREE from 'three'
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js'
import { toast, startSkeletonPreview } from '../../lib/proto'
import { MUSIC_LIBRARY } from '../../lib/musicLibraryStore'
import { buildBeatGrid } from '../../lib/beatGrid'
import { findDance } from '../../lib/danceStore'
import { publishExecutionResult, availableResults, currentResult, versionNum, resultLabel, METHOD_LABELS } from '../../lib/executionStore'

const router = useRouter()
const root = ref(null)

// 嵌套编辑模式：从节目编排页"＋新建舞蹈"/卡片"✎ 编辑"点进来时会传 danceId + embedded=true——
// 这时顶部多一条返回条，保存时除了原有的"确认保存"提示，还要把名称/时长写回 danceStore 那条真实记录，
// 这样节目编排页的舞蹈库列表和已拖到轨道上的块（时长联动）才能看到这次编辑的结果。
// 独立路由 /dance/:id 打开时（DanceEdit.vue 目前没传 props）danceId 为空，行为跟改动前完全一样。
const props = defineProps({
  danceId: { type: String, default: '' },
  embedded: { type: Boolean, default: false },
})
const emit = defineEmits(['close'])
const BACKEND = 'http://localhost:8010'
const ASSET_BASE = BACKEND + '/bvh'

let cleanupFns = []

// ---- 右侧：动作序列摘要（由时间轴逻辑同步） ----
const actionCount = ref(0)
const totalDur = ref(0)
const danceSpaceRequirement = computed(() => {
  const rec = props.danceId ? findDance(props.danceId) : null
  if (rec?.spaceRequirement) return rec.spaceRequirement
  // 原型阶段按动作序列的空间标签生成示意结果；真实接入后替换为轨迹包络计算。
  const count = actionCount.value || rec?.actions?.length || 0
  return {
    length: count >= 6 ? 2.8 : count >= 3 ? 2.5 : 2.2,
    width: count >= 6 ? 2.4 : count >= 3 ? 2.1 : 1.8,
    height: count >= 6 ? 2.2 : 2.0,
    status: count ? 'estimated' : 'pending',
  }
})

// ---- 顶部：序列名称（左上角可编辑）+ 保存 ----
// "编排" tab 撤掉了，序列名称从那里搬到这，紧挨着保存动作放在一起。命名这一步放在"舞蹈库"新建的时候
// 一次性问清楚，这里的保存就不用再弹窗改名——只显示一眼基础信息，用户确认一下就存，不打断操作。
const seqNameModel = ref('')
if (props.danceId) {
  const rec = findDance(props.danceId)
  if (rec && rec.name) seqNameModel.value = rec.name
}
const showSaveModal = ref(false)
// 名字左边给一个"当前存档状态"的小标——改了名字就算有未保存的改动，点了保存才变回已保存。
// 时间轴/重定向/训练这些命令式代码里的改动太多太散，没法逐个精确追踪"脏了没"，这里只用改名字
// 做一个够用的代理信号，不是真的监听了每一处修改。
const isSaved = ref(false)
watch(seqNameModel, () => { isSaved.value = false })
function doSave() {
  showSaveModal.value = true
}
function confirmSaveModal() {
  showSaveModal.value = false
  isSaved.value = true
  if (props.danceId) {
    const rec = findDance(props.danceId)
    if (rec) {
      rec.name = seqNameModel.value.trim() || rec.name
      rec.spaceRequirement = { ...danceSpaceRequirement.value }
      // 时间轴这套动作序列目前是纯前端 mock 状态，不会按 danceId 预加载"这支舞蹈原本已经编排
      // 到哪了"——编辑一支已经产出、已有真实时长的老舞蹈，进来时序列是空的很正常。这里只在这次
      // 编辑真的往序列里加过动作（totalDur>0）时才回写时长，避免空序列保存把老舞蹈的时长清零。
      if (totalDur.value > 0) rec.duration = totalDur.value
      // 音乐片段（含串烧）一并存回舞蹈记录。没进过音乐轨道、也没有旧数据时就是空数组，不会把老舞蹈预置的音乐清掉。
      if (root.value && root.value.__getMusicClips) rec.musicClips = root.value.__getMusicClips()
    }
  }
  toast('已保存：' + (seqNameModel.value.trim() || '未命名序列'))
}

// 真机测试只在 App 端进行，网页工作台到"处理与审核"为止。
const rightTabs = [
  { key: 'pool', label: '动作库' },
  { key: 'retarget', label: '重定向' },
  { key: 'train', label: '处理 · 仿真' },
]
const activeRightTab = ref('pool')
watch(activeRightTab, (tab) => {
  if (tab !== 'train') return
  nextTick(drawTrainCurve)
  if (!focusedSimRunId.value && simRuns.value.length) nextTick(() => focusSimRun(simRuns.value[simRuns.value.length - 1].id))
})

// ---- 右侧：重定向 ----
const robotModels = {
  G1: { label: '宇树 G1', color: '#f5a623', note: '全尺寸通用型 · 身高约127cm · 适配舞蹈/巡检/播报类动作' },
  H2: { label: 'H2 全尺寸型', color: '#5b9bff', note: '更高大更强力 · 身高约180cm · 适合大幅度舞台动作与负重表演' },
  R1: { label: 'R1 轻量型', color: '#3ddc84', note: '轻量互动型 · 身高约95cm · 适合近距离观众互动场景' },
}
const retargetModel = ref('G1')
const retargeting = ref(false)
const retargeted = ref(false)
const retargetCanvas = ref(null)
let retargetSkelStop = null
let runIdSeq = Date.now()
const historyKey = 'performance-processing-history-' + props.danceId
let savedHistory = {}
try { savedHistory = JSON.parse(localStorage.getItem(historyKey) || '{}') } catch { /* 保留原型可打开 */ }
// 编排版本取处理历史与已有结果里的最大值。
const sourceRevision = ref(Math.max(savedHistory.sourceRevision || 1, ...availableResults(props.danceId).map(r => r.sourceRevision || 1), ...(savedHistory.trainRuns || []).map(t => t.sourceRevision || 1)))
const processingMethod = ref('reinforcement')
// 动作跟踪不逐支训练，统一用通用跟踪策略；这里只作为结果的来源说明，不提供选项。
const TRACKING_POLICY = '通用跟踪策略'
const publishedResults = computed(() => availableResults(props.danceId))
// 版本历史：重定向/训练/仿真各自的每一次结果都追加进这三个数组，不再是"跑一次盖一次"的单值。
// 仿真跑之前用 selectedTrainRunId 选"基于哪次训练结果（或不训练）"，重定向机型直接复用上面已有的
// retargetModel/robotModels（切换机型不再清空下游历史，只影响接下来新跑的训练/仿真挂在哪个机型名下）。
const retargetRuns = ref(savedHistory.retargetRuns || [])
const trainRuns = ref(savedHistory.trainRuns || [])
const simRuns = ref(savedHistory.simRuns || [])
const selectedTrainRunId = ref(null) // 某个 trainRun.id，决定下一次仿真基于哪次训练结果——必须先训练，不再支持跳过训练直接仿真
const focusedSimRunId = ref(null)
watch([retargetRuns, trainRuns, simRuns, sourceRevision], () => {
  localStorage.setItem(historyKey, JSON.stringify({ retargetRuns: retargetRuns.value, trainRuns: trainRuns.value, simRuns: simRuns.value, sourceRevision: sourceRevision.value }))
}, { deep: true })

// 示例舞蹈已有可部署结果但本机没有处理历史时，补一份对应的示例历史，演示两条路径各自走完的样子。
if (!trainRuns.value.length && !simRuns.value.length && publishedResults.value.length) {
  publishedResults.value.forEach(r => {
    const rm = robotModels[r.robotModel] || robotModels.G1
    const err = r.method === 'reinforcement' ? 1.9 : 2.6
    const trainId = ++runIdSeq
    trainRuns.value.push({ id: trainId, retargetModel: r.robotModel, method: r.method, modelLabel: r.policy, passed: true, finalError: err, sourceRevision: r.sourceRevision, duration: r.duration, resultText: '示例历史' })
    simRuns.value.push({
      id: ++runIdSeq, trainRunId: trainId, retargetModel: r.robotModel, method: r.method, policy: r.policy, duration: r.duration, sourceRevision: r.sourceRevision,
      color: rm.color, deviation: err, passed: true, mode: 'server', modeLabel: '服务器仿真 · 固定机位回传（正面）',
      resultText: `示例历史：${METHOD_LABELS[r.method]} · ${r.policy} · 跟踪偏差 ${err.toFixed(1)}cm`,
      label: METHOD_LABELS[r.method] + ' · ' + r.policy + ' · ' + rm.label, approved: true, resultId: r.id, resultVersion: r.version,
    })
  })
}

function selectRetargetModel(k) {
  retargetModel.value = k
}
function runRetarget() {
  if (!actionCount.value || retargeting.value) return
  retargeting.value = true
  setTimeout(() => {
    retargeting.value = false
    retargeted.value = true
    const dance = findDance(props.danceId); if (dance && !availableResults(dance.id).length) dance.status = '重定向'
    const rm = robotModels[retargetModel.value]
    retargetRuns.value.push({ id: ++runIdSeq, model: retargetModel.value, label: rm.label, color: rm.color })
    requestAnimationFrame(() => {
      if (retargetSkelStop) retargetSkelStop()
      if (retargetCanvas.value) retargetSkelStop = startSkeletonPreview(retargetCanvas.value, { color: rm.color })
    })
    toast('已按 ' + rm.label + ' 生成重定向预览')
  }, 700)
}

// ---- 右侧：训练 ----
const trainModels = [
  { key: 'beyondmimic', label: 'BeyondMimic', note: '基于物理仿真的动作跟踪 RL，收敛快、适合舞蹈类周期性动作' },
  { key: 'phc', label: 'PHC', note: 'Perpetual Humanoid Control · 更强的长序列稳定性，适合长节目/多次过渡' },
  { key: 'omnih2o', label: 'OmniH2O', note: '人体到人形全身控制迁移，适合大幅度、非周期性动作' },
]
const trainModel = ref('beyondmimic')
const domainOptions = ['低（质量±5% / 摩擦±5%）', '中（质量±15% / 摩擦±15% / 传感器噪声）', '高（质量±30% / 摩擦±30% / 电机延迟扰动）']
const domainRand = ref(domainOptions[1])
const trainEstimate = computed(() => ({ [domainOptions[0]]: '约 4-6 分钟', [domainOptions[1]]: '约 6-9 分钟', [domainOptions[2]]: '约 9-14 分钟' }[domainRand.value]))
const trainAttempt = ref(0)
const training = ref(false)
const trainDone = ref(false)
const trainPassed = ref(false)
const trainPct = ref(0)
const trainResultText = ref('')
let trainTimer = null

const TRAIN_TOTAL_STEPS = 24
const TRAIN_PASS_THRESHOLD = 5 // cm，跟踪误差需低于此值才判定收敛
const trainStep = ref(0)
const trainCurve = ref([]) // 各步的跟踪误差(cm)，用于绘制实时训练曲线
const trainCurveCanvas = ref(null)
const trainCurrentError = computed(() => trainCurve.value.length ? trainCurve.value[trainCurve.value.length - 1] : null)
const trainFinalError = ref(null) // 训练完成时的最终跟踪误差，供仿真环节复用

function drawTrainCurve() {
  const canvas = trainCurveCanvas.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  const dpr = window.devicePixelRatio || 1
  const w = canvas.clientWidth || 240, h = canvas.clientHeight || 90
  canvas.width = w * dpr; canvas.height = h * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  const yMax = 26 // cm，图表纵轴上限
  const padL = 26, padR = 6, padT = 8, padB = 16
  const plotW = w - padL - padR, plotH = h - padT - padB
  const yOf = (v) => padT + (1 - Math.min(v, yMax) / yMax) * plotH

  // 判定阈值参考线
  ctx.strokeStyle = 'rgba(245,166,35,.45)'
  ctx.setLineDash([3, 3])
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(padL, yOf(TRAIN_PASS_THRESHOLD))
  ctx.lineTo(w - padR, yOf(TRAIN_PASS_THRESHOLD))
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = '#90a49c'
  ctx.font = '9px sans-serif'
  ctx.fillText(TRAIN_PASS_THRESHOLD + 'cm', 2, yOf(TRAIN_PASS_THRESHOLD) + 3)

  const pts = trainCurve.value
  if (pts.length > 1) {
    const lineColor = trainDone.value ? (trainPassed.value ? '#3ddc84' : '#f5a623') : '#2dd6c4'
    ctx.strokeStyle = lineColor
    ctx.lineWidth = 1.6
    ctx.beginPath()
    pts.forEach((v, i) => {
      const x = padL + (i / (TRAIN_TOTAL_STEPS - 1)) * plotW
      const y = yOf(v)
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
    })
    ctx.stroke()
    const lastX = padL + ((pts.length - 1) / (TRAIN_TOTAL_STEPS - 1)) * plotW
    ctx.fillStyle = lineColor
    ctx.beginPath()
    ctx.arc(lastX, yOf(pts[pts.length - 1]), 2.6, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.strokeStyle = '#dde9e5'
  ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(padL, padT); ctx.lineTo(padL, h - padB); ctx.lineTo(w - padR, h - padB); ctx.stroke()
}

// ---- 双处理路径：强化训练 / 动作跟踪 ----
// 两条路径共用同一个重定向输入，各自处理、仿真、人工确认、产出结果，互不覆盖。
const PROCESS_METHODS = [
  { key: 'reinforcement', label: '强化训练', brief: '逐支训练专属策略，耗时较长，抗扰动更强。' },
  { key: 'tracking', label: '动作跟踪', brief: '无需训练，直接仿真重定向结果。' },
]
const processBusy = computed(() => training.value || simRunning.value)
const methodBrief = computed(() => PROCESS_METHODS.find(m => m.key === processingMethod.value).brief)

// 当前机型下某条路径走到哪一步：处理 → 仿真 → 人工确认 → 可部署结果。
function laneState(method) {
  const model = retargetModel.value
  const runs = trainRuns.value.filter(t => t.method === method && t.retargetModel === model)
  const ids = new Set(runs.map(t => t.id))
  const sims = simRuns.value.filter(s => ids.has(s.trainRunId))
  const result = currentResult(props.danceId, method, model)
  const running = method === 'reinforcement' && training.value
  const simming = simRunning.value && ids.has(selectedTrainRunId.value)
  const sim = sims[sims.length - 1] || null
  let label = '未开始', tone = 'todo'
  if (running) { label = '处理中'; tone = 'running' }
  else if (simming) { label = '仿真中'; tone = 'running' }
  else if (sim && sim.approved === null && !isStaleSim(sim)) { label = '待确认'; tone = 'pending' }
  else if (result) { label = '已通过 · ' + result.version + (isStale(result) ? ' · 旧编排' : ''); tone = 'ok' }
  else if (sim && sim.approved === false) { label = '未通过'; tone = 'bad' }
  else if (runs.length) { label = runs.some(t => t.passed) ? '待仿真' : '未收敛'; tone = runs.some(t => t.passed) ? 'pending' : 'warn' }
  return { label, tone, runs, sims, sim, result }
}
const lanes = computed(() => Object.fromEntries(PROCESS_METHODS.map(m => [m.key, laneState(m.key)])))
const laneTrainRuns = computed(() => lanes.value[processingMethod.value].runs)
// 切换路径或机型时，"用于仿真的处理结果"跟着换到这条路径最新的一条。
function syncLaneSelection() {
  const runs = laneTrainRuns.value
  if (!runs.some(t => t.id === selectedTrainRunId.value)) selectedTrainRunId.value = runs.length ? runs[runs.length - 1].id : null
}
watch([processingMethod, retargetModel], syncLaneSelection)

// 当前组合（处理方式 + 机型）只看最新一次仿真和当前结果；基于旧编排的未确认仿真已过期。
function isStale(r) { return (r.sourceRevision || 1) < sourceRevision.value }
function isStaleSim(sim) { return sim.approved !== true && isStale(sim) }
const laneSim = computed(() => lanes.value[processingMethod.value].sim)
const laneResult = computed(() => lanes.value[processingMethod.value].result)
const laneTitle = computed(() => `${METHOD_LABELS[processingMethod.value]} · ${retargetModel.value} · ${laneResult.value ? '当前 ' + laneResult.value.version : '暂无结果'}`)
// 当前结果对应的仿真，以及尚未通过的最新仿真；两行各自预览。
const resultSim = computed(() => laneResult.value && lanes.value[processingMethod.value].sims.find(s => s.approved === true && s.resultId === laneResult.value.id) || null)
const pendingSim = computed(() => laneSim.value && laneSim.value.approved !== true ? laneSim.value : null)
// 基于旧编排、未确认的仿真已过期，不显示为一行，只给一句提示。
const pendingExpired = computed(() => !!pendingSim.value && pendingSim.value.approved === null && isStaleSim(pendingSim.value))
// 编排改过、当前组合的结果或仿真属于旧编排时，在步骤顶部提示回到重定向。
const staleNotice = computed(() => (!!laneResult.value && isStale(laneResult.value)) || pendingExpired.value)
function previewSim(sim) {
  if (!sim) return
  focusSimRun(sim.id)
  if (sim.mode === 'local') openLocalSimModal()
  else focusedPreview.value = 'sim'
}
function reviewLaneSim(ok) {
  if (!pendingSim.value) return
  focusSimRun(pendingSim.value.id)
  if (ok) approveSim()
  else rejectSim()
}

// 动作跟踪：不训练、不配参数，直接基于当前重定向结果提交仿真；只记一条"跟踪输入"，供仿真和结果追溯。
function runTracking(input) {
  const run = { ...input, id: ++runIdSeq, modelLabel: TRACKING_POLICY, passed: true, finalError: 2.2 + Math.random() * 0.9, resultText: '直接跟踪重定向轨迹（无需训练）' }
  trainRuns.value.push(run); selectedTrainRunId.value = run.id
  runSim()
}

function runTrain() {
  if (!retargeted.value || processBusy.value) return
  const sourceSnapshot = JSON.parse(JSON.stringify({ ...findDance(props.danceId), actions: root.value?.__getActions?.() || [], musicClips: root.value?.__getMusicClips?.() || [], duration: totalDur.value }))
  const input = { retargetModel: retargetModel.value, method: processingMethod.value, model: trainModel.value, domainRand: domainRand.value, sourceRevision: sourceRevision.value, sourceSnapshot, duration: totalDur.value || findDance(props.danceId)?.duration || 0 }
  if (!retargetRuns.value.some(r => r.model === input.retargetModel)) { toast('请先为当前机型生成重定向结果'); return }
  if (input.method === 'tracking') { runTracking(input); return }
  trainAttempt.value++
  const willPass = trainAttempt.value > 1
  training.value = true
  trainDone.value = false
  trainPct.value = 0
  trainStep.value = 0
  trainCurve.value = []
  const startErr = 22 + Math.random() * 4
  const targetErr = willPass ? 1.6 + Math.random() * 0.8 : 8.6 + Math.random() * 1.4
  clearInterval(trainTimer)
  trainTimer = setInterval(() => {
    trainStep.value++
    const t = trainStep.value / TRAIN_TOTAL_STEPS
    const decay = Math.exp(-3.2 * t)
    const noise = (Math.random() - 0.5) * 0.5 * (1 - t)
    const err = Math.max(0.8, targetErr + (startErr - targetErr) * decay + noise)
    trainCurve.value = [...trainCurve.value, err]
    trainPct.value = Math.min(100, Math.round(trainStep.value / TRAIN_TOTAL_STEPS * 100))
    requestAnimationFrame(drawTrainCurve)
    if (trainStep.value >= TRAIN_TOTAL_STEPS) {
      clearInterval(trainTimer)
      training.value = false
      trainDone.value = true
      trainPassed.value = willPass
      const finalErrNum = trainCurve.value[trainCurve.value.length - 1]
      trainFinalError.value = finalErrNum
      const finalErr = finalErrNum.toFixed(1)
      const modelLabel = trainModels.find(m => m.key === input.model).label
      trainResultText.value = trainPassed.value
        ? `${modelLabel} 收敛通过 · 跟踪误差 ${finalErr}cm · 抗扰动 18/20 次保持平衡`
        : `${modelLabel} 跟踪误差偏大（${finalErr}cm）未完全收敛，建议调高域随机化强度后重新训练`
      // 每次训练完成都是新的一条历史记录，不覆盖之前跑过的训练结果；刚跑完的这条自动被选中，
      // 作为接下来仿真的依据。
      const newTrainRun = {
        ...input, id: ++runIdSeq, modelLabel,
        domainRand: input.domainRand, passed: trainPassed.value, finalError: finalErrNum, resultText: trainResultText.value,
      }
      trainRuns.value.push(newTrainRun)
      // 保留被引用的历史结果，不按数量删除。
      selectedTrainRunId.value = newTrainRun.id
      requestAnimationFrame(drawTrainCurve)
      toast(trainPassed.value ? '训练收敛通过' : '训练效果不理想，建议重试')
      // 训练完成即按当前仿真方式自动提交仿真，与动作跟踪一致；结果在"预览仿真"里查看。
      runSim()
    }
  }, 140)
}
cleanupFns.push(() => clearInterval(trainTimer))

// ---- 右侧：仿真（结果与训练环节联动：用了训练策略就复用训练的跟踪误差，没训练就是未优化的原始重定向轨迹）----
// 仿真给回的东西怎么看，二选一；两种方式都在训练完成（或动作跟踪点"开始仿真"）后自动提交：
// 'server' 服务器仿真：借用系统服务器的算力去跑，跑完只回传一段固定机位（正面）的视频，不能拖动换角度。
// 'local'  本地实时仿真：借用用户自己电脑的算力实时渲染，可以自由拖动机位看，跑完弹出大屏；
//          对本地机器有性能要求，能不能用由用户自己对照下面的推荐配置判断。
const simMode = ref('server')
const RECOMMENDED_PC_SPEC = 'CPU i7/R7 及以上、独立显卡 RTX 3060 及以上（显存 ≥8GB）、内存 ≥16GB、Chrome/Edge 最新版且开启硬件加速——达不到建议用「服务器仿真」，实时拖动会明显卡顿。'
const simRunning = ref(false)
const simPct = ref(0)
let simTimer = null
const simDone = ref(false)
const simCanvas = ref(null)
const simResultText = ref('')
const simDeviation = ref(null)
const simPassed = computed(() => simDeviation.value !== null && simDeviation.value < TRAIN_PASS_THRESHOLD)
let simSkelStop = null
syncLaneSelection() // laneState 会读 simRunning，等它定义之后再做首次同步

// 本地实时仿真出结果后不是灌进右边那个小预览格了事，是直接弹一个大屏播放层——用户选的就是"能像
// 3D 场景一样拖动看"，小格子里拖不出体验，所以这种模式要单开一个大画布。服务器仿真回传的是固定
// 机位视频，本来就没法拖，留在小预览格里播完就行，不用弹这个大层。
const showLocalSimModal = ref(false)
const localSimCanvas = ref(null)
let localSimStop = null
function openLocalSimModal() {
  showLocalSimModal.value = true
  nextTick(() => {
    if (localSimStop) { localSimStop(); localSimStop = null }
    if (localSimCanvas.value) localSimStop = startSkeletonPreview(localSimCanvas.value, { color: robotModels[retargetModel.value].color, grid: true })
  })
}
function closeLocalSimModal() {
  if (localSimStop) { localSimStop(); localSimStop = null }
  showLocalSimModal.value = false
}
cleanupFns.push(() => { if (localSimStop) localSimStop() })

// 仿真也是每跑一次都是新的一条历史记录（追加进 simRuns，不覆盖上一条）——必须基于一次真实训练结果，
// 具体是哪一次由 selectedTrainRunId 决定，在"训练·仿真"面板里选。
function runSim() {
  if (!selectedTrainRunId.value || simRunning.value) return
  const basedTrain = trainRuns.value.find(t => t.id === selectedTrainRunId.value)
  if (!basedTrain) return
  const runMode = simMode.value
  simRunning.value = true
  simPct.value = 0
  // 仿真回传需要时间（排队、运行、回传视频），原型用进度条模拟这段等待。
  let step = 0
  const total = 20
  clearInterval(simTimer)
  simTimer = setInterval(() => {
    step++
    simPct.value = Math.round(step / total * 100)
    if (step < total) return
    clearInterval(simTimer)
    simRunning.value = false
    const deviation = basedTrain.finalError
    const passed = basedTrain.passed
    const resultText = passed
      ? `已加载「${METHOD_LABELS[basedTrain.method]} · ${basedTrain.modelLabel}」处理结果 · 跟踪偏差 ${deviation.toFixed(1)}cm · 判定通过（模拟）`
      : `已加载「${basedTrain.modelLabel}」策略回放（尚未收敛）· 跟踪偏差 ${deviation.toFixed(1)}cm · 建议先在「训练」调参收敛后再看仿真`
    const rm = robotModels[basedTrain.retargetModel]
    const modeLabel = simMode.value === 'local' ? '本地实时仿真 · 3D可拖动' : '服务器仿真 · 固定机位回传（正面）'
    const newSimRun = {
      id: ++runIdSeq, trainRunId: basedTrain.id, retargetModel: basedTrain.retargetModel, method: basedTrain.method, sourceRevision: basedTrain.sourceRevision, sourceSnapshot: basedTrain.sourceSnapshot, duration: basedTrain.duration, policy: basedTrain.modelLabel,
      color: rm.color, deviation, passed, resultText, mode: runMode, modeLabel,
      label: METHOD_LABELS[basedTrain.method] + ' · ' + basedTrain.modelLabel + ' · ' + rm.label,
      approved: null, // 系统算出来的 passed 只是参考建议，真正是否算数要人工点"通过/不通过"确认
    }
    // 同一组合只留最新：取代之前未确认的仿真，已通过的那次保留到新结果确认为止。
    simRuns.value = simRuns.value.filter(s => s.approved === true || s.method !== newSimRun.method || s.retargetModel !== newSimRun.retargetModel)
    simRuns.value.push(newSimRun)
    focusSimRun(newSimRun.id)
    toast('仿真回放已生成 · ' + modeLabel)
    if (simMode.value === 'local') openLocalSimModal()
  }, 150)
}
cleanupFns.push(() => clearInterval(simTimer))
// 切换正在查看的仿真历史记录：把这条记录的结果重新灌回 simDone/simResultText/simDeviation 这几个
// "当前显示值"上——预览区/分屏对比/badge 这些既有逻辑都是读这几个值，不用再单独适配历史列表。
function focusSimRun(id) {
  const run = simRuns.value.find(s => s.id === id)
  if (!run) return
  focusedSimRunId.value = id
  simDone.value = true
  simDeviation.value = run.deviation
  simResultText.value = run.resultText
  requestAnimationFrame(() => {
    if (simSkelStop) simSkelStop()
    if (simCanvas.value) simSkelStop = startSkeletonPreview(simCanvas.value, { color: run.color, grid: true })
  })
}

// 轨道每次渲染都会调用；只有动作序列签名变了才算改编排，首次渲染只记基线。
let actionSignature = null
function resetDownstream(signature) {
  if (actionSignature === null || signature === actionSignature) { actionSignature = signature; return }
  actionSignature = signature
  closeLocalSimModal()
  retargeted.value = false
  trainDone.value = false
  trainPassed.value = false
  trainAttempt.value = 0
  trainCurve.value = []
  trainFinalError.value = null
  simDone.value = false
  simDeviation.value = null
  // 动作序列变了：重定向清空重做；已有结果仍可用，标为旧编排。
  sourceRevision.value++
  const dance = findDance(props.danceId); if (dance && !availableResults(dance.id).length) dance.status = '编排中'
  retargetRuns.value = []
  // 内容改动创建新的处理输入，旧处理结果和已引用执行资源保留。
  selectedTrainRunId.value = null
  focusedSimRunId.value = null
  if (retargetSkelStop) { retargetSkelStop(); retargetSkelStop = null }
  if (simSkelStop) { simSkelStop(); simSkelStop = null }
  focusedPreview.value = 'main' // 重定向/仿真结果被清空重来了，中间放大的画面如果还留着就是死画面，先关掉退回默认预览
  comboSet.value = new Set() // 分屏对比里挂着的也是同一批失效结果，一起摘掉
  syncLaneSelection() // 重置后仍指向当前路径最新一条处理记录，供下一次仿真使用
}

function finishAndReturn() {
  toast('已保存，返回舞蹈库')
  setTimeout(() => router.push('/dance'), 500)
}

// 系统算出来的 simPassed 只是根据偏差阈值给的参考建议，是否真的算数要人工确认——
// 点"通过"才真正标记这条仿真结果、并把整支舞收尾产出。之前点了就立刻 500ms 后跳走，
// "已确认通过·已产出"这个态基本没机会被人看到——现在改成不自动跳走：标完后留在工作台里，
// 可以继续处理另一种方式或对比结果，再手动点底部"完成，返回舞蹈库"离开（走 finishAndReturn）。
const focusedSimRun = computed(() => simRuns.value.find(s => s.id === focusedSimRunId.value) || null)
function approveSim() {
  const run = focusedSimRun.value
  if (!run || run.approved !== null) return
  if (isStaleSim(run)) { toast('编排已修改，该仿真已过期，请重新仿真'); return }
  const sameCombo = s => s.method === run.method && s.retargetModel === run.retargetModel
  const floor = Math.max(0, ...simRuns.value.filter(sameCombo).map(s => versionNum(s.resultVersion)))
  const saved = publishExecutionResult({ id: `${props.danceId}-result-${run.id}`, danceId: props.danceId, method: run.method, robotModel: run.retargetModel, duration: run.duration, sourceRevision: run.sourceRevision, policy: run.policy, status: 'ready', sourceSnapshot: run.sourceSnapshot }, floor)
  run.approved = true
  run.resultId = saved.id
  run.resultVersion = saved.version
  // 旧结果已被替换，对应的旧仿真记录一并移除。
  simRuns.value = simRuns.value.filter(s => s === run || !sameCombo(s))
  const dance = findDance(props.danceId); if (dance) dance.status = '可部署'
  toast(`已确认通过 · 当前 ${saved.version}`)
}
function rejectSim() {
  // 不通过就整个打回"编排中"——重定向/训练/仿真这些下游结果全部清空重来（resetDownstream 里已经
  // 会清掉 simRuns，所以不用单独给这条记录标 approved:false，反正马上就没了），
  // 不是简单退回"待训练"或"训练中"这类中间态。
  if (focusedSimRun.value) focusedSimRun.value.approved = false
  toast('当前仿真未通过，其他处理结果和已引用版本不受影响')
}

// ---- 中间 Motion Preview 联动：参照剪辑软件"节目/参考"双标签+下划线的切换样式，做成一条常驻在
// 预览画面顶部的标签条：点标签文字＝单独在中间查看这个来源；点标签后面的 ≡ 图标＝把这个来源加入/移出
// 分屏对比。默认编排预览('main')一直存在，重定向/仿真的标签只在各自生成过结果后才出现，且不会因为
// 切换右侧面板 tab 而消失——"预览窗口多一个就是多一个，留在那里"。
// 单独查看时(comboList<2)用 startSkeletonPreview 在放大画布上重新起一份同样配色/同样是否带地面网格的
// 渲染循环，而不是把小画布的 DOM 节点搬过来——重开一份比处理 reparent 后的尺寸/事件订阅问题简单得多，
// 反正这只是轻量 2D mock 渲染，重开的成本可以忽略；分屏对比同理，每一格各自起一份。
const focusedPreview = ref('main') // 'main' | 'pool' | 'retarget' | 'sim'
const focusedCanvas = ref(null)
let focusedSkelStop = null
// 动作库里单独点"▶ 单独预览"看过的原子动作——每点一个新的就多留一个标签（不是覆盖掉上一个），
// 跟"编排预览"共用同一份真实 Three.js/BVH 渲染（画布上显示的内容和顶部 editLabel 文案不同：一个是
// 跟着播放头走的编排结果，一个是定住看某个原子动作），单看的时候一次只会显示当前 focus 的那一个——
// 这是共用同一份真实渲染器的硬约束，做不到真的两份 BVH 同时播；但标签本身会一直留着，之前点过的
// 随时能点回去看，也都能各自用 ≡ 加进分屏对比（分屏里每个都是各自独立的轻量 mock 循环，互不影响）。
const poolPreviews = ref([]) // [{ key:'pool:动作名', name, bvhPath, color }]，只增不减
const comboSet = ref(new Set()) // 被 ≡ 图标勾进"分屏对比"的来源 key 集合，>=2 个时主预览区切换成分屏网格
const availableWindows = computed(() => {
  const arr = [{ key: 'main', label: '编排预览' }]
  poolPreviews.value.forEach(p => arr.push({ key: p.key, label: '动作预览：' + p.name }))
  if (retargeted.value) arr.push({ key: 'retarget', label: '重定向预览' })
  if (simDone.value) arr.push({ key: 'sim', label: '仿真预览' })
  return arr
})
const comboList = computed(() => availableWindows.value.filter(w => comboSet.value.has(w.key)))
function toggleCombo(key) {
  const s = new Set(comboSet.value)
  if (s.has(key)) {
    s.delete(key)
  } else {
    if (s.size >= 4) { toast('最多同时对比 4 个预览'); return }
    s.add(key)
  }
  comboSet.value = s
}
watch(focusedPreview, (val) => {
  if (focusedSkelStop) { focusedSkelStop(); focusedSkelStop = null }
  if (val === 'main' || val.startsWith('pool:')) return // 这些共用真实 BVH 画布，不是 mock 循环，不用另起
  nextTick(() => {
    if (!focusedCanvas.value) return
    if (val === 'retarget') {
      focusedSkelStop = startSkeletonPreview(focusedCanvas.value, { color: robotModels[retargetModel.value].color })
    } else if (val === 'sim') {
      focusedSkelStop = startSkeletonPreview(focusedCanvas.value, { color: robotModels[retargetModel.value].color, grid: true })
    }
  })
})
const comboCanvases = {}
let comboStops = {}
const comboPlayState = reactive({}) // 每个分屏格子各自的播放/暂停状态
// 每格自己的进度值(0~100)，配合下面的定时器循环推进——mock 循环没有真实时长，这条纯粹是"在播放"的
// 视觉反馈，不是可拖拽跳转的真进度条。只有该格处于播放状态时才推进，暂停了就定在原地不动。
const comboProgress = reactive({})
let comboProgressTimer = setInterval(() => {
  comboList.value.forEach(w => {
    if (comboPlayState[w.key]) comboProgress[w.key] = ((comboProgress[w.key] || 0) + 0.6) % 100
  })
}, 60)
const comboAllPlaying = ref(true)
function refreshComboLoops() {
  Object.values(comboStops).forEach(stop => stop && stop())
  comboStops = {}
  Object.keys(comboPlayState).forEach(k => delete comboPlayState[k])
  comboAllPlaying.value = true // 分屏构成一变（加入/移出一个来源），所有格子重新起播——一起从播放状态开始，简单可预期
  if (comboList.value.length < 2) return
  nextTick(() => {
    comboList.value.forEach(w => {
      const canvas = comboCanvases[w.key]
      if (!canvas) return
      comboPlayState[w.key] = true
      if (w.key === 'main') comboStops[w.key] = startSkeletonPreview(canvas, { color: '#2dd6c4' })
      else if (w.key.startsWith('pool:')) {
        const p = poolPreviews.value.find(x => x.key === w.key)
        if (p) comboStops[w.key] = startSkeletonPreview(canvas, { color: p.color })
      }
      else if (w.key === 'retarget') comboStops[w.key] = startSkeletonPreview(canvas, { color: robotModels[retargetModel.value].color })
      else if (w.key === 'sim') comboStops[w.key] = startSkeletonPreview(canvas, { color: robotModels[retargetModel.value].color, grid: true })
    })
  })
}
watch(comboList, refreshComboLoops)
function toggleComboPlay(key) {
  const next = !comboPlayState[key]
  comboPlayState[key] = next
  if (comboStops[key]) comboStops[key].setPlaying(next)
  comboAllPlaying.value = comboList.value.every(w => comboPlayState[w.key])
}
function comboPaneColor(key) {
  if (key === 'main') return '#2dd6c4'
  if (key === 'retarget' || key === 'sim') return robotModels[retargetModel.value].color
  const p = poolPreviews.value.find(x => x.key === key)
  return p ? p.color : '#8fa3bd'
}
function toggleComboAllPlay() {
  const next = !comboAllPlaying.value
  comboAllPlaying.value = next
  comboList.value.forEach(w => {
    comboPlayState[w.key] = next
    if (comboStops[w.key]) comboStops[w.key].setPlaying(next)
  })
}

onMounted(() => {
  const el = root.value
  const $ = (id) => el.querySelector('#' + id)
  const $$ = (sel) => el.querySelectorAll(sel)

  // ---- Three.js 真实 BVH 预览（先于下方素材预取初始化，避免 TDZ）----
  let onAtomicTimeUpdateCb = null
  let onAtomicLoadedCb = null
  let renderer, scene, camera, mixer, clock, currentRoot, currentHelper, currentAction
  let atomicPlayingFlag = true
  let rafId = null
  function ensureScene() {
    if (renderer) return
    const canvas = $('atomicSkelCanvas')
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    scene = new THREE.Scene()
    camera = new THREE.PerspectiveCamera(50, 1, 1, 5000)
    camera.position.set(0, 100, 220)
    camera.lookAt(0, 60, 0)
    scene.add(new THREE.AmbientLight(0xffffff, 1.3))
    scene.add(new THREE.GridHelper(300, 15, 0xf5a623, 0x33415c))
    clock = new THREE.Clock()
    atomicPlayingFlag = true
    animate()
  }
  function frameSkeleton(rootBone) {
    rootBone.updateWorldMatrix(true, true)
    const box = new THREE.Box3()
    const v = new THREE.Vector3()
    let count = 0
    rootBone.traverse(obj => { obj.getWorldPosition(v); box.expandByPoint(v); count++ })
    if (count === 0 || box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const maxDim = Math.max(size.x, size.y, size.z, 1)
    const fovRad = camera.fov * Math.PI / 180
    const dist = (maxDim / 2) / Math.tan(fovRad / 2) * 1.5
    camera.position.set(center.x, center.y, center.z + dist)
    camera.near = Math.max(0.5, dist / 100)
    camera.far = dist * 10
    camera.updateProjectionMatrix()
    camera.lookAt(center)
  }
  function animate() {
    rafId = requestAnimationFrame(animate)
    const canvas = renderer.domElement
    const w = canvas.clientWidth || 300, h = canvas.clientHeight || 260
    if (canvas.width !== w || canvas.height !== h) {
      renderer.setSize(w, h, false)
      camera.aspect = w / h; camera.updateProjectionMatrix()
    }
    const dt = clock.getDelta()
    if (mixer && atomicPlayingFlag !== false) mixer.update(dt)
    if (currentAction && onAtomicTimeUpdateCb) onAtomicTimeUpdateCb(currentAction.time, currentAction.getClip().duration)
    renderer.render(scene, camera)
  }
  cleanupFns.push(() => { if (rafId) cancelAnimationFrame(rafId) })
  const loader = new BVHLoader()
  // loader.load 是异步的：快速切换动作（比如拖动播放头连续划过好几个不同的块）会同时挂着好几个
  // 还没回来的请求。之前是在"发起请求前"把当时的 currentRoot 从场景里摘掉，但后面每个请求回来时
  // 只管把自己的骨骼 add 进场景、从不管其他人——旧请求晚于新请求回来的话，它的骨骼会被加进场景但
  // 没人再摘它，跟最新那具骨骼叠在一起显示，看起来就是画面里凭空多出一截不连着身体的骨头。
  // 用一个自增的世代号，每次只让"当前最新一次发起的那个请求"的回调真正生效并把旧的换掉。
  let loadGen = 0
  function swapInSkeleton(rootBone) {
    if (currentRoot) scene.remove(currentRoot)
    if (currentHelper) scene.remove(currentHelper)
    currentRoot = rootBone
    scene.add(currentRoot)
    currentHelper = new THREE.SkeletonHelper(currentRoot)
    scene.add(currentHelper)
  }
  function loadAtomicBvh(path, label) {
    ensureScene()
    atomicPlayingFlag = true
    const gen = ++loadGen
    loader.load(path, (result) => {
      if (gen !== loadGen) return
      swapInSkeleton(result.skeleton.bones[0])
      mixer = new THREE.AnimationMixer(currentRoot)
      currentAction = mixer.clipAction(result.clip)
      currentAction.play()
      mixer.update(0)
      frameSkeleton(currentRoot)
    }, undefined, (err) => console.error('BVH加载失败', path, err))
  }
  function loadAtomicBvhAt(path, seekTime) {
    ensureScene()
    atomicPlayingFlag = false // 由时间轴播放头驱动，不自行走帧
    const gen = ++loadGen
    loader.load(path, (result) => {
      if (gen !== loadGen) return
      swapInSkeleton(result.skeleton.bones[0])
      mixer = new THREE.AnimationMixer(currentRoot)
      currentAction = mixer.clipAction(result.clip)
      currentAction.play()
      currentAction.time = Math.max(0, Math.min(seekTime, result.clip.duration))
      mixer.update(0)
      frameSkeleton(currentRoot)
    }, undefined, (err) => console.error('BVH加载失败', path, err))
  }
  function setAtomicPlaying(p) { atomicPlayingFlag = p }
  const durationCache = new Map()
  function getAtomicDuration(path) {
    if (durationCache.has(path)) return Promise.resolve(durationCache.get(path))
    return new Promise((resolve, reject) => {
      loader.load(path, (result) => { durationCache.set(path, result.clip.duration); resolve(result.clip.duration) }, undefined, reject)
    })
  }
  function loadAtomicBvhFromText(text, label) {
    ensureScene()
    atomicPlayingFlag = true
    loadGen++
    try {
      const result = loader.parse(text)
      swapInSkeleton(result.skeleton.bones[0])
      mixer = new THREE.AnimationMixer(currentRoot)
      currentAction = mixer.clipAction(result.clip)
      currentAction.setLoop(THREE.LoopOnce)
      currentAction.clampWhenFinished = true
      currentAction.play()
      mixer.update(0)
      frameSkeleton(currentRoot)
      if (onAtomicLoadedCb) onAtomicLoadedCb(true, label, result.clip.duration)
    } catch (err) {
      console.error('BVH文本解析失败', err)
      if (onAtomicLoadedCb) onAtomicLoadedCb(false, label, 0)
    }
  }

  // ---- 音乐参考选择 ----
  // 歌单换成 D:\大数云智\赛会表演\提交文档\0628赛会演绎场景需求文档\提交文档\8.18\MVP\bvh\歌单
  // 里的真实曲目（见 musicLibraryStore.js），不再是三条瞎编的假歌名/假时长。
  const musicOptions = MUSIC_LIBRARY
  const musicSel = $('musicSel')
  const NO_MUSIC_VALUE = '__nomusic__'
  // 搜索框按名称过滤下拉里的歌曲列表；"不使用音乐"这个选项永远保留在最后，不参与过滤。
  function renderMusicOptions(kw) {
    const q = (kw || '').trim().toLowerCase()
    const filtered = musicOptions.filter(m => !q || m.name.toLowerCase().includes(q))
    musicSel.innerHTML = `<option value="" disabled${musicIdx === null && !noMusicMode ? ' selected' : ''}>请选择音乐…</option>`
      + filtered.map(m => `<option value="${musicOptions.indexOf(m)}">${m.name}</option>`).join('')
      + `<option value="${NO_MUSIC_VALUE}">不使用音乐，仅设置节拍参考（BPM）</option>`
    musicSel.value = noMusicMode ? NO_MUSIC_VALUE : (musicIdx === null ? '' : String(musicIdx))
  }
  // 页面刚进来不默认选中任何一首歌——选定音乐留空，波形/分段/音乐片段轨道都是空的，
  // 用户自己从下拉里选了之后才会有内容（见 musicSel 的 change 监听）。
  let musicIdx = null
  let trim = { start: 0, end: 20, locked: true }
  let selRange = { i0: 0, i1: 0 }
  let lastClickedIdx = 0
  let rangeAnchorIdx = null // 两端点选：点第一下定起点，点第二下（不用按 Shift）自动把中间的段落模板也一起选中
  let noMusicMode = false
  let manualBpm = 120
  // ---- 音乐片段轨道：不再是"选中即生效"的单一裁剪窗口，改成可以同时摆好几个独立片段——
  // 每个片段自己的时间段模板来源(srcStart/srcEnd，拖进来那一刻就定死，不能再改时长/速率)、
  // 在轨道上的位置(start，只能左右拖动挪，且跟 Premiere 音频轨一样不能互相叠在一起)、
  // 淡入淡出时长(fadeIn/fadeOut，拖片段内侧的小圆点调，各自最长 MAX_FADE 秒)都是独立的。
  // rate 字段还在但恒为 1，纯粹是给 syncMusicToTime 之类的换算公式复用，UI 上不再提供任何
  // 调整入口。pendingSel 是整曲波形上点出来的"待选区间"集合（{start,end} 数组，绝对秒数），
  // 边缘可以自由拖动调整、不锁死在时间段模板的固定边界上；相邻/重叠的区间会自动合并成一个。
  // 用来给"仅播放音乐"圈定预览范围，以及作为拖进音乐片段轨道的来源——点选/调整本身不直接
  // 改动轨道内容，只有真的拖进音乐片段轨道松手，才会新增一个片段。
  // 从节目编排页嵌套打开（带 danceId）时，把这支舞蹈记录里已经存着的音乐时间线载入进来；保存时再回写
  // （见顶部 confirmSaveModal），节目页据此判断舞蹈音乐和节目音乐是否对得上。
  const savedClips = (props.danceId && findDance(props.danceId)?.musicClips) || []
  let musicClips = savedClips.map(c => ({ ...c }))
  let clipIdSeq = musicClips.reduce((m, c) => Math.max(m, +c.id || 0), 0) + 1
  el.__getMusicClips = () => musicClips.map(c => ({ ...c }))
  let pendingSel = []
  let selectedClipId = null
  function clipMusic(c) { return musicOptions[c.musicIndex] }
  function newMusicClip(srcStart, srcEnd, start) {
    const m = musicOptions[musicIdx]
    return { id: clipIdSeq++, musicIndex: musicIdx, srcStart, srcEnd, start,
      rate: 1, fadeIn: 0, fadeOut: 0, bpm: m.bpm, beatsPerBar: 4, beatUnit: 4, beatOffset: 0 }
  }
  const MAX_FADE = 10
  // 相邻(含重叠，留 0.05s 误差容忍)的待选区间合并成一个，返回新数组（不改动传入的原数组）。
  function mergeIntervals(list) {
    const sorted = [...list].map(r => ({ start: r.start, end: r.end })).sort((a, b) => a.start - b.start)
    const out = []
    for (const r of sorted) {
      const last = out[out.length - 1]
      if (last && r.start <= last.end + 0.05) last.end = Math.max(last.end, r.end)
      else out.push(r)
    }
    return out
  }
  function addPendingRange(start, end) {
    pendingSel = mergeIntervals([...pendingSel, { start, end }])
  }
  renderMusicOptions('') // 放在 musicIdx/noMusicMode 声明之后调用，避免 TDZ（函数体里读的是这两个变量）

  // "搜索"和"选定"以前是分开的两块（一个输入框一个下拉），合并成一个组合框：
  // 平时显示当前选中的音乐名，点进去/打字时变成可过滤的下拉列表，选中后立即收起并还原成显示态。
  function comboOptionLabel(m) { return m.name }
  function comboNoMusicLabel() { return '不使用音乐，仅设置节拍参考（BPM）' }
  function syncComboLabel() {
    const input = $('musicComboInput')
    if (document.activeElement === input) return // 用户正在输入搜索词时不要打断
    input.value = noMusicMode ? comboNoMusicLabel() : (musicIdx === null ? '' : comboOptionLabel(musicOptions[musicIdx]))
  }
  function renderComboList(kw) {
    const q = (kw || '').trim().toLowerCase()
    const filtered = musicOptions.filter(m => !q || m.name.toLowerCase().includes(q))
    $('musicComboList').innerHTML = filtered.map(m => {
      const idx = musicOptions.indexOf(m)
      return `<div class="combo-item${!noMusicMode && idx === musicIdx ? ' active' : ''}" data-idx="${idx}">${m.name}</div>`
    }).join('') + `<div class="combo-item${noMusicMode ? ' active' : ''}" data-idx="${NO_MUSIC_VALUE}">${comboNoMusicLabel()}</div>`
  }
  function openCombo() { renderComboList(''); $('musicCombo').classList.add('open') }
  function closeCombo() { $('musicCombo').classList.remove('open'); syncComboLabel() }
  $('musicComboInput').addEventListener('focus', e => { openCombo(); e.target.select() })
  // 选完一首歌之后 mousedown 里特意 preventDefault 保住了输入框的 focus（见下面 mousedown
  // 监听的注释）——但这样一来，选完歌再点一次同一个输入框，浏览器不会重新触发 focus 事件
  // （原本就是焦点，没有"从无到有"的切换），下拉列表就再也点不开了。这里额外补一个 click
  // 监听，不管当前是不是已经聚焦，点一下就把列表打开/刷新一遍。
  $('musicComboInput').addEventListener('click', () => openCombo())
  $('musicComboInput').addEventListener('input', e => renderComboList(e.target.value))
  $('musicComboInput').addEventListener('keydown', e => { if (e.key === 'Escape') e.target.blur() })
  $('musicComboInput').addEventListener('blur', () => { setTimeout(closeCombo, 150) })
  $('musicComboList').addEventListener('mousedown', e => {
    const item = e.target.closest('.combo-item')
    if (!item) return
    e.preventDefault() // 防止先于 click 触发的 input blur 把列表提前收起
    musicSel.value = item.dataset.idx
    musicSel.dispatchEvent(new Event('change'))
    // 这里不能指望 syncComboLabel()：mousedown 里 preventDefault 让输入框始终保持 focus，
    // syncComboLabel 内部"正在输入时不要覆盖"的判断会因此一直跳过，导致选完之后显示文字不变。
    // 直接拿被点中项自己的文字回填，不依赖那个判断。
    $('musicComboInput').value = item.textContent
    closeCombo()
  })
  syncComboLabel()
  function getBpm() { return (noMusicMode || musicIdx === null) ? manualBpm : musicOptions[musicIdx].bpm }

  // 节拍参考不再是"嘀嘀嘀"电子节拍器声——改成真人声数拍："第一个八"数 1234 5678、
  // "第二个八"数 2234 5678……以此类推，每个字的起点都精确卡在这个 BPM 的节拍网格上（离线用
  // 语音合成逐字录好、按节拍时间点拼成一条音轨，不是实时朗读，所以字的节奏才能跟节拍严丝合缝，
  // 见 public/counts/ 下的 count-*.wav 和生成脚本）。BPM 也从原来能输入任意数字的框改成下拉框，
  // 只给这几个电子/编曲里常用的"好数"——不再支持输入 103、127 这种没有对应人声音轨的任意值。
  let metronomeOn = true
  const BPM_PRESETS = [80, 90, 100, 104, 108, 112, 116, 120, 124, 128, 132, 140, 150, 160]
  $('manualBpmSelect').innerHTML = BPM_PRESETS.map(b => `<option value="${b}"${b === manualBpm ? ' selected' : ''}>${b} BPM</option>`).join('')
  function countAudioFile(bpm) { return `/counts/count-${bpm}.wav` }
  function loadCountAudio() {
    const el = $('countAudioEl')
    if (!el) return
    el.pause()
    if (!noMusicMode) { el.removeAttribute('src'); return }
    el.src = countAudioFile(manualBpm)
  }
  // 波形不再是按节拍周期性打点模拟出来的"点击音"假波形（之前的 generateClickWaveform，规律到
  // 每一拍都长一个样，一眼能看出是算出来的不是录的）——现在直接从 musicOptions[i].wave 里取，
  // 那是从歌单里真实 mp3 离线算出来的峰值包络（见 musicLibraryStore.js 顶部注释）。[t0,t1]/numBins
  // 决定的每一格取的是格子对应时间范围里的【最大值】，不是只挑格子正中间那一个点——后者在缩得很远、
  // 一格要代表好几秒钟时会明显失真（比如整首歌压缩成70格的全曲预览，一格代表三秒多，只挑中间那
  // 一瞬间的采样点，容易把这三秒里真正的峰值漏掉，看着就跟乱数生成的差不多平），取最大值才能在
  // 缩得很远的时候依然看出真实的强弱起伏。
  function sampleWave(m, t0, t1, numBins) {
    const wave = m.wave
    const n = wave.length
    const span = Math.max(1e-6, t1 - t0)
    const arr = new Array(numBins)
    for (let b = 0; b < numBins; b++) {
      const bt0 = t0 + b / numBins * span
      const bt1 = t0 + (b + 1) / numBins * span
      let i0 = Math.floor((bt0 / m.duration) * n)
      let i1 = Math.ceil((bt1 / m.duration) * n)
      if (i0 < 0) i0 = 0
      if (i0 > n - 1) i0 = n - 1
      if (i1 <= i0) i1 = i0 + 1
      if (i1 > n) i1 = n
      let maxV = wave[i0]
      for (let k = i0 + 1; k < i1; k++) if (wave[k] > maxV) maxV = wave[k]
      arr[b] = maxV
    }
    return arr
  }

  const SEQTOOLS_COL_RESERVE = 108 // 参考后台时间轴左侧固定轨道名列宽度，播放头/网格/拖拽统一按此对齐
  function fmt(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') }

  // 拖拽把一段时间范围"实例化"成音乐片段轨道上的一个独立片段：按住哪段拖（不管是波形上还没选中
  // 的原始模板段落，还是已经在待选集合里、可能已经被拖边缘调整过的区间），落地的就是哪段——
  // 拖拽本身就是一种"选定并提交"的操作，不要求提前左键点过；松手后会把这段区间并入 pendingSel
  // （相邻/重叠的会自动合并），跟已经放上轨道的内容保持"这段被用过"的视觉一致。
  function startRangeDrag(e, name, range) {
    const startX = e.clientX, startY = e.clientY
    let moved = false, ghost = null
    function onMove(ev) {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) {
        moved = true
        ghost = document.createElement('div')
        ghost.className = 'chip-drag-ghost'
        ghost.textContent = name + ' · ' + fmt(range.end - range.start)
        document.body.appendChild(ghost)
      }
      if (ghost) {
        ghost.style.left = (ev.clientX + 12) + 'px'
        ghost.style.top = (ev.clientY + 12) + 'px'
        const laneEl = $('zoomLane')
        const r = laneEl.getBoundingClientRect()
        const over = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom
        laneEl.classList.toggle('drop-armed', over)
      }
    }
    function onUp(ev) {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (ghost) ghost.remove()
      $('zoomLane').classList.remove('drop-armed')
      if (!moved) return // 没拖动过阈值，当成一次普通点击，交给上面 click 监听器处理加入待选
      const laneEl = $('zoomLane')
      const r = laneEl.getBoundingClientRect()
      const over = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom
      if (!over) return // 松手时不在音乐片段轨道范围内，取消，不产生任何片段
      const denom = curDenom()
      const dur = range.end - range.start
      let dropStart = (ev.clientX - r.left) / r.width * denom - dur / 2
      dropStart = findNonOverlapStart(dropStart, dur) // 跟已有片段不能叠在一起，撞了就找最近的空隙
      musicClips.push(newMusicClip(range.start, range.end, dropStart))
      addPendingRange(range.start, range.end)
      selectedClipId = musicClips[musicClips.length - 1].id
      renderMusicSections()
      renderMusicClips()
      renderTimeRuler(); renderGridOverlay()
      toast('已将「' + name + '」拖入音乐片段轨道')
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }
  // "仅播放音乐"：跟主序列播放头(playBtn)互斥（共用同一个 <audio>，不能同时被两边控制），
  // 播放范围只看 pendingSel——待选集合为空就当作"播放全曲"；否则按时间顺序依次播放选中的
  // 那几段，跳过没选的间隙，播完最后一段自动停（全选/合并成一段贯穿全曲时效果自然等同于播全曲，
  // 不需要额外判断"是不是选满了"）。
  let previewQueue = null, previewIdx = 0, previewPlaying = false
  function buildPreviewRanges() {
    if (pendingSel.length === 0) return [{ start: 0, end: musicOptions[musicIdx].duration }]
    return [...pendingSel].sort((a, b) => a.start - b.start)
  }
  function onPreviewTimeUpdate() {
    if (!previewPlaying || !previewQueue) return
    const el = $('musicAudioEl')
    const cur = previewQueue[previewIdx]
    if (el.currentTime >= cur.end - 0.05) {
      previewIdx++
      if (previewIdx >= previewQueue.length) { stopMusicPreview(); return }
      el.currentTime = previewQueue[previewIdx].start
    }
  }
  function stopMusicPreview() {
    previewPlaying = false
    previewQueue = null
    const el = $('musicAudioEl')
    el.removeEventListener('timeupdate', onPreviewTimeUpdate)
    el.pause()
    $('playMusicOnlyBtn').textContent = '▶ 仅播放音乐'
  }
  function playMusicPreview() {
    if (noMusicMode) { toast('当前是无音乐模式，没有可播放的音乐'); return }
    if (musicIdx === null) { toast('请先在上方选择音乐'); return }
    if (previewPlaying) { stopMusicPreview(); return }
    stopPlayback() // 跟主序列播放头共用同一个 <audio>，先让主播放头让出控制权
    previewQueue = buildPreviewRanges()
    if (!previewQueue.length) return
    previewIdx = 0
    previewPlaying = true
    const el = $('musicAudioEl')
    const wantFile = musicOptions[musicIdx].file
    if (wantFile && el.src !== new URL(wantFile, window.location.href).href) el.src = wantFile
    el.currentTime = previewQueue[0].start
    el.addEventListener('timeupdate', onPreviewTimeUpdate)
    ensureAudioGraph()
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
    el.play().catch(() => {})
    $('playMusicOnlyBtn').textContent = '⏸ 停止预览'
  }
  $('playMusicOnlyBtn').addEventListener('click', playMusicPreview)

  $('toggleOverviewBtn').addEventListener('click', () => {
    const wrap = $('overviewWrap')
    const btn = $('toggleOverviewBtn')
    const collapsed = wrap.style.display !== 'none'
    wrap.style.display = collapsed ? 'none' : ''
    btn.textContent = collapsed ? '展开 ▼' : '收起 ▲'
  })

  function setNoMusicMode(on) {
    noMusicMode = on
    $('manualBpmField').style.display = on ? '' : 'none'
    $('musicWaveformBlock').style.display = on ? 'none' : ''
    $('noMusicHint').style.display = on ? '' : 'none'
    if (on) {
      trim.locked = false
      if (trim.end - trim.start < 4) trim.end = trim.start + 20
    }
    loadCountAudio()
  }
  $('manualBpmSelect').addEventListener('change', e => {
    manualBpm = +e.target.value
    loadCountAudio()
    syncAll()
  })

  function renderMusicMeta() {} // 原来在这里显示"BPM.../beat_grid 已生成"的文字提示，按要求去掉；展开后的轨道本身已经能看出节拍网格
  // 按段落类型给底色分类（前奏/尾奏一类，主歌一类，副歌一类，器乐段一类）——名字去掉尾部数字后
  // 查表，"主歌1"/"主歌2"都归到"主歌"这一类，颜色是同一套语言，一眼能看出歌曲结构而不用逐个念名字。
  const SECTION_TYPE_COLOR = { '前奏': '#9199a6', '尾奏': '#9199a6', '主歌': '#7c93b8', '副歌': '#c9a876', '器乐段': '#8fae8f' }
  function sectionTypeColor(name) {
    return SECTION_TYPE_COLOR[String(name).replace(/[0-9]+$/, '')] || '#9199a6'
  }
  function sectionNameAt(t) {
    const hit = musicOptions[musicIdx].sections.find(s => t >= s.start && t < s.end)
    return hit ? hit.name : ''
  }
  // 整曲波形分成一整条圆角胶囊，每段按类型上色，点击/拖拽都直接在这上面操作——不再需要底下
  // 另外一排"时间段模板"文字 chip 来重复同一件事。待选区间(pendingSel)是单独一层浮层
  // (#pendingOverlay，见 renderPendingOverlay)，边缘可以自由拖动、不锁死在这些底色分区的
  // 固定边界上，所以底色分区本身只负责"点击/起拖"，不再顶着 .pending 高亮类名。
  function renderMusicSections() {
    $('musicLaneEmptyHint').style.display = musicIdx === null ? 'flex' : 'none'
    if (musicIdx === null) {
      $('musicSections').innerHTML = ''
      renderPendingOverlay(); renderSelectionStatus()
      return
    }
    const m = musicOptions[musicIdx]
    $('musicSections').innerHTML = m.sections.map((s, i) => {
      const w = (s.end - s.start) / m.duration * 100
      return `<div data-i="${i}" style="width:${w}%; background:${sectionTypeColor(s.name)};" title="左键：加入待选（拖拽可直接放进音乐片段轨道）">${s.name}</div>`
    }).join('')
    $('musicSections').querySelectorAll('div[data-i]').forEach(div => {
      const i = +div.getAttribute('data-i')
      const sec = m.sections[i]
      div.addEventListener('click', () => { addPendingRange(sec.start, sec.end); lastClickedIdx = i; renderMusicSections() })
      div.addEventListener('pointerdown', (e) => { if (e.button === 0) startRangeDrag(e, sec.name, { start: sec.start, end: sec.end }) })
    })
    renderPendingOverlay()
    renderSelectionStatus()
  }
  // 待选区间的浮层：每个区间一个白底卡片+左右两条粗圆角手柄，手柄能拖动自由调整这个区间的
  // 起止时间(不再锁死在模板段落的固定边界)，拖完(pointerup)统一跑一遍 mergeIntervals，
  // 调整出来跟相邻区间重叠/贴上了就自动合并成一个，不会留两个紧挨着的独立区间。
  function renderPendingOverlay() {
    const layer = $('pendingOverlay')
    if (!layer) return
    if (musicIdx === null) { layer.innerHTML = ''; return }
    const m = musicOptions[musicIdx]
    layer.innerHTML = ''
    pendingSel.forEach((r, idx) => {
      const leftPct = r.start / m.duration * 100
      const widthPct = Math.max(0.3, (r.end - r.start) / m.duration * 100)
      const label = sectionNameAt((r.start + r.end) / 2)
      const box = document.createElement('div')
      box.className = 'pending-box'
      box.style.left = leftPct + '%'
      box.style.width = widthPct + '%'
      box.title = label
      // 左边写开始时间、右边写结束时间、中间写这段的持续时长——比压一个段落名字更有用，
      // 拖边缘调整范围的时候这三个数字会跟着实时刷新，直接看得到调整的结果。
      box.innerHTML = `<span class="pending-time start">${fmt(r.start)}</span><span class="pending-time dur">${fmt(r.end - r.start)}</span><span class="pending-time end">${fmt(r.end)}</span><span class="pending-edge left"></span><span class="pending-edge right"></span>`
      box.addEventListener('contextmenu', (e) => { e.preventDefault(); pendingSel.splice(idx, 1); renderMusicSections() })
      box.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.pending-edge')) return
        if (e.button !== 0) return
        // 待选区间可能覆盖了不止一个时间段模板（典型情况：默认"整曲全选"，整条候选框盖住了
        // 全部段落）——这种情况下拖动应该只拿鼠标按下那一刻具体压着的那一段模板，不是把
        // 候选框整个范围（可能是全曲）都拖进轨道；候选区间没跨段落（就是单独一段或手动调过
        // 的自定义范围）时，才按候选框自己的范围拖，那是用户自己刻意调出来的一段。
        const spansMultipleSections = m.sections.filter(s => s.start < r.end - 0.05 && s.end > r.start + 0.05).length > 1
        if (spansMultipleSections) {
          const laneRect = $('musicLane').getBoundingClientRect()
          const t = (e.clientX - laneRect.left) / laneRect.width * m.duration
          const sec = m.sections.find(s => t >= s.start && t < s.end)
          if (sec) { startRangeDrag(e, sec.name, { start: sec.start, end: sec.end }); return }
        }
        startRangeDrag(e, label, { start: r.start, end: r.end })
      })
      bindPendingEdgeDrag(box.querySelector('.pending-edge.left'), idx, 'left')
      bindPendingEdgeDrag(box.querySelector('.pending-edge.right'), idx, 'right')
      layer.appendChild(box)
    })
  }
  function bindPendingEdgeDrag(handle, idx, side) {
    handle.addEventListener('pointerdown', (e) => {
      e.stopPropagation()
      const m = musicOptions[musicIdx]
      const laneRect = $('musicLane').getBoundingClientRect()
      const startX = e.clientX
      const r0 = pendingSel[idx]
      if (!r0) return
      const startVal = side === 'left' ? r0.start : r0.end
      // 跟这个文件里其它拖拽控件（动作块的 reshandle 等）统一用同一套稳妥写法：监听绑在 window
      // 上而不是手柄自己身上——手柄就 10px 宽，真实鼠标稍微拖快一点、指针跑出这 10px 范围，
      // 绑在元素自己身上的 pointermove 就会停止收到事件，拖到一半"卡住"。setPointerCapture
      // 理论上能把后续事件强制发给这个元素，但双保险绑 window 更可靠，这也是全文件的既有写法。
      try { handle.setPointerCapture(e.pointerId) } catch (_) {}
      function onMove(ev) {
        const deltaSec = (ev.clientX - startX) / laneRect.width * m.duration
        const cur = pendingSel[idx]
        if (!cur) return
        if (side === 'left') cur.start = Math.max(0, Math.min(startVal + deltaSec, cur.end - 0.5))
        else cur.end = Math.min(m.duration, Math.max(startVal + deltaSec, cur.start + 0.5))
        renderPendingOverlay(); renderSelectionStatus()
      }
      function onUp(ev) {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        try { handle.releasePointerCapture(ev.pointerId) } catch (_) {}
        pendingSel = mergeIntervals(pendingSel)
        renderMusicSections()
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })
  }
  function renderSelectionStatus() {
    const el = $('selectionStatus')
    if (!el) return
    if (musicIdx === null) { el.textContent = ''; return }
    const total = musicOptions[musicIdx].sections.length
    if (pendingSel.length === 0) { el.textContent = '已选 0/' + total; return }
    const start = Math.min(...pendingSel.map(r => r.start))
    const end = Math.max(...pendingSel.map(r => r.end))
    el.textContent = '已选 ' + pendingSel.length + '/' + total + ' · ' + fmt(start) + ' - ' + fmt(end)
  }
  // bin 数从固定的 70/120 改成按容器实际像素宽度算（每根线条 ~3px），条数不再跟容器宽度脱节——
  // 之前 70 个 bin 摊在近千像素的整曲预览条里，一根线条能有 12+px 宽，跟 Premiere 那种细密声纹
  // 完全不是一个量级；改成按宽度算之后，图窄的地方线条本来就该少，图宽的地方自然更密更细。
  function renderWave() {
    if (musicIdx === null) { $('musicWave').innerHTML = ''; return }
    const m = musicOptions[musicIdx]
    const w = $('musicWave').clientWidth || 900
    // sampleWave 返回的高度是按旧版轨道(44px高)算出来的像素值，最高也就 45px 封顶——现在
    // 声纹轨道铺满整条 74px 高的容器，不按比例放大的话柱子够不到容器顶/底，上下各留一截
    // 没有纹理的空白，看着像多出来一截。按容器实际高度重新换算一下缩放系数。
    const laneH = $('musicWave').clientHeight || 74
    const scale = laneH / 48
    const heights = sampleWave(m, 0, m.duration, Math.max(40, Math.round(w / 3))).map(h => h * scale)
    $('musicWave').innerHTML = heights.map(h => `<div class="wb" style="height:${h.toFixed(1)}px"></div>`).join('')
  }
  // #zoomWave 原来是"当前裁剪窗口"的整条参考波形背景——现在音乐片段轨道上的内容由 musicClips
  // 各自独立决定，不再有唯一的"当前窗口"，这条背景整条波形跟着没了意义，清空即可；真正的波形
  // 画在每个片段块自己身上（见 renderMusicClips）。
  function renderZoomWave() {
    $('zoomWave').innerHTML = ''
  }
  function clipFileLabel(c) {
    const m = clipMusic(c)
    const f = m.file || ''
    return f.split('/').pop() || m.name
  }
  let clipDivs = {}
  function renderMusicClips() {
    const layer = $('musicClipsLayer')
    if (!layer) return
    $('zoomLaneEmptyHint').style.display = !noMusicMode && musicClips.length === 0 ? 'flex' : 'none'
    layer.style.display = noMusicMode ? 'none' : ''
    layer.innerHTML = ''
    clipDivs = {}
    const denom = curDenom()
    musicClips.forEach(c => {
      const dur = musicClipDur(c)
      const div = document.createElement('div')
      div.className = 'music-clip' + (selectedClipId === c.id ? ' selected' : '')
      div.style.left = (c.start / denom * 100) + '%'
      div.style.width = Math.max(1.2, dur / denom * 100) + '%'
      const waveHeights = sampleWave(clipMusic(c), c.srcStart, c.srcEnd, Math.max(20, Math.round(dur * 6)))
      const waveHtml = waveHeights.map(h => `<div class="wb" style="height:${h.toFixed(1)}px"></div>`).join('')
      const maxFadeHere = Math.min(MAX_FADE, dur / 2)
      const fadeInPct = Math.min(c.fadeIn, maxFadeHere) / dur * 100
      const fadeOutPct = Math.min(c.fadeOut, maxFadeHere) / dur * 100
      div.innerHTML = `
        <span class="cliplabel">${clipFileLabel(c)} · ${c.bpm} BPM · ${c.beatsPerBar}/${c.beatUnit}</span>
        <div class="clip-wave music-wave">${waveHtml}</div>
        <div class="fade-shade fade-in" style="width:${fadeInPct}%"></div>
        <div class="fade-shade fade-out" style="width:${fadeOutPct}%"></div>
        <span class="fade-handle fade-handle-in" style="left:${fadeInPct}%" title="拖拽调整淡入时长（最长 ${MAX_FADE}s）"></span>
        <span class="fade-handle fade-handle-out" style="right:${fadeOutPct}%" title="拖拽调整淡出时长（最长 ${MAX_FADE}s）"></span>
      `
      clipDivs[c.id] = div
      layer.appendChild(div)
      attachClipEvents(div, c)
    })
    renderBeatEditor()
    refreshTrackGeometry()
    renderTimeRuler()
    renderGridOverlay()
  }
  function refreshTrackGeometry() {
    const denom = curDenom()
    musicClips.forEach(c => {
      const div = clipDivs[c.id]
      if (!div) return
      div.style.left = (c.start / denom * 100) + '%'
      div.style.width = (musicClipDur(c) / denom * 100) + '%'
    })
    blockDivs.forEach((div, i) => { if (div && seq[i]) positionBlock(div, seq[i]) })
    renderGaps()
  }
  function renderBeatEditor() {
    const c = musicClips.find(c => c.id === selectedClipId)
    $('clipBeatSettings').hidden = !c || noMusicMode
    if (!c) return
    $('clipBeatName').textContent = clipMusic(c).name
    $('clipBpm').value = c.bpm
    $('clipMeter').value = `${c.beatsPerBar}/${c.beatUnit}`
    $('clipBeatOffset').value = c.beatOffset
  }
  function applyClipBeatSettings() {
    const c = musicClips.find(c => c.id === selectedClipId)
    if (!c) return
    const bpm = Number($('clipBpm').value), offset = Number($('clipBeatOffset').value)
    if (!$('clipBpm').value || !$('clipBeatOffset').value || !Number.isFinite(bpm) || bpm < 20 || bpm > 300
        || !Number.isFinite(offset) || offset < 0 || offset > clipMusic(c).duration) {
      toast('请输入 20–300 的 BPM，以及原曲时长内的强拍时间')
      renderBeatEditor(); return
    }
    c.bpm = bpm
    c.beatOffset = offset
    ;[c.beatsPerBar, c.beatUnit] = $('clipMeter').value.split('/').map(Number)
    renderMusicClips()
  }
  ;['clipBpm', 'clipMeter', 'clipBeatOffset'].forEach(id => $(id).addEventListener('change', applyClipBeatSettings))
  $('beatGridToggle').addEventListener('change', renderGridOverlay)
  $('beatZoom').addEventListener('change', () => {
    $('tracksWrap').style.width = (Number($('beatZoom').value) * 100) + '%'
    renderGridOverlay()
  })
  $('splitMusicBeatBtn').addEventListener('click', () => {
    const c = musicClips.find(c => c.id === selectedClipId)
    const t = phPos / 100 * curDenom()
    if (!c || t <= c.start + 0.15 || t >= c.start + musicClipDur(c) - 0.15) {
      toast('请把播放头放在选中音乐片段内部，再分段设置节拍'); return
    }
    const sourceCut = c.srcStart + (t - c.start) * c.rate
    const right = { ...c, id: clipIdSeq++, start: t, srcStart: sourceCut, fadeIn: 0 }
    c.srcEnd = sourceCut; c.fadeOut = 0
    musicClips.push(right); selectedClipId = right.id
    renderMusicClips()
    toast('已分段，可分别设置两段的 BPM 和拍号')
  })
  // 跟 Premiere 的音频轨道同一套规则：片段之间不能叠在一起。片段本体只能左右挪位置（挪的时候
  // 会被左右相邻片段"顶住"，顶到邻居的边缘就不能再往那边挪了，靠这个实现"拼接"的手感），
  // 不支持拖边缘改时长/改播放速率——片段自己的时长在拖进轨道那一刻就定死了，之后只能整体移动。
  // 内侧两个小圆点 = 调淡入淡出时长，各自最长 MAX_FADE 秒、且不能超过片段自身时长的一半
  // （不然两个淡变区间会互相盖过去）。
  function attachClipEvents(div, c) {
    div.addEventListener('click', (e) => {
      if (e.target.closest('.fade-handle')) return
      selectedClipId = c.id
      renderMusicClips()
    })
    div.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      musicClips = musicClips.filter(x => x.id !== c.id)
      if (selectedClipId === c.id) selectedClipId = null
      renderMusicClips(); renderTimeRuler(); renderGridOverlay()
      toast('已从音乐片段轨道移除')
    })
    const body = div
    let mode = null, startX = 0, startState = null, moveLeftBound = 0, moveRightBound = Infinity
    function beginDrag(e, m) {
      mode = m
      startX = e.clientX
      startState = { start: c.start, srcStart: c.srcStart, srcEnd: c.srcEnd, fadeIn: c.fadeIn, fadeOut: c.fadeOut, denom: curDenom() }
      if (m === 'move') {
        // 挪位置之前先量好左右两侧最近的邻居片段边界，拖动时不能越过去（不能叠在别的片段上）。
        const dur = musicClipDur(c)
        const others = musicClips.filter(x => x.id !== c.id)
        const leftNeighbor = others
          .filter(x => x.start + musicClipDur(x) <= c.start + 0.001)
          .sort((a, b) => (b.start + musicClipDur(b)) - (a.start + musicClipDur(a)))[0]
        const rightNeighbor = others
          .filter(x => x.start >= c.start + dur - 0.001)
          .sort((a, b) => a.start - b.start)[0]
        moveLeftBound = leftNeighbor ? leftNeighbor.start + musicClipDur(leftNeighbor) : 0
        moveRightBound = rightNeighbor ? rightNeighbor.start : Infinity
      }
      selectedClipId = c.id
      try { div.setPointerCapture(e.pointerId) } catch (_) {}
      e.stopPropagation()
    }
    body.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      if (e.target.closest('.fade-handle-in')) { beginDrag(e, 'fade-in'); return }
      if (e.target.closest('.fade-handle-out')) { beginDrag(e, 'fade-out'); return }
      beginDrag(e, 'move')
    })
    body.addEventListener('pointermove', (e) => {
      if (!mode) return
      const denom = curDenom()
      const lane = $('zoomLane')
      const rect = lane.getBoundingClientRect()
      const deltaSec = (e.clientX - startX) / rect.width * startState.denom
      if (mode === 'move') {
        const dur = musicClipDur(c)
        let ns = startState.start + deltaSec
        ns = Math.max(moveLeftBound, Math.min(ns, moveRightBound - dur))
        c.start = Math.max(0, ns)
      } else if (mode === 'fade-in') {
        const dur = musicClipDur(c)
        const maxFadeHere = Math.min(MAX_FADE, dur / 2)
        c.fadeIn = Math.max(0, Math.min(maxFadeHere, startState.fadeIn + deltaSec))
      } else if (mode === 'fade-out') {
        const dur = musicClipDur(c)
        const maxFadeHere = Math.min(MAX_FADE, dur / 2)
        c.fadeOut = Math.max(0, Math.min(maxFadeHere, startState.fadeOut - deltaSec))
      }
      // Keep the captured element alive throughout dragging.
      const dur = musicClipDur(c)
      const inPct = Math.min(c.fadeIn, dur / 2) / dur * 100
      const outPct = Math.min(c.fadeOut, dur / 2) / dur * 100
      div.querySelector('.fade-in').style.width = inPct + '%'
      div.querySelector('.fade-out').style.width = outPct + '%'
      div.querySelector('.fade-handle-in').style.left = inPct + '%'
      div.querySelector('.fade-handle-out').style.right = outPct + '%'
      refreshTrackGeometry(); renderTimeRuler(); renderGridOverlay()
    })
    body.addEventListener('pointerup', (e) => {
      if (!mode) return
      mode = null
      try { div.releasePointerCapture(e.pointerId) } catch (_) {}
      renderMusicClips()
    })
  }
  // 音乐轨道不再画节拍分割（之前的"八"分段条+编号，缩远了糊成一片，缩近了又太占地方，
  // 干脆去掉——节拍参考音开关/BPM 数值还在，只是不在音乐轨道上画出来了），这里只保留
  // 轨道标签文字的更新。
  function renderZoomBeatTicks() {} // 轨道底部的大字歌名水印去掉了（会跟"还没有音乐片段"的提示文字重叠），这里不再需要更新任何东西

  function niceStep(duration) {
    const target = 7
    const raw = duration / target
    const steps = [1, 2, 5, 10, 15, 20, 30, 60, 90, 120, 180, 300, 600]
    for (const s of steps) if (s >= raw) return s
    return steps[steps.length - 1]
  }
  function fmtTC(sec) {
    sec = Math.max(0, Math.round(sec))
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0')
  }
  function renderTimeRuler() {
    const windowDur = curDenom()
    const step = niceStep(windowDur)
    const minorStep = step / 5 // 大刻度(带时间码文字)之间再画4道小刻度，凑成真正"尺子"的样子，不是干巴巴一格一条线
    let html = ''
    for (let t = 0; t <= windowDur + 0.001; t += minorStep) {
      const pct = t / windowDur * 100
      const isMajor = Math.abs(Math.round(t / step) * step - t) < minorStep / 2
      html += `<div class="ruler-tick${isMajor ? ' major' : ''}" style="left:${pct}%;"></div>`
      if (isMajor) {
        let posStyle
        if (pct < 2) posStyle = 'left:0; transform:none;'
        else if (pct > 98) posStyle = `left:${pct}%; transform:translateX(-100%);`
        else posStyle = `left:${pct}%; transform:translateX(-50%);`
        html += `<span class="ruler-tclabel" style="${posStyle}">${fmtTC(t)}</span>`
      }
    }
    $('timeRuler').innerHTML = html
  }
  function renderGridOverlay() {
    $('beatRulerRow').hidden = !$('beatGridToggle').checked
    const denom = curDenom()
    const overlay = $('gridOverlay')
    const wrap = $('tracksWrap')
    const actionLaneEl = $('actionLane')
    const zoomLaneEl = $('zoomLane')
    const rulerEl = $('timeRuler')
    const wrapRect = wrap.getBoundingClientRect()
    const topRect = zoomLaneEl.getBoundingClientRect()
    const bottomRect = actionLaneEl.getBoundingClientRect()
    const top = topRect.top - wrapRect.top
    const height = Math.max(0, bottomRect.bottom - topRect.top)
    overlay.style.top = top + 'px'
    overlay.style.height = height + 'px'
    // 播放头的三角手柄要卡在标尺上(参考图里的样子)，所以播放头这根竖线的起点用标尺顶部，而不是音乐片段轨道顶部；
    // 往下仍然一路延伸穿过两条轨道到底部，这样标尺+两条轨道始终显示同一个播放位置。
    const rulerTopRect = rulerEl.getBoundingClientRect()
    const phTop = rulerTopRect.top - wrapRect.top
    const phOverlay = $('playheadOverlay')
    phOverlay.style.top = phTop + 'px'
    phOverlay.style.height = Math.max(0, bottomRect.bottom - rulerTopRect.top) + 'px'
    // 工具列顶部跟播放头竖线一样对齐标尺顶部（不是音乐片段轨道顶部），底部仍然到动作序列轨道底，
    // 这样工具列跟标尺+两条轨道是同一个起讫区间，视觉上完全对得上。
    const toolsCol = $('seqToolsCol')
    if (toolsCol) { toolsCol.style.top = phTop + 'px'; toolsCol.style.height = Math.max(0, bottomRect.bottom - rulerTopRect.top) + 'px' }
    let html = '', labels = ''
    overlay.style.left = (topRect.left - wrapRect.left) + 'px'
    overlay.style.width = topRect.width + 'px'
    const refs = noMusicMode
      ? [{ start: 0, srcStart: 0, srcEnd: denom, rate: 1, bpm: manualBpm, beatsPerBar: 4, beatUnit: 4, beatOffset: 0 }]
      : musicClips
    if ($('beatGridToggle').checked) refs.forEach((c, index) => {
      const grid = buildBeatGrid(c, topRect.width / denom)
      let lastLabelPixel = -Infinity
      grid.bars.forEach(bar => {
        const left = bar.start / denom * 100, width = (bar.end - bar.start) / denom * 100
        html += `<div class="beat-bar${bar.shade ? ' shaded' : ''}${bar.strong ? ' strong' : ''}" style="left:${left}%;width:${width}%"></div>`
        const pixel = bar.start / denom * topRect.width
        if (pixel - lastLabelPixel >= 42) {
          lastLabelPixel = pixel
          labels += `<span class="beat-number" style="left:${left}%;">${bar.number > 0 ? bar.number : '引子'}${bar.stride > 1 ? '…' : ''}</span>`
        }
      })
      grid.beats.forEach(t => { html += `<div class="beat-line" style="left:${t / denom * 100}%"></div>` })
      const end = c.start + (c.srcEnd - c.srcStart) / (c.rate || 1)
      html += `<div class="beat-seam" style="left:${c.start / denom * 100}%"></div><div class="beat-seam" style="left:${end / denom * 100}%"></div>`
      labels += `<span class="beat-source" style="left:${c.start / denom * 100}%;width:${(end - c.start) / denom * 100}%" title="片段 ${index + 1} · ${c.bpm} BPM · ${c.beatsPerBar}/${c.beatUnit}">${c.bpm} BPM · ${c.beatsPerBar}/${c.beatUnit}</span>`
    })
    $('beatRuler').innerHTML = labels
    $('beatRulerRow').hidden = !$('beatGridToggle').checked
    overlay.innerHTML = html
    positionPlayheadOverlay()
  }
  function positionPlayheadOverlay() {
    const wrap = $('tracksWrap')
    const overlay = $('playheadOverlay')
    const wrapRect = wrap.getBoundingClientRect()
    const base = SEQTOOLS_COL_RESERVE
    const laneWidth = wrapRect.width - base
    overlay.style.left = (base + phPos / 100 * laneWidth) + 'px'
  }

  // 旧的"单一裁剪窗口"遮罩+手柄(mask/trimWindow/handleStart/handleEnd)跟现在的多段 pendingSel
  // 高亮是两套不同的选中语言，同时画会变成两层选区互相打架、说不清哪个才是"当前选中"（用户反馈
  // 的"看起来像选了一大片、还删不掉"就是这层旧遮罩在整曲波形上把 trim 窗口以外统统压暗导致的）。
  // 新的每段独立选中样式见 renderMusicSections() 里的 .pending，这一整套旧覆盖层直接隐藏掉。
  function renderTrim() {
    $('maskLeft').style.display = 'none'
    $('maskRight').style.display = 'none'
    $('trimWindow').style.display = 'none'
    $('handleStart').style.display = 'none'
    $('handleEnd').style.display = 'none'
    $('trimTimeStart').style.display = 'none'
    $('trimTimeEnd').style.display = 'none'
  }

  function syncAll() {
    const note = $('lockNote')
    note.className = 'locknote' + (trim.locked ? ' on' : '')
    renderTrim()
    renderZoomWave()
    renderZoomBeatTicks()
    renderTimeRuler()
    renderActionLane()
    renderMusicClips()
    renderGridOverlay()
  }

  function rebuildMusicView() {
    renderMusicMeta(); renderMusicSections(); renderWave(); renderTrim(); renderZoomWave(); renderZoomBeatTicks(); renderMusicClips()
  }

  // 播放"音乐轨道"要真的出声——之前只有节拍器咔嗒声，因为压根没接真实音频。musicOptions[i].file
  // 是这首歌在 public/music/ 下的真实 mp3（见 musicLibraryStore.js），选歌/切到"不使用音乐"时
  // 都要同步一下 <audio> 的 src，播放/暂停/跳转则交给 startPlayback/stopPlayback/scrub 这些
  // 既有的播放头控制点去驱动（见下面），不单独再来一套播放控件。
  function loadMusicAudio() {
    const el = $('musicAudioEl')
    if (!el) return
    el.pause()
    if (noMusicMode || musicIdx === null) { el.removeAttribute('src'); return }
    const file = musicOptions[musicIdx].file
    if (file) el.src = file
  }
  loadMusicAudio()

  // ---- 音频电平仪表：辅助编排时"看节奏"，不是防爆音——音乐轨/人声数拍轨谁在响就测谁的实时
  // 电平（RMS），做成经典 VU 表的手感（起来快、回落慢），条形填充实时反映电平强弱起伏。
  // AudioContext 必须在用户手势（点击播放）里才建/resume，且每个 <audio> 只能 createMediaElementSource
  // 一次，所以整张图只搭一次，musicAudioEl/countAudioEl 都要接一份，播的时候才知道测哪个。
  let audioCtx = null, meterAnalyserMusic = null, meterAnalyserCount = null, meterRaf = null, meterLevel = 0
  function ensureAudioGraph() {
    if (audioCtx) return
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)()
      const musicEl = $('musicAudioEl'), countEl = $('countAudioEl')
      const musicSrc = audioCtx.createMediaElementSource(musicEl)
      meterAnalyserMusic = audioCtx.createAnalyser(); meterAnalyserMusic.fftSize = 512
      musicSrc.connect(meterAnalyserMusic); meterAnalyserMusic.connect(audioCtx.destination)
      const countSrc = audioCtx.createMediaElementSource(countEl)
      meterAnalyserCount = audioCtx.createAnalyser(); meterAnalyserCount.fftSize = 512
      countSrc.connect(meterAnalyserCount); meterAnalyserCount.connect(audioCtx.destination)
    } catch (_) { audioCtx = null } // 拿不到就静默放弃仪表，不能影响音频本身正常播放
  }
  function updateMeter() {
    meterRaf = requestAnimationFrame(updateMeter)
    const fill = $('audioMeterFill')
    if (!fill) return
    const analyser = noMusicMode ? meterAnalyserCount : meterAnalyserMusic
    if (!playing || !analyser) {
      meterLevel = Math.max(0, meterLevel - 0.04)
      fill.style.height = (meterLevel * 100).toFixed(1) + '%'
      return
    }
    const data = new Uint8Array(analyser.fftSize)
    analyser.getByteTimeDomainData(data)
    let sumSq = 0
    for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sumSq += v * v }
    const rms = Math.sqrt(sumSq / data.length)
    const target = Math.min(1, rms * 3.2) // 经验系数，让日常音量能用上表的大半量程
    meterLevel = target > meterLevel ? target : meterLevel - (meterLevel - target) * 0.15 // 快起慢落
    fill.style.height = (meterLevel * 100).toFixed(1) + '%'
  }
  meterRaf = requestAnimationFrame(updateMeter)
  cleanupFns.push(() => { if (meterRaf) cancelAnimationFrame(meterRaf); if (audioCtx) audioCtx.close().catch(() => {}) })

  // 选定一首歌，默认就是"整曲全选"——待选区间(pendingSel)默认覆盖 0~时长整段，同时直接把
  // 整曲实例化成音乐片段轨道上的一个片段（不用手动再拖一次），用户要缩小范围/换一段，
  // 后面在这个基础上拖边缘调整或者右键删掉重选就行。
  function selectWholeSongAsDefault() {
    const m = musicOptions[musicIdx]
    pendingSel = [{ start: 0, end: m.duration }]
    const clip = newMusicClip(0, m.duration, musicClipsEnd())
    musicClips.push(clip)
    selectedClipId = clip.id
  }
  musicSel.addEventListener('change', () => {
    // 切换素材保留轨道片段；每个片段独立保存音乐来源和节拍。
    if (previewPlaying) stopMusicPreview()
    stopPlayback()
    pendingSel = []
    if (musicSel.value === NO_MUSIC_VALUE) { setNoMusicMode(true); loadMusicAudio(); syncAll(); syncComboLabel(); renderMusicClips(); return }
    setNoMusicMode(false)
    musicIdx = +musicSel.value
    loadMusicAudio()
    const firstSec = musicOptions[musicIdx].sections[0]
    trim = { start: firstSec.start, end: firstSec.end, locked: true }
    lastClickedIdx = 0; selRange = { i0: 0, i1: 0 }; rangeAnchorIdx = null
    selectWholeSongAsDefault()
    rebuildMusicView(); syncAll()
    renderTimeRuler(); renderGridOverlay()
    syncComboLabel()
  })
  function bindHandle(elm, isStart) {
    let dragging = false
    elm.addEventListener('pointerdown', e => {
      if (trim.locked) { trim.locked = false; selRange = null; rangeAnchorIdx = null; renderMusicSections() }
      dragging = true; elm.setPointerCapture(e.pointerId)
    })
    elm.addEventListener('pointermove', e => {
      if (!dragging) return
      const laneEl = $('musicLane')
      const r = laneEl.getBoundingClientRect()
      const pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
      const t = pct * musicOptions[musicIdx].duration
      if (isStart) trim.start = Math.max(0, Math.min(t, trim.end - 2))
      else trim.end = Math.min(musicOptions[musicIdx].duration, Math.max(t, trim.start + 2))
      syncAll()
    })
    elm.addEventListener('pointerup', e => { dragging = false; try { elm.releasePointerCapture(e.pointerId) } catch (_) {} })
  }
  bindHandle($('handleStart'), true)
  bindHandle($('handleEnd'), false)

  function bindWindowDrag(elm) {
    let dragging = false, startX = 0, startTrimStart = 0, startTrimEnd = 0
    elm.addEventListener('pointerdown', e => {
      if (trim.locked) { trim.locked = false; selRange = null; rangeAnchorIdx = null; renderMusicSections() }
      dragging = true; elm.setPointerCapture(e.pointerId)
      startX = e.clientX; startTrimStart = trim.start; startTrimEnd = trim.end
      e.stopPropagation()
    })
    elm.addEventListener('pointermove', e => {
      if (!dragging) return
      const laneEl = $('musicLane')
      const r = laneEl.getBoundingClientRect()
      const maxDur = musicOptions[musicIdx].duration
      const dt = (e.clientX - startX) / r.width * maxDur
      const dur = startTrimEnd - startTrimStart
      let ns = startTrimStart + dt, ne = startTrimEnd + dt
      if (ns < 0) { ns = 0; ne = dur }
      if (ne > maxDur) { ne = maxDur; ns = maxDur - dur }
      trim.start = ns; trim.end = ne
      syncAll()
    })
    elm.addEventListener('pointerup', e => { dragging = false; try { elm.releasePointerCapture(e.pointerId) } catch (_) {} })
  }
  bindWindowDrag($('trimWindow'))

  const poolItems = [
    { name: 'A_双手擦窗画圈', cat: '上肢', bvh: `${ASSET_BASE}/A_双手擦窗画圈.bvh` },
    { name: 'A_右手举手势', cat: '上肢', bvh: `${ASSET_BASE}/A_右手举手势.bvh` },
    { name: 'B_双拳组合拳带步伐', cat: '全身', bvh: `${ASSET_BASE}/B_双拳组合拳带步伐.bvh` },
    { name: 'B_双拳组合拳站定', cat: '上肢', bvh: `${ASSET_BASE}/B_双拳组合拳站定.bvh` },
    { name: 'B_右手为主组合拳', cat: '上肢', bvh: `${ASSET_BASE}/B_右手为主组合拳.bvh` },
    { name: 'B_右手大幅出拳', cat: '上肢', bvh: `${ASSET_BASE}/B_右手大幅出拳.bvh` },
    { name: 'B_右直拳_1', cat: '上肢', bvh: `${ASSET_BASE}/B_右直拳_1.bvh` },
    { name: 'B_右直拳_2', cat: '上肢', bvh: `${ASSET_BASE}/B_右直拳_2.bvh` },
    { name: 'B_左手出拳带大幅步伐', cat: '全身', bvh: `${ASSET_BASE}/B_左手出拳带大幅步伐.bvh` },
    { name: 'B_左手大幅出拳', cat: '上肢', bvh: `${ASSET_BASE}/B_左手大幅出拳.bvh` },
    { name: 'B_左直拳_1', cat: '上肢', bvh: `${ASSET_BASE}/B_左直拳_1.bvh` },
    { name: 'B_左直拳_2', cat: '上肢', bvh: `${ASSET_BASE}/B_左直拳_2.bvh` },
    { name: 'B_左直拳_3', cat: '上肢', bvh: `${ASSET_BASE}/B_左直拳_3.bvh` },
    { name: 'B_站定右直拳', cat: '上肢', bvh: `${ASSET_BASE}/B_站定右直拳.bvh` },
  ]
  let naturalDur = {}
  function ensureAtomicDuration(name) {
    if (naturalDur[name]) return Promise.resolve(naturalDur[name])
    const p = poolItems.find(p => p.name === name)
    if (!p) return Promise.reject(new Error('unknown atomic action'))
    return getAtomicDuration(p.bvh).then(d => { naturalDur[name] = d; return d })
  }
  poolItems.forEach(p => { getAtomicDuration(p.bvh).then(d => { naturalDur[p.name] = d }).catch(() => {}) })

  const pool = poolItems.map(p => p.name)
  const actionPalette = ['#2dd6c4', '#f5a623', '#9a7bff', '#ff6b9d', '#3ddc84', '#5b9bff']
  const actionColors = {}
  pool.forEach((p, i) => { actionColors[p] = actionPalette[i % actionPalette.length] })
  function colorForAction(name) { return actionColors[name] || '#8fa3bd' }

  let seq = []
  el.__getActions = () => seq.map(a => ({ ...a }))
  const poolCats = ['全部', ...new Set(poolItems.map(p => p.cat))]
  let poolCatActive = '全部'
  function renderPoolCatFilter() {
    $('poolCatFilter').innerHTML = poolCats.map(c => `<button type="button" class="sectionchip ${c === poolCatActive ? 'in-range' : ''}" data-c="${c}">${c}</button>`).join('')
    $('poolCatFilter').querySelectorAll('.sectionchip').forEach(btn => {
      btn.addEventListener('click', () => { poolCatActive = btn.getAttribute('data-c'); renderPoolCatFilter(); renderActionPool() })
    })
  }
  function renderActionPool() {
    const kw = $('poolSearch').value.trim().toLowerCase()
    const filtered = poolItems.filter(p => (poolCatActive === '全部' || p.cat === poolCatActive) && (!kw || p.name.toLowerCase().includes(kw)))
    $('poolEmptyNote').style.display = filtered.length ? 'none' : 'block'
    // 方框内部（背景）和边框都是中性色，跟节目库那边"舞蹈库"卡片的配色统一，不跟着动作变——
    // 区分不同动作靠前面那个小圆点（colorForAction），卡片本身的颜色不承担区分功能。
    $('actionPool').innerHTML = filtered.map(p => {
      const c = colorForAction(p.name)
      return `
      <div class="chip"><span class="chip-info">
        <i class="chip-dot" style="background:${c};"></i><span class="chip-name" title="${p.name}">${p.name}</span>
        <span class="badge chip-cat">${p.cat}</span>
      </span><div class="chipbtns">
        <span class="chip-used" data-used-name="${p.name}" style="color:${c};" role="img" hidden><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4 10-10" /></svg></span>
        <button class="btn small ghost" data-act="preview" data-name="${p.name}" data-bvh="${p.bvh}" title="单独预览">▶</button>
        <button class="btn small ghost" data-act="add" data-name="${p.name}" title="加入序列" style="font-size:15px; font-weight:800; line-height:1;">+</button>
      </div></div>`
    }).join('')
    $('actionPool').querySelectorAll('[data-act="preview"]').forEach(btn => {
      btn.addEventListener('click', () => previewAtomic(btn.getAttribute('data-name'), btn.getAttribute('data-bvh')))
    })
    $('actionPool').querySelectorAll('[data-act="add"]').forEach(btn => {
      btn.addEventListener('click', () => addAction(btn.getAttribute('data-name')))
    })
    updatePoolUsage()
  }
  function updatePoolUsage() {
    const counts = new Map()
    seq.forEach(item => counts.set(item.name, (counts.get(item.name) || 0) + 1))
    $('actionPool').querySelectorAll('[data-used-name]').forEach(mark => {
      const count = counts.get(mark.dataset.usedName) || 0
      mark.hidden = count === 0
      const label = `当前编排已使用 ${count} 次`
      mark.title = label
      mark.setAttribute('aria-label', label)
    })
  }
  $('poolSearch').addEventListener('input', renderActionPool)
  renderPoolCatFilter(); renderActionPool()

  let atomicPlaying = true
  function previewAtomic(name, bvhPath) {
    showRealPreview(true)
    const poolKey = 'pool:' + name
    if (!poolPreviews.value.some(p => p.key === poolKey)) {
      // 只增不减：点过的动作各自留一个标签，不会被后点的顶掉
      poolPreviews.value = [...poolPreviews.value, { key: poolKey, name, bvhPath, color: colorForAction(name) }]
    }
    focusedPreview.value = poolKey
    scrubLoadedName = null // 手动预览了别的动作，播放头再动时要重新按时间轴内容加载
    $('editLabel').textContent = `原子动作：${name}`
    atomicPlaying = true
    $('atomicPlayBtn').textContent = '⏸'
    loadAtomicBvh(bvhPath, name)
    toast('已在编排预览窗口中播放：' + name)
  }
  $('atomicPlayBtn').addEventListener('click', function () {
    atomicPlaying = !atomicPlaying
    this.textContent = atomicPlaying ? '⏸' : '▶'
    this.title = atomicPlaying ? '暂停' : '播放'
    setAtomicPlaying(atomicPlaying)
  })

  function loadRealBvhText(text, label) {
    showRealPreview(true)
    focusedPreview.value = 'main'
    scrubLoadedName = null
    $('editLabel').textContent = label
    atomicPlaying = true
    $('atomicPlayBtn').textContent = '⏸'
    onAtomicLoadedCb = (ok, lbl, dur) => { $('editLabel').textContent = ok ? `${lbl} · ${dur.toFixed(2)}s` : `加载失败：${lbl}` }
    loadAtomicBvhFromText(text, label)
  }

  let nextSeqId = 1
  let skelStop0 = null
  function updatePreviewEmptyState() {
    const has = seq.length > 0
    $('previewEmptyHint').style.display = has ? 'none' : 'flex'
    $('editBadge').style.display = has ? '' : 'none'
    $('editLabel').style.display = has ? '' : 'none'
    $('skelCanvas').style.display = has ? '' : 'none'
    $('actionLaneEmptyHint').style.display = has ? 'none' : 'flex'
    if (has && !skelStop0) skelStop0 = startSkeletonPreview($('skelCanvas'), { color: '#2dd6c4' })
    if (!has && skelStop0) { skelStop0(); skelStop0 = null }
  }
  const lane = $('actionLane')
  const MIN_GAP = 0.05
  const MIN_RATE = 0.2, MAX_RATE = 3.0
  const MAX_TRANSITION_FRAC = 0.85

  // 过渡强度以「占右边动作自身时长的比例」保存（blendFraction），而不是写死的绝对秒数：
  // 这样拖动调整左右任一动作的时长（reshandle）时，过渡时长会按这个比例自动跟着变长/变短，
  // 不需要用户在动作变短之后手动回来重新调过渡；生成完整预览/单段补帧时也是实时按当前动作
  // 时长换算出秒数再传给后端，保证请求的过渡时长永远和当前时间轴状态一致。
  let transitions = {}
  function getSortedSeq() { return [...seq].sort((a, b) => a.start - b.start) }
  function ensureTransition(leftId, rightDur) {
    if (!transitions[leftId]) {
      const defaultFrac = rightDur ? Math.min(MAX_TRANSITION_FRAC, 0.4 / rightDur) : 0.15
      transitions[leftId] = { halflife: 0.1, blendFraction: defaultFrac, status: 'idle', resultText: null, errMsg: '' }
    }
    return transitions[leftId]
  }
  function blendSecondsOf(tr, rightDur) { return tr.blendFraction * rightDur }

  function musicClipDur(c) { return Math.max(0.1, (c.srcEnd - c.srcStart) / (c.rate || 1)) }
  function musicClipsEnd() { return musicClips.reduce((m, c) => Math.max(m, c.start + musicClipDur(c)), 0) }
  // 新拖进来的片段落地时也不能跟已有片段叠在一起——先看鼠标松手的位置本身有没有撞，撞了就在
  // 所有"某个已有片段结尾"的候选点里找一个离期望位置最近、放得下的空隙塞进去。
  function findNonOverlapStart(desiredStart, dur) {
    const sorted = [...musicClips].sort((a, b) => a.start - b.start)
    const overlaps = (s) => sorted.some(x => s < x.start + musicClipDur(x) - 0.001 && s + dur > x.start + 0.001)
    const clamped = Math.max(0, desiredStart)
    if (!overlaps(clamped)) return clamped
    const candidates = [0, ...sorted.map(x => x.start + musicClipDur(x))]
    let best = null, bestDist = Infinity
    for (const cand of candidates) {
      if (overlaps(cand)) continue
      const dist = Math.abs(cand - clamped)
      if (dist < bestDist) { bestDist = dist; best = cand }
    }
    return best === null ? clamped : best
  }
  // 时间轴总长不再由"当前选中的音乐窗口"这一个值定——音乐片段轨道上可能同时摆着好几个互相独立
  // 的片段，标尺总长要跟着"动作序列末尾"和"所有音乐片段末尾"里更远的那个走，不然后面拖出去的
  // 内容会超出标尺范围、没法对齐/播放。两条轨道都是空的时候兜个 10s 的默认最小值，标尺不会塌成一条线。
  function curDenom() { return Math.max(spanEnd(), musicClipsEnd(), 10) }
  function spanEnd() { return seq.reduce((m, b) => Math.max(m, b.start + b.dur), 0) }

  // 剪切：跟 Premiere 的刀片工具一回事——把 seq[idx] 这一块在绝对时间 atTime 处切成两段，仍然是同一个
  // 动作(name/rate)，只是各自变短了。右边那一段要记住自己在原始动作素材里是从哪一帧接着往下播的
  // （clipOffset），不然两段回放时右边会从动作开头重新播一遍，看着像"放完前半段又重来一小段"，
  // 而不是一个连贯动作被切开——clipOffset 就是给这个接续关系用的，默认 0（没被切过、从头播）。
  const MIN_CUT_PIECE = 0.15 // 切出来的两段各自至少留这么长，太短既没意义又不好再操作
  function splitBlockAt(idx, atTime) {
    const b = seq[idx]
    if (!b || atTime <= b.start + MIN_CUT_PIECE || atTime >= b.start + b.dur - MIN_CUT_PIECE) return false
    pushUndo(snapshotSeq())
    const rate = b.rate || 1
    const localSplit = (b.clipOffset || 0) + (atTime - b.start) * rate
    const left = { ...b, dur: atTime - b.start }
    const right = { ...b, id: nextSeqId++, start: atTime, dur: b.start + b.dur - atTime, clipOffset: localSplit }
    seq.splice(idx, 1, left, right)
    selectedIdxs = new Set()
    renderActionLane()
    toast('已在 ' + fmt(atTime) + ' 处剪切「' + b.name + '」')
    return true
  }
  // "在播放头处分割"按钮的核心逻辑：播放头当前压在哪个动作块上就切哪个。跟"刀片模式点击块"
  // 共用下面的 splitBlockAt，差别只在"在哪切"这个时间点从哪来——这里从播放头拿，attachBlockEvents
  // 里刀片模式点击块时是从点击位置的像素换算拿，两条路径互不干扰、各自独立触发。
  function cutAtPlayhead() {
    const t = phPos / 100 * curDenom()
    const idx = seq.findIndex(b => t > b.start + MIN_CUT_PIECE && t < b.start + b.dur - MIN_CUT_PIECE)
    if (idx < 0) { toast('播放头当前没有压在动作块上，没法剪切'); return false }
    return splitBlockAt(idx, t)
  }

  function formatBlockDur(b) {
    const rateTxt = (b.rate && Math.abs(b.rate - 1) > 0.01) ? ` ×${b.rate.toFixed(2)}` : ''
    return `${b.dur.toFixed(2)}s${rateTxt}`
  }
  function positionBlock(div, b) {
    const denom = curDenom()
    // 之前宽度公式里减了 0.6 个百分点，是留给相邻块之间一条看不见的呼吸缝——但现在有了 gap-block/seq-blank
    // 这种真正贴合两块中缝的过渡/空白标记，它们的居中定位算的是块的"真实时间边界"，跟这个-0.6的收缩量对不上，
    // 导致标记跟左边块之间还是漏了一截白边。改成块严格按真实时间边界渲染，边缘对边缘，不再自己留缝。
    div.style.left = (b.start / denom * 100) + '%'
    div.style.width = Math.max(1.2, b.dur / denom * 100) + '%'
    const durEl = div.querySelector('.blockdur')
    if (durEl) durEl.textContent = formatBlockDur(b)
  }

  let snapEnabled = false // 磁吸开关按钮去掉了，行为保留但默认关闭
  let multiSelectMode = false // 多选模式：开启后点选块不用按住 Shift/Ctrl 也能累加选中
  let panMode = false // 拖动模式：开启后在轨道空白处拖拽是平移时间窗口，不是拖动播放头/选块
  let bladeMode = false // 刀片模式：开启后点击动作块不再是选中/拖拽，而是在点击的那个位置把这个块切成两段
  let selectedIdxs = new Set()
  let blockDivs = []

  let undoStack = [], redoStack = []
  function snapshotSeq() { return JSON.parse(JSON.stringify(seq)) }
  function pushUndo(prevSnapshot) {
    undoStack.push(prevSnapshot)
    if (undoStack.length > 50) undoStack.shift()
    redoStack = []
    updateUndoRedoBtns()
  }
  function updateUndoRedoBtns() {
    $('undoBtn').disabled = undoStack.length === 0
    $('redoBtn').disabled = redoStack.length === 0
  }
  function doUndo() {
    if (!undoStack.length) return
    redoStack.push(snapshotSeq())
    seq = undoStack.pop()
    selectedIdxs = new Set()
    renderActionLane()
    toast('已撤销')
    updateUndoRedoBtns()
  }
  function doRedo() {
    if (!redoStack.length) return
    undoStack.push(snapshotSeq())
    seq = redoStack.pop()
    selectedIdxs = new Set()
    renderActionLane()
    toast('已重做')
    updateUndoRedoBtns()
  }
  $('undoBtn').addEventListener('click', doUndo)
  $('redoBtn').addEventListener('click', doRedo)
  const keydownHandler = e => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
    e.preventDefault()
    if (e.shiftKey) doRedo(); else doUndo()
  }
  document.addEventListener('keydown', keydownHandler)
  cleanupFns.push(() => document.removeEventListener('keydown', keydownHandler))

  function attachBlockEvents(div, i) {
    let mode = null, startX = 0, moved = false
    let groupIdxs = []
    let startPos = {}
    let moveLeftBound = 0, moveRightBound = 0
    let resizeRightBoundOf = {}
    let resizeLeftBoundOf = {}
    let dragSnapshot = null

    div.addEventListener('pointerdown', e => {
      if (bladeMode) {
        // 刀片模式下点块不进入选中/拖拽/缩放——按点击的像素位置换算成时间，直接在那切一刀
        // （跟 seekToClientX 用的是同一套"clientX → 时间"换算，保证点哪切哪，不会跟播放头对不上）。
        const rect = lane.getBoundingClientRect()
        const denom = curDenom()
        const t = Math.max(0, Math.min(denom, (e.clientX - rect.left) / rect.width * denom))
        splitBlockAt(i, t)
        e.stopPropagation()
        return
      }
      if (panMode) return // 拖动模式下点在块上也不进入移动/缩放，交给外层轨道去平移时间窗口
      mode = e.target.classList.contains('reshandle-left') ? 'resize-left'
        : e.target.classList.contains('reshandle-right') ? 'resize-right'
        : 'move'
      startX = e.clientX; moved = false
      dragSnapshot = snapshotSeq()
      groupIdxs = (selectedIdxs.has(i) && selectedIdxs.size > 1) ? [...selectedIdxs] : [i]
      groupIdxs.forEach(idx => { startPos[idx] = { start: seq[idx].start, dur: seq[idx].dur } })

      if (mode === 'move') {
        const groupMinStart = Math.min(...groupIdxs.map(idx => seq[idx].start))
        const groupMaxEnd = Math.max(...groupIdxs.map(idx => seq[idx].start + seq[idx].dur))
        moveLeftBound = 0; moveRightBound = curDenom()
        seq.forEach((b, j) => {
          if (groupIdxs.includes(j)) return
          if (b.start + b.dur <= groupMinStart + 0.001) moveLeftBound = Math.max(moveLeftBound, b.start + b.dur + MIN_GAP)
          if (b.start >= groupMaxEnd - 0.001) moveRightBound = Math.min(moveRightBound, b.start - MIN_GAP)
        })
      } else if (mode === 'resize-right') {
        resizeRightBoundOf = {}
        groupIdxs.forEach(idx => {
          const s = seq[idx].start, d = seq[idx].dur
          let rb = curDenom()
          seq.forEach((b, j) => {
            if (groupIdxs.includes(j)) return
            if (b.start >= s + d - 0.001) rb = Math.min(rb, b.start - MIN_GAP)
          })
          resizeRightBoundOf[idx] = rb
        })
      } else {
        resizeLeftBoundOf = {}
        groupIdxs.forEach(idx => {
          const s = seq[idx].start
          let lb = 0
          seq.forEach((b, j) => {
            if (groupIdxs.includes(j)) return
            if (b.start + b.dur <= s + 0.001) lb = Math.max(lb, b.start + b.dur + MIN_GAP)
          })
          resizeLeftBoundOf[idx] = lb
        })
      }
      div.classList.add('dragging')
      div.setPointerCapture(e.pointerId)
      e.stopPropagation()
    })

    div.addEventListener('pointermove', e => {
      if (!mode) return
      if (Math.abs(e.clientX - startX) > 3) moved = true
      const denom = curDenom()
      const rect = lane.getBoundingClientRect()
      const deltaSec = (e.clientX - startX) / rect.width * denom
      const snapSec = snapEnabled ? 8 / rect.width * denom : 0

      if (mode === 'move') {
        const groupMinStart = Math.min(...groupIdxs.map(idx => startPos[idx].start))
        const groupMaxEnd = Math.max(...groupIdxs.map(idx => startPos[idx].start + startPos[idx].dur))
        let d = deltaSec
        d = Math.max(moveLeftBound - groupMinStart, Math.min(d, moveRightBound - groupMaxEnd))
        if (Math.abs((groupMinStart + d) - moveLeftBound) < snapSec) d = moveLeftBound - groupMinStart
        else if (Math.abs((groupMaxEnd + d) - moveRightBound) < snapSec) d = moveRightBound - groupMaxEnd
        groupIdxs.forEach(idx => {
          seq[idx].start = startPos[idx].start + d
          positionBlock(blockDivs[idx], seq[idx])
        })
      } else if (mode === 'resize-right') {
        let d = deltaSec
        groupIdxs.forEach(idx => {
          const maxD = resizeRightBoundOf[idx] - startPos[idx].start - startPos[idx].dur
          d = Math.min(d, maxD)
        })
        const minDur = Math.min(...groupIdxs.map(idx => startPos[idx].dur))
        d = Math.max(d, 0.5 - minDur)
        groupIdxs.forEach(idx => {
          let nd = Math.max(0.5, startPos[idx].dur + d)
          if (Math.abs((startPos[idx].start + nd) - resizeRightBoundOf[idx]) < snapSec) nd = resizeRightBoundOf[idx] - startPos[idx].start
          const nat = naturalDur[seq[idx].name]
          if (nat) {
            nd = Math.max(nat / MAX_RATE, Math.min(nd, nat / MIN_RATE))
            seq[idx].rate = +(nat / nd).toFixed(3)
          }
          seq[idx].dur = nd
          positionBlock(blockDivs[idx], seq[idx])
        })
      } else {
        // 左缘拖拽：跟右缘对称，只是锚点换成"结束时间不动"——拖动量 d 同时加到 start 上、从 dur 里减掉。
        let d = deltaSec
        groupIdxs.forEach(idx => {
          const minD = resizeLeftBoundOf[idx] - startPos[idx].start
          d = Math.max(d, minD)
        })
        const minDur = Math.min(...groupIdxs.map(idx => startPos[idx].dur))
        d = Math.min(d, minDur - 0.5)
        groupIdxs.forEach(idx => {
          let ns = startPos[idx].start + d
          let nd = startPos[idx].dur - d
          if (Math.abs(ns - resizeLeftBoundOf[idx]) < snapSec) {
            const adj = resizeLeftBoundOf[idx] - ns
            ns += adj; nd -= adj
          }
          const nat = naturalDur[seq[idx].name]
          if (nat) {
            const clampedNd = Math.max(nat / MAX_RATE, Math.min(nd, nat / MIN_RATE))
            ns += (nd - clampedNd)
            nd = clampedNd
            seq[idx].rate = +(nat / nd).toFixed(3)
          }
          seq[idx].start = ns
          seq[idx].dur = nd
          positionBlock(blockDivs[idx], seq[idx])
        })
      }
      // 拖动过程中实时刷新过渡缝隙：位置跟着挪动的块走，时长跟着 reshandle 拉伸的块自动变长/变短
      // （过渡时长是右边动作时长的固定比例，动作时长一变，过渡秒数跟着重新换算，不用手动回来调）
      renderGaps()
      updateStatsOnly()
      refreshTrackGeometry(); renderTimeRuler(); renderGridOverlay()
    })

    div.addEventListener('pointerup', e => {
      mode = null; div.classList.remove('dragging')
      try { div.releasePointerCapture(e.pointerId) } catch (_) {}
      if (moved) { pushUndo(dragSnapshot); renderGaps() }
      if (!moved) {
        if (e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode) {
          if (selectedIdxs.has(i)) selectedIdxs.delete(i); else selectedIdxs.add(i)
        } else {
          selectedIdxs = new Set([i])
        }
        renderActionLane()
      }
    })
  }

  function renderActionLane() {
    updatePoolUsage()
    lane.querySelectorAll('.track-block').forEach(e => e.remove())
    blockDivs = []
    seq.forEach((b, i) => {
      const div = document.createElement('div')
      div.className = 'track-block' + (selectedIdxs.has(i) ? ' selected' : '')
      // 之前这几行被 CSS 里 background/color 加了 !important 盖掉了，方块实际上一直显示的是主题色，
      // 跟右侧动作库方框对不上——现在改成实心填充这个动作的颜色（不是浅色调），配白字，同一个动作在
      // 两边看到的就是同一个颜色，且不会被主题色盖掉。
      const c = colorForAction(b.name)
      div.style.background = c
      div.style.color = '#fff'
      positionBlock(div, b)
      div.innerHTML = `<span class="reshandle reshandle-left" title="拖拽左缘调整时长，联动播放速率(rate)"></span><span class="blocklabel">${b.name}</span><span class="blockdur">${formatBlockDur(b)}</span><span class="reshandle reshandle-right" title="拖拽右缘调整时长，联动播放速率(rate)"></span>`
      blockDivs[i] = div
      lane.appendChild(div)
      attachBlockEvents(div, i)
    })
    renderGaps()
    updateStatsOnly()
    updatePreviewEmptyState()
    resetDownstream(JSON.stringify([getSortedSeq().map(b => [b.name, +b.start.toFixed(3), +b.dur.toFixed(3), b.rate]), transitions]))
    refreshTrackGeometry(); renderTimeRuler(); renderGridOverlay()
  }

  function renderGaps() {
    lane.querySelectorAll('.gap-block, .gap-growfill, .seq-blank').forEach(e => e.remove())
    const sorted = getSortedSeq()
    const denom = curDenom()
    for (let k = 0; k < sorted.length - 1; k++) {
      const left = sorted[k], right = sorted[k + 1]
      const leftEnd = left.start + left.dur
      // 两个动作块在数据上不一定是首尾相接的——用户可以把某个动作块自由拖到轨道后面留出空白间隔。
      // 这种"真空隙"和"过渡强度"是两回事：真空隙里没有东西可blend，不能硬套过渡控件，
      // 否则过渡标记会锚在左边块的结尾、但右边块的开头在更远处，视觉上就是一个悬空的东西。
      // 所以这里先判断是不是真的首尾相接，是的话才当成"过渡"处理；不是的话画一段如实贴合两块的空白间隔提示。
      if (right.start > leftEnd + 0.03) {
        const blank = document.createElement('div')
        blank.className = 'seq-blank'
        const blankLeftPct = leftEnd / denom * 100
        const blankRightPct = right.start / denom * 100
        blank.style.left = blankLeftPct + '%'
        blank.style.width = (blankRightPct - blankLeftPct) + '%'
        blank.title = `空白间隔 ${(right.start - leftEnd).toFixed(2)}s（拖动左右动作块可以消除这段空白）`
        lane.appendChild(blank)
        continue
      }
      const tr = ensureTransition(left.id, right.dur)
      const maxBlend = right.dur * MAX_TRANSITION_FRAC
      const blendSeconds = blendSecondsOf(tr, right.dur)
      const tip = `拖动调节过渡强度（当前${blendSeconds.toFixed(2)}s = 右边动作时长的${Math.round(tr.blendFraction * 100)}%）；左右任一动作时长变化时，过渡时长会按这个比例自动跟着变；最长不超过右边动作自身时长的${Math.round(MAX_TRANSITION_FRAC * 100)}%即${maxBlend.toFixed(2)}s。点一下（不拖动）可单独补帧预览这一段`
      // 固定宽度、整条通高的竖条,卡在两块交界正中心,天然紧贴左右两个动作块——作为抓手和"这里有过渡"的常驻标记。
      const div = document.createElement('div')
      div.className = 'gap-block ' + tr.status
      div.style.left = (leftEnd / denom * 100) + '%'
      div.dataset.leftId = left.id // 播放头落在这条过渡窄条的像素范围内时，靠这个 id 找到它、单独高亮
      div.title = tip
      div.innerHTML = `
        <div class="gap-fill"></div>
        <span class="gap-numlabel">${blendSeconds.toFixed(2)}s</span>`
      lane.appendChild(div)
      // 拖动时长会实时缩短/拉长的可视化：一条贴在动作块底部空白处（不会挡到垂直居中的文字）的宽度条，
      // 宽度按 blendFraction 占右边动作自身时长的比例实时变化，拖动的时候能亲眼看到它跟着变长变短。
      const rightPct = right.dur / denom * 100
      const coveragePct = tr.blendFraction * rightPct
      const grow = document.createElement('div')
      grow.className = 'gap-growfill ' + tr.status
      grow.style.left = (leftEnd / denom * 100) + '%'
      grow.style.width = coveragePct + '%'
      grow.title = tip
      lane.appendChild(grow)
      attachGapEvents(div, left, right, tr, grow)
    }
  }

  function attachGapEvents(div, left, right, tr, grow) {
    let dragging = false, moved = false, startX = 0, startBlend = 0
    let liveTimer = null
    const scheduleLivePreview = () => {
      clearTimeout(liveTimer)
      liveTimer = setTimeout(() => previewGapTransition(left, right, tr), 260)
    }
    div.addEventListener('pointerdown', e => {
      dragging = true; moved = false
      startX = e.clientX; startBlend = blendSecondsOf(tr, right.dur)
      try { div.setPointerCapture(e.pointerId) } catch (_) {}
      div.classList.add('dragging')
      grow.classList.add('dragging')
      e.stopPropagation()
    })
    div.addEventListener('pointermove', e => {
      if (!dragging) return
      const denom = curDenom()
      const rect = lane.getBoundingClientRect()
      if (Math.abs(e.clientX - startX) > 3) moved = true
      const deltaSec = (e.clientX - startX) / rect.width * denom
      const maxBlend = right.dur * MAX_TRANSITION_FRAC
      let nb = startBlend + deltaSec
      nb = Math.max(0, Math.min(nb, maxBlend))
      tr.blendFraction = right.dur > 0 ? nb / right.dur : 0
      const blendSeconds = blendSecondsOf(tr, right.dur)
      const numLabel = div.querySelector('.gap-numlabel')
      if (numLabel) numLabel.textContent = blendSeconds.toFixed(2) + 's'
      const rightPct = right.dur / denom * 100
      grow.style.width = (tr.blendFraction * rightPct) + '%'
      if (tr.status !== 'idle') {
        tr.status = 'idle'; tr.resultText = null
        div.className = 'gap-block dragging idle'
        grow.className = 'gap-growfill dragging idle'
      }
      scheduleLivePreview()
    })
    div.addEventListener('pointerup', e => {
      dragging = false
      try { div.releasePointerCapture(e.pointerId) } catch (_) {}
      div.classList.remove('dragging')
      grow.classList.remove('dragging')
      clearTimeout(liveTimer)
      previewGapTransition(left, right, tr)
    })
  }

  async function previewGapTransition(left, right, tr) {
    tr.status = 'generating'; renderGaps()
    const blendDur = blendSecondsOf(tr, right.dur)
    try {
      const res = await fetch(BACKEND + '/api/blendChain', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ name: left.name, rate: left.rate || 1 }, { name: right.name, rate: right.rate || 1 }],
          transitions: [{ halflife: tr.halflife, blendSeconds: blendDur }]
        })
      })
      const text = await res.text()
      if (!res.ok) throw new Error(text)
      tr.status = 'ready'; tr.resultText = text; tr.errMsg = ''
      renderGaps()
      loadRealBvhText(text, `过渡预览：${left.name} → ${right.name}（${blendDur.toFixed(2)}s）`)
      toast(`已补帧：${left.name} → ${right.name}`)
    } catch (err) {
      tr.status = 'error'; tr.errMsg = String(err)
      renderGaps()
      toast('补帧失败：' + err + '（后端 ' + BACKEND + ' 是否已启动？）')
    }
  }


  function updateStatsOnly() {
    const windowDur = curDenom()
    const usedDur = seq.reduce((s, b) => s + b.dur, 0)
    const end = spanEnd()
    actionCount.value = seq.length
    totalDur.value = usedDur
    $('timeLbl').textContent = '0:00/' + fmt(usedDur)
    const warn = $('overflowWarn')
    if (end > windowDur + 0.05) {
      warn.style.display = 'block'
      warn.textContent = `⚠ 动作序列末端 ${end.toFixed(1)}s 已超出裁剪窗口 ${windowDur.toFixed(1)}s，超出部分显示会被裁切，可拖拽调整位置/时长或扩大裁剪区间`
    } else warn.style.display = 'none'
  }

  function addAction(name) {
    pushUndo(snapshotSeq())
    const id = nextSeqId++
    const item = { id, name, start: spanEnd(), dur: naturalDur[name] || 3.2, rate: 1.0 }
    seq.push(item)
    renderActionLane()
    toast('已加入：' + name)
    if (!naturalDur[name]) {
      ensureAtomicDuration(name).then(d => {
        if (seq.includes(item) && item.rate === 1.0) { item.dur = d; renderActionLane() }
      }).catch(() => {})
    }
  }
  function clearSeq() {
    if (seq.length) pushUndo(snapshotSeq())
    seq = []; transitions = {}; selectedIdxs = new Set(); renderActionLane()
  }
  $('clearSeqBtn').addEventListener('click', () => {
    if (!seq.length) { toast('序列已经是空的'); return }
    clearSeq(); toast('已清空序列')
  })

  const multiSelectToggleBtn = $('multiSelectToggleBtn')
  multiSelectToggleBtn.addEventListener('click', () => {
    multiSelectMode = !multiSelectMode
    multiSelectToggleBtn.classList.toggle('active', multiSelectMode)
    toast('多选模式已' + (multiSelectMode ? '开启：直接点选即可累加' : '关闭'))
  })
  const panToggleBtn = $('panToggleBtn')
  panToggleBtn.addEventListener('click', () => {
    panMode = !panMode
    panToggleBtn.classList.toggle('active', panMode)
    lane.style.cursor = panMode ? 'grab' : ''
    toast('拖动模式已' + (panMode ? '开启：拖拽轨道空白处平移时间窗口' : '关闭'))
  })
  // 剪切拆成两个互不相干的独立控件，照抄 Premiere/剪映各自的真实交互，不要混在一个按钮里：
  // ①"刀片工具"是纯粹的模式开关（Premiere 的 C 键/剃刀工具）——切换它本身绝不改动时间轴任何内容，
  // 只是换了个光标；真正的剪切动作要等用户在这个模式下点某个块才发生，点哪切哪。
  // ②"在播放头处分割"是完全独立的一次性动作（剪映的"分割"按钮/Premiere 的 Ctrl+K）——不进入
  // 任何模式、不改光标，点一下就在当前播放头位置切一刀，切完还是原来什么状态就是什么状态。
  // 之前把这两件事揉进同一个按钮（开启模式的同时顺手剪一刀）会导致"我只是想切换个模式"却在
  // 播放头随便停在哪儿的情况下意外剪出一刀，是这两款真实工具都没有的行为，容易剪错。
  const bladeToggleBtn = $('bladeToggleBtn')
  bladeToggleBtn.addEventListener('click', () => {
    bladeMode = !bladeMode
    bladeToggleBtn.classList.toggle('active', bladeMode)
    lane.classList.toggle('blade-mode', bladeMode)
    toast(bladeMode ? '刀片工具已开启：点击动作块可在点击处剪切' : '刀片工具已关闭')
  })
  $('splitAtPlayheadBtn').addEventListener('click', cutAtPlayhead)
  const metronomeToggleBtn = $('metronomeToggleBtn')
  metronomeToggleBtn.classList.add('active')
  metronomeToggleBtn.addEventListener('click', () => {
    metronomeOn = !metronomeOn
    metronomeToggleBtn.classList.toggle('active', metronomeOn)
    toast('人声数拍已' + (metronomeOn ? '开启' : '关闭'))
    // 正播放中途关掉这个开关，人声数拍音轨要立刻停，不能等这一轮播放完才生效。
    if (noMusicMode) {
      const el = $('countAudioEl')
      if (el) {
        if (metronomeOn && playing) { syncCountToTime(phPos / 100 * curDenom()); el.play().catch(() => {}) }
        else el.pause()
      }
    }
  })
  $('duplicateSelBtn').addEventListener('click', () => {
    if (selectedIdxs.size === 0) { toast('请先在轨道上点选一个或多个片段（Shift/Ctrl+点选可多选）'); return }
    pushUndo(snapshotSeq())
    const idxs = [...selectedIdxs].sort((a, b) => a - b)
    // 整体紧接着粘到选区末尾，多选时彼此的相对位置和间隔原样保留，不是各自分别贴到自己原位置后面。
    const groupMinStart = Math.min(...idxs.map(idx => seq[idx].start))
    const groupMaxEnd = Math.max(...idxs.map(idx => seq[idx].start + seq[idx].dur))
    const offset = groupMaxEnd - groupMinStart + MIN_GAP
    const newIdxs = []
    idxs.forEach(idx => {
      const b = seq[idx]
      seq.push({ ...b, id: nextSeqId++, start: b.start + offset })
      newIdxs.push(seq.length - 1)
    })
    selectedIdxs = new Set(newIdxs)
    renderActionLane()
    toast('已复制 ' + idxs.length + ' 个片段')
  })
  $('deleteSelBtn').addEventListener('click', () => {
    if (selectedIdxs.size === 0) { toast('请先在轨道上点选一个或多个片段（Shift/Ctrl+点选可多选）'); return }
    pushUndo(snapshotSeq())
    const names = [...selectedIdxs].sort((a, b) => a - b).map(idx => seq[idx].name)
    ;[...selectedIdxs].sort((a, b) => b - a).forEach(idx => seq.splice(idx, 1))
    selectedIdxs = new Set()
    renderActionLane()
    toast('已删除：' + names.join('、'))
  })
  $('gotoStartBtn').addEventListener('click', () => {
    stopPlayback()
    phPos = 0; reachedEnd = false; positionPlayheadOverlay()
    syncMusicToTime(0); syncCountToTime(0)
    $('scrub').value = 0
    updatePlayheadTimeLabel()
  })

  function seekToClientX(clientX) {
    const wrap = $('tracksWrap')
    const wrapRect = wrap.getBoundingClientRect()
    const laneWidth = wrapRect.width - SEQTOOLS_COL_RESERVE
    const pct = Math.max(0, Math.min(100, (clientX - wrapRect.left - SEQTOOLS_COL_RESERVE) / laneWidth * 100))
    phPos = pct
    reachedEnd = false
    positionPlayheadOverlay()
    const denom = curDenom()
    syncMusicToTime(phPos / 100 * denom); syncCountToTime(phPos / 100 * denom)
    $('scrub').value = phPos
    updatePlayheadTimeLabel()
  }
  function bindScrubDrag(elm, autoplayOnDown) {
    let dragging = false
    elm.addEventListener('pointerdown', e => {
      if (panMode) return // 拖动模式下这个按下交给 bindPanDrag 处理（平移时间窗口），不走 seek
      dragging = true; elm.setPointerCapture(e.pointerId)
      stopPlayback()
      seekToClientX(e.clientX)
      if (autoplayOnDown) startPlayback()
      e.stopPropagation()
    })
    elm.addEventListener('pointermove', e => { if (dragging) seekToClientX(e.clientX) })
    elm.addEventListener('pointerup', e => { dragging = false; try { elm.releasePointerCapture(e.pointerId) } catch (_) {} })
  }
  // 拖动模式：跟上面覆盖预览窗全曲选择器里"拖动 trimWindow 平移选段"是同一套数学，只是换成在放大后的
  // 轨道(action/music lane)上操作、参照的是当前缩放窗口 curDenom() 而不是全曲时长。
  function bindPanDrag(elm) {
    let dragging = false, startX = 0, startTrimStart = 0, startTrimEnd = 0, denomAtStart = 0
    elm.addEventListener('pointerdown', e => {
      if (!panMode) return
      dragging = true
      try { elm.setPointerCapture(e.pointerId) } catch (_) {}
      startX = e.clientX
      startTrimStart = trim.start; startTrimEnd = trim.end
      denomAtStart = curDenom()
      lane.style.cursor = 'grabbing'
      e.stopPropagation()
    })
    elm.addEventListener('pointermove', e => {
      if (!dragging) return
      const wrapRect = $('tracksWrap').getBoundingClientRect()
      const laneWidth = wrapRect.width - SEQTOOLS_COL_RESERVE
      const dur = startTrimEnd - startTrimStart
      const dt = -(e.clientX - startX) / laneWidth * denomAtStart
      const maxDur = noMusicMode ? Math.max(spanEnd() + 20, startTrimEnd) : musicOptions[musicIdx].duration
      let ns = startTrimStart + dt, ne = startTrimEnd + dt
      if (ns < 0) { ns = 0; ne = dur }
      if (ne > maxDur) { ne = maxDur; ns = maxDur - dur }
      trim.start = ns; trim.end = ne
      syncAll()
    })
    elm.addEventListener('pointerup', e => {
      dragging = false
      try { elm.releasePointerCapture(e.pointerId) } catch (_) {}
      lane.style.cursor = panMode ? 'grab' : ''
    })
  }
  bindScrubDrag(lane, true)
  bindPanDrag(lane)
  bindScrubDrag($('timeRuler'), false)
  bindScrubDrag($('playheadHandle'), false)

  let playing = false, phPos = 0, phTimer, reachedEnd = false

  // 页面刚进来不默认选中任何一首歌（musicIdx 初始就是 null），这里不再调用
  // selectWholeSongAsDefault()——用户自己从上面选定音乐里选了之后，musicSel 的 change
  // 监听里才会触发"整曲全选"。
  rebuildMusicView()
  syncAll()
  renderActionLane()
  const beatResizeObserver = new ResizeObserver(() => renderGridOverlay())
  beatResizeObserver.observe($('tracksWrap'))
  cleanupFns.push(() => beatResizeObserver.disconnect())

  cleanupFns.push(() => { if (skelStop0) skelStop0() })

  // 播放头走到哪，中间预览窗口就实时切到对应动作在那个时刻的真实姿态（含 reshandle 拖出来的变速 rate）
  let scrubLoadedName = null
  function enterScrubPreview() {
    if ($('editBadge').textContent === 'REAL · 跟随播放头') return
    focusedPreview.value = 'main' // 播放头开始动了，画面理应可见——如果用户正停在重定向/仿真的单独查看上，切回默认标签
    $('skelCanvas').style.display = 'none'
    $('atomicSkelCanvas').style.display = ''
    $('atomicPlayBtn').style.display = 'none'
    $('playBtn').style.display = 'flex'
    const badge = $('editBadge')
    badge.textContent = 'REAL · 跟随播放头'
    badge.className = 'badge warn'
  }
  function seekRealPreviewToTime(idx, t) {
    if (idx < 0) return
    const b = seq[idx]
    // clipOffset：这个块如果是刀片工具切出来的"后半段"，它在原始动作素材里不是从头播的，
    // 而是接着切点那一帧继续——不加这个偏移，回放到这块时画面会跳回动作开头，看着像重播了一遍。
    const localT = (b.clipOffset || 0) + (t - b.start) * (b.rate || 1)
    const p = poolItems.find(p => p.name === b.name)
    if (!p) return
    enterScrubPreview()
    // 每次都清一下：不管是不是新加载了动作，都不能留着上一次单独补帧预览时的旧文字
    // （那会显示"过渡预览"字样，和当前实际画面对不上）——具体动作名/进度这类说明文字按要求去掉了
    $('editLabel').textContent = ''
    if (scrubLoadedName !== b.name) {
      scrubLoadedName = b.name
      loadAtomicBvhAt(p.bvh, localT)
    } else if (currentAction) {
      currentAction.time = Math.max(0, localT)
      if (mixer) mixer.update(0)
    }
  }
  function updatePlayheadTimeLabel() {
    const t = phPos / 100 * curDenom()
    const idx = seq.findIndex(b => t >= b.start && t < b.start + b.dur)
    $('playheadTC').textContent = idx >= 0 ? `${fmt(t)} · ${seq[idx].name}` : fmt(t)

    // 过渡窄条（.gap-block）是固定 9px 宽、卡在两个衔接动作交界时间点上的常驻标记，不是它自己独占一段
    // 时间。播放头落在这 9px 对应的时间容差内时，应该把这条过渡窄条本身点亮、两边动作块都不再单独
    // 描边——否则永远只会高亮左边那个动作块，视觉上看着像是把半条过渡窄条也框进了"动作"里，分不清
    // 当前到底是在播动作还是在过渡混合。
    const laneWidth = lane.clientWidth || 1
    const gapHalfTimeSpan = (9 / 2) / laneWidth * curDenom()
    let inTransitionLeftId = null
    const sorted = getSortedSeq()
    for (let k = 0; k < sorted.length - 1; k++) {
      const boundary = sorted[k].start + sorted[k].dur
      if (Math.abs(sorted[k + 1].start - boundary) < 0.03 && Math.abs(t - boundary) <= gapHalfTimeSpan) {
        inTransitionLeftId = sorted[k].id
        break
      }
    }
    blockDivs.forEach((div, i) => { if (div) div.classList.toggle('current', i === idx && inTransitionLeftId === null) })
    lane.querySelectorAll('.gap-block').forEach(g => {
      g.classList.toggle('current', inTransitionLeftId !== null && g.dataset.leftId === String(inTransitionLeftId))
    })
    seekRealPreviewToTime(idx, t)
  }
  // 音乐轨道现在可能同时摆着好几个互相独立的片段（各自的 srcStart/srcEnd/start/rate），不再是
  // "从 trim.start 开始一条连续音乐播到底"——播放头(absTime，时间轴绝对秒数)落在哪个片段的
  // [start, start+时长) 区间里，就把 <audio> 对齐到那个片段内部对应的素材位置（换算式：
  // srcStart + (absTime - clip.start) * rate）、setPlaybackRate(rate) 之后继续播；播放头落在
  // 片段之间的空白间隔里，就是没有片段覆盖，直接静音(pause)，等下次落进某个片段范围再重新起播。
  let activeMusicClipId = null
  function musicClipAt(t) {
    return musicClips.find(c => t >= c.start && t < c.start + musicClipDur(c)) || null
  }
  function syncMusicToTime(absTime) {
    if (noMusicMode) return
    const el = $('musicAudioEl')
    if (!el) return
    const clip = musicClipAt(Math.max(0, absTime))
    if (!clip) { activeMusicClipId = null; el.pause(); return }
    const wantFile = clipMusic(clip).file
    if (wantFile && el.src !== new URL(wantFile, window.location.href).href) el.src = wantFile
    const localT = clip.srcStart + (absTime - clip.start) * (clip.rate || 1)
    const enteringNewClip = activeMusicClipId !== clip.id
    activeMusicClipId = clip.id
    el.playbackRate = clip.rate || 1
    if (enteringNewClip || Math.abs(el.currentTime - localT) > 0.35) el.currentTime = Math.max(0, localT)
    if (playing) el.play().catch(() => {}); else el.pause()
  }
  // 人声数拍音轨用的是"这次播放窗口内已经过去多久"（elapsedTime），不是歌曲里的绝对秒数——
  // 它压根不是某首歌的一段，就是从第一拍"1"开始数的一条独立音轨，播放窗口一开始它就从头数，
  // 跟 trim.start 这种"歌曲内绝对位置"没关系。超过录制时长（8个"八"）就用取余循环回开头，
  // 配合 <audio loop> 兜底。
  function syncCountToTime(elapsedTime) {
    if (!noMusicMode) return
    const el = $('countAudioEl')
    if (!el || !el.src) return
    const dur = el.duration
    el.currentTime = (dur && isFinite(dur) && dur > 0) ? (Math.max(0, elapsedTime) % dur) : Math.max(0, elapsedTime)
  }
  function startPlayback() {
    playing = true
    reachedEnd = false
    $('playBtn').textContent = '⏸'
    $('playBtn').title = '暂停'
    clearInterval(phTimer)
    const denom = curDenom()
    const stopPct = Math.min(Math.max(spanEnd(), musicClipsEnd()), denom) / denom * 100
    const elapsed0 = phPos / 100 * denom
    if (!noMusicMode) {
      syncMusicToTime(elapsed0) // 浏览器自动播放策略偶尔会拒绝 play()，内部静默失败，不影响播放头本身照常走
    } else if (metronomeOn) {
      const el = $('countAudioEl')
      if (el && el.src) {
        syncCountToTime(elapsed0)
        el.play().catch(() => {})
      }
    }
    phTimer = setInterval(() => {
      phPos += (60 / 1000) / denom * 100
      if (phPos >= stopPct) {
        phPos = stopPct
        reachedEnd = true
        positionPlayheadOverlay()
        $('scrub').value = phPos
        updatePlayheadTimeLabel()
        stopPlayback()
        return
      }
      // 音乐轨道上可能有好几个独立片段，播放头每一 tick 都要check一下是不是刚好跨进/跨出了
      // 某个片段的边界（进新片段要重新起播+换 rate，跨进空白间隔要静音）——不像以前单一连续
      // 音乐窗口那样起播一次靠 <audio> 自己的时钟走到底就行。
      if (!noMusicMode) syncMusicToTime(phPos / 100 * denom)
      positionPlayheadOverlay()
      $('scrub').value = phPos
      updatePlayheadTimeLabel()
    }, 60)
  }
  function stopPlayback() {
    playing = false
    $('playBtn').textContent = '▶'
    $('playBtn').title = '播放'
    clearInterval(phTimer)
    if (!noMusicMode) {
      const el = $('musicAudioEl')
      if (el) el.pause()
    } else {
      const el = $('countAudioEl')
      if (el) el.pause()
    }
  }
  cleanupFns.push(() => clearInterval(phTimer))
  $('playBtn').addEventListener('click', () => {
    if (playing) { stopPlayback(); return }
    if (previewPlaying) stopMusicPreview() // 跟"仅播放音乐"预览共用同一个 <audio>，互斥
    ensureAudioGraph()
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
    if (reachedEnd) { phPos = 0; reachedEnd = false; positionPlayheadOverlay(); $('scrub').value = 0; updatePlayheadTimeLabel() }
    startPlayback()
  })
  $('transportBackBtn').addEventListener('click', () => {
    stopPlayback()
    phPos = Math.max(0, phPos - 5)
    reachedEnd = false
    const denom = curDenom()
    syncMusicToTime(phPos / 100 * denom); syncCountToTime(phPos / 100 * denom)
    positionPlayheadOverlay(); $('scrub').value = phPos; updatePlayheadTimeLabel()
  })
  $('transportForwardBtn').addEventListener('click', () => {
    stopPlayback()
    const denom = curDenom()
    const stopPct = Math.min(Math.max(spanEnd(), musicClipsEnd()), denom) / denom * 100
    phPos = Math.min(stopPct, phPos + 5)
    reachedEnd = phPos >= stopPct
    syncMusicToTime(phPos / 100 * denom); syncCountToTime(phPos / 100 * denom)
    positionPlayheadOverlay(); $('scrub').value = phPos; updatePlayheadTimeLabel()
  })
  $('scrub').addEventListener('input', e => {
    phPos = +e.target.value; reachedEnd = false
    const denom = curDenom()
    syncMusicToTime(phPos / 100 * denom); syncCountToTime(phPos / 100 * denom)
    positionPlayheadOverlay(); updatePlayheadTimeLabel()
  })
  updatePlayheadTimeLabel()

  function showRealPreview(active) {
    $('skelCanvas').style.display = active ? 'none' : ''
    $('atomicSkelCanvas').style.display = active ? '' : 'none'
    $('atomicPlayBtn').style.display = active ? 'flex' : 'none'
    $('playBtn').style.display = active ? 'none' : 'flex'
    const badge = $('editBadge')
    badge.textContent = active ? 'REAL · Inertialization' : '编排窗口 · HUMAN FK'
    badge.className = 'badge' + (active ? ' warn' : ' accent')
    if (active) {
      stopPlayback()
      onAtomicTimeUpdateCb = (time) => {
        const denom = curDenom()
        phPos = Math.max(0, Math.min(100, time / denom * 100))
        reachedEnd = false
        positionPlayheadOverlay()
        $('scrub').value = phPos
        updatePlayheadTimeLabel()
      }
    } else {
      onAtomicTimeUpdateCb = null
    }
  }

  // ---- 预览画面宽度固定拉满，用户改拖底边调整高度（进而决定画面整体大小）----
  // 宽度一开始就是面板可用宽度，不再跟着拖动变化；改成拖底边的 handle 调高度——
  // Three.js 渲染器和 mock 2D 画布都是每帧按 canvas.clientWidth/clientHeight 现算比例重新摆的，
  // 不需要死守 16:9，容器多高画面就撑多高，不用额外做letterbox。
  ;(function bindPreviewResize() {
    const handle = $('previewResizeHandle')
    const box = $('mainPreviewBox')
    if (!handle || !box) return
    const MIN_H = 160, MAX_H = 720
    let dragging = false, startY = 0, startHeight = 0
    handle.addEventListener('pointerdown', e => {
      dragging = true
      startY = e.clientY
      startHeight = box.getBoundingClientRect().height
      handle.classList.add('dragging')
      handle.setPointerCapture(e.pointerId)
      e.stopPropagation()
    })
    handle.addEventListener('pointermove', e => {
      if (!dragging) return
      const h = Math.max(MIN_H, Math.min(MAX_H, startHeight + (e.clientY - startY)))
      box.style.height = h + 'px'
      box.style.aspectRatio = 'auto'
    })
    handle.addEventListener('pointerup', e => {
      dragging = false
      handle.classList.remove('dragging')
      try { handle.releasePointerCapture(e.pointerId) } catch (_) {}
    })
  })()
})

onBeforeUnmount(() => {
  cleanupFns.forEach(fn => fn()); cleanupFns = []
  if (retargetSkelStop) retargetSkelStop()
  if (simSkelStop) simSkelStop()
  if (focusedSkelStop) focusedSkelStop()
  Object.values(comboStops).forEach(stop => stop && stop())
  clearInterval(comboProgressTimer)
})
</script>

<template>
  <div ref="root" class="layout2">
    <!-- 中：预览 + 时间轴 -->
    <div class="panel">
      <!-- 嵌套编辑返回条：从节目编排页"＋新建舞蹈"/"✎ 编辑"点进来才有，跟 Premiere 嵌套序列/
           Unity Prefab 编辑模式一个思路——点"‹ 返回"只是关掉这层覆盖层，不做路由跳转，节目那边
           的编排状态原样留着。 -->
      <div class="embed-returnbar" v-if="embedded">
        <button type="button" class="embed-back" @click="emit('close')">‹ 返回节目编排</button>
        <span class="embed-title">正在编辑舞蹈《{{ seqNameModel || '未命名舞蹈' }}》</span>
      </div>
      <!-- 序列名称直接在这（左上角）改，不用跳到右侧某个 tab 里找；"编排"tab 撤掉后名字要有个地方待。
           保存放在名字旁边，因为它是全局动作（存的是整份序列状态），不属于右侧任何一个具体 tab，
           放这样切 tab 也一直看得见。没起过名字时点保存会弹窗先要名字。 -->
      <div class="seqname-row">
        <input type="text" v-model="seqNameModel" placeholder="未命名序列 · 点击命名" class="seqname-input">
        <span class="save-status-badge" :class="isSaved ? 'ok' : 'warn'">{{ isSaved ? '● 已保存' : '● 未保存' }}</span>
        <button type="button" class="btn small primary" @click="doSave">保存</button>
      </div>
      <div class="dance-space-card">
        <div class="dance-space-head">
          <div>
            <div class="panel-title" style="margin:0;">舞蹈最小场地需求</div>
            <div class="space-muted">按当前动作序列估算，保存后可供节目编排引用</div>
          </div>
          <span class="badge" :class="danceSpaceRequirement.status === 'pending' ? 'warn' : 'ok'">{{ danceSpaceRequirement.status === 'pending' ? '待加入动作' : '自动估算' }}</span>
        </div>
        <div class="dance-space-grid">
          <div><span>最小长度</span><b>{{ danceSpaceRequirement.length }} m</b></div>
          <div><span>最小宽度</span><b>{{ danceSpaceRequirement.width }} m</b></div>
          <div><span>建议净高</span><b>{{ danceSpaceRequirement.height }} m</b></div>
        </div>
        <div class="space-muted" style="margin-top:8px;">结果用于节目空间需求汇总；正式演出前需结合目标机型和真机测试复核。</div>
      </div>
      <div class="previewsplit" id="previewSplit">
        <div class="preview-column" id="previewColumn">
        <div class="previewbox" id="mainPreviewBox">
          <!-- 参照剪辑软件"节目/参考"双标签+下划线的切换样式：常驻在画面顶部，不是只在点开时才冒出来的悬浮层。
               默认编排预览('main')一直在；重定向/仿真的标签只在各自生成过结果后才出现，且不会因为切换右侧
               面板的 tab 而消失——生成过几个就留几个。点标签文字＝单独查看这个来源；点标签后面的 ≡ 图标＝
               把这个来源加入/移出下面的分屏对比（凑够 2 个及以上就整个主预览区切换成分屏网格）。 -->
          <div class="preview-tabbar">
            <span class="ptab-group" v-for="w in availableWindows" :key="w.key">
              <button type="button" class="ptab" :class="{ active: comboList.length < 2 && focusedPreview === w.key }" @click="focusedPreview = w.key">{{ w.label }}</button>
              <button type="button" class="ptab-combo" :class="{ on: comboSet.has(w.key) }" title="加入/移出分屏对比" @click="toggleCombo(w.key)">≡</button>
            </span>
            <button type="button" class="combo-playall-btn" v-if="comboList.length >= 2" @click="toggleComboAllPlay">{{ comboAllPlaying ? '⏸ 全部暂停' : '▶ 全部播放' }}</button>
          </div>
          <div class="preview-content">
            <!-- 分屏对比：2 个左右对半、3 个左中右三等分、4 个（上限）2×2 四宫格；每格自己的 mock 骨架循环是
                 独立跑的（不是共用一份播放头），所以每格配一个自己的播放/暂停按钮，另外配一个"全部播放/暂停"
                 一键联动所有格子——这样想单独定住某一个来源细看、或者所有画面一起停下来对比，都方便。 -->
            <div class="preview-combo-grid" :class="'n' + comboList.length" v-if="comboList.length >= 2">
              <div class="combo-pane" v-for="w in comboList" :key="w.key">
                <span class="combo-pane-label">{{ w.label }}</span>
                <button type="button" class="combo-pane-playbtn" @click="toggleComboPlay(w.key)">{{ comboPlayState[w.key] ? '⏸' : '▶' }}</button>
                <canvas :ref="el => (comboCanvases[w.key] = el)"></canvas>
                <!-- 每格自己一条，跟主播放条同款原生样式（浅色轨道+圆环滑块），不是共用底部那一条。
                     mock 循环没有真实可跳转的时间点，这条是纯展示用的播放进度指示，不接受拖拽跳转。 -->
                <input type="range" class="combo-pane-scrub" min="0" max="100" step="0.1"
                  :value="comboProgress[w.key] || 0" style="pointer-events:none;" tabindex="-1">
              </div>
            </div>
            <!-- 默认编排预览：真实 BVH / mock 骨架，元素本身一直挂在 DOM 里不卸载——它们背后还挂着 Three.js
                 的 renderer/DOM canvas 引用，卸载重建会让 renderer 画到一个已经从页面上摘掉的旧 canvas 节点
                 上，之后真实 BVH 预览就再也不会更新画面了；用外层这层 wrap 的 v-show 控制显隐即可。 -->
            <div class="default-preview-wrap" v-show="comboList.length < 2 && (focusedPreview === 'main' || focusedPreview.startsWith('pool:'))">
              <span class="badge accent" id="editBadge" style="display:none;">编排窗口 · HUMAN FK</span>
              <canvas id="skelCanvas" style="width:100%; height:100%; display:none;"></canvas>
              <canvas id="atomicSkelCanvas" style="width:100%; height:100%; display:none;"></canvas>
              <span class="label" id="editLabel" style="display:none;">atomic_action_list 拼接结果 · 供自查流畅度与美观度</span>
              <div class="rlane-empty" id="previewEmptyHint">还没有动作 · 从右侧「动作库」加入序列后可在此预览</div>
            </div>
            <!-- 单独查看重定向/仿真结果 -->
            <canvas v-if="comboList.length < 2 && focusedPreview !== 'main' && !focusedPreview.startsWith('pool:')" ref="focusedCanvas" class="focused-canvas"></canvas>
          </div>
        </div>
        <!-- 拖拽手柄放在整块（画面+播放条）的最下面，而不是卡在画面和播放条中间的接缝上——
             之前卡在接缝上，两者视觉已经融成一块了，手柄悬在中间就很突兀。 -->
        <div class="preview-resize-handle" id="previewResizeHandle" title="拖动调整预览画面宽度"></div>
        </div>
      </div>

      <div class="timeline-wrap" style="margin-top:6px;">

        <div id="fullSongOverviewBlock">
          <div class="lanehead lanehead-emphasis">
            <span class="track-label" style="width:auto;">音乐轨道 · 全曲选择器</span>
            <button type="button" class="btn small ghost" id="toggleOverviewBtn" style="padding:3px 10px;">展开 ▼</button>
          </div>
          <div id="overviewWrap" style="display:none; margin-top:8px;">
            <!-- 原来"编排"tab里的选歌/取消音乐+手动BPM 搬到这——都在同一个音乐区域里，不用再跳去另一个tab找。
                 时间段模板/开始结束时间这些更细的裁剪控件保留在这里但不单独强调，日常用不太到。 -->
            <div class="field">
              <label>选定音乐</label>
              <div class="combo" id="musicCombo">
                <input type="text" id="musicComboInput" placeholder="按名称搜索或选择…" autocomplete="off">
                <div class="combo-list" id="musicComboList"></div>
              </div>
              <select id="musicSel" style="display:none;"></select>
            </div>
            <div class="field" id="manualBpmField" style="display:none;">
              <label>节拍参考 BPM（无音乐时指定，人声数拍会跟着这个数值走）</label>
              <select id="manualBpmSelect"></select>
            </div>
            <!-- 人声数拍音轨：不可见，没有原生控件——播放/暂停/跳转都由 #playBtn/#scrub 驱动
                 （见 loadCountAudio/syncCountToTime），不单独露出一套音频控件。 -->
            <audio id="countAudioEl" preload="none" style="display:none;"></audio>
            <!-- 只有这块波形可视化是"真的有一首歌在放"才有意义的——无音乐模式下隐藏它就够了，
                 不能像以前那样把整个 #fullSongOverviewBlock（连同上面的搜索/选歌下拉）一起藏起来，
                 不然切到无音乐之后就再也找不到入口切回来选歌了。 -->
            <div id="musicWaveformBlock">
              <div class="lanehead" style="margin-bottom:6px;">
                <span class="track-label">音乐段落</span>
                <div class="lanehead-right">
                  <span class="selection-status" id="selectionStatus">已选 0/0</span>
                  <button type="button" class="btn small ghost" id="playMusicOnlyBtn">▶ 仅播放音乐</button>
                </div>
              </div>
              <div class="music-lane" id="musicLane">
                <span class="lane-empty-hint" id="musicLaneEmptyHint">还没有选定音乐 · 从上方「选定音乐」里选一首后可在此圈选片段</span>
                <div class="music-sections" id="musicSections"></div>
                <div class="music-wave" id="musicWave"></div>
                <div class="pending-overlay" id="pendingOverlay"></div>
                <div class="trim-mask" id="maskLeft"></div>
                <div class="trim-mask right" id="maskRight"></div>
                <div class="trim-window" id="trimWindow"></div>
                <span class="trim-time start" id="trimTimeStart">0:00</span>
                <span class="trim-time end" id="trimTimeEnd">0:00</span>
                <div class="trim-handle" id="handleStart"></div>
                <div class="trim-handle" id="handleEnd"></div>
              </div>
            </div>
            <p class="panel-note" id="noMusicHint" style="display:none;">无音乐模式下节拍按手动 BPM 生成。</p>
            <div class="locknote" id="lockNote"></div>
          </div>
        </div>

        <div class="beat-controls">
          <label><input type="checkbox" id="beatGridToggle" checked> 小节 / 拍点参考</label>
          <label>缩放<select id="beatZoom" aria-label="时间轴缩放"><option value="1">全览</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option><option value="16">16×</option></select></label>
          <span class="beat-help">深浅底纹区分小节 · 粗线为小节起点 · 细线为拍点；缩远时合并显示</span>
          <div id="clipBeatSettings" class="clip-beat-settings" hidden>
            <span id="clipBeatName" class="clip-beat-name"></span>
            <label>BPM（四分音符）<input id="clipBpm" type="number" min="20" max="300" step="0.1" aria-label="选中片段 BPM"></label>
            <label>拍号<select id="clipMeter" aria-label="选中片段拍号"><option>4/4</option><option>3/4</option><option>2/4</option><option>6/8</option><option>9/8</option><option>12/8</option><option>5/4</option><option>7/8</option></select></label>
            <label title="原曲中第一个完整小节强拍的时间；裁剪和移动会保留原曲的拍点位置">原曲首个强拍（秒）<input id="clipBeatOffset" type="number" min="0" step="0.01" aria-label="原曲首个强拍时间"></label>
            <button type="button" class="btn small ghost" id="splitMusicBeatBtn">在播放头分段</button>
          </div>
          <span class="beat-help">选中音乐片段可单独校准；默认按估算 BPM、4/4 拍、原曲 0 秒起算。段内变速可先分段。切换歌曲会追加到轨道末尾。</span>
        </div>
        <div class="beat-track-scroll">
        <div class="tracks-wrap" id="tracksWrap">
          <div class="track-row ruler-row">
            <div class="track-name">时间</div>
            <div class="track-lane ruler-lane" id="timeRuler"></div>
          </div>
          <div class="track-row beat-ruler-row" id="beatRulerRow">
            <div class="track-name">小节参考</div>
            <div class="track-lane beat-ruler" id="beatRuler"></div>
          </div>

          <div class="grid-overlay" id="gridOverlay"></div>
          <div class="playhead-overlay" id="playheadOverlay">
            <div class="playhead-handle" id="playheadHandle">
              <div class="playhead-tc" id="playheadTC">0:00</div>
            </div>
          </div>

          <div class="track-row">
            <div class="track-name">音乐片段</div>
            <div class="track-lane" id="zoomLane" style="height:56px;">
              <span class="lane-empty-hint" id="zoomLaneEmptyHint">还没有音乐片段 · 从上方「音乐段落」选一段拖进来，或选定音乐后自动整曲加入</span>
              <div class="music-wave" id="zoomWave"></div>
              <div class="music-clips" id="musicClipsLayer"></div>
            </div>
          </div>

          <div class="track-row">
            <div class="track-name">动作序列</div>
            <div class="track-lane" id="actionLane" style="height:54px;">
              <span class="lane-empty-hint" id="actionLaneEmptyHint">还没有动作 · 从右侧「动作库」加入序列后可在此编排</span>
            </div>
          </div>

          <!-- 所有工具排成一列，放在两条轨道(音乐片段+动作序列)的最左边、不和轨道内容(以及轨道文字标签)
               交叉的空白区域，参考剪辑软件工具栏的竖排图标做法。顶部/高度由 renderGridOverlay() 里和
               gridOverlay/playheadOverlay 同一套测量逻辑算出并写入 style。 -->
          <div class="seqtools-col" id="seqToolsCol">
            <button type="button" class="seqtool" id="undoBtn" title="撤销（Ctrl+Z）" disabled>↩</button>
            <button type="button" class="seqtool" id="redoBtn" title="重做（Ctrl+Shift+Z）" disabled>↪</button>
            <button type="button" class="seqtool" id="multiSelectToggleBtn" title="多选模式：开启后直接点选就能多选多个片段，不用按住 Shift/Ctrl">⧉</button>
            <button type="button" class="seqtool" id="panToggleBtn" title="拖动模式：序列超出可视范围时，按住空白处拖动来平移时间窗口">✋</button>
            <button type="button" class="seqtool" id="bladeToggleBtn" title="刀片工具（跟 Premiere 一样）：开启后光标变十字，点动作块就在点击处切成两段；不点不切，再点一次本按钮退出">✂</button>
            <button type="button" class="seqtool" id="splitAtPlayheadBtn" title="在播放头处分割（跟剪映的「分割」/Premiere 的 Ctrl+K 一样）：不进入任何模式，点一下就把播放头当前压着的动作块切成两段">🔪</button>
            <button type="button" class="seqtool" id="metronomeToggleBtn" title="人声数拍开关（仅无音乐模式生效）">🔊</button>
            <button type="button" class="seqtool" id="duplicateSelBtn" title="复制选中片段（可多选一起复制），紧接着粘到选区末尾">📋</button>
            <button type="button" class="seqtool" id="deleteSelBtn" title="删除选中片段">✕</button>
            <button type="button" class="seqtool" id="gotoStartBtn" title="播放头回到起点">⏮</button>
            <button type="button" class="seqtool" id="clearSeqBtn" title="清空序列">🧹</button>
          </div>
        </div>
        </div>
        <div class="warntext" id="overflowWarn" style="display:none;"></div>
        <div class="transportsplit timeline-transport">
          <div class="transport-premiere" id="seqTransport">
            <div class="timeline-controls">
              <button type="button" class="transport-skipbtn" id="transportBackBtn" title="后退">|‹</button>
              <button class="transport-playbtn" id="playBtn" title="播放">▶</button>
              <button class="transport-playbtn" id="atomicPlayBtn" title="暂停" style="display:none;">⏸</button>
              <button type="button" class="transport-skipbtn" id="transportForwardBtn" title="前进">›|</button>
              <div class="audio-meter" id="audioMeterWrap" title="音频电平 · 辅助判断节奏">
                <div class="audio-meter-fill" id="audioMeterFill"></div>
              </div>
            </div>
            <input type="range" id="scrub" min="0" max="100" value="0">
            <div class="timeline-time-row">
              <span class="transport-time" id="timeLbl">0:00/0:24</span>
            </div>
          </div>
        </div>
        <!-- 真实音乐播放：不可见，没有原生控件——播放/暂停/跳转都由 #playBtn/#scrub 等既有的
             播放头控件驱动（见 syncMusicPlayback），不单独露出一套音频控件出来。 -->
        <audio id="musicAudioEl" preload="none" style="display:none;"></audio>
      </div>
    </div>

    <!-- 右：动作库 / 编排 / 重定向 / 训练 / 仿真（同一窗口，顶部切换） -->
    <div class="rightstack">
      <div class="panel rightpanel">
        <div class="tabs righttabs">
          <button type="button" class="tab" v-for="t in rightTabs" :key="t.key" :class="{ active: activeRightTab === t.key }" @click="activeRightTab = t.key">
            {{ t.label }}
            <span class="tabdot ok" v-if="t.key === 'retarget' && retargeted"></span>
            <span class="tabdot" :class="trainPassed ? 'ok' : 'warn'" v-if="t.key === 'train' && trainDone"></span>
          </button>
        </div>

        <div class="righttabpanel" v-show="activeRightTab === 'pool'" id="atomicPoolPanel">
          <input type="text" id="poolSearch" placeholder="按名称搜索…" style="width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:9px; padding:8px 10px; font-size:12.5px;">
          <div class="chiprow" id="poolCatFilter" style="margin-top:8px;"></div>
          <div class="chiplist" id="actionPool" style="margin-top:10px;"></div>
          <p class="panel-note" id="poolEmptyNote" style="display:none;">没有匹配的动作</p>
        </div>

        <div class="righttabpanel" v-show="activeRightTab === 'retarget'">
          <div class="panel-head" style="margin-bottom:8px;">
            <span class="panel-title" style="margin:0;">机型</span>
            <span class="badge" :class="{ ok: retargeted }">{{ retargeted ? '已生成' : '待生成' }}</span>
          </div>
          <div class="modelpicker">
            <button type="button" class="mbtn" v-for="(v, k) in robotModels" :key="k" :class="{ active: k === retargetModel }"
              :style="k === retargetModel ? { color: v.color, borderColor: v.color, background: v.color + '22' } : {}"
              @click="selectRetargetModel(k)">{{ k }}</button>
          </div>
          <button type="button" class="btn primary" style="width:100%; margin-top:8px;" :disabled="!actionCount || retargeting" @click="runRetarget">{{ retargeting ? '生成中…' : '生成重定向预览 →' }}</button>
          <div v-if="retargeted" class="mini-preview" :class="{ focused: comboList.length < 2 && focusedPreview === 'retarget' }" style="margin-top:10px;" title="点击在中间单独查看" @click="focusedPreview = 'retarget'"><canvas ref="retargetCanvas"></canvas></div>
        </div>

        <!-- 处理与审核（工作台第 3 步）：上半部分是配置区（处理方式 → 参数 → 仿真方式 → 开始），下半部分是审核区
             （当前结果与新仿真各一行，预览 → 人工确认）。两种处理方式共用同一个重定向输入，各自出结果互不覆盖。 -->
        <div class="righttabpanel stepflow" v-show="activeRightTab === 'train'">
          <div class="sf-stale-notice" v-if="staleNotice">⚠ 编排已修改，请重新重定向并处理</div>

          <div class="sf-section-head">
            <div class="sf-title">处理配置</div>
          </div>

          <!-- 选择组合：处理方式 + 重定向机型 决定下方显示的设置、按钮与可预览的仿真，用浅蓝底和下方白底区分。 -->
          <div class="sf-combo">
            <div class="sf-combo-head"><b>选择组合</b><span>决定下方内容</span></div>
            <div class="sf-combo-label">处理方式</div>
            <div class="sf-cards">
              <label v-for="m in PROCESS_METHODS" :key="m.key" class="sf-card" :class="{ active: processingMethod === m.key, disabled: processBusy && processingMethod !== m.key }">
                <input type="radio" :value="m.key" v-model="processingMethod" :disabled="processBusy">
                <span class="sf-radio"></span>
                <span class="sf-card-text"><b>{{ m.label }}</b><small :class="'tx-' + lanes[m.key].tone">{{ lanes[m.key].label }}</small></span>
              </label>
            </div>
            <p class="sf-combo-hint">{{ methodBrief }}</p>
            <!-- 处理都是接着某一次重定向结果往下做的，不同机型的重定向结果不一样，这里选基于哪个机型。 -->
            <div class="sf-combo-label">重定向机型</div>
            <select class="sf-combo-select" :value="retargetModel" @change="selectRetargetModel($event.target.value)" :disabled="(!retargeted && !trainRuns.length) || processBusy">
              <option v-for="(v, k) in robotModels" :key="k" :value="k">{{ v.label }}（{{ k }}）</option>
            </select>
          </div>

          <template v-if="processingMethod === 'reinforcement'">
            <div class="sf-label">训练设置</div>
            <div class="sf-box">
              <div class="sf-row">
                <label>训练模型</label>
                <select v-model="trainModel" :disabled="processBusy">
                  <option v-for="m in trainModels" :key="m.key" :value="m.key">{{ m.label }}</option>
                </select>
              </div>
              <div class="sf-row">
                <label>域随机化</label>
                <select v-model="domainRand" :disabled="processBusy">
                  <option v-for="d in domainOptions" :key="d">{{ d }}</option>
                </select>
              </div>
            </div>
          </template>

          <!-- 仿真结果怎么看，二选一：服务器仿真出固定机位（正面）视频，不能拖动；本地实时仿真可自由拖角度，
               但吃本机性能，能不能用交给用户对照推荐配置判断。 -->
          <div class="sf-label">仿真方式</div>
          <div class="sf-cards">
            <label class="sf-card" :class="{ active: simMode === 'server' }">
              <input type="radio" value="server" v-model="simMode">
              <span class="sf-radio"></span>
              <span class="sf-card-text"><b>服务器 · 正面视频</b></span>
            </label>
            <label class="sf-card" :class="{ active: simMode === 'local' }">
              <input type="radio" value="local" v-model="simMode">
              <span class="sf-radio"></span>
              <span class="sf-card-text"><b>本地 · 可拖动 3D</b></span>
            </label>
          </div>
          <p class="sf-hint" v-if="simMode === 'local'" :title="'推荐配置：' + RECOMMENDED_PC_SPEC">需手动开始，对本机显卡有要求。</p>

          <div class="sf-estimate">
            <span>{{ processingMethod === 'tracking' ? '预计仿真回传' : '预计训练时长' }}</span>
            <b>{{ processingMethod === 'tracking' ? '约 3-5 分钟' : trainEstimate }}</b>
          </div>
          <button type="button" class="btn primary sf-primary" :disabled="!retargeted || processBusy" @click="runTrain">{{ processingMethod === 'tracking' ? (simRunning ? '仿真回传中…' : '开始仿真') : (training ? '训练中…' : simRunning ? '仿真回传中…' : '开始训练') }}</button>

          <div v-if="processingMethod === 'reinforcement' && (training || trainDone)" class="trainprogress">
            <div class="trainprogress-row">
              <span>训练进度 · 第 {{ trainStep }}/{{ TRAIN_TOTAL_STEPS }} 步</span>
              <span class="trainprogress-pct">{{ trainPct }}%</span>
            </div>
            <div class="progress"><span :style="{ width: trainPct + '%' }"></span></div>
            <div class="trainchart-head">
              <span>实时跟踪误差曲线</span>
              <span v-if="trainCurrentError !== null" :style="{ color: trainDone ? (trainPassed ? 'var(--ok)' : 'var(--warn)') : 'var(--accent)' }">{{ trainCurrentError.toFixed(1) }} cm</span>
            </div>
            <div class="trainchart"><canvas ref="trainCurveCanvas"></canvas></div>
          </div>

          <div v-if="simRunning" class="trainprogress">
            <div class="trainprogress-row">
              <span>仿真回传中 · {{ simMode === 'local' ? '本地实时仿真' : '服务器仿真' }}</span>
              <span class="trainprogress-pct">{{ simPct }}%</span>
            </div>
            <div class="progress"><span :style="{ width: simPct + '%' }"></span></div>
          </div>

          <div class="sf-divider"></div>
          <!-- 浅灰框 = 结果与审核：当前结果与新仿真各占一张白卡，状态只用小标签表达；待确认时在新仿真卡内人工判定。 -->
          <div class="sf-label">仿真与审核</div>
          <div class="sf-review">
            <div class="sf-current" :class="{ empty: !laneResult }">
              <div class="sf-current-head">
                <span class="sf-current-title" :title="laneTitle">{{ laneTitle }}</span>
                <span v-if="laneResult && isStale(laneResult)" class="sf-tag stale">旧编排</span>
                <button v-if="resultSim" type="button" class="sf-preview" @click="previewSim(resultSim)">▶ 预览</button>
              </div>
            </div>
            <div class="sf-current" v-if="pendingSim && !pendingExpired">
              <div class="sf-current-head">
                <span class="sf-current-title" title="新仿真">新仿真</span>
                <span class="sf-tag" :class="pendingSim.approved === false ? 'bad' : 'pending'">{{ pendingSim.approved === false ? '未通过' : '待确认' }}</span>
                <button type="button" class="sf-preview" @click="previewSim(pendingSim)">▶ 预览</button>
              </div>
              <div class="simconfirmrow" v-if="pendingSim.approved === null">
                <button type="button" class="btn danger" @click="reviewLaneSim(false)">✕ 不通过</button>
                <button type="button" class="btn primary" @click="reviewLaneSim(true)">✓ 确认通过</button>
              </div>
            </div>
          </div>

          <div class="step-foot">
            <button type="button" class="btn ghost" @click="activeRightTab = 'retarget'">上一步</button>
            <button type="button" class="sf-next" @click="finishAndReturn">完成，返回舞蹈库</button>
          </div>
        </div>

      </div>
    </div>

    <!-- 本地实时仿真专用的大屏播放层：选了"本地实时仿真"模式跑完之后直接弹出来，不是留在右边那个
         小预览格里——用户要的就是能像操作 3D 场景一样自由拖角度看，画布越大拖起来才越有意义。 -->
    <div class="local-sim-mask" v-if="showLocalSimModal" @click.self="closeLocalSimModal">
      <div class="local-sim-modal">
        <div class="local-sim-head">
          <div>
            <div class="local-sim-title">本地实时仿真 · 可拖动查看角度</div>
            <div class="local-sim-sub" v-if="focusedSimRun">{{ focusedSimRun.label }} · 跟踪偏差 {{ focusedSimRun.deviation.toFixed(1) }}cm</div>
          </div>
          <button type="button" class="modal-close" @click="closeLocalSimModal">×</button>
        </div>
        <div class="local-sim-canvas-wrap">
          <canvas ref="localSimCanvas"></canvas>
        </div>
        <p class="panel-note" style="margin:8px 0 0;">当前渲染借用的是你本机的算力，卡顿的话说明机器没达到推荐配置，建议改用「服务器仿真」。</p>
        <div class="simconfirmrow" v-if="focusedSimRun && focusedSimRun.approved === null && !isStaleSim(focusedSimRun)" style="margin-top:10px;">
          <button type="button" class="btn danger" @click="rejectSim">✕ 不通过</button>
          <button type="button" class="btn primary" @click="approveSim">✓ 确认本结果通过</button>
        </div>
      </div>
    </div>

    <!-- 保存前给一眼基础信息确认，不打断改名字——名字在"舞蹈库"新建时就问过了 -->
    <div class="save-modal-mask" v-if="showSaveModal" @click.self="showSaveModal = false">
      <div class="save-modal">
        <div class="save-modal-title">确认保存</div>
        <div class="save-modal-info">
          <div><span>名称</span><span>{{ seqNameModel.trim() || '未命名序列' }}</span></div>
          <div><span>动作数</span><span>{{ actionCount }} 个</span></div>
          <div><span>总时长</span><span>{{ totalDur.toFixed(1) }}s</span></div>
        </div>
        <div class="save-modal-btns">
          <button type="button" class="btn small ghost" @click="showSaveModal = false">取消</button>
          <button type="button" class="btn small primary" @click="confirmSaveModal">确定并保存</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.simmode-picker { display:flex; flex-direction:column; gap:6px; margin:10px 0 4px; }
.simmode-opt { display:flex; align-items:flex-start; gap:7px; padding:7px 9px; border:1px solid var(--border); border-radius:8px; cursor:pointer; }
.simmode-opt.active { border-color:var(--accent); background:rgba(45,214,196,.08); }
.simmode-opt input { margin-top:2px; }
.simmode-opt b { display:block; font-size:12px; }
.simmode-opt small { display:block; color:var(--text-faint); font-size:10.5px; margin-top:2px; line-height:1.4; }
.embed-returnbar { display:flex; align-items:center; gap:10px; margin-bottom:8px; }
.embed-back {
  display:inline-flex; align-items:center; gap:4px; font-size:12.5px; font-weight:700;
  color:var(--accent); background:var(--accent-soft); border:1px solid transparent; border-radius:8px;
  padding:5px 11px; cursor:pointer;
}
.embed-back:hover { border-color:var(--accent); }
.embed-title { font-size:12px; color:var(--text-dim); }
.seqname-row { display:flex; align-items:center; gap:10px; margin-bottom:2px; padding:3px 0; }
/* 跟旁边"保存"按钮的盒子形状对齐：同样的圆角、同样的上下内边距（也就是同样的高度），不是 .badge
   那种胶囊形状——用户明确要求这两个矩形的上下长度和圆角角度要一致。 */
.save-status-badge {
  display:inline-flex; align-items:center; font-size:11px; font-weight:700;
  padding:6px 11px; border-radius:6px; white-space:nowrap; flex-shrink:0;
  border:1px solid var(--border);
}
.save-status-badge.warn { color:var(--warn); border-color:rgba(245,166,35,.35); background:rgba(245,166,35,.08); }
.save-status-badge.ok { color:var(--ok); border-color:rgba(61,220,132,.35); background:rgba(61,220,132,.08); }
.seqname-input { flex:1; min-width:0; font-size:15px; font-weight:700; border:1px solid transparent; background:transparent; border-radius:6px; padding:3px 10px; color:var(--text); }
.seqname-input:hover { border-color:var(--border-soft); }
.seqname-input:focus { outline:none; border-color:var(--accent); background:var(--panel-2); }
.save-modal-mask { position:fixed; inset:0; background:rgba(0,0,0,.4); display:flex; align-items:center; justify-content:center; z-index:50; }
.save-modal { background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:20px; width:320px; box-shadow:0 12px 32px rgba(0,0,0,.25); }
.save-modal-title { font-size:13px; font-weight:700; margin-bottom:12px; }
.local-sim-mask { position:fixed; inset:0; background:rgba(0,0,0,.55); display:flex; align-items:center; justify-content:center; z-index:60; }
.local-sim-modal { background:var(--panel); border:1px solid var(--border); border-radius:12px; padding:18px; width:min(86vw, 980px); box-shadow:0 20px 48px rgba(0,0,0,.35); }
.local-sim-head { display:flex; align-items:flex-start; justify-content:space-between; margin-bottom:10px; }
.local-sim-title { font-size:14px; font-weight:700; }
.local-sim-sub { font-size:11.5px; color:var(--text-faint); margin-top:3px; }
.local-sim-canvas-wrap { width:100%; height:min(60vh, 560px); border-radius:10px; overflow:hidden; background:var(--panel-2); border:1px solid var(--border-soft); }
.local-sim-canvas-wrap canvas { width:100%; height:100%; display:block; }
.save-modal-info { display:flex; flex-direction:column; gap:6px; margin-bottom:16px; font-size:12.5px; }
.save-modal-info > div { display:flex; justify-content:space-between; color:var(--text-dim); }
.save-modal-info > div > span:last-child { color:var(--text); font-weight:600; }
.save-modal-btns { display:flex; justify-content:flex-end; gap:8px; }
/* 处理与审核（步骤式面板） */
.stepflow { display:flex; flex-direction:column; }
.sf-section-head { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; margin-bottom:10px; }
.sf-title { font-size:14px; font-weight:800; color:var(--text); }
.sf-sub { font-size:11px; color:var(--text-faint); margin-top:2px; }
.sf-chip { flex-shrink:0; padding:2px 8px; border-radius:6px; font-size:11px; font-weight:600; border:1px solid transparent; }
.sf-combo { padding:10px; border:1px solid #c9d2fb; border-radius:12px; background:#f3f5ff; }
.sf-combo-head { display:flex; align-items:baseline; justify-content:space-between; gap:6px; }
.sf-combo-head b { font-size:13px; color:#3446b8; }
.sf-combo-head span { font-size:10.5px; color:#5b6bc6; }
.sf-combo-label { margin:9px 0 5px; font-size:11px; font-weight:600; color:#3446b8; }
.sf-combo .sf-card { background:#fff; }
.sf-combo .sf-card.active { background:#fff; }
.sf-combo-hint { margin:6px 0 0; font-size:11px; line-height:1.5; color:#5b6bc6; }
.sf-combo-select { width:100%; height:32px; padding:0 8px; border:1px solid #c9d2fb; border-radius:7px; background:#fff; color:var(--text); font-size:12.5px; }
.sf-combo-select:focus { outline:none; border-color:#4a63e7; }
.sf-combo-select:disabled { color:var(--text-faint); }
.sf-label { margin:10px 0 7px; padding-left:8px; border-left:3px solid #4a63e7; font-size:12px; font-weight:700; color:var(--text); line-height:1.2; }
.sf-cards { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.sf-card { position:relative; display:flex; align-items:flex-start; gap:7px; padding:10px; min-height:58px; border:1px solid var(--border); border-radius:10px; background:var(--panel); cursor:pointer; }
.sf-card.active { border-color:#4a63e7; background:#f0f3ff; }
.sf-card.disabled { opacity:.5; cursor:not-allowed; }
.sf-card input { position:absolute; opacity:0; pointer-events:none; }
.sf-radio { flex-shrink:0; width:15px; height:15px; margin-top:1px; border-radius:50%; border:1.5px solid #c8ced8; background:#fff; }
.sf-card.active .sf-radio { border:4.5px solid #4a63e7; }
.sf-card-text { display:flex; flex-direction:column; gap:3px; min-width:0; }
.sf-card-text b { font-size:12.5px; color:var(--text); }
.sf-card-text small { font-size:10.5px; color:var(--text-faint); }
.tx-ok { color:#15803d !important; } .tx-pending, .tx-warn { color:#b45309 !important; } .tx-bad { color:#b91c1c !important; } .tx-running { color:#0b6aa8 !important; }
.sf-hint { margin:7px 0 0; font-size:11px; line-height:1.55; color:var(--text-faint); }
.sf-box { padding:4px 10px; border:1px solid var(--border); border-radius:10px; background:var(--panel); }
.sf-row { display:flex; align-items:center; gap:8px; padding:7px 0; }
.sf-row + .sf-row { border-top:1px solid var(--border-soft); }
.sf-row label { flex:0 0 64px; font-size:12px; color:var(--text-dim); }
.sf-row select { flex:1; min-width:0; height:32px; padding:0 8px; border:1px solid var(--border); border-radius:7px; background:#fff; color:var(--text); font-size:12.5px; }
.sf-row select:focus { outline:none; border-color:#4a63e7; }
.sf-row select:disabled { background:var(--panel-2); color:var(--text-faint); }
.sf-estimate { display:flex; align-items:center; justify-content:space-between; margin-top:14px; padding-top:12px; border-top:1px solid var(--border-soft); font-size:11.5px; color:var(--text-faint); }
.sf-estimate b { font-size:14px; color:var(--text); }
.sf-primary { width:100%; margin-top:10px; padding:10px 0; font-size:14px; background:#4a63e7; border-color:#4a63e7; }
.sf-divider { height:1px; margin:18px 0 14px; background:var(--border-soft); }
.sf-stale-notice { margin:0 0 12px; padding:8px 10px; border:1px solid #fdba74; border-left:3px solid #f97316; border-radius:0 8px 8px 0; background:#fff1e6; color:#c2410c; font-size:12.5px; font-weight:700; line-height:1.4; }
.sf-review { display:flex; flex-direction:column; gap:8px; padding:10px; border:1px solid var(--border-soft); border-radius:12px; background:var(--panel-2); }
.sf-current { padding:8px 10px; border:1px solid var(--border-soft); border-radius:8px; background:#fff; font-size:12.5px; font-weight:700; color:var(--text); }
.sf-current.empty { color:var(--text-faint); font-weight:600; }
.sf-current-head { display:flex; align-items:center; gap:6px; min-width:0; }
.sf-current-title { flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sf-current .simconfirmrow { margin-top:8px; }
.sf-tag { flex:0 0 auto; padding:1px 6px; border-radius:6px; font-size:11px; font-weight:600; white-space:nowrap; }
.sf-tag.stale, .sf-tag.pending { background:#fef3c7; color:#b45309; }
.sf-tag.bad { background:#fee2e2; color:#b91c1c; }
.sf-preview { margin-left:auto; flex:0 0 auto; white-space:nowrap; padding:3px 7px; border:1px solid #c7d2fe; border-radius:6px; background:#fff; color:#4a63e7; font-size:11.5px; font-weight:600; cursor:pointer; }
.sf-preview:hover { background:#eef1ff; }
.step-foot { position:sticky; bottom:0; z-index:2; display:flex; justify-content:space-between; gap:10px; margin-top:16px; padding:12px 0 4px; border-top:1px solid var(--border-soft); background:var(--panel, #fff); }
.step-foot .btn { min-width:84px; }
.sf-next { display:inline-flex; align-items:center; gap:6px; padding:8px 14px; border-radius:8px; border:1px solid #4a63e7; background:#4a63e7; color:#fff; font-size:13px; font-weight:600; cursor:pointer; }

/* 双处理路径：流程条 + 方式切换 + 已产出结果 + 对比 */
.simconfirmrow { display:flex; gap:8px; margin-top:14px; }
.simconfirmed { display:flex; align-items:center; gap:10px; margin-top:14px; flex-wrap:wrap; }
.simconfirmed .btn { width:auto; padding:6px 11px; }
/* align-items 原来是 start：右栏卡片只按自己内容多高就多高，跟左边预览+时间轴那一长条比经常矮一截，
   底边对不齐、两栏参差不齐很难看。改成 stretch 后右栏（rightstack）会被拉伸到跟左栏同样高，
   .rightpanel 再用 flex:1 把这份高度实际占满（而不是卡片本身矮、下面露一截空白网格背景）。 */
.layout2 { display:grid; grid-template-columns: minmax(0,1fr) 340px; gap:14px; align-items:start; }
.layout2 > .panel { min-width: 0; padding-top: 4px; }
@media (max-width:1000px){ .layout2{grid-template-columns:1fr; align-items:start;} }
.rightstack { display:flex; flex-direction:column; gap:14px; min-width:0; }
.rightstack > .panel { margin-top: 0 !important; }
.rightpanel { padding: 12px; }
.righttabs {
  flex-wrap: nowrap; gap: 16px; margin: 0 0 14px; padding: 0 0 8px;
  border-bottom: 1px solid var(--border);
}
.righttabs .tab {
  position: relative; flex: 0 0 auto; padding: 0 0 8px; min-height: 28px; border: 0; border-radius: 0;
  background: transparent; font-size: 12.5px; font-weight: 760; color: var(--text-faint);
  white-space: nowrap; overflow: visible;
}
.righttabs .tab::after {
  content:''; position:absolute; left:0; right:0; bottom:-9px; height:2px; border-radius:99px; background:transparent;
}
.righttabs .tab.active { background: transparent; border-color: transparent; color: var(--accent); }
.righttabs .tab.active::after { background: var(--accent); }
.tabdot { position: absolute; top: 4px; right: 5px; width: 6px; height: 6px; border-radius: 50%; background: var(--text-faint); }
.tabdot.ok { background: var(--ok); }
.tabdot.warn { background: var(--warn); }
.righttabpanel .panel-head { margin-bottom: 0; }

/* 之前用一层深灰底的衬纸(previewstage)把画面包起来、四周留白，让画面从白色面板里跳出来；按要求去掉了
   衬纸，画面直接贴着面板——centering 逻辑（原来靠 previewstage 的 flex 居中）搬到这里来接管。 */
.previewsplit { display:flex; align-items:center; justify-content:center; gap:10px; width:100%; }
/* 之前画面和下面的播放控制条是各自独立的两块，隔着面板级的间距，离得很远，不像剪辑软件里播放条
   紧贴在画面正下方、跟画面一样宽。现在把两者包进同一个 preview-column，靠 flex 列排布自然贴在一起，
   拖右边缘 handle 缩放的也是这整个 column（宽度直接决定播放条宽度，不用另外同步）。 */
.preview-column { width:100%; display:flex; flex-direction:column; position:relative; }
/* 之前是固定 height:260px + flex:1 撑满宽度，在面板变宽的时候会被拉成一条很扁很长的带子，比例很怪；
   改成真正 16:9 后又发现单靠 flex:1 撑满整个面板宽度会把它顶得太大(宽面板下能到600多px高)。
   现在用外层 preview-column 的 max-width 卡住默认尺寸上限，宽度决定高度；同时支持拖动右边缘的 handle
   手动调整宽度 (JS 会把结果写成 preview-column 的行内 style.width，覆盖掉这个默认 max-width)。 */
/* 宽度现在是拉满的（可能远超 560px 那个旧上限），如果还按 16:9 算高度，宽屏下画面会被顶得很高，
   把下面时间轴/拼接区挤到折叠线以下。改成一个不随宽度联动的、比较克制的默认高度，用户嫌小可以自己
   拖底边的 handle 往下拉大（拖拽逻辑本来就是直接改 style.height，不依赖 aspect-ratio）。 */
.previewbox { background:#04070d; border-radius:10px; height:320px; width:100%; min-height:180px; display:flex; flex-direction:column; position:relative; overflow:hidden; flex-shrink:0; }
.preview-content { position:relative; flex:1 1 0; min-height:0; }
.default-preview-wrap { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; }
.focused-canvas { position:absolute; inset:0; width:100%; height:100%; }
.rlane-empty { font-size:12px; color:rgba(255,255,255,.4); text-align:center; padding:0 24px; }
/* 宽度一开始就拉满、不再跟着拖动变，用户改拖底边调整高度来控制画面整体大小——渲染器/mock 画布都是
   按容器实际宽高现算的，不用死守 16:9，高度想多高就多高。 */
.preview-resize-handle {
  position:absolute; left:0; right:0; bottom:0; height:11px; cursor:ns-resize; z-index:6;
  display:flex; align-items:center; justify-content:center;
}
.preview-resize-handle::after {
  content:''; height:4px; width:36px; border-radius:3px; background:rgba(255,255,255,.3);
  transition: background .12s ease;
}
.preview-resize-handle:hover::after, .preview-resize-handle.dragging::after { background:rgba(255,255,255,.65); }
.previewbox .badge { position:absolute; top:12px; left:12px; }
.previewbox .label { position:absolute; bottom:12px; right:14px; font-size:11px; color:var(--text-faint); max-width:70%; text-align:right; }
/* 参照剪辑软件"节目/参考"双标签+下划线的切换样式：常驻在画面顶部（不是点开才出现的悬浮层）。
   标签文字负责单选查看，后面的 ≡ 图标（跟参考图里"节目：序列04 ≡"的 ≡ 是同一个东西）负责勾进/移出
   分屏对比。resize handle 的 z-index 是 6，标签条本身走正常文档流不需要额外 z-index。 */
.preview-tabbar { display:flex; align-items:center; gap:14px; padding:8px 12px 0; flex-shrink:0; }
.ptab-group { display:flex; align-items:center; gap:2px; }
.ptab { background:none; border:none; padding:0 0 7px; font-size:11.5px; font-weight:700; color:rgba(255,255,255,.45); cursor:pointer; border-bottom:2px solid transparent; }
.ptab.active { color:#fff; border-bottom-color: var(--accent); }
.ptab-combo { background:none; border:none; color:rgba(255,255,255,.35); font-size:12px; line-height:1; cursor:pointer; padding:0 4px 7px; }
.ptab-combo:hover { color:#fff; }
.ptab-combo.on { color: var(--accent); }
/* 分屏对比网格：2 个左右对半、3 个左中右三等分、4 个（上限）2×2 四宫格，跟参考图里"上面两个下面两个"一致。 */
.preview-combo-grid { position:absolute; inset:0; display:grid; gap:2px; background:#000; }
.preview-combo-grid.n2 { grid-template-columns: 1fr 1fr; }
.preview-combo-grid.n3 { grid-template-columns: 1fr 1fr 1fr; }
.preview-combo-grid.n4 { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
.combo-pane { position:relative; overflow:hidden; background:#04070d; }
.combo-pane canvas { width:100%; height:100%; display:block; }
.combo-pane-label { position:absolute; top:6px; left:8px; font-size:9.5px; color:rgba(255,255,255,.7); z-index:2; pointer-events:none; }
/* 跟主播放条的 .transport-playbtn 保持同一种样式（半透明绿底圆角矩形），只是格子小所以按钮也做小一号。 */
.combo-pane-playbtn {
  position:absolute; bottom:6px; left:50%; transform:translateX(-50%); z-index:2; width:18px; height:18px; border-radius:6px;
  background:rgba(31,157,92,.55); border:none; color:#fff; font-size:8px;
  cursor:pointer; display:flex; align-items:center; justify-content:center; line-height:1;
  transition: background .12s ease;
}
.combo-pane-playbtn:hover { background:rgba(31,157,92,.8); }
/* 跟主播放条 .transport-premiere 里那条同款原生样式（accent-color 走同一个变量），贴在每格底部，
   各自独立、不跟其他格子共用；播放按钮居中放在它正下方。细一点、带透明度，别在画面上显得太抢。 */
.combo-pane-scrub {
  position:absolute; left:8px; right:8px; bottom:28px; z-index:2; width:auto;
  accent-color: var(--accent); height:4px; opacity:.7;
}
.combo-pane-scrub::-webkit-slider-thumb { width:10px; height:10px; margin-top:-3px; }
.combo-playall-btn {
  margin-left:auto; background:none; border:1px solid rgba(255,255,255,.25); border-radius:5px;
  color:rgba(255,255,255,.7); font-size:10.5px; cursor:pointer; padding:3px 8px; margin-bottom:6px;
}
.combo-playall-btn:hover { color:#fff; border-color:rgba(255,255,255,.5); }
.transportrow { display:flex; align-items:center; gap:12px; }
.transportrow input[type=range]{ flex:1; }
/* 之前播放条是贴在黑色画面下面、单独一块白底区域，跟画面之间隔着一道缝，看起来是两个不相关的东西拼在一起；
   现在把它也刷成跟画面一样的深色、紧贴着零间距、圆角只留在底部，视觉上跟画面融成一整块，跟参考图里
   视频画面和下面的播放条是同一块深色区域是一个道理。 */
.transportsplit { display:flex; flex-direction:column; gap:8px; background:#04070d; border-radius:0 0 10px 10px; padding:10px 18px 16px; color-scheme:dark; }
.timeline-transport {
  margin-top:0; border-top:1px solid var(--border); background:#fff; border-radius:0;
  padding:10px 0 12px; color-scheme:light;
}
/* 播放控制条参考剪辑软件的排布：进度条独占一行贴在预览下方，下面单独一行把播放按钮居中放置。 */
.transport-premiere {
  min-width:0; display:grid; grid-template-columns:108px minmax(0,1fr); column-gap:0; row-gap:6px; align-items:center;
}
.transport-premiere input[type=range] { width:100%; display:block; accent-color: var(--accent); }
.timeline-transport .transport-premiere input[type=range] { grid-column:2; grid-row:1; }
.timeline-controls { grid-column:1; grid-row:1 / span 2; display:flex; align-items:center; gap:6px; padding-right:10px; }
.transport-ctrlrow { display:grid; grid-template-columns: 1fr auto 1fr; align-items:center; margin-top:6px; }
.transport-time { font-size:11.5px; color:rgba(255,255,255,.55); font-variant-numeric: tabular-nums; }
.timeline-transport .transport-time { color:var(--text-faint); }
.transport-time-spacer { width:1px; }
.timeline-time-row { grid-column:2; grid-row:2; display:flex; align-items:center; justify-content:flex-start; gap:10px; }
/* 音频电平仪表：改成竖版，跟 Premiere 音频仪表面板同一个方向——色阶固定在条上（从下到上
   绿→黄→红代表电平区间，不是随电平变色），填充条高度实时反映当前播放音轨（音乐或人声数拍）
   的电平，从下往上涨；主要不是防爆音，是让编排时能"看见"节奏起伏。放在播放按钮这一列里，
   跟着这一列的高度（两行播放条的高度）走，比横排塞在时间文字后面更有竖版表的观感。 */
.audio-meter { width:8px; height:28px; border-radius:4px; overflow:hidden; background:var(--panel-2); border:1px solid var(--border); flex:0 0 auto; display:flex; align-items:flex-end; }
.audio-meter-fill {
  width:100%; height:0%; border-radius:0 0 4px 4px;
  background: linear-gradient(0deg, var(--ok), var(--warn) 72%, var(--danger) 92%);
}
.transport-playbtn {
  justify-self:center; width:26px; height:26px; border-radius:8px;
  background: rgba(31,157,92,.55); color:#fff; border:none; cursor:pointer;
  font-size:11px; display:flex; align-items:center; justify-content:center;
  transition: transform .1s ease, background .12s ease;
}
.transport-playbtn:hover { background: rgba(31,157,92,.8); transform: scale(1.06); }
.transport-playbtn:active { transform: scale(.96); }
.timeline-transport .transport-playbtn { background:var(--ok); }
.timeline-transport .transport-playbtn:hover { background:#11864a; }
.transport-skipbtn {
  width:28px; height:28px; border-radius:7px; border:1px solid var(--border); background:#fff;
  color:var(--text-dim); font-size:13px; font-weight:800; line-height:1; display:flex; align-items:center; justify-content:center;
}
.transport-skipbtn:hover { color:var(--accent); border-color:var(--accent); background:var(--accent-soft); }
.combo { position:relative; }
.combo input[type=text] {
  width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text);
  border-radius:6px; padding:8px 10px; font-size:13px; font-family:inherit;
}
.combo input[type=text]:focus { outline:none; border-color:var(--accent); }
.combo-list {
  position:absolute; left:0; right:0; top:calc(100% + 4px); z-index:20; max-height:220px; overflow-y:auto;
  background:var(--panel); border:1px solid var(--border); border-radius:6px; box-shadow:var(--shadow);
  display:none;
}
.combo.open .combo-list { display:block; }
/* .combo-item 是 renderComboList() 里用 innerHTML 拼出来的原生 DOM，不经过 Vue 编译，
   拿不到 scoped 属性，普通选择器套不上，要用 :deep() 才能选中——跟 #actionLane 的
   .track-block 是同一个坑。 */
:deep(.combo-item) { padding:8px 10px; font-size:12.5px; color:var(--text); cursor:pointer; }
:deep(.combo-item:hover) { background:var(--accent-soft); }
:deep(.combo-item.active) { color:var(--accent); font-weight:700; }
.locknote { font-size:11px; color:var(--text-faint); margin-top:6px; display:flex; align-items:center; gap:5px; }
:deep(.locknote.on) { color: var(--accent); }
.chiprow { display:flex; flex-wrap:wrap; gap:6px; }
:deep(.sectionchip) { font-size:11px; padding:6px 10px; border-radius:999px; border:1px solid var(--border); background:var(--panel-2); color:var(--text-dim); cursor:pointer; }
:deep(.sectionchip.in-range) { background:var(--accent-soft); color:var(--accent); border-color:var(--accent); font-weight:700; }
.fieldhead-row { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:2px; }
.fieldhead-row label { margin:0; }
/* 从 chip 拖出来的跟手小标签，纯提示用，不接收任何事件（pointer-events 由 chip 自己的
   pointermove/pointerup 在 window 上监听，不依赖这个 ghost 元素本身）。 */
.chip-drag-ghost {
  position:fixed; z-index:999; pointer-events:none; padding:5px 10px; border-radius:8px;
  background:var(--accent); color:#fff; font-size:11.5px; font-weight:700; box-shadow:0 4px 14px rgba(0,0,0,.25);
}
:deep(#zoomLane.drop-armed) { outline:2px dashed var(--accent); outline-offset:-2px; background:var(--accent-soft); }
.selhint { font-size:11px; color:var(--text-faint); margin-top:8px; line-height:1.6; }
.music-lane { position:relative; height:48px; background:var(--panel-2); border:1px solid var(--border-soft); border-radius:0; overflow:hidden; }
.selection-status { font-size:11px; color:var(--text-faint); font-variant-numeric: tabular-nums; }
.lanehead-right { display:flex; align-items:center; gap:10px; }
/* 时间刻度条借鉴剪辑软件的是"每格一道竖线贯穿整条 + 冒号分隔时间码"这个刻度设计模式，配色沿用本页面自己的浅色系
   (跟其它轨道一样用 var(--panel-2)/var(--border-soft))，不是照抄参考图那个黑色底。跟下面两条轨道共用同一个
   curDenom() 时间窗口，缩放(裁剪窗口拖动 / Ctrl+滚轮)时三者一起联动，不需要额外同步逻辑。 */
.track-lane.ruler-lane { background:var(--panel-2); border:1px solid var(--border-soft); border-radius:0; overflow:visible; height:24px; }
:deep(.ruler-tick) { position:absolute; bottom:0; width:1px; height:38%; background:var(--text-faint); opacity:.55; }
:deep(.ruler-tick.major) { height:100%; opacity:.85; }
:deep(.ruler-tclabel) {
  position:absolute; bottom:4px; font-size:10px; font-weight:600; color:var(--text-dim);
  white-space:nowrap; font-variant-numeric: tabular-nums; letter-spacing:.2px;
}
:deep(.music-sections) { position:absolute; inset:0; display:flex; z-index:1; }
/* 每段按类型上色（背景色由 JS 内联 style 写），文字标签压在声纹中间——声纹现在铺满整条轨道
   高度，标签也就跟着卡在整条轨道的垂直正中即可。点击/拖拽都直接在这上面操作，不再需要
   底下另外一排"时间段模板"文字 chip 来重复同一件事。 */
:deep(.music-sections div) {
  font-size:11px; font-weight:700; color:#fff; text-shadow: 0 1px 2px rgba(0,0,0,.35);
  display:flex; align-items:center; justify-content:center; box-sizing:border-box; cursor:pointer;
}
/* 待选区间浮层：跟底色分区完全独立的一层，边缘可以自由拖动、不锁在分区边界上——半透明浅蓝底
   卡片（底下的声纹要透得出来，不能是不透明的实色块），文字本身单独垫一小块不透明白底把下面
   分区自己的文字盖住（不然两层文字会重影），左右两条整高手柄贴在卡片自己的宽度以内（不再往
   外伸出去），拖手柄改这个区间的起止时间，拖卡片本体则是把整段拖进音乐片段轨道。 */
.pending-overlay { position:absolute; inset:0; z-index:2; pointer-events:none; }
:deep(.pending-box) {
  position:absolute; top:2px; bottom:2px; pointer-events:auto; box-sizing:border-box;
  background: rgba(58,109,240,.18); border: 2px solid var(--accent); border-radius: 8px;
  display:flex; align-items:center; justify-content:space-between; padding:0 14px; gap:6px;
  cursor:grab; overflow:visible;
}
/* 左边开始时间/右边结束时间/中间持续时长——三个都各自垫一小块不透明白底，把下面分区
   自己的文字盖住（不然重影），周围的波形还是透得出来。 */
:deep(.pending-box .pending-time) {
  font-size:10.5px; font-weight:700; color:#16213a; pointer-events:none; white-space:nowrap; z-index:1;
  background: rgba(255,255,255,.92); padding:2px 6px; border-radius:6px; font-variant-numeric: tabular-nums;
}
:deep(.pending-box .pending-time.dur) { color:var(--accent); }
:deep(.pending-box .pending-edge) {
  position:absolute; top:0; bottom:0; width:10px; opacity:.85; cursor:ew-resize; z-index:4;
  background: var(--accent);
}
:deep(.pending-box .pending-edge:hover) { opacity:1; }
:deep(.pending-box .pending-edge.left) { left:0; border-radius:6px 0 0 6px; }
:deep(.pending-box .pending-edge.right) { right:0; border-radius:0 6px 6px 0; }
/* 声纹改成 Premiere 那种"上下对称、中间一条基线"的画法，不再是只往上长的柱状图——
   静音段也画一条贴基线的细条（min-height），跟 Premiere 静音处摊平成一条线是同一个意思，
   不会因为柱子完全消失而看着像"没数据"。 */
/* pointer-events:none——这层纯装饰，之前没设的话会挡在 .music-sections 上面把点击截胡
   （波形占了轨道下面大半块面积，几乎点哪都点在波形身上，点击自然"没反应"），点击必须能
   穿透到下面真正处理点选的分区 div 上。 */
/* 波形铺满整条轨道高度（不再只占底下44px、上面留一截纯色没有纹理的空band）——之前那截
   没有声纹纹理的纯色条，跟下面有纹理的部分中间会有一条明显接缝，看着像多出来一截独立的东西。 */
:deep(.music-wave) { position:absolute; inset:0; display:flex; align-items:center; gap:1px; padding:0 2px; z-index:1; pointer-events:none; }
:deep(.music-wave)::before {
  content: ''; position: absolute; left: 0; right: 0; top: 50%; height: 1px;
  background: rgba(148,163,184,.4); z-index: 0; pointer-events: none;
}
:deep(.music-wave .wb) { flex:1; min-height: 2px; background: rgba(45,214,196,.55); border-radius: 1px; position: relative; z-index: 1; }
/* 不再是轨道左上角一个小标签——改成轨道正中间一行低透明度的大字水印，显示当前选中的音乐名称
   （无音乐时显示手动 BPM），字号占轨道高度一半左右，压在波形下面当背景装饰，不挡事件。 */
:deep(.lane-tag) {
  position:absolute; inset:0; z-index:0; pointer-events:none;
  display:flex; align-items:center; justify-content:center; overflow:hidden; padding:0 10px;
  font-size:26px; font-weight:800; color:var(--text-dim); opacity:.18; white-space:nowrap;
}
/* 音乐片段轨道：每个片段是独立的块，跟 #actionLane 的 .track-block 是同一套"绝对定位+百分比
   left/width"的坐标系（curDenom() 换算），但样式自成一套（深底+青色波形），跟动作块的强调色块
   区分开，一眼认出这是音乐不是动作。 */
.music-clips { position:absolute; inset:0; z-index:2; }
:deep(.music-clip) {
  position:absolute; top:6px; height:44px; border-radius:7px; overflow:hidden; cursor:grab;
  background:#0f2f4a; border:1px solid rgba(45,214,196,.5); user-select:none; touch-action:none;
}
:deep(.music-clip.selected) { box-shadow:0 0 0 2px var(--accent); }
:deep(.music-clip .cliplabel) {
  position:absolute; left:6px; top:3px; font-size:10px; font-weight:700; color:#fff; z-index:3;
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:calc(100% - 24px); pointer-events:none;
}
:deep(.music-clip .clip-wave) { position:absolute; inset:0; z-index:1; opacity:.9; }
:deep(.music-clip .clip-wave .wb) { background: rgba(45,214,196,.65); }
/* 淡入淡出遮罩：纯视觉提示，从对应那侧边缘往中间渐隐，宽度是 fadeIn/fadeOut 占片段自身时长的比例，
   由 JS 内联 style 写 width，不接收事件（拖拽靠下面的小圆点）。 */
:deep(.music-clip .fade-shade) {
  position:absolute; top:0; bottom:0; z-index:2; pointer-events:none;
  background: linear-gradient(90deg, rgba(4,7,13,.75), rgba(4,7,13,0));
}
:deep(.music-clip .fade-shade.fade-in) { left:0; }
:deep(.music-clip .fade-shade.fade-out) { right:0; background: linear-gradient(270deg, rgba(4,7,13,.75), rgba(4,7,13,0)); }
:deep(.music-clip .fade-handle) {
  position:absolute; top:4px; width:9px; height:9px; margin-left:-4.5px; border-radius:50%;
  background:#fff; border:2px solid var(--accent); z-index:5; cursor:ew-resize;
}
:deep(.music-clip .fade-handle-out) { margin-left:0; margin-right:-4.5px; }
.trim-mask { position:absolute; top:0; bottom:0; left:0; background: rgba(4,7,13,.72); z-index:3; }
.trim-mask.right { left:auto; right:0; }
.trim-window { position:absolute; top:0; bottom:0; border-left:2px solid var(--accent); border-right:2px solid var(--accent); background: rgba(45,214,196,.06); z-index:3; }
.trim-handle { position:absolute; top:0; bottom:0; width:14px; margin-left:-7px; cursor: ew-resize; z-index:4; display:flex; align-items:center; justify-content:center; }
.trim-handle::after { content:''; width:4px; height:26px; border-radius:3px; background: var(--accent); box-shadow:0 0 0 2px rgba(4,7,13,.6); }
:deep(.trim-handle.locked) { cursor: default; opacity:.5; }
.trim-time { position:absolute; bottom:2px; font-size:9px; font-weight:800; color: var(--accent); background: rgba(4,7,13,.7); padding:1px 4px; border-radius:4px; z-index:4; white-space:nowrap; }
.trim-time.start { transform: translateX(2px); }
.trim-time.end { transform: translateX(-100%) translateX(-2px); }
.lanehead { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px; }
/* 标题条+搜索/选歌+波形轨道之前是三块各自带底色/边框的独立区域，叠在一起显得很碎。改成整个
   #fullSongOverviewBlock 共用一块底色/边框当"卡片"，标题条自己不再单独上色，视觉上是一整块。 */
#fullSongOverviewBlock { background:var(--panel-2); border:1px solid var(--border-soft); border-radius:6px; padding:5px 12px; margin-bottom:12px; }
.lanehead-emphasis { background:none; border:none; padding:0; align-items:center; margin-bottom:0; }
/* track-label 默认继承全局 line-height（比字号大不少），flex 居中对齐的是整个行盒而不是字形本身，
   行盒里字形上面留白少、下面留白多，看着就是"上短下长"。这里把这一行的文字/按钮都锁定 line-height:1，
   让行盒紧贴字形，居中出来才是真的视觉居中。 */
.lanehead-emphasis .track-label, .lanehead-emphasis #toggleOverviewBtn { line-height:1; }
.lanehead :deep(.tag) { font-size:10.5px; color:var(--text-faint); }
.warntext { font-size:11.5px; color:var(--warn); margin-top:8px; }
.lane-empty-hint {
  position:absolute; inset:0; display:none; align-items:center; justify-content:center;
  font-size:11.5px; color:var(--text-faint); pointer-events:none; text-align:center; padding:0 16px;
}
:deep(#actionLane .track-block) { cursor: grab; user-select: none; touch-action: none; }
/* 刀片模式：整条轨道和块都换成十字剪切光标，跟平时能拖拽的抓手区分开，一眼看出现在点下去是切而不是挪。 */
:deep(#actionLane.blade-mode) { cursor: crosshair; }
:deep(#actionLane.blade-mode .track-block) { cursor: crosshair; }
:deep(#actionLane .track-block.dragging) { cursor: grabbing; opacity: .82; z-index: 6; }
:deep(#actionLane .blocklabel) { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; pointer-events:none; }
:deep(#actionLane .blockdur) { flex-shrink:0; margin-left:6px; font-size:9.5px; font-weight:700; opacity:.75; pointer-events:none; white-space:nowrap; }
:deep(#actionLane .reshandle) { position:absolute; top:0; bottom:0; width:9px; cursor: ew-resize; z-index:2; }
:deep(#actionLane .reshandle-right) { right:0; }
:deep(#actionLane .reshandle-left) { left:0; }
:deep(#actionLane .reshandle::after) { content:''; position:absolute; top:8px; bottom:8px; width:2px; border-radius:2px; background: currentColor; opacity:.5; }
:deep(#actionLane .reshandle-right::after) { right:2px; }
:deep(#actionLane .reshandle-left::after) { left:2px; }
:deep(#actionLane .track-block:hover .reshandle::after) { opacity:.9; }
:deep(#actionLane .track-block.selected) { box-shadow: 0 0 0 2px #3b82f6, 0 0 10px rgba(59,130,246,.55); }
:deep(#actionLane .track-block.current) { outline: 2px solid #5ec8ff; outline-offset: 1px; z-index: 5; }
/* 播放头落在过渡窄条上时点亮它自己（颜色跟动作块的蓝色区分开，用橙色表示"正在过渡混合"），
   这时两边动作块都不再单独描边——见 updatePlayheadTimeLabel()。 */
:deep(#actionLane .gap-block.current) { outline: 2px solid var(--warn); outline-offset: 1px; z-index: 6; }
#actionLane { cursor: text; position: relative; }
.seqtool {
  /* flex:1 1 0 + min-height:0 让 7 个图标始终平分 seqtools-col 的可用高度，不管这块区域多高，
     总和永远刚好等于容器高度，不会溢出到轨道区域以外(之前 flex-shrink:0 是留给横排版本的，
     搬进竖排列表后会导致图标撑破容器，改掉)。 */
  flex: 1 1 0; min-height:0; max-height:22px;
  width:22px; padding:0; font-size:10.5px; line-height:1;
  display:flex; align-items:center; justify-content:center;
  background: var(--panel-2); border:1px solid var(--border); color:var(--text-dim);
  border-radius:5px; cursor:pointer; transition: background .12s ease, color .12s ease, border-color .12s ease;
}
.seqtool:hover { color:var(--text); border-color: var(--text-dim); }
.seqtool:disabled { opacity:.4; cursor:default; }
:deep(.seqtool.active) { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
.tracks-wrap { position: relative; }
.ruler-row { margin-bottom: 4px; }
/* 过渡强度标记分两部分：
   1) .gap-block 固定宽度、整条通高的竖条（跟 reshandle 一样 9px 宽、跟动作块一样通高），
      用 translateX(-50%) 卡在两段动作交界缝隙的正中心，天然两边对称地紧贴左右动作块，
      作为"这里有过渡"的常驻标记和拖拽抓手，尺寸不随强度变化。
   2) .gap-growfill 贴在动作块底部空白处（块内文字垂直居中，底部还留有空白，不会被挡住）的一条宽度指示条，
      宽度 = blendFraction 占右边动作自身时长的比例，拖动时实时变宽/变窄，让用户能亲眼看到过渡时长在跟着变。 */
:deep(.gap-block) { position:absolute; top:4px; bottom:4px; width:9px; transform: translateX(-50%); z-index:4; cursor: ew-resize; touch-action:none; }
:deep(.gap-block.dragging) { z-index:6; }
:deep(.gap-block .gap-fill) {
  position:absolute; inset:0; border-radius:0;
  background: var(--border);
  border: 1px solid var(--text-dim);
  pointer-events: none;
  transition: background .12s ease, border-color .12s ease;
}
:deep(.gap-block:hover .gap-fill), :deep(.gap-block.dragging .gap-fill) { background: var(--accent-soft); border-color: var(--accent); }
:deep(.gap-block.ready .gap-fill) { background: rgba(31,157,92,.35); border-color: var(--ok); }
:deep(.gap-block.generating .gap-fill) { border-color: var(--warn); background: repeating-linear-gradient(45deg, rgba(245,166,35,.32) 0 3px, rgba(245,166,35,.1) 3px 6px); }
:deep(.gap-block.error .gap-fill) { border-color: var(--danger); background: rgba(239,91,91,.3); }
:deep(.gap-growfill) {
  position:absolute; bottom:6px; height:8px; border-radius:0;
  background: var(--border); border-left: 2px solid var(--text-dim);
  pointer-events: none; z-index:3; transition: background .12s ease, border-color .12s ease, width .05s linear;
}
:deep(.gap-growfill.dragging) { transition: background .12s ease, border-color .12s ease; }
:deep(.gap-growfill.idle), :deep(.gap-growfill.dragging) { background: var(--accent-soft); border-left-color: var(--accent); }
:deep(.gap-growfill.ready) { background: rgba(31,157,92,.3); border-left-color: var(--ok); }
:deep(.gap-growfill.generating) { border-left-color: var(--warn); background: repeating-linear-gradient(45deg, rgba(245,166,35,.28) 0 3px, rgba(245,166,35,.08) 3px 6px); }
:deep(.gap-growfill.error) { border-left-color: var(--danger); background: rgba(239,91,91,.26); }
:deep(.gap-numlabel) {
  position:absolute; top:2px; left:50%; transform: translateX(-50%);
  font-size:9.5px; font-weight:800; color:var(--text); white-space:nowrap; z-index:9; pointer-events:none;
  background: var(--panel); padding:1px 5px; border-radius:4px; box-shadow: 0 1px 4px rgba(23,59,50,.3); border: 1px solid var(--border);
  opacity: 0; transition: opacity .12s ease;
}
:deep(.gap-block:hover .gap-numlabel), :deep(.gap-block.dragging .gap-numlabel) { opacity: 1; }
/* 真空隙(两个动作块之间实际留白，不是过渡)：如实贴合左右两块之间的空间画一段斜纹条，不代表可blend的强度。 */
:deep(.seq-blank) {
  position:absolute; top:4px; bottom:4px; z-index:2; pointer-events:none; border-radius:0;
  background: repeating-linear-gradient(45deg, rgba(144,164,156,.28) 0 5px, rgba(144,164,156,.08) 5px 10px);
  border: 1px dashed var(--text-faint);
}
.grid-overlay { position:absolute; left:108px; right:0; pointer-events:none; z-index:3; }
.beat-controls { display:flex; flex-wrap:wrap; align-items:center; gap:8px 14px; margin:10px 0; font-size:11px; }
.beat-controls label { display:inline-flex; align-items:center; gap:5px; }
.beat-track-scroll { overflow-x:auto; padding-top:20px; }
.beat-track-scroll .tracks-wrap { min-width:100%; }
.beat-help { color:var(--text-faint); font-size:10.5px; }
.clip-beat-settings { display:flex; flex-wrap:wrap; align-items:center; gap:10px; width:100%; padding:8px; border:1px solid var(--border-soft); border-radius:6px; }
.clip-beat-settings[hidden], .beat-ruler-row[hidden] { display:none; }
.clip-beat-name { max-width:190px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.clip-beat-settings input { width:76px; }
.clip-beat-settings input, .clip-beat-settings select { color:var(--text); background:var(--panel-2); border:1px solid var(--border); border-radius:4px; padding:4px; }
.beat-ruler-row, .beat-ruler-row .track-name { min-height:38px; }
.beat-ruler { height:38px; overflow:hidden; }
:deep(.beat-number) { position:absolute; top:19px; padding-left:4px; font-size:10px; color:var(--text-dim); white-space:nowrap; overflow:hidden; }
:deep(.beat-source) { position:absolute; top:2px; padding-left:4px; font-size:10px; color:var(--accent); white-space:nowrap; overflow:hidden; border-left:2px solid var(--accent); }
:deep(.beat-bar) { position:absolute; top:0; bottom:0; }
:deep(.beat-bar.shaded) { background:rgba(88,111,175,.08); }
:deep(.beat-bar.strong) { border-left:1px solid rgba(88,111,175,.4); }
:deep(.beat-line) { position:absolute; top:0; bottom:0; width:1px; background:rgba(88,111,175,.16); }
:deep(.beat-seam) { position:absolute; top:0; bottom:0; border-left:1px dashed var(--accent); opacity:.65; }
:deep(.grid-overlay .gline) { position:absolute; top:0; bottom:0; width:1px; background: rgba(18,102,255,.08); }
:deep(.grid-overlay .gline.first) { background: rgba(18,102,255,.18); }
.playhead-overlay { position:absolute; width:2px; background:var(--danger); box-shadow:0 0 0 3px rgba(229,72,77,.12); pointer-events:none; z-index:8; }
.playhead-handle {
  position:absolute; top:-13px; left:50%; transform:translateX(-50%);
  width:12px; height:12px; background:var(--danger); border:2px solid #fff; border-radius:50%;
  clip-path:none;
  cursor: ew-resize; pointer-events:auto;
}
.playhead-tc {
  position:absolute; bottom:100%; left:50%; transform:translateX(-50%); margin-bottom:5px;
  background:var(--danger); color:#fff; font-size:10px; font-weight:800;
  padding:2px 7px; border-radius:4px; white-space:nowrap; pointer-events:none;
}
.track-label { width: 86px; flex-shrink:0; font-size:12px; font-weight:700; color:var(--text-dim); }
.track-name {
  width:108px; min-height:48px; flex-shrink:0; display:flex; align-items:center;
  padding-left:44px; border-right:1px solid var(--border); background:var(--panel-2);
  color:var(--text-faint); font-size:12px; font-weight:760;
}
.track-lane {
  flex:1; height:48px; background:var(--panel);
  border:0; border-radius:0; position: relative; overflow: hidden;
}
.track-lane.ruler-lane { background:var(--panel-2); border:0; border-radius:0; overflow:visible; height:34px; }
.track-row {
  display:flex; align-items:stretch; gap:0; margin:0; min-height:48px;
  border:1px solid var(--border); border-bottom:0;
}
.track-row:last-of-type { border-bottom:1px solid var(--border); }
.ruler-row { min-height:34px; margin-bottom:0; }
.ruler-row .track-name { min-height:34px; }
.ruler-row .track-lane { min-height:34px; }
@media (max-width:1000px){ .grid-overlay { left:108px; } }
/* 工具列：撤销/重做/磁吸/节拍音/删除/回起点/清空 七个图标竖排一列，放在音乐片段+动作序列两条轨道最左边(轨道文字标签的左边)让出来的空白区域，不和轨道内容/文字交叉。
   高度由 JS 锁定为这两条轨道的实际像素区间，space-between 把图标撑满，不会溢出到轨道区域以外。 */
.seqtools-col { position:absolute; left:5px; width:32px; display:flex; flex-direction:column; align-items:center; gap:2px; z-index:9; background:#fff; border:1px solid var(--border); border-radius:7px; padding:2px; }
:deep(#actionLane .track-block) {
  top:8px; height:32px; bottom:auto; border:0; border-radius:7px; background:var(--accent);
  color:#fff; font-size:12px; font-weight:760; box-shadow:none;
}
:deep(#actionLane .track-block.selected) { box-shadow: 0 0 0 2px rgba(18,102,255,.22); }
:deep(#actionLane .track-block.current) { outline:2px solid var(--danger); outline-offset:1px; }
:deep(.gap-block) { top:8px; bottom:auto; height:32px; width:8px; }
:deep(.gap-growfill) { bottom:8px; height:6px; border-radius:999px; }

.modelpicker { display:flex; gap:8px; }
.modelpicker .mbtn { flex:1; padding:8px 6px; border-radius:9px; border:1px solid var(--border); background:var(--panel-2); color:var(--text-dim); font-size:11.5px; font-weight:700; text-align:center; cursor:pointer; }
.modelpicker .mbtn.active { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
.mini-preview { background:#04070d; border-radius:10px; height:110px; overflow:hidden; cursor:pointer; border:1px solid transparent; transition: border-color .12s ease; }
.mini-preview:hover { border-color: var(--accent); }
.mini-preview.focused { border-color: var(--accent); }
.mini-preview canvas { width:100%; height:100%; }
.trainprogress { margin-top: 10px; }
.trainprogress-row { display:flex; justify-content:space-between; font-size:11px; color:var(--text-dim); margin-bottom:5px; }
.trainprogress-pct { font-weight:800; color:var(--accent); }
.trainchart-head { display:flex; justify-content:space-between; font-size:10.5px; color:var(--text-faint); margin-top:12px; margin-bottom:4px; font-weight:700; }
.trainchart { background:var(--panel-2); border:1px solid var(--border-soft); border-radius:10px; height:90px; overflow:hidden; }
.trainchart canvas { width:100%; height:100%; display:block; }
/* 右栏拉伸到跟左边一样高之后，动作库列表如果还是死高度(220px)，下面就会空出一大截白底，
   跟"完成编排"按钮之间隔着难看的空白。改成 flex:1 让列表把 #atomicPoolPanel 分到的高度都吃满，
   动作多的时候依旧是内部滚动，不会把面板撑爆。 */
:deep(.chiplist) { display:flex; flex-direction:column; gap:8px; max-height:420px; overflow-y:auto; }
:deep(.chip) { display:flex; justify-content:space-between; align-items:center; gap:8px; background:var(--panel-2); border:1px solid var(--border-soft); border-radius:9px; padding:7px 9px; font-size:11.5px; }
:deep(.chip button) { font-size:11px; padding:5px 9px; }
/* 动作名太长时以前是直接在 chip 里换行，把右边的分类标签和按钮一起挤歪——改成单行省略号，
   鼠标悬停（title 属性）还能看到完整名字。 */
:deep(.chip-info) { display:flex; align-items:center; gap:8px; min-width:0; flex:1; }
:deep(.chip-dot) { width:10px; height:10px; border-radius:3px; flex-shrink:0; }
:deep(.chip-name) { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.chip-cat) { font-size:9.5px; padding:1px 6px; flex-shrink:0; }
:deep(.chipbtns) { display:flex; align-items:center; gap:4px; flex-shrink:0; }
:deep(.chip-used) { display:inline-flex; align-items:center; justify-content:center; width:20px; height:24px; flex-shrink:0; cursor:default; }
:deep(.chip-used[hidden]) { display:none; }
.dance-space-card { margin:8px 0 10px; padding:10px 12px; border:1px solid var(--border); border-radius:10px; background:var(--panel-2); }
.dance-space-head { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
.dance-space-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-top:9px; }
.dance-space-grid > div { padding:6px; border:1px solid var(--border-soft); border-radius:7px; background:var(--panel); }
.dance-space-grid span { display:block; color:var(--text-faint); font-size:10px; }
.dance-space-grid b { display:block; margin-top:3px; color:var(--text); font-size:12.5px; }
.space-muted { color:var(--text-faint); font-size:10.5px; line-height:1.35; }
</style>
