import { reactive, computed } from 'vue'

// 工作台「通知」：系统和协作者发生的事，告诉你一声；跟「待处理」不同，看过就算完。
// 原型阶段用固定数据，已读状态只存在内存里，刷新恢复。
export const notices = reactive([
  { id: 'n1', mark: '节', color: '#ee8320', text: '舞蹈「谢幕鞠躬序列」被修改，节目「夜场灯光谢幕」需要重新完成', time: '2026-10-26 09:12', read: false, to: { path: '/programs', query: { status: 'redo' } } },
  { id: 'n2', mark: '舞', color: '#7c3aed', text: '舞蹈「开场·群体挥手迎宾」重定向完成，可以部署了', time: '2026-10-25 18:40', read: false, to: { path: '/dance' } },
  { id: 'n3', mark: '舞', color: '#7c3aed', text: '陈曦 开放了舞蹈「节庆欢乐互动」的共创，你可以一起编辑', time: '2026-10-25 15:06', read: false, to: { path: '/dance' } },
  { id: 'n4', mark: '图', color: '#0891b2', text: '超级管理员 上传了地图「主舞台（编排示例）」', time: '2026-10-19 10:22', read: true, to: { path: '/maps' } },
  { id: 'n5', mark: '权', color: '#64748b', text: '你的数据权限已调整为「本部门及下级部门」', time: '2026-10-18 14:00', read: true, to: { path: '/org' } },
])

export const unreadCount = computed(() => notices.filter(n => !n.read).length)
export function markRead(n) { n.read = true }
export function markAllRead() { notices.forEach(n => { n.read = true }) }
