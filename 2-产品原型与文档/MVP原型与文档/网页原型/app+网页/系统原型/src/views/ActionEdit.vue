<script setup>
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { ROBOT_MODELS, addAction } from '../lib/actionStore'
import { startSkeletonPreview } from '../lib/proto'

const route = useRoute()
const router = useRouter()
const kind = computed(() => route.query.type === 'robot' ? 'robot' : 'human')

const FORMAT_RULES = {
  human: { exts: ['mp4', 'mov', 'avi', 'bvh', 'fbx'], maxMB: 500, hint: '支持 mp4 / mov / avi 视频，或 bvh / fbx 动捕数据，单文件不超过 500MB' },
  robot: { exts: ['csv', 'json', 'bvh', 'fbx'], maxMB: 200, hint: '支持 csv / json 关节序列，或 bvh / fbx 动捕数据，单文件不超过 200MB' },
}
const rules = computed(() => FORMAT_RULES[kind.value])

// ---- 表单：动作名称 + 适配机型 ----
const form = reactive({ name: '', model: '', category: '' })
const nameError = ref('')

// ---- 处理选项：部分步骤并非每条数据都需要，由人工勾选决定是否执行 ----
const opts = reactive({
  footlock: true, // 脚步锁定校正：有位移/落地类动作需要，纯上肢动作可不勾
  loopfix: false, // 循环优化：仅循环播放类动作（如原地踏步）需要首尾自然衔接
})

function stepDefs() {
  return [
    { key: 'parse', label: '文件上传与骨骼/关节数据解析', optional: false },
    { key: 'denoise', label: '轨迹去噪', optional: false },
    { key: 'smooth', label: '平滑与补帧', optional: false },
    { key: 'footlock', label: '脚步锁定校正', optional: true, enabled: () => opts.footlock },
    { key: 'loopfix', label: '循环优化（首尾自然过渡）', optional: true, enabled: () => opts.loopfix },
    { key: 'finalize', label: '动作片段生成与预览', optional: false },
  ]
}

// stage: form -> drop -> processing -> done
const stage = ref('form')
const dragOver = ref(false)
const file = ref(null)
const fileError = ref('')
const steps = ref([])
let timer = null

function validateForm() {
  nameError.value = form.name.trim() ? '' : '请输入动作名称'
  return !nameError.value
}
function goToUpload() {
  if (!validateForm()) return
  stage.value = 'drop'
}

function checkFile(f) {
  const ext = f.name.split('.').pop().toLowerCase()
  if (!rules.value.exts.includes(ext)) return `不支持的文件格式 .${ext}，${rules.value.hint}`
  if (f.size > rules.value.maxMB * 1024 * 1024) return `文件超过 ${rules.value.maxMB}MB 限制`
  return ''
}
function onDrop(e) {
  dragOver.value = false
  const f = e.dataTransfer.files[0]
  if (f) handleFile(f)
}
function onPick(e) {
  const f = e.target.files[0]
  if (f) handleFile(f)
  e.target.value = ''
}
function handleFile(f) {
  const err = checkFile(f)
  if (err) { fileError.value = err; return }
  fileError.value = ''
  file.value = f
  startProcessing()
}
function fmtSize(bytes) {
  if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB'
  return (bytes / 1024).toFixed(0) + ' KB'
}

function startProcessing() {
  stage.value = 'processing'
  steps.value = stepDefs().map(s => ({
    ...s,
    status: s.optional && !s.enabled() ? 'skipped' : 'pending',
  }))
  runNext(0)
}
function runNext(i) {
  if (i >= steps.value.length) { stage.value = 'done'; return }
  if (steps.value[i].status === 'skipped') { runNext(i + 1); return }
  steps.value[i].status = 'processing'
  timer = setTimeout(() => {
    steps.value[i].status = 'done'
    runNext(i + 1)
  }, 650)
}
onBeforeUnmount(() => { clearTimeout(timer); stopPreview() })

// 处理阶段一开始就把预览画布转起来（呈现"正在处理的就是这段动作"），而不是等全部步骤跑完
// 才出现——用户反馈过页面太空/看不到东西在处理什么，这里跟 DanceWorkbench 的骨架预览走同一套
// startSkeletonPreview，保持视觉语言一致。
const previewCanvas = ref(null)
let previewStop = null
function stopPreview() { if (previewStop) { previewStop(); previewStop = null } }
watch(previewCanvas, (el) => {
  stopPreview()
  if (el) previewStop = startSkeletonPreview(el, { color: '#2dd6c4', grid: true })
})

function confirmSave() {
  addAction(kind.value, {
    name: form.name.trim(),
    type: kind.value === 'human' ? (form.category || '未分类') : (ROBOT_MODELS[form.model]?.label || '未分类'),
    model: form.model,
  })
  router.push('/actions')
}
function cancel() { router.push('/actions') }
</script>

