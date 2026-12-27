// Keeps the whole app on the device. A new upload gets a new name here and is fetched in the background.
// The page then switches to it (local.js): at once if nothing has been touched yet, else when you press «Oppdater».
const NAME='noteappen-__VERSION__',FILES=__FILES__;
self.addEventListener('install',e=>{
  e.waitUntil((async()=>{
    await (await caches.open(NAME)).addAll(FILES.map(f=>new Request(f,{cache:'reload'})));
    // The first release had no way to switch, so a refresh showed it for ever. Take over from that one by itself.
    for(const key of await caches.keys()){
      if(!key.startsWith('noteappen-')||key===NAME)continue;
      const page=await (await caches.open(key)).match('./local.js');
      if(page&&!(await page.text()).includes("postMessage('update')"))await self.skipWaiting();
    }
  })());
});
self.addEventListener('message',e=>{if(e.data==='update')self.skipWaiting();});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith('noteappen-')&&key!==NAME)await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url);
  if(e.request.method!=='GET'||url.origin!==location.origin)return;
  e.respondWith((async()=>{
    const cache=await caches.open(NAME);
    const hit=await cache.match(e.request,{ignoreSearch:true})
      ??(e.request.mode==='navigate'?await cache.match('./index.html'):undefined);
    return hit??fetch(e.request);
  })());
});
