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

function chooseIntro(text,choice,allowPickup=true){
  const plan=GuitarArranger.introChoices(text,allowPickup);
  assert.ok(plan?.[choice],'missing opening '+choice);
  return GuitarTab.replace(text,plan[choice]);
}

test('both four-bar openings keep the public arrangement and its original pickup recoverable',()=>{
  assert.equal(example.intro,true);
  const original=sheet.content, base=original.slice(original.indexOf('{sov: 主歌}'));
  const upper=chooseIntro(original,'upper');
  const low=chooseIntro(upper,'low');
  assert.equal(chooseIntro(low,'upper'),upper);
  assert.equal(chooseIntro(low,'pickup'),original);
  assert.equal(chooseIntro(upper,'pickup'),original);
  assert.equal(chooseIntro(original,'low'),low);
  assert.equal(GuitarArranger.introChoices(original),null);
  for(const [text,max] of [[low,4],[upper,7]]){
    const part=GuitarArranger.timeline(GuitarArranger.parse(text),music.byId(sheet.pattern),music.byName);
    const measures=GuitarTab.tracks(part.items,music.chord);
    assert.equal(measures.length,21);
    assert.equal(part.beats,81);
    assert.equal(measures[4].beat,16);
    assert.equal(text.slice(text.indexOf('{sov: 主歌}')),base);
    const intro=measures.slice(0,4);
    const frets=intro.flatMap(bar=>bar.cells.flatMap(c=>c.strings.map(s=>GuitarParts.fretFor(c.action,s,c.shape))));
    assert.equal(Math.max(...frets),max);
    const notes=bar=>GuitarArranger.barNotes(bar,1,70,music.chord);
    assert.ok(intro.every(b=>b.duration===4 && notes(b).length>0));
    assert.equal(notes(intro.at(-1)).filter(n=>n.strum&&n.gentle).length,4);
    assert.equal(JSON.stringify(measures.slice(4).map(notes)),JSON.stringify(bars.slice(1).map(notes)));
  }
  assert.equal(sheet.content,original);
});

test('changing the intro fingering leaves typed lyrics and custom measures alone',()=>{
  const low=chooseIntro(sheet.content,'low');
  const custom=low.replace('拨62.2=3','拨62.2=2').replace(']\n[D|',']前奏歌词\n[D|');
  const result=chooseIntro(custom,'upper',false);
  assert.ok(result.includes('拨62.2=2'));
  assert.ok(result.includes('前奏歌词'));
  assert.equal(chooseIntro(result,'low',false),custom);
  assert.equal(GuitarArranger.introChoices(custom,true).pickup,undefined);
  assert.equal(GuitarArranger.introChoices(low,false).pickup,undefined);
  assert.equal(GuitarArranger.introChoices(low.replace('品4.4','品4.2'),true),null);
  assert.equal(GuitarArranger.introChoices(low.replace('前奏','主歌'),true),null);
  assert.equal(GuitarArranger.introChoices(sheet.content.replace('[D:1.5]','[D:1.5]手改歌词'),true),null);
  assert.equal(GuitarArranger.introChoices('',true),null);
});
