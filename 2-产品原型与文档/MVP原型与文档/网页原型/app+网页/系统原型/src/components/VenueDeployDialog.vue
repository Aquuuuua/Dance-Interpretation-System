<script setup>
// 现场部署：把这张场地地图上标好的灯位，和现场真实的灯对上。五步：
//   ① 连接灯光台（本机 light_studio），广播找转换器 → ② 同步灯位（灯光台按灯位生成接线）→
//   ③ 认灯（逐台闪一下，确认地图上这个位置就是它，不对就对调接线）→ ④ 校准方向（把灯头对准舞台中心，记为正前方）→ ⑤ 完成。
// 接线、认灯、校准的结果都存在地图的灯位上（场地档案），同一场地下次直接用；节目用这张地图时按这些灯翻译。
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { consoleState, consoleCall, panDeg, tiltDeg } from '../lib/lightConsole'
import { fixtureType, fixtureStatus, patchText, patchClashes } from '../lib/fixtureStore'
import { toast } from '../lib/proto'

const props = defineProps({ map: { type: Object, required: true } })
defineEmits(['close'])

const STEPS = ['连接灯光台', '同步灯位', '认灯', '校准方向', '完成']
const step = ref(0)
const st = ref(null) // 灯光台状态（连不上为 null）
const err = ref('')
let timer = null
async function refresh() { try { st.value = await consoleState() } catch { st.value = null } }
onMounted(() => { refresh(); timer = setInterval(refresh, 800) })
onBeforeUnmount(() => clearInterval(timer))

const lights = computed(() => [...props.map.lights].sort((a, b) => a.x - b.x))
const clashes = computed(() => patchClashes(props.map.lights))
const groupOf = id => st.value?.venue?.lights?.find(l => l.id === id)?.group ?? -1
const synced = computed(() => lights.value.filter(l => groupOf(l.id) >= 0))
const movers = computed(() => synced.value.filter(l => fixtureType(l.type).caps.move))
const run = async fn => { try { err.value = ''; await fn() } catch (e) { err.value = e.message } }

// ① 找转换器
const nodes = computed(() => st.value?.nodes || [])
const discover = () => run(() => consoleCall({ action: 'discover' }))
function useNode(ip) {
  props.map.lights.forEach(l => { l.patch = { ...(l.patch || { universe: 0, address: 1 }), node: ip } })
  toast('所有灯都改成接在转换器 ' + ip)
}

// ② 同步灯位
const syncResult = ref(null)
const sync = () => run(async () => {
  if (clashes.value.size) throw new Error('有灯的接线通道重叠（标红的），先在灯位列表里改好地址')
  syncResult.value = await consoleCall({
    action: 'venue',
    venue: { name: props.map.name, lights: props.map.lights.map(l => ({ id: l.id, name: l.name, type: l.type, x: l.x, node: l.patch?.node, universe: l.patch?.universe, address: l.patch?.address })) },
  })
  props.map.lights.forEach(l => { l.identified = false })
})

// ③ 认灯
const flashing = ref('')
const flash = l => run(async () => {
  const r = await consoleCall({ action: 'identify', group: groupOf(l.id), seconds: 3 })
  flashing.value = l.id; setTimeout(() => { if (flashing.value === l.id) flashing.value = '' }, 3000)
  if (!r.output) toast('灯光台的硬件输出还关着：在灯光台点「开启硬件输出」后才看得到灯闪')
})
function swapWith(l, otherId) {
  const o = props.map.lights.find(x => x.id === otherId)
  if (!o) return
  const p = l.patch; l.patch = o.patch; o.patch = p
  l.identified = o.identified = false
  syncResult.value = null
  toast(`已把「${l.name}」和「${o.name}」的接线对调，重新同步一次`)
  step.value = 1
}

// ④ 校准方向
const aimL = ref(null), aimPan = ref(127.5), aimTilt = ref(128)
let aimTimer = null
function sendAim() {
  clearTimeout(aimTimer)
  aimTimer = setTimeout(() => run(() => consoleCall({ action: 'aim', group: groupOf(aimL.value.id), pan: +aimPan.value, tilt: +aimTilt.value })), 80)
}
function startAim(l) { aimL.value = l; aimPan.value = l.calib?.pan ?? 127.5; aimTilt.value = l.calib?.tilt ?? 128; sendAim() }
function saveCalib() {
  aimL.value.calib = { pan: Math.round(+aimPan.value * 10) / 10, tilt: Math.round(+aimTilt.value * 10) / 10 }
  toast(`已记下「${aimL.value.name}」的正前方`)
  aimL.value = null
}

const canNext = computed(() => step.value === 0 ? !!st.value : step.value === 1 ? synced.value.length > 0 : true)
</script>

