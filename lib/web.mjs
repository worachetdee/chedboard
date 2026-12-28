import fs from 'node:fs';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';

const compress = promisify(gzip);
const root = new URL('../public/', import.meta.url);
const types = {html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',svg:'image/svg+xml',woff2:'font/woff2',png:'image/png'};

export function headers(res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'");
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Referrer-Policy','no-referrer');
}

export function send(res,code,content,type='application/json') {
  res.writeHead(code,{'Content-Type':type});
  res.end(typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content));
}

export async function phoneData(req,res,data) {
  const value=JSON.stringify(data);
  if (!/\bgzip\b/.test(req.headers['accept-encoding']||'')) return send(res,200,value);
  const bytes=await compress(value,{level:3});
  res.setHeader('Content-Encoding','gzip');
  send(res,200,bytes);
}

// Only serve the bundled, top-level web files. HTML entry points are selected by the server.
export function asset(res,route,page='index.html') {
  const file=route==='/'?page:route.slice(1);
  const type=types[file.split('.').at(-1)];
  if (!type || !/^[-a-z0-9]+\.[a-z0-9]+$/.test(file) || (file.endsWith('.html') && file!==page)) return false;
  const source=new URL(file,root);
  if (!fs.existsSync(source)) return false;
  let content=fs.readFileSync(source);
  if (file==='index.html' && page==='index.html' && res.socket.encrypted) {
    content=content.toString().replace('<html lang="en">','<html lang="en" data-phone>');
  }
  send(res,200,content,type);
  return true;
}
