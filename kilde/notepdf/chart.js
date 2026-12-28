// What a chord sheet needs from a note PDF: the bars, on which beat each chord stands, repeats, endings,
// section names and instructions. Lyrics and melody are left where they are.
const code=g=>g.ch?g.ch.codePointAt(0):0;
const between=(v,a,b)=>v>=a&&v<=b;
// MuseScore's own signs inside a jazz chord name, written the way one would type them
const JAZZ={0xE10C:'#',0xE10D:'b',0xE180:'maj',0xE181:'m',0xE182:'11',0xE183:'13',0xE184:'dim',0xE185:'sus',0xE186:'+',0xE187:'o',0xE188:'b',0xE189:'#',0xE18A:'^',0xE18B:'add',0xE18C:'add11',0xE18D:'sus4',0xE18E:'o',0xE18F:'0'};
const typed=text=>[...text].map(c=>{const n=c.codePointAt(0);return JAZZ[n]??(between(n,0xE190,0xE199)?String(n-0xE190):c);}).join('')
  .replace(/\u266d/g,'b').replace(/\u266f/g,'#').replace(/[\u25b3\u0394\u2206]/g,'^').replace(/\u00b0/g,'o').replace(/[\u2013\u2212]/g,'-');
const HEAD=c=>between(c,0xE0A0,0xE0F4)||between(c,0xE100,0xE106);
const SECTION=/^(intro|vers|verse|ref|refr|refreng|chorus|bro|bridge|mellomspill|mellom|interlude|solo|outro|coda|pre|pre-?chorus|pre-?ref|del|tag|[A-D])\s*\d*[.:]?$/i;
const JUMP=/^(D\.?\s?[CS]\.|Da Capo|Dal Segno|To Coda|al Coda|Fine\b)/i;
const COUNT=/mange ganger|\d\s*([x\u00d7]|ganger?)(\b|$)|(^|\s)[x\u00d7]\s*\d|repet|repeat|\bfade\b|^(rit|rall|accel|a tempo)\b/i;
const points=p=>p.segs.filter(s=>s.length>1).map(s=>[s.at(-2),s.at(-1)]);

// everything on one page, in systems of staffs that share their barlines
function systemsOf({page,model}){
  const{staffs,isBar,near}=model,els=page.els;
  const lines=[];
  els.forEach((el,i)=>{
    if(!isBar.has(i))return;
    for(const p of el.paths){
      if(p.segs.length!==2||Math.abs(p.segs[0][1]-p.segs[1][1])>.5)continue;
      const x=p.segs[0][1],y0=Math.min(p.segs[0][2],p.segs[1][2]),y1=Math.max(p.segs[0][2],p.segs[1][2]);
      const a=staffs.find(s=>Math.abs(y0-s.top)<s.sp*.15),b=staffs.find(s=>Math.abs(y1-s.bot)<s.sp*.15);
      if(a&&b&&p.width>a.sp*.14)lines.push({x,w:p.width,a:staffs.indexOf(a),b:staffs.indexOf(b)});
    }
  });
  const group=staffs.map((_,i)=>i);
  for(const l of lines)for(let i=l.a+1;i<=l.b;i++)group[i]=group[l.a];
  const systems=[];
  staffs.forEach((s,i)=>{
    let sys=systems.find(y=>y.id===group[i]);
    if(!sys)systems.push(sys={id:group[i],staffs:[],sp:s.sp,music:[],texts:[],chords:[],curves:[],brackets:[]});
    sys.staffs.push(s);
  });
  for(const sys of systems){
    sys.top=sys.staffs[0].top;sys.bot=sys.staffs.at(-1).bot;
    sys.x0=Math.min(...sys.staffs.map(s=>s.x0));sys.x1=Math.max(...sys.staffs.map(s=>s.x1));
    sys.lines=lines.filter(l=>group[l.a]===sys.id&&l.x>sys.x0+sys.sp).sort((a,b)=>a.x-b.x);
  }
  const systemAt=s=>systems.find(y=>y.staffs.includes(s));
  els.forEach(el=>{
    for(const g of el.glyphs){
      const c=code(g);
      if(c<0xE000||c>0xF8FF||/Text|Edwin/.test(g.base))continue;
      // a coda or segno sign stands over the line it marks, also when the line above happens to be nearer
      const s=between(c,0xE047,0xE049)&&staffs.find(t=>t.bot>g.y&&t.top-g.y<t.sp*12)||near(g.y);
      systemAt(s).music.push({c,g,s,x:g.x,y:g.y,w:g.w,size:g.size/(s.sp*4),petaluma:/Petaluma/.test(g.base)&&between(c,0xF4BC,0xF4BE)});
    }
    for(const p of el.paths){
      const pts=points(p);if(pts.length<2)continue;
      const xs=pts.map(q=>q[0]),ys=pts.map(q=>q[1]),mid=(Math.min(...ys)+Math.max(...ys))/2,sys=systemAt(near(mid));
      if(p.segs.some(q=>q[0]==='C'))sys.curves.push({x0:Math.min(...xs),x1:Math.max(...xs),y:mid});
      else if(p.op==='S'&&pts.length>2){
        // a line with hooks over the staff: an ending
        for(let i=1;i<pts.length;i++){
          const[a,b]=[pts[i-1],pts[i]];
          if(Math.abs(a[1]-b[1])<1&&Math.abs(b[0]-a[0])>sys.sp*3&&a[1]<sys.top-sys.sp*1.5)sys.brackets.push({x0:Math.min(a[0],b[0]),x1:Math.max(a[0],b[0]),y:a[1]});
        }
      }
    }
  });
  return systems;
}

