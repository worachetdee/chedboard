import {phoneView,esc,button,ib,icon,titleOf} from './ui.js';
import {money,dueText,remaining} from './insights.js';
import {currencies} from './currencies.js';

// The scenario is a possible customer mix at the target, never an increment to actual ARR.
export function calculateRevenue(goal,now=new Date()) {
  const target=Math.round(goal.amount*100);
  const baseline=goal.base?.rate>0?Math.round(goal.base.monthly*1200/goal.base.rate):0;
  const actual=!goal.base && (goal.mrr==null||goal.mrr==='')?null:Math.round((goal.mrr||0)*100)*12+baseline;
  const gap=actual==null?null:Math.max(0,target-actual);
  const days=remaining(goal.due,now);
  const plans=goal.plans.map(row=>{
    const annual=Math.round(row.price*100)*(row.billing==='month'?12:1);
    return {...row,annual:annual/100,total:annual*row.count/100,first:annual*(row.checkpoint||0)/100};
  });
  const modeled=plans.reduce((sum,row)=>sum+Math.round(row.total*100),baseline);
  const checkpoint=plans.reduce((sum,row)=>sum+Math.round(row.first*100),baseline);
  const delta=target-modeled;
  return {plans,baseline:baseline/100,checkpoint:checkpoint/100,actual:actual==null?null:actual/100,gap:gap==null?null:gap/100,
    percent:actual==null?null:100*actual/target,monthly:target/1200,
    pace:gap!=null&&days>0&&Number.isFinite(days)?gap/1200/(days/30.4375):null,
    modeled:modeled/100,delta:delta/100};
}
function mixBar(calc) {
  const scale=Math.max(calc.modeled,calc.modeled+calc.delta,0.01);
  return `<div class="arr-mix" aria-hidden="true">${calc.baseline?`<span class="stream-3" style="width:${calc.baseline/scale*100}%"></span>`:''}${calc.plans.map((p,i)=>
    `<span class="stream-${i%5}" style="width:${p.total/scale*100}%"></span>`).join('')}</div>`;
}
const pct=n=>n>0&&n<0.01?'<0.01%':(Math.floor(n*100)/100).toLocaleString('en-US',{maximumFractionDigits:2})+'%';
const projectFor=(data,id)=>data.lookup.get(data.primary.get(id)||id);
const description=(n,c)=>n===0?'On target':money(Math.abs(n),c)+(n>0?' short of target':' above target');
const targetName=g=>money(g.amount,g.currency)+' ARR';
export function inPortfolio(p,base) {
  return !!base && (p.folders||[p]).some(f=>f.path.split('/').some(name=>name.toLowerCase()===base.name.toLowerCase()));
}
export function portfolioIncome(data) {
  const g=data.revenue;
  if (!g?.base) return '';
  const size=data.visible.filter(p=>inPortfolio(p,g.base)).length;
  return `<section class="panel arr-start"><div><h3>${esc(g.base.name)} · ${money(g.base.monthly,g.base.currency)}/month combined</h3>
    <small>≈ ${money(calculateRevenue(g).baseline,g.currency)}/yr if recurring. Counted once in the ARR plan, separately from project estimates.</small></div>
    ${size?button('portfolio',size+' projects','Folders','btn'):button('revenue','Edit plan','Pencil')}</section>`;
}
function headline(g,a) {
  return `<div class="arr-title"><span class="metric-icon blue">${icon('Target',21)}</span>
    <div><small>Long-term goal${g.due?' · '+dueText(g.due):''}</small><h2>${targetName(g)}</h2></div></div>
    <div class="arr-stat"><small>Monthly target</small><b>${money(a.monthly,g.currency)}</b></div>
    <div class="arr-stat"><small>${g.base?'Est. current ARR':'Current ARR'}</small><b>${a.actual==null?'Not entered':money(a.actual,g.currency)}</b></div>`;
}

