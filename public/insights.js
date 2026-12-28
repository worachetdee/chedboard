import {phoneView,esc,icon,button,ib,titleOf,projectMark,taskOf,currentWork,liveWork,sessionStatus,timestamp,deviceLabel,badge,logo,sourceSummary,projectSource,modelLabel} from './ui.js';
import {duration} from './time.js';
import {planningGroups,groupPriorities,weeklyFocus,rankedTime} from './focus.js';

export function progress(p) {
  const steps=p.milestones||[];
  const total=steps.length,done=steps.filter(m=>m.status==='done').length;
  return {total,done,percent:total ? Math.round(100*done/total) : null};
}
export function meter(p,compact=false) {
  const {total,done,percent}=progress(p);
  if (!total) return '';
  return `<div class="meter ${compact?'compact':''} ${done===total?'finished':''}" title="${done} of ${total} milestones complete">
    <progress value="${done}" max="${total}" aria-label="Milestones completed"></progress>
    <span>${compact?'':done+' of '+total+' · '}${percent}%</span></div>`;
}

export function usage(p) {
  const ai=p.sessions.filter(s=>s.tool!=='Terminal');
  const known=ai.filter(s=>Number.isSafeInteger(s.tokens)&&s.tokens>0);
  const totals={cached:0,priced:0,usd:0,classified:0};
  for (const s of known) {
    const a=s.accounting;
    if (!a?.total) continue;
    const factor=Math.min(1,s.tokens/a.total);
    totals.classified+=Math.min(a.total,s.tokens);
    for (const k of ['priced','usd','cached']) totals[k]+=a[k]*factor;
  }
  return {...totals,tokens:known.reduce((sum,s)=>sum+s.tokens,0),covered:known.length,all:ai.length,pending:ai.filter(s=>s.indexing).length};
}
export const compact=n=>n?new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n):'—';
export const money=(n,currency)=>n==null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency,maximumFractionDigits:2,minimumFractionDigits:Math.round(n*100)%100?2:0}).format(n);
export function calculate(e,tokens) {
  if (!e) return null;
  const expected=e.income*e.likelihood/100;
  const labor=e.hours*e.rate;
  const ai=e.tokenRate==null?null:((e.includeHistory===false?0:tokens/1e6)+e.futureTokens)*e.tokenRate;
  const cost=labor+e.expenses+(ai??0);
  const net=expected-cost;
  return {expected,labor,ai,cost,net,hourly:e.hours>0?net/e.hours:null};
}

