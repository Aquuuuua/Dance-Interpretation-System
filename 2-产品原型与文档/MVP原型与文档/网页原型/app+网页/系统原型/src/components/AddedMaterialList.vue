<script setup>
import { computed, ref } from 'vue'
import SkelPreview from './SkelPreview.vue'
import AutoPlayToggle from './AutoPlayToggle.vue'
const props=defineProps({ items:{ type:Array, default:()=>[] }, kind:{ type:String, default:'动作' } })
defineEmits(['select','remove','preview','favorite','add'])
const hovered=ref(null)
const autoPlay=ref(false)
const cumulativeDuration=computed(()=>props.items.reduce((sum,item)=>sum+Math.max(0,item.end-item.start),0).toFixed(1))
const previewRobots=[{x:50,y:83,color:'#6983c6'}]
function time(value) {
  const ticks=Math.round(Math.max(0,Number(value)||0)*10)
  return Math.floor(ticks/600)+':'+String(Math.floor(ticks/10)%60).padStart(2,'0')+'.'+ticks%10
}
</script>
<template>
  <div class="added-material-list">
    <div class="added-material-heading"><span class="added-material-icon"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg></span><strong>已添加{{kind}}</strong><span class="added-material-count" :title="'已添加片段的累计时长，重复片段分别计数；不包含空白间隔'">{{items.length}} 段 · {{cumulativeDuration}}秒</span><AutoPlayToggle bare v-model="autoPlay" :storage-key="kind==='动作' ? 'added-actions' : 'added-dances'" /></div>
    <div class="added-material-body">
    <div v-if="!items.length" class="added-material-empty"><i>!</i><span>还没有{{kind}}，从{{kind}}库添加后显示在这里</span></div>
    <template v-for="(item,index) in items" :key="item.key">
      <div v-if="item.group && (index===0 || items[index-1].group!==item.group)" class="added-material-group">{{item.group}}</div>
      <div class="added-material-row" :class="{selected:item.selected,'is-favorite':item.favorite}">
        <button class="added-material-preview" type="button" :title="kind+'示意预览，点击定位轨道'" :aria-label="'预览并定位'+item.name" @mouseenter="hovered=item.key" @mouseleave="hovered=null" @focus="hovered=item.key" @blur="hovered=null" @click="$emit('select',item.key)">
          <SkelPreview v-if="autoPlay || hovered===item.key" :robots="previewRobots" :scale-mul=".32" :duration="item.end-item.start" />
          <svg v-else-if="kind==='动作'" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="37" cy="12" r="5"/><path d="m32 21-9 14 13 11m-13-11-10 13m19-27 9 13 9 3M32 21l-11 2-10 6"/></svg>
          <svg v-else viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="28" cy="38" r="18"/><ellipse cx="28" cy="38" rx="8" ry="18"/><path d="M10 38h36M28 20v-8M45 7v10m-5-5h10M54 20v7m-3.5-3.5h7"/></svg>
        </button>
        <div class="added-material-actions">
          <button type="button" class="added-preview-button" :aria-label="'预览'+item.name" title="预览" @click="$emit('preview',item.key)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 12C4.7 8.2 8 6.3 12 6.3s7.3 1.9 9.5 5.7c-2.2 3.8-5.5 5.7-9.5 5.7S4.7 15.8 2.5 12Z"/><circle cx="12" cy="12" r="2.7"/></svg></button>
          <button type="button" class="added-favorite-button" :aria-pressed="!!item.favorite" :aria-label="item.favorite ? '取消爱心标记'+item.name : '爱心标记'+item.name" :title="item.favorite ? '取消爱心标记' : '爱心标记'" @click="$emit('favorite',item.key)"><svg viewBox="0 0 24 24" :fill="item.favorite ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.7"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg></button>
          <button type="button" class="added-add-button" :disabled="item.locked" :aria-label="'再次添加'+item.name" title="再次添加此片段到当前轨道末尾" @click="$emit('add',item.key)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg></button>
        </div>
        <button type="button" class="added-material-select" :aria-pressed="item.selected" :title="'定位：'+item.name" @click="$emit('select',item.key)">
          <span class="added-material-details"><span class="added-material-title"><b>{{item.name}}</b><span class="added-material-duration">{{(item.end-item.start).toFixed(1)}}s</span></span><span class="added-material-tags"><span>{{kind}}片段 {{item.order}}</span><span v-if="item.trimmed || item.modified" class="added-material-edited" :title="item.trimmed ? '此片段经过裁剪或分割' : '此片段的播放速率经过调整'">{{item.trimmed ? '已裁剪' : '已修改'}}</span><span v-if="item.tag" :title="item.tag">{{item.tag}}</span></span><small>{{time(item.start)}} — {{time(item.end)}}</small></span>
        </button>
        <button type="button" class="added-material-remove" :disabled="item.locked" :title="item.locked ? '轨道已锁定' : '删除'+item.name" :aria-label="'删除'+item.name" @click="$emit('remove',item.key)"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m4 4 8 8M12 4l-8 8" /></svg></button>
      </div>
    </template>
    </div>
  </div>
