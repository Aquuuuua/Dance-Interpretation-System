<script setup>
import { onBeforeUnmount } from 'vue'
import { ADAPT_REGIONS, frameSeconds, normalizeAdaptRanges, refinementBounds, REFINEMENT_FPS, transitionLimits } from '../lib/retargetRefinement'
import { timelineTime } from '../lib/timelineFrame'

const props = defineProps({ edits: Array, selected: Object, scale: Number, lastFrame: Number, editable: Boolean, selectedAdaptRange: String })
const emit = defineEmits(['select', 'start', 'transition', 'end', 'adapt-range', 'adapt-select'])
const percent = frame => frameSeconds(frame) / (props.scale || 1) * 100 + '%'
const bounds = edit => refinementBounds(edit, props.lastFrame, props.edits)
const availableEdges = edit => {
  const limits = transitionLimits(edit.frame, props.lastFrame, props.edits)
  return ['before', 'after'].filter(edge => limits[edge] > 0)
}
const controlRows = ['top', 'bottom']
const controlLabel = (label, row) => row === 'bottom' ? label + '（底部）' : label
const frameLabel = edit => '精修帧 ' + timelineTime(frameSeconds(edit.frame))
const edgeLabel = edge => edge === 'before' ? '拖动前过渡' : '拖动后过渡'
function rangeStyle(edit) {
  const { start, end } = bounds(edit)
  return { left: percent(start), width: percent(end - start) }
}
let drag = null

function start(event, edge, edit) {
  if (event.button !== 0) return
  const width = event.currentTarget.closest('.retarget-refinement-track').getBoundingClientRect().width
  if (!width) return
  emit('select', edit)
  emit('start')
  drag = { pointer: event.pointerId, edge, id: edit.id, start: event.clientX, width,
    initial: edge === 'before' ? edit.frame - bounds(edit).start : bounds(edit).end - edit.frame }
  event.currentTarget.setPointerCapture(event.pointerId)
}

function move(event) {
  if (!drag || drag.pointer !== event.pointerId) return
  const delta = (event.clientX - drag.start) / drag.width * props.scale * REFINEMENT_FPS
  emit('transition', { id: drag.id, key: drag.edge, value: drag.initial + delta * (drag.edge === 'before' ? -1 : 1) })
}

function finish(cancel = false) {
  if (!drag) return
  drag = null
  emit('end', cancel)
}

function keyStep(event, edge, edit) {
  const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
  if (!delta) return
  event.preventDefault()
  event.stopPropagation()
  emit('select', edit)
  emit('transition', { id: edit.id, key: edge, value: edit[edge] + delta * (edge === 'before' ? -1 : 1) })
  emit('end')
}
onBeforeUnmount(() => { finish(true); finishAdapt(true) })

// 动作适配区间：支持多段，整段生效时也铺满动作轨并显示标签；每段可整体拖动或拖两端改起止。
const REGION_LABELS = Object.fromEntries(ADAPT_REGIONS.map(region => [region.id, region.label]))
const adaptRangesOf = edit => normalizeAdaptRanges(edit, props.lastFrame || 0)
function adaptStyle(range) {
  return { left: percent(range.from), width: percent(range.to - range.from) }
}
function adaptTitle(range) {
  const region = range.region === 'custom' ? `自定义（${range.joints.length} 个关节）` : REGION_LABELS[range.region]
  return `关节限位：${region} · 幅度 ${range.scale}% · ${timelineTime(frameSeconds(range.from))} – ${timelineTime(frameSeconds(range.to))}`
}
function adaptTag(range) {
  const region = REGION_LABELS[range.region]
  return `限位 ${region} ${range.scale}%`
}
let adaptDrag = null
function startAdapt(event, edge, range) {
  if (event.button !== 0) return
  const width = event.currentTarget.closest('.retarget-refinement-track').getBoundingClientRect().width
  if (!width) return
  emit('adapt-select', range.id)
  emit('start')
  adaptDrag = { pointer: event.pointerId, edge, id: range.id, start: event.clientX, width, from: range.from, to: range.to }
  event.currentTarget.setPointerCapture(event.pointerId)
}
function adaptRangeAt(drag, delta) {
  const last = props.lastFrame
  if (drag.edge === 'move') {
    const shift = Math.max(-drag.from, Math.min(last - drag.to, delta))
    return { from: drag.from + shift, to: drag.to + shift }
  }
  if (drag.edge === 'from') return { from: Math.max(0, Math.min(drag.to, drag.from + delta)), to: drag.to }
  return { from: drag.from, to: Math.min(last, Math.max(drag.from, drag.to + delta)) }
}
function moveAdapt(event) {
  if (!adaptDrag || adaptDrag.pointer !== event.pointerId) return
  const delta = Math.round((event.clientX - adaptDrag.start) / adaptDrag.width * props.scale * REFINEMENT_FPS)
  emit('adapt-range', { id: adaptDrag.id, edge: adaptDrag.edge, ...adaptRangeAt(adaptDrag, delta) })
}
function finishAdapt(cancel = false) {
  if (!adaptDrag) return
  adaptDrag = null
  emit('end', cancel)
}
function keyAdapt(event, edge, range) {
  const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
  if (!delta) return
  event.preventDefault()
  event.stopPropagation()
  emit('adapt-select', range.id)
  emit('start')
  emit('adapt-range', { id: range.id, edge, ...adaptRangeAt({ edge, from: range.from, to: range.to }, delta) })
  emit('end')
}
</script>

