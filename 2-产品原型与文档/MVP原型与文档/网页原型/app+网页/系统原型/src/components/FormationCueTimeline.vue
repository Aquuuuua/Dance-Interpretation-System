<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({ state: { type: Object, required: true } })
const emit = defineEmits(['action'])
const scroller = ref(null)
const scale = ref(28)
const drag = ref(null)
const active = computed(() => props.state.groups.find(g => g.id === props.state.activeId))
const focusStart = computed(() => active.value?.start ?? props.state.pendingStart ?? 0)
const end = computed(() => Math.max(20, props.state.end || 0) + 5)
const width = computed(() => Math.max(600, end.value * scale.value))
const tickStep = computed(() => scale.value < 12 ? 10 : scale.value < 24 ? 5 : 2)
const ticks = computed(() => Array.from({ length: Math.floor(end.value / tickStep.value) + 1 }, (_, i) => i * tickStep.value))
function command(type, data = {}) { emit('action', { type, ...data }) }
function togglePreview(all) {
  if (props.state.playing && !!props.state.playAll === all) command('pause')
  else command('play', { all, restart: props.state.playing || !!props.state.playAll !== all })
}
function focus() {
  nextTick(() => { if (scroller.value) scroller.value.scrollLeft = Math.max(0, focusStart.value * scale.value - 42) })
}
watch(() => `${props.state.activeId}:${focusStart.value}`, focus)
watch(scroller, focus)
watch(() => props.state.time, time => {
  if (!props.state.playing || !scroller.value) return
  const x = time * scale.value, el = scroller.value
  if (x > el.scrollLeft + el.clientWidth - 48 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 60)
})
function zoom(factor) { scale.value = Math.max(6, Math.min(120, scale.value * factor)); focus() }
function shown(block, robot = null) {
  const d = drag.value
  if (!d || block.cueId !== d.id) return { left: `${block.start * scale.value}px`, width: `${Math.max(2, block.dur * scale.value)}px` }
  const selected = d.robot == null || d.robot === robot
  const start = d.mode === 'move' || (d.mode === 'left' && selected) ? block.start + d.delta : block.start
  const duration = d.mode === 'move' || !selected ? block.dur : d.robot == null ? block.dur * d.ratio : Math.max(.5, block.dur + d.delta)
  return { left: `${start * scale.value}px`, width: `${Math.max(2, duration * scale.value)}px` }
}
function begin(event, block, robot = null) {
  if (event.button !== 0 || block.readonly) return
  event.preventDefault(); event.stopPropagation()
  command('pause')
  command('select', { id: block.cueId || block.id, robot })
  const group = props.state.groups.find(g => g.id === (block.cueId || block.id))
  const mode = event.target.dataset.edge || 'move'
  // Moving a row always moves its whole formation; only a row's end handle is individual.
  drag.value = { id: group.id, robot: mode === 'move' ? null : robot, selectedRobot: robot, mode, x: event.clientX, delta: 0, ratio: 1, group, block, moved: false }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', finish)
  window.addEventListener('pointercancel', cancel)
}
function move(event) {
  const d = drag.value
  if (!d) return
  let delta = Math.round((event.clientX - d.x) / scale.value * 10) / 10
  if (Math.abs(event.clientX - d.x) > 3) d.moved = true
  if (d.mode === 'move') delta = Math.max(-d.group.start, delta)
  if (d.mode === 'left') delta = Math.max(-d.group.start, Math.min(d.group.dur - .5, delta))
  if (d.mode === 'right') delta = Math.max(.5 - (d.robot == null ? d.group.dur : d.block.dur), delta)
  d.delta = delta
  d.ratio = (d.group.dur + (d.mode === 'left' ? -delta : delta)) / d.group.dur
}
function unbind() {
  window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', cancel)
}
function finish() {
  const d = drag.value
  drag.value = null; unbind()
  if (!d?.moved) return
  if (d.mode === 'move') command('move', { id: d.id, start: d.group.start + d.delta })
  else if (d.robot != null) command('robot-duration', { id: d.id, robot: d.robot, dur: d.block.dur + d.delta })
  else command('resize', { id: d.id, dur: d.group.dur * d.ratio, start: d.group.start + (d.mode === 'left' ? d.delta : 0) })
}
function cancel() { drag.value = null; unbind() }
function seek(event) {
  if (event.button !== 0 || event.target.closest('.fct-block,.fct-reference')) return
  event.preventDefault(); command('pause')
  const seekAt = e => {
    const rect = scroller.value.getBoundingClientRect()
    command('seek', { time: Math.max(0, Math.min(end.value, (e.clientX - rect.left + scroller.value.scrollLeft) / scale.value)) })
  }
  seekAt(event)
  const up = () => { window.removeEventListener('pointermove', seekAt); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); seekCleanup = null }
  seekCleanup?.(); seekCleanup = up
  window.addEventListener('pointermove', seekAt); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
}
let seekCleanup = null
onBeforeUnmount(() => { cancel(); seekCleanup?.() })
</script>

