<script setup>
import { computed } from 'vue'
import { scaleOf, footprint, rgbCss, metersToPx, aimAngles, PATTERNS } from '../lib/lightSim'

// 叠在地图上的灯光层：跟 MapZonesOverlay 同一套 viewBox（地图原图像素），放在同一个容器里就能对齐。
// 光锥 / 光斑按米画在一个 scale(kx, ky) 的组里，几何在米空间里算，换成像素交给 SVG；
// 灯具图标和编号在像素空间画，免得被非等比缩放拉扁。
// dark=true 时先压一层暗场，再用 screen 混合叠光，看起来像舞台熄了场灯。
const props = defineProps({
  map: { type: Object, required: true },
  states: { type: Array, default: () => [] }, // lightStatesAt 的结果
  lights: { type: Array, default: null }, // 只画灯位（地图编辑器用），不画光
  dark: Boolean,
  selectedId: { type: String, default: '' },
  showAngles: Boolean, // 在每台灯旁边标出此刻的水平 / 俯仰角度
  clamp: Boolean, // 模拟场地：灯在预览框外面时，灯图标贴着边画出来（光束照旧按真实位置画，从边上射进来）
})
const uid = 'lb' + Math.random().toString(36).slice(2, 7)
const k = computed(() => scaleOf(props.map))
// 两路光分开画：染色光是宽而柔的一片（光锥 + 软边光斑）；图案光是更窄的一束，光斑里画出图案的线条，颜色取色轮上的颜色。
// 只开图案光时，state 的主光束就是图案光的，所以染色那一路（washOn）不画。
const coneOf = (s, f) => {
  const px = -f.uy, py = f.ux
  return [[s.light.x, s.light.y], [s.x + px * f.ry, s.y + py * f.ry], [s.x - px * f.ry, s.y - py * f.ry]].map(p => p.join(',')).join(' ')
}
const beams = computed(() => props.states.filter(s => s.bright > 0.01).map(s => {
  const f = footprint(s.light, s)
  const washOn = s.layer !== 'pattern'
  let pat = null
  if (s.pat && s.pat.bright > 0.01) {
    const pf = footprint(s.light, { x: s.x, y: s.y, deg: s.pat.deg })
    pat = { f: pf, color: rgbCss(s.pat.color), bright: s.pat.bright, cone: coneOf(s, pf), glyph: (PATTERNS.find(x => x.key === s.pat.idx) || PATTERNS[0]).glyph }
  }
  return { s, f, washOn, pat, color: rgbCss(s.color), cone: coneOf(s, f) }
}))
const fixtures = computed(() => (props.lights || props.states.map(s => s.light)).map((l, i) => {
  const st = props.states.find(s => s.light.id === l.id)
  let [x, y] = metersToPx(props.map, l.x, l.y)
  if (props.clamp) { const m = R.value * 2; x = Math.max(m, Math.min(props.map.naturalW - m, x)); y = Math.max(m, Math.min(props.map.naturalH - m, y)) }
  return { l, i, x, y, on: st && st.bright > 0.01, color: st ? rgbCss(st.color) : '#94a3b8' }
}))
const R = computed(() => Math.max(props.map.naturalW, props.map.naturalH) / 90)
// 角度标签：由灯位、高度和此刻的照射点（含运动偏移）算出。水平 = 地图正上方为 0°、顺时针为正（-180°~180°）；
// 俯仰 = 光轴低于水平面的角度（0° 平射，90° 垂直向下）。按灯统一标准安装估算，不含现场安装偏差。
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n) + '°'
const angleTags = computed(() => {
  if (!props.showAngles) return []
  const fs = R.value * 1.9, w = fs * 5.4, h = fs * 2.75
  return fixtures.value.map(f => {
    const st = props.states.find(s => s.light.id === f.l.id)
    if (!st) return null
    const a = aimAngles(f.l, st.x, st.y)
    const pan = Math.round(a.bearing > 180 ? a.bearing - 360 : a.bearing)
    const cx = Math.max(w / 2 + 2, Math.min(props.map.naturalW - w / 2 - 2, f.x))
    const y = f.y + h + R.value * 2.1 > props.map.naturalH ? f.y - h - R.value * 2.1 : f.y + R.value * 2.1 // 下面放不下就放到灯的上面
    return { id: f.l.id, fs, w, h, x: cx, y, pan: signed(pan), tilt: Math.round(a.down) + '°', on: st.bright > 0.01 }
  }).filter(Boolean)
})
</script>

