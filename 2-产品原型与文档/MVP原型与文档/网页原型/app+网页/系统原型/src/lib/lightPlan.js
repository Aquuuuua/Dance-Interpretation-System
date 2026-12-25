// 灯光「自动生成」（自动模式）：选一个风格 + 配色 + 热烈程度，按节目里音乐的段落（前奏/主歌/副歌/尾奏）
// 和队形变换点自动铺出一整条灯光轨。自由度收窄到"每段在风格给的几个效果里挑一个"，
// 生成的就是普通灯光段（lane/scene 跟手动模式同一套数据），想细调随时切到「手动」接着改。
// 每一段都带着它的依据（plan.why）：时间点从哪来、效果为什么这么选、颜色为什么是它，界面上原样写给用户看。
import { LIGHT_PRESETS, defaultScene, applyPreset, sceneSummary, effectName, SOUND_LIGHT, MOVES, LIGHT_SPEEDS, COLOR_FX, DIM_FX, PATTERN_MOTION } from './lightSim'

// 段落角色：从音乐库 sections 的名字认出来
export const ROLES = [
  { key: 'intro', label: '前奏', test: /前奏|intro/i },
  { key: 'verse', label: '主歌', test: /主歌|verse/i },
  { key: 'chorus', label: '副歌', test: /副歌|高潮|chorus|drop/i },
  { key: 'bridge', label: '间奏', test: /间奏|桥段|bridge/i },
  { key: 'outro', label: '尾奏', test: /尾奏|结尾|outro/i },
  // 没有音乐时按队形变换 / 换舞切出来的段：不是歌曲结构，不能叫主歌 / 副歌；效果交替取主歌、副歌两类，免得整首一个样
  { key: 'plain', label: '分段', test: /(?!)/ },
  // 按音乐内容听出来的几个时刻（见 musicAnalysis.js）：不靠名字认，分析时直接给 role
  { key: 'build', label: '蓄力', test: /(?!)/ },
  { key: 'drop', label: '爆发', test: /(?!)/ },
  { key: 'brk', label: '停顿', test: /(?!)/ },
  { key: 'silent', label: '静音', test: /(?!)/ },
]
const MOMENTS = new Set(['build', 'drop', 'brk', 'silent'])
export const roleOf = name => (ROLES.find(r => r.test.test(name || '')) || ROLES[1]).key
export const roleLabel = k => (ROLES.find(r => r.key === k) || ROLES[1]).label

