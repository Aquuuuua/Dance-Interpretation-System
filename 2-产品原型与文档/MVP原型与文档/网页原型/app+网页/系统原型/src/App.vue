<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { currentAccount, logout, hasPerm } from './lib/authStore'
import { orgName, accountIdentityLabel } from './lib/orgStore'

const route = useRoute()
const router = useRouter()
const section = computed(() => route.meta.section)

const collapsed = ref(localStorage.getItem('sidebar-collapsed') === '1')
function toggleCollapsed() {
  collapsed.value = !collapsed.value
  localStorage.setItem('sidebar-collapsed', collapsed.value ? '1' : '0')
}

const allNav = [
  { key: 'actions', label: '动作上传与处理', full: '动作库生成与管理', to: '/actions', mark: '动', group: '数据&训练' },
  { key: 'maps', label: '地图与建图任务', full: '地图与建图任务', to: '/maps', mark: '图', group: '数据&训练' },
  { key: 'dance', label: '舞蹈生成与管理', full: '舞蹈库生成与管理', to: '/dance', mark: '舞', group: '资产管理' },
  { key: 'programs', label: '节目生成与管理', full: '节目库生成与管理', to: '/programs', mark: '节', group: '节目管理' },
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
    <aside class="sidebar">
      <div class="sidebar-top">
        <div class="brandmark">S</div>
        <div class="brand" v-show="!collapsed">
          <b>赛会演艺系统</b>
          <span>Dance Show Console</span>
        </div>
        <button class="collapse-btn" @click="toggleCollapsed" :title="collapsed ? '展开导航' : '收起导航'">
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
            <span class="mark">{{ item.mark }}</span>
            <span class="label" v-show="!collapsed">{{ item.label }}</span>
          </router-link>
        </div>
      </nav>
      <div class="sidebar-user" v-if="currentAccount">
        <div class="user-avatar">{{ currentAccount.name.slice(0, 1) }}</div>
        <div class="user-info" v-show="!collapsed">
          <b>{{ currentAccount.name }}</b>
          <span>{{ accountIdentityLabel(currentAccount) }} · {{ orgName(currentAccount.org) }}</span>
        </div>
        <button class="logout-btn" @click="doLogout" title="退出登录" v-show="!collapsed">退出</button>
      </div>
    </aside>
    <main class="main">
      <router-view v-slot="{ Component, route: r }">
        <component :is="Component" :key="r.path" />
      </router-view>
    </main>
  </div>
</template>

<style>
.shell { display: flex; min-height: 100vh; background: var(--bg-grad); }

.sidebar {
  width: 256px; flex-shrink: 0; background: #fbfbfc;
  border-right: 1px solid var(--border); padding: 18px 14px; display: flex; flex-direction: column; gap: 16px;
  transition: width .18s ease;
}
.shell.collapsed .sidebar { width: 66px; padding: 18px 10px; }

.sidebar-top { display: flex; align-items: center; gap: 10px; padding: 2px 6px 10px; }
.brandmark {
  width: 34px; height: 34px; border-radius: 9px; flex-shrink: 0;
  display:flex; align-items:center; justify-content:center;
  background: var(--accent); color: #fff; font-size: 15px; font-weight: 800;
}
.brand { display:flex; flex-direction:column; min-width:0; color: var(--text); white-space: nowrap; line-height:1.1; flex:1; }
.brand b { font-size: 16px; font-weight: 800; }
.brand span { margin-top: 3px; font-size: 11px; color: var(--text-faint); font-weight: 600; }
.collapse-btn {
  width: 26px; height: 26px; flex-shrink: 0; border-radius: 7px; border: 1px solid var(--border);
  background: #fff; color: var(--text-dim); font-size: 13px; display: flex; align-items: center; justify-content: center;
}
.collapse-btn:hover { color: var(--text); border-color: var(--accent); }
.collapse-btn span { display: inline-block; transition: transform .18s ease; }
.collapse-btn span.flip { transform: rotate(180deg); }

.sidenav { display: flex; flex-direction: column; gap: 8px; }
.navgroup { display:flex; flex-direction:column; }
.sidenav-item {
  display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 0 10px; border-radius: 8px;
  font-size: 14px; font-weight: 560; color: var(--text-dim); transition: background .15s ease, color .15s ease;
  white-space: nowrap; overflow: hidden;
}
.shell.collapsed .sidenav-item { justify-content: center; padding: 0; }
.sidenav-item .mark {
  flex-shrink: 0; width: 20px; height: 20px; border-radius: 6px; background: var(--panel-2);
  color: var(--text-faint); font-size: 11px; font-weight: 800; display: flex; align-items: center; justify-content: center;
  transition: background .15s ease, color .15s ease;
}
.sidenav-item:hover { background: #f2f6fb; color: var(--text); }
.sidenav-item.active { background: var(--accent-soft); color: var(--accent); font-weight: 760; }
.sidenav-item.active .mark { background: var(--accent); color: #fff; }

.main { flex: 1; min-width: 0; padding: 8px 14px 18px 0; }
.main > div { min-height: calc(100vh - 16px); background: var(--panel); border: 1px solid var(--border); border-radius: 14px; overflow: hidden; }

.sidebar-user {
  margin-top: auto; display: flex; align-items: center; gap: 9px; padding: 10px; border-radius: 10px;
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
