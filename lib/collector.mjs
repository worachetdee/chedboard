// The dashboard and the portable laptop companion use this same read-only collector.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const home = os.homedir();
const support = process.platform === 'darwin' ? path.join(home, 'Library/Application Support') :
  process.env.XDG_CONFIG_HOME || path.join(home, '.config');
const minute = 60_000;
const maybe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const list = dir => maybe(() => fs.readdirSync(dir, { withFileTypes: true }), []);
const children = dir => list(dir).filter(d => d.isDirectory()).map(d => path.join(dir, d.name));
const files = (dir, pattern) => list(dir).filter(d => d.isFile() && pattern.test(d.name)).map(d => path.join(dir, d.name));
const mtime = file => maybe(() => fs.statSync(file).mtimeMs, 0);
const parse = value => maybe(() => JSON.parse(value), null);
const fromUri = uri => maybe(() => fileURLToPath(uri), '');
const time = value => typeof value === 'number' ? (value < 1e11 ? value * 1000 : value) : Date.parse(value) || 0;
const shortId = value => createHash('sha256').update(value).digest('hex').slice(0, 20);
const modelId = value => typeof value==='string' && /^[a-z0-9][a-z0-9._:/-]{0,79}$/i.test(value) ? value : '';
const usageVersion=7;
// Only short app-supplied labels. Never use a raw first message as a name.
function shortLabel(value) {
  if (typeof value !== 'string' || value.length>100 || /[\r\n<>]|https?:\/\/|\S+@\S+|[\w-]{36}/i.test(value)) return;
  return value.trim() || undefined;
}

// Describe only the category of a recent tool event. Do not expose its arguments.
function latestAction(file,source) {
  for (const line of readPart(file,192*1024,true).split('\n').reverse()) {
    const event=parse(line);
    if (!event || time(event.timestamp)<Date.now()-3*minute) continue;
    const p=event.payload;
    if (source==='codex' && ['task_complete','turn_aborted','task_started'].includes(p?.type)) break;
    const content=event.message?.content;
    const name=source==='codex' ? (p?.name||p?.type) :
      (Array.isArray(content) && event.type==='assistant' ? content.find(t=>t.type==='tool_use')?.name : '');
    if (!name) continue;
    if (/^(edit|write|multiedit|apply_patch|patch_apply_begin|patch_apply_end|notebookedit)$/i.test(name)) return 'File edit';
    if (/^(grep|glob|search|read|list_dir|read_file)$/i.test(name)) return 'File review';
    if (/^(bash|exec_command|exec_command_begin|exec_command_end|shell_command|shell)$/i.test(name)) return 'Terminal';
    if (/^(web_search|websearch|webfetch|web_search_end|web_search_call)$/i.test(name)) return 'Web research';
  }
}
const readPart = (file, size, end = false) => maybe(() => {
  const fd = fs.openSync(file, 'r');
  try {
    const length = fs.fstatSync(fd).size;
    const bytes = Buffer.alloc(Math.min(length, size));
    fs.readSync(fd, bytes, 0, bytes.length, end ? length - bytes.length : 0);
    return bytes.toString('utf8');
  } finally { fs.closeSync(fd); }
}, '');
const json = (file, max = 4_194_304) => parse(readPart(file, max));
const metadata = new Map();
function cached(file, fn) {
  const stamp = mtime(file);
  if (metadata.get(file)?.stamp !== stamp) metadata.set(file, { stamp, value: fn(stamp) });
  return metadata.get(file).value;
}

export function compactPath(dir) {
  return dir === home ? '~' : dir.startsWith(home + '/') ? '~' + dir.slice(home.length) : dir;
}

function query(file, sql) {
  if (!fs.existsSync(file)) return [];
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare(sql).all(); } finally { db.close(); }
}

function codexIndex(db) {
  const columns = query(db, 'PRAGMA table_info(threads)').map(c => c.name);
  if (!columns.includes('id') || !columns.includes('cwd')) return;
  const cols = ['id', 'cwd', 'source', 'originator', 'created_at', 'updated_at', 'created_at_ms','updated_at_ms',
    'rollout_path','tokens_used','model'].filter(c => columns.includes(c));
  if (columns.includes('name') && columns.includes('first_user_message')) {
    cols.push("CASE WHEN length(first_user_message)>0 AND instr(lower(first_user_message), lower(trim(name)))=0 THEN name END AS label");
  }
  const archive=columns.includes('archived')?' WHERE archived = 0':columns.includes('archived_at')?' WHERE archived_at IS NULL':'';
  const sort=columns.includes('updated_at_ms')?' ORDER BY updated_at_ms DESC':columns.includes('updated_at')?' ORDER BY updated_at DESC':'';
  return query(db,'SELECT '+cols.join(',')+' FROM threads'+archive+sort);
}

