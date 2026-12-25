// 3D 仿真预览：点云风格（深色背景、发光点、按高度渐变着色），跟导航地图里的点云界面一个观感。
// 只负责画：宿主通过 getState() 每帧给出场地米数、机器人位置/朝向、走位轨迹、空间需求，这里不碰编排数据。
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { goboCanvas } from './gobo'

const VERT = `
attribute vec3 aCol; attribute float aSize; attribute float aAlpha;
uniform float uScale; uniform float uBright;
varying vec3 vCol; varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / -mv.z, 1.0, 8.0);
  vCol = aCol; vA = aAlpha * uBright;
}`
const FRAG = `
varying vec3 vCol; varying float vA;
uniform float uLight;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = (1.0 - d * d) * vA;
  if (uLight > 0.5) gl_FragColor = vec4(vCol * 0.55, min(1.0, a * 1.7));
  else gl_FragColor = vec4(vCol * (0.55 + 0.35 * (1.0 - d)), a);
}`

let FIG = 'robot' // 形象：robot 机型皮套 / human 标准人形 / skeleton 骨架（后两者统一 1.7 m）
let LIGHT = false // 浅色背景：点不能再用叠加发光（会发白），改成普通混合 + 压暗
function mat(scale, bright = 1) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: LIGHT ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: { uScale: { value: scale }, uBright: { value: bright }, uLight: { value: LIGHT ? 1 : 0 } },
  })
}
function cloud(pos, col, size, alpha, material) {
  const n = pos.length / 3
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3))
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(Array.isArray(size) ? size : new Array(n).fill(size), 1))
  g.setAttribute('aAlpha', new THREE.Float32BufferAttribute(Array.isArray(alpha) ? alpha : new Array(n).fill(alpha), 1))
  const p = new THREE.Points(g, material)
  p.frustumCulled = false
  return p
}
function hexRgb(hex) { const c = new THREE.Color(hex); return [c.r, c.g, c.b] }

// 灯光：光束是一个开口圆锥，越靠近灯越亮（uv.y 在锥尖为 1、底面为 0）
const BEAM_VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const BEAM_FRAG = `uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv;
void main() { gl_FragColor = vec4(uColor, uAlpha * (0.12 + 0.88 * vUv.y * vUv.y)); }`
// 染色光（帕灯泛光）的地面光：没有聚焦，中间平缓、边缘一点一点淡掉（接近高斯），几盏灯叠起来是连成一片的彩色光，不是一个亮圈
let _washTex = null
function washTex() {
  if (_washTex) return _washTex
  const c = document.createElement('canvas'); c.width = c.height = 256
  const g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.3, 'rgba(255,255,255,.78)'); gr.addColorStop(0.55, 'rgba(255,255,255,.4)'); gr.addColorStop(0.8, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256)
  _washTex = new THREE.CanvasTexture(c)
  return _washTex
}
let _spotTex = null
function spotTex() { // 地面光斑：中心亮、边缘柔和散开
  if (_spotTex) return _spotTex
  const c = document.createElement('canvas'); c.width = c.height = 256
  const g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,.75)'); gr.addColorStop(0.85, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256)
  _spotTex = new THREE.CanvasTexture(c)
  return _spotTex
}

// 高度配色：脚 青 → 腰 绿 → 肩 黄 → 头 橙
const RAMP = [[0, [0.10, 0.85, 0.95]], [0.45, [0.35, 0.95, 0.55]], [0.8, [1.0, 0.9, 0.3]], [1, [1.0, 0.62, 0.2]]]
function ramp(t) {
  for (let k = 1; k < RAMP.length; k++) {
    if (t <= RAMP[k][0]) {
      const [t0, c0] = RAMP[k - 1], [t1, c1] = RAMP[k], f = (t - t0) / (t1 - t0)
      return c0.map((v, j) => v + (c1[j] - v) * f)
    }
  }
  return RAMP[RAMP.length - 1][1]
}
let seed = 7
function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

