// BPM uses quarter notes; the origin is a downbeat in source-audio seconds.
// Keep source phase when trimming, moving, splitting or changing playback rate.
export function buildBeatGrid(clip, pixelsPerSecond = 100) {
  const { bpm, srcStart, srcEnd, start } = clip
  const rate = clip.rate ?? 1
  const numerator = clip.beatsPerBar ?? 4
  const denominator = clip.beatUnit ?? 4
  const origin = clip.beatOffset ?? 0
  if (![bpm, srcStart, srcEnd, start, rate, numerator, denominator, origin].every(Number.isFinite)
      || bpm <= 0 || rate <= 0 || numerator < 1 || denominator <= 0 || srcEnd <= srcStart) {
    return { bars: [], beats: [] }
  }
  const beat = 60 / bpm * 4 / denominator
  const bar = beat * numerator
  const toTimeline = source => start + (source - srcStart) / rate
  const bars = [], beats = []
  // Aggregate bars when zoomed out rather than drawing thousands of unreadable lines.
  const stride = Math.max(1, Math.ceil(12 / Math.max(0.001, bar / rate * pixelsPerSecond)))
  const first = Math.floor((srcStart - origin) / bar / stride) * stride
  for (let i = first; origin + i * bar < srcEnd - 1e-8; i += stride) {
    const boundary = origin + i * bar
    const from = Math.max(srcStart, boundary)
    const to = Math.min(srcEnd, boundary + bar * stride)
    bars.push({ start: toTimeline(from), end: toTimeline(to), number: i + 1,
      strong: boundary >= srcStart - 1e-8, shade: Math.abs(Math.floor(i / stride)) % 2 === 0, stride })
  }
  if (beat / rate * pixelsPerSecond >= 9) {
    const firstBeat = Math.ceil((srcStart - origin) / beat - 1e-8)
    for (let i = firstBeat; origin + i * beat < srcEnd - 1e-8; i++) {
      if (i % numerator !== 0) beats.push(toTimeline(origin + i * beat))
    }
  }
  return { bars, beats }
}
