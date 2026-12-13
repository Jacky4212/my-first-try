'use strict';

// The six-line sheet and its inspector use the same bar/cell objects as audio.
// A cell is addressed by bar and tick, never by a character offset in a lyric.
const GuitarTabEditor = (() => {
  const T = GuitarTab;
  const byId = id => document.getElementById(id);
  const indexOf = (bar,tick) => bar.index+'-'+tick;
  const position = (bar,cell) => bar.beat+cell.tick/T.TICKS;
  const isCustom = bar => bar.items.some(item => item.tab);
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
  function rhythmName(bar) {
    if (!isCustom(bar)) return bar.pattern.title;
    const steps = bar.cells;
    if (steps.some(c=>c.action.strings)) return '自定节奏';
    const match = [...GuitarRhythms.list,...GuitarRhythms.library()].find(p =>
      p.signature===bar.pattern.signature && p.steps.length===steps.length &&
      p.steps.every((s,i)=>T.ticks(s.beat)===steps[i].tick && s.symbol===steps[i].action.symbol));
    return match?.title || '自定节奏';
  }
  function formatCount(bar,c) {
    const beat = Math.floor(c.tick/12)+1;
    return bar.pattern.signature.endsWith('/8') ? '第 '+(Math.floor(c.tick/4)+1)+' 拍'+(c.tick%4?' &':'') :
      '第 '+beat+' 拍'+(c.tick%12 ? ' '+T.count(bar,c) : '');
  }
  function glyph(cell) {
    const symbol = cell.action.symbol;
    if (symbol==='·') return '·';
    if (T.isStrum(symbol)) return symbol==='⇓'?'↓':symbol;
    return cell.strings.length===1 ? '单音' : '同拨';
  }
  function staff(bar,click) {
    const row = el('div','tab-staff');
    const spans = bar.cells.map((cell,i)=>(bar.cells[i+1]?.tick ?? T.ticks(bar.duration))-cell.tick);
    const units = Math.min(20,T.ticks(bar.duration)/Math.min(...spans));
    row.style.setProperty('--cells',Math.max(bar.cells.length,units));
    row.style.setProperty('--cols',spans.map(n=>'minmax(0,'+n+'fr)').join(' '));
    row.classList.toggle('dense',bar.cells.length>10 || units>10);
    const labels = el('div','tab-string-labels');
    labels.setAttribute('aria-hidden','true');
    for (let n=1;n<=6;n++) labels.append(el('span','',n));
    row.append(labels);
    const multi = bar.cells.filter(c=>c.change).length>1;
    if (multi) row.classList.add('multiple');
    for (const [i,c] of bar.cells.entries()) {
      const mode = modeOf(c.action.symbol);
      const label = '第 '+(bar.index+1)+' 小节，'+formatCount(bar,c)+'，'+T.label(c)+'，'+T.describe(c);
      const b = click ? pressed(btn('tab-cell','',event=>click(c.tick,event),label),false) : el('div','tab-cell');
      b.dataset.tick = c.tick;
      b.dataset.mode = mode;
      b.dataset.symbol = c.action.symbol;
      b.classList.toggle('downbeat',c.tick%12===0);
      if (c.change) {
        const next=bar.cells.findIndex((cell,j)=>j>i && cell.change);
        const tag=el('span','tab-change',T.label(c));
        tag.style.maxWidth=((next<0?T.ticks(bar.duration):bar.cells[next].tick)-c.tick)*100/spans[i]+'%';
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
        if (c.strings.includes(string)) {
          const fret = c.action.symbol==='×' ? '×' : T.fret(c,string);
          lane.append(el('b',T.pinned(c.action,string)?'tab-fret fixed':'tab-fret',fret));
        }
        lines.append(lane);
      }
      b.append(lines,el('span','tab-action',bar.cells.length>10 ? glyph(c).slice(0,1) : glyph(c)));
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
    const getBar = index => track().bars[index];
    let selected, lastCell, lastPlaying, lastBar, dragFrom;
    let rapid=false, finished=false;
    function clear() {
      rapid=finished=false;
      pressedIf(lastCell,false);
      lastCell?.closest('.tab-bar')?.classList.remove('selected');
      rail.classList.remove('inspecting');
      selected = lastCell = null;
      inspector.hidden = true;
      inspector.replaceChildren();
    }
    function pressedIf(node,value) { if (node) pressed(node,value); }
    function findCell(bar,c) {
      return byId('tab-bar-'+bar.index)?.querySelector('[data-tick="'+c.tick+'"]');
    }
    function scrollToCell(node) {
      if (!node) return;
      const host = node.closest('.tab-scroll');
      const r = node.getBoundingClientRect(), bounds = host.getBoundingClientRect();
      if (r.right>bounds.right) host.scrollLeft+=r.right-bounds.right+8;
      if (r.left<bounds.left+18) host.scrollLeft+=r.left-bounds.left-22;
      const card = node.closest('.tab-bar');
      const scroll = byId('arrScroll');
      if (card.offsetHeight<=scroll.clientHeight) reveal(card);
      else if (node.offsetHeight+38<scroll.clientHeight) {
        scroll.scrollTop+=card.getBoundingClientRect().top-scroll.getBoundingClientRect().top;
      } else reveal(node);
    }
    function audition(bar,c,force=false) {
      if ((!monitor.checked && !force) || !c.shape || c.action.symbol==='·') return;
      const beat=position(bar,c);
      hear(null,{strings:c.shape},c.action,{beat,offset:beat-c.item.beat});
    }
    function select(bar,tick,{sound=true,focus=false,rapid:keepRapid=rapid,done=false}={}) {
      if (!bar) return;
      const c = T.cellAt(bar.cells,tick);
      const key = indexOf(bar,c.tick);
      onSelect(bar.section,position(bar,c));
      rapid=keepRapid; finished=done;
      selected = key;
      lastCell = findCell(bar,c);
      pressedIf(lastCell,true);
      lastCell?.closest('.tab-bar')?.classList.add('selected');
      setPalette(true);
      rail.classList.add('inspecting');
      inspector.hidden = false;
      inspect(bar,c);
      inspector.scrollTop=0;
      if (focus) lastCell?.focus({preventScroll:true});
      scrollToCell(lastCell);
      if (sound) audition(bar,c);
    }
    function write(bar,c,cells,options={}) {
      try {
        const changes = T.patches(bar,cells);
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
            {rapid:true,done:!next&&!across,sound:false,focus:!inside});
        } else select(updated,c.tick,{...options,rapid:keepRapid});
        if (inside) {
          if (focus) Array.from(inspector.querySelectorAll('button,select')).find(b=>b.getAttribute('aria-label')===focus)?.focus({preventScroll:true});
          inspector.scrollTop=scroll;
        }
      } catch (error) { status.textContent=error.message; }
    }
    function change(bar,c,action) { write(bar,c,T.changeAction(bar,c,action)); }
    function toggleString(bar,c,string) {
      const {symbol} = c.action;
      if (!c.shape || (!T.pinned(c.action,string) && c.shape[6-string]<0)) {
        status.textContent=c.name+' 默认不弹 '+string+' 弦，可在自选品位中设置';
        return;
      }
      const strings = c.strings.includes(string) ? c.strings.filter(n=>n!==string) : [...c.strings,string];
      const action = T.isStrum(symbol) ? (symbol==='⇓'?'↓':symbol) : '拨';
      change(bar,c,T.voicing(action,strings,T.pins(c.action)));
    }
    function move(bar,c,dir,focus=false) {
      const next = bar.cells[bar.cells.indexOf(c)+dir];
      if (next) return select(bar,next.tick,{focus});
      const neighbor = getBar(bar.index+dir);
      if (neighbor) select(neighbor,dir>0?0:Infinity,{focus});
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
      const hint=el('div','tab-pick-hint');
      const custom=btn('tab-edit-frets','自选品位',()=>chooseFrets(bar,c),'自选品位');
      custom.dataset.key='f';
      custom.disabled=!c.shape;
      custom.setAttribute('aria-haspopup','dialog');
      hint.append(el('span','','写入后自动移到下一格'),custom);
      const strums=el('div','tab-rapid-row tab-rapid-strum');
      const singles=el('div','tab-rapid-row tab-rapid-strings');
      const picks=el('div','tab-rapid-row tab-rapid-pick');
      function key(row,name,action,shortcut,disabled=false) {
        const button=btn('',name,()=>write(bar,c,T.changeAction(bar,c,action),{advance:true}),name);
        if (shortcut) button.dataset.key=shortcut;
        button.disabled=disabled;
        row.append(button);
      }
      key(strums,'↓ 下扫',{symbol:'↓'},'ArrowDown');
      key(strums,'↑ 上扫',{symbol:'↑'},'ArrowUp');
      key(strums,'× 切音',{symbol:'×'},'x');
      key(strums,'· 空拍',{symbol:'·'},'0');
      for (let s=6;s>=1;s--) {
        key(singles,s+' 弦',{symbol:'拨',strings:[s]},String(s),!(c.shape?.[6-s]>=0));
      }
      key(picks,'低音',{symbol:'低'},'b');
      key(picks,'双弦',{symbol:'双'});
      key(picks,'捏弦',{symbol:'捏'});
      const before=getBar(bar.index-1);
      const prev=bar.cells[bar.cells.indexOf(c)-1] || (before?.section===bar.section && before.cells.at(-1));
      const copy=prev?.action;
      const allowed=copy && (copy.symbol==='品' || !copy.strings || copy.strings.every(s=>T.pinned(copy,s) || c.shape?.[6-s]>=0));
      key(picks,'同上格',copy,'r',!allowed);
      panel.append(hint,strums,singles,picks);
      return panel;
    }
    function shortcut(event) {
      if (!rapid || finished || event.altKey || event.ctrlKey || event.metaKey || isPlaying() ||
          event.target.closest('input,select,textarea,dialog') || rail.hidden || inspector.hidden) return false;
      const k=event.key.length===1?event.key.toLowerCase():event.key;
      const action=Array.from(inspector.querySelectorAll('[data-key]')).find(b=>b.dataset.key===k);
      if (!action) return false;
      event.preventDefault();
      if (!event.repeat) action.click();
      return true;
    }
    function inspect(bar,c) {
      const action = c.action, symbol = action.symbol, mode = modeOf(symbol);
      const active = symbol==='⇓'?'↓':symbol;
      const head = el('div','tab-inspector-head');
      const prev = btn('tab-icon','‹',()=>move(bar,c,-1),'前一拍格');
      const next = btn('tab-icon','›',()=>move(bar,c,1),'后一拍格');
      prev.disabled = !bar.index && !c.tick;
      next.disabled = !getBar(bar.index+1) && c===bar.cells.at(-1);
      const where = el('strong','','第 '+(bar.index+1)+' 小节 · '+formatCount(bar,c).replace('第 ',''));
      head.append(prev,where,next,btn('tab-from','从这格播',()=>play(position(bar,c)),'从这格播','play'),
        btn('tab-done','完成',()=>{ const target=lastCell; clear(); target?.focus({preventScroll:true}); }));
      const meta = el('div','tab-edit-meta');
      const divisions = bar.pattern.signature.endsWith('/8') ? [3,6] : [2,3,4];
      const n = divisions.find(n=>bar.cells.every((slot,i)=>slot.tick===i*12/n) &&
        bar.cells.length===Math.ceil(bar.duration*n));
      const div = menu('每拍格数',[['','混合拍格'],...divisions.map(n=>[n,'每拍 '+n+' 格'])],n || '',v=>{
        if (!v) return;
        const cells = T.subdivide(bar,Number(v));
        const hits = slots => slots.filter(slot=>slot.action.symbol!=='·').length;
        const lost = hits(bar.cells)-hits(cells);
        const applyGrid = () => write(bar,c,cells,{sound:false});
        if (lost<=0) return applyGrid();
        // Keep the original grid intact until a lossy change is confirmed.
        div.value = n || '';
        const {d,close} = dialog('调整拍格');
        const hint = el('p','tab-scope-hint','第 '+(bar.index+1)+' 小节改为每拍 '+v+' 格，会删去 '+lost+' 个弹奏点。');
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
      toggle.title='开启后，点一次写入一个拍格';
      meta.append(btn('tab-chord',c.name,()=>chooseChord(bar,c,false),'从这格换和弦，当前 '+c.name),toggle,div);
      inspector.classList.toggle('rapid',rapid);
      const modes = el('div','tab-modes');
      const fixed = T.pins(action);
      const hasFixed = Object.keys(fixed).length>0;
      const options = {
        '拨弦':hasFixed ? T.voicing('拨',c.strings,fixed) : {symbol:'低'},
        '扫弦':hasFixed ? T.voicing('↓',c.strings,fixed) : {symbol:'↓'},
        '空拍':{symbol:'·'}
      };
      for (const name of Object.keys(options)) {
        modes.append(pressed(btn('',name,()=>{
          if (mode!==name) change(bar,c,options[name]);
          else audition(bar,c,true);
        },name),mode===name));
      }
      const body = el('div','tab-beat-body');
      const strings = el('div','tab-strings');
      strings.setAttribute('role','group');
      strings.setAttribute('aria-label','选择发声弦，可多选');
      for (let string=6;string>=1;string--) {
        const pinned = T.pinned(action,string);
        const b = pressed(btn('',string+' 弦',()=>toggleString(bar,c,string),string+' 弦'),c.strings.includes(string));
        b.disabled = !pinned && !(c.shape?.[6-string]>=0);
        if (b.disabled) b.title = c.name+' 默认不弹这根弦，可在自选品位中设置';
        if (pinned) {
          b.classList.add('fixed');
          b.title=string+' 弦固定在 '+fixed[string]+' 品';
        }
        strings.append(b);
      }
      const short = el('div','tab-presets');
      const edit=btn('tab-edit-frets','自选品位',()=>chooseFrets(bar,c),'自选品位');
      edit.disabled=!c.shape;
      edit.setAttribute('aria-haspopup','dialog');
      if (mode==='扫弦') {
        const directions = el('div','tab-directions');
        for (const [sign,text] of [['↓','下扫'],['↑','上扫'],['×','切音']]) {
          directions.append(pressed(btn('',sign+' '+text,()=>{
            const selected = action.strings || (symbol==='⇓' ? c.strings : null);
            if (sign===active) return audition(bar,c,true);
            const chosen=sign==='×' ? selected?.filter(n=>c.shape?.[6-n]>=0) : selected;
            change(bar,c,chosen?.length ? T.voicing(sign,chosen,fixed) : {symbol:sign});
          },text),sign===active));
        }
        const all = GuitarParts.stringsFor({symbol:'↓',frets:fixed},c.shape);
        const sets = [['全部',all],['低三弦',all.slice(0,3)],['高三弦',all.slice(-3)]];
        for (const [name,set] of sets) {
          short.append(pressed(btn('',name,()=>change(bar,c,T.voicing(active,set,fixed)),name),
            set.length===c.strings.length && set.every(n=>c.strings.includes(n))));
        }
        if (symbol!=='×') short.append(edit);
        body.append(directions,strings,short);
      } else if (mode==='拨弦') {
        for (const [sign,name] of [['低','低音'],['交','交替低音'],['双','双弦'],['捏','捏弦']]) {
          short.append(pressed(btn('',name,()=>change(bar,c,{symbol:sign}),name),symbol===sign));
        }
        const hint=el('div','tab-pick-hint');
        hint.append(el('span','','选一根弹单音，选多根同拨'),edit);
        body.append(strings,short,hint);
      } else {
        const hint=el('div','tab-pick-hint');
        hint.append(el('span','','延续前音，点弦可改为拨弦'),edit);
        body.append(strings,hint);
      }
      const foot = el('div','tab-beat-foot');
      const listen = pressed(btn('tab-hear','点选听音',()=>{
        monitor.checked=!monitor.checked;
        pressed(listen,monitor.checked);
        if (monitor.checked) audition(bar,c);
      },'点选听音','volume'),monitor.checked);
      const briefing = btn('tab-audition',T.describe(c),()=>audition(bar,c,true),'试听这一格','play');
      briefing.disabled=mode==='空拍';
      foot.append(briefing,listen);
      if (rapid) inspector.replaceChildren(head,meta,rapidPanel(bar,c),foot);
      else inspector.replaceChildren(head,meta,modes,body,foot);
      if (c.shape) {
        const panel=el('div','tab-fingering');
        const notes=el('div','tab-pitch-info');
        const picture=el('canvas');
        const shape=chord(c.name);
        const capo=Number(byId('ctECapo').value);
        const noteText=c.strings.map(string=>{
          const pitch=GuitarParts.tuning[6-string]+T.fret(c,string)+capo;
          return GuitarParts.names[pitch%12]+(Math.floor(pitch/12)-1);
        }).join(' · ');
        const title = hasFixed ? c.strings.length===1 ? T.describe(c) : c.name+' · 自选品位' : c.name+' 和弦';
        if (hasFixed) {
          const frets=Array(6).fill(-1);
          for (const s of c.strings) frets[6-s]=T.fret(c,s);
          const held=frets.filter(f=>f>0);
          const baseFret=Math.max(1,Math.max(...held)-4);
          if (Math.min(...held)<baseFret) {
            // A wide custom voicing won't fit a five-fret diagram.
            picture.hidden=true;
            notes.append(el('span','',c.strings.map(s=>s+' 弦 '+T.fret(c,s)+' 品').join(' · ')));
          } else drawDiagram(picture,{strings:frets,baseFret});
        } else drawDiagram(picture,shape);
        picture.setAttribute('aria-label',title+'指法');
        notes.append(el('strong','',title),el('span','',symbol==='×'?'切音':noteText||'空拍 · 延续前音'));
        notes.append(el('small','',capo ? '变调夹 '+capo+' 品 · 图中品位相对变调夹' : '一弦在上，六弦在下'));
        panel.append(picture,notes);
        const tip=rapid ? '键盘 ↓ ↑ 扫弦，1–6 拨弦，0 空拍，X 切音，R 同上格。按 F 自选品位。' :
          '点当前拍格的弦线可加减发声弦。粉色数字表示自选品位，换和弦时保留。';
        inspector.append(panel,el('p','tab-caption',tip));
      }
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
    // Keep a working copy until Apply. Audition it through the same monitor
    // as the score so the note names, capo and direction match playback.
    function chooseFrets(bar,c) {
      if (!c.shape) return;
      const {d,close}=dialog('自选品位');
      d.classList.add('tab-voicing');
      const capo=Number(byId('ctECapo').value);
      const symbol=!rapid && T.isStrum(c.action.symbol) ? (c.action.symbol==='↑'?'↑':'↓') : '拨';
      const selected=new Set(rapid ? [] : c.strings);
      let fixed=rapid ? {} : T.pins(c.action);
      const rows=[];
      const action=()=>T.voicing(symbol,selected,fixed);
      const value=n=>fixed[n] ?? c.shape[6-n];
      const header=el('div','tab-voice-tools');
      const title=el('strong','',c.name+' · '+formatCount(bar,c));
      const follow=btn('','随和弦',()=>{
        fixed={};
        for (const n of selected) if (value(n)<0) selected.delete(n);
        update();
      },'已选弦恢复和弦品位');
      const clearAll=btn('','清空',()=>{selected.clear();fixed={};update();},'清空选弦');
      header.append(title,follow,clearAll);
      const help=el('p','tab-voice-help',symbol==='拨'?'点弦号选择，一根弹单音，多根同时拨。':
        '点弦号选择，按'+(symbol==='↑'?'上扫':'下扫')+'顺序弹奏。');
      const list=el('div','tab-voice-list');
      const numbers=Array.from({length:25},(_,i)=>[i,i+' 品']);
      for (let n=1;n<=6;n++) {
        const row=el('div','tab-voice-row');
        row.dataset.string=n;
        const inherited=c.shape[6-n];
        const pick=btn('tab-voice-string',n+' 弦',()=>{
          if (selected.has(n)) selected.delete(n);
          else {
            if (value(n)<0) fixed[n]=0;
            selected.add(n);
          }
          update();
        },'选择 '+n+' 弦');
        function set(fret) {
          if (fret==='') {
            delete fixed[n];
            if (inherited<0) selected.delete(n);
            else selected.add(n);
          } else {
            fixed[n]=Number(fret);
            selected.add(n);
          }
          update();
        }
        const down=btn('tab-voice-step','−',()=>set(value(n)-1),n+' 弦降低一品');
        const up=btn('tab-voice-step','＋',()=>set(value(n)+1),n+' 弦升高一品');
        const choose=menu(n+' 弦品位',[['',inherited<0?'不弹':'随和弦 · '+inherited+' 品'],...numbers],'',set);
        const note=el('output','tab-voice-note');
        note.setAttribute('aria-label',n+' 弦音高');
        row.append(pick,down,choose,up,note);
        rows.push({n,row,pick,down,choose,up,note});
        list.append(row);
      }
      const detail=el('p','tab-voice-help',
        (capo?'夹 '+capo+' 品，变调夹处记作 0 品。':'0 品为空弦。')+'粉色品位在换和弦时保留。');
      const foot=el('div','tab-voice-actions');
      const preview=btn('','试听',()=>audition(bar,{...c,action:action()},true),'试听所选弦','play');
      const submit=btn('tab-submit','应用',()=>{
        const chosen=action();
        close();
        write(bar,c,T.changeAction(bar,c,chosen),{advance:rapid});
      });
      foot.append(preview,submit);
      function update() {
        let hasFixed=false;
        for (const {n,row,pick,down,choose,up,note} of rows) {
          const fret=value(n);
          const on=selected.has(n);
          pressed(pick,on);
          row.classList.toggle('active',on);
          row.classList.toggle('fixed',fixed[n]!==undefined);
          if (fixed[n]!==undefined) hasFixed=true;
          down.disabled=fret<=0;
          up.disabled=fret>=24;
          choose.value=fixed[n] ?? '';
          const pitch=GuitarParts.tuning[6-n]+fret+capo;
          note.textContent=on ? GuitarParts.names[pitch%12]+(Math.floor(pitch/12)-1) : '—';
        }
        follow.disabled=!hasFixed;
        clearAll.disabled=!selected.size && !hasFixed;
        preview.disabled=submit.disabled=!selected.size;
        const kind=symbol==='拨' ? (selected.size===1?'单音':selected.size+' 根同拨') :
          (symbol==='↑'?'上扫':'下扫')+' '+selected.size+' 根弦';
        submit.querySelector('span').textContent=selected.size ? (rapid?'写入':'应用')+' · '+kind : '请选择弦';
      }
      d.append(header,help,list,detail,foot);
      update();
      d.showModal();
    }
    function chooseChord(bar,cell,whole) {
      const {d,close} = dialog('更换和弦');
      const scope = el('div','tab-scope');
      const first = btn('','整个小节',()=>setScope(true));
      const rest = btn('','从这格起',()=>setScope(false));
      const hint = el('p','tab-scope-hint');
      function setScope(all) {
        whole=all;
        pressed(first,all); pressed(rest,!all);
        hint.textContent = all ? '第 '+(bar.index+1)+' 小节的所有拍格' : formatCount(bar,cell)+'起，直到下一次换和弦';
      }
      scope.append(first,rest);
      setScope(whole);
      const picker = el('div','tab-chord-choices');
      const names = new Set([cell.name, ...bar.cells.map(c=>c.name), 'C','G','Am','F','Dm','Em','D','A','Cmaj7','G7','Am7','Bm']);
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
        const edits = T.changeChord(bar,cell,name,whole,chord);
        close();
        write(bar,cell,edits);
      }
      for (const name of names) {
        picker.append(pressed(btn('',name,()=>choose(name),name),cell.name===name));
      }
      function update() {
        const shape = chord(field.value.trim() || cell.name);
        submit.disabled = !field.value.trim() || !shape;
        error.textContent = shape ? '' : '请检查和弦名';
        preview.hidden = !shape;
        if (shape) drawDiagram(preview,shape);
      }
      field.oninput = update;
      custom.onsubmit = e => {e.preventDefault(); choose(field.value.trim());};
      const entry = el('div');
      const row = el('div');
      row.append(field,submit);
      entry.append(el('label','','其他和弦'),row,error);
      custom.append(preview,entry);
      update();
      d.append(scope,hint,picker,custom);
      d.showModal();
    }
    function choosePattern(bar,cell) {
      const isBar = !!bar;
      const {d,close} = dialog(isBar?'小节节奏':'选择节奏型');
      const style = byId('ctPattern');
      let signature = isBar ? bar.pattern.signature : GuitarRhythms.byId(style.value).signature;
      const meta = el('div','tab-style-meta');
      if (!isBar) {
        meta.append(el('span','','拍号'),menu('选择拍号',signatures.map(s=>[s,s]),signature,value=>{
          signature=value; show();
        }));
      } else {
        meta.append(el('span','','第 '+(bar.index+1)+' 小节 · '+signature));
        if (isCustom(bar)) {
          const {label,run} = rhythmReset(bar);
          meta.append(run ? btn('tab-link',label,()=>{close();run();},label) : el('small','',label));
        }
      }
      const tabs = el('div','tab-preset-tabs'), list = el('div','tab-style-list');
      let category = (isBar ? bar.cells.some(c=>T.isStrum(c.action.symbol)) :
        /[↓↑⇓×]/.test(GuitarRhythms.byId(style.value).symbols)) ? '扫弦' : '指弹';
      function show() {
        tabs.replaceChildren(); list.replaceChildren();
        const groups = ['扫弦','指弹','我的节奏'];
        if (isBar) groups.push('本曲');
        for (const name of groups) tabs.append(pressed(btn('',name,()=>{category=name;show();}),category===name));
        const patterns = category==='本曲' ? track().bars.filter(b=>b!==bar && isCustom(b)).map(b=>({
          title:'第 '+(b.index+1)+' 小节', signature:b.pattern.signature,
          steps:b.cells.map(c=>({...c.action,beat:c.tick/T.TICKS})),
          symbols:b.cells.map(c=>c.action.symbol==='拨'?c.strings.join(''):c.action.symbol).join(' ')
        })) : category==='我的节奏' ? GuitarRhythms.library() :
          GuitarRhythms.list.filter(p=>p.group.endsWith(category));
        for (const pattern of patterns) {
          if (pattern.signature!==signature) continue;
          const b = btn('tab-preset','',()=>{
            close();
            if (!isBar) {
              GuitarRhythms.fill(style,pattern);
              style.dispatchEvent(new Event('change',{bubbles:true}));
            } else {
              const cells = T.retime(bar,pattern.steps);
              write(bar,cell,cells);
            }
          },pattern.title);
          const label = el('span','tab-preset-label',pattern.title);
          const symbols = el('span','tab-symbols',pattern.symbols.split('').join(' '));
          b.append(label,symbols,svg('right'));
          if (isBar ? pattern.title===rhythmName(bar) : String(pattern.id)===style.value) pressed(b,true);
          list.append(b);
        }
        if (!list.children.length) {
          list.append(el('p','tab-none',category==='本曲' ? '编辑其他小节的拍格后，就能在这里复用。' :
            '还没有这个拍号的自编节奏，可以在节奏工作台制作。'));
        }
        list.scrollTop=0;
      }
      show();
      d.append(meta,tabs,list);
      if (isBar) d.append(el('p','tab-caption','套用整小节节奏，保留原有的和弦与歌词。'));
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
      }
      const cells = movable(bar);
      option('复制小节','copy',()=>barAction(bar,'copy'),!cells);
      option('后插小节','plus',()=>barAction(bar,'insert'),!cells);
      option('前移','prev-bar',()=>barAction(bar,-1),!cells || !same(-1) || !movable(getBar(bar.index-1)));
      option('后移','next-bar',()=>barAction(bar,1),!cells || !same(1) || !movable(getBar(bar.index+1)));
      option('换节奏','beat',()=>choosePattern(bar,bar.cells[0]));
      option('删除小节','trash',()=>barAction(bar,'remove'),!cells);
      d.append(menu);
      if (!cells) d.append(el('p','tab-caption','有音符跨过小节线，可在歌词谱里调整时值。'));
      d.showModal();
    }
    function renderBar(bar) {
      const id = bar.index;
      const card = el('article','tab-bar');
      card.id = 'tab-bar-'+id;
      card.dataset.bar = id;
      const top = el('div','tab-bar-head');
      const counter = el('span','tab-number',String(id+1).padStart(2,'0'));
      const start = btn('tab-play','',()=>play(getBar(id).beat),'从第 '+(id+1)+' 小节播放','play');
      const names = bar.cells.filter(c=>c.change).map(c=>T.label(c));
      const title = names.filter((name,i)=>name!==names[i-1]).join(' → ');
      const edit = btn('tab-chord',title,()=>chooseChord(getBar(id),getBar(id).cells[0],true),'更换第 '+(id+1)+' 小节和弦，当前 '+title);
      const rhythm = btn('tab-pattern',rhythmName(bar),()=>choosePattern(getBar(id),getBar(id).cells[0]),
        '第 '+(id+1)+' 小节节奏型，'+bar.pattern.signature+' '+rhythmName(bar),'beat');
      const actions = btn('tab-more','',()=>more(getBar(id)),'第 '+(id+1)+' 小节更多操作','more');
      if (isCustom(bar)) rhythm.classList.add('custom');
      top.append(counter,edit,rhythm,start,actions);
      const grid = staff(bar,(tick,e)=>{
        const current = getBar(id), c = T.cellAt(current.cells,tick);
        if (isPlaying()) return play(position(current,c));
        const line = e.target.closest('[data-string]');
        if (!rapid && line && selected===indexOf(current,c.tick)) toggleString(current,c,Number(line.dataset.string));
        else select(current,tick);
      });
      grid.onkeydown = e => {
        const node = e.target.closest('[data-tick]');
        if (!node || e.ctrlKey || e.metaKey || e.altKey) return;
        const current = getBar(id);
        const here = T.cellAt(current.cells,Number(node.dataset.tick));
        if (e.key==='ArrowLeft' || e.key==='ArrowRight') {
          e.preventDefault();
          move(current,here,e.key==='ArrowLeft'?-1:1,true);
        } else if (e.key==='Delete' || e.key==='Backspace') {
          e.preventDefault();
          change(current,here,{symbol:'·'});
        }
      };
      const lyrics = el('div','tab-lyrics');
      for (const item of bar.items) {
        if (item.beat<bar.beat) continue;
        const field = renderLyric(item);
        field.dataset.lyric = item.index;
        if (bar.items.length>1) field.placeholder=T.nameOf(item)+' 歌词';
        lyrics.append(field);
      }
      counter.draggable = true;
      counter.title = '拖动小节编号排序';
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
      if (lyrics.children.length) card.append(lyrics);
      return card;
    }

    function mark(beat) {
      const bars = track()?.bars || [];
      const bar = beat==null || !bars.length ? null : bars[GuitarPlayer.findBar(bars,beat)];
      const c = bar && T.cellAt(bar.cells,(beat-bar.beat)*T.TICKS+1e-6);
      const key = bar && indexOf(bar,c.tick);
      if (key && lastPlaying?.isConnected && lastPlaying.dataset.playing===key) return;
      if (lastPlaying) {
        lastPlaying.removeAttribute('data-playing');
        lastPlaying.removeAttribute('aria-current');
      }
      lastPlaying = bar ? findCell(bar,c) : null;
      const node = lastPlaying?.closest('.tab-bar');
      if (node!==lastBar) {
        lastBar?.classList.remove('sounding');
        node?.classList.add('sounding');
        lastBar=node;
      }
      if (lastPlaying) {
        lastPlaying.dataset.playing=key;
        lastPlaying.setAttribute('aria-current','true');
        scrollToCell(lastPlaying);
      }
    }
    function example(pattern,action) {
      const mock = GuitarArranger.timeline(GuitarArranger.parse('[C]'),pattern);
      const bar = T.tracks(mock.items,chord)[0];
      const preview = el('div','tab-example');
      preview.setAttribute('role','group');
      preview.setAttribute('aria-label','点任意拍格，创建 C 小节并从这格开始编辑');
      preview.append(staff(bar,action));
      return preview;
    }
    function refreshPitch() {
      if (!lastCell) return;
      const bar = getBar(Number(lastCell.closest('.tab-bar').dataset.bar));
      inspect(bar,T.cellAt(bar.cells,Number(lastCell.dataset.tick)));
    }
    return {clear,mark,renderBar,select,example,choosePattern,refreshPitch,shortcut,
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
          const slot=pattern.steps.findLastIndex(s=>T.ticks(s.beat)<=tick);
          if (slot>=0) edit(slot);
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
        show(playing ? rawIndex : 0,playing ? at : null);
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
  return {mount,rhythmName,formatCount,glyph,preview};
})();