<template>
  <div>
    <PageHeader :title="kind === 'human' ? '新建人体原子动作' : '新建机器人原子动作'" :crumbs="[{label:'动作库生成与管理', to:'/actions'}, {label:'新建'}]" />

    <div class="layout single">
      <div class="panel edit-panel">

        <!-- 阶段一：基本信息 -->
        <section v-if="stage === 'form'" class="stage-form">
          <div class="field">
            <label>动作名称 <span class="req">*</span></label>
            <input type="text" v-model="form.name" placeholder="例如：挥手致意" @input="nameError = ''">
            <div class="field-error" v-if="nameError">{{ nameError }}</div>
          </div>
          <div class="field">
            <label>适配机型</label>
            <div class="model-grid">
              <div v-for="(m, key) in ROBOT_MODELS" :key="key" class="model-card" :class="{active: form.model === key}" @click="form.model = key">
                <div class="model-name">{{ m.label }}</div>
                <div class="model-note">{{ m.note }}</div>
              </div>
            </div>
          </div>
          <div class="field" v-if="kind === 'human'">
            <label>分类标签</label>
            <input type="text" v-model="form.category" placeholder="例如：互动 · 全身（可选）">
          </div>

          <div class="field">
            <label>处理选项 <span class="field-hint">— 并非每条数据都需要，可按素材实际情况勾选</span></label>
            <div class="opt-row">
              <label class="opt-check">
                <input type="checkbox" v-model="opts.footlock">
                <span>脚步锁定校正</span>
                <span class="opt-note">有落地/位移的动作建议勾选，避免滑步；纯上肢动作可不勾</span>
              </label>
              <label class="opt-check">
                <input type="checkbox" v-model="opts.loopfix">
                <span>循环优化</span>
                <span class="opt-note">仅用于需要无缝循环播放的动作（如原地踏步、待机动作）</span>
              </label>
            </div>
          </div>

          <div class="form-actions">
            <button class="pill-btn" @click="cancel">取消</button>
            <button class="pill-btn primary" @click="goToUpload">下一步：上传素材</button>
          </div>
        </section>

        <!-- 阶段二：拖拽上传 -->
        <section v-else-if="stage === 'drop'" class="stage-drop">
          <div class="dropzone" :class="{over: dragOver}"
               @dragover.prevent="dragOver = true" @dragleave="dragOver = false" @drop.prevent="onDrop">
            <div class="drop-icon">⇧</div>
            <div class="drop-title">拖拽文件到此处，或点击选择文件</div>
            <div class="drop-hint">{{ rules.hint }}</div>
            <label class="pill-btn primary pick-btn">
              选择文件
              <input type="file" class="hidden-input" :accept="rules.exts.map(e=>'.'+e).join(',')" @change="onPick">
            </label>
            <div class="field-error" v-if="fileError">{{ fileError }}</div>
          </div>
          <div class="form-actions">
            <button class="pill-btn" @click="stage = 'form'">上一步</button>
          </div>
        </section>

        <!-- 阶段三：处理过程（文件信息 → 预览窗口 → 步骤清单；含人工跳过的选项步骤） -->
        <section v-else-if="stage === 'processing' || stage === 'done'" class="stage-process">
          <div class="file-card">
            <div class="file-icon">🎬</div>
            <div class="file-info">
              <div class="file-name">{{ file?.name }}</div>
              <div class="file-size">{{ file ? fmtSize(file.size) : '' }}</div>
            </div>
            <div class="file-status" :class="{done: stage === 'done'}">{{ stage === 'done' ? '处理完成' : '处理中…' }}</div>
          </div>

          <div class="previewbox">
            <span class="badge accent">动作预览</span>
            <canvas ref="previewCanvas"></canvas>
            <span class="label">{{ stage === 'done' ? '预览基于处理后的骨骼数据生成' : '解析中，动作片段生成后可预览完整效果' }}</span>
          </div>

          <div class="stepper">
            <div class="step" v-for="(s, i) in steps" :key="s.key">
              <div class="step-line" v-if="i > 0"></div>
              <div class="step-dot" :class="s.status">
                <span v-if="s.status === 'done'">✓</span>
                <span v-else-if="s.status === 'skipped'">–</span>
              </div>
              <div class="step-body">
                <div class="step-label">{{ s.label }}</div>
                <div class="step-sub" v-if="s.status === 'skipped'">已跳过（人工设置为不执行）</div>
              </div>
            </div>
          </div>

          <div class="form-actions" v-if="stage === 'done'">
            <button class="pill-btn" @click="cancel">取消</button>
            <button class="pill-btn primary" @click="confirmSave">确认入库</button>
          </div>
        </section>

      </div>
    </div>
  </div>
</template>

