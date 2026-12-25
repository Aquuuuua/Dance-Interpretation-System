import { reactive, watch } from 'vue'

// 灯具库：每种灯一份档案（全系统共用）。场地上的每个灯位引用其中一种，灯光台按档案把节目里的「意图」翻译成这种灯的动作：
//   运动幅度按角度给（±25° / ±47° / ±74°），按这种灯的云台行程换算；没有某种能力就按 fallback 降级，节目本身不用改。
// 灯光台目前只实装了「迷你摇头灯 18 通道」（现场两台演示灯），这份档案跟灯光台代码一一对应，所以锁定不让改（要改可以复制一份）。
// 其余灯型在灯具库页面维护，通道表以灯的说明书为准；填完通道表也要等灯光台接入后才能真正驱动（supported: false）。
export const FIXTURE_KINDS = ['摇头灯', '帕灯', '面光灯', '其他']

// 通道表里每个通道能选的功能
export const CHANNEL_FUNCS = [
  { key: 'pan', label: '水平' }, { key: 'pan_fine', label: '水平微调' },
  { key: 'tilt', label: '俯仰' }, { key: 'tilt_fine', label: '俯仰微调' },
  { key: 'speed', label: '云台速度' }, { key: 'dim', label: '总亮度' }, { key: 'pattern_dim', label: '图案光亮度' },
  { key: 'r', label: '红' }, { key: 'g', label: '绿' }, { key: 'b', label: '蓝' }, { key: 'w', label: '白' },
  { key: 'wheel', label: '色轮' }, { key: 'gobo', label: '图案盘' }, { key: 'strobe', label: '频闪' },
  { key: 'builtin_fx', label: '内置效果' }, { key: 'auto_mode', label: '自走 / 声控' }, { key: 'sound_sens', label: '声控灵敏度' },
  { key: 'reset', label: '复位' }, { key: 'other', label: '其他 / 不用' },
]
const channelLabel = key => CHANNEL_FUNCS.find(c => c.key === key)?.label || key
// 有这项能力，通道表里就得有这些通道
const CAP_CHANNELS = { move: ['pan', 'tilt'], rgbw: ['r', 'g', 'b', 'w'], gobo: ['gobo'], wheel: ['wheel'], strobe: ['strobe'] }

const LOCKED_KEY = 'mini18'
const MINI18 = {
  key: LOCKED_KEY, name: '迷你摇头灯 · 18 通道', kind: '摇头灯', channels: 18, pan: 540, tilt: 180, supported: true,
  caps: { move: true, rgbw: true, gobo: true, wheel: true, strobe: true },
  note: '现场两台演示灯；染色（RGBW）+ 图案（图案盘、色轮），水平 540°、俯仰 180°',
  chmap: ['pan', 'pan_fine', 'tilt', 'tilt_fine', 'speed', 'dim', 'pattern_dim', 'wheel', 'gobo', 'r', 'g', 'b', 'w', 'strobe', 'builtin_fx', 'auto_mode', 'sound_sens', 'reset'],
}
const SEED = [
  {
    key: 'beam', name: '光束摇头灯', kind: '摇头灯', channels: 16, pan: 540, tilt: 270, supported: false,
    caps: { move: true, rgbw: false, gobo: true, wheel: true, strobe: true },
    note: '只有图案光（色轮 + 图案盘），没有 RGBW 染色',
  },
  {
    key: 'wash', name: '染色摇头灯', kind: '摇头灯', channels: 14, pan: 540, tilt: 270, supported: false,
    caps: { move: true, rgbw: true, gobo: false, wheel: false, strobe: true },
    note: '只有 RGBW 染色，没有图案盘',
  },
  {
    key: 'par', name: 'LED 帕灯 RGBW', kind: '帕灯', channels: 8, pan: 0, tilt: 0, supported: false,
    caps: { move: false, rgbw: true, gobo: false, wheel: false, strobe: true },
    note: '固定安装不会转，只有 RGBW 染色',
  },
  {
    key: 'white', name: '白光面光灯', kind: '面光灯', channels: 2, pan: 0, tilt: 0, supported: false,
    caps: { move: false, rgbw: false, gobo: false, wheel: false, strobe: false },
    note: '只有白光和亮度',
  },
]

const STORE_KEY = 'fixture-library-v1'
// 通道表长度始终跟通道数对齐，没填的留空
const fitChmap = (chmap, n) => Array.from({ length: n }, (_, i) => chmap?.[i] || '')
function normalize(t) { return { ...t, supported: false, chmap: fitChmap(t.chmap, t.channels) } }
function load() {
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY)) } catch { /* 无存储也能用 */ }
  const list = Array.isArray(saved) ? saved.filter(t => t.key !== LOCKED_KEY) : SEED
  return [MINI18, ...list.map(normalize)]
}
export const FIXTURE_TYPES = reactive(load())
watch(FIXTURE_TYPES, () => {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(FIXTURE_TYPES.filter(t => t.key !== LOCKED_KEY))) } catch { /* 无存储也能用 */ }
}, { deep: true })

export const fixtureType = key => FIXTURE_TYPES.find(t => t.key === key) || FIXTURE_TYPES[0]
export const isLockedFixture = t => t.key === LOCKED_KEY

