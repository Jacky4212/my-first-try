// Shared transport for the sheet reader and arranger. All positions are in
// performed beats, so repeats and short sections have distinct seek targets.
var GuitarPlayer = (() => {
  const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
  function clock(beats, bpm) {
    const seconds = Math.max(0, Math.floor(beats * 60 / bpm + 1e-6));
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }
  function findBar(bars, beat) {
    let lo = 0, hi = bars.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].beat <= beat) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(0, lo - 1);
  }
  function sheetBars(numbers) {
    const seen = new Set();
    return numbers.map((n,i) => {
      const label = '第 ' + n + ' 小节' + (seen.has(n) ? ' · 反复' : '');
      seen.add(n);
      return {beat:i*4, label};
    });
  }
  function draftBars(items) {
    const bars = [];
    for (const item of items) {
      const start = Math.round((item.beat-item.phase)*12)/12;
      for (let at = start; at < item.beat + item.duration - 1e-8; at += item.pattern.meter) {
        if (!bars.length || bars.at(-1).beat < at) {
          bars.push({beat:at, label:'第 ' + (bars.length + 1) + ' 小节', section:item.section});
        }
      }
    }
    return bars;
  }
  function wrapBeat(beat, range) {
    return range && beat >= range.end
      ? range.start + (beat - range.start) % (range.end - range.start) : beat;
  }

  // Send a few seconds to Web Audio while the UI thread is free. Bound the
  // initial burst on fast scores to about eight beats of simultaneous strings.
  function lookahead(secondsPerBeat) {
    return clamp(8*secondsPerBeat,1.5,5);
  }

  // A loop reuses the same audio clock. The scheduler never closes the context
  // or waits for a UI frame at the join. Sustain is clipped to the chosen bars.
  function scheduler(queue, offset, range) {
    let cursor = 0, shift = 0, first = offset;
    const end = range?.end ?? Infinity;
    const span = range ? end - range.start : 0;
    return (minBeat, until, startVoice) => {
      if (!queue.length) return !range;
      if (span && minBeat > end + shift) {
        shift += Math.floor((minBeat - shift - range.start) / span) * span;
        first = range.start;
        cursor = 0;
      }
      do {
        while (cursor < queue.length) {
          const v = queue[cursor];
          if (v.beat >= end) break;
          const start = Math.max(first, v.beat);
          if (start + shift > until) return false;
          cursor++;
          if (start + shift < minBeat || start >= v.end) continue;
          startVoice(v, start + shift, start - v.beat);
        }
        if (!span) return true;
        shift += span;
        first = range.start;
        cursor = 0;
      } while (first + shift <= until);
      return false;
    };
  }

  function mount(root, actions) {
    const main = root.querySelector('.player-main');
    const title = main.getAttribute('aria-label');
    const svg = id => '<svg class="gi" aria-hidden="true"><use href="#gi-' + id + '"></use></svg>';
    const create = (tag, name, attrs = {}) => {
      const node = document.createElement(tag);
      node.className = name;
      for (const [key,value] of Object.entries(attrs)) node.setAttribute(key, value);
      return node;
    };
    function button(name, label, glyph) {
      const node = create('button', name, {type:'button', 'aria-label':label, title:label});
      node.innerHTML = svg(glyph);
      return node;
    }
    const keys = create('div','player-keys');
    const back = button('player-prev','上一小节','prev-bar');
    const next = button('player-next','下一小节','next-bar');
    keys.append(back, main, next);
    const time = create('div','player-time');
    const elapsed = button('player-home','回到开头','restart');
    const stamp = create('span','player-clock');
    elapsed.append(stamp);
    const track = create('div','player-track');
    const slider = create('input','player-scrub', {type:'range',min:0,step:'any', 'aria-label':title+'进度'});
    const duration = create('span','player-duration');
    const highlight = create('div','player-region');
    track.append(highlight,slider);
    time.append(elapsed,track,duration);
    const repeat = button('player-repeat','设置循环练习','repeat');
    repeat.setAttribute('aria-haspopup','dialog');
    const caption = create('span','player-repeat-name');
    repeat.append(caption);
    root.prepend(keys,time);
    root.append(repeat);
    let bars = [], total = 0, tempo = 90, beat = 0, range = null;
    let mode = '', scrub = null, lastBar = -1, painted = 0;
    function setMode(value) {
      if (mode === value) return;
      if (mode === 'playing' && painted !== beat) render(beat,true);
      mode = value;
      root.dataset.mode = value;
      const playing = mode === 'playing';
      const loading = mode === 'loading';
      const label = loading ? '取消加载' : playing ? '暂停' : mode === 'paused' ? '继续播放' : title;
      main.setAttribute('aria-label',label);
      main.title = label + '（空格键）';
      main.classList.toggle('active', playing || loading);
      main.innerHTML = svg(loading ? 'loading' : playing ? 'pause' : 'play');
    }
    function render(value, force = false) {
      beat = clamp(value,0,total);
      const index = findBar(bars,beat);
      // Keep the musical position exact. A long track only moves the thumb
      // a fraction of a pixel per frame, so avoid relayout for invisible steps.
      if (force || scrub || mode !== 'playing' || index !== lastBar ||
          Math.abs(beat-painted) >= Math.min(total/2048,tempo/600) || (beat===total && painted!==beat)) {
        painted = beat;
        if (!scrub) slider.value = beat;
        track.style.setProperty('--played', (total ? beat / total * 100 : 0) + '%');
      }
      const current = clock(beat,tempo);
      if (stamp.textContent !== current || force || index !== lastBar) {
        stamp.textContent = current;
        slider.setAttribute('aria-valuetext',(bars[index]?.label || '')+' '+current+' / '+duration.textContent);
      }
      if (index !== lastBar || force) {
        back.disabled = !index;
        next.disabled = index >= bars.length-1;
        lastBar = index;
      }
    }
    function setRange(value) {
      range = value;
      repeat.setAttribute('aria-pressed',String(!!range));
      const label = range ? '停止循环 · '+range.description : '设置循环练习';
      repeat.title = label;
      repeat.setAttribute('aria-label',label);
      caption.textContent = range ? '循环中' : '循环';
      highlight.hidden = !range;
      if (range) {
        highlight.style.left = 100*range.start/total+'%';
        highlight.style.width = 100*(range.end-range.start)/total+'%';
      }
    }
    function setTempo(value) {
      tempo = Number(value) || 90;
      duration.textContent = clock(total,tempo);
      render(beat,true);
    }
    function setTrack(measures, length, bpm) {
      scrub = null;
      bars = measures;
      total = length;
      beat = 0;
      root.hidden = !total;
      main.hidden = !total;
      slider.max = total || 1;
      setRange(null);
      setTempo(bpm);
      setMode('idle');
    }
    function normalize(position) {
      const target = clamp(position,0,Math.max(0,total-.001));
      if (range && (target < range.start || target >= range.end)) setRange(null);
      return target;
    }
    function isRunning(){return mode === 'playing' || mode === 'loading';}
    function jump(position, run = isRunning()) {
      if (!total) return;
      const target = normalize(position);
      if (run) actions.play(target);
      else {
        actions.stop();
        setMode(target > 0 ? 'paused' : 'idle');
        render(target);
        actions.cue(target);
      }
    }
    function bump(delta) {
      const target = clamp(findBar(bars,beat)+delta,0,bars.length-1);
      if (bars[target]) jump(bars[target].beat);
    }
    back.onclick = () => bump(-1);
    next.onclick = () => bump(1);
    elapsed.onclick = () => jump(0);
    main.onclick = () => {
      if (!total) return;
      if (mode === 'loading') jump(beat,false);
      else if (!actions.toggle()) jump(beat >= total ? 0 : beat,true);
    };
    slider.oninput = () => {
      const value = Number(slider.value);
      if (!scrub) {
        scrub = {run:isRunning()};
        actions.stop();
      }
      const target = Math.min(Math.round(value*4)/4,Math.max(0,total-.25));
      render(target);
      actions.cue(target);
    };
    function commitSeek() {
      if (!scrub) return;
      const {run} = scrub;
      scrub = null;
      jump(beat,run);
    }
    slider.onchange = slider.onblur = slider.onpointercancel = commitSeek;
    slider.onkeydown = e => {
      const step = e.shiftKey ? .25 : 1;
      const target = {ArrowLeft:beat-step, ArrowRight:beat+step, ArrowUp:beat+step,
        ArrowDown:beat-step, Home:0, End:Math.max(0,total-.25)}[e.key];
      if (target === undefined) return;
      e.preventDefault();
      jump(Math.min(target,Math.max(0,total-.25)));
    };

    const dialog = create('dialog','player-dialog', {'aria-label':'循环练习'});
    dialog.innerHTML =
      '<form><header><h2>循环练习</h2><button type="button" data-close aria-label="关闭">'+svg('close')+'</button></header>'+
      '<div class="loop-fields"><label>开始小节<select></select></label>'+svg('right')+
      '<label>结束小节<select></select></label></div>'+
      '<div class="loop-presets"><button type="button" data-size="1">当前小节</button>'+
      '<button type="button" data-size="4">连续四小节</button><button type="button" data-size="all">整首</button></div>'+
      '<p></p><footer><button type="button" data-off>取消循环</button><button type="submit">'+svg('play')+'循环播放</button></footer></form>';
    document.body.append(dialog);
    const [from,to] = dialog.querySelectorAll('select');
    const presets = dialog.querySelectorAll('[data-size]');
    const off = dialog.querySelector('[data-off]');
    let anchor = 0;
    function describe() {
      const i = Number(from.value), j = Number(to.value);
      const start = bars[i].beat, end = bars[j+1]?.beat ?? total;
      const description = bars[i].label+(i === j ? '' : ' 至 '+bars[j].label);
      dialog.querySelector('p').textContent = '共 '+(j-i+1)+' 小节　'+clock(start,tempo)+' – '+clock(end,tempo);
      for (const b of presets) {
        const all = b.dataset.size === 'all';
        const n = Number(b.dataset.size);
        const hit = all ? !i && j===bars.length-1 : i===anchor && j===i+n-1;
        b.setAttribute('aria-pressed', String(hit));
        b.disabled = !all && n > bars.length-anchor;
      }
      return {start,end,i,j,description};
    }
    from.onchange = () => { if (+to.value < +from.value) to.value = from.value; describe(); };
    to.onchange = () => { if (+to.value < +from.value) from.value = to.value; describe(); };
    for (const b of presets) b.onclick = () => {
      const all = b.dataset.size === 'all';
      from.value = all ? 0 : anchor;
      to.value = all ? bars.length-1 : anchor+Number(b.dataset.size)-1;
      describe();
    };
    repeat.onclick = () => {
      if (!bars.length) return;
      anchor = findBar(bars,beat);
      for (const menu of [from,to]) {
        menu.replaceChildren();
        bars.forEach(({label},i) => menu.add(new Option(label, i)));
      }
      from.value = range?.i ?? anchor;
      to.value = range?.j ?? anchor;
      off.hidden = !range;
      describe();
      dialog.showModal();
    };
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    off.onclick = () => {
      dialog.close();
      setRange(null);
      jump(beat);
    };
    dialog.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const selection = describe();
      dialog.close();
      setRange(selection);
      jump(selection.start,true);
    };
    function shortcut(e) {
      if (!total || dialog.open || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return false;
      if (e.key === ' ' && !e.repeat) main.click();
      else if (e.key === 'ArrowLeft') bump(-1);
      else if (e.key === 'ArrowRight') bump(1);
      else if (e.key === 'Home') jump(0);
      else return false;
      e.preventDefault();
      return true;
    }
    return {setTrack, setTempo, setMode, render, normalize, shortcut,
      get beat(){return beat;}, get mode(){return mode;}, get range(){return range;},
      get running(){return isRunning();}, get modal(){return dialog.open;}};
  }

  return {clock, findBar, sheetBars, draftBars, wrapBeat, lookahead, scheduler, mount};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = GuitarPlayer;
