import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createBrowserDemo} from '../lib/browser-demo.mjs';
import {buildDemo} from '../scripts/build-demo.mjs';
import {enrich} from '../public/ui.js';

test('the browser demo isolates each visitor, supports planning and resets sample edits',()=>{
  const request=createBrowserDemo();
  const sample=request();
  assert.equal(sample.demo,true);
  assert.equal(sample.tracking,false);
  assert.deepEqual(sample.addresses,[]);
  assert.equal(sample.projects.length,4);
  assert.equal(enrich(sample).sessions.length,9);
  const {id}=sample.projects[0];
  sample.projects[0].milestones.length=0;
  assert.equal(request().projects[0].milestones.length,3);
  const starred=request('edit',{id,starred:true,notes:'Example note'});
  assert.equal(starred.projects[0].starred,true);
  const task=request('milestone',{id,title:'Check a draft',status:'open',effort:'small'}).projects[0].milestones.at(-1);
  assert.ok(task.id);
  request('milestone',{id,milestoneId:task.id,operation:'status',status:'done'});
  request('goal',{title:'Test the notebook',projects:[id]});
  request('revenue',{amount:36000,mrr:400,plans:[]});
  const changed=request('refresh');
  assert.equal(changed.projects[0].milestones.at(-1).status,'done');
  assert.equal(changed.goal.title,'Test the notebook');
  assert.equal(changed.revenue.amount,36000);
  const other=createBrowserDemo()();
  assert.equal(other.projects[0].notes,undefined);
  assert.equal(other.projects[0].milestones.length,3);
  const reset=request('reset-demo');
  assert.equal(reset.projects[0].starred,undefined);
  assert.equal(reset.projects[0].notes,undefined);
  assert.equal(reset.goal.title,other.goal.title);
  assert.equal(reset.revenue.amount,other.revenue.amount);
  for (const action of ['tracking','add','connect','disconnect','phone','companion']) {
    assert.throws(()=>request(action,{enabled:true}),/Unknown action/);
  }
});

test('Pages publishes only the static sample with relative assets and no server or profile',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'chedboard-pages-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const count=buildDemo(dir);
  assert.equal(buildDemo(dir),count);
  const read=name=>fs.readFileSync(path.join(dir,name),'utf8');
  const page=read('index.html');
  assert.match(page,/data-browser-demo/);
  assert.match(page,/connect-src 'none'/);
  assert.match(page,/form-action 'none'/);
  assert.equal(read('.nojekyll'),'');
  for (const [,file] of page.matchAll(/(?:href|src)="([^"]+)"/g)) {
    assert.ok(file.startsWith('./'),file);
    assert.ok(fs.existsSync(path.join(dir,file)),file);
  }
  for (const file of fs.readdirSync(dir,{recursive:true})) {
    assert.doesNotMatch(file,/server|collector|sender|network|phone-(?:admin|view|login)|\.json|\.pem|\.key/);
    if (!/\.(?:m?js|css|html)$/.test(file)) continue;
    const code=read(file);
    assert.doesNotMatch(code,/from ['"]node:|(?:href|src)="\/|url\(['"]?\//);
    for (const [,target] of code.matchAll(/from ['"](\.[^'"]+)['"]/g)) {
      assert.ok(fs.existsSync(path.resolve(dir,path.dirname(file),target)),file+' → '+target);
    }
  }
  fs.writeFileSync(path.join(dir,'unrelated.txt'),'Sample');
  assert.throws(()=>buildDemo(dir),/Unexpected file/);
  assert.equal(read('unrelated.txt'),'Sample');
});
