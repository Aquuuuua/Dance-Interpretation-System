<script setup>
import { computed, ref, watch } from 'vue'
import { RefreshLeft, Timer } from '@element-plus/icons-vue'
import EditorToolIcon from './EditorToolIcon.vue'
import { frameSeconds, ADAPT_REGIONS, ADAPT_SCALE, JOINT_GROUPS, limitJoint, REFINEMENT_FPS, REFINEMENT_JOINTS } from '../lib/retargetRefinement'

const props = defineProps({
  pose: Object, frame: Number, selectedJoint: String, mirror: Boolean,
  transition: Object, endEffectorLinked: Boolean, dirty: Boolean, collision: Boolean,
  canUndo: Boolean, canRedo: Boolean, canReset: Boolean, removable: Boolean,
  adapt: Object, adaptActive: Boolean, adaptRange: Object, adaptOverflow: Object, lastFrame: Number,
  check: Object, checkReady: Boolean,
})
const emit = defineEmits(['select', 'start', 'end', 'angles', 'transition', 'mirror', 'end-effector-link', 'undo', 'redo', 'reset', 'save', 'remove', 'check', 'locate-issue', 'adapt-toggle', 'adapt-region', 'adapt-select-range', 'adapt-scale', 'adapt-range', 'adapt-add-range', 'adapt-remove-range', 'adapt-reset-range', 'adapt-joint', 'adapt-reset'])
const activeGroup = computed(() => JOINT_GROUPS.find(group => group.id === REFINEMENT_JOINTS[props.selectedJoint]?.group) || JOINT_GROUPS[0])
const value = id => props.pose[id] || 0
const transitionFields = [
  { key: 'before', text: '前', label: '前过渡' },
  { key: 'after', text: '后', label: '后过渡' },
]

function setAngle(joint, angle, commit) {
  emit('select', joint)
  emit('angles', { [joint.id]: angle })
  if (commit) emit('end')
}

function updateAngle(joint, event, commit) {
  const input = event.target
  if (input.value === '') {
    if (commit) input.value = String(limitJoint(joint.id, value(joint.id)))
    return
  }
  const angle = limitJoint(joint.id, Number(input.value))
  if (commit) input.value = String(angle)
  setAngle(joint, angle, commit)
}

function stepAngle(joint, direction) {
  setAngle(joint, limitJoint(joint.id, value(joint.id) + direction * .1), true)
}

function updateTransition(key, value) {
  emit('transition', { key, value })
  emit('end')
}

const transitionSeconds = frames => frameSeconds(frames).toFixed(2)
const frameHeading = computed(() => `第 ${transitionSeconds(props.frame)} 秒 · 第 ${props.frame + 1} 帧`)
function updateTransitionTime(key, event) {
  const field = event.target
  const frames = Math.round(Number(field.value) * REFINEMENT_FPS) || 0
  const value = clampTransitionTime(key, frames)
  field.value = transitionSeconds(value)
  updateTransition(key, value)
}

function clampTransitionTime(key, frames) {
  return Math.max(0, Math.min(props.transition.limits[key], frames))
}

function stepTransition(key, direction) {
  updateTransition(key, clampTransitionTime(key, props.transition[key] + direction))
}

const adaptStats = computed(() => props.adaptOverflow || { frames: 0, joints: [], details: [] })
const regionLabel = id => ADAPT_REGIONS.find(region => region.id === id)?.label || '全身'
const customRegion = computed(() => props.adaptActive && props.adaptRange?.region === 'custom')
const adaptRanges = computed(() => props.adapt?.ranges || [])
const adaptRangeIndex = computed(() => adaptRanges.value.findIndex(range => range.id === props.adaptRange?.id))
const adaptRangeName = computed(() => `时段 ${adaptRangeIndex.value + 1}`)
const adaptRangeList = ref(null)
const adaptFullRange = computed(() => adaptRanges.value.length === 1 && adaptRanges.value[0].from === 0 && adaptRanges.value[0].to >= (props.lastFrame ?? 0))
const adaptCanAddRange = computed(() => adaptRanges.value.reduce((frames, range) => frames + range.to - range.from + 1, 0) < (props.lastFrame ?? 0) + 1)
const lastFrameSeconds = computed(() => transitionSeconds(props.lastFrame ?? 0))