// Some installs only have the JSONL session tree. Keep an existing thread index
// authoritative, including when all its threads have been archived.
function codexRollouts(dir,depth=0) {
  const rows=[];
  for (const entry of list(dir)) {
    const file=path.join(dir,entry.name);
    if (entry.isDirectory() && depth<3 && (depth===0?/^\d{4}$/:/^\d{2}$/).test(entry.name)) {
      rows.push(...codexRollouts(file,depth+1));
    } else if (entry.isFile() && /^rollout-.+\.jsonl$/.test(entry.name)) {
      const row=cached(file,stamp=>{
        const header=parse(readPart(file,256*1024).split('\n',1)[0]);
        const p=header?.payload;
        if (header?.type!=='session_meta'||!p?.cwd||!p.id||p.archived||(p.source && typeof p.source==='object')) return;
        return {id:p.id,cwd:p.cwd,source:p.source,originator:p.originator,model:modelId(p.model),
          created_at:p.timestamp||header.timestamp,updated_at:stamp,rollout_path:file};
      });
      if (row) rows.push(row);
    }
  }
  return rows.sort((a,b)=>b.updated_at-a.updated_at);
}

function readCodex(add,_running,index) {
  const base = path.resolve(process.env.CODEX_HOME || path.join(home, '.codex'));
  const db = files(base, /^state_\d+\.sqlite$/).sort((a, b) => b.localeCompare(a, undefined, {numeric: true}))[0];
  const rows=(db && codexIndex(db)) ?? codexRollouts(path.join(base,'sessions'));
  for (const row of rows) {
    if (String(row.source).startsWith('{')) continue; // Subagents belong to their parent session.
    const kind = /cli|tui/i.test(row.source + ' ' + row.originator) ? 'cli' : 'desktop';
    const updated = time(row.updated_at_ms || row.updated_at);
    const file=typeof row.rollout_path==='string'?path.resolve(base,row.rollout_path):'';
    const local=file.startsWith(path.join(base,'sessions')+'/') && fs.existsSync(file);
    let state = 'recorded';
    if (updated > Date.now() - 3 * minute && local) {
      const tail = readPart(file, 128 * 1024, true).split('\n').reverse();
      for (const line of tail) {
        const event = parse(line);
        if (event?.type !== 'event_msg') continue;
        const type = event.payload?.type;
        if (['turn_aborted','task_complete','shutdown_complete','turn_complete'].includes(type)) break;
        if (['task_started','agent_reasoning','item_started','item_completed','exec_command_begin','exec_command_end','token_count'].includes(type)) {
          if (time(event.timestamp) > Date.now() - 3 * minute) state = 'busy';
          break;
        }
      }
    }
    const usage=local ? sessionUsage(file,'codex',row.model,index) : {};
    add(row.cwd, { id: row.id, tool: 'Codex', kind, start: time(row.created_at_ms || row.created_at), updated, state,
      action:state==='busy'?latestAction(file,'codex'):undefined, label:shortLabel(row.label),...usage,
      model:usage.model||modelId(row.model),tokens:row.tokens_used||usage.tokens });
  }
}

function readClaude(add, running, index) {
  const base = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const desktopIds=new Set();
  for (const folder of ['claude-code-sessions','local-agent-mode-sessions']) {
    const accounts = children(path.join(support, 'Claude', folder));
    for (const dir of [...accounts,...accounts.flatMap(children)]) {
      for (const file of files(dir, /^local_.+\.json$/)) {
        const item = cached(file, () => {
          const row = json(file);
          if (!row || row.isArchived) return;
          const cwd=[row.cwd,row.originCwd].find(d=>typeof d==='string' && path.isAbsolute(d) && fs.existsSync(d));
          return { paths: folder === 'local-agent-mode-sessions' ? row.userSelectedFolders : [cwd],
            id: row.cliSessionId || row.lastAssistantCliSessionId || row.sessionId || file, model:modelId(row.model),
            start: time(row.createdAt), updated: time(row.lastActivityAt) };
        });
        if (!Array.isArray(item?.paths)) continue;
        desktopIds.add(item.id);
        for (const cwd of item.paths) add(cwd, { tool: 'Claude Code', kind: 'desktop', id: item.id, model:item.model,
          start: item.start, updated: item.updated });
      }
    }
  }
  for (const folder of children(path.join(base, 'projects'))) {
    for (const file of files(folder, /\.jsonl$/)) {
      const item = cached(file, stamp => {
        const rows = readPart(file, 256 * 1024).split('\n').map(parse);
        const header = rows.find(e => e?.cwd);
        if (!header) return;
        const label = shortLabel(rows.find(e=>e?.aiTitle)?.aiTitle);
        return { cwd: header.cwd, label, id: header.sessionId || path.basename(file, '.jsonl'),
          kind: /desktop|vscode/.test(header.entrypoint) ? 'desktop' : 'cli', start: time(header.timestamp), updated: stamp };
      });
      if (item) add(item.cwd, { tool: 'Claude Code', ...item,kind:desktopIds.has(item.id)?'desktop':item.kind,
        ...sessionUsage(file,'claude','',index),
        action:item.updated>Date.now()-3*minute?latestAction(file,'claude'):undefined });
    }
  }
  for (const file of files(path.join(base, 'sessions'), /^\d+\.json$/)) {
    const row = json(file);
    if (typeof row?.cwd!=='string' || !path.isAbsolute(row.cwd) || !running.has(row.pid)) continue;
    const proc = running.get(row.pid);
    if (proc.tool !== 'Claude Code' && !/^\d+\.\d+\./.test(proc.name)) {
      // The npm CLI may appear as an ordinary Node process. Require Claude's
      // own matching PID file and directory, never an inference from cwd alone.
      if (!/^(node|nodejs|bun)$/.test(proc.name) || path.basename(file)!==row.pid+'.json' ||
          !row.sessionId || !proc.cwd || path.resolve(proc.cwd)!==path.resolve(row.cwd) ||
          time(row.updatedAt)<proc.start-5000) continue;
    }
    proc.tool = 'Claude Code';
    proc.name = 'claude';
    proc.session = row.sessionId;
    proc.model = modelId(row.model);
    proc.updated = time(row.updatedAt);
    proc.state = row.status === 'busy' ? 'busy' : 'open';
    proc.cwd ||= row.cwd;
  }
}

