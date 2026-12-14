'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const project=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(project,file),'utf8');
const context=vm.createContext({});
for (const name of ['examples','parts','rhythms','tab','arranger','library']) {
  const file='guitar-'+name+'.js';
  vm.runInContext(read(file),context,{filename:file});
}
const {GuitarExamples,GuitarParts,GuitarArranger,GuitarTab,GuitarLibrary}=
  vm.runInContext('({GuitarExamples,GuitarParts,GuitarArranger,GuitarTab,GuitarLibrary})',context);
const example=GuitarExamples.find(item=>item.slug==='tiantang-1');
const {sheet,slug}=example;
const html=read('guitar-examples/'+slug+'.html');
const coords=JSON.parse(html.match(/id="coordinates">([\s\S]*?)<\/script>/)[1]);
const music=GuitarArranger.music(sheet.music,()=>assert.fail('Missing pinned chord'));
const score=GuitarArranger.parse(sheet.content);
const timeline=GuitarArranger.timeline(score,music.byId(sheet.pattern),music.byName);
const bars=GuitarTab.tracks(timeline.items,music.chord);

test('the public transcription and the editable example identify the same score',()=>{
  assert.equal(sheet.title,'天堂办事处1-插曲');
  assert.ok(html.includes('<h1>'+sheet.title+'</h1>'));
  const links=Array.from(html.matchAll(/href="\.\.\/guitar\.html[^"#]*(#[^"]+)"/g),m=>m[1]);
  assert.ok(links.includes('#arrange/'+slug));
  assert.ok(links.includes('#transcribe'));
  assert.equal(sheet.key,'Ab');
  assert.equal(sheet.shapeKey,'G');
  assert.equal(Number(sheet.capo),1);
  assert.equal(Number(sheet.tempo),70);
  assert.equal(sheet.lead,undefined);
  for(const variant of ['','-slow']){
    assert.ok(fs.statSync(path.join(project,'guitar-examples',slug+variant+'.mp3')).size>0);
  }
  assert.equal(bars.length,18);
  assert.equal(timeline.beats,66.5);
  assert.equal(bars[0].duration,1.5);
  assert.equal(bars.at(-1).duration,1);
  assert.equal(bars.reduce((n,b)=>n+GuitarArranger.barNotes(b,1,70,music.chord).length,0),224);
});

test('the printed positions and playable frets agree with the editor on every attack and rest',()=>{
  const hits=Array.from(html.matchAll(/<g data-at="([\d.]+)" data-kind="fret" data-bar="(\d+)" aria-label="([^"]+)"/g));
  let hit=0;
  for(const bar of bars){
    const time=coords.bars[bar.index];
    assert.equal(time.beat,bar.beat);
    assert.equal(time.duration,bar.duration);
    assert.equal(time.changes[0].name,bar.cells[0].name);
    for(const cell of bar.cells){
      const [,at,n,label]=hits[hit++];
      assert.equal(Number(n),bar.index);
      assert.equal(Number(at),bar.beat+cell.tick/GuitarTab.TICKS);
      const notes=cell.strings.map(s=>s+'弦'+GuitarParts.fretFor(cell.action,s,cell.shape)+'品');
      assert.equal(label.split(' · ').at(-1),notes.join(' ')||'延续');
    }
    if(bar.index>=9&&bar.index<17)assert.equal(bar.cells.map(c=>c.action.symbol).join(''),'↓···↓·↓↑');
  }
  assert.equal(hit,hits.length);
  const lyric=sheet.content.replace(/\[[^\]]+\]|\{[^}]+\}|\s/g,'');
  assert.equal(lyric.length,131);
  const displayed=Array.from(html.matchAll(/data-kind="vocal"[^>]+aria-label="主唱 · (\S+)  /g),m=>m[1]);
  assert.equal(displayed.filter(word=>word!=='休止'&&word!=='延音').join(''),lyric);
});

test('saving an example as a draft keeps an existing same-id import and the public source untouched',async()=>{
  const personal={...sheet,content:'[G]我的版本'};
  const store=new Map([[GuitarLibrary.key,JSON.stringify({[sheet.id]:personal})]]);
  const host={localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}};
  const library=GuitarLibrary.open(host,{connectCopies:async()=>null});
  await library.ready;
  const edited=library.save({...sheet,id:null,content:'[D]新编曲'},null);
  assert.ok(edited && !edited.conflict);
  assert.notEqual(edited.saved.id,sheet.id);
  assert.equal(library.all()[sheet.id].content,personal.content);
  assert.equal(Object.keys(library.all()).length,2);
  assert.equal(sheet.content.startsWith('{sov: 引入}'),true);
});
