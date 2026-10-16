<script setup>
defineProps({
  crumbs: { type: Array, default: () => [] }, // [{label, to}]
  title: { type: String, required: true },
})
</script>

<template>
  <div class="pagehead">
    <div class="crumb" v-if="crumbs.length">
      <template v-for="(c, i) in crumbs" :key="i">
        <router-link v-if="c.to" :to="c.to">{{ c.label }}</router-link>
        <span v-else>{{ c.label }}</span>
        <span v-if="i < crumbs.length - 1">›</span>
      </template>
    </div>
    <div class="pagehead-row">
      <h1 class="pagetitle" v-if="title">{{ title }}</h1>
      <div class="pagehead-actions"><slot name="actions" /></div>
    </div>
  </div>
</template>

<style scoped>
.pagehead { padding: 18px 24px 14px; border-bottom: 1px solid var(--border); }
.pagehead-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.pagehead-actions { display: flex; gap: 8px; flex-shrink: 0; }
.pagetitle { font-size: 18px; font-weight: 760; margin: 0; color: var(--text); }
</style>