watch([() => props.adaptRange?.id, () => props.adaptActive], () => {
  const list = adaptRangeList.value
  const row = list?.querySelector('.selected')
  if (!row) return
  const bottom = row.offsetTop + row.offsetHeight - list.clientHeight
  list.scrollTop = Math.max(bottom, Math.min(list.scrollTop, row.offsetTop))
}, { flush: 'post' })

function updateAdaptRange(range, index, key, event) {
  const input = event.target
  const previous = adaptRanges.value[index - 1]
  const next = adaptRanges.value[index + 1]
  const min = key === 'from' ? (previous ? previous.to + 1 : 0) : range.from
  const max = key === 'from' ? range.to : (next ? next.from - 1 : props.lastFrame)
  const value = input.value === '' ? range[key] : Math.round(Number(input.value) * REFINEMENT_FPS)
  const frame = Math.max(min, Math.min(max, value))
  input.value = transitionSeconds(frame)
  emit('adapt-range', { id: range.id, from: range.from, to: range.to, [key]: frame, edge: key })
  emit('end')
}
const displayAngle = joint => Math.round(value(joint.id) * 10) / 10
const jointOverLimit = joint => {
  const angle = value(joint.id)
  return angle < joint.min - 1e-6 || angle > joint.max + 1e-6
}
const limitText = joint => joint.min === -joint.max ? `±${joint.max}°` : `${joint.min}°~${joint.max}°`
</script>

