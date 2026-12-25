<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { OrthographicCamera, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { keyframeSkeleton } from '../lib/keyframeSkeleton'
import { MAX_KEYFRAME_GROUND_OFFSET } from '../lib/motionGenerationLimits'

const props = defineProps({
  skeleton: Object,
  value: Object,
  placedKeys: { type: Array, default: () => [] },
  time: { type: Number, default: 0 },
  initialFrame: Boolean,
  ordinal: Number,
  imageUrl: String,
  motionFrame: Object,
  view: { type: String, default: 'orbit' },
})
const emit = defineEmits(['change', 'select-key'])

const origin = { x: 0, z: 0, yaw: 0 }
const standingReference = {
  spatial: true, center: [0, -.91, 0], head: [0, -1.62, .02], shoulders: [0, -1.42, 0],
  points: [
    [0, -1.42, 0], [0, -.91, 0],
    [-.18, -1.42, 0], [-.24, -1.15, .01], [-.26, -.91, .04],
    [.18, -1.42, 0], [.24, -1.15, .01], [.26, -.91, .04],
    [-.11, -.91, 0], [-.13, -.49, .03], [-.14, -.06, 0], [-.14, 0, .15],
    [.11, -.91, 0], [.13, -.49, .03], [.14, -.06, 0], [.14, 0, .15],
  ],
  bones: [[0, 1], [0, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7],
    [1, 8], [8, 9], [9, 10], [10, 11], [1, 12], [12, 13], [13, 14], [14, 15]],
}
const standingPoints = new Map(standingReference.points.entries())
const fields = [
  { key: 'x', label: 'X', unit: '米', step: .1 },
  { key: 'z', label: 'Z', unit: '米', step: .1 },
  { key: 'yaw', label: '朝向', unit: '°', step: 1 },
]
const scene = ref(null)
const motionCanvas = ref(null)
const dimensions = ref({ width: 0, height: 0 })
const isOrbit = computed(() => props.view === 'orbit')
const orbit = ref({ azimuth: .65, elevation: .55 })
const zoom = ref(1)
const offset = ref({ x: 0, y: 0 })
const draft = ref(null)
const hoveredBody = ref('')
const placement = computed(() => draft.value ?? props.value ?? origin)
const selectedLocation = computed(() => ({
  id: props.initialFrame ? null : 'selected', time: props.time, ordinal: props.ordinal, placement: placement.value,
}))
const groundLimit = MAX_KEYFRAME_GROUND_OFFSET
const metersPerGridCell = .5
const fitRadius = computed(() => groundLimit * (isOrbit.value ? Math.SQRT2 : 1))
const pixelsPerMeter = computed(() =>
  Math.max(12, Math.min(dimensions.value.width / 2 - 26, dimensions.value.height / 2 - 24)) / fitRadius.value * zoom.value)
const gridStep = computed(() => pixelsPerMeter.value * metersPerGridCell)
const footprintRadius = computed(() => isOrbit.value ? .36 : .21)
const footprintWidth = computed(() => pixelsPerMeter.value * 2 * footprintRadius.value)
const footprintHeight = computed(() => footprintWidth.value * (isOrbit.value ? Math.sin(orbit.value.elevation) : 1))
const arrowSize = computed(() => pixelsPerMeter.value * .27)
let drag, observer
const projectionPoint = new Vector3(), pointer = new Vector2(), intersection = new Vector3()
const raycaster = new Raycaster(), ground = new Plane(new Vector3(0, 1, 0))
const camera = computed(() => {
  const { width, height } = dimensions.value
  const scale = pixelsPerMeter.value
  const halfWidth = Math.max(1, width) / (scale * 2), halfHeight = Math.max(1, height) / (scale * 2)
  const distance = groundLimit * 4
  const { azimuth, elevation } = orbit.value
  const next = new OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, .01, distance * 4)
  next.position.setFromSphericalCoords(distance, Math.PI / 2 - elevation, azimuth)
  next.lookAt(0, 0, 0)
  next.updateMatrixWorld()
  return next
})

