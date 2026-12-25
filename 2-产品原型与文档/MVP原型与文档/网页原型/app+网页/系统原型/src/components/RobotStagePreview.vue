<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, onDeactivated } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import EditorToolIcon from './EditorToolIcon.vue'
import { bindRobotPoseEditor } from '../lib/robotPoseEditor'
import { TIMELINE_FPS, stepTimelineFrame } from '../lib/timelineFrame'

const props=defineProps({mode:{type:String,default:'retarget'},model:{type:String,default:'G1'},ready:Boolean,duration:{type:Number,default:0},currentTime:{type:Number,default:0},playing:Boolean,prerequisite:{type:Object,default:null},jointPose:Object,poseEditing:Boolean,selectedJoint:String,mirrorEditing:Boolean,poseLabel:String,endEffectorLinked:{type:Boolean,default:true},compareOriginal:Boolean,showOriginal:Boolean})
const emit=defineEmits(['play','pause','seek','resolve-prerequisite','joint-select','pose-start','pose-change','pose-end','editing-tools-resize','update:compare-original','collision-change','pose-editor-ready'])
const host=ref(null),editingTools=ref(null),loading=ref(true),error=ref('')
const collisionPairs=ref([])
const poseEditorReady=ref(false)
const playing=computed(()=>props.playing),time=computed(()=>props.currentTime)
const dark=ref(document.body.classList.contains('theme-dark')),gridVisible=ref(true),reference=ref(props.mode==='sim')
const frames=computed(()=>Math.floor(props.duration*TIMELINE_FPS+1e-7)+1)
const frame=computed(()=>Math.min(frames.value,Math.round(time.value*TIMELINE_FPS)+1))
const playable=computed(()=>!props.prerequisite && props.duration>0)
const playbackHint=computed(()=>props.prerequisite?.message || (props.duration<=0 ? '请先添加动作再预览' : error.value || props.model!=='G1' || loading.value ? '演示播放，与编排播放头联动' : !props.ready ? '播放编排联动示意，尚未生成处理结果' : '播放结果示意'))
let renderer,scene,camera,controls,grid,floor,robot,wire,observer,toolsObserver,themeObserver,checkerTexture,raf,poseEditor,disposed=false
const animated=[]
defineExpose({
  poseEditorReady,
  firstCollision(poses) { return poseEditor?.firstCollision(poses) ?? null },
})
function fitCamera(){
  camera?.position.set(...(props.mode === 'retarget' ? [1.82,1.28,1.82] : [2.7,1.55,2.7]))
  if(controls){controls.target.set(0,.68,0);controls.update()}
}
function resizeStage(){
  const width = host.value?.clientWidth
  const height = host.value?.clientHeight
  if (!width || !height) return
  const tools = editingTools.value
  if (renderer && camera) {
    renderer.setSize(width, height)
    camera.aspect = width / height
    if (tools) camera.setViewOffset(width, height, -(tools.offsetLeft + tools.offsetWidth + 12) / 2, 0, width, height)
    else camera.clearViewOffset()
  }
  const panel = tools?.firstElementChild
  const overflow = panel ? Math.max(0, panel.scrollHeight - panel.clientHeight) : 0
  emit('editing-tools-resize', tools ? {
    viewportWidth: width,
    viewportHeight: height,
    requiredHeight: tools.offsetTop + tools.offsetHeight + parseFloat(getComputedStyle(tools).bottom) + overflow,
  } : null)
}
watch(editingTools, (tools, previous) => {
  if (previous) observer?.unobserve(previous)
  toolsObserver?.disconnect()
  if (tools) {
    observer?.observe(tools)
    toolsObserver ||= new MutationObserver(resizeStage)
    toolsObserver.observe(tools, { childList:true, subtree:true })
  }
  resizeStage()
}, { flush:'post' })
function theme(){
  if(!scene)return
  scene.background=new THREE.Color(dark.value?'#111916':'#f2f4f8')
  scene.fog=new THREE.Fog(scene.background,8,18)
  if(grid){grid.visible=gridVisible.value;grid.material.opacity=.08;grid.material.transparent=true}
  if(floor){
    const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64
    const context=canvas.getContext('2d'),colors=dark.value?['#1b292d','#23353b']:['#cad8e7','#edf0f4']
    context.fillStyle=colors[0];context.fillRect(0,0,64,64)
    context.fillStyle=colors[1];context.fillRect(0,0,32,32);context.fillRect(32,32,32,32)
    checkerTexture?.dispose();checkerTexture=new THREE.CanvasTexture(canvas)
    checkerTexture.colorSpace=THREE.SRGBColorSpace;checkerTexture.wrapS=checkerTexture.wrapT=THREE.RepeatWrapping
    checkerTexture.repeat.set(20,20);checkerTexture.magFilter=THREE.NearestFilter
    floor.material.map=gridVisible.value?checkerTexture:null
    floor.material.color.set(gridVisible.value?'#ffffff':dark.value?'#19242a':'#eef1f5');floor.material.needsUpdate=true
  }
}
function pose(){
  poseEditor?.draw(props.jointPose || {})
  if (!props.jointPose) for(const {node,base,side} of animated){
    const angle=props.duration>0?Math.sin(time.value*1.8+side*Math.PI)*.12:0
    node.quaternion.copy(base).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),angle))
  }
  if(robot)robot.visible=props.model==='G1'
  if(wire){wire.visible=props.model==='G1' && reference.value;wire.position.copy(robot.position);wire.quaternion.copy(robot.quaternion)}
}
function seek(value){if(props.prerequisite)return;emit('seek',Math.max(0,Math.min(props.duration,Number(value)||0)))}
function togglePlayback(){
  if(!playable.value)return
  if(playing.value){emit('pause');return}
  if(time.value>=props.duration)emit('seek',0)
  emit('play')
}
function reset(){seek(0)}
function stepFrame(direction){
  if(!playable.value)return
  seek(stepTimelineFrame(time.value,direction,props.duration))
}
watch([dark,gridVisible],theme)
watch(reference,pose)
watch(()=>props.ready,()=>{emit('pause');pose()})
watch(()=>props.model,()=>{emit('pause');pose()})
watch(()=>props.prerequisite,value=>{if(value)emit('pause')})
onDeactivated(()=>emit('pause'))
onMounted(()=>{
  themeObserver=new MutationObserver(()=>{dark.value=document.body.classList.contains('theme-dark')})
  themeObserver.observe(document.body,{attributes:true,attributeFilter:['class']})
  observer = new ResizeObserver(resizeStage)
  observer.observe(host.value)
  if (editingTools.value) observer.observe(editingTools.value)
  try{
    scene=new THREE.Scene()
    camera=new THREE.PerspectiveCamera(38,1,.01,100)
    renderer=new THREE.WebGLRenderer({antialias:true})
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=THREE.SRGBColorSpace
    renderer.toneMapping=THREE.ACESFilmicToneMapping
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap
    host.value.append(renderer.domElement)
    controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.minDistance=.8;controls.maxDistance=10;controls.maxPolarAngle=Math.PI*.48
    fitCamera()
    scene.add(new THREE.HemisphereLight(0xffffff,0x55645b,2.4))
    const sun=new THREE.DirectionalLight(0xffffff,2.4);sun.position.set(3,5,3);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);scene.add(sun)
    floor=new THREE.Mesh(new THREE.PlaneGeometry(20,20),new THREE.MeshStandardMaterial({color:0xeef1f5,roughness:1,metalness:0}))
    floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor)
    grid=new THREE.GridHelper(12,48,0x7b8e86,0x9aa9a3);grid.position.y=.002;scene.add(grid);theme()
    resizeStage()
    new GLTFLoader().load('/models/g1/preview.glb',gltf=>{
      if(disposed){gltf.scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});return}
      robot=new THREE.Group();robot.rotation.x=-Math.PI/2;robot.add(gltf.scene)
      const bounds=new THREE.Box3().setFromObject(robot),center=bounds.getCenter(new THREE.Vector3())
      robot.position.set(-center.x,-bounds.min.y,-center.z)
      robot.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}})
      scene.add(robot)
      poseEditor = bindRobotPoseEditor({
        canvas: renderer.domElement, scene, camera, controls, robot,
        isEditing: () => props.poseEditing && props.model === 'G1' && !props.prerequisite,
        isEndEffectorLinked: () => props.endEffectorLinked,
        isMirrored: () => props.mirrorEditing,
        getPose: () => props.jointPose || {}, getSelected: () => props.selectedJoint,
        select: joint => emit('joint-select', joint), start: () => emit('pose-start'),
        change: values => emit('pose-change', values), end: cancel => emit('pose-end', cancel),
        onCollision: pairs => { collisionPairs.value = pairs; emit('collision-change', pairs) },
      })
      poseEditorReady.value = true
      emit('pose-editor-ready')
      for(const [name,side] of [['left_shoulder_pitch_link',0],['right_shoulder_pitch_link',1]]){
        const node=robot.getObjectByName(name);if(node)animated.push({node,base:node.quaternion.clone(),side})
      }
      wire=robot.clone(true)
      wire.traverse(o=>{if(o.isMesh){o.material=new THREE.MeshBasicMaterial({color:0x72e39b,wireframe:true,transparent:true,opacity:.12,depthWrite:false});o.castShadow=false}})
      scene.add(wire);loading.value=false;pose()
    },undefined,()=>{loading.value=false;error.value='模型加载失败'})
    function draw(){
      if(disposed)return
      if(!host.value?.getClientRects().length){raf=requestAnimationFrame(draw);return}
      controls.update();pose();renderer.render(scene,camera);raf=requestAnimationFrame(draw)
    }
    raf=requestAnimationFrame(draw)
  }catch{loading.value=false;error.value='当前设备无法显示 3D 预览'}
})
onBeforeUnmount(()=>{
  disposed=true;poseEditor?.dispose();cancelAnimationFrame(raf);observer?.disconnect();toolsObserver?.disconnect();themeObserver?.disconnect();controls?.dispose();checkerTexture?.dispose()
  const geometries=new Set(),materials=new Set()
  scene?.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])if(m)materials.add(m)})
  geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());renderer?.dispose();renderer?.forceContextLoss()
})
</script>