export function revenuePanel(data,compact=false) {
  const g=data.revenue;
  if (!g) return compact||phoneView?'':`<section class="panel arr-start"><div><h3>Long-term goal</h3><small>Set a recurring revenue target across your projects.</small></div>${button('revenue','Set ARR goal','Target')}</section>`;
  const a=calculateRevenue(g),c=g.currency;
  const largest=[...a.plans].sort((x,y)=>y.total-x.total)[0];
  const progress=a.actual==null?
    button('revenue','Enter MRR','Plus','link','mrr'):
    `<div class="arr-progress"><div><small>${a.gap?money(a.gap,c)+' left':'Target reached'}</small><b>${esc(pct(a.percent))}</b></div>
    <progress aria-label="ARR achieved" max="${g.amount}" value="${Math.min(g.amount,a.actual)}"></progress></div>`;
  const header=`<div class="arr-heading">${headline(g,a)}${progress}
    ${compact?button('nav','Revenue plan','ArrowUpRight','btn','priorities'):button('revenue','Edit plan','Pencil','btn')}</div>`;
  if (compact) return `<section class="panel arr-panel arr-ribbon">${header}</section>`;
  const summary=(a.actual==null?'Enter current monthly recurring revenue (MRR) to track progress. Exclude one-time sales.':
    g.base?'Estimated '+money(a.actual/12,c)+' MRR including '+g.base.name+' once across all projects.':
    'Based on '+money(g.mrr,c)+' MRR entered '+new Date(g.recorded).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})+'.')+
      (a.pace?' Add about '+money(a.pace,c)+' in net new MRR each month to reach the target on time.':'');
  return `<section class="panel arr-panel">${header}
    <details class="scenario-fold" data-fold="revenue"><summary>${icon('ChevronDown',14)}Revenue details${g.checkpoint&&g.plans.length?' · '+money(a.checkpoint,c)+' by '+esc(g.checkpoint):''}</summary>
    <small class="arr-baseline">${esc(summary)} ${a.actual!=null?button('revenue','Update MRR','Pencil','link','mrr'):''}</small>
    ${g.base?`<div class="arr-base"><i class="stream-3"></i><div><b>${esc(g.base.name)} · ${money(g.base.monthly,g.base.currency)}/mo combined</b>
      <small>Assumes recurring income.${g.base.currency===c?'':` Fixed rate of ${g.base.rate} ${g.base.currency} per ${c} ${esc(g.base.asOf)}`}</small></div>
      <b>≈ ${money(a.baseline,c)}/yr</b></div>`:''}
    ${g.plans.length?`<div class="arr-scenario">
      <div class="split"><h3>Customer scenario</h3><div><b>${money(a.modeled,c)} ARR</b><small>${description(a.delta,c)}</small></div></div>
      ${mixBar(a)}
      ${g.checkpoint?`<div class="arr-checkpoint"><b>By ${esc(g.checkpoint)} · ${money(a.checkpoint,c)} ARR</b><small>${a.plans.map(p=>p.checkpoint+' × '+esc(p.name)).join(' · ')}${g.base?' + '+esc(g.base.name):''}</small></div>`:''}
      <div class="arr-list">${a.plans.map((offer,i)=>{
        const p=projectFor(data,offer.projectId);
        const missing=offer.projectId&&!p;
        return `<div class="arr-line"><i class="stream-${i%5}"></i><div>
          ${p?button('details',offer.name,'','arr-project',p.id):`<b>${esc(offer.name)}</b>`}
          <small>${p?esc(titleOf(p)):missing?'Project unavailable':'Unlinked'}${offer.note?' · '+esc(offer.note):''}</small></div>
          <span>${Number(offer.count).toLocaleString()} × ${money(offer.price,c)}/${offer.billing==='month'?'mo':'yr'}</span>
          <b>${money(offer.total,c)}/yr</b></div>`;
      }).join('')}</div>
      <small>Illustrative customer counts${g.due?' by '+esc(g.due):''}.${g.base?' The scenario retains '+esc(g.base.name)+' at its current level.':''}
      ${largest?.total>a.modeled/2?esc(largest.name)+' accounts for '+Math.round(largest.total/a.modeled*100)+'% of this scenario.':''} Planned sales stay out of current ARR.</small>
    </div>`:''}</details></section>`;
}
export function offerFields(data,row={}) {
  const selected=projectFor(data,row.projectId);
  const choices=[...data.visible].sort((a,b)=>titleOf(a).localeCompare(titleOf(b)));
  if (selected?.hidden) choices.unshift(selected);
  return `<div class="arr-offer">
    <div class="offer-title"><label>Offer<input required name="name" maxlength="80" placeholder="Team subscription" value="${esc(row.name)}"></label>
    ${ib('remove-offer','Remove offer','Trash2')}</div>
    <label>Project<select name="projectId"><option value="">No project</option>
      ${row.projectId&&!selected?`<option selected value="${esc(row.projectId)}">Project unavailable</option>`:''}
      ${choices.map(p=>`<option value="${p===selected?row.projectId:p.id}" ${p===selected?'selected':''}>${esc(titleOf(p))} · ${esc(p.path)}</option>`).join('')}</select></label>
    <div class="arr-fields">
      <label>At checkpoint<input required name="checkpoint" type="number" min="0" max="1000000000" step="1" value="${row.checkpoint??0}"></label>
      <label>At target<input required name="count" type="number" min="0" max="1000000000" step="1" value="${row.count??1}"></label>
      <label>Price<input required name="price" type="number" min="0.01" max="10000000000" step="0.01" value="${row.price??''}"></label>
      <label>Billing<select name="billing"><option value="month">Monthly</option><option value="year" ${row.billing==='year'?'selected':''}>Annual</option></select></label>
    </div>
    <label>Notes <span>(optional)</span><input name="note" maxlength="200" value="${esc(row.note)}" placeholder="Pricing assumptions"></label>
    <small class="offer-result"></small></div>`;
}
export function revenueForm(data) {
  const g=data.revenue||{amount:'',currency:data.currency,plans:[]};
  const source=g.base?.currency||g.currency;
  return `<p>Annual recurring revenue (ARR) is 12 times monthly recurring revenue (MRR). Use ${g.currency} unless indicated.</p>
    <div class="form-pair">
      <label>Annual target<input required name="amount" type="number" min="0.01" max="1000000000000" step="0.01" value="${g.amount}"></label>
      <label>Target date <span>(optional)</span><input type="date" name="due" value="${esc(g.due)}"></label>
    </div>
    <details class="shared-source" ${g.base?'open':''}><summary>Shared recurring income</summary>
      <label>Source<input name="source" maxlength="48" value="${esc(g.base?.name)}" placeholder="Client or portfolio folder"></label>
      <div class="form-pair">
      <label>Monthly amount<input name="sharedMonthly" type="number" min="0" step="0.01" value="${g.base?.monthly??''}"></label>
      <label>Currency<select name="baseCurrency" data-target="${g.currency}">${currencies.map(c=>`<option ${c===source?'selected':''}>${c}</option>`).join('')}</select></label></div>
      <div class="form-pair" id="rate-fields" ${source===g.currency?'hidden':''}>
      <label><span id="rate-label">${source} per ${g.currency}</span><input name="fx" type="number" min="0.000001" max="1000000" step="any" value="${source===g.currency?'':g.base.rate}"></label>
      <label>Rate date<input name="asOf" type="date" value="${esc(g.base?.asOf)}"></label></div>
      <small>Counted once across projects. Use the folder name to link related work. Clear the amount to remove this source.</small></details>
    <label>Confirmed MRR in ${g.currency} <span>(excluding shared income)</span><input name="mrr" type="number" min="0" max="1000000000000" step="0.01" placeholder="Unknown" value="${g.mrr??''}"></label>
    <small>Divide annual subscriptions by 12. Exclude one-time sales and prospects.</small>
    <div class="arr-preview" aria-live="polite"></div>
    <div class="split"><h3>Customer scenario</h3><button type="button" class="link" data-action="add-offer">${icon('Plus',16)}Add offer</button></div>
    <small>Model your total customer mix at the target. These numbers stay separate from confirmed revenue.</small>
    <label>Checkpoint date <span>(optional)</span><input type="date" name="checkpointDate" value="${esc(g.checkpoint)}"></label>
    <div id="arr-offers">${g.plans.map(row=>offerFields(data,row)).join('')}</div>`;
}
export function readRevenueForm(form) {
  const plans=Array.from(form.querySelectorAll('.arr-offer'),el=>Object.fromEntries(
    Array.from(el.querySelectorAll('[name]'),input=>[input.name,input.value])));
  const fields=form.elements;
  const currency=fields.baseCurrency.value;
  const base=fields.sharedMonthly.value?{name:fields.source.value,currency,monthly:fields.sharedMonthly.value,
    rate:currency===fields.baseCurrency.dataset.target?1:fields.fx.value,asOf:fields.asOf.value}:null;
  return {amount:fields.amount.value,mrr:fields.mrr.value,due:fields.due.value,plans,base,checkpoint:fields.checkpointDate.value};
}
export function previewRevenue(form,currency) {
  const g=readRevenueForm(form);
  const fields=form.elements;
  const convert=fields.baseCurrency.value!==currency;
  form.querySelector('#rate-fields').hidden=!convert;
  form.querySelector('#rate-label').textContent=fields.baseCurrency.value+' per '+currency;
  fields.source.required=!!g.base;
  fields.fx.required=!!g.base&&convert;
  fields.fx.disabled=fields.asOf.disabled=!convert;
  const a=calculateRevenue(g);
  const preview=form.querySelector('.arr-preview');
  form.querySelectorAll('.offer-result').forEach((el,i)=>{
    const p=a.plans[i],additional=a.delta>0&&p.annual?Math.ceil(Math.round(a.delta*100)/Math.round(p.annual*100)):0;
    el.textContent=p.annual?money(p.total,currency)+' ARR'+(additional?' · '+additional.toLocaleString()+' more at this price would close the scenario gap.':''):'';
  });
  if (!(g.amount>0)) {preview.textContent='Enter a positive annual target.';return;}
  if (g.base && !(g.base.rate>0)) {preview.textContent='Enter the exchange rate to calculate shared income.';return;}
  preview.innerHTML=`<b>${money(a.monthly,currency)} monthly target</b>
    <small>${a.actual==null?'Current ARR unknown':money(a.actual,currency)+' ARR · '+esc(pct(a.percent))+' reached'}</small>
    ${g.checkpoint?`<small>Checkpoint · ${money(a.checkpoint,currency)} ARR</small>`:''}
    ${g.plans.length?mixBar(a)+`<small>Scenario · ${money(a.modeled,currency)} ARR · ${description(a.delta,currency)}</small>`:''}`;
}
