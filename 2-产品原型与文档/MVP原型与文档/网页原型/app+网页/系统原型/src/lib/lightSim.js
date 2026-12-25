import { fixtureType } from './fixtureStore'

// 灯光仿真：几何统一按"通用摇头灯"（水平 540° / 垂直 180°）估算，做到大致准；灯上标了灯型的，效果按它的能力替代（见 adaptScene）。
// 灯位按米存在地图上（以地图左上角为原点，x 向右、y 向下，跟场地长宽同一套尺度）；
// 场景只写相对的东西（模式、颜色、照向哪个区域、幅度档位），角度由灯位 + 高度用几何算出来；
// 不做现场校正：约定灯按标准方式安装（水平 0 位朝向地图上的参考方向），角度全部自动算，编排和现场都不用再设置。

// 灯光效果参考灯光控台的效果引擎，拆成互相独立的几层，任意组合：
//   灯头运动（位置效果）× 颜色效果 × 亮度效果，再加一个节奏：按速度循环，或跟随音乐每 N 拍走一步。
// 用户不用懂这些层：先选类型、点一个预设就能用；想细调再改下面某一层，改了就变成"自定义"。
export const MOVES = [
  { key: 'none', label: '不动' },
  { key: 'sweep', label: '左右摆' },
  { key: 'nod', label: '上下点头' },
  { key: 'circle', label: '画圈' },
  { key: 'figure8', label: '8 字' },
  { key: 'random', label: '随机跳位' },
  { key: 'step', label: '逐格扫射' },
]
export const COLOR_FX = [{ key: 'fixed', label: '固定颜色' }, { key: 'rainbow', label: '彩虹渐变' }, { key: 'jump', label: '七色跳变' }]
export const DIM_FX = [{ key: 'steady', label: '常亮' }, { key: 'breathe', label: '呼吸' }, { key: 'strobe', label: '频闪' }, { key: 'pulse', label: '脉冲' }]
// 跟随音乐时，亮度按拍子怎么变
export const BEAT_DIM = [
  { key: 'flash', label: '落拍闪亮' }, { key: 'trail', label: '拖尾' }, { key: 'breathe', label: '随拍呼吸' },
  { key: 'accent', label: '强弱拍' }, { key: 'alternate', label: '明暗交替' }, { key: 'steady', label: '常亮' },
]
export const BEAT_STEPS = [1, 2, 4, 8]

// 这盏灯是「图案 + 染色」二合一，两路光是各自独立的（见灯具资料）：
//   染色光：6 颗 RGBW 灯珠，红绿蓝白任意混色，铺开一片柔和的彩色光；
//   图案光：1 颗白光灯珠 + 图案片 + 色轮，光斑里有图样；颜色只有色轮上的几种，图案有 8 个，可以抖动、自动切换。
// 编排和仿真都要分开处理：scene.layer 选开哪一路，图案光另有 图案 / 图案颜色 / 图案动作 / 图案亮度。
export const LAYERS = [
  { key: 'wash', label: '染色光', desc: '6 颗 RGBW 灯珠混色，铺开一片柔和的彩色光，颜色想要什么有什么' },
  { key: 'pattern', label: '图案光', desc: '带图案的聚光，光斑里有图样；颜色只有色轮上的几种' },
  { key: 'both', label: '染色 + 图案', desc: '两路同时开：图案打在染色的光里' },
]
// 色轮上的固定色（灯具资料里实测的 6 个单色）+ 6 个半色档。
// 半色色相目前以灯具色轮的档位命名，具体混色组合以现场灯具为准；hex 只用于网页预览的近似色。
export const PATTERN_COLORS = [
  { key: 'white', label: '白', value: 0, hex: '#ffffff' }, { key: 'red', label: '红', value: 10, hex: '#ff4d4d' },
  { key: 'yellow', label: '黄', value: 40, hex: '#ffd84d' }, { key: 'purple', label: '紫', value: 50, hex: '#a46bff' },
  { key: 'green', label: '绿', value: 60, hex: '#4dd97a' }, { key: 'rose', label: '玫红', value: 70, hex: '#ff4da6' },
  { key: 'half1', label: '半色1', value: 80, hex: '#ffb8b8', css: 'linear-gradient(135deg,#fff 0 48%,#ff4d4d 48% 100%)' },
  { key: 'half2', label: '半色2', value: 90, hex: '#ffdca3', css: 'linear-gradient(135deg,#fff 0 48%,#ffd84d 48% 100%)' },
  { key: 'half3', label: '半色3', value: 100, hex: '#e0c7ff', css: 'linear-gradient(135deg,#fff 0 48%,#a46bff 48% 100%)' },
  { key: 'half4', label: '半色4', value: 110, hex: '#bdeecb', css: 'linear-gradient(135deg,#fff 0 48%,#4dd97a 48% 100%)' },
  { key: 'half5', label: '半色5', value: 120, hex: '#ffc4df', css: 'linear-gradient(135deg,#fff 0 48%,#ff4da6 48% 100%)' },
  { key: 'half6', label: '半色6', value: 130, hex: '#d7e4ff', css: 'linear-gradient(135deg,#fff 0 48%,#8aa7ff 48% 100%)' },
  // 自动跳色仍作为动态效果的内部状态保留，不作为固定颜色方案展示。
  { key: 'auto', label: '自动跳色', value: 200, hex: '' },
]
// 灯上有 8 个固定图案，具体图样资料里没写，这里只用 8 个示意图形代表（编号对应，样子以灯为准）。glyph 是 16×16 格里的线条路径。
export const PATTERNS = [
  { key: 1, label: '图案 1', glyph: 'M3 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0' },
  { key: 2, label: '图案 2', glyph: 'M8 2L9.53 5.9L13.7 6.15L10.47 8.8L11.5 12.85L8 10.6L4.5 12.85L5.53 8.8L2.3 6.15L6.47 5.9Z' },
  { key: 3, label: '图案 3', glyph: 'M8 2v12M2 8h12' },
  { key: 4, label: '图案 4', glyph: 'M8 2.5L13.5 13H2.5Z' },
  { key: 5, label: '图案 5', glyph: 'M8 1.5v3.5M8 11v3.5M1.5 8h3.5M11 8h3.5M3.4 3.4l2.5 2.5M10.1 10.1l2.5 2.5M12.6 3.4l-2.5 2.5M5.9 10.1l-2.5 2.5' },
  { key: 6, label: '图案 6', glyph: 'M2 4.5h12M2 8h12M2 11.5h12' },
  { key: 7, label: '图案 7', glyph: 'M8 2l5 3v6l-5 3-5-3V5z' },
  { key: 8, label: '图案 8', glyph: 'M5 5a1 1 0 1 0 0.01 0M11 5a1 1 0 1 0 0.01 0M8 11a1 1 0 1 0 0.01 0M3 10a0.9 0.9 0 1 0 0.01 0M13 10a0.9 0.9 0 1 0 0.01 0' },
]
export const PATTERN_MOTION = [{ key: 'still', label: '固定' }, { key: 'shake', label: '抖动' }, { key: 'auto', label: '自动切换' }]
export const layerLabel = k => (LAYERS.find(x => x.key === k) || LAYERS[0]).label
// 声控的两个现场参数：灵敏度（多轻的拍子也算一拍）、声音来源（灯自带的声控经 DMX 开不了，所以由 Pad 来听）
export const SENSE = [{ key: 'low', label: '低', desc: '只认重拍，不容易乱闪' }, { key: 'mid', label: '中', desc: '一般音乐用这个' }, { key: 'high', label: '高', desc: '轻的拍子也跟，安静的音乐用' }]
export const SOUND_SOURCES = [
  { key: 'music', label: '节目音乐', desc: 'Pad 直接分析正在播放的节目音乐，最准' },
  { key: 'mic', label: '现场麦克风', desc: '听现场音箱，音乐不是 Pad 放的时候用' },
]
// phase 只描述灯头运动和换色的相位；team 单独描述多灯之间的亮灭配合。
export const PHASES = [{ key: 'mirror', label: '左右镜像' }, { key: 'sync', label: '完全同步' }, { key: 'offset', label: '依次错开' }]
export const LIGHT_TEAMS = [
  { key: 'sync', label: '一致', desc: '所有灯一起亮一起灭，不分左右' },
  { key: 'leftRight', label: '左右交替' },
  { key: 'oddEven', label: '单双交替' },
  { key: 'chase', label: '依次追逐' },
]
export const LIGHT_PHASE_TEAMS = [{ key: 'sync', label: '一致', desc: '所有灯完全一样，不分左右' }, { key: 'offset', label: '依次错开', desc: '从左到右一盏接一盏' }]
// 运动多一个「左右镜像」：同一组里左边的灯和右边的灯对称着动（一左一右对着摆）
export const LIGHT_MOVE_TEAMS = [LIGHT_PHASE_TEAMS[0], { key: 'mirror', label: '左右镜像', desc: '同一组里左边、右边的灯对称着动，一左一右' }, LIGHT_PHASE_TEAMS[1]]

