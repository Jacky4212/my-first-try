'use strict';
const GuitarParts = (() => {
  const tuning = [40,45,50,55,59,64];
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
  function patternNotes(pattern,shape,capo,tempo){
    const notes=[], grid=Array.from(pattern[2]),meter=pattern[3];
    const sounding=tuning.map((_,i)=>i).filter(i=>shape[i]>=0);
    const lastAttack=grid.reduce((last,action,i)=>action==='·'?last:i,-1);
    grid.forEach((action,i)=>{
      if(action==='·')return;
      let strings=sounding;
      if(action==='↑')strings=sounding.slice(-3).reverse();
      else if(action==='低')strings=sounding.slice(0,1);
      else if(action==='交')strings=[sounding.find(j=>j>sounding[0] && (tuning[j]+shape[j]-tuning[sounding[0]]-shape[sounding[0]]+12)%12===7)??sounding[1]??sounding[0]];
      else if(/[123]/.test(action))strings=[sounding[Math.max(0,sounding.length-Number(action))]];
      let slot=i;
      if(pattern[4]==='swing' && i%2)slot+=1/3;
      strings.forEach((j,k)=>{
        const beat=slot*meter/grid.length+(action==='合'?0:k*.008*tempo/60);
        notes.push({beat,duration:action==='×'?Math.min(.13*tempo/60,meter-beat):meter-beat,
          trailingBeats:i===lastAttack && action!=='×'?(grid.length-1-i)*meter/grid.length:0,
          pitch:tuning[j]+shape[j]+capo,string:6-j,strum:'↓↑'.includes(action),
          velocity:action==='↑'||action==='×'?63:(i===0?96:82)});
      });
    });
    return notes;
  }
  return {chord,eventToken,patternNotes,names};
})();