// the words on the page, with pieces that belong to one line of text put together
const NOTE=/[\ueca0-\uecbf\ue1d0-\ue1df]/,SIGN=/^[\ue047-\ue049\s]+$/;
function wordsOf({page,chords}){
  const skip=new Set(chords.map(c=>c.el)),runs=[],frames=[],circles=[];
  page.els.forEach((el,i)=>{
    if(!el.glyphs.length){
      // the rounded or square box round a rehearsal mark
      const p=el.paths.find(p=>p.segs.some(q=>q[0]==='L')&&p.segs.length>3&&p.op!=='n');
      const around=q=>{const pts=points(q),xs=pts.map(v=>v[0]),ys=pts.map(v=>v[1]);return{x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};};
      if(p)frames.push(around(p));
      // a circle: curves only, as wide as it is high. Round a number at the head of the page it counts the verses.
      else for(const q of el.paths){
        if(q.op==='n'||q.segs.filter(v=>v[0]==='C').length<4)continue;
        const b=around(q),w=b.x1-b.x0,h=b.y1-b.y0;
        if(w>0&&Math.abs(w-h)<w*.15)circles.push(b);
      }
      return;
    }
    if(skip.has(i)||!el.glyphs.some(g=>/Edwin|Text|FreeS/.test(g.base)))return;
    // a word can be drawn twice on the same spot
    const once=el.glyphs.filter((g,k)=>!el.glyphs.slice(0,k).some(o=>o.ch===g.ch&&Math.abs(o.x-g.x)<g.size*.1&&Math.abs(o.y-g.y)<g.size*.1));
    const a=once[0],z=once.at(-1);
    const sign=once.find(g=>/[\ue047-\ue049]/.test(g.ch)),letters=once.filter(g=>!/[\ue047-\ue049\s]/.test(g.ch));
    runs.push({signX:sign?.x,end:letters.length?Math.max(...letters.map(g=>g.x+g.w)):undefined,x:a.x,right:z.x+z.w,y:a.y,size:a.size,raw:once.map(g=>g.ch).join(''),bold:/Bold/.test(a.base),italic:/Italic/.test(a.base)});
  });
  runs.sort((a,b)=>a.y-b.y||a.x-b.x);
  for(let i=runs.length-1;i>0;i--)if(runs.slice(0,i).some(o=>o.raw===runs[i].raw&&Math.abs(o.x-runs[i].x)<o.size*.3&&Math.abs(o.y-runs[i].y)<o.size*.3))runs.splice(i,1);
  const lines=[];
  for(const r of runs){
    let row=lines.find(l=>Math.abs(l.y-r.y)<r.size*.45);
    if(!row)lines.push(row={y:r.y,list:[]});
    row.list.push(r);
  }
  const out=[];
  for(const row of lines){
    let last=null;
    for(const r of row.list.sort((a,b)=>a.x-b.x)){
      const gap=last?r.x-last.right:0,size=last?Math.max(last.size,r.size):0;
      // a tempo mark and a jump sign belong to the words beside them
      const tied=last&&(NOTE.test(r.raw)||SIGN.test(r.raw)||SIGN.test(last.raw));
      // the number of an ending stands by itself, also right after "To Coda"
      if(last&&gap<size*(tied?2.5:.6)&&(tied||Math.abs(r.y-last.y)<size*.2)&&!(/^\d\.$/.test(r.raw)&&gap>size*.1)){
        last.raw+=(gap>size*.12?' ':'')+r.raw;last.right=r.right;last.bold||=r.bold;
        last.signX??=r.signX;if(r.end!==undefined)last.end=r.end;
      }else out.push(last={...r});
    }
  }
  for(const w of out){
    w.note=NOTE.test(w.raw);w.coda=/[\ue048\ue049]/.test(w.raw);w.segno=w.raw.includes('\ue047');
    w.text=w.raw.replace(/[\ueca0-\uecbf\ue1d0-\ue1df]/g,'\u2669').replace(/[\ue000-\uf8ff]/g,'').replace(/\s+/g,' ').trim();
    w.ring=circles.find(f=>f.x1-f.x0<w.size*4&&w.x>f.x0&&w.right<f.x1&&w.y>f.y0&&w.y<f.y1);
    w.frame=frames.find(f=>f.x1-f.x0<w.size*25&&f.y1-f.y0<w.size*5&&w.x>f.x0&&w.x<f.x1&&w.y>f.y0&&w.y<f.y1+w.size*.2);
    w.circled=!!w.ring;w.framed=!!w.frame;
  }
  return out;
}

