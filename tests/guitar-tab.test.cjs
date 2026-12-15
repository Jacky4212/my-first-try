'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const modules = ['guitar-rhythms','guitar-parts','guitar-tab','guitar-arranger','guitar-tab-editor'];
const source = modules.map(name => fs.readFileSync(path.join(__dirname,'..',name+'.js'),'utf8')).join('\n');
const html = fs.readFileSync(path.join(__dirname,'..','guitar.html'),'utf8');
const known = vm.runInNewContext(html.match(/var CHORD_DEFS = \{[^]*?\n\};/)[0]+'\nCHORD_DEFS');
const {R,P,T,A,Editor} = vm.runInNewContext(source+'\n({R:GuitarRhythms,P:GuitarParts,T:GuitarTab,A:GuitarArranger,Editor:GuitarTabEditor})');
const chord = name => P.chord(name,known);
function read(text,id=0) {
  const score = A.parse(text);
  const track = A.timeline(score,R.byId(id));
  return {track,bars:T.tracks(track.items,chord)};
}
const patch = (text,bar,cells) => T.replace(text,T.patches(bar,cells));
const strings = values => Array.from(values,v=>v.string).join('');
function sound(item,capo=0) {
  return A.notesFor(item,item.single ? null : chord(item.chord).strings,capo,90,chord);
}

test('tab matches the rendered sounding strings of every original pattern and chord', () => {
  for (const r of [...R.list, ...[7,8,9,11,14,15,16].map(R.byId)]) {
    for (const name of ['C','D','G/B','Em','Am7','Fmaj7','G7']) {
      const text = '['+name+']词';
      const {bars,track} = read(text,r.id);
      const bar = bars[0], notes = sound(track.items[0]);
      assert.equal(bars.length,1);
      assert.equal(bar.cells.length,r.steps.length);
      for (let i=0; i<bar.cells.length; i++) {
        const cell = bar.cells[i], start = cell.tick/12, end = (bar.cells[i+1]?.tick??bar.duration*12)/12;
        const attacks = notes.filter(n => n.beat>=start && n.beat<end);
        assert.equal(strings(attacks),cell.strings.join(''),r.name+' '+name+' '+i);
        for (const n of attacks) assert.equal(n.pitch,P.tuning[6-n.string]+T.fret(cell,n.string));
      }
      const pinned = patch(text,bar,T.retime(bar,r.steps));
      const again = read(pinned);
      assert.equal(again.track.beats,r.meter);
      assert.deepEqual(JSON.parse(JSON.stringify(sound(again.track.items[0]))),JSON.parse(JSON.stringify(notes)));
    }
  }
});

test('gentle is opt-in on one pitched sweep and survives revoicing, save, transposition and reuse',()=>{
  const raw='[C]前[G|4/4;0:低,6:·,12:↑123,24:Am>↓54321.1=3,36:·]尾[Em]后';
  const {bars,track}=read(raw);
  const bar=bars[1], c=bar.cells[3];
  const edited=patch(raw,bar,T.changeAction(bar,c,T.withGentle(c.action,true)));
  assert.equal(edited,raw.replace('Am>↓','Am>柔↓'));
  assert.equal(c.action.gentle,undefined);
  const saved=read(edited), updated=saved.bars[1], gentle=updated.cells[3];
  assert.equal(Editor.glyph(gentle),'柔↑');
  assert.match(T.describe(gentle),/轻柔慢扫/);
  assert.equal(T.editString(gentle,1,4).gentle,true);
  assert.equal(T.sweep(gentle,1,5).gentle,true);
  assert.equal(T.changeChord(updated,gentle,'Dm',false,chord)[3].action.gentle,true);
  assert.equal(patch(edited,updated,T.changeAction(updated,gentle,T.withGentle(gentle.action,false))),raw);
  const before=sound(track.items[1],2), after=sound(saved.track.items[1],2);
  assert.deepEqual(before.map(n=>[n.pitch,n.string]),after.map(n=>[n.pitch,n.string]));
  assert.deepEqual(before.filter(n=>n.beat<2),after.filter(n=>n.beat<2));
  assert.equal(after.filter(n=>n.gentle).length,5);
  const preview=A.barNotes(updated,2,90,chord,24);
  assert.equal(preview[0].beat,0);
  assert.equal(preview.length,5);
  assert.ok(preview.every(n=>n.gentle && Math.abs(n.beat-n.strokeOffset)<1e-9));
  const captured=R.capture(updated);
  const pattern=R.sequence('4/4','尾音',[captured],true);
  assert.ok(R.sameSteps(R.byId(pattern.id).steps,captured));
  assert.ok(!R.sameSteps(captured,R.capture(bar)));
  assert.equal(pattern.steps[3].frets,undefined);
  assert.equal(pattern.steps[3].gentle,true);
  const uniform=[0,1,2,3].map(beat=>({beat,symbol:'↓',gentle:beat===3}));
  assert.match(R.sequence('4/4','慢扫',[uniform],true).id,/36:柔↓/);
  const token='C|4/4;0:柔⇓,12:柔↑21.1=1,24:柔↓';
  const decoded=T.decode(token);
  assert.equal(T.encode(decoded.base,decoded.tab),token);
  assert.equal(T.transpose(token,2,()=> 'D'),'D|4/4;0:柔⇓,12:柔↑21.1=3,24:柔↓');
  for (const invalid of ['×','品1.3','拨12','·','低','双','柔↓']) assert.equal(T.decode('G|4/4;0:柔'+invalid),null);
});

test('whole-bar cues follow the first sound, including split chords, rests and an enabled lead',()=>{
  const raw='[C]甲[G:2|4/4;0:·,12:·][Am:2|4/4;0:·,6:柔↓]乙[N.C.]空[D]丙';
  const {bars}=read(raw);
  assert.equal(A.cueBeat(bars[0]),0);
  assert.equal(A.cueBeat(bars[1]),6.5);
  assert.equal(A.cueBeat(bars[1],[{beat:1,duration:2},{beat:5,duration:1}]),5);
  assert.equal(A.cueBeat(bars[1],[{beat:3.5,duration:1}]),4);
  assert.equal(A.cueBeat(bars[1],[{beat:7,duration:.5}]),6.5);
  assert.equal(A.cueBeat(bars[2]),8);
  assert.equal(A.cueBeat(bars[3]),12);
  assert.equal(A.cueBeat(read('[G|6/8;0:·,4:拨3]').bars[0]),1/3);
  assert.equal(A.cueBeat(read('[@R:1][@E4:1]').bars[0]),1);
});

test('one bar can mix pinches, upstrokes, low downstrokes, a rest and individual frets', () => {
  let text = '[C]夜色[G]渐深';
  const actions = [
    {symbol:'拨',strings:[5,2,1]}, {symbol:'↑',strings:[1,2,3]}, {symbol:'↓',strings:[5,4,3]},
    {symbol:'·'}, {symbol:'品',strings:[1],fret:5}, {symbol:'×',strings:[3,2]}, {symbol:'·'}, {symbol:'·'}
  ];
  const bar = read(text).bars[0];
  text = patch(text,bar,bar.cells.map((c,i)=>({...c,action:actions[i]})));
  const {track,bars} = read(text);
  assert.match(text,/夜色\[G\]渐深$/);
  const notes = sound(track.items[0],3);
  assert.equal(strings(notes),'521123543132');
  assert.equal(notes[0].beat,notes[2].beat);
  assert.ok(notes[4].beat>notes[3].beat && notes[7].beat>notes[6].beat);
  assert.equal(notes[9].pitch,72);
  assert.ok(notes[10].muted && notes[11].muted);
  assert.ok(notes.every(n=>n.duration>0 && ![1.5,3,3.5].includes(n.beat)));
  assert.equal(bars[0].cells[4].action.fret,5);
  assert.equal(T.decode(text.split(']')[0].slice(1)).tab.steps.length,8);
});

