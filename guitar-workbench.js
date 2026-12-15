'use strict';

const GuitarWorkbench = (() => {
  const palettes = {
    time: {split:'平分',third:'三等分',merge:'合并',pair:'两音一拍',halfPair:'两音半拍'},
    strum: { '↓':'下扫', '↑':'上扫', '⇓':'扫低弦', '×':'切音', '·':'空挥' },
    pick: { '低':'低音', '交':'交替低音', '1':'一弦', '2':'二弦', '3':'三弦', '4':'四弦', '5':'五弦', '6':'六弦' },
    pinch: { '双':'一、二弦', '对':'二、三弦', '齐':'低音和二、三弦', '捏':'低音和一、二弦', '合':'全部发声弦' }
  };
  const actions = {...palettes.strum, ...palettes.pick, ...palettes.pinch};
  const R = GuitarRhythms;

  function mount({chord, play, stop, onChange, download, onLibraryChange}) {
    const dialog = document.getElementById('rhythmWorkbench');
    const el = id => document.getElementById('rw' + id);
    const grid = el('Grid'), palette = el('Palette'), source = el('Template');
    const meter = el('Meter'), division = el('Division'), title = el('Name');
    const tempo = el('Tempo'), chordInput = el('Chords'), preview = el('Play');
    const message = el('Status'), confirm = el('Confirm');
    const libraryPanel = el('LibraryPanel'), libraryToggle = el('LibraryToggle');
    const libraryStatus = el('LibraryStatus'), libraryFile = el('LibraryFile');
    const undo = [], redo = [];
    const tab=GuitarTabEditor.preview({toggle:el('TabToggle'),grid,panel:el('Tab'),chord,
      edit:(slot,frame)=>{
        const page=frame%model.bars.length;
        if (page!==model.page) setPage(page);
        grid.querySelector('[data-cell="'+slot+'"]')?.click();
      }});
    let model, origin, sectionIndex, capo, tool, playing, current, nextName, defaultChords, setClick;
    const click=el('Click'), ticking=()=>click.getAttribute('aria-pressed')==='true';
    click.onclick=()=>{
      click.setAttribute('aria-pressed',String(!ticking()));
      setClick?.(ticking());
    };

    function nextTitle(items) {
      const used = new Set(items.map(p => p.title));
      let n=1;
      while (used.has('我的节奏 ' + n)) n++;
      return '我的节奏 ' + n;
    }
    function fillTemplates() {
      R.fill(source,model.source === '' ? null : R.byId(model.source));
      source.prepend(new Option('空白节奏',''));
      source.value = model.source;
    }
    function drawLibrary(items) {
      const list = el('LibraryList');
      list.replaceChildren();
      el('ExportLibrary').disabled = !items.length;
      libraryStatus.textContent = items.length
        ? '共 ' + items.length + ' 种。点一行即可编辑。导入时跳过重复节奏，同名的不同弹法会另存。'
        : '本机还没有自编节奏。可以从工作台保存，也可以导入其他设备上的节奏库。';
      for (const p of items) {
        const row = document.createElement('button');
        const tag = document.createElement('span'), name = document.createElement('strong');
        const score = document.createElement('span'), edit = document.createElement('span');
        tag.textContent = p.signature;
        name.textContent = p.title;
        score.textContent=R.frames(p).map(R.caption).join(' ｜ ');
        score.title=score.textContent;
        if (p.frames?.length===2) name.textContent+=' · 两小节';
        edit.textContent = '编辑';
        row.append(tag,name,score,edit);
        row.onclick = () => {
          showLibrary(false);
          source.value = p.id;
          source.onchange();
          source.focus();
        };
        list.append(row);
      }
    }
    function showLibrary(open) {
      if (open && playing) stop();
      libraryPanel.hidden = !open;
      dialog.querySelector('.rw-body').hidden = open;
      dialog.querySelector('footer').hidden = open;
      libraryToggle.setAttribute('aria-expanded',String(open));
      libraryToggle.textContent = open ? '返回编辑' : '我的节奏';
      el('Title').textContent = open ? '我的节奏' : '节奏工作台';
      if (open) {
        confirm.hidden = true;
        drawLibrary(R.library());
        libraryPanel.scrollTop = 0;
      }
    }
    function refreshLibrary() {
      if (!dialog.open) return;
      const items = R.library(), available = nextTitle(items);
      if (model.title === nextName && !R.byId(model.source).custom) {
        model = {...model,title:available};
        title.value = available;
      }
      nextName = available;
      fillTemplates();
      updateSave();
      if (!libraryPanel.hidden) drawLibrary(items);
    }
    libraryToggle.onclick = () => showLibrary(libraryPanel.hidden);
    el('ExportLibrary').onclick = () => {
      try {
        const data = R.backup();
        download(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}),'我的吉他节奏.json');
        libraryStatus.textContent = '已导出 ' + data.patterns.length + ' 种节奏。换设备后，点「导入节奏库」选择刚下载的文件。';
      } catch (error) {libraryStatus.textContent = error.message;}
    };
    el('ImportLibrary').onclick = () => libraryFile.click();
    libraryFile.onchange = async () => {
      const file = libraryFile.files[0];
      if (!file) return;
      libraryFile.value = '';
      try {
        const data = JSON.parse(await file.text());
        const result = R.restore(data);
        refreshLibrary();
        if (result.added) onLibraryChange();
        libraryStatus.textContent = '新增 ' + result.added + ' 种，跳过重复 ' + result.skipped + ' 种。' +
          (result.renamed ? '其中 ' + result.renamed + ' 种重名，已自动另存。' : '');
      } catch (error) {
        libraryStatus.textContent = error instanceof SyntaxError ? '文件内容有误，请选择节奏库 JSON 备份。' : error.message;
      }
    };

    function selectTool(mode, symbol) {
      const options = palettes[mode];
      tool = symbol || (mode === 'pick' ? '低' : Object.keys(options)[0]);
      for (const button of dialog.querySelectorAll('[data-palette]')) {
        button.setAttribute('aria-pressed', String(button.dataset.palette === mode));
      }
      palette.replaceChildren();
      palette.dataset.mode = mode;
      el('Help').textContent=mode==='time' ? '选好时值，点第一个音。两音一拍各占半拍，两音半拍各占四分之一拍。' : '选动作后点拍格，再点可清空。「·」表示空挥，让前音自然延续。';
      const symbols = mode === 'pick' ? ['低','交','1','2','3','4','5','6'] : Object.keys(options);
      for (const key of symbols) {
        const button = document.createElement('button');
        button.dataset.symbol = key;
        const icon = document.createElement('b');
        icon.textContent = mode==='time' ? {split:'½',third:'⅓',merge:'＋',pair:'♫',halfPair:'♬'}[key] : R.scoreSymbols(key);
        button.append(icon, options[key]);
        button.setAttribute('aria-pressed',String(tool === key));
        button.onclick = () => {
          tool = key;
          for (const b of palette.children) b.setAttribute('aria-pressed',String(b === button));
        };
        palette.append(button);
      }
    }
    for (const button of dialog.querySelectorAll('[data-palette]')) {
      button.onclick = () => selectTool(button.dataset.palette);
    }

    function updateSave() {
      const existing = R.library().find(p => p.id === model.source);
      const replace = existing && existing.title === title.value.trim() && existing.signature === model.signature;
      el('Delete').hidden = !existing;
      const action = origin === 'draft' ? '用于全曲' : origin === 'section' ? '用于本段'
        : origin === 'song' && model.signature === '4/4' ? '用于伴奏' : '';
      el('Save').textContent = (replace ? '更新' : '保存') + (action ? '并' + action : '节奏');
      message.textContent = existing ? '改名可另存一份。已存曲谱保留原来的节奏。'
        : origin === 'song' && model.signature !== '4/4' ? '这首歌用 4/4 拍。此节奏可以保存和试听。'
        : '保存在本机的「我的节奏」中。';
    }
    const hasSound=()=>model.bars.some(R.hits);
    const strums=bars=>bars.some(steps=>steps.some(s=>'↓↑⇓×'.includes(s.symbol)));
    function patternFor(name='试听'){
      return R.sequence(model.signature,name,model.bars,!model.exact);
    }
    function setPage(index) {
      if (playing) stop();
      model={...model,page:index};
      render();
    }
    function showGrid(pattern,page) {
      // Keep editing controls on the visible measure as playback crosses a bar line.
      if (model.page!==page) model={...model,page};
      const {signature,meter:beats}=pattern;
      const steps=R.stepsAt(pattern,page), sub=R.divisionsOf(steps,signature);
      const choices=signature.endsWith('/8') ? [[3,'3 格 · 八分'],[6,'6 格 · 十六分']] :
        [[1,'1 格 · 四分'],[2,'2 格 · 八分'],[3,'3 格 · 三连音'],[4,'4 格 · 十六分']];
      const custom=!choices.some(([n])=>n===sub);
      division.replaceChildren(...choices.map(([n,label])=>new Option(label,n)));
      if (custom) {
        const mixed=new Option('混合拍格','');
        mixed.disabled=true;
        division.prepend(mixed);
      }
      division.value=custom ? '' : sub;
      division.disabled=false;
      el('Bar1').setAttribute('aria-pressed',String(page===0));
      el('Bar2').setAttribute('aria-pressed',String(page===1));
      el('Bar2').textContent=model.bars.length===1?'＋ 第 2 小节':'第 2 小节';
      el('Bar2').title=model.bars.length===1?'复制第一小节，组成两小节循环':'编辑第 2 小节';
      el('RemoveBar').hidden=model.bars.length===1;
      el('Length').textContent=R.measureLabel(signature,model.bars.length)+' · '+R.hits(model.bars.flat())+' 下';
      grid.style.setProperty('--beats',beats);
      grid.style.setProperty('--sub',sub || 1);
      grid.dataset.beats=beats;
      grid.dataset.size=steps.length;
      grid.setAttribute('aria-label','第 '+(page+1)+' 小节的拍格');
      grid.classList.toggle('mixed',custom);
      grid.replaceChildren();
      const spans=R.durations(steps,signature);
      current=-1;
      if (custom) {
        const row=document.createElement('div');
        row.style.gridTemplateColumns=steps.map((s,i)=>{
          const span=Math.round(((steps[i+1]?.beat ?? beats)-s.beat)*12);
          return 'minmax(27px,'+span+'fr)';
        }).join(' ');
        grid.append(row);
      }
      steps.forEach((step,i)=>{
        const {symbol,count}=step;
        if (!custom && i%sub===0) grid.append(document.createElement('div'));
        const button=document.createElement('button');
        button.dataset.cell=i;
        button.dataset.symbol=symbol;
        const length=Math.round(((steps[i+1]?.beat ?? beats)-step.beat)*12);
        const desc=(actions[symbol] || '拨弦')+(step.strings?' '+step.strings.join('、')+' 弦':'');
        const unit=signature.endsWith('/8')?' 大拍':' 拍';
        const span=spans.find(s=>s.start===Math.round(step.beat*12));
        const held=symbol!=='·' && span?.ticks>length ? '，本次占 '+GuitarTab.beatLabel(span.ticks)+unit : '';
        button.title='第 '+(i+1)+' 格，'+desc+'，格长 '+GuitarTab.beatLabel(length)+unit+held;
        button.setAttribute('aria-label',button.title);
        const number=document.createElement('span'), icon=document.createElement('b');
        number.textContent=count;
        icon.textContent=R.stepLabel(step);
        if (icon.textContent.length>2) icon.className='long';
        button.append(number,icon);
        button.onclick=()=>{
          if (page!==model.page) setPage(page);
          if (palette.dataset.mode==='time') editTime(i,tool);
          else changeSteps(model.bars[page].map((s,j)=>i===j?{beat:s.beat,symbol:symbol===tool?'·':tool}:s));
          grid.querySelector('[data-cell="'+i+'"]')?.focus({preventScroll:true});
        };
        grid.lastElementChild.append(button);
      });
      el('Repeat').disabled=beats%2!==0;
      el('Clear').disabled=!R.hits(steps);
    }
    function render() {
      const pattern=patternFor();
      meter.value=model.signature;
      source.value=model.source;
      if (source.value!==model.source) fillTemplates();
      title.value=model.title;
      showGrid(pattern,model.page);
      const two=model.bars.length===2;
      el('Timing').textContent=R.timingText(pattern);
      el('Short').title=two?'保持 BPM，把两小节压成一小节':'保持 BPM，在一小节内弹两遍';
      el('Long').title=two?'已是两小节，无法再加倍':'保持 BPM，把一小节展开为两小节';
      el('Long').disabled=two;
      el('Undo').disabled=!undo.length;
      el('Redo').disabled=!redo.length;
      confirm.hidden=true;
      updateSave();
      if (origin==='home' && defaultChords) chordInput.value=model.source==='25'?'Em:2 C:2':
        ['41','42','43'].includes(model.source)?'G':'C G Am F';
      tab.set(pattern,chordInput.value);
      if (!playing) {tab.show(model.page,null); info();}
    }
    function apply(next) {
      const restart=playing && (next.signature!==model.signature || next.bars.length!==model.bars.length ||
        next.bars.some((b,i)=>b.length!==model.bars[i].length) ||
        (origin==='home' && defaultChords && next.source!==model.source));
      if (restart) stop();
      model=next;
      render();
      if (restart && hasSound()) listen();
    }
    function changeSteps(steps){
      change({bars:model.bars.map((b,i)=>i===model.page?steps:b)});
    }
    function editTime(index,op){
      const cells=model.bars[model.page].map(s=>({tick:Math.round(s.beat*12),action:R.gesture(s)}));
      const bar={duration:R.meters[model.signature],cells};
      const result=GuitarTab.timing(bar,cells[index],op);
      if(result.error){message.textContent=result.error;return;}
      const apply=()=>changeSteps(result.cells.map(c=>({beat:c.tick/12,...c.action})));
      if(result.removed?.length && JSON.stringify(result.removed[0].action)!==JSON.stringify(cells[index].action))
        ask('合并后只保留前一格的弹法。','合并',apply);
      else apply();
    }
    function change(patch) {
      undo.push(model);
      if (undo.length > 100) undo.shift();
      redo.length = 0;
      apply({...model,...patch});
    }
    function restore(from, to) {
      if (!from.length) return;
      to.push(model);
      apply(from.pop());
    }
    el('Undo').onclick = () => restore(undo,redo);
    el('Redo').onclick = () => restore(redo,undo);
    function scale(factor) {
      let bars;
      try { bars=R.scaleTime(model.signature,model.bars,factor); }
      catch(error) {message.textContent=error.message; return;}
      const match=model.source && !R.byId(model.source).custom && R.list.find(p=>
        p.signature===model.signature && R.frames(p).length===bars.length &&
        R.frames(p).every((steps,i)=>R.sameSteps(steps,bars[i])));
      change({bars,page:0,exact:true,source:match?String(match.id):model.source});
    }
    el('Short').onclick=()=>scale(.5);
    el('Long').onclick=()=>scale(2);
    el('Bar1').onclick=()=>setPage(0);
    el('Bar2').onclick=()=>{
      if (model.bars.length===2) return setPage(1);
      change({bars:[model.bars[0],model.bars[0].slice()],page:1});
    };
    el('RemoveBar').onclick=()=>ask('只保留第 1 小节，移除第 2 小节吗？','移除',()=>{
      change({bars:[model.bars[0]],page:0});
    });
    el('Clear').onclick=()=>changeSteps(model.bars[model.page].map(({beat})=>({beat,symbol:'·'})));
    el('Repeat').onclick=()=>{
      const half=R.meters[model.signature]/2;
      const first=model.bars[model.page].filter(step=>step.beat<half);
      changeSteps(first.concat(first.map(s=>({...s,beat:s.beat+half}))));
    };
    title.oninput=()=>{model={...model,title:title.value}; updateSave();};
    function fromTemplate(pattern) {
      const signature=pattern?.signature || '4/4';
      let bars=pattern ? R.frames(pattern).map(steps=>steps.map(s=>({beat:Math.round(s.beat*12)/12,...R.gesture(s)}))) :
        [Array.from({length:8},(_,i)=>({beat:i/2,symbol:'·'}))];
      // The swing preset has a silent middle triplet in every beat.
      if (pattern?.id===9) bars=[Array.from({length:12},(_,i)=>({
        beat:i/3,symbol:bars[0].find(s=>Math.round(s.beat*12)===i*4)?.symbol || '·'
      }))];
      return {source:pattern?String(pattern.id):'',title:pattern?.custom?pattern.title:nextName,
        signature,bars,page:0,exact:!!pattern?.frames};
    }
    source.onchange=()=>{
      const next=fromTemplate(source.value===''?null:R.byId(source.value));
      change(next);
      selectTool(strums(next.bars) || !source.value?'strum':'pick');
    };
    function resize(signature,divisions) {
      // A subdivision change is local. Meter changes affect the whole cycle.
      const whole=signature!==model.signature;
      const bars=model.bars.map((steps,page)=>{
        if(!whole && page!==model.page)return steps;
        const ticks=GuitarTab.ticks;
        const result=Array.from({length:R.meters[signature]*divisions},(_,i)=>({beat:i/divisions,symbol:'·'}));
        const attacks=steps.filter(s=>s.symbol!=='·');
        const exact=s=>ticks(s.beat)%(12/divisions)===0;
        attacks.sort((a,b)=>Number(exact(b))-Number(exact(a)));
        for (const note of attacks) {
          const slots=result.filter(s=>s.symbol==='·' && Math.floor(s.beat)===Math.floor(note.beat));
          slots.sort((a,b)=>Math.abs(ticks(a.beat)-ticks(note.beat))-Math.abs(ticks(b.beat)-ticks(note.beat)) || b.beat-a.beat);
          if (slots.length) Object.assign(slots[0],R.gesture(note));
        }
        return result;
      });
      const points=cycle=>cycle.map(steps=>steps.filter(s=>s.symbol!=='·').map(s=>GuitarTab.ticks(s.beat)));
      const warning=R.gridWarning(points(model.bars),points(bars));
      const apply=()=>change({signature,bars});
      if (warning){
        render();
        ask('调整后会'+warning+'，继续吗？','调整',apply);
      } else apply();
    }
    meter.onchange=()=>resize(meter.value,meter.value.endsWith('/8')?3:
      model.signature.endsWith('/8')?2:Number(division.value)||2);
    division.onchange=()=>resize(model.signature,Number(division.value));
    function info() {
      const base=R.byId(model.source);
      const example=model.source && base.signature===model.signature && R.frames(base).length===model.bars.length &&
        R.frames(base).every((steps,i)=>R.sameSteps(steps,model.bars[i])) && base.hint;
      const help=model.bars.length===2 ? '两小节循环，默认每个和弦占一小节。' : '默认每个和弦一小节，写成 Em:2 C:2 就是各两拍。';
      el('Info').textContent=(capo?'变调夹 '+capo+' 品 · ':'')+(example || help);
    }
    function listen() {
      if (!hasSound()) {message.textContent = '先在拍格中加一个动作。'; return;}
      const bpm = Math.max(20,Math.min(300,Math.round(Number(tempo.value) || 90)));
      tempo.value = bpm;
      const beats = R.meters[model.signature];
      const progression = chordInput.value;
      let bars, lastBars, activeChange,pattern;
      function prepare() {
        pattern=patternFor();
        bars = GuitarArranger.chordBars(progression,pattern,chord,capo,bpm);
        lastBars=model.bars;
      }
      try { prepare(); } catch (error) {message.textContent = error.message;chordInput.focus();return;}
      play({tempo:bpm, meter:beats, loop:{
        bindClick(set) {
          setClick=set;
          setClick(ticking());
        },
        onStart() {
          playing = true;
          preview.setAttribute('aria-pressed','true');
          preview.textContent = '■ 停止';
          updateSave();
        },
        onStop() {
          playing = false;
          setClick=null;
          tab.show(model.page,null);
          showGrid(patternFor(),model.page);
          preview.setAttribute('aria-pressed','false');
          preview.textContent = '▶ 循环试听';
          grid.querySelector('.current')?.classList.remove('current');
          current = -1;
          info();
        },
        onError(text) {message.textContent = text;},
        bar(index) {
          if (lastBars!==model.bars) prepare();
          return bars[index%bars.length];
        },
        onBeat(bar, beat) {
          const page=bar%R.frames(pattern).length;
          const index=R.stepsAt(pattern,page).findLastIndex(s=>s.beat<=beat+1e-7);
          if (page!==model.page) showGrid(pattern,page);
          const active = bars[bar%bars.length].changes.findLast(c => c.beat <= beat);
          const marker=bar+'-'+index+'-'+Math.floor(beat);
          if (current===marker && active===activeChange) return;
          activeChange = active;
          tab.show(bar,beat);
          current=marker;
          el('Length').textContent='第 '+(page*beats+Math.floor(beat)+1)+' / '+R.measureLabel(pattern.signature,R.frames(pattern).length);
          grid.querySelector('.current')?.classList.remove('current');
          grid.querySelector('[data-cell="' + index + '"]')?.classList.add('current');
          el('Info').textContent = active.name + '　·　第 ' + (bar+1) + ' 小节　·　修改在下一小节生效';
        }
      }});
    }
    preview.onclick = () => playing ? stop() : listen();
    chordInput.oninput = () => {
      defaultChords = false;
      tab.set(patternFor(),chordInput.value);
      if (!playing) tab.show(model.page,null);
    };
    tempo.onchange = chordInput.onchange = () => { if (playing) {stop(); listen();} };

    function ask(text, label, action) {
      if (playing) stop();
      confirm.querySelector('span').textContent = text;
      el('Ok').textContent = label;
      el('Ok').onclick = () => {confirm.hidden = true; action();};
      confirm.hidden = false;
      el('Cancel').focus();
    }
    el('Cancel').onclick = () => {confirm.hidden = true; el('Close').focus();};
    function close() {
      if (playing) stop();
      dialog.close();
    }
    function requestClose() {
      if (!confirm.hidden) {confirm.hidden = true; return;}
      const original = fromTemplate(model.source === '' ? null : R.byId(model.source));
      if (model.title !== original.title || JSON.stringify(model.bars)!==JSON.stringify(original.bars) || model.signature !== original.signature) {
        ask('放弃未保存的节奏吗？','放弃',close);
      } else close();
    }
    el('Close').onclick = () => {showLibrary(false);requestClose();};
    dialog.oncancel = event => {
      event.preventDefault();
      if (libraryPanel.hidden) requestClose();
      else {showLibrary(false);libraryToggle.focus();}
    };
    el('Delete').onclick = () => {
      const p = R.byId(model.source);
      if (!p.custom) return;
      ask('从我的节奏移除「' + p.title + '」？已存曲谱不受影响。','移除',() => {
        try {R.save(null,p.id);} catch (error) {message.textContent = error.message;return;}
        close();
        onChange(origin,null,sectionIndex);
      });
    };
    el('Save').onclick = () => {
      const pattern=patternFor(title.value);
      if (!pattern) {message.textContent = '请输入节奏名称，避开竖线、方括号和花括号。';title.focus();return;}
      if (!hasSound()) {message.textContent = '至少添加一个扫弦或拨弦动作。';return;}
      const previous = R.byId(model.source);
      try {R.save(pattern,previous.custom && previous.name === pattern.name ? previous.id : null);}
      catch (error) {message.textContent = error.message;return;}
      close();
      onChange(origin,pattern,sectionIndex);
    };
    dialog.onkeydown = event => {
      if (!(event.ctrlKey || event.metaKey) || event.isComposing) return;
      const key = event.key.toLowerCase();
      if (!libraryPanel.hidden) {
        if (key === 's') {event.preventDefault();el('ExportLibrary').click();}
        return;
      }
      if (key === 's') {event.preventDefault(); el('Save').click(); return;}
      if (event.target.matches('input')) return;
      if (key === 'z' || key === 'y') {
        event.preventDefault();
        el(key === 'y' || event.shiftKey ? 'Redo' : 'Undo').click();
      }
    };
    return {
      refreshLibrary,
      isOpen:() => dialog.open,
      open(context, initial, settings) {
        origin = context;
        sectionIndex = settings.sectionIndex;
        defaultChords = true;
        capo = Number(settings.capo || 0);
        tempo.value = settings.tempo || 90;
        chordInput.value = settings.chords || 'C G Am F';
        undo.length = redo.length = 0;
        nextName = nextTitle(R.library());
        model = fromTemplate(initial);
        showLibrary(false);
        fillTemplates();
        selectTool(initial && !strums(model.bars) ? 'pick' : 'strum');
        render();
        dialog.showModal();
        dialog.querySelector('.rw-body').scrollTop = 0;
      }
    };
  }
  return {mount};
})();
