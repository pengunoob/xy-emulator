// The builder embeds only public application filenames. No File, game, or
// browser save ever enters this cache. Limit scope to this Pages project.
const root = new URL(self.registration.scope);
const prefix = 'xy-emulator:'+root.pathname+':';
const version = prefix + BUILD_ID;
const urls = new Set(ASSETS.map(file=>new URL(file,root).href));
// Preserve the already chosen File across one import-triggered reload. A File
// is a structured-cloned reference, never a 2 GiB copy in Cache Storage.
const restarts=new Map();
self.addEventListener('message',event=>{
  const {action,token,file}=event.data||{};
  const port=event.ports[0];
  if(!port || !event.source?.url.startsWith(root.href) || typeof token!=='string') return;
  if(action==='hold' && file instanceof File) {
    restarts.set(token,file);
    setTimeout(()=>restarts.delete(token),60000);
    port.postMessage(true);
  } else if(action==='resume') {
    port.postMessage(restarts.get(token)||null);
    restarts.delete(token);
  }
});
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  const local=ASSETS.filter(name=>!ENGINES[name]);
  await cache.addAll(local.map(name=>new Request(new URL(name,root),{cache:'reload'})));
  await Promise.all(Object.entries(ENGINES).map(async([name,engine])=>{
    const response=await fetch(engine.url,{integrity:engine.integrity,credentials:'omit',referrerPolicy:'no-referrer'});
    if(!response.ok) throw Error('Failed to fetch '+name);
    await cache.put(new URL(name,root).href,new Response(response.body,{headers:{'Content-Type':'application/wasm'}}));
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()) {
    if(name.startsWith(prefix) && name!==version) await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET' || url.origin!==root.origin || !url.pathname.startsWith(root.pathname)) return;
  url.search='';
  url.hash='';
  if(url.pathname===root.pathname) url.pathname+='index.html';
  if(!urls.has(url.href)) return;
  event.respondWith((async()=>{
    const cache=await caches.open(version);
    const response=await cache.match(url.href) || await fetch(event.request);
    const headers=new Headers(response.headers);
    headers.set('Cross-Origin-Opener-Policy','same-origin');
    headers.set('Cross-Origin-Embedder-Policy','require-corp');
    headers.set('Cross-Origin-Resource-Policy','same-origin');
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
  })());
});
