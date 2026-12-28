import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {countUsage,groupProjects,remoteId} from '../lib/collector.mjs';
import {cleanSnapshot} from '../lib/network.mjs';
import {duplicateWatch,decideDuplicate} from '../lib/duplicates.mjs';
import {enrich,groupSessions,taskOf} from '../public/ui.js';
import {analyzeAI} from '../public/analysis.js';
import {usage} from '../public/insights.js';
import {run} from './harness.mjs';

const project=(id,name,opts={})=>({id,name,path:'~/'+id+'/'+name,device:'local',sessions:[],...opts});
const devices=[{id:'local',name:'Desk',online:true},{id:'away',name:'Laptop',online:false}];

test('remote matching handles credentialed URLs, worktrees, local paths and legacy agents',()=>{
  const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ched-remote-')));
  try {
    const web='https://' + ['example','unpublished'].join(':') + '@GitHub.com/Org/Repo.git/?auth=unpublished';
    assert.equal(remoteId(web),remoteId('git@github.com:org/repo.git'));
    assert.equal(remoteId(web),remoteId('ssh://git@github.com:22/org/repo'));
    assert.notEqual(remoteId(web),remoteId('git@github.com:someone/repo'));
    assert.equal(remoteId('../private'),undefined);
    fs.mkdirSync(path.join(tmp,'.git/worktrees/second'),{recursive:true});
    fs.writeFileSync(path.join(tmp,'.git/config'),'[remote "upstream"]\nurl = https://other.test/wrong\n[remote "origin"]\n url = '+web);
    const second=path.join(tmp,'second');
    fs.mkdirSync(second);
    fs.writeFileSync(path.join(second,'.git'),'gitdir: ../.git/worktrees/second');
    fs.writeFileSync(path.join(tmp,'.git/worktrees/second/commondir'),'../..');
    const projects=groupProjects([],[tmp,second]);
    assert.equal(projects[0].origin,remoteId(web));
    assert.equal(projects[0].origin,projects[1].origin);
    assert.equal(projects[0].gitDir,projects[1].gitDir);
    assert.doesNotMatch(JSON.stringify(projects),/unpublished|github\.com/i);
    const clean=cleanSnapshot({projects:[...projects,{name:'x',path:'/x',origin:web,sessions:[]}]});
    assert.equal(clean.projects[0].origin,projects[0].origin);
    assert.equal(clean.projects[2].origin,undefined);
    assert.equal(clean.modelReports,false);
  } finally {fs.rmSync(tmp,{recursive:true});}
});

test('watch ignores generic and generated folders, favors Git evidence and remembers reversible choices',()=>{
  const state={projects:{}};
  const projects=[project('one','Personal.Api',{origin:'abc'}),project('two','personal-api copy',{device:'away'}),
    project('three','renamed',{origin:'abc',device:'away'}),project('four','personalapi',{hidden:true}),
    project('five','dashboard'),project('six','Dashboard'),project('chat','PersonalApi',{path:'~/Examples/Codex/2024-01-10/PersonalApi'})];
  const model=()=>({projects,duplicates:duplicateWatch(projects,state)});
  const act=(operation,id,other)=>decideDuplicate(state,model(),{operation,id,other});
  assert.equal(model().duplicates.pending.length,2);
  assert.equal(model().duplicates.pending[0].type,'origin');
  assert.throws(()=>act('group','one','five'));
  act('separate','one','two');
  assert.equal(model().duplicates.pending.length,1);
  act('reopen','two','one');
  act('group','two','one');
  assert.deepEqual(state.groups,[['two','one']]);
  assert.equal(model().duplicates.pending.length,1);
  act('group','two','three');
  assert.equal(model().duplicates.pending.length,0);
  act('ungroup','two');
  assert.equal(model().duplicates.pending.length,2);
});

test('groups preserve source devices, separate terminals, goal links, offline state and unique usage',()=>{
  const shared={id:'abc',state:'recorded',tool:'Codex',updated:3,tokens:500};
  const terminal={id:'service',tool:'Terminal',state:'open',updated:2};
  const projects=[project('a','sample1',{sessions:[shared,terminal]}),
    project('b','sample1',{device:'away',sessions:[{...shared,state:'busy',tokens:600},terminal],milestones:[{title:'Publish'}]})];
  const base={devices,projects,goal:{projects:['b']},duplicates:{groups:[['a','b']],pending:[],separate:[]}};
  const data=enrich(base);
  assert.equal(data.visible.length,1);
  assert.equal(data.visible[0].status,'Idle');
  assert.equal(data.visible[0].milestones.length,1);
  assert.deepEqual(data.goal.projects,['a']);
  assert.equal(data.sessions.length,3);
  assert.equal(data.sessions.filter(s=>s.live).length,1);
  assert.equal(usage({sessions:data.sessions}).tokens,600);
  assert.equal(groupSessions(data.sessions,data.lookup).length,1);
  const active=enrich({...base,devices:devices.map(d=>({...d,online:true})),projects:[projects[0],{...projects[1],branch:'work'}]});
  assert.equal(active.visible[0].status,'Running');
  assert.equal(taskOf(active.visible[0],active.sessions.find(s=>s.tool==='Codex')),'Branch · Work');
  assert.equal(enrich({...active,devices:devices.map(d=>({...d,online:false}))}).visible[0].status,'Offline');
});

