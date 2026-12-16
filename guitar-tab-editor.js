'use strict';

// The six-line sheet and its inspector use the same bar/cell objects as audio.
// A cell is addressed by bar and tick, never by a character offset in a lyric.
const GuitarTabEditor = (() => {
  const T = GuitarTab, R = GuitarRhythms;
  const byId = id => document.getElementById(id);
  const indexOf = (bar,tick) => bar.index+'-'+tick;
  const position = (bar,cell) => bar.beat+cell.tick/T.TICKS;
  const isCustom = bar => bar.items.some(item => item.tab);
  const cycles = R.list.filter(p=>p.frames?.length===2);
  const namedPatterns = () => [...R.library(),...R.shared(),...cycles];
  const signatures = ['4/4','3/4','2/4','6/8','12/8'];
  const modeOf = s => s==='·'?'空拍':T.isStrum(s)?'扫弦':'拨弦';
  function el(tag,cls,text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text!==undefined) node.textContent = text;
    return node;
  }
  function svg(id) {
    const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('class','gi');
    icon.setAttribute('aria-hidden','true');
    const use = document.createElementNS(icon.namespaceURI,'use');
    use.setAttribute('href','#gi-'+id);
    icon.append(use);
    return icon;
  }
  function btn(cls,text,action,label,icon) {
    const b = el('button',cls);
    b.type = 'button';
    if (icon) b.append(svg(icon));
    if (text) b.append(el('span','',text));
    if (label) { b.title=label; b.setAttribute('aria-label',label); }
    b.onclick = action;
    return b;
  }
  function pressed(node,active) {
    node.setAttribute('aria-pressed',String(!!active));
    return node;
  }
  function menu(label,values,current,change) {
    const select = el('select');
    select.setAttribute('aria-label',label);
    for (const [value,name] of values) select.add(new Option(name,value));
    select.value = current;
    select.onchange = () => change(select.value);
    return select;
  }
  function rhythmName(bar,bars=[],library) {
    if (!isCustom(bar)) {
      const suffix=bar.pattern.frames?.length===2 ? ' '+(bar.frame%2+1)+'/2' : '';
      return bar.pattern.title+suffix;
    }
    const steps=R.capture(bar);
    let single;
    for (const p of library || namedPatterns()) {
      if (p.signature!==bar.pattern.signature) continue;
      if (p.frames?.length!==2) {
        if (!single && R.sameSteps(p.steps,steps)) single=p;
        continue;
      }
      for (const half of [0,1]) {
        const other=bars[bar.index+(half?-1:1)];
        if (other?.section===bar.section && other.pattern.signature===p.signature &&
            R.sameSteps(p.frames[half],steps) && R.sameSteps(p.frames[1-half],R.capture(other)))
          return p.title+' '+(half+1)+'/2';
      }
    }
    const match=single || R.list.find(p=>!p.frames && p.signature===bar.pattern.signature && R.sameSteps(p.steps,steps));
    return match?.title || '自编 · '+R.hits(steps)+' 下';
  }
  function formatCount(bar,c) {
    const beat = Math.floor(c.tick/12)+1;
    return bar.pattern.signature.endsWith('/8') ? '第 '+(Math.floor(c.tick/4)+1)+' 拍'+(c.tick%4?' &':'') :
      '第 '+beat+' 拍'+(c.tick%12 ? ' '+T.count(bar,c) : '');
  }
  // A measure cue defaults to the first attack. An explicit rest is still
  // a valid starting point, retaining the silence before the next note.
  function auditionSelection(bar,cell) {
    const sounds=c=>c.action.symbol!=='·' && c.strings.length>0;
    const first=bar?.cells.find(sounds);
    cell=cell || first || bar?.cells[0];
    return {bar,cell,canPlayCell:!!cell && sounds(cell),canPlayBar:!!first,
      canPlayTail:!!first && bar.cells.some(c=>c.tick>=cell.tick && sounds(c))};
  }
  function glyph(cell) {
    const symbol = cell.action.symbol;
    if (symbol==='·') return '·';
    if (T.isStrum(symbol)) return (cell.action.gentle?'柔':'')+GuitarRhythms.scoreSymbols(symbol==='⇓'?'↓':symbol);
    return cell.strings.length===1 ? '单音' : '同拨';
  }
  function strokeLabel(symbol) {
    return GuitarRhythms.scoreSymbols(symbol)+(symbol==='↑'?' 上扫':' 下扫');
  }
  function sweepLabel(from,to) {
    return strokeLabel(from>to?'↓':'↑')+'  '+from+' → '+to+' 弦';
  }

  // Show the prospective frets on the real staff, without touching its
  // notes, focus or undo history. Only the release writes a stroke.
  function sweepPreview(grid,button,cell,from) {
    const row=button.parentElement;
    const lines=button.querySelector('.tab-lines');
    const lanes=lines.querySelectorAll('.tab-line');
    const numbers=row.querySelector('.tab-string-labels').children;
    const tip=el('span','tab-sweep-tip');
    const link=el('span','tab-stroke tab-sweep-link');
    tip.setAttribute('aria-hidden','true');
    const x=button.getBoundingClientRect().left+button.offsetWidth/2-grid.getBoundingClientRect().left;
    const center=grid.scrollLeft+Math.max(60,Math.min(grid.clientWidth-60,x));
    tip.style.left=center+'px';
    return (to,stroke)=>{
      row.classList.toggle('drawing-sweep',!!stroke);
      button.classList.toggle('sweeping',!!stroke);
      if (stroke) {
        tip.textContent=sweepLabel(from,to);
        tip.classList.toggle('above',to>from);
        row.append(tip);
        link.style.setProperty('--hi',Math.min(from,to)-1);
        link.style.setProperty('--lo',Math.max(from,to)-1);
        lines.append(link);
      } else {
        tip.remove();
        link.remove();
      }
      for (const [i,lane] of lanes.entries()) {
        const included=!!stroke && stroke.strings.includes(i+1);
        numbers[i].classList.toggle('swept',included);
        lane.classList.toggle('sweep-fixed',included && T.pinned(stroke,i+1));
        if (included) lane.dataset.sweep=GuitarParts.fretFor(stroke,i+1,cell.shape);
        else delete lane.dataset.sweep;
      }
    };
  }

  // A half-beat edit cell can start a four-beat strum followed by empty cells.
  function attackSpan(bar,c) {
    const next=bar.cells.find(n=>n.tick>c.tick && (n.change || n.action.symbol!=='·'));
    return (next?.tick ?? T.ticks(bar.duration))-c.tick;
  }
  function paintCell(b,bar,i,editable) {
    const c=bar.cells[i];
    const mode = modeOf(c.action.symbol);
    const unit=bar.pattern.signature.endsWith('/8')?' 大拍':' 拍';
    const held=c.action.symbol!=='·' && attackSpan(bar,c)>T.span(bar,c)
      ? '，本次占 '+T.beatLabel(attackSpan(bar,c))+unit : '';
    const label = '第 '+(bar.index+1)+' 小节，'+formatCount(bar,c)+'，'+T.label(c)+'，'+T.describe(c)+'，格长 '+T.beatLabel(T.span(bar,c))+unit+held;
    b.replaceChildren();
    if (b.tagName==='BUTTON') {
      b.title=label;
      b.setAttribute('aria-label',label);
    }
    b.dataset.tick = c.tick;
    b.dataset.mode = mode;
    b.dataset.symbol = c.action.symbol;
    b.classList.toggle('gentle',!!c.action.gentle);
    b.classList.toggle('downbeat',c.tick%12===0);
    if (c.change) {
      const next=bar.cells.findIndex((cell,j)=>j>i && cell.change);
      const tag=el('span','tab-change',T.label(c));
      tag.style.maxWidth=((next<0?T.ticks(bar.duration):bar.cells[next].tick)-c.tick)*100/((bar.cells[i+1]?.tick ?? T.ticks(bar.duration))-c.tick)+'%';
      b.append(tag);
    }
    b.append(el('span','tab-count',T.count(bar,c)));
    const lines = el('span','tab-lines');
    if (mode==='扫弦' && c.strings.length>1) {
      const stroke = el('span','tab-stroke');
      stroke.style.setProperty('--hi',Math.min(...c.strings)-1);
      stroke.style.setProperty('--lo',Math.max(...c.strings)-1);
      lines.append(stroke);
    }
    for (let string=1;string<=6;string++) {
      const lane = el('span','tab-line');
      lane.dataset.string = string;
      if (editable && c.shape) {
        lane.dataset.default=Math.max(0,c.shape[6-string]);
        lane.title=string+' 弦 · 点按输入 0–24 品，拖动扫弦';
      }
      if (c.strings.includes(string)) {
        const fret = c.action.symbol==='×' ? '×' : T.fret(c,string);
        lane.append(el('b',T.pinned(c.action,string)?'tab-fret fixed':'tab-fret',fret));
      }
      lines.append(lane);
    }
    // The frets already show which notes sound together. Only strokes and
    // rests need an extra mark beneath an editable staff.
    b.append(lines,el('span','tab-action',editable && mode==='拨弦' ? '' : glyph(c)));
  }
  function staff(bar,click,editable=false) {
    const row = el('div','tab-staff');
    const spans = bar.cells.map((cell,i)=>(bar.cells[i+1]?.tick ?? T.ticks(bar.duration))-cell.tick);
    const units = Math.min(20,T.ticks(bar.duration)/Math.min(...spans));
    const columns=Math.max(bar.cells.length,units);
    row.style.setProperty('--cells',columns);
    // Triplets and transcribed subdivisions can be one tick apart. Leave
    // room for two-digit frets even when the next column spans a long rest.
    const min=spans.some(n=>n<3)?'24px':'0';
    row.style.setProperty('--cols',spans.map(n=>'minmax('+min+','+n+'fr)').join(' '));
    row.classList.toggle('dense',columns>8);
    row.classList.toggle('fine',columns>12);
    const labels = el('div','tab-string-labels');
    labels.setAttribute('aria-hidden','true');
    for (let n=1;n<=6;n++) labels.append(el('span','',n));
    row.append(labels);
    const multi = bar.cells.filter(c=>c.change).length>1;
    if (multi) row.classList.add('multiple');
    if (editable) row.classList.add('editable');
    for (const [i,c] of bar.cells.entries()) {
      const b=click ? pressed(btn('tab-cell','',event=>click(c.tick,event)),false) : el('div','tab-cell');
      paintCell(b,bar,i,editable);
      row.append(b);
    }
    const scroller = el('div','tab-scroll');
    scroller.append(row);
    return scroller;
  }

  function mount(api) {
    const {chord,drawDiagram,hear,play,isPlaying,renderLyric,track,apply,rhythmReset,barAction,reveal,setPalette,onSelect} = api;
    const rail = byId('arrPalette'), inspector = byId('tabInspector');
    const monitor = byId('arrMonitor'), status = byId('ctAudioStatus');
    const foot = byId('tabAuditions');
    const getBar = index => track().bars[index];
    let selected, lastCell, lastPlaying, lastBar, cuedBar, dragFrom;
    const touchOrigins=new WeakMap();
    let rapid=false, finished=false, activeString=0, previewScope=null;
    let sample, auditionTarget;
    function clear() {
      api.barPreview.stop();
      cancelSweep?.();
      rapid=finished=false;
      activeString=0;
      lastCell?.parentElement?.querySelector('.tab-fret-input')?.blur();
      lastCell?.querySelector('.current-string')?.classList.remove('current-string');
      pressedIf(lastCell,false);
      lastCell?.closest('.tab-bar')?.classList.remove('selected');
      showCue(null);
      rail.classList.remove('inspecting');
      selected = lastCell = null;
      inspector.hidden = true;
      inspector.replaceChildren();
    }
    function pressedIf(node,value) { if (node) pressed(node,value); }
    function showCue(index) {
      if (!cuedBar && index==null) return;
      cuedBar?.classList.remove('cued');
      pressedIf(cuedBar?.querySelector('.tab-number'),false);
      cuedBar=index==null ? null : byId('tab-bar-'+index);
      cuedBar?.classList.add('cued');
      pressedIf(cuedBar?.querySelector('.tab-number'),true);
      if (cuedBar) setAudition(getBar(Number(index)));
      byId('arrListenHint').textContent=cuedBar ? '已选第 '+(Number(index)+1)+' 小节，按播放开始' : '点选小节，再按播放';
    }
    function cueBar(index) {
      const bar=getBar(index);
      if (!bar) return;
      onSelect(bar.section,api.cueBeat(bar),true);
      showCue(index);
      api.fitPalette();
    }
    function findCell(bar,c) {
      return byId('tab-bar-'+bar.index)?.querySelector('[data-tick="'+c.tick+'"]');
    }
    // A numeric keyboard, rotation or the extra sweep controls can shrink
    // the desk after a tap. Reveal the six lines when they fit, otherwise
    // keep the active fret reachable without disturbing manual scrolling.
    const desk=byId('arrScroll');
    // Let the musician browse back a few bars without the next downbeat
    // immediately dragging the score back under their finger.
    let browsingUntil=0;
    function browse() { if (isPlaying()) browsingUntil=performance.now()+2400; }
    desk.addEventListener('wheel',browse,{passive:true});
    desk.addEventListener('touchmove',browse,{passive:true});
    function revealEntry() {
      const field=document.activeElement;
      if (!field?.matches('.tab-fret-input') || !lastCell?.isConnected) return;
      const view=desk.getBoundingClientRect(), screen=window.visualViewport;
      const top=Math.max(view.top,screen?.offsetTop || 0)+2;
      const bottom=Math.min(view.bottom,screen ? screen.offsetTop+screen.height : innerHeight)-2;
      const rect=[lastCell,lastCell.querySelector('.tab-lines'),field]
        .map(n=>n.getBoundingClientRect()).find(r=>r.height<=bottom-top);
      if (!rect) return;
      if (rect.top<top) desk.scrollTop+=rect.top-top;
      else if (rect.bottom>bottom) desk.scrollTop+=rect.bottom-bottom;
    }
    // Keep taps as native clicks (including the numeric keyboard on mobile).
    // A completed or cancelled drag can also produce a browser click, even
    // after the bar has been replaced. Consume only that pointer's click.
    let cancelSweep, ignoreClick=false;
    desk.addEventListener('pointerdown',event=>{
      if (event.isPrimary && event.button===0) ignoreClick=false;
    },true);
    desk.addEventListener('click',event=>{
      if (!ignoreClick || !event.detail) return;
      ignoreClick=false;
      event.preventDefault();
      event.stopPropagation();
    },true);
    function enableSweep(grid,readBar,commit) {
      grid.onpointerdown=down=>{
        if (!down.isPrimary || down.button!==0 || cancelSweep || isPlaying()) return;
        const hit=down.target.closest('.tab-line[data-default],.tab-fret-input');
        if (!hit) return;
        const button=hit.closest('.tab-cell') || lastCell;
        const bar=readBar(), cell=T.cellAt(bar.cells,Number(button.dataset.tick));
        if (!cell.shape) return;
        const from=Number(hit.dataset.string);
        const box=button.querySelector('.tab-lines').getBoundingClientRect();
        const step=box.height/6;
        const left=grid.scrollLeft, top=desk.scrollTop;
        const touch=down.pointerType==='touch';
        const slack=touch?12:6;
        const id=down.pointerId;
        const events=new AbortController();
        const listen=(type,fn)=>window.addEventListener(type,fn,{capture:true,signal:events.signal});
        let dragging=false, end=0, stroke, preview;
        // Do not start a native text drag from an already selected fret.
        if (hit.matches('input')) down.preventDefault();
        if (down.isTrusted) hit.setPointerCapture(id);
        function finish(cancel) {
          events.abort();
          cancelSweep=null;
          if (dragging || cancel) ignoreClick=true;
          if (end) preview(0,null);
          if (!cancel && stroke && grid.isConnected && readBar()===bar && !isPlaying()) {
            commit(bar,cell,stroke);
          }
        }
        function update(event) {
          const dx=event.clientX-down.clientX, dy=event.clientY-down.clientY;
          if (!dragging) {
            if (Math.max(Math.abs(dx),Math.abs(dy))<Math.max(touch?9:5,step*.33)) return;
            if (Math.abs(dx)>Math.abs(dy)) return cancelSweep();
            dragging=true;
          }
          // The starting column owns the gesture. Return to the first
          // string or move outside the column to release without writing.
          const x=event.clientX, y=event.clientY;
          const inside=x>=box.left-slack && x<=box.right+slack && y>=box.top-slack && y<=box.bottom+slack;
          const lane=Math.max(1,Math.min(6,1+Math.floor((y-box.top)/step)));
          const next=inside && lane!==from ? lane : 0;
          if (next===end) return;
          end=next;
          stroke=end ? T.sweep(cell,from,end) : null;
          preview ||= sweepPreview(grid,button,cell,from);
          preview(end,stroke);
        }
        cancelSweep=()=>finish(true);
        listen('pointermove',event=>{if (event.pointerId===id) update(event);});
        listen('pointerup',event=>{
          if (event.pointerId!==id) return;
          update(event);
          if (!events.signal.aborted) finish(false);
        });
        listen('pointercancel',event=>{if (event.pointerId===id) cancelSweep();});
        listen('lostpointercapture',event=>{if (event.pointerId===id && event.target===hit) cancelSweep();});
        listen('pointerdown',cancelSweep);
        // Scrolling a long score or resizing the window moves the grid out
        // from under the pointer. Its original coordinates no longer apply.
        listen('scroll',()=>{
          if (grid.scrollLeft!==left || desk.scrollTop!==top) cancelSweep();
        });
        listen('resize',cancelSweep);
        listen('blur',event=>{if (event.target===window) cancelSweep();});
        listen('keydown',event=>{
          if (event.key!=='Escape') return;
          event.preventDefault();
          event.stopPropagation();
          cancelSweep();
        });
      };
    }
    // A pixel offset stops identifying a measure when the column count
    // changes. Track the first visible row (or the active cell in view).
    // Bar bottoms are ordered, even when several bars share a row.
    function viewPlace() {
      if ((!desk.scrollTop && !cuedBar) || !desk.clientHeight) return null;
      const box=desk.getBoundingClientRect();
      const threshold=box.top+Math.min(60,box.height/3);
      const active=cuedBar || (lastPlaying || lastCell)?.closest('.tab-bar');
      if (active?.isConnected) {
        const rect=active.getBoundingClientRect();
        if (rect.bottom>threshold && rect.top<box.bottom-60) return {id:active.id,y:rect.top-box.top};
      }
      let low=0, high=track()?.bars.length || 0;
      while (low<high) {
        const mid=(low+high)>>>1, card=byId('tab-bar-'+mid);
        if (!card) return null;
        if (card.getBoundingClientRect().bottom<=threshold) low=mid+1;
        else high=mid;
      }
      const card=byId('tab-bar-'+low);
      if (!card) return null;
      const y=card.getBoundingClientRect().top-box.top;
      return y<box.height ? {id:card.id,y} : null;
    }
    function restorePlace(place) {
      const card=place && byId(place.id);
      if (!card) return;
      const box=desk.getBoundingClientRect(), rect=card.getBoundingClientRect();
      const y=Math.max(60-rect.height,Math.min(place.y,box.height-60));
      desk.scrollTop+=rect.top-box.top-y;
    }
    let width=0, visible=null;
    desk.addEventListener('scroll',()=>{
      if (width===desk.clientWidth) visible=viewPlace();
    },{passive:true});
    new ResizeObserver(()=>{
      const next=desk.clientWidth;
      if (next && next!==width) restorePlace(visible);
      width=next;
      revealEntry();
      visible=viewPlace();
    }).observe(desk);
    window.visualViewport?.addEventListener('resize',revealEntry);
    function scrollToCell(node,entering=true) {
      if (!node) return;
      const host = node.closest('.tab-scroll');
      // Follow a wide staff horizontally. Only check the vertical position
      // on entry so every subdivision doesn't re-scroll the whole score.
      if (host.scrollWidth>host.clientWidth) {
        const r=node.getBoundingClientRect(), bounds=host.getBoundingClientRect();
        const left=bounds.left+host.querySelector('.tab-string-labels').offsetWidth;
        if (r.right>bounds.right) host.scrollLeft+=r.right-bounds.right+8;
        else if (r.left<left) host.scrollLeft+=r.left-left;
      }
      if (!entering) return;
      const card=node.closest('.tab-bar');
      if (card.offsetHeight<=desk.clientHeight) reveal(card);
      else if (node.offsetHeight+38<desk.clientHeight) {
        desk.scrollTop+=card.getBoundingClientRect().top-desk.getBoundingClientRect().top;
      } else reveal(node);
    }
    function audition(bar,c,force=false) {
      if ((!monitor.checked && !force) || c.action.symbol==='·') return;
      const beat=position(bar,c);
      if (c.item.single) return hear(c.item.single,null,null,{beat});
      if (!c.shape) return;
      let span=1;
      if (c.action.gentle) {
        const next=bar.cells.find(s=>s.tick>c.tick && (s.change || s.action.symbol!=='·'));
        span=((next?.tick ?? T.ticks(bar.duration))-c.tick)/T.TICKS;
      }
      hear(null,{strings:c.shape},c.action,{beat,offset:beat-c.item.beat,span});
    }
    function select(bar,tick,{sound=true,focus=false,rapid:keepRapid=rapid,done=false,string=0,add=true,keepFolded=false}={}) {
      if (!bar) return;
      const c = T.cellAt(bar.cells,tick);
      const key = indexOf(bar,c.tick);
      onSelect(bar.section,position(bar,c));
      rapid=keepRapid; finished=done;
      selected = key;
      activeString=c.shape ? string : 0;
      lastCell = findCell(bar,c);
      pressedIf(lastCell,true);
      lastCell?.closest('.tab-bar')?.classList.add('selected');
      if (!rail.hidden || (!activeString && !keepFolded)) setPalette(true);
      rail.classList.add('inspecting');
      inspector.hidden = false;
      inspect(bar,c);
      inspector.scrollTop=0;
      if (focus) lastCell?.focus({preventScroll:true});
      scrollToCell(lastCell);
      if (activeString) enterFret(bar,c,activeString,{add,sound});
      else if (sound) audition(bar,c);
    }
    function write(bar,c,cells,options={}) {
      try {
        const changes = options.changes || T.patches(bar,cells);
        const ctrl = document.activeElement;
        const inside = inspector.contains(ctrl);
        const scroll = inspector.scrollTop;
        const focus = inside && ctrl.getAttribute('aria-label');
        const keepRapid=rapid;
        if (changes.length) apply(bar,changes);
        const updated=getBar(bar.index);
        if (options.advance) {
          const entry=T.cellAt(updated.cells,c.tick);
          const next=updated.cells[updated.cells.indexOf(entry)+1];
          const neighbor=getBar(bar.index+1);
          const across=!next && neighbor?.section===updated.section;
          audition(updated,entry);
          select(across?neighbor:updated,next?.tick ?? (across?0:c.tick),
            {rapid:true,done:!next&&!across,sound:false,focus:!inside,keepFolded:options.keepFolded});
        } else select(updated,c.tick,{...options,rapid:keepRapid});
        if (inside) {
          if (focus) Array.from(inspector.querySelectorAll('button,select')).find(b=>b.getAttribute('aria-label')===focus)?.focus({preventScroll:true});
          inspector.scrollTop=scroll;
        }
      } catch (error) { status.textContent=error.message; }
    }
    function change(bar,c,action) { write(bar,c,T.changeAction(bar,c,action)); }
    // Turning this one option back off should also restore an inherited
    // [G] exactly. Scope the inverse to this parsed item so a subsequent
    // edit or a different document can never restore an older chord.
    function toggleGentle(bar,c) {
      const token=byId('ctEText').value.slice(c.item.start,c.item.textAt);
      const origin=touchOrigins.get(c.item);
      const beat=position(bar,c);
      const changes=origin?.beat===beat ? [{start:c.item.start,end:c.item.textAt,text:origin.token}] : null;
      const action=T.withGentle(c.action,!c.action.gentle);
      write(bar,c,T.changeAction(bar,c,action),{changes});
      const next=getBar(bar.index)?.cells.find(cell=>cell.tick===c.tick);
      if (next && next.item!==c.item) touchOrigins.set(next.item,{beat,token});
    }
    function setString(bar,c,value) {
      change(bar,c,T.editString(c,activeString,value));
    }

    function adjacent(bar,c,dir) {
      const cell=bar.cells[bar.cells.indexOf(c)+dir];
      if (cell) return [bar,cell];
      const other=getBar(bar.index+dir);
      if (other) return [other,dir>0 ? other.cells[0] : other.cells.at(-1)];
    }

    // The one active input shares the staff's grid. It is a sibling of
    // the beat buttons so neither scrolling nor a second digit drops focus.
    function enterFret(bar,c,string,{add,sound}) {
      const id=bar.index, tick=c.tick;
      const field=el('input','tab-fret-input');
      const row=lastCell.closest('.tab-staff');
      const column=bar.cells.indexOf(c);
      const group={};
      let errorTimer, listenTimer, valid='', warning;
      field.type='text';
      field.inputMode='numeric';
      field.autocomplete='off';
      field.spellcheck=false;
      field.enterKeyHint=rapid?'next':'done';
      field.setAttribute('aria-label','第 '+(id+1)+' 小节，'+formatCount(bar,c)+'，'+string+' 弦品位');
      field.setAttribute('aria-description','输入 0–24 品。删除键移除这个音，方向键移动，回车确认。');
      field.style.gridColumn=(column+2)+' / span 1';
      field.style.setProperty('--string',string-.5);
      field.dataset.string=string;
      row.append(field);
      function markString() {
        lastCell.querySelector('[data-string="'+string+'"]').classList.add('current-string');
        field.classList.toggle('fixed',T.pinned(c.action,string));
        field.placeholder=String(Math.max(0,c.shape[6-string]));
        valid=c.strings.includes(string) && c.action.symbol!=='×' ? String(T.fret(c,string)) : '';
        field.value=valid;
      }
      function playNote() {
        listenTimer=null;
        if (!valid || !monitor.checked) return;
        const action=T.voicing('拨',[string],{[string]:Number(valid)});
        audition(bar,{...c,action});
      }
      function applyValue(value) {
        const action=T.editString(c,string,value);
        if (action!==c.action) {
          try {
            apply(bar,T.patches(bar,T.changeAction(bar,c,action)),group);
          } catch (error) {
            field.value=valid;
            status.textContent=error.message;
            return;
          }
          const wasSingle=c.item.single;
          bar=getBar(id);
          c=T.cellAt(bar.cells,tick);
          if (wasSingle) {
            // The old @note label becomes a free tab, including any
            // other beat or bar covered by the original note.
            for (const part of track().bars) {
              if (!part.items.includes(c.item)) continue;
              part.cells.forEach((slot,i)=>{
                if (slot.item===c.item) paintCell(findCell(part,slot),part,i,true);
              });
              updateHeading(byId('tab-bar-'+part.index),part);
            }
          } else {
            paintCell(lastCell,bar,column,true);
            updateHeading(lastCell.closest('.tab-bar'),bar);
          }
          inspect(bar,c);
        }
        markString();
        clearTimeout(listenTimer);
        listenTimer=null;
        if (sound && valid) {
          // Leave time to type the second digit of frets 10–24.
          if (value===1 || value===2) listenTimer=setTimeout(playNote,180);
          else playNote();
        }
      }
      function type() {
        if (isPlaying()) return field.blur();
        const number=field.value.normalize('NFKC');
        if (!/^\d{0,2}$/.test(number) || Number(number)>24) {
          field.value=valid;
          field.select();
          field.setAttribute('aria-invalid','true');
          if (!warning) {
            const node=inspector.querySelector('.tab-note-info');
            warning={node,text:node.textContent};
            node.textContent='请输入 0–24 品';
          }
          clearTimeout(errorTimer);
          errorTimer=setTimeout(clearError,1400);
          return;
        }
        clearError();
        applyValue(number==='' ? null : Number(number));
      }
      function clearError() {
        if (!warning) return;
        clearTimeout(errorTimer);
        field.removeAttribute('aria-invalid');
        warning.node.textContent=warning.text;
        warning=null;
      }
      function leave() {
        clearError();
        clearTimeout(listenTimer);
        field.remove();
      }
      field.oninput=e=>{if (!e.isComposing) type();};
      field.onblur=leave;
      field.onclick=()=>field.select();
      field.onkeydown=e=>{
        if (e.isComposing || e.altKey) return;
        const key=e.key;
        if (e.ctrlKey || e.metaKey) {
          if (['z','y'].includes(key.toLowerCase())) {
            e.preventDefault();
            byId(e.shiftKey || key.toLowerCase()==='y'?'arrRedo':'arrUndo').click();
          }
          return;
        }
        if (key==='Escape') {
          e.preventDefault();
          field.blur();
          api.cancelEntry(group);
          lastCell?.focus({preventScroll:true});
          return;
        }
        if (key==='Delete' || key==='Backspace') {
          e.preventDefault();
          field.value='';
          type();
          return;
        }
        const vertical=key==='ArrowUp' || key==='ArrowDown';
        if (!vertical && !['Enter','Tab','ArrowLeft','ArrowRight'].includes(key)) return;
        if (listenTimer) {
          clearTimeout(listenTimer);
          playNote();
        }
        if (key==='Enter' && !rapid) {
          e.preventDefault();
          field.blur();
          lastCell.focus({preventScroll:true});
          return;
        }
        const dir=key==='ArrowUp' || key==='ArrowLeft' || (key==='Tab' && e.shiftKey) ? -1 : 1;
        const next=vertical ? [bar,c] : adjacent(bar,c,dir);
        const lane=vertical ? string+dir : string;
        if (key==='Tab' && !next) return;
        e.preventDefault();
        if (!next || lane<1 || lane>6 || (key==='Enter' && next[0].section!==bar.section)) {
          if (key==='Enter') select(bar,c.tick,{focus:true,sound:false,done:true});
          return;
        }
        // Moving the cursor alone must not create a trail of notes.
        select(next[0],next[1].tick,{string:lane,add:false});
      };
      if (add) applyValue('add');
      else markString();
      field.focus({preventScroll:true});
      field.select();
      revealEntry();
    }

    function move(bar,c,dir,focus=false) {
      const next=adjacent(bar,c,dir);
      if (next) select(next[0],next[1].tick,{focus});
    }
    function rapidPanel(bar,c) {
      const panel=el('div','tab-rapid-panel');
      if (finished) {
        const text=el('strong','','已填到本段末尾');
        text.setAttribute('role','status');
        const row=el('div','tab-rapid-row');
        const replay=btn('','从这小节播',()=>play(bar.beat),'从本小节开始播放','play');
        row.append(replay);
        if (bar.duration===bar.pattern.meter && bar.items.every(i=>i.beat>=bar.beat)) {
          row.append(btn('','＋ 续写一小节',()=>{
            barAction(bar,'continue');
            const next=getBar(bar.index+1);
            if (next?.section===bar.section) select(next,0,{sound:false,rapid:true,focus:true});
          },'沿用当前拍格，续写一小节'));
        }
        panel.classList.add('at-end');
        panel.append(text,row);
        return panel;
      }
      const strums=el('div','tab-rapid-row tab-rapid-strum');
      const picks=el('div','tab-rapid-row tab-rapid-pick');
      function key(row,name,action,shortcut,disabled=false) {
        const button=btn('',name,()=>write(bar,c,T.changeAction(bar,c,action),{advance:true}),name);
        if (shortcut) button.dataset.key=shortcut;
        button.disabled=disabled;
        row.append(button);
      }
      // Continuous input follows the arrow the musician sees on the tab.
      key(strums,strokeLabel('↓'),{symbol:'↓'},'ArrowUp');
      key(strums,strokeLabel('↑'),{symbol:'↑'},'ArrowDown');
      key(strums,'× 切音',{symbol:'×'},'x');
      key(strums,'· 空拍',{symbol:'·'},'0');
      key(picks,'低音',{symbol:'低'},'b');
      key(picks,'双弦',{symbol:'双'});
      key(picks,'捏弦',{symbol:'捏'});
      const before=getBar(bar.index-1);
      const prev=bar.cells[bar.cells.indexOf(c)-1] || (before?.section===bar.section && before.cells.at(-1));
      const copy=prev?.action;
      const allowed=copy && (copy.symbol==='品' || !copy.strings || copy.strings.every(s=>T.pinned(copy,s) || c.shape?.[6-s]>=0));
      key(picks,'同上格',copy,'r',!allowed);
      panel.append(strums,picks);
      return panel;
    }
    function shortcut(event) {
      if (!lastCell || event.altKey || event.ctrlKey || event.metaKey || isPlaying() ||
          event.target.closest('input,select,textarea,dialog') || rail.hidden || inspector.hidden) return false;
      const k=event.key.length===1?event.key.toLowerCase():event.key;
      if (k==='f') {
        event.preventDefault();
        const bar=getBar(Number(lastCell.closest('.tab-bar').dataset.bar));
        const c=T.cellAt(bar.cells,Number(lastCell.dataset.tick));
        select(bar,c.tick,{string:activeString || c.strings[0] || 1,add:false});
        return true;
      }
      if (!rapid || finished) return false;
      if (/^[1-6]$/.test(k)) {
        event.preventDefault();
        if (!event.repeat) {
          const bar=getBar(Number(lastCell.closest('.tab-bar').dataset.bar));
          const c=T.cellAt(bar.cells,Number(lastCell.dataset.tick));
          const string=Number(k);
          if (c.shape) {
            const action=T.editString({...c,strings:[],action:{symbol:'·'}},string);
            write(bar,c,T.changeAction(bar,c,action),{advance:true});
          }
        }
        return true;
      }
      const action=Array.from(inspector.querySelectorAll('[data-key]')).find(b=>b.dataset.key===k);
      if (!action) return false;
      event.preventDefault();
      if (!event.repeat) action.click();
      return true;
    }
    // A preview is independent of opening the inspector. Keep one set of
    // controls mounted while switching between a measure, a cell and the
    // unsaved C example. Selecting a preview never inserts a chord.
    const where=el('span','tab-audition-target');
    const measureLabel=el('span','tab-audition-measure'),beatLabel=el('span','tab-audition-beat');
    where.append(measureLabel,beatLabel);
    const briefing=btn('tab-audition','试听这一格',()=>{
      if (auditionTarget) audition(auditionTarget.bar,auditionTarget.cell,true);
    },'试听这一格','play');
    briefing.dataset.short='这一格';
    const ranges=['bar','tail'].map(scope=>{
      const button=btn('tab-audition-bar','',()=>{
        if (!auditionTarget) return;
        const {bar,cell}=auditionTarget;
        api.barPreview.play(bar,scope==='tail'?cell.tick:0,scope,bar===sample?.bar?null:undefined);
      });
      button.dataset.scope=scope;
      setBarButton(button);
      return button;
    });
    const listen=pressed(btn('tab-hear','点选听音',()=>{
      monitor.checked=!monitor.checked;
      pressed(listen,monitor.checked);
      if (monitor.checked && auditionTarget) audition(auditionTarget.bar,auditionTarget.cell);
    },'点选听音','volume'),monitor.checked);
    monitor.addEventListener('change',()=>pressed(listen,monitor.checked));
    foot.append(where,briefing,...ranges,listen);

    function setAudition(bar,cell) {
      if (cell && auditionTarget?.bar===bar && auditionTarget?.cell===cell) return;
      const target=auditionSelection(bar,cell);
      cell=target.cell;
      auditionTarget=cell ? target : null;
      const demo=bar && bar===sample?.bar;
      const name=demo?'C 示例'+(sample.count>1?' '+(bar.index+1)+'/'+sample.count:''):bar?'第 '+(bar.index+1)+' 小节':'暂无小节';
      measureLabel.textContent=name;
      measureLabel.dataset.short=demo?'C 示例':bar?(bar.index+1)+' 节':name;
      beatLabel.textContent=cell?' · '+formatCount(bar,cell).replace('第 ',''):'';
      briefing.disabled=!target.canPlayCell;
      briefing.title=cell ? T.describe(cell) : '请先添加音符';
      for (const button of ranges) {
        button.disabled=!(button.dataset.scope==='tail'?target.canPlayTail:target.canPlayBar);
        setBarButton(button);
      }
    }
    function refreshAudition() {
      const editor=byId('ctEView');
      foot.hidden=editor.dataset.view!=='blocks' || byId('ctOvl').classList.contains('reading');
      if (!sample?.box.isConnected) sample=null;
      if (foot.hidden) {
        auditionTarget=null;
        return;
      }
      const bars=track().bars;
      if (!bars.length) return setAudition(sample?.bar,sample?.cell);
      if (lastCell?.isConnected) {
        const bar=getBar(Number(lastCell.closest('.tab-bar').dataset.bar));
        if (bar) return setAudition(bar,T.cellAt(bar.cells,Number(lastCell.dataset.tick)));
      }
      const beat=api.barPreview.position();
      const bar=bars[GuitarPlayer.findBar(bars,beat)];
      const tick=(beat-bar.beat)*T.TICKS;
      setAudition(bar,tick>0?T.cellAt(bar.cells,tick+1e-6):null);
    }
    function setBarButton(button) {
      const on=button.dataset.scope===previewScope;
      const tail=button.dataset.scope==='tail';
      const label=on?'停止试听':tail?'从这格到节末':'试听这一小节';
      button.title=button.disabled?'没有可试听的音符':tail && !on?'从选中格试听到本小节结束':label;
      if (button.getAttribute('aria-label')===label) return;
      pressed(button,on);
      button.setAttribute('aria-label',label);
      button.dataset.short=on?'停止':tail?'到节末':'整小节';
      button.replaceChildren(svg(on?'stop':'play'),el('span','',label));
    }
    function previewBar(active,beat=0) {
      const scope=active?.scope || null;
      if (previewScope!==scope) {
        previewScope=scope;
        ranges.forEach(setBarButton);
      }
      if (sample?.box.isConnected && (sample.playing || active && auditionTarget?.bar===sample.bar)) {
        const cell=active && T.cellAt(sample.bar.cells,(active.start+beat-sample.bar.beat)*T.TICKS+1e-6);
        if (cell!==sample.playing) {
          sample.box.querySelector('[aria-current]')?.removeAttribute('aria-current');
          if (cell) sample.box.querySelector('[data-tick="'+cell.tick+'"]')?.setAttribute('aria-current','true');
          sample.playing=cell;
        }
        return;
      }
      mark(active ? active.start+beat : null);
    }
    function timingTools(bar,c) {
      const box=el('div','tab-time');
      const compound=bar.pattern.signature.endsWith('/8');
      const unit=compound?' 大拍':' 拍';
      const length=T.span(bar,c);
      const names=compound ?
        {1:'三十二分',2:'十六分',3:'附点十六分',4:'八分',6:'附点八分',8:'四分',12:'附点四分',16:'二分',24:'附点二分',32:'全',48:'附点全'} :
        {2:'十六分三连音',3:'十六分',4:'八分三连音',6:'八分',8:'四分三连音',9:'附点八分',12:'四分',18:'附点四分',24:'二分',36:'附点二分',48:'全'};
      const time=ticks=>(ticks>12 && ticks%6===0 ? ticks/12 : T.beatLabel(ticks))+unit;
      const choices=[...new Set([...Object.keys(names).map(Number),length])]
        .sort((a,b)=>a-b).filter(n=>n===length || !T.timing(bar,c,n).error)
        .map(n=>[n,time(n)+(names[n]?' · '+names[n]:'')]);
      const third=T.timing(bar,c,'third'), pair=T.timing(bar,c,'pair'), halfPair=T.timing(bar,c,'halfPair');
      if (!third.error) choices.push(['third','三等分这一格']);
      if (!pair.error) choices.push(['pair','两音各占半拍']);
      if (!halfPair.error) choices.push(['halfPair','两音合占半拍']);
      const pick=menu('这一格的时值',choices,length,value=>{
        pick.value=length;
        applyTime(value);
      });
      const current=el('label','tab-time-value');
      current.append(el('span','','格长'),el('b','',time(length)),pick);
      current.title='调整这一格占用的时间，空格延续前音';
      pick.title=current.title;
      function applyTime(operation) {
        const result=T.timing(bar,c,operation);
        if (result.error) { status.textContent=result.error; return; }
        const apply=action=>{
          if (result.direct) {
            write(bar,c,null,{changes:result.direct(action),sound:false});
          } else {
            const cells=action===c.action ? result.cells :
              result.cells.map(slot=>slot===c ? {...slot,action} : slot);
            write(bar,c,cells,{sound:false});
          }
        };
        const remove=result.removed || [];
        if (!remove.length || (operation==='merge' && remove.length===1 &&
            JSON.stringify(remove[0].action)===JSON.stringify(c.action))) return apply(c.action);
        const {d,close}=dialog('合并拍格');
        const hint=el('p','tab-scope-hint',remove.length===1 ?
          '前格为'+T.describe(c)+'，后格为'+T.describe(remove[0])+'。合并后只弹一次。' :
          '延长这一格会覆盖后面 '+remove.length+' 个弹奏点。');
        const actions=el('div','tab-grid-actions');
        const cancel=btn('','取消',close);
        actions.append(cancel);
        const keep=(label,slot)=>btn('tab-submit',label,()=>{close();apply(slot.action);});
        if (remove.length===1) actions.append(keep('保留后音',remove[0]));
        actions.append(keep(c.action.symbol==='·'?'保留空拍':'保留前音',c));
        d.append(hint,actions); d.showModal(); cancel.focus();
      }
      box.append(current);
      for (const [op,label,tip] of [['split','平分','平分为两格，重复当前弹法'],['merge','合并','与后一格合并']]) {
        const result=T.timing(bar,c,op);
        const b=btn('tab-'+op,label,()=>applyTime(op),label);
        b.disabled=!!result.error;
        b.title=result.error || tip;
        box.append(b);
      }
      box.append(btn('tab-save-rhythm','存节奏',()=>saveRhythm(bar),'存为节奏型'));
      return box;
    }
    function inspect(bar,c) {
      setAudition(bar,c);
      const action = c.action, symbol = action.symbol, mode = modeOf(symbol);
      const active = symbol==='⇓'?'↓':symbol;
      const head = el('div','tab-inspector-head');
      const prev = btn('tab-icon','‹',()=>move(bar,c,-1),'前一拍格');
      const next = btn('tab-icon','›',()=>move(bar,c,1),'后一拍格');
      prev.disabled = !bar.index && !c.tick;
      next.disabled = !getBar(bar.index+1) && c===bar.cells.at(-1);
      const where = el('strong','','第 '+(bar.index+1)+' 小节 · '+formatCount(bar,c).replace('第 ',''));
      head.append(prev,where,next,btn('tab-done','完成',()=>{
        const target=lastCell;
        clear(); api.fitPalette(); reveal(target);
        target?.focus({preventScroll:true});
      }));
      const meta = el('div','tab-edit-meta');
      const divisions = bar.pattern.signature.endsWith('/8') ? [3,6] : [1,2,3,4];
      const n = divisions.find(n=>bar.cells.every((slot,i)=>slot.tick===i*12/n) &&
        bar.cells.length===Math.ceil(bar.duration*n));
      const div = menu('每拍格数',[['','混合拍格'],...divisions.map(n=>[n,(bar.pattern.signature.endsWith('/8')?'大拍 ':'每拍 ')+n+' 格'])],n || '',v=>{
        if (!v) return;
        const cells = T.subdivide(bar,Number(v));
        const points = slots => slots.filter(slot=>slot.action.symbol!=='·').map(slot=>slot.tick);
        const warning = R.gridWarning([points(bar.cells)],[points(cells)]);
        const applyGrid = () => write(bar,c,cells,{sound:false});
        if (!warning) return applyGrid();
        // Keep the original grid intact until a lossy change is confirmed.
        div.value = n || '';
        const {d,close} = dialog('调整拍格');
        const hint = el('p','tab-scope-hint','第 '+(bar.index+1)+' 小节改为每拍 '+v+' 格，会'+warning+'。');
        hint.id='tab-grid-warning';
        d.setAttribute('aria-describedby',hint.id);
        const actions = el('div','tab-grid-actions');
        const cancel = btn('','保留原拍格',close);
        actions.append(cancel,btn('tab-submit','改为 '+v+' 格',()=>{close(); applyGrid();}));
        d.append(hint,actions);
        d.showModal();
        cancel.focus();
      });
      div.options[0].disabled = true;
      const toggle=pressed(btn('tab-rapid','连续输入',()=>{
        rapid=!rapid; finished=false;
        inspect(bar,c);
        inspector.scrollTop=0;
        inspector.querySelector('.tab-rapid').focus({preventScroll:true});
        scrollToCell(lastCell);
      },'连续输入'),rapid);
      toggle.append(el('i'));
      toggle.title='点按快捷弹法自动前进。键盘 1–6 拨弦，0 空拍，F 写品位';
      meta.append(btn('tab-chord',T.chordLabel(c.name),()=>chooseChord(bar,c,false),'从这格换和弦，当前 '+T.chordLabel(c.name)),toggle,div);
      inspector.classList.toggle('rapid',rapid);
      const modes = el('div','tab-modes');
      const fixed = T.pins(action);
      const hasFixed = Object.keys(fixed).length>0;
      const choices=[['拨','拨弦'],['↓','下扫'],['↑','上扫'],['×','切音'],['·','空拍']];
      for (const [sign,name] of choices) {
        const chosen=sign==='拨' ? mode==='拨弦' : sign===active;
        const button=btn('',name,()=>{
          if (chosen) return audition(bar,c,true);
          if (sign==='·') return change(bar,c,{symbol:sign});
          const keep=action.strings || symbol==='⇓';
          const strings=sign==='×' ? c.strings.filter(n=>c.shape?.[6-n]>=0) : c.strings;
          const next=keep && strings.length ? T.voicing(sign,strings,fixed,action.gentle) :
            T.withGentle({symbol:sign==='拨'?'低':sign},action.gentle);
          change(bar,c,next);
        },name);
        if (T.isStrum(sign)) button.dataset.stroke=GuitarRhythms.scoreSymbols(sign);
        modes.append(pressed(button,chosen));
      }
      const body = el('div','tab-beat-body');
      const short = el('div','tab-presets');
      if (mode==='扫弦') {
        const all = GuitarParts.stringsFor({symbol:'↓',frets:fixed},c.shape);
        for (const [name,set] of [['全部',all],['低三弦',all.slice(0,3)],['高三弦',all.slice(-3)]]) {
          short.append(pressed(btn('',name,()=>change(bar,c,T.voicing(active,set,fixed,action.gentle)),name),
            set.length===c.strings.length && set.every(n=>c.strings.includes(n))));
        }
        if (symbol!=='×') {
          const gentle=pressed(btn('tab-gentle','轻柔慢扫',()=>toggleGentle(bar,c),'轻柔慢扫'),action.gentle);
          gentle.title='只改变这一下，过弦更慢、触弦更轻、余音更长';
          short.append(gentle);
        }
        body.append(short);
      } else if (mode==='拨弦') {
        for (const [sign,name] of [['低','低音'],['交','交替低音'],['双','双弦'],['捏','捏弦']]) {
          short.append(pressed(btn('',name,()=>change(bar,c,{symbol:sign}),name),symbol===sign));
        }
        body.append(short);
      }
      const note=el('div','tab-note');
      const info=el('span','tab-note-info');
      info.setAttribute('role','status');
      note.append(info);
      if (activeString && c.shape) {
        const s=activeString;
        const sounding=c.strings.includes(s) && symbol!=='×';
        const pinned=T.pinned(action,s);
        const fret=sounding ? T.fret(c,s) : null;
        const pitch=GuitarParts.tuning[6-s]+fret+Number(byId('ctECapo').value);
        const name=GuitarParts.names[pitch%12]+(Math.floor(pitch/12)-1);
        info.textContent=s+' 弦 · '+(sounding ? fret+' 品 · '+name : '输入 0–24 品');
        note.classList.toggle('fixed',pinned);
        if (sounding && c.strings.length>1) note.append(btn('tab-only','只弹此弦',
          ()=>change(bar,c,T.voicing('拨',[s],fixed)),'只弹 '+s+' 弦'));
        if (pinned && c.name!==GuitarParts.noChord) note.append(btn('tab-follow','随和弦',()=>setString(bar,c,'follow'),
          '恢复 '+s+' 弦的和弦品位'));
        if (c.strings.includes(s)) note.append(btn('tab-remove-note','删音',()=>setString(bar,c,null),
          '只删除 '+s+' 弦的音','trash'));
      } else {
        const first=c.strings[0], last=c.strings.at(-1);
        const sweep=mode==='扫弦' && symbol!=='×' && c.strings.length>1 &&
          Math.abs(last-first)+1===c.strings.length;
        info.textContent=sweep ? sweepLabel(first,last) :
          rapid ? '点弦填品位，回车到下一格' : '点弦填品位，跨弦拖动扫弦';
        if (hasFixed && c.name!==GuitarParts.noChord) {
          if (!sweep) info.textContent='粉色品位不随和弦变化';
          const follow=()=>change(bar,c,T.voicing(T.isStrum(symbol)?symbol:'拨',
            c.strings.filter(s=>c.shape?.[6-s]>=0),{},action.gentle));
          note.append(btn('tab-follow','随和弦',follow,'这一拍恢复和弦品位'));
        }
      }
      if (action.gentle && !activeString) info.textContent=strokeLabel(active)+' · 轻柔慢扫，尾音更长';
      if (!activeString && symbol!=='·' && symbol!=='×' && (mode==='扫弦' || attackSpan(bar,c)>T.span(bar,c)))
        info.textContent+=' · 占 '+R.beatFraction(attackSpan(bar,c))+(bar.pattern.signature.endsWith('/8')?' 大拍':' 拍');
      const tools=rapid ? [rapidPanel(bar,c)] : [modes,body];
      inspector.replaceChildren(head,meta,timingTools(bar,c),...tools,note);
    }
    function dialog(title) {
      const d = el('dialog','tab-dialog');
      d.setAttribute('aria-label',title);
      const top = el('header','tab-dialog-header');
      const close = () => {d.close(); d.remove();};
      top.append(el('h2','',title),btn('tab-icon','',close,'关闭','close'));
      d.append(top);
      byId('ctEView').append(d);
      d.onclose=()=>d.remove();
      return {d,close};
    }
    function chooseChord(bar,cell,whole) {
      const {d,close} = dialog('更换和弦');
      const scope = el('div','tab-scope tab-chord-scope');
      const grid = el('div','tab-harmony-grid');
      grid.setAttribute('role','group');
      grid.setAttribute('aria-label','点选要换和弦的拍位');
      const hint = el('p','tab-scope-hint');
      const sound = el('label','tab-change-sound');
      const hit = el('input');
      hit.type='checkbox';hit.checked=true;
      sound.append(hit,'在空拍补弹新和弦');
      let tick=cell.tick, mode=whole?'bar':'next';
      const compound=bar.pattern.signature.endsWith('/8');
      const unit=compound?4:6;
      const positions=new Set([tick]);
      for(let at=0;at<T.ticks(bar.duration);at+=unit)positions.add(at);
      for(const c of bar.cells)if(c.change)positions.add(c.tick);
      const where=at=> {
        const n=compound?Math.floor(at/4)+1:Math.floor(at/12)+1;
        const offset=at%(compound?4:12);
        return '第 '+n+' 拍'+(!offset?'':!compound && offset===6?'后半拍':' + '+T.beatLabel(offset)+(compound?' 大拍':' 拍'));
      };
      for(const at of [...positions].sort((a,b)=>a-b)){
        const slot=T.cellAt(bar.cells,at);
        const name=T.label(slot);
        const b=btn('',name,()=>{tick=at;mode='slot';sync();},where(at)+' · '+name);
        b.dataset.tick=at;
        b.prepend(el('small','',T.count(bar,{tick:at})));
        grid.append(b);
      }
      grid.style.setProperty('--points',Math.min(compound?6:8,positions.size));
      for(const [key,text] of [['bar','整个小节'],['next','从这里起'],['slot',compound?'只改这一拍':'只改半拍']]){
        const b=btn('',text,()=>{mode=key;sync();});
        b.dataset.scope=key;scope.append(b);
      }
      function sync(){
        const {start,end}=T.chordWindow(bar,tick,mode);
        cell=T.cellAt(bar.cells,start);
        for(const b of grid.children){
          const t=Number(b.dataset.tick);
          pressed(b,t>=start && t<end);
          b.classList.toggle('start',t===start);
        }
        for(const b of scope.children)pressed(b,b.dataset.scope===mode);
        for(const b of picker.children)pressed(b,b.dataset.name===cell.name);
        const size=end-start;
        scope.lastElementChild.querySelector('span').textContent=compound?'只改这一拍':
          T.chordWindow(bar,tick,'slot').end-tick===6?'只改半拍':'只改到下一格';
        hint.textContent=mode==='bar'?(compound?'点上方拍位，指定换和弦的位置':'点上方的数字或 &，可在同一拍内换和弦'):
          where(tick)+'起 · '+T.beatLabel(size)+(compound?' 大拍':' 拍')+
          (end<T.ticks(bar.duration)?' · 随后回到 '+T.label(T.cellAt(bar.cells,end)):' · 到小节末');
        sound.hidden=mode==='bar' || cell.tick===tick && cell.action.symbol!=='·';
        update();
      }
      const picker = el('div','tab-chord-choices');
      const names = new Set([cell.name, ...bar.cells.map(c=>c.name), 'C','G','Am','F','Dm','Em','D','A','Cmaj7','G7','Am7','Bm',GuitarParts.noChord]);
      const custom = el('form','tab-custom');
      const field = el('input');
      field.setAttribute('aria-label','和弦名');
      field.autocomplete = 'off';
      field.placeholder = '如 F#m7、G/B';
      const preview = el('canvas');
      preview.setAttribute('aria-hidden','true');
      const error = el('p','tab-chord-error');
      error.setAttribute('role','status');
      const submit = el('button','tab-submit','应用');
      function choose(name) {
        if (!chord(name)) {error.textContent = '请检查和弦名'; return;}
        const {start}=T.chordWindow(bar,tick,mode);
        const edits=T.changeWindow(bar,start,name,mode,chord,!sound.hidden && hit.checked);
        close();
        write(bar,{tick:start},null,{changes:GuitarArranger.harmonyPatches(bar,edits)});
      }
      for (const name of names) {
        const option=btn('',T.chordLabel(name),()=>choose(name),T.chordLabel(name));
        option.dataset.name=name;
        picker.append(option);
      }
      function update() {
        const shape = chord(field.value.trim() || cell.name);
        submit.disabled = !field.value.trim() || !shape;
        error.textContent = shape ? '' : '请检查和弦名';
        preview.hidden = !shape || shape.name===GuitarParts.noChord;
        if (!preview.hidden) drawDiagram(preview,shape);
      }
      field.oninput = update;
      custom.onsubmit = e => {e.preventDefault(); choose(field.value.trim());};
      const entry = el('div');
      const row = el('div');
      row.append(field,submit);
      entry.append(el('label','','其他和弦'),row,error);
      custom.append(preview,entry);
      d.classList.add('tab-harmony');
      d.append(grid,scope,hint,sound,picker,custom);
      sync();
      d.showModal();
    }
    function pairFrom(bar) {
      if (!bar) return null;
      const next=getBar(bar.index+1);
      if (!next || next.section!==bar.section || bar.pattern.signature!==next.pattern.signature ||
          bar.duration!==bar.pattern.meter || next.duration!==next.pattern.meter) return null;
      return [bar,next];
    }
    function saveRhythm(bar) {
      const {d,close}=dialog('存为节奏型');
      const signature=bar.pattern.signature;
      const next=pairFrom(bar), pair=next || pairFrom(getBar(bar.index-1));
      const scope=el('div','tab-scope');
      const summary=el('div','tab-rhythm-summary');
      const field=el('label','tab-rhythm-name','节奏名称');
      const name=el('input');
      name.maxLength=24; name.autocomplete='off';
      const titles=new Set(R.library().filter(p=>p.signature===signature).map(p=>p.title));
      let n=1;
      while (titles.has('我的节奏 '+n)) n++;
      name.value='我的节奏 '+n;
      field.append(name);
      const hint=el('p','tab-caption','保留拍位、选弦、扫弦方向和空拍。套用时品位跟随新和弦，曲谱仍需单独保存。');
      const error=el('p','tab-chord-error');
      error.setAttribute('role','alert');
      let selectedBars;
      const actions=el('div','tab-grid-actions');
      const save=btn('tab-submit','存入我的节奏',()=>{
        const pattern=R.sequence(signature,name.value,selectedBars.map(R.capture));
        if (!pattern) { error.textContent='请填写有效的名称，避开竖线和括号。'; name.focus(); return; }
        try {R.save(pattern);} catch (e) {error.textContent=e.message; return;}
        close();
        api.onLibraryChange?.();
        const success=el('output','tab-saved-rhythm','已存入「我的节奏」 · '+pattern.title);
        const view=byId('ctEView');
        view.querySelector('.tab-saved-rhythm')?.remove();
        view.append(success);
        setTimeout(()=>success.remove(),2600);
      });
      actions.append(btn('','取消',close),save);
      const one=btn('','本小节',()=>pick(false));
      const two=btn('',next?'本节和下一节':pair?'上一节和本节':'两小节循环',()=>pick(true));
      two.disabled=!pair;
      scope.append(one,two);
      function pick(double){
        selectedBars=double ? pair : [bar];
        pressed(one,!double); pressed(two,double);
        const measures=selectedBars.map(R.capture);
        const attacks=measures.reduce((n,steps)=>n+R.hits(steps),0);
        summary.replaceChildren(el('strong','',signature+' · '+R.measureLabel(signature,measures.length)+' · '+attacks+' 下'));
        measures.forEach((steps,i)=>{
          const row=el('div','');
          row.append(el('small','','第 '+(selectedBars[i].index+1)+' 小节'),el('span','tab-symbols',R.caption(steps)));
          summary.append(row);
        });
        save.disabled=!attacks;
        error.textContent=attacks?'':'先在谱上填入至少一个弹奏点。';
      }
      pick(false);
      name.onkeydown=e=>{if (e.key==='Enter' && !e.isComposing) { e.preventDefault(); save.click(); }};
      d.append(scope,summary,field,hint);
      if (!pair) d.append(el('p','tab-caption','同一段内有两个拍号相同的完整小节时，可以一起保存。'));
      if (bar.duration<bar.pattern.meter) d.append(el('p','tab-caption','不足一小节的部分会留空。'));
      d.append(error,actions);d.showModal(); name.select();
    }
    // Build the selection before writing any tokens. The start/end numbers
    // are shared by the explicit range and the section/whole-song shortcuts.
    function patternScope(bar,initial,refresh,close) {
      const bars=track().bars, signature=bar.pattern.signature;
      const first=bars.find(b=>b.section===bar.section).index+1;
      const last=bars.findLast(b=>b.section===bar.section).index+1;
      const head=el('div','tab-scope tab-pattern-scope');
      head.setAttribute('role','group');
      head.setAttribute('aria-label','应用范围');
      const row=el('div','tab-range-row');
      const footer=el('div','tab-range-footer');
      const summary=el('p','tab-range-hint');
      const guard=el('label','tab-range-guard');
      const keep=el('input'), guardText=el('span');
      keep.type='checkbox'; keep.checked=true;
      guard.append(keep,guardText);
      const result=el('p','tab-range-note');
      result.setAttribute('role','status');
      const submit=btn('tab-submit tab-range-submit','选择一个节奏型',commit);
      const entry=(label,n)=>{
        const f=el('input');
        f.type='number';f.min=1;f.max=bars.length;f.step=1;f.inputMode='numeric';
        f.value=n;f.setAttribute('aria-label',label);
        f.oninput=review;
        f.onfocus=()=>f.select();
        return f;
      };
      const start=entry('开始小节',bar.index+1);
      const end=entry('结束小节',last>bar.index+1?last:Math.min(bars.length,bar.index+2));
      const count=el('strong');
      row.append(el('span','','第'),start,el('span','','至'),end,el('span','','小节'),count);
      let mode=initial, picked=null;
      const presets=[['bar','本小节'],['range','连续小节'],['section','本段'],['song','全曲']];
      for (const [key,label] of presets) {
        const b=btn('',label,()=>{
          if (mode===key) return;
          mode=key; refresh();
        });
        b.dataset.scope=key;
        head.append(b);
      }
      function selection() {
        const from=mode==='range'?start.valueAsNumber:mode==='section'?first:1;
        const to=mode==='range'?end.valueAsNumber:mode==='section'?last:bars.length;
        return T.rhythmRange(bars,from,to,signature,keep.checked);
      }
      function review() {
        for (const b of head.children) pressed(b,b.dataset.scope===mode);
        row.hidden=mode!=='range';
        summary.hidden=mode==='bar'||mode==='range';
        footer.hidden=mode==='bar';
        if (mode==='bar') return;
        guard.hidden=true;
        submit.disabled=true;
        count.textContent='';
        result.classList.remove('warn');
        let range;
        try { range=selection(); }
        catch (err) {
          result.textContent=err.message;
          result.classList.add('warn');
          submit.textContent='请检查小节号';
          return;
        }
        const {from,to,targets,pinnedBars,otherMeter,noChord}=range;
        count.textContent='共 '+(to-from+1)+' 小节';
        summary.textContent='第 '+from+' 至 '+to+' 小节 · '+count.textContent+' · '+signature;
        guard.hidden=!pinnedBars;
        guardText.textContent='保留 '+pinnedBars+' 个含手填品位的小节';
        const notes=[];
        if (otherMeter) notes.push('跳过 '+otherMeter+' 个其他拍号小节');
        if (noChord) notes.push('保留 '+noChord+' 个无和弦小节');
        if (pinnedBars && !keep.checked) {
          notes.push('将覆盖 '+pinnedBars+' 个小节的手填品位');
          result.classList.add('warn');
        }
        if (picked?.frames?.length===2) notes.push('按两小节循环');
        result.textContent=notes.join('，') || '保留和弦和歌词，可一次撤销。';
        submit.disabled=!targets.length || !picked;
        submit.textContent=!targets.length?'没有可套用的小节':!picked?'请选择节奏型':
          '套用到 '+targets.length+' 个小节 · '+picked.title;
      }
      function commit() {
        if (submit.disabled || !picked) return;
        try {
          const range=selection();
          const changes=T.rangePatches(range,picked);
          const firstBar=range.targets[0];
          if (!firstBar) return;
          apply(firstBar,changes);
          close();
          api.fitPalette();
          const node=byId('tab-bar-'+firstBar.index);
          if (node) {
            reveal(node);
            node.querySelector('.tab-pattern')?.focus({preventScroll:true});
          }
          const note=el('output','tab-saved-rhythm tab-range-result','已套用到 '+range.targets.length+' 个小节');
          byId('ctEView').querySelector('.tab-range-result')?.remove();
          byId('ctEView').append(note);
          setTimeout(()=>note.remove(),2100);
        } catch (err) {
          result.textContent=err.message;result.classList.add('warn');
        }
      }
      keep.onchange=review;
      footer.append(guard,result,submit);
      return {head,row,summary,footer,review,get batch(){return mode!=='bar';},
        get picked(){return picked;},choose(p){picked=p;review();}};
    }
    function choosePattern(bar,cell,initial='bar') {
      const isBar = !!bar;
      const {d,close} = dialog(isBar?'小节节奏':'选择节奏型');
      const style = byId('ctPattern');
      let signature = isBar ? bar.pattern.signature : api.patternById(style.value).signature;
      const meta = el('div','tab-style-meta');
      const actions = el('div','tab-pattern-actions');
      const scope = isBar && patternScope(bar,initial,show,close);
      if (!isBar) {
        meta.append(el('span','','拍号'),menu('选择拍号',signatures.map(s=>[s,s]),signature,value=>{
          signature=value; show();
        }));
      } else {
        d.classList.add('tab-pattern-picker');
        d.append(scope.head,scope.row,scope.summary);
        meta.append(el('span','','第 '+(bar.index+1)+' 小节 · '+signature+' · '+T.beatLabel(T.ticks(bar.duration))+(signature.endsWith('/8')?' 大拍':' 拍')+' · '+R.hits(R.capture(bar))+' 下'));
        if (isCustom(bar)) {
          const {label,run} = rhythmReset(bar);
          meta.append(run ? btn('tab-link',label,()=>{close();run();},label) : el('small','',label));
        }
        actions.append(btn('tab-store-pattern','存为节奏型',()=>{close(); saveRhythm(bar);},'存为节奏型','plus'),
          el('p','tab-caption','套用会替换所选小节的弹奏点，保留和弦与歌词。'));
      }
      const tabs = el('div','tab-preset-tabs'), list = el('div','tab-style-list');
      let category = (isBar ? bar.cells.some(c=>T.isStrum(c.action.symbol)) :
        /[↓↑⇓×]/.test(api.patternById(style.value).symbols)) ? '扫弦' : '指弹';
      function show() {
        const batch=scope?.batch;
        if (isBar) {
          meta.hidden=actions.hidden=batch;
          scope.review();
        }
        tabs.replaceChildren(); list.replaceChildren();
        const groups = ['扫弦','指弹','我的节奏'];
        if (R.shared().some(p=>p.signature===signature)) groups.push('公共节奏');
        if (isBar) groups.push('本曲');
        for (const name of groups) tabs.append(pressed(btn('',name,()=>{category=name;show();}),category===name));
        const patterns = category==='本曲' ? track().bars.filter(b=>b===bar?batch:isCustom(b)).map(b=>({
          title:'第 '+(b.index+1)+' 小节', signature:b.pattern.signature,
          steps:R.capture(b)
        })) : category==='我的节奏' ? R.library() : category==='公共节奏' ? R.shared() :
          GuitarRhythms.list.filter(p=>p.group.endsWith(category));
        const activeName=isBar ? rhythmName(bar,track().bars) : '';
        for (const pattern of patterns) {
          if (pattern.signature!==signature) continue;
          const frames=R.frames(pattern);
          const two=frames.length===2;
          const pair=two && isBar && !batch ? pairFrom(bar) : null;
          const b = btn('tab-preset','',()=>{
            if (batch) {
              scope.choose(pattern);
              for (const other of list.children) pressed(other,other===b);
              return;
            }
            close();
            if (!isBar) {
              GuitarRhythms.fill(style,pattern);
              style.dispatchEvent(new Event('change',{bubbles:true}));
            } else {
              try {
                const changes=T.rhythmPatches(two ? pair : [bar],frames,false,!pattern.frames);
                write(bar,cell,null,{changes,sound:false});
              } catch (error) {status.textContent=error.message;}
            }
          },pattern.title);
          b.disabled=!!(two && isBar && !batch && !pair);
          const suffix=!two?'':b.disabled?' · 需要两个相邻完整小节':pair?' · 套用第 '+(bar.index+1)+'–'+(bar.index+2)+' 小节':' · 两小节';
          const label = el('span','tab-preset-label',pattern.title+suffix);
          const caption=frames.map(R.caption).join(' ｜ '), timing=R.timingText(pattern);
          const plain=frames.flat().every(s=>'↓↑⇓×·'.includes(s.symbol) && !s.strings && !s.gentle);
          const symbols = el('span','tab-symbols',plain && !timing.startsWith('每下') ? timing : caption);
          b.title=[pattern.hint,caption,timing].filter(Boolean).join('　');
          b.setAttribute('aria-label',label.textContent+'，'+timing);
          b.append(label,symbols,svg('right'));
          if (batch) pressed(b,!!scope.picked && (pattern.id===undefined ? scope.picked.title===pattern.title : pattern.id===scope.picked.id));
          else if (isBar ? pattern.title+(two?' 1/2':'')===activeName : String(pattern.id)===style.value) pressed(b,true);
          list.append(b);
        }
        if (!list.children.length) {
          list.append(el('p','tab-none',category==='本曲' ? '编辑其他小节的拍格后，就能在这里复用。' :
            '还没有这个拍号的自编节奏。选中拍格后点「存节奏」即可加入。'));
        }
        list.scrollTop=0;
      }
      show();
      d.append(meta,tabs,list);
      if (isBar) d.append(actions,scope.footer);
      d.showModal();
    }

    function more(bar) {
      const {d,close} = dialog('第 '+(bar.index+1)+' 小节');
      const menu = el('div','tab-bar-menu');
      const same = delta => getBar(bar.index+delta)?.section===bar.section;
      const movable = b => !!b && b.items.every(item=>item.beat>=b.beat && item.beat+item.duration<=b.beat+b.duration);
      function option(label,icon,action,disabled=false) {
        const b = btn('',label,()=>{close(); action();},label,icon);
        b.disabled=disabled;
        menu.append(b);
        return b;
      }
      const cells = movable(bar);
      option('复制小节','copy',()=>barAction(bar,'copy'),!cells);
      option('后插小节','plus',()=>barAction(bar,'insert'),!cells);
      option('前移','prev-bar',()=>barAction(bar,-1),!cells || !same(-1) || !movable(getBar(bar.index-1)));
      option('后移','next-bar',()=>barAction(bar,1),!cells || !same(1) || !movable(getBar(bar.index+1)));
      option('连续小节换节奏','beat',()=>choosePattern(bar,bar.cells[0],'range')).classList.add('tab-batch-shortcut');
      option('清空弹奏','minus',()=>write(bar,bar.cells[0],
        bar.cells.map(c=>({...c,action:{symbol:'·'}})),{sound:false}),!bar.cells.some(c=>c.strings.length));
      option('删除小节','trash',()=>barAction(bar,'remove'),!cells);
      d.append(menu);
      if (!cells) d.append(el('p','tab-caption','有音符跨过小节线，可在歌词谱里调整时值。'));
      d.showModal();
    }
    function updateHeading(card,bar,library) {
      const names=bar.cells.filter(c=>c.change).map(c=>T.label(c));
      const title=names.filter((name,i)=>name!==names[i-1]).join(' → ');
      const pattern=rhythmName(bar,track().bars,library);
      const set=(selector,text,label)=>{
        const b=card.querySelector(selector);
        b.querySelector('span').textContent=text;
        b.title=label;
        b.setAttribute('aria-label',label);
        return b;
      };
      const compact=names.length>2;
      set('.tab-bar-head .tab-chord',compact?title.replaceAll(' → ','→'):title,'更换第 '+(bar.index+1)+' 小节和弦，当前 '+title)
        .classList.toggle('compact',compact);
      const brief=pattern.replace(/^(.+) ([12]\/2)$/,'$2 · $1');
      set('.tab-bar-head .tab-pattern',brief,'第 '+(bar.index+1)+' 小节节奏型，'+bar.pattern.signature+' '+pattern+'，共 '+T.beatLabel(T.ticks(bar.duration))+(bar.pattern.signature.endsWith('/8')?' 大拍':' 拍')+'，弹 '+R.hits(R.capture(bar))+' 下')
        .classList.toggle('custom',isCustom(bar));
    }
    function renderBar(bar,mode='edit') {
      const id = bar.index;
      const card = el('article','tab-bar');
      card.id = 'tab-bar-'+id;
      card.dataset.bar = id;
      const top = el('div','tab-bar-head');
      const number=String(id+1).padStart(2,'0');
      const counter = mode==='reader' ? el('span','tab-number',number) :
        pressed(btn('tab-number',number,()=>cueBar(id),'选中第 '+(id+1)+' 小节，从第一个音开始'),false);
      const start = btn('tab-play','',()=>{
        const current=getBar(id);
        play(mode==='reader' ? current.beat : api.cueBeat(current));
      },'从第 '+(id+1)+' 小节播放','play');
      if (mode!=='reader') {
        // Only a click may cue. Native pan/scroll gestures and interactive
        // descendants (including the direct Play button) keep their jobs.
        card.onclick=event=>{
          if (event.defaultPrevented || event.target.closest('button,input,select,textarea,a,[contenteditable]')) return;
          cueBar(id);
        };
      }
      if (mode!=='edit') {
        const names=bar.cells.filter(c=>c.change).map(c=>T.label(c));
        const label=el('strong','tab-read-name',names.join(' → ') || T.label(bar.cells[0]));
        label.title=label.textContent;
        top.append(counter,label,start);
        // Listen-only bars have no per-note controls, pointer capture,
        // keyboard editing or drag targets. The separate reader keeps seek.
        card.append(top,staff(bar,mode==='reader' ? tick=>play(bar.beat+tick/T.TICKS) : null));
        const words=bar.items.filter(item=>item.beat>=bar.beat && item.text).map(item=>item.text).join(' ');
        if (words) card.append(el('p','tab-read-words',words));
        return card;
      }
      const edit=btn('tab-chord','和弦',()=>chooseChord(getBar(id),getBar(id).cells[0],true));
      const rhythm=btn('tab-pattern','节奏',()=>choosePattern(getBar(id),getBar(id).cells[0]),null,'beat');
      const actions = btn('tab-more','',()=>more(getBar(id)),'第 '+(id+1)+' 小节更多操作','more');
      top.append(counter,edit,rhythm,start,actions);
      const grid = staff(bar,(tick,e)=>{
        // The spare chord row and unmarked space beneath a pluck look
        // like card background. Keep actual beat / string targets intact.
        if (e.detail && e.target===e.currentTarget) return cueBar(id);
        const current = getBar(id), c = T.cellAt(current.cells,tick);
        if (isPlaying()) return play(position(current,c));
        if(e.target.closest('.tab-change'))return chooseChord(current,c,false);
        const line=e.target.closest('.tab-line');
        select(current,tick,{string:Number(line?.dataset.string)||0});
      },true);
      enableSweep(grid,()=>getBar(id),(current,cell,stroke)=>{
        write(current,cell,T.changeAction(current,cell,stroke),{focus:true,advance:rapid,keepFolded:true});
      });
      grid.onkeydown = e => {
        const node = e.target.closest('[data-tick]');
        if (!node || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
        const current = getBar(id);
        const here = T.cellAt(current.cells,Number(node.dataset.tick));
        if (e.key==='ArrowLeft' || e.key==='ArrowRight') {
          e.preventDefault();
          move(current,here,e.key==='ArrowLeft'?-1:1,true);
        } else if (isPlaying()) return;
        else if (e.key==='Delete' || e.key==='Backspace') {
          e.preventDefault();
          if (node===lastCell && activeString) setString(current,here,null);
          else change(current,here,{symbol:'·'});
        } else if (e.key.toLowerCase()==='f' || (!rapid && (e.key==='ArrowUp' || e.key==='ArrowDown' || /^\d$/.test(e.key)))) {
          e.preventDefault();
          const string=node===lastCell && activeString || here.strings[0] || 1;
          select(current,here.tick,{string,add:false,sound:true});
          const field=grid.querySelector('.tab-fret-input');
          if (field && /^\d$/.test(e.key)) {
            field.value=e.key;
            field.dispatchEvent(new Event('input'));
          }
        }
      };
      const lyrics = el('div','tab-lyrics');
      for (const item of bar.items) {
        if (item.beat<bar.beat) continue;
        const field = renderLyric(item);
        field.dataset.lyric = item.index;
        if (bar.items.length>1) {
          field.style.flexGrow=String(item.duration);
          if(item.chord!==GuitarParts.noChord)field.placeholder=T.nameOf(item)+(item.duration>=1?' 歌词':'');
        }
        lyrics.append(field);
      }
      counter.draggable = true;
      counter.title = '点按选中这小节，拖动编号排序';
      counter.ondragstart = event => {
        dragFrom = getBar(id);
        event.dataTransfer.setData('text/plain',String(id+1));
        event.dataTransfer.effectAllowed='move';
      };
      counter.ondragend = () => {dragFrom=null;};
      card.ondragover = event => {
        if (dragFrom?.section!==bar.section || dragFrom.index===id) return;
        event.preventDefault();
        card.classList.add('drop-here');
      };
      card.ondragleave = event => {if (!card.contains(event.relatedTarget)) card.classList.remove('drop-here');};
      card.ondrop = event => {
        event.preventDefault();
        card.classList.remove('drop-here');
        if (dragFrom && dragFrom.section===bar.section && dragFrom.index!==id) barAction(dragFrom,id-dragFrom.index);
        dragFrom=null;
      };
      card.append(top,grid);
      updateHeading(card,bar);
      if (lyrics.children.length) card.append(lyrics);
      return card;
    }

    function mark(beat) {
      if (beat!=null && cuedBar && !previewScope) showCue(null);
      if (beat==null) browsingUntil=0;
      const bars = track()?.bars || [];
      const bar = beat==null || !bars.length ? null : bars[GuitarPlayer.findBar(bars,beat)];
      const c = bar && T.cellAt(bar.cells,(beat-bar.beat)*T.TICKS+1e-6);
      const key = bar && indexOf(bar,c.tick);
      if (key && lastPlaying?.isConnected && lastPlaying.dataset.playing===key) return;
      if (bar && !selected && !previewScope && !foot.hidden) setAudition(bar,c);
      const next=bar ? findCell(bar,c) : null;
      const node=next?.closest('.tab-bar');
      // Measure before changing highlight styles to avoid forced layout.
      if (next && (!browsingUntil || performance.now()>=browsingUntil)) scrollToCell(next,node!==lastBar);
      if (lastPlaying) {
        lastPlaying.removeAttribute('data-playing');
        lastPlaying.removeAttribute('aria-current');
      }
      lastPlaying=next;
      if (node!==lastBar) {
        lastBar?.classList.remove('sounding');
        node?.classList.add('sounding');
        lastBar=node;
      }
      if (lastPlaying) {
        lastPlaying.dataset.playing=key;
        lastPlaying.setAttribute('aria-current','true');
      }
    }
    function example(pattern,action) {
      const mock = GuitarArranger.previewTrack('C',pattern,chord);
      const bars = T.tracks(mock.items,chord);
      const box = el('div','tab-example');
      box.setAttribute('role','group');
      box.setAttribute('aria-label','C 和弦示例。点拍位试听，点弦或跨弦拖动开始编曲');
      const tabs=el('div','tab-example-tabs');
      if (bars.length>1) {
        for (const bar of bars) tabs.append(btn('','第 '+(bar.index+1)+' 小节',()=>show(bar)));
        box.append(tabs);
      }
      function show(bar) {
        if (box.isConnected) api.barPreview.stop();
        const frame=bar.index;
        for (const [i,b] of Array.from(tabs.children).entries()) pressed(b,i===frame);
        const grid=staff(bar,(tick,e)=>{
          const string=Number(e.target.closest('.tab-line')?.dataset.string);
          if (string) return action(tick,{string,frame});
          api.barPreview.stop();
          const cell=T.cellAt(bar.cells,tick);
          pressedIf(grid.querySelector('[aria-pressed="true"]'),false);
          pressed(e.currentTarget,true);
          sample={bar,cell,box,count:bars.length};
          setAudition(bar,cell);
          audition(bar,cell);
        },true);
        enableSweep(grid,()=>bar,(current,cell,stroke)=>{
          // Insert the starter and its first stroke as one undoable edit.
          const steps=T.changeAction(current,cell,stroke).map(c=>({...c.action,beat:c.tick/T.TICKS}));
          action(cell.tick,{token:T.encode('C',{signature:pattern.signature,steps}),frame});
        });
        box.querySelector('.tab-scroll')?.remove();
        box.append(grid);
        sample={bar,box,count:bars.length};
        if (box.isConnected) setAudition(bar);
      }
      show(bars[0]);
      return box;
    }
    function refreshNames(edited) {
      // Only adjacent measures can gain or lose a two-bar match during
      // an in-place edit. Keep the fret field and the rest of the score mounted.
      const bars=track()?.bars || [];
      const targets=Number.isInteger(edited)
        ? [bars[edited-1],bars[edited+1]].filter(b=>b && isCustom(b)) : bars;
      if (!targets.length) return;
      const library=namedPatterns();
      for (const bar of targets) {
        const card=byId('tab-bar-'+bar.index);
        if (card?.querySelector('.tab-pattern')) updateHeading(card,bar,library);
      }
    }
    function refreshPitch() {
      if (!lastCell) return;
      const bar = getBar(Number(lastCell.closest('.tab-bar').dataset.bar));
      inspect(bar,T.cellAt(bar.cells,Number(lastCell.dataset.tick)));
    }
    return {clear,mark,previewBar,refreshAudition,renderBar,select,example,choosePattern,refreshPitch,refreshNames,shortcut,viewPlace,restorePlace,
      cueBar,showCue,get cue(){return cuedBar?.dataset.bar;},
      get rapid(){return rapid;},get finished(){return finished;},
      get editing(){return !!selected;}, get target(){return lastCell;}};
  }
  // Switch the reader and rhythm workbench between the compact motion grid
  // and a projected six-line bar, without duplicating the edit or playback logic.
  function preview({toggle,grid,panel,chord,edit}) {
    let pattern,progression,bars=[],visible=-1,playing,rawIndex=0,at=0;
    function show(index,beat) {
      rawIndex=index; at=beat; playing=beat!==null;
      if (panel.hidden || !bars.length) return;
      const number=index%bars.length;
      const bar=bars[number];
      if (number!==visible) {
        const action=edit ? tick=>{
          const slot=R.stepsAt(pattern,bar.frame).findLastIndex(s=>T.ticks(s.beat)<=tick);
          if (slot>=0) edit(slot,bar.frame);
          panel.querySelector('[data-tick="'+tick+'"]')?.focus({preventScroll:true});
        } : null;
        const label = el('div','tab-preview-head');
        label.append(el('strong','',bar.cells.filter(c=>c.change).map(c=>c.name).join(' → ')),
          el('small','',pattern.signature+' · 第 '+(number+1)+' 小节'));
        panel.replaceChildren(label,staff(bar,action));
        visible=number;
      }
      const old=panel.querySelector('[aria-current]');
      const cur=playing && beat<bar.duration ? T.cellAt(bar.cells,beat*12+1e-6) : null;
      if (old && cur && Number(old.dataset.tick)===cur.tick) return;
      old?.removeAttribute('aria-current');
      if (cur) {
        const node=panel.querySelector('[data-tick="'+cur.tick+'"]');
        node?.setAttribute('aria-current','true');
        if (node) {
          const scroller=node.closest('.tab-scroll');
          const slot=node.getBoundingClientRect(),host=scroller.getBoundingClientRect();
          if (slot.left<host.left || slot.right>host.right) scroller.scrollLeft+=slot.left-host.left-22;
        }
      }
    }
    function set(next,words) {
      pattern=next; progression=words; visible=-1; bars=[];
      if (panel.hidden) return;
      try {
        const track=GuitarArranger.previewTrack(words,pattern,chord);
        bars=T.tracks(track.items,chord);
        show(playing || edit ? rawIndex : 0,playing ? at : null);
      } catch (error) {panel.replaceChildren(el('p','tab-none',error.message));}
    }
    toggle.onclick=()=>{
      panel.hidden=!panel.hidden;
      grid.hidden=!panel.hidden;
      pressed(toggle,!panel.hidden);
      toggle.textContent=panel.hidden?'六线谱':'拍格';
      toggle.title=panel.hidden?'查看六线谱':'返回拍格';
      set(pattern,progression);
    };
    return {set,show,stop:()=>show(0,null)};
  }
  return {mount,rhythmName,formatCount,glyph,preview,auditionSelection};
})();
