// 图案光在地面上的光斑：一个软边的圆，里面是图案的线条（白色，用的时候用材质颜色染成图案光的颜色）。
// 灯上有 8 个固定图案，具体图样没有资料，这里用 lightSim.PATTERNS 里的 8 个示意图形代表。
import { PATTERNS } from './lightSim'

const cache = {}
export function goboCanvas(idx) {
  if (cache[idx]) return cache[idx]
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,255,255,.30)'); gr.addColorStop(0.7, 'rgba(255,255,255,.22)'); gr.addColorStop(0.92, 'rgba(255,255,255,.1)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
  const pt = PATTERNS.find(p => p.key === idx) || PATTERNS[0]
  g.save()
  g.translate(64, 64); g.scale(5.4, 5.4); g.translate(-8, -8)
  g.lineWidth = 1.7; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#fff'
  g.shadowColor = 'rgba(255,255,255,.9)'; g.shadowBlur = 5
  g.stroke(new Path2D(pt.glyph))
  g.restore()
  cache[idx] = c
  return c
}
