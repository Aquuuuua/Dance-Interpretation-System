<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import NavigationIcon from '../components/NavigationIcon.vue'
import { currentAccount } from '../lib/authStore'
import { humanActions, robotActions } from '../lib/actionStore'
import { musics } from '../lib/musicList'
import { maps, mapIsReady } from '../lib/mapStore'
import { dances } from '../lib/danceStore'
import { programs } from '../lib/programStore'
import { notices, unreadCount, markRead, markAllRead } from '../lib/noticeStore'
import RecentActivityPanel from '../components/RecentActivityPanel.vue'

// 工作台：上面是五个库的资源概览（数量 + 总时长，点卡片进对应的库），
// 下面是「待处理」——真正需要人去处理的事，点一条直接跳到对应库并筛好。
// 统计口径跟各库「全部」一致：只算自己组织的；舞蹈 / 节目只算自己的 + 别人开放共创的。
const router = useRouter()
const me = computed(() => currentAccount.value?.name)
const myOrg = computed(() => currentAccount.value?.org)
const inOrg = x => !myOrg.value || x.org === myOrg.value
const visible = x => inOrg(x) && (x.creator === me.value || x.openEdit)

const actionList = computed(() => [...humanActions, ...robotActions].filter(inOrg))
const danceList = computed(() => dances.filter(visible))
const programList = computed(() => programs.filter(visible))
const sum = list => list.reduce((s, x) => s + (Number(x.duration) || 0), 0)

function fmtTotal(sec) {
  const v = Math.round(sec || 0)
  if (v < 60) return v + ' 秒'
  const m = Math.floor(v / 60), s = v % 60
  return m + ' 分' + (s ? ' ' + s + ' 秒' : '钟')
}

// 资源概览：一条按状态分段的时长条（段宽 = 该状态的总时长占比；地图没有时长按张数），数量再多也是一条；
// 颜色表示状态（主题色 = 可用，橙 = 进行中，红 = 要返工，灰 = 不可用），下面图例写清各状态数量。
// 卡片右下角放一个淡淡的类型插画（小人 / 音符 / 平面图 / 舞者 / 舞台），让卡片一眼能认出是哪个库。
const TONE = { warn: '#f59e0b', danger: '#dc2626', off: '#cbd5e1' }
const toneColor = t => TONE[t] || 'var(--c)'
const DANCE_TONE = { '可部署': 'ok', '重定向': 'warn', '编排中': 'off' }
const PROG_TONE = { '已完成': 'ok', '草稿': 'warn', '待重新完成': 'danger' }
function legend(list, toneOf, labels, byCount = false) {
  return labels.map(([label, tone]) => {
    const group = list.filter(x => toneOf(x) === tone)
    return { label, tone, n: group.length, w: byCount ? group.length : sum(group) }
  }).filter(l => l.n)
}
const overview = computed(() => {
  const actTone = a => (a.status === '已启用' ? 'ok' : 'off')
  const mapTone = m => (mapIsReady(m) ? 'ok' : 'warn')
  const danceTone = d => DANCE_TONE[d.status] || 'off'
  const progTone = p => PROG_TONE[p.status] || 'warn'
  return [
    { key: 'actions', label: '动作库', mark: '动', color: '#1266ff', unit: '个动作', icon: 'person', to: '/actions',
      count: actionList.value.length, extra: '总时长 ' + fmtTotal(sum(actionList.value)),
      legend: legend(actionList.value, actTone, [['已启用', 'ok'], ['已禁用', 'off']]) },
    { key: 'music', label: '音乐库', mark: '乐', color: '#db2777', unit: '首音乐', icon: 'note', to: '/music',
      count: musics.length, extra: '总时长 ' + fmtTotal(sum(musics)),
      legend: [{ label: '可用', tone: 'ok', n: musics.length, w: 1 }] },
    { key: 'maps', label: '地图库', mark: '图', color: '#0891b2', unit: '张地图', icon: 'map', to: '/maps',
      count: maps.length, extra: '按张数统计',
      legend: legend(maps, mapTone, [['可用', 'ok'], ['待完善', 'warn']], true) },
    { key: 'dance', label: '舞蹈库', mark: '舞', color: '#7c3aed', unit: '支舞蹈', icon: 'dancer', to: '/dance',
      count: danceList.value.length, extra: '总时长 ' + fmtTotal(sum(danceList.value)),
      legend: legend(danceList.value, danceTone, [['可部署', 'ok'], ['重定向', 'warn'], ['编排中', 'off']]) },
    { key: 'programs', label: '节目库', mark: '节', color: '#ee8320', unit: '个节目', icon: 'stage', to: '/programs',
      count: programList.value.length, extra: '总时长 ' + fmtTotal(sum(programList.value)),
      legend: legend(programList.value, progTone, [['已完成', 'ok'], ['草稿', 'warn'], ['待重新完成', 'danger']]) },
  ]
})

