<script setup>
import { danceAvailability, danceMatchesStatus, resultLabel, STATUS_FILTERS } from '../lib/executionStore'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { currentAccount, hasPerm } from '../lib/authStore'
import { dances, isDanceCreator, canEditDance, duplicateDance as duplicateDanceInStore, removeDance } from '../lib/danceStore'
import { startSkeletonPreview } from '../lib/proto'

const canCreateDance = computed(() => hasPerm('dance:create'))
const canUpdateDance = computed(() => hasPerm('dance:update'))
const canDuplicateDance = computed(() => hasPerm('dance:duplicate'))
const canDeleteDance = computed(() => hasPerm('dance:delete'))

const router = useRouter()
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
function mountHoverPreview(el) {
  if (previewStop) { previewStop(); previewStop = null }
  if (el) previewStop = startSkeletonPreview(el, { color: '#1266ff' })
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
const ownerFilter = ref('全部') // "库"是团队共享资源池，默认给"全部"，不默认"我创建的"
// 组织隔离（前端假装）：只看得到自己组织的舞蹈；平台管理员不挂组织，能看全部组织做巡检。
const myOrgDances = computed(() => {
  const myOrg = currentAccount.value?.org
  return dances.filter(d => !myOrg || d.org === myOrg)
})
const uniqueMusics = computed(() => [...new Set(myOrgDances.value.map(d => d.music))])
const page = ref(1)
const pageSize = ref(6)
const pageSizeOptions = [6, 12, 24]

const filteredList = computed(() => myOrgDances.value.filter(d => {
  if (ownerFilter.value === '我创建的' && d.creator !== currentAccount.value?.name) return false
  if (q.value && !d.name.includes(q.value)) return false
  if (!danceMatchesStatus(d, statusFilter.value)) return false
  if (musicFilter.value !== '全部' && d.music !== musicFilter.value) return false
  if (durationFilter.value !== '全部') {
    const bucket = DURATION_BUCKETS.find(b => b.key === durationFilter.value)
    if (bucket && !bucket.test(d.duration)) return false
  }
  return true
}))
const totalPages = computed(() => Math.max(1, Math.ceil(filteredList.value.length / pageSize.value)))
const list = computed(() => filteredList.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))

const statusFilterLabel = key => STATUS_FILTERS.find(f => f.key === key)?.label || key
function badgeTip(a) {
  return (a.results.length ? '可用结果：' + a.results.map(resultLabel).join('；') : a.label) + '（点击按此状态筛选）'
}
// 点徽标直接按这个状态筛选，并展开筛选区让用户看到当前条件。
function filterByBadge(a) {
  statusFilter.value = a.tone === 'multi' ? 'multi' : a.stage
  filtersExpanded.value = true
}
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
  removeDance(pendingDelete.value.id)
  pendingDelete.value = null
}

watch([q, statusFilter, durationFilter, musicFilter, pageSize], () => {
  page.value = 1
})

watch(totalPages, (next) => {
  if (page.value > next) page.value = next
})
</script>

