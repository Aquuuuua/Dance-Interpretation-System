<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import * as THREE from 'three'
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import BvhPreviewTransport from './BvhPreviewTransport.vue'

const props = defineProps({
  text: { type: String, default: '' },
  generation: Boolean,
  externalTime: { type: Number, default: null },
  hideTransport: Boolean,
  darkScene: Boolean,
  groundOverlay: Boolean,
  linkedView: { type: Object, default: null },
})
const emit = defineEmits(['view-change', 'time-change', 'motion-frame'])
let interacting = false, applyingView = false
const canvas = ref(null)
const idleBackground = import.meta.env.BASE_URL + 'demo/motion-preview-background.png'
const playing = ref(true)
const time = ref(0)
const duration = ref(0)
const error = ref('')
const playable = computed(() => !!props.text && !error.value && duration.value > 0)
let renderer, scene, camera, controls, mixer, root, helper, grid, observer, themeObserver, raf
let torso, torsoBones, frameTimes, lastSample = 0
let placementMotion
const jointPosition = new THREE.Vector3()
const clock = new THREE.Clock()
const seconds = n => `${Number(n).toFixed(1)}s`

function addTorso(bones) {
  const byName = new Map(bones.map(bone => [bone.name.split(':').at(-1).toLowerCase().replace(/[^a-z]/g, ''), bone]))
  torsoBones = ['left', 'right', 'right', 'left'].map((side, index) => {
    const names = index < 2 ? ['arm', 'upperarm', 'shoulder'] : ['upleg', 'upperleg', 'thigh', 'hip']
    return names.map(name => byName.get(side + name) || byName.get(name + side)).find(Boolean)
  })
  if (!torsoBones.every(Boolean)) return
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3).setUsage(THREE.DynamicDrawUsage))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const material = new THREE.MeshBasicMaterial({
    color: 0x548db5, transparent: true, opacity: .22, side: THREE.DoubleSide, depthWrite: false,
  })
  torso = new THREE.Mesh(geometry, material)
  torso.frustumCulled = false
  scene.add(torso)
  updateTorso()
}

function updateTorso() {
  if (!torso) return
  root.updateWorldMatrix(true, true)
  const position = torso.geometry.getAttribute('position')
  torsoBones.forEach((bone, index) => {
    jointPosition.setFromMatrixPosition(bone.matrixWorld)
    position.setXYZ(index, jointPosition.x, jointPosition.y, jointPosition.z)
  })
  position.needsUpdate = true
}

function releaseMotion() {
  mixer?.stopAllAction()
  if (root) { mixer?.uncacheRoot(root); scene?.remove(root) }
  if (helper) { scene.remove(helper); helper.geometry.dispose(); helper.material.dispose() }
  if (grid) { scene.remove(grid); grid.geometry.dispose(); grid.material.dispose() }
  if (torso) { scene.remove(torso); torso.geometry.dispose(); torso.material.dispose() }
  if (placementMotion && props.groundOverlay) emit('motion-frame', null)
  placementMotion = null
  mixer = root = helper = grid = torso = torsoBones = null
}

function setTheme() {
  if (!scene) return
  const dark = props.darkScene || document.body.classList.contains('theme-dark')
  const workspaceSurface = canvas.value && getComputedStyle(canvas.value).getPropertyValue('--motion-editor-surface').trim()
  scene.background = new THREE.Color(workspaceSurface || (dark ? 0x0b1220 : 0xf4f7fb))
  if (helper) helper.material.color.set(dark ? 0x7db6ff : 0x3979c9)
  if (grid) grid.material.opacity = dark && !props.darkScene ? 0.3 : 0.18
  if (torso) torso.material.color.set(dark ? 0x79b8de : 0x548db5)
}

function resize() {
  if (!renderer || !canvas.value) return
  const { clientWidth: width, clientHeight: height } = canvas.value
  if (!width || !height) return
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
}

function applyView(view) {
  if (!view || !camera || !controls) return
  applyingView = true
  camera.position.fromArray(view.position)
  controls.target.fromArray(view.target)
  camera.zoom = view.zoom
  camera.updateProjectionMatrix()
  controls.update()
  applyingView = false
}

function shareView() {
  if (!interacting || applyingView) return
  emit('view-change', { position: camera.position.toArray(), target: controls.target.toArray(), zoom: camera.zoom })
}

