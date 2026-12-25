<script setup>
import { ref, reactive, computed, nextTick, onBeforeUnmount } from 'vue'
const props = defineProps({ title: { type:String, default:'编排预览' } })
const emit = defineEmits(['reset'])
const surface = ref(null), floating = ref(false)
const box = reactive({ x:80, y:100, width:640, height:420 })
const position = computed(() => floating.value ? { left:box.x+'px', top:box.y+'px', width:box.width+'px', height:box.height+'px' } : {})
let drag = null
defineExpose({ dock() { floating.value=false;drag=null;notifyResize() } })
function notifyResize() { nextTick(() => window.dispatchEvent(new Event('resize'))) }
function floatWindow() {
  const r=surface.value.getBoundingClientRect()
  box.width=Math.min(Math.max(r.width,480),window.innerWidth-24)
  box.height=Math.min(Math.max(r.height,340),window.innerHeight-24)
  box.x=Math.max(12,Math.min(r.x,window.innerWidth-box.width-12));box.y=Math.max(12,Math.min(r.y,window.innerHeight-box.height-12))
  floating.value=true;notifyResize()
}
function reset() {
  floating.value=false; drag=null
  // Existing workbenches also expose their own resize controls. Clear those dimensions.
  surface.value?.querySelectorAll('.previewbox, .preview-column, .preview-screen').forEach(el => {
    el.style.removeProperty('height');el.style.removeProperty('width');el.style.removeProperty('--pv-h')
  })
  emit('reset');notifyResize()
}
function down(e, mode) {
  if (!floating.value || e.target.closest('button')) return
  const r=surface.value.getBoundingClientRect()
  drag={mode,x:e.clientX,y:e.clientY,left:r.x,top:r.y,width:r.width,height:r.height}
  e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault()
}
function move(e) {
  if(!drag)return
  if(drag.mode==='move') {
    box.x=Math.max(0,Math.min(window.innerWidth-box.width,e.clientX-drag.x+drag.left))
    box.y=Math.max(0,Math.min(window.innerHeight-42,e.clientY-drag.y+drag.top))
  } else {
    box.width=Math.max(Math.min(360,window.innerWidth-box.x),Math.min(window.innerWidth-box.x,drag.width+e.clientX-drag.x))
    box.height=Math.max(Math.min(260,window.innerHeight-box.y),Math.min(window.innerHeight-box.y,drag.height+e.clientY-drag.y))
    notifyResize()
  }
}
function end(){drag=null}
function fitViewport(){if(floating.value){box.x=Math.min(box.x,Math.max(0,window.innerWidth-box.width));box.y=Math.min(box.y,Math.max(0,window.innerHeight-box.height))}}
window.addEventListener('resize',fitViewport)
onBeforeUnmount(()=>window.removeEventListener('resize',fitViewport))
</script>

<template>
  <section class="preview-window" :class="{ 'is-floating':floating }">
    <div v-if="floating" class="window-placeholder"><strong>{{ title }}</strong><span>已在悬浮窗口中打开</span><button type="button" @click="reset">一键还原</button></div>
    <div ref="surface" class="window-surface" :class="{ floating }" :style="position">
      <header class="window-head" @pointerdown="down($event,'move')" @pointermove="move" @pointerup="end" @pointercancel="end" @dblclick="floating && reset()">
        <slot name="title"><strong>{{ title }}</strong></slot><span class="window-actions"><button v-if="!floating" type="button" title="悬浮窗口" aria-label="悬浮窗口" @click="floatWindow">悬浮窗口</button><button v-if="floating" type="button" title="一键还原" aria-label="一键还原" @click="reset">一键还原</button></span>
      </header>
      <div class="window-content"><slot /></div>
      <div v-if="floating" class="window-resize" role="separator" aria-label="调整预览窗口大小" title="拖动调整宽度与高度" @pointerdown="down($event,'resize')" @pointermove="move" @pointerup="end" @pointercancel="end">◢</div>
    </div>
  </section>
</template>

<style scoped>
.preview-window { min-width:0; position:relative; }
.window-surface { display:flex; flex-direction:column; min-width:0; background:var(--panel,#fff); border:1px solid #e3e8ef; border-radius:var(--ui-radius, 4px); overflow:hidden; }
.window-head { display:flex; align-items:center; justify-content:space-between; gap:8px; height:44px; padding:0 12px; flex:none; font-size:13px; color:var(--text,#243047); background:var(--panel,#fff); border-bottom:0; }
.window-head strong { font-weight:600; letter-spacing:.2px; }
.window-actions { display:flex; align-items:center; gap:6px; }
button { display:inline-flex; align-items:center; justify-content:center; height:30px; box-sizing:border-box; border:1px solid var(--border,#dbe3f0); color:var(--text-dim,#475569); background:var(--panel,#fff); padding:0 10px; border-radius:var(--ui-radius, 4px); cursor:pointer; font-size:12px; font-weight:500; line-height:1; white-space:nowrap; }
button:hover { color:var(--accent,#1266ff); border-color:var(--accent,#1266ff); background:#3b82f608; }
button:focus-visible { outline:2px solid #3b82f650; outline-offset:2px; }
.window-content { position:relative; min-height:0; min-width:0; }
.floating { position:fixed; z-index:1200; border:1px solid var(--border,#dbe3f0); box-shadow:0 16px 60px #0f172a40; }
.floating .window-head { cursor:move; touch-action:none; user-select:none; }
.floating .window-content { flex:1; overflow:hidden; display:flex; flex-direction:column; }
.floating .window-content :deep(.previewbox) { height:100% !important; flex:1; min-height:0; border-radius:0; }
.floating .window-content :deep(.preview-screen) { flex:1; min-height:0; margin-bottom:0; --pv-h:100% !important; }
.floating .window-content :deep(.preview-single-slot), .floating .window-content :deep(.preview-combo-wrap) { height:100%; }
.floating .window-content :deep(.preview-resize), .floating .window-content :deep(.preview-resize-handle) { display:none; }
.window-resize { position:absolute; right:0; bottom:0; z-index:20; width:24px; height:24px; text-align:right; color:var(--accent); cursor:nwse-resize; touch-action:none; user-select:none; }
.window-placeholder { height:100%; min-height:180px; box-sizing:border-box; display:flex; flex-direction:column; justify-content:center; align-items:center; gap:10px; padding:24px; background:#f8fafc; border:1px dashed #c5cfdd; border-radius:var(--ui-radius, 4px); color:#8490a3; font-size:12px; }
.window-placeholder strong { color:#475569; font-weight:600; }
.window-placeholder button { margin-top:6px; flex:none; }
</style>
