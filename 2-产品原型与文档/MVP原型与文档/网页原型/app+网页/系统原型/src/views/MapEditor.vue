<script setup>
import { computed, onBeforeUnmount, onMounted, onActivated, onDeactivated, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { hasPerm } from '../lib/authStore'
import { toast } from '../lib/proto'
import {
  findMap, ZONE_TYPES, zoneTypeOf, shapePathD, centroidOf, captureNaturalSize,
  rotateMap, setMapRotation, addZone, removeZone, addCorrection, removeCorrection, mapIsReady, addLight, removeLight,
} from '../lib/mapStore'
import LightBeamsOverlay from '../components/LightBeamsOverlay.vue'
import MapPerformanceHighlight from '../components/MapPerformanceHighlight.vue'
import VenueDeployDialog from '../components/VenueDeployDialog.vue'
import { FIXTURE_TYPES, fixtureType, fixtureStatus, capsOf, patchClashes, autoPatch } from '../lib/fixtureStore'
import { panDeg, tiltDeg } from '../lib/lightConsole'
import { canSimulate, pxToMeters, metersToPx, aimAngles, targetMeters, MOUNTS } from '../lib/lightSim'

const route = useRoute()
let workspaceActive=true
onActivated(()=>workspaceActive=true)
onDeactivated(()=>workspaceActive=false)
const map = computed(() => findMap(route.params.id))
const canEdit = computed(() => hasPerm('maps:upload'))

const mode = ref('zone') // 'zone' | 'correction' | 'light'
const zoneType = ref('entrance')
const tool = ref('free') // 'free' | 'line' | 'curve' | 'rect' | 'eraser'（rect 只在区域模式，eraser 只在修正模式）

watch(mode, (m) => {
  if (m === 'correction' && tool.value === 'rect') tool.value = 'free'
  if (m === 'zone' && tool.value === 'eraser') tool.value = 'free'
})

const svgEl = ref(null)
const drafting = ref(false)
const draftPoints = ref([])
const hoverPoint = ref(null)
const rectStart = ref(null)
const rectCurrent = ref(null)
const dragHandle = ref(null) // { kind, id, idx }
const selected = ref(null) // { kind, id }

// 撤销/重做：整张地图当前 zones/corrections/rotation 的快照栈，每次改动前存一份旧状态。
const undoStack = ref([])
const redoStack = ref([])
function snapshot() {
  return JSON.parse(JSON.stringify({ zones: map.value.zones, corrections: map.value.corrections, lights: map.value.lights || [], rotation: map.value.rotation, siteLength: map.value.siteLength, siteWidth: map.value.siteWidth, clearHeight: map.value.clearHeight }))
}
function pushHistory() {
  undoStack.value.push(snapshot())
  if (undoStack.value.length > 50) undoStack.value.shift()
  redoStack.value = []
}
function restore(snap) {
  map.value.zones.splice(0, map.value.zones.length, ...snap.zones)
  map.value.corrections.splice(0, map.value.corrections.length, ...snap.corrections)
  map.value.lights.splice(0, map.value.lights.length, ...(snap.lights || []))
  map.value.rotation = snap.rotation
  map.value.siteLength = snap.siteLength ?? null
  map.value.siteWidth = snap.siteWidth ?? null
  map.value.clearHeight = snap.clearHeight ?? null
}
function undo() {
  if (!undoStack.value.length) return
  redoStack.value.push(snapshot())
  restore(undoStack.value.pop())
  selected.value = null
}
function redo() {
  if (!redoStack.value.length) return
  undoStack.value.push(snapshot())
  restore(redoStack.value.pop())
  selected.value = null
}

function onImgLoad(e) { captureNaturalSize(map.value, e.target) }
function setSiteDimension(key, value) {
  if (!canEdit.value || !map.value) return
  const n = value === '' ? null : Number(value)
  pushHistory()
  map.value[key] = Number.isFinite(n) && n > 0 ? n : null
}
const viewBox = computed(() => `0 0 ${map.value?.naturalW || 1000} ${map.value?.naturalH || 1000}`)

function svgPoint(evt) {
  const svg = svgEl.value
  const pt = svg.createSVGPoint()
  pt.x = evt.clientX
  pt.y = evt.clientY
  const ctm = svg.getScreenCTM()
  if (!ctm) return [0, 0]
  const p = pt.matrixTransform(ctm.inverse())
  return [p.x, p.y]
}

function resetDraft() {
  drafting.value = false
  draftPoints.value = []
  hoverPoint.value = null
  rectStart.value = null
  rectCurrent.value = null
}

function finalizeFreeOrVertex() {
  const minPts = mode.value === 'zone' ? 3 : 2
  if (draftPoints.value.length < minPts) {
    toast(mode.value === 'zone' ? '区域至少需要 3 个点' : '至少需要 2 个点')
    resetDraft()
    return
  }
  pushHistory()
  if (mode.value === 'zone') addZone(map.value.id, { type: zoneType.value, tool: tool.value, points: [...draftPoints.value] })
  else addCorrection(map.value.id, { tool: tool.value === 'eraser' ? 'free' : tool.value, points: [...draftPoints.value], erase: tool.value === 'eraser' })
  resetDraft()
}

function finalizeRect() {
  if (!rectStart.value || !rectCurrent.value) { resetDraft(); return }
  const [x0, y0] = rectStart.value
  const [x1, y1] = rectCurrent.value
  if (Math.abs(x1 - x0) < 4 || Math.abs(y1 - y0) < 4) { resetDraft(); return }
  pushHistory()
  addZone(map.value.id, { type: zoneType.value, tool: 'rect', points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] })
  resetDraft()
}

