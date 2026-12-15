// Run with node --test tests/guitar-rhythms.test.cjs (no dependencies).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const store = new Map();
  const files = ['guitar-rhythms.js','guitar-parts.js','guitar-tab.js','guitar-arranger.js','hourai-score.js'];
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

test('five strums can end in one quarter or one eighth without changing BPM',()=>{
  const expected=[
    [41,[0,48,72,84,90],[48,24,12,6,6]],
    [42,[0,24,36,42,45],[24,12,6,3,3]],
    [43,[0,12,24,36,42],[12,12,12,6,6]]
  ];
  for (const [id,times,lengths] of expected) {
    const p=R.byId(id);
    assert.equal(p.meter,4);
    assert.equal(R.frames(p).length,id===41?2:1);
    const spans=R.frames(p).flatMap(steps=>R.durations(steps,p.signature));
    assert.deepEqual(Array.from(spans,s=>s.ticks),lengths);
    assert.equal(spans.map(s=>s.label).join(''),'下下下下上');
    for (const bpm of [55,70,120,180]) {
      const bars=arr.chordBars('G',p,name=>({strings:scoreShapes[name]}),0,bpm);
      assert.equal(bars.length,R.frames(p).length);
      // Only the first string marks a stroke. The rest follow with a natural spread.
      const strokes=bars.flatMap((bar,i)=>bar.notes.filter(n=>n.string===(n.up?1:6)).map(n=>[n,48*i+12*n.beat]));
      assert.deepEqual(Array.from(strokes,([,tick])=>tick),times);
      assert.equal(strokes.map(([n])=>n.string).join(''),'66661');
    }
  }
  assert.match(R.timingText(R.byId(41)),/下 4拍 ｜ 下 2拍  下 1拍  下 ½拍  上 ½拍/);
  assert.match(R.timingText(R.byId(42)),/下 ¼拍  上 ¼拍$/);
});

test('scaling preserves the picking hand, positions and meter or rejects an inexact attack',()=>{
  const scaled=(id,factor)=>R.scaleTime('4/4',R.frames(R.byId(id)),factor);
  for (const [normal,fast] of [[41,42],[18,44],[2,45],[19,46]]) {
    const short=scaled(normal,.5);
    assert.equal(short.length,1);
    assert.ok(R.sameSteps(short[0],R.byId(fast).steps));
    const long=scaled(fast,2);
    assert.equal(long.length,2);
    long.forEach((steps,i)=>assert.ok(R.sameSteps(steps,R.stepsAt(R.byId(normal),i))));
  }
  assert.throws(()=>scaled(41,2),/两小节/);
  assert.throws(()=>scaled(42,.5),/已保留原节奏/);
  const cycle=[[{beat:0,symbol:'↑',strings:[6,5,4],gentle:true},{beat:1.5,symbol:'拨',strings:[4,1]}]];
  const short=R.scaleTime('4/4',cycle,.5);
  const restored=R.scaleTime('4/4',short,2);
  assert.ok(restored.every(steps=>R.sameSteps(steps,cycle[0])));
  for (const pattern of [...R.list,R.byId(9),R.byId(16)]) {
    for (const steps of R.frames(pattern)) {
      const spans=R.durations(steps,pattern.signature);
      assert.ok(spans.every(s=>Number.isInteger(s.ticks) && s.ticks>0));
      assert.equal(spans.reduce((sum,s)=>sum+s.ticks,0),12*pattern.meter);
    }
  }
});

