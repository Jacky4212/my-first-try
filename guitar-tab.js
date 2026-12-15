'use strict';

// A plain [C] continues to inherit the song/section pattern. Only edited
// beats are pinned in the text of that chord. Keeping them in the same
// token lets undo, line moves, copies, lyrics and backups move together.
// Example: [C|4/4;0:低,6:3,12:拨21,18:·,24:G>↓654,30:↑12,36:×,42:品1.3]
// In 拨531.1=3 only string 1 is fixed. Strings 5 and 3 follow the chord.
// N.C. is a free measure without a chord. An empty grid is silent.
// Multiple overrides use ↓631.1=3/6=0. Keep 品1.3 for older single notes.
// 柔 is local to one pitched sweep (e.g. G>柔↓654), never a song default.
// Twelve ticks per beat represent straight, triplet and compound grids exactly.
const GuitarTab = (() => {
  const TICKS = 12;
  const ticks = beat => Math.round(beat*TICKS);
  const isStrum = symbol => '↓↑⇓×'.includes(symbol);
  const head = (chord,length) => chord + (length ? ':' + GuitarParts.durationText(length) : '');
  const openShape = [0,0,0,0,0,0];
  function decode(token) {
    const split = token.indexOf('|');
    if (split <= 0 || token.length > 1600) return null;
    const base = token.slice(0,split);
    const parts = token.slice(split+1).split(';');
    if (parts.length !== 2 || !Object.hasOwn(GuitarRhythms.meters,parts[0])) return null;
    const [name,length,...extra]=base.split(':');
    if (!/^(?:[A-G][\w#/♯♭()+-]*|N\.C\.)$/u.test(name) || extra.length) return null;
    const signature = parts[0];
    const end = ticks(length===undefined ? GuitarRhythms.meters[signature] : GuitarParts.durationOf(length));
    if (!end) return null;
    const steps = [];
    let last = -1;
    for (const entry of parts[1].split(',')) {
      const match = /^(\d{1,2}):(?:([A-G][\w#/♯♭()+-]{0,20}|N\.C\.)>)?(柔?)([低交双对齐捏合123456·↓↑⇓×拨品])([1-6]{0,6})(?:\.(\d{1,2}|[1-6]=\d{1,2}(?:\/[1-6]=\d{1,2}){0,5}))?$/u.exec(entry);
      if (!match) return null;
      const [,time,chord,gentle,symbol,digits,extra] = match;
      if (gentle && !'↓↑⇓'.includes(symbol)) return null;
      const tick = Number(time);
      if (tick <= last || tick >= end || (!steps.length && (tick || chord))) return null;
      if (new Set(digits).size !== digits.length) return null;
      const step = {beat:tick/TICKS,symbol};
      if (gentle) step.gentle=true;
      if (chord) step.chord = chord;
      if (digits) step.strings = Array.from(digits,Number);
      if (symbol === '品') {
        if (digits.length!==1 || !/^\d{1,2}$/.test(extra) || Number(extra)>24) return null;
        step.fret=Number(extra);
      } else {
        if ((symbol==='拨' && !digits) || (digits && !'↓↑×拨'.includes(symbol))) return null;
        if (extra!==undefined) {
          if (!'↓↑拨'.includes(symbol) || !extra.includes('=')) return null;
          step.frets={};
          for (const pair of extra.split('/')) {
            const [string,fret]=pair.split('=');
            if (!digits.includes(string) || Object.hasOwn(step.frets,string) || Number(fret)>24) return null;
            step.frets[string]=Number(fret);
          }
        }
      }
      steps.push(step);
      last = tick;
    }
    return {base,tab:{signature,steps}};
  }
  function encode(base,tab) {
    if (!tab) return base;
    const suffix = s => s.fret!==undefined ? '.'+s.fret : s.frets ?
      '.'+Object.entries(s.frets).map(([n,f])=>n+'='+f).join('/') : '';
    const actions = tab.steps.map(s => ticks(s.beat)+':'+(s.chord ? s.chord+'>' : '')+
      (s.gentle?'柔':'')+s.symbol+(s.strings?.join('') || '')+suffix(s));
    return base+'|'+tab.signature+';'+actions.join(',');
  }
  function pins(action) {
    return action.symbol==='品' ? {[action.strings[0]]:action.fret} : {...action.frets};
  }
  function pinned(action,string) {
    return action.symbol==='品' ? action.strings[0]===string : action.frets?.[string]!==undefined;
  }
  function withGentle(action,enabled) {
    const copy={...action};
    if (enabled && '↓↑⇓'.includes(action.symbol)) copy.gentle=true;
    else delete copy.gentle;
    return copy;
  }
  function voicing(symbol,selected,frets={},gentle=false) {
    const strings = [...new Set(selected)].sort((a,b)=>b-a);
    if (!strings.length) return {symbol:'·'};
    const fixed = strings.filter(s=>frets[s]!==undefined);
    const stroke=withGentle({symbol,strings},gentle);
    if (!fixed.length || symbol==='×') return stroke;
    if (symbol==='拨' && strings.length===1) return {symbol:'品',strings,fret:frets[strings[0]]};
    return {...stroke,frets:Object.fromEntries(fixed.map(n=>[n,frets[n]]))};
  }

  // A click adds the chord tone. A typed number pins only this string,
  // even when the number happens to equal today's chord tone.
  function editString(cell,string,value='add') {
    if (!Number.isInteger(string) || string<1 || string>6) throw new RangeError('请选择 1–6 弦');
    const {action,shape}=cell;
    const cut=action.symbol==='×';
    if (value==='add' && cell.strings.includes(string)) return action;
    if (value===null && !cell.strings.includes(string)) return action;
    // Selecting or trimming a muted stroke must not turn the other
    // strings into pitched notes. A typed fret starts a new pluck.
    if (cut && value===null) return voicing('×',cell.strings.filter(s=>s!==string));
    const selected=new Set(cut ? [] : cell.strings);
    const fixed=pins(action);
    const inherited=shape?.[6-string] ?? -1;
    if (value===null || (value==='follow' && inherited<0)) {
      selected.delete(string);
      delete fixed[string];
    } else {
      selected.add(string);
      if (value==='follow' || value==='add') {
        if (cell.name===GuitarParts.noChord) fixed[string]=0;
        else if (inherited>=0) delete fixed[string];
        else fixed[string]=0; // A normally muted string starts at the open fret.
      } else {
        if (!Number.isInteger(value) || value<0 || value>24) throw new RangeError('请输入 0–24 品');
        fixed[string]=value;
      }
    }
    const symbol=cut || !isStrum(action.symbol) ? '拨' : action.symbol==='↑' ? '↑' : '↓';
    return voicing(symbol,selected,fixed,action.gentle);
  }

  // The highest-numbered string is at the bottom of the tab. A pick moving
  // from the bass strings to the treble strings is always a downstroke.
  function sweep(cell,from,to) {
    if (![from,to].every(s=>Number.isInteger(s) && s>=1 && s<=6)) throw new RangeError('请选择 1–6 弦');
    if (from===to) return cell.action;
    const fixed=pins(cell.action);
    const strings=[];
    for (let s=Math.max(from,to);s>=Math.min(from,to);s--) {
      strings.push(s);
      // A deliberate drag includes even a chord's normally silent strings.
      if (cell.name===GuitarParts.noChord || cell.shape[6-s]<0) fixed[s]??=0;
    }
    return voicing(from>to?'↓':'↑',strings,fixed,cell.action.gentle);
  }

  // Prefer the written strings. At the ends of the fretboard, move only
  // fixed notes and never put two notes on one string or steal a chord note.
  function shiftVoicing(step,delta) {
    const fixed = Object.keys(pins(step)).map(Number);
    if (!fixed.length) return step;
    const inherited=step.strings.filter(s=>!fixed.includes(s));
    const taken=new Set(inherited), frets={};
    let best=null, cost=Infinity;
    function place(i,score) {
      if (score>=cost) return;
      if (i===fixed.length) {
        best=voicing(step.symbol==='品'?'拨':step.symbol,taken,frets,step.gentle);
        cost=score;
        return;
      }
      const n=fixed[i], pitch=GuitarParts.tuning[6-n]+GuitarParts.fretFor(step,n)+delta;
      for (const s of new Set([n,1,2,3,4,5,6])) {
        if (taken.has(s)) continue;
        const fret=pitch-GuitarParts.tuning[6-s];
        if (fret<0 || fret>24) continue;
        taken.add(s);
        frets[s]=fret;
        place(i+1,score+(s===n?0:32+Math.abs(n-s)));
        taken.delete(s);
        delete frets[s];
        if (cost===0) break;
      }
    }
    place(0,0);
    if (!best) throw new RangeError('移调后有音超出可用品位，请调整品位或改用变调夹。');
    return {...best,beat:step.beat,...(step.chord ? {chord:step.chord} : {})};
  }
  function transpose(token,delta,shiftChord) {
    const parsed = decode(token);
    if (!parsed) return null;
    parsed.tab.steps=parsed.tab.steps.map(step=>{
      if (step.chord && step.chord!==GuitarParts.noChord) step.chord = shiftChord(step.chord);
      return shiftVoicing(step,delta);
    });
    const base=parsed.base.split(':')[0]===GuitarParts.noChord ? parsed.base : shiftChord(parsed.base);
    return encode(base,parsed.tab);
  }
  function locate(pitch,preferred) {
    const strings = [preferred,1,2,3,4,5,6].filter(Boolean);
    for (const string of strings) {
      const fret = pitch-GuitarParts.tuning[6-string];
      if (fret >= 0 && fret <= 24) return {symbol:'品',strings:[string],fret};
    }
    return null;
  }
  function actionOf(step) {
    const {symbol,strings,fret,frets} = step;
    return {symbol,...(strings ? {strings:strings.slice()} : {}),...(fret === undefined ? {} : {fret}),
      ...(frets ? {frets:{...frets}} : {}),...(step.gentle ? {gentle:true} : {})};
  }
  // Freezing a chord into a tab must use the strings it actually played,
  // including the fallback bass of a reused picking pattern.
  function playedAction(item,step,shape) {
    return actionOf(!item.tab && item.pattern.frames ? GuitarParts.rhythmStep(step,shape) : step);
  }
  function stepsFor(item) {
    if (item.single) {
      const steps = [];
      for (let t=0; t<ticks(item.duration); t+=6) {
        const action = !t && !item.single.rest ? locate(item.single.pitch) : {symbol:'·'};
        steps.push({...action,beat:t/TICKS});
      }
      return steps;
    }
    const steps = item.strokes.slice();
    if (!steps.length || steps[0].beat>0) steps.unshift({symbol:'·',beat:0});
    return steps;
  }

  function playSteps(item,shape,resolve) {
    if (!item.tab) return item.strokes;
    let frets = shape;
    const steps = item.strokes.map(step => {
      if (step.chord) frets = resolve(step.chord)?.strings;
      if (!frets) throw new Error('无法识别和弦 '+(step.chord || item.chord));
      return {...step,shape:frets};
    });
    let end = item.duration;
    for (let i=steps.length-1; i>=0; i--) {
      const s = steps[i], meter = item.pattern.meter;
      s.barEnd = Math.min(end,(Math.floor((item.phase+s.beat)/meter)+1)*meter-item.phase);
      if (s.chord) end = s.beat;
    }
    return steps;
  }

  function tracks(items,resolve) {
    const bars = [];
    for (const item of items) {
      const {pattern,beat,phase,duration} = item;
      const steps = stepsFor(item);
      let name = item.single ? GuitarParts.noChord : item.chord;
      for (let t=ticks(beat-phase); t<ticks(beat+duration); t+=ticks(pattern.meter)) {
        const start=t/TICKS;
        let bar = bars.at(-1);
        if (!bar || bar.beat !== start) {
          const frame=(item.frame || 0)+Math.round((start-beat+phase)/pattern.meter);
          bar = {beat:start,index:bars.length,section:item.section,pattern,frame,items:[],cells:[],duration:0};
          bars.push(bar);
        }
        bar.items.push(item);
        const from = ticks(Math.max(0,start-beat)), to = ticks(Math.min(duration,start+pattern.meter-beat));
        bar.duration = Math.max(bar.duration,(ticks(beat)+to-t)/TICKS);
        const slice = steps.filter(s => ticks(s.beat)>=from && ticks(s.beat)<to);
        if (!slice.length || ticks(slice[0].beat)>from) slice.unshift({beat:from/TICKS,symbol:'·'});
        let shape = resolve(name)?.strings;
        for (const step of slice) {
          if (step.chord) {
            name = step.chord;
            shape = resolve(name)?.strings;
          }
          const tick = ticks(beat-start+step.beat);
          const action = playedAction(item,step,shape);
          const strings = GuitarParts.stringsFor(action,shape || (action.symbol==='品' ? openShape : null));
          const change = !bar.cells.length || bar.cells.at(-1).name !== name || step.beat===0;
          bar.cells.push({item,tick,name,shape,action,strings,change});
        }
      }
    }
    return bars;
  }

  function cellAt(cells,tick) {
    return cells.findLast(c => c.tick <= tick) || cells[0];
  }
  function changeAction(bar,cell,action) {
    return bar.cells.map(c => c===cell ? {...c,action} : c);
  }
  // Keep explicit choices where possible when a pattern moves to a voicing
  // with fewer sounding strings. Single frets are independent of the chord.
  function fitShape(action,shape) {
    if (!action.strings || action.symbol==='品' || !shape) return action;
    const strings=action.strings.filter(n=>pinned(action,n) || shape[6-n]>=0);
    return strings.length ? voicing(action.symbol,strings,action.frets,action.gentle) :
      withGentle({symbol:isStrum(action.symbol)?action.symbol:'低'},action.gentle);
  }
  // The boundary of a chord and the next right-hand attack are independent.
  // A scoped edit may land between two existing cells. Make the two cuts
  // locally, leaving later notes, typed frets and lyric ownership untouched.
  function chordWindow(bar,tick,scope='next') {
    const limit=ticks(bar.duration);
    const start=scope==='bar'?0:tick;
    const change=bar.cells.find(c=>c.tick>start && c.change)?.tick ?? limit;
    const grid=bar.pattern.signature.endsWith('/8') ? 4 : TICKS/2;
    const slot=Math.min(change,(Math.floor(start/grid)+1)*grid);
    const end=scope==='bar'?limit:scope==='slot'?slot:change;
    return {start,end};
  }
  function changeWindow(bar,tick,name,scope,resolve,play=false) {
    const shape=resolve(name)?.strings;
    if(!shape)throw new Error('无法识别和弦 '+name);
    const {start,end}=chordWindow(bar,tick,scope);
    if(!Number.isInteger(start) || start<0 || start>=end)throw new Error('请选择小节内的拍位');
    const cells=bar.cells.slice();
    function split(at) {
      if(at>=ticks(bar.duration) || cells.some(c=>c.tick===at))return;
      const owner=cellAt(cells,at);
      cells.push({...owner,tick:at,action:{symbol:'·'},strings:[],change:false});
      cells.sort((a,b)=>a.tick-b.tick);
    }
    split(start);
    split(end);
    return cells.map(c=>{
      if(c.tick<start || c.tick>=end)return c;
      // Removing the chord label must not change any already written pitch.
      if(name===GuitarParts.noChord && c.shape && c.strings.length) {
        const fixed=Object.fromEntries(c.strings.map(s=>[s,fret(c,s)]));
        const sign=isStrum(c.action.symbol) ? (c.action.symbol==='⇓'?'↓':c.action.symbol) : '拨';
        return {...c,name,action:voicing(sign,c.strings,fixed,c.action.gentle)};
      }
      let action=fitShape(c.action,shape);
      if(play && c.tick===start && action.symbol==='·' && name!==GuitarParts.noChord) {
        const nearby=bar.cells.findLast(s=>s.tick<start && s.strings.length) ||
          bar.cells.find(s=>s.strings.length);
        const sweep=nearby && isStrum(nearby.action.symbol);
        action={symbol:sweep?(c.item.tab && start%TICKS===6?'↑':'↓'):'低'};
      }
      return {...c,name,action};
    });
  }
  function changeChord(bar,cell,name,whole,resolve) {
    return changeWindow(bar,cell.tick,name,whole?'bar':'next',resolve);
  }
  function retime(bar,steps,keepShort=false) {
    const events = new Map();
    for (const step of steps) {
      const tick = ticks(step.beat);
      if (tick<0 || tick>=ticks(bar.duration)) continue;
      const owner = cellAt(bar.cells,tick);
      events.set(tick,{...owner,tick,change:owner.tick===tick && owner.change,action:fitShape(actionOf(GuitarParts.rhythmStep(step,owner.shape)),owner.shape)});
    }
    // Keep the written chord and lyric changes even if they are off-grid.
    for (const c of bar.cells) {
      if (c.change && !events.has(c.tick)) events.set(c.tick,{...c,action:{symbol:'·'}});
    }
    const result=Array.from(events.values()).sort((a,b)=>a.tick-b.tick);
    // Sparse stock patterns must not swallow an audible passing chord.
    // A saved custom rhythm, muted bar or deliberate rest stays exact.
    if(keepShort) {
      const sweep=steps.some(s=>isStrum(s.symbol));
      const cuts=bar.cells.filter(c=>c.change);
      cuts.forEach((c,i)=>{
        const end=cuts[i+1]?.tick ?? ticks(bar.duration);
        if(c.item.single || c.name===GuitarParts.noChord || end-c.tick>TICKS)return;
        const voiced=s=>s.tick>=c.tick && s.tick<end && !['·','×'].includes(s.action.symbol);
        if(bar.cells.some(voiced) && !result.some(voiced)){
          const at=events.get(c.tick);
          if(at?.action.symbol==='·')at.action={symbol:sweep?'↓':'低'};
        }
      });
    }
    return result;
  }
  function subdivide(bar,n) {
    const steps = [];
    for (let t=0; t<ticks(bar.duration); t+=TICKS/n) {
      const current = bar.cells.find(c=>c.tick===t);
      steps.push({beat:t/TICKS,...(current?.action || {symbol:'·'})});
    }
    const cells=retime(bar,steps);
    // Retain exact grid hits first. When switching between straight and
    // triplet feel, move an off-grid note to the nearest spare slot on the
    // same beat and chord. Never borrow the start of the following beat.
    for (const old of bar.cells) {
      if (old.action.symbol==='·') continue;
      const exact=cells.find(c=>c.tick===old.tick);
      if (exact) {
        exact.action=old.action;
        continue;
      }
      const available=cells.filter(c=>c.action.symbol==='·' && c.name===old.name &&
        Math.floor(c.tick/TICKS)===Math.floor(old.tick/TICKS));
      available.sort((a,b)=>Math.abs(a.tick-old.tick)-Math.abs(b.tick-old.tick) || b.tick-a.tick);
      if (available.length) available[0].action=old.action;
    }
    return cells;
  }

  function span(bar,cell) {
    return (bar.cells[bar.cells.indexOf(cell)+1]?.tick ?? ticks(bar.duration))-cell.tick;
  }
  function beatLabel(tick) {
    const rem=tick%TICKS;
    const whole=Math.floor(tick/TICKS);
    if (!rem) return String(whole);
    const unit=[6,4,3,2,1].find(n=>rem%n===0);
    return (whole?whole+' 又 ':'')+(rem/unit)+'/'+(TICKS/unit);
  }

  // Local edits replace only the selected time interval. A dot keeps a
  // space for the previous sound to ring, without a second attack.
  function timing(bar,cell,operation) {
    const cells=bar.cells, i=cells.indexOf(cell), length=span(bar,cell);
    const limit=ticks(bar.duration), start=cell.tick, next=cells[i+1];
    const rest={symbol:'·'};
    const bad=message=>({error:message});
    const at=(tick,action)=>({...cell,tick,action,change:false});
    if (operation==='split' || operation==='third') {
      const n=operation==='split' ? 2 : 3;
      if (length%n || length<n) return bad('这格无法再等分，可用时值菜单调整。');
      const copies=Array.from({length:n-1},(_,j)=>at(start+(j+1)*length/n,cell.action));
      return {cells:[...cells.slice(0,i+1),...copies,...cells.slice(i+1)]};
    }
    if (operation==='pair' || operation==='halfPair') {
      const total=operation==='pair'?TICKS:TICKS/2, step=total/2;
      if (cell.action.symbol==='·') return bad('请点要合并的第一个音。');
      const second=cells.findIndex((c,j)=>j>i && c.action.symbol!=='·');
      if (second<0) return bad('本小节后面没有另一个音。');
      const stop=cellAt(cells,Math.max(start+total-1,cells[second].tick));
      if (second===i+1 && next.tick===start+step && span(bar,next)===step)
        return bad(total===TICKS?'这两个音已经各占半拍。':'这两个音已经各占四分之一拍。');
      if (start+total>limit || cells.slice(second+1).some(c=>c.tick<start+total && c.action.symbol!=='·'))
        return bad('这段时值内放不下两个音，请先腾出位置。');
      if (cells.slice(i+1,cells.indexOf(stop)+1).some(c=>c.change || c.item!==cell.item)) {
        // Two adjacent equal notes can share their original span. Leave
        // its second half open so later chords and lyrics keep their time.
        const left=cell.item, other=cells[second], right=other.item;
        if (left && right && left!==right && left.textAt===right.start && !right.text?.trim() &&
            ticks(left.beat)===ticks(bar.beat)+start && left.duration===total/TICKS && right.duration===left.duration &&
            other.tick===start+total && other.name===cell.name && start+total*2<=limit &&
            !cells.slice(i+1).some(s=>s.tick<start+total*2 && s!==other && (s.action.symbol!=='·' || s.change))) {
          const steps=[{...cell.action,beat:0},{...other.action,beat:step/TICKS},{symbol:'·',beat:total/TICKS}];
          const token=encode(head(cell.name,2*total/TICKS),{signature:bar.pattern.signature,steps});
          if (decode(token)) return {direct:()=>[{start:left.start,end:right.textAt,text:'['+token+']'}]};
        }
        return bad('请在同一个和弦内调整，不移动换和弦和歌词的位置。');
      }
      const tail=cells.slice(second+1).filter(c=>c.tick>=start+total);
      const middle=at(start+step,cells[second].action);
      if ((tail[0]?.tick ?? limit)>start+total) tail.unshift(at(start+total,rest));
      return {cells:[...cells.slice(0,i+1),middle,...tail]};
    }
    if (operation==='merge' && !next) return bad('已经是本小节最后一格。');
    const amount=operation==='merge'?length+span(bar,next):Number(operation);
    const end=start+amount;
    if (!Number.isInteger(amount) || amount<=0 || end>limit) return bad('时值超出本小节。');
    if (amount===length) return {cells};
    const covered=cells.slice(i+1).filter(c=>c.tick<end);
    const removed=covered.filter(c=>c.action.symbol!=='·');
    const boundary=covered.find(c=>c.change || c.item!==cell.item);
    if (boundary) {
      // Two adjacent ChordPro notes can become one, unless there is a
      // lyric, a directive, or an actual chord change between their tokens.
      const left=cell.item, right=boundary.item;
      if (boundary===next && left!==right && left.textAt===right.start && !right.text?.trim() && covered.length===1 &&
          cell.name===next.name && ticks(left.beat)===ticks(bar.beat)+start &&
          ticks(left.duration+right.duration)===amount &&
          amount<=4*TICKS) {
        const direct=action=>{
          const token=encode(head(cell.name,amount/TICKS),{signature:bar.pattern.signature,steps:[{...action,beat:0}]});
          if(!decode(token)) throw new Error('这两格暂时不能合并。');
          return [{start:left.start,end:right.textAt,text:'['+token+']'}];
        };
        return {removed,direct};
      }
      return bad('这里有换和弦或歌词分界，不能直接合并。');
    }
    const result=cells.slice(0,i+1);
    const tail=cells.slice(i+1+covered.length);
    if (end<(tail[0]?.tick ?? limit)) result.push(at(end,rest));
    return {cells:result.concat(tail),removed};
  }

  // Range numbers match the one-based numbers in the score, including pickups.
  // Only the accompaniment is eligible. A typed fret is protected by default.
  const accompanied = c => !c.item.single && c.name!==GuitarParts.noChord && !!c.shape;
  function rhythmRange(bars,from,to,signature,keepFrets=true) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from<1 || to<1 ||
        from>bars.length || to>bars.length) throw new Error('请输入 1 到 '+bars.length+' 之间的小节号');
    if (from>to) throw new Error('结束小节不能早于开始小节');
    const all=bars.slice(from-1,to), targets=[];
    let otherMeter=0, noChord=0, pinnedBars=0;
    for (const bar of all) {
      if (bar.pattern.signature!==signature) { otherMeter++; continue; }
      if (!bar.cells.some(accompanied)) { noChord++; continue; }
      if (bar.cells.some(c=>accompanied(c) && (c.action.symbol==='品' || c.action.frets))) {
        pinnedBars++;
        if (keepFrets) continue;
      }
      targets.push(bar);
    }
    return {from,to,signature,all,targets,otherMeter,noChord,pinnedBars};
  }

  // Adjacent measures can share a single chord token. Group those measures
  // before patching so the second edit cannot overwrite the first. Independent
  // bars need no combined cell list, even for a range hundreds of bars long.
  function rangePatches(range,pattern) {
    if (pattern.signature!==range.signature) throw new Error('节奏型的拍号与所选范围不符');
    const chosen=new Set(range.targets);
    const changes=[], group=[], frames=[];
    function flush() {
      if (frames.some(Boolean)) changes.push(...rhythmPatches(group,frames,true,!pattern.frames));
      group.length=frames.length=0;
    }
    // A four-beat token can cross two bar lines in 2/4. Keep protected
    // measures in the group so both ends are written in the same patch.
    for (const bar of range.all) {
      const prev=group.at(-1);
      if (prev && prev.items.at(-1)!==bar.items[0]) flush();
      group.push(bar);
      frames.push(chosen.has(bar) ? GuitarRhythms.stepsAt(pattern,bar.index-range.from+1) : null);
    }
    flush();
    return changes;
  }

  // The same token can straddle a bar line. Patch it just once even when
  // a two-measure rhythm changes both halves, keeping lyrics on either side.
  function rhythmPatches(bars,frames,accompanimentOnly=false,keepShort=false) {
    if (bars.length!==frames.length || !bars.length) throw new Error('请先选定完整的节奏范围。');
    const first=bars[0], items=new Set(), before=[], after=[];
    let duration=0;
    bars.forEach((bar,i)=>{
      if(bar.section!==first.section || bar.pattern.signature!==first.pattern.signature ||
          ticks(bar.beat)!==ticks(first.beat+duration)) throw new Error('请选择同一段内拍号相同的相邻小节。');
      const offset=ticks(duration);
      const relative=c=>({...c,tick:c.tick+offset});
      bar.items.forEach(item=>items.add(item));
      const old=bar.cells.map(relative);
      before.push(...old);
      if (accompanimentOnly && !frames[i]) after.push(...old);
      else {
        const next=retime(bar,frames[i],keepShort).map(relative);
        if (accompanimentOnly) after.push(...next.filter(accompanied),...old.filter(c=>!accompanied(c)));
        else after.push(...next);
      }
      duration+=bar.duration;
    });
    return patches({...first,duration,items:[...items],cells:before},after);
  }

  // Write only the affected chord tokens. Keep imported ChordPro comments,
  // lyrics, precise durations and other bars (even across bar lines) intact.
  function patches(bar,cells) {
    const changes = [];
    for (const item of bar.items) {
      const old = bar.cells.filter(c=>c.item===item);
      const updated = cells.filter(c=>c.item===item);
      if (updated.length===old.length && updated.every((c,i)=>c===old[i])) continue;
      // Changing just the chord should not opt a normal measure out of
      // later global rhythm changes.
      if (!item.tab && !item.single && old.length===updated.length &&
          updated.every((c,i)=>c.tick===old[i].tick && c.name===updated[0].name && c.action===old[i].action) &&
          item.beat>=bar.beat && item.beat+item.duration<=bar.beat+bar.duration) {
        if (item.chord!==updated[0].name) changes.push({
          start:item.start,end:item.textAt,text:'['+head(updated[0].name,item.length)+']'
        });
        continue;
      }
      const offset = ticks(bar.beat-item.beat), limit = offset+ticks(bar.duration);
      let name = item.single ? GuitarParts.noChord : item.chord;
      const before = stepsFor(item).map(step => {
        if (step.chord) name = step.chord;
        return {tick:ticks(step.beat),name,action:playedAction(item,step,old[0]?.shape)};
      });
      const keep = before.filter(c => c.tick<offset || c.tick>=limit);
      const all = keep.concat(updated.map(c=>({...c,tick:c.tick+offset}))).sort((a,b)=>a.tick-b.tick);
      if(limit<ticks(item.duration) && !before.some(c=>c.tick===limit)){
        const next=cellAt(before,limit);
        if(cellAt(all,limit).name!==next.name){
          all.push({tick:limit,name:next.name,action:{symbol:'·'}});
          all.sort((a,b)=>a.tick-b.tick);
        }
      }
      const base = all[0].name;
      const steps = all.map((c,i) => {
        const step = {...c.action,beat:c.tick/TICKS};
        if (i && c.name!==all[i-1].name) step.chord = c.name;
        return step;
      });
      const length = item.single ? item.duration : item.length;
      const token = encode(head(base,length),{signature:item.pattern.signature,steps});
      if (!decode(token)) throw new Error('请先检查本小节的和弦或时值');
      changes.push({start:item.start,end:item.textAt,text:'['+token+']'});
    }
    return changes;
  }
  function replace(text,changes) {
    for (const c of changes.slice().sort((a,b)=>b.start-a.start)) {
      text = text.slice(0,c.start)+c.text+text.slice(c.end);
    }
    return text;
  }
  function count(bar,cell) {
    const unit = cell.tick%TICKS, beat = Math.floor(cell.tick/TICKS);
    if (bar.pattern.signature.endsWith('/8')) return unit%4===0 ? String(1+cell.tick/4) : '&';
    return unit ? ({3:'e',4:'&',6:'&',8:'a',9:'a'})[unit] || '+' : String(beat+1);
  }
  function describe(cell) {
    const symbol = cell.action.symbol;
    if (symbol==='·') return '空拍';
    if (!cell.shape) return '和弦待检查';
    if (!isStrum(symbol) && cell.strings.length===1) {
      const string=cell.strings[0];
      return '单音 · '+string+' 弦 '+fret(cell,string)+' 品';
    }
    const mode = {'↓':'下扫','↑':'上扫','⇓':'下扫','×':'切音'}[symbol] || '同拨';
    return (cell.action.gentle?'轻柔慢扫 · ':'')+mode+' '+cell.strings.join('、')+' 弦';
  }
  function fret(cell,string) {
    return GuitarParts.fretFor(cell.action,string,cell.shape);
  }
  function chordLabel(name) { return name===GuitarParts.noChord ? '无和弦' : name; }
  function nameOf(item) {
    if (!item.single) return chordLabel(item.chord);
    return item.single.rest ? '休止' : item.chord.slice(1).split(':')[0];
  }
  function label(cell) { return cell.item.single ? nameOf(cell.item) : chordLabel(cell.name); }
  return {TICKS,ticks,head,isStrum,withGentle,voicing,pins,pinned,decode,encode,transpose,locate,playSteps,tracks,cellAt,
    changeAction,editString,sweep,fitShape,changeChord,chordWindow,changeWindow,retime,subdivide,span,beatLabel,timing,rhythmRange,rangePatches,rhythmPatches,patches,replace,count,describe,fret,nameOf,chordLabel,label};
})();
