import { autoPatch, DEFAULT_NODE } from './fixtureStore'
import { reactive } from 'vue'
import exhibitionHall2F from '../assets/maps/exhibition-hall-2f.png'
import exhibitionHall2FRevised from '../assets/maps/exhibition-hall-2f-revised.png'
import mainStageDemo from '../assets/maps/main-stage-demo.svg'

// 地图＝上传的真实场地平面图（CAD 导出图/实地扫描图）。"绑定场地"和"绑定地图"是同一件事——
// 节目编排页里选的就是这里上传、标注好功能区域的地图，不再有另一套写死的形状预设。
// 地图里画的"表演"区域决定队形编排的可用范围，绑定后节目那边也会把已画好的功能区域一起显示出来。
export const maps = reactive([
  {
    id: 'm1', name: '展厅二楼', imageUrl: exhibitionHall2F, uploader: '超级管理员', createdAt: '2026-08-26',
    rotation: 0, naturalW: 0, naturalH: 0, siteLength: null, siteWidth: null, clearHeight: null, zones: [], corrections: [],
  },
  // 示例：同一张图纸，已经画好 5 类功能区+2 条修正线的"完成态"，跟上面那张"待完善"的空白图对照着看。
  {
    id: 'm2', name: '展厅二楼（标注示例）', imageUrl: exhibitionHall2F, uploader: '超级管理员', createdAt: '2026-08-26',
    rotation: 0, naturalW: 1238, naturalH: 678, siteLength: 18, siteWidth: 10, clearHeight: 3.5,
    // 5 个区域按真实墙体轮廓逐点描出来的（不是随手拖的矩形）——整栋楼在图里是斜的，用轴对齐矩形
    // 框会跟斜墙对不上、互相越界重叠，所以这里改成沿墙走向的多边形，边界互不重叠。
    zones: [
      { id: 'z-demo-4', type: 'performance', tool: 'free', points: [[216, 78], [358, 117], [367, 143], [459, 152], [346, 508], [178, 530], [115, 457], [135, 434]] },
      { id: 'z-demo-3', type: 'viewing', tool: 'free', points: [[459, 152], [757, 238], [723, 341], [688, 390], [688, 528], [346, 508]] },
      { id: 'z-demo-5', type: 'support', tool: 'free', points: [[757, 238], [1145, 241], [1130, 385], [910, 385], [723, 341]] },
      { id: 'z-demo-2', type: 'ticket', tool: 'free', points: [[597, 536], [677, 554], [667, 608], [584, 588]] },
      { id: 'z-demo-1', type: 'entrance', tool: 'free', points: [[579, 583], [525, 567], [505, 603], [559, 619]] },
    ],
    corrections: [
      { id: 'c-demo-1', tool: 'line', points: [[905, 300], [1000, 260]] },
      { id: 'c-demo-2', tool: 'curve', points: [[955, 500], [1000, 540], [1060, 545], [1110, 520]] },
    ],
  },
  // 修订版：不再用真实照片当底图，改用重新绘制的分区示意图本身作为底图——
  // 表演区在上、观看区在下，对应观众视角朝向表演台；保障区收拢到侧边，与两者直接相邻。
  // 相比标注示例做了 4 处调整：①表演/观看分界改沿直墙；②入口+检票合并为一个关口；
  // ③保障区拆成"通道"和"后台"两个子区；④新增应急疏散出口（画面上位置为示意，需现场核实后再调整点位）。
  // naturalW/H 用示意图自身的设计坐标系（900×650），不是这张图片文件的真实像素尺寸——
  // 两者宽高比一致，区域点坐标按这套坐标写就行，不用跟像素对齐。
  {
    id: 'm3', name: '展厅二楼（分区修订版）', imageUrl: exhibitionHall2FRevised, uploader: '超级管理员', createdAt: '2026-09-02',
    rotation: 0, naturalW: 900, naturalH: 650, siteLength: 12, siteWidth: 8, clearHeight: 3.2,
    zones: [
      { id: 'z-rev-1', type: 'performance', tool: 'free', points: [[150, 25], [600, 25], [650, 70], [630, 190], [170, 190], [100, 120]] },
      { id: 'z-rev-2', type: 'viewing', tool: 'free', points: [[170, 190], [630, 190], [630, 460], [170, 460]] },
      { id: 'z-rev-3a', type: 'support_corridor', tool: 'free', points: [[650, 25], [850, 25], [850, 235], [650, 235]] },
      { id: 'z-rev-3b', type: 'support_backstage', tool: 'free', points: [[650, 235], [850, 235], [850, 460], [650, 460]] },
      { id: 'z-rev-4', type: 'gate', tool: 'free', points: [[340, 472], [460, 472], [460, 532], [340, 532]] },
      { id: 'z-rev-5', type: 'emergency', tool: 'free', points: [[140, 300], [170, 300], [170, 346], [140, 346]] },
    ],
    corrections: [],
  },
  // 编排示例：专门给队形编排用的干净场地。表演区是一整块 20m 的大矩形（不再是沿斜墙描的窄多边形），
  // 观看区在台口正前方，后台在舞台后面、通道在右侧，各区边界互不重叠。底图按 1000×700 设计坐标绘制，
  // 舞台上那层淡格子是 1 米参考格（38px/m）。
  {
    id: 'm4', name: '主舞台（编排示例）', imageUrl: mainStageDemo, uploader: '超级管理员', createdAt: '2026-10-19',
    rotation: 0, naturalW: 1000, naturalH: 700, siteLength: 20, siteWidth: 16, clearHeight: 6,
    zones: [
      { id: 'z-ms-1', type: 'performance', tool: 'rect', points: [[120, 110], [880, 110], [880, 430], [120, 430]] },
      { id: 'z-ms-2', type: 'viewing', tool: 'rect', points: [[120, 470], [880, 470], [880, 620], [120, 620]] },
      { id: 'z-ms-3', type: 'support_backstage', tool: 'rect', points: [[70, 40], [880, 40], [880, 106], [70, 106]] },
      { id: 'z-ms-4', type: 'support_corridor', tool: 'rect', points: [[894, 40], [934, 40], [934, 600], [894, 600]] },
      { id: 'z-ms-5', type: 'gate', tool: 'rect', points: [[440, 626], [560, 626], [560, 668], [440, 668]] },
      { id: 'z-ms-6', type: 'emergency', tool: 'rect', points: [[64, 500], [108, 500], [108, 560], [64, 560]] },
    ],
    corrections: [],
    // 灯位：台口前方两台吊挂（就是现场那两台迷你摇头灯，转换器 OUT1 / OUT2），舞台两侧两台落地帕灯（示意不同灯型），坐标按米（地图左上角为原点）
    lights: [
      { id: 'L1', name: '左前吊挂', x: 5, y: 10.3, height: 5.5, mount: 'hang', type: 'mini18', patch: { node: '2.0.0.100', universe: 0, address: 1 } },
      { id: 'L2', name: '右前吊挂', x: 15, y: 10.3, height: 5.5, mount: 'hang', type: 'mini18', patch: { node: '2.0.0.100', universe: 1, address: 1 } },
      { id: 'L3', name: '左侧落地', x: 1.6, y: 4, height: 0.5, mount: 'floor', type: 'par', patch: { node: '2.0.0.100', universe: 2, address: 1 } },
      { id: 'L4', name: '右侧落地', x: 18.4, y: 4, height: 0.5, mount: 'floor', type: 'par', patch: { node: '2.0.0.100', universe: 2, address: 9 } },
    ],
  },
])
// 没写灯位的地图补一个空数组，后面统一按 map.lights 读；旧灯位补上灯型（默认迷你摇头灯）和接线（一台一路）
maps.forEach(m => {
  if (!m.lights) m.lights = []
  m.lights.forEach(l => { if (!l.type) l.type = 'mini18' })
  if (m.lights.some(l => !l.patch)) autoPatch(m.lights.filter(l => !l.patch), { perUniverse: true })
})

