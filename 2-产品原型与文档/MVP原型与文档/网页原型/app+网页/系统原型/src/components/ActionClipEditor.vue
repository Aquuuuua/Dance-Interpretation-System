<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import BvhResultPreview from './BvhResultPreview.vue'
import BvhPreviewTransport from './BvhPreviewTransport.vue'
import ActionTrimTimeline from './ActionTrimTimeline.vue'
const props = defineProps({ source:{type:String,required:true}, data:{type:Object,required:true}, start:Number, end:Number, disabled:Boolean,
  showRange:{type:Boolean,default:true}, demoSource:Boolean, rangeLabel:{type:String,default:'已选'}, workspace:Boolean,
  importCutter: Boolean, clips: Array, activeClip: String,
})
const emit = defineEmits(['update:start', 'update:end', 'add-clip', 'select-clip', 'delete-clip'])
const sourceView = ref(false), playing = ref(false), error = ref('')
const cursor = ref(props.start || 0)
const frames = computed(() => props.data.motionLines.length)
const totalSeconds = computed(() => frames.value * props.data.frameTime)
const ruler = computed(() => Array.from({ length: 5 }, (_, index) => format(totalSeconds.value * index / 4)))
const selectedSeconds = computed(() => (props.end - props.start + 1) * props.data.frameTime)
const format = value => Number(value || 0).toFixed(3).replace(/\.?0+$/, '') || '0'
const clampFrame = value => Math.max(0, Math.min(frames.value-1, Math.round(value)))
let raf=0, previousTick=0, playbackSeconds=cursor.value*props.data.frameTime
function pause() { playing.value=false; cancelAnimationFrame(raf); raf=0 }
function seek(frame) {
  pause(); cursor.value=clampFrame(frame); playbackSeconds=cursor.value*props.data.frameTime
  if(cursor.value<props.start || cursor.value>props.end) sourceView.value=true
}
function seekTime(time) { seek(Math.round(time / props.data.frameTime)) }
function tick(timestamp) {
  if(!playing.value) return
  const first=sourceView.value ? 0 : props.start, last=sourceView.value ? frames.value-1 : props.end
  const lo=first*props.data.frameTime, span=(last-first+1)*props.data.frameTime
  playbackSeconds+=Math.min(.1,(timestamp-previousTick)/1000); previousTick=timestamp
  if(playbackSeconds>=lo+span || playbackSeconds<lo) playbackSeconds=lo+((playbackSeconds-lo)%span+span)%span
  cursor.value=Math.min(last,Math.floor(playbackSeconds/props.data.frameTime))
  raf=requestAnimationFrame(tick)
}
function toggle() {
  if(playing.value) { pause(); return }
  if(props.disabled || frames.value<2) return
  error.value=''
  const first=sourceView.value ? 0 : props.start, last=sourceView.value ? frames.value-1 : props.end
  if(cursor.value<first || cursor.value>last) cursor.value=first
  playbackSeconds=cursor.value*props.data.frameTime; previousTick=performance.now(); playing.value=true
  raf=requestAnimationFrame(tick)
}
function setView(original) { pause(); sourceView.value=original; cursor.value=original ? 0 : props.start }
function playTimeline(original) {
  if (playing.value && sourceView.value === original) {
    pause()
    return
  }
  pause()
  sourceView.value = original
  if (!original) cursor.value = props.start
  toggle()
}
function mark(edge) {
  pause()
  if (edge === 'start') emit('update:start', Math.min(cursor.value, props.end))
  else emit('update:end', Math.max(cursor.value, props.start))
}
function handleCutterKey(event) {
  if (!props.importCutter || props.disabled || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest?.('input:not([type="range"]), textarea, select, [contenteditable="true"]')) return
  const step = event.shiftKey ? 10 : 1
  switch (event.code) {
    case 'Space':
      if (event.target.closest?.('button')) return
      playTimeline(true)
      break
    case 'ArrowLeft': seek(cursor.value - step); break
    case 'ArrowRight': seek(cursor.value + step); break
    case 'KeyI': mark('start'); break
    case 'KeyO': mark('end'); break
    case 'Enter':
      if (event.target.closest?.('button')) return
      emit('add-clip')
      break
    case 'Delete':
    case 'Backspace':
      if (!props.activeClip) return
      emit('delete-clip', props.activeClip)
      break
    default: return
  }
  event.preventDefault()
}
defineExpose({
  previewOriginal: () => { setView(true); toggle() },
  previewSelection: () => { setView(false); toggle() },
  seek, pause, handleCutterKey,
})
function setRange(range) {
  pause();error.value='';sourceView.value=false
  emit('update:start',range.start);emit('update:end',range.end)
}
function restore() { pause(); emit('update:start',0); emit('update:end',frames.value-1); cursor.value=0; error.value=''; sourceView.value=false }
watch(()=>props.disabled,value=>{if(value)pause()})
watch(()=>[props.start,props.end],()=>{if(!sourceView.value)cursor.value=Math.max(props.start,Math.min(props.end,cursor.value))})
onBeforeUnmount(pause)
</script>