function readGemini(add) {
  const base = path.join(home, '.gemini');
  const projects = json(path.join(base, 'projects.json'))?.projects || {};
  for (const [cwd, key] of Object.entries(projects)) {
    if (typeof key !== 'string' || key !== path.basename(key)) continue;
    for (const file of files(path.join(base, 'tmp', key, 'chats'), /^session-.*\.json$/)) {
      const session = cached(file, stamp => {
        const header = readPart(file, 1500);
        const field = key => header.match(new RegExp('"' + key + '"\\s*:\\s*"([^"]+)"'))?.[1];
        return { id: field('sessionId') || file, tool: 'Gemini', kind: 'cli', start: time(field('startTime')), updated: time(field('lastUpdated')) || stamp };
      });
      add(cwd, session);
    }
  }
}

function readAntigravity(add) {
  const file = path.join(home, '.gemini/antigravity/conversation_summaries.db');
  for (const row of query(file, 'SELECT conversation_id, workspace_uris, last_modified_time FROM conversation_summaries')) {
    for (const uri of parse(row.workspace_uris) || []) add(fromUri(uri), {
      tool: 'Antigravity', id: row.conversation_id, updated: time(row.last_modified_time), kind: 'desktop'
    });
  }
}

function readEditors(add) {
  for (const editor of ['Cursor','Antigravity','Antigravity IDE','Windsurf']) {
    const tool = editor.startsWith('Antigravity') ? 'Antigravity' : editor;
    for (const folder of children(path.join(support, editor, 'User/workspaceStorage'))) {
      const file = path.join(folder, 'workspace.json');
      const cwd = fromUri(json(file)?.folder);
      if (cwd) add(cwd, { id: folder, updated: mtime(path.join(folder, 'state.vscdb')) || mtime(file), tool, kind: 'desktop', command: 'Editor workspace' });
    }
  }
}

function readOpenCode(add) {
  const file = path.join(process.env.XDG_DATA_HOME || path.join(home, '.local/share'), 'opencode/opencode.db');
  for (const row of query(file,'SELECT id, directory, time_created, time_updated FROM session WHERE parent_id IS NULL AND time_archived IS NULL')) {
    add(row.directory, { id: row.id, tool: 'OpenCode', kind: 'cli', start: time(row.time_created), updated: time(row.time_updated) });
  }
}

const cliNames = {claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', 'cursor-agent': 'Cursor', agent: 'Cursor', opencode: 'OpenCode', aider: 'Aider', agy: 'Antigravity'};
function executableName(command) {
  const name=path.basename(command).replace(/^-/, '').split(/\s/)[0].slice(0,50);
  // macOS may report the binary behind a symlink instead of the CLI alias.
  if (/^codex-(?:aarch64|x86_64)-(?:apple-darwin|unknown-linux-(?:gnu|musl))$/.test(name)) return 'codex';
  if (/\/claude\/versions\/\d+\.\d+\.\d+$/.test(command)) return 'claude';
  return name;
}
const shells = new Set(['zsh','bash','fish','sh','dash','ksh','nu','tcsh','pwsh','xonsh']);
// A GUI process establishes presence only. Do not turn its working directory
// into a project or infer that its last recorded model is being used now.
const desktopNames=['ChatGPT','Claude','Codex','Cursor','Windsurf','Antigravity'];
function desktopName(command) {
  return desktopNames.find(name=>command===name ||
    command.endsWith('/'+name+'.app/Contents/MacOS/'+name) ||
    command.endsWith('/'+name+'.app/Contents/MacOS/Electron'));
}
const runtimes = /^(node|bun|deno|php|java|python[\d.]*|ruby|next-server|go|http-server|vite|uvicorn|uv|flask|hugo|rails|cargo|npm|pnpm|yarn|ng|dotnet|tsx|rustc|webpack|astro|gunicorn|caddy|serve|mix|beam.smp|webpack-dev-server)$/i;
export function parsePS(input, now = Date.now()) {
  const rows = new Map();
  for (const line of input.split('\n')) {
    const fields = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(-?\d+)\s+([\d:-]+)\s+(.+)$/);
    if (!fields) continue;
    const [,id,parent,terminal,group,fg,elapsed,comm] = fields;
    const seconds = elapsed.split(/[-:]/).reverse().reduce((sum,n,i) => sum + (+n)*[1,60,3600,86400][i], 0);
    const name = executableName(comm.trim());
    const tty = terminal.startsWith('?') ? '' : terminal;
    const tool = Object.hasOwn(cliNames,name) ? cliNames[name] : undefined;
    const desktop=tty ? undefined : desktopName(comm.trim());
    rows.set(+id, { pid: +id, parent: +parent, tty, fg: +fg, group: +group, name, tool, desktop, start: now - seconds*1000, ports: [] });
  }
  return rows;
}