// 待处理：只列真正要有人动手的；数量为 0 的显示「暂无」，不隐藏，方便确认都处理完了
const todos = computed(() => [
  {
    key: 'redo', level: 'danger', mark: '节', color: '#ee8320', title: '节目待重新完成',
    desc: '用到的舞蹈改动后不可部署，需要重新编排',
    items: programList.value.filter(p => p.status === '待重新完成'),
    to: { path: '/programs', query: { status: 'redo' } },
  },
  {
    key: 'retarget', level: 'info', mark: '舞', color: '#7c3aed', title: '舞蹈重定向中',
    desc: '动作正在适配机型，完成后才能部署',
    items: danceList.value.filter(d => d.status === '重定向'),
    to: { path: '/dance', query: { status: '重定向' } },
  },
  {
    key: 'editing', level: 'warn', mark: '舞', color: '#7c3aed', title: '舞蹈编排中',
    desc: '还没编排完成，不能用到节目里',
    items: danceList.value.filter(d => d.status === '编排中'),
    to: { path: '/dance', query: { status: '编排中' } },
  },
  {
    key: 'map', level: 'warn', mark: '图', color: '#0891b2', title: '地图待完善',
    desc: '还没标注表演区，节目暂时不能绑定',
    items: maps.filter(m => !mapIsReady(m)),
    to: { path: '/maps' },
  },
  {
    key: 'off', level: 'info', mark: '动', color: '#1266ff', title: '动作已禁用',
    desc: '编排时选不到，确认是否需要重新启用',
    items: actionList.value.filter(a => a.status !== '已启用'),
    to: { path: '/actions' },
  },
])
const todoTotal = computed(() => todos.value.reduce((s, t) => s + t.items.length, 0))

function go(to) { router.push(to) }
function openNotice(n) { markRead(n); go(n.to) }
</script>