<template>
  <div class="action-clip-editor" :class="{ 'is-workspace': workspace, 'is-import-cutter': importCutter }">
    <section class="clip-preview-pane" :aria-label="workspace ? '动作预览' : undefined">
      <slot name="preview-header" />
      <div class="clip-stage-wrap">
        <BvhResultPreview :text="source" :external-time="cursor*data.frameTime" :generation="workspace" :dark-scene="importCutter" hide-transport />
        <div v-if="showRange && !workspace" class="clip-selection-overlay">{{ rangeLabel }} {{ selectedSeconds.toFixed(2) }}s <span>/ 共 {{ totalSeconds.toFixed(2) }}s</span></div>
        <span v-if="demoSource" class="clip-demo-source" title="示例骨架，非该动作真实数据">演示骨架</span>
        <template v-if="!workspace && !importCutter">
          <div class="clip-range-heading"><span>{{ format(cursor*data.frameTime) }}s / {{ format(totalSeconds) }}s · 第 {{ cursor+1 }} 帧</span><button v-if="showRange" type="button" :disabled="disabled" @click="restore">恢复整条</button></div>
          <div class="clip-floating-playback" role="group" aria-label="动作预览播放控制">
            <button type="button" class="btn small" aria-label="上一帧" title="上一帧" :disabled="disabled || cursor===0" @click="seek(cursor-1)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4v8M12 4 7 8l5 4Z" /></svg></button>
            <button type="button" class="btn small primary" :aria-label="playing ? '暂停' : '播放'" :title="playing ? '暂停' : '播放'" :disabled="disabled || frames<2" @click="toggle"><svg v-if="playing" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 4v8M11 4v8" /></svg><svg v-else viewBox="0 0 16 16" aria-hidden="true"><path d="m5 3 8 5-8 5Z" /></svg></button>
            <button type="button" class="btn small" aria-label="下一帧" title="下一帧" :disabled="disabled || cursor===frames-1" @click="seek(cursor+1)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M12 4v8M4 4l5 4-5 4Z" /></svg></button>
          </div>
        </template>
      </div>
      <BvhPreviewTransport v-if="workspace" :time="cursor * data.frameTime" :duration="totalSeconds"
        :last-frame-time="(frames - 1) * data.frameTime" :step="data.frameTime" :playable="!disabled && frames > 1"
        :playing="playing" :can-step="frames > 1" @seek="seekTime" @jump="seekTime" @toggle="toggle" @step="seek(cursor + $event)" />
    </section>
    <div class="clip-editor-pane">
      <section v-if="showRange" class="clip-trim-panel" :aria-label="workspace ? '预览时间轴' : '动作剪切'">
        <header v-if="workspace" class="clip-timeline-heading">
          <h2>时间轴</h2>
          <div>
            <span>{{ rangeLabel }} {{ format(start * data.frameTime) }}–{{ format((end + 1) * data.frameTime) }} 秒</span>
            <button type="button" class="btn small" :disabled="disabled" @click="restore">恢复整条</button>
          </div>
        </header>
        <div class="clip-track" :class="{ 'is-workspace-track': workspace }">
          <div v-if="workspace" class="clip-time-ruler" aria-hidden="true">
            <span v-for="(label, index) in ruler" :key="index">{{ label }}s</span>
          </div>
          <ActionTrimTimeline :frames="frames" :frame-time="data.frameTime" :start="start" :end="end" :cursor="cursor" :disabled="disabled"
            :show-toolbar="importCutter" :show-add="false" :playing="playing" :selection-only="!sourceView"
            :clips="clips" :active-key="activeClip" @range="setRange" @seek="seek"
            @play="playTimeline(true)" @play-selection="playTimeline(false)" @step="seek(cursor + $event)" @mark="mark" @select="emit('select-clip', $event)">
            <template v-if="importCutter" #actions>
              <button type="button" class="btn small primary" :disabled="disabled" @click="emit('add-clip')">＋ 存为片段</button>
            </template>
          </ActionTrimTimeline>
          <p v-if="error" class="ui-hint" role="alert">{{ error }}</p>
          <p v-if="workspace" class="clip-timeline-note">拖动两端调整循环预览区间，入库时可设置最终裁剪。</p>
        </div>
      </section>
      <slot name="editor" />
    </div>
  </div>
