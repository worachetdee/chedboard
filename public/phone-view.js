import {$,esc,icon,button,toDate} from './ui.js';

const tabs=[
  ['overview','Overview','LayoutGrid'],['priorities','Priorities','Target'],
  ['projects','Projects','Folder'],['sessions','Sessions','SquareTerminal'],['','More','Menu']
];

export function phoneNav(section) {
  if (!$('#phone-nav')) $('#shell').insertAdjacentHTML('beforeend','<nav id="phone-nav" aria-label="Quick navigation"></nav>');
  const active=tabs.some(([id])=>id===section)?section:'';
  $('#phone-nav').innerHTML=tabs.map(([id,label,glyph])=>
    `<button data-action="${id?'nav':'toggle-sidebar'}" data-value="${id}" ${active===id?'aria-current="page"':''}>${icon(glyph,20)}${label}</button>`).join('');
}

export function phoneSettings(data) {
  return `<hr><div class="phone-intro"><span class="metric-icon blue">${icon('Smartphone',20)}</span>
    <div><h3>${esc(data.phone.name)} · Read only</h3>
      <p>Connected to ${esc(data.devices[0].name)}. Make changes on that computer. Access expires ${esc(toDate(data.phone.expires))}.</p>
    </div></div><footer>${button('logout','Sign out','LogOut')}</footer>`;
}

export async function signOut() {
  const response=await fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(8000)});
  if (!response.ok||!(await response.json()).ok) throw Error('Sign out failed. Revoke this browser on your computer.');
}

export function showLocked(reason) {
  const offline=reason==='offline';
  const title=offline?'Connection paused':reason==='logout'?'Signed out':'Pair your phone again';
  const description=offline?'Keep your computer awake and connected to the same Wi-Fi. If access ended, start pairing again in Phone access on your computer.':
    'To reconnect, open Phone access on your computer and select Pair phone.';
  document.title=title+' · Chedboard';
  document.documentElement.removeAttribute('data-covered');
  document.body.className='phone-landing';
  document.body.innerHTML=`<main class="phone-card">
      <div class="phone-brand"><img src="./logo.svg" width="34" height="34" alt="">Chedboard</div>
      <h1>${title}</h1><p>${description}</p>
      ${button('reconnect',offline?'Try again':'Reconnect','RefreshCw','btn primary')}
      <small id="reconnect-status" role="status"></small></main>`;
  let checking=false;
  async function reconnect() {
    if (checking||document.hidden) return;
    checking=true;
    const label=$('#reconnect-status');
    label.textContent='Checking connection…';
    try {
      const response=await fetch('/api/session',{signal:AbortSignal.timeout(6000)});
      if (response.ok && typeof (await response.json()).ok==='boolean') return location.reload();
      throw Error();
    } catch {label.textContent='Can’t reach Chedboard. Check Phone access on your computer.';}
    finally {checking=false;}
  }
  $('[data-action=reconnect]').addEventListener('click',reconnect);
  if (offline) {
    window.addEventListener('online',reconnect);
    document.addEventListener('visibilitychange',reconnect);
    setInterval(reconnect,15000);
  }
}
