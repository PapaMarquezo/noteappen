// Only in the test version: the first time, a few old and free tunes are laid in, with a chord chart and two setlists,
// so that everything in the app can be tried. What is deleted afterwards stays deleted.
(async()=>{
  const DONE='noteapp-demo';
  try{if(localStorage.getItem(DONE))return;}catch(e){return;}
  // not before what is already on the device has been read
  while(!db||!listed)await new Promise(go=>setTimeout(go,200));
  const get=async name=>{const r=await fetch('demo/'+name);if(!r.ok)throw new Error(name+': '+r.status);return r;};
  try{
    const demo=await(await get('demo.json')).json(),has=title=>songs.find(s=>s.title===title);
    const tell=()=>{busy('Henter eksempellåtene …');};
    for(const{file,title}of demo.songs){
      if(has(title))continue;
      tell();await addFile(new File([await(await get(file)).blob()],file));
    }
    for(const file of demo.charts){
      const chart=await(await get(file)).json();
      if(has(chart.title))continue;
      tell();
      const rec=await chartRecord(chart,{});
      await save(rec);songs=[...songs.filter(s=>s.id!==rec.id),rec];keepCharts(rec);
    }
    for(const[n,{name,songs:held}]of demo.setlists.entries()){
      if(setlists.some(s=>s.name===name))continue;
      const items=held.flatMap(([title,key])=>{
        const rec=has(title);
        return rec?[{...ownItem(rec),mode:rec.chart?'chords':'notes',key}]:[];
      });
      await saveSet({id:'eksempel-'+(n+1),kind:'setlist',name,items});
    }
    localStorage.setItem(DONE,'1');
    busy('');list();if(!view.song&&!browsing())guide();
  }catch(e){console.error(e);busy('Eksempellåtene kunne ikke hentes. Last siden på nytt.');}
})();
