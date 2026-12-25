<script setup>
import { danceAvailability, danceMatchesStatus, resultLabel, STATUS_FILTERS } from '../lib/executionStore'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { findAction } from '../lib/actionStore'
import { actionsDuringMusic, danceMusicIds, danceUsesAction, musicUsageLabel, matchesSearch } from '../lib/materialUsage'
import { useRouter, useRoute } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import SortControl from '../components/SortControl.vue'
import ViewToggle from '../components/ViewToggle.vue'
import AutoPlayToggle from '../components/AutoPlayToggle.vue'
import SkelPreview from '../components/SkelPreview.vue'
import CardMore from '../components/CardMore.vue'
import { currentAccount, hasPerm } from '../lib/authStore'
import { dances, isDanceCreator, canEditDance, duplicateDance as duplicateDanceInStore, removeDance } from '../lib/danceStore'
import { startFormationSkeletonPreview, toast } from '../lib/proto'

const canCreateDance = computed(() => hasPerm('dance:create'))
const canUpdateDance = computed(() => hasPerm('dance:update'))
const canDuplicateDance = computed(() => hasPerm('dance:duplicate'))
const canDeleteDance = computed(() => hasPerm('dance:delete'))

const router = useRouter()
const route = useRoute()
const q = ref('')

// 鼠标悬浮卡片自动播人体预览：只有轨道里真有内容（duration>0）的舞蹈才放，悬浮 12 秒左右自动停，
// 不是真的播"前十几秒实际编排画面"（原型没有真实动作数据可供渲染），用同一套骨架预览动画代打个样。
const hoveredId = ref(null)
let previewStop = null
let previewTimer = null
function hasTrackContent(d) { return (d.duration || 0) > 0 }
function stopHoverPreview() {
  if (previewStop) { previewStop(); previewStop = null }
  hoveredId.value = null
  clearTimeout(previewTimer)
}
function onCardEnter(d) {
  if (!hasTrackContent(d)) return
  hoveredId.value = d.id
  clearTimeout(previewTimer)
  previewTimer = setTimeout(stopHoverPreview, 12000)
}
function onCardLeave() {
  stopHoverPreview()
}
const SINGLE_ROBOT = [{ x: 50, y: 88, color: '#1266ff' }]
function mountHoverPreview(el) {
  if (previewStop) { previewStop(); previewStop = null }
  // 跟节目卡片同一套骨骼画法：深色底、蓝色骨骼、无地面网格，按卡片预览窗口大小缩放，不会裁掉头顶
  if (el) previewStop = startFormationSkeletonPreview(el, () => SINGLE_ROBOT, { scaleMul: 0.55, noGround: true })
}
onBeforeUnmount(stopHoverPreview)

const DURATION_BUCKETS = [
  { key: 'lt30', label: '30s以下', test: s => s < 30 },
  { key: '30-60', label: '30-60s', test: s => s >= 30 && s < 60 },
  { key: '60-120', label: '60-120s', test: s => s >= 60 && s < 120 },
  { key: '120-180', label: '120-180s', test: s => s >= 120 && s < 180 },
  { key: 'gt180', label: '180s以上', test: s => s >= 180 },
]

const filtersExpanded = ref(false)
const statusFilter = ref('全部')
const durationFilter = ref('全部')
const musicFilter = ref('全部')
// 我的包含自己创建的私有和共创内容；他人只包含可见的共创内容。
const scope = ref('mine')
const byMusic = computed(() => typeof route.query.music === 'string' ? route.query.music : '')
const byAction = computed(() => typeof route.query.action === 'string' ? route.query.action : '')
const usageAction = computed(() => {
  const action = byAction.value && findAction(byAction.value)
  const org = currentAccount.value?.org
  return action && (!org || action.org === org) ? action : null
})
watch([byMusic, byAction], ([music, action]) => {
  if (music || action) scope.value = 'all'
}, { immediate:true })
watch([byMusic, byAction], ([music, linked]) => {
  if (!music && !linked && scope.value === 'all') scope.value = 'mine'
})
function viewPrograms(dance) { router.push({ name:'program-library', query:{ dance:dance.id } }) }
function clearUsage() {
  const query = { ...route.query }
  delete query.music; delete query.action
  router.replace({ name:'dance-library', query })
}
const activeFilterCount = computed(() => [statusFilter.value, durationFilter.value, musicFilter.value].filter(v => v !== '全部').length)
// 组织隔离（前端假装）：只看得到自己组织的舞蹈；平台管理员不挂组织，能看全部组织做巡检。
const myOrgDances = computed(() => {
  const myOrg = currentAccount.value?.org
  return dances.filter(d => !myOrg || d.org === myOrg)
})
const uniqueMusics = computed(() => [...new Set(myOrgDances.value.map(d => d.music))])
// 音乐多了标签会很长：行首加一个小搜索框，只筛出名字匹配的音乐；当前选中的那首始终保留
const musicQ = ref('')
const shownMusics = computed(() => uniqueMusics.value.filter(m => !musicQ.value.trim() || m.includes(musicQ.value.trim()) || m === musicFilter.value))
const page = ref(1)
const pageSize = ref(12)
const pageSizeOptions = [6, 12, 24]

