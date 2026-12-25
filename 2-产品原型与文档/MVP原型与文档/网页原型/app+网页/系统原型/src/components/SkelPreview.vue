<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { startFormationSkeletonPreview } from '../lib/proto'

// 卡片预览窗口里的人体骨骼动画：挂载就开始播，卸载就停。动作 / 舞蹈传 1 台，节目按台数传多台。
// 统一风格：蓝色骨骼、无地面网格，按预览窗口大小缩放；底色由卡片封面决定（见 common.css 的 .ucover.playing / .focus）。
// 鼠标悬停时底部出现一条很细的进度线；鼠标左右移动 = 拖进度（停在对应画面），停下不动一会儿就从这里接着播。
const props = defineProps({
  robots: { type: Array, required: true },
  scaleMul: { type: Number, default: 0.55 },
  duration: { type: Number, default: 8 }, // 秒，决定一轮进度对应多少个动作循环
})
const el = ref(null)
const progress = ref(0)
const hovering = ref(false)
let stop = null, raf = 0, resumeTimer = 0, themeObserver = null
// 原型的骨骼动画是按 t 做正弦摆动的，一轮进度 = 若干个摆动周期（时长越长周期越多）
const SPAN = Math.PI * 2 * Math.max(1, Math.round(props.duration / 2))
function createPreview() {
  const time = stop?.getTime() || 0
  stop?.()
  const dark = document.body.classList.contains('theme-dark')
  stop = startFormationSkeletonPreview(el.value, () => props.robots, { scaleMul: props.scaleMul, noGround: true, interactive: false, theme: dark ? 'dark' : 'light' })
  stop.setTime(time)
}
function tick() {
  if (stop) progress.value = ((stop.getTime() % SPAN) + SPAN) % SPAN / SPAN
  raf = requestAnimationFrame(tick)
}
function onMove(e) {
  if (!stop) return
  const r = e.currentTarget.getBoundingClientRect()
  const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
  stop.setPlaying(false)
  stop.setTime(p * SPAN)
  clearTimeout(resumeTimer)
  resumeTimer = setTimeout(() => stop && stop.setPlaying(true), 700)
}
function onLeave() {
  hovering.value = false
  clearTimeout(resumeTimer)
  if (stop) stop.setPlaying(true)
}
onMounted(() => {
  createPreview()
  themeObserver = new MutationObserver(createPreview)
  themeObserver.observe(document.body, { attributes:true, attributeFilter:['class'] })
  tick()
})
onBeforeUnmount(() => { themeObserver?.disconnect(); cancelAnimationFrame(raf); clearTimeout(resumeTimer); if (stop) stop() })
</script>

<template>
  <div class="skel-wrap" @mouseenter="hovering = true" @mousemove="onMove" @mouseleave="onLeave">
    <canvas ref="el" class="skel-preview"></canvas>
    <div class="scrub" v-if="hovering"><i :style="{ width: progress * 100 + '%' }"></i></div>
  </div>
</template>

<style scoped>
.skel-wrap { position: absolute; inset: 0; }
.skel-preview { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
/* 很细的一条进度线，贴在预览窗口最底部 */
.scrub { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: rgba(100, 116, 139, .25); }
.scrub i { display: block; height: 100%; background: var(--c, var(--accent, #1266ff)); }
</style>
