<script>
const reservedActionNames = new Set()
</script>

<script setup>
import { computed, nextTick, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Clock, Close, Document, Setting } from '@element-plus/icons-vue'
import ActionImportDialog from './ActionImportDialog.vue'
import EditorGlobalActions from './EditorGlobalActions.vue'
import EditorNameField from './EditorNameField.vue'
import RecordMetadata from './RecordMetadata.vue'
import WorkflowSteps from './WorkflowSteps.vue'
import { mountEditorSidebar } from '../lib/editorSidebar'
import SkelPreview from './SkelPreview.vue'
import BvhResultPreview from './BvhResultPreview.vue'
import KeyframePosePreview from './KeyframePosePreview.vue'
import { attachGenerationDemoMotion } from '../lib/actionDemoMotion'
import { motionCapabilities } from '../lib/motionGenerationApi'
import MotionTimelineEditor from './MotionTimelineEditor.vue'
import MusicGenerationEditor from './MusicGenerationEditor.vue'
import MotionVideoEditor from './MotionVideoEditor.vue'
import { musics } from '../lib/musicList'
import { currentAccount, hasPerm } from '../lib/authStore'
import { humanActions, robotActions } from '../lib/actionStore'
import { ACTION_SOURCES, generationRoute } from '../lib/actionSources'
import { newActionId } from '../lib/actionWorkflow'
import { actionDraftName, findActionDraftForJob, myActionDrafts, prepareActionPublication, saveDraft } from '../lib/actionDraftStore'
import { toast } from '../lib/proto'
import {
  DEFAULT_MUSIC_SELECTION_SECONDS, MAX_MUSIC_GENERATION_SECONDS, MAX_VIDEO_GENERATION_SECONDS, MAX_TEXT_SEGMENT_LENGTH,
  MAX_KEYFRAME_GROUND_OFFSET,
} from '../lib/motionGenerationLimits'
import { MEGADANCE_GENRES } from '../lib/megadanceGenres'
import {
  createGenerationJob, createModelJob, findGenerationJob, generationProgress, cancelGenerationJob, saveGenerationJob, loadModelCandidate,
  generationActionId, myGenerationJobs, myVisibleGenerationJobs, removeGenerationRecord, MAX_GENERATION_RECORDS, MAX_GENERATION_SECONDS,
} from '../lib/motionGenerationStore'

const props = defineProps({
  context: { type: String, default: 'program' },
  initialMode: { type: String, default: '' },
  taskId: { type: String, default: '' },
  embedded: Boolean,
  source: { type: String, default: 'text' },
  draft: Object,
  saveDraft: Function,
  preparePublication: Function,
})
const emit = defineEmits(['close', 'created', 'import-bvh'])
const router = useRouter()
const mode = ref(props.taskId ? 'gen' : props.initialMode)
const initial = (props.embedded && findGenerationJob(props.taskId)?.input)
  || props.draft?.input || {}
const phase = ref('form'), model = ref(props.source)
const initialPrompt = initial.prompt || ''
const prompt = ref(props.embedded && props.source === 'text'
  ? initialPrompt.replace(/^((?:动作风格：[^\n]*\n)?)节奏变化：[^\n]*(?:\n|$)/, '$1')
  : initialPrompt)
const duration = ref(initial.duration || MAX_GENERATION_SECONDS)
const copy = value => JSON.parse(JSON.stringify(value))
const images = ref(copy(initial.keyframes || [])), textSegments = ref(copy(initial.textSegments || []))
const groundOrigin = { x: 0, z: 0, yaw: 0 }
const initialPlacement = ref(Object.hasOwn(initial, 'initialPlacement') ? initial.initialPlacement
  : images.value.find(key => Number(key.time) === 0)?.placement ?? null)
const music = reactive({
  id: musics[0]?.id, from: 0,
  to: Math.min(DEFAULT_MUSIC_SELECTION_SECONDS, musics[0]?.duration ?? DEFAULT_MUSIC_SELECTION_SECONDS),
  ...initial.music,
})
const videoFile = ref(props.draft?.videoFile || null)
const videoPerson = ref(null)
const video = reactive({ from: 0, to: 0, duration: 0, ...initial.video })
const videoEditor = ref(null), textEditor = ref(null), requirementsHeight = ref(0)
const generationPreview = ref(null), previewTime = ref(null)
const placementStage = ref(null), motionFrame = shallowRef(null)
const placementView = ref('orbit')
function seekGenerationPreview(time) {
  generationPreview.value?.seekTo(time)
}
const textWorkspace = computed(() => props.embedded && mode.value === 'gen' && model.value === 'text')
const musicWorkspace = computed(() => props.embedded && mode.value === 'gen' && model.value === 'music')
const videoWorkspace = computed(() => props.embedded && mode.value === 'gen' && model.value === 'video')
const splitWorkspace = computed(() => textWorkspace.value || musicWorkspace.value || videoWorkspace.value)
const capability = ref(null), serviceCheck = ref(false)
const demoMode = computed(() => props.embedded && capability.value && !capability.value.available &&
  !serviceCheck.value && ['text', 'music'].includes(model.value))
const { style, fps = 24, confidence = .5, seed = '' } = initial.parameters || {}
const parameters = reactive({
  style: Object.hasOwn(MEGADANCE_GENRES, style) ? style : 'Hiphop',
  fps, confidence, seed,
})
const generationParameters = computed(() => model.value === 'music' ? { musicModel: 'megadance', style: parameters.style } : { ...parameters })
async function checkModel() {
  serviceCheck.value = true
  try {
    const capabilities = await motionCapabilities()
    capability.value = model.value === 'music'
      ? capabilities.megadance || { available: false, label: 'MEGADance' }
      : capabilities[model.value]
  }
  catch { capability.value = { available: false, detail: '动作生成服务不可用，请检查 5174 的服务配置' } }
  finally { serviceCheck.value = false }
}
const curMusic = computed(() => musics.find(m => m.id === music.id))
const total = computed(() => {
  if (model.value === 'music') return Number((+music.to - +music.from).toFixed(2))
  if (model.value === 'video') return Number((+video.to - +video.from).toFixed(2))
  return +duration.value
})
const panel = ref(null), musicEditor = ref(null)
const layout = ref(null), sidebarSteps = ref(null), sidebarSettings = ref(null), sidebarControls = ref(null)
const feedback = ref(''), loadingImages = ref(false), pendingOperation = ref('')
const submitting = computed(() => !!pendingOperation.value)
const jobId = ref(props.taskId), job = computed(() => findGenerationJob(jobId.value))
const historyActionId = computed(() => {
  if (job.value?.input.model === model.value) return generationActionId(job.value)
  if (props.draft?.source === model.value) return props.draft.input?.generationActionId || props.draft.id
  return ''
})
const actionGenerationRecords = computed(() => historyActionId.value
  ? myVisibleGenerationJobs.value.filter(record =>
    record.input.model === model.value && generationActionId(record) === historyActionId.value)
  : [])
