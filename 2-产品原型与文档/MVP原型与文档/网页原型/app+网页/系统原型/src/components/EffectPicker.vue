<script setup>
// 效果卡片选择器：自动生成预览、「这一段换成」、编辑灯光段 三处共用同一种卡片。
// 三页按「灯不动 · 光在变 / 灯在动 · 光不变 / 一起动」列出全部效果。
import { ref, computed, watch } from 'vue'
import { LIGHT_PRESETS, LIGHT_TYPES, applyPreset, adaptScene, sceneCapNotes, colorSwatchCss, sceneEnvelope, sceneType } from '../lib/lightSim'

const props = defineProps({
  current: { type: String, default: '' },
  base: { type: Object, default: () => ({}) }, // 缩略图按这一段现在的颜色、亮度来画
  compact: Boolean,
  fixture: { type: Object, default: null },    // 这组灯的能力 { every, some, types }：做不到的卡片标「替代」，只有部分灯能做的标「部分灯」
})
const emit = defineEmits(['pick'])
const MOVE_ICON = { none: '●', sweep: '↔', nod: '↕', circle: '◯', figure8: '∞', random: '✳', step: '⋯' }
const TYPE_ICON = { light: '◐', move: '↔', both: '✦' }
const curPreset = computed(() => LIGHT_PRESETS.find(p => p.key === props.current))
const startTab = () => curPreset.value && curPreset.value.type !== 'beat' ? curPreset.value.type : sceneType(props.base || {})
const tab = ref(startTab())
watch(() => props.current, () => { tab.value = startTab() })
const tabs = computed(() => LIGHT_TYPES.map(t => ({ key: t.key, label: t.label, icon: TYPE_ICON[t.key] })))
const cards = computed(() => LIGHT_PRESETS.filter(p => p.type === tab.value))
// 每页有没有当前选中的那张（页签上打个点）
const hasCur = key => curPreset.value?.type === key
function thumb(key) {
  const sc = { ...props.base }
  // 卡片说的是「这种效果长什么样」：会变色的卡片按默认七色画，不套这一段自己的配色（否则每张多色卡都是同样几块色）
  delete sc.colors
  applyPreset(sc, key)
  if (key !== 'blackout' && !(sc.bright > 0)) sc.bright = 80
  // 能力判断只看卡片本身（底色不算），不然这一段挑了彩色，每张卡在白光灯上都会被标「替代」
  const own = { ...sc, color: '#ffffff', layer: 'wash', pattern: undefined }
  const lacks = props.fixture ? sceneCapNotes(own, props.fixture.every) : []
  const allLack = props.fixture ? sceneCapNotes(own, props.fixture.some) : []
  const tag = allLack.length ? '替代' : lacks.length ? '部分灯' : ''
  const tip = allLack.length ? '这组灯' + allLack.join('；') : lacks.length ? '部分灯' + lacks.join('；') : ''
  const shown = props.fixture ? adaptScene(sc, props.fixture.every) : sc
  const n = 60, env = sceneEnvelope(shown, 4, n)
  const path = 'M0,26 ' + env.map((v, i) => `L${(i / n * 120).toFixed(1)},${(26 - v * 26 * 0.92).toFixed(1)}`).join(' ') + ' L120,26 Z'
  return { strip: colorSwatchCss(shown), path, icon: key === 'blackout' ? '⏻' : MOVE_ICON[shown.move] || '●', dark: key === 'blackout', tag, tip }
}
</script>