<template>
  <section class="refinement-panel" aria-label="当前帧姿态">
    <header class="refinement-heading">
      <h5 :title="frameHeading"><span class="refinement-heading-icon" aria-hidden="true"><Timer /></span>{{ frameHeading }}</h5>
      <div class="refinement-toolbar" role="group" aria-label="精修工具">
        <div class="refinement-history">
          <button class="btn small" type="button" :disabled="!canUndo" @click="emit('undo')" title="撤销（Ctrl+Z）"><EditorToolIcon name="undo" />撤销</button>
          <button class="btn small" type="button" :disabled="!canRedo" @click="emit('redo')" title="重做（Ctrl+Shift+Z）"><EditorToolIcon name="redo" />重做</button>
        </div>
        <button class="btn small refinement-reset" type="button" :disabled="!canReset" @click="emit('reset')" title="重置当前帧精修"><RefreshLeft aria-hidden="true" />重置</button>
      </div>
    </header>
    <div class="refinement-switches" role="group" aria-label="精修开关">
      <button type="button" role="switch" class="refinement-switch" aria-label="镜像编辑" title="镜像编辑"
        :aria-checked="mirror" @click="emit('mirror', !mirror)">
        <span aria-hidden="true">镜像编辑</span>
        <span class="refinement-switch-track" aria-hidden="true"></span>
      </button>
      <button type="button" role="switch" class="refinement-switch" aria-label="自动过渡" title="自动过渡"
        :aria-checked="transition.auto" @click="updateTransition('auto', !transition.auto)">
        <span aria-hidden="true">自动过渡</span>
        <span class="refinement-switch-track" aria-hidden="true"></span>
      </button>
      <button type="button" role="switch" class="refinement-switch" aria-label="末端联动" title="开启后，拖动手腕或脚踝时带动同侧关节"
        :aria-checked="endEffectorLinked" @click="emit('end-effector-link', !endEffectorLinked)">
        <span aria-hidden="true">末端联动</span>
        <span class="refinement-switch-track" aria-hidden="true"></span>
      </button>
    </div>
    <div v-if="transition.auto" class="refinement-transition-row" role="group" aria-label="自动过渡设置">
      <span class="refinement-transition-label">过渡时间</span>
      <div v-for="field in transitionFields" :key="field.key" class="refinement-time">
        <span>{{ field.text }}</span>
        <div class="editor-time-stepper">
          <button type="button" :aria-label="'减少' + field.label + '一帧'" :title="'减少' + field.label + '一帧'"
            :disabled="transition[field.key] <= 0" @click="stepTransition(field.key, -1)">−</button>
          <input type="number" :aria-label="field.label + '（秒）'" min="0" :max="transitionSeconds(transition.limits[field.key])"
            :step="1 / REFINEMENT_FPS" :disabled="!transition.limits[field.key]"
            :value="transitionSeconds(transition[field.key])" @change="updateTransitionTime(field.key, $event)">
          <button type="button" :aria-label="'增加' + field.label + '一帧'" :title="'增加' + field.label + '一帧'"
            :disabled="transition[field.key] >= transition.limits[field.key]" @click="stepTransition(field.key, 1)">+</button>
        </div>
      </div>
      <span class="refinement-transition-unit" aria-hidden="true">秒</span>
    </div>
    <section class="refinement-adapt" aria-label="关节限位设置">
      <div class="refinement-adapt-head">
        <h6 class="refinement-adapt-title">关节限位</h6>
        <button type="button" role="switch" class="refinement-switch" aria-label="关节限位"
          :aria-checked="!!adaptActive" @click="emit('adapt-toggle')">
          <span aria-hidden="true">{{ adaptActive ? '已启用' : '启用' }}</span>
          <span class="refinement-switch-track" aria-hidden="true"></span>
        </button>
      </div>
      <div v-if="adaptActive" class="refinement-adapt-body">
        <div class="refinement-adapt-head">
          <span class="refinement-adapt-subtitle">生效时段</span>
          <div class="refinement-adapt-actions">
            <button type="button" class="refinement-adapt-clear" @click="emit('adapt-reset')">清除配置</button>
            <span :title="adaptCanAddRange ? '优先从播放头所在的空闲位置添加' : '请先缩短已有时段以腾出空间'">
              <button type="button" class="refinement-adapt-add" :disabled="!adaptCanAddRange" @click="emit('adapt-add-range')">＋ 添加时段</button>
            </span>
          </div>
        </div>
        <ul v-if="adaptRanges.length" ref="adaptRangeList" class="refinement-adapt-periods" aria-label="适配时段">
          <li v-for="(range, index) in adaptRanges" :key="range.id" class="refinement-adapt-period"
            :class="{ selected: adaptRange?.id === range.id }">
            <button type="button" class="refinement-adapt-period-select"
              :aria-pressed="adaptRange?.id === range.id" @click="emit('adapt-select-range', range.id)">
              <span class="refinement-adapt-period-name">时段 {{ index + 1 }}</span>
              <span class="refinement-adapt-period-time" :title="`${transitionSeconds(range.from)}–${transitionSeconds(range.to)} 秒`">
                {{ transitionSeconds(range.from) }}–{{ transitionSeconds(range.to) }} 秒
              </span>
              <span class="refinement-adapt-period-scope">
                {{ regionLabel(range.region) }}<template v-if="range.region === 'custom'"> · {{ range.joints.length }} 个</template>
              </span>
            </button>
            <button type="button" class="refinement-adapt-remove" :aria-label="`删除时段 ${index + 1}`" title="删除时段"
              @click="emit('adapt-remove-range', range.id)">×</button>
          </li>
        </ul>
        <div v-else class="refinement-adapt-empty">
          <span>暂无生效时段</span>
          <button type="button" class="refinement-adapt-full" @click="emit('adapt-reset-range')">使用全段</button>
        </div>
        <div v-if="adaptRange" class="refinement-adapt-config" role="group" :aria-label="`${adaptRangeName}设置`">
          <div class="refinement-adapt-head">
            <span class="refinement-adapt-config-title">{{ adaptRangeName }}设置</span>
            <button v-if="adaptRanges.length === 1 && !adaptFullRange" type="button" class="refinement-adapt-full"
              @click="emit('adapt-reset-range')">扩展至全段</button>
          </div>
          <div class="refinement-adapt-row times-row">
            <span class="refinement-adapt-label">起止</span>
            <div class="refinement-adapt-times">
              <input :key="`${adaptRange.id}-from`" type="number" min="0" :max="lastFrameSeconds" :step="1 / REFINEMENT_FPS"
                :value="transitionSeconds(adaptRange.from)" aria-label="适配开始时间（秒）"
                @change="updateAdaptRange(adaptRange, adaptRangeIndex, 'from', $event)">
              <span aria-hidden="true">–</span>
              <input :key="`${adaptRange.id}-to`" type="number" min="0" :max="lastFrameSeconds" :step="1 / REFINEMENT_FPS"
                :value="transitionSeconds(adaptRange.to)" aria-label="适配结束时间（秒）"
                @change="updateAdaptRange(adaptRange, adaptRangeIndex, 'to', $event)">
              <span class="refinement-adapt-unit" aria-hidden="true">秒</span>
            </div>
          </div>
          <div class="refinement-adapt-row regions-row">
            <span class="refinement-adapt-label">生效区</span>
            <div class="refinement-adapt-regions" role="group" :aria-label="`${adaptRangeName}的生效区`">
              <button v-for="region in ADAPT_REGIONS" :key="region.id" type="button" :aria-pressed="adaptRange.region === region.id"
                @click="emit('adapt-region', region.id)">{{ region.label }}</button>
            </div>
          </div>
          <p v-if="customRegion" class="refinement-adapt-hint">在下方关节列表勾选此时段的生效关节</p>
          <div class="refinement-adapt-row">
            <span class="refinement-adapt-label">幅度</span>
            <input type="range" :min="ADAPT_SCALE.min" :max="ADAPT_SCALE.max" step="5" :value="adaptRange.scale" aria-label="幅度"
              @pointerdown="emit('start')" @input="emit('adapt-scale', { id: adaptRange.id, value: Number($event.target.value) })"
              @change="emit('end')" @pointerup="emit('end')" @pointercancel="emit('end', true)" @blur="emit('end')">
            <output class="refinement-adapt-scale">{{ adaptRange.scale }}%</output>
          </div>
        </div>
        <div v-if="adaptStats.details.length" class="refinement-limit-result">
          <div class="refinement-limit-result-head">
            <span>{{ adaptRangeName }} · 超限明细</span>
            <span class="refinement-limit-rule">逐帧裁剪到关节上下限</span>
          </div>
          <ul class="refinement-limit-list">
            <li v-for="item in adaptStats.details" :key="item.id" :title="item.label + ' 限位 ' + item.min + '° ~ ' + item.max + '°'">
              <span class="refinement-limit-name">{{ item.label }}</span>
              <span class="refinement-limit-peak">{{ item.peak }}°</span>
              <span class="refinement-limit-arrow" aria-hidden="true">→</span>
              <span class="refinement-limit-clamped">{{ item.clamped }}°</span>
              <span class="refinement-limit-frames">{{ item.frames }} 帧</span>
            </li>
          </ul>
        </div>
      </div>
    </section>
    <div class="refinement-groups" role="group" aria-label="关节部位">
      <button v-for="group in JOINT_GROUPS" :key="group.id" type="button" :aria-pressed="activeGroup.id === group.id"
        @click="emit('select', group.joints[0])">{{ group.label }}</button>
    </div>
    <div class="refinement-joints" :class="{ multi: customRegion }">
      <div v-for="joint in activeGroup.joints" :key="joint.id" class="refinement-joint"
        :class="{ selected: selectedJoint === joint.id, 'with-check': customRegion, over: jointOverLimit(joint) }"
        @focusin="emit('select', joint)">
        <input v-if="customRegion" type="checkbox" class="refinement-joint-check"
          :checked="adaptRange?.joints.includes(joint.id)" :aria-label="joint.label + '加入生效区'"
          @focusin.stop @change="emit('adapt-joint', joint.id)">
        <button type="button" class="refinement-joint-name" :aria-pressed="selectedJoint === joint.id" @click="emit('select', joint)">
          <span class="refinement-joint-caption">
            <span>{{ joint.label }}</span>
            <span v-if="adaptActive && adaptRange?.joints.includes(joint.id)" class="refinement-joint-limit-mark"
              :title="`${adaptRangeName}已对该关节启用限位`">限位</span>
          </span>
          <span class="refinement-joint-limit">{{ limitText(joint) }}</span>
        </button>
        <input type="range" :min="joint.min" :max="joint.max" step=".1" :value="value(joint.id)"
          :title="joint.label + ' 限位 ' + joint.min + '° ~ ' + joint.max + '°'"
          :aria-label="joint.label + '滑块'" @pointerdown="emit('select', joint); emit('start')" @input="updateAngle(joint, $event, false)"
          @change="emit('end')" @pointerup="emit('end')" @pointercancel="emit('end', true)" @blur="emit('end')">
        <div class="refinement-angle">
          <div class="editor-time-stepper">
            <button type="button" :aria-label="'减少' + joint.label + ' 0.1度'" :disabled="value(joint.id) <= joint.min"
              @click="stepAngle(joint, -1)">−</button>
            <input type="number" :aria-label="joint.label + '角度'" :min="joint.min" :max="joint.max" step=".1"
              :value="displayAngle(joint)" :class="{ over: jointOverLimit(joint) }"
              :title="jointOverLimit(joint) ? '超出限位 ' + limitText(joint) : '限位 ' + limitText(joint)"
              @change="updateAngle(joint, $event, true)">
            <span class="refinement-angle-unit" aria-hidden="true">°</span>
            <button type="button" :aria-label="'增加' + joint.label + ' 0.1度'" :disabled="value(joint.id) >= joint.max"
              @click="stepAngle(joint, 1)">+</button>
          </div>
        </div>
      </div>
    </div>
    <footer class="refinement-footer">
      <button v-if="removable" type="button" class="btn small refinement-remove" @click="emit('remove')">删除精修</button>
      <div class="refinement-check" aria-live="polite">
        <span :class="check?.status">{{ check?.message || '检查整段动作的关节限位和自碰撞' }}</span>
        <button v-if="check?.status === 'issue'" type="button" class="refinement-locate" @click="emit('locate-issue')">
          定位 {{ transitionSeconds(check.frame) }} 秒
        </button>
      </div>
      <div class="refinement-footer-actions">
        <button type="button" class="btn" :disabled="!checkReady || check?.status === 'checking'" @click="emit('check')">
          {{ check?.status === 'checking' ? '检查中…' : check ? '重新检查' : '检查动作' }}
        </button>
        <button type="button" class="btn primary" :class="{ 'collision-blocked': collision }" :disabled="!dirty || collision" @click="emit('save')">
          {{ collision ? '存在碰撞，请调整' : '保存精修' }}
        </button>
      </div>
      <p v-if="check?.status === 'clear'" class="refinement-check-note">跳跃与落地稳定性需经动力学仿真验证</p>
    </footer>
  </section>
