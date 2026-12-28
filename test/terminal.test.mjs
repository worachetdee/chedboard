import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import {run} from './harness.mjs';

const hasPty=spawnSync('python3',['-c','import pty']).status===0;
test('live terminal and port become a past session when a command exits', {skip:!hasPty}, async()=>{
  await run(48755,async({root,post})=>{
    const cwd=fs.realpathSync(root);
    const added=await (await post({action:'add',path:cwd})).json();
    assert.ok((await post({action:'tracking',enabled:true})).ok);
    const scan=async()=>{
      const response=await (await post({action:'refresh'})).json();
      return response.projects.find(p=>p.id===added.added);
    };
    const program=`
      import http from 'node:http';
      import fs from 'node:fs';
      const svc=http.createServer();
      svc.listen(0,'127.0.0.1',()=>fs.writeFileSync('port',String(svc.address().port)));
      setInterval(()=>{ if(fs.existsSync('done'))process.exit(); },50);
      setTimeout(()=>process.exit(1),10000);
    `;
    const pty='import pty,sys,os\npid,fd=pty.fork()\nif pid==0: os.execv(sys.argv[1],sys.argv[1:])\nos.waitpid(pid,0)';
    const proc=spawn('python3',['-c',pty,process.execPath,'--input-type=module','-e',program],
      {cwd, stdio:['ignore','ignore','inherit']});
    const exited=once(proc,'exit');
    try {
      for(let i=0;i<60&&!fs.existsSync(path.join(cwd,'port'));i++) await delay(50);
      const port=Number(fs.readFileSync(path.join(cwd,'port'),'utf8'));
      const live=await scan();
      const session=live.sessions.find(s=>s.ports?.includes(port));
      assert.equal(session?.kind,'cli');
      assert.ok(session.tty);
      assert.equal(session.state,'busy');
      assert.equal(session.command,'node');
      assert.ok(!JSON.stringify(live).includes('createServer'));
      fs.writeFileSync(path.join(cwd,'done'),'');
      await exited;
      const stopped=await scan();
      assert.equal(stopped.sessions.find(s=>s.id===session.id)?.state,'recorded');
    } finally {
      fs.writeFileSync(path.join(cwd,'done'),'');
      await exited;
    }
  },{terminal:true});
});
