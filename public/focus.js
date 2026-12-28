import {titleOf} from './ui.js';
import {activitySpans} from './time.js';

const normalized=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const scratch=p=>/\/Codex\/\d{4}-\d{2}-\d{2}\/|\/.codex\/.chatgpt-projects\//i.test(p.path);
const loose=p=>/^~\/(documents|desktop|dev|development|workspace|downloads|projects|desktop\/documents)$/i.test(p.path);
export function priorityIds(projects,goal,revenue) {
  const direct=new Set([...(goal?.projects||[]),...(revenue?.plans||[]).map(v=>v.projectId)]);
  const portfolio=revenue?.base?.name.toLowerCase();
  return new Set(projects.filter(p=>!!revenue && p.milestones?.some(m=>m.arr) ||
    (p.folders||[p]).some(f=>direct.has(f.id)||portfolio&&f.path.split('/').some(s=>s.toLowerCase()===portfolio))).map(p=>p.id));
}

// Group only in the planning view. Original IDs, notes, tasks and estimates never change.
export function planningGroups(projects,data={}) {
  const byId=new Map(projects.map(p=>[p.id,{lead:p,items:[p]}]));
  const exempt=new Set((data.duplicates?.separate||[]).flat().map(id=>data.primary?.get(id)||id));
  const direct=priorityIds(projects,data.goal,data.revenue);
  const eligible=p=>!exempt.has(p.id)&&!scratch(p)&&!loose(p);
  const value=p=>Number(!!p.milestones?.length)*100+Number(direct.has(p.id))*30+Number(!!p.alias)*10+
    Number(p.name.toLowerCase()===data.revenue?.base?.name.toLowerCase())*20+Number(!!p.starred);
  function join(a,b) {
    const left=byId.get(a),right=byId.get(b);
    if (!left||!right||left===right||!eligible(left.lead)||!eligible(right.lead)) return;
    const [main,other]=value(left.lead)>=value(right.lead)?[left,right]:[right,left];
    for (const p of other.items) {main.items.push(p);byId.set(p.id,main);}
  }
  const names=new Map();
  for (const p of projects.filter(eligible)) {
    const key=normalized(titleOf(p));
    if (key.length<4 || /^(website|dashboard|landingpage|frontend|backend|server|client|mobile|demo|test|design|marketing)$/.test(key)) continue;
    if (names.has(key)) join(names.get(key),p.id);
    else names.set(key,p.id);
  }
  // Previously detected clones and copy names can share a heading without a persistent merge.
  for (const m of data.duplicates?.pending||[]) {
    const a=byId.get(m.a)?.lead,b=byId.get(m.b)?.lead;
    if (!a||!b) continue;
    if (m.type!=='name'||normalized(a.name)===normalized(b.name)||
        [a,b].every(p=>p.id===m.left||p.id===m.right)) join(m.a,m.b);
  }
  // Collect the subfolders of a named portfolio, such as a shared source of recurring income.
  const base=data.revenue?.base?.name.toLowerCase();
  if (base) {
    const members=projects.filter(p=>eligible(p)&&p.path.split('/').some(s=>s.toLowerCase()===base));
    const root=members.find(p=>p.name.toLowerCase()===base)||members[0];
    for (const p of members) join(root.id,p.id);
  }
  // Recognize sibling workspaces of a planned project by its distinctive leading brand.
  const skip=new Set(['design','website','portfolio','project','studio','personal','marketing','development','product','mobile','client']);
  const brands=new Map();
  for (const p of projects.filter(p=>eligible(p)&&p.milestones?.length)) {
    const first=titleOf(p).toLowerCase().split(/[\s·_-]+/)[0];
    if (first.length>=5 && !skip.has(first)) brands.set(first,brands.has(first)?null:p.id);
  }
  for (const p of projects.filter(p=>eligible(p)&&!p.milestones?.length)) {
    const brand=titleOf(p).toLowerCase().split(/[\s·_-]+/)[0];
    if (brands.get(brand)) join(brands.get(brand),p.id);
  }
  return byId;
}

