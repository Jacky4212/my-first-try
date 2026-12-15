'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const load=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const names=['guitar-parts','guitar-rhythms','guitar-tab','guitar-keys','guitar-arranger',
  'guitar-transcriber/score','guitar-transcriber/lead','guitar-transcriber/browser','guitar-transcriber/easy'];
const source=names.map(n=>load(n+'.js')).join('\n');
const {T,X,A,P,R,Q,L,K,E}=vm.runInNewContext(source+
  '\n({T:GuitarTab,X:GuitarTranscription,A:GuitarArranger,P:GuitarParts,R:GuitarRhythms,Q:GuitarQuickTab,L:GuitarLead,K:GuitarKeys,E:GuitarEasy})');
const known=vm.runInNewContext(load('guitar.html').match(/var CHORD_DEFS = \{[^]*?\n\};/)[0]+'\nCHORD_DEFS');
const chord=name=>P.chord(name,known);
const copy=x=>JSON.parse(JSON.stringify(x));
const note=(pitch,beat=0,stroke=null)=>({pitch,beat,duration:.75,velocity:86,stroke});
const song={
  title:'小样',key:'Bb',tempo:82,meter:4,melody:[note(56,1.5),note(57,4.25)],
  bars:[
    {changes:[{beat:0,name:'Bb'},{beat:2,name:'F'}],notes:[
      ...[46,50,53,58].map(p=>note(p,0,'down')),note(59,2.25),note(62,3.75)]},
    {notes:[]},
    {chord:'Bb',notes:[note(55,1/3),note(62,2/3)]}
  ]
};
test('typed transcription keeps original pitches, last beat, triplets, direction and real rests',()=>{
  const data=X.normalize(song);
  const before=JSON.stringify(data);
  const draft=X.arrange(data,'notes',3,chord);
  assert.equal(draft.omitted,0);
  const track=A.timeline(A.parse(draft.content),R.byId(draft.pattern));
  assert.equal(track.beats,12);
  assert.equal(track.items[0].tab.steps[0].symbol,'↓');
  const notes=track.items.flatMap(item=>A.notesFor(item,chord(item.chord).strings,3,82,chord));
  assert.deepEqual(Array.from(notes,n=>n.pitch).sort(),[46,50,53,58,59,62,55,62].sort());
  assert.deepEqual(Array.from(notes.slice(-4),n=>n.beat),[2.25,3.75,1/3,2/3]);
  assert.ok(track.items[1].tab.steps.every(n=>n.symbol==='·'));
  assert.equal(JSON.stringify(data),before);
  assert.equal(draft.lead.notes.length,2);
});
test('chord mode represents changes in beats, not one measure per chord',()=>{
  const data=X.normalize(song);
  assert.equal(data.suggested_capo,3);
  assert.equal(X.shift('Bb/D',-3),'G/B');
  const chart=X.arrange(data,'chords',3,chord);
  assert.equal(chart.content,'[G:2][D:2]\n[N.C.]\n[G]');
  const track=A.timeline(A.parse(chart.content),R.byId(24));
  assert.equal(track.beats,12);
  assert.equal(track.items[1].beat,2);
  assert.equal(track.items[2].beat,4);
  assert.equal(track.items[3].beat,8);
  assert.deepEqual(copy(X.leadFor(chart.lead,4,1,2)),[{beat:.5,pitch:57,duration:.5}]);
});
test('a two-string collision cannot shift a pitch, and a high capo must report omissions',()=>{
  const cluster=[40,41,47,52,56,60,64].map(p=>note(p));
  const played=X.assign(cluster,0);
  assert.equal(played.length,6);
  assert.equal(new Set(played.map(n=>n.string)).size,6);
  for(const n of played)assert.equal(P.tuning[6-n.string]+n.fret,n.pitch);
  assert.ok(X.arrange(X.normalize(song),'notes',12,chord).omitted>0);
  assert.equal(X.assign([note(88)],12)[0].fret,12);
});
test('3/4 audio keeps its meter and drums do not invent chords under a single note',()=>{
  const data=X.normalize({bars:[{notes:[note(64,2.75)]}],meter:3});
  assert.equal(data.chord_count,0);
  assert.throws(()=>X.arrange(data,'chords',0,chord));
  const s=X.arrange(data,'notes',0,chord);
  assert.equal(R.byId(s.pattern).meter,3);
  assert.match(s.content,/3\/4.*33:品1.0/);
  assert.throws(()=>X.normalize({bars:[{notes:[note(64,4.5)]}]}));
  assert.throws(()=>X.normalize({bars:[{notes:[{pitch:55,beat:1}]}]}));
  assert.throws(()=>X.normalize({bars:[]}));
});
test('a JSON import cannot inject lyrics or a remote URL through a chord',()=>{
  const data=X.normalize({bars:[{chord:'C][G',notes:[note(52)]}],sections:[{bar:0,label:'}{'}],midi_url:'https://invalid.example/midi'});
  assert.equal(data.midi_url,null);
  assert.equal(data.sections.length,0);
  assert.equal(data.bars[0].chord,'N.C.');
});
test('lead clipping, capo changes, undo-safe transposition and measure moves',()=>{
  const lead=L.read({capo:3,notes:song.melody});
  const bars=[{beat:0,duration:4},{beat:4,duration:4}];
  assert.deepEqual(copy(X.leadFor(lead,2,2,4)),[{beat:0,pitch:55,duration:.25}]);
  assert.deepEqual(Array.from(L.reorder(lead,bars,1).notes,n=>n.beat),[.25,5.5]);
  assert.deepEqual(Array.from(L.reorder(lead,bars.slice(0,1),'copy').notes,n=>n.beat),[1.5,5.5,8.25]);
  assert.deepEqual(Array.from(L.reorder(lead,bars.slice(0,1),'remove').notes,n=>n.beat),[.25]);
  assert.equal(L.transpose(lead,1).notes[0].pitch,57);
  assert.equal(lead.notes[0].pitch,56);
});
test('browser analyser detects sustained common tones at the next chord attack',()=>{
  const sr=11025,shapes=[[48,52,55,60],[53,57,60],[55,59,62],[52,55,59]];
  const y=new Float32Array(8*sr);
  for(const [index,shape] of shapes.entries()){
    for(let i=0;i<2*sr-1250;i++)for(const n of shape){
      const t=i/sr;
      y[index*2*sr+i]+=Math.sin(2*Math.PI*t*440*2**((n-69)/12))*.18*Math.exp(-t*1.2)*Math.min(1,i/100);
    }
  }
  const scored=Q.score(Q.analyse(y,{meter:4,bpm:120,mode:'guitar'},()=>{}));
  assert.deepEqual(Array.from(scored.bars,b=>b.chord),['C','F','G','Em']);
  assert.deepEqual(copy(scored.bars.map(b=>b.notes.map(n=>n.pitch))),shapes);
  assert.throws(()=>Q.analyse(new Float32Array(sr),{meter:4,bpm:0},()=>{}));
});

