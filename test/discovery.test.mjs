import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {execFile,spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {run} from './harness.mjs';
import {enrich,titleOf,projectSource,sourceLabel,liveWork} from '../public/ui.js';
import {sessionGroups} from '../public/insights.js';
import {parsePS,terminalSignals} from '../lib/collector.mjs';
import {cleanSnapshot} from '../lib/network.mjs';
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
    cwd,cliSessionId:'f',createdAt:now-60000,lastActivityAt:now,model:'claude-sonnet-4',title:marker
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
  assert.equal(sessions.find(s=>s.tool==='Claude Code'&&s.kind==='desktop').model,'claude-sonnet-4');
  assert.equal(live.label,'Notebook search');
  assert.equal(live.action,'File edit');
  const analysis=analyzeAI(visible);
  assert.equal(analysis.total.tokens,200);
  assert.equal(analysis.total.edits,2);
  assert.equal(analysis.count,2);
  assert.equal(timeStats(visible).seconds,90);
}

test('source diagnostic prints only aggregate counts and does not create an index',t=>{
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'chedboard-doctor-')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const {env}=seed(root);
  const dir=path.join(root,'workspace');
  const result=spawnSync(process.execPath,['--no-warnings','scripts/doctor.mjs','--sources'],{
    env:{...env,CHEDBOARD_HOME:dir},encoding:'utf8'
  });
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/Claude Code · desktop\s+1 session.*1 with model/);
  assert.match(result.stdout,/Codex · CLI\s+1 session.*0 with model/);
  assert.match(result.stdout,/Codex · desktop\s+1 session.*1 with model/);
  assert.ok(!result.stdout.includes(root));
  assert.doesNotMatch(result.stdout,/demo-api|Notebook search|private-example-body|gpt-5|claude-sonnet/);
  assert.equal(fs.existsSync(dir),false);
});

test('desktop presence remains separate from terminal work and rejects helpers and unknown app names',()=>{
  const table=parsePS(`
  10 1 ?? 10 -1 01:00 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT
  11 1 ?? 11 -1 01:00 /Applications/Claude.app/Contents/MacOS/Claude
  12 1 ?? 12 -1 01:00 /Applications/Claude.app/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper
  13 1 ?? 13 -1 01:00 /Applications/Other.app/Contents/MacOS/ChatGPT
  14 1 ttys002 14 14 00:05 zsh`);
  const apps=[...table.values()].map(p=>p.desktop).filter(Boolean);
  assert.deepEqual(apps,['ChatGPT','Claude']);
  table.get(14).cwd=process.cwd();
  const signals=[];
  terminalSignals(table,(_,s)=>signals.push(s));
  assert.deepEqual(signals.map(s=>s.tool),['Terminal']);
  assert.equal(signals[0].model,undefined);
  const remote=cleanSnapshot({projects:[],desktopApps:[...apps,marker,'Claude',{},'<script>']});
  assert.deepEqual(remote.desktopApps,apps);
  assert.deepEqual(cleanSnapshot({projects:[]}).desktopApps,[]);
});

test('native CLI installations can report their binary path without the usual command alias',()=>{
  const table=parsePS(`
  101 1 ttys001 101 101 00:01 /opt/tools/claude/versions/2.0.1
  102 1 ttys002 102 102 00:10 /opt/tools/codex-aarch64-apple-darwin
  103 1 ttys003 103 103 00:01 /opt/tools/widget/versions/2.0.1
  104 1 ttys004 104 104 00:01 /opt/tools/codex-test`);
  assert.deepEqual([...table.values()].map(p=>p.tool),['Claude Code','Codex',undefined,undefined]);
});

test('a shell can stay open without concealing the last AI model or claiming its work',()=>{
  const shell={tool:'Terminal',kind:'cli',command:'zsh',state:'open',live:true};
  const ai={tool:'Claude Code',kind:'desktop',model:'claude-sonnet-4',state:'recorded',live:false};
  const p={id:'a',path:'~/Example',name:'example',sessions:[shell,ai],deviceInfo:{name:'Laptop'},liveCount:1,status:'Open'};
  const source=projectSource(p.sessions);
  assert.equal(source,ai);
  assert.match(sourceLabel(source,true),/Last · Sonnet 4/);
  assert.match(sessionGroups([p],new Set()),/Last AI · Claude Code · Sonnet 4/);
  assert.equal(liveWork(p),null);
  assert.equal(projectSource([shell]),shell);
  assert.doesNotMatch(sourceLabel(shell),/model|claude/i);
  const cmd={...shell,state:'busy',task:'Test server'};
  const busy={...ai,state:'busy',live:true};
  assert.equal(liveWork({sessions:[cmd,busy]}).session,busy);
  assert.equal(liveWork({sessions:[cmd,ai]}).session,cmd);
});