</template>

<style scoped>
.action-clip-editor { min-width:0; }
.clip-stage-wrap>:deep(.bvh-result-preview) { height:280px; }
.clip-trim-panel { padding:12px 0 0; }
.is-import-cutter .clip-stage-wrap > :deep(.bvh-result-preview) { height:clamp(220px, 36dvh, 320px); }
.is-import-cutter .clip-trim-panel { padding-top:14px; }
.is-import-cutter .clip-selection-overlay { background:transparent; font-weight:700; }
.clip-range-heading { position:absolute; z-index:1; left:12px; right:12px; bottom:8px; display:flex; align-items:center; gap:8px; pointer-events:none; }
.clip-range-heading>span { padding:4px 8px; border-radius:var(--ui-radius,4px); background:color-mix(in srgb,var(--panel) 88%,transparent); font-size:11px; color:var(--text-dim); font-variant-numeric:tabular-nums; }
.clip-range-heading button { margin-left:auto; padding:4px 8px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:color-mix(in srgb,var(--panel) 92%,transparent); color:var(--accent); font-size:11px; cursor:pointer; pointer-events:auto; }
.clip-stage-wrap { position:relative; overflow:hidden; border-radius:var(--ui-radius,4px); }
.clip-floating-playback { position:absolute; left:50%; bottom:8px; z-index:2; transform:translateX(-50%); display:flex; align-items:center; gap:4px; padding:3px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:color-mix(in srgb,var(--panel) 94%,transparent); }
.clip-floating-playback .btn { display:grid; place-items:center; width:26px; min-width:26px; height:26px; min-height:26px; padding:0; }
.clip-floating-playback svg { width:12px; height:12px; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; }
.clip-demo-source { position:absolute; right:12px; top:12px; color:var(--text-faint); font-size:10px; pointer-events:none; }
.clip-selection-overlay { position:absolute; top:12px; left:12px; padding:5px 11px; border-radius:var(--ui-radius,4px); background:rgba(11,18,32,.6); color:#fff; font-size:12px; pointer-events:none; }
.clip-selection-overlay span { font-size:11px; color:rgba(255,255,255,.65); }
.action-clip-editor.is-workspace {
  --motion-editor-surface:var(--panel-2);
  display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:18px; align-items:stretch; min-height:0;
}
.is-workspace .clip-preview-pane { display:flex; flex-direction:column; min-width:0; min-height:0; overflow:hidden; border:1px solid var(--border); border-radius:var(--ui-radius,4px); }
.is-workspace .clip-stage-wrap { display:flex; flex:1; min-height:225px; border-radius:0; }
.is-workspace .clip-stage-wrap > :deep(.bvh-result-preview) { flex:1; height:auto; }
.is-workspace .clip-preview-pane > :deep(.result-editor-transport) { border-top-color:var(--border-soft); }
.is-workspace .clip-editor-pane { display:flex; flex-direction:column; gap:12px; min-width:0; min-height:0; overflow:auto; }
.is-workspace .clip-trim-panel { flex:none; padding:0; border:1px solid var(--border); border-radius:var(--ui-radius,4px); overflow:hidden; background:var(--motion-editor-surface); }
.clip-timeline-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:43px; padding:6px 12px; border-bottom:1px solid var(--border); background:var(--panel); }
.clip-timeline-heading h2 { margin:0; font-size:14px; white-space:nowrap; }
.clip-timeline-heading > div { display:flex; align-items:center; flex-wrap:wrap; justify-content:flex-end; gap:6px 10px; color:var(--text-dim); font-size:11px; }
.clip-timeline-heading .btn { padding:0 7px; min-height:28px; white-space:nowrap; }
.is-workspace-track { padding:10px 14px 12px; }
.clip-time-ruler { display:flex; justify-content:space-between; margin-bottom:8px; color:var(--text-dim); font-size:10px; font-variant-numeric:tabular-nums; }
.clip-timeline-note { margin:8px 0 0; color:var(--text-dim); font-size:11px; }
.is-workspace .clip-demo-source { padding:3px 7px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); }
.is-workspace :deep(.result-editor-buttons button:disabled) { opacity:.55; }
.action-clip-editor button:disabled { opacity:.4; cursor:not-allowed; }
.action-clip-editor :is(button,input):focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
@media(max-height:800px) { .clip-stage-wrap>:deep(.bvh-result-preview) { height:220px; } }
@media(max-width:900px) {
  .action-clip-editor.is-workspace { grid-template-columns:minmax(0,1fr); }
  .is-workspace .clip-stage-wrap { min-height:300px; }
}
</style>
