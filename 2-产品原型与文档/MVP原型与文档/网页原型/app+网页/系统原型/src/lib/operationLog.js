import { currentAccount } from './authStore'

export function recordOperation(record, action, detail = '') {
  if (!record) return
  const now = new Date()
  const pad = value => String(value).padStart(2, '0')
  const time = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  if (!Array.isArray(record.operationLogs)) record.operationLogs = []
  record.operationLogs.push({ id:crypto.randomUUID(), actor:currentAccount.value?.name || '未知用户', time, action, detail })
}
