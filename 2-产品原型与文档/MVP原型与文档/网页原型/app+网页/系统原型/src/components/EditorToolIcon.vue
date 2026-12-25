<script setup>
defineProps({ name: String })
const paths = {
  play: 'M7 5 19 12 7 19V5Z',
  pause: 'M9 5v14m6-14v14',
  previousFrame: 'M6 5v14M18 5 8 12l10 7V5Z',
  nextFrame: 'M18 5v14M6 5l10 7-10 7V5Z',
  trimStart: 'M9 4H5v16h4m2-8h8m-3-3 3 3-3 3',
  trimEnd: 'M15 4h4v16h-4m-2-8H5m3-3-3 3 3 3',
  undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
  redo: 'm16 5 4 4-4 4m4-4H10a5 5 0 0 0 0 10h3',
  select: 'm3 6 1.5 1.5L7 5m-4 7 1.5 1.5L7 11m-4 7 1.5 1.5L7 17M11 6h10M11 12h10M11 18h10',
  copy: 'M9 8h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2ZM16 4V3a1 1 0 0 0-1-1H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h1',
  paste: 'M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6a1 1 0 0 1 1 1v3H8V4a1 1 0 0 1 1-1ZM8 12h8m-8 4h6',
  clear: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7',
  blade: 'M8 16 20 4M14 12l6 8M4 4l5 6M8 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  split: 'M12 3v18M8 7H3v10h5m8-10h5v10h-5M9 3h6l-3 4Z',
  tracks: 'M3 5h18v4H3zM3 15h18v4H3z',
  keyboard: 'M2 5h20v14H2zM5 9h1m3 0h1m3 0h1m3 0h2M5 12h1m3 0h1m3 0h1m3 0h2M7 16h10',
  small: 'M4 8h16M4 12h16M4 16h16',
  medium: 'M4 5h16v5H4zM4 14h16v5H4z',
  large: 'M4 3h16v7H4zM4 14h16v7H4z',
}
</script>
<template>
  <svg class="editor-tool-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name] || paths.tracks" /></svg>
</template>
<style scoped>
.editor-tool-icon { display:inline-block; flex:none; vertical-align:middle; }
</style>
