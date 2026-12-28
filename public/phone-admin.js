import {$,esc,icon,ib,button,toDate} from './ui.js';

async function manage(fields) {
  const result=await fetch('/api/phone',fields?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(fields),keepalive:true}:undefined);
  const data=await result.json();
  if (!result.ok) throw Error(data.error);
  return data;
}

function address(info) {
  return `<div class="phone-address"><code>${esc(info.url)}</code>${ib('phone-copy','Copy phone address','Copy',info.url,16)}</div>
    <details class="certificate"><summary>${icon('ShieldCheck',15)}Verify the local certificate ${icon('ChevronDown',14)}</summary>
      <p>This computer creates its own HTTPS certificate. If your browser warns you, compare the address and SHA-256 fingerprint before continuing. Stop if they differ or you can’t verify them.</p>
      <code>${esc(info.fingerprint)}</code>
    </details>`;
}

function pairing(info) {
  return `<div class="pair-layout"><div class="phone-qr">${info.qr}</div>
    <div><h3>Scan with your phone</h3><p>Use the same Wi-Fi. Open the link in your browser and enter this code.</p>
    <div class="phone-code" aria-label="One-time code">${info.code.slice(0,4)} ${info.code.slice(4)}</div>
    <small id="code-time"></small></div></div>
    ${address(info)}
    <footer>${button('phone-cancel','Cancel pairing','X')}</footer>`;
}

function overview(info) {
  const locked=info.sessions.length>0;
  const ready=locked?info.hosts.includes(info.host):info.hosts.length>0;
  const pick=!locked && info.hosts.length>1;
  return `<div class="phone-intro"><span class="metric-icon blue">${icon('Smartphone',22)}</span>
    <div><h3>${locked?'Phone access is '+(info.url?'on':'paused'):'View your dashboard on your phone'}</h3>
    <p>Use the same private network and keep this computer awake. Each paired browser can view your projects, sessions, notes and finances for 30 days.</p></div></div>
    ${locked&&info.url?address(info):''}
    ${!ready?`<p class="phone-warning">${locked?'Reconnect to the original network or turn off phone access and pair again.':'Connect this computer to a private network, then reopen Phone access.'}</p>`:info.warning?`<p class="phone-warning">${esc(info.warning)}</p>`:''}
    ${locked?`<hr><h3>Paired browsers</h3>${info.sessions.map(s=>`<div class="setting-row">
      ${icon('Smartphone',18)}<div><b>${esc(s.name)}</b><small>Paired ${esc(toDate(s.created))}</small>
      <small>Expires ${esc(toDate(s.expires))}</small></div>${button('phone-revoke','Revoke','','btn',s.id)}</div>`).join('')}`:''}
    ${pick?`<form id="phone-address"><label>Private network address<select name="host">${info.hosts.map(h=>`<option>${esc(h)}</option>`).join('')}</select></label></form>`:''}
    <footer>${locked?button('phone-stop','Turn off','','btn'):''}
      ${ready?button('phone-pair','Pair phone','QrCode','btn primary',locked?info.host:info.hosts[0]):button('close','Close','')}</footer>`;
}

export async function phoneAccess(showDialog,toast) {
  const dialog=$('#dialog');
  let info=await manage(),timer,checking=false,refresh;
  const display=content=>showDialog('Phone access',content,'phone-admin');
  const show=()=>display(overview(info));
  const end=()=>{
    clearInterval(timer);
    clearInterval(refresh);
    if (info.code) {
      manage({action:'cancel',id:info.pending}).catch(()=>{});
      delete info.code;
    }
    dialog.removeEventListener('close',end);
    dialog.removeEventListener('click',click);
    window.removeEventListener('pagehide',end);
    if (dialog.classList.contains('phone-admin')) {
      if (dialog.open) dialog.close();
      if (dialog.contains($('#notice'))) document.body.appendChild($('#notice'));
      dialog.replaceChildren();
    }
  };
  async function poll() {
    if (checking||!info.code||!dialog.open) return;
    const remaining=Math.max(0,Math.ceil((info.expires-Date.now())/1000));
    $('#code-time').textContent='Expires in '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
    if (remaining%2===1) return;
    checking=true;
    const current=info;
    try {
      const next=await manage();
      if (current!==info||!info.code||!dialog.open||next.pending===info.pending) return;
      const paired=next.sessions.find(s=>s.id===info.pending);
      clearInterval(timer);
      info=next;
      show();
      toast(paired?paired.name+' paired':'Code expired or replaced. Pair again for a new code.',!paired);
    } catch {
      if (current===info && info.code && $('#code-time')) $('#code-time').textContent='Reconnecting to Chedboard…';
    } finally {checking=false;}
  }
  async function click(e) {
    const target=e.target.closest('[data-action^="phone-"]');
    if (!target||target.disabled) return;
    const {action,value}=target.dataset;
    if (!['phone-copy','phone-pair','phone-cancel','phone-back','phone-revoke','phone-stop','phone-confirm'].includes(action)) return;
    target.disabled=true;
    try {
      if (action==='phone-copy') {
        await navigator.clipboard.writeText(value);
        return toast('Phone address copied');
      }
      if (action==='phone-pair') {
        const result=await manage({action:'pair',host:$('#phone-address select')?.value||value});
        if (!dialog.open||!target.isConnected) return void manage({action:'cancel',id:result.pending}).catch(()=>{});
        info=result;
        display(pairing(info));
        poll();
        timer=setInterval(poll,1000);
        return;
      }
      if (action==='phone-revoke'||action==='phone-stop') {
        const all=action==='phone-stop';
        const which=all?'all paired browsers':info.sessions.find(s=>s.id===value).name;
        return display(`<h3>${all?'Turn off phone access?':'Revoke this browser?'}</h3>
          <p>This signs out ${esc(which)}. Pair again on this computer to restore access.</p>
          <footer>${button('phone-back','Cancel','')}${button('phone-confirm',all?'Turn off':'Revoke','','btn danger',value)}</footer>`);
      }
      const id=action==='phone-cancel'?info.pending:value;
      const operation=action==='phone-cancel'?'cancel':value?'revoke':'stop';
      info=await manage(action==='phone-back'?undefined:{action:operation,id});
      clearInterval(timer);
      if (dialog.open) show();
    } catch(err) {toast(err.message,true);}
    finally {target.disabled=false;}
  }
  show();
  // A browser may sign out while this dialog is open.
  refresh=setInterval(async()=>{
    if (!dialog.open||document.hidden||info.code||!$('.phone-admin .phone-intro')||$('.phone-admin button:disabled')) return;
    const current=info;
    try {
      const next=await manage();
      if (current!==info||!dialog.open||!$('.phone-admin .phone-intro')||JSON.stringify(info)===JSON.stringify(next)) return;
      info=next;
      show();
    } catch { /* Leave the current controls available while the server restarts. */ }
  },5000);
  dialog.addEventListener('click',click);
  dialog.addEventListener('close',end);
  window.addEventListener('pagehide',end);
}
