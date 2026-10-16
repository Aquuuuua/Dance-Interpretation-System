import { computed, reactive } from 'vue'
import { accounts } from './orgStore'
import { hasPerm as hasPermFor, dataScopeOfAccount } from './permStore'

// 原型阶段没有真实后端鉴权，登录=从既有账号列表里选一个身份代入，
// 正式版接入若依/JeecgBoot 后这里换成真实的账号密码 + token 校验。
const state = reactive({
  currentId: localStorage.getItem('current-account-id') || null,
})

export const currentAccount = computed(() => accounts.find(a => a.id === state.currentId) || null)
export const isLoggedIn = computed(() => !!currentAccount.value)

// 权限判断统一走 permStore 的菜单权限点(permKey)，角色/账号只是数据，不再有任何硬编码的角色名判断。
export const dataScope = computed(() => dataScopeOfAccount(currentAccount.value))
// isPlatformAdmin 兜底：数据范围=全平台 时对业务内容（动作库/舞蹈库/节目库/协同锁）一律放行，
// danceStore.js / programStore.js 里的引用不用跟着这次重构改。
export const isPlatformAdmin = computed(() => dataScope.value === 'all')
export function hasPerm(key) {
  return hasPermFor(currentAccount.value, key)
}

export function login(accountId) {
  const acc = accounts.find(a => a.id === accountId)
  if (!acc || acc.status !== '启用') return false
  state.currentId = accountId
  localStorage.setItem('current-account-id', accountId)
  return true
}

export function logout() {
  state.currentId = null
  localStorage.removeItem('current-account-id')
}