<template>
  <div class="workbench-page">
    <PageHeader title="工作台" />

    <div class="layout single wb">
      <section class="wb-overview">
        <div class="sec-head"><b>资源概览</b></div>
        <div class="ov-grid">
          <button type="button" class="ov-card" v-for="o in overview" :key="o.key" :style="{ '--c': o.color }" @click="go(o.to)">
            <div class="ov-top"><span class="ov-icon"><NavigationIcon :name="o.key" /></span><span class="ov-label">{{ o.label }}</span><span class="ov-go">›</span></div>
            <div class="ov-num"><b>{{ o.count }}</b><span>{{ o.unit }}</span></div>
            <!-- 按状态分段的时长条：数量再多也只是一条 -->
            <div class="ov-bar">
              <i v-for="l in o.legend" :key="l.label" :style="{ flexGrow: l.w || 0.001, background: toneColor(l.tone) }" :title="l.label + ' ' + l.n"></i>
            </div>
            <div class="ov-legend">
              <span v-for="l in o.legend" :key="l.label"><i :style="{ background: toneColor(l.tone) }"></i>{{ l.label }} {{ l.n }}</span>
            </div>
            <div class="ov-extra">{{ o.extra }}</div>
            <!-- 类型插画，淡淡地放在右下角 -->
            <svg class="ov-deco" viewBox="0 0 16 16" aria-hidden="true">
              <g v-if="o.icon === 'person'"><circle cx="8" cy="3" r="2" class="f" /><path d="M8 5.6v5M4.6 7.6h6.8M8 10.6l-2.6 4M8 10.6l2.6 4" /></g>
              <g v-else-if="o.icon === 'note'"><path d="M6 12.2V3.6l7-1.6v8.6" /><circle cx="4.4" cy="12.2" r="1.8" class="f" /><circle cx="11.4" cy="10.6" r="1.8" class="f" /></g>
              <g v-else-if="o.icon === 'dancer'"><circle cx="8" cy="2.8" r="2" class="f" /><path d="M8 5.4v5.2M8 7 4 4.2M8 7l4.2 1.4M8 10.6l-3.4 3.2M8 10.6l1.6 4.2" /></g>
              <g v-else-if="o.icon === 'map'"><rect x="1.5" y="2" width="13" height="12" rx="1.5" /><path d="M1.5 8h6.5M8 2v12M8 10.5h6.5" /><rect x="2.8" y="3.3" width="3.8" height="3.4" class="f" /></g>
              <g v-else><path class="f" d="M1.5 1.8h13v1.8h-13zM1.8 3.6h3.4c-.2 3.4-1.3 6.2-3.4 8.6zM14.2 3.6h-3.4c.2 3.4 1.3 6.2 3.4 8.6z" /><circle cx="8" cy="7.4" r="1.2" class="f" /><path d="M8 8.8v2.4M6.6 9.6 8 9l1.4.6M1 13.6h14" /></g>
            </svg>
          </button>
        </div>
      </section>

      <div class="wb-row">
      <RecentActivityPanel />
      <!-- 通知：发生了什么，看过就算完；点一条标为已读并跳过去 -->
      <section class="panel wb-notice-panel">
        <div class="sec-head"><b>通知</b><span v-if="unreadCount" class="unread">{{ unreadCount }} 条未读</span>
          <button v-if="unreadCount" type="button" class="link-btn" @click="markAllRead">全部已读</button></div>
        <div class="notice-list">
          <button type="button" class="notice" v-for="n in notices" :key="n.id" :class="{ read: n.read }" :style="{ '--c': n.color }" @click="openNotice(n)">
            <span class="notice-icon" :style="{color:n.color}"><NavigationIcon :name="({ '节':'programs', '舞':'dance', '动':'actions', '图':'maps', '权':'org' })[n.mark] || 'workbench'" /></span>
            <div class="notice-main">
              <div class="notice-text">{{ n.text }}</div>
              <div class="notice-time">{{ n.time }}</div>
            </div>
            <i v-if="!n.read" class="dot"></i>
          </button>
        </div>
      </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.workbench-page { height:calc(100dvh - 82px - var(--workspace-tabs-height,0px)); min-height:0 !important; }