<template>
  <div class="retarget-refinement-track" aria-label="重定向精修标记" @pointerdown.stop @click.stop @dblclick.stop>
    <template v-for="edit in edits" :key="edit.id">
      <template v-if="edit.type === 'adapt'">
        <div v-for="range in adaptRangesOf(edit)" :key="edit.id + '-' + range.id" class="refinement-adapt-range"
          :class="{ selected: range.id === selectedAdaptRange }" :style="adaptStyle(range)" :title="adaptTitle(range)">
          <span class="refinement-adapt-tag">{{ adaptTag(range) }}</span>
          <button type="button" class="refinement-adapt-move" :class="{ editable }" :aria-label="adaptTitle(range)"
            :aria-pressed="range.id === selectedAdaptRange" @click="emit('adapt-select', range.id)"
            @pointerdown.stop="editable && startAdapt($event, 'move', range)" @pointermove="moveAdapt"
            @pointerup="finishAdapt()" @pointercancel="finishAdapt(true)" @lostpointercapture="finishAdapt()"
            @keydown="editable && keyAdapt($event, 'move', range)"></button>
          <template v-if="editable">
            <button v-for="edge in ['from', 'end']" :key="edge" type="button" class="refinement-adapt-edge" :class="edge"
              :aria-label="edge === 'from' ? '拖动适配开始时间' : '拖动适配结束时间'"
              :title="edge === 'from' ? '拖动适配开始时间' : '拖动适配结束时间'"
              @pointerdown.prevent.stop="startAdapt($event, edge, range)" @pointermove="moveAdapt"
              @pointerup="finishAdapt()" @pointercancel="finishAdapt(true)" @lostpointercapture="finishAdapt()"
              @keydown="keyAdapt($event, edge, range)"></button>
          </template>
        </div>
      </template>
      <template v-else>
      <div v-if="edit.type !== 'frame' || edit.auto && bounds(edit).start !== bounds(edit).end"
        class="refinement-range" :class="{ selected: edit.id === selected?.id }"
        :style="rangeStyle(edit)">
        <button v-for="row in controlRows" :key="row" type="button" class="refinement-span" :class="row"
          :title="controlLabel('精修区间 ' + timelineTime(frameSeconds(bounds(edit).start)) + ' – ' + timelineTime(frameSeconds(bounds(edit).end)), row)"
          @click="emit('select', edit)"></button>
      </div>
      <div v-if="edit.type === 'frame'" class="refinement-frame"
        :class="{ selected: edit.id === selected?.id }" :style="{ left: percent(edit.frame) }">
        <button v-for="row in controlRows" :key="row" type="button" class="refinement-key" :class="row"
          :aria-label="controlLabel(frameLabel(edit), row)" :title="controlLabel(frameLabel(edit), row)"
          @click="emit('select', edit)"></button>
      </div>
      <template v-if="editable && edit.type === 'frame' && edit.auto && edit.id === selected?.id">
        <template v-for="row in controlRows" :key="row">
          <button v-for="edge in availableEdges(edit)" :key="edge" type="button" class="refinement-edge" :class="[row, edge]"
            :style="{ left: percent(edge === 'before' ? bounds(edit).start : bounds(edit).end) }"
            :aria-label="controlLabel(edgeLabel(edge), row)" :title="controlLabel(edgeLabel(edge), row)"
            @pointerdown.prevent.stop="start($event, edge, edit)" @pointermove="move"
            @pointerup="finish()" @pointercancel="finish(true)" @lostpointercapture="finish()"
            @keydown="keyStep($event, edge, edit)"></button>
        </template>
      </template>
      </template>
    </template>
  </div>
