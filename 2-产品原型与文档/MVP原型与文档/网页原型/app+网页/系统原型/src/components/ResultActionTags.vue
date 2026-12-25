<script setup>
import { ref } from 'vue'
const props = defineProps({ tags: { type: Array, required: true }, groups: { type: Array, required: true } })
const draft = ref('')
function tagParts(tag) {
  const chars = Array.from(tag)
  const tailLength = chars.length > 4 ? 2 : chars.length > 1 ? 1 : 0
  return { head: tailLength ? chars.slice(0, -tailLength).join('') : tag, tail: tailLength ? chars.slice(-tailLength).join('') : '' }
}
function commit(event) {
  const tag = draft.value.trim()
  const group = props.groups.find(group => group.values.includes(tag))
  if (tag && group && !props.tags.includes(tag)) {
    if (group.exclusive) {
      for (let i = props.tags.length - 1; i >= 0; i--) {
        if (group.values.includes(props.tags[i])) props.tags.splice(i, 1)
      }
    }
    props.tags.push(tag)
  }
  draft.value = ''
  // Keep the entry label visible even when Vue batches the selection and reset.
  event.target.value = ''
}
</script>

<template>
  <div class="result-action-tags" @click.stop>
    <div class="result-tag-list" :title="tags.join('、')">
      <span v-for="(tag, index) in tags" :key="tag" class="result-tag" :title="tag">
        <span class="result-tag-label"><span class="result-tag-head">{{ tagParts(tag).head }}</span><span v-if="tagParts(tag).tail" class="result-tag-tail">{{ tagParts(tag).tail }}</span></span><button type="button" :aria-label="`删除标签：${tag}`" @click="tags.splice(index, 1)">×</button>
      </span>
    </div>
    <select v-model="draft" class="result-add-tag" aria-label="选择已有标签" title="选择已有标签" @change="commit" @keydown.esc.stop>
      <option value="" disabled>＋ 标签</option>
      <optgroup v-for="group in groups" :key="group.label" :label="group.label">
        <option v-for="tag in group.values" :key="tag" :value="tag" :disabled="tags.includes(tag)">{{ tag }}</option>
      </optgroup>
    </select>
  </div>
</template>

<style scoped>
.result-action-tags { display:flex; flex-wrap:nowrap; align-items:center; gap:4px; min-width:0; width:100%; }
.result-tag-list { display:flex; align-items:center; gap:4px; flex:0 1 auto; min-width:0; overflow-x:auto; scrollbar-width:none; }
.result-tag-list::-webkit-scrollbar { display:none; }
.result-tag { display:inline-flex; align-items:center; flex:0 1 auto; gap:3px; min-width:36px; max-width:110px; height:24px; box-sizing:border-box; padding:2px 4px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel-2); color:var(--text-dim); font-size:11px; line-height:18px; }
.result-tag-label { display:inline-flex; flex:1; min-width:0; white-space:nowrap; }
.result-tag-head { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.result-tag-tail { flex:none; white-space:nowrap; }
.result-tag button { flex:none; padding:0; border:0; background:none; color:var(--text-faint); cursor:pointer; font-size:12px; line-height:16px; }
.result-tag button:hover { color:var(--danger); }
.result-action-tags .result-add-tag { flex:0 0 58px; box-sizing:border-box; width:58px; height:24px; min-height:24px; padding:2px 4px; border:1px dashed var(--border); border-radius:var(--ui-radius,4px); appearance:none; background:var(--panel); color:var(--accent); font:inherit; font-size:11px; line-height:18px; cursor:pointer; }
.result-action-tags :is(select,button):focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
</style>
