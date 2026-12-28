import { changeGoal, changeMilestones, changeRevenue, readEstimate } from './planning.mjs';
import { duplicateWatch, decideDuplicate, auditDuplicates } from './duplicates.mjs';
import { currencies } from '../public/currencies.js';

// Build the same dashboard for the local server and the in-browser sample.
export function workspaceModel(state,snapshots,idOf,{demo=false,receiverError='',addresses=[]}={}) {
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
    return {id,name,host,online,scanned:data?.scanned,platform:data?.platform,desktopApps:online?data.desktopApps||[]:[],
      modelReports:data?.modelReports===true,timeReports:data?.timeReports===true};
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
    addresses: demo?[]:addresses };
}
const text = (v,limit=64) => typeof v === 'string' ? v.trim().slice(0,limit) : '';

// The caller owns persistence. Files, discovery and device pairing are server-only.
export function changeWorkspace(state,model,data) {
  switch(data.action) {
    case 'audit':
      state.automatic=data.automatic===true;
      auditDuplicates(state,model);
      break;
    case 'duplicate':
      decideDuplicate(state,model,data);
      break;
    case 'goal':
      state.goal=changeGoal(data,model.projects);
      break;
    case 'revenue': {
      const {projects}=model;
      state.revenue=changeRevenue(data,projects,state.revenue,state.currency);
      for (const {projectId} of state.revenue?.plans||[]) {
        const p=projects.find(p=>p.id===projectId);
        if (p) (state.projects[p.id]||={}).folder={name:p.name,path:p.path,device:p.device};
      }
      break;
    }
    case 'estimate':
    case 'milestone': {
      const projects=model.projects;
      const members=state.groups?.find(group=>group[0]===data.id);
      const project=data.action==='milestone' && data.milestoneId && members ?
        projects.find(p=>members.includes(p.id) && p.milestones?.some(m=>m.id===data.milestoneId)) :
        projects.find(p=>p.id===data.id);
      if (!project) throw Error('Select a project in this workspace.');
      const change=data.action==='estimate' ? {estimate:data.remove===true ? null : readEstimate(data)} : {milestones:changeMilestones(project.milestones,data)};
      const folder={name:project.name,path:project.path,device:project.device};
      state.projects[project.id]={...state.projects[project.id],folder,...change};
      break;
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
      break;
    }
    case 'profile':
      if (!text(data.name) || !text(data.local)) throw Error('Both names are required.');
      state.name = text(data.name,32);
      state.local = text(data.local,32);
      if (currencies.includes(data.currency)) state.currency=data.currency;
      break;
    case 'edit': {
      const project = model.projects.find(p=>p.id===data.id);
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
      break;
    }
    default: throw Error('Unknown action.');
  }
}
