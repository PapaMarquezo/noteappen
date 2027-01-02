// Transposes a MuseScore-made PDF on its own page: moves the notes, redraws keys, accidentals and chord letters.
const NAT=[0,2,4,5,7,9,11],LET='CDEFGAB';
const mod=(a,n)=>((a%n)+n)%n;
const code=g=>g.ch?g.ch.codePointAt(0):0;
const between=(v,a,b)=>v>=a&&v<=b;
const isHead=c=>between(c,0xE0A0,0xE0F4),isAcc=c=>between(c,0xE260,0xE264),isFlag=c=>between(c,0xE240,0xE24F);
const isDot=c=>c===0xE1E7,isRest=c=>between(c,0xE4E0,0xE4FF),isTime=c=>between(c,0xE080,0xE09F);
const isArt=c=>between(c,0xE4A0,0xE4C5)||between(c,0xE560,0xE5B5)||c===0xE0F5||c===0xE0F6||c===0xE26A||c===0xE26B||between(c,0xE880,0xE88A);
const CLEF={0xE050:32,0xE052:25,0xE053:39,0xE062:24,0xE064:17,0xE05C:28};
const ALTER={0xE260:-1,0xE261:0,0xE262:1,0xE263:2,0xE264:-2},GLYPH={'-2':'\uE264','-1':'\uE260',0:'\uE261',1:'\uE262',2:'\uE263'};
const SHARPS=[0,-3,1,-2,-5,-1,-4],FLATS=[-4,-1,-5,-2,-6,-3,-7];
const clefShift=d=>d===24||d===17?-2:d===28?-1:0;
const n2=v=>Math.round(v*100)/100;

const pointsOf=p=>p.segs.filter(s=>s.length>1).map(s=>[s.at(-2),s.at(-1)]);
function boxOf(el){
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;const add=(x,y)=>{if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;};
  for(const g of el.glyphs){add(g.x,g.y);add(g.x+g.w,g.y);}
  for(const p of el.paths)for(const s of p.segs)for(let i=1;i+1<s.length;i+=2)add(s[i],s[i+1]);
  return x1<x0?null:{x0,y0,x1,y1};
}
const straight=(p,axis)=>p.op==='S'&&p.segs.length===2&&p.segs[1][0]==='L'&&Math.abs(p.segs[0][axis]-p.segs[1][axis])<.5;

/* ---------- reading the page ---------- */
function analyse(page){
  const els=page.els,staffs=[],isStaff=new Set();
  els.forEach((el,i)=>{
    const h=el.paths.filter(p=>straight(p,2));
    if(h.length<5||h.length!==el.paths.length||el.glyphs.length)return;
    const rows=h.map(p=>({y:p.segs[0][2],x0:Math.min(p.segs[0][1],p.segs[1][1]),x1:Math.max(p.segs[0][1],p.segs[1][1]),w:p.width})).sort((a,b)=>a.y-b.y);
    for(let k=0;k+5<=rows.length;k+=5){
      const r=rows.slice(k,k+5),sp=(r[4].y-r[0].y)/4;
      if(sp<10||r.some((l,j)=>Math.abs(l.y-r[0].y-j*sp)>sp*.05))return;
      let st=staffs.find(s=>Math.abs(s.top-r[0].y)<sp*.2);
      if(!st)staffs.push(st={top:r[0].y,sp,x0:r[0].x0,x1:r[0].x1,lineW:r[0].w});
      st.x0=Math.min(st.x0,r[0].x0);st.x1=Math.max(st.x1,r[0].x1);isStaff.add(i);
    }
  });
  if(!staffs.length)return null;
  staffs.sort((a,b)=>a.top-b.top);
  for(const s of staffs){s.bot=s.top+4*s.sp;Object.assign(s,{slashes:[],notes:[],accs:[],clefs:[],bars:[],times:[],rests:[],dots:[],flags:[],arts:[],keys:[]});}
  const near=y=>{let best=null,d=1e9;for(const s of staffs){const dd=y<s.top?s.top-y:y>s.bot?y-s.bot:0;if(dd<d){d=dd;best=s;}}return best;};
  const step=(s,y)=>Math.round((s.top-y)/(s.sp/2));
  const isBar=new Set(),vlines=[],hlines=[],curves=[],polys=[];
  let unknown=0;
  els.forEach((el,i)=>{
    if(isStaff.has(i))return;
    el.glyphs.forEach((g,k)=>{
      const c=code(g);if(c<0xE000||c>0xF8FF||/Text/.test(g.base))return;
      const s=near(g.y),o={el:i,k,g,c,x:g.x,y:g.y,w:g.w,s,step:step(s,g.y),size:g.size/(s.sp*4)};
      if(isHead(c)||/Petaluma/.test(g.base)&&between(c,0xF4BC,0xF4BE))s.notes.push(o);else if(between(c,0xE100,0xE106))s.slashes.push(o);else if(isAcc(c))s.accs.push(o);else if(CLEF[c]!==undefined){o.topD=CLEF[c]-o.step;s.clefs.push(o);}
      else if(c>=0xF400&&/Leland|Bravura|Petaluma|MuseJazz/.test(g.base))unknown++; // an alternate shape we can't place
      else if(isTime(c))s.times.push(o);else if(isRest(c))s.rests.push(o);else if(isDot(c))s.dots.push(o);else if(isFlag(c))s.flags.push(o);else if(isArt(c))s.arts.push(o);
    });
    el.paths.forEach((p,k)=>{
      if(p.segs.some(q=>q[0]==='C')){curves.push({el:i,k,p});return;}
      if(straight(p,1)){
        const x=p.segs[0][1],y0=Math.min(p.segs[0][2],p.segs[1][2]),y1=Math.max(p.segs[0][2],p.segs[1][2]);
        const a=staffs.find(s=>Math.abs(y0-s.top)<s.sp*.15),b=staffs.find(s=>Math.abs(y1-s.bot)<s.sp*.15);
        if(a&&b){isBar.add(i);for(const s of staffs)if(s.top>=a.top&&s.top<=b.top&&x>s.x0-s.sp&&x<s.x1+s.sp)s.bars.push(x);}
        else vlines.push({el:i,k,x,y0,y1,w:p.width,dash:p.dash});
      }else if(straight(p,2)){
        const y=p.segs[0][2],x0=Math.min(p.segs[0][1],p.segs[1][1]),x1=Math.max(p.segs[0][1],p.segs[1][1]);
        hlines.push({el:i,k,x0,x1,y,w:p.width,dash:p.dash});
      }else if(p.op[0]==='f'&&p.segs.length===6&&p.segs[5][0]==='h'){
        const pts=pointsOf(p);if(Math.abs(pts[0][0]-pts[3][0])<1&&Math.abs(pts[1][0]-pts[2][0])<1)polys.push({el:i,k,p,pts});
      }
    });
  });
  for(const s of staffs){
    for(const list of[s.notes,s.accs,s.clefs,s.times,s.rests])list.sort((a,b)=>a.x-b.x);
    s.bars.sort((a,b)=>a-b);
  }
  // accidentals: a run that follows a clef or a barline, with no note right after it, is a key signature
  for(const s of staffs){
    const sp=s.sp,runs=[];
    for(const a of s.accs){const r=runs.at(-1);if(r&&a.x-r.at(-1).x<sp*1.75)r.push(a);else runs.push([a]);}
    const direct=a=>s.notes.find(n=>n.step===a.step&&n.x>a.x&&n.x-a.x<=sp*2.3*n.size);
    for(const run of runs){
      const first=run[0],clef=s.clefs.filter(c=>c.x<first.x).at(-1),bar=s.bars.filter(b=>b<first.x).at(-1);
      const after=clef&&first.x-clef.x<sp*4.8||bar!==undefined&&first.x-bar<sp*2.5;
      if(after&&!direct(run.at(-1)))s.keys.push({accs:run,x:first.x,fifths:run.reduce((t,a)=>t+ALTER[a.c],0),start:!!(clef&&first.x-clef.x<sp*4.8)});
      else for(const a of run){a.note=direct(a)||s.notes.find(n=>n.step===a.step&&n.x>a.x&&n.x-a.x<=sp*5);}
    }
    s.startKey=s.keys.find(k=>k.start);
    s.fifths=s.startKey?s.startKey.fifths:0;
  }
  // a line with no key signature after one that had it: the signature is hidden, and stays hidden
  let before=0;
  for(const s of staffs){
    if(!s.startKey&&before){s.hidden=true;s.fifths=before;}
    before=s.keys.length?s.keys.at(-1).fifths:s.fifths;
  }
  return{unknown,staffs,isStaff,isBar,vlines,hlines,curves,polys,near,step};
}

