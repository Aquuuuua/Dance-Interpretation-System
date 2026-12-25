<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import BvhResultPreview from './BvhResultPreview.vue'

const props = defineProps({
  action: { type: Object, required: true },
  processingOptions: { type: Array, default: () => [] },
})
const compare = ref(false)
const playing = ref(true)
const time = ref(0)
const linkedView = ref(null)
let raf, previous
const seconds = n => `${Number(n || 0).toFixed(1)}s`
function tick(now) {
  if (previous !== undefined && playing.value && props.action.duration > 0) {
    time.value = (time.value + Math.min((now - previous) / 1000, 0.1)) % props.action.duration
  }
  previous = now
  raf = requestAnimationFrame(tick)
}
watch(() => props.action, () => { time.value = 0; playing.value = true; linkedView.value = null; previous = undefined })
onMounted(() => { raf = requestAnimationFrame(tick) })
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
  <div class="bvh-comparison-preview">
    <div class="comparison-options">
      <div class="processing-readonly" role="group" aria-label="本次处理选项（只读）">
        <label v-for="option in processingOptions" :key="option.key"><input type="checkbox" :checked="option.checked" disabled :aria-label="option.label">{{ option.label }}</label>
      </div>
      <label><input v-model="compare" type="checkbox">处理对比</label>
    </div>
    <div class="comparison-stages" :class="{ 'is-comparing': compare }">
      <section v-if="compare" class="comparison-pane" aria-label="处理前预览">
        <div class="comparison-label">处理前</div>
        <BvhResultPreview :text="action.beforeText" :external-time="time" :linked-view="linkedView" hide-transport @view-change="linkedView = $event" />
      </section>
      <section class="comparison-pane" aria-label="处理后预览">
        <div class="comparison-label">处理后</div>
        <BvhResultPreview :text="action.text" :external-time="time" :linked-view="linkedView" hide-transport @view-change="linkedView = $event" />
      </section>
    </div>
    <div class="result-transport">
      <button type="button" class="btn small" @click="playing = !playing">{{ playing ? '暂停' : '播放' }}</button>
      <input type="range" aria-label="动作预览进度" min="0" :max="action.duration" step="0.001" v-model.number="time">
      <span>{{ seconds(time) }} / {{ seconds(action.duration) }}</span>
    </div>
  </div>
</template>

<style scoped>
.bvh-comparison-preview { flex:1; display:flex; flex-direction:column; min-height:0; min-width:0; }
.comparison-options { display:flex; align-items:center; flex-wrap:wrap; flex:0 0 auto; min-height:44px; box-sizing:border-box; gap:6px 12px; padding:8px 12px; border-bottom:1px solid var(--border); font-size:12px; line-height:20px; }
.comparison-options label { display:flex; align-items:center; flex:none; gap:5px; margin:0; white-space:nowrap; }
.comparison-options input { width:13px; height:13px; accent-color:var(--accent); margin:0; }
.processing-readonly { display:flex; align-items:center; flex-wrap:wrap; gap:4px 8px; min-width:0; margin-right:auto; font-size:11px; }
.processing-readonly label { gap:4px; color:var(--text-dim); cursor:default; }
.processing-readonly input:disabled { opacity:0.85; cursor:default; }
.comparison-options span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-faint); font-size:11px; margin-right:auto; }
.comparison-stages { display:flex; flex:1; align-self:center; width:100%; max-width:360px; min-height:0; }
.comparison-stages.is-comparing { max-width:640px; }
.comparison-pane { position:relative; display:flex; flex:1; min-width:0; min-height:0; }
.comparison-pane + .comparison-pane { border-left:1px solid var(--border); }
.comparison-pane :deep(.bvh-result-preview) { flex:1; min-height:0; }
.comparison-label { position:absolute; z-index:1; top:10px; left:12px; color:var(--text-dim); font-size:12px; pointer-events:none; }
.result-transport { display:flex; align-items:center; gap:10px; padding:10px 12px; border-top:1px solid var(--border); background:var(--panel); }
.result-transport input { flex:1; min-width:40px; accent-color:var(--accent); }
.result-transport span { color:var(--text-dim); font-size:12px; font-variant-numeric:tabular-nums; white-space:nowrap; }
</style>
