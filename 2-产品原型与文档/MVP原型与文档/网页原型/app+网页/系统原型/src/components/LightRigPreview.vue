<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import { lightStatesAt, footprint, adaptScene, DEMO_BPM, PATTERNS } from '../lib/lightSim'
import { goboCanvas } from '../lib/gobo'

// 灯光效果的「实物模拟」：舞台上方的桁架挂四盏摇头灯，按编辑框里正在选的效果实时动起来——
// 灯头转向哪、光束什么颜色、多亮、闪不闪，都跟真灯一样。跟场地和灯位无关（没放灯位也能看），
// 所以用一套固定的标准舞台：8 × 5 m，左右各一盏，吊挂在 4.2 m。
// 效果本身的计算直接用 lib/lightSim（跟节目预览是同一套），这里只负责画。
const props = defineProps({
  scene: { type: Object, required: true }, // 编辑框里的灯光场景（响应式，每帧读最新值）
  lane: { type: String, default: 'all' }, // 这一段所在的灯组：左侧 / 右侧… 只有组里的灯会亮
  caps: { type: Object, default: null }, // 这组灯具的能力：没有的效果按替代效果放，和节目预览一致
})

const L = 8, W = 5, PX = 50, HANG = 4.2
const demoMap = {
  id: 'rig', naturalW: L * PX, naturalH: W * PX, siteLength: L, siteWidth: W, rotation: 0, corrections: [], lights: [],
  zones: [{ id: 'z', type: 'performance', tool: 'rect', points: [[0, 0], [L * PX, 0], [L * PX, W * PX], [0, W * PX]] }],
}
const demoLights = [
  { id: 'D1', name: '左一', x: 0.9, y: 2.4, height: HANG, mount: 'hang' },
  { id: 'D2', name: '左二', x: 2.9, y: 2.4, height: HANG, mount: 'hang' },
  { id: 'D3', name: '右一', x: 5.1, y: 2.4, height: HANG, mount: 'hang' },
  { id: 'D4', name: '右二', x: 7.1, y: 2.4, height: HANG, mount: 'hang' },
]

const host = ref(null)
const cv = ref(null)
// 画面角上的图案光标识：当前几号图案、什么颜色（图案光斑在地面上被压得很扁，细节看不清，这里给个清楚的）
const legend = ref(null)
let legendKey = ''
const patGlyph = idx => (PATTERNS.find(x => x.key === idx) || PATTERNS[0]).glyph
const playing = ref(!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches))
let stop = () => {}

function togglePlay() { playing.value = !playing.value }

