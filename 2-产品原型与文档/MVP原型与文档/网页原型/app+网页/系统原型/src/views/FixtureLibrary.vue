<script setup>
import { computed, ref } from 'vue'
import PageHeader from '../components/PageHeader.vue'
import CardMore from '../components/CardMore.vue'
import { hasPerm } from '../lib/authStore'
import { maps } from '../lib/mapStore'
import { toast } from '../lib/proto'
import {
  FIXTURE_TYPES, FIXTURE_KINDS, CHANNEL_FUNCS, CAP_LABELS, capLabelsOf, fallbacksFor, fixtureStatus, chmapIssues,
  isLockedFixture, blankFixture, cloneFixture, saveFixture, removeFixture, fitChmap,
} from '../lib/fixtureStore'

// 灯位在地图上，所以和地图同一个权限：能改地图灯位的人才能维护灯型
const canEdit = computed(() => hasPerm('maps:upload'))

const q = ref('')
const filtered = computed(() => {
  const key = q.value.trim()
  return key ? FIXTURE_TYPES.filter(t => t.name.includes(key) || t.kind.includes(key)) : FIXTURE_TYPES
})

// 哪些地图的哪些灯位在用这个灯型：在用的不能删
function usageOf(key) {
  return maps.flatMap(m => {
    const n = (m.lights || []).filter(l => l.type === key).length
    return n ? [{ name: m.name, n }] : []
  })
}
const usedCount = key => usageOf(key).reduce((s, u) => s + u.n, 0)
const usageText = key => usageOf(key).map(u => `${u.name} ${u.n} 个灯位`).join('、')

const draft = ref(null)
const readOnly = ref(false)
const nameError = ref('')
const originalChannels = ref(0)
function openEditor(t, ro = false) {
  draft.value = JSON.parse(JSON.stringify(t))
  draft.value.chmap = fitChmap(draft.value.chmap, draft.value.channels)
  readOnly.value = ro
  nameError.value = ''
  originalChannels.value = t.channels
}
const openCard = t => openEditor(t, isLockedFixture(t) || !canEdit.value)
const openNew = () => { if (canEdit.value) openEditor(blankFixture()) }
function openCopy(t) { if (canEdit.value) openEditor(cloneFixture(t)) }

function setChannels(v) {
  const n = Math.max(1, Math.min(64, Math.round(Number(v)) || 1))
  draft.value.channels = n
  draft.value.chmap = fitChmap(draft.value.chmap, n)
}
const clampDeg = v => Math.max(0, Math.min(720, Math.round(Number(v)) || 0))
const issues = computed(() => draft.value && !readOnly.value ? chmapIssues(draft.value) : [])
const dialogUsage = computed(() => draft.value?.key ? usedCount(draft.value.key) : 0)
const channelsChanged = computed(() => dialogUsage.value && draft.value.channels !== originalChannels.value)

function save() {
  const name = draft.value.name.trim()
  if (!name) { nameError.value = '请输入灯型名称'; return }
  if (FIXTURE_TYPES.some(t => t.key !== draft.value.key && t.name === name)) { nameError.value = '已有同名灯型'; return }
  saveFixture({ ...draft.value, name })
  toast(`已保存「${name}」`)
  draft.value = null
}

const pendingDelete = ref(null)
function confirmDelete() {
  removeFixture(pendingDelete.value.key)
  toast(`已删除「${pendingDelete.value.name}」`)
  pendingDelete.value = null
}
function menuItems(t) {
  const used = usedCount(t.key), locked = isLockedFixture(t)
  return [
    { label: locked || !canEdit.value ? '查看' : '编辑', onClick: () => openCard(t) },
    { label: '复制', disabled: !canEdit.value, onClick: () => openCopy(t) },
    {
      label: '删除', danger: true, disabled: locked || used > 0 || !canEdit.value,
      title: locked ? '灯光台正在用的灯型，不能删' : used ? `${usageText(t.key)}在用，先到地图里换灯型` : '',
      onClick: () => { pendingDelete.value = t },
    },
  ]
}
</script>

