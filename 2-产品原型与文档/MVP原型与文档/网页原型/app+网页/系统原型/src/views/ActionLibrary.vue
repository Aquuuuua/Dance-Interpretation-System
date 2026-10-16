<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import * as THREE from 'three'
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import PageHeader from '../components/PageHeader.vue'
import { ROBOT_MODELS, addAction, humanActions, removeAction, robotActions } from '../lib/actionStore'
import { startSkeletonPreview } from '../lib/proto'
import { currentAccount, hasPerm } from '../lib/authStore'

const canCreateAction = computed(() => hasPerm('actions:create'))
const canUpdateAction = computed(() => hasPerm('actions:update'))
const canDeleteAction = computed(() => hasPerm('actions:delete'))

const q = ref('')
const filtersExpanded = ref(false)
const bodyFilter = ref('全部')
const moveFilter = ref('全部')
const previewAction = ref(null)
const previewCanvas = ref(null)
const showCreateModal = ref(false)
const showProgressModal = ref(false)
const showConfirmModal = ref(false)
const confirmCanvas = ref(null)
const pendingResult = ref(null)
const pendingDelete = ref(null)
const selectedFile = ref(null)
const fileError = ref('')
const createError = ref('')
const steps = ref([])
const page = ref(1)
const pageSize = ref(10)
const pageSizeOptions = [10, 20, 50]
const MOVE_TAGS = ['有位移', '无位移']
const BODY_TAGS = ['上肢', '下肢', '全身', '头部']
const form = reactive({
  name: '',
  model: 'G1',
  moveTag: '有位移',
  bodyTag: '全身',
  styleTag: '',
  denoise: true,
  smooth: true,
  footlock: true,
  loopfix: false,
})

let previewStop = null
let progressTimer = null

// ---------- 上传素材时的真实预览+剪辑：选完文件立刻弹窗，用跟 DanceWorkbench.vue 里
// 同一套 BVHLoader + AnimationMixer 手动seek的写法，真骨骼渲染、真按帧数拖动，不是随便画个假人。
// 导出（确认使用）时直接对原始文本的 MOTION 行按帧号切片重组，不经三维对象转一圈，避免精度损失。
const showTrimModal = ref(false)
const trimCanvas = ref(null)
const rangehintEl = ref(null)
const trimState = reactive({
  headerLines: [], frameTimeLine: '', motionLines: [], frameTime: 1 / 120,
  totalFrames: 0, baseName: '', inFrame: 0, outFrame: 0,
})
const trimPlaying = ref(false)
const trimScrub = ref(0)
const trimmedInfo = ref(null)
let originalFile = null
let rawBvhText = ''
let trimRenderer = null, trimScene = null, trimCamera = null, trimControls = null
let trimMixer = null, trimAction = null, trimRoot = null, trimHelper = null
let trimRaf = null, trimClock = null

function parseBvhText(text) {
  const lines = text.split(/\r\n|\r|\n/)
  const motionIdx = lines.findIndex(l => l.trim() === 'MOTION')
  if (motionIdx < 0) throw new Error('没找到 MOTION 段，不是有效的 BVH 文件')
  const headerLines = lines.slice(0, motionIdx)
  const frameTimeLine = lines[motionIdx + 2]
  const frameTime = parseFloat(frameTimeLine.split(':')[1].trim())
  const motionLines = lines.slice(motionIdx + 3).filter(l => l.trim().length > 0)
  return { headerLines, frameTimeLine, frameTime, motionLines }
}

function ensureTrimScene() {
  if (trimRenderer) return
  const canvas = trimCanvas.value
  if (!canvas) return
  trimRenderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  trimRenderer.setPixelRatio(window.devicePixelRatio || 1)
  trimScene = new THREE.Scene()
  trimScene.background = new THREE.Color(0x0b1220)
  trimScene.add(new THREE.GridHelper(400, 20, 0x2a3040, 0x1a2333))
  trimScene.add(new THREE.AmbientLight(0xffffff, 0.9))
  trimCamera = new THREE.PerspectiveCamera(45, 1, 1, 5000)
  trimCamera.position.set(0, 160, 320)
  trimControls = new OrbitControls(trimCamera, trimRenderer.domElement)
  trimControls.target.set(0, 90, 0)
  trimControls.update()
  trimClock = new THREE.Clock()
  animateTrim()
}

function animateTrim() {
  trimRaf = requestAnimationFrame(animateTrim)
  if (!trimRenderer) return
  const canvas = trimRenderer.domElement
  const w = canvas.clientWidth || 700, h = canvas.clientHeight || 360
  trimRenderer.setSize(w, h, false)
  trimCamera.aspect = w / h
  trimCamera.updateProjectionMatrix()
  trimControls.update()
  const dt = trimClock.getDelta()
  if (trimPlaying.value && trimAction) {
    let t = trimAction.time + dt
    const outT = trimState.outFrame * trimState.frameTime
    const inT = trimState.inFrame * trimState.frameTime
    if (t >= outT) t = inT // 播放到选区终点后循环回选区起点
    trimAction.time = t
    trimMixer.update(0)
    trimScrub.value = Math.round(t / trimState.frameTime)
  }
  trimRenderer.render(trimScene, trimCamera)
}

function teardownTrimScene() {
  if (trimRaf) cancelAnimationFrame(trimRaf)
  trimRaf = null
  if (trimControls) trimControls.dispose()
  if (trimRenderer) trimRenderer.dispose()
  trimRenderer = null; trimScene = null; trimCamera = null; trimControls = null
  trimMixer = null; trimAction = null; trimRoot = null; trimHelper = null
}

