const get = id => document.getElementById(id);
const ui = window.AzaharUI;
const bar = get('bar');
bar.innerHTML = `<strong><i></i>Azahar <span>3DS</span></strong><span id="session">Local library</span>`;
const library = document.createElement('section');
library.id = 'library';
library.innerHTML = `<h1>Choose a game</h1><nav>
  ${['X','Y'].map(id=>`<button data-game="${id}"><canvas width="48" height="48"></canvas><span>Pokémon ${id}</span><b aria-hidden="true">↗</b></button>`).join('')}
</nav>`;
bar.after(library);
window.XYFiles?.prepare(library);
const panel = get('widget-grid');
const widget = name => panel.querySelector('[data-widget="'+name+'"]');
const statusCard = widget('rom');
library.append(statusCard);
let current, saves, cartridge, noticeTimer;
const toast = document.createElement('div');
toast.id='toast';
toast.setAttribute('role','status');
toast.hidden=true;
document.body.append(toast);
function notify(text,error=false) {
  (document.fullscreenElement || document.body).append(toast);
  toast.textContent=text;
  toast.className=error?'warning':'';
  toast.hidden=false;
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>toast.hidden=true,error?6500:2600);
}
function download(blob,name) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
const tabs=document.createElement('nav');
tabs.id='tabs';
tabs.setAttribute('aria-label','Emulator settings');
panel.prepend(tabs);
const groups = new Map([
  ['Play',['play','quick','rom']],
  ['Saves',['files','states']],
  ['Controls',['mapping','controls']],
  ['Display',['performance','renderer','fullscreen']],
  ['Audio',['audio']]
]);
const slotOptions=Array.from({length:10},(_,i)=>`<option value="${i+1}">Slot ${i+1}</option>`).join('');
function card(id,title,html) {
  const el=document.createElement('section');
  el.className='card';
  el.dataset.widget=id;
  el.innerHTML=`<h2>${title}</h2>${html}`;
  panel.append(el);
  return el;
}
const playPanel=card('play','Session',`
  <div id="transport" class="button-row"></div>
  <div class="speed-pick"><span>Speed</span>${[1,2,3,4].map(n=>`<button class="btn" data-speed="${n}">${n}×</button>`).join('')}</div>
  <div class="keys"><span><kbd data-hint="KeyA"></kbd> Confirm</span><span><kbd data-hint="KeyS"></kbd> Back</span><span><kbd data-hint="fast"></kbd> Hold for 2×</span></div>
  <div class="button-row">
    <button class="btn" id="screenshot">Screenshot <kbd data-hint="shot"></kbd></button>
    <button class="btn" id="restart">Restart game</button>
  </div>
  <label class="switch"><input id="auto-pause" type="checkbox">Pause when the tab is hidden</label>`);
card('quick','Quick saves',`
  <div class="button-row">
    <select aria-label="Quick slot" id="quick-slot" class="renderer-select">${slotOptions}</select>
    <button class="btn btn-success" id="quick-save" disabled>Save <kbd data-hint="save"></kbd></button>
    <button class="btn" id="quick-load" disabled>Load <kbd data-hint="load"></kbd></button>
  </div>
  <div class="caption"><span id="slot-info">Opening storage…</span><button class="link" id="manage">Manage saves →</button></div>
  <label class="switch">Automatic snapshots <select id="auto-time" class="renderer-select">
    <option value="0">Off</option><option value="1">Every minute</option><option value="5">Every 5 min</option><option value="10">Every 10 min</option><option value="15">Every 15 min</option>
  </select></label>`);
card('files','In-game save',`
  <p>Save from the game menu first. Use this file to continue on another device.</p>
  <div class="button-row">
    <button class="btn" id="main-export" disabled>Download .sav</button>
    <button class="btn" id="snapshot-export" disabled>Download current snapshot</button>
    <button class="btn" id="backup-export" hidden>Download backup</button>
  </div><small id="sync-note">Waiting for game data…</small>
  <input type="file" id="save-file" hidden>
  <button class="btn" id="browse-save" disabled>Import or drop a save here<small>main or .sav restarts the game · .cst goes to the selected slot</small></button>
  <small id="file-feedback" role="status"></small>`);
card('states','Snapshots',`
  <p>Resume at the exact frame. Use trusted .cst files from this build.</p>
  <div class="button-row"><select id="slot" aria-label="Snapshot slot" class="renderer-select">${slotOptions}</select>
  <button class="btn btn-success" id="store-slot" disabled>Save snapshot</button></div>
  <div id="slots"></div>
  <small>Previous keeps the last overwritten slot. Before load keeps your position before the most recent load.</small>`);
