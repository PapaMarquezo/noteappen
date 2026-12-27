// Playing a song: piano, bass and drums made from the chords, and the melody from the notes.
// The first half only reckons (kilde/test/test_spill.js tries it), the second half makes the sound.
(()=>{
'use strict';
const mod=(a,n)=>((a%n)+n)%n;
const pitchOf=tpc=>mod((tpc-14)*7,12); // tonal pitch class (C is 14, G is 15) to half tones above C

// the notes of a chord, in half tones above its root, told from the rest of its name
function intervals(name){
  let s=(name||'').replace(/<[^>]*>/g,'').replace(/[()\s,]/g,'').replace(/♭/g,'b').replace(/♯/g,'#');
  if(s==='5')return[0,7];
  if(/alt/.test(s))return[0,4,10,13,20];
  const minor=/^(min|mi(?!x)|-|m(?!aj|a\d))/.test(s);
  if(minor)s=s.replace(/^(min|mi|-|m)/,'');
  const half=/^(ø|0|h)/.test(s)||minor&&/^7b5/.test(s);
  const dim=!half&&!minor&&/^(dim|o(?!mit)|°)/.test(s);
  const aug=!minor&&/^(aug|\+)/.test(s);
  if(aug)s=s.replace(/^(aug|\+)/,''); // so that the 7 of «+7» is not taken for a raised step
  const major7=/(maj|Maj|MAJ|MA|\^|△|Δ)/.test(s)||/^(ma|M|t)(7|9|11|13)/.test(s)||s==='t';
  const plain=s.replace(/add\d+/g,'').replace(/6\/?9/g,'').replace(/[b#+-]\d+/g,'');
  const seventh=major7?11:dim?(/7/.test(s)?9:null):half||/7|9|11|13/.test(plain)?10:null;
  const third=/sus2/.test(s)?2:/sus|^4$/.test(s)?5:minor||dim||half?3:4;
  const fifth=dim||half||/b5|-5/.test(s)?6:aug||/#5|\+5/.test(s)?8:7;
  const out=[0,third,fifth];
  if(seventh!=null)out.push(seventh);
  if(/6/.test(s))out.push(9);
  if(/b9/.test(s))out.push(13);else if(/#9|\+9/.test(s))out.push(15);else if(/9|add2|^2$/.test(s))out.push(14);
  if(/#11|\+11/.test(s))out.push(18);else if(/11/.test(s))out.push(17);
  if(/b13/.test(s))out.push(20);else if(/13/.test(s))out.push(21);
  return[...new Set(out)].sort((a,b)=>a-b);
}
// piano: close together around middle C, so that the hand hardly moves from one chord to the next
function voicing(root,name){
  let iv=intervals(name);
  if(iv.length>4)iv=iv.filter(i=>i!==0); // the bass has the root
  if(iv.length>4)iv=iv.filter(i=>i!==7);
  const out=[...new Set(iv.map(i=>54+mod(root+i-54,12)))].sort((a,b)=>a-b);
  if(out.length<3)out.push(out[0]+12);
  return out;
}
const bassNote=pc=>33+mod(pc-33,12);

/* ---------- the order the bars are played in (songs read from a PDF, where the engine can't tell) ---------- */
const numbers=words=>{
  const out=[];
  words.replace(/(\d+)\s*\.?\s*(?:[-–]\s*(\d+))?/g,(m,a,b)=>{for(let k=Number(a);k<=Number(b||a);k++)out.push(k);return m;});
  return out.length?out:[1];
};
// what the bars of a chord sheet say about repeats and jumps
function marksOf(bars,count){
  const list=Array.from({length:count},()=>({}));
  const codas=[];
  for(const b of bars){
    const m=list[b.at];if(!m)continue;
    m.rs=!!b.rs;m.re=b.re||0;
    if(b.voltas?.length){m.endings=numbers(b.voltas[0].words);m.span=Math.max(1,b.voltas[0].span||1);}
    for(const t of b.texts??[]){
      const w=t.x.replace(/<sym>coda[^<]*<\/sym>/g,' coda ').replace(/<sym>segno[^<]*<\/sym>/g,' segno ').replace(/<[^>]*>/g,'').trim();
      const ds=/\bD\.?\s?S\b|dal\s+segno/i.test(w),dc=/\bD\.?\s?C\b|da\s+capo/i.test(w);
      if(ds||dc)m.jump={to:ds?'segno':'start',until:/coda/i.test(w)?'coda':/fine/i.test(w)?'fine':null};
      else if(/\b(to|al|da)\s+coda\b/i.test(w))m.toCoda=true;
      else if(/^fine\b/i.test(w))m.fine=true;
      else{
        if(/(^|\s)segno(\s|$)/.test(w))m.segno=true;
        if(/(^|\s)coda(\s|$)/.test(w)&&t.marker)codas.push(b.at);
      }
    }
  }
  // "To Coda" says where to leave; with two coda signs the first one does. The last sign is where the coda begins.
  const jump=list.findIndex(m=>m.jump);
  if(jump>=0&&list[jump].jump.until==='coda'){
    let leave=list.findIndex(m=>m.toCoda);
    if(leave<0&&codas.length>1){leave=codas[0];list[leave].toCoda=true;}
    const start=codas.filter(i=>i>leave).at(-1)??jump+1;
    if(list[start])list[start].coda=true;
  }
  return list;
}
function playOrder(list){
  // an ending with the numbers 1 and 2 means that its part is gone through three times
  const times=list.map(m=>m.re);
  list.forEach((m,i)=>{
    if(!m.endings)return;
    for(let k=i;k<i+m.span&&k<list.length;k++)if(times[k])times[k]=Math.max(times[k],Math.max(...m.endings)+1);
  });
  const out=[],most=Math.max(2,...times);
  let i=0,from=0,pass=1,back=null;
  for(let steps=0;i<list.length&&steps<list.length*12;steps++){
    const b=list[i];
    if(b.rs&&from!==i&&!back){from=i;pass=1;}
    if(b.endings&&!b.endings.includes(pass)){
      const next=list.findIndex((x,k)=>k>i&&x.endings?.includes(pass));
      i=next>i&&next<=i+b.span+8?next:i+b.span;continue;
    }
    out.push(i);
    if(back){
      if(back.until==='coda'&&b.toCoda){
        const to=list.findIndex(x=>x.coda);back.until=null;
        if(to>=0){i=to;continue;}
      }
      if(back.until==='fine'&&b.fine)break;
    }
    if(times[i]&&!back&&pass<times[i]){pass++;i=from;continue;}
    if(b.jump&&!back){
      back={until:b.jump.until};pass=most;
      i=b.jump.to==='segno'?Math.max(0,list.findIndex(x=>x.segno)):0;continue;
    }
    if(times[i]&&!back){from=i+1;pass=1;}
    i++;
  }
  return out;
}

/* ---------- the accompaniment ---------- */
const beatOf=sig=>sig.d===8&&sig.n>3&&sig.n%3===0?720:1920/sig.d;
const fullOf=sig=>sig.n*1920/sig.d;
const every=(from,len,step)=>{const out=[];for(let x=from;x<len;x+=step)out.push(x);return out;};

// bars[i] = {len, sig, chords: [{pos,r,n,b}], carry: {r,n,b} | null}; order: the bars as they are played;
// melody: [{t,d,p,v}] with t counted in ticks from the start of the playing order
function arrange({bars,order,melody=[],semis=0,swing=false,lead=false}){
  const events=[],placed=[];
  let t=0,chord=null,before=-2;
  const root=c=>mod(pitchOf(c.r)+semis,12),low=c=>mod(pitchOf(c.b??c.r)+semis,12);
  order.forEach((at,i)=>{
    const bar=bars[at];if(!bar)return;
    // after a jump the chord that sounds is the one written before this bar, not the one just played
    if(at!==before+1)chord=bar.carry??null;
    before=at;
    const{len,sig}=bar,beat=beatOf(sig),beats=Math.max(1,Math.round(len/beat)),pickup=!i&&len<fullOf(sig),last=i===order.length-1;
    placed.push({t,len,at,sig,beat});
    // which chord sounds where in the bar
    const changes=[{at:0,c:chord}];
    for(const c of[...bar.chords].sort((a,b)=>a.pos-b.pos)){
      let next=changes.at(-1).c;
      if(c.r!=null)next={r:c.r,n:c.n,b:c.b};
      else if(c.b!=null&&next)next={...next,b:c.b};        // a new bass note under the same chord
      else if(/^n\.?\s?c\.?$/i.test((c.n||'').trim()))next=null; // no chord
      if(c.pos===0)changes[0].c=next;else changes.push({at:c.pos,c:next});
    }
    chord=changes.at(-1).c;
    const sounding=x=>changes.findLast(c=>c.at<=x).c;
    const turns=changes.map(c=>c.at);
    const add=(part,x,d,more)=>events.push({t:t+x,d,part,...more});
    // piano and bass strike on the strong beats, and again wherever the chord changes
    const strong=last?[0]:beats>=4?every(0,len,2*beat):beats===3?[0,beat,2*beat]:every(0,len,beat);
    const lows=last?[0]:beats===3?[0]:strong;
    if(!pickup){
      const strikes=[...new Set([...strong,...turns])].filter(x=>x<len).sort((a,b)=>a-b);
      strikes.forEach((x,k)=>{
        const c=sounding(x);if(!c)return;
        const d=(strikes[k+1]??len)-x,v=x===0?.62:beats===3&&!turns.includes(x)?.4:.52;
        for(const p of voicing(root(c),c.n))add('piano',x,d,{p,v});
      });
      const thumps=[...new Set([...lows,...turns])].filter(x=>x<len).sort((a,b)=>a-b);
      thumps.forEach((x,k)=>{
        const c=sounding(x);if(!c)return;
        const d=(thumps[k+1]??len)-x,own=bassNote(low(c));
        const fifth=intervals(c.n).find(n=>n>=6&&n<=8)??7;
        // the fifth between the roots, where the chord stays the same and nothing else stands in the bass
        const p=x>0&&!turns.includes(x)&&c.b==null?own+fifth:own;
        add('bass',x,d,{p,v:x===0?.8:.66});
      });
      if(last){
        add('drums',0,480,{drum:'crash',v:.4});add('drums',0,480,{drum:'bass',v:.8});
      }else if(beats===3){
        add('drums',0,240,{drum:'bass',v:.75});
        for(const x of[beat,2*beat])add('drums',x,240,{drum:'kant',v:.3}),add('drums',x,240,{drum:'hihat',v:.45});
      }else{
        const step=beat===720?240:beat>=960?480:240;
        for(const x of every(0,len,step))add('drums',x,step,{drum:'hihat',v:x%beat?.26:.46});
        for(const x of every(0,len,2*beat))add('drums',x,240,{drum:'bass',v:x?.65:.8});
        for(const x of every(beat,len,2*beat))add('drums',x,240,{drum:'kant',v:.55});
      }
    }
    t+=len;
  });
  for(const n of melody)if(n.t<t)events.push({t:n.t,d:n.d,part:'melody',set:lead?'piano':'melody',p:n.p+semis,v:n.v});
  // swing: the second of two eighths comes late
  if(swing)for(const e of events){
    const bar=placed.findLast(b=>b.t<=e.t);
    if(bar&&(e.t-bar.t)%480===240){e.t+=80;e.d=Math.max(60,e.d-80);}
  }
  events.sort((a,b)=>a.t-b.t);
  return{events,bars:placed,end:t};
}
// one bar counted before the music (two where a bar has fewer than three beats); an upbeat is counted into its place
function countIn(bar){
  const full=fullOf(bar.sig),beat=beatOf(bar.sig),one=Math.max(1,Math.round(full/beat)),n=one<3?one*2:one;
  const lead=bar.len<full?bar.len:0;
  return Array.from({length:n},(_,k)=>({rel:lead-(n-k)*beat,d:240,part:'count',drum:'kant',v:k%one?.6:1}));
}
// ticks and seconds, with the changes of tempo the song has; bpm counts quarter notes
function clock(tempo){
  const map=[...(tempo.length?tempo:[{t:0,bpm:120}])].sort((a,b)=>a.t-b.t),marks=[];
  let s=0,t=0,bpm=map[0].bpm;
  for(const m of map){s+=(m.t-t)*60/(480*bpm);t=m.t;bpm=m.bpm;marks.push({t,s,bpm});}
  const at=(key,x)=>marks.findLast(m=>m[key]<=x)??marks[0];
  return{
    sec:x=>{const m=at('t',x);return m.s+(x-m.t)*60/(480*m.bpm);},
    tick:y=>{const m=at('s',y);return m.t+(y-m.s)*480*m.bpm/60;},
    bpm:x=>at('t',x).bpm,
  };
}
// the notes and the tempo of a MIDI file, in ticks of 480 to the quarter; drums are left out
function midiOf(bytes){
  const u32=i=>bytes[i]*0x1000000+(bytes[i+1]<<16)+(bytes[i+2]<<8)+bytes[i+3];
  const division=(bytes[12]<<8)+bytes[13],scale=x=>Math.round(x*480/division),notes=[],tempo=[];
  let i=8+u32(4);
  while(i+8<=bytes.length){
    const end=i+8+u32(i+4),open=new Map();let j=i+8,tick=0,status=0;
    const many=()=>{let v=0,b;do{b=bytes[j++];v=v*128+(b&127);}while(b&128&&j<end);return v;};
    while(j<end){
      tick+=many();
      if(bytes[j]&128)status=bytes[j++];
      if(status===0xff){
        const kind=bytes[j++],len=many();
        if(kind===0x51)tempo.push({t:scale(tick),bpm:6e7/((bytes[j]<<16)+(bytes[j+1]<<8)+bytes[j+2])});
        j+=len;
      }else if(status===0xf0||status===0xf7){const len=many();j+=len;}
      else{
        const kind=status&0xf0,channel=status&15,a=bytes[j++],b=kind===0xc0||kind===0xd0?0:bytes[j++];
        const key=channel*128+a;
        if(channel!==9&&(kind===0x80||kind===0x90)){
          const on=open.get(key);
          if(on){open.delete(key);if(tick>on.tick)notes.push({t:scale(on.tick),d:scale(tick-on.tick),p:a,v:on.v/127});}
          if(kind===0x90&&b)open.set(key,{tick,v:b});
        }
      }
    }
    i=end;
  }
  notes.sort((a,b)=>a.t-b.t||a.p-b.p);
  return{notes,tempo};
}

/* ---------- sound ---------- */
const SETS={piano:['piano',36,84],bass:['bass',28,61],melody:['melodi',55,91]};
const DRUMS=['bass','skarp','kant','hihat','fot','ride','crash'];
const LEVEL={piano:1.5,bass:.95,drums:1.1,melody:1.1,count:1.2};
const files=()=>[...Object.values(SETS).flatMap(([set,lo,hi])=>every(lo,hi+1,3).map(p=>set+'-'+p)),...DRUMS.map(d=>'tromme-'+d)];
let loaded=null;
const load=(ctx,base='lyd/')=>loaded??=(async()=>{
  const buffers={};
  await Promise.all(files().map(async name=>{
    const r=await fetch(base+name+'.mp3');
    if(!r.ok)throw new Error('fant ikke lyden '+name);
    buffers[name]=await ctx.decodeAudioData(await r.arrayBuffer());
  }));
  return buffers;
})().catch(e=>{loaded=null;throw e;});

// everything goes through one gain for each instrument, so that one can be silenced while playing
function mixer(ctx,mute){
  const out=ctx.createGain(),limit=ctx.createDynamicsCompressor(),parts={};
  limit.threshold.value=-10;limit.ratio.value=8;limit.attack.value=.003;limit.release.value=.15;
  out.gain.value=1.25;out.connect(limit);limit.connect(ctx.destination);
  for(const part of Object.keys(LEVEL)){
    parts[part]=ctx.createGain();parts[part].gain.value=mute[part]?0:LEVEL[part];parts[part].connect(out);
  }
  return{out,parts,limit,set:(part,off)=>parts[part].gain.setTargetAtTime(off?0:LEVEL[part],ctx.currentTime,.02)};
}
function voice(ctx,buffers,mix,e,when,until){
  const src=ctx.createBufferSource(),gain=ctx.createGain();
  if(e.drum){
    src.buffer=buffers['tromme-'+e.drum];gain.gain.value=e.v;
  }else{
    const[set,lo,hi]=SETS[e.set??e.part];
    let p=e.p;while(p<lo-2)p+=12;while(p>hi+2)p-=12;
    const near=Math.max(lo,Math.min(hi,lo+3*Math.round((p-lo)/3))),release=e.part==='piano'||e.set==='piano'?.12:.05;
    src.buffer=buffers[set+'-'+near];src.playbackRate.value=2**((p-near)/12);
    gain.gain.setValueAtTime(e.v,when);gain.gain.setTargetAtTime(0,Math.max(when+.02,until),release);
  }
  src.connect(gain);gain.connect(mix.parts[e.part]);
  src.start(when);
  if(!e.drum)src.stop(Math.max(when+.02,until)+.9);
  return src;
}
// the events from bar nr. `from` of the playing order, in seconds of the song at its own tempo
function timeline(arr,tempo,from,count){
  const time=clock(tempo),bar=arr.bars[from],start=time.sec(bar.t),beat=60/(480*time.bpm(bar.t));
  const lead=count?countIn(bar).map(e=>({...e,s:start+e.rel*beat,x:start+(e.rel+e.d)*beat})):[];
  const list=[...lead,...arr.events.filter(e=>e.t>=bar.t).map(e=>({...e,s:time.sec(e.t),x:time.sec(e.t+e.d)}))].sort((a,b)=>a.s-b.s);
  return{time,list,start,end:time.sec(arr.end)};
}
// plays from bar nr. `from`; `rate` 1 is the tempo of the song
function start(ctx,buffers,arr,{tempo,from=0,rate=1,mute={},count=true,onPlace,onEnd}){
  const mix=mixer(ctx,mute),{time,list,start:first,end}=timeline(arr,tempo,from,count),sources=new Set();
  const clicks=list.filter(e=>e.part==='count'&&e.s<first-1e-6).length; // a pickup takes the last of them
  let at=ctx.currentTime+.15,song=Math.min(first,list[0]?.s??first),next=0,done=false,shown='';
  const now=()=>song+(ctx.currentTime-at)*rate,when=s=>at+(s-song)/rate;
  const pump=()=>{
    const until=now()+.35*rate;
    while(next<list.length&&list[next].s<until){
      const e=list[next++],begin=when(e.s);
      if(begin<ctx.currentTime-.1)continue; // too late to be of use, as after the screen has slept
      const src=voice(ctx,buffers,mix,e,Math.max(begin,ctx.currentTime),when(e.x));
      sources.add(src);src.onended=()=>sources.delete(src);
    }
    if(now()>end+.3*rate){stop();onEnd?.();}
  };
  const look=()=>{
    if(done)return;
    const s=now()-(ctx.outputLatency||0)*rate;
    let bar=-1,beat=0;
    if(s>=first-.02){
      const t=Math.max(time.tick(s),arr.bars[from].t);
      bar=from;while(arr.bars[bar+1]&&arr.bars[bar+1].t<=t+1)bar++;
      beat=Math.floor((t-arr.bars[bar].t)/arr.bars[bar].beat);
    }else{ // the count: 1, 2, 3, 4
      const left=Math.ceil((first-s)*time.bpm(arr.bars[from].t)*480/60/arr.bars[from].beat-.05);
      beat=Math.max(1,Math.min(clicks,clicks+1-left));
    }
    if(shown!==bar+':'+beat){shown=bar+':'+beat;onPlace?.({bar,beat});}
  };
  const timer=setInterval(()=>{pump();look();},40);
  function stop(){
    if(done)return;
    done=true;clearInterval(timer);
    mix.out.gain.setTargetAtTime(0,ctx.currentTime,.02);
    for(const src of sources)try{src.stop(ctx.currentTime+.1);}catch(e){}
    setTimeout(()=>mix.limit.disconnect(),300);
  }
  pump();
  return{stop,mute:mix.set,rate:r=>{const s=now();at=ctx.currentTime;song=s;rate=r;}};
}
// the whole thing at once into an offline context, for tests and for listening to outside the app
function render(ctx,buffers,arr,{tempo,from=0,mute={},count=true}){
  const mix=mixer(ctx,mute),{list}=timeline(arr,tempo,from,count),first=list[0]?.s??0;
  for(const e of list)if(e.s-first<ctx.length/ctx.sampleRate)voice(ctx,buffers,mix,e,e.s-first+.05,e.x-first+.05);
  return list.length;
}

const Spill={intervals,voicing,marksOf,playOrder,arrange,countIn,clock,midiOf,files,load,start,render};
if(typeof module!=='undefined')module.exports=Spill;else window.Spill=Spill;
})();
