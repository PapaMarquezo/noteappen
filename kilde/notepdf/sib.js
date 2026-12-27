// A note PDF made by Sibelius is read in full and written out again in the plain shape the rest of the app reads:
// one `q ... Q` block for each thing on the page, and the music signs named by their standard codes.
function walkPage(src,fonts){
  const tk=tokens(src),items=[];
  let ctm=[1,0,0,1,0,0],st={w:1,J:0,j:0,d:'[] 0',fill:'0 0 0 rg',stroke:'0 0 0 RG'},stack=[],args=[],segs=[],headed=false;
  let font=null,size=0,tm=[1,0,0,1,0,0],lm=tm,run=null,unread=0;
  const show=hex=>{
    const f=fonts[font];if(!f){unread++;return;}
    for(let k=0;k+4<=hex.length;k+=4){
      const gid=parseInt(hex.slice(k,k+4),16),at=mul(tm,ctm),adv=f.widths(gid)*size/1000,s=Math.hypot(at[0],at[1]);
      (run??={glyphs:[],fill:st.fill}).glyphs.push({font,base:f.base,gid,size:size*s,ch:f.map.get(gid)||'',x:at[4],y:at[5],w:adv*s});
      tm=mul([1,0,0,1,adv,0],tm);
    }
  };
  const flush=()=>{if(run?.glyphs.length)items.push({type:'text',...run});run=null;};
  const move=(x,y)=>{lm=mul([1,0,0,1,x,y],lm);tm=lm;};
  for(let i=0;i<tk.length;i++){
    const t=tk[i].t;
    if(isNum(t)){args.push(+t);continue;}
    if(t[0]==='/'){args.push(t);continue;}
    if(t==='['){const list=[];for(i++;tk[i].t!==']';i++)list.push(tk[i].t[0]==='<'?{hex:tk[i].t.slice(1,-1)}:+tk[i].t);args.push(list);continue;}
    if(t==='<<'){let d=1;for(i++;d;i++){if(tk[i].t==='<<')d++;if(tk[i].t==='>>')d--;}i--;continue;}
    if(t[0]==='<'){args.push({hex:t.slice(1,-1)});continue;}
    if(t[0]==='('){unread++;args.push(t);continue;}
    const n=k=>args.slice(-k).join(' ');
    switch(t){
      case'q':stack.push([ctm,{...st}]);break;
      case'Q':[ctm,st]=stack.pop()||[ctm,st];break;
      case'cm':{const m=args.slice(-6);if(!headed&&m[1]===0&&m[2]===0&&m[3]<0){headed=true;break;}ctm=mul(m,ctm);break;}
      case'w':st.w=args.at(-1);break;
      case'J':st.J=args.at(-1);break;
      case'j':st.j=args.at(-1);break;
      case'd':st.d='['+[].concat(args.at(-2)).join(' ')+'] '+args.at(-1);break;
      case'rg':st.fill=n(3)+' rg';break;
      case'RG':st.stroke=n(3)+' RG';break;
      case'g':st.fill=n(1)+' g';break;
      case'G':st.stroke=n(1)+' G';break;
      case'scn':case'sc':{const c=args.filter(a=>typeof a==='number');if(c.length===3)st.fill=c.join(' ')+' rg';else if(c.length===1)st.fill=c[0]+' g';break;}
      case'SCN':case'SC':{const c=args.filter(a=>typeof a==='number');if(c.length===3)st.stroke=c.join(' ')+' RG';else if(c.length===1)st.stroke=c[0]+' G';break;}
      case'm':segs.push(['M',...apply(ctm,args.at(-2),args.at(-1))]);break;
      case'l':segs.push(['L',...apply(ctm,args.at(-2),args.at(-1))]);break;
      case'c':case'v':case'y':{
        const a=args.slice(t==='c'?-6:-4),last=segs.at(-1),from=last?last.slice(-2):[0,0];
        const p=[];for(let k=0;k<a.length;k+=2)p.push(apply(ctm,a[k],a[k+1]));
        const[c1,c2,end]=t==='c'?p:t==='v'?[from,p[0],p[1]]:[p[0],p[1],p[1]];
        segs.push(['C',...c1,...c2,...end]);break;}
      case're':{const[x,y,w,h]=args.slice(-4);segs.push(['M',...apply(ctm,x,y)],['L',...apply(ctm,x+w,y)],['L',...apply(ctm,x+w,y+h)],['L',...apply(ctm,x,y+h)],['h']);break;}
      case'h':segs.push(['h']);break;
      case'S':case's':case'f':case'F':case'f*':case'B':case'B*':case'b':case'b*':
        if(segs.length)items.push({type:'path',op:t,segs,width:st.w*Math.hypot(ctm[0],ctm[1]),J:st.J,j:st.j,d:st.d,dScale:Math.hypot(ctm[0],ctm[1]),fill:st.fill,stroke:st.stroke});
        segs=[];break;
      case'n':segs=[];break;
      case'BT':tm=lm=[1,0,0,1,0,0];run=null;break;
      case'ET':flush();break;
      case'Tf':flush();font=args.at(-2).slice(1);size=args.at(-1);break;
      case'Tm':tm=lm=args.slice(-6);break;
      case'Td':case'TD':move(args.at(-2),args.at(-1));break;
      case'Tj':show(args.at(-1).hex||'');break;
      case'TJ':for(const a of args.at(-1)){if(typeof a==='number')tm=mul([1,0,0,1,-a*size/1000,0],tm);else show(a.hex);}break;
      case'W':case'W*':case'gs':case'cs':case'CS':case'M':case'i':case'ri':case'Tr':case'Tc':case'Tw':case'Tz':case'Ts':break;
      default:unread++; // something drawn that would be lost on the way
    }
    args=[];
  }
  return{items,unread};
}