function inPoly(x, y, poly) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c
  }
  return c
}
// 骨架驱动的实体人形（皮套）：关节枢轴 + 几何体，高度 H 米，前方 = -z。style 控制头/肢体/躯干相对粗细（机型外形）。
// 每个关节单独一个材质，超出该机型关节范围时整段变红。
function buildHumanoid(H, color, outPlanes, style, skeleton) {
  const isHuman = !style && !skeleton
  const st = style || { head: 1, limb: 1, torso: 1 }
  const g = new THREE.Group()
  const mk = (c, em) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.15, emissive: c, emissiveIntensity: em, transparent: true })
  const mats = { armL: mk(color, 0.12), armR: mk(color, 0.12), torso: mk(color, 0.12), legL: mk(skeleton ? color : 0x1e293b, skeleton ? 0.12 : 0.02), legR: mk(skeleton ? color : 0x1e293b, skeleton ? 0.12 : 0.02), head: mk(isHuman ? 0xf1c9a5 : color, isHuman ? 0.05 : 0.12) }
  const base = { armL: new THREE.Color(color), armR: new THREE.Color(color), torso: new THREE.Color(color), legL: new THREE.Color(skeleton ? color : 0x1e293b), legR: new THREE.Color(skeleton ? color : 0x1e293b), head: new THREE.Color(color) }
  const face = new THREE.MeshStandardMaterial({ color: 0x7dd3fc, emissive: 0x38bdf8, emissiveIntensity: 0.9, transparent: true })
  const cap = (r, len) => new THREE.CapsuleGeometry(r * H * st.limb, len * H, 6, 12)
  const mesh = (geo, mt, parent, x, y, z) => { const o = new THREE.Mesh(geo, mt); o.position.set(x, y, z); parent.add(o); return o }
  const pivot = (parent, x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); parent.add(p); return p }
  const j = {}
  if (skeleton) { // 骨架：细棒 + 关节球，复用同一套枢轴，所以姿态、超限标红完全一样
    const R = 0.012 * H
    const bone = (parent, len, mt, up) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(R, R, len, 8), mt); o.position.set(0, up ? len / 2 : -len / 2, 0); parent.add(o); return o }
    const ball = (parent, mt, r = 0.022) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r * H, 10, 8), mt); parent.add(o); return o }
    ;[['L', -0.09], ['R', 0.09]].forEach(([sd, x]) => {
      const hip = pivot(g, x * H, 0.5 * H, 0); bone(hip, 0.24 * H, mats['leg' + sd]); ball(hip, mats['leg' + sd])
      const knee = pivot(hip, 0, -0.24 * H, 0); bone(knee, 0.23 * H, mats['leg' + sd]); ball(knee, mats['leg' + sd])
      const foot = pivot(knee, 0, -0.23 * H, 0); ball(foot, mats['leg' + sd], 0.018)
      j['hip' + sd] = hip; j['knee' + sd] = knee
    })
    const torso = pivot(g, 0, 0.5 * H, 0); j.bow = torso
    bone(torso, 0.4 * H, mats.torso, true)
    const hl = bone(torso, 0.18 * H, mats.torso, true); hl.rotation.z = Math.PI / 2; hl.position.set(0, 0, 0)
    const sl = bone(torso, 0.38 * H, mats.torso, true); sl.rotation.z = Math.PI / 2; sl.position.set(0, 0.31 * H, 0)
    const headP = pivot(torso, 0, 0.43 * H, 0)
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.07 * H, 14, 10), mats.head); hd.position.y = 0.03 * H; headP.add(hd)
    ;[['L', -0.19], ['R', 0.19]].forEach(([sd, x]) => {
      const sh = pivot(torso, x * H, 0.31 * H, 0); bone(sh, 0.16 * H, mats['arm' + sd]); ball(sh, mats['arm' + sd])
      const el = pivot(sh, 0, -0.16 * H, 0); bone(el, 0.15 * H, mats['arm' + sd]); ball(el, mats['arm' + sd])
      const hand = pivot(el, 0, -0.15 * H, 0); ball(hand, mats['arm' + sd], 0.018)
      j['arm' + sd] = sh; j['elbow' + sd] = el
    })
    g.userData.joints = j; g.userData.mats = mats; g.userData.base = base; g.userData.allMats = [...Object.values(mats), face]
    const red0 = new THREE.MeshBasicMaterial({ color: 0xef2b2b, transparent: true, opacity: 0.72, clippingPlanes: outPlanes, clipIntersection: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false })
    const ms0 = []; g.traverse(o => { if (o.isMesh) ms0.push(o) })
    ms0.forEach(o => { const t = new THREE.Mesh(o.geometry, red0); t.position.copy(o.position); t.rotation.copy(o.rotation); t.scale.copy(o.scale).multiplyScalar(1.3); o.parent.add(t) })
    g.userData.red = red0
    return g
  }
  // 腿：髋枢轴(0.5H) → 大腿 → 膝枢轴 → 小腿
  ;[['L', -0.09], ['R', 0.09]].forEach(([sd, x]) => {
    const hip = pivot(g, x * H, 0.5 * H, 0)
    mesh(cap(0.05, 0.14), mats['leg' + sd], hip, 0, -0.12 * H, 0)
    const knee = pivot(hip, 0, -0.24 * H, 0)
    mesh(cap(0.045, 0.16), mats['leg' + sd], knee, 0, -0.11 * H, 0)
    j['hip' + sd] = hip; j['knee' + sd] = knee
  })
  // 躯干枢轴在髋；头、双臂挂在它上面
  const torso = pivot(g, 0, 0.5 * H, 0); j.bow = torso
  const tb = mesh(new THREE.CapsuleGeometry(0.11 * H * st.torso, 0.14 * H, 6, 12), mats.torso, torso, 0, 0.16 * H, 0); tb.scale.z = 0.62
  const headP = pivot(torso, 0, 0.43 * H, 0)
  mesh(new THREE.SphereGeometry(0.075 * H * st.head, 18, 14), mats.head, headP, 0, 0, 0)
  if (isHuman) { // 真人：头发 + 两只眼睛
    const hair = new THREE.MeshStandardMaterial({ color: 0x2b2118, roughness: 0.8, transparent: true })
    const eye = new THREE.MeshBasicMaterial({ color: 0x1f2937, transparent: true })
    mesh(new THREE.SphereGeometry(0.079 * H, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, headP, 0, 0.004 * H, 0.004 * H)
    ;[-0.026, 0.026].forEach(ex => mesh(new THREE.SphereGeometry(0.008 * H, 8, 6), eye, headP, ex * H, 0.004 * H, -0.072 * H))
    g.userData.extraMats = [hair, eye]
  } else {
    mesh(new THREE.BoxGeometry(0.09 * H * st.head, 0.03 * H * st.head, 0.02 * H), face, headP, 0, 0.005 * H, -0.072 * H * st.head)
  }
  ;[['L', -0.19], ['R', 0.19]].forEach(([sd, x]) => {
    const sh = pivot(torso, x * H * st.torso, 0.31 * H, 0)
    mesh(cap(0.035, 0.1), mats['arm' + sd], sh, 0, -0.075 * H, 0)
    const el = pivot(sh, 0, -0.16 * H, 0)
    mesh(cap(0.032, 0.1), mats['arm' + sd], el, 0, -0.075 * H, 0)
    if (isHuman) mesh(new THREE.SphereGeometry(0.03 * H, 10, 8), mats.head, el, 0, -0.17 * H, 0)
    j['arm' + sd] = sh; j['elbow' + sd] = el
  })
  g.userData.joints = j; g.userData.mats = mats; g.userData.base = base; g.userData.allMats = [...Object.values(mats), face, ...(g.userData.extraMats || [])]
  // 空气墙红色副本：每个网格在同一位置放一个只显示墙外的红色副本
  const red = new THREE.MeshBasicMaterial({ color: 0xef2b2b, transparent: true, opacity: 0.72, clippingPlanes: outPlanes, clipIntersection: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false })
  const ms = []; g.traverse(o => { if (o.isMesh) ms.push(o) })
  ms.forEach(o => { const t = new THREE.Mesh(o.geometry, red); t.position.copy(o.position); t.rotation.copy(o.rotation); t.scale.copy(o.scale).multiplyScalar(1.04); o.parent.add(t) })
  g.userData.red = red
  return g
}
function labelSprite(text, color, warn) {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = 'rgba(8,14,28,.8)'; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.fill()
  g.strokeStyle = color; g.lineWidth = 8; g.stroke()
  if (warn) { // 荧光红感叹号
    g.save(); g.shadowColor = '#ff1f4b'; g.shadowBlur = 16; g.fillStyle = '#ff1f4b'; g.beginPath(); g.arc(102, 26, 22, 0, 7); g.fill(); g.fill(); g.restore()
    g.strokeStyle = '#ffd1da'; g.lineWidth = 2.5; g.beginPath(); g.arc(102, 26, 22, 0, 7); g.stroke()
    g.fillStyle = '#fff'; g.font = '900 32px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', 102, 28) }
  g.fillStyle = '#fff'; g.font = '700 64px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 68)
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }))
  sp.renderOrder = 10
  return sp
}

