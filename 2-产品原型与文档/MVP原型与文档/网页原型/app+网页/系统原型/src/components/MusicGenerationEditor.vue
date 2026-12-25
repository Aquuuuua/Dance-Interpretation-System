<script setup>
import { computed, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { ElOption, ElSelect } from 'element-plus'
import 'element-plus/es/components/select/style/css'
import ActionTrimTimeline from './ActionTrimTimeline.vue'
import EditorToolIcon from './EditorToolIcon.vue'
import { musics } from '../lib/musicList'
import { musicSectionColor } from '../lib/musicSectionColor'
import { DEFAULT_MUSIC_SELECTION_SECONDS, MAX_MUSIC_GENERATION_SECONDS } from '../lib/motionGenerationLimits'
import { MEGADANCE_GENRES } from '../lib/megadanceGenres'

const props = defineProps({ selection: { type: Object, required: true }, invalid: Boolean, workspace: Boolean, genre: String })
const emit = defineEmits(['update', 'update:genre', 'error'])
const audio = ref(null), playing = ref(false), cursor = ref(+props.selection.from || 0)
const playbackMode = ref('selection')
const playingTrack = computed(() => playing.value && playbackMode.value === 'track')
const playingSelection = computed(() => playing.value && playbackMode.value === 'selection')
const detailDragView = ref(null)
let playbackFrame
const track = computed(() => musics.find(item => item.id === props.selection.id))
const duration = computed(() => track.value?.duration || 0)
const span = computed(() => +props.selection.to - +props.selection.from)
const hasSelection = computed(() => props.selection.from !== '' && props.selection.to !== '' && span.value > 0)
const tick = .1
const timeStep = .2
const timeFields = [
  { edge: 'from', label: '开始时间', shortLabel: '起点' },
  { edge: 'to', label: '结束时间', shortLabel: '终点' },
]
const selectionPresets = [{ seconds: 20, label: '20 秒' }, { seconds: 30, label: '30 秒' }, { seconds: 60, label: '1 分钟' }]
const frames = computed(() => Math.max(1, Math.ceil(duration.value / tick)))
const start = computed(() => Math.max(0, Math.min(frames.value - 1, Math.round((+props.selection.from || 0) / tick))))
const end = computed(() => Math.max(start.value, Math.min(frames.value - 1, Math.round((+props.selection.to || 0) / tick) - 1)))
const format = value => Number(value || 0).toFixed(1).replace(/\.0$/, '')
const toTenths = value => Number(value.toFixed(1))
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const percent = value => clamp((value || 0) / (duration.value || 1) * 100, 0, 100) + '%'
const selectionMiddle = computed(() => percent((+props.selection.from + +props.selection.to) / 2))
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const selectionClock = seconds => clock(Math.round(seconds))
const sections = computed(() => track.value?.sections?.length ? track.value.sections : duration.value > 0
  ? [{ name: '整曲', start: 0, end: duration.value }] : [])
function timeMarks(from, to, step = 0) {
  const length = to - from
  if (length <= 0) return []
  const interval = step || [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(value => value >= length / 8)
    || Math.ceil(length / 480) * 60
  const marks = [from]
  for (let time = Math.ceil(from / interval) * interval; time <= to - interval / 2; time += interval) {
    if (time - from >= interval / 2) marks.push(time)
  }
  return [...marks, to]
}
const ruler = computed(() => timeMarks(0, duration.value))
function waveBars(from, to, limit) {
  const values = track.value?.wave || []
  const length = duration.value
  if (!length || to <= from || !values.length) return []
  const count = Math.min(limit, Math.ceil((to - from) / length * values.length))
  return Array.from({ length: count }, (_, index) => {
    const time = from + (index + .5) * (to - from) / count
    if (time < 0 || time >= length) return { height: '0%' }
    const amplitude = values[Math.floor(time / length * values.length)] || 4
    return {
      height: clamp(amplitude, 4, 44) * 1.65 + '%',
      backgroundColor: musicSectionColor(sections.value, time),
    }
  })
}
const wave = computed(() => waveBars(0, duration.value, 260))
const detailView = computed(() => {
  const padding = Math.max(10, Math.ceil((end.value - start.value + 1) * .06))
  if (!detailDragView.value) return { start: start.value - padding, end: end.value + padding }
  const buffer = Math.ceil(padding / 3)
  return {
    start: Math.min(detailDragView.value.start, start.value - buffer),
    end: Math.max(detailDragView.value.end, end.value + buffer),
  }
})
const detailWindow = computed(() => ({
  from: toTenths(detailView.value.start * tick),
  to: toTenths((detailView.value.end + 1) * tick),
}))
const detailWave = computed(() => waveBars(detailWindow.value.from, detailWindow.value.to, 220))
const detailOrigin = computed(() => toTenths(start.value * tick))
const detailEnd = computed(() => Math.min(duration.value, toTenths((end.value + 1) * tick)))
const detailLength = computed(() => toTenths(detailEnd.value - detailOrigin.value))
const detailPosition = computed(() => clamp(toTenths(cursor.value - detailOrigin.value), 0, detailLength.value))
const detailMarks = computed(() => timeMarks(0, detailLength.value, detailLength.value <= 12 ? 1 : 0))
const cursorInDetail = computed(() => cursor.value >= detailWindow.value.from && cursor.value <= detailWindow.value.to)
function detailPercent(time) {
  const { from, to } = detailWindow.value
  return clamp((time - from) / (to - from || 1) * 100, 0, 100) + '%'
}
const elapsedPercent = time => detailPercent(detailOrigin.value + time)
function rulerBackground(marks, position) {
  if (marks.length < 2) return undefined
  const stops = marks.slice(0, -1).map((time, index) =>
    (index % 2 ? 'var(--music-grid-alt)' : 'var(--panel)') + ' ' + position(time) + ' ' + position(marks[index + 1]))
  return 'linear-gradient(to right, ' + stops.join(', ') + ')'
}
const overviewGrid = computed(() => rulerBackground(ruler.value, percent))
const detailGrid = computed(() => rulerBackground(detailMarks.value, elapsedPercent))

function onDetailDrag(active) {
  detailDragView.value = active ? detailView.value : null
}
function stopMonitoring() {
  cancelAnimationFrame(playbackFrame)
  playing.value = false
}
function pause() {
  audio.value?.pause()
  stopMonitoring()
}
function selectTrack(id) {
  const selected = musics.find(item => item.id === id)
  if (!selected) return
  emit('update', { id, from: 0, to: Math.min(selected.duration, DEFAULT_MUSIC_SELECTION_SECONDS) })
}
function sectionEnd(section) {
  return Math.min(section.end, duration.value, section.start + MAX_MUSIC_GENERATION_SECONDS)
}
function selectSection(section) {
  cursor.value = section.start
  emit('update', { from: section.start, to: sectionEnd(section) })
}
function updateTime(edge, event) {
  const { value, valueAsNumber } = event.target
  setTime(edge, value === '' ? '' : valueAsNumber)
}
function setTime(edge, time) {
  if (time !== '' && Number.isFinite(time) && !playing.value) cursor.value = clamp(time, 0, duration.value)
  emit('update', { [edge]: time })
}
function steppedTime(edge, delta) {
  const { from, to } = props.selection
  if (!track.value || from === '' || to === '' || !Number.isFinite(+from) || !Number.isFinite(+to)) return null
  const next = Number((+props.selection[edge] + delta).toFixed(3))
  const length = Number((edge === 'from' ? +to - next : next - +from).toFixed(3))
  return next >= 0 && next <= duration.value && length >= 1 && length <= MAX_MUSIC_GENERATION_SECONDS ? next : null
}
function stepTime(edge, delta) {
  const next = steppedTime(edge, delta)
  if (next !== null) setTime(edge, next)
}
function setPreset(seconds) {
  const to = Math.min(duration.value, toTenths(+props.selection.from + seconds))
  emit('update', { to })
}
function setRange(range) {
  const from = toTenths(range.start * tick)
  const to = Math.min(duration.value, toTenths((range.end + 1) * tick))
  emit('update', { from, to })
}
function clearSelection() {
  detailDragView.value = null
  emit('update', { from: '', to: '' })
}
function seekTime(time) {
  cursor.value = clamp(time, 0, duration.value)
  if (!audio.value || !Number.isFinite(audio.value.duration)) return
  pause()
  audio.value.currentTime = Math.min(audio.value.duration, cursor.value)
}
function seek(frame) { seekTime(frame * tick) }
function seekOnRuler(event, from = 0, to = duration.value) {
  const { left, width } = event.currentTarget.getBoundingClientRect()
  const position = clamp((event.clientX - left) / width, 0, 1)
  seekTime(toTenths(from + position * (to - from)))
}
function seekRulerKey(event, from = 0, to = duration.value) {
  const { key } = event
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
  event.preventDefault()
  const time = key === 'Home' ? from : key === 'End' ? to : cursor.value + (key === 'ArrowLeft' ? -1 : 1)
  seekTime(clamp(time, from, to))
}
let playheadDrag
function startPlayheadDrag(event, from = 0, to = duration.value) {
  if (event.button !== 0) return
  const handle = event.currentTarget
  const { left, width } = handle.closest('.music-track, .music-detail-window').getBoundingClientRect()
  playheadDrag = { left, width, from, to, pointerId: event.pointerId }
  handle.setPointerCapture(event.pointerId)
}
function dragPlayhead(event) {
  if (playheadDrag?.pointerId !== event.pointerId) return
  const { left, width, from, to } = playheadDrag
  seekTime(toTenths(from + clamp((event.clientX - left) / width, 0, 1) * (to - from)))
}
function stopPlayheadDrag(event) {
  if (playheadDrag?.pointerId === event.pointerId) playheadDrag = null
}
async function startAudio(mode) {
  if (!audio.value || (mode === 'selection' && props.invalid)) return
  playbackMode.value = mode
  audio.value.currentTime = mode === 'track' ? 0 : +props.selection.from
  try { await audio.value.play() }
  catch (error) { if (error.name !== 'AbortError') emit('error', '暂时无法试听这首音乐，请检查音频文件') }
}
function toggleAudio(mode = 'selection') {
  if (!audio.value) return
  if (!audio.value.paused && playbackMode.value === mode) pause()
  else void startAudio(mode)
}
function updateAudioTime() {
  cursor.value = audio.value?.currentTime || 0
  if (playing.value && playbackMode.value === 'selection' && cursor.value >= +props.selection.to) pause()
}
function monitorPlayback() {
  updateAudioTime()
  if (playing.value) playbackFrame = requestAnimationFrame(monitorPlayback)
}
function onPlaying() {
  if (playing.value) return
  playing.value = true
  monitorPlayback()
}
watch(() => props.selection.id, () => { cursor.value = +props.selection.from || 0 })
watch(() => [props.selection.id, props.selection.from, props.selection.to], pause)
onBeforeUnmount(pause)
onDeactivated(pause)
defineExpose({ pause })
</script>

<template>
  <section class="music-generation-editor" :class="{ 'is-workspace': workspace }" aria-label="音乐选段编辑器">
    <section class="music-panel" aria-label="整曲选段">
      <header class="music-heading music-overview-heading">
        <h3>{{ workspace ? '整曲选段' : '音乐素材' }}</h3>
        <div class="music-source-fields">
          <label class="music-field">
            <span>{{ workspace ? '音乐' : '选择音乐' }}</span>
            <ElSelect class="music-track-select" :model-value="selection.id" aria-label="选择音乐" filterable
              placeholder="输入曲名或选择音乐" no-match-text="没有匹配的音乐" popper-class="music-track-options" @change="selectTrack">
              <ElOption v-for="item in musics" :key="item.id" :value="item.id"
                :label="workspace ? item.name : item.name + ' · ' + format(item.duration) + ' 秒'" />
            </ElSelect>
          </label>
          <label v-if="workspace" class="music-field">
            <span>舞种</span>
            <select :value="genre" @change="emit('update:genre', $event.target.value)">
              <option v-for="(label, key) in MEGADANCE_GENRES" :key="key" :value="key">{{ label }} · {{ key }}</option>
            </select>
          </label>
        </div>
        <div v-if="workspace" class="music-heading-actions">
          <button type="button" class="btn small music-full-play" :disabled="!track?.file"
            :aria-label="playingTrack ? '暂停播放' : '播放整曲'" :title="playingTrack ? '暂停播放' : '播放整曲'" @click="toggleAudio('track')">
            <EditorToolIcon :name="playingTrack ? 'pause' : 'play'" class="music-play-icon" />
            <span class="music-button-label">{{ playingTrack ? '暂停播放' : '播放整曲' }}</span>
          </button>
        </div>
      </header>
      <div class="music-editor-content">
        <div class="music-track">
          <div class="music-ruler" role="slider" tabindex="0" aria-label="整曲播放位置" :aria-valuemin="0" :aria-valuemax="duration"
            :aria-valuenow="toTenths(cursor)" :aria-valuetext="format(cursor) + ' 秒'" @click="seekOnRuler($event)" @keydown="seekRulerKey($event)">
            <span v-for="(seconds, index) in ruler" :key="seconds" :style="{ left: percent(seconds) }"
              :class="{ 'minor-tick': index % 2 && index < ruler.length - 1 }" aria-hidden="true"><b>{{ clock(seconds) }}</b></span>
          </div>
          <div class="music-sections" role="group" aria-label="音乐段落">
            <button v-for="section in sections" :key="section.start" type="button"
              :aria-pressed="+selection.from === section.start && +selection.to === sectionEnd(section)"
              :title="`选中${section.name} · ${format(section.start)}–${format(sectionEnd(section))} 秒`"
              :style="{ left: percent(section.start), width: percent(section.end - section.start),
                '--music-section-color': musicSectionColor(sections, (section.start + section.end) / 2) }"
              @click="selectSection(section)">
              {{ section.name }}
            </button>
          </div>
          <ActionTrimTimeline class="music-overview-trim" :frames="frames" :frame-time="tick" :start="start" :end="end"
            :cursor="Math.round(cursor / tick)" :disabled="!track" :show-toolbar="false"
            :max-range-frames="MAX_MUSIC_GENERATION_SECONDS / tick" :range-visible="!workspace || hasSelection" :can-clear-range="workspace"
            @range="setRange" @seek="seek" @clear-range="clearSelection">
            <template #waveform>
              <div class="music-wave" :style="{ backgroundImage: workspace ? overviewGrid : undefined }" aria-hidden="true">
                <i v-for="(bar, i) in wave" :key="i" :style="bar"></i>
                <span v-if="!wave.length">此素材暂无波形预览</span>
              </div>
              <div v-if="workspace && !invalid && span > 0" class="music-selection-times" aria-hidden="true"
                :style="{ '--selection-middle': selectionMiddle, '--selection-span': percent(span) }">
                <span>{{ selectionClock(+selection.from) }}</span>
                <span>{{ selectionClock(toTenths(span)) }}</span>
                <span>{{ selectionClock(+selection.to) }}</span>
              </div>
              <button v-if="workspace && hasSelection" type="button" class="btn music-listen music-overview-audition"
                :style="{ '--selection-middle': selectionMiddle }" :disabled="!track?.file || invalid"
                @click="toggleAudio()">
                <EditorToolIcon :name="playingSelection ? 'pause' : 'play'" class="music-play-icon" />
                {{ playingSelection ? '暂停试听' : '试听选段' }}
              </button>
            </template>
          </ActionTrimTimeline>
          <div v-if="workspace && track" class="music-playhead" :style="{ left: percent(cursor) }" aria-hidden="true">
            <span class="music-playhead-handle" title="拖动播放头" @pointerdown.prevent.stop="startPlayheadDrag($event)"
              @pointermove="dragPlayhead" @lostpointercapture="stopPlayheadDrag"></span>
          </div>
        </div>
        <div v-if="!workspace" class="music-presets">
          <span>从起点截取</span>
          <button v-for="{ seconds, label } in selectionPresets" :key="seconds" type="button" class="btn small" :disabled="!track"
            @click="setPreset(seconds)">{{ label }}</button>
        </div>
      </div>
    </section>
    <section class="music-panel" aria-label="选段细调">
      <component :is="workspace ? 'header' : 'div'" :class="workspace ? 'music-heading music-detail-heading' : 'music-editor-content'">
        <h3 v-if="workspace">选段细调</h3>
        <div class="music-range-fields">
          <div v-for="field in timeFields" :key="field.edge" class="music-field">
            <span>{{ workspace ? field.shortLabel : field.label + '（秒）' }}</span>
            <div class="music-time-stepper editor-time-stepper">
              <button type="button" :aria-label="'减少' + field.label + ' 0.2 秒'"
                :disabled="steppedTime(field.edge, -timeStep) === null" @click="stepTime(field.edge, -timeStep)">−</button>
              <input type="number" :aria-label="field.label + '（秒）'" :value="selection[field.edge]" min="0"
                :max="field.edge === 'from' ? duration : Math.min(duration, +selection.from + MAX_MUSIC_GENERATION_SECONDS)" :step="timeStep"
                @input="updateTime(field.edge, $event)" @keydown.up.prevent="stepTime(field.edge, timeStep)"
                @keydown.down.prevent="stepTime(field.edge, -timeStep)">
              <button type="button" :aria-label="'增加' + field.label + ' 0.2 秒'"
                :disabled="steppedTime(field.edge, timeStep) === null" @click="stepTime(field.edge, timeStep)">+</button>
            </div>
          </div>
          <div class="music-range-duration" title="已选时长"><span>{{ workspace ? '已选' : '已选时长' }}</span><strong>{{ hasSelection ? format(span) : '—' }} <small>秒</small></strong></div>
          <button v-if="!workspace" type="button" class="btn music-listen" :disabled="!track?.file || invalid" @click="toggleAudio()">
            <EditorToolIcon :name="playingSelection ? 'pause' : 'play'" class="music-play-icon" />
            {{ playingSelection ? '暂停试听' : '试听选段' }}
          </button>
        </div>
        <button v-if="workspace" type="button" class="btn music-listen" :disabled="!track?.file || !hasSelection || invalid"
          :aria-label="playingSelection ? '暂停试听' : '试听选段'" :title="playingSelection ? '暂停试听' : '试听选段'" @click="toggleAudio()">
          <EditorToolIcon :name="playingSelection ? 'pause' : 'play'" class="music-play-icon" />
          <span class="music-button-label">{{ playingSelection ? '暂停试听' : '试听选段' }}</span>
        </button>
        <div v-else class="music-detail-footer">
          <span>单次最长 {{ MAX_MUSIC_GENERATION_SECONDS / 60 }} 分钟</span>
          <span class="music-play-position">{{ format(cursor) }} / {{ format(duration) }} 秒</span>
        </div>
      </component>
      <div v-if="workspace" class="music-editor-content">
        <div v-if="workspace && hasSelection" class="music-detail-window">
          <div class="music-ruler" role="slider" tabindex="0" aria-label="细调播放位置" :aria-valuemin="0"
            :aria-valuemax="detailLength" :aria-valuenow="detailPosition" :aria-valuetext="format(detailPosition) + ' 秒'"
            @click="seekOnRuler($event, detailWindow.from, detailWindow.to)" @keydown="seekRulerKey($event, detailOrigin, detailEnd)">
            <span v-for="(time, index) in detailMarks" :key="time" :style="{ left: elapsedPercent(time) }"
              :class="{ 'minor-tick': index % 2 && index < detailMarks.length - 1 }" aria-hidden="true"><b>{{ format(time) }}</b></span>
          </div>
          <ActionTrimTimeline class="music-detail-trim" :frames="frames" :frame-time="tick" :start="start" :end="end"
            :visible-frames="detailView" :cursor="Math.round(cursor / tick)" :disabled="!track" :show-toolbar="false"
            :max-range-frames="MAX_MUSIC_GENERATION_SECONDS / tick" can-clear-range
            @range="setRange" @seek="seek" @range-interaction="onDetailDrag" @clear-range="clearSelection">
            <template #waveform>
              <div class="music-wave" :style="{ backgroundImage: detailGrid }" aria-hidden="true">
                <i v-for="(bar, index) in detailWave" :key="index" :style="bar"></i>
                <span v-if="!detailWave.length">此素材暂无波形预览</span>
              </div>
            </template>
          </ActionTrimTimeline>
          <div v-if="track && cursorInDetail" class="music-playhead" :style="{ left: detailPercent(cursor) }" aria-hidden="true">
            <span class="music-playhead-handle" title="拖动播放头" @pointerdown.prevent.stop="startPlayheadDrag($event, detailWindow.from, detailWindow.to)"
              @pointermove="dragPlayhead" @lostpointercapture="stopPlayheadDrag"></span>
          </div>
        </div>
        <p v-else-if="workspace" class="music-detail-empty">在整曲波形上拖出选区，或点击音乐段落</p>
        <div class="music-detail-footer">
          <span>单次最长 {{ MAX_MUSIC_GENERATION_SECONDS / 60 }} 分钟</span>
          <span v-if="hasSelection" class="music-play-position">{{ format(detailPosition) }} / {{ format(detailLength) }} 秒</span>
        </div>
      </div>
    </section>
    <audio v-if="track?.file" ref="audio" :src="track.file" preload="none" @playing="onPlaying" @pause="stopMonitoring"
      @timeupdate="updateAudioTime" @ended="pause" @error="emit('error', '音乐文件暂时不可用，无法试听')"></audio>
  </section>
</template>

<style scoped>
.music-generation-editor,.music-panel,.music-editor-content { display:flex; flex-direction:column; gap:12px; min-width:0; }
.music-generation-editor { container:music-editor / inline-size; --music-grid-alt:color-mix(in srgb,var(--panel) 88%,var(--border)); }
.music-heading,.music-heading-actions,.music-presets,.music-detail-footer { display:flex; align-items:center; gap:8px; color:var(--text-dim); font-size:12px; }
.music-heading { justify-content:space-between; }
.music-heading-actions { gap:10px; white-space:nowrap; }
.music-full-play.btn { width:auto; min-height:28px; color:var(--accent); }
.music-listen.btn,.music-full-play.btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; }
.music-play-icon { width:15px; height:15px; flex:none; }
.music-listen.btn { width:auto; height:32px; min-height:32px; padding-block:0; white-space:nowrap; color:var(--accent); background:var(--accent-soft); }
.music-overview-audition.btn { position:absolute; z-index:3; bottom:8px; left:clamp(50px,var(--selection-middle),calc(100% - 50px)); width:96px; height:28px; min-height:28px; transform:translateX(-50%); background:var(--panel); }
.music-overview-audition:disabled { pointer-events:none; }
.music-heading h3 { margin:0; color:var(--text); font-size:13px; font-weight:600; }
.music-overview-heading {
  display:grid;
  grid-template-areas:"title actions" "controls controls";
  grid-template-columns:minmax(0,1fr) auto;
}
.music-overview-heading h3 { grid-area:title; }
.music-overview-heading .music-heading-actions { grid-area:actions; }
.music-source-fields { grid-area:controls; min-width:0; }
.is-workspace .music-overview-heading {
  grid-template-areas:"title controls actions";
  grid-template-columns:minmax(max-content,1fr) minmax(0,440px) auto;
  column-gap:12px;
}
.is-workspace .music-source-fields {
  display:grid;
  grid-template-columns:minmax(0,1.65fr) minmax(0,1fr);
  justify-self:end;
  width:min(100%,440px);
  gap:12px;
}
.is-workspace .music-heading h3 { white-space:nowrap; }
.is-workspace .music-heading .music-field {
  flex-direction:row;
  align-items:center;
  gap:5px;
  white-space:nowrap;
}
.music-heading .music-field :is(select,.music-track-select) { flex:1; min-width:0; }
.music-field { display:flex; flex-direction:column; gap:6px; min-width:0; font-size:12px; }
.music-field :is(input,select) { width:100%; min-width:0; min-height:32px; padding:5px 9px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); font:inherit; }
.music-track-select,:global(.music-track-options) {
  --el-bg-color:var(--panel); --el-border-color:var(--border); --el-border-color-light:var(--border);
  --el-text-color-regular:var(--text); --el-text-color-placeholder:var(--text-dim);
  --el-color-primary:var(--accent); --el-fill-color-light:var(--panel-2);
}
.music-track-select :deep(.el-select__wrapper) { min-height:32px; padding:4px 9px; border-radius:var(--ui-radius,4px); background:var(--panel); }
.music-track-select :deep(.el-select__selected-item) { font-size:13px; }
.music-field .music-track-select :deep(.el-select__input) { min-height:0; height:20px; padding:0; border:0; background:transparent; box-shadow:none; outline:0; }
.music-track,.music-detail-window { position:relative; isolation:isolate; display:flex; flex-direction:column; min-width:0; }
.music-ruler,.music-sections { flex:none; position:relative; overflow:hidden; font-size:10px; }
.music-ruler { height:32px; border:1px solid var(--border-soft); background:var(--panel-2); color:var(--text-dim); font-variant-numeric:tabular-nums; cursor:crosshair; }
.music-ruler:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
.music-ruler span { position:absolute; bottom:5px; transform:translateX(-50%); white-space:nowrap; }
.music-track .music-ruler span:first-child { transform:none; padding-left:3px; }
.music-track .music-ruler span:last-child { transform:translateX(-100%); padding-right:3px; }
.music-ruler span b { font-weight:400; }
.music-ruler span::after { content:''; position:absolute; left:50%; bottom:-5px; width:1px; height:4px; background:var(--border); }
.music-track .music-ruler span:first-child::after { left:0; }
.music-track .music-ruler span:last-child::after { left:auto; right:0; }
.music-playhead { position:absolute; z-index:2; inset-block:0; width:1px; background:#e99038; pointer-events:none; }
.music-playhead-handle { position:absolute; top:0; left:50%; width:19px; height:18px; transform:translateX(-50%); pointer-events:auto; touch-action:none; cursor:ew-resize; }
.music-playhead-handle::before { content:''; position:absolute; top:0; left:50%; width:11px; height:12px; transform:translateX(-50%); background:#e99038; clip-path:polygon(0 0,100% 0,100% 60%,50% 100%,0 60%); }
.music-playhead-handle:active { cursor:grabbing; }
.music-sections { height:24px; border-block:1px solid var(--border); background:var(--panel); }
.music-sections button { position:absolute; inset-block:0; padding:0 2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:center; border:0; border-right:1px solid var(--panel); background:color-mix(in srgb,var(--music-section-color) 26%,var(--panel)); color:var(--text); font:inherit; cursor:pointer; }
.music-sections button:hover,.music-sections button[aria-pressed=true] { background:color-mix(in srgb,var(--music-section-color) 44%,var(--panel)); }
.music-sections button[aria-pressed=true] { box-shadow:inset 0 -2px var(--accent); font-weight:600; }
.music-sections button:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; z-index:1; }
.music-wave { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; gap:1px; border:1px solid var(--border); border-radius:0 0 var(--ui-radius,4px) var(--ui-radius,4px); background:var(--panel); overflow:hidden; pointer-events:none; }
.music-wave i { flex:1; min-width:0; opacity:.78; }
.music-wave > span { color:var(--text-dim); font-size:11px; }
.music-selection-times {
  --label-width:max(170px,var(--selection-span));
  position:absolute; z-index:2; top:min(50%,calc(100% - 54px)); transform:translateY(-50%);
  left:clamp(0px,calc(var(--selection-middle) - var(--label-width) / 2),max(0px,calc(100% - var(--label-width))));
  width:min(100%,var(--label-width)); padding:0 10px; display:flex; justify-content:space-between; gap:4px; pointer-events:none;
}
.music-selection-times span { padding:2px 5px; border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--accent); font-size:11px; line-height:1.3; font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; }
.music-detail-window,.music-detail-trim,.music-detail-trim :deep(.track) { flex:1; }
.music-detail-trim :deep(.track) { min-height:108px; }
.music-detail-empty { display:grid; flex:1; align-content:center; min-height:108px; margin:0; text-align:center; color:var(--text-dim); }
.music-range-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) auto auto; gap:10px; align-items:end; }
.music-detail-heading {
  display:grid;
  grid-template-areas:"title controls actions";
  grid-template-columns:minmax(max-content,1fr) auto auto;
  gap:8px 12px;
}
.music-detail-heading h3 { grid-area:title; }
.music-detail-heading .music-listen.btn { grid-area:actions; }
.music-detail-heading .music-range-fields {
  display:flex;
  grid-area:controls;
  justify-self:end;
  justify-content:flex-end;
  align-items:center;
  gap:6px 12px;
}
.music-time-stepper { --editor-time-value-width:40px; }
.music-range-duration { display:flex; flex-direction:column; gap:6px; color:var(--text-dim); font-size:12px; white-space:nowrap; }
.music-range-duration strong { color:var(--text); font-size:18px; font-variant-numeric:tabular-nums; }
.is-workspace .music-range-duration { flex-direction:row; align-items:baseline; gap:4px; }
.is-workspace .music-range-duration strong { font-size:15px; }
.music-range-duration small { font-size:12px; font-weight:400; }
.music-presets { flex-wrap:wrap; }
.music-presets .btn { white-space:nowrap; }
.music-play-position { margin-left:auto; white-space:nowrap; font-variant-numeric:tabular-nums; }
.music-generation-editor.is-workspace { min-height:0; overflow:auto; }
.is-workspace .music-panel { flex:1 0 auto; gap:0; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--motion-editor-surface,var(--panel-2)); overflow:hidden; }
.is-workspace .music-heading { flex:none; min-height:43px; padding:8px 12px; border-bottom:1px solid var(--border); background:var(--panel); }
.is-workspace .music-editor-content { flex:1; padding:14px; }
.is-workspace .music-track,.is-workspace .music-overview-trim,.is-workspace .music-overview-trim :deep(.track) { flex:1; }
.is-workspace .music-overview-trim :deep(.track) { min-height:76px; }
.is-workspace :is(.music-overview-trim,.music-detail-trim) :deep(.playhead) { display:none; }
@container music-editor (max-width:510px) {
  .is-workspace .music-heading { overflow-x:auto; }
  .is-workspace .music-heading .music-button-label { display:none; }
  .is-workspace .music-heading :is(.music-full-play,.music-listen).btn { min-width:32px; width:32px; padding:0; }
  .music-detail-heading .music-range-fields { gap:8px; }
}
@container music-editor (max-width:390px) {
  .is-workspace :is(.music-overview-heading,.music-detail-heading) {
    grid-template-areas:"title actions" "controls controls";
    grid-template-columns:minmax(0,1fr) auto;
  }
  .music-detail-heading .music-range-fields { flex-wrap:wrap; }
}
@container music-editor (max-width:360px) {
  .music-ruler .minor-tick b { visibility:hidden; }
  .music-range-fields { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .music-listen.btn { justify-self:end; }
}
</style>
