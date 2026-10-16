import { createRouter, createWebHistory } from 'vue-router'
import { isLoggedIn, hasPerm } from '../lib/authStore'

const routes = [
  { path: '/', redirect: '/dance' },
  {
    path: '/login',
    name: 'login',
    component: () => import('../views/Login.vue'),
    meta: { standalone: true }
  },
  {
    path: '/actions',
    name: 'action-library',
    component: () => import('../views/ActionLibrary.vue'),
    meta: { section: 'actions', title: '动作库生成与管理' }
  },
  {
    path: '/actions/:id',
    name: 'action-edit',
    component: () => import('../views/ActionEdit.vue'),
    meta: { section: 'actions', title: '动作库生成与管理' }
  },
  {
    path: '/maps',
    name: 'map-library',
    component: () => import('../views/MapLibrary.vue'),
    meta: { section: 'maps', title: '地图与建图任务' }
  },
  {
    path: '/maps/:id',
    name: 'map-editor',
    component: () => import('../views/MapEditor.vue'),
    meta: { section: 'maps', title: '地图与建图任务' }
  },
  {
    path: '/dance',
    name: 'dance-library',
    component: () => import('../views/DanceLibrary.vue'),
    meta: { section: 'dance', title: '舞蹈库生成与管理' }
  },
  {
    path: '/dance/:id',
    name: 'dance-edit',
    component: () => import('../views/DanceEdit.vue'),
    meta: { section: 'dance', title: '舞蹈库生成与管理' }
  },
  {
    path: '/programs',
    name: 'program-library',
    component: () => import('../views/ProgramLibrary.vue'),
    meta: { section: 'programs', title: '节目库生成与管理' }
  },
  {
    path: '/programs/:id',
    name: 'program-edit',
    component: () => import('../views/ProgramEdit.vue'),
    meta: { section: 'programs', title: '节目库生成与管理' }
  },
  {
    path: '/org',
    name: 'org-management',
    component: () => import('../views/OrgManagement.vue'),
    meta: { section: 'org', title: '组织与权限管理', permKey: 'org:view' }
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

// 原型阶段的登录态和角色页面权限都是前端模拟：未登录一律回登录页，
// 登录了但角色不在页面 meta.roles 白名单内则退回默认页，正式版这层由后端接口鉴权替代。
router.beforeEach((to) => {
  if (to.meta.standalone) {
    if (isLoggedIn.value) return '/'
    return true
  }
  if (!isLoggedIn.value) return '/login'
  if (to.meta.permKey && !hasPerm(to.meta.permKey)) return '/dance'
  return true
})

export default router