// 按"形象"生成一台机器人的身体：未重定向的不穿机型皮套（先用标准人形演原始动作），人形统一灰色，骨架按机器人颜色
function makeBody(r, fig, outPlanes) {
  const human = fig !== 'robot' || r.status === 'raw'
  const gray = fig === 'human' || (fig === 'robot' && r.status === 'raw')
  const figColor = gray ? '#9aa3b0' : r.color
  return { body: buildHumanoid(human ? 1.7 : r.heightM, figColor, outPlanes, human ? null : r.style, fig === 'skeleton'), figColor }
}
// 脚下光圈颜色：机器人形象一律取机器人自己的颜色（未重定向的身体是灰色人形，圈仍保持原色）；人形统一灰色
function ringColor(r, fig, figColor) { return fig === 'robot' ? r.color : figColor }
// 脚下光圈：平铺在地面上的贴图——中间淡淡的光斑，边缘一圈实线，向外柔和地散开，看起来是从地面发出来的光
const _glowTex = {}
function groundGlow(color) {
  if (!_glowTex[color]) {
    const c = document.createElement('canvas'); c.width = c.height = 256
    const g = c.getContext('2d'), col = new THREE.Color(color), rgb = [col.r, col.g, col.b].map(v => Math.round(v * 255)).join(',')
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128)
    gr.addColorStop(0, `rgba(${rgb},0.30)`); gr.addColorStop(0.5, `rgba(${rgb},0.20)`); gr.addColorStop(0.66, `rgba(${rgb},0.55)`)
    gr.addColorStop(0.70, `rgba(${rgb},1)`); gr.addColorStop(0.74, `rgba(${rgb},0.55)`); gr.addColorStop(0.86, `rgba(${rgb},0.12)`); gr.addColorStop(1, `rgba(${rgb},0)`)
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256)
    _glowTex[color] = new THREE.CanvasTexture(c)
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: _glowTex[color], transparent: true, depthWrite: false, blending: LIGHT ? THREE.NormalBlending : THREE.AdditiveBlending }))
  m.rotation.x = -Math.PI / 2; m.position.y = 0.012; m.renderOrder = 1
  return m
}
function poseBody(body, ps) {
  const jn = body.userData.joints, rad = Math.PI / 180
  if (!jn) return
  jn.armL.rotation.z = -(ps.armL || 0) * rad; jn.armR.rotation.z = (ps.armR || 0) * rad
  jn.elbowL.rotation.x = (ps.elbowL || 0) * rad; jn.elbowR.rotation.x = (ps.elbowR || 0) * rad
  jn.hipL.rotation.x = (ps.hipL || 0) * rad; jn.hipR.rotation.x = (ps.hipR || 0) * rad
  jn.kneeL.rotation.x = -(ps.kneeL || 0) * rad; jn.kneeR.rotation.x = -(ps.kneeR || 0) * rad
  jn.bow.rotation.x = -(ps.bow || 0) * rad
}
export function getFigure() { return FIG }
export function setFigure(f) { FIG = f === 'human' || f === 'skeleton' ? f : 'robot'; try { localStorage.setItem('sim3d-figure', FIG) } catch { /* 无存储也能用 */ } }
export function loadFigure() { try { const f = localStorage.getItem('sim3d-figure'); FIG = f === 'human' || f === 'skeleton' ? f : 'robot' } catch { FIG = 'robot' } return FIG }

// 逐位预览：每个位号一个小格子，同一个 WebGL 画一格、拷到各自的 2D 画布上。getCells() 每帧返回 [{ canvas, r }]。
export function startFigureGrid(getCells) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  scene.add(new THREE.AmbientLight(0xffffff, 1.2))
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(1.5, 4, 5); scene.add(sun)
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50)
  camera.position.set(0, 0.9, 5.4); camera.lookAt(0, 0.68, 0)
  const items = []
  let raf = 0
  function frame() {
    raf = requestAnimationFrame(frame)
    const cells = getCells() || []
    cells.forEach((c, i) => {
      const cv = c.canvas; if (!cv || !cv.clientWidth || !cv.clientHeight) return
      const w = Math.round(cv.clientWidth * (window.devicePixelRatio || 1)), h = Math.round(cv.clientHeight * (window.devicePixelRatio || 1))
      const r = c.r, key = [r.color, r.heightM, r.model, r.status, FIG].join('/')
      let it = items[i]
      if (!it || it.key !== key || it.cv !== cv) {
        if (it) { scene.remove(it.grp); it.grp.traverse(o => { if (o.geometry) o.geometry.dispose() }) }
        const grp = new THREE.Group()
        const { body, figColor } = makeBody(r, FIG, [])
        body.userData.red.visible = false
        body.rotation.y = Math.PI // 朝向镜头
        grp.add(body)
        grp.add(groundGlow(ringColor(r, FIG, figColor)))
        grp.visible = false; scene.add(grp)
        it = items[i] = { key, cv, grp, body }
      }
      poseBody(it.body, r.pose || {})
      items.forEach(o => { if (o) o.grp.visible = false }); it.grp.visible = true
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix()
      renderer.render(scene, camera)
      const g = cv.getContext('2d'); g.clearRect(0, 0, w, h); g.drawImage(renderer.domElement, 0, 0, w, h)
    })
  }
  frame()
  return () => { cancelAnimationFrame(raf); renderer.dispose(); items.forEach(o => o && scene.remove(o.grp)) }
}

