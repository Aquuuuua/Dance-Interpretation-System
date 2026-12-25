<script setup>
import { computed, ref } from 'vue'
const props = defineProps({ record:Object })
const logs = computed(() => [...(props.record?.operationLogs || [])].reverse())
const expanded = ref(false)
</script>

<template>
  <div class="record-metadata">
    <div class="record-meta-row">
      <div class="record-creation">
        <span :title="'创建人：' + (record?.creator || '未记录')">{{ record?.creator || '创建人未记录' }}</span>
        <span class="record-meta-dot" aria-hidden="true">·</span>
        <time :title="'创建时间：' + (record?.createdAt || record?.time || '未记录')">{{ record?.createdAt || record?.time || '时间未记录' }}</time>
      </div>
      <button type="button" class="record-log-toggle" :aria-expanded="expanded" @click="expanded = !expanded">
        操作记录<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" :class="{ expanded }" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
      </button>
    </div>
    <div v-show="expanded" class="record-operations">
      <div v-if="logs.length" class="record-log-convention" title="按关键节点记录操作人、时间、操作及结果，不记录逐次拖动和点选">关键操作 · 时间倒序</div>
      <ul v-if="logs.length" aria-label="操作记录">
        <li v-for="(entry, index) in logs" :key="entry.id || index">
          <div><strong>{{ entry.actor || '未知用户' }}</strong><span>{{ entry.action }}</span><small v-if="entry.demo" class="record-demo-tag">示例</small></div>
          <p v-if="entry.detail" class="record-log-detail">{{ entry.detail }}</p>
          <time>{{ entry.time }}</time>
        </li>
      </ul>
      <p v-else>暂无操作记录</p>
    </div>
  </div>
</template>

<style scoped>
.record-metadata { margin:6px 0 10px; color:#929baa; font-size:10.5px; line-height:1.6; }
.record-meta-row { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
.record-creation { display:flex; align-items:center; flex-wrap:wrap; gap:0 5px; min-width:0; }
.record-creation span { overflow-wrap:anywhere; }
.record-creation time { font-size:10.5px; white-space:nowrap; }
.record-meta-dot { color:#b3bac5; }
.record-operations { margin-top:6px; padding-top:4px; border-top:1px solid #edf0f4; }
.record-log-toggle { display:inline-flex; align-items:center; flex:none; gap:3px; padding:0; border:0; background:transparent; color:#7d8a9d; font:inherit; line-height:1.6; cursor:pointer; white-space:nowrap; }
.record-log-toggle:hover { color:#4e658e; }
.record-log-toggle:focus-visible { outline:2px solid #8caaf0; outline-offset:2px; }
.record-log-toggle svg.expanded { transform:rotate(180deg); }
ul { list-style:none; margin:6px 0 0; padding:0 0 0 10px; max-height:180px; overflow:auto; border-left:1px solid #e5e9ef; }
li { padding:5px 0; }
li div { display:flex; flex-wrap:wrap; gap:4px 8px; color:#64748b; }
strong { font-weight:500; color:#536074; }
time { font-size:10px; color:#929baa; }
p { margin:6px 0; color:#98a1ae; }
.record-log-convention { color:var(--text-faint,#929baa); font-size:10px; }
.record-demo-tag { padding:0 3px; border-radius:3px; background:var(--panel-2,#f1f4f8); color:var(--text-faint,#8a97a9); font-size:9px; font-weight:400; }
.record-log-detail { margin:1px 0; color:var(--text-dim,#758397); font-size:10px; }
</style>
