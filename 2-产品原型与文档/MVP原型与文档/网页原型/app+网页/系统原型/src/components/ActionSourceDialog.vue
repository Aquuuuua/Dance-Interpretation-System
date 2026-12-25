<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowRight } from '@element-plus/icons-vue'
import textCover from '../assets/action-sources/text.webp'
import musicCover from '../assets/action-sources/music.webp'
import videoCover from '../assets/action-sources/video.webp'
import bvhCover from '../assets/action-sources/bvh.webp'
import { ACTION_SOURCES } from '../lib/actionSources'

const props = defineProps({ canGenerate: Boolean, canImport: Boolean })
const emit = defineEmits(['close', 'choose'])
const panel = ref(null)
const options = computed(() => [
  { key: 'text', cover: textCover, hint: '文字描述与姿态关键帧' },
  { key: 'music', cover: musicCover, hint: '跟随音乐节拍生成动作' },
  { key: 'video', cover: videoCover, hint: '从视频提取人体动作' },
  { key: 'bvh', cover: bvhCover, hint: '支持批量导入骨骼文件' },
].map(option => ({
  ...option,
  label: ACTION_SOURCES[option.key].label,
  disabled: option.key === 'bvh' ? !props.canImport : !props.canGenerate,
})))
let previousFocus
onMounted(async () => {
  previousFocus = document.activeElement
  await nextTick()
  panel.value?.querySelector('.source-option:not(:disabled)')?.focus()
})
onBeforeUnmount(() => { if (previousFocus?.isConnected) previousFocus.focus() })
function trapFocus(event) {
  const controls = [...panel.value.querySelectorAll('button:not(:disabled)')]
  const first = controls[0]
  const last = controls.at(-1)
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first?.focus()
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="modal-mask source-mask" @click.self="emit('close')">
      <section ref="panel" class="modal-panel source-panel" role="dialog" aria-modal="true"
        aria-labelledby="action-source-heading" @keydown.esc.prevent="emit('close')" @keydown.tab="trapFocus">
        <header class="source-heading">
          <h2 id="action-source-heading">选择动作来源</h2>
          <button type="button" class="btn" aria-label="关闭" @click="emit('close')">×</button>
        </header>
        <div class="source-grid">
          <button v-for="option in options" :key="option.key" type="button" class="source-option"
            :disabled="option.disabled" @click="emit('choose', option.key)">
            <span class="source-cover"><img :src="option.cover" alt="" width="480" height="300"></span>
            <span class="source-copy">
              <span class="source-title"><strong>{{ option.label }}</strong><ArrowRight aria-hidden="true" /></span>
              <span class="source-hint">{{ option.disabled ? '当前账号无权限' : option.hint }}</span>
            </span>
          </button>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.source-mask { z-index: 400; padding: 16px; }
.source-panel { width: min(920px, 100%); max-height: calc(100dvh - 32px); overflow: auto; background: var(--panel); color: var(--text); }
.source-heading { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px; border-bottom: 1px solid var(--border); }
.source-heading h2 { margin: 0; font-size: 16px; }
.source-heading h2, .source-heading .btn { flex: none; }
.source-heading .btn { width: 30px; min-width: 30px; min-height: 28px; padding: 0; font-size: 18px; }
.source-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; padding: 18px; }
.source-option {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 0;
  overflow: hidden;
  text-align: left;
  font: inherit;
  color: var(--text);
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: var(--ui-radius, 4px);
  cursor: pointer;
  transition: border-color .16s, background-color .16s;
}
.source-option:hover:not(:disabled), .source-option:focus-visible {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.source-option:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.source-option:disabled { cursor: not-allowed; opacity: .55; }
.source-cover { display: block; width: 100%; overflow: hidden; border-bottom: 1px solid var(--border); }
.source-cover img {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 8 / 5;
  object-fit: cover;
  transition: transform .2s ease-out;
}
.source-option:hover:not(:disabled) img { transform: scale(1.045); }
.source-copy { display: grid; gap: 5px; width: 100%; padding: 11px 12px 13px; box-sizing: border-box; }
.source-title { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 14px; }
.source-title svg { width: 14px; height: 14px; flex: none; color: var(--text-dim); }
.source-option:hover:not(:disabled) .source-title svg { color: var(--accent); }
.source-hint { color: var(--text-dim); font-size: 12px; line-height: 1.5; }
@media (prefers-reduced-motion: reduce) {
  .source-option, .source-cover img { transition: none; }
  .source-option:hover:not(:disabled) img { transform: none; }
}
@media (max-width: 740px) { .source-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 420px) { .source-grid { gap: 8px; padding: 12px; } }
</style>