export function blankFixture() {
  return { key: '', name: '', kind: '摇头灯', channels: 16, pan: 540, tilt: 270, supported: false, note: '',
    caps: { move: true, rgbw: true, gobo: false, wheel: false, strobe: true }, chmap: fitChmap([], 16) }
}
export function cloneFixture(t) {
  return { ...JSON.parse(JSON.stringify(t)), key: '', name: t.name + ' 副本', supported: false }
}
export function saveFixture(draft) {
  const t = JSON.parse(JSON.stringify({ ...draft, chmap: fitChmap(draft.chmap, draft.channels), pan: draft.caps.move ? draft.pan : 0, tilt: draft.caps.move ? draft.tilt : 0 }))
  const i = FIXTURE_TYPES.findIndex(x => x.key === t.key)
  if (t.key && i >= 0) { FIXTURE_TYPES[i] = t; return t }
  t.key = 'fx' + Date.now().toString(36)
  FIXTURE_TYPES.push(t)
  return t
}
export function removeFixture(key) {
  const i = FIXTURE_TYPES.findIndex(t => t.key === key)
  if (i >= 0 && key !== LOCKED_KEY) FIXTURE_TYPES.splice(i, 1)
}
export { fitChmap }

// 通道表还差什么：没选功能的通道、功能重复的通道、能力要用但表里没有的通道。全空算「还没填」
export function chmapIssues(t) {
  const map = fitChmap(t.chmap, t.channels), out = []
  if (!map.some(Boolean)) return ['还没填通道表']
  const empty = map.flatMap((c, i) => c ? [] : ['CH' + (i + 1)])
  if (empty.length) out.push(empty.join('、') + ' 没选功能')
  const dup = [...new Set(map.filter((c, i) => c && c !== 'other' && map.indexOf(c) !== i))]
  if (dup.length) out.push(dup.map(channelLabel).join('、') + ' 重复了')
  const need = Object.entries(CAP_CHANNELS).flatMap(([cap, chs]) => t.caps[cap] ? chs : []).filter(c => !map.includes(c))
  if (need.length) out.push('按能力还缺：' + need.map(channelLabel).join('、'))
  return out
}
// 灯型状态：灯光台能不能驱动，是灯光台代码决定的，这里只如实显示
export function fixtureStatus(t) {
  if (t.supported) return { level: 'ok', text: '灯光台已支持' }
  return chmapIssues(t).length ? { level: 'warn', text: '待补通道表' } : { level: 'info', text: '通道表已填 · 灯光台待接入' }
}

export const CAP_LABELS = { move: '会转（云台）', rgbw: '染色 RGBW', gobo: '图案盘', wheel: '色轮', strobe: '频闪' }
// 节目里用到某种能力、这种灯没有时怎么办（灯光台按这个降级）
export const FALLBACKS = [
  { cap: 'move', text: '不会转的灯：运动改成几台灯之间的亮度追逐（按运动周期轮流亮）' },
  { cap: 'rgbw', text: '没有染色光：颜色交给色轮取最接近的一档；也没有色轮就只跟亮度' },
  { cap: 'gobo', text: '没有图案盘：「图案光」那一项跳过，只用染色光' },
  { cap: 'wheel', text: '没有色轮：图案光颜色按白色' },
  { cap: 'strobe', text: '不能频闪：频闪改成脉冲（一下猛亮、很快暗下去）' },
]
export const capLabelsOf = caps => Object.entries(caps).filter(([, v]) => v).map(([k]) => CAP_LABELS[k])
export const capsOf = key => capLabelsOf(fixtureType(key).caps)
export const fallbacksFor = caps => FALLBACKS.filter(f => !caps[f.cap]).map(f => f.text)

// 运动幅度：节目里只说小 / 中 / 大，这里定成角度（水平摆动的单边角度），灯光台按每种灯的行程换成 DMX
export const AMP_DEG = { small: 25, mid: 47, large: 74 }

// 接线：灯接在哪台转换器（IP）、第几路（Art-Net Universe，0 起）、灯上设的起始地址（1–512）。
// 自动排：同一路接满 512 通道就换下一路；默认一台灯一路（现场演示两台：OUT1 → 0 路、OUT2 → 1 路，地址都是 A001）。
export const DEFAULT_NODE = '2.0.0.100'
export function autoPatch(lights, { node = DEFAULT_NODE, perUniverse = false } = {}) {
  let universe = 0, address = 1
  lights.forEach((l, i) => {
    const ch = fixtureType(l.type).channels
    if (perUniverse) { universe = i; address = 1 } else if (address + ch - 1 > 512) { universe++; address = 1 }
    l.patch = { node: l.patch?.node || node, universe, address }
    if (!perUniverse) address += ch
  })
}
export function patchText(l) {
  const p = l.patch
  return p ? `${p.node} · 第 ${p.universe} 路 · A${String(p.address).padStart(3, '0')}` : '未接线'
}
// 同一台转换器同一路上通道重叠的灯（接线冲突）
export function patchClashes(lights) {
  const out = new Set()
  lights.forEach((a, i) => lights.forEach((b, j) => {
    if (j <= i || !a.patch || !b.patch || a.patch.node !== b.patch.node || a.patch.universe !== b.patch.universe) return
    const a1 = a.patch.address, a2 = a1 + fixtureType(a.type).channels - 1, b1 = b.patch.address, b2 = b1 + fixtureType(b.type).channels - 1
    if (a1 <= b2 && b1 <= a2) { out.add(a.id); out.add(b.id) }
  }))
  return out
}
