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
  const modeOf = s => s==='·'?'空拍':s==='品'?'单音':T.isStrum(s)?'扫弦':'指弹';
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
    if (symbol==='品') return '单';
    return cell.strings.length===1 ? '拨' : '同拨';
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
          lane.append(el('b','tab-fret',fret));
        }
        lines.append(lane);
      }
      b.append(lines,el('span','tab-action',bar.cells.length>10 && glyph(c)==='同拨'?'同':glyph(c)));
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
    function clear() {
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
    function audition(c,force=false) {
      if ((!monitor.checked && !force) || !c.shape || c.action.symbol==='·') return;
      hear(null,{strings:c.shape},c.action);
    }
    function select(bar,tick,{sound=true,focus=false}={}) {
      if (!bar) return;
      const c = T.cellAt(bar.cells,tick);
      const key = indexOf(bar,c.tick);
      onSelect(bar.section,position(bar,c));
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
      if (sound) audition(c);
    }
    function write(bar,c,cells,options={}) {
      try {
        const changes = T.patches(bar,cells);
        const ctrl = document.activeElement;
        const inside = inspector.contains(ctrl);
        const scroll = inspector.scrollTop;
        const focus = inside && ctrl.getAttribute('aria-label');
        if (changes.length) apply(bar,changes);
        select(getBar(bar.index),c.tick,options);
        if (inside) {
          if (focus) Array.from(inspector.querySelectorAll('button,select')).find(b=>b.getAttribute('aria-label')===focus)?.focus({preventScroll:true});
          inspector.scrollTop=scroll;
        }
      } catch (error) { status.textContent=error.message; }
    }
    function change(bar,c,action) { write(bar,c,T.changeAction(bar,c,action)); }
    function toggleString(bar,c,string) {
      const {symbol,fret} = c.action;
      if (symbol==='品') {
        change(bar,c,{symbol,strings:[string],fret});
        return;
      }
      if (!c.shape || c.shape[6-string]<0) {
        status.textContent=c.name+' 的 '+string+' 弦不发声，可切到单音指定品位';
        return;
      }
      const strings = c.strings.includes(string) ? c.strings.filter(n=>n!==string) : [...c.strings,string];
      const action = T.isStrum(symbol) ? (symbol==='⇓'?'↓':symbol) : '拨';
      change(bar,c,strings.length ? {symbol:action,strings:strings.sort((a,b)=>b-a)} : {symbol:'·'});
    }
    function move(bar,c,dir,focus=false) {
      const next = bar.cells[bar.cells.indexOf(c)+dir];
      if (next) return select(bar,next.tick,{focus});
      const neighbor = getBar(bar.index+dir);
      if (neighbor) select(neighbor,dir>0?0:Infinity,{focus});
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
      meta.append(btn('tab-chord',c.name,()=>chooseChord(bar,c,false),'从这格换和弦，当前 '+c.name),
        btn('tab-pattern',rhythmName(bar),()=>choosePattern(bar,c),'选择本小节节奏型','beat'),div);
      const modes = el('div','tab-modes');
      const options = {
        '指弹':{symbol:'低'},'扫弦':{symbol:'↓'},
        '单音':{symbol:'品',strings:[c.strings[0] || 1],fret:Math.max(0,T.fret(c,c.strings[0] || 1) || 0)},
        '空拍':{symbol:'·'}
      };
      for (const name of Object.keys(options)) {
        modes.append(pressed(btn('',name,()=>{
          if (mode!==name) change(bar,c,options[name]);
          else audition(c,true);
        },name),mode===name));
      }
      const body = el('div','tab-beat-body');
      const strings = el('div','tab-strings');
      strings.setAttribute('role','group');
      strings.setAttribute('aria-label',mode==='单音'?'选择单音琴弦':'选择发声弦，可多选');
      for (let string=6;string>=1;string--) {
        const muted = mode!=='单音' && !(c.shape?.[6-string]>=0);
        const b = pressed(btn('',string+' 弦',()=>toggleString(bar,c,string),string+' 弦'),c.strings.includes(string));
        b.disabled = muted;
        if (muted) b.title = c.name+' 不弹这根弦';
        strings.append(b);
      }
      const short = el('div','tab-presets');
      if (mode==='扫弦') {
        const directions = el('div','tab-directions');
        for (const [sign,text] of [['↓','下扫'],['↑','上扫'],['×','切音']]) {
          directions.append(pressed(btn('',sign+' '+text,()=>{
            const strings = action.strings || (symbol==='⇓' ? c.strings : null);
            change(bar,c,{symbol:sign,...(strings ? {strings} : {})});
          },text),sign===active));
        }
        const all = GuitarParts.stringsFor({symbol:'↓'},c.shape);
        const sets = [['全部',all],['低三弦',all.slice(0,3)],['高三弦',all.slice(-3)]];
        for (const [name,set] of sets) {
          short.append(pressed(btn('',name,()=>change(bar,c,{symbol:active,strings:set}),name),
            set.length===c.strings.length && set.every(n=>c.strings.includes(n))));
        }
        body.append(directions,strings,short);
      } else if (mode==='指弹') {
        for (const [sign,name] of [['低','低音'],['交','交替低音'],['双','双弦'],['捏','捏弦']]) {
          short.append(pressed(btn('',name,()=>change(bar,c,{symbol:sign}),name),symbol===sign));
        }
        body.append(strings,short);
      } else if (mode==='单音') {
        const frets = Array.from({length:25},(_,i)=>[i,i+' 品']);
        const changeFret = n => change(bar,c,{...action,fret:Number(n)});
        const number = menu('单音品位',frets,action.fret,changeFret);
        const down = btn('tab-icon','−',()=>changeFret(action.fret-1),'降低一品');
        const up = btn('tab-icon','＋',()=>changeFret(action.fret+1),'升高一品');
        down.disabled = !action.fret;
        up.disabled = action.fret===24;
        const pitch = GuitarParts.tuning[6-c.strings[0]]+action.fret+Number(byId('ctECapo').value);
        short.classList.add('tab-frets');
        short.append(down,number,up,el('b','',GuitarParts.names[pitch%12]+(Math.floor(pitch/12)-1)));
        body.append(strings,short);
      } else {
        body.append(strings,el('p','tab-ring','这一格让前音自然延续，点弦可改成指弹。'));
      }
      const foot = el('div','tab-beat-foot');
      const listen = pressed(btn('tab-hear','点选听音',()=>{
        monitor.checked=!monitor.checked;
        pressed(listen,monitor.checked);
        if (monitor.checked) audition(c);
      },'点选听音','volume'),monitor.checked);
      const briefing = btn('tab-audition',T.describe(c),()=>audition(c,true),'试听这一格','play');
      briefing.disabled=mode==='空拍';
      foot.append(briefing,listen);
      inspector.replaceChildren(head,meta,modes,body,foot);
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
        if (symbol==='品') {
          const frets=Array(6).fill(-1);
          frets[6-c.strings[0]]=c.action.fret;
          drawDiagram(picture,{strings:frets,baseFret:Math.max(1,c.action.fret-2)});
        } else drawDiagram(picture,shape);
        const title = symbol==='品' ? T.describe(c) : c.name+' 和弦';
        picture.setAttribute('aria-label',title+'指法');
        notes.append(el('strong','',title),el('span','',symbol==='×'?'切音':noteText||'空拍 · 延续前音'));
        notes.append(el('small','',capo ? '变调夹 '+capo+' 品 · 图中品位相对变调夹' : '一弦在上，六弦在下'));
        panel.append(picture,notes);
        inspector.append(panel,el('p','tab-caption','点已选拍格的弦线可以加减发声弦。播放时，点拍格可跳到对应位置。'));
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
        if (line && selected===indexOf(current,c.tick)) toggleString(current,c,Number(line.dataset.string));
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
      const grid = staff(bar);
      const preview = btn('tab-example','',action,'用当前节奏创建第一个 C 小节');
      preview.append(grid);
      return preview;
    }
    function refreshPitch() {
      if (!lastCell) return;
      const bar = getBar(Number(lastCell.closest('.tab-bar').dataset.bar));
      inspect(bar,T.cellAt(bar.cells,Number(lastCell.dataset.tick)));
    }
    return {clear,mark,renderBar,select,example,choosePattern,refreshPitch,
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
