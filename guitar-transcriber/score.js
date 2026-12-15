'use strict';

// Both the local service and the in-browser analyser use concert MIDI pitches,
// zero-based bar-local beats for guitar and absolute beats for the vocal line.
const GuitarTranscription = (()=>{
  const tuning=[64,59,55,50,45,40];
  const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const pcs={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
  const silent='N.C.';
  const allowed=/^(?:[A-G][b#]?(?:m7b5|maj7|dim7|sus[24]|add9|aug|dim|m7|m6|m|[5679])?(?:\/[A-G][b#]?)?|N\.C\.)$/;
  const clean=(s,n=100)=>typeof s==='string'?s.trim().slice(0,n):'';
  const validName=s=>typeof s==='string' && allowed.test(s);
  function pulseMap(value,limit){
    const rows=value?.rows;
    if(!Array.isArray(rows) || !rows.length || rows.length>Math.min(12000,limit) ||
       !rows.every(r=>Array.isArray(r) && r.length===25 &&
         r.every(n=>Number.isInteger(n) && n>=0 && n<=255)))return null;
    const ms=value.ms;
    const validTimes=Array.isArray(ms) && ms.length===rows.length && ms[0]===0 &&
      ms.every((t,i)=>Number.isInteger(t) && t<=900000 && (!i || t>ms[i-1]));
    return {locked:value.locked===true,rows,...(validTimes?{ms}:{})};
  }
  function preferences(value,meter){
    if(!value || !['auto','regular','half'].includes(value.feel) ||
       !['auto','pick','strum'].includes(value.style) ||
       value.pickup!=='auto' && !Array.from({length:meter*2},(_,i)=>String(i/2)).includes(value.pickup))
      return undefined;
    return {active:value.active===true,feel:value.feel,pickup:value.pickup,style:value.style};
  }
  function pc(note){return (pcs[note[0]]+(note[1]==='b'?-1:note[1]==='#'?1:0)+12)%12;}
  function shift(chord,semitones) {
    if (!validName(chord) || chord===silent) return silent;
    return chord.replace(/(^|\/)([A-G][#b]?)/g,(_,prefix,root)=>prefix+names[(pc(root)+semitones+120)%12]);
  }
  function suggest(key) {
    return ({'A#':3,'D#':3,'G#':1,'C#':1,'F#':2,'F':1,'B':2})[shift(key,0)] || 0;
  }
  function cleanLead(notes) {
    if (!Array.isArray(notes)) return [];
    return notes.filter(n=>Number.isInteger(n?.pitch) && n.pitch>=21 && n.pitch<=108 &&
      Number.isFinite(n.beat) && n.beat>=0 && Number.isFinite(n.duration) && n.duration>0)
      .map(({beat,pitch,duration})=>({beat,pitch,duration})).sort((a,b)=>a.beat-b.beat);
  }
  function leadFor(lead,capo,start=0,end=Infinity) {
    if (!lead?.notes?.length) return [];
    const shift=capo-lead.capo;
    const out=[];
    for(const n of lead.notes) {
      const at=Math.max(start,n.beat), stop=Math.min(end,n.beat+n.duration);
      if (stop>at) out.push({beat:at-start,pitch:n.pitch+shift,duration:stop-at});
    }
    return out;
  }
  function chordGuess(notes) {
    if (!notes.length) return silent;
    const weight=Array(12).fill(0);
    for (const n of notes) weight[n.pitch%12]+=Math.min(n.duration,2)*n.velocity/96;
    if (weight.filter(Boolean).length<3) return silent;
    let best=0, name=silent;
    for (let root=0;root<12;root++) for (const [kind,third] of [['',4],['m',3]]) {
      const quality=weight[root]+weight[(root+third)%12]+weight[(root+7)%12];
      if (!weight[root] || !weight[(root+third)%12] || !weight[(root+7)%12])continue;
      if (quality>best) {best=quality;name=names[root]+kind;}
    }
    return name;
  }

  // Keep a separate assignment for each played string. Do not clamp a low
  // pitch into a wrong open string just to make it fit under a high capo.
  function assign(notes,capo=0) {
    const sorted=notes.slice().sort((a,b)=>a.pitch-b.pitch || b.velocity-a.velocity);
    let states=new Map([[0,{cost:0,notes:[]}]]);
    for (const n of sorted) {
      const choices=new Map(states);
      for (let i=0;i<6;i++) {
        const bit=1<<i, string=i+1, fret=n.pitch-tuning[i]-capo;
        if (fret<0 || fret+capo>24) continue;
        for (const [mask,state] of states) {
          if (mask & bit) continue;
          const saved=string===n.string && fret===n.fret;
          const excess=Math.max(0,...state.notes.map(m=>fret && m.fret?Math.abs(m.fret-fret)-4:0));
          const cost=state.cost+fret*.4+excess*5+(mask&(bit-1)?4:0)-(n.velocity||80)*.09-(saved?50:0);
          const next=mask|bit;
          if (choices.has(next) && choices.get(next).cost<=cost) continue;
          choices.set(next,{cost,notes:state.notes.concat({...n,string,fret})});
        }
      }
      states=choices;
    }
    return [...states.values()].sort((a,b)=>b.notes.length-a.notes.length || a.cost-b.cost)[0].notes;
  }
  function group(notes,meter,demo=false) {
    const byTick=new Map();
    for(const n of notes){
      const tick=demo?0:Math.min(meter*12-1,Math.round(n.beat*12));
      if (!byTick.has(tick)) byTick.set(tick,[]);
      byTick.get(tick).push(n);
    }
    return byTick;
  }
  function finger(notes,capo,meter=4){
    return [...group(notes,meter).values()].flatMap(ns=>assign(ns,capo));
  }
  function normalize(raw) {
    if (!Array.isArray(raw?.bars) || !raw.bars.length || raw.bars.length>1500)
      throw new Error('未找到可用的小节，请选择扒谱结果 JSON。');
    const meter=raw.meter===3?3:4;
    const tempo=Math.round(Number(raw.tempo)) || 90;
    if (tempo<20 || tempo>300) throw new Error('速度应在 20 到 300 BPM 之间。');
    let count=0, chords=0;
    const bars=raw.bars.map((bar,index)=>{
      if (!Array.isArray(bar?.notes) || bar.notes.length>480) throw new Error('第 '+(index+1)+' 小节无法读取。');
      const notes=bar.notes.map(n=>{
        const {pitch,beat,duration}=n;
        if (!Number.isInteger(pitch) || pitch<0 || pitch>127 ||
          !Number.isFinite(beat) || beat<0 || beat>=meter || !Number.isFinite(duration) || duration<=0)
          throw new Error('第 '+(index+1)+' 小节的音高或拍位有误。');
        return {pitch,beat,duration:Math.min(duration,64),string:Number(n.string)||0,fret:Number(n.fret)||0,
          velocity:Math.max(1,Math.min(127,Number(n.velocity)||80)),stroke:n.stroke==='down'?'down':n.stroke==='up'?'up':null};
      });
      count+=notes.length;
      const changes=[];
      for(const c of Array.isArray(bar.changes)?bar.changes:[]){
        if(validName(c?.name) && Number.isInteger(c.beat) && c.beat>=0 && c.beat<meter &&
           c.beat>(changes.at(-1)?.beat??-1)) changes.push({beat:c.beat,name:c.name,score:c.score});
      }
      if(!changes.length || changes[0].beat) changes.unshift({beat:0,name:validName(bar.chord)?bar.chord:chordGuess(notes)});
      chords+=changes.filter(c=>c.name!==silent).length;
      return {index,notes,changes,chord:changes[0].name};
    });
    const melody=cleanLead(raw.melody).filter(n=>n.beat<bars.length*meter);
    if(!count && !melody.length && !chords) throw new Error('这段音频没有识别到可用音符。');
    const sections=(Array.isArray(raw.sections)?raw.sections:[])
      .filter(s=>Number.isInteger(s?.bar) && s.bar>=0 && s.bar<bars.length && /^[\w\u3400-\u9fff ·-]{1,20}$/.test(s.label))
      .map(s=>({bar:s.bar,label:s.label,pattern:Number.isInteger(s.pattern)?s.pattern:null}));
    const key=typeof raw.key==='string' && /^[A-G][b#]?$/.test(raw.key)?raw.key:'';
    const lyrics=raw.lyrics?.length?GuitarLyrics.normalize(raw.lyrics):[];
    return {version:2,title:clean(raw.title)||'未命名曲谱',artist:clean(raw.artist,60),key,tempo,meter,bars,sections,
      lyrics,lyricSource:lyrics.length && raw.lyricSource==='asr'?'asr':'',
      pulse:pulseMap(raw.pulse,(bars.length+1)*meter*2),separated:raw.separated===true,
      mode:raw.mode==='guitar'?'guitar':'song',
      simple:preferences(raw.simple,meter),
      duration:Number(raw.duration)>0?Number(raw.duration):Number((bars.length*meter*60/tempo).toFixed(1)),
      suggested_capo:Number.isInteger(raw.suggested_capo) && raw.suggested_capo>=0 && raw.suggested_capo<=12?
        raw.suggested_capo:suggest(key),
      note_count:count,chord_count:chords,num_bars:bars.length,melody,omitted:Number(raw.omitted)||0,
      warnings:Array.isArray(raw.warnings)?raw.warnings.map(s=>clean(s,180)).filter(Boolean).slice(0,4):[],
      engine:clean(raw.engine,16),demo:raw.demo===true,
      midi_url:/^\/outputs\/[0-9a-f]{12}\.mid$/.test(raw.midi_url)?raw.midi_url:null};
  }

  // A chord chart inherits the song/section rhythm. A note chart pins
  // individual frets, with rests in every remaining eighth-note slot.
  function arrange(data,mode,capo,resolve) {
    const meter=data.meter, signature=meter+'/4', lines=[];
    const words=data.lyrics?.length?GuitarLyrics.group(GuitarLyrics.rawBars(data),data.lyrics):[];
    if(mode==='chords' && !data.chord_count)throw new Error('未辨认出和弦，请按音符编辑。');
    const transpose=name=>{
      const symbol=data.demo || !capo?name:shift(name,-capo);
      if(symbol!==silent && !resolve(symbol))throw new Error('无法演奏 '+symbol+'，请尝试换一套指法。');
      return symbol;
    };
    let omitted=0;
    for(const [i,bar] of data.bars.entries()){
      const sec=data.sections.find(s=>s.bar===i);
      if(sec){
        lines.push('{sov: '+sec.label+'}');
        const preset=sec.pattern!=null && GuitarRhythms.byId(sec.pattern);
        if(mode==='chords' && preset && preset.signature===signature)lines.push('{rhythm: '+preset.name+'}');
      }
      const changes=bar.changes.map(c=>({...c,name:transpose(c.name)}));
      if(mode==='chords'){
        lines.push(changes.map((c,k)=>{
          const length=(changes[k+1]?.beat??meter)-c.beat;
          return '['+c.name+(length===meter?'':':'+length)+']'+(!k && words[i] || '');
        }).join(''));
        continue;
      }
      const grid=new Map();
      for (let tick=0;tick<meter*12;tick+=6)grid.set(tick,{symbol:'·'});
      for (const [tick,notes] of group(bar.notes,meter,data.demo)){
        const placed=assign(notes,data.demo?0:capo);
        omitted+=notes.length-placed.length;
        if(!placed.length)continue;
        const pins=Object.fromEntries(placed.map(n=>[n.string,n.fret]));
        const stroke=data.demo?'down':placed[0].stroke;
        const symbol=stroke==='down'?'↓':stroke==='up'?'↑':'拨';
        grid.set(tick,GuitarTab.voicing(symbol,placed.map(n=>n.string),pins));
      }
      const steps=[...grid.keys()].sort((a,b)=>a-b).map(tick=>{
        const change=tick && changes.find(c=>c.beat*12===tick);
        return {...grid.get(tick),beat:tick/12,...(change?{chord:change.name}:{})};
      });
      const token=GuitarTab.encode(changes[0].name,{steps,signature});
      if(!GuitarTab.decode(token))throw new Error('第 '+(i+1)+' 小节过密，请使用和弦编配。');
      lines.push('['+token+']'+(words[i]||''));
    }
    const lead=data.melody.length?{lead:{capo,notes:data.melody.map(n=>({...n}))}}:{};
    return {title:data.title,artist:data.artist,key:data.key,capo:String(capo),
      tempo:String(data.tempo),pattern:meter===3?12:24,content:lines.join('\n'),omitted,...lead};
  }
  // The recommended capo revoices a new chart at the recording's pitch.
  // A capo chosen in the result viewer raises the existing concert chart.
  function importTuning(data,mode,selected){
    const auto=mode==='chords' && selected==null && !data.demo;
    const anchor=auto?data.suggested_capo:0;
    return {anchor,capo:selected??anchor,shapeKey:GuitarKeys.add(data.key,-anchor)};
  }
  function forEditor(data,mode,selected,resolve,includeLead=true){
    const {anchor,capo,shapeKey}=importTuning(data,mode,selected);
    const draft=arrange(includeLead?data:{...data,melody:[]},mode,anchor,resolve);
    return {...draft,shapeKey,capo:String(capo)};
  }
  function preview(data,capo,fromBeat=0){
    if(!capo)return {...data,fromBeat};
    const raise=n=>({...n,pitch:n.pitch+capo});
    return {...data,fromBeat,bars:data.bars.map(bar=>({...bar,notes:bar.notes.map(raise)})),
      melody:data.melody.map(raise)};
  }
  return {normalize,shift,suggest,group,assign,finger,arrange,leadFor,cleanLead,chordGuess,
    importTuning,forEditor,preview};
})();