// App 端提交的现场建图任务。原型里两端共用这份 store，模拟采集结果回传管理端；
// 正式接入时由任务接口与地图处理服务替代。
export const mapCollectionTasks = reactive([
  {
    id: 'ct1', siteName: '主展馆北厅', device: '机器人 A-03', operator: '李晨',
    status: 'pending', duration: '18 分 42 秒', createdAt: '2026-09-24 10:32',
    imageUrl: exhibitionHall2F, mapId: null,
  },
  {
    id: 'ct2', siteName: '展厅二楼', device: '机器人 A-01', operator: '王敏',
    status: 'ready', duration: '12 分 08 秒', createdAt: '2026-09-23 15:16',
    imageUrl: exhibitionHall2FRevised, mapId: 'm3',
  },
])

const taskStatusLabels = {
  collecting: '采集中', uploading: '上传中', pending: '待处理', processing: '处理中', ready: '已生成', failed: '处理失败',
}
export function taskStatusLabel(status) { return taskStatusLabels[status] || status }

let collectionTaskSeq = 100
export function addMapCollectionTask(task) {
  const item = {
    id: 'ct' + (collectionTaskSeq++), status: 'pending', duration: '—', createdAt: today(), mapId: null,
    ...task,
  }
  mapCollectionTasks.unshift(item)
  return item
}

