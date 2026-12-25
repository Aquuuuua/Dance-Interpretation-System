<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
const props = defineProps({ initialHeight: { type:Number, default:388 }, defaultLibraryWidth:{ type:Number, default:0 }, alignTimelineBottom: Boolean, adaptiveSquare: Boolean, adaptiveHalf: Boolean, stageLayout:Boolean })
const height = ref(props.initialHeight)
const stageHeight = ref(props.initialHeight)
const displayHeight = computed(()=>props.stageLayout ? stageHeight.value : height.value)
const area = ref(null)
const defaultRatio = props.adaptiveHalf ? 50 : 61.8
const ratio = ref(defaultRatio)
const maxRatio = computed(() => props.defaultLibraryWidth ? 90 : 75)
let drag = null
let widthDrag = null
let manualHeight = false
let manualWidth = false
let observer = null
let frame = 0
function fitHeight() {
  if(!area.value?.isConnected) return
  if(props.stageLayout) {
    const layout=area.value.closest('.layout2')
    const edge=parseFloat(getComputedStyle(layout || area.value).getPropertyValue('--editor-edge-gap')) || 12
    const available=Math.max(0,window.innerHeight-area.value.getBoundingClientRect().top-edge)
    const next=Math.round(available*2/3)
    if(stageHeight.value!==next){stageHeight.value=next;notify()}
    return
  }
  if ((props.adaptiveSquare || props.adaptiveHalf) && area.value) {
    let changed = false
    if (!manualHeight) {
      const next = Math.max(300, Math.min(1200, Math.round((window.innerHeight - area.value.getBoundingClientRect().top) / 2)))
      if (height.value !== next) { height.value = next; changed = true }
    }
    const row = area.value.querySelector('.material-split')
    if (!manualWidth && row?.clientWidth) {
      const screen=row.querySelector('.previewbox,.preview-screen')
      const squareWidth=(screen?.getBoundingClientRect().height || Math.max(180,height.value-120))+2
      const next = props.defaultLibraryWidth
        ? Math.max(25, Math.min(maxRatio.value, (row.clientWidth - props.defaultLibraryWidth - 6) / row.clientWidth * 100))
        : props.adaptiveHalf ? 50 : Math.max(10, Math.min(75, (squareWidth + 6) / row.clientWidth * 100))
      if (Math.abs(ratio.value - next) > .01) { ratio.value = next; changed = true }
    }
    if (changed) notify()
    return
  }
  if (!props.alignTimelineBottom || manualHeight || !area.value) return
  if (area.value.querySelector('.preview-window.is-floating')) return
  const layout = area.value.closest('.layout2')
  const side = layout?.querySelector('.rightstack > .rightpanel')
  const timeline = area.value.parentElement.querySelector('.timeline-wrap')
  if (!side || !timeline) return
  const sideBox = side.getBoundingClientRect()
  if (sideBox.left < area.value.getBoundingClientRect().right - 10) return
  const next = Math.max(300, Math.min(1200, height.value + sideBox.bottom - timeline.getBoundingClientRect().bottom))
  if (Math.abs(next - height.value) > 1) { height.value = next; notify() }
}
function scheduleFit() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(fitHeight)
}
watch(()=>props.stageLayout,scheduleFit,{flush:'post'})
onMounted(() => {
  if (!props.alignTimelineBottom && !props.adaptiveSquare && !props.adaptiveHalf) return
  const layout = area.value.closest('.layout2')
  observer = new ResizeObserver(scheduleFit)
  observer.observe(area.value)
  for (const node of [layout?.querySelector('.rightstack > .rightpanel'), area.value.parentElement.querySelector('.timeline-wrap')]) {
    if (node) observer.observe(node)
  }
  window.addEventListener('resize', scheduleFit)
  scheduleFit()
})
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(frame)
  window.removeEventListener('resize', scheduleFit)
})
function notify() { nextTick(() => window.dispatchEvent(new Event('resize'))) }
function reset() { manualHeight=false; manualWidth=false; height.value=props.initialHeight; ratio.value=defaultRatio; notify(); scheduleFit() }
function resetWidth() { manualWidth=false; ratio.value=defaultRatio; notify(); scheduleFit() }
function widthDown(e) {
  const row=area.value.querySelector('.material-split')
  if(!row) return
  widthDrag=row.getBoundingClientRect()
  e.currentTarget.setPointerCapture(e.pointerId)
  e.preventDefault()
}
function widthMove(e) {
  if(!widthDrag) return
  manualWidth=true
  ratio.value=Math.max(props.adaptiveSquare?10:25,Math.min(maxRatio.value,(e.clientX-widthDrag.left)/widthDrag.width*100))
  notify()
}
function widthKey(e) {
  if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return
  e.preventDefault()
  if(e.key==='Home') { resetWidth(); return }
  manualWidth=true
  ratio.value=Math.max(props.adaptiveSquare?10:25,Math.min(maxRatio.value,ratio.value+(e.key==='ArrowRight'?2:-2)))
  notify()
}
function down(e) {
  manualHeight = true
  drag={ y:e.clientY, height:height.value }
  e.currentTarget.setPointerCapture(e.pointerId)
  e.preventDefault()
}
function move(e) {
  if (!drag) return
  height.value=Math.max(300,Math.min(1200,drag.height+e.clientY-drag.y))
  notify()
}
function key(e) {
  if (!['ArrowUp','ArrowDown','Home'].includes(e.key)) return
  e.preventDefault()
  if(e.key==='Home') reset()
  else { manualHeight=true; height.value=Math.max(300,Math.min(1200,height.value+(e.key==='ArrowDown'?20:-20))); notify() }
}
</script>

