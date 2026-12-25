<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import ActionAssetDialog from './ActionAssetDialog.vue'
import ResultActionTags from './ResultActionTags.vue'
import { humanActions, robotActions, updateAction } from '../lib/actionStore'
import { actionClassification } from '../lib/materialUsage'

const props = defineProps({ action: { type: Object, required: true } })
const emit = defineEmits(['close', 'saved'])
const name = ref(props.action.name), tagList = ref(actionClassification(props.action))
const dialog = ref(null), nameInput = ref(null), saving = ref(false), error = ref('')
const groups = [
  { label: '位移', values: ['有位移', '无位移'], exclusive: true },
  { label: '部位', values: ['上肢', '下肢', '全身', '头部'], exclusive: true },
]
const formError = computed(() => {
  const value = name.value.trim()
  if (!value) return '请填写动作名称'
  if ([...humanActions, ...robotActions].some(action => action.id !== props.action.id &&
    action.org === props.action.org && (action.name === value || action.arrangementName === value))) return '此动作名称已存在'
  return ''
})
async function save() {
  if (saving.value || formError.value) return
  saving.value = true
  error.value = ''
  try {
    const tags = tagList.value.join(' · ')
    const record = await updateAction(props.action.id, { name: name.value.trim(), tagList: [...tagList.value], tags, type: tags || '未分类' })
    emit('saved', record)
  } catch (err) { error.value = err.message }
  finally { saving.value = false }
}
function close() { if (!saving.value) emit('close') }
let previousFocus
function keydown(event) {
  if (event.key === 'Escape') { event.preventDefault(); close(); return }
  if (event.key !== 'Tab') return
  const buttons = [...(dialog.value?.element?.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)') || [])]
  if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons.at(-1)?.focus() }
  else if (!event.shiftKey && document.activeElement === buttons.at(-1)) { event.preventDefault(); buttons[0]?.focus() }
}
onMounted(async () => { previousFocus = document.activeElement; await nextTick(); nameInput.value?.focus() })
onBeforeUnmount(() => { if (previousFocus?.isConnected) previousFocus.focus() })
</script>

<template>
  <div class="modal-mask" @click.self="close" @keydown="keydown">
    <ActionAssetDialog ref="dialog" class="metadata-dialog" title="编辑动作信息" :busy="saving" @close="close">
      <form class="modal-body metadata-fields" @submit.prevent="save">
        <label>动作名称<input ref="nameInput" v-model="name" type="text" maxlength="80" :disabled="saving"></label>
        <div :inert="saving"><span>动作分类</span><ResultActionTags :tags="tagList" :groups="groups" /></div>
        <p v-if="formError || error" role="alert">{{ formError || error }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn" :disabled="saving" @click="close">取消</button>
        <button type="button" class="btn primary" :disabled="saving || !!formError" @click="save">{{ saving ? '保存中…' : '保存修改' }}</button>
      </template>
    </ActionAssetDialog>
  </div>
</template>

<style scoped>
.metadata-dialog { width: min(540px, calc(100vw - 32px)); }
.metadata-fields { display: grid; gap: 12px; }
.metadata-fields :is(label, div) { min-width: 0; }
.metadata-fields label, .metadata-fields > div { display: grid; gap: 6px; font-size: 12px; }
.metadata-fields input { min-height: 34px; padding: 5px 8px; background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: var(--ui-radius, 4px); }
.metadata-fields p { margin: 0; color: var(--danger); }
</style>
