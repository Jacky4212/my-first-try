'use strict';

// A separate, guitar-only arrangement. The measured notes, lead, tempo
// and detailed chord changes stay available in the original transcription.
const GuitarEasy=(()=>{
  const K=GuitarKeys, R=GuitarRhythms, T=GuitarTranscription;
  const silent='N.C.';
  const sum=v=>v.reduce((a,b)=>a+b,0);
  const mean=v=>sum(v)/Math.max(1,v.length);
  function unit(v){
    const scale=Math.hypot(...v)||1;
    return v.map(n=>n/scale);
  }

  // Compare the pitch content on both sides of a possible bar line.
  // Adjacent beat positions alone would overreact to arpeggios and fills.
  function contrasts(rows,tempo){
    const vectors=rows.map(r=>r[0]<6 ? Array(24).fill(0) :
      unit(r.slice(1,13)).concat(unit(r.slice(13))));
    const radius=Math.max(2,Math.round(tempo/36));
    return rows.map((_,i)=>{
      const n=Math.min(i,rows.length-i,radius);
      if(!n)return 0;
      let body=0,bass=0;
      for(let k=0;k<24;k++){
        let diff=0;
        for(let j=0;j<n;j++)diff+=vectors[i+j][k]-vectors[i-1-j][k];
        if(k<12)body+=diff*diff;
        else bass+=diff*diff;
      }
      return (.45*Math.sqrt(body)+.55*Math.sqrt(bass))/n;
    });
  }
  function alignment(curve,meter,scale){
    const width=meter*2*scale;
    let best={scale,start:0,score:0};
    for(let start=0;start<width;start+=scale){
      const edges=[];
      for(let i=start||width;i<curve.length-scale;i+=width)edges.push(curve[i]);
      const score=mean(edges);
      // Don't turn a single offbeat fill into a pickup for the whole song.
      if(!start || (edges.length>=4 && score>best.score+(best.start ? 0 : .075)))
        best={scale,start,score};
    }
    return best;
  }
  function timing(data){
    const {tempo,meter,pulse}=data;
    const curve=contrasts(pulse.rows,tempo);
    const regular=alignment(curve,meter,1), half=alignment(curve,meter,2);
    // Only halve a quick pulse if alternate bar lines consistently carry
    // substantially more harmonic change. Manual BPM always wins.
    const slower=!pulse.locked && tempo>=116 && curve.length>=meter*4*5 &&
      half.score>Math.max(.42,regular.score*1.16,regular.score+.10);
    return {regular,half,auto:slower ? half : regular};
  }
  function keyOf(rows){
    const votes=Array(12).fill(0);
    for(const row of rows)if(row[0]>=6){
      for(let i=0;i<12;i++)votes[i]+=row[1+i]+.55*row[13+i];
    }
    const weights=[1,-.75,.4,-.7,.65,.65,-.65,.8,-.75,.6,-.65,.15];
    const scores=votes.map((_,root)=>sum(weights.map((w,i)=>w*votes[(root+i)%12])));
    return K.choices[scores.indexOf(Math.max(...scores))];
  }
  function chord(rows,key){
    const body=Array(12).fill(0), bass=Array(12).fill(0);
    let sounds=0;
    for(let i=0;i<rows.length;i++){
      const row=rows[i];
      if(row[0]<6)continue;
      sounds++;
      // Favour the bass on the downbeat over passing notes near the end.
      const weight=i<rows.length/2 ? 1.25 : .75;
      const strongest=Math.max(...row.slice(13));
      for(let p=0;p<12;p++){
        body[p]+=row[p+1];
        // Combine duration and strength. An unusually loud passing bass
        // should not drown out the root held through the rest of the bar.
        const vote=strongest>45 && row[p+13]===strongest ? 255 : 0;
        bass[p]+=(row[p+13]+vote)*weight;
      }
    }
    const threshold=sum(body)*.055;
    if(!sounds || body.filter(n=>n>threshold).length<2)return silent;
    // A high voicing can have only one low frame, often a neighbouring
    // chord leaking across the bar line. Let sustained bass outweigh it.
    const x=unit(body), scale=Math.max(Math.hypot(...bass),.75*255*sounds);
    const low=bass.map(v=>v/scale);
    let best=-1,name=silent;
    for(let p=0;p<12;p++)for(const minor of [false,true]){
      const degree=(p-key+12)%12;
      const inKey=(minor?[2,4,9]:[0,5,7]).includes(degree);
      const third=x[(p+(minor?3:4))%12], fifth=x[(p+7)%12];
      const seventh=x[(p+10)%12];
      const score=x[p]+.85*third+.67*fifth+1.18*low[p]+(inKey?.36:0)+
        (minor?.28*seventh:0);
      if(score>best){
        best=score;
        name=K.choices[p]+(minor ? (seventh>.24 ? 'm7' : 'm') : '');
      }
    }
    return name;
  }

  // Look at the whole progression, not just the key name. Choose the
  // smallest useful capo when two sets of open shapes are equally easy.
  function fingering(key,bars,resolve){
    const counts=new Map();
    for(const bar of bars)for(const [i,{name,beat}] of bar.changes.entries()){
      const length=(bar.changes[i+1]?.beat??bar.length)-beat;
      if(name!==silent)counts.set(name,(counts.get(name)||0)+length/bar.length);
    }
    if(!counts.size)return null;
    const normal=T.suggest(key);
    let best=null;
    for(let capo=0;capo<=6;capo++){
      const shapeKey=K.add(key,-capo);
      let cost=capo*.055+(capo===normal?0:.08);
      for(const [name,n] of counts){
        const shape=resolve(T.shift(name,-capo))?.strings;
        if(!shape){cost=Infinity;break;}
        const fretted=shape.filter(f=>f>0);
        const barre=shape.includes(0)?0:1;
        cost+=Math.sqrt(n/bars.length)*(barre+.17*Math.max(0,Math.max(0,...fretted)-3)+.055*fretted.length);
      }
      if(Number.isFinite(cost) && (!best || cost<best.cost))best={capo,shapeKey,cost};
    }
    return best;
  }

  // A sustained level change can justify switching the right hand. Small
  // dynamics, rests and short fills should not keep changing the pattern.
  function styles(bars,meter,bpm,style){
    const picked=meter===3?12:26, swept=meter===3?40:18;
    const levels=bars.filter(b=>b.length===meter && b.name!==silent).map(b=>b.level).sort((a,b)=>a-b);
    const lo=levels[Math.floor(levels.length*.2)],hi=levels[Math.floor(levels.length*.8)];
    const adaptive=style==='auto' && levels.length>=8 && hi>lo*1.5;
    const line=Math.sqrt(lo*hi);
    let active=style==='pick'?picked:style==='strum'?swept:bpm<=100?picked:swept;
    for(let i=0;i<bars.length;i++){
      if(adaptive){
        const next=bars.slice(i,i+3);
        if(next.length===3 && next.every(b=>b.name!==silent && b.length===meter)){
          if(next.every(b=>b.level>line))active=swept;
          if(next.every(b=>b.level<line))active=picked;
        }
      }
      bars[i].pattern=active;
    }
  }
  function analyse(data){
    if(!data.pulse || data.demo)return null;
    const rows=data.pulse.rows;
    const key=data.key||keyOf(rows);
    // The analyser's detailed labels are useful even if a short
    // passing chord is too quiet for the conservative pulse detector.
    const written=data.bars.flatMap((bar,i)=>bar.changes.length>1 ?
      bar.changes.map(c=>({beat:i*data.meter+c.beat,name:c.name})):[]);
    return {rows,key,tempo:data.tempo,meter:data.meter,timing:timing(data),ms:data.pulse.ms,written};
  }
  function plan(evidence,{feel='auto',pickup='auto',style='auto'}={},resolve){
    if(!evidence)return null;
    const {rows,key,meter,timing,tempo}=evidence;
    const {start,scale}=feel==='regular'?timing.regular:feel==='half'?timing.half:timing.auto;
    if(tempo/scale<20)return null;
    const first=pickup==='auto'?start:Math.round(Number(pickup)*2)*scale;
    const width=meter*2*scale;
    if(!Number.isInteger(first) || first<0 || first>=width || first>=rows.length)return null;
    const bars=[], written=evidence.written || [];
    let cursor=0;
    for(let i=0;i<rows.length;){
      const size=!i && first?first:width;
      const frames=rows.slice(i,i+size);
      const length=Math.max(1,Math.round(frames.length/scale))/2;
      const time=evidence.ms?evidence.ms[i]/1000:i*30/tempo;
      const beat=i/(2*scale);
      const explicit=[];
      while(cursor<written.length && written[cursor].beat<(i+size)/2){
        const c=written[cursor++];
        const at=(c.beat-i/2)/scale;
        if(at>=0 && at<length)explicit.push({beat:at,name:c.name});
      }
      let changes=T.pulseChanges(frames,scale);
      // Only transfer a complete, aligned set. A new pickup or a half-time
      // interpretation may put old bar boundaries inside the new one.
      if(explicit.length>1 && explicit[0].beat===0 && explicit.length>=changes.length &&
        explicit.every(c=>Number.isInteger(c.beat*12)))changes=explicit;
      if(!changes.length)changes=[{beat:0,name:chord(frames,K.index(key))}];
      bars.push({name:changes[0].name,changes,beat,time,length,level:mean(frames.map(r=>r[0]))});
      i+=size;
    }
    // Do not re-attack a ringing final chord as another measure. Keep
    // deliberate repeats, new harmonies and rests inside the song.
    if(bars.length>1){
      const last=bars.at(-1), start=last.beat*scale*2;
      const levels=rows.slice(start-1).map(r=>r[0]);
      if(last.changes.length===1 && (last.name===bars.at(-2).changes.at(-1).name || last.name===silent) &&
         levels.at(-1)<Math.max(7,levels[0]*.25) &&
         levels.slice(1).every((v,i)=>v<=levels[i]+2))bars.pop();
    }
    const tuning=fingering(key,bars,resolve);
    if(!tuning)return null;
    const bpm=Math.round(tempo/scale);
    styles(bars,meter,bpm,style);
    return {bars,key,scale,style,tempo:bpm,pickup:first/(2*scale),...tuning};
  }
  function changesFor(bar){
    if(bar.changes?.length)return bar.changes;
    // Earlier simple charts represented a long pickup with two tokens.
    const changes=[{beat:0,name:bar.name}];
    if(bar.length===2.5 || bar.length===3.5)changes.push({beat:bar.length-.5,name:bar.name});
    return changes;
  }
  function draft(data,plan){
    const {bars,key,tempo,capo,shapeKey}=plan;
    const words=data.lyrics?.length?GuitarLyrics.group(bars,data.lyrics):[];
    const pattern=bars.at(-1).pattern,lines=[];
    for(const [i,bar] of bars.entries()){
      const pickup=!i && plan.pickup;
      if(!i || (i===1 && plan.pickup) || bars[i-1].pattern!==bar.pattern){
        lines.push('{sov: '+(pickup?'弱起':'伴奏')+'}');
        if(bar.pattern!==pattern)lines.push('{rhythm: '+R.byId(bar.pattern).name+'}');
      }
      const changes=changesFor(bar);
      lines.push(changes.map((change,k)=>{
        const name=T.shift(change.name,-capo);
        const length=(changes[k+1]?.beat??bar.length)-change.beat;
        return '['+GuitarTab.head(name,length===data.meter?null:length)+']'+(!k && words[i] || '');
      }).join(''));
    }
    return {title:data.title,artist:data.artist,key,shapeKey,capo:String(capo),tempo:String(tempo),
      pattern,content:lines.join('\n')};
  }
  // Render exactly the seed the editor will open, including partial bars.
  // No audio or individual notes from the original voice track are copied.
  function preview(seed,resolve,fromBeat=0){
    const tempo=Number(seed.tempo), capo=Number(seed.capo);
    const track=GuitarArranger.timeline(GuitarArranger.parse(seed.content),R.byId(seed.pattern));
    const notes=[];
    for(const item of track.items){
      if(item.beat+item.duration<=fromBeat)continue;
      const strings=resolve(item.chord)?.strings;
      if(!strings)throw new Error('无法识别和弦 '+item.chord);
      for(const note of GuitarArranger.notesFor(item,strings,capo,tempo,resolve))
        notes.push({...note,beat:note.beat+item.beat});
    }
    return {easy:true,tempo,fromBeat,totalBeats:track.beats,bars:[{notes}]};
  }
  function label(bar,capo){
    return changesFor(bar).map(c=>c.name===silent?'休止':K.label(T.shift(c.name,-capo))).join(' → ');
  }
  return {analyse,plan,draft,preview,label};
})();
