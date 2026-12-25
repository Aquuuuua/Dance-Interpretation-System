<script setup>
import { computed, ref, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { currentAccount } from '../lib/authStore'
import robotBrand from '../assets/robot-brand.jpg'
import MotionTaskMenu from './MotionTaskMenu.vue'
import { Fold, Expand } from '@element-plus/icons-vue'
defineProps({ collapsed:Boolean, navigation:Array })
const emit = defineEmits(['toggle-sidebar', 'logout'])
const route = useRoute(), router = useRouter()
const searchOpen = ref(false), query = ref(''), searchInput = ref(null)
const dark = ref(document.body.classList.contains('theme-dark'))
const pageName = computed(() => route.name === 'dance-edit' ? '舞蹈编排' : route.name === 'program-edit' ? '节目编排' : route.meta.title || '工作台')
const paths = {
  menu:'M4 5h16M10 12h10M4 19h16m2-10-3 3 3 3',
  search:'m20 20-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  settings:'m9 3 1-1h4l1 3 3 1 3 2-1 3 1 3-3 2-3 1-1 3h-4l-1-3-3-1-3-2 1-3-1-3 3-2 3-1ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  bell:'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5l-2 3ZM10 21h4M12 2v2',
  fullscreen:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',
  moon:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12',
  user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM5 21v-2a7 7 0 0 1 14 0v2',
}
async function openSearch() { searchOpen.value = true; await nextTick(); searchInput.value?.focus() }
function shortcut(e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch() } if(e.key === 'Escape') searchOpen.value = false }
function toggleTheme() {
  dark.value = !dark.value
  document.body.classList.toggle('theme-dark', dark.value)
  document.body.classList.toggle('theme-light', !dark.value)
}
async function fullscreen() { if(document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen().catch(() => {}) }
onMounted(() => window.addEventListener('keydown', shortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', shortcut))
</script>

<template>
  <header class="system-topbar" :class="{ 'sidebar-is-collapsed': collapsed }">
    <RouterLink class="system-topbar-brand" to="/workbench" aria-label="赛会演艺系统工作台"><img class="system-brand-logo" :src="robotBrand" alt="" /><span v-if="!collapsed">赛会演艺系统</span></RouterLink>
    <button type="button" class="topbar-icon topbar-sidebar-toggle" :title="collapsed ? '展开侧栏' : '收起侧栏'" :aria-label="collapsed ? '展开侧栏' : '收起侧栏'" :aria-expanded="!collapsed" @click="emit('toggle-sidebar')"><component :is="collapsed ? Expand : Fold" /></button>
    <nav class="topbar-breadcrumb" aria-label="当前位置"><RouterLink to="/workbench">仪表盘</RouterLink><span>›</span><span>赛会演艺</span><span>›</span><b>{{ pageName }}</b></nav>
    <div class="topbar-tools">
      <MotionTaskMenu />
      <div class="topbar-search-wrap">
        <button type="button" class="topbar-search" @click="openSearch"><svg viewBox="0 0 24 24"><path :d="paths.search" /></svg>搜索<kbd>Ctrl + K</kbd></button>
        <div v-if="searchOpen" class="topbar-search-panel">
          <input ref="searchInput" v-model="query" placeholder="搜索页面…" aria-label="搜索页面" />
          <button v-for="item in navigation.filter(n => !query || n.full.includes(query))" :key="item.key" type="button" @click="router.push(item.to); searchOpen = false">{{ item.full }}<span>›</span></button>
          <button type="button" class="search-close" @click="searchOpen = false">关闭</button>
        </div>
      </div>
      <details class="topbar-dropdown"><summary class="topbar-icon" title="设置" aria-label="设置"><svg viewBox="0 0 24 24"><path :d="paths.settings" /></svg></summary><div class="topbar-menu"><button type="button" @click="toggleTheme">切换{{ dark ? '浅色' : '深色' }}主题</button><button type="button" @click="emit('toggle-sidebar')">{{ collapsed ? '展开' : '收起' }}侧栏</button></div></details>
      <details class="topbar-dropdown"><summary class="topbar-icon" title="通知" aria-label="通知"><svg viewBox="0 0 24 24"><path :d="paths.bell" /></svg></summary><div class="topbar-menu"><span class="topbar-empty">暂无新通知</span></div></details>
      <button type="button" class="topbar-icon" title="全屏" aria-label="切换全屏" @click="fullscreen"><svg viewBox="0 0 24 24"><path :d="paths.fullscreen" /></svg></button>
      <button type="button" class="topbar-icon" title="切换主题" aria-label="切换主题" @click="toggleTheme"><svg viewBox="0 0 24 24"><path :d="paths.moon" /></svg></button>
      <details v-if="currentAccount" class="topbar-dropdown"><summary class="topbar-account"><span class="topbar-avatar" aria-hidden="true"><svg viewBox="0 0 24 24"><path :d="paths.user" /></svg></span><span>{{ currentAccount.name }}</span><span>⌄</span></summary><div class="topbar-menu"><button type="button" @click="emit('logout')">退出登录</button></div></details>
    </div>
  </header>
</template>

<style scoped>
.system-topbar { grid-column:1 / -1; position:sticky; top:0; z-index:100; display:flex; align-items:center; gap:16px; height:54px; box-sizing:border-box; padding:0 22px; background:var(--panel,#fff); border-bottom:1px solid var(--border,#e8ecf2); color:var(--text,#182333); }
.system-topbar-brand { display:flex; align-items:center; gap:8px; flex:none; width:170px; font-size:18px; color:#5269ff; font-weight:500; text-decoration:none; white-space:nowrap; }
.system-brand-logo { display:block; width:30px; height:30px; flex:none; object-fit:cover; border-radius:var(--ui-radius,4px); }
.system-topbar.sidebar-is-collapsed .system-topbar-brand { width:30px; margin-right:0; }
.system-topbar.sidebar-is-collapsed { padding-left:17.5px; }
.topbar-breadcrumb { min-width:0; }
svg { width:19px; height:19px; fill:none; stroke:currentColor; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; flex:none; }
.topbar-icon { width:30px; height:30px; display:inline-flex; align-items:center; justify-content:center; border:0; border-radius:var(--ui-radius, 4px); background:transparent; color:inherit; cursor:pointer; padding:0; }
.topbar-icon:hover { background:var(--panel-2,#f4f6fa); }
.topbar-sidebar-toggle { flex:none; }
.topbar-sidebar-toggle :deep(svg) { width:19px; height:19px; fill:currentColor; stroke:none; }
.topbar-breadcrumb { display:flex; align-items:center; gap:10px; font-size:13px; white-space:nowrap; }
.topbar-breadcrumb a { color:inherit; text-decoration:none; }.topbar-breadcrumb > span:nth-child(even) { color:#99a3b2; }.topbar-breadcrumb b { font-weight:400; }
.topbar-tools { margin-left:auto; display:flex; align-items:center; gap:14px; }
.topbar-search { display:flex; align-items:center; gap:7px; height:32px; border:0; border-radius:var(--ui-radius, 4px); padding:0 10px; background:var(--panel-2,#f5f6f8); color:var(--text-dim,#7d8798); font-size:13px; cursor:pointer; }
kbd { font:10px inherit; font-size:10px; margin-left:8px; color:#8793a6; background:var(--panel,#fff); padding:2px 5px; border-radius:var(--ui-radius, 4px); }
.topbar-dropdown,.topbar-search-wrap { position:relative; }.topbar-dropdown summary { list-style:none; cursor:pointer; }.topbar-dropdown summary::-webkit-details-marker { display:none; }
.topbar-account { display:flex; align-items:center; gap:8px; font-size:13px; white-space:nowrap; }.topbar-avatar { width:28px; height:28px; display:grid; place-items:center; border-radius:50%; background:var(--panel-2,#eef1f7); color:var(--text-dim,#72829b); }.topbar-avatar svg { width:17px; height:17px; }
.topbar-menu,.topbar-search-panel { position:absolute; top:calc(100% + 10px); right:0; min-width:160px; padding:7px; background:var(--panel,#fff); border:1px solid var(--border,#e5eaf1); border-radius:var(--ui-radius, 4px); box-shadow:0 6px 24px #24304718; }
.topbar-menu button,.topbar-search-panel button { display:flex; justify-content:space-between; width:100%; padding:9px; border:0; border-radius:var(--ui-radius, 4px); background:transparent; color:var(--text); text-align:left; cursor:pointer; }.topbar-menu button:hover,.topbar-search-panel button:hover { background:var(--panel-2); }
.topbar-empty { display:block; color:var(--text-faint); padding:12px; font-size:12px; }.topbar-search-panel { width:260px; }.topbar-search-panel input { width:100%; box-sizing:border-box; margin-bottom:6px; }.search-close { color:var(--text-faint) !important; }
@media(max-width:1100px) { .system-topbar-brand { width:auto; font-size:17px; }.topbar-tools { gap:6px; }.topbar-search kbd { display:none; } }
@media(max-width:800px) { .topbar-breadcrumb { display:none; }.topbar-account > span:nth-child(2) { display:none; }.system-topbar { padding:0 12px; gap:8px; } }
</style>
