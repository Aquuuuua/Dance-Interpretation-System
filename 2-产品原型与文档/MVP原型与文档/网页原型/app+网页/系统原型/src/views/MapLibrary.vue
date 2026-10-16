<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import MapZonesOverlay from '../components/MapZonesOverlay.vue'
import { hasPerm } from '../lib/authStore'
import { maps, addMap, removeMap, mapIsReady, mapCollectionTasks, processMapCollectionTask, taskStatusLabel } from '../lib/mapStore'
import { toast } from '../lib/proto'

const router = useRouter()
function openMap(m) { router.push(`/maps/${m.id}`) }

const canUpload = computed(() => hasPerm('maps:upload'))
const canDelete = computed(() => hasPerm('maps:delete'))

const q = ref('')
const activeTab = ref('maps')
const filteredMaps = computed(() => {
  const key = q.value.trim()
  if (!key) return maps
  return maps.filter(m => m.name.includes(key))
})

const fileInput = ref(null)
function openUpload() {
  if (!canUpload.value) return
  fileInput.value?.click()
}

const showNameModal = ref(false)
const pendingFile = ref(null)
const pendingImageUrl = ref('')
const nameForm = ref('')
const nameError = ref('')

function onFileSelected(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  if (!file.type.startsWith('image/')) { toast('只支持上传图片文件'); return }
  pendingFile.value = file
  const reader = new FileReader()
  reader.onload = () => {
    pendingImageUrl.value = reader.result
    nameForm.value = file.name.replace(/\.[^.]+$/, '')
    nameError.value = ''
    showNameModal.value = true
  }
  reader.readAsDataURL(file)
}

function confirmUpload() {
  if (!nameForm.value.trim()) { nameError.value = '请输入地图名称'; return }
  addMap({ name: nameForm.value.trim(), imageUrl: pendingImageUrl.value, uploader: '当前账号' })
  showNameModal.value = false
  toast('地图上传成功')
}

const pendingDelete = ref(null)
function askDelete(m) { if (canDelete.value) pendingDelete.value = m }
function confirmDelete() {
  if (pendingDelete.value) removeMap(pendingDelete.value.id)
  pendingDelete.value = null
}

function processTask(task) {
  const map = processMapCollectionTask(task.id)
  if (!map) return
  toast('地图已生成，请完成区域标注后发布')
  router.push(`/maps/${map.id}`)
}
</script>

<template>
  <div>
    <PageHeader title="地图与建图任务"></PageHeader>

    <div class="layout single">
      <section class="panel map-page-card">
        <div class="map-tabs" role="tablist" aria-label="地图内容">
          <button :class="{ active: activeTab === 'maps' }" @click="activeTab = 'maps'">地图库</button>
          <button :class="{ active: activeTab === 'tasks' }" @click="activeTab = 'tasks'">
            采集任务 <span v-if="mapCollectionTasks.some(t => t.status === 'pending')" class="task-count">{{ mapCollectionTasks.filter(t => t.status === 'pending').length }}</span>
          </button>
        </div>

        <template v-if="activeTab === 'maps'">
        <div class="table-toolbar">
          <input class="search" type="text" v-model="q" placeholder="搜索地图名称">
          <button
            class="pill-btn primary create-btn"
            :disabled="!canUpload"
            :title="!canUpload ? '没有上传权限，不能新增' : ''"
            @click="openUpload"
          >+ 上传地图</button>
          <input ref="fileInput" type="file" accept="image/*" style="display:none" @change="onFileSelected">
        </div>

        <div class="cardgrid">
          <div class="card map-card" v-for="m in filteredMaps" :key="m.id" @click="openMap(m)">
            <div class="thumb map-thumb">
              <MapZonesOverlay :map="m" :rotate="false" />
              <span class="map-status-badge" :class="mapIsReady(m) ? 'ready' : 'draft'">{{ mapIsReady(m) ? '可用' : '待完善' }}</span>
              <button
                type="button" class="thumb-delete-btn"
                :disabled="!canDelete" :title="canDelete ? '删除' : '没有删除权限'"
                @click.stop="askDelete(m)"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-2 6h10l-.7 11H7.7L7 9Zm3 2v7h1.5v-7H10Zm2.5 0v7H14v-7h-1.5Z"/>
                </svg>
              </button>
            </div>
            <div class="body">
              <div class="name">{{ m.name }}</div>
              <div class="meta">上传人 {{ m.uploader }} · {{ m.createdAt }}</div>
            </div>
          </div>
        </div>
        <div v-if="!filteredMaps.length" class="empty-table">没有匹配的地图</div>
        </template>

        <template v-else>
          <div class="task-intro">App 端现场采集完成后会自动出现在这里。处理生成地图后，仍需进入编辑器标注表演区域才可用于节目编排。</div>
          <div class="collection-list">
            <article class="collection-task" v-for="task in mapCollectionTasks" :key="task.id">
              <img :src="task.imageUrl" :alt="task.siteName + '地图预览'">
              <div class="collection-main">
                <div class="collection-title">{{ task.siteName }}</div>
                <div class="collection-meta">{{ task.device }} · 采集人 {{ task.operator }} · {{ task.createdAt }}</div>
                <div class="collection-meta">采集时长 {{ task.duration }}</div>
              </div>
              <span class="collection-status" :class="task.status">{{ taskStatusLabel(task.status) }}</span>
              <button v-if="task.status === 'pending'" class="btn primary" @click="processTask(task)">处理并生成地图</button>
              <button v-else-if="task.status === 'ready'" class="btn" @click="openMap({ id: task.mapId })">查看地图</button>
              <span v-else class="collection-wait">处理中，请稍候</span>
            </article>
          </div>
        </template>
      </section>
    </div>

    <!-- 上传后命名 -->
    <div class="modal-mask" v-if="showNameModal" @click.self="showNameModal = false">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">给这张地图起个名字</div>
          <button class="modal-close" @click="showNameModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="field full">
            <img class="upload-preview" :src="pendingImageUrl" alt="预览">
          </div>
          <div class="field">
            <label>地图名称</label>
            <input type="text" v-model="nameForm" placeholder="例如：展厅二楼">
          </div>
          <div class="field-error" v-if="nameError">{{ nameError }}</div>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="showNameModal = false">取消</button>
          <button class="btn primary" @click="confirmUpload">保存</button>
        </div>
      </div>
    </div>

    <!-- 删除确认 -->
    <div class="modal-mask" v-if="pendingDelete" @click.self="pendingDelete = null">
      <div class="modal-panel">
        <div class="modal-head">
          <div class="modal-title">删除地图「{{ pendingDelete.name }}」？</div>
          <button class="modal-close" @click="pendingDelete = null">×</button>
        </div>
        <div class="modal-body">
          <p class="danger-note">删除后无法恢复，绑定过这张地图的节目不会被删除，只是会失去地图预览。</p>
        </div>
        <div class="modal-actions">
          <button class="btn" @click="pendingDelete = null">取消</button>
          <button class="btn danger" @click="confirmDelete">删除</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.map-page-card { padding: 16px; }