test('editing the offbeat preserves chord changes, section text and lyrics in a split bar', () => {
  const text = '{start_of_verse: 主歌}\n[Am:2]夏天[G:2]的风\n{comment: 渐弱}\n[F]归来';
  const bar = read(text,24).bars[0];
  const changed = patch(text,bar,T.changeChord(bar,bar.cells[1],'D',false,chord));
  const {bars,track} = read(changed,24);
  assert.equal(bars.length,2);
  assert.equal(track.beats,8);
  assert.equal(bars[0].cells.map(c=>c.name).join(' '),'Am D D D G G G G');
  assert.ok(changed.includes('夏天[G:2]的风\n{comment: 渐弱}\n[F]归来'));
  const notes = sound(track.items[0]);
  assert.ok(notes.some(n=>n.beat===.5 && n.pitch===55+chord('D').strings[3]));
  assert.ok(notes[0].duration<=.5);
  const resized = patch(changed,bars[0],T.subdivide(bars[0],3));
  assert.deepEqual(Array.from(read(resized,24).bars[0].cells,c=>c.tick),[0,4,6,8,12,16,20,24,28,32,36,40,44]);
});

test('custom bars pin their own signature, swing, partial timing, capo and rests', () => {
  const original = '[C]一[G]二';
  const first = read(original,9).bars[0];
  const changed = patch(original,first,T.changeAction(first,first.cells[0],{symbol:'·'}));
  const {bars,track} = read(changed,13);
  assert.deepEqual(Array.from(bars,x=>[x.beat,x.pattern.signature]),[[0,'4/4'],[4,'6/8']]);
  assert.equal(track.beats,6);
  assert.equal(bars[0].cells[1].tick,8);
  const tone = sound(track.items[0]);
  assert.ok(tone.every(n=>n.beat>=2/3));
  assert.deepEqual(Array.from(sound(track.items[0],5),n=>n.pitch-5),Array.from(tone,n=>n.pitch));
  const notes = read('[@E2:0.25][@C4:0.5][@R:1][D:2]');
  assert.equal(notes.bars[0].cells[0].strings.join(''),'6');
  assert.equal(notes.bars[0].cells[1].tick,3);
  assert.equal(notes.bars[0].cells[2].strings.length,0);
});
test('one written note can straddle two bar grids without duplication', () => {
  const text = '[Em:2][Am:4]长[G:2]音';
  const {bars} = read(text,24);
  const second = bars[1];
  const updated = patch(text,second,T.changeAction(second,second.cells[0],{symbol:'拨',strings:[4,2]}));
  const again = read(updated,24);
  assert.equal(again.bars.length,2);
  assert.equal(again.bars[1].cells[0].strings.join(''),'42');
  assert.equal(again.bars[0].cells[4].strings.join(''),bars[0].cells[4].strings.join(''));
  assert.equal(again.track.beats,8);
});
test('malformed custom actions do not become notes, and transposition keeps the rhythm', () => {
  for (const token of ['C|4/4;0:拨77','C|4/4;0:品1.25','C|4/4;0:拨11','C|2/4;0:低,24:3',
    'C|4/4;0:↓,0:·','C|3/4;2:3','C|4/4;0:品1','C|4/4;0:拨','C|4/4;0:6.3',
    'C|constructor;0:↓','[C]|3/4;0:1']) assert.equal(T.decode(token),null,token);
  const token = 'C|4/4;0:↓543,6:品1.3,12:Am>拨32,24:·';
  assert.equal(T.transpose(token,2,n=>({C:'D',Am:'Bm'})[n]),'D|4/4;0:↓543,6:品1.5,12:Bm>拨32,24:·');
  assert.equal(T.encode('C',T.decode(token).tab),token);
});

test('changing a whole chord keeps inheritance while manual string masks survive reuse', () => {
  const bar=read('[C]春天',0).bars[0];
  const text=patch('[C]春天',bar,T.changeChord(bar,bar.cells[0],'D',true,chord));
  assert.equal(text,'[D]春天');
  const changed=read(text,24);
  assert.equal(changed.bars[0].cells[0].strings.join(''),'4');
  const actions=T.retime(changed.bars[0],[{symbol:'拨',beat:0,strings:[6,5]},{symbol:'↑',beat:1,strings:[5,4,3]}]);
  const again=read(patch(text,changed.bars[0],actions));
  assert.equal(again.bars[0].cells[0].strings.join(''),'4');
  assert.equal(again.bars[0].cells[1].strings.join(''),'34');
});

test('straight to triplet conversion keeps pinches and offbeat attacks on the same beat', () => {
  const text='[C|4/4;0:低,6:拨21,12:↓543,18:↑12,24:G>低,30:品1.3,36:·,42:·]';
  const bar=read(text).bars[0];
  const triplet=read(patch(text,bar,T.subdivide(bar,3))).bars[0];
  assert.equal(triplet.cells.length,12);
  assert.equal(triplet.cells.filter(c=>c.action.symbol!=='·').length,6);
  assert.equal(triplet.cells[2].strings.join(''),'21');
  assert.equal(triplet.cells[5].action.symbol,'↑');
  assert.equal(triplet.cells[8].name,'G');
  assert.equal(triplet.cells[8].action.fret,3);
});

test('the mixed example preserves all four measures and only loses hits on a crowded beat', () => {
  const example = html.match(/var tabExample='([^']+)'/)[1];
  const {bars,track} = read(example,24);
  assert.equal(track.beats,16);
  assert.equal(bars.length,4);
  assert.deepEqual(Array.from(bars[1].cells.filter(c=>c.change),c=>[c.tick,c.name]),[[0,'G/B'],[24,'Am']]);
  const fourth = bars[3];
  const hits = cells => cells.filter(c=>c.action.symbol!=='·').length;
  for (const n of [2,3,4]) {
    const changed = T.subdivide(fourth,n);
    const result = read(patch(example,fourth,changed),24);
    assert.equal(result.bars[3].cells.length,n*4);
    assert.equal(hits(fourth.cells)-hits(result.bars[3].cells),4-n);
    assert.equal(result.bars[3].cells.find(c=>c.tick===24).name,'C');
    assert.equal(result.track.beats,16);
    for (const i of [0,1,2]) assert.deepEqual(sound(result.track.items[i]),sound(track.items[i]));
    if (n===4) assert.deepEqual(sound(result.track.items[3]),sound(track.items[3]));
  }
});

