import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {execFile,spawnSync} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {run} from './harness.mjs';
import {enrich,titleOf} from '../public/ui.js';
import {analyzeAI} from '../public/analysis.js';
import {timeStats} from '../public/time.js';

// Use the production readers in a fresh home. No inherited app directories or host processes.
function isolatedHome(root) {
  const bin=path.join(root,'bin');
  fs.mkdirSync(bin,{recursive:true});
  for (const tool of ['ps','lsof']) fs.writeFileSync(path.join(bin,tool),'#!/bin/sh\nexit 0\n',{mode:0o700});
  return {HOME:root,PATH:bin,CODEX_HOME:path.join(root,'codex-data')+'/',
    CLAUDE_CONFIG_DIR:path.join(root,'claude-data'),XDG_CONFIG_HOME:path.join(root,'config'),
    XDG_DATA_HOME:path.join(root,'app-data')};
}
test('doctor checks setup without creating a workspace or printing private paths',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'chedboard-check-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const runCheck=dir=>spawnSync(process.execPath,['--no-warnings','scripts/doctor.mjs'],{
    env:{HOME:root,PATH:process.env.PATH,CHEDBOARD_HOME:dir},encoding:'utf8'
  });
  const profile=path.join(root,'example-profile');
  const fresh=runCheck(profile);
  assert.equal(fresh.status,0,fresh.stdout);
  assert.match(fresh.stdout,/OK  Built-in SQLite/);
  assert.deepEqual(fs.readdirSync(root),[]);
  fs.writeFileSync(profile,'untouched');
  const blocked=runCheck(profile);
  assert.equal(blocked.status,1);
  assert.match(blocked.stdout,/ERROR  Private workspace storage/);
  assert.ok(!blocked.stdout.includes(root));
  assert.equal(fs.readFileSync(profile,'utf8'),'untouched');
});

const marker='private-example-body';
function seed(root) {
  const env=isolatedHome(root);
  const now=Date.now()-1000;
  const ts=seconds=>new Date(now-seconds*1000).toISOString();
  const file=(name,text)=>{
    fs.mkdirSync(path.dirname(name),{recursive:true});
    fs.writeFileSync(name,typeof text==='string'?text:JSON.stringify(text));
    return name;
  };
  const lines=rows=>rows.map(row=>JSON.stringify(row)+'\n').join('');
  function db(name,create,insert,rows) {
    fs.mkdirSync(path.dirname(name),{recursive:true});
    const handle=new DatabaseSync(name);
    try {
      handle.exec(create);
      const stmt=handle.prepare(insert);
      for (const row of rows) stmt.run(...row);
    } finally {handle.close();}
  }
  const folder=path.join(root,'Projects','demo-api'),cwd=path.join(folder,'client');
  fs.mkdirSync(cwd,{recursive:true});
  file(path.join(folder,'.git/HEAD'),'ref: refs/heads/feature/notes\n');
  file(path.join(folder,'.git/config'),'[remote "origin"]\n url = https://example.org/fictional/notebook.git\n');
  const rollout=file(path.join(env.CODEX_HOME,'sessions','first.jsonl'),lines([
    {type:'event_msg',timestamp:ts(90),payload:{type:'task_started'}},
    {type:'turn_context',timestamp:ts(60),payload:{model:'gpt-5.4'}},
    {type:'token_usage_record',timestamp:ts(10),payload:{model:'gpt-5.4',thread_token_usage:{total_tokens:120},
      usage:{input_tokens:100,cached_input_tokens:20,output_tokens:20}}},
    {type:'event_msg',timestamp:ts(0),payload:{type:'patch_apply_end',success:true,call_id:'a',body:marker}}
  ]));
  db(path.join(env.CODEX_HOME,'state_1.sqlite'),
    'CREATE TABLE threads (id,cwd,source,originator,created_at,updated_at,rollout_path,tokens_used,model,archived,name,first_user_message)',
    'INSERT INTO threads VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[
      ['a',cwd,'app','desktop',now-90000,now,rollout,120,'gpt-5.4',0,'Notebook search',marker],
      ['b',folder,'cli','tui',now-90000,now,null,0,null,0,marker,marker],
      ['c',folder,'app','desktop',now,now,null,300,null,1,null,marker],
      ['d',folder,'{"subagent":{}}','app',now,now,null,300,null,0,null,marker]
    ]);
  const claude=file(path.join(env.CLAUDE_CONFIG_DIR,'projects/sample/first.jsonl'),lines([
    {type:'user',cwd,entrypoint:'cli',sessionId:'e',timestamp:ts(70),message:{content:marker}},
    {type:'assistant',timestamp:ts(20),message:{id:'msg1',model:'claude-sonnet-4',
      content:[{type:'tool_use',id:'edit1',name:'Edit',input:marker}],usage:{input_tokens:60,output_tokens:20}}},
    {type:'user',timestamp:ts(5),message:{content:[{type:'tool_result',tool_use_id:'edit1',content:marker}]}}
  ]));
  const support=process.platform==='darwin'?path.join(root,'Library/Application Support'):env.XDG_CONFIG_HOME;
  file(path.join(support,'Claude/claude-code-sessions/account/work/local_sample.json'),{
    cwd,cliSessionId:'f',createdAt:now-60000,lastActivityAt:now
  });
  const uri=pathToFileURL(cwd).href;
  for (const app of ['Cursor','Windsurf']) file(path.join(support,app,'User/workspaceStorage/sample/workspace.json'),{folder:uri});
  file(path.join(root,'.gemini/projects.json'),{projects:{[cwd]:'sample'}});
  file(path.join(root,'.gemini/tmp/sample/chats/session-first.json'),{sessionId:'g',startTime:ts(91),lastUpdated:ts(0)});
  db(path.join(root,'.gemini/antigravity/conversation_summaries.db'),
    'CREATE TABLE conversation_summaries (conversation_id,workspace_uris,last_modified_time)',
    'INSERT INTO conversation_summaries VALUES (?,?,?)',[['h',JSON.stringify([uri]),now]]);
  db(path.join(env.XDG_DATA_HOME,'opencode/opencode.db'),
    'CREATE TABLE session (id,directory,time_created,time_updated,parent_id,time_archived)',
    'INSERT INTO session VALUES (?,?,?,?,?,?)',[['i',cwd,now-60000,now,null,null]]);
  return {env,claude};
}