// 四种类型：灯头动不动 × 光变不变，再单列声控（跟随音乐的节拍）
export const LIGHT_TYPES = [
  { key: 'light', label: '灯不动 · 光在变', desc: '灯头固定照一处，只改颜色和亮度' },
  { key: 'move', label: '灯在动 · 光不变', desc: '颜色亮度不变，灯头按轨迹运动' },
  { key: 'both', label: '灯和光一起动', desc: '运动 + 变色 / 变亮度的组合效果' },
]
const P = (key, type, label, desc, set) => ({ key, type, label, desc, set })
const M0 = { move: 'none', colorFx: 'fixed', dim: 'steady', rhythm: 'time' }
// 顺序有讲究：同一类里相近的挨着——常亮 → 亮度变 → 颜色变 → 闪 → 熄灯；直线摆 → 画圈类 → 随机；组合效果从柔到烈。
export const LIGHT_PRESETS = [
  P('steady', 'light', '常亮', '定在一处，颜色亮度不变', { ...M0 }),
  P('breathe', 'light', '呼吸', '亮度缓慢起伏', { ...M0, dim: 'breathe', speed: 'slow' }),
  P('breathefade', 'light', '呼吸渐变', '亮度慢慢起伏，颜色跟着缓缓换', { ...M0, dim: 'breathe', colorFx: 'rainbow', speed: 'slow' }),
  P('rainbow', 'light', '彩虹渐变', '颜色平滑循环', { ...M0, colorFx: 'rainbow', speed: 'slow' }),
  P('jump', 'light', '七色跳变', '七种颜色依次硬切', { ...M0, colorFx: 'jump', speed: 'mid' }),
  P('pulse', 'light', '脉冲', '一下猛亮、很快暗下去，像心跳', { ...M0, dim: 'pulse', speed: 'mid' }),
  P('strobe', 'light', '频闪', '一亮一灭硬切，按拍子闪', { ...M0, dim: 'strobe', speed: 'mid' }),
  P('blackout', 'light', '熄灯', '这组灯在这段时间明确关掉', { ...M0, bright: 0 }),
  P('sweep', 'move', '左右摆', '以照射点为中心左右摆动', { ...M0, move: 'sweep' }),
  P('nod', 'move', '上下点头', '前后来回', { ...M0, move: 'nod' }),
  P('circle', 'move', '画圈', '绕照射点画圈', { ...M0, move: 'circle' }),
  P('figure8', 'move', '8 字', '横向一个来回、纵向两个来回', { ...M0, move: 'figure8' }),
  P('random', 'move', '随机跳位', '在范围内随机换位置', { ...M0, move: 'random' }),
  P('swing', 'both', '呼吸摇摆', '8 字 + 呼吸', { ...M0, move: 'figure8', dim: 'breathe', speed: 'slow' }),
  P('wave', 'both', '彩虹波浪', '左右摆 + 彩虹渐变，依次错开', { ...M0, move: 'sweep', colorFx: 'rainbow', phase: 'offset' }),
  P('swingjump', 'both', '摇摆跳色', '左右摆 + 七色跳变', { ...M0, move: 'sweep', colorFx: 'jump' }),
  P('nodjump', 'both', '点头跳色', '上下点头 + 七色跳变', { ...M0, move: 'nod', colorFx: 'jump' }),
  P('party', 'both', '派对狂欢', '画圈 + 七色跳变', { ...M0, move: 'circle', colorFx: 'jump', speed: 'fast' }),
  P('disco', 'both', '迪厅律动', '随机跳位 + 脉冲', { ...M0, move: 'random', dim: 'pulse', colorFx: 'jump' }),
  P('lighthouse', 'both', '扫射频闪', '大幅扫射 + 频闪', { ...M0, move: 'sweep', dim: 'strobe', amp: 'large' }),
  P('beatswing', 'beat', '律动摇摆', '每拍左右换边 + 换色', { move: 'sweep', colorFx: 'jump', dim: 'steady', rhythm: 'beat', beats: 1, beatDim: 'flash', phase: 'mirror' }),
  P('beatnod', 'beat', '律动点头', '每拍上下换位 + 换色', { move: 'nod', colorFx: 'jump', dim: 'steady', rhythm: 'beat', beats: 1, beatDim: 'flash', phase: 'mirror' }),
  P('beatcircle', 'beat', '律动画圈', '每拍走四分之一圈', { move: 'circle', colorFx: 'jump', dim: 'steady', rhythm: 'beat', beats: 1, beatDim: 'trail', phase: 'sync' }),
  P('beatstep', 'beat', '逐格扫射', '一格一格扫过去再扫回来', { move: 'step', colorFx: 'fixed', dim: 'steady', rhythm: 'beat', beats: 1, beatDim: 'flash', phase: 'mirror' }),
  P('beatflash', 'beat', '原地闪色', '灯头不动，只换色闪亮', { move: 'none', colorFx: 'jump', dim: 'steady', rhythm: 'beat', beats: 1, beatDim: 'flash', phase: 'sync' }),
  P('beatparty', 'beat', '随机跳位', '每拍跳到新位置，各跳各的', { move: 'random', colorFx: 'jump', dim: 'steady', rhythm: 'beat', beats: 2, beatDim: 'alternate', phase: 'offset' }),
]