test('fixed melody and chord strings can sound together, including a normally muted string', () => {
  const text='[C|4/4;0:拨651.1=3/6=0,6:拨5,12:↓651.1=5/6=1,24:Am>↑651.1=3/6=0,36:·]词';
  const {bars,track}=read(text);
  const bar=bars[0], lead=bar.cells[0];
  assert.equal(lead.strings.join(''),'651');
  assert.equal(T.describe(lead),'同拨 6、5、1 弦');
  assert.equal(T.describe(bar.cells[1]),'单音 · 5 弦 3 品');
  assert.equal(T.fret(lead,6),0);
  assert.equal(T.fret(lead,5),3);
  assert.equal(T.fret(lead,1),3);
  assert.ok(T.pinned(lead.action,6));
  assert.ok(!T.pinned(lead.action,5));
  const item=track.items[0];
  assert.equal('['+T.encode('C',item.tab)+']词',text);
  for (const capo of [0,3,12]) {
    const notes=sound(item,capo);
    assert.equal(strings(notes),'6515651156');
    assert.deepEqual(Array.from(notes,n=>n.pitch-capo),[40,48,67,48,41,48,69,67,45,40]);
    assert.ok(notes.slice(0,3).every(n=>n.beat===0 && !n.strum));
    assert.ok(notes[4].beat<notes[5].beat && notes[5].beat<notes[6].beat);
    assert.ok(notes[7].beat<notes[8].beat && notes[8].beat<notes[9].beat);
    for (const note of notes) {
      const cell=T.cellAt(bar.cells,T.ticks(note.beat));
      assert.equal(note.pitch,capo+P.tuning[6-note.string]+T.fret(cell,note.string));
    }
  }
});

test('changing a chord, adding a string and moving a beat preserve only the chosen fixed frets', () => {
  const text='[C|4/4;0:拨651.1=3/6=0,6:品1.7,12:拨51.1=4,24:G>低]歌词';
  const {bars}=read(text), bar=bars[0];
  const changed=patch(text,bar,T.changeChord(bar,bar.cells[0],'Am',false,chord));
  const again=read(changed);
  assert.equal(changed,text.replace('[C','[Am'));
  assert.deepEqual(Array.from(sound(again.track.items[0]),n=>n.pitch),[40,45,67,71,45,68,43]);
  const single=bar.cells[1].action;
  const both=T.voicing('拨',[5,1],T.pins(single));
  assert.equal(T.encode('C',{signature:'4/4',steps:[{...both,beat:0}]}),'C|4/4;0:拨51.1=7');
  assert.equal(T.voicing('拨',[1],both.frets).fret,7);
  assert.equal(T.voicing('拨',[5],both.frets).frets,undefined);
  assert.equal(T.voicing('拨',[],both.frets).symbol,'·');
  const triplet=read(patch(text,bar,T.subdivide(bar,3)));
  assert.equal(triplet.bars[0].cells[0].action.frets[6],0);
  assert.equal(triplet.bars[0].cells[2].action.fret,7);
  const changedShape=patch(text,bar,T.changeChord(bar,bar.cells[0],'D',true,chord));
  assert.ok(changedShape.includes('拨61.1=3/6=0'));
  assert.ok(changedShape.includes('12:品1.4'));
  assert.ok(changedShape.endsWith(']歌词'));
});

test('transposition can move fixed notes to free strings without losing notes or overwriting a chord tone', () => {
  const shift=n=>({C:'D',Am:'Bm'})[n];
  const token='C|4/4;0:拨651.1=3/6=0,6:品1.0,12:Am>↑21.2=1';
  assert.equal(T.transpose(token,2,shift),'D|4/4;0:拨651.1=5/6=2,6:品1.2,12:Bm>↑21.2=3');
  const moved=T.transpose('C|4/4;0:拨321.1=0/2=0',-1,()=> 'B');
  const cell=read('['+moved+']').bars[0].cells[0];
  assert.equal(cell.strings.length,3);
  assert.ok(cell.strings.includes(3) && !T.pinned(cell.action,3));
  assert.deepEqual(Object.entries(T.pins(cell.action)).map(([s,f])=>P.tuning[6-s]+f).sort(),[58,63]);
  for (const impossible of ['C|4/4;0:品6.0','C|4/4;0:拨654321.1=0']) {
    assert.throws(()=>T.transpose(impossible,-1,()=> 'B'),/可用品位/);
  }
  assert.throws(()=>T.transpose('C|4/4;0:品1.24',1,()=> 'C#'),/可用品位/);
});

test('fret overrides require valid, unique, sounding strings and fret numbers', () => {
  for (const action of ['拨1.1=25','拨21.1=3/1=4','拨1.2=3','品1.1=3','×65.6=0','低.1=0',
    '拨21.3','拨21.0=3','拨21.1=-1','↓.1=3','↑2.2=3/','拨11.1=3','品1.abc','拨54.5=1.5']) {
    assert.equal(T.decode('C|4/4;0:'+action),null,action);
  }
  const legacy='C|4/4;0:品2.0,6:拨1,12:品1.24,24:↑123,36:·';
  assert.equal(T.encode('C',T.decode(legacy).tab),legacy);
});

test('the 60 BPM picking study uses the same pitches for separate and simultaneous attacks', () => {
  const literal=html.match(/var pickExample=([^]*?);\s*function ctOpenEditor/)[1];
  const text=Array.from(literal.matchAll(/'([^']+)'/g),m=>m[1]).join('');
  const {bars,track}=read(text,24);
  assert.equal(bars.length,4);
  assert.equal(track.beats,16);
  const [separate,together,melody]=track.items.map(i=>sound(i));
  assert.deepEqual(Array.from(separate,n=>[n.beat,n.pitch]),[[0,48],[1,52],[2,67]]);
  assert.deepEqual(Array.from(together,n=>n.beat),[0,0,0,2,2,2]);
  assert.deepEqual(Array.from(together,n=>n.pitch),[48,52,67,48,52,67]);
  assert.deepEqual(Array.from(melody,n=>n.pitch),[48,52,67,65,64,62]);
});

test('every string accepts frets 0–24 on any beat, regardless of the current chord',()=>{
  for (const name of ['C','G','D','Bm','G/B','N.C.']) {
    const start='['+name+'|4/4;0:·,6:·,12:·,18:·,24:·,30:·,36:·,42:·]歌词';
    const bar=read(start).bars[0];
    for (let s=1;s<=6;s++) {
      for (let f=0;f<=24;f++) {
        const c=bar.cells[(f+s)%bar.cells.length];
        const out=patch(start,bar,T.changeAction(bar,c,T.editString(c,s,f)));
        const {track,bars}=read(out);
        const fixed=T.cellAt(bars[0].cells,c.tick);
        assert.ok(T.pinned(fixed.action,s));
        assert.equal(T.fret(fixed,s),f);
        const notes=sound(track.items[0],3);
        assert.equal(notes.length,1);
        assert.equal(notes[0].beat,c.tick/T.TICKS);
        assert.equal(notes[0].pitch,P.tuning[6-s]+f+3);
        assert.equal(notes[0].string,s);
        assert.ok(out.endsWith(']歌词'));
      }
    }
  }
});

