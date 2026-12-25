<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import MotionCreateModal from '../components/MotionCreateModal.vue'
import { actionDraftsReady, findActionDraft, findActionDraftForJob, prepareActionPublication, saveDraft } from '../lib/actionDraftStore'
import { ACTION_SOURCES, generationRoute } from '../lib/actionSources'
import { findGenerationJob } from '../lib/motionGenerationStore'
import { findAction, actionStoreReady } from '../lib/actionStore'

const route = useRoute()
const router = useRouter()
const taskId = computed(() => String(route.query.task || ''))
const source = computed(() => findGenerationJob(taskId.value)?.input.model || route.params.source || 'text')
const explicitDraftId = computed(() => String(route.query.draft || ''))
const formKey = computed(() => taskId.value || explicitDraftId.value || (source.value + ':' + String(route.query.from || '')))
const savedFormId = ref('')
const loading = ref(true), error = ref(''), prepared = ref(null)
let queue = Promise.resolve()
let formSession = { draftId: '' }
const activeDraft = computed(() => {
  const job = findGenerationJob(taskId.value)
  return job ? findActionDraftForJob(job) : findActionDraft(explicitDraftId.value || savedFormId.value)
})

watch(formKey, async key => {
  loading.value = true
  formSession = { draftId: explicitDraftId.value }
  savedFormId.value = formSession.draftId
  prepared.value = null
  error.value = ''
  try {
    await Promise.all([
      actionDraftsReady,
      !taskId.value && !explicitDraftId.value ? actionStoreReady : undefined,
    ])
    if (key !== formKey.value) return
    if (explicitDraftId.value && !activeDraft.value) error.value = '找不到此草稿，可在动作库的「我的生成」中查看现有草稿。'
    if (route.query.from && !taskId.value && !explicitDraftId.value) {
      const action = findAction(String(route.query.from))
      const job = findGenerationJob(action?.generationTaskId)
      if (!job || job.input.model !== source.value) throw new Error('找不到可复用的原始生成输入')
      prepared.value = { name: action.name + ' · 新版本', input: job.input }
    }
  } catch (err) { if (key === formKey.value) error.value = err.message }
  finally { if (key === formKey.value) loading.value = false }
}, { immediate: true })

async function saveForm(input, videoFile, options = {}) {
  const session = formSession
  const related = activeDraft.value
  const operation = queue.catch(() => {}).then(async () => {
    const id = options.fork ? '' : session.draftId || (options.separate ? '' : related?.id)
    const draft = await saveDraft(id, {
      name: input.name || ACTION_SOURCES[input.model].label,
      source: input.model, input, videoFile,
      ...(typeof input.demo === 'boolean' ? { demo: input.demo } : {}),
      ...(options.detachJob ? { jobId: null } : {}),
      ...(options.jobId ? { jobId: options.jobId } : {}),
    })
    if (!options.fork) {
      session.draftId = draft.id
      if (session === formSession) savedFormId.value = draft.id
    }
    return draft
  })
  queue = operation
  return operation
}

async function preparePublication(job, name) {
  await queue.catch(() => {})
  return prepareActionPublication(job, name)
}

function goToLibrary() { router.push({ name: 'action-library' }) }
</script>

<template>
  <section class="motion-generator-page">
    <div v-if="error" class="panel generator-message" role="alert">
      <p>{{ error }}</p>
      <RouterLink class="btn motion-generate-action" :to="generationRoute(source)">新建生成</RouterLink>
      <button type="button" class="btn" @click="goToLibrary">返回动作库</button>
    </div>
    <div v-else-if="loading" class="panel generator-message" role="status">正在读取草稿…</div>
    <MotionCreateModal v-else :key="formKey" embedded initial-mode="gen" context="library" :source="source"
      :task-id="taskId" :draft="activeDraft || prepared" :save-draft="saveForm" :prepare-publication="preparePublication" @close="goToLibrary" />
  </section>
</template>

<style scoped>
.generator-message { padding: 18px; }
.generator-message .btn { margin-right: 8px; }
</style>
