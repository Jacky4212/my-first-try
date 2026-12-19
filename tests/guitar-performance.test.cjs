'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const zlib=require('node:zlib');
const sound=require('../guitar-sound.js');
const player=require('../guitar-player.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const pack=vm.runInNewContext(read('guitar-start.js')+'\nGuitarStart');
const pump=()=>new Promise(resolve=>setImmediate(resolve));

function engine(env={}){
  const context={GuitarSound:sound,atob,clearTimeout,setTimeout,location:{protocol:'https:'},...env};
  return vm.runInNewContext(read('guitar-performance.js')+'\nGuitarPerformance',context);
}

// Decoding a miniature fixture at a different sample rate also exercises
// WebKit's alternative encoder-delay handling without a browser in CI.
function instrumentFixture(env={}){
  let decodes=0,contexts=0;
  function buffer(channels,length,rate){
    const data=Array.from({length:channels},()=>new Float32Array(length));
    return {numberOfChannels:channels,length,sampleRate:rate,getChannelData:i=>data[i]};
  }
  const starter={};
  for(const [kind,n] of [['guitar',1],['piano',2]]){
    const keys=Object.keys(pack[kind].keys).map((name,i)=>[name,[400+200*i,150]]);
    starter[kind]={rate:2000,keys:Object.fromEntries(keys),mp3:btoa(String.fromCharCode(n))};
  }
  class Decoder{
    constructor(){contexts++;}
    createBuffer(...args){return buffer(...args);}
    async decodeAudioData(bytes){
      decodes++;
      const channels=new Uint8Array(bytes)[0];
      const src=buffer(channels,1100,1000);
      for(let c=0;c<channels;c++){
        // 40 ms cue plus 27 ms encoder delay.
        const out=src.getChannelData(c);
        out[67]=1;
        for(let i=0;i<8;i++)out[227+i*100]=(c+1)*(i+1)/32;
      }
      return src;
    }
  }
  const instance=engine({OfflineAudioContext:Decoder,...env});
  return {starter,start:opts=>instance.instruments({starter,...opts}),stats:()=>({decodes,contexts})};
}

test('the editor and guides preload the same small recordings with complete open bass tails',()=>{
  for(const file of ['guitar.html','guitar-examples/tiantang-1.html','guitar-examples/ferry-lights.html']){
    const html=read(file);
    const tag=html.match(/<script async id="guitarStarter" src="[^"]*guitar-start\.js[^"]*"/);
    assert.ok(tag && tag.index<html.indexOf('guitar-performance.js'));
    assert.equal((html.match(/guitar-start\.js/g)||[]).length,1);
  }
  assert.ok(zlib.gzipSync(read('guitar-start.js')).length<230000);
  for(const key of ['E2','A2','D3'])assert.ok(pack.guitar.keys[key][1]>10*pack.guitar.rate);
  for(const kind of ['guitar','piano']){
    const bank=pack[kind];
    const names=kind==='guitar'?'E2 A2 D3 G3 B3 E4 A4 D5'.split(' '):sound.pianoRoots.map(k=>k[1]);
    assert.deepEqual(Object.keys(bank.keys),names);
    let end=0;
    for(const [offset,size] of Object.values(bank.keys)){
      assert.ok(offset>end && size>3*bank.rate);
      end=offset+size;
    }
    const mp3=Buffer.from(bank.mp3,'base64');
    // FFmpeg may prepend an ID3 header with a syncsafe length.
    const start=mp3.toString('ascii',0,3)==='ID3'?
      10+mp3.subarray(6,10).reduce((n,b)=>n*128+b,0):0;
    assert.equal(mp3[start],0xff);
    assert.equal(mp3[start+1]&0xe0,0xe0);
  }
});

test('a slow cache and an unavailable network do not delay warm-up, pause or seek',async()=>{
  const f=instrumentFixture();
  const waiting=new Promise(()=>{});
  const loader=f.start({store:{cached:()=>waiting,decode:()=>assert.fail('unexpected download')}});
  loader.warm(true);
  const [g,p]=await Promise.all([loader.load('guitar'),loader.load('piano')]);
  assert.equal(g,await loader.load('guitar'));
  assert.equal(p,await loader.load('piano'));
  assert.deepEqual(f.stats(),{decodes:2,contexts:1});
  for(let i=0;i<8;i++){
    assert.equal(g[i].buffer.length,75);
    assert.equal(g[i].buffer.getChannelData(0)[0],(i+1)/32);
    assert.equal(p[i].getChannelData(1)[0],(i+1)/16);
  }
});

test('lazy full recordings are bounded, deduplicated, and cannot cut a playing note',async()=>{
  const tasks=[];
  const store={decode:(_,url,options)=>new Promise((resolve,reject)=>tasks.push({url,resolve,reject,options}))};
  const loader=instrumentFixture().start({base:'../',store});
  const g=await loader.load('guitar'),p=await loader.load('piano');
  assert.equal(tasks.length,0);
  const sounding=g[0].buffer,first=p[0];
  for(const i of [0,0,1,2])g.prepare(i);
  p.prepare(0);
  assert.equal(tasks.length,3);
  assert.equal(tasks[0].url,'../guitar-samples/E2.mp3');
  assert.ok(tasks.every(item=>item.options.background));
  const full={id:42};
  tasks[0].resolve(full);
  await pump();
  assert.equal(g[0].buffer,full);
  assert.equal(sounding.getChannelData(0)[0],1/32);
  assert.equal(tasks.length,4);
  assert.equal(tasks[3].url,'../piano-samples/Ds3.mp3');
  tasks[3].reject(Error('offline'));
  tasks[1].resolve(full);
  tasks[2].resolve(full);
  await pump();
  g.prepare(0);
  p.prepare(0);
  assert.equal(p[0],first);
  assert.equal(tasks.length,4);
});

test('a stalled starter is rescued by the originals, and a pending MP3 cannot block a late starter',async()=>{
  const timers=[];
  const env={setTimeout:fn=>timers.push(fn),clearTimeout:()=>{}};
  const f=instrumentFixture(env);
  const stalled=new Promise(()=>{});
  const originals={decode:async(_,url)=>url};
  const pending=f.start({starter:stalled,store:originals}).load('guitar');
  timers.shift()();
  assert.equal((await pending)[1].buffer,'guitar-samples/A2.mp3');

  let resume;
  const late=new Promise(resolve=>{resume=resolve;});
  const partial=f.start({starter:late,store:{decode:(_,url)=>url.includes('D5')?stalled:Promise.resolve(url)}});
  const ready=partial.load('guitar');
  timers.shift()();
  await pump();
  resume(f.starter);
  assert.equal((await ready)[0].buffer.length,75);
});

test('data-saver mode can restore cached recordings without requesting an uncached file',async()=>{
  const calls=[];
  const f=instrumentFixture({navigator:{connection:{saveData:true}}});
  const store={
    cached:async paths=>[paths[1]],
    decode:async(_,url,options)=>{calls.push([url,options.cacheOnly]);return {id:1};}
  };
  const bank=await f.start({store}).load('guitar');
  bank.prepare(0);
  await pump();
  assert.deepEqual(calls,[['guitar-samples/A2.mp3',true]]);
  assert.equal(bank[1].buffer.id,1);
  const cache=sound.sampleStore({open:async()=>null,request:()=>assert.fail('network')});
  await assert.rejects(cache.decode({},'missing.mp3',{cacheOnly:true}),/缓存/);
});

test('local HTML uses the installed recordings and a missing pack can still use the original files',async()=>{
  const files=Object.fromEntries(Object.keys(pack.guitar.keys).map(k=>[k,'AQ==']));
  const loader=instrumentFixture({window:{guitarOfflineSamples:files}}).start({local:true,
    store:{decode:()=>assert.fail('file URLs must not use fetch')}});
  const installed=await loader.load('guitar');
  assert.equal(installed[1].buffer.length,1100);
  const legacy=instrumentFixture().start({starter:null,store:{decode:async(_,url)=>url}});
  assert.equal((await legacy.load('piano'))[3],'piano-samples/C4.mp3');
});

test('one-bar previews ring out, loops close promptly and pinch counts follow the written attack',()=>{
  const notes=[1,2,5].map(string=>Object.freeze({beat:0,pitch:64-string,string,duration:1}));
  notes.push(Object.freeze({beat:.5,pitch:62,string:2,duration:.5}));
  const line=[{pitch:60,beat:0,duration:1}];
  function render(options){
    const g=[],p=[];
    const s={...sound,
      playString(ctx,graph,samples,n,at,skip,beat,timing,picks){g.push({beat,timing,picks});},
      playPiano(ctx,bus,bank,n){p.push(n);return n.hold+n.fade;}
    };
    const v=engine({GuitarSound:s}).voices({},{
      clock:()=>0,spb:1,piano:[],scoreEnd:1,right:1,...options
    });
    v.guitar([{notes}]);
    v.melody([],line,{});
    for(const event of v.queue)event.startVoice(event.beat,0);
    return {g,p};
  }
  const preview=render({barPreview:true}),loop=render({range:{start:0,end:1}});
  assert.deepEqual(preview.g.map(n=>n.picks).sort(),[1,3,3,3]);
  assert.equal(preview.g.filter(n=>n.timing.fade>.25).length,3);
  assert.ok(preview.p[0].fade>1);
  for (const {beat,timing} of loop.g) assert.ok(beat+timing.hold+timing.fade<=1.08);
  assert.ok(loop.p[0].hold+loop.p[0].fade<=1.08);
});

function stringTimes(bars,opts={},start=0){
  const heard=[];
  const s={...sound,playString(ctx,graph,bank,note,at,skip,beat,timing){
    heard.push({note,at,beat,...timing});
  }};
  const v=engine({GuitarSound:s}).voices({},{clock:()=>0,spb:1,scoreEnd:8,...opts});
  v.guitar(bars,start);
  for(const e of v.queue)e.startVoice();
  return heard.sort((a,b)=>a.at-b.at);
}

test('a free bass crosses other strings and blank beats until a pick, rest, changed grip or palm mute',()=>{
  const bass=Object.freeze({beat:0,string:4,fret:0,pitch:50,duration:1});
  const chord=Object.freeze({beat:1,string:3,fret:0,pitch:55,duration:3,grip:[-1,-1,0,0,0,3]});
  const notes=[bass,chord,{...bass,beat:3.5}];
  const [first]=stringTimes([{notes}]);
  assert.ok(first.hold>3.48 && first.hold+first.fade<3.59);
  for(const bar of [
    {notes,rests:[2]},
    {notes:[...notes,{...chord,beat:2,grip:[-1,0,2,0,2,0]}]},
    {notes:[...notes,{...chord,beat:2,muted:true,muteAll:true}]}
  ]){
    const [cut]=stringTimes([bar]);
    assert.equal(cut.hold,2);
    assert.ok(cut.fade>0 && cut.fade<=.1);
  }
  const [common]=stringTimes([{notes:[{...bass,fret:2,pitch:52},{...chord,grip:[-1,0,2,0,2,0]}]}]);
  assert.equal(common.hold,4);
  const [range]=stringTimes([{notes}],{spb:.5,right:2,range:{start:0,end:2}});
  assert.ok(range.hold>.98 && range.hold+range.fade<=1.08);
});

test('workbench looks across a bar line for a rest without playing the next bar twice',()=>{
  const bass={beat:0,string:4,fret:0,pitch:50,duration:4};
  const loop={bar:i=>{assert.equal(i,5);return {notes:[{...bass,beat:2}],rests:[1]};}};
  const played=stringTimes([{notes:[bass]}],{scoreEnd:0,loop,spb:.5},4);
  assert.equal(played.length,1);
  assert.equal(played[0].beat,16);
  assert.equal(played[0].hold,2.5);
  assert.ok(played[0].fade<=.1);
});

test('piano and guitar share an audio clock through the intro, seeks and slow practice',()=>{
  const ctx=vm.createContext({});
  for(const name of ['examples','parts','rhythms','tab','arranger','examples/notation']){
    vm.runInContext(read('guitar-'+name+'.js'),ctx);
  }
  const score=vm.runInContext('GuitarGuide.arrange(GuitarExamples[0])',ctx);
  for(const [bpm,offset] of [[70,0],[56,17],[70,66.5]]){
    const g=[],p=[];
    const s={...sound,
      playString(ctx,graph,samples,note,at,skip){g.push({note,at,skip});return {end:at+1};},
      playPiano(ctx,bus,bank,note,at,skip){p.push({note,at,skip});return at+note.hold+note.fade;}
    };
    const spb=60/bpm,now=125.1,clock=()=>now-offset*spb;
    const parts=engine({GuitarSound:s}).voices({},{
      clock,spb,piano:[],scoreEnd:score.beats,left:offset
    });
    const audio=score.audio(bpm);
    parts.guitar(audio);
    parts.melody(audio,sound.voicedPhrases(score.lead),{});
    const run=player.scheduler(parts.queue.sort((a,b)=>a.beat-b.beat),offset);
    run(offset-.1,84,(v,at,skip)=>v.startVoice(at,skip));
    const line=score.lead.filter(n=>n.beat+n.duration>offset);
    if(!offset){
      assert.equal(g.length,305);
      assert.equal(p.length,144);
    }else assert.ok(g.length>0 && p.length>0);
    assert.equal(p.length,line.length);
    for(const [i,n] of line.entries()){
      const event=p[i];
      const pitch=sound.pianoRoots[event.note.index][0]+12*Math.log2(event.note.rate);
      assert.ok(Math.abs(pitch-n.pitch)<1e-6);
      assert.ok(Math.abs(event.at-event.skip-(clock()+n.beat*spb))<1e-7);
    }
    assert.ok(Math.abs(g[0].at-now)<1e-6);
    assert.ok(parts.ringingUntil>p.at(-1).at);
  }
});
