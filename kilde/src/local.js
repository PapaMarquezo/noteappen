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
  const TYPES={pdf:'application/pdf',json:'application/json',mid:'audio/midi'};
  const button=(text,act,main)=>{const b=document.createElement('button');b.textContent=text;if(main)b.className='main';b.onclick=act;return b;};
  const downloads={save:({filename,data})=>new Promise((done,no)=>{
    const file=new File([data],filename,{type:TYPES[filename.split('.').pop()]??'application/octet-stream'});
    const sheet=document.createElement('div'),name=document.createElement('b'),row=document.createElement('div');
    sheet.className='filesheet';sheet.setAttribute('role','dialog');sheet.setAttribute('aria-label','Fila er klar');
    name.textContent=filename;
    const close=()=>{sheet.remove();};
    const save=()=>{
      const url=URL.createObjectURL(file),link=document.createElement('a');
      link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      close();done({status:'saved'});
    };
    // the share sheet opens only straight from a touch, so the finished file gets its own button
    if(navigator.canShare?.({files:[file]})){
      row.append(button('Del …',async()=>{
        try{await navigator.share({files:[file]});close();done({status:'saved'});}
        catch(e){if(e.name!=='AbortError'){console.error(e);save();}}
      },true),button('Last ned',save));
    }else row.append(button('Last ned',save,true));
    row.append(button('Lukk',()=>{close();no(Object.assign(new Error('avbrutt'),{code:'declined'}));}));
    const card=document.createElement('div');card.append(name,row);sheet.append(card);document.body.append(sheet);
  })};

  window.claude={use:async name=>{
    if(name==='downloads')return downloads;
    if(name==='db'){try{await load();offlineNews('songs',true);return db;}catch(e){console.error(e);offlineNews('songs',false);return null;}}
    return null;
  }};

  /* ---------- kept when the browser clears up, and ready without a network ---------- */
  navigator.storage?.persist?.().catch(()=>{});
  window.LOCAL='Låtene lagres på denne enheten. Ta en sikkerhetskopi av og til.';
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
      take(true,()=>{go.disabled=false;go.textContent='Oppdater';text.textContent='Får ikke oppdatert uten nett. Prøv igjen senere.';});
    },true);
    bar.append(text,go);
    document.getElementById('lib').prepend(bar);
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
    addEventListener('load',()=>{
      navigator.serviceWorker.register('./sw.js').then(registration=>{watch(registration);return navigator.serviceWorker.ready;})
        .then(settle,e=>{console.error(e);offlineNews('app',false);});
    });
  }else offlineNews('app',false);
})();
