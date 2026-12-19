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
  const durations = Array.from({length:16},(_,i)=>(i+1)/4);

  // A reusable G–Em7–C–D intro. Both fingerings occupy exactly 16 beats.
  const startPair=[
    '[G|4/4;0:拨62.2=3,6:拨3,12:拨2,18:·,24:拨63.3=2,30:拨3,36:拨4,42:拨2]',
    '[Em7|4/4;0:拨62,6:拨3,12:拨1,18:拨2,24:拨42.2=0,30:拨3,36:拨2,42:·]'
  ];
  const endings={
    upper:[
      '[C|4/4;0:拨51,6:拨3,12:拨2,18:拨4,24:拨51.1=3,30:拨2,36:·,39:品1.2,42:品1.3,45:品1.5]',
      '[D|4/4;0:拨41.1=7,6:品3.0,12:品1.7,18:品1.5,24:·,30:柔↓4321,36:·,42:·]'
    ],
    low:[
      '[C|4/4;0:拨51,6:拨3,12:拨2,18:拨4,24:拨52,30:品4.4,36:品3.0,42:品3.2]',
      '[D|4/4;0:拨42.2=0,6:拨3,12:品2.0,18:拨3,24:·,30:柔↓4321,36:·,42:·]'
    ]
  };
  const pickup='{sov: 引入}\n[D:1.5]';
  function introText(name) {
    return ['{sov: 前奏}','{rhythm: 4/4 · 5321 循环}',...startPair,...endings[name]].join('\n');
  }

  // Only a pristine pickup supplied by an example can change length. For
  // existing four-bar intros, patch two known tokens, never the lyric text.
  function introChoices(text,allowPickup=false,section=parse(text).sections[0]) {
    if (!section) return null;
    const block=text.slice(section.start,section.end);
    const whole=value=>[{start:section.start,end:section.end,text:value}];
    if (allowPickup && block===pickup) {
      return {active:'pickup',upper:whole(introText('upper')),low:whole(introText('low'))};
    }
    if (section.label!=='前奏') return null;
    const notes=section.lines.flatMap(line=>line.segments?.filter(n=>n.chord) || []);
    if (notes.length!==4 || notes[0].chord!=='G' || notes[1].chord!=='Em7' ||
        notes.some(n=>(n.duration ?? n.length ?? 4)!==4)) return null;
    const pair=notes.slice(2);
    const active=Object.keys(endings).find(name=>
      pair.every((n,i)=>text.slice(n.start,n.textAt)===endings[name][i]));
    if (!active) return null;
    const patches=name=>pair.map((n,i)=>({start:n.start,end:n.textAt,text:endings[name][i]}));
    const plan={active,upper:patches('upper'),low:patches('low')};
    const original=introText(active);
    if (allowPickup && (block===original || block===original.replace('{rhythm: 4/4 · 5321 循环}\n',''))) {
      plan.pickup=whole(pickup);
    }
    return plan;
  }

  // All three intros meet at the same downbeat of the verse. A vocal
  // written inside the intro makes resizing unsafe; voicing swaps still fit.
  function openingPlan(text,lead,allowPickup,first) {
    const plan=introChoices(text,allowPickup,first);
    if(!plan || !lead?.notes?.length)return plan;
    const boundary=plan.active==='pickup'?1.5:16;
    if(!lead.notes.some(note=>note.beat<boundary))return plan;
    if(plan.active==='pickup')return null;
    delete plan.pickup;
    return plan;
  }

  function switchOpening(text,lead,plan,name){
    if(!plan?.[name])return null;
    const duration=key=>key==='pickup'?1.5:16;
    const delta=duration(name)-duration(plan.active);
    const content=GuitarTab.replace(text,plan[name]);
    if(!lead || !delta)return {content,lead};
    const notes=lead.notes.map(n=>({...n,beat:n.beat+delta}));
    return {content,lead:{...lead,notes}};
  }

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
        const raw = match[1].trim();
        const extended = raw.includes('|') ? GuitarTab.decode(raw) : null;
        const token = extended?.base || raw;
        const suffix = token.match(/^([^@:][^:]*):([^:]+)$/);
        const duration = suffix && GuitarParts.durationOf(suffix[2]);
        cursor = match.index + match[0].length;
        segments.push({
          start:start + match.index, textAt:start + cursor, end:start + cursor,
          ...(extended ? {tab:extended.tab} : {}),
          chord:duration ? suffix[1] : token, length:duration || null, text:''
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

  // Song-local definitions are separate from the editable ChordPro source.
  // Updating a menu or a chord dictionary must not transpose old work. A
  // newly inserted chord or preset still uses the current app's defaults.
  function music(saved, lookup) {
    const R=GuitarRhythms, chords=new Map(), presets=new Map(), names=new Map();
    if (saved?.version===1) {
      for (const [name,strings] of Object.entries(saved.chords || {})) {
        if (!Array.isArray(strings) || strings.length!==6 ||
            strings.some(f=>!Number.isInteger(f) || f < -1 || f>24)) continue;
        const frets=strings.filter(f=>f>0);
        chords.set(name,{name,strings,baseFret:Math.max(...frets)>5 ? Math.min(...frets) : 1});
      }
      for (const def of Array.isArray(saved.presets) ? saved.presets : []) {
        const p=R.fromPin(def);
        if (!p) continue;
        presets.set(p.id,p);
        names.set(p.name,p);
        if (Array.isArray(def.aliases)) {
          for (const alias of def.aliases) if (typeof alias==='string' && alias) names.set(alias,p);
        }
      }
    }
    const chord=name=>chords.get(name) || lookup(name);
    const byId=id=>presets.get(Number(id ?? 0)) || R.byId(id);
    const byName=value=>names.get(value) || R.byName(value);

    function capture(id,sections) {
      const shapes=Object.create(null), used=new Map();
      function addPreset(pattern,alias) {
        if (!pattern || pattern.custom) return; // custom IDs include the notes
        if (!used.has(pattern.id)) used.set(pattern.id,R.pin(pattern));
        const def=used.get(pattern.id);
        if (alias && alias!==pattern.name) {
          def.aliases ||= [];
          if (!def.aliases.includes(alias)) def.aliases.push(alias);
        }
      }
      function addChord(name) {
        if (!name || name.startsWith('@') || name===GuitarParts.noChord || shapes[name]) return;
        const shape=chord(name);
        if (shape) shapes[name]=shape.strings.slice();
      }
      addPreset(byId(id));
      for (const section of sections) {
        if (section.style) addPreset(byName(section.style.value),section.style.value);
        for (const line of section.lines) for (const part of line.segments || []) {
          addChord(part.chord);
          for (const step of part.tab?.steps || []) addChord(step.chord);
        }
      }
      return {version:1,chords:shapes,presets:Array.from(used.values())};
    }
    return {chord,byId,byName,capture};
  }

  function timeline(score, defaultPattern, byName=GuitarRhythms.byName) {
    const items = [];
    const {TICKS,ticks}=GuitarTab;
    // Accumulate in ticks so three thirds always finish on the next beat.
    let elapsed = 0, bar = 1;
    score.sections.forEach((section, index) => {
      section.pattern = byName(section.style?.value) || defaultPattern;
      section.items = [];
      let start = elapsed, previous = section.pattern;
      for (const line of section.lines) {
        for (const segment of line.segments || []) {
          if (!segment.chord) continue;
          const single = GuitarParts.eventToken(segment.chord);
          const signature = segment.tab?.signature || section.pattern.signature;
          const pattern = signature === section.pattern.signature ? section.pattern :
            {signature,meter:GuitarRhythms.meters[signature],name:'自定',title:'自定'};
          // A hand-edited bar keeps its meter when a new song preset is chosen.
          if (previous.signature !== signature) {
            bar += Math.ceil((elapsed-start)/ticks(previous.meter));
            previous = pattern;
            start = elapsed;
          }
          const duration = single?.duration ?? segment.length ?? pattern.meter;
          Object.assign(segment, {
            single, duration, pattern, section:index, index:items.length, beat:elapsed/TICKS,
            frame:Math.floor((elapsed-start)/ticks(pattern.meter)),
            phase:(elapsed-start)%ticks(pattern.meter)/TICKS, bar:bar+Math.floor((elapsed-start)/ticks(pattern.meter))
          });
          if (!single) segment.strokes = segment.tab?.steps || strokesFor(segment);
          items.push(segment);
          section.items.push(segment);
          elapsed += ticks(duration);
        }
      }
      bar += Math.ceil((elapsed-start)/ticks(previous.meter));
    });
    return {items,beats:elapsed/TICKS};
  }

  // A short chord can start in the middle of a pattern. If every subdivision
  // in its window is silent, mark the change with a bass note or downstroke.
  function strokesFor(item) {
    const {meter} = item.pattern;
    const steps=GuitarRhythms.stepsAt(item.pattern,item.frame);
    const blank=item.chord===GuitarParts.noChord;
    if (!item.length && !blank && (!item.phase || !item.pattern.frames)) return steps;
    const {TICKS,ticks}=GuitarTab;
    const strokes = [];
    let frame=item.frame;
    for (let t=-ticks(item.phase); t<ticks(item.duration); t+=ticks(meter),frame++) {
      const barEnd = Math.min(t+ticks(meter),ticks(item.duration))/TICKS;
      for (const step of GuitarRhythms.stepsAt(item.pattern,frame)) {
        const local=t+ticks(step.beat);
        if (local>=0 && local<ticks(item.duration)) strokes.push({
          ...(blank?{symbol:'·'}:step),beat:local/TICKS,barEnd
        });
      }
    }
    // A multi-bar or captured grid may intentionally leave a whole chord
    // silent. The workbench, applied tab and song must share its onsets.
    if (!blank && !item.pattern.frames && strokes.every(stroke => stroke.symbol === '·')) {
      const strum = steps.some(s => '↓↑⇓'.includes(s.symbol));
      return [{beat:0, symbol:strum ? '↓' : '低'}];
    }
    return strokes;
  }

  function notesFor(item, shape, capo, tempo, resolve) {
    if (item.single) {
      if (item.single.rest) return [];
      const {strings,fret}=GuitarTab.locate(item.single.pitch);
      // Keep string 0 for pitch-only tokens. Resolve the same position as
      // the tab at playback, without reclassifying the saved score event.
      return [{pitch:item.single.pitch+Number(capo),string:0,playString:strings[0],fret,
        beat:0,duration:item.duration,velocity:90}];
    }
    const steps = item.tab ? GuitarTab.playSteps(item,shape,resolve) :
      item.pattern.frames ? item.strokes.map(s=>GuitarParts.rhythmStep(s,shape)) : item.strokes;
    return GuitarParts.strokeNotes(steps, item.duration, shape, capo, tempo);
  }

  // A written rest stops the hand. An empty subdivision lets it ring.
  function rests(items,from=0) {
    return items.filter(item=>item.single?.rest && item.beat>=from).map(item=>item.beat-from);
  }

  // A whole-bar cue skips only leading silence. Earlier piano notes (or
  // a held lyric) still count when that track is enabled. An all-rest
  // bar stays addressable and keeps its full written duration.
  function cueBeat(bar,melody=[]) {
    const end=bar.beat+bar.duration;
    const first=bar.cells.find(c=>c.strings.length && c.action.symbol!=='·');
    let at=first ? bar.beat+first.tick/GuitarTab.TICKS : end;
    if (at>bar.beat) for (const note of melody) {
      if (note.beat>=at) break;
      if (note.beat+note.duration>bar.beat) {
        at=Math.max(bar.beat,note.beat);
        break;
      }
    }
    return at<end ? at : bar.beat;
  }

  // Keep the same notes, voicings and stroke spacing as full playback.
  // A chord can straddle a bar line. Only attacks in [start,end) belong here.
  function barNotes(bar,capo,tempo,resolve,tick=0) {
    const start=tick/GuitarTab.TICKS;
    const notes=[];
    for (const item of bar.items) {
      // A fast strum can still be crossing strings in a following rest.
      // Start with the first written attack, not a late string of that strum.
      const first=bar.cells.find(c=>c.item===item && c.tick>=tick && c.action.symbol!=='·');
      if (!first) continue;
      const shape=item.single ? null : resolve(item.chord)?.strings;
      if (!shape && !item.single) throw new Error('无法识别和弦 '+item.chord);
      for (const note of notesFor(item,shape,capo,tempo,resolve)) {
        const beat=item.beat-bar.beat+note.beat;
        if (beat<first.tick/GuitarTab.TICKS-1e-8 || beat>=bar.duration) continue;
        notes.push({...note,beat:Math.max(0,beat-start),duration:Math.min(note.duration,bar.duration-beat)});
      }
    }
    return notes;
  }

  // Use the same chord durations as a draft for both kinds of audition.
  // In particular "Em:2 C:2" changes the bass halfway through a 4/4 bar.
  // Only infer timing at import, never while opening an existing score.
  // One time unit is the same pulse as in the editor (a dotted quarter in 6/8).
  function lyricWeight(text) {
    return (text.match(/[A-Za-z0-9]+|[\p{L}\p{N}]/gu)||[]).length;
  }
  function durationOptions(current,pattern) {
    const values=new Set(durations);
    if(current)values.add(current);
    if(pattern.signature.endsWith('/8'))for(let i=1;i<=pattern.meter*3;i++)values.add(i/3);
    return [...values].sort((a,b)=>a-b).map(d=>[
      GuitarParts.durationText(d),GuitarTab.beatLabel(GuitarTab.ticks(d))+(pattern.signature.endsWith('/8')?' 大拍':' 拍')
    ]);
  }
  function divideTime(weights,total,pattern) {
    const grids=pattern.signature.endsWith('/8')?[4,2,1]:[6,3,2,1];
    const unit=grids.find(n=>total%n===0 && total>=weights.length*n);
    if (!unit || total>weights.length*48) throw new Error('和弦数和剩余拍数不匹配，请检查小节线或时值。');
    const slots=total/unit, limit=48/unit;
    const sum=weights.reduce((a,b)=>a+b,0);
    let current=0, weight=0;
    return weights.map((w,i)=>{
      weight+=w;
      const left=weights.length-i-1;
      const start=current, ideal=Math.round(weight*slots/sum);
      current=Math.min(slots-left,start+limit,Math.max(start+1,slots-left*limit,ideal));
      return (current-start)*unit;
    });
  }

  function distribute(parts,pattern,mode,marked) {
    const full=GuitarTab.ticks(pattern.meter), free=parts.filter(p=>!p.length);
    const used=parts.reduce((n,p)=>n+GuitarTab.ticks(p.length||0),0);
    if (!free.length) {
      if (marked && used!==full) throw new Error('小节线之间是 '+GuitarTab.beatLabel(used)+' 拍，应为 '+pattern.meter+' 拍。');
      return;
    }
    const fixed={whole:full,beat:12,half:6}[mode];
    if (!marked && fixed) {
      for(const p of free)p.length=fixed/12;
      return;
    }
    const weights=free.map(p=>Math.max(1,lyricWeight(p.text)));
    const words=parts.reduce((n,p)=>n+lyricWeight(p.text),0);
    let bars=1;
    if (!marked) {
      if (mode==='two') bars=2;
      else if(mode==='auto'){
        // No chord positions in a bare list. Keep the familiar whole-bar
        // preview unless durations, lyrics or a bar line give us a cue.
        if (!words && !used) return;
        const byText=Math.min(parts.length,Math.ceil(words/(pattern.meter*2)));
        bars=Math.max(byText,Math.ceil((used+free.length*(pattern.signature.endsWith('/8')?4:6))/full));
      }
    }
    const remaining=bars*full-used;
    if(remaining<free.length)throw new Error('标记的拍数已占满小节，给其他和弦留一点时间。');
    // With bare chord names prefer downbeats to arbitrary offbeat cuts.
    // Split the last beats first (e.g. 1 + 1 + 1 + ½ + ½ in common time).
    if(!words && !used && !pattern.signature.endsWith('/8')){
      const count=free.length, beats=remaining/12;
      if(count<=beats*2 && count*4>=beats){
        const unit=count>beats ? .5 : 1;
        const slots=beats/unit;
        free.forEach((p,i)=>p.length=(Math.floor(slots/count)+Number(i<slots%count))*unit);
        return;
      }
    }
    const times=divideTime(weights,remaining,pattern);
    free.forEach((p,i)=>p.length=times[i]/12);
  }

  // Inserting a chord on a word divides the existing time. A later
  // lyric, a manual fret and a later measure must not move as a result.
  function wordSplit(item,offset) {
    if(!item?.chord || item.single || offset<=0 || offset>=item.text.length)return null;
    const total=GuitarTab.ticks(item.duration);
    if(total<2)return null;
    const weights=[item.text.slice(0,offset),item.text.slice(offset)].map(s=>Math.max(1,lyricWeight(s)));
    return divideTime(weights,total,item.pattern)[0];
  }
  function splitWord(item,offset,name,resolve) {
    const at=wordSplit(item,offset);
    if(!at)return null;
    const {head,encode,ticks,TICKS}=GuitarTab;
    const left=head(item.chord,at/TICKS), right=head(name,(ticks(item.duration)-at)/TICKS);
    if(!item.tab)return '['+left+']'+item.text.slice(0,offset)+'['+right+']';
    const before=item.strokes.filter(s=>ticks(s.beat)<at);
    const tail=item.strokes.filter(s=>ticks(s.beat)>=at);
    const shape=resolve(name)?.strings;
    let changing=true;
    const after=tail.map(s=>{
      const beat=(ticks(s.beat)-at)/TICKS;
      if(s.chord && beat)changing=false;
      if(!changing)return {...s,beat};
      const {chord,...step}=s;
      return {...GuitarTab.fitShape(step,shape),beat};
    });
    if(after[0]?.beat!==0)after.unshift({beat:0,symbol:'·'});
    const first=encode(left,{...item.tab,steps:before});
    const last=encode(right,{...item.tab,steps:after});
    if(!GuitarTab.decode(first)||!GuitarTab.decode(last))return null;
    return '['+first+']'+item.text.slice(0,offset)+'['+last+']';
  }

  // A change of harmony alone should still follow the song's rhythm.
  // Split a plain token when doing so reproduces the exact written attacks.
  // Keep the full tab for custom fingerings, rests and cross-bar continuations.
  function harmonyPatches(bar,cells){
    const {ticks,TICKS,head}=GuitarTab;
    return GuitarTab.patches(bar,cells).map(patch=>{
      const item=bar.items.find(i=>i.start===patch.start);
      if(!item || item.tab || item.single || item.pattern.frames ||
        ticks(item.beat)<ticks(bar.beat) || ticks(item.beat+item.duration)>ticks(bar.beat+bar.duration))return patch;
      const updated=cells.filter(c=>c.item===item);
      const cuts=updated.filter((c,i)=>!i || c.name!==updated[i-1].name);
      if(cuts.length<2 || cuts.some(c=>c.name===GuitarParts.noChord))return patch;
      let text='';
      for(const [i,c] of cuts.entries()){
        const end=cuts[i+1]?.tick ?? ticks(item.beat-bar.beat+item.duration);
        const duration=(end-c.tick)/TICKS;
        const projected=strokesFor({...item,chord:c.name,duration,length:duration,phase:c.tick/TICKS});
        const attacks=updated.filter(s=>s.tick>=c.tick && s.tick<end && s.action.symbol!=='·');
        const sound=projected.filter(s=>s.symbol!=='·');
        if(attacks.length!==sound.length || sound.some((s,j)=>ticks(s.beat)+c.tick!==attacks[j].tick ||
          s.symbol!==attacks[j].action.symbol))return patch;
        text+='['+head(c.name,duration)+']'+(i?'':item.text);
      }
      return {start:item.start,end:item.end,text};
    });
  }

  function workbenchChords(items,resolve) {
    const tokens=[];
    let hasChords=false;
    for(const item of items){
      // The workbench plays the accompaniment only. Reserve time for
      // individual notes and rests so the next chord stays on its beat.
      const names=[{beat:0,chord:item.single ? GuitarParts.noChord : item.chord},
        ...(item.tab?.steps.filter(s=>s.chord)||[])];
      names.forEach((entry,i)=>{
        const length=(names[i+1]?.beat??item.duration)-entry.beat;
        if(GuitarTab.ticks(length)<=0)return;
        const name=resolve(entry.chord) ? entry.chord : GuitarParts.noChord;
        if(name!==GuitarParts.noChord)hasChords=true;
        tokens.push(GuitarTab.head(name,length));
      });
      if(hasChords && tokens.length>=8 && GuitarTab.ticks(item.phase+item.duration)%GuitarTab.ticks(item.pattern.meter)===0)break;
    }
    return hasChords ? tokens.join(' ') : '';
  }

  // A common Chinese lead sheet uses a row of chord names aligned above
  // a row of lyrics. Map columns to characters without splitting Unicode.
  function alignedLine(top,bottom) {
    const step=(n,c)=>n+(c==='\t'?4-n%4:c.charCodeAt(0)>255?2:1);
    let out='', i=0, col=0, target=0, cursor=0, divider=false;
    const letters=Array.from(bottom);
    const marked=/[|｜]/.test(top);
    const row=top.replace(/^\s*[|｜]+\s*/,'');
    for(const m of row.matchAll(/[^,\s，|｜]+/gu)){
      for(const c of row.slice(cursor,m.index)){
        if(c==='|' || c==='｜')divider=true;
        target=step(target,c);
      }
      while(i<letters.length && col<target){
        const c=letters[i++];
        col=step(col,c);
        out+=c;
      }
      out+=(divider?'|':'')+'['+m[0]+']';
      divider=false;
      for(const c of m[0])target=step(target,c);
      cursor=m.index+m[0].length;
    }
    return out+letters.slice(i).join('')+(marked?'|':'');
  }

  function progression(text,pattern,chord,mode='auto',strict=false) {
    const lines=String(text).replace(/\r/g,'').split('\n');
    const output=[], entries=[];
    let lyrics=false, guessed=false;
    const token=s=>{
      const [name,time,...extra]=s.replace('：',':').split(':');
      return {chord:name,length:time===undefined?null:GuitarParts.durationOf(time),text:'',
        valid:!!name && !extra.length && (time===undefined || !!GuitarParts.durationOf(time)) && !/[\[\]{}@]/.test(name) && !!chord(name)};
    };
    const names=s=>s.split(/[\s,，|｜]+/u).filter(Boolean);
    const plain=s=>names(s).length && names(s).every(n=>token(n).valid);
    const rows=[];
    for(let i=0;i<lines.length;i++){
      const line=lines[i], next=lines[i+1];
      if (!strict && plain(line) && next?.trim() && !/[\[\]{}|｜]/.test(next) && !plain(next)) {
        rows.push(alignedLine(line,next));
        i++;
      } else rows.push(line);
    }
    for(const row of rows){
      // A tab's "|" is a separator for its hand-written actions, not a bar line.
      if(!strict && (!row.trim() || /[{}]|\[[^\]]*[|@]/.test(row))){
        output.push(row);lyrics=true;continue;
      }
      const marked=/[|｜]/.test(row);
      const bracketed=row.includes('[');
      if(!strict && !bracketed && !plain(row) && (!marked && !/[:：]/.test(row) || /\p{Script=Han}/u.test(row))){
        output.push(row);lyrics=true;continue;
      }
      const formatted=[];
      for(const group of row.split(/[|｜]/u).filter(s=>s.trim())){
        let prefix='', parts;
        if (bracketed) {
          const segments=parse(group).sections[0]?.lines[0]?.segments || [];
          if(segments[0] && !segments[0].chord)prefix=segments.shift().text;
          parts=segments.map(p=>({...token(p.chord),length:p.length,text:p.text}));
          if (!parts.length || /[\[\]]/.test(prefix) || parts.some(p=>/[\[\]]/.test(p.text)))
            throw new Error('请检查和弦方括号是否成对。');
          if(prefix || parts.some(p=>p.text))lyrics=true;
        } else parts=names(group).map(token);
        const invalid=parts.find(p=>!p.valid);
        if(invalid)throw new Error('无法识别和弦或时值 '+invalid.chord+'，半拍可写 G:0.5。');
        if(!parts.length)continue;
        if(!marked && mode==='auto' && parts.some(p=>!p.length && p.text))guessed=true;
        distribute(parts,pattern,mode,marked);
        entries.push(...parts);
        formatted.push(prefix+parts.map(p=>'['+GuitarTab.head(p.chord,p.length)+']'+p.text).join(''));
      }
      output.push(formatted.join(''));
    }
    if(strict && !entries.length)throw new Error('请填入试听和弦，例如 C G Am F。');
    return {content:output.join('\n').trim(),entries,lyrics,guessed};
  }

  function previewTrack(text,pattern,chord) {
    let {content}=progression(text,pattern,chord,'auto',true);
    const build=()=>timeline(parse(content),pattern);
    let track=build();
    if (pattern.frames?.length===2) {
      // Let even a single preview chord demonstrate both halves of a cycle.
      const cycle=GuitarTab.ticks(pattern.meter)*2;
      let gap=(cycle-GuitarTab.ticks(track.beats)%cycle)%cycle;
      const name=track.items.at(-1)?.chord;
      while(gap && name){
        const n=Math.min(gap,48);
        content+='['+GuitarTab.head(name,n/12)+']';
        gap-=n;
      }
      track=build();
    }
    return track;
  }
  function chordBars(text, pattern, chord, capo, tempo) {
    const track=previewTrack(text,pattern,chord);
    return GuitarTab.tracks(track.items,chord).map(bar=>({
      duration:bar.duration,
      changes:bar.cells.filter(c=>c.change).map(c=>({beat:c.tick/GuitarTab.TICKS,name:c.name})),
      notes:barNotes(bar,capo,tempo,chord)
    }));
  }

  function mount({
    chord, patternById=GuitarRhythms.byId, patternByName=GuitarRhythms.byName,
    reading=()=>false, getLead=()=>null, setLead=()=>{}, getTuning=()=>null, setTuning=()=>{}, example, openExample, drawDiagram, onEdit, onPlay, onBeatPlay, onCue,
    onStop, onHear, barPreview, isPlaying, onWorkbench, onLibraryChange
  }) {
    const byId = id => document.getElementById(id);
    const source = byId('ctEText'), sheet = byId('arrSheet'), scroll = byId('arrScroll');
    const selection = byId('arrSelection'), target = byId('arrTarget');
    const style = byId('ctPattern'), status = byId('ctAudioStatus');
    const layout = byId('ctEView'), paste = byId('arrPaste'), options = byId('arrOptions');
    const editToggle = byId('arrEditToggle');
    const undo = [], redo = [];
    let score, track, activeSection, selected, anchor, view, tool;
    let playing = -1, playingOffset = 0, lastSource, lastPattern, textGroup, lastMark;
    let listening=false, editView='blocks', allowPickup=false;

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
    function currentIntro() {
      return openingPlan(source.value,getLead(),allowPickup,score.sections[0]);
    }
    function selectIntro(name) {
      // Recheck the text after in-place edits that only re-render one bar.
      const plan=currentIntro();
      if (listening || reading() || !plan?.[name] || name===plan.active) return;
      const updated=switchOpening(source.value,getLead(),plan,name);
      edit(0,source.value.length,updated.content,{section:0,lead:updated.lead});
      sheet.querySelector('.opening-choice [aria-pressed="true"]')?.focus({preventScroll:true});
    }
    function introControls(node) {
      const plan=currentIntro();
      const panel=node.querySelector('.opening-panel');
      if (!plan) {
        panel?.remove();
        node.classList.remove('four-intro');
        delete node.dataset.ending;
        return;
      }
      const active=plan.active;
      const hasPickup=!!plan.pickup || active==='pickup';
      if (panel && node.dataset.ending===active && !!panel.querySelector('[data-choice="pickup"]')===hasPickup) return;
      panel?.remove();
      node.dataset.ending=active;
      node.classList.toggle('four-intro',active!=='pickup');
      const holder=el('div','opening-panel');
      const choices=el('div','opening-choice');
      choices.setAttribute('role','group');
      choices.setAttribute('aria-label','前奏弹法');
      for (const [key,label,description] of [
        ['pickup','短引入','保留原谱的 1 拍半引入'],
        ['upper','原音区','四小节指弹，一弦上行至 7 品'],
        ['low','低把位','四小节指弹，旋律低八度，最高 4 品']
      ]) {
        if (key==='pickup' && !hasPickup) continue;
        const b=button(label,()=>selectIntro(key),'opening-swap');
        b.dataset.choice=key;
        b.title=description;
        b.setAttribute('aria-pressed',String(active===key));
        choices.append(b);
      }
      const short=active==='pickup';
      const play=button(short?'试听引入':'从第 3 小节听',()=>onBeatPlay(short?0:8),'opening-listen');
      holder.append(choices,play);
      node.querySelector('.arr-section-name').after(holder);
    }
    function read() {
      lastSource = source.value;
      lastPattern = style.value;
      score = parse(lastSource);
      if (!score.sections.length) {
        const end = lastSource.length;
        score.sections.push({label:'', type:'verse', start:end, body:end, end, lines:[]});
      }
      activeSection = Math.min(activeSection, score.sections.length - 1);
      track = timeline(score,patternById(style.value),patternByName);
      track.bars = GuitarTab.tracks(track.items,chord);
      editToggle.disabled=!listening && !track.bars.length;
      byId('ctFillLyrics').disabled=listening || !track.bars.length;
      track.labels = [];
      for (const bar of track.bars) {
        for (const cell of bar.cells) {
          if (cell.change) track.labels.push({beat:bar.beat+cell.tick/12,name:GuitarTab.label(cell)});
        }
        const first = bar.items[0];
        (first.bars ||= []).push(bar);
      }
    }
    function clearTarget() {
      tabs.clear();
      selected = anchor = null;
      sheet.classList.remove('moving-chord');
      if (!isPlaying()) status.textContent = '';
    }
    function historyState() {
      byId('arrUndo').disabled = listening || !undo.length;
      byId('arrRedo').disabled = listening || !redo.length;
    }
    function historyEntry() {
      const focus = tabs.target;
      return {
        text:lastSource, section:activeSection, pattern:lastPattern,rapid:tabs.rapid,done:tabs.finished,
        lead:getLead(), tuning:getTuning(),
        bar:focus ? Number(focus.closest('.tab-bar').dataset.bar) : null,
        tick:focus ? Number(focus.dataset.tick) : 0
      };
    }
    function remember(group) {
      if (!group || group !== textGroup) {
        undo.push(historyEntry());
        if (undo.length > 100) undo.shift();
      }
      redo.length = 0;
      textGroup = group;
      historyState();
    }
    function restore(from, to) {
      if (!from.length) return;
      onStop();
      to.push(historyEntry());
      const state = from.pop();
      source.value = state.text;
      setTuning(state.tuning);
      setLead(state.lead);
      if (state.pattern!==style.value) GuitarRhythms.fill(style,patternById(state.pattern));
      activeSection = state.section;
      clearTarget();
      textGroup = null;
      render();
      onEdit();
      if (state.bar!==null && view==='blocks') tabs.select(track.bars[state.bar],state.tick,{sound:false,rapid:state.rapid,done:state.done});
    }
    byId('arrUndo').onclick = () => restore(undo, redo);
    byId('arrRedo').onclick = () => restore(redo, undo);

    function edit(start, end, text, {section = activeSection, select = null, focusEnd = false, lead = getLead()} = {}) {
      onStop();
      remember();
      if(lead!==getLead())setLead(lead);
      source.value = source.value.slice(0, start) + text + source.value.slice(end);
      clearTarget();
      activeSection = section;
      selected = select;
      status.textContent = '';
      render();
      onEdit();
      if (focusEnd) {
        const last = sheet.querySelector('.arr-section.active .arr-section-actions');
        if (last && scroll.clientHeight<260 && view==='blocks') reveal(last.previousElementSibling?.lastElementChild);
        else reveal(last);
      }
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
      const original=track.bars.filter(b=>b.section===index);
      edit(at, at, prefix + header(name) + '\n' + body, {section:next});
      if(copy && getLead()) {setLead(GuitarLead.reorder(getLead(),original,'copy'));onEdit();}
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

    function addTokens(tokens,monitor=true) {
      const item = track.items[selected];
      const sec = score.sections[activeSection];
      let at = anchor?.position ?? item?.start ?? sec.end;
      const end = item?.textAt ?? at;
      const single = GuitarParts.eventToken(tokens[0]);
      if (item && !single) tokens[0] = GuitarTab.encode(GuitarTab.head(tokens[0],item.single ? item.duration : item.length),item.tab);
      const lastLine = sec.lines.find(line => line.end === sec.end && line.segments);
      const endOfSection = !item && !anchor;
      const wrap = endOfSection && (!lastLine || lastLine.segments.length >= 4 || tokens.length > 1 || lastLine.segments.at(-1).text);
      const prefix = wrap && at && source.value[at-1] !== '\n' ? '\n' : '';
      const suffix = endOfSection && at < source.value.length && source.value[at] !== '\n' ? '\n' : '';
      let text = tokens.map(token => '[' + token + ']').join('');
      if(anchor?.split && !single && tokens.length===1){
        const part=anchor.segment;
        const cut=splitWord(part,at-part.textAt,tokens[0],chord);
        if(!cut){status.textContent='这个位置无法再细分，请在六线谱上选拍位。';return;}
        text=cut;
        at=part.start;
      }
      edit(at, end, prefix + text + suffix, {focusEnd:endOfSection});
      if (view === 'lyrics') reveal(sheet.querySelector('[data-at="' + (at+prefix.length+text.length) + '"]'));
      if (monitor && tokens.length===1 && byId('arrMonitor').checked) {
        const name=tokens[0].split(/[:|]/)[0];
        if (name!==GuitarParts.noChord) onHear(single,chord(name));
      }
    }

    function setView(name,keepTrack=false) {
      view = name;
      clearTarget();
      textGroup = null;
      layout.dataset.view = name;
      fitPalette();
      for (const b of byId('arrViews').children) b.setAttribute('aria-pressed', b.dataset.view === name);
      byId('arrSource').hidden = name !== 'source';
      sheet.hidden = name === 'source';
      scroll.scrollTop = 0;
      render(keepTrack);
      if (name === 'source') source.focus();
    }
    for (const b of byId('arrViews').children) b.onclick = () => setView(b.dataset.view);

    // A temporary view of the current in-memory draft. Don't reopen it
    // from storage or reset its undo stack, dirty state or audio transport.
    function listenOnly(value) {
      listening=value;
      byId('ctFillLyrics').disabled=listening || !track?.bars.length;
      layout.classList.toggle('listen-only',value);
      editToggle.setAttribute('aria-checked',String(!value));
      editToggle.title=value ? '开启编辑，点弦改谱' : '关闭编辑，只选小节和播放';
      byId('arrListenHint').hidden=!value;
      byId('ctETitle').readOnly=value || reading();
    }
    editToggle.onclick=()=>{
      const place=view==='blocks' ? tabs.viewPlace() : null;
      const cue=tabs.cue;
      if (!listening) editView=view;
      listenOnly(!listening);
      setView(listening ? 'blocks' : editView,true);
      if (view==='blocks') {
        tabs.showCue(cue);
        tabs.restorePlace(place);
      }
    };

    const paletteToggle = byId('arrPaletteToggle');
    // Leave room for the staff and audition bar on short phones. On taller
    // screens a new score still shows chord pads. Respect manual toggles.
    const stacked = window.matchMedia('(max-width: 820px)');
    const shortPhone = window.matchMedia('(max-width: 519px) and (max-height: 650px)');
    let paletteChoice=null;
    function fitPalette() {
      const compact=stacked.matches && view==='blocks' && (source.value.trim() || shortPhone.matches);
      setPalette(!reading() && !listening && (paletteChoice ?? !compact));
    }
    for (const query of [stacked,shortPhone]) query.addEventListener('change',()=>{
      if (layout.classList.contains('on') && !tabs.editing && !anchor && selected===null) fitPalette();
    });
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
      paletteChoice=layout.classList.contains('tools-folded');
      setPalette(paletteChoice);
      reveal(tabs.target || lastMark || sheet.querySelector('.chosen'));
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
        if (byId('arrMonitor').checked && item.chord!==GuitarParts.noChord) onHear(item.single, item.single ? null : chord(item.chord));
        if (item.single) {
          setTool('notes');
          const exact=GuitarParts.durationText(item.duration);
          if(!Array.from(length.options).some(o=>o.value===exact))length.add(new Option(exact+' 拍',exact));
          length.value=exact;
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

    function refreshTarget() {
      const item = track.items[selected];
      for (const block of sheet.querySelectorAll('[data-item]')) {
        const active = Number(block.dataset.item) === selected;
        block.classList.toggle('chosen', active);
        block.setAttribute('aria-pressed', String(active));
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
      tip.hidden = !track.items.length || view !== 'blocks' || item;
      tip.textContent = '点弦改谱，点小节编号或空白处定位';
      const name = score.sections[activeSection].label || '主歌';
      target.replaceChildren();
      syncCustom();
      const hint = item ? '替换 ' + displayName(item) : anchor ? '给「' + anchor.word + '」配和弦' :
        '添加到' + name;
      target.append(el('strong', '', hint));
      if(anchor?.split && tool!=='notes') {
        target.append(el('small','arr-split-time','分拍 · '+GuitarTab.beatLabel(anchor.split)+' 拍后换'));
      }
      if (item || anchor) {
        target.append(button('取消', () => {clearTarget(); refreshTarget();}, 'arr-cancel'));
      }
      selection.hidden = !item;
      selection.replaceChildren();
      if (!item) return;
      const playable = button('从这里播', () => onPlay(item.index), 'arr-from');
      const remove = button('删除', () => edit(item.start, item.textAt, ''), 'arr-remove','删除音符，保留歌词');
      const lengths=durationOptions(item.duration,item.pattern);
      if (!item.single) lengths.unshift(['', '整小节']);
      const duration = choice('时值', lengths, GuitarParts.durationText((item.single ? item.duration : item.length) || ''), value => {
        const token = item.single ? item.chord.split(':')[0] : item.chord;
        const tab = item.tab && {...item.tab,steps:item.strokes.filter(step=>step.beat<(GuitarParts.durationOf(value) || item.pattern.meter))};
        edit(item.start,item.textAt,'['+GuitarTab.encode(GuitarTab.head(token,value),tab)+']',{select:item.index});
      });
      const changeWord = button('移到别字', () => {
        target.querySelector('strong').textContent = '点新的歌词位置';
        sheet.classList.add('moving-chord');
      });
      if(item.tab){
        // Never clip a written note or a chord change by shortening a label.
        for(const option of duration.options) {
          const length=GuitarParts.durationOf(option.value)||item.pattern.meter;
          option.disabled=item.strokes.some(s=>s.beat>=length && (s.chord || s.symbol!=='·'));
        }
      }
      selection.append(playable, duration, changeWord, remove);
    }

    function displayName(item) {
      return GuitarTab.nameOf(item);
    }
    function renderLyric(item) {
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
        if (!item.section) refreshIntro();
        onEdit();
      };
      lyric.onblur = () => {
        textGroup = null;
        if (track.items[item.index]?.text !== lyric.value) render();
      };
      lyric.onkeydown = event => {
        if (event.key === 'Enter' && !event.isComposing) {
          const next = sheet.querySelector('[data-lyric="' + (item.index+1) + '"]');
          if (next) next.focus();
          else lyric.blur();
        }
      };
      return lyric;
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
            clearTarget(); setPalette(true); activeSection = index;
            anchor = {position:at,word,segment,split:wordSplit(segment,at-segment.textAt)};
            refreshTarget();
            reveal(glyph);
          }, 'arr-word', assigned ? displayName(segment) + ' ' + word : '给「' + word + '」配和弦');
          glyph.dataset.at = at;
          if (assigned) glyph.dataset.item = segment.index;
          const names=assigned?[displayName(segment),...(segment.tab?.steps || []).filter(s=>s.chord).map(s=>GuitarTab.chordLabel(s.chord))]:[];
          const label=el('b','',names.join(' → '));
          if(assigned && segment.length!=null){
            const time=GuitarTab.beatLabel(GuitarTab.ticks(segment.duration))+' 拍';
            label.append(el('small','',time));
            glyph.setAttribute('aria-label',names.join('，')+'，'+time+'，'+word);
          }
          glyph.append(label, el('span','',word || '·'));
          row.append(glyph);
          position += word.length;
        });
      }
      const notes=line.segments.filter(s=>s.chord);
      if(notes.length>1 && notes.every(s=>!s.tab && !s.single && s.chord!==GuitarParts.noChord && chord(s.chord))){
        row.append(button('配拍',()=>timeLine(line,index),'arr-edit-words arr-reflow','调整这一行的和弦拍数'));
      }
      row.append(button('改词', () => editWords(line, index), 'arr-edit-words'));
      return row;
    }

    // Reflow is opt-in and is never offered on a row with written notes.
    function timeLine(line,index) {
      const pattern=score.sections[index].pattern;
      const parts=line.segments.filter(s=>s.chord);
      const total=parts.reduce((sum,p)=>sum+GuitarTab.ticks(p.duration),0);
      const dialog=el('dialog','arr-time-dialog');
      dialog.setAttribute('aria-label','本行配拍');
      const title=el('div','arr-dialog-title');
      title.append(el('h2','','本行配拍'),button('×',()=>dialog.close(),'','关闭配拍'));
      const presets=[['keep','保留原拍数'],...Array.from(timing.options,o=>[o.value,o.textContent])];
      const row=el('label','arr-timing','分配方式');
      const preset=choice('分配方式',presets,'keep',update);
      row.append(preset);
      const list=el('div','arr-time-list');
      const info=el('output','arr-time-summary');
      info.setAttribute('aria-live','polite');
      const done=button('应用到这一行',()=>{
        const changes=[];
        parts.forEach((part,i)=>{
          if(GuitarTab.ticks(values[i])===GuitarTab.ticks(part.duration))return;
          changes.push({start:part.start,end:part.textAt,text:'['+GuitarTab.head(part.chord,values[i])+']'});
        });
        dialog.close();
        if(changes.length){
          edit(0,source.value.length,GuitarTab.replace(source.value,changes),{section:index});
          reveal(sheet.querySelector('[data-item="'+parts[0].index+'"]'));
        }
      },'arr-time-apply');
      let values=[];
      function summary(){
        const now=values.reduce((sum,n)=>sum+GuitarTab.ticks(n),0);
        const exact=now%GuitarTab.ticks(pattern.meter)===0;
        const result=exact?' · '+(now/GuitarTab.ticks(pattern.meter))+' 小节':'';
        const lead=getLead()?.notes?.length;
        info.textContent='原来 '+GuitarTab.beatLabel(total)+' 拍 · 现在 '+GuitarTab.beatLabel(now)+' 拍'+result+
          (total!==now && lead?'。后续伴奏位置会变，钢琴主唱时间不变。':'');
        done.disabled=values.every((v,i)=>v===parts[i].duration);
      }
      function update(){
        const next=parts.map(p=>({text:p.text}));
        list.replaceChildren();
        if(preset.value!=='keep'){
          try{distribute(next,pattern,preset.value,false);}
          catch(error){info.textContent=error.message;done.disabled=true;return;}
        }
        values=next.map((p,i)=>preset.value==='keep'?parts[i].duration:p.length||pattern.meter);
        for(const [i,part] of parts.entries()){
          const label=el('label','');
          const word=el('span','',part.text);
          word.title=part.text;
          const options=durationOptions(values[i],pattern);
          const duration=choice('第 '+(i+1)+' 个和弦 '+part.chord+' 的拍数',options,GuitarParts.durationText(values[i]),value=>{
            values[i]=GuitarParts.durationOf(value);
            summary();
          });
          label.append(el('b','',displayName(part)),word,duration);
          list.append(label);
        }
        summary();
      }
      dialog.append(title,row,list,info,done);
      layout.append(dialog);
      dialog.onclose=()=>dialog.remove();
      update();
      dialog.showModal();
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

    const field=byId('arrWords'), timing=byId('arrTiming'), plan=byId('arrPastePreview');
    function planPaste() {
      const pattern=score.sections[activeSection].pattern;
      plan.replaceChildren();
      plan.classList.remove('invalid');
      try {
        const result=progression(field.value,pattern,chord,timing.value);
        let time=0;
        for(const entry of result.entries.slice(0,24)){
          const span=GuitarTab.ticks(entry.length||pattern.meter);
          const tag=el('span','',entry.chord);
          tag.append(el('small','',GuitarTab.beatLabel(span)+' 拍'));
          plan.append(tag);
          time+=span;
          if(time%GuitarTab.ticks(pattern.meter)===0)tag.classList.add('last');
        }
        if(result.entries.length>24)plan.append('…');
        if(result.guessed)plan.prepend(el('small','arr-estimate','按歌词位置估算，加入后可逐拍调整'));
        return result;
      } catch(error){
        plan.classList.add('invalid');
        plan.textContent=error.message;
        return null;
      }
    }
    field.oninput=timing.onchange=planPaste;
    function pasteLyrics(index) {
      clearTarget();
      activeSection = index;
      refreshTarget();
      timing.value='auto';
      planPaste();
      paste.showModal();
      field.focus();
    }
    byId('arrAddWords').onclick = event => {
      const result=planPaste();
      if (!result?.content) {
        event.preventDefault();
        field.focus();
        return;
      }
      field.value='';
      setView(result.lyrics?'lyrics':'blocks');
      appendLines(result.content);
      if(result.lyrics)reveal(sheet.querySelector('.arr-section.active .arr-word-row:last-of-type'));
    };
    function quickStart(index,initial=false) {
      const box = el('div','arr-start');
      if (initial) {
        const pattern=score.sections[index].pattern;
        const heading=el('div','tab-start-heading');
        const title=el('h2','','从节奏开始');
        const preset=button('',()=>tabs.choosePattern(),'tab-choose','选择节奏型');
        preset.append(el('span','',pattern.name));
        preset.title=pattern.name+(pattern.frames?.length===2?' · 两小节':'');
        heading.append(title,preset);
        const begin=(tick,{string=0,blank=false,token='C',frame=0}={}) => {
          clearTarget(); activeSection=index;
          if (blank) token=GuitarTab.encode(GuitarParts.noChord,{
            signature:pattern.signature,steps:pattern.steps.map(({beat})=>({beat,symbol:'·'}))
          });
          const tokens=!blank && pattern.frames?.length===2 ? ['C','C'] : ['C'];
          tokens[frame]=token;
          addTokens(tokens,false);
          const bar=track.bars.filter(b=>b.section===index)[frame];
          if (bar) tabs.select(bar,tick,{string,sound:!blank});
        };
        const choices=el('div','tab-start-buttons');
        choices.append(button(pattern.frames?.length===2?'套用两小节':'套用节奏',()=>begin(0),'tab-begin',pattern.frames?.length===2?'用当前节奏创建两个 C 小节':'用当前节奏创建 C 小节'),
          button('空白小节',()=>begin(0,{blank:true}),'tab-blank','只保留拍格，自由填音'));
        if (!source.value.trim()) choices.append(button('混合弹法示例',()=>{
          if (!undo.length && !redo.length && openExample?.()) return;
          clearTarget();
          activeSection=index;
          appendLines(example);
          scroll.scrollTop=0;
        },'tab-demo','加入四小节指弹与扫弦示例'));
        if (index===0 && score.sections[0].label==='前奏' && pattern.signature==='4/4' && !getLead()) {
          choices.append(button('低把位前奏',()=>{
            activeSection=0;
            appendLines([...startPair,...endings.low].join('\n'));
          },'tab-demo','加入 G、Em7、C、D 四小节指弹前奏'));
        }
        box.append(heading,tabs.example(pattern,begin),choices);
        box.append(el('p','','点拍位试听示例，点弦填品位，跨弦拖动扫弦'));
      } else box.append(el('h2','','加入和弦组'));
      const rows = el('div','tab-progressions');
      for (const names of [['C','G','Am','F'], ['G','D','Em','C'], ['Am','F','C','G']]) {
        const row = button('', () => {
          clearTarget(); activeSection = index;
          addTokens(names.slice());
          if (initial) {
            const header = sheet.querySelector('.arr-section.active .arr-section-head');
            scroll.scrollTop += header.getBoundingClientRect().top-scroll.getBoundingClientRect().top-4;
          }
        }, 'arr-progression', '加入 ' + names.join(' '));
        names.forEach(name => row.append(el('b','',name)));
        row.append(el('span','', '＋'));
        rows.append(row);
      }
      box.append(rows,button('粘贴歌词或和弦进行', () => pasteLyrics(index), 'arr-link'));
      return box;
    }
    function fillSectionMenu(select, selected) {
      GuitarRhythms.fill(select, selected, {inherit:true});
      select.options[0].after(new Option('连续小节换节奏…','range'),new Option('＋ 自编本段节奏','compose'));
    }
    function renderSection(sec, index) {
      const node = el('section', 'arr-section');
      node.dataset.section = index;
      if (reading() || listening) {
        if (sec.label) node.append(el('h3','arr-read-title',sec.label));
        let grid;
        for (const line of sec.lines) {
          const text=line.text || (line.segments?.[0]?.chord===null ? line.segments[0].text : '');
          if (text) {
            grid=null;
            node.append(el('p','arr-comment',text));
          }
          for (const item of line.segments || []) for (const bar of item.bars || []) {
            if (!grid) {grid=el('div','tab-grid');node.append(grid);}
            grid.append(tabs.renderBar(bar,listening ? 'listen' : 'reader'));
          }
        }
        return node;
      }
      const top = el('div','arr-section-head');
      const names = Array.from(new Set([...sectionChoices, sec.label || '主歌']));
      const name = choice('段落名称', names.map(n => [n,n]), sec.label || '主歌', value => rename(index, value));
      name.className = 'arr-section-name';
      top.append(name);
      if (sec.items.length || sec.lines.some(line => line.segments)) {
        const pattern = el('select');
        pattern.setAttribute('aria-label', '本段节奏');
        pattern.className = 'arr-section-rhythm';
        fillSectionMenu(pattern, patternByName(sec.style?.value));
        const previous = pattern.value;
        pattern.onchange = () => {
          if (pattern.value === 'range') {
            pattern.value = previous;
            const bar=track.bars.find(b=>b.section===index);
            if (bar) tabs.choosePattern(bar,bar.cells[0],'range');
            else status.textContent='请先添加小节';
            return;
          }
          if (pattern.value === 'compose') {
            pattern.value = previous;
            onWorkbench(index, sec);
            return;
          }
          const selected = patternById(pattern.value);
          changeStyle(index, pattern.value === '' ? '' : selected.custom ? selected.id : selected.name);
        };
        pattern.title = '本段节奏 · ' + sec.pattern.name;
        top.append(pattern, button('复制段落', () => addSection(index, true), 'arr-copy-section'));
      }
      node.append(top);
      if (!sec.lines.some(line => line.segments || line.type === 'comment')) {
        if (view === 'blocks') node.append(quickStart(index,true));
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
              grid = el('div', 'tab-grid');
              node.append(grid);
            }
            for (const bar of item.bars || []) grid.append(tabs.renderBar(bar));
          }
        }
      }
      if (sec.lines.some(line => line.segments) || score.sections.length > 1) {
        const grid=node.lastElementChild;
        if (node.children.length===2 && grid.classList.contains('tab-grid') && grid.childElementCount===1) {
          node.classList.add('single-bar');
        }
        const actions = el('div','arr-section-actions');
        if (view==='blocks' && sec.items.length) actions.append(button('＋ 小节', () => {
          clearTarget(); activeSection=index;
          const last=track.bars.findLast(b=>b.section===index);
          addTokens([last.cells.at(-1).name]);
          const added=track.bars.findLast(b=>b.section===index);
          tabs.select(added,0,{sound:false});
        },'arr-add-bar','追加一小节'));
        if (sec.lines.some(line => line.segments)) actions.append(button('和弦组', () => {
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
      if (!index && view==='blocks') introControls(node);
      return node;
    }

    function render(keepTrack=false) {
      if (!keepTrack) read();
      historyState();
      layout.classList.toggle('new-score',view==='blocks' && !source.value.trim());
      sheet.replaceChildren();
      if (view === 'lyrics' && score.sections.some(sec => sec.lines.length)) {
        sheet.append(el('p','arr-guide', '点字配和弦，点行尾「配拍」调整每个和弦占几拍。'));
      }
      if (view !== 'source') {
        score.sections.forEach((section, index) => sheet.append(renderSection(section, index)));
      }
      refreshTarget();
      tabs.refreshAudition();
      lastMark = null;
      mark(playing,playingOffset);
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
    function refreshIntro() {
      if (view!=='blocks' || listening || reading()) return;
      const node=sheet.querySelector('.arr-section[data-section="0"]');
      if (node) introControls(node);
    }
    function applyTab(bar,changes,entry) {
      const updated = GuitarTab.replace(source.value,changes);
      if (updated===source.value) return;
      // One in-place edit can include a default note and two typed digits.
      // Save each change, but keep the input mounted and undo them together.
      if (entry) {
        onStop();
        remember(entry);
        source.value=updated;
        read();
        if (!bar.section) refreshIntro();
        tabs.refreshNames(bar.index);
        onEdit();
        return;
      }
      const card = byId('tab-bar-'+bar.index);
      const standalone = bar.items.every(item => item.beat>=bar.beat && item.beat+item.duration<=bar.beat+bar.duration);
      // Point edits on long scores replace only this measure. Header, scroll
      // position and all unrelated lyric inputs stay where the performer left them.
      if (!card || !standalone || changes.some(c=>!bar.items.some(i=>i.start===c.start && i.textAt===c.end))) {
        edit(0,source.value.length,updated,{section:bar.section});
        return;
      }
      const old = track;
      onStop();
      remember();
      source.value=updated;
      clearTarget();
      activeSection=bar.section;
      read();
      const next = track.bars[bar.index];
      if (next && track.items.length===old.items.length && track.bars.length===old.bars.length && next.beat===bar.beat && next.duration===bar.duration &&
          next.pattern.signature===bar.pattern.signature) {
        const left=card.querySelector('.tab-scroll').scrollLeft;
        const replacement=tabs.renderBar(next);
        card.replaceWith(replacement);
        if (!bar.section) refreshIntro();
        tabs.refreshNames(next.index);
        replacement.querySelector('.tab-scroll').scrollLeft=left;
        refreshTarget();
      } else render();
      onEdit();
    }
    function rhythmReset(bar) {
      const items = bar.items.filter(i=>i.tab);
      const pattern = score.sections[bar.section].pattern;
      // Removing an extended token would erase an inline chord or change
      // an adjacent bar. In these cases only copy a compatible pattern once.
      const keepTiming = items.some(i=>i.tab.steps.some(s=>s.chord) ||
        i.beat<bar.beat || i.beat+i.duration>bar.beat+bar.duration);
      if (keepTiming && pattern.signature!==bar.pattern.signature) {
        return {label:'本段为 '+pattern.signature+'，保留原拍号'};
      }
      return {
        label:keepTiming?'套用本段节奏':'恢复跟随',
        run() {
          const changes = keepTiming ? GuitarTab.patches(bar,GuitarTab.retime(bar,GuitarRhythms.stepsAt(pattern,bar.frame),!pattern.frames)) :
            items.map(i=>({start:i.start,end:i.textAt,text:'['+GuitarTab.head(i.chord,i.length)+']'}));
          applyTab(bar,changes);
          reveal(byId('tab-bar-'+bar.index));
        }
      };
    }
    function barAction(bar,action) {
      const start = b => b.items[0].start;
      const end = b => b.items.at(-1).end;
      const text = b => source.value.slice(start(b),end(b));
      const opts = {section:bar.section};
      let focus = bar.index, changed=[bar];
      if (typeof action==='number') {
        const target = bar.index+action;
        const bars = track.bars.slice(Math.min(target,bar.index),Math.max(target,bar.index)+1);
        if (bars.some(b=>b.section!==bar.section || b.items.some(i=>i.beat<b.beat || i.beat+i.duration>b.beat+b.duration))) {
          status.textContent='请先在歌词谱里调整跨小节音符的时值';
          return;
        }
        changed=bars;
        const parts = bars.map(text);
        parts.splice(action<0?0:parts.length-1,0,parts.splice(action<0?parts.length-1:0,1)[0]);
        applyTab(bar,bars.map((b,i)=>({start:start(b),end:end(b),text:parts[i]})));
        focus=target;
      } else if (action==='remove') {
        edit(start(bar),end(bar),'',opts);
        focus=Math.min(focus,track.bars.length-1);
      } else {
        const name=bar.cells.at(-1).name;
        // Continuous input carries the exact grid (including triplets or
        // mixed subdivisions), without copying the previous bar's music.
        const tab=action==='continue' ? {
          signature:bar.pattern.signature,
          steps:bar.cells.map(c=>({beat:c.tick/GuitarTab.TICKS,symbol:'·'}))
        } : null;
        const next=action==='copy' ? text(bar) : '['+GuitarTab.encode(name,tab)+']';
        edit(end(bar),end(bar),next,opts);
        focus++;
      }
      if(getLead()){setLead(GuitarLead.reorder(getLead(),changed,action));onEdit();}
      reveal(byId('tab-bar-'+focus));
    }

    const tabs = GuitarTabEditor.mount({
      chord, patternById, drawDiagram, hear:onHear, play:onBeatPlay, barPreview, isPlaying, renderLyric, setPalette, fitPalette, reveal,
      cueBeat:bar=>cueBeat(bar,byId('leadOn').checked ? getLead()?.notes : undefined),
      track:()=>track, apply:applyTab, rhythmReset, barAction, onLibraryChange,
      cancelEntry(entry) { if (textGroup===entry) restore(undo,[]); },
      onSelect(index,beat,whole=false) {
        clearTarget();
        activeSection=index;
        refreshTarget();
        if (whole || !isPlaying()) {mark(-1);onCue(beat,whole);}
      }
    });
    function mark(index, localBeat = 0) {
      playing=index;
      playingOffset=localBeat;
      const item = track?.items[index];
      if (view==='blocks') {
        tabs.mark(item ? item.beat+localBeat : null);
        return;
      }
      tabs.mark(null);
      if (lastMark?.dataset.item===String(index)) return;
      if (lastMark) {
        lastMark.classList.remove('sounding');
        lastMark.removeAttribute('aria-current');
      }
      lastMark=item ? sheet.querySelector('[data-item="'+index+'"]') : null;
      if (lastMark) {
        lastMark.classList.add('sounding');
        lastMark.setAttribute('aria-current','true');
        reveal(lastMark);
      }
    }
    function keyboard(event) {
      if (options.open || paste.open || event.isComposing || event.defaultPrevented) return;
      if (listening) return;
      if (tabs.shortcut(event)) return;
      if (event.key==='Escape' && tabs.editing) {
        const last=tabs.target;
        tabs.clear();
        last?.focus({preventScroll:true});
        event.preventDefault();
        return;
      }
      if (event.key === 'Escape' && (selected !== null || anchor)) {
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
      viewPlace:tabs.viewPlace,
      cueMeasure(index,tick=0){
        const bar=track.bars[index];
        if(!bar || view!=='blocks')return;
        if(tick>0)tabs.select(bar,tick,{sound:false,keepFolded:true});
        else tabs.cueBar(index);
        tabs.restorePlace({id:'tab-bar-'+index,y:14});
      },
      open(place,withPickup=false) {
        allowPickup=withPickup;
        undo.length = redo.length = 0;
        activeSection = 0; playing = -1; textGroup = null;
        octave.value = '4'; length.value = '1'; custom.value = 'C';
        byId('arrWords').value = '';
        paletteChoice=null;
        listenOnly(false);
        setView('blocks'); setTool('pads'); syncCustom(); renderKeys();
        tabs.restorePlace(place);
      },
      refresh() {
        if (style.value!==lastPattern) remember();
        clearTarget(); render();
      },
      setMelody(lead) {
        onStop(); remember(); setLead(lead); refreshIntro(); onEdit();
      },
      changeCapo(capo) {
        const tuning=getTuning();
        if(!tuning || tuning.capo===capo)return;
        remember(); setTuning({...tuning,capo}); tabs.refreshPitch();
      },
      transpose(text,lead=getLead(),tuning=getTuning()) {
        onStop(); remember(); source.value = text; setTuning(tuning); setLead(lead);
        clearTarget(); render();
      },
      track:() => track, sections:() => score.sections, mark, keyboard, displayName,
      setLyrics(lines){
        if(listening || reading())return;
        const changes=GuitarLyrics.patches(track.bars,lines);
        if(changes.length)edit(0,source.value.length,GuitarTab.replace(source.value,changes));
      },
      previewBar:tabs.previewBar,refreshAudition:tabs.refreshAudition,
      setSectionPattern(index, pattern) { changeStyle(index,pattern.id); },
      refreshRhythms() {
        tabs.refreshNames();
        for (const select of sheet.querySelectorAll('.arr-section-rhythm')) {
          fillSectionMenu(select,select.value === '' ? null : patternById(select.value));
        }
      },
      hasDialog:() => options.open || paste.open || byId('ctTune').open || !!layout.querySelector('dialog[open]')
    };
  }

  return {parse, music, timeline, introChoices, openingPlan, switchOpening, notesFor, rests, barNotes, cueBeat, chordBars, previewTrack, progression, splitWord, harmonyPatches, workbenchChords, mount};
})();