// 照向：按表演区外接矩形取几个参考点；"前"= 靠观众一侧（地图下方）。
export const LIGHT_TARGETS = [
  { key: 'center', label: '表演区中心' },
  { key: 'left', label: '表演区左侧' },
  { key: 'right', label: '表演区右侧' },
  { key: 'front', label: '表演区前沿' },
  { key: 'back', label: '表演区后部' },
  { key: 'audience', label: '观众区' },
]
export const LIGHT_AMPS = [{ key: 'small', label: '小', m: 1 }, { key: 'mid', label: '中', m: 2 }, { key: 'large', label: '大', m: 3.5 }]
export const LIGHT_SPEEDS = [{ key: 'slow', label: '慢', T: 6 }, { key: 'mid', label: '中', T: 3 }, { key: 'fast', label: '快', T: 1.5 }]
// 光束角固定：18CH 灯没有变焦 / 对焦通道，光斑大小现实里调不了，所以不开放，仿真也按固定光束角画。
// 光斑大小现实里调不了。两路光的光束角不一样：
// · 染色光是帕灯（PAR）式的泛光：6 颗 RGBW 灯珠混色，没有透镜聚焦，光是散开、边缘很软的一大片，铺满一块舞台区域，不是一束光；
// · 图案光是带图案片的聚光，束很窄（BEAM_DEG 的 0.6 倍），光斑里才有清晰的图样。
export const WASH_DEG = 60
export const BEAM_DEG = 15
export const LIGHT_SCENE_COLORS = ['#ffffff', '#ffb703', '#ef476f', '#2f6bff', '#06d6a0', '#8b5cf6']
// 模拟场地没有地图可放灯，灯位直接存在场地上：x / y 是离舞台左上角的米数（y 越大越靠观众），可以放到舞台外面。
// 一键布灯 = 常用的 4 盏：台口前方左右各一盏吊挂，舞台两侧各一盏落地。
export function autoLightLayout(L, W) {
  const hh = 4.5
  return [
    { name: '左前吊挂', x: +(L * 0.25).toFixed(1), y: +(W + 1.2).toFixed(1), height: hh, mount: 'hang' },
    { name: '右前吊挂', x: +(L * 0.75).toFixed(1), y: +(W + 1.2).toFixed(1), height: hh, mount: 'hang' },
    { name: '左侧落地', x: -1.2, y: +(W * 0.35).toFixed(1), height: 0.5, mount: 'floor' },
    { name: '右侧落地', x: +(L + 1.2).toFixed(1), y: +(W * 0.35).toFixed(1), height: 0.5, mount: 'floor' },
  ]
}
export const MOUNTS = [{ key: 'hang', label: '顶部' }, { key: 'floor', label: '落地' }]
export const SIDES = [{ key: '', label: '自动' }, { key: 'L', label: '左' }, { key: 'R', label: '右' }]
// 灯组 = 灯光轨的泳道。只分两层、三条：「全部灯」打底，「顶部」「落地」两条细分（按灯位 mount 归组，不写死灯号）。
// 顶部 + 落地 = 全部灯、互不重叠，所以谁覆盖谁没有歧义。左右不单独开泳道：多灯配合（镜像 / 单双 / 依次）
// 按组内从左到右的顺序分工，左右差异由它出。
// 叠加规则：顶部 / 落地泳道有段时，这组灯听它的（覆盖「全部灯」）；空档 = 沿用「全部灯」；「全部灯」的空档 = 熄灯。
// legacy 的是旧版本的细分（左右、顶部·左……、前后排），只为打开旧数据时还能显示和播放，不再提供新建。
export const LIGHT_GROUPS = [
  { key: 'all', label: '全部灯' },
  { key: 'hang', label: '顶部' },
  { key: 'floor', label: '落地' },
  { key: 'left', label: '左边', legacy: true },
  { key: 'right', label: '右边', legacy: true },
  { key: 'hang_l', label: '顶部·左', legacy: true },
  { key: 'hang_r', label: '顶部·右', legacy: true },
  { key: 'floor_l', label: '落地·左', legacy: true },
  { key: 'floor_r', label: '落地·右', legacy: true },
  { key: 'front', label: '前排', hint: '靠观众一侧', legacy: true },
  { key: 'back', label: '后排', legacy: true },
]
export const groupLabel = k => (LIGHT_GROUPS.find(g => g.key === k) || LIGHT_GROUPS[0]).label
// 每盏灯在左还是右只按坐标自动判断：跟舞台中线比（没有舞台就跟所有灯的中间位置比）。
// 旧数据即使还留有 side 字段也不再采用，避免界面隐藏手动选项后出现看不见的覆盖状态。
export function sideOf(map, lights, l) {
  let cx
  if (canSimulate(map)) cx = targetMeters(map, 'center')[0]
  else { const xs = (lights || []).map(o => o.x).sort((a, b) => a - b); cx = xs.length ? (xs[0] + xs[xs.length - 1]) / 2 : 0 }
  return l.x < cx ? 'L' : 'R'
}
// 灯的分组标签，如「顶部·左」
export const lightTag = (map, lights, l) => (l.mount === 'floor' ? '落地' : '顶部') + '·' + (sideOf(map, lights, l) === 'L' ? '左' : '右')
// 某个灯组里有哪些灯，按从左到右排好（多灯配合按这个顺序分工）
export function groupLights(map, lights, key) {
  const list = [...(lights || [])].sort((a, b) => a.x - b.x || a.y - b.y)
  if (key === 'all' || !key) return list
  const [mount, side] = { left: [null, 'L'], right: [null, 'R'], hang: ['hang'], floor: ['floor'], hang_l: ['hang', 'L'], hang_r: ['hang', 'R'], floor_l: ['floor', 'L'], floor_r: ['floor', 'R'] }[key] || []
  if (mount || side) return list.filter(l => (!mount || (l.mount || 'hang') === mount) && (!side || sideOf(map, list, l) === side))
  if (!canSimulate(map)) return []
  const [, cy] = targetMeters(map, 'center')
  const test = { front: l => l.y >= cy, back: l => l.y < cy }[key]
  return test ? list.filter(test) : list
}
const SEVEN = ['#ff3b30', '#ffcc00', '#34c759', '#32d4ff', '#2f6bff', '#ff2d95', '#ffffff']
export const BEAT_SEC = 0.5 // 跟随音乐在网页里按 120 BPM 示意；现场由 Pad 听音乐识别节拍
export const DEMO_BPM = 120