</template>
<style scoped>
.added-material-list { display:flex; flex-direction:column; max-height:clamp(240px,50dvh,520px); min-height:0; }
.added-material-body { min-height:0; overflow-y:auto; overscroll-behavior:contain; margin:0 -4px; padding:0 4px 3px; }
.added-material-heading { position:relative; z-index:2; display:flex; align-items:center; flex-shrink:0; gap:7px; margin:0 -12px 0; padding:6px 10px; border-bottom:1px solid var(--border); background:#f1f4f8; box-shadow:0 3px 5px -4px rgba(15,23,42,.3); font-size:13px; }
.added-material-heading strong { font-weight:600; color:var(--text); }
.added-material-icon { display:grid; place-items:center; flex:none; width:19px; height:19px; border-radius:var(--ui-radius,4px); background:#16a34a; color:#fff; box-shadow:0 1px 2px #16a34a40; }
.added-material-count { margin-left:auto; color:var(--text-faint); font-size:10px; font-weight:400; }
.added-material-heading strong,.added-material-count { white-space:nowrap; }
.added-material-heading :deep(.autoplay.bare) { flex:none; height:22px; padding:0 2px; }
.added-material-empty { display:flex; align-items:flex-start; gap:7px; padding:7px 0 2px; color:var(--text-faint); font-size:12px; line-height:1.7; }
.added-material-empty i { display:grid; place-items:center; flex:none; width:15px; height:15px; margin-top:3px; border-radius:50%; background:#f26b3a; color:#fff; font-size:11px; font-style:normal; font-weight:700; line-height:1; }
:global(body.theme-dark .added-material-heading) { background:var(--panel-2); }
.added-material-group { padding:10px 2px 5px; font-size:12px; font-weight:600; color:var(--text-dim); }
.added-material-row { position:relative; display:grid; grid-template-columns:64px 24px minmax(0,1fr); align-items:center; gap:6px; min-width:0; margin-top:8px; padding:8px 32px 8px 8px; border:1px solid #dfe5ef; border-radius:var(--ui-radius,4px); background:#f9fbfe; }
.added-material-row:hover { border-color:#b8c5df; }
.added-material-preview { position:relative; display:grid; place-items:center; width:64px; height:72px; min-width:0; padding:0; border:1px solid #e3eaf3; border-radius:var(--ui-radius,4px); overflow:hidden; background:#f3f4f8; color:#9299a5; cursor:pointer; }
.added-material-actions { display:flex; flex-direction:column; gap:2px; }
.added-material-actions button { display:grid; place-items:center; box-sizing:border-box; width:24px; height:24px; padding:3px; border:0; border-radius:var(--ui-radius,4px); background:transparent; cursor:pointer; }
.added-material-actions svg { width:17px; height:17px; }
.added-preview-button { color:#4865f5; }.added-favorite-button { color:#e05c7c; }.added-add-button { color:#16a34a; }
.added-material-actions button:hover { background:var(--panel); }.added-material-actions button:disabled { opacity:.35; cursor:not-allowed; }
.added-material-row.is-favorite { background:#fff2f6; border-color:#f1cfdb; }
:global(body.theme-dark .added-material-row.is-favorite) { background:#3d2e41; }
.added-material-tags>.added-material-edited { color:#b45309; background:#fff4e5; }
.added-material-preview>svg { width:42px; height:42px; }
.added-material-preview:focus-visible,.added-material-select:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
:global(body.theme-dark .added-material-row) { background:var(--panel-2); border-color:var(--border); }
:global(body.theme-dark .added-material-preview) { background:var(--panel); border-color:var(--border); }
.added-material-row.selected { background:color-mix(in srgb,#f59e0b 8%,var(--panel)); outline:2px solid #f59e0b; outline-offset:-2px; border-radius:var(--ui-radius,4px); }
.added-material-select { display:flex; align-items:center; min-width:0; padding:0; border:0; background:transparent; text-align:left; color:var(--text); cursor:pointer; }
.added-material-details { flex:1; min-width:0; }.added-material-title { display:flex; align-items:center; gap:6px; min-width:0; }.added-material-details b { flex:1; display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; font-weight:600; }
.added-material-duration { flex:none; padding:1px 5px; border:1px solid #cad5ff; border-radius:var(--ui-radius,4px); background:#eef3ff; color:#4a61d7; font-size:11px; font-weight:600; }
.added-material-tags { display:flex; gap:4px; margin:6px 0; min-width:0; color:var(--text-dim); font-size:10px; }.added-material-tags>span { padding:1px 4px; border-radius:var(--ui-radius,4px); background:var(--panel-2); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.added-material-details small { display:block; font-size:10px; color:var(--text-faint); font-variant-numeric:tabular-nums; }
.added-material-remove { position:absolute; top:0; right:0; bottom:0; display:grid; place-items:center; width:24px; height:auto; padding:0; background:transparent; border:0; border-left:1px solid var(--border); border-radius:0 var(--ui-radius,4px) var(--ui-radius,4px) 0; color:var(--text-faint); opacity:.65; cursor:pointer; }
.added-material-row:hover .added-material-remove,.added-material-row:focus-within .added-material-remove { opacity:1; }
.added-material-remove:hover { color:var(--danger,#dc2626); background:color-mix(in srgb,#ef4444 9%,var(--panel)); }.added-material-remove:disabled { opacity:.35; cursor:not-allowed; }
</style>
