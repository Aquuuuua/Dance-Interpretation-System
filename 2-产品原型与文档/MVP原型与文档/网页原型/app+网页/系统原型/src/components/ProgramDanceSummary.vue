<script setup>
import { computed, ref } from 'vue'
import SkelPreview from './SkelPreview.vue'
const props = defineProps({ items:{ type:Array, default:()=>[] } })
const emit = defineEmits(['select','remove','preview','favorite','add'])
const expanded = ref(new Set())
const hovered = ref(null)
const groups = computed(() => {
  const result = new Map()
  for (const item of props.items) {
    const id = item.materialId || item.name
    if (!result.has(id)) result.set(id, { id, name:item.name, tag:item.tag, refs:[] })
    result.get(id).refs.push(item)
  }
  return [...result.values()].map(group => {
    const robots = new Map()
    for (const item of group.refs) {
      const id = item.slotKey ?? item.group
      if (!robots.has(id)) robots.set(id, { id, label:item.robotLabel || item.group, refs:[] })
      robots.get(id).refs.push(item)
    }
    const durations = [...new Set(group.refs.map(item => (item.end-item.start).toFixed(1)))]
    const ready = group.refs.every(item=>item.status==='可部署')
    const status = ready ? '可部署' : group.refs.some(item=>item.status==='可部署') ? '部分待重定向' : '待重定向'
    return { ...group, ready, status, robots:[...robots.values()], duration:durations.length===1 ? durations[0]+'s' : '多种时长', selected:group.refs.some(item=>item.selected), target:group.refs.find(item=>item.selected) || group.refs[0] }
  })
})
function toggle(id) {
  const next = new Set(expanded.value)
  next.has(id) ? next.delete(id) : next.add(id)
  expanded.value = next
}
function locate(robot, id) {
  if (robot.refs.length>1) expanded.value = new Set([...expanded.value,id])
  emit('select',(robot.refs.find(item=>item.selected) || robot.refs[0]).key)
}
function time(value) {
  const ticks=Math.round(Math.max(0,Number(value)||0)*10)
  return Math.floor(ticks/600)+':'+String(Math.floor(ticks/10)%60).padStart(2,'0')+'.'+ticks%10
}
</script>

