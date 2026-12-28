export const $ = selector => document.querySelector(selector);
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
export const icon = (name, size = 18, cls = '') => `<svg class="icon ${cls}" aria-hidden="true" width="${size}" height="${size}"><use href="./icons.svg#${name}"/></svg>`;
export const phoneView=globalThis.document?.documentElement.hasAttribute('data-phone')===true;
// UI affordances only. The HTTPS server independently rejects all dashboard mutations.
const computerOnly=new Set(['add','connect','goal','step','estimate','revenue','edit','session-note','hide','paired','audit']);
export const button = (action, label, glyph, cls = 'btn', value = '') =>
  phoneView && computerOnly.has(action)?'':`<button class="${cls}" data-action="${action}" data-value="${esc(value)}">${glyph ? icon(glyph,16) : ''}${esc(label)}</button>`;
export const ib = (action, label, glyph, value = '', size = 18, cls = '') =>
  phoneView && computerOnly.has(action)?'':`<button class="icon-btn ${cls}" type="button" title="${esc(label)}" aria-label="${esc(label)}" data-action="${action}" data-value="${esc(value)}">${icon(glyph,size)}</button>`;
export const tools = {
  'Claude Code':'claude', Codex:'codex', Cursor:'cursor', Gemini:'gemini', Antigravity:'antigravity',
  Windsurf:'windsurf', OpenCode:'opencode', Aider:'', Terminal:''
};
export function logo(tool, size = 18) {
  if (tools[tool]) return `<img class="tool-img ${tools[tool]}" src="./${tools[tool]}.svg" width="${size}" height="${size}" alt="">`;
  return `<span class="term-logo" style="width:${size}px;height:${size}px">${icon('Terminal',size-4)}</span>`;
}
export const toDate = ts => new Date(ts).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
export function ago(ts) {
  if (!ts) return 'No activity';
  const sec = (Date.now() - ts)/1000;
  if (sec < 60) return 'Just now';
  if (sec < 3600) return Math.floor(sec/60)+' min ago';
  if (sec < 86400) return Math.floor(sec/3600)+' hr ago';
  if (sec < 172800) return '1 day ago';
  if (sec < 7*86400) return Math.floor(sec/86400)+' days ago';
  return new Date(ts).toLocaleDateString('en-US',{month:'short',day:'numeric',...(new Date(ts).getFullYear() !== new Date().getFullYear() ? {year:'numeric'} : {})});
}
export const timestamp = ts => `<time title="${ts ? toDate(ts) : ''}" datetime="${ts ? new Date(ts).toISOString() : ''}">${ago(ts)}</time>`;
export const badge = status => `<span class="badge ${status.toLowerCase()}"><i></i>${status}</span>`;
export const deviceLabel = d => `<span class="device-label">${icon(d.id==='local'?'Monitor':'Laptop',16)}<span>${esc(d.name)}</span></span>`;
// Preserve brand casing, but make folder slugs and ambiguous subfolders legible.
const acronyms = new Set(['api','ai','cli','ui','ux','ios','db','webgl','sdk','cms','seo','pdf','crm','mvp','sql']);
function readable(text) {
  return text.replace(/landingpage/ig,'landing page').replace(/([a-z])([A-Z])/g,'$1 $2')
    .replace(/[_-]+/g,' ').trim().split(/\s+/).map(w=>acronyms.has(w.toLowerCase()) ?
    ({ios:'iOS',webgl:'WebGL'}[w.toLowerCase()]||w.toUpperCase()) : w.charAt(0).toUpperCase()+w.slice(1)).join(' ');
}
function projectLabel(p) {
  const parent=p.path.split('/').at(-2)||'';
  const isChatFolder=/\/Codex\/\d{4}-\d{2}-\d{2}\//i.test(p.path);
  if (isChatFolder) {
    const meaningful=p.sessions.filter(s=>s.label).sort((a,b)=>a.updated-b.updated)[0];
    if (meaningful) return meaningful.label;
    if (/^(new-chat|hel+p?|.{1,3})$/i.test(p.name)) return 'Codex workspace · '+parent;
  }
  if (/^(site|website|web|app|apps|frontend|backend|api|src|mobile|dashboard|marketing|landing-page|client|server|docs|admin|design|demo|test)$/i.test(p.name)
    && !/^(~|dev|development|projects|documents|desktop|code|apps|packages|src|)$/i.test(parent)) return readable(parent)+' · '+readable(p.name);
  return readable(p.name)||p.name;
}
export const titleOf = p => p.alias || p.displayName || projectLabel(p);
export function taskOf(p,s) {
  if (!s) return '';
  if (s.task) return s.task;
  if (s.ports?.length) {
    const name=({'next-server':'Next.js',node:'Node.js',npm:'npm',bun:'Bun',vite:'Vite',python:'Python',python3:'Python'})[s.command]||s.command||'Dev';
    return name+(/server$/i.test(name)?'':' server')+' · '+s.ports.map(n=>':'+n).join(', ');
  }
  if (s.label) return s.label;
  const branch=s.sourceId ? s.branch : p.branch;
  if (s.live && branch && !/^(main|master|dev|develop|trunk|[0-9a-f]{40})$/i.test(branch))
    return 'Branch · '+readable(branch.replace(/^(feat(ure)?|fix|chore|refactor|bugfix|codex)\//i,''));
  if (s.command && s.tool==='Terminal') return s.command+(s.tty?' · '+s.tty:'');
  const folder=s.folder?.split('/').at(-1);
  return (folder?readable(folder)+' · ':'')+s.tool+' '+(s.kind==='cli'?'terminal':s.command||'workspace')+(s.tty?' · '+s.tty:'');
}
// A listening port can stay up for days after an AI task has finished.
// Prefer a busy tool or a foreground command even if a server has a custom title.
export function liveWork(p) {
  const running=p.sessions.filter(s=>s.live && (s.state==='busy'||s.ports?.length));
  if (!running.length) return null;
  const busy=running.filter(s=>s.state==='busy' && s.kind!=='server' && (s.tool!=='Terminal'||!s.ports?.length));
  const ai=busy.filter(s=>s.tool!=='Terminal');
  const candidates=ai.length?ai:busy.length?busy:running;
  const session=candidates.find(s=>s.task)||candidates.find(s=>s.label)||candidates[0];
  return {p,session,serverOnly:!busy.length};
}
export const currentWork=p=>taskOf(p,liveWork(p)?.session);
export function groupSessions(sessions,lookup) {
  const groups=new Map();
  for (const s of sessions) {
    if (!groups.has(s.projectId)) groups.set(s.projectId,[]);
    groups.get(s.projectId).push(s);
  }
  return Array.from(groups,([id,items])=>{
    const p=lookup.get(id);
    const updated=Math.max(...items.map(s=>s.updated));
    const live=items.filter(s=>s.live);
    const status=!items.some(s=>s.online)?'Offline':live.some(s=>s.state==='busy'||s.ports?.length)?'Running':live.length?'Open':'Past';
    return {...p,updated,status,sessions:items,liveCount:live.length};
  });
}
export const sessionLabel = s => s.kind === 'cli' ? 'CLI' : s.kind === 'server' ? 'Server' : 'Desktop';
export const sessionStatus = s => !s.online ? 'Offline' : s.state==='busy' ? 'Running' : s.state==='open' ? 'Open' : 'Past';
export const sourceName = s => s.tool + (s.kind === 'cli' && ['Codex','Gemini','Cursor','Antigravity'].includes(s.tool) ? ' CLI' : '');
export function projectSource(sessions) {
  // Idle shells and long-lived servers often outlast the AI session they launched.
  const ai=sessions.filter(s=>s.tool!=='Terminal');
  return ai.find(s=>s.live && s.state==='busy') || ai.find(s=>s.live) || ai[0] || sessions.find(s=>s.live) || sessions[0];
}
export function modelLabel(id) {
  // Keep exact provider IDs in session details, tooltips and search. Compact
  // dated Claude IDs so the version remains visible on a narrow display.
  const match=id?.match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/i);
  return match?readable(match[1])+' '+match[2]+(match[3]?'.'+match[3]:''):id;
}
export function sourceSummary(s,last=false) {
  if (!s) return '';
  return [last?'Last AI':'',sourceName(s),modelLabel(s.model)].filter(Boolean).join(' · ');
}
export function sourceLabel(s,last=false) {
  const info=modelLabel(s.model) || (s.tool==='Terminal'?'':s.indexing?'Checking model…':'Model unavailable');
  const detail=last?'Last · '+info:info;
  const title=[last?'Last AI':'',sourceName(s),s.model||info].filter(Boolean).join(' · ');
  return `<span class="source-label" title="${esc(title)}">${logo(s.tool,18)}<span>${esc(sourceName(s))}${detail?`<small class="source-model">${esc(detail)}</small>`:''}</span></span>`;
}
export const projectStatus = p => !p.deviceInfo.online ? 'Offline' : p.sessions.some(s=>s.live&&(s.state==='busy'||s.ports?.length)) ? 'Running'
  : p.sessions.some(s=>s.live) ? 'Idle' : 'Inactive';

const marks = [
  ['Box','blue'],['Globe','cyan'],['CodeXml','teal'],['Orbit','coral'],['Layers','amber'],['Rocket','cyan'],
  ['AudioLines','blue'],['Hexagon','coral'],['Braces','cyan'],['Cloud','teal'],['DraftingCompass','amber'],
  ['Shapes','blue'],['BookOpen','teal'],['FileCode2','amber'],['Boxes','cyan'],['Sparkles','coral']
];
const patterns = [
  [/chedboard|dashboard|admin/i,'PanelsTopLeft','blue'],[/sketch|illustrat|draw/i,'PenTool','teal'],[/atlas|travel|map/i,'Globe','cyan'],
  [/resume|portfolio(?!-)/i,'CodeXml','amber'],[/creative|studio|art|paint/i,'Palette','coral'],
  [/landing|page|website|site/i,'PanelsTopLeft','cyan'],[/font|type/i,'Type','blue'],[/marketing|growth|analytics|finance/i,'ChartColumnBig','teal'],
  [/library|book/i,'Library','coral'],[/game|gaming/i,'Gamepad2','blue'],[/api|server|backend/i,'Server','teal'],
  [/music|sound/i,'AudioLines','blue'],[/photo|image/i,'Image','cyan'],[/chat|message/i,'MessageSquare','blue'],
  [/shop|store/i,'ShoppingBag','coral'],[/design|ui-/i,'Shapes','amber'],[/test|demo/i,'Box','amber']
];
export function projectMark(p, small = false) {
  const hash = [...p.name].reduce((n,c)=>((n*31+c.charCodeAt(0))>>>0),0);
  const [shape,color] = patterns.find(([re])=>re.test(p.name))?.slice(1) || marks[hash % marks.length];
  return `<span class="project-mark ${color} ${small?'small':''}">${icon(shape,small?18:21)}</span>`;
}

// Each point counts distinct projects or sessions with a recorded start or update in that interval.
export function trend(items, weeks = 1, points = 15) {
  const now = Date.now();
  const range = weeks * 7 * 86400000;
  const series = Array(points).fill(0);
  for (const item of items) {
    const events = item.sessions ? item.sessions.flatMap(s=>[s.start,s.updated]).concat(item.added) : [item.start,item.updated];
    const indexes = new Set(events.filter(Boolean).map(ts=>points-1-Math.floor((now-ts)/range)));
    for (const index of indexes) if (index >= 0 && index < points) series[index]++;
  }
  return series;
}
export function sparkline(values, key) {
  const max = Math.max(1,...values);
  const step = 112/(values.length-1);
  const pts = values.map((v,i)=>[i*step, 38-33*v/max]);
  let d = 'M'+pts[0].join(',');
  for (let i=1;i<pts.length;i++) {
    const [x0,y0] = pts[i-1], [x,y] = pts[i];
    const before = pts[i-2] || pts[i-1], after = pts[i+1] || pts[i];
    d+=` C${x0+step*.36},${y0+(y-before[1])*.16} ${x-step*.36},${y-(after[1]-y0)*.16} ${x},${y}`;
  }
  return `<svg class="spark" aria-hidden="true" viewBox="-1 0 114 47" preserveAspectRatio="none">
    <defs><linearGradient id="fade-${key}" x1="0" x2="0" y1="0" y2="1">
    <stop offset="0%" stop-color="currentColor" stop-opacity=".23"/><stop offset="100%" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <path d="${d} V47 H0 Z" fill="url(#fade-${key})"/><path d="${d}" vector-effect="non-scaling-stroke" fill="none" stroke="currentColor" stroke-width="2.05" stroke-linecap="round"/></svg>`;
}

const byActivity=(a,b)=>+b.live- +a.live || +(b.state==='busy')- +(a.state==='busy') || b.updated-a.updated;

function combineFolders(folders) {
  const primary=folders[0];
  const devices=[...new Map(folders.map(p=>[p.device,p.deviceInfo])).values()];
  const deviceInfo=devices.length===1?devices[0]:{name:devices.length+' devices',online:devices.some(d=>d.online)};
  const unique=new Map();
  for (const p of folders) for (const s of p.sessions) {
    const key=p.id+'_'+s.id;
    // Terminal PIDs and ports are machine-local. Only coalesce identical AI thread IDs.
    const identity=s.tool==='Terminal' || !s.id ? key : s.tool+'/'+s.id;
    const row={...s,projectId:primary.id,id:key,originalId:s.id,sourceId:p.id,device:p.device,deviceInfo:p.deviceInfo,
      branch:p.branch,folder:s.folder||p.path};
    const old=unique.get(identity);
    const latest=old && byActivity(old,row)<=0 ? old : row;
    const usage=(old?.tokens||0)>(row.tokens||0) ? old : row;
    unique.set(identity,{...latest,model:latest.model||old?.model||row.model,tokens:usage.tokens,accounting:usage.accounting||latest.accounting,
      note:latest.note||old?.note||row.note,task:latest.task||old?.task||row.task});
  }
  const result={...primary,folders,deviceInfo,updated:Math.max(...folders.map(p=>p.updated)),
    sessions:[...unique.values()].sort(byActivity),milestones:folders.flatMap(p=>p.milestones)};
  result.status=projectStatus(result);
  return result;
}

export function enrich(data) {
  const devices = new Map(data.devices.map(d=>[d.id,d]));
  const raw=data.rawProjects||data.projects;
  const folders = raw.map(p=>{
    const deviceInfo = devices.get(p.device);
    const sessions = p.sessions.map(s=>({...s,projectId:p.id,note:p.sessionNotes?.[s.id]||'',task:p.sessionTasks?.[s.id]||'',online:deviceInfo.online,live:deviceInfo.online && s.state !== 'recorded'}))
      .sort(byActivity);
    const updated = Math.max(p.added||0, ...sessions.map(s=>s.updated), sessions.length ? 0 : p.modified);
    const result = {...p, sessions, deviceInfo, updated,displayName:projectLabel(p),milestones:p.milestones||[]};
    result.status = projectStatus(result);
    return result;
  });
  const duplicates=data.duplicates||{pending:[],groups:[],separate:[]};
  const byFolder=new Map(folders.map(p=>[p.id,p]));
  const primary=new Map(),combined=new Map();
  for (const ids of duplicates.groups) {
    for (const id of ids) primary.set(id,ids[0]);
    combined.set(ids[0],combineFolders(ids.map(id=>byFolder.get(id))));
  }
  const projects=folders.filter(p=>!primary.has(p.id)||primary.get(p.id)===p.id).map(p=>combined.get(p.id)||p);
  const goal=data.goal && {...data.goal,projects:[...new Set(data.goal.projects.map(id=>primary.get(id)||id))]};
  const visible = projects.filter(p=>!p.hidden);
  const sessions = visible.flatMap(p=>p.sessions).sort((a,b)=>b.updated-a.updated);
  return {...data,rawProjects:raw,projects,duplicates,goal,primary,byFolder,visible,sessions,lookup:new Map(projects.map(p=>[p.id,p]))};
}
