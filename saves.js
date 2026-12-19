// X/Y create a full-size main with the correct edition at the language screen.
// The save block table is populated only after a real in-game save.
function completedSave(main) {
  return main?.byteLength===0x65600 &&
    new DataView(main.buffer,main.byteOffset,main.byteLength).getUint32(main.byteLength-0x1f0,true)===0x42454546;
}
function validateMain(main,id) {
  if(main.length!==0x65600 || main[0x14004] !== (id==='X'?24:25)) {
    throw Error(`Choose a 415,232-byte Pokémon ${id} main save. Check the game edition and unpack any archive first.`);
  }
  if(!completedSave(main)) throw Error('This file has no completed in-game save. Return to the original session and save from the game menu, or import a .cst snapshot. Your current save is unchanged.');
}

// The game writes a raw main file to MEMFS. Only switch the active IndexedDB
// copy and its backup together. A stale tab must never undo a newer import.
async function openCartridge(id, fs) {
  const zero = '0'.repeat(32);
  const title = id === 'X' ? '00055d00' : '00055e00';
  const dir = `/home/web_user/.local/share/azahar-emu/sdmc/Nintendo 3DS/${zero}/${zero}/title/00040000/${title}/data/00000001`;
  const db = await new Promise((resolve,reject)=>{
    const req = indexedDB.open('local-3ds-saves',1);
    req.onupgradeneeded = () => req.result.createObjectStore('games');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const same = (a,b) => a === b || (a && b && a.length === b.length && a.every((v,i)=>b[i]===v));
  function read(key) {
    return new Promise((resolve,reject)=>{
      const req = db.transaction('games').objectStore('games').get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  let previous = await read(id), replacing = false, pending, stamp;
  if (completedSave(previous?.main)) {
    fs.mkdirTree(dir);
    fs.writeFile(dir+'.metadata', previous.metadata);
    fs.writeFile(dir+'/main', previous.main);
    get('sync-note').textContent = 'In-game data restored';
  }
  function commit(record, imported) {
    return new Promise((resolve,reject)=>{
      const tx = db.transaction('games','readwrite');
      const store = tx.objectStore('games');
      const check = store.get(id);
      let conflict = false;
      check.onsuccess = () => {
        if (!same(check.result?.main,previous?.main)) {
          conflict = true;
          tx.abort();
          return;
        }
        if (completedSave(previous?.main)) {
          store.put(previous,id+'-backup');
          if (imported) store.put(previous,id+'-before-import');
        }
        store.put(record,id);
      };
      tx.oncomplete = () => {
        previous = record;
        get('sync-note').textContent = 'Synced at '+new Date().toLocaleTimeString();
        resolve();
      };
      tx.onabort = () => reject(Error(conflict ? 'Another tab changed this save. Download your progress before reloading.' : 'Save storage failed. Check browser storage space.'));
    });
  }
  function snapshot() {
    let main, metadata;
    try {
      main = fs.readFile(dir+'/main');
      metadata = fs.readFile(dir+'.metadata');
    } catch { throw Error('Wait for the game to finish starting.'); }
    if (main.length !== 0x65600 || !metadata.length) throw Error('Wait for a complete in-game save.');
    return {main,metadata,savedAt:Date.now()};
  }
  function sync() {
    if (pending || replacing) return pending;
    let time;
    try { time = fs.stat(dir+'/main').mtime.getTime(); } catch { return; }
    if (time === stamp) return;
    let record;
    try { record = snapshot(); } catch { return; }
    if (!completedSave(record.main)) {
      get('sync-note').textContent='No in-game save yet. Use the game’s Save menu or download a snapshot.';
      return;
    }
    if (same(previous?.main,record.main)) { stamp = time; return; }
    pending = commit(record,false).then(()=>{ stamp=time; }).finally(()=>{pending=null;});
    pending.catch(error=>{ get('sync-note').textContent = error.message; });
    return pending;
  }
  const interval = setInterval(sync,1500);
  window.addEventListener('pagehide',sync);
  async function replace(main) {
    validateMain(main,id);
    // The file picker becomes available before the 3DS has mounted its archive.
    // Keep running until the title creates its metadata on a first boot.
    const until=Date.now()+20000;
    for (;;) {
      try { snapshot(); break; }
      catch (e) {
        if (!ui.isRunning() || Date.now()>=until) throw e;
        get('file-feedback').textContent='Waiting for the game to open its save data…';
        await new Promise(resolve=>setTimeout(resolve,250));
      }
    }
    get('file-feedback').textContent='';
    if (!confirm(`Import Pokémon ${id} and restart? Any existing completed save will be backed up. Unsaved play will be lost.`)) return;
    const running = ui.isRunning();
    ui.stopRunning();
    try {
      await pending;
      await sync();
      const record = snapshot();
      replacing = true;
      await commit({...record,main},true);
      clearInterval(interval);
      get('file-feedback').textContent='Save imported. Restarting the game…';
      if(window.XYFiles) await window.XYFiles.beforeRestart(id);
      location.reload();
    } catch (error) {
      replacing = false;
      if (running) ui.startRunning();
      throw error;
    }
  }
  async function backup() {
    for(const key of [id+'-before-import',id+'-backup']) {
      const record=await read(key);
      if(completedSave(record?.main)) return record;
    }
  }
  return {replace,snapshot,sync,backup};
}

// Check the complete frame boundary before handing a local CST to the native
// loader. A partial download can have a valid CST title ID and still be unusable.
function checkState(bytes,programId) {
  const header = ui.inspectCst(bytes);
  if (header.programId !== programId) throw Error('This state belongs to a different game. Open the matching edition.');
  const data = new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const bad = () => { throw Error('Incomplete or unsupported Azahar state. Choose a .cst from this emulator.'); };
  if (bytes.length < 270 || data.getUint32(256,true)!==0xfd2fb528) bad();
  const flags = bytes[260], single = !!(flags&32);
  let cursor = 261 + (single?0:1) + [0,1,2,4][flags&3] + [single?1:0,2,4,8][flags>>6];
  let last;
  do {
    if (cursor+3 > bytes.length) bad();
    const block = data.getUint16(cursor,true) + bytes[cursor+2]*65536;
    const type = (block>>1)&3;
    last = block&1;
    if (type===3) bad();
    cursor += 3 + (type===1?1:block>>3);
  } while(!last);
  if (cursor + (flags&4?4:0) !== bytes.length) bad();
}

async function attachSaves(id,cartridge) {
  const store = await AzaharSaveStateStore.open();
  const programId = ui.getProgramId();
  const prefix = 'Pokemon-'+id;
  const select = get('slot');
  const list = get('slots');
  const key = slot => programId+':'+slot;
  const slotName = slot => ({0:'Auto',11:'Previous',12:'Before load'}[slot] || 'Slot '+slot);
  const selected = () => Number(select.value);
  const pref = 'xy.slot.'+id;
  select.value = localStorage.getItem(pref) || '1';
  if (!selected()) select.value = '1';
  let busy = false;
  let last = Date.now();
  const automatic = get('auto-time');
  automatic.value = localStorage.getItem('xy.auto') || '0';
  automatic.onchange = () => {
    localStorage.setItem('xy.auto',automatic.value);
    last = Date.now();
  };
  async function exclusive(fn) {
    if (busy) return notify('Wait for the current save operation to finish.',true);
    busy = true;
    try { await fn(); }
    catch (error) {
      notify(error.message,true);
      get('file-feedback').textContent=error.message;
    }
    finally { busy = false; }
  }
  const formatTime = time => new Date(time).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  async function refresh() {
    const records = (await store.list()).filter(r=>r.programId===programId);
    list.replaceChildren();
    for(const record of records) {
      const row = document.createElement('div');
      row.className = 'slot-row';
      row.dataset.slot = record.slot;
      const status = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = slotName(record.slot);
      const meta = document.createElement('small');
      meta.textContent = `${formatTime(record.savedAt)} · ${(record.size/1048576).toFixed(1)} MB`;
      status.append(name,meta);
      row.append(status);
      for(const label of ['Load','Download','Delete']) {
        const button = document.createElement('button');
        button.className='btn';
        button.textContent=label;
        button.setAttribute('aria-label',label+' '+name.textContent);
        button.onclick = () => exclusive(async()=>{
          if (label==='Load') await load(record.slot);
          else if (label==='Download') download(record.data,`${prefix}-${name.textContent.replace(' ','-')}.cst`);
          else if (confirm(`Delete ${name.textContent} for Pokémon ${id}?`)) {
            await store.delete(record.key);
            await refresh();
          }
        });
        row.append(button);
      }
      list.append(row);
    }
    if (!records.length) list.textContent = 'No snapshots yet for Pokémon '+id+'.';
    const active = records.find(r=>r.slot===selected());
    get('slot-info').textContent = active ? `Saved ${formatTime(active.savedAt)}` : 'Empty slot';
    get('quick-load').disabled = !active;
    get('quick-slot').value = select.value;
  }
  for(const picker of [select,get('quick-slot')]) picker.onchange = ()=>{
    select.value = picker.value;
    localStorage.setItem(pref,select.value);
    refresh().catch(e=>notify(e.message,true));
  };
  async function write(slot,bytes) {
    checkState(bytes,programId);
    const record = {key:key(slot),programId,slot,romName:'Pokémon '+id+'.3ds',savedAt:Date.now(),
      size:bytes.byteLength,data:new Blob([bytes],{type:'application/octet-stream'})};
    const old = await store.get(record.key);
    if (old && slot>=1 && slot<=10) await store.put({...old,slot:11,key:key(11)});
    await store.put(record);
  }
  function ready() {
    if (!ui.stateReady()) throw Error('Wait until the game is ready to save or load.');
  }
  async function save(slot) {
    ready();
    if (slot) notify('Saving…');
    const {bytes} = await ui.captureState();
    await write(slot,bytes);
    await refresh();
    last=Date.now();
    notify(slot ? 'Saved to slot '+slot : 'Automatic snapshot saved');
    if (slot) void store.requestPersistence().catch(()=>{});
  }
  async function load(slot) {
    ready();
    const record = await store.get(key(slot));
    if (!record) throw Error('No snapshot in this slot yet.');
    const bytes = new Uint8Array(await record.data.arrayBuffer());
    checkState(bytes,programId);
    notify('Backing up your position…');
    const currentState = await ui.captureState();
    if (currentState.bytes.slice(12,32).some((v,i)=>v!==bytes[12+i])) throw Error('This snapshot uses a different emulator build. Import its in-game save instead.');
    await write(12,currentState.bytes);
    await refresh();
    await ui.restoreState(bytes);
    last=Date.now();
    notify('Loaded '+slotName(slot));
  }
  async function importFile(file) {
    if (!file) return;
    get('file-feedback').textContent='';
    if (!file.size || file.size>128*1024*1024) throw Error('Choose a main save or .cst file up to 128 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (/\.cst$/i.test(file.name) || bytes.slice(0,4).join() === '67,83,84,27') {
      checkState(bytes,programId);
      const slot = selected();
      const existing = await store.get(key(slot));
      if (existing && !confirm('Replace slot '+slot+'? The old snapshot will move to Previous.')) return;
      ready();
      const live = await ui.captureState();
      if (live.bytes.slice(12,32).some((v,i)=>v!==bytes[12+i])) throw Error('This snapshot uses a different emulator build. Import its in-game save instead.');
      await write(slot,bytes);
      await refresh();
      notify(`Imported slot ${slot}. Choose Load to resume.`);
    } else await cartridge.replace(bytes);
  }
  const picker = get('save-file');
  get('browse-save').onclick = () => picker.click();
  picker.onchange = () => {
    const file = picker.files[0];
    picker.value='';
    exclusive(()=>importFile(file));
  };
  window.addEventListener('dragover',e=>{
    if(e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      showTab('Saves');
      get('browse-save').classList.add('over');
    }
  });
  window.addEventListener('dragleave',()=>get('browse-save').classList.remove('over'));
  window.addEventListener('drop',e=>{
    e.preventDefault();
    get('browse-save').classList.remove('over');
    exclusive(()=>importFile(e.dataTransfer.files[0]));
  });
  get('main-export').onclick = () => exclusive(async()=>{
    const {main}=cartridge.snapshot();
    if (!completedSave(main)) throw Error('The game has not written a save yet. Use the in-game Save menu, or choose Download current snapshot to keep this exact position.');
    validateMain(main,id);
    download(new Blob([main]),prefix+'.sav');
    get('file-feedback').textContent='';
  });
  get('snapshot-export').onclick = () => exclusive(async()=>{
    ready();
    const {bytes}=await ui.captureState();
    checkState(bytes,programId);
    download(new Blob([bytes]),prefix+'-current.cst');
    get('file-feedback').textContent='Snapshot downloaded. Import it into a slot, then choose Load.';
  });
  const backup = await cartridge.backup();
  if (backup) {
    get('backup-export').hidden=false;
    get('backup-export').onclick=()=>download(new Blob([backup.main]),prefix+'-before-import.sav');
  }
  const quickSave = () => exclusive(()=>save(selected()));
  const quickLoad = () => exclusive(()=>load(selected()));
  get('quick-save').onclick = get('store-slot').onclick = quickSave;
  get('quick-load').onclick = quickLoad;
  await refresh();
  setInterval(()=>{
    const minutes=Number(automatic.value);
    if (minutes && Date.now()-last>=minutes*60000 && !busy && !document.hidden && ui.isPlaying() && ui.stateReady()) {
      last=Date.now();
      exclusive(()=>save(0));
    }
  },3000);
  return {quickSave,quickLoad,isBusy:()=>busy};
}
