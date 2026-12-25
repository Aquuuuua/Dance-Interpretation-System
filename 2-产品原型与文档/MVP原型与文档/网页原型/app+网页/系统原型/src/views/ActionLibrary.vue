<script setup>
import { computed, nextTick, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SortControl from '../components/SortControl.vue'
import ViewToggle from '../components/ViewToggle.vue'
import CardMore from '../components/CardMore.vue'
import AutoPlayToggle from '../components/AutoPlayToggle.vue'
import SkelPreview from '../components/SkelPreview.vue'
import BvhResultPreview from '../components/BvhResultPreview.vue'
import ActionAssetEditor from '../components/ActionAssetEditor.vue'
import ActionImportDialog from '../components/ActionImportDialog.vue'
import ActionSourceDialog from '../components/ActionSourceDialog.vue'
import ActionCardPlaceholder from '../components/ActionCardPlaceholder.vue'
import { ACTION_SOURCES, actionSourceKey, actionSourceLabel, generationRoute } from '../lib/actionSources'
import { actionDraftGroupKey, actionDraftName, actionDraftRoute, actionDraftStatus, actionDraftsReady, findActionDraft, myActionDrafts, saveDraft, discardDraft } from '../lib/actionDraftStore'
import { createBvhItem } from '../lib/actionWorkflow'
import { parseBvhData } from '../lib/bvhData'
import { actionClassification, matchesSearch } from '../lib/materialUsage'
import { findGenerationJob, myGenerationJobs } from '../lib/motionGenerationStore'
import { ROBOT_MODELS, updateAction, humanActions, removeAction, robotActions, actionStoreReady, findAction } from '../lib/actionStore'
import { startSkeletonPreview } from '../lib/proto'
import { currentAccount, hasPerm } from '../lib/authStore'

const router = useRouter(), route = useRoute()
const isDraftsView = computed(() => route.query.view === 'drafts')
const sourceChoice = ref(false), sourceFilter = ref(''), importingAction = ref(false)
const publicationDraft = ref(null)
const draftToDelete = ref(null), removingDraft = ref(false), revising = ref(false)
const draftHistoryKey = ref(''), draftHistoryClose = ref(null)
const draftGroups = computed(() => {
  const groups = new Map()
  for (const draft of myActionDrafts.value) {
    const name = actionDraftName(draft)
    const key = actionDraftGroupKey(draft)
    const existing = groups.get(key)
    if (existing) existing.records.push(draft)
    else {
      const item = draft.items?.find(item => item.id === draft.activeId) || draft.items?.[0]
      groups.set(key, { key, name, latest: draft, records: [draft], preview: item?.refined || item?.original })
    }
  }
  return [...groups.values()].map(group => ({ ...group, status: actionDraftStatus(group.latest) }))
})
const draftHistoryGroup = computed(() => draftGroups.value.find(group => group.key === draftHistoryKey.value))
const draftTime = (draft, field = 'updatedAt') => new Date(draft[field] || draft.updatedAt).toLocaleString('zh-CN', { hour12: false })
const draftSourceLabel = draft => ACTION_SOURCES[draft.source]?.label || '来源未记录'
function openDraftHistory(key) {
  draftHistoryKey.value = key
  nextTick(() => draftHistoryClose.value?.focus())
}
watch(() => route.query.add, value => {
  if (value !== 'action' && value !== 'bvh') return
  if (value === 'action') sourceChoice.value = true
  else importingAction.value = hasPerm('actions:create')
  const query = { ...route.query }
  delete query.add
  router.replace({ name: 'action-library', query })
}, { immediate: true })
function chooseSource(key) {
  sourceChoice.value = false
  if (key === 'bvh') importingAction.value = hasPerm('actions:create')
  else router.push(generationRoute(key))
}
function switchLibraryView(toDrafts) {
  draftHistoryKey.value = ''
  router.push({ name: 'action-library', query: toDrafts ? { view: 'drafts' } : {} })
}
async function removeDraft() {
  const draft = draftToDelete.value
  if (!draft || removingDraft.value) return
  removingDraft.value = true
  try { await discardDraft(draft.id); draftToDelete.value = null }
  catch (error) { libraryError.value = error.message }
  finally { removingDraft.value = false }
}
const canCreateAction = computed(() => hasPerm('actions:create'))
const canGenerateAction = computed(() => hasPerm('actions:generate'))
const canUpdateAction = computed(() => hasPerm('actions:update'))
const canDeleteAction = computed(() => hasPerm('actions:delete'))

const q = ref('')
const filtersExpanded = ref(false)
const bodyFilter = ref('全部')
function viewActionUsage(action) { router.push({ name:'dance-library', query:{ action:action.id } }) }
const moveFilter = ref('全部')
const previewAction = ref(null)
const editingAction = ref(null), libraryError = ref('')
watch(() => route.query.publish, async key => {
  if (route.name !== 'action-library' || typeof key !== 'string' || !key) return
  try {
    await actionDraftsReady
    if (route.name !== 'action-library' || route.query.publish !== key) return
    const draft = findActionDraft(key)
    if (!draft?.items.length) throw new Error('找不到可入库的草稿，请从「我的生成」重试')
    draftHistoryKey.value = ''
    publicationDraft.value = draft
  } catch (error) {
    if (route.query.publish === key) libraryError.value = error.message
  } finally {
    if (route.name === 'action-library' && route.query.publish === key) {
      const query = { ...route.query }
      delete query.publish
      await router.replace({ name: 'action-library', query })
    }
  }
}, { immediate: true })
const previewCanvas = ref(null)
const pendingDelete = ref(null)
const deleting = ref(false)
const importNotice = ref('')
const page = ref(1)
const pageSize = ref(10)
const pageSizeOptions = [10, 20, 50]
const MOVE_TAGS = ['有位移', '无位移']
const BODY_TAGS = ['上肢', '下肢', '全身', '头部']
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
    if (!matchesSearch(key, a.name, actionTags(a))) return false
    if (sourceFilter.value && actionSourceKey(a) !== sourceFilter.value) return false
    if (bodyFilter.value !== '全部' && !actionTags(a).includes(bodyFilter.value)) return false
    if (moveFilter.value !== '全部' && !actionTags(a).includes(moveFilter.value)) return false
    return true
  })
})
// 卡片 / 列表共用同一套排序：结果栏里选字段 + 切升降序，列表里点表头也是同一个字段和方向；默认创建时间最新在前。
const SORT_OPTIONS = [
  { key: 'time', label: '创建时间' },
  { key: 'dur', label: '时长' },
  { key: 'name', label: '名称', defaultDir: 'asc' },
]
const sortField = ref('time')
const sortDir = ref('desc')
const view = ref('card')
// 自动播放：打开后当前页卡片一起播放人体预览，关闭时只有悬停的那张播放（跟舞蹈库一致）
const autoPlay = ref(false)
const hoveredId = ref(null)
let hoverTimer = null
const SINGLE_ROBOT = [{ x: 50, y: 88, color: '#1266ff' }]
function stopHoverPreview() { hoveredId.value = null; clearTimeout(hoverTimer) }
function onCardEnter(a) {
  if (!(a.duration > 0)) return
  hoveredId.value = a.id
  clearTimeout(hoverTimer)
  hoverTimer = setTimeout(stopHoverPreview, 12000)      // 悬停 12 秒左右自动停
}
function fmtTotal(sec) {
  const v = Math.round(sec || 0)
  if (v < 60) return v + ' 秒'
  const m = Math.floor(v / 60), r = v % 60
  return m + ' 分' + (r ? ' ' + r + ' 秒' : '钟')
}
function draftDuration(draft) {
  if (!draft.items?.length) {
    const input = draft.input || findGenerationJob(draft.jobId)?.input
    return Number(input?.duration) || 0
  }
  return draft.items.reduce((total, item) => {
    try {
      const { frameTime, motionLines } = parseBvhData(item.refined || item.original)
      const start = item.start ?? 0
      const end = item.end ?? motionLines.length - 1
      return total + Math.max(0, end - start + 1) * frameTime
    } catch {
      return total
    }
  }, 0)
}

