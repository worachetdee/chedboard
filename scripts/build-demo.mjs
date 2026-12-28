import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const output=path.join(root,'dist','demo');

// Only these browser files can reach Pages. Never copy the checkout or read a profile.
const assets=[
  'theme.js','style.css','planning.css','duplicates.css','analysis.css','revenue.css','phone.css',
  'logo.svg','icons.svg','chevron-down.svg','claude.svg','codex.svg','inter.woff2','touch.png'
];
const modules=[
  'public/app.js','public/ui.js','public/insights.js','public/revenue.js','public/analysis.js',
  'public/currencies.js','public/duplicates.js','public/time.js','public/focus.js',
  'lib/browser-demo.mjs','lib/demo.mjs','lib/workspace.mjs','lib/planning.mjs','lib/duplicates.mjs',
  'LICENSE','licenses/inter.txt','licenses/lobehub.txt','licenses/lucide.txt'
];

function page() {
  const template=fs.readFileSync(path.join(root,'public/index.html'),'utf8');
  const html=template.replace('<html lang="en">','<html lang="en" data-browser-demo>')
    .replace('<meta charset="utf-8">',`<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'">
<meta name="referrer" content="no-referrer">
<meta name="description" content="Explore Chedboard with four fictional projects. Try AI session tracking, priorities, milestones and usage estimates in your browser.">`)
    .replace('<title>Chedboard</title>','<title>Chedboard · Interactive demo</title>')
    .replace('src="./app.js"','src="./public/app.js"')
    .replace('Loading your dashboard…','Loading the sample workspace…');
  if (!html.includes('data-browser-demo') || !html.includes("connect-src 'none'") || !html.includes('./public/app.js')) {
    throw Error('Check the demo entry point before publishing.');
  }
  return html;
}

export function buildDemo(destination=output) {
  const files=new Map([['index.html',page()],['.nojekyll','']]);
  for (const name of assets) files.set(name,fs.readFileSync(path.join(root,'public',name)));
  for (const name of modules) files.set(name,fs.readFileSync(path.join(root,name)));
  fs.mkdirSync(destination,{recursive:true});
  for (const item of fs.readdirSync(destination,{recursive:true,withFileTypes:true})) {
    const name=path.relative(destination,path.join(item.parentPath,item.name));
    if (!item.isDirectory() && (!item.isFile() || !files.has(name))) {
      throw Error('Unexpected file in the demo output. Use a clean directory before publishing.');
    }
  }
  for (const [name,content] of files) {
    const file=path.join(destination,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,content);
  }
  return files.size;
}

if (fileURLToPath(import.meta.url)===process.argv[1]) {
  console.log('Built '+buildDemo()+' static demo files in dist/demo/.');
}
