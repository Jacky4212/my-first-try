'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const S=require('../guitar-sound.js');
const P=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../guitar-parts.js'),'utf8')+'\nGuitarParts');
const stroke={duration:2,pitch:55,string:3,strum:true,velocity:85};
function context(sampleRate) {
  return {sampleRate,createBuffer(channels,length,sr) {
    const data=Array.from({length:channels},()=>new Float32Array(length));
    return {sampleRate:sr,length,duration:length/sr,getChannelData:i=>data[i]};
  }};
}
function rms(data) {
  let sum=0;
  for (const x of data) sum+=x*x;
  return Math.sqrt(sum/data.length);
}

test('the same take keeps its dynamics across scores, with a softer return and a supported A2',()=>{
  const note=Object.freeze({...stroke,string:5,pitch:45,velocity:96});
  const full=S.touch(note,2,45);
  const soft=S.touch({...note,velocity:63,up:true},2,45);
  assert.deepEqual(full,S.touch(note,2,45));
  assert.ok(soft.level<full.level && soft.attack>full.attack);
  assert.ok(full.level<S.touch(note,2,40).level && full.support>S.touch(note,2,40).support);
  assert.equal(S.touch({...note,muted:true},2,45).support,0);
  const pluck={...note,strum:false};
  const single=S.touch(pluck,2,45),pinch=S.touch(pluck,2,45,3);
  assert.ok(pinch.level<single.level && pinch.level*Math.sqrt(3)>single.level);
  assert.equal(pinch.support,single.support);
  assert.deepEqual(S.touch(note,2,45,3),full);
});

test('late resonance gets quieter without moving the attack or cutting any string short',()=>{
  const trace=(touch,skip=0)=>{
    const points=[];
    const add=(v,t)=>points.push([t+skip,v]);
    S.applyGain({setValueAtTime:add,linearRampToValueAtTime:add},0,touch.level,
      2.4,1.4,skip,touch.support,touch);
    return points;
  };
  for(const root of [40,45,50,55,59,64,69,74,undefined]){
    const sweep=S.touch(stroke,0,root);
    const picked=S.touch({...stroke,strum:false},0,root);
    const soft=S.touch({...stroke,gentle:true},0,root);
    assert.ok(sweep.tailDb>picked.tailDb && picked.tailDb>soft.tailDb);
    assert.equal(S.touch({...stroke,muted:true},0,root).tailDb,0);
    for(const touch of [sweep,picked,soft]){
      const full=trace({...touch,tailDb:0}),lighter=trace(touch);
      assert.deepEqual(lighter.map(p=>p[0]),full.map(p=>p[0]));
      assert.deepEqual(lighter.filter(([t])=>t<=.06),full.filter(([t])=>t<=.06));
      let last=1;
      for(const [i,[t,v]] of lighter.entries()){
        if(t<=.06 || i===lighter.length-1)continue;
        const ratio=v/full[i][1];
        assert.ok(ratio<last && ratio>.35);
        if(t>=.78)assert.ok(ratio<.8);
        last=ratio;
      }
      for(const age of [.57,2.83]){
        const resumed=trace(touch,age).slice(2);
        const rest=lighter.slice(-resumed.length);
        resumed.forEach(([t,v],i)=>{
          assert.ok(Math.abs(t-rest[i][0])<1e-8);
          assert.equal(v,rest[i][1]);
        });
      }
    }
  }
});

test('a gentle sweep is quieter and slower, keeping every pitch, beat, direction and following attack',()=>{
  const shape=[3,2,0,0,0,3];
  for(const symbol of ['↓','↑','⇓']) for(const bpm of [40,70,120,300]) for(const span of [1/12,.25,1,2]){
    const play=gentle=>P.strokeNotes([{beat:0,symbol,gentle},{beat:span,symbol:'↓'}],4,shape,1,bpm);
    const normal=play(false), brushed=play(true);
    const count=normal.length-6;
    assert.deepEqual(normal.slice(count),brushed.slice(count));
    assert.equal(brushed[0].beat,0);
    for(let i=0;i<count;i++){
      const n=brushed[i];
      assert.equal(n.string,normal[i].string);
      assert.equal(n.pitch,normal[i].pitch);
      assert.ok(n.velocity<normal[i].velocity);
      assert.ok(n.beat<span && n.beat>=normal[i].beat);
      assert.equal(n.strokeOffset,n.beat);
      if(i)assert.ok(n.beat>brushed[i-1].beat);
    }
    if (span>=1) assert.ok(brushed[count-1].beat>normal[count-1].beat*2);
    assert.equal(normal.some(n=>'gentle' in n || 'strokeOffset' in n),false);
  }
  for(const symbol of ['×','低','·','双']){
    const play=gentle=>P.strokeNotes([{beat:0,symbol,gentle}],1,shape,0,70);
    assert.deepEqual(play(true),play(false));
  }
});

