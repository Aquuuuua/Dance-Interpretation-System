<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast, startSkeletonPreview, startFormationSkeletonPreview, makeDraggable } from '../../lib/proto'
import { ROBOT_MODELS, robotActions } from '../../lib/actionStore'
import MapZonesOverlay from '../../components/MapZonesOverlay.vue'
import { findProgram } from '../../lib/programStore'
import { maps, findMap, mapIsReady, rotateMap } from '../../lib/mapStore'
import { hasPerm, isPlatformAdmin } from '../../lib/authStore'
import { isProgramCreator } from '../../lib/programStore'
import { myFormationTemplates, saveFormationTemplate } from '../../lib/formationTemplateStore'
import { MUSIC_LIBRARY } from '../../lib/musicLibraryStore'
import { dances, canEditDance, createDance, duplicateDance } from '../../lib/danceStore'
import DanceWorkbench from './DanceWorkbench.vue'
import { executionResults, resultLabel, danceStage, danceAvailability, danceMatchesStatus, STATUS_FILTERS } from '../../lib/executionStore'

const router = useRouter()
const route = useRoute()
// "绑定场地"和"绑定地图"是同一件事：这条节目记录绑定了哪张地图，控件就放右侧节目信息面板这一处，
// 不再是页面顶部单独一条。这里只读取那张地图里画好的"表演"区域，把队形编排的可用范围收窄到那个区域，
// 不再是 4 个写死的形状预设。
const program = computed(() => findProgram(route.params.id))
const boundMap = computed(() => findMap(program.value?.mapId))
const performanceZone = computed(() => boundMap.value?.zones.find(z => z.type === 'performance'))
const canEditMap = computed(() => hasPerm('programs:update') && (isProgramCreator(program.value) || program.value?.openEdit || isPlatformAdmin.value))
// 不可用（还没画表演区域）的地图不能被选中绑定，没有例外——哪怕当前已经绑的是一张后来变"不可用"的老地图，
// 下拉里也不会再出现它，只能重新选一张可用的。
const bindableMaps = computed(() => maps.filter(m => mapIsReady(m)))
const boundMapNotReady = computed(() => boundMap.value && !mapIsReady(boundMap.value))
// 节目空间需求是编排结果，不等同于现场实际场地尺寸。第一版先用示意值呈现信息层级，
// 后续接入真实轨迹后，再由运动包络和安全余量替换。
const programSpaceRequirement = computed(() => program.value?.spaceRequirement || ({ length: 8.6, width: 5.2, height: 2.8, status: 'estimated' }))
function setProgramMap(id) {
  if (program.value) program.value.mapId = id || undefined
}
function nudgeMapRotation(delta) {
  if (boundMap.value) rotateMap(boundMap.value.id, delta)
}
const root = ref(null)
// 舞台地图上叠一层对齐网格，纯给拖拽站位时肉眼对齐用的参考线，不影响任何真实坐标/数据——
// 跟着 #stageZoneZoom 同一层变换走，缩放/平移/绑不同地图的时候网格永远贴着当前画面，不会错位。
const showStageGrid = ref(false)
const showSlotModal = ref(false)
const slotOptions = ref([])
const slotTaken = ref([])
const slotForm = ref({
  slot: '1号',
  model: 'G1',
})
const showSaveTemplateModal = ref(false)
// 队形编排已经整合进指令轨道页：没有独立的队形编排页了，新建/编辑队形节点（有地图）或编辑唯一的
// 静态开场队形（无地图）都在这个弹窗里完成，地图和机器人点挂在弹窗自己的一份 DOM 上（见 openAddCueModal）。
const showAddCueModal = ref(false)
// 弹窗标题要显示"正在编辑哪个节点"——formationCues/activeCueIdx 是普通闭包变量不是响应式的，
// 模板绑不了，弹窗打开/切换节点时手动同步一份到这个 ref 上。
const modalCueTitle = ref('')
const modalCueIdx = ref(-1)
const modalCommitted = ref(false)
// 无地图模式没有队形节点/走位这套，只有一个静态的开场队形，弹窗里带队形模板工具栏。
const modalStatic = computed(() => !boundMap.value)
const modalConfirmText = computed(() => {
  if (modalStatic.value || modalCueIdx.value === 0) return '确定'
  return modalCommitted.value ? '确认，更新轨道' : '确认，加入轨道'
})
const saveTemplateName = ref('')
// 灯光指令轨：每条提示是时间轴上的一个触发点（现场灯光切到哪个场景就一直保持到下一条提示，
// 不需要画出持续时间），跟音乐轨、队形轨共用同一把时间尺。是否真的接了声光控制系统（QLC+/
// grandMA 等）只影响"目标场景"这一个字段要不要填——没接的时候这条轨道就是给自己留计划用的
// 备忘条，随时可以加/接，不强求先有设备才能编排。
const LIGHT_COLORS = ['#ffb703', '#ef476f', '#2f6bff', '#06d6a0', '#8b5cf6', '#94a3b8']
const showLightModal = ref(false)
const lightForm = ref({ id: null, name: '', color: LIGHT_COLORS[0], fade: 1, note: '', sceneId: '', linked: false })
let cleanupFns = []

// 嵌套编辑：舞蹈库"＋新建舞蹈"/卡片"✎ 编辑"点进来，就地盖一层覆盖层挂 DanceWorkbench，不做路由
// 跳转——跟 Premiere 嵌套序列/Unity Prefab 编辑模式一个思路。新建/编辑写的都是同一份 danceStore
// 记录，关闭覆盖层时（见下面 onMounted 里的 watch）刷新舞蹈库列表和轨道块，这样时长改动能联动到
// 已经拖进轨道的块上——具体是"未手动拖拽调整过时长的块"才跟着联动，手动调过的块保留自己的时长
// （跟走位块 manualDur 是同一个口径，见 blockDur）。
const nestedEditDanceId = ref(null)
function closeNestedEdit() { nestedEditDanceId.value = null }
function handleCreateDance() {
  const d = createDance()
  nestedEditDanceId.value = d.id
}

// ---- 轨道内联编辑（碎片化拆解）：双击轨道上的舞蹈块触发，跟上面"嵌套编辑"是两条不同的路——
// 那边打开的是完整舞蹈编排工作台（音乐/训练/仿真都在），这边只做"这一段已经摆在轨道上的舞蹈，
// 快速改改动作序列"，不切页面：页面其它地方置灰，双击的这条轨道本身炸成动作碎片，右侧栏换成
// 动作库/重定向，另外浮出一个人体预览。两条路各自独立、不同步序列内容，只共享 dance.duration
// 这一个字段——谁最后保存以谁为准，原型阶段这个取舍可以接受。
const inlineEdit = ref(null) // { slotIdx, blockIdx, danceId } | null
const inlineEditDance = computed(() => (inlineEdit.value ? dances.find(d => d.id === inlineEdit.value.danceId) : null))
const inlineEditTab = ref('pool')

const ATOMIC_ACTION_POOL = [
  { name: 'A_双手擦窗画圈', cat: '上肢', dur: 3.6, color: '#2dd6c4' },
  { name: 'A_右手举手势', cat: '上肢', dur: 2.1, color: '#f5a623' },
  { name: 'B_双拳组合拳带步伐', cat: '全身', dur: 4.8, color: '#9a7bff' },
  { name: 'B_双拳组合拳站定', cat: '上肢', dur: 3.2, color: '#ff6b9d' },
  { name: 'B_右手为主组合拳', cat: '上肢', dur: 2.8, color: '#3ddc84' },
  { name: 'B_右手大幅出拳', cat: '上肢', dur: 2.4, color: '#5b9bff' },
  { name: 'B_左手大幅出拳', cat: '上肢', dur: 2.5, color: '#ffcf5c' },
  { name: 'B_原地旋转360°', cat: '全身', dur: 3.0, color: '#6bd97a' },
]
const inlinePoolCats = ['全部', ...new Set(ATOMIC_ACTION_POOL.map(a => a.cat))]
const inlinePoolCat = ref('全部')
const inlinePoolSearch = ref('')
const inlinePoolFiltered = computed(() => ATOMIC_ACTION_POOL.filter(a =>
  (inlinePoolCat.value === '全部' || a.cat === inlinePoolCat.value) &&
  (!inlinePoolSearch.value.trim() || a.name.includes(inlinePoolSearch.value.trim()))
))

let inlineFragSeq = 1
// 碎片现在各自带 start（相对这支舞蹈自己的时间线，不是累加宽度反推），这支舞蹈的"真实时长"
// 就是"跑得最晚的那个碎片的终点"——中间空出来的过渡时间也算在时长里，不是简单把 dur 加总
// （加总会漏掉碎片之间拖出来的间隙）。
function fragActionsEnd(actions) {
  return (actions || []).reduce((m, a) => Math.max(m, (Number(a.start) || 0) + (Number(a.dur) || 0)), 0)
}
// 加动作要顺带刷新轨道那一行的碎片显示（实时反映拼接结果），renderTrackRows 定义在 onMounted
// 闭包里，这里只能通过 root.__ 这层桥接调用——跟本文件其它弹窗按钮是同一个套路。新加的动作
// 默认接在当前最后一个碎片后面（紧贴，没有间隙）——间隙都是用户自己拖出来的，不是加进来就有。
function addInlineFragment(a) {
  const d = inlineEditDance.value
  if (!d) return
  if (!d.actions) d.actions = []
  const start = fragActionsEnd(d.actions)
  d.actions.push({ id: 'af' + (inlineFragSeq++), name: a.name, dur: a.dur, color: a.color, start })
  root.value && root.value.__renderTrackRows && root.value.__renderTrackRows()
}
// 保存舞蹈：把碎片总时长写回 dance.duration（此时才提交，不是编辑过程中每加一个动作就提交），
// 然后退出内联编辑态——inlineEdit 一变 null，onMounted 里的 watch 自动重画轨道（该行恢复成
// 收起的单个块，碎片不可见；别的地方置灰状态也一起解除；跟这支舞蹈相关但没手动调过时长的
// 其它块，这时候就会读到新时长自动联动，见 blockDur/danceDur）。
function saveInlineEdit() {
  const d = inlineEditDance.value
  if (d) d.duration = fragActionsEnd(d.actions)
  inlineEdit.value = null
}

const inlineRetargetModel = ref('G1')
function runInlineRetarget() {
  toast('已生成重定向预览（' + (ROBOT_MODELS[inlineRetargetModel.value]?.label || inlineRetargetModel.value) + '）')
}

// 人体预览浮层：进内联编辑态就在这块 canvas 上起一个通用骨架循环——跟舞蹈库"▶ 预览"、队形
// 俯视图用的是同一个 startSkeletonPreview，只是单独开一块浮层而不是加进预览 tabbar。
const inlinePreviewCanvas = ref(null)
let inlinePreviewStop = null
// 全局播放条内联编辑态下是置灰的（走整个节目的时间轴，套不进碎片这一行），这支舞蹈自己的播放
// 按钮（渲染在 renderTrackRows 里，见 playBtnHtml）控制的就是这个开关，两边共享同一份状态。
const inlinePreviewPlaying = ref(true)
watch(inlineEdit, (val) => {
  if (inlinePreviewStop) { inlinePreviewStop(); inlinePreviewStop = null }
  if (val) {
    inlineEditTab.value = 'pool'
    inlinePoolSearch.value = ''
    inlinePoolCat.value = '全部'
    inlinePreviewPlaying.value = true
    nextTick(() => {
      if (inlinePreviewCanvas.value) inlinePreviewStop = startSkeletonPreview(inlinePreviewCanvas.value, { color: '#2dd6c4' })
    })
  }
})
onBeforeUnmount(() => { if (inlinePreviewStop) inlinePreviewStop() })

// 舞蹈库悬浮：点一下"悬浮显示"，这块面板（搜索框/筛选/列表，元素本身不动，只是靠 CSS 定位飘出去）
// 就从右侧栏"节目信息/舞蹈库"这个切页里独立出来，变成一个可以拖到任意位置的浮层，这样切回"节目信息"
// 那一页时舞蹈库还留在屏幕上，不用来回切页。里面用的还是同一套 #danceSearch/#danceDurFilter/#danceLibList，
// 悬浮只是加了个 class 改定位，事件绑定、渲染逻辑完全不用动。
const danceLibFloating = ref(false)
const floatX = ref(0)
const floatY = ref(0)
let floatDrag = null
function openDanceLibFloat() {
  if (!danceLibFloating.value && !floatX.value && !floatY.value) {
    floatX.value = Math.max(20, window.innerWidth - 380)
    floatY.value = 90
  }
  danceLibFloating.value = true
}
function closeDanceLibFloat() { danceLibFloating.value = false }
function startFloatDrag(e) {
  floatDrag = { startX: e.clientX, startY: e.clientY, baseX: floatX.value, baseY: floatY.value }
  e.currentTarget.setPointerCapture(e.pointerId)
}
function onFloatDrag(e) {
  if (!floatDrag) return
  floatX.value = Math.max(6, Math.min(window.innerWidth - 300, floatDrag.baseX + (e.clientX - floatDrag.startX)))
  floatY.value = Math.max(6, Math.min(window.innerHeight - 80, floatDrag.baseY + (e.clientY - floatDrag.startY)))
}
function endFloatDrag(e) {
  floatDrag = null
  try { e.currentTarget.releasePointerCapture(e.pointerId) } catch (_) {}
}

