<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import PageHeader from '../components/PageHeader.vue'
import { currentAccount, hasPerm, dataScope } from '../lib/authStore'
import {
  organizations, accounts,
  addOrg, updateOrg, toggleOrgStatus, removeOrg,
  addAccount, updateAccount, removeAccount, toggleAccountStatus, orgName, accountCountOf,
} from '../lib/orgStore'
import {
  MENU_TREE, roles, roleById, rolesOfAccount, roleLabels, DATA_SCOPES,
  addRole, updateRole, removeRole,
} from '../lib/permStore'
import { toast } from '../lib/proto'

const TOP_TABS = [
  { key: 'org', label: '组织管理', permKey: 'org:org' },
  { key: 'user', label: '用户管理', permKey: 'org:user' },
  { key: 'role', label: '角色管理', permKey: 'org:role' },
]
const visibleTabs = computed(() => TOP_TABS.filter(t => hasPerm(t.permKey)))
const activeTab = ref(visibleTabs.value[0]?.key || 'user')
watch(visibleTabs, (list) => {
  if (!list.some(t => t.key === activeTab.value)) activeTab.value = list[0]?.key || ''
})

const createError = ref('')

/* ---------------- 组织管理 ---------------- */
const orgQ = ref('')
const filteredOrgs = computed(() => {
  const key = orgQ.value.trim()
  if (!key) return organizations
  return organizations.filter(o => o.name.includes(key))
})

const showOrgModal = ref(false)
const editingOrgId = ref(null)
const orgForm = reactive({ name: '', owner: '', phone: '' })
function openOrgModal() {
  editingOrgId.value = null
  orgForm.name = ''; orgForm.owner = ''; orgForm.phone = ''
  createError.value = ''
  showOrgModal.value = true
}
function openEditOrgModal(o) {
  editingOrgId.value = o.id
  orgForm.name = o.name; orgForm.owner = o.owner; orgForm.phone = o.phone || ''
  createError.value = ''
  showOrgModal.value = true
}
function submitOrg() {
  if (!orgForm.name.trim()) { createError.value = '请输入组织名称'; return }
  if (!orgForm.owner.trim()) { createError.value = '请输入组织负责人'; return }
  if (editingOrgId.value) {
    updateOrg(editingOrgId.value, { name: orgForm.name.trim(), owner: orgForm.owner.trim(), phone: orgForm.phone.trim() })
  } else {
    if (!orgForm.phone.trim()) { createError.value = '请输入负责人手机号'; return }
    const org = addOrg({ name: orgForm.name.trim(), owner: orgForm.owner.trim(), phone: orgForm.phone.trim() })
    addAccount({ name: orgForm.owner.trim(), org: org.id, roleIds: ['r-org-owner'] })
  }
  showOrgModal.value = false
}
const pendingOrgDelete = ref(null)
function askDeleteOrg(o) { if (!accountCountOf(o.id)) pendingOrgDelete.value = o }
function confirmDeleteOrg() {
  if (pendingOrgDelete.value) removeOrg(pendingOrgDelete.value.id)
  pendingOrgDelete.value = null
}

/* ---------------- 用户管理 ---------------- */
// 数据范围=全平台 的账号（系统管理员）能切组织看全部账号；其余账号锁死在自己组织。
const canSeeAllOrgs = computed(() => dataScope.value === 'all')
const activeOrg = ref(canSeeAllOrgs.value ? 'all' : (currentAccount.value?.org || 'all'))
watch(currentAccount, (acc) => {
  activeOrg.value = canSeeAllOrgs.value ? 'all' : (acc?.org || 'all')
})
function selectOrg(id) { activeOrg.value = id }

const q = ref('')
const roleFilter = ref('all')
const statusFilter = ref('all')
// 系统管理员角色不通过这里新建账号分配（原型里只有唯一一个种子超级管理员账号）
const assignableRoles = computed(() => roles.filter(r => r.code !== 'admin'))

const filteredAccounts = computed(() => {
  const key = q.value.trim()
  return accounts.filter(a => {
    if (activeOrg.value !== 'all' && a.org !== activeOrg.value) return false
    if (roleFilter.value !== 'all' && !(a.roleIds || []).includes(roleFilter.value)) return false
    if (statusFilter.value !== 'all' && a.status !== statusFilter.value) return false
    if (key && !String(a.name || '').includes(key) && !String(a.username || '').includes(key)) return false
    return true
  })
})
function resetAccountFilters() {
  q.value = ''
  roleFilter.value = 'all'
  statusFilter.value = 'all'
}