export function defaultScene() {
  return {
    preset: 'steady', move: 'none', colorFx: 'fixed', dim: 'steady', rhythm: 'time', speed: 'mid', beats: 1, beatDim: 'flash', phase: 'mirror', team: 'sync', moveTeam: 'mirror', colorTeam: 'sync', sense: 'mid', source: 'music',
    layer: 'wash', pattern: 1, patColor: 'white', patMotion: 'still', patBright: 100,
    color: '#ffb703', bright: 80, target: 'back', amp: 'mid', lights: null,
  }
}
const pick = (list, key) => list.find(x => x.key === key) || list[1] || list[0]
const lab = (list, key) => (list.find(x => x.key === key) || list[0]).label
export const targetLabel = k => pick(LIGHT_TARGETS, k).label

// 旧数据只有一个 mode 字段，换成分层字段
const OLD_MODE = {
  static: {}, sweep: { move: 'sweep' }, circle: { move: 'circle' }, figure8: { move: 'figure8' },
  breathe: { dim: 'breathe' }, rainbow: { colorFx: 'rainbow' }, strobe: { dim: 'strobe' }, colorjump: { colorFx: 'jump' },
  beat: { move: 'sweep', colorFx: 'jump', rhythm: 'beat', preset: 'beatswing' },
}
export function normalizeScene(sc) {
  const base = defaultScene()
  if (!sc) return base
  if (sc.mode && !sc.move) {
    const { mode, ...rest } = sc
    return { ...base, ...rest, preset: '', ...OLD_MODE[mode] }
  }
  return { ...base, ...sc }
}
// 这个场景属于哪种类型（弹窗里自动切到对应的类型页）
export function sceneType(sc) {
  const moving = sc.move !== 'none', changing = sc.colorFx !== 'fixed' || sc.dim !== 'steady'
  return moving && changing ? 'both' : moving ? 'move' : 'light'
}
// 一句话描述：预设名，改过就写成"画圈 + 七色跳变"
// 声控（自动生成按风格写进每段的 scene.sound）：灯头照这一段的效果动，亮度按音乐的拍子闪；几台灯怎么配合由现场按分组设；
// 跟拍类效果（rhythm: 'beat'）本身就是声控，不再叠。灯光台换算成跟拍通道（beat_light / beat_wash / beat_team）。
export const SOUND_LIGHT = { flash: '闪亮', trail: '拖尾', breathe: '呼吸', build: '蓄力', accent: '强弱拍', alternate: '明暗交替', double: '双闪', volume: '随音量', rush: '加速频闪' }
export const SOUND_TEAM = { mirror: '镜像', sync: '一致', alt: '单双', offset: '依次' }
export const soundLabel = sc => (sc?.sound && sc.rhythm !== 'beat' ? '声控' + (sc.sound.light === 'steady' ? '换色' : SOUND_LIGHT[sc.sound.light] || '') : '')
export function sceneSummary(sc) {
  const snd = soundLabel(sc)
  const tag = (sc.layer === 'pattern' ? ' · 图案光' : sc.layer === 'both' ? ' · 染色+图案' : '') + (snd ? ' · ' + snd : '')
  const pr = LIGHT_PRESETS.find(x => x.key === cardKey(sc))
  if (pr) return pr.label + tag
  const parts = [sc.move !== 'none' ? lab(MOVES, sc.move) : '', sc.colorFx !== 'fixed' ? lab(COLOR_FX, sc.colorFx) : '', sc.rhythm !== 'beat' && sc.dim !== 'steady' ? lab(DIM_FX, sc.dim) : ''].filter(Boolean)
  return (sc.rhythm === 'beat' ? '声控 · ' : '') + (parts.join(' + ') || '常亮') + tag
}
// 灯光段在轨道上显示的名字：只说灯光效果（不带舞蹈 / 段落名），各部分用「 · 」隔开，如「左右摆 · 七色跳变 · 染色+图案」
// 这段灯光叫哪张效果卡片：选的是卡片就用卡片名；没对上（旧数据、跟拍的旧效果、自己拼的）就找运动 / 颜色 / 亮度都一样的那张；
// 还对不上，就用几张单项卡片的名字拼起来（如「上下点头 + 七色跳变」），不写图层、声控这些细节
export function cardKey(sc) {
  if (!sc) return ''
  if (sc.preset === 'blackout' || !(Number(sc.bright) > 0)) return 'blackout'
  const shown = LIGHT_PRESETS.filter(p => p.type !== 'beat')
  // preset 只代表最初选过哪张卡；细调后实际效果可能已经变了。轨道名称必须按当前参数判断，
  // 否则会出现名称写“常亮”、曲线却实际按“频闪”绘制的矛盾。
  const same = p => p.key !== 'blackout'
    && (p.set.move || 'none') === sc.move
    && (p.set.colorFx || 'fixed') === sc.colorFx
    && (p.set.dim || 'steady') === sc.dim
    && (p.set.rhythm || 'time') === (sc.rhythm || 'time')
  const preset = shown.find(p => p.key === sc.preset)
  if (preset && same(preset)) return preset.key
  return (shown.find(same) || {}).key || ''
}
export function cardName(sc) {
  if (!sc) return ''
  const key = cardKey(sc)
  if (key) return LIGHT_PRESETS.find(p => p.key === key).label
  const lab = (list, k) => (list.find(x => x.key === k) || {}).label
  const parts = [sc.move !== 'none' && lab(MOVES, sc.move), sc.colorFx !== 'fixed' && lab(COLOR_FX, sc.colorFx), sc.dim !== 'steady' && lab(DIM_FX, sc.dim)].filter(Boolean)
  return parts.join(' + ') || '常亮'
}
export function effectName(sc) { return sceneSummary(sc).replace(/ \+ /g, ' · ') }
export function applyPreset(sc, key) {
  const pr = LIGHT_PRESETS.find(x => x.key === key)
  if (!pr) return
  if (key !== 'blackout' && !sc.bright) sc.bright = 80 // 从熄灯换回别的效果，亮度恢复
  Object.assign(sc, { move: 'none', colorFx: 'fixed', dim: 'steady', rhythm: 'time', phase: 'mirror', beats: 1, beatDim: 'flash' }, pr.set, { preset: key })
}
export const isBlackout = sc => sc.preset === 'blackout' || !(Number(sc.bright) > 0)

