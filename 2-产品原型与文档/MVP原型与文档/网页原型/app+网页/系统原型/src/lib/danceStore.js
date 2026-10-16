import { reactive } from 'vue'
import { currentAccount, isPlatformAdmin } from './authStore'

// 舞蹈库(DanceLibrary)和舞蹈编排页(DanceEdit)是两个路由、两个组件实例，用这个模块级的共享
// reactive 数组充当"数据库"，两边 import 同一份引用，这样编排页才能读到/改到列表里同一条记录
// （比如"开放共创"开关），不然两边各存一份数据，改了也同步不到对方。

// 状态是按"编排 → 重定向 → 训练 → 仿真 → 完成产出"这条流水线走的，跟舞蹈编排工作台里训练/仿真那套是同一套阶段：
// 编排中(序列还没编排完，包含重定向这一步，或者仿真没通过被打回重做) → 训练中(编排+重定向完成后自动进入强化学习训练) →
// 待确认(训练收敛后会自动带出仿真，两步基本连着发生，跑完了但还没人工点"通过"确认产出) → 已产出(可用)。
// 对外只展示三种状态；处理/仿真细节留在工作台，不新增舞蹈状态。
export const STATUS_LIST = ['编排中', '重定向', '可部署']

// org 字段用来做"前端假装的"组织数据隔离演示，口径跟动作库一致。
// creator/openEdit 用来做"默认私有草稿、创建人一键开放共创"：openEdit=false 时只有创建人能编辑，
// 组织内其他人仍然看得到（只是改不了）；创建人点"开放共创"后 openEdit 变 true，组织内编排人员都能改。
// actions：节目编排页轨道块"双击内联编辑"用的动作碎片列表（{id,name,dur,color,start}）——大多数
// 留空，跟这几支舞蹈本来就有的 duration 没有绑定关系，第一次在内联编辑里打开会看到"还没有动作"，
// 这跟舞蹈编排工作台自己的动作序列也是空的开局是同一个口径（工作台的 seq 目前也没有落到这个字段上）。
// start 是这个碎片在"这支舞蹈自己的时间线"上的起点（不是整条节目轨道的绝对时间）——碎片现在
// 是自由定位的，不是靠数组顺序+挨个累加宽度反推位置，跟拖拽调时长这套是同一个逻辑；start 之间
// 留空隙就是"过渡时间"（动作之间的停顿），紧贴着（差值≈0）就画一条衔接线，跟舞蹈编排工作台
// 动作序列轨道的 .gap-block 是同一件事。
// d1 例外——预先塞了一份动作序列，演示"双击轨道块直接看到已拼好的碎片"这个效果用，名字/颜色
// 跟 ProgramBuilder.vue 里 ATOMIC_ACTION_POOL 一一对应，都紧挨着摆（start 累加、零间隙），
// duration 改成这几段动作的真实总和(24.4)，不再是原来那个跟 actions 无关的 42，这样一进内联
// 编辑态不会有"块突然变宽/变窄"的违和感。
// musicClips：这支舞蹈自己的音乐时间线（跟舞蹈编排工作台"音乐片段轨"是同一个数据模型），一支舞蹈可以是
// 串烧——好几段来自不同歌曲、各有各的 BPM。字段：musicIndex（MUSIC_LIBRARY 里的下标）、srcStart/srcEnd
// （取歌曲的哪一段，秒）、start（这一段落在舞蹈自己时间线上的起点，秒）、bpm、rate（恒为 1）。节目编排页据此在
// 舞蹈块上显示"♪ 带音乐 / 已对齐 / 不一致"，并支持把舞蹈的音乐带入节目音乐。d1~d4 预置了几种情况用来演示：
// d1 单曲、d2 两首歌串烧（103→152BPM）、d3 单曲但 BPM 跟默认节目音乐对不上、d4 用库里的串烧曲目。
export const dances = reactive([
  {
    id: 'd1', time: '2026-09-12 10:20', name: '开场·群体挥手迎宾', music: '《启航》主题曲', duration: 24.4, status: '可部署', org: 'o1', creator: '陈曦', openEdit: true,
    musicClips: [{ id: 1, musicIndex: 0, srcStart: 9.5, srcEnd: 33.9, start: 0, rate: 1, fadeIn: 0, fadeOut: 0, bpm: 103, beatsPerBar: 4, beatUnit: 4, beatOffset: 0 }],
    actions: [
      { id: 'sa1', name: 'A_双手擦窗画圈', dur: 3.6, color: '#2dd6c4', start: 0 },
      { id: 'sa2', name: 'A_右手举手势', dur: 2.1, color: '#f5a623', start: 3.6 },
      { id: 'sa3', name: 'B_双拳组合拳带步伐', dur: 4.8, color: '#9a7bff', start: 5.7 },
      { id: 'sa4', name: 'B_双拳组合拳站定', dur: 3.2, color: '#ff6b9d', start: 10.5 },
      { id: 'sa5', name: 'B_右手为主组合拳', dur: 2.8, color: '#3ddc84', start: 13.7 },
      { id: 'sa6', name: 'B_右手大幅出拳', dur: 2.4, color: '#5b9bff', start: 16.5 },
      { id: 'sa7', name: 'B_左手大幅出拳', dur: 2.5, color: '#ffcf5c', start: 18.9 },
      { id: 'sa8', name: 'B_原地旋转360°', dur: 3.0, color: '#6bd97a', start: 21.4 },
    ],
  },
  {
    id: 'd2', time: '2026-09-15 16:05', name: '队形交叉步组合', music: '开场鼓点 Beat', duration: 68, status: '重定向', org: 'o1', creator: '陈曦', openEdit: true, actions: [],
    musicClips: [
      { id: 1, musicIndex: 0, srcStart: 61, srcEnd: 95, start: 0, rate: 1, fadeIn: 0, fadeOut: 0, bpm: 103, beatsPerBar: 4, beatUnit: 4, beatOffset: 0 },
      { id: 2, musicIndex: 2, srcStart: 20, srcEnd: 54, start: 34, rate: 1, fadeIn: 0, fadeOut: 0, bpm: 152, beatsPerBar: 4, beatUnit: 4, beatOffset: 0 },
    ],
  },
  {
    id: 'd3', time: '2026-09-18 09:40', name: '谢幕鞠躬序列', music: '《启航》主题曲', duration: 24, status: '可部署', org: 'o1', creator: '陈曦', openEdit: false, actions: [],
    musicClips: [{ id: 1, musicIndex: 1, srcStart: 30, srcEnd: 54, start: 0, rate: 1, fadeIn: 0, fadeOut: 0, bpm: 108, beatsPerBar: 4, beatUnit: 4, beatOffset: 0 }],
  },
  {
    id: 'd4', time: '2026-09-23 14:30', name: '节庆欢乐互动', music: '节庆欢乐版', duration: 135, status: '重定向', org: 'o1', creator: '陈曦', openEdit: true, actions: [],
    musicClips: [{ id: 1, musicIndex: 3, srcStart: 0, srcEnd: 135, start: 0, rate: 1, fadeIn: 0, fadeOut: 0, bpm: 103, beatsPerBar: 4, beatUnit: 4, beatOffset: 0 }],
  },
  { id: 'd5', time: '2026-09-26 11:15', name: '单机平衡展示', music: '开场鼓点 Beat', duration: 96, status: '重定向', org: 'o2', creator: '孙浩', openEdit: true, actions: [] },
  { id: 'd6', time: '2026-10-08 17:01', name: '旋转互动秀', music: '节庆欢乐版', duration: 200, status: '编排中', org: 'o2', creator: '郑凯', openEdit: false, actions: [] },
])