const moveDrag = ref(null) // { kind, id, start, original }
const rotateDrag = ref(null) // { kind, id, centroid, startAngle, original }

function shapeOf(kind, id) {
  const list = kind === 'zone' ? map.value.zones : map.value.corrections
  return list.find(s => s.id === id)
}
function shapeBounds(points) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}
const selectedShape = computed(() => selected.value ? shapeOf(selected.value.kind, selected.value.id) : null)
const rotateHandlePos = computed(() => {
  if (!selectedShape.value || selected.value.kind !== 'zone') return null
  const b = shapeBounds(selectedShape.value.points)
  const cx = (b.minX + b.maxX) / 2
  const offset = Math.max(30, (b.maxY - b.minY) * 0.15)
  return [cx, b.minY - offset]
})

// 区域点在图形本体上按住拖动＝整体平移；拖右上方的小圆点＝绕中心整体旋转。修正线只支持拖顶点，不支持整体移动/旋转。
function onShapePointerDown(kind, id, e) {
  if (mode.value === 'light') return // 灯位模式：点在区域上也是放灯，交给画布处理
  e.stopPropagation()
  if (drafting.value) return
  selected.value = { kind, id }
  if (!canEdit.value || kind !== 'zone') return
  const shape = shapeOf(kind, id)
  if (!shape) return
  pushHistory()
  moveDrag.value = { kind, id, start: svgPoint(e), original: shape.points.map(p => [...p]) }
}
function startRotateDrag(e) {
  e.stopPropagation()
  if (!canEdit.value || !selectedShape.value) return
  pushHistory()
  const centroid = centroidOf(selectedShape.value.points)
  const p = svgPoint(e)
  rotateDrag.value = {
    kind: selected.value.kind, id: selected.value.id, centroid,
    startAngle: Math.atan2(p[1] - centroid[1], p[0] - centroid[0]),
    original: selectedShape.value.points.map(pt => [...pt]),
  }
}

function onCanvasPointerDown(e) {
  if (!canEdit.value || !map.value) return
  if (mode.value === 'light') { selected.value = null; onLightPointerDown(e); return }
  if (e.target.closest('.shape-handle')) return
  if (e.target.closest('.rotate-handle')) return
  if (e.target.closest('.finished-shape')) return // 交给该形状自己的 pointerdown 处理选中/移动
  selected.value = null
  const p = svgPoint(e)
  if (tool.value === 'rect') {
    if (mode.value !== 'zone') return
    rectStart.value = p; rectCurrent.value = p; drafting.value = true
  } else if (tool.value === 'free' || tool.value === 'eraser') {
    drafting.value = true
    draftPoints.value = [p]
  } else {
    drafting.value = true
    draftPoints.value = [...draftPoints.value, p]
  }
}
function onCanvasPointerMove(e) {
  const p = svgPoint(e)
  if (lightDrag.value) {
    const l = map.value.lights.find(x => x.id === lightDrag.value)
    if (l) { const [x, y] = pxToMeters(map.value, p[0], p[1]); l.x = round1(x); l.y = round1(y) }
    return
  }
  if (rotateDrag.value) {
    const { centroid, startAngle, original, kind, id } = rotateDrag.value
    const angle = Math.atan2(p[1] - centroid[1], p[0] - centroid[0])
    const delta = angle - startAngle
    const cos = Math.cos(delta), sin = Math.sin(delta)
    const shape = shapeOf(kind, id)
    if (shape) {
      shape.points = original.map(([x, y]) => {
        const dx = x - centroid[0], dy = y - centroid[1]
        return [centroid[0] + dx * cos - dy * sin, centroid[1] + dx * sin + dy * cos]
      })
    }
    return
  }
  if (moveDrag.value) {
    const dx = p[0] - moveDrag.value.start[0], dy = p[1] - moveDrag.value.start[1]
    const shape = shapeOf(moveDrag.value.kind, moveDrag.value.id)
    if (shape) shape.points = moveDrag.value.original.map(([x, y]) => [x + dx, y + dy])
    return
  }
  if (dragHandle.value) {
    const { kind, id, idx } = dragHandle.value
    const shape = shapeOf(kind, id)
    if (shape) shape.points.splice(idx, 1, p)
    return
  }
  if (!drafting.value) return
  if (tool.value === 'rect') rectCurrent.value = p
  else if (tool.value === 'free' || tool.value === 'eraser') draftPoints.value.push(p)
  else hoverPoint.value = p
}
function onCanvasPointerUp() {
  if (lightDrag.value) { lightDrag.value = null; return }
  if (rotateDrag.value) { rotateDrag.value = null; return }
  if (moveDrag.value) { moveDrag.value = null; return }
  if (dragHandle.value) { dragHandle.value = null; return }
  if (!drafting.value) return
  if (tool.value === 'rect') finalizeRect()
  else if (tool.value === 'free' || tool.value === 'eraser') finalizeFreeOrVertex()
  // line/curve：不在 pointerup 时结束，等双击/完成按钮/回车
}
function onCanvasDblClick() {
  if (drafting.value && (tool.value === 'line' || tool.value === 'curve')) finalizeFreeOrVertex()
}
function undoLastPoint() {
  draftPoints.value.pop()
  if (!draftPoints.value.length) drafting.value = false
}
function cancelDraft() { resetDraft() }

