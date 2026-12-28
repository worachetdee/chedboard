import {test} from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {parsePS,terminalSignals,groupProjects} from '../lib/collector.mjs';
import {remember} from '../lib/history.mjs';
import {cleanSnapshot} from '../lib/network.mjs';
import {enrich,esc,trend} from '../public/ui.js';

test('one foreground CLI with ports from its child processes, and one independent server',()=>{
  const now=Date.now();
  const rows=parsePS(`
 111 1 ttys001 111 222 01-12:00:00 -zsh
 222 111 ttys001 222 222 03:05 npm run dev
 223 222 ttys001 222 222 02:59 /usr/bin/node
 333 1 ?? 333 -1 05:11:22 python3
 444 1 pts/0 444 444 01:33 /usr/bin/fish
 555 1 ttys012 555 555 05:41 /usr/local/bin/codex`,now);
  for (const p of rows.values()) p.cwd=process.cwd();
  assert.equal(rows.get(222).start, now-185000);
  assert.equal(rows.get(111).start, now-36*3600_000);
  rows.get(223).ports.push(3000);
  rows.get(333).ports.push(4000);
  const signals=[];
  terminalSignals(rows,(cwd,s)=>signals.push({...s,cwd}));
  assert.equal(signals.length,4);
  assert.equal(signals[0].command,'npm');
  assert.deepEqual(signals[0].ports,[3000]);
  assert.equal(signals[1].state,'open');
  assert.equal(signals[2].tool,'Codex');
  assert.equal(signals[3].kind,'server');
  assert.equal(signals[3].pid,333);
});

test('group by folder, merge an active tool with the matching session, retain distinct parallel sessions',()=>{
  const cwd=process.cwd(),start=Date.now()-1000;
  const session={tool:'Claude Code',cwd,kind:'cli',id:'a',start,updated:Date.now()};
  const projects=groupProjects([session,{...session,id:'b'},{...session,state:'open',pid:1234,tty:'ttys000'}],[cwd]);
  assert.equal(projects.length,1);
  assert.equal(projects[0].sessions.length,2);
  assert.equal(projects[0].sessions.filter(s=>s.pid).length,1);
  assert.equal(projects[0].manual,true);
  assert.ok(!JSON.stringify(projects).includes('sessionId'));
});

test('do not publish raw prompts, secrets, or extra fields from another machine',()=>{
  const cleaned=cleanSnapshot({projects:[{name:'a',path:'~/a',prompt:'secret',sessions:[
    {tool:'Terminal',command:'node',id:'cli',state:'busy',ports:[0,8888,'abc',null,70000],message:'secret'},
    {tool:'<script>',pid:'evil',id:'x"><script>',state:'fake',kind:'shell'}
  ]}]});
  const sessions=cleaned.projects[0].sessions;
  assert.deepEqual(sessions[0].ports,[8888]);
  assert.equal(sessions[1].tool,'Terminal');
  assert.equal(sessions[1].state,'recorded');
  assert.equal(sessions[1].pid,undefined);
  assert.match(sessions[1].id,/^[a-zA-Z0-9_-]+$/);
  assert.ok(!JSON.stringify(cleaned).includes('secret'));
  assert.throws(()=>cleanSnapshot({projects:[{name:'bad'}]}));
  assert.equal(esc('a<b>"&'),'a&lt;b&gt;&quot;&amp;');
});

test('terminal records transition to past, expire, and never count as live when a device goes offline',()=>{
  const now=Date.now();
  const project={id:'a',name:'a',path:'~/a',device:'laptop',sessions:[{id:'one',pid:1,state:'busy',kind:'cli',ports:[3000],updated:now}]};
  const snap={projects:[project],warnings:[]};
  const history=remember(snap,{},now);
  const online=enrich({...snap,devices:[{id:'laptop',online:true}]});
  assert.equal(online.visible[0].status,'Running');
  assert.equal(online.sessions[0].live,true);
  const offline=enrich({...snap,devices:[{id:'laptop',online:false}]});
  assert.equal(offline.visible[0].status,'Offline');
  assert.equal(offline.sessions[0].live,false);
  const next={projects:[],warnings:[]};
  remember(next,history,now+50000);
  assert.equal(next.projects[0].sessions[0].state,'recorded');
  const end={projects:[],warnings:[]};
  remember(end,history,now+31*86400000);
  assert.equal(end.projects.length,0);
  assert.deepEqual(trend([{sessions:[{start:now,updated:now},{updated:now}]}],1,2),[0,1]);
});

test('temporary manual directories and worktree references resolve without executing Git',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'chedboard-unit-'));
  try {
    fs.mkdirSync(path.join(tmp,'meta'));
    fs.writeFileSync(path.join(tmp,'meta','HEAD'),'ref: refs/heads/my-branch\n');
    fs.writeFileSync(path.join(tmp,'.git'),'gitdir: meta');
    const projects=groupProjects([], [fs.realpathSync(tmp)]);
    assert.equal(projects[0].branch,'my-branch');
  } finally {fs.rmSync(tmp,{recursive:true});}
});
