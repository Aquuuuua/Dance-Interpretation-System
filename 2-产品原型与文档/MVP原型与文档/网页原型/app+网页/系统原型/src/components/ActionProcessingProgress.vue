<script setup>
defineProps({ progress:Number, steps:{type:Array,default:()=>[]}, count:Number, sourceNames:String, note:String })
</script>

<template>
  <div class="modal-body action-processing-progress" role="status" aria-live="polite">
    <div class="progress-hero"><div><span>动作名称</span><b>{{ count }} 个动作</b></div><div><span>素材文件</span><b>{{ sourceNames }}</b></div></div>
    <div class="progress-track" role="progressbar" aria-label="动作处理进度" :aria-valuenow="progress" aria-valuemin="0" aria-valuemax="100"><span :style="{width:progress+'%'}"></span></div>
    <div class="stepper progress-list"><div v-for="(step,index) in steps" :key="step.key || index" class="step progress-step" :class="step.status"><span class="step-dot" :class="step.status">{{ step.status==='done' ? '✓' : step.status==='skipped' ? '–' : index+1 }}</span><div><b>{{ step.label }}</b><small>{{ step.status==='processing' ? '正在处理' : step.status==='done' ? '已完成' : step.status==='skipped' ? '已跳过' : '' }}</small></div></div></div>
    <p v-if="note" class="processing-note">{{ note }}</p>
  </div>
</template>
