import { randomUUID } from 'node:crypto';
import { currencies } from '../public/currencies.js';

function title(value, max) {
  if (typeof value!=='string' || !value.trim()) throw Error('Enter a title.');
  if (value.trim().length>max) throw Error('The title is too long.');
  return value.trim();
}
function date(value) {
  if (value==null||value==='') return '';
  if (typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))
    ||new Date(value).toISOString().slice(0,10)!==value) throw Error('Choose a valid date.');
  return value;
}

export function changeGoal(data,projects) {
  if (data.remove===true) return null;
  const known=new Set(projects.map(p=>p.id));
  if (!Array.isArray(data.projects)||data.projects.some(id=>!known.has(id))) throw Error('Choose projects in this workspace.');
  return {title:title(data.title,240), due:date(data.due), projects:[...new Set(data.projects)]};
}

export function changeRevenue(data,projects,previous,currency='USD') {
  if (data.remove===true) return null;
  function number(value,min,max,integer=false) {
    const n=Number(value);
    if (!['number','string'].includes(typeof value)||!String(value).trim()||!Number.isFinite(n)||n<min||n>max||
      (integer?!Number.isInteger(n):Math.abs(n*100-Math.round(n*100))>0.0001)) {
      throw Error(integer?'Enter a whole number of customers.':'Enter valid amounts with up to two decimal places.');
    }
    return n;
  }
  const amount=number(data.amount,0.01,1e12);
  const mrr=data.mrr==null||data.mrr===''?null:number(data.mrr,0,1e12);
  const due=date(data.due),checkpoint=date(data.checkpoint);
  if (due && checkpoint && checkpoint>=due) throw Error('The checkpoint must precede the target date.');
  const target=previous?.currency||currency;
  let base=null;
  if (data.base) {
    const source=data.base.currency||target;
    if (!currencies.includes(source)) throw Error('Choose a supported source currency.');
    const rate=source===target?1:Number(data.base.rate);
    if (source!==target && (!['number','string'].includes(typeof data.base.rate)||
      !Number.isFinite(rate)||rate<0.000001||rate>1e6)) throw Error('Enter a positive conversion rate.');
    const monthly=number(data.base.monthly,0,1e12);
    if (monthly*12/rate>1e12) throw Error('Shared income exceeds the supported annual total.');
    base={name:title(data.base.name,48),currency:source,monthly,rate,asOf:source===target?'':date(data.base.asOf)};
  }
  if (!Array.isArray(data.plans)||data.plans.length>40) throw Error('Use up to 40 recurring offers.');
  const allowed=new Set([...projects.map(p=>p.id),...(previous?.plans||[]).map(p=>p.projectId)]);
  const plans=data.plans.map(p=>{
    if (!p || (p.projectId && !allowed.has(p.projectId))) throw Error('Select an available project.');
    if (!['month','year'].includes(p.billing)) throw Error('Choose monthly or annual billing.');
    const count=number(p.count,0,1e9,true),price=number(p.price,0.01,1e10);
    if (price*count*(p.billing==='month'?12:1)>1e12) throw Error('This offer exceeds the supported annual total.');
    return {projectId:p.projectId||'',name:title(p.name,80),billing:p.billing,price,count,
      checkpoint:number(p.checkpoint??0,0,1e9,true),
      note:typeof p.note==='string'?p.note.trim().slice(0,200):''};
  });
  return {amount,mrr,plans,base,due,checkpoint,currency:target,
    recorded:mrr==null?null:mrr===previous?.mrr?previous.recorded:Date.now()};
}

export function changeMilestones(current=[],data) {
  const {milestoneId,operation}=data;
  const original=milestoneId && current.find(m=>m.id===milestoneId);
  if (milestoneId&&!original) throw Error('Milestone no longer exists.');
  if (operation==='remove' && original) return current.filter(m=>m!==original);
  const next=operation==='status' && original ? {...original,status:data.status} : {
    id:original?.id || randomUUID(), title:title(data.title,140), due:date(data.due),
    status:data.status, effort:data.effort, blocker:typeof data.blocker==='string'?data.blocker.trim().slice(0,300):'',
    importance:['high','normal','low'].includes(data.importance)?data.importance:'normal',
    arr:typeof data.arr==='boolean'?data.arr:original?.arr||false,
    reason:typeof data.reason==='string'?data.reason.trim().slice(0,320):''
  };
  if (!['open','blocked','done'].includes(next.status)||!['small','medium','large'].includes(next.effort)) throw Error('Select a status and effort.');
  if (next.status!=='blocked') next.blocker='';
  next.completedAt=next.status==='done' ? original?.completedAt||Date.now() : null;
  return original ? current.map(m=>m===original?next:m) : [...current,next];
}

export function readEstimate(data) {
  const result={includeHistory:data.includeHistory!==false,assumptions:typeof data.assumptions==='string'?data.assumptions.trim().slice(0,600):''};
  for (const key of ['income','likelihood','hours','rate','expenses','tokenRate','futureTokens']) {
    const raw=data[key];
    if (key==='tokenRate'&&(raw===''||raw==null)) {result.tokenRate=null;continue;}
    const num=Number(raw);
    if (raw==null || raw==='' || !Number.isFinite(num)||num<0||num>1e12||(key==='likelihood'&&num>100))
      throw Error('Enter valid non-negative estimates and a likelihood from 0 to 100%.');
    result[key]=num;
  }
  return result;
}