// ---- 坐标换算：米 ↔ 地图像素 ----
export function canSimulate(map) {
  return !!(map && map.naturalW && map.naturalH && map.siteLength && map.siteWidth)
}
export function scaleOf(map) {
  return { kx: map.naturalW / map.siteLength, ky: map.naturalH / map.siteWidth }
}
export function metersToPx(map, x, y) {
  const { kx, ky } = scaleOf(map)
  return [x * kx, y * ky]
}
export function pxToMeters(map, px, py) {
  const { kx, ky } = scaleOf(map)
  return [px / kx, py / ky]
}

function bbox(points) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}
// 照向的参考点（米）
export function targetMeters(map, key) {
  const zone = (map.zones || []).find(z => z.type === 'performance')
  const b = zone ? bbox(zone.points) : { x0: map.naturalW * 0.2, x1: map.naturalW * 0.8, y0: map.naturalH * 0.2, y1: map.naturalH * 0.6 }
  const w = b.x1 - b.x0, h = b.y1 - b.y0, cx = b.x0 + w / 2, cy = b.y0 + h / 2
  let p = [cx, cy]
  if (key === 'left') p = [b.x0 + w * 0.25, cy]
  else if (key === 'right') p = [b.x0 + w * 0.75, cy]
  else if (key === 'front') p = [cx, b.y0 + h * 0.8]
  else if (key === 'back') p = [cx, b.y0 + h * 0.2]
  else if (key === 'audience') {
    const v = (map.zones || []).find(z => z.type === 'viewing')
    if (v) { const vb = bbox(v.points); p = [(vb.x0 + vb.x1) / 2, (vb.y0 + vb.y1) / 2] }
    else p = [cx, Math.min(map.naturalH, b.y1 + h * 0.4)]
  }
  return pxToMeters(map, p[0], p[1])
}

// 灯对准某点（米，地面）时的估算角度：方位角 0° = 图纸正上方、顺时针；下倾角 = 光轴与水平面夹角。
export function aimAngles(light, tx, ty) {
  const dx = tx - light.x, dy = ty - light.y
  const horiz = Math.hypot(dx, dy)
  const bearing = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360
  const down = Math.atan2(Number(light.height) || 0, horiz) * 180 / Math.PI
  return { bearing, down, dist: Math.hypot(horiz, Number(light.height) || 0) }
}

// ---- 颜色 ----
function hexRgb(hex) {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}
function hslRgb(hue) {
  const f = n => { const k = (n + hue / 30) % 12; return 255 * (0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1))) }
  return [f(0), f(8), f(4)]
}
export const rgbCss = c => `rgb(${c.map(v => Math.round(v)).join(',')})`

// ---- 某个场景在 t（场景开始后的秒数）时，某台灯的状态 ----
function frac(v) { return v - Math.floor(v) }
function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return frac(x) }
// 灯头运动：u 是运动周期里的位置（0~1 一圈），返回相对照射点的偏移（米）
function moveOffset(move, u, A, s, key) {
  const w = 2 * Math.PI * u
  switch (move) {
    case 'sweep': return [A * Math.sin(w) * s, 0]
    case 'nod': return [0, A * 0.6 * Math.sin(w)]
    case 'circle': return [A * Math.cos(w) * s, A * 0.6 * Math.sin(w)]
    case 'figure8': return [A * Math.sin(w) * s, A * 0.5 * Math.sin(2 * w)]
    case 'random': { const k = Math.floor(u * 4) + key * 17; return [A * (hash(k) * 2 - 1), A * 0.6 * (hash(k + 0.5) * 2 - 1)] }
    case 'step': { const k = Math.floor(frac(u) * 12), pos = k < 6 ? k : 12 - k; return [A * (pos / 5 * 2 - 1) * s, 0] }
    default: return [0, 0]
  }
}
// 跟随音乐时每走一步，运动周期前进多少：左右摆 / 点头半圈（换边），画圈四分之一圈，8 字八分之一，逐格十二分之一
const BEAT_STEP_FRAC = { sweep: 0.5, nod: 0.5, circle: 0.25, figure8: 0.125, random: 0.25, step: 1 / 12, none: 0 }