function project(x, y, z) {
  const { width, height } = dimensions.value
  const shift = offset.value
  if (!isOrbit.value) return [width / 2 + x * pixelsPerMeter.value + shift.x, height / 2 - z * pixelsPerMeter.value + shift.y]
  const point = projectionPoint.set(x, y, z).project(camera.value)
  return [width * (point.x + 1) / 2 + shift.x, height * (1 - point.y) / 2 + shift.y]
}
function groundPoint({ x, z }) {
  const [left, top] = project(x, 0, z)
  return { left: left + 'px', top: top + 'px' }
}
const planGrid = computed(() => {
  const [left, top] = project(-groundLimit, 0, groundLimit)
  const size = 2 * groundLimit * pixelsPerMeter.value + 'px'
  return { left: left + 'px', top: top + 'px', width: size, height: size }
})
const groundAxisEnds = [
  { name: '+X', point: [groundLimit, 0, 0] },
  { name: '+Z', point: [0, 0, groundLimit] },
]
const heightAxis = { name: '+Y', point: [0, 1.9, 0] }
const axisTags = computed(() => {
  const { width, height } = dimensions.value
  const [originX, originY] = project(0, 0, 0)
  const axes = isOrbit.value ? [...groundAxisEnds, heightAxis] : groundAxisEnds
  return axes.flatMap(({ name, point }) => {
    const [endX, endY] = project(...point)
    const dx = endX - originX, dy = endY - originY
    const within = (start, delta, size) => delta ? ((delta > 0 ? size - 14 : 14) - start) / delta : 1
    const fraction = Math.min(1, within(originX, dx, width), within(originY, dy, height))
    const x = originX + dx * fraction, y = originY + dy * fraction
    return fraction >= 0 && x >= 12 && x <= width - 12 && y >= 12 && y <= height - 12
      ? [{ name, style: { left: x + 'px', top: y + 'px' } }] : []
  })
})
function placementLabel({ id, time, ordinal }) {
  const label = id === null ? '起点 · 0 秒' : `${time}s`
  return ordinal ? `${ordinal} · ${label}` : label
}
function orbitActor(key, skeleton, active) {
  const reference = !skeleton
  const body = skeleton || standingReference
  const points = skeleton?.points || standingPoints
  const vertical = [...points.values()].map(([, y]) => y)
  const floor = Math.max(...vertical), top = Math.min(...vertical)
  const units = body.spatial ? 1 : 1.65 / Math.max(1, floor - top)
  const { x: anchorX, z: anchorZ, yaw } = key.placement
  const angle = yaw * Math.PI / 180
  const cos = Math.cos(angle), sin = Math.sin(angle)
  const place = ([rawX, y, rawZ]) => {
    const x = (rawX - body.center[0]) * units, z = (rawZ - body.center[2]) * units
    return project(anchorX + x * cos + z * sin, (floor - y) * units, anchorZ + z * cos - x * sin)
  }
  const [left, headTop] = place(body.head || [body.center[0], top, body.center[2]])
  return {
    ...key, active, reference, body, points, place, left, top: headTop - 14,
    label: placementLabel(key),
  }
}
const referenceBodies = computed(() => props.placedKeys.map(key => ({ key, skeleton: keyframeSkeleton(key.pose) })))
const orbitActors = computed(() => {
  if (!isOrbit.value) return []
  return [
    orbitActor(selectedLocation.value, props.skeleton, true),
    ...referenceBodies.value.map(({ key, skeleton }) => orbitActor(key, skeleton, false)),
  ]
})
const orbitLabels = computed(() => {
  const { width, height } = dimensions.value
  const labels = []
  for (const actor of orbitActors.value) {
    const left = Math.min(Math.max(44, actor.left), Math.max(44, width - 44))
    const preferred = Math.min(Math.max(24, actor.top), Math.max(24, height - 12))
    const top = Array.from({ length: orbitActors.value.length * 2 + 1 }, (_, i) =>
      preferred + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 22)
      .find(y => y >= 24 && y <= height - 12 && labels.every(label => Math.abs(left - label.left) >= 80 || Math.abs(y - label.top) >= 22))
    labels.push({ ...actor, left, top: top ?? preferred })
  }
  return labels
})
function headingPosition({ x, z, yaw }) {
  const radians = yaw * Math.PI / 180
  const arrowDistance = footprintRadius.value + .11
  const [baseX, baseY] = project(x, 0, z)
  const [endX, endY] = project(x + Math.sin(radians) * arrowDistance, 0, z + Math.cos(radians) * arrowDistance)
  const separation = Math.hypot(endX - baseX, endY - baseY)
  const hitSize = Math.max(6, Math.min(Math.max(28, arrowSize.value + 8), separation * 1.65)) + 'px'
  return {
    left: endX + 'px',
    top: endY + 'px',
    width: hitSize,
    height: hitSize,
  }
}
const headingPoint = computed(() => headingPosition(placement.value))
const thumbnailPosition = computed(() => {
  const { width, height } = dimensions.value
  const [x, y] = project(placement.value.x, 0, placement.value.z)
  if (!props.imageUrl || x < 0 || x > width || y < 0 || y > height) return null
  const gap = Math.max(29, footprintWidth.value / 2 + 10)
  const left = x + gap + 78 <= width ? x + gap : Math.max(6, x - gap - 72)
  return { left: left + 'px', top: Math.max(6, Math.min(height - 88, y - 41)) + 'px' }
})

