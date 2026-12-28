import { randomBytes, timingSafeEqual } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';

export const privateIPv4 = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip);
export function addresses() {
  return Object.values(os.networkInterfaces()).flat().filter(n => !n.internal && n.family === 'IPv4' && privateIPv4(n.address))
    .map(n => n.address);
}

export async function body(req, limit = 16_384) {
  let length = 0;
  const parts = [];
  for await (const part of req) {
    length += part.length;
    if (length > limit) throw new Error('Request too large.');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString());
}

function certificate(dir) {
  const key = path.join(dir, 'receiver.key');
  const cert = path.join(dir, 'receiver.crt');
  if (!fs.existsSync(key) || !fs.existsSync(cert)) {
    const config = path.join(dir, 'receiver.cnf');
    fs.writeFileSync(config, '[req]\ndistinguished_name = dn\nx509_extensions = ext\nprompt = no\n[dn]\nCN = chedboard.local\n[ext]\nsubjectAltName = DNS:chedboard.local\nbasicConstraints = critical,CA:TRUE\n');
    execFileSync('openssl', ['req','-new','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1825',
      '-config',config,'-out',cert,'-keyout',key], {stdio:'ignore',timeout:15000});
    fs.chmodSync(key, 0o600);
  }
  return {key: fs.readFileSync(key), cert: fs.readFileSync(cert, 'utf8')};
}

const string = (v, max = 200) => typeof v === 'string' ? v.slice(0,max).replace(/[\0-\x1f]/g,'') : '';
const date = n => Number.isFinite(n) && n > 0 ? Math.min(n, Date.now()) : 0;
const fingerprint = v => typeof v==='string' && /^[a-f0-9]{20}$/.test(v) ? v : undefined;
const modelName = v => typeof v==='string' && /^[a-z0-9][a-z0-9._:/-]{0,79}$/i.test(v) ? v : undefined;
const tools = ['Codex','Claude Code','Cursor','Gemini','Antigravity','Windsurf','OpenCode','Terminal','Aider'];
const desktopNames=['ChatGPT','Claude','Codex','Cursor','Windsurf','Antigravity'];
function cleanUsage(value) {
  if (!value||!Number.isSafeInteger(value.total)||value.total<0) return;
  const valid=n=>Number.isFinite(n) && n>=0 && n<=1e15 ? n : 0;
  const days={};
  for (const [date,v] of Object.entries(value.days||{}).slice(-32)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) days[date]={tokens:valid(v.tokens),usd:valid(v.usd),priced:valid(v.priced)};
  }
  const models=Array.isArray(value.models)?value.models.slice(0,64).map(m=>({name:modelName(m?.name)||'Unknown',
    active:Array.isArray(m?.active)?m.active.slice(-8192).filter(t=>Array.isArray(t)&&t.length===2&&t.every(Number.isSafeInteger)
      && t[0]>0 && t[1]>t[0] && t[1]<=Date.now()/1000+60):[],
    total:valid(m?.total),output:valid(m?.output),cached:valid(m?.cached),edits:valid(m?.edits),priced:valid(m?.priced),usd:valid(m?.usd)})):undefined;
  return {total:value.total,usd:valid(value.usd),priced:valid(value.priced),output:valid(value.output),cached:valid(value.cached),days,models};
}
export function cleanSnapshot(data) {
  if (!data || !Array.isArray(data.projects) || data.projects.length > 5000) throw Error('Invalid project list');
  const projects = data.projects.map(p => {
    if (!p.name || !p.path || !Array.isArray(p.sessions)) throw Error('Invalid project');
    return {
      name: string(p.name), path: string(p.path, 2048), modified: date(p.modified), branch: string(p.branch),
      origin:fingerprint(p.origin),gitDir:fingerprint(p.gitDir),
      sessions: p.sessions.map(s => ({
        id: string(s.id,50).replace(/[^a-zA-Z0-9_-]/g,''), kind: ['cli','desktop','server'].includes(s.kind) ? s.kind : 'cli',
        tool: tools.includes(s.tool) ? s.tool : 'Terminal', label: string(s.label,100), updated: date(s.updated), start: date(s.start),
        tokens: Number.isSafeInteger(s.tokens) && s.tokens>0 ? s.tokens : undefined, indexing: s.indexing===true,
        accounting:cleanUsage(s.accounting),model:modelName(s.model),
        action:['File edit','File review','Terminal','Web research'].includes(s.action)?s.action:undefined,
        state: ['busy','open'].includes(s.state) ? s.state : 'recorded', command: string(s.command),
        tty: string(s.tty), pid: Number.isSafeInteger(s.pid) ? s.pid : undefined,
        ports: Array.isArray(s.ports) ? s.ports.filter(n => Number.isInteger(n) && n > 0 && n < 65536) : [],
        folder: string(s.folder,2048)
      }))
    };
  });
  const desktopApps=Array.isArray(data.desktopApps)?desktopNames.filter(name=>data.desktopApps.includes(name)):[];
  return { projects, desktopApps, platform: data.platform === 'darwin' ? 'darwin' : 'linux', scanned: Date.now(),modelReports:data.modelReports===true,timeReports:data.timeReports===true,
    warnings: Array.isArray(data.warnings) ? data.warnings.slice(0,10).map(w=>string(w)) : [] };
}

