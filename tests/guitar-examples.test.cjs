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
vm.runInContext(read('guitar-examples/notation.js'),context);
const guide=vm.runInContext('GuitarGuide',context);
const layout=guide.arrange(example);
const svg=Array.from({length:Math.ceil(layout.bars.length/2)},(_,i)=>
  guide.row(layout,layout.bars.slice(i*2,i*2+2).map(b=>b.index))).join('\n');
const music=GuitarArranger.music(sheet.music,()=>assert.fail('Missing pinned chord'));
const score=GuitarArranger.parse(sheet.content);
const timeline=GuitarArranger.timeline(score,music.byId(sheet.pattern),music.byName);
const bars=GuitarTab.tracks(timeline.items,music.chord);

test('the public guide and editor share the full, playable four-bar intro and piano arrangement',()=>{
  assert.equal(sheet.title,'天堂办事处1-插曲');
  assert.ok(html.includes('<h1>'+sheet.title+'</h1>'));
  const links=Array.from(html.matchAll(/href="\.\.\/guitar\.html[^"#]*(#[^"]+)"/g),m=>m[1]);
  assert.ok(links.includes('#arrange/'+slug));
  assert.ok(links.includes('#transcribe'));
  for(const id of ['volp','mixp','volg','mixg','verse'])assert.ok(html.includes('id="'+id+'"'));
  assert.ok(html.includes('guitar-performance.js'));
  assert.ok(!read('guitar-examples/guide.js').includes('.mp3'));
  assert.equal(sheet.key,'Ab');
  assert.equal(sheet.shapeKey,'G');
  assert.equal(Number(sheet.capo),1);
  assert.equal(Number(sheet.tempo),70);
  assert.equal(sheet.pattern,2);
  assert.equal(sheet.lead.capo,1);
  assert.equal(sheet.lead.notes.length,144);
  for(const name of ['createdAt','updatedAt','listed'])assert.ok(!(name in sheet));
  assert.equal(bars.length,21);
  assert.equal(timeline.beats,84);
  assert.ok(bars.every(b=>b.duration===4));
  assert.equal(bars.reduce((n,b)=>n+GuitarArranger.barNotes(b,1,70,music.chord).length,0),305);
  assert.ok(bars.at(-1).cells[0].action.gentle);
  assert.ok(bars.at(-1).cells.slice(1).every(c=>!c.strings.length));
});

test('Ferry Lights keeps its fingerpicking, syncopation, piano and lyric cues in the editable score',()=>{
  const ferry=GuitarExamples.find(e=>e.slug==='ferry-lights');
  const {sheet:s,slug,tonic,cues}=ferry, page=read('guitar-examples/'+slug+'.html');
  assert.ok(ferry.original && page.includes('data-score="'+slug+'"') && page.includes('#arrange/'+slug));
  assert.equal(new Set(GuitarExamples.map(e=>e.sheet.id)).size,GuitarExamples.length);
  const m=GuitarArranger.music(s.music,()=>assert.fail('Missing pinned chord'));
  const track=GuitarArranger.timeline(GuitarArranger.parse(s.content),m.byId(s.pattern),m.byName);
  const view=guide.arrange(ferry);
  assert.deepEqual(Array.from(view.sections),['前奏','主歌','副歌','尾奏']);
  assert.equal(view.beats,96);
  assert.equal(view.bars.length,24);
  assert.equal(view.lead[0].beat*60/s.tempo,13.75);
  for(const [beat,word] of [[16.5,'末'],[cues.chorus,'渡'],[cues.lastLine,'回']]){
    assert.equal(view.lead.find(n=>n.beat===beat).syllable,word);
  }
  assert.equal(view.bars[4].cells.map(c=>c.action.symbol).join(''),'低3231323');
  assert.equal(view.bars[12].cells.map(c=>c.action.symbol).join(''),'↓·↓↑·↑↓↑');
  assert.ok(view.bars.at(-1).cells[0].action.gentle);
  for(const rate of [1,.8]){
    const tempo=s.tempo*rate;
    const played=view.audio(tempo).flatMap((b,i)=>b.notes.map(n=>({...n,beat:i*4+n.beat})));
    const edited=track.items.flatMap(i=>GuitarArranger.notesFor(i,m.chord(i.chord).strings,0,tempo,m.chord)
      .map(n=>({...n,beat:i.beat+n.beat})));
    assert.deepEqual(played,edited);
    assert.equal(played.length,322);
    const fourth=played.filter(n=>n.string===4);
    assert.equal(fourth[0].fret,0);
    assert.equal(fourth[1].beat,8.5);
  }
  const rows=Array.from({length:12},(_,i)=>guide.row(view,[i*2,i*2+1])).join('');
  const marks=Array.from(rows.matchAll(/<g data-at="([\d.]+)" data-kind="vocal"[^>]+aria-label="主唱 · (\S+)  (\d+)"/g))
    .filter(m=>!['休止','延音'].includes(m[2]));
  assert.equal(marks.length,101);
  const words=marks.filter(m=>m[2]!=='转音').map(m=>m[2]).join('');
  assert.equal(words.length,95);
  assert.equal(words,track.items.map(i=>i.text).join('').replace(/\s/g,''));
  for(const [i,n] of s.lead.notes.entries()){
    assert.equal(Number(marks[i][1]),n.beat);
    const degree=Number(marks[i][3]);
    assert.ok(degree>0 && [0,2,4,5,7,9,11][degree-1]===(n.pitch+12-tonic)%12);
    assert.ok(n.beat+n.duration<=(s.lead.notes[i+1]?.beat??view.beats));
  }
});

test('a pitch-only event uses its displayed string relative to the capo without changing its token',()=>{
  const item=Object.freeze({single:GuitarParts.eventToken('@D3'),duration:1,beat:4});
  const [n]=GuitarArranger.notesFor(item,null,3,72);
  assert.equal(n.pitch,53);
  assert.equal(n.string,0);
  assert.equal(n.playString,4);
  assert.equal(n.fret,0);
  const rest=GuitarParts.eventToken('@R');
  assert.deepEqual(Array.from(GuitarArranger.rests([{single:rest,beat:1},item,{single:rest,beat:5}],4)),[1]);
});

test('guide pages start with the score, with black notation and the guitar above the sung line',()=>{
  assert.doesNotMatch(html,/class="imprint"|双鱼小栈\s*\/\s*粤语弹唱/);
  const rows=svg.match(/<svg\b[\s\S]*?<\/svg>/g);
  assert.equal(rows.length,Math.ceil(bars.length/2));
  for(const row of rows){
    const tracks=Array.from(row.matchAll(/<g class="(\w+)-track"(?: transform="translate\(0 (\d+)\)")?>/g));
    assert.deepEqual(tracks.map(m=>m[1]),['chord','tab','beat','voice']);
    const heights=tracks.map(m=>Number(m[2]||0));
    assert.ok(heights.every((y,i)=>!i || y>heights[i-1]));
    for(const [,color] of row.matchAll(/<text\b[^>]* fill="([^"]+)"/g))assert.equal(color,'#000');
    for(const [,color] of row.matchAll(/<path\b[^>]* stroke="([^"]+)"/g))assert.equal(color,'#000');
  }
});

test('the printed positions and playable frets agree with the editor on every attack and rest',()=>{
  const hits=Array.from(svg.matchAll(/<g data-at="([\d.]+)" data-kind="fret" data-bar="(\d+)" aria-label="([^"]+)"/g));
  let hit=0;
  for(const bar of bars){
    const time=layout.bars[bar.index];
    assert.equal(time.beat,bar.beat);
    assert.equal(time.duration,bar.duration);
    assert.equal(time.cells[0].name,bar.cells[0].name);
    for(const cell of bar.cells){
      const [,at,n,label]=hits[hit++];
      assert.equal(Number(n),bar.index);
      assert.equal(Number(at),bar.beat+cell.tick/GuitarTab.TICKS);
      const notes=cell.strings.map(s=>s+'弦'+GuitarParts.fretFor(cell.action,s,cell.shape)+'品');
      assert.equal(label.split(' · ').at(-1),notes.join(' ')||'延续');
    }
    const pattern=bar.cells.map(c=>c.action.symbol).join('');
    if(bar.index>=4&&bar.index<12)assert.equal(pattern,'低321低321');
    if(bar.index>=12&&bar.index<20)assert.equal(pattern,'↓·↓↑·↑↓↑');
  }
  assert.equal(hit,hits.length);
  for(const tempo of [56,70]){
    const played=layout.audio(tempo).flatMap((b,i)=>b.notes.map(n=>({...n,beat:i*4+n.beat})));
    const edited=timeline.items.flatMap(item=>GuitarArranger.notesFor(item,music.chord(item.chord).strings,1,tempo,music.chord)
      .map(note=>({...note,beat:item.beat+note.beat})));
    assert.deepEqual(played,edited);
  }
});

test('the 131 printed syllables, 13 turns and three printed ties stay in sync',()=>{
  const lyric=sheet.content.replace(/\[[^\]]+\]|\{[^}]+\}|\s/g,'');
  assert.equal(lyric.length,131);
  const displayed=Array.from(svg.matchAll(/<g data-at="([\d.]+)" data-kind="vocal"[^>]+aria-label="主唱 · (\S+)  (\d+)"/g),
    ([,at,word,n])=>({beat:Number(at),word,digit:Number(n)}));
  const attacks=displayed.filter(n=>n.word!=='休止'&&n.word!=='延音');
  assert.equal(attacks.length,144);
  assert.equal(attacks.filter(n=>n.word!=='转音').map(n=>n.word).join(''),lyric);
  assert.deepEqual(displayed.filter(n=>n.word==='延音').map(n=>n.beat),[28,72,81]);
  assert.equal(guide.arrange(example).lead[0].beat,17);
  assert.equal(guide.arrange(example).lead.at(-1).beat,80);
  for(const [i,n] of sheet.lead.notes.entries()){
    const mark=attacks[i];
    assert.equal(mark.beat,n.beat);
    assert.equal(mark.digit,[0,2,4,5,7,9,11].indexOf((n.pitch+12-56)%12)+1);
    assert.ok(mark.digit>0);
    assert.equal(mark.word,example.turns.includes(i)?'转音':layout.lead[i].syllable);
    if(i)assert.ok(n.beat>=sheet.lead.notes[i-1].beat+sheet.lead.notes[i-1].duration);
    assert.ok(n.beat+n.duration<=timeline.beats);
  }
  assert.equal(layout.lead[110].syllable,'脸');
  assert.equal(layout.lead[110].beat*60/70,57);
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
  assert.equal(sheet.content.startsWith('{sov: 前奏}'),true);
});