const round = value => Number(value.toFixed(2)) || 0
const groundCoordinate = value => round(Math.max(-groundLimit, Math.min(groundLimit, value)))
function updatePlacement(previous, axis, value) {
  return { ...previous, [axis]: axis === 'yaw' ? ((Math.round(value % 360) + 540) % 360) - 180 : groundCoordinate(value) }
}
function editField(axis, event) {
  const field = event.target
  if (!Number.isFinite(field.valueAsNumber)) { field.value = placement.value[axis]; return }
  const next = updatePlacement(placement.value, axis, field.valueAsNumber)
  field.value = next[axis]
  emit('change', next)
}
function nudgeField(field, direction) {
  emit('change', updatePlacement(placement.value, field.key, placement.value[field.key] + field.step * direction))
}

function pointerOnGround(event) {
  const bounds = scene.value.getBoundingClientRect()
  const { width, height } = dimensions.value
  const x = event.clientX - bounds.left - scene.value.clientLeft - offset.value.x
  const y = event.clientY - bounds.top - scene.value.clientTop - offset.value.y
  if (!isOrbit.value) return { x: (x - width / 2) / pixelsPerMeter.value, z: (height / 2 - y) / pixelsPerMeter.value }
  pointer.set(2 * x / width - 1, 1 - 2 * y / height)
  raycaster.setFromCamera(pointer, camera.value)
  return raycaster.ray.intersectPlane(ground, intersection) ? { x: intersection.x, z: intersection.z } : null
}
function distanceToSegment(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay
  const fraction = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(x - ax - fraction * dx, y - ay - fraction * dy)
}
function orbitActorAt(event) {
  const bounds = scene.value.getBoundingClientRect()
  const x = event.clientX - bounds.left - scene.value.clientLeft
  const y = event.clientY - bounds.top - scene.value.clientTop
  let closest, distance = 13
  for (const actor of orbitActors.value) {
    const { place, body, points } = actor
    for (const [a, b] of body.bones) {
      const gap = distanceToSegment(x, y, place(points.get(a)), place(points.get(b)))
      if (gap < distance) { distance = gap; closest = actor }
    }
    if (body.head) {
      const [hx, hy] = place(body.head)
      const gap = Math.hypot(x - hx, y - hy)
      if (gap < distance) { distance = gap; closest = actor }
    }
  }
  return closest
}
function beginSceneDrag(event) {
  if (!isOrbit.value) return
  const actor = orbitActorAt(event)
  startDrag(actor?.active ? 'position' : 'orbit', event, actor)
}
function moveScenePointer(event) {
  if (drag) moveDrag(event)
  else if (isOrbit.value) {
    const actor = orbitActorAt(event)
    hoveredBody.value = actor ? actor.active ? 'active' : 'selectable' : ''
  }
}
function zoomGrid(event) {
  const { width, height } = dimensions.value
  if (drag || !width || !height || !event.deltaY) return
  const wheelPixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1)
  const next = Math.max(.4, Math.min(4, zoom.value * Math.exp(-wheelPixels * .0015)))
  if (next === zoom.value) return
  const bounds = scene.value.getBoundingClientRect()
  const scaleChange = next / zoom.value
  const anchorX = event.clientX - bounds.left - scene.value.clientLeft - width / 2
  const anchorY = event.clientY - bounds.top - scene.value.clientTop - height / 2
  const zoomOffset = (anchor, previous, size) => {
    const limit = size / 2 * Math.max(0, next - 1)
    return Math.max(-limit, Math.min(limit, anchor + (previous - anchor) * scaleChange))
  }
  offset.value = { x: zoomOffset(anchorX, offset.value.x, width), y: zoomOffset(anchorY, offset.value.y, height) }
  zoom.value = next
}
function startDrag(mode, event, actor = null) {
  if (event.button !== 0 || drag) return
  const hit = mode === 'orbit' ? null : pointerOnGround(event)
  if (mode !== 'orbit' && !hit) return
  drag = {
    mode, id: event.pointerId, initial: placement.value, hit, angles: orbit.value, actor, moved: false,
    startX: event.clientX, startY: event.clientY,
  }
  event.currentTarget.setPointerCapture(event.pointerId)
}
function moveDrag(event) {
  if (drag?.id !== event.pointerId) return
  const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY
  if (!drag.moved && Math.hypot(dx, dy) < 3) return
  drag.moved = true
  if (drag.mode === 'orbit') {
    orbit.value = {
      azimuth: drag.angles.azimuth - dx * .012,
      elevation: Math.max(.28, Math.min(1.45, drag.angles.elevation + dy * .009)),
    }
    return
  }
  const hit = pointerOnGround(event)
  if (!hit) return
  if (drag.mode === 'yaw') {
    const x = hit.x - drag.initial.x, z = hit.z - drag.initial.z
    if (Math.hypot(x, z) * pixelsPerMeter.value < 4) return
    draft.value = updatePlacement(drag.initial, 'yaw', Math.atan2(x, z) * 180 / Math.PI)
  } else {
    draft.value = {
      ...drag.initial, x: groundCoordinate(drag.initial.x + hit.x - drag.hit.x), z: groundCoordinate(drag.initial.z + hit.z - drag.hit.z),
    }
  }
}
function endDrag(event, commit = false) {
  if (drag?.id !== event.pointerId) return
  const result = draft.value
  const selection = !drag.moved && drag.actor && !drag.actor.active ? drag.actor : null
  const coincident = commit && !drag.moved && drag.mode === 'position' && !drag.actor
    ? props.placedKeys.filter(key => key.placement.x === placement.value.x && key.placement.z === placement.value.z) : []
  drag = undefined
  draft.value = null
  if (commit && result) emit('change', result)
  else if (commit && selection) emit('select-key', selection.id)
  else if (coincident.length) emit('select-key', (coincident.find(key => key.ordinal > (props.ordinal || 0)) || coincident[0]).id)
}