// What stands at the head of the first page: title, names, verse numbers and the signs that tell the form. The
// chord sheet shows these exactly as the notes do, and none of them is a section of the music.
function headWords({model},words,sheet){
  const{top,sp}=model.staffs[0],names=[sheet.title,...sheet.composer.split(' \u00b7 ')];
  const composer=words.filter(w=>w.y<top&&sheet.composer&&sheet.composer.includes(w.text)&&w.text.length>1&&w.text!==sheet.title);
  // a section name or a tempo stands close over the music; the head of the page ends about where the composer does
  const limit=composer.length?Math.max(...composer.map(w=>w.y))+sp*1.5:top-sp*6;
  const signs=words.filter(w=>w.circled&&w.y<top);
  const row=w=>signs.some(o=>o!==w&&Math.abs(o.y-w.y)<w.size*.5&&Math.abs(o.x-w.x)<w.size*6);
  return new Set(words.filter(w=>{
    if(w.y>=top||w.note||w.coda||w.segno||JUMP.test(w.text)||!/[\p{L}\d]/u.test(w.text))return false;
    if(w.circled)return row(w)||/^\d{1,2}$/.test(w.text)||w.y<limit;
    if(names.includes(w.text))return true;
    return w.y<limit&&!/=\s*\d/.test(w.text)&&!(SECTION.test(w.text)&&(w.bold||w.framed));
  }));
}
// their places, as fractions of the page width
function headOfPage(sheet){
  const n=sheet.pages.findIndex(Boolean),p=sheet.pages[n],width=p.page.width/(p.page.scale||1);
  const found=[...headWords(p,wordsOf(p),sheet)];
  const boxes=found.map(w=>{
    const f=w.ring??w.frame,pad=w.size*.15;
    return f?{l:f.x0-pad,r:f.x1+pad,t:f.y0-pad,b:f.y1+pad}:{l:w.x-pad,r:w.right+pad,t:w.y-w.size*1.05,b:w.y+w.size*.35};
  }).map(b=>({l:b.l/width,r:b.r/width,t:b.t/width,b:b.b/width}));
  return boxes.length?{page:n,left:Math.min(...p.model.staffs.map(s=>s.x0))/width,boxes}:null;
}

// brackets round one or several chords (optional ones) are kept apart from the name
function named(c){
  let text=typed(c.text).replace(/\s+/g,'');
  const count=ch=>text.split(ch).length-1,open=text.startsWith('(')&&(count('(')>count(')')||text.endsWith(')'));
  if(open)text=text.slice(1);
  const close=text.endsWith(')')&&count(')')>count('(');
  if(close)text=text.slice(0,-1);
  return{text,open,close};
}
const REST={0xE4E2:3840,0xE4E3:1920,0xE4E4:960,0xE4E5:480,0xE4E6:240,0xE4E7:120,0xE4E8:60};
const TYPES={3840:'breve',1920:'whole',960:'half',480:'quarter',240:'eighth',120:'16th',60:'32nd'};
const dotted=n=>2-.5**n;

// how long a note or a rest lasts, read from its head, stem, flags, beams and dots
function lengthOf(m,sys,model){
  const sp=m.s.sp;
  let d,flags=0;
  if(REST[m.c])d=REST[m.c];
  else{
    d=m.c===0xE0A2||m.c===0xE102||m.c===0xF4BC?1920:m.c===0xE0A3||m.c===0xE103||m.c===0xF4BD?960:m.c===0xE0A0||m.c===0xE0A1?3840:480;
    if(d===480){
      const stem=model.vlines.find(v=>v.y1-v.y0>sp*1.5&&(Math.abs(v.x-m.x)<sp*.25||Math.abs(v.x-m.x-m.w)<sp*.25)&&m.y>v.y0-sp*1.2&&m.y<v.y1+sp*1.2);
      if(stem){
        for(const f of sys.music)if(between(f.c,0xE240,0xE249)&&Math.abs(f.x-stem.x)<sp*.3&&(Math.abs(f.y-stem.y0)<sp||Math.abs(f.y-stem.y1)<sp))flags=Math.floor((f.c-0xE240)/2)+1;
        if(!flags)flags=model.polys.filter(({pts})=>{
          const c=pts.slice(0,4),xs=c.map(p=>p[0]),a=Math.min(...xs),b=Math.max(...xs);
          if(stem.x<a-sp*.2||stem.x>b+sp*.2||b-a<sp*.5)return false;
          const y=c.reduce((t,p)=>t+p[1],0)/4+(c[1][1]-c[0][1])*((stem.x-a)/(b-a)-.5);
          return y>stem.y0-sp*.8&&y<stem.y1+sp*.8;
        }).length;
      }
      d/=2**flags;
    }
  }
  const dots=new Set(sys.music.filter(o=>o.c===0xE1E7&&o.s===m.s&&o.x>m.x+sp*.6&&o.x<m.x+sp*3.2&&Math.abs(o.y-m.y)<sp*.8).map(o=>Math.round(o.x/sp*2))).size;
  return{d:d*dotted(dots),base:d,dots};
}

