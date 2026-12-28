import {createHash,randomBytes,randomInt,timingSafeEqual,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import {addresses,body,privateIPv4} from './network.mjs';
import {headers,send,asset,phoneData} from './web.mjs';
import qrcode from './vendor/qrcode.mjs';

const lifetime=30*86400;
const digest=token=>createHash('sha256').update(token).digest('hex');
const cookieName='__Host-chedboard';
const cookie=(token,age)=>cookieName+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
const hosts=()=>process.env.CHEDBOARD_TEST?['127.0.0.1']:addresses();
const validClient=ip=>process.env.CHEDBOARD_TEST?ip==='127.0.0.1':privateIPv4(ip);
const loginFiles=new Set(['/','/phone-login.js','/phone.css','/theme.js','/style.css','/logo.svg','/inter.woff2','/icons.svg','/touch.png']);
const deviceName=ua=>/iPhone/i.test(ua)?'iPhone':/iPad/i.test(ua)?'iPad':/Android/i.test(ua)?'Android':'Web browser';

// This certificate is independent of the pinned, write-only laptop receiver.
function certificate(dir,host) {
  const key=path.join(dir,'phone.key'),cert=path.join(dir,'phone.crt');
  if (fs.existsSync(key)&&fs.existsSync(cert)) {
    const current=new X509Certificate(fs.readFileSync(cert));
    if (current.checkIP(host) && Date.parse(current.validTo)>Date.now()+86400000) {
      return {key:fs.readFileSync(key),cert:current.toString()};
    }
  }
  const config=path.join(dir,'phone.cnf');
  fs.writeFileSync(config,[
    '[req]','distinguished_name=dn','x509_extensions=ext','prompt=no','[dn]','CN='+host,
    '[ext]','subjectAltName=IP:'+host,'basicConstraints=critical,CA:FALSE',
    'keyUsage=critical,digitalSignature,keyEncipherment','extendedKeyUsage=serverAuth',''
  ].join('\n'),{mode:0o600});
  execFileSync('openssl',['req','-new','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','365',
    '-config',config,'-keyout',key+'.tmp','-out',cert+'.tmp'],{stdio:'ignore',timeout:15000});
  fs.chmodSync(key+'.tmp',0o600);
  fs.renameSync(key+'.tmp',key);
  fs.renameSync(cert+'.tmp',cert);
  return {key:fs.readFileSync(key),cert:fs.readFileSync(cert)};
}

// Pairing codes stay in memory. Only a verifier for each long random session is saved.
export function phoneAuth(initial,save,now=Date.now) {
  let sessions=initial.sessions,challenge;
  const prune=()=>{
    if (challenge?.expires<=now()) challenge=null;
    if (sessions.some(s=>s.expires<=now())) {
      sessions=sessions.filter(s=>s.expires>now());
      save(sessions);
    }
  };
  function status() {
    prune();
    return {pending:challenge?.id,sessions:sessions.map(({id,name,created,expires})=>({id,name,created,expires}))};
  }
  function issue() {
    prune();
    if (sessions.length>=10) throw Error('Remove a paired browser before adding another.');
    const code=String(randomInt(100000000)).padStart(8,'0');
    challenge={id:randomBytes(12).toString('hex'),code,expires:now()+300000,tries:5};
    return {code,expires:challenge.expires};
  }
  function redeem(code,agent) {
    prune();
    if (!challenge) return;
    if (typeof code!=='string'||!/^\d{8}$/.test(code)||!timingSafeEqual(Buffer.from(code),Buffer.from(challenge.code))) {
      if (!--challenge.tries) challenge=null;
      return;
    }
    const token=randomBytes(32).toString('hex');
    const session={id:challenge.id,name:deviceName(agent),created:now(),expires:now()+lifetime*1000,hash:digest(token)};
    challenge=null;
    save([...sessions,session]);
    sessions=[...sessions,session];
    return token;
  }
  function identify(cookies='') {
    const token=cookies.split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if (!token || !/^[0-9a-f]{64}$/.test(token)) return;
    const hash=digest(token);
    return sessions.find(s=>s.expires>now() && s.hash===hash);
  }
  function cancel(id) {
    if (challenge?.id===id) challenge=null;
  }
  function revoke(id) {
    const keep=sessions.filter(s=>s.id!==id);
    save(keep);
    sessions=keep;
  }
  function clear() {
    save([]);
    sessions=[];
    challenge=null;
  }
  return {issue,redeem,identify,cancel,revoke,clear,status};
}

// Group members inherit the primary project's visibility. Keep phone data separate
// from the admin response, including when new machine settings are added.
export function phoneModel({name,currency,goal,revenue,devices,projects,duplicates,scanned},session) {
  const excluded=new Set(projects.filter(p=>p.hidden).map(p=>p.id));
  for (const group of duplicates.groups) if (excluded.has(group[0])) for (const id of group) excluded.add(id);
  const visible=id=>!excluded.has(id);
  return {name,currency,scanned,phone:{name:session.name,expires:session.expires},
    devices:devices.map(({id,name,online,scanned,platform,modelReports,timeReports})=>({id,name,online,scanned,platform,modelReports,timeReports})),
    projects:projects.filter(p=>visible(p.id)).map(({id,device,name,path,alias,branch,modified,added,starred,notes,milestones,estimate,sessions,sessionNotes,sessionTasks})=>
      ({id,device,name,path,alias,branch,modified,added,starred,notes,milestones,estimate,sessions,sessionNotes,sessionTasks})),
    duplicates:{groups:duplicates.groups.map(group=>group.filter(visible)).filter(group=>group.length>1),
      separate:duplicates.separate.filter(pair=>pair.every(visible)),
      pending:duplicates.pending.filter(m=>[m.a,m.b,m.left,m.right].every(visible)),
      automatic:duplicates.automatic,autoRoots:duplicates.autoRoots.filter(visible)},
    goal:goal&&{...goal,projects:goal.projects.filter(visible)},
    revenue:revenue&&{...revenue,plans:revenue.plans.map(p=>visible(p.projectId)?p:{...p,projectId:''})},
    warnings:[]};
}

export function makePhone({dir,port,initial,write,model}) {
  let host=initial.host,server,fingerprint,opening=false,warning='';
  const auth=phoneAuth(initial,sessions=>write({host:sessions.length?host:'',sessions}));
  const url=()=>new URL('https://'+host+':'+port);
  function stop() {
    server?.close();
    server?.closeAllConnections();
    server=null;
    fingerprint='';
  }
  function status() {
    const {pending,sessions}=auth.status();
    const available=hosts();
    const running=!!server?.listening && available.includes(host);
    return {hosts:available,host:running||sessions.length?host:'',url:running?url().origin:'',
      fingerprint,warning,sessions,pending};
  }
  function closeIfIdle() {
    const {pending,sessions}=auth.status();
    if (opening) return;
    if (!pending&&!sessions.length) { stop(); warning=''; }
    else if (server?.listening && !hosts().includes(host)) {
      auth.cancel(pending);
      stop();
      warning='The selected address is unavailable. Reconnect or turn off phone access and pair again.';
    }
  }
  async function serve(req,res) {
    headers(res);
    const fail=(code,error)=>send(res,code,{error});
    const {origin,host:authority}=url();
    const post=req.method==='POST';
    const route=req.url;
    const landing=req.method==='GET'&&route==='/';
    if (req.headers.host!==authority||!validClient(req.socket.remoteAddress)||
      (req.headers.origin && req.headers.origin!==origin)||
      (post && (req.headers.origin!==origin||req.headers['content-type']!=='application/json'))||
      (!landing && ['cross-site','same-site'].includes(req.headers['sec-fetch-site']))) return fail(403,'Access denied.');
    try {
      const session=auth.identify(req.headers.cookie);
      if (req.method==='GET' && route==='/api/session') return send(res,200,{ok:!!session});
      if (post && route==='/api/pair') {
        const {code}=await body(req,1024);
        const token=auth.redeem(code,req.headers['user-agent']);
        if (!token) return fail(401,'Check the code or get a new one on your computer.');
        if (session) auth.revoke(session.id);
        res.setHeader('Set-Cookie',cookie(token,lifetime));
        return send(res,200,{ok:true});
      }
      if (post && route==='/api/logout') {
        if (session) auth.revoke(session.id);
        res.setHeader('Set-Cookie',cookie('',0));
        res.once('finish',()=>setImmediate(closeIfIdle));
        return send(res,200,{ok:true});
      }
      if (req.method==='GET'&&loginFiles.has(route)&&!session) {
        if (asset(res,route,'phone-login.html')) return;
      }
      if (!session) return fail(401,'Pair this browser on your computer.');
      if (req.method!=='GET') return fail(403,'Phone access is read-only.');
      if (route==='/api/dashboard') return await phoneData(req,res,phoneModel(model(),session));
      if (route!=='/phone-admin.js' && asset(res,route)) return;
      fail(404,'Not found.');
    } catch {
      if (!res.headersSent) fail(400,'Could not complete this request.');
    }
  }
  async function start(ip) {
    if (!hosts().includes(ip)) throw Error('Choose a private address available on this computer.');
    if (server?.listening && host===ip) return;
    if (!Number.isInteger(port)||port<1||port>65535) throw Error('Choose a valid CHEDBOARD_PHONE_PORT.');
    if (opening) throw Error('Phone access is starting. Try again in a moment.');
    if (ip!==host && auth.status().sessions.length) throw Error('Turn off phone access before switching networks.');
    opening=true;
    try {
      stop();
      host=ip;
      const pair=certificate(dir,host);
      fingerprint=new X509Certificate(pair.cert).fingerprint256;
      server=https.createServer({...pair,minVersion:'TLSv1.2',requestTimeout:10000,headersTimeout:10000},serve);
      server.maxConnections=32;
      await new Promise((resolve,reject)=>{
        server.once('error',reject);
        server.listen(port,host,resolve);
      });
      warning='';
    } catch(e) {
      stop();
      warning=e.code==='EADDRINUSE'?'Phone port in use. Set CHEDBOARD_PHONE_PORT and restart.':
        'Could not start phone access. Check OpenSSL and the network address.';
      throw Error(warning);
    } finally {opening=false;}
  }
  async function manage({action,id,host:ip}) {
    if (opening) throw Error('Phone access is starting. Try again in a moment.');
    switch (action) {
      case 'pair': {
        await start(ip);
        const qr=qrcode(0,'M');
        qr.addData(url().href);
        qr.make();
        const issued=auth.issue();
        return {...status(),...issued,qr:qr.createSvgTag({cellSize:6,title:'Open Chedboard on your phone'})};
      }
      case 'cancel': auth.cancel(id); break;
      case 'revoke': auth.revoke(id); break;
      case 'stop': auth.clear(); break;
      default: throw Error('Unknown phone action.');
    }
    closeIfIdle();
    return status();
  }
  async function restore() {
    if (!auth.status().sessions.length) return;
    try {await start(host);}
    catch(e) {warning=e.message;}
  }
  const cleanup=setInterval(()=>{
    try {
      closeIfIdle();
      if (!server && !opening && auth.status().sessions.length && hosts().includes(host)) restore();
    } catch {stop();}
  },15000);
  cleanup.unref();
  return {restore,status,manage,stop};
}