<template>
  <div class="modal-mask" style="z-index:120;" @click.self="$emit('close')">
    <div class="modal-panel deploy">
      <div class="modal-head">
        <div class="modal-title">现场部署 · {{ map.name }}</div>
        <button class="modal-close" @click="$emit('close')">×</button>
      </div>
      <div class="steps">
        <button type="button" v-for="(s, i) in STEPS" :key="s" class="step" :class="{ on: step === i, done: step > i }" @click="step = i"><i>{{ step > i ? '✓' : i + 1 }}</i>{{ s }}</button>
      </div>
      <div class="modal-body">
        <div class="conn" :class="st ? (st.page_online ? 'ok' : 'warn') : 'bad'">
          <template v-if="!st">连不上本机灯光台（8767）：先在这台电脑上运行 light_studio</template>
          <template v-else-if="!st.page_online">灯光台服务在运行，但控制台网页没打开：打开 http://127.0.0.1:8767</template>
          <template v-else>灯光台已连接 · 现在接了 {{ st.groups }} 组灯 · 转换器 {{ st.config_ip }} · 硬件输出{{ st.output ? '开着' : '关着' }}</template>
        </div>

        <!-- ① 连接灯光台 -->
        <template v-if="step === 0">
          <p class="note">电脑网线接转换器的 ARTNET 口，转换器的 OUT1、OUT2… 接灯。灯光台在这台电脑上运行，网页开着。然后找一下网里的转换器：</p>
          <div class="row"><button type="button" class="btn small primary" :disabled="!st || st.discovering" @click="discover">{{ st?.discovering ? '正在找…' : '🔍 找转换器' }}</button>
            <span class="note" v-if="st?.discover_error">{{ st.discover_error }}</span></div>
          <div class="node" v-for="n in nodes" :key="n.ip"><b>{{ n.name }}</b><span class="mono">{{ n.ip }}</span><button type="button" class="btn small" @click="useNode(n.ip)">所有灯接这台</button></div>
          <p class="note" v-if="st && !st.discovering && !nodes.length && !st.discover_error">还没找到。找不到时：确认网线插在转换器 ARTNET 口、电脑这块网卡的 IP 和转换器在同一网段（转换器屏幕上能看到它的 IP），也可以在灯位列表里手填转换器 IP。</p>
        </template>

        <!-- ② 同步灯位 -->
        <template v-if="step === 1">
          <p class="note">按地图上的灯位（从左到右）在灯光台生成接线。灯光台还不支持的灯型会跳过。<b>同步时灯光台的硬件输出要关着</b>。</p>
          <table class="tbl">
            <tr><th>灯位</th><th>灯型</th><th>接线</th><th>状态</th></tr>
            <tr v-for="l in lights" :key="l.id" :class="{ clash: clashes.has(l.id) }">
              <td>{{ l.name }}</td><td>{{ fixtureType(l.type).name }}</td><td class="mono">{{ patchText(l) }}</td>
              <td>{{ !fixtureType(l.type).supported ? `灯光台暂不支持（${fixtureStatus(fixtureType(l.type)).text}）` : groupOf(l.id) >= 0 ? `已接上 · 第 ${groupOf(l.id) + 1} 组` : clashes.has(l.id) ? '通道重叠' : '待同步' }}</td>
            </tr>
          </table>
          <div class="row"><button type="button" class="btn small primary" :disabled="!st || st.output" @click="sync">⇪ 同步到灯光台</button>
            <span class="note" v-if="st?.output">先在灯光台关掉硬件输出</span>
            <span class="note" v-if="syncResult">已接上 {{ syncResult.patched }} 台{{ syncResult.skipped.length ? '，跳过：' + syncResult.skipped.join('、') : '' }}</span></div>
        </template>

        <!-- ③ 认灯 -->
        <template v-if="step === 2">
          <p class="note">逐台点「闪一下」，看现场哪台灯在闪：是地图上这个位置就点「对」，不是就选它实际是哪个灯位（会对调接线再同步）。<b>要在灯光台打开硬件输出才看得到</b>。</p>
          <div class="ident" v-for="l in synced" :key="l.id" :class="{ flashing: flashing === l.id, ok: l.identified }">
            <b>{{ l.name }}</b><span class="mono">{{ patchText(l) }}</span>
            <button type="button" class="btn small" @click="flash(l)">💡 闪一下</button>
            <button type="button" class="btn small" @click="l.identified = true">{{ l.identified ? '✓ 已确认' : '对' }}</button>
            <select @change="swapWith(l, $event.target.value)"><option value="">不是，它其实是…</option><option v-for="o in lights.filter(x => x.id !== l.id)" :key="o.id" :value="o.id">{{ o.name }}</option></select>
          </div>
          <p class="note" v-if="!synced.length">还没有接上的灯，先完成上一步。</p>
        </template>

        <!-- ④ 校准方向 -->
        <template v-if="step === 3">
          <p class="note">让会转的灯照到舞台中心，记为「正前方」：节目里的运动都绕着它走。拖动滑块灯会实时转过去（硬件输出要开着）。</p>
          <div class="ident" v-for="l in movers" :key="l.id" :class="{ ok: l.calib }">
            <b>{{ l.name }}</b>
            <span class="note">{{ l.calib ? `正前方：水平 ${panDeg(l.calib.pan, fixtureType(l.type).pan)}° · 俯仰 ${tiltDeg(l.calib.tilt, fixtureType(l.type).tilt)}°` : '未校准（按默认正中）' }}</span>
            <button type="button" class="btn small" @click="startAim(l)">{{ aimL?.id === l.id ? '校准中…' : '校准' }}</button>
          </div>
          <div class="aim" v-if="aimL">
            <b>{{ aimL.name }}</b>
            <label>水平 {{ panDeg(aimPan, fixtureType(aimL.type).pan) }}°<input type="range" min="0" max="255" step="0.5" v-model="aimPan" @input="sendAim"></label>
            <label>俯仰 {{ tiltDeg(aimTilt, fixtureType(aimL.type).tilt) }}°<input type="range" min="0" max="255" step="0.5" v-model="aimTilt" @input="sendAim"></label>
            <div class="row"><button type="button" class="btn small primary" @click="saveCalib">记为正前方</button><button type="button" class="btn small" @click="aimL = null">取消</button></div>
          </div>
          <p class="note" v-if="!movers.length">没有会转的灯，不用校准。</p>
        </template>

        <!-- ⑤ 完成 -->
        <template v-if="step === 4">
          <div class="sum">
            <div><b>{{ lights.length }}</b>个灯位</div>
            <div><b>{{ synced.length }}</b>台已接上灯光台</div>
            <div><b>{{ synced.filter(l => l.identified).length }}</b>台已认灯</div>
            <div><b>{{ movers.filter(l => l.calib).length }}</b>/{{ movers.length }} 台已校准</div>
          </div>
          <p class="note">接线、认灯、校准都存在这张地图的灯位上，就是这个场地的「场地档案」。节目绑定这张地图后，灯光轨里的「左侧 / 前排 / 吊挂」按灯位坐标对到具体的灯，运动绕着校准的正前方走；换一张地图（换场地）就按那里的灯翻译，节目不用改。</p>
        </template>

        <p class="err" v-if="err">{{ err }}</p>
      </div>
      <div class="modal-actions">
        <button class="btn" :disabled="step === 0" @click="step--">上一步</button>
        <button class="btn primary" v-if="step < 4" :disabled="!canNext" @click="step++">下一步</button>
        <button class="btn primary" v-else @click="$emit('close')">完成</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.deploy { width: min(760px, 94vw); }
