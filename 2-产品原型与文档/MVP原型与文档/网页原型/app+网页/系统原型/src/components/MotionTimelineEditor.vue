<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import { Crop, Picture, Upload } from '@element-plus/icons-vue'
import { ElOption, ElSelect } from 'element-plus'
import 'element-plus/es/components/select/style/css'
import EditorToolIcon from './EditorToolIcon.vue'
import KeyframeImageCropper from './KeyframeImageCropper.vue'
import KeyframePosePreview from './KeyframePosePreview.vue'
import { MAX_GENERATION_SECONDS, MAX_TEXT_SEGMENT_LENGTH } from '../lib/motionGenerationLimits'
import { extractImagePose } from '../lib/motionGenerationApi'
import { newActionId } from '../lib/actionWorkflow'

const props = defineProps({ stacked: Boolean, previewTime: { type: Number, default: null } })
const emit = defineEmits(['requirements-height', 'seek-preview', 'focus-placement'])

const segments = defineModel('segments', { required: true })
const images = defineModel('images', { required: true })
const duration = defineModel('duration', { required: true })
const initialPlacement = defineModel('initialPlacement', { default: null })
const prompt = defineModel('prompt', { required: true })
const loading = defineModel('loading', { default: false })
const requirementOptions = [
  { key: 'style', label: '动作风格', options: ['舒缓自然', '轻快活泼', '刚劲有力', '流畅连贯', '舞台表演感'] },
  { key: 'limits', label: '动作限制', options: ['双脚站稳', '以上肢动作为主', '原地完成', '避免大幅转身', '避免跳跃或下蹲'] },
]
const descriptionExamples = [
  { label: '抬手致意', text: '面向前方站稳，缓缓抬起右手到肩部高度，掌心朝外挥动两次，然后放下右手。' },
  { label: '左右摆臂', text: '双脚原地站稳，双臂从身体两侧抬到胸前，带动上身轻轻向左、向右摆动，最后回到正面。' },
  { label: '转身站稳', text: '先将重心移到左脚，向右转身四分之一圈，随后并拢双脚，双臂自然下垂。' },
  { label: '侧步并步', text: '右脚向右迈一步，重心随身体移到右脚，左脚跟上并拢，面向前方站稳。' },
  { label: '屈膝下蹲', text: '双脚与肩同宽，屈膝向下蹲，双臂同时向前伸出保持平衡，再伸直双腿站起。' },
  { label: '向前迈步', text: '右脚向前迈步，重心平稳移到右脚，左脚跟上，双手恢复自然下垂。' },
]
const requirementValues = computed(() => {
  const values = { style: '', limits: '', extra: '' }
  const extra = []
  for (const line of (prompt.value || '').split('\n')) {
    const field = requirementOptions.find(item => line.startsWith(item.label + '：') && !values[item.key])
    if (field && !extra.length) values[field.key] = line.slice(field.label.length + 1)
    else extra.push(!extra.length && line.startsWith('其他补充：') ? line.slice(5) : line)
  }
  values.extra = extra.join('\n')
  return values
})
function updateRequirement(key, value) {
  const values = { ...requirementValues.value, [key]: value }
  const lines = requirementOptions.filter(item => values[item.key]).map(item => item.label + '：' + values[item.key])
  if (values.extra) lines.push('其他补充：' + values.extra)
  prompt.value = lines.join('\n')
}
function updateExtraRequirement(event) {
  if (event.isComposing) return
  updateRequirement('extra', event.target.value)
  markTextEdit(event)
}
const cursor = ref(0), selection = ref(null), message = ref('')
const editor = ref(null), track = ref(null), upload = ref(null), description = ref(null), requirements = ref(null)
const inspector = ref(null)
const hoverTextTime = ref(null), hoverKeyTime = ref(null)
const ordered = computed(() => [...segments.value].sort((a, b) => a.start - b.start))
const keys = computed(() => [...images.value].sort((a, b) => a.time - b.time))
const activeText = computed(() => selection.value?.kind === 'text' ? segments.value.find(s => s.id === selection.value.id) : null)
const activeKey = computed(() => selection.value?.kind === 'key' ? images.value.find(s => s.id === selection.value.id) : null)
const cropEditor = ref(null), cropKeyId = ref(null)
const croppingKey = computed(() => !!cropKeyId.value && activeKey.value?.id === cropKeyId.value)
watch(() => activeKey.value?.id, () => { cropKeyId.value = null })
function applyCrop() {
  if (!croppingKey.value) return
  const item = activeKey.value
  try {
    const image = cropEditor.value?.exportImage()
    if (!image) { message.value = '暂时无法裁剪图片，请重试。'; return }
    editTimeline(() => { item.url = image })
    cropKeyId.value = null
    message.value = ''
  } catch {
    message.value = '裁剪失败，请重试。'
  }
}
function cancelCrop(event) {
  if (!croppingKey.value) return
  event?.stopPropagation()
  cropKeyId.value = null
  message.value = ''
}
const ticks = Array.from({ length: MAX_GENERATION_SECONDS + 1 }, (_, second) => second)
const minimumDuration = computed(() => {
  const lastItem = Math.max(1, ...segments.value.map(segment => segment.end), ...images.value.map(key => key.time))
  return Math.ceil(lastItem * 10 - 1e-8) / 10
})
const draggedDuration = ref(null)
const displayedDuration = computed(() => draggedDuration.value ?? +duration.value)
watch(() => props.previewTime, value => {
  if (Number.isFinite(value)) cursor.value = Math.min(value, +duration.value)
})
const gaps = computed(() => {
  const result = []; let end = 0
  for (const s of ordered.value) { if (s.start > end) result.push({ start: end, end: s.start }); end = Math.max(end, s.end) }
  if (end < displayedDuration.value) result.push({ start: end, end: displayedDuration.value })
  return result
})
const fmt = n => Number(n).toFixed(1).replace(/\.0$/, '')
const round = n => Math.round(n * 10) / 10
const timeStep = .2
const rangeFields = [{ edge: 'start', label: '开始' }, { edge: 'end', label: '结束' }]
const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
const position = n => `${n / MAX_GENERATION_SECONDS * 100}%`
const spanStyle = s => ({ left: position(s.start), width: position(s.end - s.start) })
const undoStack = shallowRef([]), redoStack = shallowRef([])
const textEdited = ref(false)
let textBefore = null
const copyItems = items => items.map(item => ({ ...item }))
function snapshot() {
  return {
    segments: copyItems(segments.value), images: copyItems(images.value),
    duration: duration.value, prompt: prompt.value, cursor: cursor.value, selection: selection.value,
    initialPlacement: initialPlacement.value,
  }
}
function sameItems(before, after) {
  return before.length === after.length && before.every((item, index) =>
    Object.keys(item).length === Object.keys(after[index]).length &&
    Object.entries(item).every(([key, value]) => value === after[index][key]))
}
function remember(before) {
  if (!before || (before.duration === duration.value && before.prompt === prompt.value &&
      before.initialPlacement === initialPlacement.value &&
      sameItems(before.segments, segments.value) && sameItems(before.images, images.value))) return
  undoStack.value = [...undoStack.value.slice(-49), before]
  redoStack.value = []
}
function beginTextEdit() {
  if (props.stacked && !textBefore) textBefore = snapshot()
}
function finishTextEdit() {
  remember(textBefore)
  textBefore = null
  textEdited.value = false
}
function markTextEdit(event) {
  if (textBefore && !event.isComposing) textEdited.value = true
}
function editTimeline(apply) {
  finishTextEdit()
  const before = props.stacked ? snapshot() : null
  apply()
  if (before) void nextTick(() => remember(before))
}
const canUndo = computed(() => !loading.value && (undoStack.value.length > 0 || textEdited.value))
const canRedo = computed(() => !loading.value && !textEdited.value && redoStack.value.length > 0)
function changeHistory(redo) {
  if (loading.value || dragging || durationPointer) return
  finishTextEdit()
  const source = redo ? redoStack : undoStack
  const target = redo ? undoStack : redoStack
  const entry = source.value.at(-1)
  if (!entry) return
  target.value = [...target.value, snapshot()]
  source.value = source.value.slice(0, -1)
  segments.value = copyItems(entry.segments)
  images.value = copyItems(entry.images)
  duration.value = entry.duration
  initialPlacement.value = entry.initialPlacement
  prompt.value = entry.prompt
  selection.value = entry.selection
  cursor.value = entry.cursor
  editingId.value = null
  hoverTextTime.value = hoverKeyTime.value = null
  message.value = ''
}
function timelineShortcut(event) {
  if (!props.stacked || event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) ||
      event.target.closest('input,textarea,select,[contenteditable]')) return
  const key = event.key.toLowerCase()
  if (key !== 'z' && key !== 'y') return
  event.preventDefault()
  event.stopPropagation()
  changeHistory(key === 'y' || event.shiftKey)
}
function select(kind, item) {
  selection.value = { kind, id: item.id }
  if (kind === 'key' && props.stacked) setCursor(item.time)
  else cursor.value = kind === 'text' ? item.start : item.time
  message.value = ''
}
async function selectPlacementKey(id) {
  const key = images.value.find(item => id === null ? Number(item.time) === 0 : item.id === id)
  if (key) {
    select('key', key)
    await nextTick()
    inspector.value?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  } else if (id === null) {
    selection.value = null
    setCursor(0)
  }
}
const editingId = ref(null)
async function editText(item, event) {
  const segment = event.currentTarget
  editingId.value = item.id
  select('text', item)
  await nextTick()
  segment.querySelector('input')?.select()
}
async function useDescriptionExample(example) {
  const item = activeText.value
  if (!item) return
  const existing = item.text.trimEnd()
  const text = existing ? existing + '\n' + example : example
  if (text.length > MAX_TEXT_SEGMENT_LENGTH) {
    message.value = `动作描述最多 ${MAX_TEXT_SEGMENT_LENGTH} 字，请先缩短已有描述。`
    return
  }
  message.value = ''
  editTimeline(() => { item.text = text })
  await nextTick()
  description.value?.focus({ preventScroll: true })
  description.value?.setSelectionRange(text.length, text.length)
}
function trackTime(clientX) {
  const rect = track.value.getBoundingClientRect()
  return (clientX - rect.left) / rect.width * MAX_GENERATION_SECONDS
}
function setCursor(time) {
  cursor.value = round(clamp(time, 0, +duration.value))
  emit('seek-preview', cursor.value)
}
function seek(e) {
  const time = trackTime(e.clientX)
  if (time > +duration.value) return false
  setCursor(time)
  return true
}
function updateHover(kind, e) {
  if (dragging || draggedDuration.value !== null || e.buttons || e.pointerType === 'touch') return
  const time = round(clamp(trackTime(e.clientX), 0, +duration.value))
  const onItem = kind === 'text' ? e.target.closest('.mt-segment') : e.target.closest('.mt-key')
  const nextSegment = ordered.value.find(segment => segment.start > time)
  const freeEnd = Math.min(+duration.value, nextSegment?.start ?? +duration.value)
  const canAddText = !onItem && time < +duration.value && round(freeEnd - time) >= .1 &&
    !segments.value.some(segment => time >= segment.start && time < segment.end)
  if (kind === 'text') hoverTextTime.value = canAddText ? time : null
  else hoverKeyTime.value = !onItem && !loading.value && images.value.length < 8 && !images.value.some(k => k.time === time) ? time : null
}
function addTextAt(time) {
  hoverTextTime.value = null
  cursor.value = time
  void addText()
}
function addKeyAt(time) {
  hoverKeyTime.value = null
  if (images.value.length >= 8) return
  cursor.value = time
  chooseImage()
}
function applyDuration(value) {
  const nextDuration = clamp(round(value), minimumDuration.value, MAX_GENERATION_SECONDS)
  editTimeline(() => {
    duration.value = nextDuration
    cursor.value = Math.min(cursor.value, nextDuration)
    hoverTextTime.value = hoverKeyTime.value = null
    message.value = ''
  })
}
function setDuration(e) {
  const value = e.target.valueAsNumber
  if (!Number.isFinite(value) || value < 1 || value > MAX_GENERATION_SECONDS) message.value = `生成时长请设置为 1–${MAX_GENERATION_SECONDS} 秒。`
  else if (round(value) < minimumDuration.value) message.value = '缩短时长前，请先将超出范围的文字动作和关键帧移回范围内。'
  else applyDuration(value)
  e.target.value = duration.value
}
let durationPointer = null
function startDurationDrag(e) {
  if (e.button !== 0 || durationPointer) return
  const handle = e.currentTarget
  handle.focus({ preventScroll: true })
  handle.setPointerCapture(e.pointerId)
  durationPointer = { id: e.pointerId, offset: trackTime(e.clientX) - +duration.value }
  draggedDuration.value = +duration.value
  hoverTextTime.value = hoverKeyTime.value = null
}
function moveDurationDrag(e) {
  if (durationPointer?.id !== e.pointerId) return
  const time = trackTime(e.clientX) - durationPointer.offset
  draggedDuration.value = clamp(round(time), minimumDuration.value, MAX_GENERATION_SECONDS)
}
function finishDurationDrag(e) {
  if (durationPointer?.id !== e.pointerId) return
  if (e.type === 'pointerup') applyDuration(draggedDuration.value)
  durationPointer = null
  draggedDuration.value = null
}
async function addText() {
  const available = gaps.value.filter(g => round(g.end - Math.max(g.start, cursor.value)) >= .1)
  let gap = available[0], start = gap ? Math.max(gap.start, cursor.value) : 0
  if (!gap) { gap = gaps.value.find(g => round(g.end - g.start) >= .1); start = gap?.start }
  if (!gap) { message.value = '文字轨道已排满，请缩短或删除一个片段后再添加。'; return }
  const segment = { id: newActionId(), text: '', start: round(start), end: round(Math.min(gap.end, start + 2)) }
  editTimeline(() => {
    segments.value = [...segments.value, segment]
    select('text', segment)
  })
  await nextTick(); description.value?.focus()
}
async function focusTextSegment(id) {
  const segment = segments.value.find(item => item.id === id)
  if (!segment) return
  select('text', segment)
  await nextTick()
  description.value?.focus()
}
function loadExample() {
  const example = [
    { id: newActionId(), text: '缓慢抬起双臂', start: 0, end: round(+duration.value * .25) },
    { id: newActionId(), text: '双手向左右轻轻挥动', start: round(+duration.value * .375), end: round(+duration.value * .75) },
    { id: newActionId(), text: '自然放下双臂，回到站姿', start: round(+duration.value * .75), end: +duration.value },
  ]
  editTimeline(() => {
    segments.value = example
    select('text', example[0])
  })
}
function rangeError(item, start, end) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > +duration.value || round(end - start) < .1) return '片段须在总时长内，且至少持续 0.1 秒。'
  if (segments.value.some(s => s.id !== item.id && start < s.end && end > s.start)) return '文字动作不能重叠，请调整起止时间。'
  return ''
}
function editRange(edge, e) {
  const item = activeText.value
  if (!item) return
  const value = e.target.value === '' ? NaN : round(Number(e.target.value))
  applyRange(item, edge, value)
  e.target.value = item[edge]
}
function applyRange(item, edge, value) {
  const start = edge === 'start' ? value : item.start, end = edge === 'end' ? value : item.end
  message.value = rangeError(item, start, end)
  if (!message.value) editTimeline(() => { item.start = start; item.end = end; cursor.value = start })
}
function canStepRange(edge, delta) {
  const item = activeText.value
  const start = edge === 'start' ? round(item.start + delta) : item.start
  const end = edge === 'end' ? round(item.end + delta) : item.end
  return !rangeError(item, start, end)
}
function setKeyTime(item, value) {
  if (!Number.isFinite(value) || value < 0 || value > +duration.value) { message.value = '关键帧时间须在生成时长内。'; return }
  if (images.value.some(k => k.id !== item.id && round(k.time) === round(value))) { message.value = '这个时刻已有关键帧，请选择其他时间。'; return }
  item.time = round(value); cursor.value = item.time; message.value = ''
}
function editKeyTime(e) {
  const item = activeKey.value
  if (!item) return
  editTimeline(() => setKeyTime(item, e.target.value === '' ? NaN : Number(e.target.value)))
  e.target.value = item.time
}
function setKeyPlacement(placement) {
  const item = activeKey.value
  const isStart = !item || Number(item.time) === 0
  const current = isStart ? initialPlacement.value : item.placement
  if (!placement && !current) return
  if (placement && current && ['x', 'z', 'yaw'].every(axis => placement[axis] === current[axis])) return
  editTimeline(() => {
    if (isStart) initialPlacement.value = placement
    else if (placement) item.placement = placement
    else delete item.placement
  })
}
function removeItem(kind, item) {
  if (kind === 'key' && loading.value) return
  editTimeline(() => {
    const items = kind === 'text' ? segments : images
    items.value = items.value.filter(entry => entry.id !== item.id)
    if (selection.value?.id === item.id) selection.value = null
    hoverTextTime.value = hoverKeyTime.value = null
    message.value = ''
  })
}
function removeSelected() {
  if (activeText.value) removeItem('text', activeText.value)
  else if (activeKey.value) removeItem('key', activeKey.value)
}
function deleteFromTrack(event, kind, item) {
  if (!props.stacked) return
  event.preventDefault()
  event.stopPropagation()
  if (dragging || durationPointer) return
  removeItem(kind, item)
  editor.value?.focus({ preventScroll: true })
}
let dragging = null
function beginDrag(kind, item, e, edge = 'move') {
  if (e.button !== 0 || dragging) return
  e.preventDefault(); e.stopPropagation()
  finishTextEdit()
  const before = props.stacked ? snapshot() : null
  select(kind, item)
  if (props.stacked) editor.value?.focus({ preventScroll: true })
  const rect = track.value.getBoundingClientRect()
  const index = ordered.value.findIndex(s => s.id === item.id)
  dragging = { kind, item, edge, before, x: e.clientX, width: rect.width, start: item.start, end: item.end, time: item.time,
    min: index > 0 ? ordered.value[index - 1].end : 0, max: ordered.value[index + 1]?.start ?? +duration.value }
  window.addEventListener('pointermove', drag); window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag); window.addEventListener('blur', endDrag)
}
function drag(e) {
  if (!dragging) return
  const d = dragging, delta = (e.clientX - d.x) / d.width * MAX_GENERATION_SECONDS
  if (d.kind === 'key') { setKeyTime(d.item, round(clamp(d.time + delta, 0, +duration.value))); return }
  if (d.edge === 'start') d.item.start = round(clamp(d.start + delta, d.min, d.end - .1))
  else if (d.edge === 'end') d.item.end = round(clamp(d.end + delta, d.start + .1, d.max))
  else { d.item.start = round(clamp(d.start + delta, d.min, d.max - (d.end - d.start))); d.item.end = round(d.item.start + d.end - d.start) }
  cursor.value = d.item.start
}
function endDrag() {
  remember(dragging?.before)
  dragging = null; window.removeEventListener('pointermove', drag); window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag); window.removeEventListener('blur', endDrag)
}
function nudge(kind, item, delta) {
  select(kind, item)
  if (kind === 'key') return editTimeline(() => setKeyTime(item, round(clamp(item.time + delta, 0, +duration.value))))
  const start = round(item.start + delta), end = round(item.end + delta)
  message.value = rangeError(item, start, end)
  if (!message.value) editTimeline(() => { item.start = start; item.end = end; cursor.value = start })
}
let replaceId = null, pendingTime = 0, alive = true
const poses = shallowReactive(new Map())
const keyPose = key => poses.get(key?.url)
const activePose = computed(() => keyPose(activeKey.value))
let poseRequest
watch(() => props.stacked ? images.value.map(image => image.url).filter(Boolean) : [], urls => {
  if (poseRequest && !urls.includes(poseRequest.url)) poseRequest.controller.abort()
  for (const url of poses.keys()) {
    if (poses.size <= 32) break
    if (url !== poseRequest?.url && !urls.includes(url)) poses.delete(url)
  }
  void processPoses()
}, { immediate: true })
async function processPoses() {
  if (!alive || poseRequest || !props.stacked) return
  const candidates = [activeKey.value?.url, ...images.value.map(image => image.url)]
  const url = candidates.find(url => url && !poses.has(url))
  if (!url) return
  const controller = new AbortController()
  poseRequest = { url, controller }
  poses.set(url, { status: 'loading' })
  try {
    const pose = await extractImagePose(url, controller.signal)
    poses.set(url, { status: 'ready', pose })
  } catch (error) {
    if (controller.signal.aborted) poses.delete(url)
    else poses.set(url, { status: 'error', message: error.message })
  } finally {
    poseRequest = undefined
    void processPoses()
  }
}
const replacementDropActive = ref(false)
function chooseImage(replace = false) {
  if (loading.value) return
  replaceId = replace ? activeKey.value?.id : null; pendingTime = round(cursor.value)
  if (upload.value) { upload.value.multiple = !replaceId; upload.value.click() }
}
async function readImage(file) {
  const data = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file) })
  const im = await new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = data })
  const ratio = Math.min(1, 640 / Math.max(im.width, im.height)), canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(im.width * ratio)); canvas.height = Math.max(1, Math.round(im.height * ratio))
  canvas.getContext('2d').drawImage(im, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}
