/* Prototype-only monitoring. Sources and missing interfaces follow the supplied integration notes. */
(function () {
  'use strict';
  window.createRuntimeMonitor = function (env) {
    var records = [], robotRuns = {}, dailyEvents = [], subscriptionStore={}, view = null, mask = null, tick = null, sequence = 0;
    var sources = ['前端', '后端', '机器人'];
    
    var sourceNotes = [
      ['导航进度／当前路径ID', '/pcaf/navigation_feedback', '已有', '导航段进度，不代替整次任务进度'],
      ['成功／失败、致命异常码与返回信息', '/pcaf/navigation_result', '已有，需完善', '需补齐任务关联和取消等状态语义'],
      ['机器人定位位置', '/mfla/fusion_pose', '配置已使用，待现场核对', '核对现场话题、坐标系与角度单位'],
      ['到点位置与角度偏差', '[ARRIVAL_DELTA][NAV_EXEC] 日志', '已计算，未结构化上报', '本页仅演示日志解析结果，不标为ROS消息实测接通'],
      ['运行中详细异常', '内部 Feedback.exception_message', '内部已有，ROS未透传', '需在转换为ROS feedback时带出'],
      ['实际开始／到达时间、实际行驶距离', '导航执行事件／轨迹累计（方案建议）', '字段及取数口径待确认', '分别记录开始移动、到达／取消／失败，不能用取消时间冒充到达时间'],
      ['下发ID／执行批次关联', '前端请求 → 后端调度 → 机器人反馈', '关联方案待补齐', '本页执行ID是原型示例，不代表接口已具备跨端关联']
    ];
    function esc(v) { return String(v == null ? '—' : v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
    function stamp(ms) { return new Date(ms || Date.now()).toLocaleString('sv-SE', { hour12: false }); }
    function clock(ms) { return ms ? stamp(ms).slice(11) : '—'; }
    function tag(text, tone) { return '<span class="rm-tag ' + (tone || '') + '">' + esc(text) + '</span>'; }
    function tone(status) { return /失败|中断|异常/.test(status) ? 'bad' : /运行|执行中/.test(status) ? 'live' : /完成|成功/.test(status) ? 'ok' : 'warn'; }
    function button(action, label, cls, extra) { return '<button type="button" class="rm-btn ' + (cls || '') + '" data-rm-action="' + action + '" ' + (extra || '') + '>' + label + '</button>'; }
    function table(headers, rows) { return '<div class="rm-table-wrap"><table class="rm-table"><thead><tr>' + headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>'; }
    function stat(label, value, small) { return '<div class="rm-stat"><small>' + esc(label) + '</small><strong' + (small ? ' class="rm-small"' : '') + '>' + esc(value) + '</strong></div>'; }
    function kv(entries) { return '<dl class="rm-kv">' + entries.map(function (e) { return '<div><dt>' + esc(e[0]) + '</dt><dd>' + esc(e[1]) + '</dd></div>'; }).join('') + '</dl>'; }
    function select(name, values, value) { return '<select data-rm-filter="' + name + '" aria-label="' + name + '">' + values.map(function (v) { var p = Array.isArray(v) ? v : [v, v]; return '<option value="' + esc(p[0]) + '"' + (p[0] === value ? ' selected' : '') + '>' + esc(p[1]) + '</option>'; }).join('') + '</select>'; }
    function robots() { return env.robots || []; }
    function robot(id) { return robots().find(function (r) { return r.id === id; }); }
    function persist() { assignAttempts(); try { localStorage.setItem('app-runtime-records-v1', JSON.stringify(records.slice(0, 80))); } catch (_) {} }
    try { records = JSON.parse(localStorage.getItem('app-runtime-records-v1') || '[]'); if (!Array.isArray(records)) records = []; records.forEach(function (r) { if (r.status === '运行中'||r.status==='已暂停') r.status = '待确认'; }); } catch (_) { records = []; }
    function event(run, source, module, title, message, level, rid, topic, stage) {
      var item = { time: Date.now(), source: source, module: module, title: title, message: message, level: level || '信息', rid: rid || '', topic: topic || '', stage: stage || '', runId: run ? run.id : null };
      if (run) { run.events.push(item); if (run.events.length > 400) run.events.shift(); }
      else { dailyEvents.unshift(item); dailyEvents = dailyEvents.slice(0, 100); }
      return item;
    }
    function sampleNav(rid, base, failed, slot) {
      var y=2.4+(slot||0)*1.2;
      return { rid: rid, pathId: 'DEMO-PATH-' + rid + '-' + (failed ? '02' : '01'), progress: failed ? 64 : 100,
        status: failed ? '失败' : '成功', start: base + 2000, arrival: failed ? null : base + 17000,
        stopped: failed ? base + 12000 : null, target: { x: 3.2, y: Number(y.toFixed(2)), yaw: 90 }, pose: { x: failed ? 2.08 : 3.16, y: Number((y+.02).toFixed(2)), yaw: failed ? 86.1 : 88.6 },
        frame: 'map（示例，待现场核对）', plannedDistance: 4.5, distance: failed ? 2.88 : 4.58,
        speed: .3, avgSpeed: failed ? .288 : .305, deltaPos: failed ? null : .045, deltaYaw: failed ? null : -1.4,
        fatalCode: failed ? 'DEMO-NAV-003（示例码）' : '—',
        resultMessage: failed ? '导航失败：定位连续更新超时，已结束本段路径（模拟）' : '路径执行完成，已到达目标点（模拟）',
        exception: failed ? '机器人进入通道后定位更新超时；本示例建议检查定位有效性、现场遮挡及定位数据链路。内部异常文本仅用于透传效果演示。' : '',
        sample: true };
    }
    function seed(ctx, title, hasNav, ids, kind) {
      if (records.some(function (r) { return r.ctx === ctx; })) return;
      ids = ids.length ? ids.slice(0, 3) : robots().filter(function (r) { return r.online; }).slice(0, 3).map(function (r) { return r.id; });
      [false, true].forEach(function (failed, index) {
        var base = Date.now() - (index ? 65 : 120) * 60000;
        var run = { id: 'DEMO-' + stamp(Date.now()).slice(0, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 7).toUpperCase(),
          ctx: ctx, title: title, kind: kind || '节目', stage: hasNav ? '进场任务流' : '舞蹈表演', created: base, started: base + 350, ended: base + (failed ? 12500 : 90000),
          status: failed ? '异常中断' : '已完成', mode: ids.length > 1 ? '群控下发' : '单机下发', sample: true, version: 'v1.2（示例）',
          robotIds: ids.slice(), resultByRobot: {}, events: [], nav: hasNav ? ids.map(function (id,slot) { return sampleNav(id, base, failed,slot); }) : [],
          hasNavigation: !!hasNav, music: kind === '舞蹈' ? '舞蹈内置音乐（示例）' : '主题音乐选段（示例）', map: hasNav ? '主舞台 map_v3（示例）' : '无需场地／不涉及导航',
          summary: failed ? '本轮已中断；同一批次内保留失败路径、返回信息和各端记录。' : '本次下发已完成，所有记录仅归属本执行ID。' };
        ids.forEach(function (id) { run.resultByRobot[id] = failed ? '已中断' : '已完成'; });
        var ev = event(run, '前端', 'App·下发操作', '确认下发', '已选择' + ids.length + '台机器人，提交执行请求。', '信息'); ev.time = base;
        ev = event(run, '后端', '任务调度', '接收与校验', '校验执行版本、机器人及资源，建立本次下发关联。', '信息'); ev.time = base + 120;
        ev = event(run, '机器人', '任务执行', '接收确认', '机器人确认接收执行请求。', '信息', ids[0]); ev.time = base + 350;
        if (hasNav) {
          ev = event(run, '机器人', '导航', '导航开始', '路径 ' + run.nav[0].pathId + ' 开始移动；开始时间为模拟事件。', '信息', ids[0], '/pcaf/navigation_feedback', '进场'); ev.time = base + 2000;
          ev = event(run, '机器人', '导航', '导航反馈', '路径进度 ' + (failed ? '64%' : '100%') + '，进度仅属于该路径。', '信息', ids[0], '/pcaf/navigation_feedback', '进场'); ev.time = base + 11000;
          if (failed) {
            ev = event(run, '机器人', '导航', '导航失败', run.nav[0].resultMessage, '错误', ids[0], '/pcaf/navigation_result', '进场'); ev.time = base + 12000;
            ev = event(run, '机器人', '导航内部', '内部异常说明（待透传）', run.nav[0].exception, '警告', ids[0], 'Feedback.exception_message', '进场'); ev.time = base + 12010;
            ev = event(run, '后端', '任务调度', '批次中断', '保留已完成和未执行的环节，等待处理。', '警告'); ev.time = base + 12500;
          } else {
            ev = event(run, '机器人', '导航', '导航成功', '到达目标点，位置偏差0.045m，角度偏差-1.4°（日志解析示例）。', '信息', ids[0], '[ARRIVAL_DELTA][NAV_EXEC]', '进场'); ev.time = base + 17000;
          }
        } else {
          ev = event(run, '机器人', '运动控制', failed ? '动作执行中断' : '舞蹈执行开始', failed ? '示例：片段执行中断，请查看对应机器人返回信息。' : '开始播放已确认的动作资源。', failed ? '错误' : '信息', ids[0], '', '表演'); ev.time = base + 3000;
        }
        ev = event(run, '后端', '执行汇总', failed ? '返回中断结果' : '执行完成', failed ? '本轮失败结果已记录。' : '本次执行结束，归档任务与机器人结果。', failed ? '警告' : '信息'); ev.time = run.ended;
        ev = event(run, '前端', 'App·状态展示', '展示执行结果', run.status + '，可查看记录并导出。', '信息'); ev.time = run.ended + 50;
        ev = event(run, '机器人', '通信调试', '反馈序号（示例）', 'seq=42；仅作为详细调试信息示例。', '调试', ids[0], '/pcaf/navigation_feedback'); ev.time = base + 10000;
        run.events.sort(function (a,b) { return a.time-b.time; }); records.unshift(run);
      });
      persist();
    }
    function seedDaily() {
      if (dailyEvents.length) return;
      var r = robots().find(function (x) { return x.fault; }) || robots()[0];
      if (r && r.fault) event(null, '机器人', '本体状态', '日常状态异常', r.fault ? r.fault.msg : '示例：机身温度偏高，请检查散热。', '警告', r.id, '本体状态上报');
    }
    function selectedRun() { return records.find(function (r) { return r.id === view.runId; }); }
    function subscription() { var key = robotScreen() ? 'daily' : (view.runId||'current-empty'); return view.subscriptions[key] || (view.subscriptions[key] = { receiving: true, connected: true, robots: [], sources: sources.slice(), debug: false, topics: ['状态', '过程', '导航', '异常'] }); }
    function filteredEvents(events) {
      var sub = view.main==='历史执行记录'?{sources:sources,topics:['状态','过程','导航','异常'],robots:[],debug:view.historyDebug}:subscription();
      return events.filter(function (e) {
        var category=/错误|警告/.test(e.level)?'异常':e.module.indexOf('导航')>=0||e.topic.indexOf('/pcaf/')===0?'导航':/状态|连接|设备接入/.test(e.module)?'状态':'过程';
        return (view.source === '全部来源' || e.source === view.source) && (view.robot === '全部机器人' || e.rid === view.robot) &&
          (view.level === '全部级别' || e.level === view.level) && (sub.debug || e.level !== '调试') &&
          sub.sources.indexOf(e.source) >= 0 && sub.topics.indexOf(category)>=0 && (!sub.robots.length || !e.rid || sub.robots.indexOf(e.rid) >= 0) &&
          (!view.query || (e.title+' '+e.message+' '+e.topic+' '+e.rid+' '+e.module).toLowerCase().indexOf(view.query.toLowerCase()) >= 0);
      });
    }
    function sourceFilter() { return select('source', ['全部来源'].concat(sources), view.source); }
    function robotFilter(ids) { return select('robot', [['全部机器人','全部机器人']].concat(ids.map(function (id) { return [id,id]; })), view.robot); }

    function archived(r){return !!r.ended;}
    function activeTask(r){return !r.ended&&['运行中','已暂停','待确认'].indexOf(r.status)>=0;}
    function robotScreen(){return view.main==='实时监测'&&view.liveTab==='机器人状态';}
    function num(value,digits){return value==null||!Number.isFinite(Number(value))?'—':Number(value).toFixed(digits==null?1:digits);}
    function robotName(id){var r=robot(id);return r?(r.name||id):id;}
    function shortStage(run){return /退场/.test(run.stage)?'退场':/进场|入场/.test(run.stage)?'进场':/舞蹈|表演/.test(run.stage)?'表演':run.stage;}
    function assignAttempts(){
      var groups={};records.forEach(function(r){(groups[r.ctx]||(groups[r.ctx]=[])).push(r);});
      Object.keys(groups).forEach(function(key){var list=groups[key].slice().sort(function(a,b){return a.created-b.created;});var next=0;list.forEach(function(r){if(r.attempt)next=Math.max(next,r.attempt);else r.attempt=++next;});});
    }
    function runLabel(run){return '第'+(run.attempt||1)+'次执行 · '+shortStage(run);}
    function seedCurrentTasks(){
      var covered={};records.filter(activeTask).forEach(function(r){r.robotIds.forEach(function(id){covered[id]=true;});});
      var groups={};robots().filter(function(r){return ['running','paused'].indexOf(r.runState)>=0&&!covered[r.id];}).forEach(function(r){var match=/《([^》]+)》/.exec(r.currentTask||'');var name=match?match[1]:(r.currentTask||'当前任务');(groups[name]||(groups[name]=[])).push(r);});
      Object.keys(groups).forEach(function(name){
        var group=groups[name],base=Date.now()-12000,hasNav=group.some(function(r){return /入场|退场|导航/.test(r.currentTask||'');});
        var content=(env.programs||[]).find(function(p){return p.name===name;});
        var r={id:'DEMO-LIVE-'+Date.now().toString(36).toUpperCase()+'-'+group[0].id,ctx:content?'program:'+content.id:'demo:current:'+name,title:name,kind:'节目',stage:hasNav?'进场任务流':'舞蹈表演',created:base-350,started:base,ended:null,status:'运行中',mode:'模拟下发',sample:true,sampleStream:true,version:'v1.2（示例）',robotIds:group.map(function(x){return x.id;}),resultByRobot:{},events:[],nav:[],hasNavigation:hasNav,music:'节目音乐（示例）',map:hasNav?'主舞台 map（示例）':'本次不涉及导航',summary:'模拟当前任务；真实执行关联需由后端与机器人接口补齐。'};
        if(/自检/.test(name)){r.kind='设备任务';r.stage='设备自检';r.music='不涉及音乐';}
        group.forEach(function(bot,slot){r.resultByRobot[bot.id]=bot.runState==='paused'?'已暂停':'运行中';robotRuns[bot.id]=r.id;if(hasNav&&/入场|退场|导航/.test(bot.currentTask||'')){var n=sampleNav(bot.id,base,false,slot);n.progress=64;n.status='执行中';n.start=base+1000;n.arrival=null;n.stopped=null;n.distance=2.88;n.avgSpeed=.3;n.pose.x=1.62;n.fatalCode='—';n.resultMessage='导航执行中，尚未返回最终结果';n.exception='';n.updatedAt=Date.now();r.nav.push(n);}});
        event(r,'前端','App·下发操作','已确认下发','本次下发包含'+r.robotIds.length+'台机器人。');
        event(r,'后端','任务调度','任务调度中','模拟任务已建立执行关联。');
        event(r,'机器人','任务执行','持续执行反馈','任务正在执行；模拟状态每秒刷新。','信息',group[0].id);
        records.unshift(r);
      });
      assignAttempts();persist();
    }
    function healthItems(r){return (env.issues?env.issues([r]):[]).slice().sort(function(a,b){return (a.cat==='fault'?-2:a.lv==='bad'?-1:0)-(b.cat==='fault'?-2:b.lv==='bad'?-1:0);});}
    function healthLabel(item){var text=item.t||'';var parts=text.split(' · ');return (parts.length>1?parts.slice(1).join(' · '):text).replace(/\s+\d+(?:\.\d+)?(?:%|秒)?$/,'');}
    function health(r){var items=healthItems(r);return items.length?tag(healthLabel(items[0]),items[0].lv==='bad'?'bad':'warn')+(items.length>1?'<span class="rm-subtle"> 另'+(items.length-1)+'项</span>':''):'<span class="rm-health-ok">正常</span>';}
    function dailyHtml(){
      var list=robots().filter(function(r){return view.robot==='全部机器人'||r.id===view.robot;});
      var online=list.filter(function(r){return r.online;}).length,attention=list.filter(function(r){return healthItems(r).length;}).length;
      var shown=list.filter(function(r){return view.health==='全部状态'||(view.health==='需关注'&&healthItems(r).length)||(view.health==='正常'&&!healthItems(r).length)||(view.health==='离线'&&!r.online);});
      shown.sort(function(a,b){return (a.online?(healthItems(a).length?0:1):2)-(b.online?(healthItems(b).length?0:1):2);});
      var rows=shown.map(function(r){
        var row='<tr><td><button class="rm-robot-name" type="button" data-rm-robot="'+esc(r.id)+'">'+esc(r.name||r.id)+'</button><small class="rm-cell-sub">'+esc(r.id)+'</small></td><td>'+tag(r.online?'在线':'离线',r.online?'ok':'warn')+'<small class="rm-cell-sub">'+esc(r.online?'心跳 '+num(r.heartbeatSec,0)+'秒前':r.lastOnline||'暂无心跳')+'</small></td><td>'+esc(r.online?num(r.battery,0)+'%':'—')+'</td><td>'+esc(r.online&&r.temp!=null?num(r.temp,1)+'℃':'—')+'</td><td>'+esc(!r.online?'—':r.needsRecovery?'待人工恢复':r.posture==='stand'?'站立':'待机')+'</td><td>'+health(r)+'</td><td><button type="button" class="rm-link" data-rm-robot="'+esc(r.id)+'">'+(view.expandedRobot===r.id?'收起':'详情')+'</button></td></tr>';
        if(view.expandedRobot===r.id){var issues=healthItems(r);row+='<tr class="rm-robot-expanded"><td colspan="7"><div class="rm-expanded-grid"><div><b>部位温度</b><p>'+esc(r.online?(r.parts||[]).map(function(p){return p.short+' '+num(p.v,1)+'℃';}).join(' · ')||'暂无部位数据':'离线，无实时温度')+'</p></div><div><b>本体状态与处理建议</b><p>'+(issues.length?issues.map(function(x){return esc(healthLabel(x))+'：'+esc(x.tip);}).join('<br>'):'状态正常')+'</p></div></div></td></tr>';}
        return row;
      }).join('');
      return '<div class="rm-daily"><div class="rm-view-heading"><div><h3>机器人状态</h3></div><span class="rm-freshness"><i></i>每秒刷新 · '+clock(view.updated)+'</span></div><div class="rm-filters">'+robotFilter(robots().map(function(r){return r.id;}))+select('health',['全部状态','需关注','正常','离线'],view.health)+'</div><div class="rm-scroll"><div class="rm-stats">'+stat('机器人总数',list.length+' 台')+stat('在线',online+' 台')+stat('需关注',attention+' 台')+stat('正在执行任务',list.filter(function(r){return r.runState==='running'||r.runState==='paused';}).length+' 台')+'</div><div class="rm-table-wrap"><table class="rm-table rm-status-table"><thead><tr>'+['机器人','连接状态','电量','最高温度','姿态','本体提示',''].map(function(t){return '<th>'+t+'</th>';}).join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div><details class="rm-diagnostics" data-rm-details="dailyLogOpen" '+(view.dailyLogOpen?'open':'')+'><summary>状态变化记录</summary><div class="rm-toolbar">'+sourceFilter()+'</div>'+eventsHtml(filteredEvents(dailyEvents),true)+'</details></div></div>';
    }

    function eventsHtml(events, detail) {
      if(!events.length)return '<div class="rm-empty">暂无匹配记录</div>';
      return table(detail?['时间','来源／模块','机器人','级别','内容／数据源']:['时间','来源／模块','机器人','事件'],events.map(function(e){
        var row=[esc(clock(e.time)),tag(e.source)+'<br>'+esc(e.module),esc(e.rid||(e.runId?'本次任务':'—'))];
        if(detail)row.push(tag(e.level,e.level==='错误'?'bad':e.level==='警告'?'warn':''));
        row.push('<b>'+esc(e.title)+'</b><br>'+esc(e.message)+(e.topic?'<div class="rm-meta">'+esc(e.topic)+'</div>':''));return row;
      }));
    }
    function navCard(nav, compact) {
      var end=nav.arrival || nav.stopped;
      var pose=nav.pose;
      var summary='<div class="rm-title-line"><b>'+esc(nav.rid)+' · '+esc(nav.pathId)+'</b>'+tag(nav.status,tone(nav.status))+'</div>'+
        '<div class="rm-progress"><i style="width:'+Math.max(0,Math.min(100,nav.progress))+'%"></i></div><div class="rm-note">导航段进度 '+esc(nav.progress)+'% · /pcaf/navigation_feedback</div>';
      summary+='<div class="rm-stats">'+stat('开始移动',clock(nav.start),true)+stat(nav.arrival?'实际到达':nav.stopped?'失败停止':'实际到达',clock(end),true)+stat('实际行驶距离',nav.distance==null?'待采集':nav.distance+' m')+stat('该导航段用时',end?((end-nav.start)/1000).toFixed(1)+' s':'执行中')+'</div>';
      if(compact)return summary;
      return summary+kv([
        ['当前路径ID',nav.pathId],['导航结果',nav.status],['起点',nav.sample?'x -1.20 / y '+nav.target.y+' m（示例）':'待采集'],['目标点',nav.target?'x '+nav.target.x+' / y '+nav.target.y+' m':'待采集'],
        [nav.arrival?'到点实际位置':nav.stopped?'停止时定位位置':'当前定位位置',pose?'x '+pose.x+' / y '+pose.y+' m':'待采集'],['实际朝向',pose?pose.yaw+'°':'待采集'],['目标朝向',nav.target?nav.target.yaw+'°':'待采集'],['坐标系',nav.frame],['定位来源','/mfla/fusion_pose'],
        ['计划距离',nav.plannedDistance==null?'待采集':nav.plannedDistance+' m'],['实际行驶距离',nav.distance==null?'待采集':nav.distance+' m'],
        ['设定速度',nav.speed==null?'待采集':nav.speed+' m/s'],['实际平均速度',nav.avgSpeed==null?'待采集':nav.avgSpeed+' m/s'],
        ['到点位置偏差',nav.deltaPos==null?(nav.arrival?'待日志／消息接入':'未到达，不计算'):nav.deltaPos+' m'],['到点角度偏差',nav.deltaYaw==null?(nav.arrival?'待日志／消息接入':'未到达，不计算'):nav.deltaYaw+'°'],
        ['偏差来源','[ARRIVAL_DELTA][NAV_EXEC] 日志解析示例'],['致命异常码',nav.fatalCode],['导航返回信息',nav.resultMessage],['结果来源','/pcaf/navigation_result']
      ])+'<h4 class="rm-section-title">运行中异常详细说明</h4><div class="rm-info">'+esc(nav.exception||'本示例未出现运行异常。')+'</div><div class="rm-note">内部 Feedback.exception_message 已有，但转换为ROS feedback时尚未传出；上方文字为预期展示示例。位置与角度偏差已有日志计算，尚未结构化上报。时间、距离字段口径待接口确认。</div>';
    }

    function taskRobotSummary(run){return '<div class="rm-task-robots">'+run.robotIds.map(function(id){var state=run.resultByRobot[id]||'运行中';return '<button type="button" class="rm-task-robot '+(view.navRobot===id?'on':'')+'" data-rm-nav-robot="'+esc(id)+'"><span>'+esc(robotName(id))+' <small>'+esc(id)+'</small></span>'+tag(state,tone(state))+'</button>';}).join('')+'</div>';}
    function navigationHtml(run){
      var groups={},keys=[];
      (run.nav||[]).forEach(function(n){var key=n.pathKey||(/退场/.test(run.stage)?'exit:0':'enter:0');if(!groups[key]){groups[key]=[];keys.push(key);}groups[key].push(n);});
      if(!keys.length)return '<div class="rm-inline-empty">'+(run.hasNavigation?'本次导航反馈尚未接入，收到后按任务节点汇总展示。':'本次任务不涉及导航。')+'</div>';
      keys.sort(function(a,b){return Number(a.split(':')[1]||0)-Number(b.split(':')[1]||0);});
      return keys.map(function(key,index){
        var entries=groups[key],ids=run.robotIds||[],byRobot={};entries.forEach(function(n){byRobot[n.rid]=n;});
        var arrived=entries.filter(function(n){return !!n.arrival;}).length,failed=entries.filter(function(n){return /失败|中断|取消/.test(n.status);}).length;
        var label=(key.indexOf('exit')===0?'退场导航':'入场导航')+' · 节点 '+(Number(key.split(':')[1]||0)+1);
        var state=arrived===ids.length?'全部已到达':failed?'有异常':run.ended?'执行已结束':'执行中';
        var rows=ids.map(function(id){var n=byRobot[id];if(!n)return [esc(robotName(id))+'<small class="rm-row-id">'+esc(id)+'</small>',tag('未收到反馈','warn'),'—','—','—','待采集'];
          var end=n.arrival||n.stopped,result=n.arrival?'已到达':n.status==='失败'?'导航失败':n.status;
          return [esc(robotName(id))+'<small class="rm-row-id">'+esc(id)+'</small>',tag(result,n.arrival?'ok':tone(n.status)),'<span class="rm-nowrap">'+num(n.progress,0)+'%</span><div class="rm-progress"><i style="width:'+Math.max(0,Math.min(100,n.progress))+'%"></i></div>',esc(clock(n.start)),esc(end?clock(end):'尚未结束')+'<small class="rm-row-id">'+(n.arrival?'到达':n.stopped?'停止':'进行中')+'</small>',(n.distance==null?'待采集':num(n.distance,2)+' m')+'<small class="rm-row-id">'+num(((end||Date.now())-n.start)/1000,1)+' s</small>'];
        });
        var detailRows=ids.map(function(id){var n=byRobot[id];if(!n)return [esc(id),'待采集','待采集','待采集','待采集'];var pose=n.pose,t=n.target;return [esc(robotName(id))+'<small class="rm-row-id">'+esc(id)+'</small>',pose?'X '+num(pose.x,2)+' / Y '+num(pose.y,2)+' m<br>朝向 '+num(pose.yaw,1)+'°':'待采集',t?'X '+num(t.x,2)+' / Y '+num(t.y,2)+' m<br>朝向 '+num(t.yaw,1)+'°':'待采集',n.arrival?(n.deltaPos==null?'待上报':num(n.deltaPos*100,1)+' cm')+' / '+(n.deltaYaw==null?'待上报':num(n.deltaYaw,1)+'°'):'未到点，不计算',n.speed==null?'待采集':num(n.speed,2)+' / '+num(n.avgSpeed,2)+' m/s'];});
        var detailKey='taskNode_'+ids.join('_').replace(/[^a-zA-Z0-9_]/g,'_')+'_'+key.replace(/[^a-zA-Z0-9]/g,'_')+'_Open';
        var errors=entries.filter(function(n){return n.exception||n.status==='失败';}).map(function(n){return '<div class="rm-task-error"><b>'+esc(robotName(n.rid))+' · '+esc(n.fatalCode)+'</b><p>'+esc(n.resultMessage)+' '+esc(n.exception)+'</p></div>';}).join('');
        var paths=entries.map(function(n){return '<div><b>'+esc(n.rid)+'</b> · '+esc(n.pathId)+' · '+esc(n.frame||'坐标系待核对')+'</div>';}).join('');
        return '<section class="rm-navigation rm-task-node"><div class="rm-section-head"><h4>'+esc(label)+'</h4>'+tag(state,arrived===ids.length?'ok':failed?'bad':'live')+'</div><div class="rm-path-caption"><b>已到达 '+arrived+' / '+ids.length+' 台</b></div>'+table(['机器人','执行结果','导航段进度','开始移动','到达／停止','距离／耗时'],rows)+errors+'<details class="rm-path-tech" data-rm-details="'+detailKey+'" '+(view[detailKey]?'open':'')+'><summary>位置、朝向与速度详情</summary>'+table(['机器人','实际位置／朝向','目标位置／朝向','到点偏差：位置／角度','设置／平均速度'],detailRows)+'<div class="rm-node-paths">'+paths+'</div><div class="rm-note">进度与结果：/pcaf/navigation_feedback、/pcaf/navigation_result；定位：/mfla/fusion_pose。</div></details></section>';
      }).join('');
    }
    function flowSnapshot(runId,rid,kind,steps){
      var run=records.find(function(r){return r.id===runId;});if(!run)return;
      run.flowSteps=run.flowSteps||{};run.flowSteps[rid]={kind:kind,steps:JSON.parse(JSON.stringify(steps))};run.flowPhases=run.flowPhases||{};run.flowPhases[rid]=run.flowPhases[rid]||{};run.flowPhases[rid][kind]=JSON.parse(JSON.stringify(steps));persist();
    }
    function telemetry(rid,data){
      var run=findRobotRun(rid);if(!run)return;data=data||{};
      var all=run.robotMetrics||(run.robotMetrics={}),m=all[rid]||(all[rid]={peakTemp:null,danceDistance:null,fallCount:null});
      var previousDistance=m.danceDistance,previousFallCount=m.fallCount;
      if(data.temperature!=null&&Number.isFinite(Number(data.temperature))){var t=Number(data.temperature);if(m.peakTemp==null||t>m.peakTemp){m.peakTemp=t;m.peakTempAt=Date.now();}}
      if(data.danceDistance!=null&&Number.isFinite(Number(data.danceDistance))&&Number(data.danceDistance)>=0)m.danceDistance=Number(data.danceDistance);
      if(typeof data.fallen==='boolean'){m.fallCount=m.fallCount==null?0:m.fallCount;if(data.fallen&&!m.lastFallen){m.fallCount++;m.lastFallAt=Date.now();}m.lastFallen=data.fallen;}
      ((run.performanceSteps||{})[rid]||[]).filter(function(n){return n.status==='执行中';}).forEach(function(n){
        if(data.temperature!=null)n.peakTemp=n.peakTemp==null?Number(data.temperature):Math.max(n.peakTemp,Number(data.temperature));
        if(data.danceDistance!=null){if(n.distanceBaseline==null)n.distanceBaseline=previousDistance==null?Number(data.danceDistance):previousDistance;n.danceDistance=Math.max(0,Number(data.danceDistance)-n.distanceBaseline);}
        if(typeof data.fallen==='boolean'){if(n.fallBaseline==null)n.fallBaseline=previousFallCount==null?0:previousFallCount;n.fallCount=Math.max(0,m.fallCount-n.fallBaseline);n.lastFallen=data.fallen;}
      });
      m.updatedAt=Date.now();
    }
    function sampleExecutionHealth(rid){var r=robot(rid);if(r&&r.online&&r.temp!=null)telemetry(rid,{temperature:r.temp});}
    function performanceTick(rid,elapsed,options){
      var run=findRobotRun(rid);if(!run)return;
      sampleExecutionHealth(rid);
      var steps=(run.performanceSteps||{})[rid]||[],now=Date.now();
      steps.forEach(function(n){
        if(options&&options.beforeNext&&n.status==='未开始'&&n.offsetStart>=elapsed-.001)return;
        if(elapsed>=n.offsetStart&&elapsed<n.offsetEnd&&n.status==='未开始'){n.status='执行中';n.started=now;}
        if(elapsed>=n.offsetEnd&&n.status==='执行中'){n.status=n.type==='move'?'等待到达确认':'已完成';if(n.type!=='move')n.ended=now;}
        if(elapsed>=n.offsetEnd&&n.status==='未开始')n.status='已结束（起止待采集）';
        if(n.status==='执行中'||n.status==='等待到达确认'){var r=robot(rid);if(r&&r.online&&r.temp!=null)n.peakTemp=Math.max(n.peakTemp==null?-Infinity:n.peakTemp,r.temp);}
      });persist();
    }
    function movementFeedback(rid,index,data){
      var run=findRobotRun(rid);if(!run)return false;
      var n=((run.performanceSteps||{})[rid]||[])[index];if(!n||n.type!=='move')return false;
      ['progress','cmdSpeed','averageSpeed','arrivalSpeed','distance','deltaPos','deltaYaw','origin','target','pose','targetYaw','actualYaw'].forEach(function(key){if(data[key]!=null)n[key]=data[key];});
      if(data.startedAt!=null){n.moveStarted=data.startedAt;n.started=data.startedAt;}
      if(data.status)n.status=data.status;
      if(data.status==='已到达'){n.arrival=data.arrivalAt||Date.now();n.ended=n.arrival;n.status='已到达';}
      if(data.status==='失败'||data.status==='已取消'){n.ended=data.stoppedAt||Date.now();n.message=data.message||data.status;}
      persist();return true;
    }
    function captureSpatial(rid,frame){
      var run=findRobotRun(rid);if(!run||run.ended)return false;
      run.spatialSamples=run.spatialSamples||{};run.plannedRoutes=run.plannedRoutes||{};run.plannedRoutes[rid]=run.plannedRoutes[rid]||{};
      if(frame.referencePath)run.plannedRoutes[rid][frame.key]=JSON.parse(JSON.stringify(frame.referencePath));
      if(frame.referenceHeadings){run.plannedFacingRoutes=run.plannedFacingRoutes||{};run.plannedFacingRoutes[rid]=run.plannedFacingRoutes[rid]||{};run.plannedFacingRoutes[rid][frame.key]=JSON.parse(JSON.stringify(frame.referenceHeadings));}
      var points=run.spatialSamples[rid]||(run.spatialSamples[rid]=[]),last=points[points.length-1];if(last&&!frame.force&&frame.time-last.time<800&&last.key===frame.key)return false;
      var item=JSON.parse(JSON.stringify(frame));delete item.referencePath;delete item.referenceHeadings;
      item.positionDeviation=Math.hypot(item.pose.x-item.planned.x,item.pose.y-item.planned.y);item.headingDeviation=((item.pose.yaw-item.planned.yaw+540)%360)-180;
      points.push(item);if(points.length>240)run.spatialSamples[rid]=points.filter(function(_,i){return i===0||i===points.length-1||i%2===0;});
      run.spatialSummary=run.spatialSummary||{};var summary=run.spatialSummary[rid]||(run.spatialSummary[rid]={distance:0,maxPositionDeviation:0,maxHeadingDeviation:0,maxSpeedDeviation:0});
      if(last)summary.distance+=Math.hypot(item.pose.x-last.pose.x,item.pose.y-last.pose.y);
      summary.maxPositionDeviation=Math.max(summary.maxPositionDeviation,item.positionDeviation);summary.maxHeadingDeviation=Math.max(summary.maxHeadingDeviation,Math.abs(item.headingDeviation));summary.maxSpeedDeviation=Math.max(summary.maxSpeedDeviation,Math.abs(item.actualSpeed-item.plannedSpeed));
      persist();return true;
    }
    function currentSpatialHtml(run,rid){
      var points=(run.spatialSamples||{})[rid]||[],last=points[points.length-1];if(!last||run.ended)return '';
      return '<div class="rm-current-spatial">'+kv([['实际位置',pointLabel(last.pose)],['编排位置',pointLabel(last.planned)],['实时速度',num(last.actualSpeed,2)+' m/s'],['编排速度',num(last.plannedSpeed,2)+' m/s'],['实际朝向',num(last.pose.yaw,1)+'°'],['编排朝向',num(last.planned.yaw,1)+'°']])+'</div>';
    }
    function spatialHistoryHtml(run,rid){
      var points=(run.spatialSamples||{})[rid]||[];if(!points.length)return '';
      var routes=Object.keys((run.plannedRoutes||{})[rid]||{}).map(function(k){return run.plannedRoutes[rid][k];}),all=points.map(function(p){return p.pose;}).concat.apply(points.map(function(p){return p.pose;}),routes),xs=all.map(function(p){return p.x;}),ys=all.map(function(p){return p.y;}),minX=Math.min.apply(null,xs),minY=Math.min.apply(null,ys),w=Math.max(.3,Math.max.apply(null,xs)-minX),h=Math.max(.3,Math.max.apply(null,ys)-minY);
      function project(p){return (6+(p.x-minX)/w*128).toFixed(2)+','+(6+(p.y-minY)/h*73).toFixed(2);}
      var paths=routes.map(function(route){return '<polyline class="rm-history-planned" points="'+route.map(project).join(' ')+'" />';}).join('')+'<polyline class="rm-history-actual" points="'+points.map(function(p){return project(p.pose);}).join(' ')+'" />';
      var summary=(run.spatialSummary||{})[rid]||{},key='spatial_'+rid.replace(/[^a-zA-Z0-9]/g,'_')+'_open';
      var rows=points.slice(-8).map(function(p){return [esc(clock(p.time)),num(p.actualSpeed,2)+' / '+num(p.plannedSpeed,2)+' m/s',num(p.pose.yaw,1)+' / '+num(p.planned.yaw,1)+'°',num(p.positionDeviation*100,1)+' cm',num(p.headingDeviation,1)+'°'];});
      return '<details class="rm-spatial-history" data-rm-details="'+key+'" '+(view[key]?'open':'')+'><summary>走位轨迹、速度与朝向记录 <small>模拟数据 · '+points.length+' 个采样点</small></summary><div class="rm-spatial-overview"><svg viewBox="0 0 140 85" role="img" aria-label="实际与编排轨迹对比">'+paths+'</svg><div>'+kv([['实际行驶距离',num(summary.distance,2)+' m'],['最大轨迹偏差',num(summary.maxPositionDeviation*100,1)+' cm'],['最大朝向差',num(summary.maxHeadingDeviation,1)+'°'],['最大速度差',num(summary.maxSpeedDeviation,2)+' m/s']])+'<small>实线：实际轨迹 · 虚线：编排轨迹</small></div></div>'+table(['采样时间','实时／编排速度','实际／编排朝向','轨迹偏差','朝向差'],rows)+'</details>';
    }
    function archiveDeviation(rid,sample){
      var run=findRobotRun(rid);if(!run)return false;
      run.deviationResults=run.deviationResults||[];
      if(run.deviationResults.some(function(x){return x.robotId===rid&&x.key===sample.key;}))return false;
      run.deviationResults.push(JSON.parse(JSON.stringify(Object.assign({},sample,{robotId:rid,runId:run.id}))));captureSpatial(rid,{time:sample.time,force:true,sample:!!sample.sample,kind:sample.key.indexOf('dance:')===0?'dance':'arrival',key:sample.key,pose:sample.pose,planned:sample.target,actualSpeed:0,plannedSpeed:0,frame:sample.frame});persist();return true;
    }
    function stopAfterUnit(rid){var run=findRobotRun(rid);if(!run)return;run.pausedAtBoundary=true;finish(rid,'已停止','任务暂停：当前最小执行单元已完成，后续任务不再执行。');}
    function executionPhase(runId,phase,phases,withRobots){
      var run=records.find(function(r){return r.id===runId;});if(!run)return;
      if (phases) run.fullFlowPhases = phases.slice();
      run.fullFlow=true;run.fullFlowPhase=phase;run.stage=run.fullFlowPhases&&run.fullFlowPhases.length<3?'组合执行':'全流程执行';run.hasNavigation=true;run.currentPhase=({enter:'进场任务流',performance:withRobots===false?'音乐与灯光':'舞蹈表演',exit:'退场任务流',stopping:'已终止'})[phase];
      run.phaseResults=run.phaseResults||{};run.phaseResults[phase]=run.phaseResults[phase]||{};
      if(phase!=='stopping')run.robotIds.forEach(function(id){run.resultByRobot[id]='运行中';});persist();
    }
    function initializePerformance(run,rid){
      if(!/舞蹈|表演/.test(run.currentPhase||run.stage))return;
      var snapshot=(run.robotSnapshots||{})[rid]||{},plan=(run.performancePlan||{})[rid]||snapshot.executionPlan||[];
      if(!plan.length&&run.kind==='舞蹈')plan=[{danceName:run.title,start:0,end:run.durationSeconds||null}];
      run.performanceSteps=run.performanceSteps||{};
      if(!run.performanceSteps[rid])run.performanceSteps[rid]=plan.map(function(n){var d=(env.dances||[]).find(function(x){return x.id===n.danceId;});return {type:n.type==='move'||/走位/.test(n.danceName||'')?'move':'dance',configuredSpeed:n.speed==null?null:n.speed,targetYaw:n.targetYaw==null?null:n.targetYaw,origin:n.origin||null,target:n.target||null,summary:n.danceName||(d&&d.name)||n.danceId||run.title,danceId:n.danceId||null,offsetStart:Number(n.start)||0,offsetEnd:n.end==null?Infinity:Number(n.end),status:'未开始',started:null,ended:null,peakTemp:null};});
      performanceTick(rid,0);
    }
    function pointLabel(p){if(!p)return '待采集';if(p.name)return p.name;return 'X '+num(p.x,2)+' / Y '+num(p.y,2)+' m'+(p.yaw==null?'':' · '+num(p.yaw,1)+'°');}
    function robotFlowStep(run,rid,flow,n,k,path){
      var labels={nav:'导航',speech:'语音',voice:'语音',action:'动作',wait:'等待',dance:'舞蹈',move:'队形走位',parallel:'并发组'},isParallel=n.type==='parallel',nav=(run.nav||[]).find(function(x){return x.rid===rid&&x.pathKey===(n.pathKey||flow.kind+':'+k);}),status=n.status||'待反馈';
      var end=n.ended,used=n.started?num(((end||run.ended||Date.now())-n.started)/1000,1)+' s':'—';
      var detailKey='flow_'+rid.replace(/[^a-zA-Z0-9]/g,'_')+'_'+path+'_open';
      var content=esc(n.summary||labels[n.type]||n.type),timing=clock(n.started)+' → '+clock(end);
      var details=kv([['开始时间',n.started?stamp(n.started):'待采集'],['结束时间',end?stamp(end):n.started?'尚未结束':'—'],['实际耗时',used],['结果说明',n.message||status]]);
      if(n.type==='speech'||n.type==='voice')details+=kv([['播报内容',n.content||n.summary||'未填写']]);
      if(n.type==='action')details+=kv([['动作名称',n.content||n.summary||'未填写']]);
      if(n.type==='wait')details+=kv([['设置时长',n.configuredSeconds==null?'待采集':n.configuredSeconds+' s']]);
      if(n.type==='dance')details+=kv([['执行期间最高温度',n.peakTemp==null?'待采集':num(n.peakTemp,1)+'℃'],['舞蹈实际位移',n.danceDistance==null?'待采集':num(n.danceDistance,2)+' m'],['摔倒情况',n.fallCount==null?'待采集':n.fallCount+' 次']]);
      if(n.type==='dance'||n.type==='move')details+=kv([['节目时间段',num(n.offsetStart,1)+'–'+num(n.offsetEnd,1)+' s'],['设置时长',Number.isFinite(n.offsetEnd)?num(n.offsetEnd-n.offsetStart,1)+' s':'待采集']]);
      if(n.type==='move')details+=kv([['起始点位',pointLabel(n.origin)],['目标点位',pointLabel(n.target)],['设置速度',n.configuredSpeed==null?'待采集':num(n.configuredSpeed,2)+' m/s'],['反馈cmd速度',n.cmdSpeed==null?'待采集':num(n.cmdSpeed,2)+' m/s'],['实际平均速度',n.averageSpeed==null?'待采集':num(n.averageSpeed,2)+' m/s'],['到达时速度',n.arrivalSpeed==null?'待采集':num(n.arrivalSpeed,2)+' m/s'],['实际行驶距离',n.distance==null?'待采集':num(n.distance,2)+' m'],['实际开始移动',n.moveStarted?stamp(n.moveStarted):'待采集'],['实际到达',n.arrival?stamp(n.arrival):'待采集'],['实际走位耗时',n.moveStarted&&n.arrival?num((n.arrival-n.moveStarted)/1000,1)+' s':'待采集']]);
      if(n.type==='nav'||n.type==='move'){
        var spatial=nav||n,target=spatial.target,pose=spatial.pose,targetYaw=spatial.targetYaw!=null?spatial.targetYaw:target&&target.yaw,actualYaw=spatial.actualYaw!=null?spatial.actualYaw:pose&&pose.yaw;
        var arrived=!!(spatial.arrival||n.status==='已到达');
        details+=kv([['目标朝向',targetYaw==null?'待采集':num(targetYaw,1)+'°'],['实际朝向',actualYaw==null?'待采集':num(actualYaw,1)+'°'],['到点朝向偏差',!arrived?'未到点，不计算':spatial.deltaYaw==null?'待采集':num(spatial.deltaYaw,1)+'°'],['到点位置偏差',!arrived?'未到点，不计算':spatial.deltaPos==null?'待采集':num(spatial.deltaPos,2)+' m']]);
        if(n.type==='nav')details+=kv([['目标位置',pointLabel(target)],['实际位置',pointLabel(pose)],['导航进度',nav?num(nav.progress,0)+'%':'待采集'],['开始移动时间',nav&&nav.start?stamp(nav.start):'待采集'],['到达／停止时间',nav&&(nav.arrival||nav.stopped)?stamp(nav.arrival||nav.stopped):'待确认'],['设置速度',nav&&nav.speed!=null?num(nav.speed,2)+' m/s':'待采集'],['反馈cmd速度',nav&&nav.cmdSpeed!=null?num(nav.cmdSpeed,2)+' m/s':'待采集'],['实际平均速度',nav&&nav.avgSpeed!=null?num(nav.avgSpeed,2)+' m/s':'待采集'],['实际行驶距离',nav&&nav.distance!=null?num(nav.distance,2)+' m':'待采集']]);
      }

      var archived=(run.deviationResults||[]).find(function(x){return x.robotId===rid&&x.key===(n.type==='nav'?(n.pathKey||flow.kind+':'+k):n.type+':'+k);});
      if(archived)details+='<h5 class="rm-deviation-title">执行后偏差 <small>'+(archived.sample?'模拟数据':'')+'</small></h5>'+kv([['记录时间',stamp(archived.time)],['目标位置',pointLabel(archived.target)],['实际位置',pointLabel(archived.pose)],['目标朝向',num(archived.target.yaw,1)+'°'],['实际朝向',num(archived.pose.yaw,1)+'°'],['到点位置偏差',num(archived.deltaPos*100,1)+' cm'],['到点朝向偏差',num(archived.deltaYaw,1)+'°']]);
      if(isParallel)details='<div class="rm-parallel-children">'+(n.children||[]).map(function(child,i){return robotFlowStep(run,rid,flow,child,k,path+'_'+i);}).join('')+'</div>'+details;
      var keyData=[],spatial=nav||n,done=!!(spatial.arrival||n.status==='已到达');
      if(n.type==='dance'){
        if(n.fallCount>0)keyData.push('摔倒 '+n.fallCount+' 次');
        if(n.danceDistance!=null)keyData.push('位移 '+num(n.danceDistance,2)+' m');
        if(archived&&archived.deltaPos!=null)keyData.push('终点偏差 '+num(archived.deltaPos*100,1)+' cm');
        if(n.peakTemp!=null)keyData.push('最高 '+num(n.peakTemp,1)+'℃');
        if(n.fallCount===0)keyData.push('摔倒 0 次');
      }
      if(n.type==='nav'||n.type==='move'){
        if(done){
          if(spatial.deltaPos!=null)keyData.push('位置偏差 '+num(spatial.deltaPos*100,1)+' cm');
          if(spatial.deltaYaw!=null)keyData.push('朝向偏差 '+num(spatial.deltaYaw,1)+'°');
        }else{
          if(nav&&nav.progress!=null)keyData.push('进度 '+num(nav.progress,0)+'%');
          var actualSpeed=n.type==='move'?n.cmdSpeed:spatial.cmdSpeed,plannedSpeed=n.type==='move'?n.configuredSpeed:spatial.speed;
          if(actualSpeed!=null)keyData.push('反馈 '+num(actualSpeed,2)+(plannedSpeed==null?'':' / 编排 '+num(plannedSpeed,2))+' m/s');
        }
        var plannedSeconds=n.type==='move'&&Number.isFinite(n.offsetEnd)&&Number.isFinite(n.offsetStart)?n.offsetEnd-n.offsetStart:n.configuredSeconds;
        if(plannedSeconds!=null)keyData.push('设定 '+num(plannedSeconds,1)+' s');
      }
      if(n.type==='wait'&&n.configuredSeconds!=null){
        keyData.push('设定 '+num(n.configuredSeconds,1)+' s');
        if(n.started&&n.ended){var delta=(n.ended-n.started)/1000-n.configuredSeconds;if(Math.abs(delta)>.05)keyData.push((delta>0?'超出 ':'提前 ')+num(Math.abs(delta),1)+' s');}
      }
      if(isParallel){var children=n.children||[],completed=children.filter(function(child){return child.status==='已完成'||child.status==='已到达';}).length;keyData.push('完成 '+completed+' / '+children.length+' 个模块');}
      if(/失败|中断|终止/.test(status)&&n.message)keyData.unshift(n.message.length>55?n.message.slice(0,55)+'…':n.message);
      keyData=keyData.slice(0,3);

      return '<details class="rm-flow-step '+(isParallel?'rm-parallel-group':'')+'" data-node-type="'+esc(n.type)+'" data-rm-details="'+detailKey+'" '+(view[detailKey]?'open':'')+'><summary aria-label="'+esc((labels[n.type]||n.type)+' '+(n.summary||'')+'，展开详情')+'"><span class="rm-process-content"><span class="rm-process-name">'+((n.summary||'')&&(n.summary!==labels[n.type])?'<small>'+esc(labels[n.type]||n.type)+'</small>':'')+content+'</span></span><span class="rm-process-state">'+tag(status,/已到达|已完成/.test(status)?'ok':tone(status))+'</span><span class="rm-process-duration">'+esc(used)+'</span><span class="rm-process-data">'+esc(keyData.join(' · ')||'—')+'<i aria-hidden="true">⌄</i></span></summary><div class="rm-step-detail">'+details+'</div></details>';

    }
    function taskNodesHtml(run){
      return (run.robotIds||[]).map(function(rid){
        var flow=(run.flowSteps||{})[rid],performance=(run.performanceSteps||{})[rid],m=(run.robotMetrics||{})[rid]||{},timing=(run.robotTiming||{})[rid]||{},state=run.resultByRobot[rid]||'待确认',steps=flow?flow.steps:performance;
        if(!flow)flow={kind:/退场/.test(run.stage)?'exit':'enter'};
        if(!steps){steps=(run.nav||[]).filter(function(n){return n.rid===rid;}).map(function(n){return {type:'nav',pathKey:n.pathKey,summary:'导航',status:n.arrival?'已到达':n.status,started:n.start,ended:n.arrival||n.stopped};});}
        var body=steps.length?'<div class="rm-flow-chain"><div class="rm-process-head"><span>执行内容</span><span>状态</span><span>耗时</span><span>关键数据</span></div>'+steps.map(function(n,k){return robotFlowStep(run,rid,flow,n,k,String(k));}).join('')+'</div>':'<div class="rm-inline-empty">尚未记录执行内容</div>';
        if(run.fullFlow){
          var phases=(run.flowPhases||{})[rid]||{},parts=[{label:'进场',kind:'enter',steps:phases.enter||[]},{label:'表演',kind:'performance',steps:performance||[]},{label:'退场',kind:'exit',steps:phases.exit||[]}];
          body=parts.filter(function(part){return part.steps.length||!run.ended;}).map(function(part){return '<h5 class="rm-flow-phase-title">'+part.label+'</h5>'+(part.steps.length?'<div class="rm-flow-chain"><div class="rm-process-head"><span>执行内容</span><span>状态</span><span>耗时</span><span>关键数据</span></div>'+part.steps.map(function(n,k){return robotFlowStep(run,rid,{kind:part.kind},n,k,part.kind+'_'+k);}).join('')+'</div>':'<div class="rm-inline-empty">尚未开始</div>');}).join('');
        }

        var seenErrors={};var errors=run.events.filter(function(e){if(e.rid!==rid||(e.level!=='错误'&&e.level!=='警告'))return false;var key=e.message;if(seenErrors[key])return false;seenErrors[key]=true;return true;});
        var incidents=errors.map(function(e){return '<div class="rm-task-error"><b>'+esc(clock(e.time))+' · '+esc(e.title)+'</b><p>'+esc(e.message)+'</p><small>'+esc(e.source+' · '+e.module+(e.code?' · '+e.code:''))+'</small>'+(e.suggestion?'<p>排查建议：'+esc(e.suggestion)+'</p>':'')+'</div>';}).join('');
        var danceRelevant=!!(performance&&performance.length)||(run.fullFlow&&run.performancePlan&&run.performancePlan[rid]&&run.performancePlan[rid].length);
        return '<section class="rm-robot-flow" data-flow-robot="'+esc(rid)+'"><header class="rm-section-head"><h4>'+esc(robotName(rid))+' <small>'+esc(rid)+'</small></h4>'+tag(state,tone(state))+'</header><dl class="rm-flow-metrics"><div><dt>开始时间</dt><dd>'+esc(clock(timing.started))+'</dd></div><div><dt>结束时间</dt><dd>'+esc(clock(timing.ended))+'</dd></div><div><dt>最高温度</dt><dd>'+esc(m.peakTemp==null?'待采集':num(m.peakTemp,1)+'℃')+'</dd></div>'+(danceRelevant?'<div><dt>舞蹈实际位移</dt><dd>'+esc(m.danceDistance==null?'待采集':num(m.danceDistance,2)+' m')+'</dd></div><div><dt>摔倒情况</dt><dd>'+esc(m.fallCount==null?'待采集':m.fallCount+' 次')+'</dd></div>':'')+'</dl>'+currentSpatialHtml(run,rid)+body+spatialHistoryHtml(run,rid)+(incidents?'<div class="rm-task-errors">'+incidents+'</div>':'')+'</section>';
      }).join('');
    }
    function diagnosticsHtml(run){
      var events=filteredEvents(run.events).filter(function(e){return e.level==='错误'||e.level==='警告'||['开始执行','已完成','建立执行批次','本次下发结束','确认下发','接收与校验','接收确认','展示执行结果','返回中断结果','执行完成','反馈序号（示例）'].indexOf(e.title)<0;});
      return '<details class="rm-diagnostics" data-rm-details="logOpen" '+(view.logOpen?'open':'')+'><summary>诊断记录</summary><div class="rm-toolbar">'+sourceFilter()+select('level',['全部级别','信息','警告','错误','调试'],view.level)+'<input class="rm-search" data-rm-search placeholder="搜索错误、模块或路径" value="'+esc(view.query)+'"><label><input type="checkbox" data-rm-debug '+((view.main==='历史执行记录'?view.historyDebug:subscription().debug)?'checked':'')+'>调试输出</label></div>'+eventsHtml(events,true)+'</details>';
    }
    function taskBody(run,history){
      if(!view.navRobot||run.robotIds.indexOf(view.navRobot)<0)view.navRobot=(view.robot!=='全部机器人'&&run.robotIds.indexOf(view.robot)>=0)?view.robot:run.robotIds[0];
      var elapsed=Math.max(0,((run.ended||Date.now())-(run.started||run.created))/1000);
      var errors=run.events.filter(function(e){return e.level==='错误'||e.level==='警告';});
      var batchErrors=errors.filter(function(e){return !e.rid;});
      var issueRows=batchErrors.map(function(e){return '<div class="rm-task-error"><div>'+tag(e.level,e.level==='错误'?'bad':'warn')+' <b>'+esc(e.title)+'</b><span>'+esc(e.rid||e.source)+' · '+clock(e.time)+'</span></div><p>'+esc(e.message)+'</p></div>';}).join('');
      return '<div class="rm-stats">'+(history?'':stat('当前环节',run.currentPhase||run.stage,true))+stat(history?'执行总用时':'本次已用时间',num(elapsed,1)+' s')+stat('参与机器人',run.robotIds.length+' 台')+stat(history?'异常记录':'任务异常',errors.length+' 条')+'</div><div class="rm-task-context">'+esc(run.map||'地图待确认')+' · '+esc(run.stage)+'</div><h4 class="rm-section-title">执行过程</h4>'+taskNodesHtml(run)+(batchErrors.length?'<section class="rm-task-errors"><h4>任务异常</h4>'+issueRows+'</section>':'')+'<details class="rm-diagnostics" data-rm-details="runInfoOpen" '+(view.runInfoOpen?'open':'')+'><summary>下发信息与关联编号</summary>'+kv([['执行批次',run.id],['下发时间',stamp(run.created)],['开始时间',run.started?stamp(run.started):'待确认'],['结束时间',run.ended?stamp(run.ended):'尚未结束'],['作品版本',run.version],['执行环节',run.stage],['地图／场地',run.map],['下发方式',run.mode]])+'</details>'+diagnosticsHtml(run);
    }
    function recordsHtml(){
      var history=view.main==='历史执行记录';
      var matches=records.filter(function(r){return (history?archived(r):activeTask(r))&&(view.scope==='all'||!view.ctx||r.ctx===view.ctx)&&(view.status==='全部结果'||r.status===view.status)&&(view.robot==='全部机器人'||r.robotIds.indexOf(view.robot)>=0);}).sort(function(a,b){return b.created-a.created;});
      var run=selectedRun();
      var justFinished=!history&&run&&archived(run)&&view.finishedId===run.id;
      if(!justFinished&&(!run||!matches.some(function(r){return r.id===run.id;}))){run=matches[0];view.runId=run?run.id:null;}
      var filters=select('scope',[['current','当前作品'],['all','全部作品']],view.scope)+(history?select('status',['全部结果','已完成','已停止','异常中断','已中断'],view.status):'');
      var list=matches.map(function(r){return '<button type="button" class="rm-run-item '+(r.id===view.runId?'on':'')+'" data-rm-run="'+esc(r.id)+'" title="'+esc(runLabel(r))+'"><div class="rm-run-first"><b>'+esc(runLabel(r))+'</b>'+tag(r.status,tone(r.status))+'</div>'+(view.scope==='all'?'<small class="rm-list-program">'+esc(r.title)+'</small>':'')+'<small>'+esc(clock(r.created))+' · '+r.robotIds.length+'台 · '+esc(r.mode)+'</small></button>';}).join('');
      var body;
      if(justFinished)body='<div class="rm-completion"><span>本次任务已结束</span><h3>'+esc(run.title)+'</h3>'+tag(run.status,tone(run.status))+''+button('archive-run','查看本次历史记录','primary')+'</div>';
      else if(run)body='<header class="rm-run-head"><div class="rm-title-line"><h3>'+esc(run.title)+'</h3>'+tag(run.status,tone(run.status))+button('export','导出本次记录')+'</div><div class="rm-meta">'+esc(runLabel(run))+' · '+esc(stamp(run.created))+' · '+esc(run.sample?'模拟数据':'原型下发演示')+'</div></header><div class="rm-scroll">'+taskBody(run,history)+'</div>';
      else body='<div class="rm-empty rm-current-empty"><h3>'+(history?'暂无历史执行记录':'当前没有正在执行的任务')+'</h3><p>'+(history?'任务结束后，在这里按次查看结果、耗时及异常。':'下发后可在这里实时查看任务流程、导航、定位和异常。')+'</p>'+(history?'':button('show-history','查看历史执行记录'))+'</div>';
      return '<aside class="rm-list"><div class="rm-list-heading">'+(history?'已结束的每一次下发':'正在执行的任务')+' <span>'+matches.length+'</span></div><div class="rm-filters">'+filters+'</div><div class="rm-run-list">'+(list||'<div class="rm-empty">'+(history?'暂无归档':'暂无当前任务')+'</div>')+'</div></aside><div class="rm-detail">'+body+'</div>';
    }

    function subscriptionHtml() {
      var sub=subscription(),run=selectedRun(),ids=robotScreen()?robots().map(function(r){return r.id;}):run?run.robotIds:[];
      var choices=function(name,values,current){return '<div class="rm-options '+(name==='robots'?'robots':'')+'">'+values.map(function(v){return '<label><input type="checkbox" name="'+name+'" value="'+esc(v)+'" '+(current.indexOf(v)>=0?'checked':'')+'>'+esc(v)+'</label>';}).join('')+'</div>';};
      return '<aside class="rm-subpanel"><div class="rm-sub-head"><h3>订阅设置</h3>'+button('close-sub','×')+'</div><div class="rm-sub-body"><div class="rm-info">范围：'+esc(robotScreen()?'机器人状态':run?run.title+' · '+runLabel(run):'暂无当前任务')+'</div><h4 class="rm-section-title">来源</h4>'+choices('sources',sources,sub.sources)+
        '<h4 class="rm-section-title">机器人</h4><label class="rm-sub-all"><input type="checkbox" data-rm-all-robots '+(!sub.robots.length||ids.every(function(id){return sub.robots.indexOf(id)>=0;})?'checked':'')+'>全部机器人</label>'+choices('robots',ids,sub.robots.length?sub.robots:ids)+'<div class="rm-sub-error" hidden>请选择机器人</div>'+'<h4 class="rm-section-title">订阅内容</h4>'+choices('topics',robotScreen()?['状态','异常']:['状态','过程','导航','异常'],sub.topics)+
        '<label><input type="checkbox" name="debug" '+(sub.debug?'checked':'')+'> 接收调试输出</label>'+'</div><div class="rm-sub-foot">'+button('close-sub','取消')+button('save-sub','保存订阅','primary')+'</div></aside>';
    }

    function render() {
      if (!mask || !view) return;
      mask.querySelectorAll('[data-rm-details]').forEach(function(el){view[el.dataset.rmDetails]=el.open;});
      view.main='历史执行记录';
      assignAttempts();
      var content=recordsHtml();
      mask.innerHTML='<section class="rm-panel" role="dialog" aria-modal="true" aria-label="运行记录"><header class="rm-head"><h2>运行记录</h2><small>模拟数据 · 原型展示</small><button class="rm-close" type="button" data-rm-action="close" aria-label="关闭运行记录">×</button></header><div class="rm-content rm-records">'+content+'</div></section>';
    }

    function close() { if(tick)clearInterval(tick);tick=null;if(mask){mask.remove();mask=null;}if(view&&view.previousFocus&&view.previousFocus.isConnected)view.previousFocus.focus();view=null; }
    function open(ctx) {
      close();
      var scope=ctx.scope||env.scope();
      var ids=(ctx.robots?ctx.robots():robots()).map(function(r){return r.id;});
      if(scope.ctx)seed(scope.ctx,scope.title,scope.hasNavigation,ids,scope.kind);
      seed('demo:mapped-program','三机器人场景联测（含导航示例）',true,robots().filter(function(r){return r.online;}).slice(0,3).map(function(r){return r.id;}),'节目');
      view={main:'历史执行记录',liveTab:ctx.daily?'机器人状态':'当前任务',health:'全部状态',ctx:scope.ctx||'',scope:scope.ctx?'current':'all',status:'全部结果',runId:null,source:'全部来源',robot:ctx.robotId||'全部机器人',navRobot:ctx.robotId||'',level:'全部级别',query:'',subOpen:false,logOpen:false,sourceOpen:false,dailyLogOpen:false,historyDebug:false,expandedRobot:null,subscriptions:subscriptionStore,updated:Date.now(),previousFocus:document.activeElement};
      var current=(ctx.runId&&records.find(function(r){return r.id===ctx.runId&&archived(r);}))||records.find(function(r){return archived(r)&&(!scope.ctx||r.ctx===scope.ctx);});
      view.runId=current?current.id:null;
      mask=document.createElement('div');mask.className='rm-mask';mask.id='runtimeMonitorMask';document.body.append(mask);
      mask.addEventListener('click',click);mask.addEventListener('change',change);mask.addEventListener('input',input);mask.addEventListener('toggle',function(e){if(e.target.dataset.rmDetails)view[e.target.dataset.rmDetails]=e.target.open;},true);
      mask.addEventListener('keydown',function(e){if(e.key==='Escape'){e.stopPropagation();if(view.subOpen){view.subOpen=false;render();}else close();}if(e.key==='Tab'){var nodes=Array.from(mask.querySelectorAll('button:not([disabled]),select,input')).filter(function(el){return el.getClientRects().length;});var first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
      render();mask.querySelector('.rm-close').focus();if(ctx.tab==='异常'){var target=mask.querySelector('.rm-task-errors');if(target)target.scrollIntoView({block:'nearest'});}
    }
    function click(e) {
      if(e.target===mask){close();return;}
      var el=e.target.closest('[data-rm-action],[data-rm-main],[data-rm-live],[data-rm-robot],[data-rm-nav-robot],[data-rm-run]');if(!el)return;
      if(el.dataset.rmMain){view.main=el.dataset.rmMain;view.runId=null;view.finishedId=null;view.status='全部结果';view.robot='全部机器人';view.source='全部来源';view.subOpen=false;render();return;}
      if(el.dataset.rmLive){view.liveTab=el.dataset.rmLive;view.robot='全部机器人';view.runId=null;view.finishedId=null;render();return;}
      if(el.dataset.rmRobot){view.expandedRobot=view.expandedRobot===el.dataset.rmRobot?null:el.dataset.rmRobot;render();return;}
      if(el.dataset.rmNavRobot){view.navRobot=el.dataset.rmNavRobot;render();return;}
      if(el.dataset.rmRun){view.runId=el.dataset.rmRun;view.finishedId=null;view.robot='全部机器人';view.navRobot='';view.subOpen=false;render();return;}
      var action=el.dataset.rmAction;
      if(action==='close'){close();return;}
      if(action==='archive-run'){view.main='历史执行记录';view.finishedId=null;view.status='全部结果';}
      if(action==='show-history'){view.main='历史执行记录';view.runId=null;view.status='全部结果';}
      if(action==='sub')view.subOpen=true;
      if(action==='close-sub')view.subOpen=false;
      if(action==='receive'){var sub=subscription();sub.receiving=!sub.receiving;if(sub.receiving)view.updated=Date.now();}
      if(action==='disconnect'){subscription().connected=!subscription().connected;}
      if(action==='save-sub'){
        var panel=mask.querySelector('.rm-subpanel'),sub=subscription();
        var robotBoxes=Array.from(panel.querySelectorAll('input[name="robots"]'));if(robotBoxes.length&&!robotBoxes.some(function(x){return x.checked;})){panel.querySelector('.rm-sub-error').hidden=false;return;}
        ['sources','robots','topics'].forEach(function(key){sub[key]=Array.from(panel.querySelectorAll('input[name="'+key+'"]:checked')).map(function(x){return x.value;});});
        sub.debug=panel.querySelector('input[name="debug"]').checked;view.subOpen=false;
      }
      if(action==='export'){
        var run=selectedRun();if(!run)return;
        var url=URL.createObjectURL(new Blob([JSON.stringify({dataMode:'prototype-simulation',execution:run,sourceAvailability:sourceNotes},null,2)],{type:'application/json'}));
        var a=document.createElement('a');a.href=url;a.download=run.id+'.json';a.click();setTimeout(function(){URL.revokeObjectURL(url);},1000);
      }
      render();
    }
    function change(e){
      if(e.target.hasAttribute('data-rm-all-robots')||e.target.name==='robots'){
        var panel=mask.querySelector('.rm-subpanel');if(panel){var boxes=Array.from(panel.querySelectorAll('input[name="robots"]')),all=panel.querySelector('[data-rm-all-robots]');
          if(e.target===all)boxes.forEach(function(x){x.checked=all.checked;});
          all.checked=boxes.length>0&&boxes.every(function(x){return x.checked;});all.indeterminate=boxes.some(function(x){return x.checked;})&&!all.checked;panel.querySelector('.rm-sub-error').hidden=true;
        }return;
      }
if(e.target.dataset.rmFilter){view[e.target.dataset.rmFilter]=e.target.value;if(e.target.dataset.rmFilter==='scope'||e.target.dataset.rmFilter==='status')view.runId=null;render();}if(e.target.hasAttribute('data-rm-debug')){if(view.main==='历史执行记录')view.historyDebug=e.target.checked;else subscription().debug=e.target.checked;render();}}
    function input(e){if(e.target.hasAttribute('data-rm-search')){var caret=e.target.selectionStart;view.query=e.target.value;render();var el=mask.querySelector('[data-rm-search]');el.focus();el.setSelectionRange(caret,caret);}}
    function begin(spec) {
      var ids=spec.robots.map(function(r){return typeof r==='string'?r:r.id;});
      var run={id:'RUN-'+stamp(Date.now()).slice(0,10).replace(/-/g,'')+'-'+Date.now().toString(36).toUpperCase()+'-'+(++sequence),ctx:spec.ctx,title:spec.title,kind:spec.kind||'节目',stage:spec.stage||'舞蹈表演',created:Date.now(),started:null,ended:null,status:'运行中',sample:false,mode:spec.mode||'单机下发',version:spec.version||'当前确认版本（原型）',robotIds:ids,resultByRobot:{},events:[],nav:[],robotTiming:{},robotMetrics:{},hasNavigation:!!spec.hasNavigation,performancePlan:spec.performancePlan||{},durationSeconds:spec.durationSeconds||null,music:spec.music||'按当前下发配置',map:spec.hasNavigation?'当前绑定地图（原型）':'本次不涉及导航',summary:'原型内实际点击生成的演示记录；未接入的反馈显示待采集。'};
      run.attempt=records.filter(function(r){return r.ctx===run.ctx;}).reduce(function(max,r){return Math.max(max,r.attempt||0);},0)+1;ids.forEach(function(id){robotRuns[id]=run.id;run.resultByRobot[id]='运行中';});
      event(run,'前端','App·下发操作','确认下发','提交本次'+ids.length+'台机器人的执行请求。');
      event(run,'后端','任务调度','建立执行批次','本次原型演示独立分配执行ID，接口关联仍待补齐。');
      records.unshift(run);persist();if(view){view.updated=Date.now();if(view.main==='实时监测'&&view.liveTab==='当前任务'&&view.ctx===run.ctx)view.runId=run.id;render();}return run.id;
    }
    function findRobotRun(rid){return records.find(function(r){return r.id===robotRuns[rid];});}
    function accept(rid){var run=findRobotRun(rid);if(!run)return;if(!run.started)run.started=Date.now();var r=robot(rid);run.robotSnapshots=run.robotSnapshots||{};if(r)run.robotSnapshots[rid]=JSON.parse(JSON.stringify({id:r.id,name:r.name,model:r.model,executionPlan:r.executionPlan||[]}));run.robotTiming=run.robotTiming||{};run.robotTiming[rid]=run.robotTiming[rid]||{started:Date.now(),ended:null};sampleExecutionHealth(rid);initializePerformance(run,rid);event(run,'机器人','任务执行','开始执行','原型执行已启动；不是实际ROS回执。','信息',rid);persist();}
    function finish(rid,result,message){
      var run=findRobotRun(rid);if(!run)return;
      if(run.fullFlow&&result==='已完成'){
        run.phaseResults=run.phaseResults||{};run.phaseResults[run.fullFlowPhase]=run.phaseResults[run.fullFlowPhase]||{};run.phaseResults[run.fullFlowPhase][rid]='已完成';
        var phases = run.fullFlowPhases || ['enter','performance','exit'];
        var phaseIndex = phases.indexOf(run.fullFlowPhase);
        if (phaseIndex >= 0 && phaseIndex < phases.length - 1) {
          sampleExecutionHealth(rid);if(run.fullFlowPhase==='performance')((run.performanceSteps||{})[rid]||[]).forEach(function(n){if(n.status==='执行中'){n.ended=Date.now();n.status='已完成';}});
          run.resultByRobot[rid]='阶段已完成';persist();return;
        }
      }
      sampleExecutionHealth(rid);run.robotTiming=run.robotTiming||{};run.robotTiming[rid]=run.robotTiming[rid]||{started:null};run.robotTiming[rid].ended=Date.now();
      ((run.performanceSteps||{})[rid]||[]).forEach(function(n){if(n.status==='执行中'){n.ended=Date.now();n.status=result==='已完成'?'已完成':'已终止';}else if(n.status==='未开始')n.status='已取消';});
      run.resultByRobot[rid]=result;
      if(result!=='已完成')run.nav.filter(function(n){return n.rid===rid&&!n.arrival&&!n.stopped;}).forEach(function(nav){nav.stopped=Date.now();nav.status='已中断';nav.resultMessage='原型任务流终止；ROS取消语义待补齐。';});
      event(run,'机器人','任务执行',result,message||'本次机器人执行结束。',result==='已完成'?'信息':'警告',rid);
      delete robotRuns[rid];
      if(run.robotIds.every(function(id){return run.resultByRobot[id]!=='运行中'&&run.resultByRobot[id]!=='已暂停';})){
        run.status=run.robotIds.every(function(id){return run.resultByRobot[id]==='已完成';})?'已完成':run.pausedAtBoundary&&run.robotIds.every(function(id){return /已完成|已停止/.test(run.resultByRobot[id]);})?'已停止':'已中断';run.ended=Date.now();event(run,'后端','执行汇总','本次下发结束',run.status);
      }
      if(view&&view.runId===run.id&&archived(run))view.finishedId=run.id;
      persist();if(view&&subscription().receiving&&subscription().connected&&!view.subOpen)render();
    }
    function setPause(rids,paused){rids.forEach(function(id){var run=findRobotRun(id);if(run){run.status=paused?'已暂停':'运行中';run.resultByRobot[id]=paused?'已暂停':'运行中';event(run,'前端','任务控制',paused?'任务暂停':'继续任务',paused?'在下一段走位或舞蹈开始前暂停。':'从暂停位置继续本次任务。','信息',id);}});persist();}
    function recordError(e){var run=e.rid?findRobotRun(e.rid):null;if(run&&(/摔倒|跌倒/.test(e.type||'')||e.code==='S-410'))telemetry(e.rid,{fallen:true});var source=sources.indexOf(e.src)>=0?e.src:(e.rid?'机器人':'前端'),module=e.module||(/IMU|姿态/.test(e.type||'')?'姿态估计':/摔倒|跌倒/.test(e.type||'')?'运动控制':/导航/.test(e.type||'')?'导航':'任务执行'),item=event(run,source,module,e.type||'执行异常',e.msg||e.message||'未提供说明','错误',e.rid,e.code||'');item.code=e.code||'';item.suggestion=e.suggestion||'';item.cause=e.cause||'';persist();}
    function navFeedback(rid,progress,pathKey,startedAt){
      var run=findRobotRun(rid);if(!run)return;
      var nav=run.nav.find(function(n){return n.rid===rid&&n.pathKey===pathKey;});
      if(!nav){nav={rid:rid,pathKey:pathKey,pathId:'LOCAL-PATH-'+run.id+'-'+rid+'-'+(pathKey||'nav'),progress:0,status:'执行中',start:startedAt||Date.now(),arrival:null,stopped:null,target:null,pose:null,frame:'待现场核对',plannedDistance:null,distance:null,speed:null,avgSpeed:null,deltaPos:null,deltaYaw:null,fatalCode:'—',resultMessage:'等待导航结果（原型只演示流程计时）',exception:'',sample:false};run.nav.push(nav);event(run,'机器人','导航','开始移动（原型）','仅记录原型任务流时间，真实导航字段待接入。','信息',rid,'/pcaf/navigation_feedback');}
      nav.progress=Math.max(0,Math.min(100,Math.round(progress*100)));nav.updatedAt=Date.now();
      if(nav.progress>=100&&!nav.arrival&&nav.status==='执行中'){nav.status='等待到达确认';nav.resultMessage='进度已达100%，等待独立导航结果。';event(run,'机器人','导航','等待到达确认','导航进度100%不直接判成功，等待结果确认。','信息',rid,'/pcaf/navigation_feedback');}
      persist();
    }
    function navResult(rid,pathKey,result){
      var run=findRobotRun(rid);if(!run)return;
      var nav=run.nav.find(function(n){return n.rid===rid&&n.pathKey===pathKey;});if(!nav)return;
      if(result.status==='success'){nav.arrival=Date.now();nav.status='成功';nav.progress=100;}
      else{nav.stopped=Date.now();nav.status=result.status==='canceled'?'已取消':'失败';}
      ['target','pose','deltaPos','deltaYaw','frame','distance','speed','avgSpeed','cmdSpeed'].forEach(function(key){if(result[key]!=null)nav[key]=result[key];});
      nav.resultMessage=result.message||'未返回详细说明';nav.fatalCode=result.code||'—';nav.exception=result.exception_message||'';
      event(run,'机器人','导航',result.status==='success'?'到达确认':nav.status,nav.resultMessage+(nav.exception?'；'+nav.exception:''),result.status==='success'?'信息':'错误',rid,'/pcaf/navigation_result');persist();
    }
    return {open:open,close:close,begin:begin,accept:accept,finish:finish,pause:setPause,error:recordError,navigation:navFeedback,navigationResult:navResult,telemetry:telemetry,movementFeedback:movementFeedback,executionPhase:executionPhase,archiveDeviation:archiveDeviation,captureSpatial:captureSpatial,stopAfterUnit:stopAfterUnit,performanceTick:performanceTick,flowSnapshot:flowSnapshot,records:function(){return records;}};
  };
})();
