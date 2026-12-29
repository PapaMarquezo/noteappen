// The test version (test/): no shared library, and nothing in common with the live app on the same device.
window.NOTEAPP_FIREBASE=null;
if(window.NOTEAPP_TEST){
  // what is kept on the device gets names of its own
  for(const name of['getItem','setItem','removeItem']){
    const real=Storage.prototype[name];
    Storage.prototype[name]=function(key,...more){return real.call(this,this===window.localStorage?'test:'+key:key,...more);};
  }
  const open=IDBFactory.prototype.open;
  IDBFactory.prototype.open=function(name,...more){return open.call(this,'test-'+name,...more);};
}else{
  // The live app's worker also answers for this address, with its own page. Nothing of that page is run: the test
  // version's own worker takes over, and the page is loaded again.
  window.stop();
  document.body.textContent='Henter testversjonen …';
  navigator.serviceWorker.register('./sw.js').then(registration=>{
    const worker=registration.installing||registration.waiting||registration.active;
    const go=()=>{if(worker.state==='activated')location.reload();};
    worker.addEventListener('statechange',go);go();
  }).catch(e=>{console.error(e);document.body.textContent='Testversjonen kunne ikke hentes. Last siden på nytt.';});
}