// 原型中的“处理”直接产出一张待标注地图，后续仍需在地图编辑器画出表演区域才能发布使用。
export function processMapCollectionTask(id) {
  const task = mapCollectionTasks.find(t => t.id === id)
  if (!task || !task.imageUrl) return null
  task.status = 'processing'
  const map = addMap({ name: task.siteName, imageUrl: task.imageUrl, uploader: `App 采集 · ${task.operator}` })
  task.status = 'ready'
  task.mapId = map.id
  return map
}

// 5 类功能区，颜色仅供区域自动填充+图例展示；stroke 是区域边框色，比 fill 深一档方便看清楚边界。
export const ZONE_TYPES = [
  { key: 'entrance', label: '入口', fill: 'rgba(59,130,246,0.30)', stroke: '#3b82f6' },
  { key: 'ticket', label: '检票', fill: 'rgba(168,85,247,0.30)', stroke: '#a855f7' },
  { key: 'viewing', label: '观看', fill: 'rgba(34,197,94,0.30)', stroke: '#22c55e' },
  { key: 'performance', label: '表演', fill: 'rgba(245,158,11,0.32)', stroke: '#f59e0b' },
  { key: 'support', label: '保障', fill: 'rgba(100,116,139,0.30)', stroke: '#64748b' },
  // 分区修订版新增：入口+检票合并关口、保障区两个子区、应急疏散出口。
  { key: 'gate', label: '入口·检票', fill: 'rgba(99,102,241,0.30)', stroke: '#6366f1' },
  { key: 'support_corridor', label: '保障·通道', fill: 'rgba(100,116,139,0.28)', stroke: '#64748b' },
  { key: 'support_backstage', label: '保障·后台', fill: 'rgba(71,85,105,0.32)', stroke: '#475569' },
  { key: 'emergency', label: '应急疏散', fill: 'rgba(220,38,38,0.30)', stroke: '#dc2626' },
]
export function zoneTypeOf(key) {
  return ZONE_TYPES.find(z => z.key === key) || ZONE_TYPES[0]
}