test('gentle releases fade well past a normal ending but yield to a returning pick and loop',()=>{
  for(const string of [1,3,4,6]){
    const normal={...stroke,string,duration:.8}, gentle={...normal,gentle:true};
    for(const opts of [{spb:.8,final:true},{spb:.8,preview:true}]){
      const a=S.envelope(normal,opts), b=S.envelope(gentle,opts);
      assert.ok(b.hold+b.fade>a.hold+a.fade+1);
      assert.ok(S.amplitude(a.hold+a.fade,b.hold,b.fade)>.1);
      assert.equal(S.amplitude(b.hold+b.fade,b.hold,b.fade),0);
    }
    for(const gap of [.035,.125,.5,.95]){
      const {hold,fade}=S.envelope(gentle,{spb:.8,gap,loop:true,final:true});
      assert.ok(hold+fade<=gap+.08);
    }
  }
});

test('a returning pick damps just its own string beneath the next attack',()=>{
  for (const spb of [.2,.6,1.1]) for (const gap of [spb/6,spb/4,spb/2,spb]) {
    const e=S.envelope(stroke,{gap,nextPitch:55,spb});
    assert.ok(e.hold>gap-.014);
    assert.ok(S.amplitude(gap,e.hold,e.fade)>.85);
    assert.ok(e.hold+e.fade>gap && e.hold+e.fade<gap+.08);
    const other=S.envelope(stroke,{spb});
    assert.equal(S.amplitude(gap,other.hold,other.fade),1);
  }
});

test('chord changes, common notes, open beats, the final chord and cuts have distinct releases',()=>{
  const off=(note,params)=>S.envelope({...stroke,...note},{spb:.6,...params});
  const normal=off({},{gap:2,nextPitch:57});
  const common=off({},{gap:2,nextPitch:55});
  const rings=off({trailingBeats:1.5});
  const last=off({},{final:true});
  const mute=off({muted:true},{final:true});
  assert.ok(normal.hold===1.2 && common.hold>normal.hold);
  assert.ok(normal.fade<rings.fade && rings.fade<last.fade);
  assert.ok(last.fade>1 && mute.hold+mute.fade<.10);
  const loop=off({trailingBeats:2},{gap:1.2,final:true,loop:true});
  assert.ok(loop.hold+loop.fade<1.28);
});

test('the release is continuous, falls progressively and never jumps up after seeking',()=>{
  const hold=.34,fade=.71;
  let prev=1;
  for (let n=0;n<=100;n++) {
    const value=S.amplitude(hold+fade*n/100,hold,fade);
    assert.ok(value>=0 && value<=prev && prev-value<.03);
    prev=value;
  }
  assert.ok(prev<1e-8);
  const points=[];
  const record=(value,time)=>points.push({value,time});
  S.applyGain({setValueAtTime:record,linearRampToValueAtTime:record},1.1,.45,hold,fade,.72,.18);
  assert.equal(points[0].value,0);
  assert.ok(points[1].value<.23);
  assert.ok(points.at(-1).value<1e-8 && Math.abs(points.at(-1).time-1.43)<1e-9);
  for (let i=2;i<points.length;i++) {
    assert.ok(points[i].time>points[i-1].time && points[i].value<=points[i-1].value);
  }
});