card('mapping','Key bindings',`
    <p>Select a key, then press its replacement. Duplicate bindings swap. Press Esc to cancel. The right column maps controller buttons.</p>
  <div class="button-row"><button class="btn" id="wasd">WASD movement</button><button class="btn" id="reset-keys">Reset bindings</button></div>
  <div id="key-rows"></div>`);
card('performance','Performance',`
  <label class="switch"><input type="checkbox" id="adaptive">Adaptive CPU timing</label>
  <small>Reduces the emulated CPU clock during slow scenes. Leave off for original timing.</small>
  <label class="switch"><input type="checkbox" id="show-fps">Show frame rate and speed</label>
  <label class="switch"><input type="checkbox" id="smooth">Smooth enlarged pixels</label>`);
for(const [name,title] of Object.entries({controls:'Touch controls',fullscreen:'Fullscreen layout',audio:'Audio',log:'Emulator log'})) {
  widget(name).querySelector('h2').textContent=title;
}
get('btn-keymap').hidden=true;
const transport=get('transport');
for(const [id,label] of [['btn-run','Resume'],['btn-stop','Pause'],['btn-step','Step'],['btn-fullscreen','Fullscreen']]) {
  get(id).textContent=label;
  transport.append(get(id));
}
get('fast-forward').closest('.speed-control').hidden=true;
const logs=document.createElement('details');
logs.innerHTML='<summary>Diagnostics</summary>';
logs.append(widget('log'));
playPanel.append(logs);
function showTab(label) {
  const items=groups.get(label);
  for(const b of tabs.children) b.setAttribute('aria-pressed',b.textContent===label);
  for(const c of panel.querySelectorAll(':scope > .card')) {
    c.hidden=!items.includes(c.dataset.widget);
    c.style.order=items.indexOf(c.dataset.widget);
  }
}
for(const label of groups.keys()) {
  const b=document.createElement('button');
  b.textContent=label;
  b.onclick=()=>{
    showTab(label);
    if(panel.getBoundingClientRect().top<0) panel.scrollIntoView({block:'start'});
  };
  tabs.append(b);
}
showTab('Play');
get('manage').onclick=()=>showTab('Saves');
document.title = 'Pokémon X & Y · Azahar';

