<script setup>
import { watch } from 'vue'

// 「列表 / 卡片」视图切换，跟电脑文件夹的「详细信息 / 大图标」一样。
// storageKey 按库区分，记住每个库各自上次选的视图；读不到本地存储时用页面给的默认视图。
const props = defineProps({ storageKey: { type: String, required: true }, remember: { type: Boolean, default: true } })
const view = defineModel({ type: String, required: true })

try {
  const saved = props.remember ? localStorage.getItem('view:' + props.storageKey) : null
  if (saved === 'list' || saved === 'card') view.value = saved
} catch (e) { /* 无痕模式等读不到存储，用默认视图 */ }
watch(view, v => { if (!props.remember) return; try { localStorage.setItem('view:' + props.storageKey, v) } catch (e) { /* 忽略 */ } })
</script>

<template>
  <div class="viewtoggle" role="group" aria-label="视图切换">
    <button type="button" class="active" :title="view === 'card' ? '当前为卡片，点击切换列表' : '当前为列表，点击切换卡片'" :aria-label="view === 'card' ? '切换到列表视图' : '切换到卡片视图'" @click="view = view === 'card' ? 'list' : 'card'">
      <svg v-if="view === 'list'" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01" /></svg>
      <svg v-else viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" /><rect x="9" y="9" width="4.5" height="4.5" rx="1" /></svg>
    </button>
    <template v-if="$slots.default"><span class="vt-sep"></span><slot /></template>
  </div>
</template>

<style scoped>
.viewtoggle { display: inline-flex; height: 34px; padding: 3px; box-sizing: border-box; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel, #fff); flex-shrink: 0; }
.viewtoggle button { width: 30px; border: none; border-radius: var(--ui-radius, 4px); background: transparent; color: var(--text-faint); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.viewtoggle button:hover { color: var(--accent); }
.viewtoggle button.active { background: var(--accent-soft, #eef4ff); color: var(--accent); }
.vt-sep { width: 1px; margin: 4px 4px; background: var(--border); }
/* 跟「自动播放」开关放在同一个框里，中间一条竖线隔开 */
svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
</style>
