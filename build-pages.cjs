const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const output=path.join(__dirname,'dist');
const files=require('./assets.cjs')(true);
files.delete('/');
const version=createHash('sha256');
const names=[];
const engines={};
const upstream='https://raw.githubusercontent.com/Shubin123/azahar_web/935a6bc003ad8fa9487261ad20acb0203c816db4/web/';
for (const [route,contents] of files) {
  if (!/^\/[a-z0-9_.-]+\.(js|css|wasm|svg|html)$/.test(route)) throw Error('Unexpected asset '+route);
  names.push(route.slice(1));
  version.update(route).update(contents);
  // Obtain native binaries directly from their publisher on first use.
  // The site deploys only the launcher, scripts and checksums.
  if(route.endsWith('.wasm')) {
    engines[route.slice(1)]={
      url:upstream+route.slice(1),
      integrity:'sha256-'+createHash('sha256').update(contents).digest('base64')
    };
    files.delete(route);
  }
}
const worker=fs.readFileSync(path.join(__dirname,'pages-worker.js'),'utf8');
const id=version.update(worker).digest('hex').slice(0,16);
files.set('/coi-serviceworker.js',`const BUILD_ID="${id}", ASSETS=${JSON.stringify(names)}, ENGINES=${JSON.stringify(engines)};\n`+worker);
files.set('/.nojekyll','');
fs.mkdirSync(output,{recursive:true});
// Refuse stray files instead of uploading or deleting unrelated data.
for(const item of fs.readdirSync(output,{withFileTypes:true})) {
  if(!item.isFile() || !files.has('/'+item.name)) throw Error('Unexpected build output: '+item.name);
}
for(const [route,contents] of files) fs.writeFileSync(path.join(output,route.slice(1)),contents);
console.log('Pages build',id,files.size,'public assets');
