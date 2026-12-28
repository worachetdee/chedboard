import {phoneView,esc,icon,button,projectMark,titleOf,timestamp} from './ui.js';

export const duplicateLabel = n => n+' possible duplicate'+(n===1?'':'s');
export const watchKey = data => data.duplicates.pending.map(m=>[m.a,m.b].sort().join('/')).sort().join(',');

export function watchButton(data) {
  const n=data.duplicates.pending.length;
  if (!n) return '';
  return `<button class="watch-btn" data-action="duplicates" aria-label="Review ${duplicateLabel(n)}">
    ${icon('Copy',15)}${duplicateLabel(n)} ${icon('ChevronRight',14)}</button>`;
}

function matchTitle(folders) {
  const names=[...new Set(folders.map(titleOf))];
  return names.slice(0,2).join(' & ')+(names.length>2?' +'+(names.length-2):'');
}

function folderCard(p,selected,matched,key) {
  const extra=[p.estimate?'Estimate':'',p.milestones.length?p.milestones.length+' milestone'+(p.milestones.length===1?'':'s'):'',
    p.folders?p.folders.length+' folders':''].filter(Boolean);
  const choices=selected!==undefined;
  return `<${choices?'label':'div'} class="dup-folder">
    ${choices?`<input type="radio" name="primary-${key}" value="${p.id}" ${selected?'checked':''} aria-label="Use ${esc(titleOf(p))} on ${esc(p.deviceInfo.name)} as primary">`:''}
    <div><b>${esc(titleOf(p))}</b>
    <small>${esc(p.deviceInfo.name)} · ${p.sessions.length} session${p.sessions.length===1?'':'s'} · ${timestamp(p.updated)}</small>
    <small class="dup-path">${esc(p.path)}</small>
    ${p.branch?`<small class="dup-branch">${icon('GitBranch',13)}${esc(p.branch)}</small>`:''}
    ${matched && matched.id!==p.id?`<small>Matched through ${esc(matched.path)}</small>`:''}
    ${extra.length?`<small class="dup-saved">${extra.join(' · ')}</small>`:''}
    </div></${choices?'label':'div'}>`;
}

function reviewRow(data,tab,item,index,opened) {
  const pending=tab==='pending';
  const members=pending?[item.a,item.b].map(id=>data.lookup.get(id)):item.map(id=>data.byFolder.get(id));
  const [a,b]=members;
  const key=a.id+'/'+b.id;
  const names=[...new Set(members.flatMap(p=>(p.folders||[p]).map(f=>f.deviceInfo.name)))];
  const reason=pending?item.reason:tab==='groups'?(data.duplicates.autoRoots?.includes(a.id)?'Auto-grouped · ':'')+members.length+' folders':'Kept separate';
  const score=p=>Number(!!p.estimate)*32+Number(!!p.milestones.length)*16+Number(!!data.goal?.projects.includes(p.id))*8+
    Number(!!p.alias)*4+Number(!!p.starred)*2+Number(p.device==='local');
  const primary=score(b)>score(a)?b:a;
  return `<details name="comparison" class="dup-pair" data-pair="${key}" ${index===opened?'open':''}>
    <summary>${projectMark(primary,true)}<span><b>${esc(matchTitle(members))}</b>
      <small>${esc(reason)} · ${esc(names.join(' + '))}</small></span>${icon('ChevronDown',17)}</summary>
    <div class="dup-body">
    ${pending?`<p>${item.type==='worktree'?'These folders share Git history and may be for different branches.':item.type==='origin'?'Both folders point to the same remote repository.':'The names look alike. Check the folders before grouping.'}${phoneView?'':' Choose a primary project.'}</p>`:''}
    <div class="dup-folders">${members.map((p,i)=>folderCard(p,pending&&!phoneView?p===primary:undefined,
      pending?data.byFolder.get(i?item.right:item.left):null,key)).join('')}</div>
    ${phoneView?'':pending?`<p>Grouping combines sessions, usage and milestones. The primary name, star, notes and estimate stay active. You can undo this anytime.</p>
    <footer>${button('duplicate-separate','Keep separate','','btn',key)}
    ${button('duplicate-group','Group as one','Layers','btn primary',key)}</footer>`:
    `<footer>${tab==='groups'?button('duplicate-ungroup','Ungroup folders','RotateCw','btn',a.id):button('duplicate-reopen','Review again','RotateCw','btn',key)}</footer>`}
    </div></details>`;
}

export function reviewContent(data,tab,focus) {
  const rows=data.duplicates[tab];
  const opened=focus?rows.findIndex(item=>tab==='pending'?item.a===focus||item.b===focus:item.includes(focus)):0;
  const tabs=[['pending','Review'],['groups','Grouped'],['separate','Separate']];
  return `<div class="plan-tabs" data-tab="${tab}">${tabs.map(([key,title])=>
    `<button data-action="duplicates" data-value="${key}" class="${key===tab?'selected':''}" aria-pressed="${key===tab}">${title}<span>${data.duplicates[key].length}</span></button>`).join('')}</div>
    <div class="auto-audit"><div class="split"><b>Automatic Git audit</b>${phoneView?`<small>${data.duplicates.automatic?'On':'Off'} · Manage on your computer</small>`:''}
      ${button('audit',data.duplicates.automatic?'Turn off':'Turn on','',data.duplicates.automatic?'btn filtered':'btn',''+!data.duplicates.automatic)}</div>
      <p>${data.duplicates.autoRoots?.length||0} automatic groups. Each scan can group Git clones and worktrees. Custom names, saved plans and name-only matches stay in review. Ungrouping prevents automatic regrouping. Files stay in place.</p></div>
    ${rows.map((item,i)=>reviewRow(data,tab,item,i,opened)).join('')||
      `<div class="empty">${icon('CircleCheck',24)}<h3>${tab==='pending'?'No matches to review':tab==='groups'?'No grouped projects':'No dismissed matches'}</h3></div>`}`;
}