/* ---------- chords ---------- */
const CHORD=/^\(?([A-H])([#b\u266d\u266f]?)((?:(?!\/[A-H])[^\s])*)(?:\/([A-H])([#b\u266d\u266f]?))?\)?$/;
const SUFFIX=/^(?:maj|ma|min|mi|m|M|dim|aug|sus|add|omit|no|alt|[\d+\-–()°øo^,.\/#b\u266d\u266f\u00b0\u00f8\u0394\u25b3\u2206\ue000-\uf8ff])*$/;
const BASS=/^\/[A-H][#b\u266d\u266f]?$/;
const ACC={'#':1,'\u266f':1,b:-1,'\u266d':-1,'':0};
const fontOf=g=>g.base.replace(/^[A-Z]{6}\+/,'');
// words that may stand on the same line as an alternative chord without making it a line of lyrics
const BESIDE=/^(\(?\d+\.?|gang|x\d+|\d+x|siste|last|time|x|\d+nd|\d+st|\d+rd|\d+th|:|\)|\()[.:)]*$/i;
function chordsOf(page,model){
  const out=[],below=[];
  page.els.forEach((el,i)=>{
    if(!el.glyphs.length||el.glyphs.some(g=>/Leland|Bravura$|MuseJazz$/.test(g.base)))return;
    // brackets round an optional chord stand a little apart from it
    const text=el.glyphs.map(g=>g.ch).join('').replace(/^\(\s+/,'(').replace(/\s+\)$/,')'),m=text.match(CHORD);
    if(!m&&!BASS.test(text)||/Italic|Bold/.test(el.glyphs[0].base))return;
    const s=model.near(el.glyphs[0].y),y=el.glyphs[0].y;
    const under=y>s.bot&&y<s.bot+s.sp*9;
    if(!under&&(y>s.top||y<s.top-s.sp*12))return;
    // the whole rest of the word must be chord writing, so "Coda" and "Bro" stay words
    if(m&&(!SUFFIX.test(m[3])||/[.,]$/.test(text)))return;
    (under?below:out).push({el:i,text,x:el.glyphs[0].x,y,s,pre:[],post:[]});
  });
  // Under the staff an alternative chord may be written. It is told from the words sung there by being set as the
  // chords over the staff are; where words are set the same way, its line may not hold any of them.
  const first=c=>page.els[c.el].glyphs[0];
  const lyricLine=c=>page.els.some((el,i)=>{
    const g=el.glyphs[0];if(!g||i===c.el||/Leland|Bravura$|MuseJazz$/.test(g.base)||Math.abs(g.y-c.y)>c.s.sp*.6||model.near(g.y)!==c.s)return false;
    if(below.some(o=>o.el===i))return false;
    const word=el.glyphs.map(o=>o.ch).join('').trim();
    return /\p{L}|-/u.test(word)&&!word.split(/\s+/).every(w=>BESIDE.test(w));
  });
  const wordFonts=new Set(page.els.filter((el,i)=>el.glyphs.length&&!below.some(o=>o.el===i)&&/\p{Ll}{2}/u.test(el.glyphs.map(o=>o.ch).join(''))
    &&el.glyphs[0].y>model.near(el.glyphs[0].y).bot).map(el=>fontOf(el.glyphs[0])));
  const over=[...out];
  for(const c of below){
    const f=first(c);
    if(!over.some(o=>fontOf(first(o))===fontOf(f)&&Math.abs(first(o).size-f.size)<f.size*.2))continue;
    if(wordFonts.has(fontOf(f))&&lyricLine(c))continue;
    out.push({...c,below:true});
  }
  bracketsOf(page,model,out);
  return out;
}
// Jazz chord fonts draw the brackets as signs of their own. Each one belongs to the chord beside it, so that it
// is read with the name and moves with it.
const BRACKET={'\ue875':'(','\ue876':')','\ue879':'(','\ue87a':')','(':'(',')':')'};
const rightOf=(page,c)=>Math.max(...page.els[c.el].glyphs.map(g=>g.x+g.w));
function bracketsOf(page,model,chords){
  page.els.forEach((el,i)=>{
    if(!el.glyphs.length||!el.glyphs.every(g=>BRACKET[g.ch]))return;
    for(const g of el.glyphs){
      const side=BRACKET[g.ch],sp=model.near(g.y).sp;
      const apart=c=>side==='('?c.x-(g.x+g.w):g.x-rightOf(page,c);
      const c=chords.filter(c=>Math.abs(c.y-g.y)<sp*.8&&apart(c)>-sp*.7&&apart(c)<sp*1.5).sort((a,b)=>apart(a)-apart(b))[0];
      if(!c)continue;
      if(side==='('){c.pre.push(i);c.text='('+c.text;}else{c.post.push(i);c.text+=')';}
    }
  });
}
function rootsIn(glyphs){   // where the root and the bass note sit in the run
  const spots=[{at:glyphs.findIndex(g=>/^[A-H]$/.test(g.ch)),len:1}];
  glyphs.forEach((g,i)=>{if(g.ch==='/'&&/^[A-H]$/.test(glyphs[i+1]?.ch||''))spots.push({at:i+1,len:1});});
  for(const s of spots)if(/^[#b\u266d\u266f]$/.test(glyphs[s.at+1]?.ch||''))s.len=2;
  return spots;
}
function namingOf(chords,fifths){
  const all=chords.flatMap(c=>[...c.text.matchAll(/(?:^\(?|\/)([A-H])([#b\u266d\u266f]?)/g)].map(m=>[m[1],ACC[m[2]]]));
  const h=all.some(a=>a[0]==='H'),bb=all.some(a=>a[0]==='B'&&a[1]===-1),plain=all.some(a=>a[0]==='B'&&!a[1]);
  const german=h||!bb&&(!plain||fifths<0);
  // readB: a bare B stands for B flat. It is written bare only where the sheet itself does so.
  const readB=german&&!bb;
  return{german,flat:!(readB&&plain),readB};
}
function moveName(letter,acc,iv,naming,fifths){
  let l=letter==='H'?6:LET.indexOf(letter),a=acc;
  if(letter==='B'&&naming.readB&&!acc)a=-1;
  const d=l+iv.k;let nl=mod(d,7),na=a+iv.s-(NAT[nl]+12*Math.floor(d/7)-NAT[l]);
  // no double sharps or flats, and E#, B#, Fb and Cb only where the key itself has them: as on the chord sheet
  const tpc=()=>[14,16,18,13,15,17,19][nl]+7*na;
  const odd=()=>Math.abs(na)>1||[6,7,25,26].includes(tpc())&&(tpc()<13+fifths||tpc()>19+fifths);
  if(odd()){
    const pc=mod(NAT[nl]+na,12),plain=NAT.indexOf(pc);
    if(plain>=0){nl=plain;na=0;}else{const up=fifths>=0;nl=NAT.indexOf(mod(pc+(up?-1:1),12));na=up?1:-1;}
  }
  if(naming.german&&nl===6&&na>=0)return{letter:'H',acc:na};
  if(naming.german&&!naming.flat&&nl===6&&na===-1)return{letter:'B',acc:0};
  return{letter:LET[nl],acc:na};
}

/* ---------- the interval ---------- */
function interval(df,down){
  let s=mod(7*df,12),k=Math.round((7*s-df)/12);
  if(down){s-=12;k-=7;}
  return{s,k};
}
const ledgers=step=>step>=2?Math.floor(step/2):step<=-10?Math.floor((-step-8)/2):0;
// The nearest way there, as a player expects; the other way only when the nearest one piles up ledger lines.
// octave: -1, 0 or 1, the player's own wish on top of that. above: the player reads above what sounds (an E♭ instrument).
function chooseInterval(model,df,octave=0,above=false){
  const up=interval(df,false),dn=interval(df,true);
  const cost=iv=>model.staffs.reduce((t,s)=>t+s.notes.reduce((u,n)=>u+Math.max(0,ledgers(n.step+iv.k)-1)**2,0),0);
  let pick={s:0,k:0};
  if(df&&above)pick=up.s>=10?dn:up;
  else if(df){
    const[near,far]=Math.abs(up.s)<=Math.abs(dn.s)?[up,dn]:[dn,up];
    const a=cost(near),b=cost(far);
    pick=Math.abs(near.s)===6?(b<a?far:near):a>b*2+4?far:near;
  }
  return{s:pick.s+12*octave,k:pick.k+7*octave};
}

/* ---------- writing ---------- */
function outline(set,ch,x,y,size,colour='0 0 0'){
  const g=set.g[ch];if(!g)return'';
  const k=size/set.upm,t=g[1].split(' '),out=[];let nums=[];
  for(const v of t){
    if(v==='m'||v==='l'||v==='c'){const p=[];for(let i=0;i<nums.length;i+=2)p.push(n2(x+nums[i]*k),n2(y-nums[i+1]*k));out.push(p.join(' ')+' '+v);nums=[];}
    else if(v==='h')out.push('h');else nums.push(+v);
  }
  return out.length?`q ${colour} rg ${out.join(' ')} f Q\n`:'';
}
const advance=(set,ch,size)=>(set.g[ch]?set.g[ch][0]:500)*size/set.upm;
function pathOps(p,T){
  const out=[];
  for(const s of p.segs){
    if(s[0]==='h'){out.push('h');continue;}
    const c=[];for(let i=1;i+1<s.length;i+=2){const[x,y]=T(s[i],s[i+1]);c.push(n2(x),n2(y));}
    out.push(c.join(' ')+' '+{M:'m',L:'l',C:'c'}[s[0]]);
  }
  const dash=p.dash?p.dash:'[]';
  return`q 0 0 0 RG 0 0 0 rg ${n2(p.width)} w ${p.op==='S'?2:1} J ${p.op==='S'?2:1} j ${dash.replace(/,/g,' ')} 0 d ${out.join(' ')} ${p.op} Q\n`;
}
const line=(x0,y0,x1,y1,w)=>`q 0 0 0 RG ${n2(w)} w 0 J [] 0 d ${n2(x0)} ${n2(y0)} m ${n2(x1)} ${n2(y1)} l S Q\n`;

/* ---------- chords you have corrected: written whole, in blue on screen and plain in a saved file ---------- */
const BLUE='0.122 0.353 0.651';
const WHOLE=/^(\()?(?:([A-H])([#b\u266d\u266f]?))?(.*?)(?:\/([A-H])([#b\u266d\u266f]?))?(\))?$/;
// B or H as it is to be called in the naming asked for; null where it already is
function renamed(letter,acc,naming){
  if(letter!=='B'&&letter!=='H')return null;
  const a=letter==='B'&&naming.readB&&!acc?-1:acc;
  const to=a>=0?{letter:naming.german?'H':'B',acc:a}:naming.german&&!naming.flat&&a===-1?{letter:'B',acc:0}:{letter:'B',acc:a};
  return to.letter===letter&&to.acc===acc?null:to;
}
const renameWhole=(name,naming)=>{
  const m=name.match(WHOLE),part=(l,a)=>{if(!l)return'';const to=renamed(l,ACC[a||''],naming);return to?to.letter+(to.acc>0?'\u266f'.repeat(to.acc):'\u266d'.repeat(-to.acc)):l+(a||'');};
  return(m[1]||'')+part(m[2],m[3])+m[4]+(m[5]?'/'+part(m[5],m[6]):'')+(m[7]||'');
};
// One chord with its root and bass written anew and the rest copied. call(letter,acc) gives the new name of one,
// or null to leave it as it stands.
function lettered(g,x0,glyphs,call){
  let dx=0,ops='',i=0,changed=false;const spots=rootsIn(g);
  const text=base=>glyphs[/MuseJazz/.test(base)?'MuseJazzText':'Edwin'];
  while(i<g.length){
    const spot=spots.find(q=>q.at===i),old=spot&&g.slice(i,i+spot.len),name=spot&&call(old[0].ch,ACC[old[1]&&spot.len===2?old[1].ch:'']);
    if(!name){ops+=`BT 0 0 0 rg /${g[i].font} ${n2(g[i].size)} Tf 1 0 0 -1 ${n2(g[i].x+dx+x0)} ${n2(g[i].y)} Tm <${g[i].gid.toString(16).padStart(4,'0')}> Tj ET\n`;i++;continue;}
    const set=text(old[0].base);changed=true;
    let at=old[0].x+dx+x0;
    ops+=outline(set,name.letter,at,old[0].y,old[0].size);at+=advance(set,name.letter,old[0].size);
    if(name.acc){
      const ch=name.acc>0?'\u266f':'\u266d',size=spot.len===2?old[1].size:old[0].size,y=spot.len===2?old[1].y:old[0].y;
      ops+=outline(set,ch,at,y,size);at+=advance(set,ch,size);
    }
    const last=old.at(-1);dx=at-x0-(last.x+last.w);i+=spot.len;
  }
  const last=g.at(-1);
  return{ops,changed,end:last.x+last.w+dx+x0};
}
// a name moved from the key of the file to the one on screen
function moveWhole(name,sec,naming){
  const m=name.match(WHOLE),part=(l,a)=>{if(!l)return'';const to=moveName(l,ACC[a||''],sec,naming,sec.f1);return to.letter+(to.acc>0?'\u266f'.repeat(to.acc):'\u266d'.repeat(-to.acc));};
  return(m[1]||'')+part(m[2],m[3])+m[4]+(m[5]?'/'+part(m[5],m[6]):'')+(m[7]||'');
}
// superscripts: does the sheet raise what follows the letter? (Sibelius draws it raised within its own letters)
const raisedOn=(page,chords)=>page.supers||chords.some(c=>{const g=page.els[c.el].glyphs;return g.some(o=>o.y<g[0].y-g[0].size*.15||o.size<g[0].size*.8);});
function writeChord(set,name,x,y,size,sup,colour){
  const m=name.match(WHOLE);let at=x,ops='';
  const put=(text,k=1,up=0)=>{
    for(const ch of text){
      const sz=size*k,yy=y-size*up;
      if(set.g[ch]){ops+=outline(set,ch,at,yy,sz,colour);at+=advance(set,ch,sz);}
      else if(/[\u25b3\u2206\u0394^]/.test(ch)){ // the triangle for maj7
        ops+=`q ${colour} RG ${n2(sz*.07)} w 0 J 0 j [] 0 d ${n2(at+sz*.05)} ${n2(yy)} m ${n2(at+sz*.57)} ${n2(yy)} l ${n2(at+sz*.31)} ${n2(yy-sz*.55)} l h S Q\n`;at+=sz*.64;}
    }
  };
  if(m[1])put('(');
  if(m[2]){put(m[2]);if(m[3])put(/[#\u266f]/.test(m[3])?'\u266f':'\u266d',.85,.08);}
  let rest=m[4].replace(/b(?=\d)/g,'\u266d').replace(/#/g,'\u266f');
  const minor=rest.match(/^m(?!aj)/);
  if(minor){put('m');rest=rest.slice(1);}
  if(sup)put(rest,.72,.33);else put(rest);
  if(m[5]){put('/');put(m[5]);if(m[6])put(/[#\u266f]/.test(m[6])?'\u266f':'\u266d',.85,.08);}
  if(m[7])put(')');
  return{ops,width:at-x};
}
const dotted=(x,x1,y,sp)=>`q ${BLUE} RG ${n2(sp*.22)} w 0 J [${n2(sp*.22)} ${n2(sp*.3)}] 0 d ${n2(x)} ${n2(y+sp*.6)} m ${n2(x1)} ${n2(y+sp*.6)} l S Q\n`;
// a chord taken away leaves a blue dot on screen
const dot=(x,y,r)=>{const k=r*.5523,p=(a,b)=>`${n2(x+a)} ${n2(y+b)}`;
  return`q ${BLUE} rg ${p(r,0)} m ${p(r,k)} ${p(k,r)} ${p(0,r)} c ${p(-k,r)} ${p(-r,k)} ${p(-r,0)} c ${p(-r,-k)} ${p(-k,-r)} ${p(0,-r)} c ${p(k,-r)} ${p(r,-k)} ${p(r,0)} c f Q\n`;};
// the writing for one corrected chord: fix.name in the key of the file, moved by sec when the page is transposed
function corrected(set,fix,x,y,size,s,sup,opt,sec){
  if(fix===null||fix.name===null)return{ops:opt.plain?'':dot(x+s.sp*.6,y-s.sp*.7,s.sp*.38),width:0};
  const w=writeChord(set,sec?moveWhole(fix.name,sec,opt.naming):opt.rename?renameWhole(fix.name,opt.naming):fix.name,x,y,size,sup,opt.plain?'0 0 0':BLUE);
  return{ops:w.ops+(opt.plain?'':dotted(x,x+w.width,y,s.sp)),width:w.width};
}
function splice(page,out,extra){
  const els=page.els;let src='',at=0;
  els.forEach((el,i)=>{if(!out.has(i))return;src+=page.src.slice(at,el.s)+out.get(i);at=el.e;});
  const tail=page.src.slice(at);
  // the new drawing goes in while the page's own coordinate system is still in force
  const last=Math.max(0,els.at(-1).e-at);
  return src+tail.slice(0,last)+'\n'+extra.join('')+tail.slice(last);
}
const chordSet=(glyphs,page)=>glyphs[page.els.some(e=>e.glyphs.some(g=>/MuseJazz/.test(g.base)))?'MuseJazzText':'Edwin'];
// Chords that would run into each other make room. With "mine" set, only where a corrected chord is involved.
// A chord written above another (an alternative) is not in its way.
function makeRoom(room,staffs,chordEl,mine){
  for(const s of staffs){
    const all=room.filter(r=>r.c.s===s).sort((a,b)=>a.x0-b.x0),gap=s.sp*.55,rows=[];
    for(const r of all){
      let row=rows.find(o=>Math.abs(o.y-r.y)<s.sp*1.5);
      if(!row)rows.push(row={y:r.y,list:[]});
      row.list.push(r);
    }
    for(const{list}of rows)for(let i=1;i<list.length;i++){
      const prev=list[i-1],r=list[i];
      let need=prev.x1+prev.push+gap-r.x0;if(need<=0||mine&&!prev.mine&&!r.mine)continue;
      // first the one before steps left, as far as it has room; then this one steps right
      const free=prev.x0+prev.push-(i>1?list[i-2].x1+list[i-2].push+gap:s.x0),left=Math.max(0,Math.min(need,free,s.sp*1.6));
      prev.push-=left;r.push+=need-left;r.mine=true;
    }
    for(const r of all)if(r.push)for(const el of[r.c.el,...(r.c.pre||[]),...(r.c.post||[])])
      if(chordEl.get(el))chordEl.set(el,`q 1 0 0 1 ${n2(r.push)} 0 cm\n${chordEl.get(el)}Q\n`);
  }
}
const slid=(page,i,dx)=>{const src=page.src.slice(page.els[i].s,page.els[i].e);return dx?`q 1 0 0 1 ${n2(dx)} 0 cm\n${src}\nQ\n`:src+'\n';};
// Brackets that stand apart from a chord's name: they follow its two ends. left and right say how far each end
// has moved; a name written anew with brackets of its own, or taken away, takes the old ones with it.
function sideBrackets(page,c,chordEl,left,right,gone){
  const beside=(list,side)=>{for(const i of list)chordEl.set(i,gone?'':slid(page,i,side));};
  beside(c.pre,left);beside(c.post,right);
}
// how far a chord reaches, brackets and all
const spanOf=(page,c)=>{const g=[c.el,...c.pre,...c.post].flatMap(i=>page.els[i].glyphs);return[Math.min(...g.map(o=>o.x)),Math.max(...g.map(o=>o.x+o.w))];};
// The page is not moved: only the corrections, and B or H where another naming is asked for
function correctPage(page,model,opt){
  const chords=chordsOf(page,model),set=opt.fixes&&chordSet(opt.glyphs,page),sup=opt.fixes&&raisedOn(page,chords),chordEl=new Map(),room=[],extra=[],added=[];
  for(const c of chords){
    const g=page.els[c.el].glyphs,el=page.els[c.el],mine=!!opt.fixes?.swap.has(c.el);
    const end=rightOf(page,c),[from,to]=spanOf(page,c);
    let width=end-g[0].x,anew=mine,grown=0;
    if(mine){
      const fix=opt.fixes.swap.get(c.el),w=corrected(set,fix,g[0].x,g[0].y,g[0].size,c.s,sup,opt);
      const gone=!fix?.name||fix.name.includes('(')||fix.name.includes(')');
      chordEl.set(c.el,w.ops);width=w.width;grown=g[0].x+w.width-end;
      sideBrackets(page,c,chordEl,0,grown,gone);
    }else{
      const other=opt.rename&&lettered(g,0,opt.glyphs,(l,a)=>renamed(l,a,opt.naming));
      if(other?.changed){chordEl.set(c.el,other.ops);width=other.end-g[0].x;grown=other.end-end;anew=true;}
      else chordEl.set(c.el,page.src.slice(el.s,el.e)+'\n');
      sideBrackets(page,c,chordEl,0,grown,false);
    }
    if(width)room.push({c,y:c.y,x0:from,x1:Math.max(g[0].x+width,to+grown),push:0,mine:anew});
  }
  (opt.fixes?.add||[]).forEach((a,i)=>{
    const id='add'+i,w=corrected(set,a,a.x,a.y,a.size,a.s,sup,opt);
    added.push(id);chordEl.set(id,w.ops);room.push({c:{el:id,s:a.s},y:a.y,x0:a.x,x1:a.x+w.width,push:0,mine:true});
  });
  makeRoom(room,model.staffs,chordEl,true);
  const out=new Map();
  for(const c of chords)for(const i of[c.el,...c.pre,...c.post])if(chordEl.get(i)!==page.src.slice(page.els[i].s,page.els[i].e)+'\n')out.set(i,chordEl.get(i));
  for(const id of added)extra.push(chordEl.get(id));
  return{src:splice(page,out,extra)};
}

/* ---------- transposing one page ---------- */
function transposePage(page,model,opt){
  const{glyphs,df,iv,naming}=opt,els=page.els,{staffs,isStaff,isBar,vlines,hlines,curves,polys,near}=model;
  const family=els.some(e=>e.glyphs.some(g=>g.base==='MuseJazz'))?'MuseJazz':'Leland',music=glyphs[family];
  const text=base=>glyphs[/MuseJazz/.test(base)?'MuseJazzText':'Edwin'];
  const out=new Map(),extra=[],warn=[];

  // key changes in reading order; a section that would get more than six signs is respelled
  const wrap=(f0,main)=>{let d=df;const max=main?7:6;while(f0+d>max)d-=12;while(f0+d<-max)d+=12;if(d===df)return{df:d,...iv,f0,f1:f0+d};
    const p=[-1,0,1].flatMap(o=>[interval(d,false),interval(d,true)].map(q=>({s:q.s+12*o,k:q.k+7*o}))).sort((a,b)=>Math.abs(a.s-iv.s)-Math.abs(b.s-iv.s))[0];return{df:d,...p,f0,f1:f0+d};};
  for(const s of staffs){
    s.sections=[{x:-1e9,...wrap(s.fifths,s.fifths===opt.first)}];
    for(const key of s.keys)if(!key.start)s.sections.push({x:key.x,...wrap(key.fifths)});
    s.sec=x=>s.sections.filter(q=>q.x<=x).at(-1);
    s.shift=x=>-s.sec(x).k*s.sp/2;
    s.topD=x=>(s.clefs.filter(c=>c.x<=x).at(-1)||s.clefs[0]||{topD:38}).topD;
  }

  /* key signatures, and room for them */
  const mapX=(s,x,atKey)=>{
    const m=s.map;if(!m||x<m.blocks[0].x)return x;
    let was=m.blocks[0].x,now=was;
    for(const b of m.blocks){
      if(x<b.x)break;
      now+=(b.x-was)*m.f;
      if(x<=b.x+b.old+1)return atKey&&x===b.x?now:now+(x-b.x)+b.grow;
      now+=b.old+b.grow;was=b.x+b.old;
    }
    return x>=s.x1-1?x:now+(x-was)*m.f;
  };
  const drawKey=(s,x,n,cancel,size)=>{
    const sp=s.sp,shift=clefShift(CLEF[(s.clefs.filter(c=>c.x<=x).at(-1)||s.clefs[0]||{c:0xE050}).c]);
    const items=[];
    if(!n&&cancel)for(let i=0;i<Math.abs(cancel);i++)items.push(['\uE261',(cancel>0?SHARPS:FLATS)[i]]);
    for(let i=0;i<Math.abs(n);i++)items.push([n>0?'\uE262':'\uE260',(n>0?SHARPS:FLATS)[i]]);
    let ops='',at=x;
    for(const[ch,st]of items){ops+=outline(music,ch,at,s.top-(st+shift)*sp/2,size);at+=advance(music,ch,size)+sp*.08;}
    return{ops,width:at-x};
  };
  let runningNew=staffs[0].sections[0].f1;
  for(const s of staffs){
    const sp=s.sp,size=sp*4;
    const list=[...s.keys];
    if(!s.startKey&&!s.hidden)list.unshift({accs:[],x:(s.clefs[0]?s.clefs[0].x+sp*3.4:s.x0+sp*.5),fifths:0,start:true});
    const blocks=[];
    for(const key of list){
      const sec=key.start?s.sections[0]:s.sec(key.x),cancel=key.start?0:runningNew;
      runningNew=sec.f1;
      const drawn=drawKey(s,key.x,sec.f1,cancel,size);
      const old=key.accs.length?key.accs.at(-1).x+key.accs.at(-1).w-key.x:0;
      let grow=drawn.width-old-(key.accs.length?sp*.08:0);
      if(!key.accs.length&&drawn.width)grow=drawn.width+sp*.6;
      for(const a of key.accs)out.set(a.el,'');
      // a time signature right after the key belongs to the same block
      const times=key.start?s.times.filter(t=>t.x>key.x&&t.x-key.x<sp*14):[];
      const end=times.length?Math.max(...times.map(t=>t.x+t.w)):key.x+Math.max(old,0);
      blocks.push({x:key.x,old:end-key.x,grow,key,sec,cancel});
    }
    // the rest of the line is evenly squeezed or spread to make up for the keys
    if(blocks.some(b=>Math.abs(b.grow)>sp*.05)){
      const from=blocks[0].x,flex=s.x1-from-blocks.reduce((t,b)=>t+b.old,0),grown=blocks.reduce((t,b)=>t+b.grow,0);
      s.map={blocks,f:Math.max(.6,(flex-grown)/flex)};
    }
    for(const b of blocks)extra.push(drawKey(s,mapX(s,b.x,true),b.sec.f1,b.cancel,size).ops);
  }
  /* what moves up or down with the notes */
  const paths=new Map(),marks=new Map(); // element -> part -> new segments / new glyph place
  const setPath=(o,segs)=>{if(!paths.has(o.el))paths.set(o.el,new Map());paths.get(o.el).set(o.k,segs);};
  const setMark=(o,v)=>{if(!marks.has(o.el))marks.set(o.el,new Map());marks.get(o.el).set(o.k,v);};
  const shifted=(segs,f)=>segs.map(q=>{if(q[0]==='h')return q;const r=[q[0]];for(let i=1;i+1<q.length;i+=2)r.push(...f(q[i],q[i+1]));return r;});
  const lower=(o,dy)=>setPath(o,shifted(o.p.segs,(x,y)=>[x,y+dy]));
  const removed=new Set();  // 'el:path'

  const units=[],stemOf=new Map(),accents=[]; // accents and the like, where they end up

  for(const s of staffs){
    const sp=s.sp;
    // stems, and the notes each of them carries
    s.stems=[];
    for(const v of vlines){
      if(v.dash||near((v.y0+v.y1)/2)!==s)continue;
      const on=n=>n.y>v.y0-sp*.7&&n.y<v.y1+sp*.7;
      const right=s.notes.filter(n=>on(n)&&Math.abs(v.x-(n.x+n.w))<sp*.3*n.size),left=s.notes.filter(n=>on(n)&&Math.abs(v.x-n.x)<sp*.3*n.size);
      const notes=right.length?right:left;if(!notes.length)continue;
      const up=!!right.length;
      s.stems.push({...v,notes,up,both:!!(right.length&&left.length),end:up?v.y0:v.y1,p:els[v.el].paths[v.k]});
    }
    const slashStems=vlines.filter(v=>s.slashes.some(n=>n.y>v.y0-sp*1.2&&n.y<v.y1+sp*1.2&&(Math.abs(v.x-(n.x+n.w))<sp*.3||Math.abs(v.x-n.x)<sp*.3)));
    const beams=polys.filter(b=>near(b.pts[0][1])===s&&!slashStems.some(v=>{const x0=Math.min(b.pts[0][0],b.pts[1][0]),x1=Math.max(b.pts[0][0],b.pts[1][0]);return v.x>x0-sp*.2&&v.x<x1+sp*.2&&b.pts[0][1]>v.y0-sp*2&&b.pts[0][1]<v.y1+sp*2;})).map(b=>{
      const[a,c]=[b.pts[0],b.pts[1]],m=(c[1]-a[1])/(c[0]-a[0]||1);
      return{...b,m,x0:a[0],x1:c[0],top:x=>a[1]+m*(x-a[0]),thick:b.pts[3][1]-a[1]};
    });
    // stems that share a beam belong together
    const root=new Map(),find=o=>{while(root.get(o))o=root.get(o);return o;},join=(a,b)=>{const x=find(a),y=find(b);if(x!==y)root.set(x,y);};
    for(const b of beams)for(const t of s.stems)if(t.x>b.x0-sp*.2&&t.x<b.x1+sp*.2&&t.end>b.top(t.x)-sp*1.6&&t.end<b.top(t.x)+b.thick+sp*1.6)join(b,t);
    const groups=new Map();
    for(const o of[...s.stems,...beams]){const r=find(o);if(!groups.has(r))groups.set(r,{s,stems:[],beams:[]});groups.get(r)[o.pts?'beams':'stems'].push(o);}
    units.push(...groups.values());
  }
  // the usual stem direction: away from the note that lies farthest from the middle line
  const usualUp=steps=>Math.max(...steps)+4<-4-Math.min(...steps);
  // two voices at the same spot: their directions are chosen, and stay
  const twoVoices=u=>u.stems.some(t=>t.notes.some(n=>units.some(v=>v!==u&&v.s===u.s&&v.stems.some(q=>q.up!==t.up&&q.notes.some(m=>Math.abs(m.x-n.x)<u.s.sp*1.2)))));
  for(const u of units){
    const s=u.s,sp=s.sp,notes=u.stems.flatMap(t=>t.notes);
    if(!u.stems.length){for(const b of u.beams)lower(b,s.shift(b.x0));continue;}
    const k=s.sec(u.stems[0].x).k,dy=s.shift(u.stems[0].x),was=u.stems[0].up;
    const steps=notes.map(n=>n.step),will=usualUp(steps.map(v=>v+k));
    const flip=k&&u.stems.every(t=>t.up===was&&!t.both)&&usualUp(steps)===was&&will!==was&&!twoVoices(u);
    u.flipped=!!flip;
    for(const t of u.stems)for(const n of t.notes)stemOf.set(n,u);
    const flagOf=t=>s.flags.find(f=>Math.abs(f.x-t.x)<sp*.4&&Math.abs(f.y-t.end)<sp*1.2);
    if(!flip){
      for(const t of u.stems){
        lower(t,dy);
        const f=flagOf(t);if(f)setMark(f,{dy});
      }
      for(const b of u.beams)lower(b,dy);
      continue;
    }
    const up=!was,mid=s.top+2*sp,size=notes[0].size;
    const info=u.stems.map(t=>{
      const n=t.notes[0],off=was?n.x+n.w-t.x:t.x-n.x,x=up?n.x+n.w-off:n.x+off;
      const ys=t.notes.map(n=>n.y+dy),hi=Math.min(...ys),lo=Math.max(...ys);
      const attach=Math.min(...t.notes.map(n=>Math.abs((was?t.y1:t.y0)-(was?Math.max(...t.notes.map(q=>q.y)):Math.min(...t.notes.map(q=>q.y))))));
      return{t,x,hi,lo,from:up?lo-attach:hi+attach,len:Math.abs(t.end-(was?Math.min(...t.notes.map(q=>q.y)):Math.max(...t.notes.map(q=>q.y))))};
    });
    let endAt;
    if(u.beams.length){
      const m=u.beams[0].m,need=Math.max(sp*3*size,Math.min(sp*3.5*size,...info.map(i=>i.len)));
      const c=up?Math.min(...info.map(i=>Math.min(i.hi-need,mid)-m*i.x)):Math.max(...info.map(i=>Math.max(i.lo+need,mid)-m*i.x));
      endAt=x=>c+m*x;
      // the old primary beam is the one farthest from the heads
      const outer=b=>was?b.top(info[0].t.x):-(b.top(info[0].t.x)+b.thick);
      const first=u.beams.reduce((a,b)=>outer(b)<outer(a)?b:a);
      const ref=x=>first.top(x)+(was?0:first.thick),dx=info[0].x-info[0].t.x;
      for(const b of u.beams)setPath(b,shifted(b.p.segs,(x,y)=>[x+dx,endAt(x+dx)-(y-ref(x))]));
    }
    for(const i of info){
      const end=u.beams.length?endAt(i.x):up?Math.min(i.hi-sp*3.5*size,mid):Math.max(i.lo+sp*3.5*size,mid);
      setPath(i.t,[['M',i.x,i.from],['L',i.x,end]]);
      const f=flagOf(i.t);
      if(f){
        const c=f.c%2===0?f.c+1:f.c-1,ch=String.fromCharCode(c);
        setMark(f,{ops:(x0,y0)=>outline(music,ch,i.x+(f.x-i.t.x)+x0,end-(f.y-i.t.end)+y0,f.g.size)});
      }
    }
  }
  // beams and stems left over (none expected) and the note heads
  for(const s of staffs){
    const sp=s.sp;
    for(const n of s.notes)setMark(n,{dy:s.shift(n.x)});
    for(const a of s.accs){
      if(!a.note)continue;
      const sec=s.sec(a.note.x),d=s.topD(a.x)+a.step,l=mod(d,7),d2=d+sec.k;
      const alter=ALTER[a.c]+sec.s-((NAT[mod(d2,7)]+12*Math.floor(d2/7))-(NAT[l]+12*Math.floor(d/7)));
      const dy=s.shift(a.note.x),ch=GLYPH[Math.max(-2,Math.min(2,alter))];
      if(ch.codePointAt(0)===a.c)setMark(a,{dy});
      else{const size=a.g.size;setMark(a,{ops:(x0,y0)=>outline(music,ch,a.x+a.w-advance(music,ch,size)+x0,a.y+dy+y0,size)});}
    }
    for(const f of s.arts){
      if(s.rests.some(r=>Math.abs(r.x-f.x)<sp))continue;
      const n=s.notes.filter(n=>Math.abs(n.x+n.w/2-(f.x+f.w/2))<sp*1.2).sort((a,b)=>Math.abs(a.y-f.y)-Math.abs(b.y-f.y))[0];
      const dy=s.shift(f.x);
      if(f.c===0xE4C0){setMark(f,{dy:Math.min(f.y+dy,s.top-sp*.7)-f.y});continue;} // a fermata stays above the staff
      if(n&&stemOf.get(n)?.flipped&&between(f.c,0xE4A0,0xE4BF)){
        const ch=String.fromCharCode(f.c%2===0?f.c+1:f.c-1),y=2*(n.y+dy)-f.y;
        setMark(f,{ops:(x0,y0)=>outline(music,ch,f.x+x0,y+y0,f.g.size)});accents.push({s,x:f.x,w:f.w,top:y-sp*1.1});
      }else{setMark(f,{dy});accents.push({s,x:f.x,w:f.w,top:f.y+dy-sp*1.1});}
    }
    for(const d of s.dots){
      const n=s.notes.filter(n=>n.x<d.x&&d.x-n.x<sp*3.5&&Math.abs(n.y-d.y)<sp*.8).at(-1);
      const r=s.rests.filter(r=>r.x<d.x&&d.x-r.x<sp*3.5).at(-1);
      if(!n||r&&r.x>n.x)continue;
      const st=n.step+s.sec(n.x).k,y=s.top-st*sp/2-(mod(st,2)===0?sp/2:0);
      setMark(d,{dy:y-d.y});
    }
  }
  // ties and slurs: only curves that begin and end at notes follow them
  for(const c of curves){
    const first=c.p.segs[0],curve=c.p.segs.find(q=>q[0]==='C');if(!curve)continue;
    const a=[first[1],first[2]],b=[curve[5],curve[6]],s=near(a[1]),sp=s.sp;
    const noteAt=p=>s.notes.filter(n=>Math.abs(n.x+n.w/2-p[0])<sp*2&&Math.abs(n.y-p[1])<sp*5)
      .sort((m,n)=>Math.hypot(m.x+m.w/2-p[0],m.y-p[1])-Math.hypot(n.x+n.w/2-p[0],n.y-p[1]))[0];
    const na=noteAt(a),nb=noteAt(b),atEdge=p=>p[0]>s.x1-sp*3||p[0]<s.x0+sp*9;
    if(!(na&&nb&&na!==nb||na&&atEdge(b)||nb&&atEdge(a)))continue;
    const dy=s.shift(a[0]);
    const turned=n=>{if(!n)return true;const u=stemOf.get(n);if(u)return u.flipped;const k=s.sec(n.x).k;return(n.step>=-4)!==(n.step+k>=-4);};
    if(turned(na)&&turned(nb)){
      // the stem has turned: the curve is mirrored about its notes, and then moves as far as they do (once)
      const from=na||nb,to=nb||na,x0=from.x+from.w/2,x1=to.x+to.w/2,mid=x=>from.y+(to.y-from.y)*(x1===x0?0:(x-x0)/(x1-x0));
      setPath(c,shifted(c.p.segs,(x,y)=>[x,2*mid(x)-y+dy]));
    }else lower(c,dy);
  }
  // ledger lines: the old ones go, new ones are drawn under each moved head
  for(const h of hlines){
    const s=near(h.y),sp=s.sp,len=h.x1-h.x0,st=(s.top-h.y)/(sp/2);
    const onLedger=Math.abs(st-Math.round(st))<.2&&mod(Math.round(st),2)===0&&(st>1||st<-9);
    if(h.dash||!onLedger||len<sp*.9||len>sp*4.5)continue;
    if(!s.notes.some(n=>n.x<h.x1&&n.x+n.w>h.x0))continue;
    removed.add(h.el+':'+h.k);s.ledgerW=h.w;
  }
  for(const s of staffs){
    const sp=s.sp,need=new Map();
    for(const n of s.notes){
      const st=n.step+s.sec(n.x).k,x=mapX(s,n.x),ext=sp*.33*n.size;
      for(let t=2;t<=st;t+=2)add(t);
      for(let t=-10;t>=st;t-=2)add(t);
      function add(t){const key=t+':'+Math.round(n.x/(sp*2.2));const r=need.get(key)||[t,1e9,-1e9];r[1]=Math.min(r[1],x-ext);r[2]=Math.max(r[2],x+n.w+ext);need.set(key,r);}
    }
    for(const[t,x0,x1]of need.values()){extra.push(line(x0,s.top-t*sp/2,x1,s.top-t*sp/2,s.ledgerW||sp*.16));}
  }

  /* chord letters */
  const chords=chordsOf(page,model),chordEl=new Map(),room=[];
  const sup=opt.fixes&&raisedOn(page,chords),set=opt.fixes&&chordSet(glyphs,page),added=[];
  for(const c of chords){
    const s=c.s,g=els[c.el].glyphs,sec=s.sec(c.x);
    const x0=mapX(s,c.x)-c.x;
    const end=rightOf(page,c),[from,to]=spanOf(page,c);
    if(opt.fixes?.swap.has(c.el)){
      const fix=opt.fixes.swap.get(c.el),w=corrected(set,fix,c.x+x0,c.y,g[0].size,s,sup,opt,sec);
      const gone=!fix?.name||fix.name.includes('(')||fix.name.includes(')'),right=c.x+x0+w.width-end;
      chordEl.set(c.el,w.ops);sideBrackets(page,c,chordEl,x0,right,gone);
      if(w.width)room.push({c,y:c.y,x0:from+x0,x1:gone?c.x+x0+w.width:to+right,push:0});
      continue;
    }
    const made=lettered(g,x0,glyphs,(l,a)=>moveName(l,a,sec,naming,sec.f1));
    chordEl.set(c.el,made.ops);sideBrackets(page,c,chordEl,x0,made.end-end,false);
    room.push({c,y:c.y,x0:from+x0,x1:to+made.end-end,push:0});
  }
  for(const a of opt.fixes?.add||[]){
    const id='add'+added.length,x=mapX(a.s,a.x),w=corrected(set,a,x,a.y,a.size,a.s,sup,opt,a.s.sec(a.x));
    added.push({id,s:a.s,x,x1:x+w.width,y:a.y});chordEl.set(id,w.ops);room.push({c:{el:id,s:a.s},y:a.y,x0:x,x1:x+w.width,push:0});
  }
  makeRoom(room,staffs,chordEl);
  /* the chords of a line stand level. One that the sheet had pushed up, over a tie that is not there in this key,
     comes down to the others; if it is still needed, the whole line is lifted below. An alternative written above
     a chord goes where that chord goes. */
  const level=new Map();
  for(const s of staffs){
    const sp=s.sp,row=chords.filter(c=>c.s===s&&!c.below);
    const under=c=>row.find(d=>d!==c&&d.y-c.y>sp*1.5&&d.y-c.y<sp*5.5&&c.x<rightOf(page,d)+sp*.5&&rightOf(page,c)>d.x-sp*.5&&(/[()]/.test(c.text)||Math.abs(c.x-d.x)<sp));
    const plain=row.filter(c=>!under(c));
    if(!plain.length)continue;
    const near=y=>plain.filter(c=>Math.abs(c.y-y)<sp*.3).length;
    const base=plain.map(c=>c.y).sort((a,b)=>near(b)-near(a)||b-a)[0];
    for(const c of row){
      const main=under(c)||c,dy=base-main.y;
      if(Math.abs(dy)>sp*.3&&Math.abs(dy)<sp*5)for(const i of[c.el,...c.pre,...c.post])level.set(i,dy);
    }
  }

  /* keep chords and words clear of the moved notes */
  const lift=new Map(),sink=new Map();
  const extent=segs=>{const xs=[],ys=[];for(const q of segs)for(let i=1;i+1<q.length;i+=2){xs.push(q[i]);ys.push(q[i+1]);}return[Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)];};
  for(const s of staffs){
    const sp=s.sp;let up=0,down=0;
    const tops=[],bots=[];
    for(const n of s.notes){const y=n.y+s.shift(n.x);tops.push([n.x,n.x+n.w,y-sp*.5]);bots.push([n.x,n.x+n.w,y+sp*.5]);}
    for(const[el,parts]of paths)for(const[,segs]of parts){
      const[x0,x1,y0,y1]=extent(segs);if(near((y0+y1)/2)!==s)continue;
      tops.push([x0,x1,y0]);bots.push([x0,x1,y1]);
    }
    for(const f of s.arts){const v=marks.get(f.el)?.get(f.k);if(v?.dy!==undefined&&f.c===0xE4C0)tops.push([f.x,f.x+f.w,f.y+v.dy-sp*1.8]);}
    for(const a of accents)if(a.s===s)tops.push([a.x,a.x+a.w,a.top]);
    for(const c of[...chords,...added.filter(a=>a.s===s)]){
      if(c.s!==s||c.below)continue;const x1=c.id?c.x1:Math.max(...els[c.el].glyphs.map(g=>g.x+g.w));
      const y=c.y+(c.id?0:level.get(c.el)||0);
      for(const t of tops)if(t[1]>c.x-sp*.3&&t[0]<x1+sp*.3)up=Math.max(up,y+sp*.45-t[2]);
    }
    const words=els.map((el,i)=>({el,i})).filter(({el,i})=>!chordEl.has(i)&&el.glyphs.length&&!el.glyphs.some(g=>between(code(g),0xE000,0xF8FF))&&el.glyphs[0].y>s.bot&&el.glyphs[0].y<s.bot+sp*14&&near(el.glyphs[0].y)===s);
    // hairpins and dashed lines under the staff give way too
    const under=els.map((el,i)=>({el,i,box:boxOf(el)})).filter(({el,i,box})=>box&&!paths.has(i)&&!isStaff.has(i)&&!el.glyphs.length&&el.paths.length&&box.y0>s.bot+sp*.3&&box.y0<s.bot+sp*14&&near(box.y0)===s);
    for(const{el}of words){
      const x0=el.glyphs[0].x,x1=el.glyphs.at(-1).x+el.glyphs.at(-1).w,h=el.glyphs[0].size*.72;
      for(const b of bots)if(b[1]>x0&&b[0]<x1)down=Math.max(down,b[2]+sp*.3-(el.glyphs[0].y-h));
    }
    for(const{box}of under)for(const b of bots)if(b[1]>box.x0&&b[0]<box.x1)down=Math.max(down,b[2]+sp*.3-box.y0);
    // a chord under the staff makes room downwards, with the words that stand with it
    const lower=chords.filter(c=>c.s===s&&c.below);
    for(const c of lower){
      const g=els[c.el].glyphs,h=g[0].size*.72,x1=Math.max(...g.map(o=>o.x+o.w));
      for(const b of bots)if(b[1]>g[0].x&&b[0]<x1)down=Math.max(down,b[2]+sp*.3-(g[0].y-h));
    }
    if(up)lift.set(s,Math.min(up,sp*7));
    if(down)sink.set(s,{by:Math.min(down,sp*4),set:new Set([...[...words,...under].map(w=>w.i),...lower.flatMap(c=>[c.el,...c.pre,...c.post])])});
  }

  /* a frame round a rehearsal mark belongs to the line below it, and moves as one with its word */
  const frames=[];
  els.forEach(el=>{
    if(el.glyphs.length||!el.paths.some(p=>p.segs.some(q=>q[0]==='C')))return;
    const box=boxOf(el),s=box&&staffs.find(t=>t.top>box.y1-t.sp*.3);
    if(!s||box.y0<s.top-s.sp*14)return;
    const w=box.x1-box.x0,h=box.y1-box.y0;
    if(w>s.sp*25||h<s.sp*1.2||h>s.sp*5||w<s.sp*1.2)return;
    const dx=mapX(s,box.x0)-box.x0;
    // a narrower key signature pulls the first chord in under the frame: then the frame goes up
    let up=0;
    for(const i of chordEl.keys()){
      const g=els[i]?.glyphs[0];if(!g||near(g.y)!==s)continue;
      const x=mapX(s,g.x),top=g.y-g.size*.75;
      if(x<box.x1+dx&&x>box.x0+dx-sp2(s)&&g.y>box.y0)up=Math.max(up,box.y1-top+s.sp*.25);
    }
    frames.push({box,s,dx,up:Math.min(up,s.sp*2)});
  });
  function sp2(s){return s.sp*2;}
  const framed=box=>frames.find(f=>box.x0>=f.box.x0-f.s.sp*.3&&box.x1<=f.box.x1+f.s.sp*.6&&(box.y0+box.y1)/2>f.box.y0&&(box.y0+box.y1)/2<f.box.y1);

  /* the title and the names at the head of the page give way to chords that are lifted into them */
  const first=staffs.reduce((a,b)=>b.top<a.top?b:a),head=new Set();let headUp=0;
  if(lift.get(first)){
    const sp=first.sp,row=room.filter(r=>r.c.s===first&&!r.c.below).map(r=>{const g=els[r.c.el]?.glyphs[0],y=g?g.y+(level.get(r.c.el)||0):added.find(a=>a.id===r.c.el).y;return{x0:r.x0+r.push,x1:r.x1+r.push,top:y-lift.get(first)-(g?.size||sp*2.2)*.75};});
    els.forEach((el,i)=>{
      if(chordEl.has(i)||!el.glyphs.length||el.glyphs.some(g=>between(code(g),0xE000,0xF8FF)))return;
      const g=el.glyphs[0],x0=g.x,x1=el.glyphs.at(-1).x+el.glyphs.at(-1).w;
      if(g.y>first.top-sp*4)return;
      head.add(i);
      for(const c of row)if(c.x1>x0-sp*.3&&c.x0<x1+sp*.3)headUp=Math.max(headUp,g.y+sp*.4-c.top);
    });
    headUp=Math.min(headUp,sp*7);
  }

  /* a word over the staff that a narrower key signature has pushed in under a chord goes up above the chord */
  const wordUp=new Map(),lines=[];
  els.forEach((el,i)=>{
    if(chordEl.has(i)||head.has(i)||!el.glyphs.length||el.glyphs.some(g=>between(code(g),0xE000,0xF8FF)))return;
    const g=el.glyphs[0],s=near(g.y),x1=el.glyphs.at(-1).x+el.glyphs.at(-1).w;
    if(g.y>s.top-s.sp*.3||g.y<s.top-s.sp*9)return;
    const line=lines.find(l=>l.s===s&&Math.abs(l.y-g.y)<s.sp*.3&&g.x-l.x1<g.size&&l.x0-x1<g.size);
    if(line){line.els.push(i);line.x0=Math.min(line.x0,g.x);line.x1=Math.max(line.x1,x1);line.text+=el.glyphs.map(q=>q.ch).join('');}
    else lines.push({s,y:g.y,x0:g.x,x1,size:g.size,els:[i],text:el.glyphs.map(q=>q.ch).join('')});
  });
  for(const l of lines){
    if(/^\s*\d\./.test(l.text))continue; // the number of an ending stays under its line
    const s=l.s,dx=mapX(s,l.x0)-l.x0;
    let up=0;
    for(const r of room){
      if(r.c.s!==s)continue;
      const g=els[r.c.el]?.glyphs[0];if(!g)continue;
      const y=g.y+(level.get(r.c.el)||0);
      if(r.x1+r.push>l.x0+dx&&r.x0+r.push<l.x1+dx&&l.y+l.size*.2>y-g.size*.75&&l.y-l.size*.75<y+g.size*.1)
        up=Math.max(up,l.y+l.size*.2-(y-g.size*.75)+s.sp*.2);
    }
    if(up)for(const i of l.els)wordUp.set(i,Math.min(up,s.sp*4));
  }

  /* put each element back */
  // every chord of a line is lifted with it, also one that stands above another, and so are its brackets
  const chordStaff=new Map(chords.filter(c=>!c.below).flatMap(c=>[c.el,...c.pre,...c.post].map(i=>[i,c.s])));
  els.forEach((el,i)=>{
    if(isStaff.has(i)||out.has(i))return;
    const box=boxOf(el);if(!box)return;
    const f=framed(box);
    if(f){if(f.dx||f.up)out.set(i,`q 1 0 0 1 ${n2(f.dx)} ${n2(-f.up)} cm\n${page.src.slice(el.s,el.e)}\nQ\n`);return;}
    const s=chordStaff.get(i)||near((box.y0+box.y1)/2),mine=paths.get(i),swap=marks.get(i);
    const inside=box.y0>s.top-s.sp*10&&box.y1<s.bot+s.sp*16;
    const above=box.y1<s.top-s.sp*.3&&box.y1>s.top-s.sp*6&&box.y0>s.top-s.sp*9&&!mine&&!swap&&box.x1-box.x0<s.sp*60;
    const raise=(level.get(i)||0)-(wordUp.get(i)||0)+(headUp&&head.has(i)?-headUp:(above||chordStaff.has(i))&&lift.has(s)?-lift.get(s):sink.has(s)&&sink.get(s).set.has(i)?sink.get(s).by:0);
    if(chordEl.has(i)){const ops=chordEl.get(i);if(ops==='')out.set(i,'');else out.set(i,raise?`q 1 0 0 1 0 ${n2(raise)} cm\n${ops}Q\n`:ops);return;}
    if(el.paths.length&&!el.glyphs.length){
      const stretched=inside&&!!s.map&&box.x1>s.map.blocks[0].x;
      const gone=el.paths.some((_,k)=>removed.has(i+':'+k));
      if(!mine&&!stretched&&!gone&&!raise)return;
      out.set(i,el.paths.map((p,k)=>removed.has(i+':'+k)?'':pathOps({...p,segs:mine?.get(k)||p.segs},(x,y)=>[inside?mapX(s,x):x,y+raise])).join(''));
      return;
    }
    const dx=inside?mapX(s,box.x0)-box.x0:0;
    if(!swap){if(dx||raise)out.set(i,`q 1 0 0 1 ${n2(dx)} ${n2(raise)} cm\n${page.src.slice(el.s,el.e)}\nQ\n`);return;}
    let ops='';
    el.glyphs.forEach((g,k)=>{
      const v=swap.get(k);
      if(v?.ops){ops+=v.ops(dx,raise);return;}
      ops+=`BT 0 0 0 rg /${g.font} ${n2(g.size)} Tf 1 0 0 -1 ${n2(g.x+dx)} ${n2(g.y+(g.oy||0)+(v?.dy||0)+raise)} Tm <${g.gid.toString(16).padStart(4,'0')}> Tj ET\n`;
    });
    out.set(i,ops);
  });

  for(const a of added){
    const up=lift.get(a.s)||0,ops=chordEl.get(a.id);
    extra.push(up?`q 1 0 0 1 0 ${n2(-up)} cm\n${ops}Q\n`:ops);
  }
  const src=splice(page,out,extra);
  return{src,warn,chords:chords.length,notes:staffs.reduce((t,s)=>t+s.notes.length,0)};
}

/* ---------- the whole file ---------- */
// the title is the largest writing above the first system, the composer what stands to the right of it
function headOf({page,model}){
  const top=model.staffs[0].top-model.staffs[0].sp*3.5,width=page.width/(page.scale||1);
  const lines=page.els.filter(el=>el.glyphs.length&&el.glyphs[0].y<top&&!/Bold|Italic/.test(el.glyphs[0].base)&&!el.glyphs.some(g=>between(code(g),0xE000,0xF8FF)))
    .map(el=>({text:el.glyphs.map(g=>g.ch).join('').normalize('NFKC').replace(/\s+/g,' ').trim(),size:el.glyphs[0].size,x:el.glyphs[0].x,y:el.glyphs[0].y})).filter(l=>/\p{L}/u.test(l.text));
  const title=[...lines].sort((a,b)=>b.size-a.size||a.y-b.y)[0];
  const right=lines.filter(l=>l!==title&&l.x>width*.6).sort((a,b)=>a.y-b.y);
  return{title:title?title.text:'',composer:right.map(l=>l.text).join(' · ')};
}
const MOVED='noteapp-flyttet';
async function openSheet(PDFLib,bytes,readPage){
  const doc=await PDFLib.PDFDocument.load(bytes,{updateMetadata:false});
  if((doc.getKeywords()||'').includes(MOVED))return{moved:true};
  const pages=[];
  let missed=0;
  for(let i=0;i<doc.getPageCount();i++){
    const page=await readPage(PDFLib,doc,i),model=page&&analyse(page);
    missed+=page?page.missed:0;
    pages.push(model?{page,model,chords:chordsOf(page,model)}:null);
  }
  const first=pages.find(Boolean);
  if(!first)return null;
  const fifths=first.model.staffs[0].fifths,all=pages.filter(Boolean).flatMap(p=>p.chords);
  const clefs=pages.filter(Boolean).reduce((t,p)=>t+p.model.staffs.reduce((u,s)=>u+s.clefs.length,0),0);
  const unknown=pages.filter(Boolean).reduce((t,p)=>t+p.model.unknown,0)+missed;
  // the number of staves in the widest system: staves joined by a line at their left edge are played together
  let staves=0,run=0;
  for(const{model}of pages.filter(Boolean))model.staffs.forEach((st,k)=>{
    const next=model.staffs[k+1];run++;
    const joined=next&&Math.abs(next.x0-st.x0)<st.sp&&model.vlines.some(v=>Math.abs(v.x-st.x0)<st.sp&&v.y0<=st.bot+st.sp*.2&&v.y0>=st.top-st.sp*.2&&v.y1>=next.top-st.sp*.2);
    if(!joined){staves=Math.max(staves,run);run=0;}
  });
  return{doc,pages,staves,fifths,clefs,unknown,...headOf(first),naming:namingOf(all,fifths),chords:all.length,notes:pages.filter(Boolean).reduce((t,p)=>t+p.model.staffs.reduce((u,s)=>u+s.notes.length,0),0)};
}
// a correction says which bar and beat; the chart knows what stands there on the page, and where a new one fits
function placeFixes(sheet,data,fixes){
  const pages=sheet.pages.map(()=>({swap:new Map(),add:[]}));
  const middle=list=>list.sort((a,b)=>a-b)[list.length>>1];
  for(const f of fixes){
    const bar=data?.bars[f.bar];if(!bar)continue;
    const old=bar.chords.find(c=>c.at===f.pos),p=sheet.pages[bar.page];
    if(old){
      const name=f.name===null?null:(f.open??old.open?'(':'')+f.name+(f.close??old.close?')':'');
      pages[bar.page].swap.set(old.el,name===null?null:{name});continue;
    }
    if(f.name===null)continue;
    const s=p.model.staffs[bar.staff];
    // between what is already placed in the bar: its notes and its chords
    const known=new Map([[0,bar.start],[bar.len,bar.right-s.sp]]);
    for(const c of bar.chords)known.set(c.at,c.x);
    for(const[x,at]of bar.cols)known.set(at,x);
    const pts=[...known].sort((a,b)=>a[0]-b[0]);
    let a=pts[0],b=pts.at(-1);
    for(const q of pts){if(q[0]<=f.pos)a=q;if(q[0]>=f.pos){b=q;break;}}
    const x=b[0]>a[0]?a[1]+(b[1]-a[1])*(f.pos-a[0])/(b[0]-a[0]):a[1];
    const near=p.chords.filter(c=>c.s===s),any=sheet.pages.filter(Boolean).flatMap(q=>q.chords.map(c=>q.page.els[c.el].glyphs[0].size));
    pages[bar.page].add.push({s,x,y:near.length?middle(near.map(c=>c.y)):s.top-s.sp*2,size:any.length?middle(any):s.sp*2.2,name:(f.open?'(':'')+f.name+(f.close?')':'')});
  }
  return pages;
}
async function transposePdf(PDFLib,bytes,target,glyphs,readPage,octave=0,more={}){
  const sheet=await openSheet(PDFLib,bytes,readPage);
  if(!sheet)return null;
  const df=target-sheet.fifths,moved=!!(df||octave&&sheet.notes),fixes=more.fixes?.length?placeFixes(sheet,more.chart(sheet),more.fixes):null;
  // more.hb: what B natural is to be called, whatever the sheet itself does
  const naming=more.hb?{...sheet.naming,german:more.hb==='H'}:sheet.naming;
  const rename=naming.german!==sheet.naming.german&&sheet.pages.some(p=>p&&p.chords.some(c=>lettered(p.page.els[c.el].glyphs,0,glyphs,(l,a)=>renamed(l,a,naming)).changed));
  if(!moved&&!fixes&&!rename)return{bytes,sheet,iv:{s:0,k:0}};
  const staffs=sheet.pages.filter(Boolean).flatMap(p=>p.model.staffs);
  const iv=moved?chooseInterval({staffs},df,sheet.notes?octave:0,more.up):{s:0,k:0};
  const{PDFName}=PDFLib;
  sheet.pages.forEach((p,i)=>{
    if(!p)return;
    const fix=fixes&&(fixes[i].swap.size||fixes[i].add.length)?fixes[i]:null;
    if(!moved&&!fix&&!rename)return;
    const opt={glyphs,df,iv,naming,rename,first:sheet.fifths,fixes:fix,plain:more.plain};
    const r=moved?transposePage(p.page,p.model,opt):correctPage(p.page,p.model,opt);
    const data=Uint8Array.from(r.src,c=>c.charCodeAt(0)&255);
    const node=sheet.doc.getPage(i).node,before=node.get(PDFName.of('Contents'));
    node.set(PDFName.of('Contents'),sheet.doc.context.register(sheet.doc.context.flateStream(data)));
    if(before?.objectNumber)sheet.doc.context.delete(before);
  });
  sheet.doc.setKeywords([MOVED]);
  return{bytes:await sheet.doc.save(),sheet,iv};
}
/* ---------- what every page of notes gets, transposed or not ---------- */
// Section names are marked the same way whatever the file looks like.
const PART_NAME=/^(intro|vers|verse|ref|refr|refreng|chorus|bro|bridge|mellomspill|mellom|interlude|solo|outro|coda|pre|pre-?chorus|pre-?ref)\s*\d*[.:]?$/i;
function rounded(x0,y0,x1,y1,r){
  const k=r*.5523;
  return[['M',x0+r,y0],['L',x1-r,y0],['C',x1-r+k,y0,x1,y0+r-k,x1,y0+r],['L',x1,y1-r],['C',x1,y1-r+k,x1-r+k,y1,x1-r,y1],['L',x0+r,y1],
    ['C',x0+r-k,y1,x0,y1-r+k,x0,y1-r],['L',x0,y0+r],['C',x0,y0+r-k,x0+r-k,y0,x0+r,y0],['h']];
}
// A rehearsal mark is a circle round a letter or a number, and a box with round corners round a longer name.
function markOps(name,x0,y0,x1,y1,w){
  let h=y1-y0;const round=name.replace(/[.:]$/,'').length<=2;
  if(round){
    const mx=(x0+x1)/2,my=(y0+y1)/2;h=Math.max(h,x1-x0);x0=mx-h/2;x1=mx+h/2;y0=my-h/2;y1=my+h/2;
  }
  return pathOps({segs:rounded(x0,y0,x1,y1,round?h/2:h*.27),op:'S',width:w,dash:null},(x,y)=>[x,y]);
}
async function dressPdf(PDFLib,bytes,readPage){
  const doc=await PDFLib.PDFDocument.load(bytes,{updateMetadata:false}),{PDFName}=PDFLib;
  let changed=false;
  for(let n=0;n<doc.getPageCount();n++){
    const page=await readPage(PDFLib,doc,n),model=page&&analyse(page);
    if(!model)continue;
    const{staffs,near}=model,els=page.els,out=new Map(),extra=[];
    const chords=new Set(chordsOf(page,model).map(c=>c.el)),boxes=els.map(boxOf);
    els.forEach((el,i)=>{
      if(!el.glyphs.length||chords.has(i)||el.glyphs.some(g=>between(code(g),0xE000,0xF8FF)))return;
      const g=el.glyphs[0],z=el.glyphs.at(-1),name=el.glyphs.map(o=>o.ch).join('').normalize('NFKC').trim(),x0=g.x,x1=z.x+z.w,s=near(g.y);
      if(!name||name.length>14||/^\d+$/.test(name))return; // a circled number stays a circle
      const frame=boxes.findIndex((b,j)=>b&&!els[j].glyphs.length&&b.x0<=x0+g.size*.1&&b.x1>=x1-g.size*.1&&b.y0<g.y-g.size*.5&&b.y1>=g.y
        &&b.x1-b.x0<x1-x0+g.size*2&&b.y1-b.y0<g.size*2.4);
      // under the staff only a section name in a box of its own is one
      if(g.y>s.top&&!(frame>=0&&PART_NAME.test(name)))return;
      // without a box of its own, only a section name set apart as one gets it
      if(frame<0&&!(PART_NAME.test(name)&&(/Bold/.test(g.base)||name===name.toUpperCase())&&g.y>s.top-s.sp*14))return;
      // Room round the word, also where the file drew its own box close round it. A circle that is roomy already is
      // left the size it is: a row of them, as in A A B A, would otherwise run together.
      const round=name.replace(/[.:]$/,'').length<=2,pad=round?.12:.4;
      const least={x0:x0-g.size*pad,x1:x1+g.size*pad,y0:g.y-g.size*(round?.98:1.05),y1:g.y+g.size*(round?.28:.4)},box=boxes[frame]??least;
      const ops=markOps(name,Math.min(box.x0,least.x0),Math.min(box.y0,least.y0),Math.max(box.x1,least.x1),Math.max(box.y1,least.y1),s.sp*.2);
      if(frame<0)extra.push(ops);else out.set(frame,ops);
    });
    if(!out.size&&!extra.length)continue;
    const data=Uint8Array.from(splice(page,out,extra),c=>c.charCodeAt(0)&255),node=doc.getPage(n).node,before=node.get(PDFName.of('Contents'));
    node.set(PDFName.of('Contents'),doc.context.register(doc.context.flateStream(data)));
    if(before?.objectNumber)doc.context.delete(before);
    changed=true;
  }
  if(!changed)return bytes;
  doc.setKeywords([MOVED]);
  return doc.save();
}
if(typeof module!=='undefined')module.exports={analyse,chordsOf,transposePdf,openSheet,chooseInterval,interval,moveName,namingOf,dressPdf};
