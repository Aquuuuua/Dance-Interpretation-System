<script setup>
import { computed, useId } from 'vue'
import { shapePathD } from '../lib/mapStore'

const props = defineProps({
  map: { type: Object, required: true },
  selectedId: { type: String, default: '' },
})
const maskId = 'performance-focus-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
const zones = computed(() => (props.map.zones || []).filter(z => z.type === 'performance' && z.points?.length >= 3))
const labelSize = computed(() => Math.max(12, Math.min(28, (props.map.naturalW || 1000) * .025)))
function badge(z) {
  const xs = z.points.map(p => p[0]), ys = z.points.map(p => p[1])
  const size = labelSize.value, pad = size * .4
  const left = Math.min(...xs), top = Math.min(...ys)
  // Keep the name just inside the upper edge; it follows the same map transform as the boundary.
  return { x: left + pad, y: top + pad, width: size * 3.8, height: size * 1.65, size }
}
</script>

<template>
  <g v-if="zones.length && map.naturalW && map.naturalH" class="performance-highlight" pointer-events="none" aria-hidden="true">
    <defs>
      <mask :id="maskId" maskUnits="userSpaceOnUse" :x="0" :y="0" :width="map.naturalW" :height="map.naturalH" style="mask-type:luminance">
        <rect :width="map.naturalW" :height="map.naturalH" fill="white" />
        <path v-for="z in zones" :key="z.id" :d="shapePathD(z, true)" fill="black" />
      </mask>
    </defs>
    <rect class="performance-surround" :width="map.naturalW" :height="map.naturalH" :mask="`url(#${maskId})`" />
    <g v-for="z in zones" :key="z.id" class="performance-region" :class="{ selected: selectedId === z.id }">
      <path class="performance-fill" :d="shapePathD(z, true)" />
      <path class="performance-border-halo" :d="shapePathD(z, true)" vector-effect="non-scaling-stroke" />
      <path class="performance-border" :d="shapePathD(z, true)" vector-effect="non-scaling-stroke" />
      <g class="performance-badge" :transform="`translate(${badge(z).x},${badge(z).y})`">
        <rect :width="badge(z).width" :height="badge(z).height" :rx="labelSize * .25" vector-effect="non-scaling-stroke" />
        <text :x="badge(z).width / 2" :y="badge(z).height / 2" :font-size="labelSize" text-anchor="middle" dominant-baseline="central">表演区</text>
      </g>
    </g>
  </g>
</template>

<style scoped>
.performance-surround { fill:var(--performance-surround-color,#f8fafc); opacity:.7; }
.performance-fill { fill:#f59e0b; fill-opacity:.1; }
.performance-border-halo { fill:none; stroke:#27364c; stroke-width:4px; stroke-opacity:.85; stroke-linejoin:round; }
.performance-border { fill:none; stroke:#f59e0b; stroke-width:2px; stroke-linejoin:round; }
.performance-region.selected .performance-border-halo { stroke-width:5px; }
.performance-region.selected .performance-border { stroke-width:3px; }
.performance-badge rect { fill:#fffaf0; fill-opacity:.97; stroke:#e7a136; stroke-width:1px; }
.performance-badge text { fill:#995900; font-weight:600; }
:global(body.theme-dark) .performance-surround { --performance-surround-color:#1c2636; }
</style>
