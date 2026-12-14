'use strict';

const GuitarWorkbench = (() => {
  const palettes = {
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
      edit:slot=>grid.querySelector('[data-cell="'+slot+'"]')?.click()});
    let model, origin, sectionIndex, capo, tool, playing, current, nextName, defaultChords;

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
        score.textContent = p.steps.map((s,i) => (i && i%p.divisions===0 ? ' ' : '') + R.scoreSymbols(s.symbol)).join('');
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
      const symbols = mode === 'pick' ? ['低','交','1','2','3','4','5','6'] : Object.keys(options);
      for (const key of symbols) {
        const button = document.createElement('button');
        button.dataset.symbol = key;
        const icon = document.createElement('b');
        icon.textContent = R.scoreSymbols(key);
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
    function render() {
      const {signature, symbols} = model;
      const pattern = R.custom(signature, '试听', symbols);
      meter.value = signature;
      source.value = model.source;
      if (source.value !== model.source) fillTemplates();
      title.value = model.title;
      const choices = signature === '12/8' ? [[3,'3 格']]
        : signature === '6/8' ? [[3,'3 格'], [6,'6 格']]
        : [[2,'2 格 · 八分'],[3,'3 格 · 三连音'],[4,'4 格 · 十六分']];
      division.replaceChildren(...choices.map(([n, label]) => new Option(label,n)));
      division.value = pattern.divisions;
      division.disabled = choices.length === 1;
      grid.style.setProperty('--beats',pattern.meter);
      grid.style.setProperty('--sub',pattern.divisions);
      grid.dataset.beats = pattern.meter;
      grid.dataset.size = symbols.length;
      grid.replaceChildren();
      current = -1;
      pattern.steps.forEach(({symbol, count}, i) => {
        if (i % pattern.divisions === 0) grid.append(document.createElement('div'));
        const button = document.createElement('button');
        button.dataset.cell = i;
        button.dataset.symbol = symbol;
        button.setAttribute('aria-label','第 ' + (i+1) + ' 格，' + actions[symbol]);
        const number = document.createElement('span'), icon = document.createElement('b');
        number.textContent = count;
        icon.textContent = R.scoreSymbols(symbol);
        button.append(number, icon);
        button.onclick = () => {
          change({symbols:symbols.slice(0,i) + (symbol === tool ? '·' : tool) + symbols.slice(i+1)});
          grid.querySelector('[data-cell="' + i + '"]').focus({preventScroll:true});
        };
        grid.lastElementChild.append(button);
      });
      el('Undo').disabled = !undo.length;
      el('Redo').disabled = !redo.length;
      el('Repeat').disabled = pattern.meter % 2 !== 0;
      el('Clear').disabled = !/[^·]/.test(symbols);
      confirm.hidden = true;
      updateSave();
      if (origin === 'home' && defaultChords) chordInput.value = model.source === '25' ? 'Em:2 C:2' : 'C G Am F';
      tab.set(pattern,chordInput.value);
      if (!playing) info();
    }
    function apply(next) {
      const restart = playing && (next.signature !== model.signature || next.symbols.length !== model.symbols.length ||
        (origin === 'home' && defaultChords && next.source !== model.source));
      if (restart) stop();
      model = next;
      render();
      if (restart && /[^·]/.test(model.symbols)) listen();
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
    el('Clear').onclick = () => change({symbols:'·'.repeat(model.symbols.length)});
    el('Repeat').onclick = () => change({symbols:model.symbols.slice(0,model.symbols.length/2).repeat(2)});
    title.oninput = () => {model = {...model, title:title.value}; updateSave();};
    function fromTemplate(pattern) {
      return {
        source:pattern ? String(pattern.id) : '', title:pattern?.custom ? pattern.title : nextName,
        signature:pattern?.signature || '4/4',
        // The old swing preset is exactly a triplet with its middle slot empty.
        symbols:pattern?.id === 9 ? pattern.symbols.replace(/(.)(.)/gu,'$1·$2') : pattern?.symbols || '········'
      };
    }
    source.onchange = () => {
      const next = fromTemplate(source.value === '' ? null : R.byId(source.value));
      change(next);
      selectTool(/[↓↑⇓×]/.test(next.symbols) || !source.value ? 'strum' : 'pick');
    };
    // Keep downbeats in place when switching the time signature or grid.
    function resize(signature, divisions) {
      const old = model.symbols.length / R.meters[model.signature];
      const symbols = Array(R.meters[signature]*divisions).fill('·');
      Array.from(model.symbols).forEach((symbol,i) => {
        const index = Math.floor(i/old)*divisions + Math.min(divisions-1,Math.round((i%old)*divisions/old));
        if (index<symbols.length && symbols[index]==='·') symbols[index] = symbol;
      });
      change({signature, symbols:symbols.join('')});
    }
    meter.onchange = () => resize(meter.value,meter.value.endsWith('/8') ? 3 : model.signature.endsWith('/8') ? 2 : Number(division.value));
    division.onchange = () => resize(model.signature, Number(division.value));

    function info() {
      const base = R.byId(model.source);
      const example = model.source && base.symbols === model.symbols && base.signature === model.signature && base.hint;
      el('Info').textContent = (capo ? '变调夹 ' + capo + ' 品 · ' : '') + (example || '默认每个和弦一小节，写成 Em:2 C:2 就是各两拍。');
    }
    function listen() {
      if (!/[^·]/.test(model.symbols)) {message.textContent = '先在拍格中加一个动作。'; return;}
      const bpm = Math.max(20,Math.min(300,Math.round(Number(tempo.value) || 90)));
      tempo.value = bpm;
      const beats = R.meters[model.signature];
      const count = model.symbols.length;
      const progression = chordInput.value;
      let bars, lastSymbols, activeChange;
      function prepare() {
        const pattern = R.custom(model.signature,'试听',model.symbols);
        bars = GuitarArranger.chordBars(progression,pattern,chord,capo,bpm);
        lastSymbols = model.symbols;
      }
      try { prepare(); } catch (error) {message.textContent = error.message;chordInput.focus();return;}
      play({tempo:bpm, meter:beats, loop:{
        onStart() {
          playing = true;
          preview.setAttribute('aria-pressed','true');
          preview.textContent = '■ 停止';
          updateSave();
        },
        onStop() {
          playing = false;
          tab.stop();
          preview.setAttribute('aria-pressed','false');
          preview.textContent = '▶ 循环试听';
          grid.querySelector('.current')?.classList.remove('current');
          current = -1;
          info();
        },
        onError(text) {message.textContent = text;},
        bar(index) {
          if (lastSymbols !== model.symbols) prepare();
          return bars[index%bars.length];
        },
        onBeat(bar, beat) {
          const index = Math.min(count-1, Math.floor(beat * count / beats));
          const active = bars[bar%bars.length].changes.findLast(c => c.beat <= beat);
          if (current === bar*count + index && active === activeChange) return;
          activeChange = active;
          tab.show(bar,beat);
          current = bar*count + index;
          grid.querySelector('.current')?.classList.remove('current');
          grid.querySelector('[data-cell="' + index + '"]')?.classList.add('current');
          el('Info').textContent = active.name + '　·　第 ' + (bar+1) + ' 小节　·　修改在下一小节生效';
        }
      }});
    }
    preview.onclick = () => playing ? stop() : listen();
    chordInput.oninput = () => {
      defaultChords = false;
      tab.set(R.custom(model.signature,'试听',model.symbols),chordInput.value);
    };
    tempo.onchange = chordInput.onchange = () => { if (playing) {stop(); listen();} };

    function ask(text, label, action) {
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
      if (model.title !== original.title || model.symbols !== original.symbols || model.signature !== original.signature) {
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
      const pattern = R.custom(model.signature,title.value,model.symbols);
      if (!pattern) {message.textContent = '请输入节奏名称，避开竖线、方括号和花括号。';title.focus();return;}
      if (!/[^·]/.test(model.symbols)) {message.textContent = '至少添加一个扫弦或拨弦动作。';return;}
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
        selectTool(initial && !/[↓↑⇓×]/.test(initial.symbols) ? 'pick' : 'strum');
        render();
        dialog.showModal();
        dialog.querySelector('.rw-body').scrollTop = 0;
      }
    };
  }
  return {mount};
})();