function swapInTrimSkeleton(rootBone) {
  if (trimRoot) trimScene.remove(trimRoot)
  if (trimHelper) trimScene.remove(trimHelper)
  trimRoot = rootBone
  trimScene.add(trimRoot)
  trimHelper = new THREE.SkeletonHelper(trimRoot)
  trimScene.add(trimHelper)
}

function frameTrimSkeleton(rootBone) {
  rootBone.updateWorldMatrix(true, true)
  const box = new THREE.Box3()
  const v = new THREE.Vector3()
  let count = 0
  rootBone.traverse(obj => { obj.getWorldPosition(v); box.expandByPoint(v); count++ })
  if (count === 0 || box.isEmpty()) return
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const maxDim = Math.max(size.x, size.y, size.z, 1)
  const fovRad = trimCamera.fov * Math.PI / 180
  const dist = (maxDim / 2) / Math.tan(fovRad / 2) * 1.5
  trimCamera.position.set(center.x, center.y, center.z + dist)
  trimCamera.near = Math.max(0.5, dist / 100)
  trimCamera.far = dist * 10
  trimCamera.updateProjectionMatrix()
  trimControls.target.copy(center)
  trimControls.update()
}

function mountTrimSkeleton(text) {
  ensureTrimScene()
  let result
  try {
    result = new BVHLoader().parse(text)
  } catch (err) {
    fileError.value = '骨骼解析失败（文本本身没问题，但读不出骨骼）：' + err.message
    return false
  }
  swapInTrimSkeleton(result.skeleton.bones[0])
  trimMixer = new THREE.AnimationMixer(trimRoot)
  trimAction = trimMixer.clipAction(result.clip)
  trimAction.play()
  trimAction.time = trimScrub.value * trimState.frameTime
  trimMixer.update(0)
  frameTrimSkeleton(trimRoot)
  return true
}

async function openTrimForFile(file) {
  const text = await file.text()
  let parsed
  try {
    parsed = parseBvhText(text)
  } catch (err) {
    fileError.value = '解析失败：' + err.message
    return
  }
  originalFile = file
  rawBvhText = text
  trimState.headerLines = parsed.headerLines
  trimState.frameTimeLine = parsed.frameTimeLine
  trimState.motionLines = parsed.motionLines
  trimState.frameTime = parsed.frameTime
  trimState.totalFrames = parsed.motionLines.length
  trimState.baseName = file.name.replace(/\.bvh$/i, '')
  trimState.inFrame = 0
  trimState.outFrame = trimState.totalFrames - 1
  trimScrub.value = 0
  trimPlaying.value = false
  trimmedInfo.value = null
  showTrimModal.value = true
  await nextTick()
  mountTrimSkeleton(rawBvhText)
}

function reopenTrim() {
  if (!originalFile) return
  trimPlaying.value = false
  showTrimModal.value = true
  nextTick(() => mountTrimSkeleton(rawBvhText))
}

function trimSeek(f) {
  f = Math.max(0, Math.min(trimState.totalFrames - 1, f))
  trimScrub.value = f
  if (trimAction) {
    trimAction.time = f * trimState.frameTime
    trimMixer.update(0)
  }
}
function onTrimScrubInput(e) { trimPlaying.value = false; trimSeek(+e.target.value) }
function trimStepBack() { trimPlaying.value = false; trimSeek(trimScrub.value - 1) }
function trimStepFwd() { trimPlaying.value = false; trimSeek(trimScrub.value + 1) }
// 播放键只预览选中片段：当前播放头不在选区内（比如刚拖完选区、或者暂停时手动拖到了选区外）
// 就先跳回选区起点再放，不然会先播一段选区外的内容才绕回来，跟"只预览选中片段"的预期不符。
function toggleTrimPlay() {
  if (!trimAction) return
  if (!trimPlaying.value) {
    const inT = trimState.inFrame * trimState.frameTime
    const outT = trimState.outFrame * trimState.frameTime
    if (trimAction.time < inT || trimAction.time >= outT) {
      trimAction.time = inT
      trimMixer.update(0)
      trimScrub.value = trimState.inFrame
    }
  }
  trimPlaying.value = !trimPlaying.value
}
function setTrimIn() { trimState.inFrame = Math.min(trimScrub.value, trimState.outFrame) }
function setTrimOut() { trimState.outFrame = Math.max(trimScrub.value, trimState.inFrame) }
// 选区高亮条本身可以左右拖动整体平移（起点/终点一起移、选区时长不变）——比每次都要先拖播放头
// 再点"设为起点/终点"重新框一遍选区快很多，尤其是选区已经调得比较准、只是想整体挪个位置的时候。
let bandDrag = null
function startBandDrag(e) {
  const total = Math.max(1, trimState.totalFrames - 1)
  const trackW = rangehintEl.value?.clientWidth || 1
  bandDrag = { startX: e.clientX, startIn: trimState.inFrame, startOut: trimState.outFrame, total, trackW }
  window.addEventListener('pointermove', onBandDrag)
  window.addEventListener('pointerup', endBandDrag)
  e.preventDefault()
}
function onBandDrag(e) {
  if (!bandDrag) return
  const dFrames = Math.round((e.clientX - bandDrag.startX) / bandDrag.trackW * bandDrag.total)
  let newIn = bandDrag.startIn + dFrames
  let newOut = bandDrag.startOut + dFrames
  if (newIn < 0) { newOut -= newIn; newIn = 0 }
  if (newOut > bandDrag.total) { newIn -= (newOut - bandDrag.total); newOut = bandDrag.total }
  trimState.inFrame = newIn
  trimState.outFrame = newOut
}
function endBandDrag() {
  bandDrag = null
  window.removeEventListener('pointermove', onBandDrag)
  window.removeEventListener('pointerup', endBandDrag)
}
// 选区两端也能单独拖：左边界只挪起点、右边界只挪终点，互不影响对面那端——比每次都要先把
// 播放头拖到目标帧再点"设为起点/终点"精细调整快得多。edge 传 'in' 还是 'out' 决定挪哪一端；
// stopPropagation 避免同时触发 band 本体的整体平移拖拽。
let edgeDrag = null
function startEdgeDrag(e, edge) {
  e.stopPropagation()
  const total = Math.max(1, trimState.totalFrames - 1)
  const trackW = rangehintEl.value?.clientWidth || 1
  edgeDrag = { edge, startX: e.clientX, startIn: trimState.inFrame, startOut: trimState.outFrame, total, trackW }
  window.addEventListener('pointermove', onEdgeDrag)
  window.addEventListener('pointerup', endEdgeDrag)
  e.preventDefault()
}
function onEdgeDrag(e) {
  if (!edgeDrag) return
  const dFrames = Math.round((e.clientX - edgeDrag.startX) / edgeDrag.trackW * edgeDrag.total)
  if (edgeDrag.edge === 'in') {
    trimState.inFrame = Math.max(0, Math.min(edgeDrag.startOut, edgeDrag.startIn + dFrames))
  } else {
    trimState.outFrame = Math.min(edgeDrag.total, Math.max(edgeDrag.startIn, edgeDrag.startOut + dFrames))
  }
}
function endEdgeDrag() {
  edgeDrag = null
  window.removeEventListener('pointermove', onEdgeDrag)
  window.removeEventListener('pointerup', endEdgeDrag)
}