const showAccountModal = ref(false)
const editingAccountId = ref(null)
const pendingDelete = ref(null)
const accountForm = reactive({ name: '', username: '', org: '', roleIds: [] })

function openAccountModal() {
  editingAccountId.value = null
  accountForm.name = ''
  accountForm.username = ''
  accountForm.org = activeOrg.value !== 'all' ? activeOrg.value : (organizations[0]?.id || '')
  accountForm.roleIds = []
  createError.value = ''
  showAccountModal.value = true
}
function openEditAccountModal(a) {
  editingAccountId.value = a.id
  accountForm.name = a.name
  accountForm.username = a.username || ''
  accountForm.org = a.org || (organizations[0]?.id || '')
  accountForm.roleIds = [...(a.roleIds || [])]
  createError.value = ''
  showAccountModal.value = true
  closeMoreMenu()
}
function toggleFormRole(id) {
  const idx = accountForm.roleIds.indexOf(id)
  if (idx >= 0) accountForm.roleIds.splice(idx, 1)
  else accountForm.roleIds.push(id)
}
function submitAccount() {
  if (!accountForm.name.trim()) { createError.value = '请输入昵称'; return }
  if (!accountForm.username.trim()) { createError.value = '请输入用户名'; return }
  if (!accountForm.org) { createError.value = '请选择所属组织'; return }
  if (!accountForm.roleIds.length) { createError.value = '至少分配一个角色'; return }
  if (editingAccountId.value) {
    updateAccount(editingAccountId.value, {
      name: accountForm.name.trim(), username: accountForm.username.trim(),
      org: accountForm.org, roleIds: [...accountForm.roleIds],
    })
  } else {
    addAccount({ name: accountForm.name.trim(), username: accountForm.username.trim(), org: accountForm.org, roleIds: [...accountForm.roleIds] })
  }
  showAccountModal.value = false
}
function askDelete(a) { pendingDelete.value = a; closeMoreMenu() }
function confirmDelete() {
  if (pendingDelete.value) removeAccount(pendingDelete.value.id)
  pendingDelete.value = null
}
function statusClass(status) { return status === '启用' ? 'ok' : 'warn' }

const pendingDetail = ref(null)
function openDetail(a) { pendingDetail.value = a; closeMoreMenu() }

