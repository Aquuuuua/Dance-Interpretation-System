// 听音乐：在浏览器里把真实音频解码，听出节拍、段落和每小节的内容，给灯光「自动生成」用。
// 音乐库里的歌（public/music 下的 mp3）和用户上传的歌走同一套；分析结果按文件地址缓存，同一首只分析一次。
//   节拍：低频（鼓、贝斯）和全频能量的上升沿当作「起音」，在 70–180 BPM 里找一组等间隔的拍点让起音落得最多（偏向 120 左右）。
//   段落：每 8 小节（短歌 4 小节）一句，按响度分 低 / 中 / 高 三档，相邻同档合并：高 = 副歌，中 = 主歌，低 = 前奏 / 间奏 / 尾奏。
//   每小节：响度 e 和起音强度 hit（鼓点越密越重越大）——生成灯光时据此找蓄力 / 爆发 / 停顿，决定用跟拍还是平滑运动。
const cache = new Map()

export async function analyseBuffer(buf) {
  const sr = buf.sampleRate, n = buf.length, chs = buf.numberOfChannels, mono = new Float32Array(n)
  for (let c = 0; c < chs; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / chs }
  const off = new OfflineAudioContext(1, n, sr), src = off.createBufferSource(), lp = off.createBiquadFilter()
  src.buffer = buf; lp.type = 'lowpass'; lp.frequency.value = 150; src.connect(lp); lp.connect(off.destination); src.start()
  const bass = (await off.startRendering()).getChannelData(0)
  const hop = 512, fps = sr / hop, frames = Math.floor(n / hop), full = new Float32Array(frames), low = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    let a = 0, b = 0; const s = f * hop
    for (let i = s; i < s + hop; i++) { a += mono[i] * mono[i]; b += bass[i] * bass[i] }
    full[f] = Math.sqrt(a / hop); low[f] = Math.sqrt(b / hop)
  }
  const onset = new Float32Array(frames)
  for (let f = 1; f < frames; f++) onset[f] = Math.max(0, low[f] - low[f - 1]) + 0.5 * Math.max(0, full[f] - full[f - 1])
  let best = { score: -1, bpm: 120, phase: 0, P: fps / 2 }
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const P = fps * 60 / bpm, count = Math.floor((frames - 1 - P) / P)
    if (count < 8) continue
    let top = 0, phase = 0
    for (let ph = 0; ph < P; ph++) {
      let s = 0
      for (let k = 0; k < count; k++) s += onset[Math.round(ph + k * P)]
      if (s > top) { top = s; phase = ph }
    }
    const score = top / count * Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.7) ** 2)
    if (score > best.score) best = { score, bpm, phase, P }
  }
  const duration = n / sr, beats = []
  for (let k = 0; ; k++) { const t = (best.phase + k * best.P) / fps; if (t >= duration) break; beats.push(t) }
  // 小节的第一拍：四个相位里低频最重的那个
  const lowAt = t => low[Math.min(frames - 1, Math.round(t * fps))]
  let down = 0, downScore = -1
  for (let j = 0; j < 4; j++) { let s = 0; for (let k = j; k < beats.length; k += 4) s += lowAt(beats[k]); if (s > downScore) { downScore = s; down = j } }
  const barStarts = []
  for (let k = down; k + 4 <= beats.length; k += 4) barStarts.push(beats[k])
  const meanOf = (arr, a, b) => { let s = 0, c = 0; for (let f = Math.floor(a * fps); f < Math.min(frames, Math.floor(b * fps)); f++) { s += arr[f]; c++ } return c ? s / c : 0 }
  const per = duration > 75 ? 8 : 4, phrases = []
  for (let k = 0; k < barStarts.length; k += per) {
    const a = k === 0 ? 0 : barStarts[k], b = k + per < barStarts.length ? barStarts[k + per] : duration
    phrases.push({ start: a, end: b, e: meanOf(full, a, b) })
  }
  if (!phrases.length) phrases.push({ start: 0, end: duration, e: 1 })
  // 以中位数为「主歌」的响度：明显更响（接近最响、且比中位数高一截）= 高，明显更轻 = 低；整首差不多响时全算中
  const sorted = phrases.map(p => p.e).sort((a, b) => a - b), med = sorted[sorted.length >> 1], max = sorted[sorted.length - 1] || 1
  phrases.forEach(p => { p.tier = p.e >= 0.85 * max && p.e > med * 1.08 ? 2 : p.e <= med * 0.8 ? 0 : 1 })
  const merged = []
  phrases.forEach(p => { const last = merged[merged.length - 1]; if (last && last.tier === p.tier) last.end = p.end; else merged.push({ ...p }) })
  const NAME = { intro: '前奏', verse: '主歌', chorus: '副歌', bridge: '间奏', outro: '尾奏' }
  const sections = merged.map((p, i) => {
    const role = p.tier === 2 ? 'chorus' : p.tier === 1 ? 'verse' : i === 0 ? 'intro' : i === merged.length - 1 ? 'outro' : 'bridge'
    return { start: +p.start.toFixed(2), end: +p.end.toFixed(2), role, name: NAME[role] }
  })
  // 同名段落编号：主歌1、主歌2…（只有一次的不编号）
  const total = {}, seen = {}
  sections.forEach(s => { total[s.role] = (total[s.role] || 0) + 1 })
  sections.forEach(s => { if (total[s.role] > 1) s.name += (seen[s.role] = (seen[s.role] || 0) + 1) })
  // 每小节的内容；第一小节前的弱起并进第一小节
  const bars = barStarts.map((t, k) => {
    const a = k === 0 ? 0 : t, b = k + 1 < barStarts.length ? barStarts[k + 1] : duration
    return { start: a, end: b, e: meanOf(full, a, b), hit: meanOf(onset, a, b) }
  }).filter(b => b.end - b.start > 0.05)
  // 选段用的波形：每秒 30 个峰值，映射到 5–45 像素高（和音乐库里的 wave 同一个格式）
  const wave = [], step = sr / 30
  let wmax = 1e-6
  for (let i = 0; i < Math.ceil(duration * 30); i++) {
    let m = 0; const s = Math.floor(i * step), e = Math.min(n, Math.floor((i + 1) * step))
    for (let j = s; j < e; j += 8) { const v = Math.abs(mono[j]); if (v > m) m = v }
    wave.push(m); if (m > wmax) wmax = m
  }
  return { duration: +duration.toFixed(2), bpm: Math.round(best.bpm), firstBeat: beats[0] || 0, sections, bars, wave: wave.map(v => Math.round(5 + 40 * v / wmax)) }
}