onMounted(() => {
  const el = root.value
  const $ = (id) => el.querySelector('#' + id)
  const $$ = (sel) => el.querySelectorAll(sel)

  // 每个位号现在是一串按时间顺序排列的舞蹈片段（blocks），不是单个舞蹈——一条轨道可以连续拖入
  // 多段动作，每段的宽度按该舞蹈在库里的真实时长（dances[].dur）算，不是统一的固定秒数。
  let slots = [
    { n: '1号', model: 'G1', blocks: [{ name: '开场·群体挥手迎宾' }] },
    { n: '2号', model: 'G1', blocks: [{ name: '队形交叉步组合' }] },
    { n: '3号', model: 'G1', blocks: [{ name: '队形交叉步组合' }] },
    { n: '4号', model: 'H2', blocks: [{ name: '节庆欢乐互动' }] },
    { n: '5号', model: 'G1', blocks: [{ name: '谢幕鞠躬序列' }] },
  ]
  if (program.value?.slots) slots = JSON.parse(JSON.stringify(program.value.slots))
  // 轨道舞蹈块上的状态：只显示阶段（编排中 / 重定向 / 可部署），不细分方案，也不能点击。
  function blockStageHtml(b) {
    const d = dances.find(x => x.id === b.danceId) || dances.find(x => x.name === b.name)
    const stage = d ? danceStage(d) : '编排中'
    return `<span class="block-stage status-badge tone-${stage === '可部署' ? 'single' : stage === '重定向' ? 'retarget' : 'draft'}">${stage}</span>`
  }
  function firstDanceName(s) { return s.blocks[0] ? s.blocks[0].name : '' }
  let activeSlot = 0
  function renderSlots() {
    $('slotList').innerHTML = slots.map((s, i) => {
      const modelLabel = ROBOT_MODELS[s.model] ? ROBOT_MODELS[s.model].label : (s.model || '未指定机型')
      return `<div class="slotrow ${i === activeSlot ? 'active' : ''}" data-i="${i}"><span>${s.n}</span><span style="color:var(--text-faint); font-size:11px;">${modelLabel}</span></div>`
    }).join('')
    $$('.slotrow').forEach(elm => elm.addEventListener('click', () => {
      activeSlot = +elm.getAttribute('data-i')
      renderSlots()
      toast('已选中 ' + slots[activeSlot].n)
      const idx = dances.findIndex(d => d.name === firstDanceName(slots[activeSlot]))
      if (idx >= 0) previewDance(idx, true)
    }))
  }
  // 位号可选范围是固定的 1~12 号，不能取决于"机器人数量"——那个输入框是只读的、跟着 slots 走，
  // 用它当上限的话，当前有几台就只能选到几号，永远选不到下一个空号，"新增"就成了只能改已有位号的机型。
  const MAX_SLOTS = 12
  function openAddSlotModal() {
    slotOptions.value = Array.from({ length: MAX_SLOTS }, (_, i) => `${i + 1}号`)
    slotTaken.value = slots.map(s => s.n)
    const empty = slotOptions.value.find(n => !slots.some(s => s.n === n))
    if (!empty) { toast('位号已满，最多支持 ' + MAX_SLOTS + ' 台机器人'); return }
    slotForm.value = { slot: empty, model: 'G1' }
    showSlotModal.value = true
  }
  function confirmAddSlot() {
    const model = slotForm.value.model || 'G1'
    const n = slotForm.value.slot
    let slot = slots.find(s => s.n === n)
    if (slot) {
      slot.model = model
    } else {
      // 队形站位/走位标记（formation.positions、cue.positions/transit/paths）都是按机器人下标对齐的，
      // 新位号按编号插在中间时，要在同一个下标位置补一个默认值，否则它后面的机器人会拿到别人的站位。
      let idx = slots.findIndex(s => parseInt(s.n, 10) > parseInt(n, 10))
      if (idx < 0) idx = slots.length
      slots.splice(idx, 0, { n, model, blocks: [] })
      const pos = newRobotPosition() // 只算一次，每个节点里这台新机器人用同一个默认站位
      formation.positions.splice(idx, 0, pos.slice())
      formationCues.forEach(cue => {
        cue.positions.splice(idx, 0, pos.slice())
        cue.transit.splice(idx, 0, false)
        const shifted = {}
        Object.keys(cue.paths || {}).forEach(k => { shifted[+k >= idx ? +k + 1 : +k] = cue.paths[k] })
        cue.paths = shifted
      })
    }
    activeSlot = Math.max(0, slots.findIndex(s => s.n === n))
    $('robotCountInput').value = Math.max(+$('robotCountInput').value || 0, slots.length)
    ensureFormationPositions()
    ensureCuePositions()
    renderSlots(); renderStageDots(); renderTrackRows(); renderPreviewGrid(); renderTransitList(); renderDanceLib()
    showSlotModal.value = false
    toast('已配置位号 ' + n)
  }
  el.__openAddSlotModal = openAddSlotModal
  el.__confirmAddSlot = confirmAddSlot
  renderSlots()

  // "机器人数量"是只读的展示值，跟着 slots 走，不能直接在这个框里改数字——增减机器人只能通过下面
  // "+新增位号"这个入口（选号位/机型/编码，逐个配置），不支持在这直接批量改数字，避免误操作把已经
  // 编排好的轨道内容连带砍掉。

  // ---- 场地绑定：节目与地图强绑定（在 ProgramEdit.vue 顶部"绑定地图"下拉里选，这里不重复放一份控件），
  // 队形编排的可用范围就是那张地图里画的"表演"区域——没绑地图或者地图还没画表演区域时，退回一个默认矩形范围兜底。
  const DEFAULT_CLIP = 'polygon(6% 8%, 94% 8%, 94% 92%, 6% 92%)'
  function currentClipPath() {
    const zone = performanceZone.value
    const map = boundMap.value
    if (!zone || !map || !map.naturalW) return DEFAULT_CLIP
    const pts = zone.points.map(([x, y]) => `${(x / map.naturalW * 100).toFixed(2)}% ${(y / map.naturalH * 100).toFixed(2)}%`)
    return `polygon(${pts.join(', ')})`
  }
  function zoneBBoxPercent() {
    const zone = performanceZone.value
    const map = boundMap.value
    if (!zone || !map || !map.naturalW) return null
    const xs = zone.points.map(p => p[0] / map.naturalW * 100)
    const ys = zone.points.map(p => p[1] / map.naturalH * 100)
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
  }
  // 队形模板原本是按"整个舞台 0-100%"给的坐标；绑了地图之后，把这套坐标等比例收进"表演"区域的外接矩形里，
  // 这样"应用队形"生成出来的站位天然落在表演区域里，不用每次手动拖。
  function remapToZone(positions) {
    const bbox = zoneBBoxPercent()
    if (!bbox) return positions
    return positions.map(([px, py, facing]) => [
      bbox.x0 + (px / 100) * (bbox.x1 - bbox.x0),
      bbox.y0 + (py / 100) * (bbox.y1 - bbox.y0),
      facing,
    ])
  }
  // remapToZone 的逆运算：把当前舞台上（可能已经收进表演区域外接矩形）的站位坐标换算回
  // "整个舞台 0-100%"的模板坐标系——保存成"我的模板"时要存这套通用坐标，不然换一个节目/
  // 换一张地图（表演区域外接矩形不一样）应用这个模板，站位就会跟着走形、对不上原来编的队形。
  function unmapFromZone(positions) {
    const bbox = zoneBBoxPercent()
    if (!bbox) return positions.map(p => p.slice())
    const w = (bbox.x1 - bbox.x0) || 1
    const h = (bbox.y1 - bbox.y0) || 1
    return positions.map(([px, py, facing]) => [
      Math.max(0, Math.min(100, (px - bbox.x0) / w * 100)),
      Math.max(0, Math.min(100, (py - bbox.y0) / h * 100)),
      facing,
    ])
  }
  function venueLabel() {
    if (!boundMap.value) return ''
    if (!performanceZone.value) return `地图：${boundMap.value.name}（还没画表演区域，暂用默认范围）`
    return `地图：${boundMap.value.name}（队形范围已按表演区域限定）`
  }
  // "聚焦表演区"看到的地图背景（MapZonesOverlay，这里传 fit="contain" 完整保留全部像素，不能用
  // 默认的 cover——cover 会在这层变换生效之前，就按 #stageZoneZoom 这个框固定的宽高比先把原图边缘
  // 裁掉一截，裁没的像素后面这层缩放平移怎么都补不回来，之前"表演"区域顶边贴着原图顶边、缺一点
  // 余量的地图就是被这样永久裁掉一截，露出上面空白、看着"显示不全"）。如果不做任何处理，contain
  // 铺满的永远是整张场地图（四周会留黑边），表演区只是其中一小块，框越大、表演区在画面里占比反而
  // 越小，站位圆点（固定像素大小）相对就显得又挤又大。这里按"表演"区域在原图里的外接矩形，反算
  // 一个 translate+scale，把镜头顶到表演区域近似铺满整个框（四周留一点边）——机器人圆点是这个框的
  // 子节点，位置本来就按表演区域收拢过（remapToZone），跟着这层变换一起缩放平移，天然对得上，不用
  // 再单独处理圆点。
  function fitZoneZoom(zoomEl) {
    if (!zoomEl) return
    const map = boundMap.value
    const bbox = (map && map.naturalW) ? zoneBBoxPercent() : null
    const ww = zoomEl.offsetWidth, wh = zoomEl.offsetHeight
    if (!map || !bbox || !ww || !wh) { zoomEl.style.transform = 'none'; return }
    const nw = map.naturalW, nh = map.naturalH
    // contain 基准：取小的那个缩放比，保证整张原图都完整落在框内（可能留黑边），不丢像素。
    const coverScale = Math.min(ww / nw, wh / nh)
    const offX = (nw * coverScale - ww) / 2
    const offY = (nh * coverScale - wh) / 2
    const zx0 = bbox.x0 / 100 * nw * coverScale - offX
    const zx1 = bbox.x1 / 100 * nw * coverScale - offX
    const zy0 = bbox.y0 / 100 * nh * coverScale - offY
    const zy1 = bbox.y1 / 100 * nh * coverScale - offY
    const zoneW = zx1 - zx0, zoneH = zy1 - zy0
    if (zoneW <= 0 || zoneH <= 0) { zoomEl.style.transform = 'none'; return }
    const PAD = 0.94 // 表演区四周留 6% 空隙，别正好顶到框边缘
    const s = Math.min(ww * PAD / zoneW, wh * PAD / zoneH)
    const cx = (zx0 + zx1) / 2, cy = (zy0 + zy1) / 2
    // 表演区形状很扁（比框还扁）、又紧贴原图顶边的时候，居中对齐算出来的位移会把图往下推
    // 出框外，上面露一截空白、下面缺一截——把位移夹在"图片缩放后依然盖满整个框"的合法区间内
    // （标准的"缩放后不能拖出边界"公式：tx∈[ww*(1-s),0]，ty∈[wh*(1-s),0]），就不会露底了。
    let tx = ww / 2 - cx * s, ty = wh / 2 - cy * s
    tx = Math.min(0, Math.max(ww * (1 - s), tx))
    ty = Math.min(0, Math.max(wh * (1 - s), ty))
    zoomEl.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${s.toFixed(4)})`
  }
  function fitAllZoneZoom() {
    if ($('stagePreviewZoneZoom')?.offsetParent) fitZoneZoom($('stagePreviewZoneZoom'))
    // 弹窗开着的时候才会存在，v-if 关掉就没有这个元素，$() 找不到直接跳过。
    if ($('modalStageZoneZoom')) fitZoneZoom($('modalStageZoneZoom'))
  }
  function renderVenueShape() {
    const clip = currentClipPath()
    const previewShape = $('venueShapePreview')
    const accessShape = $('venueShapeAccess')
    const modalShape = $('modalVenueShapeStage')
    if (previewShape) previewShape.style.clipPath = clip
    if (accessShape) accessShape.style.clipPath = clip
    if (modalShape) modalShape.style.clipPath = clip
    const label = venueLabel()
    const badge = $('venueBadge')
    if (badge) { badge.textContent = label; badge.style.display = label ? '' : 'none' }
    const accessBadge = $('accessVenueBadge')
    if (accessBadge) { accessBadge.textContent = label; accessBadge.style.display = label ? '' : 'none' }
    fitAllZoneZoom()
  }
  renderVenueShape()
  window.addEventListener('resize', fitAllZoneZoom)
  cleanupFns.push(() => window.removeEventListener('resize', fitAllZoneZoom))

  // ---- 队形编排：MVP 阶段节目库不做队形切换，只规定一个静态队形，拖拽舞台圆点调整站位即可 ----
  // 每个位号除了 [x, y] 站位，现在还带第三个数——面向角度（0=正上，顺时针，跟 CSS rotate 同向），
  // 默认 180° 朝下（背对舞台后方的检票区/看台方向），拖拽圆点上冒出来的小三角就能改面向。
  const DEFAULT_FACING = 180
  // 每台机器人固定一个标记色——轨道左侧位号旁边的小圆点、队形缩略图里的圆点都用这份颜色，
  // 同一台机器人在哪都是同一个颜色，方便隔着好几个队形节点认出"这个点是几号机器人"。
  // 位号数量超过颜色表长度就循环复用（一般不会有那么多台）。
  const ROBOT_COLORS = ['#f5a623', '#3ddc84', '#5b9bff', '#ff6b9d', '#9a7bff', '#2dd6c4']
  function robotColor(i) { return ROBOT_COLORS[i % ROBOT_COLORS.length] }
  // 自定义路径的连线统一用这一个颜色，不跟着 robotColor 走——机器人是哪台已经由起点/终点的点
  // 本身的颜色交代了，线再各自变色反而在暖色调的表演区底色上显脏（偏黄/偏橘），不如统一成一个
  // 跟场地配色都压得住的深色，谁的线都一样清楚。
  const PATH_LINE_COLOR = '#33415c'
  const templatePositions = {
    '三角形站位轮换': [[30, 35, 180], [50, 25, 180], [70, 35, 180], [40, 65, 180], [60, 65, 180]],
    '一字横排': [[20, 45, 180], [35, 45, 180], [50, 45, 180], [65, 45, 180], [80, 45, 180]],
    '圆形环绕': [[50, 20, 180], [74, 33, 180], [66, 58, 180], [34, 58, 180], [26, 33, 180]],
  }
  let formation = { name: '三角形站位轮换', positions: remapToZone(templatePositions['三角形站位轮换'].map(p => p.slice())) }
  // 新机器人的默认站位：表演区左下角，从下往上排成一列，一眼能看出是"刚加进来、还没编排"的，也不会
  // 叠在已有队形中间。坐标按表演区自己的 0~100 换算再收进地图里（直接用 [50,50] 在地图坐标系里是整张
  // 图的正中，可能压根不在表演区里）；x 取 12、最底一台 y 取 88，是为了在斜边/异形的表演区里也落在区域内。
  // 已经有人占着的位置（比如前面加的、或拖过来的）就往上找下一个空位。队形节点里没勾"需要移动"的机器人站位
  // 是沿着开场队形一路继承下来的，所以只按开场队形的站位去避让。
  const STAGING_STEP = 14 // 相邻两台的间距（表演区 0~100 坐标），要比圆点直径加朝向小三角大，不然会挤在一起
  // 表演区多边形换算到"表演区外接矩形 0~100"的局部坐标，跟队形站位同一套坐标系，方便直接判断点在不在区域里。
  function zoneLocalPolygon() {
    const zone = performanceZone.value, map = boundMap.value, bbox = zoneBBoxPercent()
    if (!zone || !map || !map.naturalW || !bbox) return null
    const w = (bbox.x1 - bbox.x0) || 1, h = (bbox.y1 - bbox.y0) || 1
    return zone.points.map(([x, y]) => [(x / map.naturalW * 100 - bbox.x0) / w * 100, (y / map.naturalH * 100 - bbox.y0) / h * 100])
  }
  function pointInPolygon(pt, poly) {
    let inside = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j]
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside
    }
    return inside
  }
  // 表演区往往是斜边/异形的，外接矩形的左下角可能根本在区域外面——所以先从左往右找一条竖线，使这一列
  // 前 6 个位置（含四周留一圈余量）都落在多边形里；没有地图/没有多边形就直接取靠左的 12。
  function stagingColumnX() {
    const poly = zoneLocalPolygon()
    if (!poly) return 12
    const M = 4
    for (let x = 8; x <= 60; x += 2) {
      const ok = [0, 1, 2, 3, 4, 5].every(k => {
        const y = 88 - k * STAGING_STEP
        return [[x, y], [x - M, y], [x + M, y], [x, y - M], [x, y + M]].every(p => pointInPolygon(p, poly))
      })
      if (ok) return x
    }
    return 12
  }
  function newRobotPosition() {
    const base = formationCues.length ? formationCues[0].positions : formation.positions
    const taken = unmapFromZone(base)
    const x = stagingColumnX()
    let pick = null
    // 一列放 6 台（从下往上），放满了往右再开一列。
    for (let c = 0; c < 3 && !pick; c++) {
      for (let k = 0; k < 6 && !pick; k++) {
        const p = [x + c * STAGING_STEP, 88 - k * STAGING_STEP, DEFAULT_FACING]
        if (taken.every(t => Math.hypot(t[0] - p[0], t[1] - p[1]) >= STAGING_STEP * 0.6)) pick = p
      }
    }
    return remapToZone([pick || [x, 88, DEFAULT_FACING]])[0].slice()
  }
  function ensureFormationPositions() {
    while (formation.positions.length < slots.length) formation.positions.push(newRobotPosition())
    formation.positions.length = slots.length
  }

  // ---- 队形节点（走位切换）：只有绑了地图才启用——没有地图就没有真实的空间/路径基准，机器人从
  // 一个站位走到另一个站位这段路怎么走是不安全的，所以无地图模式维持原有的"单一静态队形"不变。
  // 绑了地图之后，队形可以在时间轴上插多个"节点"：
  //   · 第1个节点（开场队形）——直接由③进退场路径编排的入场路径决定终点站位，节目一开始机器人
  //     就已经站在这里准备跳了，不存在"走不走位"这回事，不需要勾选，就是普通单层可拖拽编辑。
  //   · 从第2个节点起——分两层：灰色图层是上一个节点的站位（只读参考，代表"不勾选就留在这继续
  //     跳舞"）；蓝色图层一开始是空的，用户先勾选哪些机器人"需要移动"，勾上的那个机器人才会在
  //     蓝色图层冒出一个可拖拽的点（初始位置跟灰色点重合，再拖去目标站位）。没勾选的机器人只留
  //     灰色点，代表原地不动、继续执行自己轨道上的舞蹈。
  let formationCues = []
  let activeCueIdx = -1
  let cuePreviewMode = false // 合并预览：把灰色+蓝色两层合成一层，每个机器人只显示它这个节点最终站在哪
  function cueEnabled() { return !!boundMap.value }
  function ensureCuePositions() {
    formationCues.forEach(cue => {
      while (cue.positions.length < slots.length) cue.positions.push(newRobotPosition())
      cue.positions.length = slots.length
      while (cue.transit.length < slots.length) cue.transit.push(false)
      cue.transit.length = slots.length
      if (!cue.paths) cue.paths = {}
    })
  }
  function addFormationCue() {
    if (!cueEnabled()) return
    // 当前节点（开场队形除外）一个机器人都没勾选"需要移动"，说明这个节点还没实际发生任何
    // 队形变化，不允许在这种空节点后面再加下一个节点——否则track里会插入一堆没有意义的空走位。
    if (activeCueIdx >= 1) {
      const cur = formationCues[activeCueIdx]
      if (cur && !cur.transit.some(Boolean)) {
        toast('当前队形节点还没有机器人需要移动，请先勾选至少一个"需要移动"再添加下一个节点')
        return
      }
    }
    const idx = formationCues.length
    const label = idx === 0 ? '开场队形' : `队形${idx + 1}`
    formationCues.push({
      id: 'cue' + Date.now() + Math.floor(Math.random() * 1000),
      label,
      positions: formation.positions.map(p => p.slice()),
      // 开场队形（idx===0）没有走位这个概念，transit 值不影响任何渲染；从第2个节点起默认
      // 全部不勾选（蓝色图层一开始是空的），必须用户主动勾选才会出现可拖拽的新站位点。
      transit: slots.map(() => false),
      // 走位路径——默认不存在（=交给机器人现场自主导航，编排工具里不用管、不画）。只有用户
      // 主动切到"自定义路径"模式的那几台机器人，才会在这里以 { i: [[x,y], ...] } 存一条从
      // 上一站位到这一站目标点之间的途经点折线；稀疏对象，没有自定义路径的机器人不占键。
      paths: {},
    })
    activeCueIdx = formationCues.length - 1
    cuePreviewMode = false
    renderTransitList(); renderStageDots(); renderPathPanel()
    toast('已添加队形节点：' + label)
  }
  function cuePrevPositions(idx) {
    return idx > 0 ? formationCues[idx - 1].positions : formation.positions
  }
  function selectCue(idx) {
    if (idx < 0 || idx >= formationCues.length) return
    activeCueIdx = idx
    cuePreviewMode = false
    const cue = formationCues[idx]
    const prev = cuePrevPositions(idx)
    // formation.positions 始终存这个节点"最终解析结果"：勾了移动的机器人用它自己的新坐标，
    // 没勾的机器人直接继承上一个节点的坐标——队形俯视图、保存队形/存模板这些下游功能都读这份
    // 已经合并好的数据，不需要关心"两图层"这个编辑态细节。
    formation.positions = cue.positions.map((p, i) => (idx === 0 || cue.transit[i] ? p.slice() : (prev[i] || p).slice()))
    renderStageDots(); renderTransitList(); renderPathPanel()
  }
  // 删一个节点必须连它后面所有节点一起删——每个节点的"上一站位"（cuePrevPositions）都是按数组
  // 相邻关系算的，不是存的显式父子引用；只删中间那一个，后面的节点会悄悄接到错的"上一站"上
  // （数组下标一往前挪，它们的 prev 实际指向的就变成了另一个节点），走位数据全乱但界面上完全
  // 看不出来。删除即连带删除，是唯一能保证数据不结成一团乱麻的做法。
  function removeCue(idx) {
    if (idx < 0 || idx >= formationCues.length) return
    const removedCount = formationCues.length - idx
    const removed = formationCues.slice(idx)
    // 删节点之前先把它们在各机器人轨道里插的走位占位块清掉，不然会留下引用一批已经不存在的
    // 队形节点的孤儿块，谁也管不了它们。
    removed.forEach(cue => {
      slots.forEach(s => {
        const bi = s.blocks.findIndex(b => b.isTransit && b.cueId === cue.id)
        if (bi >= 0) s.blocks.splice(bi, 1)
      })
    })
    formationCues.splice(idx)
    if (activeCueIdx >= formationCues.length) activeCueIdx = formationCues.length - 1
    if (activeCueIdx >= 0) selectCue(activeCueIdx)
    else { cuePreviewMode = false; renderStageDots(); renderTransitList(); renderPathPanel() }
    renderTrackRows()
    toast(removedCount > 1
      ? '「' + removed[0].label + '」之后的 ' + (removedCount - 1) + ' 个节点依赖它的站位，一并删除了'
      : '已删除「' + removed[0].label + '」')
  }
  // 折线总长——依次累加相邻两点的直线距离。
  function pathLength(points) {
    let d = 0
    for (let k = 1; k < points.length; k++) {
      d += Math.hypot((points[k][0] || 0) - (points[k - 1][0] || 0), (points[k][1] || 0) - (points[k - 1][1] || 0))
    }
    return d
  }
  // 走位占位块：距离越远走位时间越长的粗略估算（约每12%舞台宽度耗时1秒），夹在1.5~8秒之间，
  // 只是给个大致合理的默认值，不是真的按机器人物理限速算的。传了 waypoints（自定义路径的
  // 途经点）就按"起点→途经点→…→终点"这条折线的总长算，没传就还是起点到终点的直线距离——
  // 对应"自动导航"场景：路径交给机器人现场自己规划，这里没有真实路径长度可用，直线估个大概。
  function estimateWalkDur(a, b, waypoints) {
    const dist = waypoints && waypoints.length ? pathLength([a, ...waypoints, b]) : Math.hypot((a[0] || 0) - (b[0] || 0), (a[1] || 0) - (b[1] || 0))
    return Math.max(1.5, Math.min(8, dist / 12))
  }
  // 点 p 在线段 a-b 上的最近点，附带 t（0~1，落在线段哪个比例位置上，夹在两端之间）。
  function closestPointOnSegment(p, a, b) {
    const abx = b[0] - a[0], aby = b[1] - a[1]
    const len2 = abx * abx + aby * aby
    let t = len2 > 0 ? ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / len2 : 0
    t = Math.max(0, Math.min(1, t))
    return [a[0] + abx * t, a[1] + aby * t, t]
  }
  const PATH_OBSTACLE_R = 7 // 百分比坐标下的安全半径，比机器人点的视觉footprint略大一点缓冲
  // 给"自定义路径"模式一个开局建议：从 a 到 b 的直线，如果有 obstacles（不参与本节点走位、
  // 原地不动的机器人站位）离这条直线太近，找离得最近（最"挡道"）的那一个，在离它最近的直线
  // 位置插一个绕开点，往垂直于 a-b、离障碍物更远的那一侧推出安全半径。只处理最挡道的一个，
  // 不是严格的多障碍物路径规划——单点绕障对这个场景够用了，剩下的（万一还有别的挡道）交给
  // 用户自己接着拖，比强行做一个可能来回震荡绕不出来的多障碍算法更可靠。
  function suggestPath(a, b, obstacles) {
    let worst = null, worstDist = PATH_OBSTACLE_R, worstPoint = null
    obstacles.forEach(o => {
      const [cx, cy, t] = closestPointOnSegment(o, a, b)
      if (t <= 0.02 || t >= 0.98) return
      const dist = Math.hypot(cx - o[0], cy - o[1])
      if (dist < worstDist) { worstDist = dist; worst = o; worstPoint = [cx, cy] }
    })
    if (!worst) return []
    const [cx, cy] = worstPoint
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const len = Math.hypot(dx, dy) || 1
    let nx = -dy / len, ny = dx / len
    if (nx * (worst[0] - cx) + ny * (worst[1] - cy) > 0) { nx = -nx; ny = -ny }
    const push = PATH_OBSTACLE_R - worstDist + 3
    return [[
      Math.max(0, Math.min(100, cx + nx * push)),
      Math.max(0, Math.min(100, cy + ny * push)),
    ]]
  }
  function transitBlockName(cue) { return '走位→' + cue.label }
  function findTransitBlock(slotIdx, cueId) {
    return slots[slotIdx].blocks.find(b => b.isTransit && b.cueId === cueId)
  }
  // 这个节点是否已经"加入轨道"过——只要随便哪台机器人的轨道上还留着这个节点的走位块就算数，
  // 用来在①里给按钮显示"加入轨道"还是"更新轨道"，也用来在②的"队形展示"跳转时判断有没有东西可跳。
  function cueIsCommitted(cue) {
    return slots.some(s => s.blocks.some(b => b.isTransit && b.cueId === cue.id))
  }
  // 显式"加入轨道"：把这个节点里勾了"需要移动"的所有机器人，一起铺到各自轨道上——起点统一对齐
  // （目前所有机器人轨道里最晚的那一刻，不只是参与走位那几台的，保证新加的这段绝不会插到任何
  // 已经铺好的动作/走位前面去），但每台机器人自己走多远、就按自己的距离估一个自己的时长，不再
  // 强行拉成同一个时长——走得近的先到、走得远的晚一点到，起点一样、终点各走各的，更贴近现实，
  // 而且每台的终点（缓冲时间）后面还能在轨道上单独拖右边缘微调，见 track-block[data-role=transit]
  // 的 reshandle-right。已经手动拖过的那台（existing.manualDur）重新点"加入/更新轨道"时不会
  // 被自动估算的时长覆盖掉，只更新起点，不然用户刚调好的缓冲时间又被冲掉了。
  function addCueToTrack(cueIdx) {
    const cue = formationCues[cueIdx]
    if (!cue || cueIdx === 0) return false // 开场队形没有走位这回事，没什么好加的
    // 必须按①里排的顺序依次加入——不然轨道上节点的先后顺序会跟队形编排顺序对不上，
    // 用户以为"这几个节点是按顺序连贯下来的"，结果轨道上却是乱的。
    for (let j = 1; j < cueIdx; j++) {
      if (!cueIsCommitted(formationCues[j])) {
        toast('请先把「' + formationCues[j].label + '」加入轨道，再加这一个——轨道上的顺序要跟队形节点的先后顺序一致')
        return false
      }
    }
    const idxs = slots.map((_, i) => i).filter(i => cue.transit[i])
    if (!idxs.length) { toast('这个队形节点还没有机器人标记「需要移动」，先在地图上点灰点标记'); return false }
    const prev = cuePrevPositions(cueIdx)
    const start = Math.max(0, ...slots.map(s => slotDur(s)))
    idxs.forEach(i => {
      const slot = slots[i]
      const existing = findTransitBlock(i, cue.id)
      const myDur = estimateWalkDur(prev[i] || [50, 50], cue.positions[i] || [50, 50], cue.paths[i])
      if (existing) { existing.start = start; if (!existing.manualDur) existing.dur = myDur }
      else slot.blocks.push({ name: transitBlockName(cue), isTransit: true, cueId: cue.id, start, dur: myDur })
    })
    renderTrackRows()
    const maxDur = Math.max(...idxs.map(i => blockDur(findTransitBlock(i, cue.id))))
    toast('已把「' + cue.label + '」的走位加入轨道（' + idxs.length + ' 台机器人，最长 ' + maxDur.toFixed(1) + 's）')
    return true
  }
  // 队形编排入口：轨道页"队形变换"标记条上的"＋"（新建节点）、点已有图钉（编辑节点）；无地图模式下
  // 点唯一的"开场队形"图钉（编辑静态队形）。有地图：新建就顺手 addFormationCue() 建一个草稿节点，点
  // 已有的就 selectCue() 选中它；然后把弹窗打开、等 Vue 真的把弹窗里那份地图 DOM 挂出来之后（nextTick）
  // 再去建弹窗自己的相机实例、画机器人点——弹窗每次开都是重新 mount 的（v-if），相机实例（modalCam）
  // 也就每次重新建一个，不需要手动清理上一份。
  let modalCam = null
  let modalCueWasCommitted = false
  function openAddCueModal(cueIdx) {
    if (cueEnabled()) {
      const isNew = cueIdx == null
      if (isNew) {
        const before = formationCues.length
        addFormationCue()
        if (formationCues.length === before) return // 被"当前节点还没有机器人需要移动"拦下了，不开弹窗
        cueIdx = formationCues.length - 1
      } else {
        selectCue(cueIdx)
      }
      // 开场队形（idx 0）永远没有走位块，cueIsCommitted 对它恒为 false——已经存在的开场队形不能因此在
      // "取消"时被当成没提交过的草稿删掉，所以"已存在=已提交"要单独认。
      modalCueWasCommitted = !isNew && (cueIdx === 0 || cueIsCommitted(formationCues[cueIdx]))
      modalCueTitle.value = formationCues[cueIdx].label
      modalCueIdx.value = cueIdx
      modalCommitted.value = cueIdx > 0 && cueIsCommitted(formationCues[cueIdx])
    } else {
      modalCueWasCommitted = true
      modalCueIdx.value = -1
      modalCommitted.value = false
    }
    showAddCueModal.value = true
    nextTick(() => {
      const vp = $('modalStageViewport'), world = $('modalStageWorld')
      if (vp && world) {
        modalCam = createMapCamera(vp, world)
        modalCam.bindButtons($('modalZoomInBtn'), $('modalZoomOutBtn'), $('modalZoomStageBtn'), $('modalZoomAllBtn'))
      }
      renderMyTemplateOptions()
      const tplSel = $('templateSel')
      if (tplSel && Array.from(tplSel.options).some(o => o.value === formation.name)) tplSel.value = formation.name
      renderVenueShape()
      renderStageDots()
      renderTransitList()
      renderPathPanel()
      if (modalCam) modalCam.focusStage()
    })
  }
  function closeCueModal() {
    showAddCueModal.value = false
    modalCam = null
    // 弹窗关掉后，队形俯视图预览要跟着最终站位刷新一遍。
    renderStageDots()
    renderCueMarkerRow()
  }
  function confirmAddCueModal() {
    // 开场队形（idx 0）和无地图的静态队形没有"加入轨道"这回事——它们是直接编辑 formation.positions 的
    // 基准站位，拖拽的瞬间就已经生效，这里点确认只是关掉弹窗，不需要（也不能）走 addCueToTrack；
    // closeCueModal 会顺带把标记条重画一遍，刚创建的开场队形图钉才会立刻出现。
    if (!cueEnabled() || activeCueIdx === 0) { closeCueModal(); return }
    const cueId = formationCues[activeCueIdx]?.id
    if (addCueToTrack(activeCueIdx)) { closeCueModal(); nextTick(() => revealCueOnTrack(cueId)) }
  }
  // 新加的走位块铺在所有轨道现有内容的最后面，时间轴又常常比面板宽——不带用户看过去，就会以为"没加上"。
  // 加入成功后把时间轴横向滚到新走位块的位置，并让这些块闪一下，同时保证时间轴在页面视野里。
  function revealCueOnTrack(cueId) {
    const wrap = $('programTimelineWrap')
    if (!wrap || !cueId) return
    let minStart = Infinity
    const targets = []
    slots.forEach((sl, si) => sl.blocks.forEach((b, bi) => {
      if (b.isTransit && b.cueId === cueId) { minStart = Math.min(minStart, Number(b.start) || 0); targets.push([si, bi]) }
    }))
    if (!targets.length) return
    wrap.scrollTo({ left: Math.max(0, minStart * PX_PER_SEC - 160), behavior: 'smooth' })
    wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    targets.forEach(([si, bi]) => {
      const blk = wrap.querySelector(`#trackRows .track-block[data-slot="${si}"][data-blockidx="${bi}"]`)
      if (blk) { blk.classList.remove('flash-new'); void blk.offsetWidth; blk.classList.add('flash-new') }
    })
  }
  function cancelAddCueModal() {
    // 新建但从没提交过（草稿节点）——取消就直接撤销，不留一个空节点；
    // 编辑已经提交过的节点则不删，只是这次调整没确认，轨道上保留调整前的状态。
    if (cueEnabled() && !modalCueWasCommitted) removeCue(activeCueIdx)
    closeCueModal()
  }
  // 弹窗里直接删掉这个队形节点——不管是草稿还是已经加入轨道的，都真删（跟"取消"不一样，取消
  // 对已提交的节点是保留不动的）：先把参与走位的机器人在轨道上留的走位块清掉，再把节点本身从
  // 队形列表里摘掉，最后关弹窗。
  function deleteActiveCue() {
    if (!formationCues[activeCueIdx]) return
    removeCue(activeCueIdx) // 删除本身（含连带删除提示）由 removeCue 统一负责
    closeCueModal()
  }
  // 弹窗标题栏直接改名——打字过程中就实时写回 cue.label 并重画图钉，所见即所得；
  // 失焦时兜底一下，剪掉首尾空格，空值/纯空格就退回默认名，不允许队形节点没有名字。
  function renameActiveCueLabel(v) {
    const cue = formationCues[activeCueIdx]
    if (!cue) return
    cue.label = v
    // modalCueTitle 这个 ref 也要跟着同步——commitActiveCueLabel（失焦兜底）是从它读值的，
    // 不同步的话点"确认"按钮触发的失焦事件会拿着这个 ref 里没更新过的旧名字把刚打的新名字覆盖掉。
    modalCueTitle.value = v
    renderCueMarkerRow()
  }
  function commitActiveCueLabel() {
    const cue = formationCues[activeCueIdx]
    if (!cue) return
    const v = (modalCueTitle.value || '').trim()
    cue.label = v || (activeCueIdx === 0 ? '开场队形' : `队形${activeCueIdx + 1}`)
    modalCueTitle.value = cue.label
    renderCueMarkerRow()
  }
  // 队形变换标记条上每个节点的缩略图：表演区外接矩形铺满一个 0~100 的正方形画布，画的是这个
  // 节点这一刻全部机器人的站位（不只是这一步动了的那几台）——cue.positions[i] 对没勾"需要移动"
  // 的机器人来说，本来就是它创建这个节点那一刻继承下来的站位（见 addFormationCue/writeRobotPosition），
  // 天然就是"这个节点这一刻它应该站哪"，不用另外再合并①里"上一节点位置"那份数据。每个点用这台
  // 机器人自己固定的标记色（robotColor），跟轨道左侧位号旁的色点对得上，一眼认出是几号机器人。
  function cueThumbnailSvg(cue, cueIdx) {
    const zone = performanceZone.value
    const map = boundMap.value
    if (!zone || !map || !map.naturalW) return ''
    const toPct = (px, py) => [px / map.naturalW * 100, py / map.naturalH * 100]
    const normed = zone.points.map(p => toPct(p[0], p[1]))
    const xs = normed.map(p => p[0]), ys = normed.map(p => p[1])
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    const w = Math.max(0.001, x1 - x0), h = Math.max(0.001, y1 - y0)
    const norm = (px, py) => [((px - x0) / w * 100).toFixed(1), ((py - y0) / h * 100).toFixed(1)]
    const pts = normed.map(p => norm(p[0], p[1]).join(',')).join(' ')
    // 自定义路径的机器人，缩略图里也拿细虚线画一遍走位折线——跟大地图/弹窗里同一套颜色和虚线
    // 样式，一眼能看出"这个节点里有台机器人是走了条特意规划的路线，不是径直过去的"。
    const prevPositions = cueIdx > 0 ? cuePrevPositions(cueIdx) : null
    const paths = prevPositions ? slots.map((_, i) => {
      if (!cue.paths || !cue.paths[i]) return ''
      const a = prevPositions[i] || [50, 50]
      const b = cue.positions[i] || [50, 50]
      const linePts = [a, ...cue.paths[i], b].map(p => norm(p[0], p[1]).join(',')).join(' ')
      return `<polyline points="${linePts}" fill="none" stroke="${PATH_LINE_COLOR}" stroke-width="1.1"/>`
    }).join('') : ''
    const dots = slots.map((_, i) => {
      const p = cue.positions[i] || [50, 50]
      const [cx, cy] = norm(p[0], p[1])
      return `<circle cx="${cx}" cy="${cy}" r="7" fill="${robotColor(i)}" stroke="#fff" stroke-width="2"/>`
    }).join('')
    return `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet"><polygon points="${pts}" fill="rgba(100,116,139,.16)" stroke="#64748b" stroke-width="2.5"/>${paths}${dots}</svg>`
  }
  function toggleRobotTransit(robotIdx) {
    if (activeCueIdx <= 0) return // 开场队形没有走位勾选
    const cue = formationCues[activeCueIdx]
    cue.transit[robotIdx] = !cue.transit[robotIdx]
    // 不管刚勾上还是刚取消，都把这个机器人在本节点的坐标重置成"上一个节点的坐标"——
    // 刚勾上：蓝色新点从原地开始冒出来，等用户自己拖去目标位置；
    // 刚取消：不再渲染蓝色点了，坐标值本身也一并回退，避免留着一个不再显示、意义不明的脏值。
    const prev = cuePrevPositions(activeCueIdx)
    cue.positions[robotIdx] = (prev[robotIdx] || cue.positions[robotIdx]).slice()
    if (!cue.transit[robotIdx]) {
      // 取消标记：如果之前已经点过"加入轨道"、轨道上还留着这台机器人在这个节点的走位块，
      // 一并撤掉——不然轨道会留着一段跟地图站位对不上的走位（明明已经不走位了，还占着时间）。
      const slot = slots[robotIdx]
      const existing = findTransitBlock(robotIdx, cue.id)
      if (existing) slot.blocks.splice(slot.blocks.indexOf(existing), 1)
      // 这台机器人不走位了，之前给它规划的自定义路径也一起清掉，不留个没人管的孤儿路径。
      delete cue.paths[robotIdx]
    }
    selectCue(activeCueIdx)
    renderTrackRows()
    renderPathPanel()
  }
  function toggleCuePreview() {
    if (activeCueIdx <= 0) return
    cuePreviewMode = !cuePreviewMode
    renderStageDots(); renderTransitList()
  }
  el.__toggleCuePreview = toggleCuePreview
  // 弹窗里只需要"预览合并效果"这一个辅助按钮——谁需要移动直接在地图上点灰点/蓝点切换（见 buildDots 的
  // toggleOnClick），真正把走位铺到轨道上由弹窗底部的"确认"按钮负责。开场队形/无地图静态队形没有走位，不渲染。
  function renderTransitList() {
    const wrap = $('modalTransitList')
    if (!wrap) return
    if (activeCueIdx <= 0) { wrap.innerHTML = ''; return }
    wrap.innerHTML = `<button type="button" class="btn small ghost" id="cuePreviewBtn">${cuePreviewMode ? '◀ 返回编辑' : '👁 预览合并效果'}</button>`
    $('cuePreviewBtn').addEventListener('click', toggleCuePreview)
  }  // 走位路径模式切换——"自动导航"是默认值（cue.paths 里没有这台机器人的键，不画路径、不用管
  // 走法，交给机器人现场自己规划）；点一下切到"自定义路径"，立刻按当前起点/终点+其它不动的
  // 机器人当障碍物，生成一条建议路线做起点，用户再自己拖/加点调整。
  function togglePathMode(i) {
    const cue = formationCues[activeCueIdx]
    if (!cue) return
    if (cue.paths[i]) {
      delete cue.paths[i]
      toast(slots[i].n + ' 恢复为自动导航')
    } else {
      const prev = cuePrevPositions(activeCueIdx)
      const obstacles = slots.map((_, k) => k).filter(k => k !== i && !cue.transit[k]).map(k => prev[k] || [50, 50])
      cue.paths[i] = suggestPath(prev[i] || [50, 50], cue.positions[i] || [50, 50], obstacles)
      toast(slots[i].n + ' 切换为自定义路径，已生成建议路线')
    }
    renderStageDots(); renderPathPanel()
  }
  function resetSuggestedPath(i) {
    const cue = formationCues[activeCueIdx]
    if (!cue || !cue.paths[i]) return
    const prev = cuePrevPositions(activeCueIdx)
    const obstacles = slots.map((_, k) => k).filter(k => k !== i && !cue.transit[k]).map(k => prev[k] || [50, 50])
    cue.paths[i] = suggestPath(prev[i] || [50, 50], cue.positions[i] || [50, 50], obstacles)
    renderStageDots(); renderPathPanel()
    toast('已重新生成建议路线')
  }
  // 预览走位：这个节点里"需要移动"的机器人一起动——不管是自定义路径还是直线自动导航都算进来，
  // 单独预览一台没意义，实际发生的就是大家同时走这一趟，看的就是这几条路径凑在一起顺不顺。
  // 每台按自己的路径/自己的估算时长走，起点对齐、终点各走各的（跟轨道上"起点统一、终点各走
  // 各的"是同一个设计），走得快的先到就地等着。requestAnimationFrame 逐帧插值，纯视觉预览，
  // 不改任何数据；动画结束或者被新一轮预览打断都统一调 renderStageDots() 兜底摆回真实位置。
  let pathPreviewRAF = null
  // 把某个节点"这一步谁走、走去哪、走多久"整理成动画要用的数据——单独抽出来，因为单节点预览
  // 和连续预览（下面 playAllCuesPreview）都要用同一份逻辑，只是调用的节点不一样。
  function buildPreviewRobots(cueIdx) {
    const cue = formationCues[cueIdx]
    if (!cue) return []
    const prev = cuePrevPositions(cueIdx)
    const movingIdx = slots.map((_, i) => i).filter(i => cue.transit[i])
    return movingIdx.map(i => {
      const a = prev[i] || [50, 50]
      const b = cue.positions[i] || [50, 50]
      const wps = cue.paths[i] || []
      const pts = [a, ...wps, b]
      const segLens = []
      let total = 0
      for (let k = 1; k < pts.length; k++) {
        const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])
        segLens.push(d); total += d
      }
      return { i, pts, segLens, total, dur: Math.max(0.4, estimateWalkDur(a, b, wps)) * 1000 }
    })
  }
  // 把一批机器人的走位数据播成动画，返回一个"播完了"的 Promise——连续预览要等一个节点播完
  // 才能接着播下一个，串成一条队列。
  function animateRobots(robots, targets) {
    return new Promise(resolve => {
      if (!robots.length) { resolve(); return }
      const t0 = performance.now()
      const maxDur = Math.max(...robots.map(r => r.dur))
      const frame = (now) => {
        const elapsed = now - t0
        robots.forEach(r => {
          const t = Math.min(1, r.dur ? elapsed / r.dur : 1)
          let travelled = t * r.total
          let seg = 0
          while (seg < r.segLens.length - 1 && travelled > r.segLens[seg]) { travelled -= r.segLens[seg]; seg++ }
          const segLen = r.segLens[seg] || 1
          const segT = segLen ? travelled / segLen : 0
          const p0 = r.pts[seg], p1 = r.pts[seg + 1] || r.pts[seg]
          const x = p0[0] + (p1[0] - p0[0]) * segT
          const y = p0[1] + (p1[1] - p0[1]) * segT
          targets.forEach(target => {
            const dot = [...target.querySelectorAll('.robot-dot:not(.ghost)')].find(d => +d.textContent.trim() === r.i + 1)
            if (dot) { dot.style.left = x + '%'; dot.style.top = y + '%' }
          })
        })
        if (elapsed < maxDur) { pathPreviewRAF = requestAnimationFrame(frame) }
        else { pathPreviewRAF = null; resolve() }
      }
      pathPreviewRAF = requestAnimationFrame(frame)
    })
  }
  function playPathPreview() {
    if (activeCueIdx <= 0) return
    const robots = buildPreviewRobots(activeCueIdx)
    if (!robots.length) return
    if (pathPreviewRAF) cancelAnimationFrame(pathPreviewRAF)
    const targets = [$('modalStageZoneZoom'), previewStageEl()].filter(Boolean)
    // 播放的时候把路径线/途经点手柄先藏起来——看的是点怎么动，静态的线一直叠在下面反而是干扰，
    // 播完 renderStageDots() 会把编辑态原样画回来，线并没有真的丢。
    targets.forEach(target => target.querySelectorAll('.cue-path-svg, .path-waypoint').forEach(elm => elm.remove()))
    animateRobots(robots, targets).then(() => renderStageDots())
  }
  // 连续预览：两层编辑视图（灰/蓝）只画"当前选中节点"参与走位的那几台，没法直接拿来放好几个
  // 节点连续的动画——换成跟"预览合并效果"一样的单层画法，5 台机器人各自一个点，从开场队形的
  // 站位出发，按轨道提交顺序把已加入轨道的节点一个接一个播完，中间不停顿。播完把两层编辑视图
  // 画回来（不然预览完，地图会一直停在这套简化视图上，编辑不了）。
  async function playAllCuesPreview() {
    if (pathPreviewRAF) cancelAnimationFrame(pathPreviewRAF)
    // 不要求"加入轨道"——预览只是看效果，不是轨道播放，节点还在草稿状态（勾了"需要移动"但
    // 还没点确认）也该看得到；只要这个节点里有至少一台机器人标了"需要移动"就算数，没标的
    // 空节点跳过（没什么可动的）。
    const previewIdx = formationCues.map((_, i) => i).filter(i => i > 0 && formationCues[i].transit.some(Boolean))
    if (!previewIdx.length) { toast('还没有队形节点标记机器人需要移动，没什么可连续预览的'); return }
    // 弹窗没开时（从轨道页标记条的"▶"直接点）动画在"队形俯视图"预览里播——切过去让用户看得见。
    if (!showAddCueModal.value && !(comboSet.size >= 2 && comboSet.has('formation'))) {
      comboSet.clear()
      focusedPreview = 'formation'
      renderPreviewTabs(); layoutPreviews()
    }
    const targets = [$('modalStageZoneZoom'), previewStageEl()].filter(Boolean)
    targets.forEach(target => {
      target.querySelectorAll('.cue-path-svg, .path-waypoint').forEach(elm => elm.remove())
      buildDots(target, formationCues[0].positions, { draggable: false })
    })
    for (const idx of previewIdx) {
      const robots = buildPreviewRobots(idx)
      if (robots.length) await animateRobots(robots, targets)
    }
    renderStageDots()
  }
  // 自定义路径面板：挂在地图正下方，只有真实节点（cueIdx>=1，非合并预览态）且至少一台机器人
  // "需要移动"时才有内容——每台参与走位的机器人一行，"自动导航"⇄"自定义路径"来回切，切到
  // 自定义路径才露出"重新生成"按钮。"▶ 预览走位"是这个节点唯一一个、所有参与走位的机器人
  // 一起动——不管是不是自定义路径都算进去，单独预览一台没意义，实际发生的就是大家同时走这
  // 一趟。①的大地图和②轨道页弹窗各有一份自己的地图，面板也各有一份（两个不同 id），两边
  // 内容完全一样，各画各的。
  function renderPathPanel() {
    renderPathPanelInto($('modalPathPanel'))
  }
  function renderPathPanelInto(wrap) {
    if (!wrap) return
    if (!cueEnabled() || activeCueIdx <= 0 || cuePreviewMode) { wrap.innerHTML = ''; return }
    const cue = formationCues[activeCueIdx]
    const movingIdx = slots.map((_, i) => i).filter(i => cue.transit[i])
    if (!movingIdx.length) { wrap.innerHTML = ''; return }
    const rows = movingIdx.map(i => {
      const has = !!cue.paths[i]
      return `<div class="path-row">
        <span class="robot-color-dot" style="background:${robotColor(i)}"></span>
        <span class="path-row-name">${slots[i].n}</span>
        <button type="button" class="path-mode-btn${has ? ' active' : ''}" data-i="${i}">${has ? '✎ 自定义路径' : '⇢ 自动导航'}</button>
        ${has ? `<button type="button" class="path-reset-btn" data-i="${i}" title="重新生成建议路线">↻</button>` : ''}
      </div>`
    }).join('')
    // 切了自定义路径却不知道怎么加途经点——地图顶部那句说明文字从来没提过路径这回事（写在
    // 加这个功能之前），点开自定义路径也没有任何提示，纯靠猜。这里补一句只在有机器人处于
    // 自定义路径时才出现的操作提示。
    const anyCustom = movingIdx.some(i => cue.paths[i])
    const hintHtml = anyCustom ? `<div class="path-hint">路径线上点一下加途经点；拖动◆调整位置；右键◆删除</div>` : ''
    wrap.innerHTML = `<div class="path-row path-row-play"><button type="button" class="path-play-btn" title="所有参与走位的机器人一起预览这一趟怎么走">▶ 预览走位过程</button></div>${hintHtml}${rows}`
    wrap.querySelectorAll('.path-mode-btn').forEach(btn => btn.addEventListener('click', () => togglePathMode(+btn.getAttribute('data-i'))))
    wrap.querySelectorAll('.path-reset-btn').forEach(btn => btn.addEventListener('click', () => resetSuggestedPath(+btn.getAttribute('data-i'))))
    const playBtn = wrap.querySelector('.path-play-btn')
    if (playBtn) playBtn.addEventListener('click', playPathPreview)
  }
  el.__openAddCueModal = openAddCueModal
  el.__confirmAddCueModal = confirmAddCueModal
  el.__cancelAddCueModal = cancelAddCueModal
  el.__renameActiveCueLabel = renameActiveCueLabel
  el.__commitActiveCueLabel = commitActiveCueLabel
  el.__deleteActiveCue = deleteActiveCue
  el.__playAllCuesPreview = playAllCuesPreview
  // 绑定的地图/表演区域后续变了（比如在 ProgramEdit 顶部重新选了一张地图），队形范围和已有站位跟着重新收拢一次。
  watch(performanceZone, () => {
    renderVenueShape()
    formation.positions = remapToZone(formation.positions)
    renderStageDots()
  })
  // 无地图模式：解绑地图后不需要进退场路径编排——若当前正停在这个 tab 上，自动切回指令轨道页，
  // 避免用户还留在一个已经不适用的页面上。
  watch(boundMap, () => {
    renderVenueShape()
    if (!boundMap.value) {
      const accessTabBtn = el.querySelector('[data-tabs="pb"] [data-tab-target="access"]')
      if (accessTabBtn && accessTabBtn.classList.contains('active')) switchToTab('track')
      // 解绑地图后，队形节点/走位这套仅地图模式功能一并清空，退回单一静态队形——
      // 保留着一堆"走位切换"数据但界面已经不让编辑了，是比直接清空更容易让人困惑的状态。
      if (formationCues.length) {
        formationCues = []
        activeCueIdx = -1
        renderTransitList(); renderStageDots()
      }
    }
    // 有地图 ⇄ 无地图，队形变换标记条的形态不一样（多个图钉 ⇄ 单个静态开场队形），跟着重画。
    nextTick(() => renderCueMarkerRow())
  })
  // 微调地图旋转角度后，"聚焦表演区"的适配框要跟着重新算一遍（旋转后的外接矩形变大了），
  // 不然转完之后内容比原来那个固定框大，多出来的部分被 viewport 切掉看不见。
  watch(() => boundMap.value?.rotation, () => {
    if (modalCam) modalCam.focusStage()
    fitPreviewMap()
  })
  // 总时长不再是固定秒数，而是取所有轨道里实际排得最长的那一条；全部为空时兜底 15s，避免除零。
  function totalTrackDur() {
    const max = Math.max(0, ...slots.map(slotDur))
    return max > 0 ? max : 15
  }
  // 每种舞蹈的时长是固定值，块的像素宽度直接按"秒数×固定比例尺"算，不再是"占总时长的百分比"——
  // 这样某个位号拖入/删除动作只会让它自己那条轨道变长变短，不会导致其它位号已有的块跟着变形。
  const PX_PER_SEC = 20
  const TRACK_LABEL_W = 116
  let playheadSec = 0
  let isPlaying = false
  let playbackTimer = null
  function laneWidthPx() {
    const wrap = el.querySelector('.timeline-wrap')
    const floor = wrap ? wrap.clientWidth - TRACK_LABEL_W : 0 // 参考后台时间轴左侧固定轨道名列宽度
    return Math.max(floor, totalTrackDur() * PX_PER_SEC)
  }

  function fmtPlay(sec) {
    sec = Math.max(0, Math.round(sec))
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')
  }

  function clampPlayhead(sec) {
    return Math.max(0, Math.min(totalTrackDur(), sec))
  }

  function stopPlayback() {
    isPlaying = false
    clearInterval(playbackTimer)
    const btn = $('programPlayBtn')
    if (btn) btn.textContent = '▶'
  }

  // ---- 队形动画：播放/拖动时间轴时，机器人按轨道上的走位块实时走位 ----
  // 某一时刻每台机器人站哪：从开场队形出发，依次看已加入轨道的走位块——块还没开始就留在上一站，块进行中就沿着
  // "上一站 → 途经点 → 本节点目标"这条折线按进度走，块结束后停在本节点目标；没有走位块的机器人原地不动。
  let livePositions = null
  function positionsAtTime(t) {
    const cur = (formationCues[0] ? formationCues[0].positions : formation.positions).map(p => p.slice())
    for (let k = 1; k < formationCues.length; k++) {
      const cue = formationCues[k]
      slots.forEach((sl, i) => {
        const b = findTransitBlock(i, cue.id)
        if (!b) return
        const st = Number(b.start) || 0, dur = blockDur(b)
        const target = cue.positions[i] || cur[i]
        if (t >= st + dur) { cur[i] = target.slice(); return }
        if (t <= st) return
        const pts = [cur[i], ...(cue.paths[i] || []), target]
        let total = 0; const seg = []
        for (let q = 1; q < pts.length; q++) { const d = Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]); seg.push(d); total += d }
        let want = (t - st) / dur * total, q = 0
        while (q < seg.length - 1 && want > seg[q]) { want -= seg[q]; q++ }
        const f = seg[q] ? want / seg[q] : 0
        cur[i] = [pts[q][0] + (pts[q + 1][0] - pts[q][0]) * f, pts[q][1] + (pts[q + 1][1] - pts[q][1]) * f, target[2]]
      })
    }
    return cur
  }
  function applyLiveFormation() {
    if (!cueEnabled() || showAddCueModal.value || pathPreviewRAF || !formationCues.length) { livePositions = null; return }
    if (!slots.some(sl => sl.blocks.some(b => b.isTransit))) { livePositions = null; return }
    livePositions = positionsAtTime(playheadSec)
    const pv = previewStageEl()
    if (!pv) return
    livePositions.forEach((pos, i) => {
      const dot = [...pv.querySelectorAll('.robot-dot:not(.ghost)')].find(d => +d.textContent.trim() === i + 1)
      if (dot) { dot.style.left = pos[0] + '%'; dot.style.top = pos[1] + '%' }
    })
  }
  function syncTransport() {
    applyLiveFormation()
    const total = totalTrackDur()
    playheadSec = clampPlayhead(playheadSec)
    const scrub = $('programScrub')
    if (scrub) scrub.value = total ? (playheadSec / total * 100) : 0
    const time = $('programTimeLbl')
    if (time) time.textContent = `${fmtPlay(playheadSec)}/${fmtPlay(total)}`
    const tc = $('programPlayheadTC')
    if (tc) tc.textContent = fmtPlay(playheadSec)
    positionProgramPlayhead()
  }

  function positionProgramPlayhead() {
    const wrap = $('programTimelineWrap')
    const overlay = $('programPlayheadOverlay')
    const ruler = $('timeRulerP')
    const rows = $('trackRows')
    if (!wrap || !overlay || !ruler || !rows) return
    overlay.style.left = (TRACK_LABEL_W + playheadSec * PX_PER_SEC) + 'px'
    overlay.style.top = ruler.offsetTop + 'px'
    const bottom = rows.offsetTop + rows.offsetHeight
    overlay.style.height = Math.max(0, bottom - ruler.offsetTop) + 'px'

    const tools = $('programTrackTools')
    const musicRow = $('programMusicRow')
    if (tools && musicRow) {
      tools.style.top = ruler.offsetTop + 'px'
      tools.style.height = Math.max(0, bottom - ruler.offsetTop) + 'px'
    }
  }

  function seekProgram(sec) {
    playheadSec = clampPlayhead(sec)
    syncTransport()
  }

  function bindProgramTransport() {
    $('programPlayBtn').addEventListener('click', () => {
      if (isPlaying) { stopPlayback(); return }
      if (playheadSec >= totalTrackDur() - 0.01) playheadSec = 0
      isPlaying = true
      $('programPlayBtn').textContent = '⏸'
      clearInterval(playbackTimer)
      const last = { t: performance.now() }
      playbackTimer = setInterval(() => {
        const now = performance.now()
        const dt = (now - last.t) / 1000
        last.t = now
        playheadSec = clampPlayhead(playheadSec + dt)
        if (playheadSec >= totalTrackDur() - 0.01) stopPlayback()
        syncTransport()
      }, 60)
    })
    $('programBackBtn').addEventListener('click', () => seekProgram(playheadSec - 5))
    $('programForwardBtn').addEventListener('click', () => seekProgram(playheadSec + 5))
    $('programGotoStartBtn').addEventListener('click', () => seekProgram(0))
    $('programClearBtn').addEventListener('click', () => {
      slots[activeSlot].blocks = []
      renderSlots(); renderPreviewGrid(); renderTrackRows()
      toast('已清空 ' + slots[activeSlot].n + ' 的指令轨道')
    })
    $('programScrub').addEventListener('input', e => {
      seekProgram((+e.target.value || 0) / 100 * totalTrackDur())
    })
    const handle = $('programPlayheadHandle')
    handle.addEventListener('pointerdown', (e) => {
      handle.setPointerCapture(e.pointerId)
      e.preventDefault()
    })
    handle.addEventListener('pointermove', (e) => {
      if (!handle.hasPointerCapture(e.pointerId)) return
      const wrap = $('programTimelineWrap')
      const rect = wrap.getBoundingClientRect()
      const x = e.clientX - rect.left + wrap.scrollLeft - TRACK_LABEL_W
      seekProgram(x / PX_PER_SEC)
    })
    handle.addEventListener('pointerup', (e) => {
      try { handle.releasePointerCapture(e.pointerId) } catch (_) {}
    })
  }
  cleanupFns.push(() => clearInterval(playbackTimer))

  // 写回一个机器人的站位：既更新舞台上正在用的 formation.positions，绑了队形节点时还要同步
  // 写回那个节点自己存的坐标，不然切到别的节点再切回来，刚拖的位置就丢了。拖拽只改坐标，不碰
  // 轨道——轨道上的走位块是"加入轨道"时几台机器人一起统一算的共同时长，拖单独一台的位置不该
  // 单独改它自己的块（那样几台车的走位块就对不齐了），改完位置想更新时长，重新点一次"加入轨道"
  // （这时按钮会变成"更新轨道"）让这一组重新对齐着算一遍。
  function writeRobotPosition(i, pos) {
    formation.positions[i] = pos
    if (cueEnabled() && activeCueIdx >= 0) {
      formationCues[activeCueIdx].positions[i] = pos.slice()
    }
  }
  // opts.only：只画这几个下标的机器人（不传=全部）；opts.append：不清空容器里已有的点
  // （给"灰色参考层 + 蓝色可编辑层"叠加渲染用）；opts.ghost：只读参考点，没有拖拽/转向交互。
  function buildDots(container, positions, opts) {
    opts = opts || {}
    if (!opts.append) container.querySelectorAll('.robot-dot').forEach(d => d.remove())
    const indices = opts.only || slots.map((_, i) => i)
    indices.forEach(i => {
      const s = slots[i]
      if (!s) return
      const dot = document.createElement('div')
      // 灰色参考层里再分两种：这个机器人本节点没勾选移动（原地继续跳舞）→ 蓝灰色虚线，一眼能
      //看出"这个位置本节点仍然有效"；勾了移动、已经在蓝色层冒出新点了 → 保持原来的灰色虚线，
      // 代表"只是个历史位置，机器人已经走开了"。
      const staying = opts.ghost && opts.stayIndices && opts.stayIndices.includes(i)
      dot.className = 'robot-dot' + (opts.ghost ? ' ghost' + (staying ? ' stay' : '') : '')
      const p = positions[i] || [50, 50, DEFAULT_FACING]
      const facing = p[2] == null ? DEFAULT_FACING : p[2]
      dot.style.left = p[0] + '%'; dot.style.top = p[1] + '%'
      dot.textContent = i + 1
      // 不用勾选列表了，直接在地图上点：左键点灰点（这个机器人本节点还没标"需要移动"）就地
      // 标记为需要移动，冒出蓝色新点原地待拖；右键点蓝点是撤销这个标记，退回灰点原地不动——
      // 左键统一管"选中/标记"，右键统一管"删除"，两个键各管各的，不会在同一个点上撞语义。
      if (opts.ghost && staying && opts.toggleOnClick) {
        dot.classList.add('clickable')
        dot.title = '点击标记为「需要移动」'
        dot.addEventListener('click', () => opts.toggleOnClick(i))
      } else if (opts.ghost) {
        dot.title = '上一个队形节点的位置（本节点已移动到新位置）'
      }
      // 面向指示：一个盖满整个圆点的透明包裹层负责旋转（转轴天然落在圆点圆心），里面钉一个
      // 朝外的小三角——这样旋转只影响三角形的指向，圆点本身的编号文字不会跟着转得歪七扭八。
      const arrowWrap = document.createElement('div')
      arrowWrap.className = 'dot-arrow-wrap'
      arrowWrap.style.transform = 'rotate(' + facing + 'deg)'
      const arrow = document.createElement('div')
      arrow.className = 'dot-arrow'
      arrow.title = '拖拽调整机器人面向'
      arrowWrap.appendChild(arrow)
      dot.appendChild(arrowWrap)
      container.appendChild(dot)
      if (opts.draggable && !opts.ghost) {
        makeDraggable(dot, container)
        if (opts.toggleOnClick) dot.title = '拖拽调整位置；右键撤销「需要移动」，退回原地'
        dot.addEventListener('pointerup', () => {
          const prev = formation.positions[i] || []
          writeRobotPosition(i, [parseFloat(dot.style.left), parseFloat(dot.style.top), prev[2] == null ? DEFAULT_FACING : prev[2]])
          // 这台机器人如果挂着自定义路径，拖完目标点之后路径的终点也要跟着挪，不然连线还画在
          // 拖之前的旧位置上，跟实际目标点对不上。
          if (cueEnabled() && activeCueIdx > 0) {
            const activeCue = formationCues[activeCueIdx]
            if (activeCue.paths[i]) updatePolylinePoints(container, activeCue, i, cuePrevPositions(activeCueIdx))
          }
        })
        // 左键已经用来"选中/标记"了（点灰点标记需要移动），删除动作改用右键，不跟左键的
        // 点击语义撞在一起——右键点蓝点＝撤销这个机器人本节点的"需要移动"标记，退回灰点原地不动。
        if (opts.toggleOnClick) {
          dot.addEventListener('contextmenu', (e) => {
            e.preventDefault()
            opts.toggleOnClick(i)
          })
        }
        let rotating = false
        arrow.addEventListener('pointerdown', (e) => {
          rotating = true
          arrow.setPointerCapture(e.pointerId)
          e.stopPropagation()
        })
        arrow.addEventListener('pointermove', (e) => {
          if (!rotating) return
          const r = dot.getBoundingClientRect()
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2
          let deg = Math.atan2(e.clientX - cx, -(e.clientY - cy)) * 180 / Math.PI
          if (deg < 0) deg += 360
          arrowWrap.style.transform = 'rotate(' + deg + 'deg)'
          const prev = formation.positions[i] || [parseFloat(dot.style.left), parseFloat(dot.style.top)]
          writeRobotPosition(i, [prev[0], prev[1], deg])
          e.stopPropagation()
        })
        arrow.addEventListener('pointerup', (e) => {
          rotating = false
          try { arrow.releasePointerCapture(e.pointerId) } catch (_) {}
          e.stopPropagation()
        })
      }
    })
    return container.querySelectorAll('.robot-dot')
  }

  // 队形俯视图预览（合成预览旁边那个只读小地图）：任何时候都跟着当前最终站位刷新，不依赖弹窗开没开。
  function previewStageEl() {
    return $('stagePreviewZoneZoom') || $('stagePreviewRotate') || $('stagePreview')
  }
  // 编辑用的机器人点画在弹窗里那份地图 DOM 上——弹窗关着的时候 $('modalStageZoneZoom') 是 null
  // （v-if 直接不存在这个元素），只剩队形俯视图这份只读预览，数据源都是同一份 formationCues/formation。
  function renderStageDots() {
    livePositions = null
    const pv = previewStageEl()
    if (pv) buildDots(pv, formation.positions)
    const targets = [$('modalStageZoneZoom')].filter(Boolean)
    targets.forEach(target => {
      // 自定义路径的连线/途经点手柄每次都先清掉，是否重画取决于下面具体分支——开场队形/预览
      // 合并态都不该留着上一次编辑态的路径痕迹。
      target.querySelectorAll('.cue-path-svg, .path-waypoint').forEach(el => el.remove())
      // 开场队形 / 还没启用队形节点：维持原来的单层可拖拽编辑，不引入两图层这套。
      if (!cueEnabled() || activeCueIdx <= 0) {
        buildDots(target, formation.positions, { draggable: true })
        return
      }
      const cue = formationCues[activeCueIdx]
      if (cuePreviewMode) {
        // 合并预览：两层合成一层，每个机器人只显示它这一站最终站在哪（走位到位或者原地不动），
        // 不再区分灰/蓝，也不能拖——预览的是结果，不是编辑态。
        buildDots(target, formation.positions, { draggable: false })
        return
      }
      // 编辑态两图层：灰色是上一节点的位置（全部机器人，只读）；蓝色只画"需要移动"勾选了的
      // 机器人，位置取它自己在本节点存的坐标，可拖拽——先画灰层，蓝层用 append 叠加在上面，
      // 同一个机器人如果两层都有，蓝色的会盖在灰色上层，视觉上以蓝色（当前状态）为准。
      const prev = cuePrevPositions(activeCueIdx)
      const stayIdx = slots.map((_, i) => i).filter(i => !cue.transit[i])
      buildDots(target, prev, { ghost: true, stayIndices: stayIdx, toggleOnClick: toggleRobotTransit })
      const movingIdx = slots.map((_, i) => i).filter(i => cue.transit[i])
      if (movingIdx.length) buildDots(target, cue.positions, { draggable: true, only: movingIdx, append: true, toggleOnClick: toggleRobotTransit })
      buildPaths(target, cue, movingIdx, prev)
    })
  }
  // 画"自定义路径"模式下的连线+途经点手柄——只画勾了 cue.paths[i] 这个键的机器人（自动导航的
  // 不画，符合"自动导航就不用管、不显示路径"的要求）。svg 插到 container 最底下，别挡住上面的点。
  function buildPaths(container, cue, movingIdx, prev) {
    const withPath = movingIdx.filter(i => cue.paths[i])
    if (!withPath.length) return
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('class', 'cue-path-svg')
    svg.setAttribute('viewBox', '0 0 100 100')
    svg.setAttribute('preserveAspectRatio', 'none')
    // append 到最后——container 里这时候已经有 MapZonesOverlay 的地图图片/分区 svg（Vue 渲染的
    // 静态子节点，排在最前面）和刚画好的机器人点，插到最前面会被地图图片挡住看不见；追加到
    // 末尾才能盖在地图上层，虚线本身细、pointer-events 也只开在线段上，不会挡住点的点击。
    container.appendChild(svg)
    withPath.forEach(i => {
      const a = prev[i] || [50, 50]
      const b = cue.positions[i] || [50, 50]
      const pts = [a, ...cue.paths[i], b]
      const pointsStr = pts.map(p => p[0] + ',' + p[1]).join(' ')
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline')
      poly.setAttribute('data-robot', i)
      poly.setAttribute('points', pointsStr)
      poly.setAttribute('fill', 'none')
      poly.setAttribute('stroke', PATH_LINE_COLOR)
      poly.setAttribute('stroke-width', '0.7')
      poly.style.pointerEvents = 'none'
      svg.appendChild(poly)
      // 可见的线画得细，但太细的话鼠标很难精准点中——叠一条透明、粗得多的"命中线"在上面专门接
      // 点击，跟真实做法一样（细线视觉、粗判定区域），不然"点连线加途经点"这个功能形同虚设。
      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'polyline')
      hit.setAttribute('data-robot', i)
      hit.setAttribute('data-hit', '1')
      hit.setAttribute('points', pointsStr)
      hit.setAttribute('fill', 'none')
      hit.setAttribute('stroke', 'transparent')
      hit.setAttribute('stroke-width', '6')
      hit.style.pointerEvents = 'stroke'
      hit.style.cursor = 'copy'
      hit.addEventListener('click', (e) => insertWaypointFromClick(e, container, cue, i, prev))
      svg.appendChild(hit)
      cue.paths[i].forEach((wp, wi) => {
        const handle = document.createElement('div')
        handle.className = 'path-waypoint'
        handle.style.left = wp[0] + '%'
        handle.style.top = wp[1] + '%'
        handle.style.borderColor = robotColor(i)
        handle.title = '拖拽调整途经点；右键删除这个途经点'
        container.appendChild(handle)
        bindWaypointDrag(handle, container, cue, i, wi, prev)
        handle.addEventListener('contextmenu', (e) => {
          e.preventDefault()
          cue.paths[i].splice(wi, 1)
          renderStageDots()
        })
      })
    })
  }
  function updatePolylinePoints(container, cue, i, prev) {
    const polys = container.querySelectorAll('.cue-path-svg polyline[data-robot="' + i + '"]')
    if (!polys.length) return
    const a = prev[i] || [50, 50]
    const b = cue.positions[i] || [50, 50]
    const pts = [a, ...cue.paths[i], b]
    const pointsStr = pts.map(p => p[0] + ',' + p[1]).join(' ')
    polys.forEach(poly => poly.setAttribute('points', pointsStr))
  }
  // 点连线插入途经点：算一下点在哪一段上离得最近，就近插进那一段中间——跟着视觉直觉走，
  // 点在起点附近就插在最前面，点在快到终点的地方就插在最后面。
  function insertWaypointFromClick(e, container, cue, i, prev) {
    e.stopPropagation()
    const rect = container.getBoundingClientRect()
    const px = (e.clientX - rect.left) / rect.width * 100
    const py = (e.clientY - rect.top) / rect.height * 100
    const a = prev[i] || [50, 50]
    const b = cue.positions[i] || [50, 50]
    const pts = [a, ...cue.paths[i], b]
    let bestSeg = 0, bestDist = Infinity
    for (let k = 0; k < pts.length - 1; k++) {
      const cp = closestPointOnSegment([px, py], pts[k], pts[k + 1])
      const d = Math.hypot(cp[0] - px, cp[1] - py)
      if (d < bestDist) { bestDist = d; bestSeg = k }
    }
    cue.paths[i].splice(bestSeg, 0, [px, py])
    renderStageDots()
    renderPathPanel()
  }
  function bindWaypointDrag(handle, container, cue, i, wi, prev) {
    let dragging = false
    handle.addEventListener('pointerdown', (e) => {
      dragging = true
      handle.setPointerCapture(e.pointerId)
      e.stopPropagation()
    })
    handle.addEventListener('pointermove', (e) => {
      if (!dragging) return
      const rect = container.getBoundingClientRect()
      const px = Math.max(0, Math.min(100, (e.clientX - rect.left) / rect.width * 100))
      const py = Math.max(0, Math.min(100, (e.clientY - rect.top) / rect.height * 100))
      handle.style.left = px + '%'; handle.style.top = py + '%'
      cue.paths[i][wi] = [px, py]
      updatePolylinePoints(container, cue, i, prev)
      e.stopPropagation()
    })
    handle.addEventListener('pointerup', (e) => {
      if (!dragging) return
      dragging = false
      try { handle.releasePointerCapture(e.pointerId) } catch (_) {}
      renderStageDots()
      e.stopPropagation()
    })
  }

  // ---- 场地全景地图：舞台只是整个场地里的一块区域，外面还有看台、检票区，用不同颜色区分；
  // #stage（跳舞范围）用百分比固定"钉"在这张大地图里的一小块，缩放/平移只是给外层 #stageWorld
  // 加一个 matrix 变换，#stage 内部坐标系完全不变——所以已有的机器人圆点拖拽逻辑（makeDraggable
  // 用 getBoundingClientRect 实时量的是变换后的屏幕尺寸）不用改一行也能在任意缩放级别下正常拖。
  // 默认视角只框住舞台这一块，用户可以滚轮缩放 / 拖拽平移，或点右下角"查看全景"看完整地图。
  const WORLD_W = 1200, WORLD_H = 750
  const STAGE_RECT_PCT = { x0: 28, y0: 6, x1: 72, y1: 40 }
  function pctToPx(r) { return { x0: r.x0 / 100 * WORLD_W, y0: r.y0 / 100 * WORLD_H, x1: r.x1 / 100 * WORLD_W, y1: r.y1 / 100 * WORLD_H } }
  const STAGE_RECT_PX = pctToPx(STAGE_RECT_PCT)
  const WORLD_RECT_PX = { x0: 0, y0: 0, x1: WORLD_W, y1: WORLD_H }
  // 地图旋转之后，舞台区域实际占的外接矩形比不转时大——"聚焦表演区"要按转完之后的外接框来适配，
  // 不然旋转的内容会比这个固定框大，超出的部分被 viewport 的 overflow:hidden 切掉。
  function currentStageRectPx() {
    const rot = boundMap.value?.rotation || 0
    if (!rot) return STAGE_RECT_PX
    const rad = rot * Math.PI / 180
    const w = STAGE_RECT_PX.x1 - STAGE_RECT_PX.x0, h = STAGE_RECT_PX.y1 - STAGE_RECT_PX.y0
    const cx = (STAGE_RECT_PX.x0 + STAGE_RECT_PX.x1) / 2, cy = (STAGE_RECT_PX.y0 + STAGE_RECT_PX.y1) / 2
    const halfW = (w / 2) * Math.abs(Math.cos(rad)) + (h / 2) * Math.abs(Math.sin(rad))
    const halfH = (w / 2) * Math.abs(Math.sin(rad)) + (h / 2) * Math.abs(Math.cos(rad))
    return { x0: cx - halfW, x1: cx + halfW, y0: cy - halfH, y1: cy + halfH }
  }
  function computeFit(vp, rectPx, pad) {
    const vw = vp.clientWidth || 1, vh = vp.clientHeight || 1
    const rw = rectPx.x1 - rectPx.x0, rh = rectPx.y1 - rectPx.y0
    const s = Math.min(vw / rw, vh / rh) * (pad || 1)
    const cx = (rectPx.x0 + rectPx.x1) / 2, cy = (rectPx.y0 + rectPx.y1) / 2
    return { s, tx: vw / 2 - s * cx, ty: vh / 2 - s * cy }
  }
  function setWorldCam(worldEl, cam) {
    worldEl.style.transform = 'matrix(' + cam.s + ',0,0,' + cam.s + ',' + cam.tx + ',' + cam.ty + ')'
  }
  // 「队形俯视图」预览用的迷你地图是只读的，固定按舞台适配即可，不需要相机状态/交互——但它平时
  // 被藏在别的预览标签背后（display:none），这时量出来的宽高是 0，所以每次它实际显示出来
  // （layoutPreviews 切换的时候）都要重新适配一次，隐藏状态下用 offsetParent 判断直接跳过。
  function fitPreviewMap() {
    const vp = $('stagePreviewViewport')
    if (!vp || !vp.offsetParent) return
    setWorldCam($('stagePreviewWorld'), computeFit(vp, currentStageRectPx(), 0.92))
  }

  // 缩放/平移这套相机逻辑跟具体是哪张地图无关，抽成工厂函数——舞台编排①和进退场编排③各自
  // 一份相机状态（互不影响彼此的缩放/平移），但代码只写一份。
  function createMapCamera(viewportEl, worldEl) {
    let scale = 1, tx = 0, ty = 0
    let userAdjusted = false
    function apply(cam) { scale = cam.s; tx = cam.tx; ty = cam.ty; setWorldCam(worldEl, cam) }
    function focusStage() { userAdjusted = false; apply(computeFit(viewportEl, currentStageRectPx(), 0.92)) }
    // "查看全景"本来是给无地图占位状态用的——舞台之外还有看台/检票区两块真实存在于 1200×750
    // 世界画布里的内容，缩小才能看到。绑了地图之后，整张场地图（表演/观看/保障/入口检票……）
    // 已经全部画在同一张图里、塞进舞台这一个框，世界画布里再没有别的内容——这时候还照旧缩到
    // 整个世界画布大小，只会让地图在框里显得更小、周围一圈全是空白世界背景，没有任何实际意义。
    // 绑了地图就跟"聚焦表演区"用同一个目标框（只是留白稍微松一点），没绑地图才退回原来的行为。
    function focusAll() { userAdjusted = true; apply(computeFit(viewportEl, boundMap.value ? currentStageRectPx() : WORLD_RECT_PX, 0.96)) }
    function zoomAtPoint(factor, px, py) {
      let s = scale * factor
      const minS = computeFit(viewportEl, WORLD_RECT_PX, 0.9).s
      const maxS = computeFit(viewportEl, STAGE_RECT_PX, 0.92).s * 4
      s = Math.max(minS, Math.min(maxS, s))
      const worldX = (px - tx) / scale, worldY = (py - ty) / scale
      userAdjusted = true
      apply({ s, tx: px - worldX * s, ty: py - worldY * s })
    }
    viewportEl.addEventListener('wheel', (e) => {
      e.preventDefault()
      const r = viewportEl.getBoundingClientRect()
      zoomAtPoint(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top)
    }, { passive: false })
    let panDrag = null
    viewportEl.addEventListener('pointerdown', (e) => {
      // 自定义路径的连线（命中判定那条粗透明线）和途经点手柄也要排除在外——不排除的话，这里会
      // 抢在它们自己的 pointerdown 处理之前先对 viewportEl 调用 setPointerCapture，把这个
      // pointerId 后续的 move/up 全部劫持到 viewportEl（表现为"拖地图"），点线加点、拖途经点
      // 因此在真实鼠标操作下完全没反应——只有直接拿 JS 派发 click 事件测试才会误以为它工作正常
      // （因为绕过了 pointerdown/capture 这整套机制）。
      if (e.target.closest('.robot-dot') || e.target.closest('.map-zoom-btn') || e.target.closest('.access-exit-marker') || e.target.closest('.cue-path-svg') || e.target.closest('.path-waypoint')) return
      panDrag = { x: e.clientX, y: e.clientY, tx, ty }
      viewportEl.classList.add('panning')
      viewportEl.setPointerCapture(e.pointerId)
    })
    viewportEl.addEventListener('pointermove', (e) => {
      if (!panDrag) return
      userAdjusted = true
      apply({ s: scale, tx: panDrag.tx + (e.clientX - panDrag.x), ty: panDrag.ty + (e.clientY - panDrag.y) })
    })
    viewportEl.addEventListener('pointerup', (e) => {
      panDrag = null
      viewportEl.classList.remove('panning')
      try { viewportEl.releasePointerCapture(e.pointerId) } catch (_) {}
    })
    function bindButtons(inBtn, outBtn, stageBtn, allBtn) {
      if (inBtn) inBtn.addEventListener('click', () => zoomAtPoint(1.25, viewportEl.clientWidth / 2, viewportEl.clientHeight / 2))
      if (outBtn) outBtn.addEventListener('click', () => zoomAtPoint(0.8, viewportEl.clientWidth / 2, viewportEl.clientHeight / 2))
      if (stageBtn) stageBtn.addEventListener('click', focusStage)
      if (allBtn) allBtn.addEventListener('click', focusAll)
    }
    function onResize() { if (!userAdjusted) focusStage() }
    window.addEventListener('resize', onResize)
    cleanupFns.push(() => window.removeEventListener('resize', onResize))
    // 退场点要支持在地图上自由拖拽打点（不像候场点是自动算出来的），拖拽时需要把屏幕坐标换算
    // 成世界坐标——跟相机当前的 scale/tx/ty 强相关，所以只能从这个相机实例里读，不能写死。
    function screenToWorld(clientX, clientY) {
      const r = viewportEl.getBoundingClientRect()
      return { x: (clientX - r.left - tx) / scale, y: (clientY - r.top - ty) / scale }
    }
    return { focusStage, focusAll, bindButtons, screenToWorld }
  }
  window.addEventListener('resize', fitPreviewMap)
  cleanupFns.push(() => window.removeEventListener('resize', fitPreviewMap))

  // ---- 进退场路径编排：入场只关心"要走到哪个固定点位"，不需要关心机器人当前在场外的什么
  // 位置——它是自主导航，从场外任意位置直接走到①里定好的固定站位就行，所以入场不画起点、
  // 不连线，只标出目的地。退场则相反：终点去哪儿（候场区某处还是充电桩、具体在场地里哪个
  // 位置）没法自动推算，每个场地都不一样，必须由人在地图上手动打点决定，默认先给一个贴着
  // 舞台边缘的建议位置，用户可以随意拖走，拖过的位置会一直保留。
  const SVG_NS = 'http://www.w3.org/2000/svg'
  let accessMode = 'enter'
  function stageLocalToWorldPx(p) {
    return {
      x: STAGE_RECT_PX.x0 + (p[0] / 100) * (STAGE_RECT_PX.x1 - STAGE_RECT_PX.x0),
      y: STAGE_RECT_PX.y0 + (p[1] / 100) * (STAGE_RECT_PX.y1 - STAGE_RECT_PX.y0),
    }
  }
  // 退场点用字母（A/B/C…）标号，跟舞台点位/机器人位号的数字（1/2/3…）区分开，避免两套点位
  // 都是数字时混着看不清"这个1是舞台的1还是退场点的1"。
  function exitLetter(i) { return String.fromCharCode(65 + i) }
  function defaultExitPointFor(i) {
    const fp = stageLocalToWorldPx(formation.positions[i] || [50, 50])
    return { x: fp.x, y: STAGE_RECT_PX.y1 + 50 }
  }
  const accessCam = createMapCamera($('accessViewport'), $('accessWorld'))
  function renderAccessMap() {
    buildDots($('accessStage'), formation.positions, {})
    const svg = $('accessPathSvg')
    while (svg.firstChild) svg.removeChild(svg.firstChild)

    const instrList = []
    if (accessMode === 'enter') {
      // 入场没有线可画（没有起点这个概念），只需要报每个位号的固定目的地。
      slots.forEach((s, i) => {
        const modelLabel = ROBOT_MODELS[s.model] ? ROBOT_MODELS[s.model].label : (s.model || '')
        instrList.push({ n: s.n, model: modelLabel, slotIdx: i, navLabel: '目标：舞台 ' + s.n + ' 点位' })
      })
    } else {
      const defs = document.createElementNS(SVG_NS, 'defs')
      const marker = document.createElementNS(SVG_NS, 'marker')
      marker.setAttribute('id', 'accessArrow')
      marker.setAttribute('viewBox', '0 0 10 10')
      marker.setAttribute('refX', '8'); marker.setAttribute('refY', '5')
      marker.setAttribute('markerWidth', '7'); marker.setAttribute('markerHeight', '7')
      marker.setAttribute('orient', 'auto-start-reverse')
      const arrowPath = document.createElementNS(SVG_NS, 'path')
      arrowPath.setAttribute('d', 'M0,0 L10,5 L0,10 z')
      arrowPath.setAttribute('fill', 'var(--warn)')
      arrowPath.setAttribute('fill-opacity', '.55')
      marker.appendChild(arrowPath)
      defs.appendChild(marker)
      svg.appendChild(defs)

      slots.forEach((s, i) => {
        const fp = stageLocalToWorldPx(formation.positions[i] || [50, 50])
        // 退场点是用户拖出来的，只在第一次没有值时给个建议位置，之后每次重绘都要保留用户已经
        // 拖过的位置，不能被"重新生成"或切模式悄悄冲掉。
        if (!s.exitPoint) s.exitPoint = defaultExitPointFor(i)
        const line = document.createElementNS(SVG_NS, 'line')
        line.setAttribute('x1', fp.x); line.setAttribute('y1', fp.y)
        line.setAttribute('x2', s.exitPoint.x); line.setAttribute('y2', s.exitPoint.y)
        line.setAttribute('class', 'access-path-line exit')
        line.setAttribute('marker-end', 'url(#accessArrow)')
        line.setAttribute('data-slot', i)
        svg.appendChild(line)

        const edot = document.createElementNS(SVG_NS, 'circle')
        edot.setAttribute('cx', s.exitPoint.x); edot.setAttribute('cy', s.exitPoint.y); edot.setAttribute('r', 11)
        edot.setAttribute('class', 'access-exit-marker')
        edot.setAttribute('data-slot', i)
        svg.appendChild(edot)
        const label = document.createElementNS(SVG_NS, 'text')
        label.setAttribute('x', s.exitPoint.x); label.setAttribute('y', s.exitPoint.y + 4)
        label.setAttribute('class', 'access-exit-label')
        label.setAttribute('data-slot', i)
        label.textContent = exitLetter(i)
        svg.appendChild(label)
        bindExitDrag(edot, i)

        const modelLabel = ROBOT_MODELS[s.model] ? ROBOT_MODELS[s.model].label : (s.model || '')
        instrList.push({ n: s.n, model: modelLabel, slotIdx: i, navLabel: '目标：退场点 ' + exitLetter(i) })
      })
    }
    $('savePointsBtn').style.display = accessMode === 'exit' ? '' : 'none'
    $('accessHintNote').textContent = accessMode === 'enter'
      ? '入场目标点位固定，不支持编辑；每个位号可以在导航模块后面自由拼接其他模块。'
      : '退场点可以拖拽地图上对应字母的圆点调整位置；每个位号可以在导航模块后面自由拼接其他模块。'
    renderChainList(instrList)
  }
  // ---- 每个机器人自动生成一个"导航模块"（只读，内容跟着入场/退场模式和地图上的点位走），
  // 后面可以自由加"动作模块/操控指令/等待/语音播报"拼成一条任务链——导航模块本身不能删/不能
  // 加第二个，用户加的模块存在 slots[i].chainEnter / chainExit 里（入场退场分开存，互不影响），
  // 切模式或重新生成都不会动到用户已经加好的模块。
  const MODULE_TYPES = {
    action: { label: '动作模块' },
    command: { label: '操控指令' },
    wait: { label: '等待' },
    voice: { label: '语音播报' },
  }
  // "动作模块"是从动作库里挑一段编排好的复杂动作序列；"操控指令"是更简单的系统级单点指令
  // （下蹲/站立这类姿态切换，充电这类设备状态切换），两者数据来源不同，分成两个模块类型。
  const COMMAND_OPTIONS = ['下蹲', '站立', '充电', '待机', '关机']
  function getChain(s) {
    const key = accessMode === 'enter' ? 'chainEnter' : 'chainExit'
    if (!s[key]) s[key] = []
    return s[key]
  }
  function defaultModuleValue(type) {
    if (type === 'action') return robotActions[0] ? robotActions[0].id : ''
    if (type === 'command') return COMMAND_OPTIONS[0]
    if (type === 'wait') return '3'
    return ''
  }
  function moduleBlockHtml(slotIdx, idx, block) {
    const meta = MODULE_TYPES[block.type]
    let inputHtml = ''
    if (block.type === 'action') {
      inputHtml = `<select class="chain-block-input" data-slot="${slotIdx}" data-idx="${idx}">` +
        robotActions.map(a => `<option value="${a.id}" ${a.id === block.value ? 'selected' : ''}>${a.name}</option>`).join('') +
        `</select>`
    } else if (block.type === 'command') {
      inputHtml = `<select class="chain-block-input" data-slot="${slotIdx}" data-idx="${idx}">` +
        COMMAND_OPTIONS.map(c => `<option value="${c}" ${c === block.value ? 'selected' : ''}>${c}</option>`).join('') +
        `</select>`
    } else if (block.type === 'wait') {
      inputHtml = `<div class="chain-block-wait"><input type="number" min="1" class="chain-block-input" data-slot="${slotIdx}" data-idx="${idx}" value="${block.value || 3}">秒</div>`
    } else {
      inputHtml = `<input type="text" class="chain-block-input" data-slot="${slotIdx}" data-idx="${idx}" value="${(block.value || '').replace(/"/g, '&quot;')}" placeholder="播报文本…">`
    }
    return `<div class="chain-block ${block.type}">
      <div class="chain-block-head">${meta.label}<span class="chain-block-del" data-slot="${slotIdx}" data-idx="${idx}" title="删除该模块">×</span></div>
      ${inputHtml}
    </div>`
  }
  function addModuleSelectHtml(slotIdx, afterIdx) {
    return `<span class="chain-connector">
      <span class="chain-connector-line"></span>
      <select class="chain-add-select" data-slot="${slotIdx}" data-after="${afterIdx}" title="添加模块">
        <option value="">＋</option>
        ${Object.keys(MODULE_TYPES).map(t => `<option value="${t}">${MODULE_TYPES[t].label}</option>`).join('')}
      </select>
    </span>`
  }
  function renderChainList(rows) {
    $('accessInstrList').innerHTML = rows.map(row => {
      const s = slots[row.slotIdx]
      const chain = getChain(s)
      const collapsed = !!s.chainCollapsed
      const navBlock = `<div class="chain-block nav">
        <div class="chain-block-head">导航模块</div>
        <div class="chain-block-static" title="${row.navLabel}">${row.navLabel}</div>
      </div>`
      const parts = [navBlock, addModuleSelectHtml(row.slotIdx, 0)]
      chain.forEach((block, idx) => {
        parts.push(moduleBlockHtml(row.slotIdx, idx, block))
        parts.push(addModuleSelectHtml(row.slotIdx, idx + 1))
      })
      const summary = chain.length ? `<span class="chain-collapsed-summary">共 ${chain.length + 1} 个模块（导航模块 + ${chain.length} 个自定义）</span>` : ''
      return `<div class="chain-row ${collapsed ? 'collapsed' : ''}">
        <div class="chain-row-head">
          <span class="access-instr-n">${row.n}</span><span class="access-instr-model">${row.model}</span>
          ${collapsed ? summary : ''}
          <button type="button" class="chain-toggle-btn" data-slot="${row.slotIdx}" title="${collapsed ? '展开' : '收起'}">${collapsed ? '展开 ▸' : '收起 ▾'}</button>
        </div>
        <div class="chain-track" style="${collapsed ? 'display:none;' : ''}">${parts.join('')}</div>
      </div>`
    }).join('')
    $$('.chain-toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const slotIdx = +btn.getAttribute('data-slot')
        slots[slotIdx].chainCollapsed = !slots[slotIdx].chainCollapsed
        renderAccessMap()
      })
    })
    $$('.chain-add-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const slotIdx = +sel.getAttribute('data-slot')
        const afterIdx = +sel.getAttribute('data-after')
        const type = sel.value
        if (!type) return
        getChain(slots[slotIdx]).splice(afterIdx, 0, { type, value: defaultModuleValue(type) })
        renderAccessMap()
      })
    })
    $$('.chain-block-del').forEach(btn => {
      btn.addEventListener('click', () => {
        const slotIdx = +btn.getAttribute('data-slot')
        const idx = +btn.getAttribute('data-idx')
        getChain(slots[slotIdx]).splice(idx, 1)
        renderAccessMap()
      })
    })
    $$('.chain-block-input').forEach(input => {
      input.addEventListener('change', () => {
        const slotIdx = +input.getAttribute('data-slot')
        const idx = +input.getAttribute('data-idx')
        getChain(slots[slotIdx])[idx].value = input.value
      })
    })
  }
  // 退场点的拖拽：屏幕坐标先经相机换算成世界坐标，再直接改这个位号的 exitPoint；拖动过程中
  // 只更新这一个点/这一条线的坐标（不整张重绘，避免每帧重建一整套 SVG 造成拖拽卡顿/丢焦点），
  // 松手后才 renderAccessMap() 一次，把指令文案等其余内容同步刷新。
  function bindExitDrag(circleEl, i) {
    let dragging = false
    circleEl.addEventListener('pointerdown', (e) => {
      dragging = true
      circleEl.setPointerCapture(e.pointerId)
      e.stopPropagation()
    })
    circleEl.addEventListener('pointermove', (e) => {
      if (!dragging) return
      const wp = accessCam.screenToWorld(e.clientX, e.clientY)
      slots[i].exitPoint = { x: wp.x, y: wp.y }
      circleEl.setAttribute('cx', wp.x); circleEl.setAttribute('cy', wp.y)
      const svg = $('accessPathSvg')
      const label = svg.querySelector('.access-exit-label[data-slot="' + i + '"]')
      if (label) { label.setAttribute('x', wp.x); label.setAttribute('y', wp.y + 4) }
      const line = svg.querySelector('.access-path-line[data-slot="' + i + '"]')
      if (line) { line.setAttribute('x2', wp.x); line.setAttribute('y2', wp.y) }
      e.stopPropagation()
    })
    circleEl.addEventListener('pointerup', (e) => {
      if (!dragging) return
      dragging = false
      try { circleEl.releasePointerCapture(e.pointerId) } catch (_) {}
      e.stopPropagation()
      renderAccessMap()
    })
  }
  accessCam.bindButtons($('accessZoomInBtn'), $('accessZoomOutBtn'), $('accessZoomStageBtn'), $('accessZoomAllBtn'))
  $$('.access-mode-toggle .tab-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      accessMode = btn.getAttribute('data-access-mode')
      $$('.access-mode-toggle .tab-pill').forEach(b => b.classList.toggle('active', b === btn))
      renderAccessMap()
    })
  })
  $('genAccessBtn').addEventListener('click', () => { renderAccessMap(); toast('已按当前队形站位重新生成导航路径') })
  $('saveAccessBtn').addEventListener('click', () => { toast('进退场导航路径已保存') })
  // 点位是在地图上拖出来的，保存之后要让下面每个位号的"导航模块"卡片立刻跟着刷新一遍
  // （虽然卡片上只显示字母不显示坐标，但要保证保存动作确实驱动了一次真实的数据同步，而不是
  // 只弹个提示、UI 其实没跟着动）。
  $('savePointsBtn').addEventListener('click', () => { renderAccessMap(); toast('退场点位置已保存') })

  function applyTemplate() {
    const val = $('templateSel').value
    if (val.startsWith('custom:')) {
      const tpl = myFormationTemplates.find(t => t.id === val.slice(7))
      if (!tpl) { toast('模板不存在或已被删除'); return }
      formation.name = tpl.name
      formation.positions = remapToZone(tpl.positions.map(p => p.slice()))
      ensureFormationPositions()
      renderStageDots()
      toast('已应用队形：' + tpl.name)
      return
    }
    const name = val
    const preset = templatePositions[name]
    formation.name = name
    if (preset) formation.positions = remapToZone(preset.map(p => p.slice()))
    ensureFormationPositions()
    renderStageDots()
    toast('已应用队形：' + name)
  }
  el.__applyTemplate = applyTemplate

  // "我的模板"分组动态插到内置模板下拉里（插在"自由站位"这个兜底选项前面），跟内置模板共用
  // 同一个 <select>、同一套 applyTemplate 应用逻辑——用 "custom:" 前缀的 value 跟内置模板的
  // 名称值区分开，不会互相冲突。
  function renderMyTemplateOptions() {
    const sel = $('templateSel')
    if (!sel) return
    const prevValue = sel.value
    const old = sel.querySelector('optgroup[data-my-templates]')
    if (old) old.remove()
    if (myFormationTemplates.length) {
      const grp = document.createElement('optgroup')
      grp.label = '我的模板'
      grp.setAttribute('data-my-templates', '1')
      myFormationTemplates.forEach(t => {
        const opt = document.createElement('option')
        opt.value = 'custom:' + t.id
        opt.textContent = t.name
        grp.appendChild(opt)
      })
      const freeOpt = Array.from(sel.options).find(o => o.value === '自由站位（不绑定模板）')
      if (freeOpt) sel.insertBefore(grp, freeOpt)
      else sel.appendChild(grp)
    }
    if (Array.from(sel.options).some(o => o.value === prevValue)) sel.value = prevValue
  }
  renderMyTemplateOptions()
  watch(() => myFormationTemplates.length, renderMyTemplateOptions)

  // "保存当前队形"：站位坐标本来就是拖拽松手即生效（不需要额外保存操作，见上面注释），这个按钮
  // 只是给操作人员一个明确的"我这一步完成了"确认反馈，跟"保存点位"/"保存导航路径"是同一套心智。
  function saveCurrentFormation() {
    toast('当前队形已保存')
  }
  el.__saveCurrentFormation = saveCurrentFormation

  // "保存队形为模板"：把当前站位换算回通用的 0-100% 坐标系（见 unmapFromZone）存成"我的模板"，
  // 存的是坐标不是引用，之后改当前队形不会影响已保存的模板，反之亦然。
  function openSaveTemplateModal() {
    saveTemplateName.value = (formation.name && formation.name !== '自由站位（不绑定模板）')
      ? formation.name + ' 副本'
      : '我的模板' + (myFormationTemplates.length + 1)
    showSaveTemplateModal.value = true
  }
  el.__openSaveTemplateModal = openSaveTemplateModal
  function confirmSaveTemplate() {
    const name = saveTemplateName.value.trim()
    if (!name) { toast('请输入模板名称'); return }
    const tpl = saveFormationTemplate(name, unmapFromZone(formation.positions))
    showSaveTemplateModal.value = false
    renderMyTemplateOptions()
    requestAnimationFrame(() => { const sel = $('templateSel'); if (sel) sel.value = 'custom:' + tpl.id })
    toast('已保存为我的模板：' + name)
  }
  el.__confirmSaveTemplate = confirmSaveTemplate

  // ---- 队形+动作合成预览：把每个机器人的骨架按它在舞台上的当前站位画在同一张地面上 ----
  const formationColors = ['#2dd6c4', '#f5a623', '#9a7bff', '#ff6b9d', '#5ec8ff', '#ffcf5c', '#6bd97a', '#ff8a5b']
  function getFormationRobots() {
    return (livePositions || formation.positions).map((p, i) => ({
      x: p[0], y: p[1],
      color: formationColors[i % formationColors.length],
      label: slots[i] ? slots[i].n : '',
    }))
  }
  const stopFormationSkel = startFormationSkeletonPreview($('formationSkelCanvas'), getFormationRobots)
  cleanupFns.push(() => stopFormationSkel())

  // ---- 指令轨道铺设：一条轨道可以连续拖入多段舞蹈，按真实时长依次排开；总时长取所有轨道里最长的那条 ----
  const rowColors = ['', 'alt', '', 'alt', '']
  // 优先按 danceId 找（新建/拖入时都会带上），找不到再退回按名字找——兼容下面 slots 初始 mock 数据
  // 只写了 name 没写 danceId 的情况。轨道块点进去编辑（见 bindTrackBlocks 里的 click）也是靠这个
  // 找到具体是舞蹈库里的哪一条记录。
  function danceOfBlock(b) {
    if (!b) return null
    return (b.danceId && dances.find(x => x.id === b.danceId)) || dances.find(x => x.name === b.name)
  }
  // 舞蹈块时长不可在轨道上拉伸，跟随舞蹈库里的实时时长。执行方案不在 Web 选，由 App 节目表演时选择。
  function danceDur(b) {
    const d = danceOfBlock(b)
    return d ? d.duration : 10
  }
  function blockDur(b) {
    if (b.isTransit) return Math.max(1, Number(b.dur) || 1)
    return Math.max(1, danceDur(b))
  }
  function normalizeBlocks(s) {
    let acc = 0
    s.blocks.forEach(b => {
      if (b.start == null) b.start = acc
      acc = Math.max(acc, b.start + blockDur(b))
    })
  }
  function slotDur(s) {
    normalizeBlocks(s)
    return s.blocks.reduce((max, b) => Math.max(max, b.start + blockDur(b)), 0)
  }
  function positionTrackBlock(elm, b) {
    elm.style.left = (Math.max(0, Number(b.start) || 0) * PX_PER_SEC) + 'px'
    elm.style.width = Math.max(28, blockDur(b) * PX_PER_SEC) + 'px'
    const durEl = elm.querySelector('.blockdur')
    if (durEl) durEl.textContent = blockDur(b).toFixed(1).replace(/\.0$/, '') + 's'
  }
  function bindTrackBlocks() {
    $$('.blockdel').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        const slotIdx = +btn.getAttribute('data-slot')
        const blockIdx = +btn.getAttribute('data-blockidx')
        const removed = slots[slotIdx].blocks.splice(blockIdx, 1)[0]
        renderSlots(); renderPreviewGrid()
        toast('已删除 ' + slots[slotIdx].n + ' 的「' + (removed ? removed.name : '') + '」')
        renderTrackRows()
      })
    })
    $$('#trackRows .track-block[data-role="dance"]').forEach(elm => {
      const slotIdx = +elm.getAttribute('data-slot')
      const blockIdx = +elm.getAttribute('data-blockidx')
      let dragMode = null
      let startX = 0
      let moved = false
      let startBlock = null
      let leftBound = 0
      let rightBound = Infinity
      elm.addEventListener('pointerdown', (e) => {
        if (e.target.classList.contains('blockdel')) return
        dragMode = 'move' // 舞蹈块只能整体移动调整开始时间，时长不可拉伸
        const b = slots[slotIdx].blocks[blockIdx]
        if (!b) return
        normalizeBlocks(slots[slotIdx])
        startX = e.clientX
        moved = false
        startBlock = { start: Number(b.start) || 0, dur: blockDur(b) }
        leftBound = 0
        rightBound = totalTrackDur() + 60
        slots[slotIdx].blocks.forEach((other, oi) => {
          if (oi === blockIdx) return
          const os = Number(other.start) || 0
          const oe = os + blockDur(other)
          if (oe <= startBlock.start + 0.001) leftBound = Math.max(leftBound, oe)
          if (os >= startBlock.start + startBlock.dur - 0.001) rightBound = Math.min(rightBound, os)
        })
        elm.classList.add('dragging')
        elm.setPointerCapture(e.pointerId)
        e.stopPropagation()
      })
      elm.addEventListener('pointermove', (e) => {
        if (!dragMode || !startBlock) return
        const b = slots[slotIdx].blocks[blockIdx]
        if (!b) return
        const delta = (e.clientX - startX) / PX_PER_SEC
        if (Math.abs(e.clientX - startX) > 3) moved = true
        const maxStart = Math.max(leftBound, rightBound - startBlock.dur)
        b.start = Math.max(leftBound, Math.min(startBlock.start + delta, maxStart))
        positionTrackBlock(elm, b)
      })
      elm.addEventListener('pointerup', (e) => {
        if (!dragMode) return
        dragMode = null
        elm.classList.remove('dragging')
        try { elm.releasePointerCapture(e.pointerId) } catch (_) {}
        if (moved) {
          slots[slotIdx].blocks.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0))
          renderTrackRows()
          renderPreviewGrid()
          toast('已调整 ' + slots[slotIdx].n + ' 的轨道片段')
          elm.dataset.justMoved = '1'
          setTimeout(() => { elm.dataset.justMoved = '' }, 0)
        }
      })
      elm.addEventListener('click', (e) => {
        if (elm.dataset.justMoved === '1') return
        if (e.target.classList.contains('blockdel')) return
        activeSlot = slotIdx; renderSlots()
      })
      // 双击这个块直接进"轨道内联编辑"——不切页面、不跳弹窗：页面其它地方置灰，这一条轨道本身
      // 变成碎片化的动作序列，右侧换成动作库/重定向，人体预览浮出来（见 inlineEdit 相关的 watch
      // 和 renderTrackRows 里的 isFocusRow 分支）。单击留给"选中这条轨道"，避免跟拖拽收尾时的
      // 单击冲突（拖完一次也会触发一次 click，双击才是明确的"我要进去编辑"这个意图）。
      elm.addEventListener('dblclick', (e) => {
        if (elm.dataset.justMoved === '1') return
        if (e.target.classList.contains('blockdel')) return
        const b = slots[slotIdx].blocks[blockIdx]
        const d = dances.find(x => x.id === b.danceId) || dances.find(x => x.name === b.name)
        if (!d) return
        if (!canEditDance(d)) { toast('没有编辑权限——只有创建人或已开放共创的舞蹈可以编辑'); return }
        if (!d.actions) d.actions = []
        // 进入编辑那一刻，把这条轨道上排在它后面的块的起点先拍个快照——变长顶到它们时按
        // 快照往后推，变短又收回来，不会因为推过一次就再也回不去（见 applyInlineRipple）。
        const downstreamBase = slots[slotIdx].blocks.slice(blockIdx + 1).map(bl => Number(bl.start) || 0)
        // 动作碎片是实时改 dance.actions 的（不是等保存才提交，右侧"+"/碎片"×"点了立刻生效，
        // 不然轨道宽度、级联推挪都没法实时看到效果），这里顺手把编辑前的 actions/duration 也
        // 存一份快照——点"另存为舞蹈"时要把这次的改动转给新副本、原舞蹈退回编辑前的样子。
        const origActionsSnapshot = d.actions.map(a => ({ ...a }))
        const origDuration = d.duration
        inlineEdit.value = { slotIdx, blockIdx, danceId: d.id, downstreamBase, origActionsSnapshot, origDuration }
      })
    })
    // 走位块只能拖右边缘调这台机器人自己的缓冲时长，起点不能动（一整组的起点由①的队形变换
    // 标记条统一拖，见 bindCueMarkDrag）——所以这里只绑 reshandle-right 这一个手柄，不走
    // 舞蹈块那套整体移动逻辑。拖过一次之后打上 manualDur 标记，"加入/更新轨道"
    // 重新计算时不会覆盖这台机器人手动调过的时长。
    $$('#trackRows .track-block[data-role="transit"]').forEach(elm => {
      const slotIdx = +elm.getAttribute('data-slot')
      const blockIdx = +elm.getAttribute('data-blockidx')
      elm.addEventListener('click', (e) => {
        if (e.target.closest('.reshandle') || !cueEnabled()) return
        const ci = formationCues.findIndex(c => c.id === elm.getAttribute('data-cueid'))
        if (ci >= 0) openAddCueModal(ci)
      })
      const handle = elm.querySelector('.reshandle-right')
      if (!handle) return
      let dragging = false, startX = 0, startDur = 0, rightBound = Infinity, moved = false
      handle.addEventListener('pointerdown', (e) => {
        const b = slots[slotIdx].blocks[blockIdx]
        if (!b) return
        normalizeBlocks(slots[slotIdx])
        startX = e.clientX
        startDur = blockDur(b)
        moved = false
        const myStart = Number(b.start) || 0
        rightBound = totalTrackDur() + 60
        slots[slotIdx].blocks.forEach((other, oi) => {
          if (oi === blockIdx) return
          const os = Number(other.start) || 0
          if (os >= myStart + startDur - 0.001) rightBound = Math.min(rightBound, os)
        })
        dragging = true
        elm.classList.add('dragging')
        handle.setPointerCapture(e.pointerId)
        e.stopPropagation()
      })
      handle.addEventListener('pointermove', (e) => {
        if (!dragging) return
        const b = slots[slotIdx].blocks[blockIdx]
        if (!b) return
        if (Math.abs(e.clientX - startX) > 3) moved = true
        const delta = (e.clientX - startX) / PX_PER_SEC
        const myStart = Number(b.start) || 0
        b.dur = Math.max(0.5, Math.min(startDur + delta, rightBound - myStart))
        positionTrackBlock(elm, b)
        e.stopPropagation()
      })
      handle.addEventListener('pointerup', (e) => {
        if (!dragging) return
        dragging = false
        elm.classList.remove('dragging')
        try { handle.releasePointerCapture(e.pointerId) } catch (_) {}
        if (moved) {
          const b = slots[slotIdx].blocks[blockIdx]
          if (b) b.manualDur = true
          renderTrackRows()
          toast('已调整 ' + slots[slotIdx].n + ' 的走位缓冲时长')
        }
        e.stopPropagation()
      })
    })
    // 拖拽落到整条轨道（而不是必须精确落在某个块上）就追加一段到该位号序列末尾，
    // 这样才能在一条轨道里连续拖入多段舞蹈，而不是每次都把原来的替换掉。
    $$('#trackRows .track-lane').forEach(lane => {
      const slotIdx = +lane.getAttribute('data-slot')
      lane.addEventListener('dragover', e => { e.preventDefault(); lane.classList.add('dragover') })
      lane.addEventListener('dragleave', () => lane.classList.remove('dragover'))
      lane.addEventListener('drop', async e => {
        e.preventDefault(); lane.classList.remove('dragover')
        const idx = +e.dataTransfer.getData('text/plain')
        if (Number.isNaN(idx) || !dances[idx]) return
        // 不写 dur（不做快照）——留空让 blockDur 每次都去读舞蹈当前的真实时长，这样才能在
        // 舞蹈时长后续被编辑时自动联动（见 danceDur/blockDur 顶部注释）。
        await appendDanceToSlot(idx, slotIdx)
      })
    })
  }
  // 普通块（舞蹈/走位）的 html——从 renderTrackRows 里抽出来，因为内联编辑态下同一行除了
  // 正在编辑的那个块（渲染成碎片），前面/后面挨着的块还是要按普通块画出来（只是置灰），
  // 不能整行都换成碎片视图，不然"前面或者后面的舞蹈在原位置置灰"就没法做。
  function normalBlockHtml(b, bi, i, dimmed) {
    const dur = blockDur(b)
    const w = dur * PX_PER_SEC
    const left = (Number(b.start) || 0) * PX_PER_SEC
    const dimCls = dimmed ? ' dimmed' : ''
    if (b.isTransit) {
      // 走位占位块：由①队形编排tab里的"加入轨道"按钮铺上去的（同一个节点里所有参与走位
      // 的机器人起点相同，靠 data-cueid 关联，方便"队形展示"/队形变换标记条定位、拖动时
      // 一起挪起点）——起点不能在这条轨道上单独拖（要动就是一整组一起动，回①队形变换条拖），
      // 但每台机器人自己的终点（也就是这段走位的缓冲时长）可以单独拖右边缘调整，拖过之后
      // 这台机器人的时长就"手动锁定"了，回①重新点"加入/更新轨道"也不会再被自动估算覆盖。
      return `<div class="track-block transit${dimCls}" data-role="transit" data-slot="${i}" data-blockidx="${bi}" data-cueid="${b.cueId}" style="left:${left}px;width:${w}px;" title="点击打开这个队形节点：调站位、切换自动导航/自定义路径（加途经点）；拖右边缘单独调整这台机器人的走位时长；起点要整组一起挪，拖上方队形变换标记条"><span class="blocklabel">🚶 ${b.name}</span><span class="blockdur">${dur.toFixed(1).replace(/\.0$/, '')}s</span><span class="reshandle reshandle-right" title="拖拽调整这台机器人的走位缓冲时长"></span></div>`
    }
    return `<div class="track-block ${rowColors[i % rowColors.length]}${dimCls}" data-role="dance" data-slot="${i}" data-blockidx="${bi}" style="left:${left}px;width:${w}px;" title="双击编辑这支舞蹈；单击选中；拖动调整开始时间（时长跟随舞蹈，不可拉伸）；继续从右侧舞蹈库拖动作进来可在末尾追加"><span class="blocklabel">${b.name} ${blockStageHtml(b)}</span><span class="blockdur">${dur.toFixed(1).replace(/\.0$/, '')}s</span><span class="blockdel" data-slot="${i}" data-blockidx="${bi}" title="删除该段">×</span></div>`
  }
  // 正在编辑的舞蹈变长后，如果会撞到同一条轨道上后面那个块，把后面（以及再后面，级联）
  // 的块自动往后推，保持不重叠——跟拖拽调整时长时"碰到邻居就顶住"是同一个"不能重叠摆放"
  // 的规则，只是这里不是顶住不让加，而是把邻居推开继续腾地方。downstreamBase 是进入内联
  // 编辑那一刻拍的后面这几个块原本的起点快照，缩短的时候会顺着往回收，不会因为推过一次
  // 就永久留在推出去的位置上。
  function applyInlineRipple() {
    const ie = inlineEdit.value
    if (!ie || !ie.downstreamBase || !ie.downstreamBase.length) return
    const s = slots[ie.slotIdx]
    const focusBlock = s && s.blocks[ie.blockIdx]
    if (!s || !focusBlock) return
    const d = dances.find(x => x.id === ie.danceId)
    const liveDur = Math.max(0.1, fragActionsEnd(d && d.actions))
    let cascadeEnd = (Number(focusBlock.start) || 0) + liveDur
    for (let bi = ie.blockIdx + 1; bi < s.blocks.length; bi++) {
      const b = s.blocks[bi]
      const base = ie.downstreamBase[bi - ie.blockIdx - 1]
      b.start = Math.max(base, cascadeEnd)
      cascadeEnd = b.start + blockDur(b)
    }
  }
  function renderTrackRows() {
    ensureFormationPositions()
    audioPlan = computeAudioPlan() // 舞蹈块上的 ♪ 标签要用
    const laneW = laneWidthPx()
    const ie = inlineEdit.value
    applyInlineRipple()
    $('trackRows').innerHTML = slots.map((s, i) => {
      const isFocusRow = !!(ie && ie.slotIdx === i)
      const rowDimmed = !!(ie && !isFocusRow)
      let blocksHtml = ''
      if (isFocusRow) {
        // 内联编辑态：正在编辑的这个块不再显示"整支舞蹈一个块"，改成按 dance.actions 铺开的
        // 碎片，锚定在它自己原来的起点上（不是重置到 0）——跟右侧动作库的"+"/碎片自己的"×"
        // 直接联动，宽度实时反映当前拼接结果，不是快照。这一行如果还有别的块（同一条轨道上
        // 编辑的舞蹈前面/后面还挨着别的舞蹈），按普通块画出来、置灰，位置照旧（后面的块的
        // 起点由上面 applyInlineRipple 提前算好，可能已经被推过）。存/退（saveInlineEdit）
        // 之前，只改 actions 和这一行的显示，不动 dance.duration，别的引用同一支舞蹈的块
        // 不会跟着抖。
        const d = dances.find(x => x.id === ie.danceId)
        const actions = (d && d.actions) || []
        const focusBlock = s.blocks[ie.blockIdx]
        const focusStart = (Number(focusBlock && focusBlock.start) || 0) * PX_PER_SEC
        s.blocks.forEach((b, bi) => {
          if (bi !== ie.blockIdx) blocksHtml += normalBlockHtml(b, bi, i, true)
        })
        if (!actions.length) {
          blocksHtml += `<div class="track-block frag-empty" style="left:${focusStart}px;width:240px;">还没有动作 · 从右侧「动作库」加入</div>`
        } else {
          // 碎片各自带 start（这支舞蹈自己时间线上的位置），不再靠数组顺序累加宽度反推——
          // 拖拽调的就是这个 start，跟轨道舞蹈块"move"拖拽是同一套逻辑，邻居之间留空当过渡。
          const totalEnd = fragActionsEnd(actions)
          // 碎片外面套一圈框，标出"这一串是同一支舞蹈"——不然一堆小色块紧挨着后面置灰的
          // 邻居块，分不清边界在哪。框比碎片本身稍微宽一圈（不是严丝合缝），纯装饰不挡点击。
          blocksHtml += `<div class="frag-group-frame" style="left:${focusStart - 4}px;width:${totalEnd * PX_PER_SEC + 8}px;"></div>`
          actions.forEach((a, ai) => {
            const fw = Math.max(1, Number(a.dur) || 1) * PX_PER_SEC
            const left = focusStart + (Number(a.start) || 0) * PX_PER_SEC
            // 删除按钮特意用 frag-del 这个新类名，不叫 blockdel——bindTrackBlocks 里 $$('.blockdel')
            // 是不分车道全局查的，如果这里也叫 blockdel 会被那边的处理器一起绑上；它读不到
            // data-slot/data-blockidx（这俩属性这里压根没有），+null 会变成 0，实测会误删
            // slots[0].blocks[0]——真出过这个事故，所以类名必须分开，不能图省事复用。
            blocksHtml += `<div class="track-block frag-chip" data-frag="${ai}" style="left:${left}px;width:${fw}px;border-color:${a.color};background:${a.color}22;" title="拖动可调整这段动作在舞蹈里的位置：${a.name}"><span class="blocklabel">${a.name}</span><span class="blockdur">${(Number(a.dur) || 0).toFixed(1).replace(/\.0$/, '')}s</span><span class="frag-del" data-frag="${ai}" title="删除该动作">×</span></div>`
          })
          // 衔接段/过渡段——按 start 排好序，逐对看相邻两个碎片挨不挨着：紧贴（间隙≈0）画一条
          // 衔接线，跟舞蹈编排工作台"动作序列"轨道的 .gap-block 是同一个东西（那边还带过渡
          // 生成的状态色，这里只做静态标记）；留了空隙就画一段"过渡 Xs"，数字跟着拖拽实时变，
          // 这个空隙本身就是两个动作之间的停顿，不是无意义的空白。data-before-ai/data-after-ai
          // 记的是这段两侧碎片各自的 data-frag 下标，拖拽时用来实时找到这段 DOM 直接改，不等
          // 松手重画整行才看得到效果（见 bindFragmentBlocks）。
          const sorted = [...actions].sort((x, y) => (Number(x.start) || 0) - (Number(y.start) || 0))
          for (let k = 0; k < sorted.length - 1; k++) {
            const leftA = sorted[k], rightA = sorted[k + 1]
            const leftAi = actions.indexOf(leftA), rightAi = actions.indexOf(rightA)
            const leftEnd = (Number(leftA.start) || 0) + Math.max(1, Number(leftA.dur) || 1)
            const gap = (Number(rightA.start) || 0) - leftEnd
            const gLeft = focusStart + leftEnd * PX_PER_SEC
            if (gap <= 0.03) {
              blocksHtml += `<div class="frag-joint" data-before-ai="${leftAi}" data-after-ai="${rightAi}" style="left:${gLeft - 4}px;"></div>`
            } else {
              blocksHtml += `<div class="frag-gap" data-before-ai="${leftAi}" data-after-ai="${rightAi}" style="left:${gLeft}px;width:${gap * PX_PER_SEC}px;">过渡 ${gap.toFixed(1)}s</div>`
            }
          }
        }
      } else if (!s.blocks.length) {
        blocksHtml = `<div class="track-block empty" style="left:0px;width:100%;">拖入舞蹈…</div>`
      } else {
        let acc = 0
        s.blocks.forEach((b, bi) => {
          if (b.start == null) b.start = acc
          acc = Math.max(acc, (Number(b.start) || 0) + blockDur(b))
          blocksHtml += normalBlockHtml(b, bi, i, false)
        })
      }
      // 内联编辑态下全局播放条是置灰的（走的是整个节目的时间轴，这一行现在是碎片不是普通块，
      // 套不进那套播放逻辑）——这支舞蹈自己单独的播放/暂停按钮直接摆在这一行标签最左边，
      // 控制的是同一块人体预览画面（复用 startSkeletonPreview 返回的 setPlaying，见顶层的
      // inlinePreviewStop/inlinePreviewPlaying），不用跳到别处找播放入口。
      const playBtnHtml = isFocusRow
        ? `<button type="button" class="inline-track-play-btn" id="inlineTrackPlayBtn" title="播放/暂停人体预览">${inlinePreviewPlaying.value ? '⏸' : '▶'}</button>`
        : ''
      const rowClass = 'track-row' + (rowDimmed ? ' dimmed' : '') + (isFocusRow ? ' inline-focus-row' : '')
      return `<div class="${rowClass}"><div class="track-label">${playBtnHtml}${s.n}<span class="robot-color-dot" style="background:${robotColor(i)}" title="${s.n}的标记色，跟队形缩略图里的圆点对应"></span></div><div class="track-lane" data-slot="${i}" style="width:${laneW}px;">${blocksHtml}</div></div>`
    }).join('')
    bindTrackBlocks()
    bindFragmentBlocks()
    renderAudioSection() // 音频区（音乐轨/参考轨）跟着舞蹈块的位置/时长重新算
    renderTimeRulerP()
    renderCueMarkerRow()
    renderLightRow()
    renderTrim()
    syncTransport()
  }
  // 内联编辑态里碎片自己的删除按钮——跟 bindTrackBlocks 里普通块的删除是两套（那边靠
  // data-slot+data-blockidx 定位 slots 里的 block，这边靠 data-frag 定位 dance.actions 里的条目）。
  function bindFragmentBlocks() {
    $$('#trackRows .frag-chip .frag-del').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        const ie = inlineEdit.value
        if (!ie) return
        const d = dances.find(x => x.id === ie.danceId)
        if (!d || !d.actions) return
        d.actions.splice(+btn.getAttribute('data-frag'), 1)
        renderTrackRows()
      })
    })
    // 碎片拖拽——跟轨道舞蹈块"move"拖拽是同一套逻辑（本来就该是同一套）：碎片自己带 start，
    // 拖拽调的是它在这支舞蹈时间线上的实际位置。往后（右）拖没有上限，把后面的碎片依次推开，
    // 空出来的就是过渡时间；往前（左）拖一旦超过前面挨着的那个碎片，直接跟它调换顺序，可以
    // 连续拖过好几个（具体分组逻辑见下面 pointerdown 里的注释）。
    // 这里不整行重画：跟 bindTrackBlocks 里普通块拖拽一样，中途直接改 elm.style.left（而不是
    // 调 renderTrackRows）——renderTrackRows 会整段替换 #trackRows 的 innerHTML，中途重画的话
    // 正在拖的这个节点会被销毁重建，指针捕获和拖拽状态全部丢失。紧挨着的过渡段/衔接线也在拖拽
    // 过程中直接改，不用等松手——不然只看得到碎片自己动、旁边的过渡时间数字却不跟着变，体验是
    // 脱节的。松手那一刻才调一次 renderTrackRows，把总时长、级联推挪这些全局效果重新算对。
    function updateFragGapVisual(el, leftA, rightA) {
      if (!el || !leftA || !rightA) return
      const leftEnd = (Number(leftA.start) || 0) + Math.max(1, Number(leftA.dur) || 1)
      const gap = (Number(rightA.start) || 0) - leftEnd
      const gLeft = leftEnd * PX_PER_SEC
      if (gap <= 0.03) {
        el.className = 'frag-joint'
        el.style.width = ''
        el.style.left = (gLeft - 4) + 'px'
        el.textContent = ''
      } else {
        el.className = 'frag-gap'
        el.style.left = gLeft + 'px'
        el.style.width = (gap * PX_PER_SEC) + 'px'
        el.textContent = '过渡 ' + gap.toFixed(1) + 's'
      }
    }
    $$('#trackRows .frag-chip').forEach(chip => {
      let dragging = false, moved = false, startX = 0, ai = -1, startStart = 0, focusStartPx = 0
      // 被拖的这个（"锚点"）位置完全跟手、没有上限（过渡时间可以拖多长都行）。其它碎片按拖动
      // 开始那一刻分两组，各自记住原始位置（base）：beforeGroup 按原顺序排、离锚点最近的在
      // 数组末尾；afterGroup 同理、离锚点最近的在数组开头。
      // - afterGroup：从锚点结束的地方开始逐个往后压，压不到就退回 base——这是"过渡时间跟着变长/缩短"。
      // - beforeGroup：正常情况贴着锚点前面挨个往前退回各自 base；一旦锚点当前位置已经拖过了
      //   beforeGroup 里离它最近的那个（超过前面一个动作片段），那个碎片就直接"归队"给 afterGroup，
      //   在锚点后面重新排——这就是"直接调换位置"，可以连续拖过好几个。
      let beforeGroup = [], afterGroup = [], gapEls = []
      chip.addEventListener('pointerdown', (e) => {
        if (e.target.classList.contains('frag-del')) return
        const ie = inlineEdit.value
        if (!ie) return
        const d = dances.find(x => x.id === ie.danceId)
        if (!d || !d.actions) return
        ai = +chip.getAttribute('data-frag')
        const a = d.actions[ai]
        if (!a) return
        startX = e.clientX
        startStart = Number(a.start) || 0
        moved = false
        dragging = true
        chip.classList.add('dragging')
        chip.setPointerCapture(e.pointerId)
        const focusBlock = slots[ie.slotIdx] && slots[ie.slotIdx].blocks[ie.blockIdx]
        focusStartPx = (Number(focusBlock && focusBlock.start) || 0) * PX_PER_SEC
        const lane = chip.closest('.track-lane')
        const sorted = [...d.actions].sort((x, y) => (Number(x.start) || 0) - (Number(y.start) || 0))
        const myIdx = sorted.indexOf(a)
        const toItem = (x) => {
          const xAi = d.actions.indexOf(x)
          return { action: x, base: Number(x.start) || 0, chipEl: lane ? lane.querySelector(`.frag-chip[data-frag="${xAi}"]`) : null }
        }
        beforeGroup = sorted.slice(0, myIdx).map(toItem)
        afterGroup = sorted.slice(myIdx + 1).map(toItem)
        // 过渡段/衔接线元素数量固定等于"碎片数-1"，跟顺序调换无关——拖拽全程按当前排好的
        // 相邻关系逐个复用这批 DOM，不用等松手重画就能看到过渡时间数字实时变化。
        gapEls = lane ? [...lane.querySelectorAll('.frag-joint, .frag-gap')] : []
        e.stopPropagation()
      })
      chip.addEventListener('pointermove', (e) => {
        if (!dragging) return
        if (Math.abs(e.clientX - startX) > 3) moved = true
        const ie = inlineEdit.value
        const d = ie && dances.find(x => x.id === ie.danceId)
        const a = d && d.actions[ai]
        if (!a) return
        const dur = Math.max(1, Number(a.dur) || 1)
        const dx = (e.clientX - startX) / PX_PER_SEC
        a.start = Math.max(0, startStart + dx)
        // 拖过头了——把 beforeGroup 末尾那些"已经被超过"的碎片挪去 afterGroup 排队，一次拖动
        // 可以连续超过好几个，所以用循环不是单次判断。
        while (beforeGroup.length && a.start < beforeGroup[beforeGroup.length - 1].base) {
          afterGroup.unshift(beforeGroup.pop())
        }
        let cursor = a.start
        for (let k = beforeGroup.length - 1; k >= 0; k--) {
          const item = beforeGroup[k]
          const idur = Math.max(1, Number(item.action.dur) || 1)
          // 往前退回原位也不能退到 0 以前——最早那个碎片如果被顶得够狠，前面已经没有更多东西
          // 能继续换位置了，只能停在 0（舞蹈自己的起点），不能出现负的 start。
          item.action.start = Math.max(0, Math.min(item.base, cursor - idur))
          cursor = item.action.start
          if (item.chipEl) item.chipEl.style.left = (focusStartPx + item.action.start * PX_PER_SEC) + 'px'
        }
        let cursor2 = a.start + dur
        afterGroup.forEach(item => {
          const idur = Math.max(1, Number(item.action.dur) || 1)
          item.action.start = Math.max(item.base, cursor2)
          cursor2 = item.action.start + idur
          if (item.chipEl) item.chipEl.style.left = (focusStartPx + item.action.start * PX_PER_SEC) + 'px'
        })
        chip.style.left = (focusStartPx + a.start * PX_PER_SEC) + 'px'
        const order = [...beforeGroup.map(x => x.action), a, ...afterGroup.map(x => x.action)]
        for (let k = 0; k < order.length - 1; k++) {
          if (gapEls[k]) updateFragGapVisual(gapEls[k], order[k], order[k + 1])
        }
      })
      chip.addEventListener('pointerup', (e) => {
        if (!dragging) return
        dragging = false
        chip.classList.remove('dragging')
        try { chip.releasePointerCapture(e.pointerId) } catch (_) {}
        if (moved) renderTrackRows()
      })
    })
    // 这支舞蹈自己的播放/暂停——直接切人体预览画面的播放状态（inlinePreviewStop 是顶层
    // watch(inlineEdit,...) 里 startSkeletonPreview 返回的控制函数，闭包里能直接拿到，
    // 不用再走 el.__ 桥接）；图标只在点击时手动更新，不用重画整行。
    const playBtn = $('inlineTrackPlayBtn')
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        inlinePreviewPlaying.value = !inlinePreviewPlaying.value
        if (inlinePreviewStop) inlinePreviewStop.setPlaying(inlinePreviewPlaying.value)
        playBtn.textContent = inlinePreviewPlaying.value ? '⏸' : '▶'
      })
    }
  }
  // 进入/退出内联编辑态都要重画轨道行（一个显示碎片、其它行置灰或恢复）；退出时舞蹈库列表
  // 的时长/新副本也要跟着刷新一遍，不然要等切一次 tab 才会看到最新的。
  watch(inlineEdit, (val, old) => { renderTrackRows(); if (!val && old) renderDanceLib() })
  // 顶层脚本里 addInlineFragment 要在加动作后刷新这一行碎片显示，renderTrackRows 只活在这个
  // onMounted 闭包里，桥接一份到 el.__ 上供外面调用。
  el.__renderTrackRows = renderTrackRows
  // "另存为舞蹈"——同一支舞蹈可能摆在好几条轨道/好几个位置上，直接编辑会连带把所有引用它的
  // 地方一起改了（因为大家读的是同一条 dance 记录）。这里给个另一条路：把这次编辑的结果落到
  // 一条新舞蹈记录上，原舞蹈退回编辑前的样子（用 dblclick 进来时存的 origActionsSnapshot/
  // origDuration 恢复），只把眼前这一个块的引用切到新舞蹈——其它用到原舞蹈的地方不受影响。
  function saveInlineEditAsNew() {
    const ie = inlineEdit.value
    const d = ie && dances.find(x => x.id === ie.danceId)
    if (!ie || !d) return
    const finalDuration = fragActionsEnd(d.actions)
    const copy = duplicateDance(d)
    copy.duration = finalDuration
    if (ie.origActionsSnapshot) d.actions = ie.origActionsSnapshot.map(a => ({ ...a }))
    d.duration = ie.origDuration
    const s = slots[ie.slotIdx]
    const block = s && s.blocks[ie.blockIdx]
    if (block) { block.danceId = copy.id; block.name = copy.name }
    toast('已另存为新舞蹈「' + copy.name + '」，这个位置已切换到新副本')
    inlineEdit.value = null
  }
  el.__saveInlineEditAsNew = saveInlineEditAsNew
  // "队形变换"标记条：每个已经加入轨道的队形节点画一个块（宽度=这个节点的走位时长），贯穿视觉上
  // 跟下面所有机器人行对齐——单击跳回①选中对应节点；按住拖动可以整体挪动这个节点在轨道上的时间点
  // （下面所有参与走位的机器人的块跟着一起挪，仍然对齐），但只能改"什么时候发生"，改不了"谁参与/
  // 挪到哪个站位"——那些还是回①编辑。条最左边常驻一个"＋队形"，点了直接跳回①新开一个节点。
  // 每个节点固定给一个小图标大小的"图钉"，不再按这个节点里走得最慢那台机器人的走位时长撑宽——
  // 时长这件事下面每台机器人自己的斜纹走位块已经画出来了，图钉再撑宽是重复信息，而且两个节点
  // 前后挨得近的时候，撑宽的方块会直接怼在一起变成一条看不出分界的实心长条，很难分清是几个节点。
  const CUE_MARK_MIN_W = 48 // 缩略图（34px）+左右内边距
  const CUE_MARK_GAP = 4 // 相邻两个图钉之间至少留这么多像素间隙，不然节点挨得太近时会连成一片分不清是几个
  // 无地图：没有队形节点，只有一个贯穿整个节目的静态开场队形——不画成一个孤零零的图钉，而是一条铺满整条
  // 时间轴的横条（缩略图 + 队形模板名 + "编辑"），表示这个队形从头到尾一直有效，点一下打开队形编辑弹窗。
  function staticFormationBarHtml() {
    const dots = slots.map((_, i) => {
      const p = formation.positions[i] || [50, 50]
      return `<circle cx="${(+p[0]).toFixed(1)}" cy="${(+p[1]).toFixed(1)}" r="8" fill="${robotColor(i)}" stroke="#fff" stroke-width="2"/>`
    }).join('')
    const thumb = `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet"><rect x="2" y="2" width="96" height="96" rx="6" fill="rgba(100,116,139,.16)" stroke="#64748b" stroke-width="3"/>${dots}</svg>`
    return `<div class="cue-static-bar" role="button" tabindex="0" title="开场队形：${formation.name || '自由站位'}——整个节目一直保持这个站位（没绑定地图时不做队形变换和走位）。单击编辑：选队形模板、拖拽调整站位"><span class="csb-thumb">${thumb}</span><span class="csb-text"><b>${formation.name || '自由站位'}</b><small>点击编辑</small></span></div>`
  }
  function renderCueMarkerRow() {
    const wrap = $('cueMarkerRow')
    if (!wrap) return
    // 车道本身的宽度要跟下面机器人行一致，mark-track 才能靠 inset:0 铺满整条、坐标原点对得上。
    wrap.style.width = laneWidthPx() + 'px'
    if (!cueEnabled()) {
      wrap.innerHTML = `<div class="cue-mark-track">${staticFormationBarHtml()}</div>`
      const bar = wrap.querySelector('.cue-static-bar')
      bar.addEventListener('click', () => openAddCueModal())
      bar.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openAddCueModal() } })
      return
    }
    if (!formationCues.length) {
      wrap.innerHTML = '<span class="cue-empty-hint cue-marker-empty">还没有队形节点，点左侧「＋」添加开场队形</span>'
      return
    }
    // 先按真实时间点收集每个要显示的节点（开场队形 i===0 也算一个，永远钉在时间0）；
    // formationCues 数组本身就是按提交顺序=时间顺序排的（加入轨道那步强制要求按顺序提交），
    // 不用另外排序。
    const entries = []
    formationCues.forEach((c, i) => {
      if (i === 0) {
        entries.push({ i, c, rawLeft: 0, isStart: true })
        return
      }
      const idxs = slots.map((_, si) => si).filter(si => c.transit[si])
      const anyBlock = idxs.map(si => findTransitBlock(si, c.id)).find(Boolean)
      if (!anyBlock) return
      entries.push({ i, c, idxs, rawLeft: anyBlock.start * PX_PER_SEC })
    })
    // 时间上挨得太近的节点，图钉按真实时间点摆会互相压住——从左到右扫一遍，跟前一个的间隙不够
    // 就顶到刚好留出 CUE_MARK_GAP 的位置。真实时间点已经由下面每台机器人自己的走位块体现了，
    // 图钉这里只负责"认得出有几个节点、点开是哪个"，稍微偏离真实时间点不影响功能。
    let cursor = -Infinity
    entries.forEach(entry => {
      entry.left = Math.max(entry.rawLeft, cursor)
      cursor = entry.left + CUE_MARK_MIN_W + CUE_MARK_GAP
    })
    const marks = entries.map(({ i, c, left, isStart }) => {
      const thumb = cueThumbnailSvg(c, i)
      const title = isStart
        ? `「${c.label}」——节目最开始的基准站位，单击打开编辑弹窗`
        : `「${c.label}」——单击打开编辑弹窗；按住拖动整体挪动这个节点的时间点`
      return `<div class="cue-mark${isStart ? ' cue-mark-start' : ''}" style="left:${left}px;width:${CUE_MARK_MIN_W}px" data-i="${i}" title="${title}">
        <button type="button" class="cue-mark-del" data-del="${i}" title="删除「${c.label}」">×</button>
        <div class="cue-mark-thumb">${thumb}</div><span class="cue-mark-name">${c.label}</span>
      </div>`
    }).join('')
    wrap.innerHTML = `<div class="cue-mark-track">${marks}</div>`
    wrap.querySelectorAll('.cue-mark').forEach(m => bindCueMarkDrag(m, +m.getAttribute('data-i')))
    // 缩略图右上角的小×——直接在标记条上删，不用先点开弹窗再点"删除队形"。孤立成单独一遍绑定，
    // 不揉进 bindCueMarkDrag：拖拽/单击打开弹窗的逻辑已经用 e.target 的 classList 挡掉了这个
    // 按钮（见 bindCueMarkDrag 里的判断），这里只管它自己的点击动作。
    wrap.querySelectorAll('.cue-mark-del').forEach(btn => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); removeCue(+btn.getAttribute('data-del')) })
    })
  }
  // 同一个节点里，参与走位的机器人各自的轨道上，"这个走位块之外，离它最近的那个块的边界"——
  // 取所有参与机器人里最紧的那一个（左边界取最大值、右边界取最小值），保证挪动之后不会跟
  // 任何一台机器人自己轨道上的其它内容（不管是舞蹈块还是别的走位块）撞在一起。
  // 这个队形节点在轨道上实际提交的起点——开场队形（idx 0）永远是 0；其它节点从它自己随便一个
  // 参与走位的机器人的走位块上读 start（同一节点里所有参与的机器人 start 都一样）。还没提交
  // （没有任何走位块）就返回 null。
  function cueStartTime(idx) {
    const cue = formationCues[idx]
    if (!cue) return null
    if (idx === 0) return 0
    const idxs = slots.map((_, i) => i).filter(i => cue.transit[i])
    const anyBlock = idxs.map(i => findTransitBlock(i, cue.id)).find(Boolean)
    return anyBlock ? Number(anyBlock.start) || 0 : null
  }
  function computeCueDragBounds(cue, idxs, cueIdx) {
    let leftBound = 0, rightBound = Infinity
    idxs.forEach(i => {
      const myBlock = findTransitBlock(i, cue.id)
      if (!myBlock) return
      const myStart = Number(myBlock.start) || 0, myEnd = myStart + blockDur(myBlock)
      slots[i].blocks.forEach(b => {
        if (b === myBlock) return
        const bs = Number(b.start) || 0, be = bs + blockDur(b)
        if (be <= myStart + 0.001) leftBound = Math.max(leftBound, be)
        if (bs >= myEnd - 0.001) rightBound = Math.min(rightBound, bs)
      })
    })
    // 光按"参与走位的机器人自己轨道上撞了没有"算边界不够——如果这个节点和前/后节点参与走位的
    // 机器人完全不重叠（谁都没在同一台机器人上留下块），轨道上就检测不出碰撞，节点就能被拖到
    // 排在它前面的节点前面去，队形节点原本"按①里排的顺序依次发生"这个顺序就乱了。这里额外拿
    // 数组里紧邻的前一个/后一个节点自己的起点，钳一下：不能拖到比前一个节点还早，也不能拖到
    // 比后一个节点还晚。
    const prevStart = cueIdx != null ? cueStartTime(cueIdx - 1) : null
    const nextStart = cueIdx != null ? cueStartTime(cueIdx + 1) : null
    if (prevStart != null) leftBound = Math.max(leftBound, prevStart)
    if (nextStart != null) rightBound = Math.min(rightBound, nextStart)
    return { leftBound, rightBound }
  }
  function bindCueMarkDrag(elm, cueIdx) {
    // 开场队形（cueIdx===0）没有加入轨道这回事，没有 transit block 可供算拖动边界，永远钉在
    // 时间0——只留单击打开弹窗，不接拖动这套逻辑。
    if (cueIdx === 0) {
      elm.addEventListener('click', (e) => {
        if (e.target.classList.contains('cue-mark-del')) return
        openAddCueModal(0)
      })
      return
    }
    let dragging = false, moved = false, startX = 0, startStart = 0, dur = 0, bounds = null, idxs = []
    elm.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('cue-mark-del')) return
      const cue = formationCues[cueIdx]
      idxs = slots.map((_, i) => i).filter(i => cue.transit[i])
      const anyBlock = idxs.map(i => findTransitBlock(i, cue.id)).find(Boolean)
      if (!anyBlock) return
      startStart = Number(anyBlock.start) || 0
      // 参与走位的机器人现在各自时长可能不一样了，边界检查要按最长那台算，不然拖动时短的先
      // 到位、长的还没走完就已经撞到下一段内容了。
      dur = Math.max(...idxs.map(i => blockDur(findTransitBlock(i, cue.id)) || 0))
      bounds = computeCueDragBounds(cue, idxs, cueIdx)
      dragging = true; moved = false; startX = e.clientX
      elm.classList.add('dragging')
      elm.setPointerCapture(e.pointerId)
      e.stopPropagation()
    })
    elm.addEventListener('pointermove', (e) => {
      if (!dragging) return
      if (Math.abs(e.clientX - startX) > 3) moved = true
      const cue = formationCues[cueIdx]
      const delta = (e.clientX - startX) / PX_PER_SEC
      const maxStart = Math.max(bounds.leftBound, bounds.rightBound - dur)
      const newStart = Math.max(bounds.leftBound, Math.min(startStart + delta, maxStart))
      elm.style.left = newStart * PX_PER_SEC + 'px'
      idxs.forEach(i => {
        const b = findTransitBlock(i, cue.id)
        if (!b) return
        b.start = newStart
        const rowLane = el.querySelector(`.track-lane[data-slot="${i}"]`)
        const blk = rowLane?.querySelector(`.track-block[data-cueid="${cue.id}"]`)
        if (blk) blk.style.left = newStart * PX_PER_SEC + 'px'
      })
    })
    elm.addEventListener('pointerup', (e) => {
      if (!dragging) return
      dragging = false
      elm.classList.remove('dragging')
      try { elm.releasePointerCapture(e.pointerId) } catch (_) {}
      if (moved) {
        // 拖完之后所有轨道块的顺序/间隔可能变了，重新铺一遍轨道校正一下（normalizeBlocks 会
        // 顺带把其它没设 start 的块归位），标记条本身也一起重画到新位置。
        renderTrackRows()
        toast('已调整「' + formationCues[cueIdx].label + '」的时间点')
      } else {
        openAddCueModal(cueIdx)
      }
    })
  }

  // ---- 音乐参考 ----
  // 歌单换成 D:\大数云智\赛会表演\提交文档\0628赛会演绎场景需求文档\提交文档\8.18\MVP\bvh\歌单
  // 里的真实曲目（见 musicLibraryStore.js），waveSeed 也不再是 generateWaveSeed() 现算的随机噪声，
  // 改成从每首歌自带的真实波形数组（m.wave）里按窗口取值，见下面 renderWave/renderWaveOverview。
  const musicOptions = MUSIC_LIBRARY
  const musicSel = $('musicSel')
  const NO_MUSIC_VALUE = '__nomusic__'
  musicSel.innerHTML = musicOptions.map((m, i) => `<option value="${i}">${m.name}</option>`).join('')
    + `<option value="${NO_MUSIC_VALUE}">不使用音乐，仅设置节拍参考（BPM）</option>`

  let musicIdx = 0
  let trim = { start: musicOptions[0].sections[0].start, end: musicOptions[0].sections[0].end, locked: true }
  let selRange = { i0: 0, i1: 0 }
  let lastClickedIdx = 0
  let noMusicMode = false
  let manualBpm = 120

  // ---- 音频区：音乐轨（用户自己编排，默认为空）+ 参考轨（按机器人分轨，自动生成，只读）----
  // 音乐轨是现场实际输出的音乐，一条轨道、片段不能重叠，片段都是用户自己的：可以左右拖动、可以删除。往里放片段有两个来源：
  //   ①"音乐轨道·全曲选择器"里的选区或某个段落；
  //   ②参考轨里某台机器人的舞蹈音乐片段——拖上来就是复制一份，成为用户自己的片段，同样可以拖动、删除；
  //     另外它记着来源舞蹈块（follow）：舞蹈块被挪了多少，它就跟着挪多少（保持和舞蹈块的相对位置，自己拖过就按拖过的相对位置继续跟）；
  //     舞蹈块被删除，它变回没有来源的普通片段、留在原地；舞蹈块被拖短，不影响它的长度。
  // 参考轨是每台机器人各一条轨道，把该机器人轨道上每个舞蹈块自带的音乐（串烧则多段）按舞蹈块的位置画出来，
  // 不合并、不去重，左侧标机器人号和颜色，跟下面的机器人轨道一一对应；只读，不能修改、移动、删除，只能整轨静音/输出，默认静音。
  // 悬停舞蹈块 / 参考轨片段 / 由它复制来的音乐轨片段，互相高亮。
  let audioSeq = 1
  // 各音轨是否输出到现场：音乐轨默认输出（它就是用户编排的现场音乐）；参考轨只是参考，每台机器人的默认静音，需要谁出声再手动打开。
  let a1On = true
  const a2On = new Set() // 打开了输出的机器人（用位号名 slot.n 作 key，新增位号后不会错位）
  let a2Folded = true // 默认收起参考轨；展开/收起的按钮在音乐轨的标签上，不再单独占一行
  let audioA1 = [] // { id, kind:'manual', origin?, follow?: {block, base}, manual: {musicIndex,srcStart,srcEnd,from} }
  let audioPlan = { a1: [], a2: [] }
  function danceClips(d) { return (d && d.musicClips) || [] }
  function clipDur(c) { return Math.max(0.1, (c.srcEnd - c.srcStart) / (c.rate || 1)) }
  function shortSongName(m) { return m.name.replace(/\s*·\s*\d+BPM$/, '').replace(/^.*? - /, '') }
  // 一个舞蹈块的音频片段：按舞蹈块实际起点摆到节目时间线上，超出舞蹈块末尾的部分截掉（块被拖短了，音乐跟着短）。
  function blockAudioSegs(b, d) {
    const start = Number(b.start) || 0
    const end = start + blockDur(b)
    const out = []
    danceClips(d).forEach((c, ci) => {
      if (!musicOptions[c.musicIndex]) return
      const from = start + (Number(c.start) || 0)
      const to = Math.min(from + clipDur(c), end)
      if (to - from < 0.1) return
      out.push({ from, to, musicIndex: c.musicIndex, srcStart: c.srcStart, srcEnd: c.srcStart + (to - from) * (c.rate || 1), bpm: c.bpm, ci })
    })
    return out
  }
  // 由轨道上的舞蹈块和 audioA1 实时算出 音乐轨/参考轨 要显示的内容（不另存一份）。
  function computeAudioPlan() {
    const keyOf = new Map()
    slots.forEach((s, si) => s.blocks.forEach((b, bi) => keyOf.set(b, si + ':' + bi)))
    const a2 = slots.map((s, si) => {
      const segs = []
      s.blocks.forEach((b, bi) => {
        if (b.isTransit) return
        const d = danceOfBlock(b)
        if (!d) return
        blockAudioSegs(b, d).forEach(sg => segs.push({ ...sg, si, bi, key: si + ':' + bi, danceName: d.name, multi: danceClips(d).length > 1 }))
      })
      return segs
    })
    // 复制自参考轨的片段跟着来源舞蹈块走：舞蹈块起点变了 Δ，它也挪 Δ。目标位置放不下（撞上别的片段）就原地不动、
    // 不强行挪；来源舞蹈块没了就断开、留在原地。同一批一起挪的片段按前进方向从最前面的开始处理，免得互相挡路。
    const followers = audioA1.filter(c => c.follow)
    followers.forEach(c => { if (!keyOf.has(c.follow.block)) c.follow = null })
    const moving = followers.filter(c => c.follow && Math.abs((Number(c.follow.block.start) || 0) - c.follow.base) > 1e-6)
    const dirSign = moving.length ? Math.sign((Number(moving[0].follow.block.start) || 0) - moving[0].follow.base) : 1
    moving.sort((x, y) => dirSign * (y.manual.from - x.manual.from))
    moving.forEach(c => {
      const now = Number(c.follow.block.start) || 0
      const m = c.manual, dur = m.srcEnd - m.srcStart
      const to = Math.max(0, m.from + (now - c.follow.base))
      const others = audioA1.filter(o => o !== c).map(o => ({ from: o.manual.from, to: o.manual.from + (o.manual.srcEnd - o.manual.srcStart) }))
      if (clashAt(to, dur, others)) {
        if (!c.follow.blocked) { c.follow.blocked = true; toast('舞蹈块挪过去后，它的音乐在音乐轨新位置上放不下（与别的片段重叠），已留在原处；腾出空位后会自动跟上') }
        return
      }
      c.follow.blocked = false
      m.from = to; c.follow.base = now
    })
    const a1 = audioA1.map(c => {
      const m = c.manual
      return { id: c.id, kind: 'manual', musicIndex: m.musicIndex, srcStart: m.srcStart, srcEnd: m.srcEnd, from: m.from, to: m.from + (m.srcEnd - m.srcStart), bpm: musicOptions[m.musicIndex].bpm, key: c.follow ? keyOf.get(c.follow.block) : null, origin: c.origin, si: c.follow ? +keyOf.get(c.follow.block).split(':')[0] : null }
    })
    a1.sort((x, y) => (x.from - y.from) || (x.id - y.id))
    return { a1, a2 }
  }
  function songOfClip(c) { return shortSongName(musicOptions[c.musicIndex]) }
  // ---- 音乐轨的增删改 ----
  // 音乐轨片段不能重叠：目标位置上放得下才放，放不下就拒绝（不自动挪位置）。返回撞上的那个片段，没撞上返回 null。
  function clashAt(from, dur, others) {
    return others.find(x => from < x.to - 0.001 && from + dur > x.from + 0.001) || null
  }
  function clashInTrack(from, dur, excludeId) {
    return clashAt(from, dur, audioPlan.a1.filter(c => c.id !== excludeId))
  }
  function addManualClip(musicIndex, srcStart, srcEnd, desiredFrom, origin, block) {
    const from = Math.max(0, desiredFrom)
    const hit = clashInTrack(from, srcEnd - srcStart)
    if (hit) { toast('这个位置放不下：与音乐轨上的「' + songOfClip(hit) + '」' + fmt(hit.from) + '–' + fmt(hit.to) + ' 重叠，请换个空位'); return false }
    audioA1.push({ id: audioSeq++, kind: 'manual', origin, follow: block ? { block, base: Number(block.start) || 0 } : null, manual: { musicIndex, srcStart, srcEnd, from } })
    renderAudioSection()
    toast('已把「' + shortSongName(musicOptions[musicIndex]) + '」' + fmt(srcStart) + '–' + fmt(srcEnd) + ' 放进音乐轨' + (origin ? '（复制自参考轨，会跟着舞蹈块一起挪动）' : ''))
    return true
  }
  // 参考轨里的舞蹈音乐片段拖上来：复制一份，是用户自己的片段（可拖动、删除），并跟着来源舞蹈块的挪动一起走。
  function copyRefToMusicTrack(si, bi, ci, desiredFrom) {
    const b = slots[si]?.blocks[bi]
    const d = b && danceOfBlock(b)
    const sg = d && blockAudioSegs(b, d).find(x => x.ci === ci)
    if (!sg) return
    addManualClip(sg.musicIndex, sg.srcStart, sg.srcEnd, desiredFrom, si + 1 + '号「' + d.name + '」', b)
  }
  function deleteA1Clip(id) {
    audioA1 = audioA1.filter(c => c.id !== id)
    renderAudioSection()
  }
  // ---- 渲染 ----
  function clipWaveHtml(c, widthPx) {
    const m = musicOptions[c.musicIndex]
    const total = m.wave.length
    const i0 = Math.max(0, Math.floor(c.srcStart / m.duration * total))
    const i1 = Math.min(total, Math.max(i0 + 1, Math.ceil(c.srcEnd / m.duration * total)))
    const slice = m.wave.slice(i0, i1)
    const n = Math.max(4, Math.min(slice.length, Math.floor(widthPx / 3)))
    let html = ''
    for (let k = 0; k < n; k++) {
      const a = Math.floor(k * slice.length / n), z = Math.max(a + 1, Math.floor((k + 1) * slice.length / n))
      let mx = 4
      for (let j = a; j < z && j < slice.length; j++) mx = Math.max(mx, slice[j])
      html += `<div class="wb" style="height:${mx}px"></div>`
    }
    return html
  }
  function clipTitle(c, extra) {
    const m = musicOptions[c.musicIndex]
    const who = c.kind === 'manual' ? (c.origin ? '复制自参考轨 ' + c.origin + (c.key ? '（跟着这个舞蹈块挪动）' : '（舞蹈块已删除，不再跟随）') + '：' : '手动放入的音乐：') : (c.danceName ? c.si + 1 + '号「' + c.danceName + '」' + (c.multi ? '第' + (c.ci + 1) + '段：' : '：') : '')
    return who + m.name.replace(/\s*·\s*\d+BPM$/, '') + '（' + c.bpm + 'BPM），取 ' + fmt(c.srcStart) + '–' + fmt(c.srcEnd) + (extra || '')
  }
  function updateSelDragChip() {
    const chip = $('selDragChip')
    if (!chip) return
    chip.style.display = noMusicMode ? 'none' : ''
    if (noMusicMode) return
    chip.textContent = '⠿ 拖入音乐轨：' + shortSongName(musicOptions[musicIdx]) + ' ' + fmt(trim.start) + '–' + fmt(trim.end)
  }
  function renderAudioSection() {
    audioPlan = computeAudioPlan()
    const laneW = laneWidthPx()
    updateSelDragChip()
    // ---- 音乐轨 ----
    const mainLane = $('musicLaneP')
    if (mainLane) {
      mainLane.style.width = laneW + 'px'
      $('musicSections').innerHTML = ''; $('musicWave').innerHTML = ''
      let layer = mainLane.querySelector('.audio-main-layer')
      if (!layer) { layer = document.createElement('div'); layer.className = 'audio-main-layer'; mainLane.appendChild(layer) }
      layer.innerHTML = audioPlan.a1.length
        ? audioPlan.a1.map(c => {
          const w = Math.max(10, (c.to - c.from) * PX_PER_SEC - 1)
          return `<div class="a-clip trk1 manual${a1On ? '' : ' muted'}" data-id="${c.id}" data-src="${c.key || ''}" style="left:${c.from * PX_PER_SEC}px;width:${w}px;" title="${clipTitle(c, '——可左右拖动调整位置，点右上角×删除'.concat(c.key ? '；舞蹈块被挪动时它会跟着挪' : '')+'')}"><div class="a-wave">${clipWaveHtml(c, w)}</div><span class="a-label">${c.key ? '🔗 ' + (c.si + 1) + '号 · ' : ''}${songOfClip(c)} · ${c.bpm}BPM</span><span class="a-del" data-id="${c.id}" title="从音乐轨删除">×</span></div>`
        }).join('')
        : `<div class="a-empty-zone"><span class="aez-plus">＋</span><span>拖入音乐：选择器里的选区，或参考轨里的舞蹈片段</span></div>`
    }
    // ---- 参考轨：按机器人分轨，不合并 ----
    const rows = $('a2Rows')
    if (rows) {
      const body = a2Folded ? '' : audioPlan.a2.map((segs, si) => {
        const color = robotColor(si)
        const clips = segs.map(sg => {
          const w = Math.max(10, (sg.to - sg.from) * PX_PER_SEC - 2)
          return `<div class="a-clip trk2${a2On.has(slots[sg.si].n) ? '' : ' muted'}" draggable="true" data-src="${sg.key}" data-si="${sg.si}" data-bi="${sg.bi}" data-ci="${sg.ci}" style="left:${sg.from * PX_PER_SEC}px;width:${w}px;background:${color}26;border-color:${color};" title="${clipTitle({ kind: 'ref', ...sg })}——舞蹈自带音乐，只读、不能在这里修改（要改请到舞蹈编排里改）；拖到音乐轨会复制一份成为自己的片段，可自由拖动、删除，并跟着这个舞蹈块的挪动一起走">${songOfClip(sg)} · ${sg.bpm}BPM</div>`
        }).join('')
        return `<div class="track-row a2-row"><div class="track-label a2-label">${slots[si].n}<span class="robot-color-dot" style="background:${color}" title="${slots[si].n}的标记色，跟下面机器人轨道、队形缩略图里的圆点对应"></span><button type="button" class="aud-toggle${a2On.has(slots[si].n) ? ' on' : ''}" data-track="A2" data-n="${slots[si].n}" title="${slots[si].n}的舞蹈音乐（只读）：静音 / 输出到现场，默认静音">${a2On.has(slots[si].n) ? '🔊' : '🔇'}</button></div><div class="track-lane a2-lane" data-slot="${si}" style="width:${laneW}px;height:32px;">${clips}</div></div>`
      }).join('')
      rows.innerHTML = body
    }
    const l1 = el.querySelector('#programMusicRow .music-ref-label')
    if (l1) l1.innerHTML = `<span>音乐轨</span><span class="aud-btns"><button type="button" class="aud-fold" title="${a2Folded ? '展开各机器人的舞蹈音乐参考轨（参考轨）' : '收起参考轨'}">${a2Folded ? '▸参考' : '▾参考'}</button><button type="button" class="aud-toggle${a1On ? ' on' : ''}" data-track="A1" title="音乐轨：${a1On ? '当前输出到现场，点击静音' : '当前静音，点击输出到现场'}">${a1On ? '🔊' : '🔇'}</button></span>`
  }
  {
    // 音轨的"输出/静音"开关、参考轨 收起/展开、音乐轨 片段的 ×
    el.addEventListener('click', (e) => {
      const t = e.target.closest('.aud-toggle')
      if (t) {
        const k = t.getAttribute('data-track')
        if (k === 'A1') a1On = !a1On
        else { const n = t.getAttribute('data-n'); if (a2On.has(n)) a2On.delete(n); else a2On.add(n) }
        renderAudioSection(); return
      }
      if (e.target.closest('.aud-fold')) { a2Folded = !a2Folded; renderAudioSection(); return }
      const del = e.target.closest('.a-del')
      if (del) { deleteA1Clip(+del.getAttribute('data-id')); return }
    })
    // 拖入音乐轨：来源是选择器的选区/段落（application/x-audio-clip）或参考轨里的舞蹈片段（application/x-audio-ref）
    const laneA1 = $('musicLaneP')
    laneA1.addEventListener('dragover', (e) => {
      const types = Array.from(e.dataTransfer?.types || [])
      if (!types.includes('application/x-audio-clip') && !types.includes('application/x-audio-ref')) return
      e.preventDefault(); laneA1.classList.add('dragover')
    })
    laneA1.addEventListener('dragleave', () => laneA1.classList.remove('dragover'))
    laneA1.addEventListener('drop', (e) => {
      laneA1.classList.remove('dragover')
      const clipRaw = e.dataTransfer.getData('application/x-audio-clip')
      const refRaw = e.dataTransfer.getData('application/x-audio-ref')
      if (!clipRaw && !refRaw) return
      e.preventDefault()
      if (clipRaw) {
        const c = JSON.parse(clipRaw)
        const x = e.clientX - laneA1.getBoundingClientRect().left
        addManualClip(c.musicIndex, c.srcStart, c.srcEnd, x / PX_PER_SEC)
      } else {
        const r = JSON.parse(refRaw)
        const x = e.clientX - laneA1.getBoundingClientRect().left
        copyRefToMusicTrack(r.si, r.bi, r.ci, x / PX_PER_SEC)
      }
    })
    // 参考轨 片段可拖（HTML5 拖拽）
    el.addEventListener('dragstart', (e) => {
      const clip = e.target.closest && e.target.closest('.a-clip.trk2')
      if (!clip) return
      e.dataTransfer.setData('application/x-audio-ref', JSON.stringify({ si: +clip.getAttribute('data-si'), bi: +clip.getAttribute('data-bi'), ci: +clip.getAttribute('data-ci') }))
      e.dataTransfer.effectAllowed = 'copy'
    })
    // 音乐轨里的片段在轨道上左右拖动
    laneA1.addEventListener('pointerdown', (e) => {
      const clip = e.target.closest('.a-clip.manual')
      if (!clip || e.target.closest('.a-del')) return
      const id = +clip.getAttribute('data-id')
      const c = audioPlan.a1.find(x => x.id === id)
      if (!c) return
      const startX = e.clientX, startLeft = c.from * PX_PER_SEC
      let moved = false
      clip.setPointerCapture(e.pointerId)
      const move = (ev) => {
        if (Math.abs(ev.clientX - startX) > 3) moved = true
        const left = Math.max(0, startLeft + ev.clientX - startX)
        clip.style.left = left + 'px'
        clip.classList.toggle('nofit', !!clashInTrack(left / PX_PER_SEC, c.to - c.from, id))
      }
      const up = (ev) => {
        clip.removeEventListener('pointermove', move); clip.removeEventListener('pointerup', up)
        try { clip.releasePointerCapture(ev.pointerId) } catch (_) {}
        if (!moved) return
        const desired = Math.max(0, startLeft + ev.clientX - startX) / PX_PER_SEC
        const item = audioA1.find(x => x.id === id)
        const hit = clashInTrack(desired, c.to - c.from, id)
        if (hit) toast('这个位置放不下：与「' + songOfClip(hit) + '」重叠，已回到原位')
        else if (item) item.manual.from = desired
        renderAudioSection()
      }
      clip.addEventListener('pointermove', move); clip.addEventListener('pointerup', up)
    })
    // 选择器里的选区/段落可以拖进音乐轨
    const chipDrag = $('selDragChip')
    if (chipDrag) chipDrag.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('application/x-audio-clip', JSON.stringify({ musicIndex: musicIdx, srcStart: trim.start, srcEnd: trim.end }))
      e.dataTransfer.effectAllowed = 'copy'
    })
    // 舞蹈块 ⇄ 参考轨片段 ⇄ 跟随它的音乐轨片段的悬停联动：同一个舞蹈块的相关元素一起高亮。
    const hlClear = () => el.querySelectorAll('.a-clip.hl, .track-block.link-hl').forEach(x => x.classList.remove('hl', 'link-hl'))
    el.addEventListener('mouseover', (e) => {
      const blk = e.target.closest('#trackRows .track-block[data-role="dance"]')
      const clip = e.target.closest('.a-clip')
      hlClear()
      let key = null
      if (blk) key = blk.getAttribute('data-slot') + ':' + blk.getAttribute('data-blockidx')
      else if (clip) key = clip.getAttribute('data-src') || null
      if (!key) return
      el.querySelectorAll('.a-clip').forEach(c => { if (c.getAttribute('data-src') === key) c.classList.add('hl') })
      const [s, bIdx] = key.split(':')
      el.querySelector(`#trackRows .track-block[data-slot="${s}"][data-blockidx="${bIdx}"]`)?.classList.add('link-hl')
    })
    el.addEventListener('mouseleave', hlClear)
  }

  function fmt(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') }
  function parseTime(str) { const parts = String(str).split(':'); const m = +parts[0] || 0, s = +parts[1] || 0; return m * 60 + s }

  // ---- 灯光指令轨：图钉式的触发点，跟队形变换条同一把时间尺；是否接入声光控制系统只影响
  // "目标场景"这个字段要不要显示，没接也能先把提示编排出来。----
  let lightCues = []
  let lightConsoleLinked = false
  let lightSeq = 1
  function renderLightRow() {
    const labelWrap = el.querySelector('#lightRowWrap .light-row-label')
    if (labelWrap) {
      labelWrap.innerHTML = `<span>灯光</span><span class="light-row-btns">
        <button type="button" class="cue-mark-add-btn" id="lightAddBtn" title="在播放头位置新增一条灯光提示">＋</button>
        <button type="button" class="light-link-toggle${lightConsoleLinked ? ' on' : ''}" id="lightLinkBtn" title="${lightConsoleLinked ? '已接入声光控制系统：每条提示可以填目标场景编号，对上外部控台（如 QLC+）里的实际场景；点击可改回未接入' : '未接入声光控制系统：这条轨道只是给自己留计划用的备忘条，不会真的触发任何设备；点击标记为已接入'}">${lightConsoleLinked ? '🔗 已接入' : '未接入'}</button>
      </span>`
      labelWrap.querySelector('#lightAddBtn').addEventListener('click', () => addLightCue(playheadSec))
      labelWrap.querySelector('#lightLinkBtn').addEventListener('click', () => { lightConsoleLinked = !lightConsoleLinked; renderLightRow() })
    }
    const wrap = $('lightRow')
    if (!wrap) return
    wrap.style.width = laneWidthPx() + 'px'
    if (!lightCues.length) {
      wrap.innerHTML = `<span class="cue-empty-hint light-empty-hint">还没有灯光提示，点左侧「＋」在播放头位置新增一条${lightConsoleLinked ? '' : '（未接入声光控制系统，仅作编排计划参考）'}</span>`
      return
    }
    wrap.innerHTML = lightCues.map(c => {
      const tip = `「${c.name}」· ${fmt(c.t)} 起，渐变 ${c.fade}s${lightConsoleLinked && c.sceneId ? ' · 目标场景 ' + c.sceneId : ''}${c.note ? ' · ' + c.note : ''} —— 单击编辑，按住拖动调整时间点`
      return `<div class="light-cue" style="left:${c.t * PX_PER_SEC}px;" data-id="${c.id}" title="${tip}">
        <button type="button" class="light-cue-del" data-del="${c.id}" title="删除「${c.name}」">×</button>
        <span class="light-cue-dot" style="background:${c.color}"></span>
        <span class="light-cue-name">${c.name}</span>
      </div>`
    }).join('')
    wrap.querySelectorAll('.light-cue').forEach(elm => bindLightCueDrag(elm, +elm.getAttribute('data-id')))
    wrap.querySelectorAll('.light-cue-del').forEach(btn => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); deleteLightCue(+btn.getAttribute('data-del')) })
    })
  }
  function addLightCue(t) {
    const id = lightSeq++
    lightCues.push({ id, t: Math.max(0, Math.min(totalTrackDur(), t || 0)), name: '提示' + id, color: LIGHT_COLORS[(id - 1) % LIGHT_COLORS.length], fade: 1, note: '', sceneId: '' })
    lightCues.sort((a, b) => a.t - b.t)
    renderLightRow()
    openLightCueModal(id)
    toast('已在 ' + fmt(t || 0) + ' 新增一条灯光提示')
  }
  function deleteLightCue(id) {
    const c = lightCues.find(x => x.id === id)
    lightCues = lightCues.filter(x => x.id !== id)
    renderLightRow()
    if (c) toast('已删除「' + c.name + '」')
  }
  function bindLightCueDrag(elm, id) {
    let dragging = false, moved = false, startX = 0, startT = 0
    elm.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.light-cue-del')) return
      const c = lightCues.find(x => x.id === id)
      if (!c) return
      startT = c.t; startX = e.clientX; dragging = true; moved = false
      elm.classList.add('dragging')
      elm.setPointerCapture(e.pointerId)
    })
    elm.addEventListener('pointermove', (e) => {
      if (!dragging) return
      if (Math.abs(e.clientX - startX) > 3) moved = true
      const c = lightCues.find(x => x.id === id)
      if (!c) return
      c.t = Math.max(0, Math.min(totalTrackDur(), startT + (e.clientX - startX) / PX_PER_SEC))
      elm.style.left = c.t * PX_PER_SEC + 'px'
    })
    const finish = (e) => {
      if (!dragging) return
      dragging = false
      elm.classList.remove('dragging')
      try { elm.releasePointerCapture(e.pointerId) } catch (_) {}
      if (moved) lightCues.sort((a, b) => a.t - b.t)
      renderLightRow()
    }
    elm.addEventListener('pointerup', finish)
    elm.addEventListener('pointercancel', finish)
    elm.addEventListener('click', (e) => {
      if (moved || e.target.closest('.light-cue-del')) return
      openLightCueModal(id)
    })
  }
  function openLightCueModal(id) {
    const c = lightCues.find(x => x.id === id)
    if (!c) return
    lightForm.value = { id: c.id, name: c.name, color: c.color, fade: c.fade, note: c.note, sceneId: c.sceneId, linked: lightConsoleLinked }
    showLightModal.value = true
  }
  function confirmLightCueModal() {
    const c = lightCues.find(x => x.id === lightForm.value.id)
    if (c) {
      c.name = lightForm.value.name.trim() || c.name
      c.color = lightForm.value.color
      c.fade = Math.max(0, Number(lightForm.value.fade) || 0)
      c.note = lightForm.value.note.trim()
      c.sceneId = lightForm.value.sceneId.trim()
    }
    showLightModal.value = false
    renderLightRow()
  }
  function cancelLightCueModal() { showLightModal.value = false }
  function deleteLightCueFromModal() {
    if (lightForm.value.id != null) deleteLightCue(lightForm.value.id)
    showLightModal.value = false
  }
  el.__confirmLightCueModal = confirmLightCueModal
  el.__cancelLightCueModal = cancelLightCueModal
  el.__deleteLightCueFromModal = deleteLightCueFromModal

  function renderChips() {
    const secs = musicOptions[musicIdx].sections
    $('sectionChips').innerHTML = secs.map((s, i) => {
      const inRange = selRange && i >= selRange.i0 && i <= selRange.i1
      return `<button type="button" class="sectionchip ${inRange ? 'in-range' : ''}" data-i="${i}" draggable="true" title="点击选中；拖到指令轨道的音乐轨可直接放进去">${s.name}</button>`
    }).join('')
    $('sectionChips').querySelectorAll('.sectionchip').forEach(btn => {
      btn.addEventListener('dragstart', (e) => {
        const sec = musicOptions[musicIdx].sections[+btn.getAttribute('data-i')]
        e.dataTransfer.setData('application/x-audio-clip', JSON.stringify({ musicIndex: musicIdx, srcStart: sec.start, srcEnd: sec.end }))
        e.dataTransfer.effectAllowed = 'copy'
      })
      btn.addEventListener('click', (e) => {
        const i = +btn.getAttribute('data-i')
        const secs2 = musicOptions[musicIdx].sections
        if (e.shiftKey) {
          const i0 = Math.min(lastClickedIdx, i), i1 = Math.max(lastClickedIdx, i)
          selRange = { i0, i1 }
          trim.start = secs2[i0].start; trim.end = secs2[i1].end; trim.locked = true
          const label = i0 === i1 ? secs2[i0].name : `${secs2[i0].name} → ${secs2[i1].name}（连续 ${i1 - i0 + 1} 段）`
          $('selHint').textContent = '已锁定：' + label
        } else {
          selRange = { i0: i, i1: i }
          trim.start = secs2[i].start; trim.end = secs2[i].end; trim.locked = true
          lastClickedIdx = i
          $('selHint').textContent = '已锁定：' + secs2[i].name + '（Shift+点击可扩展区间）'
        }
        syncMusicAll(); renderChips()
      })
    })
  }
  $('unlockBtn').addEventListener('click', () => {
    trim.locked = false; selRange = null
    $('selHint').textContent = '点击段落选中；Shift+点击扩展区间'
    syncMusicAll(); renderChips()
  })
  $('toggleMusicEditBtn').addEventListener('click', () => {
    const wrap = $('musicEditWrap')
    const collapsed = wrap.style.display === 'none'
    wrap.style.display = collapsed ? '' : 'none'
    $('toggleMusicEditBtn').textContent = collapsed ? '收起 ▲' : '展开 ▼'
  })
  function setNoMusicMode(on) {
    noMusicMode = on
    $('manualBpmField').style.display = on ? '' : 'none'
    $('musicWaveformBlockP').style.display = on ? 'none' : ''
    $('segmentTemplateBlock').style.display = on ? 'none' : ''
    $('noMusicHint').style.display = on ? '' : 'none'
    if (on) { trim.locked = false; if (trim.end - trim.start < 4) trim.end = trim.start + 20 }
  }
  $('manualBpmInput').addEventListener('change', e => {
    manualBpm = Math.max(40, Math.min(240, +e.target.value || 120))
    e.target.value = manualBpm
    syncMusicAll()
  })
  // 这条音乐参考现在是"缩放对齐指令轨道"的只读参考（不再是可拖拽调整选段的那条，调整选段在
  // 节目信息面板里做），画的是从 trim.start 开始、长度等于 totalTrackDur() 的这一截全曲切片，
  // 跟下面的指令轨道共用同一把以 totalTrackDur() 为满宽的尺子，滚动/缩放指令轨道时刻度天然对得上。
  function renderMusicSections() { renderAudioSection() } // 音乐参考行现在是音乐轨，内容由音频区统一渲染
  function renderWave() {}
  // 方式一：全曲波形+裁剪窗口——跟舞蹈编排工作台"音乐轨道·全曲选择器"是同一套，展示整首歌
  // （不像上面 renderMusicSections/renderWave 那样只截取跟指令轨道对齐的窗口），拖拽裁剪窗口
  // 或两端手柄改 trim，效果跟方式二（下面的开始/结束时间输入框）完全等价、互相同步。
  function renderMusicSectionsOverview() {
    if (noMusicMode) { $('musicSectionsOverview').innerHTML = ''; return }
    const m = musicOptions[musicIdx]
    $('musicSectionsOverview').innerHTML = m.sections.map(s => `<div style="width:${(s.end - s.start) / m.duration * 100}%;">${s.name}</div>`).join('')
  }
  function renderWaveOverview() {
    if (noMusicMode) { $('musicWaveOverview').innerHTML = Array.from({ length: 40 }).map(() => `<div class="wb" style="height:6px; opacity:.25;"></div>`).join(''); return }
    $('musicWaveOverview').innerHTML = musicOptions[musicIdx].wave.map(h => `<div class="wb" style="height:${h}px"></div>`).join('')
  }
  function renderTrimOverview() {
    const m = musicOptions[musicIdx]
    const sp = trim.start / m.duration * 100, ep = trim.end / m.duration * 100
    $('maskLeftP').style.width = sp + '%'
    $('maskRightP').style.width = (100 - ep) + '%'
    $('trimWindowP').style.left = sp + '%'
    $('trimWindowP').style.right = (100 - ep) + '%'
    $('handleStartP').style.left = sp + '%'
    $('handleEndP').style.left = ep + '%'
    $('handleStartP').classList.toggle('locked', trim.locked)
    $('handleEndP').classList.toggle('locked', trim.locked)
    $('trimTimeStartP').style.left = sp + '%'
    $('trimTimeEndP').style.left = ep + '%'
    $('trimTimeStartP').textContent = fmt(trim.start)
    $('trimTimeEndP').textContent = fmt(trim.end)
  }
  function bindTrimHandleP(elm, isStart) {
    let dragging = false
    elm.addEventListener('pointerdown', e => {
      if (trim.locked) { trim.locked = false; selRange = { i0: -1, i1: -1 }; renderChips() }
      dragging = true; elm.setPointerCapture(e.pointerId)
    })
    elm.addEventListener('pointermove', e => {
      if (!dragging) return
      const r = $('musicLaneP2').getBoundingClientRect()
      const pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
      const t = pct * musicOptions[musicIdx].duration
      if (isStart) trim.start = Math.max(0, Math.min(t, trim.end - 2))
      else trim.end = Math.min(musicOptions[musicIdx].duration, Math.max(t, trim.start + 2))
      syncMusicAll()
    })
    elm.addEventListener('pointerup', e => { dragging = false; try { elm.releasePointerCapture(e.pointerId) } catch (_) {} })
  }
  bindTrimHandleP($('handleStartP'), true)
  bindTrimHandleP($('handleEndP'), false)
  function bindTrimWindowDragP(elm) {
    let dragging = false, startX = 0, startTrimStart = 0, startTrimEnd = 0
    elm.addEventListener('pointerdown', e => {
      if (trim.locked) { trim.locked = false; selRange = { i0: -1, i1: -1 }; renderChips() }
      dragging = true; elm.setPointerCapture(e.pointerId)
      startX = e.clientX; startTrimStart = trim.start; startTrimEnd = trim.end
      e.stopPropagation()
    })
    elm.addEventListener('pointermove', e => {
      if (!dragging) return
      const r = $('musicLaneP2').getBoundingClientRect()
      const maxDur = musicOptions[musicIdx].duration
      const dt = (e.clientX - startX) / r.width * maxDur
      const dur = startTrimEnd - startTrimStart
      let ns = startTrimStart + dt, ne = startTrimEnd + dt
      if (ns < 0) { ns = 0; ne = dur }
      if (ne > maxDur) { ne = maxDur; ns = maxDur - dur }
      trim.start = ns; trim.end = ne
      syncMusicAll()
    })
    elm.addEventListener('pointerup', e => { dragging = false; try { elm.releasePointerCapture(e.pointerId) } catch (_) {} })
  }
  bindTrimWindowDragP($('trimWindowP'))

  // trim 变了（不管是选段变了还是指令轨道总时长变了）都要重画这条缩放参考，名字沿用 renderTrim
  // 是因为调用方（syncMusicAll/rebuildMusicView）已经在用这个名字，没必要跟着改一圈。
  function renderTrim() {
    renderMusicSections()
    renderWave()
    renderMusicSectionsOverview()
    renderWaveOverview()
    renderTrimOverview()
  }
  function syncMusicAll() {
    $('startInput').value = fmt(trim.start)
    $('endInput').value = fmt(trim.end)
    $('startInput').disabled = trim.locked
    $('endInput').disabled = trim.locked
    const note = $('musicLockNote')
    note.className = 'locknote' + (trim.locked ? ' on' : '')
    note.textContent = trim.locked ? '● 已锁定为所选连续段落模板边界，点「解锁·自由选择」可自由拖拽' : '○ 自由选择模式，可拖拽音乐轨道两端手柄、直接输入时间，或点选段落模板'
    renderTrim()
  }
  function rebuildMusicView() { renderMusicSections(); renderWave(); renderTrim() }
  musicSel.addEventListener('change', () => {
    if (musicSel.value === NO_MUSIC_VALUE) { setNoMusicMode(true); syncMusicAll(); return }
    setNoMusicMode(false)
    musicIdx = +musicSel.value
    const firstSec = musicOptions[musicIdx].sections[0]
    trim = { start: firstSec.start, end: firstSec.end, locked: true }
    lastClickedIdx = 0; selRange = { i0: 0, i1: 0 }
    $('selHint').textContent = '已默认锁定第一个段落：' + firstSec.name + '（可重新点选或解锁自由选择）'
    renderChips(); rebuildMusicView(); syncMusicAll()
  })
  $('startInput').addEventListener('change', e => { const v = parseTime(e.target.value); trim.start = Math.max(0, Math.min(v, trim.end - 2)); syncMusicAll() })
  $('endInput').addEventListener('change', e => { const v = parseTime(e.target.value); trim.end = Math.min(musicOptions[musicIdx].duration, Math.max(v, trim.start + 2)); syncMusicAll() })

  function niceStep(duration) {
    const target = 7, raw = duration / target
    const steps = [1, 2, 5, 10, 15, 20, 30, 60, 90, 120, 180, 300, 600]
    for (const s of steps) if (s >= raw) return s
    return steps[steps.length - 1]
  }
  function renderTimeRulerP() {
    const total = totalTrackDur()
    const step = niceStep(total)
    const minorStep = step / 5
    const laneW = laneWidthPx()
    let html = ''
    for (let t = 0; t <= total + 0.001; t += minorStep) {
      const px = t * PX_PER_SEC
      const isMajor = Math.abs(Math.round(t / step) * step - t) < minorStep / 2
      html += `<div class="ruler-tick${isMajor ? ' major' : ''}" style="left:${px}px;"></div>`
      if (isMajor) {
        let posStyle
        if (px < 4) posStyle = 'left:0; transform:none;'
        else if (px > laneW - 30) posStyle = `left:${px}px; transform:translateX(-100%);`
        else posStyle = `left:${px}px; transform:translateX(-50%);`
        html += `<span class="ruler-tclabel" style="${posStyle}">${fmt(t)}</span>`
      }
    }
    $('timeRulerP').innerHTML = html
    $('programTimelineWrap').style.setProperty('--tick-px', minorStep * PX_PER_SEC + 'px')
    $('timeRulerP').style.width = laneW + 'px'
    requestAnimationFrame(positionProgramPlayhead)
  }

  // ---- 舞蹈库 ----
  // 改成直接用 danceStore 的真实 dances（顶部已 import），不再是这页自己写死的一份 mock 数据——
  // 不然"＋新建舞蹈"/"✎ 编辑"改的东西旁边列表和舞蹈库首页 /dance 对不上。
  // 拖拽之外的补充入口：卡片上点"+"，弹出轨道列表，点哪条轨道就把这段舞蹈追加到哪条轨道末尾——
  // 跟拖拽落到 track-lane 走的是同一段追加逻辑（见 bindTrackBlocks 里的 drop 处理）。
  let addMenuForIdx = null
  function appendDanceToSlot(danceIdx, slotIdx) {
    const d = dances[danceIdx]
    if (!d || !slots[slotIdx]) return
    slots[slotIdx].blocks.push({ name: d.name, danceId: d.id, start: slotDur(slots[slotIdx]) })
    activeSlot = slotIdx; renderSlots()
    renderPreviewGrid()
    renderTrackRows()
    toast(`已将「${d.name}」追加到 ${slots[slotIdx].n}`)
  }
  function renderDanceLib() {
    const q = ($('danceSearch').value || '').trim()
    const durRange = $('danceDurFilter').value
    const stage = $('danceStatusFilter').value
    let lo = 0, hi = 999
    if (durRange) { const parts = durRange.split('-'); lo = +parts[0]; hi = +parts[1] }
    // 状态按当前节目各号位机型判断；还没有号位时按舞蹈已有结果的全部机型。
    const models = slots.length ? slots.map(s => s.model) : undefined
    const rows = dances.map((d, i) => ({ d, i })).filter(({ d }) => danceMatchesStatus(d, stage, models) && (!q || d.name.includes(q) || (d.music || '').includes(q)) && d.duration >= lo && d.duration <= hi)
    $('danceLibList').innerHTML = rows.map(({ d, i }) => {
      const a = danceAvailability(d, models)
      const tip = a.results.length ? '可用结果：' + a.results.map(r => resultLabel(r)).join('；') : a.label
      return `
      <div class="dancecard" draggable="true" data-i="${i}">
        <div class="dc-head">
          <div class="dname" title="${d.name}">${d.name}</div>
          <span class="dc-dur">${(Number(d.duration) || 0).toFixed(1)}s</span>
          <span class="dc-grip" title="拖动到左侧机器人轨道">⠿</span>
        </div>
        <div class="dc-kv">
          <span class="dc-k">状态</span>
          <span class="dc-v"><button type="button" class="dc-status status-badge plain tone-${a.tone}" data-statusfilter="${a.tone === 'multi' ? 'multi' : a.stage}" title="${tip}（点击按此状态筛选）">${a.label}</button></span>
          <span class="dc-k">音乐</span>
          <span class="dc-v"><span class="dc-music" title="${d.music || '无音乐'}">${d.music || '无音乐'}</span>${danceClips(d).length > 1 ? '<span class="dc-tag">串烧 ' + danceClips(d).length + ' 段</span>' : ''}</span>
        </div>
        <div class="dc-row">
          <span class="dc-foot">${d.creator || '—'}${d.time ? ' · ' + d.time : ''}</span>
          <div class="dc-icons">
            <button type="button" class="dc-icon" data-preview="${i}" title="预览" aria-label="预览"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5c5 0 8.6 4.3 9.7 6.4a1.3 1.3 0 0 1 0 1.2C20.6 14.7 17 19 12 19s-8.6-4.3-9.7-6.4a1.3 1.3 0 0 1 0-1.2C3.4 9.3 7 5 12 5Zm0 3.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/></svg></button>
            <!-- 编辑入口暂时隐藏：data-edit 处理逻辑保留，恢复时放回这个按钮即可 -->
            <button type="button" style="display:none" class="dc-icon" data-edit="${i}" ${canEditDance(d) ? 'title="编辑" aria-label="编辑"' : 'disabled title="没有编辑权限" aria-label="编辑"'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17.2V20h2.8l9.9-9.9-2.8-2.8L4 17.2Zm15.7-9.4a1 1 0 0 0 0-1.4l-2.1-2.1a1 1 0 0 0-1.4 0l-1.6 1.6 2.8 2.8 2.3-.9Z"/></svg></button>
            <button type="button" class="dc-icon track-add-btn" data-addmenu="${i}" title="加入轨道" aria-label="加入轨道"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z"/></svg></button>
          </div>
        </div>
        ${addMenuForIdx === i ? `<div class="track-add-menu">
          ${slots.map((s, si) => `<button type="button" class="track-add-item" data-addslot="${si}">${s.n}</button>`).join('') || '<span class="panel-note">暂无机器人轨道，先在「节目信息」里设置机器人数量</span>'}
        </div>` : ''}
      </div>`
    }).join('') || '<p class="panel-note">没有匹配的舞蹈</p>'
    $('danceLibList').querySelectorAll('[data-statusfilter]').forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation()
      $('danceStatusFilter').value = btn.getAttribute('data-statusfilter')
      renderDanceLib()
    }))
    $('danceLibList').querySelectorAll('.dancecard').forEach(card => {
      card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', card.getAttribute('data-i')) })
    })
    $('danceLibList').querySelectorAll('[data-preview]').forEach(btn => btn.addEventListener('click', () => {
      const idx = +btn.getAttribute('data-preview')
      if (dances[idx]) openDancePreview(dances[idx].name)
    }))
    $('danceLibList').querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const idx = +btn.getAttribute('data-edit')
      const d = dances[idx]
      if (d && canEditDance(d)) nestedEditDanceId.value = d.id
    }))
    $('danceLibList').querySelectorAll('[data-addmenu]').forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const idx = +btn.getAttribute('data-addmenu')
      addMenuForIdx = addMenuForIdx === idx ? null : idx
      renderDanceLib()
    }))
    $('danceLibList').querySelectorAll('[data-addslot]').forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const slotIdx = +btn.getAttribute('data-addslot')
      appendDanceToSlot(addMenuForIdx, slotIdx)
      addMenuForIdx = null
      renderDanceLib()
    }))
  }
  renderDanceLib()
  cleanupFns.push(watch([executionResults, dances], () => { renderDanceLib(); renderTrackRows() }, { deep: true }))
  $('danceSearch').addEventListener('input', renderDanceLib)
  $('danceDurFilter').addEventListener('change', renderDanceLib)
  $('danceStatusFilter').addEventListener('change', renderDanceLib)
  // 嵌套编辑覆盖层关掉之后（新建/编辑保存完退出），刷新舞蹈库列表（名称/时长/状态可能变了）和
  // 轨道块（没手动调过时长的块要跟着新时长联动）。
  watch(nestedEditDanceId, (val, old) => {
    if (!val && old) { renderDanceLib(); renderTrackRows(); renderPreviewGrid(); renderSlots() }
  })

  // 进度条(stagestrip)跟下面这排 tab 按钮显示的是同一件事，留一份就够了——这里改成直接点 tab。
  function switchToTab(name) {
    el.querySelector(`[data-tabs="pb"] [data-tab-target="${name}"]`).click()
  }
  $$('[data-tabs="pb"] .tab').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return
      const target = btn.getAttribute('data-tab-target')
      $$('[data-tabs="pb"] .tab').forEach(b => b.classList.toggle('active', b === btn))
      $$('[data-tabpanel-scope="pb"]').forEach(p => p.classList.toggle('active', p.getAttribute('data-tabpanel') === target))
      if (target === 'track') {
        requestAnimationFrame(() => {
          renderTimeRulerP()
          syncTransport()
        })
      } else if (target === 'access') {
        requestAnimationFrame(() => { accessCam.focusStage(); renderAccessMap() })
      }
    })
  })
  // 节目信息 / 舞蹈库这两个右侧分页，跟上面①②是同一套 tab 切换逻辑，只是换了个 scope。
  $$('[data-tabs="pbr"] .tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab-target')
      $$('[data-tabs="pbr"] .tab').forEach(b => b.classList.toggle('active', b === btn))
      $$('[data-tabpanel-scope="pbr"]').forEach(p => p.classList.toggle('active', p.getAttribute('data-tabpanel') === target))
    })
  })

  // 单独一支舞蹈的预览：切到「② 指令轨道铺设与效果预览」时，对应位号的窗口已经在播放，这里只需要把焦点带过去
  function previewDance(i, skipTabSwitch) {
    if (!skipTabSwitch) switchToTab('track')
  }

  let previewGridStops = []
  function renderPreviewGrid() {
    previewGridStops.forEach(fn => fn && fn())
    previewGridStops = []
    $('previewCountTag').textContent = slots.length
    $('previewGrid').innerHTML = slots.map((s, i) => `
      <div class="pcell"><canvas id="pcellCanvas${i}" style="width:100%;height:100%;"></canvas><span class="plabel">${s.n} · ${firstDanceName(s) || '未分配'}${s.blocks.length > 1 ? ` 等${s.blocks.length}段` : ''}</span></div>`).join('')
    slots.forEach((s, i) => {
      const stop = startSkeletonPreview($('pcellCanvas' + i), { color: '#0f9c8e' })
      previewGridStops.push(stop)
    })
  }
  cleanupFns.push(() => previewGridStops.forEach(fn => fn && fn()))

  // ---- 三个预览窗口（俯视图/动作格子网格/合成预览）合到同一块屏幕里，顶部 tab 切换——
  // 跟舞蹈编排页"编排预览/重定向/仿真"那套 ≡ 图标加入分屏对比是同一个逻辑：点文字＝单独查看，
  // 点 ≡ ＝加入/移出组合视图（>=2 个才会真正切成组合布局）。动作格子网格本身就是个网格，跟别的
  // 挤在同一个格子里太挤，所以它在组合视图里始终单独占一整行；另外两个（合成预览/俯视图）共享
  // 上面那一行，合成预览固定在左。
  let previewSections = { combined: $('formationSkelSection'), formation: $('stagePreviewSection'), grid: $('previewGridSection') }
  let focusedPreview = 'combined'
  let comboSet = new Set()
  function layoutPreviews() {
    const combo = comboSet.size >= 2
    $('previewSingleSlot').style.display = combo ? 'none' : ''
    $('previewComboWrap').style.display = combo ? '' : 'none'
    Object.values(previewSections).forEach(s => { s.style.display = 'none' })
    if (!combo) {
      previewSections[focusedPreview].style.display = ''
      $('previewSingleSlot').appendChild(previewSections[focusedPreview])
    } else {
      const topKeys = ['combined', 'formation'].filter(k => comboSet.has(k))
      const hasGrid = comboSet.has('grid')
      $('previewComboTop').className = 'preview-combo-top n' + topKeys.length
      $('previewComboTop').style.display = topKeys.length ? '' : 'none'
      topKeys.forEach(k => { previewSections[k].style.display = ''; $('previewComboTop').appendChild(previewSections[k]) })
      $('previewComboBottom').style.display = hasGrid ? '' : 'none'
      if (hasGrid) { previewSections.grid.style.display = ''; $('previewComboBottom').appendChild(previewSections.grid) }
    }
    requestAnimationFrame(fitPreviewMap)
    requestAnimationFrame(fitAllZoneZoom)
  }
  // 舞蹈库/轨道块里点"▶ 预览"，在这排标签里新开一个可关闭的标签页看这段舞蹈的骨架动画——跟
  // 舞蹈编排页"动作库→单独预览"是同一套逻辑，多出来的是这里的标签支持点✕关掉，不会因为翻了
  // 很多条舞蹈就一直堆着占地方（那边是"只增不减"，这里换成用完即关）。
  const danceLibColors = ['#2dd6c4', '#f5a623', '#9a7bff', '#ff6b9d', '#5ec8ff', '#ffcf5c', '#6bd97a', '#ff8a5b']
  let danceLibPreviews = [] // [{ key, name, color, section, stop }]
  function openDancePreview(name) {
    switchToTab('track')
    let p = danceLibPreviews.find(x => x.name === name)
    if (!p) {
      const key = 'dance:' + name
      const section = document.createElement('div')
      section.className = 'preview-section'
      section.style.display = 'none'
      const wrap = document.createElement('div')
      wrap.className = 'formation-skel-wrap'
      const canvas = document.createElement('canvas')
      wrap.appendChild(canvas)
      section.appendChild(wrap)
      el.appendChild(section)
      const color = danceLibColors[danceLibPreviews.length % danceLibColors.length]
      const stop = startSkeletonPreview(canvas, { color })
      p = { key, name, color, section, stop }
      danceLibPreviews.push(p)
      previewSections[key] = section
    }
    focusedPreview = p.key
    renderPreviewTabbar()
  }
  function closeDancePreview(key) {
    const idx = danceLibPreviews.findIndex(p => p.key === key)
    if (idx < 0) return
    const p = danceLibPreviews[idx]
    if (p.stop) p.stop()
    p.section.remove()
    delete previewSections[key]
    danceLibPreviews.splice(idx, 1)
    if (focusedPreview === key) focusedPreview = 'combined'
    renderPreviewTabbar()
  }
  cleanupFns.push(() => danceLibPreviews.forEach(p => p.stop && p.stop()))
  function renderPreviewTabs() {
    const combo = comboSet.size >= 2
    $$('.ptab').forEach(btn => btn.classList.toggle('active', !combo && btn.getAttribute('data-key') === focusedPreview))
    $$('.ptab-combo').forEach(btn => btn.classList.toggle('on', comboSet.has(btn.getAttribute('data-key'))))
  }
  function renderPreviewTabbar() {
    const baseTabs = [
      { key: 'combined', label: '合成预览', combo: true },
      { key: 'formation', label: '队形俯视图', combo: true },
      { key: 'grid', label: '逐位预览', combo: true },
    ]
    const danceTabs = danceLibPreviews.map(p => ({ key: p.key, label: '舞蹈预览：' + p.name, combo: false, closable: true }))
    $('previewTabbar').innerHTML = [...baseTabs, ...danceTabs].map(t => `
      <button type="button" class="ptab" data-key="${t.key}">${t.label}</button>
      ${t.combo ? `<button type="button" class="ptab-combo" data-key="${t.key}" title="加入/移出组合视图">≡</button>` : ''}
      ${t.closable ? `<button type="button" class="ptab-close" data-key="${t.key}" title="关闭该预览">✕</button>` : ''}
    `).join('')
    $$('.ptab').forEach(btn => btn.addEventListener('click', () => {
      focusedPreview = btn.getAttribute('data-key')
      renderPreviewTabs(); layoutPreviews()
    }))
    $$('.ptab-combo').forEach(btn => btn.addEventListener('click', () => {
      const k = btn.getAttribute('data-key')
      if (comboSet.has(k)) comboSet.delete(k); else comboSet.add(k)
      renderPreviewTabs(); layoutPreviews()
    }))
    $$('.ptab-close').forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation()
      closeDancePreview(btn.getAttribute('data-key'))
    }))
    renderPreviewTabs(); layoutPreviews()
  }
  renderPreviewTabbar()

  ensureFormationPositions()
  renderStageDots()
  renderChips()
  rebuildMusicView()
  syncMusicAll()
  renderTrackRows()
  renderPreviewGrid()
  bindProgramTransport()
  syncTransport()
  // 指令轨道页现在是默认打开的页面，标尺/播放条要等布局完成后再排一遍宽度。
  requestAnimationFrame(() => { renderTimeRulerP(); syncTransport() })

  // 之前"选定音乐"/裁剪片段只是编排页里的临时展示状态（musicIdx/trim），保存节目时从没写回
  // 节目记录本身——节目库卡片、执行APP拿到的还是创建节目时随便填的旧 music 字段，跟这里编排页
  // 实际选的音乐对不上。这里把当前选中的音乐（含裁剪片段/节拍）落回 program.music* 字段，
  // 执行APP端"开始表演"要用同一段音乐同步播放，靠的就是这份数据。
  function saveProgram() {
    if (program.value) {
      // 旧草稿里可能带着以前在 Web 选的执行结果，保存时去掉，方案统一到 App 选择。
      program.value.slots = JSON.parse(JSON.stringify(slots, (k, v) => (k === 'executionResult' || k === 'sourceSnapshot') ? undefined : v))
      program.value.spaceRequirement = { ...programSpaceRequirement.value }
      delete program.value.executionReady
      delete program.value.executionNotice
      // 音频区：把音乐轨上的片段（含合并去重后的舞蹈音乐、手动音乐）整份落到节目记录上。music/musicClip 仍然
      // 写第一段，让还只认单段音乐的执行APP端不至于没有音乐（多片段的播放/混音是执行APP端的后续工作）。
      const plan = computeAudioPlan()
      program.value.audioClips = plan.a1.map(c => ({
        kind: c.kind, musicIndex: c.musicIndex, name: musicOptions[c.musicIndex].name, srcStart: +c.srcStart.toFixed(2), srcEnd: +c.srcEnd.toFixed(2),
        start: +c.from.toFixed(2), bpm: c.bpm, fromDance: c.origin || undefined, follows: !!c.key,
      }))
      program.value.audioOut = { music: a1On, reference: [...a2On] } // 打开了输出的音轨；没列出的都是静音（音乐轨默认输出，参考轨默认静音）
      // 灯光提示按时间点写回节目记录；linked=false 时 sceneId 是空的，不影响读取——没接控台的
      // 提示照样存下来，等以后接了控台再回来补场景编号。
      program.value.lightCues = lightCues.map(c => ({ t: +c.t.toFixed(2), name: c.name, color: c.color, fade: +c.fade.toFixed(2), note: c.note || undefined, sceneId: c.sceneId || undefined }))
      program.value.lightConsoleLinked = lightConsoleLinked
      const first = plan.a1[0]
      if (first) {
        const fm = musicOptions[first.musicIndex]
        program.value.music = fm.name
        program.value.musicClip = { noMusic: false, name: fm.name, start: first.srcStart, end: first.srcEnd, duration: +(first.srcEnd - first.srcStart).toFixed(1), bpm: first.bpm }
      } else {
        program.value.music = noMusicMode ? '不使用音乐（节拍参考 ' + manualBpm + 'BPM）' : '待定'
        program.value.musicClip = noMusicMode ? { noMusic: true, bpm: manualBpm } : undefined
      }
    }
    toast('节目已保存为草稿，正在跳转节目库列表 →')
    setTimeout(() => router.push('/programs'), 600)
  }
  el.__saveProgram = saveProgram
})

