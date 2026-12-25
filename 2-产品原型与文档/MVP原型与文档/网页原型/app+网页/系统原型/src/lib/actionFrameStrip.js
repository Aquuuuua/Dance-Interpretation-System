import { AnimationMixer, LoopOnce, Vector3 } from 'three'
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js'

const cache = new Map()
function load(path) {
  if (!cache.has(path)) cache.set(path, new BVHLoader().loadAsync(path).catch(error => { cache.delete(path); throw error }))
  return cache.get(path)
}

// Render real source-motion poses onto one static canvas, without animation loops.
export function mountActionFrameStrip(block, motion, path, { illustrativeFallback = false } = {}) {
  const canvas = document.createElement('canvas')
  canvas.className = 'action-frame-strip'
  canvas.setAttribute('aria-label', '动作关键帧，按时间从左至右排列')
  block.append(canvas)
  let disposed = false, frame = 0, generation = 0, lastKey = ''
  async function draw() {
    const width = block.clientWidth - 16, height = block.clientHeight - 36
    const visible = height >= 64 && width >= 72
    block.classList.toggle('has-action-frames', visible)
    if (!visible) { generation++; lastKey = ''; return }
    // Keep screen-space spacing fixed while timeline zoom changes the clip width.
    // Extra width reveals more cells instead of stretching the existing poses.
    const cell = 68
    const count = Math.max(1, Math.floor(width / cell))
    const ratioAt = i => Math.min(1, (i + .5) * cell / width)
    canvas.dataset.frameSpacing = String(cell)
    canvas.dataset.frameCount = String(count)
    const start = motion.clipOffset || 0, duration = motion.dur * (motion.rate || 1)
    const key = [width, height, count, start, duration].join(':')
    if (lastKey === key) return
    lastKey = key
    const token = ++generation, dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr)
    const ctx = canvas.getContext('2d')
    ctx.scale(dpr, dpr); ctx.fillStyle = '#64748b'; ctx.font = '11px sans-serif'
    ctx.fillText('关键帧加载中…', 8, 20)
    try {
      if (!path) throw new Error('Missing motion')
      const samples = await Promise.all(Array.from({ length:count }, (_, i) => {
        const time = start + duration * ratioAt(i)
        const source = typeof path === 'function' ? path(time) : { path, time }
        return source?.path ? load(source.path).then(asset => ({ ...asset, time:source.time })).catch(() => null) : null
      }))
      if (disposed || token !== generation) return
      const poses = [], pos = new Vector3(), origin = new Vector3()
      for (let i = 0; i < count; i++) {
        if (!samples[i]) { poses.push([]); continue }
        const { skeleton, clip, time } = samples[i]
        const root = skeleton.bones[0], mixer = new AnimationMixer(root)
        const action = mixer.clipAction(clip)
        action.setLoop(LoopOnce, 1); action.clampWhenFinished = true; action.play()
        mixer.setTime(Math.max(0, Math.min(time, Math.max(0, clip.duration - .001))))
        root.updateMatrixWorld(true); root.getWorldPosition(origin)
        poses.push(skeleton.bones.map(bone => {
          bone.getWorldPosition(pos)
          return { x:pos.x - origin.x + (pos.z - origin.z) * .3, y:pos.y - origin.y, parent:skeleton.bones.indexOf(bone.parent) }
        }))
        mixer.stopAllAction(); mixer.uncacheRoot(root)
      }
      const illustrative = illustrativeFallback && !poses.some(pose => pose.length)
      if (illustrative) {
        const seed = [...(motion.name || '')].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 13
        for (let i = 0; i < count; i++) {
          const t = (start + duration * ratioAt(i)) * .8 + seed
          const sway = Math.sin(t) * 5, lift = Math.sin(t * .7), step = Math.cos(t) * 9
          poses[i] = [
            { x:sway, y:49, parent:1 }, { x:sway, y:40, parent:2 }, { x:0, y:8, parent:-1 },
            { x:sway-10, y:37, parent:1 }, { x:sway-22, y:29+lift*17, parent:3 },
            { x:sway-29, y:37+lift*24, parent:4 },
            { x:sway+10, y:37, parent:1 }, { x:sway+22, y:29-lift*17, parent:6 },
            { x:sway+29, y:37-lift*24, parent:7 },
            { x:-7, y:5, parent:2 }, { x:-10-step, y:-18, parent:9 }, { x:-12-step, y:-42, parent:10 },
            { x:7, y:5, parent:2 }, { x:10+step, y:-18, parent:12 }, { x:12+step, y:-42, parent:13 },
          ]
        }
      }
      const points = poses.flat()
      if (!points.length) throw new Error('No source poses')
      const minX = Math.min(...points.map(p => p.x)), maxX = Math.max(...points.map(p => p.x))
      const minY = Math.min(...points.map(p => p.y)), maxY = Math.max(...points.map(p => p.y))
      const scale = Math.min((cell - 16) / Math.max(1, maxX - minX), (height - 30) / Math.max(1, maxY - minY))
      ctx.clearRect(0, 0, width, height)
      const sourceInk = getComputedStyle(block).getPropertyValue('--clip-ink').trim()
      const hue = sourceInk.match(/hsl\(\s*([\d.]+)/)?.[1]
      const ink = hue ? `hsl(${hue} 18% 53%)` : '#8190a3'
      poses.forEach((pose, i) => {
        const x = p => (i + .5) * cell + (p.x - (minX + maxX) / 2) * scale
        const y = p => 9 + (maxY - p.y) * scale
        ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = 1.15
        ctx.lineCap = 'round'; ctx.lineJoin = 'round'
        pose.forEach(p => {
          if (p.parent < 0) return
          const parent = pose[p.parent]
          ctx.beginPath(); ctx.moveTo(x(parent), y(parent)); ctx.lineTo(x(p), y(p)); ctx.stroke()
          ctx.beginPath(); ctx.arc(x(p), y(p), 1, 0, Math.PI * 2); ctx.fill()
        })
        ctx.globalAlpha = .7; ctx.font = '10px sans-serif'; ctx.textAlign = 'center'
        if (!pose.length) ctx.fillText('—', (i + .5) * cell, height / 2)
        ctx.fillText((motion.dur * ratioAt(i)).toFixed(1) + 's', (i + .5) * cell, height - 3)
        ctx.globalAlpha = 1
      })
      if (illustrative) {
        ctx.font = '10px sans-serif'; ctx.textAlign = 'right'; ctx.globalAlpha = .6
        ctx.fillText('示意', width - 4, 12); ctx.globalAlpha = 1
      }
      canvas.dataset.loaded = 'true'
      canvas.dataset.illustrative = String(illustrative)
    } catch {
      if (disposed || token !== generation) return
      ctx.clearRect(0, 0, width, height); ctx.fillText('暂无可用关键帧', 8, 20)
      canvas.dataset.loaded = 'false'
    }
  }
  const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw) }
  const observer = new ResizeObserver(schedule)
  observer.observe(block); schedule()
  return () => { disposed = true; generation++; observer.disconnect(); cancelAnimationFrame(frame); canvas.remove() }
}