const trimTimeLbl = computed(() => {
  const total = Math.max(0, trimState.totalFrames - 1)
  return `第 ${trimScrub.value} / ${total} 帧 · ${(trimScrub.value * trimState.frameTime).toFixed(2)}s / ${(trimState.totalFrames * trimState.frameTime).toFixed(2)}s`
})
const trimRangeSpanFrames = computed(() => Math.max(0, trimState.outFrame - trimState.inFrame + 1))
const trimRangeSpanSec = computed(() => trimRangeSpanFrames.value * trimState.frameTime)
const trimBandStyle = computed(() => {
  const total = Math.max(1, trimState.totalFrames - 1)
  const left = trimState.inFrame / total * 100
  const right = trimState.outFrame / total * 100
  return { left: left + '%', width: Math.max(0, right - left) + '%' }
})
const isFullRange = computed(() => trimState.inFrame === 0 && trimState.outFrame === trimState.totalFrames - 1)

function buildTrimmedBvhText() {
  const seg = trimState.motionLines.slice(trimState.inFrame, trimState.outFrame + 1)
  return trimState.headerLines.join('\n') + '\n' +
    'MOTION\n' + 'Frames: ' + seg.length + '\n' + trimState.frameTimeLine + '\n' + seg.join('\n') + '\n'
}

function closeTrimModal() {
  teardownTrimScene()
  showTrimModal.value = false
}

function confirmTrim() {
  let file
  if (isFullRange.value) {
    file = originalFile
  } else {
    const text = buildTrimmedBvhText()
    const name = trimState.baseName + '_剪辑.bvh'
    file = new File([text], name, { type: 'text/plain' })
  }
  selectedFile.value = file
  trimmedInfo.value = {
    frames: trimRangeSpanFrames.value,
    duration: trimRangeSpanSec.value,
    totalDuration: trimState.totalFrames * trimState.frameTime,
    trimmed: !isFullRange.value,
  }
  // 用户还没手动填过名称，就拿文件名（去掉扩展名，剪辑过的话保留"_剪辑"后缀）兜底填上，
  // 省一次手动输入；已经填过的不覆盖，尊重用户自己起的名字。
  if (!form.name.trim()) form.name = trimState.baseName + (isFullRange.value ? '' : '_剪辑')
  closeTrimModal()
}

function cancelTrim() {
  closeTrimModal()
  // 取消就退回空上传状态，不留"选了但没确认"的中间态——跟这个页面处理结果确认失败时的做法一致
  selectedFile.value = null
  trimmedInfo.value = null
  originalFile = null
  rawBvhText = ''
}

// 组织隔离（前端假装）：只看得到自己组织的动作；平台管理员不挂组织，能看全部组织做巡检。
const allActions = computed(() => {
  const myOrg = currentAccount.value?.org
  return [
    ...humanActions.map(a => ({ ...a, kind: 'human' })),
    ...robotActions.map(a => ({ ...a, kind: 'robot' })),
  ]
    .filter(a => !myOrg || a.org === myOrg)
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
})

// 搜索框只匹配动作名称；部位、位移是封闭的固定维度，做成筛选区里可点选的单选标签行，
// 取交集同时生效，跟搜索框的过滤也同时生效。
const filteredList = computed(() => {
  const key = q.value.trim()
  return allActions.value.filter(a => {
    if (key && !String(a.name || '').includes(key)) return false
    if (bodyFilter.value !== '全部' && !actionTags(a).includes(bodyFilter.value)) return false
    if (moveFilter.value !== '全部' && !actionTags(a).includes(moveFilter.value)) return false
    return true
  })
})
const totalPages = computed(() => Math.max(1, Math.ceil(filteredList.value.length / pageSize.value)))
const list = computed(() => filteredList.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))

const doneCount = computed(() => steps.value.filter(s => s.status === 'done' || s.status === 'skipped').length)
const progressPct = computed(() => steps.value.length ? Math.round((doneCount.value / steps.value.length) * 100) : 0)
const currentStep = computed(() => steps.value.find(s => s.status === 'processing')?.label || (progressPct.value === 100 ? '处理完成，正在入库' : '等待开始'))