onBeforeUnmount(() => { cleanupFns.forEach(fn => fn()); cleanupFns = [] })
</script>

<template>
  <div ref="root" class="layout3">
    <!-- 主编辑区：跟舞蹈编排页一样，只有"主内容 + 右侧栏"两栏，节目信息挪到右边跟舞蹈库放一起了 -->
    <div class="panel">
      <div class="tabs workspace-tabbar" data-tabs="pb" :class="{ dimmed: inlineEdit }">
        <button class="tab active" data-tab-target="track">① 指令轨道铺设与效果预览</button>
        <button class="tab" data-tab-target="access" :disabled="!boundMap" :title="!boundMap ? '无地图模式：未绑定地图，不需要进退场路径编排' : ''">② 进退场路径编排</button>
        <div class="program-save-actions">
          <span class="program-status-badge">● 草稿</span>
          <button class="btn small primary" @click="root.__saveProgram && root.__saveProgram()">保存节目</button>
        </div>
      </div>

      <div class="tabpanel active" data-tabpanel-scope="pb" data-tabpanel="track">
        <!-- 整体效果预览原来是单独一个 tab，跟这里其实是"编辑 - 结果"同一件事，合并过来放在时间轴
             上方常驻显示——跟舞蹈编排页预览窗口常驻在时间轴上方是同一个道理，不用再切一次 tab 才能看。 -->
        <!-- 三个预览窗口放到同一块屏幕，顶部 tab 切换：点文字单独看，点 ≡ 加入组合视图（跟舞蹈
             编排页预览窗口的 ≡ 分屏对比是同一套逻辑）。动作格子网格本身就是个格子墙，组合视图里
             它始终单独占一整行，不跟另外两个挤在同一行。 -->
        <!-- 标签内容（含舞蹈库/轨道块"▶ 预览"新开的可关闭标签）完全由 renderPreviewTabbar() 动态生成。 -->
        <!-- 内联编辑态下人体预览要"贴在合成预览旁边"，不是随便飘在页面某个角落——外面套一层
             flex 行，左边这三个原样不动（照旧由 renderPreviewTabbar/layoutPreviews 摆弄内部），
             右边挂一个固定宽度的人体预览侧栏，只在 inlineEdit 时出现。 -->
        <div class="preview-with-side">
          <div class="preview-main">
            <div class="preview-tabbar" id="previewTabbar"></div>
            <!-- 预览屏幕：播放条像视频播放器一样叠在屏幕底部——播放/后退/前进居中，进度条在上、按钮在进度条下面。
                 时间放在右下角；不再单独占时间轴下面一行。 -->
            <div class="preview-screen">
              <div id="previewSingleSlot" class="preview-single-slot"></div>
              <div id="previewComboWrap" class="preview-combo-wrap" style="display:none;">
                <div id="previewComboTop" class="preview-combo-top"></div>
                <div id="previewComboBottom" class="preview-combo-bottom"></div>
              </div>
              <div class="screen-transport">
                <div class="transport-premiere" id="programTransport">
                  <div class="timeline-controls">
                    <button type="button" class="transport-skipbtn" id="programBackBtn" title="后退">|‹</button>
                    <button type="button" class="transport-playbtn" id="programPlayBtn" title="播放">▶</button>
                    <button type="button" class="transport-skipbtn" id="programForwardBtn" title="前进">›|</button>
                  </div>
                  <span class="transport-time" id="programTimeLbl">0:00/0:00</span>
                  <input type="range" id="programScrub" min="0" max="100" value="0">
                </div>
              </div>
            </div>
          </div>
          <div class="inline-preview-side" v-if="inlineEdit">
            <div class="inline-preview-head">
              <span class="badge accent">人体预览 · HUMAN FK</span>
              <span class="inline-preview-name">{{ inlineEditDance ? inlineEditDance.name : '' }}</span>
            </div>
            <canvas ref="inlinePreviewCanvas"></canvas>
          </div>
        </div>

        <!-- 下面三块是实际内容，平时被上面的 JS 搬进 single-slot 或 combo-top/bottom 里，自己不占地方。 -->
        <div id="formationSkelSection" class="preview-section" style="display:none;">
          <div class="formation-skel-wrap"><canvas id="formationSkelCanvas"></canvas></div>
        </div>
        <div id="stagePreviewSection" class="preview-section" style="display:none;">
          <div class="venue-map-viewport mini" id="stagePreviewViewport">
            <div class="venue-map-world" id="stagePreviewWorld">
              <template v-if="!boundMap">
                <div class="grid-lines world-grid"></div>
                <div class="zone zone-stand"></div>
                <div class="zone zone-ticket"></div>
                <span class="zone-label stand-label">看台</span>
                <span class="zone-label ticket-label">检票区</span>
              </template>
              <div class="stage-top mini" id="stagePreview">
                <div class="stage-rotate" id="stagePreviewRotate" :style="{ transform: boundMap ? `rotate(${boundMap.rotation || 0}deg)` : 'none' }">
                  <div class="zone-zoom" id="stagePreviewZoneZoom">
                    <MapZonesOverlay v-if="boundMap" :map="boundMap" :rotate="false" fit="contain" />
                    <div class="venue-shape-outline" id="venueShapePreview"></div>
                  </div>
                </div>
                <div class="grid-lines" v-if="!boundMap"></div>
                <span class="zone-label stage-label" v-if="!boundMap">舞台</span>
              </div>
            </div>
          </div>
        </div>
        <div id="previewGridSection" class="preview-section" style="display:none;">
          <div class="panel-title">全部位号动作预览（<span id="previewCountTag">5</span>）</div>
          <div class="previewgrid" id="previewGrid" style="margin-top:8px;"></div>
        </div>

        <!-- 音乐选择与编辑跟舞蹈编排工作台是同一套"编排"交互，套用同款布局：不放在右侧节目信息
             面板，改成这里的可折叠"音乐轨道·全曲选择器"，位置在预览区下方、指令轨道上方，默认收起。 -->
        <div id="fullSongOverviewBlock">
          <div class="lanehead lanehead-emphasis">
            <span class="track-label" style="width:auto;">音乐轨道 · 全曲选择器</span>
            <!-- 当前选区（歌曲 + 起止时间）：整块可以拖到下面指令轨道的音乐轨里，收起状态下也能用；
                 展开后各个段落标签（前奏/主歌…）同样可以直接拖进音乐轨。 -->
            <span class="sel-drag" id="selDragChip" draggable="true" title="拖到指令轨道的音乐轨，把当前选区作为一段音乐放进去"></span>
            <button type="button" class="btn small ghost" id="toggleMusicEditBtn" style="padding:3px 10px;">展开 ▼</button>
          </div>
          <div id="musicEditWrap" style="display:none; margin-top:8px;">
            <div class="field">
              <label>选定音乐</label>
              <select id="musicSel"></select>
            </div>
            <div class="field" id="manualBpmField" style="display:none;">
              <label>节拍参考 BPM（无音乐时手动指定）</label>
              <input type="number" id="manualBpmInput" value="120" min="40" max="240">
            </div>
            <!-- 方式一：在音乐片段（全曲波形）上手动拖拽选择区——跟舞蹈编排工作台同款的波形+裁剪窗口，
                 拖拽裁剪窗口整体平移，或拖拽两端手柄调整边界，都会跟方式二（下方精确时间输入）互相同步。 -->
            <div id="musicWaveformBlockP">
              <div class="music-lane" id="musicLaneP2">
                <div class="music-sections-overview" id="musicSectionsOverview"></div>
                <div class="music-wave" id="musicWaveOverview"></div>
                <div class="trim-mask" id="maskLeftP"></div>
                <div class="trim-mask right" id="maskRightP"></div>
                <div class="trim-window" id="trimWindowP"></div>
                <span class="trim-time start" id="trimTimeStartP">0:00</span>
                <span class="trim-time end" id="trimTimeEndP">0:00</span>
                <div class="trim-handle" id="handleStartP"></div>
                <div class="trim-handle" id="handleEndP"></div>
              </div>
            </div>
            <div id="segmentTemplateBlock">
              <div class="field" style="margin-top:10px;">
                <label>时间段模板</label>
                <div class="chiprow" id="sectionChips"></div>
                <div class="selhint" id="selHint">已锁定：前奏（Shift+点击可扩展区间）</div>
                <button type="button" class="btn small ghost" id="unlockBtn" style="width:100%; margin-top:8px;">解锁 · 自由选择</button>
              </div>
            </div>
            <p class="panel-note" id="noMusicHint" style="display:none;">可直接设置开始/结束时间，节拍按手动 BPM 生成。</p>
            <div class="rangerow">
              <div class="field"><label>开始时间</label><input type="text" id="startInput" value="0:00"></div>
              <div class="field"><label>结束时间</label><input type="text" id="endInput" value="0:00"></div>
            </div>
            <div class="locknote" id="musicLockNote"></div>
          </div>
        </div>

        <div class="panel-title" style="margin-top:20px;">指令轨道</div>
        <div class="timeline-wrap program-timeline-wrap" id="programTimelineWrap" style="margin-top:8px;">
          <div class="track-row" :class="{ dimmed: inlineEdit }">
            <div class="track-label ruler-label"></div>
            <div class="track-lane ruler-lane" id="timeRulerP"></div>
          </div>
          <div class="program-playhead-overlay" id="programPlayheadOverlay" :class="{ dimmed: inlineEdit }">
            <div class="program-playhead-handle" id="programPlayheadHandle">
              <div class="program-playhead-tc" id="programPlayheadTC">0:00</div>
            </div>
          </div>
          <div class="track-row" id="programMusicRow">
            <div class="track-label music-ref-label"><span>音乐轨</span></div>
            <!-- 这条只是跟下面指令轨道对齐的只读参考，不再是可拖拽调整选段的那条——调整选段在左边
                 节目信息面板的时间段模板/开始结束时间里做。之前这里还留着一套拖拽手柄，但缩放比例
                 是按全曲时长换算的，跟下面按 totalTrackDur() 换算的指令轨道对不上，两边看着是同一条
                 时间线实际却是两个不同的刻度，这也是拖了也对不上的根源。现在改成按 totalTrackDur()
                 从 trim.start 开始截取全曲的这一段来画，跟下面轨道共用同一把尺子。 -->
            <div class="track-lane" style="height:44px;" id="musicLaneP">
              <div class="music-sections" id="musicSections"></div>
              <div class="music-wave" id="musicWave"></div>
            </div>
          </div>
          <!-- 音频区：音乐轨（上一行，音乐参考行改名而来，默认为空，用户把选择器的选区或 参考轨 里的舞蹈音乐片段拖进来）+
               参考轨（这里，每台机器人一条轨道，自动取自它轨道上的舞蹈块，不合并）。内容全由 renderAudioSection 生成。 -->
          <div id="a2Rows" :class="{ dimmed: inlineEdit }"></div>
          <!-- 队形变换标记条：每个节点一个图钉，点开就是①同一套地图弹窗，新建/编辑/改名都直接在
               这条轨道上完成，不用跳标签页。"＋ 队形"按钮放进左侧固定的标签格里（不随横向滚动、
               也不占车道自身坐标），不然车道最左端永远钉着的"开场队形"图钉会跟它撞在一起。 -->
          <div class="track-row" id="cueMarkerRowWrap" :class="{ dimmed: inlineEdit }">
            <div class="track-label cue-marker-label">
              <span>{{ boundMap ? '队形变换' : '队形' }}</span>
              <div class="cue-marker-label-btns" v-if="boundMap">
                <button type="button" class="cue-mark-add-btn" title="添加队形节点" @click="root.__openAddCueModal && root.__openAddCueModal()">＋</button>
                <button type="button" class="cue-mark-add-btn" title="连续预览：从开场队形开始，按顺序播放所有已加入轨道的队形节点走位过程" @click="root.__playAllCuesPreview && root.__playAllCuesPreview()">▶</button>
              </div>
            </div>
            <div class="track-lane cue-marker-lane" id="cueMarkerRow"></div>
          </div>
          <!-- 灯光指令轨：不管有没有真的接了声光控制系统都能编排，接了之后每条提示能再填一个
               目标场景编号，跟外部控台（QLC+ 等）对上号。内容全由 renderLightRow 生成。 -->
          <div class="track-row" id="lightRowWrap" :class="{ dimmed: inlineEdit }">
            <div class="track-label light-row-label"><span>灯光</span></div>
            <div class="track-lane light-lane" id="lightRow"></div>
          </div>
          <div class="program-track-tools" id="programTrackTools">
            <button type="button" class="program-track-tool" title="撤销">↩</button>
            <button type="button" class="program-track-tool" title="重做">↪</button>
            <button type="button" class="program-track-tool" title="多选">⧉</button>
            <button type="button" class="program-track-tool" title="拖动视图">✋</button>
            <button type="button" class="program-track-tool" title="节拍参考">♪</button>
            <button type="button" class="program-track-tool" title="复制片段">▣</button>
            <button type="button" class="program-track-tool" title="删除片段">×</button>
            <button type="button" class="program-track-tool" id="programGotoStartBtn" title="播放头回到起点">⏮</button>
            <button type="button" class="program-track-tool" id="programClearBtn" title="清空当前位号轨道">⌫</button>
          </div>
          <div id="trackRows"></div>
        </div>
      </div>

      <div class="tabpanel" data-tabpanel-scope="pb" data-tabpanel="access">
        <!-- 进退场路径：入场只关心固定目的地（①里定好的表演站位），不需要画起点；退场目的地
             要人工在地图上拖拽打点，字母 A/B/C…标号跟舞台点位的数字 1/2/3…区分开。入场/退场
             两种模式互斥展示，不会两套箭头/点位叠在一起看不清。 -->
        <div class="stagetool">
          <span class="venue-badge" id="accessVenueBadge"></span>
          <div class="access-mode-toggle">
            <button type="button" class="tab-pill active" data-access-mode="enter">入场</button>
            <button type="button" class="tab-pill" data-access-mode="exit">退场</button>
          </div>
          <button type="button" class="btn small ghost" id="genAccessBtn">重新生成导航路径</button>
          <button type="button" class="btn small primary" id="saveAccessBtn">保存导航路径</button>
        </div>
        <div class="stagewrap">
        <div class="venue-map-viewport" id="accessViewport">
          <div class="venue-map-world" id="accessWorld">
            <template v-if="!boundMap">
              <div class="grid-lines world-grid"></div>
              <div class="zone zone-stand"></div>
              <div class="zone zone-ticket"></div>
              <span class="zone-label stand-label">看台</span>
              <span class="zone-label ticket-label">检票区</span>
            </template>
            <div class="stage-top" id="accessStage">
              <MapZonesOverlay v-if="boundMap" :map="boundMap" :rotate="false" fit="contain" />
              <div class="grid-lines" v-if="!boundMap"></div>
              <div class="venue-shape-outline" id="venueShapeAccess"></div>
              <span class="zone-label stage-label" v-if="!boundMap">舞台</span>
            </div>
            <!-- svg 放在 #accessStage 后面（DOM 序里更靠后=画在更上层），路径线穿过舞台那块
                 不透明背景时才不会被舞台盖住看不见——舞台里的机器人圆点还是普通 HTML，透过 svg
                 空白区域照常可见，只是箭头本身会盖在圆点上层。 -->
            <svg class="access-path-svg" id="accessPathSvg" viewBox="0 0 1200 750"></svg>
          </div>
        </div>
        <div class="map-zoom-controls">
          <button type="button" class="map-zoom-btn" id="accessZoomInBtn" title="放大">＋</button>
          <button type="button" class="map-zoom-btn" id="accessZoomOutBtn" title="缩小">－</button>
          <button type="button" class="map-zoom-btn wide" id="accessZoomStageBtn" title="回到默认视角">聚焦表演区</button>
          <button type="button" class="map-zoom-btn wide" id="accessZoomAllBtn" title="查看整个场地">查看全景</button>
          <button type="button" class="map-zoom-btn wide primary" id="savePointsBtn" title="保存拖拽调整过的退场点位置">保存点位</button>
        </div>
        </div>
        <div class="panel-title" style="margin-top:14px;">自动生成的导航指令</div>
        <p class="panel-note" id="accessHintNote" style="margin-top:2px;"></p>
        <div class="access-instr-list" id="accessInstrList" style="margin-top:8px;"></div>
      </div>
    </div>

    <!-- 右：节目信息和舞蹈库是同一个窗口里的两个分页，顶部切换——跟舞蹈编排页"动作库/重定向/训练·仿真"
         是同一个做法，不是两块面板堆在一起。 -->
    <div class="rightstack">
      <!-- v-show 不是 v-if：这半边挂着 #slotList/#danceLibList 这些命令式渲染的内容，以及
           data-tabs="pbr" 那组 tab 切换的事件监听——onMounted 只在组件挂载时绑一次，v-if 在
           inlineEdit 切换时会把这整块 DOM 销毁重建，重建出来的新节点没人再重新绑一遍，
           表现为"退出内联编辑后机器人位号列表/舞蹈库列表突然空了，tab 也点不动了"。
           v-show 只是切 display，DOM 节点和绑在它上面的监听器全程没动过，不会有这个问题。 -->
      <div class="panel rightpanel" v-show="!inlineEdit">
        <div class="tabs side-tabbar" data-tabs="pbr">
          <button type="button" class="tab active" data-tab-target="info">节目信息</button>
          <button type="button" class="tab" data-tab-target="danceLib">舞蹈库</button>
        </div>

        <div class="tabpanel active" data-tabpanel-scope="pbr" data-tabpanel="info">
        <div class="field" style="margin-top:10px;"><label>节目名称</label><input type="text" value="启航开幕式群舞"></div>

        <div class="field full" style="margin-top:16px;" v-if="program">
          <label>绑定地图</label>
          <div class="map-bind-row">
            <div class="map-bind-thumb" v-if="boundMap">
              <MapZonesOverlay :map="boundMap" :rotate="false" />
            </div>
            <select :value="program.mapId || ''" :disabled="!canEditMap" @change="setProgramMap($event.target.value)">
              <option value="">不绑定</option>
              <option v-for="m in bindableMaps" :key="m.id" :value="m.id">{{ m.name }}</option>
            </select>
            <button type="button" class="btn small ghost" v-if="boundMap" @click="router.push(`/maps/${boundMap.id}`)">标注地图</button>
          </div>
          <p class="panel-note map-not-ready-note" v-if="boundMapNotReady" style="margin-top:4px;">⚠ 这张地图还没画表演区域，请去标注</p>
        </div>

        <div class="space-card" v-if="program" style="margin-top:16px;">
          <div class="space-card-head">
            <div>
              <div class="panel-title" style="margin:0;">节目空间需求</div>
              <div class="space-muted">根据舞蹈、队形和机器人运动范围自动生成</div>
            </div>
            <span class="badge warn">自动计算 · 待复核</span>
          </div>
          <div class="space-grid">
            <div><span>最小长度</span><b>{{ programSpaceRequirement.length }} m</b></div>
            <div><span>最小宽度</span><b>{{ programSpaceRequirement.width }} m</b></div>
            <div><span>建议净高</span><b>{{ programSpaceRequirement.height }} m</b></div>
          </div>
          <div class="space-muted" style="margin-top:8px;">节目编排完成后自动汇总各支舞蹈、队形和机器人运动范围，用于现场准备参考。</div>
        </div>

        <div class="field" style="margin-top:16px;"><label>机器人数量</label><input type="number" id="robotCountInput" value="5" min="1" max="12" readonly title="只读，通过下方「+新增位号」增减机器人"></div>

        <div class="panel-title" style="margin-top:16px;">机器人位号</div>
        <div id="slotList" style="margin-top:8px;"></div>
        <button class="btn small ghost" style="width:100%; margin-top:6px;" @click="root.__openAddSlotModal && root.__openAddSlotModal()">+ 新增位号</button>
        </div>

        <div class="tabpanel" :class="{ floating: danceLibFloating }" data-tabpanel-scope="pbr" data-tabpanel="danceLib"
          :style="danceLibFloating ? { left: floatX + 'px', top: floatY + 'px' } : {}">
        <div class="floatbar" v-if="!danceLibFloating">
          <button type="button" class="btn small ghost" style="margin-left:auto;" @click="openDanceLibFloat" title="悬浮成独立窗口，可拖动到任意位置">⤢ 悬浮显示</button>
        </div>
        <div class="floatbar floatbar-active" v-else @pointerdown="startFloatDrag" @pointermove="onFloatDrag" @pointerup="endFloatDrag">
          <span class="floatbar-title">⠿ 舞蹈库（拖动此处移动）</span>
          <button type="button" class="btn small ghost" @pointerdown.stop @click.stop="closeDanceLibFloat">⤓ 收回</button>
        </div>
        <!-- 嵌套编辑入口①：新建一支舞蹈，直接就地进入编辑（不跳路由）。跟单独去 /dance 新建
             是同一份数据、同一个工作台，区别只是这里进/出不离开当前节目。 -->
        <button type="button" class="btn small primary" style="width:100%; margin-bottom:8px;" @click="handleCreateDance">＋ 新建舞蹈</button>
        <input type="text" id="danceSearch" placeholder="搜索舞蹈名称 / 曲目…" style="width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:10px; padding:9px 12px; font-size:13px;">
        <select id="danceStatusFilter" aria-label="舞蹈状态筛选" style="margin-top:8px; width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:10px; padding:9px 12px; font-size:13px;">
          <option value="">全部状态</option>
          <option v-for="f in STATUS_FILTERS" :key="f.key" :value="f.key">{{ f.sub ? '　└ ' : '' }}{{ f.label }}</option>
        </select>
        <select id="danceDurFilter" style="margin-top:8px; width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:10px; padding:9px 12px; font-size:13px;">
          <option value="">全部时长</option>
          <option value="0-15">≤15s</option>
          <option value="15-25">15~25s</option>
          <option value="25-999">＞25s</option>
        </select>
        <div id="danceLibList" style="margin-top:10px; max-height:420px; overflow-y:auto;"></div>
        </div>
      </div>

      <!-- 轨道内联编辑态下，右侧栏整个换成"动作库/重定向"——跟舞蹈编排工作台右侧那两个 tab
           是同一个心智模型，只是这里数据源和落点都是这支舞蹈的 actions 字段，不是完整工作台。 -->
      <div class="panel rightpanel inline-edit-panel" v-show="inlineEdit">
        <div class="inline-edit-head">
          <div class="inline-edit-title">
            <span class="inline-edit-eyebrow">轨道内联编辑</span>
            <span class="inline-edit-name">{{ inlineEditDance ? inlineEditDance.name : '' }}</span>
          </div>
          <div class="inline-edit-save-actions">
            <!-- 同一支舞蹈可能不止摆在这一个位置——"保存舞蹈"是原地改，所有引用它的地方都会
                 跟着变；"另存为舞蹈"只把这次改动落到一条新记录上，只切换眼前这一块的引用，
                 不影响轨道上其它用到原舞蹈的地方。 -->
            <button type="button" class="btn small ghost" title="把这次的改动另存成一条新舞蹈，只切换这个位置的引用，不影响用到原舞蹈的其它地方" @click="root.__saveInlineEditAsNew && root.__saveInlineEditAsNew()">另存为舞蹈</button>
            <button type="button" class="btn small primary" @click="saveInlineEdit">保存舞蹈</button>
          </div>
        </div>
        <div class="tabs side-tabbar">
          <button type="button" class="tab" :class="{ active: inlineEditTab === 'pool' }" @click="inlineEditTab = 'pool'">动作库</button>
          <button type="button" class="tab" :class="{ active: inlineEditTab === 'retarget' }" @click="inlineEditTab = 'retarget'">重定向</button>
        </div>

        <div class="tabpanel active" v-show="inlineEditTab === 'pool'">
          <input type="text" v-model="inlinePoolSearch" placeholder="按名称搜索…" style="width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:10px; padding:9px 12px; font-size:13px; margin-top:10px;">
          <div class="chiplist" style="margin-top:8px;">
            <button type="button" class="sectionchip" v-for="c in inlinePoolCats" :key="c" :class="{ 'in-range': inlinePoolCat === c }" @click="inlinePoolCat = c">{{ c }}</button>
          </div>
          <div class="pool-frag-list">
            <div class="chip" v-for="a in inlinePoolFiltered" :key="a.name">
              <span class="chip-info">
                <i class="chip-dot" :style="{ background: a.color }"></i>
                <span class="chip-name" :title="a.name">{{ a.name }}</span>
                <span class="badge chip-cat">{{ a.cat }}</span>
              </span>
              <div class="chipbtns">
                <span class="frag-pool-dur">{{ a.dur.toFixed(1) }}s</span>
                <button type="button" class="btn small ghost" title="加入序列" style="font-size:15px; font-weight:800; line-height:1;" @click="addInlineFragment(a)">+</button>
              </div>
            </div>
            <p class="panel-note" v-if="!inlinePoolFiltered.length">没有匹配的动作</p>
          </div>
        </div>

        <div class="tabpanel active" v-show="inlineEditTab === 'retarget'" style="margin-top:10px;">
          <p class="panel-note">选择目标机型，生成这段动作序列的重定向预览。</p>
          <div class="retarget-model-picker">
            <label v-for="(m, key) in ROBOT_MODELS" :key="key" class="retarget-model-opt" :class="{ active: inlineRetargetModel === key }">
              <input type="radio" name="inlineRetargetModel" :value="key" v-model="inlineRetargetModel">
              <b>{{ m.label }}</b>
              <small>{{ m.note }}</small>
            </label>
          </div>
          <button type="button" class="btn primary" style="width:100%; margin-top:10px;" @click="runInlineRetarget">生成重定向预览 →</button>
        </div>
      </div>
    </div>

    <div class="modal-mask" v-if="showSlotModal" @click.self="showSlotModal = false">
      <div class="modal-panel slot-modal">
        <div class="modal-head">
          <div class="modal-title">新增机器人位号</div>
          <button class="modal-close" @click="showSlotModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label>位号</label>
            <select v-model="slotForm.slot">
              <option v-for="n in slotOptions" :key="n" :value="n">{{ n }}{{ slotTaken.includes(n) ? '（已有，仅更新机型）' : '' }}</option>
            </select>
          </div>
          <div class="field">
            <label>机器人类型</label>
            <select v-model="slotForm.model">
              <option v-for="(m, key) in ROBOT_MODELS" :key="key" :value="key">{{ m.label }}</option>
            </select>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="showSlotModal = false">取消</button>
          <button class="btn primary" @click="root.__confirmAddSlot && root.__confirmAddSlot()">确认</button>
        </div>
      </div>
    </div>

    <div class="modal-mask" style="z-index:110;" v-if="showSaveTemplateModal" @click.self="showSaveTemplateModal = false">
      <div class="modal-panel slot-modal">
        <div class="modal-head">
          <div class="modal-title">保存队形为模板</div>
          <button class="modal-close" @click="showSaveTemplateModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label>模板名称</label>
            <input type="text" v-model="saveTemplateName" placeholder="给这个队形起个名字" @keyup.enter="root.__confirmSaveTemplate && root.__confirmSaveTemplate()">
          </div>
          <p class="panel-note" style="margin-top:2px;">保存的是当前站位坐标，之后修改当前队形不会影响这个模板；保存后会出现在队形编辑弹窗"队形模板"下拉的"我的模板"分组里，可以在其它节目里直接选用。</p>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="showSaveTemplateModal = false">取消</button>
          <button class="btn primary" @click="root.__confirmSaveTemplate && root.__confirmSaveTemplate()">保存</button>
        </div>
      </div>
    </div>

    <!-- 灯光提示编辑弹窗：点灯光轨上某个图钉，或新增一条提示时弹出。"目标场景"只在已接入声光
         控制系统时才显示——没接的时候这条提示只是计划用的备忘，不需要填外部设备的场景编号。 -->
    <div class="modal-mask" style="z-index:110;" v-if="showLightModal" @click.self="root.__cancelLightCueModal && root.__cancelLightCueModal()">
      <div class="modal-panel slot-modal">
        <div class="modal-head">
          <div class="modal-title">编辑灯光提示</div>
          <button class="modal-close" @click="root.__cancelLightCueModal && root.__cancelLightCueModal()">×</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label>名称</label>
            <input type="text" v-model="lightForm.name" placeholder="比如：暖场、高潮炫彩、谢幕暗场" @keyup.enter="root.__confirmLightCueModal && root.__confirmLightCueModal()">
          </div>
          <div class="field">
            <label>颜色</label>
            <div class="light-color-picker">
              <button type="button" v-for="c in LIGHT_COLORS" :key="c" class="light-color-swatch" :class="{ active: lightForm.color === c }" :style="{ background: c }" @click="lightForm.color = c"></button>
            </div>
          </div>
          <div class="field">
            <label>渐变时长（秒）</label>
            <input type="number" min="0" step="0.5" v-model.number="lightForm.fade">
          </div>
          <div class="field" v-if="lightForm.linked">
            <label>目标场景</label>
            <input type="text" v-model="lightForm.sceneId" placeholder="对应声光控制系统里的场景编号/名称">
          </div>
          <div class="field">
            <label>备注</label>
            <input type="text" v-model="lightForm.note" placeholder="可选">
          </div>
          <p class="panel-note" v-if="!lightForm.linked" style="margin:0;">还没接入声光控制系统，这条提示只作为编排计划参考，不会真的触发任何设备；灯光轨标签上的"未接入"按钮点一下可以标记为已接入。</p>
        </div>
        <div class="modal-actions">
          <button class="btn danger" style="margin-right:auto;" @click="root.__deleteLightCueFromModal && root.__deleteLightCueFromModal()">删除</button>
          <button class="btn" @click="root.__cancelLightCueModal && root.__cancelLightCueModal()">取消</button>
          <button class="btn primary" @click="root.__confirmLightCueModal && root.__confirmLightCueModal()">确定</button>
        </div>
      </div>
    </div>

    <!-- 队形编排弹窗：指令轨道页"队形变换"标记条上的"＋"/点已有图钉（有地图，编辑队形节点），或无地图
         模式下点唯一的"开场队形"图钉（编辑静态队形，带队形模板工具栏）弹出。没有独立的队形编排页了，
         地图上点灰点标记需要移动、拖拽改站位、右键撤销标记、自定义路径全部在这个弹窗里完成。 -->
    <div class="modal-mask" v-if="showAddCueModal" @click.self="root.__cancelAddCueModal && root.__cancelAddCueModal()">
      <div class="modal-panel cue-modal">
        <div class="modal-head">
          <div class="modal-title cue-modal-title">
            <span v-if="modalStatic">编辑开场队形</span>
            <template v-else>
              <span>编辑队形节点：</span>
              <input
                class="cue-name-input"
                :value="modalCueTitle"
                maxlength="12"
                placeholder="给这个队形节点起个名字"
                @input="root.__renameActiveCueLabel && root.__renameActiveCueLabel($event.target.value)"
                @blur="root.__commitActiveCueLabel && root.__commitActiveCueLabel()"
                @keydown.enter="$event.target.blur()"
              />
            </template>
          </div>
          <button class="modal-close" @click="root.__cancelAddCueModal && root.__cancelAddCueModal()">×</button>
        </div>
        <div class="modal-body">
          <div class="stagetool">
            <span class="venue-badge" id="venueBadge"></span>
            <!-- 队形模板/保存队形/存模板是"无地图单一静态队形"这套工作流的功能——绑了地图之后走队形节点+
                 手动拖拽这套编辑逻辑，模板选择/应用/另存模板在这个模式下没有对应的心智模型（哪个节点？
                 存哪一站？），所以只在无地图模式的弹窗里出现。 -->
            <template v-if="modalStatic">
              <span style="font-size:12px; color:var(--text-dim);">队形模板：</span>
              <select id="templateSel">
                <option>三角形站位轮换</option>
                <option>一字横排</option>
                <option>圆形环绕</option>
                <option>自由站位（不绑定模板）</option>
              </select>
              <button class="btn small ghost" @click="root.__applyTemplate && root.__applyTemplate()">应用队形</button>
              <span class="stagetool-sep"></span>
              <button class="btn small ghost" @click="root.__saveCurrentFormation && root.__saveCurrentFormation()">保存当前队形</button>
              <button class="btn small ghost" @click="root.__openSaveTemplateModal && root.__openSaveTemplateModal()">保存队形为模板</button>
            </template>
          </div>
          <p class="panel-note" style="margin-top:0;" v-if="modalStatic">拖拽舞台上的机器人圆点调整站位，拖动圆点上的小三角改面向；也可以先套用上面的队形模板再微调。</p>
          <p class="panel-note" style="margin-top:0;" v-else-if="modalCueIdx === 0">拖拽机器人圆点调整开场站位（节目一开始机器人就站在这里），拖动圆点上的小三角改面向。</p>
          <p class="panel-note" style="margin-top:0;" v-else>点灰点标记这台机器人本节点需要移动，会冒出蓝色可拖拽的点；拖到目标站位；右键点蓝点可以撤销标记。</p>
          <div class="stagewrap">
            <div class="venue-map-viewport" id="modalStageViewport">
              <div class="venue-map-world" id="modalStageWorld">
                <template v-if="!boundMap">
                  <div class="grid-lines world-grid"></div>
                  <div class="zone zone-stand"></div>
                  <div class="zone zone-ticket"></div>
                  <span class="zone-label stand-label">看台</span>
                  <span class="zone-label ticket-label">检票区</span>
                </template>
                <div class="stage-top" id="modalStage">
                  <div class="stage-rotate" id="modalStageRotate" :style="{ transform: boundMap ? `rotate(${boundMap.rotation || 0}deg)` : 'none' }">
                    <div class="zone-zoom" id="modalStageZoneZoom">
                      <MapZonesOverlay v-if="boundMap" :map="boundMap" :rotate="false" fit="contain" />
                      <div class="venue-shape-outline" id="modalVenueShapeStage"></div>
                      <div class="grid-lines align-grid" v-if="showStageGrid"></div>
                    </div>
                  </div>
                  <div class="grid-lines" v-if="!boundMap"></div>
                  <span class="zone-label stage-label" v-if="!boundMap">舞台</span>
                </div>
              </div>
            </div>
            <div class="map-zoom-controls">
              <template v-if="boundMap">
                <button type="button" class="map-zoom-btn" title="地图逆时针微调" @click="nudgeMapRotation(-5)">↺</button>
                <button type="button" class="map-zoom-btn" title="地图顺时针微调" @click="nudgeMapRotation(5)">↻</button>
              </template>
              <button type="button" class="map-zoom-btn" id="modalZoomInBtn" title="放大">＋</button>
              <button type="button" class="map-zoom-btn" id="modalZoomOutBtn" title="缩小">－</button>
              <button type="button" class="map-zoom-btn wide" id="modalZoomStageBtn" title="回到默认视角">聚焦表演区</button>
              <button type="button" class="map-zoom-btn wide" id="modalZoomAllBtn" title="查看整个场地">查看全景</button>
              <button type="button" class="map-zoom-btn wide" :class="{ primary: showStageGrid }" @click="showStageGrid = !showStageGrid" title="叠一层对齐网格，方便肉眼对齐站位">{{ showStageGrid ? '隐藏网格' : '显示网格' }}</button>
            </div>
          </div>
          <div class="transit-list" id="modalTransitList"></div>
          <div class="path-panel" id="modalPathPanel"></div>
        </div>
        <div class="modal-actions">
          <button class="btn danger ghost cue-delete-btn" v-if="!modalStatic" @click="root.__deleteActiveCue && root.__deleteActiveCue()">删除队形</button>
          <button class="btn" v-if="!modalStatic" @click="root.__cancelAddCueModal && root.__cancelAddCueModal()">取消</button>
          <button class="btn primary" @click="root.__confirmAddCueModal && root.__confirmAddCueModal()">{{ modalConfirmText }}</button>
        </div>
      </div>
    </div>
    <!-- 嵌套编辑覆盖层：舞蹈库"＋新建舞蹈"/"✎ 编辑"点进来，就地盖一层挂 DanceWorkbench——
         跟 Premiere 嵌套序列/Unity Prefab 编辑模式一个思路，不做路由跳转，退出后还在这个节目
         的编排页面上，节目这边的编排状态（队形/轨道/走位）不受影响。 -->
    <div class="nested-edit-overlay" v-if="nestedEditDanceId">
      <DanceWorkbench :dance-id="nestedEditDanceId" embedded @close="closeNestedEdit" />
    </div>
  </div>
