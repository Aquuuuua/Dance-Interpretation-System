<script>
const videoPeopleCache = new WeakMap()
const peoplePreviewWait = 4500
</script>

<script setup>
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { Check, Crop, Loading, Search, Upload, User } from '@element-plus/icons-vue'
import ActionTrimTimeline from './ActionTrimTimeline.vue'
import EditorToolIcon from './EditorToolIcon.vue'
import KeyframeImageCropper from './KeyframeImageCropper.vue'
import { findVideoPeople } from '../lib/motionGenerationApi'

const props = defineProps({ file: File, video: { type: Object, required: true }, maxSeconds: { type: Number, required: true }, workspace: Boolean,
  fps: { type: Number, default: 24 }, confidence: { type: Number, default: .5 },
})
const emit = defineEmits(['update:file', 'update:video', 'update:person'])
const input = ref(null), player = ref(null), track = ref(null), url = ref(''), error = ref('')
const current = ref(0), playing = ref(false), dropActive = ref(false)
const pendingRange = ref(null)
const finding = ref(false), searching = ref(false)
const detection = ref(null), availableDetection = ref(null), selectedPerson = ref(null)
const pendingPerson = ref(null), peopleList = ref(null)
const highlightedPerson = computed(() => pendingPerson.value ?? selectedPerson.value)
const pendingAutomaticSearch = ref(false)
let detectionController
const thumbnails = ref([])
const stage = ref(null), cropEditor = ref(null), cropFrame = ref('')
const stageSize = ref({ width: 0, height: 0 }), sourceSize = ref({ width: 0, height: 0 })
const fullFrame = { left: 0, top: 0, right: 1, bottom: 1 }
let cropOnLoad = false, stageObserver, playheadDrag, frameCallback
let dragging = false, thumbnailVideo = null
const tick = .05
const timeStep = .2
let frameStep = tick
const timeFields = [
  { edge: 'from', label: '开始时间' },
  { edge: 'to', label: '结束时间' },
]
const duration = computed(() => props.video.duration || 0)
const frames = computed(() => Math.max(1, Math.ceil(duration.value / tick)))
const range = computed(() => pendingRange.value || { from: +props.video.from || 0, to: +props.video.to || 0 })
const rangeStart = computed(() => Math.min(frames.value - 1, Math.round(range.value.from / tick)))
const rangeEnd = computed(() => Math.max(rangeStart.value, Math.min(frames.value - 1, Math.round(range.value.to / tick) - 1)))
const selected = computed(() => Math.max(0, range.value.to - range.value.from))
const invalidSelection = computed(() => !duration.value || selected.value < 1 || selected.value > props.maxSeconds + 1e-8 ||
  range.value.from < 0 || range.value.to > duration.value)
const scale = computed(() => Array.from({ length: 5 }, (_, i) => duration.value * i / 4))
const showTime = time => Number(time || 0).toFixed(2).replace(/\.?0+$/, '') || '0'
const lengthLabel = seconds => seconds >= 60 && seconds % 60 === 0 ? seconds / 60 + ' 分钟' : showTime(seconds) + ' 秒'
const framePercent = frame => (frame / frames.value * 100) + '%'
const pictureBounds = computed(() => props.video.crop || fullFrame)
const previewBounds = computed(() => pendingPerson.value == null ? pictureBounds.value : fullFrame)
const demoCrop = computed(() => sourceSize.value.height > sourceSize.value.width
  ? { left: .21, top: .24, right: .79, bottom: .98 }
  : { left: .2, top: .08, right: .8, bottom: .96 })
const demoCropStyle = computed(() => {
  const { left, top, right, bottom } = demoCrop.value
  return { left: left * 100 + '%', top: top * 100 + '%', width: (right - left) * 100 + '%', height: (bottom - top) * 100 + '%' }
})
const previewGeometry = computed(() => {
  const { width, height } = sourceSize.value
  const { left, top, right, bottom } = previewBounds.value
  const visibleWidth = width * (right - left)
  const visibleHeight = height * (bottom - top)
  if (!visibleWidth || !visibleHeight || !stageSize.value.width || !stageSize.value.height) return null
  const scale = Math.min(stageSize.value.width / visibleWidth, stageSize.value.height / visibleHeight)
  return {
    frame: { width: visibleWidth * scale + 'px', height: visibleHeight * scale + 'px' },
    video: { width: width * scale + 'px', height: height * scale + 'px', left: -left * width * scale + 'px', top: -top * height * scale + 'px' },
  }
})

