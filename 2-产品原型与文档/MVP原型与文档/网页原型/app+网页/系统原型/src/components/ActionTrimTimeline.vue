<script setup>
import { computed, ref } from 'vue'
const props=defineProps({ frames:Number, frameTime:Number, start:Number, end:Number, cursor:Number, playing:Boolean, selectionOnly:Boolean, disabled:Boolean, hidePlayback:Boolean, showToolbar:{type:Boolean,default:true}, showAdd:{type:Boolean,default:true}, canAdd:{type:Boolean,default:true}, clips:{type:Array,default:()=>[]}, activeKey:[String,Number], maxRangeFrames:Number, visibleFrames:Object, rangeVisible:{type:Boolean,default:true}, canClearRange:Boolean })
const emit=defineEmits(['range','seek','play','play-selection','step','mark','add','select','range-interaction','clear-range'])
const track=ref(null)
const view=computed(()=>props.visibleFrames || { start:0, end:props.frames-1 })
const viewLength=computed(()=>Math.max(1,view.value.end-view.value.start+1))
const rangeLimit = computed(() => Math.min(props.maxRangeFrames ?? props.frames, props.frames))
const firstAllowed = end => Math.max(0, end - rangeLimit.value + 1)
const lastAllowed = start => Math.min(props.frames - 1, start + rangeLimit.value - 1)
const clampFrame = frame => Math.max(0,Math.min(props.frames-1,frame))
const band=computed(()=>({left:(props.start-view.value.start)/viewLength.value*100+'%',width:(props.end-props.start+1)/viewLength.value*100+'%'}))
const cursorLeft=computed(()=>(props.cursor-view.value.start)/Math.max(1,viewLength.value-1)*100+'%')
let drag=null
function down(edge,event) {
  if(props.disabled || event.button!==0) return
  event.preventDefault();event.stopPropagation()
  drag={edge,x:event.clientX,start:props.start,end:props.end,width:track.value.getBoundingClientRect().width,frames:viewLength.value}
  event.currentTarget.setPointerCapture(event.pointerId)
  emit('range-interaction',true)
  if(edge!=='create') emit('seek',edge==='end' ? props.end : props.start,edge)
}
function beginRange(event) {
  if (props.rangeVisible || !props.canClearRange || props.disabled || event.button !== 0) return
  const { left, width } = track.value.getBoundingClientRect()
  down('create',event)
  const anchor = clampFrame(view.value.start + Math.round((event.clientX - left) / width * (viewLength.value - 1)))
  drag.start = drag.end = anchor
  emit('seek',anchor)
}
function move(event) {
  if(!drag) return
  const delta=Math.round((event.clientX-drag.x)/drag.width*drag.frames)
  let start=drag.start,end=drag.end
  if(drag.edge==='band') { start=Math.max(0,Math.min(props.frames-1-(end-start),start+delta));end=start+drag.end-drag.start }
  else if(drag.edge==='start') start=Math.max(firstAllowed(end),Math.min(end,start+delta))
  else if(drag.edge==='end') end=Math.min(lastAllowed(start),Math.max(start,end+delta))
  else {
    if(delta===0 && !drag.created) return
    drag.created=true
    start=Math.max(firstAllowed(drag.end),Math.min(drag.start,drag.start+delta))
    end=Math.min(lastAllowed(drag.start),Math.max(drag.end,drag.end+delta))
  }
  emit('range',{start,end});emit('seek',drag.edge==='end' || (drag.edge==='create' && delta>0) ? end : start,drag.edge)
}
function finishRange() {
  if (!drag) return
  drag=null
  emit('range-interaction',false)
}
function clearRange(event) {
  if (!props.canClearRange || props.disabled) return
  event.preventDefault()
  emit('clear-range')
}
function key(edge,event) {
  if(props.disabled || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return
  event.preventDefault();event.stopPropagation()
  const frame=event.key==='Home' ? 0 : event.key==='End' ? props.frames-1 : props[edge]+(event.key==='ArrowLeft' ? -1 : 1)*(event.shiftKey ? 10 : 1)
  const start=edge==='start' ? Math.max(firstAllowed(props.end),Math.min(props.end,frame)) : props.start
  const end=edge==='end' ? Math.min(lastAllowed(props.start),Math.max(props.start,frame)) : props.end
  emit('range',{start,end});emit('seek',edge==='start' ? start : end,edge)
}
const clipStyle=clip=>({left:clip.start/props.frames*100+'%',width:Math.max(.6,(clip.end-clip.start+1)/props.frames*100)+'%',background:clip.color})
</script>

<template>
  <div class="scrubwrap" :class="{ 'is-minimal':!showToolbar, 'has-waveform': $slots.waveform }" aria-label="动作剪切时间轴">
    <div ref="track" class="track" @pointerdown="beginRange" @pointermove="move" @pointerup="finishRange"
      @pointercancel="finishRange" @lostpointercapture="finishRange">
      <slot name="waveform" />
      <div v-if="rangeVisible" class="rangehint">
        <div class="band" :style="band" :title="canClearRange ? '拖动平移选区，右键删除选区' : '拖动整体平移选区'"
          @pointerdown="down('band',$event)" @contextmenu="clearRange">
          <button type="button" class="band-handle left" role="slider" aria-label="剪切起点" :aria-valuemin="firstAllowed(end)" :aria-valuemax="end" :aria-valuenow="start" :aria-valuetext="(start*frameTime).toFixed(3)+'秒'" :disabled="disabled" title="拖动调整起点" @pointerdown="down('start',$event)" @keydown="key('start',$event)"></button>
          <button type="button" class="band-handle right" role="slider" aria-label="剪切终点" :aria-valuemin="start" :aria-valuemax="lastAllowed(start)" :aria-valuenow="end" :aria-valuetext="((end+1)*frameTime).toFixed(3)+'秒'" :disabled="disabled" title="拖动调整终点" @pointerdown="down('end',$event)" @keydown="key('end',$event)"></button>
        </div>
      </div>
      <input type="range" aria-label="动作播放位置" :min="view.start" :max="Math.max(view.start,view.end)" step="1"
        :value="cursor" :disabled="disabled" @input="emit('seek',clampFrame(Number($event.target.value)))">
      <div class="trackfx"><div v-if="rangeVisible" class="trackfx-sel" :style="band"></div><div class="playhead" :style="{left:cursorLeft}"></div></div>
      <div v-if="clips.length" class="seglane"><i v-for="clip in clips" :key="clip.key" :style="clipStyle(clip)" :class="{on:clip.key===activeKey}" :title="clip.name" @click="emit('select',clip.key)"></i></div>
    </div>
    <div v-if="showToolbar" class="transport">
      <div v-if="!hidePlayback" class="seg-group">
        <button type="button" class="btn small w-play" :class="{on:playing && !selectionOnly}" :disabled="disabled" :aria-label="playing && !selectionOnly ? '暂停' : '播放'" @click="emit('play')">{{ playing && !selectionOnly ? '⏸ 暂停' : '▶ 播放' }}</button>
        <button type="button" class="btn small w-sel" :class="{on:playing && selectionOnly}" :disabled="disabled" @click="emit('play-selection')">{{ playing && selectionOnly ? '⏸ 暂停选区' : '▶ 只播放选区' }}</button>
      </div>
      <div v-if="!hidePlayback" class="seg-group"><button type="button" class="btn small" aria-label="上一帧" :disabled="disabled || cursor===0" @click="emit('step',-1)">‹</button><button type="button" class="btn small" aria-label="下一帧" :disabled="disabled || cursor===frames-1" @click="emit('step',1)">›</button></div>
      <div class="seg-group"><button type="button" class="btn small" title="将当前帧设为起点" :disabled="disabled" @click="emit('mark','start')">设为起点</button><button type="button" class="btn small" title="将当前帧设为终点" :disabled="disabled" @click="emit('mark','end')">设为终点</button></div>
      <div class="trim-toolbar-actions">
        <slot name="actions" />
        <button v-if="showAdd" type="button" class="btn small primary markrow-add" :disabled="disabled || !canAdd" @click="emit('add')">＋ 另存为片段</button>
      </div>
    </div>
  </div>
</template>

<style scoped>

.scrubwrap { position: relative; padding: 14px 16px 14px; border: 1px solid var(--border-soft, #e8ecf2); border-radius: var(--ui-radius, 4px); background: #f7f9fc; display: flex; flex-direction: column; gap: 14px; }
.scrubwrap.is-minimal { padding:4px 0 0; border:0; background:transparent; gap:0; }
.track { position: relative; padding-top: 20px; }
.rangehint { position: absolute; top: 0; left: 0; right: 0; height: 14px; }
/* 选区条：浅蓝底 + 两端实心括号把手（把手外沿 = 起/终点帧），中间可整体拖动 */
.rangehint .band { position: absolute; top: 0; bottom: 0; background: rgba(18,102,255,.14); border-radius: var(--ui-radius, 4px); cursor: grab; pointer-events: auto; }
.rangehint .band:active { cursor: grabbing; background: rgba(18,102,255,.22); }
.band-handle { position: absolute; top: 0; bottom: 0; width: 7px; background: var(--accent); cursor: ew-resize; z-index: 1; transition: background .12s; }
.band-handle.left { left: 0; border-radius: var(--ui-radius, 4px) 0 0 var(--ui-radius, 4px); }
.band-handle.right { right: 0; border-radius: 0 var(--ui-radius, 4px) var(--ui-radius, 4px) 0; }
.band-handle::before { content: ''; position: absolute; left: -5px; right: -5px; top: -4px; bottom: -4px; } /* 扩大热区 */
.band-handle::after { content: ''; position: absolute; left: 50%; top: 50%; width: 1.5px; height: 6px; transform: translate(-50%, -50%); border-radius: var(--ui-radius, 4px); background: rgba(255,255,255,.85); }
.band-handle:hover, .band-handle:active { background: #0b55d9; }
/* 滑轨：原生 range 只负责交互，滑块透明；播放头和选区高亮由下面的 .trackfx 自绘，坐标与选区条一致 */
.scrubwrap input[type=range] { -webkit-appearance: none; appearance: none; display: block; width: 100%; height: 22px; margin: 0; background: transparent; cursor: pointer; }
.scrubwrap input[type=range]::-webkit-slider-runnable-track { height: 4px; border-radius: var(--ui-radius, 4px); background: #dbe2ec; }
.scrubwrap input[type=range]::-moz-range-track { height: 4px; border-radius: var(--ui-radius, 4px); background: #dbe2ec; }
.scrubwrap input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 2px; height: 22px; margin-top: -9px; border: 0; background: transparent; box-shadow: none; }
.scrubwrap input[type=range]::-moz-range-thumb { width: 2px; height: 22px; border: 0; background: transparent; box-shadow: none; }
.trackfx { position: absolute; top: 20px; left: 0; right: 0; height: 22px; pointer-events: none; }
.trackfx-sel { position: absolute; top: 9px; height: 4px; border-radius: var(--ui-radius, 4px); background: var(--accent); opacity: .85; }
/* 播放头：纯红色，2px 细线从选区条顶部落到滑轨，滑轨中心一颗红色圆点标出当前帧 */
.playhead { position: absolute; top: -21px; bottom: 0; width: 0; z-index: 2; background: none; box-shadow: none; }
.playhead::before { content: ''; position: absolute; left: -1px; top: 0; height: 32px; width: 2px; border-radius: var(--ui-radius, 4px); background: #ef4444; box-shadow: 0 0 0 1.5px #fff; }
.playhead::after { content: ''; position: absolute; left: -5px; top: 26px; width: 10px; height: 10px; border-radius: 50%; background: #ef4444; box-shadow: 0 0 0 2px #fff, 0 1px 4px rgba(15,23,42,.3); }.transport { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--border-soft, #e8ecf2); }
.seg-group { display: inline-flex; border: 1px solid var(--border, #d9dee8); border-radius: var(--ui-radius, 4px); overflow: hidden; background: #fff; box-shadow: 0 1px 0 rgba(15,23,42,.03); }
.seg-group .btn { height: 30px; padding: 0 12px; border: 0; border-radius: 0; background: transparent; color: var(--text-dim); font-weight: 600; }
.seg-group .btn + .btn { border-left: 1px solid var(--border, #d9dee8); }
.seg-group .btn:hover { background: var(--panel-2, #f5f7fa); color: var(--text); }
.seg-group .btn.on { background: rgba(18,102,255,.1); color: var(--accent); }
.transport .markrow-add { height:30px; margin-left:0; padding:0 12px; white-space:nowrap; }
.trim-toolbar-actions { display:flex; align-items:center; flex:none; gap:12px; margin-left:auto; }
.trim-toolbar-actions :slotted(.linkbtn) { display:inline-flex; align-items:center; justify-content:center; min-height:30px; padding:0 4px; font-size:12px; }
.seg-group .btn.w-play { min-width: 78px; }
.seg-group .btn.w-sel { min-width: 112px; }
.timelbl { font-size: 12px; color: var(--text-faint); font-variant-numeric: tabular-nums; min-width: 96px; }
.markrow { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.markrow-add { margin-left: auto; }
.band,.band-handle { touch-action:none; }
.band-handle { padding:0; border:0; }
.scrubwrap button:disabled { opacity:.4; cursor:not-allowed; }
.scrubwrap :is(button,input):focus-visible { outline:2px solid var(--accent); outline-offset:3px; }
.has-waveform.is-minimal { padding:0; }
.has-waveform .track { min-height:58px; padding-top:0; }
.has-waveform .rangehint { inset:0; height:auto; z-index:1; pointer-events:none; }
.has-waveform .rangehint .band { border:1px solid var(--accent); }
.has-waveform input[type=range] { position:absolute; inset:0; height:100%; }
.has-waveform input[type=range]::-webkit-slider-runnable-track { background:transparent; }
.has-waveform input[type=range]::-moz-range-track { background:transparent; }
.has-waveform .trackfx { inset:0; height:auto; }
.has-waveform .trackfx-sel,.has-waveform .playhead::after { display:none; }
.has-waveform .playhead { top:0; }
.has-waveform .playhead::before { height:100%; width:1px; background:#e99038; box-shadow:none; }
.seglane { position:relative; height:8px; margin-top:6px; background:#e8edf4; border-radius:var(--ui-radius,4px); }
.seglane i { position:absolute; top:0; bottom:0; border-radius:var(--ui-radius,4px); opacity:.55; cursor:pointer; }
.seglane i.on { opacity:1; box-shadow:0 0 0 2px rgba(18,102,255,.35); }
</style>
