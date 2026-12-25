export function toast(msg) {
  let el = document.getElementById('toast')
  if (!el) {
    el = document.createElement('div')
    el.id = 'toast'
    document.body.appendChild(el)
  }
  el.textContent = msg
  el.classList.add('show')
  clearTimeout(el._t)
  el._t = setTimeout(() => el.classList.remove('show'), 2200)
}

export function startSkeletonPreview(canvas, opts = {}) {
  const ctx = canvas.getContext('2d')
  const dpr = window.devicePixelRatio || 1
  // 画布尺寸会随窗口拖动变化（预览窗口可上下/左右拖着调大小），所以跟着实际显示尺寸重新对齐，
  // 不然画布内部分辨率和显示大小对不上，画面会被拉伸发糊。
  let w = 260, h = 220
  const fit = () => {
    w = canvas.clientWidth || 260; h = canvas.clientHeight || 220
    canvas.width = w * dpr; canvas.height = h * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  fit()
  const ro = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => { if (canvas.clientWidth && (canvas.clientWidth !== w || canvas.clientHeight !== h)) fit() })
    : null
  if (ro) ro.observe(canvas)
  // 浅色主题（白底）：网格线、关节、文字换成深色系，白底上才看得清。
  let light = opts.theme === 'light' || (opts.theme === 'auto' && !document.body.classList.contains('theme-dark'))
  let GRID = light ? 'rgba(71,85,105,.2)' : 'rgba(120,200,255,.22)'
  const color = opts.color || '#2dd6c4'
  let t = 0, raf, playing = true
  function joint(x, y) { ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); if (light) { ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.2; ctx.stroke() } }
  function bone(a, b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.stroke() }
  function drawSimGrid() {
    const horizonY = h * 0.16, floorY = h * 0.98, vpX = w / 2
    ctx.save()
    ctx.strokeStyle = GRID
    ctx.lineWidth = 1
    const cols = 12
    for (let i = -cols / 2; i <= cols / 2; i++) {
      const xFloor = vpX + i * (w / cols) * 1.6
      ctx.beginPath(); ctx.moveTo(vpX, horizonY); ctx.lineTo(xFloor, floorY); ctx.stroke()
    }
    const rows = 7
    for (let j = 1; j <= rows; j++) {
      const p = j / rows
      const y = horizonY + (floorY - horizonY) * Math.pow(p, 1.8)
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
    }
    ctx.restore()
  }
  function draw() {
    if(opts.theme==='auto') {
      light=!document.body.classList.contains('theme-dark')
      GRID=light ? 'rgba(71,85,105,.2)' : 'rgba(120,200,255,.22)'
    }
    ctx.clearRect(0, 0, w, h)
    if (opts.grid) drawSimGrid()
    const cx = w / 2, hipY = h * 0.52, swing = Math.sin(t) * 18, swing2 = Math.sin(t + Math.PI) * 18
    const head = [cx + Math.sin(t * 0.5) * 4, hipY - 92]
    const neck = [cx, hipY - 70]
    const chest = [cx, hipY - 40]
    const hip = [cx, hipY]
    const lShoulder = [cx - 22, hipY - 62], rShoulder = [cx + 22, hipY - 62]
    const lElbow = [cx - 34 + swing2 * 0.4, hipY - 30 + Math.abs(swing) * 0.2]
    const rElbow = [cx + 34 - swing * 0.4, hipY - 30 + Math.abs(swing2) * 0.2]
    const lHand = [cx - 40 + swing2 * 0.6, hipY - 2]
    const rHand = [cx + 40 - swing * 0.6, hipY - 2]
    const lKnee = [cx - 14 + swing * 0.5, hipY + 40]
    const rKnee = [cx + 14 - swing * 0.5, hipY + 40]
    const lFoot = [cx - 16 + swing * 0.8, hipY + 82]
    const rFoot = [cx + 16 - swing * 0.8, hipY + 82]
    bone(neck, head); bone(neck, chest); bone(chest, hip)
    bone(lShoulder, rShoulder); bone(lShoulder, lElbow); bone(lElbow, lHand)
    bone(rShoulder, rElbow); bone(rElbow, rHand)
    bone(hip, lKnee); bone(lKnee, lFoot)
    bone(hip, rKnee); bone(rKnee, rFoot)
    ;[head, neck, chest, hip, lShoulder, rShoulder, lElbow, rElbow, lHand, rHand, lKnee, rKnee, lFoot, rFoot].forEach(p => joint(p[0], p[1]))
    if (playing) t += 0.045
    raf = requestAnimationFrame(draw)
  }
  draw()
  const stop = () => { cancelAnimationFrame(raf); if (ro) ro.disconnect() }
  // 挂在返回的 stop 函数上而不是改返回值的形状——调用方一直是把返回值当函数直接调用来停止预览
  // (skelStop0()/retargetSkelStop() 等一堆现成用法)，函数本身也是对象，加个方法上去零改动兼容它们，
  // 想要暂停/继续（分屏对比里每个格子独立播放控制）的新调用方按需调用 stop.setPlaying(false/true) 即可。
  stop.setPlaying = (p) => { playing = p }
  return stop
}