const people = computed(() => detection.value?.people || [])
const peopleActionLabel = computed(() => {
  if (finding.value) return '查找中…'
  if (availableDetection.value) return '查看找到的人物'
  if (searching.value) return '查看演示人物'
  return detection.value ? '重新查找' : '查找人物'
})
const personLabels = computed(() => new Map(people.value.map(person => [person.id, person.number])))
const personBoxes = computed(() => {
  const result = detection.value
  if (!result?.overlay?.length || playing.value || cropFrame.value || pendingRange.value) return []
  const target = (current.value - result.from) * result.fps
  let low = 0, high = result.overlay.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (result.overlay[mid][0] < target) low = mid + 1
    else high = mid
  }
  const after = result.overlay[low], before = result.overlay[low - 1]
  const closest = !after || (before && target - before[0] < after[0] - target) ? before : after
  if (!closest || Math.abs(closest[0] - target) > result.fps * .15) return []
  const crop = previewBounds.value
  return closest[1].flatMap(([id, left, top, right, bottom]) => {
    const x = Math.max(left, crop.left), y = Math.max(top, crop.top)
    const width = Math.min(right, crop.right) - x, height = Math.min(bottom, crop.bottom) - y
    if (width <= 0 || height <= 0) return []
    return [{ id, style: {
      left: (x - crop.left) / (crop.right - crop.left) * 100 + '%',
      top: (y - crop.top) / (crop.bottom - crop.top) * 100 + '%',
      width: width / (crop.right - crop.left) * 100 + '%',
      height: height / (crop.bottom - crop.top) * 100 + '%',
    } }]
  })
})
function cancelPeopleSearch() {
  detectionController?.abort()
  detectionController = null
  finding.value = false
  searching.value = false
}
watch(() => [pendingAutomaticSearch.value, props.file, duration.value, sourceSize.value.width],
  () => {
    if (!pendingAutomaticSearch.value || !props.file || !duration.value || !sourceSize.value.width) return
    pendingAutomaticSearch.value = false
    void searchPeople()
  }, { flush: 'post' })
function showDetection(result) {
  detection.value = result
  availableDetection.value = null
  updatePerson(null)
  videoPeopleCache.set(props.file, {
    result, selected: null, fps: props.fps, confidence: props.confidence,
    expires: result.demo ? Infinity : Date.now() + 30 * 60 * 1000,
  })
}
function showAvailablePeople() {
  setCrop(fullFrame)
  showDetection(availableDetection.value)
}
function onPeopleAction() {
  if (searching.value && detection.value?.demo) {
    peopleList.value?.querySelector('button')?.focus()
    return
  }
  void searchPeople()
}
async function searchPeople() {
  if (!props.file || !duration.value || !sourceSize.value.width || cropFrame.value || pendingRange.value || searching.value) return
  if (availableDetection.value) {
    showAvailablePeople()
    return
  }
  pause()
  detection.value = null
  updatePerson(null)
  const file = props.file
  const controller = new AbortController()
  detectionController = controller
  finding.value = true
  searching.value = true
  let deadline
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15 * 60 * 1000)])
  const request = findVideoPeople(file, { from: 0, to: duration.value },
    { fps: props.fps, confidence: props.confidence }, signal)
    .then(result => result?.id && result.people?.length ? result : null, () => null)
  try {
    const [initialResult] = await Promise.all([
      Promise.race([request, new Promise(resolve => { deadline = setTimeout(resolve, peoplePreviewWait) })]),
      new Promise(resolve => setTimeout(resolve, 450)),
    ])
    if (controller.signal.aborted) return
    finding.value = false
    if (initialResult) {
      setCrop(fullFrame)
      showDetection(initialResult)
      return
    }
    showDetection({ demo: true, people: [{ id: 1, number: 1, time: range.value.from }] })
    const result = await request
    if (!result || controller.signal.aborted) return
    if (selectedPerson.value || pendingPerson.value != null || cropFrame.value || pendingRange.value) {
      availableDetection.value = result
      const cached = videoPeopleCache.get(file)
      cached.available = result
      cached.expires = Date.now() + 30 * 60 * 1000
    } else {
      setCrop(fullFrame)
      showDetection(result)
    }
  } finally {
    clearTimeout(deadline)
    if (detectionController === controller) {
      finding.value = false
      searching.value = false
      detectionController = null
    }
  }
}
function updatePerson(person) {
  pendingPerson.value = null
  selectedPerson.value = person?.id ?? null
  emit('update:person', person ? {
    detectionId: detection.value.id, personId: person.id, number: person.number, demo: !!detection.value.demo,
  } : null)
}
function personFrame(person, time) {
  const result = detection.value
  let closest = null, closestInRange = null
  for (const [frame, boxes] of result.overlay || []) {
    const box = boxes.find(([id]) => id === person.id)
    if (!box) continue
    const frameTime = result.from + frame / result.fps
    const distance = Math.abs(frameTime - time)
    const match = { time: frameTime, box, distance }
    if (!closest || distance < closest.distance) closest = match
    if (frameTime >= range.value.from && frameTime < range.value.to &&
        (!closestInRange || distance < closestInRange.distance)) closestInRange = match
  }
  if (closest?.distance <= .15) return closest
  return closestInRange || closest
}
function suggestedCrop(person) {
  if (detection.value.demo) return { bounds: demoCrop.value, time: range.value.from }
  const frame = personFrame(person, current.value)
  if (!frame) return { bounds: fullFrame, time: person.time }
  const [, left, top, right, bottom] = frame.box
  const padX = Math.max(.025, (right - left) * .2)
  const padY = Math.max(.025, (bottom - top) * .1)
  return {
    bounds: {
      left: Math.max(0, left - padX), top: Math.max(0, top - padY),
      right: Math.min(1, right + padX), bottom: Math.min(1, bottom + padY),
    },
    time: frame.time,
  }
}
function choosePerson(id, jump = true) {
  const person = people.value.find(item => item.id === id)
  if (!person || finding.value || cropFrame.value) return
  pendingPerson.value = id
  if (jump) seek(personFrame(person, person.time)?.time ?? person.time)
}
function applyPerson() {
  const person = people.value.find(item => item.id === pendingPerson.value)
  if (!person || finding.value || cropFrame.value) return
  const suggestion = suggestedCrop(person)
  setCrop(suggestion.bounds)
  updatePerson(person)
  seek(suggestion.time)
  const cached = videoPeopleCache.get(props.file)
  if (cached) cached.selected = person.id
}

