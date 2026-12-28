import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {changeRevenue} from '../lib/planning.mjs';
import {calculateRevenue,inPortfolio} from '../public/revenue.js';
import {analyze} from '../public/insights.js';
import {activeSeconds,timeStats} from '../public/time.js';
import {auditDuplicates,duplicateWatch,decideDuplicate} from '../lib/duplicates.mjs';
import {remember} from '../lib/history.mjs';
import {countUsage} from '../lib/collector.mjs';

test('annualizes Orchard once, separates estimates and computes checkpoint and target totals',()=>{
  const plans=[['Standard',25,'month',8,20],['Team',120,'year',5,30],['Archive',5,'month',10,60]]
    .map(([name,price,billing,checkpoint,count])=>({name,price,billing,checkpoint,count}));
  const base={name:'Orchard',monthly:1500,currency:'CAD',rate:1.25,asOf:'2024-01-01'};
  const form={amount:48000,due:'2028-01-01',checkpoint:'2025-01-01',plans,base};
  const goal=changeRevenue(form,[]);
  const calc=calculateRevenue(goal,new Date(2024,0,1));
  assert.equal(calc.actual,14400);
  assert.equal(calc.gap,33600);
  assert.equal(calc.checkpoint,18000);
  assert.equal(calc.modeled,27600);
  assert.ok(calc.pace>58 && calc.pace<59);
  assert.equal(calculateRevenue({...goal,base:null}).actual,null);
  assert.equal(calculateRevenue({...goal,base:null,mrr:0}).actual,0);
  assert.equal(calculateRevenue({...goal,mrr:100000}).gap,0);
  assert.equal(inPortfolio({path:'~/Dev/Orchard/app'},base),true);
  assert.equal(inPortfolio({path:'~/Dev/Orchard2/app'},base),false);
  assert.throws(()=>changeRevenue({...form,amount:0},[]));
  assert.throws(()=>changeRevenue({...form,base:{...base,rate:0}},[]));
  assert.throws(()=>changeRevenue({...form,checkpoint:'2032-01-01'},[]));
  assert.throws(()=>changeRevenue({...form,plans:[{...plans[0],count:1.2}]},[]));
});
test('ARR milestones rank higher only when there is a target',()=>{
  const projects=[{id:'p',path:'~/p',name:'project',sessions:[],milestones:[
    {title:'Build',status:'open',effort:'medium',importance:'high'},
    {title:'Test',status:'open',effort:'medium',arr:true}]}];
  assert.equal(analyze(projects,null).ready[0].m.title,'Build');
  assert.equal(analyze(projects,null,new Date(),{amount:48000}).ready[0].m.title,'Test');
});
test('deduplicates overlapping time and leaves untimed output out of active-hour rates',()=>{
  const end=Math.floor(Date.now()/1000);
  assert.equal(activeSeconds([[50,80],[10,55],[20,30]],40),40);
  const s=(active,output)=>({accounting:{models:[{active,output,edits:2}]}});
  const a=timeStats([{sessions:[s([[end-3600,end-900]],40),s([[end-1800,end]],60),s(undefined,800),
    {tool:'Terminal',active:[[end-4200,end-2400]]}]}]);
  assert.equal(a.seconds,4200);
  assert.equal(a.ai,3600);
  assert.equal(a.editsPerHour,4);
  assert.equal(a.outputPerHour,100);
  assert.equal(a.timed,2);
});
test('terminal sampling requires nearby busy observations and ignores server ports',()=>{
  const snap=(t,state,ports,history)=>{
    const session={id:'s',pid:1,state,ports,kind:'cli',tool:'Terminal'};
    return remember({projects:[{path:'~/example',sessions:[session]}],warnings:[]},history,t*1000);
  };
  let h=snap(100,'busy',[]);
  h=snap(115,'busy',[],h);
  h=snap(130,'open',[],h);
  h=snap(145,'busy',[],h);
  h=snap(160,'busy',[3000],h);
  h=snap(300,'busy',[],h);
  assert.deepEqual(h['~/example:s'].session.active,[[100,115]]);
});
test('task boundaries, long idle gaps and appended log lines produce bounded time intervals',async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ched-time-'));
  try {
    const file=path.join(tmp,'time.jsonl');
    const row=(type,t)=>JSON.stringify({timestamp:(1700000000+t)*1000,type:'event_msg',payload:{type}})+'\n';
    fs.writeFileSync(file,row('task_started',0)+row('token_count',150));
    const first=await countUsage(file,{},'codex','gpt-6-astra');
    fs.appendFileSync(file,row('task_complete',200)+row('task_started',300)+row('token_count',630)+row('task_complete',680));
    const second=await countUsage(file,first,'codex','gpt-6-astra');
    assert.equal(activeSeconds(second.models[0].active),250);
  }finally {fs.rmSync(tmp,{recursive:true});}
});
test('automatic audit requires Git evidence, avoids protected projects and respects manual ungrouping',()=>{
  const project=(id,opts={})=>({id,name:'similar',path:'~/'+id+'/similar',sessions:[],device:'local',...opts});
  const state={automatic:true,projects:{}};
  const projects=[project('a',{origin:'same'}),project('b',{origin:'same'}),project('c'),project('d',{origin:'same',alias:'Keep'})];
  const model={projects,devices:[{id:'local',online:true}],duplicates:duplicateWatch(projects,state)};
  assert.ok(auditDuplicates(state,model));
  assert.deepEqual(state.groups,[['a','b']]);
  assert.deepEqual(state.autoRoots,['a']);
  decideDuplicate(state,model,{operation:'ungroup',id:'a'});
  model.duplicates=duplicateWatch(projects,state);
  assert.equal(auditDuplicates(state,model),false);
  assert.deepEqual(state.groups,[]);
});
