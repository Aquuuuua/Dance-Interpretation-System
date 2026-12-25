// 示意用的舞蹈关节动作 + 机型关节活动范围。原型里没有真实的骨架数据，这里按舞蹈生成一套简化的关节角度（度），
// 用来在 3D 里驱动人形：未重定向时直接按原始动作演，超出该机型关节范围的部位标红；重定向后按机型范围限幅。
// 角度含义：arm 手臂侧抬（0=自然下垂，90=平举，180=举过头），elbow 肘弯曲，hip 大腿前抬，knee 膝盖弯曲，bow 上身前倾。

export const JOINT_NAMES = { arm: '手臂', elbow: '肘', hip: '大腿', knee: '膝', bow: '上身前倾' }

// 各机型关节活动范围上限（度）。示意值，不代表真实机器人参数。
export const JOINT_LIMITS = {
  G1: { arm: 120, elbow: 120, hip: 80, knee: 110, bow: 60 },
  R1: { arm: 100, elbow: 110, hip: 55, knee: 95, bow: 50 },
  H2: { arm: 160, elbow: 130, hip: 100, knee: 130, bow: 80 },
}
// 皮套外形：头、肢体粗细、躯干宽度的相对缩放，身高另取机型表里的 note。
export const ROBOT_STYLE = {
  G1: { head: 1, limb: 1, torso: 1 },
  R1: { head: 1.3, limb: 1.15, torso: 1.1 },
  H2: { head: 0.95, limb: 1.12, torso: 1.12 },
}
export const HUMAN_HEIGHT = 1.7

const D = Math.PI
// [均值, 振幅, 相位]，范围 = 均值 ± 振幅；T 为动作周期（秒）
const PROFILES = {
  d1: { T: 2.4, armL: [20, 10, 0], armR: [95, 55, 0], elbowL: [10, 5, 0], elbowR: [30, 25, 1], hipL: [0, 4, 0], hipR: [0, 4, D], kneeL: [4, 4, 0], kneeR: [4, 4, D], bow: [0, 3, 0] },
  d2: { T: 1.6, armL: [45, 25, 0], armR: [45, 25, D], elbowL: [30, 15, 0], elbowR: [30, 15, D], hipL: [28, 36, 0], hipR: [28, 36, D], kneeL: [34, 28, 0], kneeR: [34, 28, D], bow: [3, 2, 0] },
  d3: { T: 4, armL: [12, 6, 0], armR: [12, 6, 0], elbowL: [8, 4, 0], elbowR: [8, 4, 0], hipL: [3, 3, 0], hipR: [3, 3, 0], kneeL: [4, 3, 0], kneeR: [4, 3, 0], bow: [36, 36, -D / 2] },
  d4: { T: 1.8, armL: [122, 48, 0], armR: [122, 48, 0.6], elbowL: [20, 15, 0], elbowR: [20, 15, 0.6], hipL: [8, 12, 0], hipR: [8, 12, D], kneeL: [10, 10, 0], kneeR: [10, 10, D], bow: [0, 4, 0] },
  // d9 领舞solo：双臂大幅上扬、节奏更快、带上身前倾，一眼能跟队友的动作区分开
  d9: { T: 1.2, armL: [118, 52, 0], armR: [118, 52, D], elbowL: [22, 14, 0], elbowR: [22, 14, D], hipL: [18, 20, 0], hipR: [18, 20, D], kneeL: [22, 18, 0], kneeR: [22, 18, D], bow: [10, 8, 0] },
  d5: { T: 5, armL: [60, 20, 0], armR: [60, 20, D], elbowL: [15, 8, 0], elbowR: [15, 8, 0], hipL: [0, 0, 0], hipR: [50, 48, -D / 2], kneeL: [0, 0, 0], kneeR: [40, 35, -D / 2], bow: [0, 3, 0] },
}
const DEFAULT_PROFILE = { T: 2.2, armL: [45, 25, 0], armR: [45, 25, D], elbowL: [20, 10, 0], elbowR: [20, 10, 0], hipL: [10, 10, 0], hipR: [10, 10, D], kneeL: [10, 8, 0], kneeR: [10, 8, D], bow: [0, 3, 0] }
const osc = (p, t, T) => Math.max(0, p[0] + p[1] * Math.sin(2 * D * t / T + p[2]))
const KEYS = ['armL', 'armR', 'elbowL', 'elbowR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'bow']

// 舞蹈里第 t 秒的原始关节角度（度，未按机型限幅）
export function dancePose(danceId, t) {
  const p = PROFILES[danceId] || DEFAULT_PROFILE
  const o = {}
  KEYS.forEach(k => { o[k] = osc(p[k], t, p.T) })
  return o
}
// 没在跳舞：自然站立，轻微晃动
export function idlePose(t) {
  const s = Math.sin(t * 1.2)
  return { armL: 9 + s * 2, armR: 9 - s * 2, elbowL: 6, elbowR: 6, hipL: 0, hipR: 0, kneeL: 2, kneeR: 2, bow: 1 + s }
}
// 走位中：迈步
export function walkPose(t) {
  const s = Math.sin(t * 5.5)
  return { armL: 12 + 8 * s, armR: 12 - 8 * s, elbowL: 18, elbowR: 18, hipL: Math.max(0, 22 * s), hipR: Math.max(0, -22 * s), kneeL: Math.max(0, 28 * s), kneeR: Math.max(0, -28 * s), bow: 2 }
}
const LIMIT_KEY = { armL: 'arm', armR: 'arm', elbowL: 'elbow', elbowR: 'elbow', hipL: 'hip', hipR: 'hip', kneeL: 'knee', kneeR: 'knee', bow: 'bow' }
// 对照机型范围：返回哪些关节超出（over），retargeted 为 true 时把角度限幅到范围内
export function fitPose(pose, model, retargeted) {
  const lim = JOINT_LIMITS[model] || JOINT_LIMITS.G1
  const out = {}, over = {}
  KEYS.forEach(k => {
    const mx = lim[LIMIT_KEY[k]]
    if (pose[k] > mx) { over[k] = pose[k] - mx; out[k] = retargeted ? mx : pose[k] } else out[k] = pose[k]
  })
  return { pose: out, over: retargeted ? {} : over }
}
// 一支舞蹈在某机型上整体会超出哪些关节（采样整段），给提示用
export function danceOverSummary(danceId, model, dur) {
  const names = new Set()
  const n = Math.max(12, Math.ceil((dur || 10) * 4))
  for (let i = 0; i <= n; i++) {
    const { over } = fitPose(dancePose(danceId, (dur || 10) * i / n), model, false)
    Object.keys(over).forEach(k => names.add(JOINT_NAMES[LIMIT_KEY[k]]))
  }
  return [...names]
}