test('ringing strings and piano notes reach the release without an instantaneous gain change',()=>{
  for(const [level,support,hold,fade] of [
    [.47,1.03,.37,.078], // A2, picked again before the next support point
    [.41,.50,.74,.37],
    [.37,.21,2.5,2.55], // final gentle downstroke
    [2.1,.48,60/70/4,.135], // sixteenth-note piano
    [1.4,.46,.41,.09],
    [.3,0,.022,.068]
  ]){
    for(const skip of [0,hold*.62,hold-.001,hold+fade*.6]){
      const points=[];
      const gain={
        setValueAtTime:(value,time)=>points.push({kind:'step',value,time}),
        linearRampToValueAtTime:(value,time)=>points.push({kind:'ramp',value,time})
      };
      const at=8.5;
      S.applyGain(gain,at,level,hold,fade,skip,support);
      assert.deepEqual(points[0],{kind:'step',value:0,time:at});
      for(let i=1;i<points.length;i++){
        assert.equal(points[i].kind,'ramp');
        assert.ok(points[i].time>points[i-1].time);
        assert.ok(points[i].value>=0);
      }
      const stop=points.at(-1);
      assert.ok(Math.abs(stop.time-(at+hold+fade-skip))<1e-9 && stop.value<1e-8);
      if(!skip){
        const peak=points.find(p=>Math.abs(p.time-(at+hold))<1e-9);
        const expected=level*(1+support*(1-Math.exp(-hold/(support>.6 ? .46 : .295))));
        assert.ok(Math.abs(peak.value-expected)<1e-9);
      }
    }
  }
});

test('the short stereo room has no direct tap or steady noise floor',()=>{
  for (const sr of [44100,48000]) {
    const room=S.room(context(sr));
    assert.equal(room,S.room(context(sr)));
    const a=room.getChannelData(0), b=room.getChannelData(1);
    assert.ok(room.duration<.6 && room.duration>.4);
    assert.equal(rms(a.subarray(0,Math.floor(sr*.008))),0);
    assert.notDeepEqual(a.subarray(0,Math.ceil(sr*.015)),b.subarray(0,Math.ceil(sr*.015)));
    assert.ok(rms(a.subarray(-Math.round(sr*.07)))<rms(a.subarray(0,Math.round(sr*.1)))*.002);
  }
});

test('all six strings stay inside each fast sixteenth or compound strum',()=>{
  for (const bpm of [50,82,180,300]) for (const n of [2,4,6]) {
    const steps=Array.from({length:n},(_,i)=>({beat:i/n,symbol:i%2?'↑':'↓',strings:[6,5,4,3,2,1]}));
    const notes=P.strokeNotes(steps,1,[0,2,2,0,0,0],0,bpm);
    assert.equal(notes.length,n*6);
    for (let i=0;i<n;i++) {
      const group=notes.slice(i*6,i*6+6);
      assert.equal(group[0].beat,i/n);
      assert.equal(group[0].string,i%2?1:6);
      assert.ok(group.at(-1).beat<(i+1)/n);
      assert.ok(group.every((v,j)=>j===0 || v.beat>group[j-1].beat));
    }
  }
});

test('the transcriber’s synthetic option stays tuned and ringing across sample rates',()=>{
  for (const sr of [44100,48000]) for (const midi of [40,45,50,55,59,64,76]) {
    const ctx=context(sr);
    const buffer=S.pluck(ctx,midi);
    assert.equal(S.pluck(ctx,midi),buffer);
    const x=buffer.getChannelData(0);
    const sustain=rms(x.subarray(Math.round(sr*.47),Math.round(sr*.65)));
    assert.ok(sustain>.025 && sustain<.25,midi+' level '+sustain);
    const period=sr/(440*2**((midi-69)/12));
    // Locate the autocorrelation peak over many periods, so a single
    // discrete sample of lag has much less than a cent of pitch error.
    const cycles=Math.round(.26*sr/period);
    const expected=period*cycles;
    let max=-Infinity, lag=0;
    for (let d=Math.round(expected)-10;d<=Math.round(expected)+10;d++) {
      let xy=0,xx=0,yy=0;
      for (let i=Math.round(sr*.14);i<sr*.41;i++) {
        xy+=x[i]*x[i+d];xx+=x[i]*x[i];yy+=x[i+d]*x[i+d];
      }
      const value=xy/Math.sqrt(xx*yy);
      if (value>max){max=value;lag=d;}
    }
    assert.ok(max>.91 && Math.abs(1200*Math.log2(lag/expected))<1.5,midi+' pitch at '+sr);
  }
});