// 从工作台「待处理」点进来时带 ?status=，直接筛好
if (route.query.status) { statusFilter.value = route.query.status; filtersExpanded.value = true }
const filteredList = computed(() => myOrgDances.value.filter(d => {
  const mine = d.creator === currentAccount.value?.name
  if (!(mine || d.openEdit)) return false
  if (scope.value === 'mine' && !mine) return false
  if (scope.value === 'others' && mine) return false
  if (!matchesSearch(q.value, d.name)) return false
  if (byMusic.value && !danceMusicIds(d).includes(byMusic.value)) return false
  if (byAction.value && !danceUsesAction(d, usageAction.value)) return false
  if (!danceMatchesStatus(d, statusFilter.value)) return false
  if (musicFilter.value !== '全部' && d.music !== musicFilter.value) return false
  if (durationFilter.value !== '全部') {
    const bucket = DURATION_BUCKETS.find(b => b.key === durationFilter.value)
    if (bucket && !bucket.test(d.duration)) return false
  }
  return true
}))
// 卡片页没有表头，排序放在卡片上方的结果栏右侧：选字段 + 切升降序；默认创建时间最新在前。
const SORT_OPTIONS = [
  { key: 'time', label: '创建时间' },
  { key: 'dur', label: '时长' },
  { key: 'name', label: '名称', defaultDir: 'asc' },
]
const sortField = ref('time')
const sortDir = ref('desc')
// 卡片 / 列表两种视图共用同一套排序；列表里点表头跟排序框是同一个字段和方向
// 卡片右上状态只显示阶段（可部署 / 重定向 / 编排中），完整说明放 title；颜色只用状态色
function danceTone(d) {
  const a = danceAvailability(d)
  if (a.stage === '可部署') return a.tone === 'none' ? 'warn' : 'ok'
  return a.stage === '重定向' ? 'info' : 'warn'
}
function danceMethod(d) {
  const label = danceAvailability(d).label
  return label.includes(' · ') ? label.split(' · ')[1] : ''
}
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
    if (k === 'dur') return ((a.duration || 0) - (b.duration || 0)) * f
    return String(k === 'name' ? a.name : a.time || '').localeCompare(String(k === 'name' ? b.name : b.time || ''), 'zh-CN') * f
  })
})
const totalPages = computed(() => Math.max(1, Math.ceil(filteredList.value.length / pageSize.value)))
const list = computed(() => sortedList.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))

const statusFilterLabel = key => STATUS_FILTERS.find(f => f.key === key)?.label || key
function badgeTip(a) {
  return (a.results.length ? '可用结果：' + a.results.map(resultLabel).join('；') : a.label) + '（点击按此状态筛选）'
}
// 点徽标直接按这个状态筛选，并展开筛选区让用户看到当前条件。
function filterByBadge(a) {
  statusFilter.value = a.tone === 'multi' ? 'multi' : a.stage
  filtersExpanded.value = true
}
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
  const m = Math.floor(sec / 60), s = Math.round(sec % 60)
  return m + ':' + String(s).padStart(2, '0')
}
// 编辑权限判断、复制都挪到 danceStore.js 里做共享逻辑，这里再叠一层"有没有编排标签"的判断——
// 没有编排标签的账号（比如纯执行、纯动作、组织负责人）不管是不是创建人、是不是已开放共创，
// 编辑/复制/新建这类改动性操作一律不能点，跟动作库消费方只能"只读"的口径一致。
const isCreator = isDanceCreator
function canEdit(d) { return canEditDance(d) && canUpdateDance.value }
function duplicateDance(d) { if (canDuplicateDance.value) duplicateDanceInStore(d) }