// ---- 四个风格按舞台画面的表现方式区分，并各自提供经过搭配的专属配色。----
// 彼此在光线层次、运动轨迹、节奏响应、图案组织和色彩气质上拉开。
// 每个风格给每类段落 3 个「配方」，从"收着"到"放开"排；热烈程度决定默认取第几个，点某一段还能在这 3 个里换（再加熄灯）。
// 光的种类决定「动」有没有意义：染色光（6 颗 RGBW 混色）是散开、不聚焦的一片光，灯头摆动、画圈都看不出「扫射」，
// 所以纯染色光的段只做颜色和亮度的变化（呼吸、渐变、跳色、频闪…）；凡是带灯头运动的效果，必须开图案光（带图案的聚光，
// 看得见的那一束），配方没写 layer 的，生成时自动补成「染色 + 图案」，图案取风格自己的 motion。
// 配方 = 预设效果 + 可选的覆盖项：speed / amp / bright / beats / phase / layer / pattern / patColor / patMotion / patBright。
const R = (preset, extra = {}) => ({ preset, ...extra })
// 声控：S(亮度怎么跟拍, 颜色：keep 保持 / jump 跳色（每拍硬切）/ fade 呼吸换色（一拍内渐变到下一种）——都只在配色方案的颜色之间换)。写在风格的 sound 里，按段落取，
// 频闪只用在爆发段（已经在闪，不再叠声控）。「闪亮」（落拍一闪）是最常用的，主歌 / 副歌 / 间奏基本都用它；蓄力段用「蓄力」，爆发段用「双闪」，抒情的主歌间奏用「呼吸」。
// 前奏 / 尾奏 / 停顿多数不加（让音乐先铺开、收住），没音乐的段一律不加。
// 几台灯怎么配合（镜像 / 一致 / 单双 / 依次）不在这里定：那是现场按灯的分组设置的，灯光台用自己面板上的。
const S = (light, wash = 'keep') => ({ light, wash })
export const PLAN_TEMPLATES = [
  {
    // 慢、柔、暖：染色光呼吸、常亮；要动的段用柔和的圆形图案光缓慢小幅摆动；不闪不跳不变色；渐变很长（2.5 秒）；亮度偏低
    key: 'lyric', label: '暄和', desc: '柔光氤氲，铺就空间底色', traits: ['柔光铺陈', '呼吸渐变', '低速缓动', '长过渡'], swatch: ['#ffb703', '#f4a6a0', '#ffe8b8'], level: 1,
    sound: { verse: S('breathe', 'fade'), chorus: S('flash', 'fade'), bridge: S('breathe', 'fade'), build: S('build'), drop: S('flash', 'fade') },
    palette: 'warm', palettes: ['warm', 'amber', 'rosewarm', 'pastel', 'lavendergold', 'morningmist'], fade: 2.5, motion: { pattern: 1, patColor: 'white' },
    roles: {
      intro: [R('breathe', { speed: 'slow', bright: 50 }), R('breathefade', { speed: 'slow', bright: 60 }), R('steady', { bright: 60 })],
      verse: [R('steady', { bright: 60 }), R('breathe', { speed: 'slow', bright: 70 }), R('sweep', { speed: 'slow', amp: 'small', bright: 70 })],
      chorus: [R('swing', { speed: 'slow', amp: 'small', bright: 75 }), R('swing', { speed: 'slow', amp: 'mid', bright: 80 }), R('wave', { speed: 'slow', amp: 'mid', bright: 85 })],
      bridge: [R('breathe', { speed: 'slow', bright: 55 }), R('breathefade', { speed: 'slow', bright: 65 }), R('steady', { bright: 70 })],
      outro: [R('breathe', { speed: 'slow', bright: 45 }), R('breathe', { speed: 'slow', bright: 55 }), R('steady', { bright: 55 })],
    },
    // 开头是染色光呼吸、常亮；之后换成圆形图案光缓慢小幅地摆（不闪不跳）
    moments: { build: R('swing', { speed: 'slow', amp: 'mid', bright: 80 }), drop: R('wave', { speed: 'slow', amp: 'mid', bright: 90 }), brk: R('breathe', { speed: 'slow', bright: 40 }) },
    plain: [R('breathe', { speed: 'slow', bright: 55, lvl: 0 }), R('steady', { bright: 60, lvl: 0 }), R('sweep', { speed: 'slow', amp: 'small', bright: 70, lvl: 1 }), R('circle', { speed: 'slow', amp: 'small', bright: 75, lvl: 1 }), R('swing', { speed: 'slow', amp: 'mid', bright: 80, lvl: 2 }), R('wave', { speed: 'slow', amp: 'mid', bright: 85, lvl: 2 })],
  },
  {
    // 通透、有序：先铺清晰底光，再以定点、点头和适度扫动聚焦画面，保留呼吸与留白
    key: 'festival', label: '疏朗', desc: '光影通透，有序聚焦画面', traits: ['通透层次', '定点聚焦', '有序切换', '适度留白'], swatch: ['#ffffff', '#9bd1ff', '#8ed9c7'], level: 2,
    sound: { intro: S('volume'), verse: S('flash'), chorus: S('flash'), bridge: S('volume'), outro: S('volume'), build: S('build'), drop: S('flash') },
    palette: 'white', palettes: ['white', 'sky', 'mintair', 'icegold', 'clearprism', 'bluegreen'], fade: 0.8, motion: { pattern: 6, patColor: 'white' },
    roles: {
      intro: [R('steady', { bright: 60 }), R('breathe', { speed: 'slow', bright: 65 }), R('nod', { speed: 'slow', amp: 'small', layer: 'pattern', pattern: 6, patColor: 'white', bright: 70 })],
      verse: [R('steady', { bright: 70 }), R('nod', { speed: 'mid', amp: 'small', layer: 'pattern', pattern: 6, patColor: 'white', bright: 75 }), R('beatnod', { beats: 2, amp: 'small', layer: 'pattern', pattern: 6, patColor: 'white', bright: 80 })],
      chorus: [R('sweep', { speed: 'mid', amp: 'mid', layer: 'both', pattern: 6, patColor: 'white', bright: 85 }), R('figure8', { speed: 'mid', amp: 'mid', layer: 'pattern', pattern: 3, patColor: 'white', bright: 88 }), R('beatstep', { beats: 2, amp: 'mid', layer: 'both', pattern: 7, patColor: 'white', bright: 90 })],
      bridge: [R('steady', { bright: 55 }), R('nod', { speed: 'slow', amp: 'small', bright: 65 }), R('figure8', { speed: 'slow', amp: 'small', layer: 'pattern', pattern: 3, patColor: 'white', bright: 70 })],
      outro: [R('steady', { bright: 50 }), R('breathe', { speed: 'slow', bright: 55 }), R('nod', { speed: 'slow', amp: 'small', bright: 60 })],
    },
    moments: { build: R('beatstep', { beats: 2, amp: 'mid', bright: 85 }), drop: R('sweep', { speed: 'mid', amp: 'large', layer: 'both', pattern: 6, patColor: 'white', bright: 92 }), brk: R('steady', { bright: 40 }) },
    plain: [R('steady', { bright: 60, lvl: 0 }), R('breathe', { speed: 'slow', bright: 65, lvl: 0 }), R('nod', { speed: 'slow', amp: 'small', bright: 72, lvl: 1 }), R('sweep', { speed: 'mid', amp: 'mid', bright: 80, lvl: 2 }), R('figure8', { speed: 'mid', amp: 'mid', layer: 'pattern', pattern: 3, patColor: 'white', bright: 86, lvl: 2 }), R('beatstep', { beats: 2, amp: 'mid', layer: 'both', pattern: 7, patColor: 'white', bright: 90, lvl: 3 })],
  },
  {
    // 快、亮、冲：图案光大幅快速扫射，副歌上频闪，红橙黄；染色光铺底；渐变很短。运动用射线（图案 5）
    key: 'energetic', label: '炽盈', desc: '浓彩满场，情绪蒸腾迸发', traits: ['浓彩满场', '大幅扫射', '爆发频闪', '强声控'], swatch: ['#ff2d55', '#ff8a00', '#ffd60a'], level: 3,
    sound: { verse: S('flash'), chorus: S('flash', 'jump'), bridge: S('flash', 'fade'), build: S('build'), drop: S('double', 'jump') },
    palette: 'hot', palettes: ['hot', 'festive', 'magenta', 'carnival', 'candy', 'celebration'], fade: 0.3, motion: { pattern: 5, patColor: 'white' },
    roles: {
      intro: [R('sweep', { speed: 'slow', amp: 'mid', bright: 75 }), R('sweep', { speed: 'mid', amp: 'large', bright: 85 }), R('sweep', { speed: 'fast', amp: 'large', bright: 90 })],
      verse: [R('sweep', { speed: 'mid', amp: 'large' }), R('beatswing', { beats: 1, amp: 'large' }), R('beatstep', { beats: 1, amp: 'large' })],
      chorus: [R('party', { speed: 'mid', amp: 'large' }), R('sweep', { speed: 'fast', amp: 'large' }), R('beatcircle', { beats: 1, amp: 'large', bright: 100 })],
      bridge: [R('wave', { speed: 'mid', amp: 'large' }), R('disco', { speed: 'fast' }), R('beatparty', { beats: 1 })],
      outro: [R('breathe', { speed: 'mid', bright: 70 }), R('sweep', { speed: 'mid', amp: 'mid', bright: 75 }), R('sweep', { speed: 'mid', amp: 'large', bright: 85 })],
    },
    // 开头是不动的染色光（呼吸、跳色），之后加入图案光扫射，越来越快，最后频闪
    moments: { build: R('beatflash', { beats: 1, bright: 90 }), drop: R('lighthouse', { speed: 'fast', amp: 'large', bright: 100 }), brk: R('steady', { bright: 40 }) },
    plain: [R('breathe', { speed: 'mid', bright: 70, lvl: 0 }), R('jump', { speed: 'mid', bright: 85, lvl: 1 }), R('sweep', { speed: 'mid', amp: 'large', bright: 85, lvl: 1 }), R('party', { speed: 'mid', amp: 'large', bright: 95, lvl: 2 }), R('sweep', { speed: 'fast', amp: 'large', bright: 100, lvl: 3 }), R('disco', { speed: 'fast', bright: 100, lvl: 3 })],
  },
  {
    // 冷、准、机械：冷蓝青紫；逐格扫射、点头、8 字这类精确的运动；主要用图案光（线条、射线、六边形）；渐变是 0 的硬切
    key: 'tech', label: '驰曜', desc: '流光飞掠，特技光束造景', traits: ['流光飞掠', '光束交错', '特技图案', '快速切换'], swatch: ['#2f6bff', '#22d3ee', '#8b5cf6'], level: 2,
    sound: { verse: S('flash'), chorus: S('flash', 'jump'), bridge: S('flash'), build: S('build'), drop: S('double') },
    palette: 'cool', palettes: ['cool', 'laser', 'aurora', 'cyber', 'spectrum', 'violetlime'], fade: 0, motion: { pattern: 7, patColor: 'white' },
    roles: {
      intro: [R('breathe', { speed: 'slow', bright: 60 }), R('breathe', { speed: 'mid', bright: 70, layer: 'pattern', pattern: 6, patColor: 'white' }), R('nod', { speed: 'mid', layer: 'pattern', pattern: 7, patColor: 'white' })],
      verse: [R('nod', { speed: 'slow', amp: 'small' }), R('beatstep', { beats: 2, amp: 'mid', layer: 'pattern', pattern: 6, patColor: 'purple' }), R('beatnod', { beats: 2, amp: 'mid', layer: 'pattern', pattern: 3, patColor: 'white' })],
      chorus: [R('figure8', { speed: 'mid', amp: 'mid', layer: 'both', pattern: 5, patColor: 'white' }), R('sweep', { speed: 'fast', amp: 'large', layer: 'pattern', pattern: 5, patColor: 'white' }), R('beatstep', { beats: 1, amp: 'large', layer: 'both', pattern: 7, patMotion: 'shake', patColor: 'purple' })],
      bridge: [R('nod', { speed: 'slow' }), R('figure8', { speed: 'mid', layer: 'pattern', pattern: 3, patColor: 'green' }), R('beatnod', { beats: 2, layer: 'pattern', pattern: 6, patColor: 'white' })],
      outro: [R('breathe', { speed: 'slow', bright: 50 }), R('nod', { speed: 'slow', bright: 60 }), R('steady', { bright: 60, layer: 'pattern', pattern: 1, patColor: 'white' })],
    },
    // 从染色光慢呼吸开始，逐步换成图案光（线条 7 / 射线 5 / 十字 3，固定图案），最强时染色 + 图案一起开、图案抖动
    moments: { build: R('steady', { bright: 80, layer: 'pattern', pattern: 7, patColor: 'white' }), drop: R('lighthouse', { speed: 'fast', amp: 'large', layer: 'both', pattern: 5, patColor: 'white', bright: 100 }), brk: R('steady', { bright: 40, layer: 'pattern', pattern: 1, patColor: 'white' }) },
    plain: [R('breathe', { speed: 'slow', bright: 60, lvl: 0 }), R('steady', { bright: 65, layer: 'pattern', pattern: 6, patColor: 'white', lvl: 0 }), R('nod', { speed: 'mid', amp: 'mid', bright: 80, layer: 'pattern', pattern: 7, patColor: 'white', lvl: 1 }), R('figure8', { speed: 'mid', amp: 'mid', bright: 88, layer: 'pattern', pattern: 3, patColor: 'green', lvl: 2 }), R('figure8', { speed: 'mid', amp: 'mid', bright: 92, layer: 'both', pattern: 5, patColor: 'white', lvl: 2 }), R('sweep', { speed: 'fast', amp: 'large', bright: 100, layer: 'both', pattern: 5, patMotion: 'shake', patColor: 'white', lvl: 3 })],
  },
]