<template>
  <div>
    <PageHeader title="舞蹈库生成与管理">
    </PageHeader>

    <div class="layout single">
      <div class="panel">
        <div class="toolrow">
          <input class="search" type="text" v-model="q" placeholder="搜索舞蹈名称">
          <div class="tabs owner-tabs">
            <button type="button" class="tab" :class="{active: ownerFilter==='我创建的'}" @click="ownerFilter='我创建的'">我创建的</button>
            <button type="button" class="tab" :class="{active: ownerFilter==='全部'}" @click="ownerFilter='全部'">全部</button>
          </div>
          <button type="button" class="btn small ghost filtertoggle" @click="filtersExpanded = !filtersExpanded">
            筛选{{ filtersExpanded ? ' ▲' : ' ▼' }}
          </button>
          <span class="filtersummary" v-if="!filtersExpanded && (statusFilter!=='全部' || durationFilter!=='全部' || musicFilter!=='全部')">
            {{ [statusFilter!=='全部' && ('状态·'+statusFilterLabel(statusFilter)), durationFilter!=='全部' && ('时长·'+(DURATION_BUCKETS.find(b=>b.key===durationFilter)?.label)), musicFilter!=='全部' && ('歌曲·'+musicFilter)].filter(Boolean).join(' · ') }}
          </span>
          <span class="countpill">{{ filteredList.length }} 支舞蹈</span>
          <button class="pill-btn primary create-btn" :disabled="!canCreateDance" :title="!canCreateDance ? '没有新增权限，不能新建' : ''" @click="openCreateDance">+ 新建舞蹈</button>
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
            <span class="filterlabel">歌曲</span>
            <div class="tabs">
              <button type="button" class="tab" :class="{active: musicFilter==='全部'}" @click="musicFilter='全部'">全部</button>
              <button type="button" class="tab" v-for="m in uniqueMusics" :key="m" :class="{active: musicFilter===m}" @click="musicFilter=m">{{ m }}</button>
            </div>
          </div>
        </div>

        <div class="cardgrid">
          <div class="card" :class="{ locked: !canEdit(d) }" v-for="d in list" :key="d.id" @click="openDance(d)"
            @mouseenter="onCardEnter(d)" @mouseleave="onCardLeave">
            <div class="thumb" :data-glyph="hoveredId === d.id ? '' : '舞'">
              <canvas v-if="hoveredId === d.id" class="hover-preview" :ref="mountHoverPreview"></canvas>
              <span class="hover-tag" v-if="hoveredId === d.id">人体预览</span>
              <button type="button" class="thumb-delete-btn" :disabled="!canDeleteDance" :title="canDeleteDance ? '删除' : '没有删除权限'" aria-label="删除" @click.stop="askDelete(d)">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-2 6h10l-.7 11H7.7L7 9Zm3 2v7h1.5v-7H10Zm2.5 0v7H14v-7h-1.5Z"/>
                </svg>
              </button>
            </div>
            <div class="body">
              <div class="name">{{ d.name }}</div>
              <button type="button" v-for="a in [danceAvailability(d)]" :key="a.label" class="status-badge plain" :class="'tone-' + a.tone" :title="badgeTip(a)" @click.stop="filterByBadge(a)">{{ a.label }}</button>
              <div class="meta">{{ d.music }} · {{ fmtDur(d.duration) }} · 创建人 {{ d.creator }}</div>
              <div class="actions">
                <button type="button" class="btn small ghost" :disabled="!canDuplicateDance" :title="!canDuplicateDance ? '没有复制权限，不能复制' : ''" @click.stop="duplicateDance(d)">复制</button>
                <button type="button" class="btn small primary" :disabled="!canEdit(d)" :title="!canEdit(d) ? (!canUpdateDance ? '没有编辑权限，不能编辑' : '创建人未开放共创，暂时只能看') : ''" @click.stop="editDance(d)">编辑</button>
              </div>
            </div>
          </div>
        </div>
        <div v-if="!filteredList.length" class="empty-table">没有匹配的舞蹈</div>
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
.toolrow { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.search { min-width: 200px; background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: 9px; padding: 8px 10px; font-size: 12.5px; }
.search:focus { outline: none; border-color: var(--accent); }
.countpill { margin-left: auto; background: var(--panel-2); border: 1px solid var(--border); border-radius: 999px; padding: 7px 12px; font-size: 11.5px; font-weight: 800; color: var(--text-dim); }
.create-btn { flex-shrink: 0; }
.create-btn:disabled { opacity: .45; cursor: not-allowed; filter: grayscale(.5); }
.owner-tabs { margin-bottom: 0; flex-shrink: 0; }

.filtertoggle { padding: 6px 12px; width: auto; flex-shrink: 0; }
.filtersummary { font-size: 11px; color: var(--text-faint); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.filterbody { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; padding: 10px 12px; background: var(--panel-2); border: 1px solid var(--border-soft); border-radius: 8px; }
.filtergroup { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.filterlabel { font-size: 11px; font-weight: 700; color: var(--text-faint); width: 34px; flex-shrink: 0; }
.filtergroup .tabs { margin-bottom: 0; flex: 1; }
.filtergroup .tab { padding: 5px 11px; font-size: 11.5px; }

.card { cursor: pointer; }
.card.locked { cursor: default; }
.card .thumb { position: relative; overflow: hidden; }
.hover-preview { position: absolute; inset: 0; width: 100%; height: 100%; display: block; background: #0b1220; }
.hover-tag {
  position: absolute; left: 8px; bottom: 8px; padding: 2px 7px; border-radius: 999px;
  background: rgba(0,0,0,.55); color: #fff; font-size: 10px; font-weight: 700; letter-spacing: .02em;
  pointer-events: none;
}
.thumb-delete-btn {
  position: absolute; top: 8px; right: 8px; width: 24px; height: 24px; border-radius: 6px;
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

.modal-panel { width: 420px; }
.modal-note { font-size: 12px; color: var(--text-faint); line-height: 1.6; margin: 0 0 16px; }
</style>
