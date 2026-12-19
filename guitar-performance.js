'use strict';

// The editor, printed example and reader use the same samples and beat clock.
// The first note never waits for a set of network requests to finish.
const GuitarPerformance = (()=>{
  const guitarKeys=[[40,'E2',.048],[45,'A2',.046],[50,'D3',.041],[55,'G3',.044],
    [59,'B3',.041],[64,'E4',.048],[69,'A4',.047],[74,'D5',.050]];
  const keys=kind=>kind==='guitar'?guitarKeys:GuitarSound.pianoRoots;
  const bytes=data=>Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer;

  // One decode per instrument. The cue is outside the playable slices. It
  // compensates for browsers handling MP3 encoder delay differently. All
  // timings are in source frames, independent of the device's sample rate.
  async function unpack(ctx,kind,pack){
    const src=await ctx.decodeAudioData(bytes(pack.mp3));
    const rate=src.sampleRate, channel=src.getChannelData(0);
    let peak=0;
    for(let i=1;i<.12*rate;i++)if(Math.abs(channel[i])>Math.abs(channel[peak]))peak=i;
    if(Math.abs(channel[peak])<.05)throw Error('音色定位失败');
    const zero=peak-Math.round(.04*rate);
    return keys(kind).map(([,name])=>{
      const [offset,frames]=pack.keys[name];
      const from=zero+Math.round(offset*rate/pack.rate),size=Math.round(frames*rate/pack.rate);
      if(from<0 || !(size>0) || from+size>src.length)throw Error('音色文件不完整');
      const out=ctx.createBuffer(src.numberOfChannels,size,rate);
      for(let ch=0;ch<src.numberOfChannels;ch++){
        out.getChannelData(ch).set(src.getChannelData(ch).subarray(from,from+size));
      }
      return out;
    });
  }

  function offline(base,kind){
    const name=kind+'OfflineSamples';
    if(window[name])return Promise.resolve(window[name]);
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=base+kind+'-samples/offline-bank.js';
      script.onload=()=>{script.remove();resolve(window[name]);};
      script.onerror=()=>{script.remove();reject(Error('本地采样无法读取'));};
      document.head.appendChild(script);
    });
  }

  // Start downloading alongside the page. A slow sample pack must not
  // block browsing or editing. A failed script removes its own tag.
  function firstLoad(){
    const read=()=>typeof GuitarStart==='undefined'?null:GuitarStart;
    const source=globalThis.document?.getElementById('guitarStarter');
    if(!source || read())return read();
    return new Promise(resolve=>{
      const done=()=>resolve(read());
      source.addEventListener('load',done,{once:true});
      source.addEventListener('error',done,{once:true});
    });
  }

  function instruments({base='',local=location.protocol==='file:',
    starter=firstLoad(),
    store=GuitarSound.sampleStore()}={}){
    const banks=new Map(), tasks=[], full=new Set(), pending=new Set(), retry=new Map();
    let decoder, active=0;
    const url=(kind,name)=>base+kind+'-samples/'+name+'.mp3';
    // Use a decoder that isn't closed on stop, seek or changing song.
    function context(live){
      if(!decoder){
        const Offline=globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
        if(Offline)try{decoder=new Offline(2,1,44100);}catch{}
      }
      return decoder || live;
    }
    function drain(){
      while(tasks.length && active<3){
        const {path,ctx,install,cached}=tasks.shift();
        active++;
        store.decode(ctx,path,{cacheOnly:cached && conserve(),background:true}).then(take=>{
          install(take);
          full.add(path);
          retry.delete(path);
        },()=>{
          // Keep playing the compact recording. A flaky endpoint should
          // not receive another request on every sixteenth note.
          retry.set(path,Date.now()+15000);
        }).finally(()=>{active--;pending.delete(path);drain();});
      }
    }
    const conserve=()=>globalThis.navigator?.connection?.saveData || globalThis.navigator?.onLine===false;
    function request(path,ctx,install,cached){
      if(full.has(path)||pending.has(path)||retry.get(path)>Date.now() ||
          (!cached && conserve()))return;
      pending.add(path);
      tasks.push({path,ctx,install,cached});
      drain();
    }
    async function backup(first,ctx,paths){
      // If the pack fails or stalls, try the original files (often already
      // cached). A late pack can still win the race with a slow MP3.
      await new Promise(resolve=>{
        const timeout=setTimeout(resolve,3500);
        first.then(()=>clearTimeout(timeout),()=>{clearTimeout(timeout);resolve();});
      });
      const samples=await Promise.all(paths.map(path=>store.decode(ctx,path,{cacheOnly:conserve()})));
      return {samples,progressive:false};
    }
    async function build(kind,ctx){
      const roots=keys(kind);
      let samples,progressive=false;
      if(local){
        // Existing offline copies already contain all the original takes.
        try{
          const files=await offline(base,kind);
          samples=await Promise.all(roots.map(([,name])=>ctx.decodeAudioData(bytes(files[name]))));
        }catch(error){if(!starter)throw error;}
      }
      const paths=roots.map(([,name])=>url(kind,name));
      if(!samples){
        const compact=async()=>{
          const pack=(await starter)?.[kind];
          if(!pack)throw Error('起奏采样不可用');
          return {samples:await unpack(ctx,kind,pack),progressive:!local};
        };
        const first=compact();
        ({samples,progressive}=await (local?first:Promise.any([first,backup(first,ctx,paths)])));
      }
      const guitar=kind==='guitar';
      const bank=guitar?roots.map(([pitch,,offset],i)=>({pitch,offset,buffer:samples[i]})):samples;
      if(progressive){
        // Only future voices see an upgrade. Web Audio retains the original
        // buffer until its last playing note has faded out.
        bank.prepare=(i,cached=false)=>{
          if(!paths[i])return;
          request(paths[i],ctx,take=>{
            if(guitar)bank[i].buffer=take;
            else bank[i]=take;
          },cached);
        };
        // Reuse local recordings even in data-saver mode. Neither the cache
        // lookup nor disk reads are on the playback start path.
        store.cached?.(paths).then(hits=>{
          for(const path of hits)bank.prepare(paths.indexOf(path),true);
        }).catch(()=>{});
      }
      return bank;
    }
    function load(kind,live){
      if(!banks.has(kind)){
        const ctx=context(live);
        if(!ctx)return Promise.resolve(null);
        banks.set(kind,build(kind,ctx).catch(error=>{banks.delete(kind);throw error;}));
      }
      return banks.get(kind);
    }
    function warm(piano){
      if(local || !starter || !context())return;
      load('guitar').catch(()=>{});
      if(piano)load('piano').catch(()=>{});
    }
    return {load,warm};
  }

  // Events are sorted latest first for same-string lookahead. Walk them
  // forwards once to see which fingers stay in place across a chord change.
  // Never write the inferred hand movements back into a saved score.
  function frettingHand(events) {
    const ringing=new Map();
    for (let i=events.length-1;i>=0;i--) {
      const event=events[i],{note,beat}=event;
      if (note.grip) for (const [string,previous] of ringing) {
        if (previous.beat>=beat) continue;
        if (previous.note.fret!==note.grip[6-string]) {
          previous.lift=beat;
          ringing.delete(string);
        } else if (beat<=previous.held+1e-6) {
          previous.held=Math.max(previous.held,beat+note.duration);
        }
      }
      if (note.muted || note.fret==null) ringing.delete(note.string);
      else {
        event.held=beat+note.duration;
        ringing.set(note.string,event);
      }
    }
  }

  // Both interactive pages build the very same note envelopes. Beat times
  // stay independent of decoding, display refreshes and the selected tempo.
  function voices(ctx,{graph,samples,piano,clock,spb,scoreEnd,meter=4,
    left=0,right=Infinity,loop,range,barPreview,resume=true}){
    const queue=[];
    let ringingUntil=0;
    function guitar(sourceBars, startBar=0){
      if (!sourceBars.length) return;
      const events=[],picks=new Map(),rests=[];
      const edge=loop ? (startBar+sourceBars.length)*meter : right;
      // The workbench may change the next bar while playing. Use one bar
      // of lookahead for finger lifts, rests and returning picks only.
      const bars=loop ? [...sourceBars,loop.bar(startBar+sourceBars.length)] : sourceBars;
      const through=loop ? edge+meter : right;
      bars.forEach((bar,i)=>{
        const start=(startBar+i)*meter;
        for (const rest of bar.rests || []) if (start+rest<through) rests.push(start+rest);
        for (const source of bar.notes) {
          const note=source.playString ? {...source,string:source.playString} : source;
          const beat=start+note.beat;
          if (beat>=through || !(note.duration>0)) continue;
          events.push({note,beat});
          if (note.muteAll) rests.push(beat);
          if (beat<edge && !note.strum && !note.muted) {
            picks.set(beat,(picks.get(beat) || 0)+1);
          }
        }
      });
      events.sort((a,b)=>b.beat-a.beat);
      frettingHand(events);
      rests.sort((a,b)=>a-b);
      let silence=Infinity;
      const next=new Map();
      const looping=!!(loop || range);
      const lastBeat=events[0]?.beat;
      const lastStroke=lastBeat-(events[0]?.note.strokeOffset || 0);
      for (const event of events) {
        const {beat,note}=event;
        while (rests.at(-1)>beat) silence=rests.pop();
        const following=next.get(note.string);
        const gap=(following?.beat ?? through)-beat;
        if (gap<=0) continue;
        next.set(note.string,event);
        if (beat>=edge) continue;
        // A slow sweep can span hundreds of ms. Recognize all its strings
        // by their shared onset, including before a written rest.
        const lastBrush=note.gentle && !looping && Math.abs(beat-note.strokeOffset-lastStroke)<1e-6;
        // A one-bar audition has no returning pick at the right boundary.
        // Allow the normal release there, reserving the longer ending for
        // the full score or a deliberately gentle final brush.
        const timing=GuitarSound.envelope(note,{
          spb,gap:barPreview && !looping && !following ? Infinity : gap*spb,
          ring:note.fret===0 ? ((loop ? through : scoreEnd)-beat)*spb : ((event.held ?? beat)-beat)*spb,
          lift:(Math.min(silence,event.lift ?? Infinity)-beat)*spb,
          nextPitch:following?.note.pitch,loop:looping,
          final:lastBrush || (!barPreview && !looping && (beat+note.duration>=scoreEnd-.12 ||
            ((lastBeat-beat)*spb<.08 && note.trailingBeats>0)))
        });
        // Seeking into a new chord shouldn't retrigger the previous
        // chord's release. Ongoing playback still gets the entire fade.
        const end=beat+Math.min(gap,note.duration);
        if (end<=left || (beat<left && (!resume || note.muted))) continue;
        queue.push({beat,end,startVoice(at=beat,skip=0) {
          const voice=GuitarSound.playString(ctx,graph,samples,note,clock()+at*spb,
            skip*spb,beat,timing,picks.get(beat));
          if (voice) ringingUntil=Math.max(ringingUntil,voice.end);
        }});
      }
    }

    function melody(bars,line,bus,capo=0,audible=()=>true){
      const strumming=new Set();
      bars.forEach((bar,i)=>bar.notes.forEach(n=>{
        if(n.strum)strumming.add(i+Math.floor(n.beat/meter));
      }));
      const prepared=new Set();
      line.forEach((n,i)=>{
        const end=Math.min(n.beat+n.duration,right);
        if(!n.pitch || end<=left || n.beat>=right)return;
        const note=GuitarSound.pianoNote(line,i,{
          capo,spb,length:(end-n.beat)*spb,strum:strumming.has(Math.floor(n.beat/meter))
        });
        // A selected loop may end on the last key of the score. Its long
        // final release would mask the first notes of the next pass.
        if (range) note.fade=Math.min(note.fade,(right-end)*spb+.075);
        // A long guitar intro is useful download time, not a startup barrier.
        if(audible() && prepared.size<3 && !prepared.has(note.index)){
          prepared.add(note.index);
          // Let the first guitar chord enter the download queue first.
          Promise.resolve().then(()=>piano.prepare?.(note.index));
        }
        queue.push({beat:n.beat,end,startVoice(at,skipped){
          if(audible())piano.prepare?.(note.index);
          const stop=GuitarSound.playPiano(ctx,bus,piano,note,clock()+at*spb,skipped*spb);
          ringingUntil=Math.max(ringingUntil,stop);
        }});
      });
    }
    return {queue,guitar,melody,get ringingUntil(){return ringingUntil;}};
  }

  return {instruments,voices};
})();
