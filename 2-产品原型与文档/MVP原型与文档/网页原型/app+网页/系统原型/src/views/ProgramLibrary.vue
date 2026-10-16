<script setup>
import { ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import MapZonesOverlay from '../components/MapZonesOverlay.vue'
import { currentAccount, hasPerm } from '../lib/authStore'
import { programs, isProgramCreator, canEditProgram, duplicateProgram as duplicateProgramInStore, removeProgram, createProgram } from '../lib/programStore'
import { findMap } from '../lib/mapStore'

const canCreateProgram = computed(() => hasPerm('programs:create'))
const canUpdateProgram = computed(() => hasPerm('programs:update'))
const canDuplicateProgram = computed(() => hasPerm('programs:duplicate'))
const canDeleteProgram = computed(() => hasPerm('programs:delete'))

const router = useRouter()
const filter = ref('all')
const q = ref('')
const page = ref(1)
const pageSize = ref(6)
const pageSizeOptions = [6, 12, 24]

const ownerFilter = ref('全部') // "库"是团队共享资源池，默认给"全部"，不默认"我创建的"

const filteredList = computed(() => programs
  .filter(p => {
    const myOrg = currentAccount.value?.org
    return !myOrg || p.org === myOrg
  })
  .filter(p => ownerFilter.value === '全部' || p.creator === currentAccount.value?.name)
  .filter(p => filter.value === 'all' || (filter.value === 'draft' && p.status === '草稿') || (filter.value === 'done' && p.status === '已完成'))
  .filter(p => p.name.includes(q.value)))
const totalPages = computed(() => Math.max(1, Math.ceil(filteredList.value.length / pageSize.value)))
const list = computed(() => filteredList.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))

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

watch([filter, q, pageSize], () => {
  page.value = 1
})

watch(totalPages, (next) => {
  if (page.value > next) page.value = next
})
</script>

<template>
  <div>
    <PageHeader title="节目库生成与管理">
    </PageHeader>

    <div class="layout single">
      <div class="panel">
        <div class="toolrow">
          <div class="tabs owner-tabs">
            <button type="button" class="tab" :class="{active: ownerFilter==='我创建的'}" @click="ownerFilter='我创建的'">我创建的</button>
            <button type="button" class="tab" :class="{active: ownerFilter==='全部'}" @click="ownerFilter='全部'">全部</button>
          </div>
          <div class="tabs">
            <button class="tab" :class="{active: filter==='all'}" @click="filter='all'">全部</button>
            <button class="tab" :class="{active: filter==='draft'}" @click="filter='draft'">草稿</button>
            <button class="tab" :class="{active: filter==='done'}" @click="filter='done'">已完成</button>
          </div>
          <input class="search" type="text" v-model="q" placeholder="搜索节目名称">
          <button class="pill-btn primary create-btn" :disabled="!canCreateProgram" :title="!canCreateProgram ? '没有新增权限，不能新建' : ''" @click="openCreateProgram">+ 新建节目</button>
        </div>

        <div class="cardgrid">
          <div class="card" :class="{ locked: !canEdit(p) }" v-for="p in list" :key="p.id" @click="openProgram(p)">
            <div class="thumb" :class="{ 'has-map': p.mapId }" :data-glyph="p.mapId ? '' : '节'">
              <MapZonesOverlay v-if="findMap(p.mapId)" :map="findMap(p.mapId)" :rotate="false" />
              <span class="tag badge accent">×{{ p.count }}</span>
              <button type="button" class="thumb-delete-btn" :disabled="!canDeleteProgram" :title="canDeleteProgram ? '删除' : '没有删除权限'" aria-label="删除" @click.stop="askDelete(p)">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-2 6h10l-.7 11H7.7L7 9Zm3 2v7h1.5v-7H10Zm2.5 0v7H14v-7h-1.5Z"/>
                </svg>
              </button>
            </div>
            <div class="body">
              <div class="name">{{ p.name }}</div>
              <div class="meta">{{ p.music }} · {{ p.creator }} · {{ p.time }}</div>
              <div class="meta" v-if="findMap(p.mapId)">绑定地图：{{ findMap(p.mapId).name }}</div>
              <div class="meta" v-else>无地图模式（不含进退场路径编排）</div>
              <div class="actions">
                <span class="badge" :class="{ok: p.status==='已完成', warn: p.status==='草稿'}">{{ p.status }}</span>
                <button type="button" class="btn small ghost" :disabled="!canDuplicateProgram" :title="!canDuplicateProgram ? '没有复制权限，不能复制' : ''" @click.stop="duplicateProgram(p)">复制</button>
                <button type="button" class="btn small primary" :disabled="!canEdit(p)" :title="!canEdit(p) ? (!canUpdateProgram ? '没有编辑权限，不能编辑' : '创建人未开放共创，暂时只能看') : ''" @click.stop="editProgram(p)">编辑</button>
              </div>
            </div>
          </div>
        </div>
        <div v-if="!filteredList.length" class="empty-table">没有匹配的节目</div>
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
.toolrow { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.toolrow .tabs { margin-bottom: 0; }
.search { width: 220px; margin-left: auto; background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: 9px; padding: 8px 10px; font-size: 12.5px; }
.search:focus { outline: none; border-color: var(--accent); }
.card { cursor: pointer; }
.card.locked { cursor: default; }
.card .thumb { position: relative; }
.card .thumb.has-map { overflow: hidden; }
.create-btn { flex-shrink: 0; }
.create-btn:disabled { opacity: .45; cursor: not-allowed; filter: grayscale(.5); }
.owner-tabs { margin-bottom: 0; flex-shrink: 0; }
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
.card .actions { margin-top: 8px; align-items: center; display:flex; gap:8px; }
.card .actions .btn { flex:1; }
.card .actions .badge { border-radius:999px; padding:4px 9px; font-size:11px; flex:0 0 auto; cursor:default; }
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
