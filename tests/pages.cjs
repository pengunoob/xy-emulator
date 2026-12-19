const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve('dist');
const base='/xy-emulator/';
const types={'.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.html':'text/html'};
const server=require('node:http').createServer((req,res)=>{
  const url=req.url.split('?')[0];
  const name=url.slice(base.length)||'index.html';
  // Exercise the worker and verify its normal integrity checks in offline CI
  // without depending on the availability of GitHub's raw-file CDN.
  if(process.env.TEST_LOCAL_ENGINE==='1' && url.startsWith(base)) {
    if(name==='azahar.wasm'||name==='azahar_webgl2.wasm') {
      res.setHeader('Content-Type','application/wasm');
      fs.createReadStream(path.resolve('vendor/azahar_web/web',name)).pipe(res);
      return;
    }
    if(name==='coi-serviceworker.js') {
      res.setHeader('Content-Type','text/javascript');
      return res.end(fs.readFileSync(path.join(root,name),'utf8').replaceAll('fetch(engine.url,','fetch(name,'));
    }
  }
  if(!url.startsWith(base)||!fs.readdirSync(root).includes(name)){
    res.writeHead(404);res.end();return;
  }
  res.setHeader('Content-Type',types[path.extname(name)]||'text/plain');
  fs.createReadStream(path.join(root,name)).pipe(res);
});
const origin='http://127.0.0.1:18766';
const file=id=>path.resolve('games','Pokemon '+id+' (USA) (En,Ja,Fr,De,Es,It,Ko).3ds');
async function run(){
  fs.mkdirSync('.test',{recursive:true});
  const browser=await chromium.launch({channel:process.env.TEST_BROWSER||'chrome'});
  const page=await browser.newPage({viewport:{width:1350,height:870}});
  const faults=[];
  page.on('pageerror',e=>faults.push(e.message));
  page.on('dialog',dialog=>dialog.accept());
  page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,260));});
  page.on('request',req=>{
    const url=req.url();
    if (url.startsWith('http') && (req.method()!=='GET'||!url.startsWith(origin+base)||/\.3ds|\/game\/|\/icon\//i.test(url))) faults.push(url);
  });
  const wait=()=>page.waitForFunction(()=>crossOriginIsolated&&window.AzaharUI?.isInitialized()&&!document.querySelector('[data-game=X]').disabled,null,{timeout:90000});
  const choose=async(id,game=id)=>{
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.click('[data-game='+id+']')]);
    await picker.setFiles(file(game));
  };
  const ready=()=>page.waitForFunction(()=>AzaharUI.stateReady() && document.querySelector('#status').innerText.includes('Visible game'),null,{timeout:45000});
  try {
    await page.goto(origin+base);
    await wait();
    await page.screenshot({path:'.test/web-home.png'});
    await choose('X','Y');
    await page.waitForFunction(()=>document.querySelector('#file-message').textContent.includes('Pokémon Y'));
    await choose('X');
    await ready();
    await page.keyboard.press('F2');
    await page.locator('#toast',{hasText:'Saved to slot'}).waitFor();
    console.log('X boot, mismatched image rejection and snapshot OK');
    await page.context().setOffline(true);
    await page.goto(origin+base+'?play=X');
    await wait();
    await choose('X');
    await ready();
    await page.keyboard.press('F4');
    await page.locator('#toast',{hasText:'Loaded Slot 1'}).waitFor();
    console.log('Offline reload and restore OK');
    await page.getByRole('button',{name:'Saves',exact:true}).click();
    const blank=Buffer.from(await page.evaluate(()=>cartridge.snapshot().main));
    await page.setInputFiles('#save-file',{name:'empty.sav',mimeType:'application/octet-stream',buffer:blank});
    await page.locator('#file-feedback',{hasText:'no completed in-game save'}).waitFor();
    assert.ok(await page.evaluate(()=>AzaharUI.isPlaying()));
    console.log('Unfinished in-game save refused without restart');
    const fixture=path.resolve('.test/progress.sav');
    if(fs.existsSync(fixture)) {
      const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.click('#browse-save')]);
      await Promise.all([page.waitForEvent('load'),picker.setFiles(fixture)]);
      await ready();
      assert.equal(await page.evaluate(()=>AzaharUI.getProgramId()),'0004000000055D00');
      const restored=Buffer.from(await page.evaluate(()=>cartridge.snapshot().main));
      assert.ok(restored.equals(fs.readFileSync(fixture)),'The reloaded save differs from the imported file');
      await page.screenshot({path:'.test/pages-restored.png'});
      console.log('Offline raw import rebooted X without a second picker and preserved the file');
    }
    await page.goto(origin+base);
    await wait();
    await choose('Y');
    await ready();
    assert.equal(await page.evaluate(()=>AzaharUI.getProgramId()),'0004000000055E00');
    await page.screenshot({path:'.test/web-y.png'});
    assert.deepEqual(faults,[]);
    console.log('Y boot offline OK, only local static assets requested');
  } catch(e) {
    console.error(faults,await page.locator('body').innerText({timeout:1500}).catch(()=>''));
    throw e;
  } finally {await browser.close();}
}
server.listen(18766,'127.0.0.1',()=>run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close()));
