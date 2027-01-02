// Note PDFs made by MuseScore or Sibelius: read the page, move the notes, write the page back. The glyph outlines are MuseScore's own fonts (SIL OFL).
'use strict';
window.NotePdf=(()=>{
const parts={};
(()=>{
// Reads a MuseScore-made PDF page into a list of elements (glyph runs, lines, shapes).
function cmapOf(text){
  const map=new Map(),uni=h=>{let s='';for(let i=0;i+4<=h.length;i+=4)s+=String.fromCharCode(parseInt(h.slice(i,i+4),16));return s;};
  for(const block of text.match(/beginbfchar[\s\S]*?endbfchar/g)||[])
    for(const m of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g))map.set(parseInt(m[1],16),uni(m[2]));
  for(const block of text.match(/beginbfrange[\s\S]*?endbfrange/g)||[])
    for(const m of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]+>|\[[^\]]*\])/g)){
      const a=parseInt(m[1],16),b=parseInt(m[2],16);
      if(m[3][0]==='['){const list=[...m[3].matchAll(/<([0-9A-Fa-f]+)>/g)];list.forEach((x,i)=>map.set(a+i,uni(x[1])));}
      else{const base=m[3].slice(1,-1);for(let c=a;c<=b;c++){const s=uni(base);map.set(c,s.slice(0,-1)+String.fromCharCode(s.charCodeAt(s.length-1)+c-a));}}
    }
  return map;
}

function tokens(src){
  const out=[],re=/\s+|%[^\n]*|<<|>>|<[0-9A-Fa-f\s]*>|\((?:\\.|[^\\()])*\)|\[|\]|\/[^\s<>\[\]()\/%]*|[^\s<>\[\]()\/%]+/g;
  let m;while((m=re.exec(src))){const t=m[0];if(/^\s|^%/.test(t))continue;out.push({t,s:m.index,e:m.index+t.length});}
  return out;
}

const mul=(a,b)=>[a[0]*b[0]+a[1]*b[2],a[0]*b[1]+a[1]*b[3],a[2]*b[0]+a[3]*b[2],a[2]*b[1]+a[3]*b[3],a[4]*b[0]+a[5]*b[2]+b[4],a[4]*b[1]+a[5]*b[3]+b[5]];
const apply=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
const isNum=t=>/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t);

// One element is a `q a 0 0 d x y cm ... Q` block, the way Qt writes each thing on the page.
function elementsOf(src,fonts){
  const tk=tokens(src),els=[];
  let start=0;while(start<tk.length&&tk[start].t!=='W*')start++;
  if(start>=tk.length)start=0;
  for(let i=start;i<tk.length;i++){
    if(tk[i].t!=='q')continue;
    let depth=0,j=i;
    for(;j<tk.length;j++){if(tk[j].t==='q')depth++;else if(tk[j].t==='Q'&&--depth===0)break;}
    if(j>=tk.length)continue;
    let clip=false;for(let k=i+1;k<j&&!clip;k++)clip=tk[k].t==='W*';
    if(clip)continue;                    // the page's clip, sometimes set twice: the elements are inside it
    const placed=tk[i+7]?.t==='cm';
    els.push(readElement(tk,i,j,placed?[1,2,3,4,5,6].map(k=>+tk[i+k].t):[1,0,0,1,0,0],placed?8:1,fonts,src));
    i=j;
  }
  return els;
}

function readElement(tk,from,to,m,skip,fonts,src){
  const el={s:tk[from].s,e:tk[to].e,m,glyphs:[],paths:[],fill:'0 0 0'};
  let ctm=m,stack=[],args=[],segs=[],width=1,dash='',font=null,size=0,tm=[1,0,0,1,0,0],lm=tm,lastBT=false;
  for(let i=from+skip;i<to;i++){
    const t=tk[i].t;
    if(isNum(t)){args.push(+t);continue;}
    if(t[0]==='/'){args.push(t);continue;}
    if(t[0]==='<'&&t!=='<<'){args.push({hex:t.slice(1,-1)});continue;}
    if(t==='['){const list=[];for(i++;tk[i].t!==']';i++)list.push(+tk[i].t);args.push(list);continue;}
    if(t==='<<'){let d=1;for(i++;d;i++){if(tk[i].t==='<<')d++;if(tk[i].t==='>>')d--;}i--;continue;}
    switch(t){
      case'q':stack.push([ctm,width,dash]);break;
      case'Q':[ctm,width,dash]=stack.pop();break;
      case'cm':ctm=mul(args.slice(-6),ctm);break;
      case'w':width=args.at(-1);break;
      case'd':dash=args.length>1?JSON.stringify(args.at(-2)):'';if(dash==='[]')dash='';break;
      case'm':segs.push(['M',...apply(ctm,args.at(-2),args.at(-1))]);break;
      case'l':segs.push(['L',...apply(ctm,args.at(-2),args.at(-1))]);break;
      case'c':{const a=args.slice(-6);segs.push(['C',...apply(ctm,a[0],a[1]),...apply(ctm,a[2],a[3]),...apply(ctm,a[4],a[5])]);break;}
      case're':{const[x,y,w,h]=args.slice(-4);segs.push(['M',...apply(ctm,x,y)],['L',...apply(ctm,x+w,y)],['L',...apply(ctm,x+w,y+h)],['L',...apply(ctm,x,y+h)],['h']);break;}
      case'h':segs.push(['h']);break;
      case'S':case'f':case'f*':case'B':case'B*':case'n':
        if(t!=='n'&&segs.length)el.paths.push({op:t,segs,width:width*Math.abs(ctm[0]),dash});
        segs=[];break;
      case'BT':tm=lm=[1,0,0,1,0,0];break;
      case'Tf':font=args.at(-2).slice(1);size=args.at(-1);break;
      case'Tm':tm=lm=args.slice(-6);break;
      case'Td':lm=mul([1,0,0,1,args.at(-2),args.at(-1)],lm);tm=lm;break;
      case'Tj':{
        const f=fonts[font],hex=args.at(-1).hex;
        for(let k=0;k+4<=hex.length;k+=4){
          const gid=parseInt(hex.slice(k,k+4),16),at=mul(tm,ctm),adv=f.widths(gid)*size/1000;
          el.glyphs.push({font,base:f.base,gid,size:size*Math.abs(ctm[0]),ch:f.map.get(gid)||'',x:at[4],y:at[5],w:adv*Math.abs(ctm[0])});
          tm=mul([1,0,0,1,adv,0],tm);
        }
        break;}
    }
    args=[];
  }
  return el;
}

async function readPage(PDFLib,doc,index){
  const{PDFName,PDFArray,PDFRawStream,decodePDFRawStream,PDFStream}=PDFLib;
  const page=doc.getPage(index),look=(d,k)=>d.lookup(PDFName.of(k));
  const text=s=>{const bytes=s instanceof PDFRawStream?decodePDFRawStream(s).decode():s.getUnencodedContents();let out='';for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192));return out;};
  const contents=page.node.Contents();
  if(!contents)return null;
  const parts=contents instanceof PDFArray?contents.asArray().map((_,i)=>contents.lookup(i)):[contents];
  const src=parts.map(text).join('\n');
  const fonts={},res=page.node.Resources(),dict=res&&look(res,'Font');
  if(dict)for(const[name,ref]of dict.entries()){
    const f=doc.context.lookup(ref),tu=look(f,'ToUnicode'),desc=look(f,'DescendantFonts');
    let widths=()=>500;
    if(desc){
      const d=desc.lookup(0),w=look(d,'W'),dw=look(d,'DW'),table=new Map();
      if(w)for(let i=0;i<w.size();){
        const a=w.lookup(i).asNumber(),next=w.lookup(i+1);
        if(next instanceof PDFArray){for(let k=0;k<next.size();k++)table.set(a+k,next.lookup(k).asNumber());i+=2;}
        else{const b=next.asNumber(),v=w.lookup(i+2).asNumber();for(let c=a;c<=b;c++)table.set(c,v);i+=3;}
      }
      const fallback=dw?dw.asNumber():1000;
      widths=g=>table.has(g)?table.get(g):fallback;
    }
    fonts[name.asString().slice(1)]={base:(look(f,'BaseFont')?.asString()||'').replace(/^\/(\w{6}\+)?/,''),map:tu?cmapOf(text(tu)):new Map(),widths};
  }
  const header=src.match(/([\d.]+) 0 0 -([\d.]+) 0 ([\d.]+) cm/);
  const size=page.getSize();
  if(isSibelius(fonts)){
    const s=readSibelius(src,fonts);
    return s&&{src:s.src,fonts,els:s.els,missed:s.unknown,supers:true,scale:header?+header[1]:null,width:size.width,height:size.height};
  }
  const els=elementsOf(src,fonts);
  // every piece of writing must be inside an element, or part of the page would be left as it was
  const written=s=>(s.match(/\bT[jJ]\b/g)||[]).length;
  const missed=written(src)-els.reduce((t,el)=>t+written(src.slice(el.s,el.e)),0);
  return{src,fonts,els,missed,scale:header?+header[1]:null,width:size.width,height:size.height};
}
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

