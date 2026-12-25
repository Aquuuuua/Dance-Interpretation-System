// BVH files can exceed localStorage's small quota; keep assets and metadata in
// the same IndexedDB transaction so a library entry never loses its motion.
let connection
function openDatabase() {
  if (connection) return connection
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open('performance-action-library-v1', 3)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('actions')) db.createObjectStore('actions', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('motion-results')) db.createObjectStore('motion-results', { keyPath: 'id' })
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); connection = null }
      resolve(request.result)
    }
    request.onerror = () => { connection = null; reject(new Error('动作未保存：浏览器本地存储不可用，请重试')) }
    request.onblocked = () => { connection = null; reject(new Error('请关闭其他原型标签页后重试')) }
  })
  return connection
}
export async function readSavedActions() {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const request = db.transaction('actions', 'readonly').objectStore('actions').getAll()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
export async function readActionDrafts() {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const request = db.transaction('drafts', 'readonly').objectStore('drafts').getAll()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
export async function readMotionResults(id) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const request = db.transaction('motion-results', 'readonly').objectStore('motion-results').get(id)
    request.onsuccess = () => resolve(request.result?.results || [])
    request.onerror = () => reject(request.error)
  })
}
export async function writeMotionResults(id, results) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('motion-results', 'readwrite')
    transaction.oncomplete = resolve
    transaction.onabort = () => reject(new Error('动作结果未保存：浏览器存储空间不足或不可用'))
    transaction.objectStore('motion-results').put({ id, results })
  })
}
function plainDraft(draft) {
  const { videoFile, ...data } = draft
  return { ...JSON.parse(JSON.stringify(data)), ...(videoFile ? { videoFile } : {}) }
}
export function writeActionDraft(draft) {
  return writeSavedActions([], { draft })
}
export function deleteActionDraft(id) {
  return writeSavedActions([], { deleteId: id })
}
export async function archiveActionDrafts(ids) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('drafts', 'readwrite')
    transaction.oncomplete = resolve
    transaction.onabort = () => reject(transaction.error)
    const store = transaction.objectStore('drafts')
    for (const id of ids) {
      const request = store.get(id)
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, historyArchived: true })
      }
    }
  })
}
export async function writeSavedActions(records, draftChange) {
  const db = await openDatabase()
  const plain = JSON.parse(JSON.stringify(records))
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(draftChange ? ['actions', 'drafts'] : 'actions', 'readwrite')
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(new Error('动作未保存：本地空间不足或存储不可用，请释放空间后重试'))
    transaction.onerror = () => {} // onabort reports the failure once.
    try {
      for (const record of plain) transaction.objectStore('actions').put(record)
      if (draftChange?.draft) transaction.objectStore('drafts').put(plainDraft(draftChange.draft))
      if (draftChange?.deleteId) transaction.objectStore('drafts').delete(draftChange.deleteId)
    }
    catch { transaction.abort() }
  })
}