<template>
  <div class="program-dance-summary">
    <div class="dance-summary-heading"><span class="dance-summary-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg></span><strong>已添加舞蹈</strong><span>{{ groups.length }} 支 · {{ items.length }} 处</span></div>
    <div class="dance-summary-body">
      <p v-if="!items.length" class="ui-hint">从舞蹈库添加后，可在这里查看使用位置。</p>
      <article v-for="group in groups" :key="group.id" class="dance-summary-card" :class="{ selected:group.selected }">
        <div class="dance-summary-main">
          <button type="button" class="dance-summary-thumb" :aria-label="'预览'+group.name" :title="'预览'+group.name" @mouseenter="hovered=group.id" @mouseleave="hovered=null" @focus="hovered=group.id" @blur="hovered=null" @click="emit('preview',group.target.key)">
            <SkelPreview v-if="hovered===group.id" :robots="[{x:50,y:83,color:'#6983c6'}]" :scale-mul=".32" :duration="group.target.end-group.target.start" />
            <svg v-else viewBox="0 0 80 88" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="40" cy="17" r="5"/><path d="M40 22v30m-12-23h24M28 29l-6 21m30-21 6 21M40 52l-10 25m10-25 10 25"/></svg>
          </button>
          <div class="dance-summary-actions">
            <button type="button" class="summary-preview" :aria-label="'预览'+group.name" title="预览" @click="emit('preview',group.target.key)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12C4.7 8.2 8 6.3 12 6.3s7.3 1.9 9.5 5.7c-2.2 3.8-5.5 5.7-9.5 5.7S4.7 15.8 2.5 12Z"/><circle cx="12" cy="12" r="2.7"/></svg></button>
            <button type="button" class="summary-favorite" :aria-pressed="!!group.target.favorite" :aria-label="(group.target.favorite ? '取消收藏' : '收藏')+group.name" :title="group.target.favorite ? '取消收藏' : '收藏'" @click="emit('favorite',group.target.key)"><svg viewBox="0 0 24 24" :fill="group.target.favorite ? 'currentColor' : 'none'" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg></button>
            <button type="button" class="summary-add" :disabled="group.target.locked" :aria-label="'再次添加'+group.name+'到'+group.target.robotLabel" :title="group.target.locked ? '轨道已锁定' : '再次添加到'+group.target.robotLabel+'轨道末尾'" @click="emit('add',group.target.key)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
          </div>
          <div class="dance-summary-info">
            <div class="dance-summary-title"><button type="button" class="dance-summary-name" :title="group.name" @click="emit('select',group.target.key)">{{ group.name }}</button><span class="dance-summary-duration">{{ group.duration }}</span></div>
            <div class="dance-summary-meta"><span class="dance-summary-status" :class="{ ready:group.ready }"><i></i>{{ group.status }}</span><span class="dance-summary-music" :title="group.tag">{{ group.tag || '无音乐' }}</span></div>
            <div class="dance-summary-creator" :title="group.target.creator+' · '+group.target.createdAt">{{ group.target.creator || '—' }}<span v-if="group.target.createdAt"> · {{ group.target.createdAt }}</span></div>
          </div>
        </div>
        <div class="dance-summary-usage"><div class="dance-summary-robots"><span>使用于</span><button v-for="robot in group.robots" :key="robot.id" type="button" :class="{ active:robot.refs.some(item=>item.selected) }" :title="robot.refs.map(item=>item.group+' · '+time(item.start)+'–'+time(item.end)).join('\n')" @click="locate(robot,group.id)">{{ robot.label }}<small v-if="robot.refs.length>1">×{{ robot.refs.length }}</small></button></div><button type="button" class="dance-summary-expand" :aria-expanded="expanded.has(group.id)" :title="'查看'+group.name+'的使用明细'" @click="toggle(group.id)">{{ group.refs.length }}处 {{ expanded.has(group.id) ? '⌃' : '⌄' }}</button></div>
        <div v-if="expanded.has(group.id)" class="dance-summary-references">
          <div v-for="item in group.refs" :key="item.key" class="dance-summary-reference" :class="{ selected:item.selected }">
            <button type="button" class="dance-reference-locate" :title="'定位'+item.group+'的片段'" @click="emit('select',item.key)"><strong>{{ item.group }}</strong><span>{{ time(item.start) }}–{{ time(item.end) }}<em v-if="item.trimmed"> · 已裁剪</em></span></button>
            <button type="button" class="dance-reference-add" :disabled="item.locked" :title="item.locked ? '轨道已锁定' : '再次添加到'+item.robotLabel+'轨道末尾'" :aria-label="'再次添加'+item.name+'到'+item.robotLabel" @click="emit('add',item.key)">＋</button>
            <button type="button" class="dance-reference-remove" :disabled="item.locked" :title="item.locked ? '轨道已锁定' : '移除'+item.group+'的这一处片段'" :aria-label="'移除'+item.group+'的这一处片段'" @click="emit('remove',item.key)">×</button>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>