// the time of everything in a bar: the next column starts when the shortest thing still sounding is over
function timesOf(events,sp){
  events.sort((a,b)=>a.x-b.x);
  const columns=[];
  for(const e of events){
    const c=columns.at(-1);
    if(c&&e.x-c.x<Math.max(sp*1.35,...c.list.map(o=>(o.w||0)+sp*.25)))c.list.push(e);else columns.push({x:e.x,list:[e]});
  }
  const ends=[];let t=0;
  for(const c of columns){
    c.at=t;
    for(const e of c.list){e.at=t;ends.push(t+e.d);}
    t=Math.min(...ends.filter(x=>x>c.at+1));
  }
  return{columns,total:ends.length?Math.max(...ends):0};
}

/* ---------- the melody ---------- */
const WHITE=[0,2,4,5,7,9,11],SHARPED=[3,0,4,1,5,2,6]; // the letters (C is 0) in the order a key signature takes them
const ALTERED={0xE260:-1,0xE261:0,0xE262:1,0xE263:2,0xE264:-2};
const SLASH=c=>between(c,0xE100,0xE106);

// a number over a group («3»): its notes and rests take two thirds of their written time
function triplets(events,signs,sp){
  for(const sign of signs){
    const line=events.filter(e=>e.s===sign.s).sort((a,b)=>a.x-b.x),mid=sign.x+sign.w/2;
    let best=null;
    for(let i=0;i<line.length;i++)for(let j=i+1;j<Math.min(line.length,i+6);j++){
      const group=line.slice(i,j+1),total=group.reduce((t,e)=>t+(e.tri?0:e.d),0)*2/3;
      if(![240,480,960,1920].includes(Math.round(total))||group.some(e=>e.tri))continue;
      const off=Math.abs((group[0].x+group.at(-1).x+group.at(-1).w)/2-mid);
      if(off<sp*4&&(!best||off<best.off))best={off,group};
    }
    for(const e of best?.group??[]){e.d=e.d*2/3;e.tri=true;}
  }
}

// «8» over or under the staff moves what stands under it an octave up or down, as far as its line goes
function ottavas(sys,T,page){
  const{sp}=sys,out=[],lines=[];
  for(const el of page.els??[])for(const p of el.paths){
    const pts=points(p);
    for(let i=1;i<pts.length;i++)if(Math.abs(pts[i][1]-pts[i-1][1])<1)lines.push({x0:Math.min(pts[i-1][0],pts[i][0]),x1:Math.max(pts[i-1][0],pts[i][0]),y:pts[i][1]});
  }
  lines.sort((a,b)=>a.x0-b.x0);
  for(const m of sys.music){
    if(!between(m.c,0xE510,0xE51D)||m.s!==T)continue;
    let end=null;
    for(const l of lines)if(Math.abs(l.y-m.y)<sp*1.6&&(end===null?l.x0>m.x-sp&&l.x0<m.x+m.w+sp*4:l.x0>=end-sp&&l.x0<end+sp*3))end=Math.max(end??0,l.x1);
    const by=between(m.c,0xE514,0xE516)?24:12;
    out.push({from:m.x-sp*1.5,to:(end??m.x+sp*3)+sp*.5,by:m.y<T.top?by:-by});
  }
  return out;
}

// The notes of the top staff in one bar: the highest where several sound, with the pitch the clef, the key and the
// accidentals before them give. topD(x): the diatonic number of the top line there (38 is F5, under a treble clef).
function sungIn(events,T,key,topD,moved){
  const altered=new Map((T.accs??[]).filter(a=>a.note).map(a=>[a.note.g,ALTERED[a.c]]));
  const mine=events.filter(e=>e.s===T&&!REST[e.c]&&!SLASH(e.c)&&e.g).sort((a,b)=>a.at-b.at||a.y-b.y);
  const before=new Map(),out=[];
  let until=0,last=-1;
  // every accidental counts for the notes after it in the bar, whether or not they are part of the tune
  for(const e of mine){
    const D=topD(e.x)+Math.round((T.top-e.y)/(T.sp/2)),octave=Math.floor(D/7),letter=D-7*octave;
    if(altered.has(e.g))before.set(D,altered.get(e.g));
    const signed=key>0&&SHARPED.slice(0,key).includes(letter)?1:key<0&&SHARPED.slice(7+key).includes(letter)?-1:0;
    const alter=before.has(D)?before.get(D):signed;
    // the higher of two notes at once, and no lower voice while a higher one is held
    if(e.at<until-1&&(e.at<=last+1||D<out.at(-1).D))continue;
    const up=moved.find(o=>e.x>=o.from&&e.x<=o.to)?.by??0;
    out.push({at:e.at,d:e.d,p:12*(octave+1)+WHITE[letter]+alter+up,D,x:e.x,y:e.y,w:e.w,own:before.has(D)});
    last=e.at;until=e.at+e.d;
  }
  return out;
}