test('model switches, cached totals and completed edits survive incremental indexing with no content exported',async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ched-ai-'));
  try {
    const file=path.join(tmp,'test.jsonl');
    const line=(type,payload)=>JSON.stringify({type,payload,timestamp:new Date().toISOString()})+'\n';
    const record=(model,total)=>line('token_usage_record',{model,thread_token_usage:{total_tokens:total},usage:{input_tokens:90,output_tokens:10}});
    const edit=(id,status)=>line('event_msg',{type:'item_completed',item:{type:'FileChange',id,status,changes:'secret'}});
    fs.writeFileSync(file,record('gpt-6-astra',100)+edit('id1','completed')+edit('id2','failed'));
    const prev=await countUsage(file,{},'codex');
    fs.appendFileSync(file,line('event_msg',{type:'patch_apply_end',success:true,call_id:'id1'})+record('gpt-6.3-astra',200)+edit('id3','completed'));
    const result=await countUsage(file,prev,'codex');
    assert.deepEqual(result.models.map(m=>[m.name,m.edits,m.output,m.total]),[['gpt-6-astra',1,10,100],['gpt-6.3-astra',1,10,100]]);
    assert.ok(!JSON.stringify(result).includes('secret'));
    const sessions=[{tool:'Codex',tokens:200,accounting:{...result.accounting,models:result.models},model:result.model},
      {tool:'Codex',tokens:50,model:'gpt-6-astra'},{tool:'Codex',tokens:70},{tool:'Terminal'}];
    const report=cleanSnapshot({projects:[project('one','myProject',{sessions})],modelReports:true});
    const a=analyzeAI(report.projects);
    assert.equal(report.modelReports,true);
    assert.equal(a.count,2);
    assert.equal(a.named,2);
    assert.equal(a.total.sessions,3);
    assert.equal(a.total.edits,2);
    assert.equal(a.total.tokens,320);
    assert.equal(a.total.estimated,50);
    assert.equal(a.total.output,20);
    assert.equal(a.models.reduce((s,r)=>s+r.tokens,0),320);
    const message=(type,content)=>JSON.stringify({type,message:{content,model:'claude-opus-5-5',id:'msg',usage:{input_tokens:1,output_tokens:1}}})+'\n';
    fs.writeFileSync(file,message('assistant',[{type:'tool_use',name:'Write',id:'a'},{type:'tool_use',name:'Edit',id:'b'}]));
    const pending=await countUsage(file);
    assert.equal(pending.models[0].edits,0);
    const done={type:'tool_result',tool_use_id:'a',is_error:false};
    fs.appendFileSync(file,message('user',[done,done,{type:'tool_result',tool_use_id:'b',is_error:true}]));
    const result2=await countUsage(file,pending);
    assert.equal(result2.models[0].edits,1);
    assert.equal(result2.models[0].total,2);
  } finally {fs.rmSync(tmp,{recursive:true});}
});

test('dashboard decisions persist, allow editing grouped milestones and restore both originals',async()=>{
  await run(48757,async({root,post,base})=>{
    const act=async fields=>(await post(fields)).json();
    const add=async name=>{
      const folder=path.join(root,name);
      fs.mkdirSync(folder);
      return (await act({action:'add',path:folder})).added;
    };
    const a=await add('review-dash');
    const b=await add('review-dash-copy');
    const step=await act({action:'milestone',id:b,title:'Launch',effort:'small',status:'open'});
    const milestoneId=step.projects.find(p=>p.id===b).milestones[0].id;
    const group=await act({action:'duplicate',operation:'group',id:a,other:b});
    assert.deepEqual(group.duplicates.groups,[[a,b]]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'settings.json'))).groups,[[a,b]]);
    const next=await act({action:'milestone',operation:'status',id:a,milestoneId,status:'done'});
    assert.equal(enrich(next).lookup.get(a).milestones[0].status,'done');
    await act({action:'duplicate',operation:'ungroup',id:a});
    const ungrouped=enrich(await(await fetch(base+'/api/dashboard')).json());
    assert.equal(ungrouped.lookup.get(b).milestones[0].status,'done');
    assert.equal(ungrouped.lookup.get(a).milestones.length,0);
    assert.equal((await post({action:'rename-device',id:'local',name:'  '})).status,400);
  });
});
