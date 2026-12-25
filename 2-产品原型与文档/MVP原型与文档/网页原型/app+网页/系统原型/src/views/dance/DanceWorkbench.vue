<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, onDeactivated, nextTick } from 'vue'
import { useWorkspaceTabState } from '../../lib/workspaceTabs'
import MaterialPreview from '../../components/MaterialPreview.vue'
import { musicUsageLabel, matchesSearch } from '../../lib/materialUsage'
import FloatingMaterialPreview from '../../components/FloatingMaterialPreview.vue'
import EditorToolIcon from '../../components/EditorToolIcon.vue'
import { stepTimelineFrame, timelineTime, timelineViewportDuration } from '../../lib/timelineFrame'
import { mountPausedTrackSplit } from '../../lib/pausedTrackSplit'
import { mountMusicSourceUsage } from '../../lib/musicSourceUsage'
import { mountSourceRangeAdd } from '../../lib/sourceRangeAdd'
import { mountAdaptiveEditorToolbar } from '../../lib/adaptiveEditorToolbar'
import { mountTransitionHoverAction } from '../../lib/transitionHoverAction'
import { bindMusicSourceSelection } from '../../lib/musicSourceSelection'
import EditorNameField from '../../components/EditorNameField.vue'
import { useTrackHeightFit } from '../../lib/useTrackHeightFit'
import { mountActionFrameStrip } from '../../lib/actionFrameStrip'
import { MOTION_BACKEND, MOTION_ASSET_BASE } from '../../lib/motionBackend'
import { materialTrackColor } from '../../lib/materialTrackColor'
import { musicSectionColor } from '../../lib/musicSectionColor'
import { bindDanceTimelineNavigator } from '../../lib/danceTimelineNavigator'
import { mountEditorSidebar } from '../../lib/editorSidebar'
import { closestNonOverlappingShift } from '../../lib/timelinePlacement'
import MaterialLibrarySort from '../../components/MaterialLibrarySort.vue'
import { humanActions, robotActions } from '../../lib/actionStore'
import { currentAccount } from '../../lib/authStore'
import PreviewWindow from '../../components/PreviewWindow.vue'
import PreviewArea from '../../components/PreviewArea.vue'
import AutoPlayToggle from '../../components/AutoPlayToggle.vue'
import AddedMaterialList from '../../components/AddedMaterialList.vue'
import RobotModelIllustration from '../../components/RobotModelIllustration.vue'
import RobotStagePreview from '../../components/RobotStagePreview.vue'
import RetargetRefinementPanel from '../../components/RetargetRefinementPanel.vue'
import RetargetRefinementTrack from '../../components/RetargetRefinementTrack.vue'
import { refinementBounds, frameSeconds, clampRefinementTransitions, isAdaptEnabled, refinedPose, refinementFrame, REFINEMENT_JOINTS } from '../../lib/retargetRefinement'
import { useRetargetRefinement } from '../../lib/useRetargetRefinement'
import { mountEditorCardPreviews } from '../../lib/editorCardPreviews'
import { useRouter } from 'vue-router'
import * as THREE from 'three'
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js'
import { toast, startSkeletonPreview } from '../../lib/proto'
import { MUSIC_LIBRARY } from '../../lib/musicLibraryStore'
import { buildBeatGrid } from '../../lib/beatGrid'
import { findDance, saveDanceArrangement } from '../../lib/danceStore'
import RecordMetadata from '../../components/RecordMetadata.vue'
import WorkflowSteps from '../../components/WorkflowSteps.vue'
import { recordOperation } from '../../lib/operationLog'
import { publishExecutionResult, availableResults, currentResult, versionNum, resultLabel, METHOD_LABELS } from '../../lib/executionStore'

const router = useRouter()
const root = ref(null)
const workspaceTab = useWorkspaceTabState()
onDeactivated(() => { root.value?.__pauseWorkspace?.() })
const previewWindow = ref(null)
const addedActions = ref([])
let selectAddedAction = () => {}, removeAddedAction = () => {}
let previewAddedAction = () => {}, favoriteAddedAction = () => {}, addAddedAction = () => {}
const selectedMaterial = ref(null)
const largeMaterialPreview = ref(false)
const poolAutoPlay = ref(false)
const materialSort=ref('createdAt'), materialSortDescending=ref(true)
const poolFavoritesOnly = ref(false)
const materialDockTarget = 'dance-material-dock-' + Math.random().toString(36).slice(2)
const materialSplitTarget = materialDockTarget + '-split'
async function highlightActionLibrary() {
  activeRightTab.value = 'pool'
  await nextTick()
  const panel = root.value?.querySelector('#atomicPoolPanel')
  if (!panel) return
  panel.scrollIntoView({ behavior:'smooth', block:'nearest', inline:'nearest' })
  panel.getAnimations().forEach(animation => animation.cancel())
  panel.animate([
    { outline:'2px solid transparent', outlineOffset:'-2px' },
    { outline:'2px solid #f26b3a', outlineOffset:'-2px', backgroundColor:'#fff4ed' },
    { outline:'2px solid transparent', outlineOffset:'-2px' }
  ], { duration:900, iterations:2 })
}

// 嵌套编辑模式：从节目编排页"＋新建舞蹈"/卡片"✎ 编辑"点进来时会传 danceId + embedded=true——
// 这时顶部多一条返回条，保存时除了原有的"确认保存"提示，还要把名称/时长写回 danceStore 那条真实记录，
// 这样节目编排页的舞蹈库列表和已拖到轨道上的块（时长联动）才能看到这次编辑的结果。
// 独立路由 /dance/:id 打开时（DanceEdit.vue 目前没传 props）danceId 为空，行为跟改动前完全一样。
const props = defineProps({
  danceId: { type: String, default: '' },
  embedded: { type: Boolean, default: false },
})
const emit = defineEmits(['close'])
const BACKEND = MOTION_BACKEND
const ASSET_BASE = MOTION_ASSET_BASE

let cleanupFns = []

// ---- 右侧：动作序列摘要（由时间轴逻辑同步） ----
const actionCount = ref(0)
const pendingTransitionCount = ref(0)
const transitionPairCount = ref(0)
const transitionBusy = ref(false)
const totalDur = ref(0)
const arrangementInfo = reactive({ actionEnd:0, uniqueActions:0, musicEnd:0, musicCount:0, musicNames:[], musicUsed:0, musicTempos:[], musicRows:[] })
function musicSourceTime(seconds) {
  const value = Math.max(0, Number(seconds) || 0)
  return `${Math.floor(value / 60)}:${(value % 60).toFixed(1).padStart(4, '0')}`
}
const musicTailAlignment = computed(() => {
  if (!actionCount.value) return '添加动作后可比较'
  const delta = arrangementInfo.musicEnd - arrangementInfo.actionEnd
  if (Math.abs(delta) < 0.05) return '音乐与动作同时结束'
  return delta > 0 ? '音乐晚结束 ' + delta.toFixed(1) + ' 秒' : '音乐提前结束 ' + (-delta).toFixed(1) + ' 秒'
})
const arrangementDuration = computed(() => Math.max(arrangementInfo.actionEnd, arrangementInfo.musicEnd))
function summaryTime(seconds) {
  const tenths = Math.round(Math.max(0, seconds) * 10)
  return Math.floor(tenths / 600) + ':' + String(Math.floor(tenths / 10) % 60).padStart(2, '0') + '.' + tenths % 10
}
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
const arrangementStatus = computed(() => staleNotice.value ? '待更新' : retargeting.value ? '重定向中' : retargeted.value ? '已重定向' : actionCount.value ? '编排中' : '待编排')
defineExpose({ doSave, isSaved, arrangementStatus })
watch(seqNameModel, () => { isSaved.value = false; workspaceTab.markDirty(); workspaceTab.setTitle(seqNameModel.value) })
function doSave() {
  showSaveModal.value = true
}
function confirmSaveModal() {
  showSaveModal.value = false
  isSaved.value = true
  workspaceTab.markSaved()
  if (props.danceId) {
    const rec = findDance(props.danceId)
    if (rec) {
      const arrangement = root.value?.__getRefinementArrangement?.()
      if (!arrangement) return
      const musicClips = root.value.__getMusicClips()
      const musicIds = [...new Set(musicClips.map(clip => 'm' + clip.musicIndex))]
      try {
        saveDanceArrangement(rec, {
          name: seqNameModel.value.trim() || rec.name,
          spaceRequirement: { ...danceSpaceRequirement.value },
          duration: arrangementDuration.value,
          actions: arrangement.actions,
          transitions: arrangement.transitions,
          musicClips,
          music: musicUsageLabel(musicIds),
          segments: musicClips.length,
          savedArrangementRevision: sourceRevision.value,
        })
      } catch {
        isSaved.value = false
        workspaceTab.markDirty()
        toast('无法保存舞蹈编排，请检查浏览器存储后重试')
        return
      }
      recordOperation(rec, '保存舞蹈编排', `${rec.actions?.length || 0} 段动作 · ${Number(rec.duration || 0).toFixed(1)} 秒`)
    }
  }
  toast('已保存：' + (seqNameModel.value.trim() || '未命名序列'))
}