test('a tap follows the chord until a number is typed, and muted strings are editable',()=>{
  const input='[C|4/4;0:·,6:·,12:·,18:·]';
  function change(text,s,f) {
    const bar=read(text).bars[0], cell=bar.cells[0];
    return patch(text,bar,T.changeAction(bar,cell,T.editString(cell,s,f)));
  }
  const a=change(input,5);
  const inherited=read(a).bars[0].cells[0];
  assert.equal(T.fret(inherited,5),3);
  assert.ok(!T.pinned(inherited.action,5));
  assert.equal(change(a,5),a);
  assert.equal(read(change(a,6)).bars[0].cells[0].action.frets[6],0);
  const both=change(change(a,6),5,3);
  assert.equal(read(both).bars[0].cells[0].action.frets[5],3);
  assert.equal(change(both,6,'follow'),change(input,5,3));
  assert.equal(change(change(both,6,null),5,'follow'),a);
  assert.equal(change(a,5,null),input);
  for (const bad of [-1,25,1.5,Infinity,NaN,'e']) assert.throws(()=>T.editString(inherited,5,bad),/0–24/);
  for (const bad of [0,7,2.3]) assert.throws(()=>T.editString(inherited,bad,4),/1–6/);
});

test('individual edits keep the rest of an upstroke, downstroke or pinch intact',()=>{
  for (const sign of ['拨','↓','↑']) {
    let source='[C|4/4;0:'+sign+'531.1=7/5=0,6:·,12:G>低,18:·]原词';
    for (const [s,f] of [[6,12],[2,1],[3,null],[1,24]]) {
      const bar=read(source).bars[0],c=bar.cells[0];
      source=patch(source,bar,T.changeAction(bar,c,T.editString(c,s,f)));
    }
    const {track,bars}=read(source);
    const notes=sound(track.items[0]).filter(n=>n.beat<1);
    const list=sign==='↑'?[[1,88],[2,60],[5,45],[6,52]]:[[6,52],[5,45],[2,60],[1,88]];
    assert.deepEqual(Array.from(notes,n=>[n.string,n.pitch]),list);
    assert.equal(bars[0].cells[0].action.symbol,sign);
    assert.equal(bars[0].cells[2].name,'G');
    assert.equal(track.items[0].text,'原词');
    assert.ok(notes.every((n,i)=>sign==='拨' ? !n.beat : i===0 || n.beat>notes[i-1].beat));
  }
});

test('blank measures stay silent until written and can drop chord labels without changing notes',()=>{
  const simple=read('[N.C.][N.C.:2]');
  assert.equal(simple.track.beats,6);
  assert.ok(simple.track.items.every(i=>!sound(i).length));
  for(const p of R.list) {
    const src='[C]原词';
    const {bars,track}=read(src,p.id);
    const free=patch(src,bars[0],T.changeChord(bars[0],bars[0].cells[0],'N.C.',true,chord));
    const reread=read(free,p.id);
    assert.equal(reread.track.items[0].chord,'N.C.');
    const audible=t=>Array.from(sound(t.items[0],2),n=>[n.string,n.beat,n.muted?'cut':n.pitch]);
    assert.deepEqual(audible(reread.track),audible(track),p.name);
    assert.equal(reread.track.items[0].text,'原词');
  }
  const encoded='N.C.|4/4;0:品3.7,6:·,12:C>低,18:N.C.>品6.2';
  assert.equal(T.transpose(encoded,1,()=> 'C#'),'N.C.|4/4;0:品3.8,6:·,12:C#>低,18:N.C.>品6.3');
});

test('editing an individual string can trim a muted stroke or replace it with a pitched pluck',()=>{
  const src='[C|4/4;0:×531,6:·]';
  const bar=read(src).bars[0],c=bar.cells[0];
  assert.equal(T.editString(c,3),c.action);
  const trimmed=patch(src,bar,T.changeAction(bar,c,T.editString(c,3,null)));
  assert.equal(trimmed,'[C|4/4;0:×51,6:·]');
  assert.ok(sound(read(trimmed).track.items[0]).every(n=>n.muted));
  const typed=patch(src,bar,T.changeAction(bar,c,T.editString(c,3,12)));
  assert.equal(typed,'[C|4/4;0:品3.12,6:·]');
  const notes=sound(read(typed).track.items[0]);
  assert.equal(notes.length,1);
  assert.equal(notes[0].pitch,67);
  assert.ok(!notes[0].muted);
});

test('drag endpoints choose all and only the strings swept in performance order',()=>{
  for (const chordName of ['G','C','D','G/B','N.C.']) {
    const src='['+chordName+'|4/4;0:·,6:·,12:·,18:·,24:Am>低,30:·]第一句[G]下一句';
    const bar=read(src).bars[0], c=bar.cells[1];
    for (let from=1;from<=6;from++) for (let to=1;to<=6;to++) {
      const stroke=T.sweep(c,from,to);
      if (from===to) {
        assert.equal(stroke,c.action);
        continue;
      }
      const order=Array.from({length:Math.abs(to-from)+1},(_,i)=>from+Math.sign(to-from)*i);
      const out=patch(src,bar,T.changeAction(bar,c,stroke));
      const {track,bars}=read(out);
      const updated=bars[0].cells[1];
      assert.equal(stroke.symbol,from>to?'↓':'↑');
      assert.equal(Editor.glyph(updated),from>to?'↑':'↓');
      assert.deepEqual(Array.from(updated.strings),order);
      const notes=sound(track.items[0],2).filter(n=>n.beat<1);
      assert.deepEqual(Array.from(notes,n=>n.string),order);
      assert.deepEqual(Array.from(notes,n=>n.pitch),order.map(s=>P.tuning[6-s]+Math.max(0,c.shape[6-s])+2));
      assert.equal(notes[0].beat,.5);
      assert.ok(notes.every((n,i)=>n.strum && n.up===(from<to) && (!i || n.beat>notes[i-1].beat)));
      assert.ok(out.endsWith(',12:·,18:·,24:Am>低,30:·]第一句[G]下一句'));
    }
    for (const invalid of [0,7,-2,2.5,'6',null]) {
      assert.throws(()=>T.sweep(c,invalid,1),/1–6/);
      assert.throws(()=>T.sweep(c,6,invalid),/1–6/);
    }
  }
});

test('a drag retains manual frets in range and replaces just one beat, including on a triplet grid',()=>{
  const src='[C|6/8;0:品2.9,4:拨651.1=24/5=12/6=0,8:×,12:G>品4.7,16:·,20:↑12]词';
  const draw=(text,tick,from,to)=>{
    const bar=read(text).bars[0], c=T.cellAt(bar.cells,tick);
    return patch(text,bar,T.changeAction(bar,c,T.sweep(c,from,to)));
  };
  const first=draw(src,4,6,3);
  assert.equal(first,src.replace('拨651.1=24/5=12/6=0','↓6543.5=12/6=0'));
  const back=draw(first,4,3,6);
  assert.equal(back,first.replace('↓6543','↑6543'));
  assert.equal(draw(back,8,1,3),back.replace('8:×','8:↑321'));
  const fixed=draw(first,12,2,6);
  assert.equal(fixed,first.replace('品4.7','↑65432.4=7'));
  const bar=read(fixed).bars[0];
  const changed=patch(fixed,bar,T.changeChord(bar,bar.cells[0],'G',true,chord));
  const reread=read(changed).bars[0];
  assert.equal(T.fret(reread.cells[1],5),12);
  assert.equal(T.fret(reread.cells[1],4),0);
  assert.equal(T.fret(reread.cells[3],4),7);
  assert.equal(T.fret(reread.cells[0],2),9);
});