test('the piano fader recalls the audition level at 80% and retargets only its own bus',()=>{
  assert.equal(S.pianoGain(-5),0);
  assert.equal(S.pianoGain(0),0);
  assert.ok(Math.abs(S.pianoGain(80)-.32)<1e-9);
  assert.equal(S.pianoGain(110),.5);
  const log=[];
  const context={currentTime:3,state:'running'};
  const gain={
    value:.2,
    cancelAndHoldAtTime:t=>log.push(['hold',t]),
    cancelScheduledValues:t=>log.push(['cancel',t]),
    setValueAtTime:(v,t)=>log.push(['set',v,t]),
    linearRampToValueAtTime:(v,t)=>log.push(['ramp',v,t])
  };
  S.setPianoVolume({context,gain},0);
  assert.deepEqual(log.splice(0),[['hold',3],['ramp',0,3.024]]);
  delete gain.cancelAndHoldAtTime;
  S.setPianoVolume({context,gain},50);
  assert.deepEqual(log.splice(0),[['cancel',3],['set',.2,3],['ramp',.125,3.024]]);
  context.state='suspended';
  S.setPianoVolume({context,gain},100);
  assert.deepEqual(log,[['cancel',3],['set',.5,3]]);
});

test('the piano lead follows every score pitch, including repeats and capo changes',()=>{
  const {houraiOrder,pianoEvents}=vm.runInNewContext(
    fs.readFileSync(path.join(__dirname,'../hourai-score.js'),'utf8')+'\n({houraiOrder,pianoEvents})');
  const melody=houraiOrder.flatMap((bar,i)=>pianoEvents(bar).map(n=>({...n,beat:4*i+n.beat})));
  const samples=new Set();
  melody.forEach((event,i)=>{
    if(!event.pitch)return;
    for (const capo of [0,3,7,12]) {
      const note=S.pianoNote(melody,i,{capo,spb:.8,length:.8*event.duration});
      const [root,name]=S.pianoRoots[note.index];
      samples.add(name);
      assert.ok(Math.abs(root+12*Math.log2(note.rate)-event.pitch-capo)<1e-8);
      assert.ok(note.hold>0 && note.fade>0 && note.level>0 && note.offset>=0);
    }
  });
  assert.equal(samples.size,S.pianoRoots.length);
  for(const name of samples)assert.ok(fs.existsSync(path.join(__dirname,'../piano-samples',name+'.mp3')));
});

test('an imported vocal line plays the same piano part as the original 《后来》 score',()=>{
  const page=fs.readFileSync(path.join(__dirname,'../guitar.html'),'utf8');
  for (const id of ['pianoVolume','leadVolume']) {
    assert.match(page,new RegExp('id="'+id+'"[^>]*value="80"'));
  }
  const {houraiOrder,pianoEvents}=vm.runInNewContext(
    fs.readFileSync(path.join(__dirname,'../hourai-score.js'),'utf8')+'\n({houraiOrder,pianoEvents})');
  const score=houraiOrder.flatMap((bar,i)=>pianoEvents(bar).map(n=>({...n,beat:i*4+n.beat})));
  const lead=score.filter(n=>n.pitch).map(n=>({...n,pitch:n.pitch+3}));
  function performance(line,capo) {
    return Array.from(line).flatMap((n,i)=>n.pitch ? [{
      beat:n.beat,...S.pianoNote(line,i,{capo,spb:.8,length:n.duration*.8,
        strum:houraiOrder[Math.floor(n.beat/4)]>=51})
    }] : []);
  }
  assert.deepEqual(performance(S.voicedPhrases(lead),0),performance(score,3));
});

test('piano phrase gaps preserve short articulations, explicit rests and the saved lead',()=>{
  const lead=Object.freeze([
    {beat:0,pitch:60,duration:.375}, {beat:.5,pitch:60,duration:.25},
    {beat:1,pitch:60,duration:.5}, {beat:1.5,pitch:0,duration:.125},
    {beat:1.625,pitch:64,duration:.5}
  ].map(Object.freeze));
  const line=S.voicedPhrases(lead);
  assert.deepEqual(line,[lead[0],lead[1],{beat:.75,pitch:0,duration:.25},...lead.slice(2)]);
  assert.deepEqual(S.voicedPhrases(line),line);
  assert.deepEqual(S.voicedPhrases([]),[]);
});