<style scoped>
.edit-panel { max-width: 640px; margin: 0 auto; }
.field { margin-bottom: 20px; }
.field label { display: block; font-size: 12.5px; font-weight: 600; color: var(--text); margin-bottom: 8px; }
.field-hint { font-weight: 400; color: var(--text-faint); font-size: 11.5px; }
.req { color: #ef4444; }
.field input[type=text] { width: 100%; background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: var(--ui-radius, 4px); padding: 9px 12px; font-size: 13px; box-sizing: border-box; }
.field input[type=text]:focus { outline: none; border-color: var(--accent); }
.field-error { color: #ef4444; font-size: 11.5px; margin-top: 6px; }

.model-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; }
.model-card { border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); padding: 10px 12px; cursor: pointer; transition: border-color .15s, background .15s; }
.model-card:hover { border-color: var(--accent); }
.model-card.active { border-color: var(--accent); background: rgba(59,130,246,.08); }
.model-name { font-size: 12.5px; font-weight: 600; color: var(--text); margin-bottom: 4px; }
.model-note { font-size: 11px; color: var(--text-faint); line-height: 1.4; }

.opt-row { display: flex; flex-direction: column; gap: 10px; }
.opt-check { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); padding: 10px 12px; cursor: pointer; }
.opt-check input { accent-color: var(--accent); }
.opt-check span:nth-child(2) { font-size: 12.5px; font-weight: 600; color: var(--text); }
.opt-note { font-size: 11px; color: var(--text-faint); }

.form-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 24px; }

.stage-drop { display: flex; flex-direction: column; align-items: center; }
.dropzone { width: 100%; border: 2px dashed var(--border); border-radius: var(--ui-radius, 4px); padding: 48px 24px; display: flex; flex-direction: column; align-items: center; text-align: center; transition: border-color .15s, background .15s; box-sizing: border-box; }
.dropzone.over { border-color: var(--accent); background: rgba(59,130,246,.06); }
.drop-icon { width: 48px; height: 48px; border-radius: 50%; background: rgba(59,130,246,.12); color: var(--accent); display: flex; align-items: center; justify-content: center; font-size: 20px; margin-bottom: 14px; }
.drop-title { font-size: 13.5px; font-weight: 600; color: var(--text); margin-bottom: 6px; }
.drop-hint { font-size: 11.5px; color: var(--text-faint); margin-bottom: 18px; }
.pick-btn { position: relative; cursor: pointer; }
.hidden-input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }

.previewbox { background: #04070d; border-radius: var(--ui-radius, 4px); height: 220px; width: 100%; position: relative; overflow: hidden; margin-bottom: 24px; }
.previewbox canvas { width: 100%; height: 100%; display: block; }
.previewbox .badge { position: absolute; top: 12px; left: 12px; font-size: 10.5px; font-weight: 700; padding: 3px 9px; border-radius: var(--ui-radius, 4px); background: rgba(45,214,196,.16); color: #2dd6c4; letter-spacing: .04em; }
.previewbox .label { position: absolute; bottom: 10px; left: 12px; right: 12px; font-size: 11px; color: rgba(255,255,255,.45); }

.file-card { display: flex; align-items: center; gap: 12px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); padding: 12px 14px; margin-bottom: 24px; }
.file-icon { width: 36px; height: 36px; border-radius: var(--ui-radius, 4px); background: rgba(59,130,246,.12); display: flex; align-items: center; justify-content: center; font-size: 16px; flex-shrink: 0; }
.file-info { flex: 1; min-width: 0; }
.file-name { font-size: 12.5px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.file-size { font-size: 11px; color: var(--text-faint); }
.file-status { font-size: 11.5px; font-weight: 600; color: var(--accent); flex-shrink: 0; }
.file-status.done { color: #22c55e; }

.stepper { display: flex; flex-direction: column; }
.step { position: relative; display: flex; gap: 14px; padding-bottom: 22px; }
.step:last-child { padding-bottom: 0; }
.step-line { position: absolute; left: 8px; top: -14px; width: 2px; height: 14px; background: var(--border); }
.step-dot { width: 18px; height: 18px; border-radius: 50%; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #fff; border: 2px solid var(--border); box-sizing: border-box; }
.step-dot.pending { background: transparent; border-color: var(--border); }
.step-dot.processing { border-color: #f59e0b; animation: pulse 1.1s infinite; }
.step-dot.done { background: #22c55e; border-color: #22c55e; }
.step-dot.skipped { background: transparent; border-color: var(--text-faint); color: var(--text-faint); }
.step-body { padding-top: 1px; }
.step-label { font-size: 12.5px; color: var(--text); font-weight: 500; }
.step-sub { font-size: 11px; color: var(--text-faint); margin-top: 2px; }
@keyframes pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(245,158,11,.35); } 50% { box-shadow: 0 0 0 4px rgba(245,158,11,.15); } }
</style>