function openDance(d) { if (canEdit(d)) router.push(`/dance/${d.id}`) }
function editDance(d) { if (canEdit(d)) router.push(`/dance/${d.id}`) }
function openCreateDance() {
  if (canCreateDance.value) router.push('/dance/new')
}

function prevPage() {
  page.value = Math.max(1, page.value - 1)
}

function nextPage() {
  page.value = Math.min(totalPages.value, page.value + 1)
}

// 删除要走防误触弹窗：点删除先弹确认，真正点了弹窗里的"删除"才会真的从列表里摘掉。
const pendingDelete = ref(null)
function askDelete(d) { if (canDeleteDance.value) pendingDelete.value = d }
function cancelDelete() { pendingDelete.value = null }
function confirmDelete() {
  if (!removeDance(pendingDelete.value.id)) { toast('无法删除舞蹈，请检查浏览器存储后重试'); return }
  pendingDelete.value = null
}

watch([scope, q, statusFilter, durationFilter, musicFilter, byMusic, byAction, pageSize, sortField, sortDir], () => {
  page.value = 1
})

watch(totalPages, (next) => {
  if (page.value > next) page.value = next
})
</script>

<template>
  <div class="asset-library-page">
    <PageHeader title="舞蹈库生成与管理">
    </PageHeader>

    <div class="layout single">
      <div class="panel">
        <div class="toolrow">
          <div class="library-browse-tools">
          <ViewToggle v-model="view" storage-key="dance" :remember="false">
            <template v-if="view === 'card'" #default><AutoPlayToggle bare v-model="autoPlay" storage-key="dance" /></template>
          </ViewToggle>
          <SortControl class="toolsort" :options="SORT_OPTIONS" v-model:field="sortField" v-model:dir="sortDir" />
          </div>