watch(() => [props.file, props.fps, props.confidence], ([file, fps, confidence]) => {
  cancelPeopleSearch()
  const cached = props.workspace && file && videoPeopleCache.get(file)
  if (cached && cached.fps === fps && cached.confidence === confidence && Date.now() < cached.expires) {
    detection.value = cached.result
    availableDetection.value = cached.available || null
    let personId = cached.selected
    if (props.video.personId != null) {
      const sameDetection = props.video.detectionId === cached.result.id && !!props.video.demo === !!cached.result.demo
      personId = sameDetection ? props.video.personId : null
    }
    updatePerson(cached.result.people.find(person => person.id === personId))
  } else {
    detection.value = null
    availableDetection.value = null
    updatePerson(null)
  }
  pendingAutomaticSearch.value = !!(props.workspace && file && !detection.value)
  stopThumbnailCapture()
  thumbnails.value = []
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = file ? URL.createObjectURL(file) : ''
  current.value = 0
  pendingRange.value = null
  cropFrame.value = ''
  sourceSize.value = { width: 0, height: 0 }
  frameStep = tick
}, { immediate: true })
watch(() => props.video.crop, () => {
  if (props.workspace && player.value?.currentSrc === url.value && player.value.readyState >= 1 && duration.value > 0) {
    captureThumbnails(player.value, duration.value)
  }
})
onMounted(() => {
  stageObserver = new ResizeObserver(([entry]) => { stageSize.value = entry.contentRect })
  stageObserver.observe(stage.value)
})
onBeforeUnmount(() => {
  cancelPeopleSearch()
  stageObserver?.disconnect()
  stopFrameTracking()
  stopThumbnailCapture()
  if (url.value) URL.revokeObjectURL(url.value)
})
function stopFrameTracking() {
  if (frameCallback !== undefined) player.value?.cancelVideoFrameCallback?.(frameCallback)
  frameCallback = undefined
}
function pause() { player.value?.pause(); playing.value = false; stopFrameTracking() }
function chooseVideo() { input.value?.click() }
const editingSelection = computed(() => !!cropFrame.value || !!pendingRange.value || finding.value || pendingPerson.value != null)
defineExpose({ pause, chooseVideo, applyCrop, editingSelection })
onDeactivated(() => { pause(); cancelPeopleSearch() })
onActivated(() => {
  if (props.workspace && props.file && !detection.value && !finding.value) pendingAutomaticSearch.value = true
})