// 真机测试只在 App 端进行，网页工作台到"处理与审核"为止。
const rightTabs = [
  { key: 'pool', label: '舞蹈编排' },
  { key: 'retarget', label: '重定向' },
  { key: 'train', label: '训练仿真' },
]
const activeRightTab = ref('pool')
const editingLocked = computed(()=>activeRightTab.value !== 'pool')
// Keep runtime sidebar classes intact when switching workflow steps.
watch([root,editingLocked],([el,locked])=>el?.classList.toggle('workflow-readonly',locked),{flush:'post'})
useTrackHeightFit(root, { alignSidebar: true, forceFit: editingLocked })
const timelineTimeValue = ref(0)
const timelinePlaying = ref(false)
function seekSharedTimeline(time){root.value?.__seekTimeline?.(time)}
function playSharedTimeline(){if(!stagePrerequisite.value)root.value?.__playTimeline?.()}
function pauseSharedTimeline(){root.value?.__pauseWorkspace?.()}
function focusWorkflowPreview(tab) {
  root.value?.__pauseWorkspace?.()
  if(tab!=='pool')previewWindow.value?.dock()
  const preview=tab==='retarget'?'retarget':tab==='train'?'sim':'main'
  focusedPreview.value=preview
  if(preview==='main')nextTick(()=>seekSharedTimeline(timelineTimeValue.value))
}
function selectWorkflowStep(tab) {
  if(activeRightTab.value===tab)focusWorkflowPreview(tab)
  else activeRightTab.value=tab
}
watch(activeRightTab, (tab) => {
  focusWorkflowPreview(tab)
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
const sourceRevision = ref(Math.max(savedHistory.sourceRevision || 1, findDance(props.danceId)?.savedArrangementRevision || 1, ...availableResults(props.danceId).map(r => r.sourceRevision || 1), ...(savedHistory.trainRuns || []).map(t => t.sourceRevision || 1)))
const processingMethod = ref('reinforcement')
let refinementArrangement = savedHistory.refinementArrangement?.sourceRevision === sourceRevision.value
  ? savedHistory.refinementArrangement : null
// 动作跟踪不逐支训练，统一用通用跟踪策略；这里只作为结果的来源说明，不提供选项。
const TRACKING_POLICY = '通用跟踪策略'
const publishedResults = computed(() => availableResults(props.danceId))
// 版本历史：重定向/训练/仿真各自的每一次结果都追加进这三个数组，不再是"跑一次盖一次"的单值。
// 仿真跑之前用 selectedTrainRunId 选"基于哪次训练结果（或不训练）"，重定向机型直接复用上面已有的
// retargetModel/robotModels（切换机型不再清空下游历史，只影响接下来新跑的训练/仿真挂在哪个机型名下）。
const retargetRuns = ref(savedHistory.retargetRuns || [])
function currentRetarget(model) {
  return retargetRuns.value.findLast(run => run.model === model && run.sourceRevision === sourceRevision.value)
}
function hasCurrentRetarget(model) {
  return !!currentRetarget(model)
}
const activeRetargetRun = computed(() => currentRetarget(retargetModel.value))
const refinementDuration = computed(() => arrangementInfo.actionEnd)
const refinementScale = computed(() => timelineViewportDuration(arrangementDuration.value))
const refinement = useRetargetRefinement({
  run: activeRetargetRun, time: timelineTimeValue, duration: refinementDuration,
  danceId: () => props.danceId, seek: seekSharedTimeline, pause: pauseSharedTimeline,
})
const {
  opened: refinementOpen, mirror: refinementMirror,
  selectedJoint: refinementJoint, selected: refinementSelected, frameEdit: refinementFrameEdit,
  lastFrame: refinementLastFrame, currentFrame: refinementCurrentFrame, edits: refinementEdits,
  needsSave: refinementDirty, pose: refinementPose,
  transition: refinementTransition, canUndo: refinementCanUndo, canRedo: refinementCanRedo,
  adapt: refinementAdapt, adaptActive: refinementAdaptActive, adaptRange: refinementAdaptRange, adaptOverflow: refinementAdaptOverflow,
} = refinement
const refinementEndEffectorLinked = ref(true)
const retargetStage = ref(null)
const currentRefinementContacts = ref([])
const refinementCollisionFrame = ref(null)
const refinementCollisionBlocked = computed(() => currentRefinementContacts.value.length > 0 || refinementCollisionFrame.value !== null)
const previewSplit = ref(null)
const refinementPreviewMinHeight = ref(0)
let refinementPreviewWidth = 0
function fitRefinementPreview(size) {
  if (!size || !previewSplit.value) {
    refinementPreviewMinHeight.value = 0
    refinementPreviewWidth = 0
    return
  }
  const overflow = size.requiredHeight - size.viewportHeight
  const minHeight = overflow > 0 ? previewSplit.value.offsetHeight + overflow : 0
  // Keep the robot steady when selecting a joint switches to a shorter control group.
  refinementPreviewMinHeight.value = size.viewportWidth === refinementPreviewWidth
    ? Math.max(refinementPreviewMinHeight.value, minHeight)
    : minHeight
  refinementPreviewWidth = size.viewportWidth
}
const appliedRefinementEdits = computed(() => refinementEdits.value.filter(edit => edit.type !== 'adapt' || isAdaptEnabled(edit)))
const showRefinementMarks = computed(() => activeRightTab.value !== 'train' && appliedRefinementEdits.value.length > 0)
const refiningPose = computed(() => refinementOpen.value && activeRightTab.value === 'retarget' &&
  focusedPreview.value === 'retarget' &&
  retargetModel.value === 'G1' && !!activeRetargetRun.value)
watch(refiningPose, open => { if (!open) fitRefinementPreview(null) })
watch(refinementAdaptActive, enabled => { if (!enabled) fitRefinementPreview(null) })

const refinementCheckKey = computed(() => JSON.stringify([
  activeRetargetRun.value?.id, refinementLastFrame.value, refinementEdits.value,
]))
const refinementCheckResult = ref(null)
const refinementChecking = ref(false)
const refinementCheckReady = computed(() => refinementDuration.value > 0 && !!retargetStage.value?.poseEditorReady)
const refinementCheck = computed(() => {
  if (refinementChecking.value) return { status: 'checking', message: '正在逐帧检查整段动作…' }
  const result = refinementCheckResult.value
  if (!result || result.runId !== activeRetargetRun.value?.id) return null
  return result.key === refinementCheckKey.value ? result : { status: 'stale', message: '动作已修改，请重新检查' }
})
let refinementCheckRequest = null
function cancelRefinementCheck() {
  if (refinementCheckRequest !== null) cancelAnimationFrame(refinementCheckRequest)
  refinementCheckRequest = null
  refinementChecking.value = false
}
watch([refinementCheckKey, refiningPose], cancelRefinementCheck)
onDeactivated(cancelRefinementCheck)
onBeforeUnmount(cancelRefinementCheck)

function checkRefinement() {
  if (!refiningPose.value || !refinementCheckReady.value || refinementChecking.value) return
  refinement.endGesture()
  pauseSharedTimeline()
  const key = refinementCheckKey.value
  const runId = activeRetargetRun.value.id
  const lastFrame = refinementLastFrame.value
  const edits = JSON.parse(JSON.stringify(refinementEdits.value))
  const joints = Object.values(REFINEMENT_JOINTS)
  let frame = 0
  let issue = null
  refinementChecking.value = true

  function* samples(deadline) {
    while (frame <= lastFrame) {
      const sampleFrame = frame++
      const pose = refinedPose(props.danceId, frameSeconds(sampleFrame), edits, lastFrame)
      const joint = joints.find(({ id, min, max }) => pose[id] < min - 1e-6 || pose[id] > max + 1e-6)
      if (joint) {
        issue = { frame: sampleFrame, jointId: joint.id, message: `${joint.label}超出限位` }
        return
      }
      yield { frame: sampleFrame, pose }
      if (performance.now() >= deadline) return
    }
  }

  function scan() {
    const stage = retargetStage.value
    if (!refiningPose.value || !stage?.poseEditorReady || key !== refinementCheckKey.value) {
      cancelRefinementCheck()
      return
    }
    const collisionFrame = stage.firstCollision(samples(performance.now() + 6))
    if (collisionFrame !== null) issue = { frame: collisionFrame, message: '发现疑似自碰撞' }
    if (!issue && frame <= lastFrame) {
      refinementCheckRequest = requestAnimationFrame(scan)
      return
    }
    refinementCheckResult.value = issue
      ? { ...issue, key, runId, status: 'issue' }
      : { key, runId, status: 'clear', message: '整段未发现超限或疑似自碰撞' }
    cancelRefinementCheck()
  }
  refinementCheckRequest = requestAnimationFrame(scan)
}

function locateRefinementIssue() {
  const result = refinementCheck.value
  if (result?.status !== 'issue') return
  pauseSharedTimeline()
  seekSharedTimeline(frameSeconds(result.frame))
  if (result.jointId) refinement.setJoint(REFINEMENT_JOINTS[result.jointId])
}
watch(activeRightTab, tab => {
  if (tab !== 'retarget') refinement.endGesture()
})
function openRetargetRefinement(model, edit = null) {
  if (model !== 'G1' || !currentRetarget(model) || retargeting.value || pendingTransitionCount.value || transitionBusy.value) return
  if (refiningPose.value && retargetModel.value === model && !edit) {
    refinement.endGesture()
    refinementOpen.value = false
    return
  }
  pauseSharedTimeline()
  selectRetargetModel(model)
  activeRightTab.value = 'retarget'
  previewWindow.value?.dock()
  focusedPreview.value = 'retarget'
  refinement.open()
  if (edit) refinement.jump(edit)
  else if (timelineTimeValue.value > refinementDuration.value) seekSharedTimeline(refinementDuration.value)
}
function selectTimelineAdaptRange(id) {
  if (!refiningPose.value) openRetargetRefinement(retargetModel.value)
  refinement.selectAdaptRange(id)
}
function* collisionSamples(includeTransitions) {
  const edits = appliedRefinementEdits.value
  const lastFrame = refinementLastFrame.value
  const previousCollision = refinementCollisionFrame.value
  const frames = new Set()
  if (includeTransitions) yield { frame: refinementCurrentFrame.value, pose: refinementPose.value }
  for (const edit of edits) {
    const { start, end } = refinementBounds(edit, lastFrame, edits)
    if (includeTransitions) {
      for (let frame = start; frame <= end; frame++) frames.add(frame)
    } else {
      if (edit.type === 'frame') frames.add(edit.frame)
      else {
        frames.add(start)
        frames.add(end)
      }
      if (previousCollision !== null && previousCollision >= start && previousCollision <= end) frames.add(previousCollision)
    }
  }
  for (const frame of frames) {
    yield { frame, pose: refinedPose(props.danceId, frameSeconds(frame), edits, lastFrame) }
  }
}
function validateRefinementDraft() {
  if (!refiningPose.value) {
    currentRefinementContacts.value = []
    refinementCollisionFrame.value = null
    return
  }
  refinementCollisionFrame.value = retargetStage.value?.firstCollision(collisionSamples(false)) ?? null
}
watch([refiningPose, refinementEdits], validateRefinementDraft, { flush:'post', deep:true })
function saveRetargetRefinement() {
  const run = activeRetargetRun.value
  if (!run || !refinementOpen.value || !root.value?.__getRefinementArrangement) return
  refinement.endGesture()
  if (!refinementDirty.value || refinementCollisionBlocked.value) return
  refinementCollisionFrame.value = retargetStage.value?.firstCollision(collisionSamples(true)) ?? null
  if (refinementCollisionFrame.value !== null) {
    seekSharedTimeline(frameSeconds(refinementCollisionFrame.value))
    return
  }
  const previous = run.refinement
  const previousArrangement = refinementArrangement
  refinementArrangement = { sourceRevision: sourceRevision.value, ...root.value.__getRefinementArrangement() }
  run.refinement = { id: 'refine-' + ++runIdSeq, edits: JSON.parse(JSON.stringify(refinementEdits.value)) }
  try {
    persistProcessingHistory()
  } catch {
    run.refinement = previous
    refinementArrangement = previousArrangement
    toast('无法保存精修，请检查浏览器存储空间')
    return
  }
  recordOperation(findDance(props.danceId), '保存重定向精修', run.model + ' · ' + run.refinement.edits.length + ' 处精修')
  toast('精修已保存')
}
function refinementShortcut(event) {
  if (!refiningPose.value || !(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return
  const key = event.key.toLowerCase()
  if (key !== 'z' && key !== 'y') return
  const target = event.target
  if (target !== document.body && !root.value?.contains(target)) return
  if (target.closest?.('input:not([type=range]),textarea,select,[contenteditable=true]')) return
  event.preventDefault()
  refinement.historyEdit(event.shiftKey || key === 'y')
}
watch([retargetModel,retargetRuns,sourceRevision],()=>{
  retargeted.value=hasCurrentRetarget(retargetModel.value)
},{deep:true,immediate:true})
const trainRuns = ref(savedHistory.trainRuns || [])
const simRuns = ref(savedHistory.simRuns || [])
const selectedTrainRunId = ref(null) // 某个 trainRun.id，决定下一次仿真基于哪次训练结果——必须先训练，不再支持跳过训练直接仿真
const focusedSimRunId = ref(null)
function persistProcessingHistory() {
  localStorage.setItem(historyKey, JSON.stringify({ retargetRuns: retargetRuns.value, trainRuns: trainRuns.value, simRuns: simRuns.value, sourceRevision: sourceRevision.value, refinementArrangement }))
}
watch([retargetRuns, trainRuns, simRuns, sourceRevision], () => {
  try { persistProcessingHistory() } catch { toast('处理记录未能保存到浏览器') }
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
  if (retargeting.value) return
  retargetModel.value = k
  retargeted.value = hasCurrentRetarget(k)
}
function previewRetargetModel(k) {
  if (!retargetRuns.value.some(r => r.model === k)) return
  selectRetargetModel(k)
  focusedPreview.value = 'retarget'
}
function runRetarget() {
  if (!actionCount.value || retargeting.value || pendingTransitionCount.value || transitionBusy.value) return
  if (refinementDirty.value) { toast('请先保存当前精修'); return }
  const revision = sourceRevision.value
  retargeting.value = true
  setTimeout(() => {
    retargeting.value = false
    if (revision !== sourceRevision.value) return
    retargeted.value = true
    const dance = findDance(props.danceId); if (dance && !availableResults(dance.id).length) dance.status = '重定向'
    const rm = robotModels[retargetModel.value]
    retargetRuns.value.push({ id: ++runIdSeq, model: retargetModel.value, label: rm.label, color: rm.color, sourceRevision:sourceRevision.value })
    recordOperation(findDance(props.danceId),'完成重定向',`目标机型：${retargetModel.value}`)
    requestAnimationFrame(() => {
      if (retargetSkelStop) retargetSkelStop()
      if (retargetCanvas.value) retargetSkelStop = startSkeletonPreview(retargetCanvas.value, { theme:'auto', color: rm.color })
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
function workflowStepWarning(key) {
  if(key==='pool' && actionCount.value===0)return '尚未添加动作，舞蹈编排未开始'
  if(key==='retarget' && !actionCount.value)return '尚未添加动作，重定向未开始'
  if(key==='retarget' && retargeting.value)return '重定向处理中，尚未完成'
  if(key==='retarget' && (pendingTransitionCount.value>0 || transitionBusy.value))return transitionBusy.value ? '动作过渡处理中' : `还有 ${pendingTransitionCount.value} 处动作过渡未处理`
  if(key==='retarget' && !retargeted.value)return '尚未完成当前编排、当前机型的重定向'
  if(key==='train' && !retargeted.value)return '请先完成当前编排、当前机型的重定向'
  if(key==='train' && processBusy.value)return '训练仿真处理中，尚未完成'
  if(key==='train' && (!laneSim.value || isStale(laneSim.value)))return '尚未完成当前编排、当前机型的训练仿真'
  return ''
}
const workflowSteps = computed(() => rightTabs.map(tab => {
  const warning = workflowStepWarning(tab.key)
  return {
    ...tab,
    warning,
    done: !warning && (tab.key === 'pool' && actionCount.value > 0 && activeRightTab.value !== 'pool' ||
      tab.key === 'retarget' && retargeted.value),
    select: () => selectWorkflowStep(tab.key),
  }
}))
const stagePrerequisite=computed(()=>{
  if(!['retarget','sim'].includes(focusedPreview.value))return null
  if(!actionCount.value)return {title:'还没有动作',message:'从动作库添加后，再进行重定向和仿真预览',action:'去添加动作',target:'pool',selector:'#atomicPoolPanel'}
  if(pendingTransitionCount.value>0 || transitionBusy.value)return {title:transitionBusy.value?'动作过渡处理中':'动作过渡尚未完成',message:'完成动作之间的过渡处理后，即可继续预览',action:'去处理过渡',target:'pool',selector:'#transitionToolBtn'}
  if(focusedPreview.value==='sim' && !retargeted.value)return {title:'尚未完成重定向',message:'请先完成当前编排、当前机型的重定向',action:'去完成重定向',target:'retarget',selector:'.retarget-generate'}
  return null
})
function resolveStagePrerequisite(){
  const prerequisite=stagePrerequisite.value
  if(!prerequisite)return
  selectWorkflowStep(prerequisite.target)
  nextTick(()=>{
    const target=root.value?.querySelector(prerequisite.selector)
    target?.scrollIntoView({block:'nearest',inline:'nearest'})
    target?.focus({preventScroll:true})
    target?.animate([{outline:'2px solid #f39a36',outlineOffset:'3px'},{outline:'2px solid transparent',outlineOffset:'3px'}],{duration:1400,iterations:2})
  })
}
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
  if (refinementDirty.value) { toast('请先保存当前精修'); return }
  const run = activeRetargetRun.value
  const sourceSnapshot = JSON.parse(JSON.stringify({ ...findDance(props.danceId), actions: root.value?.__getActions?.() || [],
    musicClips: root.value?.__getMusicClips?.() || [], duration: totalDur.value,
    retargetRunId: run?.id, retargetRefinement: run?.refinement, retargetDuration: refinementDuration.value }))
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
    if (localSimCanvas.value) localSimStop = startSkeletonPreview(localSimCanvas.value, { theme:'auto', color: robotModels[retargetModel.value].color, grid: true })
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
    if (simCanvas.value) simSkelStop = startSkeletonPreview(simCanvas.value, { theme:'auto', color: run.color, grid: true })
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
  refinementArrangement = null
  retargetRuns.value = []
  // 内容改动创建新的处理输入，旧处理结果和已引用执行资源保留。
  selectedTrainRunId.value = null
  focusedSimRunId.value = null
  if (retargetSkelStop) { retargetSkelStop(); retargetSkelStop = null }
  if (simSkelStop) { simSkelStop(); simSkelStop = null }
  focusedPreview.value = 'main' // 重定向/仿真结果被清空重来了，中间放大的画面如果还留着就是死画面，先关掉退回默认预览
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
const simulationRefinement = computed(() => {
  const run = focusedSimRun.value
  const snapshot = run?.sourceSnapshot
  if (run?.retargetModel !== 'G1' || !snapshot?.retargetRefinement) return undefined
  const lastFrame = refinementFrame(snapshot.retargetDuration, snapshot.retargetDuration)
  return { lastFrame, edits: clampRefinementTransitions(snapshot.retargetRefinement.edits, lastFrame) }
})
const simulationRefinementPose = computed(() => {
  if (focusedPreview.value !== 'sim' || !simulationRefinement.value) return undefined
  const { edits, lastFrame } = simulationRefinement.value
  return refinedPose(props.danceId, timelineTimeValue.value, edits, lastFrame)
})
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
  recordOperation(dance,'确认仿真结果',`${METHOD_LABELS[run.method]} · ${run.retargetModel} · 审核通过 · ${saved.version}`)
  toast(`已确认通过 · 当前 ${saved.version}`)
}
function rejectSim() {
  const run=focusedSimRun.value
  if(run)recordOperation(findDance(props.danceId),'确认仿真结果',`${METHOD_LABELS[run.method]} · ${run.retargetModel} · 审核未通过`)
  // 不通过就整个打回"编排中"——重定向/训练/仿真这些下游结果全部清空重来（resetDownstream 里已经
  // 会清掉 simRuns，所以不用单独给这条记录标 approved:false，反正马上就没了），
  // 不是简单退回"待训练"或"训练中"这类中间态。
  if (focusedSimRun.value) focusedSimRun.value.approved = false
  toast('当前仿真未通过，其他处理结果和已引用版本不受影响')
}

const focusedPreview = ref('main')
const compareOriginal = ref(false)
const originalBvhTarget = ref(null)
const originalBvhStatus = ref('')
const originalBvhLoading = '加载原始 BVH…'
const comparingOriginal = computed(() => focusedPreview.value === 'retarget' && compareOriginal.value && !stagePrerequisite.value)
watch(comparingOriginal, comparing => {
  if (comparing) root.value?.__refreshOriginalPreview?.()
}, { flush:'post' })

onMounted(() => {
  const el = root.value
  cleanupFns.push(mountEditorSidebar(el))
  let refreshPausedSplits=()=>{}
  let syncSourceMusic=()=>{}
  let sourceMusicExpanded=true
  let refreshTransitionHover=()=>{}
  let tabSignature = null
  function trackTabChanges() {
    const signature = JSON.stringify({ seq, musicClips, transitions })
    if(tabSignature !== null && tabSignature !== signature) { workspaceTab.markDirty(); isSaved.value=false }
    tabSignature=signature
  }
  const $ = (id) => el.querySelector('#' + id)
  const $$ = (sel) => el.querySelectorAll(sel)

  // ---- Three.js 真实 BVH 预览（先于下方素材预取初始化，避免 TDZ）----
  let onAtomicTimeUpdateCb = null
  let onAtomicLoadedCb = null
  let renderer, scene, camera, mixer, clock, currentRoot, currentHelper, currentAction
  let previewGrid
  function syncRealPreviewTheme() {
    const dark=document.body.classList.contains('theme-dark')
    if(previewGrid) {
      previewGrid.material.vertexColors=false
      previewGrid.material.color.set(dark ? '#33415c' : '#cbd5e1')
      previewGrid.material.transparent=true
      previewGrid.material.opacity=dark ? .8 : .7
      previewGrid.material.needsUpdate=true
    }
    if(currentHelper) {
      currentHelper.material.vertexColors=false
      currentHelper.material.color.set(dark ? '#8fa9e8' : '#5877b5')
      currentHelper.material.needsUpdate=true
    }
  }
  const previewThemeObserver=new MutationObserver(syncRealPreviewTheme)
  previewThemeObserver.observe(document.body,{attributes:true,attributeFilter:['class']})
  cleanupFns.push(()=>previewThemeObserver.disconnect())
  let atomicPlayingFlag = true
  let realPreviewActive = false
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
    previewGrid=new THREE.GridHelper(300, 15, 0xf5a623, 0x33415c)
    scene.add(previewGrid)
    syncRealPreviewTheme()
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
    syncRealPreviewTheme()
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
  let scrubSeekTime = 0, scrubBvhReady = false, scrubBvhError = ''
  function loadAtomicBvhAt(path, seekTime) {
    scrubSeekTime = seekTime
    scrubBvhReady = false
    scrubBvhError = ''
    if (comparingOriginal.value) originalBvhStatus.value = originalBvhLoading
    try {
      ensureScene()
    } catch (error) {
      if (!comparingOriginal.value) throw error
      scrubBvhError = '当前设备无法显示 BVH'
      originalBvhStatus.value = scrubBvhError
      return
    }
    atomicPlayingFlag = false // 由时间轴播放头驱动，不自行走帧
    const gen = ++loadGen
    loader.load(path, (result) => {
      if (gen !== loadGen) return
      swapInSkeleton(result.skeleton.bones[0])
      mixer = new THREE.AnimationMixer(currentRoot)
      currentAction = mixer.clipAction(result.clip)
      currentAction.setLoop(THREE.LoopOnce,1)
      currentAction.clampWhenFinished=true
      currentAction.play()
      currentAction.time = Math.max(0, Math.min(scrubSeekTime, result.clip.duration))
      mixer.update(0)
      frameSkeleton(currentRoot)
      scrubBvhReady = true
      if (comparingOriginal.value && originalBvhStatus.value === originalBvhLoading) originalBvhStatus.value = ''
    }, undefined, (err) => {
      if (gen !== loadGen) return
      scrubBvhError = '原始 BVH 加载失败'
      if (comparingOriginal.value && originalBvhStatus.value === originalBvhLoading) originalBvhStatus.value = scrubBvhError
      console.error('BVH加载失败', path, err)
    })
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
  // 新编排不默认选曲；已有音乐片段时恢复其原曲和选段。
  let musicIdx = null
  let trim = { start: 0, end: 20, locked: true }
  let selRange = { i0: 0, i1: 0 }
  let lastClickedIdx = 0
  let rangeAnchorIdx = null // 两端点选：点第一下定起点，点第二下（不用按 Shift）自动把中间的段落模板也一起选中
  let noMusicMode = false
  let manualBpm = 120
  // ---- 音乐片段轨道：不再是"选中即生效"的单一裁剪窗口，改成可以同时摆好几个独立片段——
  // 每个片段自己的源音乐区间（srcStart/srcEnd 可裁剪，速率保持不变）、
  // 在轨道上的位置(start，只能左右拖动挪，且跟 Premiere 音频轨一样不能互相叠在一起)、
  // 淡入淡出时长(fadeIn/fadeOut，拖片段内侧的小圆点调，各自最长 MAX_FADE 秒)都是独立的。
  // rate 字段还在但恒为 1，纯粹是给 syncMusicToTime 之类的换算公式复用，UI 上不再提供任何
  // 调整入口。pendingSel 是整曲波形上点出来的"待选区间"集合（{start,end} 数组，绝对秒数），
  // 边缘可以自由拖动调整、不锁死在时间段模板的固定边界上；相邻/重叠的区间会自动合并成一个。
  // 用来给"仅播放音乐"圈定预览范围，以及作为拖进音乐片段轨道的来源——点选/调整本身不直接
  // 改动轨道内容，只有真的拖进音乐片段轨道松手，才会新增一个片段。
  // 从节目编排页嵌套打开（带 danceId）时，把这支舞蹈记录里已经存着的音乐时间线载入进来；保存时再回写
  // （见顶部 confirmSaveModal），节目页据此判断舞蹈音乐和节目音乐是否对得上。
  const savedDance = findDance(props.danceId)
  const savedClips = refinementArrangement?.musicClips || savedDance?.musicClips || []
  let musicClips = savedClips.map(c => ({ ...c }))
  let clipIdSeq = musicClips.reduce((m, c) => Math.max(m, +c.id || 0), 0) + 1
  el.__getMusicClips = () => noMusicMode ? [] : musicClips.map(c => ({ ...c }))
  let pendingSel = []
  let selectedClipId = null
  if(musicClips.length && musicOptions[musicClips[0].musicIndex]) {
    const first=musicClips[0]
    musicIdx=first.musicIndex;selectedClipId=first.id
    trim={start:first.srcStart,end:first.srcEnd,locked:false}
    pendingSel=[{start:first.srcStart,end:first.srcEnd}]
  }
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

  const SEQTOOLS_COL_RESERVE = 114 // 108px 标签列 + 6px 实际间隙，播放头/网格/拖拽共用。
  function fmt(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') }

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

  const musicPicker = $('fullSongOverviewBlock')
  $('danceMusicTrackRow').after(musicPicker)
  musicPicker.style.display = 'none'
  $('zoomLane').classList.add('music-two-tier')
  $('musicWaveformBlock').classList.add('music-source-half')
  $('zoomLane').prepend($('musicWaveformBlock'))
  $('musicWaveformBlock').querySelector('.track-label').textContent='原曲素材'
  const sourceMusicSelect=$('musicSel')
  sourceMusicSelect.style.display=''; sourceMusicSelect.classList.add('source-music-select')
  sourceMusicSelect.setAttribute('aria-label','选择原曲音乐')
  sourceMusicSelect.title='选择音乐，再圈选片段添加到下半行'
  $('seqToolsCol').prepend(sourceMusicSelect)
  $('musicWaveformBlock').querySelector('.lanehead').append($('musicSourceUsageSummary'))
  musicPicker.querySelector('.lanehead-emphasis').append(musicPicker.querySelector('.field:has(#musicCombo)'))
  $('toggleOverviewBtn').hidden=false
  $('overviewWrap').style.display = ''
  function setSourceMusicExpanded(open) {
    sourceMusicExpanded=open
    $('zoomLane').classList.toggle('source-collapsed',!open)
    const button=$('musicTrackPickBtn')
    button.innerHTML=`<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${open ? 'm5 12 5-5 5 5' : 'm5 8 5 5 5-5'}"/></svg>`
    button.setAttribute('aria-expanded',String(open));button.setAttribute('aria-label',open ? '收起原曲素材行' : '展开原曲素材行')
    button.title=open ? '收起原曲素材行' : '展开原曲素材行'
  }
  setSourceMusicExpanded(true)
  const toggleMusicPicker = () => {
    const open=musicPicker.style.display==='none'
    musicPicker.style.display=open ? '' : 'none'
    if(open) { $('musicComboInput').focus(); openCombo() }
    renderGridOverlay()
  }
  $('toggleOverviewBtn').addEventListener('click', toggleMusicPicker)
  $('musicTrackPickBtn').addEventListener('click',()=>{setSourceMusicExpanded(!sourceMusicExpanded);renderGridOverlay()})
  $('emptyMusicChooseBtn').addEventListener('click', () => {
    setSourceMusicExpanded(true);musicSel.focus();musicSel.showPicker?.()
  })
  $('emptyMusicRandomBtn').addEventListener('click', () => {
    if (!musicOptions.length) return
    musicSel.value = String(Math.floor(Math.random() * musicOptions.length))
    musicSel.dispatchEvent(new Event('change'))
    const song = musicOptions[musicIdx]
    const sections = song.sections.filter(s => s.end > s.start)
    const section = sections[Math.floor(Math.random() * sections.length)] || { start:0, end:Math.min(20,song.duration) }
    trim.start=section.start; trim.end=section.end
    pendingSel=[{ start:section.start,end:section.end }]
    setSourceMusicExpanded(true)
    rebuildMusicView(); syncAll(); addSourceRanges(pendingSel); renderTimeRuler(); renderGridOverlay()
  })
  function addSourceRanges(ranges) {
    if(musicIdx===null || noMusicMode || !ranges.length) { toast('请先在原曲中选择片段'); return }
    pushUndo(snapshotSeq()); stopPlayback()
    let start=musicClipsEnd()
    for(const range of ranges) {
      const clip=newMusicClip(range.start,range.end,start)
      musicClips.push(clip); selectedClipId=clip.id; start+=musicClipDur(clip)
    }
    renderMusicClips(); syncSourceMusic()
  }
  $('addPendingMusicBtn').addEventListener('click',()=>addSourceRanges(pendingSel))
  $('musicTrackMuteBtn').addEventListener('click', () => {
    const audio = $('musicAudioEl')
    audio.muted = !audio.muted
    $('musicTrackMuteBtn').querySelector('.volume-waves').style.display = audio.muted ? 'none' : ''
    $('musicTrackMuteBtn').querySelector('.volume-muted').style.display = audio.muted ? '' : 'none'
    $('musicTrackMuteBtn').setAttribute('aria-pressed', String(audio.muted))
    $('musicTrackMuteBtn').title = audio.muted ? '取消静音' : '静音'
    $('musicTrackMuteBtn').setAttribute('aria-label', audio.muted ? '取消音乐静音' : '音乐静音')
  })
  el.querySelector('.beat-track-scroll').before($('seqToolsCol'))
  cleanupFns.push(bindDanceTimelineNavigator(el.querySelector('.beat-track-scroll'), $('tracksWrap'), () => { renderTimeRuler(); renderGridOverlay() }, () => refinementScale.value))
  const previewTransport = el.querySelector('.timeline-transport')
  previewTransport.classList.remove('timeline-transport')
  previewTransport.classList.add('preview-transport')
  el.querySelector('#previewColumn .window-content').appendChild(previewTransport)
  $('seqToolsCol').insertBefore($('transitionToolBtn'),$('shortcutHelpBtn'))
  el.querySelector('.transition-toolbar')?.remove()
  $('seqToolsCol').appendChild(el.querySelector('.track-size-presets'))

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
      const selected=pendingSel.some(r=>r.start<s.end && r.end>s.start)
      return `<div data-i="${i}" class="${selected ? 'is-source-selected' : ''}" style="width:${w}%; background:${sectionTypeColor(s.name)};" title="${s.name} · ${fmt(s.start)}–${fmt(s.end)}，点击选中后调整选框">${s.name}</div>`
    }).join('')
    $('musicSections').querySelectorAll('div[data-i]').forEach(div => {
      const i = +div.getAttribute('data-i')
      const sec = m.sections[i]
      div.addEventListener('click', () => { addPendingRange(sec.start, sec.end); lastClickedIdx = i; renderMusicSections() })
    })
    renderPendingOverlay()
    renderSelectionStatus()
  }
  // 待选区间的浮层：每个区间一个白底卡片+左右两条粗圆角手柄，手柄能拖动自由调整这个区间的
  // 起止时间(不再锁死在模板段落的固定边界)，拖完(pointerup)统一跑一遍 mergeIntervals，
  // 调整出来跟相邻区间重叠/贴上了就自动合并成一个，不会留两个紧挨着的独立区间。
  let pendingMoveCleanup=()=>{}
  cleanupFns.push(()=>pendingMoveCleanup())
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
      box.title = `${label} · ${fmt(r.start)}–${fmt(r.end)} · 共 ${(r.end-r.start).toFixed(1)}秒`
      // 左边写开始时间、右边写结束时间、中间写这段的持续时长——比压一个段落名字更有用，
      // 拖边缘调整范围的时候这三个数字会跟着实时刷新，直接看得到调整的结果。
      box.innerHTML = `<span class="pending-time start">${fmt(r.start)}</span><span class="pending-time dur">${fmt(r.end - r.start)}</span><span class="pending-time end">${fmt(r.end)}</span><span class="pending-edge left"></span><span class="pending-edge right"></span>`
      box.addEventListener('contextmenu', (e) => { e.preventDefault(); pendingSel.splice(idx, 1); renderMusicSections() })
      box.addEventListener('pointerdown', (e) => {
        if(e.button!==0 || e.target.closest('.pending-edge'))return
        e.preventDefault();e.stopPropagation();pendingMoveCleanup()
        const rect=$('musicLane').getBoundingClientRect(),startX=e.clientX
        const from={start:r.start,end:r.end},duration=from.end-from.start
        function move(ev) {
          const shift=(ev.clientX-startX)/Math.max(1,rect.width)*m.duration
          r.start=Math.max(0,Math.min(m.duration-duration,from.start+shift));r.end=r.start+duration
          renderPendingOverlay();renderSelectionStatus();syncSourceMusic()
        }
        function cleanup() {
          window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancel)
          pendingMoveCleanup=()=>{}
        }
        function up(){cleanup();pendingSel=mergeIntervals(pendingSel);renderMusicSections();syncSourceMusic()}
        function cancel(){r.start=from.start;r.end=from.end;up()}
        pendingMoveCleanup=cleanup
        window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancel)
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
    $('musicWave').innerHTML = heights.map(h => `<div class="wb" style="height:${h.toFixed(1)}px;background:rgba(95,164,89,.8)"></div>`).join('')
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
  function updateClipWave(div, c) {
    const wave = div.querySelector('.clip-wave')
    if (!wave) return
    const bins = Math.max(20, Math.min(6000, Math.ceil(div.getBoundingClientRect().width / 3)))
    const key = [bins, c.srcStart, c.srcEnd, c.musicIndex].join(':')
    if (wave.dataset.samples === key) return
    wave.dataset.samples = key
    const sectionsLayer = div.querySelector('.clip-section-colors')
    if (sectionsLayer) {
      sectionsLayer.replaceChildren()
      const songSections = clipMusic(c).sections || []
      const sourceLength = Math.max(.001, c.srcEnd - c.srcStart)
      songSections.forEach(section => {
        const from = Math.max(c.srcStart, section.start), to = Math.min(c.srcEnd, section.end)
        if (to <= from) return
        const band = document.createElement('span')
        band.style.left = ((from - c.srcStart) / sourceLength * 100) + '%'
        band.style.width = ((to - from) / sourceLength * 100) + '%'
        band.style.backgroundColor = musicSectionColor(songSections, (from + to) / 2) + '38'
        sectionsLayer.appendChild(band)
      })
    }
    const heights = sampleWave(clipMusic(c), c.srcStart, c.srcEnd, bins)
    wave.innerHTML = heights.map(h => `<div class="wb" style="height:${Math.max(5, Math.min(82, h / 48 * 82)).toFixed(1)}%"></div>`).join('')
  }
  function renderMusicClips() {
    const activeClips = noMusicMode ? [] : musicClips
    arrangementInfo.musicCount = activeClips.length
    arrangementInfo.musicNames = [...new Set(activeClips.map(c => clipMusic(c).name))]
    const musicRows = new Map()
    activeClips.forEach(c => {
      const key = c.musicIndex
      if (!musicRows.has(key)) musicRows.set(key, { key, name: clipMusic(c).name, parts: [], tempos: [], duration: 0 })
      const row = musicRows.get(key)
      row.duration += musicClipDur(c)
      row.parts.push(`${musicSourceTime(c.srcStart)}–${musicSourceTime(c.srcEnd)}`)
      if (Number(c.bpm) > 0 && !row.tempos.includes(Number(c.bpm))) row.tempos.push(Number(c.bpm))
    })
    arrangementInfo.musicRows = [...musicRows.values()].map(row => ({ ...row, range: row.parts.join('、'), tempo: row.tempos.length ? row.tempos.join('/') + ' BPM' : '节奏未设置' }))
    arrangementInfo.musicUsed = activeClips.reduce((sum, c) => sum + musicClipDur(c), 0)
    arrangementInfo.musicTempos = [...new Set(activeClips.map(c => Number(c.bpm)).filter(bpm => bpm > 0))]
    arrangementInfo.musicEnd = activeClips.reduce((end, c) => Math.max(end, (Number(c.start) || 0) + musicClipDur(c)), 0)
    const layer = $('musicClipsLayer')
    if (!layer) return
    $('zoomLaneEmptyHint').style.display = musicClips.length === 0 ? 'flex' : 'none'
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
      const maxFadeHere = Math.min(MAX_FADE, dur / 2)
      const fadeInPct = Math.min(c.fadeIn, maxFadeHere) / dur * 100
      const fadeOutPct = Math.min(c.fadeOut, maxFadeHere) / dur * 100
      div.innerHTML = `
        <div class="clip-section-colors" aria-hidden="true"></div>
        <span class="cliplabel">${clipFileLabel(c)} · ${c.bpm} BPM · ${c.beatsPerBar}/${c.beatUnit}</span>
        <div class="clip-wave music-wave"></div>
        <div class="clip-trim-preview"></div>
        <span class="clip-trim-edge left" title="拖动裁剪开头（不改变速度）"></span>
        <span class="clip-trim-edge right" title="拖动裁剪结尾（不改变速度）"></span>
        <div class="fade-shade fade-in" style="width:${fadeInPct}%"></div>
        <div class="fade-shade fade-out" style="width:${fadeOutPct}%"></div>
        <span class="fade-handle fade-handle-in" style="left:max(10px,${fadeInPct}%)" title="拖拽调整淡入时长（最长 ${MAX_FADE}s）"></span>
        <span class="fade-handle fade-handle-out" style="right:max(10px,${fadeOutPct}%)" title="拖拽调整淡出时长（最长 ${MAX_FADE}s）"></span>
      `
      clipDivs[c.id] = div
      layer.appendChild(div)
      attachClipEvents(div, c)
    })
    renderBeatEditor()
    refreshTrackGeometry()
    renderTimeRuler()
    renderGridOverlay()
    trackTabChanges()
    syncSourceMusic()
  }
  function refreshTrackGeometry() {
    const denom = curDenom()
    musicClips.forEach(c => {
      const div = clipDivs[c.id]
      if (!div) return
      div.style.left = (c.start / denom * 100) + '%'
      div.style.width = (musicClipDur(c) / denom * 100) + '%'
      updateClipWave(div, c)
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
    const scroll = el.querySelector('.beat-track-scroll')
    const oldWidth = $('tracksWrap').getBoundingClientRect().width
    const centerRatio = (scroll.scrollLeft + scroll.clientWidth / 2) / Math.max(1, oldWidth)
    $('tracksWrap').style.width = (Number($('beatZoom').value) * 100) + '%'
    scroll.scrollLeft = Math.max(0, centerRatio * $('tracksWrap').getBoundingClientRect().width - scroll.clientWidth / 2)
    renderGridOverlay()
  })
  $$('[data-track-size]').forEach(btn => btn.addEventListener('click', () => {
    el.style.setProperty('--editor-track-height', ({1:40,2:56,4:80}[btn.dataset.trackSize]) + 'px')
    $$('[data-track-size]').forEach(item => item.setAttribute('aria-pressed', String(item === btn)))
    refreshTrackGeometry(); renderGridOverlay()
  }))
  function splitMusicClipAt(c, t) {
    if (!c || t <= c.start + 0.15 || t >= c.start + musicClipDur(c) - 0.15) {
      toast('请在音乐片段内部选择分割位置，两侧至少保留 0.15 秒'); return
    }
    pushUndo(snapshotSeq())
    const sourceCut = c.srcStart + (t - c.start) * c.rate
    const right = { ...c, id: clipIdSeq++, start: t, srcStart: sourceCut, fadeIn: 0 }
    c.srcEnd = sourceCut; c.fadeOut = 0
    c.fadeIn = Math.min(c.fadeIn, musicClipDur(c) / 2)
    right.fadeOut = Math.min(right.fadeOut, musicClipDur(right) / 2)
    musicClips.push(right); selectedClipId = right.id
    renderMusicClips()
    toast('音乐已分割，可分别移动、裁剪或删除，播放速度不变')
  }
  const splitSelectedMusic = () => splitMusicClipAt(musicClips.find(c => c.id === selectedClipId), phPos / 100 * curDenom())
  $('splitMusicBeatBtn').addEventListener('click', splitSelectedMusic)
  $('splitMusicToolBtn').addEventListener('click', splitSelectedMusic)
  // 跟 Premiere 的音频轨道同一套规则：片段之间不能叠在一起。片段本体只能左右挪位置（挪的时候
  // 会被左右相邻片段"顶住"，顶到邻居的边缘就不能再往那边挪了，靠这个实现"拼接"的手感），
  // 两端下半部的竖柄裁剪源区间，不变速；拖动时保留原波形，用灰色标记将移除的部分，松手才提交。
  // 内侧两个小圆点 = 调淡入淡出时长，各自最长 MAX_FADE 秒、且不能超过片段自身时长的一半
  // （不然两个淡变区间会互相盖过去）。
  function attachClipEvents(div, c) {
    div.addEventListener('pointerdown', () => { selectionTrack = 'music' })
    div.addEventListener('click', (e) => {
      if (e.target.closest('.fade-handle, .clip-trim-edge')) return
      selectedClipId = c.id
      musicIdx=c.musicIndex; noMusicMode=false; musicSel.value=String(musicIdx)
      pendingSel=[{start:c.srcStart,end:c.srcEnd}]; syncComboLabel(); renderMusicSections(); renderWave(); syncSourceMusic()
      renderMusicClips()
    })
    div.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      pushUndo(snapshotSeq())
      musicClips = musicClips.filter(x => x.id !== c.id)
      if (selectedClipId === c.id) selectedClipId = null
      renderMusicClips(); renderTimeRuler(); renderGridOverlay()
      toast('已从音乐片段轨道移除')
    })
    const body = div
    let mode = null, startX = 0, startState = null, moveLeftBound = 0, moveRightBound = Infinity
    let trimDelta = 0
    function beginDrag(e, m) {
      mode = m
      trimDelta = 0
      startX = e.clientX
      startState = { start: c.start, srcStart: c.srcStart, srcEnd: c.srcEnd, fadeIn: c.fadeIn, fadeOut: c.fadeOut, denom: curDenom() }
      if (m === 'move' || m === 'trim-left' || m === 'trim-right') {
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
      div.classList.add('selected')
      try { div.setPointerCapture(e.pointerId) } catch (_) {}
      e.preventDefault()
      e.stopPropagation()
    }
    body.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      if (bladeMode && !e.target.closest('.fade-handle, .clip-trim-edge')) {
        e.preventDefault(); e.stopPropagation()
        const rect = $('zoomLane').getBoundingClientRect()
        splitMusicClipAt(c, (e.clientX - rect.left) / rect.width * curDenom())
        return
      }
      if (e.target.closest('.fade-handle-in')) { beginDrag(e, 'fade-in'); return }
      if (e.target.closest('.fade-handle-out')) { beginDrag(e, 'fade-out'); return }
      if (e.target.closest('.clip-trim-edge.left')) { beginDrag(e, 'trim-left'); return }
      if (e.target.closest('.clip-trim-edge.right')) { beginDrag(e, 'trim-right'); return }
      beginDrag(e, 'move')
    })
    body.addEventListener('pointermove', (e) => {
      if (!mode) return
      const denom = curDenom()
      const lane = $('zoomLane')
      const rect = lane.getBoundingClientRect()
      const deltaSec = (e.clientX - startX) / rect.width * startState.denom
      if (mode === 'trim-left' || mode === 'trim-right') {
        const originalDur = (startState.srcEnd - startState.srcStart) / c.rate
        const isLeft = mode === 'trim-left'
        const lowerBound = isLeft
          ? Math.max(-startState.srcStart / c.rate, moveLeftBound - startState.start)
          : Math.max(-(clipMusic(c).duration - startState.srcEnd) / c.rate,
            startState.start + originalDur - moveRightBound)
        trimDelta = Math.max(lowerBound, Math.min(Math.max(0, originalDur - 0.15), isLeft ? deltaSec : -deltaSec))
        // 缩短时保留旧区域并标灰；向外恢复时实时补回源波形，但松手前不修改数据。
        const extension = Math.min(0, trimDelta)
        const visual = {
          ...c,
          start: startState.start + (isLeft ? extension : 0),
          srcStart: startState.srcStart + (isLeft ? extension * c.rate : 0),
          srcEnd: startState.srcEnd - (isLeft ? 0 : extension * c.rate)
        }
        const visualDur = originalDur - extension
        div.style.left = (visual.start / startState.denom * 100) + '%'
        div.style.width = (visualDur / startState.denom * 100) + '%'
        updateClipWave(div, visual)
        const shade = div.querySelector('.clip-trim-preview')
        shade.style.left = mode === 'trim-left' ? '0' : 'auto'
        shade.style.right = mode === 'trim-right' ? '0' : 'auto'
        shade.style.width = (Math.max(0, trimDelta) / originalDur * 100) + '%'
        div.classList.add('is-trimming')
        div.querySelector(mode === 'trim-left' ? '.clip-trim-edge.left' : '.clip-trim-edge.right')
          .style[mode === 'trim-left' ? 'left' : 'right'] = (Math.max(0, trimDelta) / originalDur * 100) + '%'
        const inPct = Math.min(c.fadeIn, visualDur / 2) / visualDur * 100
        const outPct = Math.min(c.fadeOut, visualDur / 2) / visualDur * 100
        div.querySelector('.fade-in').style.width = inPct + '%'
        div.querySelector('.fade-out').style.width = outPct + '%'
        div.querySelector('.fade-handle-in').style.left = 'max(10px,' + inPct + '%)'
        div.querySelector('.fade-handle-out').style.right = 'max(10px,' + outPct + '%)'
        return
      }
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
      div.querySelector('.fade-handle-in').style.left = 'max(10px,' + inPct + '%)'
      div.querySelector('.fade-handle-out').style.right = 'max(10px,' + outPct + '%)'
      refreshTrackGeometry(); renderTimeRuler(); renderGridOverlay()
    })
    function finishDrag(e, cancel = false) {
      if (!mode) return
      if (cancel) {
        const { denom, ...original } = startState
        Object.assign(c, original)
      } else if (mode === 'trim-left' || mode === 'trim-right') {
        if (mode === 'trim-left') {
          c.srcStart = startState.srcStart + trimDelta * c.rate
          c.start = startState.start + trimDelta
        } else c.srcEnd = startState.srcEnd - trimDelta * c.rate
        const maxFade = Math.min(MAX_FADE, musicClipDur(c) / 2)
        c.fadeIn = Math.min(c.fadeIn, maxFade)
        c.fadeOut = Math.min(c.fadeOut, maxFade)
        if (trimDelta > 0) toast('已裁剪 ' + trimDelta.toFixed(2) + ' 秒，播放速度不变')
        else if (trimDelta < 0) toast('已恢复 ' + (-trimDelta).toFixed(2) + ' 秒原音乐，播放速度不变')
      }
      mode = null
      try { div.releasePointerCapture(e.pointerId) } catch (_) {}
      renderMusicClips()
    }
    body.addEventListener('pointerup', e => finishDrag(e))
    body.addEventListener('pointercancel', e => finishDrag(e, true))
    body.addEventListener('lostpointercapture', e => finishDrag(e, true))
  }
  // 音乐轨道不再画节拍分割（之前的"八"分段条+编号，缩远了糊成一片，缩近了又太占地方，
  // 干脆去掉——节拍参考音开关/BPM 数值还在，只是不在音乐轨道上画出来了），这里只保留
  // 轨道标签文字的更新。
  function renderZoomBeatTicks() {} // 轨道底部的大字歌名水印去掉了（会跟"还没有音乐片段"的提示文字重叠），这里不再需要更新任何东西

  function niceStep(duration) {
    const target = 7
    const raw = duration / target
    const steps = [.05, .1, .2, .5, 1, 2, 5, 10, 15, 20, 30, 60, 90, 120, 180, 300, 600]
    for (const s of steps) if (s >= raw) return s
    return steps[steps.length - 1]
  }
  function fmtTC(sec, subsecond) {
    const fraction = subsecond ? '.' + String(Math.round(sec * 100) % 100).padStart(2, '0') : ''
    sec = Math.max(0, subsecond ? Math.floor(Math.round(sec * 100) / 100) : Math.round(sec))
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + fraction
  }
  function renderTimeRuler() {
    const windowDur = curDenom()
    const ruler = $('timeRuler')
    const scroll = ruler.closest('.beat-track-scroll')
    const reserve = ruler.getBoundingClientRect().left - scroll.getBoundingClientRect().left + scroll.scrollLeft
    const laneWidth = Math.max(1, ruler.clientWidth)
    const start = scroll.scrollLeft / laneWidth * windowDur
    const visible = Math.min(windowDur, Math.max(1, scroll.clientWidth - reserve) / laneWidth * windowDur)
    const step = niceStep(visible)
    const minorStep = step / 5
    const firstTick = Math.max(0, Math.floor((start - visible / 2) / minorStep))
    const lastTick = Math.floor(Math.min(windowDur, start + 1.5 * visible) / minorStep + 1e-6)
    let html = ''
    for (let tick = firstTick; tick <= lastTick; tick++) {
      const t = tick * minorStep
      const pct = t / windowDur * 100
      const isMajor = tick % 5 === 0
      html += `<div class="ruler-tick${isMajor ? ' major' : ''}" style="left:${pct}%;"></div>`
      if (isMajor) {
        let posStyle
        if (pct < 2) posStyle = 'left:0; transform:none;'
        else if (pct > 98) posStyle = `left:${pct}%; transform:translateX(-100%);`
        else posStyle = `left:${pct}%; transform:translateX(-50%);`
        html += `<span class="ruler-tclabel" style="${posStyle}">${fmtTC(t, step < 1)}</span>`
      }
    }
    ruler.innerHTML = html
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
    const actionBottom = actionLaneEl.getBoundingClientRect().bottom
    const top = topRect.top - wrapRect.top
    const height = Math.max(0, actionBottom - topRect.top)
    overlay.style.top = top + 'px'
    overlay.style.height = height + 'px'
    // 播放头的三角手柄要卡在标尺上(参考图里的样子)，所以播放头这根竖线的起点用标尺顶部，而不是音乐片段轨道顶部；
    // 往下仍然一路延伸穿过两条轨道到底部，这样标尺+两条轨道始终显示同一个播放位置。
    const rulerTopRect = rulerEl.getBoundingClientRect()
    const phTop = rulerTopRect.top - wrapRect.top
    const phOverlay = $('playheadOverlay')
    phOverlay.style.top = phTop + 'px'
    phOverlay.style.height = Math.max(0, actionBottom - rulerTopRect.top) + 'px'
    // 工具列顶部跟播放头竖线一样对齐标尺顶部（不是音乐片段轨道顶部），底部仍然到动作序列轨道底，
    // 这样工具列跟标尺+两条轨道是同一个起讫区间，视觉上完全对得上。
    const toolsCol = $('seqToolsCol')
    if (toolsCol) { toolsCol.style.top = phTop + 'px'; toolsCol.style.height = Math.max(0, actionBottom - rulerTopRect.top) + 'px' }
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
    const rulerRect=$('timeRuler').getBoundingClientRect()
    const base = rulerRect.left-wrapRect.left
    const laneWidth = rulerRect.width
    overlay.style.left = (base + phPos / 100 * laneWidth) + 'px'
    if(editingLocked.value && timelinePlaying.value){
      const scroll=wrap.closest('.beat-track-scroll'),rect=scroll.getBoundingClientRect()
      const cursor=wrapRect.left+base+phPos/100*laneWidth
      const left=rect.left+base+12,right=rect.right-20
      if(cursor<left || cursor>right)scroll.scrollLeft+=cursor-(left+(right-left)*.3)
    }
    refreshPausedSplits()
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
      fill.style.width = (meterLevel * 100).toFixed(1) + '%'
      return
    }
    const data = new Uint8Array(analyser.fftSize)
    analyser.getByteTimeDomainData(data)
    let sumSq = 0
    for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sumSq += v * v }
    const rms = Math.sqrt(sumSq / data.length)
    const db = 20 * Math.log10(Math.max(.001, rms))
    const target = Math.max(0, Math.min(1, (db + 60) / 60))
    meterLevel = target > meterLevel ? target : meterLevel - (meterLevel - target) * 0.15 // 快起慢落
    fill.style.width = (meterLevel * 100).toFixed(1) + '%'
    fill.parentElement.title = `音频电平 ${db <= -60 ? '−∞' : db.toFixed(1)} dBFS`
  }
  meterRaf = requestAnimationFrame(updateMeter)
  cleanupFns.push(() => { if (meterRaf) cancelAnimationFrame(meterRaf); if (audioCtx) audioCtx.close().catch(() => {}) })

  // Selecting a source only prepares its first section; adding is an explicit edit.
  function selectDefaultSourceRange() {
    pendingSel = [{ start: trim.start, end: trim.end }]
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
    selectDefaultSourceRange()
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
    if (p.isDemo) return Promise.resolve(p.duration)
    return getAtomicDuration(p.bvh).then(d => { naturalDur[name] = d; return d })
  }
  poolItems.forEach(p => { getAtomicDuration(p.bvh).then(d => { naturalDur[p.name] = d }).catch(() => {}) })

  const pool = poolItems.map(p => p.name)
  const actionPalette = ['#2dd6c4', '#f5a623', '#9a7bff', '#ff6b9d', '#3ddc84', '#5b9bff']
  const actionColors = {}
  pool.forEach((p, i) => { actionColors[p] = actionPalette[i % actionPalette.length] })
  function colorForAction(name) { return actionColors[name] || '#8fa3bd' }

  let seq = (refinementArrangement?.actions || savedDance?.actions || []).map((action, index) => ({
    ...action, id: Number.isFinite(Number(action.id)) ? Number(action.id) : index + 1,
  }))
  el.__getActions = () => seq.map(a => ({ ...a }))
  el.__getRefinementArrangement = () => JSON.parse(JSON.stringify({ actions: seq, musicClips, transitions }))
  const poolCats = ['全部', ...new Set(poolItems.map(p => p.cat))]
  let poolCatActive = '全部'
  function renderPoolCatFilter() {
    $('poolCatFilter').innerHTML = poolCats.map(c => `<button type="button" class="sectionchip ${c === poolCatActive ? 'in-range' : ''}" data-c="${c}">${c}</button>`).join('')
    $('poolCatFilter').querySelectorAll('.sectionchip').forEach(btn => {
      btn.addEventListener('click', () => { poolCatActive = btn.getAttribute('data-c'); renderPoolCatFilter(); renderActionPool() })
    })
  }
  let stopPoolCards = () => {}
  const favoriteStorageKey = 'dance-editor-action-favorites'
  let favoriteActions = new Set()
  try {
    const saved = JSON.parse(localStorage.getItem(favoriteStorageKey) || '[]')
    if (Array.isArray(saved)) favoriteActions = new Set(saved.filter(value => typeof value === 'string'))
  } catch { /* 本地标记不可用时仍允许编辑 */ }
  cleanupFns.push(() => stopPoolCards())
  cleanupFns.push(watch([poolAutoPlay, poolFavoritesOnly,materialSort,materialSortDescending], () => renderActionPool()))
  function renderActionPool() {
    stopPoolCards()
    const kw = $('poolSearch').value.trim().toLowerCase()
    const filtered = poolItems.filter(p => (!poolFavoritesOnly.value || favoriteActions.has(p.name))
      && (poolCatActive === '全部' || p.cat === poolCatActive) && matchesSearch(kw, p.name, p.cat))
    const sortValue=p=>{
      const meta=[...humanActions,...robotActions].find(a=>(a.arrangementName || a.name)===p.name)
      if(materialSort.value==='name') return p.name
      if(materialSort.value==='duration') return naturalDur[p.name] || meta?.duration || 0
      const index=poolItems.indexOf(p)
      return meta?.createdAt || p.createdAt || `2026-11-${String(16-index%12).padStart(2,'0')} ${String(9+index%9).padStart(2,'0')}:${String(index*13%60).padStart(2,'0')}`
    }
    filtered.sort((a,b)=>{const x=sortValue(a),y=sortValue(b);return (materialSortDescending.value?-1:1)*(typeof x==='number'?x-y:String(x).localeCompare(String(y),'zh-CN',{numeric:true}))})
    $('poolEmptyNote').style.display = filtered.length ? 'none' : 'block'
    // 方框内部（背景）和边框都是中性色，跟节目库那边"舞蹈库"卡片的配色统一，不跟着动作变——
    // 区分不同动作靠前面那个小圆点（colorForAction），卡片本身的颜色不承担区分功能。
    $('actionPool').innerHTML = filtered.map(p => {
      const c = colorForAction(p.name)
      const meta = [...humanActions, ...robotActions].find(a => (a.arrangementName || a.name) === p.name)
      const safe = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
      const duration = naturalDur[p.name] || meta?.duration
      // 缺少历史记录的内置素材使用固定示例数据，仅供原型展示；真实记录优先。
      const demoIndex = poolItems.indexOf(p)
      const demoCreator = ['陈晨', '李欣', '王宇', '张悦'][demoIndex % 4]
      const demoTime = `2026-11-${String(16 - demoIndex % 12).padStart(2, '0')} ${String(9 + demoIndex % 9).padStart(2, '0')}:${String(demoIndex * 13 % 60).padStart(2, '0')}`
      const creator = meta?.creator || p.creator || demoCreator
      const createdAt = meta?.createdAt || p.createdAt || demoTime
      const sourceText = `${creator} · ${createdAt}`
      const sourceTitle = `添加人：${creator} · 添加时间：${createdAt}${(!meta?.creator && !p.creator) || (!meta?.createdAt && !p.createdAt) ? '（原型示例）' : ''}`
      return `
      <div class="chip action-material-card"><div class="action-card-head">
        <span class="chip-name" title="${safe(p.name)}">${safe(p.name)}</span><span class="action-card-duration" data-duration-name="${safe(p.name)}">${duration ? Number(duration).toFixed(1)+'s' : '读取时长…'}</span>
      </div><div class="action-card-tags"><span>${safe(p.cat)}</span></div><div class="action-card-footer"><span class="action-card-meta" title="${safe(sourceTitle)}">${safe(sourceText)}</span><div class="chipbtns">
        <span class="chip-used" data-used-name="${safe(p.name)}" style="color:${c};" role="img" hidden><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4 10-10" /></svg></span>
        <button class="btn small ghost" data-act="preview" data-name="${safe(p.name)}" data-bvh="${safe(p.bvh || '')}" title="${poolAutoPlay.value ? '在左侧大屏预览' : '预览动作'}" aria-label="预览动作"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12C4.7 8.2 8 6.3 12 6.3s7.3 1.9 9.5 5.7c-2.2 3.8-5.5 5.7-9.5 5.7S4.7 15.8 2.5 12Z"/><circle cx="12" cy="12" r="2.7"/></svg></button>
        <button class="btn small ghost" data-act="add" data-name="${safe(p.name)}" title="加入序列" style="font-size:15px; font-weight:800; line-height:1;">+</button>
      </div></div></div>`
    }).join('')
    $('actionPool').querySelectorAll('[data-act="preview"]').forEach(btn => {
      btn.addEventListener('click', () => {
        $('actionPool').querySelectorAll('.action-material-card').forEach(card => card.classList.remove('is-selected'))
        btn.closest('.action-material-card').classList.add('is-selected')
        previewAtomic(btn.getAttribute('data-name'), btn.getAttribute('data-bvh'))
      })
    })
    $('actionPool').querySelectorAll('[data-act="add"]').forEach(btn => {
      btn.addEventListener('click', () => addAction(btn.getAttribute('data-name')))
    })
    stopPoolCards = mountEditorCardPreviews($('actionPool'), '.chip', poolAutoPlay.value)
    $('actionPool').querySelectorAll('.action-material-card').forEach(card => {
      let cover = card.querySelector('.editor-card-preview')
      if (!cover) {
        cover = document.createElement('div')
        cover.className = 'editor-card-preview static-action-thumbnail'
        cover.innerHTML = '<svg viewBox="0 0 80 88" width="80" height="88" fill="none" stroke="#899ab8" stroke-width="1.6" stroke-linecap="round"><circle cx="40" cy="17" r="5"/><path d="M40 22v30m-12-23h24M28 29l-6 21m30-21 6 21M40 52l-10 25m10-25 10 25"/></svg>'
        card.prepend(cover)
      }
      const previewActions = document.createElement('div')
      previewActions.className = 'action-preview-actions'
      previewActions.append(card.querySelector('[data-act="preview"]'))
      const addButton = card.querySelector('[data-act="add"]')
      addButton.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
      addButton.setAttribute('aria-label', '加入序列')
      const favoriteName = addButton.dataset.name
      const favoriteButton = document.createElement('button')
      favoriteButton.type = 'button'
      favoriteButton.className = 'action-favorite-btn'
      favoriteButton.dataset.act = 'favorite'
      favoriteButton.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg>'
      const syncFavorite = () => {
        const marked = favoriteActions.has(favoriteName)
        card.classList.toggle('is-favorite', marked)
        favoriteButton.setAttribute('aria-pressed', String(marked))
        favoriteButton.title = marked ? '取消爱心标记' : '爱心标记'
        favoriteButton.setAttribute('aria-label', favoriteButton.title)
      }
      favoriteButton.addEventListener('click', event => {
        event.stopPropagation()
        if (favoriteActions.has(favoriteName)) favoriteActions.delete(favoriteName)
        else favoriteActions.add(favoriteName)
        syncFavorite()
        try { localStorage.setItem(favoriteStorageKey, JSON.stringify([...favoriteActions])) } catch { toast('标记已更新，但无法在此浏览器中保存') }
        updateStatsOnly()
        if (poolFavoritesOnly.value) renderActionPool()
      })
      syncFavorite()
      previewActions.append(favoriteButton)
      addButton.classList.add('action-preview-add')
      previewActions.append(addButton)
      cover.after(previewActions)
    })
    $('actionPool').querySelectorAll('[data-duration-name]').forEach(label => {
      ensureAtomicDuration(label.dataset.durationName).then(d => { if(label.isConnected) label.textContent=d.toFixed(1)+'s' }).catch(() => { if(label.isConnected) label.textContent='时长未知' })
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
  const libraryAssetUrls = new Map()
  cleanupFns.push(() => libraryAssetUrls.forEach(entry => URL.revokeObjectURL(entry.url)))
  const availableHumanActions = () => humanActions.filter(action => (action.status === '已启用' || (action.generationTaskId && action.status === '待验证'))
    && (!currentAccount.value?.org || action.org === currentAccount.value.org))
  function newPoolItem(action) {
    const currentAsset = libraryAssetUrls.get(action.id)
    let url = currentAsset?.url
    if (action.bvhText !== currentAsset?.text) {
      if (url) URL.revokeObjectURL(url)
      url = action.bvhText ? URL.createObjectURL(new Blob([action.bvhText], { type:'text/plain' })) : undefined
      if (url) libraryAssetUrls.set(action.id, { text:action.bvhText, url })
      else libraryAssetUrls.delete(action.id)
    }
    const name = action.arrangementName || action.name
    const cat = getActionTags(action).find(tag => ['上肢','下肢','全身','头部'].includes(tag)) || '其他'
    return { name, cat, bvh:url, isDemo:!url, duration:action.duration, createdAt:action.createdAt, asset:action }
  }
  const builtInPool = [...poolItems]
  cleanupFns.push(watch(availableHumanActions, list => {
    const availableIds = new Set(list.map(action => action.id))
    libraryAssetUrls.forEach((entry, id) => {
      if (!availableIds.has(id)) { URL.revokeObjectURL(entry.url); libraryAssetUrls.delete(id) }
    })
    const byName = new Map(builtInPool.map(item => [item.name, item]))
    for (const action of list) {
      const item = newPoolItem(action)
      if (!byName.has(item.name)) {
        byName.set(item.name, item)
        naturalDur[item.name] = action.duration
      }
      actionColors[item.name] ||= action.color || '#8fa3bd'
    }
    poolItems.splice(0, poolItems.length, ...byName.values())
    pool.splice(0, pool.length, ...poolItems.map(item => item.name))
    poolCats.splice(1, poolCats.length, ...new Set(poolItems.map(item => item.cat)))
    if (!poolCats.includes(poolCatActive)) poolCatActive = '全部'
    renderPoolCatFilter(); renderActionPool()
  }, { immediate:true, deep:true }))

  let atomicPlaying = true
  function previewAtomic(name, bvhPath) {
    selectedMaterial.value = { name, bvh: bvhPath }
    largeMaterialPreview.value = poolAutoPlay.value
  }
  $('atomicPlayBtn').addEventListener('click', function () {
    atomicPlaying = !atomicPlaying
    this.textContent = atomicPlaying ? '⏸' : '▶'
    this.title = atomicPlaying ? '暂停' : '播放'
    setAtomicPlaying(atomicPlaying)
  })

  function loadRealBvhText(text, label) {
    if(editingLocked.value)return
    showRealPreview(true)
    focusedPreview.value = 'main'
    scrubLoadedName = null
    $('editLabel').textContent = label
    atomicPlaying = true
    $('atomicPlayBtn').textContent = '⏸'
    onAtomicLoadedCb = (ok, lbl, dur) => { $('editLabel').textContent = ok ? `${lbl} · ${dur.toFixed(2)}s` : `加载失败：${lbl}` }
    loadAtomicBvhFromText(text, label)
  }

  let nextSeqId = seq.reduce((max, action) => Math.max(max, Number(action.id) || 0), 0) + 1
  let skelStop0 = null
  let emptySkelStop = null
  cleanupFns.push(() => { emptySkelStop?.(); emptySkelStop = null })
  function updatePreviewEmptyState() {
    const has = seq.length > 0
    if (!has) { realPreviewActive = false; atomicPlayingFlag = false; loadGen++ }
    $('previewEmptyHint').style.display = has ? 'none' : 'flex'
    $('emptyIdleCanvas').style.display = has ? 'none' : ''
    if (!has && !emptySkelStop) {
      emptySkelStop = startSkeletonPreview($('emptyIdleCanvas'), { color:'#7895a8', theme:'auto', grid:true })
      emptySkelStop.setPlaying(false)
    }
    if (has && emptySkelStop) { emptySkelStop(); emptySkelStop = null }
    $('editBadge').style.display = has ? '' : 'none'
    $('editLabel').style.display = has ? '' : 'none'
    $('skelCanvas').style.display = has && !realPreviewActive ? '' : 'none'
    $('atomicSkelCanvas').style.display = has && realPreviewActive ? '' : 'none'
    $('actionLaneEmptyHint').style.display = has ? 'none' : 'flex'
    if (has && !skelStop0) skelStop0 = startSkeletonPreview($('skelCanvas'), { theme:'auto', color: '#2dd6c4' })
    if (!has && skelStop0) { skelStop0(); skelStop0 = null }
  }
  const lane = $('actionLane')
  const actionLaneContent = $('actionLaneContent')
  const MIN_GAP = 0
  const MIN_RATE = 0.2, MAX_RATE = 3.0
  const MAX_TRANSITION_FRAC = 0.85

  // 过渡强度以「占右边动作自身时长的比例」保存（blendFraction），而不是写死的绝对秒数：
  // 这样拖动调整左右任一动作的时长（reshandle）时，过渡时长会按这个比例自动跟着变长/变短，
  // 不需要用户在动作变短之后手动回来重新调过渡；生成完整预览/单段补帧时也是实时按当前动作
  // 时长换算出秒数再传给后端，保证请求的过渡时长永远和当前时间轴状态一致。
  let transitions = { ...(refinementArrangement?.transitions || savedDance?.transitions || {}) }
  let transitionHoverTargets=[]
  function getSortedSeq() { return [...seq].sort((a, b) => a.start - b.start) }
  function ensureTransition(leftId, rightDur) {
    if (!transitions[leftId]) {
      const defaultFrac = rightDur ? Math.min(MAX_TRANSITION_FRAC, 0.4 / rightDur) : 0.15
      transitions[leftId] = { halflife: 0.1, blendFraction: defaultFrac, status: 'idle', resultText: null, errMsg: '' }
    }
    return transitions[leftId]
  }
  function blendSecondsOf(tr, rightDur) { return tr.blendFraction * rightDur }
  function transitionKey(left, right, tr) {
    return JSON.stringify([left.id, right.id, left.name, right.name, left.start, right.start, left.dur, right.dur, left.rate, right.rate, tr.halflife, tr.blendFraction])
  }
  function continuousSourcePair(left,right) {
    return left.name===right.name && Math.abs((left.rate||1)-(right.rate||1))<.001 && Math.abs(right.start-left.start-left.dur)<.03 && Math.abs((right.clipOffset||0)-(left.clipOffset||0)-left.dur*(left.rate||1))<.03
  }
  function transitionReady(left,right,tr) { return tr.status==='ready' && !!tr.resultText && tr.resultKey===transitionKey(left,right,tr) }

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
  function curDenom() { return timelineViewportDuration(Math.max(spanEnd(), musicClipsEnd())) }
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
    const left = { ...b, dur: atTime - b.start, sourceEdited:true }
    const right = { ...b, id: nextSeqId++, start: atTime, dur: b.start + b.dur - atTime, clipOffset: localSplit, sourceEdited:true }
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
    const target = $('splitTrackTarget').value
    const music = musicClips.find(c => t > c.start + 0.15 && t < c.start + musicClipDur(c) - 0.15)
    const idx = seq.findIndex(b => t > b.start + MIN_CUT_PIECE && t < b.start + b.dur - MIN_CUT_PIECE)
    if ((target === 'action' && idx < 0) || (target === 'music' && !music) || (target === 'all' && idx < 0 && !music)) {
      toast('播放头下的目标轨道没有可分割片段，请移动播放头或切换分割轨道'); return false
    }
    const before = snapshotSeq(), undoCount = undoStack.length
    if (target !== 'music' && idx >= 0) splitBlockAt(idx, t)
    if (target !== 'action' && music) splitMusicClipAt(music, t)
    // “全部轨道”视为一次编辑，一次撤销同时恢复两轨。
    if (target === 'all') { undoStack.splice(undoCount); undoStack.push(before); updateUndoRedoBtns() }
    return true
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
  let clipboard = null
  let selectionTrack = 'action'
  let blockDivs = []

  let undoStack = [], redoStack = []
  function snapshotSeq() { return JSON.parse(JSON.stringify({ seq, musicClips, transitions })) }
  function restoreSnapshot(snapshot) {
    seq = snapshot.seq; musicClips = snapshot.musicClips; transitions = snapshot.transitions
    selectedIdxs = new Set(); selectedClipId = null
    renderActionLane(); renderMusicClips(); renderTimeRuler(); renderGridOverlay()
  }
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
    restoreSnapshot(undoStack.pop())
    toast('已撤销')
    updateUndoRedoBtns()
  }
  function doRedo() {
    if (!redoStack.length) return
    undoStack.push(snapshotSeq())
    restoreSnapshot(redoStack.pop())
    toast('已重做')
    updateUndoRedoBtns()
  }
  $('undoBtn').addEventListener('click', doUndo)
  $('redoBtn').addEventListener('click', doRedo)
  const keydownHandler = e => {
    if(editingLocked.value)return
    if(!el.isConnected || !el.contains(e.target)) return
    if (e.target.closest('input, textarea, select, [contenteditable="true"]')) return
    if (!(e.ctrlKey || e.metaKey)) return
    const key = e.key.toLowerCase()
    if (!['z', 'y', 'c', 'v', 'k'].includes(key)) return
    e.preventDefault()
    if (key === 'z') { if (e.shiftKey) doRedo(); else doUndo() }
    if (key === 'y') doRedo()
    if (key === 'c') copySelection()
    if (key === 'v') pasteSelection()
    if (key === 'k') cutAtPlayhead()
  }
  document.addEventListener('keydown', keydownHandler)
  document.addEventListener('keydown', refinementShortcut, true)
  cleanupFns.push(() => {
    document.removeEventListener('keydown', keydownHandler)
    document.removeEventListener('keydown', refinementShortcut, true)
  })

  function attachBlockEvents(div, i) {
    div.addEventListener('pointerdown', () => { selectionTrack = 'action' })
    div.addEventListener('contextmenu', e => {
      e.preventDefault()
      e.stopPropagation()
      if (!seq[i]) return
      pushUndo(snapshotSeq())
      const name = seq[i].name
      seq.splice(i, 1)
      selectedIdxs = new Set()
      renderActionLane()
      toast('已删除：' + name)
    })
    let mode = null, startX = 0, moved = false
    let groupIdxs = []
    let startPos = {}
    let movingClips=[],stationaryClips=[],dragDenom=0,dragLaneWidth=1
    let resizeRightBoundOf = {}
    let resizeLeftBoundOf = {}
    let dragSnapshot = null

    div.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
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
      dragDenom=curDenom();dragLaneWidth=Math.max(1,lane.getBoundingClientRect().width)

      if (mode === 'move') {
        movingClips=groupIdxs.map(idx=>({...startPos[idx]}))
        stationaryClips=seq.filter((_,idx)=>!groupIdxs.includes(idx)).map(clip=>({start:clip.start,dur:clip.dur}))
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
      const deltaSec = (e.clientX - startX) / dragLaneWidth * dragDenom
      const snapSec = snapEnabled ? 8 / rect.width * denom : 0

      if (mode === 'move') {
        const d=closestNonOverlappingShift(movingClips,stationaryClips,deltaSec)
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

  let frameStripStops = []
  cleanupFns.push(() => frameStripStops.forEach(stop => stop()))
  function renderActionLane() {
    frameStripStops.forEach(stop => stop())
    frameStripStops = []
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
      div.style.cssText += materialTrackColor('action:' + b.name)
      positionBlock(div, b)
      div.innerHTML = `<span class="reshandle reshandle-left" title="拖拽左缘调整时长，联动播放速率(rate)"></span><span class="blocklabel"></span><span class="blockdur">${formatBlockDur(b)}</span><span class="reshandle reshandle-right" title="拖拽右缘调整时长，联动播放速率(rate)"></span>`
      blockDivs[i] = div
      actionLaneContent.appendChild(div)
      div.querySelector('.blocklabel').textContent = b.name
      frameStripStops.push(mountActionFrameStrip(div, b, poolItems.find(item => item.name === b.name)?.bvh))
      attachBlockEvents(div, i)
    })
    renderGaps()
    updateStatsOnly()
    updatePreviewEmptyState()
    resetDownstream(JSON.stringify([getSortedSeq().map(b => [b.name, +b.start.toFixed(3), +b.dur.toFixed(3), b.rate]), transitions]))
    refreshTrackGeometry(); renderTimeRuler(); renderGridOverlay()
    // Run after initialization so the first added/restored action replaces the placeholder pose.
    queueMicrotask(()=>{if(el.isConnected && seq.length && !realPreviewActive) updatePlayheadTimeLabel()})
  }

  function renderGaps() {
    lane.querySelectorAll('.gap-block, .gap-growfill, .seq-blank').forEach(e => e.remove())
    const sorted = getSortedSeq()
    transitionHoverTargets=[]
    const pairs=sorted.slice(0,-1).map((left,i)=>({left,right:sorted[i+1]})).filter(({left,right})=>right.start-left.start-left.dur>.001)
    transitionPairCount.value=pairs.length
    pendingTransitionCount.value = pairs.filter(({left,right}) => {
      const tr = ensureTransition(left.id, right.dur)
      return !transitionReady(left,right,tr)
    }).length
    const denom = curDenom()
    for (let k = 0; k < sorted.length - 1; k++) {
      const left = sorted[k], right = sorted[k + 1]
      const leftEnd = left.start + left.dur
      const gapSeconds=Math.max(0,right.start-leftEnd)
      if(gapSeconds<=.001) continue
      const tr = ensureTransition(left.id, right.dur)
      tr.blendFraction=gapSeconds/right.dur
      if(tr.status==='ready' && !transitionReady(left,right,tr)) {tr.status='idle';tr.resultText=null;tr.resultKey=null}
      const maxBlend = right.dur * MAX_TRANSITION_FRAC
      const blendSeconds = blendSecondsOf(tr, right.dur)
      const tip = `过渡 ${gapSeconds.toFixed(2)}s；拖动调整间隔，缩到 0 时无需过渡。悬浮后点击中央图标处理。`
      // 固定宽度、整条通高的竖条,卡在两块交界正中心,天然紧贴左右两个动作块——作为抓手和"这里有过渡"的常驻标记。
      const div = document.createElement('div')
      div.className = 'gap-block ' + tr.status
      div.style.left = (leftEnd / denom * 100) + '%'
      div.style.width = `min(8px, ${gapSeconds / denom * 100}%)`
      div.dataset.leftId = left.id // 播放头落在这条过渡窄条的像素范围内时，靠这个 id 找到它、单独高亮
      div.title = tip
      div.innerHTML = `
        <div class="gap-fill"></div>
        <span class="gap-numlabel">${blendSeconds.toFixed(2)}s</span>`
      actionLaneContent.appendChild(div)
      // 拖动时长会实时缩短/拉长的可视化：一条贴在动作块底部空白处（不会挡到垂直居中的文字）的宽度条，
      // 宽度按 blendFraction 占右边动作自身时长的比例实时变化，拖动的时候能亲眼看到它跟着变长变短。
      const rightPct = right.dur / denom * 100
      const coveragePct = gapSeconds / denom * 100
      const grow = document.createElement('div')
      grow.className = 'gap-growfill ' + tr.status
      grow.style.left = (leftEnd / denom * 100) + '%'
      grow.style.width = coveragePct + '%'
      grow.title = tip
      actionLaneContent.appendChild(grow)
      attachGapEvents(div, left, right, tr, grow)
      transitionHoverTargets.push({mark:div,band:grow,state:()=>tr.status,process:()=>previewGapTransition(left,right,tr)})
    }
    refreshTransitionHover()
  }

  function attachGapEvents(div, left, right, tr, grow) {
    let dragging = false, moved = false, startX = 0, startBlend = 0
    let before=null, dragDenom=0, dragWidth=0, downstream=[]
    function down(e) {
      if(e.button!==0 || tr.status==='generating') return
      dragging = true; moved = false
      before=snapshotSeq()
      startX = e.clientX; startBlend = Math.max(0,right.start-left.start-left.dur)
      dragDenom=curDenom();dragWidth=lane.getBoundingClientRect().width
      downstream=getSortedSeq().filter(block=>block.start>=right.start).map(block=>({block,start:block.start}))
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch (_) {}
      div.classList.add('dragging')
      grow.classList.add('dragging')
      e.stopPropagation()
    }
    function move(e) {
      if (!dragging) return
      const denom = curDenom()
      const rect = lane.getBoundingClientRect()
      if (Math.abs(e.clientX - startX) > 3) moved = true
      const deltaSec = (e.clientX - startX) / dragWidth * dragDenom
      const maxBlend = right.dur * MAX_TRANSITION_FRAC
      let nb = startBlend + deltaSec
      nb = Math.max(0, Math.min(nb, Math.max(startBlend,maxBlend)))
      downstream.forEach(({block,start})=>{block.start=start+nb-startBlend})
      blockDivs.forEach((node,i)=>{if(node && seq[i]) positionBlock(node,seq[i])})
      tr.blendFraction = right.dur > 0 ? nb / right.dur : 0
      const blendSeconds = blendSecondsOf(tr, right.dur)
      const numLabel = div.querySelector('.gap-numlabel')
      if (numLabel) numLabel.textContent = blendSeconds.toFixed(2) + 's'
      const rightPct = right.dur / denom * 100
      grow.style.left = ((left.start+left.dur)/curDenom()*100)+'%'
      div.style.left=grow.style.left
      div.style.width=`min(8px, ${nb/curDenom()*100}%)`
      grow.style.width = (nb/curDenom()*100) + '%'
      if (tr.status !== 'idle') {
        tr.status = 'idle'; tr.resultText = null
        div.className = 'gap-block dragging idle'
        grow.className = 'gap-growfill dragging idle'
      }
      refreshTransitionHover()
    }
    function up(e) {
      if(!dragging) return
      dragging = false
      try { e.currentTarget.releasePointerCapture(e.pointerId) } catch (_) {}
      div.classList.remove('dragging')
      grow.classList.remove('dragging')
      if(moved && before) {pushUndo(before);trackTabChanges();renderActionLane()}
      refreshTransitionHover()
    }
    for(const target of [div,grow]) {
      target.addEventListener('pointerdown',down)
      target.addEventListener('pointermove',move)
      target.addEventListener('pointerup',up)
      target.addEventListener('pointercancel',up)
    }
  }

  $('transitionToolBtn').addEventListener('click', async () => {
    if (transitionBusy.value) return
    const sorted = getSortedSeq()
    const pairs = sorted.slice(0, -1).map((left, i) => ({ left, right:sorted[i + 1], tr:ensureTransition(left.id, sorted[i + 1].dur) })).filter(({left,right})=>right.start-left.start-left.dur>.001)
    if (!pairs.length) return
    const pending = pairs.filter(({ left, right, tr }) => tr.status !== 'ready' || tr.resultKey !== transitionKey(left, right, tr))
    if (!pending.length) {
      const last = pairs[pairs.length - 1]
      if (last.tr.resultText) loadRealBvhText(last.tr.resultText, '过渡预览')
      return
    }
    transitionBusy.value = true
    try {
      for (let i = 0; i < pending.length; i++) {
        const { left, right, tr } = pending[i]
        if (!await previewGapTransition(left, right, tr, i === pending.length - 1)) break
      }
    } finally { transitionBusy.value = false }
  })
  async function previewGapTransition(left, right, tr, playResult = true) {
    if(tr.status==='generating') return false
    if(transitionReady(left,right,tr)) {if(playResult)loadRealBvhText(tr.resultText,'过渡预览');return true}
    const requestedKey = transitionKey(left, right, tr)
    tr.status = 'generating'; renderGaps()
    const blendDur = Math.max(0,right.start-left.start-left.dur)
    try {
      const res = await fetch(BACKEND + '/api/blendChain', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal:AbortSignal.timeout(60000),
        body: JSON.stringify({
          items: [{ name: left.name, rate: left.rate || 1 }, { name: right.name, rate: right.rate || 1 }],
          transitions: [{ halflife: tr.halflife, blendSeconds: blendDur }]
        })
      })
      const text = await res.text()
      if (!res.ok) throw new Error([502, 503, 504].includes(res.status) ? '动作服务暂不可用，请重新启动网页原型后重试' : text || `HTTP ${res.status}`)
      const sorted=getSortedSeq(), index=sorted.indexOf(left)
      if(index<0 || sorted[index+1]!==right || transitionKey(left,right,tr)!==requestedKey) {
        tr.status='idle';tr.resultText=null;renderGaps();toast('编排已变化，请重新处理此处过渡');return false
      }
      tr.status = 'ready'; tr.resultText = text; tr.errMsg = ''; tr.resultKey = requestedKey
      renderGaps()
      trackTabChanges();isSaved.value=false
      if (playResult) loadRealBvhText(text, `过渡预览：${left.name} → ${right.name}（${blendDur.toFixed(2)}s）`)
      toast(`已补帧：${left.name} → ${right.name}`)
      return true
    } catch (err) {
      tr.status = 'error'; tr.errMsg = String(err)
      renderGaps()
      const message = err instanceof TypeError ? '无法连接动作服务，请重新启动网页原型后重试' : err.message || String(err)
      toast('补帧失败：' + message)
      return false
    }
  }


  function updateStatsOnly() {
    trackTabChanges()
    const windowDur = curDenom()
    const usedDur = seq.reduce((s, b) => s + b.dur, 0)
    const end = spanEnd()
    actionCount.value = seq.length
    arrangementInfo.actionEnd = end
    arrangementInfo.uniqueActions = new Set(seq.map(b => b.name)).size
    addedActions.value = seq.map((b,i)=>({ key:b.id, name:b.name, tag:poolItems.find(p=>p.name===b.name)?.cat || '', start:b.start, end:b.start+b.dur, selected:selectedIdxs.has(i), favorite:favoriteActions.has(b.name), trimmed:!!b.sourceEdited || (Number(b.clipOffset)||0)>.01 || (!!naturalDur[b.name] && Math.abs(b.dur*(b.rate||1)-naturalDur[b.name])>.05), modified:Math.abs((b.rate||1)-1)>.001 })).sort((a,b)=>a.start-b.start).map((b,i)=>({...b,order:i+1}))
    totalDur.value = usedDur
    $('timeLbl').textContent = '0:00/' + fmt(usedDur)
    const warn = $('overflowWarn')
    if (end > windowDur + 0.05) {
      warn.style.display = 'block'
      warn.textContent = `⚠ 动作序列末端 ${end.toFixed(1)}s 已超出裁剪窗口 ${windowDur.toFixed(1)}s，超出部分显示会被裁切，可拖拽调整位置/时长或扩大裁剪区间`
    } else warn.style.display = 'none'
  }

  selectAddedAction = key => {
    const i = seq.findIndex(b=>b.id===key)
    if (i<0) return
    selectionTrack='action'; selectedClipId=null; selectedIdxs=new Set([i])
    renderActionLane()
    blockDivs[i]?.scrollIntoView({behavior:'smooth',block:'nearest',inline:'center'})
  }
  previewAddedAction = key => {
    const b=seq.find(b=>b.id===key)
    if(b) previewAtomic(b.name,poolItems.find(p=>p.name===b.name)?.bvh)
  }
  favoriteAddedAction = key => {
    const b=seq.find(b=>b.id===key)
    if(!b) return
    if(favoriteActions.has(b.name)) favoriteActions.delete(b.name); else favoriteActions.add(b.name)
    try { localStorage.setItem(favoriteStorageKey,JSON.stringify([...favoriteActions])) } catch { toast('标记已更新，但无法在此浏览器中保存') }
    renderActionPool(); updateStatsOnly()
  }
  addAddedAction = key => {
    const b=seq.find(b=>b.id===key)
    if(!b) return
    pushUndo(snapshotSeq()); seq.push({...b,id:nextSeqId++,start:spanEnd()+(seq.length ? .1 : 0)}); renderActionLane()
  }
  removeAddedAction = key => {
    const i=seq.findIndex(b=>b.id===key)
    if(i<0) return
    pushUndo(snapshotSeq()); stopPlayback(); seq.splice(i,1); selectedIdxs=new Set(); renderActionLane()
  }
  function addAction(name) {
    pushUndo(snapshotSeq())
    const id = nextSeqId++
    const sourceActionId = poolItems.find(item => item.name === name)?.asset?.id
    const item = { id, name, sourceActionId, start: spanEnd()+(seq.length ? .1 : 0), dur: naturalDur[name] || 3.2, rate: 1.0 }
    const provisionalDuration=item.dur
    seq.push(item)
    renderActionLane()
    toast('已加入：' + name)
    if (!naturalDur[name]) {
      ensureAtomicDuration(name).then(d => {
        if (seq.includes(item) && item.rate === 1.0 && item.dur===provisionalDuration && !item.sourceEdited && !item.clipOffset) {
          const oldEnd=item.start+item.dur,delta=d-item.dur
          // Preserve the spacing of later clips when the actual source duration arrives.
          seq.forEach(block=>{if(block!==item && block.start>=oldEnd-.001) block.start+=delta})
          item.dur = d
          renderActionLane()
        }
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
    $('zoomLane').classList.toggle('blade-mode', bladeMode)
    toast(bladeMode ? '刀片工具已开启：点击动作或音乐片段，在点击处分割' : '刀片工具已关闭')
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
  function copySelection() {
    const blocks = selectionTrack === 'music' ? musicClips.filter(c => c.id === selectedClipId) : [...selectedIdxs].sort((a,b) => a-b).map(i => seq[i]).filter(Boolean)
    if (!blocks.length) { toast('请先选择要复制的片段'); return }
    clipboard = { track: selectionTrack, blocks: JSON.parse(JSON.stringify(blocks)) }
    $('pasteSelBtn').disabled = false
    toast(`已复制 ${blocks.length} 个片段，移动播放头后粘贴`)
  }
  function pasteSelection() {
    if (!clipboard) { toast('请先复制片段'); return }
    const isMusic = clipboard.track === 'music'
    const existing = isMusic ? musicClips : seq
    const duration = b => isMusic ? musicClipDur(b) : b.dur
    const offset = phPos / 100 * curDenom() - Math.min(...clipboard.blocks.map(b => b.start))
    const copies = clipboard.blocks.map(b => ({ ...b, start: b.start + offset }))
    const appendToEnd = copies.some(b => existing.some(x => b.start < x.start + duration(x) - .001 && b.start + duration(b) > x.start + .001))
    if (appendToEnd) {
      const trackEnd = Math.max(0, ...existing.map(b => b.start + duration(b)))
      const shift = trackEnd - Math.min(...copies.map(b => b.start))
      copies.forEach(b => { b.start += shift })
    }
    pushUndo(snapshotSeq())
    if (isMusic) {
      copies.forEach(b => musicClips.push({ ...b, id: clipIdSeq++ }))
      selectedClipId = musicClips[musicClips.length - 1].id; renderMusicClips()
    } else {
      const first = seq.length
      copies.forEach(b => seq.push({ ...b, id: nextSeqId++ }))
      selectedIdxs = new Set(copies.map((_, i) => first + i)); renderActionLane()
    }
    toast(appendToEnd ? '播放头位置放不下，已粘贴到对应轨道末尾' : '已粘贴到播放头位置')
  }
  $('duplicateSelBtn').addEventListener('click', copySelection)
  $('pasteSelBtn').addEventListener('click', pasteSelection)
  $('clearMusicTrackBtn').addEventListener('click', () => {
    if (!musicClips.length || !window.confirm('清空音乐轨道？可通过撤销恢复。')) return
    pushUndo(snapshotSeq()); stopPlayback(); musicClips = []; selectedClipId = null; renderMusicClips(); renderActionLane()
  })
  $('clearAllTracksBtn').addEventListener('click', () => {
    if ((!seq.length && !musicClips.length) || !window.confirm('清空全部动作和音乐？可通过撤销恢复。')) return
    pushUndo(snapshotSeq()); stopPlayback(); seq = []; musicClips = []; transitions = {}; selectedIdxs = new Set(); selectedClipId = null
    renderActionLane(); renderMusicClips(); toast('已清空全部轨道')
  })
  $('shortcutHelpBtn').addEventListener('click', () => {
    window.alert('快捷键说明\n\nCtrl/Cmd + Z：撤销\nCtrl/Cmd + Shift + Z / Ctrl + Y：重做\nCtrl/Cmd + C：复制选中片段\nCtrl/Cmd + V：粘贴到播放头，放不下则接到对应轨道末尾\nCtrl/Cmd + K：按工具栏指定轨道在播放头分割\nShift/Ctrl + 点击动作块：多选\n右键片段：删除\n\n刀片工具：点击动作或音乐片段即可分割；再次点击工具退出。\n在输入框内保留文本编辑快捷键。')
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
    const ruler=$('timeRuler').getBoundingClientRect()
    const maxPct=editingLocked.value ? Math.min(100,Math.max(spanEnd(),musicClipsEnd())/Math.max(.001,curDenom())*100) : 100
    const pct = Math.max(0, Math.min(maxPct, (clientX-ruler.left)/Math.max(1,ruler.width)*100))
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
    let resumeAfterDrag = false
    elm.addEventListener('pointerdown', e => {
      if(e.button!==0 || (editingLocked.value && stagePrerequisite.value))return
      if (panMode && !editingLocked.value) return
      resumeAfterDrag=editingLocked.value && playing
      dragging = true; elm.setPointerCapture(e.pointerId)
      stopPlayback()
      if(editingLocked.value){setAtomicPlaying(false);onAtomicTimeUpdateCb=null}
      seekToClientX(e.clientX)
      if (autoplayOnDown) startPlayback()
      e.stopPropagation()
    })
    elm.addEventListener('pointermove', e => { if (dragging) seekToClientX(e.clientX) })
    const finish=e=>{
      if(!dragging)return
      dragging=false
      try { elm.releasePointerCapture(e.pointerId) } catch (_) {}
      if(resumeAfterDrag && !stagePrerequisite.value)startPlayback()
      resumeAfterDrag=false
    }
    elm.addEventListener('pointerup',finish)
    elm.addEventListener('pointercancel',finish)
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
  const timelineScroll = el.querySelector('.beat-track-scroll')
  const updateEmptyHintWidth = () => {
    el.style.setProperty('--empty-hint-width', Math.max(0, timelineScroll.clientWidth - SEQTOOLS_COL_RESERVE - 16) + 'px')
    el.style.setProperty('--empty-hint-left', timelineScroll.scrollLeft + 'px')
    el.style.setProperty('--timeline-scroll-left', timelineScroll.scrollLeft + 'px')
    el.style.setProperty('--timeline-refinement-clip-left', timelineScroll.scrollLeft > 0 ? timelineScroll.scrollLeft + 'px' : '-9px')
    el.style.setProperty('--timeline-viewport-width', timelineScroll.clientWidth + 'px')
  }
  el.__pauseWorkspace = ()=>{stopPlayback();setAtomicPlaying(false);onAtomicTimeUpdateCb=null}
  const readonlyTimeline=el.querySelector('.timeline-wrap')
  const guardTimelineEdit=event=>{
    if(!editingLocked.value || event.target.closest('.timeline-navigator,#timeRuler,#playheadHandle,.return-arrangement-btn,.retarget-refinement-track'))return
    event.preventDefault();event.stopImmediatePropagation()
  }
  const blockedEvents=['pointerdown','click','dblclick','contextmenu','dragstart','drop','keydown','input','change']
  blockedEvents.forEach(type=>readonlyTimeline.addEventListener(type,guardTimelineEdit,true))
  cleanupFns.push(()=>blockedEvents.forEach(type=>readonlyTimeline.removeEventListener(type,guardTimelineEdit,true)))
  el.__playTimeline = ()=>{
    if(previewPlaying)stopMusicPreview()
    setAtomicPlaying(false)
    ensureAudioGraph()
    if(audioCtx?.state==='suspended')audioCtx.resume().catch(()=>{})
    if(reachedEnd)el.__seekTimeline(0)
    startPlayback()
  }
  el.__seekTimeline = time=>{
    onAtomicTimeUpdateCb=null
    stopPlayback()
    setAtomicPlaying(false)
    const denom=curDenom(),end=Math.max(spanEnd(),musicClipsEnd())
    const target=Math.max(0,Math.min(end,Number(time)||0))
    phPos=denom?target/denom*100:0;reachedEnd=target>=end
    syncMusicToTime(target);syncCountToTime(target)
    positionPlayheadOverlay();$('scrub').value=phPos;updatePlayheadTimeLabel()
  }
  let rulerFrame = 0
  const updateScrolledTimeline = () => {
    updateEmptyHintWidth()
    if (rulerFrame) return
    rulerFrame = requestAnimationFrame(() => {
      rulerFrame = 0
      renderTimeRuler()
    })
  }
  timelineScroll.addEventListener('scroll', updateScrolledTimeline, { passive:true })
  cleanupFns.push(() => {
    timelineScroll.removeEventListener('scroll', updateScrolledTimeline)
    cancelAnimationFrame(rulerFrame)
  })
  updateEmptyHintWidth()
  const beatResizeObserver = new ResizeObserver(() => {
    updateEmptyHintWidth()
    renderTimeRuler()
    renderGridOverlay()
    musicClips.forEach(c => { if (clipDivs[c.id]) updateClipWave(clipDivs[c.id], c) })
  })
  beatResizeObserver.observe($('tracksWrap'))
  beatResizeObserver.observe(timelineScroll)
  cleanupFns.push(() => beatResizeObserver.disconnect())

  cleanupFns.push(() => { if (skelStop0) skelStop0() })

  // 播放头走到哪，中间预览窗口就实时切到对应动作在那个时刻的真实姿态（含 reshandle 拖出来的变速 rate）
  let scrubLoadedName = null
  function enterScrubPreview() {
    realPreviewActive = true
    $('skelCanvas').style.display = 'none'
    $('atomicSkelCanvas').style.display = ''
    if ($('editBadge').textContent === 'REAL · 跟随播放头') return
    if (!editingLocked.value) focusedPreview.value = 'main'
    $('skelCanvas').style.display = 'none'
    $('atomicSkelCanvas').style.display = ''
    $('atomicPlayBtn').style.display = 'none'
    $('playBtn').style.display = 'flex'
    const badge = $('editBadge')
    badge.textContent = 'REAL · 跟随播放头'
    badge.className = 'badge warn'
  }
  function seekRealPreviewToTime(idx, t) {
    if (idx < 0) {
      if (comparingOriginal.value) originalBvhStatus.value = '当前时刻没有动作'
      return
    }
    const b = seq[idx]
    // clipOffset：这个块如果是刀片工具切出来的"后半段"，它在原始动作素材里不是从头播的，
    // 而是接着切点那一帧继续——不加这个偏移，回放到这块时画面会跳回动作开头，看着像重播了一遍。
    const localT = (b.clipOffset || 0) + (t - b.start) * (b.rate || 1)
    const p = poolItems.find(p => p.name === b.name)
    if (comparingOriginal.value && (!p?.bvh || p.isDemo)) {
      originalBvhStatus.value = '当前片段没有原始 BVH'
      return
    }
    if (!p) return
    if (p.isDemo) {
      $('editBadge').textContent = '演示素材 · 待验证'
      $('skelCanvas').style.display = ''
      $('atomicSkelCanvas').style.display = 'none'
      return
    }
    enterScrubPreview()
    // 每次都清一下：不管是不是新加载了动作，都不能留着上一次单独补帧预览时的旧文字
    // （那会显示"过渡预览"字样，和当前实际画面对不上）——具体动作名/进度这类说明文字按要求去掉了
    $('editLabel').textContent = ''
    if (scrubLoadedName !== b.name) {
      scrubLoadedName = b.name
      loadAtomicBvhAt(p.bvh, localT)
    } else {
      scrubSeekTime = localT
      if (scrubBvhReady && currentAction) {
        originalBvhStatus.value = ''
        currentAction.time = Math.max(0, Math.min(localT, currentAction.getClip().duration))
        mixer.update(0)
      } else if (comparingOriginal.value) {
        originalBvhStatus.value = scrubBvhError || originalBvhLoading
      }
    }
  }
  el.__refreshOriginalPreview = () => {
    scrubLoadedName = null
    updatePlayheadTimeLabel()
  }
  function updatePlayheadTimeLabel() {
    const t = phPos / 100 * curDenom()
    timelineTimeValue.value=t
    const idx = seq.findIndex(b => t >= b.start && (t < b.start + b.dur || (Math.abs(t-spanEnd())<1e-7 && Math.abs(t-b.start-b.dur)<1e-7)))
    $('playheadTC').textContent = idx >= 0 ? `${timelineTime(t)} · ${seq[idx].name}` : timelineTime(t)
    $('timeLbl').textContent = `${timelineTime(t)} / ${timelineTime(Math.max(spanEnd(),musicClipsEnd()))}`
    $('scrub').dataset.time = String(t)
    syncSourceMusic()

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
    if(activeRightTab.value==='pool' || comparingOriginal.value)seekRealPreviewToTime(idx, t)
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
    onAtomicTimeUpdateCb=null
    playing = true
    timelinePlaying.value = true
    refreshPausedSplits()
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
    timelinePlaying.value = false
    refreshPausedSplits()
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
    phPos = 0
    reachedEnd = false
    const denom = curDenom()
    syncMusicToTime(phPos / 100 * denom); syncCountToTime(phPos / 100 * denom)
    positionPlayheadOverlay(); $('scrub').value = phPos; updatePlayheadTimeLabel()
  })
  function stepFrame(direction) {
    stopPlayback()
    if(previewPlaying) stopMusicPreview()
    setAtomicPlaying(false)
    const denom=curDenom(), end=Math.min(Math.max(spanEnd(),musicClipsEnd()),denom)
    const time=stepTimelineFrame(phPos/100*denom,direction,end)
    phPos=denom ? time/denom*100 : 0; reachedEnd=time>=end
    syncMusicToTime(time); syncCountToTime(time)
    positionPlayheadOverlay(); $('scrub').value=phPos; updatePlayheadTimeLabel()
  }
  $('previousFrameBtn').addEventListener('click',()=>stepFrame(-1))
  $('nextFrameBtn').addEventListener('click',()=>stepFrame(1))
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
  const pausedSplit=mountPausedTrackSplit($('playheadOverlay'),()=>{
    if(playing) return []
    const t=phPos/100*curDenom(), entries=[]
    const idx=seq.findIndex(b=>t>b.start+MIN_CUT_PIECE && t<b.start+b.dur-MIN_CUT_PIECE)
    if(idx>=0) entries.push({key:'action',lane:$('actionLane'),label:'在播放头分割动作轨',split:()=>splitBlockAt(idx,t)})
    const clip=musicClips.find(c=>t>c.start+.15 && t<c.start+musicClipDur(c)-.15)
    if(clip) entries.push({key:'music',lane:$('musicClipsLayer'),label:'在播放头分割音乐轨',split:()=>splitMusicClipAt(clip,t)})
    return entries
  })
  refreshPausedSplits=pausedSplit.update
  cleanupFns.push(pausedSplit.dispose)
  const sourceUsage=mountMusicSourceUsage($('musicLane'),$('musicSourceUsageSummary'),()=>{
    const song=musicIdx===null || noMusicMode ? null : musicOptions[musicIdx]
    const current=musicClipAt(phPos/100*curDenom())
    return {duration:song?.duration || 0,ranges:song ? musicClips.filter(c=>c.musicIndex===musicIdx).map(c=>({start:c.srcStart,end:c.srcEnd})) : [],time:current && current.musicIndex===musicIdx ? current.srcStart+(phPos/100*curDenom()-current.start)*(current.rate||1) : null}
  })
  const sourceAdd=mountSourceRangeAdd($('musicLane'),()=>({duration:musicOptions[musicIdx]?.duration || 0,ranges:noMusicMode ? [] : pendingSel}),range=>addSourceRanges([range]))
  cleanupFns.push(bindMusicSourceSelection($('musicLane'),()=>noMusicMode ? null : musicOptions[musicIdx],(section,index)=>{addPendingRange(section.start,section.end);lastClickedIdx=index;renderMusicSections();syncSourceMusic()}))
  syncSourceMusic=()=>{$('zoomLane').classList.toggle('source-empty',(musicIdx===null || noMusicMode) && !musicClips.length);sourceUsage.update();sourceAdd.update()}; cleanupFns.push(sourceUsage.dispose,sourceAdd.dispose)
  const transitionHover=mountTransitionHoverAction(lane,()=>transitionHoverTargets)
  refreshTransitionHover=transitionHover.update;cleanupFns.push(transitionHover.dispose)
  nextTick(()=>{if(el.isConnected) cleanupFns.push(mountAdaptiveEditorToolbar($('seqToolsCol')))})
  updatePlayheadTimeLabel(); refreshPausedSplits(); syncSourceMusic()

  function showRealPreview(active) {
    if(active && editingLocked.value)return
    realPreviewActive = active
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
        <span class="save-status-badge" :class="isSaved ? 'ok' : 'warn'">{{ isSaved ? '● 已保存' : '● 未保存' }}</span>
        <button type="button" class="btn small primary" @click="doSave">保存</button>
      </div>
      <!-- 序列名称直接在这（左上角）改，不用跳到右侧某个 tab 里找；"编排"tab 撤掉后名字要有个地方待。
           保存放在名字旁边，因为它是全局动作（存的是整份序列状态），不属于右侧任何一个具体 tab，
           放这样切 tab 也一直看得见。没起过名字时点保存会弹窗先要名字。 -->
      <div v-if="false" class="dance-space-card">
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
      <PreviewArea adaptive-square :stage-layout="editingLocked" v-slot="{ reset }">
      <div ref="previewSplit" class="previewsplit material-split" id="previewSplit"
        :style="refiningPose && refinementPreviewMinHeight ? { minHeight: refinementPreviewMinHeight + 'px' } : null">
        <PreviewWindow ref="previewWindow" class="preview-column" id="previewColumn" :title="focusedPreview==='retarget' ? '重定向预览' : focusedPreview==='sim' ? '仿真预览' : '舞蹈预览'" @reset="reset">
        <div v-if="largeMaterialPreview && selectedMaterial" class="large-material-preview"><button type="button" class="material-back" @click="largeMaterialPreview = false">返回舞蹈预览</button><MaterialPreview kind="动作" :name="selectedMaterial.name" :bvh="selectedMaterial.bvh" :movable="false" /></div>
        <div class="previewbox" id="mainPreviewBox" :class="{ 'is-empty': !actionCount && focusedPreview === 'main' }">
          <div class="preview-content">
            <!-- 默认编排预览：真实 BVH / mock 骨架，元素本身一直挂在 DOM 里不卸载——它们背后还挂着 Three.js
                 的 renderer/DOM canvas 引用，卸载重建会让 renderer 画到一个已经从页面上摘掉的旧 canvas 节点
                 上，之后真实 BVH 预览就再也不会更新画面了；用外层这层 wrap 的 v-show 控制显隐即可。 -->
            <Teleport :to="originalBvhTarget" :disabled="!comparingOriginal || !originalBvhTarget">
            <div class="default-preview-wrap" :class="{ 'original-bvh-content': comparingOriginal }"
              v-show="comparingOriginal || focusedPreview === 'main' || focusedPreview.startsWith('pool:')">
              <span class="badge accent" id="editBadge" style="display:none;">编排窗口 · HUMAN FK</span>
              <canvas id="skelCanvas" style="width:100%; height:100%; display:none;"></canvas>
              <canvas id="emptyIdleCanvas" style="width:100%; height:100%;"></canvas>
              <canvas id="atomicSkelCanvas" style="width:100%; height:100%; display:none;"></canvas>
              <span class="label" id="editLabel" style="display:none;">atomic_action_list 拼接结果 · 供自查流畅度与美观度</span>
              <div class="rlane-empty" id="previewEmptyHint"><span class="preview-empty-title">还没有动作</span><span class="preview-empty-description">从<button type="button" class="library-hint-link" @pointerdown.stop @click.stop="highlightActionLibrary"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3"/></svg>动作库</button><span>添加后即可预览</span></span></div>
            </div>
            </Teleport>
            <!-- 单独查看重定向/仿真结果 -->
            <RobotStagePreview v-if="focusedPreview==='retarget' || focusedPreview==='sim'" :key="focusedPreview" ref="retargetStage"
              :mode="focusedPreview" :model="focusedPreview==='sim' ? (focusedSimRun?.retargetModel || retargetModel) : retargetModel"
              :ready="focusedPreview==='retarget' ? retargeted : !!focusedSimRun" :duration="arrangementDuration"
              v-model:compare-original="compareOriginal" :show-original="comparingOriginal"
              @collision-change="currentRefinementContacts = $event" @pose-editor-ready="validateRefinementDraft"
              :current-time="timelineTimeValue" :playing="timelinePlaying" :prerequisite="stagePrerequisite"
              :joint-pose="focusedPreview === 'retarget' && retargetModel === 'G1' && retargeted ? refinementPose : simulationRefinementPose"
              :pose-editing="refiningPose" :selected-joint="refinementJoint" :mirror-editing="refinementMirror"
              :end-effector-linked="refinementEndEffectorLinked" @editing-tools-resize="fitRefinementPreview"
              :pose-label="refiningPose ? '精修轨迹' : ''"
              @joint-select="refinement.setJoint" @pose-start="refinement.startGesture" @pose-change="refinement.updateJointValues" @pose-end="refinement.endGesture"
              @play="playSharedTimeline" @pause="pauseSharedTimeline" @seek="seekSharedTimeline" @resolve-prerequisite="resolveStagePrerequisite">
              <template #original-preview>
                <div ref="originalBvhTarget" class="original-bvh-host"></div>
                <p v-if="originalBvhStatus" class="original-bvh-status">{{ originalBvhStatus }}</p>
              </template>
              <template v-if="refiningPose" #editing-tools>
                <RetargetRefinementPanel
                  :pose="refinementPose" :frame="refinementCurrentFrame"
                  :selected-joint="refinementJoint" :mirror="refinementMirror" :transition="refinementTransition"
                  :end-effector-linked="refinementEndEffectorLinked" :dirty="refinementDirty" :collision="refinementCollisionBlocked"
                  :check="refinementCheck" :check-ready="refinementCheckReady"
                  :can-undo="refinementCanUndo" :can-redo="refinementCanRedo" :can-reset="!!refinementFrameEdit"
                  :removable="!!refinementSelected && refinementSelected.type !== 'frame'"
                  :adapt="refinementAdapt" :adapt-active="refinementAdaptActive" :adapt-range="refinementAdaptRange" :adapt-overflow="refinementAdaptOverflow" :last-frame="refinementLastFrame"
                  @select="refinement.setJoint" @start="refinement.startGesture" @end="refinement.endGesture"
                  @angles="refinement.updateJointValues" @transition="refinement.updateTransition"
                  @adapt-select-range="refinement.selectAdaptRange" @adapt-region="refinement.setAdaptRegion" @adapt-scale="refinement.setAdaptScale" @adapt-range="refinement.setAdaptRange"
                  @adapt-add-range="refinement.addAdaptRange" @adapt-remove-range="refinement.removeAdaptRange" @adapt-reset-range="refinement.resetAdaptRange"
                  @adapt-toggle="refinement.toggleAdapt" @adapt-joint="refinement.toggleAdaptJoint" @adapt-reset="refinement.clearAdapt"
                  @mirror="refinementMirror = $event" @end-effector-link="refinementEndEffectorLinked = $event"
                  @undo="refinement.historyEdit(false)" @redo="refinement.historyEdit(true)"
                  @check="checkRefinement" @locate-issue="locateRefinementIssue"
                  @save="saveRetargetRefinement" @reset="refinement.removeEdit(refinementFrameEdit)" @remove="refinement.removeEdit()" />
              </template>
            </RobotStagePreview>
          </div>
        </div>
        <!-- 拖拽手柄放在整块（画面+播放条）的最下面，而不是卡在画面和播放条中间的接缝上——
             之前卡在接缝上，两者视觉已经融成一块了，手柄悬在中间就很突兀。 -->
        <div class="preview-resize-handle" id="previewResizeHandle" title="拖动调整预览画面宽度"></div>
        </PreviewWindow>
        <div :id="materialSplitTarget" class="material-library-column"></div>
      </div>
      </PreviewArea>

      <div class="timeline-wrap" style="margin-top:0;" :aria-label="editingLocked?'只读编排轨道，可拖动播放头定位、缩放和左右浏览':'编排轨道'">
        <button v-if="editingLocked" type="button" class="return-arrangement-btn" @click="selectWorkflowStep('pool')"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5-7 7 7 7M2 12h13a6 6 0 0 1 6 6"/></svg>返回编排</button>

        <div id="fullSongOverviewBlock">
          <div class="lanehead lanehead-emphasis">
            <span class="track-label" style="width:auto;">原曲素材</span><span id="musicSourceUsageSummary" class="source-usage-summary"></span>
            <button type="button" class="btn small ghost" id="toggleOverviewBtn" style="padding:3px 10px;">收起 ▲</button>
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
                  <button type="button" class="btn small ghost" id="addPendingMusicBtn">＋ 添加选段</button>
                  <button type="button" class="btn small ghost" id="playMusicOnlyBtn">▶ 仅播放音乐</button>
                </div>
              </div>
              <div class="music-lane" id="musicLane">
                <span class="lane-empty-hint" id="musicLaneEmptyHint">还没有选定音乐 · 选择音乐后可在此圈选片段</span>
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

        <div class="beat-controls" style="display:none;">
          <input type="checkbox" id="beatGridToggle" hidden>
          <div class="track-size-presets" role="group" aria-label="轨道行高" title="统一调整所有轨道的上下高度，不改变时间轴缩放"><button type="button" data-track-size="1" aria-pressed="false"><EditorToolIcon name="small" />小</button><button type="button" data-track-size="2" aria-pressed="true"><EditorToolIcon name="medium" />中</button><button type="button" data-track-size="4" aria-pressed="false"><EditorToolIcon name="large" />大</button></div>
          <select id="beatZoom" aria-label="时间轴缩放" style="display:none;"><option value="1">全览</option><option value="2" selected>2×</option><option value="4">4×</option><option value="8">8×</option><option value="16">16×</option></select>
          <div id="clipBeatSettings" class="clip-beat-settings" hidden>
            <span id="clipBeatName" class="clip-beat-name"></span>
            <label>BPM（四分音符）<input id="clipBpm" type="number" min="20" max="300" step="0.1" aria-label="选中片段 BPM"></label>
            <label>拍号<select id="clipMeter" aria-label="选中片段拍号"><option>4/4</option><option>3/4</option><option>2/4</option><option>6/8</option><option>9/8</option><option>12/8</option><option>5/4</option><option>7/8</option></select></label>
            <label title="原曲中第一个完整小节强拍的时间；裁剪和移动会保留原曲的拍点位置">原曲首个强拍（秒）<input id="clipBeatOffset" type="number" min="0" step="0.01" aria-label="原曲首个强拍时间"></label>
            <button type="button" class="btn small ghost" id="splitMusicBeatBtn">在播放头分段</button>

          </div>
        </div>
        <div class="transition-toolbar">
          <strong>动作编排</strong>
          <button type="button" class="transition-action" :class="{ pending: pendingTransitionCount > 0 }" id="transitionToolBtn" :disabled="!transitionPairCount || transitionBusy" :title="!transitionPairCount ? '没有需要处理的相邻动作' : '处理动作衔接并播放过渡预览'">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h4c5 0 5 12 10 12h4M3 18h4c5 0 5-12 10-12h4"/></svg>
            <b>{{ transitionBusy ? '处理中…' : '整体过渡' }}</b>
          </button>
        </div>
        <div class="beat-track-scroll">
        <div class="tracks-wrap" id="tracksWrap" style="width:200%;">
          <div class="track-row ruler-row">
            <div class="track-name">时间标尺</div>
            <div class="track-lane ruler-lane" id="timeRuler"></div>
          </div>
          <div class="track-row beat-ruler-row" id="beatRulerRow" hidden>
            <div class="track-name">小节参考</div>
            <div class="track-lane beat-ruler" id="beatRuler"></div>
          </div>

          <div class="grid-overlay" id="gridOverlay"></div>
          <div class="playhead-overlay" id="playheadOverlay">
            <div class="playhead-handle" id="playheadHandle">
              <div class="playhead-tc" id="playheadTC">0:00</div>
            </div>
          </div>

          <div class="track-row" id="danceMusicTrackRow" :inert="editingLocked">
            <div class="track-name music-track-name"><div class="track-name-heading"><span>音乐剪辑</span></div><div class="music-track-buttons"><button type="button" id="musicTrackPickBtn" aria-expanded="false" title="选择音乐" aria-label="选择音乐">+</button><button type="button" id="musicTrackMuteBtn" title="静音" aria-label="音乐静音" aria-pressed="false"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4Z"/><g class="volume-waves"><path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/></g><g class="volume-muted" style="display:none"><path d="m16 9 5 6m0-6-5 6"/></g></svg></button><button type="button" id="clearMusicTrackBtn" class="track-heading-clear" aria-label="清空音乐轨道" title="清空音乐轨道"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg></button></div></div>
            <div class="track-lane" id="zoomLane" style="height:56px;">
              <div class="music-empty-zone" id="zoomLaneEmptyHint"><span class="lz-ico">!</span><span class="lz-title">还没有音乐</span><button type="button" class="lz-primary" id="emptyMusicRandomBtn"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h3l10 12h3M4 18h3L17 6h3M17 3l3 3-3 3M17 15l3 3-3 3"/></svg>随机一段</button><span class="lz-or">或</span><button type="button" class="lz-secondary" id="emptyMusicChooseBtn"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3"/></svg>选择音乐</button></div>
              <div class="music-wave" id="zoomWave"></div>
              <div class="music-clips" id="musicClipsLayer"></div>
            </div>
          </div>

          <div class="track-row action-track-row">
            <div class="track-name"><div class="track-name-heading"><span class="track-name-title">动作拼接</span></div><div class="track-label-actions"><button type="button" class="track-clear-btn track-heading-clear" aria-label="清空动作轨道" id="clearSeqBtn" title="清空动作轨道"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg></button></div></div>
            <div class="track-lane" id="actionLane" style="height:54px;">
              <div id="actionLaneContent" class="action-lane-content" :inert="editingLocked"></div>
              <span class="lane-empty-hint" id="actionLaneEmptyHint" :inert="editingLocked"><strong>还没有动作</strong><span><button type="button" class="library-hint-link" @pointerdown.stop @click.stop="highlightActionLibrary"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3"/></svg>动作库</button>添加后即可编排</span></span>
              <RetargetRefinementTrack v-if="showRefinementMarks" :edits="appliedRefinementEdits"
                :selected="refinementOpen ? refinementSelected : null" :scale="refinementScale" :last-frame="refinementLastFrame"
                :editable="refiningPose" :selected-adapt-range="refiningPose ? refinementAdaptRange?.id : undefined"
                @adapt-select="selectTimelineAdaptRange" @select="openRetargetRefinement(retargetModel, $event)"
                @start="refinement.startGesture" @transition="refinement.updateTransition" @end="refinement.endGesture"
                @adapt-range="refinement.setAdaptRange" />
            </div>
          </div>

          <!-- 所有工具排成一列，放在两条轨道(音乐片段+动作序列)的最左边、不和轨道内容(以及轨道文字标签)
               交叉的空白区域，参考剪辑软件工具栏的竖排图标做法。顶部/高度由 renderGridOverlay() 里和
               gridOverlay/playheadOverlay 同一套测量逻辑算出并写入 style。 -->
          <div class="seqtools-col" id="seqToolsCol" :inert="editingLocked">
            <button type="button" class="seqtool" id="undoBtn" title="撤销（Ctrl+Z）" disabled><EditorToolIcon name="undo" />撤销</button>
            <button type="button" class="seqtool" id="redoBtn" title="重做（Ctrl+Shift+Z）" disabled><EditorToolIcon name="redo" />重做</button>
            <button type="button" class="seqtool" id="multiSelectToggleBtn" title="直接点选多个动作片段"><EditorToolIcon name="select" />多选</button>
            <button type="button" class="seqtool" id="duplicateSelBtn" title="复制选中动作或音乐（Ctrl+C）"><EditorToolIcon name="copy" />复制</button>
            <button type="button" class="seqtool" id="pasteSelBtn" title="粘贴到播放头，放不下则接到对应轨道末尾（Ctrl+V）" disabled><EditorToolIcon name="paste" />粘贴</button>
            <button type="button" class="seqtool" id="clearAllTracksBtn" title="清空全部动作和音乐，可撤销"><EditorToolIcon name="clear" />清空整体</button>
            <button type="button" class="seqtool" id="bladeToggleBtn" title="开启后点击动作或音乐片段分割，再次点击退出"><EditorToolIcon name="blade" />刀片分割</button>
            <span class="playhead-split-controls"><label class="split-track-picker"><select id="splitTrackTarget" aria-label="播放头分割目标轨道" title="明确分割轨道，不受片段选中状态影响"><option value="action">动作轨</option><option value="music">音乐轨</option><option value="all">全部轨道</option></select></label><button type="button" class="seqtool" id="splitAtPlayheadBtn" title="在播放头处分割指定轨道，无需选中片段（Ctrl+K）"><EditorToolIcon name="split" />播放头分割</button></span>
            <button type="button" class="seqtool" id="shortcutHelpBtn" title="查看快捷键说明"><EditorToolIcon name="keyboard" />快捷键？</button>
            <span style="display:none"><button id="panToggleBtn"></button><button id="splitMusicToolBtn"></button><button id="metronomeToggleBtn"></button><button id="deleteSelBtn"></button><button id="gotoStartBtn"></button></span>
          </div>
        </div>
        </div>
        <div class="warntext" id="overflowWarn" style="display:none;"></div>
        <div class="transportsplit timeline-transport" v-show="focusedPreview==='main' || focusedPreview.startsWith('pool:')">
          <div class="transport-premiere" id="seqTransport">
            <div class="timeline-controls">
              <button type="button" class="transport-skipbtn" id="transportBackBtn" title="回到开头" aria-label="回到开头">|‹</button>
              <button type="button" class="transport-skipbtn" id="previousFrameBtn" title="上一帧（30fps）" aria-label="上一帧"><EditorToolIcon name="previousFrame" /></button>
              <button class="transport-playbtn" id="playBtn" title="播放">▶</button>
              <button class="transport-playbtn" id="atomicPlayBtn" title="暂停" style="display:none;">⏸</button>
              <button type="button" class="transport-skipbtn" id="nextFrameBtn" title="下一帧（30fps）" aria-label="下一帧"><EditorToolIcon name="nextFrame" /></button>
              <button type="button" class="transport-skipbtn" id="transportForwardBtn" title="前进">›|</button>
              <div class="audio-meter" id="audioMeterWrap" title="音频电平 · 辅助判断节奏">
                <div class="audio-meter-fill" id="audioMeterFill"></div>
              </div>
            </div>
            <input type="range" id="scrub" min="0" max="100" step="any" value="0">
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
        <section class="editor-global-info" aria-label="舞蹈全局设置">
          <div class="editor-global-actions"><slot name="global-actions" /></div>
          <EditorNameField v-model="seqNameModel" label="舞蹈名称" placeholder="输入舞蹈名称" />
          <RecordMetadata :record="findDance(props.danceId)" />
        </section>
        <WorkflowSteps label="舞蹈制作流程" :active="activeRightTab" :steps="workflowSteps" />
        <div class="workflow-body">
        <section v-if="activeRightTab === 'pool'" class="dance-overview" aria-label="舞蹈信息">
          <div class="overview-card">
          <h4 class="overview-card-head"><span class="overview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5"/></svg></span>基本信息</h4>
          <div class="overview-metrics">
            <div>
              <span>编排总时长</span>
              <div class="overview-metric-value"><strong>{{ summaryTime(arrangementDuration) }}</strong></div>
            </div>
            <div>
              <span>动作片段</span>
              <div class="overview-metric-value">
                <strong>{{ actionCount }}<small> 段</small></strong>
                <small :title="arrangementInfo.uniqueActions + ' 种动作'">{{ arrangementInfo.uniqueActions }} 种动作</small>
              </div>
            </div>
            <div>
              <span>处理状态</span>
              <div class="overview-metric-value">
                <strong class="overview-status" :class="{ ready: retargeted && !staleNotice }">{{ staleNotice ? '待更新' : retargeted ? '已重定向' : actionCount ? '待处理' : '待编排' }}</strong>
                <small :title="retargeted ? retargetModel : '未生成重定向'">{{ retargeted ? retargetModel : '未生成重定向' }}</small>
              </div>
            </div>
          </div>
          </div>
          <div class="overview-card">
            <h4 class="overview-card-head"><span class="overview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l11-2v13M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/></svg></span>音乐配置<span class="overview-head-note">{{ arrangementInfo.musicRows.length }} 首音乐</span>
            </h4>
            <template v-if="arrangementInfo.musicCount">
              <div v-for="music in arrangementInfo.musicRows" :key="music.key" class="overview-music-row" :title="`${music.name} · 原曲片段 ${music.range} · 共 ${music.duration.toFixed(1)} 秒 · ${music.tempo}`">
                <span class="music-row-name">{{ music.name }}</span><span class="music-row-range">{{ music.range }}</span><span class="music-row-duration">{{ music.duration.toFixed(1) }}秒</span><span class="music-row-tempo">{{ music.tempo }}</span>
              </div>
            </template>
            <p v-else class="overview-muted overview-empty-note"><span class="overview-empty-icon" aria-hidden="true">!</span><span>未添加音乐，可在音乐轨道选择；也可无音乐编排。</span></p>
          </div>
          <div class="overview-card"><AddedMaterialList :items="addedActions" kind="动作" @select="selectAddedAction" @remove="removeAddedAction" @preview="previewAddedAction" @favorite="favoriteAddedAction" @add="addAddedAction" /></div>
        </section>
        <Teleport defer :to="'#' + materialSplitTarget">
        <div class="righttabpanel material-library-panel" id="atomicPoolPanel" v-show="!editingLocked" :inert="editingLocked" :aria-disabled="editingLocked">
          <header class="material-library-header">
          <MaterialLibrarySort v-model="materialSort" v-model:descending="materialSortDescending" />
          <div class="material-library-tools"><strong>动作库</strong><div class="library-header-actions"><AutoPlayToggle v-model="poolAutoPlay" storage-key="dance-editor-actions" /></div></div>
          <FloatingMaterialPreview v-if="selectedMaterial && !poolAutoPlay" kind="动作" :name="selectedMaterial.name" :bvh="selectedMaterial.bvh" @close="selectedMaterial = null" />
          <div class="library-search-row">
          <input type="text" id="poolSearch" placeholder="搜索动作名称或标签" style="width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:var(--ui-radius, 4px); padding:8px 10px; font-size:12.5px;">
          
          <details class="library-filter-menu"><summary title="按动作类别筛选">筛选<span>⌄</span></summary><div class="library-filter-popover"><div class="chiprow" id="poolCatFilter"></div></div></details>
          </div>
          <button type="button" class="library-favorites-toggle" :aria-pressed="poolFavoritesOnly" :title="poolFavoritesOnly ? '正在仅显示收藏，点击显示全部' : '仅显示我的收藏'" @click="poolFavoritesOnly = !poolFavoritesOnly"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg>我的收藏</button>
          </header>
          <div class="chiplist" id="actionPool" style="margin-top:10px;"></div>
          <p class="panel-note" id="poolEmptyNote" style="display:none;">没有匹配的动作</p>
        </div>
        </Teleport>

        <div class="righttabpanel workflow-card-stack retarget-step" v-show="activeRightTab === 'retarget'">
          <section class="overview-card">
          <h4 class="overview-card-head"><span class="overview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="7" width="14" height="13" rx="2"/><path d="M12 3v4M8 12h2m4 0h2M9 16h6"/></svg></span>目标机型<span class="overview-head-note">{{ retargeted ? '已生成' : '待生成' }}</span></h4>
          <div class="modelpicker retarget-model-picker">
            <button type="button" class="mbtn" v-for="(v, k) in robotModels" :key="k" :class="{ active: k === retargetModel }"
              :disabled="retargeting" :aria-pressed="k === retargetModel"
              @click="selectRetargetModel(k)"><RobotModelIllustration :model="k" /><b>{{ k }}</b><span>{{ v.label }}</span></button>
          </div>
          <p class="retarget-model-note">{{ robotModels[retargetModel].label }} · {{ robotModels[retargetModel].note }}</p>
          <button type="button" class="btn primary retarget-generate" :disabled="!actionCount || retargeting || pendingTransitionCount > 0 || transitionBusy" @click="runRetarget">{{ retargeting ? '生成中…' : retargeted ? '重新生成重定向预览' : '生成重定向预览' }}</button>
          </section>
          <section class="overview-card retarget-results">
            <h4 class="overview-card-head"><span class="overview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 7 2 2 3-4m3 2h10M3 13h5m3 0h10M3 19h5m3 0h10"/></svg></span>重定向结果</h4>
            <template v-for="(v, k) in robotModels" :key="k">
              <div class="retarget-result-row">
                <RobotModelIllustration :model="k" /><b :style="{ color:v.color }">{{ k }}</b><span>{{ v.label }}</span>
                <small :class="{ ready: hasCurrentRetarget(k) }">{{ currentRetarget(k)?.refinement?.edits.length ? '已精修' : hasCurrentRetarget(k) ? '已生成' : '未生成' }}</small>
                <button v-if="k === 'G1' && hasCurrentRetarget(k)" type="button" class="btn small retarget-refine-button"
                  :disabled="retargeting || pendingTransitionCount > 0 || transitionBusy" :aria-expanded="retargetModel === k && refiningPose"
                  @click="openRetargetRefinement(k)">{{ retargetModel === k && refiningPose ? '收起' : '精修' }}</button>
                <button type="button" class="btn small ghost" :disabled="retargeting || !hasCurrentRetarget(k)" @click="previewRetargetModel(k)">预览</button>
              </div>
            </template>
          </section>
          <canvas ref="retargetCanvas" style="display:none"></canvas>
        </div>

        <!-- 处理与审核（工作台第 3 步）：上半部分是配置区（处理方式 → 参数 → 仿真方式 → 开始），下半部分是审核区
             （当前结果与新仿真各一行，预览 → 人工确认）。两种处理方式共用同一个重定向输入，各自出结果互不覆盖。 -->
        <div class="righttabpanel stepflow workflow-card-stack" v-show="activeRightTab === 'train'">
          <div class="sf-stale-notice" v-if="staleNotice">⚠ {{ retargeted ? '已有结果来自旧编排，请基于当前重定向结果重新处理' : '编排已修改，请重新重定向并处理' }}</div>

          <section class="overview-card">
          <h4 class="overview-card-head"><span class="overview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h7m4 0h7M3 12h12m4 0h2M3 18h3m4 0h11"/><circle cx="12" cy="6" r="2"/><circle cx="17" cy="12" r="2"/><circle cx="8" cy="18" r="2"/></svg></span>处理配置</h4>

          <!-- 选择组合：处理方式 + 重定向机型 决定下方显示的设置、按钮与可预览的仿真，用浅蓝底和下方白底区分。 -->
          <div class="sf-combo">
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
          </section>

          <section class="overview-card" v-if="processingMethod === 'reinforcement'">
            <h4 class="overview-card-head"><span class="overview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 3v17h17M7 15l4-5 4 2 5-7"/></svg></span>训练设置</h4>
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
          </section>

          <!-- 仿真结果怎么看，二选一：服务器仿真出固定机位（正面）视频，不能拖动；本地实时仿真可自由拖角度，
               但吃本机性能，能不能用交给用户对照推荐配置判断。 -->
          <section class="overview-card">
          <h4 class="overview-card-head"><span class="overview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="m10 8 5 3-5 3zM8 21h8m-4-4v4"/></svg></span>仿真配置</h4>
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
          </section>

          <!-- 浅灰框 = 结果与审核：当前结果与新仿真各占一张白卡，状态只用小标签表达；待确认时在新仿真卡内人工判定。 -->
          <section class="overview-card">
          <h4 class="overview-card-head"><span class="overview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h9l4 4v14H6zM14 3v5h5m-9 6 2 2 4-5"/></svg></span>仿真与审核</h4>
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
          </section>

        </div>
        </div>
        <div class="workflow-footer">
          <button v-if="activeRightTab !== 'pool'" type="button" class="btn ghost" @click="activeRightTab = activeRightTab === 'train' ? 'retarget' : 'pool'">上一步</button>
          <button v-if="activeRightTab === 'pool'" type="button" class="btn primary workflow-next" :disabled="!actionCount" :title="actionCount ? '进入重定向' : '请先添加动作'" @click="activeRightTab = 'retarget'">下一步：重定向</button>
          <button v-else-if="activeRightTab === 'retarget'" type="button" class="btn primary workflow-next" :disabled="!retargeted || retargeting || pendingTransitionCount > 0 || transitionBusy || refinementDirty" @click="activeRightTab = 'train'">下一步：训练仿真</button>
          <button v-else type="button" class="btn primary workflow-next" @click="finishAndReturn">完成，返回舞蹈库</button>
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
.simmode-opt { display:flex; align-items:flex-start; gap:7px; padding:7px 9px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); cursor:pointer; }
.simmode-opt.active { border-color:var(--accent); background:rgba(45,214,196,.08); }
.simmode-opt input { margin-top:2px; }
.simmode-opt b { display:block; font-size:12px; }
.simmode-opt small { display:block; color:var(--text-faint); font-size:10.5px; margin-top:2px; line-height:1.4; }
.embed-returnbar { display:flex; align-items:center; gap:10px; margin-bottom:8px; }
.embed-back {
  display:inline-flex; align-items:center; gap:4px; font-size:12.5px; font-weight:700;
  color:var(--accent); background:var(--accent-soft); border:1px solid transparent; border-radius:var(--ui-radius, 4px);
  padding:5px 11px; cursor:pointer;
}
.embed-back:hover { border-color:var(--accent); }
.embed-title { font-size:12px; color:var(--text-dim); }
.seqname-row { display:flex; align-items:center; gap:12px; margin-bottom:12px; padding:4px 0 10px; border-bottom:1px solid var(--border-soft); }
.seqname-row > .btn.primary { height:32px; padding:0 18px; border-radius:var(--ui-radius, 4px); font-size:12px; font-weight:600; box-shadow:0 2px 5px #4361ee18; }
/* 跟旁边"保存"按钮的盒子形状对齐：同样的圆角、同样的上下内边距（也就是同样的高度），不是 .badge
   那种胶囊形状——用户明确要求这两个矩形的上下长度和圆角角度要一致。 */
.save-status-badge {
  display:inline-flex; align-items:center; font-size:11px; font-weight:500;
  padding:0 2px; white-space:nowrap; flex-shrink:0; border:0;
}
.save-status-badge.warn { color:#b77928; background:transparent; }
.save-status-badge.ok { color:var(--ok); background:transparent; }
.seqname-input { flex:1; min-width:0; height:34px; box-sizing:border-box; font-size:17px; font-weight:600; letter-spacing:.2px; border:1px solid transparent; background:transparent; border-radius:var(--ui-radius, 4px); padding:3px 8px; color:var(--text); }
.seqname-input::placeholder { color:var(--text-dim); opacity:1; }
.seqname-input:hover { border-color:var(--border-soft); }
.seqname-input:focus { outline:none; border-color:var(--accent); background:var(--panel-2); }
.save-modal-mask { position:fixed; inset:0; background:rgba(0,0,0,.4); display:flex; align-items:center; justify-content:center; z-index:50; }
.save-modal { background:var(--panel); border:1px solid var(--border); border-radius:var(--ui-radius, 4px); padding:20px; width:320px; box-shadow:0 12px 32px rgba(0,0,0,.25); }
.save-modal-title { font-size:13px; font-weight:700; margin-bottom:12px; }
.local-sim-mask { position:fixed; inset:0; background:rgba(0,0,0,.55); display:flex; align-items:center; justify-content:center; z-index:60; }
.local-sim-modal { background:var(--panel); border:1px solid var(--border); border-radius:var(--ui-radius, 4px); padding:18px; width:min(86vw, 980px); box-shadow:0 20px 48px rgba(0,0,0,.35); }
.local-sim-head { display:flex; align-items:flex-start; justify-content:space-between; margin-bottom:10px; }
.local-sim-title { font-size:14px; font-weight:700; }
.local-sim-sub { font-size:11.5px; color:var(--text-faint); margin-top:3px; }
.local-sim-canvas-wrap { width:100%; height:min(60vh, 560px); border-radius:var(--ui-radius, 4px); overflow:hidden; background:var(--panel-2); border:1px solid var(--border-soft); }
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
.sf-chip { flex-shrink:0; padding:2px 8px; border-radius:var(--ui-radius, 4px); font-size:11px; font-weight:600; border:1px solid transparent; }
.sf-combo { padding:10px; border:1px solid #c9d2fb; border-radius:var(--ui-radius, 4px); background:#f3f5ff; }
.sf-combo-head { display:flex; align-items:baseline; justify-content:space-between; gap:6px; }
.sf-combo-head b { font-size:13px; color:#3446b8; }
.sf-combo-head span { font-size:10.5px; color:#5b6bc6; }
.sf-combo-label { margin:9px 0 5px; font-size:11px; font-weight:600; color:#3446b8; }
.sf-combo .sf-card { background:#fff; }
.sf-combo .sf-card.active { background:#fff; }
.sf-combo-hint { margin:6px 0 0; font-size:11px; line-height:1.5; color:#5b6bc6; }
.sf-combo-select { width:100%; height:32px; padding:0 8px; border:1px solid #c9d2fb; border-radius:var(--ui-radius, 4px); background:#fff; color:var(--text); font-size:12.5px; }
.sf-combo-select:focus { outline:none; border-color:#4a63e7; }
.sf-combo-select:disabled { color:var(--text-faint); }
.sf-label { margin:10px 0 7px; padding-left:8px; border-left:3px solid #4a63e7; font-size:12px; font-weight:700; color:var(--text); line-height:1.2; }
.sf-cards { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.sf-card { position:relative; display:flex; align-items:flex-start; gap:7px; padding:10px; min-height:58px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); cursor:pointer; }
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
.sf-box { padding:4px 10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); }
.sf-row { display:flex; align-items:center; gap:8px; padding:7px 0; }
.sf-row + .sf-row { border-top:1px solid var(--border-soft); }
.sf-row label { flex:0 0 64px; font-size:12px; color:var(--text-dim); }
.sf-row select { flex:1; min-width:0; height:32px; padding:0 8px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:#fff; color:var(--text); font-size:12.5px; }
.sf-row select:focus { outline:none; border-color:#4a63e7; }
.sf-row select:disabled { background:var(--panel-2); color:var(--text-faint); }
.sf-estimate { display:flex; align-items:center; justify-content:space-between; margin-top:14px; padding-top:12px; border-top:1px solid var(--border-soft); font-size:11.5px; color:var(--text-faint); }
.sf-estimate b { font-size:14px; color:var(--text); }
.sf-primary { width:100%; margin-top:10px; padding:10px 0; font-size:14px; background:#4a63e7; border-color:#4a63e7; }
.sf-divider { height:1px; margin:18px 0 14px; background:var(--border-soft); }
.sf-stale-notice { margin:0 0 12px; padding:8px 10px; border:1px solid #fdba74; border-left:3px solid #f97316; border-radius:0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0; background:#fff1e6; color:#c2410c; font-size:12.5px; font-weight:700; line-height:1.4; }
.sf-review { display:flex; flex-direction:column; gap:8px; padding:10px; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.sf-current { padding:8px 10px; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:#fff; font-size:12.5px; font-weight:700; color:var(--text); }
.sf-current.empty { color:var(--text-faint); font-weight:600; }
.sf-current-head { display:flex; align-items:center; gap:6px; min-width:0; }
.sf-current-title { flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sf-current .simconfirmrow { margin-top:8px; }
.sf-tag { flex:0 0 auto; padding:1px 6px; border-radius:var(--ui-radius, 4px); font-size:11px; font-weight:600; white-space:nowrap; }
.sf-tag.stale, .sf-tag.pending { background:#fef3c7; color:#b45309; }
.sf-tag.bad { background:#fee2e2; color:#b91c1c; }
.sf-preview { margin-left:auto; flex:0 0 auto; white-space:nowrap; padding:3px 7px; border:1px solid #c7d2fe; border-radius:var(--ui-radius, 4px); background:#fff; color:#4a63e7; font-size:11.5px; font-weight:600; cursor:pointer; }
.sf-preview:hover { background:#eef1ff; }
.step-foot { position:sticky; bottom:0; z-index:2; display:flex; justify-content:space-between; gap:10px; margin-top:16px; padding:12px 0 4px; border-top:1px solid var(--border-soft); background:var(--panel, #fff); }
.step-foot .btn { min-width:84px; }
.sf-next { display:inline-flex; align-items:center; gap:6px; padding:8px 14px; border-radius:var(--ui-radius, 4px); border:1px solid #4a63e7; background:#4a63e7; color:#fff; font-size:13px; font-weight:600; cursor:pointer; }

/* 双处理路径：流程条 + 方式切换 + 已产出结果 + 对比 */
.simconfirmrow { display:flex; gap:8px; margin-top:14px; }
.simconfirmed { display:flex; align-items:center; gap:10px; margin-top:14px; flex-wrap:wrap; }
.simconfirmed .btn { width:auto; padding:6px 11px; }
/* align-items 原来是 start：右栏卡片只按自己内容多高就多高，跟左边预览+时间轴那一长条比经常矮一截，
   底边对不齐、两栏参差不齐很难看。改成 stretch 后右栏（rightstack）会被拉伸到跟左栏同样高，
   .rightpanel 再用 flex:1 把这份高度实际占满（而不是卡片本身矮、下面露一截空白网格背景）。 */
.layout2 { display:grid; grid-template-columns: minmax(0,1fr) 340px; gap:14px; align-items:start; }
.layout2 > .panel { min-width:0; padding:0; border:0; border-radius:0; box-shadow:none; background:transparent; }
@media (max-width:1000px){ .layout2{grid-template-columns:1fr; align-items:start;} }
.rightstack { display:flex; flex-direction:column; gap:14px; min-width:0; }
.rightstack > .panel { margin-top: 0 !important; }
.rightpanel { padding:14px; display:flex; flex-direction:column; height:clamp(620px,calc(100vh - 130px),960px); min-height:0; overflow:hidden !important; }
.rightpanel > .editor-global-info { border-bottom:0; padding-bottom:5px; margin-bottom:6px; }
.workflow-body { flex:1; min-height:0; overflow:auto; padding:0 0 10px; scrollbar-width:thin; scrollbar-gutter:stable; }
.workflow-steps + .workflow-body { padding-top:14px; }
.workflow-footer { display:flex; align-items:center; gap:8px; flex:none; border-top:1px solid var(--border); padding-top:12px; }
.workflow-footer .btn { font-size:12px; border-radius:var(--ui-radius, 4px); }
.workflow-next { margin-left:auto; }
.workflow-body .library-return-placeholder { min-height:180px; margin-top:0; }
.workflow-body .library-dock-slot { height:auto; }
.workflow-body.library-docked { display:flex; flex-direction:column; overflow:hidden; gap:10px; }
.workflow-body.library-docked .dance-overview { flex:none; max-height:48%; overflow:auto; }
.workflow-body.library-docked .library-dock-slot { flex:1; min-height:0; }
.workflow-body.library-docked .library-dock-slot > .material-library-panel { height:100%; }
.dance-overview { display:flex; flex-direction:column; gap:10px; padding:2px 0; }
.workflow-card-stack { display:flex; flex-direction:column; gap:10px; padding:2px 0; }
.workflow-card-stack>.overview-card { flex:none; }
.workflow-card-stack .sf-combo,.workflow-card-stack .sf-box,.workflow-card-stack .sf-review { padding:0; border:0; background:transparent; }
.workflow-card-stack .sf-combo-label { color:var(--text-dim); font-size:11px; font-weight:500; }
.workflow-card-stack .sf-combo-label:first-child { margin-top:0; }
.workflow-card-stack .sf-row:first-child { padding-top:0; }
.workflow-card-stack .sf-row:last-child { padding-bottom:0; }
.workflow-card-stack .sf-row + .sf-row { border-top:0; }
.workflow-card-stack .sf-estimate { margin-top:10px; padding-top:8px; }
.workflow-card-stack .sf-current { background:var(--panel-2); font-weight:500; }
.workflow-card-stack :is(.retarget-model-note,.sf-combo-hint,.sf-hint,.sf-stale-notice) { color:var(--ui-hint-color); font-size:var(--ui-hint-size,10px); font-weight:400; }
.workflow-card-stack .sf-stale-notice { margin:0; }
.overview-summary-toggle { flex:none; display:flex; align-items:center; gap:8px; padding:10px; border:1px solid #e3e8ef; border-radius:var(--ui-radius, 4px); background:#f6f8fc; color:#64748b; font-size:11px; cursor:pointer; }
.overview-summary-toggle strong { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#344054; text-align:left; }
.overview-summary-toggle > span { flex:none; }
.overview-card { border:1px solid #e3e8ef; border-radius:var(--ui-radius, 4px); padding:0 12px 11px; background:#fff; overflow:hidden; }
.overview-card-head { display:flex; align-items:center; gap:7px; margin:0 -12px 10px; padding:6px 10px; background:#f1f4f8; border-bottom:1px solid #e3e8ef; color:#1e293b; font-size:12px; font-weight:600; }
.overview-icon { display:inline-flex; align-items:center; justify-content:center; width:19px; height:19px; border-radius:var(--ui-radius, 4px); background:#16a34a; color:#fff; box-shadow:0 1px 2px #16a34a40; }
.overview-icon svg { width:14px; height:14px; }
.overview-head-note { margin-left:auto; color:#64748b; font-size:10px; font-weight:400; }
.overview-name input { width:100%; box-sizing:border-box; height:32px; padding:5px 9px; border:1px solid #93c5fd; border-radius:var(--ui-radius, 4px); background:#eff6ff; color:#1e293b; font-size:12px; }
.overview-name input:focus { outline:2px solid #bfdbfe; outline-offset:1px; }
.overview-name { display:flex; flex-direction:column; gap:6px; }
.overview-name > span { color:#8994a5; font-size:11px; }
.overview-name > strong { font-size:15px; color:#28374e; line-height:1.5; overflow-wrap:anywhere; }
.overview-metrics { display:grid; grid-template-columns:minmax(0,.8fr) minmax(0,1.25fr) minmax(0,1.25fr); margin-top:6px; }
.overview-metrics > div { display:flex; flex-direction:column; align-items:flex-start; gap:4px; padding:2px 4px; border-right:1px solid #eceff4; min-width:0; }
.overview-metrics > div:first-child { padding-left:0; }
.overview-metrics > div:last-child { padding-right:0; border-right:0; }
.overview-metrics span { font-size:11px; color:#7c889b; }
.overview-metric-value { display:flex; align-items:baseline; gap:4px; width:100%; min-height:20px; white-space:nowrap; }
.overview-metric-value > strong { flex:none; }
.overview-metric-value > small { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.overview-metrics strong { font-size:14px; font-weight:700; font-variant-numeric:tabular-nums; color:#1e293b; }
.overview-metrics .overview-status { font-size:11px; padding:1px 4px; border-radius:var(--ui-radius, 4px); color:#ea580c; background:#fff7ed; }
.overview-metrics .overview-status.ready { color:#15803d; background:#f0fdf4; }
.overview-metrics small { font-size:11px; color:#8b96a7; font-weight:400; }
.overview-section { border-top:1px solid #edf0f5; padding-top:14px; }
.overview-section h4 { margin:0 0 12px; font-size:12px; font-weight:600; color:#475569; }
.overview-detail { display:flex; justify-content:space-between; gap:12px; margin:10px 0; font-size:11px; color:#8590a1; }
.overview-detail b { font-weight:500; color:#53647d; text-align:right; }
.overview-detail .overview-pending { color:#a18452; }
.overview-muted { margin:8px 0 0; color:#8b96a7; font-size:11px; line-height:1.8; }
.overview-empty-note { display:flex; align-items:flex-start; gap:6px; }
.overview-empty-icon { display:inline-flex; align-items:center; justify-content:center; flex:none; width:16px; height:16px; margin-top:2px; border-radius:50%; background:#f26b3a; color:#fff; font-size:11px; font-weight:800; line-height:1; }
.overview-music { display:flex; gap:7px; margin:8px 0; color:#536b96; font-size:12px; line-height:1.6; }
.overview-music span { overflow-wrap:anywhere; min-width:0; }
.overview-music-row { display:flex; align-items:center; gap:8px; min-width:0; padding:7px 0; font-size:11px; line-height:18px; white-space:nowrap; }
.music-row-name { flex:1 1 0; min-width:0; overflow:hidden; text-overflow:ellipsis; color:#536b96; }
.music-row-range { flex:0 1 auto; max-width:45%; overflow:hidden; text-overflow:ellipsis; color:#64748b; font-variant-numeric:tabular-nums; }
.music-row-tempo { flex:none; color:#536b96; font-variant-numeric:tabular-nums; }
.music-row-duration { flex:none; color:#64748b; font-variant-numeric:tabular-nums; }
.workflow-body .overview-library-return { width:100%; min-height:0; display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:8px; padding:4px 0; border:0; border-radius:0; background:transparent; text-align:left; }
.workflow-body .overview-library-return > span { font-size:11px; color:#8b96a7; }
.workflow-body .overview-library-return > strong { font-size:11px; font-weight:500; white-space:nowrap; }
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
  content:''; position:absolute; left:0; right:0; bottom:-9px; height:2px; border-radius:var(--ui-radius, 4px); background:transparent;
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
.previewbox { background:#04070d; border-radius:var(--ui-radius, 4px); height:320px; width:100%; min-height:180px; display:flex; flex-direction:column; position:relative; overflow:hidden; flex-shrink:0; }
:global(body.theme-light .previewbox),:global(body.theme-light .mini-preview) { background:#f3f6fa; }
:global(body.theme-light .previewbox .preview-resize-handle::after) { background:#b6c2d3; }
:global(body.theme-light .transportsplit) { background:#f3f6fa; color-scheme:light; }
.retarget-result-row > span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.retarget-result-row .retarget-refine-button { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
.preview-content { position:relative; flex:1 1 0; min-height:0; }
.default-preview-wrap { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; }
.default-preview-wrap > canvas { position:absolute; inset:0; width:100%; height:100%; min-width:0; }
.original-bvh-host { position:absolute; inset:0; }
.original-bvh-content #previewEmptyHint { display:none !important; }
.original-bvh-content :is(#editBadge,#editLabel,#skelCanvas,#emptyIdleCanvas) { display:none !important; }
.original-bvh-status {
  position:absolute; inset:0; display:grid; place-items:center; margin:0; padding:24px;
  background:var(--panel-2); color:var(--text-faint); font-size:12px; text-align:center;
}
.focused-canvas { position:absolute; inset:0; width:100%; height:100%; }
.rlane-empty { font-size:12px; color:rgba(255,255,255,.4); text-align:center; padding:0 24px; }
#previewEmptyHint { position:absolute; inset:0; z-index:4; display:flex; align-items:center; justify-content:center; padding:20px; gap:5px; line-height:28px; background:rgba(226,231,237,.32); color:#475569; font-weight:500; box-sizing:border-box; }
#previewEmptyHint .library-hint-link { align-self:center; line-height:20px; }
#previewEmptyHint::before { align-self:center; margin-bottom:0; }
#previewEmptyHint { backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px); }
/* 宽度一开始就拉满、不再跟着拖动变，用户改拖底边调整高度来控制画面整体大小——渲染器/mock 画布都是
   按容器实际宽高现算的，不用死守 16:9，高度想多高就多高。 */
.preview-resize-handle {
  position:absolute; left:0; right:0; bottom:0; height:11px; cursor:ns-resize; z-index:6;
  display:flex; align-items:center; justify-content:center;
}
.preview-resize-handle::after {
  content:''; height:4px; width:36px; border-radius:var(--ui-radius, 4px); background:rgba(255,255,255,.3);
  transition: background .12s ease;
}
.preview-resize-handle:hover::after, .preview-resize-handle.dragging::after { background:rgba(255,255,255,.65); }
.previewbox .badge { position:absolute; top:12px; left:12px; }
.previewbox .label { position:absolute; bottom:12px; right:14px; font-size:11px; color:var(--text-faint); max-width:70%; text-align:right; }
.previewbox.is-empty, .previewbox.is-empty .default-preview-wrap { background:#f3f6fa; }
.previewbox.is-empty .rlane-empty { color:#475569; font-weight:500; }
.transportrow input[type=range]{ flex:1; }
/* 之前播放条是贴在黑色画面下面、单独一块白底区域，跟画面之间隔着一道缝，看起来是两个不相关的东西拼在一起；
   现在把它也刷成跟画面一样的深色、紧贴着零间距、圆角只留在底部，视觉上跟画面融成一整块，跟参考图里
   视频画面和下面的播放条是同一块深色区域是一个道理。 */
.transportsplit { display:flex; flex-direction:column; gap:8px; background:#04070d; border-radius:0 0 var(--ui-radius, 4px) var(--ui-radius, 4px); padding:10px 18px 16px; color-scheme:dark; }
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
.audio-meter { width:8px; height:28px; border-radius:var(--ui-radius, 4px); overflow:hidden; background:var(--panel-2); border:1px solid var(--border); flex:0 0 auto; display:flex; align-items:flex-end; }
.audio-meter-fill {
  width:100%; height:0%; border-radius:0 0 var(--ui-radius, 4px) var(--ui-radius, 4px);
  background: linear-gradient(0deg, var(--ok), var(--warn) 72%, var(--danger) 92%);
}
.transport-playbtn {
  justify-self:center; width:26px; height:26px; border-radius:var(--ui-radius, 4px);
  background: rgba(31,157,92,.55); color:#fff; border:none; cursor:pointer;
  font-size:11px; display:flex; align-items:center; justify-content:center;
  transition: transform .1s ease, background .12s ease;
}
.transport-playbtn:hover { background: rgba(31,157,92,.8); transform: scale(1.06); }
.transport-playbtn:active { transform: scale(.96); }
.timeline-transport .transport-playbtn { background:var(--ok); }
.timeline-transport .transport-playbtn:hover { background:#11864a; }
.transport-skipbtn {
  width:28px; height:28px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:#fff;
  color:var(--text-dim); font-size:13px; font-weight:800; line-height:1; display:flex; align-items:center; justify-content:center;
}
.transport-skipbtn:hover { color:var(--accent); border-color:var(--accent); background:var(--accent-soft); }
.combo { position:relative; }
.combo input[type=text] {
  width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text);
  border-radius:var(--ui-radius, 4px); padding:8px 10px; font-size:13px; font-family:inherit;
}
.combo input[type=text]:focus { outline:none; border-color:var(--accent); }
.combo-list {
  position:absolute; left:0; right:0; top:calc(100% + 4px); z-index:20; max-height:220px; overflow-y:auto;
  background:var(--panel); border:1px solid var(--border); border-radius:var(--ui-radius, 4px); box-shadow:var(--shadow);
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
:deep(.sectionchip) { font-size:11px; padding:6px 10px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:var(--panel-2); color:var(--text-dim); cursor:pointer; }
:deep(.sectionchip.in-range) { background:var(--accent-soft); color:var(--accent); border-color:var(--accent); font-weight:700; }
.fieldhead-row { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:2px; }
.fieldhead-row label { margin:0; }
/* 从 chip 拖出来的跟手小标签，纯提示用，不接收任何事件（pointer-events 由 chip 自己的
   pointermove/pointerup 在 window 上监听，不依赖这个 ghost 元素本身）。 */
.chip-drag-ghost {
  position:fixed; z-index:999; pointer-events:none; padding:5px 10px; border-radius:var(--ui-radius, 4px);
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
  background: rgba(58,109,240,.18); border: 2px solid var(--accent); border-radius: var(--ui-radius, 4px);
  display:flex; align-items:center; justify-content:space-between; padding:0 14px; gap:6px;
  cursor:grab; overflow:visible;
}
/* 左边开始时间/右边结束时间/中间持续时长——三个都各自垫一小块不透明白底，把下面分区
   自己的文字盖住（不然重影），周围的波形还是透得出来。 */
:deep(.pending-box .pending-time) {
  font-size:10.5px; font-weight:700; color:#16213a; pointer-events:none; white-space:nowrap; z-index:1;
  background: rgba(255,255,255,.92); padding:2px 6px; border-radius:var(--ui-radius, 4px); font-variant-numeric: tabular-nums;
}
:deep(.pending-box .pending-time.dur) { color:var(--accent); }
:deep(.pending-box .pending-edge) {
  position:absolute; top:0; bottom:0; width:10px; opacity:.85; cursor:ew-resize; z-index:4;
  background: var(--accent);
}
:deep(.pending-box .pending-edge:hover) { opacity:1; }
:deep(.pending-box .pending-edge.left) { left:0; border-radius:var(--ui-radius, 4px) 0 0 var(--ui-radius, 4px); }
:deep(.pending-box .pending-edge.right) { right:0; border-radius:0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0; }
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
:deep(.music-wave .wb) { flex:1; min-height: 2px; background: rgba(45,214,196,.55); border-radius: var(--ui-radius, 4px); position: relative; z-index: 1; }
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
  position:absolute; top:6px; height:44px; border-radius:var(--ui-radius, 4px); overflow:hidden; cursor:grab;
  background:#0f2f4a; border:1px solid rgba(45,214,196,.5); user-select:none; touch-action:none;
}
:deep(.music-clip.selected) { box-shadow:0 0 0 2px var(--accent); }
:deep(.music-clip .cliplabel) {
  position:absolute; left:6px; top:3px; font-size:10px; font-weight:700; color:#fff; z-index:3;
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:calc(100% - 24px); pointer-events:none;
}
:deep(.music-clip .clip-wave) { position:absolute; inset:0; z-index:1; opacity:.9; }
:deep(.music-clip .clip-section-colors) { position:absolute; inset:0; pointer-events:none; overflow:hidden; border-radius:inherit; }
:deep(.music-clip .clip-section-colors > span) { position:absolute; top:0; bottom:0; box-sizing:border-box; border-right:1px solid rgba(100,116,139,.15); }
:deep(.music-clip .clip-wave .wb) { background: rgba(45,214,196,.65); }
/* 三角形音量包络：淡入由低到高，淡出由高到低，宽度表示时长，
   由 JS 内联 style 写 width，不接收事件（拖拽靠下面的小圆点）。 */
:deep(.music-clip .fade-shade) {
  position:absolute; top:0; bottom:0; z-index:2; pointer-events:none;
  background:rgba(57,117,79,.28);
}
:deep(.music-clip .fade-shade.fade-in) { left:0; clip-path:polygon(0 100%,100% 0,100% 100%); }
:deep(.music-clip .fade-shade.fade-out) { right:0; clip-path:polygon(0 0,100% 100%,0 100%); }
:deep(.music-clip .clip-trim-edge) { position:absolute; top:17px; bottom:0; width:8px; z-index:7; cursor:ew-resize; border-left:2px solid #509066; box-sizing:border-box; }
:deep(.music-clip .clip-trim-edge.left) { left:0; }
:deep(.music-clip .clip-trim-edge.right) { right:0; border-left:0; border-right:2px solid #509066; }
:deep(.music-clip .clip-trim-edge:hover) { background:#50906633; }
:deep(.music-clip .clip-trim-preview) { display:none; position:absolute; top:0; bottom:0; width:0; background:rgba(100,116,139,.55); backdrop-filter:grayscale(1); z-index:6; pointer-events:none; }
:deep(.music-clip.is-trimming .clip-trim-preview) { display:block; }
:deep(.music-clip .fade-handle) {
  position:absolute; top:0; width:20px; height:20px; margin-left:-10px;
  background:transparent; border:0; z-index:8; cursor:ew-resize;
}
:deep(.music-clip .fade-handle::before) { content:''; position:absolute; inset:3px; box-sizing:border-box; border:2px solid #fff; border-radius:50%; background:#2563eb; box-shadow:0 0 0 1px #1d4ed8,0 1px 4px #163a7c66; }
:deep(.music-clip .fade-handle::after) { content:'↔'; position:absolute; inset:3px; color:white; text-align:center; font-size:10px; line-height:14px; font-weight:700; }
:deep(.music-clip .fade-handle:hover::before) { background:#1d4ed8; box-shadow:0 0 0 3px #3b82f64d; }
:deep(.music-clip .fade-handle-out) { margin-left:0; margin-right:-10px; }
.trim-mask { position:absolute; top:0; bottom:0; left:0; background: rgba(4,7,13,.72); z-index:3; }
.trim-mask.right { left:auto; right:0; }
.trim-window { position:absolute; top:0; bottom:0; border-left:2px solid var(--accent); border-right:2px solid var(--accent); background: rgba(45,214,196,.06); z-index:3; }
.trim-handle { position:absolute; top:0; bottom:0; width:14px; margin-left:-7px; cursor: ew-resize; z-index:4; display:flex; align-items:center; justify-content:center; }
.trim-handle::after { content:''; width:4px; height:26px; border-radius:var(--ui-radius, 4px); background: var(--accent); box-shadow:0 0 0 2px rgba(4,7,13,.6); }
:deep(.trim-handle.locked) { cursor: default; opacity:.5; }
.trim-time { position:absolute; bottom:2px; font-size:9px; font-weight:800; color: var(--accent); background: rgba(4,7,13,.7); padding:1px 4px; border-radius:var(--ui-radius, 4px); z-index:4; white-space:nowrap; }
.trim-time.start { transform: translateX(2px); }
.trim-time.end { transform: translateX(-100%) translateX(-2px); }
.lanehead { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px; }
/* 标题条+搜索/选歌+波形轨道之前是三块各自带底色/边框的独立区域，叠在一起显得很碎。改成整个
   #fullSongOverviewBlock 共用一块底色/边框当"卡片"，标题条自己不再单独上色，视觉上是一整块。 */
#fullSongOverviewBlock { background:var(--panel-2); border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); padding:5px 12px; margin-bottom:12px; }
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
:deep(#actionLane .reshandle::after) { content:''; position:absolute; top:8px; bottom:8px; width:2px; border-radius:var(--ui-radius, 4px); background: currentColor; opacity:.5; }
:deep(#actionLane .reshandle-right::after) { right:2px; }
:deep(#actionLane .reshandle-left::after) { left:2px; }
:deep(#actionLane .track-block:hover .reshandle::after) { opacity:.9; }
:deep(#actionLane .track-block.selected) { box-shadow: 0 0 0 2px #3b82f6, 0 0 10px rgba(59,130,246,.55); }
:deep(#actionLane .track-block.current) { outline: 2px solid #5ec8ff; outline-offset: 1px; z-index: 5; }
/* 播放头落在过渡窄条上时点亮它自己（颜色跟动作块的蓝色区分开，用橙色表示"正在过渡混合"），
   这时两边动作块都不再单独描边——见 updatePlayheadTimeLabel()。 */
:deep(#actionLane .gap-block.current) { outline: 2px solid var(--warn); outline-offset: 1px; z-index: 6; }
#actionLane { cursor: text; position: relative; }
#actionLane:has(.retarget-refinement-track) { overflow:visible; }
#actionLane:has(.retarget-refinement-track) > .action-lane-content { overflow:hidden; }
.seqtool {
  /* flex:1 1 0 + min-height:0 让 7 个图标始终平分 seqtools-col 的可用高度，不管这块区域多高，
     总和永远刚好等于容器高度，不会溢出到轨道区域以外(之前 flex-shrink:0 是留给横排版本的，
     搬进竖排列表后会导致图标撑破容器，改掉)。 */
  flex: 1 1 0; min-height:0; max-height:22px;
  width:22px; padding:0; font-size:10.5px; line-height:1;
  display:flex; align-items:center; justify-content:center;
  background: var(--panel-2); border:1px solid var(--border); color:var(--text-dim);
  border-radius:var(--ui-radius, 4px); cursor:pointer; transition: background .12s ease, color .12s ease, border-color .12s ease;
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
  background: var(--panel); padding:1px 5px; border-radius:var(--ui-radius, 4px); box-shadow: 0 1px 4px rgba(23,59,50,.3); border: 1px solid var(--border);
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
.beat-track-scroll { overflow-x:auto; padding-top:0; }
.beat-track-scroll .tracks-wrap { min-width:100%; }
.beat-help { color:var(--text-faint); font-size:10.5px; }
.clip-beat-settings { display:flex; flex-wrap:wrap; align-items:center; gap:10px; width:100%; padding:8px; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); }
.clip-beat-settings[hidden], .beat-ruler-row[hidden] { display:none; }
.clip-beat-name { max-width:190px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.clip-beat-settings input { width:76px; }
.clip-beat-settings input, .clip-beat-settings select { color:var(--text); background:var(--panel-2); border:1px solid var(--border); border-radius:var(--ui-radius, 4px); padding:4px; }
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
.playhead-overlay { position:absolute; width:2px; transform:translateX(-50%); background:var(--danger); box-shadow:0 0 0 3px rgba(229,72,77,.12); pointer-events:none; z-index:8; }
.playhead-handle {
  position:absolute; top:-13px; left:50%; transform:translateX(-50%);
  width:12px; height:12px; background:var(--danger); border:2px solid #fff; border-radius:50%;
  clip-path:none;
  cursor: ew-resize; pointer-events:auto;
}
.playhead-tc {
  position:absolute; bottom:100%; left:50%; transform:translateX(-50%); margin-bottom:5px;
  background:var(--danger); color:#fff; font-size:10px; font-weight:800;
  padding:2px 7px; border-radius:var(--ui-radius, 4px); white-space:nowrap; pointer-events:none;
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
.seqtools-col { position:absolute; left:5px; width:32px; display:flex; flex-direction:column; align-items:center; gap:2px; z-index:9; background:#fff; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); padding:2px; }
:deep(#actionLane .track-block) {
  top:8px; height:32px; bottom:auto; border:0; border-radius:var(--ui-radius, 4px); background:var(--accent);
  color:#fff; font-size:12px; font-weight:760; box-shadow:none;
}
:deep(#actionLane .track-block.selected) { box-shadow: 0 0 0 2px rgba(18,102,255,.22); }
:deep(#actionLane .track-block.current) { outline:2px solid var(--danger); outline-offset:1px; }
:deep(.gap-block) { top:8px; bottom:auto; height:32px; width:8px; }
:deep(.gap-growfill) { bottom:8px; height:6px; border-radius:var(--ui-radius, 4px); }

.modelpicker { display:flex; gap:8px; }
.modelpicker .mbtn { flex:1; padding:8px 6px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:var(--panel-2); color:var(--text-dim); font-size:11.5px; font-weight:700; text-align:center; cursor:pointer; }
.modelpicker .mbtn.active { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
.mini-preview { background:#04070d; border-radius:var(--ui-radius, 4px); height:110px; overflow:hidden; cursor:pointer; border:1px solid transparent; transition: border-color .12s ease; }
.mini-preview:hover { border-color: var(--accent); }
.mini-preview.focused { border-color: var(--accent); }
.mini-preview canvas { width:100%; height:100%; }
.trainprogress { margin-top: 10px; }
.trainprogress-row { display:flex; justify-content:space-between; font-size:11px; color:var(--text-dim); margin-bottom:5px; }
.trainprogress-pct { font-weight:800; color:var(--accent); }
.trainchart-head { display:flex; justify-content:space-between; font-size:10.5px; color:var(--text-faint); margin-top:12px; margin-bottom:4px; font-weight:700; }
.trainchart { background:var(--panel-2); border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); height:90px; overflow:hidden; }
.trainchart canvas { width:100%; height:100%; display:block; }
/* 右栏拉伸到跟左边一样高之后，动作库列表如果还是死高度(220px)，下面就会空出一大截白底，
   跟"完成编排"按钮之间隔着难看的空白。改成 flex:1 让列表把 #atomicPoolPanel 分到的高度都吃满，
   动作多的时候依旧是内部滚动，不会把面板撑爆。 */
:deep(.chiplist) { display:flex; flex-direction:column; gap:8px; max-height:420px; overflow-y:auto; }
:deep(.chip) { display:flex; justify-content:space-between; align-items:center; gap:8px; background:var(--panel-2); border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); padding:7px 9px; font-size:11.5px; }
:deep(.chip button) { font-size:11px; padding:5px 9px; }
/* 动作名太长时以前是直接在 chip 里换行，把右边的分类标签和按钮一起挤歪——改成单行省略号，
   鼠标悬停（title 属性）还能看到完整名字。 */
:deep(.chip-info) { display:flex; align-items:center; gap:8px; min-width:0; flex:1; }
:deep(.chip-dot) { width:10px; height:10px; border-radius:var(--ui-radius, 4px); flex-shrink:0; }
:deep(.chip-name) { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.chip-cat) { font-size:9.5px; padding:1px 6px; flex-shrink:0; }
:deep(.chipbtns) { display:flex; align-items:center; gap:4px; flex-shrink:0; }
:deep(.chip-used) { display:inline-flex; align-items:center; justify-content:center; width:20px; height:24px; flex-shrink:0; cursor:default; }
:deep(.chip-used[hidden]) { display:none; }
.dance-space-card { margin:8px 0 10px; padding:10px 12px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.dance-space-head { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
.dance-space-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-top:9px; }
.dance-space-grid > div { padding:6px; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:var(--panel); }
.dance-space-grid span { display:block; color:var(--text-faint); font-size:10px; }
.dance-space-grid b { display:block; margin-top:3px; color:var(--text); font-size:12.5px; }
.space-muted { color:var(--text-faint); font-size:10.5px; line-height:1.35; }
.previewsplit { align-items:stretch; }
.previewsplit.material-split .preview-column { flex:1 1 0; min-width:0; width:50% !important; }
.previewsplit > :deep(.material-preview) { height:358px; }
.material-library-column { flex:1 1 0; min-width:0; height:358px; }
.material-library-panel { display:flex; flex-direction:column; min-height:0; height:100%; box-sizing:border-box; padding:10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); overflow:hidden; }
.rightstack > div > .material-library-panel { height:560px; margin-bottom:12px; }
.material-library-panel #actionPool { flex:1; min-height:0; max-height:none; overflow:auto; }
.material-library-panel .library-selected-preview { height:110px; flex:none; margin-bottom:8px; }
.material-library-panel > input, .material-library-panel > .chiprow, .material-library-tools { flex-shrink:0; }
.material-library-tools { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; font-size:12px; color:var(--text-dim); }
:deep(.chip:has(.editor-card-preview)) { flex-wrap:wrap; }
.music-track-name { flex-direction:column; gap:3px; justify-content:center; }
.music-track-name button { color:var(--accent); background:var(--panel); border:1px solid var(--border); padding:3px 5px; border-radius:var(--ui-radius, 4px); cursor:pointer; font-size:10px; }
#fullSongOverviewBlock { position:relative; left:var(--timeline-scroll-left,0px); width:var(--timeline-viewport-width,100%); box-sizing:border-box; z-index:20; padding:12px; border:0; border-top:1px solid #dce5f1; border-bottom:1px solid #dce5f1; border-radius:0; margin-bottom:8px; background:#eef3fa; box-shadow:inset 3px 0 0 #7097d8; isolation:isolate; }
#overviewWrap > .field:has(#musicCombo) { width:420px; max-width:100%; }
.seqtools-col { position:relative !important; top:auto !important; left:auto !important; width:100%; height:auto !important; flex-direction:row; flex-wrap:wrap; justify-content:center; gap:8px; padding:8px; box-sizing:border-box; margin:6px 0; }
.seqtools-col .seqtool { flex:0 0 30px; width:30px; height:30px; max-height:30px; }
.timeline-wrap .seqtools-col > .seqtool, .playhead-split-controls .seqtool { flex:0 0 auto; width:auto; padding:0 8px; font-size:12px; white-space:nowrap; }
.playhead-split-controls { display:inline-flex; align-items:center; gap:0; flex:none; }
.playhead-split-controls select { height:30px; padding:0 5px; border:1px solid #dfe4ed; border-radius:var(--ui-radius, 4px) 0 0 var(--ui-radius, 4px); color:#536074; background:#f5f7fb; font-size:12px; }
.playhead-split-controls .seqtool { border-radius:0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0 !important; margin-left:-1px; }
.seqtools-col .seqtool, .track-size-presets button { display:inline-flex; align-items:center; justify-content:center; gap:4px; }
.split-track-picker { position:relative; display:inline-flex; align-items:center; color:#536074; }
.split-track-picker > :deep(svg) { position:absolute; left:6px; pointer-events:none; }
.split-track-picker select { padding-left:24px; }
.track-clear-btn { margin-top:4px; border:1px solid #d5ddea; border-radius:var(--ui-radius, 4px); background:#fff; color:#53627c; font-size:10px; padding:2px 5px; cursor:pointer; }
.seqtools-col .music-split-tool { flex:0 0 auto; width:auto; padding:0 9px; font-size:12px; }
.transition-toolbar { display:flex; align-items:center; justify-content:space-between; padding:10px 12px 4px; gap:12px; }
.transition-toolbar > strong { font-size:13px; color:#344054; }
.transition-action { display:inline-flex; align-items:center; gap:8px; min-height:34px; padding:0 12px; border:1px solid #a7dbbb; border-radius:var(--ui-radius, 4px); background:#ecf9f0; color:#21864d; cursor:pointer; }
.transition-action.pending { background:#fff2e8; border-color:#f5b78b; color:#cf6427; }
.transition-action b { font-size:13px; }
.transition-action span { font-size:11px; padding-left:8px; border-left:1px solid currentColor; }
.transition-action:disabled { cursor:default; opacity:1; }
.transition-action:not(:disabled):hover { filter:brightness(.97); }
.beat-controls { justify-content:center; }
.track-size-presets { display:flex; align-items:center; justify-content:center; gap:5px; font-size:12px; }
.track-size-presets button { padding:4px 12px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text-dim); cursor:pointer; }
.track-size-presets button[aria-pressed="true"] { background:var(--accent); border-color:var(--accent); color:white; }
@media(max-width:1000px) { .previewsplit.material-split { flex-wrap:wrap; } .previewsplit.material-split .preview-column { flex-basis:100%; } .previewsplit :deep(.material-preview) { flex-basis:100%; } }
</style>

<style scoped>
/* Compact editing surface, matching the reference timeline. */
.timeline-wrap { border:1px solid #e1e5ed; border-radius:var(--ui-radius, 4px); background:#fff; padding:0; overflow:hidden; }
.timeline-wrap .seqtools-col { border:0; border-bottom:1px solid #e1e5ed; border-radius:0; margin:0; padding:8px 12px; background:#fafbfc; gap:8px; }
.timeline-wrap .seqtool { border:1px solid #dfe4ed; border-radius:var(--ui-radius, 4px); background:#fff; color:#536074; font-size:13px; box-shadow:none; }
.timeline-wrap .seqtool:disabled { opacity:.4; }
.timeline-wrap .seqtools-col > .track-size-presets { margin:0 0 0 8px; padding-left:12px; border-left:1px solid #e1e5ed; flex-shrink:0; gap:3px; }
.timeline-wrap #actionLane, .timeline-wrap #zoomLane { height:var(--editor-track-height,56px) !important; }
.timeline-wrap .track-row:has(#actionLane), .timeline-wrap #danceMusicTrackRow { min-height:0; }
.timeline-wrap .track-row:has(#actionLane) .track-name, .timeline-wrap #danceMusicTrackRow .track-name { min-height:0; }
.timeline-wrap :deep(#actionLane .track-block) { height:calc(var(--editor-track-height,56px) - 10px) !important; }
.timeline-wrap .track-size-presets > span { font-size:11px; color:#64748b; margin-right:5px; }
.timeline-wrap .track-size-presets > button { height:28px; padding:0 10px; font-size:12px; border-radius:var(--ui-radius, 4px); }
.timeline-wrap .beat-controls { padding:0 12px; }
.timeline-wrap .beat-track-scroll { scrollbar-width:none; }
.timeline-wrap .beat-track-scroll::-webkit-scrollbar { display:none; }
.timeline-wrap .track-row { border-color:#e3e6ed; border-left:0; border-right:0; }
.timeline-wrap .track-name { position:sticky; left:0; z-index:16; padding-left:16px; background:#f8f9fb; color:#344054; font-size:12px; font-weight:600; }
.timeline-wrap #danceMusicTrackRow .track-name { border-left:3px solid #66b85c; padding-left:13px; }
.timeline-wrap .track-row:has(#actionLane) .track-name { border-left:3px solid #8062da; padding-left:13px; }
.action-lane-content { position:absolute; inset:0; }
.timeline-wrap #actionLane, .timeline-wrap #zoomLane { background:repeating-linear-gradient(90deg,#f1f4f8 0 var(--time-band-width,40px),#f5f6f8 var(--time-band-width,40px) calc(var(--time-band-width,40px) * 2)); }
.timeline-wrap #gridOverlay { display:none; }
.timeline-wrap .track-row:not(.ruler-row):not(.beat-ruler-row) { border-top-color:#e7ebf1; border-bottom-color:transparent; }
.timeline-wrap .ruler-lane { background:#f8f9fb; font-size:10px; }
.timeline-wrap :deep(#actionLane .track-block) { top:5px; height:44px; border:1px solid var(--clip-edge); border-radius:var(--ui-radius, 4px); background:linear-gradient(180deg,var(--clip-fill),var(--clip-soft)) !important; color:var(--clip-ink) !important; box-shadow:none; }
.timeline-wrap :deep(#actionLane .track-block.selected) { border-color:#f26b3a; box-shadow:inset 0 0 0 1px #f26b3a,0 0 0 2px #f26b3a22; }
.retarget-model-picker { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:4px; padding:3px; background:#f3f4f6; border-radius:var(--ui-radius, 4px); }
.retarget-model-picker .mbtn { min-width:0; display:flex; flex-direction:column; align-items:center; gap:3px; padding:10px 3px; border:1px solid transparent; border-radius:var(--ui-radius, 4px); background:transparent; color:#1f2937; }
.retarget-model-picker .mbtn.active { border-color:#647bff; background:#fff; box-shadow:0 1px 5px #526bff22; }
.retarget-model-picker svg { width:64px; height:78px; }
.retarget-model-picker b { font-size:15px; }
.retarget-model-picker span { color:#7c8595; font-size:11px; }
.retarget-model-note { margin:10px 0; font-size:12px; line-height:1.6; color:#e17b30; }
.retarget-generate { width:100%; min-height:36px; border-radius:var(--ui-radius, 4px); background:#4c63ff; }
.retarget-results { container:retarget-results / inline-size; }
.retarget-results .retarget-result-row:last-child { margin-bottom:0; }
.retarget-result-row { display:flex; align-items:center; gap:5px; margin-bottom:8px; padding:8px 6px; border:1px solid #e1e5ed; border-radius:var(--ui-radius, 4px); background:#f9fafb; font-size:12px; }
.retarget-result-row svg { width:24px; height:34px; flex:none; }
.retarget-result-row > span { flex:1; min-width:0; color:#64748b; }
.retarget-result-row small { margin-inline-start:auto; padding:2px 5px; white-space:nowrap; background:#f0f1f3; color:#64748b; }
.retarget-result-row small.ready { background:#edfbe9; color:#48a638; }
.retarget-result-row .btn { flex:none; padding:3px 6px; white-space:nowrap; color:#536dfe; border-color:#bcc8ff; }
.retarget-result-row .btn:disabled { opacity:.4; cursor:not-allowed; }
@container retarget-results (max-width:205px) {
  .retarget-result-row { gap:3px; padding-inline:5px; }
  .retarget-result-row svg { width:16px; }
  .retarget-result-row:has(.retarget-refine-button) > span { display:none; }
  .retarget-result-row .btn { padding-inline:4px; }
}
.timeline-wrap :deep(#actionLane .blocklabel), .timeline-wrap :deep(#actionLane .blockdur) { color:var(--clip-ink); }
.timeline-wrap :deep(.music-clip) { top:5px; height:calc(var(--editor-track-height,56px) - 10px); box-sizing:border-box; border:1px solid #93c983; border-radius:var(--ui-radius, 4px); background:#f1f8ed; color:#354a31; }
.timeline-wrap :deep(.music-clip .cliplabel) { color:#354a31; top:2px; font-size:10px; line-height:14px; }
.timeline-wrap :deep(.music-clip .clip-wave) { top:18px; bottom:5px; gap:2px; align-items:center; justify-content:space-between; opacity:1; overflow:hidden; }
.timeline-wrap :deep(.music-clip .clip-wave .wb) { background:#76a86b; width:1px; flex:1 0 1px; min-height:1px; max-height:82%; border-radius:var(--ui-radius, 4px); }
.timeline-wrap :deep(.music-clip .clip-wave)::before { display:none; }
.timeline-wrap .lane-empty-hint { color:#8490a3; font-size:11px; }
.timeline-wrap #actionLaneEmptyHint { inset:6px 8px; justify-content:flex-start; text-align:left; padding:0 10px; gap:8px; border-radius:var(--ui-radius, 4px); background:linear-gradient(90deg,rgba(255,210,166,.24) 0%,rgba(255,210,166,.12) 18%,rgba(255,210,166,0) 38%); white-space:nowrap; overflow:hidden; }
.timeline-wrap #actionLaneEmptyHint::before { width:16px; height:16px; margin-right:0; background:#f26b3a; font-size:11px; }
.timeline-wrap #actionLaneEmptyHint strong { font-size:12.5px; font-weight:700; color:var(--text-dim,#475569); }
.timeline-wrap #actionLaneEmptyHint > span { font-size:11.5px; color:var(--text-faint); }
.timeline-wrap #actionLaneEmptyHint > strong,
.timeline-wrap #zoomLaneEmptyHint > .lz-title { flex:0 0 5em; width:5em; margin-right:2px; font-size:12.5px; }
.timeline-wrap #actionLaneEmptyHint .library-hint-link { margin-left:0; }
.timeline-wrap #actionLaneEmptyHint, .timeline-wrap #zoomLaneEmptyHint {
  position:absolute; left:var(--empty-hint-left,8px); right:auto; top:6px; bottom:auto;
  width:var(--empty-hint-width); height:calc(100% - 12px); margin-left:0;
  box-sizing:border-box; z-index:5;
}
.library-hint-link { pointer-events:auto; margin:0 5px; vertical-align:middle; }
.timeline-wrap #zoomWave { display:none; }
.timeline-wrap #zoomLaneEmptyHint { pointer-events:auto; z-index:5; }
.timeline-wrap .playhead-overlay { background:#e5544b; box-shadow:none; }
.timeline-wrap .playhead-handle { top:2px; width:14px; height:16px; border:0; border-radius:var(--ui-radius, 4px); background:#e5544b; }
.timeline-wrap .playhead-tc { bottom:auto; top:0; left:20px; transform:none; margin:0; display:none; }
.timeline-wrap .playhead-handle:hover .playhead-tc { display:block; }
.timeline-wrap .playhead-tc { background:#e5544b; border-radius:var(--ui-radius, 4px); font-size:10px; }
.timeline-wrap .music-track-name { align-items:flex-start; gap:5px; padding-left:10px !important; }
.music-track-buttons { display:flex; align-items:center; gap:2px; }
.music-track-buttons svg { display:block; }
.music-track-name .music-track-buttons button { height:20px; min-width:16px; padding:0 2px; font-size:9px; line-height:1; border:1px solid #d5ddea; border-radius:var(--ui-radius, 4px); background:#fff; color:#53627c; }
.music-track-name .music-track-buttons button:hover { border-color:#859eea; color:#4264d7; }
.preview-transport { flex:none; width:100%; padding:8px 10px; box-sizing:border-box; background:#f8fafc; border-top:1px solid #e2e7ef; }
.preview-transport .transport-premiere { display:grid; grid-template-columns:auto minmax(0,1fr); grid-template-rows:12px 30px; align-items:center; gap:6px 8px; width:100%; padding:0; background:transparent; border:0; }
.preview-transport #scrub { grid-row:1; grid-column:1 / -1; width:100%; margin:0; }
.preview-transport .timeline-controls { grid-row:2; grid-column:2; justify-self:end; display:flex; align-items:center; justify-content:center; gap:4px; padding:0; }
.preview-transport .timeline-controls .transport-skipbtn { flex:none; width:24px; height:24px; }
.preview-transport .timeline-time-row { grid-row:2; grid-column:3; justify-self:end; }
.preview-transport .transport-time { color:#64748b; font-size:10.5px; white-space:nowrap; }
.preview-transport .timeline-time-row { grid-column:1; justify-self:start; min-width:max-content; white-space:nowrap; }
.preview-transport .transition-action { grid-row:2; grid-column:3; justify-self:end; min-height:30px; padding:0 8px; gap:5px; }
.preview-transport .transition-action b { font-size:12px; }
.preview-transport #playBtn { background:#329a64; color:#fff; width:30px; height:30px; border-radius:50%; }
.workflow-readonly .timeline-wrap :is(.seqtools-col,.track-row:not(.action-track-row),.action-track-row > .track-name,.action-lane-content,#actionLaneEmptyHint),
.workflow-readonly .material-library-panel { opacity:.52; filter:grayscale(.75); }
.workflow-readonly .timeline-wrap { position:relative; }
.workflow-readonly .action-lane-content { clip-path:inset(0 0 0 var(--timeline-scroll-left,0px)); }
.return-arrangement-btn { position:absolute; right:12px; top:10px; z-index:40; display:inline-flex; align-items:center; gap:5px; height:30px; padding:0 10px; border:1px solid var(--accent,#4c63ff); border-radius:4px; background:var(--panel,#fff); color:var(--accent,#4c63ff); font-size:12px; box-shadow:0 3px 12px #24375a18; opacity:0; pointer-events:none; transition:opacity .15s; cursor:pointer; }
.timeline-wrap:hover > .return-arrangement-btn,.return-arrangement-btn:focus-visible { opacity:1; pointer-events:auto; }
.workflow-readonly :deep(#zoomLane.music-two-tier) { min-height:40px; }
.workflow-readonly :deep(#zoomLane > .music-source-half) { display:none; }
.workflow-readonly :deep(#zoomLane.music-two-tier > :is(.music-clips,#zoomLaneEmptyHint,#zoomWave)) { top:0; height:100%; }
#seqTransport { grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); }
#seqTransport .timeline-controls { position:relative; grid-column:2; justify-self:center; }
#seqTransport .timeline-time-row { grid-column:1; justify-self:start; min-width:0; max-width:100%; overflow:hidden; }
#seqTransport .transport-time { overflow:hidden; text-overflow:ellipsis; }
#seqTransport .audio-meter { position:absolute; left:calc(100% + 8px); top:50%; transform:translateY(-50%); }
.preview-transport :is(#playBtn,#atomicPlayBtn) { width:30px; height:30px; border-radius:var(--ui-radius,4px); background:var(--ok,#4c9c70); }
.preview-transport { container-type:inline-size; }
@container (max-width:340px) {
  #seqTransport { grid-template-columns:minmax(0,1fr); grid-template-rows:12px auto 30px; }
  #seqTransport .timeline-time-row { grid-column:1; grid-row:2; justify-self:center; }
  #seqTransport .timeline-controls { grid-column:1; grid-row:3; justify-self:center; }
}
</style>