<div class="library-filter-tools">
        <div class="scope-tabs" role="group" aria-label="舞蹈范围">
          <button v-if="byMusic || byAction" type="button" :class="{ active: scope === 'all' }" @click="scope = 'all'">全部可见</button>
          <button type="button" :class="{ active: scope === 'mine' }" @click="scope = 'mine'">我的</button>
          <button type="button" :class="{ active: scope === 'others' }" @click="scope = 'others'">他人</button>
          <button type="button" :class="{ active: scope === 'all' }" @click="scope = 'all'">全部</button>
        </div>
          <input class="search" type="search" v-model="q" placeholder="搜索舞蹈名称">
          <button type="button" class="filtertoggle" :class="{ on: filtersExpanded || activeFilterCount }" @click="filtersExpanded = !filtersExpanded">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3h11l-4.2 5v4.5l-2.6 1.2V8L2.5 3Z" /></svg>
            {{ filtersExpanded ? '收起' : '筛选' }}<span class="fcount" v-if="activeFilterCount">{{ activeFilterCount }}</span>
          </button>
          <span class="filtersummary" v-if="!filtersExpanded && (statusFilter!=='全部' || durationFilter!=='全部' || musicFilter!=='全部')">
            {{ [statusFilter!=='全部' && ('状态·'+statusFilterLabel(statusFilter)), durationFilter!=='全部' && ('时长·'+(DURATION_BUCKETS.find(b=>b.key===durationFilter)?.label)), musicFilter!=='全部' && ('音乐·'+musicFilter)].filter(Boolean).join(' · ') }}
          </span>
          <span class="library-result-summary"><b>{{ filteredList.length }}</b> 支舞蹈 <span class="duration-summary" title="总时长"><b>{{ fmtTotal(filteredDuration) }}</b></span></span>
          </div>
          <button class="pill-btn primary create-btn" :disabled="!canCreateDance" :title="!canCreateDance ? '没有新增权限，不能新建' : ''" @click="openCreateDance">+ 新建舞蹈</button>
        </div>

        <div v-if="byMusic || byAction" class="material-usage-filter">
          <span>{{ byMusic ? '使用音乐 · ' + musicUsageLabel([byMusic]) : '使用动作 · ' + (usageAction?.name || '动作不可见') }}</span>
          <button type="button" class="btn small ghost" @click="clearUsage">清除关联筛选</button>
          <RouterLink v-if="byMusic" :to="{ name:'program-library', query:{ music:byMusic } }">查看使用节目</RouterLink>
        </div>
        <div class="filterbody" v-show="filtersExpanded">
          <div class="filtergroup">
            <span class="filterlabel">状态</span>
            <div class="tabs">
              <button type="button" class="tab" :class="{active: statusFilter==='全部'}" @click="statusFilter='全部'">全部</button>
              <button type="button" class="tab" v-for="f in STATUS_FILTERS" :key="f.key" :class="{active: statusFilter===f.key}" @click="statusFilter=f.key">{{ f.label }}</button>
            </div>
          </div>
          <div class="filtergroup">
            <span class="filterlabel">时长</span>
            <div class="tabs">
              <button type="button" class="tab" :class="{active: durationFilter==='全部'}" @click="durationFilter='全部'">全部</button>
              <button type="button" class="tab" v-for="b in DURATION_BUCKETS" :key="b.key" :class="{active: durationFilter===b.key}" @click="durationFilter=b.key">{{ b.label }}</button>
            </div>
          </div>
          <div class="filtergroup">
            <span class="filterlabel">音乐</span>
            <div class="tabs">
              <input class="music-q" type="search" v-model="musicQ" placeholder="搜索音乐">
              <button type="button" class="tab" :class="{active: musicFilter==='全部'}" @click="musicFilter='全部'">全部</button>
              <button type="button" class="tab" v-for="m in shownMusics" :key="m" :class="{active: musicFilter===m}" @click="musicFilter=m">{{ m }}</button>
              <span class="music-empty" v-if="musicQ.trim() && !shownMusics.length">没有匹配的音乐</span>
            </div>
          </div>
        </div>


        <div class="library-results">
        <div class="listwrap" v-if="view === 'list'">
          <table class="datatable">
            <thead>
              <tr>
                <th :class="thMark('name')" @click="thSort('name')">舞蹈名称<i class="sort-caret"></i></th>
                <th>状态</th>
                <th>音乐</th>
                <th>段 / 曲</th>
                <th :class="thMark('dur')" @click="thSort('dur')">时长<i class="sort-caret"></i></th>
                <th>创建人</th>
                <th :class="thMark('time')" @click="thSort('time')">创建时间<i class="sort-caret"></i></th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="d in list" :key="d.id" :class="{ locked: !canEdit(d) }" @click="openDance(d)">
                <td class="name"><b>{{ d.name }}</b><span class="scope-tag">{{ d.openEdit ? '共创' : '私有' }}</span></td>
                <td><button type="button" v-for="a in [danceAvailability(d)]" :key="a.label" class="status-badge plain" :class="'tone-' + a.tone" :title="badgeTip(a)" @click.stop="filterByBadge(a)">{{ a.label }}</button></td>
                <td>{{ d.music }}</td>
                <td class="num">{{ (d.segments || 1) + '段/1首' }}</td>
                <td class="num">{{ fmtDur(d.duration) }}</td>
                <td>{{ d.creator }}</td>
                <td>{{ d.time }}</td>
                <td>
                  <div class="row-ops">
                    <button type="button" class="btn small ghost" @click.stop="viewPrograms(d)">查看使用节目</button>
                    <button type="button" class="btn small ghost" :disabled="!canDuplicateDance" @click.stop="duplicateDance(d)">复制</button>
                    <button type="button" class="btn small primary" :disabled="!canEdit(d)" @click.stop="editDance(d)">编辑</button>
                    <button type="button" class="btn small ghost danger-text" :disabled="!canDeleteDance" @click.stop="askDelete(d)">删除</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="ugrid" v-else>
          <div class="ucard" style="--c:#7c3aed" :class="{ locked: !canEdit(d) }" v-for="d in list" :key="d.id" @click="openDance(d)"
            @mouseenter="onCardEnter(d)" @mouseleave="onCardLeave">
            <div class="ucover" :class="{ playing: autoPlay, focus: hoveredId === d.id }">
              <SkelPreview v-if="autoPlay || hoveredId === d.id" :robots="SINGLE_ROBOT" :scale-mul="0.55" :duration="d.duration || 8" />
              <svg v-else class="ph" viewBox="0 0 64 64" width="62" height="62" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true">
                <circle cx="26" cy="10" r="5" fill="currentColor" stroke="none" /><path d="M26 15l4 18M30 33l-10 20M30 33l12 16M27 21l-14-6M28 22l16 4M44 26l6-10" />
              </svg>
              <span class="uribbon" :class="{ shared: d.openEdit }">{{ d.openEdit ? '共创' : '私有' }}</span>
              <span class="upill status" :class="danceTone(d)" :title="danceAvailability(d).label">{{ danceAvailability(d).stage }}</span>
              <span class="upill metric">{{ fmtDur(d.duration) }}</span>
              <span class="uhint" v-if="hoveredId === d.id">人体预览</span>
            </div>
            <div class="ubody">
              <div class="utitle">
                <span class="uti">舞</span>
                <div class="uname" :title="d.name">{{ d.name }}</div>
                <CardMore :id="'d-' + d.id" :items="[
                  { label: '编辑', disabled: !canEdit(d), title: !canEdit(d) ? (!canUpdateDance ? '没有编辑权限' : '创建人未开放共创，暂时只能看') : '', onClick: () => editDance(d) },
                  { label: '查看使用节目', onClick: () => viewPrograms(d) },
                  { label: '复制', disabled: !canDuplicateDance, onClick: () => duplicateDance(d) },
                  { label: '删除', danger: true, disabled: !canDeleteDance, onClick: () => askDelete(d) },
                ]" />
              </div>
              <div class="uchips">
                <span class="key" :title="'使用音乐：' + d.music">{{ d.music }}</span>
                <span>{{ (d.segments || 1) + '段/1首' }}</span>
              </div>
              
              <div v-if="byMusic && actionsDuringMusic(d, byMusic).length" class="umeta" :title="actionsDuringMusic(d, byMusic).join('、')">
                搭配动作 · {{ actionsDuringMusic(d, byMusic).join('、') }}
              </div>
              <div class="umeta">{{ d.creator }} · {{ String(d.time).slice(5, 10) }}</div>
            </div>
          </div>
        </div>
        <div v-if="!filteredList.length" class="empty-table">没有匹配的舞蹈</div>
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
          <p class="modal-note">删除后无法恢复，已产出的编排、训练与仿真记录都会一并丢失。</p>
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
.search { width: 240px; height: 34px; box-sizing: border-box; border: 1px solid var(--border); color: var(--text); border-radius: var(--ui-radius, 4px); padding: 0 10px 0 30px; font-size: 12.5px;
  background: var(--panel) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%2394a3b8' stroke-width='1.6'%3E%3Ccircle cx='7' cy='7' r='4.5'/%3E%3Cpath d='m10.5 10.5 3 3' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat 10px center / 14px; }
.create-btn { height: 34px; }
.material-usage-filter { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; font-size:12px; color:var(--text-dim); }
.search:focus { outline: none; border-color: var(--accent); }
.toolsort { height: 34px; flex-shrink: 0; }
.countpill { background: var(--panel-2); border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); padding: 7px 12px; font-size: 11.5px; font-weight: 800; color: var(--text-dim); }
.create-btn { flex-shrink: 0; }
.create-btn:disabled { opacity: .45; cursor: not-allowed; filter: grayscale(.5); }

.filtertoggle { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel); color: var(--text-dim); font-size: 12.5px; cursor: pointer; flex-shrink: 0; }
.filtertoggle svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
.filtertoggle:hover, .filtertoggle.on { color: var(--accent); border-color: var(--accent); }
.fcount { min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: var(--ui-radius, 4px); background: var(--accent); color: #fff; font-size: 10.5px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
.filtersummary { font-size: 11px; color: var(--text-faint); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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

.card { cursor: pointer; }
.card.locked { cursor: default; }
.card .thumb { position: relative; overflow: hidden; }
.hover-preview { position: absolute; inset: 0; width: 100%; height: 100%; display: block; background: #0b1220; }
.hover-tag {
  position: absolute; left: 8px; bottom: 8px; padding: 2px 7px; border-radius: var(--ui-radius, 4px);
  background: rgba(0,0,0,.55); color: #fff; font-size: 10px; font-weight: 700; letter-spacing: .02em;
  pointer-events: none;
}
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
.card .actions { margin-top: 8px; align-items: center; }
.card .actions .btn { flex: 1; }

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
