import { $,phoneView,esc,icon,button,ib,tools,logo,toDate,ago,timestamp,badge,deviceLabel,titleOf,sessionLabel,taskOf,currentWork,groupSessions,
  sessionStatus,sourceLabel,sourceSummary,projectSource,projectMark,trend,sparkline,enrich } from './ui.js';
import {meter,usage,calculate,estimateLines,overviewPlan,priorities,projectPlanning,valueView,sessionGroups,money,compact} from './insights.js';
import {watchButton,watchKey,reviewContent,duplicateLabel} from './duplicates.js';
import {analysisView,analyzeAI,modelProjects,modelSummary} from './analysis.js';
import {revenuePanel,revenueForm,offerFields,readRevenueForm,previewRevenue,inPortfolio,portfolioIncome} from './revenue.js';
import {currencies} from './currencies.js';

const {phoneNav,phoneSettings,signOut,showLocked}=phoneView ? await import('./phone-view.js') : {};
const browserDemo=document.documentElement.hasAttribute('data-browser-demo')
  ? (await import('../lib/browser-demo.mjs')).createBrowserDemo() : null;
// Pages shares an origin with other projects. Keep demo preferences in this tab.
const preferences=browserDemo?{}:localStorage;
let locked=false;
let data, loading = false, timer, popupKey = '', page = 1, query = '', filter = {}, order = 'updated', reverse = true;
let inspecting, navMarkup, pending = 0;
let view = preferences.layout || 'list';
const sections = {overview:'Overview',priorities:'Priorities',projects:'All projects',starred:'Starred',sessions:'Sessions',analysis:'AI analysis',value:'Value & usage',activity:'Activity'};
let analysisTab='models',analysisSort='tokens';
let byProject=preferences.sessionLayout!=='flat',priorityTab='',valueSort='net';
const expandedGroups=new Set();
const openPanels=new Set();
let section = 'overview';
const dialog = $('#dialog');
const popup = $('#popup');
const pageSize = 10;
const mobile = () => matchMedia('(max-width: 850px)').matches;
// Keep navigation in this tab only. Never serialize form fields or report data.
history.scrollRestoration='manual';
let resume=null;
try {
  if (performance.getEntriesByType('navigation')[0]?.type==='reload') {
    if (browserDemo) {
      const previous=sessionStorage.getItem('chedboard.demo.section');
      if (Object.hasOwn(sections,previous)) section=previous;
    } else resume=JSON.parse(sessionStorage.getItem('chedboard.page'));
  }
} catch {}
if (resume && Object.hasOwn(sections,resume.section)) {
  section=resume.section;
  page=resume.page;
  query=resume.query;
  filter=resume.filter;
  order=resume.order;
  reverse=resume.reverse;
  priorityTab=resume.priorityTab;
  valueSort=resume.valueSort;
  analysisTab=resume.analysisTab;
  analysisSort=resume.analysisSort;
  for (const id of resume.groups) expandedGroups.add(id);
  for (const key of resume.panels||[]) openPanels.add(key);
} else resume=null;
function rememberPage() {
  if (!data) return;
  if (browserDemo) {
    try {sessionStorage.setItem('chedboard.demo.section',section);} catch {}
    return;
  }
  for (const el of document.querySelectorAll('#main details[data-fold]')) {
    if (el.open) openPanels.add(el.dataset.fold);else openPanels.delete(el.dataset.fold);
  }
  const review=dialog.open && dialog.classList.contains('duplicate-review') ? {
    tab:dialog.querySelector('[data-tab]').dataset.tab,focus:dialog.querySelector('.dup-pair[open]')?.dataset.pair.split('/')[0]
  }:null;
  const state={section,page,query,filter,order,reverse,priorityTab,valueSort,analysisTab,analysisSort,
    groups:[...expandedGroups],panels:[...openPanels],top:scrollY,side:$('.side-scroll')?.scrollTop||0,work:$('.live-list')?.scrollTop||0,
    inspecting:dialog.open?inspecting:null,review,dialogTop:dialog.scrollTop,
    open:[...dialog.querySelectorAll('details[data-key][open]')].map(el=>el.dataset.key)};
  try {sessionStorage.setItem('chedboard.page',JSON.stringify(state));} catch {}
}
function restorePage(state) {
  $('#search').value=query;
  $('.side-scroll').scrollTop=state.side;
  if ($('.live-list')) $('.live-list').scrollTop=state.work;
  if (state.inspecting) {
    const {id,selected}=state.inspecting;
    const p=findProject(data.primary.get(id)||id);
    if (p&&!p.hidden) {
      details(p.id,p.sessions.some(s=>s.id===selected)?selected:undefined);
      for (const el of dialog.querySelectorAll('details[data-key]')) el.open=state.open.includes(el.dataset.key);
    }
  } else if (state.review) reviewDuplicates(state.review.tab+'/'+(state.review.focus||''));
  window.scrollTo(0,state.top);
  if (dialog.open) dialog.scrollTop=state.dialogTop;
}
window.addEventListener('pagehide',rememberPage);
if (preferences.collapsed === 'true') document.body.classList.add('collapsed');
const findProject = id => data.lookup.get(id);
const findDevice = id => data.devices.find(d=>d.id===id);
const activeCLI = () => data.sessions.filter(s=>s.live && s.kind==='cli');
const currentTools = () => Object.keys(tools).filter(t=>data.sessions.some(s=>s.tool===t));
function toast(message, error = false) {
  if (locked) return;
  const el = $('#notice');
  (dialog.open ? dialog : document.body).appendChild(el);
  clearTimeout(timer);
  el.className = 'shown'+(error?' error':'');
  el.innerHTML = icon(error?'CircleAlert':'CircleCheck',17)+esc(message);
  timer = setTimeout(()=>el.className='',3500);
}
function lock(reason) {
  if (locked) return;
  locked=true;
  revision++;
  if (reason==='offline') rememberPage();
  else {
    sessionStorage.removeItem('chedboard.page');
    preferences.removeItem('reviewedMatches');
  }
  data=null;
  if (dialog.open) dialog.close();
  showLocked(reason);
}
async function checkAccess() {
  if (locked||document.hidden) return;
  try {
    const res=await fetch('/api/session',{signal:AbortSignal.timeout(8000)});
    if (!res.ok||!(await res.json()).ok) return lock('expired');
    if (!document.hidden) document.documentElement.removeAttribute('data-covered');
  } catch {lock('offline');}
}
async function request(action, fields={}, url='/api/action') {
  if (browserDemo) return browserDemo(action,fields);
  if (phoneView && action==='refresh') action='';
  if (phoneView && action) throw Error('Make changes on your computer.');

  const response = await fetch(action ? url : '/api/dashboard',action ? {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...fields})
  }:phoneView?{signal:AbortSignal.timeout(10000)}:undefined);
  if (phoneView && response.status===401) lock('expired');
  if (!response.ok) throw Error((await response.json()).error || 'Could not load the dashboard.');
  return url==='/api/companion' ? response.blob() : response.json();
}
let revision = 0;
async function update(action, fields={}) {
  const key = ++revision;
  let state;
  pending++;
  try { state = await request(action,fields); }
  finally { pending--; }
  if (revision !== key) return;
  data = enrich(state);
  if (filter.device&&!findDevice(filter.device)) delete filter.device;
  const y=scrollY;
  render();
  if (resume) {restorePage(resume);resume=null;}
  else if (!action||action==='refresh') window.scrollTo(0,y);
  return state;
}
async function sync(first=false) {
  if (locked || loading || pending || !first && document.hidden) return;
  if (!first && (dialog.open && !inspecting || popupKey)) {
    if (phoneView) await checkAccess();
    return;
  }
  loading = true;
  try {
    const fresh=await update();
    if (fresh && dialog.open && inspecting && !window.getSelection()?.toString()) {
      const {id,selected}=inspecting;
      const expanded=new Map([...dialog.querySelectorAll('details')].map(el=>[el.dataset.key,el.open]));
      const top=dialog.scrollTop;
      const p=findProject(id);
      if (!p) return dialog.close();
      details(id, p.sessions.some(s=>s.id===selected) ? selected : undefined);
      for (const el of dialog.querySelectorAll('details')) if (expanded.has(el.dataset.key)) el.open=expanded.get(el.dataset.key);
      dialog.scrollTop=top;
    }
  } catch {
    if (phoneView) return lock('offline');
    if (!data) $('#main').innerHTML = browserDemo
      ? empty('Unable to load the sample workspace','Reload the page to restart the demo.','CircleAlert',button('retry','Try again','RefreshCw'))
      : empty('Unable to reach Chedboard','Start the local server with npm start and try again.','WifiOff',button('retry','Try again','RefreshCw'));
    else {
      $('#connection').className = 'connection offline';
      $('#connection').innerHTML = '<i></i>Disconnected';
      if (Date.now()-data.scanned>60_000) {
        data = enrich({...data,devices:data.devices.map(d=>({...d,online:false}))});
        renderMain();
      }
    }
  } finally {loading=false;}
}
function navigate(next, filters={}) {
  priorityTab='';
  filter=filters; section=next; page=1; order='updated'; reverse=true; query='';
  if ($('#search')) $('#search').value='';
  document.body.classList.remove('nav-open');
  if (dialog.open) dialog.close();
  render();
  window.scrollTo(0,0);
}