function onUpload(event) {
  const files = [...(event.target.files || [])]
  event.target.value = ''
  void applyImages(files, replaceId, pendingTime)
}
function highlightReplacement(event) {
  if (loading.value || !Array.from(event.dataTransfer.types).includes('Files')) return
  event.dataTransfer.dropEffect = 'copy'
  replacementDropActive.value = true
}
function clearReplacementHighlight(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) replacementDropActive.value = false
}
function dropReplacement(event) {
  replacementDropActive.value = false
  if (loading.value || !activeKey.value) return
  const files = [...event.dataTransfer.files]
  if (files.length > 1) {
    message.value = '一次只能替换一张图片。'
    return
  }
  void applyImages(files, activeKey.value.id, activeKey.value.time)
}
async function applyImages(files, replacement, startTime) {
  if (!files.length || loading.value) return
  loading.value = true
  message.value = ''
  let nextTime = startTime
  try {
    for (const file of replacement ? files.slice(0, 1) : files) {
      if (!replacement && images.value.length >= 8) { message.value = '最多添加 8 张关键帧。'; break }
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { message.value = '请使用 PNG、JPG 或 WebP 图片。'; continue }
      const url = await readImage(file)
      if (!alive) return
      if (replacement) {
        const target = images.value.find(k => k.id === replacement)
        if (target) editTimeline(() => Object.assign(target, { url, name: file.name }))
        if (target && poses.get(url)?.status === 'error') {
          poses.delete(url)
          void processPoses()
        }
      } else {
        let time = nextTime
        while (images.value.some(k => round(k.time) === time) && time <= +duration.value) time = round(time + .1)
        if (time > +duration.value) { message.value = '当前位置之后没有空余时刻，请在时间轴上选择更早的位置。'; break }
        const item = { id: newActionId(), name: file.name, url, time }
        editTimeline(() => {
          images.value = [...images.value, item]
          select('key', item)
        })
        nextTime = round(time + .5)
        await nextTick()
      }
    }
  } catch { message.value = '图片读取失败，请重新选择有效图片。' }
  finally { loading.value = false; replaceId = null }
}
let requirementsObserver
onMounted(() => {
  const field = requirements.value
  if (!field) return
  const pane = field.closest('.mt-details-pane')
  requirementsObserver = new ResizeObserver(() => {
    const style = getComputedStyle(pane)
    const height = field.getBoundingClientRect().height + parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth)
    emit('requirements-height', height)
  })
  requirementsObserver.observe(field)
})
onBeforeUnmount(() => {
  alive = false
  poseRequest?.controller.abort()
  endDrag()
  requirementsObserver?.disconnect()
})
defineExpose({
  addText, chooseImage, focusTextSegment, loadExample,
  activeKey, keyPose, selectPlacementKey, setKeyPlacement, timelineShortcut,
})
</script>

