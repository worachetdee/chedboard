import fs from 'node:fs';
import * as lucide from 'lucide';
const names = `LayoutGrid Folder FolderOpen Folders FolderKanban FolderGit2 Activity Star PanelLeft Bell Search ChevronDown ChevronRight ChevronLeft ChevronUp ChevronsUpDown Laptop Monitor MonitorSmartphone Link Plus Settings RefreshCw RotateCw SlidersHorizontal List LayoutList Grid2X2 Ellipsis ArrowUpDown ArrowDown ArrowUp ArrowRight ArrowUpRight Terminal SquareTerminal SquareCode SquareDashed CodeXml Box Boxes Layers Layers3 PenTool Pencil Globe Globe2 Palette ChartNoAxesCombined ChartColumnBig AudioLines Braces Brackets Database Rocket DraftingCompass Fingerprint Gamepad2 Radio Film Clapperboard Hexagon Wallet Cloud NotebookText BookOpen MessageSquare Bot CalendarDays Files FileText FileCode2 Image Library Music Languages Shapes Type ShoppingBag PanelsTopLeft Table2 AppWindow ScanLine Package Orbit Zap Check X Copy Download Unplug Trash2 Pin EyeOff Eye Server Wifi WifiOff CircleAlert CircleCheck Clock3 CirclePause CircleDot GitBranch ExternalLink History HardDrive Command CornerDownLeft CircleHelp Menu ArrowLeft User UserRound CirclePlus Cpu Cable Inbox XCircle Filter Network ChevronsLeft ChevronsRight CircleDashed Sparkles RadioTower BadgeCheck Moon Sun Target Flag ListChecks Circle CircleCheckBig TriangleAlert Smartphone QrCode LogOut LockKeyhole ShieldCheck`.split(' ');
const svg = names.map(name=>{
  const nodes=lucide[name];
  if (!nodes) throw Error(name);
  return '<symbol id="'+name+'" viewBox="0 0 24 24">'+nodes.map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).filter(([k])=>k!=='key').map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')+'</symbol>';
}).join('');
fs.writeFileSync('public/icons.svg','<svg xmlns="http://www.w3.org/2000/svg">'+svg+'</svg>');
for (const icon of ['codex-color','claude-color','cursor','antigravity-color','gemini-color','windsurf','opencode']) {
  const file = 'node_modules/@lobehub/icons-static-svg/icons/'+icon+'.svg';
  if (fs.existsSync(file)) fs.copyFileSync(file,'public/'+icon.split('-')[0]+'.svg');
}
fs.copyFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','public/inter.woff2');
fs.mkdirSync('licenses',{recursive:true});
for (const [source,name] of [['lucide','lucide'],['@fontsource-variable/inter','inter']]) fs.copyFileSync('node_modules/'+source+'/LICENSE','licenses/'+name+'.txt');
// Keep phone pairing available offline without a runtime npm install.
fs.mkdirSync('lib/vendor',{recursive:true});
fs.copyFileSync('node_modules/qrcode-generator/dist/qrcode.mjs','lib/vendor/qrcode.mjs');
