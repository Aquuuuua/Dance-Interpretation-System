<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import MapZonesOverlay from '../components/MapZonesOverlay.vue'
import CardMore from '../components/CardMore.vue'
import { hasPerm } from '../lib/authStore'
import { maps, addMap, removeMap, mapIsReady, performanceZoneMeters } from '../lib/mapStore'
import { toast } from '../lib/proto'

const router = useRouter()
function openMap(m) { router.push(`/maps/${m.id}`) }
const fmtM = v => (Math.round(v * 10) / 10).toString()

const canUpload = computed(() => hasPerm('maps:upload'))
const canDelete = computed(() => hasPerm('maps:delete'))

const q = ref('')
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

</script>

<template>
  <div class="asset-library-page">
    <div class="layout single">
      <section class="panel map-page-card">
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

        <div class="ugrid">
          <div class="ucard" style="--c:#0891b2" v-for="m in filteredMaps" :key="m.id" @click="openMap(m)">
            <div class="ucover map-cover">
              <MapZonesOverlay :map="m" :rotate="false" />
              <span class="upill status" :class="mapIsReady(m) ? 'ok' : 'warn'">{{ mapIsReady(m) ? '可用' : '待完善' }}</span>
            </div>
            <div class="ubody">
              <div class="utitle">
                <span class="uti">图</span>
                <div class="uname" :title="m.name">{{ m.name }}</div>
                <CardMore :id="'map-' + m.id" :items="[
                  { label: '编辑标注', onClick: () => openMap(m) },
                  { label: '删除', danger: true, disabled: !canDelete, onClick: () => askDelete(m) },
                ]" />
              </div>
              <div class="uchips">
                <span class="key">{{ (m.zones || []).length ? m.zones.length + ' 个分区' : '未标注区域' }}</span>
                <span v-if="performanceZoneMeters(m)" title="表演区长 × 宽">表演区 {{ fmtM(performanceZoneMeters(m).length) }} × {{ fmtM(performanceZoneMeters(m).width) }} m</span>
              </div>
              <div class="umeta">{{ m.uploader }} · {{ String(m.createdAt).slice(5, 10) }}</div>
            </div>
          </div>
        </div>
        <div v-if="!filteredMaps.length" class="empty-table">没有匹配的地图</div>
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
.map-cover { background: #fff; }
.map-thumb { height: 150px; padding: 0; background: var(--panel-2); }
.thumb-delete-btn {
  position: absolute; top: 8px; left: 8px; width: 26px; height: 26px; border-radius: var(--ui-radius, 4px);
  background: #fff; border: 1px solid var(--border); color: var(--text-dim);
  display: flex; align-items: center; justify-content: center; opacity: 0; transform: translateY(-4px);
  transition: opacity .15s ease, transform .15s ease, color .15s ease, border-color .15s ease;
}
.map-status-badge {
  position: absolute; top: 8px; right: 8px; padding: 3px 8px; border-radius: var(--ui-radius, 4px);
  font-size: 10.5px; font-weight: 700; border: 1px solid; z-index: 2;
}
.map-status-badge.ready { color: var(--ok); border-color: rgba(61,220,132,.4); background: rgba(61,220,132,.12); }
.map-status-badge.draft { color: var(--warn); border-color: rgba(255,122,26,.4); background: rgba(255,122,26,.12); }
.map-card:hover .thumb-delete-btn { opacity: 1; transform: translateY(0); }
.thumb-delete-btn svg { width: 14px; height: 14px; fill: currentColor; }
.thumb-delete-btn:hover { background: rgba(229,72,77,.08); border-color: rgba(229,72,77,.45); color: var(--danger); }
.thumb-delete-btn:disabled { opacity: .35; cursor: not-allowed; }
.upload-preview { width: 100%; max-height: 220px; object-fit: contain; border-radius: var(--ui-radius, 4px); border: 1px solid var(--border); background: var(--panel-2); }
.search {
  width: 260px; max-width: 44vw; background: var(--panel-2); border: 1px solid var(--border);
  color: var(--text); border-radius: var(--ui-radius, 4px); padding: 8px 10px; font-size: 13px;
}
.search:focus { outline: none; border-color: var(--accent); }
.table-toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.create-btn { margin-left: auto; }
.field-error { margin-top: 7px; color: var(--danger); font-size: 12px; }
.danger-note { margin: 0; color: var(--text-dim); line-height: 1.6; }
</style>
