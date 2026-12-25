<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import DanceWorkbench from './dance/DanceWorkbench.vue'
import EditorGlobalActions from '../components/EditorGlobalActions.vue'
import { findDance, isDanceCreator, toggleDanceOpenEdit, createDance, ensureDance } from '../lib/danceStore'
import { isPlatformAdmin } from '../lib/authStore'
import { recordOperation } from '../lib/operationLog'

const route = useRoute()
const router = useRouter()
if(route.params.id==='new') {
  const draft=createDance()
  router.replace('/dance/'+draft.id)
} else ensureDance(route.params.id)
const workbench = ref(null)
// 名称统一在右侧基本信息编辑；页面顶部只保留全局操作。
const title = ''

// "开放共创"开关本身从列表卡片挪到了这里（点进具体一支舞蹈之后才看得到），列表页只留一个只读小标。
// route.params.id 为 "new" 时（新建态）查不到记录，不显示这个开关——新建的舞蹈还没有创建人归属这个问题。
// 超级管理员也能切换（全平台兜底权限），不局限于创建人自己。
const dance = computed(() => findDance(route.params.id))
const isCreator = computed(() => isDanceCreator(dance.value))
const canToggleOpenEdit = computed(() => isCreator.value || isPlatformAdmin.value)
function setVisibility(shared) {
  if (dance.value && canToggleOpenEdit.value && !!dance.value.openEdit !== shared) {
    toggleDanceOpenEdit(dance.value)
    recordOperation(dance.value, shared ? '开启共创' : '改为私有')
  }
}
</script>

<template>
  <div class="editpage dance-editpage">
    <div class="panel-area">
      <DanceWorkbench ref="workbench" :key="route.params.id" :dance-id="String(route.params.id)">
      <template #global-actions>
        <EditorGlobalActions back-to="/dance" :shared="!!dance?.openEdit" :disabled="!dance || !canToggleOpenEdit" :disabled-reason="!dance ? '作品记录不存在' : '仅创建人或管理员可修改共创设置'" :status="workbench?.arrangementStatus || '待编排'" :saved="workbench?.isSaved" @visibility-change="setVisibility" @save="workbench?.doSave()" />
      </template>
      </DanceWorkbench>
    </div>
  </div>
</template>

<style scoped>
.editpage { display: flex; flex-direction: column; min-height: 100vh; }
.visibility-switch { position:relative; isolation:isolate; display:inline-flex; height:28px; box-sizing:border-box; padding:0; gap:0; border:1px solid #efd0eb; border-radius:0; background:#fffaff; }
.visibility-switch::before { content:''; position:absolute; z-index:-1; left:0; top:0; bottom:0; width:50%; border-radius:0; background:#f9def3; box-shadow:none; transition:transform .18s ease; pointer-events:none; }
.visibility-switch:has(button:nth-child(2)[aria-pressed="true"])::before { transform:translateX(100%); }
.visibility-switch button { flex:1; min-width:44px; border:0; background:transparent; color:#88909d; padding:0 10px; border-radius:0; font:inherit; font-size:12px; line-height:26px; cursor:pointer; transition:color .18s; }
.visibility-switch button[aria-pressed="true"] { background:transparent; color:#b4429c; box-shadow:none; font-weight:600; }
.visibility-switch button:not(:disabled):hover { color:#9d3689; }
.visibility-switch button:focus-visible { outline:2px solid #d185c5; outline-offset:1px; }
@media (prefers-reduced-motion:reduce) { .visibility-switch::before, .visibility-switch button { transition:none; } }
.visibility-switch, .visibility-switch::before, .visibility-switch button { border-radius:var(--ui-radius, 4px); }
.visibility-switch button:disabled { cursor:default; opacity:.65; }
.header-arrangement-status { display:inline-flex; align-items:center; height:28px; box-sizing:border-box; gap:6px; padding:0; border:0; background:transparent; font-size:12px; color:#8a94a3; white-space:nowrap; cursor:default; }
.header-arrangement-status > span { padding:0; }
.header-arrangement-status b { display:inline-flex; align-items:center; justify-content:center; height:28px; min-width:56px; box-sizing:border-box; padding:0 9px; border:1px solid #dce3ed; border-radius:0; background:#f8faff; box-shadow:none; line-height:1; font-size:12px; font-weight:500; color:#61769b; }
:deep(.pagehead-actions) { align-items:center; gap:14px; }
:deep(.pagehead-actions > .btn.primary) { display:inline-flex; align-items:center; justify-content:center; gap:5px; height:28px; box-sizing:border-box; padding:0 12px; border-radius:var(--ui-radius, 4px); font-size:12px; font-weight:500; line-height:1; box-shadow:none; }
.panel-area { flex:1; padding:12px 12px 20px; min-width:0; }
.editor-back-link { margin-right:auto; color:#718096; font-size:12px; text-decoration:none; white-space:nowrap; }
/* 这页顶部没有标题/操作按钮可显示，面包屑下面留原来那么大的空白就纯粹是浪费——缩小一点，
   让下面工作台面板更快出现在视野里。 */
:deep(.pagehead) { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:38px; padding:6px 24px; border-bottom:0; box-sizing:border-box; }
:deep(.crumb) { margin:0; font-size:12px; color:var(--text-faint); }
:deep(.layout2 > .panel) { border:0; box-shadow:none; background:transparent; padding:0; }
</style>
