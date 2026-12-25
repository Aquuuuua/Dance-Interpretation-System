import { dancePose } from './robotMotion'
import { TIMELINE_FPS } from './timelineFrame'

export const REFINEMENT_FPS = TIMELINE_FPS
export const DEFAULT_TRANSITION_FRAMES = Math.round(.2 * REFINEMENT_FPS)
export const refinementFrame = (time, duration) => Math.max(0, Math.min(Math.floor(duration * REFINEMENT_FPS + 1e-6), Math.round(time * REFINEMENT_FPS)))
export const frameSeconds = frame => frame / REFINEMENT_FPS

// The editor uses a G1 preview rig and illustrative ranges. Physical limits belong to the retargeting service.
const arm = [
  ['shoulder_pitch', '肩部俯仰', 'y', -120, 120],
  ['shoulder_roll', '肩部侧展', 'x', -90, 90],
  ['shoulder_yaw', '肩部旋转', 'z', -100, 100],
  ['elbow', '肘关节', 'y', -45, 115],
  ['wrist_roll', '腕部旋转', 'x', -85, 85],
  ['wrist_pitch', '腕部俯仰', 'y', -70, 70],
  ['wrist_yaw', '腕部偏转', 'z', -70, 70],
]
const leg = [
  ['hip_pitch', '髋部俯仰', 'y', -90, 85],
  ['hip_roll', '髋部侧展', 'x', -45, 45],
  ['hip_yaw', '髋部旋转', 'z', -55, 55],
  ['knee', '膝关节', 'y', -5, 115],
  ['ankle_pitch', '踝部俯仰', 'y', -40, 35],
  ['ankle_roll', '踝部侧摆', 'x', -25, 25],
]
const waist = [
  ['waist_yaw', '腰部旋转', 'z', -55, 55],
  ['waist_roll', '腰部侧倾', 'x', -25, 25],
  ['waist_pitch', '腰部俯仰', 'y', -25, 25, 'torso_link'],
]
export const JOINT_GROUPS = [
  { id: 'leftArm', label: '左臂', side: 'left', joints: arm },
  { id: 'rightArm', label: '右臂', side: 'right', joints: arm },
  { id: 'waist', label: '腰部', joints: waist },
  { id: 'leftLeg', label: '左腿', side: 'left', joints: leg },
  { id: 'rightLeg', label: '右腿', side: 'right', joints: leg },
].map(group => ({
  ...group,
  joints: group.joints.map(([name, label, axis, min, max, node]) => {
    const id = group.side ? group.side + '_' + name : name
    const mirror = group.side ? (group.side === 'left' ? 'right_' : 'left_') + name : null
    return { id, label, axis, min, max, group: group.id, node: node || id + '_link', mirror, mirrorSign: axis === 'y' ? 1 : -1 }
  }),
}))
export const REFINEMENT_JOINTS = Object.fromEntries(JOINT_GROUPS.flatMap(group => group.joints.map(joint => [joint.id, joint])))
export function limitJoint(id, angle) {
  const { min, max } = REFINEMENT_JOINTS[id]
  return Math.round(Math.max(min, Math.min(max, angle)) * 10) / 10
}

