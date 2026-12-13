// Run with node --test tests/guitar-rhythms.test.cjs (no dependencies).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const store = new Map();
  const files = ['guitar-rhythms.js','guitar-parts.js','guitar-arranger.js','hourai-score.js'];
  const source = files.map(f => fs.readFileSync(path.join(__dirname,'..',f),'utf8')).join('\n');
  return vm.runInNewContext(source + '\n({R:GuitarRhythms, parts:GuitarParts, arr:GuitarArranger, arrangedBar, scoreShapes})', {
    localStorage:{getItem:key => store.get(key), setItem:(key,value) => store.set(key,value)}
  });
}
const {R,parts,arr,arrangedBar,scoreShapes} = load();
const strokeStrings = ns => Array.from(ns,n => n.string).join('');

test('menu identities, beat grids and existing drafts', () => {
  const ids = new Set(), symbols = new Set();
  for (const p of R.list) {
    assert.equal(R.byId(String(p.id)),p);
    assert.equal(R.byName(p.name),p);
    assert.ok(!ids.has(p.id) && !symbols.has(p.signature + p.symbols));
    ids.add(p.id);
    symbols.add(p.signature + p.symbols);
    assert.equal(p.steps.length,p.meter*p.divisions);
    assert.ok(p.steps.every((s,i) => s.beat === i/p.divisions && s.beat < p.meter));
    assert.equal(R.custom(p.signature,'测试',p.symbols).symbols,p.symbols);
  }
  for (let id=0;id<20;id++) assert.equal(R.byId(id).id,id);
  for (const id of [7,8,9,11,14,15,16]) assert.ok(!ids.has(id) && R.byId(id).legacy);
  assert.equal(R.byName('4/4 · 指弹分解').id,10);
  assert.equal(R.byName('3/4 · 指弹圆舞曲').id,12);
  assert.equal(R.byName('6/8 · 指弹分解').id,13);
  assert.equal(R.byId(9).steps[1].beat,2/3);
  assert.equal(R.byId(17).symbols,'↓···↓·↓↑↓↑↓·↓·↓↑');
  assert.equal(R.byId(18).symbols,'↓···↓·↓↑');
  assert.equal(R.byId(19).symbols,'↓··↓·↓↓↑');
});

test('Chinese pop TAB examples use sounding bass strings and simultaneous pinches', () => {
  const pluck = (id,key) => parts.patternNotes(R.byId(id),scoreShapes[key],0,90);
  assert.equal(strokeStrings(pluck(24,'C')),'53231323');
  assert.equal(strokeStrings(pluck(24,'G')),'63231323');
  assert.equal(strokeStrings(pluck(24,'Dm')),'43231323');
  const half = arr.timeline(arr.parse('[Em:2][C:2]'),R.byId(25));
  assert.equal(half.beats,4);
  assert.equal(half.items.map(item => strokeStrings(arr.notesFor(item,scoreShapes[item.chord],0,90))).join(''),'64235423');
  const resolve = key => scoreShapes[key] && {strings:scoreShapes[key]};
  const bars = arr.chordBars('Em:2 C:2 | G',R.byId(25),resolve,2,90);
  assert.equal(bars.length,2);
  assert.equal(strokeStrings(bars[0].notes),'64235423');
  assert.equal(bars[0].changes[1].beat,2);
  assert.equal(bars[0].changes[1].name,'C');
  assert.throws(()=>arr.chordBars('C X',R.byId(25),resolve,2,90));
  assert.equal(strokeStrings(pluck(29,'G')),'321321321321');
  assert.equal(strokeStrings(pluck(28,'F').filter(n=>n.beat===0)),'632');
  assert.equal(strokeStrings(pluck(38,'C').filter(n=>n.beat===0)),'521');
  assert.equal(strokeStrings(pluck(27,'C').filter(n=>n.beat===1)),'21');
  assert.equal(pluck(12,'C')[1].beat,1/2);
  assert.equal(pluck(13,'C')[1].beat,1/3);
  assert.ok(pluck(23,'C').filter(n=>n.muted).every(n=>n.duration<=.13));
  assert.ok(pluck(0,'C').some(n=>n.beat>=3 && n.trailingBeats===.5));
});

