/* ===== UKŁAD OKIEN: przenoszenie, zmiana rozmiaru, zamykanie, ponowne otwieranie =====
   Siatka 12 kolumn × wiersze po U px. Panele układają się bez nakładania: kolizje rozsuwają sąsiadów,
   a puste miejsca są dociągane w górę. Układ zapamiętywany w localStorage ('sgfx-layout-v1'); własne układy z nazwą w 'sgfx-layouts-v1'.
   Poniżej MINW px szerokości (telefon/tablet) działa zwykła siatka CSS, a zamykanie i otwieranie nadal działa. */
const Layout=(()=>{
  const COLS=12, U0=20, GAP=10, MINW=900, KEY='sgfx-layout-v1', FKEY='sgfx-fit-v1';
  let U=U0, fit=false; // fit: wysokość wiersza dobierana tak, by wszystkie panele mieściły się w oknie bez przewijania
  const DEF={
    quotes:{x:0,y:0,w:3,h:17}, chart:{x:3,y:0,w:6,h:17}, wallet:{x:9,y:0,w:3,h:17},
    trace:{x:0,y:17,w:4,h:17}, feed:{x:4,y:17,w:5,h:17}, latency:{x:9,y:17,w:3,h:17},
    tape:{x:0,y:34,w:6,h:21}, cone:{x:6,y:34,w:3,h:21}, verdicts:{x:9,y:34,w:3,h:21},
    network:{x:0,y:55,w:12,h:30},
    model:{x:0,y:85,w:6,h:19}, sessions:{x:6,y:85,w:3,h:19}, calendar:{x:9,y:85,w:3,h:19},
    journal:{x:0,y:104,w:8,h:22}, backtest:{x:8,y:104,w:4,h:22}
  };
  // układ „Jeden ekran”: 4 pasy po 10 wierszy — mieści się na ekranie laptopa po dopasowaniu wysokości
  const COMPACT={
    quotes:{x:0,y:0,w:3,h:10}, chart:{x:3,y:0,w:6,h:10}, wallet:{x:9,y:0,w:3,h:10},
    trace:{x:0,y:10,w:3,h:10}, feed:{x:3,y:10,w:3,h:10}, tape:{x:6,y:10,w:3,h:10}, cone:{x:9,y:10,w:3,h:10},
    network:{x:0,y:20,w:4,h:10}, verdicts:{x:4,y:20,w:2,h:10}, model:{x:6,y:20,w:3,h:10}, latency:{x:9,y:20,w:3,h:10},
    sessions:{x:0,y:30,w:2,h:10}, calendar:{x:2,y:30,w:2,h:10}, journal:{x:4,y:30,w:5,h:10}, backtest:{x:9,y:30,w:3,h:10}
  };
  const UMIN=14; // poniżej tej wysokości wiersza panele są nieczytelne
  const MIN={w:2,h:7};
  let L={}, hidden=new Set(), main, secs={}, titles={}, active=false, ph, drag=null;
  const clone=o=>JSON.parse(JSON.stringify(o));
  const load=()=>{try{const s=JSON.parse(localStorage.getItem(KEY)||'null'); if(s&&s.items){L=s.items;hidden=new Set(s.hidden||[])}}catch(e){}
    const had=Object.keys(L).length; // nowy panel w zapamiętanym układzie trafia na dół, nie przesuwa reszty
    for(const k in DEF)if(!L[k])L[k]=had?{...clone(DEF[k]),y:9999}:clone(DEF[k]); for(const k in L)if(!DEF[k])delete L[k]};
  const save=()=>{try{localStorage.setItem(KEY,JSON.stringify({items:L,hidden:[...hidden]}))}catch(e){}};
  const hit=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
  // ułóż: element przypięty (przeciągany) zostaje na miejscu, reszta grawituje w górę bez kolizji
  function resolve(items,pin){
    const placed=[], out={};
    if(pin){out[pin]=items[pin];placed.push(items[pin])}
    const order=Object.keys(items).filter(k=>k!==pin&&!hidden.has(k)).sort((a,b)=>items[a].y-items[b].y||items[a].x-items[b].x);
    for(const k of order){const it={...items[k]}; it.x=Math.max(0,Math.min(COLS-it.w,it.x)); it.y=0;
      while(placed.some(p=>hit(p,it)))it.y++;
      out[k]=it;placed.push(it)}
    for(const k in items)if(!out[k])out[k]=items[k];
    return out;
  }
  const colW=()=>(main.clientWidth-GAP)/COLS;
  function px(it){const cw=colW();return{left:GAP+it.x*cw,top:GAP+it.y*U,width:it.w*cw-GAP,height:it.h*U-GAP}}
  function calcU(items){
    if(!fit||!active){U=U0;return}
    let rows=0; for(const k in items)if(!hidden.has(k))rows=Math.max(rows,items[k].y+items[k].h);
    const ft=document.querySelector('.foot'), avail=innerHeight-(main.getBoundingClientRect().top+scrollY)-(ft?ft.offsetHeight:0)-2*GAP-2;
    U=rows?Math.max(UMIN,avail/rows):U0;
  }
  const rowsOf=items=>{let r=0;for(const k in items)if(!hidden.has(k))r=Math.max(r,items[k].y+items[k].h);return r};
  const availH=()=>{const ft=document.querySelector('.foot');return innerHeight-(main.getBoundingClientRect().top+scrollY)-(ft?ft.offsetHeight:0)-2*GAP-2};
  function paint(items,skip){
    if(!drag)calcU(items);
    let bottom=0;
    for(const k in secs){const s=secs[k];
      s.hidden=hidden.has(k); if(s.hidden)continue;
      const it=items[k]; bottom=Math.max(bottom,it.y+it.h);
      if(!active||k===skip)continue;
      const p=px(it); Object.assign(s.style,{left:p.left+'px',top:p.top+'px',width:p.width+'px',height:p.height+'px'});
    }
    if(active)main.style.height=(GAP+bottom*U+(fit?0:GAP))+'px';
    document.documentElement.classList.toggle('fit',fit&&active&&GAP+bottom*U<=availH()+GAP+4);
  }
  function setActive(){
    const on=innerWidth>=MINW; if(on===active&&on){paint(L);return}
    active=on; main.classList.toggle('free',on);
    if(!on){main.style.height='';for(const k in secs)Object.assign(secs[k].style,{left:'',top:'',width:'',height:''})}
    paint(L); menu();
  }
  // przeciąganie / zmiana rozmiaru
  function start(e,k,mode){
    if(!active||e.button>0)return;
    e.preventDefault(); const s=secs[k]; try{s.setPointerCapture(e.pointerId)}catch(_){}
    drag={k,mode,sx:e.clientX,sy:e.clientY,orig:{...L[k]},box:px(L[k]),cur:{...L[k]},items:L};
    s.classList.add(mode==='move'?'dragging':'resizing'); ph.hidden=false; movePh(L[k]);
  }
  function movePh(it){const p=px(it);Object.assign(ph.style,{left:p.left+'px',top:p.top+'px',width:p.width+'px',height:p.height+'px'})}
  function move(e){
    if(!drag)return; const {k,mode,sx,sy,orig,box}=drag, s=secs[k], dx=e.clientX-sx, dy=e.clientY-sy, cw=colW();
    let it={...orig};
    if(mode==='move'){s.style.left=box.left+dx+'px';s.style.top=Math.max(0,box.top+dy)+'px';
      it.x=Math.max(0,Math.min(COLS-orig.w,Math.round(orig.x+dx/cw))); it.y=Math.max(0,Math.round(orig.y+dy/U));}
    else{s.style.width=Math.max(MIN.w*cw-GAP,box.width+dx)+'px';s.style.height=Math.max(MIN.h*U-GAP,box.height+dy)+'px';
      it.w=Math.max(MIN.w,Math.min(COLS-orig.x,Math.round(orig.w+dx/cw))); it.h=Math.max(MIN.h,Math.round(orig.h+dy/U));}
    if(it.x!==drag.cur.x||it.y!==drag.cur.y||it.w!==drag.cur.w||it.h!==drag.cur.h){
      drag.cur=it; const items={...L,[k]:it}; drag.items=resolve(items,k); paint(drag.items,k); movePh(it);
    }
  }
  function end(){
    if(!drag)return; const {k}=drag, s=secs[k];
    L=resolve(drag.items,null); s.classList.remove('dragging','resizing'); ph.hidden=true; drag=null;
    paint(L); save();
  }
  function close(k){hidden.add(k); L=resolve(L,null); paint(L); save(); menu()}
  function open(k){if(!hidden.has(k))return; hidden.delete(k); L[k]={...DEF[k],x:DEF[k].x,y:9999}; L=resolve(L,null); paint(L); save(); menu();
    requestAnimationFrame(()=>secs[k].scrollIntoView({behavior:'smooth',block:'nearest'}))}
  function setFit(on){fit=!!on; try{localStorage.setItem(FKEY,fit?'1':'0')}catch(e){}
    // za wysoki układ po ściśnięciu byłby nieczytelny → przełącz na „Jeden ekran”, bieżący zachowaj jako „Poprzedni układ”
    if(fit&&active&&availH()/rowsOf(L)<UMIN){saveAs('Poprzedni układ'); L=clone(COMPACT); for(const k of hidden)delete L[k]; for(const k in DEF)if(!L[k])L[k]=clone(COMPACT[k]); L=resolve(L,null); save()}
    if(fit)scrollTo(0,0); paint(L); menu(); notify()}
  function compact(){L=clone(COMPACT); hidden.clear(); L=resolve(L,null); paint(L); save(); menu(); notify()}
  // „Uporządkuj”: zapełnij puste miejsca po zamkniętych panelach — przesuń w lewo i w górę, potem rozciągnij panele na wolne pola
  function tidy(){
    const vis=Object.keys(L).filter(k=>!hidden.has(k)); if(!vis.length)return;
    const it={}; for(const k of vis)it[k]={...L[k]};
    const free=(k,c)=>c.x>=0&&c.y>=0&&c.x+c.w<=COLS&&vis.every(o=>o===k||!hit(it[o],c));
    const byYX=()=>[...vis].sort((a,b)=>it[a].y-it[b].y||it[a].x-it[b].x);
    // 1) grawitacja w lewo i w górę aż do stabilizacji
    for(let moved=true,n=0;moved&&n<200;n++){moved=false;
      for(const k of byYX()){const c=it[k];
        while(free(k,{...c,y:c.y-1})){c.y--;moved=true}
        while(free(k,{...c,x:c.x-1})){c.x--;moved=true}}}
    const rows=Math.max(...vis.map(k=>it[k].y+it[k].h));
    // 2) rozciągnij w prawo, a potem w dół (do dolnej krawędzi układu), by nie zostały dziury
    for(const k of byYX()){const c=it[k]; while(c.x+c.w<COLS&&free(k,{...c,w:c.w+1}))c.w++}
    for(const k of byYX()){const c=it[k]; while(c.y+c.h<rows&&free(k,{...c,h:c.h+1}))c.h++}
    for(const k of vis)L[k]=it[k];
    L=resolve(L,null); paint(L); save(); menu(); notify();
  }
  function reset(){L=clone(DEF); hidden.clear(); paint(L); save(); menu(); notify()}
  // zapisane układy użytkownika: localStorage 'sgfx-layouts-v1' = {nazwa:{items,hidden,t}}
  const SKEY='sgfx-layouts-v1';
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function saved(){try{return JSON.parse(localStorage.getItem(SKEY)||'{}')||{}}catch(e){return{}}}
  function writeSaved(o){try{localStorage.setItem(SKEY,JSON.stringify(o));return true}catch(e){return false}}
  function list(){return Object.keys(saved()).sort((a,b)=>a.localeCompare(b,'pl'))}
  function saveAs(name){name=String(name||'').trim().slice(0,40); if(!name)return false; const o=saved(); o[name]={items:clone(L),hidden:[...hidden],t:Date.now()}; const ok=writeSaved(o); menu(); notify(); return ok}
  function apply(name){const u=saved()[name]; if(!u)return false;
    L={}; for(const k in DEF)L[k]=u.items&&u.items[k]?{...u.items[k]}:clone(DEF[k]);
    hidden=new Set((u.hidden||[]).filter(k=>DEF[k])); L=resolve(L,null); paint(L); save(); menu(); notify(); return true}
  function remove(name){const o=saved(); if(!(name in o))return false; delete o[name]; writeSaved(o); menu(); notify(); return true}
  // powiadom aplikację macOS (menu Widok) o zmianie listy układów
  function notify(){try{console.log('SG_LAYOUTS '+JSON.stringify(list()));console.log('SG_FIT '+(fit?1:0))}catch(e){}}
  // okno zapisu układu z nazwą
  let dlg;
  function promptSave(){
    if(!dlg){dlg=document.createElement('div');dlg.className='lyd';dlg.hidden=true;
      dlg.innerHTML='<form><h2>Zapisz układ okien</h2><label for="lyn">Nazwa układu</label><input id="lyn" maxlength="40" autocomplete="off" placeholder="np. Sesja londyńska"><p class="lyw" hidden>Układ o tej nazwie istnieje — zostanie nadpisany.</p><div><button type="button" data-x>Anuluj</button><button type="submit">Zapisz</button></div></form>';
      document.body.appendChild(dlg);
      const f=dlg.querySelector('form'),inp=dlg.querySelector('input'),w=dlg.querySelector('.lyw');
      inp.addEventListener('input',()=>{w.hidden=!list().includes(inp.value.trim())});
      f.addEventListener('submit',e=>{e.preventDefault(); if(saveAs(inp.value))dlg.hidden=true});
      dlg.querySelector('[data-x]').addEventListener('click',()=>dlg.hidden=true);
      dlg.addEventListener('keydown',e=>{if(e.key==='Escape')dlg.hidden=true});
      dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.hidden=true});
    }
    const inp=dlg.querySelector('input'); inp.value=''; dlg.querySelector('.lyw').hidden=true; dlg.hidden=false; setTimeout(()=>inp.focus(),30);
  }
  // menu „Panele” w nagłówku
  let btn, pop;
  function menu(){
    if(!pop)return;
    const n=hidden.size;
    btn.textContent=n?`Panele · ${n} ukryte`:'Panele';
    pop.innerHTML=Object.keys(DEF).map(k=>`<label><input type="checkbox" data-k="${k}" ${hidden.has(k)?'':'checked'}> ${titles[k]}</label>`).join('')+
      `<label class="fitl"><input type="checkbox" data-fit ${fit?'checked':''}> Dopasuj panele do wysokości okna</label>`+
      `<div class="lys"><b>Układy</b>${list().map(n=>`<div class="lyr"><button type="button" data-apply="${esc(n)}" title="Zastosuj układ">${esc(n)}</button><button type="button" class="lyx" data-del="${esc(n)}" title="Usuń układ" aria-label="Usuń układ ${esc(n)}">×</button></div>`).join('')||'<small>Brak zapisanych układów.</small>'}
      <button type="button" data-save>Zapisz bieżący układ…</button></div>
      <button type="button" data-tidy title="Zapełnij puste miejsca po zamkniętych panelach (⌥⌘U)">Uporządkuj</button><button type="button" data-reset>Domyślne ustawienia okien</button><button type="button" data-compact>Układ „Jeden ekran”</button><small>${active?'Przeciągnij nagłówek, aby przenieść. Róg w prawym dole zmienia rozmiar.':'Przenoszenie i zmiana rozmiaru działa na szerszym ekranie.'}</small>`;
  }
  function init(){
    main=document.querySelector('main'); load(); try{fit=localStorage.getItem(FKEY)==='1'}catch(e){}
    ph=document.createElement('div'); ph.className='ph'; ph.hidden=true; main.appendChild(ph);
    for(const s of main.querySelectorAll('.panel')){
      const k=s.dataset.panel, hd=s.querySelector('header'); secs[k]=s; titles[k]=hd.firstChild.textContent.trim();
      const x=document.createElement('button'); x.type='button'; x.className='pc'; x.title='Zamknij panel'; x.setAttribute('aria-label','Zamknij panel '+titles[k]); x.textContent='×';
      x.addEventListener('click',()=>close(k)); hd.appendChild(x);
      const r=document.createElement('div'); r.className='rs'; r.title='Zmień rozmiar'; s.appendChild(r);
      hd.addEventListener('pointerdown',e=>{if(e.target.closest('button,select,input,a'))return;start(e,k,'move')});
      r.addEventListener('pointerdown',e=>start(e,k,'resize'));
      s.addEventListener('pointermove',move); s.addEventListener('pointerup',end); s.addEventListener('pointercancel',end);
    }
    // przycisk w pasku górnym
    const wrap=document.createElement('div'); wrap.className='pm';
    wrap.innerHTML='<button type="button" aria-expanded="false" aria-haspopup="true">Panele</button><div class="pop" hidden></div>';
    document.querySelector('.top .clock').before(wrap); btn=wrap.querySelector('button'); pop=wrap.querySelector('.pop');
    btn.addEventListener('click',()=>{pop.hidden=!pop.hidden;btn.setAttribute('aria-expanded',!pop.hidden)});
    document.addEventListener('click',e=>{if(!wrap.contains(e.target)){pop.hidden=true;btn.setAttribute('aria-expanded','false')}});
    pop.addEventListener('change',e=>{if(e.target.matches('[data-fit]'))return setFit(e.target.checked);const k=e.target.dataset.k;if(!k)return;e.target.checked?open(k):close(k)});
    pop.addEventListener('click',e=>{const t=e.target;
      if(t.matches('[data-tidy]'))tidy();
      else if(t.matches('[data-reset]'))reset();
      else if(t.matches('[data-compact]'))compact();
      else if(t.matches('[data-save]')){pop.hidden=true;promptSave()}
      else if(t.dataset.apply!==undefined)apply(t.dataset.apply);
      else if(t.dataset.del!==undefined)remove(t.dataset.del)});
    L=resolve(L,null); setActive(); menu(); notify();
    addEventListener('resize',setActive);
  }
  return {init,open,close,tidy,reset,compact,setFit,get fit(){return fit},saveAs,apply,remove,list,promptSave,get state(){return{items:L,hidden:[...hidden]}}};
})();
