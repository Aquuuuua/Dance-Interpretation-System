<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import KeyframePlacementEditor from './KeyframePlacementEditor.vue'
import { keyframeSkeleton } from '../lib/keyframeSkeleton'

const props = defineProps({
  result: Object, placementMode: Boolean, placement: Object, placedKeys: Array,
  placementTime: Number, initialFrame: Boolean, ordinal: Number, imageUrl: String, motionFrame: Object, placementView: String,
})
const emit = defineEmits(['placement-change', 'select-key'])
const canvas = ref(null)
const skeleton = computed(() => keyframeSkeleton(props.result?.pose))
const message = computed(() => {
  if (props.result?.status === 'error') return props.result.message || '姿态提取失败'
  if (props.result?.status !== 'ready') return '正在提取人体姿态…'
  return skeleton.value ? '' : '未识别到人体姿态'
})

let yaw = 0, pitch = 0, drag
function rotate(horizontal, vertical) {
  yaw += horizontal
  pitch = Math.max(-.9, Math.min(.9, pitch + vertical))
  draw()
}
function beginDrag(event) {
  if (!skeleton.value?.spatial || event.button !== 0 || drag) return
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
  event.currentTarget.setPointerCapture(event.pointerId)
}
function moveDrag(event) {
  if (drag?.id !== event.pointerId) return
  rotate((event.clientX - drag.x) * .012, (event.clientY - drag.y) * .012)
  drag.x = event.clientX
  drag.y = event.clientY
}
function endDrag(event) {
  if (drag?.id === event.pointerId) drag = undefined
}
function resetView() {
  yaw = 0
  pitch = 0
  draw()
}
function rotateWithKey(event) {
  if (!skeleton.value?.spatial) return
  switch (event.key) {
    case 'ArrowLeft': rotate(-.12, 0); break
    case 'ArrowRight': rotate(.12, 0); break
    case 'ArrowUp': rotate(0, -.12); break
    case 'ArrowDown': rotate(0, .12); break
    case 'Home': resetView(); break
    default: return
  }
  event.preventDefault()
}
function draw() {
  const element = canvas.value
  const pose = skeleton.value
  if (!element || !pose) return
  const { width, height } = element.getBoundingClientRect()
  if (width <= 40 || height <= 40) return
  const density = window.devicePixelRatio || 1
  if (element.width !== Math.round(width * density)) element.width = Math.round(width * density)
  if (element.height !== Math.round(height * density)) element.height = Math.round(height * density)
  const ctx = element.getContext('2d')
  if (!ctx) return
  ctx.setTransform(density, 0, 0, density, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const cosYaw = Math.cos(yaw), sinYaw = Math.sin(yaw)
  const cosPitch = Math.cos(pitch), sinPitch = Math.sin(pitch)
  const scale = Math.min((width / 2 - 18) / Math.max(.001, pose.horizontalRadius),
    (height / 2 - 18) / Math.max(.001, pose.verticalRadius))
  const position = point => {
    const [x, y, z] = point.map((value, i) => value - pose.center[i])
    const depth = x * sinYaw + z * cosYaw
    return [
      width / 2 + (x * cosYaw - z * sinYaw) * scale,
      height / 2 + (y * cosPitch - depth * sinPitch) * scale,
    ]
  }
  ctx.strokeStyle = '#7790bf'
  ctx.lineCap = 'round'
  ctx.lineWidth = 2
  ctx.beginPath()
  for (const [a, b] of pose.bones) {
    ctx.moveTo(...position(pose.points.get(a)))
    ctx.lineTo(...position(pose.points.get(b)))
  }
  if (pose.head && pose.shoulders) {
    ctx.moveTo(...position(pose.shoulders))
    ctx.lineTo(...position(pose.head))
  }
  ctx.stroke()
  if (pose.head) {
    const [x, y] = position(pose.head)
    const radius = Math.max(5, Math.min(12, pose.earDistance * scale * .52))
    ctx.beginPath()
    ctx.ellipse(x, y, radius, radius * 1.2, 0, 0, 2 * Math.PI)
    ctx.fillStyle = getComputedStyle(element).backgroundColor
    ctx.fill()
    ctx.stroke()
  }
  ctx.fillStyle = '#5377ce'
  for (const [id, point] of pose.points) {
    if (id === 0 || id === 7 || id === 8) continue
    const [x, y] = position(point)
    ctx.beginPath()
    ctx.arc(x, y, 2.7, 0, 2 * Math.PI)
    ctx.fill()
  }
}

let observer
watch([canvas, skeleton], ([element], [previous]) => {
  if (previous && previous !== element) observer?.unobserve(previous)
  if (element) observer?.observe(element)
  drag = undefined
  resetView()
}, { flush: 'post' })
onMounted(() => {
  observer = new ResizeObserver(draw)
  if (canvas.value) observer.observe(canvas.value)
  draw()
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <KeyframePlacementEditor v-if="placementMode" :skeleton="skeleton" :value="placement" :placed-keys="placedKeys"
    :time="placementTime" :initial-frame="initialFrame" :ordinal="ordinal" :image-url="imageUrl" :motion-frame="motionFrame" :view="placementView"
    @change="emit('placement-change', $event)" @select-key="emit('select-key', $event)" />
  <div v-else class="pose-preview">
    <span class="pose-heading">人体关节 <small v-if="skeleton?.spatial">拖动旋转</small></span>
    <p v-if="message" role="status">{{ message }}</p>
    <canvas v-else ref="canvas" role="img" :tabindex="skeleton?.spatial ? 0 : undefined" :class="{ 'is-rotatable': skeleton?.spatial }"
      aria-label="从当前图片提取的人体关节骨架"
      @pointerdown="beginDrag" @pointermove="moveDrag" @pointerup="endDrag" @lostpointercapture="endDrag"
      @pointercancel="endDrag" @keydown="rotateWithKey" @dblclick="resetView"></canvas>
  </div>
</template>

<style scoped>
.pose-preview { display:grid; grid-template-rows:auto minmax(0,1fr); min-width:0; min-height:0; overflow:hidden; padding:5px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); }
.pose-heading { font-size:11px; color:var(--text-dim); text-align:center; }
.pose-heading small { margin-left:4px; color:var(--text-dim); font-size:10px; }
.pose-preview p { align-self:center; margin:0; padding:4px; color:var(--text-dim); font-size:11px; line-height:1.5; text-align:center; }
.pose-preview canvas { display:block; width:100%; height:100%; min-width:0; min-height:0; background:var(--motion-editor-surface,var(--panel-2)); }
.pose-preview canvas.is-rotatable { cursor:grab; touch-action:none; }
.pose-preview canvas.is-rotatable:active { cursor:grabbing; }
.pose-preview canvas:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
</style>