.map-tabs { display: flex; gap: 22px; border-bottom: 1px solid var(--border); margin-bottom: 16px; }
.map-tabs button { position: relative; padding: 0 2px 10px; border: 0; background: none; color: var(--text-faint); font: inherit; font-weight: 700; cursor: pointer; }
.map-tabs button.active { color: var(--accent); }
.map-tabs button.active::after { content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; background: var(--accent); }
.task-count { display: inline-flex; align-items: center; justify-content: center; min-width: 17px; height: 17px; padding: 0 4px; margin-left: 3px; border-radius: 9px; background: var(--danger); color: #fff; font-size: 10px; }
.task-intro { margin: 0 0 14px; padding: 10px 12px; border-radius: 8px; background: var(--panel-2); color: var(--text-dim); font-size: 12px; line-height: 1.6; }
.collection-list { display: grid; gap: 10px; }
.collection-task { display: flex; align-items: center; gap: 14px; padding: 10px; border: 1px solid var(--border); border-radius: 10px; background: var(--panel); }
.collection-task > img { width: 92px; height: 58px; object-fit: cover; border-radius: 6px; background: var(--panel-2); }
.collection-main { flex: 1; min-width: 0; }
.collection-title { font-weight: 700; margin-bottom: 5px; }
.collection-meta { color: var(--text-faint); font-size: 12px; line-height: 1.5; }
.collection-status { padding: 4px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: var(--panel-2); color: var(--text-dim); }
.collection-status.pending { color: var(--warn); background: rgba(255,122,26,.12); }
.collection-status.ready { color: var(--ok); background: rgba(61,220,132,.12); }
.collection-status.processing { color: var(--accent); background: var(--accent-soft); }
.collection-wait { min-width: 110px; text-align: right; color: var(--text-faint); font-size: 12px; }
.map-card { cursor: pointer; }
.map-thumb { height: 150px; padding: 0; background: var(--panel-2); }
.thumb-delete-btn {
  position: absolute; top: 8px; left: 8px; width: 26px; height: 26px; border-radius: 7px;
  background: #fff; border: 1px solid var(--border); color: var(--text-dim);
  display: flex; align-items: center; justify-content: center; opacity: 0; transform: translateY(-4px);
  transition: opacity .15s ease, transform .15s ease, color .15s ease, border-color .15s ease;
}
.map-status-badge {
  position: absolute; top: 8px; right: 8px; padding: 3px 8px; border-radius: 999px;
  font-size: 10.5px; font-weight: 700; border: 1px solid; z-index: 2;
}
.map-status-badge.ready { color: var(--ok); border-color: rgba(61,220,132,.4); background: rgba(61,220,132,.12); }
.map-status-badge.draft { color: var(--warn); border-color: rgba(255,122,26,.4); background: rgba(255,122,26,.12); }
.map-card:hover .thumb-delete-btn { opacity: 1; transform: translateY(0); }
.thumb-delete-btn svg { width: 14px; height: 14px; fill: currentColor; }
.thumb-delete-btn:hover { background: rgba(229,72,77,.08); border-color: rgba(229,72,77,.45); color: var(--danger); }
.thumb-delete-btn:disabled { opacity: .35; cursor: not-allowed; }
.upload-preview { width: 100%; max-height: 220px; object-fit: contain; border-radius: 8px; border: 1px solid var(--border); background: var(--panel-2); }
.search {
  width: 260px; max-width: 44vw; background: var(--panel-2); border: 1px solid var(--border);
  color: var(--text); border-radius: 7px; padding: 8px 10px; font-size: 13px;
}
.search:focus { outline: none; border-color: var(--accent); }
.table-toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.create-btn { margin-left: auto; }
.field-error { margin-top: 7px; color: var(--danger); font-size: 12px; }
.danger-note { margin: 0; color: var(--text-dim); line-height: 1.6; }
</style>