// A separate, write-only HTTPS endpoint. It never serves the local UI or another device's data.
export function makeReceiver({dir, port, devices, save, report}) {
  let server, cert;
  const stop = () => { server?.close(); server?.closeAllConnections(); server = null; };
  async function start() {
    if (server?.listening) return;
    const pair = certificate(dir);
    cert = pair.cert;
    server = https.createServer({...pair, minVersion:'TLSv1.2', requestTimeout:15000}, async (req,res) => {
      const reply = code => { res.writeHead(code); res.end(); };
      const id = req.url.match(/^\/report\/([a-f0-9]{20})$/)?.[1];
      const device = id && devices.find(d => d.id === id);
      const token = Buffer.from(req.headers.authorization || '');
      const expected = Buffer.from('Bearer ' + device?.token);
      if (!device || req.method !== 'POST' || token.length !== expected.length || !timingSafeEqual(token, expected)) return reply(401);
      try {
        const data = cleanSnapshot(await body(req, 8*1024*1024));
        if (!devices.includes(device)) return reply(401);
        report(device, data);
        reply(204);
      } catch { reply(400); }
    });
    await new Promise((resolve,reject) => {
      server.once('error', reject);
      server.listen(port,process.env.CHEDBOARD_TEST ? '127.0.0.1' : '0.0.0.0',resolve);
    });
  }
  async function pair(name,host) {
    if (!addresses().includes(host) && !(process.env.CHEDBOARD_TEST && host === '127.0.0.1')) throw Error('Choose an available private network address.');
    if (!name || devices.length >= 20) throw Error('Choose a device name or remove an old device.');
    await start();
    const device = {name, host, id: randomBytes(10).toString('hex'), token: randomBytes(32).toString('hex')};
    devices.push(device);
    save();
    return device.id;
  }
  function remove(id) {
    const idx = devices.findIndex(d => d.id === id);
    if (idx < 0) throw Error('Device not found.');
    devices.splice(idx,1);
    if (!devices.length) stop();
    save();
  }
  async function download(id) {
    const device = devices.find(d => d.id === id);
    if (!device) throw Error('Device not found.');
    await start();
    const source = await readFile(new URL('collector.mjs',import.meta.url),'utf8');
    const sender = await readFile(new URL('sender.txt',import.meta.url),'utf8');
    const config = {host: device.host, port, cert, id, token: device.token};
    return source + '\nconst receiver = ' + JSON.stringify(config) + ';\n' + sender;
  }
  return { start, stop, pair, remove, download };
}
