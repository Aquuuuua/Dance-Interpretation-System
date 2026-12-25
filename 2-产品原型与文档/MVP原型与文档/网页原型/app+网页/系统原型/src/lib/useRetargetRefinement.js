import { computed, reactive, ref, watch } from 'vue'
import { ADAPT_REGIONS, adaptOverflowStats, adaptRegionJoints, DEFAULT_ADAPT, ADAPT_SCALE, clampRefinementTransitions, DEFAULT_TRANSITION_FRAMES, frameSeconds, isAdaptEnabled, mirroredJointValues, normalizeAdaptRanges, normalizeAdaptScale, refinedPose, refinementFrame, REFINEMENT_FPS, REFINEMENT_JOINTS, transitionLimits } from './retargetRefinement'

const copy = value => JSON.parse(JSON.stringify(value))

export function useRetargetRefinement({ run, time, duration, danceId, seek, pause }) {
  const opened = ref(false), mirror = ref(false)
  const selectedJoint = ref('left_shoulder_pitch'), selectedEdit = ref('')
  const selectedAdaptRangeId = ref(null)
  const defaults = reactive({ auto: true, before: DEFAULT_TRANSITION_FRAMES, after: DEFAULT_TRANSITION_FRAMES })
  const lastFrame = computed(() => refinementFrame(duration.value, duration.value))
  const currentFrame = computed(() => refinementFrame(time.value, duration.value))
  const sessions = reactive(new Map())
  const session = computed(() => sessions.get(run.value?.id))
  const savedEdits = computed(() => clampRefinementTransitions(run.value?.refinement?.edits || [], lastFrame.value))
  const edits = computed(() => session.value?.edits || savedEdits.value)
  const needsSave = computed(() => JSON.stringify(edits.value) !== JSON.stringify(run.value?.refinement?.edits || []))
  const frameEdit = computed(() => edits.value.find(edit => edit.type === 'frame' && edit.frame === currentFrame.value))
  const selected = computed(() => edits.value.find(edit => edit.id === selectedEdit.value) || frameEdit.value)
  const poseTime = computed(() => Math.min(time.value, frameSeconds(lastFrame.value)))
  const pose = computed(() => refinedPose(danceId(), poseTime.value, edits.value, lastFrame.value))
  const transition = computed(() => {
    const settings = frameEdit.value || defaults
    const limits = transitionLimits(currentFrame.value, lastFrame.value, edits.value)
    return { auto: settings.auto, before: Math.min(settings.before, limits.before), after: Math.min(settings.after, limits.after), limits }
  })
  const canUndo = computed(() => !!session.value?.undo.length)
  const canRedo = computed(() => !!session.value?.redo.length)
  const adaptEdit = computed(() => edits.value.find(edit => edit.type === 'adapt'))
  const adapt = computed(() => {
    const edit = adaptEdit.value
    const ranges = normalizeAdaptRanges(edit, lastFrame.value)
    return { enabled: isAdaptEnabled(edit), ranges }
  })
  const adaptActive = computed(() => adapt.value.enabled)
  const adaptRange = computed(() => adapt.value.ranges.find(range => range.id === selectedAdaptRangeId.value) ?? adapt.value.ranges[0])
  const adaptOverflow = computed(() => adaptOverflowStats(danceId(), adaptRange.value
    ? { ...adapt.value, ranges: [adaptRange.value] } : null, lastFrame.value))
  let gesture = null

  watch(() => run.value?.id, () => {
    endGesture()
    opened.value = false
    selectedEdit.value = ''
    selectedAdaptRangeId.value = null
  }, { flush: 'sync' })

  function open() {
    if (!run.value || run.value.model !== 'G1') return
    if (!session.value) {
      sessions.set(run.value.id, { edits: copy(savedEdits.value), undo: [], redo: [] })
    }
    opened.value = true
  }

  function startGesture() {
    if (!session.value || gesture) return
    gesture = { session: session.value, before: copy(edits.value) }
    pause()
    seek(frameSeconds(currentFrame.value))
  }

  function endGesture(cancel = false) {
    if (!gesture) return
    const { session: target, before } = gesture
    gesture = null
    if (cancel) target.edits = before
    else if (JSON.stringify(before) !== JSON.stringify(target.edits)) {
      target.undo.push(before)
      if (target.undo.length > 60) target.undo.shift()
      target.redo.length = 0
    }
  }

  function historyEdit(redo) {
    endGesture()
    const target = session.value
    if (!target) return
    const from = redo ? target.redo : target.undo
    const to = redo ? target.undo : target.redo
    if (!from.length) return
    pause()
    to.push(copy(target.edits))
    target.edits = from.pop()
  }

  function updateJointValues(values) {
    if (!session.value) return
    startGesture()
    const changes = mirroredJointValues(values, mirror.value)
    if (!Object.keys(changes).length) return
    const old = frameEdit.value
    if (Object.entries(changes).every(([id, angle]) => Math.abs((pose.value[id] || 0) - angle) < .05)) return
    const frame = currentFrame.value
    const { auto, before, after } = transition.value
    const edit = { id: 'frame-' + frame, type: 'frame', frame, auto, before, after, values: { ...old?.values, ...changes } }
    const updated = [...edits.value.filter(item => item.id !== edit.id), edit]
    session.value.edits = old ? updated : clampRefinementTransitions(updated, lastFrame.value)
    selectedEdit.value = edit.id
  }

  function updateTransition({ key, value, id }) {
    const edit = id ? edits.value.find(item => item.id === id) : frameEdit.value
    if (!session.value || (id && !edit) || (edit && edit.type !== 'frame')) return
    if (edit) startGesture()
    const settings = edit || defaults
    const frame = edit?.frame ?? currentFrame.value
    const limits = transitionLimits(frame, lastFrame.value, edits.value)
    if (key === 'auto') {
      settings.auto = value
      if (value && edit) {
        edit.before = Math.min(edit.before, limits.before)
        edit.after = Math.min(edit.after, limits.after)
      }
    } else {
      settings[key] = Math.max(0, Math.min(limits[key], Math.round(value) || 0))
    }
    if (edit) selectedEdit.value = edit.id
  }

  function jump(edit) {
    endGesture()
    pause()
    selectedEdit.value = edit.id
    seek(frameSeconds(edit.type === 'frame' ? edit.frame : edit.from))
  }

  function setJoint(edit) {
    selectedJoint.value = edit.id
  }

  function removeEdit(edit = selected.value) {
    if (!edit || !session.value) return
    startGesture()
    session.value.edits = edits.value.filter(item => item.id !== edit.id)
    selectedEdit.value = ''
    endGesture()
  }

  // 动作适配层：改幅度/生效区/限位都落在同一条 adapt 记录上，随精修一起保存和撤销。
  function applyAdapt(patch) {
    const { enabled, ranges } = { ...adapt.value, ...patch }
    const next = { ...DEFAULT_ADAPT, enabled, ranges }
    session.value.edits = [next, ...edits.value.filter(edit => edit.type !== 'adapt')]
  }

  function toggleAdapt() {
    if (!session.value) return
    endGesture()
    startGesture()
    applyAdapt({ enabled: !adaptActive.value })
    endGesture()
  }

  function selectAdaptRange(id) {
    selectedAdaptRangeId.value = id
  }

  function setAdaptScope(range, region, joints) {
    startGesture()
    applyAdapt({ ranges: adapt.value.ranges.map(item => item.id === range.id ? { ...item, region, joints } : item) })
    endGesture()
  }

  function setAdaptRegion(region) {
    const range = adaptRange.value
    if (!session.value || !range || range.region === region || !ADAPT_REGIONS.some(item => item.id === region)) return
    setAdaptScope(range, region, adaptRegionJoints(region, [selectedJoint.value]))
  }

  function setAdaptScale({ id, value }) {
    if (!session.value || !adaptActive.value) return
    const ranges = adapt.value.ranges
    const range = ranges.find(item => item.id === id)
    const scale = normalizeAdaptScale(Math.round(value))
    if (!range || scale === range.scale) return
    startGesture()
    applyAdapt({ ranges: ranges.map(item => item.id === id ? { ...item, scale } : item) })
  }

  // 适配生效时段：支持多段，改某一段的起止；拖动/输入期间不结束手势，由调用方收口。
  function setAdaptRange({ id, from, to, edge }) {
    if (!session.value) return
    const ranges = adapt.value.ranges
    const index = ranges.findIndex(range => range.id === id)
    if (index < 0) return
    const range = ranges[index]
    const min = index ? ranges[index - 1].to + 1 : 0
    const max = index + 1 < ranges.length ? ranges[index + 1].from - 1 : lastFrame.value
    const span = edge === 'move' ? range.to - range.from : 0
    const start = Math.max(min, Math.min(edge === 'from' ? range.to : max - span, Math.round(from)))
    const end = edge === 'move' ? start + span : Math.max(start, Math.min(max, Math.round(to)))
    if (!Number.isFinite(start) || !Number.isFinite(end) || start === range.from && end === range.to) return
    startGesture()
    applyAdapt({ ranges: ranges.map(item => item.id === id ? { ...item, from: start, to: end } : item) })
  }

  function addAdaptRange() {
    if (!session.value) return
    startGesture()
    const last = lastFrame.value
    const length = Math.max(1, Math.min(last, 2 * REFINEMENT_FPS))
    const existing = adapt.value.ranges
    const gaps = []
    let cursor = 0
    for (const range of existing) {
      if (range.from > cursor) gaps.push({ from: cursor, to: range.from - 1 })
      cursor = Math.max(cursor, range.to + 1)
    }
    if (cursor <= last) gaps.push({ from: cursor, to: last })
    const preferred = gaps.find(gap => currentFrame.value >= gap.from && currentFrame.value <= gap.to)
    const gap = preferred || gaps.find(item => item.to - item.from + 1 >= length) || gaps[0]
    if (!gap) { endGesture(); return }
    const from = preferred ? currentFrame.value : gap.from
    const to = Math.min(gap.to, from + length - 1)
    const id = 'range-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)
    const range = { id, from, to, region: 'all', joints: adaptRegionJoints('all'), scale: ADAPT_SCALE.max }
    applyAdapt({ ranges: [...existing, range].sort((a, b) => a.from - b.from) })
    selectAdaptRange(id)
    endGesture()
  }

  function removeAdaptRange(id) {
    if (!session.value) return
    const ranges = adapt.value.ranges
    if (!ranges.some(range => range.id === id)) return
    startGesture()
    applyAdapt({ ranges: ranges.filter(range => range.id !== id) })
    endGesture()
  }

  function resetAdaptRange() {
    if (!session.value) return
    const ranges = adapt.value.ranges
    if (ranges.length === 1 && ranges[0].from <= 0 && ranges[0].to >= lastFrame.value) return
    startGesture()
    const range = adaptRange.value ?? normalizeAdaptRanges(null, lastFrame.value)[0]
    applyAdapt({ ranges: [{ ...range, from: 0, to: lastFrame.value }] })
    endGesture()
  }

  function toggleAdaptJoint(id) {
    const range = adaptRange.value
    if (!session.value || range?.region !== 'custom' || !REFINEMENT_JOINTS[id]) return
    const joints = range.joints.includes(id) ? range.joints.filter(joint => joint !== id) : [...range.joints, id]
    setAdaptScope(range, 'custom', joints)
  }

  function clearAdapt() {
    if (!session.value || !adaptEdit.value) return
    startGesture()
    session.value.edits = edits.value.filter(edit => edit.type !== 'adapt')
    endGesture()
  }

  return { opened, mirror, selectedJoint, selected, frameEdit, lastFrame, currentFrame, edits, needsSave, pose, transition, canUndo, canRedo, adapt, adaptActive, adaptRange, adaptOverflow, open, startGesture, endGesture, updateJointValues, updateTransition, historyEdit, jump, setJoint, removeEdit, setAdaptRegion, setAdaptScale, setAdaptRange, selectAdaptRange, addAdaptRange, removeAdaptRange, resetAdaptRange, toggleAdapt, toggleAdaptJoint, clearAdapt }
}