// Sibelius' own music fonts, sign by sign: [standard code, how far below its standard place it is drawn, in staff spaces]
const OPUS={'&':[0xE050],'?':[0xE062],'B':[0xE05C],'#':[0xE262],'b':[0xE260],'n':[0xE261],'\u00dc':[0xE263],'\u00ba':[0xE264],
  '\u0153':[0xE0A4],'\u02d9':[0xE0A3],'w':[0xE0A2],
  '\u2211':[0xE4E3],'\u00d3':[0xE4E4],'\u0152':[0xE4E5],'\u2030':[0xE4E6],'\u2248':[0xE4E7],'\u00ae':[0xE4E8],
  'j':[0xE240,1],'J':[0xE241,-1],'r':[0xE242,1],'R':[0xE243,-1],
  '0':[0xE080],'1':[0xE081],'2':[0xE082],'3':[0xE083],'4':[0xE084],'5':[0xE085],'6':[0xE086],'7':[0xE087],'8':[0xE088],'9':[0xE089],'c':[0xE08A],'C':[0xE08B],
  'U':[0xE4C0],'u':[0xE4C1],'>':[0xE4A0],'.':[0xE4A2],'-':[0xE4A4],'^':[0xE4AC],
  '%':[0xE047],'\uf0de':[0xE048],'\u00de':[0xE048],'\u2122':[0xE1E7]};
const OPUS_SPECIAL={'?':[0xE101,1],'\u2122':[0xE1E7]};
const OPUS_TEXT={'q':'\ueca5','h':'\ueca3','e':'\ueca7','w':'\ueca2','x':'\ueca9'};
// the chord font draws sharps, flats and "maj" with letters of its own
const OPUS_CHORDS={'\u00a9':'\u266f','\u00a8':'\u266d','\u2039':'m','\u0152':'m','\u201e':'a','\u0160':'j','\u00ba':'\u00b0'};

const isSibelius=fonts=>Object.values(fonts).some(f=>/^Opus/.test(f.base));