// a curve from a note to the next one on the same line or space: one long note
function tie(a,b,curves,sp,right,left){
  if(!a||!b||a.D!==b.D)return false;
  const from=q=>q.x0>a.x-sp*.3&&q.x0<a.x+a.w+sp*1.2&&Math.abs(q.y-a.y)<sp*2.5;
  const to=q=>q.x1>b.x-sp*1.2&&q.x1<b.x+b.w+sp*.3&&Math.abs(q.y-b.y)<sp*2.5;
  // on one line, or cut in two where the line ends
  return right===undefined?curves.some(q=>from(q)&&to(q)):curves.some(q=>from(q)&&q.x1>right-sp*2)||left.some(q=>to(q)&&q.x0<b.x-sp);
}

function readBars(sheet){
  const bars=[],pageInfo=[];
  let sig={n:4,d:4},footer='',clef=38,carried=null; // carried: the last note of the line before, with its curves
  sheet.pages.forEach((p,n)=>{
    if(!p)return;
    const{page,model,chords}=p,systems=systemsOf(p),words=wordsOf(p),H=page.height/(page.scale||1);
    for(const c of chords){
      const sys=systems.find(y=>y.staffs.includes(c.s));sys.chords.push(c);
    }
    const head=n===0?headWords(p,words,sheet):new Set();
    for(const w of words){
      if(head.has(w))continue;
      // words set with a chord under the staff ("2. gang") go with that chord, however near the next line is
      const mate=chords.find(c=>c.below&&w.y>c.s.bot&&Math.abs(c.y-w.y)<c.s.sp*3&&w.x<c.x+c.s.sp*10&&w.right>c.x-c.s.sp*10);
      if(mate){systems.find(y=>y.staffs.includes(mate.s)).texts.push({...w,below:true,mate:true});continue;}
      const beside=systems.find(y=>w.right<y.x0+y.sp*.5&&w.y>y.top-y.sp&&w.y<y.bot+y.sp*1.5&&SECTION.test(w.text));
      if(beside){beside.texts.push({...w,below:false,beside:true});continue;}
      // the nearest system, with words between two systems belonging to the one they stand over
      let sys=systems.find(y=>w.y<y.top),under=null;
      const prev=sys?systems[systems.indexOf(sys)-1]:systems.at(-1);
      const name=w.framed||w.bold&&SECTION.test(w.text)||!w.text&&(w.coda||w.segno);
      // a name hung under a line, far from the next one, is the name of the line it hangs under
      const hung=name&&w.text&&prev&&w.y>=prev.bot&&(!sys||w.y-prev.bot<(sys.top-w.y)*.5);
      if(prev&&w.y>=prev.top&&(!sys||!name&&w.y<sys.top-sys.sp*7&&w.y-prev.bot<sys.top-w.y))under=prev;
      if(hung){under=null;prev.texts.push({...w,below:false});}
      else if(under)under.texts.push({...w,below:true});
      else if(sys)sys.texts.push({...w,below:false});
      if(w.y>H*.945&&w.y>systems.at(-1).bot+systems.at(-1).sp*5&&/\p{L}/u.test(w.text)){footer=w.text;w.used=true;sys?.texts.pop?.();under?.texts.pop();}
    }
    for(const sys of systems){
      const{sp}=sys,T=sys.staffs[0];
      // cells between barlines; lines close together are one (double, final and repeat barlines)
      const marks=[];
      for(const l of sys.lines){
        const m=marks.at(-1);
        if(m&&l.x-m.x1<sp*1.6){m.x1=l.x;m.list.push(l);}else marks.push({x0:l.x,x1:l.x,list:[l]});
      }
      const thick=l=>l.w>sp*.35,dots=sys.music.filter(m=>m.c===0xE043||m.c===0xE044);
      for(const m of marks){
        const xs=[...new Map(m.list.map(l=>[Math.round(l.x),l])).values()];
        m.double=xs.length>1;m.fin=xs.length>1&&thick(xs.at(-1))&&!thick(xs[0]);
        m.re=dots.some(d=>d.x<m.x0&&d.x>m.x0-sp*1.8);m.rs=dots.some(d=>d.x>m.x1&&d.x<m.x1+sp*1.8);
      }
      const edges=[{x0:sys.x0,x1:sys.x0},...marks];
      if(!marks.length||marks.at(-1).x1<sys.x1-sp*2)edges.push({x0:sys.x1,x1:sys.x1});
      const lineBars=[];let pending=false,sung=null;
      const raised=ottavas(sys,T,page);
      // every chord belongs to a bar: the first one whose closing line is past it
      const heard=sys.music.filter(m=>HEAD(m.c)||m.petaluma||REST[m.c]);
      const owner=new Map(sys.chords.map(c=>{
        let i=1;while(i<edges.length-1&&c.x>=edges[i].x0-sp*.9)i++;
        // a wide name may start just before the barline of the note it stands over (Sibelius draws it so)
        const bar=edges[i];
        if(i<edges.length-1&&c.x>bar.x0-sp*1.8&&!heard.some(m=>m.x>c.x-sp*1.2&&m.x<bar.x0)&&heard.some(m=>m.x>bar.x1&&m.x-c.x<sp*3.6))i++;
        return[c,i];}));
      for(let i=1;i<edges.length;i++){
        const L=edges[i-1],R=edges[i],inCell=x=>x>L.x1-sp*.3&&x<R.x0-sp*.1;
        const inside=sys.music.filter(m=>inCell(m.x));
        const sound=inside.filter(m=>(HEAD(m.c)||m.petaluma||REST[m.c])&&m.y>m.s.top-m.s.sp*7&&m.y<m.s.bot+m.s.sp*7);
        // chords under the staff are alternatives: they are kept apart from the ones the bar is played by
        const held=sys.chords.filter(c=>owner.get(c)===i&&!c.below),lower=sys.chords.filter(c=>owner.get(c)===i&&c.below);
        pending||=!!L.rs;
        if(!sound.length&&!held.length&&!lower.length&&(i===1||R.x0-L.x1<sp*8))continue;
        // time signature
        const digits=inside.filter(m=>between(m.c,0xE080,0xE08B)&&m.s===T&&m.y>T.top-sp*.5&&m.y<T.bot+sp*.5).sort((a,b)=>a.x-b.x);
        if(digits.length){
          if(digits[0].c===0xE08A)sig={n:4,d:4};
          else if(digits[0].c===0xE08B)sig={n:2,d:2};
          else{
            const num=upper=>Number(digits.filter(m=>(m.y<T.top+sp*2)===upper).map(m=>m.c-0xE080).join(''));
            if(num(true)&&num(false))sig={n:num(true),d:num(false)};
          }
        }
        const full=sig.n*1920/sig.d;
        const key=T.keys.filter(k=>k.x<R.x0).at(-1)?.fifths??T.fifths;
        // the music of this cell, staff by staff; a lone whole rest is a whole bar and has no place of its own
        const events=[];
        for(const s of sys.staffs){
          const mine=sound.filter(m=>m.s===s);
          if(mine.length===1&&mine[0].c===0xE4E3)continue;
          for(const m of mine){
            // grace notes take no time
            if(m.size<.8&&mine.some(o=>o.size>=.8&&o.x>m.x&&o.x-m.x<sp*2.5))continue;
            events.push({...m,...lengthOf(m,sys,model),x:m.x});
          }
        }
        triplets(events,inside.filter(m=>m.c===0xE883),sp);
        const{columns,total}=timesOf(events,sp);
        let len=full,trusted=!!columns.length&&Math.abs(total-full)<2;
        if(!bars.length&&!lineBars.length&&columns.length&&total<full-1&&total%60===0){len=total;trusted=true;}
        // the tune: what the top staff holds. A note tied to the one before keeps its pitch, over barlines and lines too
        const notes=sungIn(events,T,key,x=>T.clefs?.filter(c=>c.x<x).at(-1)?.topD??clef,raised).filter(o=>o.at<len-1);
        for(const note of notes){
          note.tie=sung?tie(sung,note,sys.curves,sp):!!carried&&tie(carried.note,note,carried.curves,sp,carried.right,sys.curves);
          if(note.tie&&!note.own)note.p=(sung??carried.note).p;
          sung=note;carried=null;
        }
        const start=columns.length?columns[0].x:Math.max(L.x1+sp,...inside.filter(m=>between(m.c,0xE050,0xE08F)||between(m.c,0xE260,0xE264)).map(m=>m.x+m.w+sp));
        // on which beat each chord stands
        const beat=sig.d===8&&sig.n>3&&sig.n%3===0?720:1920/sig.d,placed=[];
        // a chord written above another is an alternative to it (mostly in brackets), not one more chord in time
        const letters=c=>page.els[c.el].glyphs,end=c=>Math.max(...letters(c).map(g=>g.x+g.w)),over=new Map();
        for(const c of held){
          const size=letters(c)[0].size;
          const under=held.filter(d=>d!==c&&d.s===c.s&&d.y-c.y>size*.6&&d.y-c.y<size*3&&c.x<end(d)+sp*.5&&end(c)>d.x-sp*.5&&(/[()]/.test(c.text)||Math.abs(c.x-d.x)<sp))
            .sort((a,b)=>Math.abs(a.x-c.x)-Math.abs(b.x-c.x))[0];
          if(under)over.set(c,under);
        }
        for(const c of held.filter(c=>!over.has(c)).sort((a,b)=>a.x-b.x)){
          let at;
          const col=trusted&&columns.reduce((best,o)=>Math.abs(o.x-c.x)<Math.abs((best?.x??1e9)-c.x)?o:best,null);
          // a wide chord is pushed a little to the left of the note it belongs to
          const pushed=trusted&&columns.find(o=>o.x>c.x&&o.x-c.x<sp*(sheet.pages[n].page.supers?3.6:2.8)&&!placed.some(q=>q.at===o.at));
          if(col&&Math.abs(col.x-c.x)<sp*1.2)at=col.at;
          else if(pushed)at=pushed.at;
          else{
            const known=trusted?columns.map(o=>[o.x,o.at]):[[start,0]];
            known.push([R.x0,len]);
            let a=[start,0],b=known.at(-1);
            for(const k of known){if(k[0]<=c.x)a=k;else{b=k;break;}}
            const raw=b[0]>a[0]?a[1]+(b[1]-a[1])*Math.max(0,c.x-a[0])/(b[0]-a[0]):a[1];
            at=Math.abs(raw-Math.round(raw/beat)*beat)<beat*.34?Math.round(raw/beat)*beat:Math.round(raw/240)*240;
          }
          if(!placed.length&&c.x<start+(columns.length?sp*1.5:Math.max(sp*3,(R.x0-start)*.22)))at=0;
          at=Math.max(placed.length?placed.at(-1).at+120:0,Math.min(at,len-120));
          // the box round the name, for touching it on the page
          const glyphs=letters(c),size=glyphs[0].size;
          const other=[...over].find(([,d])=>d===c)?.[0];
          placed.push({at,...named(c),page:n,el:c.el,x:c.x,w:end(c)-c.x,y0:glyphs[0].y-size*.8,y1:glyphs[0].y+size*.25,...(other?{alt:named(other)}:{})});
        }
        // an alternative under the staff starts where the note over it does
        const under=lower.sort((a,b)=>a.x-b.x).map(c=>{
          const col=trusted&&columns.reduce((best,o)=>Math.abs(o.x-c.x)<Math.abs((best?.x??1e9)-c.x)?o:best,null);
          let at=col&&Math.abs(col.x-c.x)<sp*2?col.at:Math.round(Math.max(0,c.x-start)/Math.max(1,R.x0-start)*len/240)*240;
          if(c.x<start+sp*1.5)at=0;
          return{at:Math.max(0,Math.min(at,len-120)),...named(c)};
        });
        // rhythm written out with slashes
        let rhythm=null;
        if(events.some(e=>between(e.c,0xE100,0xE106)&&e.s===T)){
          const line=events.filter(e=>e.s===T&&(between(e.c,0xE100,0xE106)||REST[e.c])).sort((a,b)=>a.x-b.x);
          rhythm=line.map((e,j)=>{
            const next=line[j+1],to=next?next.x:R.x0;
            const tie=!REST[e.c]&&sys.curves.some(q=>q.x0>e.x-sp*.3&&q.x0<e.x+sp*2.5&&Math.abs(q.x1-to)<sp*2&&Math.abs(q.y-e.y)<sp*3);
            return{at:e.at,type:TYPES[e.base]??'quarter',dots:e.dots,rest:!!REST[e.c],tie};
          });
        }
        // fermatas, each on the beat of the note or rest it stands over
        const fermatas=[...new Set(inside.filter(m=>m.c===0xE4C0||m.c===0xE4C1).map(m=>{
          const x=m.x+m.w/2,col=trusted&&columns.reduce((best,o)=>Math.abs(o.x-x)<Math.abs((best?.x??1e9)-x)?o:best,null);
          if(col)return col.at;
          return Math.min(len,Math.max(0,Math.round((x-start)/Math.max(1,R.x0-start)*len/240)*240));
        }))];
        const bar={len,sig:{...sig},key,chords:placed,under,fermatas,rhythm,labels:[],texts:[],volta:null,rs:pending,re:!!R.re,dbl:!!R.double&&!R.re&&!R.rs,fin:!!R.fin&&!R.re,brk:false,
          mid:(start+R.x0)/2,left:L.x1,right:R.x0,trusted,
          notes:notes.map(o=>({at:Math.round(o.at),d:Math.round(Math.min(o.d,len-o.at)),p:o.p,...(o.tie?{tie:true}:{})})),
          page:n,staff:model.staffs.indexOf(T),start,cols:trusted?columns.map(o=>[o.x,o.at]):[],
          top:T.top,bot:sys.bot,sp,pw:page.width/(page.scale||1),ph:H};
        pending=false;lineBars.push(bar);
      }
      carried=sung?{note:sung,curves:sys.curves,right:sys.x1}:null;
      clef=T.clefs?.at(-1)?.topD??clef;
      if(!lineBars.length)continue;
      lineBars.at(-1).brk=true;
      const barAt=x=>lineBars.find(b=>x<b.right-sp*.4)??lineBars.at(-1);
      // signs for jumping
      for(const m of sys.music)if(between(m.c,0xE047,0xE049)&&m.y<sys.top)barAt(m.x+sp).texts.push({kind:'marker',sym:m.c===0xE047?'segno':'coda',words:''});
      // endings
      const numbered=sys.texts.filter(w=>!w.below&&/^\d\.([\s,\u2013-]*\d\.)*$/.test(w.text));
      for(const k of sys.brackets){
        const name=numbered.find(w=>w.x>k.x0-sp&&w.x<k.x0+sp*3&&w.y>k.y&&w.y<k.y+sp*4);
        const under=lineBars.filter(b=>b.mid>k.x0-sp&&b.mid<k.x1+sp);
        if(name&&under.length){under[0].volta={words:name.text,span:under.length};name.used=true;}
        else if(!name&&under.length&&under[0]===lineBars[0]&&bars.length){
          // an ending that runs on from the line before
          const open=[...bars.keys()].reverse().find(i=>bars[i].volta&&i+bars[i].volta.span===bars.length);
          if(open!==undefined&&k.y<sys.top-sp*3)bars[open].volta.span+=under.length;
        }
      }
      // words: section names, instructions and tempo
      for(const w of sys.texts){
        if(w.used)continue;
        if(w.beside){lineBars[0].labels.push(w.text);continue;}
        if(!w.text){
          // a sign for jumping that stands by itself
          if((w.segno||w.coda)&&!w.below)barAt(w.x+sp*1.5).texts.push({kind:'marker',sym:w.segno?'segno':'coda',words:''});
          continue;
        }
        // "To" with the coda sign after it sends you to the coda, like the words "To Coda"
        const toCoda=w.coda&&/^to$/i.test(w.text),jump=toCoda||JUMP.test(w.text),tempo=/\u2669.*=\s*\d|=\s*\d{2,3}\b/.test(w.text)||w.note;
        // over the first system stand the title and the names too: they are large or far above
        if(n===0&&sys===systems[0]&&w.y<sys.top-sp*3.5&&!jump&&!tempo&&!w.bold&&!w.framed&&!SECTION.test(w.text))continue;
        if(n===0&&[sheet.title,...sheet.composer.split(' \u00b7 ')].includes(w.text))continue;
        if(!/\p{L}|\u2669/u.test(w.text))continue;
        if(w.below&&!w.mate&&!jump&&!COUNT.test(w.text))continue;
        if(jump){
          // words set against a barline may reach a little past it
          const bar=barAt(w.signX!==undefined&&w.end!==undefined?w.end-sp*1.5:w.right-sp);
          // "D.S. al Coda" with the coda sign past the barline: the sign marks where the coda begins
          const apart=w.coda&&/\bD\.?\s?[CS]\b|da capo|dal segno/i.test(w.text)&&w.signX>bar.right-sp*.4&&barAt(w.signX+sp)!==bar;
          if(apart)barAt(w.signX+sp).texts.push({kind:'marker',sym:'coda',words:''});
          bar.texts.push({kind:'jump',words:w.text,coda:w.coda&&!apart,segno:w.segno,after:toCoda});continue;
        }
        if(w.coda||w.segno)barAt(w.x+sp*1.5).texts.push({kind:'marker',sym:w.segno?'segno':'coda',words:''});
        const bar=barAt(w.x+sp*1.5);
        if(tempo)bar.texts.push({kind:'tempo',words:w.text});
        else if(!w.below&&(SECTION.test(w.text)||w.framed&&w.text.length<=16))bar.labels.push(w.text);
        else if(w.text.length<=60&&w.text.length>1&&!/^\s*(\d{1,2}[.)]\s*)+$/.test(w.text))bar.texts.push({kind:'text',words:w.text,below:w.below});
      }
      bars.push(...lineBars);
    }
  });
  return{bars,footer};
}

