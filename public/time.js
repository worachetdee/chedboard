// Durations are unions of recorded activity, never a sum of thread lifetimes.
export function activeSeconds(spans,since=0) {
  let total=0,last=since;
  for (const [start,end] of [...spans].sort((a,b)=>a[0]-b[0])) {
    if (end>last) {
      total+=end-Math.max(last,start);
      last=end;
    }
  }
  return total;
}
export function duration(seconds) {
  if (!seconds) return '—';
  if (seconds<60) return '<1m';
  const minutes=Math.round(seconds/60),hours=Math.floor(minutes/60);
  return [hours?hours+'h':'',minutes%60?minutes%60+'m':''].filter(Boolean).join(' ');
}
export function activitySpans(s) {
  return s.tool==='Terminal'?s.active||[]:(s.accounting?.models||[]).flatMap(m=>m.active||[]);
}
export function timeStats(projects,now=new Date()) {
  const ai=[],cli=[];
  let timed=0,edits=0,output=0,usd=0,priced=0;
  for (const p of projects) for (const s of p.sessions) {
    if (s.tool==='Terminal') {for (const span of s.active||[]) cli.push(span);continue;}
    const a=s.accounting;
    let hasTime=false;
    const factor=a?.total?Math.min(1,(s.tokens||a.total)/a.total):1;
    for (const m of a?.models||[]) {
      if (!m.active?.length) continue;
      for (const span of m.active) ai.push(span);
      hasTime=true;
      edits+=m.edits||0;
      output+=(m.output||0)*factor;
      usd+=(m.usd||0)*factor;
      priced+=(m.priced||0)*factor;
    }
    if (hasTime) timed++;
  }
  const hours=activeSeconds(ai)/3600;
  const day=new Date(now); day.setHours(0,0,0,0);day.setDate(day.getDate()-6);
  const all=[...ai,...cli];
  return {seconds:activeSeconds(all),week:activeSeconds(all,+day/1000),ai:hours*3600,cli:activeSeconds(cli),timed,
    editsPerHour:hours?edits/hours:null,outputPerHour:hours?output/hours:null,usdPerHour:hours&&priced?usd/hours:null};
}
