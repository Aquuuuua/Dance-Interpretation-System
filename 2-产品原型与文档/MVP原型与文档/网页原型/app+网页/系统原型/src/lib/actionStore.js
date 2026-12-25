import { reactive } from 'vue'
import { currentAccount, hasPerm } from './authStore'
import { generationJobs, removeSavedGenerationAction } from './motionGenerationStore'
import { readSavedActions, writeSavedActions } from './actionPersistence'
import { attachDemoMotion } from './actionDemoMotion'

// 动作库列表页(ActionLibrary)和上传/新建页(ActionEdit)是两个路由、两个组件实例，没有真实后端
// 落库的情况下，用这个模块级的共享 reactive 数组充当"数据库"，两边 import 同一份引用。
export const ROBOT_MODELS = {
  G1: { label: '宇树G1', note: '全尺寸通用型 · 身高约127cm · 适配舞蹈/巡检/播报类动作' },
  R1: { label: '宇树R1', note: '轻量互动型 · 身高约95cm · 适合近距离观众互动场景' },
  H2: { label: '宇树H2', note: '更高大更强力 · 身高约180cm · 适合大幅度舞台动作与负重表演' },
}

export const CURRENT_USER = '王铁柱'

function actionMeta(seed) {
  const tagsText = seed.tags || seed.type || '未分类'
  return {
    tags: tagsText,
    tagList: seed.tagList || String(tagsText).split(' · ').filter(Boolean),
    creator: seed.creator || CURRENT_USER,
    createdAt: seed.createdAt || '2026-08-12 14:20',
    algos: seed.algos || ['去噪', '平滑', '脚步锁定'], // 处理算法，跟线上动作列表一致
    ...seed,
  }
}

// org 字段用来做"前端假装的"组织数据隔离演示：同组织互相可见，跨组织看不到，
// 平台管理员（currentAccount.org 为空）不受这层过滤，能看全部组织的数据做巡检。
export const humanActions = reactive([
  actionMeta({ id: 'h1', algos: ['去噪', '平滑', '脚步锁定', 'x轴朝向锁定'], duration: 3.5, name: '挥手致意', type: '互动 · 全身', tags: '互动 · 全身 · 欢快', model: 'G1', modelLabel: '宇树G1', status: '已启用', createdAt: '2026-08-12 14:20', org: 'o1' }),
  actionMeta({ id: 'h2', duration: 4.2, name: '转身鞠躬', type: '互动 · 全身', tags: '互动 · 全身 · 舒缓', model: 'R1', modelLabel: '宇树R1', status: '已启用', createdAt: '2026-08-12 14:12', org: 'o1' }),
  actionMeta({ id: 'h3', duration: 8, name: '原地踏步', type: '无位移', tags: '无位移 · 机械感', model: 'H2', modelLabel: '宇树H2', status: '已启用', createdAt: '2026-08-11 17:42', org: 'o1' }),
  actionMeta({ id: 'h4', duration: 6.4, name: '侧向平移步', type: '有位移', model: 'G1', modelLabel: '宇树G1', status: '已禁用', createdAt: '2026-08-11 16:05', org: 'o1' }),
  actionMeta({ id: 'h5', duration: 2.8, name: '双臂展开', type: '上肢', model: 'R1', modelLabel: '宇树R1', status: '已启用', createdAt: '2026-08-10 11:28', org: 'o2' }),
  actionMeta({ id: 'h6', duration: 12.5, name: '队形交叉步', type: '有位移', model: 'H2', modelLabel: '宇树H2', status: '已启用', createdAt: '2026-08-10 10:36', org: 'o2' }),
])
export const robotActions = reactive([
  actionMeta({ id: 'r1', duration: 3.2, name: 'G1_挥手致意', type: '迎宾', tags: '迎宾 · 上肢', model: 'G1', modelLabel: '宇树G1', status: '已启用', createdAt: '2026-08-09 18:30', org: 'o1' }),
  actionMeta({ id: 'r2', duration: 5, name: 'R1_单腿平衡', type: '平衡', tags: '平衡 · 全身', model: 'R1', modelLabel: '宇树R1', status: '已启用', createdAt: '2026-08-09 17:02', org: 'o1' }),
  actionMeta({ id: 'r3', algos: ['去噪', '平滑'], duration: 4.6, name: 'H2_原地旋转360°', type: '旋转', tags: '旋转 · 无位移', model: 'H2', modelLabel: '宇树H2', status: '已启用', createdAt: '2026-08-08 16:40', org: 'o1' }),
  actionMeta({ id: 'r4', duration: 10.8, name: 'G1_队形交叉步', type: '队形', tags: '队形 · 有位移', model: 'G1', modelLabel: '宇树G1', status: '已禁用', createdAt: '2026-08-08 14:18', org: 'o2' }),
])