test('saved two-measure presets carry both grids even when the original definition is unavailable',()=>{
  const p=R.byId(41), pin=JSON.parse(JSON.stringify(R.pin(p)));
  assert.equal(R.fromPin(pin),p);
  assert.equal(pin.second.symbols,'↓···↓·↓↑');
  const copy=R.fromPin({...pin,id:9001});
  assert.ok(copy.legacy);
  assert.ok(copy.frames.every((steps,i)=>R.sameSteps(steps,p.frames[i])));
  assert.equal(R.fromPin({...pin,second:null}),null);
  assert.equal(R.fromPin({...pin,second:{...pin.second,ticks:[0,6,12,18,24,30,36,48]}}),null);
  for (let i=0;i<=40;i++) {
    const old=R.byId(i);
    assert.equal(R.fromPin(R.pin(old)),old);
    assert.ok(!Object.hasOwn(R.pin(old),'second'));
  }
  assert.equal(R.gridWarning([[0,9],[12]],[[0,6],[12]]),'移动 1 个弹奏点');
  assert.equal(R.gridWarning([[0,3,9],[6]],[[0,6],[6]]),'删去 1 个弹奏点，移动 1 个弹奏点');
  assert.equal(R.gridWarning([[0],[0,9]],[[0],[0,9]]),'');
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
        // Exact cycles have intentional gaps. A short chord inside a gap
        // must not manufacture an extra downstroke.
        if (p.frames && !R.hits(item.strokes)) assert.equal(notes.length,0);
        else assert.ok(notes.length,p.name);
        assert.ok(notes.every(n => n.beat>=0 && n.duration>0 &&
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

test('mixed subdivisions and two-bar cycles round-trip in backups without depending on the local library',()=>{
  const {R}=load(), other=load().R;
  const first=[{beat:0,symbol:'↓',strings:[6,5,4]},{beat:1,symbol:'2'},{beat:1.5,symbol:'品',strings:[1],fret:12},
    {beat:2,symbol:'拨',strings:[5,1],frets:{1:6}},{beat:7/3,symbol:'3'},{beat:8/3,symbol:'·'},{beat:3,symbol:'×'}];
  const second=[{beat:0,symbol:'·'},{beat:0.75,symbol:'↑'},{beat:1.25,symbol:'低'}];
  const p=R.sequence('4/4','错落',[first,second]);
  const single=R.sequence('4/4','错落一',[first]);
  assert.equal(R.divisionsOf(first,'4/4'),0);
  assert.equal(R.hits(p.frames.flat()),8);
  assert.equal(p.frames[0][2].symbol,'拨');
  assert.ok(!p.id.includes('.'));
  assert.ok(p.id.includes('~0:·,9:↑,15:低'));
  R.save(p);R.save(single);
  const data=JSON.parse(JSON.stringify(R.backup()));
  assert.equal(data.patterns[1].code,p.code);
  assert.equal(other.restore(data).added,2);
  assert.equal(other.restore(data).skipped,2);
  assert.equal(other.library()[1].id,p.id);
  assert.equal(R.byName(p.id).frames[0][4].beat,7/3);
  const changed=R.sequence('4/4','错落',[first,[{beat:0,symbol:'双'}]]);
  R.save(changed,p.id);
  assert.equal(R.restore(data).renamed,1);
  assert.equal(R.byId(p.id).id,p.id);
  R.save(null,changed.id);
  assert.equal(R.byId(changed.id).id,changed.id);
  assert.equal(R.stepsAt(p,101)[1].beat,0.75);
  assert.equal(R.stepsAt(p,102)[1].beat,1);
  assert.equal(R.sequence('4/4','不准确',[[{beat:0,symbol:'低'},{beat:0.13,symbol:'1'}]]),null);
  assert.equal(R.sequence('4/4','占三节',[first,second,first]),null);
  const saved=JSON.stringify(other.backup());
  data.patterns.push({signature:'4/4',title:'故障',code:'@0:低~0:拨77'});
  assert.throws(()=>other.restore(data));
  assert.equal(JSON.stringify(other.backup()),saved);
});
test('shared library changes do not write into personal storage or alter saved patterns',()=>{
  const {R}=load();
  const p=R.custom('4/4','节奏样本','↓·↓↑↓·↓↑');
  const other=R.sequence('4/4','节奏样本',[[{beat:0,symbol:'捏'},{beat:1.5,symbol:'2'}]]);
  R.save(p);
  assert.ok(R.loadCatalogue({version:1,revision:1,patterns:[other.id]}));
  assert.equal(R.shared()[0].group,'公共节奏');
  assert.equal(R.library()[0].id,p.id);
  assert.equal(R.backup().patterns.length,1);
  assert.throws(()=>R.loadCatalogue({version:1,revision:2,patterns:[p.id,other.id]}));
  assert.equal(R.revision(),1);
  assert.ok(!R.loadCatalogue({version:1,revision:0,patterns:[]}));
  assert.equal(R.shared().length,1);
  R.loadCatalogue({version:1,revision:2,patterns:[]});
  assert.equal(R.shared().length,0);
  assert.equal(R.byId(other.id).steps[1].beat,1.5);
  assert.equal(R.library()[0].id,p.id);
});
test('every existing rhythm can be captured with the same attacks and meter, including swing and compound time',()=>{
  const {R}=load();
  for(const p of R.list) {
    const saved=R.sequence(p.signature,'我的练习',R.frames(p));
    assert.ok(saved,p.name);
    assert.equal(saved.frames.length,R.frames(p).length);
    assert.ok(saved.frames.every((steps,i)=>R.sameSteps(steps,R.stepsAt(p,i))),p.name);
    assert.equal(saved.meter,p.meter);
    assert.ok(saved.frames.every((steps,i)=>R.sameSteps(steps,R.stepsAt(R.byId(saved.id),i))));
  }
});