// 按生效时段和关节范围缩放幅度，并裁剪到关节限位。
export const ADAPT_REGIONS = [
  { id: 'all', label: '全身' },
  { id: 'upper', label: '上半身' },
  { id: 'lower', label: '下半身' },
  { id: 'custom', label: '自定义' },
]
export const ADAPT_SCALE = { min: 50, max: 100 }
export const DEFAULT_ADAPT = { id: 'adapt', type: 'adapt', enabled: false }
export function isAdaptEnabled(adapt) {
  return !!adapt && adapt.enabled !== false && adapt.limited !== false
}
const UPPER_GROUPS = ['leftArm', 'rightArm', 'waist']
const LOWER_GROUPS = ['leftLeg', 'rightLeg']
export function adaptRegionJoints(region, currentJoints = []) {
  const ids = Object.keys(REFINEMENT_JOINTS)
  if (region === 'upper') return ids.filter(id => UPPER_GROUPS.includes(REFINEMENT_JOINTS[id].group))
  if (region === 'lower') return ids.filter(id => LOWER_GROUPS.includes(REFINEMENT_JOINTS[id].group))
  if (region === 'custom') return currentJoints.filter(id => REFINEMENT_JOINTS[id])
  return ids
}
export function normalizeAdaptScale(value) {
  return Math.max(ADAPT_SCALE.min, Math.min(ADAPT_SCALE.max, Number(value) || ADAPT_SCALE.max))
}
// 旧记录的时间、生效区和幅度可能保存在适配层，读取时将它们补到每个时段。
export function normalizeAdaptRanges(edit, lastFrame) {
  const last = Math.max(0, Number(lastFrame) || 0)
  const raw = Array.isArray(edit?.ranges)
    ? edit.ranges
    : edit && (edit.from != null || edit.to != null)
      ? [{ from: edit.from ?? 0, to: edit.to ?? last }]
      : [{ from: 0, to: last }]
  const normalized = raw.map((range, index) => {
    const from = Math.max(0, Math.min(last, Math.round(Number(range.from) || 0)))
    const to = Math.max(from, Math.min(last, Math.round(Number(range.to ?? last) || 0)))
    const savedRegion = range.region ?? edit?.region ?? 'all'
    const region = ['single', 'multi'].includes(savedRegion) ? 'custom' : savedRegion
    const joints = adaptRegionJoints(region, range.joints ?? edit?.joints ?? [])
    const scale = normalizeAdaptScale(range.scale ?? edit?.scale)
    return { id: range.id || 'range-' + index, from, to, region, joints, scale }
  }).sort((a, b) => a.from - b.from || a.to - b.to)
  const result = []
  for (const range of normalized) {
    const previous = result[result.length - 1]
    const from = previous ? Math.max(range.from, previous.to + 1) : range.from
    if (from > last) continue
    const to = Math.max(from, Math.min(last, range.to))
    result.push({ ...range, from, to })
  }
  return result
}
function adaptWeightAt({ from, to }, frame, lastFrame) {
  const fade = Math.min(DEFAULT_TRANSITION_FRAMES, Math.max(1, (to - from) / 2))
  let weight = 1
  if (from > 0) weight = Math.min(weight, smooth(Math.min(1, (frame - from) / fade)))
  if (to < lastFrame) weight = Math.min(weight, smooth(Math.min(1, (to - frame) / fade)))
  return weight
}
function applyAdapt(pose, adapt, frame, lastFrame) {
  const range = normalizeAdaptRanges(adapt, lastFrame).find(({ from, to }) => frame >= from && frame <= to)
  if (!range) return
  const weight = adaptWeightAt(range, frame, lastFrame)
  if (!weight) return
  const scale = range.scale / 100
  for (const id of range.joints) {
    const joint = REFINEMENT_JOINTS[id]
    if (!joint) continue
    const base = pose[id] || 0
    const target = Math.max(joint.min, Math.min(joint.max, base * scale))
    pose[id] = Math.round((base + (target - base) * weight) * 10) / 10
  }
}
// 按当前幅度过一遍各生效时段，统计有哪些帧、哪些关节超出限位，以及超出的峰值和裁剪后的目标值。
export function adaptOverflowStats(danceId, adapt, lastFrame) {
  if (!isAdaptEnabled(adapt)) return { frames: 0, joints: [], details: [] }
  const ranges = normalizeAdaptRanges(adapt, lastFrame)
  const ids = [...new Set(ranges.flatMap(range => range.joints))]
  const details = new Map(ids.map(id => [id, {
    id, label: REFINEMENT_JOINTS[id].label, min: REFINEMENT_JOINTS[id].min, max: REFINEMENT_JOINTS[id].max,
    frames: 0, peak: 0, excess: 0, clamped: 0,
  }]))
  let frames = 0
  for (const range of ranges) {
    if (!range.joints.length) continue
    const scale = range.scale / 100
    for (let frame = range.from; frame <= range.to; frame++) {
      const weight = adaptWeightAt(range, frame, lastFrame)
      if (!weight) continue
      const basePose = baseRetargetPose(danceId, frame / REFINEMENT_FPS)
      let hit = false
      for (const id of range.joints) {
        const joint = REFINEMENT_JOINTS[id]
        const base = basePose[id] || 0
        const target = Math.max(joint.min, Math.min(joint.max, base * scale))
        const angle = Math.round((base + (target - base) * weight) * 10) / 10
        const above = angle > joint.max, below = angle < joint.min
        if (!above && !below) continue
        hit = true
        const item = details.get(id)
        const excess = above ? angle - joint.max : joint.min - angle
        item.frames++
        if (excess > item.excess) {
          item.excess = excess
          item.peak = angle
          item.clamped = above ? joint.max : joint.min
        }
      }
      if (hit) frames++
    }
  }
  const overflow = ids.map(id => details.get(id)).filter(item => item.frames)
  return { frames, joints: overflow.map(item => item.id), details: overflow }
}
export function mirroredJointValues(values, mirror) {
  const output = {}
  for (const [id, angle] of Object.entries(values)) {
    const joint = REFINEMENT_JOINTS[id]
    if (!joint || !Number.isFinite(angle)) continue
    output[id] = limitJoint(id, angle)
    if (mirror && joint.mirror) output[joint.mirror] = limitJoint(joint.mirror, output[id] * joint.mirrorSign)
  }
  return output
}

