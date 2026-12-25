<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

// 卡片列表结果栏里的排序：一个胶囊按钮组，左半边选字段，右半边切升降序。
// 换字段时按字段给默认方向（名称从 A 开始，其余从大到小 / 从新到旧）。
const props = defineProps({
  options: { type: Array, required: true }, // [{ key, label, defaultDir? }]
})
const field = defineModel('field', { type: String, required: true })
const dir = defineModel('dir', { type: String, default: 'desc' })

const open = ref(false)
const root = ref(null)
const current = computed(() => props.options.find(o => o.key === field.value) || props.options[0])

function pick(o) {
  if (o.key !== field.value) {
    field.value = o.key
    dir.value = o.defaultDir || 'desc'
  }
  open.value = false
}
function flip() { dir.value = dir.value === 'asc' ? 'desc' : 'asc' }
function onDocClick(e) { if (root.value && !root.value.contains(e.target)) open.value = false }
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))
</script>

<template>
  <div class="sortctl" ref="root">
    <span class="count" v-if="$slots.default"><slot /></span>
    <div class="fieldwrap">
      <button type="button" class="field" :class="{ open }" @click="open = !open">
        <svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M4 8h8M6 12h4" /></svg>
        <span>{{ current.label }}</span>
        <i class="chev"></i>
      </button>
      <div class="menu" v-if="open">
        <button type="button" v-for="o in options" :key="o.key" class="item" :class="{ active: o.key === field }" @click="pick(o)">
          {{ o.label }}<span v-if="o.key === field" class="tick">✓</span>
        </button>
      </div>
    </div>
    <button type="button" class="dir" :title="dir === 'asc' ? '升序，点击切换为降序' : '降序，点击切换为升序'" @click="flip">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path :class="{ on: dir === 'asc' }" d="M5 13V3M2.5 5.5 5 3l2.5 2.5" />
        <path :class="{ on: dir === 'desc' }" d="M11 3v10M8.5 10.5 11 13l2.5-2.5" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.sortctl {
  position: relative; display: inline-flex; align-items: stretch; height: 28px;
  border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel, #fff); font-size: 12px;
}
.field, .dir {
  display: inline-flex; align-items: center; gap: 5px; padding: 0 10px; border: none; background: transparent;
  color: var(--text-dim); font-size: 12px; font-weight: 600; cursor: pointer; transition: color .12s, background .12s;
}
.count { display: inline-flex; align-items: center; gap: 3px; padding: 0 10px; color: var(--text-dim); font-size: 12px; font-weight: 600; border-right: 1px solid var(--border); white-space: nowrap; }
.count :slotted(b) { color: var(--text); font-size: 12px; font-weight: 600; }
.fieldwrap { position: relative; display: inline-flex; }
.field { border-radius: var(--ui-radius, 4px) 0 0 var(--ui-radius, 4px); }
.count + .fieldwrap .field { border-radius: 0; }
.dir { border-radius: 0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0; border-left: 1px solid var(--border); padding: 0 8px; }
.dir svg { width: 15px; height: 15px; }
.dir path { stroke: var(--text-faint); opacity: .45; }
.dir path.on { stroke: var(--accent); opacity: 1; }
.field:hover, .field.open, .dir:hover { background: var(--accent-soft, #eef4ff); color: var(--accent); }
.field, .dir, .count { height: 100%; margin: 0; line-height: 1; box-sizing: border-box; }
.field span { color: var(--text); font-weight: 600; }
.field:hover span, .field.open span { color: var(--accent); }
svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.chev { width: 0; height: 0; border: 4px solid transparent; border-top-color: currentColor; border-bottom-width: 0; margin-top: 2px; opacity: .7; transition: transform .12s; }
.field.open .chev { transform: rotate(180deg); }
.menu {
  position: absolute; top: calc(100% + 4px); left: 0; z-index: 20; min-width: 100%; padding: 4px;
  background: var(--panel, #fff); border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); box-shadow: 0 8px 24px rgba(15, 23, 42, .12);
}
.item {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; height: 30px; padding: 0 10px;
  border: none; border-radius: var(--ui-radius, 4px); background: transparent; color: var(--text); font-size: 12px; text-align: left; cursor: pointer; white-space: nowrap;
}
.item:hover { background: var(--panel-2); }
.item.active { color: var(--accent); font-weight: 700; }
.tick { font-size: 11px; }
</style>