</template>

<style scoped>
.layout3 { display:grid; grid-template-columns: minmax(0,1fr) 340px; gap:14px; align-items:start; }
.layout3 > .panel, .layout3 > .rightstack { min-width: 0; }

/* 嵌套编辑覆盖层：盖住整个视口，跟节目编排页视觉上分层但不跳路由——跟弹窗（modal-mask）不同，
   这里内容是一整个 DanceWorkbench 工作台，所以给足接近全屏的空间，不是居中小卡片。 */
.nested-edit-overlay {
  position:fixed; inset:0; z-index:60; background:var(--bg, #f4f6f9);
  overflow-y:auto; padding:20px 24px;
}

/* 轨道内联编辑（碎片化拆解）：双击轨道块触发，页面不切页——用这一组样式把"页面其它地方"
   压暗+禁用交互，只留双击的那一条轨道、顶部合成预览、右侧换成的动作库/重定向面板可操作。
   #trackRows 里面这一坨是 innerHTML 直接塞进去的，不带 scoped 属性，跟下面一批 .track-block
   规则一样必须走 :deep() 才能生效——.dimmed 两边都用得到（Vue 模板里的元素+这里的轨道行），
   :deep() 编译出来是不加范围限制的全局规则，两边都能命中，所以只写一份。 */
:deep(.dimmed) { opacity:.32; filter:grayscale(65%); pointer-events:none; transition:opacity .15s ease, filter .15s ease; }
:deep(.inline-focus-row) { position:relative; z-index:1; }
/* 这支舞蹈自己的播放/暂停——全局播放条内联编辑态下置灰用不了（走的是整个节目时间轴，套不进
   碎片这一行），单独给一个。注意不能贴 .track-label 左边：那 50px 左侧空当其实是
   #programTrackTools（撤销/重做那条竖排工具栏，position:absolute 贯穿整条时间轴高度）盖在
   上面的地方，实测贴左边会被它完全挡住、连点击都点不到——改成贴 .track-label 右边缘，
   那块是"1号"文字本来待的地方，track-tools 到不了那么右，不会被盖；标签自己的右内边距
   跟着加宽一点让开，不然文字会跟按钮挤在一起。 */
:deep(.inline-focus-row .track-label) { color:var(--accent); font-weight:700; position:relative; padding-right:32px; }
:deep(.inline-track-play-btn) {
  position:absolute; right:8px; top:50%; transform:translateY(-50%); z-index:2;
  width:20px; height:20px; border-radius:50%; border:none; cursor:pointer;
  background:var(--ok, #16a34a); color:#fff; font-size:10px; line-height:1;
  display:flex; align-items:center; justify-content:center; padding:0;
}
:deep(.inline-track-play-btn:hover) { filter:brightness(1.08); }

/* 动作碎片：内联编辑态下这一行轨道显示的不是"整支舞蹈一个块"，是拼接起来的动作序列，
   每段自己一个色块，跟舞蹈编排工作台"动作序列"那一条的视觉语言保持一致。用 .track-block.frag-chip
   这种复合选择器（不是单独 .frag-chip）是因为下面 3600+ 行那批 :deep(.track-block) 基础规则
   （background/padding 等）跟这批规则选择器权重打平时是"后写的赢"，基础规则写在文件更后面，
   单靠 .frag-chip 会被它覆盖掉；复合选择器权重更高，不受先后顺序影响，就近参照 .track-block.transit
   已经是这么处理的。 */
:deep(.track-block.frag-chip) { display:flex; align-items:center; gap:4px; padding:0 8px; border:1px solid; border-radius:6px; overflow:hidden; cursor:grab; touch-action:none; }
:deep(.track-block.frag-chip.dragging) { cursor:grabbing; z-index:5; box-shadow:0 4px 14px rgba(0,0,0,.22); opacity:.92; }
:deep(.track-block.frag-chip .blocklabel) { font-size:11.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
:deep(.track-block.frag-chip .blockdur) { font-size:10.5px; color:var(--text-faint); margin-left:auto; flex-shrink:0; }
:deep(.track-block.frag-chip .frag-del) { flex-shrink:0; cursor:pointer; color:var(--text-faint); font-weight:700; }
:deep(.track-block.frag-chip .frag-del:hover) { color:var(--danger, #e5484d); }
/* 衔接段——两个碎片交界处一条常驻竖条，标出"这两段是接在一起的"，跟舞蹈编排工作台"动作序列"
   轨道上 .gap-block 是同一个视觉语言（那边还带过渡生成的状态色，这里只做静态的"已衔接"标记）。 */
:deep(.frag-joint) {
  position:absolute; top:8px; height:32px; width:8px; z-index:1; pointer-events:none;
  background:var(--accent-soft); border:1px solid var(--accent); border-radius:2px;
}
/* 过渡段——两个碎片之间被拖出间隙时显示，标出这段间隙有多长（跟着拖拽实时变），是两个动作
   之间真实的停顿时间，不是纯装饰的空白；样式故意跟 .frag-joint（衔接、无间隙）区分开，一眼
   能看出这俩碎片是紧贴着还是留了停顿。 */
:deep(.frag-gap) {
  position:absolute; top:8px; height:32px; z-index:1; pointer-events:none;
  display:flex; align-items:center; justify-content:center;
  border:1px dashed var(--border); border-radius:4px; background:var(--panel-2);
  color:var(--text-faint); font-size:10px; white-space:nowrap; overflow:hidden;
}
:deep(.track-block.frag-empty) {
  display:flex; align-items:center; justify-content:center; color:var(--text-faint); font-size:12px;
  border:1px dashed var(--border); border-radius:6px; background:var(--panel-2);
}
/* 碎片外面那圈框——不带 .track-block 类，不吃它 top:8px/height:32px 那套（那是给单个块用的），
   自己单独定位、比碎片本身高出几 px，纯装饰，点不到也挡不住下面的碎片。 */
:deep(.frag-group-frame) {
  position:absolute; top:4px; height:40px; border:2px solid var(--accent); border-radius:10px;
  pointer-events:none; z-index:0; box-sizing:border-box;
}

/* 右侧栏内联编辑面板：跟"节目信息/舞蹈库"那个面板是同一块地方换皮，标题条上直接放"保存舞蹈"，
   点了才提交这次编辑（回 renderTrackRows 里 isFocusRow 的注释）。 */
.inline-edit-head { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; margin-bottom:10px; }
.inline-edit-title { display:flex; flex-direction:column; gap:2px; min-width:0; }
.inline-edit-save-actions { display:flex; align-items:center; gap:6px; flex-shrink:0; }
.inline-edit-eyebrow { font-size:10.5px; color:var(--text-faint); letter-spacing:.04em; }
.inline-edit-name { font-size:14px; font-weight:700; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.pool-frag-list { display:flex; flex-direction:column; gap:6px; margin-top:10px; max-height:440px; overflow-y:auto; }
.frag-pool-dur { font-size:11px; color:var(--text-faint); font-variant-numeric:tabular-nums; }
/* 动作库卡片：跟舞蹈编排工作台"动作库"tab 里的卡片同一套视觉语言（色点区分动作、名称+分类
   标签+右侧操作），这里是独立一份 scoped 样式——那边的 .chip 系列是另一个组件，scoped 样式
   不跨组件生效，不能直接借用。 */
.chip { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 9px; border:1px solid var(--border); border-radius:8px; background:var(--panel-2); }
.chip-info { display:flex; align-items:center; gap:6px; min-width:0; flex:1; }
.chip-dot { width:8px; height:8px; border-radius:50%; flex-shrink:0; }
.chip-name { font-size:12.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.chip-cat { flex-shrink:0; font-size:10px; }
.chipbtns { display:flex; align-items:center; gap:6px; flex-shrink:0; }
.retarget-model-picker { display:flex; flex-direction:column; gap:6px; margin-top:10px; }
.retarget-model-opt {
  display:flex; flex-direction:column; gap:2px; padding:8px 10px; border:1px solid var(--border);
  border-radius:8px; cursor:pointer;
}
.retarget-model-opt input { display:none; }
.retarget-model-opt b { font-size:12.5px; }
.retarget-model-opt small { font-size:10.5px; color:var(--text-faint); line-height:1.4; }
.retarget-model-opt.active { border-color:var(--accent); background:var(--accent-soft); }

/* 人体预览：贴在合成预览右边，不是飘在页面角落的浮层——.preview-main（合成预览/队形俯视图/
   逐位预览那一整块，内部由 renderPreviewTabbar/layoutPreviews 摆弄，这里不碰）占剩余空间，
   .inline-preview-side 固定宽度贴右边，只在内联编辑态出现。 */
.preview-with-side { display:flex; align-items:flex-start; gap:12px; }
.preview-main { flex:1; min-width:0; }
.inline-preview-side {
  width:220px; flex-shrink:0; align-self:stretch;
  background:var(--panel); border:1px solid var(--border); border-radius:10px;
  padding:10px; display:flex; flex-direction:column; gap:8px;
}
.inline-preview-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.inline-preview-name { font-size:11.5px; color:var(--text-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.inline-preview-side canvas { width:100%; flex:1; min-height:160px; background:#0b1220; border-radius:8px; display:block; }

/* 音乐轨道·全曲选择器：跟舞蹈编排工作台同款布局，标题条+内容共用一块卡片底色，不再各自独立分块。 */
#fullSongOverviewBlock { background:var(--panel-2); border:1px solid var(--border-soft); border-radius:6px; padding:5px 12px; margin-bottom:12px; }
.lanehead { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px; }
.lanehead-emphasis { background:none; border:none; padding:0; align-items:center; margin-bottom:0; }
.lanehead-emphasis .track-label, .lanehead-emphasis #toggleMusicEditBtn { line-height:1; }
@media (max-width:1200px){ .layout3{grid-template-columns:1fr;} .layout3 .panel{grid-column:auto !important;} }
.workspace-tabbar, .side-tabbar {
  display:flex; align-items:flex-end; gap:18px; margin:0 0 14px; padding:0 0 8px;
  border-bottom:1px solid var(--border); flex-wrap:nowrap;
}
.workspace-tabbar .tab, .side-tabbar .tab {
  border:0; background:transparent; border-radius:0; padding:0 0 8px; min-height:28px;
  color:var(--text-faint); font-size:13px; font-weight:760; position:relative;
}
.workspace-tabbar .tab::after, .side-tabbar .tab::after {
  content:''; position:absolute; left:0; right:0; bottom:-9px; height:2px; border-radius:99px; background:transparent;
}
.workspace-tabbar .tab:disabled, .side-tabbar .tab:disabled { color:var(--text-faint); opacity:.45; cursor:not-allowed; }
.workspace-tabbar .tab.active, .side-tabbar .tab.active { color:var(--accent); background:transparent; border-color:transparent; }
.workspace-tabbar .tab.active::after, .side-tabbar .tab.active::after { background:var(--accent); }
.side-tabbar { gap:16px; }
.side-tabbar .tab { font-size:12.5px; }
.workspace-tabbar .program-save-actions { margin-left:auto; align-self:center; padding-bottom:4px; }
:deep(.slotrow) { display:flex; align-items:center; justify-content:space-between; padding:9px 10px; border-radius:9px; border:1px solid var(--border-soft); margin-bottom:7px; font-size:12.5px; cursor:pointer; }
:deep(.slotrow.active) { border-color: var(--accent); background: var(--accent-soft); color: var(--accent); font-weight:700;}
:deep(.cue-static-bar) {
  position:absolute; left:0; right:0; top:9px; bottom:9px; display:flex; align-items:center; gap:10px; padding:0 14px 0 6px;
  border-radius:8px; border:1px solid rgba(100,116,139,.32); color:var(--text-dim);
  background:linear-gradient(90deg, rgba(100,116,139,.10), rgba(100,116,139,.03) 60%);
  font-size:12.5px; font-weight:600; cursor:pointer; white-space:nowrap; overflow:hidden;
  transition:border-color .15s ease, background .15s ease;
}
:deep(.cue-static-bar:hover) { border-color:#64748b; background:linear-gradient(90deg, rgba(100,116,139,.16), rgba(100,116,139,.06) 60%); }
:deep(.cue-static-bar:focus-visible) { outline:2px solid var(--accent); outline-offset:1px; }
:deep(.cue-static-bar .csb-thumb) { display:inline-flex; width:30px; height:30px; border-radius:6px; background:#fff; flex-shrink:0; box-shadow:0 0 0 1px rgba(100,116,139,.28); }
:deep(.cue-static-bar .csb-thumb svg) { width:100%; height:100%; display:block; }
:deep(.cue-static-bar b) { font-weight:760; color:var(--text); }
:deep(.cue-static-bar .csb-text) { display:flex; flex-direction:column; gap:1px; line-height:1.25; min-width:0; }
:deep(.cue-static-bar .csb-text small) { color:var(--accent); font-size:10.5px; font-weight:600; }
.stagewrap { position:relative; }
.stagetool { display:flex; align-items:center; gap:10px; margin-bottom:10px; flex-wrap:wrap; }
.stagetool-sep { width:1px; height:18px; background:var(--border); flex:0 0 auto; }
.stagetool select { background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:8px; padding:7px 10px; font-size:12px; }
:deep(.cue-empty-hint) { font-size:12px; color:var(--text-faint); }
:deep(.cue-marker-empty) { position:absolute; left:10px; top:50%; transform:translateY(-50%); white-space:nowrap; }
.transit-list { display:flex; align-items:center; gap:14px; flex-wrap:wrap; margin-bottom:10px; padding:8px 10px; border:1px dashed var(--border-soft); border-radius:9px; }
/* 走位路径面板：没内容时（没有 v-if，纯靠 renderPathPanelInto 写不写 innerHTML）折叠成 0 高度，
   不留空白间隙。 */
.path-panel:empty { margin:0; padding:0; border:0; }
.path-panel { display:flex; flex-direction:column; gap:6px; margin-top:10px; }
:deep(.path-row) { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--text-dim); }
:deep(.path-row-name) { font-weight:700; min-width:28px; }
:deep(.path-mode-btn) {
  padding:4px 10px; font-size:11.5px; font-weight:700; border-radius:99px; cursor:pointer;
  background:var(--panel-2); border:1px solid var(--border-soft); color:var(--text-dim);
}
:deep(.path-mode-btn.active) { background:var(--accent-soft, rgba(59,130,246,.12)); border-color:var(--accent); color:var(--accent); }
:deep(.path-reset-btn) {
  width:24px; height:24px; border-radius:50%; display:flex; align-items:center; justify-content:center;
  background:var(--panel); border:1px solid var(--border-soft); color:var(--text-dim); cursor:pointer; font-size:13px;
}
:deep(.path-reset-btn:hover) { border-color:var(--accent); color:var(--accent); }
:deep(.path-row-play) { padding-bottom:6px; margin-bottom:2px; border-bottom:1px dashed var(--border-soft); }
:deep(.path-hint) { font-size:11px; color:var(--text-faint); }
:deep(.path-play-btn) {
  padding:5px 12px; font-size:12px; font-weight:760; border-radius:99px; cursor:pointer;
  background:var(--accent-soft, rgba(59,130,246,.12)); border:1px solid var(--accent); color:var(--accent);
}
:deep(.path-play-btn:hover) { filter:brightness(1.06); }
:deep(.transit-hint) { font-size:12px; color:var(--text-dim); font-weight:700; flex-basis:100%; }
:deep(.transit-item) { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--text-dim); cursor:pointer; }
:deep(.transit-item input) { cursor:pointer; }
:deep(.transit-state) { color:var(--text-faint); font-size:11px; }
:deep(.transit-item.stay .transit-state) { color:var(--warn); }
:deep(.transit-item.stay span:not(.transit-state)) { color:var(--text-faint); }
.venue-badge {
  font-size:11.5px; font-weight:700; color:var(--accent); background:var(--accent-soft);
  border:1px solid var(--accent); border-radius:999px; padding:5px 12px; margin-right:2px; white-space:nowrap;
}
.venue-map-readout {
  font-size:12.5px; color:var(--text-dim); background:var(--panel-2); border:1px solid var(--border);
  border-radius:7px; padding:7px 10px; line-height:1.4;
}
.map-bind-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.map-bind-thumb { position: relative; width: 44px; height: 34px; border-radius: 6px; overflow: hidden; border: 1px solid var(--border); flex-shrink: 0; }
.map-bind-row select {
  background: var(--panel-2); border: 1px solid var(--border); color: var(--text);
  border-radius: 7px; padding: 6px 8px; font-size: 12.5px; flex: 1; min-width: 0;
}
.map-not-ready-note { color: var(--warn) !important; }
/* 场地全景地图：外层 viewport 固定尺寸+overflow:hidden，是唯一可见的窗口；里面的 world 是一张
   1200×750 的固定大画布（舞台/看台/检票区都按百分比"钉"在这张画布上），靠 JS 给 world 加一个
   matrix(scale,0,0,scale,tx,ty) 变换来实现缩放/平移——#stage 自己的 0~100% 内部坐标系完全不变，
   队形圆点的拖拽逻辑（makeDraggable 用 getBoundingClientRect 现读变换后的屏幕尺寸）不用改。
   默认视角（focusStage）只框住舞台这一块矩形，滚轮/拖拽/按钮才能看到看台和检票区。 */
:deep(.venue-map-viewport) {
  position:relative; overflow:hidden; border:1px solid var(--border-soft); border-radius:14px;
  background:var(--panel-2); height:320px; touch-action:none; cursor:grab;
  user-select:none; -webkit-user-select:none;
}
:deep(.venue-map-viewport.panning) { cursor:grabbing; }
:deep(.venue-map-viewport.mini) { height:220px; cursor:default; }
:deep(.venue-map-world) {
  position:absolute; left:0; top:0; width:1200px; height:750px; transform-origin:0 0; will-change:transform;
  user-select:none; -webkit-user-select:none;
}
/* 整张地图共用一套栅格，舞台/看台/检票区只是同一张平面图上不同色块的分区——不是各自独立
   悬浮的卡片，也不是带透视的立体舞台，所以栅格要铺满整个 world，不能只在舞台矩形内部出现。 */
:deep(.venue-map-world .world-grid) {
  position:absolute; inset:0;
  background-image: linear-gradient(var(--border-soft) 1px, transparent 1px), linear-gradient(90deg, var(--border-soft) 1px, transparent 1px);
  background-size: 5% 5%;
  opacity:.45;
}
:deep(.zone) { position:absolute; inset:0; pointer-events:none; }
:deep(.zone-stand) {
  background:rgba(245,166,35,.10); border:1.5px dashed var(--warn);
  clip-path:polygon(8% 44%, 92% 44%, 98% 92%, 2% 92%);
}
:deep(.zone-ticket) {
  background:rgba(154,123,255,.16); border:1.5px dashed #9a7bff;
  clip-path:polygon(4% 94%, 24% 94%, 28% 100%, 0% 100%);
}
:deep(.zone-label) {
  position:absolute; font-size:11px; font-weight:760; padding:2px 9px; border-radius:999px;
  pointer-events:none; white-space:nowrap; z-index:2;
}
:deep(.stand-label) { left:50%; top:47%; transform:translateX(-50%); color:var(--warn); background:rgba(245,166,35,.18); }
:deep(.ticket-label) { left:14%; top:96.5%; transform:translate(-50%,-50%); color:#9a7bff; background:rgba(154,123,255,.2); }
:deep(.stage-label) { left:50%; top:6px; transform:translateX(-50%); color:var(--accent); background:var(--accent-soft); }
/* #stage / #stagePreview 本来是 common.css 里 .stage-top 的 aspect-ratio:16/10 + width:100%，
   现在改成按百分比固定"钉"在 world 画布里（跟脚本里的 STAGE_RECT_PCT 保持一致：28%/6%~72%/40%）。 */
:deep(.venue-map-world .stage-top) { position:absolute; left:28%; top:6%; width:44%; height:34%; aspect-ratio:unset; overflow:visible; }
:deep(.access-path-svg) { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; }
:deep(.access-path-line) { stroke:var(--warn); stroke-width:4; stroke-linecap:round; stroke-opacity:.55; }
/* 退场点是拖出来的，命中区比看起来的圆更大一点方便抓（pointer-events 单独开在这个圆上，
   svg 整体是 pointer-events:none，只有这个圆和舞台圆点、缩放按钮会截获事件）。 */
:deep(.access-exit-marker) {
  fill:var(--warn); fill-opacity:.16; stroke:var(--warn); stroke-width:2.5;
  cursor:grab; pointer-events:auto; touch-action:none;
}
:deep(.access-exit-marker:active) { cursor:grabbing; fill-opacity:.3; }
:deep(.access-exit-label) { font-size:13px; font-weight:760; fill:var(--warn); text-anchor:middle; pointer-events:none; }
.access-mode-toggle { display:flex; gap:2px; padding:2px; border-radius:9px; background:var(--panel-2); border:1px solid var(--border-soft); }
.access-mode-toggle .tab-pill {
  border:0; background:transparent; border-radius:7px; padding:5px 14px; font-size:12px; font-weight:700;
  color:var(--text-faint); cursor:pointer;
}
.access-mode-toggle .tab-pill.active { background:var(--accent); color:#fff; }
.access-instr-list { display:flex; flex-direction:column; gap:10px; }
/* 每个机器人一行：头部（位号+机型+展开/收起）+ 一条横向可滚动的模块链。导航模块永远在最前面、
   只读，后面用户可以插任意数量的 动作/动作指令/视觉模型/语音模块，用"+"下拉在任意位置插入。 */
:deep(.chain-row) {
  border:1px solid var(--border-soft); border-radius:10px; background:var(--panel-2); padding:8px 10px;
  width:100%; min-width:0; box-sizing:border-box;
}
:deep(.chain-row-head) { display:flex; align-items:center; gap:8px; font-size:12.5px; }
:deep(.chain-toggle-btn) {
  border:1px solid var(--border-soft); border-radius:6px; background:var(--panel); color:var(--text-faint);
  cursor:pointer; font-size:11px; flex-shrink:0; padding:3px 8px; line-height:1.4; margin-left:auto;
}
:deep(.chain-toggle-btn:hover) { color:var(--text); }
:deep(.access-instr-n) { font-weight:760; color:var(--accent); flex-shrink:0; }
:deep(.access-instr-model) { color:var(--text-faint); flex-shrink:0; }
:deep(.chain-collapsed-summary) { color:var(--text-faint); font-size:11.5px; }
:deep(.chain-track) {
  display:flex; align-items:center; gap:0; margin-top:10px; overflow-x:auto; padding:6px 2px 10px;
  width:100%; min-width:0;
}
/* 卡片样式照参考图复刻：白底卡片、圆角、轻投影，顶部是一条实色标题条（白字），下面是配置区。 */
:deep(.chain-block) {
  flex-shrink:0; width:168px; border-radius:10px; overflow:hidden; border:1px solid var(--border-soft);
  background:#fff; box-shadow:0 2px 8px rgba(15,23,42,.08); display:flex; flex-direction:column;
}
:deep(.chain-block-head) {
  display:flex; align-items:center; justify-content:space-between; padding:8px 11px; font-size:12.5px;
  font-weight:760; color:#fff;
}
:deep(.chain-block.nav .chain-block-head) { background:#4f8ef7; }
:deep(.chain-block.action .chain-block-head) { background:#a78bfa; }
:deep(.chain-block.command .chain-block-head) { background:var(--warn); }
:deep(.chain-block.wait .chain-block-head) { background:#8b95a5; }
:deep(.chain-block.voice .chain-block-head) { background:var(--ok); }
:deep(.chain-block-del) { cursor:pointer; opacity:.85; font-size:13px; line-height:1; }
:deep(.chain-block-del:hover) { opacity:1; }
/* 导航模块的文案长度不固定（入场/退场不一样），单行省略号截断，保证跟其它卡片一样高，
   完整内容用 title 悬浮提示。 */
:deep(.chain-block-static) {
  padding:10px 11px; font-size:12px; color:#111827; line-height:20px; height:40px; box-sizing:border-box;
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
}
:deep(.chain-block-input) {
  border:0; background:transparent; color:#111827; font-size:12px; padding:10px 11px; width:100%;
  outline:none; box-sizing:border-box; height:40px;
}
:deep(.chain-block-wait) { display:flex; align-items:center; gap:6px; padding:0 11px; height:40px; font-size:12px; color:#111827; }
:deep(.chain-block-wait .chain-block-input) { width:56px; padding:4px 6px; border:1px solid var(--border-soft); border-radius:6px; height:auto; }
/* 连接线：一条贯穿的细横线，中间浮一个实心圆"+"按钮——照参考图里蓝色圆点+箭头连接线复刻，
   点这个圆按钮会展开一个下拉，选类型就在这个位置插入新模块。 */
:deep(.chain-connector) {
  position:relative; flex-shrink:0; width:44px; height:32px; display:flex; align-items:center; justify-content:center;
}
:deep(.chain-connector-line) { position:absolute; left:0; right:0; top:50%; height:2px; background:var(--border); transform:translateY(-50%); }
:deep(.chain-add-select) {
  position:relative; z-index:1; appearance:none; -webkit-appearance:none; -moz-appearance:none;
  width:26px; height:26px; border-radius:50%; border:0; background:var(--accent); color:#fff;
  font-size:14px; font-weight:700; text-align:center; text-align-last:center; cursor:pointer;
  box-shadow:0 2px 5px rgba(18,102,255,.35);
}
:deep(.chain-add-select:hover) { background:#0d52d6; }
.map-zoom-controls { position:absolute; right:8px; bottom:8px; display:flex; gap:6px; z-index:3; }
/* 对齐网格纯参考用，不能挡住底下地图色块的点击/拖拽机器人圆点的手势。密度比无地图占位状态
   用的那套更细——那套是给一整块空舞台打底稀疏参考，这里要能看清楚机器人圆点小范围内的对齐。 */
:deep(.align-grid) { pointer-events:none; z-index:1; background-size: 2.5% 2.5%; opacity: .5; }
.map-zoom-btn {
  height:26px; padding:0 10px; border-radius:7px; border:1px solid var(--border); background:var(--panel);
  color:var(--text-dim); font-size:12px; font-weight:700; cursor:pointer;
}
.map-zoom-btn:hover { color:var(--accent); border-color:var(--accent); }
.map-zoom-btn.wide { padding:0 12px; }
.map-zoom-btn.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
.map-zoom-btn.primary:hover { background:#0d52d6; color:#fff; }
/* 场地形状范围：叠在栅格上的一层，clip-path 按选中场地换形状，代表队形只能在这个范围内编排。 */
:deep(.venue-shape-outline) {
  position:absolute; inset:0; background:rgba(45,214,196,.08);
  border:1.5px dashed var(--accent); pointer-events:none;
}
:deep(.stage-rotate) { position:absolute; inset:0; transition: transform .2s ease; }
/* 表演区聚焦缩放层：JS 算好 translate+scale 直接写在 style.transform 上，这里只兜底
   transform-origin（必须是左上角 0 0，跟 fitZoneZoom 里的换算公式对应）+ 过渡动画。 */
:deep(.zone-zoom) { position:absolute; inset:0; transform-origin:0 0; transition: transform .2s ease; }
/* 每个机器人圆点的面向指示：包裹层跟圆点同尺寸（转轴天然落在圆心），只转里面那个小三角，
   圆点本身的编号文字不跟着转。三角默认朝上（0°），拖它绕圆点转一圈就能改面向角度。 */
/* 自定义路径的连线+途经点手柄——svg 铺满整个 stage 容器（跟机器人点同一套 0~100% 坐标系，
   preserveAspectRatio="none" 保证非正方形容器也不走样），虚线是"这条是规划出来的路径、不是
   真实轨道"的视觉提示；途经点手柄做成小方块跟圆形的机器人点区分开，一眼认出"这是路径控制点
   不是机器人"。 */
/* svg 是替换元素，光靠 inset:0 撑不满容器的实际高度——没写 width/height 时浏览器会按它自己
   viewBox 的长宽比（这里是 100:100，正方形）来定尺寸，而不是跟着容器的真实高度走，容器不是
   正方形的时候 svg 就跟容器对不上了，点连线/拖途经点算出来的百分比坐标全部是错的。显式写
   width/height:100% 才会真的撑满容器。 */
:deep(.cue-path-svg) { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:0; }
:deep(.path-waypoint) {
  position:absolute; width:10px; height:10px; margin:0; transform:translate(-50%, -50%) rotate(45deg);
  background:var(--panel); border:2px solid var(--accent); cursor:grab; z-index:4;
  box-shadow:0 2px 5px -2px rgba(0,0,0,.5);
}
:deep(.path-waypoint:active) { cursor:grabbing; }
:deep(.dot-arrow-wrap) { position:absolute; inset:0; pointer-events:none; }
/* .dot-arrow 本身是一个比视觉三角形大不少的透明命中区（24×24，跟圆点边缘留 2px 间隙不重叠），
   真正画出来的小三角是 ::after，贴在命中区靠外的一端——命中区大是为了方便用鼠标/手指抓准，
   视觉上还是保持一个精致的小箭头，不会显得笨重。 */
:deep(.dot-arrow) {
  position:absolute; top:-20px; left:50%; margin-left:-9px; width:18px; height:18px; z-index:5;
  display:flex; align-items:flex-end; justify-content:center;
  pointer-events:auto; cursor:grab; touch-action:none;
}
:deep(.dot-arrow::after) {
  content:''; width:0; height:0; margin-bottom:2px;
  border-left:4px solid transparent; border-right:4px solid transparent; border-bottom:7px solid var(--accent);
}
:deep(.dot-arrow:active::after) { border-bottom-color:var(--danger); }
/* 节目编排右侧舞蹈库卡片：名称 + 拖动把手 / 音乐·时长 / 状态徽标 + 图标按钮 / 创建人 */
:deep(.track-block .block-stage) { margin:0 0 0 4px; padding:0 6px; font-size:11px; vertical-align:middle; cursor:default; pointer-events:none; }
:deep(.dancecard) { padding:12px 12px 10px; border-radius:12px; border:1px solid var(--border); background:#fafbfc; margin-bottom:10px; cursor:grab; }
:deep(.dancecard:active) { cursor:grabbing; }
:deep(.dancecard .dc-head) { display:flex; align-items:center; gap:6px; }
:deep(.dancecard .dname) { flex:0 1 auto; min-width:0; font-size:13.5px; font-weight:700; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.dancecard .dc-grip) { flex-shrink:0; margin-left:auto; color:#9aa4b2; font-size:14px; line-height:1; cursor:grab; }
:deep(.dancecard .dc-dur) { flex-shrink:0; padding:1px 7px; border-radius:6px; border:1px solid #bcd0fb; background:#eef3ff; color:#2f55d4; font-size:11.5px; font-weight:700; line-height:1.5; }
:deep(.dancecard .dc-row) { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:8px; }
:deep(.dancecard .dc-kv) { display:grid; grid-template-columns:28px minmax(0,1fr); gap:5px 8px; align-items:center; margin-top:8px; }
:deep(.dancecard .dc-k) { font-size:11px; color:var(--text-faint); }
:deep(.dancecard .dc-v) { display:flex; align-items:center; gap:6px; min-width:0; }
:deep(.dancecard .dc-tag) { flex-shrink:0; padding:0 5px; border-radius:4px; border:1px solid var(--border-soft); background:var(--panel-2); color:var(--text-faint); font-size:10.5px; line-height:1.6; }
:deep(.dancecard .dc-music) { font-size:12px; color:var(--text-dim); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.dancecard .dc-icons) { display:flex; gap:6px; flex-shrink:0; margin-left:auto; }
:deep(.dancecard .dc-icon) { width:28px; height:28px; display:inline-flex; align-items:center; justify-content:center; border:0; border-radius:6px; background:#eef1f7; color:#4a63e7; cursor:pointer; padding:0; }
:deep(.dancecard .dc-icon:hover) { background:#e1e7f5; }
:deep(.dancecard .dc-icon:disabled) { color:#b8c0cc; background:#f3f4f6; cursor:not-allowed; }
:deep(.dancecard .dc-icon svg) { width:15px; height:15px; fill:currentColor; }
:deep(.dancecard .dc-foot) { min-width:0; font-size:11.5px; color:var(--text-faint); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.track-add-menu) { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; padding-top:8px; border-top:1px dashed var(--border-soft); }
:deep(.track-add-item) { padding:4px 9px; font-size:11.5px; border-radius:7px; border:1px solid var(--border); background:var(--panel); color:var(--text); cursor:pointer; }
:deep(.track-add-item:hover) { border-color:var(--accent); color:var(--accent); }
:deep(.track-block[data-role="dance"]) { cursor:grab; user-select:none; touch-action:none; }
:deep(.track-block[data-role="dance"].dragging) { cursor:grabbing; opacity:.86; z-index:7; }
:deep(.track-block.empty) { background:transparent; border-style:dashed; border-color:var(--border); color:var(--text-faint); font-weight:500; pointer-events:none; }
:deep(.track-lane.dragover) { outline:2px dashed var(--accent); outline-offset:-2px; }
:deep(.blockdel) { position:absolute; top:2px; right:4px; font-size:10px; color:rgba(255,255,255,.55); cursor:pointer; line-height:1; }
:deep(.blockdel:hover) { color:var(--danger); }
.previewgrid { display:grid; grid-template-columns:repeat(auto-fill, minmax(120px,1fr)); gap:10px; margin-top:10px; }
:deep(.previewgrid .pcell) { background:#04070d; border-radius:12px; height:120px; position:relative; overflow:hidden; }
:deep(.previewgrid .pcell .plabel) { position:absolute; bottom:4px; left:0; right:0; text-align:center; font-size:10px; color:var(--text-faint); background:rgba(4,7,13,.65); padding:2px 4px; }
.formation-skel-wrap { background:#04070d; border-radius:12px; height:220px; overflow:hidden; }
.formation-skel-wrap canvas { width:100%; height:100%; display:block; }
.preview-tabbar { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
.program-save-actions { display:flex; align-items:center; gap:8px; flex-shrink:0; }
.program-status-badge {
  display:inline-flex; align-items:center; justify-content:center; height:30px; padding:0 12px;
  border-radius:7px; border:1px solid rgba(245,166,35,.35); background:rgba(245,166,35,.08);
  color:var(--warn); font-size:12px; font-weight:760; white-space:nowrap;
}
:deep(.ptab) { background:none; border:none; padding:0 0 7px; font-size:12.5px; font-weight:700; color:var(--text-faint); cursor:pointer; border-bottom:2px solid transparent; }
:deep(.ptab.active) { color:var(--text); border-bottom-color:var(--accent); }
:deep(.ptab-combo) { background:none; border:none; color:var(--text-faint); font-size:15px; line-height:1; cursor:pointer; padding:4px 8px; margin:-4px 0 0; border-radius:6px; }
:deep(.ptab-combo:hover) { background:var(--panel-2); color:var(--text); }
:deep(.ptab-combo.on) { color:var(--accent); }
:deep(.ptab-close) { background:none; border:none; color:var(--text-faint); font-size:11px; line-height:1; cursor:pointer; padding:4px 6px; margin:-4px -4px 0 -6px; border-radius:6px; }
:deep(.ptab-close:hover) { background:var(--panel-2); color:var(--danger); }
.preview-combo-top { display:grid; gap:8px; }
.preview-combo-top.n2 { grid-template-columns:1fr 1fr; }
.preview-combo-top.n1 { grid-template-columns:1fr; }
.preview-combo-bottom { margin-top:8px; }
:deep(.preview-section .stage-top.mini) { margin-top:0; }
.chiprow { display:flex; flex-wrap:wrap; gap:6px; }
:deep(.sectionchip) { font-size:11px; padding:6px 10px; border-radius:999px; border:1px solid var(--border); background:var(--panel-2); color:var(--text-dim); cursor:pointer; }
:deep(.sectionchip.in-range) { background:var(--accent-soft); color:var(--accent); border-color:var(--accent); font-weight:700; }
.selhint { font-size:11px; color:var(--text-faint); margin-top:8px; line-height:1.6; }
.rangerow { display:flex; gap:8px; }
.rangerow .field { flex:1; margin-bottom:0; }
.locknote { font-size:11px; color:var(--text-faint); margin-top:6px; display:flex; align-items:center; gap:5px; }
:deep(.locknote.on) { color: var(--accent); }
:deep(.music-sections) { position:absolute; inset:0; z-index:1; }
:deep(.music-sections div) { position:absolute; top:0; bottom:0; border-right:1px solid rgba(18,102,255,.12); font-size:9.5px; color:var(--text-faint); display:flex; align-items:flex-start; padding:4px 6px; box-sizing:border-box; }
:deep(.music-wave) { position:absolute; left:0; right:0; bottom:0; height:44px; display:flex; align-items:flex-end; gap:2px; padding:0 2px; z-index:1; }
:deep(.music-wave .wb) { flex:1; background: rgba(154,123,255,.45); border-radius:1px 1px 0 0; }
.trim-mask { position:absolute; top:0; bottom:0; left:0; background: rgba(4,7,13,.72); z-index:3; }
.trim-mask.right { left:auto; right:0; }
.trim-window { position:absolute; top:0; bottom:0; border-left:2px solid var(--accent); border-right:2px solid var(--accent); background: rgba(45,214,196,.06); z-index:3; cursor:grab; }
.trim-window:active { cursor:grabbing; }
.trim-handle { position:absolute; top:0; bottom:0; width:14px; margin-left:-7px; cursor: ew-resize; z-index:4; display:flex; align-items:center; justify-content:center; }
.trim-handle::after { content:''; width:4px; height:26px; border-radius:3px; background: var(--accent); box-shadow:0 0 0 2px rgba(4,7,13,.6); }
:deep(.trim-handle.locked) { cursor: default; opacity:.5; }
.trim-time { position:absolute; bottom:2px; font-size:9px; font-weight:800; color: var(--accent); background: rgba(4,7,13,.7); padding:1px 4px; border-radius:4px; z-index:4; white-space:nowrap; }
.trim-time.start { transform: translateX(2px); }
.trim-time.end { transform: translateX(-100%) translateX(-2px); }
/* 音乐轨道·全曲选择器里的波形+裁剪窗口——跟舞蹈编排工作台的 #musicLane 同款，展示整首歌，
   不是下面指令轨道那条按窗口截取的"音乐参考"（那条复用的是 .music-sections 绝对定位那一套）。 */
.music-lane { position:relative; height:74px; background:var(--panel-2); border:1px solid var(--border-soft); border-radius:10px; overflow:hidden; margin-top:10px; }
:deep(.music-sections-overview) { position:absolute; inset:0; display:flex; z-index:1; }
:deep(.music-sections-overview div) { border-right:1px solid rgba(255,255,255,.06); font-size:9.5px; color:var(--text-faint); display:flex; align-items:flex-start; padding:4px 6px; box-sizing:border-box; }
.track-lane.ruler-lane { background:var(--panel-2); border:none; overflow:visible; height:34px; }
:deep(.ruler-tick) { position:absolute; bottom:0; width:1px; height:38%; background:var(--text-faint); opacity:.55; }
:deep(.ruler-tick.major) { height:100%; opacity:.85; }
:deep(.ruler-tclabel) {
  position:absolute; bottom:4px; font-size:10px; font-weight:600; color:var(--text-dim);
  white-space:nowrap; font-variant-numeric:tabular-nums; letter-spacing:0;
}
:deep(.track-label) {
  width:116px; min-height:48px; flex-shrink:0; display:flex; align-items:center;
  padding:0 14px 0 50px; border-right:1px solid var(--border); background:var(--panel-2);
  font-size:12px; font-weight:760; color:var(--text-faint);
}
:deep(.track-label.music-ref-label) { flex-direction:column; align-items:flex-start; justify-content:center; gap:2px; line-height:1.15; }
:deep(.track-label.music-ref-label span) { color:var(--text-dim); font-size:12px; font-weight:760; }
:deep(.track-label.music-ref-label small) { color:var(--text-faint); font-size:10px; font-weight:500; white-space:nowrap; }
:deep(.track-label.ruler-label) { min-height:34px; }
/* 每台机器人位号旁边一个小色点，跟队形缩略图里同一台机器人的圆点是同一个颜色（robotColor(i)），
   隔着好几个队形节点也能一眼认出"这个点是几号机器人"，不用去数。 */
:deep(.robot-color-dot) { display:inline-block; width:9px; height:9px; border-radius:50%; margin-left:6px; flex-shrink:0; vertical-align:middle; }
/* flex:0 0 auto（不是 flex:1）——轨道宽度由 JS 按固定比例尺(PX_PER_SEC)算出来的 px 值决定，
   不再靠 flex 拉伸自适应；这样某一条轨道变长变短不会连带压缩/拉伸其它轨道里已有块的宽度，
   内容比面板宽时交给外层 .timeline-wrap 的横向滚动条处理。 */
:deep(.track-lane) {
  flex:0 0 auto; height:48px;
  background-color:#fff;
  background-image:linear-gradient(90deg, rgba(15,23,42,.055) 1px, transparent 1px);
  background-size:var(--tick-px, 80px) 100%;
  border:0; border-radius:0; position: relative; overflow: hidden;
}
:deep(.track-row) {
  display:flex; align-items:stretch; gap:0; margin:0; min-height:48px;
  border:1px solid var(--border); border-bottom:0;
}
:deep(.track-row:last-child) { border-bottom:1px solid var(--border); }
:deep(.track-block) {
  top:8px !important; height:32px; bottom:auto !important; border-radius:7px; border:0;
  background:var(--accent); color:#fff; font-size:12px; font-weight:760;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.22), 0 1px 3px rgba(18,102,255,.28);
  display:flex; align-items:center; gap:8px; padding:0 28px 0 12px; white-space:nowrap; overflow:hidden;
}
:deep(.track-block.alt) { background:var(--accent); color:#fff; }
/* 机器人靠左侧标签里的色点区分，不再靠隔行蓝/青交替——只留一个强调色；隔行给轨道一点极淡的底色便于横向扫读。 */
#trackRows :deep(.track-row:nth-child(even) .track-lane) { background-color:#fbfcfe; }
:deep(.track-block.empty) { top:7px !important; background:#fff; border:1px dashed var(--border); color:var(--text-faint); }
/* 走位占位块：统一灰色，跟舞蹈动作块（蓝/青）明显区分开——舞蹈是蓝色系，走位是灰色，
   不参与 rowColors 那套按行交替的配色，不管在哪条轨道上颜色都一样。 */
:deep(.track-block.transit) {
  background: repeating-linear-gradient(135deg, var(--text-faint) 0, var(--text-faint) 6px, var(--panel-2) 6px, var(--panel-2) 12px);
  color: var(--text); border: 1px dashed var(--border); cursor: default;
}
/* "队形展示"跳过来定位到这个走位块时短暂脉冲高亮一下，帮用户从一排块里一眼找到是哪个。 */
:deep(.track-block.flash) { animation: track-block-flash 1.2s ease; }
@keyframes track-block-flash {
  0%, 100% { box-shadow: none; }
  20%, 60% { box-shadow: 0 0 0 3px var(--accent); }
}
/* 队形变换标记条：mark-track 必须贴着车道左边缘铺满整条（inset:0），坐标原点才能跟下面机器人行的
   车道对上。"＋队形"按钮挪到了左侧固定的 .cue-marker-label 格子里（见下面），不再叠在车道上层——
   开场队形现在永远钉在车道最左端（left:0），按钮要是还留在车道里就会跟这个图钉正好撞一块。 */
/* 基类 .track-lane 默认 overflow:hidden（防止舞蹈块拖拽时溢出），这条车道要盖掉——节点标签是
   贴着标记线右侧长出来的文字气泡，标记线越靠近轨道末尾，气泡越容易被这个 hidden 截掉一角
   （实测过：轨道总时长短的时候最后一个节点的"2"字就被切了），气泡本来就没多高，让它能溢出没关系。 */
:deep(.cue-marker-lane) { position:relative; height:64px; background:var(--panel-2); overflow:visible; }
:deep(.cue-mark-track) { position:absolute; inset:0; }
/* 标签格比其它行多塞一个按钮，改竖排：文字在上，按钮在下。格子内容区只有 52px 宽（116px 减掉
   左右 padding），"＋ 队形"这种带字的胶囊按钮塞不下，换成一个纯"＋"的小圆按钮，紧凑不占地方。 */
:deep(.cue-marker-label) { flex-direction:column; align-items:flex-start; justify-content:center; gap:5px; }
:deep(.cue-marker-label-btns) { display:flex; align-items:center; gap:6px; }
:deep(.cue-mark-add-btn) {
  width:22px; height:22px; padding:0; display:flex; align-items:center; justify-content:center;
  border:1px solid var(--border-soft); border-radius:50%; background:var(--panel); color:var(--text-dim);
  font-size:13px; line-height:1; cursor:pointer;
}
:deep(.cue-mark-add-btn:hover) { border-color:var(--accent); color:var(--accent); }
/* 每个节点一张缩略图（表演区外接矩形+机器人目标点）+ 一行名字，不再是纯文字块——一眼能看出
   "这个节点大概是个什么队形"，不用点进去才知道。整块还是能拖（bindCueMarkDrag，逻辑没变），
   缩略图内部的 svg 不接事件（pointer-events:none），拖拽手势不会被它截走。 */
:deep(.cue-mark) {
  position:absolute; top:2px; bottom:2px; min-width:28px;
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; padding:3px 4px;
  background:var(--panel); border:1.5px solid var(--accent); border-radius:8px; cursor:grab;
  box-shadow:0 1px 3px rgba(0,0,0,.18);
}
/* 时间上挨得近的节点，图钉在轨道上会紧贴甚至压线——hover 时提到最上层+放大投影，方便在一排
   挤在一起的图钉里认出鼠标停在哪一个上。 */
:deep(.cue-mark:hover) { border-color:var(--accent); box-shadow:0 2px 8px rgba(0,0,0,.28); z-index:3; }
:deep(.cue-mark.dragging) { cursor:grabbing; box-shadow:0 2px 8px rgba(0,0,0,.3); z-index:3; }
/* 开场队形：没有"走位"这回事、不能拖，边框换成中性色跟其它可拖动的走位节点区分开，光标也
   换成普通指针，别让用户以为能像别的节点一样拖着调时间。 */
:deep(.cue-mark.cue-mark-start) { border-color:var(--border-soft); cursor:pointer; }
:deep(.cue-mark.cue-mark-start:hover) { border-color:var(--text-dim); }
:deep(.cue-mark-thumb) {
  width:34px; height:34px; flex-shrink:0; background:#fff; border-radius:4px; overflow:hidden;
  pointer-events:none;
}
:deep(.cue-mark-thumb svg) { width:100%; height:100%; display:block; }
/* 图钉右上角的删除×——常驻显示（不是 hover 才出现），跟①的 .cue-chip-del 同一个视觉语言：
   平时不起眼的灰色小圆点，hover 才变红提示"这是删除"。稍微探出图钉边缘一点，不挤占里面
   缩略图+文字的空间；车道本身 overflow:visible，探出去不会被裁掉。 */
:deep(.cue-mark-del) {
  position:absolute; top:-6px; right:-6px; width:16px; height:16px; border-radius:50%;
  display:flex; align-items:center; justify-content:center; z-index:1;
  background:var(--panel); border:1px solid var(--border-soft); color:var(--text-faint);
  font-size:11px; line-height:1; padding:0; cursor:pointer;
}
:deep(.cue-mark-del:hover) { background:var(--danger-soft, rgba(230,80,80,.14)); border-color:var(--danger, #e65050); color:var(--danger, #e65050); }
:deep(.cue-mark-name) {
  font-size:10px; font-weight:700; color:var(--accent); white-space:nowrap; overflow:hidden;
  text-overflow:ellipsis; max-width:100%; pointer-events:none;
}
:deep(.track-block .blocklabel) { min-width:0; overflow:hidden; text-overflow:ellipsis; }
/* 灯光指令轨：标签格跟"队形"一样竖排（文字在上、按钮在下），车道里是一串可拖动的小图钉，
   样式跟队形图钉（.cue-mark）同一套语言但更瘦一号——灯光提示本来就没有队形图钉那个缩略图。 */
:deep(#lightRowWrap .light-row-label) { flex-direction:column; align-items:flex-start; justify-content:center; gap:5px; }
:deep(.light-row-btns) { display:flex; align-items:center; gap:6px; }
:deep(.light-link-toggle) {
  border:1px solid var(--border-soft); border-radius:999px; background:var(--panel); color:var(--text-faint);
  font-size:10px; font-weight:700; padding:2px 8px; cursor:pointer; white-space:nowrap;
}
:deep(.light-link-toggle.on) { border-color:var(--accent); color:var(--accent); background:var(--accent-soft); }
:deep(.light-lane) { position:relative; height:34px; background:var(--panel-2); overflow:visible; }
:deep(.light-empty-hint) { position:absolute; left:10px; top:50%; transform:translateY(-50%); white-space:nowrap; }
:deep(.light-cue) {
  position:absolute; top:4px; bottom:4px; display:flex; align-items:center; gap:5px; padding:0 8px 0 6px;
  background:var(--panel); border:1.5px solid var(--border-soft); border-radius:999px; cursor:grab;
  box-shadow:0 1px 3px rgba(0,0,0,.14);
}
:deep(.light-cue:hover) { border-color:var(--accent); z-index:3; }
:deep(.light-cue.dragging) { cursor:grabbing; z-index:3; }
:deep(.light-cue-dot) { width:9px; height:9px; border-radius:50%; flex-shrink:0; pointer-events:none; }
:deep(.light-cue-name) {
  font-size:10.5px; font-weight:700; color:var(--text-dim); white-space:nowrap; overflow:hidden;
  text-overflow:ellipsis; max-width:96px; pointer-events:none;
}
:deep(.light-cue-del) {
  position:absolute; top:-6px; right:-6px; width:16px; height:16px; border-radius:50%;
  display:flex; align-items:center; justify-content:center;
  background:var(--panel); border:1px solid var(--border-soft); color:var(--text-faint);
  font-size:11px; line-height:1; padding:0; cursor:pointer;
}
:deep(.light-cue-del:hover) { background:var(--danger-soft, rgba(230,80,80,.14)); border-color:var(--danger, #e65050); color:var(--danger, #e65050); }
.light-color-picker { display:flex; gap:8px; flex-wrap:wrap; }
.light-color-swatch {
  width:26px; height:26px; border-radius:50%; border:2px solid transparent; cursor:pointer; padding:0;
  box-shadow:0 0 0 1px var(--border-soft);
}
.light-color-swatch.active { border-color:#fff; box-shadow:0 0 0 2px var(--accent); }
/* 音频区：音乐轨（波形片段，可拖入/拖动）+ 参考轨（每台机器人一条轨道）。悬停舞蹈块/片段时对应的另一边高亮。 */
:deep(.audio-main-layer) { position:absolute; inset:0; z-index:2; }
:deep(#musicLaneP.dragover) { outline:2px dashed var(--accent); outline-offset:-2px; }
:deep(.a-clip) { position:absolute; box-sizing:border-box; overflow:hidden; border:1px solid; border-radius:6px; cursor:default; transition:box-shadow .12s ease; }
:deep(.a-clip.trk1) { top:3px; height:38px; background:var(--accent-soft); border-color:var(--accent); }
:deep(.a-clip.trk1.manual) { cursor:grab; touch-action:none; background:#eef0f4; border-color:#8a94a6; }
:deep(.a-clip.trk2) { top:5px; height:22px; padding:0 7px; font-size:10.5px; font-weight:650; line-height:20px; white-space:nowrap; text-overflow:ellipsis; color:#3a4763; cursor:grab; }
:deep(.a-clip.muted) { opacity:.5; filter:grayscale(.5); }
:deep(.a-clip.trk2.muted) { opacity:.78; filter:none; }
:deep(.a-clip.hl) { box-shadow:0 0 0 2px var(--accent); opacity:1; filter:none; z-index:3; }
:deep(.a-clip .a-wave) { position:absolute; left:0; right:0; bottom:0; height:38px; display:flex; align-items:flex-end; gap:1px; padding:0 1px; }
:deep(.a-clip .a-wave .wb) { flex:1; min-width:1px; background:rgba(18,102,255,.32); border-radius:1px 1px 0 0; }
:deep(.a-clip.manual .a-wave .wb) { background:rgba(100,110,130,.35); }
:deep(.a-clip .a-label) { position:absolute; left:6px; top:2px; right:18px; font-size:10.5px; font-weight:700; color:var(--accent); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none; }
:deep(.a-clip.manual .a-label) { color:#4d566a; }
:deep(.a-clip.nofit) { outline:2px solid var(--danger, #e5484d); outline-offset:-1px; opacity:.75; }
:deep(.a-clip .a-del) { position:absolute; top:2px; right:3px; width:14px; height:14px; border-radius:50%; background:rgba(255,255,255,.85); color:var(--text-dim); font-size:10px; line-height:14px; text-align:center; cursor:pointer; z-index:2; }
:deep(.a-clip .a-del:hover) { color:var(--danger, #e5484d); }
:deep(.a2-label .aud-toggle) { margin-left:auto; }
:deep(.a-empty-zone) {
  position:absolute; inset:5px 6px; display:flex; align-items:center; gap:8px; padding:0 12px; pointer-events:none;
  border:1.5px dashed rgba(18,102,255,.3); border-radius:8px; background:rgba(18,102,255,.03);
  font-size:12px; color:var(--text-faint); white-space:nowrap; overflow:hidden;
}
:deep(.a-empty-zone .aez-plus) { color:var(--accent); font-weight:800; font-size:14px; }
:deep(.a-empty) { position:absolute; left:10px; top:50%; transform:translateY(-50%); font-size:11.5px; color:var(--text-faint); white-space:nowrap; }
:deep(.a2-lane) { overflow:hidden; background:#f2f5fb; }
/* 参考轨整组（含左侧标签格）用一层很淡的蓝灰底色，跟白色的机器人轨道区分开；只在整组的上下沿各画一条细线框出来，
   不在每行上再加边、不加左侧色条（左边被工具栏盖着，加了只会露出一截一截的碎边）。 */
:deep(.a2-row .track-label) { background:#e9eef8; }
:deep(.a2-row:first-child .a2-lane), :deep(.a2-row:first-child .track-label) { box-shadow:inset 0 1px 0 #cdd8ec; }
:deep(.a2-row:last-child .a2-lane), :deep(.a2-row:last-child .track-label) { box-shadow:inset 0 -1px 0 #cdd8ec; }
:deep(.a2-label) { font-size:12px; gap:5px; flex-wrap:nowrap; white-space:nowrap; }
:deep(.a2-row .track-label) { height:32px; min-height:0; padding-top:0; padding-bottom:0; }
:deep(.a2-row) { min-height:0; }
:deep(.aud-btns) { display:flex; gap:2px; flex-wrap:nowrap; align-items:center; }
:deep(.aud-btns .aud-toggle), :deep(.aud-btns .aud-fold) { padding:0 5px; }
:deep(.track-block.flash-new) { animation:blockFlash 1.6s ease-out 1; }
@keyframes blockFlash { 0% { box-shadow:0 0 0 0 rgba(37,99,235,.75); } 40% { box-shadow:0 0 0 6px rgba(37,99,235,.35); } 100% { box-shadow:0 0 0 0 rgba(37,99,235,0); } }
:deep(.track-block.link-hl) { box-shadow:0 0 0 2px #fff, 0 0 0 4px var(--accent); z-index:4; }
:deep(.aud-toggle), :deep(.aud-fold) {
  white-space:nowrap; font-size:10.5px; font-weight:650; min-height:20px; padding:0 7px; border-radius:6px; line-height:18px;
  border:1px solid var(--border); background:#fff; color:var(--text-dim); cursor:pointer;
  transition:background .15s ease, border-color .15s ease, transform .1s ease;
}
:deep(.aud-toggle:hover), :deep(.aud-fold:hover) { background:var(--accent-soft); border-color:var(--accent); color:var(--accent); }
:deep(.aud-toggle:active), :deep(.aud-fold:active) { transform:scale(.96); }
:deep(.aud-toggle:focus-visible), :deep(.aud-fold:focus-visible) { outline:2px solid var(--accent); outline-offset:1px; }
:deep(.aud-toggle.on) { color:#0f8a4b; border-color:#bfe8d1; background:#e6f8ee; }
.sel-drag { margin-left:12px; padding:2px 10px; border-radius:9px; border:1px dashed var(--accent); color:var(--accent); background:var(--accent-soft); font-size:11.5px; font-weight:700; cursor:grab; white-space:nowrap; user-select:none; }
:deep(.sectionchip[draggable="true"]) { cursor:grab; }
/* 舞蹈块上的音乐状态标签：♪ 带音乐（这段节目音乐是它带来的）/ 已对齐 / 不一致 / 无——点一下弹出切换菜单。 */
:deep(.track-block .blockdur) { margin-left:auto; font-size:11px; opacity:.86; flex-shrink:0; }
:deep(.track-block .reshandle) { position:absolute; top:0; bottom:0; width:9px; cursor:ew-resize; z-index:2; }
:deep(.track-block .reshandle-left) { left:0; }
:deep(.track-block .reshandle-right) { right:0; }
:deep(.track-block .reshandle::after) {
  content:''; position:absolute; top:8px; bottom:8px; width:2px; border-radius:99px; background:rgba(255,255,255,.72); opacity:0;
}
:deep(.track-block .reshandle-left::after) { left:3px; }
:deep(.track-block .reshandle-right::after) { right:3px; }
:deep(.track-block:hover .reshandle::after), :deep(.track-block.dragging .reshandle::after) { opacity:.9; }
:deep(.blockdel) {
  top:8px; right:6px; width:16px; height:16px; border-radius:50%;
  background:rgba(255,255,255,.8); color:var(--text-dim); display:flex; align-items:center; justify-content:center;
}
.timeline-wrap { border:1px solid var(--border); border-radius:8px; overflow:auto; }
.program-timeline-wrap { position:relative; padding-top:34px; }
.timeline-wrap :deep(.track-row) { border-left:0; border-right:0; }
.timeline-wrap > .track-row:first-child { border-top:0; }
.timeline-wrap :deep(.track-row:last-child) { border-bottom:0; }
.program-playhead-overlay {
  position:absolute; width:2px; background:var(--danger); box-shadow:0 0 0 3px rgba(229,72,77,.12);
  pointer-events:none; z-index:12;
}
.program-playhead-handle {
  position:absolute; top:-13px; left:50%; transform:translateX(-50%);
  width:12px; height:12px; background:var(--danger); border:2px solid #fff; border-radius:50%;
  cursor:ew-resize; pointer-events:auto;
}
.program-playhead-tc {
  position:absolute; bottom:100%; left:50%; transform:translateX(-50%); margin-bottom:5px;
  background:var(--danger); color:#fff; font-size:10px; font-weight:800;
  padding:2px 7px; border-radius:4px; white-space:nowrap; pointer-events:none;
}
.program-track-tools {
  position:absolute; left:5px; width:32px; display:flex; flex-direction:column; align-items:center; gap:2px;
  z-index:13; background:#fff; border:1px solid var(--border); border-radius:7px; padding:2px;
}
.program-track-tool {
  flex:1 1 0; min-height:0; max-height:22px; width:22px; padding:0; font-size:10.5px; line-height:1;
  display:flex; align-items:center; justify-content:center;
  background:var(--panel-2); border:1px solid var(--border); color:var(--text-dim);
  border-radius:5px; cursor:pointer; transition:background .12s ease, color .12s ease, border-color .12s ease;
}
.program-track-tool:hover { color:var(--text); border-color:var(--text-dim); }
.preview-screen { position:relative; margin-top:8px; }
.preview-screen :deep(.preview-combo-wrap) { margin-top:0; }
/* 播放条叠在预览屏幕底部：整条底部是一层渐变暗色（不挡画面主体），播放/后退/前进居中，时间在右下，
   进度条贴着屏幕最下沿。按钮本身可点，渐变层不拦截鼠标，所以不影响下面画面的操作。 */
.screen-transport {
  position:absolute; left:0; right:0; bottom:0; z-index:6; padding:26px 14px 8px; border-radius:0 0 12px 12px;
  background:linear-gradient(to top, rgba(4,7,13,.88), rgba(4,7,13,0)); pointer-events:none; color-scheme:dark;
}
.screen-transport > * { pointer-events:auto; }
.screen-transport .transport-premiere { min-width:0; display:grid; grid-template-columns:1fr auto 1fr; row-gap:6px; align-items:center; }
.screen-transport .timeline-controls { grid-column:2; grid-row:2; display:flex; align-items:center; gap:10px; }
.screen-transport .transport-time { grid-column:3; grid-row:2; justify-self:end; color:rgba(255,255,255,.82); text-shadow:0 1px 3px rgba(0,0,0,.6); }
.screen-transport input[type=range] { grid-column:1 / -1; grid-row:1; width:100%; display:block; accent-color:var(--accent); margin:0; height:14px; }
.transport-time { font-size:11.5px; font-variant-numeric:tabular-nums; }
.transport-playbtn {
  justify-self:center; width:32px; height:32px; border-radius:50%;
  background:var(--ok); color:#fff; border:none; cursor:pointer;
  font-size:11px; display:flex; align-items:center; justify-content:center;
  transition:transform .1s ease, background .12s ease;
}
.transport-playbtn:hover { background:#11864a; transform:scale(1.06); }
.transport-playbtn:active { transform:scale(.96); }
.transport-skipbtn {
  width:28px; height:28px; border-radius:7px; border:1px solid rgba(255,255,255,.32); background:rgba(255,255,255,.14);
  color:#fff; font-size:13px; font-weight:800; line-height:1; display:flex; align-items:center; justify-content:center; cursor:pointer;
}
.transport-skipbtn:hover { color:#fff; border-color:#fff; background:rgba(255,255,255,.28); }
.rightstack { display: flex; flex-direction: column; }
.slot-modal { width:440px; }
.cue-modal { width:min(980px, 94vw); }
:deep(.cue-modal .venue-map-viewport) { height:min(520px, 58vh); }
.cue-modal .transit-list:empty { display:none; }
/* 弹窗标题栏就地改名：外观尽量像纯文字标题（透明底、无边框），只有 hover/focus 时才露出一圈
   边框，暗示"这里能点进去改"，不喧宾夺主。 */
.cue-modal-title { display:flex; align-items:center; gap:2px; flex:1; min-width:0; }
.cue-name-input {
  flex:1; min-width:0; font: inherit; font-weight:760; color:var(--text);
  background:transparent; border:1px solid transparent; border-radius:6px; padding:3px 6px; margin-left:-6px;
}
.cue-name-input:hover { border-color:var(--border-soft); }
.cue-name-input:focus { outline:none; border-color:var(--accent); background:var(--panel-2); }
/* 删除按钮跟"取消/确认"分开放，靠左边——.modal-actions 本身是 justify-content:flex-end，
   给它 margin-right:auto 就能把它推到最左边，跟右边那对按钮拉开距离，不容易手滑点错。 */
.cue-delete-btn { margin-right:auto; }
.space-card { padding:11px 12px; border:1px solid var(--border); border-radius:10px; background:var(--panel-2); }
.space-card-head { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
.space-muted { margin-top:3px; color:var(--text-faint); font-size:11px; line-height:1.35; }
.space-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-top:10px; }
.space-grid > div { padding:7px 6px; border:1px solid var(--border-soft); border-radius:7px; background:var(--panel); }
.space-grid span { display:block; color:var(--text-faint); font-size:10.5px; }
.space-grid b { display:block; margin-top:3px; color:var(--text); font-size:13px; }
.space-card-divider { height:1px; background:var(--border-soft); margin:12px 0; }
.space-actual-readonly { margin-top:9px; padding:9px 10px; border-radius:7px; background:var(--panel); color:var(--text-dim); font-size:12px; }
.space-input-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-top:9px; }
.space-input-grid label { color:var(--text-faint); font-size:10.5px; }
.space-input-grid input { width:100%; box-sizing:border-box; margin-top:4px; padding:6px 7px; border:1px solid var(--border); border-radius:6px; background:var(--panel); color:var(--text); font-size:12px; }
.space-compare { margin-top:8px; color:var(--text-faint); font-size:11px; line-height:1.35; }
.space-compare.good { color:var(--ok); }
.space-compare.bad { color:var(--danger); }
</style>
