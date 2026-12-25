<script setup>
import { ElInput } from 'element-plus'
import 'element-plus/es/components/input/style/css'
defineProps({ modelValue:String, label:String, placeholder:String, maxlength:Number, readonly:Boolean })
defineEmits(['update:modelValue'])
</script>
<template>
  <label class="editor-kit-name" :class="{ 'is-readonly': readonly }" :title="readonly ? label : '点击编辑' + label"><span class="editor-name-label">{{ label }}</span><ElInput :model-value="modelValue" :aria-label="label" :placeholder="placeholder" :maxlength="maxlength" :readonly="readonly" @update:model-value="$emit('update:modelValue', $event)" @keydown.enter="$event.target.blur()" /><svg v-if="!readonly" class="editor-name-pencil" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m15 4 5 5M4 20l5-1L21 7l-4-4L5 15l-1 5Z" /></svg></label>
</template>
<style scoped>
.editor-kit-name { position:relative; display:block; min-width:0; margin:0 -6px; --el-color-primary:#4865f5; --el-border-radius-base:4px; --el-input-border-color:#dbe2ed; }
.editor-name-label { position:absolute; width:1px; height:1px; padding:0; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
.editor-kit-name :deep(.el-input__wrapper) { min-height:34px; padding:0 25px 0 6px; background:transparent; border-radius:var(--ui-radius, 4px); box-shadow:none; transition:box-shadow .15s,background .15s; }
.editor-kit-name:not(.is-readonly):hover :deep(.el-input__wrapper) { box-shadow:inset 0 0 0 1px #e0e5ef; }
.editor-kit-name:not(.is-readonly) :deep(.el-input__wrapper.is-focus) { background:#fff; box-shadow:inset 0 0 0 1px #91a5ed; }
.editor-kit-name :deep(.el-input__inner) { height:34px; padding:0; border:0; border-radius:0; background:transparent !important; box-shadow:none; font-size:16px; font-weight:600; color:#344054; }
.editor-kit-name :deep(.el-input__inner:focus) { outline:none; border:0; box-shadow:none; }
.editor-name-pencil { position:absolute; right:8px; top:11px; color:#99a5b7; opacity:0; pointer-events:none; }.editor-kit-name:hover .editor-name-pencil,.editor-kit-name:focus-within .editor-name-pencil { opacity:1; }
@media (hover:none) { .editor-name-pencil { opacity:1; } }
</style>
