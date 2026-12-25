<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { workspaceTabs, workspaceTabTitle } from '../lib/workspaceTabs'
const route=useRoute(), router=useRouter(), strip=ref(null)
const tabs=computed(()=>workspaceTabs)
const menuOpen=ref(false), query=ref(''), menuRoot=ref(null), searchInput=ref(null)
const filteredTabs=computed(()=>tabs.value.filter(tab=>workspaceTabTitle(tab).toLowerCase().includes(query.value.trim().toLowerCase())))
async function toggleMenu() { menuOpen.value=!menuOpen.value; if(menuOpen.value) { query.value=''; await nextTick(); searchInput.value?.focus() } }
function outside(e) { if(menuRoot.value && !menuRoot.value.contains(e.target)) menuOpen.value=false }
function escape(e) { if(e.key==='Escape') menuOpen.value=false }
onMounted(()=>{document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape)})
onBeforeUnmount(()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)})
async function close(tab) {
  if(tab.path==='/workbench') return
  if(tab.dirty && !window.confirm('「'+workspaceTabTitle(tab)+'」有未保存修改，关闭后将丢失这些修改。仍要关闭吗？')) return
  const index=workspaceTabs.indexOf(tab)
  if(route.path===tab.path) await router.push(workspaceTabs[index-1]?.target || workspaceTabs[index-1]?.path || '/workbench')
  const currentIndex=workspaceTabs.indexOf(tab)
  if(currentIndex>=0) workspaceTabs.splice(currentIndex,1)
}
function unload(e) { if(workspaceTabs.some(t=>t.dirty)) { e.preventDefault(); e.returnValue='' } }
watch(()=>route.path,async()=>{await nextTick();strip.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'})},{flush:'post'})
onMounted(()=>window.addEventListener('beforeunload',unload))
onBeforeUnmount(()=>window.removeEventListener('beforeunload',unload))
</script>
<template>
  <nav class="workspace-tabs" aria-label="已打开页面">
    <div ref="menuRoot" class="tabs-menu-anchor">
      <button class="tabs-menu-toggle" type="button" title="搜索已打开页面" aria-label="搜索已打开页面" :aria-expanded="menuOpen" @click="toggleMenu"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m4 6 4 4 4-4" /></svg></button>
      <div v-if="menuOpen" class="tabs-menu">
        <input ref="searchInput" v-model="query" type="search" placeholder="搜索已打开页面" aria-label="搜索已打开页面" />
        <div class="tabs-menu-heading">已打开的页面 <span>{{tabs.length}}</span></div>
        <div class="tabs-menu-list">
          <div v-for="tab in filteredTabs" :key="tab.path" class="tabs-menu-row" :class="{current:route.path===tab.path}">
            <RouterLink :to="tab.target || tab.path" @click="menuOpen=false"><span>{{workspaceTabTitle(tab)}}</span><small>{{tab.dirty ? '未保存' : route.path===tab.path ? '当前页面' : '已打开'}}</small></RouterLink>
            <button v-if="tab.path!=='/workbench'" type="button" :aria-label="'关闭'+workspaceTabTitle(tab)" @click="close(tab)">×</button>
          </div>
          <div v-if="!filteredTabs.length" class="tabs-menu-empty">没有匹配的页面</div>
        </div>
      </div>
    </div>
    <div ref="strip" class="workspace-tab-strip" role="tablist">
    <div v-for="tab in tabs" :key="tab.path" class="workspace-tab" :class="{active:route.path===tab.path}">
      <RouterLink :to="tab.target || tab.path" role="tab" :aria-selected="route.path===tab.path" :title="workspaceTabTitle(tab)+(tab.dirty?' · 未保存':'')"><i v-if="tab.dirty" class="workspace-tab-dirty" aria-label="未保存" /><span>{{workspaceTabTitle(tab)}}</span></RouterLink>
      <button v-if="tab.path!=='/workbench'" type="button" :aria-label="'关闭'+workspaceTabTitle(tab)" title="关闭页面" @click="close(tab)"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m4 4 8 8M12 4l-8 8" /></svg></button>
    </div>
    </div>
  </nav>
</template>
<style scoped>
.workspace-tabs { position:sticky; top:54px; z-index:70; box-sizing:border-box; height:36px; display:flex; align-items:flex-end; gap:6px; padding:5px 12px 0; background-color:var(--panel-2); background-image:linear-gradient(var(--border),var(--border)); background-size:100% 1px; background-position:left bottom; background-repeat:no-repeat; border:0; }
.workspace-tab-strip { display:flex; align-items:flex-end; gap:4px; flex:1; min-width:0; height:31px; overflow-x:auto; scrollbar-width:thin; }
.tabs-menu-anchor { position:relative; display:flex; align-items:center; flex:none; height:31px; padding-right:6px; }
.tabs-menu-anchor::after { content:''; position:absolute; right:0; top:8px; height:15px; width:1px; background:var(--border); }
.tabs-menu-toggle { display:grid; place-items:center; width:24px; height:24px; padding:0; border:0; border-radius:var(--ui-radius,4px); background:transparent; color:var(--text-dim); cursor:pointer; }
.tabs-menu-toggle:hover,.tabs-menu-toggle[aria-expanded="true"] { background:var(--panel); color:var(--text); }
.tabs-menu { position:absolute; top:calc(100% + 7px); left:0; width:min(340px,calc(100vw - 40px)); padding:10px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); box-shadow:0 8px 24px rgba(15,23,42,.14); }
.tabs-menu input { box-sizing:border-box; width:100%; height:34px; padding:0 10px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); }
.tabs-menu-heading { display:flex; justify-content:space-between; padding:12px 8px 8px; color:var(--text-dim); font-size:12px; }
.tabs-menu-list { max-height: min(460px,60vh); overflow:auto; }
.tabs-menu-row { display:flex; align-items:center; border-radius:var(--ui-radius,4px); }
.tabs-menu-row:hover,.tabs-menu-row.current { background:var(--panel-2); }
.tabs-menu-row a { display:flex; flex:1; flex-direction:column; min-width:0; gap:4px; padding:10px; color:var(--text); text-decoration:none; font-size:13px; }
.tabs-menu-row a span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.tabs-menu-row small { color:var(--text-faint); font-size:11px; }
.tabs-menu-row button { border:0; background:transparent; color:var(--text-dim); font-size:19px; width:28px; height:28px; margin-right:5px; cursor:pointer; }
.tabs-menu-row button:hover { color:var(--danger); }
.tabs-menu-empty { padding:20px; text-align:center; color:var(--text-faint); font-size:12px; }
.workspace-tab { position:relative; display:flex; align-items:center; box-sizing:border-box; flex:none; height:31px; border:1px solid transparent; border-radius:var(--ui-radius,4px) var(--ui-radius,4px) 0 0; background:transparent; color:var(--text-dim); }
.workspace-tab.active { color:var(--text); border-color:transparent; border-bottom-color:var(--panel); background:var(--panel); }
.workspace-tab.active a { font-weight:500; }
.workspace-tab a { display:flex; align-items:center; gap:6px; max-width:230px; height:100%; padding:0 10px; font-size:12px; text-decoration:none; color:inherit; }
.workspace-tab a span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.workspace-tab button { display:grid; place-items:center; width:21px; height:21px; flex:none; margin-right:3px; padding:0; background:transparent; border:0; border-radius:var(--ui-radius,4px); color:var(--text-faint); opacity:.35; cursor:pointer; }
.workspace-tab.active button { opacity:.65; }.workspace-tab:hover button,.workspace-tab:focus-within button { opacity:1; }.workspace-tab button:hover { background:var(--panel-2); color:var(--danger); }
.workspace-tab-dirty { width:5px; height:5px; flex:none; border-radius:50%; background:#d78b35; }
</style>