test('tab arrows point to the last sounding string without flipping stored strokes',()=>{
  const raw='G|4/4;0:↓654321,6:↑654321,12:↓6543,18:↑6543,24:⇓,30:×,36:·,42:品2.7';
  const {bars,track}=read('['+raw+']');
  const cells=bars[0].cells;
  assert.deepEqual(Array.from(cells,Editor.glyph),['↑','↓','↑','↓','↑','×','·','单音']);
  const notes=sound(track.items[0]);
  const order=['654321','123456','6543','3456','654'];
  for (const [i,expected] of order.entries()) {
    const sounding=notes.filter(n=>n.beat>=i*.5 && n.beat<(i+1)*.5);
    assert.equal(strings(sounding),expected);
    assert.equal(Editor.glyph(cells[i]),sounding[0].string>sounding.at(-1).string?'↑':'↓');
    assert.match(T.describe(cells[i]),Editor.glyph(cells[i])==='↑'?/^下扫/:/^上扫/);
  }
  const {base,tab}=T.decode(raw);
  assert.equal(T.encode(base,tab),raw);
});

test('pattern menus and legends use the same string directions as the staff',()=>{
  const p=R.custom('4/4','方向练习','↓·↑·⇓×·低');
  assert.equal(R.scoreSymbols(p.symbols),'↑·↓·⇑×·低');
  assert.match(R.describe(p),/↑ 下扫.*↓ 上扫.*⇑ 扫低音弦/);
  assert.equal(p.symbols,'↓·↑·⇓×·低');
  assert.equal(p.id,'4/4 · 方向练习 | ↓·↑·⇓×·低');
  for (const pattern of R.list) {
    const {bars}=read('[G]',pattern.id);
    for (const c of bars[0].cells) {
      if (!T.isStrum(c.action.symbol) || c.action.symbol==='×' || c.strings.length<2) continue;
      assert.equal(Editor.glyph(c),c.strings.at(-1)<c.strings[0]?'↑':'↓',pattern.name);
    }
  }
});

test('audition at entry finds the first attack, but selecting a rest keeps its exact time', () => {
  const [bar]=read('[G|4/4;0:·,6:↓,12:·,30:↑,36:·]').bars;
  const state=cell=>{
    const t=Editor.auditionSelection(bar,cell);
    return [t.cell.tick,t.canPlayCell,t.canPlayBar,t.canPlayTail];
  };
  assert.deepEqual(state(),[6,true,true,true]);
  assert.deepEqual(state(bar.cells[0]),[0,false,true,true]);
  assert.deepEqual(state(bar.cells[2]),[12,false,true,true]);
  assert.deepEqual(state(bar.cells.at(-1)),[36,false,true,false]);
  assert.equal(A.barNotes(bar,0,90,chord,12)[0].beat,1.5);
});

test('the audition controls recognise single notes, empty measures and both halves of the starter', () => {
  for (const bar of [undefined,read('[@R:4]').bars[0],read('[N.C.]').bars[0]]) {
    const t=Editor.auditionSelection(bar);
    assert.deepEqual([t.canPlayCell,t.canPlayBar,t.canPlayTail],[false,false,false]);
  }
  const note=Editor.auditionSelection(read('[@R:1][@E4:1][@R:2]').bars[0]);
  assert.equal(note.cell.tick,12);
  assert.equal(note.canPlayCell,true);
  const bars=T.tracks(A.previewTrack('C',R.byId(41),chord).items,chord);
  assert.equal(bars.length,2);
  for (const bar of bars) {
    const t=Editor.auditionSelection(bar);
    assert.deepEqual([t.cell.tick,t.canPlayCell,t.canPlayBar,t.canPlayTail],[0,true,true,true]);
    assert.equal(Editor.auditionSelection(bar,bar.cells[1]).canPlayTail,bar.index===1);
  }
});

test('bar and tail previews keep the score pitches, capo, stroke order and timing, and stop at the bar', () => {
  const text = '[N.C.|4/4;0:品6.0][G|4/4;0:品5.2,6:·,12:品4.3,15:品3.4,18:↑21.1=2/2=1,24:Am>低,36:品1.12,42:·]我的谱[BadChord]';
  const {bars} = read(text);
  const at = tick => A.barNotes(bars[1],2,90,chord,tick);
  const full = at(0);
  assert.deepEqual(Array.from(full,n=>n.pitch),[49,55,61,68,62,47,78]);
  assert.equal(strings(full),'5431251');
  assert.deepEqual(Array.from(at(15),n=>[n.pitch,n.beat]),Array.from(full.slice(2),n=>[n.pitch,n.beat-1.25]));
  assert.equal(at(6)[0].beat,.5); // don't quantise a selected rest away
  assert.equal(at(42).length,0);
  assert.throws(()=>A.barNotes(bars[2],0,90,chord),/BadChord/);
  assert.equal(A.barNotes(read('[N.C.]').bars[0],0,90,chord).length,0);
  const quick=read('[G|6/8;0:↓,2:·,4:品1.12,6:·,12:·]').bars[0];
  assert.equal(strings(A.barNotes(quick,0,300,chord,2)),'1');
  const split=read('[BadChord:2][C:2]').bars[0];
  assert.ok(A.barNotes(split,0,90,chord,24).length>0);
});

test('bar preview excludes earlier attacks in split chords and handles compound meter and single notes', () => {
  for (const [src,id] of [['[C:3][G:3][Am:2]',24],['[@E4:1][@R:1][@A3:2][D]',2],
    ['[Am][G/B]',13],['[G][Em]',29],['[Em][C]',9],['[F][C]',17]]) {
    const {track,bars} = read(src,id);
    const notes = track.items.flatMap(it=>Array.from(sound(it,3),n=>({...n,beat:it.beat+n.beat})));
    for (const bar of bars) for (const cell of bar.cells) {
      const start=bar.beat+cell.tick/T.TICKS;
      const expected=notes.filter(n=>n.beat>=start-1e-8 && n.beat<bar.beat+bar.duration-1e-8);
      const actual=A.barNotes(bar,3,90,chord,cell.tick);
      assert.equal(actual.length,expected.length,src+' @ '+start);
      actual.forEach((n,i)=>{
        assert.equal(n.pitch,expected[i].pitch);
        assert.equal(n.string,expected[i].string);
        assert.ok(Math.abs(n.beat+start-expected[i].beat)<1e-8);
        assert.ok(n.duration>0 && start+n.beat+n.duration<=bar.beat+bar.duration+1e-8);
      });
    }
  }
});

