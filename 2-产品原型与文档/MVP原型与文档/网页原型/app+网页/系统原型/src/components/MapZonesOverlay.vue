<script setup>
import { zoneTypeOf, shapePathD, centroidOf, captureNaturalSize } from '../lib/mapStore'
import MapPerformanceHighlight from './MapPerformanceHighlight.vue'

// rotate=false 用在小尺寸固定框的场景（卡片缩略图/绑定预览）——那种框本身带 overflow:hidden，
// 转个角度之后图形的外接矩形变大，会被框边硬裁掉一大块，区域看着就对不上了；索性缩略图不转，
// 只在地图编辑器那种能自适应放大的大画布里应用真实旋转角度。
// fit='cover'（默认）：铺满容器裁掉多出来的部分，地图库缩略图/编辑器整图这些"直接展示"的地方用这个。
// fit='contain'：完整显示不裁一个像素，留白也留着——专门给外层还会再叠一层"聚焦某个区域"缩放平移
// 的容器用（比如队形编排页的 fitZoneZoom）：如果这里先用 cover 把图边缘裁掉，那层区域缩放不管怎么
// 平移都补不回被裁掉的像素，会导致越靠近原图边缘的区域被永久裁没——只有先完整保留全部像素，
// 外层那次"缩放到某个区域"才有真实像素可用。
const props = defineProps({
  map: { type: Object, required: true },
  rotate: { type: Boolean, default: true },
  fit: { type: String, default: 'cover' },
})
function onImgLoad(e) { captureNaturalSize(props.map, e.target) }
</script>

<template>
  <div class="map-zones-wrap" :style="{ transform: rotate ? `rotate(${map.rotation || 0}deg)` : 'none' }">
    <img class="map-zones-img" :style="{ objectFit: fit }" :src="map.imageUrl" :alt="map.name" @load="onImgLoad">
    <svg v-if="map.naturalW" class="map-zones-svg" :viewBox="`0 0 ${map.naturalW} ${map.naturalH}`" :preserveAspectRatio="fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'">
      <MapPerformanceHighlight :map="map" />
      <path
        v-for="c in map.corrections" :key="c.id" :d="shapePathD(c, false)" fill="none"
        :stroke="c.erase ? '#fff' : '#111'" :stroke-width="c.erase ? 16 : 3" stroke-linecap="round" stroke-linejoin="round"
      />
      <g v-for="z in map.zones.filter(z => z.type !== 'performance')" :key="z.id">
        <path :d="shapePathD(z, true)" :fill="zoneTypeOf(z.type).fill" :stroke="zoneTypeOf(z.type).stroke" stroke-width="2" />
        <text
          :x="centroidOf(z.points)[0]" :y="centroidOf(z.points)[1]" text-anchor="middle" dominant-baseline="middle"
          :fill="zoneTypeOf(z.type).stroke" font-size="26" font-weight="800"
          style="paint-order: stroke; stroke: #fff; stroke-width: 5px;"
        >{{ zoneTypeOf(z.type).label }}</text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.map-zones-wrap { position: absolute; inset: 0; width: 100%; height: 100%; }
.map-zones-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.map-zones-svg { position: absolute; inset: 0; width: 100%; height: 100%; }
</style>