const clock = ref(Date.now()), progress = computed(() => { clock.value; return generationProgress(job.value) })
const bodyTag = ref('全身'), saving = ref(false)
const publicationDraft = ref(null)
let reservedActionName
const saveName = ref(props.draft?.name || initial.name || (props.embedded && !props.taskId ? nextActionName() : ''))
const draftCreatedAt = ref(Date.now())
const review = reactive({ legs: false, balance: false, rhythm: false, note: '' })
const imp = reactive({ kind: 'video', file: null, duration: 8 }), isImportResult = ref(false)
const canCreate = computed(() => hasPerm(mode.value === 'import' ? 'actions:create' : 'actions:generate'))
const fmt = n => Number(n || 0).toFixed(1).replace(/\.0$/, '')
const sortedImages = computed(() => [...images.value].sort((a, b) => a.time - b.time))
const placementKey = computed(() => textEditor.value?.activeKey)
const startKey = computed(() => sortedImages.value.find(key => Number(key.time) === 0))
const editingStart = computed(() => !placementKey.value || Number(placementKey.value.time) === 0)
const placementOrdinal = computed(() => {
  const key = placementKey.value || startKey.value
  return key ? sortedImages.value.findIndex(item => item.id === key.id) + 1 : 0
})
const placementPose = computed(() => textEditor.value?.keyPose(placementKey.value || startKey.value))
const currentPlacement = computed(() => editingStart.value ? initialPlacement.value : placementKey.value.placement)
const otherPlacements = computed(() => {
  const locations = sortedImages.value.flatMap((key, index) => Number(key.time) > 0 && key.placement && key.id !== placementKey.value?.id
    ? [{ id: key.id, time: key.time, ordinal: index + 1, placement: key.placement, pose: textEditor.value?.keyPose(key)?.pose }]
    : [])
  return editingStart.value ? locations : [{
    id: null, time: 0, ordinal: startKey.value ? 1 : 0,
    placement: initialPlacement.value || groundOrigin, pose: textEditor.value?.keyPose(startKey.value)?.pose,
  }, ...locations]
})
function focusPlacement() {
  placementStage.value?.focus()
  placementStage.value?.scrollIntoView({ block: 'nearest' })
}
const sortedSegments = computed(() => [...textSegments.value].sort((a, b) => a.start - b.start))
const missingDescription = computed(() => sortedSegments.value.find(segment => !segment.text.trim()))
const textError = computed(() => {
  const segments = sortedSegments.value
  if (missingDescription.value) return '请填写每个文字片段的动作描述，或删除空片段'
  if (segments.some(segment => segment.text.length > MAX_TEXT_SEGMENT_LENGTH)) return `每段动作描述最多 ${MAX_TEXT_SEGMENT_LENGTH} 字，请缩短后再生成。`
  if (segments.some(s => !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 || s.end > +duration.value || s.end <= s.start)) return '文字动作的起止时间须在生成时长内'
  if (segments.some((s, i) => i > 0 && s.start < segments[i - 1].end)) return '文字动作不能重叠，请调整片段时间'
  return ''
})
const keyError = computed(() => {
  if (model.value !== 'text') return ''
  if (images.value.some(im => im.time === '' || !Number.isFinite(+im.time) || +im.time < 0 || +im.time > +duration.value)) return '关键帧时间须在生成时长内，请检查标记'
  if (new Set(images.value.map(im => +im.time)).size !== images.value.length) return '多个关键帧不能位于同一时刻'
  return ''
})
const musicRangeError = computed(() => {
  if (!curMusic.value) return '请选择音乐'
  if (music.from === '' || music.to === '' || !Number.isFinite(+music.from) || !Number.isFinite(+music.to) || +music.from < 0 || +music.to > curMusic.value.duration || +music.to <= +music.from) return '请设置有效的音乐截取范围，结束时间不能超过原曲'
  if (total.value < 1 || total.value > MAX_MUSIC_GENERATION_SECONDS) return `音乐片段最短 1 秒，最长 ${MAX_MUSIC_GENERATION_SECONDS / 60} 分钟`
  return ''
})
const existingMusicJob = computed(() => {
  if (model.value !== 'music' || musicRangeError.value) return null
  const matches = record => {
    if (!record || !['running', 'ready', 'saved'].includes(record.status)) return false
    if (record.status === 'saved' && !record.savedActions?.length) return false
    if (record.input.demo && !record.server && props.embedded && !demoMode.value) return false
    const clip = record.input.music
    return record.input.model === 'music' && clip?.id === music.id &&
      Number(clip.from) === Number(music.from) && Number(clip.to) === Number(music.to)
  }
  const records = props.embedded ? actionGenerationRecords.value : myGenerationJobs.value
  return matches(job.value) ? job.value : records.find(matches) || null
})
const showingExistingMusicResult = computed(() => !!existingMusicJob.value && existingMusicJob.value.id === jobId.value)
const existingMusicLabel = computed(() => existingMusicJob.value?.status === 'running' ? '查看生成任务' : '查看已有结果')
const emptyTextInput = computed(() => !prompt.value.trim() && !textSegments.value.length && !images.value.length)
function placementError() {
  const outside = location => location && [location.x, location.z].some(axis => Math.abs(axis) > MAX_KEYFRAME_GROUND_OFFSET)
  if (outside(initialPlacement.value)) return '起点超出 6 m × 6 m 的范围，请调整 X 和 Z。'
  const index = sortedImages.value.findIndex(key => Number(key.time) > 0 && outside(key.placement))
  return index >= 0 ? `第 ${index + 1} 个约束超出 6 m × 6 m 的范围，请调整 X 和 Z。` : ''
}
function openEmptyResultAction() {
  if (textWorkspace.value && missingDescription.value) return textEditor.value?.focusTextSegment(missingDescription.value.id)
  if (videoWorkspace.value && !videoFile.value) return videoEditor.value?.chooseVideo()
  return startGenerate()
}
const formError = computed(() => {
  if (!canCreate.value) return '当前账号没有新增动作权限'
  if (loadingImages.value) return '正在读取关键帧图片'
  if (props.embedded && !videoWorkspace.value && !demoMode.value && !capability.value?.available) return serviceCheck.value ? '正在检查模型服务' : capability.value?.detail || '等待模型服务'
  if (props.embedded && model.value === 'text' && parameters.seed !== '' && (!Number.isInteger(parameters.seed) || parameters.seed < 0 || parameters.seed > 4294967295)) return '随机种子须为 0–4294967295 的整数'
  if (model.value === 'text') {
    if (!(+duration.value >= 1 && +duration.value <= MAX_GENERATION_SECONDS)) return `文字／关键帧生成时长为 1–${MAX_GENERATION_SECONDS} 秒`
    if (!demoMode.value && emptyTextInput.value) return '填写动作描述，或在时间轴上添加动作片段或关键帧'
    return textError.value || keyError.value || placementError()
  }
  if (model.value === 'video') {
    if (!videoFile.value) return '请选择视频文件'
    if (!video.duration) return '等待读取视频时长'
    if (+video.to - +video.from > MAX_VIDEO_GENERATION_SECONDS + 1e-8) return '视频选段最长 ' + MAX_VIDEO_GENERATION_SECONDS / 60 + ' 分钟'
    if (video.from === '' || video.to === '' || !Number.isFinite(+video.from) || !Number.isFinite(+video.to) ||
        +video.from < 0 || +video.to > video.duration || total.value < 1) {
      return '请在原视频范围内选择至少 1 秒的片段'
    }
    if (videoWorkspace.value && videoEditor.value?.editingSelection) return '请先完成视频编辑、人物查找或应用所选人物'
    if (videoWorkspace.value && !videoPerson.value) return '请先选择并应用要提取的人物'
    return ''
  }
  if (props.embedded && !demoMode.value && curMusic.value && !curMusic.value.file) return '该音乐没有真实音频，请选择可试听的素材'
  return musicRangeError.value
})
watch(formError, (_, previous) => {
  if (feedback.value === previous) feedback.value = ''
})
const request = computed(() => job.value?.input)
const nameEditable = computed(() => !submitting.value &&
  (['form', 'review'].includes(phase.value) || (splitWorkspace.value && phase.value !== 'running')))
const sidebarName = computed(() => {
  if (nameEditable.value) return saveName.value
  return job.value?.savedActions?.[0]?.name || saveName.value || request.value?.name
})
const timeLabel = time => new Date(time).toLocaleString('sv-SE').slice(0, 16)
const historyRecords = computed(() => {
  const records = actionGenerationRecords.value
  return records.map((record, index) => ({ record, number: String(records.length - index).padStart(2, '0') }))
})
const overflowDialog = ref(null), overflowTarget = ref(null)
function confirmGenerationOverflow() {
  const confirmedId = overflowTarget.value?.id
  overflowDialog.value.close()
  void startGenerate(confirmedId)
}
function deleteRecord(record) {
  try { removeGenerationRecord(record.id) }
  catch (error) { feedback.value = error.message }
}
const editorRecord = computed(() => {
  const creator = currentAccount.value?.name
  const createdAt = timeLabel(job.value?.createdAt || draftCreatedAt.value)
  const operationLogs = job.value ? [{ actor: creator, action: '提交生成', time: createdAt }] : []
  const saved = job.value?.savedActions?.[0]
  if (saved) operationLogs.push({ actor: saved.creator, action: '保存到动作库', time: saved.createdAt })
  return { creator, createdAt, operationLogs }
})
const resultTotal = computed(() => job.value?.candidates?.[0]?.duration || request.value?.duration ||
  (isImportResult.value ? +imp.duration : total.value))
const resultBvh = ref(''), previewLoading = ref(false)
async function loadResultPreview() {
  const currentJob = job.value
  if (!currentJob) return
  resultBvh.value = ''
  previewLoading.value = true
  try {
    const result = currentJob.server ? await loadModelCandidate(currentJob, 0) : { duration: currentJob.input.duration }
    if (!currentJob.server) await attachGenerationDemoMotion(result, currentJob.input, 0)
    if (job.value === currentJob) resultBvh.value = result.bvhText
  } catch (error) {
    if (job.value === currentJob) feedback.value = error.message
  } finally {
    if (job.value === currentJob) previewLoading.value = false
  }
}
const saveError = computed(() => {
  if (!canCreate.value) return '当前账号没有新增动作权限'
  const name = saveName.value.trim()
  if (!name) return '请填写动作名称'
  return humanActions.some(a => a.org === currentAccount.value?.org && a.name === name) ? '动作名称已存在，请修改后再保存' : ''
})
const phaseLabels = { form: '待生成', running: '生成中', result: '待查看', review: '待入库', done: '已入库', cancelled: '已取消', failed: '处理失败' }
const currentMode = computed(() => request.value?.model || model.value)
const inputCounts = computed(() => ({
  text: (textWorkspace.value ? textSegments.value : request.value?.textSegments || textSegments.value).length,
  images: (textWorkspace.value ? images.value : request.value?.keyframes || images.value).length,
}))
const generationLabel = computed(() => {
  if (submitting.value) return '正在提交…'
  if (existingMusicJob.value) return existingMusicLabel.value
  if (musicWorkspace.value && job.value) return '生成新选段'
  if (videoWorkspace.value) return '开始提取'
  if (textWorkspace.value && job.value) return '重新生成'
  return '开始生成'
})
const step = computed(() => {
  const publishing = !!publicationDraft.value || phase.value === 'done'
  if (props.embedded) return publishing ? 2 : 1
  return publishing || phase.value === 'review' ? 3 : phase.value === 'result' ? 2 : 1
})
const linkedDraft = computed(() => job.value && (findActionDraftForJob(job.value) ||
  (props.draft?.jobId === jobId.value ? props.draft : null)))
const workflowSteps = computed(() => {
  const stored = phase.value === 'done'
  const generated = stored || ['ready', 'saved'].includes(job.value?.status)
  return [
    { key: 1, label: '生成', done: generated, warning: generated ? '' : phase.value === 'running' ? '动作正在生成' : '尚未生成动作' },
    { key: 2, label: '入库', done: stored },
  ]
})
const existingResult = computed(() => {
  if (!props.embedded) return null
  const draft = linkedDraft.value
  return draft?.items.find(item => item.id === draft.activeId) || draft?.items[0]
})
const resumingDraft = computed(() => !!existingResult.value)
const previewBvh = computed(() => existingResult.value?.refined || existingResult.value?.original || resultBvh.value)
const showPlacement = computed(() => textWorkspace.value && !submitting.value &&
  (phase.value === 'form' || (phase.value === 'result' && !!previewBvh.value)))