<template>
  <svg class="light-layer" :viewBox="`0 0 ${map.naturalW} ${map.naturalH}`" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <rect v-if="dark" x="0" y="0" :width="map.naturalW" :height="map.naturalH" fill="#0b1020" opacity="0.7" />
    <g :transform="`scale(${k.kx} ${k.ky})`" style="mix-blend-mode: screen">
      <defs>
        <template v-for="b in beams" :key="b.s.light.id">
          <linearGradient :id="`${uid}c${b.s.light.id}`" gradientUnits="userSpaceOnUse" :x1="b.s.light.x" :y1="b.s.light.y" :x2="b.s.x" :y2="b.s.y">
            <stop offset="0" :stop-color="b.color" :stop-opacity="0.55 * b.s.bright" />
            <stop offset="1" :stop-color="b.color" :stop-opacity="0.12 * b.s.bright" />
          </linearGradient>
          <radialGradient :id="`${uid}s${b.s.light.id}`">
            <stop offset="0" :stop-color="b.color" :stop-opacity="0.95 * b.s.bright" />
            <stop offset="0.65" :stop-color="b.color" :stop-opacity="0.6 * b.s.bright" />
            <stop offset="1" :stop-color="b.color" stop-opacity="0" />
          </radialGradient>
          <linearGradient v-if="b.pat" :id="`${uid}p${b.s.light.id}`" gradientUnits="userSpaceOnUse" :x1="b.s.light.x" :y1="b.s.light.y" :x2="b.s.x" :y2="b.s.y">
            <stop offset="0" :stop-color="b.pat.color" :stop-opacity="0.7 * b.pat.bright" />
            <stop offset="1" :stop-color="b.pat.color" :stop-opacity="0.2 * b.pat.bright" />
          </linearGradient>
        </template>
      </defs>
      <g v-for="b in beams" :key="b.s.light.id">
        <template v-if="b.washOn">
          <polygon :points="b.cone" :fill="`url(#${uid}c${b.s.light.id})`" />
          <ellipse :cx="b.s.x" :cy="b.s.y" :rx="b.f.rx" :ry="b.f.ry" :transform="`rotate(${b.f.ang} ${b.s.x} ${b.s.y})`" :fill="`url(#${uid}s${b.s.light.id})`" />
        </template>
        <template v-if="b.pat">
          <polygon :points="b.pat.cone" :fill="`url(#${uid}p${b.s.light.id})`" />
          <ellipse :cx="b.s.x" :cy="b.s.y" :rx="b.pat.f.rx" :ry="b.pat.f.ry" :transform="`rotate(${b.pat.f.ang} ${b.s.x} ${b.s.y})`" :fill="b.pat.color" :fill-opacity="0.3 * b.pat.bright" :stroke="b.pat.color" stroke-opacity="0.8" stroke-width="1.2" vector-effect="non-scaling-stroke" />
          <path :d="b.pat.glyph" fill="none" :stroke="b.pat.color" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"
            :transform="`translate(${b.s.x} ${b.s.y}) rotate(${b.pat.f.ang}) scale(${(b.pat.f.ry * 1.05) / 8 * Math.sqrt(b.pat.f.rx / Math.max(0.01, b.pat.f.ry))} ${(b.pat.f.ry * 1.05) / 8}) translate(-8 -8)`" />
        </template>
      </g>
    </g>
    <g v-for="f in fixtures" :key="f.l.id" class="fixture" :class="{ sel: selectedId === f.l.id }">
      <circle :cx="f.x" :cy="f.y" :r="R * 1.6" :fill="f.on ? f.color : '#fff'" :stroke="selectedId === f.l.id ? '#1266ff' : '#334155'" :stroke-width="R * 0.35"
        :stroke-dasharray="f.l.mount === 'floor' ? 'none' : `${R * 0.7} ${R * 0.45}`" />
      <text :x="f.x" :y="f.y" text-anchor="middle" dominant-baseline="central" :font-size="R * 1.5" font-weight="800" fill="#0f172a"
        style="paint-order: stroke; stroke: #fff; stroke-width: 3px;">{{ f.i + 1 }}</text>
    </g>
    <g v-for="t in angleTags" :key="'a' + t.id" class="angle-tag" :opacity="t.on ? 1 : 0.55">
      <rect :x="t.x - t.w / 2" :y="t.y" :width="t.w" :height="t.h" :rx="t.fs * 0.5" fill="#0f172a" fill-opacity="0.82" />
      <text :x="t.x" :y="t.y + t.h * 0.34" text-anchor="middle" dominant-baseline="central" :font-size="t.fs" fill="#fff" font-weight="700">水平 {{ t.pan }}</text>
      <text :x="t.x" :y="t.y + t.h * 0.74" text-anchor="middle" dominant-baseline="central" :font-size="t.fs" fill="#fcd34d" font-weight="700">俯仰 {{ t.tilt }}</text>
    </g>
  </svg>
</template>

<style scoped>
.light-layer { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
</style>
