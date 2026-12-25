<script setup>
import EditorToolIcon from './EditorToolIcon.vue'

defineProps({
  time: { type: Number, required: true },
  duration: { type: Number, required: true },
  lastFrameTime: Number,
  step: { type: [Number, String], default: 'any' },
  playable: Boolean,
  playing: Boolean,
  canStep: Boolean,
})
const emit = defineEmits(['seek', 'jump', 'toggle', 'step'])

function timecode(value) {
  const ms = Math.round(value * 1000)
  return Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    '.' + String(ms % 1000).padStart(3, '0')
}
</script>

<template>
  <div class="result-editor-transport">
    <input type="range" aria-label="动作预览进度" min="0" :max="(lastFrameTime ?? duration) || 1" :step="step"
      :value="time" :disabled="!playable" @input="emit('seek', $event.target.valueAsNumber)">
    <span class="result-timecode">{{ timecode(time) }} / {{ timecode(duration) }}</span>
    <div class="result-editor-row">
      <div class="result-editor-buttons" role="group" aria-label="播放控制">
        <button type="button" aria-label="回到开头" title="回到开头" :disabled="!playable" @click="emit('jump', 0)">|‹</button>
        <button type="button" aria-label="上一帧" title="上一帧" :disabled="!playable || time <= 0 || !canStep"
          @click="emit('step', -1)"><EditorToolIcon name="previousFrame" /></button>
        <button type="button" class="result-play" :aria-label="playable && playing ? '暂停' : '播放'" :title="playable && playing ? '暂停' : '播放'"
          :disabled="!playable" @click="emit('toggle')">{{ playable && playing ? '⏸' : '▶' }}</button>
        <button type="button" aria-label="下一帧" title="下一帧" :disabled="!playable || time >= (lastFrameTime ?? duration) || !canStep"
          @click="emit('step', 1)"><EditorToolIcon name="nextFrame" /></button>
        <button type="button" aria-label="跳到结尾" title="跳到结尾" :disabled="!playable"
          @click="emit('jump', lastFrameTime ?? duration)">›|</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.result-editor-transport { flex:none; display:grid; grid-template-rows:13px 14px minmax(54px,1fr); gap:3px; padding:15px 14px 5px; border-top:1px solid var(--border); background:var(--motion-editor-surface,var(--panel-2)); }
.result-editor-transport input { display:block; width:100%; margin:0; height:13px; accent-color:var(--accent); }
.result-editor-row { display:grid; place-items:start center; padding-top:8px; }
.result-timecode { justify-self:end; color:var(--text-dim); font-size:10.5px; line-height:14px; font-variant-numeric:tabular-nums; white-space:nowrap; }
.result-editor-buttons { display:flex; justify-content:center; align-items:center; gap:11px; }
.result-editor-buttons button { display:grid; place-items:center; width:37px; height:37px; padding:0; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text-dim); cursor:pointer; font:inherit; }
.result-editor-buttons button:hover:not(:disabled) { border-color:var(--accent); color:var(--accent); }
.result-editor-buttons .result-play { width:46px; height:46px; background:var(--ok,#4c9c70); border-color:transparent; color:#fff; }
.result-editor-buttons .result-play:hover:not(:disabled) { border-color:transparent; color:#fff; filter:brightness(1.07); }
.result-editor-buttons button:disabled { opacity:.55; cursor:default; }
</style>
