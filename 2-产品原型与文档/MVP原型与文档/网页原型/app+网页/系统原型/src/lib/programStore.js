import { reactive, watch } from 'vue'
import { currentAccount, isPlatformAdmin } from './authStore'

// 节目库(ProgramLibrary)和节目编排页(ProgramEdit)是两个路由、两个组件实例，用这个模块级的共享
// reactive 数组充当"数据库"，两边 import 同一份引用，编排页才能读到/改到列表里同一条记录
// （比如"开放共创"开关），不然两边各存一份数据，改了也同步不到对方。

// org 字段用来做"前端假装的"组织数据隔离演示，口径跟动作库/舞蹈库一致。
// creator/openEdit 用来做"默认私有草稿、创建人一键开放共创"，口径也跟舞蹈库一致。
// mapId 绑定"地图上传与处理"库里的一张真实平面图（可选），跟"绑定场地"的 4 个预设形状是两码事：
// 场地形状决定编排页队形范围，mapId 只是给节目挂一张真实场地图纸，用于列表/详情里的地图预览。
export const programs = reactive([
  { id: 'p1', name: '启航开幕式群舞', music: '《启航》主题曲', count: 5, status: '草稿', creator: '陈曦', time: '2026-08-03 14:20', org: 'o1', openEdit: false },
  { id: 'p2', name: '节庆巡游互动秀', music: '节庆欢乐版', count: 3, status: '已完成', creator: '孙浩', time: '2026-08-01 09:40', org: 'o2', openEdit: true },
  { id: 'p3', name: '夜场灯光谢幕', music: '《启航》主题曲', count: 5, status: '已完成', creator: '陈曦', time: '2026-07-29 20:05', org: 'o1', openEdit: true },
  { id: 'p4', name: '儿童互动专场', music: '开场鼓点 Beat', count: 2, status: '草稿', creator: '郑凯', time: '2026-08-03 10:12', org: 'o2', openEdit: false },
  { id: 'p5', name: '展厅二楼', music: '待定', count: 3, status: '草稿', creator: '陈曦', time: '2026-08-26 11:30', org: 'o1', openEdit: false, mapId: 'm2' },
  { id: 'p6', name: '展厅二楼分区版测试', music: '待定', count: 5, status: '草稿', creator: '超级管理员', time: '2026-09-02 15:00', org: 'o1', openEdit: false, mapId: 'm3' },
])

// 仅保存本轮执行方案原型的节目草稿；与原有示例数据合并。
try {
  const saved = JSON.parse(localStorage.getItem('performance-program-drafts-v1') || '[]')
  saved.forEach(p => { const existing = programs.find(x => x.id === p.id); if (existing) Object.assign(existing, p); else programs.push(p) })
} catch { /* 损坏的本地草稿不阻止打开原型 */ }
watch(programs, () => localStorage.setItem('performance-program-drafts-v1', JSON.stringify(programs.filter(p => p.slots))), { deep: true })
export function findProgram(id) {
  return programs.find(p => p.id === id)
}

// 编辑权限：创建人自己随时能改；openEdit=true（创建人开放共创后）组织内谁都能改；否则锁着，别人只能看。
export function isProgramCreator(p) { return !!p && p.creator === currentAccount.value?.name }
export function canEditProgram(p) { return !!p && (isPlatformAdmin.value || isProgramCreator(p) || p.openEdit) }
export function toggleProgramOpenEdit(p) { if (p) p.openEdit = !p.openEdit }

let createSeq = 200
// "+新建节目"要先有一条真实 id 的记录，编排页（ProgramBuilder.vue）右侧"绑定地图"等字段
// 都是 v-if="program" 挂在 findProgram(route.params.id) 上的——之前直接跳 /programs/new，
// findProgram('new') 查不到记录、program 是 undefined，这些字段整块不显示。改成先建号
// 再跳到 /programs/${id}，跟"复制"生成新记录再操作是同一个思路，不再有个不存在于
// programs 数组里的特殊 id。
export function createProgram() {
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const time = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
  const p = {
    id: 'p' + (createSeq++),
    name: '未命名节目',
    music: '待定',
    count: 5,
    status: '草稿',
    creator: currentAccount.value?.name || '',
    time,
    org: currentAccount.value?.org,
    openEdit: false,
  }
  programs.unshift(p)
  return p
}

let copySeq = 100
// 复制生成一条独立新记录去微调，不做版本管理：原节目不受影响，状态重置为"草稿"，
// 带 copiedFrom 记一下直接复制来源；副本默认私有（openEdit=false），跟"新建默认私有"口径一致。
export function duplicateProgram(p) {
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const time = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
  const copy = {
    ...JSON.parse(JSON.stringify(p)),
    id: 'p' + (copySeq++),
    name: p.name + ' 副本',
    status: '草稿',
    time,
    creator: currentAccount.value?.name || p.creator,
    openEdit: false,
    copiedFrom: { id: p.id, name: p.name },
  }
  programs.unshift(copy)
  return copy
}

export function removeProgram(id) {
  const idx = programs.findIndex(p => p.id === id)
  if (idx >= 0) { programs.splice(idx, 1); return true }
  return false
}
