<script setup>
import { ElButton, ElRadioGroup, ElRadioButton } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/radio-group/style/css'
import 'element-plus/es/components/radio-button/style/css'
defineProps({ backTo:String, shared:Boolean, disabled:Boolean, disabledReason:{type:String,default:'仅创建人或管理员可修改共创设置'}, status:{ type:String, default:'待编排' }, saved:Boolean, showSave:{ type:Boolean, default:true }, showVisibility:{ type:Boolean, default:true }, statusLabel:{ type:String, default:'编排状态' } })
defineEmits(['visibility-change', 'save'])
function collapseInfo(event) {
  event.currentTarget.dispatchEvent(new CustomEvent('editor-sidebar-toggle',{bubbles:true}))
}
</script>
<template>
  <div class="editor-actions-kit">
    <button type="button" class="editor-kit-collapse" title="收起信息栏" aria-label="收起信息栏" @click="collapseInfo"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m9 5 7 7-7 7" /></svg>收起</button>
    <span class="editor-kit-status" :class="{ 'is-ready': /已保存|完成|已产出|可部署|已入库/.test(status), 'is-active': status === '编排中' || status === '生成中' }" :title="statusLabel" :aria-label="statusLabel+'：'+status" aria-live="polite"><i aria-hidden="true" />{{ status }}</span>
    <ElRadioGroup v-if="showVisibility" :model-value="shared" :disabled="disabled" size="small" class="editor-kit-visibility" :class="{'is-shared':shared}" :title="disabled ? disabledReason : '私有：由创建人编辑；共创：允许同组织成员协作编辑'" aria-label="共创设置" @update:model-value="$emit('visibility-change', $event)">
      <ElRadioButton :value="false">私有</ElRadioButton><ElRadioButton :value="true">共创</ElRadioButton>
    </ElRadioGroup>
    <ElButton v-if="showSave" size="small" type="primary" :title="saved ? '当前已保存，可再次保存' : '保存当前编排'" @click="$emit('save')">保存</ElButton>
    <slot />
  </div>
</template>
<style scoped>
.editor-actions-kit { display:flex; align-items:center; gap:7px; width:100%; min-width:0; flex-wrap:wrap; --el-color-primary:#4865f5; --el-border-radius-base:4px; --el-font-size-base:12px; }
.editor-kit-back { display:inline-flex; align-items:center; gap:2px; margin-right:auto; color:#778397; font-size:12px; text-decoration:none; }.editor-kit-back:hover { color:#4865f5; }
.editor-kit-collapse { display:inline-flex; align-items:center; gap:2px; margin-right:auto; padding:0; border:0; background:transparent; color:#778397; font-size:12px; cursor:pointer; white-space:nowrap; }
.editor-kit-collapse:hover { color:#4865f5; }
.editor-kit-visibility { height:28px; box-sizing:border-box; padding:2px; border:1px solid var(--border,#e2e7ef); border-radius:var(--ui-radius,4px); background:var(--panel-2,#f3f5f8); --el-radio-button-checked-border-color:transparent; }
.editor-kit-visibility :deep(.el-radio-button), .editor-kit-visibility :deep(.el-radio-button__inner) { height:22px; box-sizing:border-box; }
.editor-kit-visibility :deep(.el-radio-button__inner) { display:inline-flex; align-items:center; justify-content:center; padding:0 7px; font-size:11px; font-weight:400; border:0; border-radius:var(--ui-radius,4px) !important; background:transparent; box-shadow:none !important; color:var(--text-faint,#8994a5); }
.editor-kit-visibility :deep(.el-radio-button.is-active .el-radio-button__inner) { background:var(--panel,#fff); color:#566985; }
.editor-kit-visibility.is-shared :deep(.el-radio-button.is-active .el-radio-button__inner) { background:#f4e8f0; color:#ad568f; }
.editor-kit-visibility :deep(.el-radio-button.is-disabled) { cursor:not-allowed; }
.editor-kit-visibility :deep(.el-radio-button.is-disabled .el-radio-button__inner) { color:#a7afbd; cursor:not-allowed; }
.editor-kit-status { display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 2px; font-size:11px; color:#8994a5; white-space:nowrap; }
.editor-kit-status i { width:5px; height:5px; border-radius:50%; background:#a5afbe; }
.editor-kit-status.is-active i { background:#788beb; }.editor-kit-status.is-ready i { background:#62a57d; }
.editor-actions-kit > :deep(.el-button) { height:28px; margin:0; padding:0 12px; font-size:12px; font-weight:500; }
</style>