// These checks deliberately change the dictionary after saving the score.
// Saved definitions must also cover a chord change inside an extended token,
// a retired section name, custom fingerings, capo, rests and a swing preset.
test('an arrangement keeps its notes and lyric positions when the catalogue changes', () => {
  const text = '[C]风吹 [G/B]树梢  \n[C|4/4;0:↓54321.1=3,6:↑123,12:Am>拨51,18:品2.13,24:·,36:品1.0]手写\n' +
    '{start_of_chorus: 副歌}\n{rhythm: 6/8 · 指弹分解}\n[Am]月光[@C4:1]🎵[@R:1]';
  const original = A.music(null,chord);
  function render(settings) {
    const score=A.parse(text);
    const track=A.timeline(score,settings.byId(9),settings.byName);
    return JSON.stringify(track.items.map(item=>[item.text,item.beat,item.duration,
      A.notesFor(item,item.single?null:settings.chord(item.chord).strings,3,67,settings.chord)]));
  }
  const before=render(original);
  const copy=JSON.parse(JSON.stringify(original.capture(9,A.parse(text).sections)));
  assert.deepEqual(Object.keys(copy.chords).sort(),['Am','C','G/B']);
  assert.deepEqual(copy.presets.map(p=>p.id),[9,13]);
  const later=A.music(copy,n=>chord(n==='D'?'D':'Em'));
  assert.equal(render(later),before);
  assert.equal(later.chord('D').name,'D');
  assert.equal(later.byName('6/8 · 指弹分解').id,13);
  const missing=copy.presets[0];
  missing.id=808;
  const revived=A.music(copy,chord).byId('808');
  assert.equal(revived.signature,'4/4');
  assert.deepEqual(Array.from(revived.steps,s=>T.ticks(s.beat)),[0,8,12,20,24,32,36,44]);
  const personal=R.custom('4/4','我的指弹','低123双321');
  assert.equal(later.byId(personal.id).symbols,personal.symbols);
  assert.deepEqual(JSON.parse(JSON.stringify(later.capture(9,A.parse(text).sections))),
    JSON.parse(JSON.stringify(original.capture(9,A.parse(text).sections))));
});

test('saved presets round-trip every published ID without changing the written score', () => {
  for (let id=0;id<=40;id++) {
    const p=R.byId(id);
    assert.equal(p.id,id);
    const pin=JSON.parse(JSON.stringify(R.pin(p)));
    assert.equal(R.fromPin(pin),p);
    const different=R.fromPin({...pin,symbols:'1'.repeat(pin.symbols.length)});
    assert.equal(different.id,id);
    assert.equal(different.steps[0].symbol,'1');
    assert.equal(R.fromPin({...pin,ticks:[1000]}),null);
  }
});

// Frozen from f84169b. This catches changes that comparing two passes
// through the *current* parser and note generator would miss.
test('pre-snapshot arrangements retain their original pitches, string order and lyric timing', () => {
  const src='[C:2]明[G/B:2]天  [G|4/4;0:↓6543,6:·,12:↑123,18:·,24:Am>拨521.1=5,36:品6.0]和你\n'+
    '[@F#4:1]唱[@R:1][@A3:2]歌';
  const score=A.parse(src), legacy=A.music(null,chord);
  const restored=A.music(legacy.capture(24,score.sections),chord);
  for (const music of [legacy,restored]) {
    const track=A.timeline(A.parse(src),music.byId(24),music.byName);
    const heard=Array.from(track.items,it=>[
      it.text,it.beat,it.duration,
      ...Array.from(A.notesFor(it,it.single?null:music.chord(it.chord).strings,2,71,music.chord),n=>n.pitch+'/'+n.string)
    ]);
    assert.deepEqual(heard,[
      ['明',0,2,'50/5','57/3','62/2','57/3'],
      ['天  ',2,2,'69/1','57/3','61/2','57/3'],
      ['和你',4,4,'45/6','49/5','52/4','57/3','69/1','61/2','57/3','47/5','62/2','71/1','42/6'],
      ['唱',8,1,'68/0'],['',9,1],['歌',10,2,'59/0']
    ]);
  }
});
test('splitting, merging and triplets only change the selected interval of a four beat measure',()=>{
  const original='[C|4/4;0:↓54,12:品2.3,24:拨31.1=4,36:↑12]词[G]句';
  let text=original;
  function edit(tick,operation) {
    const bar=read(text).bars[0];
    const c=bar.cells.find(s=>s.tick===tick);
    const result=T.timing(bar,c,operation);
    assert.ok(!result.error,result.error);
    text=patch(text,bar,result.cells);
    assert.equal(read(text).track.beats,8);
    assert.ok(text.endsWith(']词[G]句'));
    return result;
  }
  edit(12,'split');
  assert.ok(text.includes('12:品2.3,18:品2.3,24:拨31.1=4'));
  edit(12,'merge');
  assert.equal(text,original);
  edit(24,'third');
  assert.ok(text.includes('24:拨31.1=4,28:拨31.1=4,32:拨31.1=4,36:↑12'));
  const {bars}=read(text);
  assert.equal(T.span(bars[0],bars[0].cells[2]),4);
  assert.equal(T.beatLabel(4),'1/3');
  assert.equal(T.beatLabel(6),'1/2');
  assert.equal(T.beatLabel(18),'1 又 1/2');
  assert.equal(edit(24,12).removed.length,2);
  assert.equal(text,original);
  edit(0,9);
  assert.match(text,/0:↓54,9:·,12:品2\.3/);
  assert.ok(T.timing(bars[0],bars[0].cells.at(-1),18).error);
  assert.ok(T.timing(bars[0],bars[0].cells.at(-1),'merge').error);
});
test('4/4 accepts 8, 12 or 16 attacks, varying divisions and intentional gaps',()=>{
  for(const divisions of [1,2,3,4]) {
    const src='[G]第[C]二';
    const {bars}=read(src);
    const cells=T.subdivide(bars[0],divisions).map(c=>({...c,action:{symbol:'↓',strings:[6,3]}}));
    const updated=read(patch(src,bars[0],cells));
    const notes=sound(updated.track.items[0]).filter(n=>n.string===6);
    assert.equal(notes.length,4*divisions);
    assert.equal(updated.bars[1].beat,4);
    notes.forEach((note,i)=>assert.equal(note.beat,i/divisions));
    assert.equal(updated.track.items[0].text,'第');
  }
  const src='[C|4/4;0:低,6:·,12:拨2,18:·,24:↑,36:双]';
  const first=read(src).bars[0], pair=T.timing(first,first.cells[0],'pair');
  assert.match(patch(src,first,pair.cells),/0:低,6:拨2,12:·,18:·,24:↑,36:双/);
  const crowded=read('[C|4/4;0:低,4:2,8:3,12:↑]').bars[0];
  assert.ok(T.timing(crowded,crowded.cells[0],'pair').error);
});
test('two strums in a half beat preserve later onsets, chords, lyrics and string choices',()=>{
  const text='[G|4/4;0:↓654,6:↑12,12:低,24:C>双,36:↓]词[D]句';
  const bar=read(text).bars[0], result=T.timing(bar,bar.cells[0],'halfPair');
  assert.ok(result.cells);
  const next=read(patch(text,bar,result.cells));
  assert.equal(next.track.beats,8);
  assert.equal(next.track.items.map(it=>it.text).join(''),'词句');
  const edited=next.bars[0];
  assert.equal(edited.cells.map(c=>c.tick).join(),'0,3,6,12,24,36');
  assert.equal(edited.cells.map(c=>c.action.symbol).join(''),'↓↑·低双↓');
  assert.equal(edited.cells[0].strings.join(''),'654');
  assert.equal(edited.cells[1].strings.join(''),'12');
  assert.equal(edited.cells.find(c=>c.tick===24).name,'C');
  assert.match(T.timing(edited,edited.cells[0],'halfPair').error,/四分之一/);
  const change=read('[G|4/4;0:↓,6:C>↑,12:低]').bars[0];
  assert.match(T.timing(change,change.cells[0],'halfPair').error,/同一个和弦/);
  const late=read('[G|4/4;0:低,42:↓,45:↑]').bars[0];
  assert.ok(T.timing(late,late.cells[1],'pair').error);
});

