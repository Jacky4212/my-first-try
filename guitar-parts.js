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
  // A slash bass is part of the harmony. When substituting the bass on an
  // open chord would lose another tone, find a compact inversion instead.
  const inversions=new Map();
  function inversion(shape,bass){
    const pcs=new Set(shape.flatMap((f,i)=>f<0?[]:[(tuning[i]+f)%12]));
    const key=bass+':'+[...pcs].sort().join(',');
    if(inversions.has(key))return inversions.get(key)?.slice();
    const strings=Array(6).fill(-1);
    let best=null, lowest=Infinity;
    function search(i,last,low,high,tones,n,skips,fingers){
      if(fingers>4 || pcs.size-tones.size>6-i)return;
      if(i===6){
        if(n<3 || [...pcs].some(p=>!tones.has(p)))return;
        const cost=high+(high?high-low:0)*2+fingers+skips*3-n*2;
        if(cost<lowest){lowest=cost;best=strings.slice();}
        return;
      }
      strings[i]=-1;
      search(i+1,last,low,high,tones,n,skips+(n?1:0),fingers);
      if(!n && i>2)return;
      for(const pc of n?pcs:[bass]){
        const f=(pc-tuning[i]%12+12)%12;
        if(tuning[i]+f<=last)continue;
        const nextLow=f?Math.min(low,f):low, nextHigh=Math.max(high,f);
        if(nextHigh-nextLow>4)continue;
        // A partial barre may cover equal frets with only higher frets in between.
        let press=f?1:0;
        for(let j=i-1;j>=0 && strings[j]>=f;j--)if(strings[j]===f){press=0;break;}
        strings[i]=f;
        search(i+1,tuning[i]+f,nextLow,nextHigh,
          pcs.has(pc)?new Set(tones).add(pc):tones,n+1,skips,fingers+press);
      }
    }
    search(0,-1,24,0,new Set(),0,0,0);
    inversions.set(key,best);
    return best?.slice();
  }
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
      // Prefer a low bass over a treble-only triad in the top three strings.
      const low=best?.strings.findIndex(f=>f>=0);
      if(!best || tuning[low]+best.strings[low]>51){
        const alternative=inversion(strings,bass);
        if(alternative)best={strings:alternative};
      }
      if(!best)return null;
      strings=best.strings;
    }
    const frets=strings.filter(f=>f>0);
    return {name,strings,baseFret:Math.max(...frets)>5?Math.min(...frets):1};
  }
  // All editors use the same 12 ticks per pulse. Decimal quarter beats
  // and exact fractions (including compound meter) share one validator.
  function durationOf(value) {
    const token=String(value);
    if(!/^(?:[0-4](?:\.\d{1,2})?|\.\d{1,2}|\d{1,2}\/(?:2|3|4|6|12))$/.test(token))return null;
    const [n,d=1]=token.split('/').map(Number),ticks=n*12/d;
    return Number.isInteger(ticks) && ticks>0 && ticks<=48 ? ticks/12 : null;
  }
  function durationText(value) {
    if(typeof value==='string')return value;
    const n=Math.round(value*12);
    if(n%3===0)return String(n/12);
    const unit=n%4===0?4:n%2===0?2:1;
    return (n/unit)+'/'+(12/unit);
  }
  function eventToken(token){
    const m=/^@(R|[A-G][#b]?[2-6])(?::([^:]+))?$/.exec(token);
    if(!m)return null;
    const duration=durationOf(m[2]||1);
    if(!duration)return null;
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
  function strumDelay(index,up,tempo,beat,gentle=false) {
    const spacing=gentle ? (up ? .046 : .054) : (up ? .0076 : .0108);
    const seconds=spacing * Math.max(.68,Math.min(1.12,Math.sqrt(90/tempo)));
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
      const gentle=strum && step.gentle===true;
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
      const velocity=action==='×'?48:up?63:onset===0?96:Number.isInteger(onset)?84:74;
      // Record the fretting hand only at a new grip. A melody note on one
      // string doesn't re-finger the other five. Frets are relative to capo.
      const change=!previous || previous.barEnd<=onset || step.chord;
      const grip=change && frets.some(f=>f!==0) ? frets : null;
      strings.forEach((string,k)=>{
        const j=6-string, fret=fretFor(step,string,frets);
        const delay=strum ? strumDelay(k,up,tempo,onset,gentle) : action==='×' ? k*.004*tempo/60 : 0;
        const beat=onset+Math.min(delay,span*k/strings.length);
        notes.push({beat,duration:action==='×'?Math.min(.085*tempo/60,end-beat):end-beat,
          trailingBeats,
          pitch:tuning[j]+fret+Number(capo),string,fret,strum,up,muted:action==='×',
          ...(k===0 && grip ? {grip} : {}),
          ...(k===0 && action==='×' && !step.strings ? {muteAll:true} : {}),
          ...(gentle ? {gentle:true,strokeOffset:beat-onset} : {}),
          velocity:gentle ? Math.round(velocity*(.76-.014*k)) : velocity});
      });
    });
    return notes;
  }
  // Reused picking gestures follow the new chord, with one fallback bass
  // string when every requested string is muted on that fingering.
  function rhythmStep(step,shape){
    if(!step.strings || !shape || step.frets || step.fret!=null)return step;
    const strings=step.strings.filter(n=>shape[6-n]>=0);
    if(strings.length===step.strings.length)return step;
    const bass=shape.findIndex(f=>f>=0);
    if(!strings.length && bass>=0)strings.push(6-bass);
    return {...step,strings};
  }
  function patternNotes(pattern,shape,capo,tempo,index=0){
    const steps=pattern.frames?pattern.frames[index%pattern.frames.length].map(s=>rhythmStep(s,shape)):pattern.steps;
    return strokeNotes(steps,pattern.meter,shape,capo,tempo);
  }
  return {chord,noChord,durationOf,durationText,eventToken,rhythmStep,patternNotes,strokeNotes,stringsFor,fretFor,strumDelay,tuning,names};
})();