// 队形+动作合成预览：把"队形俯视图"里按 x/y% 站位坐标摆点位的逻辑，跟单个骨架预览的关节绘制逻辑
// 合到同一个 canvas 里——每个机器人一具骨架，按各自的舞台站位换算成透视地面上的坐标画出来，
// 离得近大、离得远小，站位关系一眼能看出来，不用再脑补"俯视图的点位"和"格子里孤立的骨架"是怎么组合的。
// 不需要物理引擎，纯粹是视觉合成：跟单个骨架预览一样，站位之间的移动动画由调用方（比如队形切换的
// 补间逻辑）不断更新 robotsRef 数组里每一项的 x/y，这边只管按当前值实时画。
export function startFormationSkeletonPreview(canvas, getRobots, opts = {}) {
  const ctx = canvas.getContext('2d')
  const dpr = window.devicePixelRatio || 1
  // 画布尺寸会随窗口拖动变化（预览窗口可上下/左右拖着调大小），所以跟着实际显示尺寸重新对齐，
  // 不然画布内部分辨率和显示大小对不上，画面会被拉伸发糊。
  let w = 260, h = 220
  const fit = () => {
    w = canvas.clientWidth || 260; h = canvas.clientHeight || 220
    canvas.width = w * dpr; canvas.height = h * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  fit()
  const ro = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => { if (canvas.clientWidth && (canvas.clientWidth !== w || canvas.clientHeight !== h)) fit() })
    : null
  if (ro) ro.observe(canvas)
  // 浅色主题（白底）：网格线、关节、文字换成深色系，白底上才看得清。
  const light = opts.theme === 'light'
  const GRID = light ? 'rgba(71,85,105,.2)' : 'rgba(120,200,255,.22)'
  let raf, playing = true, t = 0
  // 视图缩放/平移：鼠标悬停在画面上滚轮缩放（以鼠标所在点为中心），放大后按住拖动平移，双击复位。
  const view = { s: 1, tx: 0, ty: 0 }
  const clampView = () => {
    view.s = Math.max(1, Math.min(4, view.s))
    view.tx = Math.min(0, Math.max(w * (1 - view.s), view.tx))
    view.ty = Math.min(0, Math.max(h * (1 - view.s), view.ty))
  }
  const onWheel = (e) => {
    e.preventDefault()
    const r = canvas.getBoundingClientRect()
    const mx = e.clientX - r.left, my = e.clientY - r.top
    const ns = Math.max(1, Math.min(4, view.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
    view.tx = mx - (mx - view.tx) * ns / view.s
    view.ty = my - (my - view.ty) * ns / view.s
    view.s = ns
    clampView()
  }
  let drag = null
  const onDown = (e) => { if (view.s <= 1) return; drag = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty }; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing' }
  const onMove = (e) => { if (!drag) return; view.tx = drag.tx + e.clientX - drag.x; view.ty = drag.ty + e.clientY - drag.y; clampView() }
  const onUp = () => { drag = null; canvas.style.cursor = view.s > 1 ? 'grab' : '' }
  const onDbl = () => { view.s = 1; view.tx = 0; view.ty = 0; canvas.style.cursor = '' }
  // interactive:false（列表卡片的小预览）不挂缩放/拖动，不然鼠标停在卡片上滚轮滚不动页面
  if (opts.interactive !== false) {
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('dblclick', onDbl)
    canvas.title = '滚轮缩放，放大后可拖动平移，双击复位'
  }

  function drawGround() {
    const horizonY = h * 0.16, floorY = h * 0.98, vpX = w / 2
    ctx.save()
    ctx.strokeStyle = GRID
    ctx.lineWidth = 1
    const cols = 12
    for (let i = -cols / 2; i <= cols / 2; i++) {
      const xFloor = vpX + i * (w / cols) * 1.6
      ctx.beginPath(); ctx.moveTo(vpX, horizonY); ctx.lineTo(xFloor, floorY); ctx.stroke()
    }
    const rows = 7
    for (let j = 1; j <= rows; j++) {
      const p = j / rows
      const y = horizonY + (floorY - horizonY) * Math.pow(p, 1.8)
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
    }
    ctx.restore()
  }
  // 站位百分比(x:0~100 左右, y:0~100 前后/深度) → 屏幕坐标+缩放比例。深度换算跟地面网格线用
  // 同一条缓动曲线（Math.pow(.,1.8)），这样机器人踩的位置跟脚下的网格格子对得上，不会飘。
  function project(xPct, yPct) {
    const horizonY = h * 0.16, floorY = h * 0.98, vpX = w / 2
    const depthT = Math.pow(Math.max(0, Math.min(100, yPct)) / 100, 1.8)
    const footY = horizonY + (floorY - horizonY) * depthT
    const spreadHalf = (w / 2) * 1.6
    const cx = vpX + ((xPct - 50) / 50) * spreadHalf * depthT
    const scale = 0.32 + 0.68 * depthT
    return { cx, footY, scale, depthT }
  }
  function joint(x, y, s) { ctx.beginPath(); ctx.arc(x, y, 3.4 * s, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); if (light) { ctx.strokeStyle = '#475569'; ctx.lineWidth = Math.max(.8, 1.2 * s); ctx.stroke() } }
  function bone(a, b, color, s) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, 2.4 * s); ctx.stroke() }
  function drawOne(cx, footY, scale, color, tt, label) {
    const hipY = footY - 82 * scale
    const swing = Math.sin(tt) * 18 * scale, swing2 = Math.sin(tt + Math.PI) * 18 * scale
    const head = [cx + Math.sin(tt * 0.5) * 4 * scale, hipY - 92 * scale]
    const neck = [cx, hipY - 70 * scale]
    const chest = [cx, hipY - 40 * scale]
    const hip = [cx, hipY]
    const lShoulder = [cx - 22 * scale, hipY - 62 * scale], rShoulder = [cx + 22 * scale, hipY - 62 * scale]
    const lElbow = [cx - 34 * scale + swing2 * 0.4, hipY - 30 * scale + Math.abs(swing) * 0.2]
    const rElbow = [cx + 34 * scale - swing * 0.4, hipY - 30 * scale + Math.abs(swing2) * 0.2]
    const lHand = [cx - 40 * scale + swing2 * 0.6, hipY - 2 * scale]
    const rHand = [cx + 40 * scale - swing * 0.6, hipY - 2 * scale]
    const lKnee = [cx - 14 * scale + swing * 0.5, hipY + 40 * scale]
    const rKnee = [cx + 14 * scale - swing * 0.5, hipY + 40 * scale]
    const lFoot = [cx - 16 * scale + swing * 0.8, footY]
    const rFoot = [cx + 16 * scale - swing * 0.8, footY]
    bone(neck, head, color, scale); bone(neck, chest, color, scale); bone(chest, hip, color, scale)
    bone(lShoulder, rShoulder, color, scale); bone(lShoulder, lElbow, color, scale); bone(lElbow, lHand, color, scale)
    bone(rShoulder, rElbow, color, scale); bone(rElbow, rHand, color, scale)
    bone(hip, lKnee, color, scale); bone(lKnee, lFoot, color, scale)
    bone(hip, rKnee, color, scale); bone(rKnee, rFoot, color, scale)
    ;[head, neck, chest, hip, lShoulder, rShoulder, lElbow, rElbow, lHand, rHand, lKnee, rKnee, lFoot, rFoot].forEach(p => joint(p[0], p[1], scale))
    if (label) {
      ctx.fillStyle = light ? '#334155' : 'rgba(255,255,255,.85)'
      ctx.font = `${Math.max(9, 10 * scale)}px sans-serif`
      ctx.textAlign = 'center'
      ctx.fillText(label, cx, footY + 12 * scale)
    }
  }
  // 表演区地板：把地图里画的表演区域（百分比坐标多边形）按同一套透视换算铺在地面上，
  // 跟俯视图里的黄色表演区一一对应。边按小段切开再投影，斜边/弧边在透视里才不会走样。
  // 有表演区时，把表演区的外接范围拉满整个地面（舞台站位坐标按这个范围重新映射），不然表演区只占
  // 地面最远处窄窄一条、机器人全挤在地平线附近看不清；没有表演区就保持原来的整场映射。
  function zoneTf() {
    const poly = opts.getZone && opts.getZone()
    if (!poly || poly.length < 3) return null
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    if (x1 - x0 < 1 || y1 - y0 < 1) return null
    // 场地真实的宽高比（长 / 宽）：地板按这个比例画——12×8 和 5×5、12×50 画出来的形状要不一样。
    // 以 1.5 为基准：更扁的场地深度方向缩短，更窄的场地左右方向缩窄，居中靠前摆放。
    const meta = opts.getZoneMeta && opts.getZoneMeta()
    const a = meta && meta.aspect > 0 ? meta.aspect : 1.5
    const REF = 1.5
    const rx = Math.max(0.2, Math.min(1, a >= REF ? 1 : a / REF))
    const ry = Math.max(0.2, Math.min(1, a >= REF ? REF / a : 1))
    return {
      poly, label: (meta && meta.label) || '表演', rx, lengthM: meta && meta.lengthM > 0 ? meta.lengthM : 0,
      tf: (x, y) => {
        const u = (x - x0) / (x1 - x0), v = (y - y0) / (y1 - y0)
        return [50 + (u - 0.5) * 60 * rx, 94 - (1 - v) * 62 * ry]
      },
    }
  }
  function drawZone(zt) {
    if (!zt) return
    const poly = zt.poly
    const pts = []
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length]
      for (let n = 0; n < 12; n++) {
        const f = n / 12
        const pr = project(...zt.tf(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f))
        pts.push([pr.cx, pr.footY])
      }
    }
    ctx.save()
    ctx.beginPath()
    pts.forEach((pt, k) => (k ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1])))
    ctx.closePath()
    ctx.fillStyle = 'rgba(245,190,70,.38)'
    ctx.fill()
    ctx.lineWidth = 1.6
    ctx.strokeStyle = 'rgba(224,150,30,.95)'
    ctx.stroke()
    const cx = pts.reduce((a, b) => a + b[0], 0) / pts.length, cy = pts.reduce((a, b) => a + b[1], 0) / pts.length
    ctx.fillStyle = 'rgba(200,125,10,.8)'
    ctx.font = `700 ${Math.max(11, Math.min(18, h * 0.07))}px sans-serif`
    ctx.textAlign = 'center'
    ctx.fillText(zt.label || '表演', cx, cy)
    ctx.restore()
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    clampView()
    ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.tx, dpr * view.ty)
    if (!opts.noGround) drawGround()
    const zt = zoneTf()
    drawZone(zt)
    // getRobots() 每帧都重新读一次——队形切换动画是靠 CSS transition 在原来那批点位元素上跑的，
    // 这里不重复实现一套插值，直接读那些元素当前的实际位置，天然跟动画同步。
    // 按深度（footY）从远到近排序再画，近的自然盖住远的，站位前后关系不会画反。
    const sorted = [...(getRobots() || [])].sort((a, b) => a.y - b.y)
    sorted.forEach(r => {
      const pj = project(...(zt ? zt.tf(r.x, r.y) : [r.x, r.y]))
      let scale = pj.scale
      // 知道场地真实长度时，火柴人按真实比例画：场地越大人越小（身高 ÷ 场地长度），不再固定大小
      if (zt && zt.lengthM > 0) {
        const pxPerM = 1.2 * zt.rx * (w / 2) * 1.6 * Math.max(pj.depthT, 0.12) / zt.lengthM
        scale = Math.max(0.05, Math.min(1.2, 1.3 * pxPerM / 177))
      }
      // scaleMul：小画面（如列表卡片的预览窗口）整体缩小骨架，避免头顶被裁掉
      if (opts.scaleMul) scale *= opts.scaleMul
      if (opts.fitToCanvas) scale = Math.max(.01,Math.min(scale,(pj.footY-5)/180,(w-10)/120))
      drawOne(pj.cx, pj.footY, scale, r.color || '#2dd6c4', opts.isIdle?.() ? 0 : t + (r.phase || 0), r.label)
    })
    if (playing) t += 0.045
    raf = requestAnimationFrame(draw)
  }
  draw()
  const stop = () => {
    cancelAnimationFrame(raf); if (ro) ro.disconnect()
    canvas.removeEventListener('wheel', onWheel); canvas.removeEventListener('pointerdown', onDown)
    canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerup', onUp)
    canvas.removeEventListener('pointercancel', onUp); canvas.removeEventListener('dblclick', onDbl)
  }
  stop.setPlaying = (p) => { playing = p }
  // 卡片悬停拖进度用：直接读 / 设动画时间
  stop.getTime = () => t
  stop.setTime = (v) => { t = v }
  return stop
}

export function makeDraggable(el, container) {
  let dragging = false, offX = 0, offY = 0
  el.addEventListener('pointerdown', e => {
    dragging = true; el.setPointerCapture(e.pointerId)
    const r = el.getBoundingClientRect()
    offX = e.clientX - r.left - r.width / 2; offY = e.clientY - r.top - r.height / 2
  })
  el.addEventListener('pointermove', e => {
    if (!dragging) return
    const cr = container.getBoundingClientRect()
    let x = ((e.clientX - offX - cr.left) / cr.width) * 100
    let y = ((e.clientY - offY - cr.top) / cr.height) * 100
    x = Math.max(3, Math.min(97, x)); y = Math.max(6, Math.min(94, y))
    el.style.left = x + '%'; el.style.top = y + '%'
  })
  el.addEventListener('pointerup', e => { dragging = false; el.releasePointerCapture(e.pointerId) })
}
