// Noteappen on its own: what the app is given when it runs inside Claude, done with what the browser has.
'use strict';
(()=>{
  // what is known about being ready without a network: the app's files, and the songs (cloud.js tells about its own)
  const offline=window.NOTEAPP_OFFLINE={app:null,songs:null};
  const offlineNews=window.noteappOffline=(what,ready)=>{offline[what]=ready;dispatchEvent(new Event('noteapp-offline'));};
  /* ---------- the songs, kept on this device ---------- */
  const STORE='songs',cache=new Map(),listeners=new Set();
  let opened,loaded;
  const open=()=>opened??=new Promise((ok,no)=>{
    const request=indexedDB.open('noteappen',1);
    request.onupgradeneeded=()=>request.result.createObjectStore(STORE);
    request.onsuccess=()=>ok(request.result);
    request.onerror=()=>{opened=undefined;no(request.error);};
  });
  async function run(mode,use){
    const base=await open();
    return new Promise((ok,no)=>{
      const t=base.transaction(STORE,mode),result=use(t.objectStore(STORE));
      t.oncomplete=()=>ok(result);
      t.onerror=t.onabort=()=>no(t.error);
    });
  }
  const load=()=>loaded??=(async()=>{
    await run('readonly',store=>{
      const walk=store.openCursor();
      walk.onsuccess=()=>{const at=walk.result;if(at){cache.set(at.key,at.value);at.continue();}};
    });
  })();
  const snapshot=()=>({docs:[...cache].map(([id,data])=>({id,data:()=>structuredClone(data)}))});
  const tell=()=>{for(const listener of listeners)listener(snapshot());};
  const db={
    doc(path){
      const id=path.slice(path.indexOf('/')+1);
      return{
        async set(data){await load();await run('readwrite',store=>store.put(data,id));cache.set(id,structuredClone(data));tell();},
        async delete(){await load();await run('readwrite',store=>store.delete(id));cache.delete(id);tell();}
      };
    },
    collection:()=>({onSnapshot(next,failed){
      load().then(()=>{listeners.add(next);next(snapshot());},failed);
      return()=>listeners.delete(next);
    }})
  };

  /* ---------- a finished file: share it or save it ---------- */
  const TYPES={pdf:'application/pdf',json:'application/json',mid:'audio/midi',musicxml:'application/vnd.recordare.musicxml+xml'};
  const button=(text,act,main)=>{const b=document.createElement('button');b.textContent=text;if(main)b.className='main';b.onclick=act;return b;};
  // left of the menu the button stands in, level with it; where there is no room there, under the button
  function place(card,anchor){
    const w=card.offsetWidth,h=card.offsetHeight,within=(x,most)=>Math.max(8,Math.min(most,x));
    const at=anchor?.offsetParent&&anchor.getBoundingClientRect();
    let x=(innerWidth-w)/2,y=(innerHeight-h)/2;
    if(at){
      const menu=(anchor.closest('.pop')??anchor).getBoundingClientRect();
      if(menu.left-w-8>=8){x=menu.left-w-8;y=at.top+at.height/2-h/2;}
      else{x=at.left+at.width/2-w/2;y=at.bottom+6+h>innerHeight-8?at.top-h-6:at.bottom+6;}
    }
    card.style.left=within(x,innerWidth-w-8)+'px';card.style.top=within(y,innerHeight-h-8)+'px';
  }
  const downloads={save:({filename,data,anchor,direct})=>new Promise((done,no)=>{
    const file=new File([data],filename,{type:TYPES[filename.split('.').pop()]??'application/octet-stream'});
    // two choices beside the button that made the file; a tap anywhere else takes them away
    const sheet=document.createElement('div'),card=document.createElement('div');
    sheet.className='filesheet';sheet.setAttribute('role','dialog');sheet.setAttribute('aria-label','Fila er klar: '+filename);
    const away=()=>{close();no(Object.assign(new Error('avbrutt'),{code:'declined'}));};
    const key=e=>{if(e.key==='Escape'){e.stopPropagation();away();}};
    const close=()=>{sheet.remove();removeEventListener('keydown',key,true);removeEventListener('resize',away);};
    const save=()=>{
      const url=URL.createObjectURL(file),link=document.createElement('a');
      link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      close();done({status:'saved'});
    };
    // a backup is only downloaded: there is nothing to choose
    if(direct){save();return;}
    // the share sheet opens only straight from a touch, so the finished file gets its own button. Chrome and Edge
    // (they have userAgentData) say yes to any file but pass on only some kinds: there, «Del …» would just download.
    const passedOn=!navigator.userAgentData||/\.pdf$/i.test(filename);
    if(passedOn&&navigator.canShare?.({files:[file]})){
      card.append(button('Del …',async()=>{
        try{await navigator.share({files:[file]});close();done({status:'saved'});}
        catch(e){if(e.name!=='AbortError'){console.error(e);save();}}
      },true),button('Last ned',save));
    }else card.append(button('Last ned',save,true));
    sheet.onclick=e=>{e.stopPropagation();if(e.target===sheet)away();};
    sheet.append(card);document.body.append(sheet);
    addEventListener('keydown',key,true);addEventListener('resize',away);
    place(card,anchor);
  })};

  window.claude={use:async name=>{
    if(name==='downloads')return downloads;
    if(name==='db'){try{await load();offlineNews('songs',true);return db;}catch(e){console.error(e);offlineNews('songs',false);return null;}}
    return null;
  }};

  /* ---------- kept when the browser clears up, and ready without a network ---------- */
  navigator.storage?.persist?.().catch(()=>{});
  window.LOCAL='Lagres på denne enheten. Ta sikkerhetskopi.';
  // The worker puts every file in its store at once, or none: with the page there, the whole app is there.
  const kept=async()=>{
    for(const key of await caches.keys())if(key.startsWith('noteappen-')&&await (await caches.open(key)).match('./index.html'))return true;
    return false;
  };
  const settle=async()=>offlineNews('app',await kept().catch(()=>false));
  /* ---------- a new version is ready ---------- */
  // Right after opening or refreshing there is nothing to disturb, so it is taken at once. Once you have started
  // using the app it only says so, on the start screen, and waits for «Oppdater». (oppdater:2, see sw.js)
  let asked=false,touched=false,newest;
  for(const type of['pointerdown','keydown'])addEventListener(type,()=>{touched=true;},{capture:true,once:true});
  const reload=()=>{if(asked){asked=false;location.reload();}};
  // Safari can leave the new version waiting although it was asked to take over. Then the stored app (not the songs)
  // is thrown away and fetched anew, as long as there is a net to fetch it from.
  const fetchAnew=async()=>{
    try{if(!(await fetch('./sw.js',{cache:'no-store'})).ok)return false;}catch{return false;}
    await (await navigator.serviceWorker.getRegistration())?.unregister();
    for(const key of await caches.keys())if(key.startsWith('noteappen-'))await caches.delete(key);
    location.reload();
    return true;
  };
  const take=(pressed,failed)=>{
    const worker=newest;
    asked=true;
    if(worker.state==='activated'){reload();return;}
    worker.addEventListener('statechange',()=>{if(worker.state==='activated')reload();});
    worker.postMessage('update');
    setTimeout(async()=>{
      if(!asked||!(pressed||!touched))return;
      if(!await fetchAnew()){asked=false;failed?.();}
    },4000);
  };
  const offer=worker=>{
    // the very first time there is nothing old to replace
    if(!navigator.serviceWorker.controller)return;
    newest=worker;
    if(!touched){take();return;}
    if(document.getElementById('update'))return;
    const bar=document.createElement('div'),text=document.createElement('span');
    bar.id='update';bar.className='update';bar.setAttribute('role','status');
    text.textContent='Ny versjon av appen er klar.';
    const go=button('Oppdater',()=>{
      go.disabled=true;go.textContent='Oppdaterer …';
      take(true,()=>{go.disabled=false;go.textContent='Oppdater';text.textContent='Oppdatering krever nett.';});
    },true);
    bar.append(text,go);
    document.body.append(bar);
  };
  const watch=registration=>{
    if(!registration)return; // some browsers give nothing back when the app may not be stored
    const follow=worker=>worker?.addEventListener('statechange',()=>{
      if(worker.state==='installed')offer(worker);
      if(worker.state==='redundant'&&!offline.app)settle(); // it could not store the files
    });
    if(registration.waiting)offer(registration.waiting);
    follow(registration.installing);
    registration.addEventListener('updatefound',()=>follow(registration.installing));
    // an app left open on the iPad looks for news each time you come back to it
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)registration.update().catch(()=>{});});
  };
  if('serviceWorker' in navigator){
    navigator.serviceWorker.addEventListener('controllerchange',reload);
    // The very first visit: the songs and the engine are fetched before all the app's files are stored, and the
    // store then takes what is already fetched. Later the files are on the device, and news is looked for at once.
    const warmed=new Promise(ok=>{addEventListener('noteapp-warm',ok,{once:true});setTimeout(ok,60000);});
    const register=()=>navigator.serviceWorker.register('./sw.js')
      .then(registration=>{watch(registration);return navigator.serviceWorker.ready;})
      .then(settle,e=>{console.error(e);offlineNews('app',false);});
    addEventListener('load',()=>(navigator.serviceWorker.controller?Promise.resolve():warmed).then(register));
  }else offlineNews('app',false);
})();