export function groupPriorities(analysis,groups,now=Date.now()) {
  const results={};
  // A word match alone should not bring a dormant folder back to the front.
  // Keep a linked or starred project and all its related folders together.
  const pinned=new Set(analysis.unplanned.filter(e=>e.score===100||e.p.starred).map(e=>groups.get(e.p.id)));
  for (const key of ['ready','overdue','blocked','done','unplanned']) {
    const rows=new Map();
    for (const entry of analysis[key]) {
      const group=groups.get(entry.p.id);
      if (key==='unplanned' && group.items.some(p=>p.milestones?.length)) continue;
      let id=group.lead.id,label='';
      if (key==='unplanned' && !pinned.has(group)) {
        if (scratch(entry.p)) {id='chats';label='Chat workspaces';}
        else if (loose(entry.p)) {id='roots';label='General folders';}
        else if (group.items.every(p=>p.status!=='Running'&&p.updated<now-30*864e5)) {id='older';label='Older projects';}
      }
      if (!rows.has(id)) rows.set(id,{id,label,group,entries:[]});
      rows.get(id).entries.push(entry);
    }
    results[key]=[...rows.values()].sort((a,b)=>Number(!!a.label)-Number(!!b.label));
  }
  return results;
}

// Compare the current queue with activity, without giving busy projects a ranking bonus.
// Reuse the same groups as Next up and the same split seconds as AI analysis.
export function rankedTime(ready,groups,week) {
  if (!ready.length || !week.seconds) return null;
  const top=new Set(ready.slice(0,3).map(row=>row.id));
  const totals=new Map();
  for (const [id,seconds] of week.shares) {
    const lead=groups.get(id)?.lead;
    if (lead) totals.set(lead,(totals.get(lead)||0)+seconds);
  }
  const pct=n=>Math.round(n*100/week.seconds);
  let seconds=0,outside=null;
  for (const [p,time] of totals) {
    if (top.has(p.id)) seconds+=time;
    else if (time>(outside?.seconds||0)) outside={p,seconds:time,pct:pct(time)};
  }
  return {count:top.size,seconds,total:week.seconds,pct:pct(seconds),outside,totals};
}

// Attribute each second once. Simultaneous projects get an equal share, regardless of session count.
function allocation(projects,from,until,priority) {
  const events=[];
  for (const p of projects) for (const s of p.sessions) for (const [start,end] of activitySpans(s)) {
    if (end<=from||start>=until||end<=start) continue;
    events.push([Math.max(start,from),p.id,1],[Math.min(end,until),p.id,-1]);
  }
  const active=new Map(),shares=new Map();
  let last=from,seconds=0,focused=0;
  for (const [at,id,change] of events.sort((a,b)=>a[0]-b[0])) {
    if (active.size && at>last) {
      const share=(at-last)/active.size;
      seconds+=at-last;
      for (const key of active.keys()) {
        shares.set(key,(shares.get(key)||0)+share);
        if (priority.has(key)) focused+=share;
      }
    }
    last=at;
    const n=(active.get(id)||0)+change;
    if (n) active.set(id,n);else active.delete(id);
  }
  return {seconds,focused,shares,pct:seconds&&priority.size?Math.round(focused*100/seconds):null};
}
export function weeklyFocus(projects,goal,revenue,now=new Date()) {
  const priority=priorityIds(projects,goal,revenue);
  const shift=(days,midnight=false)=>{
    const date=new Date(now);
    date.setDate(date.getDate()+days);
    if (midnight) date.setHours(0,0,0,0);
    return Math.floor(date/1000);
  };
  const current=allocation(projects,shift(-6,true),shift(0),priority);
  const previous=allocation(projects,shift(-13,true),shift(-7),priority);
  const points=current.pct==null||previous.pct==null?null:current.pct-previous.pct;
  return {...current,previous,points,priority};
}
