<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { hasPerm } from '../lib/authStore'
import { generationRoute } from '../lib/actionSources'
import { myVisibleGenerationJobs, pendingGenerationCount, JOB_STATUS } from '../lib/motionGenerationStore'
const router = useRouter(), menu = ref(null)
function open(job) { menu.value.open = false; router.push(job ? generationRoute(job.input.model, { task: job.id }) : { name: 'action-library', query: { add: 'action' } }) }
</script>
<template>
  <details v-if="hasPerm('actions:generate') || myVisibleGenerationJobs.length" ref="menu" class="motion-task-menu">
    <summary title="查看动作生成任务">生成任务<span v-if="pendingGenerationCount" class="motion-task-count">{{ pendingGenerationCount }}</span><span aria-hidden="true">⌄</span></summary>
    <div class="motion-task-popover"><header><strong>动作生成任务</strong><button type="button" class="btn motion-generate-action" @click="open()">新建生成</button></header><p v-if="!myVisibleGenerationJobs.length">暂无任务，可从编舞动作库开始生成。</p><div class="motion-task-list"><button v-for="job in myVisibleGenerationJobs" :key="job.id" type="button" class="motion-task-item" @click="open(job)"><span :title="job.input.name">{{ job.input.name }}</span><small :class="job.status">{{ JOB_STATUS[job.status] }}</small></button></div><footer>任务记录保存在当前浏览器</footer></div>
  </details>
</template>
<style scoped>
.motion-task-menu { position:relative; font-size:12px; }.motion-task-menu summary { display:flex; align-items:center; gap:6px; min-height:28px; padding:0 8px; list-style:none; cursor:pointer; border:1px solid var(--border); border-radius:var(--ui-radius,4px); color:var(--text); background:var(--panel); white-space:nowrap; }.motion-task-menu summary::-webkit-details-marker { display:none; }.motion-task-count { background:var(--accent-soft); color:var(--accent); padding:0 5px; border-radius:var(--ui-radius); font-variant-numeric:tabular-nums; }.motion-task-popover { position:absolute; right:0; top:calc(100% + 10px); width:340px; max-width:calc(100vw - 32px); border:1px solid var(--border); border-radius:var(--ui-radius); background:var(--panel); box-shadow:var(--ui-overlay-shadow); padding:16px; z-index:120; }.motion-task-popover header { display:flex; align-items:center; justify-content:space-between; gap:12px; padding-bottom:12px; }.motion-task-popover strong { font-size:13px; font-weight:600; }.motion-task-popover header button { min-height:28px; border:0; background:transparent; color:var(--accent); font-size:12px; }.motion-task-list { max-height:320px; overflow:auto; }.motion-task-item { display:flex; align-items:center; justify-content:space-between; width:100%; gap:12px; min-height:44px; padding:8px 0; border:0; border-top:1px solid var(--border); background:transparent; color:var(--text); text-align:left; font-size:12px; }.motion-task-item>span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }.motion-task-item small { flex:none; font-size:11px; color:var(--text-dim); }.motion-task-item .ready,.motion-task-item .running { color:var(--accent); }.motion-task-item .saved { color:var(--ok); }.motion-task-popover p,.motion-task-popover footer { font-size:12px; color:var(--text-dim); margin:0; padding:8px 0; }.motion-task-popover footer { border-top:1px solid var(--border); padding-top:12px; }.motion-task-menu :is(button,summary):focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.motion-task-popover p,.motion-task-popover footer { color:var(--ui-hint-color,#faad14); font-size:var(--ui-hint-size, 10px); font-weight:400; line-height:1.6; }
</style>
