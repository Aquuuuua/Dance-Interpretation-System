<script setup>
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import SortControl from '../components/SortControl.vue'
import ViewToggle from '../components/ViewToggle.vue'
import AutoPlayToggle from '../components/AutoPlayToggle.vue'
import SkelPreview from '../components/SkelPreview.vue'
import CardMore from '../components/CardMore.vue'
import { currentAccount, hasPerm } from '../lib/authStore'
import { programs, isProgramCreator, canEditProgram, duplicateProgram as duplicateProgramInStore, removeProgram, createProgram } from '../lib/programStore'
import { findMap } from '../lib/mapStore'
import { findDance } from '../lib/danceStore'
import { musicUsageLabel, programDanceBlocks, programMusicIds, matchesSearch } from '../lib/materialUsage'
import { startFormationSkeletonPreview } from '../lib/proto'

const canCreateProgram = computed(() => hasPerm('programs:create'))
const canUpdateProgram = computed(() => hasPerm('programs:update'))
const canDuplicateProgram = computed(() => hasPerm('programs:duplicate'))
const canDeleteProgram = computed(() => hasPerm('programs:delete'))

const router = useRouter()
const route = useRoute()
const filter = ref('all')
const q = ref('')
const page = ref(1)
const pageSize = ref(12)
const pageSizeOptions = [6, 12, 24]

// 我的包含自己创建的私有和共创内容；他人只包含可见的共创内容。
const scope = ref('mine')
const byMusic = computed(() => typeof route.query.music === 'string' ? route.query.music : '')
const byDance = computed(() => typeof route.query.dance === 'string' ? route.query.dance : '')
watch([byMusic, byDance], ([music, dance]) => {
  if (music || dance) scope.value = 'all'
}, { immediate:true })
const programMusic = program => programMusicIds(program, findDance)
watch([byMusic, byDance], ([music, linked]) => {
  if (!music && !linked && scope.value === 'all') scope.value = 'mine'
})
function clearUsage() {
  const query = { ...route.query }
  delete query.music; delete query.dance
  router.replace({ name:'program-library', query })
}
const musicFilter = ref('全部')
const STATUS_TABS = [{ key: 'all', label: '全部' }, { key: 'draft', label: '草稿' }, { key: 'done', label: '编排已完成' }, { key: 'redo', label: '待重新完成' }]
// 跟线上节目卡片一致：曲目 · 段数/曲数 · 时长；状态多一个「待重新完成」（舞蹈改动后节目要重新编排）
function progSongs(p) { return p.songs?.length ? p.songs : (p.music && p.music !== '待定' ? [p.music] : []) }
function progSeg(p) { return (p.segments || 0) + '段/' + progSongs(p).length + '首' }
function progTone(p) { return p.status === '已完成' ? 'ok' : (p.status === '待重新完成' ? 'danger' : 'warn') }
function progStatusTip(p) { return p.status === '待重新完成' ? '节目原编排已完成，但当前舞蹈不可部署，需要重新完成编排' : '' }
// 总时长带单位：不足 1 分钟写「X 秒」，否则「M 分 S 秒」
function fmtTotal(sec) {
  const v = Math.round(sec || 0)
  if (v < 60) return v + ' 秒'
  const m = Math.floor(v / 60), s = v % 60
  return m + ' 分' + (s ? ' ' + s + ' 秒' : '钟')
}
// 当前筛选结果的总时长（秒），显示在排序框的数量后面
const filteredDuration = computed(() => filteredList.value.reduce((sum, x) => sum + (Number(x.duration) || 0), 0))
function fmtDur(sec) {
  if (!sec) return '—'
  const m = Math.floor(sec / 60), s = Math.round(sec % 60)
  return m + ':' + String(s).padStart(2, '0')
}
const isMine = p => p.creator === currentAccount.value?.name
// 跟舞蹈库同一套：状态、音乐收进「展开筛选」面板，按钮上用角标显示生效的条件数
const filtersExpanded = ref(false)
const activeFilterCount = computed(() => (filter.value !== 'all' ? 1 : 0) + (musicFilter.value !== '全部' ? 1 : 0))
// 从工作台「待处理」点进来时带 ?status=，直接筛好
if (['draft', 'done', 'redo'].includes(route.query.status)) { filter.value = route.query.status; filtersExpanded.value = true }

