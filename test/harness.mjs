import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';

export async function run(port,callback,{terminal=false,demo=false,environment}={}) {
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'chedboard-test-')));
  const base='http://127.0.0.1:'+port;
  let server;
  async function stop() {
    if (server && server.exitCode===null && server.signalCode===null) {
      server.kill();
      await once(server,'exit');
    }
  }
  async function restart() {
    await stop();
    const env=environment?environment(root):{
      ...process.env,CHEDBOARD_HOME:root,CHEDBOARD_TEST:'1',CHEDBOARD_TEST_TERMINALS:terminal?'1':''
    };
    server=spawn(process.execPath,['--no-warnings','server.mjs',...(demo?['--demo']:[])],{
      env:{...env,PORT:String(port),CHEDBOARD_SYNC_PORT:String(port+1),CHEDBOARD_PHONE_PORT:String(port+2)},
      stdio:['ignore','pipe','inherit']
    });
    await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Test server stopped');})]);
  }
  try {
    await restart();
    const post=async(fields,path='/api/action')=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(fields)});
    return await callback({root,base,post,restart});
  } finally {
    await stop();
    fs.rmSync(root,{recursive:true,force:true});
  }
}
