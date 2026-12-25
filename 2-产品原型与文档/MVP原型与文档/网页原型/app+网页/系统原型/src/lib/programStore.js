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
  { id: 'p1', segments: 3, songs: ['《启航》主题曲'], duration: 182, name: '启航开幕式群舞', music: '《启航》主题曲', count: 5, status: '草稿', creator: '陈曦', time: '2026-08-03 14:20', org: 'o1', openEdit: false },
  { id: 'p2', segments: 2, songs: ['节庆欢乐版', '开场鼓点 Beat'], duration: 95, name: '节庆巡游互动秀', music: '节庆欢乐版', count: 3, status: '已完成', creator: '孙浩', time: '2026-08-01 09:40', org: 'o2', openEdit: true },
  { id: 'p3', segments: 2, songs: ['《启航》主题曲'], duration: 120, status: '待重新完成', name: '夜场灯光谢幕', music: '《启航》主题曲', count: 5, creator: '陈曦', time: '2026-07-29 20:05', org: 'o1', openEdit: true },
  { id: 'p4', segments: 1, songs: ['开场鼓点 Beat'], duration: 64, name: '儿童互动专场', music: '开场鼓点 Beat', count: 2, status: '草稿', creator: '郑凯', time: '2026-08-03 10:12', org: 'o2', openEdit: false },
  { id: 'p5', segments: 0, songs: [], duration: 0, name: '主舞台编排示例', music: '待定', count: 3, status: '草稿', creator: '陈曦', time: '2026-08-26 11:30', org: 'o1', openEdit: false, mapId: 'm4',
    // 灯光轨示例（分组泳道，字段含义见 lib/lightSim.js）：吊挂灯暖场 → 全部灯左右摆 / 派对 / 律动，
    // 中段落地灯单独做明暗交替的侧光，最后全部灯谢幕呼吸。
    lightLanes: ['all', 'hang', 'floor'],
    lightCues: [
      { t: 0, dur: 3, lane: 'hang', name: '暖场', fade: 1.5, scene: { preset: 'steady', move: 'none', colorFx: 'fixed', dim: 'steady', rhythm: 'time', color: '#ffb703', bright: 70, target: 'center', size: 'large' } },
      { t: 3, dur: 4, lane: 'all', name: '左右摆', fade: 1, scene: { preset: 'sweep', move: 'sweep', colorFx: 'fixed', dim: 'steady', rhythm: 'time', color: '#2f6bff', bright: 85, target: 'center', amp: 'large', size: 'mid' } },
      { t: 7, dur: 3, lane: 'all', name: '派对狂欢', fade: 0.5, scene: { preset: 'party', move: 'circle', colorFx: 'jump', dim: 'steady', rhythm: 'time', speed: 'fast', color: '#ef476f', bright: 95, target: 'center', size: 'mid' } },
      { t: 10, dur: 3, lane: 'all', name: '律动摇摆', fade: 0, scene: { preset: 'beatswing', move: 'sweep', colorFx: 'jump', dim: 'steady', rhythm: 'beat', beats: 1, beatDim: 'flash', phase: 'mirror', color: '#ffffff', bright: 100, target: 'center', size: 'small' } },
      { t: 7, dur: 6, lane: 'floor', name: '侧光交替', fade: 0, scene: { preset: '', move: 'none', colorFx: 'fixed', dim: 'steady', rhythm: 'beat', beats: 1, beatDim: 'alternate', phase: 'mirror', color: '#8b5cf6', bright: 90, target: 'center', size: 'mid' } },
      { t: 13, dur: 4, lane: 'all', name: '谢幕', fade: 1, scene: { preset: 'breathe', move: 'none', colorFx: 'fixed', dim: 'breathe', rhythm: 'time', speed: 'slow', color: '#ffffff', bright: 60, target: 'front', size: 'large' } },
    ] },
  { id: 'p6', segments: 2, songs: ['新裤子 - 你要跳舞吗', '串烧'], duration: 95.4, name: '展厅二楼分区版测试', music: '待定', count: 5, status: '草稿', creator: '超级管理员', time: '2026-09-02 15:00', org: 'o1', openEdit: false, mapId: 'm3' },
  // neon副歌：来自 7-动作素材/视频转骨架/neon副歌 的音乐（只有音乐 + 灯光，不排舞蹈）。灯光是手动编排的高燃版。开放共创，所有账号都能在节目库里看到。
  // 跟执行 App 关联：App 里的同名节目（APP原型/data/neon-program.js，webId p7）就是从这条发布过去的；appProgram 记 App 端的节目 id。
  {"id": "p7", "seedRev": 6, "segments": 2, "songs": ["neon副歌"], "duration": 27.6, "name": "neon副歌", "music": "neon副歌 · 98BPM", "count": 5, "status": "草稿", "creator": "陈曦", "org": "o1", "openEdit": true, "time": "2026-11-02 00:40", "venues": [{"id": "v-m4", "kind": "map", "mapId": "m4", "fitPending": false, "fitNote": []}], "activeVenueId": "v-m4", "mapId": "m4", "mapIds": ["m4"], "slots": [{"n": "1号", "model": "G1", "blocks": [{"name": "neon·主歌律动", "danceId": "d7", "start": 0}, {"name": "走位→队形2", "isTransit": true, "cueId": "cueN2", "speedMode": "custom", "speedMps": 0.84, "start": 10.4, "dur": 3}, {"name": "neon·副歌爆发", "danceId": "d8", "start": 13.4}, {"name": "走位→队形3", "isTransit": true, "cueId": "cueN3", "speedMode": "custom", "speedMps": 0.79, "start": 23.2, "dur": 4}]}, {"n": "2号", "model": "G1", "blocks": [{"name": "neon·主歌律动", "danceId": "d7", "start": 0}, {"name": "走位→队形2", "isTransit": true, "cueId": "cueN2", "speedMode": "custom", "speedMps": 0.92, "start": 10.4, "dur": 3}, {"name": "neon·副歌爆发", "danceId": "d8", "start": 13.4}, {"name": "走位→队形3", "isTransit": true, "cueId": "cueN3", "speedMode": "custom", "speedMps": 0.7, "start": 23.2, "dur": 4}]}, {"n": "3号", "model": "G1", "blocks": [{"name": "neon·主歌律动", "danceId": "d7", "start": 0}, {"name": "走位→队形2", "isTransit": true, "cueId": "cueN2", "speedMode": "custom", "speedMps": 0.84, "start": 10.4, "dur": 3}, {"name": "neon·副歌爆发", "danceId": "d8", "start": 13.4}, {"name": "走位→队形3", "isTransit": true, "cueId": "cueN3", "speedMode": "custom", "speedMps": 0.79, "start": 23.2, "dur": 4}]}, {"n": "4号", "model": "H2", "blocks": [{"name": "neon·主歌律动", "danceId": "d7", "start": 0}, {"name": "走位→队形2", "isTransit": true, "cueId": "cueN2", "speedMode": "custom", "speedMps": 0.89, "start": 10.4, "dur": 3}, {"name": "neon·副歌爆发", "danceId": "d8", "start": 13.4}, {"name": "走位→队形3", "isTransit": true, "cueId": "cueN3", "speedMode": "custom", "speedMps": 0.79, "start": 23.2, "dur": 4}]}, {"n": "5号", "model": "G1", "blocks": [{"name": "neon·主歌律动", "danceId": "d7", "start": 0}, {"name": "走位→队形2", "isTransit": true, "cueId": "cueN2", "speedMode": "custom", "speedMps": 0.89, "start": 10.4, "dur": 3}, {"name": "neon·副歌爆发", "danceId": "d8", "start": 13.4}, {"name": "走位→队形3", "isTransit": true, "cueId": "cueN3", "speedMode": "custom", "speedMps": 0.79, "start": 23.2, "dur": 4}]}], "spaceRequirement": {"length": 4.4, "width": 3.1, "height": 2.8, "status": "auto"}, "audioClips": [{"kind": "manual", "musicIndex": 4, "name": "neon副歌 · 98BPM", "srcStart": 0, "srcEnd": 27.61, "start": 0, "bpm": 98, "follows": false}], "audioOut": {"music": true, "reference": []}, "lightCues": [{"t": 0, "dur": 7.8, "lane": "all", "name": "主歌 · 跟拍跳色", "fade": 0.2, "scene": {"move": "nod", "colorFx": "jump", "dim": "steady", "rhythm": "beat", "speed": "fast", "beats": 1, "beatDim": "flash", "phase": "mirror", "layer": "both", "pattern": 5, "patColor": "rose", "patMotion": "still", "patBright": 100, "target": "center", "amp": "small", "bright": 90, "preset": "", "colors": ["#ff00e5", "#00e5ff", "#7c3aed", "#ff2d55"], "color": "#ff00e5"}}, {"t": 7.8, "dur": 2.66, "lane": "all", "name": "蓄力 · 越来越亮", "fade": 0, "scene": {"sound": {"light": "build", "wash": "keep"}, "move": "none", "colorFx": "fixed", "dim": "steady", "rhythm": "time", "speed": "fast", "beats": 1, "beatDim": "flash", "phase": "mirror", "layer": "wash", "pattern": 5, "patColor": "rose", "patMotion": "still", "patBright": 100, "target": "center", "amp": "small", "bright": 100, "preset": "steady", "color": "#ffd60a"}}, {"t": 10.46, "dur": 2.45, "lane": "all", "name": "高潮炸开 · 白色频闪", "fade": 0, "scene": {"move": "none", "colorFx": "fixed", "dim": "strobe", "rhythm": "time", "speed": "fast", "beats": 1, "beatDim": "flash", "phase": "mirror", "layer": "wash", "pattern": 5, "patColor": "rose", "patMotion": "still", "patBright": 100, "target": "center", "amp": "small", "bright": 100, "preset": "strobe", "color": "#ffffff"}}, {"t": 12.91, "dur": 4.9, "lane": "all", "name": "高潮 · 派对跳色", "fade": 0, "scene": {"move": "circle", "colorFx": "jump", "dim": "steady", "rhythm": "time", "speed": "fast", "beats": 1, "beatDim": "flash", "phase": "mirror", "layer": "both", "pattern": 5, "patColor": "rose", "patMotion": "still", "patBright": 100, "target": "center", "amp": "small", "bright": 100, "preset": "party", "colors": ["#ff00e5", "#00e5ff", "#7c3aed", "#ff2d55"], "color": "#00e5ff"}}, {"t": 17.81, "dur": 2.5, "lane": "all", "name": "高潮尾 · 扫射频闪", "fade": 0, "scene": {"move": "sweep", "colorFx": "fixed", "dim": "strobe", "rhythm": "time", "speed": "fast", "beats": 1, "beatDim": "flash", "phase": "mirror", "layer": "both", "pattern": 5, "patColor": "rose", "patMotion": "still", "patBright": 100, "target": "center", "amp": "small", "bright": 100, "preset": "lighthouse", "color": "#00e5ff"}}, {"t": 20.31, "dur": 4.89, "lane": "all", "name": "尾奏 · 单双交替闪", "fade": 0, "scene": {"move": "none", "colorFx": "fixed", "dim": "steady", "rhythm": "beat", "speed": "fast", "beats": 1, "beatDim": "alternate", "phase": "mirror", "layer": "wash", "pattern": 5, "patColor": "rose", "patMotion": "still", "patBright": 100, "target": "center", "amp": "small", "bright": 100, "preset": "", "color": "#ff00e5"}}, {"t": 25.2, "dur": 2.41, "lane": "all", "name": "收尾 · 白色频闪", "fade": 0, "scene": {"move": "none", "colorFx": "fixed", "dim": "strobe", "rhythm": "time", "speed": "fast", "beats": 1, "beatDim": "flash", "phase": "mirror", "layer": "wash", "pattern": 5, "patColor": "rose", "patMotion": "still", "patBright": 100, "target": "center", "amp": "small", "bright": 100, "preset": "strobe", "color": "#ffffff"}}], "lightLanes": ["all"], "lightPlan": {"mode": "pro", "template": "energetic", "palette": "hot", "energy": 0, "overrides": {}, "tweaks": {}, "times": {}, "motion": {}}, "musicClip": {"noMusic": false, "name": "neon副歌 · 98BPM", "start": 0, "end": 27.61, "duration": 27.6, "bpm": 98}, "appProgram": {"id": "wp7", "publishedAt": "2026-11-02 17:20"}, "formation": {"name": "三角形站位轮换", "positions": [[34.8, 31.71, 180], [50.0, 27.14, 180], [65.2, 31.71, 180], [42.4, 45.43, 180], [57.6, 45.43, 180]]}, "formationCues": [{"id": "cueN1", "label": "开场队形", "positions": [[34.8, 31.71, 180], [50.0, 27.14, 180], [65.2, 31.71, 180], [42.4, 45.43, 180], [57.6, 45.43, 180]], "transit": [false, false, false, false, false], "paths": {}}, {"id": "cueN2", "label": "队形2", "positions": [[38, 36, 180], [50, 33, 180], [62, 36, 180], [44, 40, 180], [56, 40, 180]], "transit": [true, true, true, true, true], "paths": {}}, {"id": "cueN3", "label": "队形3", "positions": [[32, 39, 180], [50, 27, 180], [68, 39, 180], [41, 46, 180], [59, 46, 180]], "transit": [true, true, true, true, true], "paths": {}}]},
])

