// All projects, activity and financial figures here are synthetic. No file access.
export function createDemo(idOf,now=Date.now()) {
  const minute=60_000;
  const day=24*60*minute;
  const date=ts=>{
    const d=new Date(ts);
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  };
  const projects=[],prefs={};
  function project(name,branch,sessions,milestones=[],estimate=null) {
    const slug=name.toLowerCase().replaceAll(' ','-');
    const path='~/Examples/'+slug;
    const id=idOf('local',path);
    const modified=Math.max(...sessions.map(s=>s.updated));
    projects.push({name:slug,path,branch,sessions,modified});
    prefs[id]={alias:name,estimate,milestones:milestones.map(([title,status,options],index)=>({
      id:slug+'-'+index,title,status,effort:'small',importance:'normal',due:'',reason:'',blocker:'',
      completedAt:status==='done'?now-2*day:null,...options
    }))};
    return id;
  }
  function session(id,tool,label,age,minutes,edits) {
    const updated=now-age*minute,start=updated-minutes*minute;
    const kind=tool==='Codex'?'desktop':'cli';
    const state=age<3?'busy':'recorded';
    const model=tool==='Codex'?'Sample A':'Sample B';
    const total=minutes*2100,output=minutes*160,cached=minutes*900,usd=minutes*0.018;
    const active=[[Math.floor(start/1000),Math.floor(updated/1000)]];
    const stats={total,output,cached,usd,priced:total};
    return {id,tool,kind,label,model,updated,start,state,tokens:total,accounting:{...stats,
      days:{[date(updated)]:{tokens:total,usd,priced:total}},models:[{name:model,...stats,edits,active}]}};
  }
  const journal=project('Field Journal','offline-queue',[
    session('notes','Codex','Test offline note sync',1,52,18),
    session('drafts','Claude Code','Restore drafts after a restart',1460,65,15),
    session('editor','Codex','Add a quick capture shortcut',6200,36,7)
  ],[
    ['Save and reopen a draft','done'],
    ['Invite the first five testers','open',{importance:'high',arr:true,due:date(now+2*day),reason:'Check whether teams can share a notebook without help.'}],
    ['Prepare the next release','blocked',{blocker:'feedback on the offline workflow'}]
  ],{income:900,likelihood:60,hours:8,rate:35,expenses:25,tokenRate:3,futureTokens:2,includeHistory:false,assumptions:'Illustrative pilot budget for the demo.'});
  const guide=project('Willow Docs','quickstart',[
    session('quickstart','Claude Code','Check the installation example',2,26,9),
    session('outline','Codex','Outline the first-run guide',3100,43,12)
  ],[
    ['Write a short installation guide','done'],
    ['Verify setup on a clean machine','open',{due:date(now+day),reason:'Make sure the first example works without prior configuration.'}]
  ]);
  project('Harbor Map','main',[
    session('tiles','Claude Code','Cache the map tiles',280,95,21),
    session('route','Codex','Draw accessible route markers',4400,44,11),
    {id:'tiles-server',kind:'server',tool:'Terminal',command:'node',ports:[8080],state:'busy',updated:now-day,start:now-day}
  ],[['Add keyboard navigation','open',{effort:'medium'}]]);
  project('Pocket Weather','main',[session('forecast','Codex','Compare forecast summaries',7550,68,14)]);
  const settings={name:'Sample workspace',local:'Demo computer',tracking:false,devices:[],manual:[],projects:prefs,
    goal:{title:'Get the offline notebook ready for a pilot',projects:[journal,guide],due:''},
    revenue:{amount:24000,mrr:350,currency:'USD',due:date(now+365*day),checkpoint:date(now+90*day),
      recorded:now-day,plans:[{projectId:journal,name:'Team notebooks',billing:'month',count:80,checkpoint:25,price:25,note:'Example subscription scenario'}]}};
  return {settings,snapshot:()=>({projects,scanned:Date.now(),warnings:[],platform:'demo',modelReports:true,timeReports:true})};
}
