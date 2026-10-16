import { reactive } from 'vue'
import { roleLabels, dataScopeOfAccount, DATA_SCOPES } from './permStore'

export const organizations = reactive([
  { id: 'o1', name: '大树云智基地', owner: '王铁柱', phone: '13800000001', status: '启用', createdAt: '2026-08-10' },
  { id: 'o2', name: '示例演艺公司', owner: '李思', phone: '13800000002', status: '启用', createdAt: '2026-08-15' },
])

// 角色改成多选（roleIds），一个账号可以同时挂多个角色（如"编排专员"+"执行专员"）；
// 平台管理员不挂在任何组织下，org 留空。
export const accounts = reactive([
  { id: 'u0', name: '超级管理员', username: 'admin', org: null, roleIds: ['r-admin'], status: '启用', createdAt: '2026-08-01' },
  { id: 'u1', name: '王铁柱', username: 'wangtiezhu', org: 'o1', roleIds: ['r-org-owner'], status: '启用', createdAt: '2026-08-10' },
  { id: 'u2', name: '陈曦', username: 'chenxi', org: 'o1', roleIds: ['r-choreograph'], status: '启用', createdAt: '2026-08-11' },
  { id: 'u3', name: '刘洋', username: 'liuyang', org: 'o1', roleIds: ['r-execute'], status: '启用', createdAt: '2026-08-11' },
  { id: 'u4', name: '赵敏', username: 'zhaomin', org: 'o1', roleIds: ['r-execute'], status: '已禁用', createdAt: '2026-08-12' },
  { id: 'u8', name: '周工', username: 'zhougong', org: 'o1', roleIds: ['r-action'], status: '启用', createdAt: '2026-08-13' },
  { id: 'u5', name: '李思', username: 'lisi', org: 'o2', roleIds: ['r-org-owner'], status: '启用', createdAt: '2026-08-15' },
  { id: 'u6', name: '孙浩', username: 'sunhao', org: 'o2', roleIds: ['r-choreograph'], status: '启用', createdAt: '2026-08-16' },
  { id: 'u7', name: '郑凯', username: 'zhengkai', org: 'o2', roleIds: ['r-choreograph', 'r-execute'], status: '启用', createdAt: '2026-08-17' },
])

function today() {
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

let orgSeq = 100
export function addOrg(o) {
  const item = { id: 'o' + (orgSeq++), status: '启用', createdAt: today(), ...o }
  organizations.unshift(item)
  return item
}

export function updateOrg(id, patch) {
  const o = organizations.find(x => x.id === id)
  if (o) Object.assign(o, patch)
  return o
}

export function toggleOrgStatus(id) {
  const o = organizations.find(x => x.id === id)
  if (o) o.status = o.status === '启用' ? '已禁用' : '启用'
}

export function removeOrg(id) {
  const idx = organizations.findIndex(o => o.id === id)
  if (idx >= 0) { organizations.splice(idx, 1); return true }
  return false
}

let userSeq = 100
export function addAccount(a) {
  const item = { id: 'u' + (userSeq++), status: '启用', createdAt: today(), roleIds: [], ...a }
  accounts.unshift(item)
  return item
}

export function updateAccount(id, patch) {
  const a = accounts.find(x => x.id === id)
  if (a) Object.assign(a, patch)
  return a
}

export function removeAccount(id) {
  const idx = accounts.findIndex(a => a.id === id)
  if (idx >= 0) { accounts.splice(idx, 1); return true }
  return false
}

export function toggleAccountStatus(id) {
  const found = accounts.find(a => a.id === id)
  if (found) found.status = found.status === '启用' ? '已禁用' : '启用'
}

export function orgName(id) {
  if (!id) return '全平台'
  return organizations.find(o => o.id === id)?.name || '未分配组织'
}

export function accountCountOf(orgId) {
  return accounts.filter(a => a.org === orgId).length
}

// 侧边栏/登录页这类只有一行空间展示身份的地方用：多角色用"+"拼接展示。
export function accountIdentityLabel(a) {
  if (!a) return ''
  const labels = roleLabels(a)
  return labels.length ? labels.join(' + ') : '未分配角色'
}

export function accountDataScopeLabel(a) {
  return DATA_SCOPES[dataScopeOfAccount(a)]?.label || ''
}