.wb { display:flex; flex-direction:column; align-items:stretch; height:100%; min-height:0; padding:16px 24px 20px; gap:24px; }
.wb-overview { flex:none; min-width:0; }
.wb > .panel { width: 100%; box-sizing: border-box; }
.sec-head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 14px; }
.sec-head b { font-size:13px; font-weight:600; color:var(--text); }
.sec-head span { font-size: 12px; color: var(--text-faint); }
.todo-total { padding: 1px 8px; border-radius: var(--ui-radius, 4px); background: #fdecec; color: #dc2626 !important; font-weight: 700; }
.todo-total.none { background: #e8f7ee; color: #15803d !important; }

.ov-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; }
.ov-card { position: relative; text-align: left; padding: 14px 16px 14px 18px; border: 1px solid var(--border); border-radius: var(--ui-radius, 4px); background: var(--panel); cursor: pointer; transition: transform .15s, box-shadow .15s, border-color .15s; }
.ov-card::before { display:none; }
.ov-card:hover { border-color:#b8c7eb; background:var(--panel-2); }
.ov-icon { display:grid; place-items:center; width:24px; height:24px; color:var(--c); }
.ov-top { display: flex; align-items: center; gap: 7px; }
.ov-label { flex: 1; font-size: 13px; font-weight: 700; color: var(--text); }
.ov-go { color: var(--text-faint); font-size: 16px; }
.ov-card:hover .ov-go { color: var(--c); }
.ov-num { margin: 10px 0; display: flex; align-items: baseline; gap: 5px; }
.ov-num b { font-size: 28px; line-height: 1; color: var(--text); font-variant-numeric: tabular-nums; }
.ov-num span { font-size: 12px; color: var(--text-dim); }
.ov-card { overflow: hidden; }
.ov-bar { position:relative; z-index:1; display:flex; gap:2px; height:4px; border-radius:var(--ui-radius,4px); overflow:hidden; background:var(--border-soft); }
.ov-bar i { min-width: 4px; flex-basis: 0; }
.ov-deco { position: absolute; right: -6px; bottom: -8px; width: 76px; height: 76px; color: var(--c); opacity: .09; fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; transition: opacity .2s, transform .3s; }
.ov-deco .f { fill: currentColor; stroke: none; }
.ov-card:hover .ov-deco { opacity: .16; transform: rotate(-8deg) translateY(-3px); }
.ov-legend { position: relative; z-index: 1; margin-top: 10px; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 12px; color: var(--text-dim); }
.ov-legend i { display: inline-block; width: 7px; height: 7px; margin-right: 4px; border-radius: 50%; vertical-align: 1px; }
.ov-extra { position: relative; z-index: 1; margin-top: 4px; font-size: 12px; color: var(--text-faint); }

.ov-deco { display:none; }
.wb-row { display:grid; grid-template-columns:minmax(0,1.1fr) minmax(0,1fr); gap:16px; align-items:stretch; flex:1; min-height:240px; }
.wb-row > .panel { display:flex; flex-direction:column; width:100%; height:100%; min-height:0; padding:0; box-sizing:border-box; overflow:hidden; }
.wb-row > .panel > .sec-head { flex:none; min-height:49px; align-items:center; margin:0; padding:0 16px; border-bottom:1px solid var(--border); }
.wb-row > .panel > .notice-list { flex:1; min-height:0; overflow:auto; padding:4px 12px 12px; }
.wb-row > .panel + .panel { margin-top: 0; }
@media (max-width:1100px) { .ov-grid { grid-template-columns:repeat(3,minmax(0,1fr)); }.wb { padding:16px; }.workbench-page { height:auto; }.wb-row { min-height:420px; } }
@media (max-width:760px) { .ov-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }.wb-row { grid-template-columns:1fr; }.wb-row > .panel { max-height:480px; } }
.unread { padding: 1px 8px; border-radius: var(--ui-radius, 4px); background: var(--accent-soft, #eef4ff); color: var(--accent) !important; font-weight: 700; }
.link-btn { margin-left: auto; padding: 0; border: none; background: none; color: var(--accent); font-size: 12px; cursor: pointer; }
.notice-list { display: flex; flex-direction: column; }
.notice { display: flex; align-items: flex-start; gap: 10px; padding: 10px 6px; border: none; border-bottom: 1px solid var(--border-soft); background: transparent; text-align: left; cursor: pointer; border-radius: var(--ui-radius, 4px); }
.notice:last-child { border-bottom: none; }
.notice:hover { background: var(--panel-2); }
.notice-main { flex: 1; min-width: 0; }
.notice-icon { display:grid; place-items:center; width:28px; height:28px; flex:none; }
.notice-text { font-size: 13px; line-height: 1.5; color: var(--text); }
.notice.read .notice-text { color: var(--text-dim); }
.notice.read .uti { opacity: .5; }
.notice-time { margin-top: 2px; font-size: 12px; color: var(--text-faint); }
.notice .dot { width: 7px; height: 7px; margin-top: 7px; border-radius: 50%; background: #dc2626; flex-shrink: 0; }

.todo-list { display: flex; flex-direction: column; }
.todo { display: flex; align-items: center; gap: 12px; padding: 12px 6px; border: none; border-bottom: 1px solid var(--border-soft); background: transparent; text-align: left; cursor: pointer; border-radius: var(--ui-radius, 4px); }
.todo:last-child { border-bottom: none; }
.todo:hover { background: var(--panel-2); }
.todo.empty { opacity: .6; }
.todo-main { flex: 1; min-width: 0; }
.todo-title { font-size: 13px; font-weight: 700; color: var(--text); }
.todo-desc { margin-top: 2px; font-size: 12px; color: var(--text-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.todo-count { min-width: 26px; padding: 2px 8px; border-radius: var(--ui-radius, 4px); text-align: center; font-size: 12px; font-weight: 700; }
.todo-count.danger { background: #fdecec; color: #dc2626; }
.todo-count.warn { background: #fff4e5; color: #b45309; }
.todo-count.info { background: #eef2f7; color: #475569; }
.todo-count.zero { background: transparent; color: var(--text-faint); font-weight: 500; }
.todo-go { width: 64px; text-align: right; font-size: 12px; color: var(--accent); opacity: 0; transition: opacity .12s; }
.todo:hover .todo-go { opacity: 1; }
</style>
