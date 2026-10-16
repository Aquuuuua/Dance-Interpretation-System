<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import DanceWorkbench from './dance/DanceWorkbench.vue'
import { findDance, isDanceCreator, toggleDanceOpenEdit } from '../lib/danceStore'
import { isPlatformAdmin } from '../lib/authStore'

const route = useRoute()
// 标题这一行去掉了：序列名称现在直接在 DanceWorkbench 顶部可编辑，这里再显示一遍是重复信息。
const title = ''

// "开放共创"开关本身从列表卡片挪到了这里（点进具体一支舞蹈之后才看得到），列表页只留一个只读小标。
// route.params.id 为 "new" 时（新建态）查不到记录，不显示这个开关——新建的舞蹈还没有创建人归属这个问题。
// 超级管理员也能切换（全平台兜底权限），不局限于创建人自己。
const dance = computed(() => findDance(route.params.id))
const isCreator = computed(() => isDanceCreator(dance.value))
const canToggleOpenEdit = computed(() => isCreator.value || isPlatformAdmin.value)
</script>

<template>
  <div class="editpage">
    <PageHeader :title="title" :crumbs="[{label:'舞蹈库生成与管理', to:'/dance'}, {label:'编辑'}]">
      <template #actions v-if="dance">
        <span class="badge" :class="dance.openEdit ? 'ok' : 'warn'">{{ dance.openEdit ? '已开放共创' : '🔒 私有草稿' }}</span>
        <button type="button" class="btn small ghost" v-if="canToggleOpenEdit" @click="toggleDanceOpenEdit(dance)">{{ dance.openEdit ? '设为私有' : '开放共创' }}</button>
      </template>
    </PageHeader>
    <div class="panel-area">
      <DanceWorkbench :key="route.params.id" :dance-id="String(route.params.id)" />
    </div>
  </div>
</template>

<style scoped>
.editpage { display: flex; flex-direction: column; min-height: 100vh; }
.panel-area { flex: 1; padding: 0 24px 20px; min-width: 0; }
/* 这页顶部没有标题/操作按钮可显示，面包屑下面留原来那么大的空白就纯粹是浪费——缩小一点，
   让下面工作台面板更快出现在视野里。 */
:deep(.pagehead) { padding-bottom: 4px; }
</style>