const openMoreMenuId = ref(null)
function toggleMoreMenu(id) { openMoreMenuId.value = openMoreMenuId.value === id ? null : id }
function closeMoreMenu() { openMoreMenuId.value = null }
function resetPassword(a) {
  toast(`已为「${a.name}」重置密码（原型演示，未真实生效）`)
  closeMoreMenu()
}
function toggleStatusFromMenu(a) {
  toggleAccountStatus(a.id)
  closeMoreMenu()
}
function onDocClick(e) {
  if (!e.target.closest('.row-more')) closeMoreMenu()
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

/* ---------------- 角色管理 ---------------- */
const roleQ = ref('')
const filteredRoles = computed(() => {
  const key = roleQ.value.trim()
  if (!key) return roles
  return roles.filter(r => r.name.includes(key) || r.code.includes(key))
})
const selectedRoleId = ref(roles[0]?.id || null)
const selectedRole = computed(() => roleById(selectedRoleId.value))
const roleSubTab = ref('perm')
watch(selectedRoleId, () => { checkedAccountIds.value = [] })

const showRoleModal = ref(false)
const roleForm = reactive({ name: '', code: '', dataScope: 'org' })
const roleError = ref('')
function openRoleModal() {
  roleForm.name = ''; roleForm.code = ''; roleForm.dataScope = 'org'; roleError.value = ''
  showRoleModal.value = true
}
function submitRole() {
  const code = roleForm.code.trim()
  if (!roleForm.name.trim()) { roleError.value = '请输入角色名称'; return }
  if (!code) { roleError.value = '请输入角色编码'; return }
  if (roles.some(r => r.code === code)) { roleError.value = '角色编码已存在'; return }
  const r = addRole({ name: roleForm.name.trim(), code, dataScope: roleForm.dataScope, menuIds: [] })
  selectedRoleId.value = r.id
  showRoleModal.value = false
}
function roleInUse(role) { return accounts.some(a => (a.roleIds || []).includes(role.id)) }
const pendingRoleDelete = ref(null)
function askDeleteRole(r) { if (!r.builtin && !roleInUse(r)) pendingRoleDelete.value = r }
function confirmDeleteRole() {
  if (pendingRoleDelete.value) {
    const id = pendingRoleDelete.value.id
    removeRole(id)
    if (selectedRoleId.value === id) selectedRoleId.value = roles[0]?.id || null
  }
  pendingRoleDelete.value = null
}

function isChecked(permKey) { return !!selectedRole.value?.menuIds.includes(permKey) }
// 父级(查看)勾选状态只看它自己的 permKey，不由子级推导——允许"能看但不能改"这种只读角色（如组织负责人）。
function isMenuChecked(menu) { return isChecked(menu.permKey) }
function toggleMenu(menu) {
  if (!selectedRole.value || selectedRole.value.builtin) return
  const keys = new Set(selectedRole.value.menuIds)
  if (keys.has(menu.permKey)) {
    // 取消查看权限：没有查看就没法操作，子级操作权限一起清掉
    keys.delete(menu.permKey)
    menu.children.forEach(c => keys.delete(c.permKey))
  } else {
    keys.add(menu.permKey)
  }
  updateRole(selectedRole.value.id, { menuIds: [...keys] })
}
function toggleChild(menu, child) {
  if (!selectedRole.value || selectedRole.value.builtin) return
  const keys = new Set(selectedRole.value.menuIds)
  if (keys.has(child.permKey)) keys.delete(child.permKey)
  else { keys.add(child.permKey); keys.add(menu.permKey) } // 勾选操作权限=默认自带查看权限
  updateRole(selectedRole.value.id, { menuIds: [...keys] })
}
function setDataScope(scope) {
  if (!selectedRole.value || selectedRole.value.builtin) return
  updateRole(selectedRole.value.id, { dataScope: scope })
}

function accountsOfRole(role) { return accounts.filter(a => (a.roleIds || []).includes(role.id)) }
function otherRoleLabels(a, role) { return rolesOfAccount(a).filter(r => r.id !== role.id).map(r => r.name) }

const checkedAccountIds = ref([])
function unassignChecked() {
  checkedAccountIds.value.forEach(id => {
    const a = accounts.find(x => x.id === id)
    if (a) a.roleIds = (a.roleIds || []).filter(rid => rid !== selectedRole.value.id)
  })
  checkedAccountIds.value = []
}

const showAssignModal = ref(false)
const assignPickIds = ref([])
const assignableAccounts = computed(() => accounts.filter(a => !(a.roleIds || []).includes(selectedRole.value?.id)))
function openAssignModal() { assignPickIds.value = []; showAssignModal.value = true }
function confirmAssign() {
  assignPickIds.value.forEach(id => {
    const a = accounts.find(x => x.id === id)
    if (a) {
      if (!a.roleIds) a.roleIds = []
      if (!a.roleIds.includes(selectedRole.value.id)) a.roleIds.push(selectedRole.value.id)
    }
  })
  showAssignModal.value = false
}
</script>

<template>
  <div>
    <PageHeader title="组织与权限管理"></PageHeader>

    <div class="org-page-body">
      <div class="tabs page-tabs">
        <button type="button" class="tab" v-for="t in visibleTabs" :key="t.key" :class="{ active: activeTab === t.key }" @click="activeTab = t.key">{{ t.label }}</button>
      </div>

      <!-- 组织管理 -->
      <section class="panel org-table-panel" v-if="activeTab === 'org'">
        <div class="table-toolbar">
          <input class="search" type="text" v-model="orgQ" placeholder="搜索组织名称">
          <button class="pill-btn primary create-btn" @click="openOrgModal">+ 新建组织</button>
        </div>
        <div class="table-wrap">
          <table class="datatable">
            <colgroup>
              <col style="width: 200px">
              <col style="width: 140px">
              <col style="width: 150px">
              <col style="width: 90px">
              <col style="width: 90px">
              <col style="width: 150px">
              <col style="width: 170px">
            </colgroup>
            <thead>
              <tr>
                <th>组织名称</th>
                <th>负责人</th>
                <th>联系电话</th>
                <th>账号数</th>
                <th>状态</th>
                <th>创建时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="o in filteredOrgs" :key="o.id">
                <td><b>{{ o.name }}</b></td>
                <td>{{ o.owner }}</td>
                <td>{{ o.phone || '—' }}</td>
                <td>{{ accountCountOf(o.id) }}</td>
                <td><span class="badge" :class="statusClass(o.status)">{{ o.status }}</span></td>
                <td>{{ o.createdAt }}</td>
                <td>
                  <div class="row-actions">
                    <button class="action-btn subtle" @click="openEditOrgModal(o)">编辑</button>
                    <button class="action-btn subtle" @click="toggleOrgStatus(o.id)">{{ o.status === '启用' ? '禁用' : '启用' }}</button>
                    <button
                      class="action-btn danger"
                      :disabled="!!accountCountOf(o.id)"
                      :title="accountCountOf(o.id) ? '组织下还有账号，不能删除' : ''"
                      @click="askDeleteOrg(o)"
                    >删除</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="!filteredOrgs.length" class="empty-table">没有匹配的组织</div>
        </div>
      </section>

      <!-- 用户管理 -->
      <div class="layout user-layout" :class="canSeeAllOrgs ? '' : 'single'" v-if="activeTab === 'user'">
        <section class="panel org-panel" v-if="canSeeAllOrgs">
          <div class="panel-head"><span class="panel-title">组织</span></div>
          <ul class="org-list">
            <li class="org-item" :class="{ active: activeOrg === 'all' }" @click="selectOrg('all')">
              <div class="org-name">全部组织</div>
              <div class="org-meta">{{ accounts.length }} 个账号</div>
            </li>
            <li class="org-item" v-for="o in organizations" :key="o.id" :class="{ active: activeOrg === o.id }" @click="selectOrg(o.id)">
              <div class="org-name">{{ o.name }}</div>
              <div class="org-meta">负责人 {{ o.owner }} · {{ accountCountOf(o.id) }} 个账号</div>
            </li>
          </ul>
        </section>

        <section class="panel account-panel">
          <div class="table-toolbar">
            <input class="search" type="text" v-model="q" placeholder="搜索昵称/用户名">
            <select class="status-select" v-model="statusFilter">
              <option value="all">全部状态</option>
              <option value="启用">启用</option>
              <option value="已禁用">已禁用</option>
            </select>
            <button class="btn small ghost" @click="resetAccountFilters">重置</button>
            <div class="tabs role-tabs">
              <button type="button" class="tab" :class="{ active: roleFilter === 'all' }" @click="roleFilter = 'all'">全部角色</button>
              <button type="button" class="tab" v-for="r in roles" :key="r.id" :class="{ active: roleFilter === r.id }" @click="roleFilter = r.id">{{ r.name }}</button>
            </div>
            <button class="pill-btn primary create-btn" @click="openAccountModal">+ 新建账号</button>
          </div>

          <div class="table-wrap">
            <table class="datatable">
              <colgroup>
                <col style="width: 56px">
                <col style="width: 120px">
                <col style="width: 120px">
                <col style="width: 150px">
                <col style="width: 200px">
                <col style="width: 80px">
                <col style="width: 130px">
                <col style="width: 190px">
              </colgroup>
              <thead>
                <tr>
                  <th>序号</th>
                  <th>昵称</th>
                  <th>用户名</th>
                  <th>所属组织</th>
                  <th>角色</th>
                  <th>状态</th>
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(a, idx) in filteredAccounts" :key="a.id">
                  <td>{{ idx + 1 }}</td>
                  <td><b>{{ a.name }}</b></td>
                  <td>{{ a.username || '—' }}</td>
                  <td>{{ orgName(a.org) }}</td>
                  <td>
                    <div class="tag-chips" v-if="roleLabels(a).length">
                      <span class="badge accent" v-for="label in roleLabels(a)" :key="label">{{ label }}</span>
                    </div>
                    <span class="dash" v-else>—</span>
                  </td>
                  <td><span class="badge" :class="statusClass(a.status)">{{ a.status }}</span></td>
                  <td>{{ a.createdAt }}</td>
                  <td>
                    <div class="row-actions row-more">
                      <button class="action-btn subtle" @click="openDetail(a)">详情</button>
                      <button class="action-btn subtle" @click="openEditAccountModal(a)">修改</button>
                      <button class="action-btn danger" @click="askDelete(a)">删除</button>
                      <button class="action-btn subtle more-trigger" @click="toggleMoreMenu(a.id)">⋮</button>
                      <div class="more-menu" v-if="openMoreMenuId === a.id">
                        <button type="button" @click="resetPassword(a)">重置密码</button>
                        <button type="button" @click="toggleStatusFromMenu(a)">{{ a.status === '启用' ? '禁用' : '启用' }}</button>
                      </div>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-if="!filteredAccounts.length" class="empty-table">没有匹配的账号</div>
          </div>
        </section>
      </div>

      <!-- 角色管理 -->
      <div class="role-layout" v-if="activeTab === 'role'">
        <section class="panel role-list-panel">
          <div class="panel-head">
            <span class="panel-title">角色列表</span>
            <button class="btn small" @click="openRoleModal">+ 新建角色</button>
          </div>
          <input class="search role-search" type="text" v-model="roleQ" placeholder="搜索名称/编码">
          <ul class="role-list">
            <li class="role-item" v-for="r in filteredRoles" :key="r.id" :class="{ active: selectedRoleId === r.id }" @click="selectedRoleId = r.id">
              <div class="role-name-row">
                <span class="role-name">{{ r.name }}</span>
                <span class="badge accent" v-if="r.builtin">系统内置</span>
              </div>
              <div class="role-code">{{ r.code }}</div>
            </li>
          </ul>
        </section>

        <section class="panel role-detail-panel" v-if="selectedRole">
          <div class="tabs">
            <button type="button" class="tab" :class="{ active: roleSubTab === 'perm' }" @click="roleSubTab = 'perm'">功能权限</button>
            <button type="button" class="tab" :class="{ active: roleSubTab === 'users' }" @click="roleSubTab = 'users'">角色用户</button>
          </div>

          <div v-if="roleSubTab === 'perm'">
            <div class="field">
              <label>数据范围</label>
              <select :value="selectedRole.dataScope" :disabled="selectedRole.builtin" @change="setDataScope($event.target.value)">
                <option v-for="(v, k) in DATA_SCOPES" :key="k" :value="k">{{ v.label }}</option>
              </select>
            </div>

            <div class="perm-tree">
              <div class="perm-menu" v-for="menu in MENU_TREE" :key="menu.key">
                <label class="perm-row menu-row">
                  <input type="checkbox" :checked="isMenuChecked(menu)" :disabled="selectedRole.builtin" @change="toggleMenu(menu)">
                  {{ menu.name }}（查看）
                </label>
                <div class="perm-children">
                  <label class="perm-row" v-for="c in menu.children" :key="c.key">
                    <input type="checkbox" :checked="isChecked(c.permKey)" :disabled="selectedRole.builtin || !isMenuChecked(menu)" @change="toggleChild(menu, c)">
                    {{ c.name }}
                  </label>
                </div>
              </div>
            </div>

            <div class="role-actions" v-if="!selectedRole.builtin">
              <button
                class="action-btn danger"
                :disabled="roleInUse(selectedRole)"
                :title="roleInUse(selectedRole) ? '还有账号在使用这个角色，不能删除' : ''"
                @click="askDeleteRole(selectedRole)"
              >删除角色</button>
            </div>
          </div>

          <div v-if="roleSubTab === 'users'">
            <div class="table-toolbar role-user-toolbar">
              <button class="pill-btn primary" @click="openAssignModal">+ 分配角色</button>
              <button class="btn" :disabled="!checkedAccountIds.length" @click="unassignChecked">取消分配</button>
            </div>
            <div class="table-wrap">
              <table class="datatable">
                <thead>
                  <tr>
                    <th style="width:40px"></th>
                    <th>账号名</th>
                    <th>所属组织</th>
                    <th>状态</th>
                    <th>其他角色</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="a in accountsOfRole(selectedRole)" :key="a.id">
                    <td><input type="checkbox" v-model="checkedAccountIds" :value="a.id"></td>
                    <td><b>{{ a.name }}</b></td>
                    <td>{{ orgName(a.org) }}</td>
                    <td><span class="badge" :class="statusClass(a.status)">{{ a.status }}</span></td>
                    <td>{{ otherRoleLabels(a, selectedRole).join('、') || '—' }}</td>
                  </tr>
                </tbody>
              </table>
              <div v-if="!accountsOfRole(selectedRole).length" class="empty-table">还没有账号拥有这个角色</div>
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- 新建/编辑组织 -->
    <div class="modal-mask" v-if="showOrgModal" @click.self="showOrgModal = false">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">{{ editingOrgId ? '编辑组织' : '新建组织' }}</div>
          <button class="modal-close" @click="showOrgModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label>组织名称</label>
            <input type="text" v-model="orgForm.name" placeholder="例如：大树云智基地">
          </div>
          <div class="field">
            <label>组织负责人</label>
            <input type="text" v-model="orgForm.owner" :placeholder="editingOrgId ? '负责人姓名' : '负责人将自动开通一个「组织负责人」账号'">
          </div>
          <div class="field">
            <label>联系电话</label>
            <input type="text" v-model="orgForm.phone" placeholder="用于线下对接、通知">
          </div>
          <div class="field-error" v-if="createError">{{ createError }}</div>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="showOrgModal = false">取消</button>
          <button class="btn primary" @click="submitOrg">{{ editingOrgId ? '保存' : '创建' }}</button>
        </div>
      </div>
    </div>

    <!-- 删除组织确认 -->
    <div class="modal-mask" v-if="pendingOrgDelete" @click.self="pendingOrgDelete = null">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">删除组织「{{ pendingOrgDelete.name }}」？</div>
          <button class="modal-close" @click="pendingOrgDelete = null">×</button>
        </div>
        <div class="modal-body">
          <p class="danger-note">删除后无法恢复，该组织将从当前原型列表中移除。</p>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="pendingOrgDelete = null">取消</button>
          <button class="btn danger" @click="confirmDeleteOrg">删除</button>
        </div>
      </div>
    </div>

    <!-- 新建/修改账号 -->
    <div class="modal-mask" v-if="showAccountModal" @click.self="showAccountModal = false">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">{{ editingAccountId ? '修改账号' : '新建账号' }}</div>
          <button class="modal-close" @click="showAccountModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label>昵称</label>
            <input type="text" v-model="accountForm.name" placeholder="显示名称">
          </div>
          <div class="field">
            <label>用户名</label>
            <input type="text" v-model="accountForm.username" placeholder="登录用账号，例如 zhangsan">
          </div>
          <div class="field">
            <label>所属组织</label>
            <select v-model="accountForm.org">
              <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
            </select>
          </div>
          <div class="field full">
            <label>分配角色（可多选）</label>
            <div class="checks">
              <label v-for="r in assignableRoles" :key="r.id">
                <input type="checkbox" :checked="accountForm.roleIds.includes(r.id)" @change="toggleFormRole(r.id)"> {{ r.name }}（{{ r.remark }}）
              </label>
            </div>
            <p class="panel-note">角色可以任意组合勾选，权限取所有勾选角色的并集，至少选一个。</p>
          </div>
          <div class="field-error" v-if="createError">{{ createError }}</div>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="showAccountModal = false">取消</button>
          <button class="btn primary" @click="submitAccount">{{ editingAccountId ? '保存' : '创建' }}</button>
        </div>
      </div>
    </div>

    <!-- 账号详情 -->
    <div class="modal-mask" v-if="pendingDetail" @click.self="pendingDetail = null">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">账号详情</div>
          <button class="modal-close" @click="pendingDetail = null">×</button>
        </div>
        <div class="modal-body">
          <div class="detail-rows">
            <div class="detail-row"><span class="k">昵称</span><span class="v">{{ pendingDetail.name }}</span></div>
            <div class="detail-row"><span class="k">用户名</span><span class="v">{{ pendingDetail.username || '—' }}</span></div>
            <div class="detail-row"><span class="k">所属组织</span><span class="v">{{ orgName(pendingDetail.org) }}</span></div>
            <div class="detail-row">
              <span class="k">角色</span>
              <span class="v">
                <div class="tag-chips" v-if="roleLabels(pendingDetail).length">
                  <span class="badge accent" v-for="label in roleLabels(pendingDetail)" :key="label">{{ label }}</span>
                </div>
                <span v-else>—</span>
              </span>
            </div>
            <div class="detail-row"><span class="k">状态</span><span class="v"><span class="badge" :class="statusClass(pendingDetail.status)">{{ pendingDetail.status }}</span></span></div>
            <div class="detail-row"><span class="k">创建时间</span><span class="v">{{ pendingDetail.createdAt }}</span></div>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn primary" @click="pendingDetail = null">关闭</button>
        </div>
      </div>
    </div>

    <!-- 删除账号确认 -->
    <div class="modal-mask" v-if="pendingDelete" @click.self="pendingDelete = null">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">删除账号「{{ pendingDelete.name }}」？</div>
          <button class="modal-close" @click="pendingDelete = null">×</button>
        </div>
        <div class="modal-body">
          <p class="danger-note">删除后无法恢复，该账号将从当前原型列表中移除。</p>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="pendingDelete = null">取消</button>
          <button class="btn danger" @click="confirmDelete">删除</button>
        </div>
      </div>
    </div>

    <!-- 新建角色 -->
    <div class="modal-mask" v-if="showRoleModal" @click.self="showRoleModal = false">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">新建角色</div>
          <button class="modal-close" @click="showRoleModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label>角色名称</label>
            <input type="text" v-model="roleForm.name" placeholder="例如：灯光协同专员">
          </div>
          <div class="field">
            <label>角色编码</label>
            <input type="text" v-model="roleForm.code" placeholder="例如：light_sync（唯一，不可重复）">
          </div>
          <div class="field">
            <label>数据范围</label>
            <select v-model="roleForm.dataScope">
              <option v-for="(v, k) in DATA_SCOPES" :key="k" :value="k">{{ v.label }}</option>
            </select>
          </div>
          <p class="panel-note">创建后到"功能权限"tab里勾选具体能看/能做哪些模块，新角色默认不勾任何权限。</p>
          <div class="field-error" v-if="roleError">{{ roleError }}</div>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="showRoleModal = false">取消</button>
          <button class="btn primary" @click="submitRole">创建</button>
        </div>
      </div>
    </div>

    <!-- 删除角色确认 -->
    <div class="modal-mask" v-if="pendingRoleDelete" @click.self="pendingRoleDelete = null">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">删除角色「{{ pendingRoleDelete.name }}」？</div>
          <button class="modal-close" @click="pendingRoleDelete = null">×</button>
        </div>
        <div class="modal-body">
          <p class="danger-note">删除后无法恢复。</p>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="pendingRoleDelete = null">取消</button>
          <button class="btn danger" @click="confirmDeleteRole">删除</button>
        </div>
      </div>
    </div>

    <!-- 分配角色 -->
    <div class="modal-mask" v-if="showAssignModal" @click.self="showAssignModal = false">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">给「{{ selectedRole?.name }}」分配账号</div>
          <button class="modal-close" @click="showAssignModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="field full">
            <div class="checks assign-checks">
              <label v-for="a in assignableAccounts" :key="a.id">
                <input type="checkbox" :value="a.id" v-model="assignPickIds"> {{ a.name }}（{{ orgName(a.org) }}）
              </label>
              <p class="panel-note" v-if="!assignableAccounts.length">所有账号都已经拥有这个角色了。</p>
            </div>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="showAssignModal = false">取消</button>
          <button class="btn primary" :disabled="!assignPickIds.length" @click="confirmAssign">确定分配</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.org-page-body { padding: 16px; }
.page-tabs { margin-bottom: 14px; }
/* .panel + .panel 的 14px 顶部间距是给"上下堆叠"的面板用的；这里左右两个面板是同一 grid 行，不能继承那个间距 */
.layout > .panel + .panel,
.role-layout > .panel + .panel { margin-top: 0; }
.user-layout:not(.single) { grid-template-columns: 260px minmax(0,1fr); }
/* .layout 全局有 24px 左右内边距（给独立整页布局用的），这里外层 .org-page-body 已经统一留白了，会导致左边多缩进一截 */
.user-layout { padding: 0; }
.org-panel { display: flex; flex-direction: column; gap: 0; }
.org-list { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 10px; }
.org-item {
  padding: 9px 10px; border-radius: var(--ui-radius, 4px); border: 1px solid transparent; cursor: pointer;
  transition: background .15s ease, border-color .15s ease;
}
.org-item:hover { background: var(--panel-2); }
.org-item.active { background: var(--accent-soft); border-color: var(--blue-line, var(--accent)); }
.org-name { font-size: 13px; font-weight: 760; color: var(--text); }
.org-meta { margin-top: 2px; font-size: 11px; color: var(--text-faint); }
.account-panel { padding: 0; overflow: hidden; }
.table-toolbar {
  min-height: 64px; display: flex; align-items: center; justify-content: flex-start; gap: 12px; flex-wrap: wrap;
  padding: 14px 16px; border-bottom: 1px solid var(--border);
}
.role-tabs { margin-bottom: 0; }
.create-btn { margin-left: auto; flex-shrink: 0; }
.tag-chips { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.dash { color: var(--text-faint); }
.checks { display: flex; flex-direction: column; gap: 8px; padding: 9px 10px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel-2); }
.checks label { margin: 0; color: var(--text-dim); font-size: 13px; display: flex; align-items: center; gap: 6px; }
.assign-checks { max-height: 280px; overflow-y: auto; }
.search {
  width: 260px; max-width: 44vw; background: var(--panel-2); border: 1px solid var(--border);
  color: var(--text); border-radius: var(--ui-radius, 4px); padding: 8px 10px; font-size: 13px;
}
.search:focus { outline: none; border-color: var(--accent); }
.table-wrap { padding: 0 16px 14px; overflow-x: auto; }
table.datatable { min-width: 900px; table-layout: fixed; }
.row-actions { display: flex; gap: 6px; flex-wrap: nowrap; }
.action-btn.subtle { color: var(--text-dim); border-color: var(--border); background: #fff; }
.action-btn.subtle:hover { color: var(--accent); border-color: var(--blue-line, var(--accent)); background: var(--accent-soft); }
.field-error { margin-top: 7px; color: var(--danger); font-size: 12px; }
.danger-note { margin: 0; color: var(--text-dim); line-height: 1.6; }
.status-select {
  background: var(--panel-2); border: 1px solid var(--border); color: var(--text);
  border-radius: var(--ui-radius, 4px); padding: 8px 10px; font-size: 13px;
}
.status-select:focus { outline: none; border-color: var(--accent); }
.row-more { position: relative; }
.more-trigger { padding: 4px 8px; }
.more-menu {
  position: absolute; top: calc(100% + 4px); right: 0; z-index: 20; min-width: 100px;
  background: var(--panel); border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); box-shadow: var(--shadow);
  display: flex; flex-direction: column; padding: 4px; gap: 2px;
}
.more-menu button {
  text-align: left; padding: 7px 10px; border-radius: var(--ui-radius, 4px); font-size: 12.5px; color: var(--text-dim); background: transparent; border: 0;
}
.more-menu button:hover { background: var(--panel-2); color: var(--text); }
.detail-rows { display: flex; flex-direction: column; gap: 12px; }
.detail-row { display: flex; align-items: center; gap: 14px; }
.detail-row .k { flex-shrink: 0; width: 70px; font-size: 12.5px; color: var(--text-faint); font-weight: 600; }
.detail-row .v { font-size: 13px; color: var(--text); }
@media (max-width: 720px) {
  .table-toolbar { align-items: stretch; flex-direction: column; }
  .search { width: 100%; max-width: none; }
}

/* 角色管理 */
.role-layout { display: grid; grid-template-columns: 260px 1fr; gap: 14px; align-items: start; }
.role-list-panel { display: flex; flex-direction: column; gap: 10px; }
.role-search { width: 100%; max-width: none; }
.role-list { display: flex; flex-direction: column; gap: 6px; margin: 0; max-height: 560px; overflow-y: auto; }
.role-item { padding: 9px 10px; border-radius: var(--ui-radius, 4px); border: 1px solid transparent; cursor: pointer; }
.role-item:hover { background: var(--panel-2); }
.role-item.active { background: var(--accent-soft); border-color: var(--blue-line, var(--accent)); }
.role-name-row { display: flex; align-items: center; gap: 6px; }
.role-name { font-size: 13px; font-weight: 760; color: var(--text); }
.role-code { margin-top: 2px; font-size: 11px; color: var(--text-faint); }
.role-detail-panel { display: flex; flex-direction: column; gap: 4px; }
.perm-tree { display: flex; flex-direction: column; gap: 4px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); padding: 10px 12px; background: var(--panel-2); margin-top: 6px; }
.perm-menu + .perm-menu { margin-top: 6px; padding-top: 6px; border-top: 1px dashed var(--border); }
.perm-row { display: flex; align-items: center; gap: 7px; font-size: 13px; color: var(--text-dim); padding: 3px 0; }
.perm-row.menu-row { font-weight: 700; color: var(--text); }
.perm-children { display: flex; flex-direction: column; gap: 2px; padding-left: 22px; }
.role-actions { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); }
.role-user-toolbar { padding: 0 0 14px; border-bottom: none; min-height: auto; }
@media (max-width: 900px) {
  .role-layout { grid-template-columns: 1fr; }
}
</style>
