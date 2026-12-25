import { computed, reactive } from 'vue'
import { currentAccount } from './authStore'
import { notices } from './noticeStore'
import { toast } from './proto'
import { generationRoute } from './actionSources'
import { motionJob, motionResult, submitMotion } from './motionGenerationApi'
import { readMotionResults, writeMotionResults } from './actionPersistence'
import { parseBvhData } from './bvhData'
import { MAX_GENERATION_SECONDS, MAX_MUSIC_GENERATION_SECONDS, MAX_VIDEO_GENERATION_SECONDS } from './motionGenerationLimits'

// Model jobs and clearly marked demonstration jobs outlive their editors.
const polling = new Set()
const nextCheck = new Map()
const STORAGE_KEY = 'motion-generation-jobs-v1'
let restored = []
try {
  const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
  if (Array.isArray(value)) restored = value.filter(j => j.id && j.input && Number.isFinite(j.readyAt))
} catch { /* An unavailable cache must not prevent opening the prototype. */ }
export const generationJobs = reactive(restored)
export const myGenerationJobs = computed(() => generationJobs.filter(j => j.accountId === currentAccount.value?.id))
export const myVisibleGenerationJobs = computed(() => myGenerationJobs.value.filter(job => !job.recordHidden))
export const pendingGenerationCount = computed(() => myVisibleGenerationJobs.value.filter(j => ['running', 'ready'].includes(j.status)).length)
export { MAX_GENERATION_SECONDS }
export const MAX_GENERATION_RECORDS = 10
export const generationActionId = job => job.input.generationActionId || job.input.draftId || job.id
export const JOB_STATUS = { running: '生成中', ready: '待查看', saved: '已入库', cancelled: '已取消', failed: '处理失败' }
function persist() { localStorage.setItem(STORAGE_KEY, JSON.stringify(generationJobs)) }
function hideOverflowRecords() {
  const counts = new Map(), hidden = []
  for (const job of generationJobs) {
    if (job.recordHidden) continue
    const key = JSON.stringify([job.accountId, job.input.model, generationActionId(job)])
    const count = counts.get(key) || 0
    if (count < MAX_GENERATION_RECORDS) counts.set(key, count + 1)
    else {
      job.recordHidden = true
      hidden.push(job)
    }
  }
  return hidden
}
function clearGenerationNotice(id) {
  const index = notices.findIndex(notice => notice.id === id)
  if (index >= 0) notices.splice(index, 1)
}
function addGenerationRecord(job) {
  generationJobs.unshift(job)
  const hidden = hideOverflowRecords()
  try { persist() } catch (error) {
    generationJobs.shift()
    hidden.forEach(record => { delete record.recordHidden })
    throw error
  }
  hidden.forEach(record => clearGenerationNotice(record.id))
  return generationJobs[0]
}
if (hideOverflowRecords().length) {
  try { persist() } catch { /* The same cap is reapplied when records are loaded. */ }
}
export function findGenerationJob(id) { return myGenerationJobs.value.find(j => j.id === id) }
export function createGenerationJob(input) {
  if (!currentAccount.value) throw new Error('请先登录后再生成')
  const maximum = input.model === 'music' ? MAX_MUSIC_GENERATION_SECONDS
    : input.model === 'video' ? MAX_VIDEO_GENERATION_SECONDS : MAX_GENERATION_SECONDS
  if (!Number.isFinite(input.duration) || input.duration < 1 || input.duration > maximum) {
    throw new Error(`生成时长为 1–${maximum} 秒`)
  }
  const now = Date.now()
  const job = {
    id: 'mg-' + now + '-' + Math.random().toString(36).slice(2, 8),
    accountId: currentAccount.value.id, createdAt: now, readyAt: now + (input.demo ? 1800 : 9000),
    status: 'running', input: JSON.parse(JSON.stringify(input)), savedActions: [],
  }
  try { return addGenerationRecord(job) } catch {
    throw new Error('本地空间不足，未提交任务。请减少关键帧图片后重试。')
  }
}
export async function createModelJob(input, media, mediaName) {
  const accountId = currentAccount.value?.id
  if (!accountId) throw new Error('请先登录后再生成')
  const submitted = await submitMotion(input, media, mediaName)
  const now = Date.now()
  const job = {
    id: submitted.id, server: true, accountId, createdAt: now, readyAt: now,
    status: 'running', input: JSON.parse(JSON.stringify(input)), savedActions: [],
    modelLabel: submitted.label, stage: submitted.stage,
  }
  try { return addGenerationRecord(job) } catch {
    void motionJob(job.id, 'DELETE').catch(() => {})
    throw new Error('本地空间不足，未保存任务记录')
  }
}
export async function loadModelCandidate(job, index) {
  const items = await readMotionResults(job.id)
  const result = items.find(item => item.index === index)
  if (!result) throw new Error('此动作的 BVH 文件暂不可用')
  return result
}
export async function cancelGenerationJob(id) {
  const job = findGenerationJob(id)
  if (!job || job.status !== 'running') return
  if (job.server) {
    try {
      const response = await motionJob(id, 'DELETE')
      if (response.status !== 'cancelled') return
    } catch (error) { toast(error.message); return }
  }
  job.status = 'cancelled'
  try { persist() } catch { job.status = 'running'; toast('取消失败，本地存储不可用，请重试') }
}
export function saveGenerationJob(id, actions) {
  const job = findGenerationJob(id)
  if (!job || job.status !== 'ready') return false
  job.savedActions = actions; job.status = 'saved'
  try { persist() } catch {
    job.savedActions = []; job.status = 'ready'
    throw new Error('保存失败，本地空间不足；请释放空间后重试。')
  }
  return true
}
export function removeGenerationRecord(id) {
  const job = findGenerationJob(id)
  if (!job || job.recordHidden) return
  job.recordHidden = true
  try { persist() } catch {
    delete job.recordHidden
    throw new Error('暂时无法删除生成记录，请重试')
  }
  clearGenerationNotice(job.id)
}
export function hideGenerationDraft(id) {
  const job = findGenerationJob(id)
  if (!job) return
  job.draftHidden = true
  try { persist() } catch { toast('草稿已移除，生成记录暂未同步') }
}
export function recordGenerationPublication(id, actions, complete) {
  const job = findGenerationJob(id)
  if (!job) return
  const known = new Set(job.savedActions.map(action => action.id))
  for (const { id, name, color } of actions) {
    if (!known.has(id)) job.savedActions.push({ id, name, color })
  }
  if (complete) job.status = 'saved'
  try { persist() } catch { toast('动作已入库，生成记录状态暂未更新') }
}
export function generationProgress(job) {
  if (!job) return 0
  if (['ready', 'saved'].includes(job.status)) return 100
  return Math.max(0, Math.min(96, Math.floor((Date.now() - job.createdAt) / (job.readyAt - job.createdAt) * 100)))
}
export function removeSavedGenerationAction(id) {
  const job = generationJobs.find(item => item.savedActions?.some(action => action.id === id))
  if (!job) return
  const before = job.savedActions
  job.savedActions = before.filter(action => action.id !== id)
  try { persist() } catch { job.savedActions = before; throw new Error('本地存储不可用，删除未保存') }
}
function notifyReady(job, prefix) {
  if (job.recordHidden || job.accountId !== currentAccount.value?.id) return
  notices.unshift({ id: job.id, mark: '动', color: '#4865f5', text: prefix + '「' + job.input.name + '」已完成，等待查看',
    time: new Date().toLocaleString('zh-CN', { hour12: false }), read: false, to: generationRoute(job.input.model, { task: job.id }) })
  toast(prefix + '已完成，可从顶部“生成任务”查看')
}
async function pollModel(job) {
  if (polling.has(job.id) || Date.now() < (nextCheck.get(job.id) || 0)) return
  polling.add(job.id)
  try {
    const result = await motionJob(job.id)
    job.stage = result.stage
    if (job.status !== 'running' || result.status === 'running') return
    if (result.status === 'ready') {
      const assets = await Promise.all(result.candidates.map(async candidate => {
        const bvhText = await motionResult(job.id, candidate.index)
        const data = parseBvhData(bvhText)
        return { ...candidate, bvhText, duration: data.motionLines.length * data.frameTime }
      }))
      if (job.status !== 'running') return
      await writeMotionResults(job.id, assets)
      job.candidates = assets.map(({ bvhText, ...candidate }) => candidate)
      job.status = 'ready'
      notifyReady(job, job.modelLabel || '动作生成')
    } else {
      job.status = result.status
      job.error = result.error
    }
    persist()
  } catch (error) {
    if (error.status === 404 || (error.status == null && !(error instanceof TypeError))) {
      job.status = 'failed'
      job.error = error.message
      try { persist() } catch { /* Available in the current session. */ }
    }
  } finally {
    polling.delete(job.id)
    if (job.status === 'running') nextCheck.set(job.id, Date.now() + 1500)
    else nextCheck.delete(job.id)
  }
}
function finishJobs() {
  let changed = false
  generationJobs.forEach(job => {
    if (job.status !== 'running') return
    if (job.server) {
      if (job.accountId === currentAccount.value?.id) void pollModel(job)
      return
    }
    if (Date.now() < job.readyAt) return
    job.status = 'ready'; changed = true
    notifyReady(job, '动作生成')
  })
  if (changed) { try { persist() } catch { /* Result remains available in this session. */ } }
}
finishJobs()
const timer = setInterval(finishJobs, 500)
if (import.meta.hot) import.meta.hot.dispose(() => clearInterval(timer))
