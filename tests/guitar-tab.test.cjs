'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const modules = ['guitar-rhythms','guitar-parts','guitar-tab','guitar-arranger'];
const source = modules.map(name => fs.readFileSync(path.join(__dirname,'..',name+'.js'),'utf8')).join('\n');
const html = fs.readFileSync(path.join(__dirname,'..','guitar.html'),'utf8');
const known = vm.runInNewContext(html.match(/var CHORD_DEFS = \{[^]*?\n\};/)[0]+'\nCHORD_DEFS');
const {R,P,T,A} = vm.runInNewContext(source+'\n({R:GuitarRhythms,P:GuitarParts,T:GuitarTab,A:GuitarArranger})');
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