const title = computed(() => props.embedded ? ACTION_SOURCES[currentMode.value]?.label || 'AI 生成动作' : 'AI 生成动作')
function inputSnapshot() {
  return {
    generationActionId: historyActionId.value,
    model: model.value, name: saveName.value, prompt: prompt.value, duration: model.value === 'text' ? +duration.value : total.value,
    count: 1, parameters: generationParameters.value, textSegments: copy(sortedSegments.value), keyframes: copy(sortedImages.value),
    initialPlacement: model.value === 'text' ? initialPlacement.value : undefined,
    music: model.value === 'music' ? { ...music, name: curMusic.value?.name } : null,
    video: model.value === 'video' ? { ...video, name: videoFile.value?.name || video.name } : null,
  }
}
if (props.embedded) watch([saveName, prompt, duration, images, textSegments, music, video, videoFile, parameters], () => {
  if (submitting.value) return
  const separate = splitWorkspace.value && !!job.value && phase.value !== 'running'
  if (!separate && (phase.value !== 'form' || props.taskId)) return
  props.saveDraft?.(inputSnapshot(), videoFile.value, { separate }).catch(error => { feedback.value = error.message })
}, { deep: true })
watch(model, stopAudio)
watch(() => job.value?.status, status => {
  if (status === 'running') phase.value = 'running'
  else if (status === 'ready') {
    saveName.value = request.value.name
    phase.value = 'result'
    if (!resumingDraft.value) void loadResultPreview()
  }
  else if (status === 'saved') phase.value = 'done'
  else if (status === 'cancelled') phase.value = 'cancelled'
  else if (status === 'failed') phase.value = 'failed'
}, { immediate: true })
if (props.taskId && !job.value) feedback.value = '未找到这个任务，请从“生成记录”选择当前账号的任务。'
watch(feedback, message => {
  if (props.embedded && mode.value === 'gen' && message) toast(message)
}, { immediate: true })

let timer, importTimer, previousFocus, detachSidebar
function close() {
  stopAudio()
  emit('close')
}
function keydown(e) {
  if (props.embedded || publicationDraft.value || e.defaultPrevented) return
  if (e.key === 'Escape') { e.preventDefault(); close() }
  if (e.key !== 'Tab') return
  const nodes = [...(panel.value?.querySelectorAll('button:not(:disabled),input:not(:disabled):not([type=hidden]),textarea,select,a[href],[tabindex="0"]') || [])].filter(n => n.getClientRects().length)
  const first = nodes[0], last = nodes.at(-1)
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
}
onMounted(async () => {
  if (props.embedded) {
    detachSidebar = mountEditorSidebar(layout.value)
    if (!videoWorkspace.value && (!props.taskId || splitWorkspace.value)) void checkModel()
  }
  previousFocus = document.activeElement
  timer = setInterval(() => { clock.value = Date.now() }, 400)
  if (!props.embedded) { document.addEventListener('keydown', keydown); await nextTick(); panel.value?.querySelector('button')?.focus() }
})
onBeforeUnmount(() => {
  reservedActionNames.delete(reservedActionName)
  detachSidebar?.()
  clearInterval(timer); clearTimeout(importTimer); stopAudio()
  document.removeEventListener('keydown', keydown)
  if (!props.embedded && previousFocus?.isConnected) previousFocus.focus()
})
function stopAudio() { musicEditor.value?.pause(); videoEditor.value?.pause() }
onDeactivated(() => { stopAudio(); publicationDraft.value = null })
function nextActionName() {
  reservedActionNames.delete(reservedActionName)
  const org = currentAccount.value?.org
  const names = new Set([
    ...[...humanActions, ...robotActions].filter(action => action.org === org)
      .flatMap(action => [action.name, action.arrangementName]),
    ...myActionDrafts.value.map(actionDraftName),
    ...myGenerationJobs.value.map(job => job.input.name?.trim()),
    ...reservedActionNames,
  ])
  let index = 1
  const numberedName = () => `新建动作-${String(index).padStart(2, '0')}`
  while (names.has(numberedName())) index += 1
  reservedActionName = numberedName()
  reservedActionNames.add(reservedActionName)
  return reservedActionName
}

async function startGenerate(confirmedId) {
  if (submitting.value) return
  if (existingMusicJob.value) {
    if (!showingExistingMusicResult.value) {
      if (!props.embedded) close()
      openHistory(existingMusicJob.value)
    }
    return
  }
  if (formError.value) {
    if (props.embedded) toast(formError.value)
    else feedback.value = formError.value
    return
  }
  const records = actionGenerationRecords.value
  const oldest = records.length >= MAX_GENERATION_RECORDS ? records.at(-1) : null
  if (oldest && oldest.id !== confirmedId) {
    overflowTarget.value = oldest
    overflowDialog.value.showModal()
    return
  }
  const origin = router.currentRoute.value
  pendingOperation.value = 'generation'
  toast('正在提交生成任务，提交成功后可离开页面。')
  try {
    feedback.value = ''
    stopAudio()
    if (model.value === 'video') videoEditor.value?.applyCrop()
    isImportResult.value = false
    if (demoMode.value && model.value === 'text' && emptyTextInput.value) textEditor.value.loadExample()
    Object.assign(review, { legs:false, balance:false, rhythm:false, note:'' })
    const defaultName = model.value === 'music' ? curMusic.value.name + '_舞段' : model.value === 'video'
      ? videoFile.value.name.replace(/\.[^.]+$/, '') : (sortedSegments.value[0]?.text.trim() || prompt.value.trim()).slice(0, 24) || '关键帧动作'
    const name = (props.embedded && saveName.value.trim()) || defaultName
    const startPlacement = initialPlacement.value || groundOrigin
    const input = { model: model.value, name, prompt: model.value === 'text' ? prompt.value.trim() : '', duration: total.value, count: 1,
      parameters: generationParameters.value, demo: videoWorkspace.value ? !!videoPerson.value?.demo : !!demoMode.value,
      video: model.value === 'video' ? { ...video, name: videoFile.value.name, ...videoPerson.value } : null,
      textSegments: model.value === 'text' ? sortedSegments.value.map(s => ({ ...s })) : [],
      gapBehavior: model.value === 'text' ? 'natural-transition' : null,
      initialPlacement: model.value === 'text' ? startPlacement : undefined,
      keyframes: model.value === 'text' ? sortedImages.value.map(im => Number(im.time) === 0
        ? { ...im, time: 0, placement: startPlacement } : { ...im, time: +im.time }) : [],
      music: model.value === 'music' ? { id: music.id, name: curMusic.value.name, from: +music.from, to: +music.to } : null }
    const separate = splitWorkspace.value && !!job.value
    const mediaFile = videoFile.value
    const selectedTrack = curMusic.value
    if (props.embedded) {
      input.generationActionId = historyActionId.value
      const draft = await props.saveDraft(input, mediaFile, { detachJob: true, separate })
      input.draftId = draft.id
      input.generationActionId ||= draft.id
    }
    let created
    if (props.embedded && !input.demo) {
      let media = input.model === 'video' && !input.video.detectionId ? mediaFile : null
      if (input.model === 'music') {
        const response = await fetch(selectedTrack.file)
        if (!response.ok) throw new Error('无法读取选中的音乐文件')
        media = await response.blob()
      }
      created = await createModelJob(input, media, input.model === 'music' ? selectedTrack.fileName : mediaFile?.name)
    } else {
      created = createGenerationJob(input)
    }
    toast(created.server
      ? '任务已提交，离开页面后服务器会继续生成。可在顶部「生成任务」查看进度。'
      : '生成已开始，可以离开页面。可在顶部「生成任务」查看进度。')
    if (!props.embedded || router.currentRoute.value === origin) jobId.value = created.id
    if (props.embedded) {
      try { await saveDraft(input.draftId, { input, jobId: created.id }) }
      catch { toast('任务已提交，草稿关联失败。可在顶部「生成任务」查看。') }
      if (router.currentRoute.value === origin) await router.replace(generationRoute(input.model, { task: created.id }))
    }
  } catch (err) {
    if (props.embedded && router.currentRoute.value !== origin) toast(err.message)
    else feedback.value = err.message
  } finally {
    pendingOperation.value = ''
  }
}