const filteredList = computed(() => programs
  .filter(p => {
    const myOrg = currentAccount.value?.org
    return !myOrg || p.org === myOrg
  })
  .filter(p => isMine(p) || p.openEdit)
  .filter(p => scope.value === 'mine' ? isMine(p) : scope.value === 'others' ? !isMine(p) : true)
  .filter(p => musicFilter.value === '全部' || p.music === musicFilter.value)
  .filter(p => filter.value === 'all' || (filter.value === 'draft' && p.status === '草稿') || (filter.value === 'done' && p.status === '已完成') || (filter.value === 'redo' && p.status === '待重新完成'))
  .filter(p => matchesSearch(q.value, p.name))
  .filter(p => !byMusic.value || programMusic(p).includes(byMusic.value))
  .filter(p => !byDance.value || programDanceBlocks(p).some(block => block.danceId === byDance.value)))
// 卡片页没有表头，排序放在卡片上方的结果栏右侧：选字段 + 切升降序；默认创建时间最新在前。
const SORT_OPTIONS = [
  { key: 'time', label: '创建时间' },
  { key: 'count', label: '机器人台数' },
  { key: 'duration', label: '时长' },
  { key: 'name', label: '名称', defaultDir: 'asc' },
]
const uniqueMusics = computed(() => [...new Set(programs.map(p => p.music))])
// 音乐多了标签会很长：行首加一个小搜索框，只筛出名字匹配的音乐；当前选中的那首始终保留
const musicQ = ref('')
const shownMusics = computed(() => uniqueMusics.value.filter(m => !musicQ.value.trim() || m.includes(musicQ.value.trim()) || m === musicFilter.value))
const sortField = ref('time')
const sortDir = ref('desc')
// 卡片 / 列表两种视图共用同一套排序；列表里点表头跟排序框是同一个字段和方向
// 悬停卡片：预览窗口里播放多机器人人体骨骼一起跳舞，跟舞蹈卡片同一种风格（深色底、蓝色骨骼、无地面网格）；
// 按台数摆成前后两排的队形，每台动作错开一点相位
const hoveredId = ref(null)
let hoverStop = null
let hoverTimer = null
function formationRobots(n) {
  return Array.from({ length: n }, (_, i) => {
    const back = n > 3 && i % 2 === 1
    const k = n === 1 ? 0.5 : i / (n - 1)
    return { x: 28 + k * 44, y: back ? 72 : 88, color: '#1266ff', phase: i * 0.6 }
  })
}
function stopHover() {
  if (hoverStop) { hoverStop(); hoverStop = null }
  hoveredId.value = null
  clearTimeout(hoverTimer)
}
function onCardEnter(p) {
  hoveredId.value = p.id
  clearTimeout(hoverTimer)
  hoverTimer = setTimeout(stopHover, 12000)
}
function mountHover(el) {
  if (hoverStop) { hoverStop(); hoverStop = null }
  if (!el) return
  const robots = formationRobots(Math.max(1, Math.min(8, list.value.find(p => p.id === hoveredId.value)?.count || 3)))
  hoverStop = startFormationSkeletonPreview(el, () => robots, { scaleMul: 0.44, noGround: true })
}
onBeforeUnmount(stopHover)
// 自动播放：打开后当前页卡片一起播放人体预览，关闭时只有悬停的那张播放
const autoPlay = ref(false)
const view = ref('card')
function thSort(key) {
  if (sortField.value === key) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else { sortField.value = key; sortDir.value = SORT_OPTIONS.find(o => o.key === key)?.defaultDir || 'desc' }
}
function thMark(key) { return sortField.value === key ? 'sortable ' + sortDir.value : 'sortable' }
const sortedList = computed(() => {
  const k = sortField.value, f = sortDir.value === 'asc' ? 1 : -1
  return [...filteredList.value].sort((a, b) => {
    if (k === 'count' || k === 'duration') return ((a[k] || 0) - (b[k] || 0)) * f
    return String(a[k] || '').localeCompare(String(b[k] || ''), 'zh-CN') * f
  })
})
const totalPages = computed(() => Math.max(1, Math.ceil(filteredList.value.length / pageSize.value)))
const list = computed(() => sortedList.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))