// the whole sheet as the app's chord chart needs it
function chartData(sheet){
  if(!sheet?.pages?.some(Boolean))return null;
  const{bars,footer}=readBars(sheet);
  const jazz=sheet.pages.some(p=>p&&p.page.els.some(e=>e.glyphs.some(g=>/MuseJazz/.test(g.base))));
  const first=sheet.pages.find(Boolean),width=first.page.width/(first.page.scale||1),top=first.model.staffs[0].top-first.model.staffs[0].sp*3.5;
  const under=wordsOf(first).find(w=>w.y<top&&!w.bold&&!w.circled&&w.text!==sheet.title&&!sheet.composer.includes(w.text)&&/\p{L}/u.test(w.text)&&Math.abs((w.x+w.right)/2-width/2)<width*.03);
  const loose=bars.some(b=>b.chords.length>Math.max(6,b.sig.n+2));
  // whatever else stands at the head of the page, so that the sheet can show the same as the notes
  const staffTop=first.model.staffs[0].top,known=new Set([sheet.title,...sheet.composer.split(' \u00b7 '),under?.text]);
  const extras=wordsOf(first).filter(w=>w.circled?w.y<staffTop&&/^\d{1,2}$/.test(w.text)
    :w.y<top&&!w.bold&&!w.framed&&!w.note&&/\p{L}/u.test(w.text)&&!SECTION.test(w.text)&&!JUMP.test(w.text)&&!known.has(w.text))
    .map(w=>{const mid=(w.x+w.right)/2/width;return{text:w.text,circle:w.circled,side:mid<.35?'left':mid>.65?'right':'mid'};});
  // how far down the page the music goes
  const height=first.page.height/(first.page.scale||1),sp=first.model.staffs[0].sp;
  const reach=sheet.pages.filter(Boolean).length>1?1:Math.min(1,(Math.max(...first.model.staffs.map(s=>s.bot))+sp*4)/height);
  return{bars,footer,jazz,loose,extras,reach,head:headOfPage(sheet),subtitle:under?under.text:'',german:sheet.naming.german,title:sheet.title,composer:sheet.composer,fifths:sheet.fifths,
    chords:sheet.chords,placed:bars.reduce((t,b)=>t+b.chords.length,0),doubtful:bars.filter(b=>b.chords.length>1&&!b.trusted).length};
}
if(typeof module!=='undefined')module.exports={chartData};
