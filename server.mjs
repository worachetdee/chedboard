import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makePhone } from './lib/phone.mjs';
import { headers, send, asset } from './lib/web.mjs';
import { createHash } from 'node:crypto';
import { collect, dataDirectory, manualSnapshot, pauseIndexing } from './lib/collector.mjs';
import { addresses, body, makeReceiver } from './lib/network.mjs';
import { remember } from './lib/history.mjs';
import { changeGoal, changeMilestones, changeRevenue, readEstimate } from './lib/planning.mjs';
import { duplicateWatch, decideDuplicate, auditDuplicates } from './lib/duplicates.mjs';
import { currencies } from './public/currencies.js';

const idOf = (device,dir) => createHash('sha256').update(device+'\n'+dir).digest('hex').slice(0,24);
const demo = process.argv.includes('--demo') ? (await import('./lib/demo.mjs')).createDemo(idOf) : null;
const port = Number(process.env.PORT || (demo ? 4788 : 4785));
const dir = dataDirectory;
if (!demo) fs.mkdirSync(dir,{recursive:true,mode:0o700});
const read = (name, fallback) => {
  if (demo) return fallback;
  const file = path.join(dir,name+'.json');
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file,'utf8'));
};
const write = (name,data) => {
  if (demo) return;
  const file = path.join(dir,name+'.json');
  fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600});
  fs.renameSync(file+'.tmp',file);
};
const state = read('settings',demo?.settings||{
  name:'My workspace',local:'This computer',tracking:false,
  devices:[],manual:[],projects:{}
});
const save = () => write('settings',state);
const snapshots = new Map();
for (const d of state.devices) snapshots.set(d.id,read(d.id,null));
const histories = read('terminals',{});
function report(device,snapshot) {
  histories[device.id] = remember(snapshot,histories[device.id]);
  snapshots.set(device.id,snapshot);
  if (device.id !== 'local') write(device.id,snapshot);
  if (state.automatic && snapshots.has('local') && auditDuplicates(state,model())) save();
}
const receiver = demo ? null : makeReceiver({dir,devices:state.devices,port:Number(process.env.CHEDBOARD_SYNC_PORT || port+1),save,report});
let receiverError = '';
if (state.devices.length) await receiver.start().catch(()=>{receiverError='Laptop sync could not start. Check OpenSSL and the sync port.';});
let inflight;
async function scan() {
  if (!inflight) inflight = (async()=>{
    const snapshot=demo?demo.snapshot():state.tracking===true?await collect(state.manual):manualSnapshot(state.manual);
    if (demo || state.tracking!==true) snapshots.set('local',snapshot);
    else report({id:'local'}, snapshot);
    if (Date.now()-lastWrite > 60_000) {write('terminals',histories); lastWrite = Date.now();}
  })().finally(()=>{inflight = null;});
  return inflight;
}
let lastWrite = 0;
await scan();
setInterval(()=>scan().catch(e=>console.warn('Scan failed:',e.message)),15_000).unref();
function model() {
  const warnings = receiverError ? [receiverError] : [];
  const projects = [];
  const devices = [{id:'local',name:state.local}, ...state.devices].map(({id,name,host})=>{
    const data = snapshots.get(id);
    const online = !!data && Date.now() - data.scanned < (id === 'local' ? 60_000 : 75_000);
    for (const warning of data?.warnings || []) warnings.push(name+' · '+warning);
    for (const p of data?.projects || []) {
      const key = idOf(id,p.path);
      projects.push({...p, id:key, device:id, ...state.projects[key]});
    }
    return {id,name,host,online,scanned:data?.scanned,platform:data?.platform,modelReports:data?.modelReports===true,timeReports:data?.timeReports===true};
  });
  // Preserve planned or grouped folders when an editor removes its last session record.
  const seen = new Set(projects.map(p=>p.id));
  const grouped = new Set(state.groups?.flat());
  const planned=new Set(state.revenue?.plans.map(p=>p.projectId));
  for (const [id,prefs] of Object.entries(state.projects)) {
    if ((prefs.milestones?.length || prefs.estimate || grouped.has(id) || planned.has(id)) && !seen.has(id) && devices.some(d=>d.id===prefs.folder?.device)) {
      projects.push({...prefs.folder,...prefs,id,modified:0,sessions:[]});
    }
  }
  const duplicates=duplicateWatch(projects,state);
  return { name:state.name, currency:state.currency||'USD', goal:state.goal||null, revenue:state.revenue||null,
    demo:!!demo,tracking:state.tracking===true,devices,projects,duplicates,warnings,scanned:snapshots.get('local').scanned,
    addresses: demo?[]:process.env.CHEDBOARD_TEST ? ['127.0.0.1'] : addresses() };
}
const text = (v,limit=64) => typeof v === 'string' ? v.trim().slice(0,limit) : '';
async function action(data) {
  if (demo && ['add','tracking','connect','disconnect'].includes(data.action)) throw Error('This action is unavailable in the sample workspace.');
  switch(data.action) {
    case 'tracking':
      if (typeof data.enabled!=='boolean') throw Error('Choose whether to track local activity.');
      if (inflight) await inflight;
      state.tracking=data.enabled;
      if (!state.tracking) pauseIndexing();
      save();
      await scan();
      break;
    case 'refresh': await scan(); break;
    case 'audit':
      state.automatic=data.automatic===true;
      auditDuplicates(state,model());
      save();
      break;
    case 'duplicate':
      decideDuplicate(state,model(),data);
      save();
      break;
    case 'goal':
      state.goal=changeGoal(data,model().projects);
      save();
      break;
    case 'revenue': {
      const {projects}=model();
      state.revenue=changeRevenue(data,projects,state.revenue,state.currency);
      for (const {projectId} of state.revenue?.plans||[]) {
        const p=projects.find(p=>p.id===projectId);
        if (p) (state.projects[p.id]||={}).folder={name:p.name,path:p.path,device:p.device};
      }
      save();
      break;
    }
    case 'estimate':
    case 'milestone': {
      const projects=model().projects;
      const members=state.groups?.find(group=>group[0]===data.id);
      const project=data.action==='milestone' && data.milestoneId && members ?
        projects.find(p=>members.includes(p.id) && p.milestones?.some(m=>m.id===data.milestoneId)) :
        projects.find(p=>p.id===data.id);
      if (!project) throw Error('Select a project in this workspace.');
      const change=data.action==='estimate' ? {estimate:data.remove===true ? null : readEstimate(data)} : {milestones:changeMilestones(project.milestones,data)};
      const folder={name:project.name,path:project.path,device:project.device};
      state.projects[project.id]={...state.projects[project.id],folder,...change};
      save();
      break;
    }
    case 'connect': {
      const id = await receiver.pair(text(data.name,32),data.host);
      receiverError = '';
      return { ...model(), paired:id };
    }
    case 'rename-device': {
      const name=text(data.name,32);
      if (!name) throw Error('Enter a device name.');
      if (data.id==='local') state.local=name;
      else {
        const device=state.devices.find(d=>d.id===data.id);
        if (!device) throw Error('This device is no longer paired.');
        device.name=name;
      }
      save();
      break;
    }
    case 'disconnect': {
      const removed=new Set(model().projects.filter(p=>p.device===data.id).map(p=>p.id));
      receiver.remove(data.id);
      for (const key of ['groups','separate']) {
        if (state[key]) state[key]=state[key].map(g=>g.filter(id=>!removed.has(id))).filter(g=>g.length>1);
      }
      save();
      snapshots.delete(data.id);
      delete histories[data.id];
      write('terminals',histories);
      fs.rmSync(path.join(dir,data.id+'.json'),{force:true});
      if (!state.devices.length) receiverError = '';
      break;
    }
    case 'profile':
      if (!text(data.name) || !text(data.local)) throw Error('Both names are required.');
      state.name = text(data.name,32);
      state.local = text(data.local,32);
      if (currencies.includes(data.currency)) state.currency=data.currency;
      save();
      break;
    case 'add': {
      const input = text(data.path,2048).replace(/^~(?=\/|$)/,os.homedir());
      if (!path.isAbsolute(input) || input === '/' || !fs.existsSync(input) || !fs.statSync(input).isDirectory()) throw Error('Enter an existing local folder path, such as ~/Projects/my-app.');
      const folder = fs.realpathSync(input);
      if (folder === os.homedir() || folder === '/') throw Error('Choose a project folder inside this directory.');
      if (!state.manual.includes(folder)) state.manual.push(folder);
      const key = idOf('local',folder.startsWith(os.homedir()+'/') ? '~'+folder.slice(os.homedir().length) : folder);
      state.projects[key] = {...state.projects[key], hidden:false, added:Date.now()};
      if (text(data.name)) state.projects[key].alias = text(data.name);
      save();
      if (inflight) await inflight;
      await scan();
      return {...model(),added:key};
    }
    case 'edit': {
      const project = model().projects.find(p=>p.id===data.id);
      if (!project) throw Error('Project no longer exists.');
      const prefs = state.projects[data.id] ||= {};
      for (const flag of ['starred','hidden']) if (typeof data[flag] === 'boolean') prefs[flag]=data[flag];
      if (typeof data.alias === 'string') prefs.alias = text(data.alias);
      if (typeof data.notes === 'string') prefs.notes = text(data.notes,3000);
      if (typeof data.sessionNote === 'string') {
        if (!project.sessions.some(s => s.id === data.sessionId)) throw Error('This session is no longer available.');
        const sessionNotes = prefs.sessionNotes ||= {};
        const note = text(data.sessionNote,1500);
        if (note) sessionNotes[data.sessionId] = note;
        else delete sessionNotes[data.sessionId];
        if (typeof data.task==='string') {
          const tasks = prefs.sessionTasks ||= {};
          if (text(data.task,120)) tasks[data.sessionId]=text(data.task,120);
          else delete tasks[data.sessionId];
        }
      }
      save();
      break;
    }
    default: throw Error('Unknown action.');
  }
  return model();
}

