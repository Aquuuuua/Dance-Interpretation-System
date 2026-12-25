<script setup>
import { computed } from 'vue'
import BvhComparisonPreview from './BvhComparisonPreview.vue'
import BvhResultPreview from './BvhResultPreview.vue'
import SkelPreview from './SkelPreview.vue'
import ResultActionTags from './ResultActionTags.vue'
const props=defineProps({ results:{type:Array,required:true}, activeIndex:{type:Number,default:0}, processingOptions:{type:Array,default:()=>[]}, groups:{type:Array,default:()=>[]}, disabled:Boolean })
const emit=defineEmits(['update:activeIndex'])
const valueOf=result=>result.patch || result
const active=computed(()=>props.results[props.activeIndex])
const comparison=computed(()=>active.value ? {...valueOf(active.value),text:valueOf(active.value).bvhText || valueOf(active.value).text,beforeText:active.value.beforeText || valueOf(active.value).beforeText} : null)
const selected=computed(()=>props.results.filter(result=>result.selected).length)
const seconds=n=>Number(n || 0).toFixed(1)+'s'
</script>

<template>
  <div class="modal-body action-result-review" :inert="disabled">
    <div class="result-preview-column">
      <BvhComparisonPreview v-if="comparison?.text && active.needsProcessing!==false" :action="comparison" :processing-options="valueOf(active).processingOptions || processingOptions" />
      <BvhResultPreview v-else-if="comparison?.text" :text="comparison.text" />
      <div v-else class="result-missing-preview"><SkelPreview :robots="[{x:50,y:85,color:'#5682d8'}]" /><span>当前为骨架示意预览</span></div>
    </div>
    <aside class="result-action-list" aria-label="处理结果动作清单">
      <label class="result-list-header"><input type="checkbox" aria-label="全选入库动作" :checked="selected===results.length" :indeterminate="selected>0 && selected<results.length" @change="results.forEach(result=>result.selected=$event.target.checked)">入库 {{ selected }} / {{ results.length }}</label>
      <div class="result-list-scroll">
        <div v-for="(result,index) in results" :key="result.key || index" class="result-action-row" :class="{active:activeIndex===index}">
          <div class="result-action-index"><span>{{ index+1 }}</span><input v-model="result.selected" type="checkbox" :aria-label="'入库：'+valueOf(result).name"></div>
          <div class="result-pick" @click="emit('update:activeIndex',index)">
            <div class="result-list-name"><input v-model="valueOf(result).name" :aria-label="'第'+(index+1)+'个入库动作名称'" :title="valueOf(result).name" placeholder="填写动作名称" maxlength="100" @focus="emit('update:activeIndex',index)"></div>
            <button type="button" class="result-duration" :aria-label="'预览第'+(index+1)+'个动作'" :aria-pressed="activeIndex===index" @click="emit('update:activeIndex',index)">{{ seconds(valueOf(result).duration) }}</button>
            <ResultActionTags :tags="valueOf(result).tagList || []" :groups="groups" />
            <span v-if="result.mode" class="result-note">{{ result.needsProcessing ? '处理完成（演示）' : '无需重新处理' }} · {{ result.mode==='overwrite' ? '覆盖当前动作' : '新建入库' }}</span>
          </div>
        </div>
      </div>
    </aside>
  </div>
</template>