async function output(program, args, allowEmpty = false) {
  try {
    return (await exec(program, args, {timeout: 5000, maxBuffer: 8*1024*1024, env: {...process.env, LC_ALL: 'C'}})).stdout;
  } catch (e) {
    if (allowEmpty && e.code === 1) return e.stdout || '';
    throw e;
  }
}

// Linux also exposes listening sockets through procfs. Use it when lsof is missing.
// Match only this user's TCP listeners to the development runtimes already found by ps.
function linuxPorts(all,uid) {
  const sockets=new Map();
  for (const table of ['tcp','tcp6']) {
    let contents;
    try {contents=fs.readFileSync('/proc/net/'+table,'utf8');}
    catch (error) {
      if (table==='tcp6' && error.code==='ENOENT') continue;
      throw error;
    }
    for (const line of contents.split('\n')) {
      const fields=line.trim().split(/\s+/);
      if (fields[3]!=='0A'||fields[7]!==uid) continue;
      const port=parseInt(fields[1].split(':').at(-1),16);
      if (port>0) sockets.set(fields[9],port);
    }
  }
  if (!sockets.size) return;
  for (const p of all.values()) {
    if (p.pid===process.pid || !runtimes.test(p.name)) continue;
    const dir='/proc/'+p.pid+'/fd';
    for (const fd of list(dir)) {
      const link=maybe(()=>fs.readlinkSync(path.join(dir,fd.name)),'');
      const port=sockets.get(link.match(/^socket:\[(\d+)\]$/)?.[1]);
      if (port && !p.ports.includes(port)) p.ports.push(port);
    }
  }
}

async function processes(warnings) {
  const uid = String(process.getuid());
  const [table, listeners] = await Promise.all([
    output('ps', ['-U', uid, '-o', 'pid=,ppid=,tty=,pgid=,tpgid=,etime=,comm=']),
    output('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-a', '-u', uid, '-Fpn'], true).catch(() => null)
  ]);
  const all = parsePS(table);
  if (process.platform==='linux') {
    for (const p of all.values()) {
      // Recent Node releases set the main thread's comm name to MainThread.
      if (p.name!=='MainThread') continue;
      const name=maybe(()=>path.basename(fs.readlinkSync('/proc/'+p.pid+'/exe')),'');
      if (/^node(js)?$/.test(name)) p.name='node';
    }
  }
  const myself = all.get(process.pid);
  let proc;
  if (listeners===null) {
    if (process.platform==='linux') {
      try {linuxPorts(all,uid);} catch {warnings.push('Listening ports need access to procfs or lsof.');}
    } else warnings.push('Listening ports need lsof.');
  }
  for (const line of (listeners||'').split('\n')) {
    if (line[0] === 'p') proc = all.get(+line.slice(1));
    if (line[0] === 'n' && proc && /:\d+$/.test(line) && runtimes.test(proc.name)) {
      const port = +line.split(':').at(-1);
      if (!proc.ports.includes(port)) proc.ports.push(port);
    }
  }
  const running = new Map();
  for (const p of all.values()) {
    if (p.pid === process.pid || p.tty && p.tty === myself?.tty && p.group === myself.group) continue;
    if (p.ports.length || (p.tty && (p.fg === p.pid || shells.has(p.name) || p.tool || /^\d+\.\d+\./.test(p.name)))) running.set(p.pid,p);
  }
  const ids = [...running.keys()];
  if (ids.length) {
    if (process.platform === 'linux') {
      for (const p of running.values()) p.cwd = maybe(() => fs.readlinkSync('/proc/' + p.pid + '/cwd'), '');
    } else {
      const dirs = await output('lsof', ['-nP','-a','-p',ids.join(','),'-d','cwd','-Fpn'], true).catch(()=>{
        warnings.push('Terminal folders need access to lsof.');
        return '';
      });
      for (const line of dirs.split('\n')) {
        if (line[0] === 'p') proc = running.get(+line.slice(1));
        if (line[0] === 'n' && proc) proc.cwd = line.slice(1);
      }
    }
  }
  const desktopApps=[...new Set([...all.values()].map(p=>p.desktop).filter(Boolean))].sort();
  return {running,desktopApps};
}