// 亮度系数（0~1，再乘场景亮度）：idx/n 是这台灯在灯组里从左到右第几台/共几台
export function brightFactor(raw, t, idx = 0, n = 1) {
  const sc = normalizeScene(raw)
  const ph = sc.phase === 'offset' ? idx / Math.max(1, n) : 0
  // 多灯配合独立于单灯自身的呼吸、频闪和声控：先算单灯亮度，再按每拍的灯位关系分配给各灯。
  // 老数据用 beatDim=alternate + phase 表达交替，继续自动识别，避免已有节目失去原来的效果。
  const team = raw?.team || (sc.beatDim === 'alternate' ? (sc.phase === 'offset' ? 'oddEven' : 'leftRight') : 'sync')
  const beat = Math.floor(t / BEAT_SEC)
  let teamK = 1
  if (team === 'leftRight' && n > 1) teamK = ((idx >= Math.ceil(n / 2)) === (beat % 2 === 0)) ? 1 : 0.1
  else if (team === 'oddEven' && n > 1) teamK = ((idx + beat) % 2 === 0) ? 1 : 0.1
  else if (team === 'chase' && n > 1) teamK = idx === (beat % n) ? 1 : 0.08
  let own = 1
  if (sc.rhythm === 'beat') {
    const bp = (t % BEAT_SEC) / BEAT_SEC
    const side = sc.phase === 'mirror' ? (idx >= n / 2 ? 1 : 0) : sc.phase === 'offset' ? idx : 0
    own = { flash: 0.3 + 0.7 * Math.exp(-bp * 3.5), trail: 0.3 + 0.7 * (1 - bp), breathe: 0.3 + 0.7 * (0.5 + 0.5 * Math.cos(2 * Math.PI * bp)),
      accent: (beat % 2 ? 0.55 : 1) * (0.3 + 0.7 * Math.exp(-bp * 3.5)), alternate: (beat + side) % 2 ? 1 : 0.12, steady: 1 }[sc.beatDim] ?? 1
    // 新的多灯配合已经负责交替时，不再叠加旧的 alternate，避免亮度被重复压低。
    if (team !== 'sync' && sc.beatDim === 'alternate') own = 1
    return own * teamK
  }
  const u = t / pick(LIGHT_SPEEDS, sc.speed).T + ph
  if (sc.dim === 'breathe') own = 0.12 + 0.88 * (0.5 - 0.5 * Math.cos(2 * Math.PI * u))
  if (sc.dim === 'strobe') {
    // 频闪跟拍子：每拍 1 / 2 / 4 下；越来越快 = 16 拍一句，前 8 拍每拍 1 下，再 4 拍 2 下，再 2 拍 4 下，最后 2 拍 8 下
    const L = sc.rushBeats || 16, pos = (t / BEAT_SEC % L) / L // 越来越快：L 拍一轮，前一半每拍 1 下 → 2 → 4 → 8
    const per = sc.strobeBeat === 'rush' ? (pos < .5 ? 1 : pos < .75 ? 2 : pos < .875 ? 4 : 8) : Number(sc.strobeBeat) || 2
    own = frac(t / BEAT_SEC * per) < 0.5 ? 1 : 0
  }
  else if (sc.dim === 'pulse') own = 0.15 + 0.85 * Math.exp(-frac(u * 4) * 5)
  return own * teamK
}
// 轨道上画亮度曲线用：一段场景在 dur 秒内的亮度（0~1）采样
export function sceneEnvelope(raw, dur, samples = 120) {
  const sc = normalizeScene(raw), b = (Number(sc.bright) || 0) / 100
  return Array.from({ length: samples + 1 }, (_, i) => b * brightFactor(sc, dur * i / samples))
}
// 跟随音乐的段：每走一步的时间点（相对段开头，秒），轨道上画成节拍刻度
export function beatStepTimes(raw, dur) {
  const sc = normalizeScene(raw)
  if (sc.rhythm !== 'beat') return []
  const step = BEAT_SEC * (sc.beats || 1), out = []
  for (let t = 0; t < dur - 1e-6 && out.length < 400; t += step) out.push(t)
  return out
}
// 颜色怎么变：轨道底色条用。返回 CSS background；pps = 时间轴每秒多少像素
// 轨道上的条 / 色块要显示的颜色：只开图案光时，染色的颜色用不上，该显示图案光在色轮上的颜色
export function displayScene(raw) {
  const sc = normalizeScene(raw)
  if (sc.layer !== 'pattern') return sc
  const auto = sc.patColor === 'auto' || sc.colorFx !== 'fixed'
  const pc = PATTERN_COLORS.find(c => c.key === sc.patColor && c.hex) || PATTERN_COLORS[0]
  return { ...sc, color: pc.hex, colorFx: auto ? 'jump' : 'fixed' }
}
// 会变色的效果在哪几种颜色之间变：这一段带了配色（sc.colors）就用它，没带才用默认七色——轨道色条、卡片缩略图、仿真都用同一套
const cycleColors = sc => (sc.colors?.length >= 2 ? sc.colors : SEVEN)
// 一个周期多少秒：有音乐时按拍子算好的 cycle（几拍走完一圈）优先，没有才按慢 / 中 / 快
const periodOf = sc => (sc.cycle > 0 ? sc.cycle : pick(LIGHT_SPEEDS, sc.speed).T)
// 换色踩拍子（声控换色）：每拍换一种
const washOnBeat = sc => sc.sound?.wash === 'jump' || sc.sound?.wash === 'fade'
// 卡片、预览行上的小色条：只画「用哪几种颜色」——跳色是几块等宽色块，渐变是一条平滑过渡，固定色是纯色；
// 不按时间重复铺（轨道上那条按时间铺的见 colorStripCss）
export function colorSwatchCss(raw) {
  const sc = displayScene(raw), cols = cycleColors(sc)
  if (sc.colorFx === 'rainbow') return `linear-gradient(90deg,${cols.join(',')})`
  if (sc.colorFx === 'jump') return `linear-gradient(90deg,${cols.map((c, i) => `${c} ${i * 100 / cols.length}% ${(i + 1) * 100 / cols.length}%`).join(',')})`
  return sc.color || '#ffffff'
}
export function colorStripCss(raw, pps = 20) {
  const sc = normalizeScene(raw)
  const cols = cycleColors(sc)
  if (sc.colorFx === 'rainbow') {
    // 一个周期平滑走完这几种颜色
    const w = periodOf(sc) * pps, n = cols.length
    return `repeating-linear-gradient(90deg,${[...cols, cols[0]].map((c, i) => `${c} ${w * i / n}px`).join(',')})`
  }
  if (sc.colorFx === 'jump') {
    // 硬切：每一格宽度按换色节奏算（跟拍 / 踩拍子换 = 每 N 拍一格；否则一个周期走完一轮）
    const cell = (sc.rhythm === 'beat' ? BEAT_SEC * (sc.beats || 1) : washOnBeat(sc) ? BEAT_SEC : periodOf(sc) / cols.length) * pps
    const stops = cols.map((c, i) => `${c} ${cell * i}px ${cell * (i + 1)}px`)
    return `repeating-linear-gradient(90deg,${stops.join(',')})`
  }
  return sc.color || '#ffffff'
}