<template>
  <section class="formation-cue-timeline" aria-label="队形走位时间轴">
    <div class="fct-toolbar">
      <b>队形轨道</b>
      <div class="fct-transport">
        <button type="button" class="fct-preview" :disabled="!active" :class="{ playing: state.playing && !state.playAll }" :aria-label="state.playing && !state.playAll ? '暂停本节点预览' : '播放本节点'" @click="togglePreview(false)">{{ state.playing && !state.playAll ? 'Ⅱ' : '▶' }} 本节点</button>
        <button type="button" class="fct-preview" :disabled="!state.groups.length" :class="{ playing: state.playing && state.playAll }" :aria-label="state.playing && state.playAll ? '暂停全部节点预览' : '播放全部节点'" @click="togglePreview(true)">{{ state.playing && state.playAll ? 'Ⅱ' : '▶' }} 全部节点</button>
      </div>
      <div class="fct-tools">
        <button type="button" aria-label="缩小队形轨道" @click="zoom(1 / 1.3)">−</button>
        <button type="button" aria-label="放大队形轨道" @click="zoom(1.3)">＋</button>
      </div>
    </div>
    <div class="fct-body">
      <div class="fct-labels">
        <div class="fct-ruler-label">秒</div>
        <div v-for="(row, i) in state.rows" :key="i" class="fct-row-label" :class="{ selected: state.robot === i }" :style="{ '--robot-color': row.color }">{{ row.name }}</div>
      </div>
      <div ref="scroller" class="fct-scroll" @pointerdown="seek">
        <div class="fct-canvas" :style="{ width: width + 'px', '--tick-width': tickStep * scale + 'px' }">
          <div class="fct-ruler">
            <span v-for="tick in ticks" :key="tick" :style="{ left: tick * scale + 'px' }">{{ tick }}</span>
            <button v-for="g in state.groups" :key="g.id" type="button" class="fct-cue-mark" :class="{ active: g.id === state.activeId }" :style="{ left: ((drag?.id === g.id && drag.mode === 'move' ? g.start + drag.delta : g.start) * scale) + 'px' }" :title="`${g.label} · ${g.start.toFixed(1)} s`" @pointerdown="begin($event, g)" @keydown.enter="command('select', { id: g.id, robot: null })">◆ {{ g.label }}</button>
            <span v-if="state.pending" class="fct-pending-mark" :style="{ left: state.pendingStart * scale + 'px' }">◇ {{ state.pendingLabel }}</span>
          </div>
          <div v-for="(row, i) in state.rows" :key="i" class="fct-lane" :style="{ '--robot-color': row.color }">
            <div v-if="state.pending" class="fct-placeholder" :style="{ left: state.pendingStart * scale + 'px' }" aria-label="待设置走位"></div>
            <template v-for="(block, bi) in row.blocks" :key="bi">
              <div v-if="block.readonly" class="fct-reference" :style="shown(block, i)" :title="`${block.label}（舞蹈参考，只读）`">{{ block.label }}</div>
              <button v-else type="button" class="fct-block fct-walk" :class="{ active: block.cueId === state.activeId, picked: block.cueId === state.activeId && state.robot === i, linked: block.linked }" :style="shown(block, i)" :title="`${block.label} · ${block.dur.toFixed(1)} s · ${block.speed.toFixed(2)} m/s`" @pointerdown="begin($event, block, i)" @keydown.enter="command('select', { id: block.cueId, robot: i })">
                <span>{{ block.dur.toFixed(1) }} s</span><small>{{ block.speed.toFixed(2) }} m/s</small><i data-edge="right" class="fct-edge right"></i>
              </button>
            </template>
          </div>
          <div class="fct-playhead" :style="{ left: (state.time || 0) * scale + 'px' }"><i></i></div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.formation-cue-timeline { display:flex; flex-direction:column; flex:none; height:256px; min-height:0; min-width:0; margin-top:10px; border:0; border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); overflow:hidden; }