test('the eight-beat preset cycles through both bars on the page, on playback and after a local save',()=>{
  const src='[G]甲[C]乙[Em]丙[Am]丁', pattern=R.byId(41);
  const initial=read(src,41);
  const music=A.music(null,chord).capture(41,A.parse(src).sections);
  const saved=A.music(JSON.parse(JSON.stringify(music)),chord).byId(41);
  assert.equal(saved,pattern);
  const bars=read(src).bars;
  const result=read(T.replace(src,T.rangePatches(T.rhythmRange(bars,1,4,'4/4'),saved)));
  assert.equal(result.track.items.map(i=>i.text).join(''),'甲乙丙丁');
  for (const arrangement of [initial,result]) {
    assert.equal(arrangement.track.beats,16);
    for (const [i,bar] of arrangement.bars.entries()) {
      assert.equal(Editor.rhythmName(bar,arrangement.bars),pattern.title+' '+(i%2+1)+'/2');
      assert.ok(R.sameSteps(R.capture(bar),pattern.frames[i%2]));
      assert.equal(sound(bar.items[0]).filter(n=>Number.isInteger(n.beat*2)).map(n=>n.beat).join(),i%2?'0,2,3,3.5':'0');
    }
  }
  assert.doesNotMatch(Editor.rhythmName(result.bars[0],[result.bars[0]]),/1\/2$/);
});

test('a mid-bar chord marker during the long first strum never creates a sixth attack',()=>{
  const pattern=R.byId(41);
  const custom=R.sequence('4/4','八拍练习',pattern.frames);
  const text='[G:2]甲[C:2]乙[D:2]丙[Am:2]丁';
  const source=read(text);
  const applied=read(T.replace(text,T.rhythmPatches(source.bars,pattern.frames)));
  for (const take of [read(text,pattern.id),read(text,custom.id),applied]) {
    const onsets=take.track.items.flatMap(it=>sound(it).filter(n=>Number.isInteger(n.beat*2)).map(n=>it.beat+n.beat));
    assert.deepEqual(Array.from(onsets),[0,4,6,7,7.5]);
    assert.equal(take.track.items.map(i=>i.text).join(''),'甲乙丙丁');
    assert.equal(take.track.items.map(i=>i.beat).join(),'0,2,4,6');
  }
});

test('adjacent single notes may occupy two eighths or merge, but lyrics and chord boundaries are protected',()=>{
  const source='[@C4][@E4][G:2]字末';
  const before=read(source).bars[0];
  const compressed=T.timing(before,before.cells[0],'pair');
  const text=T.replace(source,compressed.direct());
  assert.ok(text.endsWith('][G:2]字末'));
  const bar=read(text).bars[0];
  assert.equal(bar.duration,4);
  assert.equal(bar.cells[1].tick,6);
  assert.equal(bar.cells[2].tick,12);
  assert.equal(bar.cells[2].action.symbol,'·');
  const ns=sound(bar.items[0]);
  assert.equal(ns.map(n=>n.pitch).join(','),'60,64');
  assert.equal(ns.map(n=>n.beat).join(','),'0,0.5');
  const halves='[@C4:0.5][@E4:0.5][G:3]词';
  const b=read(halves).bars[0], result=T.timing(b,b.cells[0],'merge');
  const tighter=T.timing(b,b.cells[0],'halfPair');
  const fast=read(T.replace(halves,tighter.direct()));
  assert.equal(fast.track.beats,4);
  assert.equal(sound(fast.track.items[0]).map(n=>n.pitch).join(),'60,64');
  assert.equal(sound(fast.track.items[0]).map(n=>n.beat).join(),'0,0.25');
  assert.equal(fast.track.items[1].beat,1);
  assert.equal(fast.track.items[1].text,'词');
  const phrase=read('[@C4:0.5]甲[@E4:0.5]乙[G:3]词').bars[0];
  assert.ok(T.timing(phrase,phrase.cells[0],'halfPair').error);
  assert.equal(result.removed.length,1);
  for(const i of [0,1]) {
    const updated=read(T.replace(halves,result.direct(b.cells[i].action)));
    assert.equal(updated.track.items[1].beat,1);
    assert.equal(updated.track.items[1].text,'词');
    assert.equal(sound(updated.track.items[0])[0].pitch,[60,64][i]);
  }
  for(const src of ['[@C4:0.5]词[@E4:0.5]','[@C4:0.5][@E4:0.5]词','[C:0.5][G:0.5]','[C|4/4;0:低,6:G>交,24:低]']) {
    const b=read(src).bars[0];
    assert.ok(T.timing(b,b.cells[0],'merge').error,src);
  }
  const withLyric=read('[@C4]我[@E4]你').bars[0];
  assert.ok(T.timing(withLyric,withLyric.cells[0],'pair').error);
});
test('apply a repeated rhythm across sections without moving lyrics, chords or pickups',()=>{
  const src='{sov: 引入}\n[D:1.5]\n{sov: 主歌}\n[G]甲[Bm7]乙[C:2]丙[D:2]丁\n'+
    '{soc: 副歌}\n{rhythm: 4/4 · 5321 循环}\n[Em]戊[G]己[C]庚[D]辛\n{sob: 尾奏}\n[G:1]尾';
  const old=read(src,18);
  const plan=T.rhythmRange(old.bars,3,7,'4/4');
  assert.deepEqual(Array.from(plan.targets,b=>b.index),[2,3,4,5,6]);
  const changes=T.rangePatches(plan,R.byId(20));
  const text=T.replace(src,changes),next=read(text,18);
  assert.equal(changes.length,6);
  assert.ok(text.startsWith(src.slice(0,src.indexOf('[Bm7]'))));
  assert.ok(text.endsWith(src.slice(src.indexOf('[D]辛'))));
  assert.equal(next.track.beats,old.track.beats);
  assert.deepEqual(next.track.items.map(i=>[i.chord,i.beat,i.duration,i.text,i.section]),
    old.track.items.map(i=>[i.chord,i.beat,i.duration,i.text,i.section]));
  for (const i of [0,1,7,8]) assert.deepEqual(next.bars[i].cells.map(c=>c.action),old.bars[i].cells.map(c=>c.action));
  for (const b of next.bars.slice(2,7)) assert.equal(b.cells.map(c=>c.action.symbol).join(''),'↓·↓↑↓·↓↑');
  assert.equal(next.bars[3].cells.find(c=>c.tick===24).name,'D');
});
test('range skips incompatible meters and free notes, protects chosen frets until explicitly included',()=>{
  const src='[C|4/4;0:品2.5,6:·,15:G>拨32.3=3,24:交]甲[Am]乙[@E4:2]丙[@R:2]丁'+
    '[N.C.|4/4;0:品1.3,12:品4.5]戊[F:2]己[@A4:2]庚\n{soc: 三拍}\n{rhythm: 3/4 · 532123}\n[D]辛\n{sov: 尾声}\n[G:1]尾';
  const before=read(src);
  const plan=T.rhythmRange(before.bars,1,7,'4/4');
  assert.equal(plan.otherMeter,1);
  assert.equal(plan.pinnedBars,1);
  assert.equal(plan.noChord,2);
  assert.deepEqual(Array.from(plan.targets,b=>b.index),[1,4,6]);
  const text=T.replace(src,T.rangePatches(plan,R.byId(26)));
  for(const chunk of [src.split('[Am]')[0],'[@E4:2]丙[@R:2]丁[N.C.|4/4;0:品1.3,12:品4.5]戊','[@A4:2]庚','[D]辛']) assert.ok(text.includes(chunk),chunk);
  assert.equal(read(text).track.beats,before.track.beats);
  const overwritten=T.replace(src,T.rangePatches(T.rhythmRange(before.bars,1,7,'4/4',false),R.byId(26)));
  assert.ok(!overwritten.includes('品2.5'));
  assert.ok(overwritten.includes('15:G>·'));
  assert.ok(overwritten.includes('[N.C.|4/4;0:品1.3,12:品4.5]戊'));
  assert.equal(read(overwritten).track.beats,before.track.beats);
  assert.deepEqual(read(overwritten).bars.at(-1).cells.map(c=>c.tick).join(),'0,6');
});
test('range applies a two-bar pattern cyclically and merges both halves of a shared token',()=>{
  const pair=R.sequence('4/4','轻重交替',[R.byId(26).steps,R.byId(20).steps]);
  const src='[D]开[Em:2]春[Am:4]天[G:2]了[F]好[C]吗[Am]尾[D]停';
  const old=read(src),plan=T.rhythmRange(old.bars,2,6,'4/4');
  const changes=T.rangePatches(plan,pair);
  assert.equal(changes.length,new Set(changes.map(c=>c.start)).size);
  const result=read(T.replace(src,changes));
  assert.equal(result.track.items.map(i=>i.text).join(''),'开春天了好吗尾停');
  assert.equal(result.track.beats,old.track.beats);
  for (let i=1;i<6;i++) assert.equal(result.bars[i].cells.map(c=>c.action.symbol).join(''),i%2?'低321低321':'↓·↓↑↓·↓↑');
  assert.deepEqual(sound(result.track.items.at(-1)),sound(old.track.items.at(-1)));
});
test('a protected middle measure still shares one token with both editable ends in 2/4',()=>{
  const src='[C:1]甲[G:4|2/4;0:低,12:品2.5,18:·,24:拨32,36:↓]乙[D:1]丙';
  const old=read(src,30);
  const range=T.rhythmRange(old.bars,1,3,'2/4');
  assert.deepEqual(Array.from(range.targets,b=>b.index),[0,2]);
  const changes=T.rangePatches(range,R.byId(31));
  assert.equal(changes.length,3);
  assert.equal(new Set(changes.map(c=>c.start)).size,3);
  const next=read(T.replace(src,changes),30);
  assert.equal(next.track.beats,old.track.beats);
  assert.equal(next.track.items.map(i=>i.text).join(''),'甲乙丙');
  assert.deepEqual(next.bars[1].cells.map(c=>c.action),old.bars[1].cells.map(c=>c.action));
  for (const i of [0,2]) assert.equal(next.bars[i].cells.map(c=>c.action.symbol).join(''),'低321');
});
test('part of a chord outside the range keeps its adapted bass when a pattern uses a muted string',()=>{
  const src='[G:2]前[D:4]跨[C:2]后';
  const pattern=R.sequence('4/4','选六弦',[[0,1,2,3].map(beat=>({beat,symbol:'拨',strings:[6]}))]);
  const line=text=>A.timeline(A.parse(text),pattern);
  const old=line(src), bars=T.tracks(old.items,chord);
  for (const i of [0,1]) {
    const plan=T.rhythmRange(bars,i+1,i+1,'4/4');
    const next=line(T.replace(src,T.rangePatches(plan,R.byId(20))));
    const outside=it=>sound(it).filter(n=>Math.floor((it.beat+n.beat)/4)!==i).map(n=>[n.beat,n.string,n.pitch]);
    assert.equal(outside(old.items[1]).length,2);
    assert.deepEqual(outside(next.items[1]),outside(old.items[1]));
  }
});
test('range cannot write outside the score or accidentally choose another meter',()=>{
  const {bars}=read('[C][G][Am]');
  for(const [a,b] of [[0,2],[1,4],[2,1],[2.5,3],[NaN,2],[1,Infinity]]) assert.throws(()=>T.rhythmRange(bars,a,b,'4/4'));
  assert.throws(()=>T.rangePatches(T.rhythmRange(bars,1,3,'4/4'),R.byId(12)));
  assert.equal(T.rangePatches(T.rhythmRange(bars,1,3,'6/8'),R.byId(13)).length,0);
});

