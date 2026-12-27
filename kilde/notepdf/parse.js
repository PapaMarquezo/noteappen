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
if(typeof module!=='undefined')Object.assign(globalThis,{tokens,mul,apply,isNum},require('./sib.js'));
if(typeof module!=='undefined')module.exports={readPage,elementsOf,cmapOf,tokens};
