import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import {X509Certificate} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {run} from './harness.mjs';
import {phoneAuth,phoneModel} from '../lib/phone.mjs';

test('one-use phone codes expire, lock after five failures, and cannot survive a restart',()=>{
  let time=1000,saved=[];
  const init=()=>phoneAuth({sessions:saved},sessions=>{saved=sessions;},()=>time);
  const auth=init();
  const first=auth.issue();
  assert.match(first.code,/^\d{8}$/);
  assert.equal(first.expires,time+300000);
  assert.equal(init().redeem(first.code),undefined);
  assert.ok(!Object.hasOwn(auth.status(),'code'));
  time+=300000;
  assert.equal(auth.redeem(first.code),undefined);
  const second=auth.issue();
  const wrong=second.code==='99999999'?'00000000':'99999999';
  for (let i=0;i<5;i++) assert.equal(auth.redeem(wrong),undefined);
  assert.equal(auth.redeem(second.code),undefined);
  auth.issue();
  const pending=auth.status().pending;
  const next=auth.issue();
  auth.cancel(pending);
  assert.ok(auth.status().pending);
  auth.cancel(auth.status().pending);
  assert.equal(auth.redeem(next.code),undefined);
  const {code}=auth.issue();
  const token=auth.redeem(code,'iPhone');
  const cookie='other=1; __Host-chedboard='+token;
  assert.match(token,/^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(saved).includes(token));
  assert.equal(auth.redeem(code),undefined);
  assert.equal(saved.length,1);
  assert.equal(init().identify(cookie).name,'iPhone');
  assert.equal(auth.identify('fake'+cookie.slice(9)),undefined);
  assert.equal(auth.identify('__Host-chedboard='+saved[0].hash),undefined);
  const session=auth.status().sessions[0];
  assert.ok(!Object.hasOwn(session,'hash'));
  assert.equal(session.expires,time+30*86400000);
  time=session.expires;
  assert.equal(auth.identify(cookie),undefined);
  assert.equal(auth.status().sessions.length,0);
  assert.equal(saved.length,0);
});

test('phone data excludes hidden groups, host addresses, receiver credentials and admin metadata',()=>{
  const source={
    devices:[{id:'laptop',host:'private-host',token:'secret',name:'Test'}],
    projects:[{id:'a',hidden:true,name:'secret'},{id:'b',name:'secret'},{id:'c',name:'Shared',gitDir:'secret',origin:'secret',sessions:[]}],
    goal:{title:'Goal',projects:['a','c']},revenue:{plans:[{projectId:'a',name:'Offer'}]},
    duplicates:{groups:[['a','b']],pending:[],separate:[['a','c']],autoRoots:['a']},
    warnings:['secret'],addresses:['private-host']
  };
  const view=phoneModel(source,{name:'iPhone',expires:1000,hash:'secret'});
  assert.deepEqual(view.projects.map(p=>p.id),['c']);
  assert.deepEqual(view.goal.projects,['c']);
  assert.equal(view.revenue.plans[0].projectId,'');
  assert.equal(source.revenue.plans[0].projectId,'a');
  assert.equal(view.duplicates.groups.length,0);
  assert.doesNotMatch(JSON.stringify(view),/private-host|secret/);
});

