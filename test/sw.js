// Keeps the whole app on the device. A new upload gets a new name here and is fetched in the background.
// The page then switches to it (local.js): at once if nothing has been touched yet, else when you press «Oppdater».
const NAME='notetest-7b62de05b7',FILES=["./", "./GPL-3.0.txt", "./LISENSER.txt", "./cloud.js", "./config.js", "./demo.js", "./demo/amazing-grace.mscz", "./demo/bjelleklang.mscz", "./demo/blink.mscz", "./demo/blues.json", "./demo/demo.json", "./demo/fader-jakob.mscz", "./demo/lisa.mscz", "./demo/ode.mscz", "./demo/saints.mscz", "./demo/stille-natt.mscz", "./engine/data.js", "./engine/mscore.js", "./engine/pdfnotes.js", "./engine/webmscore.lib.mem.wasm", "./engine/webmscore.lib.wasm", "./engine/worker.js", "./fonts.css", "./fonts/atkinson-hyperlegible-extra-400-normal.woff2", "./fonts/atkinson-hyperlegible-extra-700-normal.woff2", "./fonts/atkinson-hyperlegible-latin-400-normal.woff2", "./fonts/atkinson-hyperlegible-latin-700-normal.woff2", "./fonts/atkinson-hyperlegible-latin-ext-400-normal.woff2", "./fonts/atkinson-hyperlegible-latin-ext-700-normal.woff2", "./fonts/edwin-400.woff2", "./fonts/edwin-400i.woff2", "./fonts/edwin-700.woff2", "./fonts/fortegn.ttf", "./fonts/jazzskrift.woff", "./fonts/null-400.woff2", "./fonts/null-700.woff2", "./fonts/trekant.woff", "./icons/180.png", "./icons/192.png", "./icons/512.png", "./index.html", "./local.js", "./lyd/bass-28.mp3", "./lyd/bass-31.mp3", "./lyd/bass-34.mp3", "./lyd/bass-37.mp3", "./lyd/bass-40.mp3", "./lyd/bass-43.mp3", "./lyd/bass-46.mp3", "./lyd/bass-49.mp3", "./lyd/bass-52.mp3", "./lyd/bass-55.mp3", "./lyd/bass-58.mp3", "./lyd/bass-61.mp3", "./lyd/melodi-55.mp3", "./lyd/melodi-58.mp3", "./lyd/melodi-61.mp3", "./lyd/melodi-64.mp3", "./lyd/melodi-67.mp3", "./lyd/melodi-70.mp3", "./lyd/melodi-73.mp3", "./lyd/melodi-76.mp3", "./lyd/melodi-79.mp3", "./lyd/melodi-82.mp3", "./lyd/melodi-85.mp3", "./lyd/melodi-88.mp3", "./lyd/melodi-91.mp3", "./lyd/piano-36.mp3", "./lyd/piano-39.mp3", "./lyd/piano-42.mp3", "./lyd/piano-45.mp3", "./lyd/piano-48.mp3", "./lyd/piano-51.mp3", "./lyd/piano-54.mp3", "./lyd/piano-57.mp3", "./lyd/piano-60.mp3", "./lyd/piano-63.mp3", "./lyd/piano-66.mp3", "./lyd/piano-69.mp3", "./lyd/piano-72.mp3", "./lyd/piano-75.mp3", "./lyd/piano-78.mp3", "./lyd/piano-81.mp3", "./lyd/piano-84.mp3", "./lyd/tromme-bass.mp3", "./lyd/tromme-crash.mp3", "./lyd/tromme-fot.mp3", "./lyd/tromme-hihat.mp3", "./lyd/tromme-kant.mp3", "./lyd/tromme-ride.mp3", "./lyd/tromme-skarp.mp3", "./manifest.webmanifest", "./skjema.js", "./spill.js", "./styles.js", "./vendor/firebase.js", "./vendor/jszip/3.10.1/jszip.min.js", "./vendor/pdf-lib/1.17.1/pdf-lib.min.js", "./vendor/pdf.js/3.11.174/pdf.min.js", "./vendor/pdf.js/3.11.174/pdf.worker.min.js"];
let forced=false;
self.addEventListener('install',e=>{
  e.waitUntil((async()=>{
    // 'no-cache' asks the server about every file, and does not fetch again what has just been fetched and is unchanged
    await (await caches.open(NAME)).addAll(FILES.map(f=>new Request(f,{cache:'no-cache'})));
    // Earlier releases could be left with a «Oppdater» that did nothing. Take over from those by itself,
    // and load their open pages again.
    for(const key of await caches.keys()){
      if(!key.startsWith('notetest-')||key===NAME)continue;
      const page=await (await caches.open(key)).match('./local.js');
      if(page&&!(await page.text()).includes('oppdater:2'))forced=true;
    }
    if(forced)await self.skipWaiting();
  })());
});
self.addEventListener('message',e=>{if(e.data==='update')self.skipWaiting();});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith('notetest-')&&key!==NAME)await caches.delete(key);
    await self.clients.claim();
    // not awaited: the page cannot be loaded before this worker is done taking over
    if(forced)for(const page of await self.clients.matchAll({type:'window'}))page.navigate(page.url).catch(()=>{});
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