function resetForm() {
  form.name = ''
  form.model = 'G1'
  form.moveTag = '有位移'
  form.bodyTag = '全身'
  form.styleTag = ''
  form.denoise = true
  form.smooth = true
  form.footlock = true
  form.loopfix = false
  selectedFile.value = null
  fileError.value = ''
  createError.value = ''
  trimmedInfo.value = null
  originalFile = null
  rawBvhText = ''
}

function openCreate() {
  resetForm()
  showCreateModal.value = true
}

function closeCreate() {
  showCreateModal.value = false
}

function onPick(e) {
  const f = e.target.files?.[0]
  if (f) handleFile(f)
  e.target.value = ''
}

function onDrop(e) {
  const f = e.dataTransfer.files?.[0]
  if (f) handleFile(f)
}

function handleFile(f) {
  // 动捕数据来源已卡死为统一走 BVH 导出，不做多格式兼容，也不做跨软件的关节命名/旋转顺序/单位归一化适配
  const ext = f.name.split('.').pop().toLowerCase()
  const ok = ext === 'bvh'
  if (!ok) {
    fileError.value = '目前仅支持上传 BVH 格式的动捕文件'
    selectedFile.value = null
    return
  }
  fileError.value = ''
  // 选完文件立刻弹出真实骨骼预览+剪辑窗口，不是选完就直接收下——用户确认（或直接确认用完整段）之后才真正当作素材
  openTrimForFile(f)
}

