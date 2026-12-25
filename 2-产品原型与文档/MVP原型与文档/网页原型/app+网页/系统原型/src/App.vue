<script setup>
import { computed, ref, watch, defineComponent, markRaw, provide, shallowReactive, h, onActivated, nextTick } from 'vue'
import { useRoute, useRouter, routeLocationKey } from 'vue-router'
import { currentAccount, logout, hasPerm } from './lib/authStore'
import SystemTopbar from './components/SystemTopbar.vue'
import NavigationIcon from './components/NavigationIcon.vue'
import WorkspaceTabs from './components/WorkspaceTabs.vue'
import { workspaceTabs, workspaceTabKey, openWorkspaceTab, resetWorkspaceTabs } from './lib/workspaceTabs'

const route = useRoute()
const router = useRouter()
const section = computed(() => route.meta.section)
const pageHosts = new Map()
const cacheName = path => 'Workspace_' + Array.from(path).map(c=>c.codePointAt(0).toString(36)).join('_')
const cacheNames = computed(()=>workspaceTabs.map(tab=>cacheName(tab.path)))
watch(()=>route.fullPath,()=>openWorkspaceTab(route),{immediate:true})
watch(()=>workspaceTabs.map(t=>t.path).join('|'),()=>{
  for(const path of pageHosts.keys()) if(!workspaceTabs.some(t=>t.path===path)) pageHosts.delete(path)
})
watch(()=>currentAccount.value?.id,(id,previous)=>{ if(id!==previous) { resetWorkspaceTabs(); pageHosts.clear(); if(id) openWorkspaceTab(route) } })
function pageHost(r, vnode) {
  if(!vnode) return null
  let host=pageHosts.get(r.path)
  if(!host) {
    // Each cached page receives its own route. Hidden editors must not follow the
    // active tab's params and accidentally edit a different record.
    const snapshot=shallowReactive({...r,params:{...r.params},query:{...r.query}})
    const component=markRaw(defineComponent({
      name:cacheName(r.path),
      setup() {
        provide(routeLocationKey,snapshot)
        provide(workspaceTabKey,r.path)
        onActivated(()=>nextTick(()=>window.dispatchEvent(new Event('resize'))))
        return ()=>h(vnode.type,{...vnode.props})
      },
    }))
    host={component,snapshot}; pageHosts.set(r.path,host)
  } else Object.assign(host.snapshot,{...r,params:{...r.params},query:{...r.query}})
  return host.component
}

const collapsed = ref(localStorage.getItem('sidebar-collapsed') === '1')
function toggleCollapsed() {
  collapsed.value = !collapsed.value
  localStorage.setItem('sidebar-collapsed', collapsed.value ? '1' : '0')
}

const allNav = [
  { key: 'workbench', label: '工作台', full: '工作台', to: '/workbench', mark: '台', group: '概览' },
  { key: 'actions', label: '动作库', full: '动作库生成与管理', to: '/actions', mark: '动', group: '数据&训练' },
  { key: 'music', label: '音乐库', full: '音乐库管理', to: '/music', mark: '乐', group: '资产管理' },
  { key: 'maps', label: '地图库', full: '地图库', to: '/maps', mark: '图', group: '数据&训练' },
  { key: 'fixtures', label: '灯具库', full: '灯具库', to: '/fixtures', mark: '灯', group: '资产管理' },
  { key: 'dance', label: '舞蹈库', full: '舞蹈库生成与管理', to: '/dance', mark: '舞', group: '资产管理' },
  { key: 'programs', label: '节目库', full: '节目库生成与管理', to: '/programs', mark: '节', group: '节目管理' },
  { key: 'org', label: '账号组织与权限', full: '组织与权限管理', to: '/org', mark: '权', group: '系统管理', permKey: 'org:view' },
]
// 侧边栏只展示当前账号有权进入的模块，权限口径跟 router 里的 meta.permKey 保持一致。
const nav = computed(() => allNav.filter(item => !item.permKey || hasPerm(item.permKey)))

function doLogout() {
  logout()
  router.replace('/login')
}
</script>

<template>
  <router-view v-if="route.meta.standalone" v-slot="{ Component, route: r }">
    <component :is="Component" :key="r.path" />
  </router-view>
  <div class="shell" :class="{ collapsed }" v-else>
    <SystemTopbar :collapsed="collapsed" :navigation="nav" @toggle-sidebar="toggleCollapsed" @logout="doLogout" />
    <aside class="sidebar">
      <div class="sidebar-top">
        <div class="brandmark">S</div>
        <div class="brand" v-show="!collapsed">
          <b>赛会演艺系统</b>
          <span>Dance Show Console</span>
        </div>
        <button type="button" class="collapse-btn" @click="toggleCollapsed" :title="collapsed ? '展开导航' : '收起导航'" :aria-label="collapsed ? '展开导航' : '收起导航'" :aria-expanded="!collapsed">
          <span :class="{ flip: collapsed }">‹</span>
        </button>
      </div>
      <nav class="sidenav">
        <div v-for="item in nav" :key="item.key" class="navgroup">
          <router-link
            :to="item.to"
            class="sidenav-item"
            :class="{ active: section === item.key }"
            :title="item.full"
          >
            <span class="mark"><NavigationIcon :name="item.key" /></span>
            <span class="label" v-show="!collapsed">{{ item.label }}</span>
          </router-link>
        </div>
      </nav>
    </aside>
    <WorkspaceTabs />
    <main class="main">
      <router-view v-slot="{ Component, route: r }">
        <KeepAlive :include="cacheNames"><component :is="pageHost(r, Component)" :key="r.path" /></KeepAlive>
      </router-view>
    </main>
  </div>
