// Check prerequisites without collecting projects, reading logs or starting listeners.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {addresses} from '../lib/network.mjs';

let blocked=false,limited=false;
function check(ok,feature,fix,required=false) {
  console.log((ok?'OK':required?'ERROR':'CHECK')+'  '+feature+(ok?'':' — '+fix));
  if (!ok && required) blocked=true;
  if (!ok && !required) limited=true;
}
function available(tool,args) {
  return spawnSync(tool,args,{stdio:'ignore',timeout:4000}).status===0;
}
function accessible(file,mode) {
  try {fs.accessSync(file,mode);return true;} catch {return false;}
}
const [major,minor]=process.versions.node.split('.').map(Number);
const supported=major>22 || major===22 && minor>=13;
check(supported,'Node.js '+process.version,'Install Node.js 22.13 or newer.',true);
check(['darwin','linux'].includes(process.platform),'Operating system','Use macOS or Linux for local tracking.');

if (supported) {
  try {
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync(':memory:');
    db.close();
    check(true,'Built-in SQLite');
    const {dataDirectory}=await import('../lib/collector.mjs');
    let dir=path.resolve(dataDirectory);
    while (!fs.existsSync(dir) && dir!==path.dirname(dir)) dir=path.dirname(dir);
    check(fs.statSync(dir).isDirectory() && accessible(dir,fs.constants.R_OK|fs.constants.W_OK|fs.constants.X_OK),
      'Private workspace storage','Set CHEDBOARD_HOME to a writable private directory outside this checkout.',true);
  } catch {
    check(false,'Local runtime','Check the Node.js installation, built-in SQLite and storage permissions.',true);
  }
}
const requiredFiles=['public/index.html','public/app.js','public/icons.svg','public/style.css','public/inter.woff2',
  'lib/sender.txt','lib/vendor/qrcode.mjs','server.mjs'];
check(requiredFiles.every(name=>accessible(new URL('../'+name,import.meta.url),fs.constants.R_OK)),
  'Bundled interface and companion files','Restore the missing files from the repository.',true);

check(available('ps',['-p',String(process.pid),'-o','pid=,ppid=,tty=,pgid=,tpgid=,etime=,comm=']),
  'Terminal discovery','Install ps (procps on Debian or Ubuntu).');
const procfs=process.platform==='linux' && accessible('/proc/net/tcp',fs.constants.R_OK) &&
  accessible('/proc/self/fd',fs.constants.R_OK) && accessible('/proc/self/cwd',fs.constants.F_OK);
check(procfs || available('lsof',['-v']),'Listening ports','Install lsof for development server detection.');
check(available('openssl',['version']),'OpenSSL for laptop and phone pairing','Install the openssl command for pairing.');
check(addresses().length>0,'Private network for pairing','Connect to a trusted private network to use other devices.');

console.log(blocked?'Fix the errors above before starting Chedboard.':limited?
  'You can run npm start. Some optional features may be unavailable.':
  'Ready. Run npm start and choose Enable tracking to discover local activity.');
if (blocked) process.exitCode=1;