async function decode(arrayBuffer) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)()
  try { return await ctx.decodeAudioData(arrayBuffer) } catch { throw new Error('这个音频格式浏览器解不开，换成 mp3 / wav 试试') } finally { ctx.close() }
}
export async function analyseFile(file) {
  if (file.size > 80 * 1024 * 1024) throw new Error('音乐文件不能超过 80 MB')
  return analyseBuffer(await decode(await file.arrayBuffer()))
}
// 按地址分析（音乐库的 mp3 或上传后的 blob 地址），结果缓存
export function analyseUrl(url) {
  if (!cache.has(url)) {
    const job = fetch(url).then(r => { if (!r.ok) throw new Error('读不到音乐文件'); return r.arrayBuffer() }).then(decode).then(analyseBuffer)
    job.catch(() => cache.delete(url))
    cache.set(url, job)
  }
  return cache.get(url)
}
export function rememberAnalysis(url, analysis) { cache.set(url, Promise.resolve(analysis)) }
// 已经分析好的（同步取，没好就是 null）
const ready = new Map()
export function analysisOf(url) { return ready.get(url) || null }
export async function ensureAnalysis(url) { const a = await analyseUrl(url); ready.set(url, a); return a }

// ---- 按内容给灯光分段 ----
// 不是一个段落一个模式，而是看这一截音乐每小节的响度和鼓点（只在这一截里比较）：
//   爆发 = 比前 4 小节明显响一截（副歌 / drop 进来那一下），最多 2 小节；
//   蓄力 = 爆发前响度和鼓点一路往上走的几小节；停顿 = 响的地方突然空掉 1 小节；静音 = 几乎没声音；
//   其余在段落内按 4 小节一句，带上响度 I（0–1）和鼓点密度 P（0–1），由灯光方案决定用什么效果、前后一样的再合并。
export const MOMENT_LABEL = { build: '蓄力', drop: '爆发', brk: '停顿', silent: '静音' }
function tagBars(bars) {
  const es = bars.map(b => b.e).sort((a, b) => a - b), q = p => es[Math.min(es.length - 1, Math.floor(p * es.length))]
  const lo = q(0.1), hi = q(0.95), max = es[es.length - 1] || 1
  const hs = bars.map(b => b.hit).sort((a, b) => a - b), hh = hs[Math.min(hs.length - 1, Math.floor(hs.length * 0.9))] || 1
  const out = bars.map(b => ({ ...b, I: Math.max(0, Math.min(1, (b.e - lo) / (hi - lo || 1))), P: Math.min(1, b.hit / hh), tag: '' }))
  const before = (i, n) => { const s = out.slice(Math.max(0, i - n), i); return s.length ? s.reduce((a, b) => a + b.e, 0) / s.length : 0 }
  out.forEach((b, i) => {
    if (b.e < max * 0.06) b.tag = 'silent'
    else if (i >= 2 && b.I >= 0.55 && b.e >= before(i, 4) * 1.35 && !out.slice(Math.max(0, i - 4), i).some(x => x.tag === 'drop')) b.tag = 'drop'
  })
  out.forEach((b, i) => { if (b.tag === 'drop' && out[i + 1] && !out[i + 1].tag && out[i + 1].I >= 0.45) out[i + 1].tag = 'drop+' })
  out.forEach((b, i) => {
    if (b.tag !== 'drop') return
    let j = i - 1
    while (j > 0 && i - j < 4 && !out[j - 1].tag && out[j - 1].e <= out[j].e * 1.03 && out[j - 1].hit <= out[j].hit * 1.1) j--
    if (i - j >= 2 && out[i - 1].e > out[j].e * 1.08) for (let k = j; k < i; k++) if (!out[k].tag) out[k].tag = 'build'
  })
  out.forEach((b, i) => {
    if (b.tag || i < 2 || i > out.length - 2) return
    const prev = (out[i - 1].e + out[i - 2].e) / 2, next = Math.max(out[i + 1].e, out[i + 2]?.e || 0)
    if (prev > q(0.5) && b.e < prev * 0.55 && next > prev * 0.7 && out[i - 1].tag !== 'brk') b.tag = 'brk'
  })
  out.forEach(b => { if (b.tag === 'drop+') b.tag = 'drop' })
  return out
}
// analysis 的 [srcStart, srcEnd] 这一截放在节目的 from 秒处：返回节目时间上的分段
// { from, to, name, role, I, P, moment, song }，role 是 前奏/主歌/副歌… 或 build/drop/brk/silent
export function contentSections(analysis, srcStart, srcEnd, from, song) {
  const bars = analysis.bars
    .map(b => ({ ...b, start: Math.max(b.start, srcStart), end: Math.min(b.end, srcEnd) }))
    .filter(b => b.end - b.start > 0.3)
  if (bars.length < 2) return []
  const tagged = tagBars(bars)
  const secAt = t => analysis.sections.find(s => t < s.end - 0.01) || analysis.sections[analysis.sections.length - 1]
  const chunks = []
  tagged.forEach(b => {
    const sec = secAt(b.start + 0.01), last = chunks[chunks.length - 1]
    const same = last && last.tag === b.tag && (b.tag ? last.tag !== 'drop' || last.bars.length < 2 : last.sec === sec && last.bars.length < 4)
    if (same) last.bars.push(b); else chunks.push({ tag: b.tag, sec, bars: [b] })
  })
  return chunks.map(c => {
    const n = c.bars.length, avg = k => c.bars.reduce((a, b) => a + b[k], 0) / n
    return {
      from: from + c.bars[0].start - srcStart, to: from + c.bars[n - 1].end - srcStart,
      name: c.tag ? MOMENT_LABEL[c.tag] : c.sec.name, role: c.tag || c.sec.role, moment: !!c.tag,
      I: +avg('I').toFixed(2), P: +avg('P').toFixed(2), bars: n, song, bpm: analysis.bpm,
    }
  })
}
