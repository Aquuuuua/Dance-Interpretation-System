/* 机器人赛会演艺 · 需求原型 共享交互脚本（纯前端演示，无后端） */

function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2200);
}

/* Tabs: 容器需要 [data-tabs]，按钮 [data-tab-target="id"]，面板 [data-tabpanel="id"] */
function initTabs(root = document) {
  root.querySelectorAll('[data-tabs]').forEach(group => {
    const scope = group.getAttribute('data-tabs');
    group.querySelectorAll('.tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab-target');
        group.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll(`[data-tabpanel-scope="${scope}"]`).forEach(p => {
          p.classList.toggle('active', p.getAttribute('data-tabpanel') === target);
        });
      });
    });
  });
}

/* 简单骨架预览：Canvas2D 播放一段循环摆动的火柴人动画，仅用于视觉演示 */
function startSkeletonPreview(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 260, h = canvas.clientHeight || 220;
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  const color = opts.color || '#2dd6c4';
  let t = 0, raf;
  function joint(x, y) { ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); }
  function bone(a, b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.stroke(); }
  // 仿真窗口专用：画一个透视地面网格，让骨架看起来是"站在仿真场景里"而不是漂浮在空白背景上
  function drawSimGrid() {
    const horizonY = h * 0.16, floorY = h * 0.98, vpX = w / 2;
    ctx.save();
    ctx.strokeStyle = 'rgba(120,200,255,.22)';
    ctx.lineWidth = 1;
    const cols = 12;
    for (let i = -cols / 2; i <= cols / 2; i++) {
      const xFloor = vpX + i * (w / cols) * 1.6;
      ctx.beginPath();
      ctx.moveTo(vpX, horizonY);
      ctx.lineTo(xFloor, floorY);
      ctx.stroke();
    }
    const rows = 7;
    for (let j = 1; j <= rows; j++) {
      const p = j / rows;
      const y = horizonY + (floorY - horizonY) * Math.pow(p, 1.8);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();
  }
  function draw() {
    ctx.clearRect(0, 0, w, h);
    if (opts.grid) drawSimGrid();
    const cx = w / 2, hipY = h * 0.52, swing = Math.sin(t) * 18, swing2 = Math.sin(t + Math.PI) * 18;
    const head = [cx + Math.sin(t * 0.5) * 4, hipY - 92];
    const neck = [cx, hipY - 70];
    const chest = [cx, hipY - 40];
    const hip = [cx, hipY];
    const lShoulder = [cx - 22, hipY - 62], rShoulder = [cx + 22, hipY - 62];
    const lElbow = [cx - 34 + swing2 * 0.4, hipY - 30 + Math.abs(swing) * 0.2];
    const rElbow = [cx + 34 - swing * 0.4, hipY - 30 + Math.abs(swing2) * 0.2];
    const lHand = [cx - 40 + swing2 * 0.6, hipY - 2];
    const rHand = [cx + 40 - swing * 0.6, hipY - 2];
    const lKnee = [cx - 14 + swing * 0.5, hipY + 40];
    const rKnee = [cx + 14 - swing * 0.5, hipY + 40];
    const lFoot = [cx - 16 + swing * 0.8, hipY + 82];
    const rFoot = [cx + 16 - swing * 0.8, hipY + 82];
    bone(neck, head); bone(neck, chest); bone(chest, hip);
    bone(lShoulder, rShoulder); bone(lShoulder, lElbow); bone(lElbow, lHand);
    bone(rShoulder, rElbow); bone(rElbow, rHand);
    bone(hip, lKnee); bone(lKnee, lFoot);
    bone(hip, rKnee); bone(rKnee, rFoot);
    [head, neck, chest, hip, lShoulder, rShoulder, lElbow, rElbow, lHand, rHand, lKnee, rKnee, lFoot, rFoot].forEach(p => joint(p[0], p[1]));
    t += 0.045;
    raf = requestAnimationFrame(draw);
  }
  draw();
  return () => cancelAnimationFrame(raf);
}

/* 通用播放/暂停按钮绑定：点击切换文案与状态类 */
function bindPlayToggle(btn, onPlay, onPause) {
  let playing = false;
  btn.addEventListener('click', () => {
    playing = !playing;
    btn.textContent = playing ? '暂停' : '播放';
    btn.classList.toggle('primary', playing);
    if (playing && onPlay) onPlay(); if (!playing && onPause) onPause();
  });
}

/* 拖拽：舞台俯视图机器人点位 */
function makeDraggable(el, container) {
  let dragging = false, offX = 0, offY = 0;
  el.addEventListener('pointerdown', e => {
    dragging = true; el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    offX = e.clientX - r.left - r.width / 2; offY = e.clientY - r.top - r.height / 2;
  });
  el.addEventListener('pointermove', e => {
    if (!dragging) return;
    const cr = container.getBoundingClientRect();
    let x = ((e.clientX - offX - cr.left) / cr.width) * 100;
    let y = ((e.clientY - offY - cr.top) / cr.height) * 100;
    x = Math.max(3, Math.min(97, x)); y = Math.max(6, Math.min(94, y));
    el.style.left = x + '%'; el.style.top = y + '%';
  });
  el.addEventListener('pointerup', e => { dragging = false; el.releasePointerCapture(e.pointerId); });
}

document.addEventListener('DOMContentLoaded', () => initTabs());
