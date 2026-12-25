<script setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import ProgramBuilder from './dance/ProgramBuilder.vue'
import EditorGlobalActions from '../components/EditorGlobalActions.vue'
import { findProgram, ensureProgram, isProgramCreator, toggleProgramOpenEdit } from '../lib/programStore'
import { isPlatformAdmin } from '../lib/authStore'
import { recordOperation } from '../lib/operationLog'

// 标题这一行去掉了：跟舞蹈编排页一个道理，节目名称本身会在下面的编排面板里直接可编辑显示，
// 这里再重复一遍"新建节目/编辑节目·XXX"是多余信息。
const title = ''

const route = useRoute()
const workbench = ref(null)
function setVisibility(shared) {
  if (program.value && canToggleOpenEdit.value && !!program.value.openEdit !== shared) {
    toggleProgramOpenEdit(program.value)
    recordOperation(program.value, shared ? '开启共创' : '改为私有')
  }
}
// 本地记录丢失时（比如修复保存逻辑之前新建、没保存就刷新的节目），按地址里的 id 补一条空白草稿，
// 编排页右侧"绑定地图"等字段才显示得出来，不会整块消失。
ensureProgram(route.params.id)
// "开放共创"开关本身从列表卡片挪到了这里（点进具体一个节目之后才看得到），列表页只留一个只读小标。
// "+新建节目"现在是先在 programStore 里建好一条真实 id 的记录再跳转过来（见 createProgram），
// 不再是查不到记录的特殊 "new" 态，program 这里总能找到；v-if="program" 只是兜底极端情况
// （比如直接改地址栏输一个不存在的 id）。超级管理员也能切换（全平台兜底权限），不局限于创建人自己。
const program = computed(() => findProgram(route.params.id))
const isCreator = computed(() => isProgramCreator(program.value))
const canToggleOpenEdit = computed(() => isCreator.value || isPlatformAdmin.value)
// "绑定地图"控件搬到了 ProgramBuilder.vue 右侧"节目信息"面板里，这里不重复放一份。
</script>

<template>
  <div class="editpage program-editpage">
    <div class="panel-area">
      <ProgramBuilder ref="workbench" :key="route.params.id">
      <template #global-actions v-if="program">
        <EditorGlobalActions :show-save="workbench?.activeWorkspace !== 'access'" back-to="/programs" :shared="!!program.openEdit" :disabled="!canToggleOpenEdit" disabled-reason="仅创建人或管理员可修改共创设置" :status="workbench?.arrangementStatus || '待编排'" @visibility-change="setVisibility" @save="workbench?.doSave()">
          <span class="badge ok" v-if="program.appProgram" :title="'执行 App 里的同名节目由这条发布：' + program.appProgram.publishedAt">📱 已发布到 App · {{ program.appProgram.publishedAt.slice(5) }}</span>
        </EditorGlobalActions>
      </template>
      </ProgramBuilder>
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
:deep(.pagehead) { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:38px; padding:6px 24px; border-bottom:0; box-sizing:border-box; }
:deep(.crumb) { margin:0; font-size:12px; color:var(--text-faint); }
.panel-area { flex:1; padding:12px 12px 20px; min-width:0; }
.editor-back-link { margin-right:auto; color:#718096; font-size:12px; text-decoration:none; white-space:nowrap; }
</style>
