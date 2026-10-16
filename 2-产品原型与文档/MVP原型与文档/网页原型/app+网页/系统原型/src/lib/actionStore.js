import { reactive } from 'vue'
import { currentAccount } from './authStore'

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
    ...seed,
  }
}

// org 字段用来做"前端假装的"组织数据隔离演示：同组织互相可见，跨组织看不到，
// 平台管理员（currentAccount.org 为空）不受这层过滤，能看全部组织的数据做巡检。
export const humanActions = reactive([
  actionMeta({ id: 'h1', name: '挥手致意', type: '互动 · 全身', model: 'G1', modelLabel: '宇树G1', status: '已启用', createdAt: '2026-08-12 14:20', org: 'o1' }),
  actionMeta({ id: 'h2', name: '转身鞠躬', type: '互动 · 全身', model: 'R1', modelLabel: '宇树R1', status: '已启用', createdAt: '2026-08-12 14:12', org: 'o1' }),
  actionMeta({ id: 'h3', name: '原地踏步', type: '无位移', model: 'H2', modelLabel: '宇树H2', status: '已启用', createdAt: '2026-08-11 17:42', org: 'o1' }),
  actionMeta({ id: 'h4', name: '侧向平移步', type: '有位移', model: 'G1', modelLabel: '宇树G1', status: '已禁用', createdAt: '2026-08-11 16:05', org: 'o1' }),
  actionMeta({ id: 'h5', name: '双臂展开', type: '上肢', model: 'R1', modelLabel: '宇树R1', status: '已启用', createdAt: '2026-08-10 11:28', org: 'o2' }),
  actionMeta({ id: 'h6', name: '队形交叉步', type: '有位移', model: 'H2', modelLabel: '宇树H2', status: '已启用', createdAt: '2026-08-10 10:36', org: 'o2' }),
])
export const robotActions = reactive([
  actionMeta({ id: 'r1', name: 'G1_挥手致意', type: '迎宾', tags: '迎宾 · 上肢', model: 'G1', modelLabel: '宇树G1', status: '已启用', createdAt: '2026-08-09 18:30', org: 'o1' }),
  actionMeta({ id: 'r2', name: 'R1_单腿平衡', type: '平衡', tags: '平衡 · 全身', model: 'R1', modelLabel: '宇树R1', status: '已启用', createdAt: '2026-08-09 17:02', org: 'o1' }),
  actionMeta({ id: 'r3', name: 'H2_原地旋转360°', type: '旋转', tags: '旋转 · 无位移', model: 'H2', modelLabel: '宇树H2', status: '已启用', createdAt: '2026-08-08 16:40', org: 'o1' }),
  actionMeta({ id: 'r4', name: 'G1_队形交叉步', type: '队形', tags: '队形 · 有位移', model: 'G1', modelLabel: '宇树G1', status: '已禁用', createdAt: '2026-08-08 14:18', org: 'o2' }),
])

let idSeq = 100
export function addAction(kind, action) {
  const target = kind === 'human' ? humanActions : robotActions
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const createdAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
  const modelLabel = ROBOT_MODELS[action.model]?.label || action.model || '宇树G1'
  const creator = currentAccount.value?.name || CURRENT_USER
  const org = currentAccount.value?.org ?? null
  const item = actionMeta({ id: 'u' + (idSeq++), status: '已启用', creator, org, createdAt, modelLabel, ...action })
  target.unshift(item)
  return item
}
export function findAction(id) {
  return humanActions.find(a => a.id === id) || robotActions.find(a => a.id === id)
}
export function removeAction(id) {
  const groups = [humanActions, robotActions]
  for (const group of groups) {
    const idx = group.findIndex(a => a.id === id)
    if (idx >= 0) {
      group.splice(idx, 1)
      return true
    }
  }
  return false
}