function fmtSize(bytes) {
  if (!bytes) return ''
  if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB'
  return Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

const stepDefs = computed(() => [
  { key: 'parse', label: '文件上传与骨骼/关节数据解析', skipped: false },
  { key: 'denoise', label: '整体去噪', skipped: !form.denoise },
  { key: 'smooth', label: '整体平滑与补帧', skipped: !form.smooth },
  { key: 'footlock', label: '脚步锁定校正', skipped: !form.footlock },
  { key: 'loopfix', label: '循环优化（首尾自然过渡）', skipped: !form.loopfix },
  { key: 'finalize', label: '动作片段生成与预览', skipped: false },
])

function formTagList() {
  return [form.moveTag, form.bodyTag, form.styleTag.trim()].filter(Boolean)
}

function submitCreate() {
  createError.value = ''
  if (!form.name.trim()) {
    createError.value = '请输入动作名称'
    return
  }
  if (!selectedFile.value) {
    createError.value = '请上传动作素材'
    return
  }
  closeCreate()
  showProgressModal.value = true
  steps.value = stepDefs.value.map(s => ({ ...s, status: s.skipped ? 'skipped' : 'pending' }))
  runStep(0)
}

function runStep(i) {
  if (i >= steps.value.length) {
    const tagList = formTagList()
    const tags = tagList.join(' · ') || '未分类'
    pendingResult.value = {
      name: form.name.trim(),
      type: tags,
      tags,
      tagList,
      model: form.model,
    }
    progressTimer = setTimeout(() => {
      showProgressModal.value = false
      showConfirmModal.value = true
      nextTick(() => mountPreview(confirmCanvas.value))
    }, 650)
    return
  }
  if (steps.value[i].status === 'skipped') {
    runStep(i + 1)
    return
  }
  steps.value[i].status = 'processing'
  progressTimer = setTimeout(() => {
    steps.value[i].status = 'done'
    runStep(i + 1)
  }, 560)
}

function toggleStatus(a) {
  const found = humanActions.find(x => x.id === a.id) || robotActions.find(x => x.id === a.id)
  if (found) found.status = found.status === '已启用' ? '已禁用' : '已启用'
}

function nextStatusLabel(status) {
  return status === '已启用' ? '禁用' : '启用'
}

function statusClass(status) {
  return status === '已启用' ? 'ok' : 'warn'
}

function adaptedModel(a) {
  return a.model ? ROBOT_MODELS[a.model]?.label || a.modelLabel || '宇树G1' : '宇树G1'
}

function actionTags(a) {
  if (Array.isArray(a.tagList) && a.tagList.length) return a.tagList.filter(Boolean)
  const text = a.tags || a.type || '未分类'
  return String(text).split(/\s*·\s*|[,，/]\s*/).filter(Boolean)
}

function tagText(a) {
  return actionTags(a).join(' ')
}

function prevPage() {
  page.value = Math.max(1, page.value - 1)
}

function nextPage() {
  page.value = Math.min(totalPages.value, page.value + 1)
}

function askDelete(a) {
  pendingDelete.value = a
}

function confirmDelete() {
  if (pendingDelete.value) {
    if (previewAction.value?.id === pendingDelete.value.id) closePreview()
    removeAction(pendingDelete.value.id)
  }
  pendingDelete.value = null
}

function openPreview(a) {
  previewAction.value = a
  nextTick(() => {
    mountPreview(previewCanvas.value)
  })
}

function mountPreview(el) {
  if (previewStop) {
    previewStop()
    previewStop = null
  }
  if (el) previewStop = startSkeletonPreview(el, { color: '#1266ff', grid: true })
}

function closePreview() {
  if (previewStop) {
    previewStop()
    previewStop = null
  }
  previewAction.value = null
}

// 处理完成后不直接入库，先弹预览让用户自己判断这条动作是否可用：
// 通过 → 保存这个条目；不通过 → 退回上传界面，让用户重新上传，不留中间态。
function confirmResultPass() {
  if (pendingResult.value) addAction('robot', pendingResult.value)
  if (previewStop) { previewStop(); previewStop = null }
  pendingResult.value = null
  showConfirmModal.value = false
  resetForm()
}

function confirmResultFail() {
  if (previewStop) { previewStop(); previewStop = null }
  pendingResult.value = null
  showConfirmModal.value = false
  fileError.value = ''
  selectedFile.value = null
  showCreateModal.value = true
}

onBeforeUnmount(() => {
  if (previewStop) previewStop()
  clearTimeout(progressTimer)
  teardownTrimScene()
  endBandDrag()
  endEdgeDrag()
})

watch([q, pageSize, bodyFilter, moveFilter], () => {
  page.value = 1
})

watch(totalPages, (next) => {
  if (page.value > next) page.value = next
})
</script>

<template>
  <div>
    <PageHeader title="动作库生成与管理">
    </PageHeader>

    <div class="layout single">
      <section class="panel action-page-card">
        <div class="table-toolbar">
          <input class="search" type="text" v-model="q" placeholder="搜索动作名称">
          <button type="button" class="btn small ghost filtertoggle" @click="filtersExpanded = !filtersExpanded">
            筛选{{ filtersExpanded ? ' ▲' : ' ▼' }}
          </button>
          <span class="filtersummary" v-if="!filtersExpanded && (bodyFilter!=='全部' || moveFilter!=='全部')">
            {{ [bodyFilter!=='全部' && ('部位·'+bodyFilter), moveFilter!=='全部' && ('位移·'+moveFilter)].filter(Boolean).join(' · ') }}
          </span>
          <button class="pill-btn primary create-btn" :disabled="!canCreateAction" :title="!canCreateAction ? '没有新增权限，不能新建' : ''" @click="openCreate">+ 新建动作</button>
        </div>

        <div class="filterbody" v-show="filtersExpanded">
          <div class="filtergroup">
            <span class="filterlabel">部位</span>
            <div class="tabs">
              <button type="button" class="tab" :class="{active: bodyFilter==='全部'}" @click="bodyFilter='全部'">全部</button>
              <button type="button" class="tab" v-for="t in BODY_TAGS" :key="t" :class="{active: bodyFilter===t}" @click="bodyFilter=t">{{ t }}</button>
            </div>
          </div>
          <div class="filtergroup">
            <span class="filterlabel">位移</span>
            <div class="tabs">
              <button type="button" class="tab" :class="{active: moveFilter==='全部'}" @click="moveFilter='全部'">全部</button>
              <button type="button" class="tab" v-for="t in MOVE_TAGS" :key="t" :class="{active: moveFilter===t}" @click="moveFilter=t">{{ t }}</button>
            </div>
          </div>
        </div>

        <div class="table-wrap">
          <table class="datatable">
            <colgroup>
              <col style="width: 260px">
              <col style="width: 130px">
              <col style="width: 210px">
              <col style="width: 90px">
              <col style="width: 150px">
              <col style="width: 100px">
              <col style="width: 180px">
            </colgroup>
            <thead>
              <tr>
                <th>动作名称</th>
                <th>适配机型</th>
                <th>标签</th>
                <th>创建人</th>
                <th>创建时间</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in list" :key="a.id">
                <td>
                  <div class="name-cell">
                    <b>{{ a.name }}</b>
                  </div>
                </td>
                <td>{{ adaptedModel(a) }}</td>
                <td>
                  <div class="tag-chips">
                    <span class="chip" v-for="tag in actionTags(a)" :key="tag">{{ tag }}</span>
                  </div>
                </td>
                <td>{{ a.creator }}</td>
                <td>{{ a.createdAt }}</td>
                <td><span class="badge" :class="statusClass(a.status)">{{ a.status }}</span></td>
                <td>
                  <div class="row-actions">
                    <button class="action-btn" @click="openPreview(a)">预览</button>
                    <button class="action-btn subtle" :disabled="!canUpdateAction" :title="!canUpdateAction ? '没有修改权限，不能改' : ''" @click="toggleStatus(a)">{{ nextStatusLabel(a.status) }}</button>
                    <button class="action-btn danger" :disabled="!canDeleteAction" :title="!canDeleteAction ? '没有删除权限，不能删' : ''" @click="askDelete(a)">删除</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="!filteredList.length" class="empty-table">没有匹配的动作</div>
        </div>
        <div class="pagination-bar">
          <span>共 {{ filteredList.length }} 条</span>
          <label>每页
            <select v-model.number="pageSize">
              <option v-for="size in pageSizeOptions" :key="size" :value="size">{{ size }} 条</option>
            </select>
          </label>
          <button type="button" class="page-btn" :disabled="page <= 1" @click="prevPage">上一页</button>
          <span class="page-indicator">{{ page }} / {{ totalPages }}</span>
          <button type="button" class="page-btn" :disabled="page >= totalPages" @click="nextPage">下一页</button>
        </div>
      </section>
    </div>

    <div class="modal-mask" v-if="showCreateModal" @click.self="closeCreate">
      <div class="modal-panel wide">
        <div class="modal-head">
          <div class="modal-title">新建动作</div>
          <button class="modal-close" @click="closeCreate">×</button>
        </div>
        <div class="modal-body">
          <div class="form-grid">
            <div class="field">
              <label>动作名称</label>
              <input type="text" v-model="form.name" placeholder="例如：G1_挥手致意">
            </div>
            <div class="field">
              <label>适配机型</label>
              <select v-model="form.model">
                <option v-for="(m, key) in ROBOT_MODELS" :key="key" :value="key">{{ m.label }}</option>
              </select>
            </div>
            <div class="field">
              <label>位移标签</label>
              <select v-model="form.moveTag">
                <option v-for="tag in MOVE_TAGS" :key="tag" :value="tag">{{ tag }}</option>
              </select>
            </div>
            <div class="field">
              <label>部位标签</label>
              <select v-model="form.bodyTag">
                <option v-for="tag in BODY_TAGS" :key="tag" :value="tag">{{ tag }}</option>
              </select>
            </div>
            <div class="field full">
              <label>风格标签</label>
              <input type="text" v-model="form.styleTag" placeholder="可自定义输入，例如：迎宾 / 队形 / 国风">
            </div>
            <div class="field full">
              <label>处理选项</label>
              <div class="checks">
                <label><input type="checkbox" v-model="form.denoise"> 整体去噪</label>
                <label><input type="checkbox" v-model="form.smooth"> 整体平滑</label>
                <label><input type="checkbox" v-model="form.footlock"> 脚步锁定校正</label>
                <label><input type="checkbox" v-model="form.loopfix"> 循环优化</label>
              </div>
            </div>
            <div class="field full">
              <label>上传素材</label>
              <label class="upload-drop" @drop.prevent="onDrop" @dragover.prevent>
                <input type="file" accept=".bvh" @change="onPick" hidden>
                <b>{{ selectedFile ? selectedFile.name : '拖拽文件到这里，或点击选择文件' }}</b>
                <span v-if="selectedFile && trimmedInfo">
                  {{ trimmedInfo.trimmed
                    ? `已剪辑：${trimmedInfo.duration.toFixed(2)}s（${trimmedInfo.frames}帧）· 原始${trimmedInfo.totalDuration.toFixed(2)}s`
                    : `使用完整动作 · ${trimmedInfo.totalDuration.toFixed(2)}s` }}
                </span>
                <span v-else>{{ selectedFile ? fmtSize(selectedFile.size) : '仅支持 BVH 格式的动捕文件，选好之后会先弹出预览剪辑窗口' }}</span>
              </label>
              <button type="button" class="btn small ghost trim-reopen-btn" v-if="selectedFile" @click.stop="reopenTrim">▶ 预览 / 重新剪辑</button>
              <div class="field-error" v-if="fileError">{{ fileError }}</div>
            </div>
          </div>
          <div class="field-error" v-if="createError">{{ createError }}</div>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="closeCreate">取消</button>
          <button class="btn primary" @click="submitCreate">上传并处理</button>
        </div>
      </div>
    </div>

    <div class="modal-mask" v-if="showTrimModal">
      <div class="modal-panel trim-modal">
        <div class="modal-head">
          <div class="modal-title">预览与剪辑：{{ trimState.baseName }}</div>
          <button class="modal-close" @click="cancelTrim">×</button>
        </div>
        <div class="modal-body trim-body">
          <div class="trim-canvas-wrap">
            <canvas ref="trimCanvas" class="trim-canvas"></canvas>
            <div class="trim-meta-overlay">
              <div class="trim-meta-total">{{ trimState.totalFrames }} 帧 · {{ trimState.frameTime ? (1 / trimState.frameTime).toFixed(1) : 0 }} fps · {{ (trimState.totalFrames * trimState.frameTime).toFixed(2) }}s</div>
              <div class="trim-meta-selected">已选 {{ trimRangeSpanSec.toFixed(2) }}s · {{ trimRangeSpanFrames }} 帧</div>
            </div>
          </div>
          <div class="scrubwrap">
            <div class="rangehint" ref="rangehintEl">
              <div class="band" :style="trimBandStyle" @pointerdown="startBandDrag" title="拖动整体平移选区">
                <div class="band-handle left" @pointerdown="startEdgeDrag($event, 'in')" title="拖动调整起点"></div>
                <div class="band-handle right" @pointerdown="startEdgeDrag($event, 'out')" title="拖动调整终点"></div>
              </div>
            </div>
            <input type="range" min="0" :max="Math.max(0, trimState.totalFrames - 1)" step="1" :value="trimScrub" @input="onTrimScrubInput">
          </div>
          <div class="transport">
            <button type="button" class="btn small" @click="toggleTrimPlay">{{ trimPlaying ? '⏸ 暂停' : '▶ 播放' }}</button>
            <button type="button" class="btn small ghost" @click="trimStepBack">◀ 单帧</button>
            <button type="button" class="btn small ghost" @click="trimStepFwd">单帧 ▶</button>
            <span class="timelbl">{{ trimTimeLbl }}</span>
            <span class="transport-sep"></span>
            <button type="button" class="btn small" @click="setTrimIn">◀ 设为起点</button>
            <button type="button" class="btn small" @click="setTrimOut">设为终点 ▶</button>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="cancelTrim">取消，不使用此文件</button>
          <button class="btn primary" @click="confirmTrim">{{ isFullRange ? '确认使用完整动作' : '确认使用选中片段' }}</button>
        </div>
      </div>
    </div>

    <div class="modal-mask" v-if="showProgressModal">
      <div class="modal-panel progress-modal">
        <div class="modal-head">
          <div>
            <div class="modal-title">动作处理进度</div>
            <div class="modal-subtitle">{{ currentStep }}</div>
          </div>
          <div class="progress-percent">{{ progressPct }}%</div>
        </div>
        <div class="modal-body">
          <div class="progress-hero">
            <div>
              <span>动作名称</span>
              <b>{{ form.name || '未命名动作' }}</b>
            </div>
            <div>
              <span>素材文件</span>
              <b>{{ selectedFile?.name }}</b>
            </div>
          </div>
          <div class="progress-track">
            <span :style="{ width: progressPct + '%' }"></span>
          </div>
          <div class="stepper progress-list">
            <div class="step progress-step" v-for="(s, i) in steps" :key="s.key" :class="s.status">
              <span class="step-dot" :class="s.status">{{ s.status === 'done' ? '✓' : s.status === 'skipped' ? '–' : i + 1 }}</span>
              <div>
                <b>{{ s.label }}</b>
                <small v-if="s.status === 'processing'">正在处理</small>
                <small v-else-if="s.status === 'done'">已完成</small>
                <small v-if="s.status === 'skipped'">已跳过</small>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="modal-mask" v-if="showConfirmModal">
      <div class="modal-panel preview-modal">
        <div class="modal-head">
          <div>
            <div class="modal-title">处理完成，请确认该动作</div>
            <div class="modal-subtitle">{{ pendingResult?.name || '未命名动作' }} · {{ pendingResult?.tags }}</div>
          </div>
        </div>
        <div class="modal-body preview-body">
          <canvas ref="confirmCanvas"></canvas>
          <p class="panel-note">预览无误则点"通过"入库；效果不对就点"不通过"，退回上传界面重新上传素材。</p>
        </div>
        <div class="modal-actions">
          <button class="btn danger" @click="confirmResultFail">不通过，重新上传</button>
          <button class="btn primary" @click="confirmResultPass">通过，保存入库</button>
        </div>
      </div>
    </div>

    <div class="modal-mask" v-if="previewAction" @click.self="closePreview">
      <div class="modal-panel preview-modal">
        <div class="modal-head">
          <div>
            <div class="modal-title">{{ previewAction.name }}</div>
            <div class="modal-subtitle">{{ adaptedModel(previewAction) }} · {{ tagText(previewAction) || '未分类' }}</div>
          </div>
          <button class="modal-close" @click="closePreview">×</button>
        </div>
        <div class="modal-body preview-body">
          <canvas ref="previewCanvas"></canvas>
        </div>
      </div>
    </div>

    <div class="modal-mask" v-if="pendingDelete" @click.self="pendingDelete = null">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">删除「{{ pendingDelete.name }}」？</div>
          <button class="modal-close" @click="pendingDelete = null">×</button>
        </div>
        <div class="modal-body">
          <p class="danger-note">删除后无法恢复，该动作将从当前原型列表中移除。</p>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="pendingDelete = null">取消</button>
          <button class="btn danger" @click="confirmDelete">删除</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.action-page-card { padding: 0; overflow: hidden; }
.table-toolbar {
  min-height: 64px; display: flex; align-items: center; justify-content: flex-start; gap: 12px; flex-wrap: wrap;
  padding: 14px 16px; border-bottom: 1px solid var(--border);
}
.create-btn { margin-left: auto; flex-shrink: 0; }
.filtertoggle { padding: 6px 12px; width: auto; flex-shrink: 0; }
.filtersummary { font-size: 11px; color: var(--text-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.filterbody { display: flex; flex-direction: column; gap: 8px; margin: 0 16px 14px; padding: 10px 12px; background: var(--panel-2); border: 1px solid var(--border-soft); border-radius: 8px; }
.filtergroup { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.filterlabel { font-size: 11px; font-weight: 700; color: var(--text-faint); width: 28px; flex-shrink: 0; }
.filtergroup .tabs { margin-bottom: 0; flex: 1; }
.filtergroup .tab { padding: 5px 11px; font-size: 11.5px; }
.search {
  width: 360px; max-width: 52vw; background: var(--panel-2); border: 1px solid var(--border);
  color: var(--text); border-radius: 7px; padding: 8px 10px; font-size: 13px;
}
.search:focus { outline: none; border-color: var(--accent); }
.table-wrap { padding: 0 16px 10px; overflow-x: auto; }
table.datatable { min-width: 1120px; table-layout: fixed; }
table.datatable th, table.datatable td { white-space: nowrap; }
.name-cell { display: flex; align-items: center; color: var(--text); min-width: 220px; }
.name-cell b { display:block; font-size:13px; font-weight:760; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.tag-chips { display:flex; align-items:center; gap:5px; flex-wrap:wrap; max-width:200px; }
.chip {
  display:inline-flex; align-items:center; max-width: 96px; min-height:24px; padding:0 8px; border-radius:999px;
  background:var(--panel-2); border:1px solid var(--border); color:var(--text-dim); font-size:12px; font-weight:700;
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
}
.row-actions { display:flex; gap:6px; flex-wrap:nowrap; }
.action-btn.subtle {
  color: var(--text-dim);
  border-color: var(--border);
  background: #fff;
}
.action-btn.subtle:hover {
  color: var(--accent);
  border-color: var(--blue-line, var(--accent));
  background: var(--accent-soft);
}
.checks { display:flex; gap:14px; flex-wrap:wrap; padding:9px 10px; border:1px solid var(--border); border-radius:7px; background:var(--panel-2); }
.checks label { margin:0; color:var(--text-dim); font-size:13px; display:flex; align-items:center; gap:6px; }
.upload-drop { gap:6px; text-align:center; }
.upload-drop b,
.upload-drop span { display:block; width:100%; }
.upload-drop span { color:var(--text-faint); font-size:12px; }
.field-error { margin-top:7px; color:var(--danger); font-size:12px; }
.pagination-bar {
  min-height: 54px; padding: 10px 16px 14px; border-top: 1px solid var(--border-soft);
  display:flex; align-items:center; justify-content:flex-end; gap:10px; color:var(--text-faint); font-size:12px;
}
.pagination-bar label { display:flex; align-items:center; gap:6px; color:var(--text-faint); font-weight:600; }
.pagination-bar select {
  height:30px; border-radius:7px; border:1px solid var(--border); background:#fff; color:var(--text);
  padding:0 8px; font-size:12px;
}
.page-btn {
  height:30px; padding:0 10px; border-radius:7px; border:1px solid var(--border); background:#fff;
  color:var(--text-dim); font-size:12px; font-weight:700; cursor:pointer;
}
.page-btn:disabled { opacity:.45; cursor:not-allowed; }
.page-btn:not(:disabled):hover { color:var(--accent); border-color:var(--blue-line, var(--accent)); background:var(--accent-soft); }
.page-indicator { min-width:44px; text-align:center; color:var(--text-dim); font-weight:700; }
.modal-subtitle { margin-top:4px; font-size:12px; color:var(--text-faint); font-weight:600; }
.preview-modal { width: 760px; }
.preview-body { padding: 0; height: 420px; background:#0b1220; }
.preview-body canvas { width:100%; height:100%; display:block; }
.progress-modal { width: 620px; }
.progress-modal .modal-head { background: linear-gradient(180deg, #fff, #f8fbff); }
.progress-percent {
  min-width: 58px; height: 32px; padding: 0 10px; border-radius: 7px;
  display:flex; align-items:center; justify-content:center;
  background:var(--accent-soft); color:var(--accent); border:1px solid var(--blue-line, var(--border));
  font-size:14px; font-weight:800;
}
.progress-hero {
  display:grid; grid-template-columns: 1fr 1fr; gap:10px; margin-bottom:14px;
}
.progress-hero > div {
  min-width:0; display:flex; flex-direction:column; gap:5px; padding:12px;
  border:1px solid var(--border); border-radius:8px; background:var(--panel-2);
}
.progress-hero span { color:var(--text-faint); font-size:11px; font-weight:700; }
.progress-hero b {
  color:var(--text); font-size:13px; font-weight:760; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
}
.progress-track {
  height:8px; border-radius:999px; background:var(--border-soft); overflow:hidden; margin-bottom:14px;
}
.progress-track span {
  display:block; height:100%; border-radius:999px; background:linear-gradient(90deg, #1266ff, #4b8dff);
  transition:width .28s ease;
}
.stepper { display:flex; flex-direction:column; gap:12px; }
.progress-list { gap:8px; }
.step { display:flex; align-items:flex-start; gap:10px; }
.progress-step {
  padding:10px 11px; border:1px solid var(--border); border-radius:8px; background:#fff;
  transition:background .18s ease, border-color .18s ease, box-shadow .18s ease;
}
.progress-step.processing { border-color:var(--blue-line, var(--accent)); background:#f7fbff; box-shadow:0 0 0 3px rgba(18,102,255,.07); }
.progress-step.done { border-color:rgba(24,160,88,.26); background:#fbfffc; }
.progress-step.skipped { background:var(--panel-2); }
.step-dot {
  width:20px; height:20px; border-radius:50%; border:2px solid var(--border); flex-shrink:0;
  display:inline-flex; align-items:center; justify-content:center; font-size:10.5px; font-weight:800; color:var(--text-faint);
  background:#fff;
}
.step-dot.processing { color:var(--accent); border-color:var(--accent); box-shadow:0 0 0 4px rgba(18,102,255,.12); }
.step-dot.done { color:#fff; background:var(--ok); border-color:var(--ok); }
.step-dot.skipped { color:var(--text-faint); background:#fff; }
.step b { display:block; font-size:13px; color:var(--text); }
.step small { display:block; margin-top:2px; color:var(--text-faint); font-size:11px; }
.danger-note { margin:0; color:var(--text-dim); line-height:1.6; }
.trim-reopen-btn { margin-top: 8px; width: auto; }
.trim-modal { width: 820px; }
.trim-body { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
.trim-canvas-wrap { position: relative; }
.trim-canvas { width: 100%; height: 360px; border-radius: 10px; background: #0b1220; display: block; }
.trim-meta-overlay {
  position: absolute; top: 10px; left: 10px; padding: 6px 10px; border-radius: 8px;
  background: rgba(11,18,32,.62); backdrop-filter: blur(3px); pointer-events: none;
  display: flex; flex-direction: column; gap: 2px;
}
.trim-meta-total { font-size: 11px; color: rgba(255,255,255,.68); font-variant-numeric: tabular-nums; }
.trim-meta-selected { font-size: 12.5px; font-weight: 700; color: #fff; font-variant-numeric: tabular-nums; }
.scrubwrap { position: relative; margin-top: 4px; }
.rangehint { position: absolute; top: -16px; left: 0; right: 0; height: 12px; }
.rangehint .band {
  position: absolute; top: 0; bottom: 0; background: rgba(18,102,255,.16);
  border-left: 2px solid var(--accent); border-right: 2px solid var(--accent);
  cursor: grab; pointer-events: auto;
}
.rangehint .band:active { cursor: grabbing; background: rgba(18,102,255,.26); }
.band-handle {
  position: absolute; top: -3px; bottom: -3px; width: 10px; cursor: ew-resize;
}
.band-handle.left { left: -5px; }
.band-handle.right { right: -5px; }
.transport { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.timelbl { font-size: 12px; color: var(--text-faint); font-variant-numeric: tabular-nums; min-width: 150px; }
.markrow { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
@media (max-width: 720px) {
  .trim-modal { width: 100%; }
  .trim-canvas { height: 260px; }
  .table-toolbar { align-items:stretch; flex-direction:column; }
  .search { width:100%; max-width:none; }
  .table-toolbar .pill-btn { justify-content:center; }
  .progress-hero { grid-template-columns:1fr; }
  .preview-body { height:320px; }
}
</style>