// 编辑权限判断、复制都挪到 programStore.js 里做共享逻辑，这里再叠一层"有没有编排标签"的判断——
// 没有编排标签的账号不管是不是创建人、是不是已开放共创，编辑/复制/新建一律不能点。
const isCreator = isProgramCreator
function canEdit(p) { return canEditProgram(p) && canUpdateProgram.value }
function duplicateProgram(p) { if (canDuplicateProgram.value) duplicateProgramInStore(p) }

function openProgram(p) { if (canEdit(p)) router.push(`/programs/${p.id}`) }
function editProgram(p) { if (canEdit(p)) router.push(`/programs/${p.id}`) }
function openCreateProgram() {
  if (canCreateProgram.value) {
    const p = createProgram()
    router.push(`/programs/${p.id}`)
  }
}

function prevPage() {
  page.value = Math.max(1, page.value - 1)
}

function nextPage() {
  page.value = Math.min(totalPages.value, page.value + 1)
}

const pendingDelete = ref(null)
function askDelete(p) { if (canDeleteProgram.value) pendingDelete.value = p }
function cancelDelete() { pendingDelete.value = null }
function confirmDelete() {
  removeProgram(pendingDelete.value.id)
  pendingDelete.value = null
}

watch([scope, filter, musicFilter, byMusic, byDance, q, pageSize, sortField, sortDir], () => {
  page.value = 1
})

watch(totalPages, (next) => {
  if (page.value > next) page.value = next
})
</script>

<template>
  <div class="asset-library-page">
    <PageHeader title="节目库生成与管理">
    </PageHeader>

    <div class="layout single">
      <div class="panel">
        <div class="toolrow">
          <div class="library-browse-tools">
          <ViewToggle v-model="view" storage-key="programs" :remember="false">
            <template v-if="view === 'card'" #default><AutoPlayToggle bare v-model="autoPlay" storage-key="programs" /></template>
          </ViewToggle>
          <SortControl class="toolsort" :options="SORT_OPTIONS" v-model:field="sortField" v-model:dir="sortDir" />
          </div>