<template>
  <section class="robot-stage-preview" :class="{dark,'has-prerequisite':!!prerequisite}" :aria-label="mode==='retarget'?'重定向预览':'仿真预览'">
    <div class="robot-stage-viewports" :class="{ comparing:showOriginal }">
      <div class="robot-stage-viewport">
        <div ref="host" class="robot-stage-canvas"></div>
        <div class="robot-stage-top"><span v-if="mode==='sim'" class="robot-stage-model"><i></i>实体机器人</span><span class="robot-stage-state">{{ prerequisite ? '前置待完成' : ready ? (poseLabel || '示意预览') : duration>0 ? '未生成 · 联动示意' : '待编排' }}</span><details class="robot-stage-settings"><summary title="预览设置" aria-label="预览设置">⚙</summary><div><label><input type="checkbox" v-model="gridVisible">地面网格</label><button type="button" @click="fitCamera">恢复视角</button></div></details></div>
        <div v-if="prerequisite" class="stage-prerequisite-mask">
          <div class="stage-prerequisite-title"><i aria-hidden="true">!</i>{{ prerequisite.title }}</div>
          <p>{{ prerequisite.message }}</p>
          <button type="button" class="stage-prerequisite-action" @click="emit('resolve-prerequisite')">{{ prerequisite.action }}</button>
        </div>
        <p v-else-if="loading || error || model!=='G1'" class="robot-stage-notice">{{ error || (model!=='G1' ? model+' 预览模型待接入' : '加载机器人模型…') }}</p>
        <p v-else-if="poseEditing && collisionPairs.length" class="robot-stage-collision" role="status" :title="collisionPairs.join('\n')">
          <span aria-hidden="true">!</span>碰撞提示 {{ collisionPairs[0] }}<template v-if="collisionPairs.length > 1"> +{{ collisionPairs.length - 1 }}</template>
        </p>
        <p v-else-if="poseEditing" class="robot-stage-pending">拖动手腕或脚踝调整姿态 · 拖动空白处旋转视角</p>
        <p v-else-if="!ready" class="robot-stage-pending">{{ duration>0 ? (mode==='retarget' ? '尚未生成重定向结果，可先播放编排联动示意' : '尚未生成仿真结果，可先播放编排联动示意') : '请先添加动作再预览' }}</p>
        <div v-if="$slots['editing-tools']" ref="editingTools" class="robot-stage-editing-tools">
          <slot name="editing-tools" />
        </div>
      </div>
      <section v-if="mode==='retarget' && $slots['original-preview']" v-show="showOriginal" class="robot-stage-original" aria-label="原始 BVH">
        <slot name="original-preview" />
        <span class="robot-stage-source-label">原始 BVH</span>
      </section>
    </div>
    <div class="robot-stage-transport">
      <div class="robot-stage-actions">
        <span class="robot-stage-frame">帧 {{ frame }} / {{ frames }}</span>
        <label v-if="mode==='retarget' && $slots['original-preview']" class="stage-reference">
          <input type="checkbox" :checked="compareOriginal" :disabled="!playable" @change="emit('update:compare-original',$event.target.checked)">
          对比原始 BVH
        </label>
        <button type="button" :disabled="!playable" @click="reset">↶ 开头</button>
        <button type="button" class="stage-previous-frame" :disabled="!playable || time<=0" :title="`上一帧（${TIMELINE_FPS}fps）`" @click="stepFrame(-1)"><EditorToolIcon name="previousFrame" />上一帧</button>
        <button type="button" class="stage-play" :disabled="!playable" :title="playing?'暂停':playbackHint" @click="togglePlayback">{{ playing?'Ⅱ 暂停':'▷ 播放' }}</button>
        <button type="button" class="stage-next-frame" :disabled="!playable || time>=duration" :title="`下一帧（${TIMELINE_FPS}fps）`" @click="stepFrame(1)"><EditorToolIcon name="nextFrame" />下一帧</button>
        <label v-if="mode==='sim'" class="stage-reference"><input type="checkbox" v-model="reference">参考线框</label>
      </div>
      <input type="range" min="0" :max="Math.max(duration,1/TIMELINE_FPS)" :step="1/TIMELINE_FPS" :value="time" :disabled="!playable" aria-label="结果预览进度" @input="seek($event.target.value)">
      <div class="robot-stage-time"><span>{{ prerequisite ? '完成前置步骤后即可预览' : ready ? '原型示意，非实机验证结果' : '编排联动示意，尚未生成处理结果' }}</span><strong>{{ time.toFixed(2) }}s / {{ duration.toFixed(2) }}s</strong></div>
    </div>
  </section>
