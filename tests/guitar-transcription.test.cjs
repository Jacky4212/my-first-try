'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const load=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const names=['guitar-parts','guitar-rhythms','guitar-tab','guitar-arranger',
  'guitar-transcriber/score','guitar-transcriber/lead','guitar-transcriber/browser'];
const source=names.map(n=>load(n+'.js')).join('\n');
const {T,X,A,P,R,Q,L}=vm.runInNewContext(source+
  '\n({T:GuitarTab,X:GuitarTranscription,A:GuitarArranger,P:GuitarParts,R:GuitarRhythms,Q:GuitarQuickTab,L:GuitarLead})');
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