</template>

<style scoped>
.refinement-panel {
  container:refinement-panel / inline-size;
  display:flex; flex-direction:column; gap:6px; margin:4px 0 8px; padding:10px; border:1px solid var(--border);
  border-radius:var(--ui-radius,4px); background:var(--panel); color:var(--text);
}
.refinement-panel > :not(.refinement-joints) { flex:none; }
.refinement-heading {
  display:flex; flex-direction:column; align-items:flex-start; gap:4px;
}
.refinement-heading h5 {
  display:flex; align-self:stretch; align-items:center; gap:7px; margin:-10px -10px 1px; padding:6px 10px;
  border-radius:var(--ui-radius,4px) var(--ui-radius,4px) 0 0; border-bottom:1px solid var(--border);
  background:color-mix(in srgb,var(--text-dim) 26%,var(--border));
  font-size:12px; font-weight:600; line-height:1.5; font-variant-numeric:tabular-nums; white-space:nowrap;
}
.refinement-heading-icon {
  display:inline-grid; flex:none; place-items:center; width:19px; height:19px;
  border-radius:var(--ui-radius,4px); background:#16a34a; color:#fff; box-shadow:0 1px 2px #16a34a40;
}
.refinement-heading-icon svg { width:14px; height:14px; }
.refinement-footer { margin-top:2px; }
.refinement-footer-actions { display:flex; flex-wrap:wrap; gap:6px; }
.refinement-footer-actions .btn { flex:1 0 auto; }
.refinement-check { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:2px 6px; margin-bottom:5px; font-size:11px; color:var(--text-dim); }
.refinement-check .issue { color:var(--danger); }
.refinement-check .stale { color:var(--warn); }
.refinement-locate { padding:1px 0; border:0; background:none; color:var(--text); font:inherit; text-decoration:underline; cursor:pointer; }
.refinement-check-note { margin:5px 0 0; color:var(--text-dim); font-size:11px; }
.refinement-footer .btn.collision-blocked { opacity:1; border-color:var(--border); background:var(--panel-2); color:var(--text-dim); }