// 灯没有这项能力时的替代效果：节目里写的效果不改，放的时候（仿真、缩略图）按这盏灯能做的来。n 是灯组里有几盏，一盏灯做不了追逐。
const WHEEL_SOLID = () => PATTERN_COLORS.filter(c => c.key !== 'auto' && !c.css)
function nearestWheel(hex) {
  const c = hexRgb(hex || '#ffffff'), d = o => hexRgb(o.hex).reduce((s, v, i) => s + (v - c[i]) ** 2, 0)
  return WHEEL_SOLID().reduce((a, b) => d(b) < d(a) ? b : a).key
}
export function adaptScene(raw, caps, n = 2) {
  if (!raw || !caps) return raw
  const sc = { ...raw }
  let changed = false
  const set = (k, v) => { if (sc[k] !== v) { sc[k] = v; changed = true } }
  const layer = raw.layer || 'wash', beam = caps.gobo || caps.wheel
  if (!caps.move && raw.move && raw.move !== 'none') {
    set('move', 'none')
    if (n >= 2) { if (!raw.team || raw.team === 'sync') set('team', 'chase') }
    else if (raw.rhythm !== 'beat' && (raw.dim || 'steady') === 'steady') set('dim', 'breathe')
  }
  if (!caps.rgbw && !beam) {
    set('layer', 'wash'); set('colorFx', 'fixed'); set('color', '#ffffff')
  } else if (!caps.rgbw) {
    if (layer !== 'pattern') {
      set('layer', 'pattern')
      if (caps.wheel && (raw.colorFx || 'fixed') === 'fixed') set('patColor', nearestWheel(raw.color))
    }
    if (!caps.wheel) { set('patColor', 'white'); set('colorFx', 'fixed') }
  } else if (layer !== 'wash') {
    if (!caps.gobo) set('layer', 'wash')
    else if (!caps.wheel) { set('patColor', 'white'); if (layer === 'pattern') set('colorFx', 'fixed') }
  }
  if (!caps.strobe) {
    if (raw.dim === 'strobe') set('dim', 'pulse')
    if (raw.sound?.light === 'rush') { sc.sound = { ...raw.sound, light: 'flash' }; changed = true }
  }
  return changed ? sc : raw
}
// 这段效果里灯做不到的地方，一条一句，写给人看
export function sceneCapNotes(raw, caps) {
  if (!raw || !caps || isBlackout(normalizeScene(raw))) return []
  const out = [], layer = raw.layer || 'wash', colorful = (raw.colorFx || 'fixed') !== 'fixed' || (raw.color && raw.color.toLowerCase() !== '#ffffff')
  if (!caps.move && raw.move && raw.move !== 'none') out.push('不会转，改用亮度追逐')
  if (!caps.rgbw && !caps.gobo && !caps.wheel) { if (colorful || layer !== 'wash') out.push('只有白光，颜色不生效') }
  else if (!caps.rgbw) { if (layer !== 'pattern') out.push(caps.wheel ? '没有染色光，颜色改用色轮' : '没有染色光，改用白色图案光') }
  else if (layer !== 'wash' && !caps.gobo) out.push('没有图案盘，只用染色光')
  else if (layer !== 'wash' && !caps.wheel) out.push('没有色轮，图案光用白色')
  if (!caps.strobe && (raw.dim === 'strobe' || raw.sound?.light === 'rush')) out.push('不能频闪，改用脉冲')
  return out
}

