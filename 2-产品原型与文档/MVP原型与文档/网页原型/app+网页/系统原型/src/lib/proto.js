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
  const w = canvas.clientWidth || 260, h = canvas.clientHeight || 220
  canvas.width = w * dpr; canvas.height = h * dpr
  ctx.scale(dpr, dpr)
  const color = opts.color || '#2dd6c4'
  let t = 0, raf, playing = true
  function joint(x, y) { ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill() }
  function bone(a, b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.stroke() }
  function drawSimGrid() {
    const horizonY = h * 0.16, floorY = h * 0.98, vpX = w / 2
    ctx.save()
    ctx.strokeStyle = 'rgba(120,200,255,.22)'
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
  const stop = () => cancelAnimationFrame(raf)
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
  const w = canvas.clientWidth || 260, h = canvas.clientHeight || 220
  canvas.width = w * dpr; canvas.height = h * dpr
  ctx.scale(dpr, dpr)
  let raf, playing = true, t = 0

  function drawGround() {
    const horizonY = h * 0.16, floorY = h * 0.98, vpX = w / 2
    ctx.save()
    ctx.strokeStyle = 'rgba(120,200,255,.22)'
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
    return { cx, footY, scale }
  }
  function joint(x, y, s) { ctx.beginPath(); ctx.arc(x, y, 3.4 * s, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill() }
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
      ctx.fillStyle = 'rgba(255,255,255,.85)'
      ctx.font = `${Math.max(9, 10 * scale)}px sans-serif`
      ctx.textAlign = 'center'
      ctx.fillText(label, cx, footY + 12 * scale)
    }
  }
  function draw() {
    ctx.clearRect(0, 0, w, h)
    drawGround()
    // getRobots() 每帧都重新读一次——队形切换动画是靠 CSS transition 在原来那批点位元素上跑的，
    // 这里不重复实现一套插值，直接读那些元素当前的实际位置，天然跟动画同步。
    // 按深度（footY）从远到近排序再画，近的自然盖住远的，站位前后关系不会画反。
    const sorted = [...(getRobots() || [])].sort((a, b) => a.y - b.y)
    sorted.forEach(r => {
      const { cx, footY, scale } = project(r.x, r.y)
      drawOne(cx, footY, scale, r.color || '#2dd6c4', t + (r.phase || 0), r.label)
    })
    if (playing) t += 0.045
    raf = requestAnimationFrame(draw)
  }
  draw()
  const stop = () => cancelAnimationFrame(raf)
  stop.setPlaying = (p) => { playing = p }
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
