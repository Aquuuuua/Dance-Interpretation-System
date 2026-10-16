import { reactive } from 'vue'

export const METHOD_LABELS = { reinforcement: '强化训练', tracking: '动作跟踪' }
const KEY = 'performance-execution-results-v1'
function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null } catch { return null }
}
// 原型样例，不代表实际机器人验证结果。没有默认方案字段。
export const executionResults = reactive(read() || [
  { id: 'd1-rl-v1', danceId: 'd1', method: 'reinforcement', version: 'V1', robotModel: 'G1', duration: 24.4, status: 'ready', policy: 'BeyondMimic', sourceRevision: 1 },
  { id: 'd1-track-v2', danceId: 'd1', method: 'tracking', version: 'V2', robotModel: 'G1', duration: 24.4, status: 'ready', policy: '动作跟踪策略 v1（示例）', sourceRevision: 1 },
  { id: 'd3-rl-v1', danceId: 'd3', method: 'reinforcement', version: 'V1', robotModel: 'G1', duration: 24, status: 'ready', policy: 'BeyondMimic', sourceRevision: 1 },
])
export function availableResults(danceId, model) {
  return executionResults.filter(r => r.danceId === danceId && r.status === 'ready' && (!model || r.robotModel === model))
}
export function resultLabel(r) { return r ? `${METHOD_LABELS[r.method]} · ${r.version} · ${r.robotModel}` : '待选择执行方案' }
export function danceStage(dance) {
  if (availableResults(dance.id).length) return '可部署'
  return ['重定向', '训练中', '待确认', '已产出', '可部署'].includes(dance.status) ? '重定向' : '编排中'
}
// models：单个机型、机型数组（如当前节目各号位机型），不传则按该舞蹈已有结果的全部机型。
// 按机型分别判断：任一机型有多个结果 → 多种方案待选择；否则汇总各机型唯一结果的处理方式。
function modelList(danceId, models) {
  if (Array.isArray(models)) return [...new Set(models.filter(Boolean))]
  if (models) return [models]
  return [...new Set(availableResults(danceId).map(r => r.robotModel))]
}
export function danceAvailability(dance, models) {
  const stage = danceStage(dance)
  if (stage !== '可部署') return { stage, label: stage, tone: stage === '重定向' ? 'retarget' : 'draft', methods: [], results: [] }
  const perModel = modelList(dance.id, models).map(m => availableResults(dance.id, m))
  const results = perModel.flat()
  const methods = [...new Set(results.map(r => r.method))]
  if (!results.length) return { stage, label: '可部署 · 当前机型无可用方案', tone: 'none', methods, results }
  if (perModel.some(list => list.length > 1)) return { stage, label: '可部署 · 多种方案待选择', tone: 'multi', methods, results }
  return { stage, label: '可部署 · ' + methods.map(m => METHOD_LABELS[m]).join(' / '), tone: 'single', methods, results }
}
export function danceAvailabilityLabel(dance, models) { return danceAvailability(dance, models).label }
// 舞蹈库状态筛选。按方式筛选时，同时有两种结果的舞蹈也算在内。
export const STATUS_FILTERS = [
  { key: '编排中', label: '编排中' },
  { key: '重定向', label: '重定向' },
  { key: '可部署', label: '可部署（全部）' },
  { key: 'reinforcement', label: '可部署 · 强化训练', sub: true },
  { key: 'tracking', label: '可部署 · 动作跟踪', sub: true },
  { key: 'multi', label: '可部署 · 多种方案待选择', sub: true },
]
export function danceMatchesStatus(dance, key, models) {
  if (!key || key === '全部') return true
  const a = danceAvailability(dance, models)
  if (key === 'multi') return a.tone === 'multi'
  if (METHOD_LABELS[key]) return a.methods.includes(key)
  return a.stage === key
}
function save() { localStorage.setItem(KEY, JSON.stringify(executionResults)) }
const versionNum = v => parseInt(String(v || '').replace(/\D/g, ''), 10) || 0
// 每个"处理方式 + 机型"只保留一个可部署结果。
export function currentResult(danceId, method, model) {
  return executionResults.find(r => r.danceId === danceId && r.method === method && r.robotModel === model && r.status === 'ready') || null
}
// 当前编排版本：处理历史里记的 sourceRevision 与已有结果取最大值。
export function danceSourceRevision(danceId) {
  let rev = 1
  try { rev = JSON.parse(localStorage.getItem('performance-processing-history-' + danceId) || '{}').sourceRevision || 1 } catch { /* 原型可打开 */ }
  return Math.max(rev, ...executionResults.filter(r => r.danceId === danceId).map(r => r.sourceRevision || 1))
}
export function isStaleResult(r, revision = danceSourceRevision(r.danceId)) { return (r.sourceRevision || 1) < revision }
// 确认通过后替换同组合旧结果；版本号按组合递增，floor 为该组合历史上用过的最大号。
export function publishExecutionResult(result, floor = 0) {
  const same = r => r.danceId === result.danceId && r.method === result.method && r.robotModel === result.robotModel
  const num = Math.max(floor, ...executionResults.filter(same).map(r => versionNum(r.version))) + 1
  for (let i = executionResults.length - 1; i >= 0; i--) if (same(executionResults[i])) executionResults.splice(i, 1)
  const saved = { ...result, version: 'V' + num }
  executionResults.push(saved)
  save()
  return saved
}
export { versionNum }