<template>
  <div class="asset-library-page">
    <PageHeader title="灯具库"></PageHeader>

    <div class="layout single">
      <section class="panel fx-page">
        <div class="table-toolbar">
          <input class="search" type="text" v-model="q" placeholder="搜索灯型名称">
          <button class="pill-btn primary create-btn" :disabled="!canEdit" :title="!canEdit ? '没有地图上传权限，不能新增' : ''" @click="openNew">+ 新增灯型</button>
        </div>

        <div class="ugrid">
          <div class="ucard fx-ucard" style="--c:#4f6ef7" v-for="t in filtered" :key="t.key" @click="openCard(t)">
            <div class="ucover fx-cover">
              <svg viewBox="0 0 80 64" width="84" height="67" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <template v-if="t.kind === '摇头灯'">
                  <path d="M26 10h28M40 10v6M28 16h24l3 16H25z" /><rect x="29" y="32" width="22" height="12" rx="3" /><path d="M33 44 24 60M47 44l9 16" opacity=".45" />
                </template>
                <template v-else-if="t.kind === '帕灯'">
                  <rect x="24" y="14" width="32" height="24" rx="5" /><path d="M16 26h8M56 26h8M34 38 28 56M46 38l6 18" /><path d="M31 26h18" opacity=".45" />
                </template>
                <template v-else-if="t.kind === '面光灯'">
                  <path d="M26 12h28l5 22H21zM40 34v10" /><path d="M30 44h20M24 52h32" opacity=".45" />
                </template>
                <template v-else>
                  <circle cx="40" cy="26" r="13" /><path d="M34 44h12M36 52h8" />
                </template>
              </svg>
              <span class="upill scope" v-if="usedCount(t.key)" :title="usageText(t.key)">{{ usedCount(t.key) }} 个灯位在用</span>
              <span class="upill status" :class="fixtureStatus(t).level">{{ fixtureStatus(t).text }}</span>
            </div>
            <div class="ubody">
              <div class="utitle">
                <span class="uti">灯</span>
                <div class="uname" :title="t.name">{{ t.name }}</div>
                <CardMore :id="'fx-' + t.key" :items="menuItems(t)" />
              </div>
              <div class="uchips">
                <span v-for="c in capLabelsOf(t.caps).slice(0, 3)" :key="c">{{ c }}</span>
                <span v-if="capLabelsOf(t.caps).length > 3" :title="capLabelsOf(t.caps).join(' · ')">+{{ capLabelsOf(t.caps).length - 3 }}</span>
                <span v-if="!capLabelsOf(t.caps).length">只有亮度</span>
              </div>
              <div class="umeta">{{ t.channels }} 通道<template v-if="t.caps.move"> · 水平 {{ t.pan }}° / 俯仰 {{ t.tilt }}°</template></div>
            </div>
          </div>
        </div>
        <div v-if="!filtered.length" class="empty-table">没有匹配的灯型</div>
      </section>
    </div>

    <!-- 新增 / 编辑 / 查看 -->
    <div class="modal-mask" v-if="draft" @click.self="draft = null">
      <div class="modal-panel fx-dialog">
        <div class="modal-head">
          <div class="modal-title">{{ readOnly ? draft.name : draft.key ? '编辑灯型' : '新增灯型' }}</div>
          <span class="fx-lock" v-if="readOnly && draft.supported" title="灯光台按这份通道表写死驱动，改了也不会生效。要做相近的灯型可以复制一份">灯光台在用，只能查看</span>
          <button class="modal-close" @click="draft = null">×</button>
        </div>
        <div class="modal-body fx-body">
          <div class="fx-col">
            <div class="fx-grid">
              <label class="fx-span2">名称
                <input type="text" v-model="draft.name" :disabled="readOnly" placeholder="例如：300W 光束摇头灯" @input="nameError = ''">
                <span class="field-error" v-if="nameError">{{ nameError }}</span>
              </label>
              <label>类型
                <select v-model="draft.kind" :disabled="readOnly"><option v-for="k in FIXTURE_KINDS" :key="k">{{ k }}</option></select>
              </label>
              <label>通道数
                <input type="number" min="1" max="64" :value="draft.channels" :disabled="readOnly" @change="setChannels($event.target.value)">
              </label>
              <template v-if="draft.caps.move">
                <label>水平行程（°）
                  <input type="number" min="0" max="720" :value="draft.pan" :disabled="readOnly" @change="draft.pan = clampDeg($event.target.value)">
                </label>
                <label>俯仰行程（°）
                  <input type="number" min="0" max="720" :value="draft.tilt" :disabled="readOnly" @change="draft.tilt = clampDeg($event.target.value)">
                </label>
              </template>
            </div>

            <div class="fx-sec">能力</div>
            <div class="fx-caps">
              <label v-for="(label, k) in CAP_LABELS" :key="k"><input type="checkbox" v-model="draft.caps[k]" :disabled="readOnly">{{ label }}</label>
            </div>

            <label class="fx-note-field">说明
              <textarea rows="2" v-model="draft.note" :disabled="readOnly" placeholder="说明书型号、现场注意事项"></textarea>
            </label>

            <template v-if="fallbacksFor(draft.caps).length">
              <div class="fx-sec">节目用到缺的能力时，灯光台这样降级</div>
              <ul class="fx-fallback"><li v-for="f in fallbacksFor(draft.caps)" :key="f">{{ f }}</li></ul>
            </template>
          </div>

          <div class="fx-col">
            <div class="fx-sec fx-sec-top">通道表<span>照灯的说明书填</span></div>
            <div class="fx-chmap">
              <label v-for="(c, i) in draft.chmap" :key="i">
                <b>CH{{ i + 1 }}</b>
                <select v-model="draft.chmap[i]" :disabled="readOnly" :class="{ empty: !c }">
                  <option value="">未设定</option>
                  <option v-for="f in CHANNEL_FUNCS" :key="f.key" :value="f.key">{{ f.label }}</option>
                </select>
              </label>
            </div>
          </div>
        </div>
        <div class="fx-tips" v-if="issues.length || channelsChanged">
          <p v-if="issues.length">{{ issues.join('；') }}。可以先保存，补完前显示「待补通道表」。</p>
          <p v-if="channelsChanged">通道数改了，有 {{ dialogUsage }} 个灯位在用：{{ usageText(draft.key) }}。回到地图点「自动排接线」或核对地址。</p>
        </div>
        <div class="modal-actions">
          <template v-if="readOnly">
            <button class="btn" v-if="canEdit" @click="openCopy(draft)">复制一份</button>
            <button class="btn primary" @click="draft = null">关闭</button>
          </template>
          <template v-else>
            <button class="btn" @click="draft = null">取消</button>
            <button class="btn primary" @click="save">保存</button>
          </template>
        </div>
      </div>
    </div>

    <!-- 删除确认 -->
    <div class="modal-mask" v-if="pendingDelete" @click.self="pendingDelete = null">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">删除灯型「{{ pendingDelete.name }}」？</div>
          <button class="modal-close" @click="pendingDelete = null">×</button>
        </div>
        <div class="modal-body"><p class="fx-danger">目前没有灯位在用它。删除后这份档案和通道表无法恢复。</p></div>
        <div class="modal-actions">
          <button class="btn" @click="pendingDelete = null">取消</button>
          <button class="btn danger" @click="confirmDelete">删除</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fx-page { padding: 16px; }
