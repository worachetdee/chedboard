import assert from 'node:assert/strict';
import {test} from 'node:test';
import {run} from './harness.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import https from 'node:https';

test('local-only UI, paired HTTPS report and credential revocation',async()=>{
  await run(48751,async({root,base,post})=>{
    const denied=await fetch(base+'/api/dashboard',{headers:{origin:'http://example.org'}});
    assert.equal(denied.status,403);
    const config=await (await post({action:'connect',host:'127.0.0.1',name:'Test laptop'})).json();
    assert.ok(config.paired,config.error);
    assert.ok(!JSON.stringify(config).includes('"token"'));
    assert.equal(config.devices[1].online,false);
    const js=await (await post({id:config.paired},'/api/companion')).text();
    assert.ok(js.includes('const receiver ='));
    const file=path.join(root,'agent.mjs');
    fs.writeFileSync(file,js,{mode:0o600});
    await promisify(execFile)(process.execPath,['--no-warnings',file,'--once'],{timeout:15000,env:{...process.env,CHEDBOARD_TEST:'1',CHEDBOARD_HOME:root}});
    assert.equal(await new Promise((resolve,reject)=>{
      const {cert,id}=JSON.parse(js.match(/const receiver = (.*);/)[1]);
      const req=https.request({ca:cert,servername:'chedboard.local',host:'127.0.0.1',port:48752,method:'POST',path:'/report/'+id,headers:{Authorization:'Bearer invalid'}},res=>{res.resume();resolve(res.statusCode);});
      req.on('error',reject);req.end('{}');
    }),401);
    const dashboard=await (await fetch(base+'/api/dashboard')).json();
    assert.equal(dashboard.devices[1].online,true);
    assert.equal(dashboard.devices[1].id,config.paired);
    const remote=dashboard.projects.filter(p=>p.device===config.paired);
    if (dashboard.projects.length) assert.ok(remote.length);
    const after=await (await post({action:'disconnect',id:config.paired})).json();
    assert.equal(after.devices.length,1);
    assert.ok(!after.projects.some(p=>p.device===config.paired));
    assert.equal((await post({id:config.paired},'/api/companion')).status,400);
  });
});