function navItem(action,id,label,glyph,extra='',active=false) {
  return `<button class="nav-item ${active?'selected':''}" data-action="${action}" data-value="${esc(id)}" title="${esc(label)}" ${active?'aria-current="page"':''}>
    ${glyph}<span class="nav-label">${esc(label)}</span>${extra}</button>`;
}
const desktopSource=name=>name==='Claude'?'Claude Code':name==='ChatGPT'?'Codex':name;
function openApps(device) {
  return [...new Set(data.devices.filter(d=>d.online && (!device||device===d.id)).flatMap(d=>d.desktopApps||[]))];
}
function desktopStrip() {
  if (query || !['overview','sessions','analysis','projects'].includes(section) || filter.source ||
      filter.kind && filter.kind!=='desktop') return '';
  const apps=openApps(filter.device);
  if (!apps.length) return '';
  return `<div class="desktop-apps"><span>Open desktop apps</span>${apps.map(name=>
    `<button data-action="desktop-info" data-value="${esc(name)}"><i class="dot green"></i>${esc(name)}${icon('ChevronRight',13)}</button>`).join('')}</div>`;
}
function desktopInfo(name) {
  const open=data.devices.filter(d=>d.online && d.desktopApps?.includes(name));
  const devices=open.some(d=>d.id===filter.device)?open.filter(d=>d.id===filter.device):open;
  const tool=desktopSource(name);
  const sessions=data.sessions.filter(s=>s.tool===tool && s.kind==='desktop' &&
    devices.some(d=>d.id===(s.device||findProject(s.projectId).device)));
  const latest=sessions.find(s=>s.model);
  const help=name==='ChatGPT'?'Open a project in Codex to track its local session. Standard ChatGPT chats do not provide a project or model to this dashboard.':
    name==='Claude'?'Open a folder in Claude Code or select a local folder in Cowork. Regular Claude chats stay private.':
    'Open a project folder in this app to make its workspace discoverable.';
  showDialog(name,`<div class="app-location"><i class="dot green"></i>Open · ${esc(devices.map(d=>d.name).join(', '))}</div>
    <div class="app-record"><small>${esc(tool)} desktop · ${sessions.length} recorded session${sessions.length===1?'':'s'}</small>
      <b>${latest?esc(latest.model):'Model unavailable'}</b>
      ${latest?`<small>Last reported · ${timestamp(latest.updated)}</small>`:''}</div>
    <p>${esc(help)} Model names appear when the app records them locally.</p>
    ${sessions.length?`<footer>${button('source','View '+tool+' projects','Folder','btn primary',tool)}</footer>`:''}`);
}
function sidebar() {
  const links = {overview:'LayoutGrid',priorities:'Target', projects:'Folder', starred:'Star',sessions:'SquareTerminal',analysis:'Cpu',value:'ChartNoAxesCombined',activity:'Activity'};
  const main = Object.entries(sections).map(([id,name])=>navItem('nav',id,name,icon(links[id],19),
    id==='sessions'&&activeCLI().length?`<span class="nav-count" title="Open CLI sessions">${activeCLI().length}</span>`:'',
    id===section && !filter.source && !filter.device)).join('');
  const devices = data.devices.map(d=>navItem('device',d.id,d.name,icon(d.id==='local'?'Monitor':'Laptop',19),
    `<span class="dot ${d.online?'green':''}" title="${d.online?'Online':'Offline'}"></span>`,filter.device===d.id)).join('');
  const detected=currentTools();
  const sources = detected.map(t=>navItem('source',t,t,logo(t,19),'',filter.source===t)).join('');
  const unlinked=openApps().filter(name=>!detected.includes(desktopSource(name))).map(name=>
    navItem('desktop-info',name,name,icon('Monitor',19),'<span class="nav-count open-app">Open</span>')).join('');
  const markup = `<button class="brand" data-action="nav" data-value="overview"><img src="./logo.svg" width="34" height="34" alt=""><span>Chedboard</span></button>
  <div class="side-scroll">
    <nav>${main}</nav>
    <section class="nav-group"><div class="side-title">Devices${data.demo?'':ib('connect','Connect device','Plus','',16)}</div>
      ${devices}
      ${phoneView||data.demo?'':navItem('connect','','Add device',icon('CirclePlus',18),'').replace('nav-item','nav-item add-link')+
        navItem('phone','','Phone access',icon('Smartphone',18)).replace('nav-item','nav-item add-link')}
    </section>
    <section class="nav-group"><div class="side-title">Sources</div>${unlinked+sources || '<small>No sources yet</small>'}</section>
  </div>
  <div class="side-bottom">
    ${navItem('settings','','Settings',icon('Settings',19))}
    <button class="profile" data-action="settings" title="Workspace settings">
      <span class="avatar">${esc(data.name.charAt(0).toUpperCase())}</span><span><b>${esc(data.name)}</b><small>${phoneView?'Read-only access':'Personal workspace'}</small></span>${icon('ChevronsUpDown',15)}
    </button>
  </div>`;
  const el=$('#sidebar');
  if (navMarkup!==markup) {
    navMarkup=markup;
    const top = $('.side-scroll')?.scrollTop||0;
    el.innerHTML=markup; $('.side-scroll').scrollTop = top;
  }
}
const darkMode = () => document.documentElement.dataset.theme === 'dark';
function updateAppearanceControls() {
  const toggle = $('#theme-toggle');
  if (toggle) {
    const label = darkMode() ? 'Switch to light mode' : 'Switch to dark mode';
    toggle.setAttribute('aria-label',label);
    toggle.title = label;
    toggle.innerHTML = icon(darkMode()?'Sun':'Moon',19);
  }
  for (const option of document.querySelectorAll('.appearance button')) {
    option.setAttribute('aria-pressed',option.dataset.value===document.documentElement.dataset.appearance);
  }
}
document.addEventListener('themechange',updateAppearanceControls);
function topbar() {
  if (!$('#search')) $('#topbar').innerHTML = `<div class="crumb">
    ${ib('toggle-sidebar','Toggle sidebar','PanelLeft','',19)}
    <span class="divider"></span><span class="trail">Workspace</span>${icon('ChevronRight',14,'trail')}<b id="crumb-page"></b>
  </div><div class="top-tools">
    <label class="search">${icon('Search',16)}<input id="search" aria-label="Search projects" autocomplete="off" placeholder="Search projects…">
    <kbd>${icon('Command',12)} K</kbd>${ib('clear-search','Clear search','X','',15)}</label>
    <span class="connection" id="connection"></span>
    <div class="utilities">
      <button id="theme-toggle" class="icon-btn" data-action="toggle-theme"></button>
      ${ib('notifications','Notifications','Bell','',19,'bell')}
    </div>
  </div>`;
  if (!$('#theme-toggle').title) updateAppearanceControls();
  $('#crumb-page').textContent = sections[section];
  $('#connection').className = 'connection'+(data.devices[0].online?'':' offline');
  $('#connection').innerHTML = '<i></i>'+(data.demo?'Demo':!data.devices[0].online?'Offline':data.tracking===false?'Manual':'Live');
  $('#connection').title=(data.demo?'Sample activity':data.tracking===false?'Local tracking is off':'Scans every 15 seconds')+' · '+toDate(data.scanned);
  const matches=watchKey(data);
  $('.bell').classList.toggle('unread',data.sessions.some(s=>s.updated>Number(preferences.lastRead||Date.now()-864e5)) || data.warnings.length>0 ||
    !!matches && matches!==preferences.reviewedMatches);
  $('.search').classList.toggle('has-query',!!query);
}
function render() {
  document.title = sections[section]+(browserDemo?' · Chedboard demo':' · Chedboard');
  sidebar(); topbar(); renderMain();
  if (phoneView) phoneNav(section);
}
function metrics() {
  const live = data.visible.filter(p=>p.status==='Running');
  const ai = data.sessions.filter(s=>s.tool!=='Terminal');
  const cli = activeCLI();
  const cards = [
    ['Total projects','Folder','blue',data.visible.length,data.visible,'Visible projects, counting each group once'],
    ['Running now','Activity','teal',live.length,live,'Projects with a running command, server, or busy AI tool'],
    ['AI sessions','Sparkles','coral',ai.length,ai,'Recorded AI sessions and editor workspaces, including CLI'],
    ['CLI sessions','SquareTerminal','amber',cli.length,data.sessions.filter(s=>s.kind==='cli'),'Open project terminals, including AI tools']
  ];
  return `<div class="metrics">${cards.map(([name,glyph,color,count,items,tip],i)=>{
    const values = trend(items,i===3?0.25:1,16);
    return `<button class="metric ${color}" data-action="metric" data-value="${i}" title="${tip}. Chart shows starts or updates in this group over the last ${i===3?4:16} weeks.">
      <span class="metric-title"><span class="metric-icon">${icon(glyph,19)}</span>${name}</span>
      <span class="metric-body"><strong>${count.toLocaleString()}</strong>${sparkline(values,color)}</span></button>`;
  }).join('')}</div>`;
}
const statusNames = ['Running','Idle','Inactive','Offline'];
function trackingNotice() {
  if (phoneView || section!=='overview' || query) return '';
  if (browserDemo) return `<section class="panel arr-start tracking-notice">
    <div><h3>Interactive demo</h3><small>Try editing a milestone or a goal. The projects are fictional and edits reset on reload.</small></div>
    <div class="demo-actions">
      ${button('reset-demo','Reset demo','RotateCw')}
      <a class="btn primary" href="https://github.com/worachetdee/chedboard" target="_blank" rel="noopener noreferrer">View on GitHub ${icon('ArrowUpRight',16)}</a>
    </div></section>`;
  if (data.demo) return `<section class="panel arr-start tracking-notice">
    <div><h3>Sample workspace</h3><small>All activity is fictional. Changes reset when you stop the demo.</small></div>
    ${button('nav','View priorities','Target','btn','priorities')}</section>`;
  if (data.tracking) return '';
  return `<section class="panel arr-start tracking-notice">
    <div><h3>Track local activity</h3><small>Discover projects from AI app logs and running terminals. This scans folder paths, short task titles, processes, ports and usage every 15 seconds. You can also add folders manually.</small></div>
    ${button('tracking','Enable tracking','Activity','btn primary','on')}</section>`;
}
function heading() {
  return `<div class="heading"><h1>${sections[section]}</h1>
    ${section==='overview'||section==='projects'?watchButton(data):''}
    <div class="page-actions">
    <button class="refresh" data-action="refresh" title="Refresh projects" aria-label="Refresh projects">${icon('RefreshCw',15)}<span>Updated ${ago(data.scanned).toLowerCase()}</span></button>
    ${section==='overview'&&!data.goal?button('goal','Set goal','Target','btn goal-action'):''}
    ${section==='analysis'?button('nav','Value & usage','ChartNoAxesCombined','btn','value'):section==='priorities'?button('step','Add milestone','Plus','btn primary'):section==='value'?button('estimate','Estimate value','Plus','btn primary'):data.demo?'':button('add','Add project','Plus','btn primary')}
    </div></div>${desktopStrip()}${data.warnings.length ? `<button class="warning" data-action="notifications">${icon('CircleAlert',17)}${esc(data.warnings[0])}</button>`:''}`;
}
function toolbar(total,isProjects) {
  const device = findDevice(filter.device);
  const applied = [filter.status,filter.source,filter.kind,filter.live,filter.ai,filter.portfolio].filter(Boolean).length;
  return `<div class="toolbar">
    <div class="table-title"><h2>${isProjects?'Projects':section==='activity'?'Recent activity':byProject?'Project groups':'Sessions'}</h2><span class="counter">${total}</span></div>
    <div class="controls">
    ${section==='sessions'?`<button class="btn ${byProject?'filtered':''}" data-action="grouping" aria-label="Group by project" title="Group by project" aria-pressed="${byProject}">${icon('Layers',15)}<span>Group by project</span></button>`:''}
    <button class="btn select-btn ${device?'filtered':''}" data-action="device-menu">${icon('Laptop',16)}<span>${device?esc(device.name):'All devices'}</span>${icon('ChevronDown',14)}</button>
    <button class="btn ${applied?'filtered':''}" data-action="filter-menu">${icon('SlidersHorizontal',15)}Filter${applied?`<span class="active-num">${applied}</span>`:''}</button>
    ${isProjects?`<div class="switch">${ib('view','List view','List','list',17,view==='list'?'chosen':'')}${ib('view','Grid view','LayoutGrid','grid',16,view==='grid'?'chosen':'')}</div>`:''}
    </div>
  </div>`;
}
const labels = {live:'Live only',ai:'AI only',kind:'',source:'',status:'',device:''};
function chips() {
  const entries = Object.entries(filter).filter(([,v])=>v);
  if (!entries.length && !query) return '';
  return `<div class="chips">${entries.map(([key,v])=>`<button data-action="unfilter" data-value="${key}">${esc(key==='device'?findDevice(v)?.name:key==='kind'?sessionLabel({kind:v}):labels[key]||v)}${icon('X',13)}</button>`).join('')}
    ${query?`<button data-action="clear-search">“${esc(query)}”${icon('X',13)}</button>`:''}
    <button class="reset" data-action="reset">Clear all</button>
  </div>`;
}
function match(p,session) {
  if (filter.portfolio&&!inPortfolio(p,data.revenue?.base)) return false;
  if (filter.device && (session ? filter.device!==(session.device||p.device) : !(p.folders||[p]).some(f=>f.device===filter.device))) return false;
  const sessions = session ? [session] : p.sessions.filter(s=>!filter.device||filter.device===(s.device||p.device));
  if (filter.status && filter.status!==(session?sessionStatus(session):p.status)) return false;
  if ((filter.source||filter.kind||filter.ai||filter.live) && !sessions.some(s=>
    (!filter.source || s.tool===filter.source) && (!filter.kind || s.kind===filter.kind) &&
    (!filter.live || s.live) && (!filter.ai || s.tool!=='Terminal'))) return false;
  if (query) {
    const text=[...(p.folders||[p]).flatMap(f=>[f.name,titleOf(f),f.path,f.notes,f.branch,f.deviceInfo.name]),...p.milestones.map(m=>m.title),...sessions.flatMap(s=>[s.tool,s.model,s.accounting?.models?.map(m=>m.name).join(' '),s.kind,s.tty,s.command,s.pid,s.note,s.task,s.label,s.ports?.join(' ')])].join(' ').toLowerCase();
    if (!query.toLowerCase().trim().split(/\s+/).every(term=>text.includes(term))) return false;
  }
  return true;
}
function tableHead(title,id,cls='') {
  return `<th class="${cls}" ${order===id?`aria-sort="${reverse?'descending':'ascending'}"`:''}><button data-action="sort" data-value="${id}">${title}${order===id ? icon(reverse?'ArrowDown':'ArrowUp',13) : id==='name'?icon('ArrowUpDown',13):''}</button></th>`;
}
function star(p) {
  if (phoneView) return p.starred?`<span class="star is-starred" aria-label="Starred">${icon('Star',16)}</span>`:'';
  return ib('star',p.starred?'Remove from starred':'Add to starred','Star',p.id,16,'star '+(p.starred?'is-starred':''));
}
function projectTitle(p) {
  const task=currentWork(p);
  return `<div class="project-name">${projectMark(p)}<div><button data-action="details" data-value="${p.id}" title="${esc(titleOf(p))}">${esc(titleOf(p))}</button>
    <small title="${esc(task?task+' · '+p.path:p.path)}">${p.folders?p.folders.length+' folders · ':''}${esc(task||p.path)}</small>${meter(p,true)}</div></div>`;
}
function rowActions(p) {
  if (phoneView) return `<div class="row-actions">${star(p)}${icon('ChevronRight',16)}</div>`;
  return `<div class="row-actions">${star(p)}${ib('more','More actions for '+titleOf(p),'Ellipsis',p.id,19)}</div>`;
}
function matchingSource(p) {
  return projectSource(p.sessions.filter(s=>(!filter.device||filter.device===(s.device||p.device)) &&
    (!filter.source||s.tool===filter.source) && (!filter.kind||s.kind===filter.kind) &&
    (!filter.live||s.live) && (!filter.ai||s.tool!=='Terminal')));
}
function primarySource(p) {
  const s = matchingSource(p);
  if (!s) return `<span class="source-label">${icon('Folder',16)}Manual</span>`;
  const others=[...new Set(p.sessions.filter(t=>t.live&&t.tool!==s.tool).map(t=>t.tool))];
  const label=sourceLabel(s,!s.live && s.tool!=='Terminal' && others.length>0);
  if (!others.length || view==='grid') return label;
  return `<div class="multi-source">${label}<span class="extra" title="Also open · ${esc(others.join(', '))}">+${others.length}</span></div>`;
}
function projectRows(items) {
  if (view==='grid') return `<div class="project-grid">${items.map(p=>`<article data-project="${p.id}">
    <div>${projectMark(p)}${rowActions(p)}</div>
    <button class="grid-name" data-action="details" data-value="${p.id}">${esc(titleOf(p))}</button>
    <small title="${esc(p.path)}">${esc(currentWork(p)||p.path)}</small>${meter(p)}
    <div>${primarySource(p)}${badge(p.status)}</div><div class="grid-bottom">${deviceLabel(p.deviceInfo)}${timestamp(p.updated)}</div>
  </article>`).join('')}</div>`;
  return `<table class="project-table">
  <thead><tr>${tableHead('Project','name') }${tableHead('Status','status') }${tableHead('Source','source','source-col') }${tableHead('Device','device','device-col') }${tableHead('Last activity','updated','time-col')}<th aria-label="Actions"></th></tr></thead>
  <tbody>${items.map(p=>`<tr data-project="${p.id}">
    <td>${projectTitle(p)}</td><td>${badge(p.status)}</td><td class="source-col">${primarySource(p)}</td>
    <td class="device-col">${deviceLabel(p.deviceInfo)}</td><td class="time-col">${timestamp(p.updated)}</td><td>${rowActions(p)}</td></tr>`).join('')}</tbody>
  </table>`;
}
function sessionInfo(s) {
  return [s.tty,s.command,s.pid?'PID '+s.pid:'',s.ports?.map(port=>':'+port).join(' ')].filter(Boolean).join(' · ');
}
function sessionsTable(items) {
  return `<table class="session-table"><thead><tr>${tableHead('Project','name') }${tableHead('Status','status') }${tableHead('Source','source','source-col')}
    ${tableHead('Session','kind','kind-col') }${tableHead('Device','device','device-col') }${tableHead('Last activity','updated','time-col')}</tr></thead>
    <tbody>${items.map(s=>{
      const p=findProject(s.projectId);
      return `<tr data-project="${p.id}" data-session="${s.id}"><td><div class="project-name">${projectMark(p,true)}<div>
        <button data-action="session" data-value="${p.id}/${s.id}">${esc(titleOf(p))}</button>
        <small title="${esc(sessionInfo(s))}">${esc(taskOf(p,s))}</small></div></div></td>
        <td>${badge(sessionStatus(s))}</td><td class="source-col">${sourceLabel(s)}</td><td class="kind-col">${sessionLabel(s)}</td>
        <td class="device-col">${deviceLabel(s.deviceInfo||p.deviceInfo)}</td><td class="time-col">${timestamp(s.updated)}</td></tr>`;
    }).join('')}</tbody></table>`;
}
function activityFeed(items) {
  let day='';
  return `<div class="feed">${items.map(s=>{
    const p=findProject(s.projectId);
    const date = new Date(s.updated).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'});
    const newDay = date!==day;
    day=date;
    return `${newDay?`<h3>${date}</h3>`:''}<button data-action="session" data-value="${p.id}/${s.id}">
      ${logo(s.tool,22)}<span><b>${esc(titleOf(p))}</b><small>${esc(sourceSummary(s))} · ${esc(taskOf(p,s))} · ${sessionLabel(s)} · ${esc((s.deviceInfo||p.deviceInfo).name)}</small></span>${badge(sessionStatus(s))}${timestamp(s.updated)}${icon('ChevronRight',15)}</button>`;
  }).join('')}</div>`;
}
function empty(title,body,glyph,action='') {
  return `<div class="empty">${icon(glyph,28)}<h3>${esc(title)}</h3><p>${esc(body)}</p>${action}</div>`;
}
function pagination(total,count) {
  const start=(page-1)*pageSize;
  return `<div class="pagination"><span>Showing <b>${start+1}–${Math.min(start+pageSize,total)}</b> of <b>${total}</b></span>
  <div><button data-action="page" data-value="${page-1}" aria-label="Previous page" ${page===1?'disabled':''}>${icon('ChevronLeft',15)}</button>
  ${Array.from({length:count},(_,i)=>i+1).filter(n=>n===1||n===count||Math.abs(n-page)<=1||n<4&&page<4||n>count-3&&page>count-3)
      .map((n,i,a)=>(n-a[i-1]>1?'<span>…</span>':'')+`<button class="${n===page?'current':''}" data-action="page" data-value="${n}">${n}</button>`).join('')}
  <button data-action="page" data-value="${page+1}" aria-label="Next page" ${page===count?'disabled':''}>${icon('ChevronRight',15)}</button></div></div>`;
}
function comparison(item) {
  const p = item.projectId?findProject(item.projectId):item;
  return {name:titleOf(p),device:(item.deviceInfo||p.deviceInfo).name,source:item.tool || (order==='source' && matchingSource(p)?.tool) || 'Manual',
    status:item.status||sessionStatus(item),kind:item.kind,updated:item.updated}[order];
}
function analysisProjects() {
  return data.visible.filter(p=>match(p)).map(p=>filter.device&&p.folders ?
    {...p,sessions:p.sessions.filter(s=>s.device===filter.device),milestones:p.folders.filter(f=>f.device===filter.device).flatMap(f=>f.milestones)}:p);
}
document.addEventListener('toggle',e=>{
  const key=e.target.dataset?.fold;
  if (!key||!e.target.isConnected) return;
  if (e.target.open) openPanels.add(key);else openPanels.delete(key);
},true);
function renderMain() {
  renderSection();
  for (const el of document.querySelectorAll('#main details[data-fold]')) {
    if (openPanels.has(el.dataset.fold)) el.open=true;
  }
}
function renderSection() {
  if (section==='analysis') {
    $('#main').innerHTML=heading()+chips()+analysisView(analysisProjects(),data.devices,filter.device,analysisTab,analysisSort,data);
    return;
  }
  if (section==='priorities'||section==='value') {
    const shown=data.visible.filter(p=>match(p));
    $('#main').innerHTML=heading()+chips()+(section==='priorities'?revenuePanel(data)+priorities(data,shown,priorityTab):revenuePanel(data,true)+portfolioIncome(data)+valueView(shown,data.currency,valueSort));
    return;
  }
  const projects = section!=='sessions' && section!=='activity';
  const grouped=section==='sessions'&&byProject;
  let result = projects ? data.visible.filter(p=>(section!=='starred'||p.starred)&&match(p))
    : data.sessions.filter(s=>match(findProject(s.projectId),s));
  if (grouped) result=groupSessions(result,data.lookup);
  result.sort((a,b)=>{
    const first=comparison(a),second=comparison(b);
    return (reverse?-1:1)*(typeof first==='number'?first-second:first.localeCompare(second));
  });
  const count=Math.ceil(result.length/pageSize);
  page=Math.max(1,Math.min(page,count));
  const items=result.slice((page-1)*pageSize,page*pageSize);
  const subtitle = section==='sessions' ? `<div class="tabs">${[['','All sessions'],['cli','CLI'],['desktop','Desktop'],['server','Servers']].map(([id,label])=>
    `<button data-action="kind" data-value="${id}" class="${(filter.kind||'')===id?'current':''}">${label}</button>`).join('')}
    <label><input type="checkbox" id="live" ${filter.live?'checked':''}>Live only</label></div>`:'';
  const nothing = query||Object.values(filter).some(Boolean) ? empty('No matching results','Try a different search or clear your filters.','Search',button('reset','Clear all filters',''))
    : section==='starred' ? empty('No starred projects',phoneView?'Star a project on your computer to keep it here.':'Use the star next to a project to keep it here.','Star',button('nav','Browse projects','','btn','projects'))
    : empty(projects?'No projects yet':'No session activity yet',data.tracking===false?'Add a folder or enable local tracking in Settings.':'Open an AI app or a terminal in a project folder to start tracking.','FolderOpen',button('refresh','Refresh','RefreshCw'));
  // A background window can still report the last button as its active element.
  const focused=document.activeElement;
  const prev = document.hasFocus() && $('#main').contains(focused) && focused?.dataset.action
    ? [focused.dataset.action,focused.dataset.value] : null;
  const workTop=$('.live-list')?.scrollTop||0;
  $('#main').innerHTML = heading()+trackingNotice()+(section==='overview'&&!query?revenuePanel(data,true)+metrics()+overviewPlan(data.visible,data.goal,data.currency,data.revenue,data):'')+subtitle+`<section class="panel directory">
    ${toolbar(result.length,projects)}${chips()}
    ${items.length ? (projects ? projectRows(items) : section==='activity'?activityFeed(items):grouped?sessionGroups(items,expandedGroups):sessionsTable(items)) + pagination(result.length,count) : nothing}
    </section>`;
  if ($('.live-list')) $('.live-list').scrollTop=workTop;
  if (prev && document.hasFocus()) [...$('#main').querySelectorAll('button')].find(b=>b.dataset.action===prev[0] && b.dataset.value===prev[1])?.focus({preventScroll:true});
}

