import {esc,icon,button,titleOf,projectMark,logo} from './ui.js';
import {money,compact,progress} from './insights.js';
import {duration,activeSeconds,timeStats} from './time.js';
import {weeklyFocus,planningGroups} from './focus.js';

const amount=n=>Math.round(n).toLocaleString();
const count=n=>n==null?'—':n===0?'0':compact(n);
const unknown='Unknown';
const fields=['tokens','estimated','output','priced','usd','edits','logged','editLogs'];
function totals() {
  return {...Object.fromEntries(fields.map(k=>[k,0])),sessions:0,spans:[],timedEdits:0};
}
function add(row,part) {
  for (const key of fields) row[key]+=part[key]||0;
  for (const span of part.spans||[]) row.spans.push(span);
  row.timedEdits+=part.timedEdits||0;
}
// Keep each thread counter as the upper bound. Only assign costs and output from actual log records.
function allocations(s) {
  const a=s.accounting;
  const tokens=s.tokens||a?.total||0;
  const parts=new Map();
  function put(name,row) {
    if (!parts.has(name)) parts.set(name,totals());
    add(parts.get(name),row);
  }
  const factor=a?.total?Math.min(1,tokens/a.total):1;
  let assigned=0;
  for (const m of a?.models||[]) {
    if (!m.total && !m.edits && !m.active?.length) continue;
    const total=Math.min(tokens-assigned,m.total*factor);
    const scale=m.total?total/m.total:0;
    put(m.name,{tokens:total,output:m.output*scale,priced:m.priced*scale,usd:m.usd*scale,edits:m.edits,logged:+!!m.total,editLogs:1,
      spans:m.active,timedEdits:m.active?.length?m.edits:0});
    assigned+=total;
  }
  if (!parts.size || tokens-assigned>0.5) {
    const name=!parts.size && s.model || unknown;
    const left=tokens-assigned;
    const partial=!parts.size && a?.total;
    put(name,{tokens:left,estimated:name!==unknown?left:0,logged:+!!partial,editLogs:+!!a?.models,
      output:partial?a.output*factor:0,priced:partial?a.priced*factor:0,usd:partial?a.usd*factor:0});
  }
  return parts;
}

export function analyzeAI(projects) {
  const models=new Map(),work=[],total=totals();
  let named=0,done=0,indexing=0,usageSessions=0,editSessions=0;
  for (const p of projects) {
    const record={...totals(),p,models:new Set(),done:progress(p).done};
    done+=record.done;
    for (const s of p.sessions) {
      if (s.tool==='Terminal') continue;
      record.sessions++;
      if (s.accounting?.total) usageSessions++;
      if (s.accounting?.models) editSessions++;
      indexing+=Number(!!s.indexing);
      const parts=allocations(s);
      if ([...parts.keys()].some(n=>n!==unknown)) named++;
      for (const [name,part] of parts) {
        if (!models.has(name)) models.set(name,{...totals(),name,tool:s.tool,work:new Map()});
        const model=models.get(name);
        if (!model.work.has(p.id)) model.work.set(p.id,{...totals(),p});
        const project=model.work.get(p.id);
        model.sessions++;
        project.sessions++;
        add(project,part);
        add(model,part);
        add(record,part);
        if (name!==unknown) record.models.add(name);
      }
    }
    record.seconds=timeStats([p]).seconds;
    if (record.sessions || record.done || record.seconds) work.push(record);
    add(total,record);
    total.sessions+=record.sessions;
  }
  const rows=[...models.values()].sort((a,b)=>b.tokens-a.tokens);
  for (const r of [...rows,...work]) {
    const seconds=activeSeconds(r.spans);
    r.seconds??=seconds;
    r.rate=seconds?r.timedEdits*3600/seconds:null;
  }
  return {total,named,done,indexing,usageSessions,editSessions,models:rows,work,count:models.size-Number(models.has(unknown))};
}

export function modelSummary(p) {
  const a=analyzeAI([p]);
  const t=timeStats([p]);
  const time=t.seconds?`<dt>Est. active time</dt><dd>${esc(duration(t.seconds))}</dd>`:'';
  if (!a.total.sessions) return time;
  const names=[...new Set([...a.models.map(m=>m.name),...p.sessions.map(s=>s.model)])]
    .filter(name=>name && name!==unknown).map(esc);
  return `${time}${t.editsPerHour!=null?`<dt>Edits / AI hr</dt><dd>${t.editsPerHour.toFixed(1)}</dd>`:''}<dt>Models used</dt><dd>${names.join(' · ')||'Not reported'}</dd>
    ${a.total.logged?`<dt>Output tokens</dt><dd>${amount(a.total.output)}</dd>`:''}
    ${a.total.editLogs?`<dt>Recorded edits</dt><dd>${amount(a.total.edits)}</dd>`:''}`;
}