test('a capo raises concert pitches without changing the frets, chart, or imported master',()=>{
  const data=X.normalize(song), before=JSON.stringify(data);
  const raised=X.preview(data,2,4.5);
  assert.equal(raised.fromBeat,4.5);
  assert.deepEqual(copy(raised.melody.map(n=>n.pitch)),[58,59]);
  assert.deepEqual(copy(raised.bars[0].notes.map(n=>n.pitch)),[48,52,55,60,61,64]);
  for(const mode of ['notes','chords']){
    const base=X.forEditor(data,mode,0,chord);
    const moved=X.forEditor(data,mode,2,chord);
    assert.equal(moved.content,base.content);
    assert.equal(moved.shapeKey,'Bb');
    assert.equal(moved.capo,'2');
    assert.equal(K.heard(K.read(moved)),'C');
    assert.deepEqual(copy(X.leadFor(moved.lead,2)),copy(raised.melody));
    assert.ok(!('lead' in X.forEditor(data,mode,2,chord,false)));
  }
  const recommended=X.forEditor(data,'chords',null,chord,false);
  assert.equal(recommended.capo,'3');
  assert.equal(recommended.shapeKey,'G');
  assert.equal(recommended.content,'[G:2][D:2]\n[N.C.]\n[G]');
  assert.ok(!('lead' in recommended));
  assert.equal(JSON.stringify(data),before);
});