<template>
  <div class="ep" :class="{ compact }">
    <div class="ep-tabs" role="tablist">
      <button type="button" v-for="t in tabs" :key="t.key" role="tab" :aria-selected="tab === t.key" :class="{ active: tab === t.key, cur: hasCur(t.key) }" @click="tab = t.key">
        <i>{{ t.icon }}</i><span>{{ t.label }}</span>
      </button>
    </div>
    <div class="ep-cards">
      <button type="button" v-for="p in cards" :key="p.key" class="ep-card" :class="{ active: current === p.key, swap: thumb(p.key).tag === '替代' }" :title="thumb(p.key).tip" @click="emit('pick', p.key)">
        <span class="ep-thumb" :class="{ dark: thumb(p.key).dark }">
          <em class="ep-tag" v-if="thumb(p.key).tag">{{ thumb(p.key).tag }}</em>
          <span class="ep-strip" :style="{ background: thumb(p.key).strip }"></span>
          <svg viewBox="0 0 120 26" preserveAspectRatio="none" aria-hidden="true"><path :d="thumb(p.key).path" /></svg>
          <i>{{ thumb(p.key).icon }}</i>
        </span>
        <b>{{ p.label }}</b><small v-if="!compact">{{ p.desc }}</small>
      </button>
    </div>
  </div>
</template>

<style scoped>
.ep-tabs { display:flex; gap:4px; padding:4px; border-radius:var(--ui-radius, 4px); background:var(--panel-2, #f3f5f9); margin-bottom:8px; }
.ep-tabs button { position:relative; flex:1; display:flex; align-items:center; justify-content:center; gap:5px; padding:7px 6px; border:0; border-radius:var(--ui-radius, 4px); background:transparent; color:var(--text-dim); font-size:12.5px; font-weight:600; cursor:pointer; white-space:nowrap; }
.ep-tabs button i { font-style:normal; font-size:13px; }
.ep-tabs button:hover { color:var(--text); }
.ep-tabs button.active { background:var(--panel, #fff); color:var(--accent); box-shadow:0 1px 3px rgba(15,23,42,.12); }
.ep-tabs button.cur::after { content:''; position:absolute; top:5px; right:6px; width:6px; height:6px; border-radius:50%; background:var(--accent); }
.ep-cards { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:8px; }
.compact .ep-cards { grid-template-columns:repeat(auto-fill, minmax(104px, 1fr)); gap:6px; }
.ep-card { display:flex; flex-direction:column; align-items:stretch; gap:3px; padding:8px; border:1.5px solid var(--border); border-radius:var(--ui-radius, 4px); background:var(--panel, #fff); text-align:left; cursor:pointer; transition:border-color .15s, box-shadow .15s, transform .15s; }
.compact .ep-card { padding:6px; }
.ep-card:hover { border-color:var(--accent); transform:translateY(-1px); }
.ep-card.active { border-color:var(--accent); box-shadow:0 0 0 3px var(--accent-soft); }
.ep-card b { font-size:13px; color:var(--text); }
.compact .ep-card b { font-size:12px; }
.ep-card.active b { color:var(--accent); }
.ep-card small { font-size:11px; line-height:1.35; color:var(--text-faint); }
.ep-thumb { position:relative; height:34px; margin-bottom:3px; border-radius:var(--ui-radius, 4px); overflow:hidden; background:#0f172a; }
.compact .ep-thumb { height:28px; }
.ep-thumb.dark { background:repeating-linear-gradient(135deg, #1f2937 0 5px, #374151 5px 10px); }
.ep-strip { position:absolute; left:0; right:0; top:0; height:5px; }
.ep-thumb svg { position:absolute; left:0; right:0; bottom:0; width:100%; height:26px; }
.compact .ep-thumb svg { height:20px; }
.ep-thumb svg path { fill:rgba(255,255,255,.28); stroke:rgba(255,255,255,.85); stroke-width:1; vector-effect:non-scaling-stroke; }
.ep-thumb i { position:absolute; right:5px; top:7px; font-style:normal; font-size:11px; color:#fff; }
.ep-tag { position:absolute; left:4px; top:7px; z-index:1; padding:0 5px; border-radius:var(--ui-radius, 4px); background:#fff4e5; color:#b45309; font-style:normal; font-size:10px; font-weight:700; line-height:15px; }
.ep-card.swap b, .ep-card.swap small { opacity:.62; }
</style>