function today() {
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

let mapSeq = 100
export function addMap({ name, imageUrl, uploader }) {
  const item = { id: 'm' + (mapSeq++), name, imageUrl, uploader, createdAt: today(), rotation: 0, naturalW: 0, naturalH: 0, siteLength: null, siteWidth: null, clearHeight: null, zones: [], corrections: [], lights: [] }
  maps.unshift(item)
  return item
}

export function removeMap(id) {
  const idx = maps.findIndex(m => m.id === id)
  if (idx >= 0) { maps.splice(idx, 1); return true }
  return false
}

export function findMap(id) {
  return maps.find(m => m.id === id)
}

// 地图必须先画出"表演"区域，队形编排才有范围可用——没画表演区之前，这张地图不能绑定到节目上。
export function mapIsReady(m) {
  return !!m && (m.zones || []).some(z => z.type === 'performance')
}

// 地图本身的原始像素尺寸，只记录一次——区域/修正线的点坐标都是按这个像素坐标系存的，
// 不管这张图后面在哪个页面、多大的框里展示，SVG viewBox 用同一套坐标就能对上。
export function captureNaturalSize(map, imgEl) {
  if (!map || map.naturalW || !imgEl?.naturalWidth) return
  map.naturalW = imgEl.naturalWidth
  map.naturalH = imgEl.naturalHeight
}

// 旋转校正朝向（扫描图/CAD 导出图常见"摆歪了"的情况），不改点坐标，只是显示时套一层 CSS 旋转。
// rotateMap 按增量转（±90° 快捷按钮用），setMapRotation 直接给绝对角度（滑块/输入框任意角度用）。
export function rotateMap(id, delta) {
  const m = findMap(id)
  if (!m) return
  m.rotation = ((m.rotation || 0) + delta + 360) % 360
}
export function setMapRotation(id, deg) {
  const m = findMap(id)
  if (!m) return
  m.rotation = ((deg % 360) + 360) % 360
}

let shapeSeq = 100
// 区域：类型(type) + 画法(tool: free/line/curve/rect) + 点集合(points，地图原图像素坐标)。
export function addZone(mapId, { type, tool, points }) {
  const m = findMap(mapId)
  if (!m) return null
  const zone = { id: 'z' + (shapeSeq++), type, tool, points }
  m.zones.push(zone)
  return zone
}
export function removeZone(mapId, zoneId) {
  const m = findMap(mapId)
  if (!m) return false
  const idx = m.zones.findIndex(z => z.id === zoneId)
  if (idx >= 0) { m.zones.splice(idx, 1); return true }
  return false
}

// 修正线：矫正/补充地图本身的线条，黑色描边，不闭合、不填充；erase=true 是橡皮擦（白色描边，盖在最上层，
// 视觉上把它划过的原图和之前的黑色修正线一起"擦掉"——数组里越靠后画的越晚、渲染层级越高，天然实现覆盖关系。
export function addCorrection(mapId, { tool, points, erase }) {
  const m = findMap(mapId)
  if (!m) return null
  const line = { id: 'c' + (shapeSeq++), tool, points, erase: !!erase }
  m.corrections.push(line)
  return line
}
export function removeCorrection(mapId, lineId) {
  const m = findMap(mapId)
  if (!m) return false
  const idx = m.corrections.findIndex(c => c.id === lineId)
  if (idx >= 0) { m.corrections.splice(idx, 1); return true }
  return false
}

// Catmull-Rom → 三次贝塞尔，"曲线"画法专用；直线/自由画笔都是纯折线，不用这个。
function catmullRomPath(pts, closed) {
  if (pts.length < 2) return ''
  if (pts.length === 2) return `M ${pts[0][0]},${pts[0][1]} L ${pts[1][0]},${pts[1][1]}`
  const p = closed ? [pts[pts.length - 1], ...pts, pts[0], pts[1]] : [pts[0], ...pts, pts[pts.length - 1]]
  let d = `M ${p[1][0]},${p[1][1]} `
  for (let i = 1; i < p.length - 2; i++) {
    const p0 = p[i - 1], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2]
    const c1x = p1[0] + (p2[0] - p0[0]) / 6
    const c1y = p1[1] + (p2[1] - p0[1]) / 6
    const c2x = p2[0] - (p3[0] - p1[0]) / 6
    const c2y = p2[1] - (p3[1] - p1[1]) / 6
    d += `C ${c1x},${c1y} ${c2x},${c2y} ${p2[0]},${p2[1]} `
  }
  if (closed) d += 'Z'
  return d
}