export function findDance(id) {
  return dances.find(d => d.id === id)
}

// 编辑权限：创建人自己随时能改；openEdit=true（创建人开放共创后）组织内谁都能改；否则锁着，别人只能看。
export function isDanceCreator(d) { return !!d && d.creator === currentAccount.value?.name }
export function canEditDance(d) { return !!d && (isPlatformAdmin.value || isDanceCreator(d) || d.openEdit) }
export function toggleDanceOpenEdit(d) { if (d) d.openEdit = !d.openEdit }

let copySeq = 100
// 复制生成一条独立新记录去微调，不做版本管理：原版本不受影响，
// 状态重置为"编排中"（拷贝出来的东西还没走完重定向/训练/仿真），带 copiedFrom 记一下是从哪条复制来的，不做完整版本链。
// 副本默认私有（openEdit=false）、创建人是当前登录账号，跟"新建默认私有"的口径一致。
// 创建时间，格式 YYYY-MM-DD HH:mm，新建和复制时记录。
export function nowStamp() {
  const t = new Date(), p = n => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`
}
export function duplicateDance(d) {
  const copy = {
    ...d,
    id: 'd' + (copySeq++),
    name: d.name + ' 副本',
    status: '编排中',
    creator: currentAccount.value?.name || d.creator,
    time: nowStamp(),
    openEdit: false,
    copiedFrom: { id: d.id, name: d.name },
    // ...d 是浅拷贝，actions 数组会跟原记录共享同一个引用——这里单独深拷贝一份，
    // 不然改副本的动作序列会连带把原版本的也改了。
    actions: (d.actions || []).map(a => ({ ...a })),
    musicClips: (d.musicClips || []).map(c => ({ ...c })),
  }
  dances.unshift(copy)
  return copy
}

export function removeDance(id) {
  const idx = dances.findIndex(d => d.id === id)
  if (idx >= 0) { dances.splice(idx, 1); return true }
  return false
}

let createSeq = 100
// 节目编排页"＋新建舞蹈"（嵌套编辑入口）用：跟 duplicateDance 一样是新建一条独立记录，
// 只是没有拷贝来源，时长在打开的工作台里编排完保存时才会被写回（见 DanceWorkbench 的 danceId/embedded 模式）。
export function createDance(name) {
  const d = {
    id: 'dn' + (createSeq++),
    name: name || '未命名舞蹈',
    music: '',
    duration: 0,
    status: '编排中',
    org: currentAccount.value?.org || 'o1',
    creator: currentAccount.value?.name || '',
    time: nowStamp(),
    openEdit: false,
    actions: [],
    musicClips: [],
  }
  dances.unshift(d)
  return d
}
