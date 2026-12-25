import { reactive } from 'vue'

// 菜单权限树：每个一级菜单一个 view 权限点，菜单下的具体操作各自一个权限点。
// 角色管理页的"功能权限"勾选框、侧边栏菜单过滤、页面内按钮的显示/禁用，全部只认这里的 permKey，
// 不再有任何地方写死判断"角色叫什么名字"。
export const MENU_TREE = [
  {
    key: 'actions', name: '动作上传与处理', permKey: 'actions:view',
    children: [
      { key: 'actions:create', name: '新增（上传原始数据）', permKey: 'actions:create' },
      { key: 'actions:generate', name: 'AI 生成动作', permKey: 'actions:generate' },
      { key: 'actions:update', name: '修改（清洗/标注/启用禁用）', permKey: 'actions:update' },
      { key: 'actions:delete', name: '删除', permKey: 'actions:delete' },
    ],
  },
  {
    key: 'maps', name: '地图上传与处理', permKey: 'maps:view',
    children: [
      { key: 'maps:upload', name: '上传地图', permKey: 'maps:upload' },
      { key: 'maps:delete', name: '删除', permKey: 'maps:delete' },
    ],
  },
  {
    key: 'dance', name: '舞蹈生成与管理', permKey: 'dance:view',
    children: [
      { key: 'dance:create', name: '新建舞蹈', permKey: 'dance:create' },
      { key: 'dance:update', name: '编辑（拼接/编排）', permKey: 'dance:update' },
      { key: 'dance:duplicate', name: '复制', permKey: 'dance:duplicate' },
      { key: 'dance:delete', name: '删除', permKey: 'dance:delete' },
    ],
  },
  {
    key: 'programs', name: '节目生成与管理', permKey: 'programs:view',
    children: [
      { key: 'programs:create', name: '新建节目', permKey: 'programs:create' },
      { key: 'programs:update', name: '编辑（编排）', permKey: 'programs:update' },
      { key: 'programs:duplicate', name: '复制', permKey: 'programs:duplicate' },
      { key: 'programs:delete', name: '删除', permKey: 'programs:delete' },
      { key: 'programs:execute', name: '选择节目下发执行', permKey: 'programs:execute' },
    ],
  },
  {
    key: 'org', name: '账号组织与权限', permKey: 'org:view',
    children: [
      { key: 'org:org', name: '组织管理（新建/查看组织）', permKey: 'org:org' },
      { key: 'org:user', name: '用户管理（账号增删改、分配角色）', permKey: 'org:user' },
      { key: 'org:role', name: '角色管理（新建角色、配置功能权限）', permKey: 'org:role' },
    ],
  },
]

export const ALL_PERM_KEYS = MENU_TREE.flatMap(m => [m.permKey, ...m.children.map(c => c.permKey)])

// 数据范围：仅本人 / 本组织 / 全平台，跟"功能权限"是两个独立维度——
// 功能权限管"能不能做这件事"，数据范围管"看得到谁的数据"。
export const DATA_SCOPES = {
  self: { label: '仅本人', order: 0 },
  org: { label: '本组织', order: 1 },
  all: { label: '全平台', order: 2 },
}

export const roles = reactive([
  {
    id: 'r-admin', code: 'admin', name: '系统管理员', dataScope: 'all',
    menuIds: [...ALL_PERM_KEYS], builtin: true, remark: '平台超级管理员，全平台任意组织全部权限，不可删改',
  },
  {
    id: 'r-org-owner', code: 'org_owner', name: '组织负责人', dataScope: 'org',
    menuIds: ['actions:view', 'dance:view', 'programs:view', 'org:view', 'org:user'],
    builtin: false, remark: '管本组织账号与角色分配，对业务内容只读，一个组织可有多个',
  },
  {
    id: 'r-action', code: 'action_data', name: '数据专员', dataScope: 'org',
    menuIds: ['actions:view', 'actions:create', 'actions:generate', 'actions:update', 'actions:delete', 'maps:view', 'maps:upload', 'maps:delete'],
    builtin: false, remark: '生产/维护动作库原始数据、上传处理场地地图',
  },
  {
    id: 'r-choreograph', code: 'choreograph', name: '编排专员', dataScope: 'org',
    menuIds: [
      'dance:view', 'dance:create', 'dance:update', 'dance:duplicate', 'dance:delete',
      'actions:generate',
      'programs:view', 'programs:create', 'programs:update', 'programs:duplicate', 'programs:delete',
      'maps:view',
    ],
    builtin: false, remark: '消费动作库拼舞蹈、排节目',
  },
  {
    id: 'r-execute', code: 'execute', name: '执行专员', dataScope: 'org',
    menuIds: ['programs:view', 'programs:execute'], builtin: false, remark: '挑节目下发机器人执行',
  },
])

export function roleById(id) {
  return roles.find(r => r.id === id)
}

export function rolesOfAccount(account) {
  return (account?.roleIds || []).map(roleById).filter(Boolean)
}

// 有效权限 = 该账号所有角色的 menuIds 并集；有效数据范围 = 取最宽的一个（all > org > self）。
export function permKeysOfAccount(account) {
  const set = new Set()
  rolesOfAccount(account).forEach(r => r.menuIds.forEach(k => set.add(k)))
  return set
}

export function dataScopeOfAccount(account) {
  const list = rolesOfAccount(account)
  if (!list.length) return 'self'
  return list.reduce((widest, r) => (DATA_SCOPES[r.dataScope].order > DATA_SCOPES[widest].order ? r.dataScope : widest), 'self')
}

export function hasPerm(account, key) {
  if (dataScopeOfAccount(account) === 'all') return true
  return permKeysOfAccount(account).has(key)
}

export function roleLabels(account) {
  return rolesOfAccount(account).map(r => r.name)
}

let roleSeq = 100
export function addRole(r) {
  const item = { id: 'role' + (roleSeq++), builtin: false, menuIds: [], dataScope: 'org', ...r }
  roles.push(item)
  return item
}

export function updateRole(id, patch) {
  const r = roleById(id)
  if (!r || r.builtin) return false
  Object.assign(r, patch)
  return true
}

export function removeRole(id) {
  const r = roleById(id)
  if (!r || r.builtin) return false
  const idx = roles.indexOf(r)
  roles.splice(idx, 1)
  return true
}