.fct-toolbar { position:relative; display:flex; flex-wrap:nowrap; align-items:center; flex:none; gap:4px; min-height:28px; padding:6px; border-bottom:1px solid var(--border); background:var(--panel-2); overflow-x:auto; overflow-y:hidden; scrollbar-width:none; }
.fct-toolbar::-webkit-scrollbar { display:none; }
.fct-toolbar b { font-size:12px; font-weight:600; white-space:nowrap; }
.fct-transport { display:flex; flex:none; align-items:center; gap:3px; margin-left:auto; }
.fct-tools { display:flex; flex:none; align-items:center; gap:3px; }
.fct-toolbar button { display:inline-flex; align-items:center; justify-content:center; height:28px; min-width:28px; padding:0 5px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text-dim); font:inherit; font-size:12px; cursor:pointer; white-space:nowrap; }
.fct-toolbar button:hover { color:var(--accent); border-color:var(--accent); }
.fct-toolbar button:disabled { opacity:.4; cursor:not-allowed; }
.fct-toolbar .fct-preview { color:var(--accent); }
.fct-toolbar .fct-preview.playing { border-color:var(--accent); background:var(--accent-soft); }
.fct-body { display:flex; min-height:0; overflow-y:auto; }
.fct-labels { flex:none; width:52px; background:var(--panel-2); border-right:1px solid var(--border); z-index:2; }
.fct-ruler-label { height:40px; display:flex; align-items:center; padding-left:8px; color:var(--text-dim); font-size:10px; }
.fct-row-label { display:flex; align-items:center; box-sizing:border-box; height:32px; padding:0 8px; border-bottom:1px solid var(--border); font-size:11px; }
.fct-row-label { color:var(--robot-color); font-weight:600; }
.fct-row-label.selected { background:var(--accent-soft); }
.fct-scroll { flex:1; min-width:0; overflow-x:auto; overflow-y:hidden; touch-action:none; }
.fct-canvas { position:relative; min-width:100%; background:repeating-linear-gradient(to right,transparent 0,transparent calc(var(--tick-width) - 1px),var(--border) var(--tick-width)); }
.fct-ruler { position:relative; height:40px; background:var(--panel-2); border-bottom:1px solid var(--border); box-sizing:border-box; }
.fct-ruler span { position:absolute; top:3px; padding-left:3px; color:var(--text-dim); font-size:10px; user-select:none; }
.fct-cue-mark { position:absolute; top:20px; max-width:140px; height:18px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:0 3px; border:0; background:var(--panel-2); color:var(--text-dim); font:inherit; font-size:10px; cursor:grab; touch-action:none; }
.fct-cue-mark.active { color:var(--accent); font-weight:600; }
.fct-ruler .fct-pending-mark { top:20px; height:18px; padding:0 3px; color:var(--text-dim); font-size:10px; white-space:nowrap; pointer-events:none; }
.fct-placeholder { position:absolute; top:5px; width:86px; height:22px; box-sizing:border-box; border:1px dashed color-mix(in srgb,var(--robot-color) 42%,var(--border)); border-radius:var(--ui-radius,4px); background:color-mix(in srgb,var(--robot-color) 4%,var(--panel)); pointer-events:none; }
.fct-lane { position:relative; height:32px; border-bottom:1px solid var(--border); box-sizing:border-box; }
.fct-block,.fct-reference { position:absolute; top:4px; height:24px; box-sizing:border-box; border-radius:var(--ui-radius,4px); overflow:hidden; white-space:nowrap; user-select:none; }
.fct-block { display:flex; align-items:center; gap:5px; padding:0 7px; border:1px solid var(--border); background:var(--panel-2); color:var(--text); font:inherit; font-size:11px; text-align:left; cursor:grab; touch-action:none; }
.fct-block>span { overflow:hidden; text-overflow:ellipsis; }
.fct-block small { flex:none; font-size:10px; opacity:.8; }
.fct-walk { border-color:color-mix(in srgb,var(--robot-color) 55%,var(--border)); background:repeating-linear-gradient(135deg,transparent 0,transparent 5px,color-mix(in srgb,var(--robot-color) 12%,transparent) 5px,color-mix(in srgb,var(--robot-color) 12%,transparent) 10px),color-mix(in srgb,var(--robot-color) 12%,var(--panel)); }
.fct-block.active { outline:1px solid var(--accent); outline-offset:-1px; }
.fct-block.picked { outline:2px solid var(--ui-accent-orange,#f26b3a); outline-offset:-2px; }
.fct-block.linked { background-image:linear-gradient(90deg,color-mix(in srgb,var(--accent) 18%,transparent),transparent 24px); }
.fct-reference { display:flex; align-items:center; padding:0 6px; border:1px solid color-mix(in srgb,var(--text-dim) 22%,var(--border)); background:color-mix(in srgb,var(--text-dim) 10%,var(--panel)); color:var(--text-dim); font-size:10px; cursor:default; }
.fct-edge { position:absolute; top:0; bottom:0; width:6px; cursor:ew-resize; }
.fct-edge.left { left:0; border-left:2px solid currentColor; }
.fct-edge.right { right:0; border-right:2px solid currentColor; }
.fct-playhead { position:absolute; top:0; bottom:0; width:1px; background:var(--accent); z-index:4; pointer-events:none; }
.fct-playhead>i { position:absolute; top:0; left:-4px; width:9px; height:9px; background:var(--accent); clip-path:polygon(0 0,100% 0,100% 55%,50% 100%,0 55%); }
button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
</style>