let idSeq = 100
// Restore generated demo records first, then overlay saved uploads and edits.
generationJobs.filter(job => job.status === 'saved').forEach(job => {
  ;(job.savedActions || []).filter(action => action.duration != null).forEach(action => {
    if (!humanActions.some(item => item.id === action.id)) humanActions.unshift(actionMeta(action))
  })
})
export const actionStoreReady = readSavedActions().then(records => {
  for (const record of records) {
    const groups = [humanActions, robotActions]
    if (record.deleted) {
      groups.forEach(group => { const index = group.findIndex(a => a.id === record.id); if (index >= 0) group.splice(index, 1) })
    } else if (record.action && ['human', 'robot'].includes(record.kind)) {
      const target = record.kind === 'human' ? humanActions : robotActions
      const existing = target.find(a => a.id === record.id)
      if (existing) Object.assign(existing, actionMeta(record.action))
      else target.unshift(actionMeta(record.action))
    }
  }
  idSeq = Math.max(idSeq, ...[...humanActions, ...robotActions].map(a => Number(String(a.id).match(/^u(\d+)$/)?.[1] || 0) + 1))
}).catch(() => { /* Upload/save reports storage errors; seed actions remain available. */ }).then(async()=>{
  try { await Promise.all([...humanActions,...robotActions].map(attachDemoMotion)) }
  catch { /* Real assets remain usable if the optional demo fails to load. */ }
})