export function terminalSignals(running, add) {
  const grouped = new Map();
  for (const p of running.values()) {
    if (!p.tty) continue;
    if (!grouped.has(p.tty)) grouped.set(p.tty, []);
    grouped.get(p.tty).push(p);
  }
  const covered = new Set();
  for (const [tty, group] of grouped) {
    const foreground = group.find(p => p.pid === p.fg);
    const proc = group.find(p => p.tool && p.group === p.fg) || foreground || group.find(p => shells.has(p.name));
    if (!proc?.cwd) continue;
    const ports = [];
    for (const child of group) {
      if (child.group !== proc.group || !child.ports.length) continue;
      ports.push(...child.ports);
      covered.add(child.pid);
    }
    add(proc.cwd, {id: proc.session, pid: proc.pid, tty, tool: proc.tool || 'Terminal', kind: 'cli',model:proc.model,
      command: proc.name, ports: [...new Set(ports)], start: proc.start, updated: proc.updated || proc.start,
      state: proc.state || (shells.has(proc.name) || proc.tool ? 'open' : 'busy') });
  }
  for (const p of running.values()) {
    if (!p.ports.length || covered.has(p.pid)) continue;
    add(p.cwd, { pid: p.pid, id: 'service-' + p.pid, tool: 'Terminal', kind: 'server',
      state: 'busy', command: p.name, ports: p.ports, start: p.start, updated: p.start });
  }
}

