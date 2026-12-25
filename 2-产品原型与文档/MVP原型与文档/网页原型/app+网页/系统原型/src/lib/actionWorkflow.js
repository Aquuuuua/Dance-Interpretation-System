import { parseBvhData } from './bvhData'

export function newActionId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

export function createBvhItem(asset) {
  const original = asset.bvhText
  const motion = parseBvhData(original)
  return {
    id: newActionId(), name: asset.name, sourceName: asset.sourceName,
    kind: asset.kind || 'human', model: asset.model || '', tags: asset.tagList || [],
    isDemo: !!asset.isDemoSource, original, refined: '', review: null,
    start: 0, end: motion.motionLines.length - 1, selected: true,
  }
}
