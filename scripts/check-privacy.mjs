// Inspect the Git index, including unchanged tracked files. Never log matched content.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const cwd=fileURLToPath(new URL('../',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd,maxBuffer:32*1024*1024});
const index=git('ls-files','--stage','-z').toString().split('\0').filter(Boolean);
const issues=[];
// Require a fresh review if either demo screenshot is replaced, even at the same path.
const reviewedPreviews=new Map([
  ['docs/images/overview-dark.png','2eae2db958f73da2149275d4410bb32862f2be47ba97f853ab3055ff9ae3cc12'],
  ['docs/images/overview-light.png','a7258ad5513b0e8374ca023dcd068a907ad8d63dbed2a2c44fbd9a58766d2380']
]);
const checks=[
  ['local path',/(?:\/Users\/|\/home\/|\/var\/folders\/|[A-Z]:\\Users\\)[^\s/'"<>]+/i],
  ['private IP address',/\b(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}\b/],
  ['key or certificate',/-----BEGIN (?:[A-Z ]*PRIVATE KEY|CERTIFICATE)-----/],
  ['embedded credentials',/https?:\/\/[^/\s"']+:[^/\s"']+@/],
  ['access token',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[\w]{50,}|sk-[\w-]{30,}|AKIA[A-Z0-9]{16})\b/],
  ['generated companion',/\bconst\s+receiver\s*=\s*\{\s*"host"\s*:/],
  ['serialized session data',/"(?:sessionTasks|sessionNotes|rollout_path|autoRoots|access_token|refresh_token)"\s*:/]
];
for (const record of index) {
  const [,mode,oid,stage,name]=record.match(/^(\d+) ([a-f0-9]+) (\d+)\t([\s\S]+)$/);
  if (stage!=='0'||!['100644','100755'].includes(mode)) {
    issues.push([name,'unexpected file type or conflict']);
    continue;
  }
  if (/(^|\/)(?:\.env(?:\..*)?|\.npmrc|\.chedboard[^/]*|audits|screenshots|exports|node_modules|test-results|reports|coverage|test\/output|.*chedboard-agent.*)(?:\/|$)/i.test(name)
    || /\.(?:pem|crt|key|p12|cnf|pfx|env|log|sqlite\d*|db|csv|jsonl|ndjson|zip|tgz|tar|bak|tmp)$/i.test(name)
    || (name.endsWith('.json')&&!['package.json','package-lock.json'].includes(name))) {
    issues.push([name,'potential runtime or private file']);
    continue;
  }
  const content=git('cat-file','blob',oid);
  if (reviewedPreviews.has(name)) {
    if (createHash('sha256').update(content).digest('hex')!==reviewedPreviews.get(name)) {
      issues.push([name,'demo screenshot needs privacy review']);
    }
    continue;
  }
  if (content.includes(0)) {
    if (!['public/inter.woff2','public/touch.png'].includes(name)) issues.push([name,'unreviewed binary']);
    continue;
  }
  const text=content.toString();
  for (const [type,pattern] of checks) if (pattern.test(text)) issues.push([name,type]);
}
if (!index.length) throw Error('Stage the source files before running the privacy check.');
for (const [file,reason] of issues) console.error(JSON.stringify(file),reason);
if (issues.length) process.exitCode=1;
else console.log('Checked '+index.length+' tracked files for private data. Review the staged diff before publishing.');