const phone=demo ? null : makePhone({dir,port:Number(process.env.CHEDBOARD_PHONE_PORT||port+2),model,
  initial:read('phones',{host:'',sessions:[]}),write:value=>write('phones',value)});
await phone?.restore();
const allowed = new Set(['127.0.0.1:'+port,'localhost:'+port]);
const app = http.createServer(async (req,res) => {
  headers(res);
  if (!allowed.has(req.headers.host) || (req.headers.origin && req.headers.origin !== 'http://'+req.headers.host)
    || req.headers['sec-fetch-site'] === 'cross-site') return send(res,403,{error:'Local access only.'});
  try {
    const route = new URL(req.url,'http://localhost').pathname;
    if (phone && route === '/api/phone') {
      if (req.method === 'GET') return send(res,200,phone.status());
      if (req.method === 'POST' && req.headers['content-type'] === 'application/json') {
        return send(res,200,await phone.manage(await body(req)));
      }
    }
    if (req.method === 'GET' && route === '/api/dashboard') return send(res,200,model());
    if (req.method === 'POST' && route === '/api/action' && req.headers['content-type'] === 'application/json') {
      return send(res,200,await action(await body(req,512*1024)));
    }
    if (receiver && req.method === 'POST' && route === '/api/companion' && req.headers['content-type'] === 'application/json') {
      const source = await receiver.download((await body(req)).id);
      res.setHeader('Content-Disposition','attachment; filename="chedboard-agent.mjs"');
      return send(res,200,source,'application/octet-stream');
    }
    if (req.method === 'GET' && asset(res,route)) return;
    send(res,404,{error:'Not found.'});
  } catch(error) {
    const message = error.code === 'EADDRINUSE' ? 'The sync port is in use. Set CHEDBOARD_SYNC_PORT and restart.'
      : error.code === 'ENOENT' ? 'OpenSSL is required to pair a laptop.' : error.message;
    send(res,400,{error:message.slice(0,240)});
  }
});
app.listen(port,'127.0.0.1',()=>console.log('Chedboard running at http://127.0.0.1:'+port));
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{
  write('terminals',histories); phone?.stop(); receiver?.stop(); app.close(); process.exit(0);
});