</template>

<style>
.shell { --workspace-tabs-height:36px; display:grid; grid-template-columns:208px minmax(0,1fr); grid-template-rows:54px 36px minmax(0,1fr); min-height:100vh; background:var(--bg-grad); }
.shell > .sidebar { grid-column:1; grid-row:2 / 4; }
.shell > .workspace-tabs { grid-column:2; grid-row:2; }
.shell > .main { grid-column:2; grid-row:3; }
.shell.collapsed { grid-template-columns:66px minmax(0,1fr); }
.shell > .sidebar { width:100%; box-sizing:border-box; }
.shell > .sidebar .sidebar-top { display:none; }
.shell.collapsed > .sidebar { width:100%; }

.sidebar {
  width:208px; flex-shrink:0; background:#fbfbfc;
  border-right:1px solid var(--border); padding:14px 12px; display:flex; flex-direction:column; gap:14px;
  transition: width .18s ease;
}
.shell.collapsed .sidebar { width: 66px; padding: 18px 10px; }

.sidebar-top { display: flex; align-items: center; gap: 10px; padding: 2px 6px 10px; }
.shell.collapsed .sidebar-top { flex-direction:column; align-items:center; gap:8px; padding:2px 0 0; }
.shell.collapsed .collapse-btn { width:28px; height:24px; border-radius:var(--ui-radius, 4px); }
.brandmark {
  width: 34px; height: 34px; border-radius: var(--ui-radius, 4px); flex-shrink: 0;
  display:flex; align-items:center; justify-content:center;
  background: var(--accent); color: #fff; font-size: 15px; font-weight: 800;
}
.brand { display:flex; flex-direction:column; min-width:0; color: var(--text); white-space: nowrap; line-height:1.1; flex:1; }
.brand b { font-size: 16px; font-weight: 800; }
.brand span { margin-top: 3px; font-size: 11px; color: var(--text-faint); font-weight: 600; }
.collapse-btn {
  width: 26px; height: 26px; flex-shrink: 0; border-radius: var(--ui-radius, 4px); border: 1px solid var(--border);
  background: #fff; color: var(--text-dim); font-size: 13px; display: flex; align-items: center; justify-content: center;
}
.collapse-btn:hover { color: var(--text); border-color: var(--accent); }
.collapse-btn:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.collapse-btn span { display: inline-block; transition: transform .18s ease; }
.collapse-btn span.flip { transform: rotate(180deg); }

.sidenav { display:flex; flex-direction:column; gap:6px; }
.navgroup { display:flex; flex-direction:column; }
.sidenav-item {
  display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 0 10px; border-radius: var(--ui-radius, 4px);
  font-size: 14px; font-weight: 560; color: var(--text-dim); transition: background .15s ease, color .15s ease;
  white-space: nowrap; overflow: hidden;
}
.shell.collapsed .sidenav-item { justify-content: center; padding: 0; }
.sidenav-item .mark {
  flex-shrink: 0; width: 20px; height: 20px; border-radius: var(--ui-radius, 4px); background: var(--panel-2);
  color: var(--text-faint); font-size: 11px; font-weight: 800; display: flex; align-items: center; justify-content: center;
  transition: background .15s ease, color .15s ease;
}
.sidenav-item:hover { background: #f2f6fb; color: var(--text); }
.sidenav-item.active { background: var(--accent-soft); color: var(--accent); font-weight: 760; }
.sidenav-item.active .mark { background: var(--accent); color: #fff; }

.main { flex: 1; min-width: 0; padding: 8px 14px 18px 0; }
.main > div { min-height: calc(100vh - 16px); background: var(--panel); border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); overflow: hidden; }
.main > .program-editpage, .main > .dance-editpage { background:transparent; border:0; border-radius:0; box-shadow:none; }

.sidebar-user {
  margin-top: auto; display: flex; align-items: center; gap: 9px; padding: 10px; border-radius: var(--ui-radius, 4px);
  border: 1px solid var(--border); background: var(--panel-2);
}
.shell.collapsed .sidebar-user { justify-content: center; padding: 8px; }
.user-avatar {
  width: 28px; height: 28px; border-radius: 50%; flex-shrink: 0; display: flex; align-items: center; justify-content: center;
  background: var(--accent); color: #fff; font-size: 12px; font-weight: 800;
}
.user-info { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.25; }
.user-info b { font-size: 12.5px; font-weight: 760; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.user-info span { font-size: 10.5px; color: var(--text-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.logout-btn {
  flex-shrink: 0; font-size: 11px; font-weight: 700; color: var(--text-faint); background: transparent; border: 0; padding: 4px 6px;
}
.logout-btn:hover { color: var(--danger); }

</style>
