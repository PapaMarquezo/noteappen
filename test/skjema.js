/* «Nytt akkordskjema»: a chord chart written on the iPad. The chart is kept as data (parts, bars and chords, with
   the chords counted from the key, so a new key is free). On «Ferdig» it is made into an ordinary MuseScore song,
   so that setlists, transposing, playback, PDF and sharing work as for every other song.
   Arket is the chart and what the buttons do; MAL is the screen; open() draws it over the app. */
(function(){
'use strict';

// the endings behind «Flere …», in rows of five (m6, m9 and m11 come with «m»)
const SUFFIXES=[['sus2','9','maj9','7♭9','7♯9'],['7sus4','11','7♯11'],['m7♭5','dim','dim7','aug','7♯5'],['6/9','13']];
// An ending for a major chord and the same one for a minor chord: a chord that is minor stays minor.
const MINOR={'':'m','7':'m7','6':'m6','6/9':'m6/9','9':'m9','11':'m11','13':'m13','maj7':'m(maj7)','maj9':'m(maj9)','add9':'madd9'};
const MAJOR=Object.fromEntries(Object.entries(MINOR).map(([a,b])=>[b,a]));
// what may follow the letter of a chord: the ending as it is written here, or null when it is not one
function quality(raw){
  let q=raw.replace(/♭/g,'b').replace(/♯/g,'#').replace(/[△Δ^]/g,'maj').replace(/Maj|MA(?=\d)|M(?=\d)/g,'maj')
    .replace(/^(min|mi(?!n)|-)/,'m').replace(/^ø7?/,'m7b5').replace(/^(°|o(?!mit))/,'dim').replace(/^\+/,'aug')
    .replace(/^maj$/,'maj7').replace(/^mmaj7?$/,'m(maj7)');
  if(!/^(m(?!aj)|maj|dim|aug|sus[24]?|add\d+|alt|no[35]|omit[35]|\(|\)|,|\/9|[b#]?(13|11|9|7|6|5|4|2))*$/.test(q))return null;
  return q.replace(/b(?=\d)/g,'♭').replace(/#/g,'♯');
}
const WRITTEN=/^([A-Ha-h])(b|#|♭|♯)?(.*?)(?:\/([A-Ha-h])(b|#|♭|♯)?)?$/;
// A chord can stand in brackets, or be the first or the last of a run in brackets: «(G7)», «(Am7», «G7)».
// The brackets of an ending belong to the ending: G7(b9) has none round it.
function peel(text){
  let t=String(text??'').replace(/\s+/g,'');
  const open=t.startsWith('(');
  if(open)t=t.slice(1);
  let close=false;
  while(t.endsWith(')')&&t.split(')').length>t.split('(').length){close=true;t=t.slice(0,-1);}
  return{t,open,close};
}
// «nc», or a chord as it is typed with letters
const isChord=text=>{const t=peel(text).t,m=t.match(WRITTEN);return /^nc$/i.test(t)||!!m&&quality(m[3])!==null;};
/* The keyboard of a computer, the same in the chart and in the correcting: the chord is typed, Space goes one beat on,
   «.» half a beat, Shift+Space to the chord before, Tab to the next bar (Shift+Tab back), the arrows one place,
   Backspace and Delete take away.
   «(» and «)» put a bracket on the chosen chord, or take it off; they can also be typed with the chord.
   api: typed() → {text, bad}|null, show(text|null, bad), write(text) → false when it is no chord, go(how), erase(key),
   paren(side) → false when there is no chord to put it on */
let opened=false;
if(typeof addEventListener==='function')addEventListener('pointerdown',()=>{opened=false;},true);
function keyed(e,api){
  if(e.metaKey||e.ctrlKey||e.altKey)return false;
  const k=e.key,now=api.typed(),text=now?now.text:'';
  const done=()=>{if(!text)return true;if(isChord(text)&&api.write(text))return true;api.show(text,true);return false;};
  // (with nothing typed a bracket goes on the chord that is there; on an empty place «(» begins a new one)
  if((k==='('||k===')')&&!text&&api.paren(k==='('?'open':'close')){e.preventDefault();opened=k==='(';return true;}
  // «(g7» typed over a chord: the new chord has the bracket, also where «(» just took the old one off
  const start=opened&&!text&&/^[a-hn]$/i.test(k)?'(':'';
  if(k!=='Shift')opened=false;
  if(k.length===1&&(text?/^[a-z0-9#♭♯+\-()\/°ø△^,]$/i:/^[a-hn(]$/i).test(k))api.show(start+text+k,false);
  else if(k===' '){if(done())api.go(e.shiftKey?'prev':'beat');}
  else if(k==='.'){if(done())api.go('half');}
  else if(k==='Tab'){if(done())api.go(e.shiftKey?'back':'bar');}
  else if(k==='Enter')done();
  else if(k==='ArrowLeft'||k==='ArrowRight'){if(done())api.go(k==='ArrowLeft'?'left':'right');}
  else if(k==='Backspace'||k==='Delete'){if(text)api.show(text.slice(0,-1)||null,false);else api.erase(k);}
  else if(k==='Escape'&&text)api.show(null);
  else return false;
  e.preventDefault();
  return true;
}
// a screen to lay out for when there is none (the tests)
const GEO={w:820,h:1180,wide:false,sheetX:40,sheetW:740,sheetH:1088,formX:60};
// The measures of the chord keys, here and in the correcting of chords («Rediger akkorder»): one table, so that the
// two keyboards are the same. «geo» is the screen as «screen» gives it.
function measures(geo){
  const ph=!!geo.phone,wide=!!geo.wide,low=ph&&(wide||geo.h<760);
  const z=ph
    ?{key:low?46:56,mod:low?40:44,row:low?40:44,act:low?46:56,head:low?36:40,beat:low?42:46,pad:low?8:10,gap:low?6:8,font:23,bass:40}
    :{key:66,mod:48,row:48,act:66,head:34,beat:54,pad:14,gap:10,font:wide?21:27,bass:44};
  return Object.assign(z,{side:ph?6:10,kgap:ph?8:10,rgap:ph?6:8,mgap:ph&&wide?6:8,modfont:ph?15:17,actfont:ph?13:15,ncfont:ph?17:19,
    bassfont:wide||ph?19:24,acc:wide||ph?44:56,next:ph?34:48,
    brad:ph?10:12,short:Math.round(z.beat*.8)});
}
// The screen as the keys see it: the room there is, and how much the whole is scaled.
function screen(vw,vh,fine){
  const wide=vw>vh*1.1,sheetW=740;
  // with a mouse the eyes are further from the screen than from an iPad, and the hand is precise: a little smaller
  const small=fine?.84:1;
  // a phone, either way up (and any window that small): the keys and menus at their own size, only the sheet made smaller
  if(vw<600||vh<500){
    const panW=wide?Math.min(460,Math.max(400,Math.round(vw*.52))):0,seenW=wide?vw-panW-18:vw-12;
    const k=Math.min(1,seenW/sheetW),formW=Math.min(wide?840:560,vw-12);
    return{scale:1,geo:{w:vw,h:vh,wide,phone:true,k,panW,seenW:sheetW*k,sheetX:6,sheetW,sheetH:Math.round((vh-62-(wide?6:0))/k),formX:(vw-formW)/2,formW}};
  }
  const scale=small*(wide?Math.min(vw/1180,vh/800,1.3):Math.min(vw/820,vh/1100,1.3)),w=vw/scale,h=vh/scale;
  const sheetX=Math.max(10,wide?(w-sheetW-420)/2:(w-sheetW)/2);
  return{scale,geo:{w,h,wide,sheetX,sheetW,sheetH:h-92,formX:(w-700)/2}};
}
// time signatures: the ones on offer, the short bar that «2/4-takt» once gave, and which of them are counted in threes
const METERS=['4/4','3/4','2/4','2/2','6/8','9/8','12/8','5/4'];
const SHORT={'4/4':'2/4','3/4':'2/4','2/4':'3/4','6/8':'3/8'};
const compound=m=>{const[n,d]=m.split('/').map(Number);return d===8&&n>3&&n%3===0;};
// «_m», the time signature in force in a bar, is worked out and never kept
const unstamped=(k,v)=>(k==='_m'?undefined:v);
// a chart from before had «2/4-takt» as a yes or no
function modern(parts,meter){
  let m=meter;
  for(const part of parts)if(!part.ref)for(const bar of part.bars){
    if(bar.meter)m=bar.meter;
    if(bar.odd)bar.own=SHORT[m]||'2/4';
    delete bar.odd;
  }
  return parts;
}

const CSS=`/* over the whole app, with nothing of the app's own button styles */
#chart-editor{position:fixed;left:0;top:0;right:0;bottom:0;z-index:40;background:var(--key);overflow:hidden;line-height:normal;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
#chart-editor :is(button,input,h1,label){all:revert}
#chart-editor *{box-sizing:content-box;touch-action:manipulation}
#chart-editor button{box-sizing:border-box;font:inherit;color:var(--ink);border:0;cursor:pointer;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
#chart-editor input{font:inherit;color:var(--ink);-webkit-user-select:text;user-select:text}
#chart-editor [data-sheet]{-webkit-overflow-scrolling:touch}
#chart-editor [data-form]>*,#chart-editor [data-form]>div>*,#chart-editor [data-window]>*,#chart-editor [data-menu]>*{flex:none}
#chart-editor [data-kind="low"] [data-barmenu]{gap:4px!important}
#chart-editor [data-kind="low"] [data-barmenu] button{height:40px!important}
#chart-editor [data-kind="low"] [data-barmenu] button:has(svg){height:46px!important;gap:0!important}
#chart-editor [data-kind="low"] [data-barmenu]>span{padding-top:0!important}
#chart-editor [data-form="low"] h1{grid-column:1/-1;font-size:20px!important}
#chart-editor [data-form="low"] input{height:38px!important;font-size:18px!important}
#chart-editor [data-form="low"]>div+div>div{flex-wrap:nowrap!important;gap:6px!important}
#chart-editor [data-form="low"]>div+div>div>span:first-child{width:56px!important;font-size:15px}
#chart-editor [data-form="low"]>div+div button{height:40px!important;font-size:17px!important}
#chart-editor [data-form="low"]>div+div>div>button{width:44px!important;font-size:22px!important}
#chart-editor [data-form="low"]>div+div>button{height:46px!important}
#chart-editor [data-beat]:not([data-drag=""]){touch-action:none;cursor:grab}
html.charting,html.charting body{overflow:hidden}`;

const MAL=`<div style="{{ rootStyle }}">

  <div style="{{ topBar }}">
    <div style="{{ topGroup }}">
      <button aria-label="Låter" onClick="{{ toSongs }}" style="{{ topIcon }}"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17V5l11-2v12"></path><circle cx="6.5" cy="17" r="2.5"></circle><circle cx="17.5" cy="15" r="2.5"></circle></svg></button>
      <button aria-label="Setlister" onClick="{{ toSets }}" style="{{ topIcon }}"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"></path></svg></button>
    </div>
    <div style="flex:1;background:var(--card);border-radius:31px;display:flex;align-items:center;justify-content:center;font-weight:700;{{ headSize }};box-shadow:0 2px 10px rgba(17,19,22,.12);position:relative;min-width:0;{{ headRoom }}"><span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0">{{ heading }}</span>
      <sc-if value="{{ editing }}"><button aria-label="{{ editName }}" onClick="{{ openSetup }}" style="{{ editStyle }}">{{ editLabel }}</button></sc-if>
    </div>
    <sc-if value="{{ topRight }}"><div style="{{ topRightGroup }}">
      <sc-if value="{{ writingSheet }}">
        <button onClick="{{ leave }}" style="{{ leaveStyle }}">Avbryt</button>
        <button onClick="{{ done }}" style="{{ doneStyle }}">Ferdig</button>
      </sc-if>
      <sc-if value="{{ isForm }}">
        <button onClick="{{ cancel }}" style="{{ leaveStyle }}">Avbryt</button>
      </sc-if>
    </div></sc-if>
  </div>

  <sc-if value="{{ isForm }}">
    <div data-form="{{ formKind }}" style="{{ formStyle }}">
      <h1 style="margin:0;font-size:28px">{{ formTitle }}</h1>
      <div style="{{ formCol }}">
      <label style="display:flex;flex-direction:column;gap:6px;color:var(--soft)">Tittel
        <input value="{{ title }}" onChange="{{ setTitle }}" placeholder="{{ untitled }}" style="height:52px;border:2px solid var(--line);border-radius:12px;padding:0 14px;font-size:21px">
      </label>
      <label style="display:flex;flex-direction:column;gap:6px;color:var(--soft)">Komponist (valgfritt)
        <input value="{{ composer }}" onChange="{{ setComposer }}" autocapitalize="words" style="height:52px;border:2px solid var(--line);border-radius:12px;padding:0 14px;font-size:21px">
      </label>
      <label style="display:flex;flex-direction:column;gap:6px;color:var(--soft)">Notert av (valgfritt)
        <input value="{{ noted }}" onChange="{{ setNoted }}" autocapitalize="words" style="height:52px;border:2px solid var(--line);border-radius:12px;padding:0 14px;font-size:21px">
      </label>
      </div>
      <div style="{{ formCol }}">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px">
        <span style="width:90px;color:var(--soft)">Toneart</span>
        <button aria-label="Ned en halvtone" onClick="{{ keyDown }}" style="width:56px;height:52px;border-radius:14px;background:var(--key);font-size:26px;font-weight:700">−</button>
        <button aria-label="Velg toneart fra lista" onClick="{{ openKeys }}" style="width:84px;height:52px;border-radius:14px;background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);font-size:28px;font-weight:700">{{ keyName }}</button>
        <button aria-label="Opp en halvtone" onClick="{{ keyUp }}" style="width:56px;height:52px;border-radius:14px;background:var(--key);font-size:26px;font-weight:700">+</button>
        <div style="display:flex;background:var(--key);border-radius:26px;padding:4px;gap:4px;margin-left:auto">
          <sc-for list="{{ modes }}" as="m"><button onClick="{{ m.pick }}" style="{{ m.style }}">{{ m.label }}</button></sc-for>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px">
        <span style="width:90px;color:var(--soft)">Taktart</span>
        <div style="display:flex;background:var(--key);border-radius:26px;padding:4px;gap:4px">
          <sc-for list="{{ meters }}" as="m"><button onClick="{{ m.pick }}" style="{{ m.style }}">{{ m.label }}</button></sc-for>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:14px">
        <span style="width:90px;color:var(--soft)">Stil</span>
        <div style="display:flex;gap:2px;background:var(--key);border-radius:26px;padding:4px">
          <sc-for list="{{ looks }}" as="lk"><button onClick="{{ lk.pick }}" style="{{ lk.style }}">{{ lk.label }}</button></sc-for>
        </div>
        <span style="{{ sampleStyle }}">{{ lookSample }}</span>
      </div>
      <sc-if value="{{ isSetup }}"><span style="color:var(--soft);font-size:15px">Ny toneart flytter akkordene.</span></sc-if>
      <button onClick="{{ create }}" style="height:62px;border-radius:16px;background:var(--fill);color:#fff;font-size:21px;font-weight:700">{{ createLabel }}</button>
      </div>
    </div>
  </sc-if>

  <sc-if value="{{ isSheet }}">
    <div data-sheet="1" style="{{ sheetStyle }}">
      <div style="position:relative">
      <div style="position:relative;height:92px">
        <div style="position:absolute;left:0;top:14px;border:2px solid var(--ink);padding:0 9px;font-family:Fortegn,Edwin,Georgia,serif;font-size:22px;height:34px;box-sizing:border-box;display:flex;align-items:center"><span data-cap="1" style="display:block;line-height:1;text-box:trim-both cap alphabetic">{{ keyName }}</span></div>
        <div onClick="{{ openSetup }}" style="position:absolute;left:80px;right:80px;top:12px;text-align:center;font-family:Fortegn,Edwin,Georgia,serif;font-size:30px">{{ sheetTitle }}</div>
        <div style="position:absolute;right:0;top:61px;max-width:52%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-family:Fortegn,Edwin,Georgia,serif;font-size:15px">{{ composer }}</div>
        <sc-if value="{{ showTempo }}"><button onClick="{{ openTempo }}" style="{{ tempoStyle }}"><sc-if value="{{ hasNote }}"><svg aria-label="fjerdedel" width="11" height="21" viewBox="0 0 11 21" style="vertical-align:-3px"><ellipse cx="4.6" cy="17" rx="4.6" ry="3.5" transform="rotate(-20 4.6 17)" fill="currentColor"></ellipse><rect x="7.7" y="1" width="1.6" height="15.6" fill="currentColor"></rect></svg></sc-if><sc-if value="{{ hasDot }}">.</sc-if>{{ tempoShown }}</button></sc-if>
      </div>
      <div data-parts="1" style="position:relative">
      <sc-for list="{{ groups }}" as="gr">
      <div data-part="{{ gr.p }}" style="display:flow-root">
      <sc-for list="{{ gr.lines }}" as="ln">
        <div style="{{ ln.style }}">
          <sc-if value="{{ ln.hasMark }}"><span data-drag="{{ ln.markDrag }}" aria-label="{{ ln.markLabel }}" onClick="{{ ln.markTap }}" style="{{ ln.markStyle }}"><span data-cap="1" style="display:block;line-height:1;text-box:trim-both cap alphabetic">{{ ln.mark }}</span></span></sc-if>
          <sc-if value="{{ ln.isRefs }}"><span style="font-family:Fortegn,Edwin,Georgia,serif;font-style:italic;font-size:19px">Gjenta:</span></sc-if>
          <sc-for list="{{ ln.refs }}" as="rf"><button data-drag="{{ rf.drag }}" onClick="{{ rf.tap }}" style="{{ rf.style }}"><span data-cap="1" style="display:block;line-height:1;text-box:trim-both cap alphabetic">{{ rf.label }}</span></button></sc-for>
          <sc-for list="{{ ln.bars }}" as="bar">
            <button data-work="{{ bar.work }}" data-drag="{{ bar.drag }}" aria-label="{{ bar.label }}" onClick="{{ bar.tap }}" onPointerDown="{{ bar.down }}" onPointerUp="{{ bar.up }}" onPointerLeave="{{ bar.up }}" onPointerCancel="{{ bar.up }}" onContextMenu="{{ bar.context }}" style="{{ bar.style }}">
              <sc-if value="{{ bar.text }}"><span style="{{ bar.textStyle }}">{{ bar.text }}</span></sc-if>
              <sc-if value="{{ bar.ending }}"><span style="position:absolute;left:2px;right:4px;top:-18px;height:15px;border-top:1.5px solid var(--ink);border-left:1.5px solid var(--ink);font-family:Fortegn,Edwin,Georgia,serif;font-size:14px;line-height:15px;padding-left:4px;text-align:left">{{ bar.ending }}</span></sc-if>
              <sc-if value="{{ bar.keyBox }}"><span style="{{ bar.keyStyle }}"><span data-cap="1" style="display:block;line-height:1;text-box:trim-both cap alphabetic">{{ bar.keyBox }}</span></span></sc-if>
              <sc-if value="{{ bar.stop }}"><span style="position:absolute;left:50%;transform:translateX(-50%);top:-16px;line-height:15px;font-family:Fortegn,Edwin,Georgia,serif;font-weight:700;font-size:15px">Stopp</span></sc-if>
              <sc-if value="{{ bar.times }}"><span style="position:absolute;right:7px;top:-16px;line-height:15px;font-family:Fortegn,Edwin,Georgia,serif;font-weight:700;font-size:15px">{{ bar.times }}</span></sc-if>
              <sc-if value="{{ bar.sigTop }}"><span style="{{ bar.sigStyle }}">{{ bar.sigTop }}<br>{{ bar.sigBottom }}</span></sc-if>
              <sc-if value="{{ bar.repStart }}"><span aria-hidden="true" style="position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--chip)"></span><span aria-hidden="true" style="position:absolute;left:6px;top:0;bottom:0;width:1px;background:var(--chip)"></span><span aria-hidden="true" style="position:absolute;left:11px;top:13px;font-size:20px;line-height:11px;font-weight:700">:</span></sc-if>
              <sc-if value="{{ bar.dblStart }}"><span aria-hidden="true" style="position:absolute;left:3px;top:0;bottom:0;width:1.5px;background:var(--chip)"></span></sc-if>
              <sc-if value="{{ bar.repEnd }}"><span aria-hidden="true" style="position:absolute;right:0;top:0;bottom:0;width:4px;background:var(--chip)"></span><span aria-hidden="true" style="position:absolute;right:6px;top:0;bottom:0;width:1px;background:var(--chip)"></span><span aria-hidden="true" style="position:absolute;right:11px;top:13px;font-size:20px;line-height:11px;font-weight:700">:</span></sc-if>
              <sc-if value="{{ bar.dblEnd }}"><span aria-hidden="true" style="position:absolute;right:0;top:0;bottom:0;width:1.5px;background:var(--chip)"></span><span aria-hidden="true" style="position:absolute;right:4px;top:0;bottom:0;width:1.5px;background:var(--chip)"></span></sc-if>
              <sc-for list="{{ bar.slots }}" as="slot"><span onClick="{{ slot.tap }}" style="{{ slot.style }}"><span style="position:relative;pointer-events:none">{{ slot.text }}<sc-if value="{{ slot.fermata }}"><svg aria-label="fermate" width="24" height="14" viewBox="0 0 24 14" style="position:absolute;left:50%;top:-15px;margin-left:-12px"><path d="M1 13C1 -3.5 23 -3.5 23 13C19.500000 1.500000 4.500000 1.500000 1 13Z" fill="#111316"></path><circle cx="12" cy="11" r="2.3" fill="#111316"></circle></svg></sc-if></span></span></sc-for>
              <sc-for list="{{ bar.marks }}" as="mk"><span aria-hidden="true" data-mark="{{ mk.kind }}" onClick="{{ mk.tap }}" style="{{ mk.style }}"></span></sc-for>
              <sc-if value="{{ bar.hasRhythm }}"><svg aria-hidden="true" width="{{ bar.rhythmWidth }}" height="34" style="{{ bar.rhythmStyle }}"><sc-for list="{{ bar.paths }}" as="pt"><path d="{{ pt.d }}" style="{{ pt.style }}"></path></sc-for></svg></sc-if>
              <sc-if value="{{ bar.restOnly }}"><svg aria-label="helpause" width="30" height="16" viewBox="0 0 30 16" style="position:absolute;left:50%;top:50%;margin:-8px 0 0 -15px"><path d="M4 4H26" stroke="#111316" stroke-width="1.8"></path><path d="M8 4h14v8H8z" fill="#111316"></path></svg></sc-if>
              <sc-if value="{{ bar.same }}"><svg aria-hidden="true" width="26" height="24" viewBox="0 0 26 24" style="{{ bar.sameStyle }}"><path d="M5 21 L20 3" stroke="currentColor" stroke-width="3.5" fill="none"></path><circle cx="6" cy="7" r="3" fill="currentColor"></circle><circle cx="20" cy="17" r="3" fill="currentColor"></circle></svg></sc-if>
            </button>
          </sc-for>
          <sc-if value="{{ ln.plus }}"><button aria-label="Ny takt etter valgt" onClick="{{ ln.add }}" style="{{ ln.plusStyle }}"><span aria-hidden="true" style="width:{{ ln.dot }}px;height:{{ ln.dot }}px;box-sizing:border-box;border:2px solid var(--blue);border-radius:{{ ln.dot }}px;background:var(--card);color:var(--blue);display:flex;align-items:center;justify-content:center;font:700 22px/1 'Atkinson Hyperlegible',system-ui,sans-serif">+</span></button></sc-if>
        </div>
      </sc-for>
      </div>
      </sc-for>
      </div>
      </div>
    </div>
  </sc-if>

  <sc-if value="{{ ordering }}">
    <div style="{{ orderStyle }}">
      <button onClick="{{ undo }}" style="height:52px;padding:0 14px;border-radius:12px;background:var(--key);white-space:nowrap;color:{{ undoInk }}">↶ Angre</button>
      <span style="{{ hintStyle }}">{{ orderHint }}</span>
      <button onClick="{{ nameBars }}" style="{{ nameStyle }}">Gi navn …</button>
      <button onClick="{{ toWrite }}" style="height:52px;padding:0 26px;border-radius:12px;background:var(--fill);color:#fff;font-weight:700;white-space:nowrap">Ferdig</button>
    </div>
  </sc-if>

  <sc-if value="{{ padOpen }}">
    <div style="{{ padStyle }}">
      <sc-if value="{{ hasBeats }}">
        <div style="display:flex;flex-direction:column;gap:6px;border-bottom:1px solid var(--key);padding-bottom:9px">
          <div style="{{ headStyle }}">
            <span style="{{ headHint }}">{{ beatHint }}</span>
            <sc-if value="{{ canBind }}"><button aria-label="⌒ Bindebue" onClick="{{ bindOver }}" style="{{ bindStyle }}">{{ bindLabel }}</button></sc-if>
            <sc-if value="{{ canRemove }}"><button aria-label="{{ removeName }}" onClick="{{ removeChord }}" style="{{ removeStyle }}">{{ removeLabel }}</button></sc-if>
            <button aria-label="Lyd på akkordene" aria-pressed="{{ soundPressed }}" onClick="{{ toggleSound }}" style="{{ soundStyle }}"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"></path><path d="{{ soundWaves }}"></path></svg></button>
            <button aria-pressed="{{ twoPressed }}" onClick="{{ toggleTwo }}" style="{{ twoStyle }}">2 per takt</button>
            <button aria-pressed="{{ sixPressed }}" onClick="{{ toggleSix }}" style="{{ sixStyle }}">16-deler</button>
          </div>
          <div style="display:flex;gap:5px;align-items:flex-end">
            <div style="{{ beatGrid }}">
              <sc-for list="{{ beats }}" as="bt"><button data-drag="{{ bt.drag }}" data-beat="{{ bt.i }}" aria-label="{{ bt.label }}" onClick="{{ bt.tap }}" style="{{ bt.style }}"><span style="font-size:12px;line-height:13px;color:var(--soft)">{{ bt.num }}</span><span style="{{ bt.textStyle }}">{{ bt.text }}</span></button></sc-for>
            </div>
            <button aria-label="Til neste takt" onClick="{{ goNext }}" style="{{ nextStyle }}"><svg aria-hidden="true" width="22" height="18" viewBox="0 0 22 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9H19M12 2l7 7-7 7"></path></svg></button>
          </div>
        </div>
      </sc-if>
      <sc-if value="{{ picking }}">
        <div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px">
          <sc-for list="{{ bassKeys }}" as="bk"><button onClick="{{ bk.pick }}" style="{{ bk.style }}">{{ bk.label }}<span style="font:13px/1 'Atkinson Hyperlegible',system-ui,sans-serif;color:var(--blue)">{{ bk.ord }}</span></button></sc-for>
        </div>
      </sc-if>
      <div data-pads="1" style="{{ padsStyle }}">
        <sc-for list="{{ pads }}" as="pad"><button onClick="{{ pad.pick }}" style="{{ pad.style }}"><span style="{{ pad.fit }}">{{ pad.label }}</span></button></sc-for>
        <button onClick="{{ otherNotes }}" style="{{ otherStyle }}"><svg aria-hidden="true" width="30" height="22" viewBox="0 0 30 22"><rect x="1" y="1" width="28" height="20" rx="2" fill="none" stroke="currentColor" stroke-width="2"></rect><path d="M10.3 1V21M19.7 1V21" stroke="currentColor" stroke-width="1.6"></path><path d="M7.6 1h5.4v11H7.6zM17 1h5.4v11H17z" fill="currentColor"></path></svg><span>Annen tone</span></button>
      </div>
      <sc-if value="{{ others }}">
        <div data-notes="1" style="display:grid;grid-template-columns:repeat(14,minmax(0,1fr));column-gap:4px;row-gap:10px">
          <sc-for list="{{ notes }}" as="nk"><button aria-pressed="{{ nk.on }}" onClick="{{ nk.pick }}" style="{{ nk.style }}">{{ nk.label }}</button></sc-for>
        </div>
      </sc-if>
      <div data-mods="1" style="{{ modsStyle }}">
        <div style="{{ groupStyle }}"><sc-if value="{{ dur.pair }}"><div role="group" aria-label="Dur eller moll" data-mode="1" style="{{ dur.style }}"><sc-for list="{{ dur.halves }}" as="hf"><button aria-pressed="{{ hf.on }}" onClick="{{ hf.pick }}" style="{{ hf.style }}">{{ hf.label }}</button></sc-for></div></sc-if><sc-for list="{{ endings }}" as="md"><button aria-pressed="{{ md.on }}" onClick="{{ md.pick }}" style="{{ md.style }}">{{ md.label }}</button></sc-for></div>
        <div style="{{ groupStyle }}"><sc-for list="{{ extras }}" as="md"><button aria-pressed="{{ md.on }}" onClick="{{ md.pick }}" style="{{ md.style }}">{{ md.label }}</button></sc-for></div>
      </div>
      <div style="{{ nextRow }}">
        <sc-if value="{{ picking }}"><b style="color:var(--blue)">{{ bassTitle }}</b><button onClick="{{ noBass }}" style="{{ rowKey }}">Uten bass</button></sc-if>
        <sc-if value="{{ others }}"><button onClick="{{ otherBack }}" style="{{ rowKey }}">Tilbake</button>
          <div role="group" aria-label="♭ eller ♯" style="display:flex;gap:3px;background:var(--key);border-radius:14px;padding:3px"><button aria-pressed="{{ flatOn }}" onClick="{{ useFlats }}" style="{{ flatsStyle }}">♭</button><button aria-pressed="{{ sharpOn }}" onClick="{{ useSharps }}" style="{{ sharpsStyle }}">♯</button></div></sc-if>
        <sc-if value="{{ plainPads }}"><button aria-label="Pause" onClick="{{ pause }}" style="{{ pauseStyle }}"><svg aria-hidden="true" width="12" height="26" viewBox="0 0 14 30"><path d="M3 3l7 8.5c-3 2.5 -3 5.5 .5 9.5c-4.5 -1.5 -7 1 -4 6c-5.5 -4 -5 -9 0 -9l-3 -4c3 -2.5 3 -5 -.5 -11z" fill="currentColor"></path></svg><sc-if value="{{ pauseWord }}"><span>Pause</span></sc-if></button></sc-if>
        <sc-if value="{{ plainPads }}"><button aria-label="N.C., ingen akkord" onClick="{{ noChord }}" style="{{ ncStyle }}">N.C.</button></sc-if>
        <sc-if value="{{ writing }}"><button onClick="{{ again }}" style="{{ againStyle }};color:{{ againInk }}"><svg aria-hidden="true" width="20" height="18" viewBox="0 0 26 24"><path d="M5 21 L20 3" stroke="currentColor" stroke-width="3.5" fill="none"></path><circle cx="6" cy="7" r="3" fill="currentColor"></circle><circle cx="20" cy="17" r="3" fill="currentColor"></circle></svg>Som forrige</button></sc-if>
        <button onClick="{{ undo }}" style="{{ undoStyle }};color:{{ undoInk }}">↶ Angre</button>
      </div>
      <div style="{{ actsStyle }}">
        <button aria-label="Ny del" onClick="{{ padPart }}" style="{{ actStyle }}"><span aria-hidden="true" style="{{ iconRow }}"><b style="color:var(--blue);font-size:21px">+</b><span style="{{ boxed }}"><span data-cap="1" style="display:block;line-height:1;text-box:trim-both cap alphabetic">B</span></span></span><span>Ny del</span></button>
        <button aria-label="Flytt" onClick="{{ toOrder }}" style="{{ actStyle }}"><span aria-hidden="true" style="{{ iconRow }}"><span style="{{ boxed }}"><span data-cap="1" style="display:block;line-height:1;text-box:trim-both cap alphabetic">A</span></span><span style="color:var(--blue);font-size:17px">⇄</span><span style="{{ boxed }}"><span data-cap="1" style="display:block;line-height:1;text-box:trim-both cap alphabetic">B</span></span></span><span>Flytt</span></button>
        <button aria-label="Takten" onClick="{{ barMenu }}" style="{{ actStyle }}"><span aria-hidden="true" style="{{ iconRow }}"><svg width="46" height="24" viewBox="0 0 46 24"><path d="M2 2V22M44 2V22" stroke="currentColor" stroke-width="2"></path><rect x="10" y="4" width="26" height="16" rx="5" style="fill:var(--tint);stroke:var(--blue)" stroke-width="1.8"></rect><circle cx="17" cy="12" r="1.9" style="fill:var(--blue)"></circle><circle cx="23" cy="12" r="1.9" style="fill:var(--blue)"></circle><circle cx="29" cy="12" r="1.9" style="fill:var(--blue)"></circle></svg></span><span>Takten</span></button>
        <button aria-label="Toneart" onClick="{{ padShift }}" style="{{ actStyle }}"><span aria-hidden="true" style="{{ iconRow }}"><span style="font-family:Fortegn,Edwin,Georgia,serif;font-size:23px">♭♯</span></span><span>Toneart</span></button>
        <button aria-label="Taktart" onClick="{{ padMeter }}" style="{{ actStyle }}"><span aria-hidden="true" style="{{ iconRow }}"><span style="font-family:Fortegn,Edwin,Georgia,serif;font-weight:700;font-size:15px;line-height:13px;text-align:center">3<br>4</span></span><span>Taktart</span></button>
      </div>
    </div>
  </sc-if>

  <sc-if value="{{ menuOpen }}">
    <button aria-label="Lukk menyen" onClick="{{ closeMenu }}" style="{{ backdrop }}"></button>
    <div data-menu="{{ menuTop }}" data-kind="{{ formKind }}" style="{{ menuStyle }}">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:2px 6px"><b>{{ menuTitle }}</b><span style="color:var(--soft);font-size:15px">{{ menuPart }}</span></div>
      <sc-if value="{{ menuMain }}">
        <div data-barmenu="1" style="display:flex;flex-direction:column;gap:6px">
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px">
            <button onClick="{{ insBefore }}" style="height:50px;border-radius:12px;background:var(--key)">+ Takt før</button>
            <button onClick="{{ insAfter }}" style="height:50px;border-radius:12px;background:var(--key)">+ Takt etter</button>
          </div>
          <span style="color:var(--soft);font-size:14px;padding:4px 6px 0">Strek foran</span>
          <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">
            <button onClick="{{ bf0 }}" style="{{ bf0Style }}"><svg aria-hidden="true" width="30" height="24" viewBox="0 0 30 24"><path d="M15 2V22" stroke="currentColor" stroke-width="2"></path></svg><span>Vanlig</span></button>
            <button onClick="{{ bf1 }}" style="{{ bf1Style }}"><svg aria-hidden="true" width="30" height="24" viewBox="0 0 30 24"><path d="M12 2V22M18 2V22" stroke="currentColor" stroke-width="2"></path></svg><span>Dobbel</span></button>
            <button onClick="{{ bf2 }}" style="{{ bf2Style }}"><svg aria-hidden="true" width="30" height="24" viewBox="0 0 30 24"><rect x="7" y="2" width="4" height="20" fill="currentColor"></rect><path d="M15 2V22" stroke="currentColor" stroke-width="1.5"></path><circle cx="21" cy="8" r="2.2" fill="currentColor"></circle><circle cx="21" cy="16" r="2.2" fill="currentColor"></circle></svg><span>Gjenta fra</span></button>
          </div>
          <span style="color:var(--soft);font-size:14px;padding:4px 6px 0">Strek etter</span>
          <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">
            <button onClick="{{ af0 }}" style="{{ af0Style }}"><svg aria-hidden="true" width="30" height="24" viewBox="0 0 30 24"><path d="M15 2V22" stroke="currentColor" stroke-width="2"></path></svg><span>Vanlig</span></button>
            <button onClick="{{ af1 }}" style="{{ af1Style }}"><svg aria-hidden="true" width="30" height="24" viewBox="0 0 30 24"><path d="M12 2V22M18 2V22" stroke="currentColor" stroke-width="2"></path></svg><span>Dobbel</span></button>
            <button onClick="{{ af2 }}" style="{{ af2Style }}"><svg aria-hidden="true" width="30" height="24" viewBox="0 0 30 24"><circle cx="9" cy="8" r="2.2" fill="currentColor"></circle><circle cx="9" cy="16" r="2.2" fill="currentColor"></circle><path d="M15 2V22" stroke="currentColor" stroke-width="1.5"></path><rect x="19" y="2" width="4" height="20" fill="currentColor"></rect></svg><span>Gjenta til</span></button>
          </div>
          <sc-if value="{{ showTimes }}">
            <div style="display:flex;align-items:center;gap:6px"><span style="flex:1;color:var(--soft);font-size:14px;padding-left:6px">Antall ganger</span>
              <sc-for list="{{ timesChoices }}" as="tc"><button onClick="{{ tc.pick }}" style="{{ tc.style }}">{{ tc.label }}</button></sc-for>
            </div>
          </sc-if>
          <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin-top:6px">
            <sc-for list="{{ marks }}" as="mk"><button onClick="{{ mk.pick }}" style="{{ mk.style }}">{{ mk.label }}</button></sc-for>
          </div>
          <div style="display:grid;grid-template-columns:minmax(0,1fr);gap:6px">
            <sc-for list="{{ shifts }}" as="sh"><button onClick="{{ sh.pick }}" style="{{ sh.style }}">{{ sh.label }}</button></sc-for>
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;border-top:1px solid var(--key);padding-top:8px;margin-top:4px">
            <button onClick="{{ clearBar }}" style="height:48px;border-radius:12px;background:var(--shade4)">Tøm takt</button>
            <button onClick="{{ deleteBar }}" style="height:48px;border-radius:12px;background:var(--redbg2);color:var(--red);font-weight:700">Slett takt</button>
          </div>
        </div>
      </sc-if>
      <sc-if value="{{ menuRef }}">
        <div style="display:flex;flex-direction:column;gap:6px">
          <div style="display:flex;align-items:center;gap:6px"><span style="flex:1;color:var(--soft);font-size:14px;padding-left:6px">Antall ganger</span>
            <sc-for list="{{ timesChoices }}" as="tc"><button onClick="{{ tc.pick }}" style="{{ tc.style }}">{{ tc.label }}</button></sc-for>
          </div>
          <span style="color:var(--soft);font-size:14px;padding:4px 6px 0">Ny toneart</span>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px">
            <sc-for list="{{ shifts }}" as="sh"><button onClick="{{ sh.pick }}" style="{{ sh.style }}">{{ sh.label }}</button></sc-for>
          </div>
          <button onClick="{{ unfold }}" style="height:48px;border-radius:12px;background:var(--key)">Skriv ut taktene</button>
          <button onClick="{{ removeRef }}" style="height:48px;border-radius:12px;background:var(--redbg2);color:var(--red);font-weight:700">Fjern</button>
        </div>
      </sc-if>
      <sc-if value="{{ menuMeter }}">
        <div style="display:flex;flex-direction:column;gap:8px">
          <div style="display:flex;background:var(--key);border-radius:26px;padding:4px;gap:4px">
            <button onClick="{{ fromHere }}" style="{{ fromStyle }}">Herfra</button>
            <button onClick="{{ onlyHere }}" style="{{ oneStyle }}">Bare denne takta</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px">
            <sc-for list="{{ meterKeys }}" as="mt"><button onClick="{{ mt.pick }}" style="{{ mt.style }}">{{ mt.label }}</button></sc-for>
          </div>
          <span style="color:var(--soft);font-size:14px;padding:2px 2px 0">Annen</span>
          <div style="display:flex;align-items:center;justify-content:space-between">
            <button aria-label="Færre slag" onClick="{{ lessTop }}" style="{{ stepStyle }}">−</button>
            <b data-top="1" style="font-size:24px;min-width:30px;text-align:center">{{ topNow }}</b>
            <button aria-label="Flere slag" onClick="{{ moreTop }}" style="{{ stepStyle }}">+</button>
            <span style="font-size:22px;color:var(--soft)">/</span>
            <button aria-label="Lengre slag" onClick="{{ lessUnit }}" style="{{ stepStyle }}">−</button>
            <b style="font-size:24px;min-width:22px;text-align:center">{{ unitNow }}</b>
            <button aria-label="Kortere slag" onClick="{{ moreUnit }}" style="{{ stepStyle }}">+</button>
          </div>
          <button onClick="{{ useOwn }}" style="height:52px;border-radius:12px;background:var(--fill);color:#fff;font-weight:700">Bruk {{ ownName }}</button>
        </div>
      </sc-if>
      <sc-if value="{{ menuName }}">
        <div style="display:flex;flex-direction:column;gap:6px">
          <div style="display:flex;gap:6px">
            <input aria-label="Navn på delen" placeholder="Navn på delen" maxlength="20" autocapitalize="sentences" value="{{ partName }}" onChange="{{ typePart }}" onKeyDown="{{ partKey }}" style="flex:1;min-width:0;height:48px;box-sizing:border-box;border:2px solid var(--line);border-radius:12px;padding:0 12px;font-size:19px">
            <button onClick="{{ nameIt }}" style="height:48px;padding:0 18px;border-radius:12px;background:var(--fill);color:#fff;font-weight:700">OK</button>
          </div>
          <button onClick="{{ back }}" style="height:44px;background:transparent;color:var(--blue)">‹ Tilbake</button>
        </div>
      </sc-if>
      <sc-if value="{{ menuSub }}">
        <div style="display:flex;flex-direction:column;gap:6px">
          <sc-if value="{{ menuOther }}">
            <div style="display:flex;gap:6px">
              <b data-where="1" style="display:none;align-self:center;white-space:nowrap;font-family:Trekant,Fortegn,'Atkinson Hyperlegible',system-ui,sans-serif;font-size:22px;font-weight:400">{{ typedFor }}</b>
              <input aria-label="Skriv akkord" placeholder="Skriv akkord, f.eks. C7♭9♯11" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" value="{{ typedChord }}" onChange="{{ typeChord }}" onKeyDown="{{ chordKey }}" style="flex:1;min-width:0;height:48px;box-sizing:border-box;border:2px solid var(--line);border-radius:12px;padding:0 12px;font-size:17px">
              <button data-use="1" onClick="{{ useChord }}" style="height:48px;padding:0 16px;border-radius:12px;background:var(--fill);color:#fff;font-weight:700">Bruk</button>
            </div>
          </sc-if>
          <div data-choices="1" style="{{ choicesStyle }}">
            <sc-for list="{{ choices }}" as="ch"><button onClick="{{ ch.pick }}" style="{{ ch.style }}">{{ ch.label }}</button></sc-for>
          </div>
          <sc-if value="{{ hasParens }}">
            <div data-parens="1" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;border-top:1px solid var(--key);padding-top:8px;margin-top:2px">
              <sc-for list="{{ parenKeys }}" as="pk"><button aria-label="{{ pk.name }}" aria-pressed="{{ pk.on }}" onClick="{{ pk.pick }}" style="{{ pk.style }}"><b style="font-size:22px;font-weight:700">{{ pk.sign }}</b>{{ pk.label }}</button></sc-for>
            </div>
          </sc-if>
          <sc-if value="{{ canBack }}"><button onClick="{{ back }}" style="height:44px;background:transparent;color:var(--blue)">‹ Tilbake</button></sc-if>
        </div>
      </sc-if>
    </div>
  </sc-if>

  <sc-if value="{{ tempoOpen }}">
    <button aria-label="Lukk tempo og feel" onClick="{{ closeTempo }}" style="{{ backdrop }}"></button>
    <div data-window="1" style="{{ tempoBox }}">
      <b style="padding-left:4px">Tempo og feel</b>
      <button data-tap onPointerDown="{{ tap }}" onClick="{{ tapKey }}" style="height:120px;border-radius:16px;background:var(--tint);color:var(--blue);font-size:22px;font-weight:700">Tap tempo her</button>
      <div style="display:flex;align-items:center;justify-content:center;gap:14px">
        <button aria-label="Saktere" onClick="{{ slower }}" style="width:58px;height:52px;border-radius:14px;background:var(--key);font-size:26px;font-weight:700">−</button>
        <label style="display:flex;align-items:center;gap:8px;font:400 26px/1 Fortegn,'Atkinson Hyperlegible',system-ui,sans-serif"><svg aria-label="fjerdedel" width="13" height="26" viewBox="0 0 11 21"><ellipse cx="4.6" cy="17" rx="4.6" ry="3.5" transform="rotate(-20 4.6 17)" fill="currentColor"></ellipse><rect x="7.7" y="1" width="1.6" height="15.6" fill="currentColor"></rect></svg>=
          <input inputmode="numeric" aria-label="Tempo" placeholder="–" value="{{ bpmValue }}" onChange="{{ typeBpm }}" onBlur="{{ endBpm }}" style="width:92px;height:52px;box-sizing:border-box;border:2px solid var(--line);border-radius:12px;background:var(--card);text-align:center;font:400 26px/1 Fortegn,'Atkinson Hyperlegible',system-ui,sans-serif">
        </label>
        <button aria-label="Fortere" onClick="{{ faster }}" style="width:58px;height:52px;border-radius:14px;background:var(--key);font-size:26px;font-weight:700">+</button>
      </div>
      <sc-if value="{{ hasFeel }}">
        <div style="display:flex;flex-direction:column;gap:8px;align-items:center">
          <div style="display:flex;background:var(--key);border-radius:26px;padding:4px;gap:4px"><sc-for list="{{ feels }}" as="f"><button onClick="{{ f.pick }}" style="{{ f.style }}">{{ f.label }}</button></sc-for></div>
          <div style="display:flex;background:var(--key);border-radius:26px;padding:4px;gap:4px"><sc-for list="{{ subs }}" as="f"><button onClick="{{ f.pick }}" style="{{ f.style }}">{{ f.label }}</button></sc-for></div>
        </div>
      </sc-if>
      <button onClick="{{ closeTempo }}" style="height:52px;border-radius:14px;background:var(--fill);color:#fff;font-weight:700">Ferdig</button>
    </div>
  </sc-if>

  <sc-if value="{{ keysOpen }}">
    <button aria-label="Lukk lista" onClick="{{ closeKeys }}" style="{{ backdrop }}"></button>
    <div style="{{ keysStyle }}">
      <sc-if value="{{ forBar }}"><div style="display:flex;gap:2px;background:var(--key);border-radius:22px;padding:3px;margin-bottom:4px"><sc-for list="{{ listModes }}" as="lm"><button onClick="{{ lm.pick }}" style="{{ lm.style }}">{{ lm.label }}</button></sc-for></div></sc-if>
      <sc-for list="{{ keyRows }}" as="k"><button aria-label="{{ k.label }}" onClick="{{ k.pick }}" style="{{ k.style }}"><span style="{{ k.majorStyle }}">{{ k.major }}</span><span style="text-align:center;color:var(--line)">/</span><span style="{{ k.minorStyle }}">{{ k.minor }}</span></button></sc-for>
    </div>
  </sc-if>

  <sc-if value="{{ toast }}">
    <div data-toast="1" style="{{ toastStyle }}">
      <span>{{ toast }}</span>
      <sc-if value="{{ canKeep }}"><button onClick="{{ moveToo }}" style="height:40px;padding:0 16px;border-radius:10px;background:var(--card);font-weight:700;white-space:nowrap">Flytt akkordene</button></sc-if>
      <sc-if value="{{ canUndo }}"><button onClick="{{ undo }}" style="height:40px;padding:0 16px;border-radius:10px;background:var(--card);font-weight:700">Angre</button></sc-if>
      <button aria-label="Lukk meldingen" onClick="{{ hush }}" style="width:40px;height:40px;background:transparent;color:#fff">✕</button>
    </div>
  </sc-if>

  <sc-if value="{{ asking }}">
    <button aria-label="Rediger videre" onClick="{{ keepOn }}" style="{{ backdrop }}"></button>
    <div role="alertdialog" aria-label="{{ askTitle }}" style="{{ askStyle }}">
      <b style="font-size:21px">{{ askTitle }}</b>
      <div style="display:flex;gap:10px;justify-content:flex-end">
        <button onClick="{{ keepOn }}" style="height:52px;padding:0 20px;border-radius:12px;background:var(--key)">Rediger videre</button>
        <button onClick="{{ dropAll }}" style="height:52px;padding:0 20px;border-radius:12px;background:#c3261f;color:#fff;font-weight:700">{{ dropLabel }}</button>
      </div>
    </div>
  </sc-if>
</div>`;

class Arket {
  // state: the chart itself and what is being done with it. ctx: what the app gives (size, and where changes go).
  constructor(state, ctx) {
    this.ctx = ctx || {};
    this.state = state;
    if (state.parts && state.parts.length) {
      this.state = Object.assign({}, state, { parts: modern(this.copy(state.parts), state.meter) });
      this.stamp(this.state.parts);
    }
  }
  // Each bar knows the time signature in force: the song's, until a bar says a new one («meter»). A bar can also have
  // one of its own («own»).
  stamp(parts, meter) {
    let m = meter || this.d().meter;
    for (const part of parts) if (!part.ref) for (const bar of part.bars) { if (bar.meter) m = bar.meter; bar._m = m; }
    return parts;
  }
  // after bars have been moved, added or taken away, every bar keeps the time signature it had
  remark(parts) {
    let song = this.d().meter, here = null;
    for (const part of parts) if (!part.ref) for (const bar of part.bars) {
      const m = bar._m || here || song;
      if (here === null) { song = m; delete bar.meter; } else if (m !== here) bar.meter = m; else delete bar.meter;
      here = m;
    }
    return song;
  }
  ch(i, q) { return { i: i, q: q || '', bass: null }; }
  bar(c) { return { c: [c || null], hold: false, before: '', after: '', times: 2, stop: false, ending: 0 }; }
  bars(n) { return Array.from({ length: n }, () => this.bar()); }
  touched(x) { return x.c.some(Boolean) || x.hold || x.stop || !!x.own || !!x.ending || !!x.before || !!x.after || !!x.key || !!x.meter; }
  blank(part) { return !part.ref && !part.name && !part.bars.some((x) => this.touched(x)); }
  blankPart() { return { name: '', bars: [this.bar()] }; }
  // a bar that only says a new key or time signature
  onlyKey(x) { return !!(x.key || x.meter) && !this.touched(Object.assign({}, x, { key: undefined, meter: undefined })); }
  ref(name, times) { return { ref: name, name: '', bars: [], times: times || 1 }; }
  d() { return this.state; }
  set(patch) {
    let next = Object.assign({}, this.state, patch);
    // an empty place that was chosen is forgotten when you go anywhere else
    if ((patch.cur || patch.parts || patch.screen) && patch.slot === undefined) next.slot = null;
    // the keyboard's own place is left when another place is chosen in another way
    if ((patch.cur || patch.parts || patch.screen || patch.slot !== undefined) && patch.kpos === undefined) { next.kpos = null; next.kroll = false; next.typing = null; }
    // a bar waits for its second chord («2 per takt») only as long as nothing else is chosen
    if ((patch.cur || patch.screen || patch.slot !== undefined || patch.adv !== undefined) && patch.half === undefined) next.half = false;
    if (patch.cur || patch.parts) next = this.swept(next);
    this.state = next;
    if (patch.parts || patch.meter) this.stamp(next.parts, next.meter);
    if (this.ctx.update) this.ctx.update();
  }
  // a place for one more chord that was left empty goes when you go on to another bar
  noHoles(bar) {
    for (let h = bar.c.length - 1; h >= 0; h -= 1) if (!bar.c[h]) { bar.c.splice(h, 1); if (bar.at) bar.at.splice(h, 1); }
    if (!bar.c.length) bar.c = [null];
  }
  swept(state) {
    const left = (x, p, b) => (p !== state.cur.p || b !== state.cur.b) && x.c.length > 1 && x.c.includes(null);
    if (!state.parts.some((part, p) => !part.ref && part.bars.some((x, b) => left(x, p, b)))) return state;
    const parts = this.copy(state.parts);
    parts.forEach((part, p) => { if (!part.ref) part.bars.forEach((x, b) => { if (left(x, p, b)) this.noHoles(x); }); });
    return Object.assign({}, state, { parts: parts });
  }
  commit(patch) {
    const d = this.d();
    if (patch.parts) this.sync(patch.parts);
    this.set(Object.assign({ hist: d.hist.concat([{ parts: d.parts, cur: d.cur, adv: d.adv, half: d.half, setup: { meter: d.meter } }]).slice(-60), canUndo: false, toast: '', keep: null }, patch));
  }
  undo() {
    const d = this.d();
    if (!d.hist.length) { this.set({ toast: 'Ingenting å angre', canUndo: false }); return; }
    const last = d.hist[d.hist.length - 1];
    this.set(Object.assign({ parts: last.parts, cur: last.cur, adv: last.adv, half: !!last.half, hist: d.hist.slice(0, -1), menu: null, bass: false, toast: '', canUndo: false, picked: null }, last.setup || {}));
  }
  copy(x) { return JSON.parse(JSON.stringify(x)); }
  filled(bar) { return !!bar && (bar.hold || bar.c.some(Boolean)); }
  // where the chord after a bar goes: the next bar, but never on top of the next part
  after(parts, cur) {
    const nx = this.nextBar(cur, parts);
    return nx.p !== cur.p && this.filled(parts[nx.p].bars[nx.b]) ? { p: cur.p, b: parts[cur.p].bars.length, h: 0 } : nx;
  }
  filledAfter(parts, cur) { const t = this.after(parts, cur); return this.filled(parts[t.p].bars[t.b]); }
  // where writing goes on in a part: after its last written bar, never in one
  onward(parts, p) {
    let b = -1;
    parts[p].bars.forEach((x, i) => { if (this.filled(x)) b = i; });
    return b < 0 ? { cur: { p: p, b: 0, h: 0 }, adv: false } : { cur: { p: p, b: b, h: 0 }, adv: true };
  }
  nextBar(cur, list) {
    const parts = list || this.d().parts;
    const p = cur.p, b = cur.b + 1;
    if (b >= parts[p].bars.length) for (let q = p + 1; q < parts.length; q += 1) if (!parts[q].ref) return { p: q, b: 0, h: 0 };
    return { p: p, b: b, h: 0 };
  }
  target(onward) {
    const d = this.d();
    if (!d.adv || (d.slot !== null && !onward)) return d.cur;
    if (!onward && this.waiting() !== null && this.filledAfter(d.parts, d.cur)) return d.cur;
    const t = this.nextBar(d.cur), bar = d.parts[t.p].bars[t.b], from = d.parts[d.cur.p].bars[d.cur.b];
    // the bar a tied chord went into is written already
    return this.after(d.parts, from.tie && bar && bar.c.length === 1 && bar.c[0] && bar.c[0].carried ? t : d.cur);
  }
  mod(a, n) { return ((a % n) + n) % n; }
  // a key is its signature (-7 … 7), as in the app: F and Dm are the same -1. L is a place on the line of fifths (C = 0).
  // Chords are kept as semitones above the major key of the signature, so a change between F and Dm moves nothing.
  tonicL(x) { return x.key + (x.minor ? 3 : 0); }
  off(K) { return (K || this.d()).minor ? 9 : 0; }
  // A new key in the middle of the song is kept on the bar where it starts, as steps from the key of the song, so it
  // moves along when the whole song is transposed. Chords are counted from the key in force, and so move with it.
  pc(f) { return this.mod(f * 7, 12); }
  resolve(k) {
    const d = this.d(), pc = this.mod(this.pc(d.key) + k.step, 12);
    let f = k.base === d.key && this.pc(k.f) === pc ? k.f : [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5][pc];
    if (pc === 6 && k.minor && k.base !== d.key) f = -6;
    return { key: f, minor: k.minor };
  }
  asBarKey(K) { const d = this.d(); return { step: this.mod(this.pc(K.key) - this.pc(d.key), 12), f: K.key, base: d.key, minor: K.minor }; }
  // the key in force in a bar, or before the bar's own change
  keyAt(parts, p, b, before) {
    const d = this.d();
    let K = { key: d.key, minor: d.minor };
    for (let q = 0; q <= p && q < parts.length; q += 1) {
      if (parts[q].ref) continue;
      const last = q < p ? parts[q].bars.length - 1 : Math.min(b - (before ? 1 : 0), parts[q].bars.length - 1);
      for (let a = 0; a <= last; a += 1) if (parts[q].bars[a].key) K = this.resolve(parts[q].bars[a].key);
    }
    return K;
  }
  moved(c, from, to) {
    if (!c || c.nc || c.rest) return c;
    const by = this.pc(from.key) - this.pc(to.key);
    return this.respelled(Object.assign({}, c, { i: this.mod(c.i + by, 12), bass: c.bass === null ? null : this.mod(c.bass + by, 12) }), this.majorLetter(from) - this.majorLetter(to));
  }
  pcOf(x) { return this.mod(this.tonicL(x) * 7, 12); }
  spell(L) {
    const letter = ['F', 'C', 'G', 'D', 'A', 'E', 'H'][this.mod(L + 1, 7)], acc = Math.floor((L + 1) / 7);
    if (letter === 'H' && acc === -1) return 'B♭';
    if (letter === 'H' && this.ctx.hb === 'B') return 'B' + (acc > 0 ? '♯'.repeat(acc) : '♭'.repeat(-acc));
    return letter + (acc > 0 ? '♯'.repeat(acc) : '♭'.repeat(-acc));
  }
  // never double sharps or flats, and E♯, H♯, C♭, F♭ only where the key itself has them (the app's own rule)
  simple(L, sig) {
    if (L >= sig - 1 && L <= sig + 5) return L;
    while (L > 10) L -= 12;
    while (L < -6) L += 12;
    return L;
  }
  // A chord can carry how it is to be spelled: s is the letter, counted from the tonic of the major key, and bs the
  // same for the bass. Without it the key decides. So D/F♯ in C stays D/F♯, and is G/H in F.
  majorLetter(K) { return 'CDEFGAH'.indexOf('FCGDAEH'[this.mod(K.key + 1, 7)]); }
  letterOf(L) { return 'CDEFGAH'.indexOf('FCGDAEH'[this.mod(L + 1, 7)]); }
  // may the note be written so? never double sharps or flats; E♯, H♯, C♭ and F♭ only where the key has them
  may(l, acc, K) {
    if (Math.abs(acc) > 1) return false;
    const L = [0, 2, 4, -1, 1, 3, 5][l] + 7 * acc, rare = (acc > 0 && (l === 2 || l === 6)) || (acc < 0 && (l === 0 || l === 3));
    return !rare || (L >= K.key - 1 && L <= K.key + 5);
  }
  accOf(i, l, K) { return this.mod(this.pc(K.key) + i - [0, 2, 4, 5, 7, 9, 11][l] + 6, 12) - 6; }
  // the place of a note on the line of fifths (C = 0)
  lineOf(i, K, s) {
    const k = K || this.d();
    if (s !== undefined && s !== null) {
      const l = this.mod(this.majorLetter(k) + s, 7), acc = this.accOf(i, l, k);
      if (this.may(l, acc, k)) return [0, 2, 4, -1, 1, 3, 5][l] + 7 * acc;
    }
    return this.simple(this.tonicL(k) + [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5][this.mod(i - this.off(k), 12)], k.key);
  }
  noteName(i, K, s) { return this.spell(this.lineOf(i, K, s)); }
  stepOf(i, K, s) { return this.mod(this.letterOf(this.lineOf(i, K, s)) - this.majorLetter(K), 7); }
  // the letters of a chord that moves with its key, or stays while the key changes
  respelled(c, by) {
    if (c.s !== undefined) c.s = this.mod(c.s + by, 7);
    if (c.bs !== undefined) c.bs = this.mod(c.bs + by, 7);
    return c;
  }
  // jazz writing: a triangle for maj7, a slashed ring for half diminished
  qText(q) {
    if (this.d().look !== 'jazz') return q;
    const s = (this.ctx && this.ctx.signs) || { maj: 'tri', half: 'm7', dim: 'ring' };
    const maj = s.maj === 'tri' ? { 'maj7': '△7', 'maj9': '△9', 'm(maj7)': 'm△7', 'm(maj9)': 'm△9' } : {};
    const dim = s.dim === 'ring' ? { 'dim': '°', 'dim7': '°7' } : {};
    return maj[q] || dim[q] || (q === 'm7♭5' && s.half === 'ring' ? 'ø' : q);
  }
  chordName(c, K) { return c.rest ? '' : c.nc ? 'N.C.' : (c.open ? '(' : '') + this.noteName(c.i, K, c.s) + this.qText(c.q) + (c.bass === null ? '' : '/' + this.noteName(c.bass, K, c.bs)) + (c.close ? ')' : ''); }
  nameOfKey(f, minor) {
    const name = minor ? ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'H', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'][f + 7] + 'm'
      : ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'H', 'F♯', 'C♯'][f + 7];
    return this.ctx && this.ctx.hb === 'B' ? name.replace(/^H/, 'B') : name;
  }
  keyName() { const d = this.d(); return this.nameOfKey(d.key, d.minor); }
  stepKey(by) {
    const d = this.d(), pc = this.mod(d.key * 7 + by, 12);
    // as in the app: E♭m is met far more often than D♯m
    this.set({ key: pc === 6 && d.minor ? -6 : [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5][pc] });
  }
  // where in the bar the chords come, counted in eighths (a sixteenth is half a one): how many the bar holds, and
  // where each chord starts
  sigName(bar) { return bar.own || bar._m || this.d().meter; }
  sigOf(bar) { return this.sigName(bar).split('/').map(Number); }
  slotsIn(bar) { const [n, unit] = this.sigOf(bar); return n * 8 / unit; }
  // eighths in a beat: a half note in 2/2, a dotted quarter in 6/8 and the like, else a quarter
  beatOf(bar) { const [n, unit] = this.sigOf(bar); return unit === 2 ? 4 : unit === 8 && n % 3 === 0 ? 3 : 2; }
  places(bar) {
    const N = this.slotsIn(bar), n = bar.c.length;
    if (bar.at && bar.at.length === n && bar.at.every((x) => x < N)) return bar.at;
    const usual = this.beatOf(bar) === 3
      ? { 3: [[0], [0, 2], [0, 1, 2]], 6: [[0], [0, 3], [0, 2, 4], [0, 2, 3, 5]] }
      : { 4: [[0], [0, 2], [0, 2, 3], [0, 1, 2, 3]], 6: [[0], [0, 4], [0, 2, 4], [0, 2, 4, 5]], 8: [[0], [0, 4], [0, 4, 6], [0, 2, 4, 6]] };
    const beat = this.beatOf(bar), beats = Math.floor(N / beat);
    // in other bars the chords go on beats, where there are enough of them
    return (usual[N] && usual[N][n - 1]) || bar.c.map((c, i) => (n <= beats ? Math.ceil(i * beats / n) * beat : Math.floor(i * N / n)));
  }
  lengths(bar) { const at = this.places(bar), N = this.slotsIn(bar); return at.map((x, i) => (i + 1 < at.length ? at[i + 1] : N) - x); }
  offBeat(bar) { return this.places(bar).some((x) => x % this.beatOf(bar) !== 0); }
  // from one note of the written rhythm to the next: a dot stands clear of the note after it
  noteRoom(n) { return 19 + (n.dot ? 11 : 0) + (n.type === '16th' ? 2 : 0); }
  // as in the app: chords spread evenly on the beats speak for themselves, otherwise the rhythm is written under them
  needsRhythm(bar) { return bar.c.length > 1 && (!!bar.tie || this.offBeat(bar) || new Set(this.lengths(bar)).size > 1 || bar.c.some((c) => !!c && (c.rest || c.nc))); }
  // the rests that fill a stretch of the bar, in eighths: a rest never crosses a beat it should not hide
  rests(from, to, N, beat) {
    const out = [];
    let pos = from;
    while (pos < to) {
      const room = to - pos;
      let v = [1, 'eighth', false];
      if (from === 0 && to === N) v = [N, 'whole', false];
      else if (pos % 1 || room < 1) v = [.5, '16th', false];
      else if (beat === 3) { if (pos % 3 === 0 && room >= 2) v = room >= 3 ? [3, 'quarter', true] : [2, 'quarter', false]; }
      else if (pos % 2 === 0 && room >= 2) v = N === 8 && pos % 4 === 0 && room >= 4 ? [4, 'half', false] : [2, 'quarter', false];
      out.push({ at: pos, len: v[0], type: v[1], dot: v[2], tie: false, rest: true });
      pos += v[0];
    }
    return out;
  }
  // the note values of the bar (the app's rhythmFrom, in eighths)
  rhythm(bar) {
    const N = this.slotsIn(bar), beat = this.beatOf(bar), out = [];
    const edges = [...new Set([0, ...this.places(bar), N])].sort((a, b) => a - b);
    const values = [[8, 'whole', false], [6, 'half', true], [4, 'half', false], [3, 'quarter', true], [2, 'quarter', false], [1.5, 'eighth', true], [1, 'eighth', false], [.5, '16th', false]];
    for (let i = 1; i < edges.length; i += 1) {
      let pos = edges[i - 1];
      const item = bar.c[this.places(bar).indexOf(pos)];
      if (item && item.rest) { out.push(...this.rests(pos, edges[i], N, beat)); continue; }
      while (pos < edges[i]) {
        const room = edges[i] - pos;
        // in 6/8 a value longer than the beat has to be a whole number of beats, so the second beat is seen
        // before a chord on a sixteenth the beats are written out whole, so that the one it falls in is seen
        const [len, type, dot] = values.find(([v]) => v <= room && (pos % beat === 0 ? (beat !== 3 || v <= 3 || v % 3 === 0) && !(edges[i] % 1 && v > beat && v % beat) : v <= beat - pos % beat));
        out.push({ at: pos, len: len, type: type, dot: dot, tie: pos + len < edges[i] });
        pos += len;
      }
    }
    if (bar.tie && out.length) out[out.length - 1].tie = true;
    return out;
  }
  odd(bar) { return this.places(bar).some((x) => x % 1 !== 0); }
  fine(bar) { return !!this.d().six || this.odd(bar); }
  // where a bar has its chords is only kept when it is not the usual way
  setPlaces(bar, at) {
    delete bar.at;
    if (String(this.places(bar)) !== String(at)) bar.at = at;
  }
  // the chord that sounds as a bar begins: the last one written before it (null when the bar is the first with chords)
  soundingInto(parts, p, b) {
    for (let q = p, a = b - 1; q >= 0; q -= 1, a = q >= 0 && !parts[q].ref ? parts[q].bars.length - 1 : -1) {
      for (; !parts[q].ref && a >= 0; a -= 1) {
        const last = parts[q].bars[a].c.filter(Boolean).pop();
        if (!last) continue;
        const chord = Object.assign({}, this.moved(last, this.keyAt(parts, q, a), this.keyAt(parts, p, b)));
        delete chord.fermata; delete chord.carried;
        return chord;
      }
    }
    return null;
  }
  // the chord goes to the place it is given and the others stay where they are; a chord that stood there makes way.
  // Beat 1 is never left empty: when that chord is moved away, the one from the bar before is written there
  moveChord(h, slot) {
    const d = this.d(), parts = this.copy(d.parts), bar = parts[d.cur.p].bars[d.cur.b];
    const at = this.places(bar).slice();
    if (h < 0 || h >= at.length || slot < 0 || slot >= this.slotsIn(bar) || slot === at[h] || !bar.c[h]) return;
    if (!h && bar.c[h].carried) { this.set({ toast: 'Akkorden er bundet fra takta før', canUndo: false }); return; }
    const first = h ? null : this.soundingInto(parts, d.cur.p, d.cur.b);
    if (!h && !first) { this.set({ toast: 'Slag 1 må ha en akkord', canUndo: false }); return; }
    const moved = bar.c[h], last = bar.c[bar.c.length - 1], gone = at.includes(slot) ? bar.c[at.indexOf(slot)] : null;
    const items = bar.c.map((c, i) => ({ c: c, at: at[i] })).filter((x, i) => i !== h && x.at !== slot);
    items.push({ c: moved, at: slot });
    if (first) items.push({ c: first, at: at[0] });
    items.sort((x, y) => x.at - y.at);
    bar.c = items.map((x) => x.c);
    this.setPlaces(bar, items.map((x) => x.at));
    if (bar.c[bar.c.length - 1] !== last) delete bar.tie;
    const K = this.keyAt(parts, d.cur.p, d.cur.b), was = gone ? (gone.rest ? 'Pausen' : this.chordName(gone, K)) : '';
    const put = !first ? '' : first.rest ? 'Pause' : first.nc ? 'N.C.' : this.chordName(first, K);
    const toast = was ? was + ' er erstattet' : put ? put + ' fra takta før står på slag 1' : '';
    this.commit({ parts: parts, cur: { p: d.cur.p, b: d.cur.b, h: bar.c.indexOf(moved) }, toast: toast, canUndo: !!toast });
  }
  holdsOver(parts, p, b, chord) {
    const at = this.nextBar({ p: p, b: b }, parts), next = parts[at.p].bars[at.b], first = next && next.c[0];
    return !!chord && !chord.rest && !chord.nc && (!first || this.same(this.moved(chord, this.keyAt(parts, p, b), this.keyAt(parts, at.p, at.b)), first));
  }
  // the bar as it is shown: without a tie that has nowhere to go
  shown(parts, p, b) {
    const bar = parts[p].bars[b];
    return bar && bar.tie && !this.holdsOver(parts, p, b, bar.c[bar.c.length - 1]) ? Object.assign({}, bar, { tie: false }) : bar;
  }
  tiedTo(parts, p, b) {
    let q = p, a = b - 1;
    while (a < 0 && q > 0) { q -= 1; a = parts[q].ref ? -1 : parts[q].bars.length - 1; }
    if (a < 0) return false;
    const bar = this.shown(parts, q, a);
    return !!bar.tie && bar.c.length > 1;
  }
  same(a, b) { return !!a && !!b && !a.rest && !a.nc && !b.rest && !b.nc && a.i === b.i && a.q === b.q && a.bass === b.bass; }
  // a tie only goes into the same chord, and a chord that came with a tie lives and dies with it
  sync(parts) {
    const all = [], keys = [];
    parts.forEach((part, p) => { if (!part.ref) part.bars.forEach((bar, b) => { all.push(bar); keys.push(this.keyAt(parts, p, b)); }); });
    all.forEach((bar, k) => {
      const first = bar.c[0], prev = all[k - 1];
      if (!first || !first.carried) return;
      const from = prev && prev.tie ? prev.c[prev.c.length - 1] : null;
      if (from && !from.rest && !from.nc) {
        const m = this.moved(from, keys[k - 1], keys[k]);
        bar.c[0] = Object.assign({}, m, { carried: first.carried });
        // the fermata belongs to the bar it was put in
        if (first.fermata) bar.c[0].fermata = true; else delete bar.c[0].fermata;
        return;
      }
      bar.c.shift();
      if (!bar.c.length) bar.c = [null];
      const at = first.carried.at;
      if (at && at.length === bar.c.length) bar.at = at; else delete bar.at;
    });
    all.forEach((bar, k) => {
      if (!bar.tie) return;
      const last = bar.c[bar.c.length - 1], next = all[k + 1];
      if (bar.c.length < 2 || !next || !(next.hold || this.same(this.moved(last, keys[k], keys[k + 1]), next.c[0]))) delete bar.tie;
    });
  }
  // the bars in the order they stand (a repeat of a part holds none of its own)
  inLine(parts) { return parts.filter((x) => !x.ref).flatMap((x) => x.bars); }
  // A bar put in, taken out or moved leaves the other bars as they were: where a tie no longer meets the bar it went
  // into, that bar keeps the chord as its own. `before` is inLine(parts) as it was before the change.
  keepTied(before, parts) {
    const now = this.inLine(parts);
    before.forEach((bar, k) => {
      const next = before[k + 1], at = now.indexOf(bar);
      if (!bar.tie || !next || (at >= 0 && now[at + 1] === next)) return;
      delete bar.tie;
      if (next.c[0]) delete next.c[0].carried;
    });
  }
  // one more bar at the end of a part, which may be in the middle of the song
  grow(parts, p) { const before = this.inLine(parts); parts[p].bars.push(this.bar()); this.keepTied(before, parts); }
  // tying a chord over the barline takes the chord with it into the next bar
  bindOver() {
    const d = this.d(), parts = this.copy(d.parts), bar = parts[d.cur.p].bars[d.cur.b], last = bar.c[bar.c.length - 1];
    if (bar.tie && this.holdsOver(parts, d.cur.p, d.cur.b, last)) { delete bar.tie; this.commit({ parts: parts }); return; }
    let at = this.nextBar({ p: d.cur.p, b: d.cur.b }, parts);
    // a repeat of another part comes next: the chord stays in this part
    if (at.p !== d.cur.p && parts.slice(d.cur.p + 1, at.p).some((x) => x.ref)) at = { p: d.cur.p, b: parts[d.cur.p].bars.length };
    if (at.b >= parts[at.p].bars.length) { this.grow(parts, at.p); this.stamp(parts); }
    const next = parts[at.p].bars[at.b], first = next.c[0];
    const there = this.keyAt(parts, at.p, at.b), m = this.moved(last, this.keyAt(parts, d.cur.p, d.cur.b), there);
    let message = '';
    if (!this.same(m, first)) {
      const item = Object.assign({}, m, { carried: { at: next.at || null } });
      delete item.fermata;
      if (!first) { next.c = [item]; next.hold = false; delete next.at; } else {
        // what stood first there now comes a little later, where there is room for it
        const old = this.places(next).slice(), beat = this.beatOf(next), end = old.length > 1 ? old[1] : this.slotsIn(next);
        const mid = Math.floor(end / 2 / beat) * beat || Math.floor(end / 2) || (end >= 1 ? .5 : 0);
        if (!mid) { this.set({ toast: 'Neste takt er full', canUndo: false }); return; }
        next.c.unshift(item);
        next.at = [0, mid].concat(old.slice(1));
        message = (first.rest ? 'Pausen' : this.chordName(first, there)) + ' er flyttet senere i takta';
      }
    }
    bar.tie = true;
    // when you are writing onwards, the bar the chord went into is the one at hand: one more chord can be put in it
    const on = d.adv ? { p: at.p, b: at.b, h: 0 } : d.cur;
    this.commit({ parts: parts, cur: on, adv: d.adv && !this.filledAfter(parts, on), toast: message, canUndo: !!message });
  }
  removeChord() {
    const d = this.d(), parts = this.copy(d.parts), bar = parts[d.cur.p].bars[d.cur.b];
    if (bar.c.length < 2) return;
    // the others stand where they stood; the one that is first now stands on beat 1
    const at = this.places(bar).slice();
    at.splice(d.cur.h, 1);
    at[0] = 0;
    bar.c.splice(d.cur.h, 1);
    this.setPlaces(bar, at);
    delete bar.tie;
    this.commit({ parts: parts, cur: { p: d.cur.p, b: d.cur.b, h: Math.min(d.cur.h, bar.c.length - 1) }, bass: false });
  }
  save() {
    const d = this.d();
    this.set({ screen: 'edit', setup: null, keys: false, hist: d.hist.concat([{ parts: d.parts, cur: d.cur, adv: d.adv, setup: d.setup }]).slice(-60) });
  }
  write(i, q) {
    this.put(this.ch(i, q));
  }
  // «N.C.» (no chord) and a pause stand in a bar like a chord, on the beat you give them
  noChord() { this.put({ i: null, q: '', bass: null, nc: true }); }
  pause() { this.put({ i: null, q: '', bass: null, rest: true }); }
  // a bar takes a chord on every place it has
  pickSlot(at) { this.set({ slot: at, bass: false, toast: '' }); }
  toggleSix() {
    const d = this.d(), bar = d.parts[d.cur.p].bars[d.cur.b];
    if (d.six && this.odd(bar)) { this.set({ toast: 'Takta har 16-deler', canUndo: false }); return; }
    this.set({ six: !this.fine(bar), slot: d.slot !== null && d.slot % 1 ? null : d.slot, toast: '' });
  }
  // a chord on the empty place that was tapped, between those that are there
  insert(item) {
    const d = this.d(), parts = this.copy(d.parts), bar = parts[d.cur.p].bars[d.cur.b];
    const at = this.places(bar).slice(), after = at.findIndex((x) => x > d.slot), h = after < 0 ? at.length : after;
    if (h === at.length) delete bar.tie;
    at.splice(h, 0, d.slot);
    bar.c.splice(h, 0, item);
    this.setPlaces(bar, at);
    bar.hold = false;
    const cur = { p: d.cur.p, b: d.cur.b, h: h };
    this.commit({ parts: parts, cur: cur, adv: !this.filledAfter(parts, cur), bass: false });
    this.hear();
  }
  // «2 per takt»: the chords go on the first beat and halfway through, one after the other. Null for a bar that
  // cannot be shared so (3/4, 9/8, 5/4).
  halfway(bar) { const N = this.slotsIn(bar); return N / 2 % this.beatOf(bar) === 0 ? N / 2 : null; }
  // the place in the bar that waits for its second chord, or null
  waiting() {
    const d = this.d(), part = d.parts[d.cur.p], bar = part && !part.ref ? part.bars[d.cur.b] : null;
    return d.two && d.half && d.adv && d.slot === null && bar && bar.c.length === 1 && bar.c[0] ? this.halfway(bar) : null;
  }
  second(item) {
    const d = this.d(), parts = this.copy(d.parts), bar = parts[d.cur.p].bars[d.cur.b];
    bar.c.push(item); this.setPlaces(bar, [0, this.halfway(bar)]); delete bar.tie;
    const cur = { p: d.cur.p, b: d.cur.b, h: 1 };
    this.commit({ parts: parts, cur: cur, adv: !this.filledAfter(parts, cur), half: false, bass: false });
    this.hear();
  }
  // the arrow by the beats: on to the first beat of the next bar. Nowhere to go from an empty bar at the end.
  canGoNext() {
    const d = this.d(), part = d.parts[d.cur.p];
    if (!part || part.ref || !part.bars[d.cur.b]) return false;
    return this.filled(part.bars[d.cur.b]) || d.parts.some((x, p) => !x.ref && x.bars.some((y, b) => (p > d.cur.p || (p === d.cur.p && b > d.cur.b)) && this.filled(y)));
  }
  goNext() {
    if (!this.canGoNext()) { this.set({ toast: 'Takta er tom', canUndo: false }); return; }
    const d = this.d();
    // while writing, never on top of the next part; else simply the bar after the chosen one
    const t = d.adv ? this.target(true) : this.nextBar(d.cur);
    this.goTo({ p: t.p, b: t.b, pos: 0 });
  }
  // «2 per takt»: the half of this bar on the sheet that gets the next chord, 1 or 2, or 0
  splitIn(p, b, target) {
    const d = this.d();
    if (!d.two || d.screen !== 'edit' || d.order || d.slot !== null) return 0;
    const here = d.parts[d.cur.p].bars[d.cur.b], cur = d.cur.p === p && d.cur.b === b;
    // one ring at a time: while a bar waits, no other bar has one
    if (this.waiting() !== null) return cur ? 2 : 0;
    const bar = d.parts[p].bars[b] || here;
    if (!bar || this.halfway(bar) === null) return 0;
    if (target && d.adv && target.p === p && target.b === b) return 1;
    return cur && !d.adv && !this.filled(bar) ? 1 : 0;
  }
  toggleTwo() {
    const d = this.d(), part = d.parts[d.cur.p], bar = part && !part.ref ? part.bars[d.cur.b] : null;
    if (!d.two && bar && this.halfway(bar) === null) { this.set({ toast: 'Takta kan ikke deles i to', canUndo: false }); return; }
    const two = !d.two, patch = { two: two, half: false, toast: '' };
    // a bar with one chord is split by the tap: the next chord goes halfway through it
    if (two && bar && bar.c.length === 1 && bar.c[0]) Object.assign(patch, { cur: { p: d.cur.p, b: d.cur.b, h: 0 }, adv: true, half: true, slot: null, kpos: null, typing: null, bass: false });
    // turned off while a bar waits: the next tap must not go on top of the bar after
    else if (this.waiting() !== null) patch.adv = !this.filledAfter(d.parts, d.cur);
    this.set(patch);
  }
  put(item) {
    if (this.d().slot !== null) { this.insert(item); return; }
    if (this.waiting() !== null) { this.second(item); return; }
    const d = this.d(), parts = this.copy(d.parts), t = this.target();
    if (t.b >= parts[t.p].bars.length) this.grow(parts, t.p);
    const bar = parts[t.p].bars[t.b], first = d.adv || !bar.c.some(Boolean);
    if (d.adv) { bar.c = [item]; delete bar.at; delete bar.tie; } else bar.c[t.h] = this.bracketed(item, bar.c[t.h]);
    bar.hold = false;
    const cur = { p: t.p, b: t.b, h: d.adv ? 0 : t.h };
    // the first chord of a bar, with «2 per takt»: the next one goes halfway through the same bar
    const half = !!d.two && first && this.halfway(bar) !== null;
    this.commit({ parts: parts, cur: cur, adv: half || !this.filledAfter(parts, cur), half: half, bass: false });
    this.hear();
  }
  // is there a bar before this one to say «the same» about?
  canRepeat() {
    const d = this.d(), t = this.target();
    return d.parts.some((part, p) => p <= t.p && (part.ref ? p < t.p : part.bars.some((x, b) => (p < t.p || b < t.b) && this.filled(x))));
  }
  again() {
    if (this.d().slot !== null) this.set({ slot: null });
    if (!this.canRepeat()) { this.set({ toast: 'Ingen takt å gjenta', canUndo: false }); return; }
    const d = this.d(), parts = this.copy(d.parts), t = this.target();
    if (t.b >= parts[t.p].bars.length) this.grow(parts, t.p);
    const bar = parts[t.p].bars[t.b];
    bar.c = [null]; bar.hold = true; delete bar.at; delete bar.tie;
    if (bar.key) this.writeHold(parts, t.p, t.b);
    const cur = { p: t.p, b: t.b, h: 0 };
    this.commit({ parts: parts, cur: cur, adv: !this.filledAfter(parts, cur), bass: false });
  }
  // the chord that ♭, ♯, Dur/Moll and «/ bass» work on, and the key where it stands
  // a bar with nothing in it: a chord can be typed there at once
  blankBar() {
    const d = this.d(), part = d.parts[d.cur.p];
    return d.slot === null && !d.adv && !!part && !part.ref && !!part.bars[d.cur.b] && !part.bars[d.cur.b].c.some(Boolean);
  }
  chosen() {
    if (this.d().slot !== null) return null;
    const d = this.d(), part = d.parts[d.cur.p], c = part && !part.ref && part.bars[d.cur.b] ? part.bars[d.cur.b].c[d.cur.h] : null;
    return c && !c.nc && !c.rest ? { c: c, K: this.keyAt(d.parts, d.cur.p, d.cur.b) } : null;
  }
  // the brackets belong to the place: a new chord where one in brackets stood is in them too
  bracketed(chord, was) {
    if (!chord || !was || chord.nc || chord.rest || was.nc || was.rest) return chord;
    const out = Object.assign({}, chord);
    if (was.open) out.open = true;
    if (was.close) out.close = true;
    return out;
  }
  // «( foran» and «) etter»: on the chosen chord, or off it. False when no chord is chosen.
  paren(side) {
    if (!this.chosen()) return false;
    const d = this.d(), parts = this.copy(d.parts), c = parts[d.cur.p].bars[d.cur.b].c[d.cur.h];
    if (c[side]) delete c[side]; else c[side] = true;
    delete c.carried;
    this.commit({ parts: parts, typing: null, kpos: d.kpos, kroll: d.kroll });
    return true;
  }
  // «)» typed after the chord was set, with the cursor gone on: it belongs to the last chord before the cursor
  parenBefore(side) {
    const d = this.d(), from = this.cursor(), parts = this.copy(d.parts);
    for (let p = from.p; p >= 0; p -= 1) {
      if (parts[p].ref) continue;
      for (let b = p === from.p ? from.b : parts[p].bars.length - 1; b >= 0; b -= 1) {
        const bar = parts[p].bars[b];
        if (!bar) continue;
        const at = this.places(bar);
        for (let h = bar.c.length - 1; h >= 0; h -= 1) {
          const c = bar.c[h];
          if (!c || c.nc || c.rest || (p === from.p && b === from.b && at[h] >= from.pos)) continue;
          if (c[side]) delete c[side]; else c[side] = true;
          // the cursor stays where it was: the next chord is written there
          this.commit({ parts: parts, typing: null, slot: d.slot, kpos: d.kpos, kroll: d.kroll });
          return true;
        }
      }
    }
    return false;
  }
  // the chosen chord, as it sounds (when the speaker is on)
  hear() {
    if (!this.ctx.sound || !this.ctx.soundOn || !this.ctx.soundOn()) return;
    const x = this.chosen();
    if (!x) return;
    const at = (i) => this.mod(this.pc(x.K.key) + i, 12);
    this.ctx.sound({ root: at(x.c.i), name: fileName(x.c.q, false), bass: x.c.bass === null ? null : at(x.c.bass) });
  }
  changeChosen(fn) {
    const d = this.d(), parts = this.copy(d.parts), c = parts[d.cur.p].bars[d.cur.b].c[d.cur.h];
    fn(c);
    delete c.carried;
    this.commit({ parts: parts, bass: false });
    this.hear();
  }
  // the chosen chord a semitone down or up on the same letter, or null when it cannot be written
  shifted(by) {
    const x = this.chosen();
    if (!x) return null;
    const s = this.stepOf(x.c.i, x.K, x.c.s), l = this.mod(this.majorLetter(x.K) + s, 7);
    return this.may(l, this.accOf(x.c.i, l, x.K) + by, x.K) ? { i: this.mod(x.c.i + by, 12), s: s } : null;
  }
  accidental(by) {
    if (!this.chosen()) { this.set({ toast: 'Velg en akkord først', canUndo: false }); return; }
    const to = this.shifted(by);
    if (to) this.changeChosen((c) => { c.i = to.i; c.s = to.s; });
  }
  // neither, for sus, dim, aug and half diminished
  modeOf(q) {
    if (/^m(?!aj)/.test(q) && q !== 'm7♭5') return 'moll';
    return /sus|^(dim|aug|m7♭5)/.test(q) ? '' : 'dur';
  }
  mode(name) {
    const x = this.chosen();
    if (!x) { this.set({ toast: 'Velg en akkord først', canUndo: false }); return; }
    if (this.modeOf(x.c.q) === name) return;
    const dur = Object.assign({ 'm7♭5': '7', sus4: '', sus2: '', '7sus4': '7', dim: '', dim7: '7', aug: '' }, MAJOR);
    const moll = Object.assign({ sus4: 'm', sus2: 'm', '7sus4': 'm7', '7♭9': 'm7', '7♯9': 'm7', '7♯5': 'm7', '7♯11': 'm7', dim: 'm', dim7: 'm7', aug: 'm', 'm7♭5': 'm7' }, MINOR);
    const q = (name === 'moll' ? moll : dur)[x.c.q];
    this.changeChosen((c) => { c.q = q === undefined ? (name === 'moll' ? 'm' : '') : q; });
  }
  // The notes that can stand in the bass: a row of sharps, the plain notes and a row of flats, one column a letter.
  // The notes of the chord itself are marked.
  bassKeys() {
    const x = this.chosen();
    if (!x) return [];
    const c = x.c, K = x.K, out = [];
    for (const acc of [1, 0, -1]) for (let l = 0; l < 7; l += 1) {
      out.push(this.may(l, acc, K) ? { l: l, acc: acc, i: this.mod([0, 2, 4, 5, 7, 9, 11][l] + acc - this.pc(K.key), 12) } : null);
    }
    const q = c.q, small = /^(dim|m7♭5)/.test(q), minor = this.modeOf(q) === 'moll';
    const tones = [q.endsWith('sus4') ? ['kvart', 3, 5] : q === 'sus2' ? ['sekund', 1, 2] : ['ters', 2, minor || small ? 3 : 4],
      ['kvint', 4, small ? 6 : q === 'aug' || q === '7♯5' ? 8 : 7]];
    if (q === 'dim7') tones.push(['septim', 6, 9]);
    else if (/^m?6/.test(q)) tones.push(['sekst', 5, 9]);
    else if (q.includes('maj')) tones.push(['septim', 6, 11]);
    else if (!q.includes('add') && /7|9|11|13/.test(q)) tones.push(['septim', 6, 10]);
    const root = this.majorLetter(K) + this.stepOf(c.i, K, c.s);
    for (const [word, up, semi] of tones) {
      const i = this.mod(c.i + semi, 12), l = this.mod(root + up, 7), acc = this.accOf(i, l, K);
      // where the right name cannot be written (a double sharp), the same sound under another name
      const key = out.find((t) => t && t.l === l && t.acc === acc) || out.find((t) => t && t.i === i && !t.acc) || out.find((t) => t && t.i === i);
      if (key) key.ord = word;
    }
    return out;
  }
  setBass(key) {
    const x = this.chosen();
    if (!x) { this.set({ bass: false }); return; }
    this.changeChosen((c) => {
      if (key) { c.bass = key.i; c.bs = this.mod(key.l - this.majorLetter(x.K), 7); } else { c.bass = null; delete c.bs; }
    });
  }
  modify(kind) {
    const d = this.d();
    const parts = this.copy(d.parts);
    const c = parts[d.cur.p].bars[d.cur.b].c[d.cur.h];
    // on an empty place there is no chord to change: only «Flere …», where one can be typed for that place
    const empty = d.slot !== null;
    if (!empty && (!c || c.nc || c.rest) && !(kind === 'other' && this.blankBar())) { this.set({ toast: 'Velg en akkord først', canUndo: false }); return; }
    if (kind === 'other') { this.set({ menu: { p: d.cur.p, b: d.cur.b, sub: 'other', pad: true }, typedChord: '', toast: '', other: null }); return; }
    if (empty) { this.set({ toast: 'Velg en akkord først', canUndo: false }); return; }
    if (kind === '/') { this.set({ bass: !d.bass, other: null }); return; }
    if (kind === 'dur' || kind === 'moll') { this.mode(kind); return; }
    // the other keys put the ending on and take it off again, and a minor chord stays minor
    const minor = this.modeOf(c.q) === 'moll';
    if (kind === '7') c.q = minor ? (c.q === 'm7' ? 'm' : 'm7') : ({ '7': '', sus4: '7sus4', '7sus4': 'sus4', 'm7♭5': 'm7♭5' }[c.q] ?? '7');
    if (kind === 'maj7') c.q = minor ? (c.q === 'm(maj7)' ? 'm' : 'm(maj7)') : (c.q === 'maj7' ? '' : 'maj7');
    if (kind === 'sus4') c.q = { sus4: '', '7': '7sus4', '7sus4': '7' }[c.q] ?? 'sus4';
    if (kind === '6') c.q = minor ? (c.q === 'm6' ? 'm' : 'm6') : (c.q === '6' ? '' : '6');
    if (kind === 'add9') c.q = minor ? (c.q === 'madd9' ? 'm' : 'madd9') : (c.q === 'add9' ? '' : 'add9');
    delete c.carried;
    this.commit({ parts: parts });
    this.hear();
  }
  // «Annen tone»: the twelve notes as on a piano. It belongs to the place it was opened at, and goes when that is left.
  place() { const d = this.d(); return [d.cur.p, d.cur.b, d.cur.h, d.slot, d.adv].join(); }
  otherShown() { const d = this.d(); return !d.bass && !!d.other && d.other.at === this.place(); }
  openOther() { this.set({ other: { at: this.place(), acc: 0 }, toast: '' }); }
  // a note from the piano is written like any other key; on a chord that is there, it keeps its ending
  pickNote(i, s) {
    const d = this.d();
    this.set({ other: null });
    if (d.slot === null && !d.adv && this.waiting() === null && this.chosen()) {
      this.changeChosen((c) => { if (c.i !== i || c.s !== s) { c.bass = null; delete c.bs; } c.i = i; c.s = s; });
    } else this.put({ i: i, s: s, q: '', bass: null });
  }
  // the chord typed under «Flere …», in the place of the chosen one
  useTyped(menu, text) {
    const d = this.d(), K = this.keyAt(d.parts, menu.p, menu.b), chord = this.parsed(text, K);
    if (!String(text || '').trim()) return;
    if (!chord) { this.set({ toast: 'Ukjent akkord. Eksempel: Am7, F♯m, G/H.', canUndo: false }); return; }
    if (d.slot !== null) {
      this.insert(chord);
      this.set({ menu: null, typedChord: '' });
      return;
    }
    if (this.blankBar()) { this.put(chord); this.set({ menu: null, typedChord: '' }); return; }
    const parts = this.copy(d.parts), c = parts[menu.p].bars[menu.b].c[d.cur.h];
    if (!c || c.nc || c.rest) { this.set({ menu: null }); return; }
    delete c.bs; delete c.carried;
    Object.assign(c, chord);
    this.commit({ parts: parts, menu: null, typedChord: '' });
    this.hear();
  }
  /* ---- the keyboard of a computer ---- */
  // where it writes: the bar, and the count in it (in eighths)
  cursor() {
    const d = this.d();
    if (d.kpos !== null && d.kpos !== undefined) return { p: d.cur.p, b: d.cur.b, pos: d.kpos };
    if (d.slot !== null) return { p: d.cur.p, b: d.cur.b, pos: d.slot };
    if (this.waiting() !== null) return { p: d.cur.p, b: d.cur.b, pos: this.waiting() };
    if (d.adv) { const t = this.target(); return { p: t.p, b: t.b, pos: 0 }; }
    const bar = d.parts[d.cur.p].bars[d.cur.b];
    return { p: d.cur.p, b: d.cur.b, pos: this.places(bar)[Math.min(d.cur.h, bar.c.length - 1)] || 0 };
  }
  // the cursor there; a bar that is not there yet is made
  goTo(c, rolled) {
    let parts = this.d().parts;
    if (c.b >= parts[c.p].bars.length) {
      parts = this.copy(parts);
      while (c.b >= parts[c.p].bars.length) this.grow(parts, c.p);
    }
    const bar = parts[c.p].bars[c.b], at = this.places(bar);
    let h = at.indexOf(c.pos), slot = null;
    if (h < 0) { if (bar.c.some(Boolean)) slot = c.pos; h = 0; at.forEach((a, i) => { if (a <= c.pos) h = i; }); }
    this.set({ parts: parts, cur: { p: c.p, b: c.b, h: h }, adv: false, slot: slot, kpos: c.pos, kroll: !!rolled, typing: null, bass: false, menu: null, other: null, toast: '' });
  }
  barBefore(c) {
    const parts = this.d().parts;
    if (c.b > 0) return { p: c.p, b: c.b - 1 };
    for (let p = c.p - 1; p >= 0; p -= 1) if (!parts[p].ref && parts[p].bars.length) return { p: p, b: parts[p].bars.length - 1 };
    return null;
  }
  keyGo(how) {
    const d = this.d(), c = this.cursor(), bar = d.parts[c.p].bars[c.b] || this.bar();
    const N = this.slotsIn(bar), beat = this.beatOf(bar);
    if (how === 'bar') {
      // the spaces have gone over the bar line: Tab is there already
      if (d.kroll) { this.set({ kroll: false }); return; }
      const t = this.nextBar({ p: c.p, b: c.b });
      this.goTo({ p: t.p, b: t.b, pos: 0 });
      return;
    }
    if (how === 'prev') {
      const to = this.chordBefore(c);
      if (to) this.goTo(to);
      return;
    }
    if (how === 'back') {
      const prev = c.pos > 0 ? c : this.barBefore(c) || c;
      this.goTo({ p: prev.p, b: prev.b, pos: 0 });
      return;
    }
    const step = this.fine(bar) ? .5 : 1;
    // with «2 per takt» Space goes from one chord to the next: half a bar
    const n = { beat: (d.two && this.halfway(bar)) || beat, half: beat === 3 ? 1 : beat / 2, right: step, left: -step }[how];
    let p = c.p, b = c.b, pos = c.pos + n, rolled = false;
    if (pos >= N) {
      const t = this.nextBar({ p: p, b: b });
      p = t.p; b = t.b; pos -= N; rolled = how === 'beat' || how === 'half';
    } else if (pos < 0) {
      const t = this.barBefore(c);
      if (!t) return;
      p = t.p; b = t.b; pos += this.slotsIn(d.parts[p].bars[b]);
    }
    this.goTo({ p: p, b: b, pos: pos }, rolled);
  }
  // the typed chord, where the cursor is: in the place of the one there, or between those that are
  writeAt(chord) {
    const d = this.d(), c = this.cursor(), parts = this.copy(d.parts), bar = parts[c.p].bars[c.b];
    let h = 0, pos = c.pos;
    if (!bar.c.some(Boolean)) {
      // the first chord of a bar is on its first beat
      bar.c = [chord]; delete bar.at; delete bar.tie; pos = 0;
    } else {
      const at = this.places(bar).slice();
      h = at.indexOf(pos);
      if (h >= 0) { bar.c[h] = this.bracketed(chord, bar.c[h]); if (h === at.length - 1) delete bar.tie; } else {
        h = at.findIndex((x) => x > pos);
        if (h < 0) { h = at.length; delete bar.tie; }
        at.splice(h, 0, pos);
        bar.c.splice(h, 0, chord);
        this.setPlaces(bar, at);
      }
    }
    bar.hold = false;
    this.commit({ parts: parts, cur: { p: c.p, b: c.b, h: h }, adv: false, slot: null, kpos: pos, kroll: false, typing: null, bass: false });
    this.hear();
  }
  keyErase(key) {
    const d = this.d(), c = this.cursor(), bar = d.parts[c.p].bars[c.b];
    if (!bar) return;
    const at = this.places(bar), h = at.indexOf(c.pos);
    if (h >= 0 && bar.c[h]) {
      const parts = this.copy(d.parts), mine = parts[c.p].bars[c.b];
      if (mine.c.filter(Boolean).length < 2) { mine.c = [null]; delete mine.at; delete mine.tie; } else {
        const places = this.places(mine).slice();
        places.splice(h, 1);
        places[0] = 0;
        mine.c.splice(h, 1);
        this.setPlaces(mine, places);
        delete mine.tie;
      }
      const now = mine.c.length > h ? h : mine.c.length - 1, there = this.places(mine).indexOf(c.pos);
      this.commit({ parts: parts, cur: { p: c.p, b: c.b, h: there >= 0 ? there : now }, adv: false, slot: there >= 0 || !mine.c.some(Boolean) ? null : c.pos, kpos: c.pos, kroll: false, typing: null, bass: false });
      return;
    }
    if (key !== 'Backspace') return;
    // nothing here: back to the chord before
    const to = this.chordBefore(c);
    if (to) this.goTo(to);
  }
  // the last chord before the cursor, in its bar or an earlier one
  chordBefore(c) {
    const d = this.d();
    let t = { p: c.p, b: c.b }, before = c.pos;
    while (t) {
      const x = d.parts[t.p].bars[t.b], places = x ? this.places(x).filter((a, i) => x.c[i] && a < before) : [];
      if (places.length) return { p: t.p, b: t.b, pos: places[places.length - 1] };
      t = this.barBefore(t);
      before = Infinity;
    }
    return null;
  }
  typist() {
    return {
      typed: () => this.d().typing,
      show: (text, bad) => {
        if (text === null) { this.set({ typing: null, toast: '' }); return; }
        if (!this.d().typing) this.goTo(this.cursor(), this.d().kroll);
        this.set({ typing: { text: text, bad: !!bad }, toast: bad ? 'Ukjent akkord: ' + text : '', canUndo: false });
      },
      write: (text) => {
        const d = this.d(), c = this.cursor();
        const chord = /^nc$/i.test(text) ? { i: null, q: '', bass: null, nc: true } : this.parsed(text, this.keyAt(d.parts, c.p, c.b));
        if (chord) this.writeAt(chord);
        return !!chord;
      },
      go: (how) => this.keyGo(how),
      erase: (key) => this.keyErase(key),
      paren: (side) => this.paren(side) || (side === 'close' && this.parenBefore(side))
    };
  }
  // what is typed and not yet set goes in when something else is touched
  typedDone() {
    const t = this.d().typing;
    if (!t) return;
    if (!isChord(t.text) || !this.typist().write(t.text)) this.set({ typing: null, toast: '' });
  }
  // a chord as it is written with letters, in the chart's own terms: null when it is not one
  parsed(text, K) {
    const typed = peel(text), m = typed.t.match(WRITTEN);
    if (!m) return null;
    const q = quality(m[3]);
    if (q === null) return null;
    const note = (name, sign) => {
      const big = name.toUpperCase(), l = 'CDEFGAH'.indexOf(big === 'B' ? 'H' : big);
      // where B means B♭ (A, H, C), it is written so
      const acc = sign === 'b' || sign === '♭' ? -1 : sign ? 1 : big === 'B' && this.ctx.hb !== 'B' ? -1 : 0;
      return { i: this.mod([0, 2, 4, 5, 7, 9, 11][l] + acc - this.pc(K.key), 12), s: this.mod(l - this.majorLetter(K), 7) };
    };
    const root = note(m[1], m[2]), out = { i: root.i, s: root.s, q: q, bass: null };
    if (m[4]) { const low = note(m[4], m[5]); if (low.i !== root.i) { out.bass = low.i; out.bs = low.s; } }
    if (typed.open) out.open = true;
    if (typed.close) out.close = true;
    return out;
  }
  newPart(parts, at, name) {
    const part = parts[at.p];
    const head = part.bars.slice(0, at.b), tail = part.bars.slice(at.b);
    if (!head.length) {
      const old = part.name;
      part.name = name;
      if (old && !parts.some((x) => x.name === old)) parts.forEach((x) => { if (x.ref === old) x.ref = name; });
      return this.onward(parts, at.p);
    }
    part.bars = head;
    parts.splice(at.p + 1, 0, { name: name, bars: tail.some((x) => this.touched(x)) ? tail : this.bars(1) });
    return this.onward(parts, at.p + 1);
  }
  // the chord that was sounding when a bar starts, counted from the key in force in that bar
  writeHold(parts, p, b, move) {
    let prev = null, from = null;
    for (let q = 0; q <= p; q += 1) {
      if (parts[q].ref) continue;
      const last = q < p ? parts[q].bars.length : b;
      for (let a = 0; a < last; a += 1) {
        const c = parts[q].bars[a].c.filter(Boolean).pop();
        if (c) { prev = c; from = this.keyAt(parts, q, a); }
      }
    }
    if (!prev) return;
    const bar = parts[p].bars[b], before = this.keyAt(parts, p, b, true), here = this.keyAt(parts, p, b);
    // a new key moves it along with the rest; «the same again» keeps the sound
    const c = this.copy(this.pc(from.key) === this.pc(before.key) ? prev : this.moved(prev, from, before));
    delete c.carried;
    bar.c = [move ? c : this.moved(c, before, here)];
    bar.hold = false;
  }
  filledBars(part) { const bars = this.copy(part.bars); bars.forEach((x) => x.c.forEach((c) => { if (c) delete c.carried; })); return bars; }
  // «Gjenta: Vers» means as written. Where another key is in force by then, the part is written out in that key.
  settle(parts, only) {
    const done = [];
    parts.forEach((part, p) => {
      if (!part.ref || (only !== undefined && p < only)) return;
      const src = parts.findIndex((x) => !x.ref && x.name === part.ref);
      if (src < 0) return;
      let q = p - 1;
      while (q >= 0 && parts[q].ref) q -= 1;
      const here = q < 0 ? { key: this.d().key } : this.keyAt(parts, q, parts[q].bars.length - 1);
      if (this.pc(here.key) === this.pc(this.keyAt(parts, src, 0).key)) return;
      parts[p] = this.written1(part, parts[src]);
      done.push(part.ref);
    });
    return done;
  }
  written1(ref, from) {
    const bars = this.filledBars(from);
    bars.forEach((x) => { delete x.key; });
    if (ref.times > 1) { bars[0].before = 'rep'; bars[bars.length - 1].after = 'rep'; bars[bars.length - 1].times = ref.times; }
    return { name: ref.ref, bars: bars };
  }
  // a new key from a bar (or from a repeat, which is then written out)
  // The chords on the sheet are what is played, so a new key never moves them by itself. It does when it is asked
  // for («Flytt dem også»), and in a repeat, where a new key is the point.
  newKey(at, K, move) {
    const d = this.d(), parts = this.copy(d.parts);
    const p = at.p, b = at.ref ? 0 : at.b;
    if (at.ref) parts[p] = this.written1(parts[p], this.source(parts, parts[p].ref));
    else if (b >= parts[p].bars.length) this.grow(parts, p);
    const bar = parts[p].bars[b];
    const old = this.keyAt(parts, p, b), prior = this.keyAt(parts, p, b, true);
    const shown = !bar.c.some(Boolean) && (bar.hold || parts.some((part, q) => !part.ref && q >= p && part.bars.some((x, a) => (q > p || a > b) && x.c.some(Boolean))));
    // the key from the very first bar is the key of the song; the changes further on stay where they were
    const atStart = !at.ref && b === 0 && p === parts.findIndex((x) => !x.ref);
    if (atStart) {
      parts.forEach((part) => { if (!part.ref) part.bars.forEach((x) => {
        if (!x.key || x === bar) return;
        const k = this.resolve(x.key);
        x.key = { step: this.mod(this.pc(k.key) - this.pc(K.key), 12), f: k.key, base: K.key, minor: k.minor };
      }); });
      delete bar.key;
    } else if (this.pc(K.key) === this.pc(prior.key) && K.minor === prior.minor) delete bar.key; else bar.key = this.asBarKey(K);
    // a bar that only said «the same» gets the chord written, moved to the new key
    if (shown) this.writeHold(parts, p, b, true);
    if (move) this.settle(parts, p + 1);
    const meter = this.remark(parts);
    const by = this.mod(this.pc(K.key) - this.pc(old.key), 12);
    const has = this.range(parts, p, b).some((x) => x.c.some((c) => c && !c.nc && !c.rest));
    const letters = this.majorLetter(old) - this.majorLetter(K);
    if (!move) this.shift(this.range(parts, p, b), -by, letters);
    const name = this.nameOfKey(K.key, K.minor), stays = has && by && !move;
    let toast = atStart ? 'Toneart: ' + name : !bar.key ? 'Modulasjon fjernet' : 'Modulert til ' + name;
    if (has && by && move) toast = 'Akkordene er flyttet til ' + name;
    const cur = { p: p, b: b, h: 0 };
    let hist = {};
    if (atStart) {
      hist = { hist: d.hist.concat([{ parts: d.parts, cur: d.cur, adv: d.adv, setup: { key: d.key, minor: d.minor, meter: d.meter } }]).slice(-60) };
      this.set({ key: K.key, minor: K.minor });
    }
    this.commit(Object.assign(hist, { meter: meter, parts: parts, cur: cur, adv: !bar.c.some(Boolean) && !bar.hold ? false : !this.filledAfter(parts, cur), menu: null, keys: false, keysFor: null, bass: false,
      toast: toast, canUndo: true, keep: stays ? { p: p, b: b, by: by, letters: -letters, name: name } : null }));
  }
  // the bars that follow one key: from here to the next change
  range(parts, p, b) {
    const out = [];
    for (let q = p; q < parts.length; q += 1) {
      if (parts[q].ref) continue;
      for (let a = q === p ? b : 0; a < parts[q].bars.length; a += 1) {
        if (parts[q].bars[a].key && !(q === p && a === b)) return out;
        out.push(parts[q].bars[a]);
      }
    }
    return out;
  }
  shift(bars, by, letters) {
    bars.forEach((x) => { x.c = x.c.map((c) => {
      if (!c || c.nc || c.rest) return c;
      return this.respelled(Object.assign({}, c, { i: this.mod(c.i + by, 12), bass: c.bass === null ? null : this.mod(c.bass + by, 12) }), letters);
    }); });
  }
  // «Flytt dem også»: the chords after the new key go with it
  moveToo() {
    const d = this.d(), parts = this.copy(d.parts), k = d.keep;
    this.shift(this.range(parts, k.p, k.b), k.by, k.letters);
    this.settle(parts, k.p + 1);
    this.commit({ meter: this.remark(parts), parts: parts, toast: 'Akkordene er flyttet til ' + k.name, canUndo: true });
  }
  addRef(name) {
    const d = this.d(), parts = this.copy(d.parts);
    // a new key asked for on the empty bar in front of the repeat is the repeat's: no empty bar is left behind
    const own = parts[d.cur.p], last = own && !own.ref ? own.bars[own.bars.length - 1] : null;
    let key = null;
    if (last && last.key && this.onlyKey(last) && (own.bars.length > 1 || !own.name)) {
      key = this.resolve(last.key);
      if (own.bars.length > 1) own.bars.pop(); else delete last.key;
    }
    let at = this.blank(parts[d.cur.p]) ? d.cur.p : d.cur.p + 1;
    while (at < parts.length && parts[at].ref) at += 1;
    parts.splice(at, 0, this.ref(name));
    if (!parts[at + 1]) parts.push(this.blankPart());
    let cur = d.cur, adv = d.adv;
    if (this.blank(parts[at + 1])) { cur = { p: at + 1, b: 0, h: 0 }; adv = false; }
    else if (cur.p >= at) cur = { p: cur.p + 1, b: cur.b, h: cur.h };
    else cur = { p: cur.p, b: Math.min(cur.b, parts[cur.p].bars.length - 1), h: 0 };
    let out = [];
    if (key) {
      const src = this.source(parts, name);
      if (src) {
        parts[at] = this.written1(parts[at], src);
        parts[at].bars[0].key = this.asBarKey(key);
        out = [name];
      }
    }
    out = out.concat(this.settle(parts, at));
    let message = name + ' gjentas';
    if (out.length) message = name + ' skrevet ut i ' + this.nameOfKey(this.keyAt(parts, at, 0).key, this.keyAt(parts, at, 0).minor);
    this.commit({ meter: this.remark(parts), parts: parts, cur: cur, adv: adv, menu: null, bass: false, toast: message, canUndo: true });
  }
  source(parts, name) { return parts.find((x) => !x.ref && x.name === name); }
  written(parts, p) {
    for (let q = p; q >= 0; q -= 1) if (parts[q] && !parts[q].ref) return q;
    for (let q = p + 1; q < parts.length; q += 1) if (!parts[q].ref) return q;
    parts.push(this.blankPart());
    return parts.length - 1;
  }
  // the bars from here to the next new time signature
  meterRange(parts, p, b) {
    const out = [];
    for (let q = p; q < parts.length; q += 1) {
      if (parts[q].ref) continue;
      for (let a = q === p ? b : 0; a < parts[q].bars.length; a += 1) {
        if (parts[q].bars[a].meter && !(q === p && a === b)) return out;
        out.push(parts[q].bars[a]);
      }
    }
    return out;
  }
  // «Ny taktart»: from a bar and on, or in that bar alone
  setMeter(at, name, one) {
    const d = this.d(), parts = this.copy(d.parts), p = at.p, b = at.b;
    if (b >= parts[p].bars.length) { this.grow(parts, p); this.stamp(parts); }
    const bar = parts[p].bars[b], all = parts.filter((x) => !x.ref).flatMap((x) => x.bars), i = all.indexOf(bar);
    const [n, unit] = name.split('/').map(Number);
    const reach = one ? [bar] : this.meterRange(parts, p, b).filter((x) => x === bar || !x.own);
    if (reach.some((x) => x.c.length > n * 8 / unit)) { this.set({ menu: null, toast: 'Ikke plass til akkordene i ' + name, canUndo: false }); return; }
    let meter = d.meter;
    if (one) { if (name === bar._m) delete bar.own; else bar.own = name; } else {
      delete bar.own;
      if (!i) { meter = name; delete bar.meter; } else if (name === all[i - 1]._m) delete bar.meter; else bar.meter = name;
    }
    reach.forEach((x) => { delete x.at; });
    const cur = { p: p, b: b, h: 0 };
    this.stamp(parts, meter);
    this.commit({ parts: parts, meter: meter, cur: cur, adv: this.filled(bar) && !this.filledAfter(parts, cur), menu: null, bass: false,
      toast: one ? name + ' i denne takta' : name + ' herfra', canUndo: true });
  }
  change(fn, message) {
    const d = this.d(), parts = this.copy(d.parts), before = this.inLine(parts);
    const to = fn(parts, d.menu) || {};
    this.keepTied(before, parts);
    const meter = this.remark(parts);
    let cur = to.cur || d.cur;
    const p = this.written(parts, Math.min(cur.p, parts.length - 1));
    const b = Math.min(cur.b, parts[p].bars.length - 1);
    cur = { p: p, b: b, h: 0 };
    this.commit({ meter: meter, parts: parts, menu: null, cur: cur, adv: !!to.adv && !this.filledAfter(parts, cur), toast: message || '', canUndo: !!message, picked: null });
  }
  // the round «+»: one more bar right after the chosen one, ready to be written in (a free one there is used)
  addBar() {
    const d = this.d(), parts = this.copy(d.parts), p = d.cur.p, bars = parts[p].bars, before = this.inLine(parts);
    let b = Math.min(d.cur.b, bars.length - 1);
    // an empty bar is ready as it is, so two taps never give two of them
    if (b < 0 || this.touched(bars[b])) { b += 1; if (!bars[b] || this.touched(bars[b])) bars.splice(b, 0, this.bar()); }
    this.keepTied(before, parts);
    this.commit({ parts: parts, cur: { p: p, b: b, h: 0 }, adv: false, bass: false });
  }
  // a chord dragged to another beat goes there
  dragChord(h, slot) { this.moveChord(h, slot); }
  /* ---------- «Endre form»: bars, part names and the order of the parts ---------- */
  // bars and part names in one row. A part begins at its name; a repeat stands by itself
  row(parts) {
    const out = [];
    parts.forEach((part, p) => {
      if (part.ref) { out.push({ ref: part }); return; }
      out.push({ name: part.name, p: p });
      part.bars.forEach((bar) => out.push({ bar: bar }));
    });
    return out;
  }
  unrow(row) {
    const parts = [];
    let part = null;
    row.forEach((x) => {
      if (x.ref) { parts.push(x.ref); part = null; return; }
      if (x.name !== undefined) { part = { name: x.name, bars: [] }; parts.push(part); return; }
      if (!part) { part = { name: '', bars: [] }; parts.push(part); }
      part.bars.push(x.bar);
    });
    return parts.filter((x) => x.ref || x.bars.length);
  }
  // fn moves the same bars about. After it every bar has the key it had, a tie only stays between bars that are still
  // neighbours, a repeat comes after its part, and writing goes on where there is room.
  reorder(fn, focus) {
    const d = this.d(), parts = this.copy(d.parts), keys = new Map(), old = [];
    parts.forEach((part, p) => { if (!part.ref) part.bars.forEach((bar, b) => { keys.set(bar, this.keyAt(parts, p, b)); old.push(bar); }); });
    const at = parts[d.cur.p] && !parts[d.cur.p].ref ? parts[d.cur.p].bars[d.cur.b] : null;
    let next = fn(parts);
    if (!next) return false;
    const names = new Set(next.filter((x) => !x.ref && x.name).map((x) => x.name));
    const lost = next.filter((x) => x.ref && !names.has(x.ref)).map((x) => x.ref);
    next = next.filter((x) => !x.ref || names.has(x.ref));
    let written = '';
    names.forEach((name) => {
      const src = next.findIndex((x) => !x.ref && x.name === name), first = next.findIndex((x) => x.ref === name);
      if (first >= 0 && first < src) { const t = next[src]; next[src] = next[first]; next[first] = t; written = name; }
    });
    if (!next.some((x) => !x.ref)) next.unshift(this.blankPart());
    const now = next.filter((x) => !x.ref).flatMap((x) => x.bars);
    this.keepTied(old, next);
    // the key of the song is the one of its first bar; the others are marked where they differ from the bar before
    const first = now.find((x) => keys.has(x)), base = first ? keys.get(first) : { key: d.key, minor: d.minor };
    let here = base;
    now.forEach((bar) => {
      const K = keys.get(bar) || here;
      delete bar.key;
      if (K.key !== here.key || !!K.minor !== !!here.minor) {
        bar.key = { step: this.mod(this.pc(K.key) - this.pc(base.key), 12), f: K.key, base: base.key, minor: !!K.minor };
        here = K;
      }
    });
    const meter = this.remark(next);
    const want = focus || at;
    let p = next.findIndex((x) => !x.ref && x.bars.includes(want));
    if (p < 0) p = this.written(next, next.length - 1);
    const on = this.onward(next, p);
    const message = lost.length ? '«Gjenta ' + lost[0] + '» er fjernet' : written ? '«' + written + '» skrives ut der den kommer først' : '';
    const hist = d.hist.concat([{ parts: d.parts, cur: d.cur, adv: d.adv, setup: { key: d.key, minor: d.minor, meter: d.meter } }]).slice(-60);
    this.state = Object.assign({}, d, { key: base.key, minor: !!base.minor, meter: meter });
    this.sync(next);
    this.set({ parts: next, cur: on.cur, adv: on.adv, hist: hist, menu: null, bass: false, picked: null, toast: message, canUndo: !!message, keep: null });
    return true;
  }
  // the bars from a to z, counted through the whole chart, go before or after another bar, into the part of that bar
  moveBars(a, z, to, behind) {
    if (to >= a && to <= z) return false;
    const kept = !!this.d().picked && this.d().picked[0] === a && this.d().picked[1] === z;
    const done = this.reorder((parts) => {
      const row = this.row(parts), bars = row.filter((x) => x.bar), moved = bars.slice(a, z + 1), target = bars[to];
      if (!moved.length || !target) return null;
      const rest = row.filter((x) => !moved.includes(x));
      rest.splice(rest.indexOf(target) + (behind ? 1 : 0), 0, ...moved);
      return this.unrow(rest);
    });
    if (done && kept) { const i = to < a ? to + (behind ? 1 : 0) : to - (z - a + 1) + (behind ? 1 : 0); this.set({ picked: [i, i + z - a] }); }
    return done;
  }
  // the bars from a to z become a part of their own; what comes after goes on as the part it was
  nameRange(a, z, name) {
    return this.reorder((parts) => {
      const row = this.row(parts), bars = row.filter((x) => x.bar);
      if (!bars[a] || !bars[z]) return null;
      const next = bars[z + 1];
      let rest = null;
      if (next) {
        let i = row.indexOf(next) - 1;
        if (row[i].bar) { while (i >= 0 && row[i].name === undefined) i -= 1; rest = i >= 0 ? row[i].name : ''; }
      }
      const inside = row.slice(row.indexOf(bars[a]) + 1, row.indexOf(bars[z]) + 1).filter((x) => x.name !== undefined);
      const out = row.filter((x) => !inside.includes(x));
      const i = out.indexOf(bars[a]);
      let was = '';
      if (out[i - 1] && out[i - 1].name !== undefined) { was = out[i - 1].name; out[i - 1] = { name: name }; } else out.splice(i, 0, { name: name });
      if (rest !== null) out.splice(out.indexOf(next), 0, { name: rest });
      if (was && !out.some((x) => x.name === was)) out.forEach((x) => { if (x.ref && x.ref.ref === was) x.ref.ref = name; });
      return this.unrow(out);
    });
  }
  renameMark(p, name) {
    return this.reorder((parts) => {
      const was = parts[p].name;
      parts[p].name = name;
      if (was && !parts.some((x) => !x.ref && x.name === was)) parts.forEach((x) => { if (x.ref === was) x.ref = name; });
      return parts;
    });
  }
  // the name goes, and its bars go on as the part before
  dropMark(p) {
    return this.reorder((parts) => {
      const row = this.row(parts);
      row.splice(row.findIndex((x) => x.p === p), 1);
      return this.unrow(row);
    });
  }
  // the parts as they are to come (a part is dragged by its name)
  orderParts(order) {
    if (order.every((v, i) => v === i)) return false;
    return this.reorder((parts) => order.map((i) => parts[i]));
  }
  dropPart(i) {
    const name = this.d().parts[i].ref || this.d().parts[i].name || 'Uten navn';
    const done = this.reorder((parts) => {
      const out = parts.slice(), gone = out[i];
      // a part that is repeated is not lost: it is written where it is repeated first
      if (!gone.ref && gone.name) { const j = out.findIndex((x) => x.ref === gone.name); if (j >= 0) out[j] = gone; }
      out.splice(i, 1);
      return out;
    });
    if (done) this.set({ toast: '«' + name + '» er slettet', canUndo: true });
  }
  repeatLast(name) { return this.reorder((parts) => parts.concat([this.ref(name)])); }
  nameChosen(menu, name) {
    const picked = this.d().picked;
    if (menu.order === 'mark') this.renameMark(menu.mp, name);
    else if (picked) this.nameRange(picked[0], picked[1], name);
  }
  // the chords of the bars from a to z, to show what is being dragged
  barNames(a, z) {
    const d = this.d(), out = [];
    let i = 0;
    d.parts.forEach((part, p) => { if (!part.ref) part.bars.forEach((bar, b) => {
      if (i >= a && i <= z) { const K = this.keyAt(d.parts, p, b); out.push(bar.c.filter(Boolean).map((c) => this.chordName(c, K)).join(' ') || '%'); }
      i += 1;
    }); });
    return out.slice(0, 3).join('  |  ') + (out.length > 3 ? '  …' : '');
  }
  // tapping bars picks a run of them; a tap on one that is picked lets go
  pick(i) {
    const was = this.d().picked;
    this.set({ picked: !was ? [i, i] : i >= was[0] && i <= was[1] ? null : [Math.min(was[0], i), Math.max(was[1], i)], toast: '', canUndo: false, menu: null });
  }
  // has anything been done since the chart was opened?
  changed() {
    const d = this.d();
    if (this.ctx.base !== undefined && this.ctx.base !== null) return signature(d) !== this.ctx.base;
    return trim(d).parts.some((x) => x.ref || x.name || x.bars.some((y) => this.touched(y)));
  }
  // counted as the pencil or finger lands (see the playing); a click without one is from the keyboard
  tap(e) {
    if (e?.button > 0) return;
    const now = Date.now();
    let taps = this._taps || [];
    if (taps.length && now - taps[taps.length - 1] > 2500) taps = [];
    taps = taps.concat([now]).slice(-6);
    this._taps = taps;
    if (taps.length > 1) this.set({ typing: null, tempo: Math.max(30, Math.min(260, Math.round(60000 * (taps.length - 1) / (taps[taps.length - 1] - taps[0])))) });
  }
  finish(go) { this.stopPress(); this.ctx.finish(go); }
  // «Ny taktart» starts from the time signature that is there
  openMeter() {
    const t = this.target(), bar = this.d().parts[t.p].bars[t.b], before = this.d().parts[t.p].bars[t.b - 1];
    const now = bar ? this.sigName(bar) : before ? before._m : this.d().meter;
    const [n, unit] = now.split('/').map(Number);
    this.set({ menu: { p: t.p, b: t.b, sub: 'meter', pad: true }, top: n, unit: unit, one: false, meterNow: now, toast: '', bass: false });
  }
  openMenu(p, b, sub, pad) { this.set({ menu: { p: p, b: b, sub: sub, pad: pad }, toast: '', bass: false }); }
  press(p, b) {
    this.stopPress();
    this._long = false;
    if (this.d().screen !== 'edit') return;
    this._timer = setTimeout(() => { this._long = true; this.set({ menu: { p: p, b: b, sub: null, pad: false }, cur: { p: p, b: b, h: 0 }, adv: false, toast: '', bass: false }); }, 500);
  }
  stopPress() { if (this._timer) { clearTimeout(this._timer); this._timer = null; } }
  pill(on) {
    return 'height:44px;min-width:66px;padding:0 16px;border-radius:22px;font-weight:700;' + (on ? 'background:var(--lift);color:var(--ink);box-shadow:0 1px 4px rgba(17,19,22,.32)' : 'background:transparent;color:var(--soft2);box-shadow:none');
  }
  toggle(on) {
    return 'height:48px;padding:0 16px;border-radius:12px;' + (on ? 'background:var(--tint);color:var(--blue);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--card);color:var(--soft);box-shadow:inset 0 0 0 1px var(--edge)');
  }
  line(on) {
    return 'height:58px;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;font-size:14px;' + (on ? 'background:var(--tint);color:var(--blue);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--shade4);color:var(--ink)');
  }
  mark(name) {
    const letter = name.length === 1;
    return 'display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;height:30px;min-width:30px;padding:0 ' + (letter ? '0' : '10px') + ';border:2px solid var(--ink);border-radius:' + (letter ? '15px' : '9px') + ';background:var(--card);font-family:Fortegn,Edwin,Georgia,serif;font-weight:700;font-size:16px';
  }
  renderVals() {
    const d = this.d(), g = this.ctx.geo ? this.ctx.geo() : GEO;
    const isForm = d.screen === 'form', editing = d.screen === 'edit', viewing = false, ordering = editing && !!d.order;
    // while a bar waits for its second chord the next chord goes there, and no empty bar stands after it
    const target = editing && !ordering ? (this.waiting() !== null ? d.cur : this.target(true)) : null;
    const chordFont = d.look === 'jazz' ? 'Trekant,Jazzskrift,Fortegn,Edwin,Georgia,serif' : 'Fortegn,Edwin,Georgia,serif';
    // the keys are the app and not the sheet: sans (Trekant has the triangle of the jazz look)
    const keyFont = 'Trekant,Fortegn,\'Atkinson Hyperlegible\',system-ui,sans-serif';
    let lastWritten = -1, n = 0;
    d.parts.forEach((part) => part.bars.forEach((bar) => { if (this.touched(bar)) lastWritten = n; n += 1; }));
    const lines = [], lineTops = {};
    let y = 92, barNo = 0, curNo = 1, menuNo = 1, aimY = 0;
    const refTops = {};
    let carried = '', meterShown = '';
    d.parts.forEach((part, p) => {
      if (part.ref) {
        let row = lines[lines.length - 1];
        // (each on its own line while the parts can be moved)
        if (!row || !row.isRefs || ordering) {
          row = { p: p, isRefs: true, refs: [], bars: [], hasMark: false, style: 'position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-top:20px;min-height:44px' };
          lines.push(row);
          y += 64;
        }
        refTops[p] = y - 44;
        row.refs.push({
          label: part.ref + (part.times > 1 ? ' ×' + part.times : ''),
          drag: ordering ? 'part:' + p : '',
          style: this.mark(part.ref.length === 1 && part.times === 1 ? part.ref : 'lang') + ';height:40px;font-size:19px;cursor:pointer' + (ordering ? ';cursor:grab;touch-action:none' : ''),
          tap: () => { if (this.d().screen === 'edit') this.set({ menu: { p: p, b: 0, ref: true, sub: null, pad: false }, toast: '', bass: false }); }
        });
        return;
      }
      let seen = false;
      const list = part.bars.slice();
      if (target && target.p === p && target.b === list.length) list.push(null);
      // first what stands in every bar, and the room it needs
      const SIZE = 25; // one size on the whole sheet: the bars and lines give way, not the letters
      const WIDE = { A: .722, B: .722, C: .722, D: .778, E: .722, F: .667, G: .778, H: .833, N: .815, m: .889, a: .556, j: .296, d: .574, s: .463, u: .611, i: .315, o: .5, g: .537, '0': .556, '1': .556, '2': .556, '3': .556, '4': .556, '5': .556, '6': .556, '7': .556, '8': .556, '9': .556, '/': .278, '.': .278, '♭': .329, '♯': .341, '(': .333, ')': .333, '+': .606, 'ø': .5, '°': .4 };
      const table = d.look === 'jazz' ? Object.assign({}, WIDE, { A: .624, B: .479, C: .621, D: .503, E: .581, F: .535, G: .674, H: .567, N: .611, m: .667, a: .474, j: .293, d: .434, s: .388, u: .418, i: .238, o: .395, g: .468, 'ø': .385, '°': .266, '△': .8, '0': .537, '1': .265, '2': .469, '3': .386, '4': .457, '5': .367, '6': .44, '7': .435, '8': .361, '9': .412, '/': .45, '♭': .333, '♯': .467 }) : WIDE;
      const wide = (t, px) => [...t].reduce((a, ch) => a + (table[ch] || .62), 0) * px;
      const infos = list.map((stored, b) => {
        const bar = stored === null ? null : this.shown(d.parts, p, b);
        const ghost = bar === null;
        const no = barNo + 1;
        barNo += 1;
        const has = !ghost && bar.c.some(Boolean);
        let same = !ghost && !has && bar.c.length === 1 && (bar.hold || (seen && no - 1 < lastWritten));
        // the key in force here, and the box that says so where it changes
        let K = this.keyAt(d.parts, p, b), keyBox = '';
        if (!ghost && bar.key) {
          const prior = this.keyAt(d.parts, p, b, true);
          if (this.pc(prior.key) !== this.pc(K.key) || prior.minor !== K.minor) keyBox = this.nameOfKey(K.key, K.minor);
        }
        const split = this.splitIn(p, b, target);
        if (split) same = false;
        // after a chord tied over the barline, «the same again» is written out, so that the tie has somewhere to go
        const tiedIn = same && carried ? carried : '';
        if (tiedIn) same = false;
        const received = !ghost && !!carried && (has || !!tiedIn);
        if (!ghost) carried = bar.tie && bar.c.length > 1 && bar.c[bar.c.length - 1] ? this.chordName(Object.assign({}, bar.c[bar.c.length - 1], { open: false, close: false }), K) : '';
        if (has) seen = true;
        const many = ghost ? 1 : bar.c.length;
        let sig = '';
        if (!ghost) { const m = this.sigName(bar); if (m !== meterShown) sig = m; meterShown = m; }
        const names = ghost ? [''] : bar.c.map((c, h) => (c ? this.chordName(c, K) : h === 0 && tiedIn ? tiedIn : ''));
        const after = ghost ? '' : bar.after;
        const isLast = p === d.parts.length - 1 && b === part.bars.length - 1;
        const left = (!ghost && bar.before === 'rep' ? 22 : keyBox ? 14 : 12) + (sig ? (sig.length > 3 ? 34 : 22) : 0), edge = after ? 22 : isLast ? 16 : 12;
        const notes = !ghost && (received || this.needsRhythm(bar)) ? this.rhythm(bar) : null;
        const at = ghost ? [0] : this.places(bar);
        // the room of each chord: its name and the air after it, or the notes written under it
        const segs = (f) => at.map((a, h) => {
          const px = SIZE * f, last = h === many - 1;
          // (dots and the flags of sixteenths need their own room)
          const under = notes ? notes.filter((n) => n.at >= a && (last || n.at < at[h + 1])).reduce((sum, n) => sum + this.noteRoom(n) + (n.type === '16th' ? 4 : 0), 0) : 0;
          return Math.max((wide(names[h], px) || 22) + (last ? 0 : Math.max(12, px * .5)), under);
        });
        // a bar that waits for its second chord has room for it
        const half = (f) => (split === 2 ? 2 * (Math.max(wide(names[0], SIZE * f), 22) + 10) : 0);
        const need = (f) => (ghost ? 90 : same ? left + 40 + edge : left + Math.max(segs(f).reduce((a, x) => a + x, 0), half(f)) + edge + 4);
        return { b, bar, ghost, no, same, tiedIn, received, many, sig, names, after, isLast, left, edge, notes, at, segs, need, keyBox, split, wide };
      });
      // then the lines: four bars where they fit, else two and two, and never anything over anything else
      const W = g.sheetW - 64, rows = [];
      const fill = (cells) => { // as even as possible, but no bar narrower than it needs
        const order = cells.slice().sort((a, b) => b - a);
        let rest = W, k = 0;
        while (k < order.length - 1 && order[k] > rest / (order.length - k)) { rest -= order[k]; k += 1; }
        const each = rest / (order.length - k);
        return cells.map((c) => Math.max(c, each));
      };
      const pack = (items, split, whole) => {
        const fits = (items.length < 4 ? [1, .92, .85] : [1]).find((f) => items.reduce((a, it) => a + it.need(f), 0) <= W);
        if (!fits && items.length > 1) { const half = Math.ceil(items.length / 2); pack(items.slice(0, half), true); pack(items.slice(half), true); return; }
        let f = fits || .85;
        while (!fits && f > .4 && items[0].need(f) > W) f = Math.round((f - .05) * 100) / 100;
        // a short last line keeps the width of its bars, a line that was split off takes the page
        const blanks = whole ? 0 : split ? (items.length < 2 ? 1 : 0) : 4 - items.length;
        rows.push({ items: items, f: f, widths: fill(items.map((it) => it.need(f)).concat(Array(blanks).fill(0))) });
      };
      // a bar with six chords or more has a line to itself; the rest of its four share the lines beside it
      for (let from = 0; from < infos.length; from += 4) {
        const four = infos.slice(from, from + 4), full = (it) => it.names.length >= 6;
        if (!four.some(full)) { pack(four, false); continue; }
        let some = [];
        for (const it of four) {
          if (!full(it)) { some.push(it); continue; }
          if (some.length) pack(some, true);
          some = [];
          pack([it], true, true);
        }
        if (some.length) pack(some, true);
      }
      rows.forEach((row, r) => {
        // in «Flytt» a part with no name has a handle where the name would stand
        const handle = ordering && !part.name && d.parts.length > 1;
        const marked = r === 0 && (!!part.name || handle);
        const gap = marked ? 40 : 20;
        const stacked = row.items.some((it) => it.keyBox && it.bar.ending);
        const lane = stacked ? 48 : row.items.some((it) => it.keyBox) ? 30 : row.items.some((it) => it.bar && (it.bar.ending || it.bar.stop || (it.bar.after === 'rep' && it.bar.times > 2) || it.bar.c.some((c) => !!c && c.fermata))) ? 20 : 0;
        const under = row.items.some((it) => it.notes) ? 36 : 0;
        const bars = row.items.map((it, k) => {
          const { b, bar, ghost, no, same, received, many, sig, names, after, isLast, left, edge, notes, at, keyBox, split, wide } = it;
          const isCur = editing && !ordering && !ghost && d.cur.p === p && d.cur.b === b;
          const picked = ordering && !!d.picked && no - 1 >= d.picked[0] && no - 1 <= d.picked[1];
          const isNext = !!target && d.adv && d.slot === null && this.waiting() === null && target.p === p && target.b === b;
          const isMenu = !!d.menu && !d.menu.pad && d.menu.p === p && d.menu.b === b;
          if (isCur) curNo = no;
          if (!!d.menu && d.menu.p === p && d.menu.b === b) menuNo = no;
          if (target && target.p === p && target.b === b) aimY = y + gap + lane;
          lineTops[p + ':' + b] = y + gap + lane;
          // the room inside the bar, and where in it the chords and their notes stand
          const width = Math.floor(row.widths[k] * 10) / 10;
          const room = width - left - edge - 3;
          const px = Math.round(SIZE * row.f * 10) / 10;
          const seg = it.segs(row.f);
          const N = ghost ? 1 : this.slotsIn(bar);
          // each chord over its place; pushed along or back when a name would run into the next one
          const xs = at.map((a) => a / N * room);
          if (many > 1) {
            for (let h = 1; h < many; h += 1) xs[h] = Math.max(xs[h], xs[h - 1] + seg[h - 1]);
            for (let h = many - 1; h > 0; h -= 1) xs[h] = Math.min(xs[h], (h + 1 < many ? xs[h + 1] : room + 3) - seg[h]);
          }
          const paths = [];
          let tieOut = false;
          if (notes) {
            const beat = this.beatOf(bar), line = 'fill:none;stroke:var(--ink);stroke-width:';
            const x = notes.map((note) => { const h = at.indexOf(note.at); return h >= 0 ? xs[h] : note.at / N * room; });
            // a note held on from a chord stands between it and the next one, with air after the note before it
            notes.forEach((note, i) => {
              if (at.indexOf(note.at) >= 0) return;
              const h = at.filter((a) => a < note.at).length;
              let need = 0;
              for (let j = i; j < notes.length && at.indexOf(notes[j].at) < 0; j += 1) need += this.noteRoom(notes[j]);
              x[i] = Math.max(x[i - 1] + this.noteRoom(notes[i - 1]), Math.min(x[i], (h < many ? xs[h] : room + 11) - need));
            });
            const stem = (i) => (x[i] + 13).toFixed(1);
            notes.forEach((note, i) => {
              const head = note.type === 'half' || note.type === 'whole', n = x[i];
              const dot = (px, py) => paths.push({ d: 'M' + px.toFixed(1) + ' ' + py + 'a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0z', style: 'fill:var(--ink)' });
              if (note.rest) {
                const at0 = (dx) => (n + dx).toFixed(1), ink = 'fill:var(--ink)';
                if (note.type === 'whole') paths.push({ d: 'M' + at0(0) + ' 11h15', style: line + '1.6' }, { d: 'M' + at0(2.5) + ' 11v5.5h10v-5.5z', style: ink });
                else if (note.type === 'half') paths.push({ d: 'M' + at0(0) + ' 17h15', style: line + '1.6' }, { d: 'M' + at0(2.5) + ' 17v-5.5h10v5.5z', style: ink });
                else if (note.type === 'quarter') paths.push({ d: 'M' + at0(3) + ' 3l7 8.5c-3 2.5 -3 5.5 .5 9.5c-4.5 -1.5 -7 1 -4 6c-5.5 -4 -5 -9 0 -9l-3 -4c3 -2.5 3 -5 -.5 -11z', style: ink });
                else paths.push({ d: 'M' + at0(1.7) + ' 11a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0z', style: ink }, { d: 'M' + at0(4.5) + ' 13.6c2.5 1.2 5.5 .2 7.8 -4.1l-6.3 16.5', style: line + '1.8' });
                if (note.type === '16th') paths.push({ d: 'M' + at0(-.4) + ' 17.5a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0z', style: ink }, { d: 'M' + at0(2.4) + ' 20.1c2.5 1.2 5.5 .2 6.6 -3', style: line + '1.8' });
                if (note.dot) dot(n + 14, 11);
                return;
              }
              paths.push({ d: 'M' + n.toFixed(1) + ' 25h5.5l8 -9h-5.5z', style: head ? line + '1.6' : 'fill:var(--ink)' });
              if (note.type !== 'whole') paths.push({ d: 'M' + stem(i) + ' 16.5V1', style: line + '1.6' });
              if (note.dot) dot(n + 16, 21);
            });
            // eighths and sixteenths within one beat share a beam (sixteenths two); one alone has its flag
            const short = (note) => !!note && !note.rest && (note.type === 'eighth' || note.type === '16th');
            const two = (note) => short(note) && note.type === '16th';
            for (let i = 0; i < notes.length; i += 1) {
              if (!short(notes[i])) continue;
              let j = i;
              while (short(notes[j + 1]) && Math.floor(notes[j + 1].at / beat) === Math.floor(notes[i].at / beat)) j += 1;
              if (j === i) {
                paths.push({ d: 'M' + stem(i) + ' 1c1 6 8 7 5 15', style: line + '1.8' });
                if (two(notes[i])) paths.push({ d: 'M' + stem(i) + ' 6c1 5 7 6 4.5 11', style: line + '1.8' });
              } else {
                paths.push({ d: 'M' + stem(i) + ' 2.5H' + stem(j), style: line + '3.4' });
                for (let m = i; m <= j; m += 1) {
                  if (!two(notes[m])) continue;
                  // the second beam runs on to the next sixteenth, and stands as a stub where there is none
                  if (m < j && two(notes[m + 1])) paths.push({ d: 'M' + stem(m) + ' 7.5H' + stem(m + 1), style: line + '3' });
                  else if (!(m > i && two(notes[m - 1]))) paths.push({ d: 'M' + stem(m) + ' 7.5h' + (m === i ? 7 : -7), style: line + '3' });
                }
              }
              i = j;
            }
            if (received && k === 0) paths.push({ d: 'M-12 28Q-4 34 ' + (x[0] + 5).toFixed(1) + ' 28', style: line + '1.6' });
            notes.forEach((note, i) => {
              if (!note.tie) return;
              const over = i === notes.length - 1, from = x[i] + 8, to = over ? room + edge + 16 : x[i + 1] + 5;
              if (over) tieOut = true;
              paths.push({ d: 'M' + from.toFixed(1) + ' 28Q' + ((from + to) / 2).toFixed(1) + ' 36 ' + to.toFixed(1) + ' 28', style: line + '1.6' });
            });
          }
          const slots = ghost ? [{ text: '', style: 'flex:1', tap: () => {} }] : bar.c.map((c, h) => {
            const here = isCur && d.cur.h === h && many > 1;
            return {
              text: names[h],
              fermata: !!c && !!c.fermata,
              tap: (e) => {
                if (many < 2 || this.d().screen !== 'edit' || this.d().order || this._long) return;
                if (e && e.stopPropagation) e.stopPropagation();
                this.stopPress();
                this.set({ cur: { p: p, b: b, h: h }, adv: false, bass: false });
                this.hear();
              },
              style: (many > 1 ? 'position:absolute;top:6px;left:' + (left + xs[h] - 3).toFixed(1) + 'px;min-width:' + (c ? 0 : 24) + 'px;padding:0 3px;' : 'flex:1;min-width:0;') + 'height:36px;display:flex;align-items:center;border-radius:7px;white-space:nowrap;font-family:' + chordFont + ';font-size:' + px + 'px;' + (here ? (c ? 'background:var(--tint3)' : 'outline:2px dashed var(--blue);outline-offset:-2px') : '')
            };
          });
          // «2 per takt»: the bar in two, with a ring where the next chord lands
          const marks = [];
          if (split) {
            const spot = ghost ? d.parts[d.cur.p].bars[d.cur.b] : bar, at2 = room * this.halfway(spot) / this.slotsIn(spot);
            const box = 'position:absolute;top:6px;height:36px;box-sizing:border-box;border-radius:7px;display:flex;align-items:center;justify-content:center;';
            const look = split === 2 || isCur ? 'background:var(--card);border:2px dashed var(--blue)' : 'background:var(--tint)';
            const from = split === 2 ? left + Math.max(at2, wide(names[0], px) + 10) - 3 : left - 6;
            const to = split === 2 ? width - Math.max(5, edge - 6) : left + at2 - 3;
            marks.push({ kind: 'next', style: box + look + ';left:' + from.toFixed(1) + 'px;width:' + Math.max(22, to - from).toFixed(1) + 'px',
              // a tap on it changes nothing: that is where the next chord goes already
              tap: (e) => { if (split === 2 && e && e.stopPropagation) e.stopPropagation(); } });
            if (split === 1) marks.push({ kind: 'line', tap: () => {},
              style: 'position:absolute;top:8px;height:32px;left:' + (left + at2).toFixed(1) + 'px;border-left:1.5px dashed var(--blue);pointer-events:none' });
          }
          const before = ghost ? '' : bar.before;
          const right = after ? '' : isLast ? 'border-right:5px double var(--ink);' : k === row.items.length - 1 && !ghost ? 'border-right:1.5px solid var(--ink);' : '';
          const rounded = isCur || isMenu || isNext;
          return {
            work: isNext || (isCur && (!d.adv || d.slot !== null || this.waiting() !== null)) ? '1' : '',
            label: ghost ? 'Neste takt' : 'Takt ' + no,
            keyBox: keyBox,
            keyStyle: 'position:absolute;left:0;top:' + (bar && bar.ending ? -46 : -28) + 'px;height:23px;box-sizing:border-box;display:flex;align-items:center;padding:0 6px;border:1.5px solid var(--ink);background:var(--card);white-space:nowrap;font-family:Fortegn,Edwin,Georgia,serif;font-size:16px',
            ending: ghost || !bar.ending ? '' : bar.ending + '.',
            stop: !ghost && bar.stop,
            times: !ghost && after === 'rep' && bar.times > 2 ? '×' + bar.times : '',
            sigTop: sig.split('/')[0], sigBottom: sig.split('/')[1] || '',
            sigStyle: 'position:absolute;left:' + (before === 'rep' ? '22px' : '5px') + ';top:0;font-family:Fortegn,Edwin,Georgia,serif;font-weight:700;font-size:27px;line-height:23px;text-align:center',
            slots: slots,
            marks: marks,
            hasRhythm: paths.length > 0,
            paths: paths,
            tieOut: tieOut,
            rhythmStyle: 'position:absolute;left:' + left + 'px;top:50px;overflow:visible;pointer-events:none',
            rhythmWidth: room.toFixed(1),
            same: same,
            sameStyle: 'position:absolute;left:50%;top:50%;margin:-12px 0 0 -13px;color:' + (editing ? 'var(--line)' : 'var(--ink)'),
            restOnly: !ghost && bar.c.length === 1 && !!bar.c[0] && !!bar.c[0].rest,
            repStart: before === 'rep', dblStart: before === 'double' || (!!keyBox && before !== 'rep'), repEnd: after === 'rep', dblEnd: after === 'double',
            drag: ordering ? 'bar:' + (no - 1) : '',
            style: 'position:relative;flex:none;width:' + width + 'px;height:48px;box-sizing:border-box;display:flex;align-items:center;gap:4px;padding:0 ' + edge + 'px 0 ' + left + 'px;border-radius:' + (rounded ? '9px' : '0') + ';border:0;' + (isNext || ghost ? 'border:2px dashed var(--blue);' : 'border-left:1.5px solid var(--ink);' + right) + 'background:' + (isCur || isMenu ? 'var(--tint)' : 'transparent') + ';box-shadow:' + (isCur || isMenu ? '0 0 0 2px var(--blue)' : 'none') + (ordering ? ';cursor:grab;touch-action:pan-y;border-radius:9px;background:' + (picked ? 'var(--tint)' : 'var(--shade4)') + ';box-shadow:inset 0 0 0 ' + (picked ? '2px var(--blue)' : '2px var(--card)') : ''),
            tap: () => {
              this.stopPress();
              if (ordering) { this.pick(no - 1); return; }
              if (this._long) { this._long = false; return; }
              if (this.d().screen !== 'edit') return;
              if (ghost) this.set({ menu: { p: p, b: b, sub: 'next', root: 'next', pad: false }, toast: '', bass: false });
              else { this.set({ cur: { p: p, b: b, h: 0 }, adv: false, bass: false, toast: '' }); this.hear(); }
            },
            down: () => { if (!ghost && !ordering) this.press(p, b); },
            up: () => this.stopPress(),
            context: (e) => { if (e && e.preventDefault) e.preventDefault(); this.stopPress(); if (ordering) return; if (this.d().screen === 'edit' && ghost) this.set({ menu: { p: p, b: b, sub: 'next', root: 'next', pad: false }, toast: '', bass: false }); else if (this.d().screen === 'edit') this.set({ menu: { p: p, b: b, sub: null, pad: false }, cur: { p: p, b: b, h: 0 }, adv: false, toast: '', bass: false }); }
          };
        });
        // the round «+» puts a new bar right after the chosen one, unless a free bar is there already. After the last
        // bar of the part it stands beside the line; inside the part, on the foot of the bar line, clear of the chords
        const end = part.bars.length - 1;
        const cb = editing && !ordering && d.cur.p === p ? d.cur.b : -1;
        const k = row.items.findIndex((it) => it.b === cb);
        const plus = k >= 0 && this.touched(part.bars[cb]) && !(cb < end && !this.touched(part.bars[cb + 1]))
          && !(cb === end && target && target.p === p && target.b > end)
          && this.waiting() === null; // the arrow by the beats does that
        const right = row.widths.slice(0, k + 1).reduce((a, w) => a + Math.floor(w * 10) / 10, 0);
        lines.push({
          p: p,
          isRefs: false,
          refs: [],
          plus: plus,
          add: () => this.addBar(),
          dot: cb === end ? 28 : 24,
          plusStyle: 'position:absolute;z-index:2;padding:0;background:transparent;display:flex;align-items:center;justify-content:center;' + (cb === end
            ? 'left:' + (right + 1).toFixed(1) + 'px;top:0;width:31px;height:48px'
            : 'left:' + (right - 18).toFixed(1) + 'px;top:30px;width:36px;height:36px'),
          hasMark: marked,
          mark: part.name || '≡',
          markLabel: part.name ? 'Del ' + part.name : 'Del uten navn',
          markDrag: ordering && d.parts.length > 1 ? 'part:' + p : '',
          markTap: () => { if (this.d().order && this.d().screen === 'edit') this.set({ menu: { order: 'mark', mp: p, p: p, b: 0, sub: 'markmenu', pad: false }, partName: '', toast: '' }); },
          markStyle: this.mark(part.name || '≡') + ';position:absolute;left:0;top:-' + (32 + lane) + 'px' + (ordering ? ';cursor:grab;touch-action:none;background:var(--tint);box-shadow:0 0 0 3px var(--blue)' : ''),
          // (padding, not margin: a margin under would melt into the one above the next line, and the notes be written over)
          style: 'position:relative;display:flex;margin-top:' + (gap + lane) + 'px;height:48px;padding-bottom:' + under + 'px',
          bars: bars
        });
        y += gap + lane + 48 + under;
      });
    });
    const atWork = editing && d.parts.length ? d.parts[d.cur.p].bars[d.cur.b] : null;
    // On a phone the keys and menus are made at their own size (no scaling of the whole), and lower where there is
    // little height. «z» are the measures of the keys.
    const ph = !!g.phone, low = ph && (g.wide || g.h < 760), k = g.k || 1, top = ph ? 62 : 82;
    const edge = ph ? g.sheetX + g.seenW : g.sheetX + g.sheetW, middle = ph ? g.sheetX + g.seenW / 2 : g.sheetX + g.sheetW / 2;
    const z = measures(g);
    const fineNow = !!atWork && this.fine(atWork);
    // lying, with two rows of 16ths, everything is a little lower, so that the row at the foot is still there
    if (low && fineNow) Object.assign(z, { key: 42, mod: 38, row: 38, act: 44, head: 34, beat: 36 });
    const phonePad = () => 2 * z.pad + (z.head + 16 + (fineNow ? 2 * z.beat + 5 : z.beat)) + (d.bass ? Math.max(3 * z.bass + 10, 2 * z.key + 8) : 2 * z.key + 8) + (2 * z.mod + 8) + z.row + (z.act + 1 + z.gap) + 4 * z.gap;
    const padH = ordering ? (ph ? 72 : 84) : ph ? Math.min(phonePad(), g.h - 130) : fineNow ? 547 : 488;
    const lineAim = editing && !ordering && d.parts.length ? (d.slot !== null ? lineTops[d.cur.p + ':' + d.cur.b] : aimY) || 0 : 0;
    const toBar = d.adv && d.parts.length && this.waiting() === null ? this.target() : d.cur;
    const padKey = d.parts.length ? this.keyAt(d.parts, toBar.p, toBar.b) : { key: d.key, minor: d.minor };
    const scale = padKey.minor
      // the seven chords of the key, the ones used most on the first line; «Annen tone» takes the eighth place
      ? [[0, 'm'], [5, 'm'], [7, ''], [10, ''], [3, ''], [8, ''], [2, 'm7♭5']]
      : [[0, ''], [5, ''], [7, ''], [9, 'm'], [2, 'm'], [4, 'm'], [11, 'm7♭5']];
    const pads = scale.map((x) => {
      const label = this.noteName(x[0] + this.off(padKey), padKey) + this.qText(x[1]);
      return {
        label: label,
        pick: () => this.write(this.mod(x[0] + this.off(padKey), 12), x[1]),
        style: 'min-width:0;white-space:nowrap;height:' + z.key + 'px;padding:0;border-radius:14px;container-type:inline-size;font-family:' + keyFont + ';font-size:' + z.font + 'px;background:var(--shade1);color:var(--ink)',
        fit: 'display:block;white-space:nowrap;font-size:min(1em,calc((100cqi - 8px)/' + (label.length * .62).toFixed(2) + '))'
      };
    });
    const sel = editing && d.parts.length ? this.chosen() : null;
    const others = editing && !!d.parts.length && this.otherShown();
    // ♭ or ♯: as chosen here, else as the chosen chord is written, else as the key
    const signHere = sel ? this.accOf(sel.c.i, this.mod(this.majorLetter(sel.K) + this.stepOf(sel.c.i, sel.K, sel.c.s), 7), sel.K) : 0;
    const acc = others ? d.other.acc || d.sign || signHere || (padKey.key > 0 ? 1 : -1) : 0;
    const half = (on) => 'width:' + (g.wide || ph ? 44 : 56) + 'px;height:' + (z.row - 6) + 'px;padding:0;border-radius:11px;font-family:Fortegn,' + '\'Atkinson Hyperlegible\',system-ui,sans-serif;font-size:24px;' + (on ? 'background:var(--lift);color:var(--ink);box-shadow:0 1px 4px rgba(17,19,22,.32)' : 'background:transparent;color:var(--soft2)');
    const notes = [];
    if (others) {
      const tonic = this.majorLetter(padKey), there = d.slot === null && !d.adv && this.waiting() === null && sel ? this.mod(this.pc(sel.K.key) + sel.c.i, 12) : null;
      const note = (l, by, column, row) => {
        const semi = [0, 2, 4, 5, 7, 9, 11][l] + by, i = this.mod(semi - this.pc(padKey.key), 12), on = there === this.mod(semi, 12);
        notes.push({
          label: this.spell([0, 2, 4, -1, 1, 3, 5][l] + 7 * by), on: on,
          pick: () => this.pickNote(i, this.mod(l - tonic, 7)),
          style: 'grid-column:' + column + ' / span 2;grid-row:' + row + ';height:' + z.key + 'px;min-width:0;padding:0;white-space:nowrap;border-radius:14px;font-family:' + keyFont + ';font-size:' + z.font + 'px;background:' + (row === 1 ? 'var(--key)' : 'var(--shade1)') + ';color:' + (on ? 'var(--blue);box-shadow:inset 0 0 0 1.5px var(--blue)' : 'var(--ink)')
        });
      };
      // C♯ D♯ F♯ G♯ A♯, or D♭ E♭ G♭ A♭ B♭, over C D E F G A H
      (acc > 0 ? [0, 1, 3, 4, 5] : [1, 2, 4, 5, 6]).forEach((l, n) => note(l, acc > 0 ? 1 : -1, [2, 4, 8, 10, 12][n], 1));
      for (let l = 0; l < 7; l += 1) note(l, 0, 2 * l + 1, 2);
    }
    const bassKeys = editing && d.bass ? this.bassKeys().map((t) => ({
      label: t ? this.spell([0, 2, 4, -1, 1, 3, 5][t.l] + 7 * t.acc) : '', ord: t && t.ord ? t.ord : '',
      pick: () => { if (t) this.setBass(t); },
      style: 'height:' + z.bass + 'px;min-width:0;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:0;font-family:' + keyFont + ';font-size:' + (g.wide || ph ? 19 : 24) + 'px;' + (!t ? 'visibility:hidden' : t.acc ? 'background:var(--tint)' : 'background:var(--tint2);font-weight:700') + (t && t.ord ? ';box-shadow:inset 0 0 0 2px var(--blue)' : '')
    })) : [];
    const q = sel ? sel.c.q : null, lit = sel ? { m: this.modeOf(q) === 'moll', '7': ['7', 'm7', '7sus4'].includes(q), maj7: q === 'maj7' || q === 'm(maj7)', sus4: /sus4/.test(q), '6': q === '6' || q === 'm6', add9: q === 'add9' || q === 'madd9', '/': d.bass || sel.c.bass !== null } : {};
    const blank = this.blankBar();
    const seg = (on, ink) => 'flex:1;min-width:0;height:' + (z.mod - 6) + 'px;border-radius:11px;padding:0;' + (on ? 'background:var(--lift);color:var(--ink);font-weight:700;box-shadow:0 1px 4px rgba(17,19,22,.32)' : 'background:transparent;color:' + (ink ? 'var(--soft)' : 'var(--faint)'));
    const mods = [['m', 'm'], ['7', '7'], ['maj7', this.qText('maj7')], ['sus4', 'sus4'], ['6', '6'], ['add9', 'add9'], ['/', '/ bass'], ['other', 'Flere …']].map((x) => ({
      label: x[1], on: !!lit[x[0]],
      pick: () => this.modify(x[0]),
      style: 'min-width:0;width:100%;height:' + z.mod + 'px;border-radius:12px;padding:0;white-space:nowrap;' + (ph ? 'font-size:15px;' : '') + 'font-family:' + (x[0] === 'maj7' ? 'Trekant,system-ui,sans-serif' : 'inherit') + ';' + (lit[x[0]] ? 'background:var(--tint);color:var(--blue);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--key);color:' + (sel || (x[0] === 'other' && (d.slot !== null || blank)) ? 'var(--ink)' : 'var(--faint)'))
    }));
    // «Dur | m»: one of two, both grey with no chord to work on
    const now = sel ? this.modeOf(q) : '';
    mods[0] = {
      pair: true,
      style: 'display:flex;gap:3px;padding:3px;height:' + z.mod + 'px;box-sizing:border-box;border-radius:14px;background:var(--key);min-width:0;width:100%',
      halves: [['Dur', 'dur'], ['m', 'moll']].map((x) => ({ label: x[0], on: now === x[1], style: seg(now === x[1], !!sel), pick: () => this.modify(x[1]) }))
    };

    const menu = d.menu;
    const mpart = menu ? d.parts[menu.p] : null;
    const mbar = mpart ? mpart.bars[menu.b] : null;
    let menuStyle = '', menuTop = 0;
    if (menu) {
      const card = 'position:absolute;width:320px;box-sizing:border-box;background:var(--card);border-radius:18px;box-shadow:0 14px 44px rgba(17,19,22,.34);padding:10px;display:flex;flex-direction:column;gap:8px;';
      const scroll = this.ctx.scroll ? this.ctx.scroll() : 0, mid = g.sheetX + g.sheetW / 2 - 160;
      if (ph) menuStyle = card + (g.wide ? 'right:6px;width:' + g.panW + 'px;' : 'left:6px;width:' + (g.w - 12) + 'px;') + (menu.sub === 'name' ? 'top:62px;' : 'bottom:6px;') + 'max-height:' + (g.h - (g.wide ? 12 : 70)) + 'px;overflow:auto';
      else if (menu.sub === 'markmenu') { menuTop = 82 + lineTops[menu.mp + ':0'] - scroll + 2; menuStyle = card + 'width:240px;left:' + (g.sheetX + 32) + 'px'; }
      else if (menu.sub === 'name' || menu.order) menuStyle = card + 'left:' + mid + 'px;top:' + (g.wide ? 90 : 200) + 'px';
      else if (menu.pad || menu.keys) menuStyle = card + (menu.sub === 'other' ? 'width:360px;left:' + (g.w - 380) : 'left:' + (g.w - 340)) + 'px;bottom:90px';
      else if (menu.ref) { menuTop = 82 + refTops[menu.p] - scroll + 50; menuStyle = card + 'left:' + (g.sheetX + 80) + 'px'; }
      else {
        const col = menu.b % 4;
        menuTop = 82 + lineTops[menu.p + ':' + menu.b] - scroll + 58;
        const left = Math.max(12, Math.min(g.w - 332, g.sheetX + 32 + col * (g.sheetW - 64) / 4 - 60));
        menuStyle = card + 'left:' + left + 'px';
      }
    }
    const names = ['Intro', 'Vers', 'Refreng', 'Bro', 'Mellomspill', 'Instrumental', 'Outro', 'A', 'B', 'C'];
    let choices = [];
    if (menu && menu.sub === 'part') {
      const at = { p: menu.p, b: menu.b };
      choices = names.map((name) => ({ label: name, pick: () => (menu.order ? this.nameChosen(menu, name) : this.change((parts) => this.newPart(parts, at, name), '')) }));
      choices.push({ label: 'Eget navn …', wide: true, pick: () => this.set({ menu: Object.assign({}, menu, { sub: 'name' }), partName: '' }) });
      // and the parts that are written, to be played again
      if (!menu.order) [...new Set(d.parts.filter((x) => !x.ref && x.name && x.bars.some((y) => y.c.some(Boolean))).map((x) => x.name))]
        .forEach((name) => choices.push({ label: 'Gjenta ' + name, wide: true, pick: () => this.addRef(name) }));
      if (menu.order === 'mark' && d.parts[menu.mp].name) choices.push({ label: 'Fjern navnet', wide: true, pick: () => this.dropMark(menu.mp) });
    }
    if (menu && menu.sub === 'markmenu') {
      const part = d.parts[menu.mp];
      choices = [{ label: part.name ? 'Nytt navn …' : 'Gi navn …', pick: () => this.set({ menu: Object.assign({}, menu, { sub: 'part', root: 'markmenu' }), partName: '' }) }];
      if (part.name && part.bars.some((x) => x.c.some(Boolean))) choices.push({ label: 'Gjenta nederst', pick: () => this.repeatLast(part.name) });
      if (d.parts.length > 1) choices.push({ label: 'Slett del', style: 'height:48px;border-radius:12px;background:var(--redbg2);color:var(--red);font-weight:700', pick: () => this.dropPart(menu.mp) });
    }
    const goSub = (sub) => () => this.set({ menu: Object.assign({}, menu, { sub: sub }) });
    if (menu && menu.sub === 'other') {
      // only the endings; on an empty place there is only the field
      const now = d.parts[menu.p].bars[menu.b].c[d.cur.h], there = !!now && !now.nc && !now.rest && d.slot === null;
      const minor = there && this.modeOf(now.q) === 'moll';
      choices = !there ? [] : SUFFIXES.flatMap((row) => row.map((base, n) => {
        const q = minor && base in MINOR ? MINOR[base] : base, on = now.q === q;
        return {
          label: this.qText(base),
          style: (n ? '' : 'grid-column-start:1;') + 'min-width:0;height:48px;padding:0;white-space:nowrap;border-radius:12px;font-family:' + keyFont + ';font-size:19px;' + (on ? 'background:var(--tint);color:var(--blue);box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--shade1);color:var(--ink)'),
          pick: () => {
            const parts = this.copy(d.parts), c = parts[menu.p].bars[menu.b].c[d.cur.h];
            c.q = q; delete c.carried;
            this.commit({ parts: parts, menu: null });
            this.hear();
          }
        };
      }));
    }
    // under the endings: a bracket before the chosen chord, and one after it
    const inBar = menu && menu.sub === 'other' && d.slot === null ? d.parts[menu.p].bars[menu.b].c[d.cur.h] : null;
    const parenKeys = !inBar || inBar.nc || inBar.rest ? [] : [['open', '(', 'foran'], ['close', ')', 'etter']].map((x) => ({
      sign: x[1], label: x[2], name: x[1] + ' ' + x[2], on: inBar[x[0]] ? 'true' : 'false',
      style: 'height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;gap:8px;' + (inBar[x[0]] ? 'background:var(--tint);color:var(--blue);box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--shade1)'),
      pick: () => { this.paren(x[0]); this.set({ menu: null }); }
    }));
    const nameIt = () => {
      const name = (this.d().partName || '').trim();
      if (!name) return;
      if (menu.order) this.nameChosen(menu, name); else this.change((parts) => this.newPart(parts, { p: menu.p, b: menu.b }, name), '');
    };
    if (menu && menu.sub === 'next') choices = [{ label: 'Ny del …', pick: goSub('part') }, { label: 'Ny toneart …', pick: goSub('key') }];
    const onBar = (fn) => () => {
      const parts = this.copy(d.parts);
      fn(parts[menu.p].bars[menu.b], parts);
      this.commit({ parts: parts });
    };
    const barline = (side, kind) => onBar((bar) => { bar[side] = kind; });
    const ending = (n) => onBar((bar, parts) => {
      bar.ending = bar.ending === n ? 0 : n;
      if (bar.ending !== 1) return;
      bar.after = 'rep';
      const before = parts[menu.p].bars[menu.b - 1];
      if (before && before.ending === 1 && before.after === 'rep') before.after = '';
    });
    const small = (on) => 'height:48px;min-width:0;padding:0;white-space:nowrap;border-radius:12px;font-size:14px;' + (on ? 'background:var(--tint);color:var(--blue);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--key);color:var(--ink)');
    const marks = mbar ? [
      { label: 'Stopp', pick: onBar((bar) => { bar.stop = !bar.stop; }), style: small(mbar.stop) },
      { label: '1. hus', pick: ending(1), style: small(mbar.ending === 1) },
      { label: '2. hus', pick: ending(2), style: small(mbar.ending === 2) },
      { label: 'Fermate', style: small(mbar.c.some((c) => !!c && c.fermata)), pick: () => {
        // on the chosen chord when the menu is for the bar you are in, else on the last chord of the bar
        const had = mbar.c.some((c) => !!c && c.fermata), mine = menu.p === d.cur.p && menu.b === d.cur.b && mbar.c[d.cur.h];
        const h = mine ? d.cur.h : mbar.c.reduce((last, c, i) => (c ? i : last), -1);
        if (!had && h < 0) { this.set({ menu: null, toast: 'Skriv en akkord først', canUndo: false }); return; }
        onBar((bar) => {
          if (had) bar.c.forEach((c) => { if (c) delete c.fermata; });
          else bar.c[h].fermata = true;
        })();
      } }
    ] : [];
    const isRef = !!menu && !!menu.ref;
    const timesNow = isRef ? mpart.times : mbar ? mbar.times : 2;
    const timesChoices = (isRef ? [1, 2, 3, 4] : [2, 3, 4]).map((n) => ({
      label: '×' + n,
      style: 'width:48px;height:40px;border-radius:10px;' + (timesNow === n ? 'background:var(--tint);color:var(--blue);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--key);color:var(--ink)'),
      pick: isRef
        ? () => { const parts = this.copy(d.parts); parts[menu.p].times = n; this.commit({ parts: parts }); }
        : onBar((bar) => { bar.times = n; })
    }));

    const shiftStyle = 'height:48px;border-radius:12px;background:var(--key);font-size:15px';
    // the new keys on offer from a place: a semitone, a tone, back to the key of the song, or one from the list
    const keyChoices = (at, now, move) => {
      const up = (by) => () => {
        const pc = this.mod(this.pc(now.key) + by, 12);
        const f = pc === 6 && now.minor ? -6 : [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5][pc];
        this.newKey(at, { key: f, minor: now.minor }, move);
      };
      const out = [{ label: 'Halvtone opp', pick: up(1), style: shiftStyle }, { label: 'Heltone opp', pick: up(2), style: shiftStyle }];
      if (this.pc(now.key) !== this.pc(d.key) || now.minor !== d.minor) out.push({ label: 'Tilbake til ' + this.nameOfKey(d.key, d.minor), pick: () => this.newKey(at, { key: d.key, minor: d.minor }, move), style: shiftStyle });
      out.push({ label: 'Velg …', pick: () => this.set({ menu: null, keys: true, keysFor: Object.assign({ minor: now.minor, move: move }, at), toast: '' }), style: shiftStyle });
      return out;
    };
    let shifts = [];
    if (menu && !menu.sub) {
      if (menu.ref) shifts = keyChoices({ p: menu.p, ref: true }, this.keyAt(d.parts, menu.p, 0), true);
      else {
        const at = { p: menu.p, b: menu.b };
        if (mbar.key) shifts.push({ label: 'Fjern modulasjon', pick: () => this.newKey(at, this.keyAt(d.parts, menu.p, menu.b, true), false), style: shiftStyle });
      }
    }

    if (menu && menu.sub === 'key') choices = keyChoices({ p: menu.p, b: menu.b }, this.keyAt(d.parts, menu.p, menu.b), false);

    const firstBar = d.parts.length ? d.parts.find((x) => !x.ref)?.bars[0] : null;
    const six = compound(firstBar ? this.sigName(firstBar) : d.meter);
    const felt = !six && d.feel !== 'Straight' ? d.feel + ' ' + d.sub + 'ths' : '';
    const written = [d.tempo ? (six ? '♩. = ' : '♩ = ') + d.tempo : '', felt].filter(Boolean).join('   ');
    const tempoText = written || '+ Tempo og feel';
    const here = d.parts.length ? d.parts[d.cur.p].bars[d.cur.b] : null;
    const hasBeats = editing && !!here;
    let beats = [], beatHint = '', beatName = '', canBind = false, canRemove = false, tied = false, columns = '', fine = false;
    if (hasBeats) {
      const at = this.places(here), N = this.slotsIn(here), beat = this.beatOf(here), n = at.length, h = Math.min(d.cur.h, n - 1);
      const eighths = this.sigOf(here)[1] === 8; // counted one by one
      const written = here.c.some(Boolean), sel = d.slot === null ? here.c[h] : null;
      const hereKey = this.keyAt(d.parts, d.cur.p, d.cur.b);
      fine = this.fine(here);
      // the count at a place: «3», «og», and with sixteenths «e» and «a»
      const count = (x) => (eighths ? (x % 1 ? 'og' : String(x + 1)) : x % 2 === 0 ? String(x / 2 + 1) : ['e', 'og', 'a'][(x % 2) * 2 - 1]);
      const where = (x) => (eighths ? 'åttedel ' + (Math.floor(x) + 1) + (x % 1 ? '-og' : '') : 'slag ' + (Math.floor(x / 2) + 1) + (x % 2 ? '-' + count(x) : ''));
      beatName = !sel ? '' : sel.rest ? 'pausen' : this.chordName(sel, hereKey);
      beatHint = d.slot !== null ? 'Ny akkord på ' + where(d.slot)
        : !written ? (here.hold ? 'Som forrige' : 'Velg akkord')
          : this.waiting() !== null ? 'Neste akkord på ' + where(this.waiting())
          : d.adv ? (g.phone || g.wide ? 'Neste i ny takt' : 'Neste akkord i ny takt')
            : (sel.rest ? 'Pausen' : beatName) + ' på ' + where(at[h]) + ' er valgt';
      canRemove = !!sel && n > 1;
      // the last chord, late in the bar, can be held over the barline
      const open = !!sel && this.holdsOver(d.parts, d.cur.p, d.cur.b, sel);
      canBind = n > 1 && h === n - 1 && !!sel && !sel.rest && !sel.nc && (!!here.tie || at[h] >= N - beat);
      tied = !!here.tie && open;
      beats = Array.from({ length: fine ? N * 2 : N }, (x, k) => {
        const i = fine ? k / 2 : k;
        const starts = at.indexOf(i);
        let holds = 0;
        at.forEach((a, j) => { if (a <= i) holds = j; });
        const under = d.kpos === i && starts < 0, typed = d.typing && (d.kpos === i) ? d.typing : null;
        const picked = d.slot === i || under, chosen = picked || (d.slot === null && written && holds === h && (d.kpos === null || d.kpos === i || starts !== h)), head = picked || (chosen && starts === h);
        const off = eighths ? i % 1 !== 0 : i % 2 !== 0;
        // where the second chord of the bar will go («2 per takt»)
        const due = this.waiting() === i && starts < 0;
        // a chord that is not there yet will go here: the blue dashed field says so, with no sign of its own
        const next = picked || due || (starts >= 0 && !here.c[starts] && !here.hold);
        return {
          i: i,
          drag: starts >= 0 && here.c[starts] ? 'beat:' + starts : '',
          num: count(i),
          label: where(i).replace(/^./, (c) => c.toUpperCase()),
          text: typed ? typed.text : starts < 0 ? (off ? '' : '–') : !here.c[starts] ? (here.hold ? '%' : '–') : here.c[starts].rest ? 'pause' : this.chordName(here.c[starts], hereKey),
          style: 'height:' + (i % 1 ? Math.round(z.beat * .8) : z.beat) + 'px;align-self:end;min-width:0;padding:0 ' + (ph ? 1 : 3) + 'px;border-radius:' + z.brad + 'px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;white-space:nowrap;background:' + (head ? 'var(--tint)' : off ? 'var(--card)' : 'var(--shade1)') + (next ? ';border:2px dashed var(--blue)' : head ? ';box-shadow:inset 0 0 0 2px var(--blue)' : off ? ';box-shadow:inset 0 0 0 1px var(--edge4)' : ''),
          textStyle: 'font-family:' + keyFont + ';font-size:' + (ph ? 17 : fine ? 19 : 21) + 'px;line-height:24px;min-height:24px;pointer-events:none;color:' + (typed ? (typed.bad ? 'var(--bad)' : 'var(--blue)') : next ? 'var(--blue)' : starts < 0 ? 'var(--line)' : 'var(--ink)'),
          tap: () => {
            // a chord is chosen, to be changed; an empty place is chosen, for one more chord
            if (starts >= 0) { this.set({ cur: { p: d.cur.p, b: d.cur.b, h: starts }, adv: false, slot: null, bass: false, toast: '' }); this.hear(); }
            else if (written) this.pickSlot(i);
          }
        };
      });
      // a cell grows to hold its chord, and the others give way; sixteenths stand in two lines, broken between beats
      const per = beat * 2, wide = per * Math.ceil(N / beat / 2);
      columns = fine ? 'repeat(' + wide + ',minmax(max-content,1fr))'
        : !eighths ? 'repeat(' + N / 2 + ',minmax(max-content,1.35fr) minmax(max-content,1fr))' : 'repeat(' + N + ',minmax(max-content,1fr))';
    }

    const listMinor = d.keysFor ? d.keysFor.minor : d.minor;
    const listKey = d.keysFor ? this.keyAt(d.parts, d.keysFor.p, d.keysFor.ref ? 0 : d.keysFor.b).key : d.key;
    // one line for each signature; the name that the Dur/Moll switch points to stands out
    const keyRow = (f) => {
      const half = (on, side) => 'text-align:' + side + ';' + (on ? 'font-weight:700;color:var(--ink)' : 'color:var(--soft)');
      return {
        major: this.nameOfKey(f, false),
        minor: this.nameOfKey(f, true),
        label: this.nameOfKey(f, false) + ' / ' + this.nameOfKey(f, true),
        majorStyle: half(!listMinor, 'right'),
        minorStyle: half(listMinor, 'left'),
        style: 'height:40px;flex:none;display:grid;grid-template-columns:1fr 22px 1fr;align-items:center;padding:0 8px;border-radius:10px;font-size:21px;' + (f === listKey ? 'background:var(--tint);box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:transparent'),
        pick: () => (d.keysFor ? this.newKey(d.keysFor, { key: f, minor: d.keysFor.minor }, !!d.keysFor.move) : this.set({ key: f, keys: false }))
      };
    };

    const metering = !!menu && menu.sub === 'meter';
    const at = metering ? { p: menu.p, b: menu.b } : null;
    const own = metering ? d.top + '/' + d.unit : '';
    const steps = [2, 4, 8];
    const vals = {
      menuMeter: metering,
      meterKeys: metering ? METERS.map((m) => ({ label: m, pick: () => this.setMeter(at, m, d.one),
        style: 'height:48px;min-width:0;padding:0;border-radius:12px;' + (m === d.meterNow ? 'background:var(--tint);color:var(--blue);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--key);color:var(--ink)') })) : [],
      fromHere: () => this.set({ one: false }),
      onlyHere: () => this.set({ one: true }),
      fromStyle: this.pill(!d.one) + ';flex:1;min-width:0;padding:0 8px;font-size:15px',
      oneStyle: this.pill(!!d.one) + ';flex:1.4;min-width:0;padding:0 8px;font-size:15px',
      stepStyle: 'width:44px;height:44px;border-radius:22px;background:var(--key);font-size:24px;padding:0',
      topNow: d.top, unitNow: d.unit, ownName: own,
      lessTop: () => this.set({ top: Math.max(1, d.top - 1) }),
      moreTop: () => this.set({ top: Math.min(15, d.top + 1) }),
      lessUnit: () => this.set({ unit: steps[Math.max(0, steps.indexOf(d.unit) - 1)] }),
      moreUnit: () => this.set({ unit: steps[Math.min(2, steps.indexOf(d.unit) + 1)] }),
      useOwn: () => this.setMeter(at, own, d.one),
      hasBeats: hasBeats,
      sixPressed: fine ? 'true' : 'false',
      sixStyle: 'flex:none;height:' + z.head + 'px;padding:0 ' + (ph ? 10 : 12) + 'px;border-radius:10px;font-size:15px;white-space:nowrap;' + (fine ? 'background:var(--tint);color:var(--blue);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--key)'),
      toggleSix: () => this.toggleSix(),
      twoPressed: d.two ? 'true' : 'false',
      twoStyle: 'flex:none;height:' + z.head + 'px;padding:0 ' + (ph ? 8 : 12) + 'px;border-radius:10px;font-size:15px;white-space:nowrap;' + (d.two ? 'background:var(--tint);color:var(--blue);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--key);color:' + (hasBeats && this.halfway(d.parts[d.cur.p].bars[d.cur.b] || this.bar()) === null ? 'var(--faint)' : 'var(--ink)')),
      toggleTwo: () => this.toggleTwo(),
      beats: beats,
      beatHint: beatHint,
      beatName: beatName,
      canRemove: canRemove,
      removeChord: () => this.removeChord(),
      beatGrid: 'display:grid;grid-template-columns:' + (columns || 'repeat(4,minmax(0,1fr))') + ';gap:5px;flex:1;min-width:0',
      goNext: () => this.goNext(),
      nextStyle: 'flex:none;width:' + z.next + 'px;height:' + z.beat + 'px;padding:0;border-radius:' + z.brad + 'px;display:flex;align-items:center;justify-content:center;background:var(--key);color:' + (hasBeats && this.canGoNext() ? 'var(--ink)' : 'var(--faint)'),
      canBind: canBind,
      bindOver: () => this.bindOver(),
      bindLabel: ph ? '⌒' : '⌒ Bindebue',
      removeLabel: ph || g.wide ? '✕ Fjern' : '✕ Fjern ' + beatName,
      removeName: '✕ Fjern ' + beatName,
      removeStyle: 'flex:none;height:' + z.head + 'px;padding:0 ' + (ph ? 10 : 12) + 'px;border-radius:10px;background:var(--key);font-size:15px;white-space:nowrap',
      headStyle: 'display:flex;align-items:center;gap:' + (ph ? 6 : 8) + 'px;height:' + z.head + 'px',
      headHint: 'flex:1;min-width:0;overflow:hidden;font-size:' + (ph ? 14 : 16) + 'px;line-height:' + (ph ? 16 : 17) + 'px;max-height:' + (ph ? 32 : 34) + 'px',
      bindStyle: 'flex:none;min-width:' + (ph ? 40 : 0) + 'px;height:' + z.head + 'px;padding:0 ' + (ph ? 10 : 12) + 'px;border-radius:10px;font-size:15px;white-space:nowrap;' + (tied ? 'background:var(--tint);color:var(--blue);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--key)'),
      padStyle: 'position:absolute;' + (g.wide ? 'left:' + (edge + (ph ? 6 : 10)) + 'px;right:' + (ph ? 6 : g.sheetX) + 'px;top:' + (ph ? 6 : 82) + 'px;bottom:' + (ph ? 6 : 10) + 'px;overflow:auto;' : 'left:' + (ph ? 6 : 10) + 'px;right:' + (ph ? 6 : 10) + 'px;bottom:' + (ph ? 6 : 10) + 'px;height:' + padH + 'px;' + (ph ? 'overflow:auto;' : '')) + 'background:var(--card);border-radius:22px;box-shadow:0 4px 22px rgba(17,19,22,.18);padding:' + z.pad + 'px;box-sizing:border-box;display:flex;flex-direction:column;gap:' + z.gap + 'px',
      bassKeys: bassKeys,
      bassTitle: sel ? 'Velg bass til ' + this.noteName(sel.c.i, sel.K, sel.c.s) + this.qText(sel.c.q) : '',
      noBass: () => this.setBass(null),
      padsStyle: d.bass || others ? 'display:none' : 'display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:' + (ph ? 8 : 10) + 'px',
      otherStyle: 'height:' + z.key + 'px;border-radius:14px;background:var(--key);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:0 2px;font-size:14px;line-height:15px',
      ncStyle: 'height:' + z.row + 'px;min-width:0;padding:0;border-radius:12px;background:var(--key);font-family:' + keyFont + ';font-size:' + (ph ? 17 : 19) + 'px',
      others: others,
      notes: notes,
      otherNotes: () => this.openOther(),
      otherBack: () => this.set({ other: null }),
      useFlats: () => this.set({ other: Object.assign({}, d.other, { acc: -1 }), sign: -1 }),
      useSharps: () => this.set({ other: Object.assign({}, d.other, { acc: 1 }), sign: 1 }),
      flatOn: acc < 0, sharpOn: acc > 0, flatsStyle: half(acc < 0), sharpsStyle: half(acc > 0),
      plainPads: !d.bass && !others,
      pauseWord: !g.wide && g.w >= 600,
      pauseStyle: 'height:' + z.row + 'px;min-width:0;padding:0;border-radius:12px;background:var(--key);display:flex;align-items:center;justify-content:center;gap:8px',
      againStyle: 'height:' + z.row + 'px;min-width:0;padding:0;border-radius:12px;background:var(--key);display:flex;align-items:center;justify-content:center;gap:' + (ph || g.wide ? 5 : 8) + 'px;' + (ph || g.wide ? 'font-size:' + (ph ? 15 : 16) + 'px;line-height:16px;text-align:left' : 'white-space:nowrap'),
      rowKey: 'height:' + z.row + 'px;padding:0 14px;border-radius:12px;background:var(--key);white-space:nowrap;' + (ph ? 'font-size:15px;' : ''),
      undoStyle: 'height:' + z.row + 'px;min-width:0;border-radius:12px;background:var(--key);white-space:nowrap;' + (ph ? 'font-size:15px;' : '') + (!d.bass && !others ? 'padding:0' : 'padding:0 14px;margin-left:auto'),
      nextRow: !d.bass && !others
        ? 'display:grid;gap:' + z.rgap + 'px;grid-template-columns:repeat(4,minmax(0,1fr))'
        : 'display:flex;align-items:center;gap:' + (ph ? 8 : 10) + 'px;min-height:' + z.row + 'px',
      // beside the sheet each group has its own line (signs, endings, the rest); below it they share one
      // m 7 maj7 sus4 · 6 add9 / bass Flere: one line, two on a phone and in the panel beside the sheet
      modsStyle: ph && g.wide ? 'display:grid;gap:6px;grid-template-columns:minmax(0,2fr) repeat(5,minmax(0,1fr)) repeat(2,minmax(0,1.4fr))' : g.wide ? 'display:flex;flex-direction:column;gap:8px' : 'display:grid;gap:8px;grid-template-columns:' + (g.w < 600 ? 'repeat(4,minmax(0,1fr))' : 'repeat(6,minmax(0,1fr)) repeat(2,minmax(0,1.3fr))'),
      groupStyle: g.wide && !ph ? 'display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px' : 'display:contents',
      actsStyle: 'display:grid;grid-template-columns:repeat(' + (g.wide && !ph ? 3 : 5) + ',minmax(0,1fr));gap:' + (ph ? 6 : 8) + 'px;border-top:1px solid var(--key);padding-top:' + (ph ? z.gap : 10) + 'px',
      actStyle: 'height:' + z.act + 'px;min-width:0;padding:0;border-radius:12px;background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:' + (low ? 1 : 3) + 'px;font-size:' + (ph ? 13 : 15) + 'px;white-space:nowrap',
      iconRow: 'height:' + (low ? 24 : 28) + 'px;display:flex;align-items:center;justify-content:center;gap:' + (ph ? 2 : 4) + 'px',
      boxed: 'display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:' + (ph ? 20 : 25) + 'px;height:' + (ph ? 19 : 22) + 'px;border:2px solid var(--ink);border-radius:' + (ph ? 6 : 7) + 'px;font-family:Fortegn,Edwin,Georgia,serif;font-weight:700;font-size:' + (ph ? 12 : 14) + 'px',
      padMeter: () => this.openMeter(),
      soundPressed: this.ctx.soundOn && this.ctx.soundOn() ? 'true' : 'false',
      soundWaves: this.ctx.soundOn && this.ctx.soundOn() ? 'M15 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12' : 'M16 9l5 6M21 9l-5 6',
      soundStyle: 'width:44px;height:' + z.head + 'px;flex:none;padding:0;border-radius:12px;display:flex;align-items:center;justify-content:center;' + (this.ctx.soundOn && this.ctx.soundOn() ? 'background:var(--tint);color:var(--blue);box-shadow:inset 0 0 0 1.5px var(--blue)' : 'background:var(--key);color:var(--soft)'),
      toggleSound: () => {
        const on = !(this.ctx.soundOn && this.ctx.soundOn());
        if (this.ctx.setSound) this.ctx.setSound(on);
        this.set({});
        if (on) this.hear();
      },
      rootStyle: 'position:relative;width:' + g.w + 'px;height:' + g.h + 'px;overflow:hidden;background:var(--desk);font-family:Fortegn,\'Atkinson Hyperlegible\',system-ui,sans-serif;font-size:17px;color:var(--ink)',
      backdrop: 'position:absolute;left:0;top:0;width:' + g.w + 'px;height:' + g.h + 'px;background:rgba(17,19,22,.12)',
      formStyle: 'position:absolute;left:' + g.formX + 'px;width:' + (ph ? g.formW : 700) + 'px;' + (ph ? 'top:62px;max-height:' + (g.h - 68) + 'px;overflow:auto;padding:' + (g.wide ? '10px 16px;gap:8px 18px;' : '16px;gap:14px;') : 'top:96px;padding:28px 32px;gap:20px;') + 'background:var(--card);border-radius:22px;box-shadow:0 8px 30px rgba(17,19,22,.16);box-sizing:border-box;' + (ph && g.wide ? 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);align-content:start' : 'display:flex;flex-direction:column'),
      formKind: ph && g.wide ? 'low' : '',
      formCol: ph && g.wide ? 'display:flex;flex-direction:column;gap:8px;min-width:0' : 'display:contents',
      tempoBox: 'position:absolute;' + (ph ? (g.wide ? 'right:6px;width:' + g.panW + 'px;' : 'left:6px;width:' + (g.w - 12) + 'px;') + 'top:6px;max-height:' + (g.h - 12) + 'px;overflow:auto;' : 'left:' + (middle - 190) + 'px;width:380px;top:' + Math.max(20, Math.min(200, g.h - 640)) + 'px;') + 'box-sizing:border-box;background:var(--card);border-radius:22px;box-shadow:0 14px 44px rgba(17,19,22,.34);padding:16px;display:flex;flex-direction:column;gap:12px',
      isForm: isForm,
      isSheet: !isForm,
      editing: editing,
      viewing: viewing,
      topRight: isForm || (editing && !ordering),
      writingSheet: editing && !ordering,
      ordering: ordering,
      padOpen: editing && !ordering,
      toOrder: () => this.set({ order: true, picked: null, menu: null, bass: false, keys: false, tempoOpen: false, toast: '' }),
      toWrite: () => this.set({ order: false, picked: null, menu: null, toast: '' }),
      orderStyle: 'position:absolute;background:var(--card);border-radius:22px;box-shadow:0 -2px 16px rgba(17,19,22,.14);display:flex;box-sizing:border-box;' + (ph ? 'padding:10px;gap:8px;' : 'padding:12px 14px;gap:10px;') + (g.wide ? 'left:' + (edge + (ph ? 6 : 10)) + 'px;right:' + (ph ? 6 : g.sheetX) + 'px;top:' + (ph ? 6 : 82) + 'px;flex-direction:column;' : 'left:' + (ph ? 6 : 10) + 'px;right:' + (ph ? 6 : 10) + 'px;bottom:' + (ph ? 6 : 10) + 'px;height:' + padH + 'px;align-items:center;'),
      hintStyle: (g.wide ? '' : 'flex:1;') + 'min-width:0;color:var(--soft);font-size:16px;line-height:20px;text-align:center',
      orderHint: d.picked ? (d.picked[0] === d.picked[1] ? '1 takt' : d.picked[1] - d.picked[0] + 1 + ' takter') : 'Dra takter og deler',
      nameStyle: 'height:52px;padding:0 16px;border-radius:12px;white-space:nowrap;' + (d.picked ? 'background:var(--fill);color:#fff;font-weight:700' : 'background:var(--shade4);color:var(--line)'),
      nameBars: () => {
        if (!this.d().picked) { this.set({ toast: 'Trykk på takter først', canUndo: false }); return; }
        this.set({ menu: { order: 'name', p: 0, b: 0, sub: 'part', pad: false }, partName: '', toast: '' });
      },
      asking: !!d.asking,
      leave: () => {
        if (!this.changed()) { if (this.ctx.cancel) this.ctx.cancel(); return; }
        this.set({ asking: true, menu: null, keys: false, tempoOpen: false, toast: '', bass: false });
      },
      keepOn: () => this.set({ asking: false }),
      dropAll: () => { if (this.ctx.cancel) this.ctx.cancel(); },
      askTitle: this.ctx.base !== undefined && this.ctx.base !== null ? 'Forkaste endringene?' : 'Slette skjemaet?',
      dropLabel: this.ctx.base !== undefined && this.ctx.base !== null ? 'Forkast' : 'Slett',
      askStyle: 'position:absolute;left:' + (g.w - Math.min(360, g.w - 24)) / 2 + 'px;top:' + Math.max(ph ? 40 : 90, g.h / 2 - 160) + 'px;width:' + Math.min(360, g.w - 24) + 'px;box-sizing:border-box;background:var(--card);border-radius:22px;box-shadow:0 14px 44px rgba(17,19,22,.34);padding:20px;display:flex;flex-direction:column;gap:18px',
      heading: d.title || this.ctx.untitled || 'Ny låt',
      // the title ends before «Endre låt», which on a phone is the pencil alone
      // (beside the keys on a small phone lying down there is no room for it: «Ferdig» would go under the keys. The
      // title on the sheet opens «Endre låt» there.)
      headRoom: ph && g.wide && g.seenW < 300 ? 'padding:0;visibility:hidden' : 'padding:0 ' + (editing ? (ph ? '46px' : '138px') : ph ? '8px' : '16px') + ' 0 ' + (ph ? '8px' : '16px'),
      headSize: ph ? 'font-size:17px' : 'font-size:19px',
      topBar: 'position:absolute;display:flex;' + (ph ? 'left:6px;right:' + (g.wide ? g.w - edge : 6) + 'px;top:6px;height:50px;gap:6px' : 'left:10px;right:10px;top:10px;height:62px;gap:10px'),
      topGroup: 'background:var(--card);border-radius:31px;display:flex;align-items:center;box-shadow:0 2px 10px rgba(17,19,22,.12);' + (ph ? 'gap:2px;padding:0 4px' : 'gap:4px;padding:0 8px'),
      topRightGroup: 'background:var(--card);border-radius:31px;display:flex;align-items:center;box-shadow:0 2px 10px rgba(17,19,22,.12);' + (ph ? 'gap:2px;padding:0 4px' : 'gap:6px;padding:0 8px'),
      topIcon: 'width:' + (ph ? 40 : 48) + 'px;height:' + (ph ? 42 : 48) + 'px;background:transparent;display:flex;align-items:center;justify-content:center;padding:0',
      leaveStyle: 'height:' + (ph ? 42 : 48) + 'px;padding:0 ' + (ph ? 8 : 14) + 'px;border-radius:24px;background:transparent' + (ph ? ';font-size:15px' : ''),
      doneStyle: 'height:' + (ph ? 42 : 48) + 'px;padding:0 ' + (ph ? 14 : 22) + 'px;border-radius:24px;background:var(--fill);color:#fff;font-weight:700' + (ph ? ';font-size:15px' : ''),
      editStyle: 'position:absolute;background:var(--key);font-weight:400;' + (ph ? 'right:5px;top:5px;width:40px;height:40px;padding:0;border-radius:20px;font-size:18px' : 'right:9px;top:9px;height:44px;padding:0 16px;border-radius:22px;font-size:16px'),
      editLabel: ph ? '✎' : '✎ Endre låt',
      editName: ph ? 'Endre låt' : '✎ Endre låt',
      sheetTitle: d.title || this.ctx.untitled || 'Ny låt',
      untitled: this.ctx.untitled || 'Ny låt',
      title: d.title,
      setTitle: (e) => this.set({ title: e.target.value }),
      composer: d.composer || '',
      setComposer: (e) => this.set({ composer: e.target.value }),
      noted: d.noted || '',
      setNoted: (e) => this.set({ noted: e.target.value }),
      keyName: this.keyName(),
      keyDown: () => this.stepKey(-1),
      keyUp: () => this.stepKey(1),
      meter: d.meter,
      modes: [['Dur', false], ['Moll', true]].map((x) => ({ label: x[0], style: this.pill(d.minor === x[1]), pick: () => this.set({ minor: x[1] }) })),
      looks: [['Standard', 'std'], ['Jazz', 'jazz']].map((x) => ({ label: x[0], style: this.pill(d.look === x[1]), pick: () => this.set({ look: x[1] }) })),
      lookSample: this.noteName(0) + this.qText('maj7'),
      sampleStyle: 'font-size:22px;white-space:pre;font-family:' + chordFont,
      meters: ['4/4', '3/4', '2/4', '6/8'].map((m) => ({ label: m, style: this.pill(d.meter === m) + ';font-weight:400;font-size:19px', pick: () => this.set({ meter: m }) })),
      create: () => {
        if (d.setup) { this.save(); return; }
        this.set({ screen: 'edit', parts: [this.blankPart()], cur: { p: 0, b: 0, h: 0 }, adv: false, hist: [], toast: '', keys: false });
      },
      cancel: () => {
        if (d.setup) this.set({ screen: 'edit', title: d.setup.title, composer: d.setup.composer, noted: d.setup.noted, key: d.setup.key, minor: d.setup.minor, meter: d.setup.meter, look: d.setup.look, setup: null, keys: false });
        else if (this.ctx.cancel) this.ctx.cancel();
      },
      formTitle: d.setup ? 'Endre låt' : 'Nytt akkordskjema',
      createLabel: d.setup ? 'Lagre' : 'Opprett',
      isSetup: !!d.setup,
      isNew: !d.setup,
      openSetup: () => {
        if (this.d().screen !== 'edit') return;
        this.set({ screen: 'form', setup: { title: d.title, composer: d.composer, noted: d.noted, key: d.key, minor: d.minor, meter: d.meter, look: d.look }, menu: null, toast: '', bass: false, tempoOpen: false });
      },
      openKeys: () => this.set({ keys: true }),
      closeKeys: () => this.set({ keys: false, keysFor: null }),
      forBar: !!d.keysFor,
      listModes: d.keysFor ? [['Dur', false], ['Moll', true]].map((x) => ({ label: x[0], style: this.pill(d.keysFor.minor === x[1]) + ';min-width:0;flex:1;height:38px', pick: () => this.set({ keysFor: Object.assign({}, d.keysFor, { minor: x[1] }) }) })) : [],
      keysOpen: d.keys,
      keysStyle: 'position:absolute;width:' + (ph ? 200 : 180) + 'px;box-sizing:border-box;background:var(--card);border-radius:16px;box-shadow:0 14px 44px rgba(17,19,22,.34);padding:6px;display:flex;flex-direction:column;overflow:auto;' + (ph ? 'left:' + (g.w - 200) / 2 + 'px;top:6px;max-height:' + (g.h - 12) + 'px' : d.keysFor ? 'left:' + (g.sheetX + g.sheetW / 2 - 90) + 'px;top:' + Math.max(12, Math.min(200, g.h - 660)) + 'px;max-height:' + (g.h - 24) + 'px' : 'left:' + (g.formX + 154) + 'px;top:' + Math.max(12, Math.min(338, g.h - 660)) + 'px;max-height:' + (g.h - 24) + 'px'),
      keyRows: [-7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7].map(keyRow),
      sheetStyle: 'position:absolute;left:' + g.sheetX + 'px;top:' + top + 'px;width:' + g.sheetW + 'px;height:' + g.sheetH + 'px;' + (ph ? 'transform:scale(' + k + ');transform-origin:0 0;' : '') + 'overflow:auto;overscroll-behavior:contain;box-sizing:border-box;background:var(--card);padding:0 32px ' + (g.wide ? 40 : Math.round(padH / k) + 90) + 'px;box-shadow:0 2px 12px rgba(17,19,22,.14)',
      lineAim: lineAim,
      seen: g.wide ? g.sheetH : Math.round((g.h - top - padH - 10) / k),
      lines: lines,
      groups: lines.reduce((out, ln) => {
        const last = out[out.length - 1];
        if (last && last.p === ln.p) last.lines.push(ln); else out.push({ p: ln.p, lines: [ln] });
        return out;
      }, []),
      done: () => this.finish(),
      toSongs: () => this.finish('songs'),
      toSets: () => this.finish('sets'),
      pads: pads,
      dur: mods[0],
      endings: mods.slice(1, 4),
      extras: mods.slice(4),
      noChord: () => this.noChord(),
      pause: () => this.pause(),
      again: () => this.again(),
      againInk: editing && d.parts.length && this.canRepeat() ? 'var(--ink)' : 'var(--faint)',
      undoInk: d.hist.length ? 'var(--ink)' : 'var(--faint)',
      picking: d.bass,
      writing: !d.bass && !others,
      undo: () => this.undo(),
      padPart: () => { const t = this.target(); this.openMenu(t.p, t.b, 'part', true); },
      barMenu: () => this.set({ menu: { p: d.cur.p, b: d.cur.b, sub: null, pad: false, keys: true }, toast: '', bass: false }),
      padShift: () => { const t = this.target(); this.openMenu(t.p, t.b, 'key', true); },
      showTempo: !!written || editing,
      openTempo: () => { if (this.d().screen === 'edit') this.set({ tempoOpen: true, menu: null, toast: '' }); },
      closeTempo: () => this.set({ tempoOpen: false, typing: null }),
      tempoOpen: editing && d.tempoOpen,
      tempoText: tempoText,
      tempoShown: tempoText.replace(/^♩\.?/, ''),
      hasNote: !!d.tempo,
      hasDot: !!d.tempo && six,
      tempoStyle: 'position:absolute;left:0;top:56px;height:30px;padding:0 8px 0 0;border-radius:8px;white-space:pre;font-family:Fortegn,Edwin,Georgia,serif;font-size:19px;font-weight:700;background:transparent;color:' + (written ? 'var(--ink)' : 'var(--blue)') + ';cursor:' + (editing ? 'pointer' : 'default'),
      tap: (e) => this.tap(e),
      tapKey: (e) => { if (!e?.detail) this.tap(); },
      bpmValue: d.typing !== null ? d.typing : d.tempo ? String(d.tempo) : '',
      typeBpm: (e) => {
        const text = String(e.target.value).replace(/\D/g, '').slice(0, 3), n = Number(text);
        this.set({ typing: text, tempo: !text ? 0 : n >= 30 && n <= 260 ? n : d.tempo });
      },
      endBpm: () => this.set({ typing: null }),
      slower: () => this.set({ tempo: Math.max(30, (d.tempo || 101) - 1), typing: null }),
      faster: () => this.set({ tempo: Math.min(260, (d.tempo || 99) + 1), typing: null }),
      hasFeel: !six,
      feels: ['Straight', 'Swing', 'Shuffle'].map((f) => ({ label: f, style: this.pill(d.feel === f), pick: () => this.set({ feel: f, tempo: d.tempo || 100 }) })),
      subs: [8, 16].map((n) => ({ label: n + 'ths', style: this.pill(d.sub === n), pick: () => this.set({ sub: n, tempo: d.tempo || 100 }) })),
      marks: marks,
      padFont: keyFont,
      shifts: shifts,
      moveToo: () => this.moveToo(),
      canKeep: !!d.keep,
      showTimes: !!mbar && !isRef && mbar.after === 'rep',
      timesChoices: menu ? timesChoices : [],
      menuRef: isRef,
      unfold: () => this.change((parts) => {
        const at = parts[menu.p], from = this.source(parts, at.ref);
        const bars = this.copy(from.bars);
        bars.forEach((x) => x.c.forEach((c) => { if (c) delete c.carried; }));
        if (at.times > 1) { bars[0].before = 'rep'; bars[bars.length - 1].after = 'rep'; bars[bars.length - 1].times = at.times; }
        parts[menu.p] = { name: at.ref, bars: bars };
        return { cur: { p: menu.p, b: 0 } };
      }, 'Skrevet ut'),
      removeRef: () => this.change((parts) => {
        parts.splice(menu.p, 1);
        return { cur: { p: d.cur.p > menu.p ? d.cur.p - 1 : d.cur.p, b: d.cur.b } };
      }, 'Gjentakelse fjernet'),
      menuOpen: !!menu,
      menuStyle: menuStyle,
      menuTitle: !menu ? '' : menu.order ? (menu.order === 'mark' ? (d.parts[menu.mp] || {}).name || 'Del uten navn' : 'Gi navn') : isRef ? mpart.ref : menu.sub === 'other' ? 'Flere' : menu.sub === 'key' ? 'Ny toneart herfra' : menu.sub === 'meter' ? 'Ny taktart' : menu.sub === 'next' ? 'Neste takt' : menu.sub === 'part' || menu.sub === 'name' || menu.pad ? 'Ny del' : 'Takt',
      menuPart: mpart && !menu.pad && !menu.order ? mpart.name : '',
      // the chord that a typed one takes the place of, said beside the field when the rest is under the keyboard
      typedFor: menu && menu.sub === 'other' && this.chosen() ? this.chordName(this.chosen().c, this.chosen().K) : '',
      menuMain: !!menu && !menu.sub && !menu.ref,
      menuSub: !!menu && (menu.sub === 'part' || menu.sub === 'markmenu' || menu.sub === 'next' || menu.sub === 'key' || menu.sub === 'other'),
      menuTop: menuTop,
      canBack: !!menu && (menu.order ? menu.sub === 'name' || (menu.order === 'mark' && menu.sub === 'part') : !menu.pad && menu.sub !== 'next' && menu.sub !== 'other'),
      choices: choices.map((c) => Object.assign({ style: 'height:48px;border-radius:12px;background:var(--key)' + (c.wide ? ';grid-column:1/-1' : '') }, c)),
      choicesStyle: 'display:grid;gap:6px;grid-template-columns:' + (menu && (menu.sub === 'next' || menu.sub === 'key' || menu.sub === 'markmenu') ? 'minmax(0,1fr)' : menu && menu.sub === 'other' ? 'repeat(5,minmax(0,1fr))' : 'repeat(2,minmax(0,1fr))'),
      closeMenu: () => { if (this._long) { this._long = false; return; } this.set({ menu: null }); },
      back: () => this.set({ menu: Object.assign({}, menu, { sub: menu.sub === 'name' ? 'part' : menu.root || null }) }),
      menuName: !!menu && menu.sub === 'name',
      menuOther: !!menu && menu.sub === 'other',
      hasParens: !!parenKeys.length,
      parenKeys: parenKeys,
      typedChord: d.typedChord || '',
      typeChord: (e) => this.set({ typedChord: e.target.value }),
      chordKey: (e) => { if (e.key === 'Enter') this.useTyped(menu, e.target.value); },
      useChord: () => this.useTyped(menu, this.d().typedChord),
      partName: d.partName,
      typePart: (e) => this.set({ partName: e.target.value }),
      partKey: (e) => { if (e.key === 'Enter') nameIt(); },
      nameIt: nameIt,
      insBefore: () => this.change((parts) => { parts[menu.p].bars.splice(menu.b, 0, this.bar()); return { cur: { p: menu.p, b: menu.b } }; }, 'Takt satt inn'),
      insAfter: () => this.change((parts) => { parts[menu.p].bars.splice(menu.b + 1, 0, this.bar()); return { cur: { p: menu.p, b: menu.b + 1 } }; }, 'Takt satt inn'),
      clearBar: () => this.change((parts) => { const was = parts[menu.p].bars[menu.b], bar = this.bar(); if (was.key) bar.key = was.key; bar._m = was._m; parts[menu.p].bars[menu.b] = bar; return { cur: { p: menu.p, b: menu.b } }; }, 'Takt tømt'),
      deleteBar: () => this.change((parts) => {
        if (parts.length === 1 && parts[0].bars.length === 1) { parts[0].bars[0] = this.bar(); return; }
        const gone = parts[menu.p].bars.splice(menu.b, 1)[0];
        const next = parts[menu.p].bars[menu.b] || (parts.slice(menu.p + 1).find((x) => !x.ref) || { bars: [] }).bars[0];
        if (gone.key && next && !next.key) next.key = gone.key;
        if (!parts[menu.p].bars.length) parts.splice(menu.p, 1);
        for (let q = parts.length - 1; q >= 0; q -= 1) if (parts[q].ref && !this.source(parts, parts[q].ref)) parts.splice(q, 1);
        if (!parts.length) parts.push(this.blankPart());
        return { cur: { p: menu.p, b: menu.b } };
      }, 'Takt slettet'),
      toast: d.toast,
      canUndo: d.canUndo,
      hush: () => this.set({ toast: '', canUndo: false }),
      toastStyle: 'position:absolute;' + (ph ? 'left:6px;' + (g.wide ? 'width:' + (g.seenW - 24) + 'px;bottom:8px' : 'right:6px;bottom:' + (padH + 12) + 'px') + ';justify-content:space-between;line-height:19px' : 'left:' + middle + 'px;transform:translateX(-50%);bottom:' + (g.wide ? '24px' : padH + 22 + 'px') + ';white-space:nowrap') + ';display:flex;align-items:center;gap:12px;background:var(--chip);color:#fff;border-radius:14px;padding:6px 8px 6px 18px;box-shadow:0 6px 24px rgba(17,19,22,.3)'
    };
    ['', 'double', 'rep'].forEach((kind, i) => {
      vals['bf' + i] = mbar && !menu.sub ? barline('before', kind) : () => {};
      vals['af' + i] = mbar && !menu.sub ? barline('after', kind) : () => {};
      vals['bf' + i + 'Style'] = this.line(!!mbar && mbar.before === kind);
      vals['af' + i + 'Style'] = this.line(!!mbar && mbar.after === kind);
    });
    return vals;
  }
}

/* ---------- the chart as a song ---------- */
// a chart with nothing on it is not worth keeping
const isEmpty=s=>!(s.title||'').trim()&&!(s.parts||[]).some(p=>!p.ref&&p.bars.some(b=>b.c.some(Boolean)));
// what a chart says, without where you are in it
const signature=state=>{const t=trim(Object.assign(fresh(),JSON.parse(JSON.stringify(kept(state)))));return JSON.stringify(KEPT.filter(k=>!['cur','adv','two','sign'].includes(k)).map(k=>t[k]??null));};
// without the empty bars and parts at the very end, where writing stopped
function trim(state){
  const a=new Arket(state),parts=a.copy(state.parts);
  for(;;){
    const last=parts[parts.length-1];
    if(!last)break;
    if(last.ref){if(parts.some(x=>!x.ref&&x.name===last.ref))break;parts.pop();continue;}
    const bar=last.bars[last.bars.length-1];
    if(bar&&(!a.touched(bar)||a.onlyKey(bar))){last.bars.pop();continue;} // a new key with nothing after it says nothing
    if(!bar&&(parts.length>1||last.name)){parts.pop();continue;}
    break;
  }
  if(!parts.some(x=>!x.ref))parts.unshift(a.blankPart());
  for(const p of parts)if(!p.ref){if(!p.bars.length)p.bars.push(a.bar());p.bars.forEach(x=>a.noHoles(x));}
  return Object.assign({},state,{parts});
}
// the name of a chord as it goes into the file
function fileName(q,jazz){
  const plain=q.replace(/♭/g,'b').replace(/♯/g,'#');
  if(!jazz)return plain;
  return plain.replace(/^maj/,'^').replace(/\(maj(\d)\)/,'^$1').replace(/^m7b5$/,'0').replace(/^dim/,'o').replace(/^aug$/,'+');
}
/* The chart as the MuseScore writer of the app takes it, and what the chord sheet has to know beside the file:
   the rhythm under the bars, where the key changes, the pauses, and which bars are repeats written out in full
   (they stand as «Gjenta: Vers» on the sheet). Everything is found by the number of the bar in the file. */
function build(state,hb){
  const a=new Arket(state,{hb}),parts=a.d().parts,jazz=state.look==='jazz';
  const list=[],copies=[];
  parts.forEach((part,p)=>{
    if(part.ref){
      const src=parts.findIndex(x=>!x.ref&&x.name===part.ref);
      if(src<0)return;
      const from=list.findIndex(x=>x.p===src&&!x.copy),start=list.length,n=parts[src].bars.length;
      parts[src].bars.forEach((x,b)=>{
        const bar=Object.assign({},a.shown(parts,src,b));
        delete bar.ending;bar.ending=parts[src].bars[b].ending;
        if(part.times>1&&b===0)bar.before='rep';
        if(part.times>1&&b===n-1){bar.after='rep';bar.times=part.times;}
        list.push({bar,p:src,b,copy:true,K:a.keyAt(parts,src,b),mark:b?'':part.ref});
      });
      if(n)copies.push({start,end:list.length-1,src:from,name:part.ref,times:part.times});
      return;
    }
    part.bars.forEach((x,b)=>list.push({bar:a.shown(parts,p,b),p,b,K:a.keyAt(parts,p,b),mark:b?'':part.name}));
  });
  const tpc=(i,K,s)=>a.lineOf(i,K,s)+14;
  const shape={rhythm:{},keys:{},silent:[],pauses:{},copies};
  let carried=false,key=null,written=0;
  const six=compound(list.length?a.sigName(list[0].bar):state.meter);
  const felt=!six&&state.feel!=='Straight'?state.feel+' '+state.sub+'ths':'';
  const bars=list.map((it,i)=>{
    const{bar,K}=it,sig=a.sigOf(bar),N=a.slotsIn(bar),at=a.places(bar),prev=list[i-1],next=list[i+1];
    const chords=[];
    bar.c.forEach((c,h)=>{
      if(!c)return;
      const pos=at[h]*240;
      if(c.rest){(shape.pauses[i]??=[]).push(pos);if(!pos)shape.silent.push(i);return;}
      chords.push({at:pos,parts:c.nc?{r:null,n:'N.C.',b:null}
        :{r:tpc(c.i,K,c.s),n:fileName(c.q,jazz),b:c.bass===null?null:tpc(c.bass,K,c.bs)},
        ...(!c.nc&&c.open?{open:true}:{}),...(!c.nc&&c.close?{close:true}:{})});
    });
    const received=carried&&bar.c.some(Boolean);
    carried=!!bar.tie&&bar.c.length>1;
    let rhythm=null;
    if(received||a.needsRhythm(bar)||(bar.c.length===1&&bar.c[0]&&bar.c[0].rest))
      rhythm=a.rhythm(bar).map(n=>({at:n.at*240,d:n.len*240,type:n.type,dots:n.dot?1:0,rest:!!n.rest,hidden:false,tie:!!n.tie,tuplet:0}));
    if(rhythm)shape.rhythm[i]=rhythm;
    if(bar.key&&!it.copy&&prev){
      const before=a.keyAt(parts,it.p,it.b,true);
      if(a.pc(before.key)!==a.pc(K.key)||before.minor!==K.minor)shape.keys[i]=K.minor;
    }
    const texts=[];
    if(bar.stop)texts.push({kind:'text',words:'Stopp',raw:'<b>Stopp</b>'});
    if(!i&&(state.tempo||felt)){
      const raw=[state.tempo?'<sym>metNoteQuarterUp</sym>'+(six?'<sym>metAugmentationDot</sym>':'')+' = '+state.tempo:'',felt].filter(Boolean).join('   ');
      texts.push(state.tempo?{kind:'tempo',words:raw,raw,bpm:state.tempo*(six?1.5:1)}:{kind:'text',words:raw,raw});
    }
    let volta=null;
    if(bar.ending&&!(prev&&prev.bar.ending===bar.ending)){
      let span=1;while(list[i+span]&&list[i+span].bar.ending===bar.ending)span++;
      volta={words:bar.ending+'.',span,endings:bar.ending};
    }
    // lines of four bars, counted from where the part starts
    if(it.mark||(list[i-1]&&list[i-1].copy!==it.copy))written=0;
    written++;
    const brk=!!next&&(written%4===0||!!next.mark||next.copy!==it.copy);
    const fermatas=bar.c.map((c,h)=>(c&&c.fermata?at[h]*240:null)).filter(x=>x!==null);
    const out={...(fermatas.length?{fermatas}:{}),sig:{n:sig[0],d:sig[1]},len:N*240,key:K.key,rs:bar.before==='rep',re:bar.after==='rep'?bar.times:0,
      dbl:bar.after==='double'||!!(next&&(next.bar.before==='double'||(next.bar.key&&!next.copy))),fin:i===list.length-1&&bar.after!=='rep',
      brk,texts,volta,labels:it.mark?[it.mark]:[],chords,rhythm:null};
    key=K.key;
    return out;
  });
  // the slashes of the file: the written rhythm, with ties that are whole in MuseScore as well
  const whole=(f,d)=>{let x=Math.abs(f),y=d;while(y)[x,y]=[y,x%y];return f/(x||1)+'/'+d/(x||1);};
  const place=(measures,ticks)=>(measures?'<measures>'+measures+'</measures>':'')+(ticks?'<fractions>'+whole(ticks,1920)+'</fractions>':'');
  Object.entries(shape.rhythm).forEach(([i,notes])=>{bars[i].rhythm=notes.map(n=>({at:n.at,type:n.type,dots:n.dots,rest:n.rest,tie:false}));});
  Object.entries(shape.rhythm).forEach(([i,notes])=>{
    i=Number(i);
    notes.forEach((n,k)=>{
      if(!n.tie)return;
      const inside=k+1<notes.length,to=inside?i:i+1,target=bars[to]?.rhythm?.[inside?k+1:0];
      if(!target||target.rest)return;
      const step=inside?n.d:-n.at;
      bars[i].rhythm[k].to=place(to-i,step);
      target.from=place(i-to,-step);
    });
  });
  const data={title:(state.title||'').trim()||'Ny låt',subtitle:'',composer:(state.composer||'').trim(),noted:state.noted===undefined?undefined:state.noted.trim(),extras:[],german:hb!=='B',fill:true,bars};
  return{data,shape};
}
// the key a chart is written in, moved between what sounds and what an instrument reads
const shiftKey=(f,by)=>{let k=f+by;while(k>7)k-=12;while(k<-7)k+=12;return k;};

/* ---------- the screen, drawn from MAL ---------- */
const HOLE=/\{\{\s*([\w.]+)\s*\}\}/g,WHOLE=/^\{\{\s*([\w.]+)\s*\}\}$/;
const EVENTS={onclick:'click',onpointerdown:'pointerdown',onpointerup:'pointerup',onpointerleave:'pointerleave',onpointercancel:'pointercancel',
  oncontextmenu:'contextmenu',onchange:'input',onblur:'blur',onkeydown:'keydown'};
let tree=null,ids=0;
function compile(node){
  if(node.nodeType===3){const t=node.nodeValue;return!t.trim()&&t.includes('\n')?null:{id:++ids,text:t};}
  if(node.nodeType!==1)return null;
  const tag=node.localName,out={id:++ids,tag,ns:node.namespaceURI,attrs:[],events:[],kids:[]};
  if(tag==='sc-if')out.test=node.getAttribute('value').match(WHOLE)[1];
  else if(tag==='sc-for'){out.list=node.getAttribute('list').match(WHOLE)[1];out.as=node.getAttribute('as');}
  else for(const a of node.attributes){
    if(EVENTS[a.name])out.events.push([EVENTS[a.name],a.value.match(WHOLE)[1]]);else out.attrs.push([a.name,a.value]);
  }
  for(const c of node.childNodes){const k=compile(c);if(k)out.kids.push(k);}
  return out;
}
const find=(scope,path)=>path.split('.').reduce((o,k)=>o==null?o:o[k],scope);
const fill=(s,scope)=>s.replace(HOLE,(all,path)=>{const v=find(scope,path);return v==null||v===false?'':v;});
function expand(list,scope,key,out){
  for(const n of list){
    if(n.text!==undefined)out.push({key:n.id+key,text:fill(n.text,scope)});
    else if(n.test){if(find(scope,n.test))expand(n.kids,scope,key,out);}
    else if(n.list)(find(scope,n.list)||[]).forEach((item,i)=>{const inner=Object.create(scope);inner[n.as]=item;expand(n.kids,inner,key+'.'+i,out);});
    else out.push({key:n.id+key,n,scope,loop:key});
  }
  return out;
}
// what is on the screen is changed, not made anew: the field being typed in and the place scrolled to stay
function draw(el,list,scope,key){
  const want=expand(list,scope,key,[]),keep=new Set(want.map(w=>w.key));
  for(const c of[...el.childNodes])if(!keep.has(c.k))c.remove();
  const have=new Map([...el.childNodes].map(c=>[c.k,c]));
  let at=el.firstChild;
  for(const w of want){
    let node=have.get(w.key);
    if(!node){node=w.n?make(w.n):document.createTextNode('');node.k=w.key;}
    if(node===at)at=at.nextSibling;else el.insertBefore(node,at);
    if(!w.n){if(node.nodeValue!==w.text)node.nodeValue=w.text;continue;}
    for(const[name,value]of w.n.attrs){
      const v=fill(value,w.scope);
      if(name==='value'&&w.n.tag==='input'){if(node.value!==v)node.value=v;}
      else if(node.getAttribute(name)!==v)node.setAttribute(name,v);
    }
    for(const[type,path]of w.n.events)node.on_[type]=find(w.scope,path);
    draw(node,w.n.kids,w.scope,w.loop);
  }
}
function make(n){
  const el=document.createElementNS(n.ns,n.tag);el.on_={};
  for(const[type]of n.events)el.addEventListener(type,e=>{const f=el.on_[type];if(typeof f==='function')f(e);});
  return el;
}

/* ---------- dragging ---------- */
// Bars and whole parts («Flytt») and the chords between the beats. A mouse drags at once.
// A finger drags a bar when it has rested on it a moment, or goes sideways: going up or down, it scrolls the sheet.
function dragging(box){
  let drag=null,spoilt=null,until=0;
  // the click a browser may make of a drag, on what was dragged, is not a tap
  const spoil=el=>{spoilt=el;until=Date.now()+350;};
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  const all=sel=>[...box.querySelectorAll(sel)];
  const make=css=>{const e=document.createElement('div');e.style.cssText='position:absolute;pointer-events:none;'+css;box.append(e);return e;};
  const barAt=(x,y)=>{
    let best=null,least=Infinity;
    for(const el of all('[data-drag^="bar:"]')){
      const r=el.getBoundingClientRect(),dy=Math.max(r.top-y,0,y-r.bottom),dx=Math.max(r.left-x,0,x-r.right),far=dy*1000+dx;
      if(far<least){least=far;best=el;}
    }
    return best;
  };
  const numberOf=el=>Number(el.getAttribute('data-drag').split(':')[1]);
  function begin(){
    const{kind,n,el}=drag,a=now.arket;
    drag.live=true;clearTimeout(drag.hold);drag.hold=null;
    if(kind==='part'){
      // the parts draw together into blocks, and the one that is held is lifted
      const rad=drag.rad=el.closest('[data-part]'),list=rad.parentElement,blocks=[...list.children];
      const was=new Map(blocks.map(b=>[b,b.getBoundingClientRect().top])),held=drag.y0-rad.getBoundingClientRect().top;
      for(const b of blocks)b.style.cssText='display:flow-root;background:var(--shade4);border-radius:14px;margin:0 -12px 10px;padding:0 12px 10px';
      rad.style.cssText+=';position:relative;z-index:2;background:var(--card);box-shadow:inset 0 0 0 2px var(--blue),0 10px 26px rgba(17,19,22,.28)';
      const r=rad.getBoundingClientRect();
      drag.scale=r.height/rad.offsetHeight||1;drag.grab=Math.min(held,r.height-20*drag.scale);
      drag.gap=document.createElement('div');
      drag.gap.style.cssText='position:absolute;left:-12px;right:-12px;box-sizing:border-box;border:2px dashed var(--blue);border-radius:14px;background:var(--pale2);pointer-events:none';
      list.parentElement.style.position='relative';list.parentElement.insertBefore(drag.gap,list);
      list.style.zIndex='1';
      if(!still.matches)for(const b of blocks)if(b!==rad)b.animate([{transform:'translateY('+(was.get(b)-b.getBoundingClientRect().top)/drag.scale+'px)'},{transform:'none'}],{duration:180,easing:'ease-out'});
      drag.frame=requestAnimationFrame(creep);
      return;
    }
    let words;
    if(kind==='bar'){
      const picked=a.d().picked;
      drag.from=picked&&n>=picked[0]&&n<=picked[1]?picked.slice():[n,n];
      words=a.barNames(...drag.from);
      drag.dim=all('[data-drag^="bar:"]').filter(x=>numberOf(x)>=drag.from[0]&&numberOf(x)<=drag.from[1]);
      drag.dim.forEach(x=>{x.style.opacity='.35';});
    }else words=kind==='beat'?el.lastElementChild.textContent:el.textContent;
    drag.chip=make('z-index:6;background:var(--card);border:2px solid var(--blue);border-radius:12px;padding:8px 14px;box-shadow:0 8px 22px rgba(17,19,22,.3);font-family:Trekant,Fortegn,Edwin,Georgia,serif;font-size:21px;white-space:pre;color:var(--ink)');
    drag.chip.textContent=words;
    if(kind!=='beat'){drag.line=make('z-index:5;width:4px;background:var(--fill);border-radius:2px');drag.frame=requestAnimationFrame(creep);}
  }
  // near the top or the foot of the sheet it scrolls along
  function creep(){
    if(!drag?.live||!now)return;
    const sheet=box.querySelector('[data-sheet]');
    if(sheet&&drag.moved){
      const r=sheet.getBoundingClientRect(),over=r.top+70-drag.y,under=drag.y-(r.bottom-150);
      const by=over>0?-Math.min(14,over/5):under>0?Math.min(14,under/5):0;
      if(by){const was=sheet.scrollTop;sheet.scrollTop+=by;if(sheet.scrollTop!==was)follow();}
    }
    drag.frame=requestAnimationFrame(creep);
  }
  function follow(){
    const{kind,x,y}=drag;
    if(drag.chip){const w=drag.chip.offsetWidth;drag.chip.style.left=Math.max(4,Math.min(x-w/2,innerWidth-w-4))+'px';drag.chip.style.top=Math.max(4,y-66)+'px';}
    if(kind==='bar'){
      const el=barAt(x,y);if(!el)return;
      const r=el.getBoundingClientRect(),behind=x>r.left+r.width/2;
      drag.to=numberOf(el);drag.behind=behind;
      Object.assign(drag.line.style,{left:(behind?r.right:r.left)-2+'px',top:r.top+'px',height:r.height+'px'});
    }else if(kind==='beat'){
      // the cell under the finger, in either line (16ths have two); far from them all is nowhere
      let best=null,least=70*70;
      for(const el of all('[data-beat]')){
        const r=el.getBoundingClientRect(),dx=Math.max(r.left-x,0,x-r.right),dy=Math.max(r.top-y,0,y-r.bottom),far=dx*dx+dy*dy;
        if(far<least){least=far;best=el;}
      }
      if(drag.over!==best){if(drag.over)drag.over.style.outline='';drag.over=best;if(best)best.style.outline='3px solid var(--blue)';}
    }else if(kind==='part'){
      const{rad,scale,grab}=drag,list=rad.parentElement;
      // where a part stands, not where it is seen while it is still on its way there: else two rows keep changing places
      const middle=r=>{const b=r.getBoundingClientRect(),t=getComputedStyle(r).transform;return b.top-(t==='none'?0:new DOMMatrix(t).m42*scale)+b.height/2;};
      rad.style.transform='';
      const top=y-grab,height=rad.getBoundingClientRect().height;
      // the held row stays where it is in the page: the others step past it
      let other;
      while((other=rad.previousElementSibling)&&top<middle(other))step(other,()=>list.insertBefore(other,rad.nextSibling));
      while((other=rad.nextElementSibling)&&top+height>middle(other))step(other,()=>list.insertBefore(other,rad));
      Object.assign(drag.gap.style,{top:list.offsetTop+rad.offsetTop+'px',height:rad.offsetHeight+'px'});
      rad.style.transform='translateY('+(top-rad.getBoundingClientRect().top)/scale+'px) rotate(-.4deg)';
    }
  }
  // a part that makes way is seen to do it
  function step(row,move){
    const was=row.getBoundingClientRect().top;
    move();
    if(!still.matches)row.animate([{transform:'translateY('+(was-row.getBoundingClientRect().top)/drag.scale+'px)'},{transform:'none'}],{duration:160,easing:'ease-out'});
  }
  function end(drop){
    const d=drag;if(!d)return;
    drag=null;clearTimeout(d.hold);cancelAnimationFrame(d.frame);
    removeEventListener('pointermove',move);removeEventListener('pointerup',up);removeEventListener('pointercancel',cancel);
    d.chip?.remove();d.line?.remove();d.gap?.remove();d.dim?.forEach(x=>{x.style.opacity='';});
    if(d.over)d.over.style.outline='';
    const order=d.rad?[...d.rad.parentElement.children].map(r=>Number(r.getAttribute('data-part'))):null;
    if(!d.live||!now)return;
    // the sheet is drawn again, so that the blocks open up (and go back where they were, if the drag was given up)
    const a=now.arket;
    if(order)a.set({});
    if(!d.moved)return;
    spoil(d.el);
    if(!drop)return;
    if(d.kind==='bar'&&d.to!==undefined)a.moveBars(d.from[0],d.from[1],d.to,d.behind);
    else if(d.kind==='beat'&&d.over)a.dragChord(d.n,Number(d.over.getAttribute('data-beat')));
    else if(order)a.orderParts(order);
  }
  function move(e){
    if(!drag||e.pointerId!==drag.id)return;
    drag.x=e.clientX;drag.y=e.clientY;
    const dx=drag.x-drag.x0,dy=drag.y-drag.y0;
    if(!drag.moved&&Math.hypot(dx,dy)<8)return;
    // a finger that moves before it has come up is scrolling (a pencil only when it moves along the page)
    if(drag.hold&&(drag.touch||Math.abs(dy)>Math.abs(dx))){end(false);return;}
    drag.moved=true;
    if(!drag.live)begin();
    follow();
  }
  const up=e=>{if(drag&&e.pointerId===drag.id)end(true);};
  const cancel=e=>{if(drag&&e.pointerId===drag.id)end(false);};
  box.addEventListener('pointerdown',e=>{
    if(drag||e.button>0||!now)return;
    const el=e.target.closest?.('[data-drag]'),what=el?.getAttribute('data-drag');
    if(!what)return;
    const[kind,n]=what.split(':');
    const touch=e.pointerType==='touch';
    drag={id:e.pointerId,el,kind,n:Number(n),x0:e.clientX,y0:e.clientY,x:e.clientX,y:e.clientY,touch,live:false,moved:false,hold:null};
    // (the beats are among the keys, where nothing scrolls: they are dragged at once)
    if(kind==='bar'&&e.pointerType!=='mouse')drag.hold=setTimeout(()=>{if(drag?.el===el){begin();follow();}},200);
    addEventListener('pointermove',move);addEventListener('pointerup',up);addEventListener('pointercancel',cancel);
  });
  // while something is held, the page does not scroll under the finger
  box.addEventListener('touchmove',e=>{if(drag?.live&&e.cancelable)e.preventDefault();},{passive:false});
  box.addEventListener('click',e=>{if(spoilt&&Date.now()<until&&spoilt.contains(e.target)){e.stopPropagation();e.preventDefault();spoilt=null;}},true);
  return()=>end(false);
}

/* ---------- open and close ---------- */
let now=null; // {box, root, arket, opts, geo, scale, sig}
// an empty chart, at the form
const fresh=()=>({screen:'form',title:'',composer:'',key:0,minor:false,meter:'4/4',parts:[],cur:{p:0,b:0,h:0},adv:false,slot:null,kpos:null,kroll:false,typing:null,six:false,two:false,half:false,sign:0,hist:[],menu:null,bass:false,toast:'',
  canUndo:false,tempo:0,feel:'Straight',sub:8,tempoOpen:false,typing:null,top:4,unit:4,one:false,meterNow:'4/4',keys:false,keysFor:null,setup:null,look:'std',keep:null,partName:'',
  order:false,picked:null,asking:false});
// what of the state is the chart itself, and worth keeping
const KEPT=['title','composer','noted','key','minor','meter','look','tempo','feel','sub','parts','cur','adv','two','sign'];
const kept=state=>JSON.parse(JSON.stringify(Object.fromEntries(KEPT.map(k=>[k,state[k]])),unstamped));
// a chart that was kept, ready to go on with: the cursor on the last bar written
function resume(saved){
  const state=Object.assign(fresh(),JSON.parse(JSON.stringify(saved)),{screen:'edit'});
  modern(state.parts,state.meter);
  if(!state.parts.length)state.parts=[{name:'',bars:[new Arket(state).bar()]}];
  // «Ferdig» takes the empty bars at the end away, and the cursor may have stood on one of them
  const on=saved.cur&&state.parts[saved.cur.p];
  if(!on||on.ref||!on.bars[saved.cur.b]){
    state.cur={p:0,b:0,h:0};
    state.parts.forEach((part,p)=>{if(!part.ref)part.bars.forEach((bar,b)=>{if(bar.c.some(Boolean)||bar.hold)state.cur={p,b,h:0};});});
    state.adv=state.parts.some(part=>!part.ref&&part.bars.some(bar=>bar.c.some(Boolean)));
  }
  return state;
}
function fit(){
  const{scale,geo}=screen(window.innerWidth,window.innerHeight,window.matchMedia?.('(hover:hover) and (pointer:fine)').matches);
  now.scale=scale;now.geo=geo;
  now.root.style.cssText='position:absolute;left:0;top:0'+(geo.phone?'':`;transform-origin:0 0;transform:scale(${scale})`);
}
function paint(){
  const{root,arket,geo}=now,asked=root.querySelector('input[maxlength="20"]');
  const vals=arket.renderVals();
  draw(root,tree,vals,'');
  const sheet=root.querySelector('[data-sheet]'),work=sheet&&sheet.querySelector('[data-work="1"]'),menu=root.querySelector('[data-menu]');
  // the sheet follows the bar being written, and is otherwise left where you have scrolled it
  if(work){
    // (the keys grow by a row in a bar with several chords: then less of the sheet is seen)
    const d=arket.d(),sig=JSON.stringify([d.cur,d.adv,d.parts.length,d.parts[d.cur.p]?.bars.length,geo.h,vals.seen]);
    if(sig!==now.sig){
      now.sig=sig;
      const y=(work.getBoundingClientRect().top-sheet.getBoundingClientRect().top)/(now.scale*(geo.k||1))+sheet.scrollTop,seen=vals.seen;
      if(y+70>sheet.scrollTop+seen)sheet.scrollTop=y-seen+130;else if(y-70<sheet.scrollTop)sheet.scrollTop=Math.max(0,y-120);
    }
  }
  // a menu opens by its bar, and never past the foot of the screen
  if(menu&&Number(menu.dataset.menu))menu.style.top=Math.max(10,Math.min(Number(menu.dataset.menu),geo.h-menu.offsetHeight-10))+'px';
  const name=root.querySelector('input[maxlength="20"]');
  if(name&&!asked)name.focus();
}
function keys(e){
  if(!now||e.target.closest?.('input'))return;
  const d=now.arket.d();
  if(e.key==='Escape'){
    e.preventDefault();
    if(d.menu||d.keys||d.tempoOpen||d.asking)now.arket.set({menu:null,keys:false,keysFor:null,tempoOpen:false,asking:false});
    else if(d.picked)now.arket.set({picked:null});
    else if(d.order)now.arket.set({order:false});
  }
  else if((e.metaKey||e.ctrlKey)&&e.key==='z'){e.preventDefault();now.arket.undo();}
}
// chords typed on the sheet, while nothing lies over it
function typing(e){
  if(!now||e.target.closest?.('input'))return;
  const d=now.arket.d();
  if(d.screen!=='edit'||d.menu||d.keys||d.tempoOpen||d.asking||d.order||d.picked||!d.parts.length)return;
  if(keyed(e,now.arket.typist()))e.stopImmediatePropagation();
}
function resized(){if(now){fit();paint();}}
/* opts: state, hb, onDraft(chart), onFinish(chart, go), onCancel() */
function open(opts){
  close();
  if(!tree){
    const t=document.createElement('template');t.innerHTML=MAL;
    tree=[...t.content.childNodes].map(compile).filter(Boolean);
    const style=document.createElement('style');style.textContent=CSS;document.head.append(style);
  }
  const box=document.createElement('div'),root=document.createElement('div');
  box.id='chart-editor';box.append(root);document.body.append(box);
  document.documentElement.classList.add('charting');
  now={box,root,opts,sig:''};
  now.drop=dragging(box);
  // Holding a bar opens its menu, and the click that may follow the hold is not to close it. An iPad gives none:
  // whatever is touched next is a tap of its own.
  box.addEventListener('pointerdown',()=>{if(now){now.arket._long=false;now.arket.typedDone();}},true);
  const ctx={sound:opts.sound,soundOn:opts.soundOn,setSound:opts.setSound,hb:opts.hb,base:opts.base,untitled:opts.untitled,geo:()=>now.geo,scroll:()=>root.querySelector('[data-sheet]')?.scrollTop??0,
    update:()=>{if(!now)return;paint();const d=now.arket.d();if(d.screen==='edit'||d.setup)opts.onDraft?.(kept(d));},
    cancel:()=>opts.onCancel?.(),
    finish:go=>{const d=now.arket.d();opts.onFinish?.(kept(d),go);}};
  now.arket=new Arket(Object.assign(fresh(),opts.state),ctx);
  addEventListener('resize',resized);addEventListener('keydown',typing);addEventListener('keydown',keys);
  fit();paint();
  document.fonts?.ready.then(()=>{if(now&&now.box===box)paint();});
}
function close(){
  if(!now)return;
  now.arket.stopPress();now.drop();
  removeEventListener('resize',resized);removeEventListener('keydown',typing);removeEventListener('keydown',keys);
  now.box.remove();now=null;
  document.documentElement.classList.remove('charting');
}
// a message on the chart itself, while it is open
const tell=text=>now&&now.arket.set({toast:text,canUndo:false,keep:null});

const Skjema={Arket,keyed,peel,measures,screen,isChord,fresh,kept,resume,isEmpty,trim,build,shiftKey,signature,open,close,tell,isOpen:()=>!!now,state:()=>now&&now.arket.d(),MAL};
if(typeof module!=='undefined')module.exports=Skjema;else window.Skjema=Skjema;
})();