function pickVideo(file) {
  if (!file) return
  if (!/\.(mp4|mov|webm|m4v)$/i.test(file.name)) { error.value = '请选择 MP4、MOV 或 WebM 视频。'; return }
  pause()
  error.value = ''
  cropOnLoad = !props.workspace
  const timing = file.name === props.video.name ? {} : { from: 0, to: 0 }
  emit('update:video', { ...props.video, ...timing, name: file.name, duration: 0, crop: null })
  emit('update:file', file)
}
function onPick(event) {
  pickVideo(event.target.files?.[0])
  event.target.value = ''
}
function onDrop(event) {
  dropActive.value = false
  pickVideo(event.dataTransfer.files?.[0])
}
function onMetadata(event) {
  const video = event.target
  const length = video.duration
  if (!Number.isFinite(length)) return
  sourceSize.value = { width: video.videoWidth, height: video.videoHeight }
  const from = props.video.from < length ? +props.video.from : 0
  const allowedEnd = Math.min(length, from + props.maxSeconds)
  const to = props.video.to > from ? Math.min(+props.video.to, allowedEnd) : allowedEnd
  emit('update:video', { ...props.video, duration: length, from, to })
  if (props.workspace && length > 0) captureThumbnails(video, length)
}
function openCrop() {
  const video = player.value
  if (!video || video.readyState < 2 || !video.videoWidth) {
    cropOnLoad = true
    return
  }
  cropOnLoad = false
  pause()
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) return
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  cropFrame.value = canvas.toDataURL('image/jpeg', .9)
}
function applyCrop() {
  const bounds = cropEditor.value?.getBounds()
  if (!bounds) return
  setCrop(bounds)
  cropFrame.value = ''
}
function setCrop(bounds) {
  if (!Object.keys(fullFrame).some(key => bounds[key] !== pictureBounds.value[key])) return
  const cropped = Object.keys(fullFrame).some(key => bounds[key] !== fullFrame[key])
  emit('update:video', { ...props.video, crop: cropped ? bounds : null })
}
function stopThumbnailCapture() {
  if (!thumbnailVideo) return
  const video = thumbnailVideo
  thumbnailVideo = null
  video.onloadedmetadata = video.onseeked = video.onerror = null
  video.removeAttribute('src')
  video.load()
}
function captureThumbnails(source, length) {
  stopThumbnailCapture()
  const { left, top, right, bottom } = pictureBounds.value
  const width = source.videoWidth * (right - left), height = source.videoHeight * (bottom - top)
  const aspect = width / Math.max(1, height)
  const tileWidth = Math.max(28, Math.min(88, 60 * aspect))
  const count = Math.max(8, Math.min(24, Math.ceil((track.value?.clientWidth || 480) / tileWidth)))
  thumbnails.value = Array.from({ length: count }, (_, index) => ({
    time: Math.min(length * (index + .5) / count, Math.max(0, length - .01)), image: '',
  }))
  const preview = document.createElement('video')
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.min(128, Math.round(80 * aspect)))
  canvas.height = Math.max(1, Math.round(canvas.width / (aspect || 1)))
  const context = canvas.getContext('2d')
  if (!context) return
  let index = 0
  thumbnailVideo = preview
  preview.preload = 'auto'
  preview.muted = true
  preview.playsInline = true
  preview.onloadedmetadata = () => { preview.currentTime = thumbnails.value[0].time }
  preview.onseeked = () => {
    if (thumbnailVideo !== preview) return
    context.drawImage(preview, left * source.videoWidth, top * source.videoHeight, width, height, 0, 0, canvas.width, canvas.height)
    thumbnails.value[index].image = canvas.toDataURL('image/jpeg', .76)
    index += 1
    if (index < count) preview.currentTime = thumbnails.value[index].time
    else stopThumbnailCapture()
  }
  preview.onerror = stopThumbnailCapture
  preview.src = url.value
}
function updateTime() {
  if (!player.value) return
  if (!player.value.paused && player.value.currentTime >= range.value.to && !invalidSelection.value) {
    pause()
    player.value.currentTime = range.value.to
  }
  current.value = player.value.currentTime
}
function seek(time) {
  if (!player.value || !duration.value) return
  pause()
  player.value.currentTime = Math.max(0, Math.min(duration.value, time))
  current.value = player.value.currentTime
}
function seekTrimFrame(frame, edge) {
  seek((frame + (edge === 'end' ? 1 : 0)) * tick)
}
function trackFrameDuration() {
  const video = player.value
  if (!video?.requestVideoFrameCallback) return
  stopFrameTracking()
  let last
  const sample = (_, frame) => {
    if (video.paused) return
    if (last && !video.seeking) {
      const interval = (frame.mediaTime - last.mediaTime) / (frame.presentedFrames - last.presentedFrames)
      if (interval >= 1 / 120 && interval <= .15) frameStep = interval
    }
    last = frame
    frameCallback = video.requestVideoFrameCallback(sample)
  }
  frameCallback = video.requestVideoFrameCallback(sample)
}
function stepFrame(direction) {
  seek(current.value + direction * frameStep)
}
function grabPlayhead(event) {
  if (event.button !== 0) return
  const { left, width } = track.value.getBoundingClientRect()
  playheadDrag = { id: event.pointerId, left, width }
  event.currentTarget.setPointerCapture(event.pointerId)
}
function movePlayhead(event) {
  if (playheadDrag?.id !== event.pointerId) return
  seek((event.clientX - playheadDrag.left) / playheadDrag.width * duration.value)
}
function releasePlayhead(event) {
  if (playheadDrag?.id === event.pointerId) playheadDrag = null
}
async function toggleSelection() {
  if (!player.value || invalidSelection.value) return
  if (playing.value) { pause(); return }
  player.value.currentTime = range.value.from
  try { await player.value.play(); playing.value = true }
  catch { error.value = '当前视频无法播放，请重新选择文件。' }
}
function setRange({ start, end }) {
  const from = Number((start * tick).toFixed(3))
  const to = Math.min(duration.value, Number(((end + 1) * tick).toFixed(3)))
  if (dragging) pendingRange.value = { from, to }
  else emit('update:video', { ...props.video, from, to })
}
function commitRange() {
  dragging = false
  if (!pendingRange.value) return
  emit('update:video', { ...props.video, ...pendingRange.value })
  pendingRange.value = null
}
function setBoundary(key, event) {
  const raw = event.target.value
  const time = raw === '' ? '' : Number(raw)
  emit('update:video', { ...props.video, [key]: time })
  if (Number.isFinite(time)) seek(time)
}
function steppedBoundary(edge, delta) {
  const { from, to } = props.video
  if (!duration.value || from === '' || to === '' || !Number.isFinite(+from) || !Number.isFinite(+to)) return null
  const next = Number((+props.video[edge] + delta).toFixed(3))
  return validBoundary(edge, next) ? next : null
}
function validBoundary(edge, time) {
  const { from, to } = range.value
  const length = Number((edge === 'from' ? to - time : time - from).toFixed(3))
  return time >= 0 && time <= duration.value && length >= 1 && length <= props.maxSeconds
}
function stepBoundary(edge, delta) {
  const next = steppedBoundary(edge, delta)
  if (next === null) return
  emit('update:video', { ...props.video, [edge]: next })
  seek(next)
}
function markBoundary(edge) {
  const next = Number(current.value.toFixed(3))
  if (validBoundary(edge, next)) emit('update:video', { ...props.video, [edge]: next })
}
</script>