<template>
  <section ref="editor" class="mt-editor" :class="{ 'mt-stacked': stacked }" aria-label="动作时间轴编辑器"
    :tabindex="stacked ? -1 : undefined" @keydown="timelineShortcut">
    <div class="mt-workspace" :class="{ 'mt-split': !stacked }">
      <div class="mt-timeline-pane">
        <header v-if="!stacked" class="mt-heading">
          <div><h3>动作时间轴</h3><p>按时间安排动作描述与目标姿态</p></div>
          <label class="mt-duration">总时长 <input type="number" :value="displayedDuration" min="1" :max="MAX_GENERATION_SECONDS" step=".1" aria-label="生成时长" @change="setDuration" @keydown.enter.prevent="$event.target.blur()"> 秒</label>
        </header>
        <div class="mt-track-pane">
          <div class="mt-toolbar">
            <div v-if="stacked" class="mt-toolbar-heading">
              <h3>时间轴</h3>
              <output class="mt-time" aria-label="当前时刻"><span class="mt-cursor-dot" aria-hidden="true"></span>{{ fmt(cursor) }} 秒</output>
            </div>
            <div v-else class="mt-time"><span class="mt-cursor-dot"></span>当前时刻 <strong>{{ fmt(cursor) }} <small>s</small></strong></div>
            <div class="mt-tools">
              <div v-if="stacked" class="mt-duration">
                <span class="mt-tool-full">总时长</span><span class="mt-tool-short">时长</span>
                <div class="mt-time-stepper editor-time-stepper">
                  <button type="button" aria-label="总时长减少 0.2 秒" :disabled="round(+duration - timeStep) < minimumDuration"
                    @click="applyDuration(+duration - timeStep)">−</button>
                  <input type="number" :value="displayedDuration" min="1" :max="MAX_GENERATION_SECONDS" step=".1"
                    aria-label="生成时长" @change="setDuration" @keydown.enter.prevent="$event.target.blur()">
                  <button type="button" aria-label="总时长增加 0.2 秒" :disabled="round(+duration + timeStep) > MAX_GENERATION_SECONDS"
                    @click="applyDuration(+duration + timeStep)">+</button>
                </div>
                <span>秒</span>
              </div>
              <div v-if="stacked" class="mt-history-tools" role="group" aria-label="撤销和重做">
                <button type="button" class="mt-action-button mt-history-btn" aria-label="撤销" title="撤销（Ctrl+Z / ⌘Z）" :disabled="!canUndo" @click="changeHistory(false)">
                  <EditorToolIcon name="undo" /><span class="mt-tool-full">撤销</span>
                </button>
                <button type="button" class="mt-action-button mt-history-btn" aria-label="重做" title="重做（Ctrl+Shift+Z / Ctrl+Y / ⌘⇧Z）" :disabled="!canRedo" @click="changeHistory(true)">
                  <EditorToolIcon name="redo" /><span class="mt-tool-full">重做</span>
                </button>
              </div>
              <button v-if="!segments.length" type="button" :class="stacked ? 'mt-action-button' : 'mt-example'" aria-label="试用示例" title="试用示例" @click="loadExample">
                <span class="mt-tool-full">{{ stacked ? '试用示例' : '试用示例 ↗' }}</span><span class="mt-tool-short" aria-hidden="true">示例</span>
              </button>
              <button type="button" :class="stacked ? 'mt-action-button' : 'mt-add'" :aria-label="stacked ? '添加文字' : '添加文字动作'" :title="stacked ? '添加文字' : '添加文字动作'" @click="addText">
                <span class="mt-tool-full">{{ stacked ? '＋ 添加文字' : '＋ 添加文字动作' }}</span><span class="mt-tool-short" aria-hidden="true">+文字</span>
              </button>
              <button type="button" :class="{ 'mt-action-button': stacked }" :aria-label="stacked ? '添加图片' : '添加关键帧'" :title="stacked ? '添加图片' : '添加关键帧'" :disabled="loading || images.length >= 8" @click="chooseImage()">
                <span class="mt-tool-full">{{ stacked ? '＋ 添加图片' : '＋ 添加关键帧' }}</span><span class="mt-tool-short" aria-hidden="true">+图片</span>
              </button>
            </div>
          </div>
          <div class="mt-scroll">
            <div class="mt-timeline">
              <div class="mt-labels"><span>时间 / 秒</span><div><b class="mt-text-icon">T</b><strong>{{ stacked ? '文字描述' : '文字动作' }}</strong><small>{{ segments.length }} 个片段</small></div><div><b class="mt-key-icon" aria-hidden="true"><Picture v-if="stacked" /><template v-else>◇</template></b><strong>{{ stacked ? '姿态约束' : '关键帧' }}</strong><small>{{ images.length }} / 8 张</small></div></div>
              <div ref="track" class="mt-tracks" :style="{ '--mt-grid-step': position(1), '--mt-end': position(displayedDuration) }">
                <div class="mt-ruler" role="slider" tabindex="0" aria-label="当前时刻" :aria-valuemin="0" :aria-valuemax="duration" :aria-valuenow="cursor" @click="seek" @keydown.left.prevent="setCursor(cursor - .1)" @keydown.right.prevent="setCursor(cursor + .1)">
                  <span v-for="(t, i) in ticks" :key="t" :style="{ left: position(t) }" :class="{ first: i === 0, last: i === ticks.length - 1 }">{{ fmt(t) }}</span>
                </div>
                <div class="mt-text-track mt-grid" @pointermove="updateHover('text', $event)" @pointerleave="hoverTextTime = null" @click="seek" @dblclick="seek($event) && addText()">
                  <button v-if="hoverTextTime !== null" class="mt-add-here" type="button" :style="{ left: position(hoverTextTime) }"
                    @click.stop="addTextAt(hoverTextTime)" @dblclick.stop>＋文字 · {{ fmt(hoverTextTime) }}s</button>
                  <div v-for="gap in gaps" :key="gap.start" class="mt-gap" :style="spanStyle(gap)"><span v-if="!ordered.length && !keys.length">随机生成</span><span v-else-if="gap.end - gap.start >= 1.2">自然衔接</span></div>
                  <div v-for="(s, i) in ordered" :key="s.id" class="mt-segment" :class="{ selected: activeText?.id === s.id }" :style="spanStyle(s)" role="button" tabindex="0" :aria-label="`文字动作${i + 1}：${s.text || '待填写'}，${fmt(s.start)}至${fmt(s.end)}秒`" :aria-pressed="activeText?.id === s.id" :title="stacked ? s.text : undefined" @pointerdown="beginDrag('text', s, $event)" @contextmenu="deleteFromTrack($event, 'text', s)" @click.stop="selection = { kind: 'text', id: s.id }" @dblclick.stop="editText(s, $event)" @keydown.enter.prevent="editText(s, $event)" @keydown.space.prevent="select('text', s)" @keydown.left.prevent="nudge('text', s, -.1)" @keydown.right.prevent="nudge('text', s, .1)">
                    <button type="button" class="mt-handle left" title="拖动调整片段开始时间" :aria-label="`调整文字动作${i + 1}开始时间`" @pointerdown.stop="beginDrag('text', s, $event, 'start')" @click.stop="select('text', s)" @keydown.left.stop.prevent="select('text', s); editRange('start', { target: { value: round(s.start - .1) } })" @keydown.right.stop.prevent="select('text', s); editRange('start', { target: { value: round(s.start + .1) } })"></button>
                    <input v-if="editingId === s.id" v-model="s.text" class="mt-inline" :maxlength="MAX_TEXT_SEGMENT_LENGTH" aria-label="编辑动作描述"
                      @pointerdown.stop @click.stop @dblclick.stop @contextmenu.stop @keydown.stop
                      @focus="beginTextEdit" @beforeinput="beginTextEdit" @input="markTextEdit"
                      @keydown.enter="!$event.isComposing && $event.target.blur()" @blur="finishTextEdit(); editingId = null">
                    <strong v-else>{{ s.text || '填写动作描述…' }}</strong><small>{{ fmt(s.start) }}–{{ fmt(s.end) }}s</small>
                    <button type="button" class="mt-handle right" title="拖动调整片段结束时间" :aria-label="`调整文字动作${i + 1}结束时间`" @pointerdown.stop="beginDrag('text', s, $event, 'end')" @click.stop="select('text', s)" @keydown.left.stop.prevent="select('text', s); editRange('end', { target: { value: round(s.end - .1) } })" @keydown.right.stop.prevent="select('text', s); editRange('end', { target: { value: round(s.end + .1) } })"></button>
                  </div>
                </div>
                <div class="mt-key-track mt-grid" @pointermove="updateHover('key', $event)" @pointerleave="hoverKeyTime = null" @click="seek">
                  <button v-if="hoverKeyTime !== null" class="mt-add-here" type="button" :style="{ left: position(hoverKeyTime) }"
                    @click.stop="addKeyAt(hoverKeyTime)" @dblclick.stop>{{ stacked ? '＋图片' : '＋关键帧' }} · {{ fmt(hoverKeyTime) }}s</button>
                  <button v-for="(k, i) in keys" :key="k.id" type="button" class="mt-key" :class="{ selected: activeKey?.id === k.id }"
                    :style="{ left: position(k.time), '--mt-key-position': k.time / MAX_GENERATION_SECONDS }" :aria-label="`关键帧${i + 1}，${fmt(k.time)}秒`"
                    :aria-pressed="activeKey?.id === k.id" :title="`${k.name} · ${fmt(k.time)}s`"
                    @pointerdown="beginDrag('key', k, $event)" @contextmenu="deleteFromTrack($event, 'key', k)"
                    @click.stop="selection = { kind: 'key', id: k.id }" @keydown.enter="select('key', k)" @keydown.space="select('key', k)"
                    @keydown.left.prevent="nudge('key', k, -.1)" @keydown.right.prevent="nudge('key', k, .1)">
                    <span v-if="!stacked" class="mt-diamond">◆</span><img :src="k.url" alt="">
                    <small>{{ stacked ? (i + 1) + ' · ' : '' }}{{ fmt(k.time) }}s</small>
                  </button>
                  <span v-if="!images.length" class="mt-key-empty">在指定时刻添加姿态图片，约束动作到达的姿态</span>
                </div>
                <div v-if="displayedDuration < MAX_GENERATION_SECONDS" class="mt-outside" aria-hidden="true"></div>
                <div class="mt-playhead" :style="{ left: position(Math.min(cursor, displayedDuration)) }"><span></span></div>
                <div class="mt-duration-edge" role="slider" tabindex="0" aria-label="轨道总时长"
                  :aria-valuemin="minimumDuration" :aria-valuemax="MAX_GENERATION_SECONDS" :aria-valuenow="displayedDuration"
                  :aria-valuetext="fmt(displayedDuration) + ' 秒'" title="拖动调整总时长"
                  @pointerdown.stop.prevent="startDurationDrag" @pointermove="moveDurationDrag"
                  @pointerup="finishDurationDrag" @pointercancel="finishDurationDrag" @lostpointercapture="finishDurationDrag"
                  @keydown.left.prevent="applyDuration(+duration - .1)" @keydown.right.prevent="applyDuration(+duration + .1)"
                  @keydown.home.prevent="applyDuration(minimumDuration)" @keydown.end.prevent="applyDuration(MAX_GENERATION_SECONDS)">
                  <span class="mt-duration-grip top">{{ stacked ? '截止' : '' }}</span><span v-if="!stacked" class="mt-duration-grip bottom"></span>
                </div>
              </div>
            </div>
          </div>
          <div v-if="!stacked" class="mt-legend"><span><i class="mt-solid"></i>文字描述一段动作</span><span><i class="mt-outline"></i>关键帧指定某一时刻姿态</span><span class="mt-tip">拖动片段两端调整片段时长 · 拖动结束线调整总时长</span></div>
          <div v-if="!stacked && keys.length" class="mt-key-list" aria-label="关键帧列表"><button v-for="(k, i) in keys" :key="k.id" type="button" :class="{ active: activeKey?.id === k.id }" @click="select('key', k)">◇ {{ i + 1 }} · {{ fmt(k.time) }}s</button></div>
        </div>
      </div>
      <div class="mt-details-pane">
        <section ref="inspector" class="mt-inspector" aria-label="选中内容编辑区">
          <header v-if="stacked || activeText || activeKey" class="mt-inspector-heading">
            <div class="mt-inspector-title">
              <h3 v-if="stacked">详细编辑</h3>
              <h4 v-if="activeText"><span class="mt-text-icon">T</span> 文字动作 <small v-if="!stacked">{{ fmt(activeText.end - activeText.start) }} 秒</small></h4>
              <h4 v-else-if="activeKey"><span class="mt-key-icon" aria-hidden="true"><Picture v-if="stacked" /><template v-else>◇</template></span> 关键帧姿态</h4>
              <span v-if="stacked && activeKey" class="mt-key-filename" :title="activeKey.name">{{ activeKey.name }}</span>
            </div>
            <div v-if="activeText || activeKey" class="mt-inspector-actions" :class="{ 'mt-key-actions': activeKey }">
              <template v-if="stacked && activeText">
                <div v-for="{ edge, label } in rangeFields" :key="edge" class="mt-key-time">
                  <span>{{ label }}</span>
                  <div class="mt-time-stepper editor-time-stepper">
                    <button type="button" :aria-label="label + '时间减少 0.2 秒'" :disabled="!canStepRange(edge, -timeStep)"
                      @click="applyRange(activeText, edge, round(activeText[edge] - timeStep))">−</button>
                    <input type="number" :value="activeText[edge]" min="0" :max="duration" step=".1"
                      :aria-label="'文字动作' + label + '时间'" @change="editRange(edge, $event)" @keydown.enter.prevent="$event.target.blur()">
                    <button type="button" :aria-label="label + '时间增加 0.2 秒'" :disabled="!canStepRange(edge, timeStep)"
                      @click="applyRange(activeText, edge, round(activeText[edge] + timeStep))">+</button>
                  </div>
                  <span>秒</span>
                </div>
                <span class="mt-text-duration">共 {{ fmt(activeText.end - activeText.start) }} 秒</span>
              </template>
              <label v-if="stacked && activeKey" class="mt-key-time">
                约束时刻 第 <input type="number" :value="activeKey.time" min="0" :max="duration" step=".1"
                  aria-label="约束时刻" @change="editKeyTime"> 秒
              </label>
              <button v-if="stacked && activeKey && !croppingKey" type="button" class="mt-crop-button mt-placement-button"
                @click="emit('focus-placement')">空间位置</button>
              <button v-if="stacked && activeKey && !croppingKey" type="button" class="mt-crop-button" :disabled="loading"
                @click="cropKeyId = activeKey.id"><Crop aria-hidden="true" />裁剪图片</button>
              <button v-if="activeText" type="button" class="mt-delete" :class="{ 'mt-delete-button': stacked }" @click="removeSelected">删除该片段</button>
              <button v-else type="button" class="mt-delete" :class="{ 'mt-delete-button': stacked }" :disabled="loading || croppingKey"
                @click="removeSelected">{{ stacked ? '删除该约束' : '删除关键帧' }}</button>
            </div>
          </header>
          <template v-if="activeText">
            <div class="mt-text-fields">
              <div v-if="!stacked" class="mt-range"><label class="mt-field"><span>开始 / 秒</span><input type="number" :value="activeText.start" min="0" :max="duration" step=".1" aria-label="文字动作开始时间" @change="editRange('start', $event)"></label><label class="mt-field"><span>结束 / 秒</span><input type="number" :value="activeText.end" min="0" :max="duration" step=".1" aria-label="文字动作结束时间" @change="editRange('end', $event)"></label></div>
              <div class="mt-field mt-description">
                <span v-if="!stacked">动作描述</span>
                <textarea ref="description" v-model="activeText.text" @focus="beginTextEdit" @beforeinput="beginTextEdit" @input="markTextEdit"
                  @blur="finishTextEdit" rows="2" :maxlength="MAX_TEXT_SEGMENT_LENGTH" aria-label="动作描述"
                  :placeholder="stacked ? '描述这段动作，例如：抬起右手到肩高，挥动两次后放下。' : '描述这一时间段内要完成的动作，例如：缓慢抬起双臂'"></textarea>
                <div v-if="stacked" class="mt-description-footer">
                  <div class="mt-description-examples" role="group" aria-label="动作描述示例">
                    <span>填入示例</span>
                    <button v-for="example in descriptionExamples" :key="example.label" type="button"
                      @click="useDescriptionExample(example.text)">{{ example.label }}</button>
                  </div>
                  <span class="mt-description-count" :class="{ 'over-limit': activeText.text.length > MAX_TEXT_SEGMENT_LENGTH }">
                    {{ activeText.text.length }} / {{ MAX_TEXT_SEGMENT_LENGTH }}
                  </span>
                </div>
              </div>
            </div>
          </template>
          <template v-else-if="activeKey">
            <div class="mt-key-fields" :class="{ 'mt-key-cropping': croppingKey, 'mt-key-three-columns': stacked && !croppingKey }" @keydown.esc="cancelCrop">
              <KeyframeImageCropper v-if="croppingKey" :key="activeKey.id" ref="cropEditor" :source="activeKey.url" :name="activeKey.name" />
              <template v-else>
                <KeyframePosePreview v-if="stacked" :key="activeKey.id" :result="activePose" />
                <img :src="activeKey.url" :alt="activeKey.name">
              </template>
              <div v-if="croppingKey" class="mt-crop-controls">
                <p>拖动边角调整范围，拖动框内移动选区。</p>
                <div>
                  <button type="button" class="mt-crop-button" @click="applyCrop">应用裁剪</button>
                  <button type="button" @click="cancelCrop()">取消</button>
                </div>
              </div>
              <div v-else-if="stacked" class="mt-key-details mt-key-replacement">
                <button type="button" class="mt-replace-upload" :class="{ 'drop-active': replacementDropActive }"
                  aria-label="上传替换图片" :disabled="loading" @click="chooseImage(true)"
                  @dragover.prevent="highlightReplacement" @dragleave="clearReplacementHighlight" @drop.prevent="dropReplacement">
                  <Upload aria-hidden="true" />
                  <strong>{{ loading ? '正在读取图片…' : '上传替换图片' }}</strong>
                  <small>点击选择或拖入图片，支持 PNG、JPG、WebP</small>
                </button>
              </div>
              <template v-else>
                <div class="mt-key-details"><strong :title="activeKey.name">{{ activeKey.name }}</strong><p>在此时刻到达图片中的姿态</p><button type="button" :disabled="loading" @click="chooseImage(true)">更换图片</button></div>
                <label class="mt-field"><span>时刻 / 秒</span><input type="number" :value="activeKey.time" min="0" :max="duration" step=".1" aria-label="关键帧时间" @change="editKeyTime"></label>
              </template>
            </div>
          </template>
          <div v-else class="mt-inspector-empty">选择要编辑的 文字片段 或 关键帧</div>
        </section>
        <div class="mt-global-settings">
          <p v-if="message" class="mt-error" role="alert">{{ message }}</p>
          <p v-if="loading" class="mt-note" role="status">正在读取关键帧图片…</p>
          <section v-if="stacked" ref="requirements" class="mt-global mt-field" aria-label="整体要求">
            <span class="mt-global-title">整体要求 <small>选填</small><small class="mt-global-scope">对整段动作生效</small></span>
            <div class="mt-requirement-options">
              <div v-for="field in requirementOptions" :key="field.key" class="mt-field">
                <span>{{ field.label }}</span>
                <ElSelect :model-value="requirementValues[field.key]" :aria-label="field.label" filterable allow-create
                  default-first-option clearable :reserve-keyword="false" placeholder="选择或输入"
                  @update:model-value="value => editTimeline(() => updateRequirement(field.key, String(value ?? '').slice(0, 100)))">
                  <ElOption v-for="option in field.options" :key="option" :label="option" :value="option" />
                </ElSelect>
              </div>
              <label class="mt-field mt-requirement-extra">
                <span>其他补充</span>
                <textarea :value="requirementValues.extra" maxlength="650" rows="1" placeholder="输入其他要求"
                  @focus="beginTextEdit" @beforeinput="beginTextEdit" @input="updateExtraRequirement"
                  @compositionend="updateExtraRequirement" @blur="finishTextEdit"></textarea>
              </label>
            </div>
          </section>
          <template v-else>
            <label class="mt-global mt-field"><span>整体要求 <small>选填，作用于整段动作</small></span><input v-model="prompt" type="text" maxlength="1000" placeholder="例如：双脚站稳、动作舒缓，以上肢动作为主"></label>
            <p class="mt-note">文字片段之间可以留空，生成时结合前后动作与关键帧自然衔接。</p>
          </template>
        </div>
      </div>
    </div>
    <input ref="upload" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden @change="onUpload">
  </section>
