import { bindPointerTimelineZoom } from './pointerTimelineZoom'
import { TIMELINE_FPS } from './timelineFrame'

export function bindDanceTimelineNavigator(scroll, content, refresh, getDuration) {
  const bar = document.createElement('div')
  bar.className = 'timeline-navigator'
  bar.innerHTML = `
    <span class="nav-help">拖动平移 · 两端缩放</span>
    <div class="nav-track"><div class="nav-thumb">
      <button type="button" class="nav-edge left" aria-label="调整时间窗口起点">‹</button>
      <button type="button" class="nav-edge right" aria-label="调整时间窗口终点">›</button>
    </div></div>
    <div class="nav-zoom-controls" role="group" aria-label="时间轴缩放">
      <button type="button" class="nav-zoom-btn nav-zoom-out" aria-label="缩小时间轴" title="缩小时间轴">−</button>
      <button type="button" class="nav-zoom-btn nav-zoom-in" aria-label="放大时间轴" title="放大时间轴">+</button>
    </div>
    <button type="button" class="nav-fit">适应</button>`
  scroll.after(bar)
  const meter = scroll.closest('.timeline-wrap')?.querySelector('#audioMeterWrap')
  if (meter) {
    const slot = document.createElement('div')
    slot.className = 'timeline-meter-slot'
    slot.append(meter)
    bar.querySelector('.nav-help').replaceWith(slot)
  }
  const track = bar.querySelector('.nav-track')
  const thumb = bar.querySelector('.nav-thumb')
  const zoomIn = bar.querySelector('.nav-zoom-in')
  const zoomOut = bar.querySelector('.nav-zoom-out')
  const playhead = content.querySelector('#playheadOverlay')
  const label = content.querySelector('.track-name')
  const row = content.querySelector('.track-row')
  const reservedWidth = () => (label?.offsetWidth || 0) + (parseFloat(row && getComputedStyle(row).columnGap) || 0)
  const maximumWidth = () => Math.max(scroll.clientWidth * 16, reservedWidth() + (getDuration?.() || 0) * TIMELINE_FPS * 4)
  const minimumSpan = () => scroll.clientWidth / (maximumWidth() || 1)
  let drag = null

  function update() {
    const width = Math.max(scroll.clientWidth, content.scrollWidth, 1)
    thumb.style.left = scroll.scrollLeft / width * 100 + '%'
    thumb.style.width = Math.min(100, scroll.clientWidth / width * 100) + '%'
    const contentWidth = content.getBoundingClientRect().width
    zoomIn.disabled = contentWidth >= maximumWidth() - 1
    zoomOut.disabled = contentWidth <= scroll.clientWidth + 1
  }

  function apply(a, b) {
    const span = Math.max(minimumSpan(), Math.min(1, b - a))
    a = Math.max(0, Math.min(1 - span, a))
    content.style.width = 100 / span + '%'
    scroll.scrollLeft = a * content.getBoundingClientRect().width
    refresh()
    update()
  }

  function zoom(factor, clientX, keepOffscreenAnchor = false) {
    const reserve = reservedWidth()
    const viewport = Math.max(1, scroll.clientWidth - reserve)
    const oldWidth = content.getBoundingClientRect().width
    const offset = clientX - scroll.getBoundingClientRect().left - scroll.clientLeft - reserve
    const anchor = Math.max(0, Math.min(viewport, offset))
    const timeRatio = (scroll.scrollLeft + (keepOffscreenAnchor ? offset : anchor)) / Math.max(1, oldWidth - reserve)
    const newWidth = Math.max(scroll.clientWidth, Math.min(maximumWidth(), reserve + (oldWidth - reserve) * factor))
    content.style.width = newWidth / Math.max(1, scroll.clientWidth) * 100 + '%'
    const visibleAnchor = keepOffscreenAnchor && anchor !== offset ? viewport / 2 : anchor
    scroll.scrollLeft = Math.max(0, timeRatio * (content.getBoundingClientRect().width - reserve) - visibleAnchor)
    refresh()
    update()
  }

  function zoomAtPlayhead(factor) {
    const pointer = playhead?.getBoundingClientRect().left ?? scroll.getBoundingClientRect().left + scroll.clientWidth / 2
    zoom(factor, pointer, !!playhead)
  }

  function down(event) {
    if (event.button !== 0) return
    const width = content.getBoundingClientRect().width
    const edge = event.target.closest('.nav-edge')
    drag = { x: event.clientX, a: scroll.scrollLeft / width, b: (scroll.scrollLeft + scroll.clientWidth) / width,
      w: track.clientWidth, mode: edge?.classList.contains('left') ? 'left' : edge ? 'right' : 'move' }
    thumb.setPointerCapture(event.pointerId)
    event.preventDefault()
  }

  function move(event) {
    if (!drag || !drag.w) return
    const delta = (event.clientX - drag.x) / drag.w
    if (drag.mode === 'move') {
      scroll.scrollLeft = Math.max(0, Math.min(1 - (drag.b - drag.a), drag.a + delta)) * content.getBoundingClientRect().width
      update()
    } else {
      const center = (drag.a + drag.b) / 2
      const span = Math.max(minimumSpan(), Math.min(1, drag.b - drag.a + (drag.mode === 'left' ? -2 : 2) * delta))
      apply(center - span / 2, center + span / 2)
    }
  }

  thumb.addEventListener('pointerdown', down)
  thumb.addEventListener('pointermove', move)
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) thumb.addEventListener(event, () => drag = null)
  bar.querySelector('.nav-fit').addEventListener('click', () => apply(0, 1))
  zoomIn.addEventListener('click', () => zoomAtPlayhead(1.55))
  zoomOut.addEventListener('click', () => zoomAtPlayhead(1 / 1.55))
  bar.querySelectorAll('.nav-edge').forEach(edge => edge.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const direction = event.key === 'ArrowRight' ? 1 : -1
    zoomAtPlayhead((edge.classList.contains('left') ? direction > 0 : direction < 0) ? 1.2 : 1 / 1.2)
  }))
  scroll.addEventListener('scroll', update)
  const stopPointerZoom = bindPointerTimelineZoom(scroll, zoom)
  const ro = new ResizeObserver(update)
  ro.observe(scroll)
  ro.observe(content)
  update()
  return () => {
    ro.disconnect()
    stopPointerZoom()
    scroll.removeEventListener('scroll', update)
    bar.remove()
  }
}