function checkSources(state) {
  assert.deepEqual(state.warnings,[]);
  assert.doesNotMatch(JSON.stringify(state),/private-example-body|fictional\/notebook\.git|first\.jsonl/);
  const {visible,sessions}=enrich(state);
  assert.equal(visible.length,1);
  assert.equal(titleOf(visible[0]),'Demo API');
  assert.equal(visible[0].branch,'feature/notes');
  assert.equal(visible[0].path,'~/Projects/demo-api');
  assert.deepEqual(sessions.map(s=>s.tool+'/'+s.kind).sort(),[
    'Antigravity/desktop','Claude Code/cli','Claude Code/desktop','Codex/cli','Codex/desktop',
    'Cursor/desktop','Gemini/cli','OpenCode/cli','Windsurf/desktop'
  ]);
  const live=sessions.find(s=>s.tool==='Codex'&&s.live);
  assert.equal(live.label,'Notebook search');
  assert.equal(live.action,'File edit');
  const analysis=analyzeAI(visible);
  assert.equal(analysis.total.tokens,200);
  assert.equal(analysis.total.edits,2);
  assert.equal(analysis.count,2);
  assert.equal(timeStats(visible).seconds,90);
}

test('opting in reads real database and log formats, updates usage and survives a restart',async()=>{
  await run(28772,async({root,post,restart,base})=>{
    const {claude}=seed(root);
    const get=async()=>(await fetch(base+'/api/dashboard')).json();
    const act=async fields=>{
      const response=await post(fields);
      assert.ok(response.ok);
      return response.json();
    };
    const indexed=async()=>{
      for (let i=0;i<60;i++) {
        const data=await act({action:'refresh'});
        if (!data.projects.some(p=>p.sessions.some(s=>s.indexing))) return data;
        await delay(50);
      }
      assert.fail('Sample usage indexing did not finish');
    };
    assert.deepEqual((await get()).projects,[]);
    await act({action:'tracking',enabled:true});
    const data=await indexed();
    checkSources(data);
    const {id}=data.projects[0];
    await act({action:'edit',id,alias:'Pocket Notes',starred:true});
    await act({action:'tracking',enabled:false});
    assert.deepEqual((await get()).projects,[]);
    fs.appendFileSync(claude,JSON.stringify({type:'assistant',timestamp:new Date().toISOString(),
      message:{id:'msg2',model:'claude-sonnet-4',usage:{input_tokens:10,output_tokens:5}}})+'\n');
    await restart();
    assert.equal((await get()).tracking,false);
    await act({action:'tracking',enabled:true});
    const updated=await indexed();
    assert.equal(analyzeAI(enrich(updated).visible).total.tokens,215);
    assert.equal(updated.projects[0].alias,'Pocket Notes');
    await restart();
    assert.equal(analyzeAI(enrich(await indexed()).visible).total.tokens,215);
    const cache=path.join(root,'.local/share/chedboard/usage.json');
    assert.ok(!fs.readFileSync(cache,'utf8').includes(marker));
  },{environment:isolatedHome});
});

test('a downloaded companion can report actual projects, activity and indexed usage over HTTPS',async()=>{
  await run(28776,async({root,base,post})=>{
    const {env}=seed(path.join(root,'laptop'));
    const info=await (await post({action:'connect',host:'127.0.0.1',name:'Other laptop'})).json();
    assert.ok(info.paired,info.error);
    const response=await post({id:info.paired},'/api/companion');
    assert.ok(response.ok);
    const agent=path.join(root,'companion.mjs');
    fs.writeFileSync(agent,await response.text(),{mode:0o600});
    await promisify(execFile)(process.execPath,['--no-warnings',agent,'--once'],{env,timeout:15000});
    const state=await (await fetch(base+'/api/dashboard')).json();
    assert.equal(state.projects[0].device,info.paired);
    checkSources(state);
  });
});
