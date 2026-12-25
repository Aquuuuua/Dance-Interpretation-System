<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, onDeactivated, watch, nextTick } from 'vue'
import { ElButton } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import { useWorkspaceTabState } from '../../lib/workspaceTabs'
import { useRoute, useRouter } from 'vue-router'
import { materialTrackColor } from '../../lib/materialTrackColor'
import { musicSectionColor } from '../../lib/musicSectionColor'
import { createTimelineAudioMeter } from '../../lib/timelineAudioMeter'
import { toast, startSkeletonPreview, startFormationSkeletonPreview, makeDraggable } from '../../lib/proto'
import { startPointCloud3D, startFigureGrid, setFigure, getFigure, loadFigure } from '../../lib/pointcloud3d'
import { ROBOT_MODELS, robotActions, humanActions, addAction } from '../../lib/actionStore'
import MotionCreateModal from '../../components/MotionCreateModal.vue'
import { MAX_GENERATION_SECONDS } from '../../lib/motionGenerationStore'
import MapZonesOverlay from '../../components/MapZonesOverlay.vue'
import LightRigPreview from '../../components/LightRigPreview.vue'
import { effectName, cardName, cardKey, colorSwatchCss, LAYERS, PATTERN_COLORS, PATTERNS, PATTERN_MOTION, layerLabel, displayScene, autoLightLayout, LIGHT_TARGETS, LIGHT_AMPS, LIGHT_SPEEDS, MOVES, COLOR_FX, DIM_FX, BEAT_DIM, BEAT_STEPS, SENSE, SOUND_SOURCES, PHASES, LIGHT_TEAMS, LIGHT_PHASE_TEAMS, LIGHT_MOVE_TEAMS, LIGHT_TYPES, LIGHT_PRESETS, DEMO_BPM, defaultScene, normalizeScene, sceneType, sceneSummary, applyPreset, targetLabel, lightStatesAt, canSimulate, footprint, LIGHT_GROUPS, groupLabel, groupLights, lightTag, sceneEnvelope, beatStepTimes, colorStripCss, isBlackout, targetMeters } from '../../lib/lightSim'
import { COLOR_NAMES as PLAN_COLOR_NAMES, PLAN_TEMPLATES, PALETTES, sceneParts, defaultPlan, planTemplate, roleLabel, presetLabel, tidySections, generateCues } from '../../lib/lightPlan'
import { findProgram } from '../../lib/programStore'
import { maps, findMap, mapIsReady, ZONE_TYPES, addLight, removeLight, defaultMapLights, ensureMapLights } from '../../lib/mapStore'
import { currentAccount, hasPerm, isPlatformAdmin } from '../../lib/authStore'
import { isProgramCreator } from '../../lib/programStore'
import { myFormationTemplates, saveFormationTemplate } from '../../lib/formationTemplateStore'
import { MUSIC_LIBRARY } from '../../lib/musicLibraryStore'
import { fixtureType } from '../../lib/fixtureStore'
import { adaptScene, sceneCapNotes } from '../../lib/lightSim'
import { analyseFile, ensureAnalysis, analysisOf, rememberAnalysis, contentSections, MOMENT_LABEL } from '../../lib/musicAnalysis'
import { dances, canEditDance, createDance, duplicateDance } from '../../lib/danceStore'
import DanceWorkbench from './DanceWorkbench.vue'
import MaterialPreview from '../../components/MaterialPreview.vue'
import FloatingMaterialPreview from '../../components/FloatingMaterialPreview.vue'
import PreviewWindow from '../../components/PreviewWindow.vue'
import EditorToolIcon from '../../components/EditorToolIcon.vue'
import { stepTimelineFrame, timelineTime, timelineViewportDuration } from '../../lib/timelineFrame'
import { mountPausedTrackSplit } from '../../lib/pausedTrackSplit'
import { mountEditorSidebar } from '../../lib/editorSidebar'
import MaterialLibrarySort from '../../components/MaterialLibrarySort.vue'
import { bindPointerTimelineZoom } from '../../lib/pointerTimelineZoom'
import { closestNonOverlappingShift } from '../../lib/timelinePlacement'
import { mountMusicSourceUsage } from '../../lib/musicSourceUsage'
import { mountSourceRangeAdd } from '../../lib/sourceRangeAdd'
import { mountAdaptiveEditorToolbar } from '../../lib/adaptiveEditorToolbar'
import { bindMusicSourceSelection } from '../../lib/musicSourceSelection'
import { findRouteCollisions } from '../../lib/routeCollision'
import EditorNameField from '../../components/EditorNameField.vue'
import { useTrackHeightFit } from '../../lib/useTrackHeightFit'
import { mountActionFrameStrip } from '../../lib/actionFrameStrip'
import { MOTION_ASSET_BASE } from '../../lib/motionBackend'
import RecordMetadata from '../../components/RecordMetadata.vue'
import { recordOperation } from '../../lib/operationLog'
import PreviewArea from '../../components/PreviewArea.vue'
import AutoPlayToggle from '../../components/AutoPlayToggle.vue'
import ProgramDanceSummary from '../../components/ProgramDanceSummary.vue'
import FormationCueTimeline from '../../components/FormationCueTimeline.vue'
import { mountEditorCardPreviews } from '../../lib/editorCardPreviews'
import EffectPicker from '../../components/EffectPicker.vue'
import { executionResults, resultLabel, danceStage, danceAvailability, danceMatchesStatus, STATUS_FILTERS, availableResults } from '../../lib/executionStore'
import { dancePose, idlePose, walkPose, fitPose, ROBOT_STYLE, danceOverSummary } from '../../lib/robotMotion'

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
// 节目空间需求：自动计算。长、宽取全程所有机器人（含舞蹈位移、走位路线）走过的范围外接矩形，四周各留 0.5 m 机身余量；
// 净高取本节目用到的最高机型的身高再加 1.0 m。还没算出来（没有编排内容）时用示意值。
const DEFAULT_SPACE = { length: 8.6, width: 5.2, height: 2.8 }
const autoSpace = ref(null)
const programSpaceRequirement = computed(() => autoSpace.value || program.value?.spaceRequirement || DEFAULT_SPACE)
// 演出场地有三种模式：
//  ① 无场地：只排一个静态的开场站位，没有队形走位；
//  ② 自定义尺寸：没有地图，但填了场地长×宽（米），可以排队形走位，路程/速度按这个尺寸换算，没有进退场路径；
//  ③ 绑地图：用地图里画的表演区，路程/速度按地图填的场地尺寸换算，有进退场路径编排。
// 一个节目可以挂多个场地（地图或自定义尺寸混着来），同一时间用其中一个（activeVenueId，null＝无场地）。
// venues: [{ id, kind: 'map'|'size', mapId?, name?, length?, width? }]；队形坐标本来就按百分比存，
// 切换场地时站位按比例落到新场地里，编排内容共用一份。program.mapId/mapIds 仍同步维护（列表缩略图等沿用）。
function ensureVenues(p) {
  if (!p || p.venues) return
  const ids = p.mapIds && p.mapIds.length ? p.mapIds : (p.mapId ? [p.mapId] : [])
  p.venues = ids.map(id => ({ id: 'v-' + id, kind: 'map', mapId: id }))
  p.activeVenueId = p.mapId ? 'v-' + p.mapId : null
}
// 相同尺寸的模拟场地不重复保留（旧数据里已经重复的，打开时合并成一个）
function dedupeSizeVenues(p) {
  if (!p || !p.venues) return
  const seen = new Map(), remap = {}
  p.venues = p.venues.filter(v => {
    if (v.kind !== 'size') return true
    const key = `${Number(v.length)}x${Number(v.width)}`
    if (seen.has(key)) { remap[v.id] = seen.get(key); return false }
    seen.set(key, v.id)
    return true
  })
  if (remap[p.activeVenueId]) p.activeVenueId = remap[p.activeVenueId]
}
watch(program, p => { ensureVenues(p); dedupeSizeVenues(p) }, { immediate: true })
const venues = computed(() => program.value?.venues || [])
const activeVenue = computed(() => venues.value.find(v => v.id === program.value?.activeVenueId) || null)
const activeSizeVenue = computed(() => (activeVenue.value && activeVenue.value.kind === 'size' ? activeVenue.value : null))
// 每个场地条目（真实地图、模拟场地）下面都跟着自己的灯位折叠行；展开另一个场地时，同时把它切成当前场地。
const sizeLightsExpanded = ref('')
watch(() => activeVenue.value?.id, id => {
  if (sizeLightsExpanded.value && sizeLightsExpanded.value !== id) sizeLightsExpanded.value = ''
})
const venueMode = computed(() => (boundMap.value ? 'map' : activeSizeVenue.value ? 'size' : 'none'))
const hasVenue = computed(() => venueMode.value !== 'none')
// 队形坐标 0~100% 对应的真实米数：自定义尺寸用填的长宽，地图用地图填的场地长宽，都没有就退回 8.6×5.2 示意值。
const stageMeters = computed(() => {
  const sv = activeSizeVenue.value
  if (simZone.value) return { length: Number(sv.length) * 100 / simZone.value.zw, width: Number(sv.width) * 100 / simZone.value.zh }
  const m = boundMap.value
  if (m && m.siteLength && m.siteWidth) return { length: m.siteLength, width: m.siteWidth }
  return { length: DEFAULT_SPACE.length, width: DEFAULT_SPACE.width }
})
// 模拟场地在预览画面里的范围：预览舞台框的宽高比是固定的，模拟场地按填的长 × 宽的真实比例，居中画一块
// 尽量大的矩形（百分比坐标），队形站位、走位、舞蹈轨迹、合成预览的地板都以它为表演区。
const STAGE_ASPECT = 528 / 255
const simZone = computed(() => {
  const sv = activeSizeVenue.value
  const L = sv && Number(sv.length), W = sv && Number(sv.width)
  if (!(L > 0) || !(W > 0)) return null
  let zh = 84, zw = zh * (L / W) / STAGE_ASPECT
  if (zw > 88) { zw = 88; zh = zw * STAGE_ASPECT * W / L }
  return { x0: 50 - zw / 2, x1: 50 + zw / 2, y0: 50 - zh / 2, y1: 50 + zh / 2, zw, zh }
})
const figMode = ref('dot') // 队形俯视图里机器人的形象：dot 圆点 / contour 机型轮廓
const stageLabelText = computed(() => (activeSizeVenue.value ? `模拟场地 ${activeSizeVenue.value.length} × ${activeSizeVenue.value.width} m` : '舞台'))
const addableMaps = computed(() => bindableMaps.value.filter(m => !venues.value.some(v => v.kind === 'map' && v.mapId === m.id)))
// 表演区外接矩形换算成米（按地图填的场地长宽），用来和节目空间需求对比；地图没填尺寸就返回 null。
function zoneMeters(m) {
  const z = m && m.zones.find(z => z.type === 'performance')
  if (!z || !m.naturalW || !m.siteLength || !m.siteWidth) return null
  const xs = z.points.map(p => p[0]), ys = z.points.map(p => p[1])
  return {
    length: (Math.max(...xs) - Math.min(...xs)) / m.naturalW * m.siteLength,
    width: (Math.max(...ys) - Math.min(...ys)) / m.naturalH * m.siteWidth,
  }
}
function venueSize(v) {
  return v.kind === 'size' ? { length: Number(v.length), width: Number(v.width) } : zoneMeters(findMap(v.mapId))
}
function venueFit(v) {
  const z = venueSize(v), need = programSpaceRequirement.value
  if (!z) return { unknown: true }
  return { ok: z.length >= need.length && z.width >= need.width, length: z.length, width: z.width }
}
function venueName(v) {
  if (v.kind === 'size') return v.name || `自定义尺寸 ${v.length} × ${v.width} m`
  return findMap(v.mapId)?.name || '（地图已删除）'
}
function syncVenueFields(p) {
  const act = p.venues.find(v => v.id === p.activeVenueId)
  p.mapId = act && act.kind === 'map' ? act.mapId : undefined
  p.mapIds = p.venues.filter(v => v.kind === 'map').map(v => v.mapId)
}
let venueSeq = 1
function addMapVenue(mapId) {
  const p = program.value
  if (!p || !mapId) return
  ensureVenues(p)
  const v = { id: 'v-' + mapId, kind: 'map', mapId }
  p.venues.push(v)
  p.activeVenueId = v.id
  syncVenueFields(p)
}
// 演出场地面板按三类分段展示：真实地图 / 模拟场地 / 无需场地。点哪段就显示哪段对应的选项；
// 有现成场地的那段会顺带启用其中一个，没有就停在这段等用户添加。
const VENUE_TABS = [{ key: 'map', label: '真实地图', icon: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/></svg>' }, { key: 'size', label: '模拟场地', icon: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>' }, { key: 'none', label: '无需场地', icon: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>' }]
const venueTab = ref(null)
const venueTabNow = computed(() => venueTab.value || (activeVenue.value ? activeVenue.value.kind : 'none'))
const shownVenues = computed(() => venues.value.filter(v => v.kind === venueTabNow.value))
watch(() => program.value?.activeVenueId, () => { venueTab.value = null })
function pickVenueTab(key) {
  venueTab.value = key
  if (key === 'none') { activateVenue(null); return }
  const first = venues.value.find(v => v.kind === key)
  if (first) activateVenue(first.id)
}
const sizeFormLen = ref(12)
const sizeFormWid = ref(8)
function addSizeVenue() {
  const p = program.value
  const l = Number(sizeFormLen.value), w = Number(sizeFormWid.value)
  if (!p || !(l > 0) || !(w > 0)) { toast('请填写有效的场地长度和宽度（米）'); return }
  ensureVenues(p)
  const dup = p.venues.find(x => x.kind === 'size' && Number(x.length) === +l.toFixed(2) && Number(x.width) === +w.toFixed(2))
  if (dup) {
    // 已经有相同尺寸：不重复添加，直接切到那一个
    p.activeVenueId = dup.id
    syncVenueFields(p)
    toast(`已有 ${dup.length} × ${dup.width} m 的模拟场地，已切换到它`)
    return
  }
  const v = { id: 'vs-' + Date.now().toString(36) + (venueSeq++), kind: 'size', length: +l.toFixed(2), width: +w.toFixed(2) }
  v.lights = defaultSizeLights(v.length, v.width)
  p.venues.push(v)
  p.activeVenueId = v.id
  syncVenueFields(p)
}
function removeVenue(id) {
  const p = program.value
  if (!p) return
  p.venues = p.venues.filter(v => v.id !== id)
  if (p.activeVenueId === id) p.activeVenueId = p.venues[0] ? p.venues[0].id : null
  syncVenueFields(p)
}
function activateVenue(id) {
  const p = program.value
  if (!p) return
  p.activeVenueId = id || null
  syncVenueFields(p)
}
const root = ref(null)
const workspaceTab = useWorkspaceTabState()
watch(()=>program.value?.name,()=>workspaceTab.markDirty())
onDeactivated(()=>root.value?.__pauseWorkspace?.())
const arrangementStatus = ref('待编排')
const accessNeedsSetup = ref(true)
const activeWorkspace = ref('track')
const robotSlotsExpanded = ref(false)
useTrackHeightFit(root, {
  alignSidebar: true,
  sidebarAnchor: computed(() => activeWorkspace.value === 'access' ? '[data-tabpanel-scope="pb"][data-tabpanel="access"]' : null),
})
const hasPreviewContent = ref(false)
async function highlightDanceLibrary() {
  root.value?.querySelector('[data-tabs="pb"] [data-tab-target="track"]')?.click()
  await nextTick()
  const panel = root.value?.querySelector('#danceLibList')?.closest('.material-library-panel')
  if (!panel) return
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
  panel.getAnimations().forEach(animation => animation.cancel())
  panel.animate([{ outline:'2px solid transparent', outlineOffset:'-2px' }, { outline:'2px solid #f26b3a', outlineOffset:'-2px', backgroundColor:'#fff4ed' }, { outline:'2px solid transparent', outlineOffset:'-2px' }], { duration:900, iterations:2 })
}
const accessPendingLabel = ref('待编排')
const accessStatusHint = ref('进场、退场尚未保存，请保存进退场配置')
function doSave() { activeWorkspace.value === 'access' ? root.value?.__saveAccessConfig?.() : root.value?.__saveProgram?.() }
defineExpose({ doSave, arrangementStatus, activeWorkspace })
const addedDances = ref([])
let selectAddedDance = () => {}, removeAddedDance = () => {}
let previewAddedDance = () => {}, favoriteAddedDance = () => {}, addAddedDance = () => {}, syncAddedDances = () => {}
async function returnToVenueSettings() {
  root.value?.querySelector('[data-tabs="pb"] [data-tab-target="track"]')?.click()
  await nextTick()
  const venue = root.value?.querySelector('.program-info-section .ic-venue')
  venue?.scrollIntoView({ behavior:'smooth', block:'nearest' })
  venue?.querySelector('button, select, input')?.focus({ preventScroll:true })
}
const selectedMaterial = ref(null)
const largeMaterialPreview = ref(false)
const libraryAutoPlay = ref(false)
const materialSort=ref('createdAt'), materialSortDescending=ref(true)
const libraryFavoritesOnly = ref(false)
const materialDockTarget = 'program-material-dock-' + Math.random().toString(36).slice(2)
const materialSplitTarget = materialDockTarget + '-split'
// 舞台地图上叠一层对齐网格，纯给拖拽站位时肉眼对齐用的参考线，不影响任何真实坐标/数据——
// 跟着 #stageZoneZoom 同一层变换走，缩放/平移/绑不同地图的时候网格永远贴着当前画面，不会错位。
const showStageGrid = ref(false)
const showGrid1 = ref(false) // 模拟场地：1 米网格、0.5 米网格各自可选
const showGrid05 = ref(false)
// 俯视图上叠显舞蹈全程轨迹（带位移的舞蹈），出界的部分标红。
const showDanceTraj = ref(true)
const trajAny = ref(false) // 当前轨道上有没有带位移的舞蹈（有才显示节点的"站位含义"选项）
const cueTrajWarns = ref([]) // 弹窗里：下一支舞会走出表演区的提示
const cueRouteConflicts = ref([])
const cueAnchorShown = ref(false)
const cueStartInfo = ref('') // 当前节点的"开始状态"说明：取自哪个时刻
const cueHints = ref([]) // 每台要动的机器人此刻的状况提示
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
let cueMaskDown = false
function onCueMaskDown(e) { cueMaskDown = e.target === e.currentTarget }
function onCueMaskClick() {
  if (cueMaskDown && root.value && root.value.__cancelAddCueModal) root.value.__cancelAddCueModal()
  cueMaskDown = false
}
// 弹窗标题要显示"正在编辑哪个节点"——formationCues/activeCueIdx 是普通闭包变量不是响应式的，
// 模板绑不了，弹窗打开/切换节点时手动同步一份到这个 ref 上。
const modalCueTitle = ref('')
const modalCueIdx = ref(-1)
const modalCommitted = ref(false)
// 无地图模式没有队形节点/走位这套，只有一个静态的开场队形，弹窗里带队形模板工具栏。
const modalStatic = computed(() => !hasVenue.value)
const cueTemplateAtMap = computed(() => modalStatic.value || modalCueIdx.value === 0)
const cueCanUndo = ref(false), cueCanRedo = ref(false)
const cueTimelineState = ref({ groups: [], rows: [], activeId: null, robot: null, time: 0, end: 0, playing: false })
const DEFAULT_SAFETY_RADIUS = .85
const cueSafetyRadius = ref(DEFAULT_SAFETY_RADIUS), cueShowSafetyRanges = ref(true), cueLimitToPerformance = ref(true)
const cueSpaceReview = ref(null), cueMapExpanded = ref(false), cuePoseEditor = ref(null)
const cueZoneLegend = computed(() => {
  const types = new Set(boundMap.value?.zones?.map(zone => zone.type) || ['performance'])
  return ZONE_TYPES.filter(type => types.has(type.key))
})
watch(program, record => {
  const safety = record?.formationSafety || {}
  cueSafetyRadius.value = Math.max(.1, Math.min(5, Number(safety.radiusM) || DEFAULT_SAFETY_RADIUS))
  cueShowSafetyRanges.value = safety.showRanges !== false
  cueLimitToPerformance.value = safety.limitToPerformance !== false
  cueSpaceReview.value = null; cueMapExpanded.value = false; cuePoseEditor.value = null
}, { immediate: true })
const modalConfirmText = computed(() => {
  if (modalStatic.value || modalCueIdx.value === 0) return '确定'
  return modalCommitted.value ? '确认，更新轨道' : '确认，加入轨道'
})
const saveTemplateName = ref('')
// 灯光指令轨：每条提示是时间轴上的一个触发点（现场灯光切到哪个场景就一直保持到下一条提示，
// 不需要画出持续时间），跟音乐轨、队形轨共用同一把时间尺。是否真的接了声光控制系统（QLC+/
// grandMA 等）只影响"目标场景"这一个字段要不要填——没接的时候这条轨道就是给自己留计划用的
// 备忘条，随时可以加/接，不强求先有设备才能编排。
// 现在每条提示带一个灯光场景（模式 / 颜色 / 亮度 / 照向 / 幅度 / 速度 / 参与的灯），
// 由 Pad 按时间轴执行；照射角度不写死、也不需要人工设置，按地图上的灯位和高度自动换算（约定灯按标准方式安装）。
const showLightModal = ref(false)
const lightForm = ref({ id: null, name: '', fade: 1, note: '', scene: defaultScene() })
// 染色光走 RGB 任意混色；图案光则只能从 PATTERN_COLORS 的色轮档位里选。
const PATTERN_COLOR_OPTIONS = PATTERN_COLORS.filter(c => c.key !== 'auto')
function hexToRgb(hex) {
  const m = String(hex || '').replace('#', '').match(/^([0-9a-f]{6})$/i)
  if (!m) return { r: 255, g: 255, b: 255 }
  const n = parseInt(m[1], 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
const washRgb = computed(() => hexToRgb(lightForm.value.scene.color))
const washHexText = ref('#FFFFFF')
watch(() => lightForm.value.scene.color, value => {
  const hex = String(value || '').toUpperCase()
  if (/^#[0-9A-F]{6}$/.test(hex)) washHexText.value = hex
}, { immediate: true })
function setWashColor(value) {
  const hex = String(value || '').trim().toUpperCase()
  if (!/^#[0-9A-F]{6}$/.test(hex)) return false
  lightForm.value.scene.color = hex
  lightForm.value.scene.colorFx = 'fixed'
  lightForm.value.scene.preset = ''
  washHexText.value = hex
  return true
}
function commitWashHex() {
  let value = String(washHexText.value || '').trim()
  if (!value.startsWith('#')) value = '#' + value
  if (!setWashColor(value)) {
    washHexText.value = String(lightForm.value.scene.color || '#FFFFFF').toUpperCase()
    toast('请输入 6 位颜色码，例如 #FFB703')
  }
}
async function pickWashFromScreen() {
  if (!window.EyeDropper) { toast('当前浏览器不支持屏幕取色，请使用调色盘或输入颜色码'); return }
  try {
    const result = await new window.EyeDropper().open()
    if (result?.sRGBHex) setWashColor(result.sRGBHex)
  } catch (e) {
    // 用户按 Esc 取消取色时不提示错误。
  }
}
function setWashRgb(channel, value) {
  const rgb = { ...washRgb.value, [channel]: Math.max(0, Math.min(255, Math.round(Number(value) || 0))) }
  setWashColor('#' + [rgb.r, rgb.g, rgb.b].map(v => v.toString(16).padStart(2, '0')).join(''))
}
// 灯光仿真：编排逻辑在下面的闭包里（非响应式），这里放两份响应式镜像给叠加层用
const lightCuesView = ref([])
const playheadView = ref(0)
const showLightSim = ref(true)
// 灯光不是编排的必要前置项：进入节目时默认只显示一行摘要，需要时再展开完整灯光轨道。
const lightTrackExpanded = ref(true) // 灯光轨道常驻展开（不再提供收起）
// 灯光仿真读的是「当前场地」：绑了地图就用地图和它的灯位；用模拟场地就把长 × 宽拼成一张同结构的"场地图"，
// 灯位存在模拟场地上（离舞台左上角的米数）。无需场地没有尺寸，没法仿真。
const SIM_PX = 50 // 模拟场地的"像素"比例：每米 50 单位，只是为了套用地图那套换算
const simVenueLights = computed(() => {
  const sv = activeSizeVenue.value, sz = simZone.value
  if (!sv || !sz) return []
  const ox = sz.x0 / 100 * stageMeters.value.length, oy = sz.y0 / 100 * stageMeters.value.width
  return (sv.lights || []).map(l => ({ ...l, x: l.x + ox, y: l.y + oy }))
})
const simMap = computed(() => {
  if (boundMap.value) return boundMap.value
  const sv = activeSizeVenue.value, sz = simZone.value
  if (!sv || !sz) return null
  const bl = stageMeters.value.length, bw = stageMeters.value.width
  const X = v => v / 100 * bl * SIM_PX, Y = v => v / 100 * bw * SIM_PX
  return {
    id: 'sim-' + sv.id, naturalW: bl * SIM_PX, naturalH: bw * SIM_PX, siteLength: bl, siteWidth: bw, rotation: 0, corrections: [], lights: simVenueLights.value,
    zones: [{ id: 'z-sim', type: 'performance', tool: 'rect', points: [[X(sz.x0), Y(sz.y0)], [X(sz.x1), Y(sz.y0)], [X(sz.x1), Y(sz.y1)], [X(sz.x0), Y(sz.y1)]] }],
  }
})
// 真实地图的灯位自带灯型；模拟场地的灯没有灯型，按灯光台能驱动的迷你摇头灯算（仿真、发给灯光台都读这里）
const boundLights = computed(() => {
  const ls = simMap.value?.lights || []
  if (boundMap.value) return ls
  return ls.map(l => (l.type ? l : { ...l, type: 'mini18' }))
})
const lightSimReady = computed(() => canSimulate(simMap.value) && boundLights.value.length > 0)
// 顶部、落地各是什么灯：编排时不选灯具，生成和效果卡片按这里的能力来。
// 真实地图上有灯位的组，灯型跟着灯位走（在地图里改，同一组可以混装）；其余按迷你摇头灯算
const lightFixtureRows = computed(() => {
  const ls = boundLights.value
  return ['hang', 'floor'].filter(g => !ls.length || groupLights(simMap.value, ls, g).length).map(g => {
    const members = groupLights(simMap.value, ls, g), fromMap = !!boundMap.value && members.length > 0
    return { key: g, label: groupLabel(g), count: members.length, fromMap, types: fromMap ? [...new Set(members.map(l => l.type || 'mini18'))] : ['mini18'] }
  })
})
// 一条泳道的灯能做什么：every = 每盏都能，some = 至少一盏能。「全部灯」和旧的细分泳道按所有灯算
function capsForLane(lane) {
  const rows = lightFixtureRows.value.filter(r => lane === r.key || !['hang', 'floor'].includes(lane))
  const types = [...new Set(rows.flatMap(r => r.types))]
  if (!types.length) return null
  const keys = ['move', 'rgbw', 'gobo', 'wheel', 'strobe'], all = types.map(t => fixtureType(t).caps)
  return { types, every: Object.fromEntries(keys.map(k => [k, all.every(c => c[k])])), some: Object.fromEntries(keys.map(k => [k, all.some(c => c[k])])) }
}
// 这段效果灯做不到的提示：整组都做不到说「这组灯」，混装时说「部分灯」
function laneCapHint(lane, scene) {
  const f = capsForLane(lane)
  if (!f) return ''
  const allLack = sceneCapNotes(scene, f.some), partLack = sceneCapNotes(scene, f.every).filter(n => !allLack.includes(n))
  return [allLack.length ? '这组灯' + allLack.join('；') : '', partLack.length ? '部分灯' + partLack.join('；') : ''].filter(Boolean).join('；')
}
// 模拟场地的灯位编辑（地图的灯位在地图库里放）
const LIGHT_POS_MIN = -4
// 灯位的编辑对象：真实地图改地图上的灯位（要有场地尺寸才能按米换算），模拟场地改场地自己的灯位
const lightHost = computed(() => {
  const m = boundMap.value
  if (m) return m.siteLength && m.siteWidth ? { isMap: true, map: m, L: Number(m.siteLength), W: Number(m.siteWidth) } : null
  const sv = activeSizeVenue.value
  return sv ? { isMap: false, L: Number(sv.length), W: Number(sv.width) } : null
})
function sizeLights() {
  if (boundMap.value) return boundMap.value.lights
  const sv = activeSizeVenue.value
  if (sv && !sv.lights) sv.lights = []
  return sv ? sv.lights : []
}
const venueLights = v => (v.kind === 'map' ? findMap(v.mapId)?.lights : v.lights) || []
watch(() => venues.value.map(v => v.mapId || '').join(), () => venues.value.forEach(v => { if (v.kind === 'map') ensureMapLights(findMap(v.mapId)) }), { immediate: true })
// 模拟场地默认就带一套灯位（台口前方 2 盏吊挂 + 舞台两侧 2 盏落地），新建的场地直接有；
// 以前建的、还没有灯位字段的也补上。用户自己删光（空数组）就不再补，尊重他的选择。
const defaultSizeLights = (L, W) => autoLightLayout(Number(L), Number(W)).map((l, i) => ({ id: 'L' + (i + 1), ...l }))
watch(activeSizeVenue, sv => { if (sv && sv.lights === undefined) sv.lights = defaultSizeLights(sv.length, sv.width) }, { immediate: true })
function toggleSizeLights(v) {
  const close = sizeLightsExpanded.value === v.id
  if (!close && program.value?.activeVenueId !== v.id) activateVenue(v.id)
  sizeLightsExpanded.value = close ? '' : v.id
}
function resetSizeLights() {
  const host = lightHost.value
  if (!host) return
  if (host.isMap) host.map.lights = defaultMapLights(host.map)
  else activeSizeVenue.value.lights = defaultSizeLights(host.L, host.W)
  slPick.value = ''
  slPlacing.value = ''
  toast('已重置为默认 4 盏灯和位置')
}
// 加一盏：先选「顶部吊挂 / 落地」，再在平面图上点放的位置（slPlacing 记着正在放哪一种）
function addSizeLight(at, mount = 'hang') {
  const host = lightHost.value
  if (!host) return
  const list = sizeLights()
  let n = list.length + 1
  while (list.some(l => l.id === 'L' + n)) n++
  const x = at ? at.x : host.L / 2, y = at ? at.y : host.W + 1.2
  const name = (mount === 'hang' ? '顶部灯 ' : '落地灯 ') + (list.length + 1), height = mount === 'hang' ? 4.5 : 0.5
  let l
  if (host.isMap) {
    l = addLight(host.map.id, { x: 0, y: 0, height, mount })
    l.name = name
  } else {
    l = { id: 'L' + n, name, x: 0, y: 0, height, mount }
    list.push(l)
  }
  setSizeLight(l, 'x', x); setSizeLight(l, 'y', y)
  slPick.value = l.id
}
function removeSizeLight(id) {
  const host = lightHost.value
  if (boundMap.value) removeLight(boundMap.value.id, id)
  else if (host) activeSizeVenue.value.lights = sizeLights().filter(l => l.id !== id)
}
function setSizeLight(l, key, val) {
  if (key === 'name' || key === 'mount') { l[key] = val; return }
  if (key === 'side') { if (val) l.side = val; else delete l.side; return }
  const n = Number(val), host = lightHost.value
  if (!Number.isFinite(n) || !host) return
  // 地图的灯位在场地范围内；模拟场地可以放到舞台外面
  const hi = key === 'height' ? 20 : (key === 'x' ? host.L : host.W) + (host.isMap ? 0 : key === 'x' ? 4 : 6)
  const lo = key === 'height' || host.isMap ? 0 : LIGHT_POS_MIN
  l[key] = Math.round(Math.max(lo, Math.min(hi, n)) * 10) / 10
}
// 灯位平面图：俯视看舞台（上 = 后台、下 = 观众），灯是可拖动的圆点；拖动就是改「距左 / 距后」，比填数直观
const slPick = ref('')
const slPlan = computed(() => {
  const host = lightHost.value
  if (!host) return null
  const L = host.L || 8, W = host.W || 5
  if (host.isMap) {
    // 地图俯视：整个场地做底，表演区按标注的位置画出来
    const m = host.map, z = performanceZone.value
    const zonePts = z && m.naturalW ? z.points.map(p => `${p[0] / m.naturalW * L},${p[1] / m.naturalH * W}`).join(' ') : ''
    return { isMap: true, L, W, x0: 0, y0: 0, w: L, h: W, zonePts, r: Math.max(L, W) * 0.028, font: Math.max(L, W) * 0.03 }
  }
  const x0 = LIGHT_POS_MIN, y0 = LIGHT_POS_MIN, w = L + 4 - x0, h = W + 6 - y0
  return { L, W, x0, y0, w, h, r: Math.max(w, h) * 0.028, font: Math.max(w, h) * 0.03 }
})
let slDrag = null
function slDown(e, l) {
  if (!canEditMap.value) return
  slPick.value = l.id
  slDrag = { l, svg: e.currentTarget.ownerSVGElement }
  e.currentTarget.setPointerCapture(e.pointerId)
}
function slMove(e) {
  if (!slDrag) return
  const pt = slDrag.svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY
  const m = pt.matrixTransform(slDrag.svg.getScreenCTM().inverse())
  setSizeLight(slDrag.l, 'x', m.x); setSizeLight(slDrag.l, 'y', m.y)
}
function slUp() { slDrag = null }
// 放灯模式：点了「＋ 顶部灯 / ＋ 落地灯」后，平面图上点哪里就放在哪里（放完退出；按 Esc 或再点按钮取消）
const slPlacing = ref('')
function slStartPlace(mount) { slPlacing.value = slPlacing.value === mount ? '' : mount }
function slAddAt(e) {
  if (!slPlacing.value || !canEditMap.value || e.target.closest('.slp-light')) return
  const svg = e.currentTarget, pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY
  const m = pt.matrixTransform(svg.getScreenCTM().inverse())
  addSizeLight({ x: m.x, y: m.y }, slPlacing.value)
  slPlacing.value = ''
}
// 灯光轨泳道（从上到下 = 叠加顺序，下面覆盖上面）
const lightLanesView = ref(['all'])
const lightStates = computed(() => (lightSimReady.value && showLightSim.value)
  ? lightStatesAt(lightCuesView.value, playheadView.value, simMap.value, boundLights.value, lightLanesView.value) : [])
// 灯光编排方式：simple = 选模板自动生成（lib/lightPlan.js），pro = 分组泳道自由编排
const lightMode = ref('pro')
const showPlanModal = ref(false)
const planForm = ref(defaultPlan())
const planPreview = ref({ rows: [], source: '', noMusic: false })
const showPalettes = ref(false)
const showPlanWhy = ref(false) // 生成预览里每段的「依据」默认收起
const planPalettes = computed(() => {
  const tpl = planTemplate(planForm.value.template)
  const keys = tpl.palettes?.length ? tpl.palettes : [tpl.palette]
  return keys.map(key => PALETTES.find(p => p.key === key)).filter(Boolean)
})
const selectedPlanPalette = computed(() => PALETTES.find(p => p.key === planForm.value.palette) || planPalettes.value[0] || PALETTES[0])
watch(planForm, () => root.value?.__previewPlan?.(), { deep: true })
watch([() => planForm.value.template, () => planForm.value.palette], ([template, palette]) => {
  const tpl = planTemplate(template)
  if (tpl.palettes?.length && !tpl.palettes.includes(palette)) planForm.value.palette = tpl.palette
}, { immediate: true })
function pickPlanTemplate(t) {
  if (planForm.value.template !== t.key) {
    planForm.value.overrides = {}
    planForm.value.tweaks = {}
    planForm.value.motion = {}
    planForm.value.times = {}
  }
  planForm.value.template = t.key
  if (!t.palettes?.includes(planForm.value.palette)) planForm.value.palette = t.palette
}
const PLAN_WASH_OPTIONS = [
  { key: 'off', label: '关闭' }, { key: 'fixed', label: '固定色' }, { key: 'fade', label: '配色渐变' },
  { key: 'jump', label: '配色跳变' }, { key: 'breathe', label: '呼吸明暗' },
]
// 声控 = 亮度跟着音乐拍子走（只管亮度，不管运动和颜色）。选了就替代效果自己的明暗（比如「呼吸」的慢起伏）
const SOUND_PICK = [
  { key: 'off', label: '关闭' }, { key: 'flash', label: '每拍闪一下' }, { key: 'double', label: '每拍闪两下' },
  { key: 'breathe', label: '随拍起伏' }, { key: 'build', label: '越来越亮' }, { key: 'rush', label: '频闪越来越快' }, { key: 'volume', label: '随音量明暗' },
]
const PLAN_SOUND_OPTIONS = SOUND_PICK
const STROBE_BEATS = [{ key: 1, label: '每拍 1 下' }, { key: 2, label: '每拍 2 下' }, { key: 4, label: '每拍 4 下' }, { key: 'rush', label: '越来越快' }]
// 换色节奏：只在这张效果卡片本身有多种颜色时才有（彩虹渐变、七色跳变、派对狂欢…）。跳色还是渐变由卡片定，
// 这里只选换色按它自己的速度走，还是踩着音乐拍子换。单色卡片没有可换的颜色。颜色是这一段的那几种（至少 2 种）
const SOUND_WASH = [{ key: 'keep', label: '按自己的速度' }, { key: 'beat', label: '踩着拍子换' }]
// 选项直接说颜色怎么换：灯头在动的，颜色跟着运动一圈一圈地换；不动的，就是匀速地换；另一个是踩着音乐拍子换
const washLabel = (sc, k) => k === 'beat' ? '踩着拍子换' : sc?.move && sc.move !== 'none' ? '跟着运动换' : '匀速换'
const washMode = sc => (sc.colorFx === 'rainbow' ? 'fade' : 'jump')
function washState(sc) {
  if (isBlackout(sc)) return { ok: false, why: '熄灯' }
  if (sc.layer === 'pattern') return { ok: false, why: '只开了图案光' }
  if (sc.colorFx === 'fixed') return { ok: false, why: '单色效果' }
  if (!(sc.colors?.length >= 2)) return { ok: false, why: '颜色少于 2 种' }
  return { ok: true, colors: sc.colors }
}
const soundLight = sc => sc.sound?.light && sc.sound.light !== 'steady' ? sc.sound.light : sc.sound?.light === 'steady' ? 'off' : sc.rhythm === 'beat' ? (sc.beatDim === 'breathe' ? 'breathe' : 'flash') : 'off'
const soundWash = sc => washState(sc).ok && sc.sound?.wash && sc.sound.wash !== 'keep' ? 'beat' : 'keep'
// 改声控的亮度 / 颜色（三处共用）。亮度「不跟拍」但颜色还在跟拍时，亮度记成 steady（常亮）
function applySound(sc, part, v) {
  const washOn = sc.sound?.wash && sc.sound.wash !== 'keep'
  if (part === 'wash') {
    if (v === 'keep') { if (sc.sound) { sc.sound = { ...sc.sound, wash: 'keep' }; if (sc.sound.light === 'steady') delete sc.sound } }
    else sc.sound = { light: 'steady', ...(sc.sound || {}), wash: washMode(sc) }
    return
  }
  if (sc.rhythm === 'beat') {
    if (v === 'off') { sc.rhythm = 'time'; if (washOn) sc.sound = { ...sc.sound, light: 'steady' }; else delete sc.sound }
    else { sc.beatDim = beatDimOf(v); sc.sound = { wash: 'keep', ...(sc.sound || {}), light: v } }
    return
  }
  if (v === 'off') { if (washOn) sc.sound = { ...sc.sound, light: 'steady' }; else delete sc.sound }
  else sc.sound = { wash: 'keep', ...(sc.sound || {}), light: v }
}
const beatDimOf = k => ({ flash: 'flash', breathe: 'breathe' }[k] || 'flash') // 跟拍运动段网页仿真能画的闪法
// 效果本身亮度就在变（呼吸、频闪…），开了声控会被替代，提示一句
const ownDim = preset => { const pr = LIGHT_PRESETS.find(x => x.key === preset); return pr && pr.set.dim && pr.set.dim !== 'steady' ? pr.label : '' }
// 运动的选项：有音乐（有 BPM）时按拍子说——几拍走完一圈 / 一个来回，或每几拍一动；没音乐才说慢 / 中 / 快
const MOVE_UNIT = { sweep: '一来回', nod: '一来回', step: '一来回', circle: '一圈', figure8: '一个 8 字', random: '换一次位' }
function planMoveOptions(row, m) {
  if (!(row.bpm > 0)) return LIGHT_SPEEDS.map(s => ({ value: m.key + ':' + s.key, label: `${m.label} · ${s.label}速` }))
  const unit = MOVE_UNIT[m.key] || '一个周期'
  return [
    ...[8, 4].map(n => ({ value: `${m.key}:c${n}`, label: `${m.label} · ${n} 拍${unit}` })),
    ...[4, 2, 1].map(n => ({ value: `${m.key}:b${n}`, label: `${m.label} · 每 ${n} 拍一动` })),
  ]
}
const planPick = ref(null) // 自动生成预览里展开了哪一段的卡片
const planColor = ref(null) // 展开了哪一段的颜色
// 编辑弹窗里多色效果的可选颜色：配色方案 + 这一段已经在用的（含自定义）
const formColorChoices = computed(() => {
  const pal = PALETTES.find(p => p.key === lightForm.value.palette) || PALETTES[0]
  return [...new Set([...(pal.colors || []), ...(lightForm.value.scene.colors || [])].map(c => c.toLowerCase()))]
})
function toggleFormColor(c, add) {
  const sc = lightForm.value.scene
  const cur = (sc.colors?.length ? sc.colors : formColorChoices.value).map(x => x.toLowerCase())
  const next = cur.includes(c) && !add ? cur.filter(x => x !== c) : [...new Set([...cur, c])]
  if (next.length < 2) { toast('多色效果至少留 2 种颜色'); return }
  sc.colors = next; sc.color = next[0]
}
// 编辑弹窗头部的依据：只有自动生成的段才有；你自己换过的直接说明
const lightBasis = computed(() => {
  const w = lightForm.value?.why
  if (!w?.reason) return ''
  if (w.reason === '你换的') return '这一段的效果是你手动换过的'
  return '依据：' + [w.span, w.reason].filter(Boolean).join('，')
})
const colorNameOf = c => PLAN_COLOR_NAMES[c] || COLOR_NAMES[c] || '自定义 ' + c.toUpperCase()
// 颜色小按钮上的字：有名字写名字，自定义的只画色点（悬停看色值），免得一排「自定义 #XXXXXX」
const chipName = c => PLAN_COLOR_NAMES[c] || COLOR_NAMES[c] || ''
// 可选的颜色：配色方案的颜色 + 这一段已经在用的（含自定义的）
function planColorChoices(row) {
  return [...new Set([...(selectedPlanPalette.value.colors || []), ...(row.scene.colors || []), row.scene.color].filter(Boolean).map(c => c.toLowerCase()))]
}
function togglePlanColor(row, c) {
  const cur = (row.scene.colors || []).map(x => x.toLowerCase())
  const next = cur.includes(c) ? cur.filter(x => x !== c) : [...cur, c]
  if (next.length < 2) { toast('多色效果至少留 2 种颜色'); return }
  root.value?.__setPlanPart?.(row, 'color', next)
}
function addPlanColor(row, c) {
  c = c.toLowerCase()
  if (row.scene.colorFx === 'fixed') root.value?.__setPlanPart?.(row, 'color', c)
  else if (!(row.scene.colors || []).map(x => x.toLowerCase()).includes(c)) root.value?.__setPlanPart?.(row, 'color', [...(row.scene.colors || []), c])
}
// 预览里「运动节奏」只列当前这种运动的节奏，去掉前面重复的运动名
function planRhythmOptions(row) {
  const m = MOVES.find(x => x.key === row.scene.move) || MOVES[1]
  return planMoveOptions(row, m).map(o => ({ value: o.value, label: o.label.split(' · ').slice(1).join(' · ') }))
}
function planPartValue(row, part) {
  const sc = row.scene || {}
  if (part === 'move') {
    if (sc.move === 'none') return 'none'
    if (!(row.bpm > 0)) return `${sc.move}:${sc.speed || 'mid'}`
    if (sc.rhythm === 'beat') return `${sc.move}:b${sc.beats >= 4 ? 4 : sc.beats >= 2 ? 2 : 1}`
    return `${sc.move}:c${sc.cycleBeats === 16 ? 8 : sc.cycleBeats || { slow: 8, mid: 8, fast: 4 }[sc.speed] || 8}`
  }
  if (part === 'wash') {
    if ((sc.layer || 'wash') === 'pattern') return 'off'
    if (sc.dim === 'breathe') return 'breathe'
    return sc.colorFx === 'jump' ? 'jump' : sc.colorFx !== 'fixed' ? 'fade' : 'fixed'
  }
  if (part === 'pattern') return (sc.layer === 'pattern' || sc.layer === 'both') ? String(sc.pattern || 1) : 'off'
  if (part === 'sound') return soundLight(sc)
  if (part === 'soundWash') return soundWash(sc)
  return 'off'
}
// 简单模式下点某一段：在模板给的几个效果里换
// 编辑弹窗：先选类型、点预设（简单）；"细调"里按 运动 / 颜色 / 亮度 / 节奏 / 多灯配合 分层改（灵活），改了就算自定义
const lightTypeTab = ref('light')
const showLightTweak = ref(false)
const typePresets = computed(() => LIGHT_PRESETS.filter(x => x.type === lightTypeTab.value))
// 随机生成：在全部效果卡片（熄灯除外）里挑一张，配色方案里挑颜色，再随机节奏和声控；亮度、照向保持不变
// 标题跟着效果卡片走：选了哪张卡就写哪张的名字（没对上卡片的自定义组合写效果概括）；自己改过名字就不再跟
const formCardName = cardName
watch(() => lightForm.value.scene, sc => { if (showLightModal.value && !lightForm.value.nameTouched) lightForm.value.name = formCardName(sc) }, { deep: true })
function randomizeForm() {
  const pick = list => list[Math.floor(Math.random() * list.length)]
  const sc = lightForm.value.scene, old = sc.preset
  const cards = LIGHT_PRESETS.filter(p => p.type !== 'beat' && p.key !== 'blackout' && p.key !== old)
  pickPreset(pick(cards).key)
  const pal = PALETTES.find(p => p.key === lightForm.value.palette) || PALETTES[0]
  sc.color = pick(pal.colors)
  if (sc.colorFx !== 'fixed') sc.colors = [...pal.colors]
  if (formChanging.value) setRhythm(pick(rhythmOptions.value).key)
  // 效果自己就在变亮度（呼吸、频闪…）就不再随机叠声控，免得两种明暗打架
  setSound(ownDim(sc.preset) || Math.random() < 0.4 ? 'off' : pick(SOUND_PICK.filter(o => o.key !== 'off')).key)
}
function pickPreset(key) {
  const sc = lightForm.value.scene
  const sound = sc.sound, targetManual = sc.targetManual
  applyPreset(sc, key)
  // 灯头不动的光效默认朝表演区后部；有灯头运动的效果沿用原来的中心基准。
  // 用户手动选过“照向”以后不再替他改。
  if (!targetManual) sc.target = sc.move === 'none' ? 'back' : 'center'
  if (sound && key !== 'blackout' && sc.dim !== 'strobe') sc.sound = sound // 声控是叠加的，换效果不丢；频闪本身就在控亮度，不叠
}
// 运动节奏：连续（几拍一个周期）或跟拍（每几拍跳一下）。bpm 是这段所在音乐的拍速，没有音乐时为 0
// 灯头不动时，节奏说的是光变得多快：呼吸一次、颜色换一轮各用几拍（频闪的快慢是固定的，不给节奏）
const lightUnit = sc => sc.dim === 'breathe' ? (sc.colorFx !== 'fixed' ? '呼吸一次、换一种色' : '呼吸一次') : sc.colorFx === 'rainbow' ? '颜色转一轮' : sc.colorFx === 'jump' ? '颜色换一轮' : sc.dim === 'pulse' ? '脉冲一次' : '变一次'
const rhythmTitle = sc => sc.move !== 'none' ? '运动节奏' : sc.dim === 'breathe' ? '呼吸快慢' : sc.colorFx !== 'fixed' ? '换色快慢' : '变化快慢'
const rhythmOptions = computed(() => {
  const sc0 = lightForm.value.scene
  const unit = sc0.move !== 'none' ? MOVE_UNIT[sc0.move] || '一个周期' : lightUnit(sc0)
  const cont = lightForm.value.bpm > 0
    ? [8, 4].map(n => ({ key: 'c' + n, label: `${n} 拍${unit}` }))
    : LIGHT_SPEEDS.map(x => ({ key: x.key, label: x.label + '速' }))
  // 只有亮度在变（呼吸、脉冲）时不给「跟拍」：亮度跟拍就是「声控」那一行的事
  if (sc0.move === 'none' && sc0.colorFx === 'fixed') return cont
  return [...cont, ...[4, 2, 1].map(n => ({ key: 'b' + n, label: `跟拍 · 每 ${n} 拍${sc0.move !== 'none' ? '一动' : '换一次色'}` }))]
})
const rhythmValue = computed(() => {
  const sc = lightForm.value.scene
  if (sc.rhythm === 'beat') return 'b' + (sc.beats >= 4 ? 4 : sc.beats >= 2 ? 2 : 1)
  if (!(lightForm.value.bpm > 0)) return sc.speed || 'mid'
  return 'c' + (sc.cycleBeats === 16 ? 8 : sc.cycleBeats || { slow: 8, mid: 8, fast: 4 }[sc.speed] || 8)
})
function setRhythm(key) {
  const sc = lightForm.value.scene, bpm = lightForm.value.bpm
  // 声控的闪法在两种节奏之间带过去：跟拍时记在 beatDim，连续时记在 sound.light
  if (key[0] === 'b') {
    sc.beatDim = beatDimOf(sc.sound?.light || sc.beatDim)
    sc.rhythm = 'beat'; sc.beats = +key.slice(1)
    delete sc.cycle; delete sc.cycleBeats
    return
  }
  if (sc.rhythm === 'beat' && !sc.sound) sc.sound = { wash: 'keep', light: sc.beatDim === 'breathe' ? 'breathe' : 'flash' }
  sc.rhythm = 'time'
  const n = key[0] === 'c' ? +key.slice(1) : { slow: 8, mid: 8, fast: 4 }[key]
  sc.speed = { 8: 'mid', 4: 'fast' }[n] || 'mid'
  if (bpm > 0) { sc.cycleBeats = n; sc.cycle = +(n * 60 / bpm).toFixed(3) } else { delete sc.cycle; delete sc.cycleBeats }
}
// 声控（叠加）：亮度怎么跟拍。跟拍运动的段本身就按拍子闪，这里改的是它的闪法
const soundValue = computed(() => soundLight(lightForm.value.scene))
const formWash = computed(() => washState(lightForm.value.scene))
function setSound(key, part = 'light') { applySound(lightForm.value.scene, part, key) }
const teamValue = computed(() => lightForm.value.scene.team || (lightForm.value.scene.beatDim === 'alternate' ? (lightForm.value.scene.phase === 'offset' ? 'oddEven' : 'leftRight') : 'sync'))
// 运动配合默认左右镜像；没存过 moveTeam 的旧数据沿用 phase（预览和灯光台也是这么读的）
const moveTeamOf = sc => sc.moveTeam || (sc.phase === 'offset' || sc.phase === 'sync' ? sc.phase : 'mirror')
const moveTeamValue = computed(() => moveTeamOf(lightForm.value.scene))
const colorTeamValue = computed(() => lightForm.value.scene.colorTeam || (lightForm.value.scene.phase === 'offset' ? 'offset' : 'sync'))
function setTeam(key) {
  lightForm.value.scene.team = key
  // 多灯配合只管灯与灯之间的亮灭关系，不改已选的运动、颜色、声控和节奏。
  // 保存新字段后，旧数据里用 alternate 表达的交替不再需要继续承担这一职责。
  if (lightForm.value.scene.beatDim === 'alternate') lightForm.value.scene.beatDim = 'flash'
}
function setPhaseTeam(part, key) { lightForm.value.scene[part === 'move' ? 'moveTeam' : 'colorTeam'] = key }
function tweak(key, val) { lightForm.value.scene[key] = val; lightForm.value.scene.preset = '' }
const tweakSummary = computed(() => {
  const sc = lightForm.value.scene
  const lb = (list, k) => (list.find(x => x.key === k) || list[0]).label
  return [
    '运动：' + lb(MOVES, sc.move), '颜色：' + lb(COLOR_FX, sc.colorFx),
    '亮度：' + (sc.rhythm === 'beat' ? lb(BEAT_DIM, sc.beatDim) : lb(DIM_FX, sc.dim)),
    sc.rhythm === 'beat' ? `每 ${sc.beats} 拍一步` : '速度：' + lb(LIGHT_SPEEDS, sc.speed),
    lb(PHASES, sc.phase),
  ].join(' · ')
})
// 灯组只给三个：全部 / 顶部 / 落地（左右差异交给多灯配合）；旧数据的细分泳道只在正用着时显示
const LANE_ROWS = [['all', 'hang', 'floor']]
const laneRows = computed(() => {
  const cur = lightForm.value.lane || 'all'
  const rows = LANE_ROWS.map(r => r.map(k => LIGHT_GROUPS.find(g => g.key === k)))
  const legacy = LIGHT_GROUPS.find(g => g.legacy && g.key === cur)
  return legacy ? [...rows, [legacy]] : rows
})
const laneCount = k => boundLights.value.length ? groupLights(simMap.value, boundLights.value, k).length : null
// 现场有哪些灯：按 顶部 / 落地 列出，每盏标左右
const venueOverview = computed(() => ['hang', 'floor'].map(m => ({
  label: m === 'hang' ? '顶部' : '落地',
  lights: groupLights(simMap.value, boundLights.value, m).map(l => ({ id: l.id, name: l.name, tag: lightTag(simMap.value, boundLights.value, l).slice(3) })),
})).filter(g => g.lights.length))
// 编辑弹窗里「参与的灯」只列这段所在灯组的灯（按地图灯位自动归组）
const formGroupLights = computed(() => groupLights(simMap.value, boundLights.value, lightForm.value.lane || 'all'))
function toggleFormLight(id) {
  const sc = lightForm.value.scene
  const all = formGroupLights.value.map(l => l.id)
  const cur = sc.lights || all
  const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]
  sc.lights = next.length === all.length ? null : next
}
const formLightOn = id => !lightForm.value.scene.lights || lightForm.value.scene.lights.includes(id)
// ---- 编辑弹窗的实时预览：颜色条 + 亮度曲线 + 运动图标，跟轨道上的画法一致 ----
const MOVE_ICON = { none: '●', sweep: '↔', nod: '↕', circle: '◯', figure8: '∞', random: '✳', step: '⋯' }
const TYPE_ICON = { light: '◐', move: '↔', both: '✦', music: '♪' }
const COLOR_NAMES = { '#ffffff': '白', '#ffb703': '琥珀', '#ef476f': '玫红', '#2f6bff': '蓝', '#06d6a0': '青绿', '#8b5cf6': '紫' }
function envPath(scene, dur, w, h) {
  const n = Math.max(12, Math.min(160, Math.round(w / 2)))
  const env = sceneEnvelope(scene, dur, n)
  return `M0,${h} ` + env.map((v, i) => `L${(i / n * w).toFixed(1)},${(h - v * h * 0.92).toFixed(1)}`).join(' ') + ` L${w},${h} Z`
}
// 预设卡片上的小缩略图：按这个预设套到当前场景上会是什么样（4 秒）
function presetThumb(key) {
  const sc = { ...lightForm.value.scene }
  applyPreset(sc, key)
  if (key !== 'blackout' && !(sc.bright > 0)) sc.bright = 80
  return { strip: colorStripCss(sc, 30), path: envPath(sc, 4, 120, 26), icon: key === 'blackout' ? '⏻' : MOVE_ICON[sc.move] || '●', dark: key === 'blackout' }
}
const formIsDark = computed(() => isBlackout(lightForm.value.scene))
const formMoving = computed(() => lightForm.value.scene.move !== 'none')
// 这张卡片有没有随时间变的东西（灯头动、换色、呼吸 / 频闪…）：有才给节奏可调
const formChanging = computed(() => { const sc = lightForm.value.scene; return sc.move !== 'none' || sc.colorFx !== 'fixed' || (sc.dim !== 'steady' && sc.dim !== 'strobe') || sc.rhythm === 'beat' })
const formPreview = computed(() => {
  const sc = lightForm.value.scene, dur = Math.max(0.5, Number(lightForm.value.dur) || 4), W = 300
  const fade = Math.min(dur, Math.max(0, Number(lightForm.value.fade) || 0))
  return {
    strip: colorStripCss(sc, W / dur), path: envPath(sc, dur, W, 64), W,
    ticks: beatStepTimes(sc, dur).slice(1).map(t => t / dur * 100),
    fadePct: fade / dur * 100, icon: formIsDark.value ? '⏻' : MOVE_ICON[sc.move] || '●',
  }
})
// 图案光的颜色名：色轮上的固定色，或自动跳色（选了自动跳色，或只开图案光时选了会变色的效果）
function patColorName(sc) {
  const auto = sc.patColor === 'auto' || (sc.layer === 'pattern' && sc.colorFx !== 'fixed')
  return auto ? '色轮自动跳色' : (PATTERN_COLORS.find(c => c.key === sc.patColor) || PATTERN_COLORS[0]).label
}
function colorText(sc) {
  const wash = sc.colorFx === 'fixed' ? colorNameOf((sc.color || '#ffffff').toLowerCase()) : sc.colors?.length >= 2 ? `${sc.colorFx === 'rainbow' ? '渐变' : '跳色'}（${sc.colors.length} 色）` : (COLOR_FX.find(x => x.key === sc.colorFx) || COLOR_FX[0]).label
  const pat = `图案 ${sc.pattern}${sc.patMotion === 'auto' ? '（自动切换）' : sc.patMotion === 'shake' ? '（抖动）' : ''} · ${patColorName(sc)}`
  return sc.layer === 'pattern' ? pat : sc.layer === 'both' ? `染色 ${wash} + ${pat}` : wash
}
// 光的种类：这组灯里至少一盏有这路光才能选
function layerAvailable(key) {
  const c = capsForLane(lightForm.value.lane || 'all')?.some
  if (!c) return true
  const beam = c.gobo || c.wheel
  return key === 'wash' ? c.rgbw : key === 'pattern' ? beam : c.rgbw && beam
}
const layerDesc = computed(() => (LAYERS.find(x => x.key === lightForm.value.scene.layer) || LAYERS[0]).desc)
const patColorOn = key => { const sc = lightForm.value.scene; return key === 'auto' ? (sc.patColor === 'auto' || (sc.layer === 'pattern' && sc.colorFx !== 'fixed')) : (sc.patColor === key && !(sc.layer === 'pattern' && sc.colorFx !== 'fixed')) }
const formSummary = computed(() => {
  const sc = lightForm.value.scene, f = lightForm.value
  const lab = (list, k) => (list.find(x => x.key === k) || list[0]).label
  const t0 = Number(f.t) || 0, dur = Number(f.dur) || 0, mm = v => Math.floor(v / 60) + ':' + String(Math.round(v % 60)).padStart(2, '0')
  const teamParts = [
    teamValue.value !== 'sync' && `亮灭 · ${(LIGHT_TEAMS.find(o => o.key === teamValue.value) || LIGHT_TEAMS[0]).label}`,
    sc.move !== 'none' && moveTeamValue.value !== 'sync' && `运动 · ${(LIGHT_MOVE_TEAMS.find(o => o.key === moveTeamValue.value) || LIGHT_MOVE_TEAMS[0]).label}`,
    formWash.value.ok && colorTeamValue.value !== 'sync' && `换色 · 依次错开`,
  ].filter(Boolean)
  return [
    ...(formIsDark.value ? [['状态', '熄灯']] : [
      ['颜色', colorText(sc)],
      ['亮度', `${sc.bright}%` + (sc.dim !== 'steady' && sc.rhythm !== 'beat' ? ' · ' + lab(DIM_FX, sc.dim) + (sc.dim === 'strobe' ? `（${(STROBE_BEATS.find(o => o.key === (sc.strobeBeat || 2)) || STROBE_BEATS[1]).label}${sc.strobeBeat === 'rush' ? ' · ' + (sc.rushBeats || 16) + ' 拍一轮' : ''}）` : '') : '')],
      ['运动', sc.move === 'none' ? '不动' : `${lab(MOVES, sc.move)} · ${lab(LIGHT_AMPS, sc.amp)}幅度 · ${(rhythmOptions.value.find(o => o.key === rhythmValue.value) || {}).label || ''}`],
      ...(soundValue.value !== 'off' ? [['声控', (SOUND_PICK.find(o => o.key === soundValue.value) || {}).label]] : []),
      ...(teamParts.length ? [['配合', teamParts.join('；')]] : []),
    ]),
    ['时间', `${mm(t0)} – ${mm(t0 + dur)} · ${dur} 秒`],
  ]
})
function stepNum(key, delta, min) { lightForm.value[key] = Math.max(min, Math.round(((Number(lightForm.value[key]) || 0) + delta) * 10) / 10) }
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

// reactive：右侧"＋ 新增动作"（多模态生成 / 导入）入库后的动作要直接出现在这个列表里
const ATOMIC_ACTION_POOL = reactive([
  { name: 'A_双手擦窗画圈', cat: '上肢', dur: 3.6, color: '#2dd6c4' },
  { name: 'A_右手举手势', cat: '上肢', dur: 2.1, color: '#f5a623' },
  { name: 'B_双拳组合拳带步伐', cat: '全身', dur: 4.8, color: '#9a7bff' },
  { name: 'B_双拳组合拳站定', cat: '上肢', dur: 3.2, color: '#ff6b9d' },
  { name: 'B_右手为主组合拳', cat: '上肢', dur: 2.8, color: '#3ddc84' },
  { name: 'B_右手大幅出拳', cat: '上肢', dur: 2.4, color: '#5b9bff' },
  { name: 'B_左手大幅出拳', cat: '上肢', dur: 2.5, color: '#ffcf5c' },
  { name: 'B_原地旋转360°', cat: '全身', dur: 3.0, color: '#6bd97a' },
])
const inlinePoolCats = computed(() => ['全部', ...new Set(ATOMIC_ACTION_POOL.map(a => a.cat))])
watch(() => humanActions.filter(a => a.generationTaskId && a.status !== '有待处理问题' && (!currentAccount.value?.org || a.org === currentAccount.value.org)), list => {
  for (const a of list) {
    const name = a.arrangementName || a.name
    if (!ATOMIC_ACTION_POOL.some(item => item.name === name)) ATOMIC_ACTION_POOL.unshift({ name, cat:a.type, dur:a.duration, color:a.color, isNew:true, source:a.source })
  }
}, { immediate:true })
// 多模态新增动作：入库到动作库（actionStore），同时放进这里的列表顶部，点「+」即可加入序列
const showMotionCreate = ref(false)
function onMotionCreated(list) {
  list.forEach(a => {
    addAction('human', a)
  })
  inlinePoolCat.value = '全部'
  inlinePoolSearch.value = ''
}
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
  cleanupFns.push(mountEditorSidebar(el))
  let refreshPausedSplits=()=>{}
  let syncSourceMusic=()=>{}
  let sourceMusicExpanded=true
  const $ = (id) => el.querySelector('#' + id)
  const $$ = (sel) => el.querySelectorAll(sel)
  const previewContents=el.querySelector('.preview-main .window-content')
  const previewActions=el.querySelector('.preview-main .window-actions')
  if(previewContents && el.querySelector('.screen-transport')) previewContents.append(el.querySelector('.screen-transport'))
  if(previewActions && $('programLightLinkBtn')) previewActions.prepend($('programLightLinkBtn'))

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
  // 这个舞蹈块在这台机器人的机型上处于什么状态：done 已有可部署结果（已重定向）/ raw 未重定向 / draft 舞蹈还在编排中
  function blockRetargetState(b, model) {
    const d = danceOfBlock(b)
    if (!d) return 'draft'
    if (danceStage(d) === '编排中') return 'draft'
    return availableResults(d.id, model).length ? 'done' : 'raw'
  }
  function blockStageHtml(b, model) {
    const st = blockRetargetState(b, model)
    if (st === 'done') return `<span class="block-stage status-badge tone-single">可部署</span>`
    if (st === 'raw') {
      const mlabel = ROBOT_MODELS[model] ? ROBOT_MODELS[model].label : model
      return `<span class="block-stage status-badge tone-retarget">未重定向 · ${mlabel}</span>`
    }
    return `<span class="block-stage status-badge tone-draft">编排中</span>`
  }
  function firstDanceName(s) { return s.blocks[0] ? s.blocks[0].name : '' }
  let activeSlot = 0
  let slotPicked = false // 点过位号才在 3D 里高亮那一台
  // 每台机器人固定一个标记色（轨道左侧小圆点、俯视图圆点、位号列表都用这份），位号列表最先渲染，所以定义放在这里。
  const ROBOT_COLORS = ['#f5a623', '#3ddc84', '#5b9bff', '#ff6b9d', '#9a7bff', '#2dd6c4']
  function robotColor(i) { return ROBOT_COLORS[i % ROBOT_COLORS.length] }
  // 基本信息里的三格概览：机器人数量（及机型数）、总时长（及舞蹈段数）、可执行状态（轨道上的舞蹈是否都已可部署）。
  function renderBaseInfo() {
    const box = $('baseInfoGrid')
    if (!box) return
    const models = new Set(slots.map(x => x.model)).size
    const pairs = slots.flatMap(x => x.blocks.filter(b => !b.isTransit).map(b => ({ b, model: x.model })))
    const ready = pairs.filter(p => blockRetargetState(p.b, p.model) === 'done').length
    const rawN = pairs.filter(p => blockRetargetState(p.b, p.model) === 'raw').length
    const total = pairs.length
    const st = total === 0 ? ['暂无舞蹈', 'muted'] : ready === total ? ['可执行', 'ok'] : ['待处理', 'warn']
    const stIco = st[1] === 'ok' ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg>' : st[1] === 'warn' ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/></svg>' : '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>'
    const cell = (cls, ico, label, val, hint, title, tag) => `<div class="${cls}"${title ? ` title="${title}"` : ''}><div class="bi-top"><i>${ico}</i><span>${label}</span></div><b${tag ? ' class="tag"' : ''}>${val}</b>${hint ? `<small>${hint}</small>` : ''}</div>`
    $('baseRobotInfo').innerHTML = `<span>机器人</span><b>${slots.length} 台</b><small>${models}机型</small>`
    box.innerHTML = cell('', '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>', '总时长', fmtPlay(totalTrackDur()).replace(/\.000$/, ''), `${total}段`)
      + cell(`bi-${st[1]} bi-status`, stIco, '执行状态', st[0], rawN ? `${rawN} 段未重定向` : `${ready}/${total} 段可部署`, '每段舞蹈都要在所选机型上完成重定向、可部署，才能下发执行', true)
  }
  function renderSlots() {
    renderBaseInfo()
    $('robotCountInput').value = slots.length
    if (typeof renderTrajOverlay === 'function') setTimeout(renderTrajOverlay, 0)
    // 每台机器人一行：左侧是这台机器人的固定颜色条（跟轨道、俯视图里的颜色一致），中间是位号（还没排舞会提醒），
    // 右侧直接是机型下拉——想改哪台的机型，在它自己这一行改就行，不用先选中再去别处找。
    const modelOpts = cur => Object.entries(ROBOT_MODELS).map(([k, m]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${m.label}</option>`).join('')
    $('slotList').innerHTML = slots.map((s, i) => {
      const dances = s.blocks.filter(b => !b.isTransit).length
      return `<div class="slotrow ${i === activeSlot ? 'active' : ''}" data-i="${i}">`
        + `<i class="sdot" style="background:${robotColor(i)}"></i>`
        + `<span class="sn">${s.n}</span>${dances ? '' : '<small class="none">未排舞</small>'}`
        + `<select class="slot-model" data-i="${i}" title="切换${s.n}的机型">${modelOpts(s.model)}</select>`
        + `<button type="button" class="slot-remove" data-i="${i}" ${s.locked ? 'disabled' : ''} title="${s.locked ? '轨道已锁定' : '删除'+s.n+'及其编排，可撤销'}" aria-label="删除${s.n}"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg></button></div>`
    }).join('')
    $$('.slot-remove').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation()
      el.__removeRobotSlot?.(+btn.dataset.i)
    }))
    $$('.slot-model').forEach(sel => {
      sel.addEventListener('click', e => e.stopPropagation())
      sel.addEventListener('change', () => {
        const i = +sel.getAttribute('data-i'), sl = slots[i]
        const from = ROBOT_MODELS[sl.model] ? ROBOT_MODELS[sl.model].label : sl.model
        sl.model = sel.value
        toast(`${sl.n} 的机型：${from} → ${ROBOT_MODELS[sl.model].label}`)
        renderSlots()
        renderTrackRows()
      })
    })
    $$('.slotrow').forEach(elm => elm.addEventListener('click', () => {
      activeSlot = +elm.getAttribute('data-i')
      slotPicked = true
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
        ;['curves', 'headings', 'walkSpeed', 'walkDuration', 'pathBase', 'pathStale'].forEach(key => {
          if (!cue[key]) return
          const sh = {}
          Object.keys(cue[key] || {}).forEach(k => { sh[+k >= idx ? +k + 1 : +k] = cue[key][k] })
          cue[key] = sh
        })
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
    const sz = simZone.value
    if (sz) return `polygon(${sz.x0.toFixed(2)}% ${sz.y0.toFixed(2)}%, ${sz.x1.toFixed(2)}% ${sz.y0.toFixed(2)}%, ${sz.x1.toFixed(2)}% ${sz.y1.toFixed(2)}%, ${sz.x0.toFixed(2)}% ${sz.y1.toFixed(2)}%)`
    const zone = performanceZone.value
    const map = boundMap.value
    if (!zone || !map || !map.naturalW) return DEFAULT_CLIP
    const pts = zone.points.map(([x, y]) => `${(x / map.naturalW * 100).toFixed(2)}% ${(y / map.naturalH * 100).toFixed(2)}%`)
    return `polygon(${pts.join(', ')})`
  }
  function zoneBBoxPercent() {
    if (simZone.value) { const z = simZone.value; return { x0: z.x0, x1: z.x1, y0: z.y0, y1: z.y1 } }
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
    if (!map || !bbox || !ww || !wh) { zoomEl.style.transform = 'none'; zoomEl.style.setProperty('--map-zone-scale', '1'); return }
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
    zoomEl.style.setProperty('--map-zone-scale', s.toFixed(4))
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
    const sim = !!simZone.value
    ;[previewShape, accessShape, modalShape].forEach(sh => {
      if (!sh) return
      sh.style.clipPath = clip
      sh.classList.toggle('sim', sim)
      if (sim) {
        sh.style.setProperty('--gx', (100 / stageMeters.value.length) + '%')
        sh.style.setProperty('--gy', (100 / stageMeters.value.width) + '%')
      }
    })
    // 真实地图的网格：铺在地图实际显示的范围上（地图按 contain 居中放进容器，跟圆点同一套换算），
    // 只在表演区多边形里画，间距按地图填的场地长宽换算成米
    const mg = $('modalZoneGrid'), zz = $('modalStageZoneZoom'), mp = boundMap.value
    if (mg && zz && mp && mp.naturalW && zz.offsetWidth && zz.offsetHeight) {
      const W = zz.offsetWidth, H = zz.offsetHeight, k = Math.min(W / mp.naturalW, H / mp.naturalH)
      const iw = mp.naturalW * k, ih = mp.naturalH * k
      mg.style.left = ((W - iw) / 2 / W * 100) + '%'; mg.style.top = ((H - ih) / 2 / H * 100) + '%'
      mg.style.width = (iw / W * 100) + '%'; mg.style.height = (ih / H * 100) + '%'
      mg.style.clipPath = clip
      mg.style.setProperty('--gx', (100 / (mp.siteLength || stageMeters.value.length)) + '%')
      mg.style.setProperty('--gy', (100 / (mp.siteWidth || stageMeters.value.width)) + '%')
    }
    const label = venueLabel()
    // 弹窗标题栏里只放地图名（没画表演区时才补一句提示），不再单独占一行写"队形范围已按表演区域限定"
    const badge = $('venueBadge')
    const short = boundMap.value ? boundMap.value.name + (performanceZone.value ? '' : '（未画表演区，暂用默认范围）') : ''
    if (badge) { badge.textContent = short; badge.style.display = short ? '' : 'none' }
    const accessBadge = $('accessVenueBadge')
    if (accessBadge) { accessBadge.textContent = boundMap.value ? boundMap.value.name : label; accessBadge.title = label; accessBadge.style.display = label ? '' : 'none' }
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
  // 节点、途经点和路径线统一使用 robotColor，与轨道位号一致。
  const templatePositions = {
    '三角形站位轮换': [[30, 35, 180], [50, 25, 180], [70, 35, 180], [40, 65, 180], [60, 65, 180]],
    '一字横排': [[20, 45, 180], [35, 45, 180], [50, 45, 180], [65, 45, 180], [80, 45, 180]],
    '圆形环绕': [[50, 20, 180], [74, 33, 180], [66, 58, 180], [34, 58, 180], [26, 33, 180]],
  }
  let formation = { name: '三角形站位轮换', positions: remapToZone(templatePositions['三角形站位轮换'].map(p => p.slice())) }
  // 打开已保存的节目：还原开场队形（之前没存，刷新就回到默认三角形）
  if (program.value?.formation?.positions?.length) formation = JSON.parse(JSON.stringify(program.value.formation))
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
  // 走位不能出表演区：机器人点、途经点、弧线都要整个落在表演区多边形里。余量按圆点半径在屏幕上的
  // 像素换算成 0~100 坐标（容器宽高不同，x/y 的余量分开算），保证圆点边缘也不压线。
  const ZONE_PAD_PX = 12
  // 拖拽时圆点所在的 .zone-zoom 容器里，地图是按 contain 等比铺进去、居中的（宽高比不一样时两边/上下
  // 留白），圆点的 left/top 是"容器的百分比"——所以表演区多边形要先按同样的 contain 方式换算到容器
  // 百分比，才能跟圆点放在一起判断；没绑地图/没画表演区就用默认范围（跟 DEFAULT_CLIP 一致）。
  function zoneMapPolygon(container) {
    if (simZone.value) { const z = simZone.value; return [[z.x0, z.y0], [z.x1, z.y0], [z.x1, z.y1], [z.x0, z.y1]] }
    const zone = performanceZone.value, map = boundMap.value
    if (!zone || !map || !map.naturalW) return [[6, 8], [94, 8], [94, 92], [6, 92]]
    const W = container && container.offsetWidth, H = container && container.offsetHeight
    if (!W || !H) return zone.points.map(([x, y]) => [x / map.naturalW * 100, y / map.naturalH * 100])
    const k = Math.min(W / map.naturalW, H / map.naturalH)
    const ox = (W - map.naturalW * k) / 2, oy = (H - map.naturalH * k) / 2
    return zone.points.map(([x, y]) => [(ox + x * k) / W * 100, (oy + y * k) / H * 100])
  }
  function zonePad(container) {
    const r = container && container.getBoundingClientRect()
    // 圆点跟着地图一起缩放，按它当前在屏幕上的实际半径算余量；量不到就用默认 12px。
    const d = container && container.querySelector('.robot-dot:not(.ghost)')
    const pad = d ? d.getBoundingClientRect().width / 2 : ZONE_PAD_PX
    return r && r.width && r.height ? [pad / r.width * 100, pad / r.height * 100] : [3, 6]
  }
  function insideZone(p, container, pad) {
    const [mx, my] = pad || zonePad(container)
    const poly = zoneMapPolygon(container)
    return [[p[0], p[1]], [p[0] - mx, p[1]], [p[0] + mx, p[1]], [p[0], p[1] - my], [p[0], p[1] + my]].every(q => pointInPolygon(q, poly))
  }
  // 出界了就找表演区边上离它最近的点，再往区域中心挪，直到圆点整个进区为止。
  function clampToZone(p, container) {
    if (showAddCueModal.value && !cueLimitToPerformance.value) return p.map(value => Math.max(0, Math.min(100, value)))
    const pad = zonePad(container)
    if (insideZone(p, container, pad)) return [p[0], p[1]]
    const poly = zoneMapPolygon(container)
    let best = null, bestD = Infinity
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k], b = poly[(k + 1) % poly.length]
      const vx = b[0] - a[0], vy = b[1] - a[1], len2 = vx * vx + vy * vy || 1
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / len2))
      const q = [a[0] + vx * t, a[1] + vy * t], d = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (d < bestD) { bestD = d; best = q }
    }
    const c = [poly.reduce((a, q) => a + q[0], 0) / poly.length, poly.reduce((a, q) => a + q[1], 0) / poly.length]
    const L = Math.hypot(c[0] - best[0], c[1] - best[1]) || 1
    for (let step = 0; step <= L; step += 0.5) {
      const q = [best[0] + (c[0] - best[0]) * step / L, best[1] + (c[1] - best[1]) * step / L]
      if (insideZone(q, container, pad)) return q
    }
    return c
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
  // 打开已保存的节目：还原队形节点（各节点站位、谁要走位、自定义路径）；走位块本身跟着 slots 一起存着
  if (program.value?.formationCues?.length) formationCues = JSON.parse(JSON.stringify(program.value.formationCues))
  let activeCueIdx = -1
  let cueTimelineRobot = null, cueTimelineTime = 0, cueTimelineRAF = null, cueTimelinePlayAll = false
  let cueTimelineMapPreview = false
  let cuePreviewMode = false // 合并预览：把灰色+蓝色两层合成一层，每个机器人只显示它这个节点最终站在哪
  function cueEnabled() { return hasVenue.value }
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
      // 勾选走位后生成初始路径，后续直接编辑同一份途经点数据。
      paths: {},
    })
    activeCueIdx = formationCues.length - 1
    cueTimelineTime = cueResolvedStart(activeCueIdx)
    cuePreviewMode = false
    renderTransitList(); renderStageDots(); renderPathPanel()
    toast('已添加队形节点：' + label)
  }
  // 这个节点走位的"起点"：默认是上一个节点的站位；但机器人在两个节点之间如果跳了带位移的舞蹈，
  // 起点就不在上个节点的位置了——按轨道上这个节点走位出发的时刻，推演每台机器人那一刻真实站在哪。
  // 前面换了舞蹈/加了舞蹈，这里自动跟着变：走位的路程、速度重新算（时长不动，跟音乐对齐），
  // 自定义路径的途经点由 syncDownstreamPaths 顺着新起点挪并标"起点已变，请确认"。
  // 节点只能接在最后一个节点之后往后追加，所以这个节点的走位出发时刻是确定的：所有要动的机器人都把
  // 各自轨道上的内容跳完、且不早于上一个节点的起点——取最晚的那个（还没标记谁要动时，按全部机器人算）。
  // 已经加入轨道的节点就取它实际的起点。
  function cueOwnEnd(i, cue) {
    return Math.max(0, ...slots[i].blocks.filter(b => !(b.isTransit && b.cueId === cue.id)).map(b => (Number(b.start) || 0) + blockDur(b)))
  }
  function cueAppendStart(idx) {
    const cue = formationCues[idx]
    const moving = slots.map((_, i) => i).filter(i => cue.transit[i])
    const idxs = moving.length ? moving : slots.map((_, i) => i)
    return Math.max(idx > 1 ? (cueStartTime(idx - 1) || 0) : 0, ...idxs.map(i => cueOwnEnd(i, cue)))
  }
  function cueResolvedStart(idx) {
    if (idx <= 0) return 0
    const t = cueIsCommitted(formationCues[idx]) ? cueStartTime(idx) : null
    return t != null ? t : (Number.isFinite(formationCues[idx]?.timelineStart) ? formationCues[idx].timelineStart : cueAppendStart(idx))
  }
  // 这个节点走位的"起点"（＝它的开始状态）：那个出发时刻每台机器人真实站在哪——按轨道上前面的内容
  // 推演：前面的舞蹈带位移就算上位移，前面节点的走位走完了就站在目标点。前面换了舞蹈/加了舞蹈，
  // 这里自动跟着变：走位的路程、速度重新算（时长不动，跟音乐对齐），自定义路径的途经点由
  // syncDownstreamPaths 顺着新起点挪并标"起点已变，请确认"。
  function cuePrevPositions(idx) {
    const base = idx > 0 ? formationCues[idx - 1].positions : formation.positions
    if (idx <= 0) return base
    const at = positionsAtTime(cueResolvedStart(idx), true)
    return base.map((p, i) => (at[i] ? at[i].slice() : p))
  }
  // ---- 自动导航：没自定义路径的机器人，默认走最短路径——没有障碍就是起点到终点的直线；
  // 路上有障碍（本节点不动、原地继续跳舞的机器人）或者直线会走出表演区，就自动绕开：
  // 在场地网格上找最短可通行路线，再拉直成尽量少的转折点，按机器人安全半径之和留出间距。
  function cueSafeDistance() { return cueSafetyRadius.value * 2 }
  const navCache = new Map(), navObsCache = new Map()
  function resetNavCache() { navCache.clear(); navObsCache.clear() }
  function distPtSeg(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy
    let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0
    t = Math.max(0, Math.min(1, t))
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
  }
  function planAutoPath(a, b, obstacles) {
    const Lm = stageMeters.value.length, Wm = stageMeters.value.width
    const toM = p => [p[0] / 100 * Lm, p[1] / 100 * Wm]
    const toP = m => [m[0] / Lm * 100, m[1] / Wm * 100]
    const A = toM(a), B = toM(b)
    const polyP = zonePolygonPct()
    const useZone = cueLimitToPerformance.value && pointInPoly(a, polyP) && pointInPoly(b, polyP)
    const polyM = polyP.map(toM)
    // 离起点/终点很近的障碍（队形挨得紧）不能把起终点自己堵死，按离端点的距离收缩它的半径
    const obs = obstacles.map(o => {
      const m = toM(o)
      const dn = Math.min(Math.hypot(m[0] - A[0], m[1] - A[1]), Math.hypot(m[0] - B[0], m[1] - B[1]))
      return { m, r: Math.max(0.15, Math.min(cueSafeDistance(), dn * 0.85)) }
    })
    const segClear = (p, q) => {
      for (const o of obs) if (distPtSeg(o.m, p, q) < o.r) return false
      if (useZone) {
        const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.2)
        for (let k = 1; k < n; k++) {
          if (!pointInPoly([p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n], polyM)) return false
        }
      }
      return true
    }
    if (segClear(A, B)) return []
    const cell = Math.max(0.25, Math.max(Lm, Wm) / 160)
    const cols = Math.ceil(Lm / cell) + 1, rows = Math.ceil(Wm / cell) + 1
    const memo = new Int8Array(cols * rows)
    const free = (c, r) => {
      const id = r * cols + c
      if (memo[id]) return memo[id] === 1
      const m = [c * cell, r * cell]
      let ok = true
      for (const o of obs) if (Math.hypot(m[0] - o.m[0], m[1] - o.m[1]) < o.r) { ok = false; break }
      if (ok && useZone && !pointInPoly(m, polyM)) ok = false
      memo[id] = ok ? 1 : 2
      return ok
    }
    const clampC = (v, n) => Math.max(0, Math.min(n - 1, Math.round(v)))
    const sc = [clampC(A[0] / cell, cols), clampC(A[1] / cell, rows)], gc = [clampC(B[0] / cell, cols), clampC(B[1] / cell, rows)]
    memo[sc[1] * cols + sc[0]] = 1; memo[gc[1] * cols + gc[0]] = 1
    const g = new Float32Array(cols * rows).fill(Infinity), parent = new Int32Array(cols * rows).fill(-1)
    const heap = []
    const push = (f, id) => { heap.push([f, id]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p } }
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m } } return top }
    const sid = sc[1] * cols + sc[0], gid = gc[1] * cols + gc[0]
    const hh = id => Math.hypot((id % cols) - gc[0], Math.floor(id / cols) - gc[1])
    g[sid] = 0; push(hh(sid), sid)
    let found = false
    while (heap.length) {
      const [, id] = pop()
      if (id === gid) { found = true; break }
      const c = id % cols, r = Math.floor(id / cols)
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
          if (!dc && !dr) continue
          const nc = c + dc, nr = r + dr
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || !free(nc, nr)) continue
          if (dc && dr && (!free(c + dc, r) || !free(c, r + dr))) continue // 不许斜着挤过两个障碍之间的缝
          const nid = nr * cols + nc, ng = g[id] + (dc && dr ? 1.4142 : 1)
          if (ng < g[nid]) { g[nid] = ng; parent[nid] = id; push(ng + hh(nid), nid) }
        }
      }
    }
    if (!found) return [] // 被堵死了：退回直线，由用户自己决定（可以改自定义路径）
    const cells = []
    for (let id = gid; id !== -1; id = parent[id]) cells.push([(id % cols) * cell, Math.floor(id / cols) * cell])
    cells.reverse()
    const pts = [A, ...cells.slice(1, -1), B]
    const out = []
    let i0 = 0
    while (i0 < pts.length - 1) {
      let j = pts.length - 1
      while (j > i0 + 1 && !segClear(pts[i0], pts[j])) j--
      if (j < pts.length - 1) out.push(pts[j])
      i0 = j
    }
    return out.map(toP)
  }
  // 本节点里这台机器人走位时的障碍：不参与走位、原地继续跳舞的其它机器人，取走位出发那一刻的站位。
  function cueObstaclePositions(cue, i) {
    const T = cueResolvedStart(formationCues.indexOf(cue))
    const key = cue.id + '|' + T.toFixed(2) + '|' + cue.transit.map(Number).join('')
    let at = navObsCache.get(key)
    if (!at) { at = positionsAtTime(T, true); navObsCache.set(key, at) }
    return at.filter((p, j) => j !== i && !cue.transit[j]).map(p => [p[0], p[1]])
  }
  // 自动导航的途经点（百分比坐标，不含起点终点）；没有障碍、不出界就是空数组＝直线。
  function autoNavWaypoints(cue, i, from, to) {
    if (!from || !to || !cue) return []
    const obs = cueObstaclePositions(cue, i)
    const key = [cue.id, i, from[0].toFixed(1), from[1].toFixed(1), to[0].toFixed(1), to[1].toFixed(1),
      obs.map(o => o[0].toFixed(1) + ',' + o[1].toFixed(1)).join(';'), stageMeters.value.length, stageMeters.value.width,
      cueSafetyRadius.value, cueLimitToPerformance.value,
      boundMap.value ? boundMap.value.id : '', performanceZone.value ? performanceZone.value.points.length : ''].join('|')
    let w = navCache.get(key)
    if (!w) { w = planAutoPath(from, to, obs); if (navCache.size > 300) navCache.clear(); navCache.set(key, w) }
    return w
  }
  // 自动规划只用于生成初始路径；生成后与手动编辑使用同一份途经点、曲线和朝向数据。
  function initializeEditablePaths(cue, index = formationCues.indexOf(cue)) {
    if (!cue || index <= 0) return
    cue.paths = cue.paths || {}
    const missing = slots.map((_, i) => i).filter(i => cue.transit[i] && !Array.isArray(cue.paths[i]))
    if (!missing.length) return
    const previous = cuePrevPositions(index)
    cue.pathBase = cue.pathBase || {}
    missing.forEach(i => {
      const from = previous[i] || [50, 50]
      cue.paths[i] = autoNavWaypoints(cue, i, from, cueTarget(cue, i) || from).map(point => point.slice())
      cue.pathBase[i] = from.slice(0, 2)
      ensurePathMeta(cue, i)
    })
  }
  function fmtSec(t) { return (Math.round(t * 10) / 10) + 's' }
  // 弹窗顶部"开始状态"说明：取自哪个时刻，以及要动的机器人里谁要等、谁已经被舞蹈带着位移了。
  function refreshCueStartInfo() {
    cueHints.value = []
    cueStartInfo.value = ''
    const idx = activeCueIdx
    if (!cueEnabled() || idx <= 0 || !formationCues[idx]) return
    const cue = formationCues[idx]
    const T = cueResolvedStart(idx)
    cueStartInfo.value = `取自 ${fmtSec(T)} 时各机器人所在的位置（要动的机器人都跳完前面的内容后一起出发）`
    const hints = []
    slots.forEach((sl, i) => {
      if (!cue.transit[i]) return
      const end = cueOwnEnd(i, cue)
      const last = sl.blocks.filter(b => !(b.isTransit && b.cueId === cue.id)).sort((x, y) => (Number(y.start) || 0) - (Number(x.start) || 0))[0]
      if (end < T - 0.05) hints.push(`${sl.n} 在 ${fmtSec(end)} 就跳完了，要等到 ${fmtSec(T)} 一起出发`)
      if (last && !last.isTransit && danceTrajOf(last)) {
        const tr = danceTrajOf(last), e = tr[tr.length - 1]
        hints.push(`${sl.n} 跳「${last.name}」时会走动（向前 ${e[1].toFixed(1)} m、向左 ${e[2].toFixed(1)} m），起点已按这个位移计算`)
      }
    })
    cueHints.value = hints
  }
  // 节点上摆的点永远代表：机器人走位到位后，开始跳下一支舞的位置。
  function cueTarget(cue, i) { return cue.positions && cue.positions[i] }
  // 这个节点里，某台机器人走位完成后接着跳的那支带位移的舞（没有就是 null）。
  function followingDance(i, cue) {
    const tb = findTransitBlock(i, cue.id)
    if (!tb) return null
    const after = (Number(tb.start) || 0) + blockDur(tb) - 0.01
    return slots[i].blocks.filter(b => !b.isTransit && danceTrajOf(b) && (Number(b.start) || 0) >= after)
      .sort((x, y) => (Number(x.start) || 0) - (Number(y.start) || 0))[0] || null
  }
  // 从节点的点出发，下一支舞走过的全程轨迹（百分比坐标），拖点时跟着动。
  function editTrajSamples(i, cue, posOverride) {
    const db = followingDance(i, cue)
    const p = posOverride || (cue.positions && cue.positions[i])
    if (!db || !p) return null
    const tr = danceTrajOf(db), t0 = tr[0][0], t1 = tr[tr.length - 1][0], N = 24
    const pts = []
    for (let n = 0; n <= N; n++) {
      const o = trajOffsetPct(trajAt(tr, t0 + (t1 - t0) * n / N), p[2])
      pts.push([p[0] + o[0], p[1] + o[1]])
    }
    return { pts, name: db.name }
  }
  function redrawEditTraj() {
    const target = $('modalStageZoneZoom')
    if (target) target.querySelectorAll('.traj-edit-svg, .traj-edit-mark').forEach(e => e.remove())
    cueTrajWarns.value = []
    cueRouteConflicts.value = []
    renderCueSafetyFromMap(target)
    if (cueSpaceReview.value) cueSpaceReview.value = inspectCueSpace()
    if (!target || !cueEnabled() || activeCueIdx <= 0 || cuePreviewMode || !formationCues[activeCueIdx]) return
    const cue = formationCues[activeCueIdx], poly = zonePolygonPct()
    const NS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('class', 'traj-svg traj-edit-svg'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none')
    const seg = (pts, color, dash, w, op) => {
      if (pts.length < 2) return
      const pl = document.createElementNS(NS, 'polyline')
      pl.setAttribute('points', pts.map(q => q[0].toFixed(2) + ',' + q[1].toFixed(2)).join(' '))
      pl.setAttribute('fill', 'none'); pl.setAttribute('vector-effect', 'non-scaling-stroke')
      pl.setAttribute('stroke', color); pl.setAttribute('stroke-width', w); pl.setAttribute('stroke-dasharray', dash)
      pl.setAttribute('stroke-linecap', 'round'); pl.setAttribute('stroke-linejoin', 'round')
      if (op) pl.setAttribute('opacity', op)
      svg.appendChild(pl)
    }
    const marks = [], warns = []
    const prevAll = cuePrevPositions(activeCueIdx)
    slots.forEach((sl, i) => {
      if (!cue.transit[i]) return
      // 自动导航的路线（实线）：最短路径，有障碍时绕开——跟下面舞蹈轨迹（虚线）区分
      if (!cue.paths[i] && prevAll[i] && cue.positions[i]) {
        const wps = autoNavWaypoints(cue, i, prevAll[i], cue.positions[i])
        seg([prevAll[i], ...wps, cue.positions[i]], robotColor(i), '', 2, 0.65)
      }
      const smp = editTrajSamples(i, cue)
      if (!smp) return
      let run = [smp.pts[0]], runOut = !pointInPoly(smp.pts[0], poly), anyOut = false
      for (let n = 1; n < smp.pts.length; n++) {
        const o = !pointInPoly(smp.pts[n], poly)
        if (o && !anyOut) { anyOut = true; marks.push({ i, x: smp.pts[n][0], y: smp.pts[n][1] }) }
        if (o !== runOut) { seg(run, runOut ? '#ef4444' : robotColor(i), runOut ? '' : '5 4', runOut ? 3 : 2); run = [smp.pts[n - 1], smp.pts[n]]; runOut = o } else run.push(smp.pts[n])
      }
      seg(run, runOut ? '#ef4444' : robotColor(i), runOut ? '' : '5 4', runOut ? 3 : 2)
      if (anyOut) warns.push(`${sl.n} 的下一支舞「${smp.name}」会走出表演区`)
    })
    target.appendChild(svg)
    marks.forEach(m => {
      const d = document.createElement('div')
      d.className = 'traj-mark traj-edit-mark'; d.textContent = '!'
      d.style.left = m.x + '%'; d.style.top = m.y + '%'
      d.title = slots[m.i].n + ' 的下一支舞从这里走出表演区'
      target.appendChild(d)
    })
    cueTrajWarns.value = warns
    const hits = detectCueRouteCollisions(activeCueIdx)
    hits.forEach(hit => {
      const marker = document.createElement('div')
      marker.className = 'traj-mark traj-edit-mark traj-route-collision'; marker.textContent = '×'
      marker.style.left = hit.x + '%'; marker.style.top = hit.y + '%'
      marker.title = routeCollisionText(hit)
      target.appendChild(marker)
    })
    cueRouteConflicts.value = hits.map(routeCollisionText)
  }
  function routeCollisionText(hit) {
    return `${slots[hit.a].n} / ${slots[hit.b].n}：路线碰撞风险（约 ${hit.time.toFixed(2)} s）`
  }
  function detectCueRouteCollisions(index) {
    if (index <= 0 || !formationCues[index]) return []
    const previous = cuePrevPositions(index), robots = buildPreviewRobots(index)
    const moving = new Map(robots.map(robot => [robot.i, robot]))
    const routes = slots.map((_, i) => {
      const robot = moving.get(i)
      if (!robot) return { id:i, moving:false, points:[{ time:0, x:previous[i][0] / 100 * stageMeters.value.length, y:previous[i][1] / 100 * stageMeters.value.width }] }
      let travelled = 0
      return { id:i, moving:true, points:robot.pts.map((p, k) => {
        if (k) travelled += robot.segLens[k - 1]
        return { time:robot.total ? travelled / robot.total * robot.dur / 1000 : 0, x:p[0] / 100 * stageMeters.value.length, y:p[1] / 100 * stageMeters.value.width }
      }) }
    })
    return findRouteCollisions(routes).map(hit => ({ ...hit, time:cueResolvedStart(index) + hit.time, x:hit.x / stageMeters.value.length * 100, y:hit.y / stageMeters.value.width * 100 }))
  }
  function cueSafetySettings() {
    return { radiusM:cueSafetyRadius.value, showRanges:cueShowSafetyRanges.value, limitToPerformance:cueLimitToPerformance.value }
  }
  function restoreCueSafetySettings(safety) {
    if (!safety) return
    cueSafetyRadius.value = Math.max(.1, Math.min(5, Number(safety.radiusM) || DEFAULT_SAFETY_RADIUS))
    cueShowSafetyRanges.value = safety.showRanges !== false
    cueLimitToPerformance.value = safety.limitToPerformance !== false
    resetNavCache()
  }
  function cuePointMeters(point) {
    return [point[0] / 100 * stageMeters.value.length, point[1] / 100 * stageMeters.value.width]
  }
  function cueCircleInside(point, polygon = zonePolygonPct()) {
    if (!pointInPoly(point, polygon)) return false
    const p = cuePointMeters(point), poly = polygon.map(cuePointMeters)
    return poly.every((a, k) => distPtSeg(p, a, poly[(k + 1) % poly.length]) >= cueSafetyRadius.value - .001)
  }
  function inspectCueSpace() {
    const cue = activeCueIdx >= 0 ? formationCues[activeCueIdx] : null
    const previous = activeCueIdx > 0 ? cuePrevPositions(activeCueIdx) : formation.positions
    const positions = slots.map((_, i) => activeCueIdx > 0 && cue && !cue.transit[i] ? previous[i] : (cue?.positions[i] || formation.positions[i]))
    const issues = detectCueRouteCollisions(activeCueIdx).map(hit => ({ kind:'collision', robots:[hit.a,hit.b], message:routeCollisionText(hit) }))
    const polygon = zonePolygonPct()
    slots.forEach((slot, i) => {
      if (!cueCircleInside(positions[i], polygon)) {
        issues.push({ kind:'boundary', robots:[i], message:`${slot.n}：站位安全范围超出表演区` })
      } else if (cue && activeCueIdx > 0 && cue.transit[i] && samplePath(cue, i, previous, 1).some(p => !cueCircleInside([p.x,p.y], polygon))) {
        issues.push({ kind:'path', robots:[i], message:`${slot.n}：走位路径安全范围超出表演区` })
      }
      const dance = cue && activeCueIdx > 0 ? editTrajSamples(i, cue) : null
      if (dance?.pts.some(p => !cueCircleInside(p, polygon))) issues.push({ kind:'dance', robots:[i], message:`${slot.n}：下一支舞的轨迹超出表演区安全边界` })
    })
    return { issues, label:cue?.label || '开场队形', radius:cueSafetyRadius.value }
  }
  function renderCueSafetyRanges(container, positions) {
    if (!container || container.id !== 'modalStageZoneZoom') return
    let svg = container.querySelector('.cue-safety-ranges')
    if (!cueShowSafetyRanges.value) { svg?.remove(); return }
    const ns = 'http://www.w3.org/2000/svg'
    const width = container.clientWidth, height = container.clientHeight
    if (!width || !height) return
    if (!svg) {
      svg = document.createElementNS(ns, 'svg')
      svg.setAttribute('class', 'cue-safety-ranges'); svg.setAttribute('preserveAspectRatio', 'none')
      container.appendChild(svg)
    }
    // Use local pixels for both axes: percentage radii stretch in a rectangular container.
    // The map uses contain, so letterboxing must not count towards its physical scale.
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
    const map = boundMap.value
    const mapScale = map?.naturalW && map?.naturalH ? Math.min(width / map.naturalW, height / map.naturalH) : null
    const mapWidth = mapScale == null ? width : map.naturalW * mapScale
    const mapHeight = mapScale == null ? height : map.naturalH * mapScale
    const pixelsPerMeter = Math.min(mapWidth / stageMeters.value.length, mapHeight / stageMeters.value.width)
    const radius = cueSafetyRadius.value * pixelsPerMeter
    const existing = new Map([...svg.querySelectorAll('circle[data-robot]')].map(node => [Number(node.dataset.robot), node]))
    slots.forEach((slot, i) => {
      const p = positions[i]
      if (!p) return
      let circle = existing.get(i)
      if (circle && circle.tagName !== 'circle') { circle.remove(); circle = null }
      if (!circle) { circle = document.createElementNS(ns,'circle'); circle.dataset.robot=i; svg.appendChild(circle) }
      circle.setAttribute('cx',p[0] / 100 * width); circle.setAttribute('cy',p[1] / 100 * height); circle.setAttribute('r',radius)
      circle.setAttribute('vector-effect','non-scaling-stroke')
      circle.setAttribute('fill', robotColor(i))
      circle.setAttribute('fill-opacity', '.12')
      circle.style.display = slot.hidden ? 'none' : ''
      existing.delete(i)
    })
    existing.forEach(circle => circle.remove())
  }
  function renderCueSafetyFromMap(container = $('modalStageZoneZoom')) {
    if (!container || container.id !== 'modalStageZoneZoom') return
    const positions = formation.positions.map(p => p.slice())
    container.querySelectorAll('.robot-dot').forEach(dot => {
      const i = Number(dot.dataset.robot ?? (Number(dot.firstChild?.textContent) - 1))
      if (positions[i]) positions[i] = [parseFloat(dot.style.left),parseFloat(dot.style.top)]
    })
    renderCueSafetyRanges(container,positions)
  }
  function setCueSafety(patch) {
    const changesGeometry = patch.radiusM != null || patch.limitToPerformance != null
    if (patch.radiusM != null) {
      const value = Number(patch.radiusM)
      if (Number.isFinite(value)) cueSafetyRadius.value = Math.max(.1,Math.min(5,Math.round(value*100)/100))
    }
    if (patch.showRanges != null) cueShowSafetyRanges.value = !!patch.showRanges
    if (patch.limitToPerformance != null) cueLimitToPerformance.value = !!patch.limitToPerformance
    if (changesGeometry) { resetNavCache(); renderStageDots(); renderPathPanel() }
    else renderCueSafetyFromMap()
    if (cueSpaceReview.value) cueSpaceReview.value = inspectCueSpace()
  }
  el.__setCueSafety = setCueSafety
  el.__reviewCueSpace = () => { cuePoseEditor.value = null; pauseCueTimeline(); renderStageDots(); cueSpaceReview.value = inspectCueSpace() }
  el.__locateCueSpaceIssue = robots => {
    selectedRobots.clear(); robots.forEach(i => selectedRobots.add(i)); cueTimelineRobot=robots[0]
    renderStageDots(); renderPathPanel(); highlightOnMap(robots[0],null)
  }
  function cuePoseState(i) {
    const p = formation.positions[i], origin = zoneBBoxPercent() || { x0:0,y0:0 }
    return { index:i, name:slots[i].n, x:+((p[0]-origin.x0)/100*stageMeters.value.length).toFixed(2), y:+((p[1]-origin.y0)/100*stageMeters.value.width).toFixed(2), facing:+(p[2] ?? DEFAULT_FACING).toFixed(1) }
  }
  function cuePoseFields(i) {
    const p = cuePoseState(i)
    const fields = [['x','位置 X','m',.1,.01],['y','位置 Y','m',.1,.01],['facing','终点朝向','°',1,1]]
    return `<div class="cue-pose-fields">${fields.map(([field,label,unit,delta,step]) => `<div class="cue-pose-field"><span>${label} <em>${unit}</em></span><div class="tb-step"><button type="button" data-pose-step="${field}" data-i="${i}" data-delta="${-delta}" aria-label="减少${p.name}${label}">−</button><input type="number" step="${step}" data-pose="${field}" data-i="${i}" value="${p[field]}" aria-label="${p.name}${label}"><button type="button" data-pose-step="${field}" data-i="${i}" data-delta="${delta}" aria-label="增加${p.name}${label}">＋</button></div></div>`).join('')}</div>`
  }
  function setCueRobotPose(i,field,rawValue) {
    const value = Number(rawValue), p = formation.positions[i]?.slice(), container = $('modalStageZoneZoom')
    if (!p || !Number.isFinite(value)) { renderPathPanel(); return }
    if (activeCueIdx > 0 && !formationCues[activeCueIdx].transit[i]) return
    const origin = zoneBBoxPercent() || { x0:0,y0:0 }
    if (field === 'facing') p[2] = ((value%360)+360)%360
    else if (field === 'x') p[0] = origin.x0 + value/stageMeters.value.length*100
    else if (field === 'y') p[1] = origin.y0 + value/stageMeters.value.width*100
    else return
    if (field !== 'facing') { const q = clampToZone(p,container); p[0]=q[0];p[1]=q[1] }
    writeRobotPosition(i,p)
    renderStageDots(); renderPathPanel()
    if (cuePoseEditor.value) cuePoseEditor.value = cuePoseState(i)
  }
  el.__setCueRobotPose = setCueRobotPose
  function cueMapKey(event) {
    if (event.key === 'Escape' && cueMapExpanded.value) { cueMapExpanded.value=false;event.preventDefault();event.stopImmediatePropagation() }
  }
  document.addEventListener('keydown',cueMapKey,true)
  cleanupFns.push(() => {
    document.removeEventListener('keydown',cueMapKey,true)
    delete el.__setCueSafety;delete el.__reviewCueSpace;delete el.__locateCueSpaceIssue;delete el.__setCueRobotPose
  })
  // 自动摆正：对轨迹会出界的机器人，把它的点挪到离原位最近的、能让整条轨迹都落进表演区的位置。
  function autoFitCueTraj() {
    const cue = formationCues[activeCueIdx]
    if (!cue || activeCueIdx <= 0) return
    const poly = zonePolygonPct()
    let fixed = 0, failed = 0
    slots.forEach((sl, i) => {
      if (!cue.transit[i]) return
      const base = editTrajSamples(i, cue)
      if (!base || base.pts.every(q => pointInPoly(q, poly))) return
      const p = cue.positions[i]
      let best = null
      for (let dx = -40; dx <= 40; dx += 1) {
        for (let dy = -40; dy <= 40; dy += 1) {
          const d = Math.hypot(dx, dy)
          if (best && d >= best.d) continue
          if (editTrajSamples(i, cue, [p[0] + dx, p[1] + dy, p[2]]).pts.every(q => pointInPoly(q, poly))) best = { dx, dy, d }
        }
      }
      if (!best) { failed++; return }
      cue.positions[i] = [p[0] + best.dx, p[1] + best.dy, p[2]]
      fixed++
    })
    selectCue(activeCueIdx)
    toast(failed ? `已摆正 ${fixed} 台，另有 ${failed} 台的舞蹈轨迹比表演区还大，放不下` : `已把 ${fixed} 台机器人的点挪到能放下整条舞蹈轨迹的位置`)
  }
  function selectCue(idx) {
    if (idx < 0 || idx >= formationCues.length) return
    if (idx !== activeCueIdx) { selectedRobots.clear(); cueTimelineRobot = null; cuePoseEditor.value=null; cueTimelineTime = idx > 0 ? cueResolvedStart(idx) : 0 }
    activeCueIdx = idx
    cuePreviewMode = false
    const cue = formationCues[idx]
    if (showAddCueModal.value) {
      modalCueIdx.value = idx; modalCueTitle.value = cue.label
      modalCommitted.value = idx > 0 && cueIsCommitted(cue)
    }
    cueAnchorShown.value = idx > 0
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
  // 队形坐标按场地百分比保存；换算成米后，走位速度统一按“路程 ÷ 走位时长”计算。
  // 这样用户拖动走位占位块调整时长后，显示的就是实际定义速度，而不是“自定义”标签。
  function transitDistanceMeters(cueId, slotIdx) {
    const cue = formationCues.find(c => c.id === cueId)
    if (!cue) return 0
    const idx = formationCues.indexOf(cue)
    const prev = cuePrevPositions(idx)
    const tgt = cueTarget(cue, slotIdx)
    const mid = cue.paths && cue.paths[slotIdx] ? cue.paths[slotIdx] : autoNavWaypoints(cue, slotIdx, prev && prev[slotIdx], tgt)
    const points = [prev && prev[slotIdx], ...mid, tgt].filter(Boolean)
    if (points.length < 2) return 0
    const lengthM = stageMeters.value.length
    const widthM = stageMeters.value.width
    let meters = 0
    for (let k = 1; k < points.length; k++) {
      const dx = ((Number(points[k][0]) || 0) - (Number(points[k - 1][0]) || 0)) / 100 * lengthM
      const dy = ((Number(points[k][1]) || 0) - (Number(points[k - 1][1]) || 0)) / 100 * widthM
      meters += Math.hypot(dx, dy)
    }
    return meters
  }
  function transitSpeedMps(b, cueId, slotIdx) {
    const dur = Math.max(0.1, Number(blockDur(b)) || 0)
    const distance = transitDistanceMeters(cueId || b.cueId, slotIdx)
    return distance > 0 ? distance / dur : (Number(b.speedMps) > 0 ? Number(b.speedMps) : 0.6)
  }
  const TRANSIT_STD_SPEED = 0.6
  const TRANSIT_PRESETS = [['fast', '较快', 0.8], ['standard', '标准', 0.6], ['slow', '较慢', 0.4]]
  // 机器人走位支持的速度范围（演出场景按安全步速给的原型值，正式版按机型参数来）
  const TRANSIT_SPEED_MIN = 0.2, TRANSIT_SPEED_MAX = 1.0
  function transitDurationForSpeed(cueId, slotIdx, speed) {
    const distance = transitDistanceMeters(cueId, slotIdx)
    return distance > 0 ? Math.max(0.5, distance / speed) : 1.5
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
  function escapeCueText(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char])) }
  function findTransitBlock(slotIdx, cueId) {
    return slots[slotIdx].blocks.find(b => b.isTransit && b.cueId === cueId)
  }
  // 这个节点是否已经"加入轨道"过——只要随便哪台机器人的轨道上还留着这个节点的走位块就算数，
  // 用来在①里给按钮显示"加入轨道"还是"更新轨道"，也用来在②的"队形展示"跳转时判断有没有东西可跳。
  function cueIsCommitted(cue) {
    return slots.some(s => s.blocks.some(b => b.isTransit && b.cueId === cue.id))
  }
  // 显式"加入轨道"：同一个队形节点是一个统一的口令，参与走位的机器人在同一时刻一起出发——起点取
  // 参与走位的这几台里自己轨道末端最晚的那个（谁还在跳，就等谁跳完）；没参与这次走位的机器人跳得再久
  // 也不算进来，不会把这次走位往后拖。每台按自己的距离估一个自己的时长——起点统一、终点各走各的，
  // 而且每台的终点（缓冲时间）后面还能在轨道上单独拖右边缘微调，见 track-block[data-role=transit]
  // 的 reshandle-right。已经手动拖过的那台（existing.manualDur）重新点"加入/更新轨道"时不会
  // 被自动估算的时长覆盖掉；更新已有队形时保留起点，并验证新路径的速度与占用是否合理。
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
    // 更新保留原时间位置；只有尚未提交的新队形才追加到末尾。
    const oldStart = cueStartTime(cueIdx)
    const start = oldStart == null ? cueResolvedStart(cueIdx) : oldStart
    const planned = []
    for (const i of idxs) {
      const existing = findTransitBlock(i, cue.id)
      // 默认就是"标准"速度：时长＝这段路程 ÷ 0.6 m/s（路程按场地实际尺寸换算），之后可以在轨道块上改速度或时长
      const sp0 = (cue.walkSpeed && cue.walkSpeed[i]) || TRANSIT_STD_SPEED
      const pre0 = TRANSIT_PRESETS.find(([, , v]) => Math.abs(v - sp0) < 0.005)
      const myDur = cue.walkDuration?.[i] || Math.round(transitDurationForSpeed(cue.id, i, sp0) * 10) / 10
      const next = { ...existing, name: transitBlockName(cue), isTransit: true, cueId: cue.id, start }
      if (!existing?.manualDur) Object.assign(next, { dur: myDur, speedMode: pre0 ? pre0[0] : 'custom', speedMps: sp0, manualDur: !!cue.walkDuration?.[i] })
      const speed = transitSpeedMps(next, cue.id, i)
      if (existing?.manualDur && transitDistanceMeters(cue.id, i) > 0 &&
          (speed < TRANSIT_SPEED_MIN - 0.001 || speed > TRANSIT_SPEED_MAX + 0.001)) {
        toast('「' + slots[i].n + '」原走位时长不适合新路径，请调整走位时长或目标位置后再确认')
        return false
      }
      const clash = slots[i].blocks.find(b => !(b.isTransit && b.cueId === cue.id) &&
        (Number(b.start) || 0) < start + blockDur(next) - 0.001 &&
        (Number(b.start) || 0) + blockDur(b) > start + 0.001)
      if (clash) {
        toast('「' + slots[i].n + '」走位与「' + clash.name + '」时间冲突，请调整位置、速度或预留时间；队形未移动')
        return false
      }
      planned.push({ i, next })
    }
    // 全部验证成功后一起提交，不留下只更新一半的机器人轨道。
    slots.forEach(s => { s.blocks = s.blocks.filter(b => !(b.isTransit && b.cueId === cue.id)) })
    planned.forEach(({ i, next }) => {
      slots[i].blocks.push(next)
      slots[i].blocks.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0))
    })
    renderTrackRows()
    const maxDur = Math.max(...idxs.map(i => blockDur(findTransitBlock(i, cue.id))))
    toast((oldStart == null ? '已加入「' : '已原位更新「') + cue.label + '」的走位（' + idxs.length + ' 台机器人，最长 ' + maxDur.toFixed(1) + 's）')
    return true
  }
  // 队形编排入口：轨道页"队形变换"标记条上的"＋"（新建节点）、点已有图钉（编辑节点）；无地图模式下
  // 点唯一的"开场队形"图钉（编辑静态队形）。有地图：新建就顺手 addFormationCue() 建一个草稿节点，点
  // 已有的就 selectCue() 选中它；然后把弹窗打开、等 Vue 真的把弹窗里那份地图 DOM 挂出来之后（nextTick）
  // 再去建弹窗自己的相机实例、画机器人点——弹窗每次开都是重新 mount 的（v-if），相机实例（modalCam）
  // 也就每次重新建一个，不需要手动清理上一份。
  let modalCam = null
  let modalViewportObserver = null
  cleanupFns.push(() => modalViewportObserver?.disconnect())
  let modalCueWasCommitted = false
  let modalCueSnapshot = null
  function openAddCueModal(cueIdx) {
    resetCueHistory()
    modalCueSnapshot = JSON.parse(JSON.stringify({ formationCues, slots, formation, activeCueIdx, safety: cueSafetySettings() }))
    cueSpaceReview.value = null; cueMapExpanded.value = false; cuePoseEditor.value = null
    pauseCueTimeline(); cueTimelineRobot = null; cueTimelineMapPreview = false
    selectedRobots.clear() // 每次打开弹窗都从"没选中"开始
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
        modalCam = createMapCamera(vp, world, { insets: () => ({ top: (vp.parentElement.querySelector('.cue-map-tools')?.offsetHeight || 0) + 16 }) })
        modalCam.bindButtons($('modalZoomInBtn'), $('modalZoomOutBtn'))
        modalViewportObserver?.disconnect()
        if (window.ResizeObserver) {
          let width = vp.clientWidth, height = vp.clientHeight
          modalViewportObserver = new ResizeObserver(() => {
            if (vp.clientWidth === width && vp.clientHeight === height) return
            width = vp.clientWidth; height = vp.clientHeight
            if (width && height) modalCam?.focusStage()
          })
          modalViewportObserver.observe(vp)
        }
      }
      renderMyTemplateOptions()
      const tplSel = $('templateSel')
      if (tplSel && Array.from(tplSel.options).some(o => o.value === formation.name)) tplSel.value = formation.name
      renderVenueShape()
      renderStageDots()
      renderTransitList()
      renderPathPanel()
      cueTimelineTime = activeCueIdx > 0 ? cueResolvedStart(activeCueIdx) : 0
      syncCueTimeline()
      if (modalCam) modalCam.focusStage()
    })
  }
  function closeCueModal() {
    cueMapExpanded.value = false; cueSpaceReview.value = null; cuePoseEditor.value = null
    pauseCueTimeline(); cueTimelineMapPreview = false
    resetCueHistory()
    modalViewportObserver?.disconnect()
    modalViewportObserver = null
    showAddCueModal.value = false
    modalCueSnapshot = null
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
    if (modalCueSnapshot) {
      const saved = modalCueSnapshot
      formationCues = saved.formationCues
      slots.splice(0, slots.length, ...saved.slots)
      formation = saved.formation
      restoreCueSafetySettings(saved.safety)
      activeCueIdx = Math.min(saved.activeCueIdx, formationCues.length - 1)
      if (activeCueIdx >= 0) selectCue(activeCueIdx)
      renderSlots(); renderTrackRows()
    }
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
    slots.forEach(slot=>slot.blocks.forEach(block=>{if(block.isTransit&&block.cueId===cue.id)block.name=transitBlockName(cue)}))
    if (cueSpaceReview.value) cueSpaceReview.value={...cueSpaceReview.value,label:v}
    renderCueMarkerRow()
    if (!document.activeElement?.matches('.cf-name[contenteditable]')) renderCueFlow()
  }
  function commitActiveCueLabel() {
    const cue = formationCues[activeCueIdx]
    if (!cue) return
    const v = (modalCueTitle.value || '').trim()
    cue.label = v || (activeCueIdx === 0 ? '开场队形' : `队形${activeCueIdx + 1}`)
    modalCueTitle.value = cue.label
    slots.forEach(slot=>slot.blocks.forEach(block=>{if(block.isTransit&&block.cueId===cue.id)block.name=transitBlockName(cue)}))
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
    // 模拟场地 / 无需场地没有地图：站位本来就是占满整块场地的百分比，缩略图直接画一整块矩形
    const noMap = !zone || !map || !map.naturalW
    const toPct = (px, py) => noMap ? [px, py] : [px / map.naturalW * 100, py / map.naturalH * 100]
    const normed = (noMap ? [[0, 0], [100, 0], [100, 100], [0, 100]] : zone.points).map(p => toPct(p[0], p[1]))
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
      const linePts = samplePath(cue, i, prevPositions, 1).map(q => norm(q.x, q.y).join(',')).join(' ')
      return `<polyline points="${linePts}" fill="none" stroke="${robotColor(i)}" stroke-width="1.1"/>`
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
      if (existing && !showAddCueModal.value) slot.blocks.splice(slot.blocks.indexOf(existing), 1)
      // 这台机器人不走位了，之前给它规划的自定义路径也一起清掉，不留个没人管的孤儿路径。
      clearPathMeta(cue, robotIdx)
    }
    selectCue(activeCueIdx)
    renderTrackRows()
    renderPathPanel()
  }
  function toggleCuePreview() {
    if (activeCueIdx <= 0) return
    cuePreviewMode = !cuePreviewMode
    renderStageDots(); renderTransitList(); renderPathPanel()
  }
  el.__toggleCuePreview = toggleCuePreview
  // "预览合并效果"已经并进地图下方工具栏的预览分段按钮里（见 toolbarHtml），这一行不再单独占位。
  function renderTransitList() {
    const wrap = $('modalTransitList')
    if (!wrap) return
    wrap.innerHTML = ''
    wrap.style.display = 'none'
  }
  function resetRobotPath(i) {
    const cue = formationCues[activeCueIdx]
    if (!cue || !cue.transit[i]) return
    clearPathMeta(cue, i)
    initializeEditablePaths(cue, activeCueIdx)
    renderStageDots(); renderPathPanel(); redrawEditTraj()
    toast(slots[i].n + ' 路径已重置')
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
    const aspect = containerAspect($('modalStageZoneZoom') || previewStageEl())
    return movingIdx.map(i => {
      const a = prev[i] || [50, 50]
      const b = cueTarget(cue, i) || [50, 50]
      const wps = cue.paths[i] || []
      // 自定义路径按分段（直线/弧线）采样，带每点朝向；自动导航＝跟随路径：沿规划出的路线（含绕障拐点）
      // 逐段走，每段身体朝这段的前进方向，不提供起点/终点朝向。
      let sm
      if (cue.paths[i]) sm = samplePath(cue, i, prev, aspect)
      else {
        const route = [a, ...autoNavWaypoints(cue, i, a, b), b]
        sm = route.map((p, k) => ({ x: p[0], y: p[1], h: dirDeg(route[Math.max(0, k - 1)], route[Math.max(1, k)], aspect) }))
      }
      const pts = sm.map(q => [q.x, q.y]), heads = sm.map(q => q.h)
      const segLens = []
      let total = 0
      for (let k = 1; k < pts.length; k++) {
        const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])
        segLens.push(d); total += d
      }
      return { i, pts, heads, startFacing: a[2] ?? DEFAULT_FACING, endFacing: b[2] == null ? DEFAULT_FACING : b[2], segLens, total, dur: Math.max(0.1, walkState(cue.id, i).dur) * 1000 }
    })
  }
  // 把一批机器人的走位数据播成动画，返回一个"播完了"的 Promise——连续预览要等一个节点播完
  // 才能接着播下一个，串成一条队列。
  function animateRobots(robots, targets) {
    return new Promise(resolve => {
      if (!robots.length) { resolve(); return }
      const t0 = performance.now()
      const maxDur = Math.max(...robots.map(r => r.dur))
      // 没走的路线不显示：每台身后只拖一条同色系的渐变尾迹，新走的深、越往后越淡
      targets.forEach(t => t.classList.add('playing-trails'))
      const trails = []
      targets.forEach(target => {
        const NS = 'http://www.w3.org/2000/svg'
        const svg = document.createElementNS(NS, 'svg')
        svg.setAttribute('class', 'play-trail-svg'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none')
        robots.forEach(r => {
          // 尾迹切成 TRAIL_N 小段：越靠近机器人（新走的）越深，越往后越淡，渐变过去而不是一刀切
          const segs = []
          for (let k = 0; k < TRAIL_N; k++) {
            const pl = document.createElementNS(NS, 'polyline')
            pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', deepColor(robotColor(r.i))); pl.setAttribute('stroke-width', '3.5')
            pl.setAttribute('stroke-linecap', 'butt'); pl.setAttribute('stroke-linejoin', 'round'); pl.setAttribute('vector-effect', 'non-scaling-stroke')
            pl.setAttribute('opacity', (0.06 + 0.94 * Math.pow((k + 1) / TRAIL_N, 1.6)).toFixed(2))
            svg.appendChild(pl); segs.push(pl)
          }
          trails.push({ segs, r })
        })
        target.appendChild(svg)
      })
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
          // 走到最后一小段时转到终点朝向（到点转身）。
          let head = r.heads ? r.heads[Math.min(seg + 1, r.heads.length - 1)] : null
          if (head != null && t > 0.9) head = lerpDeg(head, r.endFacing, (t - 0.9) / 0.1)
          const tp = sliceTrail([...r.pts.slice(0, seg + 1), [x, y]], TRAIL_N)
          trails.filter(o => o.r === r).forEach(o => o.segs.forEach((pl, k) => pl.setAttribute('points', tp[k] || '')))
          targets.forEach(target => {
            const dot = [...target.querySelectorAll('.robot-dot:not(.ghost)')].find(d => +d.textContent.trim() === r.i + 1)
            if (dot) {
              dot.style.left = x + '%'; dot.style.top = y + '%'
              const w = dot.querySelector('.dot-arrow-wrap')
              if (w && head != null) w.style.transform = 'rotate(' + head + 'deg)'
            }
          })
        })
        if (elapsed < maxDur) { pathPreviewRAF = requestAnimationFrame(frame) }
        else { pathPreviewRAF = null; resolve() }
      }
      pathPreviewRAF = requestAnimationFrame(frame)
    })
  }
  const TRAIL_N = 14
  // 把一条折线按长度均分成 n 段（每段是一串 "x,y x,y"），尾迹渐变用
  function sliceTrail(pts, n) {
    const cum = [0]
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]))
    const total = cum[cum.length - 1], out = []
    if (total < 1e-6) return out
    const at = d => {
      let k = 1; while (k < pts.length - 1 && cum[k] < d) k++
      const f = (d - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1)
      return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f]
    }
    for (let i = 0; i < n; i++) {
      const d0 = total * i / n, d1 = total * (i + 1) / n
      const seg = [at(d0)]
      for (let k = 1; k < pts.length - 1; k++) if (cum[k] > d0 && cum[k] < d1) seg.push(pts[k])
      seg.push(at(d1))
      out.push(seg.map(q => q[0].toFixed(2) + ',' + q[1].toFixed(2)).join(' '))
    }
    return out
  }
  // 播完：尾迹和浅色底线一起慢慢淡出，再恢复成平时的编辑状态，不要一下子消失
  function fadeOutTrails(targets) {
    targets.forEach(t => t.querySelectorAll('.play-trail-svg').forEach(e => { e.style.transition = 'opacity .7s ease'; e.style.opacity = '0' }))
    return new Promise(res => setTimeout(res, 720))
  }
  // 颜色加深：往黑色混 30%，用于已走过那段的尾迹
  function deepColor(hex) {
    const c = String(hex).replace('#', ''); if (c.length !== 6) return hex
    const f = k => Math.round(parseInt(c.slice(k, k + 2), 16) * 0.7).toString(16).padStart(2, '0')
    return '#' + f(0) + f(2) + f(4)
  }
  function lerpDeg(a, b, f) {
    let d = ((b - a) % 360 + 540) % 360 - 180
    return (a + d * Math.max(0, Math.min(1, f)) + 360) % 360
  }
  function playPathPreview() {
    if (activeCueIdx <= 0) return
    const robots = buildPreviewRobots(activeCueIdx)
    if (!robots.length) return
    if (pathPreviewRAF) cancelAnimationFrame(pathPreviewRAF)
    const targets = [$('modalStageZoneZoom'), previewStageEl()].filter(Boolean)
    // 播放的时候把途经点手柄、弯曲手柄、线上箭头先藏起来；路线本身（自定义路径的线）留着，
    // 跟自动导航的线一样一直看得见——播完 renderStageDots() 会把编辑态原样画回来。
    targets.forEach(target => target.querySelectorAll('.cue-path-svg, .traj-edit-svg, .traj-edit-mark, .path-waypoint, .path-curve-handle, .path-arrow, .path-wp-heading').forEach(elm => elm.remove()))
    setCueFlowState(activeCueIdx, [])
    animateRobots(robots, targets).then(() => fadeOutTrails(targets)).then(() => { targets.forEach(t => { t.classList.remove('playing-trails'); t.querySelectorAll('.play-trail-svg').forEach(e => e.remove()) }); setCueFlowState(null, []); renderStageDots() })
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
      target.querySelectorAll('.cue-path-svg, .traj-edit-svg, .traj-edit-mark, .path-waypoint, .path-curve-handle, .path-arrow, .path-wp-heading').forEach(elm => elm.remove())
      buildDots(target, formationCues[0].positions, { draggable: false })
    })
    const done = [0] // 从开场队形出发
    for (const idx of previewIdx) {
      setCueFlowState(idx, done)
      const robots = buildPreviewRobots(idx)
      if (robots.length) await animateRobots(robots, targets)
      done.push(idx)
    }
    setCueFlowState(null, done)
    setTimeout(() => { if (cueFlowPlaying == null) setCueFlowState(null, []) }, 1200) // 播完停一下再恢复
    await fadeOutTrails(targets)
    targets.forEach(t => { t.classList.remove('playing-trails'); t.querySelectorAll('.play-trail-svg').forEach(e => e.remove()) })
    renderStageDots()
  }
  // 自定义路径面板：挂在地图正下方，只有真实节点（cueIdx>=1，非合并预览态）且至少一台机器人
  // "需要移动"时才有内容——每台参与走位的机器人一行，"自动导航"⇄"自定义路径"来回切，切到
  // 自定义路径就在地图上直接改线。"▶ 预览走位"是这个节点唯一一个、所有参与走位的机器人
  // 一起动——不管是不是自定义路径都算进去，单独预览一台没意义，实际发生的就是大家同时走这
  // 一趟。①的大地图和②轨道页弹窗各有一份自己的地图，面板也各有一份（两个不同 id），两边
  // 内容完全一样，各画各的。
  function renderPathPanel() {
    renderPathPanelInto($('modalPathPanel'))
    renderCueFlow()
    syncCueTimeline()
  }
  // 弹窗最上面的"队形节点流程"：开场队形 → 队形2 → 队形3 …，当前编辑的节点高亮。预览时跟着动画走：
  // 正在播的那个节点亮起（带脉冲），已经播过的变灰打勾——一眼就知道现在是哪一段队形在变换。
  let cueFlowPlaying = null, cueFlowDone = new Set()
  function renderCueFlow() {
    const wrap = $('modalCueFlow')
    if (!wrap) return
    if (!cueEnabled() || !formationCues.length) { wrap.innerHTML = ''; return }
    wrap.innerHTML = formationCues.map((c, k) => {
      const cls = ['cf-step']
      if (k === activeCueIdx) cls.push('cur')
      if (k === cueFlowPlaying) cls.push('playing')
      if (cueFlowDone.has(k)) cls.push('done')
      const stale = cueHasStale(c)
      if (stale) cls.push('warn')
      const moving = k > 0 && c.transit.some(Boolean)
      return (k ? '<span class="cf-link' + (cueFlowDone.has(k) || k === cueFlowPlaying ? ' lit' : '') + '"></span>' : '') +
        `<span class="${cls.join(' ')}" data-cue-index="${k}" title="${stale ? '前面队形改了站位，这个节点的自定义路径已跟着调整，建议检查' : (k === 0 ? '开场站位' : (moving ? c.transit.filter(Boolean).length + ' 台机器人移动' : '还没有机器人移动'))}">
          <i class="cf-num">${cueFlowDone.has(k) ? '✓' : k + 1}</i><span class="cf-name">${escapeCueText(c.label || ('队形' + (k + 1)))}</span>${stale ? '<i class="cf-warn">⚠</i>' : ''}
        </span>`
    }).join('') + '<button type="button" class="cf-add" aria-label="添加队形" title="添加队形">＋ 添加队形</button>'
    wrap.querySelector('.cf-add').onclick = appendCueInModal
    const name = wrap.querySelector('.cf-step.cur .cf-name')
    if (name) {
      name.setAttribute('contenteditable','plaintext-only');name.setAttribute('role','textbox');name.setAttribute('aria-label','队形名称');name.setAttribute('title','点击修改队形名称');name.setAttribute('spellcheck','false')
      name.addEventListener('focus',()=>{commitCueHistory();cuePending=cueSnapshot()})
      name.addEventListener('input',()=>{
        if (!cuePending || cuePending.index !== activeCueIdx) { commitCueHistory();cuePending=cueSnapshot() }
        renameActiveCueLabel(name.textContent);scheduleCueHistory()
      })
      name.addEventListener('blur',()=>{commitActiveCueLabel();name.textContent=modalCueTitle.value;commitCueHistory();syncCueTimeline()})
      name.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();name.blur()}})
    }
    wrap.querySelectorAll('.cf-step').forEach(step => step.addEventListener('click', () => {
      const idx = Number(step.getAttribute('data-cue-index'))
      if (!Number.isNaN(idx) && idx !== activeCueIdx) {
        selectCue(idx)
        renderCueFlow()
      }
    }))
    const act = wrap.querySelector('.cf-step.playing') || wrap.querySelector('.cf-step.cur')
    if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function setCueFlowState(playing, done) {
    cueFlowPlaying = playing
    cueFlowDone = new Set(done || [])
    renderCueFlow()
  }
  function appendCueInModal() {
    if (!cueEnabled()) return
    if (!cuePending) cuePending = cueSnapshot()
    pauseCueTimeline()
    if (activeCueIdx > 0 && !addCueToTrack(activeCueIdx)) { scheduleCueHistory(); return }
    const last = formationCues.length - 1
    if (last >= 0 && last !== activeCueIdx) selectCue(last)
    if (last > 0 && !cueIsCommitted(formationCues[last]) && !addCueToTrack(last)) { scheduleCueHistory(); return }
    addFormationCue()
    selectCue(activeCueIdx)
    scheduleCueHistory()
  }
  // 选中＝统一操作：在地图上点一下机器人（不拖）就选中，可以连点多台；拖其中任意一台的小三角
  // 改朝向，选中的几台一起转到同一个角度。没有方向按钮，朝向只靠拖拽。
  const selectedRobots = new Set()
  function selectableRobotIdx() {
    const cue = activeCueIdx > 0 ? formationCues[activeCueIdx] : null
    return slots.map((_, i) => i).filter(i => !cue || cue.transit[i])
  }
  // 选中集合里只留"这个节点能动的"机器人——取消了"需要移动"、或者换了节点，之前选的就不算了，
  // 不然会出现地图上只有 1 台能选、却显示"已选 4 台"。
  function pruneSelection() {
    const ok = new Set(selectableRobotIdx())
    ;[...selectedRobots].forEach(i => { if (!ok.has(i)) selectedRobots.delete(i) })
  }
  // 地图下方一条工具栏：左边预览（合并效果 / 本节点 / 全部），右边选中状态（点地图上的机器人
  // 选中，可多选；选中的一起移动/转向）。本节点＝当前节点有机器人要动时才有；全部＝从开场队形连着播。
  function toolbarHtml(hasThis) {
    pruneSelection()
    const n = selectedRobots.size, total = selectableRobotIdx().length
    const anyAll = formationCues.some((c, k) => k > 0 && c.transit.some(Boolean))
    const sel = cuePreviewMode ? '<div class="pb-sel"><span class="pb-sel-tip">预览中</span></div>' : `<div class="pb-sel">
      ${n ? `<span class="pb-sel-chip">已选 ${n} 台</span>` : ''}
      ${total ? `<button type="button" class="facing-btn pb-link" data-sel="${n === total ? 'none' : 'all'}">${n === total ? '取消全选' : '全选'}</button>` : ''}
      ${n && n < total ? '<button type="button" class="facing-btn pb-link" data-sel="none">清空</button>' : ''}
    </div>`
    const play = (hasThis || anyAll) ? `<div class="pb-play">
      <span class="pb-play-label">预览</span>
      <div class="pb-seg">
        ${hasThis ? '<button type="button" class="path-play-btn" title="只播当前这个队形节点的走位">▶ 本节点</button>' : ''}
        ${anyAll ? '<button type="button" class="path-play-btn path-play-all" title="从开场队形开始，把所有队形节点的走位连着播一遍">▶ 全部</button>' : ''}
      </div>
    </div>` : ''
    return `<div class="pb-toolbar">${play}${sel}</div>`
  }
  function bindPathPlayRow(wrap) {
    wrap.querySelectorAll('.facing-btn[data-sel]').forEach(b => b.addEventListener('click', () => {
      if (b.getAttribute('data-sel') === 'all') selectableRobotIdx().forEach(i => selectedRobots.add(i)); else selectedRobots.clear()
      renderStageDots(); renderPathPanel()
    }))
    const one = wrap.querySelector('.path-play-btn:not(.path-play-all)')
    if (one) one.addEventListener('click', playPathPreview)
    const all = wrap.querySelector('.path-play-all')
    if (all) all.addEventListener('click', playAllCuesPreview)
  }
  // 记住当前聚焦的是哪台/哪段：面板或地图重画后元素换了，要重新挂上高亮，不然整张图都是淡的
  let plFocus = [null, null]
  function highlightOnMap(i, k) {
    plFocus = [i, k]
    const c = $('modalStageZoneZoom')
    if (!c) return
    c.classList.toggle('pl-focus', i != null)
    c.querySelectorAll('.pl-hl, .pl-seg').forEach(e => e.classList.remove('pl-hl', 'pl-seg'))
    if (i == null) return
    c.querySelectorAll(`.robot-dot[data-robot="${i}"], .path-seg-line[data-robot="${i}"], .path-waypoint[data-robot="${i}"], .path-wp-heading[data-robot="${i}"], .path-arrow[data-robot="${i}"]`).forEach(e => e.classList.add('pl-hl'))
    if (k != null) {
      c.querySelectorAll(`.path-seg-line[data-robot="${i}"][data-seg="${k}"]`).forEach(e => e.classList.add('pl-seg'))
    }
  }
  function highlightCard(i) {
    const w = $('modalPathPanel')
    if (!w) return
    w.querySelectorAll('.path-card').forEach(c => c.classList.toggle('hl', i != null && +c.getAttribute('data-i') === i))
  }
  function transitBlockFor(cueId, slotIdx) {
    const slot = slots[slotIdx]
    return slot && slot.blocks.find(b => b.isTransit && b.cueId === cueId)
  }
  function cueTimelineGroup(index) {
    const cue = formationCues[index]
    if (!cue || index <= 0) return null
    const moving = slots.map((_, i) => i).filter(i => cue.transit[i])
    if (!moving.length) return null
    return { id: cue.id, label: cue.label, start: cueResolvedStart(index), dur: Math.max(...moving.map(i => walkState(cue.id, i).dur)), linked: !!cue.splitFrom }
  }
  function syncCueTimeline() {
    if (!showAddCueModal.value) return
    const current = formationCues[activeCueIdx]
    const pending = activeCueIdx > 0 && current && !current.transit.some(Boolean)
    const pendingStart = pending ? cueResolvedStart(activeCueIdx) : null
    const groups = formationCues.map((_, index) => cueTimelineGroup(index)).filter(Boolean)
    const rows = slots.map((slot, i) => ({ name: slot.n, color: robotColor(i), blocks: [
      ...slot.blocks.filter(b => !b.isTransit).map(b => ({ readonly: true, label: b.name, start: Number(b.start) || 0, dur: blockDur(b) })),
      ...groups.filter(g => formationCues.find(c => c.id === g.id)?.transit[i]).map(g => {
        const state = walkState(g.id, i)
        return { cueId: g.id, label: g.label, start: g.start, dur: state.dur, speed: state.sp, linked: g.linked }
      }),
    ] }))
    cueTimelineState.value = { groups, rows, activeId: current?.id, robot: cueTimelineRobot, time: cueTimelineTime, playing: cueTimelineRAF != null, playAll: cueTimelinePlayAll, pending: !!pending, pendingStart, pendingLabel: current?.label || '', end: Math.max(0, pendingStart || 0, ...groups.map(g => g.start + g.dur), ...slots.flatMap(s => s.blocks.map(b => (Number(b.start) || 0) + blockDur(b)))) }
  }
  function pauseCueTimeline() {
    cancelAnimationFrame(cueTimelineRAF); cueTimelineRAF = null
    cueTimelineState.value = { ...cueTimelineState.value, playing: false }
  }
  function updateCueTimelineGroup(cue, start, duration) {
    const index = formationCues.indexOf(cue), group = cueTimelineGroup(index)
    if (!group || !Number.isFinite(start) || !Number.isFinite(duration) || start < 0 || duration < .5) { renderPathPanel(); return false }
    const factor = duration / group.dur
    const moving = slots.map((_, i) => i).filter(i => cue.transit[i])
    const planned = moving.map(i => ({ i, dur: walkState(cue.id, i).dur * factor, dist: transitDistanceMeters(cue.id, i) }))
    // Validate the whole group before changing anything. Other content never moves.
    for (const p of planned) {
      const speed = p.dist / p.dur
      if (p.dur < .5 || (p.dist > .001 && (speed < TRANSIT_SPEED_MIN - .001 || speed > TRANSIT_SPEED_MAX + .001))) {
        toast('该时长超出「' + slots[p.i].n + '」的速度范围，请调整时长'); renderPathPanel(); return false
      }
      const clash = slots[p.i].blocks.find(b => !(b.isTransit && b.cueId === cue.id) && (Number(b.start) || 0) < start + p.dur - .001 && (Number(b.start) || 0) + blockDur(b) > start + .001)
      if (clash) { toast('与「' + slots[p.i].n + '」的「' + clash.name + '」时间冲突，请选择空余时间'); renderPathPanel(); return false }
    }
    const previous = cueTimelineGroup(index - 1), next = cueTimelineGroup(index + 1)
    if ((previous && start < previous.start - .001) || (next && start > next.start + .001)) {
      toast('请保持队形节点的先后顺序'); renderPathPanel(); return false
    }
    pauseCueTimeline(); cueTimelineMapPreview = false
    cue.timelineStart = start
    cue.timelineRate = (cue.timelineRate || 1) / factor
    cue.walkDuration ||= {}; cue.walkSpeed ||= {}
    planned.forEach(({ i, dur, dist }) => {
      cue.walkDuration[i] = dur; cue.walkSpeed[i] = dist > 0 ? dist / dur : TRANSIT_STD_SPEED
      const b = transitBlockFor(cue.id, i)
      if (b) Object.assign(b, { start, dur, manualDur: true, speedMps: cue.walkSpeed[i], speedMode: 'custom' })
    })
    cueTimelineTime = start
    renderTrackRows(); renderStageDots(); renderPathPanel()
    return true
  }
  function timelineRobotAt(robot, elapsed) {
    const fraction = Math.max(0, Math.min(1, elapsed / (robot.dur / 1000)))
    if (fraction >= 1) return [...robot.pts.at(-1), robot.endFacing]
    let distance = fraction * robot.total, segment = 0
    while (segment < robot.segLens.length - 1 && distance > robot.segLens[segment]) { distance -= robot.segLens[segment]; segment++ }
    const f = robot.segLens[segment] ? distance / robot.segLens[segment] : 0
    const a = robot.pts[segment], b = robot.pts[segment + 1] || a
    let heading = lerpDeg(robot.heads[segment] ?? DEFAULT_FACING, robot.heads[segment + 1] ?? DEFAULT_FACING, f)
    if (fraction < .1) heading = lerpDeg(robot.startFacing, heading, fraction / .1)
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, fraction > .9 ? lerpDeg(heading, robot.endFacing, (fraction - .9) / .1) : heading]
  }
  function cueTimelineFrames() {
    return formationCues.map((cue, index) => index > 0 && cue.transit.some(Boolean) ? { cue, start: cueResolvedStart(index), robots: buildPreviewRobots(index) } : null).filter(Boolean)
  }
  function drawCueTimelinePaths(target, time, frames) {
    let visible = frames.filter(frame => time >= frame.start && time <= frame.start + Math.max(...frame.robots.map(robot => robot.dur / 1000)))
    if (!visible.length) {
      const nearby = frames.filter(frame => frame.start <= time).at(-1) || frames[0]
      visible = nearby ? [nearby] : []
    }
    const key = visible.map(frame => frame.cue.id).join('|')
    let svg = target.querySelector('.cue-timeline-paths')
    if (!visible.length) { svg?.remove(); return }
    if (!svg || svg.dataset.frameKey !== key) {
      svg?.remove()
      const ns = 'http://www.w3.org/2000/svg'
      svg = document.createElementNS(ns, 'svg')
      svg.setAttribute('class', 'cue-timeline-paths')
      svg.setAttribute('viewBox', '0 0 100 100')
      svg.setAttribute('preserveAspectRatio', 'none')
      svg.dataset.frameKey = key
      visible.forEach((frame, fi) => frame.robots.forEach(robot => {
        for (const [className, width, opacity] of [['cue-preview-route', 2, .5], ['cue-preview-trail', 3, .95]]) {
          const line = document.createElementNS(ns, 'polyline')
          line.setAttribute('class', className)
          line.setAttribute('fill', 'none'); line.setAttribute('stroke', robotColor(robot.i))
          line.setAttribute('stroke-width', width); line.setAttribute('opacity', opacity)
          line.setAttribute('stroke-linecap', 'round'); line.setAttribute('stroke-linejoin', 'round')
          line.setAttribute('vector-effect', 'non-scaling-stroke')
          line.dataset.frame = fi; line.dataset.robot = robot.i
          if (className === 'cue-preview-route') line.setAttribute('points', robot.pts.map(p => p.join(',')).join(' '))
          svg.appendChild(line)
        }
      }))
      target.appendChild(svg)
    }
    svg.querySelectorAll('.cue-preview-trail').forEach(line => {
      const frame = visible[Number(line.dataset.frame)]
      const robot = frame.robots.find(robot => robot.i === Number(line.dataset.robot))
      const elapsed = time - frame.start, fraction = Math.max(0, Math.min(1, elapsed / (robot.dur / 1000)))
      if (!fraction) { line.setAttribute('points', ''); return }
      let distance = fraction * robot.total, segment = 0
      while (segment < robot.segLens.length - 1 && distance > robot.segLens[segment]) { distance -= robot.segLens[segment]; segment++ }
      const position = timelineRobotAt(robot, elapsed)
      line.setAttribute('points', [...robot.pts.slice(0, segment + 1), position.slice(0, 2)].map(p => p.join(',')).join(' '))
    })
  }
  function drawCueTimelineAt(time, frames = cueTimelineFrames()) {
    const target = $('modalStageZoneZoom')
    if (!target) return
    if (!cueTimelineMapPreview) {
      target.querySelectorAll('.cue-path-svg,.traj-edit-svg,.traj-edit-mark,.path-waypoint,.path-curve-handle,.path-arrow,.path-wp-heading').forEach(n => n.remove())
      buildDots(target, formationCues[0]?.positions || formation.positions, { draggable: false })
      cueTimelineMapPreview = true
    }
    const positions = positionsAtTime(time, true)
    // Include unconfirmed formations, without inserting any block into the real tracks.
    frames.forEach(frame => {
      if (time < frame.start) return
      frame.robots.forEach(robot => {
        const next = frames.find(f => f.start > frame.start && f.cue.transit[robot.i])
        const committed = transitBlockFor(frame.cue.id, robot.i)
        if ((!next || time <= next.start) && (!committed || time <= frame.start + robot.dur / 1000)) positions[robot.i] = timelineRobotAt(robot, time - frame.start)
      })
    })
    target.querySelectorAll('.robot-dot:not(.ghost)').forEach(dot => {
      const p = positions[Number(dot.dataset.robot)]
      if (!p) return
      dot.style.left = p[0] + '%'; dot.style.top = p[1] + '%'
      const arrow = dot.querySelector('.dot-arrow-wrap')
      if (arrow) arrow.style.transform = `rotate(${p[2] ?? DEFAULT_FACING}deg)`
    })
    drawCueTimelinePaths(target, time, frames)
    renderCueSafetyRanges(target,positions)
    cueTimelineTime = time
    cueTimelineState.value = { ...cueTimelineState.value, time, playing: cueTimelineRAF != null }
  }
  function handleCueTimelineAction(action) {
    const index = action.id ? formationCues.findIndex(c => c.id === action.id) : activeCueIdx
    if (action.type === 'pause') { pauseCueTimeline(); return }
    if (action.type === 'select') {
      pauseCueTimeline(); cueTimelineMapPreview = false
      if (index !== activeCueIdx) selectCue(index)
      cueTimelineRobot = action.robot ?? null
      renderStageDots(); renderPathPanel()
      highlightOnMap(cueTimelineRobot, null)
      return
    }
    if (action.type === 'seek') { pauseCueTimeline(); drawCueTimelineAt(Math.max(0, action.time)); return }
    if (action.type === 'play') {
      pauseCueTimeline(); cancelAnimationFrame(pathPreviewRAF)
      cueTimelinePlayAll = !!action.all
      const group = cueTimelineGroup(activeCueIdx), frames = cueTimelineFrames()
      if (!frames.length) return
      const start = action.all ? Math.min(...frames.map(f => f.start)) : group?.start || 0
      const end = action.all ? Math.max(...frames.flatMap(f => f.robots.map(r => f.start + r.dur / 1000))) : (group?.start || 0) + (group?.dur || 0)
      const from = action.restart || cueTimelineTime < start || cueTimelineTime >= end ? start : cueTimelineTime
      const began = performance.now()
      const tick = now => {
        if (!showAddCueModal.value) { pauseCueTimeline(); return }
        const time = Math.min(end, from + (now - began) / 1000)
        if (time < end) cueTimelineRAF = requestAnimationFrame(tick)
        else pauseCueTimeline()
        drawCueTimelineAt(time, frames)
      }
      cueTimelineRAF = requestAnimationFrame(tick); syncCueTimeline(); return
    }
    if (index <= 0) return
    const cue = formationCues[index], group = cueTimelineGroup(index)
    if (action.type === 'move') updateCueTimelineGroup(cue, action.start, group.dur)
    if (action.type === 'resize') updateCueTimelineGroup(cue, action.start, action.dur)
    if (action.type === 'robot-duration') applyWalk(cue.id, action.robot, { dur: action.dur })
  }
  el.__cueTimelineAction = handleCueTimelineAction
  el.__resumeCueMapEdit = () => {
    if (cueTimelineMapPreview && cueTimelineRAF == null) { renderStageDots(); renderPathPanel() }
  }
  cleanupFns.push(() => { pauseCueTimeline(); delete el.__cueTimelineAction; delete el.__resumeCueMapEdit })
  function renderPathPanelInto(wrap) {
    if (!wrap) return
    if (!cueEnabled()) { wrap.innerHTML = ''; return }
    const cue = activeCueIdx > 0 ? formationCues[activeCueIdx] : null
    initializeEditablePaths(cue)
    const movingIdx = cue ? slots.map((_, i) => i).filter(i => cue.transit[i]) : []
    // 合并效果预览中也照常显示整块面板（不收起机器人那几行）——收起的话弹窗高度一变、整体上下跳一下，
    // "合并效果"按钮跑到别的位置，再点一次退出预览都点不准。
    if (!movingIdx.length) {
      const hint = cue ? '在地图中点选机器人，设置当前节点需要移动的位置。' : '在地图中拖动机器人调整开场站位，拖动方向标记调整朝向。'
      wrap.innerHTML = cue ? `<div class="cue-pending-config" aria-label="走位参数占位">
        <p class="cue-operation-empty">在地图中选择需要移动的机器人后，设置时长、速度和朝向。</p>
        <div class="cue-inspector-top"><select class="cue-inspector-select" disabled aria-label="待选择的机器人"><option>选择机器人</option></select><span class="cue-inspector-count">${slots.length} 台机器人</span></div>
        <div class="path-card"><div class="path-row"><div class="path-walk"><div class="walk-ctl">
          <div class="walk-fields"><div class="walk-field"><span>时长 <em>s</em></span><input class="cue-pending-value" disabled placeholder="—" aria-label="待设置的走位时长"></div><div class="walk-field"><span>速度 <em>m/s</em></span><input class="cue-pending-value" disabled placeholder="—" aria-label="待设置的走位速度"></div></div>
          <span class="tb-presets mini"><button type="button" disabled>较快</button><button type="button" disabled>标准</button><button type="button" disabled>较慢</button></span>
        </div></div></div><div class="path-segs"><span class="path-segs-lab">途中朝向</span><div class="path-seg-toggle"><button type="button" disabled>跟随路径</button><button type="button" disabled>起点朝向</button><button type="button" disabled>终点朝向</button></div></div></div>
      </div>` : `<p class="cue-operation-empty">${hint}</p>`
      return
    }
    const SEG_MODES = [['follow', '跟随路径', '这段一边走一边转，身体始终朝着前进方向'], ['fixed-start', '起点朝向', '这段保持出发时的朝向走，到了再转'], ['fixed-end', '终点朝向', '出发前先转到目标朝向，这段保持这个朝向走']]
    if (!movingIdx.includes(cueTimelineRobot)) cueTimelineRobot = movingIdx[0]
    const options = `<select class="cue-inspector-select" aria-label="当前走位设置对象">${movingIdx.map(i => `<option value="${i}"${cueTimelineRobot === i ? ' selected' : ''}>${slots[i].n}</option>`).join('')}</select>`
    const robotDetail = (() => {
      const distance = transitDistanceMeters(cue.id, cueTimelineRobot)
      return `<span class="path-distance">${distance > 0 ? distance.toFixed(1) + ' m' : '原地'}</span><button type="button" class="path-reset-btn" data-i="${cueTimelineRobot}" title="按当前起点和终点重新生成初始路径">重置路径</button>`
    })()
    const rows = movingIdx.filter(i => cueTimelineRobot === i).map(i => {
      const { h } = ensurePathMeta(cue, i)
      const modeOf = heading => heading.mode === 'fixed' ? 'fixed-end' : heading.mode
      const list = h.map((heading, k) => {
        const name = h.length === 1 ? '起点 → 终点' : (k === 0 ? '起点' : '途经点' + k) + ' → ' + (k < h.length - 1 ? '途经点' + (k + 1) : '终点')
        return `<div class="path-seg" data-i="${i}" data-k="${k}"><span class="path-seg-name">${name}</span><span class="path-seg-toggle">${SEG_MODES.map(([mode, label, tip]) => `<button type="button" class="${modeOf(heading) === mode ? 'on' : ''}" data-i="${i}" data-k="${k}" data-mode="${mode}" title="${tip}">${label}</button>`).join('')}</span></div>`
      }).join('')
      const segs = `<div class="path-segs"><span class="path-segs-lab">途中朝向</span><div class="path-seg-list${h.length > 1 ? ' split' : ''}">${list}</div></div>`
      const sel = selectedRobots.has(i)
      const L = walkLimits(cue.id, i), W = walkState(cue.id, i)
      return `<div class="path-card${sel ? ' sel' : ''}" data-i="${i}" style="--robot-color:${robotColor(i)}">
      <div class="cue-inspector-top">${options}${robotDetail}</div><div class="path-card-body">${cuePoseFields(i)}
      <div class="path-row">
        <div class="path-walk" data-i="${i}">${walkCtlHtml(W.dur, W.sp, W.mode, L.dist, L.minDur, L.maxDur, false)}</div>
      </div>${cue.pathStale && cue.pathStale[i] ? (() => {
        const out = pathOutOfZone(cue, i)
        return `<div class="path-stale${out ? ' bad' : ''}">
          <span>⚠ ${out ? '前面队形改了站位，这条路径跟着调整后超出了表演区，请修改' : '前面队形改了站位，起点变了，路径已跟着调整，请检查'}</span>
          ${out ? '' : `<button type="button" class="path-stale-ok" data-i="${i}">没问题</button>`}
          <button type="button" class="path-stale-reset" data-i="${i}">重置路径</button>
        </div>`
      })() : ''}${segs}</div></div>`
    }).join('')
    wrap.innerHTML = rows
    wrap.querySelector('.cue-inspector-select').onchange = event => {
      cueTimelineRobot = Number(event.target.value)
      renderPathPanel(); highlightOnMap(cueTimelineRobot, null)
    }
    wrap.querySelectorAll('[data-pose]').forEach(input=>input.onchange=()=>setCueRobotPose(Number(input.dataset.i),input.dataset.pose,input.value))
    wrap.querySelectorAll('[data-pose-step]').forEach(button=>button.onclick=()=>{
      const i=Number(button.dataset.i), field=button.dataset.poseStep
      const value=Math.round((cuePoseState(i)[field]+Number(button.dataset.delta))*100)/100
      setCueRobotPose(i,field,value)
    })
    wrap.querySelectorAll('.path-reset-btn').forEach(btn => btn.addEventListener('click', () => resetRobotPath(+btn.getAttribute('data-i'))))
    // 面板 ↔ 地图联动：鼠标移到哪张卡片，地图上那台机器人和它的路线高亮、其它的变淡；
    // 移到某一段的朝向设置上，那一段线变红。点卡片空白处＝在地图上选中/取消这台。
    wrap.querySelectorAll('.path-card').forEach(card => {
      const i = +card.getAttribute('data-i')
      card.addEventListener('mouseenter', () => highlightOnMap(i, null))
      card.addEventListener('mouseleave', () => highlightOnMap(null, null))
      card.addEventListener('click', e => {
        if (e.target.closest('button, input, select, label')) return
        if (selectedRobots.has(i)) selectedRobots.delete(i); else selectedRobots.add(i)
        renderStageDots(); renderPathPanel(); highlightOnMap(i, null)
      })
    })
    wrap.querySelectorAll('.path-seg').forEach(seg => {
      const i = +seg.getAttribute('data-i'), k = +seg.getAttribute('data-k')
      seg.addEventListener('mouseenter', () => highlightOnMap(i, k))
      seg.addEventListener('mouseleave', () => highlightOnMap(i, null))
    })
    wrap.querySelectorAll('.path-walk').forEach(row => bindWalkCtl(row, cue.id, +row.getAttribute('data-i')))
    wrap.querySelectorAll('.path-seg-toggle button').forEach(btn => btn.addEventListener('click', () => {
      const i = +btn.getAttribute('data-i'), k = +btn.getAttribute('data-k')
      ensurePathMeta(cue, i).h[k].mode = btn.getAttribute('data-mode')
      markPathReviewed(cue, i)
      renderStageDots(); renderPathPanel()
    }))
    wrap.querySelectorAll('.path-stale-ok').forEach(btn => btn.addEventListener('click', () => {
      markPathReviewed(cue, +btn.getAttribute('data-i')); renderPathPanel()
    }))
    wrap.querySelectorAll('.path-stale-reset').forEach(btn => btn.addEventListener('click', () => resetRobotPath(+btn.dataset.i)))
    bindPathPlayRow(wrap)
    wrap.onmouseleave = () => highlightOnMap(null, null)
    highlightOnMap(...plFocus)
  }
  el.__openAddCueModal = openAddCueModal
  el.__confirmAddCueModal = confirmAddCueModal
  el.__cancelAddCueModal = cancelAddCueModal
  el.__autoFitCueTraj = autoFitCueTraj
  el.__renameActiveCueLabel = renameActiveCueLabel
  el.__commitActiveCueLabel = commitActiveCueLabel
  el.__deleteActiveCue = deleteActiveCue
  el.__playAllCuesPreview = playAllCuesPreview
  // A gesture is one undo step, even when dragging updates many positions.
  // Only model changes are recorded; selection, zoom and previews are ignored.
  let cueUndo = [], cueRedo = [], cuePending = null, cueHistoryFrame = 0
  function cueSnapshot() {
    return { index:activeCueIdx, data:JSON.stringify({ formation:cueEnabled() ? null : formation, formationCues, slots, safety:cueSafetySettings() }) }
  }
  function syncCueHistory() { cueCanUndo.value = cueUndo.length > 0; cueCanRedo.value = cueRedo.length > 0 }
  function resetCueHistory() {
    cancelAnimationFrame(cueHistoryFrame); cueHistoryFrame = 0
    cueUndo = []; cueRedo = []; cuePending = null; syncCueHistory()
  }
  function commitCueHistory() {
    cancelAnimationFrame(cueHistoryFrame); cueHistoryFrame = 0
    const before = cuePending; cuePending = null
    if (!before || !showAddCueModal.value) return
    if (before.data !== cueSnapshot().data) {
      cueUndo.push(before); if (cueUndo.length > 50) cueUndo.shift()
      cueRedo = []; syncCueHistory()
    }
  }
  function scheduleCueHistory() {
    cancelAnimationFrame(cueHistoryFrame)
    cueHistoryFrame = requestAnimationFrame(commitCueHistory)
  }
  function captureCueHistory(event) {
    if (!showAddCueModal.value || !event.target.closest?.('.cue-modal') || event.target.closest('.cue-history-tools,.modal-head,.modal-actions,.map-zoom-controls,.pb-play')) return
    if (!cuePending) cuePending = cueSnapshot()
    if (event.type !== 'pointerdown') scheduleCueHistory()
  }
  function restoreCueHistory(snapshot) {
    pauseCueTimeline(); cueTimelineMapPreview = false
    cancelAnimationFrame(pathPreviewRAF); pathPreviewRAF = null
    const state = JSON.parse(snapshot.data)
    slots.splice(0, slots.length, ...state.slots)
    formationCues = state.formationCues
    restoreCueSafetySettings(state.safety)
    if (state.formation) formation = state.formation
    selectedRobots.clear(); cuePreviewMode = false
    if (cueEnabled() && formationCues.length) selectCue(Math.max(0, Math.min(snapshot.index, formationCues.length - 1)))
    renderSlots(); renderBaseInfo(); renderTrackRows(); renderStageDots(); renderPathPanel(); renderCueMarkerRow(); renderCueFlow()
    const selector = $('templateSel')
    if (selector && [...selector.options].some(option => option.value === formation.name)) selector.value = formation.name
  }
  function travelCueHistory(redo) {
    commitCueHistory()
    const from = redo ? cueRedo : cueUndo, to = redo ? cueUndo : cueRedo
    if (!from.length) return
    to.push(cueSnapshot()); restoreCueHistory(from.pop()); syncCueHistory()
  }
  el.__undoCue = () => travelCueHistory(false)
  el.__redoCue = () => travelCueHistory(true)
  function cueHistoryKey(event) {
    if (!showAddCueModal.value || !el.getClientRects().length || !(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return
    const key = event.key.toLowerCase()
    if (!['z', 'y'].includes(key)) return
    event.preventDefault(); event.stopImmediatePropagation()
    if (document.activeElement?.matches('input,textarea')) document.activeElement.blur()
    travelCueHistory(key === 'y' || event.shiftKey)
  }
  for (const name of ['pointerdown','click','input','change']) el.addEventListener(name, captureCueHistory, true)
  window.addEventListener('pointerup', scheduleCueHistory)
  window.addEventListener('pointercancel', scheduleCueHistory)
  document.addEventListener('keydown', cueHistoryKey, true)
  cleanupFns.push(() => {
    resetCueHistory()
    for (const name of ['pointerdown','click','input','change']) el.removeEventListener(name, captureCueHistory, true)
    window.removeEventListener('pointerup', scheduleCueHistory); window.removeEventListener('pointercancel', scheduleCueHistory)
    document.removeEventListener('keydown', cueHistoryKey, true)
    delete el.__undoCue; delete el.__redoCue
  })
  // 绑定的地图/表演区域后续变了（比如在 ProgramEdit 顶部重新选了一张地图），队形范围和已有站位跟着重新收拢一次。
  // 编排内容各场地共用一套：换场地时，所有站位、途经点保持"真实米数"不变，只是跟着表演区中心重新摆——
  // 队形多大还是多大（场地变大，队形在场地里占的比例就变小；场地变小，队形可能超出去）。
  // 超出就超出了，不强行挪回，只在这个场地上标出提示：站位超出新场地、机器人间距过近、舞蹈轨迹出界、
  // 空间不足，由用户复核后点确认。
  let prevZoneRect = null
  let prevMeters = null
  function zoneRectNow() {
    const poly = zonePolygonPct()
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
  }
  function nearInsidePoint(p, poly) {
    if (pointInPoly(p, poly)) return null
    let best = null
    for (let dx = -30; dx <= 30; dx += 1) {
      for (let dy = -30; dy <= 30; dy += 1) {
        const d = Math.hypot(dx, dy)
        if (best && d >= best.d) continue
        if (pointInPoly([p[0] + dx, p[1] + dy], poly)) best = { dx, dy, d }
      }
    }
    return best
  }
  function fitToNewZone() {
    renderVenueShape()
    const nr = zoneRectNow(), or = prevZoneRect || nr
    const nm = { length: stageMeters.value.length, width: stageMeters.value.width }, om = prevMeters || nm
    prevZoneRect = nr
    prevMeters = nm
    const same = ['x0', 'x1', 'y0', 'y1'].every(k => Math.abs(nr[k] - or[k]) < 0.01) && Math.abs(nm.length - om.length) < 0.01 && Math.abs(nm.width - om.width) < 0.01
    if (same) { renderStageDots(); return }
    // 以表演区中心为原点：新坐标 = 新中心 + （旧坐标 − 旧中心）× 旧每百分比米数 ÷ 新每百分比米数，米数不变
    const ocx = (or.x0 + or.x1) / 2, ocy = (or.y0 + or.y1) / 2, ncx = (nr.x0 + nr.x1) / 2, ncy = (nr.y0 + nr.y1) / 2
    const kx = om.length / nm.length, ky = om.width / nm.width
    const mp = p => [ncx + (p[0] - ocx) * kx, ncy + (p[1] - ocy) * ky, ...p.slice(2)]
    const poly = zonePolygonPct()
    let outside = 0
    const place = p => {
      const q = mp(p)
      if (!pointInPoly(q, poly)) outside++
      return q
    }
    formation.positions = formation.positions.map(p => mp(p))
    formationCues.forEach(cue => {
      cue.positions = cue.positions.map(p => place(p))
      Object.keys(cue.paths || {}).forEach(k => { cue.paths[k] = cue.paths[k].map(w => mp(w)) })
      Object.keys(cue.curves || {}).forEach(k => { cue.curves[k] = (cue.curves[k] || []).map(c => (c ? [mp(c)[0], mp(c)[1]] : c)) })
      Object.keys(cue.pathBase || {}).forEach(k => { cue.pathBase[k] = [mp(cue.pathBase[k])[0], mp(cue.pathBase[k])[1]] })
    })
    ensureFormationPositions && ensureFormationPositions()
    if (activeCueIdx >= 0 && formationCues[activeCueIdx]) selectCue(activeCueIdx)
    renderStageDots(); renderTransitList(); renderTrackRows()
    // ---- 自动检查 ----
    const notes = []
    if (outside) notes.push(`${outside} 个站位超出新场地（保留了实际位置，请检查或调整）`)
    const L = stageMeters.value.length, Wm = stageMeters.value.width
    let close = 0, example = ''
    let resolved = null
    formationCues.forEach((cue, idx) => {
      resolved = cue.positions.map((p, i) => (idx === 0 || cue.transit[i] || !resolved ? p : resolved[i]))
      for (let a = 0; a < resolved.length; a++) {
        for (let b = a + 1; b < resolved.length; b++) {
          const dm = Math.hypot((resolved[a][0] - resolved[b][0]) / 100 * L, (resolved[a][1] - resolved[b][1]) / 100 * Wm)
          if (dm < 0.8) { close++; if (!example) example = `${cue.label}：${slots[a].n}与${slots[b].n}`; }
        }
      }
    })
    if (close) notes.push(`${close} 处机器人间距不足 0.8 m（如${example}）`)
    const av = activeVenue.value
    if (av) {
      const fit = venueFit(av)
      if (fit.ok === false) notes.push(`表演区 ${fit.length.toFixed(1)} × ${fit.width.toFixed(1)} m，小于节目需要的 ${programSpaceRequirement.value.length} × ${programSpaceRequirement.value.width} m（空间不足）`)
      av.fitPending = true
      av.fitNote = notes
    }
    nextTick(() => {
      renderTrajOverlay()
      if (!av) return
      const all = [...notes, ...lastTrajWarns.map(w => '舞蹈轨迹出界：' + w)]
      av.fitNote = all
      av.fitPending = all.length > 0 // 没发现冲突就不打扰用户
      if (!all.length) toast('已按新场地自动适配，未发现冲突')
    })
  }
  prevZoneRect = zoneRectNow()
  prevMeters = { length: stageMeters.value.length, width: stageMeters.value.width }
  watch([performanceZone, boundMap, simZone], fitToNewZone)
  function confirmVenueFit() {
    const av = activeVenue.value
    if (av) { av.fitPending = false; av.fitNote = [] }
  }
  el.__confirmVenueFit = confirmVenueFit
  // 无地图模式：解绑地图后不需要进退场路径编排——若当前正停在这个 tab 上，自动切回指令轨道页，
  // 避免用户还留在一个已经不适用的页面上。
  watch([boundMap, venueMode], () => {
    renderVenueShape()
    const accessTabBtn0 = el.querySelector('[data-tabs="pb"] [data-tab-target="access"]')
    if (!boundMap.value && accessTabBtn0 && accessTabBtn0.classList.contains('active')) switchToTab('track')
    if (!hasVenue.value) {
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
    // 有场地 ⇄ 无场地，队形变换标记条的形态不一样（多个图钉 ⇄ 单个静态开场队形），跟着重画；
    // 米数换算基准换了（场地尺寸变了），走位的路程/速度跟着重算。
    nextTick(() => { renderCueMarkerRow(); renderTrackRows(); renderTransitList(); renderStageDots() })
  })
  // 微调地图旋转角度后，"聚焦表演区"的适配框要跟着重新算一遍（旋转后的外接矩形变大了），
  // 不然转完之后内容比原来那个固定框大，多出来的部分被 viewport 切掉看不见。
  watch(() => boundMap.value?.rotation, () => {
    if (modalCam) modalCam.focusStage()
    fitPreviewMap()
  })
  // 总时长不再是固定秒数，而是取所有轨道里实际排得最长的那一条（含音乐轨：只有音乐 + 灯光的节目也按音乐算）；
  // 全部为空时兜底 15s，避免除零。
  function totalTrackDur() {
    let music = 0
    try { music = Math.max(0, ...audioA1.map(c => c.manual.from + c.manual.srcEnd - c.manual.srcStart)) } catch { /* 音乐轨还没初始化 */ }
    let light = 0
    try { light = Math.max(0, ...lightCues.map(c => Number(c.t || 0) + Number(c.dur || 0))) } catch { /* 灯光轨还没初始化 */ }
    const max = Math.max(0, music, light, ...slots.map(slotDur))
    return max > 0 ? max : 15
  }
  // 每种舞蹈的时长是固定值，块的像素宽度直接按"秒数×固定比例尺"算，不再是"占总时长的百分比"——
  // 这样某个位号拖入/删除动作只会让它自己那条轨道变长变短，不会导致其它位号已有的块跟着变形。
  let PX_PER_SEC = 20 // 时间线比例尺（像素/秒）：底部缩放条可以拖动调整，范围见 TL_PX_MIN/TL_PX_MAX
  let timelineZoomExtent=0
  const TL_PX_MIN = 6, TL_PX_MAX = 160
  const TRACK_LABEL_W = 166 // 160px 标签列 + 6px 实际间隙，标尺/播放头/拖拽统一对齐。
  let playheadSec = 0
  let formationPreviewController = null
  let isPlaying = false
  let playbackTimer = null
  function laneWidthPx() {
    const wrap = $('programTimelineWrap')
    const floor = wrap ? wrap.clientWidth - TRACK_LABEL_W : 0 // 参考后台时间轴左侧固定轨道名列宽度
    return Math.max(floor, timelineZoomExtent, totalTrackDur() * PX_PER_SEC)
  }

  function fmtPlay(sec) {
    return timelineTime(sec)
  }

  function clampPlayhead(sec) {
    return Math.max(0, Math.min(totalTrackDur(), sec))
  }

  function stopPlayback() {
    if (isPlaying && lightLinkOn) consoleSend('stop', playheadSec).catch(() => {})
    isPlaying = false
    refreshPausedSplits()
    clearInterval(playbackTimer)
    syncMusicPlayback()
    const btn = $('programPlayBtn')
    if (btn) btn.textContent = '▶'
  }

  // ---- 队形动画：播放/拖动时间轴时，机器人按轨道上的走位块实时走位 ----
  // 某一时刻每台机器人站哪：从开场队形出发，依次看已加入轨道的走位块——块还没开始就留在上一站，块进行中就沿着
  // "上一站 → 途经点 → 本节点目标"这条折线按进度走，块结束后停在本节点目标；没有走位块的机器人原地不动。
  let livePositions = null
  // 舞蹈自带的位移：danceStore 里 trajectory 是关键帧 [时间秒, 向前米, 向左米]，全部相对机器人跳这段舞时的
  // 起点和朝向——同一支舞换了朝向，走的方向跟着转，不用重填。没有 trajectory 就是原地跳。
  function danceTrajOf(b) {
    const d = danceOfBlock(b)
    const tr = d && d.trajectory && d.trajectory.length > 1 ? d.trajectory : null
    if (!tr || b.sourceEnd == null) return tr
    const start = Number(b.sourceStart) || 0, end = Number(b.sourceEnd), base = trajAt(tr, start)
    return [[start, ...base], ...tr.filter(p => p[0] > start && p[0] < end), [end, ...trajAt(tr, end)]]
      .map(p => [p[0] - start, p[1] - base[0], p[2] - base[1]])
  }
  function trajAt(tr, t) {
    if (t <= tr[0][0]) return [tr[0][1], tr[0][2]]
    for (let k = 1; k < tr.length; k++) {
      if (t <= tr[k][0]) {
        const f = (t - tr[k - 1][0]) / ((tr[k][0] - tr[k - 1][0]) || 1)
        return [tr[k - 1][1] + (tr[k][1] - tr[k - 1][1]) * f, tr[k - 1][2] + (tr[k][2] - tr[k - 1][2]) * f]
      }
    }
    const l = tr[tr.length - 1]
    return [l[1], l[2]]
  }
  // 机器人坐标系（向前/向左，米）→ 舞台上的百分比偏移。朝向 0°=正上、顺时针，跟机器人点的小三角同一套。
  function trajOffsetPct(off, headingDeg) {
    const h = (headingDeg == null ? DEFAULT_FACING : headingDeg) * Math.PI / 180
    const lengthM = stageMeters.value.length
    const widthM = stageMeters.value.width
    const mx = Math.sin(h) * off[0] - Math.cos(h) * off[1]
    const my = -Math.cos(h) * off[0] - Math.sin(h) * off[1]
    return [mx / lengthM * 100, my / widthM * 100]
  }
  function positionsAtTime(t, noAvoid, trails) {
    const cur = (formationCues[0] ? formationCues[0].positions : formation.positions).map(p => p.slice())
    const aspect = containerAspect(previewStageEl())
    slots.forEach((sl, i) => {
      // 这台机器人身上发生的事按时间排好：走位块（去某个节点）和带位移的舞蹈块，依次推演它站哪。
      const evs = []
      for (let k = 1; k < formationCues.length; k++) {
        const b = findTransitBlock(i, formationCues[k].id)
        if (b) evs.push({ type: 't', st: Number(b.start) || 0, dur: blockDur(b), cue: formationCues[k] })
      }
      sl.blocks.forEach(b => {
        if (b.isTransit) return
        const tr = danceTrajOf(b)
        if (tr) evs.push({ type: 'd', st: Number(b.start) || 0, dur: blockDur(b), tr })
      })
      evs.sort((x, y) => x.st - y.st)
      for (const ev of evs) {
        if (t <= ev.st) break
        if (ev.type === 'd') {
          const lt = Math.min(t - ev.st, ev.dur)
          const o = trajOffsetPct(trajAt(ev.tr, lt), cur[i][2])
          if (trails && t < ev.st + ev.dur) {
            // 正在跳的这支带位移的舞：从起点到此刻走过的那一段
            const sp = cur[i], N = Math.max(2, Math.ceil(lt * 4)), dp = []
            for (let n = 0; n <= N; n++) { const oo = trajOffsetPct(trajAt(ev.tr, lt * n / N), sp[2]); dp.push([sp[0] + oo[0], sp[1] + oo[1]]) }
            trails.push({ i, pts: dp })
          }
          cur[i] = [cur[i][0] + o[0], cur[i][1] + o[1], cur[i][2]]
          if (t < ev.st + ev.dur) break
          continue
        }
        const target = cueTarget(ev.cue, i) || cur[i]
        if (t >= ev.st + ev.dur) { cur[i] = target.slice(); continue }
        const prevArr = cur.map(p => p.slice())
        let sm
        if (ev.cue.paths[i]) sm = samplePath(ev.cue, i, prevArr, aspect)
        else {
          // 自动导航：最短路径（无障碍＝直线），有障碍自动绕开
          const route = [cur[i], ...(noAvoid ? [] : autoNavWaypoints(ev.cue, i, cur[i], target)), target]
          sm = route.map((q, k) => ({ x: q[0], y: q[1], h: dirDeg(route[Math.min(k, route.length - 2)], route[Math.min(k + 1, route.length - 1)], aspect) }))
        }
        const pts = sm.map(q => [q.x, q.y])
        let total = 0; const seg = []
        for (let q = 1; q < pts.length; q++) { const d = Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]); seg.push(d); total += d }
        let want = (t - ev.st) / ev.dur * total, q = 0
        while (q < seg.length - 1 && want > seg[q]) { want -= seg[q]; q++ }
        const f = seg[q] ? want / seg[q] : 0
        const progress = (t - ev.st) / ev.dur
        let heading = lerpDeg(sm[q].h, sm[Math.min(q + 1, sm.length - 1)].h, f)
        if (progress < .1) heading = lerpDeg(prevArr[i][2] ?? DEFAULT_FACING, heading, progress / .1)
        if (progress > .9) heading = lerpDeg(heading, target[2] ?? DEFAULT_FACING, (progress - .9) / .1)
        cur[i] = [pts[q][0] + (pts[q + 1][0] - pts[q][0]) * f, pts[q][1] + (pts[q + 1][1] - pts[q][1]) * f, heading]
        // 走位：从出发点到此刻走过的那一段（走到哪画到哪），给俯视图画由淡到深的路径用
        if (trails) trails.push({ i, pts: [...pts.slice(0, q + 1), [cur[i][0], cur[i][1]]] })
        break
      }
    })
    return cur
  }
  // ---- 队形俯视图：只画"此刻正在走位"的机器人的路径，由淡到深——起点一端淡、目的地一端深，
  // 一眼能看出往哪走；已经走完、还没出发的不画，画面不会被一堆线盖住。自动导航和自定义路径都画。
  function clearLiveTrails() {
    const z = $('stagePreviewZoneZoom')
    if (z) { z.querySelectorAll('.traj-live-svg').forEach(e => e.remove()); z.classList.remove('live-playing') }
  }
  function renderLiveTrails(pv, trails) {
    pv.querySelectorAll('.traj-live-svg').forEach(e => e.remove())
    if (!trails.length) return
    const NS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('class', 'traj-live-svg'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none')
    trails.forEach(({ i, pts }) => {
      // 沿路径按长度均匀切成小段，每段透明度从 .12 渐变到 .95
      const lens = [0]
      for (let k = 1; k < pts.length; k++) lens.push(lens[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]))
      const total = lens[lens.length - 1]
      if (total < 0.2) return
      const N = Math.max(8, Math.min(40, Math.ceil(total / 1.5)))
      const at = d => {
        let k = 1
        while (k < pts.length - 1 && lens[k] < d) k++
        const f = (lens[k] - lens[k - 1]) ? (d - lens[k - 1]) / (lens[k] - lens[k - 1]) : 0
        return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f]
      }
      for (let n = 0; n < N; n++) {
        const a = at(total * n / N), b = at(total * (n + 1) / N)
        const ln = document.createElementNS(NS, 'line')
        ln.setAttribute('x1', a[0].toFixed(2)); ln.setAttribute('y1', a[1].toFixed(2)); ln.setAttribute('x2', b[0].toFixed(2)); ln.setAttribute('y2', b[1].toFixed(2))
        ln.setAttribute('stroke', robotColor(i)); ln.setAttribute('stroke-width', '3'); ln.setAttribute('stroke-linecap', 'round')
        ln.setAttribute('vector-effect', 'non-scaling-stroke')
        ln.setAttribute('opacity', (0.12 + 0.83 * (n + 1) / N).toFixed(2))
        svg.appendChild(ln)
      }
    })
    pv.appendChild(svg)
  }
  function applyLiveFormation() {
    const hasTraj = slots.some(sl => sl.blocks.some(b => !b.isTransit && danceTrajOf(b)))
    if (showAddCueModal.value || pathPreviewRAF) { livePositions = null; clearLiveTrails(); return }
    if (!hasTraj && (!cueEnabled() || !formationCues.length || !slots.some(sl => sl.blocks.some(b => b.isTransit)))) { livePositions = null; clearLiveTrails(); return }
    const trails = []
    livePositions = positionsAtTime(playheadSec, false, trails)
    const pv = previewStageEl()
    if (!pv) return
    // 播放/拖动进度时只看"走到哪画到哪"的路径，整节目的舞蹈轨迹总览先隐藏；回到 0 秒又显示出来
    pv.classList.toggle('live-playing', playheadSec > 0.05)
    renderLiveTrails(pv, trails)
    livePositions.forEach((pos, i) => {
      const dot = [...pv.querySelectorAll('.robot-dot:not(.ghost)')].find(d => +d.textContent.trim() === i + 1)
      if (dot) {
        dot.style.left = pos[0] + '%'; dot.style.top = pos[1] + '%'
        const w = dot.querySelector('.dot-arrow-wrap')
        if (w && pos[2] != null) w.style.transform = 'rotate(' + pos[2] + 'deg)'
      }
    })
  }
  function syncTransport() {
    playheadSec = clampPlayhead(playheadSec)
    formationPreviewController?.setPlaying(false)
    formationPreviewController?.setTime(playheadSec)
    applyLiveFormation()
    playheadView.value = playheadSec
    const total = totalTrackDur()
    playheadSec = clampPlayhead(playheadSec)
    const scrub = $('programScrub')
    if (scrub) scrub.value = total ? (playheadSec / total * 100) : 0
    if (scrub) scrub.dataset.time = String(playheadSec)
    const time = $('programTimeLbl')
    if (time) time.textContent = `${fmtPlay(playheadSec)}/${fmtPlay(total)}`
    const tc = $('programPlayheadTC')
    if (tc) tc.textContent = fmtPlay(playheadSec)
    syncSourceMusic()
    positionProgramPlayhead()
  }

  function positionProgramPlayhead() {
    const wrap = $('programTimelineWrap')
    const overlay = $('programPlayheadOverlay')
    const ruler = $('timeRulerP')
    const rows = $('trackRows')
    if (!wrap || !overlay || !ruler || !rows) return
    overlay.style.left = (TRACK_LABEL_W + playheadSec * PX_PER_SEC) + 'px'
    syncPlayheadSide()
    overlay.style.top = ruler.offsetTop + 'px'
    const bottom = rows.offsetTop + rows.offsetHeight
    overlay.style.height = Math.max(0, bottom - ruler.offsetTop) + 'px'

    const tools = $('programTrackTools')
    const musicRow = $('programMusicRow')
    if (tools && musicRow) {
      tools.style.top = ruler.offsetTop + 'px'
      tools.style.height = Math.max(0, bottom - ruler.offsetTop) + 'px'
    }
    refreshPausedSplits()
  }

  // 播放头靠近时间线最左边时，红色时间标签会被固定在左边的轨道名盖住一半——这时把标签改成往右展开
  function syncPlayheadSide() {
    const wrap = $('programTimelineWrap'), o = $('programPlayheadOverlay')
    if (!wrap || !o) return
    o.classList.toggle('near-left', playheadSec * PX_PER_SEC - wrap.scrollLeft < 24)
  }
  // ---- 轨道横向缩放 ----
  // 比例尺 PX_PER_SEC 变了就整条时间线重画（renderTrackRows 会把标尺/灯光/音乐/各位号轨道一起重排），
  // 再把滚动位置调回去，让"锚点那一秒"留在原来的屏幕位置，缩放时画面不会跳。
  function applyTimelineZoom(px, anchorSec, anchorX, fit=false) {
    const wrap = $('programTimelineWrap')
    if (!wrap) return
    const viewW = Math.max(1, wrap.clientWidth - TRACK_LABEL_W)
    const next = Math.max(TL_PX_MIN, Math.min(TL_PX_MAX, px))
    if (Math.abs(next - PX_PER_SEC) < 0.01 && !fit) return
    if (anchorSec == null) { anchorSec = (wrap.scrollLeft + viewW / 2) / PX_PER_SEC; anchorX = viewW / 2 }
    timelineZoomExtent=fit ? 0 : Math.max(viewW,laneWidthPx()*next/PX_PER_SEC)
    PX_PER_SEC = next
    renderTrackRows()
    wrap.scrollLeft = Math.max(0, anchorSec * PX_PER_SEC - (anchorX || 0))
    updateTimelineZoomBar()
  }
  function updateTimelineZoomBar() {
    const wrap = $('programTimelineWrap'), track = $('tlZoomTrack'), thumb = $('tlZoomThumb')
    if (!wrap || !track || !thumb) return
    const viewW = Math.max(1, wrap.clientWidth - TRACK_LABEL_W)
    wrap.style.setProperty('--music-source-viewport-width',wrap.clientWidth+'px')
    wrap.style.setProperty('--music-source-scroll-left',wrap.scrollLeft+'px')
    // 内容比窗口宽（放大后）才让各行撑到整条时间线宽度；平时保持 100%，空轨道的提示条/队形卡片才不会被压扁
    const laneNeed = laneWidthPx() + TRACK_LABEL_W
    wrap.classList.toggle('tl-overflow', laneNeed > wrap.clientWidth + 1)
    // 内容变短（删舞蹈、缩小）后，滚动位置不能停在比内容还靠右的地方——否则整条时间线被推出画面
    const maxScroll = Math.max(0, laneNeed - wrap.clientWidth)
    if (wrap.scrollLeft > maxScroll) wrap.scrollLeft = maxScroll
    const contentW = Math.max(viewW, wrap.scrollWidth - TRACK_LABEL_W)
    const W = track.clientWidth
    thumb.style.left = (Math.min(1, wrap.scrollLeft / contentW) * W) + 'px'
    thumb.style.width = Math.max(28, Math.min(1, viewW / contentW) * W) + 'px'
    const lbl = $('tlZoomLbl')
    if (lbl) lbl.textContent = Math.round(PX_PER_SEC / 20 * 100) + '%'
  }
  function bindTimelineZoom() {
    $('programTrackTools').appendChild(el.querySelector('.track-size-presets'))
    $$('[data-track-size]').forEach(btn => btn.addEventListener('click', () => {
      $('programTimelineWrap').style.setProperty('--editor-track-height', ({12:56,20:72,36:96}[btn.dataset.trackSize]) + 'px')
      $$('[data-track-size]').forEach(item => item.setAttribute('aria-pressed', String(item === btn)))
      window.dispatchEvent(new Event('resize'))
    }))
    const wrap = $('programTimelineWrap'), track = $('tlZoomTrack'), thumb = $('tlZoomThumb')
    if (!wrap || !track || !thumb) return
    wrap.addEventListener('scroll', () => { updateTimelineZoomBar(); syncPlayheadSide() }, { passive: true })
    cleanupFns.push(bindPointerTimelineZoom(wrap,(factor,clientX)=>{
      const x=Math.max(0,Math.min(wrap.clientWidth-TRACK_LABEL_W,clientX-wrap.getBoundingClientRect().left-wrap.clientLeft-TRACK_LABEL_W))
      applyTimelineZoom(PX_PER_SEC*factor,(wrap.scrollLeft+x)/PX_PER_SEC,x)
    }))
    $('tlZoomIn').addEventListener('click', () => applyTimelineZoom(PX_PER_SEC * 1.25))
    $('tlZoomOut').addEventListener('click', () => applyTimelineZoom(PX_PER_SEC * 0.8))
    $('tlZoomFit').addEventListener('click', () => {
      const viewW = Math.max(1, wrap.clientWidth - TRACK_LABEL_W)
      applyTimelineZoom(viewW / timelineViewportDuration(totalTrackDur()), 0, 0,true)
      wrap.scrollLeft = 0
      updateTimelineZoomBar()
    })
    // 拖动：move=整体滚动；left/right=拖一端、另一端不动，窗口变宽/变窄就是缩小/放大
    let drag = null, raf = 0
    function onMove(e) {
      if (!drag) return
      const x = e.clientX
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        if (!drag) return
        const dt = (x - drag.x0) / drag.W * drag.Dc
        const minSpan = drag.viewW / TL_PX_MAX
        if (drag.mode === 'move') {
          wrap.scrollLeft = Math.max(0, drag.scroll0 + dt * PX_PER_SEC)
        } else {
          const span=Math.max(minSpan,drag.b0-drag.a0+(drag.mode==='left'?-2:2)*dt)
          applyTimelineZoom(drag.viewW/span,(drag.a0+drag.b0)/2,drag.viewW/2)
        }
        updateTimelineZoomBar()
      })
    }
    function onUp() { drag = null; window.removeEventListener('pointermove', onMove) }
    function start(mode) {
      return (e) => {
        e.preventDefault(); e.stopPropagation()
        const viewW = Math.max(1, wrap.clientWidth - TRACK_LABEL_W)
        const a0 = wrap.scrollLeft / PX_PER_SEC
        drag = { mode, x0: e.clientX, a0, b0: a0 + viewW / PX_PER_SEC, viewW, W: Math.max(1, track.clientWidth), scroll0: wrap.scrollLeft, Dc: Math.max(viewW, wrap.scrollWidth - TRACK_LABEL_W) / PX_PER_SEC }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp, { once: true })
      }
    }
    thumb.addEventListener('pointerdown', start('move'))
    thumb.querySelector('.tl-zb-h.l').addEventListener('pointerdown', start('left'))
    thumb.querySelector('.tl-zb-h.r').addEventListener('pointerdown', start('right'))
    // 点滑块外面的空白：滑块中心跳到点击的位置
    track.addEventListener('pointerdown', (e) => {
      if (e.target !== track) return
      const r = track.getBoundingClientRect()
      const viewW = Math.max(1, wrap.clientWidth - TRACK_LABEL_W)
      const contentW = Math.max(viewW, wrap.scrollWidth - TRACK_LABEL_W)
      wrap.scrollLeft = Math.max(0, (e.clientX - r.left) / r.width * contentW - viewW / 2)
    })
    // 布局宽度变了（切换右栏页签、窗口缩放）滑块的像素宽度要跟着重算
    let ro = null
    if (window.ResizeObserver) {
      let lastWidth = 0
      ro = new ResizeObserver(() => {
        if (wrap.clientWidth > 0 && wrap.clientWidth !== lastWidth) {
          lastWidth = wrap.clientWidth
          const width = laneWidthPx()
          wrap.querySelectorAll('.track-lane').forEach(lane => { lane.style.width = width + 'px' })
          renderTimeRulerP()
        }
        updateTimelineZoomBar()
      }); ro.observe(track); ro.observe(wrap)
    }
    cleanupFns.push(() => { window.removeEventListener('pointermove', onMove); cancelAnimationFrame(raf); if (ro) ro.disconnect() })
    updateTimelineZoomBar()
  }

  function seekProgram(sec) {
    playheadSec = clampPlayhead(sec)
    syncTransport()
    linkSeek()
    syncMusicPlayback(true)
  }
  // 音乐轨的真实声音：每个片段一个 <audio>，播放头落在片段里就从对应位置放，离开就停；
  // 偏差超过 0.25 秒（拖了播放头、卡顿）才重新对位，平时让它自己走，听着不卡。音乐轨静音时不出声。
  var musicPlayers = new Map()
  var programMeter = createTimelineAudioMeter($('programAudioMeterFill'))
  cleanupFns.push(() => programMeter.dispose())
  function syncMusicPlayback(force = false) {
    const live = new Set()
    if (typeof audioPlan === 'undefined') return
    audioPlan.a1.forEach(c => {
      const song = musicOptions[c.musicIndex]
      if (!song?.file) return
      live.add(c.id)
      let au = musicPlayers.get(c.id)
      const inside = isPlaying && a1On && playheadSec >= c.from && playheadSec < c.to - 0.05
      if (!inside) { if (au && !au.paused) au.pause(); return }
      if (!au || au.dataset.src !== song.file) { au?.pause(); au = new Audio(song.file); au.dataset.src = song.file; au.preload = 'auto'; musicPlayers.set(c.id, au) }
      programMeter?.attach(au)
      const want = c.srcStart + (playheadSec - c.from)
      if (au.paused || force || Math.abs(au.currentTime - want) > 0.25) { try { au.currentTime = want } catch {} }
      if (au.paused) au.play().catch(() => {})
    })
    musicPlayers.forEach((au, id) => { if (!live.has(id)) { au.pause(); musicPlayers.delete(id) } })
  }

  function bindProgramTransport() {
    $('programPlayBtn').addEventListener('click', () => {
      if (isPlaying) { stopPlayback(); return }
      if (playheadSec >= totalTrackDur() - 0.01) playheadSec = 0
      isPlaying = true
      refreshPausedSplits()
      if (lightLinkOn) consoleSend('play', playheadSec).catch(e => toast('灯光台没跟上：' + e.message))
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
        syncMusicPlayback()
      }, 60)
      syncMusicPlayback()
    })
    $('programLightLinkBtn').addEventListener('click', toggleLightLink)
    setLinkState(lightLinkOn ? 'offline' : 'off')
    if (lightLinkOn) { pingConsole(); lightLinkPing = setInterval(pingConsole, 3000) }
    $('programBackBtn').addEventListener('click', () => { stopPlayback(); seekProgram(0) })
    const stepFrame=direction=>{ stopPlayback(); seekProgram(stepTimelineFrame(playheadSec,direction,totalTrackDur())) }
    $('programPreviousFrameBtn').addEventListener('click',()=>stepFrame(-1))
    $('programNextFrameBtn').addEventListener('click',()=>stepFrame(1))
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
    const ruler=$('timeRulerP')
    let scrubbingRuler=false
    function seekAtPointer(e) {
      seekProgram((e.clientX-ruler.getBoundingClientRect().left)/PX_PER_SEC)
    }
    ruler.addEventListener('pointerdown',e=>{
      if(e.button!==0)return
      e.preventDefault();e.stopPropagation();stopPlayback();scrubbingRuler=true
      ruler.setPointerCapture(e.pointerId);seekAtPointer(e)
    })
    ruler.addEventListener('pointermove',e=>{if(scrubbingRuler)seekAtPointer(e)})
    for(const event of ['pointerup','pointercancel','lostpointercapture'])ruler.addEventListener(event,()=>{scrubbingRuler=false})
    const handle = $('programPlayheadHandle')
    handle.addEventListener('pointerdown', (e) => {
      handle.setPointerCapture(e.pointerId)
      e.preventDefault()
    })
    handle.addEventListener('pointermove', (e) => {
      if (!handle.hasPointerCapture(e.pointerId)) return
      const rect = ruler.getBoundingClientRect()
      const x = e.clientX - rect.left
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
      redrawEditTraj()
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
      dot.style.setProperty('--robot-color', robotColor(i))
      dot.style.color = 'var(--robot-color)'
      dot.style.borderColor = 'var(--robot-color)'
      const p = positions[i] || [50, 50, DEFAULT_FACING]
      const facing = p[2] == null ? DEFAULT_FACING : p[2]
      dot.style.left = p[0] + '%'; dot.style.top = p[1] + '%'
      dot.textContent = i + 1
      dot.setAttribute('data-model', s.model)
      if (s.hidden) dot.style.display = 'none'
      if (!opts.ghost) {
        dot.setAttribute('data-robot', i)
        // 地图上悬停机器人 → 下面面板里它那张卡片跟着亮
        dot.addEventListener('mouseenter', () => highlightCard(i))
        dot.addEventListener('mouseleave', () => highlightCard(null))
      }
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
        if (container.id==='modalStageZoneZoom' && activeCueIdx<=0) {
          dot.addEventListener('dblclick',event=>{event.stopPropagation();cueSpaceReview.value=null;cuePoseEditor.value=cuePoseState(i)})
          dot.title='拖拽调整位置，拖动三角调整朝向；双击输入精确坐标'
        }
        if (selectedRobots.has(i)) dot.classList.add('selected')
        // 点一下（没拖动）＝切换选中，可以连点多台；选中后用下方"朝向"按钮一起改，或者拖其中一台的
        // 小三角，选中的几台一起转。
        let downX = 0, downY = 0
        dot.addEventListener('pointerdown', (e) => { downX = e.clientX; downY = e.clientY })
        dot.addEventListener('pointerup', (e) => {
          if (Math.hypot(e.clientX - downX, e.clientY - downY) > 4) return
          if (selectedRobots.has(i)) selectedRobots.delete(i); else selectedRobots.add(i)
          container.querySelectorAll('.robot-dot:not(.ghost)').forEach(d => d.classList.toggle('selected', selectedRobots.has(+d.textContent.trim() - 1)))
          renderPathPanel()
        })
        makeDraggable(dot, container)
        // 拖的是选中的那几台之一：选中的几台跟着平移同样的距离（保持彼此相对位置）。
        const dotOf = j => [...container.querySelectorAll('.robot-dot:not(.ghost)')].find(d => +d.textContent.trim() === j + 1)
        let groupStart = null, dotDragging = false
        dot.addEventListener('pointerdown', () => {
          dotDragging = true
          if (!selectedRobots.has(i) || selectedRobots.size < 2) { groupStart = null; return }
          groupStart = { x: parseFloat(dot.style.left), y: parseFloat(dot.style.top), others: [], dx: 0, dy: 0 }
          selectedRobots.forEach(j => {
            const dj = j !== i && dotOf(j)
            if (dj) groupStart.others.push({ j, el: dj, x: parseFloat(dj.style.left), y: parseFloat(dj.style.top) })
          })
        })
        dot.addEventListener('pointermove', () => {
          if (!dotDragging) return
          const c = clampToZone([parseFloat(dot.style.left), parseFloat(dot.style.top)], container)
          dot.style.left = c[0] + '%'; dot.style.top = c[1] + '%'
          if (!groupStart) { renderCueSafetyFromMap(container); return }
          const g = groupStart, pad = zonePad(container)
          const dx = c[0] - g.x, dy = c[1] - g.y
          // 整组都还在区里才接受这次平移；有一台要出界了，整组就停在上一个合法位置。
          if (!cueLimitToPerformance.value || g.others.every(o => insideZone([o.x + dx, o.y + dy], container, pad))) { g.dx = dx; g.dy = dy }
          dot.style.left = (g.x + g.dx) + '%'; dot.style.top = (g.y + g.dy) + '%'
          g.others.forEach(o => { o.el.style.left = (o.x + g.dx) + '%'; o.el.style.top = (o.y + g.dy) + '%' })
          renderCueSafetyFromMap(container)
        })
        dot.addEventListener('pointerup', () => {
          dotDragging = false
          if (!groupStart) return
          const g = groupStart; groupStart = null
          g.others.forEach(o => {
            const prev = formation.positions[o.j] || []
            writeRobotPosition(o.j, [parseFloat(o.el.style.left), parseFloat(o.el.style.top), prev[2] == null ? DEFAULT_FACING : prev[2]])
            if (cueEnabled() && activeCueIdx > 0 && formationCues[activeCueIdx].paths[o.j]) updatePolylinePoints(container, formationCues[activeCueIdx], o.j, cuePrevPositions(activeCueIdx))
          })
        })
        if (opts.toggleOnClick) dot.title = '拖拽调整位置；右键撤销「需要移动」，退回原地'
        dot.addEventListener('pointerup', () => {
          const prev = formation.positions[i] || []
          writeRobotPosition(i, [parseFloat(dot.style.left), parseFloat(dot.style.top), prev[2] == null ? DEFAULT_FACING : prev[2]])
          // 这台机器人如果挂着自定义路径，拖完目标点之后路径的终点也要跟着挪，不然连线还画在
          // 拖之前的旧位置上，跟实际目标点对不上。
          if (cueEnabled() && activeCueIdx > 0) {
            const activeCue = formationCues[activeCueIdx]
            if (activeCue.paths[i]) updatePolylinePoints(container, activeCue, i, cuePrevPositions(activeCueIdx))
            // 终点挪了＝路程变了，面板里这台机器人的走位时长/速度要跟着刷新
            renderPathPanel()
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
          // 拖的是选中的那几台之一：选中的几台一起转到同一个角度。
          const group = selectedRobots.has(i) && selectedRobots.size > 1 ? [...selectedRobots] : [i]
          group.forEach(j => {
            const pj = formation.positions[j] || [50, 50]
            writeRobotPosition(j, [pj[0], pj[1], deg])
            const dj = [...container.querySelectorAll('.robot-dot:not(.ghost)')].find(d => +d.textContent.trim() === j + 1)
            const wj = dj && dj.querySelector('.dot-arrow-wrap')
            if (wj) wj.style.transform = 'rotate(' + deg + 'deg)'
          })
          if (cueEnabled() && activeCueIdx > 0 && formationCues[activeCueIdx].paths[i]) refreshPathVisual(container, formationCues[activeCueIdx], i, cuePrevPositions(activeCueIdx))
          e.stopPropagation()
        })
        arrow.addEventListener('pointerup', (e) => {
          rotating = false
          try { arrow.releasePointerCapture(e.pointerId) } catch (_) {}
          e.stopPropagation()
        })
      }
    })
    renderCueSafetyFromMap(container)
    if (cuePoseEditor.value && container.id==='modalStageZoneZoom') cuePoseEditor.value=cuePoseState(cuePoseEditor.value.index)
    return container.querySelectorAll('.robot-dot')
  }

  // 队形俯视图预览（合成预览旁边那个只读小地图）：任何时候都跟着当前最终站位刷新，不依赖弹窗开没开。
  function previewStageEl() {
    return $('stagePreviewZoneZoom') || $('stagePreviewRotate') || $('stagePreview')
  }
  // 编辑用的机器人点画在弹窗里那份地图 DOM 上——弹窗关着的时候 $('modalStageZoneZoom') 是 null
  // （v-if 直接不存在这个元素），只剩队形俯视图这份只读预览，数据源都是同一份 formationCues/formation。
  // ---- 舞蹈全程轨迹：把每支带位移的舞蹈从头到尾走过的路径画在俯视图上（虚线，跟用户画的走位实线区分），
  // 表演区之外的那一段标红——只看舞蹈结束时的位置是看不出"中途走出去又走回来"的。
  function zonePolygonPct() {
    if (simZone.value) { const z = simZone.value; return [[z.x0, z.y0], [z.x1, z.y0], [z.x1, z.y1], [z.x0, z.y1]] }
    const zone = performanceZone.value, map = boundMap.value
    if (zone && map && map.naturalW) return zone.points.map(([x, y]) => [x / map.naturalW * 100, y / map.naturalH * 100])
    return [[6, 8], [94, 8], [94, 92], [6, 92]]
  }
  function pointInPoly(p, poly) {
    let inside = false
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const [xa, ya] = poly[a], [xb, yb] = poly[b]
      if ((ya > p[1]) !== (yb > p[1]) && p[0] < (xb - xa) * (p[1] - ya) / (yb - ya) + xa) inside = !inside
    }
    return inside
  }
  let lastTrajWarns = []
  function renderTrajOverlay() {
    const zoom = $('stagePreviewZoneZoom')
    const bar = $('trajBar'), summary = $('trajSummary')
    if (zoom) zoom.querySelectorAll('.traj-svg, .traj-mark').forEach(e => e.remove())
    const hasAny = slots.some(sl => sl.blocks.some(b => !b.isTransit && danceTrajOf(b)))
    trajAny.value = hasAny
    if (bar) bar.style.display = hasAny ? '' : 'none'
    if (summary) summary.innerHTML = ''
    if (!zoom || !hasAny || !showDanceTraj.value) return
    const poly = zonePolygonPct()
    const lines = [], marks = [], warns = []
    slots.forEach((sl, i) => {
      sl.blocks.forEach(b => {
        if (b.isTransit) return
        const tr = danceTrajOf(b)
        if (!tr) return
        const st = Number(b.start) || 0, dur = blockDur(b), N = Math.max(8, Math.ceil(dur * 4))
        const pts = []
        for (let n = 0; n <= N; n++) { const p = positionsAtTime(st + dur * n / N)[i]; pts.push([p[0], p[1]]) }
        let run = [pts[0]], runOut = !pointInPoly(pts[0], poly), outFrom = null, outTo = null
        const flush = () => { if (run.length > 1) lines.push({ i, pts: run.slice(), out: runOut }) }
        for (let n = 1; n < pts.length; n++) {
          const o = !pointInPoly(pts[n], poly)
          const tNow = st + dur * n / N
          if (o) { if (outFrom == null) { outFrom = tNow; marks.push({ i, x: pts[n][0], y: pts[n][1] }) } outTo = tNow }
          if (o !== runOut) { flush(); run = [pts[n - 1], pts[n]]; runOut = o } else run.push(pts[n])
        }
        flush()
        if (outFrom != null) warns.push(`${sl.n} 在「${b.name}」第 ${(outFrom - st).toFixed(0)}~${(outTo - st).toFixed(0)} 秒走出表演区`)
      })
    })
    const NS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('class', 'traj-svg'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none')
    lines.forEach(l => {
      const pl = document.createElementNS(NS, 'polyline')
      pl.setAttribute('points', l.pts.map(p => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' '))
      pl.setAttribute('fill', 'none'); pl.setAttribute('vector-effect', 'non-scaling-stroke')
      pl.setAttribute('stroke', l.out ? '#ef4444' : robotColor(l.i))
      pl.setAttribute('stroke-width', l.out ? '3' : '2'); pl.setAttribute('stroke-dasharray', l.out ? '' : '5 4')
      pl.setAttribute('stroke-linecap', 'round'); pl.setAttribute('stroke-linejoin', 'round'); pl.setAttribute('opacity', '.9')
      svg.appendChild(pl)
    })
    zoom.appendChild(svg)
    marks.forEach(m => {
      const d = document.createElement('div')
      d.className = 'traj-mark'; d.textContent = '!'
      d.style.left = m.x + '%'; d.style.top = m.y + '%'
      d.title = slots[m.i].n + ' 从这里走出表演区'
      zoom.appendChild(d)
    })
    requestAnimationFrame(fitPreviewMap)
    lastTrajWarns = warns.slice()
    if (summary) summary.innerHTML = warns.length ? warns.map(w => '<span class="traj-warn">⚠ ' + w + '</span>').join('') : '<span class="traj-ok">舞蹈全程都在表演区内</span>'
  }
  watch(showDanceTraj, () => renderTrajOverlay())
  // ---- 节目空间需求自动计算 ----
  function modelHeightM(model) {
    const m = ROBOT_MODELS[model]
    const mt = m && /身高约(\d+)cm/.exec(m.note || '')
    return mt ? Number(mt[1]) / 100 : 1.3
  }
  let spaceTimer = null
  function scheduleSpaceCalc() {
    clearTimeout(spaceTimer)
    spaceTimer = setTimeout(recomputeSpace, 80)
  }
  function recomputeSpace() {
    if (!slots.length) return
    const T = totalTrackDur(), L = stageMeters.value.length, Wm = stageMeters.value.width
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    const N = Math.max(12, Math.min(240, Math.ceil(T * 2)))
    for (let n = 0; n <= N; n++) {
      positionsAtTime(T * n / N).forEach(p => {
        const mx = p[0] / 100 * L, my = p[1] / 100 * Wm
        x0 = Math.min(x0, mx); x1 = Math.max(x1, mx); y0 = Math.min(y0, my); y1 = Math.max(y1, my)
      })
    }
    if (!isFinite(x0)) return
    const pad = 0.5
    const r1 = v => Math.round(v * 10) / 10
    const height = Math.max(...slots.map(sl => modelHeightM(sl.model))) + 1
    const next = { length: r1(Math.max(2, x1 - x0 + 2 * pad)), width: r1(Math.max(2, y1 - y0 + 2 * pad)), height: r1(height), status: 'auto' }
    const cur = autoSpace.value
    if (!cur || cur.length !== next.length || cur.width !== next.width || cur.height !== next.height) autoSpace.value = next
  }
  function renderStageDots() {
    if (cueTimelineRAF != null) pauseCueTimeline()
    cueTimelineMapPreview = false
    scheduleSpaceCalc()
    resetNavCache()
    formationCues.forEach((cue, index) => initializeEditablePaths(cue, index))
    syncDownstreamPaths()
    clearLiveTrails()
    cueAnchorShown.value = activeCueIdx > 0
    refreshCueStartInfo()
    livePositions = null
    const pv = previewStageEl()
    if (pv) buildDots(pv, formation.positions)
    const targets = [$('modalStageZoneZoom')].filter(Boolean)
    targets.forEach(target => {
      // 自定义路径的连线/途经点手柄每次都先清掉，是否重画取决于下面具体分支——开场队形/预览
      // 合并态都不该留着上一次编辑态的路径痕迹。
      target.querySelectorAll('.cue-path-svg, .cue-timeline-paths, .path-waypoint, .path-curve-handle, .path-arrow, .path-wp-heading, .traj-edit-svg, .traj-edit-mark').forEach(el => el.remove())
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
    redrawEditTraj()
    renderTrajOverlay()
  }
  // ---- 自定义路径的分段：每段是"上一点 → 下一点"，可以是直线或弧线（二次贝塞尔，拖段中间的
  // 小圆点就能拉弯，双击小圆点恢复直线）；每段再单独定一个走位朝向：跟随路径（身体朝着线的切线
  // 方向，走弧线时边走边转）或固定朝向（整段身体不转，直接保持终点朝向横着/斜着走）。
  // cue.curves[i][k]：第 k 段的控制点 [x,y]，null＝直线；cue.headings[i][k]：{ mode }。
  function clearPathMeta(cue, i) {
    delete cue.paths[i]
    if (cue.curves) delete cue.curves[i]
    if (cue.headings) delete cue.headings[i]
    if (cue.pathBase) delete cue.pathBase[i]
    if (cue.pathStale) delete cue.pathStale[i]
  }
  // 自定义路径的起点＝上一个节点结束时的站位，是实时取的。前面的节点改了站位，后面节点的起点就跟着挪，
  // 但用户加的途经点/弧线控制点是钉在地图上的——不处理的话第一段会被拉得很别扭。这里记住"画路径时的
  // 起点"（cue.pathBase[i]），发现起点变了就让路径跟着变形：起点挪多少，途经点按"离起点越近挪得越多"
  // 的比例一起平移（终点附近基本不动），然后给这条路径打上"需复核"标记（cue.pathStale[i]）。
  function syncDownstreamPaths() {
    formationCues.forEach((cue, k) => {
      if (k === 0 || !cue.paths) return
      const prev = cuePrevPositions(k)
      Object.keys(cue.paths).forEach(key => {
        const i = +key, wps = cue.paths[i]
        if (!wps) return
        const st = prev[i] || [50, 50]
        cue.pathBase = cue.pathBase || {}
        const b = cue.pathBase[i]
        if (!b) { cue.pathBase[i] = [st[0], st[1]]; return }
        const dx = st[0] - b[0], dy = st[1] - b[1]
        if (Math.hypot(dx, dy) < 0.05) return
        const n = wps.length
        cue.paths[i] = wps.map((w, j) => {
          const f = 1 - (j + 1) / (n + 1)
          return w[2] != null ? [w[0] + dx * f, w[1] + dy * f, w[2]] : [w[0] + dx * f, w[1] + dy * f]
        })
        const cv = cue.curves && cue.curves[i]
        if (cv) cue.curves[i] = cv.map((c, s2) => {
          if (!c) return c
          const f = 1 - (s2 + 0.5) / (n + 1)
          return [c[0] + dx * f, c[1] + dy * f]
        })
        cue.pathBase[i] = [st[0], st[1]]
        cue.pathStale = cue.pathStale || {}
        cue.pathStale[i] = true
      })
    })
  }
  // 用户手动动过这条路径（拖途经点/弧度/朝向、加删途经点、切模式）或者点了"没问题"＝已经复核过
  function markPathReviewed(cue, i) {
    if (cue && cue.pathStale) delete cue.pathStale[i]
  }
  function cueHasStale(cue) {
    return !!(cue && cue.pathStale && Object.keys(cue.pathStale).some(i => cue.pathStale[i] && cue.paths[i]))
  }
  // 变形后是否有一段跑出了表演区（更醒目地提示）
  function pathOutOfZone(cue, i) {
    const container = $('modalStageZoneZoom')
    if (!container) return false
    const pts = pathPointsOf(cue, i, cuePrevPositions(formationCues.indexOf(cue)))
    for (let k = 0; k < pts.length - 1; k++) {
      const c = segCtrl(cue, i, k, pts)
      for (let q = 1; q < 12; q++) if (!insideZone(segPoint(pts[k], pts[k + 1], c, q / 12), container, [0, 0])) return true
    }
    return false
  }
  function ensurePathMeta(cue, i) {
    const n = (cue.paths[i] || []).length + 1
    cue.curves = cue.curves || {}
    cue.headings = cue.headings || {}
    const c = cue.curves[i] = cue.curves[i] || []
    const h = cue.headings[i] = cue.headings[i] || []
    while (c.length < n) c.push(null)
    while (h.length < n) h.push({ mode: 'follow', deg: DEFAULT_FACING })
    // 兼容旧版“固定朝向”数据：旧逻辑等同于保持终点朝向。
    h.forEach(x => { if (x && x.mode === 'fixed') x.mode = 'fixed-end' })
    c.length = n; h.length = n
    return { c, h }
  }
  function pathPointsOf(cue, i, prev) {
    return [prev[i] || [50, 50], ...(cue.paths[i] || []), cueTarget(cue, i) || [50, 50]]
  }
  function segCtrl(cue, i, k, pts) {
    const c = cue.curves && cue.curves[i] && cue.curves[i][k]
    return c || [(pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2]
  }
  function segPoint(a, b, c, t) {
    const u = 1 - t
    return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]
  }
  // 坐标是容器的百分比，宽高不一定相等——算朝向角度时要按容器实际宽高比换算回屏幕方向，
  // 跟机器人点上"拖小三角改面向"那套角度（0°朝上、顺时针）保持一致。
  function containerAspect(container) {
    const r = container && container.getBoundingClientRect()
    return r && r.height ? r.width / r.height : 1
  }
  function dirDeg(p, q, aspect) {
    let d = Math.atan2((q[0] - p[0]) * aspect, -(q[1] - p[1])) * 180 / Math.PI
    return d < 0 ? d + 360 : d
  }
  // 第 k 段在 t 处的行进方向（纯几何切线，跟模式无关）
  function segTangent(cue, i, k, t, pts, aspect) {
    const c = segCtrl(cue, i, k, pts)
    return dirDeg(segPoint(pts[k], pts[k + 1], c, Math.max(0, t - 0.02)), segPoint(pts[k], pts[k + 1], c, Math.min(1, t + 0.02)), aspect)
  }
  // 路线上第 n 个点的朝向：终点＝机器人站位的朝向；途经点＝用户拖过就用指定的角度（cue.paths[i][wi][2]），
  // 没指定过就默认跟随路径＝经过这个点时的行进方向。
  function pointFacing(cue, i, pts, n, aspect) {
    const p = pts[n]
    if (n === pts.length - 1) return p[2] == null ? DEFAULT_FACING : p[2]
    if (p && p[2] != null) return p[2]
    // 默认＝经过这个点时的走向：进来那段末端和出去那段开头的方向取平均（拐角处取角平分线），
    // 这样不管调前一段还是后一段的弧度，途经点的默认朝向都会跟着变。
    const a = segTangent(cue, i, n - 1, 1, pts, aspect) * Math.PI / 180
    const b = segTangent(cue, i, n, 0, pts, aspect) * Math.PI / 180
    const d = Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b)) * 180 / Math.PI
    return d < 0 ? d + 360 : d
  }
  function segHeading(cue, i, k, t, pts, aspect) {
    const h = cue.headings && cue.headings[i] && cue.headings[i][k]
    if (h && (h.mode === 'fixed-end' || h.mode === 'fixed')) return pointFacing(cue, i, pts, k + 1, aspect)
    if (h && h.mode === 'fixed-start') return pointFacing(cue, i, pts, k, aspect)
    // 跟随路径：路上沿走向；快到一个用户指定了朝向的途经点时，最后一小截转向那个朝向
    const nxt = pts[k + 1]
    if (k + 1 < pts.length - 1 && nxt[2] != null && t >= 0.999) return nxt[2]
    return segTangent(cue, i, k, t, pts, aspect)
  }
  // 整条路径按段采样成密集折线（每段 16 份），附带每个采样点的朝向——预览动画、时间轴走位、
  // 缩略图都用这一份，弧线和直线走起来都一致。
  function samplePath(cue, i, prev, aspect) {
    const pts = pathPointsOf(cue, i, prev)
    const out = [{ x: pts[0][0], y: pts[0][1], h: segHeading(cue, i, 0, 0, pts, aspect) }]
    for (let k = 0; k < pts.length - 1; k++) {
      const c = segCtrl(cue, i, k, pts)
      for (let q = 1; q <= 16; q++) {
        const t = q / 16, pt = segPoint(pts[k], pts[k + 1], c, t)
        out.push({ x: pt[0], y: pt[1], h: segHeading(cue, i, k, t, pts, aspect) })
      }
    }
    return out
  }
  // 单独一段的 d（每段一条 path，才能按段画实线/虚线）
  function segD(cue, i, k, pts) {
    const c = cue.curves && cue.curves[i] && cue.curves[i][k], b = pts[k + 1]
    return 'M' + pts[k][0] + ' ' + pts[k][1] + (c ? ' Q' + c[0] + ' ' + c[1] + ' ' + b[0] + ' ' + b[1] : ' L' + b[0] + ' ' + b[1])
  }
  function pathD(cue, i, prev) {
    const pts = pathPointsOf(cue, i, prev)
    let d = 'M' + pts[0][0] + ' ' + pts[0][1]
    for (let k = 0; k < pts.length - 1; k++) {
      const c = cue.curves && cue.curves[i] && cue.curves[i][k]
      d += c ? ' Q' + c[0] + ' ' + c[1] + ' ' + pts[k + 1][0] + ' ' + pts[k + 1][1] : ' L' + pts[k + 1][0] + ' ' + pts[k + 1][1]
    }
    return d
  }
  // 拖动途经点 / 弯曲手柄 / 改朝向时只就地更新线、手柄和朝向小三角，不整块重画（重画会把正在拖的
  // 元素换掉，拖拽就断了）。
  // 一段路线在屏幕上的大致长度（像素），用折线 a→控制点→b 近似；用来判断这段够不够长放手柄。
  function segScreenLen(container, cue, i, k, pts) {
    const r = container.getBoundingClientRect(), c = segCtrl(cue, i, k, pts)
    if (!r.width || !r.height) return Infinity // 容器还没布局好量不到，先当够长，别把手柄全藏了
    let len = 0, last = pts[k]
    for (let q = 1; q <= 8; q++) {
      const p = segPoint(pts[k], pts[k + 1], c, q / 8)
      len += Math.hypot((p[0] - last[0]) * r.width / 100, (p[1] - last[1]) * r.height / 100); last = p
    }
    return len
  }
  function placeCurveHandle(hd, container, cue, i, k, pts) {
    const m = segPoint(pts[k], pts[k + 1], segCtrl(cue, i, k, pts), 0.5)
    hd.style.left = m[0] + '%'; hd.style.top = m[1] + '%'
    hd.classList.toggle('curved', !!(cue.curves[i] && cue.curves[i][k]))
    // 手柄在段中点，只要不压到两端的点就能放：端点是机器人圆点（起点/终点）就让出圆点半径，
    // 是途经点就只让出途经点小圈的半径——途经点之间的短段也能拉弧线，不再一刀切按机器人圆点算。
    const dot = container.querySelector('.robot-dot:not(.ghost)')
    const robotR = dot ? dot.getBoundingClientRect().width / 2 : 12
    const WP_R = 5, GAP = 5
    const endR = Math.max(k === 0 ? robotR : WP_R, k + 1 === pts.length - 1 ? robotR : WP_R)
    hd.classList.toggle('too-short', segScreenLen(container, cue, i, k, pts) / 2 < endR + GAP)
  }
  // 线上的方向箭头：整条路线按屏幕像素长度采样，两端各让出一个圆点半径（别压在机器人点上），
  // 每一段路上均匀放两个 ∨ 形折线箭头（1/3、2/3 处）；离圆点太近的不放。箭头指的是路上机器人的朝向。
  // 途经点圈外的朝向箭头：默认跟随路径（经过时的走向），用户拖过就是指定的角度——跟这段是
  // "跟随路径"还是"固定朝向"无关，那个只决定路上怎么朝。
  function wpFacingDeg(cue, i, wi, pts, aspect) {
    return pointFacing(cue, i, pts, wi + 1, aspect)
  }
  function bindWpRotate(grip, handle, container, cue, i, wi, prev) {
    let rotating = false
    grip.addEventListener('pointerdown', (e) => { rotating = true; grip.setPointerCapture(e.pointerId); e.stopPropagation() })
    grip.addEventListener('pointermove', (e) => {
      if (!rotating) return
      const hr = handle.getBoundingClientRect()
      let deg = Math.atan2(e.clientX - (hr.left + hr.width / 2), -(e.clientY - (hr.top + hr.height / 2))) * 180 / Math.PI
      deg = (Math.round(deg / 5) * 5 + 360) % 360
      const wp = cue.paths[i][wi]
      cue.paths[i][wi] = [wp[0], wp[1], deg]
      refreshPathVisual(container, cue, i, prev)
      e.stopPropagation()
    })
    grip.addEventListener('pointerup', (e) => {
      if (!rotating) return
      rotating = false
      try { grip.releasePointerCapture(e.pointerId) } catch (_) {}
      markPathReviewed(cue, i)
      renderPathPanel() // 面板里"保持途经点 N 的朝向（xx°）"跟着更新
      e.stopPropagation()
    })
    // 双击箭头：清掉手动指定的角度，回到默认（跟随路径＝经过时的走向）
    grip.addEventListener('dblclick', (e) => {
      e.stopPropagation()
      const wp = cue.paths[i][wi]
      cue.paths[i][wi] = [wp[0], wp[1]]
      refreshPathVisual(container, cue, i, prev)
      renderPathPanel()
    })
  }
  function buildPathArrows(container, cue, i, pts) {
    container.querySelectorAll('.path-arrow[data-robot="' + i + '"]').forEach(el => el.remove())
    const r = container.getBoundingClientRect()
    if (!r.width || !r.height) return
    const samples = [] // [xPct, yPct, xPx, yPx, seg, t]
    for (let k = 0; k < pts.length - 1; k++) {
      const c = segCtrl(cue, i, k, pts)
      for (let q = k ? 1 : 0; q <= 24; q++) {
        const p = segPoint(pts[k], pts[k + 1], c, q / 24)
        samples.push([p[0], p[1], p[0] * r.width / 100, p[1] * r.height / 100, k, q / 24])
      }
    }
    const cum = [0]
    for (let n = 1; n < samples.length; n++) cum.push(cum[n - 1] + Math.hypot(samples[n][2] - samples[n - 1][2], samples[n][3] - samples[n - 1][3]))
    const total = cum[cum.length - 1]
    const dot = container.querySelector('.robot-dot:not(.ghost)')
    const keep = (dot ? dot.getBoundingClientRect().width / 2 : 12) + 8
    // 每一段（起点→途经点→…→终点之间的每一截）上均匀放两个：这段长度的 1/3、2/3 处；
    // 离机器人圆点太近（段很短时）的那个就不放，免得压在圆点上。
    const segRange = []
    samples.forEach((sm, n) => {
      const k = sm[4]
      if (!segRange[k]) segRange[k] = [n ? cum[n - 1] : 0, cum[n]]
      segRange[k][1] = cum[n]
    })
    const spots = []
    segRange.forEach(([a0, a1]) => { const L = a1 - a0; spots.push(a0 + L / 3, a0 + L * 2 / 3) })
    for (let at of spots) {
      if (at < keep || at > total - keep) continue
      let n = 1
      while (n < samples.length - 1 && cum[n] < at) n++
      const a = samples[n - 1], b = samples[n], f = (at - cum[n - 1]) / ((cum[n] - cum[n - 1]) || 1)
      const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f
      // 箭头画的是"路上机器人朝哪"：跟随路径＝沿线的走向；固定朝向＝整段都指向保持的那个朝向。
      // 所以切换跟随路径/固定朝向，线上的箭头会跟着变。
      const t = b[4] === a[4] ? a[5] + (b[5] - a[5]) * f : b[5] * f
      const deg = segHeading(cue, i, b[4], Math.min(0.99, t), pts, containerAspect(container))
      const el = document.createElement('div')
      el.className = 'path-arrow'
      el.setAttribute('data-robot', i)
      el.style.left = x + '%'; el.style.top = y + '%'
      el.style.transform = 'translate(-50%,-50%) rotate(' + deg + 'deg)'
      el.innerHTML = `<svg viewBox="0 0 12 12" width="10" height="10"><path d="M3.4 7.6 L6 5 L8.6 7.6" fill="none" stroke="${robotColor(i)}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      container.appendChild(el)
    }
  }
  function refreshPathVisual(container, cue, i, prev) {
    const d = pathD(cue, i, prev)
    const pts = pathPointsOf(cue, i, prev), aspect = containerAspect(container)
    container.querySelectorAll('.cue-path-svg path.path-hit[data-robot="' + i + '"]').forEach(el => el.setAttribute('d', d))
    container.querySelectorAll('.cue-path-svg path.path-seg-line[data-robot="' + i + '"]').forEach(el => el.setAttribute('d', segD(cue, i, +el.getAttribute('data-seg'), pts)))
    container.querySelectorAll('.path-curve-handle[data-robot="' + i + '"]').forEach(hd => {
      placeCurveHandle(hd, container, cue, i, +hd.getAttribute('data-seg'), pts)
    })
    buildPathArrows(container, cue, i, pts)
    container.querySelectorAll('.path-wp-heading[data-robot="' + i + '"]').forEach(wa => {
      const w = +wa.getAttribute('data-wp'), wp = pts[w + 1]
      wa.style.left = wp[0] + '%'; wa.style.top = wp[1] + '%'
      wa.style.transform = 'translate(-50%,-50%) rotate(' + wpFacingDeg(cue, i, w, pts, aspect) + 'deg)'
    })
    redrawEditTraj() // 路径改了，自动导航和自定义路径一起重新检查碰撞

  }
  // 所有参与走位的机器人使用同一套路径连线和编辑手柄。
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
    const aspect = containerAspect(container)
    withPath.forEach(i => {
      ensurePathMeta(cue, i)
      const pts = pathPointsOf(cue, i, prev)
      const d = pathD(cue, i, prev)
      for (let k = 0; k < pts.length - 1; k++) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        line.setAttribute('class', 'path-seg-line')
        line.style.setProperty('--robot-color', robotColor(i))
        line.setAttribute('data-robot', i); line.setAttribute('data-seg', k)
        line.setAttribute('d', segD(cue, i, k, pts))
        line.setAttribute('fill', 'none')
        line.setAttribute('stroke', robotColor(i)) // 自定义路径跟这台机器人的轨道主题色一致
        line.setAttribute('stroke-linecap', 'round')
        line.setAttribute('vector-effect', 'non-scaling-stroke')
        line.style.strokeWidth = '1.5px'
        line.setAttribute('stroke-opacity', '.7')
        line.style.pointerEvents = 'none'
        svg.appendChild(line)
      }
      // 可见的线画得细，但太细的话鼠标很难精准点中——叠一条透明、粗得多的"命中线"专门接点击，
      // 点线就在那个位置加一个途经点。
      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      hit.setAttribute('class', 'path-hit')
      hit.setAttribute('data-robot', i)
      hit.setAttribute('d', d)
      hit.setAttribute('fill', 'none')
      hit.setAttribute('stroke', 'transparent')
      hit.setAttribute('stroke-width', '6')
      hit.style.pointerEvents = 'stroke'
      hit.style.cursor = 'copy'
      // 左击路径线添加途经点；右击已有途经点删除。
      hit.addEventListener('click', (e) => insertWaypointFromClick(e, container, cue, i, prev))
      // 弯曲手柄平时不显示（免得跟箭头、圆点挤在一起），鼠标移到这条线上才浮出来。
      let hideTimer = null
      const showHandles = on => container.querySelectorAll('.path-curve-handle[data-robot="' + i + '"]').forEach(h => h.classList.toggle('show', on))
      hit.addEventListener('mouseenter', () => { clearTimeout(hideTimer); showHandles(true) })
      hit.addEventListener('mouseleave', () => { hideTimer = setTimeout(() => showHandles(false), 700) })
      svg.appendChild(hit)
      for (let k = 0; k < pts.length - 1; k++) {
        // 弯曲手柄＋方向：段中间一个小圆，里面的箭头指这段的走向（跟随路径蓝 / 固定朝向橙），
        // 拖动把直线拉成弧线，双击恢复直线。
        const hd = document.createElement('div')
        hd.className = 'path-curve-handle'
        hd.style.setProperty('--robot-color', robotColor(i))
        hd.setAttribute('data-robot', i); hd.setAttribute('data-seg', k)
        hd.title = '拖动把这段拉成弧线；双击恢复直线'
        container.appendChild(hd)
        placeCurveHandle(hd, container, cue, i, k, pts)
        bindCurveDrag(hd, container, cue, i, k, prev)
      }
      buildPathArrows(container, cue, i, pts)
      cue.paths[i].forEach((wp, wi) => {
        const handle = document.createElement('div')
        handle.className = 'path-waypoint'
        handle.style.setProperty('--robot-color', robotColor(i))
        handle.setAttribute('data-robot', i); handle.setAttribute('data-wp', wi)
        handle.style.left = wp[0] + '%'
        handle.style.top = wp[1] + '%'
        handle.title = '拖拽调整途经点；右键删除这个途经点'
        container.appendChild(handle)
        const wpArrow = document.createElement('div')
        wpArrow.className = 'path-wp-heading'
        wpArrow.style.setProperty('--robot-color', robotColor(i))
        wpArrow.setAttribute('data-robot', i); wpArrow.setAttribute('data-wp', wi)
        wpArrow.style.left = wp[0] + '%'; wpArrow.style.top = wp[1] + '%'
        wpArrow.style.transform = 'translate(-50%,-50%) rotate(' + wpFacingDeg(cue, i, wi, pts, aspect) + 'deg)'
        // 圈外贴一个小箭头（跟机器人点上的朝向箭头同一个形状），箭头本身就是旋转把手。
        wpArrow.innerHTML = '<i class="wp-arrow-grip" title="途经点朝向：默认跟随路径；拖动可单独指定，双击恢复默认"></i>'
        container.appendChild(wpArrow)
        bindWpRotate(wpArrow.querySelector('.wp-arrow-grip'), handle, container, cue, i, wi, prev)
        bindWaypointDrag(handle, container, cue, i, wi, prev)
        handle.addEventListener('contextmenu', (e) => {
          e.preventDefault()
          // 删掉一个途经点＝它前后两段合并成一段：合并后先按直线，朝向沿用前一段的设置。
          ensurePathMeta(cue, i)
          cue.paths[i].splice(wi, 1)
          markPathReviewed(cue, i)
          cue.curves[i].splice(wi, 2, null)
          cue.headings[i].splice(wi, 2, cue.headings[i][wi])
          renderStageDots(); renderPathPanel()
        })
      })
    })
  }
  function updatePolylinePoints(container, cue, i, prev) {
    refreshPathVisual(container, cue, i, prev)
  }
  // 点连线插入途经点：算一下点在哪一段上离得最近，就近插进那一段中间——跟着视觉直觉走，
  // 点在起点附近就插在最前面，点在快到终点的地方就插在最后面。
  function insertWaypointFromClick(e, container, cue, i, prev) {
    e.stopPropagation()
    const rect = container.getBoundingClientRect()
    const [px, py] = clampToZone([(e.clientX - rect.left) / rect.width * 100, (e.clientY - rect.top) / rect.height * 100], container)
    ensurePathMeta(cue, i)
    const pts = pathPointsOf(cue, i, prev)
    let bestSeg = 0, bestDist = Infinity
    for (let k = 0; k < pts.length - 1; k++) {
      const c = segCtrl(cue, i, k, pts)
      for (let q = 0; q <= 20; q++) {
        const sp = segPoint(pts[k], pts[k + 1], c, q / 20)
        const d = Math.hypot(sp[0] - px, sp[1] - py)
        if (d < bestDist) { bestDist = d; bestSeg = k }
      }
    }
    // 在第 bestSeg 段中间加点＝这段拆成两段：先都按直线，朝向两段都沿用原来这段的设置。
    cue.paths[i].splice(bestSeg, 0, [px, py])
    markPathReviewed(cue, i)
    const h0 = cue.headings[i][bestSeg]
    cue.curves[i].splice(bestSeg, 1, null, null)
    cue.headings[i].splice(bestSeg, 1, { ...h0 }, { ...h0 })
    renderStageDots()
    renderPathPanel()
  }
  function bindCurveDrag(hd, container, cue, i, k, prev) {
    let dragging = false
    hd.addEventListener('pointerdown', (e) => { dragging = true; hd.setPointerCapture(e.pointerId); e.stopPropagation() })
    hd.addEventListener('pointermove', (e) => {
      if (!dragging) return
      const rect = container.getBoundingClientRect()
      const px = (e.clientX - rect.left) / rect.width * 100, py = (e.clientY - rect.top) / rect.height * 100
      const pts = pathPointsOf(cue, i, prev), a = pts[k], b = pts[k + 1]
      // 让弧线正好经过手指的位置：段中点（t=0.5）落在 p 上，反推二次贝塞尔的控制点。
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], want = [2 * px - mid[0], 2 * py - mid[1]]
      // 弧线只管线本身别出界（余量取圆点的一半），不然起终点贴边的机器人就完全拉不出弧线了。
      const pad = zonePad(container).map(v => v / 2)
      const arcInside = c => { if (!cueLimitToPerformance.value) return true; for (let q = 1; q < 16; q++) { if (!insideZone(segPoint(a, b, c, q / 16), container, pad)) return false } return true }
      // 弧线鼓出表演区：在"直线"和"想要的弧度"之间二分，取不出界的最大弧度。
      let lo = 0, hi = 1
      if (arcInside(want)) lo = 1
      else for (let n = 0; n < 10; n++) { const m = (lo + hi) / 2; if (arcInside([mid[0] + (want[0] - mid[0]) * m, mid[1] + (want[1] - mid[1]) * m])) lo = m; else hi = m }
      cue.curves[i][k] = lo < 0.02 ? null : [mid[0] + (want[0] - mid[0]) * lo, mid[1] + (want[1] - mid[1]) * lo]
      refreshPathVisual(container, cue, i, prev)
      e.stopPropagation()
    })
    hd.addEventListener('pointerup', (e) => {
      if (dragging && cue.pathStale && cue.pathStale[i]) { markPathReviewed(cue, i); renderPathPanel() }
      dragging = false; try { hd.releasePointerCapture(e.pointerId) } catch (_) {} e.stopPropagation()
    })
    hd.addEventListener('dblclick', (e) => {
      e.stopPropagation()
      cue.curves[i][k] = null
      refreshPathVisual(container, cue, i, prev)
    })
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
      const [px, py] = clampToZone([(e.clientX - rect.left) / rect.width * 100, (e.clientY - rect.top) / rect.height * 100], container)
      handle.style.left = px + '%'; handle.style.top = py + '%'
      const old = cue.paths[i][wi]
      cue.paths[i][wi] = old && old[2] != null ? [px, py, old[2]] : [px, py]
      updatePolylinePoints(container, cue, i, prev)
      e.stopPropagation()
    })
    handle.addEventListener('pointerup', (e) => {
      if (!dragging) return
      dragging = false
      try { handle.releasePointerCapture(e.pointerId) } catch (_) {}
      markPathReviewed(cue, i)
      renderStageDots(); renderPathPanel()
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
  // inset：视口里被悬浮控件盖住的上/下边（像素）——适配时把内容摆进剩下的可见区域里，不被盖住。
  function computeFit(vp, rectPx, pad, inset) {
    const vw = vp.clientWidth || 1, vh0 = vp.clientHeight || 1
    let top = (inset && inset.top) || 0, bottom = (inset && inset.bottom) || 0
    if (vh0 - top - bottom < 80) { top = 0; bottom = 0 } // 视口太矮就不留了，免得内容缩没
    const vh = vh0 - top - bottom
    const rw = rectPx.x1 - rectPx.x0, rh = rectPx.y1 - rectPx.y0
    const s = Math.min(vw / rw, vh / rh) * (pad || 1)
    const cx = (rectPx.x0 + rectPx.x1) / 2, cy = (rectPx.y0 + rectPx.y1) / 2
    return { s, tx: vw / 2 - s * cx, ty: top + vh / 2 - s * cy }
  }
  // 预览屏幕上悬浮着播放条（底部）和"显示舞蹈全程轨迹"提示条（顶部），俯视图要躲开它们，
  // 不然场地的上下边会被盖住看不全。
  function previewInsets(vp) {
    const r = vp.getBoundingClientRect()
    const scrub = $('programScrub'), bar = $('trajBar')
    const bottom = scrub && scrub.offsetParent ? Math.max(0, r.bottom - scrub.getBoundingClientRect().top + 6) : 0
    const top = bar && bar.offsetParent ? Math.max(0, bar.getBoundingClientRect().bottom - r.top + 6) : 0
    return { top, bottom }
  }
  function setWorldCam(worldEl, cam) {
    worldEl.style.transform = 'matrix(' + cam.s + ',0,0,' + cam.s + ',' + cam.tx + ',' + cam.ty + ')'
    worldEl.style.setProperty('--map-camera-scale', String(cam.s))
  }
  // 「队形俯视图」预览用的迷你地图是只读的，固定按舞台适配即可，不需要相机状态/交互——但它平时
  // 被藏在别的预览标签背后（display:none），这时量出来的宽高是 0，所以每次它实际显示出来
  // （layoutPreviews 切换的时候）都要重新适配一次，隐藏状态下用 offsetParent 判断直接跳过。
  function fitPreviewMap() {
    const vp = $('stagePreviewViewport')
    if (!vp || !vp.offsetParent) return
    setWorldCam($('stagePreviewWorld'), computeFit(vp, currentStageRectPx(), 0.96, previewInsets(vp)))
  }

  // 缩放/平移这套相机逻辑跟具体是哪张地图无关，抽成工厂函数——舞台编排①和进退场编排③各自
  // 一份相机状态（互不影响彼此的缩放/平移），但代码只写一份。
  function createMapCamera(viewportEl, worldEl, { fitRect = currentStageRectPx, insets = () => undefined } = {}) {
    let scale = 1, tx = 0, ty = 0
    let userAdjusted = false
    function apply(cam) { scale = cam.s; tx = cam.tx; ty = cam.ty; setWorldCam(worldEl, cam) }
    function focusStage() { userAdjusted = false; apply(computeFit(viewportEl, fitRect(), 0.92, insets())) }
    // "查看全景"本来是给无地图占位状态用的——舞台之外还有看台/检票区两块真实存在于 1200×750
    // 世界画布里的内容，缩小才能看到。绑了地图之后，整张场地图（表演/观看/保障/入口检票……）
    // 已经全部画在同一张图里、塞进舞台这一个框，世界画布里再没有别的内容——这时候还照旧缩到
    // 整个世界画布大小，只会让地图在框里显得更小、周围一圈全是空白世界背景，没有任何实际意义。
    // 绑了地图就跟"聚焦表演区"用同一个目标框（只是留白稍微松一点），没绑地图才退回原来的行为。
    function focusAll() { userAdjusted = true; apply(computeFit(viewportEl, boundMap.value ? fitRect() : WORLD_RECT_PX, 0.96, insets())) }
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
      if (e.target.closest('.robot-dot') || e.target.closest('.map-zoom-btn') || e.target.closest('.access-exit-marker') || e.target.closest('.cue-path-svg') || e.target.closest('.path-waypoint') || e.target.closest('.wp-arrow-grip') || e.target.closest('.path-curve-handle')) return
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
  let selectedAccessFlag = null
  let previousAccessSignature = null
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
  function accessFitRect() {
    const rect = currentStageRectPx()
    if (accessMode !== 'exit' || !slots.length) return rect
    const points = slots.map((s, i) => s.exitPoint || defaultExitPointFor(i))
    return {
      x0: Math.min(rect.x0, ...points.map(p => p.x - 25)), x1: Math.max(rect.x1, ...points.map(p => p.x + 25)),
      y0: Math.min(rect.y0, ...points.map(p => p.y - 25)), y1: Math.max(rect.y1, ...points.map(p => p.y + 25)),
    }
  }
  const accessCam = createMapCamera($('accessViewport'), $('accessWorld'), {
    fitRect: accessFitRect,
    insets: () => accessMode === 'exit' ? { bottom:44 } : undefined,
  })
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
    $('accessFlowTitle').textContent = accessMode === 'enter' ? '进场任务流编排' : '退场任务流编排'
    renderChainList(instrList)
  }
  // ---- 每个机器人的任务链默认带一个"导航模块"（目的地跟着入场/退场模式和地图上的点位走，内容只读），
  // 导航模块本身也是链里普通的一项：可以删掉，删了还能从"＋"里加回来（每条链最多一个）；
  // 左右两边都能插"动作模块/操控指令/等待/语音播报"。模块存在 slots[i].chainEnter / chainExit 里
  // （入场退场分开存，互不影响），切模式或重新生成都不会动到用户已经排好的模块。
  const NAV_MODULE = { label: '导航模块' }
  const MODULE_TYPES = {
    action: { label: '动作模块' },
    command: { label: '操控指令' },
    wait: { label: '等待' },
    voice: { label: '语音播报' },
  }
  // "动作模块"是从动作库里挑一段编排好的复杂动作序列；"操控指令"是更简单的系统级单点指令
  // （下蹲/站立这类姿态切换，充电这类设备状态切换），两者数据来源不同，分成两个模块类型。
  const COMMAND_OPTIONS = ['下蹲', '站立', '充电', '待机', '关机']
  function getChain(s, mode = accessMode) {
    const key = mode === 'enter' ? 'chainEnter' : 'chainExit'
    if (!s[key]) s[key] = []
    // 第一次打开：默认放好导航模块（旧数据里导航是隐含在最前面的，这里一并补上）
    if (!s[key + 'Init']) {
      if (!chainHasNav(s[key])) s[key].unshift({ type: 'nav', value: '' })
      s[key + 'Init'] = true
    }
    return s[key]
  }
  function defaultModuleValue(type) {
    if (type === 'action') return robotActions.find(action => action.status !== '有待处理问题')?.id || ''
    if (type === 'command') return COMMAND_OPTIONS[0]
    if (type === 'wait') return '3'
    return ''
  }
  function chainHasNav(chain) {
    return chain.some(b => b.type === 'nav' || (b.type === 'parallel' && b.children?.some(c => c.type === 'nav')))
  }
  function parallelEntryHtml(slotIdx, idx, block) {
    if (block.type === 'command' || block.type === 'wait') return ''
    if (block.type === 'voice') return `<span class="chain-parallel-entry" title="添加并行">＋<select class="chain-card-parallel" data-slot="${slotIdx}" data-idx="${idx}" aria-label="添加并行模块"><option value="" disabled hidden selected></option><option value="action">动作模块</option>${chainHasNav(getChain(slots[slotIdx])) ? '' : '<option value="nav">导航模块</option>'}</select></span>`
    return `<span class="chain-parallel-entry" title="添加并行模块">＋<select class="chain-card-parallel" data-slot="${slotIdx}" data-idx="${idx}" aria-label="添加并行模块"><option value="" disabled hidden selected></option><option value="voice">语音播报</option></select></span>`
  }
  function parallelBlockHtml(slotIdx, idx, block, navLabel) {
    const children = block.children || []
    return `<div class="chain-parallel${flagCardClass(block)}" ${flagCardAttr(block)}>
      <div class="chain-parallel-head" title="组内模块同时执行，全部完成后进入下一节点"><span class="chain-parallel-title"><strong>并行组</strong></span><span class="chain-block-tools">${flagHtml(slotIdx, idx, block)}<span class="chain-block-del" data-slot="${slotIdx}" data-idx="${idx}" title="删除整个并行组">×</span></span></div>
      <div class="chain-parallel-body">${children.map((child, childIdx) => child.type === 'nav'
        ? `<div class="chain-block nav"><div class="chain-block-head">导航模块<span class="chain-block-del" data-slot="${slotIdx}" data-idx="${idx}" data-child="${childIdx}" title="删除该模块">×</span></div><div class="chain-block-static">${navLabel}</div></div>`
        : moduleBlockHtml(slotIdx, idx, child, childIdx)).join('')}</div>
    </div>`
  }
  function moduleBlockHtml(slotIdx, idx, block, childIdx = null) {
    const meta = MODULE_TYPES[block.type]
    let inputHtml = ''
    if (block.type === 'action') {
      inputHtml = `<select class="chain-block-input" data-slot="${slotIdx}" data-idx="${idx}">` +
        robotActions.filter(a => a.id === block.value || a.status !== '有待处理问题').map(a => `<option value="${a.id}" ${a.id === block.value ? 'selected' : ''}>${a.name}</option>`).join('') +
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
    if (childIdx !== null) inputHtml = inputHtml.replace(/class="chain-block-input"/g, `class="chain-block-input" data-child="${childIdx}"`)
    return `<div class="chain-block ${block.type}${flagCardClass(block)}" ${flagCardAttr(block)}>
      <div class="chain-block-head">${meta.label}<span class="chain-block-tools">${childIdx === null ? parallelEntryHtml(slotIdx, idx, block) + flagHtml(slotIdx, idx, block) : ''}<span class="chain-block-del" data-slot="${slotIdx}" data-idx="${idx}" ${childIdx === null ? '' : `data-child="${childIdx}"`} title="删除该模块">×</span></span></div>
      ${inputHtml}
    </div>`
  }
  // ---- 同步旗帜：挂在卡片上，同编号（⚑1、⚑2…）的卡片在各台机器人上同时开始——先到的在这张卡片前
  // 原地待机，等所有挂了同编号旗帜的机器人都走到这一步，调度端下发统一的开始时间戳一起执行。
  // 规则：一张卡片最多一面旗；同一条链里旗帜编号从左到右严格递增（保证不会互相死等）；编号全局
  // 连续（没有 ⚑1 就没有 ⚑2），删掉某个编号的最后一面旗时后面的编号自动往前补；在两个已有编号
  // 之间插"新同步点"时，新旗占用右边那个编号，原来 ≥ 它的编号整体 +1，先后关系不变。
  // 入场 / 退场两套链各自编号，互不影响（getChain 按 accessMode 取链）。
  const FLAG_COLORS = ['#e5484d', '#0d9488', '#ea8a0c', '#c026d3', '#2563eb', '#65a30d', '#db2777', '#0891b2']
  // 旗帜图标用 SVG，不用 ⚑ 字符（Windows 上会被渲染成彩色 emoji，颜色控制不了）
  const FLAG_SVG = '<svg class="flag-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 1.5v13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4.5 2.2h8.3l-2 3.1 2 3.1H4.5z" fill="currentColor"/></svg>'
  const flagColor = n => FLAG_COLORS[(n - 1) % FLAG_COLORS.length]
  function allChains() { return slots.map(s => getChain(s)) }
  function flagMax() { return allChains().reduce((m, c) => c.reduce((mm, b) => Math.max(mm, b.flag || 0), m), 0) }
  function flagCount(n) { return allChains().filter(c => c.some(b => b.flag === n)).length }
  function flagBounds(chain, idx) {
    let lo = 0, hi = Infinity
    chain.forEach((b, k) => { if (!b.flag) return; if (k < idx) lo = Math.max(lo, b.flag); else if (k > idx) hi = Math.min(hi, b.flag) })
    return { lo, hi }
  }
  function compactFlags() {
    const used = [...new Set(allChains().flatMap(c => c.map(b => b.flag).filter(Boolean)))].sort((a, b) => a - b)
    const map = new Map(used.map((n, i) => [n, i + 1]))
    allChains().forEach(c => c.forEach(b => { if (b.flag) b.flag = map.get(b.flag) }))
  }
  function setBlockFlag(slotIdx, idx, val) {
    const b = getChain(slots[slotIdx])[idx]
    if (!b) return
    if (val === '') delete b.flag
    else if (val.startsWith('new:')) {
      const v = +val.slice(4)
      allChains().forEach(c => c.forEach(x => { if (x !== b && x.flag && x.flag >= v) x.flag++ }))
      b.flag = v
    } else b.flag = +val
    compactFlags()
  }
  function flagCardClass(block) { return block.flag ? ' flagged' : '' }
  function flagCardAttr(block) { return block.flag ? `data-flag="${block.flag}" style="--fc:${flagColor(block.flag)}"` : '' }
  // 旗帜按钮：外面是显示用的小标签，上面盖一个透明 select，下拉里只列出当前位置合法的编号
  function flagHtml(slotIdx, idx, block) {
    const chain = getChain(slots[slotIdx])
    const { lo, hi } = flagBounds(chain, idx)
    const max = flagMax()
    const opts = [`<option value="" ${block.flag ? '' : 'selected'}>不同步</option>`]
    for (let n = lo + 1; n <= max && n < hi; n++) {
      const others = flagCount(n) - (block.flag === n ? 1 : 0)
      opts.push(`<option value="${n}" ${block.flag === n ? 'selected' : ''}>同步点 ${n} · 与另外 ${others} 台一起开始</option>`)
    }
    const nv = hi === Infinity ? max + 1 : hi
    // 自己已经是某编号唯一的一面旗时，"新同步点"跟现状等价，不再列出
    if (!(block.flag && flagCount(block.flag) === 1)) opts.push(`<option value="new:${nv}">＋ 新同步点${hi === Infinity ? '' : lo ? '（插在 同步点 ' + lo + ' 与 同步点 ' + hi + ' 之间）' : '（插在 同步点 ' + hi + ' 之前）'}</option>`)
    const single = block.flag && flagCount(block.flag) === 1
    const title = !block.flag ? '设置同步：同编号的卡片在各台机器人上同时开始'
      : single ? `只有这一台设了同步点 ${block.flag}，还起不到同步作用，给其他机器人的卡片也设上`
      : `同步点 ${block.flag}：与另外 ${flagCount(block.flag) - 1} 台同编号的卡片同时开始`
    return `<span class="chain-flag${block.flag ? ' on' : ''}${single ? ' single' : ''}" title="${title}">
      ${block.flag ? `<button type="button" class="chain-flag-locate" data-locate-flag="${block.flag}">同步点 ${block.flag}</button><span aria-hidden="true">⌄</span>` : FLAG_SVG}
      <select aria-label="设置同步点" class="chain-flag-select" data-slot="${slotIdx}" data-idx="${idx}">${opts.join('')}</select>
    </span>`
  }
  // 同步点等待全部关联机器人到齐，前置节点耗时不触发固定等待超时。
  const syncCfg = { ...program.value?.accessSync, waitMode:'all', timeout:null, onTimeout:'pause' }
  if (program.value) program.value.accessSync = syncCfg
  function syncBarHtml() {
    const max = flagMax()
    const chips = []
    for (let n = 1; n <= max; n++) {
      const c = flagCount(n)
      chips.push(`<button type="button" class="sync-chip${c === 1 ? ' single' : ''}" data-locate-flag="${n}" data-flag="${n}" style="--fc:${flagColor(n)}" title="点击定位${c === 1 ? '；仅 1 台，待关联其他机器人' : '；' + c + ' 台在这里一起开始'}">${FLAG_SVG}<b>同步点 ${n}</b><em>${c} 台</em></button>`)
    }
    return `<div class="sync-bar">
      <span class="sync-bar-title access-section-title">同步点配置</span>
      ${chips.length ? chips.join('') : '<span class="sync-bar-empty">未设置</span>'}
    </div>`
  }
  function addModuleSelectHtml(slotIdx, afterIdx, hasNav) {
    return `<span class="chain-connector">
      <span class="chain-connector-line"></span>
      <select class="chain-add-select" data-slot="${slotIdx}" data-after="${afterIdx}" title="在这里插入模块">
        <option value="">＋</option>
        ${hasNav ? '' : `<option value="nav">${NAV_MODULE.label}</option>`}
        ${Object.keys(MODULE_TYPES).map(t => `<option value="${t}">${MODULE_TYPES[t].label}</option>`).join('')}
      </select>
    </span>`
  }
  function navBlockHtml(slotIdx, idx, navLabel) {
    const block = getChain(slots[slotIdx])[idx]
    return `<div class="chain-block nav${flagCardClass(block)}" ${flagCardAttr(block)}>
        <div class="chain-block-head">${NAV_MODULE.label}<span class="chain-block-tools">${parallelEntryHtml(slotIdx, idx, block)}${flagHtml(slotIdx, idx, block)}<span class="chain-block-del" data-slot="${slotIdx}" data-idx="${idx}" title="删除导航模块（删除后这台不移动，可从＋重新加回）">×</span></span></div>
        <div class="chain-block-static" title="${navLabel}">${navLabel}</div>
      </div>`
  }
  function renderChainList(rows) {
    rows.forEach(row => getChain(slots[row.slotIdx]))
    updateAccessStatus()
    $('accessInstrList').innerHTML = rows.map(row => {
      const s = slots[row.slotIdx]
      const chain = getChain(s)
      const hasNav = chainHasNav(chain)
      // 每个模块左右都有一个"＋"：最左边的＋可以插到导航模块前面
      const parts = [addModuleSelectHtml(row.slotIdx, 0, hasNav)]
      chain.forEach((block, idx) => {
        parts.push(block.type === 'parallel' ? parallelBlockHtml(row.slotIdx, idx, block, row.navLabel) : block.type === 'nav' ? navBlockHtml(row.slotIdx, idx, row.navLabel) : moduleBlockHtml(row.slotIdx, idx, block))
        parts.push(addModuleSelectHtml(row.slotIdx, idx + 1, hasNav))
      })
      if (!chain.length) parts.push('<span class="chain-empty">还没有模块，点 ＋ 添加</span>')
      const parallelCount = chain.filter(b => b.type === 'parallel').length
      const flags = chain.filter(b => b.flag).map(b => `<button type="button" class="chain-summary-sync" data-locate-flag="${b.flag}">同步点 ${b.flag}</button>`).join('')
      const issues = accessIssues(s, accessMode)
      const saved = program.value?.accessConfirmed?.[accessMode] === accessSignature(accessMode)
      const summary = `<span class="chain-collapsed-summary">${chain.length} 个节点${parallelCount ? ` · ${parallelCount} 个并行组` : ''}</span><span class="chain-summary-flags">${flags}</span>`
      const navWarn = `<span class="chain-config-state ${issues.length ? 'pending' : saved ? 'saved' : ''}" title="${issues.join('；')}">${issues.length ? '待配置' : saved ? '已保存' : '待保存'}</span>`
      return `<div class="chain-row" data-access-slot="${row.slotIdx}">
        <div class="chain-row-head">
          <span class="access-instr-n">${row.n}</span><span class="access-instr-model">${row.model}</span>
          ${summary}${navWarn}

        </div>
        <div class="chain-track">${parts.join('')}</div>
      </div>`
    }).join('')
    $$('.chain-add-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const slotIdx = +sel.getAttribute('data-slot')
        const afterIdx = +sel.getAttribute('data-after')
        const type = sel.value
        if (!type) return
        const chain = getChain(slots[slotIdx])
        if (type.startsWith('parallel-existing:')) {
          const idx = +type.split(':')[1]
          const nav = chain[idx]
          if (nav?.type === 'nav') chain.splice(idx, 1, { type: 'parallel', join: 'all', onFailure: 'pause', timeout: syncCfg.timeout,
            ...(nav.flag ? { flag: nav.flag } : {}), children: [{ type: 'nav', value: nav.value }, { type: 'voice', value: '' }] })
          renderAccessMap()
          return
        }
        if ((type === 'nav' || type === 'parallel:nav') && chainHasNav(chain)) { renderAccessMap(); return }
        const block = type.startsWith('parallel:')
          ? { type: 'parallel', join: 'all', onFailure: 'pause', timeout: syncCfg.timeout, children: [{ type: type.split(':')[1], value: defaultModuleValue(type.split(':')[1]) }, { type: 'voice', value: '' }] }
          : { type, value: type === 'nav' ? '' : defaultModuleValue(type) }
        chain.splice(afterIdx, 0, block)
        renderAccessMap()
      })
    })
    $$('.chain-block-del').forEach(btn => {
      btn.addEventListener('click', () => {
        const slotIdx = +btn.getAttribute('data-slot')
        const idx = +btn.getAttribute('data-idx')
        const chain = getChain(slots[slotIdx])
        if (btn.hasAttribute('data-child')) {
          const group = chain[idx]
          group.children.splice(+btn.getAttribute('data-child'), 1)
          if (group.children.length === 1) chain.splice(idx, 1, { ...group.children[0], ...(group.flag ? { flag: group.flag } : {}) })
        } else chain.splice(idx, 1)
        compactFlags() // 删掉的卡片带着旗帜的话，编号要重新排成连续
        renderAccessMap()
      })
    })
    $$('.chain-card-parallel').forEach(control => {
      control.addEventListener(control.tagName === 'SELECT' ? 'change' : 'click', () => {
        const chain = getChain(slots[+control.dataset.slot])
        const idx = +control.dataset.idx
        const original = chain[idx]
        const type = control.tagName === 'SELECT' ? control.value : 'voice'
        if (!['voice', 'action', 'nav'].includes(type) || !['voice', 'action', 'nav'].includes(original.type) || (type === 'nav' && chainHasNav(chain))) return
        const { flag, ...child } = original
        chain.splice(idx, 1, { type: 'parallel', join: 'all', onFailure: 'pause', timeout: syncCfg.timeout,
          ...(flag ? { flag } : {}), children: [child, { type, value: defaultModuleValue(type) }] })
        renderAccessMap()
      })
    })
    $$('.chain-parallel-kind').forEach(sel => {
      sel.addEventListener('change', () => {
        const chain = getChain(slots[+sel.dataset.slot])
        const idx = +sel.dataset.idx
        const group = chain[idx]
        if (sel.value === 'nav' && chainHasNav(chain.filter((_, i) => i !== idx))) { renderAccessMap(); return }
        const voice = group.children.find(c => c.type === 'voice') || { type: 'voice', value: '' }
        group.children = [{ type: sel.value, value: defaultModuleValue(sel.value) }, voice]
        renderAccessMap()
      })
    })
    $$('.chain-parallel-convert').forEach(btn => {
      btn.addEventListener('click', () => {
        const chain = getChain(slots[+btn.dataset.slot])
        const idx = +btn.dataset.idx
        const nav = chain[idx]
        chain.splice(idx, 1, { type: 'parallel', join: 'all', onFailure: 'pause', timeout: syncCfg.timeout,
          ...(nav.flag ? { flag: nav.flag } : {}), children: [{ type: 'nav', value: nav.value }, { type: 'voice', value: '' }] })
        renderAccessMap()
      })
    })
    $$('.chain-flag-select').forEach(sel => {
      sel.addEventListener('change', () => {
        setBlockFlag(+sel.getAttribute('data-slot'), +sel.getAttribute('data-idx'), sel.value)
        renderAccessMap()
      })
    })
    bindAccessSyncControls()
    $$('.chain-block-input').forEach(input => {
      input.addEventListener('change', () => {
        const slotIdx = +input.getAttribute('data-slot')
        const idx = +input.getAttribute('data-idx')
        const block = getChain(slots[slotIdx])[idx]
        const target = input.hasAttribute('data-child') ? block.children[+input.dataset.child] : block
        target.value = input.value
        renderAccessMap()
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
      selectedAccessFlag = null
      $$('.access-mode-toggle .tab-pill').forEach(b => b.classList.toggle('active', b === btn))
      renderAccessMap()
      accessCam.focusStage()
    })
  })
  function accessIssues(s, mode) {
    const chain = getChain(s, mode)
    const issues = []
    if (!chainHasNav(chain)) issues.push('无导航，不移动')
    chain.forEach(block => {
      const modules = block.type === 'parallel' ? block.children || [] : [block]
      modules.forEach(b => {
        if (b.type === 'voice' && !String(b.value || '').trim()) issues.push('语音内容未填写')
        if (b.type === 'action' && !robotActions.some(a => a.id === b.value)) issues.push('动作未选择或已失效')
        if (b.type === 'wait' && !(Number(b.value) >= 1)) issues.push('等待时长需至少 1 秒')
      })
      if (block.flag && slots.filter(other => getChain(other, mode).some(b => b.flag === block.flag)).length < 2) issues.push(`同步点 ${block.flag} 仅关联 1 台`)
    })
    return [...new Set(issues)]
  }
  function accessSignature(mode) {
    return JSON.stringify({
      map: boundMap.value?.id, positions: formation.positions, sync: syncCfg,
      robots: slots.map((s, i) => ({ n: s.n, model: s.model, chain: getChain(s, mode), point: mode === 'exit' ? s.exitPoint || defaultExitPointFor(i) : null })),
    })
  }
  function locateAccessRobot(i) {
    renderAccessMap()
    const row = $('accessInstrList').querySelector(`[data-access-slot="${i}"]`)
    row?.scrollIntoView({ behavior:'smooth', block:'nearest' })
    row?.querySelector('.chain-add-select')?.focus({ preventScroll:true })
    row?.animate([{ outline:'2px solid var(--ui-selection)' }, { outline:'2px solid transparent' }], { duration:1400 })
  }
  function locateAccessFlag(n) {
    selectedAccessFlag = n
    renderAccessMap()
    const matches = $$('#accessInstrList .chain-track [data-flag="' + n + '"]')
    matches.forEach(node => {
      const track = node.closest('.chain-track')
      track.scrollLeft += node.getBoundingClientRect().left - track.getBoundingClientRect().left - 12
    })
    matches[0]?.closest('.chain-row')?.scrollIntoView({ behavior:'smooth', block:'nearest' })
  }
  function bindAccessSyncControls() {
    $$('[data-locate-flag]').forEach(btn => btn.addEventListener('click', () => locateAccessFlag(+btn.dataset.locateFlag)))
    const highlight = (n, on) => $$('[data-flag="' + n + '"]').forEach(node => node.classList.toggle('flag-hl', on || +n === selectedAccessFlag))
    $$('[data-flag]').forEach(node => {
      node.classList.toggle('flag-hl', +node.dataset.flag === selectedAccessFlag)
      node.addEventListener('mouseenter', () => highlight(node.dataset.flag, true))
      node.addEventListener('mouseleave', () => highlight(node.dataset.flag, false))
    })
  }
  function renderAccessSummary() {
    const issues = slots.map((s, i) => ({ s, i, issues:accessIssues(s, accessMode) }))
    const pending = issues.filter(row => row.issues.length)
    $('accessConfigSummary').innerHTML = `<div class="access-section-title">待处理内容<span>${pending.reduce((count, row) => count + row.issues.length, 0)} 项</span></div>
      ${pending.length ? `<div class="access-pending-list">${pending.map(row => `<button type="button" data-pending-slot="${row.i}"><strong>${row.s.n}</strong><span>${row.issues.join('；')}</span><i aria-hidden="true">›</i></button>`).join('')}</div>` : ''}`
    $$('[data-pending-slot]').forEach(btn => btn.addEventListener('click', () => locateAccessRobot(+btn.dataset.pendingSlot)))
    $('accessSyncSummary').innerHTML = syncBarHtml()
  }
  function updateAccessStatus() {
    const saved = program.value?.accessConfirmed || {}
    const pending = ['enter', 'exit'].filter(mode => !slots.length || slots.some(s => accessIssues(s, mode).length) || saved[mode] !== accessSignature(mode))
    accessNeedsSetup.value = pending.length > 0
    accessPendingLabel.value = pending.length === 2 ? '待保存' : pending[0] === 'enter' ? '进场待保存' : pending[0] === 'exit' ? '退场待保存' : '已保存'
    accessStatusHint.value = pending.length ? `${pending.map(mode => mode === 'enter' ? '进场' : '退场').join('、')}有待配置或未保存内容` : '进场、退场配置均已保存'
    const signature = accessSignature('enter') + accessSignature('exit')
    if (previousAccessSignature !== null && signature !== previousAccessSignature) workspaceTab.markDirty()
    previousAccessSignature = signature
    renderAccessSummary()
  }
  function saveAccessConfiguration() {
    if (!slots.length || !program.value) { toast('请先添加机器人'); return }
    slots.forEach((s, i) => { if (!s.exitPoint) s.exitPoint = defaultExitPointFor(i) })
    program.value.accessConfirmed = Object.fromEntries(['enter', 'exit'].filter(mode => !slots.some(s => accessIssues(s, mode).length)).map(mode => [mode, accessSignature(mode)]))
    saveProgram({ stay:true })
    renderAccessMap()
    toast(accessNeedsSetup.value ? '进退场草稿已保存，待配置项仍可继续编辑' : '进场、退场配置已保存')
  }
  el.__saveAccessConfig = saveAccessConfiguration
  $('saveAccessBtn').addEventListener('click', saveAccessConfiguration)
  const resizeGrip = $('accessMapResize')
  let accessResize = null
  function setAccessMapHeight(height) {
    const max = Math.max(180, Math.min(400, $('accessInstrList').closest('.tabpanel').clientHeight - 200))
    const next = Math.round(Math.max(180, Math.min(max, height)))
    $('accessViewport').style.height = next + 'px'
    resizeGrip.setAttribute('aria-valuenow', next)
    resizeGrip.setAttribute('aria-valuemax', max)
    accessCam.focusStage()
  }
  resizeGrip.addEventListener('pointerdown', e => {
    if (e.button !== 0) return
    e.preventDefault()
    accessResize = { y:e.clientY, height:$('accessViewport').getBoundingClientRect().height }
    resizeGrip.setPointerCapture(e.pointerId)
  })
  resizeGrip.addEventListener('pointermove', e => { if (accessResize) setAccessMapHeight(accessResize.height + e.clientY - accessResize.y) })
  const stopAccessResize = () => { accessResize = null }
  resizeGrip.addEventListener('pointerup', stopAccessResize)
  resizeGrip.addEventListener('pointercancel', stopAccessResize)
  resizeGrip.addEventListener('lostpointercapture', stopAccessResize)
  resizeGrip.addEventListener('keydown', e => {
    if (!['ArrowUp', 'ArrowDown', 'Home'].includes(e.key)) return
    e.preventDefault()
    setAccessMapHeight(e.key === 'Home' ? 240 : $('accessViewport').getBoundingClientRect().height + (e.key === 'ArrowUp' ? -20 : 20))
  })

  // 队形节点弹窗里套模板：全部机器人按模板站位，节点 ≥2 时都记为"需要移动"（模板里每台都有目标位置）
  function applyTemplateToCue(positions, name) {
    const cue = formationCues[activeCueIdx]
    // 机器人比模板点数少（比如 3 台套 5 点的"一字横排"）：只取前几个点，会整体偏到一边——取完后左右居中摆回去
    let src = positions.map(p => p.slice())
    if (slots.length > 0 && slots.length < src.length) {
      const mean = arr => arr.reduce((a, v) => a + v, 0) / arr.length
      const used = src.slice(0, slots.length)
      const dx = mean(src.map(p => p[0])) - mean(used.map(p => p[0]))
      src = used.map(p => [p[0] + dx, p[1], p[2]])
    }
    const next = remapToZone(src)
    slots.forEach((_, i) => {
      const q = next[i] || next[next.length - 1] || [50, 50]
      writeRobotPosition(i, [q[0], q[1], q[2] == null ? DEFAULT_FACING : q[2]])
      if (activeCueIdx > 0) cue.transit[i] = true
    })
    renderStageDots(); renderTransitList(); renderPathPanel()
    toast('已应用队形：' + name)
  }
  function applyTemplate() {
    const val = $('templateSel').value
    if (cueEnabled() && activeCueIdx >= 0 && !showStaticModalNow()) {
      if (val.startsWith('custom:')) {
        const tpl = myFormationTemplates.find(t => t.id === val.slice(7))
        if (!tpl) { toast('模板不存在或已被删除'); return }
        applyTemplateToCue(tpl.positions, tpl.name); return
      }
      const preset = templatePositions[val]
      if (!preset) { toast('这个选项没有对应的站位，请选一个具体的队形模板'); return }
      applyTemplateToCue(preset, val); return
    }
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
  function showStaticModalNow() { return !cueEnabled() }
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
      x: p[0], y: p[1], heightM: modelHeightM(slots[i] && slots[i].model),
      color: formationColors[i % formationColors.length],
      label: slots[i] ? slots[i].n : '',
    })).filter((r, i) => !(slots[i] && slots[i].hidden))
  }
  const stopFormationSkel = startFormationSkeletonPreview($('formationSkelCanvas'), getFormationRobots, {
    theme: 'light',
    isIdle: () => !hasPreviewContent.value,
    getZone: () => hasVenue.value ? zonePolygonPct() : null,
    // 场地真实长宽比 + 标签：模拟场地用填的长 × 宽，真实地图用表演区外接矩形换算出的米数
    getZoneMeta: () => {
      const sv = activeSizeVenue.value
      if (sv && Number(sv.length) > 0 && Number(sv.width) > 0) return { aspect: Number(sv.length) / Number(sv.width), lengthM: Number(sv.length), label: `模拟场地 ${sv.length} × ${sv.width} m` }
      const zm = boundMap.value && zoneMeters(boundMap.value)
      return zm && zm.width > 0 ? { aspect: zm.length / zm.width, lengthM: zm.length, label: '' } : null
    },
  })
  cleanupFns.push(() => stopFormationSkel())
  formationPreviewController=stopFormationSkel
  stopFormationSkel.setPlaying(false)
  stopFormationSkel.setTime(playheadSec)

  // ---- 3D 仿真预览（点云风格）：把当前时刻的站位、走位轨迹换算成"相对表演区中心的米数"交给渲染模块 ----
  let sim3dStop = null, sim3dTrails = { key: '', list: [] }
  function sim3dState() {
    const sm = stageMeters.value
    const z = zoneBBoxPercent() || { x0: 0, x1: 100, y0: 0, y1: 100 }
    const cx = (z.x0 + z.x1) / 2, cy = (z.y0 + z.y1) / 2
    const mode = venueMode.value
    const L = mode === 'none' ? 16 : Math.max(1, (z.x1 - z.x0) / 100 * sm.length), W = mode === 'none' ? 10 : Math.max(1, (z.y1 - z.y0) / 100 * sm.width)
    const toM = p => [(p[0] - cx) / 100 * sm.length, (p[1] - cy) / 100 * sm.width]
    const ps = livePositions || formation.positions
    const robots = ps.map((p, i) => {
      const m = toM(p), sl = slots[i], model = sl && sl.model
      const mo = sim3dMotion(i)
      return { x: m[0], y: m[1], heading: p[2] == null ? 0 : p[2], color: robotColor(i), label: sl ? String(sl.n) : String(i + 1), heightM: modelHeightM(model), model, style: ROBOT_STYLE[model], status: mo.status, pose: mo.pose, over: mo.over, hidden: !!(sl && sl.hidden) }
    })
    // 走位轨迹：走到哪画到哪，播放位置变了或编排改了（每 0.5 秒复查一次）才重算
    const key = playheadSec.toFixed(2) + '|' + Math.floor(performance.now() / 500) + '|' + L.toFixed(1)
    if (sim3dTrails.key !== key) {
      const tr = []
      if (playheadSec > 0.05) positionsAtTime(playheadSec, false, tr)
      const list = tr.map(t => ({ color: robotColor(t.i), pts: t.pts.map(toM) }))
      const sig = JSON.stringify(list.map(t => [t.color, t.pts.length, t.pts[t.pts.length - 1]]))
      sim3dTrails = { key, list, sig: sig === sim3dTrails.sig ? sim3dTrails.sig : sig, listKey: sig === sim3dTrails.sig ? sim3dTrails.listKey : key }
    }
    const sp = autoSpace.value
    const wallH = (boundMap.value && Number(boundMap.value.clearHeight)) || (autoSpace.value && autoSpace.value.height) || 3
    return { mode, L, W, wallH, env: mode === 'map' ? sim3dEnv(L, W, cx, cy, sm) : null, robots, lights: sim3dLights(), trails: sim3dTrails.list, trailKey: sim3dTrails.listKey || '', selected: slotPicked ? activeSlot : -1, space: sp ? { length: sp.length, width: sp.width, height: sp.height } : null }
  }
  // 周围环境：真实地图用地图上标的分区（观看区、保障区、入口、应急区…）换算成米；没有地图就按场地大小示意一圈墙和一块看台
  // 这台机器人此刻的姿态：在跳舞就取这支舞的关节角度——没重定向用原始角度（超出机型范围的关节标红），重定向后按机型限幅；走位中迈步，其余站立
  function sim3dMotion(i) {
    const sl = slots[i], t = playheadSec
    const blk = sl && sl.blocks.find(b => t >= (Number(b.start) || 0) && t < (Number(b.start) || 0) + blockDur(b))
    // 走位/空档时没有正在跳的舞：取离当前最近的一支舞判断这台机型有没有重定向，免得走位时突然换成机型外形
    let idleSt = 'idle'
    if (!(blk && !blk.isTransit) && sl) {
      let best = null, bd = Infinity
      sl.blocks.filter(b => !b.isTransit).forEach(b => {
        const s0 = Number(b.start) || 0, d = t < s0 ? s0 - t : t - (s0 + blockDur(b))
        if (d < bd) { bd = d; best = b }
      })
      if (best && blockRetargetState(best, sl.model) !== 'done') idleSt = 'raw'
    }
    if (blk && !blk.isTransit) {
      const d = danceOfBlock(blk), st = blockRetargetState(blk, sl.model)
      const f = fitPose(dancePose(d ? d.id : '', t - (Number(blk.start) || 0) + (Number(blk.sourceStart) || 0)), sl.model, st === 'done')
      return { status: st === 'done' ? 'done' : 'raw', pose: f.pose, over: {} } // 不再检测、标红超出机型关节范围的部位
    }
    if (blk && blk.isTransit) return { status: idleSt, pose: walkPose(t), over: {} }
    return { status: idleSt, pose: idlePose(hasPreviewContent.value ? performance.now() / 1000 : 0), over: {} }
  }
  // 灯光：灯位和照射点都是"地图左上角为原点"的米数，换成相对表演区中心（跟机器人同一套坐标）
  function sim3dLights() {
    const map = simMap.value, zone = map && map.zones.find(z => z.type === 'performance')
    if (!map || !zone || !lightStates.value.length) return []
    const kx = map.siteLength / map.naturalW, ky = map.siteWidth / map.naturalH
    const xs = zone.points.map(p => p[0]), ys = zone.points.map(p => p[1])
    const cxm = (Math.min(...xs) + Math.max(...xs)) / 2 * kx, cym = (Math.min(...ys) + Math.max(...ys)) / 2 * ky
    return lightStates.value.map((s, i) => {
      const f = footprint(s.light, s)
      // 图案光那一路单独带过去：颜色是色轮上的、光束比染色光窄、光斑里有图案
      const pf = s.pat ? footprint(s.light, { x: s.x, y: s.y, deg: s.pat.deg }) : null
      const pat = s.pat ? { bright: s.pat.bright, color: s.pat.color, idx: s.pat.idx, shake: s.pat.shake, deg: s.pat.deg, rx: pf.rx, ry: pf.ry } : null
      return { id: s.light.id, label: String(i + 1), x: s.light.x - cxm, y: s.light.y - cym, h: Math.max(0.3, Number(s.light.height) || 0), tx: s.x - cxm, ty: s.y - cym, color: s.color, bright: s.bright, deg: s.deg, rx: f.rx, ry: f.ry, layer: s.layer, pat }
    })
  }
  let sim3dEnvCache = { key: '', env: null }
  function sim3dEnv(L, W, cx, cy, sm) {
    const map = boundMap.value
    const zone = map && performanceZone.value
    const hexOf = t => { const zt = ZONE_TYPES.find(x => x.key === t); return zt ? zt.stroke : '#94a3b8' }
    if (map && zone && map.naturalW && map.siteLength && map.siteWidth) {
      const key = `m${map.id}|${(map.zones || []).length}|${L.toFixed(2)}|${map.siteLength}|${map.siteWidth}`
      if (sim3dEnvCache.key === key) return sim3dEnvCache.env
      const kx = map.siteLength / map.naturalW, ky = map.siteWidth / map.naturalH
      const xs = zone.points.map(p => p[0]), ys = zone.points.map(p => p[1])
      const ox = (Math.min(...xs) + Math.max(...xs)) / 2, oy = (Math.min(...ys) + Math.max(...ys)) / 2
      const toM = pts => pts.map(p => [(p[0] - ox) * kx, (p[1] - oy) * ky])
      const items = (map.zones || []).map(z => {
        const poly = toM(z.points)
        if (z.type === 'performance') return { kind: 'perf', poly, color: hexOf(z.type) }
        if (z.type === 'viewing') return { kind: 'viewing', poly, color: hexOf(z.type) }
        if (z.type === 'support' || z.type === 'support_backstage') return { kind: 'block', poly, h: 2.4, color: hexOf(z.type) }
        if (z.type === 'gate' || z.type === 'entrance' || z.type === 'ticket' || z.type === 'emergency') return { kind: 'post', poly, h: 2.2, color: hexOf(z.type) }
        return { kind: 'floor', poly, color: hexOf(z.type) }
      })
      const env = {
        key, items, wallH: map.clearHeight || 3.6,
        bounds: { x0: (0 - ox) * kx, x1: (map.naturalW - ox) * kx, y0: (0 - oy) * ky, y1: (map.naturalH - oy) * ky },
        perf: { x0: -L / 2, x1: L / 2, y0: -W / 2, y1: W / 2 },
      }
      sim3dEnvCache = { key, env }
      return env
    }
    const key = `s${L.toFixed(1)}x${W.toFixed(1)}`
    if (sim3dEnvCache.key === key) return sim3dEnvCache.env
    const m = Math.max(3, Math.max(L, W) * 0.35)
    const env = {
      key, wallH: 4, open: 'front',
      bounds: { x0: -L / 2 - m, x1: L / 2 + m, y0: -W / 2 - m, y1: W / 2 + m * 1.9 },
      perf: { x0: -L / 2, x1: L / 2, y0: -W / 2, y1: W / 2 },
      items: [
        { kind: 'viewing', color: '#22c55e', poly: [[-L / 2 - m * 0.6, W / 2 + 1.5], [L / 2 + m * 0.6, W / 2 + 1.5], [L / 2 + m * 0.6, W / 2 + m * 1.8], [-L / 2 - m * 0.6, W / 2 + m * 1.8]] },
        { kind: 'block', color: '#475569', h: 2.4, poly: [[-L / 2 - m, -W / 2 - m], [L / 2 + m, -W / 2 - m], [L / 2 + m, -W / 2 - m * 0.6], [-L / 2 - m, -W / 2 - m * 0.6]] },
      ],
    }
    sim3dEnvCache = { key, env }
    return env
  }
  function ensureSim3d() {
    if (sim3dStop) return
    sim3dStop = startPointCloud3D($('sim3dHost'), sim3dState)
  }
  cleanupFns.push(() => { if (sim3dStop) sim3dStop() })
  const onRetargetClick = e => {
    const t = e.target.closest && e.target.closest('.block-rt')
    if (!t) return
    e.stopPropagation(); e.preventDefault()
    const id = t.getAttribute('data-danceid')
    if (id) { toast('已去该舞蹈的处理页，完成重定向后回到节目会自动变成可部署'); router.push('/dance/' + id) }
  }
  const onRowToolClick = e => {
    const b = e.target.closest && e.target.closest('.rl-btn')
    if (!b) return
    e.stopPropagation(); e.preventDefault()
    const sl = slots[+b.getAttribute('data-i')]
    if (!sl) return
    if (b.classList.contains('rl-lock')) { sl.locked = !sl.locked; toast(sl.n + (sl.locked ? ' 已锁定：舞蹈块不能拖动、删除' : ' 已解锁')) } else { sl.hidden = !sl.hidden; toast(sl.n + (sl.hidden ? ' 已在预览里隐藏' : ' 已在预览里显示')) }
    renderTrackRows(); renderStageDots(); applyLiveFormation()
  }
  el.addEventListener('click', onRowToolClick, true)
  cleanupFns.push(() => el.removeEventListener('click', onRowToolClick, true))
  el.addEventListener('click', onRetargetClick, true)
  cleanupFns.push(() => el.removeEventListener('click', onRetargetClick, true))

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
    if (b.sourceEnd != null) return Math.max(0.1, Number(b.sourceEnd) - (Number(b.sourceStart) || 0))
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
      const block = slots[slotIdx].blocks[blockIdx]
      elm.style.cssText += materialTrackColor('dance:' + (danceOfBlock(block)?.id || block.name))
      elm.addEventListener('contextmenu', e => {
        e.preventDefault()
        e.stopPropagation()
        if (slots[slotIdx].locked) { toast('请先解锁该轨道，再删除舞蹈'); return }
        if (inlineEdit.value) { toast('请先结束当前舞蹈编辑，再删除舞蹈块'); return }
        elm.querySelector('.blockdel')?.click()
      })
      let dragMode = null
      let startX = 0
      let moved = false
      let startBlock = null
      let startY = 0, targetSlot = slotIdx, candidateStart = 0, dropAllowed = true, dragHint = null
      const clearDropFeedback = () => {
        $$('#trackRows .track-lane').forEach(l => { l.classList.remove('dance-drop-valid', 'dance-drop-invalid') })
        dragHint?.remove(); dragHint = null
      }
      let stationaryClips=[]
      elm.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button, .blockdel') || slots[slotIdx].locked || inlineEdit.value) return
        dragMode = 'move' // 舞蹈块只能整体移动调整开始时间，时长不可拉伸
        const b = slots[slotIdx].blocks[blockIdx]
        if (!b) return
        normalizeBlocks(slots[slotIdx])
        startX = e.clientX
        startY = e.clientY; targetSlot = slotIdx; dropAllowed = true
        moved = false
        startBlock = { start: Number(b.start) || 0, dur: blockDur(b) }
        stationaryClips=slots[slotIdx].blocks.filter((_,oi)=>oi!==blockIdx).map(other=>({start:Number(other.start)||0,dur:blockDur(other)}))
        elm.classList.add('dragging')
        elm.setPointerCapture(e.pointerId)
        e.stopPropagation()
      })
      elm.addEventListener('pointermove', (e) => {
        if (!dragMode || !startBlock) return
        const b = slots[slotIdx].blocks[blockIdx]
        if (!b) return
        const delta = (e.clientX - startX) / PX_PER_SEC
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > 3) moved = true
        clearDropFeedback()
        const lane = Array.from($$('#trackRows .track-lane[data-slot]')).find(l => {
          const r = l.getBoundingClientRect()
          return e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left && e.clientX <= r.right
        })
        targetSlot = lane ? Number(lane.dataset.slot) : -1
        candidateStart = Math.max(0, startBlock.start + delta)
        if (targetSlot !== slotIdx) {
          b.start = startBlock.start
          positionTrackBlock(elm, b)
          const target = slots[targetSlot]
          dropAllowed = !!target && !target.locked && !target.blocks.some(other => candidateStart < (Number(other.start) || 0) + blockDur(other) - .001 && candidateStart + startBlock.dur > (Number(other.start) || 0) + .001)
          lane?.classList.add(dropAllowed ? 'dance-drop-valid' : 'dance-drop-invalid')
          dragHint = document.createElement('div')
          dragHint.textContent = dropAllowed ? `移动到 ${target.n} · ${candidateStart.toFixed(1)}s` : target?.locked ? '目标轨道已锁定' : target ? '此处片段重叠，请移到空闲位置' : '请拖到机器人轨道内'
          dragHint.style.cssText = `position:fixed;left:${e.clientX + 12}px;top:${e.clientY + 12}px;z-index:10000;pointer-events:none;padding:8px 12px;border-radius:var(--ui-radius, 4px);background:${dropAllowed ? '#eff6ff' : '#fff1f2'};color:${dropAllowed ? '#2563eb' : '#be123c'};border:1px solid currentColor;font-size:12px;`
          document.body.appendChild(dragHint)
          return
        }
        dropAllowed = true
        b.start=startBlock.start+closestNonOverlappingShift([startBlock],stationaryClips,delta)
        positionTrackBlock(elm, b)
      })
      elm.addEventListener('pointerup', (e) => {
        if (!dragMode) return
        dragMode = null
        elm.classList.remove('dragging')
        clearDropFeedback()
        try { elm.releasePointerCapture(e.pointerId) } catch (_) {}
        if (moved) {
          if (targetSlot !== slotIdx) {
            const b = slots[slotIdx].blocks[blockIdx]
            if (dropAllowed && slots[targetSlot] && !slots[targetSlot].locked) {
              slots[slotIdx].blocks.splice(blockIdx, 1)
              b.start = candidateStart
              slots[targetSlot].blocks.push(b)
              slots[targetSlot].blocks.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0))
              activeSlot = targetSlot
              toast('已移动到 ' + slots[targetSlot].n + '，适配状态按目标机型显示')
            } else {
              b.start = startBlock.start
              toast('未移动：目标轨道不可放置或存在片段重叠')
            }
            elm.dataset.justMoved = '1'
            renderSlots(); renderTrackRows(); renderPreviewGrid()
            return
          }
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
      const cancelDrag = () => {
        if (!dragMode) return
        dragMode = null
        block.start = startBlock.start
        clearDropFeedback()
        elm.classList.remove('dragging')
        positionTrackBlock(elm, block)
      }
      elm.addEventListener('pointercancel', cancelDrag)
      elm.addEventListener('lostpointercapture', cancelDrag)
      cleanupFns.push(clearDropFeedback)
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
        e.stopPropagation()
        openTransitEditor(elm, slotIdx, blockIdx)
      })
      elm.addEventListener('dblclick', (e) => {
        if (e.target.closest('.reshandle') || !cueEnabled()) return
        closeTransitEditor()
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
        // 时长也受速度支持范围约束：不能快过 TRANSIT_SPEED_MAX，也不能慢过 TRANSIT_SPEED_MIN
        const dist = transitDistanceMeters(b.cueId, slotIdx)
        const lo = dist > 0 ? Math.max(0.5, dist / TRANSIT_SPEED_MAX) : 0.5
        const hi = Math.min(rightBound - myStart, dist > 0 ? dist / TRANSIT_SPEED_MIN : Infinity)
        b.dur = Math.round(Math.max(lo, Math.min(startDur + delta, hi)) * 10) / 10
        positionTrackBlock(elm, b)
        // 拖动过程中块上的时长、速度实时跟着变
        const chip = elm.querySelector('.tb-chip')
        if (chip) chip.innerHTML = `<b>${b.dur.toFixed(1).replace(/\.0$/, '')}s</b><small>${transitSpeedMps({ ...b, slotIdx }, b.cueId, slotIdx).toFixed(2)}<i>m/s</i></small>`
        e.stopPropagation()
      })
      handle.addEventListener('pointerup', (e) => {
        if (!dragging) return
        dragging = false
        elm.classList.remove('dragging')
        try { handle.releasePointerCapture(e.pointerId) } catch (_) {}
        if (moved) {
          const b = slots[slotIdx].blocks[blockIdx]
          if (b) { b.manualDur = true; b.speedMode = 'custom'; b.speedMps = transitSpeedMps({ ...b, dur: b.dur }, b.cueId, slotIdx) }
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
        const laneRect = lane.getBoundingClientRect()
        const requestedStart = Math.max(0, (e.clientX - laneRect.left) / PX_PER_SEC)
        // 不写 dur（不做快照）——留空让 blockDur 每次都去读舞蹈当前的真实时长，这样才能在
        // 舞蹈时长后续被编辑时自动联动（见 danceDur/blockDur 顶部注释）。
        await appendDanceToSlot(idx, slotIdx, requestedStart)
      })
    })
  }
  // 普通块（舞蹈/走位）的 html——从 renderTrackRows 里抽出来，因为内联编辑态下同一行除了
  // 正在编辑的那个块（渲染成碎片），前面/后面挨着的块还是要按普通块画出来（只是置灰），
  // 不能整行都换成碎片视图，不然"前面或者后面的舞蹈在原位置置灰"就没法做。
  // 走位块就地编辑：点块弹一个小浮层，时长和速度联动（时长＝路程÷速度），也可以一键选"较快/标准/较慢"。
  // 时长不能长到撞上这条轨道后面的块；速度必须在支持范围内（TRANSIT_SPEED_MIN～MAX），
  // 所以时长也跟着被限制在"路程÷最快速度"～"路程÷最慢速度"之间。
  let transitEditorEl = null
  function closeTransitEditor() {
    if (transitEditorEl) { transitEditorEl.remove(); transitEditorEl = null }
    document.removeEventListener('pointerdown', onTransitEditorOutside, true)
  }
  function onTransitEditorOutside(e) {
    if (transitEditorEl && !transitEditorEl.contains(e.target) && !e.target.closest('.track-block[data-role="transit"]')) closeTransitEditor()
  }
  cleanupFns.push(closeTransitEditor)
  // 一台机器人在某个节点的走位：已经加入轨道就改轨道上的走位块；还没加入轨道（草稿节点）就先记在
  // cue.walkSpeed[i]，加入轨道时按它生成。时长和速度联动：时长＝路程÷速度。
  function walkLimits(cueId, i) {
    const cue = formationCues.find(c => c.id === cueId)
    const b = transitBlockFor(cueId, i)
    const dist = transitDistanceMeters(cueId, i)
    let roomDur = 60
    if (b) {
      const st = Number(b.start) || 0
      roomDur = Math.min(60, ...slots[i].blocks.filter(o => o !== b && (Number(o.start) || 0) >= st + 0.001).map(o => (Number(o.start) || 0) - st))
    }
    // 时长可调范围：速度要在支持范围内，也不能撞到这条轨道后面的块
    const minDur = dist > 0 ? Math.max(0.5, dist / TRANSIT_SPEED_MAX) : 0.5
    const maxDur = dist > 0 ? Math.min(roomDur, dist / TRANSIT_SPEED_MIN) : roomDur
    return { cue, b, dist, minDur, maxDur }
  }
  function walkState(cueId, i) {
    const { cue, b, dist } = walkLimits(cueId, i)
    if (b) return { dur: blockDur(b), sp: transitSpeedMps({ ...b, slotIdx: i }, cueId, i), mode: b.speedMode || 'standard', dist, onTrack: true }
    const sp = (cue && cue.walkSpeed && cue.walkSpeed[i]) || TRANSIT_STD_SPEED
    const pre = TRANSIT_PRESETS.find(([, , v]) => Math.abs(v - sp) < 0.005)
    const dur = cue?.walkDuration?.[i] || (dist > 0 ? dist / sp : 1.5)
    return { dur, sp: dist > 0 ? dist / dur : sp, mode: pre ? pre[0] : 'custom', dist, onTrack: false }
  }
  // 改时长或速度（二选一）。不是任意值都行：速度限制在支持范围内、按 0.05 一档；时长不能撞后面的块。
  function applyWalk(cueId, i, { dur, speed, mode }) {
    const { cue, b, dist, minDur, maxDur } = walkLimits(cueId, i)
    if (!cue) return
    let d, sp
    if (dur != null) {
      d = Math.max(minDur, Math.min(maxDur, Number(dur) || walkState(cueId, i).dur))
      if (Math.abs(d - Number(dur)) > 0.001) toast('时长已限制在 ' + minDur.toFixed(1) + '～' + maxDur.toFixed(1) + 's（速度要在 ' + TRANSIT_SPEED_MIN + '～' + TRANSIT_SPEED_MAX + ' m/s' + (b ? '，且不能撞到后面的块' : '') + '）')
      d = Math.round(d * 10) / 10
      sp = dist > 0 ? dist / d : TRANSIT_STD_SPEED
    } else {
      if (!(dist > 0)) return
      if (Number(speed) > TRANSIT_SPEED_MAX || Number(speed) < TRANSIT_SPEED_MIN) toast('速度支持范围 ' + TRANSIT_SPEED_MIN + '～' + TRANSIT_SPEED_MAX + ' m/s，已自动限制')
      sp = Math.max(TRANSIT_SPEED_MIN, Math.min(TRANSIT_SPEED_MAX, Math.round((Number(speed) || TRANSIT_STD_SPEED) / 0.05) * 0.05))
      d = dist / sp
      if (d > maxDur) { d = maxDur; sp = dist / d; toast('这个速度走不完，后面紧挨着别的块——已按最长可用时长换算') }
      d = Math.round(Math.max(0.5, d) * 10) / 10
    }
    const pre = TRANSIT_PRESETS.find(([, , v]) => Math.abs(v - sp) < 0.005)
    const m = mode || (pre ? pre[0] : 'custom')
    cue.walkSpeed = cue.walkSpeed || {}
    cue.walkSpeed[i] = sp
    cue.walkDuration = cue.walkDuration || {}
    cue.walkDuration[i] = d
    if (b) {
      b.dur = d; b.speedMode = m; b.manualDur = true
      b.speedMps = transitSpeedMps({ ...b, slotIdx: i }, cueId, i)
      renderTrackRows()
    }
    if (showAddCueModal.value) { pauseCueTimeline(); renderStageDots() }
    renderPathPanel()
  }
  function openTransitEditor(blockEl, slotIdx, blockIdx) {
    closeTransitEditor()
    const b = slots[slotIdx].blocks[blockIdx]
    if (!b) return
    const cueId = b.cueId
    const pop = document.createElement('div')
    pop.className = 'tb-pop'
    const render = () => {
      const { dist, minDur, maxDur } = walkLimits(cueId, slotIdx)
      const { dur, sp, mode } = walkState(cueId, slotIdx)
      pop.innerHTML = `
        <div class="tb-pop-head"><b>${slots[slotIdx].n}</b><span>${escapeCueText(b.name)}</span><button type="button" class="tb-pop-x" title="关闭">×</button></div>
        ${walkCtlHtml(dur, sp, mode, dist, minDur, maxDur, true)}
        <div class="tb-pop-foot"><span>路程 ${dist.toFixed(1)} m</span><button type="button" class="tb-pop-node">设置路径 ›</button></div>`
      pop.querySelector('.tb-pop-x').onclick = closeTransitEditor
      pop.querySelector('.tb-pop-node').onclick = () => {
        closeTransitEditor()
        const ci = formationCues.findIndex(c => c.id === cueId)
        if (ci >= 0) openAddCueModal(ci)
      }
      bindWalkCtl(pop, cueId, slotIdx, () => {
        // 轨道重画后块元素换了，按 data 找回新的块重新定位浮层
        const nb = el.querySelector(`.track-lane[data-slot="${slotIdx}"] .track-block[data-role="transit"][data-blockidx="${blockIdx}"]`)
        place(nb || blockEl); render()
      })
    }
    function place(target) {
      const r = target.getBoundingClientRect()
      pop.style.left = Math.max(8, Math.min(window.innerWidth - 268, r.left + r.width / 2 - 130)) + 'px'
      pop.style.top = (r.bottom + 6) + 'px'
    }
    el.appendChild(pop)
    transitEditorEl = pop
    render(); place(blockEl)
    setTimeout(() => document.addEventListener('pointerdown', onTransitEditorOutside, true))
  }
  // 时长/速度控件（浮层用竖排 full=true，面板用一行紧凑版）
  function walkCtlHtml(dur, sp, mode, dist, minDur, maxDur, full) {
    const noDist = !(dist > 0)
    const durStep = `<div class="tb-step"><button type="button" data-d="-0.5"${dur > minDur + 0.001 ? '' : ' disabled'}>−</button><input class="tb-dur" aria-label="走位时长（秒）" type="number" step="0.1" value="${dur.toFixed(1)}"><button type="button" data-d="0.5"${dur < maxDur - 0.001 ? '' : ' disabled'}>＋</button></div>`
    const spStep = `<div class="tb-step"><button type="button" data-s="-0.05"${!noDist && sp > TRANSIT_SPEED_MIN + 0.001 ? '' : ' disabled'}>−</button><input class="tb-sp" aria-label="走位速度（米每秒）" type="number" step="0.05" value="${sp.toFixed(2)}"${noDist ? ' disabled' : ''}><button type="button" data-s="0.05"${!noDist && sp < TRANSIT_SPEED_MAX - 0.001 ? '' : ' disabled'}>＋</button></div>`
    const presets = TRANSIT_PRESETS.map(([k, t, v]) => `<button type="button" class="${mode === k ? 'on' : ''}" data-p="${k}" data-v="${v}"${noDist ? ' disabled' : ''}>${t}${full ? ' ' + v : ''}</button>`).join('')
    const range = `支持 ${TRANSIT_SPEED_MIN}～${TRANSIT_SPEED_MAX} m/s · 时长可调 ${minDur.toFixed(1)}～${maxDur.toFixed(1)}s`
    if (full) return `
        <div class="tb-pop-row"><label>时长</label>${durStep}<em>s</em></div>
        <div class="tb-pop-row"><label>速度</label>${spStep}<em>m/s</em></div>
        <div class="tb-range">${range}</div>
        <div class="tb-presets">${presets}</div>`
    return `<div class="walk-ctl" title="${range}">
        <div class="walk-fields">
          <div class="walk-field"><span>时长 <em>s</em></span>${durStep}</div>
          <div class="walk-field"><span>速度 <em>m/s</em></span>${spStep}</div>
        </div>
        <span class="tb-presets mini">${presets}</span>
      </div>`
  }
  function bindWalkCtl(root, cueId, i, after) {
    const cur = () => walkState(cueId, i)
    const go = patch => { applyWalk(cueId, i, patch); after && after() }
    root.querySelector('.tb-dur').onchange = e => go({ dur: +e.target.value })
    root.querySelector('.tb-sp').onchange = e => go({ speed: +e.target.value, mode: 'custom' })
    root.querySelectorAll('[data-d]').forEach(btn => btn.onclick = () => go({ dur: cur().dur + +btn.getAttribute('data-d') }))
    root.querySelectorAll('[data-s]').forEach(btn => btn.onclick = () => go({ speed: cur().sp + +btn.getAttribute('data-s'), mode: 'custom' }))
    root.querySelectorAll('[data-p]').forEach(btn => btn.onclick = () => go({ speed: +btn.getAttribute('data-v'), mode: btn.getAttribute('data-p') }))
  }
  function transitSpeedLabel(b) {
    const labels = { auto: '标准', fast: '较快', standard: '标准', slow: '较慢', custom: '自定义' }
    return labels[b.speedMode || 'auto'] || '自动估算'
  }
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
      // 走位块往往只有一两秒、几十像素宽，塞不下"名字＋速度＋时长＋下拉框"——按宽度只显示放得下的：
      // 宽：🚶 时长 · 速度档；中：只显示时长；窄：只留斜纹。完整信息放悬停提示里；速度在队形节点
      // 弹窗里设（点块就能打开），轨道上不再放下拉框。
      const durTxt = dur.toFixed(1).replace(/\.0$/, '') + 's'
      const spLabel = transitSpeedLabel(b), spMps = transitSpeedMps({ ...b, slotIdx: i }, b.cueId, i).toFixed(2)
      // 时长、速度都显示：叠成两行的小标签，块再窄也放得下（标签可以略宽于块，白底压在斜纹上）
      const inner = `<span class="tb-chip"><b>${durTxt}</b><small>${spMps}<i>m/s</i></small></span>`
      const spBad = Number(spMps) > TRANSIT_SPEED_MAX + 0.001 || Number(spMps) < TRANSIT_SPEED_MIN - 0.001
      const tip = `${b.name}\n走位 ${durTxt} · ${spLabel}（${spMps} m/s）${spBad ? '\n⚠ 速度超出支持范围 ' + TRANSIT_SPEED_MIN + '～' + TRANSIT_SPEED_MAX + ' m/s（前面的舞蹈或站位变了），请调整时长或站位' : ''}\n点击修改速度/时长；双击打开队形节点；拖右边缘调整时长`
      return `<div class="track-block transit${dimCls}${spBad ? ' speed-warn' : ''}" data-role="transit" data-slot="${i}" data-blockidx="${bi}" data-cueid="${b.cueId}" style="left:${left}px;width:${w}px;" title="${escapeCueText(tip)}">${inner}<span class="reshandle reshandle-right" title="拖拽调整这台机器人的走位时长"></span></div>`
    }
    return `<div class="track-block ${rowColors[i % rowColors.length]}${dimCls}" data-role="dance" data-slot="${i}" data-blockidx="${bi}" style="left:${left}px;width:${w}px;--rc:${robotColor(i)};" title="双击编辑这支舞蹈；单击选中；拖动调整开始时间（时长跟随舞蹈，不可拉伸）；继续从右侧舞蹈库拖动作进来可在末尾追加"><span class="blocklabel"><b class="blk-no">#${bi + 1}</b> ${b.name} ${blockStageHtml(b, slots[i].model)}${blockRetargetState(b, slots[i].model) === 'raw' ? `<span class="block-rt" data-danceid="${(danceOfBlock(b) || {}).id || ''}" title="去这支舞蹈的处理页做重定向">重定向 ›</span>` : ''}</span><span class="blockdur">${dur.toFixed(1).replace(/\.0$/, '')}s</span><span class="blockdel" data-slot="${i}" data-blockidx="${bi}" title="删除该段">×</span></div>`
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
  // 同一个队形节点的走位块起点必须统一：旧数据里按"各接各的轨道末端"排出来的起点参差不齐，
  // 每次铺轨道前对齐到其中最晚的那个（最晚的那个保证每台都已经跳完自己前面的内容）。
  function unifyCueStarts() {
    formationCues.forEach((cue, k) => {
      if (k === 0) return
      const blocks = slots.map((_, i) => findTransitBlock(i, cue.id)).filter(Boolean)
      if (blocks.length < 2) return
      const start = Math.max(...blocks.map(b => Number(b.start) || 0))
      blocks.forEach(b => { b.start = start })
    })
  }
  let programFrameStops = []
  cleanupFns.push(() => programFrameStops.forEach(stop => stop()))
  function motionSourcePath(source) {
    if (!source) return null
    return /^(https?:|blob:|\/)/.test(source) ? source : MOTION_ASSET_BASE + '/' + source
  }
  function danceFrameSource(dance, time) {
    if (!dance) return null
    if (dance.actions?.length) {
      const action = dance.actions.find(a => time >= (Number(a.start) || 0) && time < (Number(a.start) || 0) + Number(a.dur))
      if (!action) return null
      return { path:motionSourcePath(action.bvh || action.source || action.name + '.bvh'), time:(Number(action.clipOffset) || 0) + (time - (Number(action.start) || 0)) * (Number(action.rate) || 1) }
    }
    return { path:motionSourcePath(dance.bvh || dance.source), time }
  }
  function renderTrackRows() {
    programFrameStops.forEach(stop => stop())
    programFrameStops = []
    // 舞蹈块与已加入轨道的走位块都属于可预览内容；静态参考队形不算。
    hasPreviewContent.value = slots.some(s => s.blocks?.length > 0)
    arrangementStatus.value = hasPreviewContent.value ? '编排中' : '待编排'
    renderBaseInfo()
    scheduleSpaceCalc()
    resetNavCache()
    unifyCueStarts()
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
        blocksHtml = `<div class="track-block empty" style="left:0px;width:100%;">从舞蹈库拖入舞蹈</div>`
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
      const rowClass = 'track-row' + (rowDimmed ? ' dimmed' : '') + (isFocusRow ? ' inline-focus-row' : '') + (s.locked ? ' locked' : '')
      return `<div class="${rowClass}"><div class="track-label robot-label" style="--lc:${robotColor(i)}">${playBtnHtml}<span class="rl-tools"><button type="button" class="rl-btn rl-lock${s.locked ? ' on' : ''}" data-i="${i}" title="${s.locked ? '已锁定：这一行的舞蹈块不能拖动/删除，点击解锁' : '锁定这一行，防止误拖'}">${s.locked ? `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>` : `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>`}</button><button type="button" class="rl-btn rl-eye${s.hidden ? ' off' : ''}" data-i="${i}" title="${s.hidden ? '已隐藏：预览里不显示这台机器人，点击显示' : '在预览里显示/隐藏这台机器人'}">${s.hidden ? `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 6.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.5 0 2.8-.3 4-.8"/></svg>` : `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`}</button></span><span class="rl-no">${s.n}</span><b class="rl-model" data-model="${s.model}" title="${s.n}的机型：${(ROBOT_MODELS[s.model] || {}).label || s.model}">${s.model}</b><span class="robot-color-dot" style="background:${robotColor(i)}" title="${s.n}的标记色，跟队形缩略图里的圆点对应"></span></div><div class="track-lane" data-slot="${i}" style="width:${laneW}px;">${blocksHtml}</div></div>`
    }).join('')
    $$('#trackRows .track-block[data-role="dance"]').forEach(node => {
      const block = slots[Number(node.dataset.slot)]?.blocks[Number(node.dataset.blockidx)]
      if (!block) return
      const dance = danceOfBlock(block)
      programFrameStops.push(mountActionFrameStrip(node, { name:block.name, dur:blockDur(block), clipOffset:Number(block.sourceStart) || 0 }, time => danceFrameSource(dance, time), { illustrativeFallback:true }))
    })
    $$('#trackRows .frag-chip').forEach(node => {
      const action = dances.find(d => d.id === inlineEdit.value?.danceId)?.actions?.[Number(node.dataset.frag)]
      if (action) programFrameStops.push(mountActionFrameStrip(node, action, motionSourcePath(action.bvh || action.source || action.name + '.bvh')))
    })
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
    $$('#trackRows .frag-chip').forEach(chip => {
      chip.addEventListener('contextmenu', e => {
        e.preventDefault()
        e.stopPropagation()
        const ie = inlineEdit.value
        if (!ie || slots[ie.slotIdx]?.locked) return
        chip.querySelector('.frag-del')?.click()
      })
    })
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
        if (e.button !== 0) return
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
    return `<div class="cue-static-bar" role="button" tabindex="0" title="参考队形：${formation.name || '自由站位'}。无场地、无导航模式下仅用于站位参考，不代表机器人走位指令。点击编辑参考站位。"><span class="csb-thumb">${thumb}</span><span class="csb-text"><b>${formation.name || '自由站位'}</b><small>仅供参考</small></span><svg class="csb-edit" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 4 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15Z"/></svg></div>`
  }
  function renderCueMarkerRow() {
    scheduleLightStale()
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
    // 开场队形放在左侧标签格里（不占时间轴）
    const startSlot = $('cueStartSlot')
    if (startSlot) {
      const c0 = formationCues[0]
      startSlot.innerHTML = c0 ? `<div class="cue-start-chip" title="「${escapeCueText(c0.label)}」——入场后站好的基准站位（不占时间轴），单击编辑">
          <div class="cue-mark-thumb">${cueThumbnailSvg(c0, 0)}</div><span>开场</span>
          <button type="button" class="cue-mark-del" data-del="0" title="删除「${escapeCueText(c0.label)}」">×</button>
        </div>` : ''
      const addStart = startSlot.querySelector('.cue-start-add')
      if (addStart) addStart.addEventListener('click', () => openAddCueModal())
      const chip = startSlot.querySelector('.cue-start-chip')
      if (chip) {
        chip.addEventListener('click', (e) => { if (!e.target.closest('.cue-mark-del')) openAddCueModal(0) })
        chip.querySelector('.cue-mark-del').addEventListener('click', (e) => { e.stopPropagation(); removeCue(0) })
      }
    }
    // 空状态：跟灯光、音乐轨同一套（图标 + 标题 + 主按钮 + 淡灰说明），行高也跟它们一样
    wrap.classList.toggle('is-empty', formationCues.length < 2)
    if (formationCues.length < 2) {
      const plus = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`
      const none = !formationCues.length
      wrap.innerHTML = `<div class="cue-empty-zone"><span class="lz-ico">!</span><span class="lz-title">${none ? '还没有队形' : '还没有队形变换'}</span>`
        + `<button type="button" class="lz-primary" data-act="cueadd">${plus}${none ? '添加开场队形' : '添加队形变换'}</button>`
        + `<span class="lz-note">${none ? '先定入场后站好的位置，再加队形变换让机器人走位' : '已有开场队形，接着加一个变换，可以从 0 秒开始'}</span></div>`
      wrap.querySelector('[data-act="cueadd"]').addEventListener('click', () => openAddCueModal())
      return
    }
    // 先按真实时间点收集每个要显示的节点（开场队形 i===0 也算一个，永远钉在时间0）；
    // formationCues 数组本身就是按提交顺序=时间顺序排的（加入轨道那步强制要求按顺序提交），
    // 不用另外排序。
    const entries = []
    formationCues.forEach((c, i) => {
      if (i === 0) return // 开场队形在左侧标签格里，不上时间轴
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
      return `<div class="cue-mark${isStart ? ' cue-mark-start' : ''}" style="left:${left}px;width:${CUE_MARK_MIN_W}px" data-i="${i}" title="${escapeCueText(title)}">
        <button type="button" class="cue-mark-del" data-del="${i}" title="删除「${escapeCueText(c.label)}」">×</button>
        <div class="cue-mark-thumb">${thumb}</div><span class="cue-mark-name">${escapeCueText(c.label)}</span>
      </div>`
    }).join('')
    // 底色带：每个队形从它生效的时间点铺到下一个队形生效为止（开场从 0 开始，最后一个铺到轨道末尾），
    // 一段一个颜色，轨道不再是一整片空白，也一眼能看出"这一段保持的是哪个队形"
    const BAND = ['20,184,166', '59,130,246', '168,85,247', '245,158,11']
    const laneW = laneWidthPx()
    const stops = [{ left: 0, name: formationCues[0] ? formationCues[0].label : '开场', start: true }, ...entries.map(e => ({ left: e.rawLeft, name: e.c.label }))]
    const bands = stops.map((st, k) => {
      const right = k + 1 < stops.length ? stops[k + 1].left : laneW
      const w = Math.max(0, right - st.left); if (w < 2) return ''
      const rgb = BAND[k % BAND.length]
      return `<div class="cue-band" style="left:${st.left}px;width:${w}px;--bc:${rgb}"><span class="cue-band-name" style="margin-left:${st.start ? 8 : CUE_MARK_MIN_W + 8}px">${escapeCueText(st.name)}</span></div>`
    }).join('')
    wrap.innerHTML = `<div class="cue-mark-track">${bands}${marks}</div>`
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
  // 这个队形节点在轨道上实际提交的起点——开场队形（idx 0）永远是 0；其它节点的走位块起点是统一的，
  // 这里保险起见仍取最早的那个。还没提交就返回 null。
  function cueStartTime(idx) {
    const cue = formationCues[idx]
    if (!cue) return null
    if (idx === 0) return 0
    const starts = slots.map((_, i) => findTransitBlock(i, cue.id)).filter(Boolean).map(b => Number(b.start) || 0)
    return starts.length ? Math.min(...starts) : null
  }
  // 拖动整个节点时允许平移的范围（delta 的上下限）：每台参与走位的机器人，往前不能撞到自己轨道上
  // 前一个块、往后不能撞到后一个块；再加上节点之间的先后顺序——节点最早的起点不能早于前一个节点，
  // 也不能晚于后一个节点。
  function computeCueDragBounds(cue, idxs, cueIdx) {
    let dmin = -Infinity, dmax = Infinity
    idxs.forEach(i => {
      const myBlock = findTransitBlock(i, cue.id)
      if (!myBlock) return
      const myStart = Number(myBlock.start) || 0, myEnd = myStart + blockDur(myBlock)
      let left = 0, right = Infinity
      slots[i].blocks.forEach(b => {
        if (b === myBlock) return
        const bs = Number(b.start) || 0, be = bs + blockDur(b)
        if (be <= myStart + 0.001) left = Math.max(left, be)
        if (bs >= myEnd - 0.001) right = Math.min(right, bs)
      })
      dmin = Math.max(dmin, left - myStart)
      dmax = Math.min(dmax, right - myEnd)
    })
    const cur = cueStartTime(cueIdx)
    const prevStart = cueIdx != null ? cueStartTime(cueIdx - 1) : null
    const nextStart = cueIdx != null ? cueStartTime(cueIdx + 1) : null
    if (cur != null && prevStart != null) dmin = Math.max(dmin, prevStart - cur)
    if (cur != null && nextStart != null) dmax = Math.min(dmax, nextStart - cur)
    if (dmin > dmax) dmin = dmax = 0
    return { dmin, dmax }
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
    let dragging = false, moved = false, startX = 0, startStart = 0, bounds = null, idxs = [], baseStarts = {}
    elm.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('cue-mark-del')) return
      const cue = formationCues[cueIdx]
      idxs = slots.map((_, i) => i).filter(i => cue.transit[i])
      if (!idxs.some(i => findTransitBlock(i, cue.id))) return
      startStart = cueStartTime(cueIdx) || 0
      // 记住各台走位块拖之前的起点，整体平移同一个 delta（起点统一，平移后仍然统一）。
      baseStarts = {}
      idxs.forEach(i => { const b = findTransitBlock(i, cue.id); if (b) baseStarts[i] = Number(b.start) || 0 })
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
      const delta = Math.max(bounds.dmin, Math.min(bounds.dmax, (e.clientX - startX) / PX_PER_SEC))
      elm.style.left = (startStart + delta) * PX_PER_SEC + 'px'
      idxs.forEach(i => {
        const b = findTransitBlock(i, cue.id)
        if (!b || baseStarts[i] == null) return
        b.start = baseStarts[i] + delta
        const rowLane = el.querySelector(`.track-lane[data-slot="${i}"]`)
        const blk = rowLane?.querySelector(`.track-block[data-cueid="${cue.id}"]`)
        if (blk) blk.style.left = b.start * PX_PER_SEC + 'px'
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
  function fillMusicSel() {
    musicSel.innerHTML = musicOptions.map((m, i) => `<option value="${i}">${m.uploaded ? '⬆ ' : ''}${m.name}</option>`).join('')
      + `<option value="${NO_MUSIC_VALUE}">不使用音乐，仅设置节拍参考（BPM）</option>`
  }
  fillMusicSel()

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
  // 打开已保存的节目：把音乐轨上的片段还原回来；跟着舞蹈块走的片段按保存的 key（位号:块序号）重新挂回舞蹈块
  ;(program.value?.audioClips || []).filter(c => musicOptions[c.musicIndex]).forEach(c => {
    const [si, bi] = String(c.key || '').split(':').map(Number)
    const block = c.follows ? slots[si]?.blocks[bi] : null
    audioA1.push({ id: audioSeq++, kind: 'manual', origin: c.fromDance, follow: block ? { block, base: Number(block.start) || 0 } : null, manual: { musicIndex: c.musicIndex, srcStart: c.srcStart, srcEnd: c.srcEnd, from: c.start } })
  })
  if (program.value?.audioOut) a1On = program.value.audioOut.music !== false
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
      const rawFrom = start + (Number(c.start) || 0) - (Number(b.sourceStart) || 0)
      const from = Math.max(start, rawFrom)
      const to = Math.min(rawFrom + clipDur(c), end)
      if (to - from < 0.1) return
      const srcStart = c.srcStart + (from - rawFrom) * (c.rate || 1)
      out.push({ from, to, musicIndex: c.musicIndex, srcStart, srcEnd: srcStart + (to - from) * (c.rate || 1), bpm: c.bpm, ci })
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
    prefetchAnalysis() // 先在后台把这首歌分析好，生成灯光时不用等
    toast('已把「' + shortSongName(musicOptions[musicIndex]) + '」' + fmt(srcStart) + '–' + fmt(srcEnd) + ' 放进音乐轨' + (origin ? '（复制自参考轨，会跟着舞蹈块一起挪动）' : ''))
    return true
  }
  // 参考轨里的舞蹈音乐片段拖上来：复制一份，是用户自己的片段（可拖动、删除），并跟着来源舞蹈块的挪动一起走。
  function copyRefToMusicTrack(si, bi, ci, desiredFrom) {
    const b = slots[si]?.blocks[bi]
    const d = b && danceOfBlock(b)
    const sg = d && blockAudioSegs(b, d).find(x => x.ci === ci)
    if (!sg) return
    return addManualClip(sg.musicIndex, sg.srcStart, sg.srcEnd, desiredFrom, si + 1 + '号「' + d.name + '」', b)
  }
  // 自动匹配：把下面各机器人舞蹈自带的音乐（参考轨）按时间铺进音乐轨；几台同时跳同一段只放一份（撞上已有片段就跳过）。
  // base = 已经在轨上、要保留的片段。只算不改，返回要放的片段。
  function autoMatchPlan(base) {
    const placed = base.map(c => ({ from: c.manual.from, to: c.manual.from + (c.manual.srcEnd - c.manual.srcStart) }))
    const out = []
    audioPlan.a2.flat().sort((x, y) => x.from - y.from || x.si - y.si).forEach(sg => {
      const dur = sg.srcEnd - sg.srcStart
      if (clashAt(sg.from, dur, placed)) return
      placed.push({ from: sg.from, to: sg.from + dur })
      out.push(sg)
    })
    return out
  }
  function pushMatched(segs) {
    segs.forEach(sg => {
      const b = slots[sg.si].blocks[sg.bi]
      audioA1.push({ id: audioSeq++, kind: 'manual', origin: sg.si + 1 + '号「' + sg.danceName + '」', follow: { block: b, base: Number(b.start) || 0 }, manual: { musicIndex: sg.musicIndex, srcStart: sg.srcStart, srcEnd: sg.srcEnd, from: sg.from } })
    })
  }
  function autoMatchMusic() {
    const segs = autoMatchPlan(audioA1)
    if (!audioPlan.a2.some(x => x.length)) { toast('下面的舞蹈都没有自带音乐，点「自选音乐」自己选一首'); return }
    pushMatched(segs)
    renderAudioSection()
    prefetchAnalysis()
    toast(`已按舞蹈自带的音乐放进 ${segs.length} 段，会跟着舞蹈块一起挪动`)
  }
  // 重新匹配：换了舞蹈 / 舞蹈的音乐改了之后用。来自舞蹈的片段全部换成按现在的舞蹈重新匹配的；自己选的音乐保留
  function rematchMusic() {
    const keep = audioA1.filter(c => !c.origin)
    const segs = autoMatchPlan(keep)
    audioA1 = keep
    pushMatched(segs)
    renderAudioSection()
    prefetchAnalysis()
    toast(segs.length ? `已按现在的舞蹈重新匹配 ${segs.length} 段音乐` : '现在的舞蹈都没有自带音乐，来自舞蹈的音乐已清掉')
  }
  // 舞蹈音乐变了没有：轨上来自舞蹈的片段，跟按现在的舞蹈重新匹配的结果对不上，就提示重新匹配
  function musicIsStale() {
    const fromDance = audioA1.filter(c => c.origin)
    if (!fromDance.length) return false
    const sig = list => list.map(m => [m.musicIndex, m.srcStart.toFixed(1), m.srcEnd.toFixed(1), m.from.toFixed(1)].join('/')).sort().join(',')
    return sig(fromDance.map(c => c.manual)) !== sig(autoMatchPlan(audioA1.filter(c => !c.origin)))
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
      html += `<div class="wb" style="height:${Math.max(5, Math.min(82, mx / 48 * 82)).toFixed(1)}%"></div>`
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
    updateMusicMeta()
    chip.style.display = noMusicMode ? 'none' : ''
    if ($('musicAddBtn')) $('musicAddBtn').style.display = noMusicMode ? 'none' : ''
    if (noMusicMode) return
    chip.textContent = '⠿ 拖入音乐轨  ' + fmt(trim.start) + '–' + fmt(trim.end)
  }
  function updateMusicMeta() {
    const m = $('musicMeta'); if (!m) return
    m.innerHTML = noMusicMode ? '<span>当前候选：未选择</span><span>窗口时长：--</span>' : `<span>当前候选：${shortSongName(musicOptions[musicIdx])}</span><span>窗口时长：${fmt(Math.max(0, trim.end - trim.start))}</span>`
  }
  function renderAudioSection() {
    scheduleLightStale()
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
        : musicEmptyHtml()
    }
    if (mainLane && !audioPlan.a1.length) {
      // 自选音乐 = 展开下面的选曲区（已经展开就不动）
      mainLane.querySelector('[data-act="musicpick"]')?.addEventListener('click', () => { sourceMusicExpanded=true;mainLane.classList.remove('source-collapsed');musicSel.focus();musicSel.showPicker?.();renderAudioSection() })
      mainLane.querySelector('[data-act="musicauto"]')?.addEventListener('click', () => autoMatchMusic())
    }
    // ---- 参考轨：按机器人分轨，不合并 ----
    const rows = $('a2Rows')
    if (rows) {
      const body = a2Folded ? '' : audioPlan.a2.map((segs, si) => {
        const color = robotColor(si)
        const clips = segs.map(sg => {
          const w = Math.max(10, (sg.to - sg.from) * PX_PER_SEC - 2)
          const occupied = !!clashInTrack(sg.from, sg.srcEnd - sg.srcStart)
          const addTitle = occupied ? '对应位置已有音乐，请拖动到空位添加' : '按舞蹈编排中的对应时间位置添加音乐'
          return `<div class="a-clip trk2${a2On.has(slots[sg.si].n) ? '' : ' muted'}" draggable="true" data-src="${sg.key}" data-si="${sg.si}" data-bi="${sg.bi}" data-ci="${sg.ci}" style="left:${sg.from * PX_PER_SEC}px;width:${w}px;background:${color}26;border-color:${color};" title="${clipTitle({ kind: 'ref', ...sg })}——舞蹈自带音乐，只读、不能在这里修改（要改请到舞蹈编排里改）；拖到音乐轨会复制一份成为自己的片段，可自由拖动、删除，并跟着这个舞蹈块的挪动一起走"><span class="a-ref-label">${songOfClip(sg)} · ${sg.bpm}BPM</span><button type="button" class="a-ref-add" draggable="false" ${occupied ? 'disabled' : ''} aria-label="${addTitle}" title="${addTitle}">＋</button></div>`
        }).join('')
        return `<div class="track-row a2-row"><div class="track-label a2-label">${slots[si].n}<span class="robot-color-dot" style="background:${color}" title="${slots[si].n}的标记色，跟下面机器人轨道、队形缩略图里的圆点对应"></span><button type="button" class="aud-toggle${a2On.has(slots[si].n) ? ' on' : ''}" data-track="A2" data-n="${slots[si].n}" title="${slots[si].n}的舞蹈音乐（只读）：静音 / 输出到现场，默认静音">${a2On.has(slots[si].n) ? '🔊' : '🔇'}</button></div><div class="track-lane a2-lane" data-slot="${si}" style="width:${laneW}px;height:32px;">${clips}</div></div>`
      }).join('')
      rows.innerHTML = body
    }
    const l1 = el.querySelector('#programMusicRow .music-ref-label')
    const picking = $('fullSongOverviewBlock')?.style.display !== 'none'
    // 所有标签同一套：第一行标题，第二行按钮一排（＋选曲 / 参考 / ↻ / 输出开关）；展开中的按钮高亮
    const hasRef = audioPlan.a2.some(x => x.length), stale = musicIsStale()
    const rematch = audioA1.length && (hasRef || audioA1.some(c => c.origin))
      ? `<button type="button" class="aud-fold aud-rematch${stale ? ' stale' : ''}" title="${stale ? '舞蹈的音乐有变化，点击按现在的舞蹈重新匹配（自己选的音乐保留）' : '按舞蹈自带的音乐重新匹配（自己选的音乐保留）'}">↻</button>` : ''
    if (l1) l1.innerHTML = `<div class="mr-head"><span class="mr-title">音乐剪辑</span></div>`
      + `<span class="aud-btns"><button type="button" class="aud-fold aud-pick" aria-expanded="${sourceMusicExpanded}" aria-label="${sourceMusicExpanded ? '收起' : '展开'}原曲素材行" title="${sourceMusicExpanded ? '收起' : '展开'}原曲素材行"><svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${sourceMusicExpanded ? 'm5 12 5-5 5 5' : 'm5 8 5 5 5-5'}"/></svg></button><button type="button" class="aud-fold${a2Folded ? '' : ' on'}" title="${a2Folded ? '展开各机器人的舞蹈音乐参考轨（参考轨）' : '收起参考轨'}">${a2Folded ? '▸' : '▾'}参考</button>${rematch}<button type="button" class="aud-toggle${a1On ? ' on' : ''}" data-track="A1" title="音乐轨：${a1On ? '当前输出到现场，点击静音' : '当前静音，点击输出到现场'}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4Z"/>${a1On ? '<path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>' : '<path d="m16 9 5 6m0-6-5 6"/>'}</svg></button></span>`
    syncSourceMusic()
  }
  {
    // 音轨的"输出/静音"开关、参考轨 收起/展开、音乐轨 片段的 ×
    el.addEventListener('click', (e) => {
      const refAdd = e.target.closest('.a-ref-add')
      if (refAdd) {
        e.preventDefault(); e.stopPropagation()
        if (refAdd.disabled) return
        const clip = refAdd.closest('.a-clip.trk2')
        const si = +clip.dataset.si, bi = +clip.dataset.bi, ci = +clip.dataset.ci
        // 保留音乐在舞蹈内部的偏移及舞蹈被裁剪后的时间位置，不强制贴到舞蹈起点。
        audioPlan = computeAudioPlan()
        const sg = audioPlan.a2[si]?.find(s => s.bi === bi && s.ci === ci)
        if (!sg || clashInTrack(sg.from, sg.srcEnd - sg.srcStart)) { renderAudioSection(); return }
        const before = el.__musicSourceSnapshot?.()
        if (copyRefToMusicTrack(si, bi, ci, sg.from) && before != null) el.__musicSourceRemember?.(before)
        return
      }
      const t = e.target.closest('.aud-toggle')
      if (t) {
        const k = t.getAttribute('data-track')
        if (k === 'A1') a1On = !a1On
        else { const n = t.getAttribute('data-n'); if (a2On.has(n)) a2On.delete(n); else a2On.add(n) }
        renderAudioSection(); return
      }
      if (e.target.closest('.aud-pick')) { sourceMusicExpanded=!sourceMusicExpanded; $('musicLaneP').classList.toggle('source-collapsed',!sourceMusicExpanded);renderAudioSection();positionProgramPlayhead();return }
      if (e.target.closest('.aud-rematch')) { rematchMusic(); return }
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
      if (e.target.closest?.('.a-ref-add')) { e.preventDefault(); return }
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
    if(chipDrag){chipDrag.draggable=false;chipDrag.title=''}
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
  // 灯光轨按灯组分泳道（全部灯 / 左侧 / 前排…，按地图灯位自动归组，不写死灯号），每条泳道里是一段一段的长条，
  // 每段 = 一个灯光场景，从 t 开始持续 dur 秒。下面的泳道覆盖上面的；分组泳道的空档 = 不接管、沿用上面，
  // 「全部灯」的空档 = 熄灯（轨道上画成灰色斜纹，明确看得到）。
  // 简单模式：选模板 + 配色 + 热烈程度，按音乐段落和队形变换点自动铺满，见 lib/lightPlan.js；生成的也是普通灯光段。
  let lightCues = (program.value?.lightCues || []).map((c, i) => ({ id: i + 1, fade: 1, note: '', lane: 'all', ...c, scene: normalizeScene(c.scene) }))
  // 旧版自动生成的段名是「舞蹈 / 段落名 · 效果」：段落名挪到 plan.label，名字只留灯光效果
  lightCues.forEach(c => {
    // 旧版允许 16 拍一周期；现在最长为 8 拍，载入时直接归一，避免界面没有对应选项。
    if (c.scene.cycleBeats === 16) {
      c.scene.cycleBeats = 8
      if (c.scene.cycle > 0) c.scene.cycle /= 2
      if (c.plan?.motion === 'c16') c.plan.motion = 'c8'
    }
    if (!c.plan || c.plan.label !== undefined) return
    const i = c.name.indexOf(' · ')
    if (i > 0 && c.name.slice(i + 3) === sceneSummary(c.scene)) { c.plan = { ...c.plan, label: c.name.slice(0, i) }; c.name = effectName(c.scene) }
  })
  lightCues.sort((a, b) => a.t - b.t)
  // 旧数据只有开始时间：时长取到同一泳道的下一段
  lightCues.forEach(c => { if (!(c.dur > 0)) { const nx = lightCues.find(o => o !== c && o.lane === c.lane && o.t > c.t); c.dur = nx ? Math.max(0.5, nx.t - c.t) : 3 } })
  const savedLanes = program.value?.lightLanes || []
  let lightLanes = (savedLanes.length && !savedLanes.includes('all') ? [...new Set([...savedLanes, ...lightCues.map(c => c.lane)])] : [...new Set(['all', ...savedLanes, ...lightCues.map(c => c.lane)])]).filter(k => LIGHT_GROUPS.some(g => g.key === k))
  // 灯光轨两种状态：合在一起（一条，所有灯一样）或拆开（顶部、落地各一条，各排各的）。没有「全部灯」叠在分组上面那一层
  const isSplit = () => !lightLanes.includes('all')
  const SPLIT_GROUPS = () => ['hang', 'floor'].filter(k => !boundLights.value.length || groupLights(simMap.value, boundLights.value, k).length)
  let lightPlan = { ...defaultPlan(), ...(program.value?.lightPlan || {}) }
  if (lightPlan.motion) Object.keys(lightPlan.motion).forEach(k => {
    if (lightPlan.motion[k] === 'c16') lightPlan.motion[k] = 'c8'
  })
  // 旧版本曾保存过 1（“适中”），现在界面只保留收着 / 热烈两档，打开时归一到收着。
  lightPlan.energy = 0 // 「热烈程度」开关已去掉：强弱看风格（柔和 → 明快 → 热烈），这里固定收着
  lightMode.value = lightPlan.mode
  // 自动生成的段按这组灯能做的来排，段名也跟着变。混装时只去掉没有一盏灯能做的；部分灯能做的留着，放的时候每盏灯各按各的能力
  function fitCuesToFixtures(cues) {
    cues.forEach(c => {
      const f = capsForLane(c.lane)
      if (!f) return
      const n = groupLights(simMap.value, boundLights.value, c.lane).length || 2
      const fit = adaptScene(c.scene, f.some, n)
      if (fit !== c.scene) { c.scene = { ...fit, preset: '' }; c.name = cardName(c.scene) }
    })
    return cues
  }
  let lightSeq = lightCues.length + 1
  const MIN_LIGHT_DUR = 0.5
  const lightEnd = c => c.t + c.dur
  const laneCues = lane => lightCues.filter(c => c.lane === lane).sort((a, b) => a.t - b.t)
  function lightNeighbors(c) {
    const list = laneCues(c.lane), i = list.indexOf(c)
    return { prev: list[i - 1], next: list[i + 1] }
  }
  const MOVE_GLYPH = { none: '●', sweep: '↔', nod: '↕', circle: '◯', figure8: '∞', random: '✳', step: '⋯' }
  const nameIn = (list, key) => (list.find(x => x.key === key) || list[0]).label
  const escL = v => String(v ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))
  const groupCountText = key => boundLights.value.length ? ` · ${groupLights(simMap.value, boundLights.value, key).length} 台` : ''
  // 亮度曲线：段内亮度随时间的变化画成面积图（呼吸=波浪、频闪=密集竖条、跟拍=对齐节拍的尖峰）
  function envelopePath(scene, dur, wpx) {
    const n = Math.max(8, Math.min(240, Math.round(wpx / 3)))
    const env = sceneEnvelope(scene, dur, n)
    return 'M0,100 ' + env.map((v, i) => `L${(i / n * wpx).toFixed(1)},${(100 - v * 90).toFixed(1)}`).join(' ') + ` L${wpx.toFixed(1)},100 Z`
  }
  function cueHtml(c) {
    const sc = c.scene, wpx = c.dur * PX_PER_SEC, dark = isBlackout(sc), simple = lightMode.value === 'simple', ds = displayScene(sc)
    const tip = `「${c.name}」· ${groupLabel(c.lane)} · ${fmt(c.t)}–${fmt(lightEnd(c))} · ${dark ? '熄灯' : sceneSummary(sc) + ' · 照向' + targetLabel(sc.target)}，渐变 ${c.fade}s${c.note ? ' · ' + c.note : ''} —— `
      + (simple && c.plan ? '单击换效果或细调，拖动整段调整位置或顺序，拖右边缘调整和下一段的分界，右键删除' : '单击编辑，拖动整段调整位置或顺序，拖右边缘改时长，右键删除')
      + (c.plan?.why?.reason ? `\n依据：${[c.plan.why.span, c.plan.why.reason].filter(Boolean).join(' · ')}` : '')
    const ticks = beatStepTimes(sc, c.dur).slice(1).map(t => `<i class="lc-tick" style="left:${(t * PX_PER_SEC).toFixed(1)}px"></i>`).join('')
    const capHint = dark ? '' : laneCapHint(c.lane, sc)
    return `<div class="light-cue${dark ? ' blackout' : ''}${simple ? ' simple' : ''}" style="left:${c.t * PX_PER_SEC}px;width:${wpx}px;--lc:${ds.color}" data-id="${c.id}" title="${escL(tip)}">`
      + (dark ? '' : `<span class="lc-strip" style="background:${colorSwatchCss(ds)}"></span><svg class="lc-env" viewBox="0 0 ${wpx.toFixed(1)} 100" preserveAspectRatio="none" aria-hidden="true"><path d="${envelopePath(sc, c.dur, wpx)}"/></svg>`)
      + ticks
      + `<span class="light-cue-fade" style="width:${Math.min(c.fade, c.dur) * PX_PER_SEC}px"></span>`
      + (dark ? '' : `<span class="light-cue-fadegrip" style="left:${Math.min(c.fade, c.dur) * PX_PER_SEC}px" title="拖动调过渡：从上一段慢慢变过来用几秒（现在 ${c.fade || 0} 秒，拖到最左 = 直接切换）"></span>`)
      + `<span class="lc-move" title="${dark ? '熄灯' : nameIn(MOVES, sc.move)}">${dark ? '⏻' : MOVE_GLYPH[sc.move] || '●'}</span>`
      // 段名 = 效果卡片名（自己起过名字的照旧）；声控开着时后面挂一个 ♪，不再跟一行淡字效果说明
      + `<span class="light-cue-name">${escL(c.customName ? c.name : cardName(sc))}</span>`
      + (!dark && (sc.sound?.light && sc.sound.light !== 'steady' || sc.rhythm === 'beat') ? '<span class="light-cue-sound" title="声控：亮度跟着拍子">♪</span>' : '')
      + (capHint ? `<span class="light-cue-swap" title="${escL(capHint)}">替</span>` : '')
      + (c.plan?.tuned ? '<span class="light-cue-tuned" title="你调整过这一段，重新生成时会保留">✎</span>' : '')
      + (simple
        ? '<span class="light-cue-resize left" title="拖动调整这一段和上一段的分界"></span><span class="light-cue-resize" title="拖动调整这一段和下一段的分界"></span>'
        : `<button type="button" class="light-cue-del" data-del="${c.id}" title="删除「${escL(c.name)}」">×</button><span class="light-cue-resize left" title="拖动改时长"></span><span class="light-cue-resize" title="拖动改时长"></span>`)
      + '</div>'
  }
  // 「全部灯」泳道里没有段的时间 = 熄灯，画成灰色斜纹，不再是看不见的空白
  function gapHtml(list) {
    if (!list.length) return ''
    const out = [], total = totalTrackDur()
    let cur = 0
    list.forEach(c => { if (c.t - cur > 0.3) out.push([cur, c.t]); cur = Math.max(cur, lightEnd(c)) })
    if (total - cur > 0.3) out.push([cur, total])
    return out.map(([a, b]) => `<div class="light-gap" style="left:${a * PX_PER_SEC}px;width:${(b - a) * PX_PER_SEC}px" title="${fmt(a)}–${fmt(b)} 没有灯光段 = 熄灯">${(b - a) * PX_PER_SEC > 44 ? '熄灯' : ''}</div>`).join('')
  }
  // 「全部灯」泳道上标出被细分泳道接管的时间：全被接管 = 灰掉「被覆盖」；接管一部分 = 顶上一条细带写明「全部灯」这时只管谁；
  // 空档里只剩一部分灯熄灭时写「落地熄灯」之类，不再笼统写「熄灯」
  const restLabel = keys => {
    const k = keys.join(',')
    return { hang: '落地', floor: '顶部', left: '右边', right: '左边' }[k] || '其余灯'
  }
  function coverSegs(allList) {
    const groups = lightLanes.filter(k => k !== 'all').map(k => ({ k, list: laneCues(k) })).filter(g => g.list.length)
    const total = totalTrackDur(), lights = boundLights.value
    const pts = [...new Set([0, total, ...[allList, ...groups.map(g => g.list)].flat().flatMap(c => [c.t, lightEnd(c)])])].filter(x => x >= 0 && x <= total).sort((a, b) => a - b)
    const segs = []
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], m = (a + b) / 2
      const keys = groups.filter(g => g.list.some(c => m >= c.t && m < lightEnd(c))).map(g => g.k)
      const on = allList.some(c => m >= c.t && m < lightEnd(c))
      let full = false
      if (keys.length) {
        if (lights.length) { const got = new Set(keys.flatMap(k => groupLights(simMap.value, lights, k))); full = lights.every(l => got.has(l)) }
        else full = ['hang', 'floor'].every(k => keys.includes(k)) || ['left', 'right'].every(k => keys.includes(k))
      }
      const state = !keys.length ? (on ? '' : 'dark') : full ? 'full' : on ? 'part' : 'partdark'
      const label = state === 'part' || state === 'partdark' ? restLabel(keys) : ''
      const last = segs[segs.length - 1]
      if (last && last.state === state && last.label === label && Math.abs(last.b - a) < 1e-6) last.b = b
      else segs.push({ a, b, state, label })
    }
    return segs
  }
  function allLaneMarksHtml(list) {
    if (!list.length) return ''
    return coverSegs(list).filter(g => g.state && g.b - g.a > 0.05).map(({ a, b, state, label }) => {
      const pos = `left:${a * PX_PER_SEC}px;width:${(b - a) * PX_PER_SEC}px`, wide = (b - a) * PX_PER_SEC > 52, span = `${fmt(a)}–${fmt(b)}`
      if (state === 'dark') return `<div class="light-gap" style="${pos}" title="${span} 没有灯光段 = 熄灯">${wide ? '熄灯' : ''}</div>`
      if (state === 'partdark') return `<div class="light-gap" style="${pos}" title="${span} 「全部灯」没有段：${label}熄灯，其余灯听下面的细分泳道">${wide ? label + '熄灯' : ''}</div>`
      if (state === 'full') return `<div class="light-cover" style="${pos}" title="${span} 所有灯都被下面的细分泳道接管，「全部灯」这段不生效">${wide ? '被覆盖' : ''}</div>`
      return `<div class="light-cover part" style="${pos}" title="${span} 有灯被下面的细分泳道接管，「全部灯」这段只管${label}">${wide ? '只管' + label : ''}</div>`
    }).join('')
  }
  // 展开子轨：运动 / 颜色 / 亮度 分三行看（跟编辑弹窗里「细调」的分层一一对应），单击仍打开编辑
  const modeSwitchHtml = simple => `<span class="light-mode-switch"><button type="button" data-lmode="simple" class="${simple ? 'on' : ''}" title="选择风格并自动铺满灯光轨">自动生成</button></span>`
  const planIsStale = () => !!lightPlan.sig && planSig() !== lightPlan.sig
  // 自动挡下「灯光」这条轨只有一条泳道：控制（自动/手动、方案菜单）都放进它左边的标签格，不再单独占一行
  function autoLabelHtml(lane = 'all') {
    const tpl = planTemplate(lightPlan.template), pal = PALETTES.find(x => x.key === lightPlan.palette) || PALETTES[0], stale = planIsStale()
    const detail = `${tpl.label} · ${pal.label}`
    const sub = laneSubText(lane)
    const add = `<button type="button" class="cue-mark-add-btn light-add-cue" data-lane-act="add" data-lane="${lane}" title="添加灯光">＋</button>`
    const auto = `<span class="light-auto-control">${modeSwitchHtml(true)}<button type="button" class="light-plan-btn${stale ? ' stale' : ''}" data-act="planmenu" title="${detail}${stale ? '（音乐或队形有改动，建议重新生成）' : ''}"><span>${tpl.label}</span><i>▾</i>${stale ? '<b></b>' : ''}</button></span>`
    return `<div class="light-auto-top"><span class="light-lane-name">灯光${sub ? `<small>${sub}</small>` : ''}</span></div>`
      + `<div class="lbl-btns">${add}${auto}${splitBtnHtml()}</div>`
  }
  function laneRowHtml(lane, simple) {
    const list = laneCues(lane), w = laneWidthPx(), first = lane === lightLanes[0], auto = simple && first
    const btns = (simple ? '' : `<button type="button" class="cue-mark-add-btn light-add-cue" data-lane-act="add" data-lane="${lane}" title="添加灯光">＋</button>`
      + (lane === 'all' || isSplit() ? '' : `<button type="button" class="light-lane-x" data-lane-act="remove" data-lane="${lane}" title="移除这条泳道">×</button>`))
    const empty = lane === 'all' || isSplit()
      ? (simple ? '点上面的「换方案…」选一个模板，自动铺满整首' : '还没有灯光，点左侧「＋」新增一段；没有灯光段的时间这组灯熄灭')
      : '这组灯还没单独编排；空着 = 沿用「全部灯」'
    const marks = isSplit() ? gapHtml(list) : lane === 'all' ? (simple || lightLanes.length === 1 ? gapHtml(list) : allLaneMarksHtml(list)) : ''
    const body = marks + list.map(cueHtml).join('') + (list.length ? '' : `<span class="cue-empty-hint light-empty-hint">${empty}</span>`)
    // 手动模式的「全部灯」这一行兼做灯光的标题行（不再单独占一行）：第一行 灯光 · 段数 ⓘ ··· ＋ ⇪，第二行 自动|手动 ＋灯组 ▶
    const label = auto ? autoLabelHtml(lane) : first ? proHeadHtml(btns, lane) : `<span class="light-lane-name">${groupLabel(lane)}<small>${groupCountText(lane)}</small></span><span class="light-row-btns">${btns}</span>`
    return `<div class="track-row light-lane-row${auto ? ' auto' : ''}" data-lane="${lane}"><div class="track-label light-lane-label">${label}</div>`
      + `<div class="track-lane light-lane" style="width:${w}px">${body}<i class="light-snap-guide"></i></div></div>`
  }
  // 还没有任何灯光段时：跟音乐轨、队形轨的空状态一个样——一行虚线占位，一个主操作 + 一个次要入口。
  // 为什么预览里看不到灯光：按当前场地类型说清楚怎么补
  function lightNoSimNote() {
    if (lightSimReady.value) return ''
    if (boundMap.value) return boundMap.value.siteLength && boundMap.value.siteWidth ? '当前地图没有灯位，在右边「演出场地」的「灯位」里添加' : '当前地图没填场地尺寸，预览里看不到灯光'
    if (activeSizeVenue.value) return '当前模拟场地没有灯位，在右边「演出场地」里点「＋ 加一盏」'
    return '先选好场地并放好灯位，预览里才看得到灯光'
  }
  // 没放音乐、没绑地图都是正常情况，不当警告；只有"预览里看不到灯光"这一条后果值得提一句，用淡灰字。
  function musicEmptyHtml() {
    const ico = d => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
    const pick = ico('<path d="M4 6h16M4 12h10M4 18h7"/><path d="M17 15l3 3-3 3"/>')
    const spark = ico('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/>')
    const hasRef = audioPlan.a2.some(x => x.length)
    return `<div class="music-empty-zone"><span class="lz-ico">!</span><span class="lz-title">还没有音乐</span>`
      + `<button type="button" class="lz-primary" data-act="musicauto" ${hasRef ? '' : 'disabled'} title="${hasRef ? '按下面舞蹈自带的音乐，对着时间自动铺进音乐轨' : '下面的舞蹈都没有自带音乐'}">${spark}自动匹配</button><span class="lz-or">或</span>`
      + `<button type="button" class="lz-secondary" data-act="musicpick" title="在下面展开选曲：选歌、裁一段，再放进音乐轨，也能上传音乐">${pick}自选音乐</button>`
      + `<span class="lz-note">${hasRef ? '自动匹配：用舞蹈自带的音乐' : '舞蹈没有自带音乐，请自己选一首'}</span></div>`
  }
  function lightEmptyHtml() {
    const note = lightNoSimNote()
    const ico = d => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
    const spark = ico('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>')
    const knobs = ico('<path d="M3 6h9M18 6h3M3 12h3M12 12h9M3 18h11M20 18h1"/><circle cx="15" cy="6" r="2.2"/><circle cx="9" cy="12" r="2.2"/><circle cx="17" cy="18" r="2.2"/>')
    return `<div class="light-empty-zone"><span class="lz-ico">!</span><span class="lz-title">还没有灯光</span>`
      + `<button type="button" class="lz-primary" data-act="plan" title="选一个风格（热烈 / 抒情 / 节庆…），按音乐自动铺满整首；生成后点某一段就能换效果">${spark}自动生成</button><span class="lz-or">或</span>`
      + `<button type="button" class="lz-secondary" data-act="manual" title="自己一段一段加：选效果、颜色、照向">${knobs}手动设置</button>`
      + (note ? `<span class="lz-note">${note}</span>` : '') + `</div>`
  }
  // 右键灯光段：弹一个小菜单（编辑 / 删除）。菜单挂在 body 上，样式直接写在元素上（不受组件样式作用域影响）。
  let lightMenuEl = null
  function closeLightMenu() { if (lightMenuEl) { lightMenuEl.remove(); lightMenuEl = null } }
  // 通用小菜单：items = [{ label, danger?, accent?, fn }] 或 { hint } 一行说明文字
  function showLightMenuAt(x, y, title, items) {
    closeLightMenu()
    const m = document.createElement('div')
    m.style.cssText = 'position:fixed;z-index:200;min-width:150px;max-width:260px;padding:4px;background:#fff;border:1px solid #d6dbe4;border-radius:var(--ui-radius, 4px);box-shadow:0 8px 24px rgba(15,23,42,.18);font-size:12.5px;'
    if (title) {
      const head = document.createElement('div')
      head.textContent = title
      head.style.cssText = 'padding:5px 10px 6px;font-size:11.5px;color:#94a3b8;border-bottom:1px solid #eef1f5;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;'
      m.appendChild(head)
    }
    items.forEach(it => {
      if (it.hint) {
        const h = document.createElement('div')
        h.textContent = it.hint
        h.style.cssText = 'padding:6px 10px 4px;margin-top:3px;border-top:1px solid #eef1f5;font-size:11px;line-height:1.45;color:#94a3b8;'
        m.appendChild(h)
        return
      }
      const b = document.createElement('button')
      b.type = 'button'; b.textContent = it.label
      const col = it.danger ? '#dc2626' : it.accent ? '#b45309' : '#1f2937'
      b.style.cssText = 'display:block;width:100%;padding:7px 10px;border:0;border-radius:var(--ui-radius, 4px);background:none;text-align:left;cursor:pointer;font-size:12.5px;color:' + col + (it.accent ? ';font-weight:700' : '')
      b.onmouseenter = () => { b.style.background = it.danger ? '#fdecec' : it.accent ? '#fff8e6' : '#f1f5f9' }
      b.onmouseleave = () => { b.style.background = 'none' }
      b.onclick = () => { closeLightMenu(); it.fn() }
      m.appendChild(b)
    })
    document.body.appendChild(m)
    const r = m.getBoundingClientRect() // 别超出窗口
    m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px'
    m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px'
    lightMenuEl = m
  }
  // 右键灯光段直接删除
  function openLightMenu(e, id) {
    e.preventDefault()
    e.stopPropagation()
    deleteLightCue(id)
  }
  const onLightMenuAway = (e) => { if (lightMenuEl && !lightMenuEl.contains(e.target)) closeLightMenu() }
  const onLightMenuKey = (e) => { if (e.key === 'Escape') closeLightMenu() }
  document.addEventListener('pointerdown', onLightMenuAway, true)
  document.addEventListener('keydown', onLightMenuKey)
  window.addEventListener('scroll', closeLightMenu, true)
  cleanupFns.push(() => { closeLightMenu(); document.removeEventListener('pointerdown', onLightMenuAway, true); document.removeEventListener('keydown', onLightMenuKey); window.removeEventListener('scroll', closeLightMenu, true) })
  // 切到仿真预览（3D 舞台，灯光在这里看），播放头落在有灯光的地方——生成 / 编排完马上能看到效果。俯视预览暂不画灯光。
  function showLightPreview() {
    showLightSim.value = true
    focusedPreview = 'sim3d'
    renderPreviewTabs(); layoutPreviews()
    requestAnimationFrame(ensureSim3d)
    const first = lightCues[0]
    if (first && !lightCues.some(c => playheadSec >= c.t && playheadSec < lightEnd(c))) seekProgram(first.t + 0.1)
    $('previewTabbar')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  function proHeadHtml(btns, lane = 'all') {
    const sub = laneSubText(lane)
    return `<div class="light-row-header" title="拖动灯光段换位置，拖右边缘改长短"><span class="light-row-title">灯光</span>${sub ? `<small>${sub}</small>` : ''}</div>`
      + `<div class="lbl-btns">${btns}${modeSwitchHtml(false)}${splitBtnHtml()}</div>`
  }
  // 第一条泳道标签里的小字：合在一起时写它管哪些灯，拆开后写这是哪一组
  function laneSubText(lane) {
    if (lane !== 'all') return `${groupLabel(lane)}${groupCountText(lane)}`
    return ''
  }
  // 拆开 / 合在一起：顶部、落地两组灯要不要各排各的
  function splitBtnHtml() {
    if (isSplit()) return `<button type="button" class="lbl-btn light-group-toggle" data-act="merge" title="合成一条：所有灯用同一套效果（保留顶部这条的内容）" aria-label="合并灯组">合</button>`
    return SPLIT_GROUPS().length > 1 ? `<button type="button" class="lbl-btn light-group-toggle" data-act="split" title="拆成顶部、落地两条，各排各的；先各复制一份现在的效果" aria-label="拆分灯组">拆</button>` : ''
  }
  function renderLightRow() {
    lightCuesView.value = lightCues.map(c => ({ ...c, scene: { ...c.scene } }))
    lightLanesView.value = [...lightLanes]
    const simple = lightMode.value === 'simple'
    const labelWrap = el.querySelector('#lightRowWrap .light-row-label')
    if (labelWrap) {
      // 空的时候不问"用哪种方式"（右边的占位里已经给了入口）；有了灯光段，才需要在两种编辑方式之间切换
      const status = lightCues.length ? `已配置 ${lightCues.length} 段` : ''
      // 所有标签同一套：第一行标题（旁边淡字状态），第二行这条轨道的全部按钮排成一排
      labelWrap.innerHTML = `<div class="light-row-header"><span class="light-row-title">灯光</span>${status ? `<small>${status}</small>` : ''}</div>`
        + (lightCues.length ? `<div class="lbl-btns">${modeSwitchHtml(simple)}${splitBtnHtml()}</div>` : '')
      labelWrap.querySelectorAll('[data-act="toggletrack"]').forEach(b => b.addEventListener('click', () => {
        lightTrackExpanded.value = !lightTrackExpanded.value
        renderLightRow()
      }))
      labelWrap.querySelectorAll('[data-lmode]').forEach(b => b.addEventListener('click', () => setLightMode(b.dataset.lmode)))
      labelWrap.querySelector('[data-act="seelight"]')?.addEventListener('click', () => showLightPreview())
      labelWrap.querySelector('[data-act="split"]')?.addEventListener('click', splitLanes)
      labelWrap.querySelector('[data-act="merge"]')?.addEventListener('click', mergeLanes)
    }
    const head = $('lightRow')
    const wrapRow = $('lightRowWrap')
    if (wrapRow) {
      // 自动模式展开时仍沿用原来的紧凑布局；收起时保留这一行作为入口。
      // 有灯光段时，标题并进第一条泳道的标签里（自动 / 手动都是），这一行只在还没有灯光时显示空状态
      wrapRow.style.display = lightCues.length ? 'none' : ''
      wrapRow.classList.toggle('is-collapsed', !lightTrackExpanded.value)
    }
    if (head) {
      head.classList.toggle('is-collapsed', !lightTrackExpanded.value)
      head.style.width = laneWidthPx() + 'px'
      head.classList.toggle('is-empty', !lightCues.length)
      if (!lightCues.length) {
        head.innerHTML = lightEmptyHtml()
      } else if (simple) {
        head.innerHTML = ''
      } else {
        // 按钮都在左边标签里，这一行只留一句淡字提示，细节放 ⓘ 的悬停说明
        head.innerHTML = `<div class="light-head-bar"><span class="light-head-hint" title="顶部 / 落地泳道有段时，这组灯听它的，「全部灯」那段灰掉；它们的空档 = 沿用「全部灯」；「全部灯」的空档 = 熄灯。左右差异用多灯配合（镜像、单双、依次）做。拖动时会吸附到节拍、队形变换点和舞蹈块的边界。">拖动换位置，拖右边缘改长短 ⓘ</span></div>`
      }
      head.querySelector('[data-act="plan"]')?.addEventListener('click', () => openPlanModal())
      head.querySelector('[data-act="manual"]')?.addEventListener('click', () => { lightMode.value = 'pro'; lightPlan.mode = 'pro'; addLightCue('all') })
      head.querySelector('[data-act="regen"]')?.addEventListener('click', () => analyseTrackMusic().then(() => { regenerateLights(); toast('已按当前方案重新生成灯光') }))
    }
    const rows = $('lightLaneRows')
    if (!rows) return
    rows.classList.toggle('is-collapsed', !lightTrackExpanded.value)
    rows.innerHTML = lightCues.length ? lightLanes.map(lane => laneRowHtml(lane, simple)).join('') : '' // 空的时候只显示上面的引导卡
    rows.querySelectorAll('[data-lmode]').forEach(b => b.addEventListener('click', () => setLightMode(b.dataset.lmode)))
    rows.querySelector('[data-act="seelight"]')?.addEventListener('click', () => showLightPreview())
    rows.querySelector('[data-act="split"]')?.addEventListener('click', splitLanes)
    rows.querySelector('[data-act="merge"]')?.addEventListener('click', mergeLanes)
    rows.querySelectorAll('[data-act="toggletrack"]').forEach(b => b.addEventListener('click', () => {
      lightTrackExpanded.value = !lightTrackExpanded.value
      renderLightRow()
    }))
    rows.querySelector('[data-act="planmenu"]')?.addEventListener('click', e => {
      const r = e.currentTarget.getBoundingClientRect(), stale = planIsStale()
      showLightMenuAt(r.left, r.bottom + 4, '灯光方案', [
        { label: '换方案…', fn: () => openPlanModal() },
        { label: stale ? '重新生成（音乐或队形有改动）' : '重新生成', accent: stale, fn: () => analyseTrackMusic().then(() => { regenerateLights(); toast('已按当前方案重新生成，你调整过的地方保留了') }) },
        ...(Object.keys(lightPlan.tweaks || {}).length || Object.keys(lightPlan.times || {}).length || Object.keys(lightPlan.overrides || {}).length || Object.keys(lightPlan.motion || {}).length
          ? [{ label: '清除我的调整，重新生成', fn: () => { lightPlan.tweaks = {}; lightPlan.times = {}; lightPlan.overrides = {}; lightPlan.motion = {}; analyseTrackMusic().then(() => { regenerateLights(); toast('已清除调整，按方案重新生成') }) } }] : []),
        ...(lightSimReady.value ? [{ label: '▶ 看灯光效果', fn: () => showLightPreview() }] : []),
        { label: '发送到灯光台', fn: () => consoleSend('load', playheadSec, true).then(d => toast(d.page_online ? '已发到灯光台' : '已发到灯光台服务，但控制台网页没打开')).catch(e => toast('发送失败：' + e.message + '（可以改用「导出 JSON」）')) },
        { label: '导出 JSON（灯光台离线时用）', fn: () => exportLightTrack() },
        { hint: (lightPlan.basis ? '分段依据：' + lightPlan.basis + '。' : '') + '点某一段可以换效果或细调，拖动整段调整位置或顺序，拖右边缘调整分界；调整过的地方重新生成时会保留。' },
      ])
    })
    rows.querySelectorAll('.light-cue').forEach(elm => bindLightCueDrag(elm, +elm.getAttribute('data-id')))
    rows.querySelectorAll('.light-cue-del').forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); deleteLightCue(+btn.getAttribute('data-del')) }))
    rows.querySelectorAll('.light-cue').forEach(elm => elm.addEventListener('contextmenu', e => openLightMenu(e, +elm.dataset.id)))
    rows.querySelectorAll('[data-lane-act]').forEach(btn => btn.addEventListener('click', () => {
      const lane = btn.dataset.lane, act = btn.dataset.laneAct
      if (act === 'add') addLightCue(lane)
      else if (act === 'remove') removeLightLane(lane)
      else if (act === 'export') consoleSend('load', playheadSec, true).then(d => toast(d.page_online ? '已发到灯光台' : '已发到灯光台服务，但控制台网页没打开')).catch(() => { exportLightTrack(); toast('连不上灯光台，已改为导出 JSON') })
    }))
    positionProgramPlayhead() // 这一块的行数 / 行高变了，播放头竖线跟着重新量一下
    scheduleConsoleSync()
    scheduleAutoPublish()
  }
  // 新增一段：依次接在这条泳道最后一段后面（跟队形、舞蹈块一样往后排），沿用上一段的效果；
  // 分组泳道的第一段从播放头开始（通常是想在某个时刻让这组灯单独做点什么）
  function addLightCue(lane = 'all') {
    // 「＋灯光」本身就是手动编排入口，不再额外要求用户先切一次“手动”。
    if (lightMode.value === 'simple') { lightMode.value = 'pro'; lightPlan.mode = 'pro' }
    const list = laneCues(lane), last = list[list.length - 1]
    const t = last ? lightEnd(last) : lane === 'all' ? 0 : Math.max(0, Math.round(playheadSec * 2) / 2)
    const id = lightSeq++
    const scene = last ? { ...last.scene, lights: null } : defaultScene()
    lightCues.push({ id, t, dur: 4, name: (lane === 'all' ? '灯光' : groupLabel(lane)) + id, fade: last ? 0.5 : 1, note: '', lane, scene })
    renderLightRow()
    openLightCueModal(id)
    toast(`已在「${groupLabel(lane)}」${fmt(t)} 接上一段灯光`)
  }
  // 在「全部灯」的基础上加一条细分灯组；新泳道先留空，空档继续沿用全部灯的效果。
  function deleteLightCue(id) {
    const c = lightCues.find(x => x.id === id)
    lightCues = lightCues.filter(x => x.id !== id)
    renderLightRow()
    if (c) toast('已删除「' + c.name + '」')
  }
  // 拆开：顶部、落地各一条，先把现在的效果各复制一份（自动挡直接按方案给两组各生成一套，顶部动、落地铺色）
  function splitLanes() {
    const groups = SPLIT_GROUPS()
    if (groups.length < 2) return
    if (lightMode.value === 'simple' && lightCues.some(c => c.plan)) {
      lightLanes = groups
      regenerateLights()
    } else {
      const base = lightCues.filter(c => c.lane === 'all')
      lightCues = lightCues.filter(c => c.lane !== 'all' && groups.includes(c.lane))
      groups.forEach(g => base.forEach(c => {
        if (lightCues.some(o => o.lane === g && o.t < lightEnd(c) - 1e-6 && lightEnd(o) > c.t + 1e-6)) return
        lightCues.push({ ...c, id: lightSeq++, lane: g, scene: { ...c.scene, lights: null }, plan: c.plan ? { ...c.plan, okey: `${c.plan.okey ?? c.plan.section}@${g}` } : c.plan })
      }))
      lightLanes = groups
      renderLightRow()
    }
    toast('已拆开：顶部、落地各一条，各排各的')
  }
  // 合在一起：保留第一条（顶部）的内容当所有灯的效果，其他组的段删掉
  function mergeLanes() {
    const keep = lightLanes[0], drop = lightCues.filter(c => c.lane !== keep).length
    if (drop && !window.confirm(`合在一起后所有灯用「${groupLabel(keep)}」这条的效果，其他组的 ${drop} 段会删掉。继续？`)) return
    if (lightMode.value === 'simple' && lightCues.some(c => c.plan)) { lightLanes = ['all']; regenerateLights() }
    else {
      lightCues = lightCues.filter(c => c.lane === keep).map(c => ({ ...c, lane: 'all', scene: { ...c.scene, lights: null } }))
      lightLanes = ['all']
      renderLightRow()
    }
    toast('已合在一起：所有灯用同一套效果')
  }
  function removeLightLane(lane) {
    const n = laneCues(lane).length
    if (n && !window.confirm(`「${groupLabel(lane)}」泳道里有 ${n} 段灯光，移除泳道会一起删掉。继续？`)) return
    lightCues = lightCues.filter(c => c.lane !== lane)
    lightLanes = lightLanes.filter(k => k !== lane)
    renderLightRow()
  }
  // 吸附点：时间轴两端、播放头、队形变换点、舞蹈块边界、其他灯光段边界（强吸附），再是节拍（弱吸附）。
  // 节拍按音乐轨每个片段自己的 BPM 对齐原曲里的拍子铺（音乐轨空就用舞蹈自带音乐）；不用音乐时按手动 BPM 从 0 铺。
  function formationTimesNow() {
    return cueEnabled() ? formationCues.map((_, i) => i).filter(i => i > 0).map(cueStartTime).filter(t => Number.isFinite(t)) : []
  }
  function lightSnapPoints(except) {
    const strong = [0, totalTrackDur(), playheadSec, ...formationTimesNow()]
    slots.forEach(sl => sl.blocks.forEach(b => { const st = Number(b.start) || 0; strong.push(st, st + blockDur(b)) }))
    lightCues.forEach(c => { if (c !== except) strong.push(c.t, lightEnd(c)) })
    const beats = []
    const addBeats = (musicIndex, srcStart, srcEnd, from, bpm) => {
      bpm = bpm || musicOptions[musicIndex]?.bpm
      if (!bpm) return
      const step = 60 / bpm, first = Math.ceil(srcStart / step) * step - srcStart
      for (let t = from + first; t <= from + (srcEnd - srcStart) + 1e-6 && beats.length < 4000; t += step) beats.push(t)
    }
    audioA1.forEach(a => addBeats(a.manual.musicIndex, a.manual.srcStart, a.manual.srcEnd, a.manual.from))
    // 音乐轨是空的：用各位号舞蹈自带音乐的拍子
    if (!beats.length) slots.forEach(sl => sl.blocks.forEach(b => { if (b.isTransit) return; const d = danceOfBlock(b); if (d) blockAudioSegs(b, d).forEach(sg => addBeats(sg.musicIndex, sg.srcStart, sg.srcEnd, sg.from, sg.bpm)) }))
    if (!beats.length && noMusicMode && manualBpm > 0) for (let t = 0; t <= totalTrackDur() && beats.length < 4000; t += 60 / manualBpm) beats.push(t)
    return { strong, beats }
  }
  const SNAP_PX = 7
  function snapNear(t, pts) {
    const tol = SNAP_PX / PX_PER_SEC
    const near = list => list.reduce((best, p) => Math.abs(p - t) <= tol && (best == null || Math.abs(p - t) < Math.abs(best - t)) ? p : best, null)
    return near(pts.strong) ?? near(pts.beats)
  }
  // 拖整段 = 调整位置；目标处有空位就直接落下，和别的段相交时按落点调整顺序，避免首尾相接的段被“夹死”。
  // 拖右边缘 = 改时长；没拖动 = 单击编辑。拖动时吸附，并画一条吸附线。
  function bindLightCueDrag(elm, id) {
    let dragging = false, moved = false, resizing = false, fading = false, moving = false, startFade = 0, startX = 0, startT = 0, startDur = 0, pts = null, startNextEnd = 0, startPrevT = -1, leftEdge = false, previewT = 0, moveLimit = 0
    const guide = elm.parentElement.querySelector('.light-snap-guide')
    elm.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.light-cue-del')) return
      const c = lightCues.find(x => x.id === id)
      if (!c) return
      startT = c.t; startDur = c.dur; startX = e.clientX; dragging = true; moved = false
      const resizeGrip = e.target.closest('.light-cue-resize')
      const cueRect = elm.getBoundingClientRect()
      leftEdge = !!resizeGrip?.classList.contains('left')
      // 很短的灯光段里，把手不能盖住整个块：主体仍用于移动，只有最左、最右 6px 才用于改时长。
      resizing = !!resizeGrip && (cueRect.width >= 28 || (leftEdge ? e.clientX <= cueRect.left + 6 : e.clientX >= cueRect.right - 6))
      fading = !resizing && !!e.target.closest('.light-cue-fadegrip'); startFade = Number(c.fade) || 0
      moving = !resizing && !fading
      previewT = startT
      // 整段向后移动时允许越过当前节目终点；松手后灯光轨会成为新的总时长。
      // 在按下时固定边界，避免拖动过程中总时长变化导致指针位置漂移。
      moveLimit = Math.max(totalTrackDur(), startT + startDur) + 60
      pts = fading ? [] : lightSnapPoints(c)
      const nx = lightMode.value === 'simple' && resizing && !leftEdge ? lightNeighbors(c).next : null
      startNextEnd = nx && Math.abs(nx.t - lightEnd(c)) < 0.05 ? lightEnd(nx) : 0
      const pv = lightMode.value === 'simple' && resizing && leftEdge ? lightNeighbors(c).prev : null
      startPrevT = pv && Math.abs(lightEnd(pv) - c.t) < 0.05 ? pv.t : -1
      elm.classList.add('dragging')
      elm.setPointerCapture(e.pointerId)
    })
    elm.addEventListener('pointermove', (e) => {
      if (!dragging || !pts) return
      if (Math.abs(e.clientX - startX) > 3) moved = true
      const c = lightCues.find(x => x.id === id)
      if (!c || !moved) return
      const d = (e.clientX - startX) / PX_PER_SEC
      if (fading) {
        // 拖过渡把手：只改这一段从上一段渐变过来的秒数（0 ~ 这段时长），按 0.1 秒取整
        c.fade = Math.round(Math.max(0, Math.min(c.dur, startFade + d)) * 10) / 10
        const w = c.fade * PX_PER_SEC
        elm.querySelector('.light-cue-fade').style.width = w + 'px'
        elm.querySelector('.light-cue-fadegrip').style.left = w + 'px'
        elm.querySelector('.light-cue-fadegrip').dataset.sec = c.fade + ' 秒'
        return
      }
      if (moving) {
        // 先让整块自由跟手；松开后再判断是落入空位，还是与相邻片段交换顺序。
        let t = Math.max(0, Math.min(Math.max(0, moveLimit - startDur), startT + d))
        const a = snapNear(t, pts), b = snapNear(t + startDur, pts)
        let snapAt = null
        if (a != null && (b == null || Math.abs(a - t) <= Math.abs(b - t - startDur))) { t = a; snapAt = a }
        else if (b != null) { t = b - startDur; snapAt = b }
        previewT = Math.max(0, Math.min(Math.max(0, moveLimit - startDur), t))
        elm.style.transform = `translateX(${(previewT - startT) * PX_PER_SEC}px)`
        elm.style.zIndex = 5
        elm.classList.add('moving')
        elm.dataset.dragTime = `${fmt(previewT)}–${fmt(previewT + startDur)}`
        if (guide) { guide.style.display = snapAt != null ? 'block' : 'none'; if (snapAt != null) guide.style.left = snapAt * PX_PER_SEC + 'px' }
        return
      }
      const { prev, next } = lightNeighbors(c)
      const simpleMode = lightMode.value === 'simple'
      // 自动挡贴着的下一段一起动：拖的是两段之间的分界线，后一段的起点跟着走、终点不动
      const nx = simpleMode && startNextEnd ? next : null
      const lo = prev ? lightEnd(prev) : 0
      const hi = nx ? startNextEnd - MIN_LIGHT_DUR : next ? next.t : Math.max(totalTrackDur(), startT + startDur) + (resizing && !simpleMode ? 60 : 0) // 最后一段可以往后拉长
      let snapAt = null
      if (resizing && leftEdge) {
        // 拖左边：终点不动，只改起点；自动挡贴着的上一段一起动，拖的是两段之间的分界线
        const end = startT + startDur, pv = simpleMode && startPrevT >= 0 ? prev : null
        let t = startT + d
        const sn = snapNear(t, pts)
        if (sn != null) { t = sn; snapAt = sn }
        c.t = Math.max(pv ? pv.t + MIN_LIGHT_DUR : lo, Math.min(end - MIN_LIGHT_DUR, t))
        c.dur = end - c.t
        if (pv) {
          pv.dur = c.t - pv.t
          const pe = elm.parentElement.querySelector(`.light-cue[data-id="${pv.id}"]`)
          if (pe) pe.style.width = pv.dur * PX_PER_SEC + 'px'
        }
      } else if (resizing) {
        let end = startT + startDur + d
        const sn = snapNear(end, pts)
        if (sn != null) { end = sn; snapAt = sn }
        c.dur = Math.max(MIN_LIGHT_DUR, Math.min(hi - c.t, end - c.t))
        if (nx) {
          nx.t = lightEnd(c); nx.dur = startNextEnd - nx.t
          const ne = elm.parentElement.querySelector(`.light-cue[data-id="${nx.id}"]`)
          if (ne) { ne.style.left = nx.t * PX_PER_SEC + 'px'; ne.style.width = nx.dur * PX_PER_SEC + 'px' }
        }
      } else {
        let t = startT + d
        const a = snapNear(t, pts), b = snapNear(t + c.dur, pts)
        if (a != null && (b == null || Math.abs(a - t) <= Math.abs(b - t - c.dur))) { t = a; snapAt = a } else if (b != null) { t = b - c.dur; snapAt = b }
        c.t = Math.max(lo, Math.min(hi - c.dur, t))
      }
      if (guide) { guide.style.display = snapAt != null ? 'block' : 'none'; if (snapAt != null) guide.style.left = snapAt * PX_PER_SEC + 'px' }
      elm.style.left = c.t * PX_PER_SEC + 'px'
      elm.style.width = c.dur * PX_PER_SEC + 'px'
    })
    const finish = (e) => {
      if (!dragging) return
      dragging = false
      elm.classList.remove('dragging', 'moving')
      delete elm.dataset.dragTime
      if (guide) guide.style.display = 'none'
      try { elm.releasePointerCapture(e.pointerId) } catch (_) {}
      elm.style.transform = ''; elm.style.zIndex = ''
      if (moved && moving) {
        const c = lightCues.find(x => x.id === id)
        if (c) {
          const lane = lightCues.filter(x => (x.lane || 'all') === (c.lane || 'all')).sort((a, b) => a.t - b.t)
          const rest = lane.filter(x => x !== c)
          const overlaps = rest.some(x => previewT < lightEnd(x) - 0.001 && previewT + c.dur > x.t + 0.001)
          const times = { ...lightPlan.times }
          if (!overlaps) {
            c.t = +previewT.toFixed(3)
            if (c.plan?.okey) { times[c.plan.okey] = { t: c.t, dur: c.dur }; c.plan.tuned = true }
            toast(`已移动到 ${fmt(c.t)}`)
          } else {
            // 与其他片段相交时按中心落点换顺序；保留这条泳道原来的空档总量和位置数量。
            const gaps = lane.slice(0, -1).map((x, i) => Math.max(0, lane[i + 1].t - lightEnd(x)))
            // 用鼠标松开的位置判断插入到第几段；片段本体会被限制在节目时长内，
            // 但鼠标仍可落到时间轴最右侧，从而把较长片段准确放到最后。
            const laneRect = elm.parentElement.getBoundingClientRect()
            const dropAt = Math.max(0, Math.min(totalTrackDur(), (e.clientX - laneRect.left) / PX_PER_SEC))
            const at = rest.filter(x => x.t + x.dur / 2 < dropAt).length
            rest.splice(at, 0, c)
            let t = lane[0].t
            rest.forEach((x, i) => {
              x.t = +t.toFixed(3)
              t += x.dur + (gaps[i] || 0)
              if (x.plan?.okey) { times[x.plan.okey] = { t: x.t, dur: x.dur }; x.plan.tuned = true }
            })
            if (rest.map(x => x.id).join() !== lane.map(x => x.id).join()) toast(`已调整到第 ${at + 1} 段`)
          }
          lightPlan.times = times
        }
      } else if (moved) {
        const c = lightCues.find(x => x.id === id)
        if (c && fading) {
          // 自动挡改了过渡：记成这一段的细调，重新生成时保留
          if (c.plan?.okey && lightMode.value === 'simple') { lightPlan.tweaks = { ...lightPlan.tweaks, [c.plan.okey]: { scene: { ...c.scene }, fade: c.fade, name: c.name, note: c.note || '' } }; c.plan.tuned = true }
          toast(c.fade > 0 ? `过渡 ${c.fade} 秒：从上一段慢慢变过来` : '过渡 0 秒：到点直接切换')
        } else if (c && lightMode.value === 'simple' && c.plan?.okey) {
          // 自动挡拉分界：记下这两段新的起止时间，重新生成时（音乐 / 队形没变的话）还按这个来
          const nx = startNextEnd ? lightNeighbors(c).next : startPrevT >= 0 ? lightNeighbors(c).prev : null
          const times = { ...lightPlan.times, [c.plan.okey]: { t: c.t, dur: c.dur } }
          if (nx?.plan?.okey) times[nx.plan.okey] = { t: nx.t, dur: nx.dur }
          lightPlan.times = times
          c.plan.tuned = true; if (nx?.plan) nx.plan.tuned = true
        } else if (c) delete c.plan
      }
      renderLightRow()
      // 重绘会把这个元素换掉，原来的 click 事件到不了——没拖动就在这里直接当单击处理
      if (!moved && e.type === 'pointerup') openLightCueModal(id)
    }
    elm.addEventListener('pointerup', finish)
    elm.addEventListener('pointercancel', finish)
  }
  function openLightCueModal(id) {
    const c = lightCues.find(x => x.id === id)
    if (!c) return
    openLightEditor(c)
  }
  // 这个时刻在放的音乐的拍速（音乐轨上盖住这一刻的那一首），没有音乐返回 0
  function bpmAt(t) {
    const a = audioA1.find(x => x.manual && t >= x.manual.from - 0.01 && t < x.manual.from + (x.manual.srcEnd - x.manual.srcStart))
    const song = a && musicOptions[a.manual.musicIndex]
    return (song?.file && analysisOf(song.file)?.bpm) || song?.bpm || 0
  }
  function openLightEditor(c) {
    const legacyTeam = c.scene.team || (c.scene.beatDim === 'alternate' ? (c.scene.phase === 'offset' ? 'oddEven' : 'leftRight') : 'sync')
    const scene = { ...c.scene, team: legacyTeam, moveTeam: moveTeamOf(c.scene), colorTeam: c.scene.colorTeam || (c.scene.phase === 'offset' ? 'offset' : 'sync'), lights: c.scene.lights && [...c.scene.lights] }
    lightForm.value = { id: c.id, t: c.t, name: c.name, fade: c.fade, dur: +c.dur.toFixed(1), note: c.note, lane: c.lane, bpm: bpmAt(c.t), palette: lightPlan.palette, why: c.plan?.why || null, scene }
    lightTypeTab.value = sceneType(c.scene)
    if (!c.customName) lightForm.value.name = formCardName(c.scene) // 没自己起过名字的段，标题就是效果卡片名
    showLightTweak.value = !c.scene.preset
    showLightModal.value = true
  }
  function confirmLightCueModal() {
    const c = lightCues.find(x => x.id === lightForm.value.id)
    if (c) {
      // 自动生成的段，名字就是灯光效果；你没手动改过名字，就让它跟着新效果走，别留着旧效果名
      const typed = lightForm.value.name.trim(), was = c.name
      c.fade = Math.max(0, Number(lightForm.value.fade) || 0)
      c.note = lightForm.value.note.trim()
      c.scene = { ...lightForm.value.scene }
      if (lightForm.value.nameTouched && typed) c.customName = true
      c.name = typed || formCardName(c.scene) || was
      // 换了灯组：目标泳道这段时间要空着才挪得过去；原来挑的「参与的灯」不一定在新组里，清掉
      const target = lightForm.value.lane || 'all'
      if (target !== c.lane) {
        const clash = lightCues.some(o => o !== c && o.lane === target && o.t < lightEnd(c) - 1e-6 && lightEnd(o) > c.t + 1e-6)
        if (clash) toast(`「${groupLabel(target)}」泳道这段时间已经有灯光，没有挪过去`)
        else { c.lane = target; c.scene.lights = null; if (!lightLanes.includes(target)) lightLanes.push(target) }
      }
      const { next } = lightNeighbors(c)
      c.dur = Math.max(MIN_LIGHT_DUR, Math.min(next ? next.t - c.t : Infinity, Number(lightForm.value.dur) || c.dur))
      if (c.plan?.okey && !c.plan.accent) {
        lightPlan.tweaks = { ...lightPlan.tweaks, [c.plan.okey]: { scene: { ...c.scene }, fade: c.fade, name: c.name, note: c.note } }
        lightPlan.times = { ...lightPlan.times, [c.plan.okey]: { t: c.t, dur: c.dur } }
        c.plan.tuned = true
      } else delete c.plan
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

  // ---- 简单编排：按方案模板自动生成 ----
  // 段落来源：音乐轨上的片段按原曲的前奏/主歌/副歌/尾奏切；音乐盖不到的时间补成普通段。
  // 音乐轨是空的就按队形变换点切成「第 N 段」——不再借各位号舞蹈自带的音乐：用户明明没放音乐，
  // 灯光方案里却冒出「主歌 / 副歌」，会以为是哪里乱了。
  // 机器人换舞的时刻：任何一台机器人的一支舞开始 / 结束（离开头和结尾 1 秒以上），3 秒内的几个算同一个切换点。
  // 灯光在舞台内容变化的地方换一下，是真实存在的依据；没有队形变换、也没放音乐时就靠它。
  function danceBoundaryInfo() {
    const total = totalTrackDur(), ev = []
    slots.forEach(sl => { if (sl.hidden) return; sl.blocks.forEach(b => {
      if (b.isTransit) return
      const st = Number(b.start) || 0, en = st + blockDur(b)
      if (st > 1) ev.push({ t: st, who: sl.n })
      if (en < total - 1) ev.push({ t: en, who: sl.n })
    }) })
    ev.sort((a, b) => a.t - b.t)
    const groups = []
    ev.forEach(e => { const g = groups[groups.length - 1]; if (g && e.t - g[g.length - 1].t < 3) g.push(e); else groups.push([e]) })
    return groups.map(g => ({ t: g.reduce((x, e) => x + e.t, 0) / g.length, text: [...new Set(g.map(e => e.who))].sort((a, b) => parseInt(a) - parseInt(b)).join('、') + '换舞' }))
  }
  // 分段的依据，按优先级：音乐轨的段落（前奏 / 主歌 / 副歌）> 队形变换点 + 机器人换舞时刻 > 什么都没有就整场一段。
  // 音乐没盖到的时间标「无音乐」，同样只在队形变换 / 换舞的地方再切；返回的 source 会原样写给用户看。
  // 音乐轨上每首歌的真实音频：生成灯光前先分析（同一首只分析一次），分析好之前先按音乐库里标的段落
  function trackSongs() { return [...new Set(audioA1.map(a => musicOptions[a.manual.musicIndex]?.file).filter(Boolean))] }
  function prefetchAnalysis() { trackSongs().forEach(f => ensureAnalysis(f).catch(() => {})) }
  async function analyseTrackMusic() {
    const todo = trackSongs().filter(f => !analysisOf(f))
    if (!todo.length) return true
    toast('正在分析音乐的节拍和内容…')
    try { await Promise.all(todo.map(ensureAnalysis)); return true } catch (e) { toast('音乐分析失败：' + e.message + '，先按音乐库标注的段落生成'); return false }
  }
  // 没放音乐：按舞蹈的段落切——每个舞蹈块是一段；舞蹈里的动作按名字前缀分组（A_… / B_…），组换了就是舞蹈换段。
  // 几台机器人同时在跳时，所有分界都算，每一截用位号最小、正在跳舞的那台的舞蹈命名。
  function danceSegmentsNow() {
    const segs = []
    slots.forEach((sl, si) => { if (sl.hidden) return; sl.blocks.forEach(b => {
      if (b.isTransit) return
      const d = danceOfBlock(b); if (!d) return
      const st = Number(b.start) || 0, dur = blockDur(b), k = dur / (d.duration || dur)
      const acts = (d.actions || []).filter(a => /^[A-Za-z]_/.test(a.name || '')).sort((x, y) => x.start - y.start)
      const groups = []
      acts.forEach(a => { const g = a.name[0].toUpperCase(), last = groups[groups.length - 1]; if (!last || last.g !== g) groups.push({ g, t: a.start }) })
      if (groups.length < 2) { segs.push({ si, from: st, to: st + dur, name: d.name }); return }
      groups.forEach((g, i) => segs.push({ si, from: st + (i ? g.t * k : 0), to: i + 1 < groups.length ? st + groups[i + 1].t * k : st + dur, name: d.name + ' · ' + g.g + ' 段' }))
    }) })
    return segs
  }
  function planSectionsNow() {
    const total = totalTrackDur(), raw = []
    let content = 0
    const addSong = (musicIndex, srcStart, srcEnd, from) => {
      const song = musicOptions[musicIndex]
      const a = song?.file && analysisOf(song.file)
      if (a) {
        const list = contentSections(a, srcStart, srcEnd, from, shortSongName(song))
        if (list.length) {
          list.forEach(x => { if (x.from < total - 0.2) raw.push({ ...x, to: Math.min(total, x.to) }) })
          content++
          return
        }
      }
      if (!song?.sections) return
      song.sections.forEach(x => {
        const a = Math.max(x.start, srcStart), b = Math.min(x.end, srcEnd)
        if (b - a > 0.2) raw.push({ from: from + a - srcStart, to: Math.min(total, from + b - srcStart), name: x.name, song: song.name, bpm: song.bpm })
      })
    }
    const fCuts = formationTimesNow(), dInfo = danceBoundaryInfo(), dCuts = dInfo.map(x => x.t)
    const allCuts = [...fCuts, ...dCuts].sort((a, b) => a - b)
    // 每个切分点是因为什么：第几个队形变换点 / 哪几台机器人换舞；写进每一段的「时间依据」里
    const cutInfo = [...fCuts.map((t, i) => ({ t, text: `第 ${i + 1} 个队形变换点` })), ...dInfo]
    const causeAt = t => (cutInfo.filter(c => Math.abs(c.t - t) < 1.5).map(c => c.text).join('，'))
    // 只写「从什么变化到什么变化」，时间行里已经有了，不再重复
    const whyOf = x => {
      if (x.song && x.I !== undefined) return `《${x.song}》${x.moment ? '这里' + x.name : '的' + x.name}`
      if (x.song) return `《${x.song}》的${x.name}`
      if (x.dance) return x.name
      const a = x.from < 0.05 ? '开头' : (causeAt(x.from) || '音乐分界'), b = x.to > total - 0.05 ? '结尾' : (causeAt(x.to) || '音乐分界')
      return (x.name === '无音乐' ? '音乐没盖到，' : '') + `${a} → ${b}`
    }
    const cutsText = [fCuts.length ? `${fCuts.length} 个队形变换点` : '', dCuts.length ? `${dCuts.length} 处机器人换舞` : ''].filter(Boolean).join('、')
    audioA1.forEach(a => addSong(a.manual.musicIndex, a.manual.srcStart, a.manual.srcEnd, a.manual.from))
    if (!raw.length && !audioA1.length) {
      // 没放音乐：按舞蹈的段落分，再在队形变换点切开
      const segs = danceSegmentsNow()
      if (segs.length) {
        const cuts = [...new Set([0, total, ...segs.flatMap(x => [x.from, x.to]), ...fCuts].map(t => +Math.max(0, Math.min(total, t)).toFixed(2)))].sort((a, b) => a - b)
        const list = []
        cuts.slice(0, -1).forEach((t, i) => {
          const mid = (t + cuts[i + 1]) / 2, hit = segs.filter(x => x.from <= mid && x.to > mid).sort((a, b) => a.si - b.si)[0]
          const name = hit ? hit.name : '无舞蹈'
          const last = list[list.length - 1]
          // 同一段被队形变换点切开时保留切口（灯光跟着换一下），名字后面不重复
          if (last && last.name === name && !fCuts.some(c => Math.abs(c - t) < 0.05)) last.to = cuts[i + 1]
          else list.push({ from: t, to: cuts[i + 1], name, role: 'plain', dance: !!hit })
        })
        const sections = tidySections(list, total, allCuts)
        sections.forEach(x => { x.why = whyOf(x) })
        const n = new Set(segs.map(x => x.name)).size
        return { sections, noMusic: true, source: `还没放音乐，按舞蹈的段落分（${n} 段舞蹈 / 舞段）` + (fCuts.length ? `，并在 ${fCuts.length} 个队形变换点再切` : '') }
      }
    }
    if (!raw.length) {
      const noMusic = !audioA1.length
      const sections = tidySections([], total, allCuts)
      sections.forEach(x => { x.why = whyOf(x) })
      return {
        sections, noMusic,
        source: (noMusic ? '还没放音乐' : '这首音乐没有段落标注') + (cutsText ? `，按 ${cutsText}分段` :'，也没有队形变换或机器人换舞，整场先用一个效果'),
      }
    }
    const momentCount = Object.keys(MOMENT_LABEL).map(k => [MOMENT_LABEL[k], raw.filter(x => x.role === k).length]).filter(x => x[1]).map(x => `${x[0]} ${x[1]} 处`).join('、')
    let source = content ? `按音乐内容分段（分析了每小节的响度和鼓点${momentCount ? '，听出' + momentCount : ''}）` : '按音乐轨的前奏 / 主歌 / 副歌分段', hasGap = false
    // 去重叠 + 补空档：按时间往后扫，已经盖住的部分跳过
    const secs = []
    let cur = 0
    raw.sort((a, b) => a.from - b.from).forEach(x => {
      if (x.from - cur > 0.5) { secs.push({ from: cur, to: x.from, name: '无音乐', role: 'plain' }); hasGap = true }
      if (x.to - Math.max(cur, x.from) > 0.2) secs.push({ ...x, from: Math.max(cur, x.from) })
      cur = Math.max(cur, x.to)
    })
    if (total - cur > 0.5) { secs.push({ from: cur, to: total, name: '无音乐', role: 'plain' }); hasGap = true }
    if (hasGap) source += '；音乐没盖到的时间标为「无音乐」' + (cutsText ? `，并按 ${cutsText}再分` : '')
    if (fCuts.length) source += '；长的音乐段落在队形变换点再切开'
    // 长段落在队形变换点再切开（两边都至少 3 秒），换队形时灯光跟着换一下；「无音乐」的段还可以在机器人换舞处切
    const split = []
    secs.forEach(x => {
      const cuts = x.role === 'plain' ? allCuts : fCuts
      let start = x.from
      cuts.filter(t => t - start >= 3 && x.to - t >= 3).sort((a, b) => a - b).forEach(t => { split.push({ ...x, from: start, to: t }); start = t })
      split.push({ ...x, from: start })
    })
    const sections = tidySections(split.filter(x => x.to > x.from), total, allCuts)
    sections.forEach(x => { x.why = whyOf(x) })
    return { sections, source, noMusic: false }
  }
  // 导出给本地灯光台（light_studio）：原样带上灯光段（时间、泳道、场景参数）+ 音乐和段落信息，
  // 由灯光台按真实灯具（DMX 通道、灯组）换算，原型这边不关心通道值。
  function lightTrackData() {
    const map = simMap.value
    const targets = canSimulate(map)
      ? Object.fromEntries(LIGHT_TARGETS.map(t => [t.key, targetMeters(map, t.key)]))
      : null
    return {
      format: 'saihui-light-track', version: 1,
      name: (program.value?.name || '赛会节目') + ' · 灯光',
      duration: +totalTrackDur().toFixed(2),
      music: audioA1.map(a => {
        const song = musicOptions[a.manual.musicIndex], an = song?.file && analysisOf(song.file)
        // bpm / first_beat：生成时分析出的节拍（没分析过就用音乐库标的 BPM），灯光台按它打拍子，声控跟着原型放的音乐走
        return { name: song?.name || '', from: a.manual.from, srcStart: a.manual.srcStart, srcEnd: a.manual.srcEnd, bpm: an ? an.bpm : song?.bpm || 0, first_beat: an ? +an.firstBeat.toFixed(3) : 0 }
      }),
      sections: planSectionsNow().sections.map(s => ({ from: +s.from.toFixed(2), to: +s.to.toFixed(2), name: s.name || '', role: s.role })),
      // 场地灯位（这个节目当前场地地图上的灯）：灯型、校准一起带上，灯光台按它翻译；每段的 lights = 按地图坐标算出的这条泳道照哪几台灯
      venue: venueLights().length ? {
        name: boundMap.value?.name || '模拟场地',
        targets,
        lights: venueLights().map(l => ({
          id: l.id, name: l.name, type: l.type, typeName: fixtureType(l.type).name, x: l.x, y: l.y,
          height: Number(l.height) || 0, mount: l.mount,
          group: lightTag(map, venueLights(), l),
          panRange: fixtureType(l.type).pan || 540,
          tiltRange: fixtureType(l.type).tilt || 180,
          calib: l.calib || null,
        })),
      } : null,
      cues: [...lightCues].sort((a, b) => a.t - b.t).map(c => ({ t: +c.t.toFixed(2), dur: +c.dur.toFixed(2), lane: c.lane, name: c.name, fade: c.fade || 0, scene: c.scene, ...(venueLights().length ? { lights: groupLights(simMap.value, venueLights(), c.lane).map(l => l.id) } : {}) })),
    }
  }
  // 这个节目当前场地的灯位（地图上的，或模拟场地里放的），和灯光仿真用的是同一份
  function venueLights() { return boundLights.value }
  function exportLightTrack() {
    if (!lightCues.length) { toast('灯光轨还是空的'); return }
    const data = lightTrackData()
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url; a.download = data.name.replace(/[\\/:*?"<>|]/g, '_') + '.json'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast('已导出灯光轨，到灯光台「灯光轨道」里点「导入赛会轨道」')
  }
  // ---- 联动灯光台：本机的 light_studio（8767）。原型这边播放 / 停止 / 拖播放头 / 改灯光，都直接发过去，
  // 灯光台网页把灯光轨换算成真实灯具参数驱动真灯；音乐还是原型这边放。灯光台只对原型开放「联动」这一个接口，
  // 开不开硬件输出仍要在灯光台上点。连不上时退回「导出 JSON」。
  // 用 var：首次渲染灯光轨（会调 scheduleConsoleSync）可能早于这几行执行，let/const 会报未初始化
  var LIGHT_CONSOLE = 'http://localhost:8767'
  var lightLinkOn = false, lightLinkState = 'off', lightLinkSig = '', lightLinkTimer = null, lightLinkPing = null
  try { lightLinkOn = localStorage.getItem('lightLink') === 'on' } catch {}
  async function consoleSend(action, start = 0, forceTrack = false) {
    const body = { action, start: Math.max(0, +start.toFixed(2)), sent_at: Date.now() }
    if (action !== 'stop' && lightCues.length) {
      const track = lightTrackData(), sig = JSON.stringify(track)
      // 播放一律带上当前轨道：灯光台可能刚被别处（App 试放、另一个页面）换过轨道，只发「播放」会放成别人的那份
      if (forceTrack || action === 'play' || sig !== lightLinkSig) { body.track = track; lightLinkSig = sig }
    }
    try {
      const r = await fetch(LIGHT_CONSOLE + '/api/remote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await r.json()
      if (!r.ok) { if (body.track) lightLinkSig = ''; throw new Error(data.error || '灯光台拒绝了请求') }
      setLinkState(data.page_online ? 'online' : 'nopage')
      return data
    } catch (e) {
      if (body.track) lightLinkSig = ''
      if (e instanceof TypeError) setLinkState('offline')
      throw e
    }
  }
  async function pingConsole() {
    try {
      const r = await fetch(LIGHT_CONSOLE + '/api/remote')
      const data = await r.json()
      setLinkState(data.page_online ? 'online' : 'nopage')
    } catch { setLinkState('offline') }
  }
  var LINK_TEXT = {
    off: ['💡 联动灯光台', '打开后，这里播放 / 停止 / 拖播放头 / 改灯光，本机灯光台（light_studio）的真灯跟着走'],
    online: ['💡 灯光台 · 联动中', '已连上灯光台；真灯亮不亮还要看灯光台上的「硬件输出」。点一下断开联动'],
    nopage: ['💡 灯光台 · 页面没开', '灯光台服务在运行，但控制台网页没打开：打开 http://127.0.0.1:8767 才能驱动真灯'],
    offline: ['💡 灯光台 · 未连接', '连不上本机灯光台（8767）：先运行 light_studio；也可以在灯光轨菜单里导出 JSON'],
  }
  function setLinkState(st) {
    lightLinkState = lightLinkOn ? st : 'off'
    const btn = $('programLightLinkBtn')
    if (!btn) return
    const [text, title] = LINK_TEXT[lightLinkState]
    btn.textContent = '💡 灯光台 · 测试用'; btn.title = '测试功能 · ' + text.replace('💡 ', '') + '：' + title
    btn.className = 'transport-link ' + lightLinkState
  }
  function toggleLightLink() {
    lightLinkOn = !lightLinkOn
    try { localStorage.setItem('lightLink', lightLinkOn ? 'on' : 'off') } catch {}
    clearInterval(lightLinkPing)
    if (!lightLinkOn) { setLinkState('off'); toast('已断开灯光台联动'); return }
    lightLinkSig = ''
    lightLinkPing = setInterval(pingConsole, 3000)
    if (!lightCues.length) { pingConsole(); toast('已打开联动；灯光轨还是空的，编好灯光后会自动发过去'); return }
    consoleSend(isPlaying ? 'play' : 'load', playheadSec, true)
      .then(d => toast(d.page_online ? '已联动灯光台：灯光轨已发过去，播放时真灯跟着走' : '灯光轨已发到灯光台，但控制台网页没打开'))
      .catch(e => toast('联动失败：' + e.message))
  }
  // 灯光轨改了：0.6 秒后把新轨道发过去，灯光台上马上能看到；正在播放时带着新轨道从当前播放头接着放，不用停下来
  function scheduleConsoleSync() {
    if (!lightLinkOn || !lightCues.length) return
    clearTimeout(lightLinkTimer)
    lightLinkTimer = setTimeout(() => {
      if (JSON.stringify(lightTrackData()) !== lightLinkSig) consoleSend(isPlaying ? 'play' : 'load', playheadSec).catch(() => {})
    }, 600)
  }
  // 自动发布：灯光轨一改，0.8 秒后把最新一份发布出去，App 试放 / 开演时取的就是它（不用手动点发布）。
  // 原型没有后台，由本机灯光台代存（action=publish 只存不放，不影响灯光台正在放的轨道）；连不上就下次改了再发。
  // 打开页面时记下当前这份但不发：只有真改了才发布，免得别的电脑 / 旧标签页一打开就把别人刚发布的覆盖掉
  var publishSig = null, publishTimer = null
  function scheduleAutoPublish() {
    const id = program.value?.id
    if (!id || !lightCues.length) return
    clearTimeout(publishTimer)
    publishTimer = setTimeout(async () => {
      const track = lightTrackData(), sig = JSON.stringify(track)
      if (publishSig === null) { publishSig = sig; return }
      if (sig === publishSig) return
      try {
        const r = await fetch(LIGHT_CONSOLE + '/api/remote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'publish', id, track }) })
        if (r.ok) publishSig = sig
      } catch {}
    }, 800)
  }
  // 播放中拖播放头：停稳 0.15 秒后让灯光台从新位置接着放
  var linkSeekTimer = null
  function linkSeek() {
    if (!lightLinkOn || !isPlaying) return
    clearTimeout(linkSeekTimer)
    linkSeekTimer = setTimeout(() => consoleSend('play', playheadSec).catch(() => {}), 150)
  }
  // 生成时记下「当时的段落 + 队形变换点」，之后音乐 / 队形一改，就能认出灯光已经跟不上了
  function planSig() {
    const { sections } = planSectionsNow()
    return JSON.stringify([sections.map(x => [+x.from.toFixed(1), +x.to.toFixed(1), x.role]), formationTimesNow().map(t => +t.toFixed(1))])
  }
  function scheduleLightStale() {
    clearTimeout(el.__lightStaleT)
    el.__lightStaleT = setTimeout(() => { if (lightMode.value === 'simple' && lightCues.length) renderLightRow() }, 350)
  }
  // 重新生成时把你的调整套回去：细调过的场景（颜色 / 亮度 / 照向…）总是保留；拉过的时间只在音乐 / 队形没变时保留
  // （一变，原来的分界就对不上了，按新的依据重排）
  function regenerateLights(plan = lightPlan) {
    const keepTimes = !planIsStale()
    const { sections, source } = planSectionsNow()
    lightCues = fitCuesToFixtures(generateCues(plan, sections, lightLanes)).map(c => ({ id: lightSeq++, ...c }))
    lightCues.forEach(c => {
      const k = c.plan?.okey
      if (!k) return
      const tw = lightPlan.tweaks?.[k], tm = keepTimes && lightPlan.times?.[k]
      if (tw) { c.scene = { ...tw.scene }; c.fade = tw.fade; if (tw.name) c.name = tw.name; if (tw.note) c.note = tw.note; c.plan.tuned = true }
      if (tm) { c.t = tm.t; c.dur = tm.dur; c.plan.tuned = true }
    })
    lightLanes = isSplit() ? [...lightLanes] : [...new Set(['all', ...lightLanes, ...lightCues.map(c => c.lane)])]
    lightPlan.sig = planSig()
    lightPlan.basis = `${source}，共 ${lightCues.filter(c => c.lane === 'all').length} 段`
    renderLightRow()
  }
  function previewPlan() {
    const { sections, source, noMusic } = planSectionsNow()
    const cues = fitCuesToFixtures(generateCues(planForm.value, sections, lightLanes))
    cues.forEach(c => {
      const key = c.plan?.okey ?? c.plan?.section
      const tw = planForm.value.tweaks?.[key]
      if (!tw) return
      c.scene = { ...tw.scene, colors: tw.scene?.colors ? [...tw.scene.colors] : tw.scene?.colors }
      c.fade = tw.fade ?? c.fade
      c.name = tw.name || effectName(c.scene)
      c.plan.tuned = true
    })
    planPreview.value = {
      // 没有音乐时「第 N 段」没信息量，不显示段名，效果名当主角
      rows: cues.filter(c => c.lane === (isSplit() ? lightLanes[0] : 'all')).map(c => ({
        key: c.plan?.okey ?? c.plan?.section, from: fmt(c.t), to: fmt(lightEnd(c)),
        section: c.plan?.role === 'plain' ? '' : (c.plan?.label ?? c.name.split(' · ')[0]),
        effect: presetLabel(c.scene.preset) || sceneSummary(c.scene), parts: sceneParts(c.scene),
        scene: { ...c.scene, colors: c.scene.colors ? [...c.scene.colors] : c.scene.colors },
        fade: c.fade, bpm: c.plan?.bpm || 0, color: displayScene(c.scene).color, why: c.plan?.why,
        preset: c.plan?.preset || c.scene.preset || '',
        card: cardName(c.scene), tuned: !!c.plan?.tuned, strip: colorSwatchCss(c.scene),
      })),
      source: isSplit() ? `顶部、落地拆开，各 ${cues.filter(c => c.lane === lightLanes[0]).length} 段（下面是顶部的）` : `共 ${cues.filter(c => c.lane === 'all').length} 段`, noMusic,
    }
  }
  function setPlanPart(row, part, value) {
    const sc = { ...row.scene, colors: row.scene?.colors ? [...row.scene.colors] : row.scene?.colors }
    const tpl = planTemplate(planForm.value.template), pal = selectedPlanPalette.value
    if (part === 'move') {
      if (value === 'none') {
        sc.move = 'none'; sc.rhythm = 'time'; delete sc.cycle; delete sc.cycleBeats
      } else {
        const [move, how = 'mid'] = value.split(':')
        sc.move = move
        if (how[0] === 'b') {
          // 跟拍：灯头每 N 拍跳一个位置
          sc.rhythm = 'beat'; sc.beats = +how.slice(1) || 4; sc.beatDim = sc.beatDim || 'flash'
          delete sc.cycle; delete sc.cycleBeats
        } else {
          const beats = how[0] === 'c' ? +how.slice(1) || 8 : { slow: 8, mid: 8, fast: 4 }[how] || 8
          sc.rhythm = 'time'; sc.speed = { 8: 'mid', 4: 'fast' }[beats] || 'mid'
          sc.cycleBeats = beats
          if (row.bpm > 0) sc.cycle = +(beats * 60 / row.bpm).toFixed(3)
        }
        if ((sc.layer || 'wash') === 'wash') {
          sc.layer = 'both'; sc.pattern = tpl.motion?.pattern ?? 1; sc.patColor = tpl.motion?.patColor ?? 'white'
        }
      }
    } else if (part === 'wash') {
      if (value === 'off') {
        sc.layer = 'pattern'
      } else {
        if (sc.layer === 'pattern') sc.layer = 'both'
        sc.color = pal.verse?.[0] || pal.calm || pal.colors?.[0] || '#ffffff'
        sc.colors = [...(pal.colors || [])]
        sc.dim = value === 'breathe' ? 'breathe' : 'steady'
        sc.colorFx = value === 'jump' ? 'jump' : value === 'fade' ? 'rainbow' : 'fixed'
      }
    } else if (part === 'pattern') {
      if (value === 'off') {
        sc.layer = 'wash'
      } else {
        if ((sc.layer || 'wash') === 'wash') sc.layer = 'both'
        sc.pattern = Number(value) || 1; sc.patMotion = 'still'
        sc.patColor = pal.pattern?.[0] || tpl.motion?.patColor || 'white'
      }
    } else if (part === 'color') {
      // 单色效果改 color；多色效果改它在其中换的那几种（第一种同时当底色）
      if (Array.isArray(value)) { sc.colors = [...value]; sc.color = value[0] } else sc.color = value
    } else if (part === 'sound') applySound(sc, 'light', value)
    else if (part === 'soundWash') applySound(sc, 'wash', value)
    if (value !== 'off' && !(sc.bright > 0)) sc.bright = 70
    sc.preset = ''
    planForm.value.tweaks = {
      ...(planForm.value.tweaks || {}),
      [row.key]: { scene: sc, fade: row.fade, name: effectName(sc), note: '' },
    }
  }
  function resetPlanPreview() {
    planForm.value.overrides = {}
    planForm.value.tweaks = {}
    planForm.value.motion = {}
    planForm.value.times = {}
    previewPlan()
    toast('已恢复当前风格和配色的自动生成结果')
  }
  async function openPlanModal() {
    planForm.value = {
      ...lightPlan, energy: 0,
      overrides: { ...(lightPlan.overrides || {}) },
      tweaks: Object.fromEntries(Object.entries(lightPlan.tweaks || {}).map(([k, v]) => [k, { ...v, scene: { ...v.scene, colors: v.scene?.colors ? [...v.scene.colors] : v.scene?.colors } }])),
      times: { ...(lightPlan.times || {}) }, motion: { ...(lightPlan.motion || {}) },
    }
    await analyseTrackMusic()
    previewPlan()
    showPlanModal.value = true
  }
  function confirmPlan() {
    const f = planForm.value
    lightPlan = { ...f, mode: 'simple', overrides: { ...(f.overrides || {}) }, tweaks: { ...(f.tweaks || {}) }, times: { ...(f.times || {}) }, motion: { ...(f.motion || {}) } }
    lightMode.value = 'simple'
    showPlanModal.value = false
    regenerateLights()
    toast('已按「' + planTemplate(lightPlan.template).label + '」铺满灯光轨')
    if (lightSimReady.value) showLightPreview()
  }
  function cancelPlan() {
    showPlanModal.value = false
    if (lightMode.value === 'simple' && !lightCues.length) { lightMode.value = 'pro'; lightPlan.mode = 'pro'; renderLightRow() }
  }
  function setLightMode(mode) {
    if (mode === lightMode.value) return
    if (mode === 'simple') {
      if (lightCues.some(c => !c.plan) && !window.confirm('切到「自动」会按模板重新生成整条灯光轨，你在「手动」里编排、改过的灯光段会被替换。继续？')) return
      lightMode.value = 'simple'; lightPlan.mode = 'simple'
      renderLightRow()
      openPlanModal()
    } else {
      lightMode.value = 'pro'; lightPlan.mode = 'pro'
      renderLightRow()
      toast('已切到「手动」：每一段都能自由改、拖动，也能加灯组泳道')
    }
  }
  // 简单模式下单击某一段：在模板给这类段落的几个效果里换（再加一个熄灯）
  el.__previewPlan = previewPlan
  el.__setPlanPart = setPlanPart
  // 预览里换卡片：跟「这一段换成」一样记成 overrides，这一段之前的细调作废
  el.__pickPlanCard = (row, key) => {
    const tweaks = { ...(planForm.value.tweaks || {}) }; delete tweaks[row.key]
    planForm.value.overrides = { ...(planForm.value.overrides || {}), [row.key]: key }
    planForm.value.tweaks = tweaks
  }
  el.__resetPlanPreview = resetPlanPreview
  el.__confirmPlan = confirmPlan
  el.__cancelPlan = cancelPlan

  function renderChips() {
    const secs = musicOptions[musicIdx].sections
    $('sectionChips').innerHTML = secs.map((s, i) => {
      const inRange = selRange && i >= selRange.i0 && i <= selRange.i1
      return `<button type="button" class="sectionchip ${inRange ? 'in-range' : ''}" data-i="${i}" draggable="false" title="点击选中，调整选框后点加号添加">${s.name}</button>`
    }).join('')
    $('sectionChips').querySelectorAll('.sectionchip').forEach(btn => {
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
    const open=$('fullSongOverviewBlock').style.display==='none'
    $('fullSongOverviewBlock').style.display=open ? '' : 'none'; $('musicEditWrap').style.display=open ? '' : 'none'
    if(open) $('musicSel').focus()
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
    $('musicSectionsOverview').innerHTML = m.sections.map((s,i) => `<div data-source-section="${i}" class="${trim.start<s.end && trim.end>s.start ? 'is-source-selected' : ''}" style="width:${(s.end - s.start) / m.duration * 100}%;" title="${s.name} · ${fmt(s.start)}–${fmt(s.end)}，点击选中">${s.name}</div>`).join('')
    $('musicSectionsOverview').querySelectorAll('[data-source-section]').forEach(node=>{
      const index=+node.dataset.sourceSection, section=m.sections[index]
      node.addEventListener('click',()=>{trim={start:section.start,end:section.end,locked:true};selRange={i0:index,i1:index};renderChips();syncMusicAll()})
    })
  }
  function renderWaveOverview() {
    if (noMusicMode) { $('musicWaveOverview').innerHTML = Array.from({ length: 40 }).map(() => `<div class="wb" style="height:6px; opacity:.25;"></div>`).join(''); return }
    const m = musicOptions[musicIdx]
    $('musicWaveOverview').innerHTML = m.wave.map(h => `<div class="wb" style="height:${h}px;background:rgba(95,164,89,.8)"></div>`).join('')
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
    let dragging = false, moved = false, startX = 0, startTrimStart = 0, startTrimEnd = 0
    elm.addEventListener('pointerdown', e => {
      if(e.button!==0)return
      e.preventDefault()
      if (trim.locked) { trim.locked = false; selRange = { i0: -1, i1: -1 }; renderChips() }
      dragging = true; moved=false; elm.setPointerCapture(e.pointerId)
      startX = e.clientX; startTrimStart = trim.start; startTrimEnd = trim.end
      e.stopPropagation()
    })
    elm.addEventListener('pointermove', e => {
      if (!dragging) return
      if(Math.abs(e.clientX-startX)>3) moved=true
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
    elm.addEventListener('pointercancel',()=>{dragging=false})
    elm.addEventListener('lostpointercapture',()=>{dragging=false})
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
    syncSourceMusic()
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
  // 上传音乐：浏览器里解码、分析出 BPM / 段落 / 波形，加进候选列表并选中，接着用上面的选区剪辑、放进音乐轨
  $('musicUploadBtn').addEventListener('click', () => $('musicUploadFile').click())
  $('musicUploadFile').addEventListener('change', async e => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    const btn = $('musicUploadBtn')
    btn.disabled = true; btn.textContent = '分析中…'
    try {
      const a = await analyseFile(file)
      const url = URL.createObjectURL(file)
      rememberAnalysis(url, a); await ensureAnalysis(url)
      musicOptions.push({ name: file.name.replace(/\.[^.]+$/, '') + ' · ' + a.bpm + 'BPM', bpm: a.bpm, duration: a.duration, sections: a.sections.map(x => ({ name: x.name, start: x.start, end: x.end })), wave: a.wave, file: url, uploaded: true })
      fillMusicSel()
      musicSel.value = String(musicOptions.length - 1)
      musicSel.dispatchEvent(new Event('change'))
      if ($('musicEditWrap').style.display === 'none') $('toggleMusicEditBtn').click()
      toast(`已分析《${file.name}》：约 ${a.bpm} BPM，${a.sections.length} 个段落。选好一段后点「＋ 放进音乐轨」或拖进去`)
    } catch (err) { toast('上传失败：' + err.message) } finally { btn.disabled = false; btn.textContent = '⬆ 上传音乐' }
  })
  $('musicAddBtn').addEventListener('click', () => {
    if (noMusicMode) { toast('当前选的是「不使用音乐」'); return }
    const end = audioPlan.a1.reduce((m, c) => Math.max(m, c.to), 0)
    const before=root.value?.__musicSourceSnapshot?.()
    if (addManualClip(musicIdx, trim.start, trim.end, end)) { prefetchAnalysis(); root.value?.__musicSourceRemember?.(before) }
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
    requestAnimationFrame(updateTimelineZoomBar)
  }

  // ---- 舞蹈库 ----
  // 改成直接用 danceStore 的真实 dances（顶部已 import），不再是这页自己写死的一份 mock 数据——
  // 不然"＋新建舞蹈"/"✎ 编辑"改的东西旁边列表和舞蹈库首页 /dance 对不上。
  // 拖拽之外的补充入口：卡片上点"+"，弹出轨道列表，点哪条轨道就把这段舞蹈追加到哪条轨道末尾——
  // 跟拖拽落到 track-lane 走的是同一段追加逻辑（见 bindTrackBlocks 里的 drop 处理）。
  let addMenuForIdx = null
  function appendDanceToSlot(danceIdx, slotIdx, requestedStart) {
    const d = dances[danceIdx]
    const slot = slots[slotIdx]
    if (!d || !slot) return
    const dur = Math.max(1, danceDur({ danceId: d.id, name: d.name }))
    const blocks = slot.blocks.slice().sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0))
    const target = Number.isFinite(requestedStart) ? Math.max(0, requestedStart) : slotDur(slot)
    let start = target
    let placed = false
    let prevEnd = 0
    for (let i = 0; i <= blocks.length; i++) {
      const nextStart = i < blocks.length ? (Number(blocks[i].start) || 0) : Infinity
      const gapStart = prevEnd
      const gapEnd = nextStart
      if (gapEnd - gapStart >= dur - 0.001 && target >= gapStart - 0.001 && target <= gapEnd - dur + 0.001) {
        start = Math.min(Math.max(target, gapStart), gapEnd - dur)
        placed = true
        break
      }
      if (i < blocks.length) prevEnd = Math.max(prevEnd, (Number(blocks[i].start) || 0) + blockDur(blocks[i]))
    }
    if (!placed) start = prevEnd
    slot.blocks.push({ name: d.name, danceId: d.id, start })
    slot.blocks.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0))
    activeSlot = slotIdx; renderSlots(); renderPreviewGrid(); renderTrackRows()
    toast(Number.isFinite(requestedStart) && placed ? `已将「${d.name}」放入 ${slot.n} 的空闲时间段` : `已将「${d.name}」追加到 ${slot.n}`)
  }
  let stopLibraryCards = () => {}
  const danceFavoriteKey = 'program-editor-dance-favorites'
  let danceFavorites = new Set()
  try { const saved = JSON.parse(localStorage.getItem(danceFavoriteKey) || '[]'); if (Array.isArray(saved)) danceFavorites = new Set(saved) } catch { /* 原型标记读取失败不影响编排 */ }
  cleanupFns.push(() => stopLibraryCards())
  cleanupFns.push(watch([libraryAutoPlay, libraryFavoritesOnly,materialSort,materialSortDescending], () => renderDanceLib()))
  function renderDanceLib() {
    stopLibraryCards()
    const q = ($('danceSearch').value || '').trim()
    const durRange = $('danceDurFilter').value
    const stage = $('danceStatusFilter').value
    let lo = 0, hi = 999
    if (durRange) { const parts = durRange.split('-'); lo = +parts[0]; hi = +parts[1] }
    // 状态按当前节目各号位机型判断；还没有号位时按舞蹈已有结果的全部机型。
    const models = slots.length ? slots.map(s => s.model) : undefined
    const rows = dances.map((d, i) => ({ d, i })).filter(({ d }) => (!libraryFavoritesOnly.value || danceFavorites.has(d.id)) && danceMatchesStatus(d, stage, models) && (!q || d.name.includes(q) || (d.music || '').includes(q)) && d.duration >= lo && d.duration <= hi)
    rows.sort(({d:a},{d:b})=>{
      const key=materialSort.value,x=key==='createdAt'?(a.createdAt||a.time||''):a[key],y=key==='createdAt'?(b.createdAt||b.time||''):b[key]
      return (materialSortDescending.value?-1:1)*(key==='duration'?(Number(x)||0)-(Number(y)||0):String(x||'').localeCompare(String(y||''),'zh-CN',{numeric:true}))
    })
    $('danceLibList').innerHTML = rows.map(({ d, i }) => {
      const a = danceAvailability(d, models)
      const tip = a.results.length ? '可用结果：' + a.results.map(r => resultLabel(r)).join('；') : a.label
      const displayStage = '可部署'
      return `
      <div class="dancecard" draggable="true" data-i="${i}">
        <div class="dc-head">
          <div class="dname" title="${d.name}">${d.name}</div>
          <span class="dc-dur">${(Number(d.duration) || 0).toFixed(1)}s</span>
          <span class="dc-grip" title="拖动到左侧机器人轨道">⠿</span>
        </div>
        <div class="dc-kv">
          <span class="dc-k">状态</span>
          <span class="dc-v"><button type="button" class="dc-status status-badge plain tone-single" data-statusfilter="deployed" title="${tip}">${displayStage}</button></span>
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
    stopLibraryCards = mountEditorCardPreviews($('danceLibList'), '.dancecard', libraryAutoPlay.value, 'dance')
    $('danceLibList').querySelectorAll('.dancecard').forEach(card => {
      const dance = dances[+card.dataset.i]
      let cover = card.querySelector('.editor-card-preview')
      if (!cover) {
        cover = document.createElement('div')
        cover.className = 'editor-card-preview static-action-thumbnail'
        cover.innerHTML = '<svg viewBox="0 0 80 88" width="80" height="88" fill="none" stroke="#899ab8" stroke-width="1.6" stroke-linecap="round"><circle cx="40" cy="17" r="5"/><path d="M40 22v30m-12-23h24M28 29l-6 21m30-21 6 21M40 52l-10 25m10-25 10 25"/></svg>'
        card.prepend(cover)
      }
      const actions = document.createElement('div')
      actions.className = 'dance-preview-actions'
      const preview = card.querySelector('[data-preview]')
      preview.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12C4.7 8.2 8 6.3 12 6.3s7.3 1.9 9.5 5.7c-2.2 3.8-5.5 5.7-9.5 5.7S4.7 15.8 2.5 12Z"/><circle cx="12" cy="12" r="2.7"/></svg>'
      preview.title = libraryAutoPlay.value ? '在左侧大屏预览' : '悬浮小窗预览'
      const favorite = document.createElement('button')
      favorite.type = 'button'; favorite.className = 'dance-favorite-btn'
      favorite.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg>'
      const syncFavorite = () => {
        const marked = danceFavorites.has(dance.id)
        card.classList.toggle('is-favorite', marked)
        favorite.setAttribute('aria-pressed', String(marked))
        favorite.title = marked ? '取消爱心标记' : '爱心标记'
        favorite.setAttribute('aria-label', favorite.title)
      }
      favorite.addEventListener('click', e => {
        e.stopPropagation()
        if (danceFavorites.has(dance.id)) danceFavorites.delete(dance.id); else danceFavorites.add(dance.id)
        syncFavorite()
        try { localStorage.setItem(danceFavoriteKey, JSON.stringify([...danceFavorites])) } catch { toast('标记已更新，但无法在此浏览器中保存') }
        syncAddedDances()
        if (libraryFavoritesOnly.value) renderDanceLib()
      })
      syncFavorite()
      const add = card.querySelector('[data-addmenu]')
      add.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
      actions.append(preview, favorite, add)
      cover.after(actions)
      actions.addEventListener('dragstart', e => { e.preventDefault(); e.stopPropagation() })
    })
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
      activeWorkspace.value = target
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
    // 每个位号一个小格子：用 3D 画这台机器人的形象（机器人 / 人形 / 骨架，跟仿真预览共用同一个开关），姿态随播放位置变
    loadFigure(); markGridFig()
    previewGridStops.push(startFigureGrid(() => {
      markGridFig()
      return slots.map((sl, i) => {
        const mo = sim3dMotion(i)
        const lab = $('previewGrid').querySelectorAll('.plabel')[i]
        if (lab) lab.classList.toggle('raw', mo.status === 'raw')
        const cv = $('pcellCanvas' + i); if (cv) cv.style.opacity = sl.hidden ? '0.15' : '1'
        return { canvas: cv, r: { color: robotColor(i), heightM: modelHeightM(sl.model), model: sl.model, style: ROBOT_STYLE[sl.model], status: mo.status, pose: mo.pose } }
      })
    }))
  }
  function markGridFig() {
    const f = getFigure()
    $$('#gridFig button').forEach(b => b.classList.toggle('on', b.getAttribute('data-fig') === f))
  }
  {
    const gf = $('gridFig')
    if (gf) gf.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { setFigure(b.getAttribute('data-fig')); markGridFig() } })
  }
  cleanupFns.push(() => previewGridStops.forEach(fn => fn && fn()))

  // ---- 三个预览窗口（俯视图/动作格子网格/合成预览）合到同一块屏幕里，顶部 tab 切换——
  // 跟舞蹈编排页"编排预览/重定向/仿真"那套 ≡ 图标加入分屏对比是同一个逻辑：点文字＝单独查看，
  // 点 ≡ ＝加入/移出组合视图（>=2 个才会真正切成组合布局）。动作格子网格本身就是个网格，跟别的
  // 挤在同一个格子里太挤，所以它在组合视图里始终单独占一整行；另外两个（合成预览/俯视图）共享
  // 上面那一行，合成预览固定在左。
  let previewSections = { combined: $('formationSkelSection'), formation: $('stagePreviewSection'), grid: $('previewGridSection'), sim3d: $('sim3dSection') }
  let focusedPreview = 'sim3d'
  let comboSet = new Set()
  // 组合视图里"合成预览 | 俯视图"两块的宽度比例：中间有条拖动条，左右拖着调；双击回到各占一半。
  let comboSplit = 0.5
  function applyComboSplit() {
    const top = $('previewComboTop')
    if (!top) return
    // fr 不能放进 calc()，所以直接写内联的列宽
    top.style.gridTemplateColumns = top.classList.contains('n2') ? `minmax(0, ${comboSplit.toFixed(4)}fr) minmax(0, ${(1 - comboSplit).toFixed(4)}fr)` : ''
    const h = top.querySelector('.combo-split-handle')
    if (h) h.style.left = (comboSplit * 100).toFixed(2) + '%'
  }
  function ensureComboSplitHandle() {
    const top = $('previewComboTop')
    if (!top) return null
    let h = top.querySelector('.combo-split-handle')
    if (h) return h
    h = document.createElement('div')
    h.className = 'combo-split-handle'
    h.title = '左右拖动调整两个预览窗口的宽度，双击恢复各占一半'
    h.innerHTML = '<i></i>'
    let dragging = false
    h.addEventListener('pointerdown', (e) => { dragging = true; h.setPointerCapture(e.pointerId); h.classList.add('on'); e.preventDefault() })
    h.addEventListener('pointermove', (e) => {
      if (!dragging) return
      const r = top.getBoundingClientRect()
      comboSplit = Math.max(0.25, Math.min(0.75, (e.clientX - r.left) / r.width))
      applyComboSplit()
    })
    const end = () => { if (!dragging) return; dragging = false; h.classList.remove('on'); requestAnimationFrame(fitPreviewMap); requestAnimationFrame(fitAllZoneZoom) }
    h.addEventListener('pointerup', end)
    h.addEventListener('pointercancel', end)
    h.addEventListener('dblclick', () => { comboSplit = 0.5; applyComboSplit(); end() })
    top.appendChild(h)
    return h
  }
  // 预览屏幕整体的高度：屏幕底边中间有条横向拖动条，上下拖着调（单个预览、组合视图都一样），双击恢复默认高度。
  const PREVIEW_H_DEFAULT = 300, PREVIEW_H_MIN = 200, PREVIEW_H_MAX = 640
  let previewH = PREVIEW_H_DEFAULT
  function applyPreviewH() {
    const scr = el.querySelector('.preview-screen')
    if (scr) scr.style.setProperty('--pv-h', previewH + 'px')
    requestAnimationFrame(() => { fitPreviewMap(); fitAllZoneZoom(); window.dispatchEvent(new Event('resize')) })
  }
  {
    const hdl = $('previewResize')
    if (hdl) {
      let dragY = null, startH = previewH
      hdl.addEventListener('pointerdown', (e) => { dragY = e.clientY; startH = previewH; hdl.setPointerCapture(e.pointerId); hdl.classList.add('on'); e.preventDefault() })
      hdl.addEventListener('pointermove', (e) => {
        if (dragY == null) return
        previewH = Math.round(Math.max(PREVIEW_H_MIN, Math.min(PREVIEW_H_MAX, startH + e.clientY - dragY)))
        applyPreviewH()
      })
      const end = () => { dragY = null; hdl.classList.remove('on') }
      hdl.addEventListener('pointerup', end)
      hdl.addEventListener('pointercancel', end)
      hdl.addEventListener('dblclick', () => { previewH = PREVIEW_H_DEFAULT; applyPreviewH() })
    }
  }
  function layoutPreviews() {
    const combo = comboSet.size >= 2
    $('previewSingleSlot').style.display = combo ? 'none' : ''
    $('previewComboWrap').style.display = combo ? '' : 'none'
    Object.values(previewSections).forEach(s => { s.style.display = 'none' })
    if (!combo) {
      previewSections[focusedPreview].style.display = ''
      $('previewSingleSlot').appendChild(previewSections[focusedPreview])
      if (focusedPreview === 'sim3d') requestAnimationFrame(ensureSim3d)
    } else {
      const topKeys = ['combined', 'formation', 'sim3d'].filter(k => comboSet.has(k))
      if (topKeys.includes('sim3d')) requestAnimationFrame(ensureSim3d)
      const hasGrid = comboSet.has('grid')
      $('previewComboTop').className = 'preview-combo-top n' + topKeys.length
      $('previewComboTop').style.display = topKeys.length ? '' : 'none'
      topKeys.forEach(k => { previewSections[k].style.display = ''; $('previewComboTop').appendChild(previewSections[k]) })
      const splitH = ensureComboSplitHandle()
      if (splitH) { splitH.style.display = topKeys.length === 2 ? '' : 'none'; applyComboSplit() }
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
    selectedMaterial.value = { name }
    largeMaterialPreview.value = libraryAutoPlay.value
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
    const bar = $('previewTabbar'), active = bar?.querySelector('.ptab.active')
    if (active && bar.clientWidth) {
      const rect = active.getBoundingClientRect(), edge = bar.getBoundingClientRect()
      if (rect.left < edge.left) bar.scrollLeft += rect.left - edge.left
      else if (rect.right > edge.right) bar.scrollLeft += rect.right - edge.right
    }
  }
  function renderPreviewTabbar() {
    const baseTabs = [
      { key: 'combined', label: '骨架预览', combo: true },
      { key: 'formation', label: '俯视预览', combo: true },
      { key: 'grid', label: '逐位预览', combo: true },
      { key: 'sim3d', label: '仿真预览', combo: true },
    ]
    const danceTabs = danceLibPreviews.map(p => ({ key: p.key, label: '舞蹈预览：' + p.name, combo: false, closable: true }))
    $('previewTabbar').innerHTML = [...baseTabs, ...danceTabs].map(t => `
      <div class="ptab-item"><button type="button" class="ptab" data-key="${t.key}">${t.label}</button>${t.combo ? `<button type="button" class="ptab-combo" data-key="${t.key}" title="加入/移出并排对比"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2"/><path d="M8 2.8v10.4"/></svg></button>` : ''}${t.closable ? `<button type="button" class="ptab-close" data-key="${t.key}" title="关闭该预览">✕</button>` : ''}</div>
    `).join('')
    $$('.ptab').forEach(btn => btn.addEventListener('click', () => {
      focusedPreview = btn.getAttribute('data-key')
      if (focusedPreview === 'sim3d') requestAnimationFrame(ensureSim3d)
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
  const sourcePanel=$('fullSongOverviewBlock')
  sourcePanel.style.display='none'; $('musicEditWrap').style.display=''
  $('musicLaneP').classList.add('music-two-tier')
  const sourceHalf=$('musicWaveformBlockP')
  sourceHalf.classList.add('music-source-half')
  const sourceHead=document.createElement('div'); sourceHead.className='source-half-caption'
  sourceHalf.prepend(sourceHead)
  const sourceTitle=document.createElement('span');sourceTitle.textContent='原曲素材';sourceHead.append(sourceTitle,$('programSourceUsageSummary'),$('selDragChip'),$('musicAddBtn'))
  const sourceMusicSelect=$('musicSel')
  sourceMusicSelect.classList.add('source-music-select');sourceMusicSelect.setAttribute('aria-label','选择原曲音乐')
  sourceMusicSelect.title='选择音乐，再圈选片段添加到下半行'
  $('programTrackTools').prepend(sourceMusicSelect)
  $('musicAddBtn').textContent='＋ 添加选段'
  $('musicLaneP').prepend(sourceHalf)
  $('toggleMusicEditBtn').hidden=true
  const sourceUsage=mountMusicSourceUsage($('musicLaneP2'),$('programSourceUsageSummary'),()=>{
    const song=noMusicMode ? null : musicOptions[musicIdx]
    const current=audioA1.find(c=>c.manual.musicIndex===musicIdx && playheadSec>=c.manual.from && playheadSec<c.manual.from+c.manual.srcEnd-c.manual.srcStart)
    return {duration:song?.duration || 0,ranges:song ? audioA1.filter(c=>c.manual.musicIndex===musicIdx).map(c=>({start:c.manual.srcStart,end:c.manual.srcEnd})) : [],time:current ? current.manual.srcStart+playheadSec-current.manual.from : null}
  })
  const sourceAdd=mountSourceRangeAdd($('musicLaneP2'),()=>({duration:musicOptions[musicIdx]?.duration || 0,ranges:noMusicMode ? [] : [{start:trim.start,end:trim.end}]}),()=>$('musicAddBtn').click())
  cleanupFns.push(bindMusicSourceSelection($('musicLaneP2'),()=>noMusicMode ? null : musicOptions[musicIdx],(section,index)=>{trim={start:section.start,end:section.end,locked:true};selRange={i0:index,i1:index};renderChips();syncMusicAll()}))
  syncSourceMusic=()=>{$('musicLaneP').classList.toggle('source-empty',noMusicMode && !audioA1.length);sourceUsage.update();sourceAdd.update()}; cleanupFns.push(sourceUsage.dispose,sourceAdd.dispose)
  nextTick(()=>{if(el.isConnected) cleanupFns.push(mountAdaptiveEditorToolbar($('programTrackTools')))})
  renderStageDots()
  renderChips()
  rebuildMusicView()
  syncMusicAll()
  renderTrackRows()
  renderPreviewGrid()
  bindProgramTransport()
  bindProgramEditorTools()

  function bindProgramEditorTools() {
    const clone = v => JSON.parse(JSON.stringify(v))
    const chosen = new Set(), undo = [], redo = []
    let clipboard = [], multi = false, blade = false, pending = null
    const snapshot = () => JSON.stringify({
      slots, formationCues, lightCues, formation, safety:cueSafetySettings(), activeSlot, slotPicked, referenceAudio:[...a2On],
      audio: audioA1.map(c => ({ ...c, follow: c.follow ? {
        si: slots.findIndex(s => s.blocks.includes(c.follow.block)),
        bi: slots.flatMap(s => s.blocks).includes(c.follow.block) ? slots.find(s => s.blocks.includes(c.follow.block)).blocks.indexOf(c.follow.block) : -1,
        base: c.follow.base
      } : null }))
    })
    const objectOf = node => node.matches('.a-clip.manual')
      ? audioA1.find(c => c.id === +node.dataset.id)
      : slots[+node.dataset.slot]?.blocks[+node.dataset.blockidx]
    function markSelection() {
      addedDances.value=slots.flatMap((s,si)=>s.blocks.map((b,bi)=>({key:si+':'+bi,materialId:danceOfBlock(b)?.id || b.danceId || b.name,slotKey:si,robotLabel:s.n,status:blockRetargetState(b,s.model)==='done' ? '可部署' : '待重定向',creator:danceOfBlock(b)?.creator || '',createdAt:danceOfBlock(b)?.time || '',name:b.name,tag:danceOfBlock(b)?.music || '',group:s.n+' · '+s.model,start:Number(b.start)||0,end:(Number(b.start)||0)+blockDur(b),selected:chosen.has(b),locked:!!s.locked,isTransit:b.isTransit,favorite:danceFavorites.has(danceOfBlock(b)?.id),trimmed:(Number(b.sourceStart)||0)>.01 || (b.sourceEnd!=null && Number(b.sourceEnd)<danceDur(b)-.01)})).filter(b=>!b.isTransit).sort((a,b)=>a.start-b.start).map((b,i)=>({...b,order:i+1})))
      $$('#trackRows .track-block[data-role="dance"], #musicLaneP .a-clip.manual').forEach(n => n.classList.toggle('tool-selected', chosen.has(objectOf(n))))
      $('programUndoTool').disabled = !undo.length
      $('programRedoTool').disabled = !redo.length
      $('programPasteTool').disabled = !clipboard.length
      $('programCopyTool').disabled = !chosen.size
      $('programMultiTool').classList.toggle('on', multi)
      $('programMultiTool').setAttribute('aria-pressed', String(multi))
      $('programBladeTool').classList.toggle('on', blade)
      $('programBladeTool').setAttribute('aria-pressed', String(blade))
      refreshPausedSplits()
    }
    syncAddedDances = markSelection
    function refresh() {
      renderSlots(); renderPreviewGrid(); renderTrackRows(); syncTransport(); markSelection()
    }
    function remember(before) {
      if (before !== snapshot()) { undo.push(before); if (undo.length > 60) undo.shift(); redo.length = 0; workspaceTab.markDirty() }
      markSelection()
    }
    el.__musicSourceSnapshot=snapshot
    el.__musicSourceRemember=before=>{ if(before!=null) remember(before) }
    cleanupFns.push(()=>{delete el.__musicSourceSnapshot;delete el.__musicSourceRemember})
    function edit(fn) {
      if (inlineEdit.value) { toast('请先完成当前舞蹈编辑'); return }
      const before = snapshot()
      stopPlayback(); fn(); refresh(); remember(before)
    }
    el.__removeRobotSlot = i => {
      const slot = slots[i]
      if (!slot || slot.locked || inlineEdit.value) return
      edit(() => {
        slot.blocks.forEach(block => chosen.delete(block))
        slots.splice(i, 1)
        formation.positions.splice(i, 1)
        formationCues.forEach(cue => {
          cue.positions.splice(i, 1)
          cue.transit.splice(i, 1)
          for (const key of ['paths','curves','headings','walkSpeed','walkDuration','pathBase','pathStale']) {
            if (!cue[key]) continue
            cue[key] = Object.fromEntries(Object.entries(cue[key]).filter(([index]) => +index !== i).map(([index, value]) => [+index > i ? +index - 1 : +index, value]))
          }
        })
        if (activeSlot > i) activeSlot--
        activeSlot = Math.max(0, Math.min(activeSlot, slots.length - 1))
        if (!slots.length) { slotPicked = false; autoSpace.value = null }
        selectedRobots.clear()
        a2On.delete(slot.n)
        const previousMode = accessMode
        for (const mode of ['enter', 'exit']) { accessMode = mode; compactFlags() }
        accessMode = previousMode
        sim3dTrails = { key:'', list:[] }
      })
      refreshRobotTopology()
      toast('已删除 ' + slot.n + '，可撤销恢复')
    }
    cleanupFns.push(() => { delete el.__removeRobotSlot })
    function refreshRobotTopology() {
      renderStageDots(); renderTransitList(); renderAccessMap(); renderDanceLib()
    }
    selectAddedDance = key => {
      if(inlineEdit.value) { toast('请先完成当前舞蹈编辑'); return }
      const [si,bi]=key.split(':').map(Number), block=slots[si]?.blocks[bi]
      if(!block) return
      chosen.clear(); chosen.add(block); markSelection()
      el.querySelector(`#trackRows .track-block[data-slot="${si}"][data-blockidx="${bi}"]`)?.scrollIntoView({behavior:'smooth',block:'nearest',inline:'center'})
    }
    previewAddedDance = key => {
      const [si,bi]=key.split(':').map(Number), b=slots[si]?.blocks[bi]
      if(b) openDancePreview(b.name)
    }
    favoriteAddedDance = key => {
      const [si,bi]=key.split(':').map(Number), b=slots[si]?.blocks[bi]
      if(!b) return
      const d=danceOfBlock(b)
      if(!d) return
      if(danceFavorites.has(d.id)) danceFavorites.delete(d.id); else danceFavorites.add(d.id)
      try { localStorage.setItem(danceFavoriteKey,JSON.stringify([...danceFavorites])) } catch { toast('标记已更新，但无法在此浏览器中保存') }
      renderDanceLib(); markSelection()
    }
    addAddedDance = key => {
      const [si,bi]=key.split(':').map(Number), slot=slots[si], b=slot?.blocks[bi]
      if(!b || slot.locked) return
      edit(()=>{ const start=Math.max(0,...slot.blocks.map(x=>(Number(x.start)||0)+blockDur(x))); slot.blocks.push({...clone(b),start}) })
    }
    removeAddedDance = key => {
      const [si,bi]=key.split(':').map(Number), slot=slots[si]
      if(!slot?.blocks[bi] || slot.locked) return
      edit(()=>{ chosen.delete(slot.blocks[bi]); slot.blocks.splice(bi,1) })
    }
    function restore(value) {
      stopPlayback()
      const s = JSON.parse(value)
      const topologyChanged = slots.length !== s.slots.length || slots.some((slot, i) => slot.n !== s.slots[i].n)
      slots = s.slots; formationCues = s.formationCues; lightCues = s.lightCues
      restoreCueSafetySettings(s.safety)
      if (s.formation) Object.assign(formation, s.formation)
      activeSlot = Math.max(0, Math.min(s.activeSlot ?? activeSlot, slots.length - 1))
      slotPicked = !!s.slotPicked
      if (s.referenceAudio) { a2On.clear(); s.referenceAudio.forEach(n => a2On.add(n)) }
      selectedRobots.clear()
      sim3dTrails = { key:'', list:[] }
      audioA1 = s.audio.map(c => ({ ...c, follow: c.follow && slots[c.follow.si]?.blocks[c.follow.bi] ? { block: slots[c.follow.si].blocks[c.follow.bi], base: c.follow.base } : null }))
      audioSeq = Math.max(audioSeq, ...audioA1.map(c => c.id + 1))
      chosen.clear(); refresh()
      if (topologyChanged) refreshRobotTopology()
    }
    function copy() {
      clipboard = []
      slots.forEach((s, si) => s.blocks.forEach(b => { if (chosen.has(b) && !b.isTransit) clipboard.push({ type:'dance', si, value:clone(b), start:Number(b.start) || 0, dur:blockDur(b) }) }))
      audioA1.forEach(c => { if (chosen.has(c)) clipboard.push({ type:'music', value:clone({ ...c, follow:null }), start:c.manual.from, dur:c.manual.srcEnd - c.manual.srcStart }) })
      markSelection()
      if (clipboard.length) toast('已复制，粘贴时优先放在播放头')
    }
    function paste() {
      if (!clipboard.length) return
      if (clipboard.some(c => c.type === 'dance' && (!slots[c.si] || slots[c.si].locked))) { toast('目标轨道不存在或已锁定'); return }
      edit(() => {
        const origin = Math.min(...clipboard.map(c => c.start))
        const existing = c => c.type === 'music' ? audioA1.map(x => [x.manual.from, x.manual.srcEnd - x.manual.srcStart]) : slots[c.si].blocks.map(x => [Number(x.start) || 0, blockDur(x)])
        let anchor = playheadSec
        const clashes = clipboard.some(c => existing(c).some(([s, d]) => anchor + c.start - origin < s + d - .001 && anchor + c.start - origin + c.dur > s + .001))
        if (clashes) anchor = Math.max(0, ...clipboard.flatMap(c => existing(c).map(([s, d]) => s + d)))
        chosen.clear()
        clipboard.forEach(c => {
          const value = clone(c.value), start = anchor + c.start - origin
          if (c.type === 'music') { value.id = audioSeq++; value.manual.from = start; audioA1.push(value) }
          else { value.start = start; slots[c.si].blocks.push(value); slots[c.si].blocks.sort((a,b) => a.start - b.start) }
          chosen.add(value)
        })
        if (clashes) toast('播放头处放不下，已粘贴到对应轨道末尾')
      })
    }
    function splitAt(t, target, only = null) {
      const hits = []
      if (target !== 'music') slots.forEach(s => {
        if (s.locked) return
        s.blocks.forEach(b => { const start = Number(b.start) || 0; if (!b.isTransit && (!only || only === b) && t - start >= .1 && start + blockDur(b) - t >= .1) hits.push({ s, b, start }) })
      })
      if (target !== 'dance') audioA1.forEach(b => {
        if ((!only || only === b) && t - b.manual.from >= .1 && b.manual.from + b.manual.srcEnd - b.manual.srcStart - t >= .1) hits.push({ b })
      })
      if (!hits.length) { toast('此位置没有可分割的片段（走位和锁定轨道不参与）'); return }
      edit(() => hits.forEach(({s,b,start}) => {
        if (s) {
          const offset = Number(b.sourceStart) || 0, end = offset + blockDur(b), cut = offset + t - start
          const right = { ...clone(b), start:t, sourceStart:cut, sourceEnd:end }
          b.sourceStart = offset; b.sourceEnd = cut
          s.blocks.splice(s.blocks.indexOf(b) + 1, 0, right)
        } else {
          const cut = b.manual.srcStart + t - b.manual.from
          const right = { ...clone({ ...b, follow:null }), id:audioSeq++, manual:{ ...b.manual, from:t, srcStart:cut } }
          b.manual.srcEnd = cut; audioA1.push(right)
        }
      }))
    }
    const pausedSplit=mountPausedTrackSplit($('programPlayheadOverlay'),()=>{
      if(isPlaying || inlineEdit.value) return []
      const entries=[], t=playheadSec
      slots.forEach((s,si)=>{
        if(s.locked) return
        const b=s.blocks.find(b=>!b.isTransit && t-(Number(b.start)||0)>=.1 && (Number(b.start)||0)+blockDur(b)-t>=.1)
        if(b) entries.push({key:'dance-'+si,lane:el.querySelector(`#trackRows .track-lane[data-slot="${si}"]`),label:`在播放头分割${s.n}舞蹈轨`,split:()=>splitAt(t,'dance',b)})
      })
      audioA1.forEach(b=>{
        if(t-b.manual.from<.1 || b.manual.from+b.manual.srcEnd-b.manual.srcStart-t<.1) return
        const clip=el.querySelector(`#musicLaneP .a-clip.manual[data-id="${b.id}"]`)
        if(clip) entries.push({key:'music-'+b.id,lane:clip,label:'在播放头分割音乐轨',split:()=>splitAt(t,'music',b)})
      })
      return entries
    })
    refreshPausedSplits=pausedSplit.update
    cleanupFns.push(pausedSplit.dispose)
    const actions = {
      Undo: () => { if (undo.length) { redo.push(snapshot()); restore(undo.pop()) } },
      Redo: () => { if (redo.length) { undo.push(snapshot()); restore(redo.pop()) } },
      Multi: () => { multi = !multi; blade = false; markSelection() },
      Copy: copy, Paste: paste,
      ClearAll: () => {
        if (slots.some(s => s.locked)) { toast('请先解锁轨道，再清空整体'); return }
        if (window.confirm('清空所有舞蹈、音乐、队形走位及灯光轨道？可撤销，素材库不受影响。')) edit(() => { slots.forEach(s => { s.blocks = [] }); audioA1 = []; formationCues = []; lightCues = []; chosen.clear() })
      },
      Blade: () => { blade = !blade; multi = false; markSelection() },
      Split: () => splitAt(playheadSec, $('programSplitTarget').value),
      Help: () => window.alert('快捷键说明\n\nCtrl/Cmd + Z：撤销\nCtrl/Cmd + Shift + Z / Ctrl + Y：重做\nCtrl/Cmd + C：复制选中片段\nCtrl/Cmd + V：粘贴到播放头，放不下则接到轨道末尾\nCtrl/Cmd + K：按指定轨道在播放头分割\nShift/Ctrl + 点击：多选\n右键舞蹈块：删除\n刀片分割：点击舞蹈或音乐块分割，再次点击工具退出。\n走位与锁定轨道不参与分割。')
    }
    Object.entries(actions).forEach(([name, fn]) => $('program' + name + 'Tool').addEventListener('click', () => { if (!inlineEdit.value || name === 'Help') fn(); else toast('请先完成当前舞蹈编辑') }))
    const down = e => {
      if (e.target.closest('#programTrackTools,.paused-track-split,.source-range-add,.a-ref-add,.music-source-half,#fullSongOverviewBlock,.slot-remove') || inlineEdit.value) return
      pending = snapshot()
      const n = e.target.closest('#trackRows .track-block[data-role="dance"], #musicLaneP .a-clip.manual')
      if (!n || e.button !== 0 || e.target.closest('button,.a-del,.blockdel')) return
      const obj = objectOf(n)
      if (!obj) return
      if (blade) {
        e.preventDefault(); e.stopImmediatePropagation(); pending = null
        const start = obj.manual ? obj.manual.from : Number(obj.start) || 0
        splitAt(start + (e.clientX - n.getBoundingClientRect().left) / PX_PER_SEC, obj.manual ? 'music' : 'dance', obj)
        return
      }
      const additive = multi || e.shiftKey || e.ctrlKey || e.metaKey
      if(obj.manual) {
        musicIdx=obj.manual.musicIndex; noMusicMode=false; musicSel.value=String(musicIdx)
        trim={start:obj.manual.srcStart,end:obj.manual.srcEnd,locked:false}
        renderMusicSectionsOverview();renderWaveOverview();renderTrimOverview();syncSourceMusic()
      }
      if (!additive) chosen.clear()
      if (additive && chosen.has(obj)) chosen.delete(obj); else chosen.add(obj)
      markSelection()
      if (additive) { e.preventDefault(); e.stopImmediatePropagation() }
    }
    let timer
    const up = () => {
      const before = pending; pending = null
      if (before) timer = setTimeout(() => remember(before), 0)
    }
    const key = e => {
      if (!(e.ctrlKey || e.metaKey) || inlineEdit.value || e.target.closest('input,textarea,select,[contenteditable]')) return
      const name = ({ z:e.shiftKey ? 'Redo':'Undo', y:'Redo', c:'Copy', v:'Paste', k:'Split' })[e.key.toLowerCase()]
      if (name) { e.preventDefault(); actions[name]() }
    }
    el.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up)
    el.addEventListener('keydown', key)
    const observer = new MutationObserver(markSelection)
    observer.observe($('trackRows'), { childList:true, subtree:true })
    observer.observe($('musicLaneP'), { childList:true, subtree:true })
    cleanupFns.push(() => { clearTimeout(timer); observer.disconnect(); el.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', up); el.removeEventListener('keydown', key) })
    markSelection()
  }
  bindTimelineZoom()
  syncTransport()
  // 指令轨道页现在是默认打开的页面，标尺/播放条要等布局完成后再排一遍宽度。
  requestAnimationFrame(() => { renderTimeRulerP(); syncTransport() })

  // 之前"选定音乐"/裁剪片段只是编排页里的临时展示状态（musicIdx/trim），保存节目时从没写回
  // 节目记录本身——节目库卡片、执行APP拿到的还是创建节目时随便填的旧 music 字段，跟这里编排页
  // 实际选的音乐对不上。这里把当前选中的音乐（含裁剪片段/节拍）落回 program.music* 字段，
  // 执行APP端"开始表演"要用同一段音乐同步播放，靠的就是这份数据。
  function saveProgram({ stay = false } = {}) {
    if (program.value) {
      // 旧草稿里可能带着以前在 Web 选的执行结果，保存时去掉，方案统一到 App 选择。
      program.value.count = slots.length
      program.value.slots = JSON.parse(JSON.stringify(slots, (k, v) => (k === 'executionResult' || k === 'sourceSnapshot') ? undefined : v))
      program.value.spaceRequirement = { ...programSpaceRequirement.value }
      program.value.formation = JSON.parse(JSON.stringify(formation))
      program.value.formationCues = JSON.parse(JSON.stringify(formationCues))
      program.value.formationSafety = cueSafetySettings()
      delete program.value.executionReady
      delete program.value.executionNotice
      // 音频区：把音乐轨上的片段（含合并去重后的舞蹈音乐、手动音乐）整份落到节目记录上。music/musicClip 仍然
      // 写第一段，让还只认单段音乐的执行APP端不至于没有音乐（多片段的播放/混音是执行APP端的后续工作）。
      const plan = computeAudioPlan()
      program.value.audioClips = plan.a1.map(c => ({
        kind: c.kind, musicIndex: c.musicIndex, name: musicOptions[c.musicIndex].name, srcStart: +c.srcStart.toFixed(2), srcEnd: +c.srcEnd.toFixed(2),
        start: +c.from.toFixed(2), bpm: c.bpm, fromDance: c.origin || undefined, follows: !!c.key, key: c.key || undefined,
      }))
      program.value.audioOut = { music: a1On, reference: [...a2On] } // 打开了输出的音轨；没列出的都是静音（音乐轨默认输出，参考轨默认静音）
      // 灯光提示按时间点写回节目记录，连同每条的灯光场景一起随节目下发到 Pad 执行。
      program.value.lightCues = lightCues.map(c => ({ t: +c.t.toFixed(2), dur: +c.dur.toFixed(2), lane: c.lane, name: c.name, fade: +c.fade.toFixed(2), note: c.note || undefined, scene: { ...c.scene }, plan: c.plan || undefined }))
      program.value.lightLanes = [...lightLanes]
      program.value.lightPlan = { ...lightPlan }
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
    recordOperation(program.value, stay ? '保存进退场配置' : '保存节目编排')
    workspaceTab.markSaved()
    if (stay) return
    toast('节目已保存为草稿，正在跳转节目库列表 →')
    setTimeout(() => router.push('/programs'), 600)
  }
  el.__saveProgram = saveProgram
  el.__pauseWorkspace = stopPlayback
})

onBeforeUnmount(() => { cleanupFns.forEach(fn => fn()); cleanupFns = [] })
</script>

<template>
  <div ref="root" class="layout3" :data-workspace="activeWorkspace">
    <!-- 主编辑区：跟舞蹈编排页一样，只有"主内容 + 右侧栏"两栏，节目信息挪到右边跟舞蹈库放一起了 -->
    <div class="panel program-main-panel">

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
        <PreviewArea adaptive-half :default-library-width="380" v-slot="{ reset }">
        <div class="preview-with-side" :class="{ 'material-split': !inlineEdit }">
          <PreviewWindow class="preview-main" title="节目预览" @reset="reset">
            <template #title><div class="preview-tabbar" id="previewTabbar" role="group" aria-label="节目预览视图切换"></div></template>
            <div v-if="largeMaterialPreview && selectedMaterial" class="large-material-preview"><button type="button" class="material-back" @click="largeMaterialPreview = false">返回节目预览</button><MaterialPreview kind="舞蹈" :name="selectedMaterial.name" :movable="false" /></div>
            <!-- 预览屏幕：播放条像视频播放器一样叠在屏幕底部——播放/后退/前进居中，进度条在上、按钮在进度条下面。
                 时间放在右下角；不再单独占时间轴下面一行。 -->
            <div class="preview-screen">
              <div v-if="!hasPreviewContent && !inlineEdit" class="program-preview-empty">
                <div class="program-preview-empty-message"><span class="preview-empty-title"><span class="empty-preview-alert">!</span><span>还没有舞蹈</span></span><span class="preview-empty-description">从<button type="button" class="library-hint-link" @pointerdown.stop @click.stop="highlightDanceLibrary"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3"/></svg>舞蹈库</button><span>添加后即可预览</span></span></div>
              </div>
              <div id="previewSingleSlot" class="preview-single-slot"></div>
              <div id="previewComboWrap" class="preview-combo-wrap" style="display:none;">
                <div id="previewComboTop" class="preview-combo-top"></div>
                <div id="previewComboBottom" class="preview-combo-bottom"></div>
              </div>
              <div class="preview-resize" id="previewResize" title="上下拖动调整预览窗口的高度，双击恢复默认"><i></i></div>
              <div class="screen-transport">
                <div class="transport-premiere" id="programTransport">
                  <div class="timeline-controls">
                    <button type="button" class="transport-skipbtn" id="programBackBtn" title="回到开头" aria-label="回到开头">|‹</button>
                    <button type="button" class="transport-skipbtn" id="programPreviousFrameBtn" title="上一帧（30fps）" aria-label="上一帧"><EditorToolIcon name="previousFrame" /></button>
                    <button type="button" class="transport-playbtn" id="programPlayBtn" title="播放">▶</button>
                    <button type="button" class="transport-skipbtn" id="programNextFrameBtn" title="下一帧（30fps）" aria-label="下一帧"><EditorToolIcon name="nextFrame" /></button>
                    <button type="button" class="transport-skipbtn" id="programForwardBtn" title="前进">›|</button>
                  </div>
                  <span class="transport-time" id="programTimeLbl">0:00/0:00</span>
                  <input type="range" id="programScrub" min="0" max="100" step="any" value="0">
                  <button type="button" class="transport-link off" id="programLightLinkBtn">💡 灯光台 · 测试用</button>
                </div>
              </div>
            </div>
          </PreviewWindow>
          <div :id="materialSplitTarget" class="material-library-column" v-show="!inlineEdit"></div>
          <div class="inline-preview-side" v-if="inlineEdit">
            <div class="inline-preview-head">
              <span class="badge accent">人体预览 · HUMAN FK</span>
              <span class="inline-preview-name">{{ inlineEditDance ? inlineEditDance.name : '' }}</span>
            </div>
            <canvas ref="inlinePreviewCanvas"></canvas>
          </div>
        </div>
        </PreviewArea>

        <!-- 下面三块是实际内容，平时被上面的 JS 搬进 single-slot 或 combo-top/bottom 里，自己不占地方。 -->
        <div id="sim3dSection" class="preview-section" style="display:none;">
          <div class="sim3d-wrap" id="sim3dHost"></div>
        </div>
        <div id="formationSkelSection" class="preview-section" style="display:none;">
          <div class="formation-skel-wrap"><canvas id="formationSkelCanvas"></canvas></div>
        </div>
        <div id="stagePreviewSection" class="preview-section" :class="{ 'fig-contour': figMode === 'contour' }" style="display:none;">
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
                <span class="zone-label stage-label" v-if="!boundMap">{{ stageLabelText }}</span>
              </div>
            </div>
          <div class="traj-bar" id="trajBar" style="display:none;">
            <label class="traj-toggle"><input type="checkbox" v-model="showDanceTraj"> 显示舞蹈全程轨迹</label>
            <span id="trajSummary"></span>
          </div>
          </div>
        </div>
        <div id="previewGridSection" class="preview-section" style="display:none;">
          <div class="grid-head">
            <div class="fig-pill" id="gridFig" title="显示形象"><em class="fp-lab"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7" r="3.2"/><path d="M5 21v-3a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v3"/></svg>形象</em><button type="button" data-fig="robot">机器人</button><button type="button" data-fig="human">人形</button><button type="button" data-fig="skeleton">骨架</button></div>
            <div class="panel-title">全部位号动作预览（<span id="previewCountTag">5</span>）</div></div>
          <div class="previewgrid" id="previewGrid" style="margin-top:8px;"></div>
        </div>

        <div class="timeline-wrap program-timeline-wrap" id="programTimelineWrap" style="margin-top:0;">
          <div class="track-row" :class="{ dimmed: inlineEdit }">
            <div class="track-label ruler-label">时间标尺</div>
            <div class="track-lane ruler-lane" id="timeRulerP"></div>
          </div>
          <div class="program-playhead-overlay" id="programPlayheadOverlay" :class="{ dimmed: inlineEdit }">
            <div class="program-playhead-handle" id="programPlayheadHandle">
              <div class="program-playhead-tc" id="programPlayheadTC">0:00</div>
            </div>
          </div>
          <!-- 灯光放在所有轨道的最上面：灯光是整场的氛围层，一眼就能看到全场的灯光走向 -->
          <!-- 灯光指令轨：不管有没有真的接了声光控制系统都能编排，接了之后每条提示能再填一个
               目标场景编号，跟外部控台（QLC+ 等）对上号。内容全由 renderLightRow 生成。 -->
          <div class="track-row" id="lightRowWrap" :class="{ dimmed: inlineEdit }">
            <div class="track-label light-row-label"><span>灯光</span></div>
            <div class="track-lane light-lane light-head-lane" id="lightRow"></div>
          </div>
          <!-- 灯光泳道：每个灯组一行（全部灯 / 左侧 / 前排…），下面覆盖上面；内容全由 renderLightRow 生成 -->
          <div id="lightLaneRows" :class="{ dimmed: inlineEdit }"></div>
          <div class="track-row" id="programMusicRow">
            <div class="track-label music-ref-label"><span>音乐轨道</span></div>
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
          <!-- 选曲区：点「音乐轨道」标签里的「选曲」展开，就在音乐轨道下面；头部（音乐 · 当前候选）收在里面不再单独占一行 -->
          <div id="fullSongOverviewBlock" style="display:none;">
            <div class="lanehead lanehead-emphasis">
              <span class="track-label" style="width:auto;">原曲素材</span><span id="programSourceUsageSummary" class="source-usage-summary"></span>
              <span class="music-meta" id="musicMeta"></span>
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
              <!-- 选好一段后：拖进音乐轨 / 放进音乐轨 / 上传自己的音乐。收起时轨道空状态里也有这两个入口 -->
              <div class="music-edit-actions">
                <span class="sel-drag" id="selDragChip" draggable="false" title="拖到指令轨道的音乐轨，把当前选区作为一段音乐放进去"></span>
                <button type="button" class="btn small ghost" id="musicAddBtn" style="padding:3px 10px;" title="把当前选区接在音乐轨最后一段后面">＋ 放进音乐轨</button>
                <button type="button" class="btn small ghost" id="musicUploadBtn" style="padding:3px 10px;" title="上传自己的音乐（mp3 / wav），在浏览器里分析节拍和段落，文件不上传到服务器">⬆ 上传音乐</button>
                <input type="file" id="musicUploadFile" accept="audio/*" hidden>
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
          <!-- 音频区：音乐轨（上一行，音乐参考行改名而来，默认为空，用户把选择器的选区或 参考轨 里的舞蹈音乐片段拖进来）+
               参考轨（这里，每台机器人一条轨道，自动取自它轨道上的舞蹈块，不合并）。内容全由 renderAudioSection 生成。 -->
          <div id="a2Rows" :class="{ dimmed: inlineEdit }"></div>
          <!-- 队形变换标记条：每个节点一个图钉，点开就是①同一套地图弹窗，新建/编辑/改名都直接在
               这条轨道上完成，不用跳标签页。"＋ 队形"按钮放进左侧固定的标签格里（不随横向滚动、
               也不占车道自身坐标），不然车道最左端永远钉着的"开场队形"图钉会跟它撞在一起。 -->
          <div class="track-row" id="cueMarkerRowWrap" :class="{ dimmed: inlineEdit }">
            <div class="track-label cue-marker-label">
              <span class="cue-label-title">{{ hasVenue ? '队形变换' : '队形' }}</span>
              <div class="cue-label-body" v-if="hasVenue">
                <!-- 固定按钮：＋ 添加下一个队形节点，▶ 连续预览全部 -->
                <div class="cue-label-btns">
                  <button type="button" class="cue-mark-add-btn" title="添加队形节点" @click="root.__openAddCueModal && root.__openAddCueModal()">＋</button>
                  <button type="button" class="cue-mark-add-btn play" title="连续预览：从开场队形开始，按顺序播放所有已加入轨道的队形节点走位过程" @click="root.__playAllCuesPreview && root.__playAllCuesPreview()">▶</button>
                </div>
                <!-- 开场队形不占时间轴：入场后站好的基准站位放在这里；时间轴 0 秒就可以直接接第一个队形变换 -->
                <div class="cue-start-slot" id="cueStartSlot"></div>
              </div>
            </div>
            <div class="track-lane cue-marker-lane" id="cueMarkerRow"></div>
          </div>
          <div class="program-track-tools" id="programTrackTools">
            <button type="button" class="program-track-tool" id="programUndoTool" title="撤销"><EditorToolIcon name="undo" />撤销</button>
            <button type="button" class="program-track-tool" id="programRedoTool" title="重做"><EditorToolIcon name="redo" />重做</button>
            <button type="button" class="program-track-tool" id="programMultiTool" title="多选"><EditorToolIcon name="select" />多选</button>
            <button type="button" class="program-track-tool" id="programCopyTool" title="复制"><EditorToolIcon name="copy" />复制</button>
            <button type="button" class="program-track-tool" id="programPasteTool" title="粘贴"><EditorToolIcon name="paste" />粘贴</button>
            <button type="button" class="program-track-tool" id="programClearAllTool" title="清空整体"><EditorToolIcon name="clear" />清空整体</button>
            <button type="button" class="program-track-tool" id="programBladeTool" title="刀片分割"><EditorToolIcon name="blade" />刀片分割</button>
            <span class="program-split-controls"><label><select id="programSplitTarget" aria-label="播放头分割目标轨道"><option value="dance">舞蹈轨</option><option value="music">音乐轨</option><option value="all">全部轨道</option></select></label><button type="button" class="program-track-tool" id="programSplitTool" title="在播放头处分割指定轨道，无需选中片段"><EditorToolIcon name="split" />播放头分割</button></span>
            <button type="button" class="program-track-tool" id="programHelpTool" title="查看快捷键说明"><EditorToolIcon name="keyboard" />快捷键？</button>
            <span hidden><button id="programGotoStartBtn"></button><button id="programClearBtn"></button></span>
          </div>
          <div id="trackRows"></div>
        </div>
        <!-- 轨道横向缩放条：滑块代表当前可见的时间窗口，拖中间=左右滚动，拖两端=放大缩小；
             ＋/－ 按钮和 Ctrl+滚轮同样可以缩放。原生横向滚动条已隐藏（它会压住最后一行轨道）。 -->
        <div class="track-size-presets" role="group" aria-label="轨道行高" title="统一调整所有轨道的上下高度，不改变时间轴缩放"><button type="button" data-track-size="12" aria-pressed="false"><EditorToolIcon name="small" />小</button><button type="button" data-track-size="20" aria-pressed="true"><EditorToolIcon name="medium" />中</button><button type="button" data-track-size="36" aria-pressed="false"><EditorToolIcon name="large" />大</button></div>
        <div class="tl-zoombar" id="tlZoomBar" :class="{ dimmed: inlineEdit }" title="拖动中间平移时间轴，拖动两端缩放时间窗口">
          <div class="timeline-meter-slot"><div class="audio-meter" title="音频电平 · dBFS"><div class="audio-meter-fill" id="programAudioMeterFill"></div></div></div>
          <button type="button" class="tl-zb-btn" id="tlZoomOut" title="缩小">－</button>
          <div class="tl-zb-track" id="tlZoomTrack"><div class="tl-zb-thumb" id="tlZoomThumb"><i class="tl-zb-h l"></i><i class="tl-zb-h r"></i></div></div>
          <button type="button" class="tl-zb-btn" id="tlZoomIn" title="放大">＋</button>
          <span class="tl-zb-lbl" id="tlZoomLbl">100%</span>
          <button type="button" class="tl-zb-btn fit" id="tlZoomFit" title="显示完整编排，并在末尾保留空余轨道">适应</button>
        </div>
      </div>

      <div class="tabpanel" data-tabpanel-scope="pb" data-tabpanel="access">
        <!-- 进退场路径：入场只关心固定目的地（①里定好的表演站位），不需要画起点；退场目的地
             要人工在地图上拖拽打点，字母 A/B/C…标号跟舞台点位的数字 1/2/3…区分开。入场/退场
             两种模式互斥展示，不会两套箭头/点位叠在一起看不清。 -->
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
              <span class="zone-label stage-label" v-if="!boundMap">{{ stageLabelText }}</span>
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
        </div>
        </div>
        <div id="accessMapResize" class="access-map-resize" role="separator" tabindex="0" aria-label="调整地图高度" aria-orientation="horizontal" aria-valuemin="180" aria-valuemax="400" aria-valuenow="240" title="上下拖动调整地图高度，方向键微调"><span></span></div>
        <div class="access-flow-toolbar"><div class="panel-title" id="accessFlowTitle">进场任务流编排</div></div>
        <div class="access-instr-list" id="accessInstrList"></div>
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
      <div class="panel rightpanel program-workflow-panel" v-show="!inlineEdit">
        <section class="editor-global-info" aria-label="节目全局设置">
          <div class="editor-global-actions"><slot name="global-actions" /></div>
          <EditorNameField label="节目名称" :model-value="program?.name || ''" @update:model-value="program && (program.name = $event)" />
          <RecordMetadata :record="program" />
        </section>
        <div class="tabs side-tabbar program-workspace-tabs" data-tabs="pb">
          <button type="button" class="tab active" data-tab-target="track"><span class="workflow-number">1</span>节目编排</button>
          <button type="button" class="tab" data-tab-target="access" :disabled="!boundMap" :title="!boundMap ? '没有绑定地图，无需编排进退场路径' : accessStatusHint"><span class="workflow-number">2</span>进退场编排<span v-if="boundMap && accessNeedsSetup" class="access-pending-mark" aria-label="进退场待编排">!</span></button>
        </div>

        <div class="program-workflow-scroll">
        <div v-show="activeWorkspace === 'track'" class="program-info-section">
        <div class="program-info-content">
        <div class="info-card ic-base">
          <div class="ic-head"><span class="ic-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h7M9 17h5"/></svg></span>基本信息</div>
          <div class="base-robot-heading">
            <button type="button" class="base-slot-toggle" :aria-expanded="robotSlotsExpanded" aria-controls="slotList" aria-label="展开或收起机器人位号" @click="robotSlotsExpanded = !robotSlotsExpanded"><span id="baseRobotInfo"></span><svg :class="{ expanded:robotSlotsExpanded }" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m5 3 5 5-5 5"/></svg></button>
            <ElButton type="primary" size="small" class="add-slot-btn" @click="root.__openAddSlotModal && root.__openAddSlotModal()">＋ 新增位号</ElButton>
          </div>
          <input type="number" id="robotCountInput" value="5" min="0" max="12" readonly style="display:none;">
          <div id="slotList" v-show="robotSlotsExpanded"></div>
          <div class="base-grid" id="baseInfoGrid"></div>
          <section class="base-space-section" v-if="program" aria-label="空间需求">
            <div class="ic-sub base-space-heading">空间需求<span class="base-space-auto" title="按所有机器人的舞蹈位移和走位范围自动汇总">自动计算</span></div>
          <div class="space-grid">
            <div><div class="bi-top"><i><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg></i><span title="最小长度">最小长</span></div><b>{{ programSpaceRequirement.length }}<em>m</em></b></div>
            <div><div class="bi-top"><i><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v16M8 7l4-4 4 4M8 17l4 4 4-4"/></svg></i><span title="最小宽度">最小宽</span></div><b>{{ programSpaceRequirement.width }}<em>m</em></b></div>
            <div><div class="bi-top"><i><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V5M6 11l6-6 6 6M5 20h14"/></svg></i><span title="建议净高">建议高</span></div><b>{{ programSpaceRequirement.height }}<em>m</em></b></div>
          </div>
          </section>
        </div>

        <div class="info-card ic-venue" v-if="program">
          <div class="ic-head"><span class="ic-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.4"/></svg></span>演出场地<button type="button" class="ic-head-link" v-if="venueTabNow === 'map' && boundMap" title="去地图上标注表演区等功能区域" @click="router.push(`/maps/${boundMap.id}`)">标注当前地图 ›</button></div>
          <div class="field full" style="margin:0;">
          <div class="venue-seg" role="tablist">
            <button type="button" v-for="t in VENUE_TABS" :key="t.key" role="tab" :class="{ on: venueTabNow === t.key }"
              :disabled="!canEditMap" @click="pickVenueTab(t.key)">{{ t.label }}</button>
          </div>

          <!-- 真实地图：绑定"地图上传与处理"里标好表演区的地图，可多张，当前使用其中一张；模拟场地：没有地图，填场地长 × 宽（米） -->
          <template v-if="venueTabNow === 'map' || venueTabNow === 'size'">
            <template v-if="venueTabNow === 'map'">
              <div class="map-bind-row" style="margin-top:10px;">
                <select value="" :disabled="!canEditMap || !addableMaps.length" @change="addMapVenue($event.target.value); $event.target.value = ''">
                  <option value="">{{ addableMaps.length ? '＋ 添加地图' : '没有更多可添加的地图' }}</option>
                  <option v-for="m in addableMaps" :key="m.id" :value="m.id">{{ m.name }}</option>
                </select>
              </div>
            </template>
            <div class="size-form" v-else>
              <label>长 <input type="number" min="1" step="0.5" v-model="sizeFormLen"> m</label>
              <label>宽 <input type="number" min="1" step="0.5" v-model="sizeFormWid"> m</label>
              <button type="button" class="btn small primary" :disabled="!canEditMap" @click="addSizeVenue">添加</button>
            </div>
            <div class="venue-list" v-if="shownVenues.length" style="margin-top:8px;">
              <div class="venue-entry" v-for="v in shownVenues" :key="v.id" :class="{ 'is-active': v.id === program.activeVenueId }">
                <div class="venue-item" v-if="v.kind === 'map'" :class="{ active: v.id === program.activeVenueId }"
                  role="button" tabindex="0" :title="v.id === program.activeVenueId ? '当前使用中' : '点击切换到这张地图'"
                  @click="canEditMap && activateVenue(v.id)">
                  <div class="map-bind-thumb" v-if="findMap(v.mapId)"><MapZonesOverlay :map="findMap(v.mapId)" :rotate="false" /></div>
                  <div class="venue-main">
                    <div class="venue-name">{{ venueName(v) }}</div>
                    <div class="venue-sub" v-if="venueSize(v)">
                      表演区 {{ venueSize(v).length.toFixed(1) }} × {{ venueSize(v).width.toFixed(1) }} m
                      <span :class="venueFit(v).ok ? 'venue-ok' : 'venue-bad'">{{ venueFit(v).ok ? '够用' : '空间不足' }}</span>
                    </div>
                    <div class="venue-sub" v-else>地图未填写场地尺寸</div>
                  </div>
                  <button type="button" class="venue-x" v-if="canEditMap" title="移除这张地图" aria-label="移除这张地图" @click.stop="removeVenue(v.id)">×</button>
                </div>
                <div class="venue-item" v-else :class="{ active: v.id === program.activeVenueId }"
                  role="button" tabindex="0" :title="v.id === program.activeVenueId ? '当前使用中' : '点击切换到这个尺寸'"
                  @click="canEditMap && activateVenue(v.id)">
                  <div class="map-bind-thumb size-thumb"><span>{{ v.length }}×{{ v.width }}</span></div>
                  <div class="venue-main">
                    <div class="venue-name">{{ venueName(v) }}</div>
                    <div class="venue-sub">
                      <span :class="venueFit(v).ok ? 'venue-ok' : 'venue-bad'">{{ venueFit(v).ok ? '够用' : '空间不足' }}</span>
                    </div>
                  </div>
                  <button type="button" class="venue-x" v-if="canEditMap" title="移除这个尺寸" aria-label="移除这个尺寸" @click.stop="removeVenue(v.id)">×</button>
                </div>
                <!-- 灯位紧跟在所属场地下面；展开时自动切换为当前场地。 -->
                <div class="size-lights">
                  <div class="sl-head" :class="{ open: sizeLightsExpanded === v.id }">
                    <button type="button" class="sl-fold-btn" :aria-expanded="sizeLightsExpanded === v.id" @click="toggleSizeLights(v)">
                      <span class="sl-fold-title">灯位</span>
                      <span class="sl-count">{{ venueLights(v).length }} 盏</span>
                      <span class="sl-chevron" aria-hidden="true">⌄</span>
                    </button>
                    <template v-if="canEditMap && sizeLightsExpanded === v.id">
                      <button type="button" class="btn small" :class="{ primary: slPlacing === 'hang' }" @click="slStartPlace('hang')" :disabled="!lightHost" title="加一盏吊在上方的灯：点了之后在平面图上点要放的位置">＋ 顶部灯</button>
                      <button type="button" class="btn small" :class="{ primary: slPlacing === 'floor' }" @click="slStartPlace('floor')" :disabled="!lightHost" title="加一盏放在地上的灯：点了之后在平面图上点要放的位置">＋ 落地灯</button>
                      <button type="button" class="btn small ghost" @click="resetSizeLights" :disabled="!lightHost" title="恢复默认四盏灯及其位置">重置</button>
                    </template>
                  </div>
                  <div class="sl-body" v-if="sizeLightsExpanded === v.id && program.activeVenueId === v.id">
                  <p class="panel-note" v-if="!lightHost" style="margin:6px 0 0;">这张地图还没填实际场地尺寸，灯位要按米换算，先到地图里填好。</p>
                  <p class="panel-note" v-else-if="!sizeLights().length" style="margin:6px 0 0;">灯位都删光了，预览里就看不到灯光。点「＋ 顶部灯 / ＋ 落地灯」，再在图上点位置放。</p>
                  <!-- 俯视平面图：拖圆点摆灯，下面的数值跟着变；要精确再改数值 -->
                  <div class="sl-plan" v-if="slPlan" :class="{ placing: slPlacing }" @keydown.esc="slPlacing = ''">
                    <div class="slp-tip" v-if="slPlacing">在图上点一下放{{ slPlacing === 'hang' ? '顶部灯' : '落地灯' }}<button type="button" @click="slPlacing = ''">取消</button></div>
                    <svg :viewBox="`${slPlan.x0} ${slPlan.y0} ${slPlan.w} ${slPlan.h}`" preserveAspectRatio="xMidYMid meet" @click="slAddAt" @pointermove="slMove" @pointerup="slUp" @pointercancel="slUp">
                      <rect :x="slPlan.x0" :y="slPlan.y0" :width="slPlan.w" :height="slPlan.h" class="slp-bg" />
                      <rect v-if="!slPlan.isMap" :x="slPlan.x0" :y="slPlan.W" :width="slPlan.w" :height="slPlan.y0 + slPlan.h - slPlan.W" class="slp-aud" />
                      <polygon v-if="slPlan.zonePts" :points="slPlan.zonePts" class="slp-stage" />
                      <rect v-else-if="!slPlan.isMap" x="0" y="0" :width="slPlan.L" :height="slPlan.W" class="slp-stage" />
                      <text :x="slPlan.L / 2" :y="slPlan.W / 2" :font-size="slPlan.font * 1.1" class="slp-label">{{ slPlan.isMap ? '场地' : '舞台' }} {{ slPlan.L }}×{{ slPlan.W }} m</text>
                      <text v-if="!slPlan.isMap" :x="slPlan.L / 2" :y="slPlan.y0 + slPlan.h - slPlan.font * .6" :font-size="slPlan.font" class="slp-label faint">观众 ↓</text>
                      <text v-if="!slPlan.isMap" :x="slPlan.L / 2" :y="slPlan.y0 + slPlan.font * 1.3" :font-size="slPlan.font" class="slp-label faint">后台</text>
                      <g v-for="(l, i) in sizeLights()" :key="l.id" class="slp-light" :class="[l.mount, { on: slPick === l.id, lock: !canEditMap }]" @pointerdown="slDown($event, l)">
                        <circle :cx="l.x" :cy="l.y" :r="slPlan.r * 1.9" class="slp-hit" />
                        <circle :cx="l.x" :cy="l.y" :r="slPlan.r" class="slp-dot" />
                        <text :x="l.x" :y="l.y + slPlan.r * .38" :font-size="slPlan.r * 1.1" class="slp-no">{{ i + 1 }}</text>
                      </g>
                    </svg>
                    <div class="slp-legend"><i class="hang"></i>顶部<i class="floor"></i>落地<span>拖圆点挪位置</span></div>
                  </div>
                  <div class="sl-row" v-for="(l, i) in sizeLights()" :key="l.id" :class="{ picked: slPick === l.id }" @click="slPick = l.id">
                    <div class="sl-top">
                      <span class="sl-no">{{ i + 1 }}</span>
                      <input class="sl-name" :value="l.name" :disabled="!canEditMap" @change="setSizeLight(l, 'name', $event.target.value)">
                      <button type="button" class="venue-x" v-if="canEditMap" title="删除这盏灯" aria-label="删除这盏灯" @click="removeSizeLight(l.id)">×</button>
                    </div>
                    <div class="sl-grid">
                      <label>距左 m<input type="number" step="0.1" :value="l.x" :disabled="!canEditMap" @change="setSizeLight(l, 'x', $event.target.value)"></label>
                      <label>{{ lightHost?.isMap ? '距上' : '距后' }} m<input type="number" step="0.1" :value="l.y" :disabled="!canEditMap" @change="setSizeLight(l, 'y', $event.target.value)"></label>
                      <label>高度 m<input type="number" step="0.1" min="0" :value="l.height" :disabled="!canEditMap" @change="setSizeLight(l, 'height', $event.target.value)"></label>
                      <label>安装<select :value="l.mount" :disabled="!canEditMap" @change="setSizeLight(l, 'mount', $event.target.value)"><option value="hang">顶部</option><option value="floor">落地</option></select></label>
                    </div>
                  </div>
                  <p class="panel-note" v-if="sizeLights().length && lightHost?.isMap" style="margin:6px 0 0;">距左、距上都从地图左上角量起。</p>
                  <p class="panel-note" v-else-if="sizeLights().length" style="margin:6px 0 0;">距左、距后都从舞台左后角量起；距后比舞台宽还大，就是在观众那一侧。</p>
                  </div>
                </div>
              </div>
            </div>
            <p class="panel-note" v-if="venueTabNow === 'map' && !shownVenues.length" style="margin-top:6px;">还没有地图，从下方添加。</p>
            <p class="panel-note map-not-ready-note" v-if="venueTabNow === 'map' && boundMapNotReady" style="margin-top:4px;">⚠ 这张地图还没画表演区域，请去标注</p>
          </template>

          <!-- 无需场地：沿用一期固定站位 -->
          <template v-else>
            <div class="note-i"><i><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/></svg></i>只排一个静态开场站位，不做队形走位。</div>
          </template>

          <div class="fit-notice" v-if="activeVenue && activeVenue.fitPending">
            <b>已按新场地自动适配</b>，请复核：
            <div v-for="n in (activeVenue.fitNote || [])" :key="n" class="fit-warn">⚠ {{ n }}</div>
            <button type="button" class="btn small primary" style="margin-top:6px;" @click="root.__confirmVenueFit && root.__confirmVenueFit()">确认，已复核</button>
          </div>
          </div>
        </div>

        </div>

        </div>

        <div v-show="activeWorkspace === 'track'" class="program-library-section">
          <div class="info-card"><ProgramDanceSummary :items="addedDances" @select="selectAddedDance" @remove="removeAddedDance" @preview="previewAddedDance" @favorite="favoriteAddedDance" @add="addAddedDance" /></div>
        </div>
        <Teleport defer :to="'#' + materialSplitTarget">
        <div class="material-library-panel">
        <header class="material-library-header">
        <MaterialLibrarySort v-model="materialSort" v-model:descending="materialSortDescending" />
        <div class="floatbar"><strong>舞蹈库</strong><div class="library-header-actions"><AutoPlayToggle v-model="libraryAutoPlay" storage-key="program-editor-dances" /></div></div>
        <FloatingMaterialPreview v-if="selectedMaterial && !libraryAutoPlay" kind="舞蹈" :name="selectedMaterial.name" @close="selectedMaterial = null" />
        <!-- 嵌套编辑入口①：新建一支舞蹈，直接就地进入编辑（不跳路由）。跟单独去 /dance 新建
             是同一份数据、同一个工作台，区别只是这里进/出不离开当前节目。 -->
        <div class="library-search-row">
        <input type="text" id="danceSearch" placeholder="搜索舞蹈名称 / 曲目…" style="width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:var(--ui-radius, 4px); padding:9px 12px; font-size:13px;">
        
        <details class="library-filter-menu"><summary title="按状态和时长筛选">筛选<span>⌄</span></summary><div class="library-filter-popover">
        <select id="danceStatusFilter" aria-label="舞蹈状态筛选" style="margin-top:8px; width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:var(--ui-radius, 4px); padding:9px 12px; font-size:13px;">
          <option value="">全部状态</option>
          <option v-for="f in STATUS_FILTERS" :key="f.key" :value="f.key">{{ f.sub ? '　└ ' : '' }}{{ f.label }}</option>
        </select>
        <select id="danceDurFilter" style="margin-top:8px; width:100%; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:var(--ui-radius, 4px); padding:9px 12px; font-size:13px;">
          <option value="">全部时长</option>
          <option value="0-15">≤15s</option>
          <option value="15-25">15~25s</option>
          <option value="25-999">＞25s</option>
        </select>
        </div></details>
        </div>
          <button type="button" class="library-favorites-toggle" :aria-pressed="libraryFavoritesOnly" :title="libraryFavoritesOnly ? '正在仅显示收藏，点击显示全部' : '仅显示我的收藏'" @click="libraryFavoritesOnly = !libraryFavoritesOnly"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg>我的收藏</button>
        </header>
        <div id="danceLibList" data-default-columns="1" style="margin-top:10px; max-height:420px; overflow-y:auto;"></div>
        </div>
        </Teleport>
        <div v-show="activeWorkspace === 'access'" class="program-access-settings">
          <div class="info-card">
            <div class="ic-head"><span class="ic-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h7M9 17h5"/></svg></span><span>进退场配置</span><span class="access-status-tag" :class="{ pending: accessNeedsSetup }">{{ accessPendingLabel }}</span></div>
            <div class="access-map-summary">

              <div v-if="boundMap" class="access-current-map">
                <div class="access-map-thumb"><MapZonesOverlay :map="boundMap" :rotate="false" /></div>
                <div class="access-map-details"><strong id="accessVenueBadge" :title="boundMap.name">{{ boundMap.name }}</strong>
                  <span v-if="zoneMeters(boundMap)">表演区 {{ zoneMeters(boundMap).length.toFixed(1) }} × {{ zoneMeters(boundMap).width.toFixed(1) }} m</span>
                  <span v-else class="ui-hint">尚未设置表演区尺寸</span>
                </div>
                <button type="button" class="access-map-change" title="切换地图" aria-label="切换地图" @click="returnToVenueSettings"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3-4 4 4 4M2 7h8a4 4 0 0 1 4 4v2"/></svg></button>
              </div>
              <p v-else class="ui-hint">请先绑定真实地图。</p>
            </div>
            <div class="access-mode-toggle">
              <button type="button" class="tab-pill active" data-access-mode="enter">进场编辑</button>
              <button type="button" class="tab-pill" data-access-mode="exit">退场编辑</button>
            </div>
            <div id="accessSyncSummary" aria-label="同步点配置"></div>
            <div id="accessConfigSummary" aria-label="待处理内容" aria-live="polite"></div>

          </div>
        </div>
        </div>
        <div class="program-workflow-footer access-save-footer" v-show="activeWorkspace === 'access'">
          <button type="button" class="btn primary" id="saveAccessBtn">保存进退场配置</button>
        </div>
        <div class="program-workflow-footer" v-show="activeWorkspace === 'track'">
          <button type="button" class="btn primary" :disabled="!boundMap" :title="!boundMap ? '无需场地的节目无需编排进退场' : '前往进退场编排'" @click="root?.querySelector('.program-workspace-tabs [data-tab-target=access]')?.click()">下一步：进退场编排</button>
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
          <div style="display:flex; gap:8px; margin-top:10px;">
            <input type="text" v-model="inlinePoolSearch" placeholder="按名称搜索…" style="flex:1; min-width:0; background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:var(--ui-radius, 4px); padding:9px 12px; font-size:13px;">
            <button type="button" class="btn small" :disabled="!hasPerm('actions:generate')" :title="`单次生成最长 ${MAX_GENERATION_SECONDS} 秒`" @click="showMotionCreate = true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3ZM20 2v4m-2-2h4"/></svg>AI 生成动作</button>
          </div>
          <div class="chiplist" style="margin-top:8px;">
            <button type="button" class="sectionchip" v-for="c in inlinePoolCats" :key="c" :class="{ 'in-range': inlinePoolCat === c }" @click="inlinePoolCat = c">{{ c }}</button>
          </div>
          <div class="pool-frag-list">
            <div class="chip" v-for="a in inlinePoolFiltered" :key="a.name">
              <span class="chip-info">
                <i class="chip-dot" :style="{ background: a.color }"></i>
                <span class="chip-name" :title="a.source ? a.name + ' · ' + a.source : a.name">{{ a.name }}</span>
                <span class="badge chip-cat">{{ a.cat }}</span>
                <span class="badge chip-cat" v-if="a.isNew" style="color:var(--accent);">新</span>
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

    <MotionCreateModal v-if="showMotionCreate" context="program" initial-mode="gen" @close="showMotionCreate = false" @created="onMotionCreated" />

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
    <!-- 简单编排：选方案模板 + 配色 + 热烈程度，按音乐段落自动铺满灯光轨 -->
    <div class="modal-mask" style="z-index:110;" v-if="showPlanModal" @click.self="root.__cancelPlan && root.__cancelPlan()">
      <div class="modal-panel slot-modal light-modal light-plan-modal">
        <div class="modal-head">
          <div class="modal-title">自动生成 · 选一个灯光风格</div>
          <button class="modal-close" @click="root.__cancelPlan && root.__cancelPlan()">×</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label>风格</label>
            <div class="lt-presets plan-templates">
              <button type="button" v-for="t in PLAN_TEMPLATES" :key="t.key" class="lt-preset plan-tpl" :class="{ active: planForm.template === t.key }" @click="pickPlanTemplate(t)">
                <span class="plan-tpl-head"><b>{{ t.label }}</b></span>
                <span class="plan-tpl-colors" aria-label="代表配色"><i v-for="c in t.swatch" :key="c" :style="{ background: c }"></i></span>
                <span class="plan-tpl-traits"><span v-for="tr in t.traits" :key="tr">{{ tr }}</span></span>
              </button>
            </div>
          </div>
          <!-- 自动生成只提供固定配色方案；手动细调时，染色光可以在编辑器里改 RGB。 -->
          <div class="plan-opts">
            <div class="plan-opt"><span class="plan-opt-label">配套配色</span>
              <button type="button" class="plan-pal-cur" @click="showPalettes = !showPalettes"><i v-for="c in selectedPlanPalette.colors" :key="c" class="plan-dot" :style="{ background: c }"></i>{{ selectedPlanPalette.label }} {{ showPalettes ? '▴' : '▾' }}</button>
            </div>
          </div>
          <div class="seg-chips plan-pals" v-if="showPalettes"><button type="button" v-for="pl in planPalettes" :key="pl.key" :class="{ active: planForm.palette === pl.key }" @click="planForm.palette = pl.key" :title="pl.desc"><i v-for="c in pl.colors" :key="c" class="plan-dot" :style="{ background: c }"></i>{{ pl.label }}</button></div>
          <div class="field">
            <label>生成预览<span class="plan-basis" v-if="planPreview.noMusic">未放音乐 · 按舞蹈段落</span><span class="field-hint">{{ planPreview.source }}</span><button type="button" class="plan-reset" @click="root.__resetPlanPreview && root.__resetPlanPreview()">重置</button><button type="button" class="plan-why-toggle" @click="showPlanWhy = !showPlanWhy">{{ showPlanWhy ? '收起依据 ▴' : '看依据 ▾' }}</button></label>
            <div class="plan-preview">
              <div class="plan-item" v-for="r in planPreview.rows" :key="r.key">
                <div class="plan-row"><span class="plan-time">{{ r.from }}–{{ r.to }}</span><span class="plan-parts plan-parts-4">
                  <div class="plan-part-select"><i>效果 · 颜色</i><div class="plan-card" :class="{ open: planPick === r.key || planColor === r.key }"><button type="button" class="plan-card-strip" :style="{ background: r.strip }" :title="r.scene.colorFx === 'fixed' ? '换颜色' : '选这几种颜色'" @click="planColor = planColor === r.key ? null : r.key; planPick = null"></button><button type="button" class="plan-card-name" @click="planPick = planPick === r.key ? null : r.key; planColor = null"><b>{{ r.card }}</b><em v-if="r.tuned">已调整</em><span class="plan-card-caret">▾</span></button></div></div>
                  <label class="plan-part-select"><i>运动节奏</i><select v-if="r.scene.move !== 'none'" :value="planPartValue(r, 'move')" @change="root.__setPlanPart && root.__setPlanPart(r, 'move', $event.target.value)"><option v-for="o in planRhythmOptions(r)" :key="o.value" :value="o.value">{{ o.label }}</option></select><span class="plan-part-none" v-else>— 灯头不动</span></label>
                  <label class="plan-part-select"><i>换色节奏<span class="plan-wash-dots" v-if="washState(r.scene).ok"><b v-for="c in washState(r.scene).colors.slice(0, 6)" :key="c" :style="{ background: c }"></b></span></i><select v-if="washState(r.scene).ok" :value="planPartValue(r, 'soundWash')" @change="root.__setPlanPart && root.__setPlanPart(r, 'soundWash', $event.target.value)"><option v-for="o in SOUND_WASH" :key="o.key" :value="o.key">{{ washLabel(r.scene, o.key) }}</option></select><span class="plan-part-none" v-else>— {{ washState(r.scene).why }}</span></label>
                  <label class="plan-part-select"><i>声控（仅亮度）<b class="plan-part-warn" v-if="planPartValue(r, 'sound') !== 'off' && ownDim(r.preset)">替代「{{ ownDim(r.preset) }}」</b></i><select :value="planPartValue(r, 'sound')" @change="root.__setPlanPart && root.__setPlanPart(r, 'sound', $event.target.value)"><option v-for="o in PLAN_SOUND_OPTIONS" :key="o.key" :value="o.key">{{ o.label }}</option></select></label>
                </span></div>
                <div class="plan-pick plan-colors" v-if="planColor === r.key">
                  <template v-if="r.scene.colorFx !== 'fixed'">
                    <span class="plan-colors-tip">这个效果在几种颜色之间换，勾选要用的（至少 2 种）</span>
                    <button type="button" v-for="c in planColorChoices(r)" :key="c" class="plan-color" :class="{ on: (r.scene.colors || []).includes(c) }" :style="{ '--c': c }" @click="togglePlanColor(r, c)"><i></i>{{ chipName(c) }}</button>
                  </template>
                  <template v-else>
                    <span class="plan-colors-tip">这一段的颜色</span>
                    <button type="button" v-for="c in planColorChoices(r)" :key="c" class="plan-color" :class="{ on: r.scene.color === c }" :style="{ '--c': c }" @click="root.__setPlanPart && root.__setPlanPart(r, 'color', c)"><i></i>{{ chipName(c) }}</button>
                  </template>
                  <label class="plan-color plan-color-add" title="自定义颜色">＋ 自定义<input type="color" :value="r.scene.color || '#ffffff'" @change="addPlanColor(r, $event.target.value)"></label>
                </div>
                <div class="plan-pick" v-if="planPick === r.key"><EffectPicker compact :current="cardKey(r.scene)" :base="r.scene" :fixture="capsForLane(lightLanesView[0] || 'all')" @pick="k => { root.__pickPlanCard && root.__pickPlanCard(r, k); planPick = null }" /></div>
                <div class="plan-why" v-if="showPlanWhy && r.why?.reason"><i>依据</i>{{ [r.why.span, r.why.reason].filter(Boolean).join(' · ') }}</div>
              </div>
              <p class="panel-note" v-if="!planPreview.rows.length" style="margin:0;">节目还没有时长（音乐 / 舞蹈块都是空的），先排一点内容再生成。</p>
            </div>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="root.__cancelPlan && root.__cancelPlan()">取消</button>
          <button class="btn primary" :disabled="!planPreview.rows.length" @click="root.__confirmPlan && root.__confirmPlan()">生成灯光</button>
        </div>
      </div>
    </div>
    <!-- 编辑灯光段：左边按「效果 → 外观 → 照哪里 → 时间」四步往下选，右边是钉住的实时预览卡（名称、效果曲线、汇总）。
         熄灯时外观整块收起；不动的效果不显示幅度；不常用的分层参数收在「高级细调」里。 -->

    <div class="modal-mask" style="z-index:110;" v-if="showLightModal" @click.self="root.__cancelLightCueModal && root.__cancelLightCueModal()">
      <div class="modal-panel slot-modal light-modal lm">
        <div class="modal-head lm-head">
          <div>
            <div class="modal-title">编辑灯光段</div>
            <p class="lm-sub">按顺序往下选就行，右边随时看到效果</p>
            <p class="seg-basis" v-if="lightBasis">{{ lightBasis }}</p>
          </div>
          <button class="modal-close" @click="root.__cancelLightCueModal && root.__cancelLightCueModal()">×</button>
        </div>
        <div class="modal-body lm-body">
          <div class="lm-main">
            <!-- ① 效果 -->
            <section class="lm-sec">
              <header class="lm-sec-head"><span class="lm-step">1</span><b>选效果</b><em>点一张卡片；节奏和声控在下面调</em></header>
              <EffectPicker :current="cardKey(lightForm.scene)" :base="lightForm.scene" :fixture="capsForLane(lightForm.lane || 'all')" @pick="pickPreset" />
              <p class="lm-hint warn" v-if="laneCapHint(lightForm.lane || 'all', lightForm.scene)">{{ laneCapHint(lightForm.lane || 'all', lightForm.scene) }}。{{ capsForLane(lightForm.lane || 'all').types.length > 1 ? '右边按能力最少的灯预览。' : '右边预览就是实际效果。' }}</p>
              <!-- 运动节奏：灯头在动时才有。有音乐按拍子说（几拍走完一圈 / 一个来回，或每几拍跳一下）；没音乐按慢 / 中 / 快 -->
              <div class="lm-row lm-rhythm" v-if="!formIsDark && formChanging">
                <label class="lm-label">{{ rhythmTitle(lightForm.scene) }}</label>
                <div class="lm-seg wrap">
                  <button type="button" v-for="o in rhythmOptions" :key="o.key" :class="{ active: rhythmValue === o.key }" @click="setRhythm(o.key)">{{ o.label }}</button>
                </div>
              </div>
              <div class="lm-row lm-rhythm" v-if="!formIsDark && formMoving">
                <div>
                  <label class="lm-label">摆动幅度</label>
                  <div class="lm-seg">
                    <button type="button" v-for="a in LIGHT_AMPS" :key="a.key" :class="{ active: lightForm.scene.amp === a.key }" @click="lightForm.scene.amp = a.key">{{ a.label }}</button>
                  </div>
                </div>
              </div>
              <!-- 声控：叠加在上面选的效果上，亮度跟着音乐的拍子走。灯自带的声控经 DMX 开不了，由 Pad 听音乐识别节拍 -->
              <!-- 频闪快慢：效果里有频闪就给，跟着音乐拍子闪（每拍几下，或一句里越闪越快） -->
              <div class="lm-row lm-rhythm" v-if="!formIsDark && lightForm.scene.dim === 'strobe'">
                <label class="lm-label">频闪快慢</label>
                <div class="lm-seg wrap">
                  <button type="button" v-for="o in STROBE_BEATS" :key="o.key" :class="{ active: (lightForm.scene.strobeBeat || 2) === o.key }" @click="lightForm.scene.strobeBeat = o.key">{{ o.label }}</button>
                </div>
              </div>
              <!-- 越来越快也有周期：几拍从每拍 1 下加速到 8 下，再从头来 -->
              <div class="lm-row lm-rhythm" v-if="!formIsDark && lightForm.scene.dim === 'strobe' && lightForm.scene.strobeBeat === 'rush'">
                <label class="lm-label">加速一轮</label>
                <div class="lm-seg wrap">
                  <button type="button" v-for="n in [16, 8, 4]" :key="n" :class="{ active: (lightForm.scene.rushBeats || 16) === n }" @click="lightForm.scene.rushBeats = n">{{ n }} 拍</button>
                </div>
              </div>
              <!-- 灯头在动、又有多种颜色时才有：颜色跟着运动换，还是踩着拍子换（不动的卡片在上面「换色快慢」里选） -->
              <div class="lm-row lm-sound-pick" v-if="!formIsDark && formMoving && formWash.ok">
                <label class="lm-label" :title="(lightForm.scene.colorFx === 'rainbow' ? '渐变' : '跳色') + '由效果卡片决定，这里只选什么时候换'">换色节奏</label>
                <div class="lm-seg wrap">
                  <span class="plan-wash-dots" style="align-self:center;margin:0 6px;"><b v-for="c in formWash.colors.slice(0, 6)" :key="c" :style="{ background: c }"></b></span>
                  <button type="button" v-for="o in SOUND_WASH" :key="o.key" :class="{ active: soundWash(lightForm.scene) === o.key }" @click="setSound(o.key, 'wash')">{{ washLabel(lightForm.scene, o.key) }}</button>
                </div>
              </div>
              <div class="lm-row lm-sound-pick" v-if="!formIsDark && lightForm.scene.dim !== 'strobe'">
                <label class="lm-label" title="亮度跟着音乐拍子走，不管运动和颜色">声控（仅亮度）</label>
                <div class="lm-seg wrap">
                  <button type="button" v-for="o in SOUND_PICK" :key="o.key" :class="{ active: soundValue === o.key }" @click="setSound(o.key)">{{ o.label }}</button>
                </div>
                <p class="lm-subnote" v-if="soundValue !== 'off' && ownDim(lightForm.scene.preset)">会替代「{{ ownDim(lightForm.scene.preset) }}」自己的明暗变化</p>
              </div>
              <div class="lm-row lm-team" v-if="!formIsDark">
                <label class="lm-label">多灯配合</label>
                <div class="lm-team-grid">
                  <div class="lm-team-line"><span>亮灭</span><div class="lm-seg wrap"><button type="button" v-for="o in LIGHT_TEAMS" :key="o.key" :title="o.desc" :class="{ active: teamValue === o.key }" @click="setTeam(o.key)">{{ o.label }}</button></div></div>
                  <div class="lm-team-line" v-if="formMoving"><span>运动</span><div class="lm-seg"><button type="button" v-for="o in LIGHT_MOVE_TEAMS" :key="o.key" :title="o.desc" :class="{ active: moveTeamValue === o.key }" @click="setPhaseTeam('move', o.key)">{{ o.label }}</button></div></div>
                  <div class="lm-team-line" v-if="formWash.ok"><span>换色</span><div class="lm-seg"><button type="button" v-for="o in LIGHT_PHASE_TEAMS" :key="o.key" :title="o.desc" :class="{ active: colorTeamValue === o.key }" @click="setPhaseTeam('color', o.key)">{{ o.label }}</button></div></div>
                </div>
              </div>
              <!-- 听什么声音（节目音乐 / 现场麦克风）、灵敏度是现场的事，在 App 的「灯光设置」里调，这里不设 -->
            </section>

            <!-- ② 外观（熄灯时收起） -->
            <section class="lm-sec" v-if="!formIsDark">
              <header class="lm-sec-head"><span class="lm-step">2</span><b>调外观</b><em>光的种类、颜色和亮度</em></header>
              <!-- 这盏灯有两路独立的光：染色光（RGBW 混色，一片彩色光）和图案光（带图案的聚光，颜色只有色轮上的几种），分开设置 -->
              <div class="lm-row">
                <label class="lm-label" :title="layerDesc">光的种类 <i class="lm-info">ⓘ</i></label>
                <div class="lm-seg">
                  <button type="button" v-for="L in LAYERS" :key="L.key" :class="{ active: lightForm.scene.layer === L.key }" :disabled="!layerAvailable(L.key)" :title="layerAvailable(L.key) ? '' : '这组灯没有这路光'" @click="lightForm.scene.layer = L.key">{{ L.label }}</button>
                </div>
                <p class="lm-hint warn" v-if="lightForm.scene.layer === 'wash' && formMoving">染色光是散开的一片光，灯头摆动、画圈都看不出「扫射」。想看到扫射，用「图案光」或「染色 + 图案」。<button type="button" class="lm-link" @click="lightForm.scene.layer = 'both'">改成染色 + 图案</button></p>
              </div>
              <div class="lm-row">
                <label class="lm-label">亮度</label>
                <div class="lm-slider">
                  <input type="range" min="5" max="100" step="5" v-model.number="lightForm.scene.bright" :style="{ '--pct': lightForm.scene.bright + '%' }">
                  <output>{{ lightForm.scene.bright }}<small>%</small></output>
                </div>
              </div>
              <div class="lm-row" v-if="lightForm.scene.layer !== 'pattern'">
                <label class="lm-label">{{ lightForm.scene.layer === 'both' ? '染色光颜色' : '颜色' }}</label>
                <div class="lm-rgb" v-if="lightForm.scene.colorFx === 'fixed'">
                  <div class="lm-rgb-head">
                    <label class="lm-color-picker-btn" title="打开调色盘"><input type="color" :value="lightForm.scene.color" @input="setWashColor($event.target.value)"><span class="lm-rgb-swatch" :style="{ background: lightForm.scene.color }"></span></label>
                    <input class="lm-hex-input" v-model="washHexText" maxlength="7" spellcheck="false" aria-label="颜色码" @change="commitWashHex" @keyup.enter="commitWashHex" @blur="commitWashHex">
                    <button type="button" class="lm-eyedropper" @click="pickWashFromScreen" title="从屏幕任意位置吸取颜色"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 2.6a2.1 2.1 0 0 1 3 3l-3.2 3.2 1.3 1.3-2.2 2.2-1.3-1.3-8.5 8.5-4 .9.9-4 8.5-8.5-1.3-1.3 2.2-2.2 1.3 1.3 3.2-3.2Z"/><path d="m7 15 2 2"/></svg>屏幕取色</button>
                    <small>RGB 任意混色</small>
                  </div>
                  <label v-for="ch in [{ key: 'r', label: 'R', color: '#e65050' }, { key: 'g', label: 'G', color: '#37b968' }, { key: 'b', label: 'B', color: '#3d75e8' }]" :key="ch.key" class="lm-rgb-line">
                    <b :style="{ color: ch.color }">{{ ch.label }}</b><input type="range" min="0" max="255" step="1" :value="washRgb[ch.key]" @input="setWashRgb(ch.key, $event.target.value)"><output>{{ washRgb[ch.key] }}</output>
                  </label>
                </div>
                <!-- 多色效果：在勾选的几种颜色之间换（至少 2 种），可以加自定义颜色 -->
                <div class="lm-multicolor" v-else>
                  <div class="seg-chips seg-colors">
                    <button type="button" v-for="c in formColorChoices" :key="c" :class="{ active: (lightForm.scene.colors || []).map(x => x.toLowerCase()).includes(c) }" :style="{ '--c': c }" :title="c.toUpperCase()" @click="toggleFormColor(c)"><i></i>{{ chipName(c) }}</button>
                    <label class="seg-color-add">＋ 自定义<input type="color" value="#ffffff" @change="toggleFormColor($event.target.value.toLowerCase(), true)"></label>
                  </div>
                  <p class="lm-subnote">{{ lightForm.scene.colorFx === 'rainbow' ? '在勾选的颜色之间平滑渐变' : '在勾选的颜色之间跳着换' }}，至少 2 种 · <button type="button" class="lm-link" @click="tweak('colorFx', 'fixed')">改成固定颜色</button></p>
                </div>
              </div>
              <div class="lm-pattern" v-if="lightForm.scene.layer !== 'wash'">
                <div class="lm-row">
                  <label class="lm-label" title="灯上有 8 个图案，这里用 8 个示意图形代表，编号对应；具体样子以灯为准">图案 <i class="lm-info">ⓘ</i></label>
                  <div class="lm-patterns" :class="{ off: lightForm.scene.patMotion === 'auto' }">
                    <button type="button" v-for="pt in PATTERNS" :key="pt.key" class="lm-pat" :class="{ active: lightForm.scene.pattern === pt.key }" :title="pt.label + (lightForm.scene.patMotion === 'auto' ? '（自动切换时灯会自己换，不用选）' : '')" @click="lightForm.scene.pattern = pt.key; if (lightForm.scene.patMotion === 'auto') lightForm.scene.patMotion = 'still'">
                      <svg viewBox="0 0 16 16" aria-hidden="true"><path :d="pt.glyph" /></svg><small>{{ pt.key }}</small>
                    </button>
                  </div>
                </div>
                <div class="lm-row">
                  <label class="lm-label" title="图案光只能用灯具色轮的 6 个单色和 6 个半色；要任意颜色请调染色光 RGB">图案颜色 <i class="lm-info">ⓘ</i></label>
                  <div class="lm-colors">
                    <button type="button" v-for="c in PATTERN_COLOR_OPTIONS" :key="c.key" class="lm-color" :class="{ active: patColorOn(c.key) }" :title="c.label + (c.value != null ? ' · CH8 ' + c.value : '')" @click="lightForm.scene.patColor = c.key; if (lightForm.scene.layer === 'pattern' && lightForm.scene.colorFx !== 'fixed') lightForm.scene.colorFx = 'fixed'">
                      <span :style="{ background: c.css || c.hex }"></span><small>{{ c.label }}</small>
                    </button>
                    <button type="button" class="lm-color lm-auto-color" :class="{ active: patColorOn('auto') }" title="灯具自动跳色" @click="lightForm.scene.patColor = 'auto'"><span></span><small>自动跳色</small></button>
                  </div>
                </div>
                <div class="lm-pat-pair">
                <div class="lm-row">
                  <label class="lm-label">图案动作</label>
                  <div class="lm-seg">
                    <button type="button" v-for="m in PATTERN_MOTION" :key="m.key" :class="{ active: lightForm.scene.patMotion === m.key }" @click="lightForm.scene.patMotion = m.key">{{ m.label }}</button>
                  </div>
                </div>
                <div class="lm-row" v-if="lightForm.scene.layer === 'both'">
                  <label class="lm-label">图案亮度</label>
                  <div class="lm-slider">
                    <input type="range" min="10" max="100" step="5" v-model.number="lightForm.scene.patBright" :style="{ '--pct': lightForm.scene.patBright + '%' }">
                    <output>{{ lightForm.scene.patBright }}<small>%</small></output>
                  </div>
                </div>
                </div>
              </div>
            </section>
            <div class="lm-dark-note" v-else>⏻ 这段时间「{{ LIGHT_GROUPS.find(g => g.key === (lightForm.lane || 'all')).label }}」灯组明确熄灭，不需要设置颜色和亮度。</div>

            <!-- 每个灯光段都有明确照向；旧数据和新段默认表演区中心，用户需要时再改。 -->
            <section class="lm-sec" v-if="!formIsDark">
              <header class="lm-sec-head"><span class="lm-step">3</span><b>照向</b><em>灯不动时默认表演区后部；运动效果沿用原照向</em></header>
              <div class="lm-row">
                <label class="lm-label">灯光朝向</label>
                <div class="lm-seg wrap">
                  <button type="button" v-for="o in LIGHT_TARGETS" :key="o.key" :class="{ active: lightForm.scene.target === o.key }" @click="lightForm.scene.target = o.key; lightForm.scene.targetManual = true">{{ o.label }}</button>
                </div>
              </div>
            </section>

            <!-- 时长、过渡都在轨道上直接拖：拖右边缘改时长，拖左上角的小把手改过渡 -->

            <!-- 运动、颜色和亮度由效果卡片给出；节奏、声控与多灯配合在上方直接调整。 -->
          </div>

          <!-- 右侧：钉住的预览卡 -->
          <aside class="lm-side">
            <div class="lm-card">
              <div class="lm-name-row">
                <input class="lm-name" type="text" v-model="lightForm.name" @input="lightForm.nameTouched = true" placeholder="给这段起个名字" aria-label="灯光段名称" @keyup.enter="root.__confirmLightCueModal && root.__confirmLightCueModal()">
              </div>
              <!-- 实物模拟：用四盏摇头灯区分左右交替、单双交替和依次追逐 -->
              <LightRigPreview :scene="lightForm.scene" :lane="lightForm.lane || 'all'" :caps="capsForLane(lightForm.lane || 'all')?.every" />
              <dl class="lm-summary">
                <template v-for="[k, v] in formSummary" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template>
              </dl>
              <textarea class="lm-note" rows="2" v-model="lightForm.note" placeholder="备注（可选）"></textarea>
              <p class="lm-foot-hint">灯不动时默认照向表演区后部，不垂直向下；有运动时按原来的运动基准。</p>
            </div>
          </aside>
        </div>
        <div class="modal-actions lm-actions">
          <button type="button" class="lm-delete" @click.stop="root.__deleteLightCueFromModal && root.__deleteLightCueFromModal()">删除这一段</button>
          <button type="button" class="btn lm-dice" title="随机换一个效果：卡片、颜色、节奏、声控都随机挑；不满意再点" @click="randomizeForm"><span class="dice">🎲</span>随机生成</button>
          <button type="button" class="btn" @click.stop="root.__cancelLightCueModal && root.__cancelLightCueModal()">取消</button>
          <button type="button" class="btn primary lm-save" @click.stop="root.__confirmLightCueModal && root.__confirmLightCueModal()">保存</button>
        </div>
      </div>
    </div>

    <!-- 队形编排弹窗：指令轨道页"队形变换"标记条上的"＋"/点已有图钉（有地图，编辑队形节点），或无地图
         模式下点唯一的"开场队形"图钉（编辑静态队形，带队形模板工具栏）弹出。没有独立的队形编排页了，
         地图上点灰点标记需要移动、拖拽改站位、右键撤销标记、自定义路径全部在这个弹窗里完成。 -->
    <!-- 只有按下和松开都在遮罩上才算"点外面关闭"：在地图上点机器人时弹窗内容变高、整体上移，松手那一刻
         可能落在遮罩上，不能因此把弹窗关掉 -->
    <div class="modal-mask" v-if="showAddCueModal"
      @mousedown="onCueMaskDown" @click.self="onCueMaskClick">
      <div class="modal-panel cue-modal" :class="{ 'cue-static': modalStatic }">
        <div class="modal-head">
          <div class="modal-title cue-modal-title">
            <span v-if="modalStatic">开场队形</span>
            <div v-else class="cue-flow" id="modalCueFlow" aria-label="切换队形节点"></div>
            <span class="cue-modal-map" id="venueBadge" title="当前节目绑定的地图"></span>
          </div>
          <div class="cue-history-tools" role="group" aria-label="队形撤销重做">
            <button type="button" class="btn small" :disabled="!cueCanUndo" title="撤销（Ctrl+Z / ⌘Z）" @click="root.__undoCue && root.__undoCue()"><EditorToolIcon name="undo" />撤销</button>
            <button type="button" class="btn small" :disabled="!cueCanRedo" title="重做（Ctrl+Shift+Z / Ctrl+Y / ⌘⇧Z）" @click="root.__redoCue && root.__redoCue()"><EditorToolIcon name="redo" />重做</button>
          </div>
          <button class="modal-close" @click="root.__cancelAddCueModal && root.__cancelAddCueModal()">×</button>
        </div>
        <div class="modal-body cue-body">
          <div class="stagetool" v-if="modalStatic">
            <!-- 队形模板/保存队形/存模板是"无地图单一静态队形"这套工作流的功能——绑了地图之后走队形节点+
                 手动拖拽这套编辑逻辑，模板选择/应用/另存模板在这个模式下没有对应的心智模型（哪个节点？
                 存哪一站？），所以只在无地图模式的弹窗里出现。 -->
            <template v-if="modalStatic">
              <button class="btn small ghost" @click="root.__saveCurrentFormation && root.__saveCurrentFormation()">保存当前队形</button>
              <button class="btn small ghost" @click="root.__openSaveTemplateModal && root.__openSaveTemplateModal()">保存队形为模板</button>
            </template>
          </div>
          <p class="panel-note" style="margin-top:0;" v-if="modalStatic">拖拽舞台上的机器人圆点调整站位，拖动圆点上的小三角改面向；也可以先套用上面的队形模板再微调。</p>
          <div class="cue-workspace" :class="{ 'cue-map-only': cueTemplateAtMap }">
            <section class="cue-map-column" :class="{ 'cue-map-expanded': cueMapExpanded }" aria-label="队形地图">
              <div class="stagewrap">
            <div class="cue-map-tools">
              <div class="cue-map-main-tools">
              <div class="cue-map-template" :id="'cue-template-map-' + (program?.id || 'new')"></div>

            <div class="map-zoom-controls">
              <button type="button" class="map-zoom-btn" id="modalZoomInBtn" title="放大">＋</button>
              <button type="button" class="map-zoom-btn" id="modalZoomOutBtn" title="缩小">－</button>
              <button type="button" class="map-zoom-btn wide" :class="{ primary: showGrid1 }" @click="showGrid1 = !showGrid1" title="显示 1 米网格线">1 米网格</button>
              <button type="button" class="map-zoom-btn wide" :class="{ primary: showGrid05 }" @click="showGrid05 = !showGrid05" title="显示 0.5 米网格线">0.5 米网格</button>
              <button type="button" class="map-zoom-btn cue-map-expand-btn" :aria-pressed="cueMapExpanded" :title="cueMapExpanded ? '还原地图（Esc）' : '展开地图'" :aria-label="cueMapExpanded ? '还原地图' : '展开地图'" @click="cueMapExpanded = !cueMapExpanded"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7"><path v-if="!cueMapExpanded" d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><path v-else d="M3 8h5V3m8 0v5h5M8 21v-5H3m18 0h-5v5"/></svg></button>
            </div>
              </div>
              <div class="cue-map-safety-tools">
                <label class="cue-safety-radius">安全半径 <span><input type="number" min="0.1" max="5" step="0.05" :value="cueSafetyRadius.toFixed(2)" aria-label="机器人安全半径（米）" @change="root.__setCueSafety && root.__setCueSafety({radiusM:$event.target.value})"><em>m</em></span></label>
                <label class="cue-safety-option"><input type="checkbox" :checked="cueLimitToPerformance" @change="root.__setCueSafety && root.__setCueSafety({limitToPerformance:$event.target.checked})">仅在表演区移动</label>
                <button type="button" class="map-zoom-btn cue-space-check" @click="root.__reviewCueSpace && root.__reviewCueSpace()">空间复核</button>
                <div class="cue-map-legend" aria-label="地图区域图例"><span v-for="zone in cueZoneLegend" :key="zone.key"><i :style="{background:zone.fill,borderColor:zone.stroke}"></i>{{ zone.label }}</span></div>
              </div>
            </div>
            <div class="venue-map-viewport" id="modalStageViewport" @pointermove="root.__resumeCueMapEdit && root.__resumeCueMapEdit()">
              <div class="venue-map-world" id="modalStageWorld">
                <template v-if="!boundMap">
                  <div class="grid-lines world-grid" v-if="false"></div>
                  <div class="zone zone-stand"></div>
                  <div class="zone zone-ticket"></div>
                  <span class="zone-label stand-label">看台</span>
                  <span class="zone-label ticket-label">检票区</span>
                </template>
                <div class="stage-top" id="modalStage">
                  <div class="stage-rotate" id="modalStageRotate" :style="{ transform: boundMap ? `rotate(${boundMap.rotation || 0}deg)` : 'none' }">
                    <div class="zone-zoom" id="modalStageZoneZoom">
                      <MapZonesOverlay v-if="boundMap" :map="boundMap" :rotate="false" fit="contain" />
                      <div class="zone-grid" id="modalZoneGrid" v-if="boundMap" :data-g1="showGrid1 ? 1 : 0" :data-g05="showGrid05 ? 1 : 0"></div>
                      <div class="venue-shape-outline" id="modalVenueShapeStage" :data-g1="showGrid1 ? 1 : 0" :data-g05="showGrid05 ? 1 : 0"></div>
                      <template v-if="!boundMap && activeSizeVenue && simZone">
                        <span class="dim-mark dim-len" :style="{ left: simZone.x0 + '%', width: (simZone.x1 - simZone.x0) + '%', top: simZone.y1 + '%' }"><i></i><b>{{ activeSizeVenue.length }} m</b><i></i></span>
                        <span class="dim-mark dim-wid" :style="{ left: simZone.x0 + '%', top: simZone.y0 + '%', height: (simZone.y1 - simZone.y0) + '%' }"><i></i><b>{{ activeSizeVenue.width }} m</b><i></i></span>
                      </template>
                    </div>
                  </div>
                  <div class="grid-lines" v-if="false"></div>
                  <span class="zone-label stage-label" v-if="!boundMap">{{ stageLabelText }}</span>
                </div>
              </div>
            </div>

              <section class="cue-space-review" v-if="cueSpaceReview" aria-label="空间复核结果">
                <header><b>空间复核</b><span :class="{passed:!cueSpaceReview.issues.length}">{{ cueSpaceReview.issues.length ? cueSpaceReview.issues.length + ' 项待处理' : '复核通过' }}</span><button type="button" aria-label="关闭空间复核" @click="cueSpaceReview=null">×</button></header>
                <div class="cue-space-review-list" v-if="cueSpaceReview.issues.length"><button type="button" v-for="(issue,i) in cueSpaceReview.issues" :key="i" @click="root.__locateCueSpaceIssue && root.__locateCueSpaceIssue(issue.robots)">{{ issue.message }}</button></div>
                <p v-else class="cue-review-pass">当前队形未发现路线碰撞或越界问题。</p>
                <p class="cue-review-note">{{ cueSpaceReview.label }} · 安全半径 {{ cueSpaceReview.radius.toFixed(2) }} m</p>
              </section>
              <section class="cue-point-editor" v-if="cuePoseEditor" aria-label="精确设置机器人站位与朝向">
                <header><b>{{ cuePoseEditor.name }} · 站位与朝向</b><button type="button" aria-label="关闭站位设置" @click="cuePoseEditor=null">×</button></header>
                <div class="cue-pose-fields"><label>位置 X <em>m</em><input type="number" step="0.01" :value="cuePoseEditor.x" aria-label="开场位置 X" @change="root.__setCueRobotPose && root.__setCueRobotPose(cuePoseEditor.index,'x',$event.target.value)"></label><label>位置 Y <em>m</em><input type="number" step="0.01" :value="cuePoseEditor.y" aria-label="开场位置 Y" @change="root.__setCueRobotPose && root.__setCueRobotPose(cuePoseEditor.index,'y',$event.target.value)"></label><label>朝向 <em>°</em><input type="number" step="1" :value="cuePoseEditor.facing" aria-label="开场朝向" @change="root.__setCueRobotPose && root.__setCueRobotPose(cuePoseEditor.index,'facing',$event.target.value)"></label></div>
              </section>

              </div>
            </section>
            <aside class="cue-operations" v-show="!cueTemplateAtMap" aria-label="预览与机器人走位设置">
              <FormationCueTimeline v-if="!modalStatic && modalCueIdx > 0" :state="cueTimelineState" @action="root.__cueTimelineAction && root.__cueTimelineAction($event)" />
              <div class="cue-operation-alerts" v-if="cueTrajWarns.length || cueRouteConflicts.length">
                <div class="cue-route-warn" v-if="cueRouteConflicts.length"><span v-for="warning in cueRouteConflicts" :key="warning">{{ warning }}</span></div>
          <div class="cue-traj-warn" v-if="!modalStatic && cueAnchorShown && cueTrajWarns.length">
            <span v-for="w in cueTrajWarns" :key="w">⚠ {{ w }}</span>
            <button type="button" class="btn small" @click="root.__autoFitCueTraj && root.__autoFitCueTraj()">自动摆正</button>
          </div>
              </div>
              <div class="transit-list" id="modalTransitList"></div>
              <div class="path-panel" id="modalPathPanel"></div>
              <details class="cue-start-info" v-if="!modalStatic && cueAnchorShown && cueStartInfo">
                <summary>说明</summary>
                <div class="cue-hint">安全范围按半径 {{ cueSafetyRadius.toFixed(2) }} m 显示。</div>
                <div class="cue-hint">位置坐标以表演区外接矩形的左上角为原点。</div>
                <div class="cue-hint">{{ cueStartInfo }}</div>
                <div class="cue-hint" v-for="h in cueHints" :key="h">· {{ h }}</div>
              </details>
            </aside>
          </div>
          <Teleport defer :to="'#cue-template-map-' + (program?.id || 'new')">
<div class="map-tpl-controls">
              <select id="templateSel" title="队形模板" aria-label="队形模板">
                <option>三角形站位轮换</option>
                <option>一字横排</option>
                <option>圆形环绕</option>
                <option>自由站位（不绑定模板）</option>
              </select>
              <ElButton type="primary" size="small" class="apply-formation-btn" @click="root.__applyTemplate && root.__applyTemplate()" title="把选中的队形模板套到当前队形">应用队形</ElButton>
            </div>
          </Teleport>
        </div>
        <div class="modal-actions">
          <button class="btn danger ghost cue-delete-btn" v-if="!modalStatic" @click="root.__deleteActiveCue && root.__deleteActiveCue()">删除队形</button>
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
.layout3 > .program-main-panel { padding:0; border:0; border-radius:0; box-shadow:none; background:transparent; }
.layout3[data-workspace="access"] { height:calc(100dvh - 122px); min-height:480px; grid-template-rows:minmax(0,1fr); }
.layout3[data-workspace="access"] > :is(.program-main-panel,.rightstack) { height:100%; min-height:0; }
.layout3[data-workspace="access"] > .program-main-panel { overflow:hidden; }
.layout3[data-workspace="access"] > .program-main-panel > [data-tabpanel="access"].active { display:flex; flex-direction:column; height:100%; min-height:0; }
.layout3[data-workspace="access"] [data-tabpanel="access"] > .stagewrap { flex:none; }
.layout3[data-workspace="access"] #accessViewport { height:clamp(220px, 31dvh, 260px); max-height:calc(100dvh - 350px); }
.layout3[data-workspace="access"] #accessFlowTitle { flex:none; }
.layout3[data-workspace="access"] #accessInstrList { box-sizing:border-box; border:1px solid var(--border); border-radius:var(--ui-radius); background:var(--panel); padding:0 10px 4px; gap:0; flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; scrollbar-gutter:stable; padding-bottom:4px; }

.access-map-resize { flex:none; height:12px; display:flex; align-items:center; justify-content:center; cursor:row-resize; touch-action:none; }
.access-map-resize span { width:40px; height:3px; background:var(--border); border-radius:var(--ui-radius); }
.access-map-resize:is(:hover,:focus-visible) span { background:var(--accent); }
.access-flow-toolbar { display:flex; flex:none; align-items:center; justify-content:space-between; gap:12px; }
.access-flow-toolbar>div:last-child { display:flex; gap:8px; }
.access-flow-toolbar button { height:28px; padding:0 8px; border:1px solid var(--border); border-radius:var(--ui-radius); color:var(--text-dim); background:var(--panel); font-size:12px; cursor:pointer; }
.access-save-footer { flex-direction:column; align-items:stretch; gap:8px; }
.access-save-footer p { margin:0; }
.access-save-footer .btn { width:100%; height:36px; }
:deep(.access-summary-title) { margin:14px 0 8px; font-size:12px; font-weight:600; color:var(--text); }
:deep(.access-summary-metrics) { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; padding-bottom:10px; border-bottom:1px solid var(--border-soft); }
:deep(.access-summary-metrics span) { display:flex; flex-direction:column; gap:2px; color:var(--text-dim); font-size:11px; }
:deep(.access-summary-metrics b) { font-size:18px; font-weight:600; color:var(--text); }
:deep(.access-pending-list) { display:flex; flex-direction:column; gap:4px; max-height:140px; overflow:auto; margin-top:8px; }
:deep(.access-pending-list button) { display:flex; align-items:center; gap:8px; width:100%; padding:5px 0; border:0; border-radius:var(--ui-radius); background:transparent; cursor:pointer; text-align:left; }
:deep(.access-pending-list button:hover) { background:var(--panel-2); }
:deep(.access-pending-list strong) { flex:none; font-size:12px; color:var(--text); }
:deep(.access-pending-list span) { flex:1; color:var(--ui-hint-color); font-size:var(--ui-hint-size); line-height:1.6; }
:deep(.access-pending-list i) { font-style:normal; color:var(--text-dim); }
.layout3[data-workspace="access"] :deep(.chain-row) { background:transparent; padding:10px 0; flex:none; width:100%; min-width:0; max-width:100%; border:0; border-radius:0; border-bottom:1px solid var(--border-soft); }
.layout3[data-workspace="access"] :deep(.chain-row:last-child) { border-bottom:0; }
.layout3[data-workspace="access"] :deep(.chain-track) { width:auto; max-width:100%; margin-top:6px; padding-bottom:6px; }
.layout3[data-workspace="access"] :deep(.chain-row-head) { min-height:28px; gap:8px; flex-wrap:wrap; }
:deep(.chain-summary-flags) { display:flex; gap:4px; flex-wrap:wrap; }
:deep(.chain-summary-sync) { height:24px; padding:0 5px; background:var(--accent-soft); color:var(--accent); border:0; border-radius:var(--ui-radius); font-size:11px; cursor:pointer; }
:deep(.chain-config-state) { margin-left:auto; font-size:11px; color:var(--text-dim); }
:deep(.chain-config-state.saved) { color:var(--ok); }
:deep(.chain-config-state.pending) { color:var(--warn); }
.layout3[data-workspace="access"] :deep(.chain-toggle-btn) { height:28px; margin-left:0; font-size:12px; }
.layout3[data-workspace="access"] :deep(.chain-block) { width:176px; min-width:176px; max-width:176px; box-sizing:border-box; box-shadow:none; background:var(--panel); }
.layout3[data-workspace="access"] :deep(.chain-parallel) { width:max-content; min-width:0; max-width:none; box-sizing:border-box; padding:8px 10px; }
.layout3[data-workspace="access"] :deep(.chain-parallel-head) { gap:12px; flex-wrap:nowrap; }
.layout3[data-workspace="access"] :deep(.chain-parallel-title) { gap:4px; }
.layout3[data-workspace="access"] :deep(.chain-parallel-title>span) { font-size:var(--ui-hint-size); color:var(--ui-hint-color); }
.layout3[data-workspace="access"] :deep(.chain-parallel-body) { flex-direction:row; gap:8px; align-items:stretch; }
.layout3[data-workspace="access"] :deep(.chain-parallel-body .chain-block) { width:176px; min-width:176px; max-width:176px; border:1px solid var(--border-soft); border-radius:var(--ui-radius); background:var(--panel); }
.layout3[data-workspace="access"] :deep(.chain-parallel-note) { font-size:var(--ui-hint-size); line-height:1.5; margin-top:6px; }
.layout3[data-workspace="access"] :deep(.chain-parallel.flag-hl) { outline:2px solid var(--fc); outline-offset:1px; }
.layout3[data-workspace="access"] :deep(.chain-block-head) { padding:6px 8px; font-weight:600; font-size:12px; }
.layout3[data-workspace="access"] :deep(.chain-block-tools) { gap:5px; }
.layout3[data-workspace="access"] :deep(.chain-block-static),
.layout3[data-workspace="access"] :deep(.chain-block-input),
.layout3[data-workspace="access"] :deep(.chain-block-wait) { color:var(--text); }
.layout3[data-workspace="access"] :deep(.chain-parallel) { background:var(--panel-2); border-color:var(--border); }
.layout3[data-workspace="access"] :deep(.chain-parallel-title strong) { color:var(--text-dim); }
.layout3[data-workspace="access"] :deep(.chain-parallel-note),
.layout3[data-workspace="access"] :deep(.chain-empty) { color:var(--ui-hint-color); font-size:var(--ui-hint-size); }
.layout3[data-workspace="access"] :deep(.chain-flag.on) { height:24px; padding:0 2px 0 0; box-shadow:none; flex:none; }
:deep(.chain-flag-locate) { display:inline-flex; align-items:center; gap:2px; height:24px; padding:0 3px; border:0; background:transparent; color:inherit; font-size:10px; white-space:nowrap; cursor:pointer; }
.layout3[data-workspace="access"] :deep(.chain-flag.on .chain-flag-select) { left:auto; right:0; top:0; width:16px; height:24px; }
:deep(#accessSyncSummary .sync-bar) { border:0; border-top:1px solid var(--border-soft); margin-top:12px; padding:12px 0 0; background:transparent; gap:8px; }
:deep(#accessSyncSummary .sync-bar-title) { width:100%; }
:deep(#accessSyncSummary .sync-bar-title::before) { display:none; }
:deep(#accessSyncSummary .sync-chip) { height:28px; border:1px solid var(--fc); cursor:pointer; font-size:11px; }
:deep(#accessSyncSummary .sync-bar-empty) { color:var(--ui-hint-color); font-size:var(--ui-hint-size); line-height:1.6; }
:deep(#accessSyncSummary .sync-bar-cfg) { display:flex; flex-direction:column; align-items:stretch; gap:8px; width:100%; margin:6px 0 0; font-size:12px; }
:deep(.sync-config-field) { display:flex; align-items:center; justify-content:space-between; gap:12px; color:var(--text-dim); }
:deep(.sync-timeout-value) { display:flex; align-items:center; gap:6px; }
:deep(.sync-config-hint) { margin:0; }
:deep(#accessSyncSummary .sync-ontimeout) { flex:0 1 170px; min-width:100px; height:28px; }
:deep(#accessSyncSummary .sync-timeout) { height:28px; box-sizing:border-box; }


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
:deep(.track-block.frag-chip) { display:flex; align-items:center; gap:4px; padding:0 8px; border:1px solid; border-radius:var(--ui-radius, 4px); overflow:hidden; cursor:grab; touch-action:none; }
:deep(.track-block.frag-chip.dragging) { cursor:grabbing; z-index:5; box-shadow:0 4px 14px rgba(0,0,0,.22); opacity:.92; }
:deep(.track-block.frag-chip .blocklabel) { font-size:11.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
:deep(.track-block.frag-chip .blockdur) { font-size:10.5px; color:var(--text-faint); margin-left:auto; flex-shrink:0; }
:deep(.track-block.frag-chip .frag-del) { flex-shrink:0; cursor:pointer; color:var(--text-faint); font-weight:700; }
:deep(.track-block.frag-chip .frag-del:hover) { color:var(--danger, #e5484d); }
/* 衔接段——两个碎片交界处一条常驻竖条，标出"这两段是接在一起的"，跟舞蹈编排工作台"动作序列"
   轨道上 .gap-block 是同一个视觉语言（那边还带过渡生成的状态色，这里只做静态的"已衔接"标记）。 */
:deep(.frag-joint) {
  position:absolute; top:8px; height:32px; width:8px; z-index:1; pointer-events:none;
  background:var(--accent-soft); border:1px solid var(--accent); border-radius:var(--ui-radius, 4px);
}
/* 过渡段——两个碎片之间被拖出间隙时显示，标出这段间隙有多长（跟着拖拽实时变），是两个动作
   之间真实的停顿时间，不是纯装饰的空白；样式故意跟 .frag-joint（衔接、无间隙）区分开，一眼
   能看出这俩碎片是紧贴着还是留了停顿。 */
:deep(.frag-gap) {
  position:absolute; top:8px; height:32px; z-index:1; pointer-events:none;
  display:flex; align-items:center; justify-content:center;
  border:1px dashed var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2);
  color:var(--text-faint); font-size:10px; white-space:nowrap; overflow:hidden;
}
:deep(.track-block.frag-empty) {
  display:flex; align-items:center; justify-content:center; color:var(--text-faint); font-size:12px;
  border:1px dashed var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2);
}
/* 碎片外面那圈框——不带 .track-block 类，不吃它 top:8px/height:32px 那套（那是给单个块用的），
   自己单独定位、比碎片本身高出几 px，纯装饰，点不到也挡不住下面的碎片。 */
:deep(.frag-group-frame) {
  position:absolute; top:4px; height:40px; border:2px solid var(--accent); border-radius:var(--ui-radius, 4px);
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
.chip { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 9px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.chip-info { display:flex; align-items:center; gap:6px; min-width:0; flex:1; }
.chip-dot { width:8px; height:8px; border-radius:50%; flex-shrink:0; }
.chip-name { font-size:12.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.chip-cat { flex-shrink:0; font-size:10px; }
.chipbtns { display:flex; align-items:center; gap:6px; flex-shrink:0; }
.retarget-model-picker { display:flex; flex-direction:column; gap:6px; margin-top:10px; }
.retarget-model-opt {
  display:flex; flex-direction:column; gap:2px; padding:8px 10px; border:1px solid var(--border);
  border-radius:var(--ui-radius, 4px); cursor:pointer;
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
  background:var(--panel); border:1px solid var(--border); border-radius:var(--ui-radius, 4px);
  padding:10px; display:flex; flex-direction:column; gap:8px;
}
.inline-preview-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.inline-preview-name { font-size:11.5px; color:var(--text-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.inline-preview-side canvas { width:100%; flex:1; min-height:160px; background:#0b1220; border-radius:var(--ui-radius, 4px); display:block; }

/* 音乐轨道·全曲选择器：跟舞蹈编排工作台同款布局，标题条+内容共用一块卡片底色，不再各自独立分块。 */
#fullSongOverviewBlock { background:var(--panel-2); border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); padding:5px 12px; margin-bottom:12px; }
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
  content:''; position:absolute; left:0; right:0; bottom:-9px; height:2px; border-radius:var(--ui-radius, 4px); background:transparent;
}
.workspace-tabbar .tab:disabled, .side-tabbar .tab:disabled { color:var(--text-faint); opacity:.45; cursor:not-allowed; }
.workspace-tabbar .tab.active, .side-tabbar .tab.active { color:var(--accent); background:transparent; border-color:transparent; }
.workspace-tabbar .tab.active::after, .side-tabbar .tab.active::after { background:var(--accent); }
.workspace-tabbar { gap:24px; }
.workspace-tabbar .tab { display:inline-flex; align-items:center; gap:8px; font-weight:600; }
.access-status-tag { display:inline-flex; align-items:center; gap:4px; padding:3px 6px; border-radius:var(--ui-radius, 4px); font-size:10px; line-height:14px; font-weight:500; background:#edf7f1; color:#398365; white-space:nowrap; }
.access-status-tag.pending { background:#fff3e9; color:#b9682e; }
.access-status-tag.not-needed { background:#f1f4f8; color:#8792a2; }
.access-status-tag .access-pending-mark { width:12px; height:12px; margin:0; font-size:9px; }
.side-tabbar { gap:16px; }
.side-tabbar .tab { font-size:12.5px; }
.program-workflow-panel { display:flex; flex-direction:column; min-height:0; }
.program-workflow-panel > .program-workspace-tabs { flex-shrink:0; }
.program-workflow-scroll { flex:1; min-height:0; overflow-y:auto; }
.program-workflow-footer { flex-shrink:0; padding-top:12px; margin-top:12px; border-top:1px solid #e3e8ef; }
.program-workflow-footer > button { width:100%; height:36px; border-radius:var(--ui-radius, 4px); }
.program-workspace-tabs { position:sticky; top:0; z-index:3; background:var(--panel,#fff); gap:0; border-bottom:1px solid var(--border,#e1e5ed); padding:0 0 16px; }
.program-workspace-tabs .tab { display:flex; align-items:center; gap:5px; font-weight:400; flex:1; padding:0; min-width:0; font-size:12px; white-space:nowrap; }
.program-workspace-tabs .tab:last-child { flex:0 0 auto; }
.program-workspace-tabs .tab::after { display:none; }
.program-workspace-tabs .tab:not(:last-child)::after { display:block; position:static; flex:1; height:1px; margin:0 8px; background:#dce3ef; }
.program-workspace-tabs .workflow-number { display:inline-flex; align-items:center; justify-content:center; width:21px; height:21px; flex:none; border-radius:50%; background:#f0f2f6; color:#64748b; font-size:11px; }
.program-workspace-tabs .tab.active { font-weight:600; }
.program-workspace-tabs .tab.active .workflow-number { background:var(--accent); color:#fff; }
.program-library-section { margin-top:14px; }
.program-library-return { display:flex; align-items:center; gap:8px; width:100%; min-height:36px; padding:6px 10px; border:1px solid #e3e8ef; border-radius:var(--ui-radius, 4px); background:#f2f4f8; color:#263449; font:inherit; font-size:13px; font-weight:600; cursor:pointer; text-align:left; }
.program-library-return svg { flex:none; width:22px; height:22px; box-sizing:border-box; padding:4px; border-radius:var(--ui-radius, 4px); background:#58a360; color:#fff; }
.program-library-return .return-label { margin-left:auto; font-size:11px; font-weight:400; color:var(--accent,#4865ff); }
.program-library-return:hover { background:#edf1f6; border-color:#d4dce8; }
.program-library-return:focus-visible { outline:2px solid #91bd9e; outline-offset:3px; }
.program-info-content { display:contents; }
.program-info-fold { display:flex; align-items:center; gap:10px; width:100%; box-sizing:border-box; padding:10px 12px; margin:0 0 10px; border:1px solid #e1e5ed; border-radius:var(--ui-radius, 4px); background:#f8f9fb; color:#475569; cursor:pointer; text-align:left; }
.program-info-fold strong { flex:none; font-size:13px; font-weight:600; }
.program-info-fold-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; color:#8792a3; }
.program-info-fold-action { display:inline-flex; align-items:center; gap:4px; flex:none; font-size:12px; }
.program-info-fold-action svg { transition:transform .15s; }
.program-info-fold-action svg.expanded { transform:rotate(180deg); }
.program-info-fold:hover { background:#f0f3f8; border-color:#cad3e0; }
.program-info-fold:focus-visible { outline:2px solid #8caaf0; outline-offset:2px; }
.program-library-section .library-dock-slot:has(.material-library-panel) { height:460px; }
.program-access-settings .ic-head { display:flex; align-items:center; justify-content:flex-start; gap:8px; }
.program-access-settings .ic-head>.access-status-tag { margin-left:auto; }
.program-access-settings .access-mode-toggle { display:flex; margin:16px 0 12px; }
.access-settings-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:16px; }
.program-access-settings .access-map-summary { display:flex; align-items:center; gap:8px; padding:2px 0 12px; border-bottom:1px solid #edf0f4; }
.program-access-settings .access-map-summary #accessVenueBadge { flex:1; min-width:0; }
.access-map-change { display:inline-flex; align-items:center; gap:4px; flex:none; padding:4px 6px; border:1px solid #dfe5ee; border-radius:var(--ui-radius, 4px); background:#fff; color:#607597; font-size:11px; cursor:pointer; }
.access-map-change:hover { border-color:#afc3e5; color:#3865b2; background:#f5f8fd; }
.program-access-settings .access-map-label { display:block; margin-bottom:4px; font-size:11px; color:#8a94a3; }
.program-access-settings #accessVenueBadge { display:block; max-width:100%; box-sizing:border-box; padding:0; margin:0; border:0; border-radius:0; background:transparent; color:#475569; font-size:12px; font-weight:500; line-height:1.6; white-space:normal; overflow-wrap:anywhere; }
.program-access-settings .access-mode-toggle { margin:12px 0 10px; padding:3px; gap:4px; border:1px solid #e1e6ef; border-radius:var(--ui-radius, 4px); background:#f4f6fa; }
.program-access-settings .access-mode-toggle .tab-pill { flex:1; height:30px; padding:0 10px; border:0; border-radius:var(--ui-radius, 4px); color:#758195; background:transparent; font-size:12px; text-align:center; }
.program-access-settings .access-mode-toggle .tab-pill.active { background:#fff; color:#4168cc; box-shadow:0 1px 3px #263a5912; font-weight:600; }
.program-access-settings .access-settings-hint { margin:0; font-size:11px; line-height:1.8; color:#738095; }
.program-access-settings .access-settings-hint span { color:#929baa; }
.program-access-settings .access-settings-actions { display:grid; grid-template-columns:1fr; gap:8px; margin-top:14px; padding-top:12px; border-top:1px solid var(--border-soft); }
.program-access-settings .access-settings-actions .btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; height:32px; min-width:0; padding:0 8px; border-radius:var(--ui-radius, 4px); font-size:12px; box-shadow:none; white-space:nowrap; }
.program-access-settings .access-settings-actions .ghost { border-color:#dbe2ed; color:#5e6c81; background:#fff; }
.workspace-tabbar .program-save-actions { margin-left:auto; align-self:center; padding-bottom:4px; }
:deep(.slotrow) { position:relative; display:flex; align-items:center; gap:8px; margin-bottom:5px; padding:3px 6px 3px 14px; background:#fff; cursor:pointer; }
:deep(.slotrow .sdot) { position:absolute; left:0; top:0; bottom:0; width:5px; border-radius:var(--ui-radius, 4px) 0 0 var(--ui-radius, 4px); }
:deep(.slotrow .sn) { font-size:13px; font-weight:700; min-width:30px; }
:deep(.slotrow small.none) { font-size:10.5px; color:#d97706; }
:deep(.slotrow .slot-model) { margin-left:auto; flex:none; width:auto; min-width:96px; padding:3px 8px; font-size:12px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); color:var(--text); font-weight:400; }
:deep(.slotrow.active .slot-model) { border-color:var(--accent); background:#fff; }
:deep(.slotrow) { justify-content:flex-start; }
:deep(.slotrow) { display:flex; align-items:center; justify-content:space-between; padding:9px 10px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border-soft); margin-bottom:7px; font-size:12.5px; cursor:pointer; }
:deep(.slotrow.active) { border-color: var(--accent); background: var(--accent-soft); color: var(--accent); font-weight:700;}
:deep(.cue-static-bar) {
  position:absolute; inset:6px 8px; box-sizing:border-box; display:flex; align-items:center; gap:8px; padding:0 10px 0 6px;
  border-radius:var(--ui-radius, 4px); border:1px solid transparent; color:var(--text-dim);
  background:rgba(156,179,211,.16);
  font-size:12.5px; font-weight:600; cursor:pointer; white-space:nowrap; overflow:hidden;
  transition:border-color .15s ease, background .15s ease;
}
:deep(.cue-static-bar:hover) { background:rgba(156,179,211,.24); }
:deep(.cue-static-bar:focus-visible) { outline:2px solid var(--accent); outline-offset:1px; }
:deep(.cue-static-bar .csb-thumb) { display:inline-flex; width:30px; height:30px; border-radius:var(--ui-radius, 4px); background:transparent; flex-shrink:0; }
:deep(.cue-static-bar .csb-thumb svg) { width:100%; height:100%; display:block; }
:deep(.cue-static-bar b) { font-size:13px; font-weight:600; color:#475569; }
:deep(.cue-static-bar .csb-text) { display:flex; align-items:center; gap:10px; line-height:1.4; min-width:0; }
:deep(.cue-static-bar .csb-text b) { overflow:hidden; text-overflow:ellipsis; }
:deep(.cue-static-bar .csb-text small) { flex:none; color:#8490a3; font-size:11px; font-weight:400; padding-left:10px; border-left:1px solid #d8e0ea; }
:deep(.cue-static-bar .csb-edit) { flex:none; color:var(--accent); opacity:0; transition:opacity .15s; }
:deep(.cue-static-bar:hover .csb-edit), :deep(.cue-static-bar:focus-visible .csb-edit) { opacity:1; }
@media (hover:none) { :deep(.cue-static-bar .csb-edit) { opacity:1; } }
.stagewrap { position:relative; }
.stagetool { display:flex; align-items:center; gap:10px; margin-bottom:10px; flex-wrap:wrap; }
.stagetool-sep { width:1px; height:18px; background:var(--border); flex:0 0 auto; }
.stagetool select { background:var(--panel-2); border:1px solid var(--border); color:var(--text); border-radius:var(--ui-radius, 4px); padding:7px 10px; font-size:12px; }
:deep(.cue-empty-hint) { font-size:12px; color:var(--text-faint); }
:deep(.cue-marker-empty) { position:absolute; left:10px; top:50%; transform:translateY(-50%); white-space:nowrap; }
.transit-list { display:flex; align-items:center; gap:14px; flex-wrap:wrap; margin-bottom:10px; padding:8px 10px; border:1px dashed var(--border-soft); border-radius:var(--ui-radius, 4px); }
/* 走位路径面板：没内容时（没有 v-if，纯靠 renderPathPanelInto 写不写 innerHTML）折叠成 0 高度，
   不留空白间隙。 */
.path-panel:empty { margin:0; padding:0; border:0; }
.path-panel { display:flex; flex-direction:column; gap:6px; margin-top:10px; }
:deep(.path-card) {
  display:flex; flex-direction:column; padding:0; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); overflow:hidden;
  background:#fff; transition:border-color .15s, box-shadow .15s;
}
:deep(.path-card:hover), :deep(.path-card.hl) { border-color:#9fb4e8; box-shadow:0 1px 4px rgba(59,130,246,.14); }
:deep(.path-card.sel) { border-color:#ec4899; box-shadow:0 0 0 1px #ec4899 inset; }
:deep(.path-row) { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--text-dim); flex-wrap:wrap; }
/* 卡片头（机器人 + 时长速度）垫一层很浅的灰蓝底，跟下面的分段朝向区稍微分开 */
:deep(.path-card > .path-row) { padding:7px 10px; background:#f6f8fb; }
:deep(.path-card > .path-stale) { margin:6px 10px 0; }
:deep(.path-card > .path-stale:last-child) { margin-bottom:8px; }
:deep(.path-row-name) { font-weight:700; color:var(--robot-color,var(--text)); }
/* 复选框＝选中状态，跟地图上点选同步 */
:deep(.path-check) { width:14px; height:14px; margin:0; flex:none; cursor:pointer; accent-color:#ec4899; }
:deep(.path-row .path-walk) { margin:0 0 0 auto; }
:deep(.walk-dist) { font-size:11px; color:var(--text-faint); margin-right:4px; }
:deep(.path-reset-btn) {
  padding:4px 10px; font-size:11.5px; font-weight:700; border-radius:var(--ui-radius, 4px); cursor:pointer;
  background:var(--panel-2); border:1px solid var(--border-soft); color:var(--text-dim);
}
:deep(.path-reset-btn) { display:inline-flex; align-items:center; gap:4px; }
:deep(.pm-ico) { width:11px; height:11px; flex:none; }
:deep(.path-reset-btn.active) { background:var(--accent-soft, rgba(59,130,246,.12)); border-color:var(--accent); color:var(--accent); }
:deep(.facing-row) { gap:6px; padding-bottom:6px; margin-bottom:2px; border-bottom:1px dashed var(--border-soft); }
:deep(.facing-label) { font-weight:700; margin-right:2px; }
:deep(.facing-btn) {
  min-width:30px; padding:4px 9px; font-size:12px; font-weight:700; border-radius:var(--ui-radius, 4px); cursor:pointer;
  background:#fff; border:1px solid var(--border-soft); color:var(--text);
}
:deep(.facing-btn:hover:not(:disabled)) { border-color:var(--accent); color:var(--accent); }
:deep(.facing-btn:disabled) { opacity:.45; cursor:default; }
:deep(.facing-btn.ghost) { background:transparent; }
:deep(.facing-sel) { font-size:11.5px; color:var(--text-faint); }
:deep(.facing-sep) { flex:1; }
/* 选中的机器人：一圈细的粉色外框（表演区是橙色底，粉色比黄色更显眼） */
:deep(.robot-dot.selected) { box-shadow:0 0 0 2px #ec4899; }
:deep(.path-row-play) { padding-bottom:6px; margin-bottom:2px; border-bottom:1px dashed var(--border-soft); gap:8px; }
:deep(.path-hint) { font-size:11px; color:var(--text-faint); margin:0 2px 6px; }
:deep(.path-segs) { display:flex; align-items:flex-start; gap:8px; padding:7px 10px 8px 32px; border-top:1px solid #edf0f5; }
:deep(.path-segs-lab) { font-size:11px; color:var(--text-faint); line-height:26px; white-space:nowrap; }
:deep(.path-seg-fixed) { font-size:11px; font-weight:700; color:var(--text-dim); line-height:26px; }
:deep(.path-seg-list) { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; min-width:0; }
:deep(.path-seg-list.split .path-seg-name) { min-width:9.2em; }
:deep(.path-seg) { display:flex; align-items:center; gap:6px; font-size:11.5px; color:var(--text-dim); padding:2px 2px 2px 8px; border-radius:var(--ui-radius, 4px); border:1px solid transparent; }
:deep(.path-seg:hover) { border-color:var(--robot-color); background:color-mix(in srgb,var(--robot-color) 6%,transparent); }
:deep(.path-seg-name) { white-space:nowrap; font-weight:600; }
/* 每一段前面一个小圆点，几段排在一起时一眼分得开 */
:deep(.path-seg-name)::before { content:''; display:inline-block; width:5px; height:5px; margin:0 6px 1px 0; border-radius:50%; background:var(--robot-color); vertical-align:middle; }
/* 面板 ↔ 地图联动高亮：聚焦一台时其它机器人和路线变淡；聚焦一段时那段线变红（不加粗） */
:deep(.pl-focus .robot-dot:not(.ghost):not(.pl-hl)), :deep(.pl-focus .path-seg-line:not(.pl-hl)),
:deep(.pl-focus .path-waypoint:not(.pl-hl)), :deep(.pl-focus .path-wp-heading:not(.pl-hl)), :deep(.pl-focus .path-arrow:not(.pl-hl)) { opacity:.25; }
:deep(.robot-dot.pl-hl) { box-shadow:0 0 0 4px color-mix(in srgb,var(--robot-color) 30%,transparent); }
:deep(.path-seg-line.pl-hl) { stroke-opacity:1; }
:deep(.path-seg-line.pl-seg) { stroke-opacity:1; filter:drop-shadow(0 0 2px var(--robot-color)); }

/* 节点面板里每台机器人的走位时长/速度：跟轨道块浮层同一套控件，紧凑一行 */
:deep(.walk-ctl) { display:flex; align-items:center; flex-wrap:wrap; gap:6px; font-size:12px; color:var(--text-dim); }
:deep(.walk-ctl em) { font-style:normal; color:var(--text-faint); margin-right:6px; }
:deep(.walk-ctl .tb-step button) { width:22px; height:22px; font-size:13px; }
:deep(.walk-ctl .tb-step input) { width:46px; height:22px; font-size:12px; }
:deep(.tb-presets.mini) { margin:0; gap:3px; }
:deep(.tb-presets.mini button) { flex:none; padding:2px 8px; font-size:11px; }
:deep(.path-seg-toggle) { display:inline-flex; padding:2px; gap:2px; border-radius:var(--ui-radius, 4px); background:var(--panel-2); border:1px solid var(--border-soft); }
:deep(.path-seg-toggle button) { padding:2px 8px; font-size:11px; font-weight:700; border:0; border-radius:var(--ui-radius, 4px); background:transparent; color:var(--text-dim); cursor:pointer; }
:deep(.path-seg-toggle button.on) { background:#fff; color:var(--accent); box-shadow:0 1px 2px rgba(15,23,42,.1); }
:deep(.path-seg-deg) { font-weight:700; color:#0f766e; }
/* 走位路线的节点、箭头和编辑手柄均继承所属位号的主题色。 */
:deep(.path-curve-handle) {
  /* 弯曲手柄：实心小青点，平时隐藏，鼠标移到线上（.show）或手柄上才出现 */
  position:absolute; width:6px; height:6px; transform:translate(-50%,-50%); border-radius:50%;
  background:var(--robot-color,var(--accent)); border:1px solid #fff; box-shadow:0 1px 2px rgba(0,0,0,.2);
  cursor:grab; z-index:4; touch-action:none; opacity:0; transition:opacity .15s, transform .12s;
}
:deep(.path-curve-handle.show), :deep(.path-curve-handle:hover), :deep(.path-curve-handle:active) { opacity:1; }
:deep(.path-curve-handle:hover) { transform:translate(-50%,-50%) scale(1.25); }
:deep(.path-curve-handle.too-short) { display:none; }
/* 点画得小，但命中区放大一圈，方便抓 */
:deep(.path-curve-handle::before) { content:''; position:absolute; inset:-6px; border-radius:50%; }
/* 线上的 ∨ 形走向箭头 */
:deep(.path-arrow) { position:absolute; width:10px; height:10px; z-index:3; pointer-events:none; opacity:.65; }
:deep(.path-arrow svg) { display:block; }
/* 途经点的朝向（一直显示；跟随路径＝经过时的走向，固定朝向＝自己设的朝向）：跟机器人点一样，
   在圈外贴一个扁宽的小箭头，箭头本身可以拖着转（拖了这段就变成固定朝向）。 */
:deep(.path-wp-heading) { position:absolute; width:24px; height:24px; z-index:5; pointer-events:none; }
:deep(.wp-arrow-grip) {
  position:absolute; top:0; left:50%; margin-left:-8px; width:16px; height:9px;
  display:flex; align-items:flex-end; justify-content:center;
  pointer-events:auto; cursor:grab; touch-action:none;
}
:deep(.wp-arrow-grip::after) {
  content:''; width:10px; height:5px; margin-bottom:1px; background:var(--robot-color,var(--accent));
  clip-path:path('M5 0 L10 5 Q5 1.6 0 5 Z');
}
:deep(.wp-arrow-grip:active) { cursor:grabbing; }
/* 地图下方工具栏：选中状态 + 预览走位 */
/* 前面队形改了站位、这条自定义路径需要复核 */
:deep(.path-stale) {
  display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin:2px 0 6px 18px; padding:5px 10px;
  border-radius:var(--ui-radius, 4px); background:#fffaf0; border:1px solid #f5d79e; color:#92400e; font-size:12px;
}
:deep(.path-stale.bad) { background:#fef2f2; border-color:#fca5a5; color:#b91c1c; }
:deep(.path-stale button) {
  padding:2px 8px; font-size:11.5px; font-weight:700; border-radius:var(--ui-radius, 4px); cursor:pointer;
  background:#fff; border:1px solid currentColor; color:inherit;
}
:deep(.pb-toolbar) {
  display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;
  padding:8px 10px; margin-bottom:6px; border-radius:var(--ui-radius, 4px); background:var(--panel-2, #f6f7f9); border:1px solid var(--border-soft);
}
:deep(.pb-sel) { display:flex; align-items:center; gap:8px; margin-left:auto; font-size:12px; color:var(--text-dim); min-height:26px; }
:deep(.pb-sel-tip) { color:var(--text-faint); font-size:11px; opacity:.8; }
:deep(.pb-sel-chip) { padding:2px 9px; border-radius:var(--ui-radius, 4px); background:var(--accent-soft, rgba(59,130,246,.12)); color:var(--accent); font-weight:700; }
:deep(.pb-link) { padding:0; border:0; background:none; font-size:12px; font-weight:600; color:var(--accent); cursor:pointer; }
:deep(.pb-link:hover) { text-decoration:underline; }
:deep(.pb-play) { display:flex; align-items:center; gap:8px; }
:deep(.pb-play-label) { font-size:12px; color:var(--text-dim); }
:deep(.pb-seg) { display:inline-flex; padding:2px; gap:2px; border-radius:var(--ui-radius, 4px); background:#fff; border:1px solid var(--border-soft); }
:deep(.pb-seg .path-play-btn) {
  padding:3px 10px; font-size:12px; font-weight:700; border-radius:var(--ui-radius, 4px); border:0; background:transparent; color:var(--accent); cursor:pointer;
}
:deep(.pb-seg .path-play-btn:hover) { background:var(--accent-soft, rgba(59,130,246,.12)); filter:none; }
:deep(.pb-seg .path-merge-btn) {
  padding:3px 10px; font-size:12px; font-weight:700; border-radius:var(--ui-radius, 4px); border:0; background:transparent; color:var(--accent); cursor:pointer;
}
:deep(.pb-seg .path-merge-btn:hover) { background:var(--accent-soft, rgba(59,130,246,.12)); }
:deep(.pb-seg .path-merge-btn.on) { background:var(--accent); color:#fff; }
:deep(.path-play-btn) {
  padding:5px 12px; font-size:12px; font-weight:760; border-radius:var(--ui-radius, 4px); cursor:pointer;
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
  border:1px solid var(--accent); border-radius:var(--ui-radius, 4px); padding:5px 12px; margin-right:2px; white-space:nowrap;
}
.venue-map-readout {
  font-size:12.5px; color:var(--text-dim); background:var(--panel-2); border:1px solid var(--border);
  border-radius:var(--ui-radius, 4px); padding:7px 10px; line-height:1.4;
}
.map-bind-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.map-bind-thumb { position: relative; width: 44px; height: 34px; border-radius: var(--ui-radius, 4px); overflow: hidden; border: 1px solid var(--border); flex-shrink: 0; }
.map-bind-row select {
  background: var(--panel-2); border: 1px solid var(--border); color: var(--text);
  border-radius: var(--ui-radius, 4px); padding: 6px 8px; font-size: 12.5px; flex: 1; min-width: 0;
}
.map-not-ready-note { color: var(--warn) !important; }
.cue-start-info { margin: 0 0 8px; padding: 6px 10px; border-radius: var(--ui-radius, 4px); background: rgba(59,130,246,.07); border: 1px solid rgba(59,130,246,.2); font-size: 12px; color: var(--text-dim, #475569); line-height: 1.6; }
.cue-start-info b { color: #2563eb; margin-right: 8px; }
/* 开始状态默认收起：只露一行"取自 xx s…"，各台的等待/位移说明点开再看 */
.cue-start-info summary { cursor: pointer; list-style: none; }
.cue-start-info summary::-webkit-details-marker { display: none; }
.cue-start-info summary::before { content: '▸'; display: inline-block; width: 12px; color: #2563eb; transition: transform .15s; }
.cue-start-info[open] summary::before { transform: rotate(90deg); }
.cue-hint-count { margin-left: 8px; color: #2563eb; font-size: 11px; }
.cue-start-info[open] .cue-hint-count { display: none; }
.cue-hint { color: #b45309; }
.cue-traj-warn { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; margin: 0 0 8px; padding: 6px 10px; border-radius: var(--ui-radius, 4px); background: rgba(239,68,68,.07); border: 1px solid rgba(239,68,68,.3); font-size: 12px; color: #dc2626; font-weight: 600; }
.traj-bar { position: absolute; top: 8px; left: 10px; right: 10px; z-index: 6; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 12px; font-size: 12px; padding: 4px 8px; border-radius: var(--ui-radius, 4px); background: rgba(255,255,255,.92); box-shadow: 0 1px 4px rgba(0,0,0,.12); width: fit-content; max-width: calc(100% - 20px); }
.traj-toggle { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; color: var(--text); }
:deep(.traj-warn) { color: #dc2626; font-weight: 600; margin-right: 10px; }
:deep(.traj-ok) { color: #16a34a; }
:deep(.live-playing .traj-svg), :deep(.live-playing .traj-mark) { display: none; }
:deep(.live-playing.zone-zoom > .traj-svg), :deep(.live-playing.zone-zoom > .traj-mark) { display: none; }
:deep(.traj-live-svg) { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 3; overflow: visible; }
:deep(.traj-svg) { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 4; overflow: visible; }
:deep(.traj-mark) { position: absolute; z-index: 5; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; background: #ef4444; color: #fff; font: 700 11px/16px sans-serif; text-align: center; pointer-events: none; box-shadow: 0 0 0 2px #fff; }
:deep(.traj-mark.traj-route-collision) { box-sizing:border-box; width:14px; height:14px; margin:-7px 0 0 -7px; border:1px solid #fff; font:600 11px/12px sans-serif; box-shadow:none; transform:scale(calc(1 / var(--map-camera-scale,1) / var(--map-zone-scale,1))); transform-origin:center; }
.venue-seg { display: flex; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); overflow: hidden; margin-top: 4px; }
.venue-seg button { flex: 1; padding: 7px 0; font-size: 13px; border: 0; background: #fff; color: var(--text-dim, #475569); cursor: pointer; }
.venue-seg button + button { border-left: 1px solid var(--border); }
.venue-seg button:hover:not(.on):not(:disabled) { background: var(--panel-2); }
.venue-seg button.on { background: var(--accent, #2563eb); color: #fff; font-weight: 700; }
.venue-seg + .venue-list, .venue-seg + .panel-note, .venue-seg + .size-form { margin-top: 10px; }
.venue-pend { font-size: 11px; font-weight: 600; color: #b45309; background: rgba(245,158,11,.16); border-radius: var(--ui-radius, 4px); padding: 1px 7px; }
.fit-notice { margin-top: 8px; padding: 8px 10px; border-radius: var(--ui-radius, 4px); background: rgba(245,158,11,.09); border: 1px solid rgba(245,158,11,.35); font-size: 12px; line-height: 1.6; color: var(--text-dim, #475569); }
.fit-notice b { color: #b45309; }
.fit-warn { color: #b45309; font-weight: 600; }
.fit-ok { color: #16a34a; }
.size-thumb { display: flex; align-items: center; justify-content: center; background: #eef2f7; color: #64748b; font-size: 10px; font-weight: 700; }
.venue-item.none .venue-name { font-weight: 500; color: var(--text-dim, #64748b); }
.size-form { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 8px; font-size: 12px; }
.size-form input { width: 64px; padding: 3px 6px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel-2); color: var(--text); }
.venue-list { display: flex; flex-direction: column; gap: 6px; }
.venue-item { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel-2); cursor: pointer; }
.venue-item:hover { border-color: #93b4f5; }
.venue-item.active { border-color: var(--accent, #3b82f6); background: rgba(59,130,246,.08); }
.venue-main { flex: 1; min-width: 0; }
.venue-name { font-size: 13px; font-weight: 600; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.venue-cur { font-size: 11px; font-weight: 500; color: #2563eb; background: rgba(59,130,246,.14); border-radius: var(--ui-radius, 4px); padding: 1px 7px; }
.venue-sub { font-size: 12px; color: var(--muted, #8a94a6); margin-top: 2px; }
.venue-ok { color: #16a34a; margin-left: 4px; }
.venue-bad { color: #dc2626; margin-left: 4px; font-weight: 600; }
.venue-main { min-width: 0; }
.venue-name { font-size: 12.5px; line-height: 1.35; }
.venue-sub { font-size: 11.5px; white-space: nowrap; }
.venue-item { gap: 6px; }
.venue-mark { flex: none; padding: 3px 10px; border: 1px solid #93c5fd; border-radius: var(--ui-radius, 4px); background: #fff; color: #2563eb; font-size: 12px; font-weight: 600; cursor: pointer; }
.venue-mark:hover { background: #2563eb; border-color: #2563eb; color: #fff; }
.venue-x { border: 0; background: transparent; color: var(--muted, #8a94a6); font-size: 18px; line-height: 1; cursor: pointer; padding: 2px 6px; border-radius: var(--ui-radius, 4px); }
.venue-x:hover { background: rgba(220,38,38,.1); color: #dc2626; }
/* 场地全景地图：外层 viewport 固定尺寸+overflow:hidden，是唯一可见的窗口；里面的 world 是一张
   1200×750 的固定大画布（舞台/看台/检票区都按百分比"钉"在这张画布上），靠 JS 给 world 加一个
   matrix(scale,0,0,scale,tx,ty) 变换来实现缩放/平移——#stage 自己的 0~100% 内部坐标系完全不变，
   队形圆点的拖拽逻辑（makeDraggable 用 getBoundingClientRect 现读变换后的屏幕尺寸）不用改。
   默认视角（focusStage）只框住舞台这一块矩形，滚轮/拖拽/按钮才能看到看台和检票区。 */
:deep(.venue-map-viewport) {
  position:relative; overflow:hidden; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px);
  background:var(--panel-2); height:320px; touch-action:none; cursor:grab;
  user-select:none; -webkit-user-select:none;
}
:deep(.venue-map-viewport.panning) { cursor:grabbing; }
:deep(.venue-map-viewport.mini) { height:var(--pv-h, 300px); cursor:default; }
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
  position:absolute; font-size:11px; font-weight:760; padding:2px 9px; border-radius:var(--ui-radius, 4px);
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
.access-mode-toggle { display:flex; gap:2px; padding:2px; border-radius:var(--ui-radius, 4px); background:var(--panel-2); border:1px solid var(--border-soft); }
.access-mode-toggle .tab-pill {
  border:0; background:transparent; border-radius:var(--ui-radius, 4px); padding:5px 14px; font-size:12px; font-weight:700;
  color:var(--text-faint); cursor:pointer;
}
.access-mode-toggle .tab-pill.active { background:var(--accent); color:#fff; }
.access-instr-list { display:flex; flex-direction:column; gap:8px; margin-top:8px; }
/* 每个机器人一行：头部（位号+机型+展开/收起）+ 一条横向可滚动的模块链。导航模块永远在最前面、
   只读，后面用户可以插任意数量的 动作/动作指令/视觉模型/语音模块，用"+"下拉在任意位置插入。 */
:deep(.chain-row) {
  border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:var(--panel-2); padding:8px 10px;
  width:100%; min-width:0; box-sizing:border-box;
}
:deep(.chain-row-head) { display:flex; align-items:center; gap:8px; font-size:12.5px; }
:deep(.chain-toggle-btn) {
  border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text-faint);
  cursor:pointer; font-size:11px; flex-shrink:0; padding:3px 8px; line-height:1.4; margin-left:auto;
}
:deep(.chain-toggle-btn:hover) { color:var(--text); }
:deep(.access-instr-n) { font-weight:760; color:var(--accent); flex-shrink:0; }
:deep(.access-instr-model) { color:var(--text-faint); flex-shrink:0; }
:deep(.chain-collapsed-summary) { color:var(--text-faint); font-size:11.5px; }
:deep(.chain-nav-warn) { color:#d97706; font-size:11.5px; font-weight:700; }
:deep(.chain-empty) { align-self:center; margin-left:6px; color:var(--text-faint); font-size:11.5px; white-space:nowrap; }
:deep(.chain-track) {
  display:flex; align-items:center; gap:0; margin-top:10px; overflow-x:auto; padding:6px 2px 10px;
  width:100%; min-width:0;
}
:deep(.chain-parallel) { flex-shrink:0; padding:8px 10px; border:1px solid #dfe3ea; border-radius:var(--ui-radius, 4px); background:#f0f2f6; box-shadow:none; }
:deep(.chain-parallel-head) { display:flex; justify-content:space-between; align-items:center; gap:16px; min-height:20px; margin-bottom:8px; color:#6f7b8e; font-size:12px; }
:deep(.chain-parallel-title) { display:flex; align-items:center; gap:7px; }
:deep(.chain-parallel-title strong) { color:#526074; font-weight:600; }
:deep(.chain-parallel-title > span) { font-size:10px; color:#929baa; }
:deep(.chain-parallel-kind) { width:96px; padding:3px 5px; border:1px solid #e1e7f0; border-radius:var(--ui-radius, 4px); background:#f8fafc; color:#52657e; font-size:11px; cursor:pointer; }
:deep(.chain-parallel-head .chain-flag) { color:#8290a3; }
:deep(.chain-parallel-head .chain-flag.on) { color:#fff; }
:deep(.chain-parallel-body) { display:flex; gap:8px; align-items:stretch; }
:deep(.chain-parallel-body .chain-block) { box-shadow:none; border-radius:var(--ui-radius, 4px); width:156px; }
:deep(.chain-parallel-body .chain-block-head) { padding:6px 9px; font-size:12px; }
:deep(.chain-parallel-note) { display:flex; align-items:center; justify-content:center; gap:6px; margin-top:7px; color:#8b95a4; font-size:10px; line-height:16px; cursor:help; }
:deep(.chain-parallel-note > span) { display:none; }
:deep(.chain-parallel-convert) { margin:0 10px 9px; padding:5px 7px; border:1px solid #d7e3f5; border-radius:var(--ui-radius, 4px); background:#f5f8fe; color:#426da7; font-size:11px; cursor:pointer; }
/* 卡片样式照参考图复刻：白底卡片、圆角、轻投影，顶部是一条实色标题条（白字），下面是配置区。 */
:deep(.chain-block) {
  flex-shrink:0; width:168px; border-radius:var(--ui-radius, 4px); overflow:hidden; border:1px solid var(--border-soft);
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
/* 同步旗帜：标题条右侧的小标签（上面盖透明下拉）；挂了旗的卡片描一圈该编号的颜色 */
:deep(.chain-block-tools) { display:flex; align-items:center; gap:8px; }
:deep(.chain-parallel-entry) { position:relative; display:inline-flex; align-items:center; justify-content:center; flex:none; width:18px; height:18px; padding:0; border:1px solid #ffffff70; border-radius:var(--ui-radius, 4px); background:#ffffff14; color:#fff; font-size:14px; line-height:1; cursor:pointer; }
:deep(.chain-parallel-entry:hover) { background:#ffffff35; }
:deep(.chain-parallel-entry select) { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; }
/* 未设置：标题条上只有一个淡淡的旗帜轮廓，悬停才显出底色；已设置：实色胶囊（编号色）+ 白描边，
   跟标题条底色分得开。卡片本身不再整圈描粗边（多张卡片时太花），只留一层很淡的同色光晕，
   悬停某个编号时同编号卡片才加深并浮起，跨行对应关系一眼看清。 */
:deep(.flag-ico) { width:11px; height:11px; flex:none; display:block; }
:deep(.chain-flag) {
  position:relative; display:inline-flex; align-items:center; gap:3px; height:20px; padding:0 6px; border-radius:var(--ui-radius, 4px);
  font-size:11.5px; line-height:1; color:rgba(255,255,255,.6); border:1.5px solid transparent; cursor:pointer;
  transition:background .12s, color .12s;
}
:deep(.chain-flag:hover) { color:#fff; background:rgba(255,255,255,.22); }
:deep(.chain-flag b) { font-weight:800; }
:deep(.chain-flag.on) { color:#fff; background:var(--fc); border-color:#fff; box-shadow:0 1px 3px rgba(15,23,42,.25); }
:deep(.chain-flag.single) { border-style:dashed; }
:deep(.chain-flag-select) { position:absolute; inset:-2px; width:calc(100% + 4px); height:calc(100% + 4px); opacity:0; cursor:pointer; font-size:12px; }
:deep(.chain-block) { transition:transform .15s, box-shadow .15s; }
:deep(.chain-block.flagged) { box-shadow:0 0 0 3px color-mix(in srgb, var(--fc) 22%, transparent), 0 2px 8px rgba(15,23,42,.08); }
:deep(.chain-block.flag-hl) { transform:translateY(-2px); box-shadow:0 0 0 2px var(--fc), 0 8px 18px color-mix(in srgb, var(--fc) 30%, transparent); }
:deep(.sync-bar) {
  display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 12px; border:1px solid var(--border-soft);
  border-radius:var(--ui-radius, 4px); background:var(--panel-2); font-size:12px; color:var(--text-dim);
}
:deep(.sync-bar-title) { display:inline-flex; align-items:center; gap:7px; font-weight:760; color:var(--text); margin-right:4px; }
:deep(.sync-bar-title::before) { content:''; width:4px; height:14px; border-radius:var(--ui-radius, 4px); background:var(--accent); }
:deep(.sync-bar-empty) { display:inline-flex; align-items:center; gap:4px; color:var(--text-faint); }
:deep(.sync-chip) {
  display:inline-flex; align-items:center; gap:4px; height:22px; padding:0 9px 0 8px; border-radius:var(--ui-radius, 4px);
  color:#fff; background:var(--fc); cursor:default; transition:transform .12s;
}
:deep(.sync-chip b) { font-weight:800; }
:deep(.sync-chip em) { font-style:normal; opacity:.85; margin-left:2px; }
:deep(.sync-chip.flag-hl) { transform:translateY(-1px); }
:deep(.sync-chip.single) { background:transparent; color:var(--fc); border:1.5px dashed var(--fc); }
:deep(.sync-bar-cfg) { margin-left:auto; display:inline-flex; align-items:center; gap:6px; color:var(--text-faint); }
:deep(.sync-timeout) { width:52px; padding:3px 6px; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text); font-size:12px; }
:deep(.sync-ontimeout) { padding:3px 6px; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text); font-size:12px; }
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
:deep(.chain-block-wait .chain-block-input) { width:56px; padding:4px 6px; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); height:auto; }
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
  height:26px; padding:0 10px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:var(--panel);
  color:var(--text-dim); font-size:12px; font-weight:700; cursor:pointer;
}
.map-zoom-btn:hover { color:var(--accent); border-color:var(--accent); }
.map-zoom-btn.wide { padding:0 12px; }
.map-zoom-btn.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
.map-zoom-btn.primary:hover { background:#0d52d6; color:#fff; }
/* 场地形状范围：叠在栅格上的一层，clip-path 按选中场地换形状，代表队形只能在这个范围内编排。 */
:deep(.venue-shape-outline.sim) {
  background-color: rgba(245,190,70,.30); border: 1.5px solid #e0a030;
  background-image: linear-gradient(rgba(160,100,10,.22) 1px, transparent 1px), linear-gradient(90deg, rgba(160,100,10,.22) 1px, transparent 1px);
  background-size: var(--gx, 10%) var(--gy, 10%);
}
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
  position:absolute; width:7px; height:7px; box-sizing:content-box; margin:0; transform:translate(-50%, -50%);
  background:#fff; border:1.5px solid var(--robot-color,var(--accent)); border-radius:50%; cursor:grab; z-index:4;
  box-shadow:0 1px 2px rgba(0,0,0,.15);
}
:deep(.path-waypoint:hover) { background:color-mix(in srgb,var(--robot-color) 15%,var(--panel)); }
:deep(.path-waypoint:active) { cursor:grabbing; }
:deep(.dot-arrow-wrap) { position:absolute; inset:0; pointer-events:none; }
/* .dot-arrow 本身是一个比视觉三角形大不少的透明命中区（24×24，跟圆点边缘留 2px 间隙不重叠），
   真正画出来的小三角是 ::after，贴在命中区靠外的一端——命中区大是为了方便用鼠标/手指抓准，
   视觉上还是保持一个精致的小箭头，不会显得笨重。 */
:deep(.dot-arrow) {
  position:absolute; top:-17px; left:50%; margin-left:-9px; width:18px; height:18px; z-index:5;
  display:flex; align-items:flex-end; justify-content:center;
  pointer-events:auto; cursor:grab; touch-action:none;
}
:deep(.dot-arrow::after) {
  /* 扁宽的楔形：贴着圆点的那条边是跟圆点外沿同弧度的内凹弧（像地图大头针的尖），往外收成一个短尖，
     尖＝朝向；比正三角扁，不会显得又尖又突兀 */
  content:''; width:12px; height:6px; margin-bottom:1px; background:var(--robot-color,var(--accent)); /* 跟圆点留一点空隙 */
  clip-path:path('M6 0 L12 6 Q6 1.9 0 6 Z');
}
:deep(.dot-arrow:active::after) { filter:brightness(.85); }
/* 节目编排右侧舞蹈库卡片：名称 + 拖动把手 / 音乐·时长 / 状态徽标 + 图标按钮 / 创建人 */
:deep(.track-block .block-stage) { margin:0 0 0 4px; padding:0 6px; font-size:11px; vertical-align:middle; cursor:default; pointer-events:none; }
:deep(.dancecard) { padding:12px 12px 10px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:#fafbfc; margin-bottom:10px; cursor:grab; }
:deep(.dancecard:active) { cursor:grabbing; }
:deep(.dancecard .dc-head) { display:flex; align-items:center; gap:6px; }
:deep(.dancecard .dname) { flex:0 1 auto; min-width:0; font-size:13.5px; font-weight:700; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.dancecard .dc-grip) { flex-shrink:0; margin-left:auto; color:#9aa4b2; font-size:14px; line-height:1; cursor:grab; }
:deep(.dancecard .dc-dur) { flex-shrink:0; padding:1px 7px; border-radius:var(--ui-radius, 4px); border:1px solid #bcd0fb; background:#eef3ff; color:#2f55d4; font-size:11.5px; font-weight:700; line-height:1.5; }
:deep(.dancecard .dc-row) { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:8px; }
:deep(.dancecard .dc-kv) { display:grid; grid-template-columns:28px minmax(0,1fr); gap:5px 8px; align-items:center; margin-top:8px; }
:deep(.dancecard .dc-k) { font-size:11px; color:var(--text-faint); }
:deep(.dancecard .dc-v) { display:flex; align-items:center; gap:6px; min-width:0; }
:deep(.dancecard .dc-tag) { flex-shrink:0; padding:0 5px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border-soft); background:var(--panel-2); color:var(--text-faint); font-size:10.5px; line-height:1.6; }
:deep(.dancecard .dc-music) { font-size:12px; color:var(--text-dim); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.dancecard .dc-icons) { display:flex; gap:6px; flex-shrink:0; margin-left:auto; }
:deep(.dancecard .dc-icon) { width:28px; height:28px; display:inline-flex; align-items:center; justify-content:center; border:0; border-radius:var(--ui-radius, 4px); background:#eef1f7; color:#4a63e7; cursor:pointer; padding:0; }
:deep(.dancecard .dc-icon:hover) { background:#e1e7f5; }
:deep(.dancecard .dc-icon:disabled) { color:#b8c0cc; background:#f3f4f6; cursor:not-allowed; }
:deep(.dancecard .dc-icon svg) { width:15px; height:15px; fill:currentColor; }
:deep(.dancecard .dc-foot) { min-width:0; font-size:11.5px; color:var(--text-faint); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.track-add-menu) { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; padding-top:8px; border-top:1px dashed var(--border-soft); }
:deep(.track-add-item) { padding:4px 9px; font-size:11.5px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:var(--panel); color:var(--text); cursor:pointer; }
:deep(.track-add-item:hover) { border-color:var(--accent); color:var(--accent); }
:deep(.track-block[data-role="dance"]) { cursor:grab; user-select:none; touch-action:none; }
:deep(.track-block[data-role="dance"].dragging) { cursor:grabbing; opacity:.86; z-index:7; }
:deep(.track-block.empty) { background:transparent; border-style:dashed; border-color:var(--border); color:var(--text-faint); font-weight:500; pointer-events:none; }
:deep(.track-lane.dragover) { outline:2px dashed var(--accent); outline-offset:-2px; }
:deep(.blockdel) { position:absolute; top:2px; right:4px; font-size:10px; color:rgba(255,255,255,.55); cursor:pointer; line-height:1; }
:deep(.blockdel:hover) { color:var(--danger); }
.previewgrid { display:grid; grid-template-columns:repeat(auto-fill, minmax(120px,1fr)); gap:10px; margin-top:10px; }
:deep(.previewgrid .pcell) { background:#04070d; border-radius:var(--ui-radius, 4px); height:120px; position:relative; overflow:hidden; }
:deep(.previewgrid .pcell .plabel) { position:absolute; bottom:4px; left:0; right:0; text-align:center; font-size:10px; color:var(--text-faint); background:rgba(4,7,13,.65); padding:2px 4px; }
.formation-skel-wrap { background:#fff; border:1px solid var(--border); box-sizing:border-box; border-radius:var(--ui-radius, 4px); height:var(--pv-h, 300px); overflow:hidden; }
.formation-skel-wrap canvas { width:100%; height:100%; display:block; }
.preview-tabbar { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
.program-save-actions { display:flex; align-items:center; gap:8px; flex-shrink:0; }
.program-status-badge {
  display:inline-flex; align-items:center; justify-content:center; height:30px; padding:0 12px;
  border-radius:var(--ui-radius, 4px); border:1px solid rgba(245,166,35,.35); background:rgba(245,166,35,.08);
  color:var(--warn); font-size:12px; font-weight:760; white-space:nowrap;
}
:deep(.ptab) { background:none; border:none; padding:0 0 7px; font-size:12.5px; font-weight:700; color:var(--text-faint); cursor:pointer; border-bottom:2px solid transparent; }
:deep(.ptab.active) { color:var(--text); border-bottom-color:var(--accent); }
:deep(.ptab-combo) { background:#fff; border:1px solid var(--border); color:var(--text-faint); font-size:14px; line-height:1; cursor:pointer; padding:2px 7px; margin:-4px 0 0 2px; border-radius:var(--ui-radius, 4px); transition:background .12s, color .12s, border-color .12s; }
:deep(.ptab-combo:hover) { background:var(--panel-2); color:var(--text); border-color:#94a3b8; }
/* 已加入组合视图：实心蓝底白字，一眼能看出哪几个正在并排显示 */
:deep(.ptab-combo.on) { background:var(--accent, #2563eb); border-color:var(--accent, #2563eb); color:#fff; font-weight:800; box-shadow:0 1px 4px rgba(37,99,235,.35); }
:deep(.ptab-combo.on:hover) { background:var(--accent, #2563eb); color:#fff; filter:brightness(1.08); }
:deep(.ptab-close) { background:none; border:none; color:var(--text-faint); font-size:11px; line-height:1; cursor:pointer; padding:4px 6px; margin:-4px -4px 0 -6px; border-radius:var(--ui-radius, 4px); }
:deep(.ptab-close:hover) { background:var(--panel-2); color:var(--danger); }
.preview-combo-top { display:grid; gap:8px; }
.preview-combo-top { position:relative; }
.preview-combo-top.n2 { grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); }
:deep(.combo-split-handle) { position:absolute; top:0; bottom:0; width:16px; margin-left:-8px; z-index:8; cursor:col-resize; display:flex; align-items:center; justify-content:center; touch-action:none; }
:deep(.combo-split-handle i) { width:6px; height:54px; border-radius:var(--ui-radius, 4px); background:rgba(255,255,255,.55); border:1px solid rgba(100,116,139,.55); box-shadow:0 1px 4px rgba(0,0,0,.35); transition:background .15s, height .15s; }
:deep(.combo-split-handle:hover i), :deep(.combo-split-handle.on i) { background:#3b82f6; border-color:#3b82f6; height:70px; }
.preview-combo-top.n1 { grid-template-columns:1fr; }
.preview-combo-bottom { margin-top:8px; }
:deep(.preview-section .stage-top.mini) { margin-top:0; }
.chiprow { display:flex; flex-wrap:wrap; gap:6px; }
:deep(.sectionchip) { font-size:11px; padding:6px 10px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:var(--panel-2); color:var(--text-dim); cursor:pointer; }
:deep(.sectionchip.in-range) { background:var(--accent-soft); color:var(--accent); border-color:var(--accent); font-weight:700; }
.selhint { font-size:11px; color:var(--text-faint); margin-top:8px; line-height:1.6; }
.rangerow { display:flex; gap:8px; }
.rangerow .field { flex:1; margin-bottom:0; }
.locknote { font-size:11px; color:var(--text-faint); margin-top:6px; display:flex; align-items:center; gap:5px; }
:deep(.locknote.on) { color: var(--accent); }
:deep(.music-sections) { position:absolute; inset:0; z-index:1; }
:deep(.music-sections div) { position:absolute; top:0; bottom:0; border-right:1px solid rgba(18,102,255,.12); font-size:9.5px; color:var(--text-faint); display:flex; align-items:flex-start; padding:4px 6px; box-sizing:border-box; }
:deep(.music-wave) { position:absolute; left:0; right:0; bottom:0; height:44px; display:flex; align-items:flex-end; gap:2px; padding:0 2px; z-index:1; }
:deep(.music-wave .wb) { flex:1; background: rgba(154,123,255,.45); border-radius:var(--ui-radius, 4px) var(--ui-radius, 4px) 0 0; }
.trim-mask { position:absolute; top:0; bottom:0; left:0; background: rgba(4,7,13,.72); z-index:3; }
.trim-mask.right { left:auto; right:0; }
.trim-window { position:absolute; top:0; bottom:0; border-left:2px solid var(--accent); border-right:2px solid var(--accent); background: rgba(45,214,196,.06); z-index:3; cursor:grab; }
.trim-window:active { cursor:grabbing; }
.trim-handle { position:absolute; top:0; bottom:0; width:14px; margin-left:-7px; cursor: ew-resize; z-index:4; display:flex; align-items:center; justify-content:center; }
.trim-handle::after { content:''; width:4px; height:26px; border-radius:var(--ui-radius, 4px); background: var(--accent); box-shadow:0 0 0 2px rgba(4,7,13,.6); }
:deep(.trim-handle.locked) { cursor: default; opacity:.5; }
.trim-time { position:absolute; bottom:2px; font-size:9px; font-weight:800; color: var(--accent); background: rgba(4,7,13,.7); padding:1px 4px; border-radius:var(--ui-radius, 4px); z-index:4; white-space:nowrap; }
.trim-time.start { transform: translateX(2px); }
.trim-time.end { transform: translateX(-100%) translateX(-2px); }
/* 音乐轨道·全曲选择器里的波形+裁剪窗口——跟舞蹈编排工作台的 #musicLane 同款，展示整首歌，
   不是下面指令轨道那条按窗口截取的"音乐参考"（那条复用的是 .music-sections 绝对定位那一套）。 */
.music-lane { position:relative; height:74px; background:var(--panel-2); border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); overflow:hidden; margin-top:10px; }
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
  width:160px; min-height:48px; flex-shrink:0; display:flex; align-items:center;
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
  top:8px !important; height:32px; bottom:auto !important; border-radius:var(--ui-radius, 4px); border:0;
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
  background: repeating-linear-gradient(135deg, #dfe4ec 0, #dfe4ec 5px, #f4f6f9 5px, #f4f6f9 10px);
  color: #334155; border: 1px solid #cdd4df; cursor: pointer;
  display:flex; align-items:center; justify-content:center; gap:4px; padding:0 1px; overflow:hidden;
}
:deep(.track-block.transit:hover) { border-color:var(--accent); }
:deep(.track-block.transit.speed-warn) { border-color:#ef4444; box-shadow:0 0 0 2px rgba(239,68,68,.25); }
:deep(.track-block.transit.speed-warn .tb-chip b), :deep(.track-block.transit.speed-warn .tb-chip small) { color:#dc2626; }
/* 时长/速度文字垫一层白底小标签，压在斜纹上也清楚 */
:deep(.track-block.transit) { overflow:visible; }
:deep(.track-block.transit .tb-chip) {
  display:flex; flex-direction:column; align-items:center; line-height:1; padding:1px 2px; border-radius:var(--ui-radius, 4px);
  max-width:100%; overflow:hidden; box-sizing:border-box;
  background:rgba(255,255,255,.94); box-shadow:0 0 0 1px rgba(148,163,184,.3); white-space:nowrap; pointer-events:none;
}
:deep(.track-block.transit .tb-chip b) { font-size:10px; color:#1e293b; }
/* 速度这一行整体缩小，单位再小一号，最窄的走位块也不出框 */
:deep(.track-block.transit .tb-chip small) { font-size:8px; color:#64748b; letter-spacing:-.2px; }
:deep(.track-block.transit .tb-chip small i) { font-style:normal; font-size:6.5px; margin-left:1px; }
/* 走位块的就地编辑浮层 */
:deep(.tb-pop) {
  position:fixed; z-index:3000; width:260px; padding:10px 12px; border-radius:var(--ui-radius, 4px); background:#fff;
  border:1px solid var(--border-soft); box-shadow:0 12px 32px -8px rgba(15,23,42,.28); font-size:12px; color:var(--text);
}
:deep(.tb-pop-head) { display:flex; align-items:center; gap:6px; margin-bottom:8px; }
:deep(.tb-pop-head span) { color:var(--text-faint); flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.tb-pop-x) { border:0; background:none; font-size:16px; line-height:1; color:var(--text-faint); cursor:pointer; }
:deep(.tb-pop-row) { display:flex; align-items:center; gap:8px; margin-bottom:6px; }
:deep(.tb-pop-row label) { width:30px; color:var(--text-dim); }
:deep(.tb-pop-row em) { font-style:normal; color:var(--text-faint); }
:deep(.tb-step) { display:inline-flex; align-items:center; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); overflow:hidden; }
:deep(.tb-step button) { width:26px; height:26px; border:0; background:var(--panel-2, #f3f5f8); color:var(--text-dim); cursor:pointer; font-size:14px; }
:deep(.tb-step button:disabled) { opacity:.4; cursor:default; }
:deep(.tb-step input) { width:62px; height:26px; border:0; text-align:center; font-size:13px; font-weight:700; color:var(--text); -moz-appearance:textfield; }
:deep(.tb-step input::-webkit-inner-spin-button) { -webkit-appearance:none; }
:deep(.tb-presets) { display:flex; gap:4px; margin:4px 0 8px; }
:deep(.tb-range) { margin:-2px 0 4px 38px; font-size:10.5px; color:var(--text-faint); }
:deep(.tb-presets button) { flex:1; padding:4px 0; font-size:11.5px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border-soft); background:#fff; color:var(--text-dim); cursor:pointer; }
:deep(.tb-presets button.on) { border-color:var(--accent); background:var(--accent-soft, rgba(59,130,246,.1)); color:var(--accent); font-weight:700; }
:deep(.tb-presets button:disabled) { opacity:.4; cursor:default; }
:deep(.tb-pop-foot) { display:flex; align-items:center; justify-content:space-between; padding-top:8px; border-top:1px dashed var(--border-soft); color:var(--text-faint); font-size:11px; }
:deep(.tb-pop-node) { border:0; background:none; color:var(--accent); font-weight:700; cursor:pointer; font-size:11.5px; }
:deep(.track-block.transit .tb-main) {
  padding:0 5px; border-radius:var(--ui-radius, 4px); background:rgba(255,255,255,.92); font-size:11px; font-weight:700; line-height:18px; white-space:nowrap;
}
:deep(.track-block.transit .tb-speed) {
  padding:0 5px; border-radius:var(--ui-radius, 4px); background:rgba(255,255,255,.75); font-size:10.5px; color:#64748b; line-height:18px; white-space:nowrap;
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
:deep(.cue-marker-label) { flex-direction:column; align-items:flex-start; justify-content:center; gap:5px; padding-top:6px; padding-bottom:6px; padding-right:6px; font-size:11.5px; }
:deep(.cue-label-title) { white-space:nowrap; }
/* 下面这一行跟标题"队形变换"等宽（4 个字），按钮贴左、开场卡片贴右，前后都跟文字对齐 */
:deep(.cue-label-body) { display:flex; align-items:center; justify-content:space-between; width:4em; }
:deep(.cue-label-btns) { display:flex; flex-direction:column; gap:4px; flex-shrink:0; }
:deep(.cue-label-btns .cue-mark-add-btn) { width:16px; height:16px; font-size:11px; }
:deep(.cue-label-btns .cue-mark-add-btn.play) { font-size:8px; }
:deep(.cue-start-slot) { flex:none; }
/* 左侧标签格里的"开场"卡片：缩略图 + 开场 两个字，点开编辑开场站位 */
:deep(.cue-start-slot:empty) { display:none; }
:deep(.cue-label-body:has(.cue-start-slot:empty)) { display:none; } /* 还没有开场队形：＋ / ▶ 都用不上，入口在右边空状态里 */
/* 开场卡片：跟时间轴上的节点卡片同一个样式（缩略图在上、名字在下），只是边框用中性色 */
:deep(.cue-start-chip) {
  position:relative; display:flex; flex-direction:column; align-items:center; gap:1px; margin:0; padding:2px; width:28px; box-sizing:border-box;
  border-radius:var(--ui-radius, 4px); background:var(--panel); border:1.5px solid var(--border-soft); cursor:pointer;
  font-size:10.5px; font-weight:700; color:var(--text-dim); white-space:nowrap; box-shadow:0 1px 3px rgba(0,0,0,.08);
}
:deep(.cue-start-chip:hover) { border-color:var(--accent); color:var(--accent); }
:deep(.cue-start-chip .cue-mark-thumb) { width:20px; height:20px; }
:deep(.cue-start-chip > span) { font-size:9.5px; }
:deep(.cue-start-add) {
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1px; width:28px; margin:0; box-sizing:border-box;
  border:1.5px dashed var(--border); border-radius:var(--ui-radius, 4px); background:transparent; color:var(--text-faint);
  font-size:15px; line-height:1; cursor:pointer;
}
:deep(.cue-start-add) { height:36px; }
:deep(.cue-start-add span) { font-size:10.5px; font-weight:700; }
:deep(.cue-start-add:hover) { border-color:var(--accent); color:var(--accent); background:var(--accent-soft, rgba(59,130,246,.06)); }
:deep(.cue-start-chip .cue-mark-del) { top:-5px; right:-5px; width:14px; height:14px; font-size:10px; opacity:0; transition:opacity .15s; }
:deep(.cue-start-chip:hover .cue-mark-del) { opacity:1; }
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
  background:var(--panel); border:1.5px solid var(--accent); border-radius:var(--ui-radius, 4px); cursor:grab;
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
  width:34px; height:34px; flex-shrink:0; background:#fff; border-radius:var(--ui-radius, 4px); overflow:hidden;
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
:deep(#lightRowWrap.is-collapsed) { min-height:42px; }
:deep(#lightRowWrap .light-head-lane.is-collapsed) { min-height:0 !important; align-self:stretch; }
:deep(#lightLaneRows.is-collapsed) { display:none; }
/* 标签格窄：第一行「灯光」，第二行段数，不挤成竖排 */
:deep(.light-row-header) { display:flex; align-items:baseline; gap:6px; width:100%; }
:deep(.light-row-title) { font-size:13px; font-weight:800; color:#1f2937; white-space:nowrap; }
:deep(.light-row-header small) { font-size:10.5px; font-weight:500; color:var(--text-faint, #94a3b8); white-space:nowrap; }
:deep(.light-row-mode) { display:flex; align-items:center; }
:deep(.light-row-btns) { display:flex; align-items:center; gap:6px; }
:deep(.light-link-toggle) {
  border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text-faint);
  font-size:10px; font-weight:700; padding:2px 8px; cursor:pointer; white-space:nowrap;
}
:deep(.light-link-toggle.on) { border-color:var(--accent); color:var(--accent); background:var(--accent-soft); }
:deep(.light-lane) { position:relative; height:34px; background:var(--panel-2); overflow:visible; }
/* 时间轴末尾留出一段纯操作空间，让最后一个灯光段的右边缘不再贴着滚动区边界；不计入节目时长。 */
:deep(.light-lane::after) { content:''; position:absolute; left:100%; top:0; width:120px; height:100%; pointer-events:none; }
:deep(.light-empty-hint) { position:absolute; left:10px; top:50%; transform:translateY(-50%); white-space:nowrap; }
:deep(.light-cue) {
  position:absolute; top:4px; bottom:4px; display:flex; align-items:center; gap:5px; padding:0 10px 0 7px; box-sizing:border-box; min-width:14px;
  background:color-mix(in srgb, var(--lc) 22%, var(--panel)); border:1.5px solid color-mix(in srgb, var(--lc) 70%, #64748b); border-radius:var(--ui-radius, 4px);
  cursor:grab; overflow:hidden; box-shadow:0 1px 3px rgba(0,0,0,.12); touch-action:none;
}
:deep(.light-cue.auto) { background:linear-gradient(90deg, rgba(255,59,48,.18), rgba(255,204,0,.18), rgba(52,199,89,.18), rgba(50,212,255,.18), rgba(47,107,255,.18), rgba(255,45,149,.18)), var(--panel); border-color:#a78bfa; }
:deep(.light-cue.beat) { background-image:repeating-linear-gradient(90deg, transparent 0 9px, rgba(15,23,42,.10) 9px 10px); }
:deep(.light-cue.auto.beat) { background:repeating-linear-gradient(90deg, transparent 0 9px, rgba(15,23,42,.10) 9px 10px), linear-gradient(90deg, rgba(255,59,48,.18), rgba(255,204,0,.18), rgba(52,199,89,.18), rgba(50,212,255,.18), rgba(47,107,255,.18), rgba(255,45,149,.18)), var(--panel); }
:deep(.light-cue:hover) { box-shadow:0 0 0 2px var(--accent-soft), 0 1px 3px rgba(0,0,0,.12); z-index:3; }
:deep(.light-cue.dragging) { cursor:grabbing; z-index:6; }
:deep(.light-cue.dragging.moving)::after { content:attr(data-drag-time); position:absolute; left:50%; top:50%; z-index:8; transform:translate(-50%,-50%); padding:2px 6px; border-radius:var(--ui-radius, 4px); background:rgba(15,23,42,.88); color:#fff; font-size:10px; font-weight:700; line-height:1.35; white-space:nowrap; pointer-events:none; box-shadow:0 1px 3px rgba(15,23,42,.22); }
:deep(.light-cue-sound) { position:relative; z-index:2; margin-left:4px; font-size:11px; font-weight:800; color:#7c3aed; flex:0 0 auto; }
:deep(.light-cue-fadegrip) { position:absolute; top:2px; width:8px; height:12px; margin-left:-4px; border-radius:var(--ui-radius, 4px); background:#fff; box-shadow:0 0 0 1px rgba(15,23,42,.35); cursor:ew-resize; opacity:0; transition:opacity .15s; z-index:3; }
:deep(.light-cue:hover .light-cue-fadegrip), :deep(.light-cue.dragging .light-cue-fadegrip) { opacity:1; }
:deep(.light-cue-fadegrip[data-sec])::after { content:attr(data-sec); position:absolute; left:10px; top:-2px; padding:0 4px; border-radius:var(--ui-radius, 4px); background:rgba(15,23,42,.8); color:#fff; font-size:10px; white-space:nowrap; }
:deep(.light-cue-fade) { position:absolute; left:0; top:0; bottom:0; background:linear-gradient(90deg, rgba(255,255,255,.85), rgba(255,255,255,0)); pointer-events:none; }
:deep(.light-cue-dot) { position:relative; width:9px; height:9px; border-radius:50%; flex-shrink:0; pointer-events:none; background:var(--lc); }
:deep(.light-cue-name) { position:relative; font-size:11px; font-weight:700; color:var(--text); white-space:nowrap; pointer-events:none; }
:deep(.light-cue-mode) { position:relative; min-width:0; font-size:10.5px; color:var(--text-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none; }
:deep(.light-cue-del) {
  position:absolute; top:50%; right:9px; transform:translateY(-50%); width:15px; height:15px; border-radius:50%;
  display:none; align-items:center; justify-content:center;
  background:var(--panel); border:1px solid var(--border-soft); color:var(--text-faint);
  font-size:11px; line-height:1; padding:0; cursor:pointer;
}
:deep(.light-cue:hover .light-cue-del) { display:flex; }
:deep(.light-cue-del:hover) { background:var(--danger-soft, rgba(230,80,80,.14)); border-color:var(--danger, #e65050); color:var(--danger, #e65050); }
:deep(.light-cue-resize) { position:absolute; right:0; top:0; bottom:0; width:10px; cursor:ew-resize; z-index:4; }
:deep(.light-cue-resize::after) { content:''; position:absolute; right:3px; top:5px; bottom:5px; width:2px; border-radius:var(--ui-radius, 4px); background:color-mix(in srgb, var(--lc) 62%, #64748b); opacity:.42; }
:deep(.light-cue-resize.left) { left:0; right:auto; top:16px; }
:deep(.light-cue-resize.left::after) { left:3px; right:auto; top:2px; }
:deep(.light-cue-resize:hover) { background:color-mix(in srgb, var(--lc) 45%, transparent); }
:deep(.light-cue-resize:hover::after), :deep(.light-cue.dragging .light-cue-resize::after) { opacity:1; }
.light-color-picker { display:flex; gap:8px; flex-wrap:wrap; }
.light-color-swatch {
  width:26px; height:26px; border-radius:50%; border:2px solid transparent; cursor:pointer; padding:0;
  box-shadow:0 0 0 1px var(--border-soft);
}
.light-color-swatch.active { border-color:#fff; box-shadow:0 0 0 2px var(--accent); }
.light-color-picker.dim { opacity:.4; }
.field-hint { margin-left:4px; font-weight:400; color:var(--text-faint); }
.seg-chips { display:flex; flex-wrap:wrap; gap:6px; }
.seg-chips button { padding:5px 10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text-dim); font-size:12px; cursor:pointer; }
.seg-chips button:hover { border-color:var(--accent); color:var(--accent); }
.seg-chips button.active { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); font-weight:700; }
.light-seg-row { display:grid; grid-template-columns:minmax(140px, 1fr) auto auto; gap:0 18px; align-items:end; }
.lt-types { display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; }
.lt-types button { position:relative; display:flex; flex-direction:column; gap:2px; padding:8px 9px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); text-align:left; cursor:pointer; }
.lt-types button b { font-size:12.5px; color:var(--text); }
.lt-types button span { font-size:11px; color:var(--text-faint); line-height:1.35; }
.lt-types button.active { border-color:var(--accent); background:var(--accent-soft); }
.lt-types button.cur::after { content:''; position:absolute; top:7px; right:7px; width:6px; height:6px; border-radius:50%; background:var(--accent); }
.lt-presets { display:grid; grid-template-columns:repeat(auto-fill, minmax(118px, 1fr)); gap:6px; margin-top:8px; }
.lt-preset { display:flex; flex-direction:column; gap:2px; padding:8px 10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); text-align:left; cursor:pointer; }
.lt-preset b { font-size:12.5px; color:var(--text); }
.lt-preset span { font-size:11px; color:var(--text-faint); }
.lt-preset:hover { border-color:var(--accent); }
.lt-preset.active { border-color:var(--accent); box-shadow:0 0 0 2px var(--accent-soft); }
.lt-preset.active b { color:var(--accent); }
.lt-tweak { margin-bottom:12px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.lt-tweak-head { display:flex; align-items:center; gap:8px; width:100%; padding:9px 12px; border:none; background:transparent; cursor:pointer; text-align:left; }
.lt-tweak-head b { font-size:12.5px; color:var(--text); flex-shrink:0; }
.lt-tweak-head em { flex:1; min-width:0; font-style:normal; font-size:11.5px; color:var(--text-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.lt-tweak-head i { font-style:normal; font-size:11.5px; color:var(--accent); flex-shrink:0; }
.lt-custom { padding:1px 7px; border-radius:var(--ui-radius, 4px); background:#fff4e5; color:#b45309; font-size:11px; font-weight:700; flex-shrink:0; }
.lt-tweak-body { display:flex; flex-direction:column; gap:10px; padding:2px 12px 12px; }
.lt-layer { display:grid; grid-template-columns:64px minmax(0, 1fr); gap:8px; align-items:center; }
.lt-layer > label { font-size:12px; color:var(--text-dim); font-weight:700; }
.slot-modal.light-modal { width:min(700px, calc(100vw - 32px)); max-width:none; }
.light-modal .modal-body { max-height:calc(100vh - 170px); overflow-y:auto; }
.lt-sep { width:1px; align-self:stretch; margin:0 2px; background:var(--border); }
.light-seg-row .field.off { opacity:.4; }
:deep(.light-cue-dot) { box-shadow:0 0 0 1px rgba(15,23,42,.25); }
.light-seg-row.two { grid-template-columns:1fr 1fr; }
:deep(.light-cue-dot.auto) { background:conic-gradient(#ff3b30, #ffcc00, #34c759, #32d4ff, #2f6bff, #ff2d95, #ff3b30) !important; }
/* 音频区：音乐轨（波形片段，可拖入/拖动）+ 参考轨（每台机器人一条轨道）。悬停舞蹈块/片段时对应的另一边高亮。 */
:deep(.audio-main-layer) { position:absolute; inset:0; z-index:2; }
:deep(#musicLaneP.dragover) { outline:2px dashed var(--accent); outline-offset:-2px; }
:deep(.a-clip) { position:absolute; box-sizing:border-box; overflow:hidden; border:1px solid; border-radius:var(--ui-radius, 4px); cursor:default; transition:box-shadow .12s ease; }
:deep(.a-clip.trk1) { top:3px; height:38px; background:var(--accent-soft); border-color:var(--accent); }
:deep(.a-clip.trk1.manual) { cursor:grab; touch-action:none; background:#eef0f4; border-color:#8a94a6; }
:deep(.a-clip.trk2) { top:5px; height:22px; padding:0 7px; font-size:10.5px; font-weight:650; line-height:20px; white-space:nowrap; text-overflow:ellipsis; color:#3a4763; cursor:grab; }
:deep(.a-clip.muted) { opacity:.5; filter:grayscale(.5); }
:deep(.a-clip.trk2.muted) { opacity:.78; filter:none; }
:deep(.a-clip.trk2 .a-ref-label) { display:block; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
:deep(.a-clip.trk2 .a-ref-add) { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); z-index:1; display:flex; align-items:center; justify-content:center; width:24px; height:24px; max-height:calc(100% - 2px); padding:0; border:1px solid var(--accent); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--accent); font-size:18px; line-height:1; cursor:pointer; opacity:0; transition:opacity .12s; }
:deep(.a-clip.trk2:hover .a-ref-add), :deep(.a-clip.trk2:focus-within .a-ref-add) { opacity:1; }
:deep(.a-clip.trk2 .a-ref-add:hover:not(:disabled)) { background:var(--accent-soft); }
:deep(.a-clip.trk2 .a-ref-add:focus-visible) { outline:2px solid var(--accent); outline-offset:2px; }
:deep(.a-clip.trk2 .a-ref-add:disabled) { color:var(--text-faint); border-color:var(--border); background:var(--panel-2); cursor:not-allowed; }
:deep(.a-clip.hl) { box-shadow:0 0 0 2px var(--accent); opacity:1; filter:none; z-index:3; }
:deep(.a-clip .a-wave) { position:absolute; left:0; right:0; bottom:0; height:38px; display:flex; align-items:flex-end; gap:1px; padding:0 1px; }
:deep(.a-clip .a-wave .wb) { flex:1; min-width:1px; background:rgba(18,102,255,.32); border-radius:var(--ui-radius, 4px) var(--ui-radius, 4px) 0 0; }
:deep(.a-clip.manual .a-wave .wb) { background:rgba(100,110,130,.35); }
:deep(.a-clip .a-label) { position:absolute; left:6px; top:2px; right:18px; font-size:10.5px; font-weight:700; color:var(--accent); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none; }
:deep(.a-clip.manual .a-label) { color:#4d566a; }
:deep(.a-clip.nofit) { outline:2px solid var(--danger, #e5484d); outline-offset:-1px; opacity:.75; }
:deep(.a-clip .a-del) { position:absolute; top:2px; right:3px; width:14px; height:14px; border-radius:50%; background:rgba(255,255,255,.85); color:var(--text-dim); font-size:10px; line-height:14px; text-align:center; cursor:pointer; z-index:2; }
:deep(.a-clip .a-del:hover) { color:var(--danger, #e5484d); }
:deep(.a2-label .aud-toggle) { margin-left:auto; }
:deep(.a-empty-zone) {
  position:absolute; inset:5px 6px; display:flex; align-items:center; gap:8px; padding:0 12px; pointer-events:none;
  border:1.5px dashed rgba(18,102,255,.3); border-radius:var(--ui-radius, 4px); background:rgba(18,102,255,.03);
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
  white-space:nowrap; font-size:10.5px; font-weight:650; min-height:20px; padding:0 7px; border-radius:var(--ui-radius, 4px); line-height:18px;
  border:1px solid var(--border); background:#fff; color:var(--text-dim); cursor:pointer;
  transition:background .15s ease, border-color .15s ease, transform .1s ease;
}
:deep(.aud-toggle:hover), :deep(.aud-fold:hover) { background:var(--accent-soft); border-color:var(--accent); color:var(--accent); }
:deep(.aud-toggle:active), :deep(.aud-fold:active) { transform:scale(.96); }
:deep(.aud-toggle:focus-visible), :deep(.aud-fold:focus-visible) { outline:2px solid var(--accent); outline-offset:1px; }
:deep(.aud-toggle.on) { color:#0f8a4b; border-color:#bfe8d1; background:#e6f8ee; }
/* 选曲区在时间轴里：横向滚动时钉在左边、宽度等于可见区域，盖在播放头上面 */
#programTimelineWrap #fullSongOverviewBlock { position:sticky; left:0; z-index:16; margin:0; border:0; border-top:1px solid var(--border-soft); border-bottom:1px solid var(--border-soft); border-radius:0; background:#fafbfc; }
#programTimelineWrap #fullSongOverviewBlock .lanehead { display:none; }
#programTimelineWrap #fullSongOverviewBlock #musicEditWrap { border-top:0; }
:deep(.mr-head) { display:flex; align-items:center; justify-content:space-between; gap:4px; width:100%; }
:deep(.mr-tools) { display:inline-flex; align-items:center; gap:4px; }
:deep(.aud-fold.on) { background:var(--accent-soft); border-color:var(--accent); color:var(--accent); }
:deep(.aud-rematch) { padding:0 5px !important; }
:deep(.aud-rematch.stale) { position:relative; border-color:#f59e0b; background:#fff8e6; color:#b45309; }
:deep(.aud-rematch.stale)::after { content:''; position:absolute; top:-3px; right:-3px; width:6px; height:6px; border-radius:50%; background:#f59e0b; }
:deep(.mr-title) { font-size:13px; font-weight:800; color:#1f2937; white-space:nowrap; }
:deep(.aud-pick.on) { background:var(--accent-soft); border-color:var(--accent); color:var(--accent); }
.music-edit-actions { display:flex; align-items:center; gap:8px; margin-top:10px; }
.music-edit-actions .sel-drag { margin-left:0; }
.sel-drag { margin-left:12px; padding:2px 10px; border-radius:var(--ui-radius, 4px); border:1px dashed var(--accent); color:var(--accent); background:var(--accent-soft); font-size:11.5px; font-weight:700; cursor:grab; white-space:nowrap; user-select:none; }
:deep(.sectionchip[draggable="true"]) { cursor:grab; }
/* 舞蹈块上的音乐状态标签：♪ 带音乐（这段节目音乐是它带来的）/ 已对齐 / 不一致 / 无——点一下弹出切换菜单。 */
:deep(.track-block .blockdur) { margin-left:auto; font-size:11px; opacity:.86; flex-shrink:0; }
:deep(.track-block .reshandle) { position:absolute; top:0; bottom:0; width:9px; cursor:ew-resize; z-index:2; }
:deep(.track-block .reshandle-left) { left:0; }
:deep(.track-block .reshandle-right) { right:0; }
:deep(.track-block .reshandle::after) {
  content:''; position:absolute; top:8px; bottom:8px; width:2px; border-radius:var(--ui-radius, 4px); background:rgba(255,255,255,.72); opacity:0;
}
:deep(.track-block .reshandle-left::after) { left:3px; }
:deep(.track-block .reshandle-right::after) { right:3px; }
:deep(.track-block:hover .reshandle::after), :deep(.track-block.dragging .reshandle::after) { opacity:.9; }
:deep(.blockdel) {
  top:8px; right:6px; width:16px; height:16px; border-radius:50%;
  background:rgba(255,255,255,.8); color:var(--text-dim); display:flex; align-items:center; justify-content:center;
}
.timeline-wrap { border:1px solid var(--border); border-radius:var(--ui-radius, 4px); overflow:auto; }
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
  padding:2px 7px; border-radius:var(--ui-radius, 4px); white-space:nowrap; pointer-events:none;
}
.program-track-tools {
  position:absolute; left:5px; width:32px; display:flex; flex-direction:column; align-items:center; gap:2px;
  z-index:13; background:#fff; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); padding:2px;
}
.program-track-tool {
  flex:1 1 0; min-height:0; max-height:22px; width:22px; padding:0; font-size:10.5px; line-height:1;
  display:flex; align-items:center; justify-content:center;
  background:var(--panel-2); border:1px solid var(--border); color:var(--text-dim);
  border-radius:var(--ui-radius, 4px); cursor:pointer; transition:background .12s ease, color .12s ease, border-color .12s ease;
}
.program-track-tool:hover { color:var(--text); border-color:var(--text-dim); }
.preview-screen { position:relative; margin-top:4px; margin-bottom:12px; }
.program-preview-empty { position:absolute; inset:0 0 60px; z-index:9; display:flex; align-items:center; justify-content:center; padding:20px; box-sizing:border-box; border-radius:var(--ui-radius, 4px) var(--ui-radius, 4px) 0 0; background:rgba(226,231,237,.32); }
.program-preview-empty-message { display:flex; align-items:center; justify-content:center; gap:4px; font-size:12px; line-height:20px; color:#475569; font-weight:500; flex-wrap:wrap; text-shadow:0 0 2px rgba(255,255,255,.95), 0 0 6px rgba(255,255,255,.65); }
.program-preview-empty-message .library-hint-link, .program-preview-empty-message .empty-preview-alert { text-shadow:none; }
.program-preview-empty { backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px); }
.empty-preview-alert { display:inline-flex; align-items:center; justify-content:center; width:14px; height:14px; margin-right:3px; border-radius:50%; background:#f26b3a; color:white; font-size:10px; font-weight:700; }
.preview-resize { position:absolute; left:0; right:0; bottom:-14px; height:14px; z-index:9; cursor:row-resize; display:flex; align-items:center; justify-content:center; touch-action:none; }
.preview-resize i { width:56px; height:5px; border-radius:var(--ui-radius, 4px); background:rgba(100,116,139,.45); transition:background .15s, width .15s; }
.preview-resize:hover i, .preview-resize.on i { background:#3b82f6; width:84px; }
.preview-screen :deep(.preview-combo-wrap) { margin-top:0; }
/* 播放条叠在预览屏幕底部：整条底部是一层渐变暗色（不挡画面主体），播放/后退/前进居中，时间在右下，
   进度条贴着屏幕最下沿。按钮本身可点，渐变层不拦截鼠标，所以不影响下面画面的操作。 */
.screen-transport {
  position:absolute; left:0; right:0; bottom:0; z-index:6; padding:26px 14px 8px; border-radius:0 0 var(--ui-radius, 4px) var(--ui-radius, 4px);
  background:linear-gradient(to top, rgba(255,255,255,.97) 55%, rgba(255,255,255,0)); pointer-events:none; color-scheme:light;
}
.screen-transport > * { pointer-events:auto; }
.screen-transport .transport-premiere { min-width:0; display:grid; grid-template-columns:1fr auto 1fr; row-gap:6px; align-items:center; }
.screen-transport .timeline-controls { grid-column:2; grid-row:2; display:flex; align-items:center; gap:10px; }
.screen-transport .transport-time { grid-column:3; grid-row:2; justify-self:end; color:var(--text-dim, #64748b); }
.screen-transport input[type=range] { grid-column:1 / -1; grid-row:1; width:100%; display:block; accent-color:var(--accent); margin:0; height:14px; }
.transport-time { font-size:11.5px; font-variant-numeric:tabular-nums; }
.screen-transport .transport-link { grid-column:1; grid-row:2; justify-self:start; }
.transport-link { font-size:11px; padding:3px 9px; border-radius:var(--ui-radius, 4px); border:1px solid var(--line, #d7dee8); background:#fff; color:var(--text-dim, #64748b); cursor:pointer; white-space:nowrap; }
.transport-link:hover { border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); }
.transport-link.online { border-color:#86d3a8; background:#ecfbf2; color:#11864a; }
.transport-link.nopage { border-color:#f3c98b; background:#fff7eb; color:#a15c07; }
.transport-link.offline { border-color:#f2b8b5; background:#fff1f0; color:#c0392b; }
.transport-playbtn {
  justify-self:center; width:32px; height:32px; border-radius:var(--ui-radius, 4px);
  background:var(--ok); color:#fff; border:none; cursor:pointer;
  font-size:11px; display:flex; align-items:center; justify-content:center;
  transition:transform .1s ease, background .12s ease;
}
.transport-playbtn:hover { background:#11864a; transform:scale(1.06); }
.transport-playbtn:active { transform:scale(.96); }
.transport-skipbtn {
  width:28px; height:28px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:#fff;
  color:var(--text-dim, #475569); font-size:13px; font-weight:800; line-height:1; display:flex; align-items:center; justify-content:center; cursor:pointer;
}
.transport-skipbtn:hover { color:var(--accent); border-color:var(--accent); background:var(--accent-soft, rgba(59,130,246,.1)); }
.rightstack { display: flex; flex-direction: column; }
.slot-modal { width:440px; }
.cue-modal { width:min(1280px, 96vw); height:min(820px, calc(100dvh - 48px)); max-height:calc(100dvh - 48px); }
.cue-modal>.modal-head,.cue-modal>.modal-actions { flex-shrink:0; }
.cue-body { display:flex; flex-direction:column; flex:1; min-height:0; overflow:hidden; }
.cue-body>.cue-start-info,.cue-body>.cue-traj-warn,.cue-body>.cue-flow,.cue-body>.stagetool,.cue-body>.panel-note { flex-shrink:0; }
.cue-workspace { display:grid; grid-template-columns:minmax(0,1fr) clamp(300px,31%,380px); gap:16px; flex:1; min-height:0; }

.cue-map-column { display:flex; flex-direction:column; min-width:0; min-height:0; }
.cue-map-column>.stagewrap { display:flex; flex-direction:column; flex:1; min-width:0; min-height:0; gap:8px; }
.cue-map-column :deep(#modalStageViewport) { flex:1; min-height:0; height:auto; }
.cue-map-tools { display:flex; align-items:center; flex-wrap:wrap; flex:none; gap:8px 12px; padding:8px; background:var(--panel-2); border:1px solid var(--border); border-radius:var(--ui-radius,4px); }
.cue-map-tools .map-tpl-controls,.cue-map-tools .map-zoom-controls { position:static; flex-wrap:wrap; gap:6px; }
.cue-map-tools .map-zoom-controls { margin-left:auto; justify-content:flex-end; }
.cue-map-tools .map-zoom-btn { height:28px; min-height:28px; padding:0 8px; font-size:12px; font-weight:500; }
.cue-map-tools .map-tpl-controls select { width:148px; height:28px; font-weight:500; }
.cue-operations { display:flex; flex-direction:column; min-width:0; min-height:0; overflow:hidden; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); }
.cue-operations-heading { flex:none; padding:10px 12px; border-bottom:1px solid var(--border); background:var(--panel-2); font-size:13px; font-weight:600; }
.cue-operations .path-panel { flex:1; min-height:0; margin:0; padding:0 12px 12px; gap:12px; overflow-y:auto; overflow-x:hidden; overscroll-behavior:contain; scrollbar-gutter:stable; }
.cue-operations :deep(.pb-toolbar) { position:sticky; top:0; z-index:2; display:flex; flex-direction:column; align-items:stretch; gap:10px; padding:12px 0; margin:0; border:0; border-bottom:1px solid var(--border); border-radius:0; background:var(--panel); }
.cue-operations :deep(.pb-play) { display:flex; flex-direction:column; align-items:stretch; gap:6px; }
.cue-operations :deep(.pb-play-label) { font-size:12px; }
.cue-operations :deep(.pb-seg) { display:flex; padding:0; gap:0; overflow:hidden; background:var(--panel); border-color:var(--border); }
.cue-operations :deep(.pb-seg>button) { flex:1; min-width:0; min-height:28px; padding:4px; border-radius:0; font-size:12px; font-weight:500; white-space:nowrap; }
.cue-operations :deep(.pb-seg>button+button) { border-left:1px solid var(--border); }
.cue-operations :deep(.pb-sel) { margin:0; justify-content:space-between; width:100%; gap:8px; }
.cue-operations :deep(.pb-sel-tip),.cue-operations :deep(.cue-operation-empty) { color:var(--ui-hint-color,var(--warn)); font-size:var(--ui-hint-size,10px); font-weight:400; line-height:1.6; }
.cue-operations :deep(.cue-operation-empty) { margin:0; }
.cue-operations :deep(.path-card) { flex:none; background:var(--panel); border-color:var(--border); box-shadow:none; }
.cue-operations :deep(.path-card.sel) { border-color:#ec4899; }
.cue-operations :deep(.path-card>.path-row) { gap:8px; padding:10px; background:var(--panel-2); }
.cue-operations :deep(.path-row-name) { font-size:13px; font-weight:600; }
.cue-operations :deep(.path-reset-btn) { margin-left:auto; min-height:28px; font-size:12px; font-weight:500; }
.cue-operations :deep(.path-row .path-walk) { flex-basis:100%; min-width:0; margin:0; padding-top:8px; border-top:1px solid var(--border); }
.cue-operations :deep(.walk-ctl) { display:grid; grid-template-columns:36px minmax(110px,140px) 28px; align-items:center; gap:8px; }
.cue-operations :deep(.walk-dist) { grid-column:1/-1; margin:0; font-size:12px; }
.cue-operations :deep(.walk-ctl em) { margin:0; font-size:12px; }
.cue-operations :deep(.walk-ctl .tb-step) { display:flex; justify-self:start; width:140px; min-width:0; height:28px; border-color:var(--border); background:var(--panel); }
.cue-operations :deep(.walk-ctl .tb-step button) { width:28px; height:26px; flex:none; background:var(--panel-2); font-size:13px; }
.cue-operations :deep(.walk-ctl .tb-step input) { flex:1; min-width:0; width:60px; height:26px; background:var(--panel); color:var(--text); font-size:12px; }
.cue-operations :deep(.tb-presets.mini) { display:flex; grid-column:1/-1; width:100%; gap:0; }
.cue-operations :deep(.tb-presets.mini button) { flex:1; min-height:28px; padding:4px 6px; border-radius:0; border-color:var(--border); background:var(--panel); color:var(--text-dim); font-size:12px; font-weight:500; }
.cue-operations :deep(.tb-presets.mini button.on) { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
.cue-operations :deep(.tb-presets.mini button:first-child) { border-radius:var(--ui-radius,4px) 0 0 var(--ui-radius,4px); }
.cue-operations :deep(.tb-presets.mini button:last-child) { border-radius:0 var(--ui-radius,4px) var(--ui-radius,4px) 0; }
.cue-operations :deep(.path-segs) { flex-direction:column; align-items:stretch; gap:4px; padding:8px 10px 10px; border-color:var(--border); }
.cue-operations :deep(.path-seg-list) { flex-direction:column; align-items:stretch; gap:10px; }
.cue-operations :deep(.path-seg) { flex-direction:column; align-items:stretch; gap:4px; padding:0; min-width:0; }
.cue-operations :deep(.path-seg-name) { min-width:0; font-weight:500; }
.cue-operations :deep(.path-seg-toggle) { display:flex; gap:0; padding:0; overflow:hidden; background:var(--panel-2); border-color:var(--border); }
.cue-operations :deep(.path-seg-toggle button) { flex:1; min-height:28px; min-width:0; padding:3px 4px; border-radius:0; font-size:11px; font-weight:500; white-space:nowrap; }
.cue-operations :deep(.path-seg-toggle button.on) { background:var(--panel); box-shadow:none; }
.cue-operations :deep(.path-seg-fixed) { line-height:1.6; font-weight:500; overflow-wrap:anywhere; }
.cue-modal>.modal-actions .btn:not(.primary):not(.danger) { background:var(--panel); border-color:var(--border); color:var(--text-dim); }
.cue-modal .cue-flow :deep(.cf-step:not(.playing)) { background:var(--panel); border-color:var(--border); color:var(--text-dim); }
.cue-modal .cue-flow :deep(.cf-step.cur:not(.playing)) { background:var(--accent-soft); border-color:var(--accent); color:var(--accent); }
@media(max-width:1000px) { .cue-workspace { grid-template-columns:minmax(0,1fr) 300px; gap:12px; }.cue-map-tools .map-tpl-controls,.cue-map-tools .map-zoom-controls { justify-content:flex-start; margin:0; } }
@media(max-width:640px) { .cue-modal { width:96vw; }.cue-body { overflow:auto; }.cue-workspace { display:flex; flex-direction:column; flex:none; }.cue-map-column { min-height:320px; }.cue-operations { min-height:280px; max-height:420px; }.cue-static .cue-map-column { min-height:420px; } }
.cue-modal .transit-list:empty { display:none; }
/* 弹窗标题栏就地改名：外观尽量像纯文字标题（透明底、无边框），只有 hover/focus 时才露出一圈
   边框，暗示"这里能点进去改"，不喧宾夺主。 */
.cue-modal-title { display:flex; align-items:center; gap:2px; flex:1; min-width:0; }
/* 弹窗顶部的队形节点流程条 */
.cue-flow {
  display:flex; align-items:center; gap:0; overflow-x:auto; padding:2px 2px 10px; margin-bottom:8px;
  border-bottom:1px dashed var(--border-soft); scrollbar-width:thin;
}
.cue-flow:empty { display:none; }
.cue-flow :deep(.cf-step) {
  flex-shrink:0; display:inline-flex; align-items:center; gap:6px; padding:3px 10px 3px 3px; border-radius:var(--ui-radius, 4px);
  font-size:12px; color:var(--text-dim); background:#fff; border:1px solid var(--border-soft); transition:all .2s; cursor:pointer; user-select:none;
}
.cue-flow :deep(.cf-step:hover) { border-color:var(--accent); color:var(--accent); }
.cue-flow :deep(.cf-num) {
  width:18px; height:18px; border-radius:50%; display:inline-flex; align-items:center; justify-content:center;
  font-style:normal; font-size:11px; font-weight:700; background:var(--panel-2, #eef1f5); color:var(--text-dim);
}
.cue-flow :deep(.cf-name) { white-space:nowrap; }
.cue-flow :deep(.cf-step.cur) { border-color:var(--accent); color:var(--accent); font-weight:700; }
.cue-flow :deep(.cf-step.cur .cf-num) { background:var(--accent); color:#fff; }
.cue-flow :deep(.cf-step.done) { color:var(--text-faint); background:var(--panel-2, #f3f5f8); border-color:transparent; font-weight:500; }
.cue-flow :deep(.cf-step.done .cf-num) { background:#cbd5e1; color:#fff; }
.cue-flow :deep(.cf-step.playing) {
  border-color:var(--accent); background:var(--accent); color:#fff; font-weight:700;
  box-shadow:0 0 0 0 rgba(37,99,235,.45); animation:cfPulse 1.2s ease-out infinite;
}
.cue-flow :deep(.cf-step.playing .cf-num) { background:#fff; color:var(--accent); }
.cue-flow :deep(.cf-warn) { font-style:normal; color:#d97706; font-size:12px; margin-left:-2px; }
.cue-flow :deep(.cf-step.warn) { border-color:#f5c26b; background:#fffaf0; }
.cue-flow :deep(.cf-link) { flex-shrink:0; width:22px; height:2px; margin:0 3px; border-radius:var(--ui-radius, 4px); background:var(--border-soft); transition:background .2s; }
.cue-flow :deep(.cf-link.lit) { background:var(--accent); }
@keyframes cfPulse { 0% { box-shadow:0 0 0 0 rgba(37,99,235,.45); } 100% { box-shadow:0 0 0 7px rgba(37,99,235,0); } }
/* 标题栏右侧的地图名：小号灰字＋地图小图标，不抢标题 */
.cue-modal-map {
  margin-left:12px; padding:2px 9px 2px 22px; font-size:12px; font-weight:500; color:var(--text-dim);
  border-radius:var(--ui-radius, 4px); background:var(--panel-2, #f3f5f8) no-repeat 8px 50% / 11px 11px;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%2364748b' stroke-width='1.6' stroke-linejoin='round'%3E%3Cpath d='M1.5 3.5l4-1.5 5 1.5 4-1.5v10.5l-4 1.5-5-1.5-4 1.5z'/%3E%3Cpath d='M5.5 2v10.5M10.5 3.5V14'/%3E%3C/svg%3E");
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:50%;
}
.cue-name-input {
  flex:1; min-width:0; font: inherit; font-weight:760; color:var(--text);
  background:transparent; border:1px solid transparent; border-radius:var(--ui-radius, 4px); padding:3px 6px; margin-left:-6px;
}
.cue-name-input:hover { border-color:var(--border-soft); }
.cue-name-input:focus { outline:none; border-color:var(--accent); background:var(--panel-2); }
/* 删除按钮跟"取消/确认"分开放，靠左边——.modal-actions 本身是 justify-content:flex-end，
   给它 margin-right:auto 就能把它推到最左边，跟右边那对按钮拉开距离，不容易手滑点错。 */
.cue-modal>.modal-actions { justify-content:flex-end; }.cue-delete-btn { margin-right:0; }
/* 节目信息面板：按内容分成四张浅色底的卡片，一眼分得清哪块是什么 */
.info-card { margin-top: 10px; padding: 0 12px 11px; border-radius: var(--ui-radius, 4px); border: 1px solid var(--border); overflow: hidden; }
.info-card:first-child { margin-top: 10px; }
/* 栏目标题做成通栏色条：比卡片底色深一档，左边是实心彩色图标，标题加大加粗，一眼分出栏目 */
.ic-head { display: flex; align-items: center; gap: 8px; margin: 0 -12px 8px; padding: 5px 12px; font-size: 13.5px; font-weight: 800; letter-spacing: .5px; border-bottom: 1px solid rgba(0,0,0,.08); }
.ic-ico { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: var(--ui-radius, 4px); color: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.18); }
.ic-badge { margin-left: auto; font-weight: 600; }
.ic-base { background: #f8fafc; border-color: #e5eaf1; }
.ic-base .ic-head { color: #1e293b; background: #d3dbe6; }
.ic-base .ic-ico { background: #64748b; }
.ic-venue { background: #f3f8ff; border-color: #d3e3fb; }
.ic-venue .ic-head { color: #1e3a8a; background: #c9dcfb; }
.ic-venue .ic-ico { background: #2563eb; }
.ic-space { background: #fffaf0; border-color: #f4e3b8; }
.ic-space .ic-head { color: #78350f; background: #f7e0a8; }
.ic-space .ic-ico { background: #d97706; }
.ic-space .space-grid { margin-top: 2px; }
.ic-sub { margin: 12px 0 8px; font-size: 12px; font-weight: 700; color: #475569; padding-top: 10px; border-top: 1px dashed #cbd5e1; }
.base-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 10px; }
.base-grid :deep(> div) { padding: 7px 8px 8px; border-radius: var(--ui-radius, 4px); background: #fff; border: 1px solid #e5eaf1; min-width: 0; }
.base-grid :deep(.bi-top), .space-grid .bi-top { display: flex; align-items: center; gap: 5px; }
.base-grid :deep(.bi-top i), .space-grid .bi-top i { display: inline-flex; color: #64748b; }
.base-grid :deep(span) { display: block; font-size: 10.5px; color: var(--text-faint); }
.base-grid :deep(b) { display: block; margin-top: 3px; font-size: 14px; color: var(--text); }
.base-grid :deep(small) { display: block; margin-top: 1px; font-size: 10.5px; color: var(--text-faint); }
.base-grid :deep(.bi-ok) { background: #f0fdf4; border-color: #bbf7d0; }
.base-grid :deep(.bi-ok b), .base-grid :deep(.bi-ok .bi-top i) { color: #16a34a; }
.base-grid :deep(.bi-warn) { background: #fff7ed; border-color: #fed7aa; }
.base-grid :deep(.bi-warn b), .base-grid :deep(.bi-warn .bi-top i) { color: #d97706; }
.base-grid :deep(.bi-muted b) { color: #94a3b8; }
.space-grid .bi-top span { font-size: 10.5px; color: var(--text-faint); }
.note-i { display: flex; align-items: flex-start; gap: 6px; margin-top: 8px; font-size: 11.5px; line-height: 1.5; color: var(--text-faint); }
.note-i i { display: inline-flex; margin-top: 2px; color: #94a3b8; flex: none; }
.venue-seg { gap: 0; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); overflow: hidden; }
.venue-seg button { display: block; padding: 8px 0; border: 0; border-radius: 0; font-size: 13px; background: #fff; }
.venue-seg button + button { border-left: 1px solid var(--border); }
.ic-robot { background: #effaf3; border-color: #bfe5cd; }
.ic-robot .ic-head { color: #15803d; }
.ic-robot .field { display: flex; align-items: center; gap: 10px; }
.ic-robot .field label { margin: 0; white-space: nowrap; }
.ic-robot .field input { width: 72px; flex: none; }
.info-card .field label { font-size: 12px; color: var(--text-faint); }
/* 可填写的输入框：浅蓝底 + 蓝色边框（名称框右侧带一支小笔），聚焦时边框加深并出现外圈，一眼知道这里能改 */
.info-card input[type="text"], .info-card input[type="number"]:not([readonly]) {
  background-color: #eff6ff; border: 1.5px solid #93c5fd; border-radius: var(--ui-radius, 4px); color: var(--text);
  transition: border-color .12s, box-shadow .12s, background-color .12s;
}
.info-card.ic-base input[type="text"] {
  padding-right: 34px;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%233b82f6' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M12 20h9'/><path d='M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'/></svg>");
  background-repeat: no-repeat; background-position: right 11px center;
}
.info-card input[type="text"]:hover, .info-card input[type="number"]:not([readonly]):hover { border-color: #60a5fa; }
.info-card input[type="text"]:focus, .info-card input[type="number"]:not([readonly]):focus {
  outline: none; border-color: #2563eb; background-color: #fff; box-shadow: 0 0 0 3px rgba(37,99,235,.18);
}
.space-card { padding:11px 12px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.space-card-head { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
.space-muted { margin-top:3px; color:var(--text-faint); font-size:11px; line-height:1.35; }
.space-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-top:10px; }
.space-grid > div { padding:7px 6px; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:var(--panel); }
.space-grid span { display:block; color:var(--text-faint); font-size:10.5px; }
.space-grid b { display:block; margin-top:3px; color:var(--text); font-size:13px; }
.space-card-divider { height:1px; background:var(--border-soft); margin:12px 0; }
.space-actual-readonly { margin-top:9px; padding:9px 10px; border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text-dim); font-size:12px; }
.space-input-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-top:9px; }
.space-input-grid label { color:var(--text-faint); font-size:10.5px; }
.space-input-grid input { width:100%; box-sizing:border-box; margin-top:4px; padding:6px 7px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text); font-size:12px; }
.space-compare { margin-top:8px; color:var(--text-faint); font-size:11px; line-height:1.35; }
.space-compare.good { color:var(--ok); }
.space-compare.bad { color:var(--danger); }


/* ===== 节目信息面板·统一风格 =====
   只用一套中性色：白底卡片 + 浅灰标题条 + 灰色图标；蓝色只留给"可操作"（输入框、选中、按钮），
   橙/绿/红只用来表示状态文字，不再给每个区域各涂一种底色；内部去掉层层小方框，用分隔线代替。 */
.info-card, .info-card.ic-base, .info-card.ic-venue, .info-card.ic-space { background: #fff; border: 1px solid #e3e8ef; box-shadow: none; }
.info-card .ic-head, .ic-base .ic-head, .ic-venue .ic-head, .ic-space .ic-head { background: #f1f4f8; color: #1e293b; border-bottom: 1px solid #e3e8ef; }
.info-card .ic-ico, .ic-base .ic-ico, .ic-venue .ic-ico, .ic-space .ic-ico { background: #64748b; box-shadow: none; }
.ic-badge { background: #fff !important; }
/* 概览/空间需求：三列数据，用竖线隔开，不再是三个小方框 */
.base-grid, .space-grid { gap: 0; margin-top: 4px; }
.base-grid :deep(> div), .space-grid > div { background: none; border: 0; border-radius: 0; padding: 2px 10px; border-right: 1px solid #eceff4; }
.base-grid :deep(> div:first-child), .space-grid > div:first-child { padding-left: 0; }
.base-grid :deep(> div:last-child), .space-grid > div:last-child { border-right: 0; }
.base-grid :deep(.bi-ok), .base-grid :deep(.bi-warn) { background: none; border-color: #eceff4; }
.base-grid :deep(.bi-warn) { border-right-color: transparent; }
/* 位号：一行一台，细线分隔，颜色只留一个小圆点（跟轨道/俯视图里的颜色对应） */
:deep(.slotrow) { margin-bottom: 0; padding: 5px 6px 5px 22px; border: 0; border-bottom: 1px solid #eef1f5; border-radius: 0; background: transparent; }
:deep(.slotrow:last-child) { border-bottom: 0; }
:deep(.slotrow .sdot) { left: 6px; top: 50%; bottom: auto; width: 9px; height: 9px; border-radius: 50%; transform: translateY(-50%); }
:deep(.slotrow.active) { background: #eff6ff; border-radius: var(--ui-radius, 4px); border-bottom-color: transparent; }
:deep(.slotrow .slot-model) { background: #fff; }
.ic-sub { border-top-color: #e3e8ef; }
/* 场地列表条目更素：白底细边，选中蓝边 */
.venue-item { background: #fff; }
.venue-item.active { background: #f5f9ff; }

/* ===== 圆角收小：整体更方正 ===== */
.info-card, .info-card.ic-base, .info-card.ic-venue, .info-card.ic-space { border-radius: var(--ui-radius, 4px); }
.info-card input[type="text"], .info-card input[type="number"]:not([readonly]) { border-radius: var(--ui-radius, 4px); }
.ic-ico { border-radius: var(--ui-radius, 4px); }
.ic-badge { border-radius: var(--ui-radius, 4px) !important; }
.venue-seg { border-radius: var(--ui-radius, 4px); }
.venue-item { border-radius: var(--ui-radius, 4px); }
.venue-item .map-bind-thumb { border-radius: var(--ui-radius, 4px); }
.venue-mark { border-radius: var(--ui-radius, 4px); }
.venue-cur { border-radius: var(--ui-radius, 4px); }
.venue-x { border-radius: var(--ui-radius, 4px); }
.fit-notice { border-radius: var(--ui-radius, 4px); }
.size-form input { border-radius: var(--ui-radius, 4px); }
.map-bind-row select { border-radius: var(--ui-radius, 4px); }
:deep(.slotrow.active) { border-radius: var(--ui-radius, 4px); }
:deep(.slotrow .slot-model) { border-radius: var(--ui-radius, 4px); }
:deep(.slotrow .sdot) { border-radius: var(--ui-radius, 4px); }
.ic-badge.ic-auto { display: inline-flex; align-items: center; padding: 2px 9px; font-size: 12px; font-weight: 700; color: #d97706; background: #fff7ed !important; border: 1px solid #fbbf77 !important; border-radius: var(--ui-radius, 4px); cursor: default; }
/* 空间需求：只让三个数值变蓝色突出，卡片和标题条保持和其他栏目一致 */
.space-grid b { font-size: 14px; font-weight: 800; letter-spacing: 0; line-height: 1.3; margin-top: 3px; color: #2563eb; }
.space-grid b em { margin-left: 3px; font-size: 14px; font-style: normal; font-weight: 800; color: inherit; }
/* 场地条目：缩略图 | 名称 / 尺寸+状态标签 / 标注链接 | 右上角 ×，竖向三行排布，不再把按钮挤在一行 */
.venue-item { align-items: flex-start; }
.venue-item .map-bind-thumb { margin-top: 1px; }
.venue-item .venue-x { align-self: flex-start; margin: -2px -2px 0 0; }
.venue-item .venue-name { line-height: 1.4; }
.venue-ok, .venue-bad { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: var(--ui-radius, 4px); font-size: 11px; font-weight: 600; line-height: 1.6; }
.venue-ok { color: #15803d; background: #e8f7ee; }
.venue-bad { color: #b91c1c; background: #fdecec; }
.venue-link { display: block; margin-top: 3px; padding: 0; border: 0; background: none; color: #2563eb; font-size: 12px; font-weight: 600; cursor: pointer; }
.venue-link:hover { text-decoration: underline; }
.ic-head-link { margin-left: auto; padding: 0; border: 0; background: none; color: #2563eb; font-size: 12px; font-weight: 600; cursor: pointer; }
.ic-head-link:hover { text-decoration: underline; }
/* 模拟场地的"长 宽 添加"一行撑满整行：输入框平分剩余宽度，"添加"按钮右边缘和下面列表条目、上面分段条的右边缘对齐 */
.size-form { flex-wrap: nowrap; gap: 8px; }
.size-form label { flex: 1; display: flex; align-items: center; gap: 4px; min-width: 0; }
.size-form input { flex: 1; width: auto; min-width: 0; }
.size-form .btn { flex: none; }
/* 概览三格：标签行（小图标+名称）→ 数值行 → 补充说明行，字号层级统一；执行状态的数值做成小标签，不再抢眼 */
.base-grid :deep(.bi-top) { gap: 4px; }
.base-grid :deep(.bi-top i svg) { width: 12px; height: 12px; }
.base-grid :deep(span) { font-size: 11px; }
.base-grid :deep(b) { margin-top: 4px; font-size: 14px; line-height: 1.25; }
.base-grid :deep(small) { margin-top: 2px; font-size: 10.5px; line-height: 1.3; }
.base-grid :deep(b.tag) { display: inline-block; padding: 1px 7px; border-radius: var(--ui-radius, 4px); font-size: 12px; font-weight: 700; line-height: 1.5; }
.base-grid :deep(.bi-warn b.tag) { color: #c2410c; background: #fff0e0; }
.base-grid :deep(.bi-ok b.tag) { color: #15803d; background: #e8f7ee; }
.base-grid :deep(.bi-muted b.tag) { color: #64748b; background: #eef1f5; }
/* 三个栏目标题的图标统一用醒目的绿色（实心方块 + 白色图标） */
.info-card .ic-ico, .ic-base .ic-ico, .ic-venue .ic-ico, .ic-space .ic-ico { background: #16a34a; box-shadow: 0 1px 2px rgba(22,163,74,.35); }
/* 模拟场地"长 宽 添加"一行：输入框和按钮同高同基线 */
.size-form { align-items: center; }
.size-form input, .size-form .btn { height: 34px; box-sizing: border-box; padding-top: 0; padding-bottom: 0; line-height: 1; margin: 0; }
.size-form .btn { display: inline-flex; align-items: center; justify-content: center; padding-left: 16px; padding-right: 16px; }
.size-form { height: 34px; }
.size-form > * { margin: 0 !important; }
.size-form .btn { min-height: 0; align-self: stretch; height: auto; }
.size-form input { text-align: center; padding-left: 0; padding-right: 0; }
.size-form label { justify-content: center; }
.size-form .btn { text-align: center; }
/* 长/宽输入框和"添加"按钮跟"添加地图"下拉同高（32px），字号也一致 */
.size-form { height: 32px; }
.size-form input, .size-form .btn { height: 32px; font-size: 12.5px; }
.size-form label { font-size: 12.5px; }
/* "长 宽 添加"一行外面加框，跟"添加地图"下拉同样的底色、边框、圆角，里面控件缩到 26px 高 */
.size-form { height: auto; padding: 5px 6px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel-2); box-sizing: border-box; }
.size-form input, .size-form .btn { height: 26px; }
.size-form input { background-color: #fff; }
.sim3d-wrap { position:relative; background:#0a0f1d; border:1px solid #1e293b; box-sizing:border-box; border-radius:var(--ui-radius, 4px); height:var(--pv-h, 300px); overflow:hidden; }
.sim3d-wrap :deep(.pc3d-bar) { position:absolute; top:10px; left:10px; right:10px; display:flex; flex-wrap:wrap; gap:6px 10px; align-items:center; z-index:2; pointer-events:none; }
.sim3d-wrap :deep(.pc3d-bar > *) { pointer-events:auto; }
.sim3d-wrap :deep(.pc3d-bar button) { height:26px; padding:0 11px; font-size:12px; line-height:1; color:#cbd5e1; background:rgba(15,23,42,.78); border:1px solid #334155; border-radius:var(--ui-radius, 4px); cursor:pointer; }
.sim3d-wrap :deep(.pc3d-bar button.on) { color:#fff; background:#2563eb; border-color:#2563eb; }
.sim3d-wrap :deep(.pc3d-bar i) { width:1px; height:16px; background:#334155; margin:0 4px; }
.sim3d-wrap :deep(.pc3d-info) { position:absolute; right:12px; top:12px; font-size:11.5px; color:#94a3b8; z-index:2; pointer-events:none; }
:deep(.track-block .block-rt) { margin-left:4px; padding:0 6px; font-size:11px; font-weight:700; color:#92400e; background:#fde68a; border:1px solid #f59e0b; border-radius:var(--ui-radius, 4px); cursor:pointer; vertical-align:middle; }
.sim3d-wrap.light { background:#eef2f7; border-color:#cbd5e1; }
.sim3d-wrap.light :deep(.pc3d-bar button) { color:#334155; background:rgba(255,255,255,.88); border-color:#cbd5e1; }
.sim3d-wrap.light :deep(.pc3d-bar button.on) { color:#fff; background:#2563eb; border-color:#2563eb; }
.sim3d-wrap.light :deep(.pc3d-bar i) { background:#cbd5e1; }
.sim3d-wrap.light :deep(.pc3d-hint) { color:#64748b; }
.sim3d-wrap.light :deep(.pc3d-info) { color:#475569; }
#stagePreviewSection { position:relative; }
#stagePreviewSection .fig-toggle { position:absolute; top:8px; right:8px; z-index:6; display:flex; border:1px solid #cbd5e1; border-radius:var(--ui-radius, 4px); overflow:hidden; background:#fff; }
#stagePreviewSection .fig-toggle button { padding:3px 9px; font-size:11.5px; color:#475569; background:#fff; border:0; cursor:pointer; }
#stagePreviewSection .fig-toggle button.on { color:#fff; background:#2563eb; }
.fig-contour :deep(.robot-dot:not(.ghost)[data-model="G1"]) { width:24px; height:16px; }
.fig-contour :deep(.robot-dot:not(.ghost)[data-model="R1"]) { width:18px; height:12px; font-size:7px; }
.fig-contour :deep(.robot-dot:not(.ghost)[data-model="H2"]) { width:30px; height:20px; font-size:9px; }
:deep(.robot-dot.rt-raw) { border-style:dashed; border-color:#f59e0b; box-shadow:0 0 0 2px rgba(250,204,21,.65); }
.sim3d-wrap :deep(.pc3d-seg) { display:inline-flex; }
.sim3d-wrap :deep(.pc3d-seg button) { border-radius:0; margin:0 -1px 0 0; }
.sim3d-wrap :deep(.pc3d-seg button:first-child) { border-radius:var(--ui-radius, 4px) 0 0 var(--ui-radius, 4px); }
.sim3d-wrap :deep(.pc3d-seg button:last-child) { border-radius:0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0; margin:0; }
.sim3d-wrap :deep(.pc3d-hint) { position:absolute; right:12px; bottom:98px; font-size:11px; color:#64748b; z-index:2; pointer-events:none; }
.sim3d-wrap :deep(.pc3d-legend) { position:absolute; left:12px; bottom:96px; z-index:2; pointer-events:none; display:flex; align-items:center; gap:6px; padding:3px 10px; font-size:11.5px; color:#e2e8f0; background:rgba(15,23,42,.72); border:1px solid #475569; border-radius:var(--ui-radius, 4px); }
.sim3d-wrap :deep(.pc3d-legend)::before { content:'!'; display:inline-flex; align-items:center; justify-content:center; width:14px; height:14px; border-radius:50%; background:#facc15; color:#1f2937; font-size:10px; font-weight:800; }
.sim3d-wrap.light :deep(.pc3d-legend) { color:#334155; background:rgba(255,255,255,.86); border-color:#cbd5e1; }
.preview-tabbar { gap:16px; padding:0 12px; flex-wrap:nowrap; overflow-x:auto; border-bottom:1px solid var(--border); }
.preview-main { container:program-preview / inline-size; }
.preview-main :deep(.window-head) { min-width:0; }
.preview-main :deep(.window-head .window-actions) { flex:none; }
.preview-main :deep(.window-head)>.preview-tabbar { flex:1; min-width:0; height:100%; padding:0; gap:12px; border:0; background:transparent; overflow-y:hidden; scrollbar-width:none; }
.preview-main :deep(.window-head)>.preview-tabbar::-webkit-scrollbar { display:none; }
@container program-preview (max-width:600px) {
  .preview-main :deep(.window-head .window-actions>button) { flex:none; width:28px; min-width:28px; height:28px; padding:0; font-size:0; }
  .preview-main :deep(.window-actions>button::before) { content:'↗'; font-size:15px; }
  .preview-main :deep(.window-actions>#programLightLinkBtn::before) { content:'💡'; font-size:13px; }
  .preview-main.is-floating :deep(.window-actions>button:last-child::before) { content:'↙'; }
}
:deep(.ptab-item) { display:inline-flex; flex:none; align-items:center; gap:6px; min-height:36px; padding-bottom:0; margin-bottom:0; white-space:nowrap; border-bottom:2px solid transparent; }
:deep(.ptab-item:has(.ptab.active)) { border-bottom-color:var(--accent); }
:deep(.ptab-item .ptab) { padding:0; border-bottom:0; font-size:13px; }
:deep(.ptab-item .ptab.active) { border-bottom:0; }
:deep(.ptab-item .ptab-combo) { margin:0; width:20px; height:20px; padding:0; display:inline-flex; align-items:center; justify-content:center; font-size:13px; background:transparent; border:1px solid transparent; color:#94a3b8; border-radius:var(--ui-radius, 4px); }
:deep(.ptab-item .ptab-combo:hover) { background:var(--panel-2); border-color:var(--border); color:var(--text); }
:deep(.ptab-item .ptab-combo.on) { background:var(--accent, #2563eb); border-color:var(--accent, #2563eb); color:#fff; box-shadow:none; }
:deep(.ptab-item .ptab-close) { margin:0; }
.preview-combo-top.n3 { grid-template-columns:repeat(3, minmax(0, 1fr)); }
/* 逐位预览：高度跟其他预览一样取 --pv-h，并在底部给叠在屏幕上的播放条留出位置，不然格子下半截被盖住 */
#previewGridSection { min-height:var(--pv-h, 300px); box-sizing:border-box; padding-bottom:104px; }
.grid-head { display:flex; align-items:center; justify-content:space-between; gap:10px; }
.fig-toggle3 { display:inline-flex; border:1px solid #cbd5e1; border-radius:var(--ui-radius, 4px); overflow:hidden; background:#fff; }
.fig-toggle3 button { height:24px; padding:0 11px; font-size:12px; color:#475569; background:#fff; border:0; border-right:1px solid #e2e8f0; cursor:pointer; }
.fig-toggle3 button:last-child { border-right:0; }
.fig-toggle3 button.on { color:#fff; background:#2563eb; }
:deep(.previewgrid .pcell) { height:150px; }
:deep(.previewgrid .pcell .plabel) { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
:deep(.previewgrid .pcell .plabel.raw)::before { content:'!'; display:inline-flex; align-items:center; justify-content:center; width:12px; height:12px; margin-right:4px; border-radius:50%; background:#facc15; color:#1f2937; font-size:9px; font-weight:800; vertical-align:middle; }
/* 音乐轨道·全曲选择器（收起时）：标题靠左带音符图标，选区胶囊紧跟其后，展开按钮在最右 */
#fullSongOverviewBlock { padding:8px 14px; }
#fullSongOverviewBlock .lanehead-emphasis { justify-content:flex-start; gap:14px; flex-wrap:nowrap; }
#fullSongOverviewBlock .lanehead-emphasis .track-label { width:auto !important; flex:none; padding:0; margin:0; border:0; background:none; text-align:left; display:inline-flex; align-items:center; gap:7px; font-size:13px; font-weight:700; color:var(--text); }
#fullSongOverviewBlock .lanehead-emphasis .track-label::before { content:'♪'; display:inline-flex; align-items:center; justify-content:center; width:20px; height:20px; border-radius:var(--ui-radius, 4px); background:#e8efff; color:#2563eb; font-size:13px; font-weight:800; }
#fullSongOverviewBlock .lanehead-emphasis .sel-drag { flex:0 1 auto; min-width:0; max-width:calc(100% - 260px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin:0; }
#fullSongOverviewBlock .lanehead-emphasis #toggleMusicEditBtn { margin-left:auto; flex:none; }
/* 音乐卡片：跟舞蹈编排页一致——白底圆角卡片，头部是音符图标 + "音乐" + 灰色说明（当前候选、窗口时长），右侧是展开按钮；拖入胶囊、放进音乐轨、上传音乐在展开区里 */
#fullSongOverviewBlock { background:#fff; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); padding:0; }
#fullSongOverviewBlock .lanehead-emphasis { padding:12px 16px; gap:12px; }
#fullSongOverviewBlock .lanehead-emphasis .track-label { font-size:15px; gap:10px; }
#fullSongOverviewBlock .lanehead-emphasis .track-label::before { content:'♫'; background:none; width:auto; height:auto; color:#2563eb; font-size:20px; font-weight:400; }
#fullSongOverviewBlock .music-meta { display:inline-flex; gap:14px; font-size:12.5px; color:var(--text-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }

#fullSongOverviewBlock .lanehead-emphasis #toggleMusicEditBtn { margin-left:auto; }
#fullSongOverviewBlock #musicEditWrap { margin:0 !important; padding:14px 16px 16px; border-top:1px solid var(--border-soft); }
/* ===== 指令轨道视觉（除队形变换那一行）：横向图标工具条、时间标尺带图标、左侧色条标签、浅色渐变片段 ===== */
.program-timeline-wrap { display:flex; flex-direction:column; padding-top:0; border-radius:var(--ui-radius, 4px); background:#fff; }
.program-track-tools { order:-1; position:relative !important; left:auto !important; top:auto !important; height:auto !important; width:auto; flex-direction:row; flex-wrap:wrap; justify-content:flex-start; gap:8px; padding:10px 12px; border:0; border-bottom:1px solid var(--border); border-radius:var(--ui-radius, 4px) var(--ui-radius, 4px) 0 0; background:#fafbfc; }
.program-track-tool { display:inline-flex; align-items:center; justify-content:center; gap:5px; flex:none; width:auto; height:30px; max-height:none; padding:0 8px; white-space:nowrap; font-size:12px; border-radius:var(--ui-radius, 4px); background:#fff; border:1px solid #dfe4ed; color:#536074; }
.program-track-tool:disabled { opacity:.4; cursor:not-allowed; }
.program-track-tool.on { color:#2563eb; border-color:#93b4f5; background:#eff6ff; }
.program-split-controls { display:inline-flex; align-items:center; flex:none; }
.program-split-controls label { position:relative; display:inline-flex; align-items:center; }
.program-split-controls label > :deep(svg) { position:absolute; left:6px; color:#536074; pointer-events:none; }
.program-split-controls select { height:30px; padding:0 5px 0 24px; border:1px solid #dfe4ed; border-radius:var(--ui-radius, 4px) 0 0 var(--ui-radius, 4px); background:#f5f7fb; color:#536074; font-size:12px; }
.program-split-controls .program-track-tool { margin-left:-1px; border-radius:0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0; }
:deep(.track-block.tool-selected), :deep(.a-clip.tool-selected) { outline:2px solid #f59e0b; outline-offset:-2px; z-index:3; }
.program-track-tool:hover { border-color:#94a3b8; color:#0f172a; }
.program-track-tool[title="节拍参考"], .program-track-tool[title="删除片段"] { background:#fde8e8; border-color:#fbd0d0; color:#e05a5a; }
.program-track-tool + .program-track-tool[title="复制片段"] { margin-left:0; }
#programTimelineWrap :deep(.track-row:not(#cueMarkerRowWrap) .track-label) { padding:0 12px 0 16px; background:#fafbfc; border-left:4px solid var(--lc, transparent); gap:8px; }
#programTimelineWrap :deep(.track-label.ruler-label) { --lc:transparent; min-height:34px; height:34px; box-sizing:border-box; }
#programTimelineWrap :deep(.track-row:has(> .ruler-lane)) { min-height:34px; }
#programTimelineWrap :deep(.track-label.ruler-label)::before { content:''; width:16px; height:16px; background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='1.8' stroke-linecap='round'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3Cpath d='M12 7v5l3 2'/%3E%3C/svg%3E") center/contain no-repeat; }
#programTimelineWrap :deep(.track-label.ruler-label)::after { content:'时间'; font-size:13px; font-weight:700; color:#334155; }
/* 上面的设置轨道（灯光 / 音乐 / 队形）共用一个灰蓝色条；彩色只留给下面的机器人，一种颜色对应一台 */
#programTimelineWrap :deep(#programMusicRow .track-label) { --lc:#7c8aa5; }
#programTimelineWrap :deep(#lightRowWrap .track-label) { --lc:#7c8aa5; }
#programTimelineWrap :deep(.track-label.a2-label) { --lc:#94a3b8; }
#programTimelineWrap :deep(.track-label .robot-color-dot) { display:none; }
#programTimelineWrap :deep(.track-label.robot-label) { font-size:14px; font-weight:800; color:#1f2937; }
#programTimelineWrap :deep(.track-label .rl-ico) { flex:none; }
#programTimelineWrap :deep(#programMusicRow .track-label span), #programTimelineWrap :deep(#lightRowWrap .track-label span) { font-size:13px; font-weight:800; color:#1f2937; }
/* 音乐轨的占位：灰色虚线框，不用蓝色 */
#programTimelineWrap :deep(#programMusicRow .music-drop-hint), #programTimelineWrap :deep(.a-drop-empty) { color:var(--text-faint); border-color:#d3d9e3; background:#fafbfc; }
/* 舞蹈片段：按机器人颜色的浅色渐变 + 左侧色边，深色字 */
#trackRows :deep(.track-block[data-role="dance"]) { background:linear-gradient(90deg, color-mix(in srgb, var(--rc) 24%, #fff), color-mix(in srgb, var(--rc) 9%, #fff)); color:#1f2937; border-left:3px solid var(--rc); border-radius:var(--ui-radius, 4px); box-shadow:none; font-weight:800; }
#trackRows :deep(.track-block[data-role="dance"] .blockdur) { color:#475569; }
#trackRows :deep(.track-block[data-role="dance"] .blk-no) { font-weight:800; margin-right:2px; }
#trackRows :deep(.track-block[data-role="dance"] .blockdel) { background:rgba(255,255,255,.85); }
#programTimelineWrap :deep(.a-empty-zone) { color:var(--text-faint); border:1px dashed #d3d9e3; background:#fafbfc; border-radius:var(--ui-radius, 4px); }
#programTimelineWrap :deep(.a-empty-zone .aez-plus) { display:none; }
/* 队形变换：左侧色条跟灯光、音乐同一个灰蓝色 */
#programTimelineWrap :deep(#cueMarkerRowWrap .track-label) { border-left:4px solid #7c8aa5; }
/* 轨道左侧：小锁 + 眼睛，上下排列 */
#programTimelineWrap :deep(.track-label .rl-tools) { display:inline-flex; flex-direction:column; align-items:center; gap:4px; flex:none; }
#programTimelineWrap :deep(.rl-btn) { display:inline-flex; align-items:center; justify-content:center; width:20px; height:18px; padding:0; border:0; background:none; cursor:pointer; color:#94a3b8; border-radius:var(--ui-radius, 4px); }
#programTimelineWrap :deep(.rl-btn:hover) { background:#eef2f7; }
#programTimelineWrap :deep(.rl-lock.on) { color:#1f2937; }
#programTimelineWrap :deep(.rl-eye) { color:#2563eb; }
#programTimelineWrap :deep(.rl-eye.off) { color:#94a3b8; }
#trackRows :deep(.track-row.locked .track-block) { pointer-events:none; opacity:.75; }
#trackRows :deep(.track-lane.dance-drop-valid) { box-shadow:inset 0 0 0 2px #75a5ef; }
#trackRows :deep(.track-lane.dance-drop-invalid) { box-shadow:inset 0 0 0 2px #e99aa6; }
#trackRows :deep(.track-block[data-role="dance"]) { touch-action:none; }
/* 工具条挪到顶部后，播放头的小圆点和时间气泡原来悬在标尺上方，会被工具条盖住——改成落在标尺里面 */
.program-playhead-overlay { z-index:14; }
.program-playhead-handle { top:27px; }
.program-playhead-tc { margin-bottom:4px; }
/* 队形变换的标签：布局保持原样（加号/播放竖排在左、开场卡片在右），只把标题的字体和左边距调成跟音乐轨道/灯光一致 */
#programTimelineWrap :deep(#cueMarkerRowWrap .track-label.cue-marker-label) { padding:8px 12px 8px 16px; gap:7px; background:#fafbfc; }
#programTimelineWrap :deep(#cueMarkerRowWrap .cue-label-title) { font-size:13px; font-weight:800; color:#1f2937; }
#programTimelineWrap :deep(#cueMarkerRowWrap .cue-label-body) { width:52px; }
/* 音乐轨道 / 队形变换 / 灯光 三行：车道底色统一成白底 + 同一套浅色竖线，不再一行灰一行白；空状态统一成同样的灰色虚线框 */
#programTimelineWrap :deep(#cueMarkerRow), #programTimelineWrap :deep(#lightRow) { background-color:#fff; align-self:stretch; }
#programTimelineWrap :deep(#cueMarkerRow) { height:auto; min-height:64px; }
#programTimelineWrap :deep(#cueMarkerRow.is-empty) { min-height:44px; }
#programTimelineWrap :deep(#lightRow) { height:auto; min-height:34px; }
#programTimelineWrap :deep(.a-empty-zone), #programTimelineWrap :deep(.cue-marker-empty), #programTimelineWrap :deep(.light-empty-hint) {
  position:absolute; inset:6px 8px; left:8px; top:6px; transform:none; display:flex; align-items:center; padding:0 14px; box-sizing:border-box;
  font-size:12.5px; color:var(--text-faint); white-space:nowrap; overflow:hidden; pointer-events:none;
  border:1px dashed #d3d9e3; border-radius:var(--ui-radius, 4px); background:#fafbfc;
}
/* 机器人轨道行距收紧：每行 40px（块 32px + 上下各 4px） */
#trackRows :deep(.track-row) { min-height:40px; }
#trackRows :deep(.track-lane) { height:40px; }
#trackRows :deep(.track-label) { min-height:40px; }
#trackRows :deep(.track-block) { top:4px !important; }
#trackRows :deep(.track-block.empty) { top:3px !important; }
#trackRows :deep(.track-label .rl-tools) { gap:1px; }
#trackRows :deep(.rl-btn) { height:16px; width:20px; }
#trackRows :deep(.rl-btn svg) { width:14px; height:14px; }
/* 仿真预览工具条：合成一条胶囊，组与组之间用细竖线隔开；选中/开启用淡蓝底，不再每个按钮各有边框 */
.sim3d-wrap :deep(.pc3d-bar) { right:auto; max-width:calc(100% - 20px); gap:4px 0; padding:3px; border:1px solid rgba(100,116,139,.45); border-radius:var(--ui-radius, 4px); background:rgba(15,23,42,.74); backdrop-filter:blur(4px); }
.sim3d-wrap :deep(.pc3d-bar .pc3d-seg) { display:inline-flex; gap:2px; padding:0 4px; border-right:1px solid rgba(148,163,184,.35); }
.sim3d-wrap :deep(.pc3d-bar .pc3d-seg:last-child) { border-right:0; }
.sim3d-wrap :deep(.pc3d-bar button) { height:24px; padding:0 10px; margin:0; border:0; border-radius:var(--ui-radius, 4px); background:transparent; color:#cbd5e1; font-size:12px; display:inline-flex; align-items:center; gap:4px; }
.sim3d-wrap :deep(.pc3d-bar button:hover) { background:rgba(148,163,184,.2); color:#fff; }
.sim3d-wrap :deep(.pc3d-bar button.on) { background:rgba(59,130,246,.45); color:#fff; font-weight:700; }
.sim3d-wrap.light :deep(.pc3d-bar) { background:rgba(255,255,255,.92); border-color:#cbd5e1; }
.sim3d-wrap.light :deep(.pc3d-bar .pc3d-seg) { border-right-color:#e2e8f0; }
.sim3d-wrap.light :deep(.pc3d-bar button) { background:transparent; color:#475569; border:0; }
.sim3d-wrap.light :deep(.pc3d-bar button:hover) { background:#eef2f7; color:#0f172a; }
.sim3d-wrap.light :deep(.pc3d-bar button.on) { background:#dbe7ff; color:#1d4ed8; font-weight:700; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab) { align-self:center; font-style:normal; font-size:11.5px; color:#94a3b8; padding:0 6px 0 4px; white-space:nowrap; }
.sim3d-wrap.light :deep(.pc3d-bar .pc3d-lab) { color:#64748b; }
/* 工具条改成两行两列：形象 | 视角 / 背景 | 显示，每组前面写清楚名称；窗口很窄时变成一列 */
.sim3d-wrap :deep(.pc3d-bar) { display:grid; grid-template-columns:auto auto; gap:3px 16px; width:fit-content; padding:6px 10px; border-radius:var(--ui-radius, 4px); }
.sim3d-wrap :deep(.pc3d-bar.narrow) { grid-template-columns:auto; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-seg) { padding:0; border-right:0; gap:2px; align-items:center; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab) { min-width:30px; padding:0 4px 0 0; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab) { display:inline-flex; align-items:center; gap:5px; min-width:52px; }
/* 工具条按"对象 / 视角 / 图层 / 环境"分成四个独立的小胶囊，各自的控件类型也不同：单选组（形象、视角、环境）是分段按钮，图层是带勾选框的开关 */
.sim3d-wrap :deep(.pc3d-bar), .sim3d-wrap.light :deep(.pc3d-bar) { display:flex; flex-wrap:wrap; gap:6px 8px; width:auto; padding:0; border:0; background:transparent; backdrop-filter:none; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-seg) { display:inline-flex; align-items:center; gap:2px; padding:3px 4px 3px 8px; border:1px solid rgba(100,116,139,.45); border-radius:var(--ui-radius, 4px); background:rgba(15,23,42,.74); backdrop-filter:blur(4px); }
.sim3d-wrap.light :deep(.pc3d-bar .pc3d-seg) { background:rgba(255,255,255,.92); border-color:#cbd5e1; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab) { min-width:0; padding:0 6px 0 0; }
.sim3d-wrap :deep(.pc3d-layers button) { gap:6px; }
.sim3d-wrap :deep(.pc3d-layers .chk) { width:13px; height:13px; border:1.5px solid #94a3b8; border-radius:var(--ui-radius, 4px); display:inline-block; position:relative; flex:none; }
.sim3d-wrap :deep(.pc3d-layers button.on .chk) { background:#3b82f6; border-color:#3b82f6; }
.sim3d-wrap :deep(.pc3d-layers button.on .chk)::after { content:''; position:absolute; left:3px; top:0; width:3px; height:7px; border:solid #fff; border-width:0 1.6px 1.6px 0; transform:rotate(45deg); }
.sim3d-wrap :deep(.pc3d-layers button.on) { background:transparent; font-weight:600; }
.sim3d-wrap.light :deep(.pc3d-layers button.on) { background:transparent; color:#1d4ed8; }
/* 小标题和选项区分：标题更小、更淡，后面跟一条竖线；选项更亮，选中项有底色 */
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab) { font-size:11px; color:#7b8798; gap:4px; padding:0 8px 0 0; margin-right:4px; border-right:1px solid rgba(148,163,184,.35); height:16px; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab svg) { width:12px; height:12px; opacity:.85; }
.sim3d-wrap :deep(.pc3d-bar button) { font-size:12.5px; color:#e2e8f0; }
.sim3d-wrap.light :deep(.pc3d-bar .pc3d-lab) { color:#8a94a6; border-right-color:#dbe1ea; }
.sim3d-wrap.light :deep(.pc3d-bar button) { color:#1f2937; }
/* 小标题用黄色，和白/蓝色的选项区分开 */
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab) { color:#fbbf24; font-weight:600; border-right-color:rgba(251,191,36,.35); }
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab svg) { opacity:1; }
.sim3d-wrap.light :deep(.pc3d-bar .pc3d-lab) { color:#b45309; border-right-color:rgba(180,83,9,.25); }
/* 小标题换成青绿色（深色背景下亮青，浅色背景下深青），其余保持之前的样子 */
.sim3d-wrap :deep(.pc3d-bar .pc3d-hide) { display:none !important; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab) { color:#5eead4; border-right-color:rgba(94,234,212,.35); }
.sim3d-wrap.light :deep(.pc3d-bar .pc3d-lab) { color:#0f766e; border-right-color:rgba(15,118,110,.28); }
/* 字体统一：标题和选项都是 12.5px，字重一致（选中只靠底色区分，不再加粗变宽） */
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab), .sim3d-wrap :deep(.pc3d-bar button) { font-size:12.5px; line-height:1; font-family:inherit; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab) { font-weight:600; }
.sim3d-wrap :deep(.pc3d-bar button), .sim3d-wrap :deep(.pc3d-bar button.on), .sim3d-wrap.light :deep(.pc3d-bar button.on), .sim3d-wrap :deep(.pc3d-layers button.on) { font-weight:500; }
/* 提示类信息统一靠右：右下角自上而下是"未重定向"图例、操作提示 */
.sim3d-wrap :deep(.pc3d-legend) { left:auto; right:12px; bottom:122px; }
.sim3d-wrap :deep(.pc3d-hint) { right:12px; bottom:98px; }
/* 右上角提示：统一的胶囊样式，从右上角自上而下排 */
.sim3d-wrap :deep(.pc3d-tips) { position:absolute; top:10px; right:10px; z-index:2; display:flex; flex-direction:column; align-items:flex-end; gap:6px; pointer-events:none; }
.sim3d-wrap :deep(.pc3d-tip), .sim3d-wrap :deep(.pc3d-info), .sim3d-wrap :deep(.pc3d-legend), .sim3d-wrap :deep(.pc3d-hint) {
  position:static; display:inline-flex; align-items:center; gap:7px; height:26px; padding:0 11px 0 8px; box-sizing:border-box; white-space:nowrap;
  font-size:12px; line-height:1; color:#e2e8f0; background:rgba(15,23,42,.74); border:1px solid rgba(100,116,139,.45); border-radius:var(--ui-radius, 4px); backdrop-filter:blur(4px);
}
.sim3d-wrap :deep(.pc3d-tip)::before { content:'i'; flex:none; display:inline-flex; align-items:center; justify-content:center; width:14px; height:14px; border-radius:50%; background:#3b82f6; color:#fff; font-size:10px; font-weight:800; }
.sim3d-wrap :deep(.pc3d-legend)::before { content:'!'; background:#facc15; color:#1f2937; }
.sim3d-wrap :deep(.pc3d-hint)::before { content:'?'; background:#64748b; }
.sim3d-wrap.light :deep(.pc3d-tip) { color:#334155; background:rgba(255,255,255,.92); border-color:#cbd5e1; }
/* 提示胶囊：不要前面的图标，最右边放一个小圆点，颜色表示类型（蓝=信息，黄=需注意，灰=操作提示） */
.sim3d-wrap :deep(.pc3d-tip), .sim3d-wrap :deep(.pc3d-info), .sim3d-wrap :deep(.pc3d-legend), .sim3d-wrap :deep(.pc3d-hint) { padding:0 10px 0 12px; gap:9px; }
.sim3d-wrap :deep(.pc3d-tip)::before { display:none; }
.sim3d-wrap :deep(.pc3d-tip)::after { content:''; flex:none; width:7px; height:7px; border-radius:50%; background:#3b82f6; box-shadow:0 0 0 3px rgba(59,130,246,.2); }
.sim3d-wrap :deep(.pc3d-legend)::after { background:#facc15; box-shadow:0 0 0 3px rgba(250,204,21,.22); }
.sim3d-wrap :deep(.pc3d-hint)::after { background:#94a3b8; box-shadow:0 0 0 3px rgba(148,163,184,.2); }
/* 提示不要底色和边框：纯文字 + 最右边的小圆点，靠文字阴影保证压在画面上也看得清 */
.sim3d-wrap :deep(.pc3d-tip), .sim3d-wrap :deep(.pc3d-info), .sim3d-wrap :deep(.pc3d-legend), .sim3d-wrap :deep(.pc3d-hint),
.sim3d-wrap.light :deep(.pc3d-tip), .sim3d-wrap.light :deep(.pc3d-legend), .sim3d-wrap.light :deep(.pc3d-hint) { background:none; border:0; backdrop-filter:none; padding:0; height:auto; text-shadow:0 1px 3px rgba(2,6,23,.85), 0 0 8px rgba(2,6,23,.55); }
.sim3d-wrap.light :deep(.pc3d-tip), .sim3d-wrap.light :deep(.pc3d-legend), .sim3d-wrap.light :deep(.pc3d-hint) { color:#334155; text-shadow:0 1px 2px rgba(255,255,255,.9), 0 0 6px rgba(255,255,255,.7); }
/* 比较重要的提示（未重定向）：字和圆点都标红 */
.sim3d-wrap :deep(.pc3d-legend) { color:#f87171; font-weight:600; }
.sim3d-wrap :deep(.pc3d-legend)::after { background:#ef4444; box-shadow:0 0 0 3px rgba(239,68,68,.22); }
.sim3d-wrap.light :deep(.pc3d-legend) { color:#dc2626; }
/* 预览屏幕的外框：画在播放条上面一层，底部的边框不再被白色渐变盖住 */
.preview-screen::after { content:''; position:absolute; inset:0; border:1px solid #bcc6d4; border-radius:var(--ui-radius, 4px); pointer-events:none; z-index:8; }
/* 预览控制分为两层，灰色框线不抢画面和选中态。 */
:deep(.preview-window .window-head) { border-bottom:1px solid #e5e7eb; }
.preview-window .window-content .preview-tabbar { background:#fafafa; padding-top:0; padding-bottom:0; }
.sim3d-wrap :deep(.pc3d-bar), .sim3d-wrap.light :deep(.pc3d-bar) { gap:0 8px; padding:5px 7px; border:1px solid #555960; border-radius:var(--ui-radius, 4px); background:rgba(32,34,39,.9); }
.sim3d-wrap :deep(.pc3d-bar .pc3d-seg), .sim3d-wrap.light :deep(.pc3d-bar .pc3d-seg) { border:0; border-radius:var(--ui-radius, 4px); background:transparent; backdrop-filter:none; padding:3px 2px; }
.sim3d-wrap :deep(.pc3d-bar .pc3d-layers) { flex-basis:100%; margin-top:5px; padding-top:7px; border-top:1px solid #555960; border-radius:0; }
.sim3d-wrap :deep(.pc3d-bar button) { border-radius:var(--ui-radius, 4px); }
.sim3d-wrap :deep(.pc3d-bar .pc3d-lab) { color:#b8bbc2; border-right-color:#555960; }
.sim3d-wrap.light :deep(.pc3d-bar) { background:rgba(250,250,250,.95); border-color:#d1d5db; }
.sim3d-wrap.light :deep(.pc3d-bar .pc3d-layers) { border-top-color:#d1d5db; }
.sim3d-wrap.light :deep(.pc3d-bar .pc3d-lab) { color:#6b7280; border-right-color:#d1d5db; }
/* 逐位预览的格子：浅色背景 */
:deep(.previewgrid .pcell) { background:#eef2f7; border:1px solid #d5dce6; box-sizing:border-box; }
:deep(.previewgrid .pcell .plabel) { color:#475569; background:rgba(255,255,255,.82); }
/* 逐位预览的形象开关：和仿真预览工具条里的"形象"胶囊一样的样式，也放在左上角 */
#previewGridSection .grid-head { justify-content:flex-start; gap:14px; padding:10px 0 0 10px; }
.fig-pill { display:inline-flex; align-items:center; gap:2px; height:32px; box-sizing:border-box; padding:0 4px 0 8px; border:1px solid #cbd5e1; border-radius:var(--ui-radius, 4px); background:rgba(255,255,255,.92); }
.fig-pill .fp-lab { display:inline-flex; align-items:center; gap:4px; height:16px; padding:0 8px 0 0; margin-right:4px; border-right:1px solid rgba(15,118,110,.28); font-style:normal; font-size:12.5px; font-weight:600; color:#0f766e; white-space:nowrap; }
.fig-pill button { height:24px; padding:0 11px; border:0; border-radius:var(--ui-radius, 4px); background:transparent; color:#1f2937; font-size:12.5px; font-weight:500; line-height:1; cursor:pointer; }
.fig-pill button:hover { background:#eef2f7; }
.fig-pill button.on { background:#dbe7ff; color:#1d4ed8; }
#previewGridSection .previewgrid { padding:0 10px; margin-top:12px !important; }
/* 位号右边写机型 */
#trackRows :deep(.track-label .rl-model) { font-size:11px; font-weight:500; color:#64748b; white-space:nowrap; margin-left:2px; }
#trackRows :deep(.track-label .rl-name) { display:inline-flex; flex-direction:column; gap:2px; line-height:1.1; min-width:0; }
#trackRows :deep(.track-label .rl-no) { white-space:nowrap; }
#trackRows :deep(.track-label .rl-model) { margin-left:0; font-size:10.5px; }
/* 位号右边：机型小标签（G1 / R1 / H2），一行排开 */
#trackRows :deep(.track-label.robot-label) { padding:0 6px 0 12px; gap:6px; }
#trackRows :deep(.track-label .rl-model) { display:inline-flex; align-items:center; justify-content:center; min-width:26px; height:18px; padding:0 5px; margin:0; border-radius:var(--ui-radius, 4px); background:#0ea5e9; color:#fff; font-size:11px; font-weight:800; letter-spacing:.2px; }
#trackRows :deep(.track-label .rl-model[data-model="R1"]) { background:#14b8a6; }
#trackRows :deep(.track-label .rl-model[data-model="H2"]) { background:#8b5cf6; }
/* 未重定向提示：荧光红 */
.sim3d-wrap :deep(.pc3d-legend), .sim3d-wrap.light :deep(.pc3d-legend) { color:#ff3b5c; font-weight:700; text-shadow:0 0 8px rgba(255,31,75,.55), 0 1px 3px rgba(2,6,23,.8); }
.sim3d-wrap :deep(.pc3d-legend)::after { background:#ff1f4b; box-shadow:0 0 0 3px rgba(255,31,75,.28), 0 0 10px 2px rgba(255,31,75,.75); }
.sim3d-wrap.light :deep(.pc3d-legend) { color:#e11d48; text-shadow:0 1px 2px rgba(255,255,255,.9); }
/* 队形变换：每个队形生效的区间铺一条淡色底带（放在图钉后面），轨道不再空白 */
#programTimelineWrap :deep(.cue-band) { position:absolute; top:6px; bottom:6px; border-radius:var(--ui-radius, 4px); background:rgba(var(--bc),.10); border-left:3px solid rgba(var(--bc),.85); pointer-events:none; overflow:hidden; display:flex; align-items:center; box-sizing:border-box; z-index:0; }
#programTimelineWrap :deep(.cue-band-name) { font-size:12px; font-weight:700; color:rgb(var(--bc)); filter:brightness(.72); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
#programTimelineWrap :deep(.cue-mark) { z-index:1; }
/* 模拟场地：弹窗里 1 米网格默认不显示，点“显示网格”才出现；长、宽尺寸标在对应的边上（上边标长、左边标宽） */
:deep(#modalVenueShapeStage.sim) { background-image:none; }
:deep(.zone-zoom .dim-mark) { position:absolute; display:flex; align-items:center; gap:6px; pointer-events:none; z-index:4; color:#2563eb; font-size:12px; font-weight:800; }
:deep(.zone-zoom .dim-mark i) { flex:1; position:relative; }
:deep(.zone-zoom .dim-mark b) { background:#fff; padding:0 7px; border-radius:var(--ui-radius, 4px); line-height:18px; box-shadow:0 0 0 1px rgba(37,99,235,.25); }
:deep(.zone-zoom .dim-len) { height:18px; margin-top:6px; }
:deep(.zone-zoom .dim-len i) { border-top:1.5px solid #2563eb; height:0; }
:deep(.zone-zoom .dim-len i::before) { content:''; position:absolute; top:-5px; height:9px; border-left:1.5px solid #2563eb; }
:deep(.zone-zoom .dim-len i:first-child::before) { left:0; }
:deep(.zone-zoom .dim-len i:last-child::before) { right:0; }
:deep(.zone-zoom .dim-wid) { flex-direction:column; width:18px; margin-left:-24px; }
:deep(.zone-zoom .dim-mark b) { white-space:nowrap; flex:none; }
:deep(.zone-zoom .dim-wid i) { border-left:1.5px solid #2563eb; width:0; }
:deep(.zone-zoom .dim-wid i::before) { content:''; position:absolute; left:-5px; width:9px; border-top:1.5px solid #2563eb; }
:deep(.zone-zoom .dim-wid i:first-child::before) { top:0; }
:deep(.zone-zoom .dim-wid i:last-child::before) { bottom:0; }
/* 模拟场地网格：只在黄色场地内画，1 米线和 0.5 米线同一浅色、各自可选，默认都不显示 */
:deep(#modalVenueShapeStage.sim[data-g1="1"]) {
  background-image: linear-gradient(rgba(160,100,10,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(160,100,10,.15) 1px, transparent 1px);
  background-size: var(--gx, 10%) var(--gy, 10%);
}
:deep(#modalVenueShapeStage.sim[data-g05="1"]) {
  background-image: linear-gradient(rgba(160,100,10,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(160,100,10,.15) 1px, transparent 1px);
  background-size: calc(var(--gx, 10%) / 2) calc(var(--gy, 10%) / 2);
}
:deep(#modalVenueShapeStage.sim[data-g1="1"][data-g05="1"]) {
  background-image:
    linear-gradient(rgba(160,100,10,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(160,100,10,.15) 1px, transparent 1px),
    linear-gradient(rgba(160,100,10,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(160,100,10,.15) 1px, transparent 1px);
  background-size: var(--gx, 10%) var(--gy, 10%), var(--gx, 10%) var(--gy, 10%), calc(var(--gx, 10%) / 2) calc(var(--gy, 10%) / 2), calc(var(--gx, 10%) / 2) calc(var(--gy, 10%) / 2);
}
/* 队形模板：放在地图左下角，跟右下角的缩放/网格按钮同一排 */
.map-tpl-controls { position:absolute; left:12px; bottom:10px; z-index:5; display:flex; align-items:center; gap:6px; }
.map-tpl-controls select { width:150px; flex:none; height:30px; padding:0 26px 0 10px; border:1px solid var(--border-soft); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text); font-size:12px; font-weight:600; }
/* 走位碰撞提示 */
/* 真实地图网格：只在表演区里画，1 米线、0.5 米线同一浅色各自可选 */
:deep(.zone-grid) { position:absolute; pointer-events:none; z-index:2; background-position:0 0; }
:deep(.zone-grid[data-g1="1"]) {
  background-image: linear-gradient(rgba(160,100,10,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(160,100,10,.15) 1px, transparent 1px);
  background-size: var(--gx, 10%) var(--gy, 10%);
}
:deep(.zone-grid[data-g05="1"]) {
  background-image: linear-gradient(rgba(160,100,10,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(160,100,10,.15) 1px, transparent 1px);
  background-size: calc(var(--gx, 10%) / 2) calc(var(--gy, 10%) / 2);
}
:deep(.zone-grid[data-g1="1"][data-g05="1"]) {
  background-image:
    linear-gradient(rgba(160,100,10,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(160,100,10,.15) 1px, transparent 1px),
    linear-gradient(rgba(160,100,10,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(160,100,10,.15) 1px, transparent 1px);
  background-size: var(--gx, 10%) var(--gy, 10%), var(--gx, 10%) var(--gy, 10%), calc(var(--gx, 10%) / 2) calc(var(--gy, 10%) / 2), calc(var(--gx, 10%) / 2) calc(var(--gy, 10%) / 2);
}
:deep(.traj-edit-svg) { z-index:1; } /* 轨迹压在点位图层下面，终点的圆点不被线盖住 */
:deep(.play-trail-svg) { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:1; overflow:visible; }
:deep(.cue-timeline-paths) { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:1; overflow:visible; }
:deep(.playing-trails .cue-path-svg path.path-seg-line), :deep(.playing-trails .traj-edit-svg polyline) { opacity:.38; stroke-opacity:1; }

/* ---- 灯光轨：分组泳道、段落可视化、简单编排 ---- */
:deep(.light-mode-switch) { display:inline-flex; border:1px solid var(--line, #e5e7eb); border-radius:var(--ui-radius, 4px); overflow:hidden; }
:deep(.light-mode-switch button) { border:0; background:#fff; padding:1px 7px; font-size:11px; color:var(--text-faint, #6b7280); cursor:pointer; }
:deep(.light-mode-switch button.on) { background:var(--accent, #1d6bff); color:#fff; font-weight:700; }
:deep(.light-head-lane) { min-height:30px !important; display:flex; align-items:center; }
:deep(.light-head-bar) { position:sticky; left:0; display:flex; align-items:center; gap:8px; height:30px; padding:0 8px; white-space:nowrap; font-size:11.5px; color:var(--text-faint, #6b7280); }
:deep(.light-head-select) { font-size:11.5px; height:24px; padding:0 6px; border:1px dashed var(--line, #cbd5e1); border-radius:var(--ui-radius, 4px); background:#fff; }
:deep(.light-head-btn) { height:24px; padding:0 8px; font-size:11.5px; border:1px solid var(--line, #cbd5e1); border-radius:var(--ui-radius, 4px); background:#fff; cursor:pointer; }
:deep(.light-head-btn:hover) { border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); }
:deep(.light-plan-chip b) { color:var(--text, #111827); }
/* 自动模式的灯光标签：跟音乐标签同一套——第一行「灯光 ··· 自动|手动」，第二行方案按钮；左侧同一条灰蓝色条 */
:deep(.light-auto-top) { display:flex; align-items:center; justify-content:space-between; gap:4px; width:100%; }
:deep(.light-lane-row.auto .light-lane-name) { font-size:13px; font-weight:800; color:#1f2937; }
:deep(.light-lane-row.auto .light-plan-btn) { height:20px; padding:0 6px; font-size:10.5px; }
:deep(.light-mode-switch button) { white-space:nowrap; }
:deep(.light-lane-row.auto .light-mode-switch button) { padding:1px 4px; font-size:10px; }
#programTimelineWrap :deep(.light-lane-row .track-label) { --lc:#7c8aa5; }
:deep(.light-plan-btn) { position:relative; display:inline-flex; align-items:center; gap:4px; max-width:100%; height:22px; padding:0 8px; border:1px solid var(--line, #d6dbe4); border-radius:var(--ui-radius, 4px); background:#fff; font-size:11.5px; font-weight:600; color:var(--text-dim, #475569); cursor:pointer; }
:deep(.light-plan-btn i) { font-style:normal; font-size:10px; color:var(--text-faint, #94a3b8); }
:deep(.light-plan-btn:hover) { border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); }
:deep(.light-plan-btn.stale) { border-color:#f59e0b; background:#fff8e6; color:#b45309; }
:deep(.light-cue-tuned) { position:relative; flex-shrink:0; margin-left:2px; font-size:10.5px; color:#92400e; pointer-events:none; }
.seg-head { align-items:flex-start; }
.seg-where { margin:4px 0 0; font-size:13px; color:var(--text-dim); }
.seg-basis { margin:4px 0 0; font-size:12px; line-height:1.5; color:var(--text-faint); }
.seg-panel { margin-top:14px; padding:4px 14px; border:1px solid var(--border-soft, #eef1f5); border-radius:var(--ui-radius, 4px); background:var(--panel-2, #f8f9fc); }
.seg-panel .seg-line { margin:0; padding:9px 0; border-bottom:1px solid var(--border-soft, #eef1f5); }
.seg-panel .seg-line:last-child { border-bottom:0; }
.seg-panel .seg-chips { display:flex; flex-wrap:wrap; gap:6px; }
.lm-multicolor .seg-chips { display:flex; flex-wrap:wrap; gap:6px; }
.lm-multicolor .seg-chips button, .seg-panel .seg-chips button, .seg-color-add { display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 11px; border:1px solid #dce2eb; border-radius:var(--ui-radius, 4px); background:#fff; font-size:12px; color:#334155; cursor:pointer; }
.lm-multicolor .seg-chips button.active, .seg-panel .seg-chips button.active { border-color:var(--accent, #1d6bff); background:var(--accent-soft, #eaf1ff); color:var(--accent, #1d6bff); font-weight:600; }
.seg-colors button { padding-left:5px !important; }
.seg-colors button i { width:16px; height:16px; border-radius:50%; background:var(--c); box-shadow:inset 0 0 0 1px rgba(15,23,42,.15); }
.seg-color-add { position:relative; color:var(--accent, #1d6bff); border-style:dashed; }
.seg-color-add input { position:absolute; inset:0; opacity:0; cursor:pointer; }
.seg-line-tip { margin-left:auto; font-size:11px; color:var(--text-faint); white-space:nowrap; }
.seg-choice-more { display:flex; align-items:center; gap:10px; margin-top:12px; padding-top:10px; border-top:1px solid var(--border-soft, #eef1f5); }
.seg-choice-more span { font-size:11.5px; line-height:1.45; color:var(--text-faint); }
:deep(.light-plan-btn b) { width:7px; height:7px; border-radius:50%; background:#f59e0b; }
:deep(.light-lane-row.auto .light-lane) { height:50px; }
:deep(.light-head-btn.stale) { border-color:#f59e0b; background:#fff8e6; color:#b45309; font-weight:700; }
:deep(.light-head-hint.warn) { color:#b45309; }
:deep(.light-head-btn.see) { border-color:#f5b942; color:#92400e; background:#fff8e6; font-weight:700; }
#programTimelineWrap :deep(#lightRow.is-empty) { min-height:44px; }
:deep(.light-empty-zone) {
  position:absolute; inset:5px 8px; display:flex; align-items:center; gap:8px; padding:0 12px 0 10px; box-sizing:border-box;
  font-size:12.5px; color:var(--text-faint); white-space:nowrap; overflow:hidden;
  border:1px dashed #d3d9e3; border-radius:var(--ui-radius, 4px);
  background:#fafbfc;
}
:deep(.music-empty-zone) {
  position:absolute; inset:5px 8px; display:flex; align-items:center; gap:8px; padding:0 12px 0 10px; box-sizing:border-box;
  font-size:12.5px; color:var(--text-faint); white-space:nowrap; overflow:hidden;
  border:1px dashed #d3d9e3; border-radius:var(--ui-radius, 4px); background:#fafbfc;
}
/* 三条轨道空状态的提示点：实心橙红小圆点 + 白色感叹号，三条统一一个颜色 */
:deep(.lz-ico) { display:inline-flex; align-items:center; justify-content:center; flex:none; width:16px; height:16px; border-radius:50%; background:#f26b3a; color:#fff; font-size:11px; font-weight:800; line-height:1; }
:deep(.cue-empty-zone) {
  position:absolute; inset:5px 8px; display:flex; align-items:center; gap:8px; padding:0 12px 0 10px; box-sizing:border-box;
  font-size:12.5px; color:var(--text-faint); white-space:nowrap; overflow:hidden;
  border:1px dashed #d3d9e3; border-radius:var(--ui-radius, 4px); background:#fafbfc;
}
:deep(.lz-primary:disabled) { background:#cbd5e1; box-shadow:none; cursor:not-allowed; filter:none; }
:deep(.lz-title) { margin-right:2px; font-weight:700; color:var(--text-dim, #475569); }
:deep(.lz-primary), :deep(.lz-secondary) { display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 12px 0 10px; border-radius:var(--ui-radius, 4px); font-size:12.5px; font-weight:700; cursor:pointer; transition:filter .12s, box-shadow .12s, border-color .12s, background .12s; }
:deep(.lz-primary) { border:0; background:var(--accent, #1d6bff); color:#fff; box-shadow:0 1px 2px rgba(29,107,255,.4); }
:deep(.lz-primary:hover) { filter:brightness(1.08); box-shadow:0 2px 6px rgba(29,107,255,.35); }
:deep(.lz-secondary) { border:1px solid #cfd6e2; background:#fff; color:var(--text, #1f2937); }
:deep(.lz-secondary:hover) { border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); }
:deep(.lz-or) { font-size:12px; color:var(--text-faint); }
:deep(.lz-note) { margin-left:6px; font-size:11.5px; color:var(--text-faint); opacity:.9; }
.plan-warn { margin-bottom:12px; padding:9px 12px; border:1px solid #f5d79a; border-radius:var(--ui-radius, 4px); background:#fff8e6; color:#92400e; font-size:12px; line-height:1.55; }
:deep(.light-lane-label) { flex-direction:column !important; align-items:flex-start !important; justify-content:center !important; gap:2px; padding-left:14px !important; }
:deep(.light-lane-name) { font-size:12px; font-weight:700; color:var(--text, #1f2937); white-space:nowrap; line-height:1.2; }
:deep(.light-lane-name small) { font-size:10px; font-weight:500; color:var(--text-faint, #6b7280); }
:deep(.light-lane-label .light-row-btns) { gap:2px; }
:deep(.light-lane-row .light-lane) { height:38px; }
:deep(.light-lane-x) { width:18px; height:18px; border:0; background:transparent; color:var(--text-faint, #6b7280); cursor:pointer; font-size:11px; padding:0; }
:deep(.light-lane-x:hover) { color:var(--accent, #1d6bff); }
:deep(.light-cue) { overflow:hidden; }
:deep(.lc-strip) { position:absolute; left:0; right:0; top:0; height:5px; pointer-events:none; }
:deep(.lc-env) { position:absolute; left:0; bottom:0; width:100%; height:62%; pointer-events:none; }
:deep(.lc-env path) { fill:color-mix(in srgb, var(--lc, #f5b942) 32%, transparent); stroke:color-mix(in srgb, var(--lc, #f5b942) 70%, #475569); stroke-width:1; vector-effect:non-scaling-stroke; }
:deep(.lc-tick) { position:absolute; top:5px; width:1px; height:6px; background:rgba(15,23,42,.35); pointer-events:none; }
:deep(.lc-move) { position:relative; width:14px; text-align:center; font-size:11px; color:var(--text, #1f2937); flex-shrink:0; pointer-events:none; }
:deep(.light-cue.blackout) { background:repeating-linear-gradient(135deg, #1f2937 0 6px, #374151 6px 12px) !important; border-color:#111827 !important; }
:deep(.light-cue.blackout .light-cue-name), :deep(.light-cue.blackout .light-cue-mode), :deep(.light-cue.blackout .lc-move) { color:#f3f4f6; }
:deep(.light-cue.simple) { cursor:grab; }
:deep(.light-gap) { position:absolute; top:3px; bottom:3px; border-radius:var(--ui-radius, 4px); background:repeating-linear-gradient(135deg, rgba(100,116,139,.16) 0 5px, rgba(100,116,139,.05) 5px 10px); color:#64748b; font-size:10.5px; display:flex; align-items:center; justify-content:center; pointer-events:auto; }
:deep(.light-cover) { position:absolute; top:0; bottom:0; z-index:3; pointer-events:none; border-radius:var(--ui-radius, 4px); background:rgba(241,245,249,.78); color:#64748b; font-size:10.5px; font-weight:600; display:flex; align-items:center; justify-content:center; }
:deep(.light-cover.part) { bottom:auto; height:13px; background:rgba(100,116,139,.82); color:#fff; font-size:9.5px; border-radius:var(--ui-radius, 4px) var(--ui-radius, 4px) 0 0; }
:deep(.light-snap-guide) { position:absolute; top:-2px; bottom:-2px; width:0; border-left:2px dashed var(--accent, #1d6bff); display:none; pointer-events:none; z-index:5; }
.plan-templates { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px; margin-top:10px; }
.plan-dot { display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:3px; vertical-align:-1px; box-shadow:0 0 0 1px rgba(15,23,42,.18); }
.plan-check { display:flex; align-items:center; gap:6px; font-size:13px; margin:2px 0 12px; }
.plan-check.off { color:var(--text-faint, #9ca3af); }
.plan-opts { display:flex; flex-wrap:wrap; align-items:center; gap:10px 20px; margin:16px 0 10px; }
.plan-opt { display:flex; align-items:center; gap:10px; }
.plan-parts { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:6px; min-width:0; }
.plan-part-select { display:flex; flex-direction:column; gap:2px; min-width:0; }
.plan-part-select i { font-style:normal; font-size:10.5px; line-height:1.2; color:var(--text-faint, #6b7280); }
.plan-part-select select { width:100%; min-width:0; height:34px; padding:0 28px 0 9px; border:1px solid #dce2eb; border-radius:var(--ui-radius, 4px); background:#fbfcfe; color:#263244; font-size:12px; cursor:pointer; transition:border-color .15s, box-shadow .15s, background .15s; }
.plan-part-select select:hover, .plan-part-select select:focus { border-color:var(--accent, #1d6bff); outline:none; }
.plan-opt-label { font-size:13px; font-weight:600; color:var(--text-dim, #475569); }
.plan-pal-cur { border:1px solid #dce2eb; background:#fff; border-radius:var(--ui-radius, 4px); min-height:36px; padding:7px 11px; font-size:12.5px; color:#344054; cursor:pointer; box-shadow:0 1px 2px rgba(15,23,42,.03); }
.plan-pal-cur:hover { border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); }
.plan-pals { display:grid !important; grid-template-columns:repeat(6, minmax(0, 1fr)); gap:8px !important; margin:0 0 16px; }
.plan-pals button { min-width:0; min-height:38px; justify-content:center; padding:6px 8px !important; border-color:#dfe4ec !important; border-radius:var(--ui-radius, 4px) !important; background:#fff !important; color:#475467 !important; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.plan-pals button:hover { border-color:#9eb4f8 !important; background:#f8faff !important; }
.plan-pals button.active { border-color:#6f8df4 !important; background:#f4f7ff !important; color:#3158d8 !important; box-shadow:0 0 0 1px rgba(75,107,232,.08); }
.plan-eff { min-width:0; }
.plan-col { color:var(--text-faint, #6b7280); }
.plan-sec { font-size:11px; padding:1px 6px; border-radius:var(--ui-radius, 4px); background:var(--bg-soft, #f1f5f9); color:var(--text-dim, #475569); }
.plan-tpl { min-height:126px; gap:10px; padding:15px 16px; border-color:#e0e5ed; border-radius:var(--ui-radius, 4px); background:#fff; box-shadow:0 1px 2px rgba(15,23,42,.025); transition:transform .15s, border-color .15s, box-shadow .15s, background .15s; }
.plan-tpl:hover { transform:translateY(-1px); border-color:#afbee8; box-shadow:0 5px 14px rgba(31,48,85,.07); }
.lt-preset.plan-tpl.active { border-color:#5f7ff0; background:linear-gradient(180deg,#fff 0%,#f8faff 100%); box-shadow:0 0 0 2px rgba(76,111,238,.09), 0 6px 16px rgba(31,66,160,.08); }
.plan-tpl-head { display:flex; align-items:center; justify-content:space-between; }
.plan-tpl-head b { font-size:16px; letter-spacing:.01em; }
.plan-tpl-colors { display:flex; width:100%; height:8px; overflow:hidden; border-radius:var(--ui-radius, 4px); box-shadow:inset 0 0 0 1px rgba(15,23,42,.07); }
.plan-tpl-colors i { flex:1; }
.plan-tpl-traits { display:flex; flex-wrap:wrap; gap:4px; }
.plan-tpl-traits span { padding:1px 7px; border-radius:var(--ui-radius, 4px); background:#f3f5f8; font-size:10.5px; line-height:18px; color:#596579; }
.lt-preset.active .plan-tpl-traits span { background:#edf2ff; color:#365bd4; }
.plan-basis { margin-left:9px; padding:2px 8px; border-radius:var(--ui-radius, 4px); background:#fff6ed; color:#b45309; font-size:11px; font-weight:600; }
.light-plan-modal .field > label { display:flex; align-items:center; gap:0; color:#344054; font-size:13px; font-weight:700; }
.plan-reset { margin-left:auto; border:0; background:none; padding:0; font-size:11.5px; color:var(--text-faint, #6b7280); cursor:pointer; }
.plan-reset:hover { color:var(--accent, #1d6bff); }
.plan-why-toggle { margin-left:10px; border:0; background:none; padding:0; font-size:11.5px; color:var(--accent, #1d6bff); cursor:pointer; }
.plan-pal-cur .plan-dot { margin-right:2px; }
.plan-tpl-dots { display:flex; gap:4px; margin-top:6px; }
.plan-tpl-dots i { width:12px; height:12px; border-radius:50%; box-shadow:0 0 0 1px rgba(15,23,42,.15); }
.plan-preview { border:1px solid #e1e6ee; border-radius:var(--ui-radius, 4px); padding:8px; max-height:330px; overflow:auto; background:#f6f8fb; }
.plan-item { padding:9px 11px; border:1px solid #e6eaf1; border-radius:var(--ui-radius, 4px); background:#fff; box-shadow:0 1px 2px rgba(15,23,42,.02); }
.plan-item + .plan-item { margin-top:8px; }
.plan-item .plan-row { border-bottom:0; padding:0; }
.plan-why { margin:8px 0 0 104px; padding:7px 9px; border-left:2px solid #cbd6f6; border-radius:0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0; background:#f8faff; font-size:11.5px; line-height:1.55; color:var(--text-faint, #6b7280); }
.plan-why i { display:inline-block; width:2.6em; font-style:normal; font-weight:600; color:var(--text-dim, #475569); }
.plan-row { display:grid; grid-template-columns:124px minmax(0, 1fr); align-items:center; gap:12px; font-size:12.5px; padding:5px 0; }
.plan-row:last-child { border-bottom:0; }
.plan-parts.plan-parts-4 { grid-template-columns:minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr); }
.plan-wash-dots { display:inline-flex; gap:2px; margin-left:6px; vertical-align:-1px; }
.plan-wash-dots b { width:8px; height:8px; border-radius:50%; box-shadow:0 0 0 1px rgba(15,23,42,.15); }
.plan-card { display:flex; align-items:center; gap:7px; width:100%; height:34px; padding:0 9px; border:1px solid #dce2eb; border-radius:var(--ui-radius, 4px); background:#fbfcfe; cursor:pointer; text-align:left; min-width:0; }
.plan-card:hover, .plan-card.open { border-color:var(--accent, #1d6bff); }
.plan-card-strip { flex:0 0 28px; height:14px; border-radius:var(--ui-radius, 4px); box-shadow:inset 0 0 0 1px rgba(15,23,42,.12); }
.plan-card b { flex:1; min-width:0; font-size:12.5px; font-weight:600; color:#263244; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.plan-card em { font-style:normal; font-size:10.5px; color:#b45309; background:#fff4e0; padding:1px 6px; border-radius:var(--ui-radius, 4px); white-space:nowrap; }
.plan-card-caret { color:var(--text-faint); font-size:10px; }
.plan-card .plan-card-strip { border:0; padding:0; cursor:pointer; transition:transform .12s; }
.plan-card .plan-card-strip:hover { transform:scale(1.12); box-shadow:inset 0 0 0 1px rgba(15,23,42,.12), 0 0 0 2px var(--accent-soft, #dbe5ff); }
.plan-card-name { flex:1; min-width:0; display:flex; align-items:center; gap:7px; height:100%; border:0; padding:0; background:none; cursor:pointer; text-align:left; }
.plan-colors { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
.plan-colors-tip { flex-basis:100%; font-size:11.5px; color:var(--text-faint); }
.plan-color { display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 9px 0 5px; border:1.5px solid #dce2eb; border-radius:var(--ui-radius, 4px); background:#fff; font-size:12px; color:#334155; cursor:pointer; }
.plan-color i { width:16px; height:16px; border-radius:50%; background:var(--c); box-shadow:inset 0 0 0 1px rgba(15,23,42,.15); }
.plan-color.on { border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); font-weight:600; }
.plan-color-add { position:relative; padding:0 10px; color:var(--accent, #1d6bff); }
.plan-color-add input { position:absolute; inset:0; opacity:0; cursor:pointer; }
.plan-part-none { display:flex; align-items:center; height:34px; font-size:12px; color:var(--text-faint); }
.plan-pick { margin:6px 0 4px 136px; padding:10px; border:1px solid #dce6ff; border-radius:var(--ui-radius, 4px); background:#f8faff; }
.seg-line { display:flex; align-items:center; gap:10px; margin-top:12px; }
.seg-line > label { flex:0 0 68px; font-size:12px; font-weight:600; color:var(--text-dim); }
.seg-off { font-size:12px; color:var(--text-faint); }
.seg-line > label small { display:block; font-size:10.5px; font-weight:400; color:var(--text-faint); }
.plan-part-warn { margin-left:6px; font-weight:400; color:#b45309; }
.plan-time { font-variant-numeric:tabular-nums; color:#687386; font-size:13px; letter-spacing:.01em; }
.plan-row > .plan-dot { width:11px; height:11px; margin:0; box-shadow:0 0 0 3px #fff, 0 0 0 4px rgba(15,23,42,.1); }
.slot-modal.light-modal.light-plan-modal { width:min(1080px, calc(100vw - 32px)); border-radius:var(--ui-radius, 4px); overflow:hidden; background:#f8fafc; box-shadow:0 24px 70px rgba(15,23,42,.22); }
.light-plan-modal > .modal-head { padding:18px 22px; background:#fff; border-bottom:1px solid #e7ebf1; }
.light-plan-modal > .modal-body { padding:18px 22px 22px; background:#f8fafc; }
.light-plan-modal > .modal-actions { padding:16px 22px; background:#fff; border-top:1px solid #e7ebf1; }
@media (max-width: 820px) {
  .plan-templates { grid-template-columns:repeat(2, minmax(0, 1fr)); }
  .plan-pals { grid-template-columns:repeat(3, minmax(0, 1fr)); }
  .plan-row { grid-template-columns:92px minmax(0, 1fr) 12px; }
  .plan-why { margin-left:0; }
}

/* ---- 编辑灯光段弹窗（.lm）：左边四步、右边钉住的预览卡 ---- */
.slot-modal.light-modal.lm { width:min(940px, calc(100vw - 32px)); }
.lm-head { align-items:flex-start; }
.lm-sub { margin:3px 0 0; font-size:12px; color:var(--text-faint); }
.light-modal.lm { isolation:isolate; }
.light-modal.lm .modal-body.lm-body { min-height:0; display:grid; grid-template-columns:minmax(0, 1fr) 300px; gap:22px; align-items:start; padding-top:4px; }
.lm-main { min-width:0; display:flex; flex-direction:column; gap:14px; }
.lm-sec { display:flex; flex-direction:column; gap:10px; padding:14px 16px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); }
.lm-sec-head { display:flex; align-items:baseline; gap:8px; }
.lm-sec-head b { font-size:14px; color:var(--text); }
.lm-sec-head em { font-style:normal; font-size:12px; color:var(--text-faint); }
.lm-step { flex-shrink:0; align-self:center; width:20px; height:20px; border-radius:50%; background:var(--accent); color:#fff; font-size:11.5px; font-weight:800; display:inline-flex; align-items:center; justify-content:center; }
.lm-types { display:grid; grid-template-columns:repeat(4, 1fr); gap:4px; padding:4px; border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.lm-types button { position:relative; display:flex; align-items:center; justify-content:center; gap:6px; padding:8px 6px; border:0; border-radius:var(--ui-radius, 4px); background:transparent; color:var(--text-dim); font-size:12.5px; font-weight:600; cursor:pointer; transition:background .15s, color .15s; }
.lm-types button i { font-style:normal; font-size:14px; }
.lm-types button:hover { color:var(--text); }
.lm-types button.active { background:var(--panel); color:var(--accent); box-shadow:0 1px 3px rgba(15,23,42,.12); }
.lm-types button.cur::after { content:''; position:absolute; top:5px; right:6px; width:6px; height:6px; border-radius:50%; background:var(--accent); }
.lm-type-desc { margin:-2px 0 0; font-size:12px; color:var(--text-faint); }
.venue-entry { display:flex; flex-direction:column; gap:0; min-width:0; border:1px solid var(--border,#e1e6ee); border-radius:var(--ui-radius, 4px); background:var(--panel,#fff); overflow:hidden; }
.venue-entry.is-active { border-color:var(--accent,#4f6ef7); background:#f7f9ff; }
.venue-entry > .venue-item { border:0; border-radius:0; background:transparent; padding:9px 10px; }
.venue-entry > .venue-item.active { background:transparent; }
.venue-entry .size-lights { margin:0; padding:0; border:0; border-top:1px solid var(--border-soft,#edf0f5); }
.venue-entry .sl-head { border:0; border-radius:0; min-height:34px; padding:4px 8px; background:transparent; }
.venue-entry .sl-body { padding:0 10px 10px; }
.size-lights { margin-top:12px; padding-top:10px; border-top:1px solid var(--border-soft, #eef1f5); }
.sl-head { display:flex; align-items:center; gap:7px; min-height:40px; padding:5px 7px; border:1px solid var(--border, #e1e6ee); border-radius:var(--ui-radius, 4px); background:var(--panel-2, #f7f9fc); box-sizing:border-box; }
.sl-head.open { flex-wrap:wrap; }
.sl-fold-btn { flex:1 1 auto; min-width:0; display:flex; align-items:center; gap:7px; padding:3px 4px; border:0; background:transparent; color:var(--text); text-align:left; cursor:pointer; }
.sl-head.open .sl-fold-btn { flex-basis:100%; }
.sl-fold-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12.5px; font-weight:700; color:var(--text); }
.sl-count { flex:0 0 auto; padding:1px 7px; border-radius:var(--ui-radius, 4px); background:#edf2ff; color:var(--accent, #4f6ef7); font-size:11px; font-weight:700; }
.sl-chevron { flex:0 0 auto; width:18px; height:18px; display:inline-flex; align-items:center; justify-content:center; color:var(--text-faint); font-size:16px; line-height:1; transform:rotate(0); transition:transform .18s ease; }
.sl-head.open .sl-chevron { transform:rotate(180deg); }
.sl-head.open > .btn { flex:1 1 0; }
.sl-body { min-width:0; }
.sl-plan { margin-top:8px; padding:8px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2, #f6f8fb); }
.sl-plan svg { display:block; width:100%; max-height:240px; touch-action:none; user-select:none; }
.slp-bg { fill:#eef2f7; }
.sl-plan.placing svg { cursor:crosshair; outline:2px dashed var(--accent, #4f6ef7); outline-offset:2px; border-radius:var(--ui-radius, 4px); }
.slp-tip { display:flex; align-items:center; gap:8px; margin-bottom:6px; font-size:12px; font-weight:600; color:var(--accent, #4f6ef7); }
.slp-tip button { margin-left:auto; border:0; background:none; color:var(--text-faint); font-size:12px; cursor:pointer; }
.slp-aud { fill:#e3e9f2; }
.slp-stage { fill:#fff7e0; stroke:#e0a21a; stroke-width:.08; }
.slp-label { text-anchor:middle; dominant-baseline:middle; fill:#8a6a1a; font-weight:600; pointer-events:none; }
.slp-label.faint { fill:#94a3b8; font-weight:500; }
.slp-light { cursor:grab; }
.slp-light.lock { cursor:default; }
.slp-light .slp-hit { fill:transparent; }
.slp-light .slp-dot { fill:var(--accent, #4f6ef7); stroke:#fff; stroke-width:.12; }
.slp-light.floor .slp-dot { fill:#f59e0b; }
.slp-light.on .slp-dot { stroke:#1d2939; stroke-width:.18; }
.slp-no { text-anchor:middle; fill:#fff; font-weight:700; pointer-events:none; }
.slp-legend { display:flex; align-items:center; gap:5px; margin-top:6px; font-size:11px; color:var(--text-faint); }
.slp-legend i { width:9px; height:9px; border-radius:50%; background:var(--accent, #4f6ef7); }
.slp-legend i.floor { background:#f59e0b; margin-left:6px; }
.slp-legend span { margin-left:auto; }
.sl-row.picked { border-color:var(--accent, #4f6ef7); box-shadow:0 0 0 2px var(--accent-soft, rgba(79,110,247,.15)); }
.sl-row { margin-top:8px; padding:8px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); }
.sl-top { display:flex; align-items:center; gap:6px; }
.sl-no { width:18px; height:18px; border-radius:50%; background:#0f172a; color:#fff; font-size:10.5px; font-weight:800; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; }
.sl-name { flex:1; min-width:0; padding:3px 6px; border:1px solid transparent; border-radius:var(--ui-radius, 4px); background:transparent; color:var(--text); font-size:12.5px; font-weight:700; }
.sl-name:hover, .sl-name:focus { border-color:var(--border); background:var(--panel-2); }
.sl-grid { display:grid; grid-template-columns:repeat(4, 1fr); gap:5px; margin-top:6px; }
.sl-grid label { color:var(--text-faint); font-size:10px; }
.sl-grid input, .sl-grid select { width:100%; box-sizing:border-box; margin-top:3px; padding:5px 4px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text); font-size:11.5px; }
.lm-sound { display:flex; flex-direction:column; gap:8px; margin-top:10px; padding:10px 12px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.lm-sound-row { display:grid; grid-template-columns:84px auto minmax(0, 1fr); align-items:center; gap:10px; }
.lm-sound-row > label { font-size:12px; font-weight:700; color:var(--text-dim); }
.lm-sound-row > small { font-size:11.5px; color:var(--text-faint); line-height:1.4; }
.lm-presets { display:grid; grid-template-columns:repeat(auto-fill, minmax(132px, 1fr)); gap:8px; }
.lm-preset { display:flex; flex-direction:column; align-items:stretch; gap:3px; padding:8px; border:1.5px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); text-align:left; cursor:pointer; transition:border-color .15s, box-shadow .15s, transform .15s; }
.lm-preset:hover { border-color:var(--accent); transform:translateY(-1px); }
.lm-preset.active { border-color:var(--accent); box-shadow:0 0 0 3px var(--accent-soft); }
.lm-preset b { font-size:13px; color:var(--text); }
.lm-preset.active b { color:var(--accent); }
.lm-preset small { font-size:11px; line-height:1.35; color:var(--text-faint); }
.lm-thumb { position:relative; height:34px; margin-bottom:3px; border-radius:var(--ui-radius, 4px); overflow:hidden; background:#0f172a; }
.lm-thumb.dark { background:repeating-linear-gradient(135deg, #1f2937 0 5px, #374151 5px 10px); }
.lm-thumb-strip { position:absolute; left:0; right:0; top:0; height:5px; }
.lm-thumb svg { position:absolute; left:0; right:0; bottom:0; width:100%; height:26px; }
.lm-thumb svg path { fill:rgba(255,255,255,.28); stroke:rgba(255,255,255,.85); stroke-width:1; vector-effect:non-scaling-stroke; }
.lm-thumb i { position:absolute; right:5px; top:7px; font-style:normal; font-size:11px; color:#fff; }
.lm-row { display:flex; flex-direction:column; gap:6px; }
.lm-row-split { flex-direction:row; flex-wrap:wrap; gap:18px; }
.lm-label { font-size:12px; font-weight:700; color:var(--text-dim); }
.lm-label small { margin-left:6px; font-size:11.5px; font-weight:400; color:#d9661f; }
/* 弹窗里的说明一律橙色，前面加「注：」，跟字段名区分开 */
.lm-label small::before, .lm-hint::before { content:'注：'; }
.lm-colors { display:flex; flex-wrap:wrap; gap:10px; }
.lm-rgb { display:flex; flex-direction:column; gap:6px; max-width:520px; padding:8px 10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.lm-rgb-head { display:flex; align-items:center; flex-wrap:wrap; gap:8px; color:var(--text-dim); }
.lm-rgb-head > small { margin-left:auto; color:var(--text-faint); }
.lm-color-picker-btn { position:relative; display:inline-flex; width:30px; height:30px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); cursor:pointer; overflow:hidden; }
.lm-color-picker-btn input { position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
.lm-color-picker-btn .lm-rgb-swatch { width:100%; height:100%; border:3px solid #fff; border-radius:var(--ui-radius, 4px); box-shadow:inset 0 0 0 1px rgba(15,23,42,.16); }
.lm-color-picker-btn:hover { border-color:var(--accent); }
.lm-hex-input { width:94px; height:30px; box-sizing:border-box; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); padding:0 9px; color:var(--text); font:600 11.5px ui-monospace, SFMono-Regular, Consolas, monospace; text-transform:uppercase; }
.lm-hex-input:focus { outline:none; border-color:var(--accent); box-shadow:0 0 0 2px var(--accent-soft); }
.lm-eyedropper { display:inline-flex; align-items:center; gap:5px; height:30px; padding:0 10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text-dim); font-size:11.5px; cursor:pointer; }
.lm-eyedropper:hover { border-color:var(--accent); color:var(--accent); }
.lm-eyedropper svg { width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
.lm-rgb-line { display:grid; grid-template-columns:18px 1fr 34px; align-items:center; gap:8px; font-size:11px; }
.lm-rgb-line input[type=range] { width:100%; accent-color:var(--accent); }
.lm-rgb-line output { color:var(--text-dim); font-variant-numeric:tabular-nums; text-align:right; }
.lm-color { display:flex; flex-direction:column; align-items:center; gap:3px; padding:0; border:0; background:transparent; cursor:pointer; }
.lm-color span { width:30px; height:30px; border-radius:50%; box-shadow:inset 0 0 0 1px rgba(15,23,42,.18); transition:transform .15s, box-shadow .15s; }
.lm-color small { font-size:10.5px; color:var(--text-faint); }
.lm-color:hover span { transform:scale(1.08); }
.lm-color.active span { box-shadow:0 0 0 2px var(--panel), 0 0 0 4px var(--accent); }
.lm-color.active small { color:var(--accent); font-weight:700; }
.lm-auto-color span { background:conic-gradient(#ff4d4d,#ffd84d,#4dd97a,#8aa7ff,#ff4da6,#ff4d4d); }
.lm-autocolor { display:flex; align-items:center; gap:8px; font-size:12.5px; color:var(--text-dim); }
.lm-autocolor-strip { width:64px; height:10px; border-radius:var(--ui-radius, 4px); }
.lm-link { border:0; background:transparent; padding:0; color:var(--accent); font-size:12px; cursor:pointer; }
.lm-slider { display:flex; align-items:center; gap:14px; }
.lm-slider input[type=range] { flex:1; accent-color:var(--accent); }
.lm-slider output { min-width:58px; font-size:22px; font-weight:800; color:var(--text); font-variant-numeric:tabular-nums; }
.lm-slider output small { font-size:12px; font-weight:600; color:var(--text-faint); margin-left:1px; }
.lm-seg { display:inline-flex; gap:2px; padding:3px; border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.lm-seg.wrap { flex-wrap:wrap; }
.lm-seg button { display:inline-flex; align-items:center; gap:5px; padding:5px 12px; border:0; border-radius:var(--ui-radius, 4px); background:transparent; color:var(--text-dim); font-size:12.5px; cursor:pointer; }
.lm-seg button:hover { color:var(--text); }
.lm-seg button.active { background:var(--panel); color:var(--accent); font-weight:700; box-shadow:0 1px 3px rgba(15,23,42,.12); }
.lm-team { padding:10px 12px; border:1px solid var(--border-soft, #e7ebf2); border-radius:var(--ui-radius, 4px); background:#fbfcfe; }
.lm-team-grid { display:flex; flex-direction:column; gap:7px; }
.lm-team-line { display:grid; grid-template-columns:38px minmax(0, 1fr); align-items:center; gap:8px; }
.lm-team-line > span { font-size:11.5px; font-weight:700; color:var(--text-faint); white-space:nowrap; }
.lm-team-line .lm-seg { width:max-content; max-width:100%; box-sizing:border-box; }
.lm-team-line .lm-seg button { padding-left:10px; padding-right:10px; }
.lm-dot { display:inline-block; border-radius:50%; background:currentColor; opacity:.7; }
.lm-lights { display:flex; flex-wrap:wrap; gap:6px; }
.lm-lights button { display:inline-flex; align-items:center; gap:6px; padding:5px 10px 5px 6px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text-dim); font-size:12px; cursor:pointer; }
.lm-lights button i { width:15px; height:15px; border-radius:var(--ui-radius, 4px); border:1.5px solid var(--border); font-style:normal; font-size:10px; display:inline-flex; align-items:center; justify-content:center; color:#fff; }
.lm-lights button.active { border-color:var(--accent); color:var(--text); }
.lm-lights button.active i { background:var(--accent); border-color:var(--accent); }
.lm-hint { margin:0; font-size:12px; color:#d9661f; line-height:1.5; }
.lm-venue { display:flex; flex-direction:column; gap:4px; font-size:12px; }
.lm-venue > div { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
.lm-venue b { width:32px; font-size:12px; font-weight:700; color:var(--text-dim); } /* 顶部 / 落地 跟字段名同一个样式 */
.lm-venue span { padding:2px 8px; border-radius:var(--ui-radius, 4px); background:var(--panel-2, #f3f5f9); color:var(--text); }
.lm-venue span i, .lm-lights .lm-tag { font-style:normal; margin-left:5px; font-size:11px; color:var(--text-faint); }
.lm-lanes { display:flex; flex-direction:column; gap:6px; }
.lm-lanes button em { font-style:normal; margin-left:5px; font-size:11px; opacity:.6; }
.lm-lanes button:disabled { opacity:.4; cursor:not-allowed; }
.sl-tag { align-self:end; font-size:11px; color:var(--text-faint); padding-bottom:6px; }
.lm-hint.warn { padding:7px 10px; border-radius:var(--ui-radius, 4px); background:#fff8e6; color:#92400e; line-height:1.5; }
.lm-pattern { display:flex; flex-direction:column; gap:12px; padding:12px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.lm-patterns { display:grid; grid-template-columns:repeat(8, 1fr); gap:6px; }
.lm-patterns.off { opacity:.45; }
.lm-pat { display:flex; flex-direction:column; align-items:center; gap:2px; padding:6px 0 3px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text-dim); cursor:pointer; }
.lm-pat svg { width:24px; height:24px; fill:none; stroke:currentColor; stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round; }
.lm-pat small { font-size:10px; color:var(--text-faint); }
.lm-pat:hover { border-color:var(--accent); color:var(--accent); }
.lm-pat.active { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); box-shadow:0 0 0 2px var(--accent-soft); }
.lm-dark-note { padding:12px 14px; border-radius:var(--ui-radius, 4px); background:repeating-linear-gradient(135deg, rgba(31,41,55,.06) 0 8px, rgba(31,41,55,.02) 8px 16px); border:1px dashed var(--border); font-size:12.5px; color:var(--text-dim); }
.lm-stepper { display:inline-flex; align-items:center; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); overflow:hidden; background:var(--panel); }
.lm-stepper button { width:32px; height:34px; border:0; background:var(--panel-2); color:var(--text-dim); font-size:15px; cursor:pointer; }
.lm-stepper button:hover { color:var(--accent); }
.lm-stepper input { width:56px; height:34px; border:0; text-align:center; font-size:14px; font-weight:700; color:var(--text); background:transparent; -moz-appearance:textfield; }
.lm-stepper input::-webkit-inner-spin-button { -webkit-appearance:none; }
.lm-stepper span { padding-right:8px; font-size:12px; color:var(--text-faint); }
.lm-timebar { display:flex; flex-wrap:wrap; align-items:center; gap:8px 22px; margin-top:12px; padding:10px 14px; border:1px solid var(--border-soft, #eef1f5); border-radius:var(--ui-radius, 4px); font-size:12.5px; color:var(--text-dim); }
.lm-timebar label { display:inline-flex; align-items:center; gap:8px; font-weight:600; }
.lm-timebar small { font-weight:400; color:var(--text-faint); }
.lm-stepper.sm button { width:26px; height:28px; font-size:13px; }
.lm-stepper.sm input { width:44px; height:28px; font-size:13px; }
.lm-subnote { margin:4px 0 0; font-size:11.5px; color:var(--text-faint); }
.lm-info { font-style:normal; font-size:11px; color:var(--text-faint); cursor:help; }
.lm-pat-pair { display:grid; grid-template-columns:auto minmax(0, 1fr); gap:6px 24px; align-items:start; }
.lm-pat-pair > .lm-row { margin:0; }
.lm-pattern .lm-colors { gap:6px; }
.lm-tweak { margin-bottom:0; }
.lm-side { position:sticky; top:0; }
.lm-card { display:flex; flex-direction:column; gap:12px; padding:14px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.lm-name-row { display:flex; align-items:center; gap:8px; }
/* 随机生成：跟「取消 / 保存」一样大，只换成彩色渐变；悬停时渐变流动、骰子转一下 */
.btn.lm-dice { border:1px solid #ecd5f5; color:#9333ea; font-weight:700; background:linear-gradient(110deg, #f5edff, #fdeef6, #fff6e5, #f5edff); background-size:300% 100%; transition:background-position .6s ease, transform .15s, box-shadow .15s, border-color .15s; }
.btn.lm-dice:hover { background-position:100% 0; border-color:#e3b8f0; transform:translateY(-1px); box-shadow:0 3px 10px rgba(168,85,247,.15); }
.btn.lm-dice:active { transform:translateY(0) scale(.97); }
.btn.lm-dice .dice { display:inline-block; margin-right:4px; transition:transform .4s; }
.btn.lm-dice:hover .dice { transform:rotate(200deg); }
.lm-name { width:100%; min-width:0; padding:6px 2px; border:0; border-bottom:1.5px solid transparent; background:transparent; font-size:17px; font-weight:800; color:var(--text); }
.lm-name:hover { border-bottom-color:var(--border); }
.lm-name:focus { outline:none; border-bottom-color:var(--accent); }
.lm-summary { display:grid; grid-template-columns:auto 1fr; gap:6px 12px; margin:0; font-size:12.5px; }
.lm-summary dt { color:var(--text-faint); }
.lm-summary dd { margin:0; color:var(--text); font-weight:600; min-width:0; overflow-wrap:anywhere; }
.lm-note { width:100%; resize:vertical; padding:8px 10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); font-size:12.5px; color:var(--text); font-family:inherit; }
.lm-foot-hint { margin:0; padding:6px 8px; border-left:3px solid #f59e0b; border-radius:var(--ui-radius, 4px); background:#fff7e6; font-size:11px; line-height:1.5; color:#b45309; }
.lm-actions { position:relative; z-index:30; flex:0 0 auto; align-items:center; background:var(--panel); pointer-events:auto; }
.lm-actions > button { position:relative; z-index:31; pointer-events:auto; }
.lm-actions .lm-save { min-width:92px; }
.lm-delete { margin-right:auto; border:0; background:transparent; padding:6px 4px; color:var(--danger, #e65050); font-size:13px; cursor:pointer; opacity:.8; }
.lm-delete:hover { opacity:1; text-decoration:underline; }
@media (max-width: 860px) {
  .light-modal.lm .modal-body.lm-body { grid-template-columns:1fr; }
  .lm-side { position:static; order:-1; }
  .lm-types { grid-template-columns:repeat(2, 1fr); }
}

/* ===== 轨道左侧标签：统一一套视觉 =====
   标题 13px / 800；行间距 4px；所有小按钮同一个样子：高 20、1px 浅灰边、6px 圆角、白底、10.5px 字；
   选中 / 展开中 = 浅蓝底 + 蓝边 + 蓝字（不用实心蓝块）。自动|手动 是两个这种按钮拼成的分段开关。 */
#programTimelineWrap :deep(.light-row-title),
#programTimelineWrap :deep(.mr-title),
#programTimelineWrap :deep(#cueMarkerRowWrap .cue-label-title),
#programTimelineWrap :deep(.light-lane-row.auto .light-lane-name) { font-size:13px; font-weight:800; color:#1f2937; line-height:20px; }
#programTimelineWrap :deep(.light-row-label),
#programTimelineWrap :deep(.music-ref-label),
#programTimelineWrap :deep(.light-lane-label),
#programTimelineWrap :deep(#cueMarkerRowWrap .track-label.cue-marker-label) { gap:4px !important; padding-top:6px !important; padding-bottom:6px !important; }
#programTimelineWrap :deep(.music-ref-label .aud-fold),
#programTimelineWrap :deep(.music-ref-label .aud-toggle),
#programTimelineWrap :deep(.light-lane-row .light-plan-btn),
#programTimelineWrap :deep(.light-lane-label .cue-mark-add-btn),
#programTimelineWrap :deep(.light-lane-label .light-lane-x),
#programTimelineWrap :deep(.cue-label-btns .cue-mark-add-btn) {
  display:inline-flex; align-items:center; justify-content:center; gap:3px; box-sizing:border-box;
  height:20px; min-width:20px; min-height:0; padding:0 6px; margin:0;
  border:1px solid #d6dbe4; border-radius:var(--ui-radius, 4px); background:#fff; box-shadow:none;
  font-size:10.5px; font-weight:600; line-height:18px; color:#475569; cursor:pointer;
}
#programTimelineWrap :deep(.light-lane-label .cue-mark-add-btn),
#programTimelineWrap :deep(.light-lane-label .light-lane-x),
#programTimelineWrap :deep(.cue-label-btns .cue-mark-add-btn),
#programTimelineWrap :deep(.music-ref-label .aud-toggle),
#programTimelineWrap :deep(.music-ref-label .aud-rematch) { width:20px; padding:0; }
#programTimelineWrap :deep(.light-lane-label .cue-mark-add-btn.light-add-cue) { width:auto; padding:0 5px; white-space:nowrap; }
#programTimelineWrap :deep(.music-ref-label .aud-fold:hover),
#programTimelineWrap :deep(.music-ref-label .aud-toggle:hover),
#programTimelineWrap :deep(.light-lane-row .light-plan-btn:hover),
#programTimelineWrap :deep(.light-lane-label .cue-mark-add-btn:hover),
#programTimelineWrap :deep(.light-lane-label .light-lane-x:hover),
#programTimelineWrap :deep(.cue-label-btns .cue-mark-add-btn:hover),
#programTimelineWrap :deep(.music-ref-label .aud-fold.on),
#programTimelineWrap :deep(.music-ref-label .aud-toggle.on) { background:#eff6ff; border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); }
#programTimelineWrap :deep(.music-ref-label .aud-rematch.stale) { border-color:#f59e0b; background:#fff8e6; color:#b45309; }
#programTimelineWrap :deep(.light-lane-row .light-plan-btn.stale) { border-color:#f59e0b; background:#fff8e6; color:#b45309; }
#programTimelineWrap :deep(.light-mode-switch) { display:inline-flex; height:20px; box-sizing:border-box; border:1px solid #d6dbe4; border-radius:var(--ui-radius, 4px); overflow:hidden; background:#fff; }
#programTimelineWrap :deep(.light-mode-switch button) { height:18px; padding:0 6px; border:0; border-radius:0; background:#fff; font-size:10.5px; font-weight:600; line-height:18px; color:#475569; white-space:nowrap; }
#programTimelineWrap :deep(.light-mode-switch button + button) { border-left:1px solid #d6dbe4; }
#programTimelineWrap :deep(.light-mode-switch button.on) { background:#eff6ff; color:var(--accent, #1d6bff); font-weight:700; }
/* 排法：所有标签都是「标题一行 + 按钮一排」，左对齐、同样的上下留白，三条设置轨道一样高 */
#programTimelineWrap :deep(.lbl-btns), #programTimelineWrap :deep(.aud-btns), #programTimelineWrap :deep(.light-row-btns), #programTimelineWrap :deep(.cue-label-btns) { display:flex; flex-direction:row; flex-wrap:nowrap; align-items:center; gap:4px; }
#programTimelineWrap :deep(#cueMarkerRowWrap .cue-label-body) { display:flex; width:auto; justify-content:flex-start; align-items:center; gap:4px; }
#programTimelineWrap :deep(#cueMarkerRowWrap .cue-label-body:has(.cue-start-slot:empty)) { display:none; } /* 跟灯光一样：空的时候只留标题，入口在右边空状态里 */
#programTimelineWrap :deep(.light-row-label),
#programTimelineWrap :deep(.music-ref-label),
#programTimelineWrap :deep(.light-lane-row.auto .light-lane-label),
#programTimelineWrap :deep(#cueMarkerRowWrap .track-label.cue-marker-label) { min-height:56px; flex-direction:column !important; align-items:flex-start !important; justify-content:center !important; padding-left:16px !important; padding-right:8px !important; }
#programTimelineWrap :deep(.light-auto-top), #programTimelineWrap :deep(.mr-head) { justify-content:flex-start; }
#programTimelineWrap :deep(.music-ref-label .aud-fold), #programTimelineWrap :deep(.light-lane-row .light-plan-btn) { padding:0 5px; gap:1px; }
#programTimelineWrap :deep(.light-lane-row .light-plan-btn), #programTimelineWrap :deep(.light-lane-row .light-plan-btn span) { white-space:nowrap; flex:none; }
/* 开场队形在标签里缩成一个跟其它按钮同高的小按钮：小缩略图 + 开场 */
#programTimelineWrap :deep(.cue-start-chip) { flex-direction:row; gap:3px; width:auto; height:20px; padding:0 6px 0 3px; border:1px solid #d6dbe4; border-radius:var(--ui-radius, 4px); box-shadow:none; font-size:10.5px; font-weight:600; color:#475569; }
#programTimelineWrap :deep(.cue-start-chip .cue-mark-thumb) { width:14px; height:14px; }
#programTimelineWrap :deep(.cue-start-chip > span) { font-size:10.5px; }
#programTimelineWrap :deep(.cue-start-chip:hover) { background:#eff6ff; border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); }

/* 按钮行撑满标签宽度：每行左边、右边都对齐。带字的按钮平分剩下的宽度，图标按钮固定 20×20；
   输出开关只用图标表示开 / 关，边框跟别的按钮一样，不再单独描蓝边 */
#programTimelineWrap :deep(.lbl-btns), #programTimelineWrap :deep(.music-ref-label .aud-btns), #programTimelineWrap :deep(#cueMarkerRowWrap .cue-label-body) { width:100%; box-sizing:border-box; }
#programTimelineWrap :deep(.lbl-btns > *), #programTimelineWrap :deep(.music-ref-label .aud-btns > button) { flex:1 1 0; min-width:0; }
#programTimelineWrap :deep(.lbl-btns > .light-mode-switch) { flex:2 1 0; }
#programTimelineWrap :deep(.light-auto-control) { display:inline-flex; flex:1 1 auto; min-width:0; }
#programTimelineWrap :deep(.light-auto-control .light-mode-switch) { flex:0 0 auto; height:22px; border-radius:var(--ui-radius, 4px) 0 0 var(--ui-radius, 4px); }
#programTimelineWrap :deep(.light-auto-control .light-mode-switch button) { height:20px; line-height:20px; }
#programTimelineWrap :deep(.light-auto-control .light-plan-btn) { flex:1 1 auto; min-width:0; height:22px; margin-left:-1px; border-radius:0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0; justify-content:center; }
#programTimelineWrap :deep(.lbl-btn) { flex:0 0 auto; height:22px; padding:0 7px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); font-size:11px; color:var(--text-dim); cursor:pointer; white-space:nowrap; }
#programTimelineWrap :deep(.lbl-btn:hover) { border-color:var(--accent); color:var(--accent); }
#programTimelineWrap :deep(.light-group-toggle) { width:20px; height:20px; padding:0; font-size:10.5px; font-weight:700; }
#programTimelineWrap :deep(.light-mode-switch button) { flex:1 1 0; padding:0 4px; }
#programTimelineWrap :deep(.lbl-btns > .light-plan-btn) { flex:2 1 0; justify-content:center; }
#programTimelineWrap :deep(.music-ref-label .aud-btns > .aud-toggle), #programTimelineWrap :deep(.music-ref-label .aud-btns > .aud-rematch) { flex:0 0 20px; }
#programTimelineWrap :deep(.music-ref-label .aud-toggle.on) { background:#fff; border-color:#d6dbe4; color:#475569; }
#programTimelineWrap :deep(.music-ref-label .aud-toggle:hover) { background:#eff6ff; border-color:var(--accent, #1d6bff); }
#programTimelineWrap :deep(#cueMarkerRowWrap .cue-start-slot) { flex:1 1 0; min-width:0; }
#programTimelineWrap :deep(#cueMarkerRowWrap .cue-start-chip) { width:100%; justify-content:center; }

/* 灯光标签按钮行里的「＋灯组」下拉和 ▶ 图标按钮：跟其它小按钮同一个样子 */
#programTimelineWrap :deep(.lbl-select) { flex:1 1 0; min-width:0; height:20px; box-sizing:border-box; padding:0 4px; -webkit-appearance:none; appearance:none; text-align:center; text-align-last:center; border:1px solid #d6dbe4; border-radius:var(--ui-radius, 4px); background:#fff; font-size:10.5px; font-weight:600; color:#475569; cursor:pointer; }
#programTimelineWrap :deep(.lbl-select:hover) { border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); }
/* 灯光标签那一排：自动生成 · 风格 · 拆/合 三个按钮同高、同边框，排成一组 */
#programTimelineWrap :deep(.lbl-btns > .light-mode-switch), #programTimelineWrap :deep(.lbl-btns > .light-plan-btn), #programTimelineWrap :deep(.lbl-btns > .lbl-btn) { height:22px; box-sizing:border-box; }
#programTimelineWrap :deep(.lbl-btns > .light-mode-switch button) { height:20px; line-height:20px; }
#programTimelineWrap :deep(.lbl-btns > .lbl-btn) { flex:0 0 auto; padding:0 6px; border-color:#d6dbe4; background:#fff; font-size:10.5px; font-weight:600; color:#475569; }
#programTimelineWrap :deep(.lbl-btns > .light-add-cue) { flex:0 0 22px; width:22px; min-width:22px; height:22px; padding:0; font-size:13px; }
#programTimelineWrap :deep(.music-ref-label .aud-btns > .aud-pick) { flex:0 0 22px; width:22px; min-width:22px; height:22px; padding:0; font-size:13px; }
#programTimelineWrap :deep(.lbl-select:disabled) { opacity:.5; cursor:not-allowed; }
#programTimelineWrap :deep(.lh-icons .lbl-select) { flex:0 0 48px; width:48px; }
#programTimelineWrap :deep(#lightRowWrap .lbl-btns > .light-mode-switch) { flex:0 0 auto; }
#programTimelineWrap :deep(.lbl-icon-btn) { flex:0 0 20px; height:20px; padding:0; box-sizing:border-box; border:1px solid #d6dbe4; border-radius:var(--ui-radius, 4px); background:#fff; font-size:9px; color:#475569; cursor:pointer; }
#programTimelineWrap :deep(.lbl-icon-btn:hover) { background:#eff6ff; border-color:var(--accent, #1d6bff); color:var(--accent, #1d6bff); }

/* 手动模式：灯光标题并进「全部灯」那一行的标签；＋ / ⇪ 靠右放在标题行 */
#programTimelineWrap :deep(.light-lane-row[data-lane="all"]:not(.auto) .light-lane-label) { min-height:56px; padding-top:6px !important; padding-bottom:6px !important; gap:4px !important; padding-left:16px !important; padding-right:8px !important; }
#programTimelineWrap :deep(.light-lane-row[data-lane="all"] .light-row-header) { align-items:center; }
#programTimelineWrap :deep(.light-lane-row[data-lane="all"]:not(.auto) .light-lane) { height:56px; }
#programTimelineWrap :deep(.lh-icons) { margin-left:auto; }
#programTimelineWrap :deep(.lh-tip) { font-style:normal; font-size:11px; color:var(--text-faint, #94a3b8); cursor:help; }

:deep(.light-cue-swap) { flex:none; padding:0 3px; border-radius:var(--ui-radius, 4px); background:#fff4e5; color:#b45309; font-size:10px; font-weight:700; line-height:14px; }

/* ===== 指令轨道横向缩放条 + 右侧舞蹈库拉长 ===== */
#programTimelineWrap { scrollbar-width:none; }
#programTimelineWrap::-webkit-scrollbar { display:none; }
.tl-zoombar { display:flex; align-items:center; gap:8px; margin-top:8px; padding:6px 10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:#fafbfc; user-select:none; }
.tl-zoombar.dimmed { opacity:.45; pointer-events:none; }
.tl-zb-ico { flex:none; color:#64748b; font-size:15px; line-height:1; }
.tl-zb-btn { flex:none; min-width:26px; height:26px; padding:0 6px; border-radius:var(--ui-radius, 4px); border:1px solid #d9dee7; background:#fff; color:#334155; font-size:13px; font-weight:700; line-height:1; cursor:pointer; }
.tl-zb-btn:hover { border-color:var(--accent); color:var(--accent); }
.tl-zb-btn.fit { font-size:12px; font-weight:600; padding:0 10px; }
.tl-zb-track { position:relative; flex:1; min-width:80px; height:22px; border-radius:var(--ui-radius, 4px); background:#e7ebf2; }
.tl-zb-thumb { position:absolute; top:2px; bottom:2px; left:0; min-width:28px; border-radius:var(--ui-radius, 4px); background:var(--accent); opacity:.88; cursor:grab; }
.tl-zb-thumb:active { cursor:grabbing; opacity:1; }
.tl-zb-h { position:absolute; top:0; bottom:0; width:14px; cursor:ew-resize; }
.tl-zb-h.l { left:0; }
.tl-zb-h.r { right:0; }
.tl-zb-h::after { content:''; position:absolute; top:5px; bottom:5px; left:6px; width:2px; border-radius:var(--ui-radius, 4px); background:rgba(255,255,255,.92); }
.tl-zb-lbl { flex:none; min-width:46px; text-align:right; font-size:12px; color:#475569; font-variant-numeric:tabular-nums; }
/* 缩放/滚动后轨道名固定在左边：行本身要撑满整条时间线的宽度，sticky 的标签才不会滚出它自己的行 */
#programTimelineWrap.tl-overflow :deep(.track-row) { width:max-content; min-width:100%; }
#programTimelineWrap :deep(.track-row > .track-label) { position:sticky; left:0; z-index:15; }
#programTimelineWrap .program-track-tools { position:sticky !important; left:0 !important; z-index:15; }
/* 播放头在最左边时：标签和圆点往右靠，不被固定的轨道名盖住 */
.program-playhead-overlay.near-left .program-playhead-tc { left:-4px; transform:none; }
.program-playhead-overlay.near-left .program-playhead-handle { left:-1px; transform:none; }
/* 舞蹈库页签：右栏跟左边主区域等高，舞蹈库列表占满剩下的高度（原来写死 420px，下面空一大块） */
.layout3 > .rightstack:has(.tabpanel[data-tabpanel="danceLib"].active:not(.floating)) { align-self:stretch; }
.layout3 > .rightstack:has(.tabpanel[data-tabpanel="danceLib"].active:not(.floating)) > .rightpanel:not(.inline-edit-panel) { flex:1 1 auto; display:flex; flex-direction:column; min-height:0; }
.rightpanel > .tabpanel[data-tabpanel="danceLib"].active:not(.floating) { flex:1 1 auto; display:flex; flex-direction:column; min-height:0; }
.rightpanel > .tabpanel[data-tabpanel="danceLib"].active:not(.floating) #danceLibList { flex:1 1 0; min-height:420px; max-height:none !important; }
.preview-with-side.material-split > .preview-main { flex:1 1 0; width:50%; }
.preview-with-side.material-split > :deep(.material-preview) { flex:1 1 0; height:388px; }
.floatbar { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; }
.program-track-tools { justify-content:center; }
#programTimelineWrap { scrollbar-width:none; }
#programTimelineWrap::-webkit-scrollbar { display:none; }
.track-size-presets { display:flex; align-items:center; justify-content:center; gap:5px; margin-top:8px; font-size:12px; }
.track-size-presets button { padding:4px 12px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text-dim); cursor:pointer; }
.track-size-presets button[aria-pressed="true"] { background:var(--accent); border-color:var(--accent); color:white; }
.material-library-column { flex:1 1 0; min-width:0; height:388px; }
.material-library-panel { display:flex !important; flex-direction:column; min-height:0; height:100%; box-sizing:border-box; padding:10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); overflow:hidden; }
.rightstack > div > .material-library-panel { height:600px; margin-bottom:12px; }
.material-library-panel #danceLibList { flex:1; min-height:50px; max-height:none !important; overflow:auto; }
.material-library-panel .library-selected-preview { height:100px; flex:none; margin-bottom:6px; }
.material-library-panel > input, .material-library-panel > select, .material-library-panel > button, .material-library-panel > .floatbar { flex-shrink:0; }
@media(max-width:1000px) { .preview-with-side.material-split { flex-wrap:wrap; } .preview-with-side.material-split > .preview-main, .preview-with-side.material-split > :deep(.material-preview) { flex-basis:100%; width:100%; } }
.program-access-settings :is(.access-map-summary,.access-mode-toggle,.access-settings-actions) { border-color:var(--border-soft); }
.program-access-settings :is(.access-map-change,.access-settings-actions .ghost) { background:var(--panel); color:var(--text-dim); border-color:var(--border); }
.program-access-settings .access-mode-toggle { background:var(--panel-2); }
.program-access-settings .access-mode-toggle .tab-pill.active { background:var(--panel); color:var(--accent); box-shadow:none; }
.program-access-settings #accessVenueBadge { color:var(--text-dim); }
:global(body.theme-dark) .program-access-settings .ic-head { background:var(--panel-2); color:var(--text); border-color:var(--border); }
.program-access-settings .access-map-summary { display:block; padding:0 0 12px; }
.access-map-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; font-size:11px; color:var(--text-dim); }
.access-current-map { display:grid; grid-template-columns:52px minmax(0,1fr); align-items:center; gap:4px 8px; padding:8px; border:1px solid var(--border); border-radius:var(--ui-radius); background:var(--panel-2); }
.access-map-thumb { grid-row:1 / 3; position:relative; flex:none; width:52px; height:42px; overflow:hidden; border:1px solid var(--border); border-radius:var(--ui-radius); }
.access-map-details { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }
.program-access-settings .access-map-details #accessVenueBadge { display:block; white-space:normal; overflow-wrap:anywhere; font-size:12px; font-weight:600; color:var(--text); line-height:1.4; }
.access-map-details>span { color:var(--text-dim); font-size:11px; white-space:nowrap; }
.access-map-details>span.ui-hint { color:var(--ui-hint-color); font-size:var(--ui-hint-size); }
.access-map-active { grid-column:2; justify-self:start; align-self:flex-start; flex:none; color:var(--ok); background:color-mix(in srgb,var(--ok) 12%,transparent); border-radius:var(--ui-radius); padding:1px 4px; font-size:10px; white-space:nowrap; }
.base-space-section { margin-top:14px; padding-top:12px; border-top:1px solid var(--border-soft); }
.base-space-section .base-space-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:0 0 8px; }
.base-space-section .space-grid { margin-top:0; }
:deep(.sync-rule-hint) { width:100%; margin:2px 0 0; }

/* Each robot keeps its track identity in formation and path editing. */
:deep(.robot-dot) { border-color:var(--robot-color,var(--accent)); color:var(--robot-color,var(--accent)); }
:deep(.robot-dot.ghost.stay) { background:color-mix(in srgb,var(--robot-color,var(--accent)) 12%,var(--panel)); }
.cue-modal-title>#modalCueFlow { flex:1; min-width:0; margin:0; padding:0; border:0; }
</style>

<style scoped>
.access-pending-mark { display:inline-flex; align-items:center; justify-content:center; width:15px; height:15px; margin-left:5px; border-radius:50%; background:#f26b3a; color:#fff; font-size:11px; font-weight:700; line-height:1; vertical-align:middle; }
#programTimelineWrap { border:1px solid #e1e5ed; border-radius:var(--ui-radius, 4px); background:#fff; scrollbar-color:#aab5c8 #eef1f6; }
#programTimelineWrap .program-track-tools { background:#fafbfc; border-color:#e1e5ed; }
#programTimelineWrap .program-track-tools > .track-size-presets { margin:0 0 0 8px; padding-left:12px; border-left:1px solid #e1e5ed; flex-shrink:0; gap:3px; }
#programTimelineWrap :deep(.track-row:not(:has(.ruler-lane))) { min-height:var(--editor-track-height,72px) !important; }
#programTimelineWrap :deep(.track-row:not(:has(.ruler-lane)) > .track-lane) { height:var(--editor-track-height,72px) !important; }
#programTimelineWrap :deep(.track-row:not(:has(.ruler-lane)) > .track-label) { min-height:var(--editor-track-height,72px) !important; }
#trackRows :deep(.track-block:not(.empty)) { height:calc(var(--editor-track-height,72px) - 10px) !important; }
#trackRows :deep(.track-block.empty) { top:5px !important; height:calc(var(--editor-track-height,72px) - 10px) !important; box-sizing:border-box; display:flex; align-items:center; border-radius:var(--ui-radius, 4px); }
#programTimelineWrap .track-size-presets > span { font-size:11px; color:#64748b; margin-right:5px; }
#programTimelineWrap .track-size-presets > button { height:28px; padding:0 10px; font-size:12px; border-radius:var(--ui-radius, 4px); }
#programTimelineWrap :deep(.track-row) { border-color:#e3e6ed; }
#programTimelineWrap :deep(.track-row > .track-label) { background:#f8f9fb; color:#344054; font-weight:600; }
#programTimelineWrap :deep(.track-lane) { min-width:calc(100% - 160px); }
#programTimelineWrap :deep(.track-lane:not(.ruler-lane)), #programTimelineWrap :deep(.track-row:nth-child(even) > .track-lane:not(.ruler-lane)) { background-color:#f1f4f8; background-image:repeating-linear-gradient(90deg,#f1f4f8 0 var(--time-band-width,40px),#f5f6f8 var(--time-band-width,40px) calc(var(--time-band-width,40px) * 2)); background-size:auto; background-position:0 0; }
#programTimelineWrap :deep(.track-row:not(:has(.ruler-lane))) { border-top-color:#e7ebf1; border-bottom-color:transparent; }
#trackRows :deep(.track-block.empty) { background:transparent; border-color:transparent; box-shadow:none; }
#trackRows :deep(.track-block:not(.empty):not(.transit)) { background:linear-gradient(180deg,var(--clip-fill),var(--clip-soft)) !important; color:var(--clip-ink) !important; border:1px solid var(--clip-edge); border-radius:var(--ui-radius, 4px); box-shadow:none; }
#trackRows :deep(.track-block.selected) { border-color:#f26b3a; box-shadow:inset 0 0 0 1px #f26b3a,0 0 0 2px #f26b3a22; }
#programTimelineWrap :deep(.music-clip) { border-radius:var(--ui-radius, 4px); border-color:#9ecfb4; background:#e9f5ed; color:#295d43; }
#programTimelineWrap :deep(.a-clip.trk1), #programTimelineWrap :deep(.a-clip.trk2) { top:5px; height:calc(var(--editor-track-height,72px) - 10px); border-radius:var(--ui-radius, 4px); }
#programTimelineWrap :deep(.a-clip.trk2) { display:flex; align-items:center; }
#programTimelineWrap :deep(.a-clip.trk1.manual) { background:#f1f8ed; border-color:#93c983; border-radius:var(--ui-radius, 4px); }
#programTimelineWrap :deep(.a-clip .a-wave) { top:18px; bottom:5px; height:auto; overflow:hidden; align-items:center; justify-content:space-between; gap:2px; padding:0 3px; }
#programTimelineWrap :deep(.a-clip .a-label) { top:2px; left:7px; line-height:14px; color:#354a31; font-size:10px; }
#programTimelineWrap :deep(.a-clip .a-wave .wb) { max-height:82%; background:#76a86b; border-radius:var(--ui-radius, 4px); width:1px; min-width:1px; flex:0 0 1px; }

/* Compact sidebar information, with one hierarchy and no nested separators. */
.ic-base .base-grid { grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px 12px; margin:0; }
.ic-base .base-grid :deep(>div) { display:grid; grid-template-columns:auto 1fr; align-items:baseline; gap:2px 6px; padding:0; border:0; min-width:0; }
.ic-base .base-grid :deep(.bi-top) { grid-column:1 / -1; gap:4px; white-space:nowrap; }
.ic-base .base-grid :deep(b) { margin:0; font-size:14px; font-weight:600; line-height:1.4; white-space:nowrap; }
.ic-base .base-grid :deep(small) { margin:0; font-size:11px; line-height:1.4; white-space:nowrap; }
.ic-base .base-grid :deep(.bi-status) { display:flex; align-items:center; flex-wrap:wrap; gap:6px; grid-column:1 / -1; padding-top:2px; }
.ic-base .base-grid :deep(.bi-status .bi-top) { flex:none; }
.ic-base .base-grid :deep(.bi-status b.tag) { margin:0; padding:0 5px; font-size:11px; font-weight:500; line-height:20px; }
.ic-base .base-grid :deep(.bi-status small) { flex:1; white-space:normal; font-size:var(--ui-hint-size); color:var(--ui-hint-color); }
.ic-base .base-slot-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:8px; padding-top:6px; border-top:1px solid var(--border-soft); color:var(--text); font-size:12px; font-weight:600; }
.ic-base :deep(.slotrow) { box-sizing:border-box; min-height:32px; margin:0; padding:2px 4px 2px 22px; border:0; }
.ic-base :deep(.slotrow .sn) { font-size:12px; font-weight:500; }
.ic-base :deep(.slotrow .slot-model) { box-sizing:border-box; width:112px; min-width:0; max-width:58%; min-height:28px; height:28px; padding:0 5px; border-color:var(--border-soft); background:var(--panel); }
.ic-base :deep(.slotrow .sdot) { width:8px; height:8px; border-radius:50%; }
.ic-base .base-space-section { margin-top:8px; padding-top:8px; border:0; }
.ic-base .base-space-section .base-space-heading { border:0; padding:0; margin:0 0 6px; font-size:12px; font-weight:600; color:var(--text); }
.ic-base .base-space-heading .base-space-auto { color:var(--text-dim); font-size:10px; font-weight:400; }
.ic-base .space-grid { gap:8px; margin:0; }
.ic-base .space-grid>div { padding:0; border:0; }
.ic-base .space-grid .bi-top { gap:0; white-space:nowrap; }
.ic-base .space-grid .bi-top i { display:none; }
.ic-base .space-grid .bi-top span { font-size:11px; }
.ic-base .space-grid b { margin-top:2px; color:var(--text); font-size:14px; font-weight:600; line-height:1.4; white-space:nowrap; }
.ic-base .space-grid b em { margin-left:3px; font-size:11px; font-weight:400; }
.program-access-settings .access-map-summary { padding:2px 0 0; border:0; }
.program-access-settings .access-current-map { grid-template-columns:44px minmax(0,1fr) 24px; padding:0; gap:8px; border:0; background:transparent; }
.program-access-settings .access-map-thumb { grid-row:auto; width:44px; height:38px; border:0; }
.program-access-settings .access-map-details { gap:3px; }
.program-access-settings .access-map-change { justify-content:center; width:24px; height:28px; padding:0; box-sizing:border-box; border:0; background:transparent; }
.program-access-settings .access-mode-toggle { margin:12px 0 8px; }
:deep(.access-summary-inline) { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:10px 0 2px; color:var(--text-dim); font-size:12px; }
:deep(.access-summary-inline strong) { font-weight:500; color:var(--ok); }
:deep(.access-summary-inline strong.pending) { color:var(--warn); }
:deep(#accessSyncSummary .sync-bar) { border:0; margin-top:10px; padding:0; }
:global(body.theme-dark) .ic-base .ic-head { background:var(--panel-2); color:var(--text); border-color:var(--border); }

.program-access-settings :deep(.access-section-title) { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:0; text-align:left; font-size:13px; font-weight:600; line-height:20px; color:var(--text); }
.program-access-settings :deep(.access-section-title>span) { color:var(--text-dim); font-size:11px; font-weight:400; }
.program-access-settings #accessConfigSummary { margin-top:16px; }
.program-access-settings :deep(#accessConfigSummary .access-pending-list) { margin-top:6px; }

.ic-base .base-robot-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:0 0 8px; }
.ic-base .base-slot-toggle { display:flex; align-items:center; gap:4px; min-width:0; min-height:28px; padding:0; border:0; background:transparent; color:var(--text); cursor:pointer; text-align:left; }
.ic-base .base-slot-toggle>svg { flex:none; color:var(--text-dim); transition:transform .15s; }
.ic-base .base-slot-toggle>svg.expanded { transform:rotate(90deg); }
.ic-base #baseRobotInfo { display:flex; align-items:baseline; flex-wrap:wrap; gap:3px 6px; min-width:0; }
.ic-base #baseRobotInfo :deep(span) { font-size:12px; }
.ic-base #baseRobotInfo :deep(b) { font-size:13px; font-weight:600; white-space:nowrap; }
.ic-base #baseRobotInfo :deep(small) { font-size:10px; color:var(--text-dim); white-space:nowrap; }
.ic-base .base-robot-heading .add-slot-btn { flex:none; width:auto; height:28px; min-height:28px; margin:0; padding:0 12px; font-size:12px; font-weight:500; white-space:nowrap; --el-color-primary:#4865f5; }
.ic-base #slotList { margin-bottom:8px; }
.ic-base :deep(.slotrow) { gap:6px; }
.ic-base :deep(.slotrow .slot-model) { width:104px; max-width:55%; }
.ic-base :deep(.slot-remove) { display:grid; place-items:center; flex:none; width:24px; height:28px; padding:0; border:0; border-radius:var(--ui-radius); color:var(--text-dim); background:transparent; cursor:pointer; }
.ic-base :deep(.slot-remove:hover) { color:var(--danger); background:color-mix(in srgb,var(--danger) 8%,transparent); }
.ic-base :deep(.slot-remove:disabled) { opacity:.4; cursor:not-allowed; }
.ic-base .base-grid { grid-template-columns:minmax(0,1fr); gap:6px; }
.ic-base .base-grid :deep(>div) { display:flex; align-items:center; flex-wrap:wrap; gap:6px; }
.ic-base .base-grid :deep(.bi-top) { margin-right:2px; }

.cue-map-toolbar>.map-tpl-controls { position:static; display:flex; align-items:center; flex:none; gap:6px; min-width:0; height:28px; }
.cue-map-toolbar>.map-tpl-controls select { width:184px; max-width:calc(100% - 90px); height:28px; padding:0 24px 0 8px; font-size:12px; font-weight:400; }
.cue-map-toolbar>.map-tpl-controls .map-zoom-btn { height:28px; min-height:28px; padding:0 8px; font-size:12px; font-weight:500; }

#programTransport { grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); }
#programTransport .timeline-controls { grid-column:2; grid-row:2; justify-self:center; }
#programTransport .transport-time { grid-column:1; grid-row:2; max-width:100%; overflow:hidden; text-overflow:ellipsis; }

.cue-map-toolbar { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px 12px; flex:none; min-width:0; }
.cue-map-toolbar>.cue-map-tools { padding:0; margin-left:auto; border:0; background:transparent; }
.cue-map-toolbar .map-zoom-controls { margin:0; }
.cue-operations>.cue-start-info { flex:none; max-height:180px; overflow-y:auto; margin:8px 12px 0; padding:6px 0; border:0; background:transparent; color:var(--ui-hint-color); font-size:var(--ui-hint-size); line-height:1.6; }
.cue-operations>.cue-start-info b { color:var(--text); font-size:12px; font-weight:600; }
.cue-operations>.cue-start-info .cue-hint,.cue-operations>.cue-start-info .cue-hint-count { color:var(--ui-hint-color); font-size:var(--ui-hint-size); }

.cue-operations>.cue-operation-alerts { flex:none; max-height:180px; overflow-y:auto; margin:8px 12px 0; }
.cue-operation-alerts :is(.cue-traj-warn,.cue-route-warn) { display:flex; flex-direction:column; align-items:flex-start; gap:4px; margin:0 0 6px; padding:6px 8px; border-color:color-mix(in srgb,var(--ui-hint-color) 35%,transparent); background:color-mix(in srgb,var(--ui-hint-color) 7%,var(--panel)); color:var(--ui-hint-color); font-size:var(--ui-hint-size); font-weight:400; line-height:1.6; }
.cue-operation-alerts :is(.cue-traj-warn,.cue-route-warn)>span { display:block; }

.cue-map-column>.stagewrap>.cue-map-tools { position:absolute; right:10px; bottom:10px; z-index:12; box-sizing:border-box; max-width:calc(100% - 20px); padding:6px; gap:6px; background:color-mix(in srgb,var(--panel) 96%,transparent); border:1px solid var(--border); box-shadow:var(--ui-overlay-shadow); }
.cue-map-column>.stagewrap>.cue-map-tools .map-zoom-controls { justify-content:flex-end; margin:0; }
.cue-template-settings { flex:none; min-width:0; margin:0; padding:12px; border-bottom:1px solid var(--border); }
.cue-template-settings>label { display:block; margin-bottom:8px; color:var(--text-dim); font-size:12px; }
.cue-template-settings .map-tpl-controls { position:static; display:flex; align-items:center; gap:8px; min-width:0; }
.cue-template-settings .map-tpl-controls select { flex:1; min-width:0; width:0; height:32px; font-weight:400; }
.cue-template-settings .map-tpl-controls button { flex:none; height:32px; min-height:32px; padding:0 12px; font-size:12px; font-weight:500; --el-color-primary:#4865f5; }
.cue-history-tools { display:flex; align-items:center; flex:none; gap:6px; margin-left:10px; }
.cue-history-tools button { display:inline-flex; align-items:center; justify-content:center; gap:4px; height:28px; min-height:28px; padding:0 8px; font-size:12px; white-space:nowrap; }
.cue-history-tools button:disabled { opacity:.4; cursor:not-allowed; }
@media(max-width:640px) { .cue-modal>.modal-head { flex-wrap:wrap; gap:8px; }.cue-history-tools { margin-left:0; }.cue-map-column>.stagewrap>.cue-map-tools .map-zoom-controls { gap:4px; }.cue-map-column>.stagewrap>.cue-map-tools .map-zoom-btn { padding:0 6px; } }

.cue-opening-template { position:absolute; left:10px; bottom:10px; z-index:12; box-sizing:border-box; max-width:calc(100% - 20px); padding:6px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:color-mix(in srgb,var(--panel) 96%,transparent); box-shadow:var(--ui-overlay-shadow); }
.cue-workspace.cue-map-only { grid-template-columns:minmax(0,1fr); }
.cue-opening-template>.map-tpl-controls { position:static; display:flex; gap:8px; align-items:center; min-width:0; }
.cue-opening-template>.map-tpl-controls select { width:184px; max-width:calc(100% - 104px); height:32px; font-weight:400; }
.cue-opening-template .apply-formation-btn { height:32px; padding:0 12px; font-size:12px; font-weight:500; --el-color-primary:#4865f5; }
@media(max-width:900px) { .cue-opening-template { bottom:58px; } }
@media(max-width:600px) { .cue-opening-template { bottom:94px; } }

/* Keep each robot's walking controls readable without a tall stack of fields. */
.cue-operations .path-panel { gap:8px; padding:0 12px 8px; }
.cue-operations :deep(.pb-toolbar) { gap:6px; padding:8px 0; border:0; }
.cue-operations :deep(.pb-play) { flex-direction:row; align-items:center; gap:8px; }
.cue-operations :deep(.pb-play-label) { flex:none; font-size:12px; }
.cue-operations :deep(.pb-play .pb-seg) { flex:1; }
.cue-operations :deep(.pb-sel) { min-height:24px; }
.cue-operations :deep(.pb-sel>.pb-link:last-child) { margin-left:auto; }
.cue-operations :deep(.path-card>.path-row) { padding:6px 8px; gap:6px; background:transparent; }
.cue-operations :deep(.path-row-name) { font-size:12px; }
.cue-operations :deep(.path-distance) { color:var(--text-dim); font-size:11px; font-variant-numeric:tabular-nums; }
.cue-operations :deep(.path-row .path-walk) { padding-top:0; border:0; }
.cue-operations :deep(.walk-ctl) { display:flex; flex-direction:column; align-items:stretch; gap:6px; }
.cue-operations :deep(.walk-fields) { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; width:100%; }
.cue-operations :deep(.walk-field) { display:flex; flex-direction:column; gap:4px; min-width:0; }
.cue-operations :deep(.walk-field>span) { color:var(--text-dim); font-size:11px; line-height:16px; }
.cue-operations :deep(.walk-field em) { font-size:10px; color:var(--text-faint); }
.cue-operations :deep(.walk-ctl .tb-step) { box-sizing:border-box; width:100%; max-width:none; min-width:0; height:28px; }
.cue-operations :deep(.walk-ctl .tb-step button) { width:24px; height:26px; }
.cue-operations :deep(.walk-ctl .tb-step input) { width:0; min-width:0; font-size:12px; }
.cue-operations :deep(.tb-presets.mini button) { min-height:28px; padding:2px 4px; font-size:11px; }
.cue-operations :deep(.path-segs) { padding:0 8px 8px; border:0; gap:4px; }
.cue-operations :deep(.path-segs-lab) { line-height:18px; }
.cue-operations :deep(.path-seg-list:not(.split) .path-seg-name) { display:none; }
.cue-operations :deep(.path-seg-list) { gap:6px; }

/* Formation-only timeline and a single inspector share the modal's draft. */
.cue-workspace { grid-template-columns:minmax(0,1fr) clamp(340px,31%,380px); }
.cue-operations { overflow-y:auto; overflow-x:hidden; }
.cue-operations>.formation-cue-timeline { margin:0; }
.cue-operations .path-panel { flex:none; overflow:visible; scrollbar-gutter:auto; padding:12px; gap:12px; }
.cue-map-column>.stagewrap { position:relative; flex:1 1 0; overflow:hidden; }
.cue-map-column>.stagewrap>.cue-map-tools { left:10px; right:10px; top:10px; bottom:auto; max-width:none; flex-direction:column; align-items:stretch; justify-content:flex-start; flex-wrap:nowrap; overflow:visible; }
.cue-map-main-tools { display:flex; align-items:center; gap:6px; min-width:0; overflow-x:auto; scrollbar-width:thin; }
.cue-map-safety-tools { display:flex; align-items:center; flex-wrap:wrap; gap:6px 10px; }
.cue-safety-radius,.cue-safety-option { display:inline-flex; align-items:center; flex:none; gap:5px; min-height:28px; color:var(--text-dim); font-size:11px; white-space:nowrap; }
.cue-safety-radius>span { display:flex; align-items:center; box-sizing:border-box; height:28px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); overflow:hidden; }
.cue-safety-radius input { width:62px; min-width:0; height:26px; box-sizing:border-box; padding:0 5px; border:0; background:transparent; color:var(--text); font:inherit; font-size:12px; }
.cue-safety-radius em { padding-right:6px; font-size:11px; font-style:normal; }
.cue-safety-option input { width:13px; height:13px; margin:0; accent-color:var(--accent); }
.cue-map-legend { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; margin-left:auto; }
.cue-map-legend>span { display:inline-flex; align-items:center; gap:4px; color:var(--text-dim); font-size:11px; white-space:nowrap; }
.cue-map-legend i { display:inline-block; width:10px; height:10px; border:1px solid; border-radius:var(--ui-radius,4px); }
.cue-map-column.cue-map-expanded { position:fixed; inset:12px; z-index:2100; padding:0; background:var(--panel); border:1px solid var(--border); border-radius:var(--ui-radius,4px); box-shadow:var(--ui-overlay-shadow); }
.cue-map-expanded>.stagewrap { min-height:0; }
:deep(.cue-safety-ranges) { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:1; overflow:visible; }
:deep(.cue-safety-ranges circle) { stroke:none; }
.cue-space-review,.cue-point-editor { position:absolute; bottom:10px; left:10px; z-index:13; box-sizing:border-box; width:min(420px,calc(100% - 20px)); padding:10px; background:color-mix(in srgb,var(--panel) 97%,transparent); border:1px solid var(--border); border-radius:var(--ui-radius,4px); box-shadow:var(--ui-overlay-shadow); }
.cue-space-review>header,.cue-point-editor>header { display:flex; align-items:center; gap:8px; margin-bottom:8px; font-size:12px; }
.cue-space-review header b,.cue-point-editor header b { font-size:13px; font-weight:600; }
.cue-space-review header>span { color:var(--ui-hint-color); font-size:11px; }
.cue-space-review header>span.passed { color:var(--ok); }
.cue-space-review header>button,.cue-point-editor header>button { display:grid; place-items:center; width:24px; height:24px; margin-left:auto; padding:0; border:0; border-radius:var(--ui-radius,4px); background:transparent; color:var(--text-dim); cursor:pointer; }
.cue-space-review-list { display:flex; flex-direction:column; gap:4px; max-height:150px; overflow-y:auto; }
.cue-space-review-list>button { padding:2px 0; border:0; background:transparent; color:var(--ui-hint-color); font-size:var(--ui-hint-size,10px); line-height:1.6; text-align:left; cursor:pointer; }
.cue-space-review-list>button:hover { text-decoration:underline; }
.cue-review-pass { margin:0; color:var(--ok); font-size:12px; }
.cue-review-note { margin:6px 0 0; color:var(--ui-hint-color); font-size:var(--ui-hint-size,10px); line-height:1.6; }
.cue-operations :deep(.cue-pose-fields),.cue-point-editor .cue-pose-fields { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
.cue-operations :deep(.cue-pose-fields label),.cue-point-editor .cue-pose-fields label { display:flex; flex-wrap:wrap; align-items:center; gap:4px; min-width:0; color:var(--text-dim); font-size:11px; }
.cue-operations :deep(.cue-pose-fields em),.cue-point-editor .cue-pose-fields em { font-style:normal; font-size:10px; }
.cue-operations :deep(.cue-pose-fields input),.cue-point-editor .cue-pose-fields input { box-sizing:border-box; flex-basis:100%; width:100%; min-width:0; height:28px; padding:0 6px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); font-size:12px; }
.cue-flow :deep(.cf-name[contenteditable]) { min-width:28px; padding:0 2px; border:1px solid transparent; border-radius:var(--ui-radius,4px); outline:0; cursor:text; }
.cue-flow :deep(.cf-name[contenteditable]:focus) { border-color:var(--accent); background:var(--panel); }
.cue-map-template { min-width:178px; flex:1; }
.cue-map-template .map-tpl-controls { display:flex; align-items:center; gap:6px; min-width:0; }
.cue-map-template .map-tpl-controls select { flex:1; min-width:80px; width:160px; max-width:220px; height:28px; font-size:12px; }
.cue-map-template .apply-formation-btn { flex:none; height:28px; min-height:28px; padding:0 8px; font-size:12px; }
.cue-map-tools .map-zoom-controls { flex:none; flex-wrap:nowrap; gap:4px; }
.cue-map-tools .map-zoom-btn { padding:0 6px; font-size:11px; }
.cue-operations :deep(.cue-inspector-top) { display:flex; align-items:center; flex:none; gap:8px; min-width:0; }
.cue-operations :deep(.cue-inspector-select) { box-sizing:border-box; flex:1; min-width:100px; width:0; height:28px; padding:0 8px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); font-size:12px; }
.cue-operations :deep(.cue-inspector-count),.cue-operations :deep(.cue-inspector-top .path-distance) { flex:none; color:var(--text-dim); font-size:11px; white-space:nowrap; }
.cue-operations :deep(.cue-inspector-top .path-reset-btn) { flex:none; margin:0; height:28px; min-height:28px; padding:0 8px; }
.cue-operations :deep(.path-card) { border:1px solid #e1e7ef; border-radius:6px; padding:0; background:#f4f8f7; box-shadow:none; }
.cue-operations :deep(.path-card:hover),.cue-operations :deep(.path-card.hl),.cue-operations :deep(.path-card.sel) { border-color:var(--robot-color,var(--accent)); box-shadow:none; }
.cue-operations :deep(.path-card>.cue-inspector-top) { padding:7px 10px; border-bottom:1px solid #e5eaf1; background:#fafbfd; }
.cue-operations :deep(.path-card-body) { display:flex; flex-direction:column; gap:12px; min-width:0; padding:10px; border-left:2px solid var(--robot-color,var(--accent)); }
.cue-operations :deep(.path-card-body>.path-row) { padding:0; }
.cue-operations :deep(.cue-inspector-select) { height:30px; border-color:#dce5ed; background:rgba(255,255,255,.65); color:#34465c; }
.cue-operations :deep(.cue-inspector-top .path-reset-btn) { height:30px; min-height:30px; border-color:#dce5ed; background:transparent; color:#65758d; }
.cue-operations :deep(.cue-pose-fields) { gap:8px; }
.cue-operations :deep(.cue-pose-field) { display:flex; flex-direction:column; gap:4px; min-width:0; color:#718097; font-size:11px; }
.cue-operations :deep(.path-card .cue-pose-fields .tb-step) { display:flex; box-sizing:border-box; width:100%; min-width:0; height:30px; border:1px solid #dce5ed; border-radius:var(--ui-radius,4px); background:rgba(255,255,255,.65); overflow:hidden; }
.cue-operations :deep(.path-card .cue-pose-fields .tb-step button) { flex:none; width:18px; height:28px; padding:0; border:0; background:transparent; color:#718097; font:inherit; font-size:13px; cursor:pointer; }
.cue-operations :deep(.path-card .cue-pose-fields .tb-step input) { flex:1; flex-basis:0; width:0; min-width:0; height:28px; box-sizing:border-box; padding:0 2px; border:0; background:transparent; color:#17619d; text-align:center; font-size:12px; font-weight:600; }
.cue-operations :deep(.walk-ctl) { display:grid; grid-template-columns:minmax(0,1fr) 142px; gap:8px; align-items:end; }
.cue-operations :deep(.walk-fields) { gap:8px; }
.cue-operations :deep(.tb-presets.mini) { grid-column:auto; align-self:end; }
.cue-operations :deep(.cue-pending-config) { display:flex; flex-direction:column; gap:12px; }
.cue-operations :deep(.cue-pending-value) { box-sizing:border-box; width:100%; min-width:0; height:28px; padding:0 8px; text-align:center; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel-2); color:var(--text-dim); font-size:12px; }
.cue-operations :deep(.cue-pending-config button:disabled),.cue-operations :deep(.cue-pending-config select:disabled) { opacity:.5; cursor:not-allowed; }
.cue-operations :deep(.path-card .walk-ctl) { grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; align-items:end; }
.cue-operations :deep(.path-card .walk-fields) { display:contents; }
.cue-operations :deep(.path-card .walk-field) { min-width:0; }
.cue-operations :deep(.path-card .walk-field>span) { color:#718097; font-size:11px; }
.cue-operations :deep(.path-card .walk-ctl .tb-step) { box-sizing:border-box; width:100%; height:30px; border-color:#dce5ed; background:rgba(255,255,255,.65); }
.cue-operations :deep(.path-card .walk-ctl .tb-step button) { width:18px; height:28px; background:transparent; color:#718097; }
.cue-operations :deep(.path-card .walk-ctl .tb-step input) { width:0; height:28px; padding:0 2px; background:transparent; color:#17619d; font-size:12px; font-weight:600; }
.cue-operations :deep(.path-card .tb-presets.mini) { grid-column:3; justify-self:stretch; width:100%; min-width:0; gap:3px; }
.cue-operations :deep(.path-card .tb-presets.mini button) { flex:1; min-width:0; min-height:30px; box-sizing:border-box; padding:2px; border:1px solid #dce5ed; border-radius:3px; background:transparent; font-size:11px; white-space:nowrap; }
.cue-operations :deep(.path-card input[type=number]) { appearance:textfield; }
.cue-operations :deep(.path-card input[type=number]::-webkit-inner-spin-button),.cue-operations :deep(.path-card input[type=number]::-webkit-outer-spin-button) { margin:0; appearance:none; }
.cue-operations :deep(.path-card .tb-presets.mini button.on) { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
.cue-operations :deep(.path-segs) { padding:0; gap:5px; }
.cue-operations :deep(.path-card .path-segs-lab) { color:#34465c; font-size:11px; line-height:18px; }
.cue-operations :deep(.path-seg-list.split .path-seg) { display:flex; flex-direction:column; align-items:stretch; gap:5px; min-width:0; }
.cue-operations :deep(.path-card .path-seg-name) { color:#718097; font-size:10px; }
.cue-operations :deep(.path-card .path-seg-toggle) { border-color:#dce5ed; border-radius:4px; background:#f8fafc; }
.cue-operations :deep(.path-card .path-seg-toggle button) { min-height:30px; padding:3px; color:#75839a; font-size:11px; }
.cue-operations :deep(.path-card .path-seg-toggle button.on) { border-radius:3px; background:var(--accent); color:#fff; }
.cue-operations :deep(.path-card .path-seg:hover) { border-color:transparent; background:transparent; }
.cue-operations>.cue-start-info { margin:0 12px 10px; padding:0; }
.cue-operations>.cue-start-info>summary { color:var(--text-dim); font-size:11px; }
.cue-flow :deep(.cf-add) { position:sticky; right:0; flex:none; display:inline-flex; align-items:center; justify-content:center; height:28px; margin-left:10px; padding:0 8px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--accent); font-size:12px; font-weight:500; white-space:nowrap; cursor:pointer; }
.cue-flow :deep(.cf-add:hover) { border-color:var(--accent); background:var(--accent-soft); }
@media(max-width:640px) { .cue-map-column { min-height:560px; }.cue-map-column>.stagewrap { min-height:300px; } }
</style>