const filteredDrafts = computed(() => {
  const key = q.value.trim()
  const needsTags = bodyFilter.value !== '全部' || moveFilter.value !== '全部'
  return draftGroups.value.filter(({ name, latest }) => {
    if (key && !name.includes(key)) return false
    if (sourceFilter.value && latest.source !== sourceFilter.value) return false
    return !needsTags || latest.items?.some(({ tags = [] }) =>
      (bodyFilter.value === '全部' || tags.includes(bodyFilter.value)) &&
      (moveFilter.value === '全部' || tags.includes(moveFilter.value)))
  }).map(group => ({
    ...group,
    createdAt: group.latest.createdAt || group.latest.updatedAt,
    duration: draftDuration(group.latest),
  }))
})
const currentResults = computed(() => isDraftsView.value ? filteredDrafts.value : filteredList.value)
const filteredDuration = computed(() => currentResults.value.reduce((total, item) => total + (Number(item.duration) || 0), 0))
const activeFilterCount = computed(() => Number(bodyFilter.value !== '全部') + Number(moveFilter.value !== '全部') + Number(!!sourceFilter.value))
function thSort(key) {
  if (sortField.value === key) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else { sortField.value = key; sortDir.value = SORT_OPTIONS.find(o => o.key === key)?.defaultDir || 'desc' }
}
function thMark(key) { return sortField.value === key ? 'sortable ' + sortDir.value : 'sortable' }
const sortedList = computed(() => {
  const k = sortField.value, f = sortDir.value === 'asc' ? 1 : -1
  return [...currentResults.value].sort((a, b) => {
    if (k === 'time' && isDraftsView.value) return (a.createdAt - b.createdAt) * f
    if (k === 'dur') return ((a.duration || 0) - (b.duration || 0)) * f
    const x = k === 'name' ? a.name : a.createdAt, y = k === 'name' ? b.name : b.createdAt
    return String(x || '').localeCompare(String(y || ''), 'zh-CN') * f
  })
})
function fmtSec(v) { return v ? Number(v).toFixed(1) + 's' : '—' }
const totalPages = computed(() => Math.max(1, Math.ceil(currentResults.value.length / pageSize.value)))
const list = computed(() => sortedList.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
watch([isDraftsView, q, sourceFilter, bodyFilter, moveFilter, pageSize], () => { page.value = 1 })
watch(totalPages, count => { page.value = Math.min(page.value, count) })

async function toggleStatus(a) {
  libraryError.value = ''
  try { await updateAction(a.id, { status:a.status === '已启用' ? '已禁用' : '已启用' }) }
  catch (err) { libraryError.value = err.message }
}

function nextStatusLabel(status) {
  return status === '已启用' ? '禁用' : '启用'
}

function statusClass(status) {
  return status === '已启用' ? 'ok' : 'warn'
}

function adaptedModel(a) {
  return a.model ? ROBOT_MODELS[a.model]?.label || a.modelLabel || a.model : a.modelLabel || '未适配'
}

function actionTags(a) {
  const tags = actionClassification(a)
  return tags.length ? tags : ['未分类']
}

function previewTags(action) {
  return actionTags(action).slice(0, 3)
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

async function confirmDelete() {
  if (!pendingDelete.value || deleting.value) return
  deleting.value = true; libraryError.value = ''
  try {
    await removeAction(pendingDelete.value.id)
    if (previewAction.value?.id === pendingDelete.value.id) closePreview()
    pendingDelete.value = null
  } catch (err) { libraryError.value = err.message }
  finally { deleting.value = false }
}

function openPreview(a) {
  previewAction.value = a
  nextTick(() => {
    mountPreview(previewCanvas.value)
  })
}
async function openEdit(a) {
  if (!canUpdateAction.value) return
  closePreview(); await actionStoreReady
  editingAction.value = { ...a,...findAction(a.id) }; libraryError.value = ''
}
function mayRevise(action) {
  return canUpdateAction.value && canCreateAction.value && !!action.bvhText && !action.isUploadSource
}
async function reviseAction(action) {
  if (!mayRevise(action) || revising.value) return
  revising.value = true
  libraryError.value = ''
  try {
    const rootId = action.derivedFromId || action.id
    const revision = 1 + Math.max(1, ...allActions.value.filter(item => item.id === rootId || item.derivedFromId === rootId).map(item => item.revision || 1))
    const name = action.name.replace(/ · V\d+$/, '') + ' · V' + revision
    const source = actionSourceKey(action) || 'unknown'
    const item = createBvhItem({ ...action, name, kind: robotActions.some(candidate => candidate.id === action.id) ? 'robot' : 'human' })
    const draft = await saveDraft('', {
      name, source, step: 'library', items: [item], activeId: item.id, parentId: rootId, revision,
    })
    closePreview()
    publicationDraft.value = draft
  } catch (error) { libraryError.value = error.message }
  finally { revising.value = false }
}
function actionGenerationRecord(action) {
  if (!canGenerateAction.value) return null
  return findGenerationJob(action.generationTaskId) ||
    myGenerationJobs.value.find(job => job.savedActions?.some(saved => saved.id === action.id))
}
function openActionGeneration(action) {
  const job = actionGenerationRecord(action)
  if (!job) return
  closePreview()
  router.push(generationRoute(job.input.model, { task: job.id }))
}
function onActionSaved(a, summary) {
  editingAction.value = null
  importNotice.value = summary?.created ? `${summary.updated ? '已更新当前动作，' : ''}新增入库 ${summary.created} 个动作` : `已保存「${a.name}」的修改`
  q.value = ''; page.value = 1
}
function closeImportDialog() {
  importingAction.value = false
  publicationDraft.value = null
}
function onActionsImported(actions) {
  closeImportDialog()
  importNotice.value = '已入库 ' + actions.length + ' 个动作'
  q.value = ''; page.value = 1
  if (isDraftsView.value) switchLibraryView(false)
}

let previewStop
onDeactivated(() => { closePreview(); stopHoverPreview(); sourceChoice.value = false; closeImportDialog(); draftHistoryKey.value = '' })
onBeforeUnmount(() => { closePreview(); stopHoverPreview() })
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

</script>

<template>
  <div class="asset-library-page">
    <div class="layout single">
      <section class="panel">
        <div v-if="libraryError" class="field-error" role="alert">{{ libraryError }}</div>
        <div class="cut-notice" v-if="importNotice">{{ importNotice }}<button type="button" class="segdel" @click="importNotice = ''">×</button></div>
        <div class="toolrow">
          <div class="library-browse-tools">
            <ViewToggle v-model="view" storage-key="action" :remember="false">
              <template v-if="view === 'card'" #default><AutoPlayToggle bare v-model="autoPlay" storage-key="action" /></template>
            </ViewToggle>
            <SortControl class="toolsort" :options="SORT_OPTIONS" v-model:field="sortField" v-model:dir="sortDir" />
          </div>
          <div class="library-filter-tools">
            <div class="scope-tabs" role="group" aria-label="动作库与我的生成">
              <button type="button" :class="{ active: !isDraftsView }" :aria-pressed="!isDraftsView" @click="switchLibraryView(false)">动作库</button>
              <button type="button" :class="{ active: isDraftsView }" :aria-pressed="isDraftsView" @click="switchLibraryView(true)">我的生成</button>
            </div>
            <input class="search" type="search" v-model="q" :placeholder="isDraftsView ? '搜索草稿名称' : '搜索动作名称或标签'">
            <button type="button" class="filtertoggle" :class="{ on: filtersExpanded || activeFilterCount }" @click="filtersExpanded = !filtersExpanded">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3h11l-4.2 5v4.5l-2.6 1.2V8L2.5 3Z" /></svg>
              {{ filtersExpanded ? '收起' : '筛选' }}<span class="fcount" v-if="activeFilterCount">{{ activeFilterCount }}</span>
            </button>
            <span class="filtersummary" v-if="!filtersExpanded && activeFilterCount">
              {{ [bodyFilter!=='全部' && ('部位·'+bodyFilter), moveFilter!=='全部' && ('位移·'+moveFilter), ACTION_SOURCES[sourceFilter]?.label].filter(Boolean).join(' · ') }}
            </span>
            <span class="library-result-summary"><b>{{ currentResults.length }}</b> {{ isDraftsView ? '组草稿' : '个动作' }} <span class="duration-summary" title="总时长"><b>{{ fmtTotal(filteredDuration) }}</b></span></span>
          </div>
          <button type="button" class="pill-btn primary create-btn" :disabled="!canGenerateAction && !canCreateAction" @click="sourceChoice = true">+新增动作</button>
        </div>

        <div class="filterbody" v-show="filtersExpanded">
          <div class="filtergroup">
            <span class="filterlabel">来源</span>
            <div class="tabs">
              <button type="button" class="tab" :class="{ active: !sourceFilter }" @click="sourceFilter = ''">全部</button>
              <button v-for="(source, key) in ACTION_SOURCES" :key="key" type="button" class="tab"
                :class="{ active: sourceFilter === key }" @click="sourceFilter = key">{{ source.label }}</button>
            </div>
          </div>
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

        <section v-if="isDraftsView" class="library-results" aria-label="我的动作草稿">
          <div v-if="!currentResults.length" class="empty-table">{{ draftGroups.length ? '没有匹配的动作草稿' : '还没有动作草稿' }}</div>
          <div v-else-if="view === 'list'" class="listwrap draft-list">
            <table class="datatable">
              <thead>
                <tr>
                  <th :class="thMark('name')" @click="thSort('name')">草稿名称<i class="sort-caret"></i></th>
                  <th>来源</th>
                  <th :class="thMark('dur')" @click="thSort('dur')">时长<i class="sort-caret"></i></th>
                  <th :class="thMark('time')" @click="thSort('time')">创建时间<i class="sort-caret"></i></th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="group in list" :key="group.key">
                  <td><RouterLink :to="actionDraftRoute(group.latest)">{{ group.name }}</RouterLink></td>
                  <td>{{ draftSourceLabel(group.latest) }}</td>
                  <td class="num">{{ fmtSec(group.duration) }}</td>
                  <td>{{ draftTime(group.latest, 'createdAt') }}</td>
                  <td>
                    <span v-if="group.status === '已入库'" class="badge ok">已入库</span>
                    <template v-else>{{ group.status }}</template>
                  </td>
                  <td>
                    <button v-if="group.records.length > 1" type="button" class="draft-records-button"
                      @click="openDraftHistory(group.key)">{{ group.records.length }} 条记录</button>
                    <button v-else-if="group.latest.ownerId" type="button" class="draft-records-button"
                      @click="draftToDelete = group.latest">删除</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else class="ugrid action-drafts">
            <article v-for="group in list" :key="group.key" class="ucard action-draft-card"
              :aria-label="group.name" @mouseenter="onCardEnter({ id: group.key, duration: group.preview ? 1 : 0 })"
              @mouseleave="stopHoverPreview">
              <RouterLink class="ucover draft-card-cover" :class="{ focus: hoveredId === group.key }"
                :to="actionDraftRoute(group.latest)" :aria-label="'继续编辑 ' + group.name">
                <BvhResultPreview v-if="group.preview && (autoPlay || hoveredId === group.key)" class="action-cover-bvh" :text="group.preview" hide-transport />
                <ActionCardPlaceholder v-else />
                <span class="upill status" :class="group.status === '已入库' ? 'ok' : 'info'">{{ group.status }}</span>
              </RouterLink>
              <div class="ubody">
                <div class="utitle">
                  <span class="uti">动</span>
                  <RouterLink class="uname" :title="group.name" :to="actionDraftRoute(group.latest)">{{ group.name }}</RouterLink>
                  <CardMore v-if="group.records.length === 1 && group.latest.ownerId" :id="'draft-' + group.latest.id"
                    :items="[{ label: '删除', danger: true, onClick: () => draftToDelete = group.latest }]" />
                </div>
                <div class="uchips draft-card-tags">
                  <span class="action-source-label key">{{ draftSourceLabel(group.latest) }}</span>
                  <button v-if="group.records.length > 1" type="button" class="draft-records-button draft-records-chip"
                    :aria-label="'查看 ' + group.name + ' 的 ' + group.records.length + ' 条记录'"
                    @click="openDraftHistory(group.key)"><span>{{ group.records.length }} 条记录</span></button>
                  <span v-if="group.latest.items?.length > 1">{{ group.latest.items.length }} 个动作</span>
                </div>
                <div class="draft-card-footer umeta">
                  <time :title="draftTime(group.latest)">{{ draftTime(group.latest) }}</time>
                </div>
              </div>
            </article>
          </div>
        </section>
        <template v-else>
        <div class="library-results">
        <div class="listwrap" v-if="view === 'list'">
          <table class="datatable">
            <colgroup>
              <col style="width: 260px">
              <col style="width: 130px">
              <col style="width: 210px">
              <col style="width: 80px">
              <col style="width: 90px">
              <col style="width: 150px">
              <col style="width: 100px">
              <col style="width: 180px">
            </colgroup>
            <thead>
              <tr>
                <th :class="thMark('name')" @click="thSort('name')">动作名称<i class="sort-caret"></i></th>
                <th>适配机型</th>
                <th>标签</th>
                <th :class="thMark('dur')" @click="thSort('dur')">时长<i class="sort-caret"></i></th>
                <th>创建人</th>
                <th :class="thMark('time')" @click="thSort('time')">创建时间<i class="sort-caret"></i></th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in list" :key="a.id">
                <td>
                  <div class="name-cell">
                    <b>{{ a.name }}</b><span class="action-source-label">{{ actionSourceLabel(a) }}</span>
                  </div>
                </td>
                <td>{{ adaptedModel(a) }}</td>
                <td>
                  <div class="tag-chips">
                    <span class="chip" v-for="tag in actionTags(a)" :key="tag">{{ tag }}</span>
                  </div>
                </td>
                <td class="num">{{ fmtSec(a.duration) }}</td>
                <td>{{ a.creator }}</td>
                <td>{{ a.createdAt }}</td>
                <td><span class="badge" :class="statusClass(a.status)">{{ a.status }}</span></td>
                <td>
                  <div class="row-actions">
                    <button class="action-btn" @click="openPreview(a)">预览</button>
                    <button class="action-btn" :disabled="!canUpdateAction" :title="!canUpdateAction ? '没有修改动作权限' : '编辑动作信息'" @click="openEdit(a)">编辑</button>
                    <button class="action-btn subtle" :disabled="!canUpdateAction" :title="!canUpdateAction ? '没有修改权限，不能改' : ''" @click="toggleStatus(a)">{{ nextStatusLabel(a.status) }}</button>
                    <button class="action-btn danger" :disabled="!canDeleteAction" :title="!canDeleteAction ? '没有删除权限，不能删' : ''" @click="askDelete(a)">删除</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="!filteredList.length" class="empty-table">没有匹配的动作</div>
        </div>
        <div class="ugrid" v-else>
          <div class="ucard" style="--c:#16a34a" :class="{ off: a.status === '已禁用' }" v-for="a in list" :key="a.id" @click="openPreview(a)"
            @mouseenter="onCardEnter(a)" @mouseleave="stopHoverPreview">
            <div class="ucover" :class="{ playing: autoPlay, focus: hoveredId === a.id }">
              <BvhResultPreview v-if="(autoPlay || hoveredId === a.id) && a.bvhText" class="action-cover-bvh" :text="a.bvhText" hide-transport />
              <SkelPreview v-else-if="autoPlay || hoveredId === a.id" :robots="SINGLE_ROBOT" :scale-mul="0.55" :duration="a.duration || 8" />
              <ActionCardPlaceholder v-else />
              <span class="upill status" :class="a.status === '已启用' ? 'ok' : 'warn'">{{ a.status }}</span>
              <span class="upill metric">{{ fmtSec(a.duration) }}</span>
              <span class="uhint" v-if="hoveredId === a.id">人体预览</span>
            </div>
            <div class="ubody">
              <div class="utitle">
                <span class="uti">动</span>
                <div class="uname" :title="a.name">{{ a.name }}</div>
                <CardMore :id="'a-' + a.id" :items="[
                  { label: '预览', onClick: () => openPreview(a) },
                  { label: '查看使用舞蹈', onClick: () => viewActionUsage(a) },
                  ...(actionGenerationRecord(a) ? [{ label: '查看生成记录', onClick: () => openActionGeneration(a) }] : []),
                  { label: '编辑信息', disabled: !canUpdateAction, title: !canUpdateAction ? '没有修改动作权限' : '编辑动作信息', onClick: () => openEdit(a) },
                  { label: '另存为新版本', disabled: !mayRevise(a), onClick: () => reviseAction(a) },
                  { label: nextStatusLabel(a.status), disabled: !canUpdateAction, title: !canUpdateAction ? '没有修改权限，不能改' : '', onClick: () => toggleStatus(a) },
                  { label: '删除', danger: true, disabled: !canDeleteAction, title: !canDeleteAction ? '没有删除权限，不能删' : '', onClick: () => askDelete(a) },
                ]" />
              </div>
              <div class="uchips">
                <span class="action-source-label key">{{ actionSourceLabel(a) }}</span>
                <span v-for="tag in previewTags(a)" :key="tag" :title="tagText(a)">{{ tag }}</span>
              </div>
              <div class="umeta action-card-footer"><span>{{ a.creator }} · {{ String(a.createdAt).slice(5, 10) }}</span></div>
            </div>
          </div>
          <div v-if="!filteredList.length" class="empty-table" style="grid-column: 1 / -1">没有匹配的动作</div>
        </div>
        </div>
        </template>
        <div v-if="!isDraftsView || currentResults.length" class="pagination-bar">
          <span>共 {{ currentResults.length }} 条</span>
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

    <ActionSourceDialog v-if="sourceChoice" :can-generate="canGenerateAction" :can-import="canCreateAction" @close="sourceChoice = false" @choose="chooseSource" />
    <ActionImportDialog v-if="importingAction || publicationDraft" :key="publicationDraft?.id || 'bvh'"
      :draft="publicationDraft" @close="closeImportDialog" @saved="onActionsImported" />
    <div v-if="draftHistoryGroup && !draftToDelete" class="modal-mask" @click.self="draftHistoryKey = ''">
      <section class="modal-panel draft-history-panel" role="dialog" aria-modal="true"
        :aria-label="draftHistoryGroup.name + '的生成记录'" @keydown.esc.stop="draftHistoryKey = ''">
        <header class="modal-head">
          <div class="modal-title">{{ draftHistoryGroup.name }}</div>
          <button ref="draftHistoryClose" type="button" class="modal-close" aria-label="关闭生成记录" @click="draftHistoryKey = ''">×</button>
        </header>
        <ul class="modal-body draft-history-list">
          <li v-for="draft in draftHistoryGroup.records" :key="draft.id">
            <RouterLink :to="actionDraftRoute(draft)" @click="draftHistoryKey = ''">
              <strong>
                {{ draftSourceLabel(draft) }}
                <span v-if="actionDraftStatus(draft) === '已入库'" class="badge ok draft-published-hint">已入库</span>
                <template v-else> · {{ actionDraftStatus(draft) }}</template>
              </strong>
              <time>{{ draftTime(draft) }}</time>
            </RouterLink>
            <button v-if="draft.ownerId" type="button" class="btn small" @click="draftToDelete = draft">删除</button>
          </li>
        </ul>
      </section>
    </div>
    <div v-if="draftToDelete" class="modal-mask" @click.self="!removingDraft && (draftToDelete = null)">
      <div class="modal-panel" role="dialog" aria-modal="true" aria-label="删除草稿">
        <div class="modal-head"><div class="modal-title">删除「{{ draftToDelete.name }}」的草稿？</div></div>
        <div v-if="draftHistoryGroup" class="modal-body draft-delete-meta">{{ draftSourceLabel(draftToDelete) }} · {{ draftTime(draftToDelete) }}</div>
        <div class="modal-actions">
          <button type="button" class="btn" :disabled="removingDraft" @click="draftToDelete = null">取消</button>
          <button type="button" class="btn primary" :disabled="removingDraft" @click="removeDraft">删除</button>
        </div>
      </div>
    </div>

    <ActionAssetEditor v-if="editingAction" :action="editingAction" @close="editingAction = null" @saved="onActionSaved" />

    <div class="modal-mask" v-if="previewAction" @click.self="closePreview">
      <div class="modal-panel preview-modal">
        <div class="modal-head">
          <div>
            <div class="modal-title">{{ previewAction.name }}</div>
            <div class="modal-subtitle">{{ adaptedModel(previewAction) }} · {{ actionSourceLabel(previewAction) }} · {{ tagText(previewAction) || '未分类' }}</div>
          </div>
          <button class="modal-close" @click="closePreview">×</button>
        </div>
        <div class="modal-body preview-body">
          <BvhResultPreview v-if="previewAction.bvhText" :text="previewAction.bvhText" />
          <template v-else><canvas ref="previewCanvas"></canvas><span class="preview-demo-label">骨骼示意 · 此动作暂无原始骨骼文件</span></template>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn" @click="closePreview">关闭</button>
          <button v-if="actionGenerationRecord(previewAction)" type="button" class="btn" @click="openActionGeneration(previewAction)">查看生成记录</button>
          <button v-if="!previewAction.isUploadSource && canUpdateAction" type="button" class="btn" @click="openEdit(previewAction)">编辑信息</button>
          <button v-if="mayRevise(previewAction)" type="button" class="btn primary" :disabled="revising" @click="reviseAction(previewAction)">另存为新版本</button>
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
          <p v-if="libraryError" class="field-error" role="alert">{{ libraryError }}</p><button class="btn danger" :disabled="deleting" @click="confirmDelete">{{ deleting ? '删除中…' : '删除' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.draft-published-hint { margin-inline-start:6px; }
.draft-list table.datatable { min-width: 660px; }
.draft-list a { color: var(--accent); text-decoration: none; }
.draft-list a:hover { text-decoration: underline; }
.action-draft-card { cursor:default; }
.action-draft-card a { text-decoration:none; }
.action-draft-card .uname:hover { color:var(--accent); }
.draft-card-tags { align-items:center; }
.draft-card-tags .draft-records-chip { display:inline-flex; padding:0; white-space:nowrap; }
.draft-card-footer { display:flex; align-items:center; justify-content:space-between; gap:6px; }
.draft-card-footer time { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.draft-records-button { flex:none; padding:2px 0; border:0; background:transparent; color:var(--accent); font:inherit; cursor:pointer; }
.draft-records-button:hover { text-decoration:underline; }
.draft-history-panel { width:520px; }
.draft-history-list { display:grid; margin:0; padding:6px 14px; list-style:none; }
.draft-history-list li { display:flex; align-items:center; gap:10px; }
.draft-history-list li + li { border-top:1px solid var(--border-soft); }
.draft-history-list a { display:grid; flex:1; gap:3px; min-width:0; padding:9px 4px; color:var(--text); text-decoration:none; }
.draft-history-list a:hover { color:var(--accent); }
.draft-history-list time,.draft-delete-meta { color:var(--text-dim); font-size:11px; }
.draft-history-list .btn { flex:none; width:auto; }
.action-source-label { color:var(--text-dim); font-size:11px; }
.uchips .action-source-label { --c: #16a34a; }
.toolrow { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.scope-tabs button { border: 0; background: transparent; color: var(--text-dim); cursor: pointer; }
.toolsort { height: 34px; flex-shrink: 0; }
.create-btn { height: 34px; flex-shrink: 0; }
.motion-generate-btn { background:linear-gradient(110deg,#f3ebfc,#fceef8); border-color:#ecd5f5; color:var(--purple); }
.motion-generate-btn:hover:not(:disabled) { background:#f0e2fc; border-color:#d9b4ef; color:#6d28d9; }
.motion-generate-btn:focus-visible { outline:2px solid var(--purple); outline-offset:2px; }
:global(body.theme-dark) .motion-generate-btn { background:#2e223c; border-color:#71528c; color:#d8b8ff; }
:global(body.theme-dark) .motion-generate-btn:hover:not(:disabled) { background:#3d2c50; border-color:#a578cc; }
.action-create-buttons { display:flex; align-items:center; gap:8px; flex-shrink:0; }
.create-btn:disabled { opacity: .45; cursor: not-allowed; filter: grayscale(.5); }
.listwrap { overflow-x: auto; border: 1px solid var(--border-soft); border-radius: var(--ui-radius, 4px); }
.listwrap table.datatable { min-width: 980px; }
.listwrap th, .listwrap td { white-space: nowrap; }
th.sortable { cursor: pointer; user-select: none; }
th.sortable:hover { color: var(--accent); }
.sort-caret { display: inline-flex; flex-direction: column; gap: 2px; margin-left: 5px; vertical-align: middle; }
.sort-caret::before, .sort-caret::after { content: ''; border: 4px solid transparent; opacity: .35; }
.sort-caret::before { border-bottom-color: currentColor; border-top-width: 0; }
.sort-caret::after { border-top-color: currentColor; border-bottom-width: 0; }
th.asc .sort-caret::before { opacity: 1; border-bottom-color: var(--accent); }
th.desc .sort-caret::after { opacity: 1; border-top-color: var(--accent); }
td.num { font-variant-numeric: tabular-nums; }
.trim-body > * { flex-shrink: 0; }
.energy { position: relative; height: 54px; border-radius: var(--ui-radius, 4px); background: #0b1220; overflow: hidden; margin-bottom: 10px; }
.energy svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.energy .cap { position: absolute; left: 8px; top: 4px; font-size: 11px; color: rgba(255,255,255,.55); pointer-events: none; }
.autobar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 12.5px; color: var(--text-dim); }
.autobar input[type=range] { width: 110px; }
.autobar .automsg { color: var(--text-faint); font-size: 12px; }
.seglane i.done { background: #94a3b8 !important; opacity: .5; cursor: default; }
.cut-notice { font-size: 12.5px; color: var(--ok); font-weight: 700; padding: 8px 16px; }
.cutsummary { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: var(--ui-radius, 4px); background: rgba(18,102,255,.06); font-size: 13px; color: var(--text-dim); }
.batch-settings { border-top: 1px solid var(--border, #e3e8f0); padding-top: 12px; display: flex; flex-direction: column; gap: 10px; }

.trim-modal .progress-hero { margin-bottom: 4px; }
.seglist-head { font-size: 13px; font-weight: 700; color: var(--text); margin-top: 2px; }
.seg-empty { padding: 12px; border: 1px dashed var(--border, #d9dee8); border-radius: var(--ui-radius, 4px); text-align: center; font-size: 12.5px; color: var(--text-faint); }
.seglist-head small { font-weight: 400; color: var(--ui-hint-color, #faad14); font-size:var(--ui-hint-size, 10px); line-height:1.6; }
.segplay { border: 1px solid var(--accent); color: var(--accent); background: #fff; border-radius: var(--ui-radius, 4px); font-size: 12px; padding: 2px 8px; cursor: pointer; white-space: nowrap; }
.segplay:hover { background: rgba(18,102,255,.08); }
.filtertoggle { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel); color: var(--text-dim); font-size: 12.5px; cursor: pointer; flex-shrink: 0; }
.filtertoggle svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
.filtertoggle:hover, .filtertoggle.on { color: var(--accent); border-color: var(--accent); }
.fcount { min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: var(--ui-radius, 4px); background: var(--accent); color: #fff; font-size: 10.5px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
.filtersummary { font-size: 11px; color: var(--text-faint); flex: 0 1 auto; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.filterbody { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; padding: 10px 12px; background: var(--panel-2); border: 1px solid var(--border-soft); border-radius: var(--ui-radius, 4px); }
.filtergroup { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.filterlabel { font-size: 11px; font-weight: 700; color: var(--text-faint); width: 28px; flex-shrink: 0; }
.filtergroup .tabs { margin-bottom: 0; flex: 1; }
.filtergroup .tab { padding: 5px 11px; font-size: 11.5px; }
.search { width: 240px; height: 34px; box-sizing: border-box; border: 1px solid var(--border); color: var(--text); border-radius: var(--ui-radius, 4px); padding: 0 10px 0 30px; font-size: 12.5px;
  background: var(--panel) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%2394a3b8' stroke-width='1.6'%3E%3Ccircle cx='7' cy='7' r='4.5'/%3E%3Cpath d='m10.5 10.5 3 3' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat 10px center / 14px; }
.search:focus { outline: none; border-color: var(--accent); }
table.datatable { min-width: 1120px; table-layout: fixed; }
table.datatable th, table.datatable td { white-space: nowrap; }
.name-cell { display: flex; align-items: center; color: var(--text); min-width: 220px; }
.name-cell b { display:block; font-size:13px; font-weight:760; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.tag-chips { display:flex; align-items:center; gap:5px; flex-wrap:wrap; max-width:200px; }
.chip {
  display:inline-flex; align-items:center; max-width: 96px; min-height:24px; padding:0 8px; border-radius:var(--ui-radius, 4px);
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
.checks { display:flex; gap:14px; flex-wrap:wrap; padding:9px 10px; border:1px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel-2); }
.checks label { margin:0; color:var(--text-dim); font-size:13px; display:flex; align-items:center; gap:6px; }
.style-tags-hint { margin-left:6px; color:var(--ui-hint-color, #faad14); font-size:var(--ui-hint-size, 10px); font-weight:400; }
.style-tag-options { display:flex; align-items:center; flex-wrap:wrap; gap:4px 6px; }
.style-tag-options button { padding:6px 9px; border:1px solid transparent; border-radius:4px; background:transparent; color:var(--text); font:inherit; font-size:12px; cursor:pointer; }
.style-tag-options button:hover { background:var(--panel-2); border-color:var(--border); }
.style-tag-options button.selected { color:var(--accent); border-color:var(--accent); background:var(--accent-soft); }
.style-tag-options .style-tag-add { min-height:32px; border:1px dashed var(--border); color:var(--accent); }
.style-tag-editor { display:inline-flex; align-items:center; flex-wrap:wrap; gap:6px; }
.style-tag-editor input[type=text] { width:160px; min-height:32px; height:32px; border-radius:var(--ui-radius,4px); padding:5px 9px; font-size:13px; }
.style-tag-editor input::placeholder { color:var(--ui-hint-color,#faad14); font-size:var(--ui-hint-size, 10px); }
.style-tag-options .style-tag-confirm { min-height:32px; border-color:var(--accent); color:var(--accent); background:var(--accent-soft); }
.style-tag-feedback { display:block; margin-top:6px; color:var(--ui-hint-color,#faad14); font-size:var(--ui-hint-size, 10px); font-weight:400; }
.modal-panel.wide.result-review-panel { width:960px; max-width:calc(100vw - 40px); }
.upload-drop { gap:6px; text-align:center; }
.upload-drop b, .upload-drop span { display:block; width:100%; }
.upload-drop span { color:var(--ui-hint-color, #faad14); font-size:var(--ui-hint-size, 10px); line-height:1.6; }
.field-error { margin-top:7px; color:var(--danger); font-size:12px; }
.local-save-notice { margin-top:7px; color:var(--accent); font-size:12px; }
.modal-actions .local-save { margin-right:auto; }
.pagination-bar {
  min-height: 54px; padding: 10px 16px 14px; border-top: 1px solid var(--border-soft);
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
.modal-subtitle { margin-top:4px; font-size:12px; color:var(--text-faint); font-weight:600; }
.preview-modal { width: 760px; }
.preview-body { position:relative; display:flex; flex-direction:column; padding:0; height:420px; background:var(--panel-2); flex:none; }
.preview-body :deep(.bvh-result-preview) { flex:1; min-height:0; }
.preview-demo-label { position:absolute; bottom:12px; left:12px; color:#cbd5e1; font-size:11px; }
.action-card-footer { display:flex; align-items:center; justify-content:space-between; gap:8px; }.action-card-footer .action-btn { font-size:11px; padding:2px 7px; }
.action-cover-bvh { position:absolute; inset:0; height:100%; pointer-events:none; }.action-cover-bvh :deep(.result-stage) { min-height:0; }
.preview-body canvas { width:100%; height:100%; display:block; }
.progress-modal { width: 620px; }
.progress-modal .modal-head { background: linear-gradient(180deg, #fff, #f8fbff); }

.danger-note { margin:0; color:var(--ui-hint-color, #faad14); font-size:var(--ui-hint-size, 10px); line-height:1.6; }
.trim-reopen-btn { margin-top: 8px; width: auto; }
.trim-modal { width: 840px; }
.trim-body { display: flex; flex-direction: column; gap: 14px; padding: 18px 20px; }
.trim-canvas-wrap { position: relative; }
.trim-canvas { width: 100%; height: 320px; border-radius: var(--ui-radius, 4px); background: #0b1220; display: block; }
.trim-meta-overlay {
  position: absolute; top: 12px; left: 12px; padding: 5px 11px; border-radius: var(--ui-radius, 4px);
  background: rgba(11,18,32,.6); backdrop-filter: blur(4px); pointer-events: none;
}
.trim-meta-total { font-size: 11px; font-weight: 500; color: rgba(255,255,255,.62); font-variant-numeric: tabular-nums; }
.trim-meta-selected { font-size: 12.5px; font-weight: 700; color: #fff; font-variant-numeric: tabular-nums; }
/* 时间轴卡片：选区条 + 滑块 + 片段条 + 播放控制，放在同一张浅灰卡片里 */
.scrubwrap { position: relative; padding: 14px 16px 14px; border: 1px solid var(--border-soft, #e8ecf2); border-radius: var(--ui-radius, 4px); background: #f7f9fc; display: flex; flex-direction: column; gap: 14px; }
.track { position: relative; padding-top: 20px; }
.rangehint { position: absolute; top: 0; left: 0; right: 0; height: 14px; }
/* 选区条：浅蓝底 + 两端实心括号把手（把手外沿 = 起/终点帧），中间可整体拖动 */
.rangehint .band { position: absolute; top: 0; bottom: 0; background: rgba(18,102,255,.14); border-radius: var(--ui-radius, 4px); cursor: grab; pointer-events: auto; }
.rangehint .band:active { cursor: grabbing; background: rgba(18,102,255,.22); }
.band-handle { position: absolute; top: 0; bottom: 0; width: 7px; background: var(--accent); cursor: ew-resize; z-index: 1; transition: background .12s; }
.band-handle.left { left: 0; border-radius: var(--ui-radius, 4px) 0 0 var(--ui-radius, 4px); }
.band-handle.right { right: 0; border-radius: 0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0; }
.band-handle::before { content: ''; position: absolute; left: -5px; right: -5px; top: -4px; bottom: -4px; } /* 扩大热区 */
.band-handle::after { content: ''; position: absolute; left: 50%; top: 50%; width: 1.5px; height: 6px; transform: translate(-50%, -50%); border-radius: var(--ui-radius, 4px); background: rgba(255,255,255,.85); }
.band-handle:hover, .band-handle:active { background: #0b55d9; }
/* 滑轨：原生 range 只负责交互，滑块透明；播放头和选区高亮由下面的 .trackfx 自绘，坐标与选区条一致 */
.scrubwrap input[type=range] { -webkit-appearance: none; appearance: none; display: block; width: 100%; height: 22px; margin: 0; background: transparent; cursor: pointer; }
.scrubwrap input[type=range]::-webkit-slider-runnable-track { height: 4px; border-radius: var(--ui-radius, 4px); background: #dbe2ec; }
.scrubwrap input[type=range]::-moz-range-track { height: 4px; border-radius: var(--ui-radius, 4px); background: #dbe2ec; }
.scrubwrap input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 2px; height: 22px; margin-top: -9px; border: 0; background: transparent; box-shadow: none; }
.scrubwrap input[type=range]::-moz-range-thumb { width: 2px; height: 22px; border: 0; background: transparent; box-shadow: none; }
.trackfx { position: absolute; top: 20px; left: 0; right: 0; height: 22px; pointer-events: none; }
.trackfx-sel { position: absolute; top: 9px; height: 4px; border-radius: var(--ui-radius, 4px); background: var(--accent); opacity: .85; }
/* 播放头：纯红色，2px 细线从选区条顶部落到滑轨，滑轨中心一颗红色圆点标出当前帧 */
.playhead { position: absolute; top: -21px; bottom: 0; width: 0; z-index: 2; background: none; box-shadow: none; }
.playhead::before { content: ''; position: absolute; left: -1px; top: 0; height: 32px; width: 2px; border-radius: var(--ui-radius, 4px); background: #ef4444; box-shadow: 0 0 0 1.5px #fff; }
.playhead::after { content: ''; position: absolute; left: -5px; top: 26px; width: 10px; height: 10px; border-radius: 50%; background: #ef4444; box-shadow: 0 0 0 2px #fff, 0 1px 4px rgba(15,23,42,.3); }.transport { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--border-soft, #e8ecf2); }
.seg-group { display: inline-flex; border: 1px solid var(--border, #d9dee8); border-radius: var(--ui-radius, 4px); overflow: hidden; background: #fff; box-shadow: 0 1px 0 rgba(15,23,42,.03); }
.seg-group .btn { height: 30px; padding: 0 12px; border: 0; border-radius: 0; background: transparent; color: var(--text-dim); font-weight: 600; }
.seg-group .btn + .btn { border-left: 1px solid var(--border, #d9dee8); }
.seg-group .btn:hover { background: var(--panel-2, #f5f7fa); color: var(--text); }
.seg-group .btn.on { background: rgba(18,102,255,.1); color: var(--accent); }
.transport .markrow-add { height:32px; }
.seg-group .btn.w-play { min-width:78px; }
.seg-group .btn.w-sel { min-width:112px; }
.timelbl { font-size:12px; color:var(--text-faint); font-variant-numeric:tabular-nums; min-width:96px; }
.markrow { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.markrow-add { margin-left:auto; }

.keyhint { font-size:var(--ui-hint-size, 10px); color: var(--ui-hint-color, #faad14); margin-right: auto; align-self: center; display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.keyhint kbd { display: inline-block; min-width: 18px; padding: 1px 5px; margin-left: 6px; border: 1px solid var(--border, #d9dee8); border-bottom-width: 2px; border-radius: var(--ui-radius, 4px); background: #fff; color: var(--text-dim); font: 600 10.5px/1.4 inherit; text-align: center; }
.keyhint kbd + kbd { margin-left: 0; }
.seglane { position: relative; height: 8px; margin-top: 6px; background: #e8edf4; border-radius: var(--ui-radius, 4px); }
.seglane i { position: absolute; top: 0; bottom: 0; border-radius: var(--ui-radius, 4px); opacity: .55; cursor: pointer; }
.seglane i.on { opacity: 1; box-shadow: 0 0 0 2px rgba(18,102,255,.35); }
.seglist { max-height: 148px; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
.segrow { display: flex; align-items: center; gap: 10px; padding: 6px 10px; border: 1px solid var(--border-soft, #e3e8f0); border-radius: var(--ui-radius, 4px); background: #fff; cursor: pointer; transition: border-color .12s, background .12s; }
.segrow:hover { border-color: #c9d3e0; }
.segrow.on { border-color: var(--accent); background: rgba(18,102,255,.06); }
.segdot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
.segname { flex: 1; min-width: 0; height: 26px; border: 1px solid transparent; background: transparent; border-radius: var(--ui-radius, 4px); padding: 0 6px; font-size: 13px; color: var(--text); }
.segname:focus { border-color: var(--accent); background: #fff; outline: none; }
.segmeta { font-size: 12px; color: var(--text-faint); font-variant-numeric: tabular-nums; white-space: nowrap; }
.segdel { border: 0; background: transparent; font-size: 18px; line-height: 1; color: var(--text-faint); cursor: pointer; padding: 0 4px; }
.segdel:hover { color: #dc2626; }
@media (max-width: 720px) {
  .trim-modal { width: 100%; }
  .trim-canvas { height: 260px; }
  .search { width:100%; max-width:none; }
  .progress-hero { grid-template-columns:1fr; }
  .preview-body { height:320px; }
}
</style>
