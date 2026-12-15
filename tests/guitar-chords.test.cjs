'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const load=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const names=['guitar-lyrics','guitar-parts','guitar-rhythms','guitar-tab','guitar-keys','guitar-arranger',
  'guitar-transcriber/score','guitar-transcriber/lead','guitar-transcriber/browser','guitar-transcriber/easy','angel-score','guitar-charts','guitar-player','guitar-pdf','guitar-sheet'];
const source=names.map(n=>load(n+'.js')).join('\n');
const {T,X,A,P,R,Q,L,K,E,H,B,S,angelChords,angelIntro}=vm.runInNewContext(source+
  '\n({T:GuitarTab,X:GuitarTranscription,A:GuitarArranger,P:GuitarParts,R:GuitarRhythms,Q:GuitarQuickTab,L:GuitarLead,K:GuitarKeys,E:GuitarEasy,H:GuitarCharts,B:GuitarPlayer,S:GuitarSheet,angelChords,angelIntro})');
const known=vm.runInNewContext(load('guitar.html').match(/var CHORD_DEFS = \{[^]*?\n\};/)[0]+'\nCHORD_DEFS');
const chord=name=>P.chord(name,known);
const copy=x=>JSON.parse(JSON.stringify(x));

function read(content,id=0){
  const track=A.timeline(A.parse(content),R.byId(id));
  return {...track,bars:T.tracks(track.items,chord)};
}
const attacks=bar=>A.barNotes(bar,0,90,chord);
const markers=bar=>copy(bar.cells.filter(c=>c.change).map(c=>[c.tick,c.name]));
const paste=(text,id=0,mode='auto')=>A.progression(text,R.byId(id),chord,mode);
const switchAt=(text,tick,name,scope='slot',play=true,id=0)=>{
  const bar=read(text,id).bars[0];
  const cells=T.changeWindow(bar,tick,name,scope,chord,play);
  return T.replace(text,A.harmonyPatches(bar,cells));
};

test('twelve ticks represent every supported duration in the editor, note tokens and transpose',()=>{
  for(let n=1;n<=48;n++){
    const text=P.durationText(n/12);
    assert.equal(P.durationOf(text),n/12,text);
    assert.equal(P.eventToken('@E4:'+text).duration,n/12);
    const raw='[C:'+text+']词';
    const shifted=K.convert(raw,{shapeKey:'D',delta:2},chord);
    assert.equal(shifted.text,'[D:'+text+']词');
    assert.equal(read(shifted.text).beats,n/12);
    assert.ok(T.decode('C:'+text+'|4/4;0:低'));
  }
  for(const bad of ['0','4.25','-1','2/0','0.33','1/5','5','1e0','1:2','NaN','Infinity','']){
    assert.equal(P.durationOf(bad),null);
    assert.equal(P.eventToken('@E4:'+bad),null);
  }
  const song=read('[C:1/3][G:1/3][Am:1/3]'.repeat(300),13);
  assert.equal(song.beats,300);
  assert.equal(song.bars.length,150);
  assert.equal(B.draftBars(song.items).length,150);
  for(const b of song.bars)assert.deepEqual(copy(b.cells.map(c=>c.tick)),[0,4,8,12,16,20]);
});

test('explicit bars, unequal durations, inversions, and the workbench share one clock',()=>{
  const text='｜ C：0.5 G:1/2 Am ｜ F G/B |';
  const pasted=paste(text);
  assert.equal(pasted.content,'[C:0.5][G:0.5][Am:3][F:2][G/B:2]');
  const track=read(pasted.content,24);
  assert.equal(track.beats,8);
  const demo=A.chordBars(text,R.byId(24),chord,2,75);
  assert.deepEqual(copy(demo[0].changes),[{name:'C',beat:0},{name:'G',beat:.5},{name:'Am',beat:1}]);
  assert.deepEqual(copy(demo[1].changes),[{name:'F',beat:0},{name:'G/B',beat:2}]);
  for(const [i,b] of track.bars.entries()){
    assert.deepEqual(copy(A.barNotes(b,2,75,chord)),copy(demo[i].notes));
  }
  assert.equal(A.previewTrack('C G Am F',R.byId(0),chord).beats,16);
  assert.equal(paste('C G Am F Dm | C').content,'[C:1][G:1][Am:1][F:0.5][Dm:0.5][C:4]');
  assert.equal(A.chordBars('C:.5 G:.5',R.byId(0),chord,0,70)[0].duration,1);
  assert.equal(read('[C]甲[G]乙').beats,8);
  assert.equal(paste('C G Am F',0,'half').content,'[C:0.5][G:0.5][Am:0.5][F:0.5]');
  assert.equal(paste('C G Am F',0,'one').content,'[C:1][G:1][Am:1][F:1]');
  assert.equal(paste('C G Am F',0,'two').content,'[C:2][G:2][Am:2][F:2]');
  assert.throws(()=>paste('C:3.5 G:1 | Dm'),/小节/);
  assert.throws(()=>paste('C:4 G | Dm'),/拍数/);
  assert.throws(()=>paste('C:0.2 G | Dm'),/时值/);
  assert.throws(()=>A.previewTrack('C:0.5 Q',R.byId(0),chord));
});

