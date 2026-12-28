import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {run} from './harness.mjs';
import {changeRevenue} from '../lib/planning.mjs';
import {enrich} from '../public/ui.js';
import {calculateRevenue,portfolioIncome,revenueForm,revenuePanel} from '../public/revenue.js';
import {overviewPlan,priorities} from '../public/insights.js';
import {analysisView} from '../public/analysis.js';

test('a new workspace is empty and local tracking requires an explicit choice',async()=>{
  await run(48881,async({base,root,post,restart})=>{
    const get=async()=> (await fetch(base+'/api/dashboard')).json();
    const data=await get();
    assert.equal(data.tracking,false);
    assert.equal(data.demo,false);
    assert.equal(data.name,'My workspace');
    assert.deepEqual(data.projects,[]);
    assert.equal(data.devices.length,1);
    assert.equal(data.devices[0].name,'This computer');
    assert.equal(data.goal,null);
    assert.equal(data.revenue,null);
    assert.equal((await post({action:'tracking',enabled:'false'})).status,400);
    assert.equal((await get()).tracking,false);
    const added=await (await post({action:'add',path:root,name:'Test folder'})).json();
    assert.equal(added.projects.length,1);
    assert.equal(added.projects[0].sessions.length,0);
    await post({action:'tracking',enabled:true});
    await restart();
    assert.equal((await get()).tracking,true);
    await post({action:'tracking',enabled:false});
    await restart();
    const paused=await get();
    assert.equal(paused.tracking,false);
    assert.equal(paused.projects[0].alias,'Test folder');
    assert.equal(fs.existsSync(path.join(root,'usage.json')),false);
  });
});

test('the sample workspace has no disk state, tracking, companion or phone access',async()=>{
  await run(48885,async({base,root,post,restart})=>{
    const get=async()=>enrich(await (await fetch(base+'/api/dashboard')).json());
    const sample=await get();
    assert(sample.demo);
    assert.equal(sample.tracking,false);
    assert.deepEqual(sample.addresses,[]);
    assert(sample.sessions.length>0);
    assert(sample.visible.every(p=>p.path.startsWith('~/Examples/')));
    const {visible,goal,currency,revenue,devices}=sample;
    const sections=[
      overviewPlan(visible,goal,currency,revenue,sample),
      priorities(sample,visible,'ready'),priorities(sample,visible,'blocked'),
      analysisView(visible,devices,'','models','tokens',sample)
    ];
    assert.match(sections[0],/Field Journal/);
    assert.match(sections[1],/Invite the first five testers/);
    assert.match(sections[2],/feedback on the offline workflow/);
    assert.match(sections[3],/Sample A/);
    for (const html of sections) assert.doesNotMatch(html,/undefined|NaN|\[object Object\]/);
    for (const action of ['add','tracking','connect','disconnect']) {
      const res=await post({action,enabled:true,path:root,host:'127.0.0.1',name:'Demo'});
      assert.equal(res.status,400);
    }
    for (const endpoint of ['/api/phone','/api/companion']) assert.equal((await post({},endpoint)).status,404);
    const p=visible[0];
    assert.ok((await post({action:'edit',id:p.id,alias:'Temporary label'})).ok);
    assert.equal((await get()).lookup.get(p.id).alias,'Temporary label');
    assert.deepEqual(fs.readdirSync(root),[]);
    const sentinel=path.join(root,'settings.json');
    fs.writeFileSync(sentinel,'not a profile');
    await restart();
    assert.equal((await get()).lookup.get(p.id).alias,p.alias);
    assert.equal(fs.readFileSync(sentinel,'utf8'),'not a profile');
    assert.deepEqual(fs.readdirSync(root),['settings.json']);
  },{demo:true});
});

test('shared income works in the target currency or a different currency with an explicit rate',()=>{
  const form={amount:24000,plans:[],mrr:100,base:{name:'Example',monthly:250,currency:'EUR',rate:3}};
  const same=changeRevenue(form,[],null,'EUR');
  assert.equal(same.base.rate,1);
  assert.equal(calculateRevenue(same).actual,4200);
  const mixed=changeRevenue({...form,base:{...form.base,currency:'CAD',rate:1.25}},[],same,'GBP');
  assert.equal(mixed.currency,'EUR');
  assert.equal(calculateRevenue(mixed).actual,3600);
  assert.equal(calculateRevenue(mixed).gap,20400);
  const data={currency:'GBP',revenue:mixed,visible:[]};
  assert.match(portfolioIncome(data),/250/);
  assert.match(revenuePanel(data),/1.25 CAD per EUR/);
  assert.match(revenueForm(data),/CAD per EUR/);
  assert.match(revenueForm({...data,revenue:null}),/name="amount"[^>]* value=""/);
  for (const rate of [0,NaN,-1,'',true,Infinity,undefined]) {
    assert.throws(()=>changeRevenue({...form,base:{...form.base,rate}},[],null,'CAD'));
  }
  assert.throws(()=>changeRevenue({...form,base:{...form.base,currency:'BAD'}},[]));
});