function openHistory(record) {
  if (record.id === props.taskId) {
    feedback.value = ''
    jobId.value = record.id
    return
  }
  router.push(generationRoute(record.input.model, { task: record.id }))
}
async function enterPublication() {
  if (submitting.value || !canCreate.value || job.value?.status !== 'ready' || !previewBvh.value) return
  const origin = router.currentRoute.value
  pendingOperation.value = 'publication'
  feedback.value = ''
  try {
    const prepare = props.preparePublication || prepareActionPublication
    const draft = await prepare(job.value, saveName.value)
    if (origin === router.currentRoute.value) publicationDraft.value = draft
  } catch (error) { feedback.value = error.message }
  finally { pendingOperation.value = '' }
}
function onPublicationSaved(actions) {
  publicationDraft.value = null
  if (!props.embedded) emit('created', actions)
  toast('已入库 ' + actions.length + ' 个动作')
}
async function editInputs() {
  stopAudio(); feedback.value = ''
  if (request.value) {
    const input = request.value
    if (props.embedded) {
      try {
        const draft = await props.saveDraft({ ...input, generationActionId: historyActionId.value },
          linkedDraft.value?.videoFile || videoFile.value, { fork: true })
        await router.push(generationRoute(input.model, { draft: draft.id }))
      } catch (error) { feedback.value = error.message }
      return
    }
    model.value = input.model; prompt.value = input.prompt; duration.value = input.duration
    images.value = (input.keyframes || []).map(im => ({ ...im }))
    initialPlacement.value = input.initialPlacement ?? images.value.find(key => Number(key.time) === 0)?.placement ?? null
    textSegments.value = (input.textSegments || []).map(s => ({ ...s }))
    if (input.music) Object.assign(music, input.music)
  }
  jobId.value = ''; phase.value = 'form'
}
function reset() {
  jobId.value = ''
  isImportResult.value = false
  phase.value = 'form'
  feedback.value = ''
  saveName.value = props.embedded ? nextActionName() : ''
  draftCreatedAt.value = Date.now()
}
function startImport() {
  if (!imp.file || !canCreate.value) return
  if (imp.kind === 'mocap' && props.context === 'library' && /\.bvh$/i.test(imp.file.name)) { emit('import-bvh', imp.file); return }
  isImportResult.value = true; phase.value = 'importing'
  importTimer = setTimeout(() => { saveName.value = imp.file.name.replace(/\.[^.]+$/, ''); phase.value = 'result' }, 1800)
}
function onImport(e) {
  const file = e.target.files?.[0]; e.target.value = ''; feedback.value = ''
  if (!file) return
  if (imp.kind === 'mocap' && !/\.(bvh|fbx|c3d)$/i.test(file.name)) { feedback.value = '请选择 BVH、FBX 或 C3D 文件'; return }
  if (imp.kind === 'video' && !/\.(mp4|mov|webm|m4v)$/i.test(file.name)) { feedback.value = '请选择 MP4、MOV 或 WebM 视频'; return }
  imp.file = file
}
function save() {
  if (saveError.value || saving.value || (job.value && job.value.status !== 'ready')) return
  saving.value = true; feedback.value = ''
  const src = isImportResult.value ? (imp.kind === 'video' ? '视频提取演示' : '骨骼导入演示') : request.value?.model === 'music' ? 'AI音乐生成演示' : 'AI文字／关键帧生成演示'
  const records = [{
    id: `generated-${jobId.value || newActionId()}-0`, name: saveName.value.trim(),
    duration: resultTotal.value, model: '', modelLabel: '人体骨骼 · 待重定向', type: bodyTag.value,
    tags: `${src} · ${bodyTag.value}`, tagList: [src, bodyTag.value], algos: [], source: src, color: '#5682d8',
    status: '待验证', isDemo: true, generationTaskId: jobId.value || null, creator: currentAccount.value.name, org: currentAccount.value.org,
    createdAt: new Date().toLocaleString('sv-SE').slice(0,16), review: { ...review }, musicId: request.value?.music?.id || null,
  }]
  try { if (jobId.value && !saveGenerationJob(jobId.value, records)) return; emit('created', records); phase.value = 'done' }
  catch (err) { feedback.value = err.message } finally { saving.value = false }
}
function openTool() { close(); router.push('/motion-generator') }
</script>