.search { width: 260px; max-width: 44vw; background: var(--panel-2); border: 1px solid var(--border); color: var(--text); border-radius: var(--ui-radius, 4px); padding: 8px 10px; font-size: 13px; }
.search:focus { outline: none; border-color: var(--accent); }
.table-toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.create-btn { margin-left: auto; }
.fx-cover { color: #6f85e8; }
.fx-dialog { width: min(780px, 94vw); }
.fx-lock { margin-left: 10px; padding: 2px 8px; border-radius: var(--ui-radius, 4px); background: #e8f7ee; color: #15803d; font-size: 11px; font-weight: 700; }
.fx-lock + .modal-close { margin-left: auto; }
.fx-body { display: grid; grid-template-columns: minmax(0, 1fr) 290px; gap: 18px; max-height: 62vh; overflow-y: auto; }
.fx-col { min-width: 0; }
.fx-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.fx-span2 { grid-column: span 2; }
.fx-grid label, .fx-note-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-dim); }
.fx-body input[type=text], .fx-body input[type=number], .fx-body select, .fx-body textarea { box-sizing: border-box; width: 100%; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel); color: var(--text); font: inherit; font-size: 13px; }
.fx-body input:focus, .fx-body select:focus, .fx-body textarea:focus { outline: none; border-color: #4f6ef7; }
.fx-body input[type=text]:disabled, .fx-body input[type=number]:disabled, .fx-body select:disabled, .fx-body textarea:disabled { background: var(--panel-2); color: var(--text-dim); cursor: not-allowed; }
.fx-sec { margin: 14px 0 7px; font-size: 12px; font-weight: 700; color: var(--text); }
.fx-sec-top { margin-top: 0; }
.fx-sec span { margin-left: 6px; font-weight: 400; color: var(--text-faint); }
.fx-caps { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: 12.5px; }
.fx-caps label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
.fx-caps input { accent-color: #4f6ef7; }
.fx-note-field { margin-top: 14px; }
.fx-note-field textarea { resize: vertical; }
.fx-fallback { margin: 0; padding-left: 16px; font-size: 11.5px; line-height: 1.7; color: var(--text-faint); }
.fx-chmap { display: grid; gap: 5px; }
.fx-chmap label { display: grid; grid-template-columns: 38px 1fr; align-items: center; gap: 6px; font-size: 12px; }
.fx-chmap b { font-weight: 600; color: var(--text-dim); font-variant-numeric: tabular-nums; }
.fx-chmap select { padding: 4px 6px; }
.fx-chmap select.empty { color: #b45309; border-color: #f5c98a; }
.fx-tips { margin: 0 20px; padding: 7px 10px; border-radius: var(--ui-radius, 4px); background: #fff4e5; color: #b45309; font-size: 12px; line-height: 1.6; }
.fx-tips p { margin: 0; }
.field-error { color: var(--danger); font-size: 12px; }
.fx-danger { margin: 0; color: var(--text-dim); line-height: 1.6; }
@media (max-width: 640px) { .fx-body { grid-template-columns: 1fr; } }
</style>