function readSibelius(src,fonts){
  const{items,unread}=walkPage(src,fonts);
  const r2=v=>Math.round(v*100)/100,hex4=g=>g.toString(16).padStart(4,'0');
  const flat=p=>p.op==='S'&&p.segs.length===2&&p.segs[1][0]==='L'&&Math.abs(p.segs[0][2]-p.segs[1][2])<.5;
  const upright=p=>p.op==='S'&&p.segs.length===2&&p.segs[1][0]==='L'&&Math.abs(p.segs[0][1]-p.segs[1][1])<.5;
  // the staves: five long lines evenly spaced, one under the other
  const lines=items.filter(it=>it.type==='path'&&flat(it)&&Math.abs(it.segs[1][1]-it.segs[0][1])>1000),ends=new Map();
  for(const l of lines){const k=Math.round(l.segs[0][1])+':'+Math.round(l.segs[1][1]);(ends.get(k)??ends.set(k,[]).get(k)).push(l);}
  const staffs=[],staffLine=new Map();
  for(const list of ends.values()){
    list.sort((a,b)=>a.segs[0][2]-b.segs[0][2]);
    for(let i=0;i+5<=list.length;){
      const five=list.slice(i,i+5),top=five[0].segs[0][2],sp=(five[4].segs[0][2]-top)/4;
      if(sp<10||five.some((l,k)=>Math.abs(l.segs[0][2]-top-k*sp)>sp*.05)){i++;continue;}
      const staff={top,sp,x0:five[0].segs[0][1],lines:five};staffs.push(staff);
      for(const l of five)staffLine.set(l,staff);
      i+=5;
    }
  }
  if(!staffs.length)return null;
  const near=y=>staffs.reduce((a,b)=>Math.abs(y-b.top-2*b.sp)<Math.abs(y-a.top-2*a.sp)?b:a);
  const thick=items.filter(it=>it.type==='path'&&upright(it)&&it.width>staffs[0].sp*.35);
  // two dots above one another beside a heavy barline are repeat dots
  const dots=items.filter(it=>it.type==='text'&&it.glyphs.length===1&&it.glyphs[0].ch==='\u2122'),repeat=new Set();
  for(const a of dots)for(const b of dots){
    const g=a.glyphs[0],h=b.glyphs[0],s=near(g.y);
    if(a===b||Math.abs(g.x-h.x)>s.sp*.2||Math.abs(g.y-s.top-1.5*s.sp)>s.sp*.3||Math.abs(h.y-s.top-2.5*s.sp)>s.sp*.3)continue;
    if(thick.some(t=>Math.abs(t.segs[0][1]-g.x)<s.sp*2.5&&near((t.segs[0][2]+t.segs[1][2])/2)===s)){repeat.add(a);repeat.add(b);}
  }

  let out='';
  const head=src.match(/[\d.]+ 0 0 -[\d.]+ 0 [\d.]+ cm/);
  out+=(head?head[0]:'1 0 0 1 0 0 cm')+'\n';
  const els=[];let unknown=unread;
  const element=(body,glyphs,paths)=>{const s=out.length;out+='q\n'+body+'Q';els.push({s,e:out.length,m:[1,0,0,1,0,0],glyphs,paths,fill:'0 0 0'});out+='\n';};
  const stroke=p=>{
    const d=p.d==='[] 0'?'[] 0':p.d.replace(/[\d.]+(?=[^\]]*\])/g,v=>r2(v*p.dScale));
    return`${p.stroke} ${p.fill} ${r2(p.width)} w ${p.J} J ${p.j} j ${d} d ${p.segs.map(s=>s[0]==='h'?'h':s.slice(1).map(r2).join(' ')+' '+{M:'m',L:'l',C:'c'}[s[0]]).join(' ')} ${p.op}\n`;
  };
  const write=glyphs=>`BT ${glyphs.fill} ${glyphs.list.map(g=>`/${g.font} ${r2(g.size)} Tf 1 0 0 -1 ${r2(g.x)} ${r2(g.y+(g.oy||0))} Tm <${hex4(g.gid)}> Tj`).join('\n')} ET\n`;
  const done=new Set();
  for(const it of items){
    if(it.type==='path'){
      const staff=staffLine.get(it);
      if(staff){
        if(done.has(staff))continue;done.add(staff);
        element(staff.lines.map(stroke).join(''),[],staff.lines);continue;
      }
      // a beam: the same four corners, listed the way MuseScore lists them
      let p=it;
      const pts=p.segs.filter(s=>s.length>1).map(s=>s.slice(-2));
      if(p.op[0]==='f'&&p.segs.length===6&&p.segs[5][0]==='h'){
        const xs=pts.slice(0,4).map(q=>q[0]),left=Math.min(...xs),right=Math.max(...xs);
        const side=x=>pts.slice(0,4).filter(q=>Math.abs(q[0]-x)<1).sort((a,b)=>a[1]-b[1]),l=side(left),r=side(right);
        if(l.length===2&&r.length===2){const c=[l[0],r[0],r[1],l[1],l[0]];p={...p,segs:[...c.map((q,i)=>[i?'L':'M',...q]),['h']]};}
      }
      element(stroke(p),[],[{op:p.op,segs:p.segs,width:p.width,dash:p.d==='[] 0'?'':p.d.replace(/ [\d.]+$/,'')}]);
      continue;
    }
    const base=it.glyphs[0].base,fill=it.fill;
    if(/^Opus(Std|SpecialStd)?$/.test(base)){
      // music: one sign at a time, so that each can be moved or swapped by itself
      for(const g of it.glyphs){
        if(!g.ch.trim())continue;
        const table=/Special/.test(base)?OPUS_SPECIAL:OPUS;
        let known=table[g.ch];
        const s=near(g.y);
        if(!known){unknown++;known=[0];}
        let c=known[0];
        const oy=(known[1]||0)*s.sp;
        if(repeat.has(it))c=0xE043;
        if(c>=0xE4A0&&c<=0xE4AD&&g.y>s.top+4*s.sp&&c%2===0)c++; // the form that stands under the note
        // the width of a notehead is where its stem stands, not what the font moves on by
        const w=c===0xE0A4||c===0xE0A3?s.sp*1.34:c===0xE0A2?s.sp*1.8:g.w;
        const glyph={...g,base:'Bravura',ch:c?String.fromCharCode(c):g.ch,y:g.y-oy,oy,w};
        element(write({fill,list:[glyph]}),[glyph],[]);
      }
      continue;
    }
    const chords=/Chords/.test(base),music=/OpusText/.test(base);
    if(/^Opus/.test(base)&&!chords&&!music)unknown++; // a music font we have no table for
    const list=it.glyphs.map(g=>({...g,
      base:chords?'Edwin-Chords':music?'BravuraText':'Edwin'+(/Bold/.test(base)?'-Bold':/Italic/.test(base)?'-Italic':'-Roman'),
      ch:chords?OPUS_CHORDS[g.ch]??g.ch:music?OPUS_TEXT[g.ch]??g.ch:g.ch}));
    element(write({fill,list}),list,[]);
  }
  return{src:out,els,unknown};
}
if(typeof module!=='undefined')module.exports={readSibelius,isSibelius,walkPage};