test('a Node CLI needs a matching Claude registration, not just a shared project folder',async()=>{
  await run(28788,async({root,post})=>{
    const env=isolatedHome(root);
    const cwd=path.join(root,'example');
    const dir=path.join(env.CLAUDE_CONFIG_DIR,'sessions');
    fs.mkdirSync(cwd);
    fs.mkdirSync(dir,{recursive:true});
    const child=spawn(process.execPath,['-e','setTimeout(()=>{},20000)'],{cwd,stdio:'ignore'});
    const exited=once(child,'exit');
    try {
      const pid=child.pid;
      fs.writeFileSync(path.join(env.PATH,'ps'),`#!/bin/sh\necho ' ${pid} 1 ttys005 ${pid} ${pid} 00:03 node'\n`);
      fs.writeFileSync(path.join(env.PATH,'lsof'),`#!/bin/sh\ncase "$*" in *cwd*) echo p${pid}; echo "n$HOME/example" ;; esac\n`);
      const register=fields=>fs.writeFileSync(path.join(dir,pid+'.json'),JSON.stringify({
        pid,cwd,status:'busy',updatedAt:Date.now(),sessionId:'node-cli',model:'claude-sonnet-4',...fields
      }));
      const scan=async fields=>{
        const state=await (await post(fields||{action:'refresh'})).json();
        const {sessions}=enrich(state);
        assert.equal(sessions.length,1);
        const live=sessions.filter(s=>s.live);
        assert.equal(live.length,1);
        return live[0];
      };
      assert.equal((await scan({action:'tracking',enabled:true})).tool,'Terminal');
      register({updatedAt:Date.now()-86400000});
      assert.equal((await scan()).tool,'Terminal');
      register({cwd:root});
      assert.equal((await scan()).tool,'Terminal');
      register({});
      const linked=await scan();
      assert.equal(linked.tool,'Claude Code');
      assert.equal(linked.model,'claude-sonnet-4');
      assert.equal(linked.state,'busy');
    } finally {
      child.kill();
      await exited;
    }
  },{environment:isolatedHome});
});

test('a fresh profile finds desktop models, Claude model changes and Codex without SQLite',async()=>{
  await run(28780,async({root,post})=>{
    const env=isolatedHome(root);
    const support=process.platform==='darwin'?path.join(root,'Library/Application Support'):env.XDG_CONFIG_HOME;
    const cwd=path.join(root,'Projects','Local Notes');
    fs.mkdirSync(cwd,{recursive:true});
    const file=(name,body)=>{
      fs.mkdirSync(path.dirname(name),{recursive:true});
      fs.writeFileSync(name,Array.isArray(body)?body.map(r=>JSON.stringify(r)+'\n').join(''):JSON.stringify(body));
      return name;
    };
    fs.writeFileSync(path.join(env.PATH,'ps'),"#!/bin/sh\nprintf '%s\\n' ' 700 1 ?? 700 -1 00:42 /Applications/Claude.app/Contents/MacOS/Claude' ' 710 1 ?? 710 -1 00:42 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT'\n");
    const timestamp=new Date().toISOString();
    const desktop=path.join(support,'Claude/claude-code-sessions/user');
    file(path.join(desktop,'local_first.json'),{originCwd:cwd,sessionId:'a',model:'claude-opus-4',lastActivityAt:timestamp,title:marker});
    file(path.join(desktop,'local_archived.json'),{cwd,sessionId:'b',model:marker,isArchived:true});
    file(path.join(support,'Claude/local-agent-mode-sessions/user/team/local_second.json'),{
      userSelectedFolders:[cwd],sessionId:'c',model:'claude-sonnet-4',lastActivityAt:timestamp
    });
    const message=model=>({type:'assistant',timestamp,message:{model,content:marker}});
    file(path.join(env.CLAUDE_CONFIG_DIR,'projects/test/desktop.jsonl'),[
      {type:'user',cwd,sessionId:'a',entrypoint:'cli',timestamp,message:{content:marker}}
    ]);
    const log=file(path.join(env.CLAUDE_CONFIG_DIR,'projects/test/example.jsonl'),[
      {type:'user',cwd,sessionId:'d',timestamp,message:{model:marker,content:marker}},message('claude-haiku-4')
    ]);
    const rolls=path.join(env.CODEX_HOME,'sessions','2026','01','20');
    const header={type:'session_meta',timestamp,payload:{id:'thread',cwd,source:'vscode',originator:'codex_work_desktop'}};
    file(path.join(rolls,'rollout-work.jsonl'),[header,{type:'turn_context',timestamp,payload:{model:'gpt-5.4'}},
      {type:'response_item',timestamp,payload:{model:marker,text:marker}},
      {type:'event_msg',timestamp,payload:{type:'task_started'}}]);
    file(path.join(rolls,'rollout-sub.jsonl'),[{...header,payload:{id:'sub',cwd,source:{subagent:{}}}}]);
    file(path.join(rolls,'rollout-ignore.jsonl'),[{...header,type:'user'}]);
    const scan=async fields=>(await post(fields||{action:'refresh'})).json();
    const state=await scan({action:'tracking',enabled:true});
    assert.deepEqual(state.warnings,[]);
    assert.deepEqual(state.devices[0].desktopApps,['ChatGPT','Claude']);
    const {sessions}=enrich(state);
    assert.equal(sessions.length,4);
    assert.equal(sessions.find(s=>s.model==='claude-opus-4').kind,'desktop');
    assert.deepEqual(sessions.map(s=>s.model).sort(),['claude-haiku-4','claude-opus-4','claude-sonnet-4','gpt-5.4']);
    assert.equal(sessions.find(s=>s.tool==='Codex').state,'busy');
    assert.ok(!JSON.stringify(state).includes(marker));
    fs.appendFileSync(log,JSON.stringify(message('claude-new'))+'\n');
    for (let i=0;i<60;i++) {
      await delay(40);
      const s=enrich(await scan()).sessions.find(row=>row.kind==='cli');
      if (!s.indexing && s.model==='claude-new') break;
      if (i===59) assert.fail('Updated assistant metadata was not retained after indexing');
    }
    const paused=await scan({action:'tracking',enabled:false});
    assert.deepEqual(paused.devices[0].desktopApps,[]);
    assert.deepEqual(paused.projects,[]);
  },{environment:isolatedHome});
});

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
