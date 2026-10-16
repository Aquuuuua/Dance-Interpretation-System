<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import ProgramBuilder from './dance/ProgramBuilder.vue'
import { findProgram, isProgramCreator, toggleProgramOpenEdit } from '../lib/programStore'
import { isPlatformAdmin } from '../lib/authStore'

// 标题这一行去掉了：跟舞蹈编排页一个道理，节目名称本身会在下面的编排面板里直接可编辑显示，
// 这里再重复一遍"新建节目/编辑节目·XXX"是多余信息。
const title = ''

const route = useRoute()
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
  <div class="editpage">
    <PageHeader :title="title" :crumbs="[{label:'节目库生成与管理', to:'/programs'}, {label:'编辑'}]">
      <template #actions v-if="program">
        <span class="badge" :class="program.openEdit ? 'ok' : 'warn'">{{ program.openEdit ? '已开放共创' : '🔒 私有草稿' }}</span>
        <button type="button" class="btn small ghost" v-if="canToggleOpenEdit" @click="toggleProgramOpenEdit(program)">{{ program.openEdit ? '设为私有' : '开放共创' }}</button>
      </template>
    </PageHeader>
    <div class="panel-area">
      <ProgramBuilder />
    </div>
  </div>
</template>

<style scoped>
.editpage { display: flex; flex-direction: column; min-height: 100vh; }
.panel-area { flex: 1; padding: 0 24px 20px; min-width: 0; }
</style>