const labels={sessions:'Sessions',tokens:'Tokens',output:'Output',edits:'Edits',usd:'API equiv.',done:'Done',seconds:'Active'};
const formats={seconds:r=>esc(duration(r.seconds)),sessions:r=>amount(r.sessions),tokens:r=>count(r.tokens||null),output:r=>count(r.logged?r.output:null),
  edits:r=>r.editLogs?amount(r.edits):'—',usd:r=>r.priced?money(r.usd,'USD'):'—',done:r=>r.p.milestones?.length?r.done+'/'+r.p.milestones.length:'—'};
function comparison(rows,byModel,sort) {
  const columns=['sessions','seconds','tokens','output','edits',byModel?'usd':'done'];
  const peak=Math.max(1,...rows.map(r=>r.tokens));
  rows.sort((a,b)=>b[sort]-a[sort]||b.tokens-a.tokens||b.sessions-a.sessions);
  return `<div class="analysis-row analysis-head"><b>${byModel?'Model':'Project'}</b>
    ${columns.map(k=>button('analysis-sort',labels[k],sort===k?'ArrowDown':'','',k)).join('')}</div>
    ${rows.map(r=>{
      const name=byModel?r.name:titleOf(r.p);
      const extra=byModel?(r.estimated?count(r.estimated)+' estimated from session model':r.name===unknown?'No model ID':'Logged usage'):
        [...r.models].join(' · ')||'Model unavailable';
      return `<button class="analysis-row" data-action="${byModel?'analysis-model':'details'}" data-value="${esc(byModel?r.name:r.p.id)}">
        <span class="analysis-name">${byModel?(r.name===unknown?icon('CircleHelp',19):logo(r.tool,20)):projectMark(r.p,true)}
        <span><b>${esc(name)}</b><small title="${esc(extra)}">${esc(extra)}</small></span></span>
        ${columns.map(k=>`<span data-label="${labels[k]}" title="${formats[k](r)==='—'?'Unavailable':k==='seconds'?amount(r.seconds)+' active seconds':k==='usd'?'Standard USD API equivalent':amount(r[k])+' '+labels[k].toLowerCase()}">${formats[k](r)}
          ${k==='edits'&&r.rate!=null?`<small>${r.rate.toFixed(1)}/hr</small>`:''}
          ${k==='tokens'?`<i style="width:${r.tokens/peak*100}%"></i>`:''}</span>`).join('')}
        ${icon('ChevronRight',15)}</button>`;
    }).join('')||'<p class="no-items">No AI sessions or completed milestones in this view.</p>'}`;
}
export function modelProjects(row) {
  const work=[...row.work.values()].sort((a,b)=>b.tokens-a.tokens);
  return `<p>${amount(row.tokens)} tokens across ${row.sessions} sessions. ${row.estimated?amount(row.estimated)+' tokens were assigned from session model labels.':''}</p>
    ${work.map(r=>`<button class="model-project" data-action="details" data-value="${r.p.id}">${projectMark(r.p,true)}
      <span><b>${esc(titleOf(r.p))}</b><small>${formats.tokens(r)} tokens · ${formats.output(r)} output · ${formats.edits(r)} edits</small></span>
      ${icon('ChevronRight',15)}</button>`).join('')}`;
}

function weeklySummary(projects,data,t) {
  const w=weeklyFocus(projects,data.goal,data.revenue);
  const rows=projects.filter(p=>w.shares.has(p.id)).sort((a,b)=>w.shares.get(b.id)-w.shares.get(a.id));
  const elapsed=n=>n?esc(duration(n)):'0m';
  const change=w.points==null?'No earlier comparison yet':w.points===0?'Same share as last week':
    (w.points>0?'Up ':'Down ')+Math.abs(w.points)+' percentage point'+(Math.abs(w.points)===1?'':'s')+' from '+w.previous.pct+'% last week';
  const pace=t.editsPerHour?Math.round(3600/t.editsPerHour):null;
  const perEdit=pace&&[Math.floor(pace/60)?Math.floor(pace/60)+'m':'',pace%60?pace%60+'s':''].filter(Boolean).join(' ');
  return `<div class="weekly-summary">
    <div><small>Time on goal-linked projects · Last 7 days</small>
    ${w.pct==null?`<b>${w.seconds?'No linked priorities in view':'No timed activity yet'}</b>`:`
      <div class="focus-figure"><strong>${w.pct}%</strong><span>${elapsed(w.focused)} of ${elapsed(w.seconds)}</span></div>
      <progress aria-label="Time on goal-linked projects" max="100" value="${w.pct}"></progress>
      <small>${change}</small>`}</div>
    <div><small>Where the time went</small>${rows.slice(0,3).map(p=>
      `<button class="focus-project" data-action="details" data-value="${p.id}">
        <i class="${w.priority.has(p.id)?'on-goal':''}"></i><span>${esc(titleOf(p))}</span>
        <b>${elapsed(w.shares.get(p.id))}</b></button>`).join('')||'<small>No projects timed yet</small>'}</div>
    <div><small>Average AI pace · All history</small>
      <b>${perEdit?'One edit every '+perEdit:'No edit rate available'}</b>
      <small>Based on ${t.timed} timed AI sessions. Edit frequency alone can’t measure quality.</small></div>
  </div>
  <details class="time-details" data-fold="time"><summary>${icon('ChevronDown',14)}Time breakdown and hourly rates</summary>
    <small>Goal links include your current focus, ARR milestones, planned offers and shared income. Overlapping time is shared equally between active projects. Agent activity can continue while you’re away.</small>
    ${rows.map(p=>`<button class="focus-project" data-action="details" data-value="${p.id}">
      <i class="${w.priority.has(p.id)?'on-goal':''}"></i><span>${esc(titleOf(p))}</span><small>${w.priority.has(p.id)?'Linked':'Other'}</small><b>${elapsed(w.shares.get(p.id))}</b></button>`).join('')}
    <div class="time-stats">${[['All active time',duration(t.seconds)],['Last 7 days',duration(w.seconds)],['Edits / AI hr',t.editsPerHour?.toFixed(1)],['Output / AI hr',count(t.outputPerHour)],['API equiv. / AI hr',money(t.usdPerHour,'USD')]].map(([name,value])=>
        `<div><small>${name}</small><b>${esc(value??'—')}</b></div>`).join('')}</div>
    <small>Rates use all timed AI activity. Active time includes foreground commands${t.cli?' ('+esc(duration(t.cli))+')':''}.</small>
  </details>`;
}

