<script setup>
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import * as THREE from 'three'
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js'
import { startFormationSkeletonPreview } from '../lib/proto'

const props = defineProps({ name: String, bvh: String, kind: { type: String, default: '素材' }, docked: Boolean, movable: { type:Boolean, default:true } })
const emit = defineEmits(['dock'])
const canvas = ref(null)
const playing = ref(true)
const error = ref('')
let dispose = () => {}, generation = 0, control = null
function toggle() { playing.value = !playing.value; control?.(playing.value) }
async function load() {
  const gen = ++generation
  dispose(); dispose = () => {}; control = null; error.value = ''; playing.value = true
  await nextTick()
  if (gen !== generation || !canvas.value || !props.name) return
  if (!props.bvh) {
    const stop = startFormationSkeletonPreview(canvas.value, () => [{ x:50, y:88, color:'#1266ff' }], { scaleMul:.55, noGround:true, theme:'light' })
    control = value => stop.setPlaying(value)
    dispose = stop
    return
  }
  const renderer = new THREE.WebGLRenderer({ canvas: canvas.value, antialias: true, alpha: true })
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, .1, 10000)
  let mixer, helper, raf = 0
  const clock = new THREE.Clock()
  scene.add(new THREE.GridHelper(300, 15, 0x94a3b8, 0xe2e8f0))
  const tick = () => {
    raf = requestAnimationFrame(tick)
    const width = canvas.value?.clientWidth || 300, height = canvas.value?.clientHeight || 240
    if (renderer.domElement.width !== width || renderer.domElement.height !== height) {
      renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix()
    }
    const dt = clock.getDelta(); if (playing.value) mixer?.update(dt)
    renderer.render(scene, camera)
  }
  dispose = () => {
    cancelAnimationFrame(raf); mixer?.stopAllAction()
    scene.traverse(o => { o.geometry?.dispose(); const mats = Array.isArray(o.material) ? o.material : [o.material]; mats.forEach(m => m?.dispose()) })
    renderer.dispose()
  }
  tick()
  new BVHLoader().load(props.bvh, result => {
    if (gen !== generation) return
    const bone = result.skeleton.bones[0]; scene.add(bone)
    helper = new THREE.SkeletonHelper(bone); helper.material.color.set('#1266ff'); scene.add(helper)
    mixer = new THREE.AnimationMixer(bone); mixer.clipAction(result.clip).play(); mixer.update(0)
    bone.updateWorldMatrix(true, true)
    const box = new THREE.Box3(), pos = new THREE.Vector3()
    bone.traverse(o => { o.getWorldPosition(pos); box.expandByPoint(pos) })
    const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3())
    const distance = Math.max(size.x, size.y, size.z, 1) / (2 * Math.tan(Math.PI / 8)) * 1.5
    camera.position.set(center.x, center.y, center.z + distance); camera.lookAt(center)
  }, undefined, () => { if (gen === generation) error.value = '动作预览加载失败，请重新选择' })
}
watch(() => [props.name, props.bvh], load)
onMounted(load)
onBeforeUnmount(() => { generation++; dispose() })
</script>

<template>
  <section class="material-preview" :class="{ docked }" aria-label="素材预览">
    <header><strong>{{ kind }}预览</strong><button v-if="movable" type="button" @click="emit('dock')">{{ docked ? '展开分屏' : '收回右侧' }}</button></header>
    <div class="material-screen">
      <canvas v-if="name" :key="bvh || 'sample'" ref="canvas"></canvas>
      <p v-if="!name">从右侧{{ kind }}选择素材预览</p>
      <p v-if="error" class="load-error">{{ error }}</p>
    </div>
    <footer><span :title="name">{{ name || '尚未选择素材' }}</span><button type="button" v-if="name" class="material-play-btn" :title="playing ? '暂停' : '播放'" :aria-label="playing ? '暂停' : '播放'" @click="toggle"><svg v-if="playing" viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M3 2h3v12H3zM10 2h3v12h-3z"/></svg><svg v-else viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="m4 2 10 6-10 6z"/></svg></button></footer>
  </section>
</template>

<style scoped>
.material-preview { flex:1 1 0; min-width:0; height:320px; display:flex; flex-direction:column; border:1px solid var(--border,#dbe3f0); border-radius:var(--ui-radius, 4px); overflow:hidden; background:var(--panel,#fff); }
header, footer { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 10px; min-height:36px; box-sizing:border-box; font-size:12px; }
header { border-bottom:1px solid var(--border,#dbe3f0); }
footer { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); border-top:1px solid var(--border,#dbe3f0); }
footer span { grid-column:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
footer .material-play-btn { grid-column:2; display:grid; place-items:center; box-sizing:border-box; width:30px; height:30px; padding:0; border:0; border-radius:var(--ui-radius,4px); background:var(--ok,#4c9c70); color:#fff; }
button { border:1px solid var(--border,#dbe3f0); background:var(--panel,#fff); color:var(--accent,#1266ff); border-radius:var(--ui-radius, 4px); padding:3px 7px; cursor:pointer; white-space:nowrap; }
.material-screen { flex:1; min-height:0; position:relative; background:#f8fafc; }
canvas { display:block; width:100%; height:100%; }
p { position:absolute; inset:0; display:flex; justify-content:center; align-items:center; padding:16px; text-align:center; color:#64748b; font-size:12px; }
.load-error { background:#f8fafce8; color:#b91c1c; }
.docked { height:230px; margin-bottom:12px; flex:none; }
</style>