function drawOrbitGrid(context, style) {
  const step = metersPerGridCell
  const radius = groundLimit
  const corners = [[-radius, -radius], [radius, -radius], [radius, radius], [-radius, radius]]
  context.fillStyle = style.getPropertyValue('--panel').trim()
  context.beginPath()
  corners.forEach(([x, z], index) => {
    const point = project(x, 0, z)
    if (index) context.lineTo(...point)
    else context.moveTo(...point)
  })
  context.closePath()
  context.fill()
  context.lineWidth = 1
  context.strokeStyle = style.getPropertyValue('--border').trim()
  context.beginPath()
  for (let line = -radius; line <= radius; line += step) {
    context.moveTo(...project(line, 0, -radius))
    context.lineTo(...project(line, 0, radius))
    context.moveTo(...project(-radius, 0, line))
    context.lineTo(...project(radius, 0, line))
  }
  context.stroke()
  context.strokeStyle = style.getPropertyValue('--text-dim').trim()
  context.globalAlpha = .48
  context.beginPath()
  context.moveTo(...project(-radius, 0, 0))
  context.lineTo(...project(radius, 0, 0))
  context.moveTo(...project(0, 0, -radius))
  context.lineTo(...project(0, 0, radius))
  context.stroke()
  context.setLineDash([4, 3])
  context.beginPath()
  context.moveTo(...project(0, 0, 0))
  context.lineTo(...project(...heightAxis.point))
  context.stroke()
  context.setLineDash([])
  context.globalAlpha = 1
}
function drawOrbitPose(context, actor, style) {
  const { body, points, place, active, reference } = actor
  context.strokeStyle = style.getPropertyValue(active ? '--accent' : '--text-dim').trim()
  context.lineWidth = active ? 3 : 2.2
  context.globalAlpha = active ? 1 : .8
  context.beginPath()
  for (const [a, b] of body.bones) {
    context.moveTo(...place(points.get(a)))
    context.lineTo(...place(points.get(b)))
  }
  if (body.head && body.shoulders) {
    const [x, y] = place(body.head)
    const radius = Math.max(4, Math.min(10, pixelsPerMeter.value * (reference ? .075 : .07)))
    context.moveTo(...place(body.shoulders))
    context.lineTo(x, y + radius)
    context.moveTo(x + radius, y)
    context.arc(x, y, radius, 0, 2 * Math.PI)
  }
  context.stroke()
  context.globalAlpha = 1
}
function drawGroundArrow(context, { x, z, yaw }, color) {
  const radians = yaw * Math.PI / 180
  const sin = Math.sin(radians), cos = Math.cos(radians)
  const alongGround = (forward, side = 0) => project(x + forward * sin + side * cos, 0, z + forward * cos - side * sin)
  const radius = footprintRadius.value
  const base = radius + .035
  const halfWidth = Math.min(.14, radius * .48)
  const tip = base + .16
  context.fillStyle = color
  context.beginPath()
  context.moveTo(...alongGround(tip))
  context.lineTo(...alongGround(base, -halfWidth))
  context.lineTo(...alongGround(base, halfWidth))
  context.closePath()
  context.fill()
}
function drawScene() {
  const canvas = motionCanvas.value, frame = props.motionFrame
  const { width, height } = dimensions.value
  if (!canvas || !width || !height) return
  const context = canvas.getContext('2d')
  if (!context) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio)
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth
    canvas.height = pixelHeight
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)
  const style = getComputedStyle(canvas)
  context.lineCap = 'round'
  if (isOrbit.value) drawOrbitGrid(context, style)
  const accent = style.getPropertyValue('--accent').trim()
  const muted = style.getPropertyValue('--text-dim').trim()
  for (const key of props.placedKeys) drawGroundArrow(context, key.placement, muted)
  drawGroundArrow(context, placement.value, accent)
  if (frame) {
    const position = index => {
      const offset = index * 3
      return project(frame.joints[offset], frame.joints[offset + 1] - frame.floor, frame.joints[offset + 2])
    }
    context.strokeStyle = style.color
    context.lineWidth = 2.4
    context.beginPath()
    for (const [parent, child] of frame.bones) {
      context.moveTo(...position(parent))
      context.lineTo(...position(child))
    }
    context.stroke()
  }
  for (const actor of [...orbitActors.value].reverse()) drawOrbitPose(context, actor, style)
}
watch([motionCanvas, () => props.motionFrame, () => props.placedKeys, dimensions, placement, orbitActors, zoom, offset], drawScene, { flush: 'post' })
watch([() => props.time, isOrbit], () => { drag = undefined; draft.value = null; hoveredBody.value = '' })
onMounted(() => {
  observer = new ResizeObserver(([{ contentRect }]) => {
    dimensions.value = { width: contentRect.width, height: contentRect.height }
  })
  observer.observe(scene.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div class="kf-placement" role="group" aria-label="关键帧空间位置">
    <div class="kf-placement-fields">
      <div v-for="field in fields" :key="field.key" class="kf-coordinate">
        <span>{{ field.label }}<small>{{ field.unit }}</small></span>
        <div class="kf-stepper">
          <button type="button" :aria-label="'增加' + field.label" @click="nudgeField(field, 1)">+</button>
          <input type="number" :value="placement[field.key]" :step="field.step"
            :min="field.key === 'yaw' ? undefined : -groundLimit" :max="field.key === 'yaw' ? undefined : groundLimit"
            :aria-label="field.label + '（' + field.unit + '）'"
            @change="editField(field.key, $event)" @keydown.enter.prevent="$event.target.blur()">
          <button type="button" :aria-label="'减少' + field.label" @click="nudgeField(field, -1)">−</button>
        </div>
      </div>
      <button v-if="value" type="button" class="kf-reset" @click="emit('change', null)">重置位置</button>
    </div>
    <div ref="scene" class="kf-ground" :class="{ 'is-orbit': isOrbit, 'is-over-key': hoveredBody === 'selectable' }"
      :style="{
        '--grid-step': gridStep + 'px',
        '--kf-footprint-width': footprintWidth + 'px', '--kf-footprint-height': footprintHeight + 'px',
      }"
      @wheel.prevent="zoomGrid"
      @pointerdown.self="beginSceneDrag" @pointermove.self="moveScenePointer" @pointerleave="hoveredBody = ''"
      @pointerup.self="endDrag($event, true)" @pointercancel.self="endDrag" @lostpointercapture.self="endDrag">
      <span class="kf-grid-scale">6 × 6 m · 1 格 = {{ metersPerGridCell }} m</span>
      <div v-if="!isOrbit" class="kf-plan-grid" :style="planGrid" aria-hidden="true"></div>
      <canvas ref="motionCanvas" class="kf-motion" role="img"
        :aria-label="motionFrame ? '同一网格上的生成动作' : (isOrbit ? '空间位置的立体视图' : '空间位置的平面视图')"></canvas>
      <span v-if="motionFrame" class="kf-motion-label">生成动作</span>
      <span v-for="axis in axisTags" :key="axis.name" class="kf-axis-tag" :style="axis.style">{{ axis.name }}</span>
      <template v-for="key in placedKeys" :key="key.id">
        <button type="button" class="kf-select-point" :style="groundPoint(key.placement)"
          :aria-label="'选择 ' + placementLabel(key)" @click.stop="emit('select-key', key.id)"></button>
        <button type="button" class="kf-heading-handle kf-select-heading" :style="headingPosition(key.placement)"
          :aria-label="'选择 ' + placementLabel(key) + ' 的朝向'" tabindex="-1" @click.stop="emit('select-key', key.id)"></button>
      </template>
      <template v-if="isOrbit">
        <span v-for="label in orbitLabels" :key="label.id" class="kf-orbit-tag" :class="{ 'is-active': label.active }"
          :style="{ left: label.left + 'px', top: label.top + 'px' }"
          :title="label.reference ? '参考站姿' : '图片提取的姿态'">
          {{ label.label }}<small v-if="label.reference" aria-hidden="true">参考</small>
        </span>
      </template>
      <template v-else>
        <span v-for="key in placedKeys" :key="key.id" class="kf-plan-tag" :style="groundPoint(key.placement)">{{ placementLabel(key) }}</span>
        <span class="kf-plan-tag is-active" :style="groundPoint(placement)">{{ placementLabel(selectedLocation) }}</span>
        <img v-if="thumbnailPosition" class="kf-plan-image" :src="imageUrl" :style="thumbnailPosition" alt="当前关键帧原图">
      </template>
      <button type="button" class="kf-point" :style="groundPoint(placement)"
        aria-label="拖动设置地面位置" title="拖动设置地面位置"
        @pointerdown="startDrag('position', $event)" @pointermove="moveDrag" @pointerup="endDrag($event, true)"
        @pointercancel="endDrag" @lostpointercapture="endDrag"></button>
      <button type="button" class="kf-heading-handle" :style="headingPoint"
        aria-label="拖动调整朝向" title="拖动调整朝向"
        @pointerdown="startDrag('yaw', $event)" @pointermove="moveDrag" @pointerup="endDrag($event, true)"
        @pointercancel="endDrag" @lostpointercapture="endDrag"></button>
    </div>
  </div>
</template>

<style scoped>
.kf-placement {
  display:grid; grid-template-rows:auto minmax(0,1fr); gap:8px; min-width:0; min-height:0;
  height:100%; padding:10px 12px;
  background:var(--motion-editor-surface,var(--panel-2)); color:var(--text-dim);
}
.kf-reset { box-sizing:border-box; flex:none; width:var(--mc-placement-button-width,60px);
  height:var(--mc-placement-control-height,26px); min-height:0; padding:0 4px; border:1px solid var(--accent); border-radius:4px; background:var(--panel);
  color:var(--accent); font:inherit; font-size:11px; white-space:nowrap; cursor:pointer; }
.kf-reset:hover { background:var(--accent-soft); }
.kf-ground {
  position:relative; overflow:hidden; border:1px solid var(--border); border-radius:3px; isolation:isolate;
  background-color:var(--motion-editor-surface,var(--panel-2));
}
.kf-plan-grid {
  position:absolute; pointer-events:none; outline:1px solid var(--border); background-color:var(--panel);
  background-image:linear-gradient(to right,var(--border) 1px,transparent 1px),linear-gradient(to bottom,var(--border) 1px,transparent 1px);
  background-size:var(--grid-step) var(--grid-step);
}
.kf-plan-grid::before,.kf-plan-grid::after { position:absolute; content:''; background:color-mix(in srgb,var(--text-dim) 46%,var(--border)); }
.kf-plan-grid::before { inset:50% 0 auto; height:1px; }
.kf-plan-grid::after { inset:0 auto 0 50%; width:1px; }
.kf-ground.is-orbit { touch-action:none; cursor:grab; }
.kf-ground.is-orbit.is-over-key { cursor:pointer; }
.kf-ground.is-orbit:active { cursor:grabbing; }
.kf-grid-scale {
  position:absolute; z-index:1; inset:5px auto auto 5px; padding:1px 4px; border-radius:2px;
  background:var(--panel); color:var(--text-dim); font-size:11px; line-height:1.35;
  white-space:nowrap; pointer-events:none;
}
.kf-motion { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; color:var(--ok,#23875d); }
.kf-motion-label { position:absolute; top:5px; right:6px; color:var(--ok,#23875d); background:var(--panel); padding:1px 4px; font-size:11px; pointer-events:none; }
.kf-axis-tag { position:absolute; z-index:1; transform:translate(-50%,-50%); padding:1px 3px; border-radius:3px;
  color:var(--text-dim); background:var(--panel); font-size:11px; font-weight:600; line-height:1.1; pointer-events:none; }
.kf-point,.kf-select-point,.kf-heading-handle { position:absolute; z-index:2; display:block; padding:0; border:0; background:none;
  color:var(--accent); touch-action:none; cursor:grab; }
.kf-point,.kf-select-point {
  width:max(48px,calc(var(--kf-footprint-width) + 8px)); height:max(48px,calc(var(--kf-footprint-height) + 8px));
  transform:translate(-50%,-50%);
}
.kf-select-point { z-index:1; color:var(--text-dim); cursor:pointer; }
.kf-point::after,.kf-select-point::after { box-sizing:border-box; content:''; position:absolute; top:50%; left:50%;
  width:var(--kf-footprint-width); height:var(--kf-footprint-height);
  transform:translate(-50%,-50%); border:2px solid currentColor; border-radius:50%; background:color-mix(in srgb,currentColor 18%,transparent); }
.kf-ground:not(.is-orbit) :is(.kf-point,.kf-select-point)::after { border:0; background:currentColor; }
.kf-heading-handle { z-index:3; clip-path:circle(50%); transform:translate(-50%,-50%); }
.kf-heading-handle:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; border-radius:50%; }
.kf-heading-handle.kf-select-heading { z-index:1; color:var(--text-dim); cursor:pointer; }
.kf-point:active,.kf-heading-handle:active { cursor:grabbing; }
.kf-select-point:hover,.kf-heading-handle.kf-select-heading:hover { color:var(--accent); }
.kf-plan-tag { position:absolute; z-index:3; transform:translate(-50%,calc(var(--kf-footprint-height) / 2 + 6px)); padding:1px 4px; border-radius:3px; background:var(--panel);
  color:var(--text-dim); font-size:11px; line-height:16px; white-space:nowrap; user-select:none; cursor:default; }
.kf-plan-tag.is-active { color:var(--accent); }
.kf-plan-image { position:absolute; z-index:1; width:72px; height:84px; object-fit:contain; padding:2px;
  border:1px solid var(--border); border-radius:4px; background:var(--panel); box-shadow:0 2px 6px #1720331a; pointer-events:none; }
.kf-orbit-tag {
  position:absolute; z-index:4; transform:translate(-50%,-50%); padding:1px 6px;
  border:1px solid var(--border); border-radius:3px; background:var(--panel);
  color:var(--text-dim); font-size:11px; line-height:16px; white-space:nowrap; user-select:none; cursor:default;
}
.kf-orbit-tag.is-active { color:var(--accent); border-color:var(--accent); }
.kf-orbit-tag small { margin-left:4px; font-size:10px; }
.kf-placement-fields { display:flex; align-items:center; justify-content:flex-end; gap:8px; min-width:0; }
.kf-coordinate { display:flex; align-items:center; gap:4px; min-width:0; font-size:11px; line-height:1.1; white-space:nowrap; }
.kf-coordinate > span { flex:none; }
.kf-stepper { box-sizing:border-box; display:flex; align-items:center; height:var(--mc-placement-control-height,26px); min-width:0;
  border:1px solid var(--border); border-radius:4px; background:var(--panel); }
.kf-stepper:focus-within { border-color:var(--accent); }
.kf-stepper button { flex:none; width:17px; height:calc(var(--mc-placement-control-height,26px) - 2px);
  padding:0; border:0; background:transparent; color:var(--accent); cursor:pointer; }
.kf-stepper button:hover { background:var(--accent-soft); }
.kf-placement-fields small { margin-inline-start:2px; font-size:inherit; }
.kf-placement .kf-placement-fields input[type=number] {
  box-sizing:border-box; width:43px; min-width:0; height:calc(var(--mc-placement-control-height,26px) - 2px); min-height:0; padding:0 1px;
  background:transparent; border:0; border-inline:1px solid var(--border); border-radius:0; outline:0;
  appearance:textfield; font-size:11px; text-align:center; font-variant-numeric:tabular-nums;
}
.kf-placement-fields input::-webkit-inner-spin-button,.kf-placement-fields input::-webkit-outer-spin-button { appearance:none; }
</style>