<div class="library-filter-tools">
        <div class="scope-tabs" role="group" aria-label="节目范围">
          <button v-if="byMusic || byDance" type="button" :class="{ active: scope === 'all' }" @click="scope = 'all'">全部可见</button>
          <button type="button" :class="{ active: scope === 'mine' }" @click="scope = 'mine'">我的</button>
          <button type="button" :class="{ active: scope === 'others' }" @click="scope = 'others'">他人</button>
          <button type="button" :class="{ active: scope === 'all' }" @click="scope = 'all'">全部</button>
        </div>
          <input class="search" type="search" v-model="q" placeholder="搜索节目名称">
          <button type="button" class="filtertoggle" :class="{ on: filtersExpanded || activeFilterCount }" @click="filtersExpanded = !filtersExpanded">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3h11l-4.2 5v4.5l-2.6 1.2V8L2.5 3Z" /></svg>
            {{ filtersExpanded ? '收起' : '筛选' }}<span class="fcount" v-if="activeFilterCount">{{ activeFilterCount }}</span>
          </button>
          <span class="library-result-summary"><b>{{ filteredList.length }}</b> 个节目 <span class="duration-summary" title="总时长"><b>{{ fmtTotal(filteredDuration) }}</b></span></span>
          </div>
          <button class="pill-btn primary create-btn" :disabled="!canCreateProgram" :title="!canCreateProgram ? '没有新增权限，不能新建' : ''" @click="openCreateProgram">+ 新建节目</button>
        </div>


        <div v-if="byMusic || byDance" class="material-usage-filter">
          <span>{{ byMusic ? '使用音乐 · ' + musicUsageLabel([byMusic]) : '使用舞蹈 · ' + (findDance(byDance)?.name || '未找到舞蹈') }}</span>
          <button type="button" class="btn small ghost" @click="clearUsage">清除关联筛选</button>
        </div>
        <div class="filterbody" v-show="filtersExpanded">
          <div class="filtergroup">
            <span class="filterlabel">状态</span>
            <div class="tabs">
              <button type="button" class="tab" v-for="t in STATUS_TABS" :key="t.key" :class="{ active: filter === t.key }" @click="filter = t.key">{{ t.label }}</button>
            </div>
          </div>
          <div class="filtergroup">
            <span class="filterlabel">音乐</span>
            <div class="tabs">
              <input class="music-q" type="search" v-model="musicQ" placeholder="搜索音乐">
              <button type="button" class="tab" :class="{ active: musicFilter === '全部' }" @click="musicFilter = '全部'">全部</button>
              <button type="button" class="tab" v-for="m in shownMusics" :key="m" :class="{ active: musicFilter === m }" @click="musicFilter = m">{{ m }}</button>
              <span class="music-empty" v-if="musicQ.trim() && !shownMusics.length">没有匹配的音乐</span>
            </div>
          </div>
        </div>

        <div class="library-results">
        <div class="listwrap" v-if="view === 'list'">
          <table class="datatable">
            <thead>
              <tr>
                <th :class="thMark('name')" @click="thSort('name')">节目名称<i class="sort-caret"></i></th>
                <th>状态</th>
                <th :class="thMark('count')" @click="thSort('count')">机器人台数<i class="sort-caret"></i></th>
                <th>音乐</th>
                <th>段 / 曲</th>
                <th :class="thMark('duration')" @click="thSort('duration')">时长<i class="sort-caret"></i></th>
                <th>场地</th>
                <th>创建人</th>
                <th :class="thMark('time')" @click="thSort('time')">创建时间<i class="sort-caret"></i></th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in list" :key="p.id" :class="{ locked: !canEdit(p) }" @click="openProgram(p)">
                <td class="name"><b>{{ p.name }}</b><span class="scope-tag">{{ p.openEdit ? '共创' : '私有' }}</span></td>
                <td><span class="badge" :class="progTone(p)" :title="progStatusTip(p)">{{ p.status }}</span></td>
                <td class="num">{{ p.count }} 台</td>
                <td>{{ progSongs(p).join(' / ') || '未选音乐' }}</td>
                <td class="num">{{ progSeg(p) }}</td>
                <td class="num">{{ fmtDur(p.duration) }}</td>
                <td>{{ findMap(p.mapId) ? findMap(p.mapId).name : '无场地模式' }}</td>
                <td>{{ p.creator }}</td>
                <td>{{ p.time }}</td>
                <td>
                  <div class="row-ops">
                    <button type="button" class="btn small ghost" :disabled="!canDuplicateProgram" @click.stop="duplicateProgram(p)">复制</button>
                    <button type="button" class="btn small primary" :disabled="!canEdit(p)" @click.stop="editProgram(p)">编辑</button>
                    <button type="button" class="btn small ghost danger-text" :disabled="!canDeleteProgram" @click.stop="askDelete(p)">删除</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="ugrid" v-else>
          <div class="ucard" style="--c:#ee8320; --c-text:#b9580c" :class="{ locked: !canEdit(p) }" v-for="p in list" :key="p.id" @click="openProgram(p)"
            @mouseenter="onCardEnter(p)" @mouseleave="stopHover">
            <div class="ucover" :class="{ playing: autoPlay, focus: hoveredId === p.id }">
              <SkelPreview v-if="autoPlay || hoveredId === p.id" :robots="formationRobots(Math.max(1, Math.min(8, p.count || 3)))" :scale-mul="0.44" :duration="p.duration || 60" />
              <svg v-else class="ph" viewBox="0 0 120 64" width="132" height="70" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">
                <g v-for="(gx, gi) in [22, 60, 98]" :key="gi" :transform="'translate(' + (gx - 26) + ',' + (gi === 1 ? 0 : 6) + ')'" :opacity="gi === 1 ? 1 : .7">
                  <circle cx="26" cy="10" r="5" fill="currentColor" stroke="none" /><path d="M26 15l4 18M30 33l-10 20M30 33l12 16M27 21l-14-6M28 22l16 4M44 26l6-10" />
                </g>
              </svg>
              <span class="uribbon" :class="{ shared: p.openEdit }">{{ p.openEdit ? '共创' : '私有' }}</span>
              <span class="upill status" :class="progTone(p)" :title="progStatusTip(p)">{{ p.status }}</span>
              <span class="upill metric">{{ p.count }} 台 · {{ fmtDur(p.duration) }}</span>
              <span class="uhint" v-if="hoveredId === p.id">人体预览</span>
            </div>
            <div class="ubody">
              <div class="utitle">
                <span class="uti">节</span>
                <div class="uname" :title="p.name">{{ p.name }}</div>
                <CardMore :id="'p-' + p.id" :items="[
                  { label: '编辑', disabled: !canEdit(p), title: !canEdit(p) ? (!canUpdateProgram ? '没有编辑权限' : '创建人未开放共创，暂时只能看') : '', onClick: () => editProgram(p) },
                  { label: '复制', disabled: !canDuplicateProgram, onClick: () => duplicateProgram(p) },
                  { label: '删除', danger: true, disabled: !canDeleteProgram, onClick: () => askDelete(p) },
                ]" />
              </div>
              <div class="uchips">
                <span class="key" :title="'使用音乐：' + (progSongs(p).join(' / ') || '未选音乐')">{{ progSongs(p).join(' / ') || '未选音乐' }}</span>
                <span>{{ progSeg(p) }}</span>
              </div>
              
              <div class="umeta">{{ p.creator }} · {{ String(p.time).slice(5, 10) }}</div>
            </div>
          </div>
        </div>
        <div v-if="!filteredList.length" class="empty-table">没有匹配的节目</div>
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
      </div>
    </div>

    <div class="modal-mask" v-if="pendingDelete" @click.self="cancelDelete">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">删除「{{ pendingDelete.name }}」？</div>
          <button class="modal-close" @click="cancelDelete">×</button>
        </div>
        <div class="modal-body">
          <p class="modal-note">删除后无法恢复，该节目编排将从当前原型列表中移除。</p>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn" @click="cancelDelete">取消</button>
          <button type="button" class="btn danger" @click="confirmDelete">删除</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.listwrap { overflow-x: auto; border: 1px solid var(--border-soft); border-radius: var(--ui-radius, 4px); }