function canMaintain(action, permission) {
  if (!hasPerm(permission) || !currentAccount.value || (currentAccount.value.org && action.org !== currentAccount.value.org)) throw new Error('当前账号没有操作此动作的权限')
}
export async function addUploadedActions(actions) {
  await actionStoreReady
  if (!hasPerm('actions:create')) throw new Error('当前账号没有上传动作权限')
  const account = currentAccount.value
  const now = new Date().toLocaleString('sv-SE').slice(0, 16)
  const names = new Set([...humanActions, ...robotActions].filter(action => action.org === account.org)
    .flatMap(action => [action.name, action.arrangementName]))
  const records = actions.map(action => {
    const name = action.name.trim()
    if (!name) throw new Error('请填写每个动作的名称')
    if (names.has(name)) throw new Error('动作名称「' + name + '」已存在，请修改后重试')
    names.add(name)
    const id = 'uploaded-' + crypto.randomUUID()
    return {
      id, kind:'robot',
      action: actionMeta({ status:'已启用', creator:account.name, org:account.org, createdAt:now, ...action,
        id, name, modelLabel:ROBOT_MODELS[action.model]?.label || action.model || '未适配' }),
    }
  })
  await writeSavedActions(records)
  records.reverse().forEach(record => robotActions.unshift(record.action))
  return records.map(record => record.action)
}
export async function publishActionDraft(draft, outputs, remaining) {
  await actionStoreReady
  if (!currentAccount.value || draft.ownerId !== currentAccount.value.id) throw new Error('没有此草稿的操作权限')
  const required = draft.parentId ? ['actions:update', 'actions:create'] : [draft.source === 'bvh' ? 'actions:create' : 'actions:generate']
  if (required.some(permission => !hasPerm(permission))) throw new Error('没有动作入库权限')
  const now = new Date().toLocaleString('sv-SE').slice(0, 16)
  const names = new Set()
  const records = outputs.map(output => {
    const name = output.name.trim()
    if (!name) throw new Error('请填写每个动作的名称')
    if (names.has(name) || [...humanActions, ...robotActions].some(action => action.org === draft.org && (action.name === name || action.arrangementName === name))) {
      throw new Error('动作名称「' + name + '」已存在，请修改后重试')
    }
    names.add(name)
    const { kind, ...data } = output
    const action = actionMeta({
      status: '待验证', creator: currentAccount.value.name, org: draft.org, createdAt: now,
      ...data, name, modelLabel: ROBOT_MODELS[data.model]?.label || data.modelLabel || (kind === 'robot' ? '未适配' : '人体骨骼 · 待重定向'),
    })
    return { id: action.id, kind, action }
  })
  const nextDraft = remaining.length ? { ...draft, items: remaining, step: 'library', activeId: remaining[0].id, updatedAt: Date.now() } : null
  await writeSavedActions(records, nextDraft ? { draft: nextDraft } : { deleteId: draft.id })
  for (const { kind, action } of [...records].reverse()) (kind === 'robot' ? robotActions : humanActions).unshift(action)
  return { actions: records.map(record => record.action), draft: nextDraft }
}
export async function updateAction(id, patch) {
  await actionStoreReady
  const existing = findAction(id)
  if (!existing) throw new Error('未找到该动作，请刷新动作库后重试')
  canMaintain(existing, 'actions:update')
  const action = { ...existing, ...patch, id:existing.id, creator:existing.creator, org:existing.org, createdAt:existing.createdAt,
    updatedAt:new Date().toLocaleString('sv-SE').slice(0, 16) }
  if (patch.name && patch.name !== existing.name) action.arrangementName = existing.arrangementName || existing.name
  action.modelLabel = ROBOT_MODELS[action.model]?.label || (action.model ? action.modelLabel || action.model : '未适配')
  await writeSavedActions([{ id, kind:humanActions.includes(existing) ? 'human' : 'robot', action }])
  Object.assign(existing, action)
  return existing
}
// An edit may overwrite the current action and create several clips. Commit all
// selected results atomically before changing the visible library.
export async function saveActionEditBatch(id, outputs) {
  await actionStoreReady
  const existing = findAction(id)
  if (!existing) throw new Error('未找到该动作，请刷新动作库后重试')
  canMaintain(existing, 'actions:update')
  if (!outputs.length) throw new Error('请至少选择一个需要保存的动作')
  if (outputs.filter(output => output.mode === 'overwrite').length > 1) throw new Error('当前动作只能覆盖一次')
  if (outputs.some(output => output.mode !== 'overwrite') && !hasPerm('actions:create')) throw new Error('当前账号没有新增动作权限')
  const kind = humanActions.includes(existing) ? 'human' : 'robot'
  const now = new Date().toLocaleString('sv-SE').slice(0,16), names = new Set()
  const records = outputs.map(output => {
    const name = String(output.patch.name || '').trim()
    if (!name) throw new Error('请填写每个动作的名称')
    if (names.has(name)) throw new Error('待保存动作名称重复，请修改后重试')
    names.add(name)
    if ([...humanActions,...robotActions].some(action => action.org === existing.org && action.name === name && !(output.mode === 'overwrite' && action.id === id))) throw new Error(`动作名称「${name}」已存在`)
    const action = { ...existing,...output.patch,name,org:existing.org }
    if (Math.abs(Number(action.duration) - Number(existing.duration)) > 0.01) {
      action.beatCount = null
      action.accentBeats = []
    }
    action.modelLabel = ROBOT_MODELS[action.model]?.label || (action.model ? action.modelLabel || action.model : '未适配')
    if (output.mode === 'overwrite') Object.assign(action,{id,creator:existing.creator,createdAt:existing.createdAt,updatedAt:now})
    else {
      Object.assign(action,{id:'uploaded-'+crypto.randomUUID(),creator:currentAccount.value.name,createdAt:now,derivedFromId:id})
      delete action.generationTaskId; delete action.updatedAt
    }
    return {id:action.id,kind,action,overwrite:output.mode === 'overwrite'}
  })
  await writeSavedActions(records.map(({overwrite,...record})=>record))
  const target = kind === 'human' ? humanActions : robotActions
  records.filter(record=>!record.overwrite).reverse().forEach(record=>target.unshift(actionMeta(record.action)))
  const updated = records.find(record=>record.overwrite)
  if (updated) Object.assign(existing,updated.action)
  return { actions:records.map(record=>findAction(record.id)),updated:updated ? 1 : 0,created:records.filter(record=>!record.overwrite).length }
}
export function addAction(kind, action) {
  const target = kind === 'human' ? humanActions : robotActions
  const existing = action.id && target.find(item => item.id === action.id)
  if (existing) return existing
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const createdAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
  const modelLabel = ROBOT_MODELS[action.model]?.label || action.model || '宇树G1'
  const creator = currentAccount.value?.name || CURRENT_USER
  const org = currentAccount.value?.org ?? null
  const item = actionMeta({ id: 'u' + (idSeq++), status: '已启用', creator, org, createdAt, modelLabel, ...action })
  target.unshift(item)
  attachDemoMotion(target[0]).catch(()=>{})
  return item
}
export function findAction(id) {
  return humanActions.find(a => a.id === id) || robotActions.find(a => a.id === id)
}
export async function removeAction(id) {
  await actionStoreReady
  const groups = [humanActions, robotActions]
  for (const group of groups) {
    const idx = group.findIndex(a => a.id === id)
    if (idx >= 0) {
      canMaintain(group[idx], 'actions:delete')
      await writeSavedActions([{ id, deleted:true }])
      if (group[idx].generationTaskId) removeSavedGenerationAction(id)
      group.splice(idx, 1)
      return true
    }
  }
  return false
}