function chooseIntro(text,choice,allowPickup=true){
  const plan=GuitarArranger.introChoices(text,allowPickup);
  assert.ok(plan?.[choice],'missing opening '+choice);
  return GuitarTab.replace(text,plan[choice]);
}

test('both four-bar openings keep the public arrangement and its original pickup recoverable',()=>{
  assert.equal(example.intro,true);
  const original=sheet.content, base=original.slice(original.indexOf('{sov: 主歌}'));
  const pickup=chooseIntro(original,'pickup');
  const upper=chooseIntro(pickup,'upper');
  const low=chooseIntro(upper,'low');
  assert.equal(upper,original);
  assert.equal(chooseIntro(low,'upper'),upper);
  assert.equal(chooseIntro(low,'pickup'),pickup);
  assert.equal(chooseIntro(upper,'pickup'),pickup);
  assert.equal(chooseIntro(pickup,'low'),low);
  assert.equal(GuitarArranger.introChoices(pickup),null);
  for(const [text,max] of [[low,4],[upper,7]]){
    const part=GuitarArranger.timeline(GuitarArranger.parse(text),music.byId(sheet.pattern),music.byName);
    const measures=GuitarTab.tracks(part.items,music.chord);
    assert.equal(measures.length,21);
    assert.equal(part.beats,84);
    assert.equal(measures[4].beat,16);
    assert.equal(text.slice(text.indexOf('{sov: 主歌}')),base);
    const intro=measures.slice(0,4);
    const frets=intro.flatMap(bar=>bar.cells.flatMap(c=>c.strings.map(s=>GuitarParts.fretFor(c.action,s,c.shape))));
    assert.equal(Math.max(...frets),max);
    const notes=bar=>GuitarArranger.barNotes(bar,1,70,music.chord);
    assert.ok(intro.every(b=>b.duration===4 && notes(b).length>0));
    assert.equal(notes(intro.at(-1)).filter(n=>n.strum&&n.gentle).length,4);
    assert.equal(JSON.stringify(measures.slice(4).map(notes)),JSON.stringify(bars.slice(4).map(notes)));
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
  const pickup=chooseIntro(sheet.content,'pickup');
  assert.equal(GuitarArranger.introChoices(pickup.replace('[D:1.5]','[D:1.5]手改歌词'),true),null);
  assert.equal(GuitarArranger.introChoices('',true),null);
});

test('changing the length of the intro shifts all 144 piano events, leaving edits in an intro intact',()=>{
  const {openingPlan,switchOpening}=GuitarArranger;
  const change=(s,key)=>switchOpening(s.content,s.lead,openingPlan(s.content,s.lead,true),key);
  const short=change(sheet,'pickup');
  assert.equal(short.lead.notes[0].beat,2.5);
  assert.equal(sheet.lead.notes[0].beat,17);
  for(const [i,note] of short.lead.notes.entries()){
    const source=sheet.lead.notes[i];
    assert.equal(source.beat-note.beat,14.5);
    assert.equal(source.pitch,note.pitch);
    assert.equal(source.duration,note.duration);
  }
  const low=change(short,'low');
  assert.deepEqual(low.lead,sheet.lead);
  assert.equal(change(low,'upper').content,sheet.content);
  assert.equal(change(low,'upper').lead,low.lead);
  const extra={notes:[{beat:1,pitch:63,duration:1}]};
  assert.equal(openingPlan(sheet.content,extra,true).pickup,undefined);
  assert.ok(openingPlan(sheet.content,extra,true).low);
  assert.equal(openingPlan(short.content,extra,true),null);
});