Object.assign(parts,{readPage});
})();
(()=>{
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

Object.assign(parts,{openSheet,transposePdf,dressPdf});
})();
(()=>{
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

Object.assign(parts,{chartData});
})();
const glyphs={"Edwin":{"upm":1000,"g":{" ":[278,""],"!":[296,"169 191 m 170 368 174 417 193 511 c 207 580 211 611 211 641 c 211 705 191 736 150 736 c 109 736 88 704 88 642 c 88 612 92 581 106 511 c 125 417 128 370 130 191 c h 150 111 m 115 111 87 83 87 49 c 87 14 115 -14 149 -14 c 184 -14 212 14 212 49 c 212 83 184 111 150 111 c h"],"\"":[389,"93 498 m 115 498 l 146 677 l 147 682 147 688 147 693 c 147 718 129 736 104 736 c 79 736 61 718 61 693 c 61 688 61 683 62 677 c h 274 498 m 296 498 l 327 677 l 328 683 328 688 328 693 c 328 718 310 736 285 736 c 260 736 242 718 242 693 c 242 687 242 683 243 677 c h"],"#":[556,"135 228 m 102 0 l 167 0 l 200 228 l 323 228 l 290 0 l 355 0 l 388 228 l 497 228 l 497 284 l 396 284 l 415 416 l 524 416 l 524 472 l 423 472 l 454 686 l 389 686 l 358 472 l 235 472 l 266 686 l 201 686 l 170 472 l 60 472 l 60 416 l 162 416 l 143 284 l 33 284 l 33 228 l h 227 416 m 350 416 l 331 284 l 208 284 l h"],"$":[556,"298 801 m 251 801 l 251 696 l 131 682 58 611 58 507 c 58 383 150 341 251 311 c 251 32 l 179 37 123 65 123 96 c 123 101 125 104 131 107 c 166 127 177 143 177 172 c 177 207 150 234 116 234 c 75 234 45 198 45 148 c 45 82 90 27 163 3 c 191 -6 210 -9 251 -11 c 251 -130 l 298 -130 l 298 -10 l 431 -3 510 76 510 202 c 510 306 460 358 321 398 c 307 402 304 403 298 405 c 298 653 l 352 647 400 624 400 603 c 400 600 398 596 394 593 c 365 572 358 561 358 537 c 358 503 382 480 418 480 c 457 480 480 506 480 549 c 480 630 407 689 298 697 c h 251 420 m 163 449 130 481 130 539 c 130 599 180 644 251 650 c h 298 298 m 365 279 436 248 436 166 c 436 85 370 41 298 33 c h"],"%":[833,"650 722 m 604 722 l 564 668 506 639 442 639 c 417 639 399 644 369 661 c 343 695 318 708 278 708 c 155 708 45 559 45 445 c 45 373 99 321 173 321 c 299 321 390 467 390 582 c 390 592 389 600 387 614 c 412 605 428 602 450 602 c 484 602 510 610 546 631 c 186 0 l 236 0 l h 286 669 m 304 648 319 638 347 628 c 352 612 353 601 353 587 c 353 476 268 359 188 359 c 155 359 132 383 132 418 c 132 455 147 494 194 576 c 232 643 244 655 286 669 c h 675 401 m 549 401 445 253 445 136 c 445 65 499 15 575 15 c 699 15 792 171 792 282 c 792 351 743 401 675 401 c h 692 361 m 726 361 754 325 754 280 c 754 171 667 54 586 54 c 554 54 530 79 530 111 c 530 151 551 201 604 288 c 635 339 661 361 692 361 c h"],"&":[815,"731 169 m 719 106 686 68 642 68 c 604 68 571 86 532 129 c 572 178 577 185 598 225 c 659 344 671 356 742 361 c 753 361 l 753 404 l 471 404 l 471 361 l 481 361 l 540 361 571 345 571 314 c 571 271 544 212 501 163 c 453 220 396 306 340 411 c 394 435 411 444 437 462 c 483 494 513 549 513 602 c 513 683 450 737 357 737 c 252 737 182 666 182 560 c 182 516 193 477 224 411 c 112 358 51 279 51 189 c 51 139 73 84 108 46 c 145 6 198 -15 266 -15 c 338 -15 393 5 458 56 c 506 7 545 -11 600 -11 c 706 -11 763 66 775 163 c h 319 453 m 290 513 276 558 276 595 c 276 653 308 694 354 694 c 400 694 433 655 433 600 c 433 562 416 522 390 497 c 374 482 359 473 319 453 c h 243 370 m 308 241 342 189 427 90 c 383 62 360 53 326 53 c 237 53 158 143 158 243 c 158 298 183 335 243 370 c h"],"'":[204,"91 498 m 113 498 l 144 677 l 145 682 145 688 145 693 c 145 718 127 736 102 736 c 77 736 59 718 59 693 c 59 688 59 683 60 677 c h"],"(":[333,"279 736 m 218 699 187 673 153 633 c 77 543 36 428 36 307 c 36 193 72 86 139 -3 c 177 -51 211 -81 279 -123 c 279 -86 l 179 3 139 114 139 307 c 139 500 179 611 279 699 c h"],")":[333,"54 -123 m 115 -86 146 -60 180 -19 c 256 70 297 185 297 307 c 297 421 261 528 194 616 c 156 665 122 694 54 736 c 54 699 l 154 611 194 500 194 307 c 194 114 154 2 54 -86 c h"],"*":[500,"239 537 m 208 555 l 182 571 169 583 142 620 c 127 641 116 648 98 648 c 75 648 56 631 56 609 c 56 581 74 564 108 561 c 153 556 170 551 197 536 c 228 518 l 197 501 l 169 485 155 481 108 476 c 74 472 56 456 56 428 c 56 406 74 389 98 389 c 116 389 127 396 142 416 c 169 454 180 465 208 482 c 239 500 l 239 464 l 238 430 235 420 215 374 c 210 362 207 351 207 344 c 207 322 228 300 249 300 c 270 300 291 322 291 343 c 291 351 288 362 283 374 c 264 419 261 430 260 464 c 260 500 l 291 482 l 317 466 330 453 357 416 c 372 396 383 389 401 389 c 425 389 443 406 443 428 c 443 456 426 472 391 476 c 342 481 330 485 302 501 c 271 518 l 302 536 l 329 552 346 556 391 561 c 425 565 443 581 443 609 c 443 631 425 648 401 648 c 383 648 372 641 357 620 c 330 583 318 571 291 555 c 260 537 l 260 573 l 260 598 264 617 274 640 c 290 679 291 682 291 693 c 291 715 270 736 249 736 c 228 736 208 715 208 692 c 208 685 211 674 216 662 c 236 617 238 607 239 573 c h"],"+":[606,"263 293 m 51 293 l 51 213 l 263 213 l 263 0 l 343 0 l 343 213 l 555 213 l 555 293 l 343 293 l 343 505 l 263 505 l h"],",":[278,"87 -184 m 177 -122 218 -61 218 9 c 218 69 185 108 136 108 c 99 108 71 82 71 48 c 71 12 98 -11 140 -11 c 145 -11 152 -11 155 -10 c 158 -10 l 163 -10 165 -13 165 -19 c 165 -61 131 -108 64 -155 c h"],"-":[333,"42 278 m 42 195 l 291 195 l 291 278 l h"],".":[278,"137 111 m 102 111 74 83 74 49 c 74 14 102 -14 136 -14 c 171 -14 199 14 199 49 c 199 83 171 111 137 111 c h"],"/":[278,"244 736 m -23 -14 l 35 -14 l 302 736 l h"],"0":[556,"284 704 m 144 704 42 552 42 342 c 42 136 141 -15 276 -15 c 416 -15 514 131 514 339 c 514 445 492 533 450 602 c 411 665 347 704 284 704 c h 277 661 m 310 661 342 639 366 599 c 393 552 402 495 402 358 c 402 217 395 151 375 107 c 352 58 316 28 278 28 c 244 28 213 50 189 90 c 161 137 153 199 153 363 c 153 480 160 538 180 582 c 203 632 239 661 277 661 c h"],"1":[556,"322 704 m 288 663 196 632 104 630 c 104 587 l 192 587 l 250 586 256 580 254 524 c 254 123 l 254 72 254 70 248 61 c 240 51 221 47 165 47 c 100 47 l 100 0 l 496 0 l 496 47 l 441 47 l 385 47 366 51 358 61 c 351 70 351 71 351 123 c 351 536 l 351 592 353 639 358 704 c h"],"2":[556,"505 216 m 461 216 l 451 165 l 438 100 430 94 368 94 c 144 94 l 213 166 236 187 300 237 c 391 307 430 342 453 372 c 485 416 501 460 501 509 c 501 623 407 704 276 704 c 149 704 52 623 52 516 c 52 453 84 410 131 410 c 168 410 193 435 193 471 c 193 496 179 519 158 528 c 121 543 119 545 119 558 c 119 573 129 596 143 613 c 168 644 209 661 256 661 c 339 661 388 610 388 526 c 388 452 353 385 270 297 c 196 219 150 170 133 151 c 97 109 79 86 35 28 c 35 0 l 486 0 l h"],"3":[556,"346 368 m 437 401 479 452 479 532 c 479 637 399 704 275 704 c 158 704 69 635 69 544 c 69 503 96 474 135 474 c 170 474 194 498 194 534 c 194 556 186 569 163 585 c 153 592 150 596 150 603 c 150 631 208 661 265 661 c 337 661 375 616 375 531 c 375 438 337 389 266 389 c 257 389 240 390 225 391 c 217 392 209 392 203 392 c 182 392 171 383 171 365 c 171 348 181 340 203 340 c 209 340 217 340 226 341 c 246 342 262 342 273 342 c 347 342 387 289 387 190 c 387 86 337 28 247 28 c 184 28 116 62 116 93 c 116 102 118 104 137 115 c 165 132 176 149 176 174 c 176 210 149 237 113 237 c 70 237 42 202 42 149 c 42 52 131 -15 259 -15 c 404 -15 498 65 498 188 c 498 282 450 339 346 368 c h"],"4":[556,"368 704 m 28 231 l 28 175 l 309 175 l 309 123 l 309 72 309 70 303 61 c 295 50 276 47 219 47 c 208 47 l 208 0 l 500 0 l 500 47 l 496 47 l 439 47 420 50 412 61 c 406 70 406 71 406 123 c 406 175 l 527 175 l 527 231 l 406 231 l 406 504 l 406 629 406 632 411 704 c h 309 231 m 89 231 l 309 534 l h"],"5":[556,"164 591 m 218 578 245 574 285 574 c 370 574 432 603 465 659 c 476 677 480 687 480 695 c 480 701 478 704 472 704 c 469 704 465 703 459 700 c 410 679 384 674 326 674 c 262 674 222 680 120 704 c 116 620 107 513 93 389 c 72 367 65 354 65 338 c 65 317 78 304 97 304 c 123 304 138 325 142 365 c 177 390 210 401 250 401 c 340 401 393 333 393 218 c 393 114 360 28 244 28 c 184 28 122 59 122 90 c 122 97 128 105 140 112 c 171 131 180 144 180 171 c 180 206 153 233 117 233 c 77 233 45 196 45 149 c 45 99 74 49 119 18 c 153 -4 193 -15 246 -15 c 403 -15 502 77 502 224 c 502 360 412 451 276 451 c 233 451 202 444 147 421 c h"],"6":[556,"153 340 m 163 465 168 498 190 549 c 219 620 272 661 335 661 c 370 661 391 650 391 632 c 391 628 390 625 386 618 c 376 599 371 584 371 570 c 371 537 397 512 432 512 c 471 512 498 542 498 584 c 498 653 429 704 334 704 c 126 704 42 485 42 308 c 42 112 138 -15 286 -15 c 420 -15 516 92 516 224 c 516 342 432 430 318 430 c 250 430 200 403 153 340 c h 290 369 m 363 369 407 312 407 217 c 407 101 361 28 288 28 c 199 28 159 127 159 203 c 159 306 209 369 290 369 c h"],"7":[556,"59 462 m 103 455 l 121 534 l 136 600 143 610 172 610 c 177 610 185 610 194 609 c 317 603 317 603 363 603 c 376 603 399 603 427 604 c 359 467 l 285 320 276 302 251 240 c 220 165 204 102 204 60 c 204 14 228 -14 267 -14 c 315 -14 334 18 333 105 c 328 249 346 319 453 553 c 471 592 490 632 508 671 c 508 700 l 448 695 416 693 354 693 c 267 693 198 696 90 704 c h"],"8":[556,"374 390 m 448 430 484 480 484 545 c 484 637 401 704 285 704 c 163 704 74 624 74 513 c 74 470 90 425 118 394 c 135 374 151 363 187 344 c 105 312 41 267 41 168 c 41 113 68 59 110 28 c 149 0 203 -15 267 -15 c 341 -15 403 5 445 41 c 487 79 513 140 513 201 c 513 258 491 309 450 345 c 430 363 412 373 374 390 c h 267 430 m 186 459 151 497 151 555 c 151 619 203 661 282 661 c 359 661 410 612 410 539 c 410 487 390 453 333 405 c h 325 291 m 401 264 433 225 433 159 c 433 79 370 28 272 28 c 178 28 124 79 124 168 c 124 243 155 288 233 324 c h"],"9":[556,"404 347 m 392 230 386 195 368 145 c 342 71 288 28 220 28 c 187 28 165 38 165 53 c 165 57 167 62 171 70 c 182 93 184 100 184 114 c 184 148 159 173 125 173 c 87 173 57 141 57 101 c 57 35 127 -15 219 -15 c 429 -15 513 193 513 374 c 513 575 418 704 268 704 c 139 704 39 598 39 463 c 39 343 122 256 237 256 c 308 256 350 279 404 347 c h 272 661 m 346 661 395 588 395 475 c 395 434 387 397 372 374 c 349 338 310 316 267 316 c 191 316 148 375 148 481 c 148 560 176 661 272 661 c h"],":":[278,"149 473 m 114 473 86 445 86 410 c 86 376 114 348 148 348 c 183 348 211 376 211 411 c 211 445 183 473 149 473 c h 149 111 m 114 111 86 83 86 49 c 86 14 114 -14 148 -14 c 183 -14 211 14 211 49 c 211 83 183 111 149 111 c h"],";":[278,"150 472 m 115 472 87 444 87 410 c 87 375 115 347 149 347 c 184 347 212 375 212 410 c 212 444 184 472 150 472 c h 95 -184 m 185 -122 226 -61 226 9 c 226 69 193 108 144 108 c 107 108 79 82 79 48 c 79 12 106 -11 148 -11 c 153 -11 160 -11 163 -10 c 166 -10 l 171 -10 173 -13 173 -19 c 173 -61 139 -108 72 -155 c h"],"<":[606,"558 511 m 558 596 l 49 364 l 49 289 l 558 57 l 558 141 l 160 326 l h"],"=":[606,"51 314 m 555 314 l 555 394 l 51 394 l h 51 112 m 555 112 l 555 192 l 51 192 l h"],">":[606,"48 511 m 446 326 l 48 141 l 48 57 l 557 289 l 557 364 l 48 596 l h"],"?":[444,"217 191 m 216 289 227 316 291 371 c 389 457 411 492 411 562 c 411 666 334 736 220 736 c 106 736 25 674 25 588 c 25 544 53 511 91 511 c 122 511 147 535 147 566 c 147 586 137 603 118 619 c 103 631 102 633 102 641 c 102 667 145 691 194 691 c 265 691 306 646 306 568 c 306 527 295 489 274 461 c 200 359 200 359 187 324 c 177 296 173 271 173 223 c 173 191 l h 193 110 m 158 110 130 82 130 48 c 130 13 158 -15 192 -15 c 227 -15 255 13 255 48 c 255 82 227 110 193 110 c h"],"@":[737,"637 188 m 582 90 498 37 399 37 c 224 37 99 172 99 361 c 99 549 223 685 394 685 c 464 685 522 663 570 616 c 622 567 653 497 653 428 c 653 372 632 306 600 260 c 570 218 534 191 508 191 c 493 191 482 201 482 215 c 482 223 484 233 486 245 c 559 534 l 471 534 l 455 478 l 443 520 415 543 377 543 c 333 543 279 514 240 471 c 199 424 176 364 176 302 c 176 259 187 223 209 198 c 231 171 268 153 301 153 c 341 153 369 174 409 232 c 408 224 408 219 408 212 c 408 173 436 147 477 147 c 514 147 557 165 596 198 c 664 254 705 343 705 435 c 705 601 564 736 389 736 c 192 736 43 572 43 355 c 43 146 193 -14 391 -14 c 522 -14 646 67 698 188 c h 391 502 m 419 502 436 474 436 430 c 436 370 391 193 314 193 c 283 193 266 221 266 271 c 266 329 313 502 391 502 c h"],"A":[722,"378 736 m 336 736 l 106 153 l 79 75 53 51 -4 47 c -8 47 l -8 0 l 257 0 l 257 47 l 237 47 l 183 47 156 66 156 104 c 156 117 159 129 165 146 c 198 234 l 463 234 l 517 100 l 523 84 525 78 525 73 c 525 57 500 47 463 47 c 421 47 l 421 0 l 731 0 l 731 47 l 717 47 l 665 48 656 54 633 111 c h 329 572 m 442 288 l 218 288 l h"],"B":[722,"30 722 m 30 675 l 48 675 l 105 674 124 671 132 661 c 138 652 138 650 138 599 c 138 123 l 138 72 138 70 132 61 c 124 51 105 47 48 47 c 30 47 l 30 0 l 393 0 l 566 0 670 73 670 196 c 670 296 607 353 470 377 c 518 387 540 396 566 415 c 607 446 632 495 632 545 c 632 610 592 673 534 698 c 498 714 448 722 389 722 c h 250 397 m 250 625 l 250 664 263 674 316 675 c 356 675 l 454 675 516 643 516 534 c 516 435 468 397 339 397 c h 250 350 m 338 350 l 491 350 547 309 547 199 c 547 65 463 47 350 47 c 308 47 l 258 47 248 57 250 110 c h"],"C":[722,"639 729 m 601 729 l 561 670 l 488 723 451 737 382 737 c 287 737 206 697 139 617 c 75 541 45 457 45 354 c 45 138 186 -15 383 -15 c 543 -15 645 79 668 247 c 621 255 l 594 106 518 32 395 32 c 247 32 177 134 177 350 c 177 464 192 539 226 599 c 257 655 318 690 383 690 c 453 690 515 653 553 589 c 572 556 586 519 610 440 c 654 440 l h"],"D":[778,"29 0 m 365 0 l 454 0 522 14 575 44 c 676 101 732 215 732 365 c 732 503 682 611 590 671 c 535 706 461 722 347 722 c 29 722 l 29 675 l 48 675 l 104 674 123 671 131 661 c 137 652 137 650 137 599 c 137 123 l 137 72 137 70 131 61 c 123 51 104 48 48 47 c 29 47 l h 306 47 m 255 47 249 53 249 102 c 249 619 l 249 668 256 675 306 675 c 358 675 l 529 675 600 582 600 361 c 600 137 536 47 374 47 c h"],"E":[722,"630 722 m 29 722 l 29 675 l 47 675 l 104 674 123 671 131 661 c 137 652 137 650 137 599 c 137 123 l 137 72 137 70 131 61 c 123 51 104 47 47 47 c 29 47 l 29 0 l 643 0 l 663 267 l 619 267 l 581 89 540 51 387 47 c 321 47 l 261 49 246 59 249 95 c 249 350 l 269 350 l 372 354 409 317 413 206 c 460 206 l 460 534 l 413 534 l 407 436 368 397 273 397 c 249 397 l 249 625 l 248 667 258 674 312 675 c 364 675 l 528 676 569 640 601 467 c 644 467 l h"],"F":[667,"624 722 m 29 722 l 29 675 l 47 675 l 104 674 123 671 131 661 c 137 652 137 650 137 599 c 137 123 l 137 72 137 70 131 61 c 123 51 104 47 47 47 c 29 47 l 29 0 l 372 0 l 372 47 l 339 47 l 282 47 263 51 255 61 c 249 70 249 73 249 123 c 249 350 l 269 350 l 372 354 409 317 413 206 c 460 206 l 460 534 l 413 534 l 407 436 368 398 273 397 c 249 397 l 249 625 l 248 667 258 674 312 675 c 358 675 l 522 676 563 639 594 467 c 638 467 l h"],"G":[778,"650 729 m 612 729 l 573 669 l 508 720 464 737 391 737 c 312 737 250 715 187 664 c 88 584 42 483 42 348 c 42 246 71 161 130 96 c 192 26 284 -15 380 -15 c 464 -15 523 11 588 76 c 625 -14 l 667 -14 l 667 206 l 667 257 667 259 673 268 c 682 279 700 282 757 282 c 772 282 l 772 329 l 454 329 l 454 282 l 473 282 l 557 282 564 277 564 221 c 564 178 557 139 544 115 c 519 66 455 32 390 32 c 325 32 261 65 227 115 c 190 171 174 241 174 348 c 174 571 248 690 387 690 c 501 690 580 608 621 448 c 664 448 l h"],"H":[833,"584 347 m 584 123 l 584 72 584 70 578 61 c 570 51 551 47 494 47 c 476 47 l 476 0 l 804 0 l 804 47 l 786 47 l 729 47 710 51 702 61 c 696 70 696 71 696 123 c 696 599 l 696 651 696 652 702 661 c 711 672 729 675 786 675 c 804 675 l 804 722 l 480 722 l 480 675 l 494 675 l 551 675 569 672 578 661 c 584 652 584 650 584 599 c 584 401 l 249 401 l 249 599 l 249 650 249 652 256 661 c 264 672 282 675 339 675 c 358 675 l 358 722 l 29 722 l 29 675 l 47 675 l 104 675 122 672 131 661 c 137 652 137 650 137 599 c 137 123 l 137 73 137 70 131 61 c 123 51 104 47 47 47 c 29 47 l 29 0 l 358 0 l 358 47 l 339 47 l 282 48 264 51 256 61 c 249 70 249 72 249 123 c 249 347 l h"],"I":[407,"38 675 m 58 675 l 115 674 134 671 142 661 c 148 652 148 649 148 599 c 148 123 l 148 73 148 70 142 61 c 134 51 115 47 58 47 c 38 47 l 38 0 l 369 0 l 369 47 l 349 47 l 293 47 274 50 266 61 c 260 70 260 72 260 123 c 260 599 l 260 650 260 652 266 661 c 274 671 292 674 349 675 c 369 675 l 369 722 l 38 722 l h"],"J":[556,"209 675 m 227 675 l 284 674 303 671 311 661 c 317 652 317 650 317 599 c 317 277 l 317 189 314 149 304 118 c 285 62 244 32 186 32 c 144 32 105 49 84 76 c 73 90 65 110 65 122 c 65 131 70 138 77 138 c 80 138 l 97 134 105 133 117 133 c 153 133 180 164 180 205 c 180 247 149 277 105 277 c 47 277 5 226 5 155 c 5 107 27 58 63 28 c 97 -1 143 -15 203 -15 c 292 -15 356 14 391 70 c 417 110 428 170 428 268 c 428 599 l 428 650 428 652 435 661 c 442 671 461 674 518 675 c 537 675 l 537 722 l 209 722 l h"],"K":[778,"250 327 m 250 599 l 250 650 250 652 257 661 c 264 671 283 674 340 675 c 359 675 l 359 722 l 30 722 l 30 675 l 48 675 l 105 674 124 671 132 661 c 138 652 138 649 138 599 c 138 123 l 138 73 138 70 132 61 c 124 51 105 47 48 47 c 30 47 l 30 0 l 359 0 l 359 47 l 340 47 l 283 48 265 51 257 61 c 250 70 250 72 250 123 c 250 250 l 366 367 l 540 112 l 556 88 560 80 560 70 c 560 53 541 47 492 47 c 461 47 l 461 0 l 803 0 l 803 47 l 784 47 l 727 48 716 53 686 97 c 444 446 l 593 595 l 641 646 702 675 762 675 c 762 722 l 454 722 l 454 675 l 479 675 l 525 675 544 666 544 645 c 544 631 524 603 495 573 c h"],"L":[667,"646 274 m 602 274 l 569 94 524 50 369 47 c 327 47 l 267 49 252 59 255 95 c 255 599 l 255 649 255 652 261 661 c 269 671 288 674 345 675 c 363 675 l 363 722 l 35 722 l 35 675 l 53 675 l 110 674 129 671 137 661 c 143 652 143 650 143 599 c 143 123 l 143 72 143 70 137 61 c 129 51 110 47 53 47 c 35 47 l 35 0 l 625 0 l h"],"M":[944,"287 722 m 29 722 l 29 675 l 48 675 l 105 674 124 671 131 661 c 138 652 138 651 138 599 c 138 216 l 138 80 119 52 22 47 c 22 0 l 307 0 l 307 47 l 211 52 192 80 192 216 c 192 658 l 430 0 l 470 0 l 693 658 l 693 123 l 693 72 693 70 687 60 c 679 50 660 47 603 47 c 585 47 l 585 0 l 913 0 l 913 47 l 895 47 l 838 47 819 50 811 60 c 805 70 805 71 805 123 c 805 599 l 805 650 805 652 811 661 c 819 671 838 674 895 675 c 913 675 l 913 722 l 662 722 l 479 189 l h"],"N":[815,"225 722 m 19 722 l 19 675 l 44 675 l 101 673 120 666 136 642 c 136 217 l 136 81 117 52 20 47 c 20 0 l 305 0 l 305 47 l 209 52 190 81 190 217 c 190 588 l 636 -14 l 678 -14 l 678 505 l 678 641 697 670 794 675 c 794 722 l 509 722 l 509 675 l 605 670 624 642 624 505 c 624 191 l h"],"O":[778,"393 737 m 182 737 45 564 45 360 c 45 161 182 -15 389 -15 c 585 -15 733 147 733 361 c 733 573 585 737 393 737 c h 392 690 m 459 690 515 659 551 604 c 588 545 601 484 601 361 c 601 239 588 178 551 118 c 515 62 460 32 389 32 c 318 32 263 61 227 118 c 189 178 177 239 177 363 c 177 484 190 544 227 604 c 264 662 317 690 392 690 c h"],"P":[667,"248 321 m 361 321 l 451 321 498 328 539 347 c 609 381 649 445 649 524 c 649 683 509 722 378 722 c 28 722 l 28 675 l 46 675 l 103 674 122 671 130 661 c 136 652 136 650 136 599 c 136 123 l 136 72 136 70 130 61 c 122 51 103 47 46 47 c 28 47 l 28 0 l 364 0 l 364 47 l 338 47 l 281 47 262 51 254 61 c 248 70 248 72 248 123 c h 248 368 m 248 624 l 248 670 253 675 309 675 c 373 675 l 477 675 526 626 526 520 c 526 417 475 368 369 368 c h"],"Q":[778,"703 -20 m 698 -84 688 -108 663 -108 c 634 -108 610 -66 576 43 c 680 129 734 241 734 369 c 734 575 581 737 388 737 c 185 737 45 554 45 360 c 45 150 199 -15 395 -15 c 429 -15 451 -12 484 0 c 488 -120 538 -189 620 -189 c 700 -189 749 -125 748 -20 c h 550 119 m 524 213 463 265 379 265 c 295 265 235 209 235 129 c 235 126 235 119 236 111 c 196 164 177 244 177 360 c 177 503 210 690 389 690 c 465 690 530 653 561 591 c 590 535 602 466 602 363 c 602 246 588 181 550 119 c h 480 54 m 450 38 425 32 386 32 c 320 32 281 64 281 119 c 281 178 319 218 374 218 c 445 218 480 163 480 54 c h"],"R":[722,"246 350 m 304 350 l 405 346 445 305 456 195 c 461 144 l 473 31 510 -15 589 -15 c 671 -15 710 40 713 160 c 671 160 l 667 91 655 61 628 61 c 605 61 595 78 578 147 c 562 210 l 540 302 501 344 423 364 c 567 384 636 442 636 543 c 636 657 540 722 372 722 c 26 722 l 26 675 l 44 675 l 101 674 120 671 128 661 c 134 652 134 650 134 599 c 134 122 l 134 72 134 70 128 60 c 120 50 101 47 44 47 c 26 47 l 26 0 l 354 0 l 354 47 l 336 47 l 279 47 260 50 252 60 c 246 70 246 72 246 122 c h 246 397 m 246 617 l 244 672 249 676 315 675 c 369 675 l 468 675 513 633 513 542 c 513 437 457 397 356 397 c h"],"S":[630,"546 728 m 509 728 l 469 668 l 421 713 358 737 287 737 c 155 737 68 654 68 528 c 68 419 122 365 269 327 c 364 303 l 438 284 445 282 466 266 c 496 243 512 210 512 171 c 512 131 497 98 467 70 c 434 42 401 31 346 31 c 195 31 120 142 94 277 c 51 277 l 55 -8 l 94 -8 l 139 60 l 206 5 261 -15 349 -15 c 496 -15 590 71 590 205 c 590 268 570 320 530 358 c 503 384 464 401 384 421 c 277 448 l 188 471 146 510 146 571 c 146 641 203 689 288 689 c 417 689 488 582 515 468 c 558 468 l h"],"T":[667,"633 722 m 34 722 l 19 444 l 62 444 l 76 545 103 675 231 675 c 264 675 278 664 278 639 c 278 123 l 278 72 278 70 272 61 c 264 51 245 47 188 47 c 162 47 l 162 0 l 505 0 l 505 47 l 479 47 l 423 47 404 51 396 61 c 390 70 390 72 390 123 c 390 639 l 390 664 404 675 437 675 c 565 675 591 544 605 444 c 648 444 l h"],"U":[815,"514 675 m 610 670 629 642 629 505 c 629 284 l 629 204 624 172 605 137 c 573 75 508 39 427 39 c 358 39 300 65 267 110 c 240 147 235 171 235 264 c 235 599 l 235 650 235 652 241 661 c 249 671 268 674 325 675 c 344 675 l 344 722 l 17 722 l 17 675 l 34 675 l 90 674 109 671 117 661 c 123 652 123 650 123 599 c 123 201 l 126 148 134 116 153 88 c 199 22 287 -15 400 -15 c 513 -15 591 19 639 90 c 671 136 683 189 683 278 c 683 505 l 682 641 702 670 799 675 c 799 722 l 514 722 l h"],"V":[722,"393 155 m 210 619 l 205 632 202 645 202 650 c 202 668 219 675 264 675 c 304 675 l 304 722 l -8 722 l -8 675 l 12 675 l 58 674 73 663 89 619 c 342 -15 l 382 -15 l 612 577 l 642 655 663 673 721 675 c 731 675 l 731 722 l 460 722 l 460 675 l 479 675 l 530 675 560 655 560 623 c 560 609 555 587 548 567 c h"],"W":[981,"349 182 m 205 630 l 202 640 200 650 200 655 c 200 670 211 675 243 675 c 288 675 l 288 722 l 6 722 l 6 675 l 25 675 l 68 675 73 671 85 636 c 301 -15 l 344 -15 l 492 482 l 654 -15 l 695 -15 l 871 572 l 892 649 915 673 972 675 c 976 675 l 976 722 l 731 722 l 731 675 l 739 675 l 797 675 825 658 825 623 c 825 613 823 599 819 588 c 699 182 l 561 620 l 554 640 554 641 554 648 c 554 657 560 666 569 670 c 580 674 587 675 626 675 c 642 675 l 642 722 l 353 722 l 353 675 l 376 675 l 419 674 431 668 439 644 c 465 566 l h"],"X":[704,"389 400 m 522 581 l 574 653 603 673 659 675 c 675 675 l 675 722 l 400 722 l 400 675 l 414 675 l 462 675 483 663 483 636 c 483 625 480 618 469 602 c 361 445 l 228 637 l 221 647 217 657 217 662 c 217 672 226 675 265 675 c 303 675 l 303 722 l -6 722 l -6 675 l 11 675 l 65 674 73 670 95 637 c 292 352 l 130 127 l 86 68 52 48 -1 47 c -5 47 l -5 0 l 279 0 l 279 47 l 254 47 l 214 47 189 65 189 95 c 189 108 195 124 205 139 c 321 307 l 470 96 l 479 84 483 73 483 65 c 483 49 479 48 416 47 c 388 47 l 388 0 l 716 0 l 716 47 l 704 47 l 637 48 631 51 599 99 c h"],"Y":[704,"389 357 m 221 628 l 213 640 210 649 210 656 c 210 669 222 675 249 675 c 308 675 l 308 722 l -13 722 l -13 675 l 9 675 l 54 674 66 668 90 629 c 306 287 l 306 123 l 306 72 306 70 300 61 c 292 51 273 47 216 47 c 190 47 l 190 0 l 533 0 l 533 47 l 507 47 l 450 48 432 51 424 61 c 418 70 418 71 418 123 c 418 299 l 567 568 l 610 648 641 672 705 675 c 713 675 l 713 722 l 429 722 l 429 675 l 452 675 l 506 675 529 662 529 630 c 529 615 523 595 513 578 c h"],"Z":[611,"569 722 m 73 722 l 53 469 l 98 469 l 131 637 167 674 303 675 c 433 675 l 24 36 l 24 0 l 557 0 l 575 278 l 528 278 l 500 97 460 52 324 47 c 158 47 l 569 686 l h"],"[":[333,"156 -72 m 156 685 l 297 685 l 297 722 l 66 722 l 66 -108 l 297 -108 l 297 -72 l h"],"\\":[606,"132 737 m 74 737 l 474 0 l 532 0 l h"],"]":[333,"176 686 m 176 -71 l 36 -71 l 36 -108 l 266 -108 l 266 722 l 36 722 l 36 686 l h"],"^":[606,"554 318 m 346 722 l 261 722 l 52 318 l 139 318 l 304 629 l 467 318 l h"],"_":[500,"0 -73 m 0 -134 l 500 -134 l 500 -73 l h"],"`":[333,"242 535 m 102 675 l 77 700 68 706 52 706 c 32 706 17 691 17 671 c 17 657 27 642 42 632 c 201 535 l h"],"a":[556,"452 322 m 452 385 441 417 412 441 c 379 468 330 481 266 481 c 153 481 71 428 71 355 c 71 318 94 294 129 294 c 161 294 183 315 183 345 c 183 358 178 372 168 386 c 162 393 161 395 161 400 c 161 420 201 438 249 438 c 281 438 316 428 332 413 c 351 397 358 373 358 328 c 358 289 l 254 271 221 263 172 244 c 85 212 44 166 44 102 c 44 30 100 -15 189 -15 c 258 -15 320 13 363 64 c 379 13 404 -7 451 -7 c 496 -7 543 22 543 51 c 543 58 539 63 533 63 c 529 63 525 62 518 59 c 504 53 498 52 490 52 c 462 52 452 70 452 121 c h 358 200 m 358 140 355 126 338 100 c 313 63 268 38 224 38 c 178 38 145 71 145 116 c 145 158 166 188 210 209 c 241 223 280 233 358 246 c h"],"b":[556,"180 737 m 8 726 l 8 683 l 43 683 l 81 682 86 676 86 633 c 86 244 l 86 105 80 29 68 -14 c 106 -14 l 155 64 l 196 10 243 -15 305 -15 c 429 -15 520 91 520 236 c 520 380 436 481 316 481 c 255 481 218 460 180 403 c h 298 430 m 373 430 415 357 415 226 c 415 99 374 28 301 28 c 222 28 175 101 175 224 c 175 358 218 430 298 430 c h"],"c":[444,"387 147 m 355 75 321 46 269 46 c 189 46 139 119 139 236 c 139 358 188 438 262 438 c 292 438 318 424 318 408 c 318 405 317 402 312 396 c 296 377 292 367 292 350 c 292 317 317 294 352 294 c 388 294 413 322 413 362 c 413 430 346 481 257 481 c 127 481 34 375 34 225 c 34 83 119 -15 243 -15 c 332 -15 383 26 426 132 c h"],"d":[574,"380 -7 m 554 0 l 554 43 l 536 43 l 479 46 474 52 474 116 c 474 737 l 278 726 l 278 683 l 337 683 l 375 682 380 676 380 633 c 380 407 l 343 458 300 481 242 481 c 129 481 43 372 43 228 c 43 86 126 -15 242 -15 c 305 -15 348 12 380 72 c h 262 427 m 303 427 342 397 360 351 c 373 321 379 280 379 231 c 379 114 333 39 261 39 c 190 39 148 105 148 216 c 148 276 154 321 167 354 c 184 399 221 427 262 427 c h"],"e":[500,"465 225 m 466 375 381 481 259 481 c 131 481 35 370 35 220 c 35 79 126 -15 261 -15 c 357 -15 424 32 465 127 c 430 146 l 389 69 347 39 280 39 c 229 39 192 60 166 105 c 148 135 140 170 141 225 c h 142 268 m 142 338 174 438 258 438 c 318 438 358 385 358 304 c 358 276 349 268 317 268 c h"],"f":[333,"201 466 m 201 523 l 201 573 204 606 212 626 c 228 670 263 697 303 697 c 324 697 337 691 337 680 c 337 676 337 675 331 667 c 325 658 322 646 322 635 c 322 605 346 582 377 582 c 410 582 433 607 433 643 c 433 701 383 737 302 737 c 233 737 182 713 147 663 c 117 621 107 578 107 497 c 107 466 l 19 466 l 19 423 l 107 423 l 107 76 l 106 62 105 56 101 50 c 94 41 75 37 32 36 c 28 36 l 28 0 l 295 0 l 295 36 l 277 36 l 210 38 201 43 201 79 c 201 423 l 311 423 l 311 466 l h"],"g":[537,"196 74 m 141 75 138 76 126 83 c 119 87 114 98 114 109 c 114 139 141 152 208 154 c 302 156 317 158 351 173 c 411 200 444 252 444 318 c 444 358 435 383 408 416 c 425 434 434 440 442 440 c 447 440 450 437 452 426 c 456 402 472 389 497 389 c 523 389 542 410 542 437 c 542 471 515 495 476 495 c 444 495 426 485 380 443 c 338 471 306 481 256 481 c 137 481 59 415 59 315 c 59 256 91 206 143 181 c 76 166 48 136 48 81 c 48 37 68 11 115 -5 c 53 -28 23 -59 23 -100 c 23 -130 43 -158 75 -175 c 114 -195 162 -203 234 -203 c 401 -203 484 -150 484 -45 c 484 5 461 45 425 60 c 398 70 366 74 298 74 c h 255 438 m 317 438 352 395 352 317 c 352 239 314 192 251 192 c 189 192 150 239 150 314 c 150 393 188 438 255 438 c h 246 -12 m 329 -12 335 -12 349 -14 c 390 -18 414 -40 414 -72 c 414 -129 349 -162 238 -162 c 153 -162 106 -137 106 -92 c 106 -59 124 -37 172 -12 c h"],"h":[611,"200 737 m 15 726 l 15 683 l 63 683 l 101 682 106 676 106 633 c 106 75 l 105 61 104 55 100 50 c 93 41 74 37 31 36 c 27 36 l 27 0 l 280 0 l 280 36 l 276 36 l 209 38 200 43 200 79 c 200 227 l 200 276 207 321 218 344 c 240 389 284 420 327 420 c 353 420 383 405 397 385 c 413 363 420 333 420 284 c 420 75 l 419 61 418 55 414 50 c 407 41 387 37 344 36 c 340 36 l 340 0 l 593 0 l 593 36 l 589 36 l 523 38 514 43 514 79 c 514 280 l 514 352 511 370 493 404 c 468 453 418 481 358 481 c 293 481 245 452 200 385 c h"],"i":[315,"159 715 m 127 715 101 689 101 657 c 101 625 127 599 158 599 c 191 599 217 625 217 657 c 217 689 191 715 159 715 c h 206 466 m 18 455 l 18 412 l 69 412 l 107 411 112 405 112 362 c 112 76 l 111 61 110 55 106 50 c 99 41 80 37 37 36 c 30 36 l 30 0 l 289 0 l 289 36 l 282 36 l 215 38 206 43 206 79 c h"],"j":[296,"160 715 m 128 715 102 689 102 657 c 102 625 128 599 159 599 c 192 599 218 625 218 657 c 218 689 192 715 160 715 c h 207 466 m 12 455 l 12 412 l 70 412 l 108 411 113 405 113 362 c 113 23 l 113 -58 108 -96 94 -125 c 84 -145 61 -160 39 -160 c 25 -160 14 -154 14 -147 c 14 -143 15 -141 19 -131 c 24 -121 26 -114 26 -107 c 26 -82 2 -60 -26 -60 c -58 -60 -82 -85 -82 -120 c -82 -169 -37 -202 30 -202 c 86 -202 137 -178 166 -137 c 197 -93 207 -42 207 71 c h"],"k":[593,"199 242 m 199 737 l 14 726 l 14 683 l 62 683 l 100 682 105 676 105 633 c 105 75 l 104 61 103 55 99 50 c 92 41 73 37 30 36 c 26 36 l 26 0 l 279 0 l 279 36 l 275 36 l 208 38 199 43 199 79 c 199 180 l 260 238 l 379 71 l 384 63 386 58 386 54 c 386 40 375 36 342 36 c 323 36 l 323 0 l 587 0 l 587 36 l 531 41 511 53 470 105 c 328 299 l 373 343 l 432 400 474 422 542 430 c 542 466 l 279 466 l 279 430 l 310 430 l 342 430 357 424 357 411 c 357 400 350 388 334 372 c h"],"l":[315,"204 737 m 19 726 l 19 683 l 68 683 l 105 682 110 676 110 633 c 110 76 l 109 61 108 55 104 50 c 97 41 78 37 35 36 c 28 36 l 28 0 l 287 0 l 287 36 l 280 36 l 213 38 204 43 204 79 c h"],"m":[889,"201 466 m 23 455 l 23 412 l 64 412 l 102 411 107 405 107 362 c 107 76 l 106 61 105 55 101 50 c 94 41 75 37 32 36 c 28 36 l 28 0 l 280 0 l 280 36 l 276 36 l 210 38 201 43 201 80 c 201 265 l 201 354 250 420 315 420 c 372 420 401 379 401 298 c 401 75 l 400 62 399 55 394 50 c 388 41 368 37 325 36 c 321 36 l 321 0 l 574 0 l 574 36 l 570 36 l 504 38 495 43 495 79 c 495 256 l 495 356 540 420 610 420 c 667 420 695 377 695 287 c 695 76 l 694 62 693 55 688 50 c 682 41 662 37 619 36 c 615 36 l 615 0 l 868 0 l 868 36 l 864 36 l 798 38 789 43 789 80 c 789 307 l 789 369 783 390 757 424 c 728 461 687 481 639 481 c 574 481 526 450 483 381 c 466 441 412 481 345 481 c 284 481 240 452 201 389 c h"],"n":[611,"200 466 m 27 455 l 27 412 l 63 412 l 101 411 106 405 106 362 c 106 76 l 105 61 104 55 100 50 c 93 41 74 37 31 36 c 27 36 l 27 0 l 280 0 l 280 36 l 276 36 l 209 38 200 43 200 79 c 200 227 l 200 276 207 321 218 344 c 239 389 284 420 327 420 c 353 420 383 406 398 385 c 413 363 420 333 420 285 c 420 76 l 419 61 418 55 414 50 c 407 41 387 37 344 36 c 340 36 l 340 0 l 593 0 l 593 36 l 589 36 l 523 38 514 43 514 79 c 514 280 l 514 352 511 370 493 404 c 468 452 418 481 358 481 c 293 481 244 451 200 385 c h"],"o":[500,"252 481 m 129 481 34 372 34 232 c 34 95 130 -15 250 -15 c 370 -15 466 95 466 233 c 466 370 370 481 252 481 c h 252 438 m 322 438 361 365 361 233 c 361 100 322 28 250 28 c 178 28 139 100 139 232 c 139 368 177 438 252 438 c h"],"p":[574,"201 466 m 28 455 l 28 412 l 64 412 l 102 411 107 405 107 362 c 107 -127 l 106 -141 105 -147 101 -152 c 94 -161 75 -165 32 -166 c 28 -166 l 28 -202 l 288 -202 l 288 -166 l 277 -166 l 210 -164 201 -159 201 -123 c 201 66 l 234 8 271 -15 333 -15 c 466 -15 535 116 535 235 c 535 348 466 481 339 481 c 277 481 236 455 201 395 c h 321 427 m 390 427 430 358 430 241 c 430 112 390 39 318 39 c 246 39 200 113 200 228 c 200 353 245 427 321 427 c h"],"q":[556,"449 466 m 402 398 l 362 454 313 481 250 481 c 128 481 36 370 36 222 c 36 85 122 -15 239 -15 c 301 -15 335 3 375 58 c 375 -127 l 374 -141 373 -147 369 -152 c 362 -161 343 -165 299 -166 c 288 -166 l 288 -202 l 548 -202 l 548 -166 l 544 -166 l 478 -164 469 -159 469 -123 c 469 309 l 470 366 470 370 470 381 c 472 400 475 414 486 466 c h 259 438 m 299 438 335 412 354 370 c 369 337 375 302 375 244 c 375 107 337 39 259 39 c 184 39 141 108 141 228 c 141 369 180 438 259 438 c h"],"r":[444,"198 466 m 21 455 l 21 412 l 62 412 l 100 411 105 405 105 362 c 105 76 l 104 61 103 55 99 50 c 92 41 72 37 29 36 c 25 36 l 25 0 l 292 0 l 292 36 l 274 36 l 207 38 198 43 198 79 c 198 133 l 199 301 259 429 337 433 c 323 417 319 407 319 388 c 319 356 342 333 374 333 c 411 333 435 360 435 400 c 435 449 401 481 348 481 c 285 481 231 431 198 342 c h"],"s":[463,"390 477 m 355 477 l 326 441 l 290 469 254 481 204 481 c 116 481 58 424 58 336 c 58 242 119 218 199 199 c 252 187 l 331 168 359 148 359 108 c 359 61 318 28 260 28 c 175 28 115 82 91 182 c 51 182 l 51 -7 l 86 -7 l 121 34 l 162 1 207 -15 258 -15 c 356 -15 421 46 421 139 c 421 183 407 217 379 240 c 355 261 335 269 274 282 c 224 293 l 169 305 169 305 151 315 c 129 325 116 346 116 368 c 116 409 154 437 209 437 c 291 437 331 379 355 309 c 390 309 l h"],"t":[389,"194 466 m 194 664 l 153 664 l 143 534 99 468 18 462 c 18 423 l 100 423 l 100 168 l 100 98 102 73 112 50 c 128 8 168 -15 226 -15 c 316 -15 374 53 374 159 c 374 165 374 172 373 182 c 331 182 l 328 92 302 46 253 46 c 230 46 210 58 203 75 c 197 89 194 114 194 150 c 194 423 l 341 423 l 341 466 l h"],"u":[611,"412 -7 m 594 0 l 594 43 l 569 43 l 511 45 506 51 506 116 c 506 466 l 318 455 l 318 412 l 369 412 l 407 411 412 405 412 362 c 412 239 l 412 152 391 46 281 46 c 250 46 224 57 211 77 c 198 96 196 106 196 161 c 196 466 l 21 455 l 21 412 l 59 412 l 97 411 102 405 102 362 c 102 146 l 102 95 106 72 121 49 c 148 8 196 -15 256 -15 c 322 -15 368 12 412 76 c h"],"v":[537,"295 121 m 181 385 l 178 393 176 401 176 407 c 176 424 189 430 230 430 c 244 430 l 244 466 l 8 466 l 8 430 l 16 430 l 54 430 68 420 82 387 c 254 -15 l 289 -15 l 431 336 l 459 404 483 427 524 430 c 528 430 l 528 466 l 328 466 l 328 430 l 342 430 l 377 430 396 418 396 395 c 396 383 393 368 387 353 c h"],"w":[778,"547 129 m 449 386 l 446 393 445 399 445 407 c 445 425 454 430 487 430 c 511 430 l 511 466 l 287 466 l 287 430 l 304 430 l 336 429 349 421 357 393 c 365 367 l 277 134 l 180 385 l 178 392 176 401 176 407 c 176 424 187 430 217 430 c 235 430 l 235 466 l 15 466 l 15 430 l 33 430 l 61 429 74 417 85 381 c 235 -15 l 270 -15 l 389 301 l 511 -15 l 542 -15 l 682 354 l 704 413 719 429 756 430 c 763 430 l 763 466 l 574 466 l 574 430 l 591 430 l 626 430 640 420 640 393 c 640 383 637 370 632 357 c h"],"x":[537,"309 255 m 423 388 l 448 417 471 430 498 430 c 507 430 l 507 466 l 300 466 l 300 430 l 319 430 l 349 430 364 423 364 408 c 364 398 357 384 344 368 c 281 292 l 204 390 l 198 398 194 406 194 412 c 194 425 207 430 238 430 c 252 430 l 252 466 l 15 466 l 15 430 l 52 427 66 418 98 376 c 220 223 l 105 89 l 71 51 42 35 15 36 c 9 36 l 9 0 l 220 0 l 220 36 l 205 36 l 182 36 177 37 170 40 c 162 45 156 54 156 63 c 156 70 159 79 164 85 c 248 185 l 324 84 l 331 74 337 61 337 54 c 337 41 322 36 284 36 c 277 36 l 277 0 l 529 0 l 529 36 l 522 36 l 487 36 464 49 435 85 c h"],"y":[537,"300 127 m 190 384 l 186 394 184 399 184 404 c 184 423 196 430 230 430 c 251 430 l 251 466 l 13 466 l 13 430 l 24 430 l 58 429 71 419 92 376 c 255 7 l 238 -28 l 202 -104 155 -157 123 -157 c 114 -157 107 -153 107 -147 c 107 -145 108 -142 109 -138 c 112 -129 114 -120 114 -112 c 114 -86 93 -67 63 -67 c 28 -67 3 -93 3 -129 c 3 -174 41 -206 94 -206 c 147 -206 192 -180 232 -126 c 263 -85 283 -43 327 66 c 441 349 l 464 407 486 429 525 430 c 531 430 l 531 466 l 331 466 l 331 430 l 347 430 l 385 430 401 419 401 393 c 401 382 398 370 391 353 c h"],"z":[481,"428 466 m 67 466 l 58 297 l 98 297 l 106 386 145 424 225 423 c 312 423 l 39 36 l 39 0 l 428 0 l 435 179 l 395 179 l 385 81 346 42 257 43 c 155 43 l 428 430 l h"],"{":[333,"66 291 m 133 270 144 250 142 158 c 142 42 l 141 -69 171 -104 271 -108 c 297 -108 l 297 -74 l 235 -72 216 -43 216 52 c 216 182 l 214 255 201 277 149 307 c 201 337 214 360 216 432 c 216 562 l 216 657 235 686 297 688 c 297 722 l 271 722 l 171 718 141 683 142 572 c 142 456 l 144 364 133 344 66 323 c h"],"|":[606,"342 722 m 264 722 l 264 -244 l 342 -244 l h"],"}":[333,"267 323 m 200 344 188 364 190 456 c 190 572 l 191 683 161 717 61 722 c 36 722 l 36 688 l 98 686 116 657 116 562 c 116 432 l 118 360 131 337 183 307 c 130 277 118 255 116 182 c 116 52 l 116 -43 98 -72 36 -74 c 36 -108 l 61 -108 l 161 -103 191 -68 190 42 c 190 158 l 188 250 200 270 267 291 c h"],"~":[606,"104 182 m 132 224 162 247 190 247 c 210 247 212 246 270 219 c 316 196 l 366 173 389 165 415 165 c 463 165 518 207 555 272 c 502 310 l 475 268 444 245 416 245 c 396 245 392 246 336 273 c 290 295 l 236 321 217 327 191 327 c 143 327 88 285 51 220 c h"],"\u266d":[444,"106 -46 m 136 -46 249 18 312 84 c 363 139 377 213 377 264 c 377 344 327 401 246 401 c 203 401 165 387 133 359 c 138 771 l 138 784 127 794 114 794 c 99 794 l 87 794 75 784 75 771 c 83 -23 l 83 -36 93 -46 106 -46 c h 217 326 m 274 326 281 267 281 244 c 281 153 206 89 139 40 c 136 38 133 36 130 33 c 132 280 l 134 285 142 296 157 306 c 169 315 192 326 217 326 c h"],"\u266f":[455,"374 501 m 382 503 389 511 389 519 c 389 597 l 389 602 386 608 382 611 c 379 614 374 616 371 616 c 370 616 368 615 367 615 c 324 606 l 324 803 l 287 803 l 287 599 l 169 574 l 169 761 l 132 761 l 132 567 l 81 556 l 73 554 66 546 66 538 c 66 461 l 66 456 69 450 73 447 c 78 444 82 443 88 443 c 132 452 l 132 234 l 81 223 l 73 221 66 213 66 205 c 66 128 l 66 124 69 117 73 114 c 76 112 81 110 84 110 c 85 110 l 86 110 87 110 88 111 c 132 120 l 132 -77 l 169 -77 l 169 127 l 287 151 l 287 -35 l 324 -35 l 324 158 l 374 169 l 382 170 389 178 389 186 c 389 264 l 389 269 386 276 382 279 c 380 281 374 283 371 283 c 370 283 368 283 367 282 c 324 273 l 324 491 l h 169 460 m 287 484 l 287 266 l 169 241 l h"],"\u266e":[409,"324 595 m 320 599 315 600 309 600 c 307 600 305 600 302 600 c 125 550 l 125 785 l 75 785 l 75 108 l 75 94 86 83 100 83 c 102 83 105 83 107 84 c 284 134 l 284 -103 l 334 -103 l 334 576 l 334 583 330 591 324 595 c h 284 469 m 284 259 l 125 214 l 125 425 l h"],"\u00b0":[400,"204 686 m 117 686 50 619 50 534 c 50 447 116 380 200 380 c 284 380 350 447 350 533 c 350 619 286 686 204 686 c h 202 629 m 252 629 293 586 293 533 c 293 479 252 437 200 437 c 148 437 106 480 106 532 c 106 587 148 629 202 629 c h"],"\u00f8":[500,"341 458 m 310 474 282 481 250 481 c 129 481 34 371 34 232 c 34 149 65 76 120 28 c 59 -91 l 109 -91 l 158 4 l 183 -9 213 -15 247 -15 c 376 -15 466 85 466 228 c 466 309 433 386 378 434 c 441 555 l 391 555 l h 158 102 m 145 138 139 175 139 229 c 139 368 177 438 251 438 c 277 438 295 430 316 409 c h 343 364 m 355 328 361 290 361 243 c 361 101 323 28 249 28 c 223 28 202 37 185 57 c h"],"\u00d8":[778,"585 674 m 525 717 463 737 390 737 c 187 737 44 555 44 360 c 44 261 85 157 151 88 c 30 -76 l 84 -76 l 183 58 l 247 8 310 -15 387 -15 c 466 -15 546 14 600 62 c 679 133 733 256 733 367 c 733 468 690 573 618 645 c 704 762 l 650 762 l h 206 163 m 186 209 176 270 176 353 c 176 575 248 690 388 690 c 454 690 505 666 542 616 c h 566 575 m 591 523 601 467 601 372 c 601 246 586 174 545 112 c 512 61 455 32 390 32 c 320 32 266 62 229 120 c h"],"\u2206":[667,"33 0 m 635 0 l 354 688 l h 104 51 m 317 509 l 506 51 l h"],"\u0394":[619,"-7 0 m 625 0 l 325 736 l 283 736 l h 89 87 m 275 572 l 446 147 l 453 130 454 125 454 119 c 454 97 431 87 384 87 c h"]}},"MuseJazzText":{"upm":1000,"g":{" ":[239,""],"!":[202,"165 119 m 165 128 164 138 162 147 c 160 156 154 161 145 161 c 139 161 130 156 116 148 c 102 140 88 131 74 120 c 60 109 47 98 36 86 c 25 74 19 66 19 59 c 19 48 l 19 37 22 27 29 18 c 37 7 48 1 61 0 c 66 0 l 67 0 68 1 69 1 c 71 2 76 5 83 8 c 90 11 94 14 95 15 c 97 18 102 24 109 32 c 116 40 123 47 130 55 c 137 63 144 70 150 78 c 156 86 160 92 162 95 c 162 97 163 101 164 107 c 165 113 165 117 165 119 c h 24 345 m 24 193 l 49 193 71 198 87 208 c 103 218 116 233 125 251 c 134 269 141 290 146 314 c 151 338 154 363 156 390 c 156 398 157 415 159 441 c 161 467 163 495 165 526 c 167 557 169 587 171 616 c 173 645 173 665 173 678 c 173 683 173 691 174 702 c 175 713 175 726 175 738 c 175 750 176 761 177 772 c 178 783 178 790 178 795 c 173 796 169 796 164 796 c 155 796 146 795 137 794 c 122 791 110 785 99 776 c 95 774 91 771 85 766 c 79 761 74 757 69 752 c 64 747 60 742 56 738 c 52 734 50 730 50 729 c 45 359 l h"],"\"":[256,"127 543 m 128 540 130 536 135 531 c 138 527 141 525 143 525 c 145 525 l 150 525 l 151 525 152 525 152 526 c 152 527 152 527 153 527 c 155 529 l 158 536 l 159 539 161 541 162 542 c 175 561 186 578 196 594 c 206 610 216 628 222 644 c 228 660 231 676 231 694 c 231 712 227 733 219 758 c 216 767 212 773 209 778 c 207 781 204 783 199 783 c 196 783 192 782 188 781 c 172 774 160 765 153 752 c 146 739 141 724 139 708 c 138 695 137 683 137 670 c 137 658 l 137 648 l 136 637 135 627 134 618 c 135 615 135 612 135 608 c 134 601 134 592 133 580 c 131 561 129 549 127 543 c h 15 542 m 15 539 18 534 22 530 c 26 526 29 524 32 524 c 37 525 l 39 526 40 526 41 527 c 42 527 43 528 44 529 c 44 531 l 44 534 45 535 46 536 c 47 539 48 541 49 542 c 60 561 71 579 80 596 c 89 613 97 629 102 646 c 106 659 108 674 108 689 c 108 699 l 107 718 102 739 91 762 c 88 771 84 777 79 782 c 77 785 74 786 71 786 c 68 786 63 784 58 781 c 42 774 32 763 26 750 c 20 737 17 722 16 706 c 15 700 15 694 15 688 c 17 658 l 17 643 l 17 634 16 625 15 618 c 16 614 17 609 17 602 c 17 580 l 17 572 17 563 16 556 c 15 549 15 544 15 542 c h"],"#":[738,"528 264 m 527 274 525 287 524 302 c 523 315 523 325 523 331 c 523 335 l 524 348 526 356 529 359 c 530 358 538 358 552 360 c 583 366 l 585 365 591 365 602 366 c 631 373 l 638 370 646 369 653 369 c 658 369 662 369 666 370 c 666 371 675 370 694 368 c 703 367 707 367 708 370 c 709 375 709 383 709 394 c 709 402 709 412 708 424 c 707 438 704 450 701 460 c 700 465 697 467 692 468 c 688 469 681 469 670 468 c 646 463 l 645 465 638 466 625 467 c 600 467 l 587 466 577 466 569 465 c 564 464 555 462 542 460 c 513 455 l 506 456 501 462 496 472 c 497 473 497 480 496 493 c 492 523 l 491 530 491 542 491 558 c 491 577 l 491 600 l 494 603 495 608 494 616 c 491 626 487 635 482 642 c 478 647 473 650 466 652 c 459 652 l 444 652 l 438 652 429 650 418 649 c 401 646 l 388 645 382 645 381 645 c 380 644 380 638 381 628 c 385 604 l 384 604 384 601 384 595 c 384 589 385 580 385 569 c 388 534 l 391 501 393 484 393 482 c 392 477 389 474 382 471 c 381 470 372 469 356 467 c 326 462 l 320 461 312 461 303 462 c 299 463 295 463 290 464 c 279 455 272 453 270 460 c 268 465 266 471 265 477 c 264 482 263 491 262 502 c 262 525 l 262 526 261 535 258 553 c 253 583 l 253 600 252 617 249 632 c 248 635 233 637 204 639 c 187 640 178 639 175 637 c 175 614 l 170 591 l 170 566 l 173 521 l 174 504 174 495 174 494 c 173 477 172 466 170 463 c 169 462 163 460 152 459 c 139 458 130 457 126 457 c 110 458 101 459 98 458 c 72 458 l 71 458 l 40 458 l 15 458 l 14 451 13 443 12 432 c 11 424 10 413 10 400 c 8 384 7 373 7 368 c 7 365 l 8 363 15 362 28 362 c 29 363 37 363 52 364 c 74 365 l 100 360 l 100 359 107 358 122 358 c 149 358 l 174 358 l 174 345 l 173 344 173 334 174 314 c 175 290 l 174 273 173 262 171 259 c 168 253 162 249 152 246 c 129 246 l 101 246 l 72 246 l 55 246 44 246 41 245 c 27 243 19 241 17 238 c 16 237 16 228 15 210 c 15 190 l 15 162 l 16 159 22 156 31 153 c 40 150 49 149 57 148 c 96 149 l 97 148 104 147 119 146 c 143 146 l 155 145 162 143 163 141 c 164 139 165 131 166 116 c 165 106 164 97 165 90 c 165 65 l 165 59 165 48 164 33 c 159 28 158 20 163 9 c 165 5 171 2 180 -1 c 206 -2 l 232 -4 l 236 -9 242 -12 249 -12 c 254 -11 259 -10 265 -8 c 267 9 l 270 36 271 50 271 51 c 271 53 271 61 270 74 c 267 105 l 266 116 266 121 267 122 c 272 129 281 134 292 138 c 293 136 299 135 309 136 c 341 143 l 341 142 345 142 352 142 c 359 142 370 143 384 143 c 420 144 l 421 143 423 137 426 126 c 428 119 429 112 430 105 c 433 90 434 75 435 61 c 434 60 434 51 435 34 c 436 20 438 12 439 9 c 440 8 447 5 458 2 c 469 -2 477 -4 482 -4 c 502 0 l 505 -4 513 -5 524 -2 c 531 -1 537 3 540 9 c 541 11 542 18 543 31 c 543 55 l 540 84 l 539 94 539 101 539 105 c 539 126 l 539 131 538 135 536 136 c 539 143 542 147 547 148 c 549 144 556 142 569 141 c 572 141 l 578 141 588 142 602 144 c 639 151 l 641 148 650 146 666 146 c 678 146 687 147 694 149 c 704 153 712 158 717 164 c 721 168 724 175 726 186 c 726 190 l 726 204 l 725 218 725 225 725 226 c 723 233 721 238 718 239 c 693 238 l 692 241 684 243 670 242 c 665 241 650 239 625 234 c 601 229 l 599 230 591 231 576 230 c 553 226 l 540 224 533 223 533 224 c 531 237 529 251 528 264 c h 425 261 m 424 246 423 239 422 238 c 419 237 402 236 371 235 c 349 237 l 332 238 323 238 320 238 c 320 238 289 237 289 237 c 276 238 269 239 267 241 c 266 242 265 250 265 265 c 265 294 l 266 298 266 308 267 324 c 268 333 268 340 268 347 c 269 364 l 270 365 282 367 305 369 c 322 371 333 372 336 372 c 351 372 l 359 372 368 372 377 371 c 403 370 416 369 416 367 c 415 360 416 352 417 341 c 418 335 420 329 423 322 c 425 309 425 302 423 300 c 425 282 l h"],"$":[438,"177 409 m 175 408 173 407 170 407 c 162 407 150 415 134 431 c 121 444 113 458 112 474 c 111 476 111 478 111 480 c 112 492 116 507 123 526 c 128 540 135 552 146 563 c 158 575 168 581 176 581 c 177 581 l 198 580 210 572 212 559 c 212 558 206 533 194 483 c h 121 148 m 79 168 l 48 176 l 19 152 l 17 140 15 128 14 116 c 48 93 l 99 61 l 145 39 l 131 -18 l 128 -31 125 -43 122 -55 c 163 -83 l 193 -79 l 204 -56 l 207 -36 l 210 -25 l 215 -9 l 238 -16 l 243 -20 247 -22 248 -22 c 264 -24 272 -25 273 -24 c 280 -22 284 -21 287 -20 c 300 -17 309 -14 316 -10 c 316 -11 329 -5 355 7 c 377 26 389 38 392 44 c 397 55 404 68 414 81 c 419 88 421 100 421 119 c 421 126 421 133 420 142 c 420 147 421 158 422 177 c 422 178 421 189 418 209 c 417 216 413 225 408 235 c 401 250 396 260 393 266 c 392 268 386 278 375 295 c 372 301 364 306 352 309 c 343 312 332 320 321 331 c 312 334 303 336 294 339 c 289 341 283 345 274 350 c 253 355 l 252 359 251 366 251 375 c 251 386 252 400 253 417 c 256 428 258 438 261 448 c 264 482 l 268 507 l 269 530 271 541 274 541 c 275 540 287 534 311 521 c 322 514 334 510 346 508 c 359 506 369 505 377 505 c 384 505 389 506 392 507 c 403 511 409 516 410 521 c 412 529 413 536 413 542 c 413 555 408 562 399 562 c 378 585 l 365 592 352 600 341 608 c 318 624 306 633 305 634 c 298 641 294 650 294 659 c 294 664 l 299 687 301 699 302 700 c 303 704 302 713 299 727 c 296 742 294 753 294 758 c 294 762 l 294 763 282 769 259 782 c 249 787 242 790 238 790 c 236 790 235 790 234 789 c 220 774 212 759 209 746 c 208 739 206 725 202 704 c 198 683 193 669 186 662 c 185 661 174 660 153 657 c 126 653 108 647 101 640 c 83 621 73 612 72 612 c 56 586 l 46 562 l 31 542 l 27 519 l 22 509 20 500 20 494 c 20 488 21 478 23 465 c 24 461 27 454 34 444 c 37 440 39 429 42 411 c 45 390 50 378 56 374 c 62 369 70 363 79 354 c 87 346 94 338 101 331 c 108 322 116 317 127 315 c 154 301 l 161 297 168 292 173 287 c 183 276 189 269 190 266 c 188 271 187 263 188 243 c 188 241 187 233 184 219 c 181 206 180 198 179 194 c 178 194 176 188 173 177 c 172 174 171 166 169 155 c 166 137 165 128 164 127 c 161 124 154 125 143 130 c 138 133 130 139 121 148 c h 290 255 m 291 255 296 248 307 233 c 316 221 322 212 325 207 c 333 190 337 179 337 174 c 337 171 l 337 162 334 151 329 136 c 322 117 315 104 309 99 c 299 89 287 83 272 82 c 262 82 l 251 82 243 85 240 90 c 239 90 239 91 239 92 c 239 97 241 110 244 129 c 246 142 249 156 253 172 c 260 202 264 219 266 223 c 275 243 283 254 290 255 c h"],"%":[610,"486 610 m 497 627 511 650 528 679 c 541 701 550 715 553 722 c 559 734 562 742 562 745 c 562 758 556 771 545 783 c 538 791 529 795 519 795 c 514 795 508 794 502 792 c 476 782 449 748 420 690 c 18 12 l 20 10 23 7 27 2 c 31 -3 34 -8 37 -12 c 40 -16 43 -19 48 -21 c 51 -22 54 -22 57 -22 c 58 -22 60 -22 62 -21 c 67 -20 74 -17 82 -10 c 90 -3 100 8 110 21 c 165 119 222 204 279 276 c 321 328 358 383 390 441 c 431 514 454 557 460 570 c 459 574 468 587 486 610 c h 225 682 m 228 679 233 673 240 663 c 243 658 246 652 248 647 c 251 639 252 633 252 628 c 253 624 252 616 250 605 c 246 586 243 576 242 573 c 241 572 235 566 223 556 c 209 545 201 539 200 539 c 192 539 l 189 539 l 180 539 170 541 160 546 c 149 551 138 560 127 573 c 111 592 103 604 103 611 c 102 636 102 649 101 649 c 96 650 93 651 93 654 c 93 660 102 671 120 686 c 129 696 141 702 154 705 c 157 706 161 706 164 706 c 171 706 180 704 190 701 c 201 698 213 691 225 682 c h 225 754 m 206 762 186 768 167 771 c 161 772 155 773 149 773 c 143 773 138 772 133 771 c 132 771 121 765 101 754 c 80 742 69 736 68 735 c 61 728 53 714 44 695 c 37 680 31 665 28 651 c 27 643 26 636 26 629 c 26 625 26 621 27 617 c 28 605 33 592 40 579 c 45 569 54 555 68 537 c 83 518 92 508 97 505 c 108 498 127 492 152 487 c 163 485 174 484 184 484 c 189 484 195 484 200 485 c 205 486 219 491 240 501 c 257 509 269 515 274 518 c 280 522 285 528 290 537 c 290 538 293 546 299 563 c 306 582 309 592 309 594 c 309 601 308 611 305 626 c 297 653 l 298 655 299 657 299 661 c 299 666 298 674 295 684 c 291 697 286 707 280 716 c 277 719 269 725 255 735 c 240 746 230 752 225 754 c h 544 318 m 530 329 510 335 484 337 c 434 328 l 385 318 l 364 308 347 296 335 282 c 316 258 302 233 293 206 c 288 190 286 173 286 155 c 288 129 l 290 116 297 99 309 80 c 319 64 330 53 341 46 c 354 39 373 32 400 25 c 419 20 433 18 443 18 c 447 18 450 18 453 19 c 462 22 486 34 523 57 c 542 69 555 79 562 86 c 572 97 579 110 583 124 c 584 129 585 143 586 167 c 587 172 587 179 587 186 c 587 193 586 202 586 213 c 585 244 585 260 584 261 c 573 286 560 305 544 318 c h 478 259 m 493 258 504 255 512 248 c 517 243 520 233 523 219 c 524 214 523 205 522 192 c 519 177 517 167 514 160 c 510 149 504 138 497 129 c 489 118 481 110 472 104 c 465 98 455 94 444 91 c 432 88 422 86 415 87 c 400 89 388 93 379 99 c 366 107 359 116 356 127 c 355 129 355 132 355 135 c 356 143 357 156 360 173 c 363 194 367 208 371 213 c 384 230 400 243 419 251 c 432 256 448 259 468 259 c h"],"&":[603,"478 124 m 470 133 466 139 466 142 c 465 143 470 150 480 162 c 485 164 494 174 506 191 c 511 198 517 212 526 231 c 534 248 539 262 542 272 c 547 287 550 302 551 316 c 552 323 553 329 553 334 c 552 341 551 346 550 348 c 553 355 554 361 555 366 c 557 385 558 402 559 416 c 559 432 558 442 557 445 c 552 457 545 463 538 463 c 537 463 l 526 463 518 457 511 445 c 511 442 l 511 437 510 428 509 414 c 508 393 507 382 506 379 c 503 368 497 348 488 321 c 471 274 461 247 458 240 c 451 228 444 223 435 226 c 433 227 430 235 425 250 c 425 254 l 425 260 422 272 417 290 c 408 318 402 337 397 346 c 391 359 381 376 366 396 c 354 411 341 425 328 438 c 301 457 l 284 470 276 477 276 478 c 296 495 l 300 500 305 509 312 522 c 316 529 322 541 329 560 c 338 583 343 596 343 598 c 344 601 344 604 344 609 c 344 618 343 632 342 649 c 341 659 339 674 336 694 c 333 709 331 718 330 723 c 325 735 321 743 316 748 c 309 751 303 754 296 757 c 280 768 268 775 260 779 c 249 785 240 789 231 790 c 218 793 207 794 199 794 c 196 793 193 793 191 793 c 176 790 160 782 145 771 c 133 762 121 750 110 733 c 108 730 101 715 90 690 c 82 673 78 662 77 658 c 75 648 74 640 74 633 c 74 630 74 626 75 623 c 76 620 82 608 92 587 c 106 558 114 541 117 538 c 122 532 136 517 161 493 c 179 478 188 471 188 470 c 188 469 180 461 163 447 c 119 410 l 85 381 67 365 66 363 c 59 353 48 331 34 296 c 26 277 21 261 20 249 c 19 241 18 228 18 211 c 18 187 l 19 158 20 140 22 133 c 28 113 38 92 53 71 c 56 67 66 57 84 42 c 99 29 109 22 112 21 c 137 10 161 3 185 0 c 193 -1 203 -2 214 -2 c 225 -2 238 -1 253 0 c 265 1 280 5 299 10 c 311 13 321 16 328 21 c 336 28 344 34 351 41 c 365 50 375 58 381 65 c 386 72 393 83 401 99 c 402 102 404 103 406 103 c 411 103 416 96 423 81 c 428 70 434 58 443 44 c 444 41 454 30 473 11 c 490 -7 500 -17 502 -18 c 522 -18 l 529 -19 534 -18 538 -18 c 544 -18 l 549 -17 554 -13 559 -8 c 563 -3 565 1 565 4 c 566 9 563 16 557 27 c 554 32 548 41 539 53 c 535 59 528 67 519 77 c 510 86 505 92 504 95 c 494 113 l h 231 397 m 232 397 l 237 397 247 389 262 374 c 298 338 318 316 321 309 c 324 302 334 280 349 245 c 350 242 351 237 351 231 c 350 223 349 212 347 198 c 344 182 332 165 311 146 c 288 127 271 115 258 111 c 255 110 252 110 248 110 c 239 110 226 112 211 117 c 194 121 175 129 155 140 c 132 153 121 175 121 207 c 121 243 123 270 126 287 c 128 296 134 307 144 321 c 156 338 168 351 179 361 c 205 384 222 396 231 397 c h 226 563 m 218 564 205 574 186 594 c 177 605 168 619 159 636 c 156 639 155 647 155 660 c 155 668 159 680 166 697 c 173 712 179 721 184 723 c 189 725 194 726 200 726 c 207 725 215 724 224 721 c 234 718 242 712 249 703 c 252 700 257 688 264 667 c 269 650 272 639 272 636 c 272 629 l 272 622 l 272 606 270 595 266 589 c 255 572 243 563 229 563 c h"],"'":[200,"18 538 m 18 535 19 530 22 524 c 25 518 27 513 28 512 c 33 512 l 42 512 l 52 522 l 72 537 90 551 107 564 c 124 577 138 590 150 604 c 162 618 171 634 178 652 c 185 670 189 693 189 721 c 189 732 188 740 186 746 c 184 752 178 756 165 756 c 145 756 130 751 119 740 c 108 729 98 716 90 700 c 82 684 75 668 70 651 c 65 634 59 621 52 610 c 51 608 49 604 46 596 c 43 588 40 580 36 573 c 32 566 28 559 25 552 c h"],"(":[220,"21 233 m 21 133 l 22 134 24 134 26 132 c 28 130 30 128 30 127 c 30 126 31 123 32 118 c 33 113 34 109 35 104 c 36 99 36 94 36 89 c 36 84 37 81 37 80 c 37 79 38 78 40 77 c 42 76 44 74 44 73 c 45 72 47 65 50 52 c 53 39 56 32 57 31 c 60 22 65 13 72 2 c 79 -9 84 -19 89 -28 c 90 -30 92 -34 93 -39 c 94 -44 95 -47 96 -48 c 129 -81 l 130 -82 131 -85 132 -89 c 133 -93 135 -95 136 -95 c 141 -95 l 152 -95 161 -91 168 -84 c 175 -77 180 -68 183 -58 c 186 -48 189 -38 190 -27 c 191 -16 192 -8 194 -1 c 201 4 l 201 5 201 7 202 10 c 203 13 203 15 203 17 c 203 23 201 28 197 32 c 193 36 188 43 181 52 c 174 61 168 66 163 69 c 158 72 153 75 150 80 c 149 82 147 86 145 92 c 143 98 141 104 138 110 c 129 128 l 126 134 125 138 124 140 c 120 143 l 117 146 l 117 148 116 153 114 162 c 112 171 111 177 110 179 c 107 185 104 190 100 196 c 96 202 93 207 91 212 c 90 215 89 221 88 232 c 87 243 85 250 84 252 c 84 257 82 259 77 259 c 77 571 l 82 570 84 573 84 578 c 85 580 87 585 88 594 c 89 603 90 609 91 611 c 91 612 92 612 94 614 c 96 616 98 617 98 618 c 98 620 99 625 100 634 c 101 643 103 648 104 650 c 104 651 107 655 113 660 c 119 665 123 669 124 671 c 129 676 131 681 131 684 c 131 698 l 131 705 130 710 129 716 c 128 722 122 725 113 725 c 107 725 102 721 97 713 c 92 705 87 696 82 685 c 77 674 72 664 68 654 c 64 644 61 636 59 631 c 55 628 l 52 625 l 48 612 45 596 42 578 c 39 560 35 544 30 531 c 30 530 28 528 26 526 c 24 524 22 524 21 524 c 21 425 l 12 418 l 12 240 l h"],")":[261,"158 191 m 158 130 l 157 130 154 129 152 128 c 150 127 149 125 149 124 c 148 121 146 116 144 107 c 142 98 142 93 142 91 c 142 90 140 88 138 87 c 136 86 135 84 135 83 c 134 82 132 79 131 74 c 130 69 129 65 128 64 c 126 59 122 54 118 50 c 114 46 111 42 109 37 c 108 36 106 32 104 27 c 102 22 102 19 102 18 c 101 15 98 12 92 7 c 86 2 83 -1 82 -3 c 82 -4 82 -8 80 -13 c 78 -18 76 -21 75 -22 c 74 -24 68 -30 59 -40 c 50 -50 44 -55 42 -57 c 34 -64 29 -72 27 -79 c 26 -85 22 -93 16 -102 c 12 -105 l 9 -109 l 9 -110 9 -112 8 -116 c 7 -120 7 -124 7 -126 c 10 -126 15 -125 22 -124 c 29 -123 33 -123 35 -123 c 38 -119 l 42 -116 l 49 -110 59 -103 74 -96 c 89 -89 99 -82 102 -76 c 102 -75 102 -71 104 -66 c 106 -61 108 -58 109 -57 c 110 -54 113 -50 118 -45 c 123 -40 127 -37 128 -36 c 129 -35 131 -31 132 -26 c 133 -21 134 -18 135 -17 c 136 -14 140 -10 146 -5 c 152 0 155 3 156 4 c 156 5 156 8 158 14 c 160 20 161 24 161 25 c 166 30 172 36 180 42 c 188 48 193 56 196 64 c 197 67 199 75 202 88 c 205 101 207 108 208 110 c 210 115 214 120 219 128 c 224 136 228 142 229 145 c 229 146 230 148 230 153 c 230 158 230 163 231 168 c 232 173 233 178 234 182 c 235 186 236 190 236 191 c 236 192 237 194 239 196 c 241 198 243 197 244 196 c 244 250 l 255 257 l 255 484 l 254 484 252 484 251 486 c 250 488 249 489 248 489 c 248 492 248 498 246 510 c 244 522 242 529 241 531 c 236 536 l 236 544 l 236 554 234 564 229 573 c 228 576 227 582 227 591 c 224 597 221 603 216 608 c 211 613 208 618 206 624 c 206 625 205 627 204 632 c 203 637 202 642 200 647 c 198 652 197 658 196 662 c 195 666 194 669 194 670 c 190 676 184 682 177 688 c 170 694 164 702 159 710 c 159 711 158 715 156 720 c 154 725 154 728 154 729 c 150 731 l 148 731 143 729 136 725 c 129 721 122 716 114 711 c 106 706 99 700 92 694 c 85 688 81 685 80 683 c 80 682 80 679 78 674 c 76 669 74 665 73 664 c 73 663 72 661 70 660 c 68 659 67 658 67 657 c 66 657 66 656 66 653 c 66 646 l 66 638 69 631 74 624 c 79 617 83 610 86 603 c 87 602 89 599 90 594 c 91 589 92 585 93 584 c 100 574 107 562 113 548 c 118 537 123 529 128 524 c 129 523 131 520 132 514 c 133 508 134 504 135 503 c 139 500 l 142 497 l 148 479 151 464 152 454 c 153 444 156 429 161 410 c 165 406 167 404 168 404 c 168 196 l h"],"*":[389,"108 494 m 108 480 106 467 100 455 c 94 443 88 432 80 420 c 72 408 66 396 60 384 c 54 372 51 360 51 347 c 54 347 60 348 68 349 c 76 350 81 351 83 352 c 93 357 99 362 100 369 c 101 376 104 382 110 389 c 111 391 116 395 123 402 c 130 409 134 413 134 415 c 135 415 137 418 140 423 c 143 428 145 432 146 434 c 149 438 154 448 160 464 c 166 480 170 490 172 496 c 181 496 l 191 482 l 194 477 197 472 200 468 c 203 464 205 461 207 459 c 213 452 221 441 230 426 c 239 411 248 404 257 404 c 262 404 269 406 277 412 c 285 418 293 426 300 434 c 307 442 313 450 318 459 c 323 468 326 474 325 479 c 324 483 320 489 316 496 c 312 503 307 509 301 516 c 295 523 290 530 285 534 c 280 538 278 541 278 544 c 278 550 l 287 553 297 557 308 562 c 319 567 330 573 339 580 c 348 587 356 595 362 604 c 368 613 372 624 372 636 c 372 650 365 657 351 657 c 335 657 321 653 310 645 c 299 637 284 633 265 633 c 265 644 268 656 275 668 c 282 680 288 691 296 702 c 304 713 311 725 318 738 c 325 751 329 764 329 778 c 315 778 302 771 289 758 c 276 745 265 730 254 713 c 243 696 233 681 225 668 c 217 655 211 648 206 648 c 205 648 204 648 203 649 c 202 650 201 650 200 650 c 199 651 196 655 191 662 c 186 669 182 673 181 674 c 180 675 177 677 172 680 c 167 683 165 685 164 685 c 127 721 l 124 721 l 118 721 112 719 105 714 c 98 709 92 702 86 694 c 80 686 75 680 70 672 c 65 664 63 658 63 653 c 63 646 65 640 69 634 c 73 628 77 623 82 617 c 87 611 92 606 96 600 c 100 594 102 588 102 581 c 102 576 l 101 576 98 575 93 572 c 88 569 84 567 82 566 c 80 565 74 564 65 562 c 56 560 50 559 48 558 c 44 556 40 552 36 544 c 32 536 27 528 23 519 c 19 510 15 502 12 494 c 9 486 8 479 8 474 c 36 474 l 44 474 52 476 58 478 c 64 480 71 481 78 484 c 85 487 93 491 102 496 c 101 495 103 494 108 494 c h"],"+":[368,"131 531 m 128 531 118 532 102 533 c 91 534 82 535 74 535 c 69 534 65 534 61 534 c 50 533 41 530 34 525 c 26 520 20 510 15 496 c 11 485 9 473 9 462 c 9 452 l 10 437 15 426 22 420 c 29 415 40 411 54 410 c 62 409 71 409 80 409 c 87 410 94 410 102 410 c 115 411 125 411 132 411 c 137 411 l 137 402 137 386 136 363 c 135 350 135 338 135 327 c 136 318 136 311 136 304 c 137 287 138 272 139 257 c 139 256 139 251 140 242 c 141 233 142 226 143 220 c 144 214 147 211 150 208 c 154 205 158 204 163 204 c 168 204 173 204 178 206 c 183 208 187 211 192 214 c 197 217 200 221 204 224 c 208 227 211 230 214 233 c 222 241 228 251 232 262 c 236 273 238 286 239 300 c 240 310 240 320 240 329 c 240 339 l 240 351 239 365 238 381 c 237 397 237 409 237 416 c 252 416 l 272 416 l 279 416 285 416 291 417 c 297 418 303 419 308 420 c 313 421 319 423 324 426 c 329 429 332 434 336 438 c 340 442 343 448 346 454 c 349 460 352 467 354 476 c 354 477 355 480 356 485 c 357 490 358 493 358 495 c 358 497 359 500 360 505 c 360 510 l 360 515 l 357 524 l 356 527 354 529 351 531 c 343 536 332 539 318 540 c 313 541 308 541 302 541 c 292 540 281 540 268 539 c 248 538 236 537 231 537 c 231 546 231 560 230 576 c 229 592 229 607 229 620 c 229 633 230 645 231 657 c 231 658 231 661 232 668 c 233 675 234 679 234 682 c 234 685 235 688 234 692 c 233 696 231 700 228 702 c 225 705 222 706 219 707 c 217 707 l 209 705 l 206 704 203 702 200 701 c 197 700 194 698 190 694 c 184 688 185 688 183 686 c 182 685 180 682 177 679 c 172 674 168 668 164 662 c 160 656 158 651 155 646 c 152 641 150 634 148 627 c 146 620 144 614 143 610 c 142 606 140 599 139 590 c 138 581 137 576 136 572 c 135 568 135 561 134 551 c 133 541 132 534 131 531 c h"],",":[197,"46 134 m 31 117 24 100 24 83 c 24 64 29 46 39 31 c 44 24 57 17 78 8 c 83 6 85 3 85 -2 c 85 -8 77 -16 62 -28 c 59 -30 52 -40 41 -59 c 40 -60 32 -79 17 -116 c 59 -100 l 89 -79 l 128 -46 l 145 -31 156 -19 160 -8 c 167 13 171 24 172 25 c 181 37 185 49 185 62 c 185 97 181 120 173 134 c 165 148 151 156 131 159 c 124 160 117 160 110 160 c 82 160 61 151 46 134 c h"],"-":[448,"5 349 m 5 335 13 328 30 328 c 326 330 l 332 330 338 331 344 333 c 349 334 352 336 355 337 c 373 354 390 372 407 392 c 424 412 432 434 432 458 c 82 457 l 73 447 l 70 444 65 439 57 430 c 49 421 45 416 45 413 c 38 404 30 394 20 380 c 10 366 5 356 5 349 c h"],".":[223,"107 161 m 104 161 l 98 161 92 160 87 158 c 83 156 78 152 71 147 c 55 131 l 47 122 42 117 40 114 c 34 107 29 99 25 90 c 23 85 21 79 19 70 c 18 64 17 59 17 56 c 17 54 l 17 52 20 44 26 31 c 32 18 35 12 36 11 c 39 9 47 5 60 0 c 71 -5 77 -8 80 -8 c 81 -8 l 85 -8 94 -7 108 -5 c 121 -2 129 -1 131 0 c 145 12 l 148 12 152 16 159 24 c 164 31 167 37 169 42 c 171 58 l 174 59 175 66 175 78 c 175 86 174 94 172 102 c 169 106 167 110 165 115 c 158 129 155 136 154 137 c 149 143 142 148 133 153 c 125 158 116 160 107 161 c h"],"/":[450,"-23 -151 m -20 -153 -17 -157 -12 -162 c -7 -167 -3 -172 0 -176 c 3 -180 7 -182 12 -184 c 15 -185 18 -186 21 -186 c 23 -186 25 -186 27 -185 c 32 -184 41 -181 53 -176 c 65 -171 75 -161 82 -148 c 103 -94 152 20 231 193 c 300 344 341 434 354 465 c 369 496 386 535 406 582 c 407 583 409 593 412 610 c 415 627 419 641 424 652 c 425 657 425 662 426 667 c 427 672 429 675 430 678 c 431 681 432 684 433 686 c 434 688 434 690 434 692 c 434 694 435 696 436 697 c 437 698 437 699 437 700 c 437 701 437 701 438 702 c 439 703 l 439 704 l 439 706 l 439 733 433 755 421 771 c 413 782 404 788 393 788 c 388 788 384 787 379 785 c 355 775 334 741 315 683 c h"],"0":[537,"168 478 m 179 501 202 528 236 557 c 251 570 273 583 303 596 c 314 601 324 603 333 603 c 351 603 364 593 373 572 c 379 556 387 541 398 527 c 406 511 412 479 417 432 c 418 429 418 418 418 401 c 418 346 411 305 397 278 c 372 232 352 200 335 182 c 296 141 268 120 250 120 c 249 120 l 205 121 170 150 145 207 c 133 235 127 269 127 309 c 127 333 l 128 376 142 425 168 478 c h 45 130 m 58 102 79 75 108 50 c 129 31 156 16 187 3 c 197 -1 216 -3 243 -3 c 275 -3 298 -1 312 4 c 320 7 336 19 361 40 c 384 59 402 76 415 91 c 415 92 429 112 458 151 c 470 166 483 196 498 240 c 516 325 l 517 346 518 367 518 390 c 518 413 517 438 516 463 c 513 508 l 511 530 508 546 504 557 c 499 570 495 583 492 596 c 480 613 474 624 473 630 c 471 641 465 652 456 663 c 451 669 442 677 428 686 c 398 699 l 397 706 385 711 363 713 c 352 714 344 716 340 719 c 337 720 330 721 318 721 c 302 720 289 718 278 716 c 261 712 250 706 247 699 c 238 698 225 693 207 682 c 187 670 176 662 175 659 c 160 648 145 632 129 611 c 108 582 89 552 72 521 c 50 480 36 448 31 426 c 22 387 17 343 17 292 c 17 275 18 258 20 242 c 25 191 34 154 45 130 c h"],"1":[265,"126 470 m 127 360 127 293 127 270 c 127 260 l 124 228 123 209 123 202 c 123 192 l 123 180 123 161 125 135 c 128 92 129 71 129 70 c 131 56 136 43 144 32 c 154 17 161 9 166 6 c 174 1 181 -1 188 -1 c 205 -1 217 13 224 41 c 238 95 245 125 245 130 c 245 150 l 244 173 243 202 242 237 c 239 299 238 333 237 340 c 235 365 232 399 227 442 c 222 483 220 512 220 530 c 220 537 220 542 221 545 c 221 546 222 554 225 569 c 227 580 229 592 231 604 c 233 616 236 630 238 644 c 240 658 241 672 241 684 c 241 696 240 707 238 718 c 236 729 233 737 228 744 c 223 751 215 754 206 755 c 202 755 l 196 754 190 753 184 751 c 177 748 172 744 170 737 c 168 730 165 725 161 720 c 157 715 154 708 153 699 c 152 692 150 686 147 682 c 132 657 117 632 103 607 c 100 603 77 571 33 510 c 16 486 7 468 7 455 c 7 441 17 434 37 433 c 39 433 l 41 433 l 63 433 91 445 126 470 c h"],"2":[469,"55 682 m 58 682 l 34 667 22 648 22 625 c 23 622 31 608 46 583 c 61 560 73 549 83 549 c 105 565 129 580 154 594 c 179 608 204 616 228 616 c 248 616 264 605 275 584 c 283 570 289 554 292 536 c 293 530 293 523 293 514 c 293 508 l 293 492 291 473 286 451 c 284 446 271 424 247 386 c 224 352 l 206 329 l 181 295 l 166 278 151 261 135 242 c 101 202 81 181 76 179 c 74 178 64 163 46 132 c 33 109 26 94 26 85 c 27 59 38 39 60 26 c 82 13 122 6 181 6 c 205 6 l 230 6 l 239 6 249 5 259 3 c 266 2 278 0 297 -1 c 312 -2 328 -3 344 -3 c 377 -3 403 2 423 11 c 443 20 453 48 453 95 c 453 137 435 158 400 158 c 357 149 325 144 305 141 c 256 134 230 130 226 130 c 217 129 198 129 170 129 c 172 135 183 144 202 157 c 231 178 249 194 255 204 c 278 232 296 254 309 271 c 332 311 359 357 388 410 c 413 455 426 509 426 572 c 426 590 416 618 396 657 c 387 674 370 691 344 708 c 319 725 298 734 282 737 c 259 741 239 743 221 743 c 191 743 163 737 137 726 c 111 715 84 700 55 682 c h"],"3":[386,"186 537 m 183 529 173 509 154 476 c 153 474 145 463 131 442 c 124 431 115 422 106 414 c 87 398 68 386 47 379 c 27 372 16 354 14 326 c 14 316 l 14 291 21 279 36 279 c 38 279 41 279 44 280 c 49 281 67 288 96 302 c 103 305 114 310 129 316 c 140 321 150 323 157 323 c 161 323 164 323 166 322 c 185 314 196 309 198 308 c 207 303 215 292 220 276 c 224 265 226 255 226 244 c 225 215 211 192 182 173 c 166 163 157 157 154 156 c 143 149 134 144 126 141 c 118 138 111 133 102 126 c 93 119 86 111 80 103 c 74 95 68 84 63 70 c 58 56 54 41 52 24 c 51 11 52 6 54 8 c 56 10 61 8 70 2 c 78 -3 86 -6 93 -6 c 94 -6 l 102 -6 114 -3 128 3 c 142 9 152 13 159 16 c 254 59 306 98 317 135 c 326 170 336 209 346 252 c 347 256 348 267 348 285 c 347 291 345 310 340 341 c 335 380 324 403 307 412 c 292 420 276 427 257 433 c 255 434 254 435 254 437 c 254 443 262 455 278 472 c 282 476 287 489 292 511 c 293 515 297 525 303 540 c 305 547 312 558 323 573 c 331 584 338 596 346 606 c 354 616 362 626 368 636 c 374 646 377 656 377 667 c 377 668 l 376 680 376 687 376 689 c 374 699 371 706 366 709 c 360 718 350 723 336 724 c 332 724 l 319 724 307 722 294 718 c 279 713 264 709 248 704 c 235 700 224 698 217 698 c 212 698 l 201 701 192 704 185 707 c 174 712 163 716 153 720 c 143 724 133 729 123 732 c 116 735 108 736 101 736 c 93 736 l 83 735 74 731 67 724 c 63 719 59 714 55 707 c 51 700 48 694 46 690 c 44 686 41 679 38 668 c 31 649 26 636 22 631 c 18 626 18 618 22 607 c 26 596 34 586 48 577 c 62 568 73 561 82 556 c 91 551 102 548 116 545 c 130 542 142 541 152 540 c 162 539 173 538 186 537 c h"],"4":[457,"326 241 m 333 246 342 254 352 264 c 362 274 376 285 392 296 c 408 307 420 317 428 324 c 436 331 442 342 449 356 c 451 361 452 366 452 371 c 452 380 448 388 441 395 c 433 402 426 405 419 404 c 406 403 398 403 395 404 c 385 408 378 410 374 410 c 359 410 352 423 352 448 c 352 450 l 350 461 346 476 342 494 c 338 512 336 531 335 548 c 334 565 334 586 333 610 c 332 634 332 654 330 673 c 328 692 323 707 316 719 c 309 731 300 737 289 738 c 282 738 276 737 269 734 c 262 731 257 727 252 723 c 247 719 242 712 236 703 c 230 694 225 686 222 682 c 219 678 214 670 208 658 c 202 646 198 639 197 636 c 130 517 87 432 69 379 c 69 378 66 373 61 362 c 58 357 55 349 51 339 c 48 334 45 326 41 316 c 37 306 34 297 32 290 c 30 283 28 274 27 265 c 26 260 26 255 26 250 c 27 246 27 243 27 240 c 28 233 30 226 33 220 c 38 209 47 203 59 200 c 64 199 68 198 73 198 c 80 199 88 200 95 202 c 108 205 121 210 136 214 c 151 218 165 221 177 223 c 180 224 184 224 187 224 c 195 224 202 222 208 219 c 216 214 222 206 226 193 c 227 188 228 181 228 174 c 228 165 227 153 224 140 c 219 117 217 98 217 84 c 217 70 218 56 220 42 c 222 28 226 18 232 11 c 241 2 250 -3 259 -3 c 262 -4 265 -3 268 -2 c 279 3 290 14 300 32 c 310 50 318 69 325 90 c 330 106 333 126 333 149 c 333 172 l 330 205 328 228 326 241 c h 155 337 m 158 354 161 370 165 387 c 166 390 174 407 190 437 c 224 500 243 532 248 533 c 254 533 258 516 261 482 c 262 472 262 462 262 451 c 262 436 261 420 259 403 c 258 390 257 377 257 366 c 258 343 l 258 333 246 328 223 328 c 218 329 213 329 208 329 c 193 330 176 333 155 337 c h"],"5":[367,"148 449 m 148 454 l 148 461 l 148 471 147 484 145 502 c 140 546 137 570 137 575 c 137 584 158 592 201 598 c 216 600 229 604 240 611 c 241 612 254 618 277 627 c 291 632 301 641 308 652 c 313 662 322 666 334 663 c 335 662 338 668 345 681 c 349 688 352 695 353 702 c 354 708 354 715 353 722 c 352 729 348 735 343 740 c 339 743 334 745 328 745 c 327 745 l 315 745 l 291 744 278 743 275 742 c 258 735 242 730 229 725 c 216 720 198 716 176 715 c 175 715 149 709 99 698 c 51 687 26 677 25 670 c 20 643 18 613 18 580 c 19 565 19 550 20 535 c 21 500 22 473 22 454 c 22 444 22 436 21 430 c 21 417 l 21 400 24 382 29 361 c 32 350 36 338 42 326 c 50 311 64 303 84 303 c 88 303 92 303 96 304 c 97 303 103 307 112 314 c 129 324 l 136 329 142 332 147 334 c 152 336 157 338 164 340 c 171 342 177 343 182 343 c 187 343 192 342 198 340 c 204 338 209 335 213 331 c 221 322 225 316 225 313 c 224 304 224 296 224 289 c 225 274 226 261 227 251 c 227 246 l 226 232 218 213 202 188 c 195 179 191 171 188 166 c 185 161 177 158 162 158 c 158 158 l 149 158 139 159 129 160 c 118 162 106 164 96 166 c 86 168 77 169 68 170 c 59 171 52 170 49 167 c 44 163 36 155 25 143 c 18 134 14 126 13 121 c 12 116 11 107 8 96 c 7 91 6 87 6 83 c 6 76 8 69 11 62 c 16 51 24 40 34 30 c 52 15 72 7 93 7 c 100 7 108 8 116 10 c 146 17 176 33 206 58 c 236 83 262 111 286 143 c 310 175 328 205 340 233 c 349 253 354 277 355 304 c 356 309 356 315 356 320 c 356 341 353 362 348 383 c 341 408 330 427 315 440 c 290 463 276 475 274 476 c 275 477 276 478 276 479 c 275 482 272 484 265 484 c 259 484 249 483 236 480 c 224 479 209 474 192 463 c 177 454 163 449 152 449 c h"],"6":[440,"134 350 m 134 371 135 392 138 412 c 141 432 145 453 150 474 c 155 495 162 513 172 530 c 182 545 194 557 208 568 c 224 581 233 588 234 589 c 238 592 249 598 268 607 c 295 627 l 306 635 313 640 316 641 c 317 642 323 649 335 664 c 343 673 348 681 351 690 c 353 698 354 706 354 714 c 354 722 l 353 733 349 742 342 750 c 333 761 323 767 310 768 c 303 768 l 301 768 l 291 768 281 766 272 761 c 259 755 246 746 232 735 c 215 721 203 711 198 705 c 181 686 172 676 171 675 c 144 652 121 628 102 602 c 66 553 45 515 39 486 c 26 423 20 385 20 370 c 21 367 21 365 21 364 c 21 363 19 321 14 236 c 14 226 l 14 224 l 14 193 21 160 36 124 c 52 85 70 56 91 36 c 112 16 133 4 154 1 c 159 0 163 0 168 0 c 170 0 l 187 1 204 5 221 12 c 244 21 265 36 285 56 c 305 76 325 100 345 126 c 350 133 366 161 391 211 c 402 234 408 245 408 246 c 409 247 411 258 416 279 c 419 294 422 304 424 309 c 425 311 425 314 425 317 c 425 322 424 330 423 339 c 422 344 421 354 418 368 c 416 378 414 389 413 401 c 412 412 406 421 395 428 c 392 431 381 439 361 450 c 360 452 351 457 332 465 c 318 472 305 475 293 475 c 287 475 l 272 473 264 470 263 465 c 255 463 246 458 236 449 c 227 441 219 434 210 430 c 201 426 192 419 184 410 c 176 401 168 390 158 378 c 148 366 139 356 134 350 c h 156 238 m 158 247 164 262 174 281 c 178 290 185 301 195 314 c 206 328 229 342 264 355 c 266 356 268 356 270 356 c 280 356 295 349 314 334 c 322 328 326 318 326 303 c 325 294 324 284 322 273 c 315 239 303 211 287 189 c 236 150 l 217 143 202 139 190 139 c 181 138 173 141 168 146 c 156 159 150 174 150 191 c 150 204 152 220 156 238 c h"],"7":[435,"275 542 m 268 519 254 477 232 414 c 210 351 196 304 188 275 c 169 206 160 138 159 69 c 159 48 162 31 167 18 c 172 6 184 0 203 -1 c 208 -1 l 224 -1 236 3 245 11 c 254 20 263 32 271 49 c 278 65 282 83 283 102 c 284 122 285 140 285 156 c 285 172 l 285 176 286 196 288 233 c 289 252 293 277 301 310 c 306 333 314 355 322 378 c 330 401 341 429 355 462 c 358 468 363 477 369 488 c 375 499 383 511 393 523 c 403 535 408 548 410 562 c 412 576 415 589 420 598 c 425 607 427 619 427 632 c 427 646 l 427 671 l 426 683 424 694 419 703 c 415 710 409 715 401 716 c 399 717 397 717 395 717 c 390 717 384 716 379 714 c 372 711 364 708 355 703 c 346 698 339 695 335 694 c 297 681 257 675 215 675 c 193 675 173 677 156 682 c 153 683 144 687 131 693 c 120 698 111 703 102 706 c 93 710 84 712 74 712 c 64 712 56 708 49 701 c 47 698 44 696 42 693 c 40 690 38 688 37 686 c 36 684 34 681 32 676 c 30 671 30 668 30 667 c 29 661 28 657 27 656 c 22 645 18 632 17 618 c 16 608 14 598 13 587 c 12 585 12 584 12 583 c 12 571 23 561 46 552 c 75 541 92 535 97 533 c 98 532 104 532 115 532 c 126 532 141 532 160 533 c 210 535 l 235 535 256 537 275 542 c h"],"8":[361,"111 232 m 120 265 131 290 146 307 c 170 330 191 342 208 342 c 230 342 245 324 252 288 c 253 281 254 270 254 258 c 254 246 253 231 252 214 c 249 183 240 160 223 144 c 204 125 188 116 176 116 c 151 117 132 126 118 143 c 109 154 104 169 104 188 c 105 201 107 216 111 232 c h 111 545 m 111 567 120 589 137 611 c 154 633 172 644 191 644 c 217 643 234 631 242 608 c 245 601 246 592 246 583 c 246 568 243 551 236 532 c 230 513 223 499 214 490 c 206 479 197 470 187 462 c 182 459 178 457 173 457 c 163 457 150 464 135 479 c 119 495 111 517 111 545 c h 28 459 m 34 438 47 422 68 411 c 89 400 108 392 125 389 c 87 361 l 74 351 61 334 46 311 c 41 304 34 289 25 267 c 20 254 17 231 14 200 c 11 171 10 153 10 144 c 10 139 l 18 90 22 64 23 63 c 25 60 33 50 48 34 c 63 17 76 9 85 9 c 92 9 95 8 95 6 c 106 3 116 1 127 0 c 133 -1 137 -1 140 -1 c 143 -1 145 -1 145 0 c 160 0 l 180 0 l 200 6 l 229 17 l 250 31 270 45 290 59 c 321 95 339 127 342 155 c 345 179 347 202 347 222 c 347 224 346 226 346 228 c 346 250 345 268 342 284 c 336 317 l 336 327 335 337 334 348 c 333 360 331 369 328 375 c 320 386 312 397 304 410 c 296 423 289 433 282 441 c 298 466 311 492 321 519 c 331 546 336 577 336 611 c 336 630 l 336 643 334 658 329 674 c 329 677 l 329 683 320 696 301 715 c 287 730 277 737 271 737 c 268 739 260 741 248 742 c 236 743 226 743 219 743 c 213 743 205 742 195 742 c 185 742 177 741 171 740 c 148 728 l 134 720 127 716 126 715 c 119 711 114 707 109 702 c 97 691 91 684 90 683 c 78 666 l 63 651 l 52 626 l 53 622 50 615 43 604 c 40 598 35 584 30 563 c 29 557 25 540 20 512 c 20 505 l 20 494 23 479 28 459 c h"],"9":[412,"230 329 m 196 263 178 185 176 96 c 175 89 175 83 175 77 c 175 29 182 3 196 0 c 201 -1 205 -1 209 -1 c 211 -1 l 226 -1 240 7 252 23 c 258 32 265 45 274 61 c 277 67 281 84 285 111 c 287 124 288 135 288 142 c 287 145 287 148 287 150 c 286 153 286 160 286 170 c 286 188 l 287 207 288 221 290 232 c 294 253 299 273 305 292 c 312 316 321 339 330 362 c 339 385 349 410 358 436 c 367 462 375 488 383 515 c 388 534 391 551 391 566 c 391 573 391 580 390 586 c 386 607 380 625 374 640 c 368 655 355 669 334 683 c 313 697 290 708 264 715 c 256 717 247 718 237 718 c 210 718 176 710 135 695 c 93 680 64 653 47 615 c 30 575 21 535 21 495 c 21 492 l 21 433 l 26 416 30 404 34 396 c 48 368 l 55 355 63 344 74 336 c 86 328 99 323 113 320 c 124 318 134 317 143 317 c 150 317 l 160 318 174 320 192 323 c 210 326 222 328 230 329 c h 160 592 m 192 607 215 614 229 614 c 232 614 234 614 236 613 c 267 602 284 586 287 566 c 290 555 292 543 292 531 c 292 516 289 502 284 487 c 274 462 257 444 234 434 c 213 425 200 420 193 418 c 189 417 185 416 180 416 c 179 416 l 160 416 142 429 127 455 c 119 469 115 483 115 498 c 114 506 115 514 118 522 c 130 561 144 585 160 592 c h"],":":[255,"45 448 m 45 443 46 436 48 426 c 50 416 51 407 54 398 c 57 389 61 381 66 374 c 71 367 77 363 83 363 c 94 363 107 366 122 372 c 137 378 152 385 166 394 c 180 403 192 413 201 424 c 210 435 215 447 215 458 c 215 487 211 508 204 521 c 197 534 180 541 153 541 c 127 541 103 533 80 518 c 57 503 45 480 45 448 c h 12 76 m 12 71 12 64 14 54 c 16 44 19 36 22 27 c 25 18 29 10 34 3 c 39 -4 44 -8 50 -8 c 61 -8 73 -6 88 0 c 103 6 118 13 132 22 c 146 31 158 41 168 52 c 178 63 182 75 182 86 c 182 115 179 137 172 150 c 165 163 147 169 120 169 c 94 169 69 161 46 146 c 23 131 12 108 12 76 c h"],";":[255,"46 134 m 31 117 24 100 24 83 c 24 64 29 46 39 31 c 44 24 57 17 78 8 c 83 6 85 3 85 -2 c 85 -8 77 -16 62 -28 c 59 -30 52 -40 41 -59 c 40 -60 32 -79 17 -116 c 59 -100 l 89 -79 l 128 -46 l 145 -31 156 -19 160 -8 c 167 13 171 24 172 25 c 181 37 185 49 185 62 c 185 97 181 120 173 134 c 165 148 151 156 131 159 c 124 160 117 160 110 160 c 82 160 61 151 46 134 c h 45 448 m 45 443 46 436 48 426 c 50 416 51 407 54 398 c 57 389 61 381 66 374 c 71 367 77 363 83 363 c 94 363 107 366 122 372 c 137 378 152 385 166 394 c 180 403 192 413 201 424 c 210 435 215 447 215 458 c 215 487 211 508 204 521 c 197 534 180 541 153 541 c 127 541 103 533 80 518 c 57 503 45 480 45 448 c h"],"<":[606,"551 599 m 533 602 517 604 504 604 c 495 604 487 603 480 602 c 441 587 402 573 363 558 c 340 549 327 545 326 544 c 288 517 l 287 517 272 510 245 495 c 225 484 207 474 190 463 c 148 434 l 121 417 106 407 102 404 c 101 404 l 95 404 85 398 70 385 c 34 346 l 32 346 29 343 24 337 c 19 330 17 326 17 325 c 17 322 l 17 308 19 297 23 288 c 36 261 49 241 62 229 c 71 220 99 203 145 177 c 168 164 195 150 226 136 c 299 105 l 299 103 325 91 376 68 c 406 55 432 45 453 38 c 484 27 505 21 515 20 c 518 20 l 525 20 533 23 542 29 c 549 33 553 39 556 47 c 559 55 559 61 555 65 c 554 66 542 73 521 84 c 481 104 l 439 125 l 438 127 420 137 384 155 c 372 161 343 174 297 195 c 213 231 l 198 239 185 246 175 253 c 171 256 164 262 154 272 c 135 291 126 302 126 303 c 127 307 144 320 177 341 c 218 363 240 375 244 378 c 251 382 277 400 323 433 c 370 450 447 483 556 533 c 564 537 572 543 579 550 c 587 558 591 565 591 570 c 592 573 588 577 581 582 c 566 593 556 598 551 599 c h"],"=":[424,"23 189 m 23 174 32 167 51 167 c 288 167 l 289 167 292 168 298 170 c 304 172 308 174 310 175 c 329 192 346 209 361 224 c 376 239 383 259 383 286 c 96 286 l 85 276 l 78 269 75 263 75 260 c 67 251 56 239 43 224 c 30 209 23 197 23 189 c h 61 362 m 61 347 70 340 89 340 c 326 340 l 327 340 330 342 336 344 c 342 346 346 348 348 349 c 367 366 384 382 399 397 c 414 412 421 432 421 459 c 134 459 l 124 449 l 117 442 113 437 113 434 c 105 424 94 411 81 396 c 68 381 61 370 61 362 c h"],">":[607,"309 527 m 283 541 262 551 247 558 c 205 575 165 590 128 602 c 123 603 115 604 104 604 c 85 604 69 602 56 599 c 50 597 40 591 27 582 c 20 577 17 573 17 570 c 17 565 21 559 29 550 c 36 543 43 537 52 533 c 163 482 240 449 285 433 c 331 400 357 382 364 378 c 368 375 390 363 431 341 c 464 320 481 307 481 303 c 481 301 472 291 454 272 c 445 263 438 256 433 253 c 422 246 410 238 395 231 c 311 195 l 266 175 237 162 224 155 c 188 138 170 128 169 125 c 163 122 149 115 126 104 c 87 84 l 66 73 54 66 53 65 c 50 61 49 55 52 47 c 54 40 58 34 65 29 c 74 23 82 20 90 20 c 93 20 l 100 20 120 26 155 38 c 177 45 202 55 231 68 c 282 91 308 103 309 105 c 382 136 l 414 151 441 164 463 177 c 508 203 536 220 545 229 c 558 240 571 260 585 288 c 589 297 591 308 591 322 c 591 325 l 591 326 588 330 583 337 c 575 346 l 538 385 l 523 398 513 404 507 404 c 506 404 l 506 404 490 414 460 434 c 417 463 l 392 478 374 488 363 495 c h"],"?":[568,"322 292 m 319 305 315 319 310 335 c 302 353 296 367 292 377 c 285 396 281 406 281 409 c 316 426 l 345 440 363 449 371 452 c 404 466 425 474 434 475 c 459 480 482 491 502 508 c 513 518 523 535 532 560 c 534 566 539 591 546 636 c 548 647 549 656 549 663 c 549 668 549 671 548 672 c 543 679 533 692 518 710 c 506 725 498 734 494 737 c 477 751 462 760 451 765 c 449 766 431 769 396 776 c 370 781 351 785 338 787 c 315 790 301 792 295 792 c 292 792 271 790 233 787 c 208 784 193 783 186 782 c 175 780 163 778 150 775 c 137 773 125 771 112 770 c 107 769 95 762 76 750 c 65 743 58 738 55 735 c 50 730 45 721 38 708 c 31 695 26 684 24 677 c 20 662 18 649 18 636 c 19 631 19 629 19 628 c 28 609 35 597 40 592 c 44 588 57 580 78 569 c 78 568 80 568 84 568 c 97 569 105 574 110 583 c 111 584 111 587 111 592 c 110 599 109 610 108 624 c 108 630 l 108 646 116 661 131 674 c 135 677 152 684 183 695 c 195 699 209 703 224 706 c 226 707 230 706 238 706 c 272 706 l 286 706 300 706 314 705 c 337 704 349 704 350 704 c 380 689 l 404 680 l 410 676 417 668 426 655 c 429 652 431 647 432 640 c 432 631 l 432 613 l 423 589 416 576 411 573 c 409 572 393 566 362 555 c 347 549 335 545 328 544 c 310 538 299 534 294 532 c 289 530 276 521 253 507 c 230 493 217 485 214 482 c 201 472 191 462 183 452 c 180 448 174 438 167 422 c 167 417 l 167 401 170 380 175 353 c 175 350 179 340 187 322 c 192 309 196 299 200 290 c 203 282 205 272 208 261 c 212 240 214 229 213 228 c 217 209 221 197 224 193 c 228 186 236 180 249 175 c 252 174 259 173 270 173 c 276 173 l 305 173 321 174 324 177 c 326 178 327 192 327 219 c 327 252 l 327 264 325 277 322 292 c h 315 118 m 310 119 305 120 298 120 c 286 120 271 118 253 114 c 241 112 231 107 223 98 c 220 94 217 85 215 72 c 214 62 214 53 215 44 c 217 35 220 27 225 21 c 236 8 245 0 254 -3 c 261 -6 269 -7 277 -7 c 285 -7 293 -6 302 -3 c 309 -1 317 6 324 17 c 330 26 335 38 338 52 c 341 62 342 70 342 77 c 342 81 342 84 341 86 c 335 104 326 115 315 118 c h"],"@":[689,"321 358 m 324 366 335 372 354 375 c 367 377 375 378 380 378 c 382 378 l 383 378 386 378 392 377 c 395 376 400 376 405 376 c 406 377 413 375 426 371 c 438 367 444 364 445 361 c 447 355 448 350 448 346 c 448 342 447 339 446 338 c 446 334 444 324 441 307 c 437 292 l 432 271 l 413 228 l 404 197 l 399 184 394 176 390 171 c 389 170 382 162 369 148 c 360 135 l 347 124 l 338 120 332 118 328 118 c 323 118 318 120 312 125 c 305 132 297 142 288 157 c 278 175 270 192 265 209 c 262 217 261 223 261 226 c 260 231 260 236 260 239 c 260 244 l 261 253 264 264 271 276 c 280 291 286 299 291 300 c 306 326 l h 445 5 m 450 0 456 -2 463 -2 c 476 -2 486 0 495 5 c 504 10 528 28 565 57 c 586 72 598 82 599 85 c 619 124 631 145 634 149 c 644 164 650 186 653 217 c 655 233 658 253 663 278 c 665 294 666 303 666 306 c 667 326 l 666 344 664 364 660 387 c 656 407 653 418 652 419 c 648 423 641 433 631 450 c 621 467 612 483 603 496 c 597 506 589 517 578 529 c 567 542 550 552 529 557 c 471 564 l 464 565 458 565 451 565 c 440 564 429 563 417 562 c 405 562 l 398 562 388 562 377 563 c 355 563 l 346 562 334 561 321 560 c 304 558 l 296 558 283 556 264 551 c 235 544 216 538 208 534 c 177 512 l 175 504 166 497 149 492 c 124 483 107 466 99 440 c 73 402 l 70 402 59 386 40 354 c 26 332 18 317 17 310 c 16 309 16 291 15 258 c 15 228 l 15 194 l 16 137 17 109 17 108 c 26 83 42 61 67 42 c 101 15 122 -3 129 -13 c 183 -32 l 186 -35 201 -40 229 -47 c 244 -51 252 -53 253 -53 c 256 -53 l 261 -53 268 -51 277 -47 c 286 -43 292 -37 295 -30 c 299 -22 301 -15 301 -10 c 301 0 294 5 281 5 c 277 4 273 4 268 3 c 251 9 235 15 219 20 c 196 27 176 37 157 49 c 125 73 l 122 74 118 84 111 103 c 102 130 97 146 96 151 c 94 159 92 175 90 198 c 89 203 89 212 89 223 c 89 235 90 242 91 243 c 93 314 l 93 316 99 325 110 340 c 125 362 138 379 148 392 c 162 409 172 420 177 425 c 188 434 202 444 221 454 c 237 462 252 471 267 480 c 275 485 289 489 308 490 c 323 492 333 493 338 494 c 369 495 l 400 498 416 501 416 502 c 422 502 l 443 500 457 499 464 499 c 465 499 477 496 502 490 c 513 487 525 479 536 465 c 545 454 550 445 553 436 c 571 415 l 589 368 l 589 354 588 343 586 334 c 582 318 580 307 579 302 c 578 297 576 284 574 264 c 570 238 l 571 231 571 224 571 219 c 570 210 569 203 568 198 c 550 148 l 542 127 535 116 530 116 c 504 96 l 499 93 492 91 485 91 c 478 91 472 92 468 93 c 456 98 451 102 452 106 c 453 112 460 120 472 130 c 473 130 476 140 479 160 c 486 189 l 494 207 499 216 501 217 c 506 228 509 240 512 253 c 515 264 517 281 518 304 c 520 333 l 521 337 522 341 522 346 c 523 354 521 363 517 374 c 510 393 506 403 506 404 c 505 412 498 417 487 419 c 454 425 l 445 429 437 431 430 432 c 422 433 417 433 414 433 c 410 433 400 432 385 431 c 379 436 l 378 437 371 435 356 432 c 347 430 343 429 343 430 c 343 431 343 431 342 431 c 338 431 322 425 294 412 c 291 410 277 399 253 378 c 227 355 l 203 320 l 201 319 194 309 181 290 c 176 282 173 272 174 261 c 175 248 175 238 174 232 c 184 205 l 189 182 l 189 167 189 156 190 151 c 196 128 l 203 104 l 231 77 l 232 68 242 60 262 51 c 295 36 313 29 314 28 c 317 25 324 24 334 24 c 342 25 347 26 350 28 c 359 34 368 43 375 55 c 384 80 l 390 85 394 87 396 87 c 397 87 l 406 79 413 64 420 43 c 424 31 432 18 445 5 c h"],"A":[624,"346 573 m 359 556 368 533 375 504 c 382 475 387 447 392 418 c 397 389 400 362 401 338 c 325 346 l 243 338 l 285 463 l h 328 221 m 348 221 l 378 221 l 386 221 l 395 221 l 396 221 399 220 403 220 c 407 220 410 220 412 219 c 414 218 416 217 419 216 c 422 215 424 214 426 212 c 428 210 431 209 433 207 c 438 202 443 192 447 179 c 451 167 455 154 458 139 c 461 124 464 109 467 92 c 470 75 474 60 478 46 c 482 32 488 19 494 8 c 500 -3 507 -10 516 -14 c 520 -16 525 -17 531 -17 c 536 -17 542 -16 548 -14 c 557 -11 564 -7 571 -3 c 578 1 583 5 587 10 c 591 15 594 20 597 26 c 600 32 602 36 603 41 c 604 45 604 49 604 54 c 604 59 l 604 66 604 73 603 78 c 602 83 600 89 598 97 c 596 105 594 111 592 116 c 590 121 589 128 586 137 c 583 146 580 152 579 156 c 572 176 560 216 543 275 c 531 318 521 354 514 382 c 501 433 490 475 482 508 c 469 563 459 600 454 619 c 453 623 452 629 450 637 c 448 645 447 652 446 658 c 445 664 442 670 440 678 c 438 686 436 694 434 700 c 432 706 428 713 425 720 c 422 727 418 732 414 737 c 410 742 407 746 402 750 c 397 754 392 758 386 759 c 381 760 376 761 370 761 c 366 761 l 359 760 351 759 342 756 c 335 753 327 749 320 744 c 313 739 306 735 301 730 c 296 725 291 718 286 710 c 281 702 276 696 273 690 c 270 684 266 676 262 666 c 258 656 254 648 252 642 c 250 636 248 628 244 618 c 240 608 237 601 236 596 c 207 523 178 454 149 387 c 102 280 74 215 66 191 c 65 187 61 180 56 169 c 51 158 45 148 40 138 c 35 128 30 115 24 102 c 18 89 13 76 10 65 c 6 54 4 44 4 35 c 5 26 7 20 12 15 c 21 8 31 4 42 4 c 49 4 l 63 6 77 10 91 18 c 105 26 115 35 120 44 c 126 55 132 68 137 84 c 142 100 147 115 150 128 c 153 141 157 155 164 170 c 171 185 179 197 188 207 c 242 224 l 245 225 249 224 256 224 c 285 224 l 288 224 303 223 328 221 c h"],"B":[479,"328 445 m 333 450 340 456 350 464 c 360 472 368 478 375 483 c 382 488 390 495 398 503 c 406 511 412 519 418 526 c 424 533 429 541 434 550 c 439 559 443 568 445 578 c 447 587 448 596 448 605 c 448 609 l 447 619 445 629 441 639 c 438 649 434 658 428 666 c 422 674 416 682 408 690 c 400 698 392 706 384 712 c 376 718 368 724 359 730 c 341 743 320 753 295 760 c 270 767 246 770 220 770 c 194 770 169 767 144 761 c 119 755 96 744 75 730 c 54 716 36 698 23 677 c 18 669 16 658 16 644 c 16 630 18 614 20 596 c 22 578 23 566 23 559 c 23 537 22 511 20 481 c 18 451 17 426 15 404 c 13 382 12 356 12 326 c 12 317 l 12 291 13 268 16 249 c 17 239 17 228 17 217 c 17 211 l 17 198 16 183 15 168 c 12 139 10 116 10 100 c 10 96 l 10 91 10 81 9 64 c 8 48 7 38 7 33 c 8 30 8 26 9 19 c 10 14 11 9 12 6 c 13 3 17 1 24 0 c 45 -4 66 -6 88 -6 c 111 -6 136 -4 162 1 c 213 10 260 27 303 50 c 346 74 380 102 405 134 c 420 153 431 172 440 192 c 449 212 454 233 457 254 c 458 262 459 270 459 279 c 459 291 458 303 456 314 c 452 334 445 352 435 369 c 425 386 410 401 392 414 c 374 427 353 438 328 445 c h 163 365 m 174 368 184 369 194 370 c 213 370 233 365 252 354 c 281 337 305 313 322 280 c 336 254 343 229 343 205 c 343 196 342 188 340 179 c 333 143 310 118 271 105 c 262 102 252 100 242 97 c 232 94 219 92 205 90 c 199 89 193 88 187 88 c 180 89 174 89 168 90 c 157 91 149 96 144 104 c 139 112 136 124 135 141 c 134 148 134 155 134 162 c 135 173 135 186 136 200 c 137 223 138 237 138 240 c 138 245 138 253 137 264 c 136 275 136 284 136 294 c 136 304 137 314 138 324 c 139 334 142 344 146 351 c 150 358 156 363 163 365 c h 144 673 m 151 674 158 676 164 676 c 170 676 176 676 183 674 c 190 672 195 670 200 668 c 205 666 212 664 220 661 c 233 655 246 648 258 640 c 270 632 281 625 291 616 c 301 607 308 597 314 586 c 320 575 323 564 324 553 c 324 551 l 324 541 320 531 313 520 c 305 508 293 497 277 487 c 272 484 266 480 258 476 c 250 472 241 468 230 464 c 219 460 209 456 199 454 c 189 452 180 451 171 452 c 162 453 156 456 153 461 c 150 465 149 470 148 476 c 147 482 147 488 148 493 c 149 498 151 504 152 511 c 153 518 153 523 153 527 c 153 592 150 640 144 673 c h"],"C":[621,"357 781 m 323 776 289 766 256 750 c 223 734 193 714 166 690 c 139 666 114 639 91 608 c 68 577 50 545 35 512 c 20 479 10 444 4 407 c 1 387 -1 367 -1 348 c -1 332 0 316 2 301 c 7 270 16 239 30 210 c 44 181 60 154 80 129 c 100 104 125 83 152 64 c 179 45 206 31 235 21 c 262 12 290 7 321 7 c 324 7 l 327 7 l 360 8 392 14 423 26 c 432 29 441 32 450 36 c 459 40 469 45 482 52 c 495 59 506 65 517 72 c 528 79 538 87 548 96 c 558 105 566 115 571 124 c 576 133 579 142 579 153 c 578 164 574 175 567 186 c 564 191 559 194 554 196 c 549 198 543 199 538 198 c 533 197 528 195 522 192 c 516 189 510 186 505 184 c 500 182 495 179 489 175 c 483 171 479 168 476 167 c 441 148 407 138 372 138 c 340 138 309 146 278 162 c 249 177 222 194 198 214 c 174 234 156 256 143 281 c 132 304 123 328 118 353 c 113 376 111 398 111 421 c 111 429 l 111 454 115 479 123 504 c 131 529 141 552 154 572 c 167 592 185 610 206 625 c 227 640 251 650 278 655 c 284 657 291 658 298 658 c 303 657 308 657 313 656 c 326 654 340 651 354 647 c 368 644 382 639 396 632 c 438 614 l 452 608 466 604 479 599 c 492 594 505 592 518 591 c 522 590 526 590 529 590 c 537 591 545 592 552 593 c 562 595 571 601 580 610 c 589 619 597 630 602 645 c 604 652 605 658 605 664 c 606 669 605 674 603 679 c 601 684 598 688 595 692 c 592 697 588 700 583 704 c 578 708 574 712 570 715 c 566 718 560 722 555 725 c 493 764 436 783 383 783 c 374 783 366 782 357 781 c h"],"D":[503,"189 783 m 184 782 176 781 163 780 c 150 779 140 777 133 776 c 126 775 116 774 104 772 c 92 770 83 767 75 764 c 67 761 58 757 50 752 c 42 747 35 742 30 735 c 23 728 18 720 14 712 c 10 704 7 694 6 684 c 5 677 5 670 5 663 c 5 657 l 6 650 6 640 7 628 c 8 616 8 606 8 599 c 8 485 11 373 16 262 c 17 256 17 250 17 243 c 16 222 15 194 13 161 c 10 122 8 93 8 74 c 8 68 l 8 51 l 8 46 10 41 11 35 c 12 29 14 24 17 21 c 20 18 23 15 28 12 c 32 10 37 9 43 9 c 46 9 l 81 10 116 17 151 30 c 186 43 219 59 250 80 c 281 101 310 126 338 155 c 366 184 390 214 410 246 c 430 278 447 311 460 346 c 473 381 480 416 482 449 c 483 456 483 464 483 471 c 483 490 481 510 477 530 c 472 558 464 586 453 612 c 442 638 428 662 410 685 c 392 708 372 727 350 743 c 328 759 304 771 276 778 c 258 783 239 785 220 785 c 210 785 200 784 189 783 c h 127 137 m 127 166 128 208 129 262 c 130 305 131 346 131 383 c 131 392 130 401 130 410 c 130 454 129 497 127 537 c 127 542 126 551 124 566 c 122 581 119 595 118 608 c 117 614 117 620 117 626 c 117 633 117 639 118 646 c 120 659 124 669 131 674 c 140 681 150 684 161 684 c 164 683 167 683 170 683 c 185 681 201 676 218 667 c 235 658 251 646 266 634 c 281 622 295 610 306 598 c 317 586 326 577 331 568 c 347 542 358 513 364 481 c 367 463 369 445 369 427 c 369 414 368 401 367 388 c 362 357 353 327 340 298 c 327 269 310 243 290 220 c 269 197 245 179 217 164 c 189 149 159 140 127 137 c h"],"E":[581,"122 472 m 122 476 121 485 120 500 c 119 515 119 529 119 542 c 119 548 l 119 559 119 571 120 584 c 121 599 124 611 127 622 c 130 633 135 641 141 645 c 148 650 157 652 168 652 c 179 652 192 650 205 648 c 218 646 228 645 234 645 c 250 645 l 267 645 289 644 315 643 c 350 641 382 640 413 640 c 424 640 l 450 640 473 642 493 646 c 506 649 516 658 523 673 c 530 688 534 704 534 721 c 534 739 530 753 522 762 c 517 767 510 772 500 774 c 490 776 482 777 474 777 c 466 777 456 777 443 776 c 430 775 422 775 419 775 c 401 775 372 774 332 773 c 303 772 276 772 252 772 c 226 772 l 195 773 166 775 139 778 c 131 779 125 780 122 780 c 119 780 113 780 104 781 c 99 782 95 782 91 782 c 82 782 l 76 781 70 780 63 779 c 56 778 50 776 45 773 c 40 770 36 767 33 762 c 27 752 23 738 20 721 c 17 706 16 692 16 679 c 16 674 l 16 659 17 642 18 621 c 19 600 20 586 20 579 c 20 566 l 20 529 19 471 16 393 c 14 328 13 275 13 233 c 13 192 l 13 188 l 13 179 12 167 10 153 c 7 137 5 122 3 108 c 1 95 0 81 0 67 c 0 64 l 0 49 2 37 7 27 c 10 19 16 13 23 9 c 30 5 39 3 50 2 c 64 2 l 79 2 l 88 3 99 4 110 6 c 121 8 128 8 133 8 c 443 8 l 448 8 454 8 462 7 c 470 6 477 6 482 6 c 500 6 l 507 6 513 8 518 10 c 523 12 527 13 532 16 c 537 19 540 24 544 30 c 548 36 551 42 553 49 c 555 55 556 62 556 71 c 556 77 l 556 83 556 89 555 96 c 554 104 551 112 547 119 c 543 126 538 131 531 134 c 526 136 519 138 511 138 c 503 138 495 138 488 137 c 481 136 473 135 464 134 c 455 133 448 132 443 132 c 223 132 l 220 132 214 132 204 131 c 194 130 185 130 178 130 c 171 130 163 130 154 131 c 145 132 138 134 132 137 c 126 140 122 145 120 150 c 118 159 118 168 118 174 c 118 180 119 188 120 199 c 121 210 122 217 122 222 c 121 226 120 237 119 254 c 118 265 118 274 118 283 c 118 298 l 119 311 122 320 127 327 c 131 332 137 336 146 339 c 155 342 164 343 172 343 c 180 343 189 343 201 342 c 213 341 220 341 223 341 c 282 340 343 338 407 334 c 412 334 420 333 430 332 c 440 331 448 329 455 328 c 462 327 470 327 478 328 c 486 329 494 330 501 333 c 512 337 519 348 524 365 c 527 375 528 385 528 395 c 528 403 527 411 526 418 c 523 435 516 447 506 454 c 497 460 483 464 463 467 c 450 468 436 469 423 469 c 417 469 l 404 469 l 385 469 365 468 342 467 c 328 466 316 465 307 465 c 302 466 297 466 294 466 c 287 466 262 466 219 467 c 176 468 144 469 122 472 c h"],"F":[535,"284 461 m 261 461 234 460 205 458 c 200 457 192 457 179 456 c 174 455 167 456 157 459 c 149 461 143 464 139 468 c 133 473 129 483 126 497 c 124 509 123 522 123 536 c 123 543 l 123 552 124 567 125 588 c 126 601 128 612 129 623 c 130 630 133 636 138 641 c 143 646 149 649 156 650 c 163 651 170 650 176 650 c 182 650 191 649 200 648 c 209 647 216 647 220 647 c 236 647 l 254 647 279 647 312 645 c 345 644 373 643 394 643 c 413 643 l 417 643 424 642 432 642 c 452 642 l 457 642 463 642 470 644 c 477 646 482 649 487 652 c 495 657 501 666 506 679 c 511 692 514 705 514 717 c 514 721 l 514 732 512 742 507 752 c 502 763 493 770 482 773 c 469 777 453 779 436 779 c 426 779 l 411 779 395 778 377 777 c 355 776 339 775 330 775 c 313 775 292 776 266 778 c 240 780 217 781 197 782 c 181 783 164 782 145 782 c 131 782 l 104 782 83 781 66 778 c 59 777 53 774 48 771 c 43 768 40 764 36 759 c 32 754 28 748 26 741 c 24 734 23 727 22 721 c 21 715 20 707 19 698 c 18 689 18 682 18 676 c 18 670 19 663 19 654 c 19 635 l 19 510 18 425 16 380 c 15 352 13 315 12 268 c 10 223 9 192 9 174 c 10 166 10 161 10 158 c 12 145 13 132 13 120 c 13 113 13 107 12 102 c 11 101 12 95 12 84 c 12 37 l 11 22 17 13 28 9 c 38 6 44 4 45 4 c 49 4 l 71 9 86 14 95 20 c 106 28 114 38 119 50 c 124 62 127 76 128 91 c 129 97 129 104 129 111 c 130 120 129 130 128 139 c 125 159 123 176 122 190 c 120 216 119 233 118 240 c 117 245 117 249 117 254 c 117 265 118 275 120 285 c 123 300 128 312 135 322 c 138 326 141 330 146 332 c 151 334 157 335 162 336 c 167 337 173 338 180 338 c 187 338 193 338 198 337 c 216 335 l 217 334 224 333 236 333 c 271 334 l 274 334 295 333 334 332 c 343 332 l 364 332 385 335 408 340 c 413 341 418 350 425 367 c 431 382 434 393 434 402 c 434 409 l 434 418 432 427 428 436 c 423 447 414 454 403 457 c 366 457 l 345 457 l 316 460 296 461 285 461 c h"],"G":[674,"409 779 m 370 774 333 765 297 752 c 261 739 228 721 196 700 c 164 679 135 655 110 628 c 85 601 64 570 46 535 c 28 500 16 463 9 424 c 4 400 2 375 2 350 c 2 343 l 2 319 3 296 6 273 c 9 248 15 223 23 200 c 32 176 42 153 53 132 c 64 111 78 92 94 75 c 110 58 130 44 150 32 c 170 20 193 11 218 6 c 235 3 252 1 269 1 c 278 1 288 1 299 2 c 330 5 359 12 386 22 c 413 32 438 44 459 58 c 480 72 501 90 520 110 c 539 130 557 152 572 174 c 587 196 601 221 616 249 c 639 295 650 334 650 365 c 650 396 639 420 616 437 c 603 448 581 455 552 460 c 531 463 510 465 489 465 c 484 465 l 462 465 l 431 464 402 459 374 450 c 346 441 327 430 317 417 c 314 412 311 408 308 404 c 301 393 297 383 297 374 c 297 361 306 352 323 347 c 337 343 364 341 403 341 c 412 341 l 425 340 435 340 442 340 c 483 340 508 335 516 324 c 519 320 522 314 522 308 c 522 302 521 296 520 290 c 519 284 516 277 513 269 c 510 261 507 255 504 250 c 501 245 498 238 494 230 c 490 222 487 218 486 216 c 481 207 478 200 475 195 c 472 190 468 185 463 178 c 458 171 452 165 447 161 c 426 145 403 134 376 129 c 342 125 l 338 125 l 325 126 311 127 298 130 c 273 135 248 144 225 158 c 202 172 182 189 167 209 c 152 230 138 255 128 283 c 118 311 112 340 110 371 c 109 382 109 392 109 403 c 109 423 110 443 113 462 c 118 491 127 519 141 545 c 155 571 173 592 195 608 c 222 629 255 644 293 654 c 314 660 335 663 355 663 c 369 663 383 661 396 658 c 407 655 418 651 431 645 c 444 639 455 633 465 627 c 475 621 486 615 497 609 c 508 603 519 598 529 596 c 539 594 549 593 559 594 c 569 595 579 600 589 609 c 599 618 608 630 617 645 c 622 654 625 663 625 672 c 625 679 623 685 620 692 c 612 707 599 720 581 731 c 563 742 544 752 522 760 c 500 768 479 773 458 776 c 443 779 431 780 421 780 c 416 780 412 780 409 779 c h"],"H":[567,"21 9 m 24 4 28 1 34 -2 c 35 -3 36 -4 37 -4 c 40 -4 l 42 -4 l 43 -4 44 -3 45 -2 c 47 -1 51 0 58 2 c 65 4 69 7 71 9 c 72 11 74 14 77 17 c 80 20 83 21 84 21 c 88 24 88 24 98 32 c 119 47 l 140 62 l 150 70 150 70 154 73 c 154 325 l 154 326 162 327 176 330 c 190 333 201 335 210 336 c 214 337 222 339 233 340 c 244 341 256 342 270 343 c 284 344 297 346 309 348 c 321 350 330 350 335 350 c 363 350 l 384 350 l 394 350 399 345 399 336 c 399 9 l 422 18 444 30 466 42 c 488 54 507 68 524 85 c 530 207 534 325 536 438 c 538 551 539 668 539 789 c 516 789 498 783 483 772 c 468 761 453 750 436 739 c 425 728 l 418 686 412 642 408 595 c 404 548 401 504 399 462 c 362 449 324 443 285 442 c 246 441 208 440 169 440 c 169 445 170 454 170 467 c 170 480 170 494 171 508 c 172 522 172 536 172 549 c 172 576 l 172 584 171 598 170 617 c 169 636 168 657 166 678 c 164 699 163 719 162 738 c 161 757 161 770 160 778 c 158 785 155 789 150 790 c 145 791 139 791 133 791 c 132 791 126 788 118 783 c 110 778 100 771 90 764 c 80 757 71 750 62 743 c 53 736 47 731 45 728 c 44 723 43 714 42 702 c 41 690 40 678 39 664 c 38 650 37 638 36 626 c 35 614 34 606 34 601 c 34 387 l 34 382 34 370 32 352 c 30 334 28 314 27 293 c 26 272 24 252 23 234 c 22 216 21 203 21 198 c 21 185 l 21 177 20 168 20 158 c 20 128 l 20 104 l 20 85 l 20 56 l 20 46 21 36 21 27 c h"],"I":[481,"188 354 m 184 331 181 278 180 197 c 179 172 176 154 170 143 c 165 134 148 129 119 129 c 108 129 96 128 84 127 c 72 126 63 126 58 128 c 53 130 47 133 41 135 c 35 137 27 138 16 138 c 16 27 l 16 26 22 25 34 22 c 46 19 55 17 62 15 c 66 14 72 13 81 12 c 107 8 l 116 7 124 7 131 6 c 138 5 143 4 145 4 c 154 4 l 159 4 165 4 172 3 c 179 2 187 2 194 2 c 210 2 l 235 2 261 2 287 1 c 313 0 332 0 346 0 c 360 0 367 12 368 36 c 369 60 370 86 370 115 c 370 133 l 367 133 362 133 355 134 c 348 135 341 137 334 138 c 327 139 319 140 312 142 c 305 144 301 144 298 145 c 297 146 295 147 292 150 c 289 153 287 155 287 157 c 287 204 l 287 279 289 354 292 428 c 295 502 301 576 311 651 c 427 651 l 430 651 437 656 446 665 c 455 674 460 682 463 687 c 464 688 466 692 468 701 c 470 710 472 718 473 725 c 473 726 473 731 474 741 c 475 751 476 757 476 759 c 476 762 475 766 474 772 c 473 778 469 780 463 780 c 122 780 l 113 780 105 776 98 768 c 91 760 88 753 87 745 c 86 738 86 729 85 719 c 84 709 84 699 84 690 c 83 679 83 667 83 656 c 189 656 l 189 640 189 624 190 609 c 191 596 192 582 192 568 c 192 534 l 191 529 191 520 190 506 c 189 487 188 468 188 447 c 188 438 l 188 412 189 392 189 378 c 189 364 188 356 188 354 c h"],"J":[549,"395 317 m 410 422 l 421 508 l 421 513 421 523 422 536 c 423 549 424 562 426 576 c 428 590 430 602 431 615 c 432 628 433 637 434 642 c 436 658 443 672 454 682 c 465 692 476 702 488 712 c 500 722 512 734 522 746 c 532 758 537 772 537 789 c 178 789 l 172 789 164 785 155 777 c 146 769 136 760 126 750 c 116 740 109 730 102 720 c 95 710 92 702 92 697 c 92 690 l 96 689 104 687 117 684 c 130 681 138 680 142 680 c 147 680 157 680 170 679 c 183 678 198 678 214 678 c 230 678 244 678 258 679 c 272 680 282 680 287 680 c 295 677 299 674 300 668 c 301 662 301 656 301 651 c 301 649 301 645 300 639 c 299 633 299 630 299 629 c 299 626 299 615 298 598 c 297 581 295 563 294 544 c 293 525 292 507 290 490 c 288 473 287 463 287 459 c 287 432 l 287 420 285 410 282 401 c 280 390 278 380 277 371 c 273 344 l 273 339 271 330 266 320 c 261 310 259 298 258 283 c 257 268 256 254 254 242 c 252 230 251 221 251 216 c 250 208 250 197 249 183 c 248 169 247 156 244 142 c 241 128 235 116 227 107 c 219 98 208 93 195 93 c 187 93 180 95 175 99 c 170 103 164 107 159 112 c 154 117 148 122 143 126 c 138 130 131 132 124 132 c 113 132 100 130 88 125 c 76 120 64 114 54 106 c 44 98 36 89 29 78 c 22 67 19 55 19 44 c 19 30 22 18 28 10 c 34 2 42 -4 52 -8 c 62 -12 73 -14 84 -15 c 95 -16 106 -17 117 -17 c 150 -17 178 -12 202 -2 c 226 8 250 23 276 44 c 315 77 341 109 355 141 c 371 174 381 207 384 239 c 389 274 392 300 395 317 c h"],"K":[534,"188 601 m 193 610 194 619 191 630 c 190 633 189 639 188 648 c 187 657 186 663 186 668 c 186 672 185 678 184 687 c 183 689 184 691 185 693 c 182 694 182 699 183 707 c 184 715 185 720 184 722 c 183 724 182 726 182 728 c 182 730 182 736 180 743 c 178 750 177 758 176 764 c 175 770 174 774 174 777 c 171 775 165 772 157 768 c 149 764 140 760 132 756 c 108 744 l 100 740 94 737 91 735 c 90 735 87 734 84 730 c 81 726 79 723 77 721 c 67 672 62 623 61 573 c 61 498 l 60 489 60 481 60 473 c 61 456 61 440 61 423 c 61 386 l 61 348 61 310 60 273 c 59 224 51 174 38 124 c 36 123 34 120 30 117 c 26 114 24 112 24 111 c 24 110 23 106 22 99 c 21 92 20 85 18 76 c 16 67 14 59 13 50 c 12 41 11 33 10 28 c 10 21 l 10 9 15 3 25 2 c 35 1 44 0 51 0 c 57 0 66 1 76 3 c 86 5 96 8 106 12 c 116 16 125 20 133 25 c 141 30 145 35 146 42 c 174 255 l 186 251 195 245 201 238 c 207 231 212 223 216 214 c 220 205 224 196 228 188 c 232 180 239 172 250 166 c 257 157 l 262 151 266 144 272 137 c 278 130 283 124 288 118 c 293 112 295 109 295 108 c 303 101 310 91 316 79 c 322 67 327 55 334 44 c 341 33 349 22 358 14 c 367 6 378 2 391 2 c 397 2 406 3 418 4 c 430 5 442 8 455 12 c 468 16 479 23 488 30 c 497 37 501 45 501 55 c 501 57 500 60 500 63 c 500 69 l 480 86 462 108 445 134 c 428 160 412 188 397 216 c 382 244 366 271 349 297 c 332 323 314 345 295 363 c 296 364 296 364 295 366 c 294 368 294 369 294 370 c 294 373 l 294 374 294 375 295 376 c 297 378 307 392 325 418 c 338 438 353 461 370 487 c 387 513 404 540 422 570 c 440 600 456 628 470 655 c 484 682 496 706 505 727 c 514 748 519 764 519 773 c 502 773 484 763 466 744 c 448 725 430 702 411 673 c 392 644 373 613 354 580 c 335 547 316 517 297 488 c 278 459 260 436 243 417 c 226 398 209 389 194 389 c 192 389 189 389 184 390 c 179 391 176 391 174 391 c 184 512 l 186 513 187 528 187 556 c 187 584 187 599 188 601 c h"],"L":[473,"19 41 m 19 37 20 31 20 24 c 20 17 20 13 21 13 c 58 0 l 331 -17 l 332 -17 335 -15 342 -12 c 348 -9 352 -6 354 -4 c 359 0 368 8 383 20 c 393 27 403 36 412 46 c 421 56 428 65 434 76 c 440 87 442 98 442 111 c 442 124 439 133 434 138 c 429 143 423 146 414 146 c 405 146 396 145 385 144 c 374 143 364 142 354 143 c 347 143 335 143 316 144 c 297 145 277 147 257 148 c 237 149 217 153 197 160 c 177 167 163 170 156 170 c 155 173 153 178 152 185 c 151 192 150 199 148 207 c 146 215 145 222 144 229 c 143 236 142 240 142 243 c 142 296 l 142 384 l 142 472 l 142 524 l 142 533 141 550 140 574 c 139 598 139 624 138 651 c 137 678 135 704 134 728 c 133 752 132 769 131 778 c 131 781 129 783 126 786 c 123 789 121 791 119 791 c 116 791 112 789 106 786 c 100 783 95 780 93 778 c 89 773 83 763 74 748 c 65 733 60 723 58 718 c 57 715 55 710 54 702 c 53 694 52 687 50 678 c 48 669 47 661 46 652 c 45 643 45 637 45 633 c 45 568 l 45 456 l 45 344 l 45 279 l 45 273 45 261 44 244 c 43 227 41 209 40 189 c 39 169 37 151 36 134 c 35 117 34 104 33 97 c 31 97 29 96 26 93 c 23 90 21 88 21 86 c 21 84 21 77 20 65 c 19 54 19 46 19 41 c h"],"M":[736,"676 273 m 677 319 679 364 681 408 c 683 428 685 438 686 439 c 687 484 690 524 694 556 c 698 588 700 628 700 676 c 700 692 699 707 698 720 c 697 733 687 739 668 739 c 641 739 618 730 600 712 c 582 694 566 672 552 646 c 538 620 526 594 517 566 c 508 538 499 515 491 496 c 491 495 489 493 486 490 c 483 487 482 486 481 486 c 425 354 l 418 349 413 344 410 338 c 407 332 405 325 403 319 c 401 313 399 308 396 302 c 393 296 388 291 381 288 c 376 291 372 295 370 300 c 368 305 366 310 365 316 c 364 322 362 326 360 331 c 358 336 354 339 349 342 c 294 574 l 283 584 l 281 590 278 600 274 613 c 270 626 265 641 260 656 c 255 671 250 685 246 698 c 242 711 240 721 239 726 c 234 741 226 755 215 766 c 204 777 191 783 174 783 c 171 783 166 782 160 782 c 154 782 151 782 150 781 c 149 781 146 777 140 770 c 134 763 130 760 128 759 c 127 758 124 756 120 753 c 116 750 111 747 106 743 c 101 739 96 735 92 732 c 88 729 86 727 85 726 c 84 724 82 716 79 702 c 76 688 75 678 74 672 c 74 671 73 660 72 640 c 71 620 71 597 70 570 c 69 543 67 516 66 488 c 65 460 64 437 63 419 c 63 408 l 62 396 60 374 57 342 c 54 310 50 274 46 238 c 42 202 39 168 36 136 c 33 104 31 81 30 68 c 22 66 18 60 18 52 c 18 34 l 18 19 21 10 28 7 c 35 4 44 2 57 2 c 87 2 113 12 135 30 c 157 48 170 72 174 101 c 175 109 177 122 179 142 c 181 162 183 183 185 206 c 187 229 190 249 192 268 c 194 287 195 301 196 310 c 200 312 l 207 312 211 308 214 298 c 217 288 222 281 228 277 c 229 272 231 264 234 252 c 237 241 241 228 244 216 c 247 204 251 192 254 180 c 257 168 259 159 261 155 c 262 151 264 145 266 138 c 268 131 270 123 273 116 c 276 109 278 103 280 98 c 283 90 l 285 88 291 84 302 78 c 313 72 322 69 327 68 c 330 67 332 67 335 67 c 352 67 367 74 381 88 c 397 105 412 124 424 148 c 436 172 446 195 456 218 c 466 241 474 257 481 266 c 481 267 483 269 486 272 c 489 275 491 276 491 277 c 495 284 498 294 502 306 c 506 318 510 331 515 344 c 520 357 525 368 530 378 c 535 388 540 394 546 397 c 547 398 550 399 552 398 c 554 397 555 396 556 396 c 556 212 l 546 201 l 554 199 558 194 558 186 c 558 168 l 558 149 l 558 142 553 137 546 135 c 546 130 545 121 544 110 c 543 99 542 86 541 74 c 537 38 l 536 26 535 17 534 13 c 534 7 l 534 -3 539 -8 549 -8 c 573 -8 l 600 -8 622 0 639 15 c 656 30 665 52 667 79 c 668 88 669 105 670 128 c 671 151 671 174 672 200 c 673 226 675 250 676 273 c h"],"N":[611,"20 409 m 20 335 l 20 244 l 20 214 21 187 21 164 c 21 125 l 21 120 22 112 22 100 c 22 88 23 75 24 62 c 25 49 27 36 28 24 c 29 12 29 3 30 -1 c 33 -1 36 -2 40 -2 c 48 -2 l 56 -2 l 60 -2 63 -1 64 -1 c 65 -1 68 0 73 2 c 78 4 84 8 91 11 c 98 14 104 18 111 22 c 118 26 123 28 127 30 c 129 33 132 35 136 37 c 140 39 142 40 142 41 c 142 447 l 153 444 162 435 167 422 c 172 409 176 400 180 394 c 181 392 186 388 192 383 c 198 378 201 374 202 372 c 203 370 205 366 208 359 c 211 352 215 345 218 336 c 221 327 225 318 228 311 c 231 304 232 299 233 297 c 253 258 267 232 274 220 c 289 195 304 171 319 147 c 319 146 320 144 322 140 c 324 136 326 131 329 126 c 332 121 334 116 336 112 c 338 108 339 106 339 105 c 352 84 366 66 384 48 c 402 30 419 14 436 -1 c 437 -1 439 -2 442 -2 c 447 -2 l 453 -2 464 1 478 6 c 492 11 506 18 520 26 c 534 34 547 43 558 52 c 569 61 575 70 575 79 c 575 84 l 574 85 574 92 574 102 c 574 112 572 117 570 117 c 570 128 569 143 566 160 c 563 177 561 201 561 232 c 561 263 561 294 560 328 c 559 362 558 395 558 426 c 558 457 557 486 556 510 c 555 534 554 552 553 563 c 552 601 550 639 548 676 c 546 713 542 750 533 787 c 532 787 530 788 529 788 c 526 788 l 505 788 486 780 468 766 c 450 752 436 738 425 723 c 425 665 l 425 605 l 426 589 427 569 428 544 c 429 519 431 494 432 470 c 433 446 433 425 434 408 c 435 391 436 382 436 381 c 447 372 l 447 222 l 425 222 l 423 225 420 230 417 239 c 405 266 l 401 275 396 284 392 292 c 388 300 385 305 383 308 c 382 308 379 309 376 312 c 374 313 373 315 372 317 c 352 356 334 394 316 431 c 298 468 278 505 255 542 c 255 543 253 545 250 548 c 247 551 245 552 244 553 c 223 592 204 628 188 660 c 172 692 155 727 138 767 c 136 770 134 774 132 779 c 130 784 128 787 127 787 c 125 789 122 792 117 794 c 112 796 109 797 107 797 c 106 797 102 796 96 794 c 90 792 87 789 84 787 c 82 785 76 782 68 777 c 60 772 55 769 53 767 c 46 760 l 44 758 43 756 42 756 c 41 753 39 748 37 742 c 35 736 32 730 30 723 c 28 716 26 710 24 704 c 22 698 21 693 21 690 c 21 634 l 21 608 20 580 20 550 c 20 466 l h"],"O":[524,"146 332 m 145 336 144 343 142 354 c 140 365 139 378 138 390 c 137 402 135 413 134 424 c 133 435 132 443 132 447 c 132 452 133 462 134 476 c 135 490 137 505 138 520 c 139 535 143 548 148 560 c 153 572 155 581 156 586 c 157 588 158 592 159 598 c 160 604 162 610 167 615 c 180 628 l 184 632 188 633 190 634 c 191 635 198 639 212 645 c 226 651 234 654 238 654 c 281 654 l 306 654 319 653 320 652 c 356 634 374 617 375 602 c 375 600 383 582 400 547 c 401 546 401 540 401 530 c 401 520 401 504 400 484 c 399 435 398 411 398 410 c 398 376 396 353 391 342 c 375 305 364 277 357 258 c 352 243 340 222 322 193 c 305 167 283 154 256 154 c 229 154 209 161 196 176 c 175 201 164 216 162 223 c 155 248 151 263 150 268 c 147 287 145 303 145 315 c 144 323 145 329 146 332 c h 17 288 m 17 267 20 241 28 208 c 36 175 47 143 62 112 c 77 81 95 54 116 32 c 137 10 162 -2 190 -2 c 209 -2 225 1 240 6 c 255 11 270 17 284 26 c 298 35 312 44 324 54 c 336 64 350 74 365 85 c 386 102 405 128 420 164 c 435 200 448 231 462 258 c 476 285 487 313 494 342 c 504 381 509 405 509 414 c 509 416 509 417 508 417 c 504 578 l 501 593 498 607 496 619 c 492 638 486 654 479 666 c 471 681 462 696 453 712 c 444 729 434 742 421 750 c 401 763 381 772 362 776 c 343 780 322 781 300 781 c 266 781 236 776 211 766 c 186 756 159 743 131 729 c 126 726 107 700 72 650 c 69 647 59 617 41 562 c 39 557 35 546 30 530 c 25 513 22 501 20 496 c 19 487 17 473 16 454 c 15 435 13 415 12 393 c 11 384 11 376 11 367 c 11 354 12 342 13 330 c 16 309 17 295 17 288 c h"],"P":[510,"209 432 m 174 461 l 173 472 172 484 172 497 c 172 530 177 566 188 605 c 199 644 213 668 232 676 c 239 679 248 680 257 680 c 276 680 299 674 326 662 c 349 653 364 642 370 631 c 373 628 377 622 380 614 c 383 606 385 599 388 590 c 391 581 394 572 396 563 c 397 562 397 558 397 555 c 397 549 395 539 392 526 c 387 505 380 491 373 484 c 366 477 358 471 350 466 c 338 458 337 458 332 455 c 329 453 324 451 319 450 c 309 448 300 443 293 436 c 291 434 280 431 260 426 c 255 425 250 424 245 424 c 233 425 221 427 209 432 c h 18 32 m 18 21 l 18 12 22 7 29 7 c 30 7 l 37 7 46 7 55 8 c 64 9 72 9 80 10 c 87 11 95 14 103 19 c 108 23 112 26 115 29 c 120 34 124 39 129 44 c 134 49 138 54 142 58 c 146 62 148 65 148 66 c 149 69 150 74 152 82 c 154 90 155 98 156 107 c 157 116 158 124 158 132 c 158 148 l 159 148 161 149 164 152 c 167 155 168 158 169 160 c 172 167 174 177 174 192 c 174 207 175 221 176 236 c 177 251 178 264 180 276 c 182 288 184 295 188 298 c 189 299 194 302 205 304 c 216 306 222 307 224 308 c 225 308 226 309 228 312 c 230 315 232 316 233 317 c 235 318 242 320 252 322 c 262 324 268 325 270 326 c 273 327 279 329 286 331 c 293 333 297 334 298 334 c 319 346 340 359 358 374 c 376 389 394 404 411 418 c 412 420 416 423 424 428 c 432 433 436 437 437 439 c 441 444 445 451 450 460 c 465 487 l 470 496 474 506 478 514 c 482 522 488 528 493 531 c 493 664 l 487 667 484 672 482 680 c 480 688 478 694 476 699 c 468 720 455 736 438 748 c 422 759 408 768 397 774 c 386 780 374 784 361 785 c 347 787 335 790 326 793 c 252 793 l 245 792 237 791 229 791 c 216 791 206 790 199 789 c 196 788 189 784 178 777 c 171 773 164 769 158 765 c 156 764 153 760 149 756 c 145 752 141 747 136 742 c 128 734 128 735 121 728 c 116 723 114 720 113 718 c 114 717 111 712 104 705 c 95 695 87 684 80 671 c 68 502 l 64 476 l 64 467 63 451 62 428 c 61 405 61 382 60 356 c 59 330 57 305 56 282 c 55 259 55 242 55 233 c 55 229 54 222 54 212 c 54 202 53 191 52 180 c 51 169 50 160 49 150 c 48 140 47 133 46 129 c 45 129 43 128 41 126 c 39 124 38 122 38 120 c 38 118 37 114 36 108 c 35 102 35 95 34 88 c 33 81 31 74 30 68 c 29 62 28 57 28 55 c 23 50 l 20 46 18 43 18 42 c h"],"Q":[527,"146 330 m 145 334 144 341 142 352 c 140 363 140 374 138 387 c 136 400 135 411 134 422 c 133 433 132 441 132 445 c 132 450 133 460 134 474 c 135 488 136 503 137 518 c 142 561 l 144 575 145 585 146 590 c 147 593 150 596 154 600 c 167 612 l 180 625 l 184 629 187 631 189 632 c 190 633 194 634 201 634 c 208 634 213 635 217 635 c 221 635 226 635 234 634 c 242 633 246 633 247 632 c 278 623 302 611 320 598 c 338 585 352 570 360 552 c 368 534 373 512 375 489 c 377 466 378 439 378 409 c 378 342 l 378 314 374 286 368 258 c 367 250 365 242 362 235 c 329 273 294 310 257 347 c 242 326 234 307 234 289 c 234 286 234 282 235 279 c 238 259 245 239 258 220 c 271 201 286 182 303 164 c 307 159 l 300 156 292 155 283 155 c 252 155 229 162 216 178 c 203 194 193 209 184 222 c 175 235 169 252 164 271 c 161 286 155 305 146 330 c h 469 -39 m 483 -39 490 -30 489 -11 c 489 -10 490 1 492 22 c 493 31 493 39 493 46 c 493 58 l 492 69 490 77 487 82 c 421 166 l 436 201 449 236 460 271 c 471 308 482 338 491 363 c 501 388 507 405 508 415 c 508 590 l 505 600 500 610 494 620 c 488 630 481 643 475 660 c 469 677 461 693 452 710 c 443 727 433 739 420 747 c 401 761 381 770 362 773 c 343 776 322 778 300 778 c 266 778 237 771 213 756 c 189 741 168 722 150 699 c 132 676 117 652 103 624 c 89 596 75 570 60 546 c 58 541 53 532 45 518 c 37 504 32 494 30 489 c 29 480 27 467 26 448 c 22 387 l 21 365 19 345 18 326 c 17 307 17 293 17 286 c 17 265 20 238 28 205 c 36 172 48 140 62 109 c 76 78 94 51 115 29 c 136 7 161 -4 189 -4 c 208 -4 225 -1 240 4 c 255 9 270 16 284 24 c 298 32 311 41 324 52 c 335 61 346 70 358 79 c 358 77 l 364 70 370 64 376 56 c 382 48 387 41 393 34 c 404 21 l 405 20 409 15 416 7 c 432 -9 l 434 -11 438 -16 446 -23 c 454 -30 459 -35 461 -37 c 463 -38 466 -39 469 -39 c h"],"R":[530,"188 636 m 191 645 195 654 200 662 c 205 670 214 674 225 674 c 245 674 264 671 284 666 c 304 661 321 653 336 642 c 351 631 364 617 373 600 c 382 583 387 564 387 541 c 387 524 384 509 376 497 c 368 485 358 475 346 466 c 334 457 319 449 304 443 c 289 437 275 431 262 424 c 250 419 236 411 220 400 c 204 389 190 383 175 383 c 175 424 l 175 431 176 446 178 466 c 180 486 181 508 182 530 c 183 552 184 574 186 594 c 188 614 188 628 188 636 c h 152 112 m 153 129 153 148 154 169 c 155 190 156 210 160 228 c 164 246 170 264 178 281 c 186 298 198 313 213 324 c 219 326 l 220 325 221 324 222 324 c 225 324 l 288 200 l 295 193 l 298 190 300 188 300 187 c 305 178 310 163 316 144 c 322 125 330 105 338 86 c 346 67 356 50 366 35 c 376 20 387 12 400 12 c 408 12 l 411 12 412 13 413 14 c 414 14 416 16 419 20 c 422 24 424 25 425 25 c 433 29 441 33 450 36 c 459 39 468 43 476 48 c 484 53 489 58 494 65 c 499 72 501 81 501 93 c 501 106 499 118 494 129 c 489 140 484 151 477 162 c 470 173 463 184 456 194 c 449 204 442 213 437 224 c 424 249 413 276 402 304 c 391 332 386 361 386 388 c 386 402 390 415 398 426 c 406 437 417 448 428 458 c 439 468 450 479 461 490 c 472 501 480 513 487 524 c 496 541 500 556 500 568 c 500 580 501 597 501 618 c 501 652 496 680 486 702 c 476 724 462 740 444 753 c 426 766 404 774 378 779 c 352 784 324 786 293 786 c 260 786 231 782 204 776 c 177 770 151 756 125 734 c 120 731 115 726 108 719 c 98 709 98 710 88 700 c 78 690 79 690 71 682 c 66 676 63 673 63 672 c 15 39 l 14 38 14 37 14 36 c 15 31 16 25 19 18 c 22 9 25 3 27 1 c 28 0 29 0 30 0 c 36 0 l 43 0 52 3 64 8 c 76 13 89 18 102 26 c 115 34 127 42 137 50 c 146 57 151 64 152 70 c 152 70 154 90 154 90 c 154 90 152 112 152 112 c h"],"S":[456,"70 6 m 97 2 112 0 115 0 c 132 0 149 -1 166 -4 c 170 -4 175 -3 182 0 c 184 1 189 2 198 3 c 204 4 207 5 208 6 c 239 19 265 32 286 48 c 307 64 324 81 338 100 c 352 119 366 140 377 163 c 388 186 401 211 415 238 c 417 243 420 250 423 260 c 426 270 428 276 428 278 c 428 292 426 308 421 326 c 416 344 410 362 402 378 c 394 394 383 409 372 423 c 361 437 350 449 337 458 c 335 459 330 462 321 466 c 312 470 303 475 293 479 c 283 483 273 487 264 491 c 255 495 249 497 247 498 c 244 500 238 503 232 506 c 226 509 222 510 220 510 c 208 522 l 188 542 l 168 562 l 162 568 158 573 156 576 c 156 586 l 156 591 155 593 155 594 c 155 609 158 620 164 628 c 170 636 176 642 185 646 c 194 650 204 652 215 652 c 226 652 238 653 251 653 c 269 653 282 650 290 644 c 298 638 303 633 308 626 c 313 619 318 614 322 608 c 326 602 333 599 343 599 c 350 599 358 603 369 612 c 380 621 391 631 402 644 c 413 657 422 670 430 682 c 438 694 442 704 442 711 c 442 715 441 717 440 717 c 429 746 415 767 398 778 c 381 789 358 795 328 795 c 301 795 277 793 258 788 c 239 783 221 775 206 765 c 191 755 176 743 162 728 c 148 713 132 697 117 678 c 102 661 90 646 82 635 c 74 624 68 612 63 600 c 58 588 56 575 54 560 c 52 545 51 525 51 501 c 51 468 58 441 70 421 c 82 401 102 383 129 368 c 134 365 143 361 156 355 c 169 349 182 343 195 336 c 208 329 221 322 233 316 c 245 310 254 306 259 304 c 261 301 264 295 268 288 c 272 281 276 274 280 265 c 286 252 286 252 292 241 c 296 234 297 229 298 226 c 298 220 l 298 192 291 169 276 150 c 261 131 238 122 208 122 c 195 122 186 124 178 127 c 170 130 163 134 158 139 c 153 144 148 148 144 152 c 140 156 134 159 129 160 c 125 161 121 162 118 162 c 108 161 99 158 92 151 c 82 142 73 130 64 116 c 55 102 46 88 39 74 c 32 60 23 51 14 45 c 34 24 53 11 70 6 c h"],"T":[616,"19 680 m 39 643 l 274 651 l 274 538 268 425 258 313 c 248 201 243 88 243 -26 c 251 -26 262 -23 274 -17 c 286 -11 297 -4 308 5 c 319 14 328 24 337 34 c 346 44 352 53 355 62 c 355 71 359 86 366 104 c 373 122 377 144 378 170 c 379 196 381 221 382 244 c 383 267 384 283 384 292 c 384 333 l 385 346 387 362 388 382 c 389 402 390 420 392 438 c 394 456 395 473 396 486 c 398 506 l 401 531 l 401 666 l 420 669 442 672 466 676 c 490 680 514 686 536 694 c 558 702 577 713 592 728 c 607 743 615 764 615 790 c 527 790 439 788 350 782 c 261 776 173 768 87 759 c 71 754 56 743 41 728 c 26 713 19 697 19 680 c h"],"U":[494,"13 160 m 13 143 14 125 16 106 c 18 87 21 69 28 52 c 35 35 45 21 58 10 c 71 -1 90 -6 114 -6 c 155 -6 194 9 232 38 c 270 67 306 103 338 144 c 370 185 395 229 416 276 c 437 323 451 364 456 398 c 460 433 464 467 468 498 c 472 529 474 560 476 590 c 478 620 479 650 481 681 c 483 712 484 744 484 778 c 455 778 433 771 419 756 c 405 741 395 722 390 700 c 385 678 382 654 381 629 c 380 604 380 581 379 562 c 379 555 378 545 377 534 c 376 523 374 513 373 502 c 372 491 370 482 369 473 c 367 460 l 361 438 l 360 410 357 380 350 349 c 343 318 334 287 322 256 c 310 225 291 199 268 178 c 245 157 215 146 178 146 c 170 146 163 148 158 151 c 153 154 150 158 148 164 c 146 170 142 176 139 182 c 136 188 131 192 126 195 c 127 416 l 124 441 l 120 473 l 120 750 l 101 763 l 85 750 70 735 56 718 c 42 701 33 683 27 662 c 27 599 l 27 536 25 473 21 410 c 16 327 13 244 13 160 c h"],"V":[526,"408 719 m 407 717 402 707 392 688 c 382 669 376 655 373 645 c 370 635 368 626 365 618 c 362 610 361 604 361 602 c 358 595 355 586 352 575 c 349 564 343 557 334 553 c 333 547 331 538 328 527 c 325 516 322 503 318 490 c 314 477 310 464 306 452 c 302 440 299 432 298 428 c 297 425 296 420 294 414 c 292 408 289 402 286 395 c 283 388 281 382 278 376 c 275 370 273 367 272 365 c 272 364 270 362 266 359 c 262 356 261 355 261 354 c 257 344 255 336 254 330 c 253 324 251 319 250 314 c 249 309 248 303 246 298 c 244 293 241 287 236 280 c 192 446 l 186 464 182 481 180 496 c 178 511 175 522 173 527 c 170 537 166 553 160 574 c 154 595 147 618 142 644 c 137 670 133 696 128 720 c 123 743 121 759 121 768 c 122 773 123 776 124 776 c 116 783 109 787 103 788 c 97 789 90 790 81 790 c 62 790 48 785 38 775 c 28 765 22 753 18 738 c 14 723 12 708 11 691 c 10 674 10 659 10 646 c 10 638 10 626 11 608 c 12 590 12 580 12 578 c 13 572 14 563 16 552 c 18 541 21 528 24 515 c 27 502 30 489 32 478 c 34 467 36 459 37 454 c 45 449 50 438 53 424 c 56 410 58 400 60 395 c 62 383 66 364 72 336 c 78 308 82 272 85 229 c 88 186 95 142 107 96 c 126 27 136 -7 137 -7 c 140 -7 147 -7 158 -8 c 169 -9 177 -10 180 -10 c 204 -10 228 -2 253 15 c 275 30 290 52 298 79 c 332 199 l 332 192 l 333 193 335 203 338 222 c 343 251 346 266 347 267 c 356 288 360 299 361 302 c 368 324 372 337 373 340 c 375 349 383 371 398 406 c 399 408 405 421 416 445 c 424 463 428 475 428 480 c 428 481 428 482 427 483 c 435 503 l 436 510 439 523 444 540 c 451 565 456 582 460 591 c 462 596 469 611 480 635 c 487 650 492 663 494 674 c 499 682 502 692 504 704 c 506 716 508 727 509 738 c 510 749 512 758 512 766 c 512 789 l 509 790 500 790 486 791 c 476 791 l 468 791 462 790 459 789 c 446 784 435 774 425 758 c 415 742 409 728 408 719 c h"],"W":[892,"148 613 m 144 661 139 722 132 797 c 132 798 126 797 113 792 c 104 789 98 786 95 784 c 90 779 82 772 74 764 c 66 756 58 749 50 741 c 42 733 36 726 30 720 c 24 714 21 710 21 709 c 21 573 l 27 515 l 65 55 l 66 51 67 43 70 32 c 73 19 76 10 78 6 c 79 4 81 1 84 -2 c 87 -5 88 -6 89 -6 c 114 -6 136 1 152 14 c 168 27 182 42 193 61 c 204 80 215 100 224 121 c 233 142 242 161 251 178 c 265 203 278 228 289 253 c 300 278 312 303 325 329 c 335 350 346 369 358 388 c 370 407 379 428 388 452 c 388 449 389 444 390 437 c 391 430 392 424 394 416 c 396 408 397 401 398 394 c 399 387 399 382 400 379 c 400 376 402 373 405 370 c 408 367 411 366 413 365 c 438 42 l 439 23 443 10 450 3 c 457 -4 469 -8 486 -8 c 519 -8 546 -1 568 13 c 590 27 607 45 622 67 c 637 89 648 113 658 140 c 668 167 677 192 685 216 c 687 223 689 232 692 242 c 695 252 701 261 709 266 c 772 452 l 783 465 l 839 685 l 847 688 853 692 856 700 c 859 708 862 716 864 726 c 866 736 866 746 867 755 c 868 764 868 772 868 778 c 837 778 812 774 795 766 c 778 758 764 745 754 730 c 744 715 736 698 729 677 c 722 656 714 634 703 610 c 700 605 696 601 691 598 c 678 527 663 464 644 409 c 625 354 602 294 574 229 c 574 232 573 237 572 244 c 571 251 569 258 568 266 c 567 274 565 281 564 288 c 563 295 563 301 562 304 c 559 309 554 313 549 316 c 504 759 l 502 759 498 759 492 760 c 486 761 481 761 479 761 c 468 761 458 759 451 756 c 444 753 438 749 432 744 c 426 739 420 732 415 726 c 410 720 403 714 394 709 c 391 708 389 707 386 704 c 383 701 381 698 381 697 c 370 676 361 654 356 629 c 351 604 342 582 331 561 c 320 537 309 512 300 487 c 289 458 281 442 276 439 c 275 438 273 434 270 428 c 267 422 265 417 264 415 c 263 414 260 411 256 408 c 252 405 251 403 251 402 c 241 382 233 361 227 340 c 221 319 212 298 201 278 c 201 286 199 297 196 311 c 192 331 190 341 189 341 c 189 340 l h"],"X":[536,"489 623 m 489 624 489 625 490 625 c 491 625 491 625 491 626 c 493 627 l 493 630 493 633 494 638 c 495 643 497 648 498 653 c 503 671 l 500 674 l 499 675 497 676 496 676 c 495 676 493 677 491 678 c 481 683 471 685 462 685 c 453 685 445 683 438 678 c 423 669 410 657 398 642 c 387 627 377 611 368 596 c 359 581 349 573 338 572 c 311 519 l 288 474 l 286 477 l 237 558 l 205 610 l 204 613 200 621 192 634 c 168 677 l 144 720 l 137 733 132 742 129 745 c 115 766 l 108 777 100 786 92 792 c 88 795 84 796 80 796 c 76 796 71 795 66 792 c 56 785 51 776 51 763 c 51 750 53 736 58 721 c 63 706 67 691 71 677 c 73 669 74 662 74 656 c 74 650 73 645 72 640 c 118 542 170 447 227 355 c 218 339 l 167 241 l 124 157 l 96 103 l 93 99 88 91 81 78 c 57 36 l 32 -9 l 25 -22 21 -31 20 -36 c 18 -40 16 -43 15 -45 c 11 -51 l 10 -53 9 -54 9 -55 c 4 -68 0 -79 -2 -90 c -2 -94 l -2 -103 3 -109 13 -113 c 18 -116 23 -117 28 -117 c 34 -117 40 -115 46 -111 c 57 -104 67 -95 78 -83 c 108 -49 l 118 -38 128 -31 139 -28 c 196 60 248 151 296 245 c 345 166 392 87 437 7 c 442 2 l 444 0 l 444 0 445 -2 446 -3 c 446 -4 447 -6 448 -7 c 477 -36 l 478 -36 479 -36 480 -35 c 481 -33 484 -31 489 -29 c 508 -18 518 -4 518 13 c 518 30 514 49 507 68 c 500 87 492 104 484 119 c 479 129 477 138 477 145 c 477 149 478 153 479 156 c 472 167 461 184 447 207 c 400 288 l 354 363 l 486 615 l 486 616 486 618 487 619 c 487 620 487 621 488 621 c 489 621 489 622 489 623 c h"],"Y":[457,"250 535 m 247 529 237 503 221 457 c 216 468 210 486 203 512 c 202 513 200 526 197 550 c 195 563 185 594 168 643 c 160 673 150 706 137 743 c 129 752 120 758 109 761 c 98 764 87 765 76 765 c 56 765 43 761 37 754 c 24 737 17 721 17 707 c 17 702 19 692 23 675 c 27 658 32 642 38 624 c 44 606 49 590 55 575 c 61 560 65 553 67 552 c 78 515 92 476 108 437 c 124 398 135 359 142 320 c 142 256 l 142 227 135 201 122 177 c 119 174 114 168 108 160 c 102 152 96 144 90 134 c 84 124 79 115 74 106 c 69 97 64 92 61 90 c 46 81 36 73 33 64 c 29 55 29 46 33 36 c 37 25 44 14 53 0 c 62 -14 73 -29 86 -46 c 121 -27 145 -8 159 10 c 174 28 184 46 190 66 c 196 86 204 105 212 122 c 220 139 230 160 241 185 c 241 186 241 191 242 199 c 243 207 243 215 244 224 c 245 233 246 242 247 250 c 248 258 249 263 250 265 c 252 268 255 278 259 294 c 266 323 273 345 278 359 c 280 367 l 281 372 282 378 284 384 c 286 390 287 397 288 402 c 289 407 289 410 289 411 c 290 412 293 417 296 424 c 299 431 304 438 308 446 c 312 454 315 461 318 468 c 321 475 324 479 325 481 c 327 482 329 485 332 490 c 335 495 337 499 339 500 c 339 501 340 503 344 506 c 348 509 350 511 350 512 c 356 527 362 544 367 562 c 372 580 380 596 390 609 c 400 622 409 638 416 654 c 423 670 429 686 434 701 c 441 715 445 728 445 739 c 444 742 444 744 444 746 c 443 755 438 766 428 779 c 423 786 417 790 408 790 c 401 790 394 788 385 784 c 376 780 366 770 353 755 c 352 754 347 746 339 731 c 332 718 323 705 314 694 c 303 680 297 667 295 655 c 289 640 286 632 285 629 c 280 614 275 599 271 586 c 266 564 259 547 250 535 c h"],"Z":[617,"17 38 m 17 34 18 28 18 21 c 18 14 17 8 16 4 c 16 1 l 19 -2 21 -5 23 -8 c 25 -11 28 -13 31 -15 c 36 -15 l 42 -15 49 -15 57 -16 c 65 -17 72 -17 77 -17 c 81 -17 88 -16 98 -15 c 108 -14 116 -13 124 -13 c 147 -13 l 154 -12 162 -12 171 -11 c 180 -10 191 -10 202 -10 c 224 -9 249 -7 277 -6 c 305 -5 333 -4 359 -2 c 385 0 408 1 429 2 c 450 3 465 4 474 4 c 489 15 500 33 507 56 c 514 79 519 98 521 113 c 521 128 l 521 134 521 140 522 145 c 522 154 l 521 156 519 158 518 160 c 517 162 516 165 515 166 c 471 161 426 157 381 152 c 336 148 291 144 248 140 c 249 168 l 246 163 245 161 246 164 c 247 167 250 172 253 178 c 256 184 261 192 266 201 c 271 210 276 217 279 223 c 284 232 289 240 293 248 c 297 256 300 261 302 264 c 304 266 306 268 308 272 c 310 276 312 279 314 281 c 321 290 329 301 338 313 c 345 323 348 332 348 340 c 348 345 l 588 659 l 595 668 600 675 602 682 c 604 689 604 697 604 708 c 606 731 l 607 734 608 742 609 754 c 610 760 610 765 610 770 c 610 774 610 777 609 780 c 607 784 603 788 597 791 c 581 799 l 518 792 456 788 395 784 c 334 780 271 777 207 775 c 150 775 l 144 775 l 128 775 111 774 92 773 c 84 770 79 761 76 747 c 74 737 73 727 73 718 c 74 715 74 711 74 708 c 73 704 72 700 73 696 c 74 692 74 688 74 686 c 70 659 l 89 641 l 142 640 196 639 250 638 c 304 637 356 636 408 636 c 407 627 405 617 402 604 c 399 592 395 580 390 567 c 385 554 379 543 373 532 c 367 521 361 512 356 506 c 346 493 332 474 312 448 c 292 422 271 394 249 365 c 227 338 206 312 185 286 c 164 260 150 240 141 229 c 139 227 135 222 128 214 c 121 206 114 196 105 186 c 96 176 87 166 80 158 c 73 150 67 144 64 141 c 53 134 l 29 110 l 20 101 15 94 13 88 c 12 87 13 84 14 81 c 15 76 16 69 17 60 c 18 51 18 44 17 38 c h"],"[":[310,"21 10 m 25 -9 27 -28 27 -49 c 28 -56 38 -59 57 -59 c 68 -59 83 -58 100 -56 c 103 -56 113 -56 131 -57 c 132 -58 146 -59 173 -60 c 213 -59 l 234 -58 252 -57 266 -57 c 289 -56 l 292 -43 293 -31 293 -21 c 293 -6 290 6 283 15 c 282 18 264 20 231 21 c 199 21 l 188 22 182 21 182 20 c 167 20 154 19 144 19 c 139 19 134 20 130 20 c 113 20 l 114 32 115 44 115 57 c 116 74 116 89 117 100 c 118 103 118 108 118 115 c 118 122 117 130 117 141 c 114 194 l 114 208 l 114 229 l 115 238 115 255 116 278 c 115 375 l 113 446 l 113 522 l 114 537 114 556 114 580 c 114 600 l 114 613 l 111 646 l 112 657 113 672 116 691 c 117 702 119 707 120 708 c 123 709 133 709 151 709 c 153 707 165 706 188 706 c 201 706 220 707 245 709 c 275 712 290 713 290 714 c 290 753 287 778 282 789 c 274 789 l 253 789 l 239 788 226 788 213 787 c 186 784 l 177 787 165 789 152 789 c 120 789 l 87 782 l 86 783 80 784 70 784 c 50 784 l 35 783 27 781 26 779 c 26 779 27 738 27 738 c 27 732 27 717 26 692 c 23 627 l 22 620 22 612 22 605 c 22 598 23 591 23 584 c 24 581 25 563 26 528 c 27 519 27 490 27 442 c 27 408 l 27 368 l 27 287 l 27 242 l 27 205 l 26 204 25 193 24 170 c 23 159 23 139 23 110 c 23 98 l 23 79 l 22 42 21 19 21 12 c h"],"\\":[656,"105 751 m 92 760 80 766 68 768 c 65 769 63 769 60 769 c 51 769 42 767 32 762 c 24 759 19 753 17 745 c 16 742 15 738 15 734 c 15 729 16 723 18 718 c 20 713 28 702 41 683 c 65 650 84 624 98 606 c 151 544 l 200 466 l 264 387 l 321 309 l 333 292 359 256 399 201 c 428 162 452 130 471 105 c 502 66 522 40 532 29 c 549 10 564 -4 577 -12 c 584 -17 593 -19 602 -19 c 604 -18 606 -18 608 -18 c 616 -18 624 -15 631 -8 c 636 -3 639 2 640 9 c 641 15 641 21 641 26 c 641 37 640 46 637 53 c 636 58 626 73 608 98 c 603 103 588 123 563 157 c 548 179 537 194 530 203 c 522 214 509 231 491 254 c 468 284 445 314 422 343 c 367 420 l 326 471 l 285 524 l 266 549 248 573 231 597 c 195 650 l 179 673 164 691 151 706 c 130 729 115 744 105 751 c h"],"]":[310,"293 10 m 293 12 l 293 20 293 42 292 79 c 292 98 l 292 110 l 292 139 292 159 291 170 c 290 193 289 204 288 205 c 288 242 l 288 287 l 288 368 l 288 408 l 288 442 l 289 490 289 519 289 528 c 291 562 292 581 292 584 c 292 606 l 292 627 l 289 692 l 288 717 288 732 288 738 c 288 738 289 779 289 779 c 288 782 280 783 265 784 c 245 784 l 235 784 229 783 228 782 c 195 789 l 163 789 l 150 789 138 787 129 784 c 102 787 l 89 788 76 789 62 789 c 40 789 l 33 789 l 28 778 25 753 25 714 c 26 713 41 711 70 709 c 95 707 114 706 127 706 c 150 706 162 707 164 709 c 182 710 192 709 195 708 c 196 707 198 702 199 691 c 202 672 204 657 204 646 c 201 613 l 201 600 l 201 580 l 201 556 201 537 202 522 c 202 446 l 200 375 l 199 278 l 200 254 201 238 201 229 c 201 209 l 201 194 l 198 141 l 197 130 198 122 198 115 c 198 100 l 199 89 200 74 200 57 c 200 45 201 33 202 20 c 201 19 195 20 184 20 c 133 20 l 133 21 127 21 116 21 c 112 21 108 22 103 22 c 98 22 91 21 84 21 c 51 19 33 17 32 15 c 25 6 21 -6 21 -21 c 21 -31 23 -43 26 -56 c 27 -57 34 -57 49 -57 c 63 -58 81 -58 102 -59 c 142 -60 l 169 -59 183 -58 184 -57 c 202 -56 212 -56 215 -56 c 232 -58 247 -59 258 -59 c 278 -59 288 -56 288 -49 c 288 -40 l 288 -23 290 -6 293 10 c h"],"^":[365,"18 620 m 24 605 40 595 67 590 c 69 589 71 589 73 589 c 84 589 97 594 112 604 c 154 644 l 185 672 l 184 671 200 657 231 630 c 258 607 273 596 276 595 c 279 594 281 594 284 594 c 286 594 l 296 594 310 598 327 607 c 342 614 349 623 349 632 c 348 638 341 651 327 672 c 326 675 316 686 297 707 c 280 726 272 735 271 735 c 258 745 244 755 230 766 c 227 769 220 770 212 770 c 204 770 193 769 180 766 c 159 761 139 753 119 742 c 117 741 103 729 77 707 c 51 685 38 673 37 672 c 24 653 17 638 17 627 c 17 624 17 622 18 620 c h"],"_":[441,"20 -31 m 11 -36 6 -44 6 -55 c 6 -68 11 -79 22 -87 c 27 -91 40 -94 59 -95 c 68 -96 80 -96 92 -96 c 104 -96 118 -96 133 -95 c 250 -97 l 280 -95 310 -93 341 -91 c 370 -91 l 386 -91 l 402 -89 412 -86 417 -81 c 430 -69 436 -57 436 -46 c 435 -45 435 -43 435 -42 c 433 -29 424 -20 408 -15 c 345 -15 l 281 -15 l 260 -14 228 -13 185 -13 c 170 -13 l 118 -13 87 -14 77 -15 c 52 -18 33 -24 20 -31 c h"],"`":[200,"189 538 m 182 552 l 179 559 175 566 171 573 c 167 580 164 588 161 596 c 158 604 156 608 155 610 c 148 621 142 634 137 651 c 132 668 124 684 116 700 c 108 716 99 729 88 740 c 77 751 62 756 42 756 c 29 756 22 752 20 746 c 18 740 18 732 18 721 c 18 694 21 671 28 652 c 35 633 45 618 57 604 c 69 590 83 577 100 564 c 117 551 136 537 155 522 c 165 512 l 174 512 l 179 512 l 180 513 182 518 185 524 c 188 530 189 535 189 538 c h"],"a":[474,"320 377 m 312 326 306 299 301 295 c 300 294 299 288 296 275 c 292 261 l 289 244 287 236 285 236 c 284 222 279 208 270 194 c 255 172 245 157 240 150 c 229 134 205 126 167 126 c 163 126 l 157 127 152 131 150 136 c 148 141 147 147 146 154 c 146 164 l 146 173 l 147 180 147 184 147 186 c 147 217 150 245 156 272 c 162 299 172 321 186 340 c 200 359 217 375 240 386 c 263 397 291 402 324 402 c 323 399 322 390 320 377 c h 119 0 m 146 15 173 33 198 53 c 199 53 208 57 226 65 c 235 70 244 72 251 72 c 255 72 259 71 262 70 c 261 -18 l 266 -18 270 -17 275 -16 c 287 -13 295 -11 300 -9 c 319 0 l 319 5 327 12 343 19 c 353 27 362 34 370 38 c 378 42 384 51 390 66 c 392 70 393 75 392 82 c 389 113 l 388 120 388 125 388 130 c 389 139 390 145 390 146 c 391 151 390 157 387 164 c 387 165 389 173 393 188 c 400 209 l 402 216 407 235 414 268 c 421 301 425 325 428 340 c 431 355 434 365 435 368 c 436 373 437 381 438 392 c 439 403 440 415 442 428 c 444 441 446 453 448 464 c 450 475 451 482 451 487 c 450 490 448 493 444 496 c 440 499 437 502 435 503 c 427 505 413 508 394 512 c 375 516 363 519 358 519 c 335 516 307 510 275 499 c 239 487 207 473 180 457 c 165 448 139 421 101 376 c 91 365 82 348 73 327 c 68 314 61 299 54 283 c 49 272 44 255 37 232 c 34 223 30 212 26 198 c 26 197 24 191 19 179 c 19 176 18 172 16 164 c 14 156 11 152 9 151 c 8 149 7 144 7 137 c 8 134 8 131 8 128 c 8 104 l 8 97 9 88 10 74 c 11 60 13 53 14 52 c 14 51 17 47 22 42 c 27 37 32 31 38 24 c 44 17 52 11 58 5 c 64 -1 69 -6 74 -9 c 75 -10 75 -10 76 -10 c 80 -10 l 94 -10 107 -7 119 0 c h"],"b":[515,"181 279 m 191 324 l 194 328 196 333 196 339 c 195 348 l 195 354 199 359 207 363 c 239 378 l 279 394 310 402 333 402 c 362 402 377 388 377 360 c 377 347 372 331 361 312 c 354 290 l 331 270 l 329 267 324 261 317 250 c 310 239 306 232 304 230 c 302 228 297 224 288 218 c 271 207 l 270 206 267 202 263 196 c 259 190 256 185 254 184 c 243 170 l 237 163 233 159 231 158 c 228 156 224 155 218 155 c 213 147 l 211 147 l 208 147 202 148 193 151 c 186 170 l 184 171 182 174 181 178 c 180 182 178 185 177 186 c 174 194 l 176 208 l 177 209 178 210 178 213 c 178 213 176 232 176 232 c 175 236 175 241 176 246 c 178 259 180 270 181 279 c h 504 412 m 501 439 l 501 447 498 455 491 463 c 490 474 l 484 484 l 468 494 l 446 504 l 427 511 l 424 512 414 513 397 513 c 393 513 l 377 513 365 512 358 510 c 328 502 311 498 308 497 c 307 497 298 492 279 482 c 278 481 268 480 249 477 c 239 476 233 474 231 473 c 218 464 l 200 492 l 207 585 l 207 588 l 217 652 l 217 657 l 216 660 218 664 222 671 c 226 678 229 685 229 694 c 229 728 l 192 741 l 187 741 l 150 739 l 119 680 l 91 524 l 80 405 l 72 376 l 68 358 l 64 350 62 341 62 332 c 62 323 62 317 63 314 c 62 317 l 56 300 l 53 293 54 287 57 282 c 57 281 l 53 262 l 51 257 49 250 47 242 c 45 234 44 228 44 225 c 44 222 44 220 45 219 c 27 119 l 23 106 21 93 20 81 c 19 69 17 57 16 46 c 15 41 15 37 15 33 c 16 28 16 24 17 21 c 22 6 32 -2 47 -2 c 50 -2 l 64 -2 74 3 80 12 c 106 56 l 133 79 l 139 75 145 71 152 67 c 162 60 167 54 168 50 c 169 46 175 40 186 30 c 187 25 192 22 202 22 c 227 22 l 234 22 243 26 254 35 c 265 44 283 56 307 73 c 307 74 313 80 324 91 c 348 115 l 353 120 357 125 360 129 c 363 133 368 139 375 146 c 382 153 389 162 395 172 c 407 192 l 415 204 422 216 429 227 c 431 228 435 233 440 241 c 445 249 447 254 447 255 c 450 256 452 260 455 267 c 458 274 460 278 462 279 c 469 292 472 299 473 302 c 474 309 477 316 482 324 c 497 346 504 375 504 412 c h"],"c":[418,"97 -3 m 140 -3 l 152 -3 l 153 -2 156 0 160 4 c 164 8 165 11 166 12 c 167 12 170 14 175 16 c 190 22 l 195 24 200 28 205 30 c 210 32 214 33 215 33 c 218 38 227 45 240 54 c 253 63 261 70 263 75 c 268 78 276 86 287 96 c 298 106 310 116 322 128 c 334 140 345 152 355 162 c 365 172 372 179 375 184 c 388 197 395 206 398 212 c 401 218 402 226 402 239 c 402 246 400 254 398 261 c 396 268 390 272 381 272 c 367 272 353 265 340 252 c 327 239 314 224 301 207 c 288 190 274 174 262 157 c 250 140 238 129 227 122 c 223 121 219 120 216 120 c 203 120 l 192 120 182 121 174 123 c 166 125 158 133 152 147 c 152 162 l 152 169 151 177 151 186 c 151 211 l 151 226 l 151 272 l 151 290 152 307 155 325 c 158 343 162 360 170 376 c 178 392 189 402 203 409 c 224 422 240 429 252 431 c 264 433 276 434 289 434 c 304 434 l 305 434 l 313 434 333 437 364 444 c 370 449 373 457 374 469 c 375 481 375 490 375 496 c 375 501 375 506 374 510 c 373 514 369 518 363 520 c 352 520 l 346 520 339 521 332 521 c 314 521 l 303 521 l 274 521 249 520 228 517 c 207 514 186 504 166 485 c 139 461 117 436 98 411 c 79 386 63 361 50 338 c 37 315 28 290 22 264 c 16 238 14 206 14 170 c 14 132 18 98 26 68 c 34 38 55 14 90 -3 c h"],"d":[434,"125 142 m 119 151 117 162 117 177 c 117 208 130 252 155 309 c 173 350 196 380 224 397 c 241 408 266 417 299 426 c 299 418 l 299 395 297 376 292 360 c 285 339 279 314 275 286 c 270 249 265 227 258 218 c 237 190 223 174 214 170 c 202 159 188 149 171 141 c 160 136 150 133 143 133 c 135 133 129 136 125 142 c h 298 550 m 293 525 278 509 255 500 c 234 491 220 486 211 483 c 202 478 191 472 176 464 c 161 456 153 452 151 450 c 134 436 120 422 108 409 c 96 396 86 381 78 364 c 70 347 64 330 57 312 c 46 279 40 258 40 250 c 41 248 41 247 42 246 c 41 244 38 242 35 240 c 32 238 29 236 27 236 c 27 231 27 224 26 214 c 25 204 23 193 22 182 c 19 149 l 18 138 17 131 17 128 c 17 119 18 107 20 94 c 22 81 27 69 32 56 c 37 43 45 32 54 23 c 63 14 73 9 86 9 c 99 9 110 12 122 18 c 134 24 147 32 160 38 c 173 44 184 52 194 62 c 204 72 215 79 226 85 c 228 87 231 87 236 85 c 243 82 l 235 12 l 235 10 239 8 247 6 c 255 4 261 1 265 -2 c 275 -2 l 280 -2 287 1 296 7 c 305 13 314 20 322 27 c 330 34 338 42 346 50 c 354 58 358 64 359 69 c 359 70 359 75 360 82 c 362 92 362 92 364 106 c 365 115 367 124 368 132 c 369 140 369 147 369 152 c 370 157 372 166 373 178 c 374 190 375 203 376 217 c 377 231 379 244 380 257 c 381 270 381 278 381 283 c 392 293 l 393 294 395 305 397 324 c 399 343 401 365 404 392 c 407 419 410 446 412 474 c 414 502 416 524 416 541 c 417 548 417 561 418 580 c 419 599 419 619 420 641 c 421 663 421 684 422 703 c 423 722 423 735 423 742 c 406 742 392 739 383 734 c 374 729 365 722 358 714 c 351 706 345 696 338 686 c 331 676 323 666 312 657 c 311 654 310 648 309 639 c 308 630 306 620 305 610 c 304 600 303 591 302 582 c 301 573 301 566 301 563 c 300 560 299 556 298 550 c h"],"e":[363,"192 441 m 211 448 223 451 229 451 c 231 451 l 242 450 248 447 250 442 c 256 429 259 418 259 411 c 258 398 256 386 251 375 c 247 365 224 350 182 330 c 169 325 153 315 135 300 c 130 309 127 319 127 330 c 127 354 l 127 362 l 131 379 134 390 136 392 c 138 394 144 401 154 412 c 167 427 180 437 192 441 c h 339 387 m 339 399 l 339 434 332 465 318 493 c 309 512 292 522 265 523 c 257 523 l 253 523 l 226 523 190 517 144 504 c 115 493 90 473 67 445 c 52 426 38 380 26 306 c 25 298 23 259 21 189 c 21 182 l 21 168 22 153 24 138 c 26 123 30 110 34 98 c 38 86 44 74 52 63 c 60 52 69 39 81 24 c 91 13 98 7 100 4 c 102 1 108 -1 117 -1 c 138 -1 158 4 178 14 c 198 24 215 35 228 48 c 246 61 263 77 279 96 c 299 120 l 308 129 315 137 318 146 c 331 176 337 194 337 200 c 337 202 l 333 203 329 204 326 204 c 318 204 310 200 301 193 c 288 183 279 176 274 172 c 265 165 260 162 259 162 c 257 161 242 153 213 138 c 200 131 191 127 186 127 c 185 128 184 128 183 128 c 162 132 150 136 145 140 c 140 144 137 163 137 196 c 137 208 146 220 164 233 c 173 239 191 251 220 268 c 221 268 234 276 259 291 c 274 300 288 312 300 326 c 319 344 332 364 339 387 c h"],"f":[472,"95 18 m 97 9 103 3 112 2 c 121 1 129 0 135 0 c 138 0 142 0 147 1 c 152 2 155 2 156 2 c 220 80 l 223 117 225 153 227 188 c 228 217 230 248 231 279 c 233 325 239 352 250 361 c 250 372 255 380 264 385 c 273 390 283 394 295 396 c 307 398 318 400 330 401 c 342 402 352 405 359 408 c 368 407 375 409 380 414 c 384 419 388 423 394 428 c 400 433 405 438 409 443 c 413 448 416 451 418 452 c 420 454 424 458 432 462 c 440 466 445 468 447 469 c 439 485 426 494 407 496 c 398 497 387 498 375 498 c 366 498 l 359 497 352 497 345 497 c 323 497 l 310 498 298 498 288 499 c 273 500 265 508 265 523 c 265 536 267 546 270 554 c 273 562 278 570 284 575 c 290 580 294 586 296 592 c 298 598 303 605 311 613 c 316 618 322 622 330 627 c 338 632 342 636 344 640 c 346 644 349 647 353 650 c 357 653 364 655 375 655 c 376 655 380 654 386 652 c 392 650 399 650 406 648 c 413 646 416 645 415 644 c 414 643 415 642 416 642 c 418 642 422 642 426 641 c 430 640 433 640 435 640 c 441 640 447 641 452 642 c 457 643 461 647 464 655 c 456 674 445 691 430 704 c 415 717 401 727 389 736 c 377 745 363 750 348 752 c 333 754 316 755 297 758 c 296 757 290 755 280 754 c 270 753 266 751 265 749 c 264 748 260 744 254 740 c 248 736 244 731 240 724 c 236 717 230 710 224 705 c 218 700 214 696 213 695 c 211 694 205 685 196 670 c 187 655 183 647 183 646 c 183 646 181 642 171 628 c 172 628 169 621 162 607 c 153 590 149 580 148 577 c 145 564 144 554 144 547 c 145 544 145 542 145 541 c 139 526 128 517 113 512 c 98 507 83 500 68 494 c 53 488 41 481 30 474 c 19 467 14 456 14 442 c 14 413 24 394 42 385 c 60 376 82 368 109 361 c 109 290 l 109 218 l 109 211 108 199 106 180 c 104 161 103 140 102 119 c 101 98 100 77 98 58 c 96 39 95 26 95 18 c h"],"g":[468,"274 214 m 243 181 225 163 220 159 c 199 142 181 133 165 133 c 156 133 147 136 139 142 c 135 145 132 154 129 169 c 133 208 l 139 234 l 147 269 152 286 155 286 c 171 339 l 174 346 185 358 204 375 c 226 394 242 404 251 404 c 283 413 l 286 414 288 414 290 414 c 297 414 305 411 312 404 c 334 379 l 338 372 340 354 340 324 c 340 315 337 305 330 292 c 329 289 323 280 314 263 c 309 254 295 237 274 214 c h 176 -271 m 177 -269 189 -262 214 -250 c 259 -228 l 261 -227 272 -218 293 -201 c 296 -200 313 -189 346 -168 c 373 -151 386 -142 386 -139 c 396 -121 l 401 -113 405 -104 410 -95 c 415 -86 420 -77 423 -69 c 430 -52 l 430 -37 430 -10 429 27 c 428 64 428 104 428 147 c 428 190 428 230 429 268 c 430 306 430 332 430 347 c 430 350 431 357 432 368 c 433 379 434 391 436 404 c 438 417 438 429 440 440 c 442 451 443 458 443 461 c 443 470 l 443 481 440 490 434 496 c 428 502 422 508 414 512 c 406 516 397 517 386 518 c 375 519 366 519 358 519 c 313 519 270 505 228 477 c 186 449 150 414 119 373 c 88 332 63 287 44 238 c 25 189 15 144 15 103 c 15 79 19 56 28 35 c 37 14 56 3 84 3 c 105 3 125 7 142 16 c 159 25 176 32 194 39 c 212 46 227 56 242 69 c 259 84 272 97 281 108 c 287 115 294 116 302 112 c 311 108 318 102 321 94 c 324 87 329 76 334 62 c 335 57 336 51 336 46 c 336 36 333 24 328 9 c 307 -48 l 302 -65 299 -76 297 -79 c 286 -95 278 -105 275 -108 c 252 -131 235 -145 226 -148 c 202 -157 186 -163 179 -167 c 162 -176 146 -181 133 -182 c 78 -204 l 47 -253 l 57 -279 l 113 -282 l h"],"h":[415,"215 382 m 238 401 264 412 291 413 c 291 412 285 376 273 305 c 268 300 265 284 265 257 c 262 253 260 243 257 228 c 254 213 252 202 251 196 c 251 180 l 251 153 l 251 126 l 251 109 l 251 107 251 102 250 93 c 249 84 247 75 246 66 c 245 57 243 48 242 39 c 241 30 241 25 241 23 c 240 21 239 17 239 11 c 239 -1 l 277 -1 l 364 85 l 364 93 364 108 365 131 c 366 154 368 177 369 202 c 370 227 372 250 373 272 c 374 294 375 310 376 319 c 376 322 377 328 378 338 c 379 348 380 358 382 370 c 384 382 385 392 386 401 c 387 410 388 416 388 418 c 388 419 388 424 389 433 c 390 442 390 448 390 451 c 390 474 385 491 376 502 c 367 513 350 519 327 519 c 318 519 306 518 293 517 c 280 516 270 512 265 505 c 166 406 l 154 406 l 154 728 l 154 734 151 737 144 738 c 137 739 131 740 126 740 c 116 740 l 41 666 l 40 618 l 39 587 37 549 36 506 c 35 463 33 418 32 372 c 31 326 30 287 29 257 c 29 208 l 29 184 29 158 28 131 c 27 104 27 78 27 54 c 27 4 l 44 4 56 8 62 17 c 68 26 77 36 91 49 c 94 50 100 54 110 60 c 120 66 127 71 128 73 c 129 74 131 81 134 94 c 137 107 140 116 142 122 c 142 134 l 142 140 141 145 142 147 c 142 156 143 167 144 180 c 145 193 146 207 148 220 c 150 233 151 244 152 254 c 153 264 154 270 154 271 c 154 273 156 278 160 286 c 164 294 167 303 170 312 c 173 321 177 330 181 339 c 185 348 188 354 190 357 c 191 360 195 364 202 370 c 203 371 208 375 215 382 c h"],"i":[238,"88 690 m 88 674 92 661 100 650 c 108 639 121 634 138 634 c 150 634 l 153 635 157 638 164 641 c 171 644 179 648 187 652 c 195 656 203 658 210 662 c 217 666 221 669 223 671 c 224 673 225 677 226 683 c 227 689 227 693 227 695 c 227 698 227 704 226 710 c 225 716 224 719 223 719 c 221 725 216 734 207 746 c 198 758 192 766 187 768 c 187 769 185 770 182 770 c 176 770 l 168 770 l 165 770 163 769 163 768 c 162 768 159 766 156 762 c 153 758 151 757 150 757 c 149 757 145 757 140 756 c 135 755 131 754 126 752 c 121 750 115 748 110 747 c 105 746 103 745 102 745 c 96 740 92 732 90 720 c 88 708 88 698 88 690 c h 17 14 m 17 12 19 9 22 6 c 25 3 27 2 29 2 c 29 1 30 0 31 0 c 34 0 l 39 0 47 3 58 8 c 69 13 80 20 92 27 c 104 34 114 42 123 51 c 132 60 137 68 138 75 c 149 145 156 214 160 282 c 164 350 167 421 167 493 c 132 493 107 484 92 466 c 77 448 66 424 61 398 c 56 372 52 344 52 314 c 52 284 48 256 41 232 c 29 220 l 28 215 27 208 26 198 c 25 188 23 176 22 164 c 21 152 20 142 19 132 c 18 122 17 114 17 111 c 17 110 17 103 16 90 c 15 77 15 68 15 62 c 15 58 15 50 16 38 c 17 25 17 17 17 14 c h"],"j":[293,"125 691 m 125 678 128 668 134 658 c 140 648 151 643 167 643 c 186 643 207 649 227 660 c 247 671 257 688 257 710 c 257 723 252 736 243 750 c 234 764 223 771 210 771 c 208 771 205 771 202 770 c 199 769 197 769 196 769 c 194 768 191 767 185 765 c 179 763 173 761 166 758 c 148 751 l 143 749 140 747 139 746 c 131 741 127 732 126 720 c 125 708 125 699 125 691 c h -62 -232 m -65 -237 -66 -242 -66 -247 c -67 -258 -63 -266 -54 -271 c -51 -272 -47 -273 -44 -274 c -41 -275 -37 -275 -32 -274 c -28 -273 -23 -272 -19 -270 c -15 -268 -13 -266 -12 -265 c 45 -237 l 64 -228 82 -218 98 -206 c 114 -194 128 -179 140 -163 c 152 -147 160 -127 165 -102 c 166 -95 169 -85 171 -71 c 173 -57 175 -43 178 -29 c 186 8 l 188 19 189 26 189 28 c 188 62 l 189 77 191 96 193 121 c 200 190 l 203 213 205 232 207 248 c 210 272 l 221 283 l 222 304 l 223 319 225 336 226 356 c 229 419 l 230 440 231 458 232 472 c 232 484 l 232 500 225 508 210 508 c 204 508 197 506 190 502 c 183 498 175 493 166 488 c 157 483 150 477 143 472 c 136 467 130 462 127 459 c 119 450 114 439 111 425 c 108 411 105 396 104 381 c 103 371 103 361 103 351 c 103 346 104 340 104 334 c 104 320 l 104 311 104 302 103 295 c 103 293 102 286 101 274 c 100 262 99 250 98 237 c 97 224 95 212 94 200 c 93 188 92 181 92 179 c 92 176 93 170 93 161 c 93 152 93 146 92 144 c 91 133 90 120 90 104 c 90 88 88 74 87 59 c 86 58 84 47 83 28 c 72 18 l 72 12 71 3 70 -8 c 69 -19 68 -32 66 -44 c 64 -56 63 -67 62 -78 c 61 -89 59 -97 58 -102 c 58 -107 57 -116 54 -128 c 51 -140 49 -146 47 -148 c 38 -165 25 -177 9 -185 c -7 -193 -20 -200 -29 -205 c -38 -210 -49 -219 -62 -232 c h"],"k":[443,"17 37 m 17 22 l 17 11 20 5 28 4 c 36 3 45 2 54 2 c 59 2 66 3 76 4 c 86 5 97 6 106 10 c 115 14 124 18 131 24 c 138 30 142 38 142 47 c 142 198 l 159 192 174 179 188 158 c 202 137 216 114 230 92 c 244 70 256 50 268 31 c 280 12 292 3 305 3 c 310 3 318 5 328 10 c 338 15 348 21 359 28 c 370 35 378 41 386 48 c 394 55 398 61 398 66 c 398 83 395 96 388 103 c 381 110 374 120 366 133 c 366 134 364 138 360 144 c 356 150 352 156 347 164 c 342 172 337 181 332 189 c 327 197 324 204 322 210 c 309 231 297 248 286 261 c 275 274 265 294 256 319 c 259 322 263 327 268 336 c 273 345 277 350 279 352 c 279 353 281 357 284 363 c 287 369 289 372 290 373 c 292 374 298 379 307 390 c 314 399 322 407 332 416 c 342 425 350 434 358 442 c 366 450 372 456 376 459 c 373 523 l 348 523 325 515 306 500 c 287 485 270 468 254 448 c 238 428 221 409 206 390 c 175 353 159 333 158 330 c 160 717 l 149 758 l 146 758 l 143 758 l 142 759 141 759 141 760 c 121 760 106 754 95 744 c 84 734 76 722 70 709 c 64 696 59 684 55 672 c 51 660 47 653 42 651 c 41 637 40 608 38 562 c 36 516 34 474 32 436 c 30 398 29 360 28 319 c 27 278 26 239 24 202 c 22 165 20 131 19 102 c 18 73 17 51 17 37 c h"],"l":[201,"23 54 m 23 47 l 23 41 l 23 38 24 35 25 30 c 29 16 l 30 11 31 6 32 0 c 33 -1 35 -1 36 -1 c 45 -1 l 50 -1 l 84 -1 105 5 113 18 c 122 32 128 48 132 66 c 136 84 138 101 140 117 c 142 133 148 143 156 148 c 157 167 159 199 161 246 c 163 293 165 330 168 358 c 171 386 174 425 176 472 c 178 519 179 552 180 571 c 180 574 181 583 182 598 c 183 613 184 628 185 644 c 186 660 188 675 189 690 c 190 705 191 715 191 718 c 191 741 l 191 754 190 765 187 774 c 184 783 177 788 165 788 c 152 788 138 783 125 773 c 112 763 103 751 98 737 c 93 723 89 709 85 696 c 81 683 75 673 67 666 c 51 553 42 451 39 361 c 36 271 31 169 23 54 c h"],"m":[667,"30 324 m 30 273 29 238 28 221 c 27 220 26 200 25 163 c 24 154 23 133 22 98 c 22 96 20 88 16 74 c 12 60 11 52 11 47 c 11 40 l 12 30 12 22 13 15 c 14 10 19 7 29 7 c 32 7 40 9 50 14 c 60 19 70 25 82 32 c 94 39 104 46 113 52 c 122 58 126 64 127 67 c 134 92 137 118 137 146 c 137 151 l 137 167 l 136 170 136 174 136 179 c 137 193 138 214 140 241 c 142 270 148 298 158 324 c 167 349 186 370 214 386 c 221 386 l 224 386 225 386 226 387 c 227 388 229 388 230 388 c 249 388 l 256 388 261 383 263 375 c 263 331 l 263 290 l 262 275 260 256 259 234 c 258 212 257 191 256 170 c 255 149 253 131 252 116 c 250 93 l 237 80 l 237 -9 l 260 -9 282 -6 302 -1 c 322 4 341 15 360 31 c 366 76 371 123 375 172 c 379 221 382 268 384 313 c 392 319 399 326 404 335 c 409 344 414 352 420 360 c 426 368 432 374 440 380 c 448 386 458 388 471 388 c 480 388 487 386 492 380 c 497 374 500 367 502 359 c 504 351 505 343 506 334 c 507 325 507 317 507 310 c 507 258 505 206 500 155 c 495 104 493 52 493 0 c 521 0 545 6 564 18 c 583 30 601 46 617 67 c 620 92 623 114 625 134 c 627 154 628 174 629 194 c 630 214 630 234 630 253 c 630 319 l 630 342 l 630 353 630 365 629 377 c 628 389 628 401 628 412 c 628 435 l 623 457 611 473 594 483 c 577 493 558 498 539 498 c 524 498 510 494 498 488 c 486 482 477 474 468 466 c 459 458 449 450 440 444 c 431 438 421 435 410 435 c 400 435 393 438 388 446 c 383 454 379 462 374 472 c 369 482 362 490 353 498 c 344 506 329 510 310 510 c 293 510 278 506 266 498 c 254 490 241 482 230 472 c 219 462 208 454 198 446 c 188 438 177 435 164 435 c 152 435 l 152 438 151 443 150 450 c 149 457 147 465 146 472 c 144 483 146 483 144 494 c 143 501 141 506 140 508 c 140 510 138 512 135 514 c 132 516 129 519 127 520 c 126 520 l 122 521 l 114 521 106 519 97 514 c 88 509 80 502 73 494 c 66 486 59 478 53 470 c 47 462 43 454 42 447 c 41 442 40 434 38 423 c 36 412 35 399 34 386 c 33 373 32 361 31 349 c 30 337 30 329 30 324 c h"],"n":[431,"10 35 m 10 7 l 17 1 23 -3 27 -4 c 31 -5 36 -5 43 -5 c 52 -5 64 -3 78 1 c 92 5 104 11 111 18 c 114 22 119 30 126 42 c 133 54 137 60 137 62 c 137 239 l 139 239 142 240 146 243 c 150 246 153 248 154 250 c 155 252 158 259 164 270 c 170 281 176 292 182 305 c 188 318 193 330 198 341 c 203 352 207 359 209 361 c 223 376 236 389 249 400 c 259 410 267 414 271 414 c 273 414 274 414 275 412 c 286 365 l 265 0 l 288 0 310 7 328 22 c 346 37 362 54 376 73 c 382 122 385 165 386 203 c 387 241 388 284 388 333 c 388 373 l 388 395 388 413 387 426 c 386 439 386 452 386 464 c 386 489 l 385 494 381 500 372 508 c 363 516 357 522 354 524 c 327 524 l 314 524 300 520 284 514 c 268 508 253 500 238 490 c 223 480 210 470 197 458 c 184 446 174 435 166 424 c 155 423 147 425 144 432 c 141 439 140 447 138 456 c 136 465 133 473 130 480 c 127 487 121 491 111 491 c 92 491 77 483 64 468 c 51 453 41 438 33 424 c 34 391 35 346 35 290 c 34 272 34 254 34 235 c 33 179 29 125 22 73 c 13 71 9 66 9 57 c h"],"o":[395,"138 226 m 138 262 144 296 156 329 c 168 362 191 390 224 413 c 251 400 264 382 265 359 c 265 348 266 338 266 330 c 266 318 l 266 308 265 301 265 296 c 263 272 261 255 259 245 c 256 224 250 206 241 191 c 238 183 232 171 220 156 c 208 141 200 130 195 123 c 194 121 192 118 190 116 c 188 114 186 113 185 113 c 172 113 163 117 156 126 c 149 135 144 145 142 157 c 140 169 138 181 138 194 c h 15 163 m 15 147 17 130 20 111 c 23 92 28 75 36 58 c 44 41 55 27 68 16 c 81 5 97 0 118 0 c 138 0 157 4 174 13 c 191 22 206 32 220 45 c 234 58 248 72 260 88 c 272 104 285 120 298 135 c 307 146 316 155 323 160 c 330 165 338 176 344 191 c 344 193 344 198 346 207 c 348 216 352 226 354 236 c 360 266 l 362 276 365 281 366 283 c 366 288 l 366 293 l 366 315 l 365 320 365 327 366 335 c 367 339 366 342 366 344 c 365 347 366 349 366 350 c 367 354 366 358 366 361 c 366 382 363 406 356 432 c 348 461 335 486 318 506 c 313 512 303 516 289 517 c 275 518 265 519 258 519 c 239 519 222 515 208 508 c 194 501 182 493 170 482 c 158 471 147 461 136 450 c 125 439 114 426 103 412 c 94 404 89 399 88 396 c 78 376 l 77 374 73 368 68 358 c 63 348 57 340 52 332 c 47 324 43 317 40 311 c 37 306 36 300 38 292 c 37 291 35 286 32 280 c 29 274 27 270 27 269 c 22 250 18 233 17 216 c 16 199 15 182 15 163 c h"],"p":[544,"332 396 m 335 396 342 395 354 394 c 366 393 375 392 380 391 c 397 384 406 370 408 350 c 408 347 l 408 339 407 318 404 283 c 404 273 399 254 386 227 c 385 225 373 214 352 195 c 336 181 317 166 294 150 c 258 125 227 113 202 113 c 194 113 187 114 180 117 c 160 125 l 153 136 151 145 151 151 c 151 166 l 151 169 153 183 158 209 c 172 271 l 174 277 177 285 182 295 c 189 308 193 317 196 323 c 216 348 l 225 361 233 368 242 371 c 253 374 262 377 268 380 c 273 383 278 386 282 391 c 283 392 289 393 302 394 c 315 395 325 396 332 396 c h 24 -151 m 8 -207 0 -244 0 -262 c 0 -268 l 11 -270 21 -270 30 -270 c 51 -270 66 -266 74 -257 c 101 -228 114 -212 112 -207 c 120 -190 124 -179 124 -176 c 124 -158 125 -148 128 -146 c 132 -127 l 136 -110 l 136 -109 137 -106 139 -100 c 141 -94 144 -78 148 -55 c 152 -32 155 -14 158 0 c 161 14 163 22 164 23 c 165 24 171 22 179 16 c 187 10 196 6 204 7 c 212 8 221 9 232 10 c 243 11 249 12 250 12 c 252 15 273 24 312 40 c 351 56 371 63 372 64 c 389 79 415 105 448 143 c 477 176 497 207 510 236 c 511 239 512 250 514 267 c 516 284 518 294 518 296 c 518 307 l 518 312 517 318 518 325 c 518 348 l 518 366 l 518 406 l 518 434 l 518 437 515 444 512 454 c 509 464 507 469 506 470 c 504 471 501 474 494 477 c 474 488 l 466 492 457 496 449 500 c 441 504 435 506 432 508 c 422 508 l 360 508 l 341 508 323 503 304 492 c 288 487 277 483 272 479 c 254 464 l 253 464 245 458 228 445 c 227 446 216 433 196 408 c 195 407 193 407 188 408 c 185 409 l 185 412 183 424 180 445 c 176 466 173 479 172 482 c 171 484 169 487 166 490 c 163 493 161 494 160 494 c 142 494 124 485 106 468 c 88 451 77 435 72 421 c 72 406 l 72 378 l 72 350 l 72 334 l 72 325 71 314 70 300 c 69 286 67 274 65 261 c 63 248 62 236 61 226 c 60 216 60 211 60 210 c 46 200 l 46 176 l 45 160 43 141 41 120 c 39 99 38 76 37 54 c 36 32 35 14 34 0 c 34 -16 l 34 -44 l 34 -72 l 34 -88 l 34 -110 30 -131 24 -151 c h"],"q":[482,"140 208 m 140 249 147 282 162 306 c 177 330 202 352 235 371 c 237 372 238 373 239 373 c 242 373 l 248 372 251 372 251 371 c 253 371 258 368 266 364 c 274 360 280 358 282 357 c 282 355 282 349 283 338 c 284 327 284 320 284 317 c 284 307 284 291 285 270 c 285 262 l 286 243 281 223 271 204 c 260 181 243 162 222 145 c 201 128 187 120 180 120 c 175 122 l 161 139 152 153 147 164 c 142 175 140 189 140 208 c h 275 28 m 275 10 272 -4 267 -13 c 267 -14 265 -32 260 -69 c 259 -72 256 -85 249 -108 c 246 -116 244 -124 243 -131 c 239 -157 l 238 -166 236 -172 235 -177 c 235 -180 234 -187 232 -198 c 231 -203 231 -219 231 -246 c 231 -254 l 231 -261 l 239 -270 l 243 -273 246 -275 247 -275 c 254 -277 l 259 -277 l 271 -275 l 274 -274 278 -272 282 -269 c 286 -266 290 -264 290 -261 c 290 -258 297 -254 310 -248 c 323 -242 331 -237 334 -234 c 345 -225 360 -217 378 -210 c 396 -203 412 -194 427 -184 c 442 -174 454 -164 464 -151 c 474 -138 478 -123 478 -104 c 461 -104 l 453 -104 444 -103 435 -102 c 426 -101 416 -102 407 -103 c 398 -104 391 -105 388 -105 c 388 -113 378 -117 357 -117 c 357 -114 362 -94 371 -59 c 374 -44 377 -33 379 -26 c 383 -12 388 0 393 10 c 394 13 395 22 396 37 c 401 79 l 402 95 404 110 406 124 c 408 138 409 147 409 152 c 410 163 412 182 413 209 c 418 294 l 420 323 422 351 423 378 c 424 405 424 424 424 435 c 415 466 406 490 394 506 c 382 522 358 531 322 531 c 293 531 269 526 248 516 c 227 506 207 491 190 474 c 173 457 158 440 144 422 c 130 404 115 385 99 366 c 98 363 92 352 81 331 c 70 310 63 299 61 297 c 46 267 35 237 27 208 c 19 179 15 148 15 113 c 15 98 16 82 17 66 c 18 50 22 39 27 30 c 34 21 42 13 51 8 c 68 -2 81 -7 89 -8 c 103 -8 l 116 -8 131 -7 148 -4 c 163 -1 176 4 187 12 c 198 20 207 27 215 36 c 231 53 241 62 245 62 c 255 70 264 74 271 74 c 276 74 280 73 283 70 c 284 69 285 67 284 65 c 278 45 275 33 275 28 c h"],"r":[433,"16 18 m 18 9 22 3 28 2 c 34 1 39 0 46 0 c 66 0 84 7 100 21 c 116 35 129 49 142 64 c 141 70 140 81 140 96 c 140 111 139 126 139 143 c 139 160 140 175 140 190 c 140 205 141 216 142 222 c 142 227 143 234 144 244 c 145 254 146 263 148 273 c 150 283 152 292 154 300 c 156 308 157 313 158 314 c 159 315 162 319 168 326 c 174 333 182 340 190 349 c 198 358 207 368 216 380 c 225 392 233 399 239 404 c 242 405 246 408 254 412 c 262 416 268 418 271 419 c 272 419 276 420 282 422 c 288 424 295 426 302 428 c 309 430 316 431 323 434 c 330 437 334 440 335 441 c 347 437 356 438 363 444 c 370 450 378 458 387 469 c 393 472 400 478 409 487 c 418 496 425 502 431 504 c 430 511 426 516 420 518 c 414 520 407 522 400 522 c 379 522 l 372 522 369 521 368 521 c 344 521 313 516 276 506 c 257 501 232 481 201 448 c 194 448 l 182 447 175 452 174 461 c 171 500 l 166 513 163 520 162 523 c 160 530 158 533 155 533 c 154 533 153 532 152 532 c 150 532 l 146 532 l 119 522 98 512 86 502 c 74 492 65 478 60 462 c 55 446 52 428 52 411 c 52 394 49 372 46 345 c 46 342 44 332 41 315 c 38 298 34 280 31 260 c 28 240 24 222 21 205 c 18 188 16 178 16 173 c 16 162 l 16 155 16 148 15 140 c 14 132 14 124 14 115 c 14 95 l 14 78 l 14 70 14 63 15 55 c 16 47 16 39 16 32 c h"],"s":[388,"128 236 m 188 208 l 204 199 214 194 217 193 c 220 192 225 188 234 179 c 207 130 l 199 123 192 118 188 116 c 184 114 180 114 177 113 c 170 110 160 109 149 109 c 148 109 146 109 146 110 c 146 111 145 111 144 111 c 139 111 135 111 131 112 c 127 113 124 116 122 122 c 118 123 113 124 108 126 c 103 128 99 128 97 128 c 91 129 86 129 82 129 c 73 129 68 128 65 125 c 61 121 54 116 45 109 c 42 106 37 103 32 99 c 27 95 23 92 20 91 c 17 90 14 88 12 86 c 11 84 9 82 8 81 c 1 34 l 6 32 12 29 19 24 c 26 19 32 16 37 13 c 48 11 56 8 62 6 c 68 4 77 2 88 0 c 126 0 l 154 0 169 2 171 6 c 182 8 192 12 199 18 c 206 24 212 29 215 31 c 218 32 224 35 233 40 c 242 45 247 49 248 50 c 249 52 251 53 253 54 c 262 59 l 264 60 l 270 63 l 270 64 275 67 286 74 c 287 75 293 79 305 86 c 310 89 314 92 316 94 c 319 100 321 106 323 113 c 325 119 328 124 330 129 c 332 134 336 137 342 139 c 344 155 346 170 349 184 c 352 198 354 213 356 229 c 357 230 354 235 346 246 c 338 257 331 264 325 269 c 324 270 320 273 314 276 c 308 279 299 283 290 288 c 285 290 281 293 276 296 c 271 299 267 301 264 303 c 263 305 262 306 262 307 c 261 308 260 309 260 310 c 250 313 l 244 316 237 319 230 320 c 222 321 217 324 215 329 c 214 333 l 210 334 202 336 192 340 c 182 344 174 349 168 352 c 171 375 l 176 393 l 177 408 184 416 197 416 c 200 416 203 416 206 415 c 204 415 l 212 414 219 410 224 404 c 229 398 235 392 241 385 c 242 384 244 383 246 382 c 248 381 253 380 260 378 c 271 378 l 280 379 288 379 296 379 c 319 390 l 332 395 344 401 357 407 c 361 416 363 427 363 440 c 363 445 363 451 362 457 c 360 475 344 487 315 494 c 313 495 295 502 262 517 c 257 519 240 521 210 524 c 207 522 203 520 198 518 c 193 516 188 515 183 514 c 168 511 l 163 510 159 509 156 507 c 154 507 150 506 143 502 c 136 498 133 495 132 494 c 126 491 116 484 102 473 c 99 471 91 464 77 451 c 58 434 48 411 48 380 c 48 371 49 363 50 354 c 50 331 l 57 302 l 60 299 65 293 70 282 c 75 271 77 265 78 264 c 94 254 l 99 251 110 245 128 236 c h"],"t":[427,"12 426 m 15 426 24 425 38 424 c 52 423 62 421 65 420 c 68 419 71 418 75 414 c 79 410 81 407 81 405 c 81 84 l 81 81 82 75 84 67 c 86 59 90 51 94 42 c 98 33 100 25 104 17 c 108 9 111 4 114 2 c 115 2 124 0 140 -4 c 156 -8 169 -11 178 -13 c 187 -13 l 194 -13 l 196 -12 201 -9 210 -6 c 219 -3 225 0 227 2 c 228 3 231 6 235 11 c 239 16 241 18 242 18 c 253 25 265 33 280 41 c 295 49 311 58 328 70 c 345 82 360 95 373 109 c 386 123 392 139 392 156 c 392 165 l 377 159 364 152 354 144 c 344 136 334 129 324 122 c 314 115 304 109 293 104 c 282 99 270 97 255 97 c 252 97 247 97 240 98 c 233 99 229 99 227 100 c 224 102 220 108 216 116 c 212 124 210 129 209 131 c 209 132 209 138 208 148 c 207 158 206 168 204 180 c 198 216 l 196 228 195 237 194 244 c 194 252 l 194 275 196 300 202 328 c 208 356 216 382 227 405 c 236 404 244 404 253 404 c 262 404 285 407 320 413 c 355 420 385 439 408 468 c 408 475 l 408 478 409 481 409 483 c 409 490 408 498 406 504 c 404 510 400 515 392 518 c 386 517 377 516 365 516 c 353 516 340 515 327 515 c 314 515 301 516 289 516 c 277 516 269 517 264 518 c 257 523 249 528 242 533 c 231 542 226 550 226 559 c 227 561 227 563 227 564 c 242 708 l 251 711 257 716 258 722 c 259 728 260 734 260 741 c 260 753 256 764 248 774 c 240 784 231 790 218 790 c 211 790 203 787 194 780 c 185 773 176 764 167 754 c 158 744 151 734 144 722 c 137 710 132 701 129 693 c 128 687 127 676 124 660 c 121 644 117 629 114 612 c 109 587 108 586 104 564 c 101 549 100 539 99 533 c 92 523 84 514 74 508 c 64 502 54 495 45 488 c 36 481 28 473 22 464 c 16 455 12 442 12 426 c h"],"u":[418,"56 450 m 54 443 49 416 42 369 c 31 301 25 257 23 236 c 12 131 7 68 7 47 c 8 42 8 40 8 39 c 13 28 22 17 34 8 c 65 1 95 -3 124 -3 c 139 -3 155 -2 170 0 c 210 6 l 219 8 236 13 262 22 c 271 25 281 31 292 39 c 307 50 315 55 317 56 c 318 57 323 63 333 75 c 336 79 338 84 342 92 c 346 100 348 105 349 107 c 356 132 360 147 361 154 c 363 162 365 170 366 178 c 372 202 l 374 210 374 214 374 216 c 376 227 376 226 381 254 c 384 272 387 292 389 313 c 391 334 393 353 396 372 c 404 436 l 404 448 l 404 475 402 492 398 498 c 391 499 385 500 380 500 c 371 500 364 498 359 494 c 347 485 340 480 339 479 c 328 467 319 459 313 455 c 310 453 308 441 306 419 c 300 374 l 297 361 292 323 286 261 c 283 230 276 204 265 181 c 262 165 248 147 222 127 c 207 115 187 109 164 109 c 156 109 l 153 109 l 134 109 124 115 123 126 c 122 137 122 148 122 158 c 122 173 123 188 125 201 c 141 295 l 144 312 146 326 147 337 c 148 348 151 357 155 364 c 156 373 158 387 162 407 c 169 443 l 183 478 l 180 496 170 505 154 505 c 152 505 l 150 504 137 502 112 499 c 99 492 86 486 73 479 c 65 472 59 462 56 450 c h"],"v":[405,"22 238 m 38 21 l 47 12 55 5 60 2 c 65 -1 72 -2 81 -2 c 91 -2 l 116 9 136 20 150 32 c 164 44 175 58 183 74 c 191 90 198 106 204 124 c 210 142 220 162 233 184 c 235 186 236 186 240 190 c 243 193 244 195 244 196 c 245 197 247 200 250 206 c 253 212 256 219 260 226 c 264 233 266 240 270 246 c 274 252 276 257 277 260 c 278 261 280 264 282 270 c 284 276 285 282 288 288 c 291 294 293 299 295 305 c 297 311 298 314 299 315 c 305 327 313 340 324 354 c 335 368 347 383 358 397 c 369 411 379 425 389 439 c 399 453 406 466 409 479 c 410 482 411 490 412 503 c 413 516 414 523 414 525 c 389 525 370 520 355 510 c 340 500 328 486 317 470 c 306 454 296 440 288 425 c 280 410 270 395 259 379 c 256 378 252 372 246 361 c 240 350 236 345 235 344 c 234 341 231 335 225 326 c 219 317 212 306 206 294 c 200 282 195 270 190 259 c 185 248 181 241 180 239 c 177 237 173 233 168 228 c 157 217 l 156 223 155 234 152 250 c 149 266 147 277 147 283 c 146 291 144 307 142 330 c 140 353 139 377 136 402 c 133 427 130 451 128 474 c 126 497 126 513 125 522 c 81 522 l 15 456 l 15 413 l 15 354 17 296 22 238 c h"],"w":[613,"296 71 m 301 68 305 63 308 56 c 311 49 315 40 318 30 c 321 20 324 12 327 2 c 330 -8 335 -16 341 -22 c 348 -11 357 -3 368 2 c 379 7 391 12 402 17 c 413 22 424 28 434 36 c 444 44 453 55 459 71 c 468 95 476 119 484 142 c 492 165 503 188 517 210 c 518 212 519 216 522 221 c 525 226 528 230 529 232 c 530 237 532 246 537 259 c 542 272 547 287 552 302 c 557 317 562 330 566 344 c 570 358 573 368 575 373 c 586 383 l 589 396 l 592 404 594 414 596 425 c 598 436 601 448 604 460 c 607 472 609 481 610 489 c 610 501 l 609 516 602 523 587 523 c 580 523 574 523 568 522 c 562 521 556 517 551 512 c 528 489 514 468 506 448 c 498 428 490 403 482 373 c 481 367 478 358 475 346 c 472 334 468 321 464 308 c 460 295 458 282 454 270 c 450 258 448 250 447 245 c 438 239 430 228 424 214 c 418 200 414 191 413 188 c 412 197 410 214 408 238 c 406 262 404 287 401 314 c 398 341 396 368 393 392 c 390 416 389 433 388 442 c 386 463 383 480 380 493 c 377 506 364 513 341 513 c 324 513 306 500 288 474 c 270 448 253 417 236 382 c 219 347 204 313 190 280 c 176 247 165 224 156 210 c 156 209 155 205 152 198 c 149 191 147 188 146 188 c 143 185 140 185 136 188 c 132 191 129 192 128 192 c 128 512 l 86 512 l 17 442 l 17 94 l 24 90 29 84 32 74 c 35 64 38 53 40 42 c 42 31 45 22 48 13 c 51 4 58 0 69 0 c 92 0 111 6 126 19 c 141 32 154 47 166 66 c 178 85 189 104 198 124 c 207 144 216 161 227 175 c 232 180 l 233 183 235 184 236 185 c 237 186 237 187 237 188 c 238 191 241 196 245 204 c 249 212 252 219 256 228 c 260 237 263 244 266 252 c 269 260 271 266 272 269 c 274 263 277 252 280 238 c 283 224 284 215 284 210 c 285 204 287 195 288 182 c 289 169 291 155 292 140 c 293 125 293 111 294 98 c 295 85 296 76 296 71 c h"],"x":[445,"-3 21 m -3 16 l -3 7 2 2 10 0 c 18 -2 25 -2 31 -2 c 45 -2 57 1 67 8 c 77 15 86 24 94 33 c 102 42 112 51 120 59 c 128 67 138 73 151 76 c 162 63 176 49 192 34 c 208 19 223 7 239 -2 c 243 -2 l 257 -2 272 1 289 8 c 306 15 320 23 334 33 c 348 43 360 56 369 70 c 378 84 383 98 383 113 c 383 120 383 126 382 132 c 381 138 375 142 366 142 c 358 142 351 140 346 136 c 341 132 334 130 326 130 c 319 130 311 136 304 146 c 297 156 290 167 284 180 c 278 193 272 205 267 218 c 262 231 260 241 260 246 c 260 249 262 256 268 265 c 274 274 280 284 288 296 c 296 308 303 320 310 330 c 317 340 323 347 326 350 c 337 365 350 380 366 394 c 382 408 395 422 404 438 c 404 439 407 447 413 461 c 419 475 423 486 425 493 c 426 495 428 501 431 510 c 434 519 436 524 437 527 c 392 527 l 382 519 l 376 513 369 506 361 497 c 353 488 345 479 336 470 c 315 449 l 302 436 289 421 274 402 c 259 383 247 366 239 350 c 239 355 237 362 234 372 c 231 382 228 394 225 406 c 222 418 218 428 214 438 c 210 448 208 456 207 459 c 206 463 202 467 197 472 c 192 477 186 483 180 490 c 174 497 169 502 163 506 c 157 510 153 514 151 515 c 150 515 147 515 143 516 c 139 517 136 517 135 517 c 126 517 115 514 102 506 c 89 498 76 488 64 478 c 52 468 41 457 32 445 c 23 433 19 422 19 411 c 19 409 21 407 26 404 c 31 401 36 398 42 396 c 48 394 55 391 62 388 c 69 385 73 384 75 383 c 83 356 90 327 97 296 c 104 265 107 236 107 208 c 107 187 102 173 94 165 c 86 157 76 146 64 132 c 51 115 39 97 28 76 c 17 55 6 37 -3 21 c h"],"y":[442,"1 -273 m 31 -275 l 42 -274 52 -273 62 -272 c 72 -271 84 -263 99 -248 c 121 -227 l 127 -220 137 -210 150 -199 c 234 -129 l 260 -107 273 -96 274 -97 c 279 -92 287 -75 296 -46 c 301 -32 303 -19 303 -7 c 303 -3 303 1 302 4 c 333 83 l 351 130 l 363 177 369 203 370 208 c 370 213 373 224 378 241 c 398 304 410 346 414 365 c 417 366 418 373 417 386 c 417 397 l 417 406 418 415 420 424 c 424 443 426 455 427 459 c 429 471 430 479 430 482 c 430 493 428 499 424 501 c 420 503 412 504 403 504 c 394 504 387 501 380 496 c 373 491 367 484 362 476 c 346 452 l 341 444 334 438 327 433 c 278 260 l 268 248 l 267 245 266 239 264 230 c 258 203 l 256 194 255 184 252 176 c 249 168 247 162 245 159 c 245 157 244 152 242 144 c 240 136 237 131 236 128 c 235 128 233 132 229 140 c 225 148 221 157 217 168 c 213 179 208 189 204 198 c 200 207 198 214 197 217 c 197 219 196 225 194 234 c 192 243 187 260 178 283 c 169 306 164 324 163 336 c 162 347 158 357 153 366 c 150 381 143 401 134 425 c 127 444 123 453 122 454 c 114 466 l 111 474 107 484 103 497 c 99 510 91 516 78 516 c 69 516 60 512 52 506 c 44 500 37 492 31 483 c 25 474 21 464 18 454 c 15 444 13 435 13 427 c 13 416 l 13 401 15 393 18 391 c 29 333 50 273 79 212 c 108 151 133 95 153 44 c 153 39 155 34 159 27 c 166 15 l 167 12 170 10 174 8 c 178 6 181 4 183 4 c 183 3 183 -1 184 -8 c 185 -15 185 -19 185 -22 c 185 -33 185 -42 184 -46 c 183 -50 180 -55 175 -61 c 158 -77 150 -85 149 -86 c 126 -102 111 -116 104 -129 c 103 -129 90 -142 65 -168 c -5 -229 l -11 -244 l -10 -259 l h"],"z":[438,"46 397 m 263 397 l 262 392 258 382 249 366 c 240 350 231 335 220 318 c 209 301 198 284 188 268 c 178 252 170 243 167 238 c 162 232 147 213 122 181 c 104 158 87 135 71 111 c 55 87 40 62 28 38 c 16 14 10 -7 10 -26 c 13 -26 18 -26 26 -25 c 34 -24 40 -24 42 -24 c 52 -24 70 -23 98 -22 c 126 -21 155 -20 186 -18 c 217 -16 246 -15 274 -14 c 302 -13 320 -11 331 -10 c 342 3 353 13 365 21 c 377 29 388 37 398 45 c 408 53 416 63 422 74 c 428 85 432 101 432 120 c 194 120 l 199 141 207 162 218 182 c 229 202 241 220 254 238 c 267 256 280 274 294 292 c 308 310 320 329 331 349 c 333 352 336 358 341 365 c 346 372 350 380 355 388 c 360 396 364 402 368 408 c 372 414 373 417 373 418 c 382 429 394 441 408 452 c 422 463 430 477 430 494 c 430 498 l 428 501 l 427 502 425 505 422 510 c 419 513 417 515 416 515 c 121 515 l 110 515 99 510 89 501 c 80 492 72 481 66 468 c 60 455 56 442 52 429 c 48 416 46 405 46 397 c h"],"{":[332,"256 -47 m 261 -47 265 -47 269 -48 c 278 -48 284 -47 287 -44 c 277 -29 l 280 -24 275 -15 264 -3 c 239 12 l 239 14 231 23 216 38 c 195 58 l 190 64 185 73 181 85 c 178 94 176 103 175 111 c 176 112 176 121 177 140 c 178 165 178 178 178 181 c 175 208 l 176 211 178 227 183 254 c 186 276 188 290 189 295 c 190 311 191 321 190 326 c 189 334 186 343 181 352 c 179 357 174 363 166 372 c 148 390 l 141 398 138 403 139 404 c 160 416 l 169 421 177 425 185 430 c 194 437 199 442 201 445 c 204 450 206 460 208 475 c 210 485 211 493 211 500 c 210 503 210 505 210 507 c 210 510 207 522 200 544 c 193 565 190 576 189 576 c 188 579 187 587 186 602 c 184 619 183 630 183 637 c 182 651 182 659 183 661 c 200 687 l 215 711 l 222 722 227 730 231 733 c 239 740 246 745 253 748 c 258 750 266 751 276 752 c 282 753 289 752 297 751 c 298 748 302 746 309 747 c 316 748 320 750 320 753 c 320 758 316 764 308 770 c 305 772 298 774 288 777 c 277 780 268 782 261 782 c 252 781 243 780 233 778 c 224 775 216 773 208 770 c 192 766 l 187 763 179 758 170 751 c 163 744 156 738 150 731 c 145 724 139 717 134 710 c 127 711 120 705 113 693 c 109 687 105 676 102 660 c 101 653 101 644 101 632 c 101 631 102 618 104 591 c 106 551 l 109 538 112 529 117 524 c 120 513 121 505 121 498 c 121 494 121 491 120 489 c 119 482 114 473 105 461 c 101 456 95 450 87 443 c 78 436 69 429 58 423 c 57 423 l 51 423 42 419 29 410 c 15 401 8 395 8 392 c 8 391 19 383 40 369 c 55 361 63 356 65 355 c 80 344 90 335 94 329 c 107 310 113 293 113 278 c 113 274 112 259 110 234 c 108 224 107 212 106 198 c 104 143 l 101 140 99 123 99 91 c 100 73 101 61 104 56 c 139 24 l 138 23 138 22 138 21 c 139 12 147 2 162 -11 c 170 -18 188 -26 215 -37 c 230 -42 243 -46 256 -47 c h"],"|":[148,"118 752 m 115 770 112 781 109 784 c 108 785 101 786 87 787 c 78 788 73 789 71 789 c 68 788 60 787 49 785 c 42 784 37 783 34 782 c 27 781 24 779 23 778 c 22 775 21 769 21 761 c 21 761 23 705 23 705 c 23 654 l 22 653 22 636 21 601 c 21 592 20 583 20 575 c 20 564 l 20 553 21 543 21 536 c 27 476 l 27 427 l 24 424 22 407 21 375 c 25 324 l 24 323 23 310 22 284 c 21 276 20 247 19 197 c 18 165 18 148 18 146 c 22 77 l 22 75 l 22 68 23 50 25 21 c 26 0 27 -12 28 -13 c 34 -30 41 -40 48 -43 c 95 -42 l 96 -43 99 -44 103 -44 c 107 -44 113 -43 120 -42 c 126 -41 129 -39 130 -36 c 130 8 l 131 9 130 12 130 20 c 130 53 l 127 110 l 125 176 l 127 177 128 204 129 257 c 129 296 l 129 325 l 124 378 l 121 458 l 123 460 124 484 124 531 c 124 531 121 618 121 618 c 121 671 l 122 672 122 676 122 683 c 122 690 122 701 121 715 c 120 732 119 744 118 752 c h"],"}":[332,"80 -37 m 93 -36 106 -32 121 -27 c 142 -19 160 -10 174 -1 c 187 7 199 17 208 28 c 219 41 227 53 232 66 c 235 74 237 86 237 101 c 237 133 235 150 232 153 c 229 208 l 228 223 227 235 226 245 c 224 270 223 285 223 288 c 223 303 229 320 241 339 c 245 345 255 354 270 365 c 296 378 l 317 393 328 401 328 402 c 328 405 321 411 307 420 c 293 429 283 434 278 434 c 267 440 258 446 249 453 c 241 460 235 466 230 472 c 221 484 216 493 215 499 c 214 501 214 504 214 507 c 214 514 215 523 218 534 c 223 539 226 549 229 562 c 232 601 l 234 628 235 641 235 642 c 235 654 234 663 233 669 c 230 681 227 692 223 703 c 221 708 217 713 210 720 c 208 722 202 727 193 735 c 182 744 175 750 172 752 c 160 759 153 763 150 764 c 136 773 128 778 127 779 c 119 784 111 787 103 789 c 94 791 86 792 79 792 c 75 792 l 68 791 59 790 48 787 c 38 784 31 781 28 779 c 20 774 16 769 16 764 c 15 760 19 757 26 756 c 33 756 38 758 39 761 c 46 762 53 763 60 763 c 70 762 78 761 83 758 c 90 755 97 750 104 743 c 108 739 114 732 121 721 c 136 697 l 153 671 l 154 668 154 660 153 646 c 152 640 151 629 150 612 c 148 597 147 588 147 586 c 146 586 143 575 136 554 c 129 532 125 520 125 517 c 125 509 l 125 502 126 494 127 485 c 130 470 132 460 135 455 c 136 451 142 446 151 439 c 160 435 168 431 176 426 c 197 414 l 198 413 195 408 188 400 c 169 382 l 161 373 156 367 154 362 c 149 353 146 344 145 336 c 145 331 146 321 147 306 c 148 301 150 287 153 264 c 158 237 161 222 161 219 c 157 191 l 157 188 158 175 159 150 c 161 121 l 160 113 157 104 154 95 c 150 83 146 74 141 68 c 119 48 l 104 32 97 23 97 22 c 72 7 l 61 -5 57 -14 59 -19 c 49 -34 l 52 -37 57 -38 66 -38 c 71 -38 75 -38 80 -37 c h"],"~":[533,"72 423 m 77 424 79 429 79 438 c 79 450 74 469 65 496 c 64 498 63 500 63 502 c 63 512 72 527 88 546 c 92 551 102 555 117 558 c 124 559 132 559 141 558 c 149 557 160 553 174 548 c 190 543 201 538 208 534 c 209 533 217 527 231 515 c 255 499 271 489 280 485 c 306 474 330 466 353 461 c 368 458 382 456 396 456 c 402 456 408 456 413 457 c 438 460 458 465 472 474 c 481 480 492 493 506 514 c 507 515 511 525 518 544 c 525 563 528 573 528 574 c 529 578 529 584 529 590 c 529 596 529 603 528 612 c 527 624 525 642 521 666 c 518 679 516 688 514 693 c 513 694 513 695 512 695 c 511 695 510 687 510 671 c 510 662 504 647 491 628 c 480 611 469 598 457 588 c 440 574 426 566 413 563 c 408 562 403 562 397 562 c 386 562 371 564 354 567 c 339 569 322 575 301 584 c 294 587 282 594 265 605 c 243 620 231 629 229 630 c 212 640 199 647 190 651 c 167 661 150 667 137 670 c 126 673 116 674 107 674 c 101 674 96 673 91 672 c 72 667 57 658 48 647 c 30 624 17 598 8 567 c 5 557 3 546 3 536 c 3 526 5 516 8 505 c 22 450 41 423 66 423 c h"],"\u266d":[333,"106 568 m 106 569 105 579 104 598 c 103 617 103 628 103 633 c 103 638 103 648 102 664 c 101 680 99 692 98 700 c 93 730 l 91 742 89 753 87 762 c 84 773 79 780 70 785 c 65 788 61 789 56 789 c 52 789 48 788 43 786 c 34 783 27 776 22 766 c 17 756 13 744 12 733 c 11 722 10 710 9 697 c 9 686 l 9 678 9 671 10 666 c 10 662 l 11 624 15 562 22 476 c 29 390 32 325 33 279 c 34 274 33 265 32 252 c 31 239 31 226 31 215 c 31 204 32 192 34 180 c 36 168 39 159 45 152 c 50 146 56 143 65 143 c 69 143 l 78 143 87 146 96 150 c 105 154 115 161 124 170 c 133 179 140 186 145 192 c 150 198 157 208 166 220 c 180 238 180 238 183 242 c 199 263 213 283 226 302 c 239 321 252 343 266 367 c 280 391 293 415 302 440 c 311 465 316 488 318 509 c 319 512 319 514 319 517 c 319 533 315 549 306 565 c 295 584 281 598 263 609 c 247 618 231 623 216 623 c 208 623 l 196 622 185 618 174 612 c 163 606 150 599 136 588 c 122 577 111 571 106 568 c h 104 418 m 107 427 113 442 121 461 c 136 495 156 512 179 512 c 184 512 188 511 193 510 c 214 505 225 492 225 471 c 225 452 218 429 204 402 c 191 377 181 360 172 352 c 131 321 l 130 323 127 326 122 331 c 117 336 115 341 114 346 c 105 358 l 102 385 l h"],"\u266f":[467,"182 585 m 182 592 183 606 184 628 c 185 644 185 659 185 672 c 185 688 l 184 705 182 719 177 729 c 170 742 160 749 147 749 c 147 748 147 748 146 748 c 132 747 121 741 112 729 c 105 718 101 706 99 691 c 98 682 98 674 98 667 c 98 661 98 655 99 650 c 100 641 100 632 100 622 c 100 609 l 99 594 97 581 93 570 c 90 564 84 557 76 550 c 68 543 60 538 52 532 c 44 526 37 519 32 511 c 27 503 25 495 27 488 c 29 483 32 480 35 477 c 39 474 44 473 48 472 c 52 471 57 471 64 472 c 71 473 76 473 80 474 c 84 475 88 477 93 478 c 96 479 97 479 98 479 c 101 464 102 452 102 442 c 102 432 100 423 97 416 c 94 409 89 403 84 398 c 79 393 74 388 68 383 c 62 378 54 372 48 368 c 42 364 36 358 30 351 c 24 344 19 335 15 325 c 14 321 13 317 13 314 c 13 309 14 305 17 302 c 22 295 28 291 36 288 c 44 285 52 284 60 284 c 65 284 74 285 86 286 c 98 287 106 288 112 288 c 111 277 110 267 110 258 c 111 244 112 232 115 222 c 120 201 130 191 144 191 c 146 191 l 161 192 174 203 185 222 c 196 241 202 263 202 286 c 202 299 200 312 197 326 c 250 349 l 265 341 l 265 280 l 267 264 l 271 237 279 217 292 206 c 309 199 l 310 199 l 322 199 333 211 345 234 c 352 249 355 271 355 300 c 355 329 358 350 362 363 c 365 369 368 376 373 384 c 378 392 382 399 387 406 c 392 413 396 420 400 427 c 404 434 406 441 407 446 c 408 451 407 456 404 461 c 401 466 395 470 386 473 c 377 476 364 478 349 479 c 349 482 349 489 348 500 c 347 511 347 519 347 526 c 347 533 348 542 350 550 c 352 558 355 564 360 569 c 365 574 373 578 382 582 c 391 586 400 588 408 590 c 416 592 422 594 430 599 c 438 604 444 610 447 617 c 451 625 453 632 453 637 c 453 640 l 453 655 441 663 417 663 c 412 663 407 663 402 662 c 378 659 358 654 341 646 c 336 667 334 690 334 715 c 333 717 333 719 333 721 c 332 744 326 763 315 777 c 308 786 301 791 294 791 c 285 790 275 782 265 767 c 258 756 253 743 250 729 c 249 720 248 711 248 702 c 249 699 249 695 249 692 c 250 683 250 673 250 663 c 250 657 l 250 646 249 635 246 626 c 243 617 236 609 226 602 c 216 595 201 589 182 585 c h 182 501 m 265 532 l 266 522 266 513 266 504 c 266 486 l 265 473 263 462 259 452 c 255 442 248 435 238 428 c 228 421 215 415 197 410 c h"],"\u266e":[342,"91 588 m 92 595 93 611 93 637 c 93 637 91 681 91 681 c 91 681 92 684 92 689 c 92 699 91 717 89 744 c 88 765 86 777 84 781 c 79 790 72 796 61 797 c 58 797 57 798 54 798 c 46 798 37 795 29 790 c 18 783 11 774 10 764 c 9 753 8 729 8 691 c 8 649 l 14 526 l 14 504 15 480 15 452 c 15 424 14 394 14 361 c 14 314 15 278 15 253 c 15 228 14 215 14 212 c 15 201 21 195 33 194 c 66 208 l 68 208 87 216 123 231 c 136 237 148 243 160 249 c 175 258 191 266 207 275 c 229 287 241 293 243 293 c 244 293 245 279 248 254 c 250 235 251 208 251 171 c 251 118 256 79 267 54 c 269 47 276 44 288 44 c 292 44 297 44 302 45 c 313 46 320 52 321 62 c 324 82 325 123 325 186 c 325 226 l 319 265 l 319 297 l 319 356 l 320 395 321 420 321 432 c 316 507 l 317 508 318 512 318 518 c 318 527 316 542 314 562 c 309 605 304 629 300 635 c 297 640 291 643 279 643 c 274 643 267 642 260 641 c 249 639 229 632 202 621 c 193 618 181 611 166 602 c 121 570 l 102 557 92 551 91 551 c 91 560 l h 93 451 m 152 476 l 191 500 l 231 523 l 231 522 232 509 233 482 c 233 482 237 442 237 442 c 237 442 233 391 233 391 c 232 391 l 228 391 216 386 196 377 c 145 349 l 86 330 l 87 372 l 90 373 92 384 93 405 c 94 419 95 430 95 438 c 95 446 94 450 93 451 c h"],"\u00b0":[266,"137 786 m 112 777 93 767 80 756 c 54 733 36 711 26 692 c 20 679 15 656 11 623 c 11 617 l 11 607 12 597 15 587 c 18 575 24 564 31 556 c 38 548 46 541 56 534 c 66 527 76 522 88 519 c 94 517 100 517 106 517 c 112 517 118 517 124 519 c 152 527 174 539 191 555 c 209 573 224 594 237 617 c 242 627 246 651 247 688 c 247 701 244 714 238 728 c 232 742 223 754 213 764 c 203 774 191 781 178 786 c 171 789 164 789 157 789 c 150 789 144 788 137 786 c h 119 708 m 130 716 139 720 147 720 c 155 720 161 716 166 707 c 179 686 183 679 183 667 c 183 640 171 617 147 598 c 133 594 121 592 112 592 c 102 592 95 594 91 599 c 80 614 75 627 75 639 c 75 642 75 644 76 647 c 83 675 98 695 119 708 c h"],"\u00f8":[385,"286 396 m 297 388 l 299 381 302 376 305 372 c 311 365 314 352 314 334 c 315 327 316 309 318 281 c 318 272 l 318 249 314 233 305 225 c 273 156 l 265 139 256 124 246 113 c 234 100 216 93 193 93 c 190 93 176 102 152 120 c 178 164 l 179 166 208 226 264 344 c 272 361 279 379 286 396 c h 21 190 m 21 175 24 156 29 132 c 34 108 42 84 53 62 c 55 57 57 52 60 49 c 31 -20 l 32 -21 35 -23 39 -27 c 48 -37 l 51 -40 54 -42 57 -43 c 59 -44 61 -44 63 -44 c 64 -45 66 -45 67 -44 c 71 -42 77 -40 86 -37 c 94 -35 101 -29 106 -18 c 108 -17 110 -15 112 -11 c 122 -16 133 -19 145 -19 c 158 -19 171 -18 182 -14 c 193 -10 204 -5 214 1 c 224 7 233 14 242 22 c 251 30 260 37 271 44 c 290 53 307 71 320 98 c 355 168 l 360 177 366 198 373 229 c 374 234 375 252 375 281 c 375 282 375 283 374 283 c 371 399 l 365 428 l 364 437 360 448 353 462 c 348 470 343 476 338 480 c 326 491 l 337 508 342 521 342 529 c 335 555 l 334 561 322 564 299 564 c 296 564 292 563 289 562 c 283 559 273 548 259 527 c 222 534 l 219 534 215 535 211 535 c 199 535 181 532 159 528 c 142 525 123 518 103 507 c 100 506 86 487 61 451 c 60 449 52 428 38 387 c 37 384 34 376 30 364 c 26 352 23 343 22 339 c 20 310 l 17 265 l 16 255 16 249 16 246 c 18 220 l 20 203 21 193 21 190 c h 114 221 m 113 224 112 230 111 238 c 110 246 109 254 108 263 c 107 272 106 280 105 288 c 104 296 104 301 104 304 c 104 308 104 315 105 325 c 106 335 107 345 108 356 c 109 367 110 378 114 386 c 118 394 120 400 121 404 c 122 405 122 408 123 413 c 123 418 125 422 128 425 c 138 434 l 141 437 144 438 145 439 c 146 440 151 442 161 447 c 171 452 177 454 180 454 c 182 453 192 453 210 453 c 227 453 l 115 184 l 113 194 112 202 112 209 c 113 214 113 218 114 221 c h"],"\u00d8":[523,"397 554 m 400 547 l 412 527 l 411 514 415 500 426 486 c 429 482 430 475 430 462 c 430 447 428 425 424 396 c 418 355 412 329 406 320 c 403 314 392 286 373 236 c 368 222 356 201 338 172 c 331 160 303 154 256 154 c 234 154 221 156 217 161 c 231 193 l 269 289 309 383 350 475 c 373 528 388 554 396 554 c h 17 288 m 17 267 20 241 28 208 c 36 175 47 142 62 111 c 65 104 68 98 71 93 c 20 -21 l 22 -22 26 -25 31 -31 c 43 -44 l 46 -47 50 -50 55 -53 c 57 -54 60 -55 64 -56 c 66 -56 68 -56 70 -55 c 75 -53 84 -50 96 -45 c 104 -42 118 -27 137 0 c 138 0 141 3 144 9 c 158 2 173 -2 190 -2 c 209 -2 225 1 240 6 c 255 11 271 16 288 21 c 305 26 319 34 332 45 c 355 64 371 74 381 74 c 408 88 428 115 443 154 c 466 213 478 246 480 252 c 491 281 499 308 504 334 c 508 357 509 378 509 398 c 509 414 l 508 417 l 496 568 l 484 611 l 480 626 474 638 467 648 c 455 664 449 674 449 678 c 441 706 l 448 717 452 727 453 738 c 443 775 l 441 784 424 788 393 788 c 388 788 384 787 379 785 c 362 778 351 763 346 740 c 297 758 l 286 762 273 764 258 764 c 243 764 227 762 209 758 c 185 753 159 743 131 729 c 126 726 107 700 72 650 c 69 647 59 617 41 562 c 39 557 35 546 30 530 c 25 513 22 501 20 496 c 19 489 17 476 16 455 c 12 393 l 11 384 11 375 11 367 c 11 354 12 342 13 330 c 16 305 17 291 17 288 c h 146 332 m 145 336 144 343 142 354 c 140 365 139 378 138 390 c 137 402 135 413 134 424 c 133 435 132 443 132 447 c 132 452 133 462 134 476 c 135 490 137 505 138 520 c 139 535 143 548 148 560 c 153 572 155 581 156 586 c 157 588 158 592 159 598 c 160 604 162 610 167 615 c 181 627 l 185 631 188 633 190 634 c 191 635 198 639 212 645 c 226 651 234 654 238 654 c 281 654 l 303 654 l 148 279 l 146 294 145 306 145 315 c 144 323 145 329 146 332 c h"]}},"Leland":{"upm":1000,"g":{"\ue260":[212,"120 155 m 70 155 41 124 36 118 c 40 439 l 40 447 34 453 26 453 c 14 453 l 6 453 0 447 0 439 c 5 -162 l 5 -170 11 -176 19 -176 c 21 -176 25 -175 27 -174 c 113 -131 203 -49 203 54 c 203 106 179 155 120 155 c h 33 -127 m 36 68 l 38 77 53 106 93 106 c 129 106 132 72 132 51 c 132 -38 99 -75 33 -127 c h"],"\ue261":[171,"166 183 m 164 185 161 186 157 186 c 155 185 l 155 185 154 185 154 185 c 28 150 l 28 325 l 0 325 l 0 -170 l 0 -181 9 -183 18 -183 c 144 -148 l 144 -323 l 171 -323 l 171 -157 171 1 171 172 c 171 176 169 181 166 183 c h 28 -97 m 28 67 l 144 100 l 144 -65 l h"],"\ue262":[244,"233 105 m 239 106 244 113 244 119 c 244 178 l 244 188 237 192 228 192 c 195 185 l 195 334 l 167 334 l 167 179 l 78 161 l 78 302 l 50 302 l 50 155 l 11 147 l 5 146 0 139 0 133 c 0 75 l 0 64 8 61 17 61 c 50 68 l 50 -97 l 11 -105 l 5 -106 0 -113 0 -119 c 0 -177 l 0 -188 8 -191 17 -191 c 50 -184 l 50 -333 l 78 -333 l 78 -178 l 167 -160 l 167 -301 l 195 -301 l 195 -154 l 233 -147 l 239 -146 244 -139 244 -133 c 244 -74 l 244 -64 237 -60 228 -60 c 195 -67 l 195 98 l h 78 74 m 167 92 l 167 -73 l 78 -92 l h"],"\ue263":[275,"86 -70 m 136 -22 l 139 -22 l 188 -70 l 188 -123 l 188 -131 194 -137 202 -137 c 261 -137 l 269 -137 275 -131 275 -123 c 275 -64 l 275 -56 269 -51 261 -51 c 208 -51 l 158 -1 l 158 1 l 208 51 l 261 51 l 269 51 275 57 275 65 c 275 124 l 275 132 269 138 261 138 c 202 138 l 194 138 188 132 188 124 c 188 71 l 139 21 l 136 21 l 86 71 l 86 124 l 86 132 81 138 73 138 c 14 138 l 6 138 0 132 0 124 c 0 65 l 0 57 6 51 14 51 c 67 51 l 116 2 l 116 -1 l 67 -51 l 14 -51 l 6 -51 0 -56 0 -64 c 0 -123 l 0 -131 6 -137 14 -137 c 73 -137 l 81 -137 86 -131 86 -123 c h"],"\ue264":[371,"288 155 m 238 155 209 125 204 119 c 208 439 l 208 447 202 453 194 453 c 182 453 l 174 453 168 447 168 439 c 171 138 l 158 148 142 155 120 155 c 70 155 41 124 36 118 c 40 439 l 40 447 34 453 26 453 c 14 453 l 6 453 0 447 0 439 c 5 -162 l 5 -170 11 -176 19 -176 c 21 -176 25 -174 27 -173 c 85 -144 136 -102 172 -48 c 173 -162 l 173 -170 179 -176 187 -176 c 189 -176 193 -174 195 -173 c 281 -130 371 -48 371 55 c 371 107 347 155 288 155 c h 33 -127 m 36 68 l 38 77 53 106 93 106 c 129 106 132 72 132 51 c 132 -38 99 -75 33 -127 c h 201 -127 m 204 68 l 206 77 221 106 261 106 c 297 106 300 72 300 51 c 300 -38 267 -75 201 -127 c h"],"\ue240":[289,"0 -227 m 0 -230 1 -236 8 -238 c 51 -252 137 -306 202 -417 c 220 -448 249 -491 249 -574 c 249 -646 231 -720 204 -792 c 202 -798 201 -803 201 -807 c 201 -814 205 -817 212 -817 c 218 -817 223 -813 227 -806 c 272 -726 289 -633 289 -542 c 284 -413 210 -318 210 -318 c 213 -318 118 -195 91 -153 c 54 -96 37 -39 35 -35 c 34 -32 25 4 25 4 c 24 8 19 12 13 12 c 6 12 0 6 0 -1 c h"],"\ue241":[309,"0 1 m 0 -6 6 -12 13 -12 c 18 -12 24 -8 25 -4 c 25 -3 34 32 35 35 c 36 39 45 77 81 136 c 120 201 180 248 230 318 c 280 388 309 454 309 542 c 309 633 289 709 235 806 c 232 813 226 817 220 817 c 218 817 216 817 215 816 c 210 814 208 810 208 804 c 208 801 209 797 211 792 c 251 699 267 646 267 574 c 267 491 238 448 220 417 c 155 306 50 252 8 238 c 1 236 0 230 0 227 c h"],"\ue242":[280,"0 -381 m 0 -384 8 -388 15 -391 c 41 -400 119 -450 179 -539 c 213 -590 221 -626 221 -660 c 221 -666 221 -671 220 -677 c 220 -701 213 -752 198 -792 c 197 -797 194 -803 194 -808 c 194 -812 196 -816 201 -819 c 203 -820 205 -820 206 -820 c 213 -820 217 -812 221 -806 c 239 -778 265 -724 265 -668 c 265 -639 263 -615 260 -594 c 271 -557 279 -520 279 -471 c 279 -419 265 -372 231 -327 c 184 -265 133 -214 95 -158 c 57 -103 29 0 29 0 c 27 7 26 12 15 12 c 3 12 0 7 0 0 c h 209 -473 m 182 -438 152 -406 103 -357 c 64 -318 46 -284 40 -258 c 38 -253 37 -246 36 -238 c 87 -239 152 -307 188 -354 c 227 -405 236 -446 236 -483 c 236 -493 235 -503 234 -513 c 226 -497 217 -484 209 -473 c h"],"\ue243":[309,"0 -10 m 0 -18 7 -26 15 -26 c 23 -26 28 -18 30 -10 c 45 93 76 123 116 161 c 170 212 309 289 309 474 c 309 507 306 544 301 581 c 304 594 306 612 306 638 c 306 717 260 772 227 798 c 223 801 217 803 211 803 c 207 803 194 800 194 795 c 194 792 200 788 204 784 c 239 747 265 713 265 646 c 265 633 264 620 261 608 c 259 605 l 238 521 92 432 15 415 c 8 412 0 390 0 388 c h 37 240 m 38 245 39 249 40 252 c 46 277 55 314 113 359 c 171 404 240 460 267 508 c 265 431 247 383 220 349 c 159 274 85 253 37 240 c h"],"\ue244":[279,"0 -382 m 0 -385 8 -389 15 -392 c 41 -401 119 -451 179 -540 c 213 -591 221 -627 221 -661 c 221 -667 221 -672 220 -678 c 220 -703 213 -753 198 -793 c 197 -798 194 -804 194 -809 c 194 -813 196 -817 201 -820 c 203 -821 205 -821 206 -821 c 213 -821 217 -813 221 -807 c 239 -779 265 -725 265 -669 c 265 -640 263 -616 260 -595 c 270 -557 279 -514 279 -464 c 279 -439 275 -414 268 -391 c 275 -360 279 -329 279 -297 c 279 -245 265 -198 231 -153 c 184 -91 133 -40 95 16 c 57 71 29 174 29 174 c 27 181 26 186 15 186 c 3 186 0 181 0 174 c h 188 -180 m 227 -231 236 -272 236 -310 c 236 -316 235 -321 235 -326 c 234 -324 232 -322 231 -320 c 184 -258 101 -188 63 -133 c 48 -111 40 -86 35 -64 c 86 -64 152 -133 188 -180 c h 209 -474 m 182 -439 152 -408 103 -358 c 64 -319 46 -285 40 -259 c 38 -254 37 -246 36 -238 c 87 -238 152 -300 188 -347 c 227 -399 236 -440 236 -477 c 236 -489 235 -501 234 -513 c 226 -498 217 -485 209 -474 c h"],"\ue245":[309,"0 -200 m 0 -207 7 -216 15 -216 c 23 -216 28 -208 30 -200 c 45 -96 76 -66 116 -28 c 170 22 309 99 309 284 c 309 321 305 361 299 401 c 302 419 305 435 306 452 c 306 457 306 463 306 469 c 306 500 302 530 295 561 c 302 583 306 608 306 638 c 306 717 260 772 227 798 c 223 801 218 803 212 803 c 208 803 203 803 199 800 c 195 798 194 797 194 795 c 194 792 200 789 204 784 c 239 747 265 713 265 646 c 265 609 253 578 227 548 c 157 467 60 425 15 415 c 8 412 0 391 0 388 c h 113 359 m 172 409 227 446 254 481 c 258 486 262 492 265 497 c 266 492 266 486 266 481 c 266 347 147 280 37 238 c 38 244 39 249 40 252 c 46 278 57 312 113 359 c h 36 51 m 40 73 49 98 63 119 c 101 174 190 221 241 279 c 251 290 260 302 267 315 c 267 241 251 199 225 166 c 163 90 85 65 36 51 c h"],"\ue26a":[99,"85 -207 m 86 -208 89 -210 92 -210 c 95 -210 98 -206 98 -203 c 98 -202 98 -201 97 -198 c 88 -176 42 -105 42 0 c 42 57 56 129 97 199 c 98 200 98 202 98 204 c 98 207 95 211 92 211 c 89 211 87 210 85 208 c 83 204 0 150 0 0 c 0 -150 82 -203 85 -207 c h"],"\ue26b":[99,"14 -207 m 17 -203 99 -150 99 0 c 99 150 16 204 14 208 c 12 210 10 211 7 211 c 4 211 1 207 1 204 c 1 202 1 200 2 199 c 43 129 57 57 57 0 c 57 -105 11 -176 2 -198 c 1 -201 1 -202 1 -203 c 1 -206 4 -210 7 -210 c 10 -210 13 -208 14 -207 c h"],"\ue050":[640,"123 -513 m 123 -579 173 -666 308 -666 c 355 -666 396 -654 432 -632 c 486 -594 500 -528 500 -465 c 500 -426 494 -381 484 -324 c 481 -304 475 -274 469 -235 c 567 -203 640 -101 640 2 c 640 153 533 255 387 255 c 377 315 367 374 359 430 c 464 541 537 666 537 825 c 537 916 509 990 493 1026 c 469 1077 440 1112 422 1112 c 415 1112 384 1100 351 1061 c 287 985 269 857 269 773 c 269 719 274 670 291 558 c 290 557 238 504 217 487 c 126 403 0 281 0 81 c 0 -106 163 -253 349 -253 c 378 -253 405 -250 428 -246 c 447 -342 459 -412 459 -465 c 459 -569 405 -624 304 -624 c 280 -624 259 -619 257 -619 c 256 -618 254 -617 254 -616 c 254 -614 256 -613 259 -613 c 306 -605 353 -565 353 -501 c 353 -447 312 -390 237 -390 c 167 -390 123 -447 123 -513 c h 332 822 m 341 862 387 967 439 967 c 454 967 478 919 478 849 c 478 745 401 667 332 599 c 326 639 321 678 321 720 c 321 757 324 791 332 822 c h 420 -206 m 400 -210 381 -212 362 -212 c 219 -212 97 -112 97 39 c 97 161 183 270 271 346 c 288 361 304 375 319 390 c 328 336 335 289 342 248 c 251 221 189 125 189 31 c 189 -39 244 -135 324 -135 c 332 -135 341 -131 341 -122 c 341 -113 331 -108 319 -100 c 280 -76 258 -50 258 -1 c 258 60 304 109 362 123 c h 562 -21 m 562 -92 533 -165 462 -194 c 441 -74 414 85 407 129 c 497 129 562 68 562 -21 c h"],"\ue062":[663,"254 251 m 178 251 117 207 116 207 c 57 164 19 98 19 25 c 19 -48 61 -102 135 -102 c 199 -102 249 -59 249 7 c 249 64 199 111 143 111 c 131 111 120 109 111 106 c 101 102 84 92 76 85 c 83 129 113 173 152 194 c 177 208 209 214 244 214 c 346 214 396 132 396 -36 c 396 -166 313 -353 215 -441 c 111 -536 13 -581 12 -581 c 12 -581 0 -588 0 -600 c 0 -602 1 -603 1 -605 c 4 -615 13 -617 20 -617 c 23 -616 l 25 -616 139 -569 230 -498 c 370 -397 528 -219 528 -35 c 528 139 434 251 254 251 c h 568 124 m 568 96 590 74 616 74 c 642 74 664 96 664 124 c 664 152 642 175 616 175 c 590 175 568 152 568 124 c h 568 -123 m 568 -151 590 -174 616 -174 c 642 -174 664 -151 664 -123 c 664 -95 642 -72 616 -72 c 590 -72 568 -95 568 -123 c h"],"\ue1e7":[100,"0 0 m 0 -28 22 -50 50 -50 c 78 -50 100 -28 100 0 c 100 28 78 50 50 50 c 22 50 0 28 0 0 c h"],"\ue4a0":[360,"18 234 m 18 234 17 234 17 234 c 15 235 l 6 235 0 229 0 221 c 0 198 l 0 192 5 187 10 185 c 224 118 l 10 50 l 5 48 0 43 0 37 c 0 14 l 0 6 6 0 15 0 c 17 1 l 17 1 18 1 18 1 c 351 104 l 356 106 361 112 361 118 c 361 124 356 129 351 131 c h"],"\ue4a1":[360,"18 -1 m 18 -1 17 -1 17 -1 c 15 0 l 6 0 0 -6 0 -14 c 0 -37 l 0 -43 5 -48 10 -50 c 224 -117 l 10 -185 l 5 -187 0 -192 0 -198 c 0 -221 l 0 -229 6 -235 15 -235 c 17 -234 l 17 -234 18 -234 18 -234 c 351 -131 l 356 -129 361 -123 361 -117 c 361 -111 356 -106 351 -104 c h"],"\ue4a2":[78,"11 11 m 19 4 29 0 39 0 c 49 0 59 4 67 11 c 82 27 82 51 67 67 c 59 75 49 78 39 78 c 29 78 19 75 11 67 c -4 51 -4 27 11 11 c h"],"\ue4a3":[78,"11 -67 m 19 -75 29 -78 39 -78 c 49 -78 59 -75 67 -67 c 82 -51 82 -27 67 -12 c 59 -4 49 0 39 0 c 29 0 19 -4 11 -12 c -4 -27 -4 -51 11 -67 c h"],"\ue4a4":[316,"14 46 m 6 46 0 40 0 32 c 0 14 l 0 6 6 0 14 0 c 302 0 l 310 0 316 6 316 14 c 316 32 l 316 40 310 46 302 46 c h"],"\ue4a5":[316,"14 0 m 6 0 0 -6 0 -14 c 0 -32 l 0 -40 6 -46 14 -46 c 302 -46 l 310 -46 316 -40 316 -32 c 316 -14 l 316 -6 310 0 302 0 c h"],"\ue4a6":[127,"113 248 m 107 248 104 245 104 245 c 69 208 l 67 206 66 205 64 205 c 62 205 61 206 59 208 c 24 245 l 24 245 21 248 15 248 c 9 248 0 244 0 235 c 0 224 51 15 51 15 c 52 11 54 0 64 0 c 74 0 76 11 77 15 c 77 15 127 224 127 235 c 127 244 119 248 113 248 c h"],"\ue4a7":[127,"14 -248 m 20 -248 23 -245 23 -245 c 58 -208 l 60 -206 61 -205 63 -205 c 65 -205 66 -206 68 -208 c 103 -245 l 103 -245 106 -248 112 -248 c 118 -248 127 -244 127 -235 c 127 -224 76 -15 76 -15 c 75 -11 73 0 63 0 c 53 0 51 -11 50 -15 c 50 -15 0 -224 0 -235 c 0 -244 8 -248 14 -248 c h"],"\ue4a8":[122,"118 254 m 108 254 82 231 61 231 c 39 231 13 254 4 254 c 1 254 0 253 0 249 c 0 245 2 237 5 228 c 36 127 51 8 51 8 c 53 3 57 0 61 0 c 65 0 69 3 71 8 c 71 8 86 127 117 228 c 120 237 122 245 122 249 c 122 253 120 254 118 254 c h"],"\ue4a9":[122,"4 -254 m 14 -254 39 -231 61 -231 c 83 -231 108 -254 118 -254 c 120 -254 122 -253 122 -249 c 122 -245 120 -237 117 -228 c 86 -127 71 -8 71 -8 c 69 -3 65 0 61 0 c 57 0 53 -3 51 -8 c 51 -8 36 -127 5 -228 c 2 -237 0 -245 0 -249 c 0 -253 2 -254 4 -254 c h"],"\ue4ac":[295,"25 7 m 120 166 l 207 7 l 209 3 215 0 220 0 c 283 0 l 291 0 296 6 296 14 c 296 16 296 19 295 21 c 160 247 l 157 251 154 252 148 253 c 144 253 138 251 136 247 c 1 21 l h"],"\ue4ad":[296,"271 -7 m 176 -166 l 89 -7 l 87 -3 81 0 76 0 c 13 0 l 5 0 0 -6 0 -14 c 0 -16 0 -19 1 -21 c 136 -247 l 139 -251 142 -252 148 -253 c 152 -253 158 -251 160 -247 c 295 -21 l h"]}},"MuseJazz":{"upm":1000,"g":{"\ue260":[234,"176 230 m 128 230 89 203 68 170 c 65 163 58 156 57 156 c 56 156 57 168 57 189 c 57 237 58 344 61 507 c 61 559 l 33 558 22 549 8 534 c 6 256 l 6 70 3 -65 2 -150 c 1 -241 0 -278 0 -290 c 0 -292 1 -296 2 -296 c 4 -296 15 -282 37 -257 c 59 -232 80 -205 95 -188 c 176 -83 220 10 232 100 c 234 112 234 125 234 135 c 234 187 220 230 176 230 c h 150 77 m 150 72 149 68 148 61 c 141 18 122 -27 83 -73 c 74 -83 65 -98 56 -106 c 53 -109 51 -108 50 -108 c 49 -108 50 -108 50 -102 c 50 10 l 51 18 58 30 68 47 c 81 70 103 109 128 109 c 143 109 150 94 150 77 c h"],"\ue261":[201,"40 538 m 40 536 36 494 33 411 c 23 221 18 160 8 -44 c 1 -149 0 -202 0 -203 c 0 -206 9 -209 26 -209 c 59 -209 113 -182 136 -156 c 138 -154 140 -148 142 -148 c 142 -149 l 142 -172 138 -292 125 -507 c 124 -530 121 -544 121 -553 c 121 -564 l 123 -564 129 -565 131 -565 c 139 -565 147 -563 156 -555 c 159 -553 163 -543 164 -528 c 173 -374 181 -227 191 -12 c 199 135 201 211 201 221 c 201 223 201 223 199 223 c 197 223 194 222 186 221 c 158 216 91 189 74 173 c 64 165 l 64 181 l 66 228 75 423 77 476 c 79 523 79 546 79 548 c 79 550 73 551 70 551 c 60 551 40 547 40 538 c h 54 -58 m 54 -55 55 -39 56 -21 c 58 14 l 67 22 l 84 39 107 53 132 62 c 145 67 147 71 147 58 c 147 41 143 23 142 6 c 142 -17 l 134 -26 l 124 -39 80 -60 58 -60 c 56 -60 54 -60 54 -58 c h"],"\ue262":[280,"118 390 m 105 390 95 334 92 222 c 91 197 91 183 90 180 c 89 177 86 171 78 168 c 53 153 33 143 24 134 c 14 124 10 90 8 36 c 8 17 l 8 8 l 8 -3 9 -13 14 -13 c 19 -13 35 -8 60 5 c 70 10 77 12 78 12 c 79 12 80 6 80 -4 c 80 -31 l 80 -54 79 -76 72 -78 c 70 -79 59 -85 42 -94 c 17 -107 15 -110 2 -120 c 0 -154 l 0 -178 l 0 -214 4 -242 14 -242 c 17 -242 26 -239 42 -234 c 72 -224 l 72 -231 l 72 -234 72 -252 70 -285 c 67 -340 64 -384 64 -417 c 64 -450 67 -468 70 -477 c 72 -484 74 -487 82 -487 c 84 -487 90 -485 92 -483 c 102 -468 105 -335 107 -272 c 110 -210 l 118 -202 127 -196 140 -196 c 142 -196 142 -208 142 -231 c 142 -263 140 -313 140 -339 c 140 -351 l 140 -387 142 -423 156 -423 c 158 -423 160 -420 162 -418 c 177 -405 180 -266 181 -222 c 184 -176 l 220 -153 l 244 -137 258 -124 260 -121 c 262 -116 262 -103 262 -85 c 262 -72 l 262 -39 261 13 248 13 c 235 13 220 6 206 -3 c 198 -8 196 -9 195 -9 c 195 -8 l 195 -5 195 11 196 36 c 196 81 l 214 88 l 250 105 270 127 272 142 c 277 167 280 193 280 219 c 280 235 l 280 245 278 251 270 251 c 261 251 246 248 222 235 c 215 233 213 229 212 229 c 212 229 211 231 211 232 c 211 235 216 250 218 278 c 226 376 226 447 226 488 c 226 513 221 558 212 558 c 211 558 209 555 206 552 c 192 537 183 486 180 389 c 175 277 170 220 168 213 c 165 205 139 198 130 196 c 132 224 l 132 243 l 132 290 l 132 313 l 132 335 l 132 364 131 390 118 390 c h 107 -40 m 107 -27 108 -7 110 19 c 112 31 l 122 38 l 146 53 159 61 162 61 c 163 61 164 60 164 58 c 164 51 163 37 162 13 c 160 -31 l 148 -39 l 140 -42 120 -57 110 -57 c 107 -57 107 -49 107 -40 c h"],"\ue263":[330,"90 -44 m 89 -44 78 -30 77 -30 c 76 -30 68 -36 57 -47 c 41 -63 27 -83 13 -108 c 6 -124 l 13 -140 l 24 -159 45 -181 64 -200 c 79 -217 l 87 -210 l 106 -194 127 -169 145 -133 c 151 -117 l 148 -114 140 -110 140 -100 c 140 -97 143 -88 145 -85 c 148 -71 153 -61 162 -50 c 165 -44 167 -42 169 -42 c 172 -42 198 -84 200 -86 c 203 -89 205 -94 205 -95 c 205 -95 188 -117 188 -118 c 188 -121 195 -135 206 -154 c 214 -165 221 -178 232 -193 c 243 -208 251 -211 253 -211 c 254 -211 262 -206 273 -195 c 292 -176 306 -154 320 -128 c 330 -113 l 326 -101 l 315 -72 297 -46 272 -26 c 259 -18 l 250 -31 l 247 -40 242 -44 242 -44 c 232 -39 l 217 -32 201 -21 191 -10 c 209 12 l 224 26 233 35 235 35 c 237 35 250 23 253 23 c 256 23 264 26 274 35 c 292 51 305 72 318 97 c 330 120 l 327 130 l 316 166 292 193 259 213 c 249 207 l 230 192 213 167 198 136 c 195 126 192 119 192 111 c 192 102 196 99 198 96 c 181 65 l 170 46 163 35 162 35 c 161 35 152 43 141 67 c 126 100 l 129 109 137 116 140 125 c 139 136 l 136 155 125 174 109 192 c 99 203 90 209 84 213 c 75 219 l 57 201 l 38 182 23 161 8 133 c 0 121 l 2 108 l 10 89 25 69 44 50 c 55 39 63 32 66 32 c 68 32 75 35 78 38 c 90 50 l 99 40 100 33 114 24 c 130 10 139 3 139 1 c 139 0 90 -44 90 -44 c h"],"\ue264":[376,"166 -293 m 187 -268 l 272 -167 330 -69 358 22 c 371 62 376 97 376 130 c 376 171 363 210 346 224 c 341 227 334 227 325 227 c 308 227 288 225 272 217 c 256 209 231 179 222 164 c 221 162 218 154 216 154 c 216 154 214 158 214 159 c 214 161 217 185 218 224 c 225 423 225 527 225 542 c 225 549 222 551 220 551 c 210 551 189 537 187 528 c 187 528 178 226 177 226 c 172 226 163 228 155 228 c 114 228 75 200 58 167 c 53 159 50 154 49 154 c 49 159 l 49 169 59 500 59 525 c 59 542 59 551 58 551 c 48 551 31 534 23 529 c 11 137 l 3 -125 0 -261 0 -274 c 0 -293 l 7 -285 l 70 -213 120 -139 157 -64 c 171 -36 l 170 -72 l 168 -178 165 -244 165 -270 c 165 -280 165 -285 166 -293 c h 136 74 m 136 16 104 -46 46 -110 c 47 -51 l 48 -18 47 3 49 12 c 52 37 83 82 96 95 c 105 103 110 105 118 105 c 132 105 136 91 136 74 c h 301 71 m 301 24 280 -25 239 -77 c 231 -87 220 -100 210 -108 c 210 -104 l 210 -94 213 2 214 10 c 219 43 245 83 261 96 c 269 104 276 105 283 105 c 298 105 301 88 301 71 c h"],"\ue240":[264,"14 0 m 14 -133 l 14 -187 l 14 -219 35 -244 55 -265 c 90 -301 218 -415 218 -535 c 218 -550 217 -566 215 -585 c 208 -650 184 -720 143 -795 c 135 -809 131 -818 131 -822 c 131 -830 141 -834 153 -834 c 163 -834 l 176 -812 l 222 -735 250 -646 260 -547 c 262 -522 264 -503 264 -474 c 264 -454 l 264 -418 261 -371 227 -260 c 202 -180 198 -182 164 -131 c 123 -72 60 0 30 0 c h"],"\ue241":[358,"14 165 m 14 0 l 30 0 l 39 0 63 20 125 78 c 168 119 211 182 254 267 c 312 381 345 486 355 582 c 357 600 358 618 358 637 c 358 670 355 705 349 742 c 342 783 339 806 332 806 c 315 806 306 801 306 782 c 306 775 307 766 309 755 c 323 689 325 683 325 635 c 325 567 305 490 281 449 c 260 413 194 345 85 246 c 38 203 49 212 30 192 c h"],"\ue242":[281,"30 -462 m 160 -558 215 -657 215 -748 c 215 -797 188 -840 165 -868 c 163 -871 161 -875 161 -879 c 161 -883 163 -889 165 -895 c 176 -908 l 177 -908 179 -907 180 -906 c 192 -897 206 -876 223 -843 c 244 -802 258 -741 258 -677 c 258 -653 256 -630 251 -609 c 248 -595 l 254 -578 l 276 -516 281 -496 281 -432 c 281 -358 264 -297 237 -244 c 146 -68 48 0 30 0 c 14 0 l 14 -448 l h 76 -238 m 163 -327 216 -400 235 -458 c 240 -472 242 -484 242 -495 c 242 -501 241 -507 240 -512 c 237 -526 l 222 -498 l 205 -465 188 -435 171 -409 c 134 -352 94 -307 51 -272 c 33 -257 l 34 -228 l 35 -209 35 -199 36 -199 c 37 -199 51 -212 76 -238 c h"],"\ue243":[373,"30 0 m 57 0 173 56 265 203 c 293 247 315 295 336 344 c 360 398 373 448 373 506 c 373 538 368 571 358 605 c 354 618 l 358 633 l 367 666 372 698 372 730 c 372 742 371 754 370 765 c 365 806 363 829 350 829 c 338 829 324 823 324 816 c 324 812 325 805 329 795 c 336 775 339 755 339 734 c 339 684 316 611 287 582 c 247 542 205 511 166 485 c 163 484 133 461 73 419 c 43 398 52 403 36 392 c 32 389 33 386 30 383 c 14 365 l 14 0 l h 338 502 m 338 472 331 438 316 400 c 307 377 290 354 265 330 c 236 303 186 265 114 216 c 81 193 67 184 55 175 c 43 166 37 161 36 161 c 35 161 35 166 35 176 c 35 206 l 36 228 34 222 51 230 c 104 255 140 281 177 318 c 215 357 261 428 314 531 c 325 552 330 562 331 562 c 336 562 338 516 338 502 c h"],"\ue244":[274,"30 -581 m 117 -646 193 -736 208 -828 c 210 -841 211 -852 211 -863 c 211 -875 210 -885 207 -895 c 201 -920 188 -946 167 -974 c 160 -984 157 -990 157 -995 c 157 -1008 165 -1019 170 -1019 c 174 -1019 180 -1015 187 -1006 c 229 -953 253 -883 253 -793 c 253 -767 251 -744 246 -724 c 245 -721 245 -719 245 -716 c 245 -712 246 -707 247 -702 c 263 -657 272 -642 272 -580 c 272 -543 266 -496 255 -440 c 254 -433 253 -428 253 -424 c 253 -421 254 -420 254 -419 c 257 -415 261 -400 268 -375 c 272 -360 274 -337 274 -312 c 274 -1 54 136 30 136 c 14 136 l 14 -568 l h 239 -348 m 239 -354 238 -360 237 -365 c 234 -375 l 228 -366 227 -362 218 -342 c 183 -263 135 -202 75 -161 c 62 -152 51 -144 44 -139 c 34 -131 l 34 -92 l 34 -65 34 -52 35 -52 c 36 -52 49 -65 76 -92 c 187 -204 239 -283 239 -348 c h 233 -639 m 232 -639 226 -631 218 -615 c 171 -524 119 -450 49 -393 c 32 -378 l 32 -349 l 32 -330 32 -320 33 -320 c 34 -320 48 -333 74 -359 c 184 -470 238 -553 238 -610 c 238 -617 235 -639 233 -639 c h"],"\ue245":[367,"281 653 m 186 560 82 516 30 457 c 14 436 l 14 -151 l 30 -151 l 53 -151 173 -66 210 -17 c 272 65 292 106 332 202 c 367 284 367 344 367 358 c 367 360 l 367 391 362 421 352 451 c 350 456 349 460 349 464 c 349 466 350 467 350 469 c 362 510 367 548 367 581 c 367 617 361 652 352 675 c 348 687 l 353 709 l 361 739 365 768 365 797 c 365 822 362 847 356 871 c 352 888 353 895 344 895 c 332 895 319 889 319 881 c 319 878 319 870 323 860 c 330 841 333 822 333 801 c 333 745 317 704 281 653 c h 332 580 m 332 507 302 446 262 407 c 232 379 178 340 101 287 c 70 266 57 256 49 249 c 41 242 36 239 35 239 c 34 239 33 248 33 267 c 33 286 34 297 35 298 c 36 299 40 302 49 306 c 153 356 205 413 266 523 c 293 570 310 606 322 629 c 326 633 l 331 628 332 592 332 580 c h 332 352 m 332 280 302 219 262 181 c 232 153 178 114 101 61 c 70 40 58 30 50 23 c 42 16 37 13 36 13 c 35 13 34 22 34 43 c 34 74 l 50 83 l 147 132 217 205 269 297 c 294 342 312 376 322 401 c 324 405 325 407 326 407 c 330 407 332 364 332 352 c h"],"\ue26a":[154,"134 371 m 53 253 10 130 2 0 c 1 -12 0 -25 0 -37 c 0 -149 30 -265 88 -384 c 96 -398 107 -422 108 -422 c 110 -422 114 -414 118 -396 c 127 -355 134 -313 134 -284 c 134 -272 129 -258 118 -240 c 80 -175 56 -116 44 -62 c 40 -41 36 -21 36 -1 c 36 11 39 22 40 34 c 48 81 75 144 122 222 c 143 257 154 318 154 364 c 154 371 l 154 398 l h"],"\ue26b":[143,"18 -409 m 32 -385 l 100 -279 143 -160 143 0 c 143 140 114 253 62 350 c 38 394 24 415 22 415 c 22 415 18 409 14 400 c 3 372 0 343 0 309 c 0 276 5 253 14 239 c 43 195 64 152 78 108 c 91 68 102 26 102 -22 c 102 -35 99 -47 98 -58 c 92 -93 82 -138 62 -189 c 30 -267 14 -325 14 -363 c 14 -388 16 -395 18 -409 c h"],"\ue050":[711,"212 1307 m 212 1303 221 1216 242 1052 c 274 804 l 270 791 l 265 775 238 707 190 591 c 96 362 37 196 15 90 c 5 40 0 -7 0 -51 c 0 -108 9 -159 25 -207 c 71 -335 164 -398 320 -398 c 345 -398 367 -395 389 -390 c 399 -388 406 -387 414 -387 c 424 -387 426 -395 429 -408 c 433 -426 434 -445 434 -464 c 434 -535 404 -617 374 -670 c 362 -690 l 363 -711 l 367 -774 375 -814 398 -814 c 403 -814 410 -811 418 -806 c 428 -798 437 -786 444 -772 c 468 -722 492 -615 492 -519 c 492 -469 481 -398 473 -366 c 473 -365 l 473 -363 473 -360 476 -358 c 487 -348 526 -320 534 -315 c 590 -277 651 -184 672 -119 c 686 -76 697 -17 706 61 c 708 82 711 102 711 121 c 711 153 708 184 701 211 c 681 291 635 329 559 329 c 551 329 542 328 537 327 c 485 319 436 293 390 250 c 377 238 l 375 259 l 361 354 350 484 341 648 c 339 690 l 355 735 l 400 848 423 943 423 1022 c 423 1171 369 1277 275 1334 c 261 1342 255 1345 242 1345 c 226 1345 212 1322 212 1307 c h 298 1107 m 302 1107 305 1106 309 1104 c 325 1096 340 1078 352 1049 c 354 1045 354 1037 354 1029 c 354 999 343 947 319 869 c 318 866 312 847 310 847 c 308 849 305 875 298 927 c 293 974 287 1023 287 1073 c 287 1081 l 287 1097 288 1107 298 1107 c h 332 213 m 332 203 l 304 161 l 275 120 255 87 242 63 c 208 -1 180 -72 175 -155 c 174 -175 174 -186 173 -186 c 168 -186 129 -168 126 -166 c 91 -146 68 -105 68 -53 c 68 -45 69 -37 70 -28 c 82 64 155 256 284 550 c 286 555 295 581 298 581 c 300 579 332 214 332 213 c h 635 127 m 637 124 636 121 636 114 c 636 68 608 19 558 -45 c 526 -84 497 -114 470 -133 c 447 -149 434 -158 427 -158 c 425 -158 423 -151 422 -138 c 420 -104 407 27 407 62 c 407 85 408 88 422 101 c 446 123 524 163 565 163 c 598 163 626 143 635 127 c h 370 -27 m 375 -75 380 -112 383 -138 c 386 -164 387 -178 387 -180 c 387 -182 375 -183 351 -188 c 317 -195 290 -198 271 -198 c 264 -198 258 -199 253 -198 c 236 -195 l 237 -182 l 237 -166 241 -146 250 -123 c 273 -62 304 -21 343 27 c 354 40 360 46 361 46 c 361 46 365 21 370 -27 c h"],"\ue062":[906,"861 -49 m 817 -53 790 -56 781 -61 c 774 -65 765 -81 756 -111 c 746 -143 741 -166 741 -180 c 741 -186 l 744 -204 755 -212 774 -212 c 804 -212 834 -209 864 -201 c 876 -198 886 -184 894 -160 c 901 -137 905 -114 905 -89 c 905 -72 903 -61 900 -57 c 897 -52 891 -49 883 -48 c 881 -48 874 -48 861 -49 c h 862 215 m 858 215 850 214 838 213 c 804 209 784 205 779 202 c 772 198 764 179 754 146 c 745 118 741 97 741 84 c 741 78 l 743 66 749 58 759 54 c 765 52 775 52 789 53 c 838 58 867 62 874 67 c 882 73 889 87 896 110 c 903 133 906 155 906 177 c 906 194 903 206 897 211 c 893 214 886 216 877 216 c 873 216 867 216 862 215 c h 280 297 m 185 285 111 228 57 124 c 19 51 0 -30 0 -120 c 0 -160 7 -194 21 -223 c 29 -239 40 -253 53 -267 c 66 -281 77 -288 85 -288 c 94 -288 101 -280 105 -266 c 110 -251 111 -234 111 -213 c 111 -195 l 110 -168 99 -142 79 -119 c 68 -106 61 -98 59 -93 c 56 -88 55 -81 55 -75 c 55 -63 60 -49 68 -32 c 81 -7 103 18 137 43 c 171 68 204 86 239 97 c 251 101 269 102 294 102 c 319 102 340 100 356 97 c 449 78 514 23 550 -65 c 566 -105 574 -146 574 -186 c 574 -201 573 -215 571 -229 c 557 -321 511 -414 430 -508 c 365 -583 290 -641 206 -683 c 193 -690 187 -693 187 -694 c 187 -695 185 -701 183 -713 c 177 -743 173 -775 172 -811 c 171 -843 l 180 -847 l 184 -849 189 -849 194 -849 c 220 -849 260 -829 315 -786 c 372 -742 414 -704 441 -672 c 480 -626 511 -585 533 -548 c 585 -461 617 -357 628 -236 c 631 -204 632 -172 632 -142 c 632 -35 613 56 574 132 c 557 166 535 196 510 221 c 472 259 427 284 376 294 c 318 299 l 305 299 293 299 280 297 c h"],"\ue1e7":[159,"59 -66 m 88 -66 104 -65 109 -62 c 119 -56 130 -41 141 -16 c 153 11 159 31 159 44 c 159 67 141 66 103 66 c 77 66 62 66 58 65 c 49 62 37 46 22 16 c 7 -13 0 -35 0 -48 c 0 -67 18 -66 59 -66 c h"],"\ue4a0":[389,"95 254 m 81 251 61 240 35 222 c 12 206 0 194 0 186 c 0 184 1 183 2 181 c 11 170 52 157 123 141 c 174 130 199 123 199 122 c 199 121 187 116 164 109 c 66 79 19 51 19 30 c 19 22 27 14 44 6 c 56 0 l 69 8 l 86 18 130 37 201 65 c 284 98 336 122 358 137 c 378 151 389 161 389 169 c 389 171 388 172 387 174 c 380 182 333 195 245 216 c 188 230 150 240 133 247 c 120 252 110 255 102 255 c 99 255 97 254 95 254 c h"],"\ue4a1":[389,"95 -1 m 81 -4 61 -15 35 -33 c 12 -49 0 -61 0 -69 c 0 -71 1 -72 2 -74 c 11 -85 52 -98 123 -114 c 174 -125 199 -132 199 -133 c 199 -134 187 -139 164 -146 c 66 -176 19 -204 19 -225 c 19 -233 27 -241 44 -249 c 56 -255 l 69 -247 l 86 -237 130 -218 201 -190 c 284 -157 336 -133 358 -118 c 378 -104 389 -94 389 -86 c 389 -84 388 -83 387 -81 c 380 -73 333 -60 245 -39 c 188 -25 150 -15 133 -8 c 120 -3 110 0 102 0 c 99 0 97 -1 95 -1 c h"],"\ue4a2":[159,"58 131 m 49 129 37 112 22 82 c 7 53 0 32 0 19 c 0 15 1 12 2 10 c 5 3 24 0 59 0 c 88 0 104 1 109 4 c 119 10 130 25 141 50 c 153 77 159 97 159 110 c 159 115 158 120 156 123 c 151 130 134 133 103 133 c 77 133 62 132 58 131 c h"],"\ue4a3":[159,"58 -2 m 49 -4 37 -21 22 -51 c 7 -80 0 -101 0 -114 c 0 -118 1 -121 2 -123 c 5 -130 24 -133 59 -133 c 88 -133 104 -132 109 -129 c 119 -123 130 -108 141 -83 c 153 -56 159 -36 159 -23 c 159 -18 158 -13 156 -10 c 151 -3 134 0 103 0 c 77 0 62 -1 58 -2 c h"],"\ue4a4":[368,"301 115 m 292 114 270 113 235 110 c 200 107 160 105 115 104 c 70 103 47 102 44 101 c 34 98 22 78 7 47 c 2 37 0 29 0 23 c 0 18 1 13 5 10 c 14 2 50 0 114 0 c 209 0 276 3 315 12 c 328 15 340 28 352 52 c 363 73 368 89 368 99 c 368 105 366 108 363 111 c 359 114 349 116 335 116 c 321 116 310 116 301 115 c h"],"\ue4a5":[368,"301 -1 m 292 -2 270 -3 235 -6 c 200 -9 160 -11 115 -12 c 70 -13 47 -14 44 -15 c 34 -18 22 -38 7 -69 c 2 -79 0 -87 0 -93 c 0 -98 1 -103 5 -106 c 14 -114 50 -116 114 -116 c 209 -116 276 -113 315 -104 c 328 -101 340 -88 352 -64 c 363 -43 368 -27 368 -17 c 368 -11 366 -8 363 -5 c 359 -2 349 0 335 0 c 321 0 310 0 301 -1 c h"],"\ue4a6":[106,"36 275 m 28 269 23 266 16 259 c 8 251 0 235 0 235 c 17 156 22 81 23 2 c 23 2 30 -1 34 0 c 46 3 53 6 64 12 c 73 17 77 21 83 29 c 88 36 93 48 93 48 c 101 112 106 177 106 243 c 106 273 l 106 273 100 282 94 281 c 84 279 72 267 72 267 c 71 271 71 276 70 281 c 70 281 64 290 58 289 c 48 287 44 281 36 275 c h"],"\ue4a7":[133,"41 -271 m 50 -266 53 -261 60 -254 c 61 -253 62 -251 62 -251 c 63 -256 63 -260 63 -265 c 63 -265 70 -268 74 -267 c 86 -264 93 -261 104 -255 c 113 -250 117 -246 123 -238 c 128 -231 133 -219 133 -219 c 126 -151 112 -79 99 -8 c 99 -8 93 1 87 0 c 77 -2 73 -8 65 -14 c 57 -20 52 -23 45 -30 c 37 -38 29 -54 29 -54 c 21 -130 16 -205 0 -281 c 0 -281 7 -284 11 -283 c 23 -280 30 -277 41 -271 c h"],"\ue4ac":[284,"158 342 m 153 339 148 335 144 329 c 138 320 122 284 95 219 c 89 204 81 187 71 168 c 62 150 47 123 28 86 c 13 58 5 40 2 33 c -1 26 0 19 3 13 c 7 5 15 1 25 0 c 30 0 35 3 40 9 c 50 21 70 60 103 124 c 119 155 127 170 128 170 c 129 170 131 163 136 149 c 157 89 176 45 199 19 c 208 9 216 4 224 4 c 229 4 234 6 238 10 c 247 19 256 34 267 55 c 278 76 284 91 284 98 c 284 101 279 111 268 126 c 247 154 233 180 223 201 c 214 220 202 260 185 321 c 181 334 179 342 178 344 c 176 348 168 347 158 342 c h"],"\ue4ad":[282,"247 -4 m 239 -14 219 -47 189 -106 c 183 -118 177 -128 172 -138 c 160 -162 l 157 -168 155 -170 155 -169 c 155 -167 151 -159 147 -146 c 138 -117 126 -88 112 -61 c 98 -34 86 -17 76 -10 c 66 -3 57 -1 50 -6 c 45 -9 35 -23 22 -46 c 9 -69 0 -84 0 -94 c 0 -99 6 -111 17 -127 c 37 -155 50 -178 59 -197 c 69 -218 83 -258 99 -319 c 103 -334 105 -342 107 -344 c 110 -347 116 -348 123 -344 c 130 -340 137 -334 142 -326 c 146 -319 158 -294 177 -249 c 193 -212 214 -167 242 -113 c 264 -70 277 -45 280 -36 c 283 -27 283 -20 280 -13 c 277 -6 270 -1 260 0 c 255 1 250 0 247 -4 c h"]}}};
return{open:(lib,bytes)=>parts.openSheet(lib,bytes,parts.readPage),
  transpose:(lib,bytes,key,octave,more)=>parts.transposePdf(lib,bytes,key,glyphs,parts.readPage,octave,{...more,chart:parts.chartData}),
  dress:(lib,bytes,badge)=>parts.dressPdf(lib,bytes,parts.readPage,badge),
  chart:async(lib,bytes)=>parts.chartData(await parts.openSheet(lib,bytes,parts.readPage))};
})();