function hidePopup() {
  popup.hidden=true; popupKey='';popup.innerHTML='';
}
let popupScroll=0;
function showPopup(key,anchor,content,cls='') {
  if (popupKey===key) return hidePopup();
  popupKey=key;
  popup.className=cls; popup.innerHTML=content; popup.hidden=false;
  const rect=anchor.getBoundingClientRect();
  popupScroll=window.scrollY;
  const w=popup.offsetWidth,h=popup.offsetHeight;
  const left=Math.max(10,Math.min(innerWidth-w-10,rect.right-w));
  const top=rect.bottom+h+16>innerHeight&&rect.top>h+10?rect.top-h-6:Math.min(rect.bottom+6,innerHeight-h-10);
  Object.assign(popup.style,{left:left+'px',top:Math.max(10,top)+'px'});
}
function menuItem(action,value,text,glyph,chosen=false) {
  return `<button data-action="${action}" data-value="${esc(value)}" class="menu-item ${chosen?'current':''}">${glyph}<span>${esc(text)}</span>${chosen?icon('Check',15):''}</button>`;
}
function filters(anchor) {
  const status = ['sessions','activity'].includes(section) ? ['Running','Open','Past','Offline'] : statusNames;
  showPopup('filter-menu',anchor,`<form id="filters">
    <div class="menu-heading"><b>Filters</b><button type="button" data-action="reset">Clear all</button></div>
    <label>Status<select name="status"><option value="">All statuses</option>${status.map(t=>`<option ${filter.status===t?'selected':''}>${t}</option>`).join('')}</select></label>
    <label>Source<select name="source"><option value="">All sources</option>${currentTools().map(t=>`<option ${filter.source===t?'selected':''}>${t}</option>`).join('')}</select></label>
    <label>Session type<select name="kind"><option value="">All types</option>${['cli','desktop','server'].map(t=>`<option value="${t}" ${filter.kind===t?'selected':''}>${sessionLabel({kind:t})}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" name="live" ${filter.live?'checked':''}> Live sessions only</label>
    <button class="btn primary">Apply filters</button>
  </form>`,'filters-menu');
}
function notifications(anchor) {
  const messages = data.sessions.slice(0,5);
  showPopup('notifications',anchor,`<div class="menu-heading"><b>Notifications</b><button data-action="nav" data-value="activity">View activity</button></div>
    ${watchButton(data)}
    ${data.warnings.map(w=>`<p>${esc(w)}</p>`).join('')}
    ${messages.map(s=>`<button class="alert-row" data-action="session" data-value="${s.projectId}/${s.id}">${logo(s.tool,20)}
    <span><b>${esc(titleOf(findProject(s.projectId)))}</b><small>${s.tool} · ${sessionLabel(s)} · ${sessionStatus(s)}</small></span>${timestamp(s.updated)}</button>`).join('')||'<p>No recent activity.</p>'}`,'alerts');
  preferences.lastRead=Date.now();
  preferences.reviewedMatches=watchKey(data);
  $('.bell').classList.remove('unread');
}
function showDialog(title,content,cls='') {
  inspecting=null;
  if (dialog.contains($('#notice'))) document.body.appendChild($('#notice'));
  hidePopup(); document.body.classList.remove('nav-open');
  dialog.className=cls;
  dialog.innerHTML=`<div class="dialog-head"><h2 id="modal-title">${esc(title)}</h2>${ib('close','Close','X')}</div><div class="dialog-content">${content}</div>`;
  dialog.setAttribute('aria-labelledby','modal-title');
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
  dialog.querySelector('[autofocus]')?.focus();
}
const formFooter = (label,glyph='',extra='') => `<div class="form-error" role="alert"></div><footer>${extra}<button class="btn" type="button" data-action="close">Cancel</button>
  <button class="btn primary" type="submit">${glyph?icon(glyph,16):''}${label}</button></footer>`;
function addProject() {
  showDialog('Add project',`<form id="add">
    <p>Track a folder on ${esc(data.devices[0].name)}. ${data.tracking?'Matching AI and terminal sessions will appear automatically.':'Local session tracking is off. You can turn it on in Settings.'}</p>
    <label>Folder path<input autofocus name="path" required maxlength="2048" placeholder="~/Projects/my-app" autocomplete="off"></label>
    <label>Display name <span>(optional)</span><input name="name" maxlength="64" placeholder="Use the folder name"></label>
    ${formFooter('Add project','Plus')}</form>`);
}
function settings() {
  const hidden=data.projects.filter(p=>p.hidden);
  const appearance=`<h3 id="appearance-label">Appearance</h3>
    <div role="group" aria-labelledby="appearance-label" class="appearance">
      ${button('appearance','Light','Sun','mode','light')}
      ${button('appearance','Dark','Moon','mode','dark')}
      ${button('appearance','System','Monitor','mode','system')}
    </div>`;
  if (phoneView) {
    showDialog('Settings',appearance+phoneSettings(data));
    updateAppearanceControls();
    return;
  }
  showDialog('Settings',appearance+`
    ${data.demo?'<hr><h3>Sample workspace</h3><p>Local tracking and device pairing are unavailable in the demo.</p>':`
    <hr><div class="split"><h3>Local activity</h3>
      ${button('tracking',data.tracking?'Pause tracking':'Enable tracking','Activity','btn',data.tracking?'off':'on')}</div>
    <p>Tracking reads AI app metadata, usage logs, folder paths, short task titles, processes and listening ports. Pausing stops new local scans. Saved plans and history remain on disk. Paired laptops report independently.</p>
    <hr><div class="split"><h3>Mobile browser</h3>${button('phone','Phone access','Smartphone','btn')}</div>
    <p>Pair a browser on your private network for read-only access.</p>`}
    <hr><form id="profile">
    <label>Display name<input name="name" value="${esc(data.name)}" required maxlength="32"></label>
    <input type="hidden" name="local" value="${esc(data.devices[0].name)}">
    <label>Estimate currency<select name="currency">${currencies.map(c=>`<option ${c===data.currency?'selected':''}>${c}</option>`).join('')}</select></label>
    <small>Changes the currency label for all estimates without converting amounts.</small>
    ${formFooter('Save changes')}</form>
    <hr><div class="split"><h3>Devices</h3>${data.demo?'':ib('connect','Add device','Plus')}</div>
    ${data.devices.map(d=>`<div class="setting-row"><div>${deviceLabel(d)}<small>${d.online?'Online':d.scanned?'Last report '+ago(d.scanned).toLowerCase():'Awaiting first report'}</small></div>
      ${ib('rename-device','Rename '+d.name,'Pencil',d.id)}
      ${d.id!=='local'?ib('paired','Setup instructions','Download',d.id)+ib('disconnect','Remove device','Unplug',d.id):badge('Online')}</div>`).join('')}
    ${hidden.length?`<hr><h3>Hidden projects</h3>${hidden.map(p=>`<div class="setting-row"><div><b>${esc(titleOf(p))}</b><small>${esc(p.path)}</small></div>${button('restore','Restore','Eye','btn',p.id)}</div>`).join('')}`:''}
    <hr><div class="split"><h3>Duplicate projects</h3>${button('duplicates','Review','Copy','link')}</div>
    <p>${duplicateLabel(data.duplicates.pending.length)} · ${data.duplicates.groups.length} grouped · ${data.duplicates.separate.length} kept separate</p>
    <hr><h3>About tracking</h3><p>Each scan checks project metadata, current terminals and listening development servers. Open sessions without a running task appear as idle. Closed terminal records are kept for up to 30 days.</p>
    <p>When enabled, local scans run every 15 seconds. Other devices report every 20 seconds and go offline after 75 seconds without a report.</p>`);
  updateAppearanceControls();
}
function connect() {
  const addresses=data.addresses;
  showDialog('Connect a device',`<form id="connect">
    <p>Track another Mac or Linux laptop on your private network. You’ll run a small Node.js companion on that laptop.</p>
    <label>Device name<input name="name" autofocus required placeholder="Work laptop" maxlength="32"></label>
    <label>This computer’s network address<select required name="host">${addresses.map(ip=>`<option>${esc(ip)}</option>`).join('') || '<option value="">No private address available</option>'}</select></label>
    <p>${addresses.length?'This opens an HTTPS receiver for reports. The dashboard stays local. Reports include paths, branches, short task labels, token totals, session times, process names, IDs and ports.':'Connect this computer to a private network, then refresh the dashboard.'}</p>
    ${formFooter('Create companion','Laptop')}</form>`);
}
function renameDevice(id) {
  const device=findDevice(id);
  showDialog('Rename device',`<form id="rename-device">
    <input type="hidden" name="id" value="${esc(id)}">
    <label>Device name<input name="name" autofocus required maxlength="32" value="${esc(device.name)}"></label>
    <p>This changes the name in Chedboard. Your connection and project history stay intact.</p>
    ${formFooter('Save name','Check')}</form>`);
  dialog.querySelector('[name=name]').select();
}
function paired(id) {
  const device=findDevice(id);
  const updating=device.scanned&&!device.timeReports;
  showDialog((updating?'Update ':'Set up ')+device.name,`<ol class="steps">
    <li><b>Transfer the companion</b><p>Download the file and transfer it privately to the other laptop. It contains a credential for this device. ${updating?'The existing pairing will keep working.':''}</p>
      ${button('download','Download companion','Download','btn primary',id)}</li>
    <li><b>Start it on the other laptop</b><p>${updating?'Stop the old companion with Ctrl+C, replace its file with the download, then restart it.':'With Node.js 22.13+ and lsof installed, run this in the folder containing the download.'}</p>
      <div class="command"><code>node chedboard-agent.mjs</code>${ib('copy-command','Copy command','Copy')}</div></li>
    <li><b>Keep both computers connected</b><p>Leave the command running on the same private network. Press Ctrl+C to stop. Reports go to ${esc(device.host)}.</p></li>
    </ol><footer>${button('settings','Manage devices','','btn') }${button('close','Done','Check','btn primary')}</footer>`);
}
function confirmRemove(id) {
  showDialog('Remove device?',`<p>This revokes the companion for ${esc(findDevice(id).name)} and removes its reports from this dashboard. Files on the laptop stay in place.</p>
    <footer>${button('settings','Cancel','')}${button('forget','Remove device','Unplug','btn danger',id)}</footer>`);
}
function showSessions(p,selected) {
  const sessions = selected ? p.sessions.filter(s=>s.id===selected) : p.sessions;
  return sessions.map(s=>`<details data-key="${esc(s.id)}" class="session-detail" ${s.live||selected?'open':''}>
    <summary><span class="source-label">${logo(s.tool)}<span>${esc(s.tool)}</span></span><small>${sessionLabel(s)}</small>${badge(sessionStatus(s))}${icon('ChevronDown',15)}</summary>
    <dl>
    <dt>Task</dt><dd>${esc(taskOf(p,s))}</dd>
    ${s.sourceId?`<dt>Device</dt><dd>${deviceLabel(s.deviceInfo)}</dd>`:''}
    ${s.action&&s.live?`<dt>Last action</dt><dd>${esc(s.action)}</dd>`:''}
    ${s.tool!=='Terminal'?`<dt>Tokens used</dt><dd>${s.tokens?s.tokens.toLocaleString():s.indexing?'Updating…':'Not reported'}</dd>`:''}
    ${modelSummary({sessions:[s]})}
    ${s.accounting?.priced?`<dt>API equivalent</dt><dd>${money(usage({sessions:[s]}).usd,'USD')} · ${compact(s.accounting.cached)} cached</dd>`:''}
    ${s.folder?`<dt>Folder</dt><dd>${esc(s.folder)}</dd>`:''}
    ${s.tty?`<dt>Terminal</dt><dd>${esc(s.tty)}</dd>`:''}
    ${s.command?`<dt>${s.pid?'Process':'Type'}</dt><dd>${esc(s.command)} ${s.pid?' · PID '+s.pid:''}</dd>`:''}
    ${s.start?`<dt>Started</dt><dd>${toDate(s.start)}</dd>`:''}
    <dt>Last activity</dt><dd>${toDate(s.updated)}</dd>
    ${s.ports?.length?`<dt>Ports</dt><dd>${s.ports.map(n=>!phoneView&&!data.demo&&(s.device||p.device)==='local'&&s.live?
      `<a class="port-link" href="http://localhost:${n}/" target="_blank" rel="noreferrer">:${n}${icon('ArrowUpRight',12)}</a>`:':'+n).join(' ')}</dd>`:''}
    </dl>
    ${s.note?`<p class="notes">${esc(s.note)}</p>`:''}
    <div class="session-note">${button('session-note',s.note?'Edit session note':'Add session note','Pencil','link',p.id+'/'+s.id)}</div>
    </details>`).join('') || '<p>No sessions detected in this folder.</p>';
}
function editSessionNote(value) {
  const [id,sessionId]=value.split('/');
  const p=findProject(id),s=p.sessions.find(s=>s.id===sessionId);
  showDialog('Session note',`<form id="edit" data-return="${id}" data-session="${esc(sessionId)}"><input type="hidden" name="id" value="${s.sourceId||id}">
    <input type="hidden" name="sessionId" value="${esc(s.originalId||sessionId)}">
    <div><h3>${esc(titleOf(p))}</h3><p>${esc(s.tool)} · ${esc(sessionInfo(s)||sessionLabel(s))}</p></div>
    <label>Task name<input name="task" maxlength="120" value="${esc(s.task)}" placeholder="${esc(taskOf(p,{...s,task:''}))}"></label>
    <label>Notes<textarea name="sessionNote" autofocus placeholder="What are you working on in this session?" rows="5" maxlength="1500">${esc(s.note)}</textarea></label>
    ${formFooter('Save note','Check')}</form>`);
}
function details(id,selected) {
  id=data.primary.get(id)||id;
  const p=findProject(id);
  if (!p) return;
  const source=data.byFolder.get(p.sessions.find(s=>s.id===selected)?.sourceId)||p;
  const possible=data.duplicates.pending.some(m=>m.a===id||m.b===id);
  showDialog(selected?'Session details':'Project details',`<div class="detail-title">${projectMark(p)}<h2>${esc(titleOf(p))}</h2>${star(p)}</div>
    <div class="path">${esc(source.path)}${ib('copy','Copy folder path','Copy',source.id,15)}</div>
    <dl>
    <dt>Status</dt><dd>${badge(source.status)}</dd>
    <dt>Device</dt><dd>${deviceLabel(source.deviceInfo)}</dd>
    ${source.branch?`<dt>${source.folders?'Main folder':'Git branch'}</dt><dd>${icon('GitBranch',15)}${esc(source.branch)}</dd>`:''}
    <dt>Last activity</dt><dd>${timestamp(source.updated)}</dd>
    ${!selected&&currentWork(p)?`<dt>Working on</dt><dd>${esc(currentWork(p))}</dd>`:''}
    ${possible?`<dt>Possible match</dt><dd>${button('duplicates','Review duplicate','Copy','link','pending/'+id)}</dd>`:''}
    ${inPortfolio(p,data.revenue?.base)?`<dt>Shared income</dt><dd>${esc(data.revenue.base.name)} · ${money(data.revenue.base.monthly,data.revenue.base.currency)}/mo across all projects</dd>`:''}
    </dl>
    ${p.folders&&!selected?`<hr><div class="split"><h3>Grouped folders</h3>${button('duplicates',phoneView?'View groups':'Manage','Layers','link','groups/'+id)}</div>
      ${p.folders.map(f=>`<div class="setting-row"><div>${deviceLabel(f.deviceInfo)}<small>${esc(f.path)}${f.branch?' · '+esc(f.branch):''}</small></div>${ib('copy','Copy folder path','Copy',f.id,15)}</div>`).join('')}`:''}
    ${selected?'':projectPlanning(p,data.currency,data.goal)+
      (p.sessions.some(s=>s.tool!=='Terminal'||s.active?.length)?`<hr><h3>Time & AI analysis</h3><dl class="project-ai">${modelSummary(p)}</dl>`:'')}
    <hr><div class="split"><h3>${selected?'Session':'Sessions · '+p.sessions.length}</h3>
    ${selected?button('details','View project','ArrowRight','link',id):''}</div>
    ${showSessions(p,selected)}
    ${selected?'':`<hr><div class="split"><h3>Notes</h3>${button('edit',p.notes?'Edit':'Add notes','Pencil','link',id)}</div>
      <p class="notes">${esc(p.notes||'No notes yet.')}</p>
      <footer>${button('hide','Hide project','EyeOff','btn',id)}${button('edit','Edit project','Pencil','btn primary',id)}</footer>`}`,'drawer');
  inspecting={id,selected};
}
function editProject(id) {
  const p=findProject(id);
  showDialog('Edit project',`<form id="edit"><input type="hidden" name="id" value="${id}">
    <label>Display name<input name="alias" placeholder="${esc(p.displayName)}" value="${esc(p.alias)}" maxlength="64"></label>
    <label>Notes<textarea name="notes" autofocus placeholder="What’s next for this project?" rows="5" maxlength="3000">${esc(p.notes)}</textarea></label>
    ${formFooter('Save changes','Check')}</form>`);
}
function showMore(anchor,id) {
  const p=findProject(id);
  showPopup('more'+id,anchor,
    menuItem('details',id,'Project details',icon('FolderOpen',16))+
    menuItem('step',id,'Add milestone',icon('Flag',16))+
    menuItem('estimate',id,'Estimate value',icon('ChartNoAxesCombined',16))+
    menuItem('star',id,p.starred?'Unstar project':'Star project',icon('Star',16))+
    menuItem('edit',id,'Edit project',icon('Pencil',16))+
    menuItem('copy',id,'Copy path',icon('Copy',16))+
    '<hr>'+menuItem('hide',id,'Hide project',icon('EyeOff',16)));
}
function reviewDuplicates(value='pending') {
  const [tab,focus]=(value||'pending').split('/');
  preferences.reviewedMatches=watchKey(data);
  topbar();
  showDialog('Duplicate projects',reviewContent(data,tab,focus),'duplicate-review');
  if (focus) dialog.querySelector('.dup-pair[open]')?.scrollIntoView({block:'center'});
}
async function perform(action,v,target) {
  if (!['more','filter-menu','device-menu','notifications'].includes(action)) hidePopup();
  if (data?.demo && ['phone','add','connect','tracking','download'].includes(action)) return toast('Unavailable in the sample workspace.');
  switch(action) {
    case 'reset-demo':
      if (browserDemo) {
        expandedGroups.clear();
        openPanels.clear();
        await update(action);
        navigate('overview');
        toast('Sample projects restored');
      }
      break;
    case 'tracking': {
      const enabled=v==='on';
      target.disabled=true;
      try {
        await update('tracking',{enabled});
        if (dialog.open) dialog.close();
        toast(enabled?'Local tracking enabled':'Local tracking paused');
      } finally { target.disabled=false; }
      break;
    }
    case 'phone':
      if (!phoneView) {
        const {phoneAccess}=await import('./phone-admin.js');
        await phoneAccess(showDialog,toast);
      }
      break;
    case 'logout':
      if (phoneView) {
        target.disabled=true;
        try {await signOut();lock('logout');} finally {target.disabled=false;}
      }
      break;
    case 'analysis-tab': analysisTab=v;analysisSort=v==='models'?'tokens':'edits';renderMain();break;
    case 'analysis-sort': analysisSort=v;renderMain();break;
    case 'analysis-model': {
      const row=analyzeAI(analysisProjects()).models.find(m=>m.name===v);
      if (row) showDialog(row.name,modelProjects(row));
      break;
    }
    case 'analysis-help':
      showDialog('How AI analysis works',`<p>Chedboard summarizes available local records. No prompts or files are sent to an AI service for this analysis.</p>
        <p>Priority time is the share of recorded activity on projects linked to your current focus, your recurring offers or a shared income source, plus projects with ARR milestones. All work on an included project counts. Similar folder names alone do not qualify.</p>
        <p>Overlapping projects split each second equally. Current links apply to both periods. The last seven days include today so far. The comparison ends at this same time one week ago. A change from 50% to 60% is up 10 percentage points.</p>
        <p>Estimated active time connects nearby Codex and Claude events, dropping gaps over five minutes. Terminal activity needs consecutive busy foreground scans without a listening port. Idle windows and open servers add no time. Only the overlap-free total is shown across devices.</p>
        <p>Hourly rates divide edits, output or standard API equivalents from timed model records by active AI hours. Individual rows can overlap. These estimates include agent execution and cannot measure your personal attention, billable hours or time saved.</p>
        <p>A session can use several models. Detailed logs split its tokens by model. Without that breakdown, Chedboard assigns the thread total to its recorded model as an estimate. Unknown covers missing IDs or unmatched totals.</p>
        <p>Output tokens include any reasoning tokens the provider counts. Recorded edits count successful Codex file changes and confirmed Claude edit or write operations. One operation can touch several files. Shell edits and missing history can leave gaps.</p>
        <p>Milestones reflect progress you track per project. Edit and output counts measure activity and cannot establish quality, hours saved or which model delivered a milestone.</p>
        <p>API equivalents use standard USD rates for priced tokens only. A dash means the data is unavailable. Project search includes model names and shows all work on matching projects.</p>`);
      break;
    case 'duplicates': reviewDuplicates(v);break;
    case 'audit':
      await update('audit',{automatic:v==='true'});
      reviewDuplicates('pending');
      toast(v==='true'?'Automatic Git audit enabled':'Automatic grouping paused');
      break;
    case 'duplicate-group':
    case 'duplicate-separate':
    case 'duplicate-ungroup':
    case 'duplicate-reopen': {
      const operation=action.slice('duplicate-'.length);
      const row=target.closest('.dup-pair');
      const [a,b]=v.split('/');
      const id=row.querySelector('input:checked')?.value||a;
      const next=row.nextElementSibling?.dataset.pair?.split('/')[0];
      target.disabled=true;
      try {
        await update('duplicate',{operation,id,other:id===a?b:a});
        if (dialog.open) reviewDuplicates('pending/'+(['group','separate'].includes(operation)?next||'':a));
        toast({group:'Grouped on your dashboard',separate:'Kept separate',ungroup:'Folders ungrouped',reopen:'Match reopened'}[operation]);
      } finally {target.disabled=false;}
      break;
    }
    case 'grouping':
      byProject=!byProject;preferences.sessionLayout=byProject?'grouped':'flat';
      order='updated';reverse=true;page=1;renderMain();break;
    case 'expand':
      if (expandedGroups.has(v)) expandedGroups.delete(v);else expandedGroups.add(v);
      renderMain();break;
    case 'priority-tab': priorityTab=v;renderMain();break;
    case 'sort-value': valueSort=v;renderMain();break;
    case 'goal': goalEditor();break;
    case 'portfolio': navigate('projects',{portfolio:data.revenue.base.name});break;
    case 'revenue':
      showDialog('Long-term revenue goal',`<form id="revenue">${revenueForm(data)}
        ${formFooter('Save plan','Check',data.revenue?ib('confirm-delete','Remove ARR goal','Trash2','revenue'):'')}</form>`,'revenue-dialog');
      previewRevenue($('#revenue'),data.revenue?.currency||data.currency);
      if (v==='mrr') $('#revenue [name=mrr]').focus();
      break;
    case 'add-offer': {
      if ($('#arr-offers').children.length>=40) return toast('Use up to 40 recurring offers.',true);
      $('#arr-offers').insertAdjacentHTML('beforeend',offerFields(data));
      $('#arr-offers').lastElementChild.querySelector('input').focus();
      previewRevenue($('#revenue'),data.revenue?.currency||data.currency);
      break;
    }
    case 'remove-offer':
      target.closest('.arr-offer').remove();
      previewRevenue($('#revenue'),data.revenue?.currency||data.currency);
      break;
    case 'step': stepEditor(v);break;
    case 'estimate': estimateEditor(v);break;
    case 'ranking': explain(true);break;
    case 'estimate-help': explain(false);break;
    case 'confirm-delete': confirmDelete(v);break;
    case 'remove-plan': {
      const [type,...parts]=v.split('/');
      const from=parts.pop();
      const [id,milestoneId]=parts;
      await update(type,{id,milestoneId,remove:true,operation:'remove'});
      if (from==='project') details(id);else dialog.close();
      toast('Removed');break;
    }
    case 'step-check': {
      const [id,milestoneId]=v.split('/');
      const m=findProject(id).milestones.find(step=>step.id===milestoneId);
      const status=m.status==='done'?'open':'done';
      const top=dialog.scrollTop;
      await update('milestone',{id,milestoneId,operation:'status',status});
      if (dialog.open && inspecting) {details(id);dialog.scrollTop=top;}
      toast(status==='done'?'Milestone completed':'Milestone reopened');break;
    }
    case 'nav': navigate(v);break;
    case 'device': navigate('projects',{device:v}); break;
    case 'source': navigate('projects',{source:v}); break;
    case 'desktop-info': desktopInfo(v); break;
    case 'metric':
      if (v==='0') navigate('projects');
      if (v==='1') navigate('projects',{status:'Running'});
      if (v==='2') navigate('sessions',{ai:true});
      if (v==='3') navigate('sessions',{kind:'cli',live:true});
      break;
    case 'kind': filter.kind=v;filter.ai=false;page=1;render();break;
    case 'view': view=v;preferences.layout=v;renderMain();break;
    case 'reset': filter={};query='';$('#search').value='';page=1;render();break;
    case 'unfilter': delete filter[v];page=1;render();break;
    case 'clear-search': query='';$('#search').value='';page=1;render();$('#search').focus();break;
    case 'page': page=+v; renderMain();$('.directory').scrollIntoView({block:'start'});break;
    case 'sort': reverse=order===v?!reverse:v==='updated';order=v;page=1;renderMain();break;
    case 'toggle-sidebar':
      if (mobile()) document.body.classList.toggle('nav-open');
      else preferences.collapsed=document.body.classList.toggle('collapsed');
      break;
    case 'retry': await sync(true);break;
    case 'refresh':
      target.disabled=true;target.classList.add('spinning');
      try {await update('refresh');toast('Projects refreshed');}
      catch(error) {if (phoneView) lock('offline');else throw error;}
      finally {target.disabled=false;target.classList.remove('spinning');}
      break;
    case 'notifications': notifications(target);break;
    case 'filter-menu': filters(target); break;
    case 'device-menu':
      showPopup(action,target,menuItem('set-device','','All devices',icon('MonitorSmartphone',17),!filter.device)
        + data.devices.map(d=>menuItem('set-device',d.id,d.name,icon(d.id==='local'?'Monitor':'Laptop',17),d.id===filter.device)).join('')
        + (phoneView||data.demo?'':'<hr>'+menuItem('connect','','Add device',icon('Plus',17))));break;
    case 'set-device': filter.device=v;page=1;render();break;
    case 'more': showMore(target,v);break;
    case 'details': details(v);break;
    case 'session': details(...v.split('/'));break;
    case 'session-note': editSessionNote(v);break;
    case 'edit': editProject(v);break;
    case 'hide':
      await update('edit',{id:v,hidden:true}); dialog.close(); toast('Project hidden. Restore it in Settings.'); break;
    case 'restore': await update('edit',{id:v,hidden:false});settings();toast('Project restored'); break;
    case 'copy': await navigator.clipboard.writeText(data.byFolder.get(v).path); toast('Path copied');break;
    case 'copy-command': await navigator.clipboard.writeText('node chedboard-agent.mjs');toast('Command copied');break;
    case 'star': {
      const starred=!findProject(v).starred;
      await update('edit',{id:v,starred});
      if (dialog.open) target.outerHTML=star(findProject(v));
      toast(starred?'Added to starred':'Removed from starred');break;
    }
    case 'add': addProject(); break;
    case 'settings': settings();break;
    case 'toggle-theme': window.setAppearance(darkMode()?'light':'dark');break;
    case 'appearance': window.setAppearance(v);break;
    case 'close': dialog.close();break;
    case 'connect': connect(); break;
    case 'rename-device': renameDevice(v);break;
    case 'paired': paired(v);break;
    case 'download': {
      const blob = await request('companion',{id:v},'/api/companion');
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='chedboard-agent.mjs';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);break;
    }
    case 'disconnect': confirmRemove(v);break;
    case 'forget':
      if (filter.device===v) delete filter.device;
      await update('disconnect',{id:v});settings();toast('Device removed');break;
  }
}
document.addEventListener('click',e=>{
  if (locked) return;
  const target=e.target.closest('[data-action]');
  const row=e.target.closest('[data-project]');
  if (target) {
    e.preventDefault();
    perform(target.dataset.action,target.dataset.value,target).catch(err=>toast(err.message,true));
  } else if (row) details(row.dataset.project,row.dataset.session);
  else if (!popup.contains(e.target)) hidePopup();
  if (e.target===dialog) {
    const rect=dialog.getBoundingClientRect();
    if (e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom) dialog.close();
  }
});
document.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target;
  const type=form.getAttribute('id');
  const fields=type==='revenue'?readRevenueForm(form):Object.fromEntries(new FormData(form));
  if (type==='milestone'&&form.elements.arr) fields.arr=form.elements.arr.checked;
  if (type==='estimate') fields.includeHistory=!!fields.includeHistory;
  if (type==='goal') fields.projects=new FormData(form).getAll('projects');
  if (form.getAttribute('id')==='filters') {
    filter={...filter,...fields,live:!!fields.live};page=1;hidePopup();render();return;
  }
  const submit=form.querySelector('[type=submit]');
  if (submit) submit.disabled=true;
  try {
    const state=await update(type,fields);
    if (type==='goal') {navigate('priorities');toast('Goal saved');return;}
    if (type==='revenue') {
      if ($('.scenario-fold')) $('.scenario-fold').open=true;
      dialog.close();toast('Revenue plan saved');return;
    }
    if (type==='milestone'||type==='estimate') {
      if (form.dataset.from==='project') details(fields.id);
      else {
        dialog.close();
        if (section==='priorities') {
          priorityTab=fields.status==='done'?'done':fields.status==='blocked'?'blocked':'ready';
          renderMain();
        }
      }
      toast(type==='milestone'?'Milestone saved':'Estimate saved');return;
    }
    if (form.getAttribute('id')==='connect') return paired(state.paired);
    if (type==='rename-device') {settings();toast('Device renamed');return;}
    if (form.getAttribute('id')==='edit') { details(form.dataset.return||fields.id,form.dataset.session);toast(fields.sessionId?'Session note saved':'Project saved');return; }
    dialog.close();
    if (form.getAttribute('id')==='add') { navigate('projects');details(state.added);toast('Project added'); }
    if (form.getAttribute('id')==='profile') toast('Settings saved');
  } catch(err) {form.querySelector('.form-error').textContent=err.message;}
  finally {if (submit) submit.disabled=false;}
});
document.addEventListener('input',e=>{
  if (e.target.name==='baseCurrency') {
    e.target.form.elements.fx.value='';
    e.target.form.elements.asOf.value='';
  }
  if (e.target.closest('#revenue')) previewRevenue($('#revenue'),data.revenue?.currency||data.currency);
  if (e.target.closest('#estimate')) previewEstimate();
  if (e.target.closest('#milestone') && e.target.name==='status') $('#blocker').hidden=e.target.value!=='blocked';
  if (e.target.name==='projects') $('#selected-count').textContent=document.querySelectorAll('.pick-list input:checked').length+' selected';
  if (e.target.id==='pick-project') {
    const term=e.target.value.trim().toLowerCase();
    for (const row of document.querySelectorAll('.pick-list label')) row.hidden=!row.textContent.toLowerCase().includes(term);
    $('#none-found').hidden=!!$('.pick-list label:not([hidden])');
  }
  if (e.target.id==='search') {
    hidePopup();query=e.target.value;page=1;$('.search').classList.toggle('has-query',!!query);renderMain();
  }
  if (e.target.id==='live') { filter.live=e.target.checked;page=1;renderMain(); }
});
document.addEventListener('keydown',e=>{
  if (locked||dialog.open) return;
  if (popupKey && ['ArrowDown','ArrowUp','Home','End'].includes(e.key) && popup.querySelector('.menu-item')) {
    e.preventDefault();
    const options=[...popup.querySelectorAll('.menu-item')];
    const idx=options.indexOf(document.activeElement);
    const pos=e.key==='Home'?0:e.key==='End'?options.length-1:e.key==='ArrowUp'?(idx<0?options.length-1:idx-1):idx+1;
    options[(pos+options.length)%options.length].focus();
    return;
  }
  if ((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k') {
    e.preventDefault();$('#search')?.focus();$('#search')?.select();
  }
  if (e.key==='Escape') {
    hidePopup();document.body.classList.remove('nav-open');
    if (document.activeElement===$('#search')) {query='';$('#search').value='';$('#search').blur();render();}
  }
});
window.addEventListener('resize',hidePopup);
window.addEventListener('scroll',()=>{if (popupKey && Math.abs(window.scrollY-popupScroll)>1) hidePopup();});
document.addEventListener('visibilitychange',()=>{
  if (locked) return;
  if (phoneView) {
    if (document.hidden) document.documentElement.setAttribute('data-covered','');
    else checkAccess();
  }
  if (document.hidden) rememberPage();else sync();
});
if (phoneView) {
  window.addEventListener('pagehide',()=>{if (!locked) document.documentElement.setAttribute('data-covered','');});
  window.addEventListener('pageshow',e=>{if (e.persisted) checkAccess();});
}
dialog.addEventListener('close',()=>{
  if (locked||dialog.open) return;
  inspecting=null;
  document.body.appendChild($('#notice'));
  sync();
});
async function openDashboardLink() {
  if (!data || locked) return;
  const priorities=location.hash==='#priorities';
  if (!priorities && (phoneView || location.hash!=='#phone')) return;
  history.replaceState(null,'',location.pathname+location.search);
  if (priorities) return navigate('priorities');
  if (!dialog.open) await perform('phone').catch(err=>toast(err.message,true));
}
window.addEventListener('hashchange',openDashboardLink);
await sync(true);
await openDashboardLink();
setInterval(()=>sync(),10000);

function projectPicker(project) {
  if (project) return `<input type="hidden" name="id" value="${project.id}"><div class="picked-project">${projectMark(project,true)}<b>${esc(titleOf(project))}</b><small>${esc(project.deviceInfo.name)}</small></div>`;
  return `<label>Project<select name="id" required>${[...data.visible].sort((a,b)=>b.updated-a.updated).map(p=>`<option value="${p.id}">${esc(titleOf(p))} · ${esc(p.deviceInfo.name)} · ${esc(p.path)}</option>`).join('')}</select></label>`;
}
function goalEditor() {
  const g=data.goal, checked=new Set(g?.projects);
  const projects=[...data.visible].sort((a,b)=>+checked.has(b.id)- +checked.has(a.id)||b.updated-a.updated);
  showDialog(g?'Edit goal':'Set goal',`<form id="goal">
    <label>What do you want to achieve?<textarea required autofocus name="title" rows="2" maxlength="240" placeholder="Ship the first beta and collect feedback">${esc(g?.title)}</textarea></label>
    <label>Target date <span>(optional)</span><input type="date" name="due" value="${esc(g?.due)}"></label>
    <div class="goal-picker"><label for="pick-project">Link projects <span id="selected-count">${projects.filter(p=>checked.has(p.id)).length} selected</span></label>
      <input type="search" id="pick-project" placeholder="Find a project…" autocomplete="off">
      <div class="pick-list">${projects.map(p=>`<label><input type="checkbox" name="projects" value="${p.id}" ${checked.has(p.id)?'checked':''}>
        <span>${esc(titleOf(p))}<small>${esc(p.deviceInfo.name)} · ${esc(p.path)}</small></span></label>`).join('')||'<small>No projects yet.</small>'}<small id="none-found" hidden>No matching projects</small></div>
    </div>
    <small>Linked projects get priority. Other projects can match words in your goal.</small>
    ${formFooter('Save goal','Check',g?ib('confirm-delete','Remove goal','Trash2','goal'):'' )}
  </form>`);
}
function stepEditor(value='') {
  const [id,mid]=value.split('/');
  const p=findProject(id),m=p?.milestones.find(m=>m.id===mid);
  const from=!!inspecting;
  showDialog(m?'Edit milestone':'Add milestone',`<form id="milestone" data-from="${from?'project':'page'}">
    ${projectPicker(p)}
    ${m?`<input type="hidden" name="milestoneId" value="${m.id}">`:''}
    <label>Milestone<input required autofocus maxlength="140" name="title" value="${esc(m?.title)}" placeholder="Publish the first release"></label>
    <div class="form-pair">
      <label>Due date <span>(optional)</span><input type="date" name="due" value="${esc(m?.due)}"></label>
      <label>Priority<select name="importance">${['high','normal','low'].map(k=>`<option value="${k}" ${(m?.importance||'normal')===k?'selected':''}>${k[0].toUpperCase()+k.slice(1)}</option>`).join('')}</select></label>
    </div>
    <div class="form-pair">
      <label>Status<select name="status">${[['open','Open'],['blocked','Blocked'],['done','Completed']].map(([key,name])=>`<option value="${key}" ${m?.status===key?'selected':''}>${name}</option>`).join('')}</select></label>
      <label>Effort<select name="effort">${[['small','Small'],['medium','Medium'],['large','Large']].map(([key,name])=>`<option value="${key}" ${(m?.effort||'medium')===key?'selected':''}>${name}</option>`).join('')}</select></label>
    </div>
    <label id="blocker" ${m?.status==='blocked'?'':'hidden'}>Blocked by<input name="blocker" maxlength="300" value="${esc(m?.blocker)}" placeholder="Waiting for design review"></label>
    ${data.revenue?`<label class="check"><input type="checkbox" name="arr" ${m?.arr?'checked':''}> Directly supports the ARR goal</label>`:''}
    <label>Why it matters <span>(optional)</span><textarea name="reason" maxlength="320" rows="2">${esc(m?.reason)}</textarea></label>
    ${formFooter(m?'Save milestone':'Add milestone',m?'Check':'Plus',m?ib('confirm-delete','Delete milestone','Trash2','milestone/'+value):'')}
  </form>`);
}

function estimateEditor(id) {
  const p=findProject(id),e=p?.estimate;
  const fields=[
    ['income','Potential income','',true],['likelihood','Likelihood (%)',100,true],
    ['hours','Hours remaining','',true],['rate','Hourly value','',true],['expenses','Other costs',0,true],['futureTokens','Future tokens (M)',0,true],
    ['tokenRate','Blended price per 1M tokens','',false]];
  const from=!!inspecting;
  showDialog('Estimate value',`<form id="estimate" data-from="${from?'project':'page'}">
    ${projectPicker(p)}
    <small>Amounts in ${data.currency}. Enter 0 for unpaid work or costs you want to exclude.</small>
    <div class="form-pair">${fields.map(([key,title,initial,required])=>`<label>${title}<input type="number" name="${key}" min="0" max="${key==='likelihood'?100:1e12}" step="any" value="${e?.[key]??initial}" ${required?'required':'placeholder="Optional"'}></label>`).join('')}</div>
    <label class="check"><input type="checkbox" name="includeHistory" ${e?.includeHistory!==false?'checked':''}> Include past tokens in project cost</label>
    <small id="token-info"></small>
    <label>Assumptions <span>(optional)</span><textarea name="assumptions" rows="3" maxlength="600">${esc(e?.assumptions)}</textarea></label>
    <dl id="estimate-result" class="numbers"></dl>
    ${formFooter('Save estimate','Check',e?ib('confirm-delete','Remove estimate','Trash2','estimate/'+id):'')}
  </form>`);
  previewEstimate();
}

function previewEstimate() {
  const form=$('#estimate');
  const fields=Object.fromEntries(new FormData(form));
  const project=findProject(fields.id);
  if (!project) return;
  const u=usage(project);
  $('#token-info').textContent=(u.covered?u.tokens.toLocaleString()+' tokens reported across '+u.covered+' of '+u.all+' AI sessions. ':'No token totals reported. ')+
    (fields.tokenRate===''?'Token cost excluded. Enter your average rate to include usage.':fields.includeHistory?'Includes reported and future tokens at your average rate.':'Only future tokens count toward planned cost.');
  const e=Object.fromEntries(Object.entries(fields).filter(([k])=>k!=='id').map(([k,v])=>[k,v===''?null:Number(v)]));
  e.includeHistory=!!fields.includeHistory;
  $('#estimate-result').innerHTML=form.matches(':valid') ? estimateLines(calculate(e,u.tokens),data.currency) : '';
}
function confirmDelete(value) {
  const [type]=value.split('/');
  const name=type==='goal'?'goal':type==='revenue'?'ARR goal':type==='estimate'?'estimate':'milestone';
  const from=$('dialog form').dataset.from;
  showDialog('Remove '+name+'?',`<p>${type==='revenue'?'This removes the target, MRR and customer scenario. Your current focus, milestones and project estimates stay in place.':type==='goal'?'This clears your goal and keeps all project milestones.':'This removes the '+name+' from the dashboard.'}</p>
    <footer>${button('close','Cancel','')}${button('remove-plan','Remove','Trash2','btn danger',value+'/'+from)}</footer>`);
}
function explain(rank) {
  showDialog(rank?'How priorities work':'How estimates work',rank?
  `<p>Each project appears once per tab. Expand it to see other milestones or related folders. Counts are groups. Saved projects remain separate unless grouped in Duplicate projects. Older unplanned projects have no activity in the last 30 days.</p>
    <p>Time compares the last seven days of recorded activity with today’s top three groups, including related folders. Simultaneous projects split each second. AI analysis also counts projects linked to longer-term goals. Agents can work while you’re away. Time spent has no effect on rank.</p>
    <p>When you have a revenue target, milestones marked as directly supporting ARR get the largest boost. Customer scenarios never count as earned revenue or raise a score.</p>
    <p>Projects you link to your current focus get a separate boost. Otherwise, Chedboard checks for shared words in the goal, project name, notes and milestone title.</p>
    <p>Higher priority, nearer deadlines, smaller tasks, starred projects and the last unfinished milestone get extra weight. If a linked milestone has no due date, it uses the goal deadline. Higher estimated net per hour can break a tie.</p>
    <p>Each milestone contributes equally to completion. Blocked items stay out of Next up. Link a project explicitly if a word match misses its relevance.</p>`:
  `<p>Expected income is potential income multiplied by your likelihood of earning it. Estimated cost includes remaining hours at your hourly value, other costs, and optional token cost.</p>
    <p>Expected net is expected income minus cost. Net per hour divides that amount by remaining hours. Enter total hours instead of remaining hours if you want to include time already spent.</p>
    <p>Planned token cost uses your estimated future tokens and blended rate. Use the checkbox to include past usage. Choose a time frame, hourly rate and token budget for each project. Document these assumptions in the estimate.</p>
    <p>API equivalents are a separate USD comparison. Chedboard applies standard rates to available input, cache reads, writes and output. It leaves unpriced tokens out. Counts include cached input. Subscription fees, discounts, taxes and billing adjustments are unknown.</p>
    <p>Compare the bundled estimates with <a href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noreferrer">OpenAI pricing</a> and <a href="https://platform.claude.com/docs/en/about-claude/pricing" target="_blank" rel="noreferrer">Claude pricing</a>.</p>`);
}