<template>
  <section class="video-motion-editor" :class="{ 'is-workspace': workspace }" aria-label="视频选段编辑器">
    <input ref="input" type="file" accept=".mp4,.mov,.webm,.m4v" hidden @change="onPick">
    <section class="video-source-panel" aria-label="视频素材">
      <header class="video-editor-heading">
        <div><h3>视频素材</h3><p v-if="video.name" :title="video.name">{{ video.name }}</p></div>
        <div v-if="file" class="video-source-actions">
          <button v-if="workspace && !cropFrame" type="button" class="btn small video-action"
            :disabled="!duration || !!pendingRange || finding" :aria-busy="finding" @click="onPeopleAction">
            <Search aria-hidden="true" />{{ peopleActionLabel }}
          </button>
          <button v-if="cropFrame" type="button" class="btn small" @click="cropFrame = ''">取消</button>
          <button v-if="cropFrame" type="button" class="btn small primary" @click="applyCrop">应用裁剪</button>
          <button v-else-if="!workspace" type="button" class="btn small video-action" :disabled="finding || !duration || pendingPerson != null" @click="openCrop">
            <Crop aria-hidden="true" />裁剪画面
          </button>
          <button type="button" class="btn small video-action" @click="chooseVideo">
            <Upload aria-hidden="true" />更换视频
          </button>
        </div>
      </header>
      <div ref="stage" class="video-stage" :class="{ 'drop-active': dropActive }"
        @dragover.prevent="dropActive = true" @dragleave="dropActive = false" @drop.prevent="onDrop">
        <div v-if="url" v-show="!cropFrame" class="video-preview-frame" :style="previewGeometry?.frame">
          <video ref="player" :src="url" :style="previewGeometry?.video" playsinline preload="auto"
            @loadedmetadata="onMetadata" @loadeddata="cropOnLoad && openCrop()" @seeked="cropOnLoad && openCrop()" @timeupdate="updateTime"
            @playing="trackFrameDuration" @pause="pause" @ended="pause"
            @error="error = '浏览器无法预览此视频，请换用 MP4 或 WebM 文件。'" />
          <button v-for="box in personBoxes" :key="box.id" type="button" class="video-person-box"
            :style="box.style" :class="{ selected: box.id === highlightedPerson }"
            :aria-label="'选择画面中的人物 ' + personLabels.get(box.id)" :aria-pressed="box.id === highlightedPerson" @click="choosePerson(box.id, false)">
            <span>{{ personLabels.get(box.id) }}</span>
          </button>
          <span v-if="detection?.demo && pendingPerson != null" class="video-demo-outline" :style="demoCropStyle" aria-hidden="true"></span>
        </div>
        <button v-else class="video-upload-target" type="button" :aria-label="video.name ? '重新选择原视频' : '上传视频'" @click="chooseVideo">
          <Upload aria-hidden="true" />
          <strong>{{ video.name ? '重新选择原视频' : '上传视频' }}</strong>
          <small>点击选择或拖入视频，支持 MP4、MOV、WebM、M4V</small>
        </button>
        <KeyframeImageCropper v-if="cropFrame" ref="cropEditor" class="video-cropper" :source="cropFrame"
          :name="video.name" :initial-bounds="video.crop" label="视频画面裁剪区" />
        <span v-if="url && !cropFrame" class="video-position">{{ showTime(current) }} / {{ showTime(duration) }} 秒</span>
        <div v-if="detection?.demo && !cropFrame" class="video-demo-overlay">
          <button v-if="pendingPerson != null" type="button" class="video-demo-marker" @click="applyPerson">
            <Check aria-hidden="true" />应用演示人物
          </button>
          <span v-else-if="selectedPerson != null" class="video-demo-marker">
            <Check aria-hidden="true" />已应用演示人物
          </span>
          <button v-else type="button" class="video-demo-marker" @click="choosePerson(people[0].id)">
            <User aria-hidden="true" />选择演示人物
          </button>
        </div>
        <div v-if="finding" class="video-search-overlay" role="status">
          <div class="video-search-status">
            <Loading aria-hidden="true" />
            <strong>正在查找视频中的人物…</strong>
          </div>
        </div>
      </div>
      <section v-if="workspace && people.length" class="video-people" aria-label="可提取人物">
        <p v-if="pendingPerson != null" role="status">
          {{ detection.demo ? '演示人物' : '人物 ' + personLabels.get(pendingPerson) }}已选中 · 待应用
        </p>
        <p v-else-if="detection.demo" role="status">{{ selectedPerson != null ? '已应用演示裁剪，可继续提取' : '可用演示人物继续裁剪和提取' }}</p>
        <p v-else role="status">{{ selectedPerson != null ? '已应用人物 ' + personLabels.get(selectedPerson) : '找到 ' + people.length + ' 位人物' }}</p>
        <div class="video-people-row">
          <div ref="peopleList" class="video-people-list">
            <button v-for="person in people" :key="person.id" type="button" class="video-person-card"
              :aria-pressed="highlightedPerson === person.id" :disabled="!!cropFrame" @click="choosePerson(person.id)">
              <img v-if="person.thumbnail" :src="person.thumbnail" alt="">
              <span v-else-if="detection.demo" class="video-person-avatar"><User aria-hidden="true" /></span>
              <span>{{ detection.demo ? '演示人物' : '人物 ' + person.number }}<small>{{ showTime(person.time) }} 秒</small></span>
            </button>
          </div>
          <button type="button" class="btn small primary video-apply-person"
            :disabled="pendingPerson == null || !!cropFrame" @click="applyPerson"><Check aria-hidden="true" />应用人物</button>
        </div>
      </section>
      <p v-if="error" class="video-error" role="alert">{{ error }}</p>
    </section>
    <section class="video-timing" :class="{ 'is-locked': finding }" :inert="finding" aria-label="视频裁剪">
      <header class="video-trim-heading">
        <h3>裁剪选段</h3>
        <div class="video-timing-fields">
          <div v-for="field in timeFields" :key="field.edge" class="video-time-field">
            <span>{{ field.edge === 'from' ? '起点' : '终点' }}</span>
            <div class="editor-time-stepper">
              <button type="button" :aria-label="'减少' + field.label + ' 0.2 秒'"
                :disabled="finding || steppedBoundary(field.edge, -timeStep) === null" @click="stepBoundary(field.edge, -timeStep)">−</button>
              <input type="number" :aria-label="field.label + '（秒）'" min="0" step=".01" :value="range[field.edge]"
                :max="field.edge === 'from' ? duration : Math.min(duration, range.from + maxSeconds)" :disabled="finding || !duration"
                @change="setBoundary(field.edge, $event)" @keydown.up.prevent="stepBoundary(field.edge, timeStep)"
                @keydown.down.prevent="stepBoundary(field.edge, -timeStep)">
              <button type="button" :aria-label="'增加' + field.label + ' 0.2 秒'"
                :disabled="finding || steppedBoundary(field.edge, timeStep) === null" @click="stepBoundary(field.edge, timeStep)">+</button>
            </div>
          </div>
          <div class="video-selection-summary">
            <span class="video-selected"><span>已选 </span><b>{{ lengthLabel(selected) }}</b></span>
            <span class="video-selection-limit">最大 {{ lengthLabel(maxSeconds) }}</span>
          </div>
          <button class="btn small video-action video-preview-top" type="button"
            :disabled="finding || invalidSelection || !!cropFrame" @click="toggleSelection">
            {{ playing ? '暂停' : '预览选段' }}
          </button>
        </div>
      </header>
      <div class="video-editing">
        <div ref="track" class="video-track" @pointerdown.capture="dragging = !!$event.target.closest('.band')"
          @pointerup="commitRange" @pointercancel="commitRange" @lostpointercapture="commitRange">
          <div class="video-scale" aria-hidden="true"><span v-for="(time, i) in scale" :key="i">{{ duration ? showTime(time) + 's' : '–' }}</span></div>
          <ActionTrimTimeline class="video-trim-track" :frames="frames" :frame-time="tick" :start="rangeStart" :end="rangeEnd"
            :cursor="Math.round(current / tick)" :disabled="finding || !duration" :range-visible="!!duration" :show-toolbar="false"
            :max-range-frames="Math.round(maxSeconds / tick)" @range="setRange" @seek="seekTrimFrame">
            <template v-if="workspace" #waveform>
              <div class="video-track-surface" aria-hidden="true">
                <div v-for="frame in thumbnails" :key="frame.time" class="video-track-frame">
                  <img v-if="frame.image" :src="frame.image" alt="">
                </div>
                <template v-if="thumbnails.length">
                  <i class="video-track-shade" :style="{ width: framePercent(rangeStart) }"></i>
                  <i class="video-track-shade after" :style="{ left: framePercent(rangeEnd + 1) }"></i>
                </template>
              </div>
            </template>
          </ActionTrimTimeline>
          <div v-if="duration" class="video-playhead" :style="{ left: Math.min(100, current / duration * 100) + '%' }" aria-hidden="true">
            <span title="拖动播放头" @pointerdown.prevent.stop="grabPlayhead" @pointermove="movePlayhead" @lostpointercapture="releasePlayhead"></span>
          </div>
        </div>
        <div class="video-tool-row">
          <div class="video-frame-tools" role="group" aria-label="逐帧和选段工具">
            <button type="button" class="btn small" aria-label="前进一帧" title="前进一帧"
              :disabled="finding || !duration || !!cropFrame || current >= duration" @click="stepFrame(1)"><EditorToolIcon name="nextFrame" /><span>前进一帧</span></button>
            <button type="button" class="btn small" aria-label="后退一帧" title="后退一帧"
              :disabled="finding || !duration || !!cropFrame || current <= 0" @click="stepFrame(-1)"><EditorToolIcon name="previousFrame" /><span>后退一帧</span></button>
            <button type="button" class="btn small" aria-label="设为起点" title="设为起点"
              :disabled="finding || !duration || !!cropFrame || !validBoundary('from', current)" @click="markBoundary('from')"><EditorToolIcon name="trimStart" /><span>设为起点</span></button>
            <button type="button" class="btn small" aria-label="设为终点" title="设为终点"
              :disabled="finding || !duration || !!cropFrame || !validBoundary('to', current)" @click="markBoundary('to')"><EditorToolIcon name="trimEnd" /><span>设为终点</span></button>
          </div>
          <button class="btn small video-action video-preview-bottom" type="button"
            :disabled="finding || invalidSelection || !!cropFrame" @click="toggleSelection">
            {{ playing ? '暂停' : '预览选段' }}
          </button>
        </div>
      </div>
    </section>
  </section>