test('the private HTTPS listener serves only paired browsers and has no admin routes',async()=>{
  // Keep the listener outside the usual ephemeral range used by concurrent test clients.
  await run(28942,async({root,base,post,restart})=>{
    const control=fields=>post(fields,'/api/phone');
    const status=async()=>(await fetch(base+'/api/phone')).json();
    const issue=async()=>(await control({action:'pair',host:'127.0.0.1'})).json();
    assert.equal((await status()).url,'');
    assert.equal((await control({action:'pair',host:'0.0.0.0'})).status,400);
    assert.equal((await control({action:'pair',host:'8.8.8.8'})).status,400);
    const info=await issue();
    assert.equal(info.url,'https://127.0.0.1:28944',info.error);
    assert.equal((await status()).code,undefined);
    assert.equal((await status()).qr,undefined);
    const ca=fs.readFileSync(path.join(root,'phone.crt'));
    const cert=new X509Certificate(ca);
    assert.equal(cert.ca,false);
    assert.equal(cert.fingerprint256,info.fingerprint);
    assert.equal(fs.statSync(path.join(root,'phone.key')).mode&0o777,0o600);
    const request=(route,{cookie='',data,headers={}}={})=>new Promise((resolve,reject)=>{
      const req=https.request(info.url+route,{ca,agent:false,method:data?'POST':'GET',
        headers:{cookie,...(data?{origin:info.url,'content-type':'application/json'}:{}),...headers}},res=>{
        const parts=[];
        res.on('data',part=>parts.push(part));
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(parts)}));
      });
      req.on('error',reject);
      req.end(data?JSON.stringify(data):undefined);
    });
    const landing=await request('/');
    assert.equal(landing.status,200);
    assert.match(landing.body.toString(),/Pair your phone/);
    assert.equal(landing.headers['cache-control'],'no-store');
    for (const route of ['/api/dashboard','/api/phone','/api/companion','/app.js','/index.html']) {
      assert.equal((await request(route)).status,401);
    }
    const data={code:info.code};
    for (const headers of [{origin:base},{'content-type':'text/plain'},{host:'127.0.0.1:28945'},{'sec-fetch-site':'cross-site'}]) {
      assert.equal((await request('/api/pair',{data,headers})).status,403);
    }
    const pair=await request('/api/pair',{data,headers:{'user-agent':'iPhone'}});
    assert.equal(pair.status,200);
    const [header]=pair.headers['set-cookie'];
    assert.match(header,/^__Host-chedboard=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
    const cookie=header.split(';')[0];
    assert.equal((await request('/api/pair',{data})).status,401);
    assert.ok(!fs.readFileSync(path.join(root,'phones.json'),'utf8').includes(cookie.split('=')[1]));
    assert.equal(fs.statSync(path.join(root,'phones.json')).mode&0o777,0o600);
    const beforeRestart=await issue();
    await restart();
    assert.equal((await status()).fingerprint,info.fingerprint);
    assert.equal((await request('/api/pair',{data:{code:beforeRestart.code}})).status,401);
    assert.equal((await request('/api/dashboard',{cookie,headers:{origin:base}})).status,403);
    const page=await request('/',{cookie});
    assert.match(page.body.toString(),/data-phone/);
    const dashboard=await request('/api/dashboard',{cookie,headers:{'accept-encoding':'gzip'}});
    assert.equal(dashboard.status,200);
    assert.equal(dashboard.headers['content-encoding'],'gzip');
    const report=JSON.parse(gunzipSync(dashboard.body));
    assert.equal(report.phone.name,'iPhone');
    assert.equal(report.addresses,undefined);
    assert.ok(report.devices.length);
    assert.equal((await request('/api/phone',{cookie})).status,404);
    for (const route of ['/api/companion','/api/phone','/api/action']) {
      assert.equal((await request(route,{cookie,data:{action:'profile',name:'Rejected',local:'Bad'}})).status,403);
    }
    const next=await issue();
    assert.equal(next.fingerprint,info.fingerprint);
    const second=await request('/api/pair',{data:{code:next.code}});
    const other=second.headers['set-cookie'][0].split(';')[0];
    assert.equal((await status()).sessions.length,2);
    await control({action:'revoke',id:info.pending});
    assert.equal((await request('/api/dashboard',{cookie})).status,401);
    assert.equal((await request('/api/dashboard',{cookie:other})).status,200);
    assert.equal((await request('/api/logout',{cookie:other,data:{}})).status,200);
    assert.equal((await status()).sessions.length,0);
    await issue();
    await control({action:'stop'});
    assert.equal((await status()).url,'');
    await restart();
    await assert.rejects(request('/'),{code:'ECONNREFUSED'});
  });
});