export function baseRetargetPose(danceId, time) {
  const pose = dancePose(danceId, time)
  return {
    left_shoulder_pitch: -pose.armR * .2, right_shoulder_pitch: -pose.armL * .2,
    left_shoulder_roll: pose.armL * .48, right_shoulder_roll: -pose.armR * .48,
    left_elbow: pose.elbowL * .7, right_elbow: pose.elbowR * .7,
    left_hip_pitch: -pose.hipL * .14, right_hip_pitch: -pose.hipR * .14,
    left_knee: pose.kneeL * .23, right_knee: pose.kneeR * .23,
    waist_pitch: pose.bow * .15,
  }
}

export function transitionLimits(frame, lastFrame, edits) {
  let before = frame
  let after = lastFrame - frame
  for (const edit of edits) {
    if (edit.type !== 'frame' || edit.frame === frame) continue
    const distance = edit.frame - frame
    if (distance < 0) before = Math.min(before, -distance - Math.max(1, edit.auto ? edit.after : 0))
    else after = Math.min(after, distance - Math.max(1, edit.auto ? edit.before : 0))
  }
  return { before: Math.max(0, before), after: Math.max(0, after) }
}

export function refinementBounds(edit, lastFrame, edits = []) {
  if (edit.type !== 'frame') return { start: edit.from, end: edit.to }
  if (!edit.auto) return { start: edit.frame, end: edit.frame }
  const limits = transitionLimits(edit.frame, lastFrame, edits)
  return {
    start: edit.frame - Math.min(edit.before, limits.before),
    end: edit.frame + Math.min(edit.after, limits.after),
  }
}

export function clampRefinementTransitions(edits, lastFrame) {
  const normalized = edits.map(edit => edit.type !== 'frame' ? edit : {
    ...edit,
    before: Math.min(edit.before, edit.frame),
    after: Math.min(edit.after, Math.max(0, lastFrame - edit.frame)),
  })
  const keys = normalized.filter(edit => edit.type === 'frame').sort((a, b) => a.frame - b.frame)
  for (let i = 1; i < keys.length; i++) {
    const left = keys[i - 1], right = keys[i]
    const distance = right.frame - left.frame
    const limit = Math.max(0, distance - 1)
    left.after = Math.min(left.after, limit)
    right.before = Math.min(right.before, limit)
    if (!left.auto || !right.auto || left.after + right.before <= distance) continue

    // Split an existing overlap without changing either key frame.
    const boundary = Math.floor((left.after + distance - right.before) / 2)
    left.after = boundary
    right.before = distance - boundary
  }
  return normalized
}

function smooth(progress) {
  return progress * progress * (3 - 2 * progress)
}

function rangeRefinedPose(danceId, time, edits, lastFrame) {
  const pose = baseRetargetPose(danceId, time)
  const frame = Math.min(lastFrame, time * REFINEMENT_FPS)
  for (const edit of edits) if (edit.type === 'adapt' && isAdaptEnabled(edit)) applyAdapt(pose, edit, frame, lastFrame)
  for (const edit of edits) {
    if (edit.type === 'adapt' || edit.type === 'frame' || frame < edit.from || frame > edit.to) continue
    if (edit.type === 'offset') {
      const fade = Math.min(DEFAULT_TRANSITION_FRAMES, (edit.to - edit.from) / 2)
      const weight = fade ? smooth(Math.min(1, (frame - edit.from) / fade, (edit.to - frame) / fade)) : 1
      for (const [id, offset] of Object.entries(edit.values)) pose[id] = limitJoint(id, (pose[id] || 0) + offset * weight)
    } else {
      const progress = smooth((frame - edit.from) / Math.max(1, edit.to - edit.from))
      for (const [id, angle] of Object.entries(edit.startValues)) {
        const original = pose[id] || 0
        const replacement = limitJoint(id, angle + (edit.endValues[id] - angle) * progress)
        pose[id] = replacement
        const mirror = edit.mirrored?.[id]
        if (mirror) pose[mirror.id] = limitJoint(mirror.id, (pose[mirror.id] || 0) + (replacement - original) * mirror.sign)
      }
    }
  }
  return pose
}

export function refinedPose(danceId, time, edits, lastFrame) {
  const pose = rangeRefinedPose(danceId, time, edits, lastFrame)
  const frame = Math.min(lastFrame, time * REFINEMENT_FPS)
  const keys = edits.filter(edit => edit.type === 'frame')
  for (const key of keys) {
    const distance = frame - key.frame
    if (Math.abs(distance) < 1e-6) {
      Object.assign(pose, key.values)
      continue
    }
    if (!key.auto || distance < -key.before || distance > key.after) continue
    const { start, end } = refinementBounds(key, lastFrame, keys)
    if (frame <= start || frame >= end) continue
    const span = distance < 0 ? key.frame - start : end - key.frame
    const weight = smooth(1 - Math.abs(distance) / span)
    for (const [id, angle] of Object.entries(key.values)) {
      pose[id] = limitJoint(id, (pose[id] || 0) + (angle - (pose[id] || 0)) * weight)
    }
  }
  return pose
}