test('the Later score keeps the ten written strikes and clickable positions through both endings', () => {
  for (let bar=51;bar<=63;bar++) {
    const events = arrangedBar(bar);
    assert.deepEqual(Array.from(events,e=>e[0]),bar<53 ? [0,1,1.5,1.75,2,3,3.5,3.75] :
      [0,1,1.5,1.75,2,2.25,2.5,3,3.5,3.75]);
    assert.ok(events.every((e,i)=>e[2].length && (!i || e[1]>events[i-1][1])));
  }
  assert.equal(arrangedBar(62)[0][1],100);
  assert.equal(arrangedBar(63)[0][1],632);
});

test('all patterns stay in time and on playable strings, including short offbeat chord changes', () => {
  const patterns = [...R.list,...[7,8,9,11,14,15,16].map(R.byId), R.custom('6/8','慢拍','低3双3齐·交3捏34·')];
  const lengths = [.25,.5,1,1.5,2,3,4];
  for (const p of patterns) {
    for (const shape of [...Object.values(scoreShapes),parts.chord('C5',{}).strings]) {
      const base = parts.patternNotes(p,shape,0,90);
      const raised = parts.patternNotes(p,shape,3,90);
      assert.ok(base.length && base.every((n,i)=>shape[6-n.string]>=0 && raised[i].pitch===n.pitch+3));
    }
    for (const duration of lengths) for (const shift of lengths) {
      const item = arr.timeline(arr.parse('[@R:'+shift+'][C:'+duration+']'),p).items[1];
      for (const bpm of [20,90,300]) {
        const notes = arr.notesFor(item,scoreShapes.C,2,bpm);
        assert.ok(notes.length && notes.every(n => n.beat>=0 && n.duration>0 &&
          n.beat+n.duration<=duration+.00001 && Number.isFinite(n.pitch)),p.name);
        for (const {beat,symbol} of item.strokes) {
          if (symbol!=='·') assert.ok(notes.some(n=>n.beat===beat));
        }
      }
    }
  }
});

test('saved and exported rhythm snapshots survive edits, deletion and import on another machine', () => {
  const lib = load().R;
  const original = lib.custom('4/4','我的主歌','低3双3低3双3');
  const replacement = lib.custom('4/4','我的主歌','↓·↓↑·↑↓↑');
  lib.save(original);
  assert.throws(()=>lib.save(replacement));
  lib.save(replacement,original.id);
  assert.equal(lib.library()[0].symbols,replacement.symbols);
  lib.save(null,replacement.id);
  assert.equal(lib.library().length,0);
  const json = JSON.stringify({pattern:original.id, content:'[C]\n{soc}\n{rhythm: '+replacement.id+'}\n[F]'});
  const fresh = load(), tab = JSON.parse(json);
  const track = fresh.arr.timeline(fresh.arr.parse(tab.content),fresh.R.byId(tab.pattern));
  assert.equal(track.items[0].pattern.symbols,original.symbols);
  assert.equal(track.items[1].pattern.symbols,replacement.symbols);
  assert.equal(lib.custom('4/4','bad}','低3双3低3双3'),null);
  assert.equal(lib.custom('4/4','错误时值','低3双3'),null);
  assert.equal(lib.custom('4/4','错误动作','低3双3低3双?'),null);
});

test('library import is atomic, repeatable and preserves conflicting patterns', () => {
  const a = load().R, b = load().R;
  const original = a.custom('4/4','主歌','低3231323');
  const alternative = b.custom('4/4','主歌','低3212321');
  a.save(original);
  a.save(a.custom('6/8','主歌','低32123'));
  b.save(alternative);
  const data = JSON.parse(JSON.stringify(a.backup()));
  const first = b.restore(data);
  assert.equal(first.added,2);
  assert.equal(first.renamed,1);
  assert.equal(b.library().length,3);
  assert.equal(b.library().find(p=>p.name==='4/4 · 主歌').id,alternative.id);
  assert.equal(b.library().find(p=>p.name==='4/4 · 主歌 (2)').symbols,original.symbols);
  assert.equal(b.restore(data).skipped,2);
  const before = JSON.stringify(b.backup());
  for (const bad of [null,'',{}, {...data,version:2}, {...data,patterns:[null]},
    {...data,patterns:[{title:'新节奏',signature:'4/4',symbols:'低3231323'},{...data.patterns[0],symbols:'······'}]},
    {...data,patterns:[{...data.patterns[0],symbols:['invalid']}]}
  ]) {
    assert.throws(()=>b.restore(bad));
    assert.equal(JSON.stringify(b.backup()),before);
  }
});