// 配色方案固定定义染色光的 RGB 色值和图案光的色轮档位；chorus / verse / calm 按段落角色取色——副歌用最亮眼的，主歌几种轮换，前奏尾奏用柔和的。
// 每个风格提供六套专属方案：既有统一色系，也有跨度更大的多彩 / 撞色方案；自动生成只在当前风格的方案内选择。
export const COLOR_NAMES = {
  '#ff2d55': '红', '#ff8a00': '橙', '#ffd60a': '黄', '#ffe8b8': '奶白', '#ffb703': '琥珀', '#f4a6a0': '柔粉', '#ffcf6b': '暖黄',
  '#ef476f': '玫红', '#06d6a0': '青绿', '#8b5cf6': '紫', '#ffffff': '白', '#2f6bff': '蓝', '#22d3ee': '青', '#cfe0ff': '浅蓝',
  '#ff9f1c': '橙金', '#ffd6a5': '杏色', '#fff1d6': '奶油', '#d8898b': '豆沙玫瑰', '#eabf8a': '暮金', '#f7e5d2': '暖白',
  '#edf7ff': '雾白', '#9bd1ff': '晴空蓝', '#dce7f2': '银蓝', '#e8fff8': '薄荷白', '#8ed9c7': '浅青绿', '#f7ffff': '冰白',
  '#ff2e93': '绯红', '#9b5de5': '亮紫', '#00e5ff': '电光青', '#3a86ff': '电光蓝', '#8338ec': '电光紫', '#00f5d4': '极光青', '#00bbf9': '极光蓝',
  '#cdb4db': '薰衣草紫', '#ffc8dd': '樱粉', '#a8dadc': '雾青', '#bde0fe': '柔蓝', '#b8f2e6': '薄荷绿', '#a7f432': '荧光绿',
}
export const PALETTES = [
  // 这些是给自动生成使用的固定方案：染色光用下列 RGB 色值，图案光只取 pattern 中的色轮档位。
  { key: 'warm', label: '蜜桃暖金', desc: '琥珀、柔粉、奶白，亲和柔和', colors: ['#ffb703', '#f4a6a0', '#ffe8b8'], chorus: '#f4a6a0', verse: ['#ffb703', '#ffcf6b'], calm: '#ffe8b8', pattern: ['yellow', 'rose', 'half2', 'white'] },
  { key: 'amber', label: '琥珀奶油', desc: '橙金、杏色与奶油白，温润柔亮', colors: ['#ff9f1c', '#ffd6a5', '#fff1d6'], chorus: '#ff9f1c', verse: ['#ffd6a5', '#ffcf6b'], calm: '#fff1d6', pattern: ['yellow', 'half2', 'white'] },
  { key: 'rosewarm', label: '玫瑰暮金', desc: '豆沙玫瑰、暮金与暖白，柔和雅致', colors: ['#d8898b', '#eabf8a', '#f7e5d2'], chorus: '#d8898b', verse: ['#eabf8a', '#f4a6a0'], calm: '#f7e5d2', pattern: ['rose', 'yellow', 'white'] },
  { key: 'pastel', label: '柔彩花园', desc: '柔粉、雾青、暖黄与柔蓝，柔和多彩', colors: ['#f4a6a0', '#a8dadc', '#ffcf6b', '#bde0fe'], chorus: '#f4a6a0', verse: ['#a8dadc', '#ffcf6b', '#bde0fe'], calm: '#fff1d6', pattern: ['rose', 'green', 'yellow', 'half6'] },
  { key: 'lavendergold', label: '薰衣草金', desc: '薰衣草紫、樱粉与暖金，温柔而有层次', colors: ['#cdb4db', '#ffc8dd', '#ffcf6b', '#ffffff'], chorus: '#cdb4db', verse: ['#ffc8dd', '#ffcf6b'], calm: '#ffffff', pattern: ['purple', 'rose', 'yellow', 'white'] },
  { key: 'morningmist', label: '晨雾青桃', desc: '雾青、蜜桃与奶白，清新舒缓', colors: ['#a8dadc', '#ffd6a5', '#f4a6a0', '#fff1d6'], chorus: '#f4a6a0', verse: ['#a8dadc', '#ffd6a5'], calm: '#fff1d6', pattern: ['green', 'half2', 'rose', 'white'] },

  { key: 'white', label: '月白极简', desc: '白光与浅蓝为主，干净克制', colors: ['#ffffff', '#cfe0ff'], chorus: '#ffffff', verse: ['#ffffff'], calm: '#cfe0ff', pattern: ['white', 'half5', 'half6'] },
  { key: 'sky', label: '晴空银蓝', desc: '雾白、晴空蓝与银蓝，明净通透', colors: ['#edf7ff', '#9bd1ff', '#dce7f2'], chorus: '#9bd1ff', verse: ['#edf7ff', '#dce7f2'], calm: '#ffffff', pattern: ['white', 'half5', 'half6'] },
  { key: 'mintair', label: '薄荷青白', desc: '薄荷白、浅青绿与冰白，清爽轻盈', colors: ['#e8fff8', '#8ed9c7', '#f7ffff'], chorus: '#8ed9c7', verse: ['#e8fff8', '#f7ffff'], calm: '#ffffff', pattern: ['white', 'green', 'half6'] },
  { key: 'icegold', label: '冰蓝微金', desc: '冰白、晴空蓝与暖金，冷暖通透', colors: ['#ffffff', '#9bd1ff', '#ffcf6b'], chorus: '#9bd1ff', verse: ['#ffffff', '#ffcf6b'], calm: '#edf7ff', pattern: ['white', 'half6', 'yellow'] },
  { key: 'clearprism', label: '清透棱镜', desc: '白、青、紫与金黄，跨度鲜明但保持清透', colors: ['#ffffff', '#22d3ee', '#8b5cf6', '#ffd60a'], chorus: '#22d3ee', verse: ['#ffffff', '#8b5cf6', '#ffd60a'], calm: '#edf7ff', pattern: ['white', 'green', 'purple', 'yellow'] },
  { key: 'bluegreen', label: '蓝绿留白', desc: '雾白、电光蓝与青绿，清晰有序', colors: ['#edf7ff', '#2f6bff', '#06d6a0'], chorus: '#2f6bff', verse: ['#edf7ff', '#06d6a0'], calm: '#ffffff', pattern: ['white', 'purple', 'green'] },

  { key: 'hot', label: '炽焰日落', desc: '红橙黄，舞台冲击力强', colors: ['#ff2d55', '#ff8a00', '#ffd60a', '#ffffff'], chorus: '#ff2d55', verse: ['#ff8a00', '#ffd60a'], calm: '#ffe8b8', pattern: ['red', 'yellow', 'half1', 'rose'] },
  { key: 'festive', label: '霓虹盛彩', desc: '玫红、金黄、青绿与紫，高饱和多彩', colors: ['#ef476f', '#ffb703', '#06d6a0', '#8b5cf6'], chorus: '#ef476f', verse: ['#ffb703', '#06d6a0', '#8b5cf6'], calm: '#ffffff', pattern: ['rose', 'yellow', 'green', 'purple', 'half3'] },
  { key: 'magenta', label: '绯紫鎏金', desc: '绯红、亮紫、橙金与金黄，浓烈华丽', colors: ['#ff2e93', '#9b5de5', '#ff8a00', '#ffd60a'], chorus: '#ff2e93', verse: ['#9b5de5', '#ff8a00', '#ffd60a'], calm: '#ffffff', pattern: ['rose', 'purple', 'yellow', 'half3'] },
  { key: 'carnival', label: '嘉年华全彩', desc: '红、橙、黄、绿、蓝、紫全跨度多彩', colors: ['#ff2d55', '#ff8a00', '#ffd60a', '#06d6a0', '#2f6bff', '#8b5cf6'], chorus: '#ff2d55', verse: ['#ff8a00', '#ffd60a', '#06d6a0', '#2f6bff', '#8b5cf6'], calm: '#ffffff', pattern: ['red', 'yellow', 'green', 'purple', 'rose', 'white'] },
  { key: 'candy', label: '糖果撞色', desc: '绯红、电光青、金黄与亮紫，高反差撞色', colors: ['#ff2e93', '#00e5ff', '#ffd60a', '#9b5de5'], chorus: '#ff2e93', verse: ['#00e5ff', '#ffd60a', '#9b5de5'], calm: '#ffffff', pattern: ['rose', 'green', 'yellow', 'purple'] },
  { key: 'celebration', label: '庆典盛放', desc: '红、金、玫红、青绿与白，舞台感饱满', colors: ['#ff2d55', '#ffd60a', '#ef476f', '#06d6a0', '#ffffff'], chorus: '#ff2d55', verse: ['#ffd60a', '#ef476f', '#06d6a0'], calm: '#ffffff', pattern: ['red', 'yellow', 'rose', 'green', 'white'] },

  { key: 'cool', label: '海洋冷光', desc: '蓝青紫白，具有空间感', colors: ['#2f6bff', '#22d3ee', '#8b5cf6', '#ffffff'], chorus: '#22d3ee', verse: ['#2f6bff', '#8b5cf6'], calm: '#cfe0ff', pattern: ['white', 'purple', 'half4', 'half6'] },
  { key: 'laser', label: '电蓝霓紫', desc: '电光青、蓝、紫与白，光束感鲜明', colors: ['#00e5ff', '#3a86ff', '#8338ec', '#ffffff'], chorus: '#00e5ff', verse: ['#3a86ff', '#8338ec'], calm: '#cfe0ff', pattern: ['white', 'purple', 'half4', 'half6'] },
  { key: 'aurora', label: '极光冷焰', desc: '极光青、蓝、亮紫与白，流光层次丰富', colors: ['#00f5d4', '#00bbf9', '#9b5de5', '#ffffff'], chorus: '#00f5d4', verse: ['#00bbf9', '#9b5de5'], calm: '#e8fff8', pattern: ['white', 'green', 'purple', 'half4'] },
  { key: 'cyber', label: '赛博撞色', desc: '电光青、绯红、电光蓝与紫，冷暖对撞', colors: ['#00e5ff', '#ff2e93', '#3a86ff', '#8338ec'], chorus: '#00e5ff', verse: ['#ff2e93', '#3a86ff', '#8338ec'], calm: '#cfe0ff', pattern: ['green', 'rose', 'purple', 'white'] },
  { key: 'spectrum', label: '激光光谱', desc: '蓝、青、绿、黄与绯红，多彩激光感', colors: ['#2f6bff', '#22d3ee', '#06d6a0', '#ffd60a', '#ff2e93'], chorus: '#22d3ee', verse: ['#2f6bff', '#06d6a0', '#ffd60a', '#ff2e93'], calm: '#ffffff', pattern: ['purple', 'green', 'yellow', 'rose', 'white'] },
  { key: 'violetlime', label: '紫青荧光', desc: '电光紫、荧光绿、青与白，锐利高反差', colors: ['#8338ec', '#a7f432', '#00e5ff', '#ffffff'], chorus: '#a7f432', verse: ['#8338ec', '#00e5ff'], calm: '#ffffff', pattern: ['purple', 'green', 'white', 'half4'] },
]
// 只保留两个对比明确的档位：收着使用较低亮度/较小幅度，热烈使用更强的效果。
// 这里沿用 0 / 2 作为 key，让生成逻辑直接落到两端，不再出现“适中”这个中间态。
export const ENERGIES = [{ key: 0, label: '收着' }, { key: 2, label: '热烈' }]
const colorName = hex => COLOR_NAMES[hex] || hex
const WHEEL_NAMES = { white: '白', red: '红', yellow: '黄', purple: '紫', green: '绿', rose: '玫红', half1: '半色1', half2: '半色2', half3: '半色3', half4: '半色4', half5: '半色5', half6: '半色6', auto: '自动跳色' }
// 一个词说清这段是什么颜色：固定色给色名，会变色的效果说"变色"，图案光说色轮上的颜色
export function colorLabel(scene) {
  const wash = scene.colorFx !== 'fixed' ? '变色' : colorName(scene.color)
  const pat = '图案光' + (WHEEL_NAMES[scene.patColor] || '白')
  return scene.layer === 'pattern' ? pat : scene.layer === 'both' ? wash + ' + ' + pat : wash
}
// 一段灯光拆成固定四项：运动方式 + 染色光 + 图案光 + 声控，没有的写「关」占位，方便逐段对比
const labOf = (list, key) => (list.find(x => x.key === key) || list[0]).label
export function sceneParts(sc) {
  if (sc.preset === 'blackout' || sc.bright === 0) return { move: '熄灯', wash: '关', pat: '关', sound: '关' }
  const beat = sc.rhythm === 'beat'
  const unit = { sweep: '一来回', nod: '一来回', step: '一来回', circle: '一圈', figure8: '一个 8 字', random: '换一次位' }[sc.move] || '一个周期'
  const move = sc.move === 'none' ? '不动' : labOf(MOVES, sc.move) + (beat ? (sc.beats > 1 ? ` · 每 ${sc.beats} 拍一动` : ' · 每拍一动') : sc.cycleBeats ? ` · ${sc.cycleBeats} 拍${unit}` : ' · ' + labOf(LIGHT_SPEEDS, sc.speed) + '速')
  // 亮度效果（呼吸 / 频闪 / 脉冲）是整灯的：开着染色光就写在染色光后面，只开图案光就写在图案光后面
  const washOn = (sc.layer || 'wash') !== 'pattern', dimFx = !beat && sc.dim !== 'steady' ? labOf(DIM_FX, sc.dim) : ''
  const wash = !washOn ? '关' : [sc.colorFx !== 'fixed' && sc.colors?.length ? `${sc.colorFx === 'jump' ? '跳色' : '渐变'}（${sc.colors.length} 色）` : sc.colorFx !== 'fixed' ? labOf(COLOR_FX, sc.colorFx) : colorName(sc.color), dimFx].filter(Boolean).join(' · ')
  const pat = sc.layer === 'pattern' || sc.layer === 'both'
    ? [`图案 ${sc.pattern || 1}`, WHEEL_NAMES[sc.patColor] || '白', sc.patMotion && sc.patMotion !== 'still' ? labOf(PATTERN_MOTION, sc.patMotion) : '', washOn ? '' : dimFx].filter(Boolean).join(' · ')
    : '关'
  // 跟拍类效果自带的声控，用和风格声控一样的叫法
  const sound = beat ? `${SOUND_LIGHT[sc.beatDim] || (sc.beatDim === 'steady' ? '常亮' : '闪亮')}（效果自带）`
    : sc.sound ? `${SOUND_LIGHT[sc.sound.light] || '闪亮'}${sc.sound.wash === 'jump' || sc.sound.wash === 'fade' ? ` · ${sc.sound.wash === 'jump' ? '跳色' : '呼吸换色'}（${(sc.colors || []).length || 7} 色）` : ''}` : '关'
  return { move, wash, pat, sound }
}
const ROLE_REASON = { intro: '开场先铺底', verse: '主歌平稳推进', chorus: '高潮，全场最亮', bridge: '间奏换个口味', outro: '收尾，照前排、调暗' }
const MOMENT_REASON = { build: '音乐一路往上推，每拍闪一下，把劲蓄起来', drop: '音乐在这里炸开：硬切、满场跳', brk: '音乐突然空了一下，灯跟着收', silent: '没声音，熄灯' }
// 按内容挑的段：说清楚是音乐的什么特点让它这样
const contentReason = s => (s.I >= 0.7 ? '这几小节很响，放开' : s.I <= 0.3 ? '音乐收着，灯也收着' : '音乐不轻不重') + '；' + (s.P >= 0.45 ? '鼓点密，跟着拍子走' : '鼓点稀，平滑地动')