onMounted(() => {
  const renderer = new THREE.WebGLRenderer({ canvas: cv.value, antialias: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  renderer.setClearColor(0x070a14, 1)
  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x070a14, 11, 24)
  const camera = new THREE.PerspectiveCamera(40, 1.4, 0.1, 60)
  // 补光：灯在暗场里本来就不太看得见，给一点冷色的环境光和正面光，让灯具、桁架的轮廓能看清，又不盖过彩色光束
  scene.add(new THREE.AmbientLight(0x9aa6c8, 0.9))
  const fill = new THREE.DirectionalLight(0xbac4e0, 1.1); fill.position.set(3, 7, 12); scene.add(fill)

  const disposables = []
  const track = o => { disposables.push(o); return o }
  const mat = (opts, std = true) => track(std ? new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.25, ...opts }) : new THREE.MeshBasicMaterial(opts))
  const geo = g => track(g)

  // ---- 场地：地面 + 舞台台面 + 后墙 ----
  const floor = new THREE.Mesh(geo(new THREE.PlaneGeometry(26, 16)), mat({ color: 0x141a2a, roughness: 0.9, metalness: 0.05 }))
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)
  const deck = new THREE.Mesh(geo(new THREE.PlaneGeometry(L, W)), mat({ color: 0x232c44, roughness: 0.8, metalness: 0.1 }))
  deck.rotation.x = -Math.PI / 2; deck.position.y = 0.01
  scene.add(deck)
  const edge = new THREE.LineLoop(
    geo(new THREE.BufferGeometry().setFromPoints([[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]].map(p => new THREE.Vector3(p[0], 0.02, p[1])))),
    track(new THREE.LineBasicMaterial({ color: 0xe0a21a, transparent: true, opacity: 0.55 })),
  )
  scene.add(edge)
  const wall = new THREE.Mesh(geo(new THREE.PlaneGeometry(26, 9)), mat({ color: 0x0d1220, roughness: 1, metalness: 0 }))
  wall.position.set(0, 4.5, -W / 2 - 0.8)
  scene.add(wall)

  // ---- 桁架 ----
  const LAMP_SCALE = 1.45 // 灯具按实物比例画会太小，放大一点才看得清灯头怎么转
  const trussY = HANG + 0.88
  const truss = new THREE.Mesh(geo(new THREE.BoxGeometry(L + 1.6, 0.09, 0.09)), mat({ color: 0x9aa3b8, metalness: 0.5, roughness: 0.4 }))
  truss.position.set(0, trussY, 0.1)
  scene.add(truss)
  ;[-1, 1].forEach(s => {
    const post = new THREE.Mesh(geo(new THREE.BoxGeometry(0.08, trussY, 0.08)), mat({ color: 0x7b849a, metalness: 0.5, roughness: 0.5 }))
    post.position.set(s * (L / 2 + 0.8), trussY / 2, 0.1)
    scene.add(post)
  })

  // ---- 摇头灯：底座 → 摇臂（水平转）→ 灯头（俯仰） ----
  const spotTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.3, 'rgba(255,255,255,.78)'); gr.addColorStop(0.55, 'rgba(255,255,255,.4)'); gr.addColorStop(0.8, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
    return track(new THREE.CanvasTexture(c))
  })()
  const BEAM_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
  const BEAM_FRAG = 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main() { gl_FragColor = vec4(uColor, uAlpha * (0.1 + 0.9 * vUv.y * vUv.y)); }'
  const coneGeo = geo(new THREE.ConeGeometry(1, 1, 48, 1, true))
  const metal = mat({ color: 0x5b667f, metalness: 0.45, roughness: 0.45 })
  const metalDark = mat({ color: 0x343d54, metalness: 0.45, roughness: 0.5 })

  // 图案光斑的贴图：按图案编号各做一张（地面上投出来的光斑里是图案的线条）
  const goboTexes = {}
  const goboTex = idx => goboTexes[idx] || (goboTexes[idx] = track(new THREE.CanvasTexture(goboCanvas(idx))))
  const lamps = demoLights.map(l => {
    const g = new THREE.Group()
    g.position.set(l.x - L / 2, HANG, l.y - W / 2)
    g.scale.setScalar(LAMP_SCALE)
    scene.add(g)
    const base = new THREE.Mesh(geo(new THREE.BoxGeometry(0.34, 0.1, 0.3)), metalDark); base.position.y = 0.55; g.add(base)
    const neck = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 12)), metalDark); neck.position.y = 0.44; g.add(neck)
    const pan = new THREE.Group(); g.add(pan)
    const bar = new THREE.Mesh(geo(new THREE.BoxGeometry(0.56, 0.05, 0.13)), metal); bar.position.y = 0.3; pan.add(bar)
    ;[-1, 1].forEach(s => {
      const arm = new THREE.Mesh(geo(new THREE.BoxGeometry(0.045, 0.34, 0.11)), metal); arm.position.set(s * 0.255, 0.13, 0); pan.add(arm)
      const pivot = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 14)), metalDark); pivot.rotation.z = Math.PI / 2; pivot.position.set(s * 0.255, 0, 0); pan.add(pivot)
    })
    const tilt = new THREE.Group(); pan.add(tilt)
    const body = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.17, 0.2, 0.34, 28)), metal); tilt.add(body)
    ;[0.1, 0.17].forEach(y => { const fin = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.215, 0.215, 0.02, 28)), metalDark); fin.position.y = y; tilt.add(fin) })
    const bezel = new THREE.Mesh(geo(new THREE.TorusGeometry(0.168, 0.018, 10, 32)), metalDark); bezel.rotation.x = Math.PI / 2; bezel.position.y = -0.172; tilt.add(bezel)
    const lensMat = mat({ color: 0x0a0d14 }, false)
    const lens = new THREE.Mesh(geo(new THREE.CircleGeometry(0.155, 32)), lensMat); lens.rotation.x = Math.PI / 2; lens.position.y = -0.176; tilt.add(lens)

    const beamMat = track(new THREE.ShaderMaterial({ vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }))
    const beam = new THREE.Mesh(coneGeo, beamMat); beam.renderOrder = 3; scene.add(beam)
    const spotMat = mat({ map: spotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }, false)
    const spot = new THREE.Mesh(geo(new THREE.PlaneGeometry(2, 2)), spotMat); spot.rotation.x = -Math.PI / 2; spot.renderOrder = 2
    const spotG = new THREE.Group(); spotG.add(spot); scene.add(spotG)
    const sl = new THREE.SpotLight(0xffffff, 0, 0, 0.3, 1, 0)
    scene.add(sl, sl.target)
    // 图案光是另一路：更窄更亮的光束 + 地面上带图案的光斑，跟染色光（宽而柔的一片）分开画
    const patBeamMat = track(new THREE.ShaderMaterial({ vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }))
    const patBeam = new THREE.Mesh(coneGeo, patBeamMat); patBeam.renderOrder = 4; scene.add(patBeam)
    const patSpotMat = mat({ map: goboTex(1), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }, false)
    const patSpot = new THREE.Mesh(geo(new THREE.PlaneGeometry(2, 2)), patSpotMat); patSpot.rotation.x = -Math.PI / 2; patSpot.renderOrder = 3
    const patG = new THREE.Group(); patG.add(patSpot); scene.add(patG)
    return { l, g, pan, tilt, lensMat, beam, beamMat, spot, spotG, spotMat, sl, patBeam, patBeamMat, patSpot, patSpotMat, patG }
  })

  // ---- 每帧：算效果 → 摆灯头、光束、光斑 ----
  const _P = new THREE.Vector3(), _T = new THREE.Vector3(), _D = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0), _C = new THREE.Color(), _PC = new THREE.Color(), _T2 = new THREE.Vector3()
  let t0 = performance.now(), held = 0, last = performance.now(), raf = 0
  function frame(now) {
    raf = requestAnimationFrame(frame)
    if (playing.value) held += (now - last) / 1000
    last = now
    const lane = props.lane || 'all'
    // 「参与的灯」选的是真实灯位的编号，对不上这里的两盏示意灯，这里只按灯组（左侧 / 右侧…）分
    const cue = { id: 1, t: 0, dur: 1e6, fade: 0, lane, scene: { ...adaptScene(props.scene, props.caps, demoLights.length), lights: null } }
    const states = lightStatesAt([cue], held, demoMap, demoLights, [lane])
    lamps.forEach((o, i) => {
      const st = states[i]; if (!st) return
      const tx = st.x - L / 2, tz = st.y - W / 2
      o.g.updateMatrixWorld(true)
      _P.set(0, 0, 0); o.g.localToWorld(_P)
      _T.set(tx, 0, tz)
      _D.copy(_T).sub(_P)
      const hh = Math.hypot(_D.x, _D.z), dist = _D.length()
      _D.divideScalar(Math.max(0.01, dist))
      o.pan.rotation.y = Math.atan2(_D.x, _D.z)
      o.tilt.rotation.x = -Math.atan2(hh, -_D.y)
      // 两路光分开：染色光（宽而柔）+ 图案光（窄而亮、光斑里有图案）。只开图案光时，st 的亮度 / 颜色就是图案光的，染色那一路不画。
      const layer = st.layer || 'wash', pat = st.pat
      const on = st.bright > 0.01
      const washOn = layer !== 'pattern' && on
      const patOn = !!pat && pat.bright > 0.01
      _C.setRGB(st.color[0] / 255, st.color[1] / 255, st.color[2] / 255)
      o.lensMat.color.copy(_C).multiplyScalar(on ? 0.25 + 0.75 * st.bright : 0.04)
      // 光束：锥尖在镜头，锥底落在地上的照射点
      const lens = _P.clone().addScaledVector(_D, 0.176 * LAMP_SCALE)
      const len = Math.max(0.1, lens.distanceTo(_T))
      const r = len * Math.tan(st.deg / 2 * Math.PI / 180)
      o.beam.visible = washOn
      o.beam.position.copy(lens).add(_T).multiplyScalar(0.5)
      o.beam.quaternion.setFromUnitVectors(_Y, lens.clone().sub(_T).normalize())
      o.beam.scale.set(r, len, r)
      o.beamMat.uniforms.uColor.value.copy(_C)
      o.beamMat.uniforms.uAlpha.value = 0.07 * st.bright // 染色光是不聚焦的泛光：只留一层很淡的雾感
      // 地面光斑 + 真正的聚光灯（会把舞台和后墙照亮、染色）
      const f = footprint(o.l, st)
      o.spotG.visible = washOn
      o.spotG.position.set(tx, 0.03, tz)
      o.spotG.rotation.y = Math.atan2(-(tz - (o.l.y - W / 2)), tx - (o.l.x - L / 2))
      o.spot.scale.set(f.rx, f.ry, 1)
      o.spotMat.color.copy(_C); o.spotMat.opacity = Math.min(1, 0.55 * st.bright)
      o.sl.visible = on
      o.sl.position.copy(lens); o.sl.target.position.copy(_T); o.sl.target.updateMatrixWorld()
      o.sl.color.copy(_C); o.sl.intensity = 6 * st.bright
      o.sl.angle = Math.min(1.2, st.deg / 2 * Math.PI / 180 * 1.2)
      // 图案光：抖动时光斑在地上轻轻晃，图案自动切换时贴图跟着换
      o.patBeam.visible = patOn; o.patG.visible = patOn
      if (patOn) {
        const jit = pat.shake ? 0.1 : 0
        const jx = jit * Math.sin(held * 38), jz = jit * Math.cos(held * 31)
        _T2.set(tx + jx, 0, tz + jz)
        _PC.setRGB(pat.color[0] / 255, pat.color[1] / 255, pat.color[2] / 255)
        const len2 = Math.max(0.1, lens.distanceTo(_T2)), r2 = len2 * Math.tan(pat.deg / 2 * Math.PI / 180)
        o.patBeam.position.copy(lens).add(_T2).multiplyScalar(0.5)
        o.patBeam.quaternion.setFromUnitVectors(_Y, lens.clone().sub(_T2).normalize())
        o.patBeam.scale.set(r2, len2, r2)
        o.patBeamMat.uniforms.uColor.value.copy(_PC)
        o.patBeamMat.uniforms.uAlpha.value = 0.5 * pat.bright
        const fp = footprint(o.l, { x: st.x, y: st.y, deg: pat.deg })
        o.patG.position.set(tx + jx, 0.035, tz + jz)
        o.patG.rotation.y = Math.atan2(-(tz - (o.l.y - W / 2)), tx - (o.l.x - L / 2)) + (pat.shake ? 0.25 * Math.sin(held * 30) : 0)
        // 地面光斑斜着看会被压得很扁、图案就认不出来：这里只保留一半的拉伸，并整体放大一点
        const sq = Math.sqrt(fp.rx / Math.max(0.01, fp.ry))
        o.patSpot.scale.set(fp.ry * sq * 1.35, fp.ry * 1.35, 1)
        o.patSpotMat.map = goboTex(pat.idx)
        o.patSpotMat.color.copy(_PC); o.patSpotMat.opacity = Math.min(1, 0.95 * pat.bright)
      }
    })
    // 图案光标识：取第一盏亮着图案光的灯
    const lp = states.find(x => x.pat && x.pat.bright > 0.01)
    const key = lp ? `${lp.pat.idx}|${lp.pat.color.map(v => Math.round(v)).join(',')}|${lp.pat.shake}` : ''
    if (key !== legendKey) {
      legendKey = key
      legend.value = lp ? { idx: lp.pat.idx, hex: `rgb(${lp.pat.color.map(v => Math.round(v)).join(',')})`, shake: lp.pat.shake } : null
    }
    renderer.render(scene, camera)
  }
  const resize = () => {
    const w = host.value.clientWidth, h = host.value.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h; camera.updateProjectionMatrix()
    // 不管画布多宽多窄，都要把桁架（宽约 10.4 m）和两盏灯（到 5.4 m 高）完整框进来，所以按宽高比推镜头距离
    const half = Math.tan(camera.fov / 2 * Math.PI / 180)
    const dist = Math.max(6.6 / (2 * half), 10.8 / (2 * half * camera.aspect))
    camera.position.set(0, 3.2, dist + 0.3)
    camera.lookAt(0, 2.3, 0)
  }
  const ro = new ResizeObserver(resize); ro.observe(host.value)
  resize()
  raf = requestAnimationFrame(frame)
  stop = () => {
    cancelAnimationFrame(raf); ro.disconnect()
    disposables.forEach(d => d.dispose && d.dispose())
    renderer.dispose()
  }
})
onBeforeUnmount(() => stop())
</script>

