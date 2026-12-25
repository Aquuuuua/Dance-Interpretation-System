<script setup>
import { watch } from 'vue'

// 「自动播放」开关：关闭时只有鼠标悬停的卡片播放预览；打开后当前页所有卡片一起循环播放。
// 只保留播放图标 + 开关，不写文字，说明放在 title 里；按库分别记住上次的选择。
const props = defineProps({ storageKey: { type: String, required: true }, bare: Boolean }) // bare：放进视图切换框里时不要自己的边框
const on = defineModel({ type: Boolean, default: false })
try { if (localStorage.getItem('autoplay:' + props.storageKey) === '1') on.value = true } catch (e) { /* 读不到存储就用默认 */ }
watch(on, v => { try { localStorage.setItem('autoplay:' + props.storageKey, v ? '1' : '0') } catch (e) { /* 忽略 */ } })
</script>

<template>
  <button type="button" role="switch" class="autoplay" :class="{ on, bare }" :aria-checked="on" aria-label="自动播放"
    :title="on ? '自动播放：开（点击关闭，改为悬停播放）' : '自动播放：关（点击打开，当前页卡片一起播放）'" @click="on = !on">
    <span class="track"><i></i></span>
  </button>
</template>

<style scoped>
.autoplay { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 8px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel, #fff); color: var(--text-faint); cursor: pointer; flex-shrink: 0; }
.autoplay:hover { border-color: var(--accent); }
.autoplay.bare { height: 100%; border: none; background: transparent; padding: 0 6px; }
.autoplay.on { color: var(--accent); }
.track { position: relative; width: 26px; height: 15px; border-radius: var(--ui-radius, 4px); background: #cbd5e1; transition: background .15s; }
.track i { position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(15,23,42,.25); transition: transform .15s; }
.autoplay.on .track { background: var(--accent); }
.autoplay.on .track i { transform: translateX(11px); }
</style>
