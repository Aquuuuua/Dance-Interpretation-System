<script setup>
defineProps({
  steps: { type: Array, required: true },
  active: { type: [String, Number], required: true },
  label: { type: String, required: true },
})
</script>

<template>
  <nav class="workflow-steps" :aria-label="label">
    <component v-for="(step, index) in steps" :key="step.key" :is="step.select ? 'button' : 'span'"
      class="workflow-step" :class="{ active: active === step.key }"
      :type="step.select ? 'button' : undefined" :disabled="step.select ? step.disabled : undefined"
      :title="step.warning" :aria-current="active === step.key ? 'step' : undefined" @click="step.select?.()">
      <span class="workflow-number" :class="{ done: step.done }">{{ index + 1 }}</span>
      <span class="workflow-label">{{ step.label }}<i v-if="step.warning" class="workflow-step-warning" :aria-label="step.warning">!</i></span>
    </component>
  </nav>
</template>

<style scoped>
.workflow-steps { display:grid; grid-auto-columns:minmax(0,1fr); grid-auto-flow:column; align-items:center; gap:10px; flex:none; margin:0; padding:2px 0 14px; border-bottom:1px solid var(--border); box-shadow:0 4px 10px -5px rgba(35,52,78,.12); }
.workflow-step { position:relative; display:flex; align-items:center; gap:4px; min-width:0; padding:2px 0; border:0; background:none; color:var(--text-dim,#64748b); font-size:11px; font-weight:500; line-height:20px; white-space:nowrap; }
button.workflow-step:enabled { cursor:pointer; }
.workflow-step:not(:last-child)::after { content:''; position:absolute; width:6px; height:1px; right:-8px; top:50%; background:var(--border,#dce3ef); }
.workflow-step.active { color:var(--accent,#4c63ff); font-weight:600; }
.workflow-number { display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; flex:none; border:1px solid transparent; border-radius:50%; background:var(--panel-2,#f0f2f6); color:var(--text-faint,#8490a3); font-size:10px; font-weight:500; }
.workflow-number.done { color:var(--accent,#4c63ff); background:var(--accent-soft,#eef1ff); }
.workflow-step.active .workflow-number { background:var(--accent,#4c63ff); color:#fff; }
.workflow-label { position:relative; min-width:0; display:inline-flex; padding-right:8px; }
.workflow-step-warning { position:absolute; top:-3px; right:-2px; display:inline-flex; align-items:center; justify-content:center; width:11px; height:11px; border-radius:50%; background:#f39a36; color:#fff; font-size:9px; line-height:1; font-weight:750; font-style:normal; }
.workflow-step:focus-visible { outline:2px solid var(--accent); outline-offset:3px; border-radius:var(--ui-radius,4px); }
</style>