// 声控（跟随音乐节拍）的效果：没有音乐的时间段用不上
const isBeatPreset = k => LIGHT_PRESETS.find(p => p.key === k)?.set?.rhythm === 'beat'
export const presetLabel = k => (LIGHT_PRESETS.find(p => p.key === k) || { label: k }).label
export function defaultPlan() {
  // overrides：某一段换成了风格里的哪个效果；tweaks：某一段细调过的完整场景（颜色 / 亮度 / 照向…）；times：某一段拖过的起止时间。
  // 三者的键都是「角色:第几次出现」，重新生成时按键对回去，所以你调过的会保留。
  return { mode: 'pro', template: 'energetic', palette: 'hot', energy: 0, overrides: {}, tweaks: {}, times: {} }
}
// 旧数据里的风格（比如已经去掉的「简洁稳妥」）找不到时，退回第一个
export function planTemplate(key) { return PLAN_TEMPLATES.find(t => t.key === key) || PLAN_TEMPLATES.find(t => t.key === 'energetic') }

// 「分段」（没有音乐角色）：用风格自带的 plain 组——都是不依赖音乐的效果，5～6 个，按 lvl（0 稳 → 3 最强）从弱到强排。
// 声控（跟拍）效果在没有音乐时用不上，所以不从主歌 / 副歌里拿，免得可选的太少、只能来回交替。
const plainPool = tpl => (tpl.plain && tpl.plain.length ? tpl.plain : [R('steady', { lvl: 0 }), R('sweep', { lvl: 1 }), R('party', { lvl: 2 })])
const momentRecipe = (tpl, role) => (role === 'silent' ? R('blackout') : tpl.moments?.[role] || R(role === 'drop' ? 'lighthouse' : role === 'build' ? 'beatflash' : 'steady'))
// 时刻段：可选的是它自己的配方 + 主歌、副歌的配方
const recipesOf = (tpl, role) => (role === 'plain' ? plainPool(tpl) : MOMENTS.has(role) ? [momentRecipe(tpl, role), ...tpl.roles.verse, ...tpl.roles.chorus] : (tpl.roles[role] || tpl.roles.verse))
// 按内容挑配方：越响挑越靠后（越热烈）的；鼓点密优先跟拍类（声控）效果，稀就用平滑运动；热烈程度整体往上 / 往下推半档
function pickByContent(pool, I, P, energy) {
  const want = Math.max(0, Math.min(pool.length - 1, I * (pool.length - 1) + (energy === 2 ? 0.5 : -0.5))), beaty = P >= 0.45
  let best = pool[0], score = 1e9
  pool.forEach((r, i) => { const sc = Math.abs(i - want) + (isBeatPreset(r.preset) !== beaty ? 0.9 : 0); if (sc < score) { score = sc; best = r } })
  return best
}
// 沿 lo..hi 来回走（0,1,2,3,2,1,0,1…）：相邻两段一定不同，整首会用到好几种，强度有起有落
const pingPong = (k, lo, hi) => { const span = hi - lo; if (span <= 0) return lo; const m = k % (2 * span); return lo + (m <= span ? m : 2 * span - m) }
// 某一段可以换成哪些效果（风格给的几个，去重 + 熄灯）
// 风格给这类段落的几个效果在前，再补几个常用的运动 / 变光效果当备选，最后是熄灯
// 跟拍类效果在自动生成里会换成同轨迹的平滑运动（跟不跟拍在「运动节奏」里选），备选里按换完的效果列，免得重复
const SMOOTH_TWIN = { beatswing: 'sweep', beatstep: 'sweep', beatnod: 'nod', beatcircle: 'circle', beatfigure8: 'figure8', beatparty: 'random', beatflash: 'steady' }
export const smoothKey = k => SMOOTH_TWIN[k] || k
// 运动节奏的备选：连续地走（几拍走完一圈 / 一个来回），或跟拍一格一格地动（几拍动一次）。
// 默认按速度取连续的（舒缓 / 中速用 8 拍，快速用 4 拍）；点某一段可以换，记在 plan.motion[段的键] 里。
export const MOTION_CHOICES = [
  { key: 'c8', label: '连续 · 8 拍一周期', desc: '一个八拍转完一圈 / 划一个来回' },
  { key: 'c4', label: '连续 · 4 拍一周期', desc: '一小节一圈，副歌、快歌' }, { key: 'b4', label: '跟拍 · 每 4 拍动一次', desc: '每小节换一个位置' },
  { key: 'b2', label: '跟拍 · 每 2 拍动一次', desc: '每两拍换一个位置，偏燥' },
  { key: 'b1', label: '跟拍 · 每 1 拍动一次', desc: '每拍换一个位置，节奏最强' },
]
const BEAT_DIM_OF = { flash: 'flash', trail: 'trail', breathe: 'breathe', accent: 'accent', alternate: 'alternate' }