<template>
  <section ref="area" class="resizable-preview-area" :class="{'stage-preview-layout':stageLayout}" :style="{'--area-height':displayHeight+'px', '--area-screen-height':(displayHeight-88)+'px', '--preview-ratio':ratio+'%'}">
    <slot :reset="reset" />
    <div class="area-width-handle" role="separator" aria-label="调整预览与素材列宽度" aria-orientation="vertical" :aria-valuenow="Math.round(ratio)" :aria-valuemin="adaptiveSquare?10:25" :aria-valuemax="maxRatio" tabindex="0"
      title="左右拖动调整宽度，双击恢复默认比例" @pointerdown="widthDown" @pointermove="widthMove" @pointerup="widthDrag=null" @pointercancel="widthDrag=null" @lostpointercapture="widthDrag=null" @dblclick="resetWidth" @keydown="widthKey"><i /></div>
    <div class="area-height-handle" role="separator" aria-label="调整整个预览区高度" aria-orientation="horizontal" :aria-valuenow="height" aria-valuemin="300" aria-valuemax="1200" tabindex="0"
      title="上下拖动调整整个预览区高度，双击还原" @pointerdown="down" @pointermove="move" @pointerup="drag=null" @pointercancel="drag=null" @lostpointercapture="drag=null" @dblclick="reset" @keydown="key"><i /></div>
  </section>
</template>

<style scoped>
.resizable-preview-area { min-width:0; position:relative; }
.resizable-preview-area :deep(.material-split > .preview-window) { flex:0 0 calc(var(--preview-ratio) - 6px) !important; width:calc(var(--preview-ratio) - 6px) !important; }
.resizable-preview-area :deep(.material-split > .material-library-column) { flex:1 1 0; min-width:0; }
.area-width-handle { position:absolute; top:0; left:calc(var(--preview-ratio) - 6px); width:12px; height:var(--area-height); display:none; align-items:center; justify-content:center; cursor:ew-resize; touch-action:none; user-select:none; z-index:30; }
.resizable-preview-area:has(.material-split) > .area-width-handle { display:flex; }
.resizable-preview-area.stage-preview-layout > :is(.area-width-handle,.area-height-handle) { display:none; }
.stage-preview-layout :deep(.material-split > .preview-window) { flex:1 1 100% !important; width:100% !important; }
.stage-preview-layout :deep(.material-split > .material-library-column) { display:none; }
.area-width-handle i { width:4px; height:56px; border-radius:var(--ui-radius, 4px); background:#94a3b8; }
.area-width-handle:hover, .area-width-handle:focus-visible { background:#3b82f620; outline:none; }
.area-width-handle:hover i { background:#3b82f6; }
.resizable-preview-area :deep(.previewsplit), .resizable-preview-area :deep(.preview-with-side) { height:var(--area-height); align-items:stretch; flex-wrap:nowrap; }
.resizable-preview-area :deep(.material-library-column) { height:100%; min-height:0; }
.resizable-preview-area :deep(.preview-window) { height:100%; min-height:0; }
.resizable-preview-area :deep(.window-surface:not(.floating)) { height:100%; box-sizing:border-box; }
.resizable-preview-area :deep(.window-surface:not(.floating) .window-content) { flex:1; min-height:0; display:flex; flex-direction:column; overflow:hidden; }
.resizable-preview-area :deep(.window-surface:not(.floating) .previewbox) { height:auto !important; flex:1; min-height:0; }
.resizable-preview-area :deep(.window-surface:not(.floating) .preview-screen) { --pv-h:var(--area-screen-height) !important; flex:1; min-height:0; margin-bottom:0; }
.resizable-preview-area :deep(.preview-resize), .resizable-preview-area :deep(.preview-resize-handle) { display:none; }
.area-height-handle { height:16px; display:flex; align-items:center; justify-content:center; cursor:ns-resize; touch-action:none; user-select:none; border-radius:var(--ui-radius, 4px); }
.area-height-handle i { width:64px; height:4px; border-radius:var(--ui-radius, 4px); background:#94a3b8; }
.area-height-handle:hover, .area-height-handle:focus-visible { background:#3b82f614; outline:2px solid #3b82f640; }
.area-height-handle:hover i { background:#3b82f6; }
</style>
