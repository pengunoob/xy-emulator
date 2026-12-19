const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pipeline } = require('node:stream');
const { execFile } = require('node:child_process');
const root = __dirname;
const port = process.env.XY_TEST === '1' ? 18765 : 8765;
const origin = 'http://127.0.0.1:'+port;

function inspect(edition) {
  const file = path.join(root, 'games', 'Pokemon ' + edition + ' (USA) (En,Ja,Fr,De,Es,It,Ko).3ds');
  const fd = fs.openSync(file, 'r');
  function part(pos, length) {
    const buf = Buffer.alloc(length);
    if (fs.readSync(fd, buf, 0, length, pos) !== length) throw Error('Incomplete game image');
    return buf;
  }
  try {
    const size = fs.fstatSync(fd).size;
    const cart = part(0, 512);
    const offset = cart.readUInt32LE(0x120) * 512;
    const app = part(offset, 512);
    const id = app.readBigUInt64LE(0x118).toString(16).padStart(16,'0');
    if (cart.toString('ascii',256,260) !== 'NCSD' || app.toString('ascii',256,260) !== 'NCCH' ||
        size !== cart.readUInt32LE(0x104)*512 || !(app[0x18f] & 4) ||
        id !== (edition === 'X' ? '0004000000055d00' : '0004000000055e00')) {
      throw Error('Unexpected game header for ' + edition);
    }
    const exefs = offset + app.readUInt32LE(0x1a0)*512;
    const entries = part(exefs,512);
    for (let i=0; i<160; i+=16) {
      if (entries.toString('ascii',i,i+4) !== 'icon') continue;
      const smdh = part(exefs+512+entries.readUInt32LE(i+8), 0x36c0);
      if (smdh.toString('ascii',0,4) !== 'SMDH') break;
      const title = smdh.toString('utf16le',0x208,0x288).split('\0')[0];
      console.log(title, id, size, 'bytes');
      return {file, size, icon:smdh.subarray(0x24c0)};
    }
    throw Error('Missing game icon for ' + edition);
  } finally { fs.closeSync(fd); }
}
const games = new Map(['X','Y'].map(id => [id,inspect(id)]));

const assets = require('./assets.cjs')();
const mime = {'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.wasm':'application/wasm'};
const server = http.createServer((req,res) => {
  const fail = code => { res.writeHead(code); res.end(); };
  if (req.headers.host !== '127.0.0.1:'+port || (req.headers.origin && req.headers.origin !== origin) ||
      req.headers['sec-fetch-site'] === 'cross-site' || req.method !== 'GET') return fail(403);
  const url = req.url.split('?')[0];
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; frame-ancestors 'none'; object-src 'none'");
  res.setHeader('Cache-Control','no-store');
  if (url === '/health') return res.end('local-xy-3ds');
  if (url === '/version') return res.end('local-xy-3ds-qol-2');
  if (assets.has(url)) {
    res.setHeader('Content-Type',(mime[path.extname(url)] || 'text/html') + (url.endsWith('.wasm')?'':'; charset=utf-8'));
    return res.end(assets.get(url));
  }
  const match = /^\/(icon|game)\/([XY])$/.exec(url);
  if (!match) return fail(404);
  const game = games.get(match[2]);
  res.setHeader('Content-Type','application/octet-stream');
  if (match[1] === 'icon') return res.end(game.icon);
  const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  if (!range) return fail(416);
  const start = Number(range[1]), end = Number(range[2]);
  if (end < start || end >= game.size || end-start >= 8*1024*1024) return fail(416);
  res.writeHead(206, {'Content-Range':'bytes '+start+'-'+end+'/'+game.size, 'Content-Length':end-start+1});
  pipeline(fs.createReadStream(game.file,{start,end}),res,()=>{});
});
function openBrowser() {
  execFile('rundll32.exe',['url.dll,FileProtocolHandler',origin]);
}
server.on('error', async error => {
  if (error.code === 'EADDRINUSE' && process.argv.includes('--open')) {
    try {
      const result = await fetch(origin+'/health',{redirect:'error',signal:AbortSignal.timeout(1500)});
      if (await result.text() === 'local-xy-3ds') return openBrowser();
    } catch {}
  }
  console.error(error.message);
  process.exitCode = 1;
});
server.listen(port,'127.0.0.1',()=>{
  console.log('Open '+origin+' in Chrome or Edge. Keep this window open while playing.');
  if(process.argv.includes('--open')) openBrowser();
});
module.exports = server;