function sceneState(raw, map, light, idx, n, t) {
  raw = light.type ? adaptScene(raw, fixtureType(light.type).caps, n) : raw
  const sc = normalizeScene(raw)
  const [bx, by] = targetMeters(map, sc.target)
  const A = pick(LIGHT_AMPS, sc.amp).m
  const T = periodOf(sc), cols = cycleColors(sc)
  // 新数据把“运动怎么配合”和“换色怎么配合”分开；旧数据仍沿用 phase，保持已有节目效果。
  const moveTeam = raw?.moveTeam || sc.phase
  const colorTeam = raw?.colorTeam || sc.phase
  // 镜像：灯组里左半边的灯一个方向、右半边相反（按组内从左到右的顺序，灯数变了自动适应）
  const s = moveTeam === 'mirror' && idx >= n / 2 && n > 1 ? -1 : 1
  const ph = moveTeam === 'offset' ? idx / Math.max(1, n) : 0
  const bright = (sc.bright ?? 80) / 100 * brightFactor(sc, t, idx, n)
  let color = hexRgb(sc.color || '#ffffff')
  let off, ci = 0 // ci：颜色 / 图案「走到第几步」，染色的七色跳变和图案光的自动跳色、自动切换图案都按它走
  if (sc.rhythm === 'beat') {
    const beat = Math.floor(t / BEAT_SEC), bp = (t % BEAT_SEC) / BEAT_SEC
    const step = Math.floor(beat / (sc.beats || 1))
    const key = moveTeam === 'offset' ? idx : moveTeam === 'mirror' ? (s < 0 ? 1 : 0) : 0
    off = moveOffset(sc.move, step * (BEAT_STEP_FRAC[sc.move] || 0) + 0.25 + ph, A, s, sc.move === 'random' ? step * 7 + key : key)
    ci = step + (colorTeam === 'sync' ? 0 : idx)
    if (sc.colorFx === 'jump') color = hexRgb(cols[ci % cols.length])
    else if (sc.colorFx === 'rainbow') color = hexRgb(cols[ci % cols.length])
  } else {
    const u = t / T + ph
    off = moveOffset(sc.move, u, A, s, idx)
    // 换色踩拍子：每拍换一种；否则跟着运动 / 匀速，一个周期走完一轮
    const cu = washOnBeat(sc) ? t / BEAT_SEC / cols.length + (colorTeam === 'sync' ? 0 : idx / Math.max(2, n)) : t / T + (colorTeam === 'sync' ? 0 : idx / Math.max(2, n))
    const k = frac(cu) * cols.length, i0 = Math.floor(k) % cols.length
    if (sc.colorFx === 'rainbow') { const a = hexRgb(cols[i0]), b = hexRgb(cols[(i0 + 1) % cols.length]); color = a.map((v, j) => v + (b[j] - v) * (k - Math.floor(k))) }
    else if (sc.colorFx === 'jump') color = hexRgb(cols[i0])
    ci = i0
  }
  const x = bx + off[0], y = by + off[1], deg = WASH_DEG
  if (sc.layer === 'pattern') { const pat = patternState(sc, bright, ci); return { x, y, bright: pat.bright, color: pat.color, deg: pat.deg, layer: 'pattern', pat } }
  if (sc.layer === 'both') return { x, y, bright, color, deg, layer: 'both', pat: patternState(sc, bright, ci) }
  return { x, y, bright, color, deg, layer: 'wash' }
}
// 图案光：颜色只能是色轮上的（选了自动跳色，或只开图案光时选了会变色的效果，就按节奏在色轮上依次跳）；
// 图案可以固定 / 抖动 / 自动切换；比染色光的光束窄。只开图案光时用总亮度，两路同开时图案光另有一个相对亮度。
function patternState(sc, bright, ci) {
  const wheel = PATTERN_COLORS.filter(c => c.key !== 'auto')
  const auto = sc.patColor === 'auto' || (sc.layer === 'pattern' && sc.colorFx !== 'fixed')
  const pc = auto ? wheel[ci % wheel.length] : (wheel.find(c => c.key === sc.patColor) || wheel[0])
  return {
    bright: sc.layer === 'both' ? bright * (sc.patBright ?? 100) / 100 : bright,
    color: hexRgb(pc.hex),
    idx: sc.patMotion === 'auto' ? (ci % PATTERNS.length) + 1 : (sc.pattern || 1),
    shake: sc.patMotion === 'shake',
    deg: Math.max(4, BEAM_DEG * 0.6),
  }
}

const lerp = (a, b, k) => a + (b - a) * k
// 播放头在 t 秒时所有灯的状态。灯光轨按灯组分泳道（cue.lane，旧数据没有就算「全部灯」）：
// 先叠「全部灯」，再叠顶部 / 落地：哪条泳道此刻有段、且这台灯在这个组里，就由它接管；
// 分组泳道的空档不接管，「全部灯」的空档 = 熄灯。段开头的渐变：跟同一泳道紧挨着的上一段插值，
// 否则从「接管之前这台灯的样子」渐变过来。
export function lightStatesAt(cues, t, map, lights, laneOrder) {
  if (!canSimulate(map) || !lights?.length) return []
  const [cx, cy] = targetMeters(map, 'center')
  const dark = { x: cx, y: cy, bright: 0, color: [255, 255, 255], deg: WASH_DEG, layer: 'wash' }
  const end = c => c.t + (c.dur > 0 ? c.dur : Infinity)
  // 「全部灯」永远最先叠（打底）；其余按轨道上从上到下（顶部 / 落地不重叠，顺序只影响旧数据的细分泳道）
  const order = ['all', ...(laneOrder?.length ? laneOrder : LIGHT_GROUPS.map(g => g.key)).filter(k => k !== 'all')]
  const lanes = order.map(key => {
    const list = (cues || []).filter(c => (c.lane || 'all') === key).sort((a, b) => a.t - b.t)
    return { list, members: list.length ? groupLights(map, lights, key) : [] }
  })
  const takes = (c, light) => !c.scene?.lights || c.scene.lights.includes(light.id)
  return lights.map(light => {
    let st = dark
    lanes.forEach(({ list, members }) => {
      const idx = members.indexOf(light)
      if (idx < 0) return
      const i = list.findIndex(c => t >= c.t - 1e-6 && t < end(c))
      if (i < 0 || !takes(list[i], light)) return
      const cur = list[i]
      const now = sceneState(cur.scene, map, light, idx, members.length, t - cur.t)
      const fade = Number(cur.fade) || 0
      const k = fade > 0 ? Math.min(1, (t - cur.t) / fade) : 1
      if (k >= 1) { st = now; return }
      const prev = list[i - 1]
      const touching = prev && Math.abs(end(prev) - cur.t) < 0.05 && takes(prev, light)
      const from = touching ? sceneState(prev.scene, map, light, idx, members.length, t - prev.t) : st
      const pat = from.pat && now.pat
        ? { ...now.pat, bright: lerp(from.pat.bright, now.pat.bright, k), color: from.pat.color.map((v, j) => lerp(v, now.pat.color[j], k)), deg: lerp(from.pat.deg, now.pat.deg, k) }
        : now.pat ? { ...now.pat, bright: now.pat.bright * k } : from.pat ? { ...from.pat, bright: from.pat.bright * (1 - k) } : undefined
      st = {
        x: lerp(from.x, now.x, k), y: lerp(from.y, now.y, k),
        bright: lerp(from.bright, now.bright, k),
        color: from.color.map((v, j) => lerp(v, now.color[j], k)),
        deg: lerp(from.deg, now.deg, k),
        layer: now.layer, pat,
      }
    })
    return { light, ...st }
  })
}

// 光斑：地面上的椭圆（米）。光束半径 r = 距离 × tan(光束角/2)；斜着打到地面会被拉长，
// 拉长倍数 = 光程 / 灯高（落地灯打得很平，最多按 4 倍算，避免画成一条线）。
export function footprint(light, st) {
  const h = Math.max(0.3, Number(light.height) || 0)
  const dx = st.x - light.x, dy = st.y - light.y
  const horiz = Math.hypot(dx, dy)
  const D = Math.hypot(horiz, h)
  const r = D * Math.tan(st.deg / 2 * Math.PI / 180)
  const stretch = Math.min(4, D / h)
  const ang = Math.atan2(dy, dx) * 180 / Math.PI
  return { rx: r * stretch, ry: r, ang, ux: horiz ? dx / horiz : 1, uy: horiz ? dy / horiz : 0 }
}