<template>
  <div ref="layout" :class="embedded ? ['mc-embedded', { 'mc-text-layout': splitWorkspace }] : 'modal-mask mc-mask'"
    :inert="!!publicationDraft" @click.self="!embedded && close()">
    <section ref="panel" class="mc-panel" :class="{ 'modal-panel': !embedded, 'mc-text-panel': splitWorkspace }" :role="embedded ? 'region' : 'dialog'" :aria-modal="embedded ? undefined : true" :aria-labelledby="splitWorkspace ? undefined : 'mc-title'" :aria-label="splitWorkspace ? title : undefined" tabindex="-1">
      <header v-if="!splitWorkspace" class="mc-header">
        <div>
          <component :is="embedded ? 'h1' : 'h2'" id="mc-title">{{ mode === 'gen' ? title : mode === 'import' ? '导入动作' : '新增动作' }}</component>
          <p v-if="!embedded">{{ mode === 'import' ? '视频提取或导入已有骨骼数据' : '从动作描述、关键帧或音乐中探索人体动作' }}</p>
        </div>
        <button v-if="!embedded" type="button" class="mc-icon" aria-label="关闭" @click="close">×</button>
      </header>
      <Teleport v-if="mode && (!embedded || sidebarSteps)" :to="sidebarSteps" :disabled="!embedded">
        <WorkflowSteps v-if="embedded" label="动作创建步骤" :active="step" :steps="workflowSteps" />
        <nav v-else class="mc-steps" aria-label="动作创建步骤"><span v-for="(label, i) in ['设置输入', '查看结果', '入库']" :key="label" :class="{ active: step === i + 1, complete: step > i + 1 }" :aria-current="step === i + 1 ? 'step' : undefined"><i>{{ step > i + 1 ? '✓' : i + 1 }}</i>{{ label }}</span></nav>
      </Teleport>
      <div class="mc-body" :class="{ 'mc-text-body': splitWorkspace }">
        <div :class="{ 'mc-text-workspace': splitWorkspace, 'mc-music-workspace': musicWorkspace, 'mc-video-workspace': videoWorkspace }">
          <div :class="{ 'mc-text-result': splitWorkspace }" :aria-label="splitWorkspace ? '生成结果' : undefined"
            :role="splitWorkspace ? 'region' : undefined">
            <template v-if="splitWorkspace">
              <header class="mc-result-header">
                <div class="mc-section-heading">
                  <h3>生成结果</h3>
                  <span v-if="phase === 'result' && previewBvh" class="mc-muted">{{ fmt(resultTotal) }} 秒 · {{ videoWorkspace && request?.demo ? '演示 BVH' : '人体 BVH' }}</span>
                </div>
                <div v-if="showPlacement" class="mc-placement-views" role="group" aria-label="空间位置视图">
                  <button type="button" class="mc-button" :aria-pressed="placementView === 'plan'" @click="placementView = 'plan'">平面</button>
                  <button type="button" class="mc-button" :aria-pressed="placementView === 'orbit'" @click="placementView = 'orbit'">立体</button>
                </div>
              </header>
              <BvhResultPreview ref="generationPreview" generation class="mc-generation-preview" :text="phase === 'result' ? previewBvh : ''"
                :style="{ '--mc-transport-height': requirementsHeight ? requirementsHeight + 'px' : undefined }"
                :ground-overlay="showPlacement" @time-change="previewTime = $event" @motion-frame="motionFrame = $event">
                <template #ground>
                  <div ref="placementStage" class="mc-placement-stage" tabindex="-1" @keydown="textEditor?.timelineShortcut($event)">
                    <KeyframePosePreview placement-mode :result="placementPose"
                      :placement="currentPlacement" :placement-time="Number(placementKey?.time || 0)" :initial-frame="editingStart"
                      :ordinal="placementOrdinal" :image-url="(placementKey || startKey)?.url" :placed-keys="otherPlacements"
                      :motion-frame="motionFrame" :placement-view="placementView"
                      @placement-change="textEditor?.setKeyPlacement($event)" @select-key="textEditor?.selectPlacementKey($event)" />
                  </div>
                </template>
                <template #empty>
                  <div v-if="phase === 'running'" class="mc-result-message" role="status">
                    <strong>正在生成动作</strong>
                    <span v-if="job?.server && job.stage">{{ job.stage }}</span>
                    <progress :value="job?.server ? undefined : progress" max="100" aria-label="处理进度"></progress>
                  </div>
                  <div v-else-if="pendingOperation === 'generation'" class="mc-result-message" role="status">
                    <strong>正在提交生成任务</strong>
                    <span>提交成功后可离开当前页面。</span>
                  </div>
                  <div v-else-if="phase === 'done'" class="mc-result-message">
                    <strong>{{ job?.savedActions?.length ? '已保存到人体动作库' : '本次入库的动作已移除' }}</strong>
                    <ul v-if="job?.savedActions?.length" class="mc-saved-actions">
                      <li v-for="action in job.savedActions" :key="action.id">{{ action.name }}</li>
                    </ul>
                  </div>
                  <div v-else-if="phase === 'failed' || phase === 'cancelled'" class="mc-result-message" role="status">
                    <strong>{{ phase === 'failed' ? '动作生成失败' : '任务已取消' }}</strong>
                    <span>{{ job?.error || '可调整输入后重新生成。' }}</span>
                  </div>
                  <div v-else-if="phase === 'result' && previewLoading" class="mc-result-message" role="status">正在载入动作预览…</div>
                  <div v-else class="mc-result-message">
                    <strong><span class="mc-result-alert" aria-hidden="true">!</span>{{ phase === 'result' ? '无法载入动作预览' : '还没有生成结果' }}</strong>
                    <span v-if="phase === 'result'">{{ musicWorkspace ? '可返回生成记录重新打开预览。' : '可返回生成记录重试，或重新生成。' }}</span>
                    <div v-else-if="phase === 'form' && textWorkspace && emptyTextInput" class="mc-empty-actions mc-empty-choices">
                      <span>去添加</span>
                      <button type="button" class="btn mc-button primary" aria-label="添加文字描述" :disabled="submitting || !canCreate"
                        @click="textEditor?.addText()">文字描述</button>
                      <span>或</span>
                      <button type="button" class="btn mc-button primary" aria-label="添加姿态约束" :disabled="loadingImages || submitting || !canCreate"
                        @click="textEditor?.chooseImage()">姿态约束</button>
                    </div>
                    <span v-else-if="phase === 'form' && videoWorkspace && videoFile">选择并应用人物后可开始提取动作。</span>
                    <div v-else-if="phase === 'form'" class="mc-empty-actions">
                      <button type="button" class="btn mc-button mc-empty-action"
                        :class="(textWorkspace && missingDescription) || (videoWorkspace && !videoFile) ? 'primary' : 'motion-generate-action is-emphasis'"
                        :disabled="submitting || !canCreate" @click="openEmptyResultAction">
                        {{ textWorkspace && missingDescription ? '去填写动作' : videoWorkspace && !videoFile ? '去选择视频' : existingMusicJob ? existingMusicLabel : '去生成' }}
                      </button>
                    </div>
                  </div>
                </template>
              </BvhResultPreview>
            </template>
            <div v-else-if="!mode" class="mc-choose"><button type="button" @click="mode = 'gen'"><b>AI 生成动作</b><span>文字／关键帧，或选取一段音乐</span></button><button type="button" @click="mode = 'import'"><b>导入动作</b><span>视频提取 · 骨骼数据直传</span><small>BVH 文件沿用现有预览与剪切流程</small></button><button type="button" class="mc-text-link" @click="openTool">打开独立动作生成工具 ↗</button></div>
            <template v-else-if="phase === 'running' || phase === 'importing'">
              <div class="mc-running" role="status" aria-live="polite">
                <span class="mc-running-icon">✦</span>
                <h3>{{ job?.server ? (job.modelLabel + ' 正在处理') : phase === 'running' ? '正在生成动作' : '正在演示素材处理' }}</h3>
                <p>{{ request?.name || imp.file?.name }}</p>
                <p class="mc-hint">{{ job?.server ? job.stage : '可从顶部「生成任务」继续查看进度。' }}</p>
                <progress v-if="job" :value="job.server ? undefined : progress" max="100" aria-label="处理进度"></progress>
              </div>
            </template>
            <template v-else-if="phase === 'cancelled' || phase === 'failed'">
              <div class="mc-running"><h3>{{ phase === 'failed' ? '动作处理失败' : '任务已取消' }}</h3><p>{{ job?.error || '可以调整输入后重新生成。' }}</p></div>
            </template>
            <template v-else-if="phase === 'done' && !embedded"><div class="mc-running"><span class="mc-done-icon">✓</span><h3>已保存到人体动作库</h3><p>演示素材标记为“待验证”，后续需重定向与仿真检查。</p><p v-if="context !== 'library' && !embedded">已同步至编舞动作库，可添加到时间轴。</p></div></template>
            <template v-else-if="phase === 'result' || phase === 'review' || phase === 'done'">
              <div class="mc-section-heading">
                <h3>{{ phase === 'done' ? '已保存到人体动作库' : phase === 'review' ? '检查与入库' : isImportResult ? '导入预览' : '生成结果' }}</h3>
                <span v-if="phase !== 'done'" class="mc-muted">{{ fmt(resultTotal) }} 秒 · {{ isImportResult ? '骨骼预览' : '人体 BVH' }}</span>
              </div>
              <ul v-if="phase === 'done' && job?.savedActions?.length" class="mc-saved-actions">
                <li v-for="action in job.savedActions" :key="action.id">{{ action.name }}</li>
              </ul>
              <p v-else-if="phase === 'done'" class="mc-muted">当前动作库中已没有本次入库的动作。</p>
              <div v-else-if="isImportResult" class="mc-import-preview">
                <SkelPreview :robots="[{ x: 50, y: 85, color: '#5682d8' }]" :scale-mul=".55" :duration="resultTotal" />
              </div>
              <div v-else-if="previewBvh" class="mc-result-preview">
                <BvhResultPreview :text="previewBvh" />
              </div>
              <p v-else-if="previewLoading" class="mc-muted" role="status">正在载入动作预览…</p>
              <div v-if="!textWorkspace && phase !== 'review'" class="mc-result-input"><h3>本次输入</h3><p>{{ request?.model === 'video' ? (request.video.name + ' · ' + fmt(request.video.from) + '–' + fmt(request.video.to) + ' 秒') : request?.model === 'music' ? `${request.music.name} · ${fmt(request.music.from)}–${fmt(request.music.to)} 秒` : request?.prompt || (isImportResult ? imp.file?.name : request?.textSegments?.length ? '按时间轴编排生成动作' : '关键帧约束') }}</p><ol v-if="request?.textSegments?.length" class="mc-result-segments"><li v-for="s in request.textSegments" :key="s.id"><span>{{ fmt(s.start) }}–{{ fmt(s.end) }}s</span>{{ s.text }}</li></ol><p v-if="request?.textSegments?.length" class="mc-muted">未填写的时间段：结合前后动作自然衔接</p><div v-if="request?.keyframes?.length" class="mc-result-keys"><span v-for="im in request.keyframes" :key="im.id"><img :src="im.url" :alt="im.name">{{ fmt(im.time) }}s</span></div></div>
              <template v-if="phase === 'review'"><section class="mc-review"><h3>效果检查记录</h3><p class="mc-help">勾选观察到的问题，后续导入现有平台验证。此处不自动诊断或修正动作。</p><div class="mc-review-options"><label><input type="checkbox" v-model="review.legs">腿部动作／滑步待优化</label><label><input type="checkbox" v-model="review.balance">重心偏移待检查</label><label><input type="checkbox" v-model="review.rhythm">节拍表现待检查</label></div><label class="mc-field"><span>检查备注 <small>选填</small></span><textarea v-model="review.note" rows="2" maxlength="500" placeholder="记录需要在重定向、仿真中关注的问题"></textarea></label></section><div class="mc-save-fields" :class="{ 'mc-save-fields-embedded': embedded }"><label v-if="!embedded" class="mc-field"><span>动作名称 <small>必填</small></span><input v-model="saveName" type="text" maxlength="60" placeholder="输入动作名称"></label><label class="mc-field"><span>动作部位</span><select v-model="bodyTag"><option v-for="t in ['全身', '上肢', '下肢', '头部']" :key="t">{{ t }}</option></select></label></div></template>
            </template>
            <template v-else-if="mode === 'gen'">
              <div v-if="!embedded" class="mc-mode-tabs" role="group" aria-label="生成模式"><button type="button" :class="{ active: model === 'text' }" :aria-pressed="model === 'text'" @click="model = 'text'"><b>文字／关键帧</b><span>最长 {{ MAX_GENERATION_SECONDS }} 秒</span></button><button type="button" :class="{ active: model === 'music' }" :aria-pressed="model === 'music'" @click="model = 'music'"><b>音乐生成</b><span>最长 {{ MAX_MUSIC_GENERATION_SECONDS / 60 }} 分钟</span></button></div><p v-if="!embedded" class="mc-help">{{ model === 'text' ? '在时间轴上编排文字动作与关键帧，可单独使用，也可以组合。' : '选取一段音乐生成动作。音乐模式单独使用，不叠加文字或关键帧约束。' }}</p>
              <template v-if="model === 'text'">
                <MotionTimelineEditor ref="textEditor" v-model:segments="textSegments" v-model:images="images" v-model:duration="duration" v-model:prompt="prompt" v-model:loading="loadingImages" />
              </template>
              <template v-else-if="model === 'video'">
                <MotionVideoEditor ref="videoEditor" :file="videoFile" :video="video" :max-seconds="MAX_VIDEO_GENERATION_SECONDS"
                  @update:file="videoFile = $event" @update:video="Object.assign(video, $event)" />
                <p class="mc-help">提取单人全身动作，建议选择身体完整可见、遮挡少的片段。</p>
              </template>
              <MusicGenerationEditor v-else ref="musicEditor" :selection="music" :invalid="!!musicRangeError"
                @update="Object.assign(music, $event)" @error="feedback = $event" />
            </template>
            <template v-else-if="mode === 'import'"><div class="mc-presets" role="group" aria-label="导入方式"><button type="button" :class="{ active: imp.kind === 'video' }" @click="imp.kind = 'video'; imp.file = null">视频提取</button><button type="button" :class="{ active: imp.kind === 'mocap' }" @click="imp.kind = 'mocap'; imp.file = null">骨骼数据直传</button></div><label class="mc-upload"><input type="file" :accept="imp.kind === 'video' ? '.mp4,.mov,.webm,.m4v' : '.bvh,.fbx,.c3d'" @change="onImport"><b>{{ imp.file?.name || '选择本地素材' }}</b><span>{{ imp.kind === 'video' ? 'MP4 / MOV / WebM' : 'BVH / FBX / C3D' }}</span></label><p class="mc-help">{{ imp.kind === 'mocap' ? 'BVH 在动作库中沿用真实骨骼预览、剪切和入库流程。其他格式目前仅演示处理流程。' : '视频提取目前仅演示处理流程，不会实际进行姿态估计。' }}</p></template>
          </div>
          <MusicGenerationEditor v-if="musicWorkspace" ref="musicEditor" v-model:genre="parameters.style" :selection="music" :invalid="!!musicRangeError"
            workspace :inert="phase === 'running' || submitting" @update="Object.assign(music, $event)" @error="feedback = $event" />
          <MotionVideoEditor v-else-if="videoWorkspace" ref="videoEditor" :file="videoFile" :video="video" :max-seconds="MAX_VIDEO_GENERATION_SECONDS"
            :fps="parameters.fps" :confidence="parameters.confidence"
            workspace :inert="phase === 'running' || submitting" @update:file="videoFile = $event" @update:video="Object.assign(video, $event)"
            @update:person="videoPerson = $event" />
          <section v-else-if="textWorkspace" class="mc-text-editor" :inert="phase === 'running' || submitting">
            <MotionTimelineEditor ref="textEditor" stacked v-model:segments="textSegments" v-model:images="images"
              v-model:duration="duration" v-model:prompt="prompt" v-model:loading="loadingImages" v-model:initial-placement="initialPlacement"
              :preview-time="previewTime" @seek-preview="seekGenerationPreview" @focus-placement="focusPlacement"
              @requirements-height="requirementsHeight = $event" />
          </section>
        </div>
        <Teleport v-if="mode === 'gen' && embedded && model === 'text' && sidebarSettings && (phase === 'form' || (splitWorkspace && phase !== 'running'))"
          :to="sidebarSettings">
          <section class="overview-card mc-overview mc-generation-settings" aria-label="生成设置">
            <h3 class="mc-overview-heading">
              <span><Setting /></span>生成设置
              <small v-if="!demoMode" class="mc-settings-model">{{ capability?.label || '后台任务' }}</small>
            </h3>
            <div class="mc-settings-body">
              <p v-if="!capability?.available && !demoMode" class="mc-service-state">
                {{ serviceCheck ? '正在检查模型服务…' : capability?.detail || '等待模型服务' }}
                <button v-if="!serviceCheck" type="button" class="mc-button" @click="checkModel">重新检查</button>
              </p>
              <label class="mc-field"><span>随机种子</span><input v-model.number="parameters.seed" type="number" min="0" max="4294967295" step="1" placeholder="自动"></label>
            </div>
          </section>
        </Teleport>
        <p v-if="!embedded && feedback" class="mc-error" role="alert">{{ feedback }}</p>
      </div>
      <Teleport v-if="!embedded || sidebarControls" :to="sidebarControls" :disabled="!embedded">
        <p v-if="embedded && mode !== 'gen' && feedback" class="mc-inline-error" role="alert">{{ feedback }}</p>
        <footer class="mc-footer">
          <template v-if="!mode"><span class="mc-footer-hint">选择动作来源开始</span><button type="button" class="mc-button" @click="close">关闭</button></template>
          <template v-else-if="phase === 'running'">
            <button type="button" class="mc-button" @click="cancelGenerationJob(jobId)">取消任务</button>
            <span class="mc-footer-hint">{{ job?.server ? '离开页面后服务器会继续生成。' : '离开页面后生成任务会继续。' }}可在顶部「生成任务」查看进度。</span>
            <button type="button" class="mc-button primary" @click="close">{{ embedded ? '离开页面' : '关闭窗口' }}</button>
          </template>
          <template v-else-if="phase === 'importing'"><span class="mc-footer-hint">正在演示素材处理…</span><button type="button" class="mc-button" @click="close">关闭</button></template>
          <template v-else-if="splitWorkspace">
            <span v-if="showingExistingMusicResult" class="mc-footer-hint" aria-live="polite">当前选段已有结果。换歌或调整起止时间后可生成新动作。</span>
            <button v-else type="button" class="btn mc-button motion-generate-action is-emphasis"
              :disabled="submitting || (!canCreate && !existingMusicJob) || (videoWorkspace && !!formError)"
              :aria-busy="submitting" @click="startGenerate()">{{ generationLabel }}</button>
            <button v-if="phase === 'result'" type="button" class="mc-button primary"
              :disabled="!canCreate || !previewBvh || submitting" @click="enterPublication">入库</button>
          </template>
          <template v-else-if="phase === 'done'"><button type="button" class="mc-button" :class="{ 'btn motion-generate-action': !embedded }" @click="embedded ? editInputs() : reset()">{{ embedded ? '还原到编辑' : model === 'music' ? '选择其他选段' : '再生成一次' }}</button><span class="mc-footer-hint">人体动作需经后续验证后使用</span><button type="button" class="mc-button primary" @click="close">{{ embedded ? '查看动作库' : '完成' }}</button></template>
          <template v-else-if="phase === 'cancelled' || phase === 'failed'"><span class="mc-footer-hint">{{ phase === 'failed' ? '输入可继续使用' : '任务已取消' }}</span><button type="button" class="mc-button primary" @click="editInputs">{{ embedded ? '还原到编辑' : '调整输入' }}</button></template>
          <template v-else-if="phase === 'result'">
            <button type="button" class="btn mc-button motion-generate-action" @click="editInputs">{{ model === 'music' ? '调整选段' : '调整输入，重新生成' }}</button>
            <button v-if="isImportResult" type="button" class="mc-button primary" @click="phase = 'review'">入库</button>
            <button v-else type="button" class="mc-button primary" :disabled="!canCreate || !previewBvh || submitting"
              @click="enterPublication">入库</button>
          </template>
          <template v-else-if="phase === 'review'"><button type="button" class="mc-button" @click="phase = 'result'">上一步</button><span class="mc-footer-hint" aria-live="polite">{{ saveError }}</span><button type="button" class="mc-button primary" :disabled="!!saveError || saving" @click="save">{{ saving ? '正在保存…' : '保存到动作库' }}</button></template>
          <template v-else>
            <button v-if="!embedded" type="button" class="mc-button" @click="mode = ''">上一步</button>
            <span v-if="!embedded || mode !== 'gen'" class="mc-footer-hint" aria-live="polite">
              {{ mode === 'gen' ? formError || (fmt(total) + ' 秒') : !imp.file ? '请选择素材文件' : '素材已选择' }}
            </span>
            <button v-if="mode === 'gen'" type="button" class="btn mc-button motion-generate-action is-emphasis"
              :disabled="submitting || (!existingMusicJob && (!canCreate || (!embedded && !!formError)))" :aria-busy="submitting" @click="startGenerate()">{{ generationLabel }}</button>
            <button v-else type="button" class="mc-button primary" :disabled="!imp.file || !canCreate" @click="startImport">下一步：预览处理</button>
          </template>
        </footer>
      </Teleport>
    </section>
    <aside v-if="embedded" class="rightstack" aria-label="动作生成信息栏">
      <div class="rightpanel mc-sidebar">
        <section class="editor-global-info" aria-label="动作全局设置">
          <div class="editor-global-actions">
            <EditorGlobalActions
              :status="pendingOperation === 'generation' && phase !== 'running' ? '提交中' : phaseLabels[phase]"
              status-label="生成状态"
              :show-visibility="false"
              :show-save="false"
            >
              <button type="button" class="mc-button mc-back" @click="close">返回动作库</button>
            </EditorGlobalActions>
          </div>
          <EditorNameField
            :model-value="sidebarName"
            label="动作名称"
            placeholder="输入动作名称"
            :maxlength="60"
            :readonly="!nameEditable"
            @update:model-value="saveName = $event"
          />
          <RecordMetadata v-if="!textWorkspace" :record="editorRecord" />
        </section>
        <div ref="sidebarSteps" class="mc-sidebar-steps"></div>
        <div class="mc-sidebar-body">
          <section class="overview-card mc-overview">
            <h3 class="mc-overview-heading"><span><Document /></span>基本信息</h3>
            <dl class="mc-overview-metrics">
              <div><dt>总时长</dt><dd>{{ fmt(splitWorkspace ? total : request?.duration ?? total) }} <small>秒</small></dd></div>
              <div v-if="currentMode === 'text'"><dt>文字动作</dt><dd>{{ inputCounts.text }} <small>段</small></dd></div>
              <div v-if="currentMode === 'text'"><dt>关键帧</dt><dd>{{ inputCounts.images }} <small>张</small></dd></div>
              <div v-else><dt>生成模式</dt><dd>{{ ACTION_SOURCES[currentMode]?.label }}</dd></div>
            </dl>
          </section>
          <div ref="sidebarSettings"></div>
          <section class="overview-card mc-overview mc-history" aria-label="生成记录">
            <h3 class="mc-overview-heading">
              <span><Clock /></span>生成记录
            </h3>
            <ul v-if="historyRecords.length" class="mc-history-list">
              <li v-for="{ record, number } in historyRecords" :key="record.id" class="mc-history-row">
                <button type="button" class="mc-history-item" :aria-current="jobId === record.id ? 'true' : undefined"
                  @click="openHistory(record)">
                  <span class="mc-history-number">{{ number }}</span>
                  <time :title="timeLabel(record.createdAt)">{{ timeLabel(record.createdAt) }}</time>
                  <span v-if="record.status === 'saved' || record.savedActions?.length" class="badge ok mc-history-published">
                    {{ record.status === 'saved' ? '已入库' : '已入库 ' + record.savedActions.length + ' 个' }}
                  </span>
                  <span v-if="jobId === record.id" class="mc-history-current" aria-hidden="true">（当前）</span>
                </button>
                <button type="button" class="mc-history-delete" :aria-label="'删除生成记录 ' + number" title="删除生成记录"
                  @click="deleteRecord(record)"><Close aria-hidden="true" /></button>
              </li>
            </ul>
            <p v-else class="mc-history-empty">暂无生成记录</p>
          </section>
        </div>
        <div ref="sidebarControls" class="mc-sidebar-controls"></div>
      </div>
    </aside>
    <dialog ref="overflowDialog" class="mc-overflow-dialog" aria-label="生成记录已满">
      <h3>生成记录已满</h3>
      <p v-if="overflowTarget">
        {{ embedded ? '当前动作' : '' }}最多保留 {{ MAX_GENERATION_RECORDS }} 条生成记录。继续生成将删除最早的一条（{{ timeLabel(overflowTarget.createdAt) }}）。
      </p>
      <div class="mc-overflow-actions">
        <button type="button" class="mc-button" autofocus @click="overflowDialog.close()">取消</button>
        <button type="button" class="btn mc-button motion-generate-action is-emphasis" @click="confirmGenerationOverflow">继续生成</button>
      </div>
    </dialog>
  </div>
  <ActionImportDialog v-if="publicationDraft" :draft="publicationDraft"
    @close="publicationDraft = null" @saved="onPublicationSaved" />
