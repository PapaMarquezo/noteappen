// Keeps the whole app on the device. A new upload gets a new name here, is fetched in the background,
// and takes over when you press «Oppdater», or the next time the app has been closed and opened again.
const NAME='noteappen-__VERSION__',FILES=__FILES__;
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(NAME).then(cache=>cache.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))));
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