export function analysisView(projects,devices,filter,tab,sort,data={}) {
  const a=analyzeAI(projects);
  const lead=a.models.filter(m=>m.name!==unknown && m.output).sort((x,y)=>y.output-x.output)[0];
  const groups=planningGroups(data.visible||projects,data);
  const opportunity=a.work.filter(r=>r.edits && !groups.get(r.p.id).items.some(p=>p.milestones.length)).sort((x,y)=>y.edits-x.edits)[0];
  const cards=[['Models used','Cpu','blue',a.count||'—',a.named+' of '+a.total.sessions+' AI sessions identified'],
    ['Output tokens','MessageSquare','coral',formats.output(a.total),a.usageSessions+' sessions with usage logs'],
    ['Recorded edits','FileCode2','teal',formats.edits(a.total),a.editSessions+' sessions checked for edits'],
    ['Milestones done','Flag','amber',a.done,'Across '+projects.filter(p=>progress(p).done).length+' projects']];
  const old=devices.filter(d=>d.id!=='local'&&d.scanned&&!d.timeReports&&(!filter||filter===d.id));
  const t=timeStats(projects);
  const byModel=tab==='models';
  return `<div class="metrics value-metrics analysis-metrics">${cards.map(([title,glyph,color,value,info])=>
    `<div class="metric ${color}"><span class="metric-title"><span class="metric-icon">${icon(glyph,18)}</span>${title}</span><strong>${value}</strong><small>${info}</small></div>`).join('')}</div>
    <section class="time-report panel">
      <div class="split"><h3>${icon('Clock3',17)}Time & efficiency</h3>${button('analysis-help','How it works','CircleHelp','link')}</div>
      ${weeklySummary(projects,data,t)}
    </section>
    ${lead||opportunity?`<div class="analysis-findings panel">
      ${lead?`<div>${logo(lead.tool,20)}<p><b>${esc(lead.name)}</b> produced ${count(lead.output)} output tokens, ${Math.round(lead.output/a.total.output*100)}% of recorded output.</p></div>`:''}
      ${opportunity?`<div>${icon('Flag',18)}<p><b>${esc(titleOf(opportunity.p))}</b> has ${amount(opportunity.edits)} recorded edits and no milestones.</p>${button('step','Add milestone','Plus','link',opportunity.p.id)}</div>`:''}</div>`:''}
    <section class="panel analysis-panel">
      <div class="toolbar"><div class="plan-tabs">${[['models','By model'],['work','By project']].map(([key,name])=>
        button('analysis-tab',name,'',tab===key?'selected':'',key)).join('')}</div>
        <div class="controls">
        <button class="btn select-btn" data-action="device-menu">${icon('Laptop',16)}<span>${esc(devices.find(d=>d.id===filter)?.name||'All devices')}</span>${icon('ChevronDown',14)}</button></div></div>
      <div class="coverage">Available history · ${count(a.total.tokens)} tokens · ${count(a.total.estimated)} assigned to models by estimate · API equivalents cover priced tokens only${a.indexing?' · Indexing '+a.indexing+' sessions…':''}
      ${old.map(d=>`<div class="agent-update">${icon('Laptop',15)}<span>Update ${esc(d.name)} for activity time${d.modelReports?'':', model details and Git matching'}.</span>${button('paired','Get companion','Download','link',d.id)}</div>`).join('')}</div>
      ${comparison(byModel?a.models:a.work,byModel,sort)}
    </section>`;
}
