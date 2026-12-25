<script setup>
const field=defineModel({type:String,default:'createdAt'})
const descending=defineModel('descending',{type:Boolean,default:true})
</script>
<template>
  <div class="material-library-sort">
    <select v-model="field" aria-label="素材排序方式" title="排序方式"><option value="createdAt">创建时间</option><option value="name">名称</option><option value="duration">时长</option></select>
    <button type="button" :aria-label="descending ? '当前降序，点击切换升序' : '当前升序，点击切换降序'" :title="descending ? '降序' : '升序'" @click="descending = !descending"><svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" :style="{transform:descending ? '' : 'rotate(180deg)'}"><path d="M6 4v12m-3-3 3 3 3-3M14 16V4m-3 3 3-3 3 3" /></svg></button>
  </div>
</template>
