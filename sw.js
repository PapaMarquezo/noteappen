// Keeps the whole app on the device. A new upload gets a new name here, is fetched in the background,
// and takes over when you press «Oppdater», or the next time the app has been closed and opened again.
const NAME='noteappen-6368f51cd7',FILES=["./", "./GPL-3.0.txt", "./LISENSER.txt", "./cloud.js", "./config.js", "./engine/data.js", "./engine/mscore.js", "./engine/pdfnotes.js", "./engine/webmscore.lib.mem.wasm", "./engine/webmscore.lib.wasm", "./engine/worker.js", "./fonts.css", "./fonts/atkinson-hyperlegible-extra-400-normal.woff2", "./fonts/atkinson-hyperlegible-extra-700-normal.woff2", "./fonts/atkinson-hyperlegible-latin-400-normal.woff2", "./fonts/atkinson-hyperlegible-latin-700-normal.woff2", "./fonts/atkinson-hyperlegible-latin-ext-400-normal.woff2", "./fonts/atkinson-hyperlegible-latin-ext-700-normal.woff2", "./icons/180.png", "./icons/192.png", "./icons/512.png", "./index.html", "./local.js", "./manifest.webmanifest", "./styles.js", "./vendor/firebase.js", "./vendor/jszip/3.10.1/jszip.min.js", "./vendor/pdf-lib/1.17.1/pdf-lib.min.js", "./vendor/pdf.js/3.11.174/pdf.min.js", "./vendor/pdf.js/3.11.174/pdf.worker.min.js"];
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
