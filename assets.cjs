const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const web = path.join(root, 'vendor', 'azahar_web', 'web');
const read = file => fs.readFileSync(path.join(web, file), 'utf8');

module.exports = function buildAssets(pages = false) {
  // Reuse the pinned upstream console and its controls, without loading network features.
  let html = read('index.html')
    .replace(/<header>[\s\S]*?<div class="main-layout">/, '<header id="bar"></header><div class="main-layout">')
    .replace(/<!-- ── Shared Game Library[\s\S]*?<script>/, '<script>')
    .replace(/<script src="azahar_(?:ai_\w+|library|shared_link|netplay|split_seat|lobbies|layout)\.js"><\/script>/g,'')
    .replace(/<script>\s*document.getElementById\('btn-browse-library'\)[\s\S]*?<\/script>/,'')
    .replace('</head>', '<link rel="stylesheet" href="./local.css"></head>')
    .replace('</body>', '<script src="./saves.js"></script><script src="./bindings.js"></script><script src="./local.js"></script></body>');
  if (pages) {
    html = html
      .replace('<head>', `<head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'">
    <meta name="referrer" content="no-referrer">`)
      .replace('<script src="./local.js">','<script src="./pages.js"></script><script src="./local.js">')
      .replace('Azahar Web — Nintendo 3DS Emulator','XY Emulator · Azahar Web');
  }
  // Feed the existing block cache a range source. A whole image is 2 GiB.
  const ui = read('azahar_ui.js')
    .replace('void initializeSaveStateStorage();','/* Local save panel owns state operations. */')
    .replace('updateBootStatus(now);', 'window.onGameFrame?.(canvas); updateBootStatus(now);')
    .replace('        captureState,', `        captureState,
          inspectCst,
          setAdaptive(on) {
              cpuClock.enabled = on;
              cpuClock.pending = null;
              cpuClock.slowSamples = cpuClock.fastSamples = 0;
              if (!on && initialized) setCpuClock(100);
          },`)
    .replace('async function initializeLanSaveSync() {','async function initializeLanSaveSync() { return;')
    .replace('Emulator ready. Choose a ROM to load and run.', 'Ready to play. Saves stay in this browser profile.')
    .replace('romData instanceof Blob && window.AzaharRomFS','(romData.localUrl || romData instanceof Blob) && window.AzaharRomFS')
    .replace("cpuClockQuery.get('adaptiveClock') !== '0'", "(cpuClockQuery.get('adaptiveClock') ?? localStorage.getItem('xy.adaptive')) === '1'");
  const romfs = pages ? read('azahar_romfs.js') : read('azahar_romfs.js').replace("if (mode === 'staged') {", `
    if (blob.localUrl) {
      readAt = (start, end) => {
        const req = new XMLHttpRequest();
        req.open('GET', blob.localUrl, false);
        req.responseType = 'arraybuffer';
        req.setRequestHeader('Range', 'bytes=' + start + '-' + (end-1));
        req.send();
        if (req.status !== 206 || req.response.byteLength !== end-start) throw Error('Local game read failed');
        bytes.set(new Uint8Array(req.response));
        return end-start;
      };
    } else if (mode === 'staged') {`);
  const assets = new Map([['/',html],['/index.html',html],['/azahar_ui.js',ui],['/azahar_romfs.js',romfs]]);
  if(pages) assets.set('/pages.js',fs.readFileSync(path.join(root,'pages.js')));
  for (const name of ['local.js','local.css','bindings.js','saves.js']) assets.set('/'+name, fs.readFileSync(path.join(root,name)));
  for (const name of ['app-icon.svg','azahar.js','azahar.wasm','azahar_webgl2.js','azahar_webgl2.wasm',
      ...Array.from(html.matchAll(/<script src="(azahar_\w+\.js)"/g), m => m[1])]) {
    if (!assets.has('/'+name)) assets.set('/'+name,fs.readFileSync(path.join(web,name)));
  }
  return assets;
};