function dateNumber(date) {
  return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
}
export const remaining=(due,now=new Date())=>due ? Date.parse(due)/86400000-dateNumber(now) : Infinity;
const dateText=due=>new Date(due+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',...(new Date().getFullYear()!==Number(due.slice(0,4))?{year:'numeric'}:{})});
export function dueText(due) {
  const days=remaining(due);
  if (!due) return '';
  return days<0?(-days)+'d overdue':days===0?'Due today':days===1?'Due tomorrow':'Due '+dateText(due);
}
const effortName={small:'Small',medium:'Medium',large:'Large'};
const stop=new Set('a an and are as at be by can do finish for from get goal have i in is it launch make me more my new of on or our project projects release ship the this to want we with work'.split(' '));
const segmenter=new Intl.Segmenter(undefined,{granularity:'word'});
function terms(text) {
  const words=[...segmenter.segment(text.toLowerCase().replace(/[_-]/g,' '))];
  return new Set(words.filter(w=>w.isWordLike && !stop.has(w.segment)&&w.segment.length>1).map(w=>w.segment));
}
export function analyze(projects,goal,now=new Date(),revenue=null) {
  const entries=[],unplanned=[];
  const keywords=terms(goal?.title||'');
  for (const p of projects) {
    const linked=goal?.projects.includes(p.id)||false;
    const projectText=[titleOf(p),p.name,p.notes].filter(Boolean).join(' ');
    const match=title=>{
      if (!keywords.size||linked) return [];
      const words=terms(projectText+' '+title);
      return [...keywords].filter(key=>words.has(key));
    };
    const {total,done}=progress(p);
    if (!total) {
      const matches=match('');
      const score=linked?100:matches.length?60:p.starred?30:p.status==='Running'?10:0;
      unplanned.push({p,score,reason:linked?'Linked to goal':matches.length?'Matches “'+matches[0]+'”':p.starred?'Starred':p.status==='Running'?'Running now':'No milestones'});
    }
    const financial=calculate(p.estimate,usage(p).tokens);
    for (const m of p.milestones) {
      const matches=match(m.title);
      const reasons=[];
      let score=0;
      if (revenue && m.arr) {score+=80;reasons.push('ARR goal');}
      if (m.importance==='high') {score+=16;reasons.push('High priority');}
      if (m.importance==='low') {score-=10;reasons.push('Low priority');}
      if (linked) {score+=50;reasons.push('Linked to goal');}
      else if (matches.length) {score+=Math.min(36,20+8*matches.length);reasons.push('Matches “'+matches.slice(0,3).join('”, “')+'”');}
      const due=m.due||(linked&&goal.due)||'';
      const days=remaining(due,now);
      score+=days<0?30:days<=1?26:days<=7?19:days<=14?10:days<=30?5:0;
      if (due&&!m.due) reasons.push('Goal deadline');
      if (p.starred) {score+=4; reasons.push('Starred');}
      if (total>1 && total-done===1 && m.status!=='done') {score+=6;reasons.push('Last milestone');}
      score+=m.effort==='small'?8:m.effort==='medium'?4:0;
      reasons.push(effortName[m.effort]+' effort');
      entries.push({p,m,score,reasons,due,days,netPerHour:financial?.hourly});
    }
  }
  entries.sort((a,b)=>b.score-a.score||a.days-b.days||
    (a.netPerHour!=null&&b.netPerHour!=null?b.netPerHour-a.netPerHour:0)||a.m.title.localeCompare(b.m.title));
  unplanned.sort((a,b)=>b.score-a.score||b.p.updated-a.p.updated);
  const ready=entries.filter(e=>e.m.status==='open');
  const blocked=entries.filter(e=>e.m.status==='blocked');
  const overdue=entries.filter(e=>e.m.status!=='done'&&e.days<0);
  const done=entries.filter(e=>e.m.status==='done').sort((a,b)=>b.m.completedAt-a.m.completedAt);
  return {entries,ready,blocked,overdue,done,unplanned};
}

export function milestoneRow(p,m,entry,showProject=true) {
  const key=p.id+'/'+m.id;
  const complete=m.status==='done';
  const due=entry?.due||m.due;
  const info=entry?entry.reasons.map(r=>r==='Linked to goal'&&entry.reasons.includes('ARR goal')?'Current focus':r).join(' · '):(m.arr?'ARR goal · ':'')+effortName[m.effort]+' effort';
  return `<div class="milestone ${m.status}">
    ${phoneView?`<span class="check-step" role="img" aria-label="${complete?'Completed':'Open'}">${icon(complete?'CircleCheckBig':'Circle',19)}</span>`:`<button class="check-step" aria-label="${esc((complete?'Reopen ':'Complete ')+m.title)}" data-action="step-check" data-value="${key}">${icon(complete?'CircleCheckBig':'Circle',19)}</button>`}
    <div class="step-copy">${entry&&showProject?`<button class="project-link" data-action="details" data-value="${p.id}">${projectMark(p,true)}${esc(titleOf(p))}</button>`:''}
      ${phoneView?`<span class="step-title">${esc(m.title)}</span>`:`<button class="step-title" data-action="step" data-value="${key}">${esc(m.title)}</button>`}
      ${m.reason?`<div class="why">${esc(m.reason)}</div>`:''}
      <small>${!complete&&due?`<span class="${remaining(due)<0?'late':''}">${dueText(due)}</span> · `:''}${m.status==='blocked'?`<span class="blocked-text">Blocked${m.blocker?' by '+esc(m.blocker):''}</span> · `:''}${esc(info)}</small>
    </div>${entry?meter(p,true):''}${ib('step','Edit milestone','Pencil',key,15)}</div>`;
}
export function projectPlanning(p,currency,goal) {
  const u=usage(p),values=calculate(p.estimate,u.tokens);
  const completed=progress(p).done;
  return `<hr><div class="split"><h3>Milestones</h3>${button('step','Add milestone','Plus','link',p.id)}</div>
    ${goal?.projects.includes(p.id)?`<small class="linked">${icon('Target',14)}${esc(goal.title)}</small>`:''}
    ${meter(p)}${p.milestones.map(m=>milestoneRow(p,m)).join('')||(phoneView?'<p>No milestones yet.</p>':'<p>Add a milestone to start tracking completion.</p>')}
    <hr><div class="split"><h3>Value & usage</h3>${button('estimate',values?'Edit estimate':'Estimate value','ChartNoAxesCombined','link',p.id)}</div>
    <dl class="numbers">
      <dt>Tokens used</dt><dd>${u.tokens?u.tokens.toLocaleString():'Not reported'}${u.pending?' · Updating…':''}</dd>
      <dt>Coverage</dt><dd>${u.covered} of ${u.all} AI sessions</dd>
      ${u.priced?`<dt>API equivalent</dt><dd>${money(u.usd,'USD')} · ${Math.round(u.priced*100/u.tokens)}% priced</dd>
      <dt>Cached input</dt><dd>${compact(u.cached)} tokens</dd>`:''}
      ${completed&&u.tokens?`<dt>Tokens per milestone</dt><dd title="Reported tokens divided by completed milestones">${Math.round(u.tokens/completed).toLocaleString()}</dd>`:''}
      ${values?estimateLines(values,currency):''}
    </dl>${p.estimate?.assumptions?`<p class="assumptions">${esc(p.estimate.assumptions)}</p>`:''}
    ${u.tokens?button('estimate-help','How costs are calculated','CircleHelp','link cost-link'):''}`;
}
function recentUsage(projects) {
  const days=[];
  for(let i=6;i>=0;i--) {
    const d=new Date();d.setDate(d.getDate()-i);
    const date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    days.push({date,label:d.toLocaleDateString('en-US',{weekday:'short'}),tokens:0,priced:0,usd:0});
  }
  for(const p of projects) for(const s of p.sessions) {
    const a=s.accounting;
    if (!s.tokens||!a?.total) continue;
    const factor=Math.min(1,s.tokens/a.total);
    for(const d of days) {
      const row=a.days?.[d.date];
      if(!row)continue;
      d.tokens+=row.tokens*factor;d.priced+=row.priced*factor;d.usd+=row.usd*factor;
    }
  }
  return days;
}
function liveRow({p,session:s,serverOnly}) {
  const task=taskOf(p,s);
  const ai=s.tool!=='Terminal'?sourceSummary(s):'';
  const time=serverOnly?'':timestamp(s.updated);
  return `<button class="work-line" data-action="details" data-value="${p.id}">
    ${projectMark(p,true)}<span class="live-copy"><b>${esc(titleOf(p))}</b>${ai?`<small class="work-source" title="${esc(s.model||ai)}">${esc(ai)}</small>`:''}<small title="${esc(task)}">${esc(task)}</small></span>
    <span class="live-meta">${logo(s.tool,15)}<span>${s.action?`<small>${esc(s.action==='Terminal'?'Shell command':s.action)}</small>`:''}${time}</span></span>
  </button>`;
}
function focusRow(entry,i) {
  const {p,m}=entry;
  return `<button class="work-line focus-line" data-action="details" data-value="${p.id}" title="${esc(m.reason||m.title)}">
    <span class="rank">${i+1}</span><span class="live-copy"><b>${esc(titleOf(p))}</b><small>${esc(m.title)}</small></span>
    ${icon('ChevronRight',15)}</button>`;
}
function weeklyBars(days) {
  const max=Math.max(1,...days.map(d=>d.tokens));
  return `<div class="week-chart" role="img" aria-label="Recorded daily token usage over seven days">${days.map(d=>
    `<div title="${d.date} · ${Math.round(d.tokens).toLocaleString()} tokens · ${money(d.usd,'USD')} API equivalent"><span style="height:${Math.max(3,d.tokens/max*100)}%"></span><small>${d.label}</small></div>`).join('')}</div>`;
}
export function overviewPlan(projects,goal,currency,revenue,data={}) {
  const a=analyze(projects,goal,new Date(),revenue);
  const running=projects.map(liveWork).filter(Boolean).sort((a,b)=>b.session.updated-a.session.updated);
  const active=running.filter(r=>!r.serverOnly),servers=running.filter(r=>r.serverOnly);
  const days=recentUsage(projects);
  const tokens=days.reduce((sum,d)=>sum+d.tokens,0);
  const usd=days.reduce((sum,d)=>sum+d.usd,0);
  const estimates=projects.filter(p=>p.estimate).map(p=>calculate(p.estimate,usage(p).tokens));
  const total=k=>estimates.length?estimates.reduce((n,e)=>n+e[k],0):null;
  const steps={milestones:a.entries.map(e=>e.m)};
  const groups=planningGroups(projects,data),ready=groupPriorities(a,groups).ready;
  const next=ready.slice(0,3).map(row=>row.entries[0]);
  const week=weeklyFocus(projects,goal,revenue);
  const ranked=rankedTime(ready,groups,week);
  return `<div class="overview-grid">
    <section class="panel work-panel">
      <div class="overview-head"><h2><i class="dot ${active.length?'green':''}"></i>Working now <span class="counter">${active.length}</span></h2>
        ${button('metric','View all','ArrowUpRight','link','1')}</div>
      <div class="live-list">${active.map(liveRow).join('')||'<p class="no-items">No busy AI sessions or foreground commands.</p>'}
        ${servers.length?`<details class="priority-fold server-list" data-fold="servers">
          <summary>${icon('ChevronDown',14)}Servers only <span class="counter">${servers.length}</span></summary>
          ${servers.map(liveRow).join('')}</details>`:''}</div>
    </section>
    <section class="panel next-panel">
      <div class="overview-head"><h2>${icon('Target',19)}Up next</h2>${button('nav','Priorities','ArrowUpRight','link','priorities')}</div>
      <div class="plan-summary"><small>${revenue?'Milestones across all projects':esc(goal?.title||(phoneView?'Milestones across all projects':'Set a goal to rank the next milestones.'))}</small>${meter(steps)}</div>
      ${next.map(focusRow).join('')||`<div class="no-items">${button('nav',a.blocked.length?'Review blocked milestones':phoneView?'View priorities':'Plan your next milestone','ArrowRight','btn','priorities')}</div>`}
    </section>
    <section class="panel usage-panel">
      <div class="overview-head"><h2>${icon('Activity',18)}AI usage</h2>${button('nav','AI analysis','ArrowUpRight','link','analysis')}</div>
      <div class="week-content"><button class="value-main" data-action="nav" data-value="analysis"><strong>${compact(tokens)}</strong><small>Tokens · 7 days</small></button>
      <button class="value-main" data-action="nav" data-value="analysis"><strong>${esc(duration(week.seconds))}</strong><small>Active · 7 days</small></button>
      ${weeklyBars(days)}
      <button class="value-main" data-action="estimate-help"><strong>${tokens?money(usd,'USD'):'—'}</strong><small>API equivalent ${icon('CircleHelp',13)}</small></button></div>
      ${ranked?`<button class="overview-focus" data-action="nav" data-value="priorities"><b>${ranked.pct}%</b> of active time on the current ${rankLabel(ranked)} ${icon('ArrowRight',13)}</button>`:
        week.pct==null?'':`<button class="overview-focus" data-action="nav" data-value="analysis"><b>${week.pct}%</b> of active time on goal-linked projects ${icon('ArrowRight',13)}</button>`}
    </section>
    <section class="panel forecast-panel">
      <div class="overview-head"><h2>${icon('ChartNoAxesCombined',18)}Project scenarios</h2>
        ${button('nav','Value & usage','ArrowUpRight','link','value')}</div>
      <div class="week-content">${[['expected','Expected income'],['cost','Planned cost'],['net','Expected net']].map(([key,label])=>`<button class="value-main" data-action="nav" data-value="value">
        <strong class="${key==='net'&&total(key)!=null?(total(key)<0?'late':'positive'):''}">${money(total(key),currency)}</strong><small>${label}</small></button>`).join('')}</div>
      ${estimates.length?`<button class="overview-focus" data-action="estimate-help">${estimates.length} project estimate${estimates.length===1?'':'s'} · Income weighted by likelihood ${icon('CircleHelp',14)}</button>`:''}
    </section>
  </div>`;
}

function planningFolder(p) {
  return `<div class="plan-folder">${projectMark(p,true)}
    <button data-action="details" data-value="${p.id}"><b>${esc(titleOf(p))}</b><small>${esc(p.deviceInfo.name)} · ${esc(p.path)}</small></button>
    ${ib('step','Add milestone to '+titleOf(p),'Plus',p.id,16)}</div>`;
}

const rankLabel=ranked=>ranked.count===1?'top project':'top '+ranked.count;
function timeComparison(ranked) {
  const {outside,seconds,total,pct}=ranked;
  const label='Time on the current '+rankLabel(ranked);
  return `<div class="plan-time">
    <div><small>${label} · Last 7 days</small>
      <div class="meter"><b>${pct}%</b><progress aria-label="${label}" max="100" value="${pct}"></progress>
      <span>${seconds?esc(duration(seconds)):'0m'} of ${esc(duration(total))}</span></div></div>
    ${outside?`<button data-action="details" data-value="${outside.p.id}">
      <small>Most time outside the ${rankLabel(ranked)}</small>
      <span><b>${esc(titleOf(outside.p))}</b> ${esc(duration(outside.seconds))} · ${outside.pct}% of total ${icon('ChevronRight',14)}</span></button>`:''}
  </div>`;
}

function priorityRow({id,label,group,entries},tab,ranked) {
  const unplanned=tab==='unplanned';
  const first=entries[0],p=unplanned?group.lead:first.p;
  const more=unplanned?[]:entries.slice(1);
  const related=label?entries.map(e=>e.p):group.items.filter(f=>f!==p && !entries.some(e=>e.p.id===f.id&&!unplanned));
  const counts=[more.length?more.length+' more milestone'+(more.length===1?'':'s'):'',
    related.length?related.length+' related folder'+(related.length===1?'':'s'):''].filter(Boolean);
  const fold=tab+'-'+id;
  if (label) return `<details class="priority-fold folder-bucket" data-fold="${fold}">
    <summary>${icon('Folders',17)}<b>${label}</b><span class="counter">${related.length}</span>${icon('ChevronDown',15)}</summary>
    ${related.map(planningFolder).join('')}</details>`;
  const seconds=ranked?.totals.get(group.lead);
  const entry=ranked?{...first,reasons:[...first.reasons,seconds?duration(seconds)+' in 7 days':'No activity timed in 7 days']}:first;
  const row=unplanned?`<div class="unplanned">${projectMark(p,true)}
      <div><button class="step-title" data-action="details" data-value="${p.id}">${esc(titleOf(p))}</button>
      <small>${esc(first.reason)} · ${esc(p.deviceInfo.name)}</small></div>
      ${button('step','Add milestone','Plus','link',p.id)}</div>`:milestoneRow(p,first.m,entry);
  const details=counts.length?`<details class="priority-fold" data-fold="${fold}">
    <summary>${icon('ChevronDown',14)}${counts.join(' · ')}</summary>
    <div class="more-plans">
      ${more.map(e=>milestoneRow(e.p,e.m,e,e.p.id!==p.id)).join('')}
      ${related.map(planningFolder).join('')}
    </div></details>`:'';
  return `<div class="priority-project">${row}${details}</div>`;
}

export function priorities(data,projects,tab) {
  const {goal}=data;
  const a=analyze(projects,goal,new Date(),data.revenue);
  const groups=planningGroups(projects,data),grouped=groupPriorities(a,groups);
  const selected=tab||(a.ready.length?'ready':a.blocked.length?'blocked':a.done.length?'done':'unplanned');
  const rows=grouped[selected];
  const ranked=selected==='ready'&&rows.length?rankedTime(rows,groups,weeklyFocus(projects,goal,data.revenue)):null;
  const linked=projects.filter(p=>goal?.projects.includes(p.id));
  const group=linked.length?linked:projects;
  const scope={milestones:group.flatMap(p=>p.milestones)};
  const categories=[['ready','Next up'],['overdue','Overdue'],['blocked','Blocked'],['done','Completed'],['unplanned','Unplanned']];
  const summary=selected==='unplanned'?'Related folders are grouped. Expand a group to see each project.':
    selected==='ready'?'Highest priority first. Expand a project to see the rest.':
    selected==='blocked'?'Resolve the blocker, then reopen the milestone.':
    selected==='overdue'?'Overdue work by project.':'Most recently completed first.';
  return `<section class="panel goal-card">
    <div class="goal-line"><span class="metric-icon blue">${icon('Flag',19)}</span>
    <div><small>${goal?data.revenue?'Current focus':'Current goal':'Goal planning'}${goal?' · '+esc([linked.length+' linked project'+(linked.length===1?'':'s'),dueText(goal.due)].filter(Boolean).join(' · ')):''}</small>
      <h2>${esc(goal?.title||(phoneView?'No current goal':'Choose what to work toward'))}</h2></div>
    ${scope.milestones.length?meter(scope,true):''}
    ${button('goal',goal?'Edit goal':'Set goal',goal?'Pencil':'Plus','btn')}</div>
  </section>
  <section class="panel plan-panel"><div class="plan-tabs">${categories.filter(([key])=>key===selected||grouped[key].length||['ready','done','unplanned'].includes(key)).map(([key,name])=>
    `<button class="${selected===key?'selected':''}" data-action="priority-tab" data-value="${key}">${name}<span>${grouped[key].length}</span></button>`).join('')}</div>
    ${ranked?timeComparison(ranked):''}
    <div class="plan-info"><span>${selected==='unplanned'?'':a[selected].length+' milestone'+(a[selected].length===1?'':'s')+' · '}${summary}</span>
      ${button('ranking','How it works','CircleHelp','link')}</div>
    ${rows.map(row=>priorityRow(row,selected,ranked)).join('')||
      `<div class="empty">${icon('ListChecks',28)}<h3>${selected==='ready'?'No open milestones':'Nothing in this view'}</h3><p>${phoneView?'Try another tab or add milestones on your computer.':'Choose another tab or add a milestone to a project.'}</p>${button('step','Add milestone','Plus')}</div>`}
  </section>`;
}

export function estimateLines(v,currency) {
  return [['Expected income',v.expected],['Time cost',v.labor],['Token cost',v.ai],['Total cost',v.cost],['Expected net',v.net],['Net per hour',v.hourly]]
    .map(([key,n])=>`<dt>${key}</dt><dd class="${n<0?'late':''}">${n==null&&key==='Token cost'?'Not priced':money(n,currency)}</dd>`).join('');
}

export function valueView(projects,currency,sort) {
  const rows=projects.map(p=>{
    const u=usage(p);
    const v=calculate(p.estimate,u.tokens);
    return {p,...u,...v,hasEstimate:!!v};
  });
  rows.sort((a,b)=>(b[sort]??-Infinity)-(a[sort]??-Infinity)||b.p.updated-a.p.updated);
  const sum=key=>rows.reduce((n,r)=>n+(r[key]||0),0);
  const planned=rows.filter(r=>r.hasEstimate);
  const priced=planned.filter(r=>r.ai!=null).length;
  const pricedTokens=sum('priced');
  const aggregate=usage({sessions:projects.flatMap(p=>p.sessions)});
  const cards=[['Expected income','expected','teal','Wallet'],['Planned cost','cost','amber','ChartColumnBig'],['Expected net','net','blue','ChartNoAxesCombined'],['Tokens used','tokens','coral','Cpu']];
  return `<div class="metrics value-metrics">${cards.map(([title,key,color,glyph])=>`<button class="metric ${color}" data-action="sort-value" data-value="${key}">
    <span class="metric-title"><span class="metric-icon">${icon(glyph,18)}</span>${title}</span>
    <strong>${key==='tokens'?compact(sum(key)):money(planned.length?sum(key):null,currency)}</strong></button>`).join('')}</div>
    <section class="panel"><div class="toolbar"><div class="table-title"><h2>Project estimates</h2><span class="counter">${planned.length}</span></div>
    ${button('estimate-help','How estimates work','CircleHelp','link')}</div>
    <div class="coverage">${currency} · ${planned.length?priced+' of '+planned.length+' estimates include a token rate':'No saved estimates'} · Usage reported for ${sum('covered')} of ${sum('all')} AI sessions${sum('pending')?' · Updating usage…':''}</div>
    <div class="cost-summary"><div><b>${money(pricedTokens?sum('usd'):null,'USD')}</b><small>API equivalent · recorded history</small></div>
      <div><b>${compact(pricedTokens)} of ${compact(sum('tokens'))}</b><small>Tokens with rate and usage data</small></div>
      <div><b>${aggregate.classified?(100*aggregate.cached/aggregate.classified).toFixed(1)+'%':'—'}</b><small>Cached share of classified tokens</small></div>
      <p>Estimated at standard API prices. Actual subscription charges and payments are unknown.</p></div>
    <div class="value-scroll"><div class="value-list"><div class="value-row value-head"><b>Project</b>
      ${[['expected','Income'],['cost','Cost'],['net','Net'],['hourly','Net / hr'],['tokens','Tokens'],['usd','API equiv.']].map(([key,name])=>`<button data-action="sort-value" data-value="${key}">${name}${sort===key?icon('ArrowDown',12):''}</button>`).join('')}</div>
      ${rows.map(r=>`<div class="value-row"><div class="value-project">${projectMark(r.p,true)}<button data-action="details" data-value="${r.p.id}">${esc(titleOf(r.p))}</button></div>
        ${r.hasEstimate?['expected','cost','net','hourly'].map((k,i)=>`<span data-label="${['Income','Cost','Net','Net / hr'][i]}" class="${r[k]<0?'late':k==='net'?'positive':''}">${money(r[k],currency)}</span>`).join(''):'<span class="not-estimated">No estimate</span>'}
        <span class="usage-total" title="${r.tokens?r.tokens.toLocaleString()+' tokens':'No token data'} · ${r.covered} of ${r.all} AI sessions">${compact(r.tokens)}</span>
        <span class="usage-price" title="${r.priced?Math.round(r.priced*100/r.tokens)+'% of tokens priced':'No usage breakdown'}">${money(r.priced?r.usd:null,'USD')}</span>
        ${button('estimate',r.hasEstimate?'Edit':'Estimate',r.hasEstimate?'Pencil':'Plus','link',r.p.id)}</div>`).join('')||'<div class="empty">No matching projects</div>'}
    </div></div></section>`;
}

export function sessionGroups(groups,expanded) {
  return `<div class="session-groups">${groups.map(p=>{
    const open=expanded.has(p.id);
    const tools=[...new Set(p.sessions.map(s=>s.tool))];
    const first=projectSource(p.sessions);
    const ai=first.tool!=='Terminal'?sourceSummary(first,!first.live && p.liveCount>0):'';
    const summary=[ai,currentWork(p)||(!ai?taskOf(p,first):'')].filter(Boolean).join(' · ');
    return `<section class="session-group"><button class="group-header" data-action="expand" data-value="${p.id}" aria-expanded="${open}">
      ${icon(open?'ChevronDown':'ChevronRight',16)}${projectMark(p,true)}
      <span class="group-name"><b>${esc(titleOf(p))}</b><small title="${esc(summary)}">${esc(summary)}</small></span>
      <span class="tool-list">${tools.map(t=>logo(t,17)).join('')}</span>
      <span class="group-count">${p.sessions.length} session${p.sessions.length===1?'':'s'}<small>${p.liveCount} live</small></span>
      ${badge(p.status)}${deviceLabel(p.deviceInfo)}${timestamp(p.updated)}
    </button>${open?`<div class="child-list">${p.sessions.map(s=>`<button data-action="session" data-value="${p.id}/${s.id}">
      ${logo(s.tool,17)}<span class="group-name"><b>${esc(taskOf(p,s))}</b>
      <small title="${esc(s.model||sourceSummary(s))}">${esc([s.tool,modelLabel(s.model),s.kind==='cli'?'CLI':s.kind,s.deviceInfo?.name,s.tty,s.pid?'PID '+s.pid:'',s.note].filter(Boolean).join(' · '))}</small></span>
      <small class="tokens">${s.tokens?compact(s.tokens)+' tokens':''}</small>${badge(sessionStatus(s))}${timestamp(s.updated)}${icon('ChevronRight',14)}</button>`).join('')}</div>`:''}</section>`;
  }).join('')}</div>`;
}