function onKeydown(e) {
  if(!workspaceActive) return
  if (!drafting.value) return
  if (e.key === 'Enter' && (tool.value === 'line' || tool.value === 'curve')) finalizeFreeOrVertex()
  if (e.key === 'Escape') resetDraft()
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

const draftPathD = computed(() => {
  if (!drafting.value) return ''
  if (tool.value === 'rect') {
    if (!rectStart.value || !rectCurrent.value) return ''
    const [x0, y0] = rectStart.value, [x1, y1] = rectCurrent.value
    return `M ${x0},${y0} L ${x1},${y0} L ${x1},${y1} L ${x0},${y1} Z`
  }
  if (tool.value === 'free' || tool.value === 'eraser') return shapePathD({ tool: 'free', points: draftPoints.value }, false)
  const pts = hoverPoint.value ? [...draftPoints.value, hoverPoint.value] : draftPoints.value
  return shapePathD({ tool: tool.value, points: pts }, false)
})
const draftStyle = computed(() => {
  if (tool.value === 'eraser') return { fill: 'none', stroke: 'rgba(120,120,120,.6)' }
  if (mode.value === 'zone') {
    const zt = zoneTypeOf(zoneType.value)
    return { fill: zt.fill, stroke: zt.stroke }
  }
  return { fill: 'none', stroke: '#111' }
})

function isSelected(kind, id) { return selected.value?.kind === kind && selected.value?.id === id }
function startHandleDrag(kind, id, idx, e) {
  e.stopPropagation()
  if (!canEdit.value) return
  pushHistory()
  dragHandle.value = { kind, id, idx }
}
function deleteShape(kind, id) {
  pushHistory()
  if (kind === 'zone') removeZone(map.value.id, id)
  else removeCorrection(map.value.id, id)
  if (selected.value?.kind === kind && selected.value?.id === id) selected.value = null
}

// ---- 灯位：点空白处放一台灯，按住灯拖动改位置；精确位置在左侧列表里按米填 ----
const selectedLightId = ref('')
const lightDrag = ref(null)
const round1 = v => Math.round(v * 10) / 10
const lightReady = computed(() => canSimulate(map.value))
function onLightPointerDown(e) {
  if (!lightReady.value) { toast('先在上面填好实际场地的长度和宽度，灯位才能按米换算'); return }
  const p = svgPoint(e)
  const hitR = Math.max(map.value.naturalW, map.value.naturalH) / 90 * 2.2
  const hit = map.value.lights.find(l => { const [x, y] = metersToPx(map.value, l.x, l.y); return Math.hypot(x - p[0], y - p[1]) < hitR })
  pushHistory()
  if (hit) { selectedLightId.value = hit.id; lightDrag.value = hit.id; return }
  const [x, y] = pxToMeters(map.value, p[0], p[1])
  const l = addLight(map.value.id, { x: round1(x), y: round1(y), height: Math.min(5, map.value.clearHeight || 3), mount: 'hang' })
  selectedLightId.value = l.id
}
function setLightField(l, key, value) {
  pushHistory()
  if (key === 'name' || key === 'mount' || key === 'type') l[key] = value
  else if (key === 'side') { if (value) l.side = value; else delete l.side }
  else { const n = Number(value); if (Number.isFinite(n) && n >= 0) l[key] = round1(n) }
}
// 接线：转换器 IP、第几路（Art-Net Universe，0 起）、灯上设的起始地址
function setPatch(l, key, value) {
  pushHistory()
  const p = { ...(l.patch || { node: '2.0.0.100', universe: 0, address: 1 }) }
  if (key === 'node') p.node = String(value).trim()
  else { const n = Math.round(Number(value)); if (Number.isFinite(n)) p[key] = key === 'address' ? Math.max(1, Math.min(512, n)) : Math.max(0, n) }
  l.patch = p
  l.identified = false
}
function autoPatchAll() {
  pushHistory()
  autoPatch([...map.value.lights].sort((a, b) => a.x - b.x), { node: map.value.lights[0]?.patch?.node })
  toast('已按从左到右重新排了接线：同一路接满 512 通道再换下一路')
}
const clashes = computed(() => patchClashes(map.value.lights || []))
const showDeploy = ref(false)
function deleteLight(id) {
  pushHistory()
  removeLight(map.value.id, id)
  if (selectedLightId.value === id) selectedLightId.value = ''
}
function resetLights() {
  if (!lightReady.value) { toast('先填写场地长度和宽度，再重置默认灯位'); return }
  pushHistory()
  const L = Number(map.value.siteLength), W = Number(map.value.siteWidth)
  const hangHeight = Math.min(4.5, Number(map.value.clearHeight) || 4.5)
  const stamp = Date.now()
  map.value.lights = [
    { name: '左前吊挂', x: round1(L * .25), y: round1(W * .85), height: hangHeight, mount: 'hang', type: 'mini18' },
    { name: '右前吊挂', x: round1(L * .75), y: round1(W * .85), height: hangHeight, mount: 'hang', type: 'mini18' },
    { name: '左侧落地', x: round1(L * .08), y: round1(W * .35), height: .5, mount: 'floor', type: 'par' },
    { name: '右侧落地', x: round1(L * .92), y: round1(W * .35), height: .5, mount: 'floor', type: 'par' },
  ].map((l, i) => ({ ...l, id: `L-reset-${stamp}-${i + 1}`, patch: { node: '2.0.0.100', universe: i, address: 1 } }))
  selectedLightId.value = ''
  toast('已重置为默认 4 盏灯和位置')
}
// 照向表演区中心时的估算角度，现场对参考点后再修正
function aimText(l) {
  if (!lightReady.value) return ''
  const [tx, ty] = targetMeters(map.value, 'center')
  const a = aimAngles(l, tx, ty)
  return `照向表演区中心：方位 ${Math.round(a.bearing)}°，下倾 ${Math.round(a.down)}°，光程 ${a.dist.toFixed(1)} m`
}
// 灯位模式下，所有灯都按"照向表演区中心"画一束示意光，摆位置时就能看到大概照成什么样
const previewStates = computed(() => {
  if (mode.value !== 'light' || !lightReady.value) return []
  const [x, y] = targetMeters(map.value, 'center')
  return map.value.lights.map(l => ({ light: l, x, y, bright: 0.75, color: [255, 214, 140], deg: 15 }))
})

function onRotateBtn(delta) { pushHistory(); rotateMap(map.value.id, delta) }
function onRotationDragStart() { pushHistory() }
function onRotationInput(e) { setMapRotation(map.value.id, Number(e.target.value)) }
function onRotationNumberChange(e) {
  pushHistory()
  setMapRotation(map.value.id, Number(e.target.value) || 0)
}
</script>

<template>
  <div v-if="map">
    <PageHeader :title="map.name" :crumbs="[{ label: '地图上传与处理', to: '/maps' }, { label: '标注' }]">
      <template #actions>
        <span class="ready-badge" :class="mapIsReady(map) ? 'ready' : 'draft'">{{ mapIsReady(map) ? '可用于节目编排' : '待完善：还没画表演区域' }}</span>
        <button type="button" class="btn small ghost" :disabled="!undoStack.length" @click="undo">↶ 撤销</button>
        <button type="button" class="btn small ghost" :disabled="!redoStack.length" @click="redo">↷ 重做</button>
        <button type="button" class="btn small ghost" @click="onRotateBtn(-90)">↺ 逆时针90°</button>
        <button type="button" class="btn small ghost" @click="onRotateBtn(90)">↻ 顺时针90°</button>
        <input class="rotation-input" type="number" :value="Math.round(map.rotation || 0)" min="0" max="359" @change="onRotationNumberChange">
        <input class="rotation-slider" type="range" min="0" max="359" :value="map.rotation || 0" @pointerdown="onRotationDragStart" @input="onRotationInput">
      </template>
    </PageHeader>

    <div class="editor-layout">
      <section class="panel editor-toolbar-panel">
        <div class="field">
          <label>绘制模式</label>
          <div class="tabs">
            <button type="button" class="tab" :class="{ active: mode === 'zone' }" @click="mode = 'zone'">标注区域</button>
            <button type="button" class="tab" :class="{ active: mode === 'correction' }" @click="mode = 'correction'">修正地图</button>
            <!-- 灯位模式暂不开放，恢复时放开这个按钮 -->
            <!-- <button type="button" class="tab" :class="{ active: mode === 'light' }" @click="mode = 'light'">灯位</button> -->
          </div>
        </div>

        <div class="field full map-size-card">
          <label>实际场地尺寸</label>
          <div class="map-size-grid">
            <label>长度（m）<input type="number" min="0" step="0.1" :value="map.siteLength || ''" @change="setSiteDimension('siteLength', $event.target.value)" placeholder="例如 12"></label>
            <label>宽度（m）<input type="number" min="0" step="0.1" :value="map.siteWidth || ''" @change="setSiteDimension('siteWidth', $event.target.value)" placeholder="例如 8"></label>
            <label>净高（m）<input type="number" min="0" step="0.1" :value="map.clearHeight || ''" @change="setSiteDimension('clearHeight', $event.target.value)" placeholder="可选"></label>
          </div>
          <p class="panel-note">用于节目编排中的现场场地校核；地图图片的像素尺寸不等于实际场地尺寸。</p>
        </div>

        <template v-if="mode === 'light'">
          <div class="field full">
            <label>灯位（{{ map.lights.length }}）</label>
            <p class="panel-note" v-if="!lightReady">先填上面的场地长度和宽度，灯位按米换算后才能放灯。</p>
            <p class="panel-note" v-else>在地图上点一下放一台灯，按住拖动调整；精确位置在下面按米填（以地图左上角为原点）。灯光仿真按这里的位置和高度估算照射角度。</p>
            <div class="light-list">
              <div class="light-row" v-for="(l, i) in map.lights" :key="l.id" :class="{ active: selectedLightId === l.id }" @click="selectedLightId = l.id">
                <div class="light-row-head">
                  <span class="light-no">{{ i + 1 }}</span>
                  <input class="light-name" :value="l.name" :disabled="!canEdit" @change="setLightField(l, 'name', $event.target.value)">
                  <button type="button" class="action-btn danger" v-if="canEdit" @click.stop="deleteLight(l.id)">删除</button>
                </div>
                <div class="light-grid">
                  <label>距左（m）<input type="number" step="0.1" min="0" :value="l.x" :disabled="!canEdit" @change="setLightField(l, 'x', $event.target.value)"></label>
                  <label>距上（m）<input type="number" step="0.1" min="0" :value="l.y" :disabled="!canEdit" @change="setLightField(l, 'y', $event.target.value)"></label>
                  <label>高度（m）<input type="number" step="0.1" min="0" :value="l.height" :disabled="!canEdit" @change="setLightField(l, 'height', $event.target.value)"></label>
                  <label>安装<select :value="l.mount" :disabled="!canEdit" @change="setLightField(l, 'mount', $event.target.value)"><option v-for="m in MOUNTS" :key="m.key" :value="m.key">{{ m.label }}</option></select></label>
                </div>
                <div class="light-grid light-grid-2">
                  <label class="span2">灯型<select :value="l.type" :disabled="!canEdit" @change="setLightField(l, 'type', $event.target.value)"><option v-for="t in FIXTURE_TYPES" :key="t.key" :value="t.key">{{ t.name }}</option></select></label>
                  <label class="span2">转换器 IP<input :value="l.patch?.node" :disabled="!canEdit" @change="setPatch(l, 'node', $event.target.value)"></label>
                  <label>第几路<input type="number" min="0" :value="l.patch?.universe" :disabled="!canEdit" @change="setPatch(l, 'universe', $event.target.value)"></label>
                  <label>地址<input type="number" min="1" max="512" :value="l.patch?.address" :disabled="!canEdit" @change="setPatch(l, 'address', $event.target.value)" :class="{ clash: clashes.has(l.id) }"></label>
                  <label class="span2 light-state">{{ clashes.has(l.id) ? '⚠ 和别的灯通道重叠' : [l.identified ? '✓ 已认灯' : '未认灯', fixtureType(l.type).caps.move ? (l.calib ? `✓ 已校准（水平 ${panDeg(l.calib.pan, fixtureType(l.type).pan)}°）` : '未校准') : ''].filter(Boolean).join(' · ') }}</label>
                </div>
                <div class="light-caps">{{ [...capsOf(l.type), ...(fixtureType(l.type).supported ? [] : [fixtureStatus(fixtureType(l.type)).text])].join(' · ') }}</div>
                <div class="light-aim">{{ aimText(l) }}</div>
              </div>
              <p class="panel-note" v-if="!map.lights.length && lightReady">还没有灯位</p>
            </div>
            <div class="light-tools">
              <button type="button" class="btn small primary" :disabled="!map.lights.length" @click="showDeploy = true">🔌 现场部署…</button>
              <button type="button" class="btn small ghost" v-if="canEdit" :disabled="!map.lights.length" @click="autoPatchAll">自动排接线</button>
              <button type="button" class="btn small ghost" v-if="canEdit" :disabled="!lightReady" @click="resetLights" title="恢复默认四盏灯及其位置">重置</button>
              <router-link class="btn small ghost" to="/fixtures">灯具库</router-link>
            </div>
            <p class="panel-note">灯位、灯型、接线、校准都存在这张地图上（场地档案）。到了现场点「现场部署」：连灯光台 → 同步灯位 → 逐台认灯 → 校准正前方。</p>
          </div>
        </template>

        <div class="field" v-if="mode === 'zone'">
          <label>区域类型</label>
          <div class="zone-type-list">
            <button
              type="button" class="zone-type-btn" v-for="zt in ZONE_TYPES" :key="zt.key"
              :class="{ active: zoneType === zt.key }" :style="{ '--zc': zt.stroke }"
              @click="zoneType = zt.key"
            >
              <span class="swatch" :style="{ background: zt.fill, borderColor: zt.stroke }"></span>{{ zt.label }}
            </button>
          </div>
        </div>

        <div class="field" v-if="mode !== 'light'">
          <label>画法</label>
          <div class="tabs">
            <button type="button" class="tab" :class="{ active: tool === 'free' }" @click="tool = 'free'">自由画笔</button>
            <button type="button" class="tab" :class="{ active: tool === 'line' }" @click="tool = 'line'">直线</button>
            <button type="button" class="tab" :class="{ active: tool === 'curve' }" @click="tool = 'curve'">曲线</button>
            <button type="button" class="tab" v-if="mode === 'zone'" :class="{ active: tool === 'rect' }" @click="tool = 'rect'">方形</button>
            <button type="button" class="tab" v-if="mode === 'correction'" :class="{ active: tool === 'eraser' }" @click="tool = 'eraser'">橡皮擦</button>
          </div>
          <p class="panel-note" v-if="tool === 'eraser'">按住鼠标拖动，擦掉划过的原图内容和之前画的修正线。</p>
          <p class="panel-note" v-else-if="tool === 'free'">按住鼠标拖动画出轮廓，松开自动完成{{ mode === 'zone' ? '（首尾自动闭合成区域）' : '' }}。</p>
          <p class="panel-note" v-else-if="tool === 'rect'">按住鼠标拖出一个矩形，松开即完成，可在下方列表选中后拖拽顶点调整。</p>
          <p class="panel-note" v-else>逐个点击添加节点，双击或按 Enter 完成{{ mode === 'zone' ? '（自动首尾相连）' : '' }}，按 Esc 取消。</p>
        </div>

        <div class="field" v-if="drafting && (tool === 'line' || tool === 'curve')">
          <button type="button" class="btn small ghost" @click="undoLastPoint">撤销上一点</button>
          <button type="button" class="btn small primary" @click="finalizeFreeOrVertex">完成绘制</button>
          <button type="button" class="btn small" @click="cancelDraft">取消</button>
        </div>

        <div class="field full" v-if="mode !== 'light'">
          <label>已标注区域（{{ map.zones.length }}）</label>
          <div class="shape-list">
            <div class="shape-row" v-for="z in map.zones" :key="z.id" :class="{ active: isSelected('zone', z.id) }" @click="selected = { kind: 'zone', id: z.id }">
              <span class="swatch" :style="{ background: zoneTypeOf(z.type).fill, borderColor: zoneTypeOf(z.type).stroke }"></span>
              <span class="shape-row-label">{{ zoneTypeOf(z.type).label }}</span>
              <button type="button" class="action-btn danger" v-if="canEdit" @click.stop="deleteShape('zone', z.id)">删除</button>
            </div>
            <p class="panel-note" v-if="!map.zones.length">还没有标注任何区域</p>
          </div>
        </div>

        <div class="field full" v-if="mode !== 'light'">
          <label>修正线（{{ map.corrections.length }}）</label>
          <div class="shape-list">
            <div class="shape-row" v-for="c in map.corrections" :key="c.id" :class="{ active: isSelected('correction', c.id) }" @click="selected = { kind: 'correction', id: c.id }">
              <span class="swatch line-swatch"></span>
              <span class="shape-row-label">修正线</span>
              <button type="button" class="action-btn danger" v-if="canEdit" @click.stop="deleteShape('correction', c.id)">删除</button>
            </div>
            <p class="panel-note" v-if="!map.corrections.length">还没有修正线</p>
          </div>
        </div>
      </section>

      <section class="panel editor-canvas-panel">
        <div class="editor-canvas-outer">
          <div class="editor-canvas-rotate" :style="{ transform: `rotate(${map.rotation || 0}deg)` }">
            <img class="editor-img" :src="map.imageUrl" :alt="map.name" @load="onImgLoad">
            <svg
              ref="svgEl" class="editor-svg" :viewBox="viewBox" preserveAspectRatio="xMidYMid slice"
              @pointerdown="onCanvasPointerDown" @pointermove="onCanvasPointerMove" @pointerup="onCanvasPointerUp" @dblclick="onCanvasDblClick"
            >
              <MapPerformanceHighlight :map="map" :selected-id="selected?.kind === 'zone' ? selected.id : ''" />
              <path v-for="c in map.corrections" :key="c.id" class="finished-shape"
                :d="shapePathD(c, false)" fill="none" :stroke="c.erase ? '#fff' : '#111'" :stroke-width="c.erase ? 16 : 4" stroke-linecap="round" stroke-linejoin="round"
                :opacity="isSelected('correction', c.id) ? 1 : 0.9"
                @pointerdown="onShapePointerDown('correction', c.id, $event)"
              />
              <g v-for="z in map.zones" :key="z.id">
                <path class="finished-shape"
                  :d="shapePathD(z, true)" :fill="z.type === 'performance' ? 'transparent' : zoneTypeOf(z.type).fill" :stroke="z.type === 'performance' ? 'none' : zoneTypeOf(z.type).stroke"
                  :stroke-width="isSelected('zone', z.id) ? 5 : 2.5"
                  :style="{ cursor: canEdit ? 'move' : 'pointer' }"
                  @pointerdown="onShapePointerDown('zone', z.id, $event)"
                />
                <text v-if="z.type !== 'performance'" :x="centroidOf(z.points)[0]" :y="centroidOf(z.points)[1]" text-anchor="middle" dominant-baseline="middle"
                  :fill="zoneTypeOf(z.type).stroke" font-size="30" font-weight="800"
                  style="paint-order: stroke; stroke: #fff; stroke-width: 5px; pointer-events: none;"
                >{{ zoneTypeOf(z.type).label }}</text>
              </g>

              <!-- 选中形状的可拖拽顶点 -->
              <template v-if="selectedShape">
                <circle
                  v-for="(pt, i) in selectedShape.points"
                  :key="i" class="shape-handle" :cx="pt[0]" :cy="pt[1]" r="9"
                  @pointerdown="startHandleDrag(selected.kind, selected.id, i, $event)"
                />
              </template>

              <!-- 区域整体旋转手柄（只有区域支持，修正线不支持） -->
              <template v-if="rotateHandlePos">
                <line
                  :x1="centroidOf(selectedShape.points)[0]" :y1="centroidOf(selectedShape.points)[1]"
                  :x2="rotateHandlePos[0]" :y2="rotateHandlePos[1]"
                  stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="4 3"
                />
                <circle class="rotate-handle" :cx="rotateHandlePos[0]" :cy="rotateHandlePos[1]" r="10" @pointerdown="startRotateDrag" />
              </template>

              <!-- 画draft预览 -->
              <path v-if="drafting && tool !== 'free' && tool !== 'eraser'" :d="draftPathD" :fill="mode === 'zone' ? draftStyle.fill : 'none'" :stroke="draftStyle.stroke" stroke-width="3" stroke-dasharray="8 6" />
              <path v-if="drafting && tool === 'free'" :d="draftPathD" :fill="mode === 'zone' ? draftStyle.fill : 'none'" :stroke="draftStyle.stroke" stroke-width="3" />
              <path v-if="drafting && tool === 'eraser'" :d="draftPathD" fill="none" :stroke="draftStyle.stroke" stroke-width="16" stroke-linecap="round" />
              <template v-if="drafting && (tool === 'line' || tool === 'curve')">
                <circle v-for="(pt, i) in draftPoints" :key="'dp' + i" :cx="pt[0]" :cy="pt[1]" r="6" :fill="draftStyle.stroke" />
              </template>
            </svg>
            <LightBeamsOverlay v-if="lightReady && (mode === 'light' || map.lights.length)" :map="map" :lights="map.lights" :states="previewStates" :selected-id="mode === 'light' ? selectedLightId : ''" />
          </div>
        </div>
      </section>
    </div>
    <VenueDeployDialog v-if="showDeploy" :map="map" @close="showDeploy = false" />
  </div>
  <div v-else class="empty-table" style="margin:24px;">地图不存在</div>
</template>

<style scoped>
.editor-layout { display: grid; grid-template-columns: 300px minmax(0,1fr); gap: 16px; padding: 0 16px 24px; align-items: start; }
.editor-layout > .panel + .panel { margin-top: 0; }
.editor-toolbar-panel { display: flex; flex-direction: column; gap: 4px; max-height: calc(100vh - 90px); overflow-y: auto; }
.editor-canvas-panel { padding: 20px; }
.editor-canvas-outer { overflow: visible; display: flex; align-items: center; justify-content: center; padding: 40px 10px; }
.editor-canvas-rotate { position: relative; width: 100%; max-width: 900px; transition: transform .2s ease; }
.editor-img { width: 100%; height: auto; display: block; border-radius: var(--ui-radius, 4px); }
.editor-svg { position: absolute; inset: 0; width: 100%; height: 100%; cursor: crosshair; touch-action: none; }
.finished-shape { cursor: pointer; }
.shape-handle { fill: #fff; stroke: var(--accent); stroke-width: 2.5; cursor: grab; }
.rotate-handle { fill: var(--accent); stroke: #fff; stroke-width: 2; cursor: alias; }
.ready-badge { padding: 4px 10px; border-radius: var(--ui-radius, 4px); font-size: 11.5px; font-weight: 700; border: 1px solid; }
.ready-badge.ready { color: var(--ok); border-color: rgba(61,220,132,.4); background: rgba(61,220,132,.12); }
.ready-badge.draft { color: var(--warn); border-color: rgba(255,122,26,.4); background: rgba(255,122,26,.12); }
.rotation-input { width: 56px; background: var(--panel-2); border: 1px solid var(--border); color: var(--text); border-radius: var(--ui-radius, 4px); padding: 5px 6px; font-size: 12px; }
.rotation-slider { width: 120px; }
.zone-type-list { display: flex; flex-direction: column; gap: 6px; }
.zone-type-btn {
  display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: var(--ui-radius, 4px); border: 1px solid var(--border);
  background: #fff; font-size: 12.5px; color: var(--text-dim); text-align: left;
}
.zone-type-btn.active { border-color: var(--zc); color: var(--text); background: var(--panel-2); font-weight: 700; }
.swatch { display: inline-block; width: 14px; height: 14px; border-radius: var(--ui-radius, 4px); border: 1.5px solid; flex-shrink: 0; }
.line-swatch { background: #111; border-color: #111; }
.shape-list { display: flex; flex-direction: column; gap: 6px; max-height: 160px; overflow-y: auto; }
.shape-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: var(--ui-radius, 4px); cursor: pointer; }
.shape-row:hover { background: var(--panel-2); }
.shape-row.active { background: var(--accent-soft); }
.shape-row-label { flex: 1; font-size: 12.5px; color: var(--text); }
.light-list { display: flex; flex-direction: column; gap: 8px; margin-top: 6px; }
.light-row { padding: 8px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel); cursor: pointer; }
.light-row.active { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.light-row-head { display: flex; align-items: center; gap: 6px; }
.light-no { width: 20px; height: 20px; border-radius: 50%; background: #0f172a; color: #fff; font-size: 11px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.light-name { flex: 1; min-width: 0; padding: 4px 6px; border: 1px solid transparent; border-radius: var(--ui-radius, 4px); background: transparent; color: var(--text); font-size: 12.5px; font-weight: 700; }
.light-name:hover, .light-name:focus { border-color: var(--border); background: var(--panel-2); }
.light-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; margin-top: 6px; }
.light-grid label { color: var(--text-faint); font-size: 10px; }
.light-grid input, .light-grid select { width: 100%; box-sizing: border-box; margin-top: 3px; padding: 5px 4px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel); color: var(--text); font-size: 11.5px; }
.light-aim { margin-top: 6px; font-size: 11px; color: var(--text-dim); }
.light-grid-2 { grid-template-columns: repeat(4, 1fr); }
.light-grid-2 .span2 { grid-column: span 2; }
.light-grid input.clash { border-color: #e74c3c; color: #c0392b; }
.light-state { align-self: end; font-size: 10.5px; color: var(--text-dim); padding-bottom: 6px; }
.light-caps { margin-top: 5px; font-size: 10.5px; color: var(--text-faint); }
.light-tools { display: flex; gap: 6px; flex-wrap: wrap; margin: 10px 0 4px; }
.map-size-card { padding:10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.map-size-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
.map-size-grid label { color:var(--text-faint); font-size:10px; }
.map-size-grid input { width:100%; box-sizing:border-box; margin-top:4px; padding:6px 5px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel); color:var(--text); font-size:11.5px; }
</style>