function loadMotion() {
  if (!renderer) return
  releaseMotion()
  error.value = ''; time.value = 0; duration.value = 0; playing.value = true
  try {
    const result = new BVHLoader().parse(props.text)
    root = result.skeleton.bones[0]
    if (!root) throw new Error('文件中没有可预览的骨骼')
    scene.add(root)
    helper = new THREE.SkeletonHelper(root)
    scene.add(helper)
    const bones = result.skeleton.bones
    root.updateWorldMatrix(true, true)
    const restY = bones.map(bone => bone.matrixWorld.elements[13])
    // Common human BVH files use either meters or centimeters for joint offsets.
    const metersPerUnit = Math.max(...restY) - Math.min(...restY) >= 20 ? .01 : 1
    mixer = new THREE.AnimationMixer(root)
    mixer.clipAction(result.clip).play()
    lastSample = result.clip.duration
    frameTimes = result.clip.tracks[0]?.times
    duration.value = lastSample + (props.generation ? frameTimes?.[1] || 0 : 0)

    // Fit the full motion, so moving between files does not crop a different-sized skeleton.
    const box = new THREE.Box3(), point = new THREE.Vector3()
    for (let i = 0; i <= 12; i++) {
      mixer.setTime(lastSample * i / 12)
      root.updateWorldMatrix(true, true)
      root.traverse(bone => { bone.getWorldPosition(point); box.expandByPoint(point) })
    }
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3())
    if (props.generation) {
      const indices = new Map(bones.map((bone, index) => [bone, index]))
      placementMotion = {
        joints: bones, metersPerUnit,
        bones: bones.flatMap((bone, index) => indices.has(bone.parent) ? [[indices.get(bone.parent), index]] : []),
        floor: box.min.y * metersPerUnit,
      }
    }
    const extent = Math.max(size.x, size.y, size.z, 1)
    const fitSize = Math.max(size.y, size.x / Math.max(camera.aspect, 0.5), size.z, 1)
    const distance = fitSize / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.5
    camera.near = Math.max(0.001, distance / 1000); camera.far = distance * 30
    camera.position.set(center.x, center.y + extent * 0.08, center.z + distance)
    camera.updateProjectionMatrix()
    controls.target.copy(center); controls.update()
    grid = new THREE.GridHelper(extent * 2.5, 16, 0x7d8fa7, 0xa9b5c4)
    grid.position.set(center.x, box.min.y, center.z)
    grid.material.transparent = true
    scene.add(grid)
    mixer.setTime(props.externalTime ?? 0)
    if (props.generation) addTorso(result.skeleton.bones)
    setTheme(); clock.getDelta()
    applyView(props.linkedView)
    publishMotionFrame()
  } catch (err) {
    releaseMotion()
    error.value = '该动作无法预览：' + err.message
  }
}

function publishMotionFrame() {
  if (!props.groundOverlay || !placementMotion) return
  const { joints, bones, floor, metersPerUnit } = placementMotion
  root.updateWorldMatrix(true, true)
  const coordinates = new Float32Array(joints.length * 3)
  joints.forEach((bone, index) => {
    jointPosition.setFromMatrixPosition(bone.matrixWorld).multiplyScalar(metersPerUnit)
    jointPosition.toArray(coordinates, index * 3)
  })
  emit('motion-frame', { joints: coordinates, bones, floor })
}

function showFrame() {
  const sampleTime = props.generation ? Math.min(time.value, Math.max(0, lastSample - 1e-7)) : time.value
  mixer?.setTime(sampleTime)
  updateTorso()
  publishMotionFrame()
}

function seek(event) {
  if (props.generation) playing.value = false
  time.value = Number(event.target.value)
  showFrame()
}

function jump(value) {
  if (!playable.value) return
  playing.value = false
  time.value = Math.max(0, Math.min(duration.value, value))
  showFrame()
}

defineExpose({ seekTo: jump })

function stepFrame(direction) {
  if (!frameTimes?.length) return
  if (direction < 0) {
    const index = frameTimes.findLastIndex(frame => frame < time.value - 1e-6)
    jump(index < 0 ? 0 : frameTimes[index])
  } else {
    const next = frameTimes.find(frame => frame > time.value + 1e-6)
    jump(next ?? duration.value)
  }
}

function togglePlayback() {
  if (!playable.value) return
  if (!playing.value && time.value >= duration.value) time.value = 0
  playing.value = !playing.value
}

