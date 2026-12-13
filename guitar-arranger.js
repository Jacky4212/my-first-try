'use strict';

// Keep the source text as the saved format. Positions let a visual edit touch
// just its own chord or lyric, including in a hand-written ChordPro file.
const GuitarArranger = (() => {
  const sectionTypes = {
    sov:'verse', start_of_verse:'verse', soc:'chorus', start_of_chorus:'chorus',
    sob:'bridge', start_of_bridge:'bridge'
  };
  const sectionNames = {verse:'主歌', chorus:'副歌', bridge:'桥段'};
  const sectionChoices = ['前奏','主歌','预副歌','副歌','间奏','桥段','尾奏'];
  const durations = [0.25, 0.5, 1, 1.5, 2, 3, 4];

  function parse(source) {
    const meta = {}, sections = [];
    let current, offset = 0;
    function section(start, label = '', type = 'verse', body = start) {
      current = {type, label, start, body, end:body, lines:[]};
      sections.push(current);
    }
    for (const line of source.split('\n')) {
      const start = offset, end = start + line.length;
      offset = end + 1;
      const directive = line.trim().match(/^\{([a-z_]+)(?::\s*(.*))?\}$/i);
      if (directive) {
        const key = directive[1].toLowerCase(), value = (directive[2] || '').trim();
        if (Object.hasOwn(sectionTypes, key)) {
          const type = sectionTypes[key];
          section(start, value || sectionNames[type], type, Math.min(offset, source.length));
        } else if (/^(end_of_(verse|bridge|chorus)|eo[vbc])$/.test(key)) {
          if (current) current.close = {start, end};
          current = null;
        } else if (key === 'rhythm' || key === 'comment' || key === 'c') {
          if (!current) section(start);
          if (key === 'rhythm') current.style = {start, end, value};
          else current.lines.push({type:'comment', text:value, start, end});
          current.end = end;
        } else {
          meta[key] = value;
        }
        continue;
      }
      if (!line.trim()) {
        if (current) current.lines.push({type:'blank', start, end});
        continue;
      }
      if (!current) section(start);
      const segments = [];
      let cursor = 0;
      for (const match of line.matchAll(/\[([^\]]+)\]/g)) {
        if (match.index > cursor) addText(cursor, match.index);
        const token = match[1].trim();
        const duration = token.match(/^([^@].*?):(0\.25|0\.5|1|1\.5|2|3|4)$/);
        cursor = match.index + match[0].length;
        segments.push({
          start:start + match.index, textAt:start + cursor, end:start + cursor,
          chord:duration ? duration[1] : token, length:duration ? Number(duration[2]) : null, text:''
        });
      }
      function addText(from, to) {
        if (!segments.length) segments.push({start, textAt:start, chord:null});
        const segment = segments.at(-1);
        segment.text = line.slice(from, to);
        segment.end = start + to;
      }
      if (cursor < line.length) addText(cursor, line.length);
      current.lines.push({type:'chordline', segments, start, end});
      current.end = end;
    }
    return {meta, sections};
  }

  function timeline(score, defaultPattern) {
    const items = [];
    let elapsed = 0, bar = 1;
    score.sections.forEach((section, index) => {
      const pattern = GuitarRhythms.byName(section.style?.value) || defaultPattern;
      section.pattern = pattern;
      section.items = [];
      const sectionStart = elapsed;
      for (const line of section.lines) {
        for (const segment of line.segments || []) {
          if (!segment.chord) continue;
          const single = GuitarParts.eventToken(segment.chord);
          const duration = single?.duration ?? segment.length ?? pattern.meter;
          Object.assign(segment, {
            single, duration, pattern, section:index, index:items.length, beat:elapsed,
            phase:(elapsed - sectionStart) % pattern.meter,
            bar:bar + Math.floor((elapsed - sectionStart) / pattern.meter)
          });
          if (!single) segment.strokes = strokesFor(segment);
          items.push(segment);
          section.items.push(segment);
          elapsed += duration;
        }
      }
      bar += Math.ceil((elapsed - sectionStart) / pattern.meter);
    });
    return {items, beats:elapsed};
  }

  // A short chord can start in the middle of a pattern. If every subdivision
  // in its window is silent, mark the change with a bass note or downstroke.
  function strokesFor(item) {
    const {steps, meter} = item.pattern;
    if (!item.length) return steps;
    const strokes = [];
    for (let start = -item.phase; start < item.duration; start += meter) {
      const barEnd = Math.min(start + meter, item.duration);
      for (const step of steps) {
        const beat = start + step.beat;
        if (beat >= 0 && beat < item.duration) strokes.push({beat, symbol:step.symbol, barEnd});
      }
    }
    if (strokes.every(stroke => stroke.symbol === '·')) {
      const strum = steps.some(s => '↓↑⇓'.includes(s.symbol));
      return [{beat:0, symbol:strum ? '↓' : '低'}];
    }
    return strokes;
  }

  function notesFor(item, shape, capo, tempo) {
    if (item.single) {
      return item.single.rest ? [] : [{
        pitch:item.single.pitch + capo, string:0, beat:0, duration:item.duration, velocity:90
      }];
    }
    return GuitarParts.strokeNotes(item.strokes, item.duration, shape, capo, tempo);
  }

  // Use the same chord durations as a draft for both kinds of audition.
  // In particular "Em:2 C:2" changes the bass halfway through a 4/4 bar.
  function chordBars(text, pattern, chord, capo, tempo) {
    const tokens = text.trim().split(/[\s,，|｜]+/).filter(Boolean);
    if (!tokens.length) throw new Error('请填入试听和弦，例如 C G Am F。');
    const invalid = tokens.find(name => /[\[\]{}@]/.test(name));
    if (invalid) throw new Error('无法识别和弦 ' + invalid);
    const track = timeline(parse('[' + tokens.join('][') + ']'), pattern);
    const bars = Array.from({length:Math.ceil(track.beats / pattern.meter)}, () => ({notes:[], changes:[]}));
    for (const item of track.items) {
      const shape = chord(item.chord);
      if (!shape) throw new Error('无法识别和弦 ' + item.chord);
      const first = Math.floor(item.beat / pattern.meter);
      for (let i = first; i * pattern.meter < item.beat + item.duration; i++) {
        bars[i].changes.push({beat:Math.max(0, item.beat - i * pattern.meter), name:item.chord});
      }
      for (const note of notesFor(item,shape.strings,capo,tempo)) {
        const absolute = item.beat + note.beat;
        const i = Math.floor(absolute / pattern.meter);
        note.beat = absolute - i * pattern.meter;
        bars[i].notes.push(note);
      }
    }
    return bars;
  }

  function mount({chord, drawDiagram, onEdit, onPlay, onStop, onHear, isPlaying, onWorkbench}) {
    const byId = id => document.getElementById(id);
    const source = byId('ctEText'), sheet = byId('arrSheet'), scroll = byId('arrScroll');
    const selection = byId('arrSelection'), target = byId('arrTarget');
    const style = byId('ctPattern'), status = byId('ctAudioStatus');
    const layout = byId('ctEView'), paste = byId('arrPaste'), options = byId('arrOptions');
    const undo = [], redo = [];
    let score, track, activeSection, selected, anchor, insertAt, view, tool;
    let playing = -1, lastSource, textGroup, lastMark, dragging;

    function el(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function button(text, action, className, label) {
      const b = el('button', className, text);
      b.type = 'button';
      b.onclick = action;
      if (label) {
        b.title = label;
        b.setAttribute('aria-label', label);
      }
      return b;
    }
    function choice(label, entries, value, change) {
      const menu = el('select');
      menu.setAttribute('aria-label', label);
      for (const [key, name] of entries) menu.add(new Option(name, key));
      menu.value = value;
      menu.onchange = () => change(menu.value);
      return menu;
    }
    function read() {
      lastSource = source.value;
      score = parse(lastSource);
      if (!score.sections.length) {
        const end = lastSource.length;
        score.sections.push({label:'', type:'verse', start:end, body:end, end, lines:[]});
      }
      activeSection = Math.min(activeSection, score.sections.length - 1);
      track = timeline(score, GuitarRhythms.byId(style.value));
    }
    function clearTarget() {
      selected = anchor = insertAt = null;
      sheet.classList.remove('moving-chord');
      if (!isPlaying()) status.textContent = '';
    }
    function historyState() {
      byId('arrUndo').disabled = !undo.length;
      byId('arrRedo').disabled = !redo.length;
    }
    function remember(group) {
      if (!group || group !== textGroup) {
        undo.push({text:lastSource, section:activeSection});
        if (undo.length > 100) undo.shift();
      }
      redo.length = 0;
      textGroup = group;
      historyState();
    }
    function restore(from, to) {
      if (!from.length) return;
      onStop();
      to.push({text:lastSource, section:activeSection});
      const state = from.pop();
      source.value = state.text;
      activeSection = state.section;
      clearTarget();
      textGroup = null;
      render();
      onEdit();
    }
    byId('arrUndo').onclick = () => restore(undo, redo);
    byId('arrRedo').onclick = () => restore(redo, undo);

    function edit(start, end, text, {section = activeSection, select = null, focusEnd = false} = {}) {
      onStop();
      remember();
      source.value = source.value.slice(0, start) + text + source.value.slice(end);
      clearTarget();
      activeSection = section;
      selected = select;
      status.textContent = '';
      render();
      onEdit();
      if (focusEnd) reveal(sheet.querySelector('.arr-section.active .arr-section-actions'));
    }
    function reveal(node) {
      if (!node || !node.getClientRects().length) return;
      const rect = node.getBoundingClientRect(), viewport = scroll.getBoundingClientRect();
      if (rect.bottom > viewport.bottom || rect.top < viewport.top) node.scrollIntoView({block:'nearest'});
    }
    function appendLines(text) {
      const at = score.sections[activeSection].end;
      const newline = at && source.value[at-1] !== '\n' ? '\n' : '';
      const suffix = at < source.value.length && source.value[at] !== '\n' ? '\n' : '';
      edit(at, at, newline + text + suffix, {focusEnd:true});
    }
    function header(name) {
      const type = name === '副歌' ? 'chorus' : name === '桥段' ? 'bridge' : 'verse';
      return '{start_of_' + type + ': ' + name + '}';
    }
    function addSection(index, copy) {
      activeSection = index;
      const sec = score.sections[index];
      const name = copy ? sec.label || '主歌' : (sec.label === '副歌' ? '主歌' : '副歌');
      const body = copy ? source.value.slice(sec.body, sec.end) : '';
      const next = index + 1;
      // Insert beyond an explicit end directive, if present in an imported song.
      const at = sec.close?.end ?? sec.end;
      const prefix = at && source.value[at-1] !== '\n' ? '\n' : '';
      edit(at, at, prefix + header(name) + '\n' + body, {section:next});
      reveal(sheet.querySelector('.arr-section.active .arr-section-head'));
    }
    function rename(index, name) {
      const sec = score.sections[index];
      const newline = sec.start && source.value[sec.start-1] !== '\n' ? '\n' : '';
      const opening = sec.close ? '{start_of_' + sec.type + ': ' + name + '}' : header(name);
      edit(sec.start, sec.body, newline + opening + '\n', {section:index});
    }
    function changeStyle(index, value) {
      const sec = score.sections[index];
      const at = sec.style?.start ?? sec.body;
      const end = sec.style ? sec.style.end + (source.value[sec.style.end] === '\n' ? 1 : 0) : at;
      const prefix = at && source.value[at-1] !== '\n' ? '\n' : '';
      edit(at, end, value ? prefix + '{rhythm: ' + value + '}\n' : '', {section:index});
    }

    function addTokens(tokens) {
      const item = track.items[selected];
      const sec = score.sections[activeSection];
      const at = anchor?.position ?? insertAt ?? item?.start ?? sec.end;
      const end = item?.textAt ?? at;
      const single = GuitarParts.eventToken(tokens[0]);
      if (item?.length && !single) tokens[0] += ':' + item.length;
      const lastLine = sec.lines.find(line => line.end === sec.end && line.segments);
      const endOfSection = !item && !anchor && insertAt === null;
      const wrap = endOfSection && (!lastLine || lastLine.segments.length >= 4 || tokens.length > 1 || lastLine.segments.at(-1).text);
      const prefix = wrap && at && source.value[at-1] !== '\n' ? '\n' : '';
      const suffix = endOfSection && at < source.value.length && source.value[at] !== '\n' ? '\n' : '';
      const text = tokens.map(token => '[' + token + ']').join('');
      edit(at, end, prefix + text + suffix, {focusEnd:endOfSection});
      if (view === 'lyrics') reveal(sheet.querySelector('[data-at="' + (at+prefix.length+text.length) + '"]'));
      if (tokens.length === 1 && byId('arrMonitor').checked) onHear(single, chord(tokens[0].split(':')[0]));
    }

    function setView(name) {
      view = name;
      clearTarget();
      textGroup = null;
      layout.dataset.view = name;
      for (const b of byId('arrViews').children) b.setAttribute('aria-pressed', b.dataset.view === name);
      byId('arrSource').hidden = name !== 'source';
      sheet.hidden = name === 'source';
      scroll.scrollTop = 0;
      render();
      if (name === 'source') source.focus();
    }
    for (const b of byId('arrViews').children) b.onclick = () => setView(b.dataset.view);

    const paletteToggle = byId('arrPaletteToggle');
    function setPalette(open) {
      layout.classList.toggle('tools-folded', !open);
      byId('arrPalette').hidden = !open;
      const label = open ? '收起工具' : '展开工具';
      paletteToggle.setAttribute('aria-expanded', String(open));
      paletteToggle.setAttribute('aria-label', label);
      paletteToggle.title = label;
      paletteToggle.querySelector('span').textContent = label;
    }
    paletteToggle.onclick = () => {
      setPalette(layout.classList.contains('tools-folded'));
      reveal(lastMark || sheet.querySelector('.chosen'));
    };
    function setTool(name) {
      tool = name;
      for (const b of byId('arrInstruments').children) b.setAttribute('aria-pressed', b.dataset.tool === name);
      byId('arrPads').hidden = name !== 'pads';
      byId('arrLibrary').hidden = name !== 'library';
      byId('arrNotes').hidden = name !== 'notes';
      layout.querySelector('.arr-palette-body').scrollTop = 0;
    }
    for (const b of byId('arrInstruments').children) b.onclick = () => setTool(b.dataset.tool);
    function choose(item) {
      if (isPlaying()) {
        onPlay(item.index);
        return;
      }
      const same = selected === item.index;
      clearTarget();
      activeSection = item.section;
      if (!same) {
        selected = item.index;
        if (byId('arrMonitor').checked) onHear(item.single, item.single ? null : chord(item.chord));
        if (item.single) {
          setTool('notes');
          byId('ctLength').value = item.duration;
          if (!item.single.rest) {
            byId('arrOctave').value = Math.floor(item.single.pitch/12) - 1;
            renderKeys();
          }
        } else {
          if (tool === 'notes') setTool('pads');
          custom.value = item.chord;
          syncCustom();
        }
      }
      refreshTarget();
      reveal(sheet.querySelector('.chosen'));
    }

    function move(item, destination) {
      if (destination === item.index || track.items[destination]?.section !== item.section) return;
      const first = Math.min(item.index, destination), last = Math.max(item.index, destination);
      const slots = track.items.slice(first, last + 1);
      const raw = source.value;
      const pieces = slots.map(slot => raw.slice(slot.start, slot.end));
      pieces.splice(destination - first, 0, pieces.splice(item.index - first, 1)[0]);
      const replacement = slots.map((slot, i) => {
        const spacer = i ? raw.slice(slots[i-1].end, slot.start) : '';
        return spacer + pieces[i];
      }).join('');
      edit(slots[0].start, slots.at(-1).end, replacement, {select:destination, section:item.section});
      reveal(sheet.querySelector('.chosen'));
    }
    function refreshTarget() {
      const item = track.items[selected];
      for (const block of sheet.querySelectorAll('[data-item]')) {
        const active = Number(block.dataset.item) === selected;
        block.classList.toggle('chosen', active);
        (block.querySelector('.arr-hit') || block).setAttribute('aria-pressed', String(active));
      }
      for (const pad of byId('arrPads').children) {
        pad.classList.toggle('current', pad.getAttribute('aria-label') === item?.chord);
      }
      for (const glyph of sheet.querySelectorAll('[data-at]')) {
        glyph.classList.toggle('chosen', Number(glyph.dataset.at) === anchor?.position);
      }
      for (const section of sheet.querySelectorAll('.arr-section')) {
        section.classList.toggle('active', Number(section.dataset.section) === activeSection);
      }
      const tip = byId('arrTip');
      tip.hidden = !track.items.length || view !== 'blocks' || item || insertAt !== null;
      tip.textContent = window.innerWidth > 1080 ? '点选修改，拖动排序，播放时点选跳转' : '点和弦块可修改';
      const name = score.sections[activeSection].label || '主歌';
      target.replaceChildren();
      syncCustom();
      const hint = item ? '替换 ' + displayName(item) : anchor ? '给「' + anchor.word + '」配和弦' :
        insertAt !== null ? '在选中位置插入' : '添加到' + name;
      target.append(el('strong', '', hint));
      if (item || anchor || insertAt !== null) {
        target.append(button('取消', () => {clearTarget(); refreshTarget();}, 'arr-cancel'));
      }
      selection.hidden = !item;
      selection.replaceChildren();
      if (!item) return;
      const playable = button('从这里播', () => onPlay(item.index), 'arr-from');
      const after = button('插入', () => {
        clearTarget(); setPalette(true); insertAt = item.end; refreshTarget();
      }, '', '在此后插入');
      const copy = button('复制', () => {
        edit(item.end, item.end, source.value.slice(item.start, item.end), {select:item.index + 1});
        reveal(sheet.querySelector('.chosen'));
      });
      const remove = button('删除', () => edit(item.start, item.textAt, ''), 'arr-remove','删除音符，保留歌词');
      const prev = button('←', () => move(item, item.index - 1), '', '前移');
      const next = button('→', () => move(item, item.index + 1), '', '后移');
      prev.disabled = track.items[item.index - 1]?.section !== item.section;
      next.disabled = track.items[item.index + 1]?.section !== item.section;
      const lengths = durations.map(d => [d, d + ' 拍']);
      if (!item.single) lengths.unshift(['', '整小节']);
      const duration = choice('时值', lengths, item.single ? item.duration : item.length ?? '', value => {
        const token = item.single ? item.chord.split(':')[0] : item.chord;
        edit(item.start, item.textAt, '[' + token + (value ? ':' + value : '') + ']', {select:item.index});
      });
      if (view === 'lyrics') {
        const changeWord = button('移到别字', () => {
          target.querySelector('strong').textContent = '点新的歌词位置';
          sheet.classList.add('moving-chord');
        });
        selection.append(playable, duration, changeWord, remove);
      } else {
        selection.append(playable, duration, prev, next, copy, after, remove);
      }
    }

    function displayName(item) {
      if (item.single) return item.single.rest ? '休止' : item.chord.slice(1).split(':')[0];
      return item.chord;
    }
    function renderBlock(item) {
      const card = el('div', 'arr-block');
      card.dataset.item = item.index;
      if (item.single) card.classList.add(item.single.rest ? 'rest' : 'note');
      const label = displayName(item);
      const index = '第 ' + item.bar + ' 小节';
      const duration = item.duration + (item.pattern.signature.endsWith('/8') ? ' 大拍' : ' 拍');
      const trigger = button('', () => choose(track.items[item.index]), 'arr-hit', index + ' · ' + label + ' · ' + duration);
      trigger.draggable = true;
      trigger.ondragstart = event => {
        dragging = track.items[item.index];
        event.dataTransfer.setData('text/plain', label);
        event.dataTransfer.effectAllowed = 'move';
      };
      trigger.ondragend = () => { dragging = null; };
      card.ondragover = event => {
        if (dragging?.section !== item.section || dragging.index === item.index) return;
        event.preventDefault();
        card.classList.add('drop-here');
      };
      card.ondragleave = event => {
        if (!card.contains(event.relatedTarget)) card.classList.remove('drop-here');
      };
      card.ondrop = event => {
        if (!dragging) return;
        event.preventDefault();
        card.classList.remove('drop-here');
        move(dragging, item.index);
        dragging = null;
      };
      const head = el('span', 'arr-count');
      head.append(el('span','',index), el('span','',duration));
      trigger.append(head, el('strong', '', label));
      const grid = el('span', 'arr-strikes');
      if (!item.single) {
        grid.title = GuitarRhythms.describe(item.pattern);
        if (item.strokes.length > 8) {
          grid.classList.add('dense');
          const sub = item.pattern.divisions;
          grid.style.setProperty('--columns',item.strokes.length === 9 ? 3 : sub * Math.floor(8/sub));
        }
        for (const {symbol} of item.strokes) {
          grid.append(el('span', symbol === '·' ? 'silent' : '', symbol));
        }
      } else {
        grid.textContent = item.single.rest ? '休止' : '单音';
      }
      trigger.append(grid);
      const lyric = el('input', 'arr-lyric');
      lyric.value = item.text;
      lyric.placeholder = '填歌词';
      lyric.setAttribute('aria-label', '第 ' + (item.index + 1) + ' 个音的歌词');
      let textAt, textEnd;
      lyric.onfocus = () => {
        const current = track.items[item.index];
        textAt = current.textAt;
        textEnd = current.end;
        clearTarget();
        activeSection = item.section;
        refreshTarget();
      };
      lyric.oninput = () => {
        remember(lyric);
        source.value = source.value.slice(0, textAt) + lyric.value + source.value.slice(textEnd);
        textEnd = textAt + lyric.value.length;
        read();
        onEdit();
      };
      lyric.onblur = () => {
        textGroup = null;
        if (track.items[item.index]?.text !== lyric.value) render();
      };
      lyric.onkeydown = event => {
        if (event.key === 'Enter' && !event.isComposing) {
          const next = sheet.querySelector('[data-item="' + (item.index+1) + '"] input');
          if (next) next.focus();
          else lyric.blur();
        }
      };
      card.append(trigger, lyric);
      return card;
    }

    function renderWords(line, index) {
      const row = el('div', 'arr-word-row');
      for (const segment of line.segments) {
        let position = segment.textAt;
        const letters = Array.from(segment.text);
        if (!letters.length && segment.chord) letters.push('');
        letters.forEach((word, i) => {
          const assigned = !i && segment.chord;
          const at = position;
          const glyph = button('', () => {
            if (sheet.classList.contains('moving-chord')) {
              const from = track.items[selected];
              if (assigned) {
                if (from === segment) { clearTarget(); refreshTarget(); }
                else status.textContent = '请选择还没有和弦的字';
                return;
              }
              const raw = source.value, token = raw.slice(from.start, from.textAt);
              if (at < from.start) edit(at, from.textAt, token + raw.slice(at, from.start), {section:index});
              else edit(from.start, at, raw.slice(from.textAt, at) + token, {section:index});
              return;
            }
            if (assigned) return choose(segment);
            clearTarget(); setPalette(true); activeSection = index; anchor = {position:at, word};
            refreshTarget();
            reveal(glyph);
          }, 'arr-word', assigned ? displayName(segment) + ' ' + word : '给「' + word + '」配和弦');
          glyph.dataset.at = at;
          if (assigned) glyph.dataset.item = segment.index;
          glyph.append(el('b','',assigned ? displayName(segment) : ''), el('span','',word || '·'));
          row.append(glyph);
          position += word.length;
        });
      }
      row.append(button('改词', () => editWords(line, index), 'arr-edit-words'));
      return row;
    }

    function editWords(line, index) {
      const dialog = el('dialog','arr-line-dialog');
      const fields = el('form','arr-edit-line');
      fields.append(el('h2','','编辑本行歌词'));
      const inputs = line.segments.map(segment => {
        const label = el('label','',segment.chord ? displayName(segment) : '歌词');
        const input = el('input');
        input.value = segment.text;
        input.size = Math.min(24, Math.max(4, segment.text.length * 2));
        label.append(input);
        fields.append(label);
        return input;
      });
      const done = el('button','','完成');
      fields.append(done, button('取消', () => dialog.close()));
      fields.onsubmit = event => {
        event.preventDefault();
        const replacement = line.segments.map((segment, i) =>
          source.value.slice(segment.start, segment.textAt) + inputs[i].value
        ).join('');
        dialog.close();
        edit(line.start, line.end, replacement, {section:index});
      };
      dialog.append(fields);
      layout.append(dialog);
      dialog.onclose = () => dialog.remove();
      dialog.showModal();
      inputs[0].focus();
    }

    function pasteLyrics(index) {
      clearTarget();
      activeSection = index;
      refreshTarget();
      paste.showModal();
      byId('arrWords').focus();
    }
    byId('arrAddWords').onclick = event => {
      const field = byId('arrWords');
      if (!field.value.trim()) {
        event.preventDefault();
        field.focus();
        return;
      }
      const words = field.value.trim();
      field.value = '';
      const names = words.split(/[\s,，|｜]+/u).filter(Boolean);
      if (names.length && names.every(name => chord(name))) {
        setView('blocks');
        const rows = [];
        for (let i = 0; i < names.length; i += 4) {
          rows.push(names.slice(i,i+4).map(name => '[' + name + ']').join(''));
        }
        appendLines(rows.join('\n'));
      } else {
        setView('lyrics');
        appendLines(words);
        reveal(sheet.querySelector('.arr-section.active .arr-word-row:last-of-type'));
      }
    };
    function quickStart(index) {
      const box = el('div', 'arr-start');
      box.append(el('h2','','从一组和弦开始'), el('p','','点选一组加入四小节，也可以直接点和弦逐个添加。'));
      for (const names of [['C','G','Am','F'], ['G','D','Em','C'], ['Am','F','C','G']]) {
        const row = button('', () => {
          clearTarget(); activeSection = index;
          addTokens(names.slice());
        }, 'arr-progression', '加入 ' + names.join(' '));
        names.forEach(name => row.append(el('b','',name)));
        row.append(el('span','', '＋'));
        box.append(row);
      }
      box.append(button('粘贴歌词或和弦进行', () => pasteLyrics(index), 'arr-link'));
      return box;
    }
    function fillSectionMenu(select, selected) {
      GuitarRhythms.fill(select, selected, {inherit:true});
      select.options[0].after(new Option('＋ 自编本段节奏','compose'));
    }
    function renderSection(sec, index) {
      const node = el('section', 'arr-section');
      node.dataset.section = index;
      const top = el('div','arr-section-head');
      const names = Array.from(new Set([...sectionChoices, sec.label || '主歌']));
      const name = choice('段落名称', names.map(n => [n,n]), sec.label || '主歌', value => rename(index, value));
      name.className = 'arr-section-name';
      top.append(name);
      if (sec.items.length || sec.lines.some(line => line.segments)) {
        const pattern = el('select');
        pattern.setAttribute('aria-label', '本段节奏');
        pattern.className = 'arr-section-rhythm';
        fillSectionMenu(pattern, GuitarRhythms.byName(sec.style?.value));
        const previous = pattern.value;
        pattern.onchange = () => {
          if (pattern.value === 'compose') {
            pattern.value = previous;
            onWorkbench(index, sec);
            return;
          }
          const selected = GuitarRhythms.byId(pattern.value);
          changeStyle(index, pattern.value === '' ? '' : selected.custom ? selected.id : selected.name);
        };
        pattern.title = '本段节奏 · ' + sec.pattern.name;
        top.append(pattern, button('复制段落', () => addSection(index, true), 'arr-copy-section'));
      }
      node.append(top);
      if (!sec.lines.some(line => line.segments || line.type === 'comment')) {
        if (view === 'blocks') node.append(quickStart(index));
        else node.append(button('＋ 输入或粘贴歌词', () => pasteLyrics(index), 'arr-empty-lyrics'));
      } else if (view === 'lyrics') {
        for (const line of sec.lines) {
          if (line.segments) node.append(renderWords(line, index));
          else node.append(el('p', 'arr-comment', line.text || ''));
        }
      } else {
        let grid;
        for (const line of sec.lines) {
          if (line.type === 'comment' || line.segments?.[0]?.chord === null) {
            grid = null;
            const text = line.text || line.segments[0].text;
            if (line.type === 'comment') node.append(el('p', 'arr-comment', text));
            else node.append(button(text, () => {
              setView('lyrics');
              reveal(sheet.querySelector('[data-at="' + line.start + '"]'));
            }, 'arr-plain', '点字配和弦 · ' + text));
          }
          for (const item of line.segments || []) {
            if (!item.chord) continue;
            if (!grid) {
              grid = el('div', 'arr-grid');
              node.append(grid);
            }
            grid.append(renderBlock(item));
          }
        }
      }
      if (sec.lines.some(line => line.segments) || score.sections.length > 1) {
        const actions = el('div','arr-section-actions');
        if (sec.lines.some(line => line.segments)) actions.append(button('＋ 和弦组', () => {
          clearTarget(); activeSection = index; refreshTarget();
          const open = node.querySelector('.arr-start');
          if (open) {open.remove();return;}
          const picker = quickStart(index);
          actions.before(picker);
          reveal(picker);
        }, 'arr-add'));
        actions.append(button('粘贴歌词或和弦', () => pasteLyrics(index)));
        actions.append(button('＋ 新段落', () => addSection(index, false)));
        if (score.sections.length > 1 && !sec.items.length && !sec.lines.some(line => line.type !== 'blank')) {
          actions.append(button('移除空段', () => {
            edit(sec.start, sec.close?.end ?? sec.end, '', {section:Math.max(0,index-1)});
          }));
        }
        node.append(actions);
      }
      return node;
    }

    function render() {
      read();
      historyState();
      sheet.replaceChildren();
      if (view === 'lyrics' && score.sections.some(sec => sec.lines.length)) {
        sheet.append(el('p','arr-guide', '点歌词中的字，再选和弦。点已有和弦可以更换或删除。'));
      }
      if (view !== 'source') {
        score.sections.forEach((section, index) => sheet.append(renderSection(section, index)));
      }
      refreshTarget();
      lastMark = null;
      mark(playing);
    }

    const pads = byId('arrPads');
    for (const name of ['C','G','Am','F','Dm','Em','D','A','Cmaj7','G7','Am7','Bm']) {
      const pad = button('', () => addTokens([name]), 'arr-pad', name);
      const diagram = el('canvas');
      diagram.setAttribute('aria-hidden','true');
      drawDiagram(diagram, chord(name));
      pad.append(el('b','',name), diagram);
      pads.append(pad);
    }
    const custom = byId('ctChordName'), root = byId('arrRoot'), quality = byId('arrQuality'), bass = byId('arrBass');
    const insertChord = byId('ctInsertChord');
    bass.add(new Option('默认',''));
    for (const note of ['C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B']) {
      root.add(new Option(note, note));
      bass.add(new Option(note, note));
    }
    for (const suffix of ['','m','7','maj7','m7','sus2','sus4','add9','5','6','m6','9','dim','dim7','aug','m7b5']) {
      quality.add(new Option(suffix === 'm' ? '小三 m' : suffix || '大三', suffix));
    }
    function syncCustom() {
      const name = custom.value.trim();
      const def = chord(name);
      const parts = name.match(/^([A-G][b#]?)([^/]*)(?:\/(.+))?$/);
      if (parts && def) {
        root.value = parts[1]; quality.value = parts[2]; bass.value = parts[3] || '';
      }
      const diagram = byId('arrDiagram');
      diagram.style.visibility = def ? 'visible' : 'hidden';
      if (def) drawDiagram(diagram, def);
      insertChord.disabled = !def;
      custom.setAttribute('aria-invalid', String(!def));
      insertChord.textContent = def ? (selected === null ? '添加和弦' : '替换和弦') : '暂无可弹指法';
    }
    for (const sel of [root, quality, bass]) {
      sel.onchange = () => {
        custom.value = root.value + quality.value + (bass.value ? '/' + bass.value : '');
        syncCustom();
      };
    }
    custom.oninput = syncCustom;
    custom.onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing) insertChord.click();
    };
    insertChord.onclick = () => addTokens([custom.value.trim()]);
    const octave = byId('arrOctave'), length = byId('ctLength');
    for (let i = 2; i <= 6; i++) octave.add(new Option(i + ' 组', i));
    durations.forEach(d => length.add(new Option(d + ' 拍', d)));
    function addNote(name) {
      addTokens(['@' + name + ':' + length.value]);
    }
    function renderKeys() {
      const keys = byId('arrKeys');
      keys.replaceChildren();
      for (const name of GuitarParts.names) {
        const note = name + octave.value;
        const key = button(note, () => addNote(note), name.includes('#') ? 'sharp' : '');
        key.disabled = !GuitarParts.eventToken('@' + note);
        keys.append(key);
      }
    }
    octave.onchange = renderKeys;
    byId('arrRest').onclick = () => addNote('R');
    byId('ctMore').onclick = () => options.showModal();
    source.addEventListener('input', () => {
      onStop(); remember(source); read(); onEdit();
    });
    source.addEventListener('blur', () => {textGroup = null;});
    let lastStroke;
    function mark(index, localBeat = 0) {
      if (index !== playing || (!lastMark && index >= 0 && view !== 'source')) {
        if (lastMark) {
          lastMark.classList.remove('sounding');
          lastMark.removeAttribute('aria-current');
        }
        playing = index;
        lastMark = index < 0 ? null : sheet.querySelector('[data-item="' + index + '"]');
        if (lastMark) {
          lastMark.classList.add('sounding');
          lastMark.setAttribute('aria-current', 'true');
          reveal(lastMark);
        }
      }
      const steps = track?.items[index]?.strokes;
      const slot = steps?.findLastIndex(step => step.beat <= localBeat);
      const current = steps && view === 'blocks' && lastMark
        ? lastMark.querySelector('.arr-strikes')?.children[slot] : null;
      if (current !== lastStroke) {
        lastStroke?.classList.remove('current');
        current?.classList.add('current');
        lastStroke = current;
      }
    }
    function keyboard(event) {
      if (options.open || paste.open || event.isComposing) return;
      if (event.key === 'Escape' && (selected !== null || anchor || insertAt !== null)) {
        clearTarget();
        refreshTarget();
        event.preventDefault();
        return;
      }
      if (event.target.closest('input,textarea,select')) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
        event.preventDefault();
        if (key === 'y' || event.shiftKey) byId('arrRedo').click();
        else byId('arrUndo').click();
      } else if (key === 'delete' && selected !== null) {
        selection.querySelector('.arr-remove').click();
      }
    }

    return {
      open() {
        undo.length = redo.length = 0;
        activeSection = 0; playing = -1; textGroup = null;
        octave.value = '4'; length.value = '1'; custom.value = 'C';
        byId('arrWords').value = '';
        setPalette(true); setView('blocks'); setTool('pads'); syncCustom(); renderKeys();
      },
      refresh() {
        clearTarget(); render();
      },
      transpose(text) {
        onStop(); remember(); source.value = text;
        clearTarget(); render();
      },
      track:() => track, mark, keyboard, displayName,
      setSectionPattern(index, pattern) { changeStyle(index,pattern.id); },
      refreshRhythms() {
        for (const select of sheet.querySelectorAll('.arr-section-rhythm')) {
          fillSectionMenu(select,select.value === '' ? null : GuitarRhythms.byId(select.value));
        }
      },
      hasDialog:() => options.open || paste.open || !!layout.querySelector('dialog[open]')
    };
  }

  return {parse, timeline, notesFor, chordBars, mount};
})();