// Compare clones across machines without exporting remote URLs or embedded credentials.
export function remoteId(value) {
  if (!value) return;
  const source=value.trim().replace(/^"(.+)"$/, '$1');
  const url=maybe(()=>new URL(source.includes('://') ? source :
    source.replace(/^(?:[^/@: ]+@)?([^/: ]+):(.+)$/, 'ssh://$1/$2')));
  if (!url?.hostname || !['http:','https:','ssh:','git:'].includes(url.protocol)) return;
  const host=url.hostname.toLowerCase();
  const port=url.port && !(url.protocol==='ssh:' && url.port==='22') ? ':'+url.port : '';
  let repo=url.pathname.replace(/\/+$/,'').replace(/\.git$/i,'');
  if (!repo || repo==='/') return;
  if (host==='github.com') repo=repo.toLowerCase();
  return shortId(host+port+repo);
}
function gitInfo(dir) {
  let dot = path.join(dir, '.git');
  if (!fs.existsSync(dot)) return {};
  const worktree = readPart(dot, 2048).match(/^gitdir: (.+)/);
  if (worktree) dot = path.resolve(dir, worktree[1]);
  const branch=readPart(path.join(dot,'HEAD'), 1024).trim().replace(/^ref: refs\/heads\//, '').slice(0,120);
  const common=path.resolve(dot, readPart(path.join(dot,'commondir'),2048).trim()||'.');
  const config=path.join(common,'config');
  const origin=cached(config,()=>{
    let inOrigin=false;
    for (const line of readPart(config,128*1024).split('\n')) {
      if (/^\s*\[/.test(line)) inOrigin=/^\s*\[remote\s+"origin"\]/i.test(line);
      const url=inOrigin && line.match(/^\s*url\s*=\s*(.+)$/i);
      if (url) return remoteId(url[1]);
    }
  });
  return {branch,origin,gitDir:shortId(common)};
}
export function groupProjects(signals, manual = []) {
  const projects = new Map();
  const directories = new Map();
  function projectAt(cwd) {
    if (!cwd || typeof cwd !== 'string' || !path.isAbsolute(cwd)) return;
    if (directories.has(cwd)) return directories.get(cwd);
    const dir = maybe(() => fs.realpathSync(cwd));
    if (!dir || dir === home || dir === '/') return;
    if (!manual.includes(dir)) {
      const systemDir=/^\/(Applications|System|Library|private\/var|private\/tmp|tmp|var|usr|opt|run|proc)\//.test(dir);
      if (systemDir && !dir.startsWith(home+'/') && !manual.some(root=>dir.startsWith(root+'/'))) return;
      if (dir.startsWith(home + '/Library/') || dir.startsWith(home + '/.cache/') || dir.includes('/node_modules/')) return;
    }
    if (!maybe(() => fs.statSync(dir).isDirectory(), false)) return;
    let root = dir;
    for (let d = dir; d !== home && d !== path.dirname(d); d = path.dirname(d)) {
      if (fs.existsSync(path.join(d, '.git')) || manual.includes(d)) { root = d; break; }
    }
    if (!projects.has(root)) projects.set(root, {name: path.basename(root), path: compactPath(root), ...gitInfo(root),
      modified: mtime(root), sessions: [], manual: manual.includes(root)});
    directories.set(cwd, projects.get(root));
    return projects.get(root);
  }
  for (const dir of manual) projectAt(dir);
  for (const s of signals) {
    const project = projectAt(s.cwd);
    if (!project) continue;
    const id = shortId(s.tool + ':' + (s.id || (s.pid + ':' + s.tty + ':' + Math.floor(s.start / minute))));
    const session = {id, action:s.action, label:s.label, model:s.model, kind: s.kind, tool: s.tool, updated: s.updated || s.start || 0, start: s.start || 0,
      state: s.state || 'recorded', command: s.command, tty: s.tty, pid: s.pid, ports: s.ports, tokens:s.tokens,indexing:s.indexing,accounting:s.accounting,
      folder: compactPath(s.cwd) !== project.path ? compactPath(s.cwd) : undefined};
    const existing = project.sessions.find(v => v.id === id) || (s.pid && !s.id && s.tool !== 'Terminal'
      && project.sessions.filter(v => v.tool === s.tool && v.kind === s.kind && !v.pid && v.updated >= s.start - minute)
        .sort((a,b) => b.updated - a.updated)[0]);
    if (existing) {
      existing.tokens ||= session.tokens;
      existing.model ||= session.model;
      existing.accounting ||= session.accounting;
      existing.indexing ||= session.indexing;
      const updated = Math.max(existing.updated, session.updated);
      if (s.pid || session.updated >= existing.updated) {
        if (s.pid) session.start = s.start;
        if (existing.state === 'busy') session.state = 'busy';
        Object.assign(existing, session, {id: existing.id, label:session.label||existing.label, action:session.action||existing.action, updated,
          tokens:session.tokens||existing.tokens,model:session.model||existing.model, accounting:session.accounting||existing.accounting, indexing:session.indexing||existing.indexing});
      }
    } else project.sessions.push(session);
  }
  return [...projects.values()];
}

export function manualSnapshot(manual=[]) {
  return {projects:groupProjects([],manual),scanned:Date.now(),warnings:[],platform:process.platform,modelReports:true,timeReports:true};
}

export async function collect(manual = [],{index=true}={}) {
  const testing=!!process.env.CHEDBOARD_TEST;
  if (testing && !process.env.CHEDBOARD_TEST_TERMINALS) return manualSnapshot(manual);
  const warnings = [];
  const signals = [];
  const add = (cwd, session) => signals.push({...session, cwd});
  const {running,desktopApps} = await processes(warnings).catch(() => {
    warnings.push('Could not inspect terminals. Check access to ps and lsof.'); return {running:new Map(),desktopApps:[]};
  });
  // The PTY integration test observes only its disposable test directory.
  if (testing) {
    const root=fs.realpathSync(process.env.CHEDBOARD_HOME);
    for (const [pid,p] of running) if (p.cwd!==root) running.delete(pid);
  }
  if (!testing) for (const [app, reader] of Object.entries({Codex:readCodex, 'Claude Code':readClaude, Gemini:readGemini,
    Antigravity:readAntigravity, Editors:readEditors, OpenCode:readOpenCode})) {
    try { reader(add, running, index); } catch { warnings.push('Could not read ' + app + ' metadata.'); }
  }
  terminalSignals(running, add);
  return { projects: groupProjects(signals, manual), scanned: Date.now(), warnings, platform: process.platform,
    desktopApps:testing?[]:desktopApps,modelReports:true, timeReports:true };
}

// Static USD estimates for comparing recorded usage. Actual billing may differ.
// https://developers.openai.com/api/docs/pricing
// https://platform.claude.com/docs/en/about-claude/pricing
// Per million uncached input, cached input and output tokens. No inferred subscription fees.
const openAIRates={
  'gpt-6.3-astra':[8,.4,40],'gpt-6.2-astra':[8,.4,40],'gpt-6-astra':[10,1,50],
  'gpt-6.2-sol':[2,.1,10],'gpt-6.1-sol':[2,.1,10],'gpt-6-luna':[.1,.01,.5],
  'gpt-5.6-sol':[5,.5,30],'gpt-5.4':[2.5,.25,15]
};
function rates(model,input) {
  const base=Object.hasOwn(openAIRates,model)&&openAIRates[model];
  if (base) return input>272000 ? [2*base[0],2*base[1],1.5*base[2]] : base;
  if (/^claude-(opus-5-[56])/.test(model)) return [4,.2,20];
  if (/^claude-(opus-4-[5678]|opus-5($|-\d{8}))/.test(model)) return [5,.5,25];
  if (/^claude-sonnet-4/.test(model)) return [3,.3,15];
  if (/^claude-sonnet-5-[56]/.test(model)) return [2,.1,10];
  if (/^claude-sonnet-5($|-\d{8})/.test(model)) return [2,.2,10];
  if (/^claude-haiku-4-5/.test(model)) return [1,.1,5];
  if (/^claude-haiku-5-5/.test(model)) return input>100000?[.5,.1,2.5]:[.1,.01,.5];
  if (/^claude-(fable|mythos)-5-2/.test(model)) return [8,.2,40];
  if (/^claude-(fable|mythos)-5-1/.test(model)) return [10,.25,50];
  if (/^claude-(fable|mythos)-5($|-\d{8})/.test(model)) return [10,1,50];
}
const num=value=>Number.isSafeInteger(value)&&value>0?value:0;
export function priceUsage(provider,model,u) {
  const isCodex=provider==='codex';
  const cached=num(isCodex?u.cached_input_tokens:u.cache_read_input_tokens);
  const writes=num(isCodex?u.cache_write_input_tokens:u.cache_creation_input_tokens);
  const longer=Math.min(writes,num(u.cache_creation?.ephemeral_1h_input_tokens));
  const input=Math.max(0,num(u.input_tokens)-(isCodex?cached+writes:0));
  const output=num(u.output_tokens);
  const total=input+cached+writes+output;
  const prices=rates(model,input+cached+writes);
  if (!prices) return {total,cached,output,priced:0,usd:0};
  const [base,hit,out]=prices;
  const usd=((input+(writes-longer)*1.25+longer*2)*base+cached*hit+output*out)/1e6;
  return {total,cached,output,priced:total,usd};
}

// Stream only usage metadata, resuming at the last complete line on subsequent scans.
export const dataDirectory=process.env.CHEDBOARD_HOME || path.join(home,'.local','share','chedboard');
const usageDir=dataDirectory;
const usageFile=path.join(usageDir,'usage.json');
let usageCache;
let generation=0;
export function pauseIndexing() { generation++; }
const queued=new Set();
let usageQueue=Promise.resolve();
export const countClaudeUsage=(file,prev)=>countUsage(file,prev,'claude');
export async function countUsage(file,prev={},provider='claude',fallback='') {
  const stat=await fs.promises.stat(file);
  if (prev.version!==usageVersion||prev.ino!==stat.ino||stat.size<prev.offset||stat.size===prev.offset&&stat.mtimeMs!==prev.mtime) prev={};
  const offset=prev.offset||0;
  if (stat.size<=offset) return prev;
  const seen=new Set(prev.recent||[]);
  const pendingEdits=new Map(prev.pendingEdits||[]);
  const models=new Map((prev.models||[]).map(row=>[row.name,{...row,active:row.active.map(pair=>[...pair])}]));
  function stats(name) {
    const key=modelId(name)||'Unknown';
    if (!models.has(key)) models.set(key,{name:key,total:0,output:0,cached:0,priced:0,usd:0,edits:0,active:[]});
    return models.get(key);
  }
  let read=offset,pending=Buffer.alloc(0),skipping=false;
  const accounting={total:0,cached:0,priced:0,output:0,usd:0,...prev.accounting};
  const days={...prev.days};
  let model=prev.model||modelId(fallback), watermark=prev.watermark||0;
  // Only bridge nearby events in a single turn. Never time the gap between user requests.
  let prior=prev.prior||0;
  function activity(stamp,start=false,end=false) {
    const t=Math.floor(time(stamp)/1000);
    if (!t||t<=0||t>Date.now()/1000+60) return;
    if (!start && prior && t>prior && t-prior<=300) {
      const spans=stats(model).active;
      const last=spans.at(-1);
      if (last && last[1]===prior) last[1]=t;
      else spans.push([prior,t]);
    }
    prior=end?0:t;
  }
  const input=fs.createReadStream(file,{start:offset,end:stat.size-1,highWaterMark:512*1024});
  for await (const chunk of input) {
    const bytes=pending.length?Buffer.concat([pending,chunk]):chunk;
    let start=0,end;
    while((end=bytes.indexOf(10,start))!==-1) {
      const line=bytes.subarray(start,end);
      start=end+1;
      if (skipping) {skipping=false;continue;}
      let usage,ts,delta;
      if (provider==='claude') {
        if (!line.includes('"usage"')&&!line.includes('"user"')&&!line.includes('"tool_use"')&&!line.includes('"model"')) continue;
        const row=parse(line.toString());
        const msg=row?.message;
        if (row?.type==='assistant') model=modelId(msg?.model)||model;
        if (row?.type==='assistant'||row?.type==='user') {
          const fromUser=row.type==='user' && !(Array.isArray(msg?.content)&&msg.content.some(part=>part?.type==='tool_result'));
          activity(row.timestamp,fromUser);
        }
        if (Array.isArray(msg?.content)) for (const part of msg.content) {
          if (row.type==='assistant' && part?.type==='tool_use' && part.id && /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(part.name)) {
            pendingEdits.set(shortId(part.id),modelId(msg.model)||model);
          }
          if (row.type==='user' && part?.type==='tool_result' && part.tool_use_id) {
            const key=shortId(part.tool_use_id);
            if (pendingEdits.has(key) && !part.is_error && !seen.has(key)) {
              stats(pendingEdits.get(key)).edits++;
              seen.add(key);
            }
            pendingEdits.delete(key);
          }
        }
        if (row?.type!=='assistant'||!msg?.usage||!msg.id) continue;
        ts=row.timestamp;
        const id=shortId(msg.id);
        if (seen.has(id)) continue;
        seen.add(id);
        model=modelId(msg.model)||model;
        usage=msg.usage;
      } else {
        if (!line.includes('"token_usage_record"')&&!line.includes('"token_count"')&&!line.includes('"turn_context"')
          && !line.includes('"FileChange"')&&!line.includes('"patch_apply_end"')&&!line.includes('"task_started"')
          && !line.includes('"task_complete"')&&!line.includes('"turn_aborted"')) continue;
        const row=parse(line.toString());
        const p=row?.payload;
        ts=row?.timestamp;
        if (!p) continue;
        if (row.type==='turn_context') {model=modelId(p.model)||model;activity(ts);continue;}
        if (row.type==='token_usage_record') {model=modelId(p.model)||model;activity(ts);}
        if (row.type==='event_msg' && (['task_started','task_complete','turn_aborted','token_count','patch_apply_end'].includes(p.type)
          || p.type==='item_completed' && p.item?.type==='FileChange')) {
          activity(ts,p.type==='task_started',p.type==='task_complete'||p.type==='turn_aborted');
        }
        if (row.type==='event_msg' && (p.type==='item_completed' && p.item?.type==='FileChange' && p.item.status==='completed'
            || p.type==='patch_apply_end' && p.success===true)) {
          const key=shortId(p.call_id||p.item?.id||String(ts));
          if (!seen.has(key)) {stats(model).edits++;seen.add(key);}
          continue;
        }
        const record=row.type==='token_usage_record';
        if (!record && (row.type!=='event_msg'||p.type!=='token_count')) continue;
        const cumulative=num(record?p.thread_token_usage?.total_tokens:p.info?.total_token_usage?.total_tokens);
        if (cumulative<=watermark) continue; // Modern logs can contain both shapes for the same request.
        usage=record?p.usage:p.info?.last_token_usage;
        if (!usage) continue;
        if (record) model=modelId(p.model)||model;
        delta=cumulative-watermark;
        watermark=cumulative;
      }
      const values=priceUsage(provider,model,usage);
      if (delta && values.total>delta) {
        const ratio=delta/values.total;
        for (const k in values) values[k]=k==='usd'?values[k]*ratio:Math.round(values[k]*ratio);
      }
      const detail=stats(model);
      for (const k in accounting) {accounting[k]+=values[k];detail[k]+=values[k];}
      const date=new Date(ts);
      if (Number.isFinite(+date)) {
        const day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
        const bucket=days[day]||={tokens:0,usd:0,priced:0};
        bucket.tokens+=values.total;bucket.usd+=values.usd;bucket.priced+=values.priced;
      }
    }
    pending=bytes.subarray(start);
    read+=chunk.length;
    if (pending.length>8*1024*1024) {pending=Buffer.alloc(0);skipping=true;}
  }
  return {version:usageVersion,accounting,days,prior,models:[...models.values()],pendingEdits:[...pendingEdits].slice(-128),
    total:accounting.total,watermark,model,offset:read-pending.length,ino:stat.ino,mtime:stat.mtimeMs,recent:[...seen].slice(-128)};
}

// Make a model available on the first scan, before the background usage
// indexer finishes. Only read typed metadata, never model mentions in a chat.
function recentModel(file,provider) {
  for (const line of readPart(file,128*1024,true).split('\n').reverse()) {
    if (!line.includes('"model"')) continue;
    const row=parse(line);
    const id=provider==='claude' ?
      row?.type==='assistant' && modelId(row.message?.model) :
      ['turn_context','token_usage_record'].includes(row?.type) && modelId(row.payload?.model);
    if (id) return id;
  }
}

function sessionUsage(file,provider,model,index) {
  if (process.env.CHEDBOARD_TEST) return {};
  if (!index) return {model:recentModel(file,provider)||modelId(model)};
  usageCache??=json(usageFile,32*1024*1024)||{};
  const key=shortId(file), prev=usageCache[key]?.version===usageVersion?usageCache[key]:null;
  if (prev?.mtime!==mtime(file)&&!queued.has(key)) {
    queued.add(key);
    const current=generation;
    usageQueue=usageQueue.then(async()=>{
      if (current!==generation) return;
      const result=await countUsage(file,prev||{},provider,model);
      if (current!==generation) return;
      usageCache[key]=result;
      fs.mkdirSync(usageDir,{recursive:true,mode:0o700});
      const tmp=usageFile+'.'+process.pid;
      fs.writeFileSync(tmp,JSON.stringify(usageCache),{mode:0o600});
      fs.renameSync(tmp,usageFile);
    }).catch(()=>{}).finally(()=>queued.delete(key));
  }
  const accounting=prev?.accounting && {...prev.accounting, models:prev.models,days:Object.fromEntries(Object.entries(prev.days).filter(([day])=>Date.parse(day)>Date.now()-32*864e5))};
  const indexing=queued.has(key);
  const latest=indexing && (prev || !modelId(model)) && recentModel(file,provider);
  return {tokens:prev?.total||undefined,accounting,model:latest||prev?.model||modelId(model),indexing};
}