// shape = { tool: 'free'|'line'|'curve'|'rect', points }；forceClose=true 表示区域（闭合+可能填色），
// 修正线永远传 false（开放折线，不闭合）。
export function shapePathD(shape, forceClose) {
  const pts = shape?.points
  if (!pts || pts.length < 2) return ''
  const closed = !!forceClose && pts.length >= 3
  if (shape.tool === 'curve') return catmullRomPath(pts, closed)
  let d = `M ${pts[0][0]},${pts[0][1]} ` + pts.slice(1).map(p => `L ${p[0]},${p[1]}`).join(' ')
  if (closed) d += ' Z'
  return d
}

export function centroidOf(points) {
  if (!points || !points.length) return [0, 0]
  const n = points.length
  const sx = points.reduce((s, p) => s + p[0], 0)
  const sy = points.reduce((s, p) => s + p[1], 0)
  return [sx / n, sy / n]
}

// 表演区的实际长宽（米）：表演区多边形外接矩形占整张图的比例 × 场地真实长宽。
// 没标表演区、或没填场地尺寸时返回 null。
export function performanceZoneMeters(m) {
  const z = m && (m.zones || []).find(z => z.type === 'performance')
  if (!z || !m.naturalW || !m.siteLength || !m.siteWidth) return null
  const xs = z.points.map(p => p[0]), ys = z.points.map(p => p[1])
  return {
    length: (Math.max(...xs) - Math.min(...xs)) / m.naturalW * m.siteLength,
    width: (Math.max(...ys) - Math.min(...ys)) / m.naturalH * m.siteWidth,
  }
}

// 灯位：x / y 是米（地图左上角为原点，跟场地长宽同一套尺度），height 是灯头离地高度，mount 吊挂 / 落地。
let lightSeq = 100
export function addLight(mapId, { x, y, height = 3, mount = 'hang' }) {
  const m = findMap(mapId)
  if (!m) return null
  // 新灯默认迷你摇头灯，接线接在已有的灯后面（同一台转换器，下一路、地址 A001），部署时可以改
  const last = m.lights.reduce((a, l) => Math.max(a, l.patch?.universe ?? -1), -1)
  const light = { id: 'L' + (lightSeq++), name: '灯 ' + (m.lights.length + 1), x, y, height, mount, type: 'mini18', patch: { node: m.lights[0]?.patch?.node || DEFAULT_NODE, universe: last + 1, address: 1 } }
  m.lights.push(light)
  return light
}
// 默认四盏灯：台口前方 2 盏吊挂 + 两侧 2 盏落地，位置按场地长宽算
export function defaultMapLights(m) {
  const L = Number(m.siteLength), W = Number(m.siteWidth), hang = Math.min(4.5, Number(m.clearHeight) || 4.5)
  const at = (k, v) => Math.round(k * v * 10) / 10
  const stamp = lightSeq
  lightSeq += 4
  const lights = [
    { name: '左前吊挂', x: at(L, .25), y: at(W, .85), height: hang, mount: 'hang' },
    { name: '右前吊挂', x: at(L, .75), y: at(W, .85), height: hang, mount: 'hang' },
    { name: '左侧落地', x: at(L, .08), y: at(W, .35), height: .5, mount: 'floor' },
    { name: '右侧落地', x: at(L, .92), y: at(W, .35), height: .5, mount: 'floor' },
  ].map((l, i) => ({ ...l, id: 'L' + (stamp + i), type: 'mini18' }))
  autoPatch(lights, { perUniverse: true })
  return lights
}
// 地图一开始自带四盏灯（要先有场地尺寸才算得出位置）；用户自己删光就不再补
export function ensureMapLights(m) {
  if (!m || m.lightsSeeded || !m.siteLength || !m.siteWidth) return
  if (!m.lights.length) m.lights = defaultMapLights(m)
  m.lightsSeeded = true
}
export function removeLight(mapId, lightId) {
  const m = findMap(mapId)
  if (!m) return false
  const idx = m.lights.findIndex(l => l.id === lightId)
  if (idx >= 0) { m.lights.splice(idx, 1); return true }
  return false
}
