<script setup>
defineProps({
  crumbs: { type: Array, default: () => [] }, // [{label, to}]
  title: { type: String, required: true },
})
</script>

<template>
  <div v-if="$slots.actions" class="pagehead">
    <div class="pagehead-row">
      <div class="pagehead-actions"><slot name="actions" /></div>
    </div>
  </div>
</template>

<style scoped>
.pagehead { padding:10px 24px; border-bottom:0; }
.pagehead-row { display:flex; align-items:center; justify-content:flex-end; gap:12px; }
.pagehead-actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px; min-width:0; }
.pagetitle { font-size: 18px; font-weight: 760; margin: 0; color: var(--text); }
</style>
