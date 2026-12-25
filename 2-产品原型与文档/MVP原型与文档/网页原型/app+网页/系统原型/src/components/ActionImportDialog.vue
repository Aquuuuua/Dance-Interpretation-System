<script setup>
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import ActionAssetDialog from './ActionAssetDialog.vue'
import ActionClipEditor from './ActionClipEditor.vue'
import ActionImportSettings from './ActionImportSettings.vue'
import ActionResultReview from './ActionResultReview.vue'
import { addUploadedActions, publishActionDraft, ROBOT_MODELS } from '../lib/actionStore'
import { applyCommittedDraft } from '../lib/actionDraftStore'
import { ACTION_SOURCES } from '../lib/actionSources'
import { recordGenerationPublication } from '../lib/motionGenerationStore'
import { newActionId } from '../lib/actionWorkflow'
import { parseBvhData, sliceBvhData } from '../lib/bvhData'

const props = defineProps({ draft: Object })
const emit = defineEmits(['close', 'saved'])
const dialog = ref(null), picker = ref(null), fileInput = ref(null), preview = ref(null)
const files = ref([]), active = ref(null), stage = ref('upload')
const busy = ref(false), error = ref(''), skipped = ref(''), exportNotice = ref('')
const results = ref([]), activeResult = ref(0)
const clipColors = ['#1266ff', '#16a34a', '#d97706', '#9333ea', '#dc2626', '#0891b2', '#be185d', '#65a30d']
const moveTags = ['有位移', '无位移'], bodyTags = ['上肢', '下肢', '全身', '头部']
const previousTags = props.draft?.items?.[0]?.tags || []
const form = ref({
  moveTag: previousTags.find(tag => moveTags.includes(tag)) || (props.draft ? '' : '有位移'),
  bodyTag: previousTags.find(tag => bodyTags.includes(tag)) || '全身',
})
const initialTags = JSON.stringify(form.value)
const sourceName = computed(() => ACTION_SOURCES[props.draft?.source]?.label || '来源未记录')
const groups = [
  { label: '位移标签', values: ['有位移', '无位移'], exclusive: true },
  { label: '部位标签', values: ['上肢', '下肢', '全身', '头部'], exclusive: true },
]
const title = computed(() => ({
  upload: props.draft ? '确认入库' : '导入动作',
  preview: props.draft ? '动作预览' : '整条预览',
  trim: '剪切：' + (active.value?.file.name || ''), review: '确认入库',
})[stage.value])
const selected = computed(() => results.value.filter(result => result.selected))
const selectedFiles = computed(() => files.value.filter(file => file.selected !== false))
const publicationCount = computed(() => selectedFiles.value.reduce((count, file) => count + included(file).length, 0))
const clips = computed(() => active.value?.file.clips || [])
const timelineClips = computed(() => clips.value.map((clip, index) => ({
  key: clip.id, name: clip.name, start: clip.start, end: clip.end, color: clipColors[index % clipColors.length],
})))
const clipDuration = computed(() => clips.value.reduce((total, clip) =>
  total + seconds(active.value.file, clip.start, clip.end), 0))
const seconds = (file, start = 0, end = file.frames - 1) => (end - start + 1) * file.data.frameTime
const isWhole = file => file.clips.some(clip => clip.start === file.start && clip.end === file.end)
const included = file => [
  ...(!file.clips.length || (file.keepWhole && !isWhole(file))
    ? [{ name: file.name, start: file.start, end: file.end }] : []),
  ...file.clips,
]

if (props.draft) {
  const invalid = []
  for (const item of props.draft.items) {
    try {
      const text = item.refined || item.original
      const data = parseBvhData(text)
      const frames = data.motionLines.length
      const start = Math.max(0, Math.min(item.start ?? 0, frames - 1))
      const end = Math.max(start, Math.min(item.end ?? frames - 1, frames - 1))
      files.value.push({
        id: item.id, sourceName: item.sourceName, name: item.name, model: item.model || '', item,
        text, data: markRaw(data), frames, start, end, clips: [], keepWhole: false, selected: item.selected !== false,
      })
    } catch (err) { invalid.push(item.name + '（' + err.message + '）') }
  }
  if (files.value.length === 1) files.value[0].selected = true
  skipped.value = [...(props.draft.uploadWarnings || []), ...invalid].join('、')
}