// neon 副歌（p7）的固定灯光轨：来自用户在节目编排页完成并保存的最终版本。
// 只覆盖 p7；新建节目和其他节目不继承这份灯光。
const NEON_P7_LIGHT_CUES = [{"t":0,"dur":3.35,"lane":"all","name":"呼吸","fade":0.5,"scene":{"preset":"breathe","move":"none","colorFx":"fixed","dim":"breathe","rhythm":"time","speed":"slow","beats":1,"beatDim":"flash","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"wash","pattern":5,"patColor":"rose","patMotion":"still","patBright":100,"color":"#ffffff","bright":100,"target":"center","amp":"small","lights":null}},{"t":3.35,"dur":4.44,"lane":"all","name":"主歌 · 跟拍跳色","fade":0.2,"scene":{"preset":"","move":"nod","colorFx":"jump","dim":"steady","rhythm":"beat","speed":"fast","beats":1,"beatDim":"flash","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"both","pattern":5,"patColor":"rose","patMotion":"still","patBright":100,"color":"#ff00e5","bright":90,"target":"center","amp":"small","lights":null,"colors":["#ff00e5","#00e5ff","#7c3aed","#ff2d55"]}},{"t":7.8,"dur":0.77,"lane":"all","name":"频闪","fade":0,"scene":{"preset":"strobe","move":"none","colorFx":"fixed","dim":"strobe","rhythm":"time","speed":"fast","beats":1,"beatDim":"flash","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"wash","pattern":5,"patColor":"rose","patMotion":"still","patBright":100,"color":"#ffffff","bright":100,"target":"center","amp":"small","lights":null,"strobeBeat":4}},{"t":8.57,"dur":1.38,"lane":"all","name":"蓄力 · 越来越亮","fade":0,"scene":{"preset":"steady","move":"none","colorFx":"fixed","dim":"steady","rhythm":"time","speed":"fast","beats":1,"beatDim":"flash","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"wash","pattern":5,"patColor":"rose","patMotion":"still","patBright":100,"color":"#ffd60a","bright":100,"target":"center","amp":"small","lights":null,"sound":{"light":"build","wash":"keep"}}},{"t":9.95,"dur":7.86,"lane":"all","name":"高潮 · 派对跳色","fade":0,"scene":{"preset":"party","move":"circle","colorFx":"jump","dim":"steady","rhythm":"time","speed":"fast","beats":1,"beatDim":"flash","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"both","pattern":5,"patColor":"rose","patMotion":"still","patBright":100,"color":"#00e5ff","bright":100,"target":"center","amp":"small","lights":null,"colors":["#ff00e5","#00e5ff","#7c3aed","#ff2d55"]}},{"t":17.81,"dur":1.66,"lane":"all","name":"扫射频闪","fade":0,"scene":{"preset":"","move":"sweep","colorFx":"fixed","dim":"strobe","rhythm":"time","speed":"fast","beats":4,"beatDim":"flash","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"both","pattern":5,"patColor":"white","patMotion":"still","patBright":100,"color":"#FFFFFF","bright":100,"target":"center","amp":"small","lights":null,"strobeBeat":4,"sound":{"wash":"keep","light":"flash"},"cycleBeats":4,"cycle":2.449}},{"t":19.47,"dur":2.13,"lane":"all","name":"尾奏 · 单双交替闪","fade":0,"scene":{"preset":"","move":"none","colorFx":"fixed","dim":"steady","rhythm":"beat","speed":"fast","beats":1,"beatDim":"alternate","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"wash","pattern":5,"patColor":"rose","patMotion":"still","patBright":100,"color":"#ff00e5","bright":100,"target":"center","amp":"small","lights":null}},{"t":21.6,"dur":1.7,"lane":"all","name":"扫射频闪","fade":0.5,"scene":{"preset":"lighthouse","move":"sweep","colorFx":"fixed","dim":"strobe","rhythm":"time","speed":"mid","beats":1,"beatDim":"flash","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"wash","pattern":5,"patColor":"rose","patMotion":"still","patBright":100,"color":"#ffffff","bright":100,"target":"center","amp":"large","lights":null,"strobeBeat":4}},{"t":23.3,"dur":1.19,"lane":"all","name":"常亮","fade":0.5,"scene":{"preset":"","move":"none","colorFx":"fixed","dim":"steady","rhythm":"time","speed":"slow","beats":1,"beatDim":"flash","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"wash","pattern":5,"patColor":"rose","patMotion":"still","patBright":100,"color":"#EC8CF3","bright":85,"target":"center","amp":"small","lights":null}},{"t":24.49,"dur":2.4,"lane":"all","name":"常亮","fade":0,"scene":{"preset":"steady","move":"none","colorFx":"fixed","dim":"steady","rhythm":"time","speed":"fast","beats":1,"beatDim":"flash","phase":"mirror","team":"sync","moveTeam":"mirror","colorTeam":"sync","sense":"mid","source":"music","layer":"wash","pattern":5,"patColor":"rose","patMotion":"still","patBright":100,"color":"#ffffff","bright":100,"target":"center","amp":"small","lights":null}}]
{
  const p7 = programs.find(p => p.id === 'p7')
  if (p7) {
    p7.seedRev = 8
    p7.lightCues = JSON.parse(JSON.stringify(NEON_P7_LIGHT_CUES)).map(c => ({
      ...c,
      scene: { ...c.scene, target: c.scene.move === 'none' ? 'back' : c.scene.target },
    }))
    p7.lightLanes = ['all']
    p7.lightPlan = { mode: 'pro', template: 'energetic', palette: 'hot', energy: 0, overrides: {}, tweaks: {}, times: {}, motion: {} }
  }
}

// 仅保存本轮执行方案原型的节目草稿；与原有示例数据合并。
try {
  const saved = JSON.parse(localStorage.getItem('performance-program-drafts-v1') || '[]')
  // seedRev：内置示例数据改过版本（比本地存的新）时，丢掉本地的旧副本，用新的内置数据
  saved.forEach(p => { const existing = programs.find(x => x.id === p.id); if (existing && (existing.seedRev || 0) > (p.seedRev || 0)) return; if (existing) Object.assign(existing, p); else programs.push(p) })
} catch { /* 损坏的本地草稿不阻止打开原型 */ }
// p5 原来绑的是"展厅二楼（标注示例）"——斜墙描出来的表演区又窄又乱，排队形没地方摆；
// 本地已存过的旧草稿也一起换到新的主舞台示例图上。
// neon副歌（p7）改成了开放共创：本地已存过的旧副本（私有）也一起改，不然别的账号在节目库里看不到它
{ const p7 = programs.find(p => p.id === 'p7'); if (p7) { p7.openEdit = true; p7.duration = p7.duration || 27.6; p7.songs = p7.songs || ['neon副歌'] } }
{ const p5 = programs.find(p => p.id === 'p5'); if (p5 && p5.mapId === 'm2') { p5.mapId = 'm4'; if (p5.name === '展厅二楼') p5.name = '主舞台编排示例' } }
// 新建 / 复制出来的节目也要存：之前只存"已经保存过轨道（有 slots）"的，新建后还没点保存就刷新，
// 记录就丢了——编排页按 id 找不到节目，右侧"绑定地图"等依赖节目记录的字段整块消失。
const SEED_IDS = programs.map(p => p.id)
watch(programs, () => localStorage.setItem('performance-program-drafts-v1', JSON.stringify(programs.filter(p => p.slots || !SEED_IDS.includes(p.id)))), { deep: true })
export function findProgram(id) {
  return programs.find(p => p.id === id)
}

// 编辑权限：创建人自己随时能改；openEdit=true（创建人开放共创后）组织内谁都能改；否则锁着，别人只能看。
export function isProgramCreator(p) { return !!p && p.creator === currentAccount.value?.name }
export function canEditProgram(p) { return !!p && (isPlatformAdmin.value || isProgramCreator(p) || p.openEdit) }
export function toggleProgramOpenEdit(p) { if (p) p.openEdit = !p.openEdit }

// 编号从已有节目里最大的数字往后接，刷新后再新建不会跟本地存着的节目撞 id。
function nextSeq(min) {
  return Math.max(min, ...programs.map(p => +String(p.id).replace(/^p/, '') || 0)) + 1
}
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
    id: 'p' + nextSeq(200),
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

// 复制生成一条独立新记录去微调，不做版本管理：原节目不受影响，状态重置为"草稿"，
// 带 copiedFrom 记一下直接复制来源；副本默认私有（openEdit=false），跟"新建默认私有"口径一致。
export function duplicateProgram(p) {
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const time = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
  const copy = {
    ...JSON.parse(JSON.stringify(p)),
    id: 'p' + nextSeq(100),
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

export function ensureProgram(id) {
  if (!id || findProgram(id) || !/^p\d+$/.test(String(id))) return
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  programs.unshift({
    id: String(id), name: '未命名节目', music: '待定', count: 5, status: '草稿',
    creator: currentAccount.value?.name || '', org: currentAccount.value?.org, openEdit: false,
    time: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
  })
}

export function removeProgram(id) {
  const idx = programs.findIndex(p => p.id === id)
  if (idx >= 0) { programs.splice(idx, 1); return true }
  return false
}