// 段落太碎（< 3 秒）就并进前一段；没有音乐段落时按队形变换点 / 换舞时刻切成「第 N 段」，不冒充前奏 / 主歌 / 副歌。
export function tidySections(list, total, formationTimes = []) {
  let out = list.filter(s => s.to - s.from > 0.2).sort((a, b) => a.from - b.from)
  if (!out.length) {
    const cuts = [0, ...formationTimes.filter(t => t > 1 && t < total - 1), total].sort((a, b) => a - b)
    out = cuts.slice(0, -1).map((t, i) => ({ from: t, to: cuts[i + 1], name: '', role: 'plain', fx: i % 2 ? 'chorus' : 'verse' }))
  }
  const merged = []
  out.forEach(s => {
    const last = merged[merged.length - 1]
    // 按内容听出来的时刻（停顿、爆发）本来就短，1 秒以上就留着
    if (last && s.to - s.from < (s.moment ? 1 : 3)) last.to = Math.max(last.to, s.to)
    else merged.push({ ...s, role: s.role || roleOf(s.name) })
  })
  // 开头如果是个不到 3 秒的碎片，并进后面那一段，免得冒出一个孤零零的 2 秒小段
  if (merged.length > 1 && merged[0].to - merged[0].from < 3 && !merged[0].moment) { merged[1].from = merged[0].from; merged.shift() }
  return merged
}

