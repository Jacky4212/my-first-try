'use strict';
const GuitarParts = (() => {
  const tuning = [40,45,50,55,59,64];
  const noChord='N.C.';
  const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  function pc(name){
    return (({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[name[0]]+(name[1]==='#'?1:name[1]==='b'?-1:0)+12)%12;
  }
  // Movable voicings rooted on the fifth string, relative to open A.
  const shapes = {
    '':[-1,0,2,2,2,0],m:[-1,0,2,2,1,0],'7':[-1,0,2,0,2,0],
    maj7:[-1,0,2,1,2,0],m7:[-1,0,2,0,1,0],sus2:[-1,0,2,2,0,0],sus4:[-1,0,2,2,3,0],
    '5':[-1,0,2,2,-1,-1],'6':[-1,0,2,2,2,2],m6:[-1,0,2,2,1,2],
    add9:[-1,0,2,4,2,0],dim:[-1,0,1,2,1,-1],dim7:[-1,0,1,2,1,2],
    aug:[-1,0,3,2,2,1],m7b5:[-1,0,1,0,1,-1], '9':[-1,12,11,12,12,-1]
  };
  function chord(input,known){
    const name=input.trim().replace(/♯/g,'#').replace(/♭/g,'b');
    // A free tablature measure has no chord fingering. The open strings
    // are the starting positions for explicitly written notes.
    if(name===noChord)return {name,strings:[0,0,0,0,0,0],baseFret:1};
    if(Object.hasOwn(known,name))return known[name];
    const m=/^([A-G][b#]?)(m7b5|maj7|dim7|sus[24]|add9|aug|dim|m7|m6|m|[5679])?(?:\/([A-G][b#]?))?$/.exec(name);
    if(!m)return null;
    const root=pc(m[1]),quality=m[2]||'',canonical=names[root]+quality;
    let strings;
    if(known[canonical]) strings=known[canonical].strings.slice();
    else if(quality==='9'){
      // Root, major third, minor seventh, ninth (C9 at x3233x).
      const fret=(root+3)%12 || 12;
      strings=[-1,fret,fret-1,fret,fret,-1];
    }else strings=shapes[quality].map(f=>f<0?f:f+(root+3)%12);
    if(m[3] && pc(m[3])!==root){
      const bass=pc(m[3]);
      let best=null;
      for(let j=0;j<4;j++){
        const fret=(bass-tuning[j]%12+12)%12, candidate=strings.map((f,i)=>i<j?-1:i===j?fret:f);
        const pitches=candidate.flatMap((f,i)=>f<0?[]:[tuning[i]+f]);
        const desired=strings.flatMap((f,i)=>f<0?[]:[(tuning[i]+f)%12]);
        if(pitches.length<3 || Math.min(...pitches)!==pitches[0] || !desired.every(n=>pitches.some(p=>p%12===n)))continue;
        const frets=candidate.filter(f=>f>0), spread=Math.max(...frets)-Math.min(...frets);
        if(spread<=4 && (!best||spread<best.spread))best={spread,strings:candidate};
      }
      if(!best)return null;
      strings=best.strings;
    }
    const frets=strings.filter(f=>f>0);
    return {name,strings,baseFret:Math.max(...frets)>5?Math.min(...frets):1};
  }
  function eventToken(token){
    const m=/^@(R|[A-G][#b]?[2-6])(?::(0\.25|0\.5|1|1\.5|2|3|4))?$/.exec(token);
    if(!m)return null;
    const duration=Number(m[2]||1);
    if(m[1]==='R')return {duration,rest:true};
    const pitch=12*(Number(m[1].slice(-1))+1)+pc(m[1].slice(0,-1));
    if(pitch<40||pitch>88)return null;
    return {pitch,duration};
  }
  // The interface labels the thin E as string 1. Chord shapes store the low
  // E first, so keep this conversion in one place for the fretboard and sound.
  function fretFor(step,string,shape) {
    return step.symbol==='品' ? step.fret : step.frets?.[string] ?? shape?.[6-string];
  }
  function stringsFor(step,shape) {
    const action=step.symbol;
    if(action==='·' || !shape)return [];
    if(action==='品')return step.strings.slice(0,1);
    const sounding=tuning.map((_,i)=>i).filter(i=>fretFor(step,6-i,shape)>=0);
    if(!sounding.length)return [];
    const high=n=>sounding[Math.max(0,sounding.length-n)];
    const bass=sounding[0];
    let strings=sounding;
    if(step.strings){
      strings=sounding.filter(i=>step.strings.includes(6-i));
      if(action==='↑')strings.reverse();
    }else if(action==='↑')strings=sounding.slice(-3).reverse();
    else if(action==='⇓')strings=sounding.slice(0,3);
    else if(action==='低')strings=[bass];
    else if(action==='交')strings=[sounding.find(j=>j>bass && (tuning[j]+shape[j]-tuning[bass]-shape[bass]+12)%12===7)??sounding[1]??bass];
    else if(action==='双')strings=[high(2),high(1)];
    else if(action==='对')strings=[high(3),high(2)];
    else if(action==='齐')strings=[...new Set([bass,high(3),high(2)])];
    else if(action==='捏')strings=[...new Set([bass,high(2),high(1)])];
    else if(/[1-6]/.test(action))strings=[high(Number(action))];
    return strings.map(index=>6-index);
  }

  // The first string stays on the written beat. The pick accelerates over
  // the middle strings, and the lighter return stroke travels faster.
  function strumDelay(index,up,tempo,beat) {
    const seconds=(up ? .0076 : .0108) * Math.max(.68,Math.min(1.12,Math.sqrt(90/tempo)));
    const distance=[0,1.1,2.08,2.96,3.88,4.92][index] ?? index;
    return distance*seconds*(1+.068*Math.sin(beat*5.2))*tempo/60;
  }

  // A full bar, a beat preview and an edited accompaniment share timing,
  // stroke order and capo. A blank slot lets the previous note ring.
  function strokeNotes(steps,duration,shape,capo,tempo){
    const notes=[];
    const attacks=steps.filter(step=>step.symbol!=='·');
    attacks.forEach((step,i)=>{
      const {symbol:action,beat:onset,barEnd}=step;
      const frets=step.shape || shape;
      const strings=stringsFor(step,frets);
      if(!strings.length)return;
      const strum='↓↑⇓'.includes(action);
      const end=barEnd ?? duration;
      // Follow sounding attacks, not the number of empty cells in the editor.
      // Give a fast final stroke its local pulse, capped at half a beat.
      const previous=attacks[i-1];
      const pulse=previous && (previous.barEnd ?? duration)===end ? Math.min(.5,onset-previous.beat) : .5;
      const trailingBeats=action!=='×' && (attacks[i+1]?.beat ?? duration)>=end ?
        Math.max(0,end-onset-pulse) : 0;
      const up=action==='↑';
      // Fit a sweep inside the time available, including very fast
      // sixteenth-note and compound-meter returns.
      const span=Math.min(end,attacks[i+1]?.beat ?? end)-onset;
      strings.forEach((string,k)=>{
        const j=6-string, fret=fretFor(step,string,frets);
        const delay=strum ? strumDelay(k,up,tempo,onset) : action==='×' ? k*.004*tempo/60 : 0;
        const beat=onset+Math.min(delay,span*k/strings.length);
        notes.push({beat,duration:action==='×'?Math.min(.085*tempo/60,end-beat):end-beat,
          trailingBeats,
          pitch:tuning[j]+fret+Number(capo),string,strum,up,muted:action==='×',
          velocity:action==='×'?48:action==='↑'?63:onset===0?96:Number.isInteger(onset)?84:74});
      });
    });
    return notes;
  }
  function patternNotes(pattern,shape,capo,tempo){
    return strokeNotes(pattern.steps,pattern.meter,shape,capo,tempo);
  }
  return {chord,noChord,eventToken,patternNotes,strokeNotes,stringsFor,fretFor,strumDelay,tuning,names};
})();
