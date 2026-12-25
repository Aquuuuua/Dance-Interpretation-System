<script setup>
defineProps({ disabled: Boolean, submitLabel: { type: String, required: true } })
const review = defineModel({ type: Object, required: true })
const emit = defineEmits(['edit', 'save'])
</script>

<template>
  <div class="action-review-fields">
    <label class="review-field">评估结果
      <select v-model="review.outcome" :disabled="disabled" @change="emit('edit')">
        <option value="ok">预览无明显问题</option><option value="issues">有待处理问题</option>
      </select>
    </label>
    <label class="review-field">评估备注
      <textarea v-model="review.note" rows="3" maxlength="500" :disabled="disabled"
        placeholder="记录脚滑、抖动或需复核的帧" @input="emit('edit')"></textarea>
    </label>
    <button type="button" class="btn" :disabled="disabled" @click="emit('save')">{{ submitLabel }}</button>
  </div>
</template>

<style scoped>
.review-field { display:flex; flex-direction:column; gap:6px; margin:12px 0; color:var(--text); font-size:12px; }
.review-field :is(select,textarea) { min-width:0; min-height:32px; width:100%; box-sizing:border-box; padding:5px 8px; border:1px solid var(--border); border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text); font:inherit; }
.review-field textarea { resize:vertical; }
</style>
