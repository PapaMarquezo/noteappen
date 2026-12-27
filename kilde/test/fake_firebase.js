// A stand-in for the Firebase library, for the tests: one "server" kept in localStorage, so that it lasts over a
// reload. It only does what the app asks of it. window.FAKE_NO(what, path) may refuse a write.
(()=>{
  const read=()=>JSON.parse(localStorage.getItem('fake-server')||'{}'),write=d=>localStorage.setItem('fake-server',JSON.stringify(d));
  const listeners=new Set(),meta={fromCache:false,hasPendingWrites:false};
  const ref=isList=>(_,...parts)=>({path:parts.join('/'),isList});
  const snapshot=r=>{
    const all=read();
    if(!r.isList){const v=all[r.path];return{exists:()=>!!v,data:()=>v&&structuredClone(v),metadata:meta};}
    const docs=Object.entries(all).filter(([k])=>k.startsWith(r.path+'/')&&!k.slice(r.path.length+1).includes('/'))
      .map(([k,v])=>({id:k.slice(r.path.length+1),data:()=>structuredClone(v)}));
    return{docs,empty:!docs.length,docChanges:()=>[1],metadata:meta};
  };
  const tell=()=>{for(const l of listeners)setTimeout(()=>listeners.has(l)&&l.next(snapshot(l.ref)),5);};
  const change=async(what,path,edit)=>{
    if(sessionStorage.getItem('fake-no')===what+' '+path.split('/')[0])throw Object.assign(new Error('nei'),{code:'unavailable'});
    const all=read();edit(all);write(all);tell();
  };
  window.firebaseKit={
    initializeApp:()=>({}),initializeFirestore:()=>({}),persistentLocalCache:()=>{indexedDB.open('firestore/fake');return{};},persistentMultipleTabManager:()=>({}),getAuth:()=>({}),
    collection:ref(true),doc:ref(false),
    setDoc:(r,v)=>change('set',r.path,all=>{all[r.path]=structuredClone(v);}),
    deleteDoc:r=>change('delete',r.path,all=>{delete all[r.path];}),
    getDocFromServer:async r=>snapshot(r),
    onSnapshot(r,a,b){
      const l={ref:r,next:typeof a==='function'?a:b};listeners.add(l);
      setTimeout(()=>listeners.has(l)&&l.next(snapshot(r)),5);
      return()=>listeners.delete(l);
    },
    signInWithEmailAndPassword:async()=>localStorage.setItem('fake-user','1'),
    signOut:async()=>localStorage.removeItem('fake-user'),
    onAuthStateChanged(_,tell){setTimeout(()=>tell(localStorage.getItem('fake-user')?{uid:'u1',email:'eier@example.com'}:null),20);return()=>{};}
  };
})();
