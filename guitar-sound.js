'use strict';

// All callers describe musical time in beats. Convert to seconds once for
// each physical string, so changing tempo never scales the pick or the room.
const GuitarSound = (() => {
  const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
  const nearest = (list,distance) => list.reduce((a,b)=>distance(b)<distance(a)?b:a);
  // Cache only the instrument recordings, never a score or a rendered song.
  // Warm-up and the first click share downloads. Keep bytes intact because
  // decodeAudioData takes ownership of its argument, even on some failures.
  function sampleStore({open=()=>caches.open('guitar-instruments-v1'),request=(url,options)=>fetch(url,options)}={}) {
    const files=new Map();
    let storage;
    const ready=()=>storage ??= Promise.resolve().then(open).catch(()=>null);
    async function cached(paths){
      const cache=await ready();
      if(!cache?.keys)return [];
      const urls=new Set((await cache.keys()).map(request=>request.url));
      return paths.filter(path=>urls.has(new URL(path,document.baseURI).href));
    }
    async function read(url,reload=false,cacheOnly=false) {
      const cache=await ready();
      if (cache && !reload) {
        try {
          const hit=await cache.match(url);
          if (hit?.ok) return {bytes:await hit.arrayBuffer(),cache:null};
        } catch {} // Private browsing and disabled storage still allow playback.
      }
      if(cacheOnly)throw Error('采样尚未缓存');
      const response=await request(url,{
        cache:reload?'reload':'default',signal:globalThis.AbortSignal?.timeout?.(15000)
      });
      if (!response.ok) throw Error('采样无法加载');
      return {bytes:await response.arrayBuffer(),cache};
    }
    function get(url,reload=false,cacheOnly=false) {
      if (reload || !files.has(url)) {
        files.set(url,read(url,reload,cacheOnly).catch(error=>{
          files.delete(url);
          throw error;
        }));
      }
      return files.get(url);
    }
    // Keep downloads concurrent, but avoid several long MP3s being decoded
    // at once while a phone is already rendering both instruments. The two
    // small startup banks and foreground fallbacks never wait on this queue.
    let decodeTail=Promise.resolve();
    function decodeTake(ctx,bytes,background){
      const start=()=>ctx.decodeAudioData(bytes.slice(0));
      if(!background)return start();
      const take=decodeTail.then(start);
      decodeTail=take.then(()=>{},()=>{});
      return take;
    }
    async function decode(ctx,url,{cacheOnly=false,background=false}={}) {
      // A click can coincide with the failure of a background fetch. Retry
      // only the unavailable take, not every recording in the bank.
      for (let attempt=0;attempt<2;attempt++) {
        let file;
        try {
          file=await get(url,attempt>0,cacheOnly);
          const buffer=await decodeTake(ctx,file.bytes,background);
          if (file.cache) {
            const cache=file.cache;
            file.cache=null;
            // Don't hold up the first note for a disk write or a quota error.
            Promise.resolve().then(()=>cache.put(url,new Response(file.bytes,{
              headers:{'Content-Type':'audio/mpeg'}
            }))).catch(()=>{});
          }
          return buffer;
        } catch (error) {
          if (ctx.state==='closed') throw error;
          if (file) files.delete(url);
          if (cacheOnly || attempt || globalThis.navigator?.onLine===false || error.name==='TimeoutError') throw error;
        }
      }
    }
    return {decode,cached,warm:url=>get(url).catch(()=>{})};
  }

  // Balance the attack and late resonance of the actual recording, even
  // with a capo. E2 and D3 linger; A2 loses its fundamental much sooner.
  const guitarTakes={
    40:{trim:-.25,lift:.12,tailDb:7.9}, 45:{trim:-1.85,lift:2.90,tailDb:4.6,time:.64},
    50:{trim:-.20,lift:.14,tailDb:7.9}, 55:{trim:-1.50,lift:1.15,tailDb:6.7},
    59:{trim:-.80,lift:1.13,tailDb:7.2},64:{trim: .25,lift:1.32,tailDb:6},
    69:{trim: .22,lift:1.52,tailDb:6},  74:{trim:-.20,lift:1.62,tailDb:6}
  };
  function touch(note,beat,root,picks=1) {
    const velocity=note.velocity || 90;
    const pulse=1+.022*Math.sin(beat*4.237)+.012*Math.cos(beat*7.31+(note.string||0));
    const take=guitarTakes[root];
    const accent=note.muted ? 0 : clamp((velocity-84)*.047,-1.25,.6);
    // The pick glances off the later strings. A pinch has simultaneous
    // attacks so share some of the emphasis among its fingers instead.
    let trim=take?.trim ?? 0;
    if (note.strum && !note.gentle && note.string) {
      trim-=note.up ? .48*(note.string-1) : .28*(6-note.string);
    } else if (!note.strum && !note.muted && picks>1) {
      trim-=1.45*Math.log2(picks);
    }
    const soft=note.muted ? 0 : clamp((90-velocity)/28,0,1);
    const level=velocity/180*pulse*(note.up ? 1.02 : note.strum ? .89 : .94)*
      10**((trim+accent)/20);
    const support=note.muted ? 0 : (take?.lift ?? .50)*(note.strum ? 1 : take ? .85 : .61);
    // A normal sweep stacks several tails. Leave a little more body in a
    // deliberate soft brush, and let the existing palm mute do its own cut.
    let tailDb=take?.tailDb ?? 5;
    if (note.muted) tailDb=0;
    else if (note.gentle) tailDb*=.76;
    else if (note.strum) tailDb+=1.2;
    return {level,support,tailDb,attack:.002+soft*.004,time:take?.time};
  }

  // gap is the time to the next attack on THIS string. An unplayed
  // subdivision is never a note-off. A palm cut is a deliberate exception.
  function envelope(note,{spb,gap=Infinity,nextPitch,ring=0,lift=Infinity,final=false,loop=false,preview=false}) {
    const bass=note.string>=4;
    const length=Math.max(.002,note.duration*spb);
    const empty=Math.max(0,note.trailingBeats||0)*spb;
    if (note.muted) return {hold:Math.min(.022,gap*.35),fade:Math.min(.068,gap*.8)};
    const common=nextPitch===note.pitch && gap-length<2*spb;
    const extra=Math.min(empty*.28,.45);
    let hold=length;
    let fade=(bass ? .46 : .53)+Math.min(.28,spb*.30)+extra;
    if (preview) {
      hold=note.strum ? 1.22 : 1.08;
      fade=bass ? 1.4 : 1.14;
    } else if (final && !loop) {
      hold=Math.max(length+.09,1.05)+extra;
      fade=(bass ? 1.78 : 1.53)+extra;
    } else if (common) {
      hold+=Math.min(spb*.5,.35);
      fade+=.16;
    } else if (note.solo) {
      hold+=Math.min(spb*.2,.15);
    }
    // Open up the release into silence. A returning pick or a loop still
    // damps the same string at its next attack, even on a slow brush.
    if (note.gentle) {
      if (preview || (final && !loop)) {
        hold=preview ? 1.55 : Math.max(length+.2,1.55)+extra;
        fade=(bass ? 2.82 : 2.45)+(preview ? 0 : extra);
      } else fade+=.22;
    }
    // Let the recording supply its own decay for a free string or a held
    // common tone. A change of grip can stop a string without picking it.
    if (ring>hold) hold=ring;
    if (lift<gap) {
      hold=Math.min(hold,lift);
      fade=Math.min(fade,lift-hold+.095);
    }
    if (!Number.isFinite(gap)) return {hold,fade};
    const damper=Math.min(common ? .09 : bass ? .074 : .060,Math.max(.012,gap*.42));
    if (gap<=hold) {
      // Keep the original vibration until the pick returns, then damp the
      // old string under the new attack. No advance dip before the beat.
      return {hold:Math.max(0,gap-damper*.14),fade:damper};
    }
    return {hold,fade:Math.min(fade,gap-hold+damper*.86)};
  }

  function amplitude(time,hold,fade) {
    const x=clamp((time-hold)/fade,0,1);
    const smooth=(1-x)*(1-x)*(1+2*x);
    // A light, lingering tail after the main release. Preserve the short
    // damping curve for a returning pick, palm mute or repeated piano key.
    if (fade<.12) return Math.pow(smooth,1.42);
    return smooth*(.40+.60*Math.exp(-3.6*x*x));
  }
  function applyGain(gain,at,level,hold,fade,skip,support=0,
    {time=support>.6 ? .46 : .295,attack=.002,tailDb=0}={}) {
    // Resume at the sample's current age. Only ramp in for a few ms to
    // prevent a click when resuming in the middle of a waveform.
    const ramp=Math.min(skip ? .007 : attack,(hold+fade-skip)*.35);
    const from=skip+ramp;
    // Keep the first 60 ms intact. Ease the older sound into the background
    // by sample age, so seeking, long open strings and rests follow the same
    // curve. Only the recording compensation stops changing at lift-off.
    const body=t=>{
      const supported=level*(1+support*(1-Math.exp(-Math.min(hold,t)/time)));
      if (!tailDb || t<=.06) return supported;
      const decay=1-Math.exp((.06-t)/.46);
      return supported*10**(-tailDb*decay/20);
    };
    gain.setValueAtTime(0,at);
    gain.linearRampToValueAtTime(body(from)*amplitude(from,hold,fade),at+ramp);
    if (support || tailDb) for (const t of [.06,.18,.38,.78,1.3,2.25]) {
      if (from<t && t<hold) gain.linearRampToValueAtTime(body(t),at+t-skip);
    }
    // The string or piano is still vibrating here. A step to the final
    // sustain gain injects a short click at the start of every release.
    if (from<hold) gain.linearRampToValueAtTime(body(hold),at+hold-skip);
    for (let i=1;i<=14;i++) {
      const t=hold+fade*i/14;
      if (t>from) gain.linearRampToValueAtTime(body(t)*amplitude(t,hold,fade),at+(t-skip));
    }
  }

  // High transpositions and the compact startup bank can run out of audio
  // while the key is still held. Reserve part of the recording for release.
  function fitRelease({hold,fade},limit) {
    const end=Math.min(hold+fade,limit);
    const release=hold>=limit ? Math.max(fade,.5) : fade;
    return {end,hold:Math.min(hold,end-Math.min(release,end*.24,.82))};
  }

  const impulses=new Map();
  function room(ctx) {
    const sr=ctx.sampleRate;
    if (impulses.has(sr)) return impulses.get(sr);
    const ir=ctx.createBuffer(2,Math.round(sr*.54),sr);
    // Close, centered dry sound. Small early reflections and a darker diffuse
    // tail are kept in a separate send, with no direct sound inside the IR.
    const walls=[
      [[.0097,.52],[.0159,-.38],[.0214,.28],[.0287,.22],[.0346,-.17],[.0461,.10]],
      [[.0118,.48],[.0138,-.37],[.0197,.29],[.0261,.25],[.0377,-.16],[.0433,.11]]
    ];
    for (let ch=0;ch<2;ch++) {
      const d=ir.getChannelData(ch);
      let state=2731+ch*3709, smooth=0;
      for (let i=Math.ceil(.021*sr);i<d.length;i++) {
        const t=i/sr-.021;
        state=(Math.imul(state,1664525)+1013904223)>>>0;
        const noise=state/2147483648-1;
        smooth+=(noise-smooth)*(.52/(1+t*8));
        d[i]=smooth*Math.min(1,t/.012)*Math.exp(-14.2*t);
      }
      let power=0;
      for (const x of d) power+=x*x;
      const scale=.53/Math.sqrt(power);
      for (let i=0;i<d.length;i++) d[i]*=scale;
      for (const [seconds,gain] of walls[ch]) d[Math.round(sr*seconds)]+=gain;
    }
    impulses.set(sr,ir);
    return ir;
  }
  function filter(ctx,type,hz,q,gain=0) {
    const node=ctx.createBiquadFilter();
    node.type=type;
    node.frequency.value=hz;
    node.Q.value=q;
    node.gain.value=gain;
    return node;
  }
  const outputs=new WeakMap();
  function close(ctx) {
    if (!ctx || ctx.state==='closed') return;
    const master=outputs.get(ctx);
    const finish=()=>{if (ctx.state!=='closed') ctx.close().catch(()=>{});};
    if (!master || ctx.state!=='running') return finish();
    // A manual jump must not cut a nonzero audio sample in half. The next
    // transport starts on its own clock, after this short click guard.
    const now=ctx.currentTime;
    master.gain.setValueAtTime(master.gain.value,now);
    master.gain.linearRampToValueAtTime(0,now+.012);
    outputs.delete(ctx);
    setTimeout(finish,24);
  }
  function graph(ctx) {
    const master=ctx.createGain();
    // Leave peaks alone until the combined sample signal approaches full
    // scale. A soft ceiling also protects user-entered simultaneous attacks.
    const ceiling=ctx.createWaveShaper();
    master.gain.value=.5;
    ceiling.curve=Float32Array.from({length:4097},(_,i)=>{
      const x=i/1024-2, k=.74;
      return Math.abs(x)<=k ? x : Math.sign(x)*(k+.24*Math.tanh((Math.abs(x)-k)/.24));
    });
    master.connect(ceiling);
    ceiling.connect(ctx.destination);
    const guitar=ctx.createGain();
    guitar.gain.value=.45;
    const body=filter(ctx,'highpass',42,-2);
    guitar.connect(body); body.connect(master);
    const piano=filter(ctx,'highpass',85,-1);
    piano.connect(master);

    const send=filter(ctx,'highpass',155,-2);
    const dark=filter(ctx,'lowpass',4800,-2);
    const convolution=ctx.createConvolver();
    convolution.normalize=false;
    convolution.buffer=room(ctx);
    const wet=ctx.createGain();
    wet.gain.value=.062;
    body.connect(send);
    piano.connect(send);
    send.connect(dark); dark.connect(convolution); convolution.connect(wet); wet.connect(master);
    outputs.set(ctx,master);
    return {guitar,piano,tail:convolution.buffer.duration};
  }

  // Each sampled key has its own lead-in, level trim (dB) and sustain
  // compensation. Keep the loading order and the playback data together.
  const pianoKeys = [
    {pitch:51,name:'Ds3',offset:.009,trim:-.55,lift:.22},
    {pitch:54,name:'Fs3',offset:.009,trim: .65,lift:.26},
    {pitch:57,name:'A3', offset:.010,trim:1.95,lift:.22},
    {pitch:60,name:'C4', offset:.010,trim:-1.05,lift:.85},
    {pitch:63,name:'Ds4',offset:.009,trim: .28,lift:1.10},
    {pitch:66,name:'Fs4',offset:.011,trim: .35,lift:.78},
    {pitch:69,name:'A4', offset:.008,trim:-.21,lift:1.50},
    {pitch:72,name:'C5', offset:.006,trim: .15,lift:1.68}
  ];
  const pianoRoots=pianoKeys.map(k=>[k.pitch,k.name]);

  // 80% reproduces the audition mix (gain .32), with room to turn up.
  function pianoGain(percent) {
    return .5*(clamp(percent,0,100)/100)**2;
  }
  function setPianoVolume(bus,percent) {
    const {gain,context}=bus;
    const target=pianoGain(percent), now=context.currentTime;
    if (context.state!=='running') {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(target,now);
      return;
    }
    // Retarget from the current, possibly unfinished, ramp. The clock,
    // the guitar bus and already sounding piano notes stay in place.
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
    else {
      const current=gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(current,now);
    }
    gain.linearRampToValueAtTime(target,now+.024);
  }

  // Imported leads store silence as gaps. Restore phrase boundaries so they
  // get the same release and re-entry as the written rests in 《后来》.
  function voicedPhrases(notes) {
    const line=[];
    let end=0;
    for (const note of notes) {
      const gap=note.beat-end;
      if (note.pitch && gap>=.25-1e-6) line.push({beat:end,pitch:0,duration:gap});
      line.push(note);
      end=Math.max(end,note.beat+note.duration);
    }
    return line;
  }

  // Shape the piano lead from the written phrase, not from playback order.
  // Seeking and looping therefore give the same touch as playing through.
  function pianoNote(melody,i,{capo,spb,length,strum}) {
    const n=melody[i], prev=melody[i-1], next=melody[i+1];
    const pitch=n.pitch+capo;
    const key=nearest(pianoKeys,k=>Math.abs(k.pitch-pitch));
    const short=n.duration<.35, repeated=next?.pitch===n.pitch;
    const emphasis=!prev?.pitch ? .35 : short ? -1.15 :
      n.beat%2===0 ? .45 : n.beat%1===0 ? -.15 : -.65;
    const repeatTouch=prev?.pitch!==n.pitch ? 0 : melody[i-2]?.pitch===n.pitch ? .22 : -.7;
    const touch=emphasis*1.65+repeatTouch*1.2;
    // Keep neighbouring keys connected, but avoid piling up tails under
    // a quick run. A rest gives the dampers longer to settle.
    const bridge=short ? Math.min(.17,spb*.23) : Math.min(.33,spb*.40);
    let fade;
    if (repeated) fade=Math.min(.096,length*.45);
    else if (next?.pitch) fade=Math.min(bridge,.065+next.duration*spb*.86);
    else {
      let j=i+1;
      while (j<melody.length && !melody[j].pitch) j++;
      if (j===melody.length) fade=Math.min(1.4,.85+spb*.5);
      else {
        const gap=Math.max(0,melody[j].beat-n.beat-n.duration)*spb;
        fade=Math.min(.84,.175+gap*.98);
      }
    }
    return {
      index:pianoKeys.indexOf(key), rate:2**((pitch-key.pitch)/12),
      offset:key.offset, lift:key.lift,
      level:10**((4.5+(strum?2.4:0)+touch+key.trim)/20),
      treble:-1.30+Math.min(.45,touch)*1.15,
      hold:length-(repeated?Math.min(.021,length*.085):0),
      fade
    };
  }

  function playPiano(ctx,bus,bank,note,at,age) {
    const buffer=bank[note.index];
    const limit=(buffer.duration-note.offset)/note.rate;
    const {hold,end}=fitRelease(note,limit);
    if (end-age<.002) return at;
    const src=ctx.createBufferSource(), env=ctx.createGain();
    const touch=filter(ctx,'highshelf',2350,1,note.treble);
    src.buffer=buffer;
    src.playbackRate.value=note.rate;
    applyGain(env.gain,at,note.level,hold,end-hold,age,note.lift,{time:.39,tailDb:4.1});
    src.connect(touch); touch.connect(env); env.connect(bus);
    const stop=at+end-age;
    src.start(at,note.offset+age*note.rate);
    src.stop(stop);
    src.onended=()=>{src.disconnect();touch.disconnect();env.disconnect();};
    return stop;
  }

  // The transcriber can also use a synthetic string without fetching
  // any recordings. Filter around the fractional delay, so the pitch
  // doesn't go flat when the high harmonics are damped.
  const strings=new Map();
  function pluck(ctx,pitch) {
    const sr=ctx.sampleRate;
    const key=sr+'-'+pitch;
    if (strings.has(key)) return strings.get(key);
    const hz=clamp(440*2**((pitch-69)/12),38,sr/10);
    const period=sr/hz, lag=Math.floor(period), frac=period-lag;
    const seconds=clamp(5.6*(100/hz)**.3,2.35,5.6);
    const buf=ctx.createBuffer(1,Math.ceil(sr*seconds),sr);
    const d=buf.getChannelData(0);
    const radius=Math.max(1,Math.ceil(period/(2*Math.PI)*Math.sqrt(.14/(.18*hz))));
    const start=lag+radius+1;
    const alpha=(1-Math.exp(-.14/hz))/(2*(1-Math.cos(2*Math.PI*radius/period)));
    const decay=Math.exp((-6.91/seconds+.14)/hz);
    // Excite the string at a point a little way from the bridge. Seed only
    // one period with the resulting partials, then let the string ring.
    for (let k=1;k<=Math.min(46,Math.floor(8800/hz));k++) {
      const body=1+.45*Math.exp(-(((hz*k-198)/48)**2));
      const amp=body*Math.sin(Math.PI*k*.156)*Math.exp(-hz*k/8400)/k**1.17;
      for (let i=0;i<start;i++) d[i]+=amp*Math.sin(2*Math.PI*k*i/period+.08*k);
    }
    const a=frac*(frac-1)/2, b=1-frac*frac, c=frac*(frac+1)/2;
    const point=i=>a*d[i+1]+b*d[i]+c*d[i-1];
    for (let i=start;i<d.length;i++) {
      const j=i-lag;
      d[i]=decay*((1-2*alpha)*point(j)+alpha*(point(j-radius)+point(j+radius)));
    }
    let energy=0;
    const count=Math.round(sr*.125);
    for (let i=0;i<count;i++) energy+=d[i]*d[i];
    const level=.166/Math.sqrt(energy/count);
    let seed=9137+pitch, pick=0;
    for (let i=0;i<d.length;i++) {
      d[i]*=level;
      if (i<.044*sr) {
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        pick+=.43*(seed/2147483648-1-pick);
        d[i]+=.165*pick*Math.exp(-i/(.008*sr));
      }
    }
    if (strings.size>=18) strings.delete(strings.keys().next().value);
    strings.set(key,buf);
    return buf;
  }

  function playString(ctx,graph,bank,note,at,skip,beat,timing,picks=1) {
    const src=ctx.createBufferSource();
    let offset=0;
    const take=bank && nearest(bank,t=>Math.abs(t.pitch-note.pitch));
    const dynamics=touch(note,beat,take?.pitch,picks);
    if (take) {
      bank.prepare?.(bank.indexOf(take));
      src.buffer=take.buffer;
      src.playbackRate.value=2**((note.pitch-take.pitch)/12);
      offset=take.offset;
    } else {
      src.buffer=pluck(ctx,note.pitch);
    }
    const limit=(src.buffer.duration-offset)/src.playbackRate.value;
    const {hold,end}=fitRelease(timing,limit);
    if (end-skip<.002) return;
    const env=ctx.createGain();
    applyGain(env.gain,at,dynamics.level,hold,end-hold,skip,dynamics.support,dynamics);
    let damp;
    if (note.muted) {
      damp=filter(ctx,'lowpass',1700,-1);
      damp.frequency.setValueAtTime(1700,at);
      damp.frequency.exponentialRampToValueAtTime(310,at+.037);
      src.connect(damp); damp.connect(env);
    } else if (note.gentle) {
      damp=filter(ctx,'highshelf',2650,0,-3.2);
      src.connect(damp); damp.connect(env);
    } else src.connect(env);
    env.connect(graph.guitar);
    src.start(at,offset+skip*src.playbackRate.value);
    src.stop(at+(end-skip));
    src.onended=()=>{src.disconnect();damp?.disconnect();env.disconnect();};
    return {end:at+(end-skip),damp(when) {
      if (env.gain.cancelAndHoldAtTime) env.gain.cancelAndHoldAtTime(when);
      else {
        const value=env.gain.value;
        env.gain.cancelScheduledValues(when);
        env.gain.setValueAtTime(value,when);
      }
      env.gain.linearRampToValueAtTime(0,when+.056);
      src.stop(when+.058);
    }};
  }

  return {sampleStore,touch,envelope,amplitude,applyGain,room,graph,close,pluck,playString,
    pianoRoots,pianoGain,setPianoVolume,voicedPhrases,pianoNote,playPiano};
})();
if (typeof module!=='undefined' && module.exports) module.exports=GuitarSound;
