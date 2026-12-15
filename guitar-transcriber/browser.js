'use strict';

// Lightweight offline fallback for static hosting. Use a worker so the editor
// remains responsive and cancellation stops the FFT immediately. No uploads,
// model downloads or microphone access are needed to analyse a selected file.
const GuitarQuickTab=(()=>{
  const rate=11025;
  function analyse(samples,{bpm,meter,mode},progress) {
    const sr=11025, hop=256, size=4096, win=2048;
    const dt=hop/sr, duration=samples.length/sr;
    const real=new Float32Array(size), imag=real.slice();
    const hann=Float32Array.from({length:win},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/win));
    const twiddle=fn=>Float32Array.from({length:size/2},(_,i)=>fn(-2*Math.PI*i/size));
    const cos=twiddle(Math.cos),sin=twiddle(Math.sin);
    const reverse=Uint16Array.from({length:size},(_,i)=>{
      let k=0;
      for(let m=size;m>1;m>>=1){k=k*2+(i&1);i>>=1;}
      return k;
    });
    const mag=new Float32Array(790), old=mag.slice();
    const frames=Math.ceil(samples.length/hop), flux=new Float32Array(frames);
    const harmony=new Float32Array(frames*25);
    const pitches=new Float32Array(89), events=[], live=new Map();
    let peak=0;
    for(let i=0;i<samples.length;i++)peak=Math.max(peak,Math.abs(samples[i]));
    if(peak<.00003)throw new Error('没有检测到声音，请检查录音。');
    function spectrum(at) {
      real.fill(0);imag.fill(0);
      for(let i=0;i<win;i++)real[reverse[i]]=hann[i]*(samples[at-win/2+i]||0);
      for(let n=2;n<=size;n<<=1){
        for(let base=0;base<size;base+=n)for(let k=0;k<n/2;k++){
          const i=base+k, j=i+n/2, u=k*size/n;
          const r=cos[u]*real[j]-sin[u]*imag[j], v=sin[u]*real[j]+cos[u]*imag[j];
          real[j]=real[i]-r;imag[j]=imag[i]-v;real[i]+=r;imag[i]+=v;
        }
      }
      let onset=0;
      for(let k=1;k<mag.length;k++){
        mag[k]=Math.sqrt(real[k]**2+imag[k]**2);
        if(k>=25)onset+=Math.max(0,mag[k]-old[k]);
      }
      old.set(mag);
      return onset;
    }
    function finish(p,n,last){
      if(last-n.first>=3 && n.power>peak*1.5)
        events.push({pitch:p,at:n.first*dt,end:Math.min(duration,last*dt),power:n.power});
      live.delete(p);
    }
    for(let frame=0;frame<frames;frame++){
      if(frame%80===0)progress(10+Math.round(frame/frames*68),'分析音高与起音');
      flux[frame]=spectrum(frame*hop);
      const peaks=[];
      const row=frame*25;
      for(let k=12;k<505;k++){
        if(mag[k]<peak || mag[k]<mag[k-1] || mag[k]<=mag[k+1])continue;
        const delta=.5*(mag[k-1]-mag[k+1])/(mag[k-1]-2*mag[k]+mag[k+1]);
        const hz=(k+delta)*sr/size;
        const pitch=Math.round(69+12*Math.log2(hz/440));
        // Listen below the open sixth string for the bass player. These
        // bins inform the chord chart only, never the six-line note track.
        if(pitch>=24 && pitch<=88){
          const power=mag[k];
          harmony[row]+=power*power;
          harmony[row+1+pitch%12]+=power*(pitch<40?.45:pitch>70?.55:1);
          if(pitch<55){
            // The fifth on a brighter string often masks the lower root.
            const low=Math.min(2.5,2**((45-pitch)/3.5));
            harmony[row+13+pitch%12]+=power*low*Math.min(1,(55-pitch)/10);
          }
        }
        if(k>=28 && pitch>=40 && pitch<=88)peaks.push({pitch,hz,power:mag[k]});
      }
      peaks.sort((a,b)=>b.power-a.power);
      const kept=[];
      pitches.fill(0);
      for(const p of peaks){
        if(p.power<peaks[0].power*(mode==='song'?.24:.17) || kept.length>=6)break;
        if(pitches[p.pitch])continue;
        // Suppress integer harmonics only if the fundamental dominates.
        if(kept.some(low=>{
          const r=p.hz/low.hz;
          return r>1.9 && Math.abs(r-Math.round(r))<.035 && p.power<low.power*.72;
        }))continue;
        pitches[p.pitch]=p.power;
        kept.push(p);
      }
      for(const [p,n] of live){
        if(!pitches[p])n.valley=0;
        if(!pitches[p] && frame-n.last>=2)finish(p,n,n.last+1);
      }
      for(const {pitch,power} of kept){
        let n=live.get(pitch);
        if(n && frame-n.first>=6 && power>3.5*n.valley && power>n.power*.24){
          finish(pitch,n,frame);n=null;
        }
        if(!n)live.set(pitch,n={first:frame,power,valley:power});
        n.last=frame;
        if(power>=n.power){n.power=power;n.valley=power;}
        else n.valley=Math.min(power,n.valley);
      }
    }
    for(const [p,n] of live)finish(p,n,n.last+1);
    if(!events.length)throw new Error('没听清可用的音符，请尝试单独录制吉他。');
    progress(80,'估计拍速与强拍');
    const accents=[];
    let maxFlux=0;
    for(const f of flux)maxFlux=Math.max(maxFlux,f);
    for(let i=1;i<frames-1;i++){
      if(flux[i]<maxFlux*.05 || flux[i]<flux[i-1] || flux[i]<=flux[i+1])continue;
      accents.push([i*dt,Math.sqrt(flux[i])]);
    }
    let speed=bpm||90, phase=0;
    if(accents.length>=4){
      let best=0;
      const weight=accents.reduce((sum,a)=>sum+a[1],0);
      const step=Math.max(.03,3/duration);
      function compare(tempo,rounded=false){
        // Even fingerpicking can cancel the quarter-note component.
        // Test the eighth-note pulse too, but require clear support
        // before giving it precedence over an actual beat.
        let c=0,s=0,c2=0,s2=0;
        for(const [t,w] of accents){
          const a=t*tempo*Math.PI/30;
          const x=Math.cos(a),y=Math.sin(a);
          c+=x*w;s+=y*w;
          c2+=(x*x-y*y)*w;s2+=2*x*y*w;
        }
        const beat=Math.hypot(c,s), eighth=Math.hypot(c2,s2);
        const useEighth=eighth>.22*weight && .93*eighth>beat;
        const strength=(useEighth?.93*eighth:beat)/(1+.05*Math.abs(tempo-96)/48);
        if(strength>best*(rounded?.98:1)){
          best=strength;speed=tempo;
          phase=(useEighth?Math.atan2(s2,c2)/2:Math.atan2(s,c))/(2*Math.PI)*60/speed;
        }
      }
      if(bpm)compare(bpm);
      else {
        for(let tempo=58;tempo<=148;tempo+=step)compare(tempo);
        compare(Math.round(speed),true);
      }
      if(Math.abs(phase)<.09)phase=0;
    }
    const end=Math.max(...events.slice(-128).map(n=>n.end));
    // Match the local service's pulse map: one row per eighth note,
    // independent of how many simultaneous notes fit on the guitar.
    const origin=phase-Math.round(phase*speed/30)*30/speed;
    // A few analysis frames of decay beyond the last beat shouldn't
    // create a new pickup-sized bar or an extra chord at the end.
    const count=Math.max(1,Math.round((end-origin)*speed/30));
    const rows=Array.from({length:count},()=>Array(25).fill(0));
    const sizes=new Uint16Array(count);
    for(let i=0;i<frames && i*dt<end;i++){
      const j=Math.max(0,Math.min(count-1,Math.floor((i*dt-origin)*speed/30)));
      sizes[j]++;
      rows[j][0]+=Math.sqrt(harmony[i*25]);
      for(let k=1;k<25;k++)rows[j][k]+=harmony[i*25+k];
    }
    const levels=rows.map((r,i)=>r[0]/Math.max(1,sizes[i]));
    const high=levels.slice().sort((a,b)=>a-b)[Math.floor(count*.95)]||1;
    rows.forEach((row,i)=>{
      row[0]=Math.round(255*Math.min(1,levels[i]/high));
      const body=row.slice(1,13).reduce((s,n)=>s+n,0);
      for(const start of [1,13]){
        let sum=0;
        for(let k=start;k<start+12;k++)sum+=row[k];
        // Normalising the bleed below a high voicing to full volume
        // would give the leakage a stronger vote than the root.
        if(start===13 && sum<body*.008){row.fill(0,13);continue;}
        for(let k=start;k<start+12;k++)row[k]=Math.round(255*row[k]/(sum||1));
      }
    });
    const bars=Array.from({length:Math.ceil(Math.max(.1,end-phase)*speed/(60*meter))},()=>({notes:[]}));
    for(const n of events){
      let at=n.at+.025;
      const first=Math.round(n.at/dt);
      let strongest=maxFlux*.16;
      for(let i=first;i<=first+5 && i<frames;i++){
        if(flux[i]>strongest){strongest=flux[i];at=i*dt;}
      }
      const beat=Math.max(0,(at-phase)*speed/60);
      const tick=Math.round(beat*4)*3;
      const index=Math.floor(tick/(meter*12));
      while(bars.length<=index)bars.push({notes:[]});
      bars[index].notes.push({pitch:n.pitch,beat:tick/12-index*meter,
        duration:Math.max(1/12,(n.end-n.at)*speed/60),velocity:Math.min(110,55+Math.round(n.power/peak*.23))});
    }
    const ms=rows.map((_,i)=>i?Math.round((origin+i*30/speed)*1000):0);
    return {bars,tempo:Math.round(speed),meter,duration:Number(duration.toFixed(2)),engine:'browser',
      pulse:{rows,locked:!!bpm,ms},separated:false,mode,
      warnings:[mode==='song'?'浏览器快速估算未分离人声，可能含其他乐器。需要钢琴主唱时，请启动本机服务后重新分析。':
        '浏览器快速估算，复杂扫弦可用本机服务复核。']};
  }

  function score(raw) {
    const T=GuitarTranscription;
    let omitted=0;
    for(const [index,bar] of raw.bars.entries()){
      const chosen=T.finger(bar.notes,0,raw.meter);
      omitted+=bar.notes.length-chosen.length;
      bar.notes=chosen;
      bar.chord=T.chordGuess(chosen);
      const start=index*raw.meter*2;
      const pulses=T.pulseChanges(raw.pulse?.rows.slice(start,start+raw.meter*2) || [],1,true);
      const hits=T.attackChanges(chosen,raw.meter);
      const changes=hits.length>=pulses.length?hits:pulses;
      if(changes.length>1 || changes.length && bar.chord==='N.C.'){
        bar.changes=changes;
        bar.chord=changes[0].name;
      }else if(raw.meter===4){
        const a=T.chordGuess(chosen.filter(n=>n.beat<2)),b=T.chordGuess(chosen.filter(n=>n.beat>=2));
        if(a!==b && a!=='N.C.' && b!=='N.C.')bar.changes=[{beat:0,name:a},{beat:2,name:b}];
      }
    }
    raw.omitted=omitted;
    return raw;
  }
  async function run(file,options,signal,progress){
    const ctx=new OfflineAudioContext(1,1,rate);
    const buffer=await ctx.decodeAudioData(await file.arrayBuffer());
    signal.throwIfAborted();
    if(buffer.duration>900)throw new Error('请分成 15 分钟以内的片段。');
    const mono=new Float32Array(buffer.length);
    for(let c=0;c<buffer.numberOfChannels;c++){
      const data=buffer.getChannelData(c);
      for(let i=0;i<data.length;i++)mono[i]+=data[i]/buffer.numberOfChannels;
    }
    const code='const analyse='+analyse.toString()+';\n'+
      'onmessage=e=>{try{const result=analyse(e.data.y,e.data.options,(p,m)=>postMessage({p,m}));'+
      'postMessage({result})}catch(err){postMessage({error:err.message})}};';
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    let worker,abort;
    try{
      const data=await new Promise((ok,fail)=>{
        abort=()=>fail(new DOMException('已取消','AbortError'));
        signal.addEventListener('abort',abort,{once:true});
        worker=new Worker(url);
        worker.onerror=()=>fail(new Error('此浏览器无法运行分析，请使用本机服务。'));
        worker.onmessage=({data})=>{
          if(data.result)ok(data.result);
          else if(data.error)fail(new Error(data.error));
          else progress(data.p,data.m);
        };
        worker.postMessage({y:mono,options},[mono.buffer]);
      });
      progress(94,'安排弦位与和弦');
      return {...score(data),title:file.name.replace(/\.[^.]+$/,'')};
    }finally{
      signal.removeEventListener('abort',abort);
      worker?.terminate();URL.revokeObjectURL(url);
    }
  }
  return {run,analyse,score};
})();