test('saved fingering is independent of original key and subsequent capo edits',()=>{
  const t=K.read({key:'Bb',capo:'3'});
  assert.deepEqual(copy(t),{shapeKey:'G',capo:3});
  assert.equal(K.heard(t),'Bb');
  assert.equal(K.heard(K.read({key:'Bb',capo:'4',shapeKey:'G'})),'B');
  assert.equal(K.heard(K.read({key:'C',capo:'12'})),'C');
  assert.equal(K.read({key:'Bb',capo:'3',shapeKey:''}).shapeKey,'');
  assert.equal(K.read({key:'foo',capo:'80'}).capo,0);
  assert.throws(()=>K.plan(K.read(),'shape','C'),/当前指法/);
  assert.throws(()=>K.plan(K.read(),'key','C'),/半音/);
  assert.equal(K.plan(K.read(),'key',-1).delta,-1);
  assert.deepEqual(copy(K.plan(t,'key','C')),{shapeKey:'A',capo:3,delta:2});
  assert.deepEqual(copy(K.plan(t,'shape','A')),{shapeKey:'A',capo:1,delta:2});
  assert.deepEqual(copy(K.plan(t,'shape','C',false)),{shapeKey:'C',capo:3,delta:5});
  assert.equal(K.plan({shapeKey:'D',capo:12},'shape','D').capo,12);
});