export function startPointCloud3D(host, getState) {
  try { LIGHT = localStorage.getItem('sim3d-theme') === 'light'; { const f = localStorage.getItem('sim3d-figure'); FIG = f === 'human' || f === 'skeleton' ? f : 'robot' } } catch { LIGHT = false; FIG = 'robot' }
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  renderer.setClearColor(LIGHT ? 0xeef2f7 : 0x0a0f1d, 1)
  renderer.localClippingEnabled = true
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%'
  host.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true; controls.dampingFactor = 0.12
  controls.maxPolarAngle = Math.PI / 2 - 0.02

  scene.add(new THREE.AmbientLight(0xffffff, 1.1))
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(2, 8, 6); scene.add(sun)
  const envG = new THREE.Group(); scene.add(envG)
  const sceneG = new THREE.Group(); scene.add(sceneG)
  const dynG = new THREE.Group(); scene.add(dynG)
  const lightsG = new THREE.Group(); scene.add(lightsG)
  const materials = []
  const dotMat = (bright = 1) => { const m = mat(600, bright); materials.push(m); return m }

  // 空气墙：沿表演区四周。机器人穿出墙的部分，用"只显示墙外"的红色副本盖在身上。
  const inPlanes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0), new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0), new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)]
  const outPlanes = inPlanes.map(p => new THREE.Plane(p.normal.clone().negate(), 0))
  function setPlanes(L, W) {
    const d = [L / 2, L / 2, W / 2, W / 2]
    inPlanes.forEach((p, i) => { p.constant = d[i]; outPlanes[i].constant = -d[i] })
  }
  let floorKey = '', robotKey = '', trailKey = '', viewKey = '', envKey = ''
  let robots = [], trailObjs = [], airG = null, st = null
  let lightKey = '', lightObjs = []
  let scaleNow = 600

  function disposeGroup(g) {
    g.children.slice().forEach(o => {
      if (o.geometry) o.geometry.dispose()
      if (o.material && o.material.map) o.material.map.dispose()
      g.remove(o)
    })
  }
  function buildFloor(L, W, H, mode) {
    disposeGroup(sceneG)
    if (mode === 'none') { // 无需场地：不限制空间，只有一块无边界的地面点阵，没有表演区和空气墙
      setPlanes(1e5, 1e5); airG = null
      const p = [], c = [], a = []
      for (let x = -24; x <= 24; x++) for (let z = -16; z <= 16; z++) { p.push(x, 0, z); c.push(0.3, 0.6, 0.9); a.push(Math.max(0.08, 0.5 - Math.hypot(x / 24, z / 16) * 0.45)) }
      sceneG.add(cloud(p, c, 0.07, a, dotMat()))
      const ax = new THREE.AxesHelper(2); ax.position.set(0, 0.01, 0); sceneG.add(ax)
      return
    }
    setPlanes(L, W)
    const span = Math.max(L, W), margin = span * 0.45
    let step = 1
    while (((L + 2 * margin) / step) * ((W + 2 * margin) / step) > 14000) step *= 2
    const p = [], c = [], a = []
    const gx = Math.ceil((L / 2 + margin) / step), gz = Math.ceil((W / 2 + margin) / step)
    for (let i = -gx; i <= gx; i++) for (let j = -gz; j <= gz; j++) {
      const x = i * step, z = j * step
      const inside = Math.abs(x) <= L / 2 + 1e-6 && Math.abs(z) <= W / 2 + 1e-6
      const d = Math.max(0, Math.abs(x) - L / 2, Math.abs(z) - W / 2)
      p.push(x, 0, z)
      if (inside) { c.push(1, 0.85, 0.35); a.push(0.8) } else { c.push(0.25, 0.55, 0.85); a.push(Math.max(0.08, 0.38 - d / (margin * 1.2))) }
    }
    sceneG.add(cloud(p, c, step === 1 ? 0.07 : 0.1, a, dotMat()))
    const bp = [], bc = [], ba = []
    const edge = (x0, z0, x1, z1) => {
      const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.12))
      for (let k = 0; k <= n; k++) { const t = k / n; bp.push(x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t); bc.push(1, 0.82, 0.3); ba.push(1) }
    }
    edge(-L / 2, -W / 2, L / 2, -W / 2); edge(L / 2, -W / 2, L / 2, W / 2); edge(L / 2, W / 2, -L / 2, W / 2); edge(-L / 2, W / 2, -L / 2, -W / 2)
    sceneG.add(cloud(bp, bc, 0.09, ba, dotMat()))
    // 表演限制区：半透明黄色填充 + 外圈柔光，一眼看出机器人能站的范围
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(L, W), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.58, depthWrite: false, side: THREE.DoubleSide }))
    fill.rotation.x = -Math.PI / 2; fill.position.y = 0.004; fill.renderOrder = -1
    sceneG.add(fill)
    // 空气墙：沿黄色区域四周立起的半透明墙，顶边一圈亮线
    airG = new THREE.Group(); sceneG.add(airG)
    const wallMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide })
    ;[[0, -W / 2, L, 0], [0, W / 2, L, 0], [-L / 2, 0, W, Math.PI / 2], [L / 2, 0, W, Math.PI / 2]].forEach(([x, z, w, ry]) => {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wallMat)
      q.position.set(x, H / 2, z); q.rotation.y = ry; q.renderOrder = -1; airG.add(q)
    })
    const top = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]].map(q => new THREE.Vector3(q[0], H, q[1]))), new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.45 }))
    airG.add(top)
    // 坐标轴放在场地左前角（红 X 向右，蓝 Z 向观众席，绿 Y 向上），跟参考图一样
    const axes = new THREE.AxesHelper(Math.min(2, span / 4))
    axes.position.set(-L / 2, 0.01, W / 2)
    sceneG.add(axes)
    // 尺寸刻度：前边和左边按 1/2/5 米一个亮点
    const tp = [], tc = [], ta = []
    const tick = span > 30 ? 5 : span > 12 ? 2 : 1
    for (let x = -L / 2; x <= L / 2 + 1e-6; x += tick) { tp.push(x, 0, W / 2); tc.push(1, 1, 1); ta.push(1) }
    for (let z = -W / 2; z <= W / 2 + 1e-6; z += tick) { tp.push(-L / 2, 0, z); tc.push(1, 1, 1); ta.push(1) }
    sceneG.add(cloud(tp, tc, 0.16, ta, dotMat()))
  }
  // 周围环境点云：墙、看台（阶梯）、保障区方块、入口立柱、地面分区色点；按高度渐变着色，像扫描出来的场景
  function buildEnv(env) {
    disposeGroup(envG)
    if (!env) return
    seed = 5
    const p = [], c = [], a = [], sz = []
    const push = (x, y, z, col, al, size) => { p.push(x + (rnd() - 0.5) * 0.05, y, z + (rnd() - 0.5) * 0.05); c.push(col[0], col[1], col[2]); a.push(al); sz.push(size) }
    const b = env.bounds, area = (b.x1 - b.x0) * (b.y1 - b.y0)
    const step = Math.max(0.28, Math.sqrt(area / 26000))
    const hc = h => ramp(Math.max(0, Math.min(1, h / 4)))
    const perf = env.perf // 表演区矩形（米，相对中心）
    const distPerf = (x, y) => Math.max(0, perf.x0 - x, x - perf.x1, perf.y0 - y, y - perf.y1)
    env.items.forEach(it => {
      const xs = it.poly.map(q => q[0]), ys = it.poly.map(q => q[1])
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
      const col = hexRgb(it.color || '#94a3b8')
      for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) {
        if (!inPoly(x, y, it.poly)) continue
        if (it.kind === 'viewing') { // 看台：离表演区越远越高，一级一级的
          const h = Math.min(2.2, Math.floor(distPerf(x, y) / 0.9) * 0.28)
          push(x, h, y, h > 0.05 ? hc(h * 1.6) : col, 0.45, 0.05)
        } else if (it.kind === 'block') { // 保障区：方块，顶面 + 侧面
          push(x, it.h, y, hc(it.h), 0.45, 0.05)
        } else if (it.kind === 'perf') { /* 表演区由地面点阵画 */ } else push(x, 0, y, col, 0.4, 0.05)
      }
      if (it.kind === 'block' || it.kind === 'post') {
        for (let i = 0; i < it.poly.length; i++) {
          const q0 = it.poly[i], q1 = it.poly[(i + 1) % it.poly.length]
          const n = Math.max(1, Math.ceil(Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) / step))
          for (let k = 0; k <= n; k++) {
            const x = q0[0] + (q1[0] - q0[0]) * k / n, y = q0[1] + (q1[1] - q0[1]) * k / n
            for (let h = 0; h <= it.h; h += 0.26) push(x, h, y, hc(h), 0.6, 0.05)
          }
        }
      }
      if (it.kind === 'perf') { // 真实表演区轮廓（多边形）
        for (let i = 0; i < it.poly.length; i++) {
          const q0 = it.poly[i], q1 = it.poly[(i + 1) % it.poly.length]
          const n = Math.max(2, Math.ceil(Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) / 0.15))
          for (let k = 0; k <= n; k++) push(q0[0] + (q1[0] - q0[0]) * k / n, 0.01, q0[1] + (q1[1] - q0[1]) * k / n, [1, 0.8, 0.3], 0.9, 0.09)
        }
      }
    })
    // 围墙：四周立起来，越高越偏黄
    const wallH = env.wallH || 3.6
    const edges = [[b.x0, b.y0, b.x1, b.y0, env.open === 'front' ? 1 : 0], [b.x1, b.y0, b.x1, b.y1, 0], [b.x1, b.y1, b.x0, b.y1, env.open === 'front' ? 2 : 0], [b.x0, b.y1, b.x0, b.y0, 0]]
    edges.forEach(([ax, ay, bx, by, skip]) => {
      if (skip === 2) return
      const len = Math.hypot(bx - ax, by - ay), n = Math.max(2, Math.ceil(len / Math.max(step, 0.3)))
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n
        for (let h = 0; h <= wallH; h += 0.3) push(x, h, y, hc(h), 0.4 + 0.3 * h / wallH, 0.05)
      }
    })
    envG.add(cloud(p, c, sz, a, dotMat()))
  }
  function buildRobots(list) {
    disposeGroup(dynG); robots = []; trailObjs = []
    list.forEach((r) => {
      const grp = new THREE.Group()
      const { body, figColor } = makeBody(r, FIG, outPlanes); grp.add(body)
      grp.add(groundGlow(ringColor(r, FIG, figColor)))
      const label = labelSprite(r.label, r.color, r.status === 'raw'); label.scale.set(0.5, 0.5, 1); label.position.set(0, (FIG !== 'robot' || r.status === 'raw' ? 1.7 : r.heightM) + 0.4, 0); grp.add(label)
      dynG.add(grp)
      robots.push({ grp, label, body, mats: body.userData.allMats, red: body.userData.red })
    })
  }
  function buildTrails(trails) {
    trailObjs.forEach(o => { dynG.remove(o); o.geometry.dispose() }); trailObjs = []
    trails.forEach(t => {
      const pts = t.pts; if (!pts || pts.length < 2) return
      const lens = [0]; for (let k = 1; k < pts.length; k++) lens.push(lens[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]))
      const total = lens[lens.length - 1]; if (total < 0.05) return
      const rgb = hexRgb(t.color), p = [], c = [], a = []
      const n = Math.max(6, Math.ceil(total / 0.1))
      for (let s = 0; s <= n; s++) {
        const d = total * s / n; let k = 1
        while (k < pts.length - 1 && lens[k] < d) k++
        const f = lens[k] - lens[k - 1] ? (d - lens[k - 1]) / (lens[k] - lens[k - 1]) : 0
        p.push(pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, 0.02, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f)
        c.push(...rgb); a.push(0.12 + 0.88 * s / n)
      }
      const o = cloud(p, c, 0.1, a, dotMat()); dynG.add(o); trailObjs.push(o)
    })
  }
  // 灯具 + 光束 + 地面光斑 + 一盏真正的聚光灯（照到机器人身上会染色）
  // 图案光斑的贴图（按图案编号各做一张，地面上的光斑里是图案的线条）
  const goboTexes = {}
  const goboTex = idx => goboTexes[idx] || (goboTexes[idx] = new THREE.CanvasTexture(goboCanvas(idx)))
  function buildLights(list) {
    disposeGroup(lightsG); lightObjs = []
    const blend = LIGHT ? THREE.NormalBlending : THREE.AdditiveBlending
    list.forEach(l => {
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2b3445, metalness: 0.5, roughness: 0.4, emissive: 0x000000 })
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 0.3, 18), bodyMat)
      const beamMat = new THREE.ShaderMaterial({ vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: blend })
      const beam = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 40, 1, true), beamMat)
      beam.renderOrder = 3
      // 染色光落在地上用「正常」混合（按透明度把颜色铺上去），不用叠加：叠加会让几盏灯重叠处和亮黄色的表演区一起烧成白色，看不出灯光是什么颜色
      const spotMat = new THREE.MeshBasicMaterial({ map: washTex(), transparent: true, depthWrite: false, blending: THREE.NormalBlending })
      const spot = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), spotMat)
      spot.rotation.x = -Math.PI / 2; spot.renderOrder = 2
      const spotG = new THREE.Group(); spotG.add(spot)
      const sl = new THREE.SpotLight(0xffffff, 0, 0, 0.3, 1, 0) // 半影拉满：泛光照到物体上没有硬边
      const label = labelSprite(l.label, '#f5b942'); label.scale.set(0.36, 0.36, 1)
      // 图案光是另一路：更窄更亮的光束 + 带图案的地面光斑，跟染色光分开画
      const patBeamMat = new THREE.ShaderMaterial({ vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: blend })
      const patBeam = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 40, 1, true), patBeamMat); patBeam.renderOrder = 4
      const patSpotMat = new THREE.MeshBasicMaterial({ map: goboTex(1), transparent: true, depthWrite: false, blending: blend })
      const patSpot = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), patSpotMat); patSpot.rotation.x = -Math.PI / 2; patSpot.renderOrder = 3
      const patG = new THREE.Group(); patG.add(patSpot)
      lightsG.add(body, beam, spotG, sl, sl.target, label, patBeam, patG)
      lightObjs.push({ body, bodyMat, beam, beamMat, spotG, spot, spotMat, sl, label, patBeam, patBeamMat, patG, patSpot, patSpotMat })
    })
  }
  const _P = new THREE.Vector3(), _T = new THREE.Vector3(), _D = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0), _C = new THREE.Color(), _PC = new THREE.Color(), _N = new THREE.Vector3()
  function updateLights(list, show) {
    list.forEach((l, i) => {
      const o = lightObjs[i]; if (!o) return
      _P.set(l.x, l.h, l.y); _T.set(l.tx, 0, l.ty)
      _D.copy(_P).sub(_T); const len = Math.max(0.01, _D.length()); _D.divideScalar(len)
      const on = show && l.bright > 0.01
      const washOn = on && l.layer !== 'pattern' // 只开图案光时，主光束就是图案光的，染色那一路不画
      const patOn = show && !!l.pat && l.pat.bright > 0.01
      _C.setRGB(l.color[0] / 255, l.color[1] / 255, l.color[2] / 255)
      o.body.position.copy(_P); o.body.quaternion.setFromUnitVectors(_Y, _D)
      o.bodyMat.emissive.copy(_C).multiplyScalar(on ? 0.9 * l.bright : 0)
      const r = len * Math.tan(l.deg / 2 * Math.PI / 180)
      o.beam.visible = washOn
      o.beam.position.copy(_P).add(_T).multiplyScalar(0.5)
      o.beam.quaternion.setFromUnitVectors(_Y, _D) // 锥尖（+Y）朝灯
      o.beam.scale.set(r, len, r)
      o.beamMat.uniforms.uColor.value.copy(_C)
      o.beamMat.uniforms.uAlpha.value = (LIGHT ? 0.09 : 0.06) * l.bright // 染色光不聚焦：只留一层很淡的雾感，不画成一束光柱
      o.spotG.visible = washOn
      o.spotG.position.set(l.tx, 0.02, l.ty)
      o.spotG.rotation.y = Math.atan2(-(l.ty - l.y), l.tx - l.x) // 椭圆长轴顺着光照过来的方向
      o.spot.scale.set(l.rx, l.ry, 1)
      o.spotMat.color.copy(_C); o.spotMat.opacity = Math.min(1, 0.5 * l.bright) // 黄色表演区本身很亮，叠太多会发白、看不出颜色
      o.sl.visible = on
      o.sl.position.copy(_P); o.sl.target.position.copy(_T); o.sl.target.updateMatrixWorld()
      o.sl.color.copy(_C); o.sl.intensity = 5 * l.bright; o.sl.angle = Math.min(1.2, l.deg / 2 * Math.PI / 180 * 1.15)
      o.label.position.set(l.x, l.h + 0.42, l.y)
      o.patBeam.visible = patOn; o.patG.visible = patOn
      if (patOn) {
        const pt = l.pat, jit = pt.shake ? 0.08 : 0, tt = performance.now() / 1000
        const jx = jit * Math.sin(tt * 38), jz = jit * Math.cos(tt * 31)
        _PC.setRGB(pt.color[0] / 255, pt.color[1] / 255, pt.color[2] / 255)
        _N.set(l.tx + jx, 0, l.ty + jz)
        _D.copy(_P).sub(_N); const len2 = Math.max(0.01, _D.length()); _D.divideScalar(len2)
        const r2 = len2 * Math.tan(pt.deg / 2 * Math.PI / 180)
        o.patBeam.position.copy(_P).add(_N).multiplyScalar(0.5)
        o.patBeam.quaternion.setFromUnitVectors(_Y, _D)
        o.patBeam.scale.set(r2, len2, r2)
        o.patBeamMat.uniforms.uColor.value.copy(_PC)
        o.patBeamMat.uniforms.uAlpha.value = (LIGHT ? 0.55 : 0.5) * pt.bright
        const sq = Math.sqrt(pt.rx / Math.max(0.01, pt.ry))
        o.patG.position.set(l.tx + jx, 0.035, l.ty + jz)
        o.patG.rotation.y = Math.atan2(-(l.ty - l.y), l.tx - l.x) + (pt.shake ? 0.25 * Math.sin(tt * 30) : 0)
        o.patSpot.scale.set(pt.ry * sq * 1.3, pt.ry * 1.3, 1)
        o.patSpotMat.map = goboTex(pt.idx)
        o.patSpotMat.color.copy(_PC); o.patSpotMat.opacity = Math.min(1, 0.9 * pt.bright)
      }
    })
  }
  function setView(name, L, W) {
    const span = Math.max(L, W)
    controls.target.set(0, 0.7, 0)
    if (name === 'top') camera.position.set(0, span * 0.95 + 2.5, span * 0.08)
    else if (name === 'back') camera.position.set(span * 0.3, span * 0.35 + 1.8, -W / 2 - span * 0.55 - 1.8)
    else camera.position.set(0, span * 0.3 + 1.6, W / 2 + span * 0.55 + 1.8) // 观众席：正前方略高
    controls.update()
  }
  const bar = document.createElement('div')
  bar.className = 'pc3d-bar'
  // 顺序：互斥的单选组放在一起（形象、视角、背景），可叠加的开关（空气墙、轨迹）放最后
  bar.innerHTML = '<span class="pc3d-seg" title="显示形象"><em class="pc3d-lab"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7" r="3.2"/><path d="M5 21v-3a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v3"/></svg>形象</em><button data-v="fig-robot" title="按每台的机型外形显示；还没重定向的先用灰色人形">机器人</button><button data-v="fig-human" title="全部用统一的灰色人形">人形</button><button data-v="fig-skeleton">骨架</button></span>'
    + '<span class="pc3d-seg" title="视角"><em class="pc3d-lab"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>视角</em><button data-v="front" class="on">观众席</button><button data-v="top">俯视</button><button data-v="back">侧后方</button></span>'
    + '<span class="pc3d-seg pc3d-layers" title="图层（可多选）"><em class="pc3d-lab"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>图层</em><button data-v="wall" title="显示/隐藏空气墙；打开后，机器人穿出墙的部分会变红"><i class="chk"></i>空气墙</button><button data-v="trail" title="显示/隐藏走位轨迹"><i class="chk"></i>轨迹</button><button data-v="light" class="on" title="显示/隐藏灯光：按地图灯位和灯光轨仿真每个时刻的光束"><i class="chk"></i>灯光</button></span>'
    + '<span class="pc3d-seg pc3d-env" title="环境"><em class="pc3d-lab"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>环境</em><button data-v="bg-dark">深色</button><button data-v="bg-light">浅色</button></span>'
  host.appendChild(bar)
  let showTrail = false, showWall = false, showLight = true
  const viewBtns = () => bar.querySelectorAll('[data-v="front"],[data-v="top"],[data-v="back"]')
  bar.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return
    const v = b.dataset.v
    if (v.startsWith('fig-')) { FIG = v.slice(4); try { localStorage.setItem('sim3d-figure', FIG) } catch { /* 无存储也能用 */ } markFig(); return }
    if (v === 'bg-dark' || v === 'bg-light') { LIGHT = v === 'bg-light'; try { localStorage.setItem('sim3d-theme', LIGHT ? 'light' : 'dark') } catch { /* 无存储也能用 */ } applyTheme(); return }
    if (v === 'wall') { showWall = !showWall; b.classList.toggle('on', showWall); return }
    if (v === 'trail') { showTrail = !showTrail; b.classList.toggle('on', showTrail); return }
    if (v === 'light') { showLight = !showLight; b.classList.toggle('on', showLight); return }
    viewBtns().forEach(x => x.classList.toggle('on', x === b))
    if (st) setView(v, st.L, st.W)
  })
  let markedFig = ''
  function markFig() {
    markedFig = FIG
    bar.querySelectorAll('[data-v^=fig-]').forEach(x => x.classList.toggle('on', x.dataset.v === 'fig-' + FIG)) }
  function applyTheme() {
    renderer.setClearColor(LIGHT ? 0xeef2f7 : 0x0a0f1d, 1)
    host.classList.toggle('light', LIGHT)
    materials.forEach(m => { m.blending = LIGHT ? THREE.NormalBlending : THREE.AdditiveBlending; m.uniforms.uLight.value = LIGHT ? 1 : 0; m.needsUpdate = true })
    bar.querySelectorAll('[data-v^=bg-]').forEach(x => x.classList.toggle('on', x.dataset.v === (LIGHT ? 'bg-light' : 'bg-dark')))
    lightKey = '' // 光束混合方式跟着深浅背景变，重建一次
  }
  // 右上角的提示：自上而下 场地信息 / 未重定向图例 / 操作提示，三条同一套样式（胶囊 + 前置小图标）
  const tips = document.createElement('div'); tips.className = 'pc3d-tips'; host.appendChild(tips)
  const mkTip = (cls) => { const d = document.createElement('div'); d.className = 'pc3d-tip ' + cls; tips.appendChild(d); return d }
  // 固定都有的排在上面（操作提示、场地信息），有条件才出现的排在下面（未重定向图例）
  const hint = mkTip('pc3d-hint'); hint.textContent = '左键旋转 · 滚轮缩放 · 右键平移 · 双击复位'
  const info = mkTip('pc3d-info')
  const legend = mkTip('pc3d-legend'); legend.style.display = 'none'
  renderer.domElement.addEventListener('dblclick', () => { bar.querySelector('[data-v="front"]').click() })

  function resize() {
    const w = host.clientWidth, h = host.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h; camera.updateProjectionMatrix()
    scaleNow = h * renderer.getPixelRatio() / (2 * Math.tan(camera.fov * Math.PI / 360))
    materials.forEach(m => { m.uniforms.uScale.value = scaleNow })
  }
  applyTheme()
  markFig()
  const ro = new ResizeObserver(resize); ro.observe(host)

  let raf = 0
  const t0 = performance.now()
  function frame() {
    raf = requestAnimationFrame(frame)
    if (!host.clientWidth || !host.clientHeight) return
    st = getState(); if (!st) return
    const fk = st.mode + st.L.toFixed(2) + 'x' + st.W.toFixed(2) + 'h' + st.wallH.toFixed(1)
    let fresh = false
    if (fk !== floorKey) { floorKey = fk; buildFloor(st.L, st.W, st.wallH, st.mode); fresh = true }
    const rk = st.robots.map(r => r.label + '/' + r.heightM + '/' + r.color + '/' + r.status + '/' + r.model).join('|') + '#' + FIG
    if (rk !== robotKey) { robotKey = rk; buildRobots(st.robots); fresh = true; trailKey = '' }
    const ek = st.env ? st.env.key : ''
    if (ek !== envKey) { envKey = ek; buildEnv(st.env); fresh = true }
    if (fresh) resize()
    const vk = st.mode + st.L.toFixed(2) + 'x' + st.W.toFixed(2)
    if (viewKey !== vk) {
      viewKey = vk
      const cur = [...viewBtns()].find(x => x.classList.contains('on'))
      setView(cur ? cur.dataset.v : 'front', st.L, st.W)
    }
    const tk = st.trailKey + '|' + fk
    if (tk !== trailKey) { trailKey = tk; buildTrails(st.trails) }
    trailObjs.forEach(o => { o.visible = showTrail })
    if (markedFig !== FIG) markFig()
    const wallOn = showWall && st.mode !== 'none'
    if (airG) airG.visible = wallOn
    robots.forEach(o => { o.red.visible = wallOn })
    const wb = bar.querySelector('[data-v=wall]'); if (wb) wb.classList.toggle('pc3d-hide', st.mode === 'none')
    const lights = st.lights || []
    const lk = lights.map(l => l.id + '/' + l.label).join('|')
    if (lk !== lightKey) { lightKey = lk; buildLights(lights) }
    updateLights(lights, showLight)
    const lb = bar.querySelector('[data-v=light]'); if (lb) lb.classList.toggle('pc3d-hide', !lights.length)
    const tt = (performance.now() - t0) / 1000
    st.robots.forEach((r, i) => {
      const o = robots[i]; if (!o) return
      o.grp.visible = !r.hidden
      o.grp.position.set(r.x, 0, r.y)
      o.grp.rotation.y = -(r.heading || 0) * Math.PI / 180
      o.grp.rotation.z = Math.sin(tt * 1.6 + i * 1.3) * 0.012
      const rad = Math.PI / 180, jn = o.body.userData.joints, ps = r.pose || {}, ov = r.over || {}
      if (jn) {
        jn.armL.rotation.z = -(ps.armL || 0) * rad; jn.armR.rotation.z = (ps.armR || 0) * rad
        jn.elbowL.rotation.x = (ps.elbowL || 0) * rad; jn.elbowR.rotation.x = (ps.elbowR || 0) * rad
        jn.hipL.rotation.x = (ps.hipL || 0) * rad; jn.hipR.rotation.x = (ps.hipR || 0) * rad
        jn.kneeL.rotation.x = -(ps.kneeL || 0) * rad; jn.kneeR.rotation.x = -(ps.kneeR || 0) * rad
        jn.bow.rotation.x = -(ps.bow || 0) * rad
        const mm = o.body.userData.mats, bs = o.body.userData.base, RED = 0xef2b2b
        const paint = (key, bad) => { mm[key].color.set(bad ? RED : bs[key]); mm[key].emissive.set(bad ? RED : bs[key]); mm[key].emissiveIntensity = bad ? 0.55 : (key.startsWith('leg') ? 0.02 : 0.12) }
        paint('armL', ov.armL || ov.elbowL); paint('armR', ov.armR || ov.elbowR)
        paint('legL', ov.hipL || ov.kneeL); paint('legR', ov.hipR || ov.kneeR); paint('torso', ov.bow)
      }
      const op = st.selected < 0 || st.selected === i ? 1 : 0.35
      o.mats.forEach(mm => { mm.opacity = op })
      o.label.scale.setScalar(st.selected === i ? 0.62 : 0.46)
    })
    // 并排对比时窗口变窄：先藏右上角的场地信息和操作提示，免得压住工具条
    bar.classList.toggle('narrow', host.clientWidth < 640)
    bar.style.maxWidth = Math.max(280, host.clientWidth - tips.offsetWidth - 32) + 'px' // 工具条给右上角的提示让出位置，放不下就折行
    hint.style.display = host.clientWidth < 720 ? 'none' : ''
    const anyRaw = st.robots.some(r => r.status === 'raw'), anyOver = st.robots.some(r => r.over && Object.keys(r.over).length)
    legend.style.display = anyRaw ? '' : 'none'
    legend.textContent = '未重定向：灰色人形演原始动作'
    info.textContent = (st.mode === 'none' ? '无需场地 · 不限制空间' : (st.mode === 'size' ? '模拟场地 ' : '场地 ') + `${st.L.toFixed(1)} × ${st.W.toFixed(1)} m`) + ` · ${st.robots.length} 台` + (lights.length ? ` · ${lights.length} 盏灯` : '')
    controls.update()
    renderer.render(scene, camera)
  }
  frame()

  return () => {
    cancelAnimationFrame(raf); ro.disconnect(); controls.dispose()
    disposeGroup(sceneG); disposeGroup(dynG); disposeGroup(envG); disposeGroup(lightsG); renderer.dispose()
    host.innerHTML = ''
  }
}
