function bindControls(actions) {
  const shortcuts = [
    ['save','Quick save','F2'],['load','Quick load','F4'],['pause','Pause or resume','KeyU'],
    ['fast','Fast-forward (hold)','Space'],['step','Step while paused','Period'],
    ['shot','Screenshot','F8'],['mute','Toggle audio','KeyV'],['fps','Toggle FPS','F7']
  ].map(([code,control,key])=>({code,control,key,group:'Shortcuts',shortcut:true}));
  const entries = [...shortcuts,...AzaharInput.KEYMAP.filter(e=>e.code)];
  const defaults = Object.fromEntries(entries.map(e=>[e.code,e.shortcut?e.key:e.code]));
  const padDefaults = Object.fromEntries(entries.filter(e=>e.pad?.button!==undefined).map(e=>[e.code,e.pad.button]));
  const padLabels = ['South','East','West','North','LB','RB','LT','RT','Back','Start','L3','R3','D-pad ↑','D-pad ↓','D-pad ←','D-pad →','Guide'];
  const keyName = code => ({ArrowDown:'↓',ArrowUp:'↑',ArrowLeft:'←',ArrowRight:'→',Period:'.',Comma:',',Slash:'/',Minus:'-',Equal:'='}[code]||code.replace(/^(Key|Digit)/,''));
  function stored(name,base) {
    try {
      const values=JSON.parse(localStorage.getItem(name));
      const saved=Object.values(values);
      if (new Set(saved).size===Object.keys(base).length && Object.keys(base).every(k=>typeof values[k]===typeof base[k])) return values;
    } catch {}
    return {...base};
  }
  let mapping = stored('xy.keys',defaults);
  let buttons = stored('xy.pad',padDefaults);
  const held = new Map();
  let editing,boosting=false;
  const panel = get('key-rows');
  function release() {
    held.clear();
    AzaharInput.setSourceCodes('keyboard',[]);
    if (boosting) actions.fast(false);
    boosting=false;
  }
  function draw() {
    panel.replaceChildren();
    let group;
    for(const entry of entries) {
      if (entry.group!==group) {
        group=entry.group;
        const heading = document.createElement('h3');
        heading.textContent = group;
        panel.append(heading);
      }
      const row = document.createElement('div');
      row.className='binding';
      const label=document.createElement('span');
      label.textContent=entry.control;
      const key=document.createElement('button');
      key.className='btn bind-key';
      key.dataset.code=entry.code;
      key.setAttribute('aria-label',group+' '+entry.control+' key');
      key.textContent=keyName(mapping[entry.code]);
      key.onclick=()=>{
        release();
        cancelEdit();
        editing=key;
        key.classList.add('listening');
        key.textContent='Press key…';
        key.focus();
      };
      row.append(label,key);
      if(entry.code in padDefaults) {
        entry.pad.button=buttons[entry.code];
        const select=document.createElement('select');
        select.className='renderer-select';
        select.setAttribute('aria-label',group+' '+entry.control+' controller');
        padLabels.forEach((name,i)=>select.add(new Option(name,i)));
        select.value=buttons[entry.code];
        select.onchange=()=>{
          swap(buttons,entry.code,+select.value);
          persist();
        };
        row.append(select);
      } else if (entry.padLabel) {
        const hint = document.createElement('small');
        hint.textContent=entry.pad?.halfTilt ? 'Partial tilt' : entry.padLabel.replace(' stick','');
        row.append(hint);
      }
      panel.append(row);
    }
    for(const hint of document.querySelectorAll('[data-hint]')) hint.textContent=keyName(mapping[hint.dataset.hint]);
  }
  function cancelEdit() {
    if (!editing) return;
    editing.classList.remove('listening');
    editing.textContent=keyName(mapping[editing.dataset.code]);
    editing=null;
  }
  function swap(map,action,key) {
    const other=Object.keys(map).find(k=>map[k]===key);
    if (other) map[other]=map[action];
    map[action]=key;
    if (other && other!==action) notify('Swapped with '+entries.find(e=>e.code===other).control);
  }
  function persist() {
    cancelEdit();
    release();
    localStorage.setItem('xy.keys',JSON.stringify(mapping));
    localStorage.setItem('xy.pad',JSON.stringify(buttons));
    draw();
  }
  get('reset-keys').onclick=()=>{
    if(!confirm('Restore the default keyboard and controller bindings?')) return;
    mapping={...defaults};
    buttons={...padDefaults};
    persist();
  };
  get('wasd').onclick=()=>{
    for (const [index,dir] of ['Up','Left','Down','Right'].entries()) swap(mapping,'Arrow'+dir,'Key'+'WASD'[index]);
    persist();
    notify('WASD movement enabled. Check the new face buttons.');
  };
  window.addEventListener('pointerdown',e=>{if (e.target!==editing) cancelEdit();},true);
  window.addEventListener('blur',()=>{release();cancelEdit();});
  // Use the same input multiplexer as touch and gamepads. Only intercept real
  // keyboard events, leaving the translated events for the native SDL layer.
  function onKey(e) {
    if (!e.isTrusted || !current) return;
    const down=e.type==='keydown';
    const consume=()=>{e.stopImmediatePropagation();e.preventDefault();};
    if (!down && held.has(e.code)) {
      consume();
      const entry = held.get(e.code);
      held.delete(e.code);
      if (entry.code==='fast') {actions.fast(false);boosting=false;}
      send();
      return;
    }
    if (editing && down) {
      consume();
      if (e.code==='Escape') return cancelEdit();
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !/^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|F([1-9]|10)|Space|Enter|Backspace|Shift(Left|Right)|Numpad\w+|Comma|Period|Slash|BracketLeft|BracketRight|Semicolon|Quote|Backslash|Minus|Equal)$/.test(e.code)) {
        notify('Choose a letter, number, arrow or function key. Esc cancels.',true);
        return;
      }
      swap(mapping,editing.dataset.code,e.code);
      persist();
      return;
    }
    if(e.ctrlKey||e.altKey||e.metaKey||e.code==='Tab'||e.code==='Escape') return;
    if (e.target.matches?.('select,input,textarea,[contenteditable=true]') ||
        (['Space','Enter'].includes(e.code) && e.target.matches?.('button:focus-visible,summary:focus-visible'))) {
      e.stopImmediatePropagation();
      return;
    }
    const binding=entries.find(a=>mapping[a.code]===e.code);
    if (!binding && !(e.code in defaults)) return;
    consume();
    if (!binding || !down || e.repeat || held.has(e.code)) return;
    held.set(e.code,binding);
    if(binding.shortcut) {
      boosting ||= binding.code==='fast';
      actions[binding.code](true);
    } else send();
  }
  function send() {
    AzaharInput.setSourceCodes('keyboard',[...held.values()].filter(a=>!a.shortcut).map(a=>a.code));
  }
  window.addEventListener('keydown',onKey,true);
  window.addEventListener('keyup',onKey,true);
  draw();
}