test('all twelve targets revoice every sounding measure, slash bass and half-bar chord in place',()=>{
  const source='{sov: A}\n[G:2]甲[B7:2]乙\n[D/F#][G/B]\n{soc: B}\n[Em7][Am7:2][Dsus4:2][N.C.]';
  const track=content=>A.timeline(A.parse(content),R.byId(24));
  const original=track(source), bars=T.tracks(original.items,chord);
  const t=K.read({key:'Bb',capo:'3'}), lead=L.read({capo:3,notes:song.melody});
  for(const key of K.choices)for(const mode of ['key','shape']){
    const next=K.plan(t,mode,key);
    const converted=K.convert(source,next,chord);
    const updated=track(converted.text), measures=T.tracks(updated.items,chord);
    const change=next.delta+next.capo-t.capo;
    const line=X.leadFor(L.transpose(lead,next.delta),next.capo);
    assert.deepEqual(copy(line.map(n=>n.pitch)),song.melody.map(n=>n.pitch+change));
    assert.equal(K.heard(next),mode==='key'?key:'Bb');
    if(mode==='shape')assert.equal(change,0);
    else assert.equal(next.capo,3);
    assert.equal(updated.beats,original.beats);
    assert.deepEqual(copy(updated.items.map(i=>[i.beat,i.duration,i.text])),copy(original.items.map(i=>[i.beat,i.duration,i.text])));
    assert.equal(measures.length,bars.length);
    for(const [i,m] of measures.entries()){
      const old=bars[i];
      assert.deepEqual(copy(m.cells.map(c=>[c.tick,c.change,c.action.symbol])),copy(old.cells.map(c=>[c.tick,c.change,c.action.symbol])));
      if(i===measures.length-1){
        assert.equal(m.cells[0].name,'N.C.');
        assert.ok(m.cells.every(c=>!c.strings.length));
        continue;
      }
      if(next.delta)assert.notDeepEqual(m.cells[0].shape,old.cells[0].shape);
      for(const [j,c]of m.cells.entries()){
        const prior=old.cells[j];
        const root=name=>K.index(name.match(/^[A-G][#b]?/)[0]);
        assert.equal(root(c.name),(root(prior.name)+next.delta+12)%12);
        assert.ok(!prior.strings.length || c.strings.length);
        if(c.name.includes('/')){
          const lowest=Math.min(...c.shape.flatMap((f,i)=>f>=0?[P.tuning[i]+f]:[]));
          assert.equal(lowest%12,K.index(c.name.split('/')[1]));
        }
      }
    }
  }
});

test('retuning keeps comments, rests, individual frets, sweeps and internal changes aligned',()=>{
  const src='{comment: [G] 备注}\n{rhythm: 不改}\n[ G:2 ]文字[D/F#:2]\n'+
    '[G|4/4;0:品6.3,6:·,12:拨52.2=1,18:↑12,24:G/B>↓531.1=3/5=2,30:·,36:×,42:·]尾\n'+
    '[@G3:0.5][@R:0.5][@B3][N.C.|4/4;0:品1.0,12:·,24:·,36:·]';
  const next=K.plan(K.read({shapeKey:'G',capo:3}),'key','C');
  const moved=K.convert(src,next,chord).text;
  assert.equal(moved,'{comment: [G] 备注}\n{rhythm: 不改}\n[ A:2 ]文字[E/G#:2]\n'+
    '[A|4/4;0:品6.5,6:·,12:拨52.2=3,18:↑12,24:A/C#>↓531.1=5/5=4,30:·,36:×,42:·]尾\n'+
    '[@A3:0.5][@R:0.5][@C#4][N.C.|4/4;0:品1.2,12:·,24:·,36:·]');
  assert.equal(K.convert(moved,{delta:-2,shapeKey:'G'},chord).text,src);
  const refit=K.convert('[G|4/4;0:拨6,12:拨62.2=2,24:·,36:·]',next,chord);
  assert.equal(refit.text,'[A|4/4;0:拨5,12:拨52.2=4,24:·,36:·]');
  assert.equal(refit.moved,2);
  assert.equal(K.symbol('B♭maj7/D',-2,'Ab'),'Abmaj7/C');
  assert.equal(K.symbol('Em7b5/G',-2,'F'),'Dm7b5/F');
  assert.throws(()=>K.convert('[C][@E2]',{delta:-1},chord),/音/);
  assert.throws(()=>K.convert('[G][N.C.|4/4;0:品6.0]',{delta:-1},chord),/品位/);
  assert.throws(()=>K.convert('[C][Unknown]',next,chord),/无法转换/);
  assert.throws(()=>K.convert('[C:2:4]',next,chord),/拍数/);
  assert.throws(()=>K.plan({shapeKey:'G',capo:3},'key',12),/八度/);
  assert.throws(()=>X.arrange(X.normalize({bars:[{notes:[],chord:'G/B'}]}),'chords',0,()=>null),/G\/B/);
});
test('inversions keep the requested bass and the other tones even when the default shape fails',()=>{
  for(const original of ['D7/F#','Dm7/F','Cadd9/E','Cmaj7/E','Am7/G','D/F#','G/B']){
    for(let delta=0;delta<12;delta++){
      const name=K.symbol(original,delta,'G');
      const tones=shape=>shape.flatMap((f,i)=>f>=0?[P.tuning[i]+f]:[]);
      const actual=chord(name);
      assert.ok(actual,name);
      const pitches=tones(actual.strings);
      assert.equal(Math.min(...pitches)%12,K.index(name.split('/')[1]),name);
      const required=tones(chord(name.split('/')[0]).strings);
      assert.ok(required.every(n=>pitches.some(p=>p%12===n%12)),name);
      const pressed=actual.strings.filter(f=>f>0);
      assert.ok(Math.max(...pressed)-Math.min(...pressed)<=4,name);
    }
  }
  assert.deepEqual(copy(chord('E/G#').strings),[4,2,2,1,0,0]);
});

// A different key, meter and pickup can share the same sequence of scale
// degrees. No chord labels or key hint are passed to the reducer.
function progression({key=2,meter=4,pickup=0,scale=1,tempo=84,locked=false}={}){
  const rows=[],expected=[];
  const degrees=[0,9,5,7,4,9,2,7,0,5,7,0];
  if(pickup)degrees.unshift(7);
  for(const [i,degree] of degrees.entries()){
    const root=(degree+key)%12,minor=[2,4,9].includes(degree);
    expected.push(K.choices[root]+(minor?'m':''));
    const len=i===0 && pickup?pickup:meter;
    for(let j=0;j<len*2*scale;j++){
      const row=Array(25).fill(0);
      row[0]=i<degrees.length-6?80:214;
      for(const offset of [0,minor?3:4,7])row[1+(root+offset)%12]=85;
      row[13+root]=255;
      rows.push(row);
    }
  }
  const bars=Array.from({length:Math.ceil(rows.length/(meter*2))},()=>({notes:[note(57)]}));
  const data=X.normalize({bars,pulse:{locked,rows},tempo,meter,melody:[note(80)]});
  return {data,expected};
}

test('easy backing restores the pickup and slower pulse without changing the lead or raw notes',()=>{
  for(const meter of [3,4])for(const key of [0,3,6,9,11]){
    const pickup=meter===3?.5:1.5;
    const {data,expected}=progression({key,meter,pickup,scale:2,tempo:148});
    const before=JSON.stringify(data);
    const p=E.plan(E.analyse(data),{},chord);
    assert.equal(p.tempo,74);
    assert.equal(p.pickup,pickup);
    assert.equal(p.key,K.choices[key]);
    assert.deepEqual(Array.from(p.bars,b=>b.name),expected);
    assert.equal(new Set(p.bars.map(b=>b.pattern)).size,2);
    const seed=E.draft(data,p);
    assert.equal(K.index(K.heard(K.read(seed))),key);
    assert.ok(!seed.lead);
    const preview=E.preview(seed,chord);
    assert.equal(preview.totalBeats,pickup+meter*12);
    assert.ok(!preview.melody);
    assert.ok(preview.bars[0].notes.length>12);
    const track=A.timeline(A.parse(seed.content),R.byId(seed.pattern));
    assert.deepEqual(Array.from(track.items,b=>b.beat),Array.from(p.bars,b=>b.beat));
    for(const [i,item] of track.items.entries()){
      assert.equal(X.shift(item.chord,p.capo),X.shift(expected[i],0));
      assert.equal(item.pattern.meter,meter);
    }
    const seek=p.bars[7].beat;
    assert.deepEqual(copy(E.preview(seed,chord,seek).bars[0].notes),
      copy(preview.bars[0].notes.filter(n=>n.beat>=seek)));
    assert.equal(JSON.stringify(data),before);
  }
});

test('a real fast song and a locked BPM stay fast, with optional overrides only in the easy chart',()=>{
  const quick=progression({tempo:144}).data;
  assert.equal(E.plan(E.analyse(quick),{},chord).tempo,144);
  const {data}=progression({scale:2,tempo:132,locked:true});
  const ev=E.analyse(data);
  assert.equal(E.plan(ev,{},chord).tempo,132);
  const manual=E.plan(ev,{feel:'half',pickup:'0',style:'strum'},chord);
  assert.equal(manual.tempo,66);
  assert.equal(manual.pickup,0);
  assert.ok(E.preview(E.draft(data,manual),chord).bars[0].notes.every(n=>n.strum));
  const pick=E.plan(ev,{feel:'regular',pickup:'0',style:'pick'},chord);
  assert.ok(E.preview(E.draft(data,pick),chord).bars[0].notes.every(n=>!n.strum));
  assert.equal(data.tempo,132);
  assert.equal(E.plan(ev,{pickup:4},chord),null);
});

test('short 2½ and 3½ beat bars stay a single bar, and silence stays silent',()=>{
  for(const pickup of [2.5,3.5]){
    const {data}=progression({pickup});
    for(const row of data.pulse.rows.slice(pickup*2+8,pickup*2+16))row.fill(0);
    const plan=E.plan(E.analyse(data),{pickup},chord);
    const seed=E.draft(data,plan);
    const track=A.timeline(A.parse(seed.content),R.byId(seed.pattern));
    const bars=T.tracks(track.items,chord);
    assert.equal(bars.length,13);
    assert.equal(bars[0].duration,pickup);
    assert.equal(plan.bars[2].name,'N.C.');
    const preview=E.preview(seed,chord);
    assert.equal(preview.totalBeats,pickup+48);
    assert.ok(!preview.bars[0].notes.some(n=>n.beat>=pickup+4 && n.beat<pickup+8));
  }
});

test('portable easy settings and bounded pitch profiles round trip, older and malformed charts still open',()=>{
  const {data}=progression();
  const simple={active:true,feel:'half',pickup:'1.5',style:'pick'};
  const saved=X.normalize(copy({...data,simple,separated:true}));
  assert.deepEqual(copy(saved.simple),simple);
  assert.deepEqual(copy(saved.pulse),copy(data.pulse));
  assert.equal(saved.separated,true);
  assert.equal(E.analyse(X.normalize(song)),null);
  assert.equal(E.analyse({...saved,demo:true}),null);
  for(const rows of [[],[null],[[1,2]],[Array(25).fill(256)],[Array(25).fill(.1)],Array(60).fill(Array(25).fill(2))]){
    const result=X.normalize({...song,pulse:{rows},simple:{...simple,pickup:'1][G'}});
    assert.equal(result.pulse,null);
    assert.equal(result.simple,undefined);
    assert.equal(result.bars.length,3);
  }
  const silent=X.normalize({...song,pulse:{rows:[Array(25).fill(0)]}});
  assert.equal(E.plan(E.analyse(silent),{},chord),null);
});

test('source comparison uses the measured clock through pickups and tempo changes',()=>{
  const {data}=progression({tempo:136,scale:2,pickup:1.5});
  data.pulse.ms=data.pulse.rows.map((_,i)=>Math.round(i*220+i*i*.09));
  const fresh=X.normalize(copy(data));
  const map=E.analyse(fresh),automatic=E.plan(map,{},chord);
  assert.equal(automatic.bars[0].time,0);
  assert.equal(automatic.bars[1].time,data.pulse.ms[6]/1000);
  assert.equal(automatic.bars[3].time,data.pulse.ms[38]/1000);
  const shifted=E.plan(map,{feel:'regular',pickup:'2'},chord);
  assert.equal(shifted.bars[3].time,data.pulse.ms[20]/1000);
  data.pulse.ms[1]=-1;
  const fallback=E.plan(E.analyse(X.normalize(data)),{},chord);
  assert.equal(fallback.bars[3].time,38*30/136);
});

test('a fading last chord does not get played again, an audible repeat does',()=>{
  const {data}=progression();
  const row=data.pulse.rows.at(-1);
  const tail=[180,131,90,45,25,9].map(level=>[level,...row.slice(1)]);
  data.pulse.rows.push(...tail);
  assert.equal(E.plan(E.analyse(data),{pickup:0},chord).bars.length,12);
  tail[2][0]=240;
  assert.equal(E.plan(E.analyse(data),{pickup:0},chord).bars.length,13);
});

test('even eighths in a three-beat recording keep the beat and the correct high voicing',()=>{
  const sr=11025,tempo=81,step=sr*30/tempo;
  const shapes=[[55,62,67,71],[52,59,64,67],[48,55,60,64],[50,57,62,66]];
  const audio=new Float32Array(Math.ceil(shapes.length*6*step));
  for(const [bar,tones] of shapes.entries())for(let k=0;k<6;k++){
    const start=Math.round((bar*6+k)*step);
    for(let i=0;i<step*.94;i++){
      const t=i/sr;
      for(const midi of tones){
        const wave=Math.sin(2*Math.PI*t*440*2**((midi-69)/12));
        audio[start+i]+=wave*.12*Math.exp(-t*2.8)*Math.min(1,i/60,(step*.94-i)/100);
      }
    }
  }
  const input=X.normalize(Q.score(Q.analyse(audio,{meter:3,bpm:0,mode:'guitar'},()=>{})));
  const p=E.plan(E.analyse(input),{},chord);
  assert.equal(p.tempo,tempo);
  assert.equal(input.mode,'guitar');
  assert.equal(input.separated,false);
  assert.equal(input.pulse.ms.length,input.pulse.rows.length);
  assert.deepEqual(Array.from(p.bars,b=>b.name),['G','Em','C','D']);
});
