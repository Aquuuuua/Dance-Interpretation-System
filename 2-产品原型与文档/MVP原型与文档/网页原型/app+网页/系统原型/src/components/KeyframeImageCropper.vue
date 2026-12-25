<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps({
  source: { type: String, required: true },
  name: { type: String, default: '' },
  initialBounds: Object,
  label: { type: String, default: '图片裁剪区' },
})
const viewport = ref(null), frame = ref(null), image = ref(null)
const frameSize = ref({ width: 0, height: 0 })
const bounds = ref({ left: 0, top: 0, right: 1, bottom: 1, ...props.initialBounds })
const handles = [
  { edge: 'nw', label: '裁剪左上角' }, { edge: 'ne', label: '裁剪右上角' },
  { edge: 'sw', label: '裁剪左下角' }, { edge: 'se', label: '裁剪右下角' },
]
const minSize = .05
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const pct = value => value * 100 + '%'
let observer, drag

function fit() {
  const target = image.value, space = viewport.value
  if (!target?.naturalWidth || !space?.clientWidth || !space.clientHeight) return
  const scale = Math.min((space.clientWidth - 16) / target.naturalWidth, (space.clientHeight - 16) / target.naturalHeight)
  frameSize.value = { width: target.naturalWidth * scale, height: target.naturalHeight * scale }
}
function adjust(original, edge, dx, dy) {
  const next = { ...original }
  if (edge === 'move') {
    dx = clamp(dx, -original.left, 1 - original.right)
    dy = clamp(dy, -original.top, 1 - original.bottom)
    next.left += dx; next.right += dx
    next.top += dy; next.bottom += dy
  } else {
    if (edge.includes('w')) next.left = clamp(original.left + dx, 0, original.right - minSize)
    if (edge.includes('e')) next.right = clamp(original.right + dx, original.left + minSize, 1)
    if (edge.includes('n')) next.top = clamp(original.top + dy, 0, original.bottom - minSize)
    if (edge.includes('s')) next.bottom = clamp(original.bottom + dy, original.top + minSize, 1)
  }
  bounds.value = next
}
function begin(event, edge) {
  if (event.button !== 0 || drag) return
  event.preventDefault()
  event.currentTarget.focus({ preventScroll: true })
  const rect = frame.value.getBoundingClientRect()
  drag = { id: event.pointerId, edge, x: event.clientX, y: event.clientY, width: rect.width, height: rect.height, bounds: bounds.value }
  frame.value.setPointerCapture(event.pointerId)
}
function move(event) {
  if (drag?.id !== event.pointerId) return
  adjust(drag.bounds, drag.edge, (event.clientX - drag.x) / drag.width, (event.clientY - drag.y) / drag.height)
}
function finish(event) {
  if (drag?.id === event.pointerId) drag = null
}
function nudge(event, edge) {
  const step = event.shiftKey ? .05 : .01
  const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
  if (!delta) return
  event.preventDefault()
  event.stopPropagation()
  adjust(bounds.value, edge, ...delta)
}
function exportImage() {
  const target = image.value
  if (!target?.naturalWidth) return ''
  const { left, top, right, bottom } = bounds.value
  if (left === 0 && top === 0 && right === 1 && bottom === 1) return props.source
  const x = Math.round(left * target.naturalWidth), y = Math.round(top * target.naturalHeight)
  const width = Math.max(1, Math.round(right * target.naturalWidth) - x)
  const height = Math.max(1, Math.round(bottom * target.naturalHeight) - y)
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.drawImage(target, x, y, width, height, 0, 0, width, height)
  return canvas.toDataURL('image/png')
}
defineExpose({ exportImage, getBounds: () => ({ ...bounds.value }) })

onMounted(() => {
  observer = new ResizeObserver(fit)
  observer.observe(viewport.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="viewport" class="keyframe-cropper" :aria-label="label">
    <div ref="frame" class="crop-frame" :style="{ width: frameSize.width + 'px', height: frameSize.height + 'px' }"
      @pointermove="move" @pointerup="finish" @pointercancel="finish" @lostpointercapture="finish">
      <img ref="image" :src="source" :alt="name" draggable="false" @load="fit">
      <div v-if="frameSize.width" class="crop-box" role="group" tabindex="0" aria-label="移动裁剪框"
        :style="{ left: pct(bounds.left), top: pct(bounds.top), width: pct(bounds.right-bounds.left), height: pct(bounds.bottom-bounds.top) }"
        @pointerdown="begin($event, 'move')" @keydown="nudge($event, 'move')">
        <button v-for="handle in handles" :key="handle.edge" type="button" class="crop-handle" :class="handle.edge"
          :aria-label="handle.label" :title="handle.label"
          @pointerdown.stop="begin($event, handle.edge)" @keydown="nudge($event, handle.edge)" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.keyframe-cropper { display:grid; place-items:center; overflow:hidden; background:var(--panel-2); border:1px solid var(--border); border-radius:var(--ui-radius,4px); }
.crop-frame { position:relative; touch-action:none; user-select:none; }
.crop-frame img { display:block; width:100%; height:100%; pointer-events:none; }
.crop-box { position:absolute; border:1px solid white; box-shadow:0 0 0 1px var(--accent),0 0 0 900px rgb(15 23 42 / 38%); cursor:move; }
.crop-frame { clip-path:inset(-8px); }
.crop-box:focus-visible,.crop-handle:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.crop-box .crop-handle { position:absolute; width:13px; height:13px; min-height:0; padding:0; border:1px solid var(--accent); border-radius:2px; background:white; }
.crop-handle.nw { left:0; top:0; transform:translate(-50%,-50%); cursor:nwse-resize; }
.crop-handle.ne { right:0; top:0; transform:translate(50%,-50%); cursor:nesw-resize; }
.crop-handle.sw { left:0; bottom:0; transform:translate(-50%,50%); cursor:nesw-resize; }
.crop-handle.se { right:0; bottom:0; transform:translate(50%,50%); cursor:nwse-resize; }
</style>