<style scoped>
.program-dance-summary { display:flex; flex-direction:column; min-height:0; max-height:clamp(240px,50dvh,520px); }
.dance-summary-heading { display:flex; align-items:center; gap:7px; margin:0 -12px; padding:8px 12px; background:var(--panel-2); border-bottom:1px solid var(--border); }
.dance-summary-heading strong { color:var(--text); font-size:13px; font-weight:600; white-space:nowrap; }
.dance-summary-heading>span:last-child { margin-left:auto; color:var(--text-dim); font-size:11px; white-space:nowrap; }
.dance-summary-icon { flex:none; display:grid; place-items:center; width:20px; height:20px; border-radius:var(--ui-radius); background:var(--ok); color:#fff; }
.dance-summary-body { min-height:0; overflow-y:auto; overscroll-behavior:contain; padding:0 1px 1px; }
.dance-summary-card { margin-top:8px; padding:8px; border:1px solid transparent; border-radius:var(--ui-radius); background:var(--panel-2); }
.dance-summary-card.selected { border-color:var(--ui-selection); box-shadow:inset 0 0 0 1px var(--ui-selection); }
.dance-summary-main { display:grid; grid-template-columns:56px 20px minmax(0,1fr); align-items:center; gap:4px; }
.dance-summary-thumb { position:relative; flex:none; display:grid; place-items:center; width:56px; height:56px; overflow:hidden; padding:0; border:1px solid var(--border-soft); border-radius:var(--ui-radius); background:var(--panel-2); color:var(--text-dim); cursor:pointer; }
.dance-summary-thumb>svg { width:44px; height:50px; }
.dance-summary-info { flex:1; min-width:0; }
.dance-summary-name { display:block; flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:0; border:0; background:transparent; text-align:left; font-size:12px; font-weight:600; color:var(--text); cursor:pointer; }
.dance-summary-meta { display:flex; align-items:center; gap:6px; min-width:0; overflow:hidden; margin-top:5px; color:var(--text-dim); font-size:10px; }
.dance-summary-robots { display:flex; flex-wrap:wrap; align-items:center; gap:4px; min-width:0; }
.dance-summary-robots>span { font-size:10px; color:var(--text-dim); }
.dance-summary-robots button { display:inline-flex; align-items:center; gap:3px; height:24px; padding:0 6px; border:1px solid var(--border-soft); border-radius:var(--ui-radius); background:var(--panel-2); color:var(--text-dim); font-size:11px; cursor:pointer; }
.dance-summary-robots button.active { border-color:var(--ui-selection); color:var(--text); }
.dance-summary-robots small { font-size:10px; }
.dance-summary-title { display:flex; align-items:center; gap:4px; min-width:0; }
.dance-summary-duration { flex:none; padding:0 4px; border:1px solid color-mix(in srgb,var(--accent) 25%,transparent); border-radius:var(--ui-radius); background:var(--accent-soft); color:var(--accent); font-size:10px; line-height:16px; font-weight:600; }
.dance-summary-status { display:inline-flex; align-items:center; gap:4px; flex:none; color:var(--warn); font-size:10px; }
.dance-summary-status.ready { color:var(--ok); }
.dance-summary-status i { width:5px; height:5px; background:currentColor; border-radius:50%; }
.dance-summary-music { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.dance-summary-creator { margin-top:4px; color:var(--text-dim); font-size:10px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.dance-summary-actions { display:flex; flex-direction:column; gap:2px; }
.dance-summary-actions button { display:grid; place-items:center; width:20px; height:18px; padding:0; border:1px solid var(--border); border-radius:var(--ui-radius); background:var(--panel); cursor:pointer; }
.dance-summary-actions svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.dance-summary-actions .summary-preview { color:#5682d8; }
.dance-summary-actions .summary-favorite { color:#d36c8c; }
.dance-summary-actions .summary-add { color:var(--ok); }
.dance-summary-actions button:disabled { opacity:.4; cursor:not-allowed; }
.dance-summary-actions .summary-favorite[aria-pressed="true"] { background:color-mix(in srgb,#d36c8c 12%,var(--panel)); }
.dance-summary-actions .summary-favorite[aria-pressed="true"] svg { fill:currentColor; }
.dance-summary-usage { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; margin-top:8px; padding-top:6px; border-top:1px solid var(--border-soft); }
.dance-summary-expand { flex:none; height:24px; padding:0; border:0; background:transparent; color:var(--text-dim); font-size:11px; white-space:nowrap; cursor:pointer; }
.dance-summary-references { border-top:1px solid var(--border-soft); margin-top:4px; padding-top:4px; }
.dance-summary-reference { display:flex; align-items:center; gap:4px; padding:4px 0; border-radius:var(--ui-radius); }
.dance-summary-reference.selected { background:var(--accent-soft); }
.dance-reference-locate { flex:1; min-width:0; padding:0 2px; border:0; background:transparent; color:var(--text); text-align:left; cursor:pointer; }
.dance-reference-locate strong { display:block; font-size:11px; font-weight:500; }
.dance-reference-locate span { display:block; margin-top:2px; color:var(--text-dim); font-size:10px; font-variant-numeric:tabular-nums; }
.dance-reference-locate em { font-style:normal; }
.dance-reference-add,.dance-reference-remove { flex:none; width:24px; height:28px; padding:0; border:0; background:transparent; color:var(--ok); border-radius:var(--ui-radius); font-size:16px; cursor:pointer; }
.dance-reference-remove { color:var(--text-dim); }
.dance-reference-remove:hover { color:var(--danger); background:var(--panel-2); }
.dance-summary-reference button:disabled { opacity:.4; cursor:not-allowed; }
</style>
