<script setup>
import { ref } from 'vue'
import MaterialPreview from './MaterialPreview.vue'
defineProps({ name: String, bvh: String, kind: { type:String, default:'动作' } })
const emit = defineEmits(['close'])
const panel = ref(null)
const position = ref({ left:Math.max(12, window.innerWidth - 380), top:100 })
let drag = null
function down(e) {
  if (e.button !== 0 || e.target.closest('button')) return
  drag = { x:e.clientX, y:e.clientY, ...position.value }
  e.currentTarget.setPointerCapture(e.pointerId)
  e.preventDefault()
}
function move(e) {
  if (!drag) return
  position.value = {
    left:Math.max(0, Math.min(window.innerWidth - panel.value.offsetWidth, drag.left + e.clientX - drag.x)),
    top:Math.max(0, Math.min(window.innerHeight - 40, drag.top + e.clientY - drag.y))
  }
}
</script>
<template>
  <Teleport to="body">
    <section ref="panel" class="floating-material-window" :style="{ left:position.left+'px', top:position.top+'px' }" role="dialog" :aria-label="kind+'素材悬浮预览'">
      <header @pointerdown="down" @pointermove="move" @pointerup="drag=null" @pointercancel="drag=null" @lostpointercapture="drag=null"><strong>{{ kind }}预览</strong><button type="button" aria-label="关闭素材预览" @click="emit('close')">×</button></header>
      <MaterialPreview :kind="kind" :name="name" :bvh="bvh" :movable="false" />
    </section>
  </Teleport>
</template>
<style scoped>
.floating-material-window { position:fixed; z-index:1400; width:340px; height:300px; min-width:260px; min-height:220px; max-width:calc(100vw - 24px); max-height:calc(100vh - 24px); display:flex; flex-direction:column; resize:both; overflow:hidden; background:#fff; border:1px solid #dbe3ee; border-radius:var(--ui-radius, 4px); box-shadow:0 12px 40px #24304730; }
header { display:flex; align-items:center; justify-content:space-between; padding:6px 10px; height:36px; box-sizing:border-box; flex:none; font-size:12px; color:#475569; cursor:move; touch-action:none; background:#f8fafc; }
header button { background:none; border:0; color:#64748b; font-size:20px; cursor:pointer; }
.material-preview { border:0; border-radius:0; height:auto; flex:1; min-height:0; }
.material-preview :deep(header) { display:none; }
</style>