// 没有名字的「分段」按时间顺序编号「第 N 段」。分段的时间点只来自真实依据（音乐段落 / 队形变换 / 机器人换舞），
// 这里不按时长硬切——没有依据就不分。
function numberPlain(sections) {
  const out = sections.map(s => ({ ...s }))
  let num = 0
  out.forEach(s => { if (s.role === 'plain' && !s.name) s.name = '第 ' + (++num) + ' 段' })
  return out
}

const OVERRIDE_KEYS = ['speed', 'amp', 'beats', 'phase', 'layer', 'pattern', 'patColor', 'patMotion', 'patBright']
// 按风格生成灯光段：每个段落一段「全部灯」，自动生成只用这一条灯光轨；要分灯组叠加，切到手动模式再加。
// 用户给某一段换的效果记在 plan.overrides 里，键是「角色:第几次出现」（比如 chorus:1），音乐改了段落数也不会错位。
export function generateCues(plan, sections, lanes = ['all']) {
  const tpl = planTemplate(plan.template)
  const pal = PALETTES.find(p => p.key === plan.palette) || PALETTES[0]
  // 兼容旧数据里的 1（原“适中”）：统一归到“收着”；新界面只有 0 / 2 两档。
  const energy = Number(plan.energy) === 2 ? 2 : 0
  // 按内容分的段先挑好配方，前后配方一样、名字一样的合成一段（一句一句都一样就不来回切）
  const list = []
  numberPlain(sections).forEach(s => {
    const auto = s.I !== undefined && !MOMENTS.has(s.role) ? pickByContent(recipesOf(tpl, s.role), s.I, s.P, energy) : null
    const last = list[list.length - 1]
    if (auto && last?.auto === auto && last.name === s.name) {
      last.I = (last.I * (last.to - last.from) + s.I * (s.to - s.from)) / (s.to - last.from)
      last.P = (last.P * (last.to - last.from) + s.P * (s.to - s.from)) / (s.to - last.from)
      last.to = s.to
    } else list.push({ ...s, auto })
  })
  const occ = {}
  let verseN = 0, prevLvl = null
  const cues = list.map((s, i) => {
    const okey = s.role + ':' + (occ[s.role] = (occ[s.role] ?? -1) + 1)
    // 「分段」没有音乐角色可参考：相邻的段交替取主歌 / 副歌两类效果，免得每段一个样；其余按角色
    const pool = recipesOf(tpl, s.role)
    const ovKey = plan.overrides?.[okey] ?? plan.overrides?.[i]
    // 分段：沿风格的 plain 组从弱到强来回走；热烈程度「收着」去掉最强的一档、「热烈」去掉最弱的一档
    const plainIdx = s.role === 'plain' ? pingPong(occ.plain, energy === 2 ? 1 : 0, energy === 0 ? pool.length - 2 : pool.length - 1) : -1
    const rec = ovKey ? (pool.find(x => x.preset === ovKey) || R(ovKey)) : s.auto ? s.auto : MOMENTS.has(s.role) ? pool[0] : s.role === 'plain' ? pool[plainIdx] : pool[Math.min(pool.length - 1, energy)]
    // r：这一段在颜色 / 亮度上当主歌还是副歌对待。分段按这一段的强度来：强的当副歌（最亮眼）、弱的当主歌
    const lvl = rec.lvl ?? 1
    const r = s.role === 'plain' ? (lvl >= 2 ? 'chorus' : 'verse') : s.role === 'drop' ? 'chorus' : s.role === 'brk' || s.role === 'silent' ? 'intro' : s.role === 'build' ? 'verse' : s.role
    const key = rec.preset
    const scene = defaultScene()
    applyPreset(scene, key)
    OVERRIDE_KEYS.forEach(k => { if (rec[k] !== undefined) scene[k] = rec[k] })
    // 运动不跟拍：跟拍类效果（每拍一动太碎）换成同样轨迹的平滑运动，副歌 / 爆发中速、其余慢速；
    // 拍子交给声控去管亮度和换色（下面按风格加）。原来每拍换色的改回固定色，换不换色由声控决定。
    if (scene.rhythm === 'beat') {
      scene.rhythm = 'time'; scene.preset = ''; scene.dim = 'steady'
      scene.speed = rec.speed || (['chorus', 'drop'].includes(s.role) ? 'mid' : 'slow')
      if (scene.move === 'step') scene.move = 'sweep'
      if (scene.colorFx === 'jump') scene.colorFx = 'fixed'
    }
    // 运动按音乐的拍子走成连续的周期：舒缓 / 中速 8 拍、快速 4 拍走完一圈 / 一个来回（一段从第一拍开始，周期首尾接在小节上）；
    // 灯光台按 scene.cycle 秒连续地走，不是一拍一跳。没有音乐（没有 BPM）的段仍按慢 / 中 / 快的秒数。
    const mv = plan.motion?.[okey]
    if (scene.move !== 'none' && s.bpm > 0 && mv?.[0] === 'b') {
      // 选了跟拍：灯头每 N 拍跳一个位置，亮度跟拍的方式沿用风格这类段落的声控
      scene.rhythm = 'beat'; scene.beats = +mv.slice(1) || 4
      scene.beatDim = BEAT_DIM_OF[tpl.sound?.[s.role]?.light] || 'flash'
    } else if (scene.move !== 'none' && s.bpm > 0) {
      const beats = mv?.[0] === 'c' ? Math.min(8, +mv.slice(1) || 8) : { slow: 8, mid: 8, fast: 4 }[scene.speed] || 8
      scene.cycleBeats = beats; scene.cycle = +(beats * 60 / s.bpm).toFixed(3)
    }
    // 灯头在动、却只开了染色光：补开图案光，不然这一段看不出「动」
    if (scene.move !== 'none' && (scene.layer || 'wash') === 'wash') { const m = tpl.motion || {}; scene.layer = 'both'; scene.pattern = m.pattern ?? 1; scene.patColor = m.patColor ?? 'white' }
    if (rec.amp === undefined) scene.amp = ['small', 'mid', 'large'][energy]
    // 颜色：按固定方案给染色光取 RGB；图案光只取该方案指定的色轮档位（单色 / 半色）。
    if (r === 'chorus') scene.color = pal.chorus
    else if (r === 'intro' || r === 'outro') scene.color = pal.calm
    else scene.color = pal.verse[verseN++ % pal.verse.length]
    if (scene.layer !== 'wash' && pal.pattern?.length) scene.patColor = pal.pattern[i % pal.pattern.length]
    if (s.role === 'outro') scene.target = 'front'
    // 频闪只留给爆发段：别的段（包括手动换成带频闪的效果）去掉频闪，扫射频闪变回普通扫射
    if (scene.dim === 'strobe' && s.role !== 'drop') { scene.dim = 'steady'; scene.preset = '' }
    // 变色和配色方案对齐：跳色只在方案里的颜色之间换（灯光台按 scene.colors 跳）；方案不到 3 种颜色时不跳色、不渐变，
    // 两种颜色来回切看着像故障，也不符合「白光为主」这类方案的意思
    const palColors = pal.colors || []
    if (scene.colorFx !== 'fixed' && palColors.length < 3) { scene.colorFx = 'fixed'; scene.preset = '' }
    if (scene.colorFx !== 'fixed') scene.colors = [...palColors] // 跳色、渐变都只在配色里的颜色之间走
    // 声控按风格融进这一段：收着只在副歌、蓄力、爆发上加，热烈时风格写了的段都加；跟拍类效果本身就是声控，熄灯、频闪段不加
    const snd = tpl.sound?.[s.role]
    if (snd && key !== 'blackout' && scene.rhythm !== 'beat' && scene.dim !== 'strobe' && (energy === 2 || ['chorus', 'build', 'drop'].includes(s.role))) {
      const sound = { ...snd }
      // 跟拍换色只在：染色光开着、这段本身不在变色、配色至少 3 种颜色时才有意义；否则只跟亮度
      // 跟拍换色只给本身就有多种颜色的效果（让它的换色踩着拍子）；单色效果、只开图案光、配色不到 2 种都不换
      if (sound.wash !== 'keep' && ((scene.layer || 'wash') === 'pattern' || scene.colorFx === 'fixed' || palColors.length < 2)) sound.wash = 'keep'
      // 跳色还是渐变由效果卡片定（彩虹渐变 → 渐变，其余 → 跳色），声控只让它踩着拍子换
      if (sound.wash !== 'keep') { sound.wash = scene.colorFx === 'rainbow' ? 'fade' : 'jump'; scene.colors = [...palColors] }
      // 声控接管亮度：按时间的呼吸 / 脉冲去掉，免得两种明暗节奏叠在一起打架
      if (scene.dim === 'breathe' || scene.dim === 'pulse') { scene.dim = 'steady'; scene.preset = '' }
      scene.sound = sound
    }
    if (key === 'blackout') scene.bright = 0
    else scene.bright = (rec.bright ?? (r === 'chorus' ? 100 : r === 'intro' || r === 'outro' ? 70 : 85)) - (energy === 0 ? 15 : 0)
    // 按内容分的段：亮度再跟着这几小节的响度走
    if (s.I !== undefined && key !== 'blackout') scene.bright = Math.round(scene.bright * (0.8 + 0.2 * s.I))
    const base = s.name || roleLabel(s.role)
    // 依据写给用户看：一句"为什么这段这样"，不讲算法
    let reason
    if (ovKey) reason = '你换的'
    else if (s.role === 'plain') reason = prevLvl == null ? '开场先稳一点' : lvl > prevLvl ? '比上一段更强一点' : lvl < prevLvl ? '回落，稳一点' : '和上一段换个花样'
    else if (MOMENTS.has(s.role)) reason = MOMENT_REASON[s.role]
    else if (s.I !== undefined) reason = contentReason(s)
    else reason = ROLE_REASON[s.role]
    if (s.role === 'plain') prevLvl = lvl
    return {
      t: s.from, dur: Math.max(0.5, s.to - s.from), lane: 'all', name: effectName(scene), fade: s.role === 'drop' || s.role === 'silent' ? 0 : tpl.fade, note: '', scene,
      _mine: !!(ovKey || mv), _P: s.P, _bpm: s.bpm,
      plan: { section: i, label: base, role: s.role, okey, preset: smoothKey(key), motion: scene.move === 'none' || !(s.bpm > 0) ? '' : mv || (scene.cycleBeats ? 'c' + scene.cycleBeats : ''), why: { span: s.why || '', reason, color: colorLabel(scene), sound: scene.sound ? `声控：${SOUND_LIGHT[scene.sound.light]}跟拍${scene.sound.wash === 'jump' ? ' · 在配色里跳色' : scene.sound.wash === 'fade' ? ' · 在配色里呼吸换色' : ''}` : scene.rhythm === 'beat' ? '声控：效果自带跟拍' : '' } },
    }
  })
  // 相邻两段要有变化（你手动选过效果 / 运动节奏的段不动）：
  //   运动方式一样就换一种轨迹；剧烈程度（几拍一周期 + 幅度）一样就把周期挪一档；
  //   跟拍运动少用：只在鼓点很密的副歌偶尔用一次，每 4 拍动一次，至少隔两段才再用。
  const MOVE_ALT = ['sweep', 'circle', 'figure8', 'nod']
  const level = sc => `${sc.cycleBeats || sc.beats || sc.speed}|${sc.amp}`
  let prev = null, sinceBeat = 9
  cues.forEach((c, i) => {
    const sc = c.scene
    // 连着两段都不动：后一段加一点慢速小幅的摆动（8 拍一来回），只开染色光的补开图案光才看得出动
    if (sc.move === 'none' && sc.bright > 0 && !c._mine && prev && prev.move === 'none' && prev.bright > 0) {
      sc.move = 'sweep'; sc.amp = 'small'; sc.speed = 'slow'
      if ((sc.layer || 'wash') === 'wash') { const m = tpl.motion || {}; sc.layer = 'both'; sc.pattern = m.pattern ?? 1; sc.patColor = m.patColor ?? 'white' }
      if (c._bpm > 0) { sc.cycleBeats = 8; sc.cycle = +(8 * 60 / c._bpm).toFixed(3); c.plan.motion = 'c8' }
      sc.preset = ''; c.plan.preset = ''; c.name = effectName(sc)
    }
    const moving = sc.move !== 'none' && sc.bright > 0
    if (moving && !c._mine) {
      let changed = false
      if (prev && prev.move === sc.move) {
        const from = MOVE_ALT.indexOf(sc.move)
        sc.move = [1, 2, 3, 4].map(k => MOVE_ALT[(from + k + MOVE_ALT.length) % MOVE_ALT.length]).find(m => m !== prev.move)
        changed = true
        // 换了运动方式，卡片跟着换：纯运动的卡换成同名的那张（左右摆 → 画圈），组合卡对不上就算自定义
        const pr = LIGHT_PRESETS.find(x => x.key === sc.preset)
        sc.preset = pr?.type === 'move' ? sc.move : ''; c.plan.preset = sc.preset
      }
      if (prev && level(prev) === level(sc)) {
        if (sc.cycleBeats) {
          const nb = sc.cycleBeats === 8 ? 4 : 8
          sc.cycle = +(sc.cycle * nb / sc.cycleBeats).toFixed(3); sc.cycleBeats = nb
        } else sc.speed = sc.speed === 'mid' ? 'slow' : 'mid'
        changed = true
      }
      if (tpl.key !== 'lyric' && sc.cycleBeats && c.plan.role === 'chorus' && c._P >= 0.6 && sinceBeat >= 2 && c._bpm > 0 && prev?.rhythm !== 'beat') {
        sc.rhythm = 'beat'; sc.beats = 4; sc.beatDim = sc.sound ? ({ flash: 'flash', trail: 'trail', breathe: 'breathe', accent: 'accent', alternate: 'alternate' }[sc.sound.light] || 'flash') : 'flash'
        delete sc.sound; delete sc.cycle; delete sc.cycleBeats
        c.plan.motion = 'b4'; c.plan.why.sound = '声控：效果自带跟拍'; changed = true
      } else if (changed && sc.cycleBeats) c.plan.motion = 'c' + sc.cycleBeats
      // 只改了节奏 / 速度，效果（卡片）没变，名字照旧跟效果走
      if (changed) c.name = effectName(sc)
    }
    sinceBeat = sc.rhythm === 'beat' ? 0 : sinceBeat + 1
    prev = sc
    if (c._bpm > 0) c.plan.bpm = c._bpm
    delete c._mine; delete c._P; delete c._bpm
  })
  // 轨道上加了灯组泳道（顶部 / 落地）：在「全部灯」的基础上给这组灯配一层对比，只铺在有劲的段落；
  // 安静的段（前奏、尾奏、蓄力、停顿、低强度的分段）留空，空着就沿用「全部灯」的效果。
  const extra = lanes.filter(l => l === 'hang' || l === 'floor')
  if (!extra.length) return cues
  // layered：旧数据「全部灯」+ 分组泳道叠着用（分组空着沿用全部灯）；否则是拆开的：每组一条完整的，各管各的
  const layered = lanes.includes('all')
  const palColors = PALETTES.find(p => p.key === plan.palette)?.colors || []
  const QUIET = new Set(['intro', 'outro', 'build', 'brk', 'silent'])
  const out = [...cues]
  extra.forEach(lane => {
    cues.forEach((c, i) => {
      const base = c.scene
      const quiet = isBlackoutScene(base) || QUIET.has(c.plan.role) || (c.plan.role === 'plain' && !(base.move !== 'none' || base.colorFx !== 'fixed' || i % 2))
      if (layered && quiet) return
      const key = `${c.plan.okey ?? c.plan.section}@${lane}`, ov = plan.overrides?.[key]
      if (ov === 'skip') return
      const sc = { ...base, colors: base.colors ? [...base.colors] : base.colors }
      delete sc.lights
      if (ov) applyPreset(sc, ov)
      else if (isBlackoutScene(base) || (quiet && lane === 'hang')) { /* 熄灯、安静的段：顶部照全部灯原样 */ }
      else if (lane === 'hang') {
        // 顶部是摇头灯：换一种运动方式和「全部灯」错开；全部灯不动的段，顶部慢慢摆起来
        if (sc.move !== 'none') { const at = LANE_MOVES.indexOf(sc.move); sc.move = LANE_MOVES[(at + 1) % LANE_MOVES.length] }
        else { sc.move = 'sweep'; sc.amp = 'small'; sc.speed = 'mid'; if (c.plan.bpm > 0) { sc.cycleBeats = 8; sc.cycle = +(8 * 60 / c.plan.bpm).toFixed(3) } }
        if ((sc.layer || 'wash') === 'wash') { const m = planTemplate(plan.template).motion || {}; sc.layer = 'both'; sc.pattern = m.pattern ?? 1; sc.patColor = m.patColor ?? 'white' }
        sc.preset = sc.colorFx === 'fixed' && sc.dim === 'steady' && sc.rhythm !== 'beat' ? sc.move : ''
      } else {
        // 落地是染色灯（不能动）：只铺颜色，换成配色里另一种颜色，跟全部灯撞色出层次
        sc.move = 'none'; sc.layer = 'wash'; sc.rhythm = 'time'; delete sc.cycle; delete sc.cycleBeats
        if (!quiet && sc.colorFx === 'fixed' && palColors.length > 1) { const at = palColors.indexOf(sc.color); sc.color = palColors[(at + 1 + palColors.length) % palColors.length] }
        sc.preset = sc.dim === 'breathe' ? (sc.colorFx === 'rainbow' ? 'breathefade' : 'breathe') : sc.colorFx === 'rainbow' ? 'rainbow' : sc.colorFx === 'jump' ? 'jump' : sc.dim === 'strobe' ? 'strobe' : 'steady'
      }
      out.push({ ...c, lane, scene: sc, name: effectName(sc), plan: { ...c.plan, okey: key, lane, preset: sc.preset || '', why: { ...c.plan.why, reason: (c.plan.why?.reason ? c.plan.why.reason + '；' : '') + (quiet ? '' : lane === 'hang' ? '顶部灯换一种动法，跟落地错开' : '落地灯铺另一种颜色，出层次') } } })
    })
  })
  return layered ? out : out.filter(c => c.lane !== 'all')
}
const LANE_MOVES = ['sweep', 'circle', 'figure8', 'nod']
const isBlackoutScene = sc => sc.preset === 'blackout' || !(Number(sc.bright) > 0)
