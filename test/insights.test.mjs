import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {analyze,calculate,progress,usage,remaining} from '../public/insights.js';
import {titleOf,groupSessions,taskOf,currentWork,enrich} from '../public/ui.js';
import {changeGoal,changeMilestones,readEstimate} from '../lib/planning.mjs';
import {countClaudeUsage,countUsage,priceUsage} from '../lib/collector.mjs';

const project=(id,opts={})=>({id,name:'shipping-api',path:'~/Dev/shipping-api',milestones:[],sessions:[],device:'local',...opts});
const step=(title,opts={})=>({id:title,title,status:'open',effort:'medium',due:'',...opts});
test('completion, editing, reopening, invalid dates and unplanned folders',()=>{
  assert.equal(progress(project('a')).percent,null);
  const initial=changeMilestones([],step('Draft'));
  const second=changeMilestones(initial,step('Release',{status:'blocked',blocker:'Review'}));
  const done=changeMilestones(second,{operation:'status',milestoneId:initial[0].id,status:'done'});
  assert.equal(progress({milestones:done}).percent,50);
  assert.ok(done[0].completedAt);
  assert.equal(changeMilestones(done,{operation:'status',milestoneId:done[0].id,status:'open'})[0].completedAt,null);
  assert.equal(changeMilestones(done,{operation:'remove',milestoneId:done[1].id}).length,1);
  assert.throws(()=>changeMilestones(done,step('Oops',{due:'2026-02-29'})));
  assert.throws(()=>changeGoal({title:'Launch',projects:['unknown']},[]));
  assert.equal(remaining('2026-08-01',new Date(2026,6,31,23)),1);
});
test('goal fit ranks direct links, handles word matches, and separates blocked and finished work',()=>{
  const work=[project('a',{milestones:[step('Beta'),step('Stuck',{status:'blocked',due:'2025-12-01'})]}),
    project('b',{milestones:[step('Build portfolio'),step('Live',{status:'done'})]}),
    project('c',{milestones:[step('Fix spelling',{effort:'small'})]}),project('d')];
  const g=changeGoal({title:'Publish my portfolio',projects:['a'],due:'2027-01-01'},work);
  const a=analyze(work,g,new Date(2026,11,27));
  assert.deepEqual(a.ready.map(x=>x.m.title),['Beta','Build portfolio','Fix spelling']);
  assert.equal(a.ready[0].days,5);
  assert.match(a.ready[1].reasons[0],/portfolio/);
  assert.equal(a.blocked.length,1);
  assert.equal(a.overdue.length,1);
  assert.equal(a.done.length,1);
  assert.equal(a.unplanned.length,1);
});
test('income is weighted by likelihood, entered token rate is optional, missing hours yield no hourly estimate',()=>{
  const e=readEstimate({income:1000,likelihood:80,hours:5,rate:40,expenses:10,tokenRate:2,futureTokens:5});
  const v=calculate(e,2000000);
  assert.deepEqual(v,{expected:800,labor:200,ai:14,cost:224,net:576,hourly:115.2});
  assert.equal(calculate({...e,tokenRate:null},2000000).ai,null);
  assert.equal(calculate({...e,hours:0},100).hourly,null);
  assert.throws(()=>readEstimate({...e,likelihood:110}));
  assert.throws(()=>readEstimate({...e,expenses:-1}));
});
test('sessions group by device-specific project identity, keep a running task and respect custom names',()=>{
  const a=project('a',{sessions:[{id:'1',tool:'Codex',label:'Prepare beta',state:'busy',updated:1,tokens:180},
    {id:'2',tool:'Terminal',state:'open',tty:'ttys002',updated:2}]});
  const b=project('b',{device:'remote',alias:'My API',sessions:[{id:'3',state:'busy',tool:'Codex',updated:3}]});
  const data=enrich({projects:[a,b],devices:[{id:'local',online:true},{id:'remote',online:false}]});
  const groups=groupSessions(data.sessions,data.lookup);
  assert.equal(groups.length,2);
  assert.equal(groups.find(g=>g.id==='a').liveCount,2);
  assert.equal(titleOf(data.visible[0]),'Shipping API');
  assert.equal(titleOf(data.visible[1]),'My API');
  assert.equal(currentWork(data.visible[0]),'Prepare beta');
  assert.equal(currentWork(data.visible[1]),'');
  assert.equal(taskOf(a,{task:'Custom task',label:'Default task'}),'Custom task');
  assert.deepEqual(usage({sessions:data.sessions}),{tokens:180,all:2,covered:1,pending:0,usd:0,priced:0,cached:0,classified:0});
});
test('API-equivalent rates count cached and uncached input separately, leave unknown models unpriced',()=>{
  const c=priceUsage('codex','gpt-6.3-astra',{input_tokens:100000,cached_input_tokens:90000,output_tokens:1000});
  assert.equal(c.total,101000);
  assert.equal(c.usd,.156);
  const a=priceUsage('claude','claude-opus-5-6',{input_tokens:1000,cache_read_input_tokens:100000,output_tokens:2000,cache_creation_input_tokens:2000});
  assert.equal(a.usd,.074);
  assert.equal(a.total,105000);
  assert.equal(priceUsage('claude','unlisted',{input_tokens:100}).priced,0);
  assert.equal(calculate({income:0,likelihood:0,hours:0,rate:40,expenses:0,tokenRate:1,futureTokens:3,includeHistory:false},1000000).ai,3);
});
test('Codex accounting does not count the same response in multiple event formats',async()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'chedboard-tokens-'));
  try {
    const file=path.join(folder,'events.jsonl');
    const u={input_tokens:10000,cached_input_tokens:5000,output_tokens:2000};
    const records=[{type:'token_usage_record',payload:{model:'gpt-6.3-astra',usage:u,thread_token_usage:{total_tokens:12000}}},
      {type:'event_msg',payload:{type:'token_count',info:{total_token_usage:{total_tokens:12000},last_token_usage:u}}}];
    fs.writeFileSync(file,records.map(x=>JSON.stringify({...x,timestamp:new Date().toISOString()})+'\n').join(''));
    const result=await countUsage(file,{},'codex');
    assert.equal(result.total,12000);
    assert.equal(result.accounting.usd,0.122);
    assert.equal(Object.values(result.days)[0].tokens,12000);
  } finally {fs.rmSync(folder,{recursive:true});}
});
test('Claude token accounting deduplicates messages, resumes after partial lines and resets on truncation',async()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ched-usage-'));
  try {
    const file=path.join(folder,'input.jsonl');
    const msg=id=>JSON.stringify({type:'assistant',message:{id,content:'not exported',usage:{input_tokens:5,output_tokens:3,cache_read_input_tokens:10,cache_creation_input_tokens:8}}})+'\n';
    fs.writeFileSync(file,msg('1')+msg('1')+msg('2').slice(0,20));
    const cache=await countClaudeUsage(file);
    assert.equal(cache.total,26);
    assert.ok(!JSON.stringify(cache).includes('not exported'));
    fs.appendFileSync(file,msg('2').slice(20)+msg('1'));
    const next=await countClaudeUsage(file,cache);
    assert.equal(next.total,52);
    fs.writeFileSync(file,msg('new'));
    assert.equal((await countClaudeUsage(file,next)).total,26);
  } finally {fs.rmSync(folder,{recursive:true});}
});