test('piano phrases separate repeated notes, connect legato, and lift the lead over strums',()=>{
  const melody=[60,60,60,62,64,0].map((pitch,i)=>({pitch,beat:i,duration:i===3?.25:1}));
  const note=(i,strum=false)=>S.pianoNote(melody,i,{spb:1,length:melody[i].duration,capo:3,strum});
  assert.ok(note(0).hold<1 && note(0).fade<note(3).fade);
  assert.ok(note(1).level<note(2).level);
  assert.ok(note(3).fade<note(2).fade && note(2).fade<note(4).fade);
  assert.equal(note(4).hold,1);
  assert.equal(note(2,true).rate,note(2).rate);
  assert.ok(Math.abs(20*Math.log10(note(2,true).level/note(2).level)-2.4)<1e-8);
});

test('piano release respects fast runs, consecutive rests, re-entry and the last key',()=>{
  const first={pitch:60,beat:0,duration:1};
  const play=(...line)=>S.pianoNote([first,...line],0,{capo:0,spb:.8,length:.8});
  const next={pitch:62,beat:1,duration:1};
  const rest={pitch:0,beat:1,duration:.25};
  assert.ok(play({...next,duration:.125}).fade<play(next).fade);
  const breath=play(rest,{...next,beat:1.25});
  const pause=play(rest,{...rest,beat:1.25,duration:1},{...next,beat:2.25});
  assert.ok(breath.fade<pause.fade && pause.fade<play().fade);
  assert.deepEqual(play(rest),play());
  assert.equal(breath.hold,first.duration*.8);
});

test('seeking into a piano note preserves sample age and fades before the recording ends',()=>{
  const record=[],start=[],stop=[];
  const gain={setValueAtTime:(v,t)=>record.push([v,t]),linearRampToValueAtTime:(v,t)=>record.push([v,t])};
  const ctx={
    createBufferSource:()=>({playbackRate:{},connect(){},start:(...args)=>start.push(args),stop:t=>stop.push(t)}),
    createBiquadFilter:()=>({frequency:{},Q:{},gain:{},connect(){}}),
    createGain:()=>({gain,connect(){}})
  };
  const note={index:0,offset:.01,rate:1.25,level:1,lift:.3,hold:3,fade:.4,treble:-1};
  const play=age=>S.playPiano(ctx,{},[{duration:2.51}],note,5,age);
  assert.equal(play(.5),6.5);
  assert.deepEqual(start,[[5,.635]]);
  assert.deepEqual(stop,[6.5]);
  assert.equal(record[0][0],0);
  // A sustained key is lighter at 780 ms, including after a seek.
  const v=record.find(([,t])=>Math.abs(t-5.28)<1e-8)[0];
  const ratio=v/(1+note.lift*(1-Math.exp(-.78/.39)));
  assert.ok(ratio>.67 && ratio<.8);
  const release=record.slice(1).filter(([,t])=>t>6.15 && t<=6.4);
  assert.ok(release.length>1 && release[0][0]>release.at(-1)[0]);
  assert.ok(record.at(-1)[0]<1e-8 && Math.abs(record.at(-1)[1]-6.5)<1e-8);
  assert.equal(play(2.1),5);
  assert.equal(start.length,1);
});
test('a transposed short guitar take reserves a gradual fade before its last frame',()=>{
  const points=[],record=(v,t)=>points.push([v,t]);
  const ctx={
    createBufferSource:()=>({playbackRate:{},connect(){},start(){},stop(){}}),
    createGain:()=>({gain:{setValueAtTime:record,linearRampToValueAtTime:record},connect(){}})
  };
  const bank=[{pitch:64,offset:.04,buffer:{duration:3.04}}];
  const note={...stroke,string:1,pitch:76};
  const voice=S.playString(ctx,{},bank,note,2,0,0,{hold:3,fade:1});
  assert.equal(voice.end,3.5);
  const tail=points.filter(([,t])=>t>3.18);
  assert.ok(tail.length>5 && tail[0][0]>tail[1][0]);
  assert.ok(tail.at(-1)[0]<1e-8 && tail.at(-1)[1]===voice.end);
});
const sample='guitar-samples/D3.mp3';
const decoder={async decodeAudioData(bytes){
  const taken=structuredClone(bytes,{transfer:[bytes]});
  if (!taken.byteLength) throw Error('corrupt audio');
  return new Uint8Array(taken)[0];
}};
test('opening the guitar editor and playing share one fetch and reuse verified bytes after reload',async()=>{
  const disk=new Map(), requests=[];
  const open=async()=>({
    match:async url=>disk.get(url)?.clone(),
    put:async (url,res)=>disk.set(url,res)
  });
  const store=S.sampleStore({open,request:async url=>{
    requests.push(url);
    return new Response(Uint8Array.of(37));
  }});
  const warm=store.warm(sample);
  assert.equal(await store.decode(decoder,sample),37);
  await warm;
  assert.equal(await store.decode(decoder,sample),37);
  assert.deepEqual(requests,[sample]);
  assert.deepEqual([...disk.keys()],[sample]);
  const reopened=S.sampleStore({open,request:()=>assert.fail('unexpected network request')});
  assert.equal(await reopened.decode(decoder,sample),37);
});

