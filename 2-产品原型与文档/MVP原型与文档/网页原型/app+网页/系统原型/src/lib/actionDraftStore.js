import { computed, reactive, watch } from 'vue'
import { currentAccount } from './authStore'
import { readActionDrafts, writeActionDraft, deleteActionDraft, archiveActionDrafts } from './actionPersistence'
import { myGenerationJobs, MAX_GENERATION_RECORDS, hideGenerationDraft, loadModelCandidate } from './motionGenerationStore'
import { generationRoute } from './actionSources'
import { createBvhItem, newActionId } from './actionWorkflow'
import { attachGenerationDemoMotion } from './actionDemoMotion'

const drafts = reactive([])
export const actionDraftsReady = readActionDrafts().then(items => { drafts.push(...items) })
actionDraftsReady.catch(() => {})
const owns = draft => draft.ownerId === currentAccount.value?.id
export const actionDraftName = draft => draft.name?.trim() || '未命名动作'
export const actionDraftGroupKey = draft => JSON.stringify([
  draft.source, draft.input?.generationActionId || draft.input?.draftId || (draft.source === 'bvh' ? actionDraftName(draft) : draft.id),
])

const draftHistory = computed(() => {
  const owned = drafts.filter(owns)
  const hiddenJobs = new Set(myGenerationJobs.value.filter(job => job.recordHidden).map(job => job.id))
  const linkedJobs = new Set(owned.map(draft => draft.jobId))
  const draftIds = new Set(owned.map(draft => draft.id))
  const visible = owned.filter(draft =>
    !draft.historyArchived && !(draft.step === 'generation' && hiddenJobs.has(draft.jobId)))
  const jobRecords = myGenerationJobs.value.filter(job =>
    !job.recordHidden && !job.draftHidden && !linkedJobs.has(job.id) &&
    (job.status === 'saved' || !draftIds.has(job.input.draftId)))
  const records = [...visible.reverse(), ...jobRecords.map(job => ({
    id: job.id, jobId: job.id, name: job.input.name, source: job.input.model, input: job.input,
    step: 'generation', demo: !job.server, updatedAt: job.createdAt,
  }))].sort((a, b) => b.updatedAt - a.updatedAt)
  const recent = [], overflow = [], counts = new Map()
  for (const draft of records) {
    const key = actionDraftGroupKey(draft)
    const count = counts.get(key) || 0
    if (count >= MAX_GENERATION_RECORDS) overflow.push(draft)
    else {
      recent.push(draft)
      counts.set(key, count + 1)
    }
  }
  return { recent, overflow }
})
export const myActionDrafts = computed(() => draftHistory.value.recent)

watch(() => draftHistory.value.overflow, overflow => {
  const archivedIds = []
  for (const draft of overflow) {
    if (draft.ownerId) {
      draft.historyArchived = true
      archivedIds.push(draft.id)
    } else hideGenerationDraft(draft.jobId)
  }
  if (archivedIds.length) {
    archiveActionDrafts(archivedIds).catch(() => { /* Reapply the cap when storage is read again. */ })
  }
}, { immediate: true })

export function findActionDraft(id) { return drafts.find(draft => draft.id === id && owns(draft)) }
export function findActionDraftForJob(job) {
  return findActionDraft(job.input.draftId) || drafts.find(draft => draft.jobId === job.id && owns(draft))
}
export async function prepareActionPublication(job, name) {
  await actionDraftsReady
  const existing = findActionDraftForJob(job)
  if (existing?.items.length) return existing
  const asset = { name: name?.trim() || job.input.name, duration: job.input.duration }
  if (job.server) {
    const result = await loadModelCandidate(job, 0)
    Object.assign(asset, {
      bvhText: result.bvhText, duration: result.duration, kind: result.skeleton, sourceName: job.modelLabel,
    })
  } else {
    await attachGenerationDemoMotion(asset, job.input, 0)
  }
  const item = createBvhItem(asset)
  return saveDraft(existing?.id, {
    name: asset.name, source: job.input.model, step: 'library', input: job.input,
    jobId: job.id, demo: !job.server, items: [item], activeId: item.id,
  })
}
export async function saveDraft(id, patch) {
  await actionDraftsReady
  if (!currentAccount.value) throw new Error('请先登录')
  const existing = id && findActionDraft(id)
  if (id && !existing) throw new Error('找不到此草稿，请返回动作库重试')
  const now = Date.now()
  const draft = {
    id: id || newActionId(), ownerId: currentAccount.value.id, org: currentAccount.value.org,
    creator: currentAccount.value.name, createdAt: existing?.updatedAt || now,
    step: 'generation', items: [], ...existing, ...patch, updatedAt: now,
  }
  await writeActionDraft(draft)
  if (existing) Object.assign(existing, draft)
  else drafts.push(draft)
  return draft
}
export async function discardDraft(id) {
  await actionDraftsReady
  const index = drafts.findIndex(item => item.id === id && owns(item))
  if (index < 0) return
  await deleteActionDraft(id)
  if (drafts[index].jobId) hideGenerationDraft(drafts[index].jobId)
  drafts.splice(index, 1)
}
export function applyCommittedDraft(id, replacement) {
  if (replacement) {
    const draft = findActionDraft(id)
    if (draft) Object.assign(draft, replacement)
    return
  }

  const index = drafts.findIndex(item => item.id === id && owns(item))
  if (index >= 0) drafts.splice(index, 1)
}
export function actionDraftRoute(draft) {
  if (draft.step === 'generation') return generationRoute(draft.source, draft.jobId ? { task: draft.jobId } : { draft: draft.id })
  return { name: 'action-library', query: { view: 'drafts', publish: draft.id } }
}
export function actionDraftStatus(draft) {
  const job = myGenerationJobs.value.find(item => item.id === draft.jobId)
  if (job?.status === 'saved') return '已入库'
  if (job?.status === 'running') return '生成中'
  if (job?.status === 'failed' || job?.status === 'cancelled') return '待生成'
  if (job?.status === 'ready' || draft.step === 'refine' || draft.step === 'library') return '待入库'
  return '待生成'
}