.refinement-switches { display:flex; align-items:center; gap:clamp(5px,4cqi,16px); }
.refinement-switch {
  display:inline-flex; align-items:center; gap:5px; min-height:24px; padding:0; border:0;
  background:transparent; color:var(--text-dim); font:inherit; font-size:11px; cursor:pointer; white-space:nowrap;
}
.refinement-switch-track {
  position:relative; width:24px; height:16px; box-sizing:border-box; border:1px solid var(--border);
  border-radius:8px; background:var(--panel-2);
}
.refinement-switch-track::before {
  content:''; position:absolute; top:2px; left:2px; width:10px; height:10px;
  border-radius:50%; background:var(--text-faint); transition:transform .15s ease;
}
.refinement-switch[aria-checked=true] .refinement-switch-track { background:var(--accent-strong); border-color:var(--accent-strong); }
.refinement-switch[aria-checked=true] .refinement-switch-track::before { transform:translateX(8px); background:#fff; }
.refinement-switch:focus-visible,.refinement-joint input[type=range]:focus-visible {
  outline:2px solid var(--accent); outline-offset:2px;
}

.refinement-toolbar,.refinement-history { display:flex; align-items:center; }
.refinement-toolbar { gap:9px; }
.refinement-history { gap:2px; }
.refinement-toolbar .btn {
  display:inline-flex; align-items:center; gap:4px; min-width:0; padding:0 5px;
  border:0; background:transparent; color:var(--text); box-shadow:none; white-space:nowrap;
}
.refinement-history .btn:first-child { padding-inline-start:0; }
.refinement-toolbar .refinement-reset { border-inline-start:1px solid var(--border-soft); border-start-start-radius:0; border-end-start-radius:0; padding-inline-start:9px; }
.refinement-toolbar .btn:hover:not(:disabled) { background:var(--panel-2); }
.refinement-toolbar svg { flex:none; width:14px; height:14px; }

.refinement-transition-row {
  display:grid; grid-template-columns:max-content repeat(2,minmax(0,86px)) max-content; justify-content:start; align-items:center; gap:8px;
}
.refinement-transition-label,.refinement-time {
  display:flex; align-items:center; gap:4px; color:var(--text-dim); font-size:11px; white-space:nowrap;
}
.refinement-transition-unit { color:var(--text-faint); font-size:11px; white-space:nowrap; }
.refinement-time { min-width:0; }
.refinement-panel .editor-time-stepper { flex:1; --editor-time-button-width:17px; }
.refinement-panel .editor-time-stepper > input[type=number] {
  flex:1; width:0; min-height:24px; padding:0 1px; font-size:11px; font-variant-numeric:tabular-nums;
}
.refinement-panel .editor-time-stepper > button[type=button] { min-height:24px; font-size:11px; }
.refinement-panel .editor-time-stepper > :disabled { opacity:.48; cursor:default; }

.refinement-adapt,.refinement-adapt-body { display:flex; flex-direction:column; gap:7px; }
.refinement-adapt { padding-top:8px; border-top:1px solid var(--border-soft); }
.refinement-adapt .refinement-switch { flex-direction:row; gap:5px; }
.refinement-adapt-head { display:flex; align-items:center; justify-content:space-between; gap:6px; }
.refinement-adapt-title { margin:0; color:var(--text); font-size:12px; font-weight:600; }
.refinement-adapt-add,.refinement-adapt-full,.refinement-adapt-clear {
  padding:0; border:0; background:transparent; color:var(--accent); font:inherit; font-size:11px; white-space:nowrap; cursor:pointer;
}
.refinement-adapt-add:disabled { color:var(--text-faint); cursor:default; }
.refinement-adapt-clear { color:var(--text-dim); }
.refinement-adapt-clear:hover { color:var(--danger); }
.refinement-adapt-periods {
  position:relative; display:grid; gap:3px; max-height:116px; min-height:0; margin:0; padding:0;
  list-style:none; overflow-y:auto; scrollbar-width:thin;
}
.refinement-adapt-period {
  display:grid; grid-template-columns:minmax(0,1fr) 23px; align-items:center;
  min-height:27px; border:1px solid var(--border-soft); border-radius:var(--ui-radius,4px); background:var(--panel);
}
.refinement-adapt-period:hover { border-color:var(--border); }
.refinement-adapt-period.selected { border-color:var(--accent); background:var(--accent-soft); }
.refinement-adapt-period-select {
  display:grid; grid-template-columns:max-content minmax(0,1fr) max-content; align-items:center; gap:6px;
  min-width:0; min-height:26px; padding:0 0 0 6px; border:0; background:none; color:var(--text);
  font:inherit; font-size:11px; white-space:nowrap; cursor:pointer; text-align:left;
}
.refinement-adapt-period-name { font-weight:600; }
.refinement-adapt-period-time {
  overflow:hidden; color:var(--text-dim); text-overflow:ellipsis; font-variant-numeric:tabular-nums;
}
.refinement-adapt-period-scope {
  padding:1px 4px; border-radius:var(--ui-radius,4px); background:var(--panel-2); color:var(--text-dim); font-size:10px;
}
.refinement-adapt-period.selected .refinement-adapt-period-name { color:var(--accent); }
.refinement-adapt-period.selected .refinement-adapt-period-scope { background:var(--panel); color:var(--accent); }
.refinement-adapt-remove {
  width:21px; min-height:23px; padding:0; border:0; border-radius:var(--ui-radius,4px); background:none;
  color:var(--text-dim); font:inherit; font-size:15px; line-height:1; cursor:pointer;
}
.refinement-adapt-remove:hover { background:var(--panel); color:var(--danger); }
.refinement-adapt-empty { display:flex; align-items:center; justify-content:space-between; color:var(--text-faint); font-size:11px; }
.refinement-adapt-config {
  display:grid; gap:5px; padding:7px; border:1px solid var(--border-soft);
  border-radius:var(--ui-radius,4px); background:var(--panel);
}
.refinement-adapt-config-title { color:var(--accent); font-size:11px; font-weight:600; }
.refinement-adapt-actions { display:flex; align-items:center; gap:8px; }
.refinement-adapt-subtitle { color:var(--text-dim); font-size:11px; font-weight:600; }
.refinement-adapt-row { display:grid; grid-template-columns:36px minmax(0,1fr) auto; align-items:center; gap:5px; }
.refinement-adapt-row.regions-row,.refinement-adapt-row.times-row { grid-template-columns:36px minmax(0,1fr); }
.refinement-adapt-label { color:var(--text-dim); font-size:11px; white-space:nowrap; }
.refinement-adapt-times { display:grid; grid-template-columns:repeat(2,minmax(0,60px) auto); align-items:center; gap:5px; color:var(--text-dim); font-size:11px; }
.refinement-adapt-times input[type=number] {
  width:100%; min-width:0; min-height:24px; padding:0 4px; border:1px solid var(--border); border-radius:var(--ui-radius,4px);
  background:var(--panel); color:var(--text); font:inherit; font-size:11px; font-variant-numeric:tabular-nums;
}
.refinement-adapt-unit { color:var(--text-faint); font-size:10px; }
.refinement-adapt-regions {
  display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:2px; padding:2px;
  background:var(--panel-2); border-radius:var(--ui-radius,4px);
}
.refinement-adapt-regions button {
  min-width:0; min-height:22px; padding:0 1px; border:0; border-radius:var(--ui-radius,4px);
  background:transparent; color:var(--text-dim); font-size:11px; white-space:nowrap; cursor:pointer;
}
.refinement-adapt-regions button:hover { color:var(--accent); }
.refinement-adapt-regions button[aria-pressed=true] { background:var(--accent-soft); color:var(--accent); font-weight:600; }
.refinement-adapt-hint { margin:0; color:var(--text-faint); font-size:10px; line-height:1.4; }
.refinement-adapt-row input[type=range] {
  width:100%; min-width:0; height:22px; margin:0; accent-color:var(--accent);
  background:linear-gradient(var(--border),var(--border)) center / 100% 4px no-repeat;
}
.refinement-adapt-scale { min-width:34px; text-align:right; color:var(--text); font-size:11px; font-variant-numeric:tabular-nums; }
.refinement-joint.with-check { grid-template-columns:16px 74px minmax(0,1fr) 84px; column-gap:6px; }
.refinement-joint-check { width:13px; height:13px; margin:0; justify-self:center; accent-color:var(--accent); cursor:pointer; }
.refinement-adapt button:focus-visible,.refinement-adapt-times input:focus-visible,.refinement-joint-check:focus-visible {
  outline:2px solid var(--accent); outline-offset:-2px;
}
.refinement-limit-result {
  display:flex; flex-direction:column; gap:3px; padding:5px 6px; border:1px solid var(--border-soft);
  border-radius:var(--ui-radius,4px); background:var(--panel-2);
}
.refinement-limit-result-head { display:flex; flex-wrap:wrap; justify-content:space-between; gap:2px 6px; color:var(--text-dim); font-size:10px; line-height:1.3; }
.refinement-limit-rule { color:var(--text-faint); white-space:nowrap; }
.refinement-limit-list { display:flex; flex-direction:column; gap:2px; max-height:82px; margin:0; padding:0; overflow:auto; list-style:none; }
.refinement-limit-list li {
  display:grid; grid-template-columns:minmax(0,1fr) auto auto auto auto; align-items:center; gap:4px;
  color:var(--text); font-size:10px; line-height:1.5; font-variant-numeric:tabular-nums;
}
.refinement-limit-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.refinement-limit-peak { color:var(--danger); }
.refinement-limit-arrow { color:var(--text-faint); }
.refinement-limit-clamped { color:var(--accent); font-weight:600; }
.refinement-limit-frames { color:var(--text-faint); white-space:nowrap; }

.refinement-groups {
  position:relative; display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:2px; margin-top:4px; padding:2px;
  background:var(--panel-2); border-radius:var(--ui-radius,4px);
}
.refinement-groups::before {
  content:''; position:absolute; top:-8px; inset-inline:0; border-top:1px solid var(--border-soft);
}
.refinement-groups button {
  min-height:24px; padding:0; border:0; border-radius:var(--ui-radius,4px); background:transparent;
  color:var(--text-dim); font-size:11px; white-space:nowrap; cursor:pointer;
}
.refinement-groups button:hover { color:var(--accent); }
.refinement-groups button[aria-pressed=true] { background:var(--accent-soft); color:var(--accent); font-weight:600; }

.refinement-joints {
  flex:1; display:grid; align-content:start; min-height:236px;
  grid-auto-rows:minmax(32px,clamp(34px,4.3vh,48px)); gap:2px;
}
.refinement-joint {
  display:grid; grid-template-columns:76px minmax(0,1fr) 94px; align-items:center;
  align-self:center; column-gap:10px; min-height:32px; padding:1px 5px; border-radius:var(--ui-radius,4px);
}
.refinement-joint.selected { background:var(--accent-soft); }
.refinement-joint-name {
  display:flex; flex-direction:column; align-items:flex-start; justify-self:start; padding:0; border:0; background:transparent; color:var(--text);
  font-size:11px; line-height:1.25; white-space:nowrap; cursor:pointer; text-align:left;
}
.refinement-joint-caption { display:flex; align-items:center; gap:3px; }
.refinement-joint-limit { color:var(--text-faint); font-size:9px; font-weight:400; font-variant-numeric:tabular-nums; }
.refinement-joint-limit-mark { display:inline-flex; align-items:center; padding:0 3px; border-radius:var(--ui-radius,4px); background:color-mix(in srgb,var(--ok) 14%,transparent); color:var(--ok); font-size:9px; font-weight:600; line-height:13px; }
.refinement-joint.selected .refinement-joint-name { color:var(--accent); font-weight:600; }
.refinement-joint.over .refinement-joint-name,.refinement-joint.over .refinement-joint-limit { color:var(--danger); }
.refinement-joint.over .refinement-angle input[type=number] { color:var(--danger); border-color:var(--danger); }
.refinement-joint input[type=range] {
  width:100%; min-width:0; height:22px; margin:0; accent-color:var(--accent);
  background:linear-gradient(var(--border),var(--border)) center / 100% 4px no-repeat;
}
.refinement-angle { display:flex; min-width:0; }
.refinement-angle-unit { align-self:center; color:var(--text-faint); font-size:11px; }
.refinement-footer .refinement-remove { display:flex; margin:0 0 4px auto; color:var(--danger); }

@container refinement-panel (max-width:265px) {
  .refinement-joint { grid-template-columns:73px minmax(0,1fr) 82px; column-gap:7px; }
  .refinement-joint.with-check { grid-template-columns:14px 70px minmax(0,1fr) 76px; column-gap:5px; }
  .refinement-adapt-period-select { gap:4px; font-size:10px; }
  .refinement-adapt-regions button { font-size:10px; }
  .refinement-panel .editor-time-stepper { --editor-time-button-width:14px; }
}
@container refinement-panel (max-width:235px) {
  .refinement-switches { gap:6px; }
  .refinement-switch { flex-direction:column; gap:2px; font-size:10px; }
  .refinement-transition-row { gap:4px; }
  .refinement-time { gap:2px; }
}
@container refinement-panel (max-width:205px) {
  .refinement-adapt-regions { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .refinement-joints { min-height:334px; grid-auto-rows:minmax(46px,clamp(46px,4.8vh,56px)); }
  .refinement-joint { grid-template-columns:minmax(0,1fr) 82px; row-gap:2px; padding-block:2px; }
  .refinement-joint.with-check { grid-template-columns:16px minmax(0,1fr) 82px; }
  .refinement-joint input[type=range] { grid-column:1 / -1; grid-row:2; height:18px; }
  .refinement-panel .refinement-time .editor-time-stepper { --editor-time-button-width:10px; }
}
</style>
