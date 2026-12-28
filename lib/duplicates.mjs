// Name matches always require review. Optional automatic grouping uses Git evidence.
const generic = new Set(('dev development workspaces projects documents downloads desktop home code work '+
  'src source test tests demo example sample playground default workspace temp tmp untitled newproject newchat '+
  'website web site app apps frontend backend mobile client server dashboard landingpage marketing design admin '+
  'packages public assets dist build main master archive backup copy library games docs help').split(' '));
const normalize = name => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const copySuffix = /(?:[ ._-]+(?:copy|clone|backup|old|new|main|master)(?:[ ._-]*\d+)?|\s*\(\d+\)| \d+)$/i;
const pairId = (a,b) => [a,b].sort().join('/');
const visibleGroups = (rows,lookup) => (rows||[]).map(ids=>ids.filter(id=>lookup.has(id))).filter(ids=>ids.length>1);

export function duplicateWatch(projects,state={}) {
  const lookup=new Map(projects.map(p=>[p.id,p]));
  const groups=visibleGroups(state.groups,lookup);
  const separate=visibleGroups(state.separate,lookup);
  const root=new Map(projects.map(p=>[p.id,p.id]));
  for (const group of groups) for (const id of group) root.set(id,group[0]);
  const excluded=new Set(separate.map(([a,b])=>pairId(root.get(a),root.get(b))));
  const buckets=new Map();
  function index(type,key,p) {
    if (!key) return;
    const code=type+':'+key;
    if (!buckets.has(code)) buckets.set(code,{type,items:new Map()});
    const items=buckets.get(code).items;
    const id=root.get(p.id);
    if (!items.has(id)) items.set(id,p);
  }
  // Prefer the original checkout over its nested worktrees as a comparison point.
  for (const p of [...projects].sort((a,b)=>a.path.length-b.path.length||a.id.localeCompare(b.id))) {
    if (p.hidden || lookup.get(root.get(p.id)).hidden) continue;
    if (p.gitDir) index('worktree',p.device+'/'+p.gitDir,p);
    index('origin',p.origin,p);
    if (/\/Codex\/\d{4}-\d{2}-\d{2}\//i.test(p.path) && !p.alias) continue;
    for (const value of [p.name,p.alias].filter(Boolean)) {
      for (const name of [value,value.replace(copySuffix,'')]) {
        const key=normalize(name);
        if (key.length<4 || generic.has(key) || /^\d+$/.test(key)) continue;
        index('name',key,p);
      }
    }
  }
  const pending=[];
  // Show only the comparisons needed to connect each set. A new decision recalculates the rest.
  const connected=new Map();
  function find(id) {
    while (connected.has(id)) id=connected.get(id);
    return id;
  }
  for (const kind of ['worktree','origin','name']) {
    for (const {type,items} of buckets.values()) {
      if (type!==kind || items.size<2) continue;
      const entries=[...items];
      for (let i=1;i<entries.length;i++) {
        const [b,right]=entries[i];
        const candidate=entries.slice(0,Math.min(i,32)).find(([a])=>!excluded.has(pairId(a,b)) && find(a)!==find(b));
        if (!candidate) continue;
        const [a,left]=candidate;
        const reason=type==='worktree'?'Linked Git worktrees':type==='origin'?'Same Git remote':
          left.origin && right.origin && left.origin!==right.origin?'Similar names · different Git remotes':
          left.name.toLowerCase()===right.name.toLowerCase()?'Same folder name':'Similar project names';
        pending.push({a,b,left:left.id,right:right.id,reason,type});
        connected.set(find(b),find(a));
      }
    }
  }
  pending.sort((x,y)=>Number(x.type==='name')-Number(y.type==='name') ||
    Number(lookup.get(x.a).device===lookup.get(x.b).device)-Number(lookup.get(y.a).device===lookup.get(y.b).device) ||
    lookup.get(x.a).name.localeCompare(lookup.get(y.a).name));
  return {pending,groups,separate,automatic:!!state.automatic,autoRoots:(state.autoRoots||[]).filter(id=>groups.some(g=>g[0]===id))};
}

export function decideDuplicate(state,model,{operation,id,other}) {
  const {pending,groups,separate}=model.duplicates;
  const same=([a,b])=>(a===id && b===other)||(a===other && b===id);
  const invalid=()=>{throw Error('This match has changed. Close the review and refresh.');};
  if (operation==='ungroup') {
    if (!groups.some(g=>g[0]===id)) invalid();
    state.noAuto=[...new Set([...(state.noAuto||[]),...groups.find(g=>g[0]===id)])];
    state.autoRoots=(state.autoRoots||[]).filter(root=>root!==id);
    state.groups=state.groups.filter(g=>g[0]!==id);
  } else if (operation==='reopen') {
    if (!separate.some(same)) invalid();
    state.separate=state.separate.filter(g=>!same(g));
  } else {
    if (!pending.some(({a,b})=>same([a,b]))) invalid();
    if (operation==='separate') {
      (state.separate||=[]).push([id,other]);
    } else if (operation==='group') {
      const members=[id,other].flatMap(key=>groups.find(g=>g[0]===key)||[key]);
      for (const key of members) {
        const {device,name,path}=model.projects.find(p=>p.id===key);
        (state.projects[key]||={}).folder={device,name,path};
      }
      state.groups=(state.groups||[]).filter(g=>!members.includes(g[0])).concat([members]);
      state.autoRoots=(state.autoRoots||[]).filter(root=>!members.includes(root));
    } else invalid();
  }
}

// Never override a manual group, a previous split, independent plans or a stale report.
export function auditDuplicates(state,model) {
  if (!state.automatic) return false;
  const projects=new Map(model.projects.map(p=>[p.id,p]));
  const online=new Set(model.devices.filter(d=>d.online).map(d=>d.id));
  const protect=new Set([...(state.noAuto||[]),...(state.goal?.projects||[]),
    ...(state.revenue?.plans||[]).map(p=>p.projectId)]);
  for (const p of projects.values()) {
    if (p.notes||p.alias||p.estimate||p.milestones?.length||p.manual||p.starred) protect.add(p.id);
  }
  let changed=false;
  for (let pass=0;pass<40;pass++) {
    const d=model.duplicates;
    const fixed=new Set(d.groups.filter(g=>!d.autoRoots.includes(g[0])).flat());
    const pair=d.pending.find(m=>m.type!=='name' && [m.a,m.b,m.left,m.right].every(id=>
      !protect.has(id)&&!fixed.has(id)&&online.has(projects.get(id).device)));
    if (!pair) break;
    const score=id=>{
      const p=projects.get(id);
      return (d.autoRoots.includes(id)?1000:0)+(p.device==='local'?100:0)+Math.min(p.sessions.length,50);
    };
    const [id,other]=[pair.a,pair.b].sort((a,b)=>score(b)-score(a));
    decideDuplicate(state,model,{operation:'group',id,other});
    state.autoRoots.push(id);
    model.duplicates=duplicateWatch(model.projects,state);
    changed=true;
  }
  return changed;
}