</template>

<style scoped>
.retarget-refinement-track {
  position:absolute; inset:0; z-index:17; pointer-events:none;
  clip-path:inset(0 0 0 var(--timeline-refinement-clip-left,-9px));
}
.retarget-refinement-track button { position:absolute; pointer-events:auto; padding:0; }
.refinement-range,.refinement-frame { position:absolute; inset-block:5px; pointer-events:none; }
.refinement-range {
  border-radius:var(--ui-radius,4px);
  background:color-mix(in srgb,var(--accent) 5%,transparent);
  box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 42%,transparent);
}
.refinement-range.selected {
  background:color-mix(in srgb,var(--accent) 9%,transparent);
  box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 72%,transparent);
}
.refinement-span { top:0; left:0; width:100%; height:16px; min-width:3px; border:0; background:transparent; cursor:pointer; }
.refinement-span.bottom { top:auto; bottom:0; }
.refinement-frame::before {
  content:''; position:absolute; inset-block:0; left:0; z-index:1; width:1px;
  transform:translateX(-50%); background:color-mix(in srgb,var(--accent) 68%,transparent);
}
.refinement-frame.selected::before { width:2px; background:var(--accent); }
.refinement-key {
  top:-4px; left:0; z-index:4; width:16px; height:20px; transform:translateX(-50%);
  display:grid; place-items:center; border:0; background:transparent; cursor:pointer;
}
.refinement-key.bottom { top:auto; bottom:-4px; }
.refinement-key::after { content:''; width:10px; height:10px; transform:rotate(45deg); background:var(--accent); border:1px solid var(--panel); border-radius:2px; }
.refinement-frame.selected .refinement-key::after,.refinement-key:hover::after { box-shadow:0 0 0 2px var(--accent-soft); }
.refinement-edge {
  top:1px; z-index:3; width:12px; height:20px; border:0; background:transparent;
  cursor:ew-resize; touch-action:none;
}
.refinement-edge.bottom { top:auto; bottom:1px; }
.refinement-edge.before { transform:translateX(-100%); }
.refinement-edge::after {
  content:''; position:absolute; left:0; top:50%; transform:translate(-50%,-50%);
  width:3px; height:11px; border-radius:2px; background:var(--accent);
  box-shadow:0 0 0 1px var(--panel);
}
.refinement-edge.before::after { left:100%; }
.refinement-edge:hover::after { width:5px; }
.refinement-edge:focus-visible,.refinement-key:focus-visible,.refinement-span:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.refinement-adapt-range {
  position:absolute; top:1px; bottom:1px; pointer-events:none;
  border:1px solid color-mix(in srgb,#0d9488 62%,transparent); border-radius:var(--ui-radius,4px);
  background:color-mix(in srgb,#0d9488 8%,transparent);
  box-shadow:inset 0 0 0 1px color-mix(in srgb,#0d9488 20%,transparent);
}
.refinement-adapt-tag {
  position:absolute; left:3px; top:3px; max-width:calc(100% - 26px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
  padding:1px 5px; border-radius:3px; background:#0d9488; color:#fff; font-size:10px; font-weight:600; line-height:1.5;
  font-variant-numeric:tabular-nums; box-shadow:0 1px 2px rgba(13,148,136,.32);
}
.refinement-adapt-range { min-width:4px; }
.refinement-adapt-range.selected { border-color:#0d9488; box-shadow:inset 0 0 0 1px #0d9488; }
.refinement-adapt-move { inset:0; z-index:0; border:0; background:transparent; cursor:pointer; }
.refinement-adapt-move.editable { cursor:grab; touch-action:none; }
.refinement-adapt-move:active { cursor:grabbing; }
.refinement-adapt-move:focus-visible { outline:2px solid #0d9488; outline-offset:1px; }
.refinement-adapt-edge { top:0; bottom:0; z-index:2; width:14px; border:0; background:transparent; cursor:ew-resize; touch-action:none; }
.refinement-adapt-edge.from { left:0; }
.refinement-adapt-edge.end { right:0; }
.refinement-adapt-edge::after {
  content:''; position:absolute; top:50%; left:50%; width:4px; height:18px; transform:translate(-50%,-50%);
  border-radius:2px; background:#0d9488; box-shadow:0 0 0 1px var(--panel);
}
.refinement-adapt-edge:hover::after,.refinement-adapt-edge:focus-visible::after { width:5px; height:24px; }
.refinement-adapt-edge:focus-visible { outline:2px solid #0d9488; outline-offset:1px; }
</style>