test('two-bar patterns restart with each section and preserve chord, lyric and timing across bar lines',()=>{
  const a='[G|4/4;0:↓654.6=7,4:拨2,8:低,12:·,24:↑21,36:品1.9]乐[C|4/4;0:双,3:2,6:3,12:·,30:捏]句';
  const pair=R.sequence('4/4','两小节',read(a).bars.map(R.capture));
  assert.ok(pair);
  assert.equal(pair.frames.length,2);
  assert.doesNotMatch(pair.id,/\.|品|乐|句|G>|C>/);
  const source='[Em:2]春[Am:4]天[G:2]了[D]';
  const bars=read(source).bars;
  const changes=T.rhythmPatches(bars.slice(0,2),pair.frames);
  assert.equal(changes.length,3);
  const next=read(T.replace(source,changes));
  assert.equal(next.track.beats,12);
  assert.equal(next.track.items.map(it=>it.chord).join(),'Em,Am,G,D');
  assert.equal(next.track.items.map(it=>it.text).join(),'春,天,了,');
  assert.equal(next.track.items.map(it=>it.beat).join(),'0,2,6,8');
  assert.equal(next.bars[0].cells[0].strings.join(''),'654');
  assert.equal(next.bars[1].cells[0].action.symbol,'双');
  assert.ok(next.bars[1].cells.some(c=>c.tick===24 && c.change && c.name==='G'));
  assert.equal(next.bars[2].items[0].tab,undefined);
  assert.throws(()=>T.rhythmPatches([bars[0],bars[2]],pair.frames));
  const repeated=read('[D][C][Am]\n{soc: B}\n[Em][Am]',pair.id);
  assert.equal(repeated.bars.map(b=>b.cells[0].action.symbol).join(),'↓,双,↓,↓,双');
  for(const bar of repeated.bars){
    const notes=sound(bar.items[0]);
    const head=bar.cells[0].strings;
    assert.equal(strings(notes.slice(0,head.length)),head.join(''));
    assert.equal(T.ticks(notes[head.length].beat),bar.cells[1].tick);
  }
  assert.equal(A.chordBars('C',pair,chord,0,80).length,2);
  assert.equal(A.chordBars('C G Am',pair,chord,0,80).length,4);
});
test('explicit silent slots stay silent at a short chord change and use new playable bass strings',()=>{
  const p=R.sequence('4/4','短和弦',[[{beat:0,symbol:'拨',strings:[6]},{beat:1,symbol:'·'},{beat:2,symbol:'拨',strings:[6]}]]);
  const {track,bars}=read('[C:1][Am:1][D:2]',p.id);
  assert.equal(sound(track.items[1]).length,0);
  assert.equal(sound(track.items[0])[0].string,5);
  assert.equal(sound(track.items[2])[0].string,4);
  assert.equal(bars[0].cells.map(c=>c.strings.join('')).join(),'5,,4');
  assert.equal(bars[0].duration,4);
});
