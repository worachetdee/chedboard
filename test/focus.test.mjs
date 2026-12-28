import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupPriorities,planningGroups,weeklyFocus,rankedTime} from '../public/focus.js';
import {analyze,overviewPlan,priorities} from '../public/insights.js';
import {currentWork,liveWork} from '../public/ui.js';

const project=(id,opts={})=>({id,name:'Workspace '+id,path:'~/projects/'+id,sessions:[],milestones:[],updated:Date.now(),...opts});
const step=(title,importance='normal')=>({title,importance,status:'open',effort:'medium'});
const span=(start,end)=>({tool:'Terminal',active:[[start,end]]});
const now=new Date(2024,5,9,12,0,0);
const start=now/1000-3600;
const week=7*24*3600;

test('each priority appears once, its highest-ranked action leads and original actions remain available',()=>{
  const projects=[
    project('main',{name:'example-shop',milestones:[step('Second'),step('First','high')]}),
    project('copy',{name:'Example Shop'}),project('sibling',{name:'Example Tools'}),
    project('other',{milestones:[step('Another')]}),
    project('chat1',{path:'~/Examples/Codex/2024-06-09/abc'}),
    project('chat2',{path:'~/Examples/Codex/2024-06-09/def'}),
  ];
  const groups=planningGroups(projects);
  const a=groupPriorities(analyze(projects,null),groups);
  assert.equal(a.ready.length,2);
  assert.deepEqual(a.ready[0].entries.map(r=>r.m.title),['First','Second']);
  assert.deepEqual(a.ready[0].group.items.map(p=>p.id),['main','copy','sibling']);
  assert.equal(a.unplanned.length,1);
  assert.equal(a.unplanned[0].label,'Chat workspaces');
  assert.equal(a.unplanned[0].entries.length,2);
  assert.equal(projects[0].milestones.length,2);
});

test('a keep-separate decision wins over matching titles and a shared source groups only its own paths',()=>{
  const projects=[project('a',{name:'studio-app'}),project('b',{name:'Studio App'}),
    project('c',{path:'~/Dev/Orchard',name:'Orchard'}),project('d',{path:'~/Dev/Orchard/product'}),
    project('e',{path:'~/Dev/Orchard2/product'})];
  const groups=planningGroups(projects,{duplicates:{separate:[['a','b']]},revenue:{base:{name:'Orchard'}}});
  assert.notEqual(groups.get('a'),groups.get('b'));
  assert.equal(groups.get('c'),groups.get('d'));
  assert.notEqual(groups.get('c'),groups.get('e'));
});

test('older word matches stay folded while linked or starred groups retain every folder',()=>{
  const updated=+now-90*864e5;
  const projects=[
    project('old',{name:'Portfolio draft',updated}),
    project('linked',{name:'Selected site',updated}),
    project('copy',{name:'selected-site',updated}),
    project('star',{name:'Archive',starred:true,updated})
  ];
  const goal={title:'Build portfolio',projects:['linked']};
  const a=analyze(projects,goal,now);
  const grouped=groupPriorities(a,planningGroups(projects,{goal}),+now);
  assert.deepEqual(grouped.unplanned.map(r=>[r.id,r.entries.length]),[['linked',2],['star',1],['older',1]]);
  assert.equal(grouped.unplanned.at(-1).entries[0].p.id,'old');
});

test('weekly share splits concurrent projects equally, counts concurrent sessions once, and compares like hours',()=>{
  const projects=[
    project('a',{sessions:[span(start,start+3600),span(start,start+1800),span(start-week,start-week+900)]}),
    project('b',{sessions:[span(start,start+1800),span(start-week+900,start-week+3600),span(start-week+3600,start-week+4600)]})
  ];
  const a=weeklyFocus(projects,{projects:['a']},null,now);
  assert.equal(a.seconds,3600);
  assert.equal(a.focused,2700);
  assert.equal(a.shares.get('b'),900);
  assert.equal(a.pct,75);
  assert.equal(a.previous.pct,25);
  assert.equal(a.points,50);
  assert.equal(weeklyFocus(projects,null,null,now).pct,null);
  assert.equal(weeklyFocus([],null,null,now).pct,null);
});

test('only explicit priority links qualify, including ARR work, mapped project copies and shared revenue',()=>{
  const projects=[
    project('a',{sessions:[span(start,start+600)],folders:[{id:'second',path:'~/a'}]}),
    project('b',{sessions:[span(start+600,start+1200)],milestones:[{...step('Ship'),arr:true}]}),
    project('c',{sessions:[span(start+1200,start+1800)],path:'~/Orchard/notes'}),
    project('d',{sessions:[span(start+1800,start+2400)],name:'Notes for revenue'})
  ];
  const a=weeklyFocus(projects,{title:'Revenue',projects:[]},{plans:[{projectId:'second'}],base:{name:'Orchard'}},now);
  assert.equal(a.pct,75);
  assert.equal(a.points,null);
});