</template>

<style scoped>
.robot-stage-preview { display:flex; flex-direction:column; width:100%; height:100%; min-height:0; background:var(--panel,#fff); }
.robot-stage-viewports { display:grid; grid-template-columns:minmax(0,1fr); flex:1; min-height:100px; }
.robot-stage-viewports.comparing { grid-template-columns:minmax(0,1fr) minmax(0,32%); }
.robot-stage-original { position:relative; min-width:0; overflow:hidden; border-left:1px solid var(--border); background:var(--panel-2); }
.robot-stage-source-label { position:absolute; top:12px; left:12px; color:var(--text-dim); font-size:11px; }
.robot-stage-viewport { position:relative; min-height:0; overflow:hidden; color:#475569; background:#f2f4f8; }
.robot-stage-canvas { position:absolute; inset:0; }
.robot-stage-editing-tools {
  position:absolute; top:16px; bottom:16px; left:12px; z-index:5;
  display:flex; flex-direction:column;
  width:min(clamp(300px,35%,376px),calc(60% - 12px));
  pointer-events:none;
}
.robot-stage-editing-tools :slotted(.refinement-panel) {
  flex:1; min-height:0; margin:0; box-sizing:border-box; pointer-events:auto;
  box-shadow:var(--ui-overlay-shadow,0 8px 24px rgba(26,38,65,.14));
}
.robot-stage-canvas :deep(canvas) { display:block; width:100%; height:100%; }
.has-prerequisite .robot-stage-canvas { filter:blur(5px); opacity:.55; pointer-events:none; }
.stage-prerequisite-mask { position:absolute; inset:0; z-index:2; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:9px; padding:20px; text-align:center; background:rgba(235,239,244,.38); color:#526078; text-shadow:0 0 12px rgba(255,255,255,.6); }
.stage-prerequisite-title { display:flex; align-items:center; gap:7px; font-size:14px; font-weight:600; line-height:22px; }
.stage-prerequisite-title i { display:grid; place-items:center; width:16px; height:16px; border-radius:50%; background:#ef9536; color:#fff; font-size:11px; font-style:normal; }
.stage-prerequisite-mask p { margin:0; font-size:12px; line-height:20px; }
.stage-prerequisite-action { height:30px; margin-top:3px; padding:0 12px; border:1px solid #526cff; border-radius:4px; background:#526cff; color:#fff; font:inherit; font-size:12px; cursor:pointer; text-shadow:none; }
.stage-prerequisite-action:focus-visible { outline:2px solid #a6b4ff; outline-offset:3px; }
.dark .stage-prerequisite-mask { background:rgba(17,25,22,.4); color:#e0e9e4; text-shadow:0 0 12px rgba(226,240,234,.25); }
.robot-stage-top { position:absolute; top:8px; left:10px; right:10px; display:flex; align-items:center; gap:8px; font-size:11px; }
.robot-stage-model { display:inline-flex; align-items:center; gap:5px; }
.robot-stage-model i { width:6px; height:6px; border-radius:50%; background:#526cff; }
.robot-stage-state { margin-left:auto; font-size:10px; color:#8490a3; }
.robot-stage-settings { position:relative; }
.robot-stage-settings summary { display:grid; place-items:center; width:24px; height:24px; list-style:none; border-radius:4px; background:#ffffffc9; color:#526179; cursor:pointer; }
.robot-stage-settings>div { position:absolute; top:30px; right:0; z-index:3; display:flex; flex-direction:column; gap:8px; width:130px; padding:10px; border:1px solid var(--border,#e1e6ef); border-radius:4px; background:var(--panel,#fff); color:var(--text); }
.robot-stage-settings label { display:flex; align-items:center; gap:5px; white-space:nowrap; }
.robot-stage-notice { pointer-events:none; position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:12px; color:#8b96a7; }
.robot-stage-pending { pointer-events:none; position:absolute; left:10px; right:10px; bottom:8px; margin:0; text-align:center; font-size:10px; color:#8b96a7; }
.robot-stage-collision {
  position:absolute; right:12px; bottom:12px; z-index:3; display:flex; align-items:center; gap:6px;
  max-width:calc(40% - 12px); margin:0; padding:5px 8px; border:1px solid #f1b695; border-radius:var(--ui-radius,4px);
  background:#fff1e8; color:#a84224; font-size:11px; line-height:1.4;
}
.robot-stage-collision > span {
  flex:none; display:grid; place-items:center; width:14px; height:14px; border-radius:50%; background:#b74e2b; color:#fff;
}
.dark .robot-stage-viewport { color:#dce7df; background:#111916; }
.dark .robot-stage-pending,.dark .robot-stage-state { color:#a2b4a9; }
.robot-stage-transport { flex:none; padding:8px 10px; border-top:1px solid var(--border,#e1e6ef); background:var(--panel,#fff); }
.robot-stage-actions { display:flex; align-items:center; gap:5px; flex-wrap:wrap; font-size:10px; }
.robot-stage-frame { margin-right:auto; color:var(--text-faint,#8490a3); font-variant-numeric:tabular-nums; }
.robot-stage-actions button,.robot-stage-settings button { display:inline-flex; align-items:center; justify-content:center; height:26px; padding:0 7px; border:1px solid var(--border,#dce3ee); border-radius:4px; background:var(--panel,#fff); color:var(--text-dim,#526179); font-size:11px; cursor:pointer; }
.robot-stage-actions .stage-play { background:#526cff; border-color:#526cff; color:#fff; }
.robot-stage-actions button:disabled { opacity:.4; cursor:default; }
.robot-stage-actions button { gap:4px; }
.robot-stage-actions button :deep(svg) { width:14px; height:14px; flex:none; }
.stage-reference { display:inline-flex; align-items:center; gap:3px; white-space:nowrap; color:var(--text-dim,#526179); }
.stage-reference input { margin:0; accent-color:#526cff; }
.robot-stage-transport>input[type=range] { display:block; width:100%; height:12px; margin:6px 0 3px; accent-color:#526cff; }
.robot-stage-time { display:flex; align-items:center; justify-content:space-between; gap:6px; color:var(--text-faint,#8490a3); font-size:9px; }
.robot-stage-time strong { flex:none; color:var(--text-dim,#526179); font-size:10px; font-weight:500; font-variant-numeric:tabular-nums; }
</style>
