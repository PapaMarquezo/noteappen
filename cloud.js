// The shared library. The songs are kept in Firebase: everyone with the link reads them, only the owner changes them.
// Without settings in config.js nothing here is used, and the songs stay on the device.
'use strict';
(()=>{
  const config=window.NOTEAPP_FIREBASE;
  if(!config)return;
  const fb=window.firebaseKit;
  const stored=(key,value)=>{
    try{if(value===undefined)return localStorage.getItem(key);localStorage.setItem(key,value);}catch(e){}
    return null;
  };
  const CODE=/^[a-z0-9]{16,40}$/;
  const codeIn=text=>{const t=String(text).trim();return t.match(/[#&]k=([a-z0-9]{16,40})(?![a-z0-9])/)?.[1]??(CODE.test(t)?t:null);};
  const newCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(20)),n=>'abcdefghjkmnpqrstuvwxyz23456789'[n%31]).join('');

  const app=fb.initializeApp(config);
  const store=fb.initializeFirestore(app,{localCache:fb.persistentLocalCache({tabManager:fb.persistentMultipleTabManager()})});
  const auth=fb.getAuth(app);

  let code=null,haveCode;
  const coded=new Promise(ok=>haveCode=ok);
  window.NOTEAPP_VIEWER=true;
  window.NOTEAPP_LOADING=true;

  /* ---------- what the page is told ---------- */
  const tell=text=>{
    window.LOCAL=text;
    const where=document.getElementById('where');
    if(where)where.textContent=text;
  };
  const about=()=>tell(window.NOTEAPP_VIEWER
    ?'Låtene hentes fra det felles biblioteket og virker også uten nett. Ser du ingen låter, kan koden være feil (se Innstillinger).'
    :'Du er logget inn. Det du legger inn her, ser alle som har lenken.');
  window.LOCAL='Henter låtene …';

  /* ---------- the database, as the page knows it ---------- */
  const inNorwegian=e=>{
    if(e?.code==='permission-denied')return new Error('Denne brukeren har ikke lov til å endre biblioteket.');
    if(e?.code==='resource-exhausted')return new Error('Dagens gratiskvote er brukt opp, prøv igjen i morgen.');
    return e;
  };
  // without a network a change is kept on the device and sent later: the page is not held back for it
  const sent=job=>{
    const answer=job.catch(e=>{console.error(e);throw inNorwegian(e);});
    answer.catch(()=>{});
    if(navigator.onLine===false)return Promise.resolve();
    return Promise.race([answer,new Promise(ok=>setTimeout(ok,8000))]);
  };
  const place=path=>fb.doc(store,'bibliotek',code,'songs',path.slice(path.indexOf('/')+1));
  const db={
    doc:path=>({
      // one text field: the database does not take lists inside lists
      async set(data){await coded;return sent(fb.setDoc(place(path),{json:JSON.stringify(data)}));},
      async delete(){await coded;return sent(fb.deleteDoc(place(path)));}
    }),
    collection:()=>({onSnapshot(next,failed){
      let stop=()=>{},told=false;
      coded.then(()=>{
        stop=fb.onSnapshot(fb.collection(store,'bibliotek',code,'songs'),{includeMetadataChanges:true},snap=>{
          // nothing on the device and no answer yet is not the same as an empty library
          if(snap.empty&&snap.metadata.fromCache)return;
          if(told&&!snap.docChanges().length)return;
          told=true;window.NOTEAPP_LOADING=false;
          const docs=[];
          for(const d of snap.docs){
            let data;try{data=JSON.parse(d.data().json);}catch(e){console.error(d.id,e);continue;}
            docs.push({id:d.id,data:()=>structuredClone(data)});
          }
          next({docs});
          about();
        },failed);
      });
      return()=>stop();
    }})
  };
  const before=window.claude.use;
  window.claude={use:async name=>name==='db'?db:before(name)};

  /* ---------- small windows ---------- */
  const make=(tag,props={},...children)=>{const e=Object.assign(document.createElement(tag),props);e.append(...children);return e;};
  let sheet=null;
  const close=()=>{sheet?.remove();sheet=null;};
  function open(title,...children){
    close();
    sheet=make('div',{className:'filesheet cloudsheet'},make('div',{},make('b',{textContent:title}),...children));
    sheet.setAttribute('role','dialog');sheet.setAttribute('aria-label',title);
    document.body.append(sheet);
  }
  const field=(label,props)=>{const input=make('input',{autocomplete:'off',autocapitalize:'off',spellcheck:false,...props});input.setAttribute('autocorrect','off');return[make('label',{},label,input),input];};
  const say=()=>{const p=make('p',{className:'note'});p.setAttribute('role','status');return p;};

  function askCode(canClose){
    const[box,input]=field('Lim inn lenken eller koden du har fått',{type:'text',id:'cloud-code'}),msg=say();
    const form=make('form',{},box,msg,make('div',{},make('button',{className:'main',textContent:'Åpne'}),
      make('button',{type:'button',textContent:'Jeg eier biblioteket',onclick:()=>askLogin(true)}),
      ...canClose?[make('button',{type:'button',textContent:'Lukk',onclick:close})]:[]));
    form.onsubmit=e=>{
      e.preventDefault();
      const found=codeIn(input.value);
      if(!found){msg.textContent='Det ser ikke ut som en lenke eller kode herfra.';return;}
      stored('noteapp-kode',found);
      history.replaceState(null,'',location.pathname);
      location.reload();
    };
    open('Noteappen',form);
  }

  const WHY={'auth/invalid-credential':'Feil e-post eller passord.','auth/wrong-password':'Feil e-post eller passord.','auth/user-not-found':'Feil e-post eller passord.',
    'auth/invalid-email':'E-postadressen er ikke skrevet riktig.','auth/network-request-failed':'Får ikke kontakt. Sjekk nettet.',
    'auth/too-many-requests':'For mange forsøk. Vent litt.','auth/operation-not-allowed':'Innlogging med e-post og passord er ikke slått på i Firebase.'};
  function askLogin(back){
    const[mail,email]=field('E-post',{type:'email',id:'cloud-mail',autocomplete:'username',required:true});
    const[pass,password]=field('Passord',{type:'password',id:'cloud-pass',autocomplete:'current-password',required:true});
    const msg=say(),go=make('button',{className:'main',textContent:'Logg inn'});
    const form=make('form',{},mail,pass,msg,make('div',{},go,make('button',{type:'button',textContent:'Avbryt',onclick:()=>back&&!code?askCode():close()})));
    form.onsubmit=async e=>{
      e.preventDefault();go.disabled=true;msg.textContent='Logger inn …';
      try{await fb.signInWithEmailAndPassword(auth,email.value.trim(),password.value);location.reload();}
      catch(err){console.error(err);go.disabled=false;msg.textContent=WHY[err.code]??'Innloggingen virket ikke ('+(err.code??err.message)+').';}
    };
    open('Logg inn som eier',form);
  }

  /* ---------- the choices under «Innstillinger» ---------- */
  const link=()=>location.origin+location.pathname+'#k='+code;
  function share(){
    const address=link(),[box,input]=field('Alle som har denne lenken, kan se låtene. Del den bare med dem du spiller med.',{type:'text',value:address,readOnly:true,id:'cloud-link'}),msg=say();
    const copy=async()=>{try{await navigator.clipboard.writeText(address);msg.textContent='Kopiert.';}catch(e){input.select();msg.textContent='Merk lenken og kopier den.';}};
    open('Lenke til biblioteket',box,msg,make('div',{},
      ...navigator.share?[make('button',{className:'main',textContent:'Del …',onclick:()=>navigator.share({url:address}).catch(()=>{})})]:[],
      make('button',{textContent:'Kopier',onclick:copy}),make('button',{textContent:'Lukk',onclick:close})));
  }
  function settings(user){
    const box=document.getElementById('settings');
    if(!box)return;
    const row=make('div',{className:'cloudrow'});
    const button=(text,act)=>row.append(make('button',{type:'button',textContent:text,onclick:act}));
    if(!window.NOTEAPP_VIEWER)button('Del lenken til biblioteket',share);
    if(user)button('Logg ut',async()=>{await fb.signOut(auth);location.reload();});
    else{button('Logg inn som eier',()=>askLogin());button('Bytt kode',()=>askCode(true));}
    box.append(row);
    if(user)box.append(make('p',{className:'note',textContent:'Innlogget som '+user.email}));
  }

  /* ---------- who is this, and which library? ---------- */
  const fromLink=codeIn(location.hash);
  if(fromLink)stored('noteapp-kode',fromLink);
  addEventListener('hashchange',()=>{if(codeIn(location.hash))location.reload();});

  // the owner's code is made the first time, and is the same on all the owner's devices
  async function ownerCode(user){
    const known=stored('noteapp-eier:'+user.uid);
    if(known&&CODE.test(known))return known;
    const ref=fb.doc(store,'eier','bibliotek'),snap=await fb.getDocFromServer(ref);
    let found=snap.exists()?snap.data().kode:null;
    if(!CODE.test(found??'')){found=newCode();await fb.setDoc(ref,{kode:found});}
    stored('noteapp-eier:'+user.uid,found);
    return found;
  }
  const loaded=new Promise(ok=>document.readyState==='loading'?addEventListener('DOMContentLoaded',ok):ok());
  const stop=fb.onAuthStateChanged(auth,async user=>{
    stop();
    await loaded;
    let owner=null,trouble='';
    if(user){
      try{owner=await ownerCode(user);}
      catch(e){
        console.error(e);
        trouble=e.code==='permission-denied'
          ?'Denne brukeren er ikke eier av biblioteket. I reglene i Firebase skal det stå: '+user.uid
          :'Får ikke kontakt med biblioteket. Sjekk nettet og åpne siden på nytt.';
      }
    }
    code=owner??stored('noteapp-kode');
    if(owner)stored('noteapp-kode',owner);
    window.NOTEAPP_VIEWER=!owner;
    dispatchEvent(new Event('noteapp-role'));
    settings(user);
    if(trouble){
      const msg=document.getElementById('msg');
      if(msg){msg.textContent=trouble;msg.hidden=false;}
    }
    if(code&&CODE.test(code))haveCode();
    else{window.NOTEAPP_LOADING=false;tell('Skriv inn koden du har fått, så kommer låtene.');dispatchEvent(new Event('noteapp-role'));if(!user)askCode();}
  });
})();