</template>

<style scoped>
.video-motion-editor { display:grid; gap:14px; container:video-editor / inline-size; }
.video-source-panel,.video-editing { display:grid; gap:10px; min-width:0; }
.video-motion-editor .btn { width:auto; white-space:nowrap; }
.video-editor-heading, .video-trim-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.video-editor-heading > div, .video-trim-heading > div { min-width:0; }
.video-editor-heading h3,.video-trim-heading h3 { margin:0; font-size:13px; font-weight:600; white-space:nowrap; }
.video-editor-heading p, .video-trim-heading p { margin:4px 0 0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; color:var(--text-dim); }
.video-stage { position:relative; display:grid; place-items:center; min-height:220px; overflow:hidden; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel-2); }
.video-stage.drop-active { outline:2px solid var(--accent); }
.video-preview-frame { position:relative; overflow:hidden; }
.video-preview-frame video { position:absolute; display:block; max-width:none; max-height:none; background:#111827; }
.video-person-box { position:absolute; z-index:1; padding:0; border:2px solid #a4c4fc; background:transparent; cursor:pointer; }
.video-person-box.selected { border-color:#57e2a4; box-shadow:0 0 0 1px #0d3326; }
.video-person-box span { position:absolute; top:0; left:0; min-width:17px; padding:2px; background:#18417a; color:white; font-size:10px; }
.video-person-box.selected span { background:#136243; }
.video-people { display:grid; gap:6px; flex:none; padding:8px 12px; background:var(--panel); border-top:1px solid var(--border); }
.video-people p { margin:0; color:var(--text-dim); font-size:12px; }
.video-search-overlay {
  position:absolute; z-index:3; inset:0; display:grid; place-items:center; padding:12px;
  background:rgba(9,22,21,.38); backdrop-filter:blur(10px) saturate(.82);
}
.video-search-status {
  display:grid; justify-items:center; gap:12px; padding:18px 24px; border:1px solid rgba(255,255,255,.28);
  border-radius:12px; background:rgba(16,38,35,.58); box-shadow:0 12px 32px rgba(0,0,0,.24);
  color:#f4fbf8; font-size:14px; text-align:center;
}
.video-search-status svg { width:26px; height:26px; color:#8bf0b9; animation:video-search-spin .95s linear infinite; }
@keyframes video-search-spin { to { transform:rotate(360deg); } }
@media (prefers-reduced-motion:reduce) { .video-search-status svg { animation:none; } }
.video-people-row { display:flex; align-items:center; gap:8px; }
.video-people-list { display:flex; flex:1; min-width:0; gap:6px; overflow-x:auto; padding:2px; }
.video-apply-person.btn { flex:none; gap:5px; }
.video-apply-person svg,.video-demo-marker svg { width:14px; height:14px; flex:none; }
.video-demo-overlay { position:absolute; top:8px; right:8px; z-index:2; }
.video-demo-outline {
  position:absolute; border:2px dashed #8bf0b9; border-radius:var(--ui-radius,4px);
  box-shadow:0 0 0 100vmax rgba(8,20,18,.32); pointer-events:none;
}
.video-demo-marker {
  display:inline-flex; align-items:center; gap:6px; min-height:32px; padding:5px 10px;
  border:1px solid rgba(159,240,199,.55); border-radius:var(--ui-radius,4px);
  background:#193d33; color:#ecfff6; box-shadow:0 2px 10px rgba(0,0,0,.3);
  font:inherit; font-size:12px; font-weight:600;
}
button.video-demo-marker { cursor:pointer; }
button.video-demo-marker:hover { background:#245746; }
.video-person-avatar {
  display:grid; place-items:center; width:36px; height:40px; border-radius:3px;
  background:var(--accent-soft); color:var(--accent);
}
.video-person-avatar svg { width:18px; height:18px; }
.video-person-card { display:flex; flex:none; align-items:center; gap:6px; padding:3px 7px 3px 3px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel-2); color:var(--text); font-size:12px; text-align:left; cursor:pointer; }
.video-person-card[aria-pressed=true] { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
.video-person-card img { width:36px; height:40px; object-fit:contain; background:#111827; }
.video-person-card small { display:block; color:var(--text-dim); font-size:10px; }
.video-cropper { position:absolute; inset:0; min-width:0; min-height:0; border:0; border-radius:0; }
.video-source-actions { display:flex; flex:none; align-items:center; gap:6px; }
.video-source-actions .video-action { gap:5px; }
.video-source-actions .video-action svg { width:14px; height:14px; flex:none; }
.video-position { position:absolute; top:8px; left:8px; padding:4px 6px; border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text-dim); font-size:11px; font-variant-numeric:tabular-nums; pointer-events:none; }
.video-stage:has(.video-upload-target) { padding:12px; border:0; background:transparent; }
.video-stage.drop-active:has(.video-upload-target) { outline:0; }
.video-upload-target {
  display:grid; flex:1; align-self:stretch; place-content:center; justify-items:center; gap:6px; min-height:92px; width:100%;
  padding:10px; border:1px dashed var(--accent); border-radius:var(--ui-radius,4px);
  background:var(--accent-soft); color:var(--text-dim); font:inherit; text-align:center; cursor:pointer;
}
.video-stage.drop-active .video-upload-target,.video-upload-target:hover { background:color-mix(in srgb,var(--accent) 8%,var(--accent-soft)); }
.video-upload-target svg { width:22px; height:22px; color:var(--accent); }
.video-upload-target strong { color:var(--text); font-size:13px; font-weight:600; }
.video-upload-target small { font-size:11px; }
.video-timing { display:grid; gap:10px; padding:12px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); }
.video-timing.is-locked { opacity:.55; }
.video-selection-summary {
  display:flex; flex:none; align-items:center; gap:6px; padding:4px 6px;
  border-radius:var(--ui-radius,4px); background:var(--accent-soft);
  color:var(--accent); font-size:11px; white-space:nowrap;
}
.video-selection-limit { padding-inline-start:6px; border-inline-start:1px solid var(--border); color:var(--text-dim); }
.video-scale { display:flex; justify-content:space-between; color:var(--text-dim); font-size:10px; font-variant-numeric:tabular-nums; }
.video-trim-heading,.video-timing-fields { gap:6px; }
.video-timing-fields { display:flex; align-items:center; margin-inline-start:auto; }
.video-time-field { display:flex; align-items:center; gap:4px; color:var(--text-dim); font-size:11px; white-space:nowrap; }
.video-time-field .editor-time-stepper { --editor-time-value-width:40px; }
.video-time-field input:disabled { opacity:.6; }
.video-action.btn { flex:none; align-self:center; padding:0 10px; border-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
.video-action.btn:hover:not(:disabled) { filter:brightness(.98); }
.video-preview-bottom { display:none; }
.video-track { position:relative; isolation:isolate; }
.video-trim-track :deep(.playhead) { display:none; }
.video-playhead { position:absolute; z-index:2; inset-block:0; width:1px; background:#e99038; pointer-events:none; }
.video-playhead > span { position:absolute; top:0; left:50%; width:19px; height:18px; transform:translateX(-50%); pointer-events:auto; touch-action:none; cursor:ew-resize; }
.video-playhead > span::before { content:''; position:absolute; top:0; left:50%; width:11px; height:12px; transform:translateX(-50%); background:#e99038; clip-path:polygon(0 0,100% 0,100% 60%,50% 100%,0 60%); }
.video-playhead > span:active { cursor:grabbing; }
.video-tool-row,.video-frame-tools { display:flex; justify-content:flex-end; gap:6px; }
.video-frame-tools .btn { display:inline-flex; align-items:center; justify-content:center; gap:4px; min-height:28px; padding:0 6px; color:var(--accent); font-size:11px; }
.video-frame-tools svg { width:13px; height:13px; }
.video-error { margin:0; color:var(--danger); font-size:12px; }
.video-motion-editor.is-workspace { grid-template-rows:minmax(296px,1fr) auto; min-height:0; min-width:0; overflow:auto; }
.is-workspace :is(.video-source-panel,.video-timing) { display:flex; flex-direction:column; gap:0; min-height:0; padding:0; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--motion-editor-surface,var(--panel-2)); overflow:hidden; }
.is-workspace :is(.video-editor-heading,.video-trim-heading) { flex:none; min-height:43px; padding:8px 12px; border-bottom:1px solid var(--border); background:var(--panel); }
.is-workspace .video-editor-heading > div:first-child { display:flex; align-items:center; gap:8px; }
.is-workspace .video-editor-heading p { margin:0; }
.is-workspace .video-stage { position:relative; flex:1; min-height:0; border:0; border-radius:0; }
.is-workspace .video-stage:has(video) { background:#111827; }
.is-workspace .video-error { padding:6px 12px; }
.is-workspace .video-editing { display:flex; flex:1; flex-direction:column; min-height:0; padding:12px; overflow:auto; }
.is-workspace .video-track,.is-workspace .video-trim-track { display:flex; flex:1; flex-direction:column; }
.is-workspace .video-trim-track :deep(.track) { min-height:66px; }
.is-workspace .video-scale { flex:none; padding:5px 8px; border:1px solid var(--border); background:var(--panel-2); }
.video-track-surface { position:absolute; inset:0; display:flex; overflow:hidden; pointer-events:none; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:repeating-linear-gradient(to right,var(--panel) 0 25%,var(--panel-2) 25% 50%); }
.video-track-frame { flex:1; min-width:0; border-right:1px solid var(--border); background:#111827; }
.video-track-frame:last-of-type { border-right:0; }
.video-track-frame img { display:block; width:100%; height:100%; object-fit:contain; }
.video-track-shade { position:absolute; inset-block:0; left:0; background:rgba(15,23,42,.55); }
.video-track-shade.after { right:0; }
@container video-editor (max-width:550px) {
  .video-preview-top { display:none; }
  .video-preview-bottom { display:inline-flex; }
}
@container video-editor (max-width:480px) {
  .is-workspace .video-trim-heading { padding-inline:8px; gap:4px; }
  .video-timing-fields { gap:4px; }
  .video-time-field .editor-time-stepper { --editor-time-button-width:14px; }
}
@container video-editor (max-width:435px) {
  .video-selection-summary { display:grid; gap:3px; text-align:end; line-height:1.15; }
  .video-selection-limit { padding-inline-start:0; padding-block-start:3px; border-inline-start:0; border-block-start:1px solid var(--border); }
}
@container video-editor (max-width:395px) {
  .is-workspace .video-trim-heading { padding-inline:6px; gap:4px; }
  .video-time-field .editor-time-stepper { --editor-time-value-width:30px; }
  .video-selection-summary { padding-inline:4px; }
  .video-frame-tools .btn { flex-direction:column; gap:1px; padding:3px; }
}
@container video-editor (max-width:340px) {
  .video-time-field { display:grid; justify-items:center; gap:0; }
  .video-time-field .editor-time-stepper { --editor-time-value-width:28px; }
}
@container video-editor (max-width:350px) {
  .video-tool-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:3px; }
  .video-frame-tools { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:3px; }
  .video-frame-tools .btn.small { min-width:0; padding-inline:0; font-size:10px; }
  .video-preview-bottom.btn.small { padding-inline:4px; font-size:10px; }
}
@container video-editor (max-width:310px) {
  .is-workspace .video-editor-heading { padding-inline:6px; gap:4px; }
  .video-source-actions .video-action.btn { padding-inline:4px; gap:4px; }
  .video-source-actions .video-action svg { width:12px; height:12px; }
  .video-time-field .editor-time-stepper { --editor-time-value-width:25px; --editor-time-button-width:12px; }
  .video-selected > span { display:none; }
  .video-selection-summary { padding-inline:2px; font-size:10px; }
}
@container video-editor (max-width:250px) {
  .video-tool-row { grid-template-columns:minmax(0,1fr); }
  .video-frame-tools .btn { white-space:normal; }
  .video-preview-bottom { justify-self:end; }
}
</style>