</template>

<style scoped>
.mc-overflow-dialog { width:min(400px,calc(100vw - 32px)); padding:20px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); box-shadow:0 12px 36px #17203333; }
.mc-overflow-dialog::backdrop { background:#17203366; }
.mc-overflow-dialog h3 { margin:0; font-size:15px; }
.mc-overflow-dialog p { margin:12px 0 18px; color:var(--text-dim); font-size:13px; line-height:1.6; }
.mc-overflow-actions { display:flex; justify-content:flex-end; gap:8px; }
.mc-overflow-actions > .mc-button { flex:0 0 auto; width:auto; min-width:72px; white-space:nowrap; }
.mc-overflow-actions > .mc-button.is-emphasis { min-width:96px; }
.mc-service-state { margin:0; color:var(--text-dim); font-size:11px; }
.mc-service-state .mc-button { min-height:24px; padding:0 6px; margin-left:4px; font-size:11px; }
.mc-result-preview { margin-top:8px; }
.mc-result-preview :deep(.bvh-result-preview) { height:280px; }
.mc-saved-actions { margin:8px 0 0; padding-left:18px; }
.mc-import-preview { position:relative; height:168px; margin-top:8px; overflow:hidden; background:var(--panel-2); }
.mc-text-body { container-type:inline-size; }
.mc-text-workspace { --motion-editor-surface:var(--panel-2); display:grid; gap:18px; align-items:start; }
.mc-text-editor,.mc-text-result { min-width:0; }
.mc-text-result {
  --mc-placement-control-height:26px; --mc-placement-button-width:60px;
  display:flex; flex-direction:column; border:1px solid var(--border); border-radius:var(--ui-radius,4px); overflow:hidden;
}
.mc-result-header { flex:none; padding:11px 12px; border-bottom:1px solid var(--border); }
.mc-result-header:has(.mc-placement-views) { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 12px; min-height:42px; }
.mc-result-header .mc-section-heading { flex-wrap:wrap; gap:6px; }
.mc-placement-views { display:flex; gap:4px; flex:none; }
.mc-placement-views .mc-button {
  box-sizing:border-box; width:var(--mc-placement-button-width); height:var(--mc-placement-control-height);
  min-height:0; padding:0 4px; font-size:11px;
}
.mc-placement-views .mc-button[aria-pressed=true] { color:var(--accent); border-color:var(--accent); background:var(--accent-soft); }
.mc-placement-stage { position:absolute; inset:0; min-width:0; min-height:0; }
.mc-placement-stage:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; z-index:1; }
.mc-text-result .mc-generation-preview { height:300px; }
.mc-text-result :deep(.result-editor-transport) { border-top-color:var(--border-soft); }
.mc-result-message { display:grid; gap:5px; justify-items:center; color:var(--text-dim); font-size:12px; }
.mc-result-message strong { display:flex; align-items:center; gap:6px; color:var(--text); font-size:13px; font-weight:500; }
.mc-empty-actions { display:flex; flex-wrap:wrap; justify-content:center; gap:8px; margin-top:6px; }
.mc-result-message .mc-empty-action { width:auto; min-width:84px; }
.mc-empty-choices { align-items:center; gap:6px; }
.mc-empty-choices .mc-button { width:auto; padding-inline:8px; font-size:12px; white-space:nowrap; }
.mc-result-message progress { width:min(180px,100%); height:6px; accent-color:var(--accent); }
.mc-result-message .mc-saved-actions { margin:0; }
.mc-result-alert { display:grid; place-items:center; width:14px; height:14px; border-radius:50%; background:#e86d57; color:#fff; font-size:10px; font-weight:600; }
.mc-history-number { align-self:center; color:var(--text-dim); font-size:14px; font-weight:600; font-variant-numeric:tabular-nums; }
.mc-history-item[aria-current=true] .mc-history-number { color:var(--accent); }
@container (min-width:780px) {
  .mc-text-workspace { height:100%; grid-template-columns:repeat(2,minmax(0,1fr)); align-items:stretch; }
  .mc-text-editor,.mc-text-result { display:flex; flex-direction:column; min-height:0; overflow:auto; }
  .mc-text-editor { --mt-pane-rows:repeat(2,minmax(0,1fr)); --mt-pane-overflow:auto; }
  .mc-text-result .mc-generation-preview { flex:1; height:auto; min-height:225px; }
  .mc-generation-preview :deep(.result-editor-transport) { min-height:var(--mc-transport-height,132px); }
}

:is(.mc-music-workspace,.mc-video-workspace) { height:100%; grid-template-columns:repeat(2,minmax(0,1fr)); align-items:stretch; }
:is(.mc-music-workspace,.mc-video-workspace) .mc-text-result { min-height:0; container-type:inline-size; }
:is(.mc-music-workspace,.mc-video-workspace) .mc-generation-preview { flex:1; height:auto; min-height:225px; }
@container (max-width:290px) {
  :is(.mc-music-workspace,.mc-video-workspace) :deep(.result-editor-buttons) { gap:5px; }
  :is(.mc-music-workspace,.mc-video-workspace) :deep(.result-editor-buttons button) { width:28px; height:30px; }
  :is(.mc-music-workspace,.mc-video-workspace) :deep(.result-editor-buttons .result-play) { width:36px; height:36px; }
}
.mc-mask { z-index:400; padding:16px; }
.mc-panel { width:900px; max-width:100%; color:var(--text); background:var(--panel); border:1px solid var(--border); border-radius:var(--ui-radius,4px); display:flex; flex-direction:column; overflow:hidden; font-size:13px; line-height:1.55; }
.modal-panel.mc-panel { max-height:calc(100dvh - 48px); box-shadow:var(--ui-overlay-shadow); }
.mc-embedded { display:grid; grid-template-columns:minmax(0,1fr) 280px; gap:12px; height:calc(100dvh - 116px); min-height:420px; }
.mc-embedded .mc-panel { width:100%; min-width:0; min-height:0; }
.mc-embedded .rightstack { min-height:0; }
.mc-panel:focus { outline:none; }
.mc-sidebar { box-sizing:border-box; display:flex; flex-direction:column; gap:10px; height:100%; min-height:0; padding:14px; background:var(--panel); border:1px solid var(--border); border-radius:var(--ui-radius,4px); color:var(--text); }
.mc-sidebar .mc-back { min-height:28px; padding:0 8px; white-space:nowrap; font-size:11px; }
.mc-save-fields.mc-save-fields-embedded { grid-template-columns:minmax(0,260px); }
.mc-sidebar-body { flex:1; min-height:0; overflow:auto; }
.mc-overview { border:1px solid var(--border); border-radius:var(--ui-radius,4px); overflow:hidden; }
.mc-overview-heading { display:flex; align-items:center; gap:7px; margin:0; padding:6px 10px; background:var(--panel-2); border-bottom:1px solid var(--border); font-size:12px; font-weight:600; }
.mc-overview-heading span { display:grid; place-items:center; width:19px; height:19px; border-radius:var(--ui-radius,4px); background:#16a34a; color:#fff; }
.mc-overview-heading svg { width:14px; height:14px; }
.mc-overview-metrics { display:flex; margin:0; padding:11px 10px; }
.mc-overview-metrics>div { flex:1; min-width:0; padding:0 8px; border-right:1px solid var(--border); }
.mc-overview-metrics>div:first-child { padding-left:0; }
.mc-overview-metrics>div:last-child { border-right:0; padding-right:0; }
.mc-overview-metrics dt { color:var(--text-dim); font-size:11px; }
.mc-overview-metrics dd { margin:4px 0 0; font-size:14px; font-weight:600; font-variant-numeric:tabular-nums; }
.mc-overview-metrics small { font-size:11px; font-weight:400; color:var(--text-dim); }
.mc-generation-settings { margin-top:10px; }
.mc-settings-model { margin-left:auto; color:var(--text-dim); font-size:12px; font-weight:400; }
.mc-settings-body { display:grid; gap:10px; padding:10px; }
.mc-history { margin-top:10px; }
.mc-history-list { display:grid; gap:6px; margin:0; padding:6px; list-style:none; }
.mc-history-row {
  display:grid; grid-template-columns:minmax(0,1fr) 28px; border:1px solid var(--border);
  border-radius:var(--ui-radius,4px); overflow:hidden; background:var(--panel);
}
.mc-history-row:hover { border-color:var(--accent); }
.mc-history-row:has(.mc-history-item[aria-current=true]) { border-color:var(--accent); background:var(--accent-soft); }
.mc-history-item { display:flex; align-items:center; gap:6px; min-width:0; min-height:34px; padding:6px 8px; border:0; background:transparent; color:var(--text); text-align:left; font:inherit; cursor:pointer; }
.mc-history-item time { min-width:0; overflow:hidden; color:var(--text-dim); font-variant-numeric:tabular-nums; font-size:11px; text-overflow:ellipsis; white-space:nowrap; }
.mc-history-published { flex:none; padding:1px 4px; font-size:10px; white-space:nowrap; }
.mc-history-current { flex:none; color:var(--accent); font-size:11px; font-weight:600; white-space:nowrap; }
.mc-history-delete { display:grid; place-items:center; padding:0; border:0; border-left:1px solid var(--border); background:transparent; color:var(--text-faint); cursor:pointer; }
.mc-history-delete svg { width:13px; height:13px; }
.mc-history-delete:hover { color:var(--danger); background:color-mix(in srgb,var(--danger) 8%,transparent); }
.mc-history-row :is(button):focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
.mc-history-empty { margin:0; padding:10px; color:var(--text-dim); font-size:11px; }
.mc-inline-error { margin:0 0 7px; padding:6px 8px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); color:var(--danger); font-size:12px; }
.mc-sidebar-controls { flex:none; border-top:1px solid var(--border); padding-top:12px; }
.mc-sidebar-controls .mc-footer { display:grid; grid-template-columns:minmax(0,1fr); padding:0; border:0; }
.mc-sidebar-controls .mc-footer-hint { grid-row:1; }
.mc-sidebar-controls .mc-footer .mc-button:is(.primary,.is-emphasis) { margin-left:0; width:100%; }
.mc-header { display:flex; justify-content:space-between; align-items:center; gap:16px; padding:16px 20px; border-bottom:1px solid var(--border); flex:none; }.mc-header :is(h1,h2) { font-size:16px; font-weight:600; margin:0; }.mc-header p { color:var(--text-dim); font-size:12px; margin:4px 0 0; }
.mc-steps { display:flex; align-items:center; gap:24px; padding:12px 20px; border-bottom:1px solid var(--border); flex:none; }.mc-steps>span { display:flex; align-items:center; gap:8px; color:var(--text-dim); font-size:12px; }.mc-steps i { display:grid; place-items:center; width:22px; height:22px; border:1px solid var(--border); border-radius:50%; font-size:12px; font-style:normal; }.mc-steps .active { color:var(--accent); font-weight:600; }.mc-steps .active i { background:var(--accent-strong); border-color:var(--accent-strong); color:#fff; }.mc-steps .complete i { color:var(--ok); border-color:var(--ok); }
.mc-body { flex:1; min-height:0; overflow:auto; padding:20px; overscroll-behavior:contain; }.mc-body h3 { margin:0; font-size:13px; font-weight:600; }
.mc-text-layout { box-sizing:border-box; }
.mc-text-panel { border:0; border-radius:0; background:transparent; }
.mc-text-panel > .mc-body { padding:0; }
.mc-button,.mc-icon,.mc-mode-tabs button,.mc-presets button,.mc-examples button { display:inline-flex; align-items:center; justify-content:center; gap:6px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); min-height:32px; padding:0 12px; font-size:13px; font-weight:500; font-family:inherit; cursor:pointer; }.mc-button:hover,.mc-presets button:hover { border-color:var(--accent); color:var(--accent); }.mc-button.primary { color:#fff; background:var(--accent-strong); border-color:var(--accent-strong); }.mc-button.primary:hover { filter:brightness(1.06); }.mc-panel button:disabled { opacity:.5; cursor:not-allowed; }.mc-panel :is(button,input,select,textarea):focus-visible { outline:2px solid var(--accent); outline-offset:2px; }.mc-icon { width:28px; min-height:28px; padding:0; flex:none; font-size:20px; border-color:transparent; color:var(--text-dim); }.mc-icon:hover { background:var(--panel-2); }
.mc-choose { display:grid; grid-template-columns:1fr 1fr; gap:16px; }.mc-choose>button:not(.mc-text-link) { display:flex; flex-direction:column; gap:8px; align-items:flex-start; text-align:left; padding:20px; min-height:140px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); color:var(--text); background:var(--panel); }.mc-choose>button:hover { border-color:var(--accent); }.mc-choose b { font-size:16px; font-weight:600; }.mc-choose span { font-size:13px; color:var(--text-dim); }.mc-choose small { font-size:12px; color:var(--text-dim); }.mc-text-link { grid-column:1/-1; border:0; background:transparent; color:var(--accent); font-size:13px; text-align:left; padding:0; }
.mc-mode-tabs { display:grid; grid-template-columns:1fr 1fr; border:1px solid var(--border); border-radius:var(--ui-radius,4px); overflow:hidden; }.mc-mode-tabs button { min-height:52px; border:0; border-radius:0; justify-content:flex-start; padding:8px 16px; gap:12px; }.mc-mode-tabs button+button { border-left:1px solid var(--border); }.mc-mode-tabs b { font-size:13px; font-weight:600; }.mc-mode-tabs span { margin-left:auto; font-size:12px; color:var(--text-dim); }.mc-mode-tabs .active { color:var(--accent); background:var(--accent-soft); }
.mc-help { margin:8px 0 16px; font-size:12px; color:var(--text-dim); line-height:1.6; }.mc-muted { color:var(--text-dim); font-size:12px; }.mc-field { display:flex; flex-direction:column; gap:6px; min-width:0; }.mc-field>span { font-size:13px; font-weight:500; }.mc-field small { margin-left:6px; font-size:12px; font-weight:400; color:var(--text-dim); }.mc-panel :is(input[type=text],input[type=number],textarea,select),.mc-settings-body :is(input[type=number],select) { min-height:32px; width:100%; padding:5px 10px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); font-family:inherit; font-size:13px; font-weight:400; line-height:1.5; }.mc-panel textarea { min-height:64px; resize:vertical; }.mc-panel input[type=checkbox] { accent-color:var(--accent-strong); width:14px; height:14px; margin:0; flex:none; }.mc-panel input[type=range] { accent-color:var(--accent-strong); }
.mc-examples { display:flex; align-items:center; gap:8px; margin:8px 0 16px; font-size:12px; color:var(--text-dim); flex-wrap:wrap; }.mc-examples button { min-height:28px; font-size:12px; background:var(--panel-2); }.mc-duration-row { display:flex; gap:16px; align-items:flex-end; flex-wrap:wrap; margin-bottom:20px; }.mc-inline { display:flex; align-items:center; gap:8px; }.mc-inline input[type=number] { width:88px; }.mc-presets { display:flex; align-items:center; gap:0; flex-wrap:wrap; }.mc-presets button { border-radius:0; min-height:32px; padding:0 12px; }.mc-presets button:first-of-type { border-radius:var(--ui-radius) 0 0 var(--ui-radius); }.mc-presets button:last-of-type { border-radius:0 var(--ui-radius) var(--ui-radius) 0; }.mc-presets button+button { margin-left:-1px; }.mc-presets .active { color:var(--accent); background:var(--accent-soft); border-color:var(--accent); z-index:1; }.mc-presets>.mc-muted { margin-right:12px; }
.mc-section-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.mc-result-segments { list-style:none; padding:0; margin:12px 0; display:grid; gap:8px; }.mc-result-segments li { display:flex; gap:12px; font-size:12px; }.mc-result-segments span { min-width:80px; color:var(--accent); font-variant-numeric:tabular-nums; }
.mc-running { min-height:240px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; text-align:center; }.mc-running h3 { font-size:16px; }.mc-running p { margin:0; color:var(--text-dim); font-size:13px; }.mc-running-icon { font-size:32px; color:var(--accent); }.mc-done-icon { display:grid; place-items:center; width:40px; height:40px; border-radius:50%; color:var(--ok); background:var(--panel-2); font-size:24px; }.mc-running progress { width:min(360px,100%); height:6px; accent-color:var(--accent-strong); border:0; border-radius:var(--ui-radius); }
.mc-result-input,.mc-review { border-top:1px solid var(--border); margin-top:20px; padding-top:16px; }.mc-result-input p { margin:8px 0; color:var(--text-dim); }.mc-result-keys { display:flex; gap:12px; flex-wrap:wrap; }.mc-result-keys>span { display:flex; flex-direction:column; align-items:center; gap:4px; font-size:12px; }.mc-result-keys img { width:40px; height:48px; object-fit:cover; border-radius:var(--ui-radius); }.mc-review-options { display:flex; align-items:center; flex-wrap:wrap; gap:16px; margin:12px 0; }.mc-review-options label { display:flex; align-items:center; gap:6px; font-size:12px; }.mc-save-fields { display:grid; grid-template-columns:2fr 1fr; gap:16px; margin-top:16px; }
.mc-upload { display:flex; flex-direction:column; align-items:center; gap:12px; padding:24px; margin-top:16px; border:1px dashed var(--border); border-radius:var(--ui-radius); background:var(--panel-2); }.mc-upload b { font-size:13px; font-weight:500; overflow-wrap:anywhere; }.mc-upload span { font-size:12px; color:var(--text-dim); }.mc-upload input { max-width:100%; }.mc-error { font-size:12px; color:var(--danger); margin:12px 0 0; }
.mc-footer { display:flex; align-items:center; gap:8px; padding:12px 20px; border-top:1px solid var(--border); background:var(--panel); flex:none; }.mc-footer .mc-button { min-height:36px; white-space:nowrap; }.mc-footer-hint { flex:1; min-width:0; font-size:12px; color:var(--text-dim); }.mc-footer .mc-button.primary { margin-left:auto; }
.mc-hint,.mc-help,.mc-footer-hint,.mc-error,.mc-header p,.mc-field small,.mc-mode-tabs span,.mc-timeline-empty,.mc-examples>span,.mc-choose>button:not(.mc-text-link)>span,.mc-choose small { color:var(--ui-hint-color,#faad14); font-size:var(--ui-hint-size, 10px); font-weight:400; line-height:1.6; }
.mc-panel :is(input,textarea)::placeholder { color:var(--ui-hint-color,#faad14); font-size:var(--ui-hint-size, 10px); opacity:1; }
.mc-running p.mc-hint,.mc-running span.mc-hint,.mc-running p:last-of-type,.mc-running:has(.mc-done-icon) p { color:var(--ui-hint-color,#faad14); font-size:var(--ui-hint-size, 10px); font-weight:400; line-height:1.6; }
@media(max-width:700px) { .mc-header,.mc-body { padding:16px; }.mc-steps { gap:12px; padding:12px 16px; }.mc-steps>span { gap:5px; font-size:11px; }.mc-mode-tabs button { flex-direction:column; gap:2px; align-items:flex-start; }.mc-mode-tabs span { margin-left:0; }.mc-choose { grid-template-columns:1fr; }.mc-footer { flex-wrap:wrap; padding:12px 16px; }.mc-footer-hint { flex-basis:100%; order:-1; }.mc-save-fields { grid-template-columns:1fr; } .mc-import-preview { height:140px; }}
</style>