.steps { display: flex; gap: 4px; padding: 10px 16px 0; flex-wrap: wrap; }
.step { border: 0; background: transparent; font-size: 12.5px; color: var(--text-faint); padding: 4px 8px; border-radius: var(--ui-radius, 4px); cursor: pointer; display: flex; align-items: center; gap: 5px; }
.step i { font-style: normal; width: 18px; height: 18px; border-radius: 50%; background: var(--border); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; }
.step.on { color: var(--accent); font-weight: 700; background: var(--accent-soft); }
.step.on i { background: var(--accent); color: #fff; }
.step.done i { background: #22c55e; color: #fff; }
.conn { font-size: 12px; padding: 6px 10px; border-radius: var(--ui-radius, 4px); margin-bottom: 10px; }
.conn.ok { background: #e8f8ef; color: #11864a; }
.conn.warn { background: #fff4e5; color: #a15c07; }
.conn.bad { background: #fdecec; color: #c0392b; }
.note { font-size: 12px; color: var(--text-dim); margin: 0 0 8px; line-height: 1.6; }
.row { display: flex; align-items: center; gap: 10px; margin: 8px 0; flex-wrap: wrap; }
.row .note { margin: 0; }
.node, .ident { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); margin-bottom: 6px; flex-wrap: wrap; }
.ident.ok { border-color: #86d3a8; background: #f3fbf6; }
.ident.flashing { border-color: #f5b301; box-shadow: 0 0 0 2px #fde68a; }
.ident select { font-size: 12px; padding: 3px 4px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); }
.mono { font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; color: var(--text-faint); }
.tbl { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 6px; }
.tbl th, .tbl td { text-align: left; padding: 5px 6px; border-bottom: 1px solid var(--border); }
.tbl tr.clash td { color: #c0392b; }
.aim { border: 1px solid var(--accent); border-radius: var(--ui-radius, 4px); padding: 10px; margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
.aim label { display: flex; align-items: center; gap: 10px; font-size: 12px; }
.aim input[type=range] { flex: 1; }
.sum { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px; }
.sum div { border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); padding: 8px; font-size: 12px; color: var(--text-dim); text-align: center; }
.sum b { display: block; font-size: 20px; color: var(--text); }
.err { color: #c0392b; font-size: 12px; margin: 8px 0 0; }
</style>
