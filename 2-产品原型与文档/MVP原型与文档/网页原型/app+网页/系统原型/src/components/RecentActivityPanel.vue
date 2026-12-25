<script setup>
import { computed } from 'vue'
import NavigationIcon from './NavigationIcon.vue'
import { useRouter } from 'vue-router'
import { humanActions, robotActions } from '../lib/actionStore'
import { dances } from '../lib/danceStore'
import { programs } from '../lib/programStore'
import { maps } from '../lib/mapStore'

const router = useRouter()
const icon = { dance: '舞', program: '节', action: '动', map: '图' }
const color = { dance: '#7c3aed', program: '#ee8320', action: '#1266ff', map: '#0891b2' }
const activities = computed(() => {
  const rows = [
    ...dances.map(x => ({ id: `dance-${x.id}`, type: 'dance', name: x.name, action: '舞蹈记录', time: x.time, to: { path: '/dance', query: { q: x.name } } })),
    ...programs.map(x => ({ id: `program-${x.id}`, type: 'program', name: x.name, action: '节目记录', time: x.time, to: { path: '/programs', query: { q: x.name } } })),
    ...[...humanActions, ...robotActions].map(x => ({ id: `action-${x.id}`, type: 'action', name: x.name, action: '动作上传', time: x.createdAt, to: { path: '/actions', query: { q: x.name } } })),
    ...maps.map(x => ({ id: `map-${x.id}`, type: 'map', name: x.name, action: '地图记录', time: x.createdAt, to: { path: '/maps', query: { q: x.name } } })),
  ]
  return rows.filter(x => x.name && x.time).sort((a, b) => String(b.time).localeCompare(String(a.time))).slice(0, 8)
})
function open(item) { router.push(item.to) }
</script>

<template>
  <section class="panel recent-panel">
    <div class="sec-head"><b>最近操作</b></div>
    <div class="recent-list">
      <button v-for="item in activities" :key="item.id" type="button" class="recent-item" @click="open(item)">
        <span class="recent-icon" :style="{ '--recent-color': color[item.type] }"><NavigationIcon :name="({dance:'dance',program:'programs',action:'actions',map:'maps'})[item.type]" /></span>
        <span class="recent-main"><b>{{ item.name }}</b><small>{{ item.action }}</small></span>
        <time>{{ item.time }}</time><span class="recent-arrow">›</span>
      </button>
      <div v-if="!activities.length" class="recent-empty">暂无操作记录</div>
    </div>
  </section>
</template>

<style scoped>
.recent-panel { display:flex; flex-direction:column; min-height:0; }
.sec-head { display:flex; align-items:center; gap:8px; min-height:49px; padding:0 16px; margin:0; border-bottom:1px solid var(--border); flex:none; }
.sec-head b { color:var(--text); font-size:13px; font-weight:600; white-space:nowrap; }
.sec-head span { color: var(--text-faint); font-size: 12px; line-height: 1.4; }
.recent-list { display:flex; flex-direction:column; flex:1; min-height:0; overflow:auto; padding:4px 12px 12px; }
.recent-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 6px; border: 0; border-bottom: 1px solid var(--border-soft); background: transparent; text-align: left; cursor: pointer; border-radius: var(--ui-radius, 4px); }
.recent-item:last-child { border-bottom: 0; }
.recent-item:hover { background: var(--panel-2); }
.recent-icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: var(--ui-radius, 4px); background: color-mix(in srgb, var(--recent-color) 12%, white); color: var(--recent-color); font-size: 13px; font-weight: 700; flex: 0 0 auto; }
.recent-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.recent-main b { overflow: hidden; color: var(--text); font-size: 13px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.recent-main small, .recent-item time { color: var(--text-faint); font-size: 12px; }
.recent-item time { white-space: nowrap; }
.recent-arrow { color: var(--text-faint); font-size: 18px; }
.recent-item:hover .recent-arrow { color: var(--accent); }
.recent-empty { padding: 24px 6px; color: var(--text-faint); font-size: 13px; text-align: center; }
</style>