test('background instruments fetch together but decode one at a time without blocking foreground audio',async()=>{
  const downloads=[],started=[];
  const store=S.sampleStore({open:async()=>null,request:async url=>{
    downloads.push(url);
    return {ok:true,arrayBuffer:async()=>Uint8Array.of(Number(url)).buffer};
  }});
  let done,begin;
  const first=new Promise(resolve=>{begin=resolve;});
  const ctx={decodeAudioData:async bytes=>{
    const id=new Uint8Array(bytes)[0];
    started.push(id);
    if(id===1){
      begin();
      await new Promise(resolve=>{done=resolve;});
      throw Object.assign(Error('decoder timeout'),{name:'TimeoutError'});
    }
    return id;
  }};
  const a=store.decode(ctx,'1',{background:true});
  const b=store.decode(ctx,'2',{background:true});
  await first;
  assert.equal(await store.decode(ctx,'3'),3);
  assert.deepEqual(downloads,['1','2','3']);
  assert.deepEqual(started,[1,3]);
  done();
  await assert.rejects(a,/timeout/);
  assert.equal(await b,2);
  assert.deepEqual(started,[1,3,2]);
});

test('an unreadable cached take is reloaded only once, and a full cache does not block audio',async()=>{
  const modes=[];
  const store=S.sampleStore({
    open:async()=>({match:async()=>new Response(new Uint8Array()),put:async()=>{throw Error('quota');}}),
    request:async (url,options)=>{modes.push(options.cache);return new Response(Uint8Array.of(90));}
  });
  assert.equal(await store.decode(decoder,sample),90);
  assert.equal(await store.decode(decoder,sample),90);
  assert.deepEqual(modes,['reload']);
});

test('a failed background download remains retryable with browser storage disabled',async()=>{
  let count=0;
  const store=S.sampleStore({
    open:()=>{throw Error('disabled');},
    request:async()=>++count===1?new Response(null,{status:503}):new Response(Uint8Array.of(45))
  });
  await store.warm(sample);
  assert.equal(await store.decode(decoder,sample),45);
  assert.equal(count,2);
});
test('a slow failed take can be retried during playback without fetching the other seven again',async()=>{
  const calls=[];
  const urls=['E2','A2','D3','G3','B3','E4','A4','D5'].map(name=>'guitar-samples/'+name+'.mp3');
  const store=S.sampleStore({open:async()=>null,request:async(url,{cache})=>{
    calls.push([url,cache]);
    if (url===sample && cache!=='reload') return new Response(null,{status:503});
    return new Response(Uint8Array.of(urls.indexOf(url)+1));
  }});
  urls.forEach(url=>store.warm(url));
  const results=await Promise.all(urls.map(url=>store.decode(decoder,url)));
  assert.deepEqual(results,[1,2,3,4,5,6,7,8]);
  assert.deepEqual(calls,[...urls.map(url=>[url,'default']),[sample,'reload']]);
});

test('a persistent failure stops after one retry and a later play can recover',async()=>{
  let count=0;
  const store=S.sampleStore({open:async()=>null,request:async()=>{
    count++;
    if(count<=2)throw Error('offline');
    return new Response(Uint8Array.of(81));
  }});
  await assert.rejects(store.decode(decoder,sample),/offline/);
  assert.equal(count,2);
  assert.equal(await store.decode(decoder,sample),81);
});
