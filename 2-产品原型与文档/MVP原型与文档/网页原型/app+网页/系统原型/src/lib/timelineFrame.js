export const TIMELINE_FPS = 30

export function timelineViewportDuration(contentEnd) {
  const end=Math.max(0, Number(contentEnd)||0)
  return end>0 ? end+Math.max(2,end*.15) : 10
}

export function stepTimelineFrame(time, direction, end) {
  const target = (Math.round(Math.max(0, time) * TIMELINE_FPS) + direction) / TIMELINE_FPS
  return Math.max(0, Math.min(Math.max(0, end), target))
}

export function timelineTime(time) {
  const ms = Math.round(Math.max(0, Number(time) || 0) * 1000)
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
}
