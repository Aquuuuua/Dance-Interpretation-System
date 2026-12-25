<script setup>
import { computed, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { matchesSearch } from '../lib/materialUsage'
import PageHeader from '../components/PageHeader.vue'
import SortControl from '../components/SortControl.vue'
import ViewToggle from '../components/ViewToggle.vue'
import CardMore from '../components/CardMore.vue'

import { musics } from '../lib/musicList'

const router = useRouter()
const q = ref('')
function viewUsage(music) { stopPlay(); router.push({ name:'dance-library', query:{ music:music.id } }) }
// 音乐要横向比 BPM、时长，默认列表；可切卡片
const view = ref('card')
const SORT_OPTIONS = [
  { key: 'createdAt', label: '创建时间' },
  { key: 'duration', label: '时长' },
  { key: 'bpm', label: 'BPM' },
  { key: 'name', label: '名称', defaultDir: 'asc' },
]
const sortField = ref('createdAt')
const sortDir = ref('desc')
function thSort(key) {
  if (sortField.value === key) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else { sortField.value = key; sortDir.value = SORT_OPTIONS.find(o => o.key === key)?.defaultDir || 'desc' }
}
function thMark(key) { return sortField.value === key ? 'sortable ' + sortDir.value : 'sortable' }

const filteredList = computed(() => musics.filter(m => matchesSearch(q.value, m.name)))
const sortedList = computed(() => {
  const k = sortField.value, f = sortDir.value === 'asc' ? 1 : -1
  return [...filteredList.value].sort((a, b) => (k === 'duration' || k === 'bpm')
    ? (a[k] - b[k]) * f
    : String(a[k]).localeCompare(String(b[k]), 'zh-CN') * f)
})
const page = ref(1)
const pageSize = ref(10)
const totalPages = computed(() => Math.max(1, Math.ceil(filteredList.value.length / pageSize.value)))
const list = computed(() => sortedList.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
watch([q, sortField, sortDir, pageSize], () => { page.value = 1 })

function fmtDur(sec) {
  const m = Math.floor(sec / 60), s = Math.round(sec % 60)
  return m + ':' + String(s).padStart(2, '0')
}
// 卡片上的小波形：把每秒 30 点的真实波形压成 48 根柱子；示例音乐没有波形，给一条平的占位
function bars(m) {
  const n = 48
  if (!m.wave || !m.wave.length) return Array(n).fill(18)
  const step = m.wave.length / n
  return Array.from({ length: n }, (_, i) => {
    let mx = 0
    for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j++) mx = Math.max(mx, m.wave[j] || 0)
    return Math.max(8, Math.min(100, mx / 45 * 100))
  })
}

// 行内试听：同一时间只播一首，点别的自动切；没有音频文件的示例音乐不能播
const playingId = ref(null)
const progress = ref(0)
let audio = null
function togglePlay(m) {
  if (!m.file) return
  if (playingId.value === m.id) { stopPlay(); return }
  stopPlay()
  audio = new Audio(m.file)
  audio.addEventListener('timeupdate', () => { progress.value = audio.duration ? audio.currentTime / audio.duration : 0 })
  audio.addEventListener('ended', stopPlay)
  audio.play().catch(() => {})
  playingId.value = m.id
}
function stopPlay() {
  if (audio) { audio.pause(); audio = null }
  playingId.value = null
  progress.value = 0
}
onBeforeUnmount(stopPlay)
onDeactivated(stopPlay)
</script>

<template>
  <div class="asset-library-page">
    <PageHeader title="音乐库管理" />

    <div class="layout single">
      <div class="panel">
        <div class="toolrow">
          <div class="library-browse-tools">
          <ViewToggle v-model="view" storage-key="music" :remember="false" />
          <SortControl class="toolsort" :options="SORT_OPTIONS" v-model:field="sortField" v-model:dir="sortDir" />
          </div>
          <div class="library-filter-tools">
          <input class="search" type="search" v-model="q" placeholder="搜索歌曲名称">
          <span class="library-result-summary">共 <b>{{ filteredList.length }}</b> 首音乐</span>
          </div>
          <button class="pill-btn primary create-btn" disabled title="原型不演示上传">+ 新增音乐</button>
        </div>

        <div class="library-results">
        <div class="listwrap" v-if="view === 'list'">
          <table class="datatable">
            <thead>
              <tr>
                <th class="playcol"></th>
                <th :class="thMark('name')" @click="thSort('name')">歌曲名称<i class="sort-caret"></i></th>
                <th :class="thMark('bpm')" @click="thSort('bpm')">BPM<i class="sort-caret"></i></th>
                <th :class="thMark('duration')" @click="thSort('duration')">时长<i class="sort-caret"></i></th>
                <th>文件名</th>
                <th>创建人</th>
                <th :class="thMark('createdAt')" @click="thSort('createdAt')">创建时间<i class="sort-caret"></i></th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in list" :key="m.id" :class="{ playing: playingId === m.id }">
                <td class="playcol">
                  <button type="button" class="playbtn" :disabled="!m.file" :title="m.file ? (playingId === m.id ? '暂停' : '试听') : '原型示例，没有音频文件'" @click="togglePlay(m)">
                    <svg v-if="playingId === m.id" viewBox="0 0 16 16"><rect x="4" y="3" width="3" height="10" rx="1" /><rect x="9" y="3" width="3" height="10" rx="1" /></svg>
                    <svg v-else viewBox="0 0 16 16"><path d="M5 3.2v9.6L13 8 5 3.2Z" /></svg>
                  </button>
                </td>
                <td class="name">
                  <b>{{ m.name }}</b>
                  <div class="rowprog" v-if="playingId === m.id"><i :style="{ width: progress * 100 + '%' }"></i></div>
                </td>
                <td class="num">{{ m.bpm }}</td>
                <td class="num">{{ fmtDur(m.duration) }}</td>
                <td class="file">{{ m.fileName }}</td>
                <td>{{ m.creator }}</td>
                <td>{{ m.createdAt }}</td>
                <td><div class="row-ops"><button type="button" class="btn small ghost" @click="viewUsage(m)">查看搭配</button><button type="button" class="btn small ghost danger-text">删除</button></div></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="ugrid" v-else>
          <div class="ucard" style="--c:#db2777" v-for="m in list" :key="m.id" :class="{ playing: playingId === m.id }" @click="togglePlay(m)">
            <div class="ucover">
              <div class="wave">
                <span v-for="(h, i) in bars(m)" :key="i" :style="{ height: h + '%' }" :class="{ done: playingId === m.id && i / 48 < progress }"></span>
              </div>
              <button type="button" class="uplay" :disabled="!m.file" :title="m.file ? (playingId === m.id ? '暂停' : '试听') : '原型示例，没有音频文件'" @click.stop="togglePlay(m)">
                <svg v-if="playingId === m.id" viewBox="0 0 16 16"><rect x="4" y="3" width="3" height="10" rx="1" /><rect x="9" y="3" width="3" height="10" rx="1" /></svg>
                <svg v-else viewBox="0 0 16 16"><path d="M5 3.2v9.6L13 8 5 3.2Z" /></svg>
              </button>
              <span class="upill metric">{{ fmtDur(m.duration) }}</span>
            </div>
            <div class="ubody">
              <div class="utitle">
                <span class="uti">乐</span>
                <div class="uname" :title="m.name">{{ m.name }}</div>
                <CardMore :id="'m-' + m.id" :items="[
                  { label: '查看搭配', onClick: () => viewUsage(m) },
                  { label: '删除', danger: true, onClick: () => {} },
                ]" />
              </div>
              <div class="uchips">
                <span class="key">{{ m.bpm }} BPM</span>
                <span>{{ m.fileName.split('.').pop() }}</span>
              </div>
              <div class="umeta">{{ m.creator }} · {{ String(m.createdAt).slice(5, 10) }}</div>
            </div>
          </div>
        </div>

        <div v-if="!filteredList.length" class="empty-table">没有匹配的音乐</div>
        </div>
        <div class="pagination-bar">
          <span>共 {{ filteredList.length }} 条</span>
          <button type="button" class="page-btn" :disabled="page <= 1" @click="page--">上一页</button>
          <span class="page-indicator">{{ page }} / {{ totalPages }}</span>
          <button type="button" class="page-btn" :disabled="page >= totalPages" @click="page++">下一页</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.toolrow { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.search { width: 240px; height: 34px; box-sizing: border-box; border: 1px solid var(--border); color: var(--text); border-radius: var(--ui-radius, 4px); padding: 0 10px 0 30px; font-size: 12.5px;
  background: var(--panel) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%2394a3b8' stroke-width='1.6'%3E%3Ccircle cx='7' cy='7' r='4.5'/%3E%3Cpath d='m10.5 10.5 3 3' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat 10px center / 14px; }
.search:focus { outline: none; border-color: var(--accent); }
.toolsort { height: 34px; flex-shrink: 0; }
.create-btn { height: 34px; flex-shrink: 0; }
.create-btn:disabled { opacity: .45; cursor: not-allowed; }

.listwrap { overflow-x: auto; border: 1px solid var(--border-soft); border-radius: var(--ui-radius, 4px); }
.listwrap table.datatable { min-width: 900px; }
.listwrap th, .listwrap td { white-space: nowrap; }
.listwrap td.name b { color: var(--text); }
.listwrap td.num { font-variant-numeric: tabular-nums; }
.listwrap td.file { color: var(--text-faint); font-size: 12px; }
.listwrap tr.playing td { background: var(--accent-soft); }
.playcol { width: 44px; }
.playbtn { width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--border); background: var(--panel); color: var(--accent); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.playbtn svg { width: 12px; height: 12px; fill: currentColor; }
.playbtn:not(:disabled):hover, tr.playing .playbtn { background: var(--accent); color: #fff; border-color: var(--accent); }
.playbtn:disabled { color: var(--text-faint); opacity: .5; cursor: not-allowed; }
.rowprog { margin-top: 5px; height: 3px; width: 160px; border-radius: var(--ui-radius, 4px); background: var(--border); overflow: hidden; }
.rowprog i { display: block; height: 100%; background: var(--accent); transition: width .2s linear; }
.row-ops { display: flex; gap: 6px; }
.row-ops .btn { padding: 4px 10px; }
.danger-text { color: var(--danger); }
th.sortable { cursor: pointer; user-select: none; }
th.sortable:hover { color: var(--accent); }
.sort-caret { display: inline-flex; flex-direction: column; gap: 2px; margin-left: 5px; vertical-align: middle; }
.sort-caret::before, .sort-caret::after { content: ''; border: 4px solid transparent; opacity: .35; }
.sort-caret::before { border-bottom-color: currentColor; border-top-width: 0; }
.sort-caret::after { border-top-color: currentColor; border-bottom-width: 0; }
th.asc .sort-caret::before { opacity: 1; border-bottom-color: var(--accent); }
th.desc .sort-caret::after { opacity: 1; border-top-color: var(--accent); }

.wave { width: 100%; height: 100%; padding: 30px 14px; box-sizing: border-box; display: flex; align-items: center; gap: 2px; }
.wave span { flex: 1; min-width: 1px; border-radius: var(--ui-radius, 4px); background: #b6c1d2; }
.wave span.done { background: #0f172a; }

.pagination-bar { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-soft); display: flex; align-items: center; justify-content: flex-end; gap: 10px; color: var(--text-faint); font-size: 12px; }
.page-btn { height: 30px; padding: 0 10px; border-radius: var(--ui-radius, 4px); border: 1px solid var(--border); background: #fff; color: var(--text-dim); font-size: 12px; font-weight: 700; cursor: pointer; }
.page-btn:disabled { opacity: .45; cursor: not-allowed; }
.page-indicator { min-width: 44px; text-align: center; color: var(--text-dim); font-weight: 700; }
</style>