// SMDH large icon, in tiled RGB565 order.
async function icon(button,buffer) {
  const data = new DataView(buffer || await (await fetch('/icon/'+button.dataset.game)).arrayBuffer());
  const ctx = button.querySelector('canvas').getContext('2d');
  const image = ctx.createImageData(48,48);
  for(let i=0;i<48*48;i++) {
    const p = data.getUint16(i*2,true);
    const tile = i >> 6;
    const x = (tile%6)*8 + (i&1) + ((i>>1)&2) + ((i>>2)&4);
    const y = (tile/6|0)*8 + ((i>>1)&1) + ((i>>2)&2) + ((i>>3)&4);
    image.data.set([(p>>11)*255/31, ((p>>5)&63)*255/63, (p&31)*255/31, 255], (y*48+x)*4);
  }
  ctx.putImageData(image,0,0);
}
const buttons = library.querySelectorAll('[data-game]');
async function restart(destination) {
  if (saves?.isBusy()) return notify('Wait for the current save operation.',true);
  if (!confirm('Restart this session? Unsaved progress will be lost.')) return;
  try { await cartridge?.sync(); } catch (e) {return notify(e.message,true);}
  location.assign(destination);
}
async function play(id,selection) {
  if (!['X','Y'].includes(id) || current === id) return;
  const url = new URL(location.href);
  url.searchParams.set('play',id);
  if (current) return restart(url);
  if (window.XYFiles && !selection) return;
  history.replaceState(null,'',url);
  current = id;
  document.body.classList.add('playing');
  bar.querySelector('strong').after(library.querySelector('nav'));
  panel.prepend(statusCard);
  get('session').textContent = 'Opening '+id+'…';
  document.title = 'Pokémon '+id+' · Azahar';
  for (const b of buttons) b.disabled = b.dataset.game === id;
  try {
    await ui.initializeEmulator();
    cartridge=await openCartridge(id,ui.getModule().FS);
    const game = selection || {localUrl:location.origin+'/game/'+id,size:2**31,length:2**31};
    if (!await ui.loadRomBytes(game,'Pokémon '+id+'.3ds',true,id)) {
      get('session').textContent = 'Launch failed';
      return;
    }
    get('session').textContent = 'Pokémon '+id;
    saves=await attachSaves(id,cartridge);
    for(const name of ['quick-save','browse-save','main-export','snapshot-export','store-slot']) get(name).disabled=false;
  } catch (e) {
    ui.setStatus(e.message,'error');
    notify(e.message,true);
    get('session').textContent = ui.isPlaying()?'Storage error':'Launch failed';
  }
}
if (!window.XYFiles) for(const button of buttons) {
  icon(button).catch(console.error);
  button.onclick = () => play(button.dataset.game);
}
get('restart').onclick=()=>restart(location.href);
function setting(id,initial,apply) {
  const box=get(id);
  box.checked=(localStorage.getItem('xy.'+id)??String(initial))==='true';
  box.onchange=()=>{
    localStorage.setItem('xy.'+id,String(box.checked));
    apply(box.checked);
  };
  apply(box.checked);
}
const adaptive=get('adaptive');
adaptive.checked=ui.getCpuClock().enabled;
adaptive.disabled=new URLSearchParams(location.search).has('cpuClock');
adaptive.onchange=()=>{
  const value=adaptive.checked?'1':'0';
  localStorage.setItem('xy.adaptive',value);
  const url=new URL(location.href);
  url.searchParams.set('adaptiveClock',value);
  history.replaceState(null,'',url);
  ui.setAdaptive(adaptive.checked);
};
setting('show-fps',true,on=>get('fps').hidden=!on);
setting('smooth',false,on=>get('canvas').style.imageRendering=on?'auto':'pixelated');
setting('auto-pause',true,()=>{});
let wasPlaying=false;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden) {
    wasPlaying=get('auto-pause').checked && ui.isPlaying() && !saves?.isBusy();
    if(wasPlaying) ui.stopRunning('Paused in background','');
  } else if(wasPlaying) {
    wasPlaying=false;
    ui.startRunning();
  }
});
const speed=get('fast-forward');
const speeds=document.querySelectorAll('[data-speed]');
function indicateSpeed(n) {
  for(const b of speeds) b.setAttribute('aria-pressed',+b.dataset.speed===n);
}
for(const b of speeds) b.onclick=()=>{
  speed.value=b.dataset.speed;
  speed.dispatchEvent(new Event('input'));
  indicateSpeed(+speed.value);
};
indicateSpeed(+speed.value);
function screenshot() {
  if (!ui.isPlaying()) return notify('Resume play before taking a screenshot.',true);
  if (window.onGameFrame) return;
  // WebGL discards the drawing buffer after presentation. Copy on the next
  // populated frame instead of forcing preserveDrawingBuffer every frame.
  const copy=document.createElement('canvas');
  const context=copy.getContext('2d',{willReadFrequently:true});
  let tries=0;
  window.onGameFrame=canvas=>{
    copy.width=canvas.width;
    copy.height=canvas.height;
    context.drawImage(canvas,0,0);
    if (++tries<10 && !context.getImageData(0,0,copy.width,copy.height).data.some(v=>v)) return;
    window.onGameFrame=null;
    copy.toBlob(blob=>{
      if (!blob) return notify('Screenshot failed.',true);
      download(blob,`Pokemon-${current}-${Date.now()}.png`);
      notify('Screenshot captured');
    });
  };
}
get('screenshot').onclick=screenshot;
bindControls({
  save:()=>saves?.quickSave(),
  load:()=>saves?.quickLoad(),
  pause:()=>{if(!saves?.isBusy()) get(ui.isRunning()?'btn-stop':'btn-run').click();},
  step:()=>get('btn-step').click(),
  shot:screenshot,
  mute:()=>get('btn-sound').click(),
  fps:()=>get('show-fps').click(),
  fast:on=>{
    const n=on?Math.max(2,+speed.value):+speed.value;
    ui.getModule()?._azahar_set_fast_forward(n);
    indicateSpeed(n);
  }
});
const requested = new URLSearchParams(location.search).get('play');
function startup(){
  if (window.XYFiles) window.XYFiles.start({library,buttons,play,icon,requested,notify});
  else play(requested);
}
if (ui.isInitialized()) startup();
else window.addEventListener('azahar-initialized',startup,{once:true});
