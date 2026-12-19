// Static deployment only. Keep game data in local files and pass File objects
// straight to the emulator's block reader, including for 2 GiB cartridges.
window.XYFiles = (() => {
  const titles = {X:0x0004000000055d00n,Y:0x0004000000055e00n};
  const picker = document.createElement('input');
  picker.id='game-file';
  picker.type='file';
  picker.accept='.3ds,.cci';
  picker.hidden=true;
  const hasHandles=typeof window.showOpenFilePicker==='function';
  let remember,forget,note;
  let playingFile;
  const transferKey='xy.import-restart';
  function transfer(message) {
    const worker=navigator.serviceWorker?.controller;
    if(!worker) return Promise.resolve(null);
    return new Promise(resolve=>{
      const {port1,port2}=new MessageChannel();
      const done=value=>{clearTimeout(timer);port1.close();resolve(value);};
      const timer=setTimeout(()=>done(null),2500);
      port1.onmessage=e=>done(e.data);
      try {worker.postMessage(message,[port2]);} catch {done(null);}
    });
  }
  async function beforeRestart(id) {
    try {
      const token=crypto.randomUUID();
      sessionStorage.setItem(transferKey,JSON.stringify({id,token}));
      if(playingFile) await transfer({action:'hold',token,file:playingFile});
    } catch { /* The import is already saved. Re-selecting the game still works. */ }
  }
  function prepare(library) {
    document.body.classList.add('static-site');
    for(const button of library.querySelectorAll('[data-game]')) {
      button.disabled=true;
      button.querySelector('canvas').hidden=true;
      const symbol=document.createElement('i');
      symbol.setAttribute('aria-hidden','true');
      symbol.textContent=button.dataset.game;
      button.prepend(symbol);
      button.querySelector('b').textContent='+';
    }
    library.querySelector('h1').insertAdjacentHTML('afterend',`
      <p class="intro">Choose an edition and open your decrypted .3ds or .cci file. You can also drop it here.</p>`);
    if(!crossOriginIsolated) {
      library.querySelector('.intro').textContent='Preparing the emulator for offline use (22 MB). This page will reload once.';
    }
    library.insertAdjacentHTML('beforeend',`
      <div class="file-options">
        <span>Game files stay on your device.</span>
        <label id="remember-label" hidden><input id="remember" type="checkbox"> Remember file access</label>
        <button id="forget" type="button" hidden>Forget files</button>
      </div>
      <p id="file-message" role="status"></p>
      <footer>Powered by <a href="https://github.com/Shubin123/azahar_web/tree/935a6bc003ad8fa9487261ad20acb0203c816db4" target="_blank" rel="noopener">Azahar Web</a>
         · <a href="https://github.com/pengunoob/xy-emulator" target="_blank" rel="noopener">Source &amp; guide</a></footer>`);
    library.append(picker);
    remember=document.getElementById('remember');
    remember.parentElement.hidden=!hasHandles;
    forget=document.getElementById('forget');
    note=document.getElementById('file-message');
    // On a host without COOP/COEP the first page reloads under our worker.
    // Keep the library visible until the WASM core and file reader are ready.
    window.addEventListener('dragover',e=>e.preventDefault());
    window.addEventListener('drop',e=>e.preventDefault());
  }
  async function inspect(file) {
    const read=async(at,size)=>{
      if (at<0 || at+size>file.size) throw Error('Incomplete game image.');
      return new DataView(await file.slice(at,at+size).arrayBuffer());
    };
    const invalid='Open an extracted Pokémon X or Y .3ds or .cci cartridge image.';
    if (!file || file.size<0x4200 || file.size>2**32) throw Error(invalid);
    const cart=await read(0,512);
    if (cart.getUint32(256)!==0x4e435344) throw Error(invalid);
    const offset=cart.getUint32(0x120,true)*512;
    const app=await read(offset,512);
    const id=Object.keys(titles).find(k=>titles[k]===app.getBigUint64(0x118,true));
    if (!id || app.getUint32(256)!==0x4e434348) throw Error(invalid);
    if (!(app.getUint8(0x18f)&4)) throw Error('This player needs a decrypted game image.');
    if(offset+app.getUint32(0x104,true)*512>file.size) throw Error('The main game partition is incomplete.');
    const base=offset+app.getUint32(0x1a0,true)*512;
    const entries=await read(base,512);
    for (let i=0;i<160;i+=16) {
      if (entries.getUint32(i)!==0x69636f6e) continue;
      const image=await read(base+512+entries.getUint32(i+8,true)+0x24c0,4608);
      return {id,image:image.buffer};
    }
    return {id};
  }
  async function files(action) {
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('xy-emulator-local-handles',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('games');
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>resolve(req.result);
    });
    try {
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('games','readwrite');
        const request=action(tx.objectStore('games'));
        tx.oncomplete=()=>resolve(request.result);
        tx.onabort=()=>reject(tx.error);
      });
    } finally {db.close();}
  }
  async function start({library,buttons,play,icon,requested,notify}) {
    const handles=new Map();
    let wanted,opening=false;
    const active=()=>document.body.classList.contains('playing');
    const warn=e=>{if(e.name!=='AbortError') note.textContent=e.message;};
    function update() {
      forget.hidden=!handles.size;
      for (const b of buttons) {
        b.disabled=opening;
        const saved=handles.has(b.dataset.game);
        b.querySelector('b').textContent=saved?'▶':'+';
        b.title=saved?'Open remembered file':'Select a local game file';
      }
    }
    async function open(file,edition,handle) {
      if(opening || active()) return;
      opening=true;
      update();
      try {
        const {id,image}=await inspect(file);
        if(edition && id!==edition) throw Error('That file is Pokémon '+id+'. Select the matching edition or drop the file here.');
        if(handle && remember.checked) {
          try {
            await files(store=>store.put(handle,id));
            handles.set(id,handle);
          } catch {notify('File access could not be remembered. You can still play.',true);}
        }
        const b=library.querySelector('[data-game="'+id+'"]');
        if(image) {
          await icon(b,image);
          b.querySelector('canvas').hidden=false;
          b.querySelector('i').hidden=true;
        }
        playingFile=file;
        await play(id,file);
      } finally {
        opening=false;
        if(!active()) update();
      }
    }
    async function remembered(id,interactive) {
      const handle=handles.get(id);
      if(!handle) return;
      const permission=await (interactive?handle.requestPermission():handle.queryPermission());
      if(permission!=='granted') throw Error('Select your game again to allow file access.');
      await open(await handle.getFile(),id,handle);
    }
    async function choose(id) {
      if(active()) return play(id);
      note.textContent='';
      wanted=id;
      if(handles.has(id)) {
        try {await remembered(id,true);} catch(e){
          handles.delete(id);
          await files(store=>store.delete(id)).catch(()=>{});
          update();
          warn(e);
        }
      } else if(remember.checked && hasHandles) {
        const [handle]=await showOpenFilePicker({types:[{description:'3DS cartridge',accept:{'application/octet-stream':['.3ds','.cci']}}]});
        await open(await handle.getFile(),id,handle);
      } else picker.click();
    }
    if(hasHandles) {
      try {
        for(const id of Object.keys(titles)) {
          const handle=await files(store=>store.get(id));
          if(handle) handles.set(id,handle);
        }
        remember.checked=handles.size>0;
      } catch {remember.parentElement.hidden=true;}
    }
    forget.onclick=async()=>{
      try {
        await files(store=>store.clear());
        handles.clear();
        remember.checked=false;
        update();
        note.textContent='File links removed. Your games and saves are unchanged.';
      } catch(e){warn(e);}
    };
    for(const b of buttons) b.onclick=()=>choose(b.dataset.game).catch(warn);
    picker.onchange=()=>{
      const [file]=picker.files;
      picker.value='';
      if(file) open(file,wanted).catch(warn);
    };
    window.addEventListener('drop',e=>{
      if(!active()) open(e.dataTransfer.files[0]).catch(warn);
    });
    update();
    if(Object.hasOwn(titles,requested)) {
      const pending=JSON.parse(sessionStorage.getItem(transferKey)||'null');
      sessionStorage.removeItem(transferKey);
      if(pending?.id===requested) {
        try {
          const file=await transfer({action:'resume',token:pending.token});
          if(file) await open(file,requested);
          else if(handles.has(requested)) await remembered(requested,false);
          if(active()) {
            notify('Imported save installed. Continue from the game title screen.');
            return;
          }
        } catch(e) {warn(e);}
        note.textContent='Save imported. Reopen the Pokémon '+requested+' .3ds game file to continue. You do not need to import the save again.';
        return;
      }
      note.textContent='Select Pokémon '+requested+' to reopen it. Your browser saves are kept separately.';
      if(handles.has(requested)) remembered(requested,false).catch(warn);
    }
  }
  return {prepare,start,beforeRestart};
})();
