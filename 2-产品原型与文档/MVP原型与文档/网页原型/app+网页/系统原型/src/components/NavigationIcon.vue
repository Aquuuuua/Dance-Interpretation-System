<script setup>
defineProps({ name:String })
const paths = {
  workbench:'M3 10 12 3l9 7M5 9v12h14V9M9 21v-7h6v7',
  programs:'M3 5h12v14H3zM15 10l6-3v10l-6-3',
  dance:'M17 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM1 14h16M9 6c-4 4-4 12 0 16M9 6c4 4 4 12 0 16M9 6V3M20 2v6m-3-3h6M21 11v4m-2-2h4',
  actions:'M15 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM11 8l-5 5-3-1m8-4 5 5 5 1M11 8l-2 8-5 6m5-6 7 3 2 3',
  music:'M9 18V5l11-2v13M9 9l11-2M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  maps:'m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5ZM9 3v16M15 5v16',
  fixtures:'M8 15a6 6 0 1 1 8 0l-1 3H9l-1-3ZM9 21h6M10 18v3M14 18v3',
  org:'M15 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM5 21v-3a7 7 0 0 1 14 0v3M3 9a3 3 0 0 1 3 3M21 9a3 3 0 0 0-3 3',
}
</script>
<template><svg class="navigation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name] || paths.workbench" /></svg></template>
<style scoped>.navigation-icon { display:block; width:19px; height:19px; flex:none; }</style>