function focusDialog() {
  nextTick(() => {
    if (stage.value === 'upload' && !props.draft && !files.value.length) picker.value?.focus()
    else dialog.value?.element?.querySelector(stage.value === 'trim' ? '.import-cutter-body' : '.modal-close')?.focus()
  })
}
let previousFocus
onMounted(() => { previousFocus = document.activeElement; focusDialog() })
onBeforeUnmount(() => { if (previousFocus?.isConnected) previousFocus.focus() })
function setStage(value) {
  stage.value = value
  error.value = ''
  focusDialog()
}
function close() {
  if (busy.value) return
  if (stage.value === 'upload') emit('close')
  else setStage('upload')
}
function onKeydown(event) {
  if (event.key === 'Escape') { event.preventDefault(); close(); return }
  if (event.key !== 'Tab') {
    if (stage.value === 'trim') preview.value?.handleCutterKey(event)
    return
  }
  const controls = [...dialog.value.element.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]')]
    .filter(element => !element.closest('[inert]') && element.getClientRects().length)
  const first = controls[0], last = controls.at(-1)
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
}
async function addFiles(list) {
  if (!list.length || busy.value) return
  busy.value = true
  error.value = ''
  exportNotice.value = ''
  const invalid = []
  try {
    for (const file of list) {
      try {
        if (!/\.bvh$/i.test(file.name)) throw new Error('仅支持 BVH')
        const text = await file.text()
        const data = parseBvhData(text)
        files.value.push({
          id: newActionId(), sourceName: file.name, name: file.name.replace(/\.bvh$/i, ''),
          text, data: markRaw(data), frames: data.motionLines.length, start: 0, end: data.motionLines.length - 1,
          clips: [], keepWhole: false,
        })
      } catch (err) { invalid.push(file.name + '（' + err.message + '）') }
    }
    skipped.value = invalid.length ? '未添加 ' + invalid.join('、') : ''
  } finally { busy.value = false }
}
function onPick(event) {
  const list = Array.from(event.target.files || [])
  event.target.value = ''
  void addFiles(list)
}
function openClip(file, clip, trim) {
  active.value = { file, id: clip?.id, start: clip?.start ?? file.start, end: clip?.end ?? file.end }
  setStage(trim ? 'trim' : 'preview')
  if (!trim) nextTick(() => {
    if (props.draft || clip) preview.value?.previewSelection()
    else preview.value?.previewOriginal()
  })
}
function finishTrim() {
  if (props.draft && !clips.value.length) {
    const { file, start, end } = active.value
    Object.assign(file, { start, end })
  }
  close()
}
function updateBoundary(edge, value) {
  active.value[edge] = value
  const clip = clips.value.find(item => item.id === active.value.id)
  if (clip) clip[edge] = value
}
function selectClip(id, play = false) {
  const clip = clips.value.find(item => item.id === id)
  if (!clip) return
  Object.assign(active.value, { id, start: clip.start, end: clip.end })
  nextTick(() => {
    if (play) preview.value?.previewSelection()
    else preview.value?.seek(clip.start)
  })
}
function addClip() {
  const { file, start, end } = active.value
  let number = file.clips.length + 1
  const name = () => file.name + '_片段' + String(number).padStart(2, '0')
  while (file.clips.some(clip => clip.name === name())) number += 1
  file.clips.push({ id: newActionId(), name: name(), start, end })
  active.value.id = null
  if (end < file.frames - 1) {
    Object.assign(active.value, { start: end + 1, end: file.frames - 1 })
    nextTick(() => preview.value?.seek(end + 1))
  } else preview.value?.pause()
}
function removeClip(id) {
  const { file } = active.value
  file.clips = file.clips.filter(clip => clip.id !== id)
  if (active.value.id === id) active.value.id = null
}
function clearClips() {
  active.value.file.clips = []
  active.value.id = null
}
function collectEntries(list = files.value) {
  const tags = [form.value.moveTag, form.value.bodyTag].filter(Boolean)
  const tagsChanged = JSON.stringify(form.value) !== initialTags
  return list.flatMap(file => included(file).map(clip => {
    const name = clip.name.trim()
    if (!name) throw new Error('请填写动作名称')
    const item = file.item
    const draft = props.draft
    const tagList = !tagsChanged && item?.tags?.length ? item.tags.filter(tag => moveTags.includes(tag) || bodyTags.includes(tag)) : [...tags]
    const review = item?.review?.start === clip.start && item?.review?.end === clip.end ? item.review : null
    return {
      key: clip.id || file.id, selected: true, needsProcessing: false,
      patch: {
        name, sourceName: file.sourceName, sourceKey: draft?.source || 'bvh',
        status: review?.outcome === 'issues' ? '有待处理问题' : '待验证', tagList,
        sourceStartFrame: clip.start, sourceEndFrame: clip.end, frameTime: file.data.frameTime,
        duration: seconds(file, clip.start, clip.end), sourceBvhText: file.text,
        bvhText: clip.start === 0 && clip.end === file.frames - 1 ? file.text : sliceBvhData(file.data, clip.start, clip.end),
        ...(draft ? {
          id: 'asset-' + (clip.id || file.id), kind: item.kind, model: file.model, source: sourceName.value,
          ...(review ? { review } : {}),
          ...(item.refined ? { originalBvhText: item.original } : {}),
          ...(item.metrics ? { refinementMetrics: item.metrics, refinement: item.refinement } : {}),
          ...(item.isDemo ? { isDemo: true, isDemoSource: true } : {}),
          ...(draft.jobId ? { generationTaskId: draft.jobId } : {}),
          ...(draft.parentId ? { derivedFromId: draft.parentId, revision: draft.revision } : {}),
          ...(draft.input?.music?.id ? { musicId: draft.input.music.id } : {}),
        } : {}),
      },
    }
  }))
}
async function exportFiles() {
  if (busy.value || !files.value.length) return
  busy.value = true
  error.value = ''
  exportNotice.value = ''
  try {
    const entries = collectEntries()
    const directory = window.showDirectoryPicker ? await window.showDirectoryPicker({ mode: 'readwrite' }) : null
    const used = new Set()
    if (directory) for await (const name of directory.keys()) used.add(name.toLowerCase())
    for (const { patch } of entries) {
      const stem = patch.name.replace(/[\\/:*?"<>|]/g, '_')
      let name = stem + '.bvh', suffix = 1
      while (used.has(name.toLowerCase())) name = stem + '_' + ++suffix + '.bvh'
      used.add(name.toLowerCase())
      const blob = new Blob([patch.bvhText], { type: 'text/plain' })
      if (directory) {
        const writable = await (await directory.getFileHandle(name, { create: true })).createWritable()
        await writable.write(blob)
        await writable.close()
      } else {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = name
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    }
    exportNotice.value = directory ? '已保存 ' + entries.length + ' 个 BVH 文件' : '已发起 BVH 下载'
  } catch (err) {
    if (err.name !== 'AbortError') error.value = '保存失败，' + err.message
  } finally { busy.value = false }
}
function prepare() {
  if (busy.value || !files.value.length) return
  try {
    results.value = collectEntries()
    activeResult.value = 0
    setStage('review')
  } catch (err) { error.value = err.message }
}
async function save() {
  if (busy.value || (props.draft ? !publicationCount.value : !selected.value.length)) return
  busy.value = true
  error.value = ''
  try {
    const entries = props.draft ? collectEntries(selectedFiles.value) : selected.value
    const actions = entries.map(({ patch }) => ({
      ...patch, tags: patch.tagList.join(' · '), type: patch.tagList.join(' · ') || '未分类', algos: [],
    }))
    if (props.draft) {
      const draft = props.draft
      const published = new Set(selectedFiles.value.map(file => file.id))
      const remaining = draft.items.filter(item => !published.has(item.id))
      const result = await publishActionDraft(draft, actions, remaining)
      applyCommittedDraft(draft.id, result.draft)
      if (draft.jobId) recordGenerationPublication(draft.jobId, result.actions, !result.draft)
      emit('saved', result.actions)
    } else {
      emit('saved', await addUploadedActions(actions))
    }
  } catch (err) { error.value = err.message }
  finally { busy.value = false }
}
</script>

<template>
  <Teleport to="body">
    <div class="modal-mask action-import-mask" @click.self="close" @keydown="onKeydown">
      <ActionAssetDialog ref="dialog" :class="{ 'import-cutter-dialog': stage === 'trim' }" :title="title"
        :subtitle="stage === 'preview' ? active.file.sourceName : stage === 'upload' && draft ? sourceName : ''"
        :review="stage === 'review'" :busy="busy" @close="close">
        <div v-if="stage === 'upload'" class="modal-body">
          <button v-if="!draft" ref="picker" type="button" class="upload-drop" :disabled="busy" @click="fileInput?.click()"
            @dragover.prevent @drop.prevent="addFiles(Array.from($event.dataTransfer.files))">
            <b>拖拽文件到这里，或点击选择文件</b>
            <span>支持批量导入 BVH</span>
          </button>
          <input v-if="!draft" ref="fileInput" type="file" accept=".bvh" multiple hidden :disabled="busy" @change="onPick">
          <p v-if="skipped" class="field-error" role="alert">{{ skipped }}</p>
          <div v-if="files.length" class="filelist">
            <div class="filehead"><span>待入库的动作</span><span>时长</span><span>入库方式</span></div>
            <div v-for="file in files" :key="file.id" class="filerow">
              <div class="fcol-name">
                <div class="import-file-name">
                  <input v-if="draft && files.length > 1" v-model="file.selected" type="checkbox"
                    :aria-label="'入库：' + file.name" :disabled="busy">
                  <input v-model="file.name" class="actname" type="text" maxlength="100" aria-label="动作名称" :title="file.sourceName" :disabled="busy">
                </div>
                <label v-if="file.item?.kind === 'robot'" class="import-model">
                  适配机型
                  <select v-model="file.model" :disabled="busy">
                    <option value="">未指定</option>
                    <option v-for="(model, key) in ROBOT_MODELS" :key="key" :value="key">{{ model.label }}</option>
                  </select>
                </label>
                <div v-for="clip in file.clips" :key="clip.id" class="segline">
                  <input v-model="clip.name" class="actname" type="text" maxlength="100" aria-label="片段名称" :disabled="busy">
                  <span class="segsec">{{ seconds(file, clip.start, clip.end).toFixed(1) }}s</span>
                  <button type="button" class="linkbtn" :disabled="busy" @click="openClip(file, clip, true)">编辑</button>
                  <button type="button" class="linkbtn del" :disabled="busy" @click="file.clips = file.clips.filter(item => item.id !== clip.id)">删除</button>
                </div>
              </div>
              <span class="fmeta">{{ seconds(file, file.start, file.end).toFixed(1) }}s</span>
              <span v-if="!file.clips.length" class="fsum">{{ file.start === 0 && file.end === file.frames - 1 ? '整条' : '已剪切' }}</span>
              <label v-else class="wholeopt"><input v-model="file.keepWhole" type="checkbox" :disabled="busy || isWhole(file)">另存整条</label>
              <div class="fops">
                <button type="button" class="linkbtn" :disabled="busy" @click="openClip(file, null, false)">{{ draft ? '预览' : '整条预览' }}</button>
                <button type="button" class="linkbtn" :disabled="busy" @click="openClip(file, null, true)">剪切</button>
                <button v-if="!draft" type="button" class="linkbtn del" :disabled="busy" @click="files = files.filter(item => item.id !== file.id)">删除</button>
              </div>
            </div>
          </div>
          <ActionImportSettings :form="form" :hint="draft && files.length === 1 ? '' : undefined"
            :disabled="busy" />
          <p v-if="exportNotice" role="status">{{ exportNotice }}</p>
        </div>
        <div v-else-if="stage === 'trim'" class="modal-body import-cutter-body" tabindex="-1">
          <ActionClipEditor ref="preview" import-cutter :source="active.file.text" :data="active.file.data"
            :start="active.start" :end="active.end" :demo-source="active.file.item?.isDemo" :clips="timelineClips" :active-clip="active.id"
            @update:start="updateBoundary('start', $event)" @update:end="updateBoundary('end', $event)"
            @add-clip="addClip" @select-clip="selectClip" @delete-clip="removeClip" />
          <p v-if="!clips.length" class="import-cutter-empty">
            {{ draft ? '拖动蓝色选区的两端，应用剪切或另存为片段。' : '拖动蓝色选区的两端，再点“＋ 存为片段”' }}
          </p>
          <template v-else>
            <h3 class="import-clip-summary">片段 {{ clips.length }} 个 · 共 {{ clipDuration.toFixed(1) }}s</h3>
            <ul class="import-clip-list">
              <li v-for="(clip, index) in clips" :key="clip.id" :class="{ 'is-active': clip.id === active.id }">
                <button type="button" class="import-clip-marker" :style="{ '--clip-color': timelineClips[index].color }"
                  :aria-label="'选中' + clip.name" :aria-pressed="clip.id === active.id" @click="selectClip(clip.id)"></button>
                <input v-model="clip.name" type="text" class="actname" maxlength="100" aria-label="片段名称" @focus="selectClip(clip.id)">
                <span class="import-clip-time">{{ clip.start }}–{{ clip.end }} · {{ seconds(active.file, clip.start, clip.end).toFixed(1) }}s</span>
                <button type="button" class="btn small import-clip-preview" @click="selectClip(clip.id, true)">▶ 预览</button>
                <button type="button" class="linkbtn import-clip-delete" aria-label="删除片段" @click="removeClip(clip.id)">×</button>
              </li>
            </ul>
          </template>
        </div>
        <div v-else-if="stage === 'preview'" class="modal-body">
          <ActionClipEditor ref="preview" :source="active.file.text" :data="active.file.data"
            :start="active.start" :end="active.end" :demo-source="active.file.item?.isDemo" :show-range="false" />
        </div>
        <ActionResultReview v-else :results="results" v-model:active-index="activeResult" :groups="groups" :disabled="busy" />
        <template #footer>
          <p v-if="error" class="field-error import-error" role="alert">{{ error }}</p>
          <template v-if="stage === 'upload'">
            <button type="button" class="btn import-export" :disabled="busy || !files.length" @click="exportFiles">保存到电脑</button>
            <button type="button" class="btn" :disabled="busy" @click="close">取消</button>
            <button v-if="draft" type="button" class="btn primary" :disabled="busy || !publicationCount" @click="save">
              {{ busy ? '正在入库…' : '确认入库（' + publicationCount + '）' }}
            </button>
            <button v-else type="button" class="btn primary" :disabled="busy || !files.length" @click="prepare">下一步</button>
          </template>
          <template v-else-if="stage === 'trim'">
            <span class="import-cutter-shortcuts">
              <kbd>空格</kbd>播放 <kbd>←</kbd><kbd>→</kbd>逐帧 <kbd>Shift</kbd>十帧 <kbd>I</kbd><kbd>O</kbd>起终点 <kbd>Enter</kbd>存片段 <kbd>Del</kbd>删除
            </span>
            <button v-if="clips.length" type="button" class="btn" @click="clearClips">清空</button>
            <button v-if="draft && !clips.length" type="button" class="btn" @click="close">取消</button>
            <button type="button" class="btn primary" @click="finishTrim">
              {{ clips.length ? '完成（' + clips.length + ' 段）' : draft ? '应用剪切' : '返回' }}
            </button>
          </template>
          <template v-else-if="stage === 'preview'">
            <button type="button" class="btn" @click="close">返回</button>
          </template>
          <template v-else-if="stage === 'review'">
            <button type="button" class="btn" :disabled="busy" @click="close">返回调整</button>
            <button type="button" class="btn primary" :disabled="busy || !selected.length" @click="save">确认入库（{{ selected.length }}）</button>
          </template>
        </template>
      </ActionAssetDialog>
    </div>
  </Teleport>
</template>

<style scoped>
.action-import-mask { z-index:410; padding:16px; }
.upload-drop { width:100%; gap:6px; text-align:center; font:inherit; }
.upload-drop :is(b,span) { display:block; }
.filelist { margin-top:12px; }
.import-file-name { display:flex; align-items:center; gap:6px; min-width:0; }
.import-file-name .actname { flex:1; min-width:0; }
.import-model { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--text-dim); }
.import-model select { min-width:0; padding:3px 6px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); font:inherit; }
.import-export { margin-right:auto; }
.import-error { width:100%; margin:0; }
.modal-panel.wide.import-cutter-dialog { width:840px; }
.import-cutter-body { display:flex; flex-direction:column; gap:14px; padding:18px 20px; }
.import-cutter-body:focus { outline:none; }
.import-cutter-empty { margin:0; padding:12px; border:1px dashed var(--border); border-radius:var(--ui-radius,4px); text-align:center; font-size:12px; color:var(--text-faint); }
.import-clip-summary { margin:0; font-size:13px; }
.import-clip-list { display:grid; gap:6px; padding:0; margin:0; list-style:none; }
.import-clip-list li { display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:6px 10px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); }
.import-clip-list li.is-active { border-color:var(--accent); background:var(--accent-soft); }
.import-clip-marker { width:10px; height:10px; flex:none; padding:0; border:0; border-radius:50%; background:var(--clip-color); cursor:pointer; }
.import-clip-list .actname { border-bottom-color:transparent; }
.import-clip-time { white-space:nowrap; font-size:12px; color:var(--text-faint); font-variant-numeric:tabular-nums; }
.import-clip-list .import-clip-preview { width:auto; min-height:22px; padding:0 7px; color:var(--accent); }
.import-clip-list .import-clip-delete { min-width:20px; color:var(--text-dim); font-size:16px; }
.import-cutter-shortcuts { display:flex; flex-wrap:wrap; align-items:center; gap:4px; margin-right:auto; font-size:10px; color:var(--ui-hint-color,#b45309); }
.import-cutter-shortcuts kbd { padding:2px 4px; border:1px solid var(--border); border-radius:3px; color:var(--text-faint); background:var(--panel); }
@media (max-width:560px) {
  .import-cutter-body { padding:12px; }
  .import-cutter-shortcuts { width:100%; }
}
</style>