.listwrap table.datatable { min-width: 900px; }
.listwrap th, .listwrap td { white-space: nowrap; }
.listwrap tbody tr { cursor: pointer; }
.listwrap tbody tr.locked { cursor: default; }
.listwrap td.name b { color: var(--text); }
.listwrap td.num { font-variant-numeric: tabular-nums; }
.listwrap .row-ops { display: flex; gap: 6px; }
.listwrap .row-ops .btn { padding: 4px 10px; }
.listwrap .scope-tag { margin-left: 6px; padding: 1px 6px; border-radius: var(--ui-radius, 4px); font-size: 10.5px; background: var(--panel-2); color: var(--text-faint); }
th.sortable { cursor: pointer; user-select: none; }
th.sortable:hover { color: var(--accent); }
.sort-caret { display: inline-flex; flex-direction: column; gap: 2px; margin-left: 5px; vertical-align: middle; }
.sort-caret::before, .sort-caret::after { content: ''; border: 4px solid transparent; opacity: .35; }
.sort-caret::before { border-bottom-color: currentColor; border-top-width: 0; }
.sort-caret::after { border-top-color: currentColor; border-bottom-width: 0; }
th.asc .sort-caret::before { opacity: 1; border-bottom-color: var(--accent); }
th.desc .sort-caret::after { opacity: 1; border-top-color: var(--accent); }
.danger-text:not(:disabled) { color: var(--danger); }
.toolrow { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.toolrow { gap: 10px; }
.scope-tabs { display: flex; gap: 28px; border-bottom: 1px solid var(--border); margin: -4px 0 14px; }
.scope-tabs button { position: relative; padding: 4px 2px 10px; border: none; background: none; color: var(--text-dim); font-size: 14px; cursor: pointer; }
.scope-tabs button.active { color: var(--accent); font-weight: 700; }
.scope-tabs button.active::after { content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: var(--ui-radius, 4px); background: var(--accent); }
.search { width: 240px; height: 34px; box-sizing: border-box; background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: var(--ui-radius, 4px); padding: 0 10px 0 30px; font-size: 12.5px;
  background: var(--panel) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%2394a3b8' stroke-width='1.6'%3E%3Ccircle cx='7' cy='7' r='4.5'/%3E%3Cpath d='m10.5 10.5 3 3' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat 10px center / 14px; }
.filtertoggle { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel); color: var(--text-dim); font-size: 12.5px; cursor: pointer; flex-shrink: 0; }
.filtertoggle svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
.filtertoggle:hover, .filtertoggle.on { color: var(--accent); border-color: var(--accent); }
.fcount { min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: var(--ui-radius, 4px); background: var(--accent); color: #fff; font-size: 10.5px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
.filterbody { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; padding: 10px 12px; background: var(--panel-2); border: 1px solid var(--border-soft); border-radius: var(--ui-radius, 4px); }
.filtergroup { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.filterlabel { font-size: 11px; font-weight: 700; color: var(--text-faint); width: 34px; flex-shrink: 0; }
.filtergroup .tabs { margin-bottom: 0; flex: 1; }
.filtergroup .tab { padding: 5px 11px; font-size: 11.5px; }
.filtergroup .tabs { align-items: center; }
.music-q { width: 140px; height: 28px; box-sizing: border-box; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); padding: 0 8px 0 26px; font-size: 11.5px; color: var(--text);
  background: var(--panel) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%2394a3b8' stroke-width='1.6'%3E%3Ccircle cx='7' cy='7' r='4.5'/%3E%3Cpath d='m10.5 10.5 3 3' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat 8px center / 12px; }
.music-q:focus { outline: none; border-color: var(--accent); }
.music-empty { font-size: 11.5px; color: var(--text-faint); }
.create-btn { height: 34px; }
.material-usage-filter { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; font-size:12px; color:var(--text-dim); }
.search:focus { outline: none; border-color: var(--accent); }
.toolsort { height: 34px; flex-shrink: 0; }
.card { cursor: pointer; }
.card.locked { cursor: default; }
.card .thumb { position: relative; }
.card .thumb.has-map { overflow: hidden; }
.create-btn { flex-shrink: 0; }
.create-btn:disabled { opacity: .45; cursor: not-allowed; filter: grayscale(.5); }
.thumb-delete-btn {
  position: absolute; top: 8px; right: 8px; width: 24px; height: 24px; border-radius: var(--ui-radius, 4px);
  background: rgba(255,255,255,.94); border: 1px solid rgba(229,72,77,.22); color: var(--danger); line-height: 1;
  display: flex; align-items: center; justify-content: center; cursor: pointer;
  opacity: 0; transform: translateY(-2px); pointer-events: none;
  transition: opacity .12s ease, transform .12s ease, background .12s ease, border-color .12s ease;
}
.card:hover .thumb-delete-btn { opacity: 1; transform: translateY(0); pointer-events: auto; }
.thumb-delete-btn svg { width: 14px; height: 14px; fill: currentColor; }
.thumb-delete-btn:hover { background: rgba(229,72,77,.08); border-color: rgba(229,72,77,.45); }
.card .actions { margin-top: 8px; align-items: center; display:flex; gap:8px; }
.card .actions .btn { flex:1; }
.card .actions .badge { border-radius:var(--ui-radius, 4px); padding:4px 9px; font-size:11px; flex:0 0 auto; cursor:default; }
.pagination-bar {
  margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-soft);
  display:flex; align-items:center; justify-content:flex-end; gap:10px; color:var(--text-faint); font-size:12px;
}
.pagination-bar label { display:flex; align-items:center; gap:6px; color:var(--text-faint); font-weight:600; }
.pagination-bar select {
  height:30px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:#fff; color:var(--text);
  padding:0 8px; font-size:12px;
}
.page-btn {
  height:30px; padding:0 10px; border-radius:var(--ui-radius, 4px); border:1px solid var(--border); background:#fff;
  color:var(--text-dim); font-size:12px; font-weight:700; cursor:pointer;
}
.page-btn:disabled { opacity:.45; cursor:not-allowed; }
.page-btn:not(:disabled):hover { color:var(--accent); border-color:var(--blue-line, var(--accent)); background:var(--accent-soft); }
.page-indicator { min-width:44px; text-align:center; color:var(--text-dim); font-weight:700; }
.modal-panel { width: 420px; }
.modal-note { font-size: 12px; color: var(--text-faint); line-height: 1.6; margin: 0 0 16px; }
</style>