</template>

<style scoped>
.mt-editor { container-type:inline-size; --mt-purple:#8b6ac8; --mt-purple-soft:color-mix(in srgb,var(--mt-purple) 10%,var(--panel)); color:var(--text); }
.mt-editor * { box-sizing:border-box; }
.mt-track-pane,.mt-inspector,.mt-timeline-pane,.mt-details-pane { min-width:0; }
.mt-heading,.mt-toolbar,.mt-tools,.mt-inspector-heading,.mt-legend { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.mt-heading { margin:20px 0 16px; }.mt-heading h3 { display:flex; align-items:center; gap:10px; margin:0; font-size:15px; }.mt-heading p { margin:5px 0 0; color:var(--text-dim); font-size:12px; }
.mt-badge { background:var(--accent-soft); color:var(--accent); border-radius:3px; padding:2px 6px; font-size:10px; font-weight:400; }
.mt-duration { display:flex; align-items:center; gap:8px; font-size:12px; white-space:nowrap; }.mt-duration input { width:70px; }
.mt-editor button { display:inline-flex; align-items:center; justify-content:center; gap:5px; min-height:30px; padding:4px 10px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); font:inherit; font-size:12px; cursor:pointer; }
.mt-editor button:hover { border-color:var(--accent); color:var(--accent); }.mt-editor button:disabled { opacity:.45; cursor:not-allowed; }.mt-editor :is(button,input,textarea,[tabindex]):focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.mt-editor :is(input,textarea) { min-height:32px; padding:6px 9px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); font:inherit; font-size:13px; }.mt-editor :is(input,textarea)::placeholder { color:var(--text-dim); font-size:12px; }.mt-editor textarea { width:100%; min-height:66px; resize:vertical; }
.mt-toolbar { padding:10px 12px; border:1px solid var(--border); border-radius:4px 4px 0 0; background:var(--panel-2); }.mt-time { display:flex; align-items:center; gap:8px; font-size:11px; color:var(--text-dim); }.mt-time strong { color:var(--text); font-size:15px; font-variant-numeric:tabular-nums; }.mt-time small { font-size:11px; font-weight:400; }.mt-cursor-dot { width:6px; height:6px; border-radius:50%; background:#e99038; }.mt-tools { gap:8px; }.mt-editor .mt-add { background:var(--accent-soft); color:var(--accent); border-color:color-mix(in srgb,var(--accent) 30%,var(--border)); }
.mt-scroll { overflow-x:auto; border:1px solid var(--border); border-top:0; border-radius:0 0 4px 4px; }.mt-timeline { display:flex; min-width:510px; padding-right:28px; background:var(--panel); }.mt-labels { width:106px; flex:none; border-right:1px solid var(--border); background:var(--panel-2); }.mt-labels>span { display:flex; align-items:center; height:36px; padding:0 14px; font-size:10px; color:var(--text-dim); border-bottom:1px solid var(--border); }.mt-labels>div { display:flex; flex-direction:column; justify-content:center; position:relative; padding-left:34px; gap:5px; height:94px; border-bottom:1px solid var(--border); }.mt-labels>div:last-child { height:106px; border:0; }.mt-labels strong { font-size:12px; font-weight:500; }.mt-labels small { font-size:10px; color:var(--text-dim); }.mt-labels b { position:absolute; left:14px; top:29px; }.mt-text-icon { color:var(--accent); font-size:14px; }.mt-key-icon { color:var(--mt-purple); font-size:18px; }.mt-key-icon svg { width:14px; height:14px; vertical-align:middle; }
.mt-tracks { position:relative; flex:1; min-width:0; margin-left:25px; }.mt-ruler { position:relative; height:36px; border-bottom:1px solid var(--border); cursor:crosshair; }.mt-ruler>span { position:absolute; bottom:8px; transform:translateX(-50%); font-size:10px; color:var(--text-dim); font-variant-numeric:tabular-nums; }.mt-ruler>span:after { content:''; position:absolute; width:1px; height:5px; background:var(--border); bottom:-8px; left:50%; }.mt-ruler .first { transform:none; }.mt-ruler .last { transform:translateX(-100%); }.mt-ruler .first:after { left:0; }.mt-ruler .last:after { left:auto; right:0; }
.mt-grid { background-image:linear-gradient(to right,var(--border) 1px,transparent 1px); background-size:var(--mt-grid-step) 100%; cursor:crosshair; }.mt-text-track { height:94px; position:relative; border-bottom:1px solid var(--border); }.mt-gap { position:absolute; top:17px; height:60px; display:grid; place-items:center; background:repeating-linear-gradient(135deg,transparent,transparent 5px,color-mix(in srgb,var(--border) 25%,transparent) 5px,color-mix(in srgb,var(--border) 25%,transparent) 6px); pointer-events:none; }.mt-gap span { color:var(--text-dim); font-size:10px; white-space:nowrap; }
.mt-segment { position:absolute; top:16px; height:62px; border:1px solid color-mix(in srgb,var(--accent) 40%,var(--border)); border-radius:4px; background:var(--accent-soft); padding:9px 12px; display:flex; flex-direction:column; justify-content:center; gap:6px; cursor:grab; touch-action:none; user-select:none; min-width:3px; }.mt-segment.selected { border-color:var(--accent); box-shadow:0 0 0 1px var(--accent); z-index:2; }.mt-segment strong { font-size:12px; font-weight:500; color:var(--accent); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none; }.mt-segment small { color:var(--accent); opacity:.75; font-size:10px; overflow:hidden; white-space:nowrap; pointer-events:none; }
.mt-editor .mt-handle { position:absolute; top:0; bottom:0; width:9px; min-height:0; padding:0; border:0; border-radius:0; background:transparent; cursor:ew-resize; touch-action:none; }.mt-handle:after { content:''; height:18px; width:2px; border-radius:2px; background:color-mix(in srgb,var(--accent) 45%,transparent); }.mt-handle.left { left:0; }.mt-handle.right { right:0; }
.mt-key-track { position:relative; height:106px; }.mt-editor .mt-key { position:absolute; top:8px; width:42px; padding:0; border:0; border-radius:3px; background:var(--panel); transform:translateX(-50%); flex-direction:column; gap:3px; touch-action:none; cursor:grab; z-index:2; }.mt-key img { width:36px; height:42px; object-fit:contain; border:1px solid var(--border); border-radius:3px; pointer-events:none; }.mt-key small { font-size:10px; pointer-events:none; }.mt-diamond { color:var(--mt-purple); font-size:12px; pointer-events:none; }.mt-key.selected { z-index:4; }.mt-key.selected img { border-color:var(--mt-purple); box-shadow:0 0 0 1px var(--mt-purple); }.mt-key.selected small { color:var(--mt-purple); }.mt-key-empty { display:block; width:var(--mt-end); padding:0 8px; line-height:106px; overflow:hidden; text-align:center; text-overflow:ellipsis; white-space:nowrap; font-size:11px; color:var(--text-dim); pointer-events:none; }
.mt-editor .mt-example { padding-inline:6px; border-color:transparent; background:transparent; color:var(--accent); }
.mt-outside { position:absolute; inset:36px 0 0 var(--mt-end); background:color-mix(in srgb,var(--text-dim) 13%,transparent); z-index:1; }
.mt-duration-edge { position:absolute; inset:0 auto 0 var(--mt-end); width:1px; z-index:6; background:var(--accent); pointer-events:none; }
.mt-duration-grip { position:absolute; left:0; width:19px; height:15px; transform:translateX(-50%); display:grid; place-items:center; border:1px solid var(--accent); border-radius:3px; background:var(--panel); color:var(--accent); pointer-events:auto; cursor:ew-resize; touch-action:none; }
.mt-duration-grip.top { top:0; }.mt-duration-grip.bottom { bottom:1px; }
.mt-duration-grip::after { content:''; width:6px; height:7px; border-inline:1px solid currentColor; }
.mt-duration-edge:hover .mt-duration-grip,.mt-duration-edge:focus-visible .mt-duration-grip { background:var(--accent); color:#fff; }
.mt-playhead { position:absolute; top:0; bottom:0; width:1px; background:#e99038; z-index:5; pointer-events:none; }.mt-playhead>span { position:absolute; width:8px; height:9px; left:-3.5px; top:0; background:#e99038; clip-path:polygon(0 0,100% 0,100% 60%,50% 100%,0 60%); }
.mt-legend { justify-content:flex-start; gap:18px; flex-wrap:wrap; padding:10px 0; font-size:10px; color:var(--text-dim); }.mt-legend>span { display:flex; align-items:center; gap:5px; }.mt-legend i { display:inline-block; width:7px; height:7px; border-radius:1px; }.mt-solid { background:var(--accent); }.mt-outline { border:1px solid var(--mt-purple); transform:rotate(45deg); }.mt-tip { margin-left:auto; }.mt-key-list { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px; }.mt-key-list button { font-size:10px; min-height:25px; }.mt-key-list .active { color:var(--mt-purple); border-color:var(--mt-purple); background:var(--mt-purple-soft); }
.mt-inspector { padding:14px 16px; border:1px solid var(--border); border-radius:4px; background:var(--panel-2); }.mt-inspector-heading { margin-bottom:10px; }.mt-inspector h4 { display:flex; align-items:center; gap:7px; font-size:12px; margin:0; font-weight:600; }.mt-inspector h4 small { font-size:10px; font-weight:400; color:var(--text-dim); margin-left:5px; }.mt-editor .mt-delete { border-color:transparent; background:transparent; color:var(--danger,#d94c4c); padding:0; min-height:22px; font-size:11px; }.mt-text-fields { display:grid; grid-template-columns:minmax(0,1fr) 180px; gap:16px; align-items:end; }.mt-field { display:flex; flex-direction:column; gap:6px; min-width:0; }.mt-field>span { font-size:11px; font-weight:500; }.mt-field input { width:100%; }.mt-field small { margin-left:6px; color:var(--text-dim); font-size:10px; font-weight:400; }.mt-range { display:grid; grid-template-columns:1fr 1fr; gap:8px; padding-bottom:1px; }.mt-inspector-empty { min-height:82px; display:grid; place-items:center; font-size:12px; color:var(--text-dim); }
.mt-key-fields { display:flex; align-items:center; gap:16px; }.mt-key-fields>img { width:76px; height:80px; object-fit:contain; border:1px solid var(--border); border-radius:4px; background:var(--panel); }.mt-key-details { flex:1; min-width:0; }.mt-key-details strong { display:block; font-size:12px; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }.mt-key-details p { font-size:11px; color:var(--text-dim); margin:5px 0 8px; }.mt-key-fields>.mt-field { width:100px; }.mt-global { margin-top:16px; }.mt-note { color:var(--text-dim); font-size:11px; margin:8px 0 0; line-height:1.6; }.mt-error { color:var(--danger,#d94c4c); font-size:12px; margin:10px 0 0; }
.mt-stacked {
  --mt-detail-font-size:15px;
  --mt-lane-bg:var(--motion-editor-surface,var(--panel-2));
  --mt-lane-alt:color-mix(in srgb,var(--mt-lane-bg) 70%,var(--border));
  --mt-ruler-bg:var(--mt-lane-bg);
  --mt-ruler-height:42px;
  --mt-content-gutter:12px;
  --mt-selection-border:#e16a92;
  --mt-selection-fill:#fff0f5;
  --mt-selection-text:#a22c5b;
  display:flex; flex:1; flex-direction:column; min-height:0;
}
:global(body.theme-dark .motion-generator-page .mt-stacked) {
  --mt-lane-alt:color-mix(in srgb,var(--mt-lane-bg) 82%,var(--border));
  --mt-selection-border:#f18bb3;
  --mt-selection-text:#f7b6d1;
  --mt-selection-fill:color-mix(in srgb,var(--panel) 78%,#e16a92);
}
.mt-stacked .mt-workspace { display:grid; flex:1; grid-template-rows:var(--mt-pane-rows,auto auto); gap:12px; min-height:0; }
.mt-stacked :is(.mt-timeline-pane,.mt-details-pane) { min-height:0; overflow:var(--mt-pane-overflow,visible); }
.mt-stacked .mt-details-pane,.mt-stacked .mt-inspector { display:flex; flex-direction:column; }
.mt-stacked .mt-details-pane { padding:14px var(--mt-content-gutter); border:1px solid var(--border); border-radius:4px; background:var(--motion-editor-surface,var(--panel-2)); }
.mt-stacked .mt-inspector { flex:1; min-height:0; padding:0; border:0; background:transparent; }
.mt-stacked .mt-global-settings { flex:none; }
.mt-stacked .mt-global { margin-top:12px; padding-top:12px; border-top:1px solid var(--border); }
.mt-stacked .mt-global-title { font-size:13px; font-weight:600; }
.mt-stacked .mt-global-title small { color:var(--text-dim); font-size:12px; font-weight:400; }
.mt-stacked .mt-global-title .mt-global-scope { color:var(--ui-hint-color,#faad14); font-size:var(--ui-hint-size,10px); }
.mt-requirement-options { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) minmax(0,1.4fr); gap:10px; }
.mt-requirement-options .mt-field { gap:4px; }
.mt-requirement-options .mt-field > span { font-size:12px; white-space:nowrap; }
.mt-editor .mt-requirement-options :deep(.el-select__wrapper) { min-height:34px; padding:4px 9px; background:var(--panel); }
.mt-editor .mt-requirement-options :deep(.el-select__placeholder.is-transparent),
.mt-editor .mt-requirement-extra textarea::placeholder { color:var(--text-dim); font-size:12px; opacity:1; }
.mt-editor .mt-requirement-options :deep(.el-select__input) { min-height:0; padding:0; border:0; background:transparent; outline:none; }
.mt-editor .mt-requirement-extra textarea { height:34px; min-height:34px; padding-block:7px; resize:none; }
@container (max-width:520px) {
  .mt-requirement-options { grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; }
  .mt-editor .mt-requirement-options :deep(.el-select__wrapper) { padding-inline:6px; gap:4px; }
  .mt-editor .mt-requirement-extra textarea { padding-inline:6px; }
}
.mt-stacked .mt-inspector-empty { flex:1; }
.mt-stacked .mt-timeline-pane,.mt-stacked .mt-track-pane { display:flex; flex-direction:column; }
.mt-stacked .mt-track-pane,.mt-stacked .mt-scroll { flex:1; }
.mt-stacked .mt-scroll { display:flex; min-height:calc(var(--mt-ruler-height) + 189px); }
.mt-stacked .mt-timeline {
  --mt-track-rows:var(--mt-ruler-height) repeat(2,minmax(94px,1fr));
  --mt-key-width:72px;
  --mt-track-gutter:var(--mt-content-gutter);
  flex:1; min-width:350px; padding-right:var(--mt-track-gutter); background:var(--mt-ruler-bg);
}
.mt-stacked :is(.mt-labels,.mt-tracks) { display:grid; grid-template-rows:var(--mt-track-rows); }
.mt-stacked .mt-tracks { margin-left:var(--mt-track-gutter); }
.mt-stacked :is(.mt-ruler,.mt-labels) { background:var(--mt-ruler-bg); }
.mt-stacked :is(.mt-ruler,.mt-labels>span) { height:auto; }
.mt-stacked .mt-ruler>span { line-height:12px; }
.mt-stacked .mt-playhead>span { width:12px; height:13px; left:50%; transform:translateX(-50%); }
.mt-stacked .mt-outside { top:var(--mt-ruler-height); }
.mt-stacked .mt-grid {
  background-color:var(--mt-lane-bg);
  background-image:repeating-linear-gradient(to right,var(--mt-lane-bg) 0 var(--mt-grid-step),var(--mt-lane-alt) var(--mt-grid-step) calc(var(--mt-grid-step) * 2));
  background-size:auto;
}
.mt-stacked :is(.mt-labels>div,.mt-labels>div:last-child,.mt-text-track,.mt-key-track) { height:auto; min-height:0; }
.mt-stacked .mt-labels > div { border-left:3px solid var(--accent); }
.mt-stacked .mt-labels > div:last-child { border-left-color:var(--mt-purple); }
.mt-stacked .mt-labels > div {
  display:grid; grid-template-columns:14px minmax(0,1fr); grid-template-rows:auto auto;
  align-content:center; align-items:center; gap:4px 6px; padding-left:12px;
}
.mt-stacked .mt-labels b { position:static; grid-column:1; grid-row:1; display:grid; place-items:center; line-height:1; }
.mt-stacked .mt-labels strong { grid-column:2; grid-row:1; }
.mt-stacked .mt-labels small { grid-column:2; grid-row:2; }
.mt-stacked .mt-toolbar { flex:none; flex-wrap:nowrap; gap:8px; padding:6px var(--mt-content-gutter); background:var(--panel); }
.mt-toolbar-heading,.mt-inspector-title { display:flex; align-items:center; gap:12px; }
.mt-toolbar-heading h3,.mt-inspector-title h3 { margin:0; white-space:nowrap; }
.mt-stacked .mt-inspector-title h3 { font-size:var(--mt-detail-font-size); }
.mt-toolbar-heading .mt-time { gap:4px; white-space:nowrap; font-variant-numeric:tabular-nums; }
.mt-stacked .mt-duration { gap:5px; }
.mt-stacked .mt-tools {
  --mt-tools-gap:6px; --mt-divider-space:12px;
  gap:var(--mt-tools-gap); margin-left:auto; flex-wrap:nowrap; justify-content:flex-start; min-width:0; overflow-x:auto; scrollbar-width:none;
}
.mt-stacked .mt-tools > * { flex:none; }
.mt-stacked .mt-tools > :is(.mt-duration,.mt-history-tools) {
  padding-inline-end:var(--mt-divider-space); margin-inline-end:calc(var(--mt-divider-space) - var(--mt-tools-gap));
  border-inline-end:1px solid var(--border);
}
.mt-history-tools { display:flex; gap:4px; }
.mt-tool-short { display:none; }
.mt-editor .mt-tools button { flex:0 0 auto; width:auto; white-space:nowrap; }
.mt-editor .mt-tools .mt-action-button { padding-inline:10px; border-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
.mt-editor .mt-tools .mt-action-button:hover:not(:disabled) { filter:brightness(.98); }
.mt-editor .mt-tools .mt-history-btn { padding-inline:6px; border-color:var(--border); background:var(--panel); color:var(--text-dim); }
.mt-stacked .mt-inspector-heading {
  flex:none; min-height:44px; margin:-14px calc(-1 * var(--mt-content-gutter)) 12px;
  padding:7px var(--mt-content-gutter); border-bottom:1px solid var(--border);
  border-radius:var(--ui-radius,4px) var(--ui-radius,4px) 0 0; background:var(--panel);
}
.mt-stacked .mt-inspector-title { min-width:0; }
.mt-stacked .mt-inspector-title h4 { flex:none; font-weight:400; color:var(--text-dim); white-space:nowrap; }
.mt-key-filename { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; color:var(--text-dim); font-size:11px; }
.mt-inspector-actions { display:flex; flex:none; align-items:center; gap:10px; white-space:nowrap; }
.mt-editor .mt-crop-button { min-height:28px; padding:0 7px; border-color:var(--accent); color:var(--accent); font-size:11px; }
.mt-crop-button svg { width:13px; height:13px; }
.mt-editor .mt-delete.mt-delete-button {
  min-height:28px; padding:0 7px; border-color:color-mix(in srgb,var(--danger) 60%,var(--border));
  background:var(--panel); color:var(--danger);
}
.mt-editor .mt-delete.mt-delete-button:hover:not(:disabled) { background:color-mix(in srgb,var(--danger) 10%,var(--panel)); }
.mt-key-time { display:flex; align-items:center; gap:5px; font-size:11px; color:var(--text-dim); }
.mt-text-duration { color:var(--text-dim); font-size:11px; font-variant-numeric:tabular-nums; }
.mt-editor .mt-key-time input[type=number] { width:58px; max-width:58px; min-width:0; padding-inline:6px; }
@container (max-width:550px) {
  .mt-stacked .mt-inspector-heading:has(.mt-key-actions), .mt-inspector-actions.mt-key-actions { gap:5px; }
  .mt-stacked .mt-inspector-heading:has(.mt-key-actions) .mt-inspector-title :is(h4,.mt-key-filename) { display:none; }
  .mt-editor .mt-key-actions .mt-key-time input[type=number] { width:46px; max-width:46px; }
  .mt-editor .mt-key-actions :is(.mt-crop-button,.mt-delete.mt-delete-button) { padding-inline:5px; }
}
@container (max-width:510px) {
  .mt-stacked .mt-inspector-heading:has(.mt-text-duration) { column-gap:6px; }
  .mt-inspector-actions:has(.mt-text-duration) { gap:6px; }
}
@container (max-width:410px) {
  .mt-stacked .mt-inspector-title { gap:6px; }
  .mt-inspector-actions { gap:6px; }
  .mt-editor .mt-key-time input[type=number] { width:46px; max-width:46px; }
  .mt-stacked .mt-inspector-heading:has(.mt-time-stepper) .mt-inspector-title h4 { display:none; }
  .mt-editor .mt-time-stepper { --editor-time-value-width:31px; }
  .mt-stacked .mt-inspector-heading:has(.mt-key-actions) { flex-wrap:wrap; row-gap:5px; }
  .mt-stacked .mt-key-actions { flex-wrap:wrap; }
}
@container (max-width:365px) {
  .mt-stacked .mt-inspector-heading:has(.mt-text-duration) { flex-wrap:wrap; }
  .mt-inspector-actions:has(.mt-text-duration) { margin-left:auto; }
}
.mt-stacked .mt-gap { top:50%; transform:translateY(-50%); height:56px; background:none; }
.mt-stacked .mt-segment { top:8px; bottom:8px; height:auto; justify-content:flex-start; gap:6px; }
.mt-stacked .mt-segment strong {
  flex:1; min-height:0; align-content:safe center; text-align:center;
  font-size:13px; line-height:1.45; white-space:pre-wrap; overflow-wrap:anywhere; text-overflow:clip;
}
.mt-stacked .mt-segment .mt-inline { text-align:center; }
.mt-stacked .mt-segment small { flex:none; font-size:11px; text-align:center; }
.mt-stacked .mt-handle::after { height:clamp(18px,32%,34px); }
.mt-stacked .mt-key-track { container-type:inline-size; }
.mt-stacked .mt-key {
  --mt-key-offset:max(0px, calc(var(--mt-key-position) * 100cqw + var(--mt-key-width) - 100cqw));
  top:8px; bottom:8px; width:var(--mt-key-width); height:auto; padding:4px 0;
  transform:translateX(calc(-1 * var(--mt-key-offset)));
}
.mt-stacked .mt-key::before {
  content:''; position:absolute; inset:0 auto 0 clamp(0px,calc(var(--mt-key-offset) - 1px),calc(100% - 1px));
  width:1px; background:var(--accent); opacity:.38; pointer-events:none;
}
.mt-stacked :is(.mt-segment,.mt-key) {
  border:2px solid color-mix(in srgb,var(--accent) 40%,var(--border)); border-radius:var(--ui-radius,4px);
}
.mt-stacked :is(.mt-segment,.mt-key):hover { border-color:var(--accent); }
.mt-stacked :is(.mt-segment,.mt-key).selected { border-color:var(--mt-selection-border); background:var(--mt-selection-fill); box-shadow:none; }
.mt-stacked :is(.mt-segment,.mt-key).selected :is(strong,small,.mt-inline) { color:var(--mt-selection-text); opacity:1; }
.mt-stacked .mt-segment.selected .mt-handle::after { background:var(--mt-selection-border); }
.mt-stacked .mt-duration-grip.top {
  left:auto; right:0; width:auto; min-width:36px; height:18px; padding:0 4px;
  transform:none; background:var(--accent-strong); color:#fff; font-size:10px; font-weight:600;
}
.mt-stacked .mt-duration-grip.top::after { content:none; }
.mt-stacked .mt-key { background:var(--accent-soft); }
.mt-stacked .mt-key img { flex:1; width:100%; height:0; min-height:0; border:0; border-radius:0; box-shadow:none; object-position:left center; }
.mt-stacked .mt-key small { flex:none; line-height:1.2; }
@container (max-width:590px) {
  .mt-stacked .mt-toolbar { gap:5px; }
  .mt-stacked .mt-tools { --mt-tools-gap:4px; --mt-divider-space:10px; }
  .mt-stacked.mt-editor .mt-tools button { padding-inline:5px; }
  .mt-stacked .mt-duration { gap:3px; }
  .mt-stacked .mt-toolbar-heading { gap:4px; }
  .mt-stacked .mt-tool-full { display:none; }
  .mt-stacked .mt-tool-short { display:inline; }
}
@container (max-width:450px) {
  .mt-stacked .mt-timeline { --mt-key-width:56px; }
  .mt-stacked .mt-toolbar { gap:4px; }
  .mt-stacked.mt-editor .mt-tools button { padding-inline:3px; }
  .mt-stacked .mt-tools .mt-time-stepper { --editor-time-value-width:30px; }
  .mt-stacked .mt-toolbar-heading { gap:3px; }
}
.mt-stacked .mt-key-empty { position:absolute; top:50%; transform:translateY(-50%); line-height:1.55; }
.mt-split .mt-range { grid-column:2; grid-row:1; }
.mt-split .mt-description { grid-column:1; grid-row:1; }
.mt-stacked .mt-text-fields { display:flex; flex:1; flex-direction:column; align-items:stretch; gap:10px; min-height:0; overflow:auto; padding:2px; margin:-2px; }
.mt-stacked .mt-description { --mt-description-gutter:16px; flex:1; min-height:128px; gap:0; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); }
.mt-stacked .mt-description:focus-within { border-color:var(--accent); }
.mt-stacked .mt-text-fields .mt-description textarea { flex:1; min-height:50px; padding:13px var(--mt-description-gutter) 8px; border:0; border-radius:0; background:transparent; font-size:var(--mt-detail-font-size); line-height:1.6; resize:none; }
.mt-stacked .mt-text-fields .mt-description textarea::placeholder { color:var(--text-dim); font-size:inherit; opacity:1; }
.mt-stacked .mt-text-fields textarea:focus-visible { outline:none; }
.mt-description-footer { display:flex; flex:none; align-items:flex-end; justify-content:space-between; gap:10px; padding:12px var(--mt-description-gutter) 9px; border-top:1px solid var(--border); color:var(--text-dim); font-size:11px; }
.mt-description-examples { display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-width:0; }
.mt-description-examples span { margin-right:2px; }
.mt-description-count { flex:none; line-height:24px; white-space:nowrap; font-variant-numeric:tabular-nums; }
.mt-description-count.over-limit { color:var(--danger); }
.mt-editor .mt-description-examples button { min-height:24px; padding:1px 7px; border-color:color-mix(in srgb,var(--accent) 32%,var(--border)); color:var(--accent); font-size:11px; }
.mt-editor .mt-description-examples button:hover { border-color:var(--accent); background:var(--accent-soft); }
.mt-stacked .mt-key-fields { flex:1 1 0; min-height:0; align-items:flex-start; overflow:auto; }
.mt-stacked .mt-key-three-columns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) minmax(106px,1fr); grid-template-rows:minmax(92px,1fr); align-items:stretch; gap:8px; }
.mt-stacked .mt-key-fields > img { width:100%; height:100%; min-width:0; min-height:0; padding:4px; }
.mt-stacked .mt-key-three-columns > img { background:transparent; }
.mt-key-replacement { align-self:stretch; display:flex; flex-direction:column; }
.mt-key-cropping .keyframe-cropper { flex:1; align-self:stretch; min-width:0; }
.mt-crop-controls { align-self:stretch; display:flex; flex-direction:column; justify-content:center; gap:10px; flex:0 0 min(34%,170px); }
.mt-crop-controls p { margin:0; color:var(--text-dim); font-size:12px; }
.mt-crop-controls > div { display:flex; flex-wrap:wrap; gap:6px; }
.mt-editor .mt-replace-upload {
  flex:1; display:flex; flex-direction:column; justify-content:center; gap:6px; min-height:92px;
  width:100%; padding:10px; border:1px dashed var(--accent); background:var(--accent-soft); color:var(--text-dim); text-align:center;
}
.mt-editor .mt-replace-upload.drop-active:not(:disabled) { background:color-mix(in srgb,var(--accent) 8%,var(--accent-soft)); }
.mt-replace-upload svg { width:22px; height:22px; color:var(--accent); }
.mt-key-details .mt-replace-upload strong { color:var(--text); font-size:13px; font-weight:600; white-space:normal; }
.mt-replace-upload small { color:var(--text-dim); font-size:11px; }
@container (min-width:780px) {
  .mt-split { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); column-gap:16px; }
  .mt-split > :is(.mt-timeline-pane,.mt-details-pane) { display:contents; }
  .mt-split .mt-global-settings { grid-column:1/-1; }
  .mt-split .mt-heading { grid-column:1; }
  .mt-split .mt-track-pane { grid-column:1; grid-row:2; }
  .mt-split .mt-timeline { min-width:0; padding-right:16px; }
  .mt-split .mt-tracks { margin-left:16px; }
  .mt-split .mt-toolbar { flex-wrap:wrap; }
  .mt-split .mt-tools { margin-left:auto; }
  .mt-split .mt-inspector { grid-column:2; grid-row:2; display:flex; flex-direction:column; }
  .mt-split .mt-inspector-empty { flex:1; text-align:center; }
  .mt-split .mt-inspector :is(.mt-text-fields,.mt-key-fields) { display:grid; align-items:start; gap:12px; }
  .mt-split .mt-text-fields { grid-template-columns:minmax(0,1fr); }
  .mt-split .mt-key-fields { grid-template-columns:auto minmax(0,1fr); }
  .mt-split .mt-key-fields>.mt-field { grid-column:1/-1; width:100%; }
}
@media(max-width:700px) { .mt-heading { align-items:flex-start; }.mt-badge { display:none; }.mt-toolbar { flex-wrap:wrap; }.mt-tools { margin-left:auto; }.mt-text-fields { grid-template-columns:1fr; gap:10px; }.mt-tip { margin-left:0; }.mt-key-fields { gap:10px; flex-wrap:wrap; }.mt-key-fields>.mt-field { width:100%; }.mt-heading p { font-size:11px; } }
.mt-editor .mt-add-here { position:absolute; top:50%; transform:translate(-50%,-50%); z-index:3; background:var(--panel); border:1px dashed var(--accent); color:var(--accent); white-space:nowrap; cursor:pointer; }
.mt-editor .mt-inline { position:absolute; inset:4px; width:calc(100% - 8px); z-index:4; background:var(--panel); color:var(--text); border:1px solid var(--accent); padding:4px; }
</style>
