<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

// 卡片右下的「⋯」更多菜单：复制、启用 / 禁用、删除等都收在这里，悬停卡片才出现。
// 全局同一时间只开一个（模块级 openKey），点空白处关闭。
const props = defineProps({
  items: { type: Array, required: true }, // [{ label, danger?, disabled?, title?, onClick }]
  id: { type: String, required: true },
})
const emit = defineEmits(['open-change'])
const root = ref(null)
const open = ref(false)
if (!window.__cardMoreOpen) window.__cardMoreOpen = ref(null)
const openKey = window.__cardMoreOpen
watch(openKey, k => { open.value = k === props.id })
watch(open, v => emit('open-change', v))
function toggle() { openKey.value = open.value ? null : props.id }
function run(it) { if (it.disabled) return; openKey.value = null; it.onClick() }
function onDoc(e) { if (open.value && root.value && !root.value.contains(e.target)) openKey.value = null }
onMounted(() => document.addEventListener('click', onDoc))
onBeforeUnmount(() => { document.removeEventListener('click', onDoc); if (open.value) openKey.value = null })
</script>

<template>
  <div class="cmore" ref="root" @click.stop>
    <button type="button" class="cmore-btn" :class="{ open }" aria-label="更多操作" @click="toggle">⋯</button>
    <div class="cmore-menu" v-if="open">
      <button type="button" v-for="it in items" :key="it.label" :class="{ danger: it.danger }" :disabled="it.disabled" :title="it.title || ''" @click="run(it)">{{ it.label }}</button>
    </div>
  </div>
</template>

<style scoped>
.cmore { position: relative; flex-shrink: 0; }
.cmore-btn { width: 24px; height: 24px; border: none; border-radius: var(--ui-radius, 4px); background: transparent; color: var(--text-faint); font-size: 16px; line-height: 1; cursor: pointer; opacity: 0; transition: opacity .12s; }
.cmore-btn.open { opacity: 1; }
.cmore-btn:hover, .cmore-btn.open { background: #f1f5f9; color: var(--text); }
.cmore-menu { position: absolute; top: 28px; right: 0; z-index: 20; min-width: 112px; padding: 4px; background: var(--panel, #fff); border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); box-shadow: 0 8px 24px rgba(15,23,42,.14); }
.cmore-menu button { display: block; width: 100%; height: 30px; padding: 0 10px; border: none; border-radius: var(--ui-radius, 4px); background: transparent; color: var(--text); font-size: 12px; text-align: left; cursor: pointer; white-space: nowrap; }
.cmore-menu button:hover:not(:disabled) { background: var(--panel-2); }
.cmore-menu button.danger { color: var(--danger); }
.cmore-menu button:disabled { opacity: .4; cursor: not-allowed; }
</style>