test('the top three use grouped, non-overlapping activity and exclude lower-ranked ARR work',()=>{
  const projects=[
    project('a',{name:'Northwind',milestones:[step('A','high'),step('AA','high')],
      sessions:[span(start,start+600),span(start,start+600)]}),
    project('copy',{name:'Northwind Tools',sessions:[span(start+600,start+1200)]}),
    project('b',{name:'Bosun',milestones:[step('B','high')]}),
    project('c',{name:'Caravel',milestones:[step('C','high')]}),
    project('d',{name:'Dories',milestones:[step('D','low')],sessions:[span(start,start+3600)]}),
    project('blocked',{name:'Ferries',milestones:[{...step('Stop'),status:'blocked',arr:true}]})
  ];
  const revenue={plans:[{projectId:'d'}]},groups=planningGroups(projects,{revenue});
  const {ready}=groupPriorities(analyze(projects,null,now,revenue),groups);
  const w=weeklyFocus(projects,null,revenue,now),r=rankedTime(ready,groups,w);
  assert.deepEqual(ready.map(row=>row.id),['a','b','c','d']);
  assert.equal(w.pct,83);
  assert.equal(r.count,3);
  assert.equal(r.total,3600);
  assert.equal(r.seconds,600);
  assert.equal(r.totals.get(projects[0]),600);
  assert.equal(r.pct,17);
  assert.deepEqual(r.outside,{p:projects[4],seconds:3000,pct:83});
  assert.equal(rankedTime([],groups,w),null);
  assert.equal(rankedTime(ready,groups,weeklyFocus([],null,null,now)),null);
});

test('time comparison handles a single group, no timed work on the top task and no outside activity',()=>{
  const a=project('a',{milestones:[step('Only')],name:'Alpine'});
  const b=project('b',{name:'Elsewhere',sessions:[span(start,start+600)]});
  const groups=planningGroups([a,b]);
  const {ready}=groupPriorities(analyze([a,b],null,now),groups);
  const r=rankedTime(ready,groups,weeklyFocus([a,b],null,null,now));
  assert.equal(r.count,1);
  assert.equal(r.pct,0);
  assert.equal(r.outside.p,b);
  a.sessions=b.sessions;
  const only=rankedTime(ready,groups,weeklyFocus([a],null,null,now));
  assert.equal(only.pct,100);
  assert.equal(only.outside,null);
});

test('overview and queue share the same rank, escape names, and keep server-only projects out of Working now',()=>{
  const t=Math.floor(Date.now()/1000);
  const server={tool:'Terminal',kind:'server',ports:[4321],updated:t*1000,state:'busy',live:true,task:'Server label'};
  const cli={tool:'Terminal',kind:'cli',state:'busy',live:true,updated:t*1000,command:'build',active:[[t-300,t]]};
  const ai={tool:'Codex',state:'busy',live:true,updated:t*1000,label:'Review the change'};
  const a=project('a',{name:'Main project',sessions:[server,ai,cli],milestones:[step('Verify')]});
  const b=project('b',{name:'Other <site>',sessions:[{...server,kind:'cli',active:[[t-600,t-300]]}]});
  assert.equal(currentWork(a),'Review the change');
  assert.equal(liveWork({...a,sessions:[server,cli]}).session,cli);
  assert.equal(liveWork({...a,sessions:[{...server,live:false}]}),null);
  assert.equal(liveWork(b).serverOnly,true);
  const overview=overviewPlan([a,b],null,'USD',null);
  assert.match(overview,/Working now <span class="counter">1<\/span>/);
  assert.match(overview,/data-fold="servers"[\s\S]*Servers only[\s\S]*Other &lt;site&gt;/);
  assert.match(overview,/50%<\/b> of active time on the current top project/);
  const next=priorities({},[a,b],'ready');
  assert.match(next,/Time on the current top project/);
  assert.match(next,/50% of total/);
  assert.match(next,/5m in 7 days/);
  assert.ok(!next.includes('Other <site>'));
  assert.doesNotMatch(priorities({},[a,b],'done'),/class="plan-time"/);
  assert.doesNotMatch(priorities({},[{...a,sessions:[]}],'ready'),/class="plan-time"/);
});
