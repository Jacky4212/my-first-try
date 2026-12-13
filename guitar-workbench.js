'use strict';

const GuitarWorkbench = (() => {
  const palettes = {
    strum: { '↓':'下扫', '↑':'上扫', '⇓':'扫低弦', '×':'切音', '·':'空挥' },
    pick: { '低':'低音', '交':'交替低音', '1':'一弦', '2':'二弦', '3':'三弦', '4':'四弦', '5':'五弦', '6':'六弦' },
    pinch: { '双':'一、二弦', '对':'二、三弦', '齐':'低音和二、三弦', '捏':'低音和一、二弦', '合':'全部发声弦' }
  };
  const actions = {...palettes.strum, ...palettes.pick, ...palettes.pinch};
  const R = GuitarRhythms;

  function mount({chord, play, stop, onChange}) {
    const dialog = document.getElementById('rhythmWorkbench');
    const el = id => document.getElementById('rw' + id);
    const grid = el('Grid'), palette = el('Palette'), source = el('Template');
    const meter = el('Meter'), division = el('Division'), title = el('Name');
    const tempo = el('Tempo'), chordInput = el('Chords'), preview = el('Play');
    const message = el('Status'), confirm = el('Confirm');
    const undo = [], redo = [];
    let model, origin, sectionIndex, capo, tool, playing, current, nextName, defaultChords;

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
        icon.textContent = key;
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
        icon.textContent = symbol;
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
          current = bar*count + index;
          grid.querySelector('.current')?.classList.remove('current');
          grid.querySelector('[data-cell="' + index + '"]')?.classList.add('current');
          el('Info').textContent = active.name + '　·　第 ' + (bar+1) + ' 小节　·　修改在下一小节生效';
        }
      }});
    }
    preview.onclick = () => playing ? stop() : listen();
    chordInput.oninput = () => {defaultChords = false;};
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
    el('Close').onclick = requestClose;
    dialog.oncancel = event => {event.preventDefault(); requestClose();};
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
      if (key === 's') {event.preventDefault(); el('Save').click(); return;}
      if (event.target.matches('input')) return;
      if (key === 'z' || key === 'y') {
        event.preventDefault();
        el(key === 'y' || event.shiftKey ? 'Redo' : 'Undo').click();
      }
    };
    return {
      isOpen:() => dialog.open,
      open(context, initial, settings) {
        origin = context;
        sectionIndex = settings.sectionIndex;
        defaultChords = true;
        capo = Number(settings.capo || 0);
        tempo.value = settings.tempo || 90;
        chordInput.value = settings.chords || 'C G Am F';
        undo.length = redo.length = 0;
        const used = new Set(R.library().map(p => p.title));
        let n=1;
        while (used.has('我的节奏 ' + n)) n++;
        nextName = '我的节奏 ' + n;
        R.fill(source,initial);
        source.prepend(new Option('空白节奏',''));
        model = fromTemplate(initial);
        selectTool(initial && !/[↓↑⇓×]/.test(initial.symbols) ? 'pick' : 'strum');
        render();
        dialog.showModal();
        dialog.querySelector('.rw-body').scrollTop = 0;
      }
    };
  }
  return {mount};
})();
