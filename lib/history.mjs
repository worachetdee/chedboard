// Keep terminal activity even if the process has disappeared between two dashboard visits.
const retention = 30 * 86_400_000;
export function remember(snapshot, previous = {}, now = Date.now()) {
  const history = Object.create(null);
  const seen = new Set();
  const agents = new Map();
  for (const project of snapshot.projects) {
    for (const s of project.sessions) {
      const key = project.path + ':' + s.id;
      seen.add(key);
      if (s.pid) {
        if (s.tty && s.tool!=='Terminal') agents.set(s.pid,{path:project.path,tty:s.tty,start:s.start});
        // Require two consecutive busy foreground observations. Discard server and idle time.
        if (s.kind==='cli' && s.tool==='Terminal') {
          const last=previous[key];
          const spans=last?.session.active?.map(pair=>[...pair])||[];
          const busy=session=>session?.state==='busy' && !session.ports?.length;
          if (busy(s)&&busy(last?.session)&&now>last.seen&&now-last.seen<=45000) {
            const start=Math.floor(last.seen/1000),end=Math.floor(now/1000);
            if (spans.at(-1)?.[1]===start) spans.at(-1)[1]=end;
            else if (end>start) spans.push([start,end]);
          }
          if (spans.length) s.active=spans.slice(-2048);
        }
        history[key] = {path:project.path, name:project.name, branch:project.branch, origin:project.origin,gitDir:project.gitDir,
          session:{...s}, seen:now};
      }
    }
  }
  if (!snapshot.warnings.some(msg => /terminal|lsof/.test(msg))) {
    for (const [key, entry] of Object.entries(previous)) {
      if (seen.has(key) || entry.seen < now - retention) continue;
      // A launcher can appear one scan before Claude writes its PID record.
      // Avoid adding a second, past terminal for the very same process.
      const old=entry.session, agent=agents.get(old.pid);
      if (agent && old.tool==='Terminal' && /^(node|nodejs|bun)$/.test(old.command) &&
          agent.path===entry.path && agent.tty===old.tty && Math.abs(agent.start-old.start)<2000) continue;
      const session = {...entry.session, state:'recorded', updated:entry.seen};
      history[key] = {...entry,session};
      let project = snapshot.projects.find(p=>p.path === entry.path);
      if (!project) {
        project = {name:entry.name, path:entry.path, branch:entry.branch, origin:entry.origin,gitDir:entry.gitDir,modified:entry.seen, sessions:[]};
        snapshot.projects.push(project);
      }
      project.sessions.push(session);
    }
    return history;
  }
  return {...previous,...history};
}