<template>
  <div class="rig" ref="host">
    <canvas ref="cv"></canvas>
    <div class="rig-legend" v-if="legend">
      <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path :d="patGlyph(legend.idx)" fill="none" :stroke="legend.hex" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
      <span>图案光 · 图案 {{ legend.idx }}{{ legend.shake ? ' · 抖动' : '' }}</span>
    </div>
    <button type="button" class="rig-play" :title="playing ? '暂停' : '播放'" :aria-label="playing ? '暂停' : '播放'" @click="togglePlay">
      <svg v-if="playing" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M5 3h2v10H5zM9 3h2v10H9z" fill="currentColor" /></svg>
      <svg v-else viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M5 3l8 5-8 5z" fill="currentColor" /></svg>
    </button>
    <div class="rig-cap">四灯效果预览{{ (scene.team && scene.team !== 'sync') || scene.rhythm === 'beat' ? ` · ${DEMO_BPM} BPM` : '' }}</div>
  </div>
</template>

<style scoped>
.rig { position: relative; height: 236px; border-radius: var(--ui-radius, 4px); overflow: hidden; background: #070a14; }
.rig canvas { display: block; width: 100%; height: 100%; }
.rig-legend { position: absolute; left: 8px; top: 8px; display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px 4px 6px; border-radius: var(--ui-radius, 4px); background: rgba(15, 23, 42, .7); color: #e2e8f0; font-size: 11px; pointer-events: none; }
.rig-play { position: absolute; right: 8px; bottom: 8px; width: 26px; height: 26px; border: 0; border-radius: 50%; background: rgba(15, 23, 42, .65); color: #e2e8f0; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
.rig-play:hover { background: rgba(37, 99, 235, .85); }
.rig-cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 14px 40px 7px 10px; font-size: 11px; color: rgba(226, 232, 240, .78); background: linear-gradient(0deg, rgba(7, 10, 20, .75), rgba(7, 10, 20, 0)); pointer-events: none; }
</style>