function animate() {
  raf = requestAnimationFrame(animate)
  const dt = Math.min(clock.getDelta(), 0.1)
  if (mixer && props.externalTime !== null) {
    time.value = Math.min(props.externalTime, duration.value)
    showFrame()
  } else if (mixer && playing.value && duration.value > 0) {
    time.value = (time.value + dt) % duration.value
    showFrame()
  }
  controls?.update()
  if (!props.groundOverlay) renderer?.render(scene, camera)
}

watch(() => props.text, text => { if (text) loadMotion() })
watch(() => props.linkedView, applyView)
watch(() => props.groundOverlay, show => {
  if (show) publishMotionFrame()
  else emit('motion-frame', null)
})
watch(time, value => {
  if (props.generation && playable.value) emit('time-change', value)
})
watch(canvas, element => {
  if (!element) {
    stopPreview()
    time.value = duration.value = 0
    playing.value = false
    error.value = ''
    return
  }
  try {
    renderer = new THREE.WebGLRenderer({ canvas: element, antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(45, 1, 0.01, 5000)
    controls = new OrbitControls(camera, element)
    controls.addEventListener('start', () => { interacting = true })
    controls.addEventListener('end', () => { interacting = false })
    controls.addEventListener('change', shareView)
    resize(); loadMotion(); animate()
    observer = new ResizeObserver(resize); observer.observe(element)
    themeObserver = new MutationObserver(setTheme)
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] })
  } catch (err) { error.value = '无法启动动作预览：' + err.message }
}, { flush: 'post' })
function stopPreview() {
  cancelAnimationFrame(raf); observer?.disconnect(); themeObserver?.disconnect()
  releaseMotion(); controls?.dispose(); renderer?.dispose()
  renderer = scene = camera = controls = observer = themeObserver = null
}
onBeforeUnmount(stopPreview)
</script>

<template>
  <div class="bvh-result-preview">
    <div class="result-stage" :class="{ 'has-ground-overlay': groundOverlay }">
      <canvas v-if="text" ref="canvas" :class="{ 'result-ground-source': groundOverlay }"
        :aria-hidden="groundOverlay || undefined" aria-label="当前动作的 BVH 预览"></canvas>
      <template v-else-if="generation && !groundOverlay">
        <img class="result-idle-background" :src="idleBackground" alt="">
        <div class="result-empty-overlay"><slot name="empty" /></div>
      </template>
      <slot v-if="groundOverlay" name="ground" />
      <div v-if="error" class="result-preview-error" role="alert">{{ error }}</div>
    </div>
    <BvhPreviewTransport v-if="generation && !hideTransport" :time="time" :duration="duration" :playable="playable"
      :playing="playing" :can-step="!!frameTimes?.length" @seek="jump" @jump="jump" @toggle="togglePlayback" @step="stepFrame" />
    <div v-else-if="!hideTransport" class="result-transport">
      <button type="button" class="btn small" :disabled="!!error" @click="playing = !playing">{{ playing ? '暂停' : '播放' }}</button>
      <input type="range" aria-label="动作预览进度" min="0" :max="duration" step="0.001" :value="time" :disabled="!!error" @input="seek">
      <span>{{ seconds(time) }} / {{ seconds(duration) }}</span>
    </div>
  </div>
</template>

<style scoped>
.bvh-result-preview { min-width:0; display:flex; flex-direction:column; }
.result-stage { position:relative; flex:1; min-height:160px; background:var(--motion-editor-surface,var(--panel-2)); }
.result-stage > canvas { display:block; width:100%; height:100%; position:absolute; inset:0; }
.result-ground-source { visibility:hidden; pointer-events:none; }
.result-preview-error { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:20px; color:var(--danger); background:var(--panel-2); font-size:13px; }
.has-ground-overlay .result-preview-error { inset:auto 12px 64px; padding:6px; border:1px solid var(--border); border-radius:4px; }
.result-transport { display:flex; align-items:center; gap:10px; padding:10px 12px; border-top:1px solid var(--border); background:var(--panel); }
.result-transport input { flex:1; min-width:40px; accent-color:var(--accent); }
.result-transport span { color:var(--text-dim); font-size:12px; font-variant-numeric:tabular-nums; white-space:nowrap; }
.result-stage { overflow:hidden; }
.result-idle-background { position:absolute; inset:0; display:block; width:100%; height:100%; object-fit:contain; opacity:.45; filter:blur(2px); }
:global(body.theme-dark .result-idle-background) { filter:invert(1) hue-rotate(180deg) blur(2px); mix-blend-mode:screen; }
.result-empty-overlay { position:absolute; inset:0; display:grid; place-content:center; justify-items:center; gap:6px; padding:16px; text-align:center; }
</style>