test('workbench keeps the space of rests, single notes and no-chord passages',()=>{
  const track=read('[C:0.5][@R:0.5][@G3:1][N.C.:0.5][Am:1.5]');
  const text=A.workbenchChords(track.items,chord);
  assert.equal(text,'C:0.5 N.C.:0.5 N.C.:1 N.C.:0.5 Am:1.5');
  const [bar]=A.chordBars(text,R.byId(0),chord,0,90);
  assert.equal(bar.duration,4);
  assert.deepEqual(copy(bar.changes.at(-1)),{beat:2.5,name:'Am'});
  assert.ok(!bar.notes.some(n=>n.beat>=.5 && n.beat<2.5));
  assert.ok(bar.notes.some(n=>n.beat>=2.5));
  assert.equal(A.workbenchChords(read('[@R:0.5][@G3:1]').items,chord),'');
});

test('lyrics suggest unequal spans only for new inserts, free text and written tabs remain intact',()=>{
  const expected='[C:0.5]春[G:0.5]风[Am:3]轻轻吹过田野';
  assert.equal(paste('[C]春[G]风[Am]轻轻吹过田野').content,expected);
  assert.equal(paste('C G Am\n春风轻轻吹过田野').content,expected);
  assert.equal(paste('| C G Am |\n春风轻轻吹过田野').content,expected);
  assert.equal(paste('春风吹过田野').content,'春风吹过田野');
  const original='{sov:主歌}\n[C|4/4;0:低,6:G>拨31.1=7]春天\n[@R:0.5]';
  assert.equal(paste(original).content,original);
  let raw='[C]春风轻轻吹过田野';
  for(const name of ['G','Am']){
    const item=read(raw).items.at(-1);
    const insertion=A.splitWord(item,1,name,chord);
    raw=raw.slice(0,item.start)+insertion+item.text.slice(1);
  }
  assert.equal(raw,expected);
  assert.equal(read(raw).beats,4);
  const tab='[C|4/4;0:低,6:拨31.1=7,18:·,24:Am>柔↓543,36:↑12]春风轻轻吹过田野';
  const split=A.splitWord(read(tab).items[0],1,'G',chord)+'风轻轻吹过田野';
  assert.match(split,/\[G:3\.5\|4\/4;0:拨31\.1=7,12:·,18:Am>柔↓543/);
  assert.equal(read(split).beats,4);
});

test('a half-beat chord keeps lyrics, right-hand phase, later chords and PDF positions',()=>{
  const text='[C]春风[F]吹过';
  const changed=switchAt(text,6,'G');
  assert.equal(changed,'[C:0.5]春风[G:0.5][C:3][F]吹过');
  for(const id of [0,1,2,24,25,26]){
    const track=read(changed,id);
    const bar=track.bars[0];
    assert.equal(track.beats,8);
    assert.deepEqual(markers(bar),[[0,'C'],[6,'G'],[12,'C']]);
    assert.deepEqual(markers(track.bars[1]),[[0,'F']]);
    assert.ok(attacks(bar).some(n=>n.beat===.5));
    const printed=S.sequence(bar).filter(c=>c.chord);
    assert.deepEqual(copy(printed.map(c=>[c.tick,c.c.name])),markers(bar));
    assert.equal(printed.map(c=>c.words).join(''),'春风');
    assert.equal(A.workbenchChords(track.items,chord),'C:0.5 G:0.5 C:3 F:4');
  }
  const single=read(switchAt('[C:2]甲[Am:2]乙',6,'G','next'));
  assert.deepEqual(markers(single.bars[0]),[[0,'C'],[6,'G'],[24,'Am']]);
  assert.deepEqual(markers(read(switchAt('[C]',0,'G')).bars[0]),[[0,'G'],[6,'C']]);
});

test('a silent cut, exact fret, sweep, and cross-bar continuation survive local harmony edits',()=>{
  const text='[C|4/4;0:↓,12:拨31.1=7,24:Am>柔↓543,36:·]词';
  const silent=switchAt(text,6,'G','slot',false);
  const bar=read(silent).bars[0];
  assert.deepEqual(markers(bar),[[0,'C'],[6,'G'],[12,'C'],[24,'Am']]);
  assert.ok(attacks(bar).every(n=>n.beat<.5 || n.beat>=1));
  assert.equal(T.fret(T.cellAt(bar.cells,12),1),7);
  assert.ok(T.cellAt(bar.cells,24).action.gentle);
  assert.equal(A.workbenchChords(bar.items,chord),'C:0.5 G:0.5 C:1 Am:2');
  const withSound=read(switchAt(text,6,'G')).bars[0];
  assert.ok(attacks(withSound).some(n=>n.beat===.5));
  const held='[C:3.5]春[Am:4|4/4;0:低,30:3]风';
  const edited=switchAt(held,42,'D');
  assert.deepEqual(markers(read(edited).bars[1]),[[0,'Am']]);
  assert.deepEqual(copy(attacks(read(edited).bars[1])),copy(attacks(read(held).bars[1])));
  const compound=read(switchAt('[C]',4,'G','slot',true,13),13);
  assert.deepEqual(markers(compound.bars[0]),[[0,'C'],[4,'G'],[8,'C']]);
  assert.equal(compound.beats,2);
});

test('sparse stock rhythm preserves audible short chords, a deliberate rest is not filled',()=>{
  const text='[C:0.5][G:0.5][Am:3][C|4/4;0:↓,6:G>·,12:C>↓,24:↓,36:↓]';
  const src=read(text,1);
  const range=T.rhythmRange(src.bars,1,2,'4/4');
  const updated=read(T.replace(text,T.rangePatches(range,R.byId(0))));
  const atHalf=b=>attacks(b).some(n=>n.beat===.5);
  assert.ok(atHalf(updated.bars[0]));
  assert.ok(!atHalf(updated.bars[1]));
  for(const [i,b] of updated.bars.entries())assert.deepEqual(markers(b),markers(src.bars[i]));
});

test('all image markers, editor measures and sounding onsets share the same beat positions',()=>{
  for(const [id,count,bars,capo] of [['amani',85,52,0],['coldday',39,37,5],['tianshi',84,68,2]]){
    const reference=H.get(id);
    assert.equal(reference.bars,bars);
    assert.equal(reference.markers.length,count);
    const points=reference.markers;
    for(const [i,marker] of points.entries()){
      assert.equal(H.hit(reference,marker.x,marker.y),marker.beat,id+' '+i);
      assert.equal(B.findBar(points,marker.beat+marker.duration-.01),i);
      assert.equal(marker.beat+marker.duration,points[i+1]?.beat??bars*4);
      if(id==='tianshi')assert.equal(marker.name,angelChords[i].name);
    }
    assert.equal(H.hit(reference,42,60),null);
    for(const patternId of [0,2,24,41]){
      const pattern=R.byId(patternId);
      const seed=H.sheet({id,title:id},pattern,capo,70);
      const editor=read(seed.content,patternId);
      const audio=H.render(reference,pattern,chord,capo,70);
      assert.equal(editor.beats,bars*4);
      assert.equal(audio.length,bars);
      assert.equal(K.heard(K.read(seed)),seed.key);
      const identity=n=>[n.beat,n.pitch,n.string];
      for(const [i,bar] of editor.bars.entries()){
        const original=audio[i].notes;
        assert.equal(bar.duration,4);
        assert.ok(original.every(n=>n.beat>=0 && n.beat<4 && n.duration>0));
        const preview=A.barNotes(bar,capo,70,chord);
        if(reference.targets[i]){
          assert.deepEqual(copy(original),copy(angelIntro(i,capo)));
          assert.deepEqual(copy(preview.map(identity).sort()),copy(original.map(identity).sort()));
        }else assert.deepEqual(copy(preview),copy(original));
      }
    }
  }
  const chart=H.get('amani');
  const bar=H.render(chart,R.byId(2),chord,0,70)[22];
  assert.equal(H.hit(chart,616,2053),91);
  assert.equal(H.hit(chart,673,2053),91.5);
  for(const beat of [3,3.5])assert.ok(bar.notes.some(n=>n.beat===beat));
  assert.equal(H.get('hourai'),null);
});

test('explicit fractional changes survive sorting, JSON, transposition, written frets and empty chord-only audio',()=>{
  const changes=[{beat:0,name:'C'},{beat:.5,name:'G/B'},{beat:.75,name:'Dm'},{beat:1,name:'Am'}];
  const data=X.normalize({key:'C',meter:4,bars:[{notes:[],changes:changes.slice().reverse()}]});
  const again=X.normalize(copy(data));
  assert.deepEqual(copy(again.bars[0].changes),changes);
  const seed=X.forEditor(again,'chords',0,chord);
  assert.equal(seed.content,'[C:0.5][G/B:0.25][Dm:0.25][Am:3]');
  const original=read(seed.content,seed.pattern);
  assert.equal(original.bars.length,1);
  const raised=X.preview(data,3,.5,chord);
  assert.deepEqual(copy(raised.bars[0].notes),copy(A.barNotes(original.bars[0],3,90,chord)));
  assert.ok(raised.bars[0].notes.some(n=>n.beat===.5));
  assert.equal(raised.fromBeat,.5);
  const notes=[{beat:0,pitch:48,duration:.25},{beat:1,pitch:57,duration:3}];
  const byNote=X.forEditor(X.normalize({bars:[{notes,changes}]}),'notes',0,chord);
  const detailed=read(byNote.content,byNote.pattern).bars[0];
  assert.deepEqual(markers(detailed),[[0,'C'],[6,'G/B'],[9,'Dm'],[12,'Am']]);
  assert.deepEqual(copy(attacks(detailed).map(n=>n.pitch)),[48,57]);
  const shifted=K.convert(seed.content,{shapeKey:'D',delta:2},chord);
  assert.equal(shifted.text,'[D:0.5][A/C#:0.25][Em:0.25][Bm:3]');
});

test('changing bass or one melody note is insufficient evidence for an extra chord',()=>{
  const row=(root,bass=root)=>{
    const r=Array(25).fill(0);
    r[0]=190;
    for(const i of [0,4,7])r[1+(root+i)%12]=85;
    r[13+bass]=255;
    return r;
  };
  assert.deepEqual(copy(X.pulseChanges([row(0),row(0,7),row(0)])),[]);
  assert.deepEqual(copy(X.pulseChanges([row(0),row(7),row(0)])),
    [{beat:0,name:'C'},{beat:.5,name:'G'},{beat:1,name:'C'}]);
  const partial=row(7);partial[12]=0;
  assert.deepEqual(copy(X.pulseChanges([row(0),partial,row(0)])),[]);
  const rows=[row(0),row(0),row(7),row(7),row(0),row(0)];
  assert.deepEqual(copy(X.pulseChanges(rows,2)),[{beat:0,name:'C'},{beat:.5,name:'G'},{beat:1,name:'C'}]);
  const reset=row(0);
  const evidence=X.normalize({bars:[{notes:[],changes:[{beat:0,name:'C'},{beat:.5,name:'G/B'},{beat:1,name:'C'}]}],
    pulse:{rows:Array(8).fill(reset)},tempo:80,key:'C'});
  const plan=E.plan(E.analyse(evidence),{pickup:'0'},chord);
  assert.deepEqual(copy(plan.bars[0].changes.map(c=>c.name)),['C','G/B','C']);
});

test('actual mixed audio through browser analysis, simple arrangement and re-opening',()=>{
  const sr=11025,bpm=80,step=sr*30/bpm;
  const shapes={C:[48,52,55,60,64],G:[43,47,50,55,59,62],Am:[45,52,57,60,64],F:[41,48,53,57,60,65]};
  const bars=[['C','G','Am','Am','Am','Am','Am','Am'],['F','F','F','F','G','G','G','G'],['G','G','G','G','G','G','G','G']];
  const audio=new Float32Array(Math.ceil(24*step));
  for(const [k,n] of bars.flat().entries()){
   const start=Math.round(k*step);
   for(let i=0;i<step*.92;i++){
    const t=i/sr;
    for(const midi of shapes[n])audio[start+i]+=Math.sin(2*Math.PI*t*440*2**((midi-69)/12))*.11*Math.exp(-t*2.8)*Math.min(1,i/50,(step*.92-i)/100);
   }
  }
  const raw=Q.analyse(audio,{meter:4,bpm,mode:'guitar'},()=>{});
  const data=X.normalize(Q.score(raw));
  const expected=[[{beat:0,name:'C'},{beat:.5,name:'G'},{beat:1,name:'Am'}],
    [{beat:0,name:'F'},{beat:2,name:'G'}],[{beat:0,name:'G'}]];
  assert.deepEqual(copy(data.bars.map(b=>b.changes)),expected);
  for(const style of ['pick','strum']){
    const plan=E.plan(E.analyse(data),{pickup:'0',style},chord);
    assert.deepEqual(copy(plan.bars.map(b=>b.changes)),expected);
    const seed=E.draft(data,plan);
    const score=read(seed.content,seed.pattern);
    assert.equal(score.beats,12);
    assert.deepEqual(copy(score.items.map(i=>[X.shift(i.chord,plan.capo),i.beat])),
      [['C',0],['G',.5],['Am',1],['F',4],['G',6],['G',8]]);
    assert.ok(!seed.lead);
    const half=E.preview(seed,chord,.5);
    assert.equal(half.bars[0].notes[0].beat,.5);
    assert.ok(half.bars[0].notes.every(n=>n.beat>=.5));
  }
});
