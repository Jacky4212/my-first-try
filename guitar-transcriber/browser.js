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
      for(let k=28;k<505;k++){
        if(mag[k]<peak || mag[k]<mag[k-1] || mag[k]<=mag[k+1])continue;
        const delta=.5*(mag[k-1]-mag[k+1])/(mag[k-1]-2*mag[k]+mag[k+1]);
        const hz=(k+delta)*sr/size;
        const pitch=Math.round(69+12*Math.log2(hz/440));
        if(pitch>=40 && pitch<=88)peaks.push({pitch,hz,power:mag[k]});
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
      const step=Math.max(.03,3/duration);
      function compare(tempo){
        let c=0,s=0;
        for(const [t,w] of accents){
          const a=t*tempo*Math.PI/30;
          c+=Math.cos(a)*w;s+=Math.sin(a)*w;
        }
        const strength=Math.hypot(c,s)/(1+.05*Math.abs(tempo-96)/48);
        if(strength>best){
          best=strength;speed=tempo;
          phase=Math.atan2(s,c)/(2*Math.PI)*60/speed;
        }
      }
      if(bpm)compare(bpm);
      else {
        for(let tempo=58;tempo<=148;tempo+=step)compare(tempo);
        compare(Math.round(speed));
      }
      if(Math.abs(phase)<.09)phase=0;
    }
    const end=Math.max(...events.slice(-128).map(n=>n.end));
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
    return {bars,tempo:Math.round(speed),meter,duration:Number(duration.toFixed(2)),engine:'browser',
      warnings:[mode==='song'?'浏览器快速估算未分离人声，可能含其他乐器。需要钢琴主唱时，请启动本机服务后重新分析。':
        '浏览器快速估算，复杂扫弦可用本机服务复核。']};
  }

  function score(raw) {
    const T=GuitarTranscription;
    let omitted=0;
    for(const bar of raw.bars){
      const chosen=T.finger(bar.notes,0,raw.meter);
      omitted+=bar.notes.length-chosen.length;
      bar.notes=chosen;
      bar.chord=T.chordGuess(chosen);
      if(raw.meter===4){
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
