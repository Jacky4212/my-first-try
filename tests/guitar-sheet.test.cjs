'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const modules=['guitar-parts','guitar-rhythms','guitar-tab','guitar-keys','guitar-arranger',
  'guitar-lyrics','guitar-transcriber/score','guitar-transcriber/easy','guitar-pdf','guitar-sheet'];
const js=modules.map(x=>read(x+'.js')).join('\n');
const {L,T,A,P,R,E,X,S}=vm.runInNewContext(js+
  '\n({L:GuitarLyrics,T:GuitarTab,A:GuitarArranger,P:GuitarParts,R:GuitarRhythms,E:GuitarEasy,X:GuitarTranscription,S:GuitarSheet})');
const known=vm.runInNewContext(read('guitar.html').match(/var CHORD_DEFS = \{[^]*?\n\};/)[0]+'\nCHORD_DEFS');
const resolve=name=>P.chord(name,known);
const copy=obj=>JSON.parse(JSON.stringify(obj));
const timeline=(text,id=24)=>{
  const score=A.parse(text),track=A.timeline(score,R.byId(id));
  track.bars=T.tracks(track.items,resolve);
  return {...track,sections:score.sections};
};
const bars=[0,1.75,4,6,8].map(time=>({time}));
const documentSize={width:595.28,measure:(str,size)=>Array.from(str).length*size};

test('plain lyrics skip instrumental bars, allow | boundaries and never inject chord tokens',()=>{
  const text='[C][Dm7:2][Em7:2]\n[F][@E4:4][C]';
  const result=L.align(L.parse('\uFEFF\n春天|加上[G]这一句｜\n尾声'),bars);
  assert.deepEqual(copy(result.lines),['','春天','加上［G］这一句','','尾声']);
  const source=T.replace(text,L.patches(timeline(text).bars,result.lines));
  assert.equal(source,'[C][Dm7:2]春天[Em7:2]\n[F]加上［G］这一句[@E4:4][C]尾声');
  const sounding=b=>b.cells.map(c=>[c.tick,c.name,c.action,c.strings]);
  assert.deepEqual(timeline(source).bars.map(sounding),timeline(text).bars.map(sounding));
});

test('LRC repeats, offsets and millisecond boundaries use the actual source clock',()=>{
  const input=L.parse('[ti:测试]\r\n[offset:+100]\n[00:00.30][00:04.100]再见\n[00:01.85]重逢\n[00:09.99]完');
  const result=L.align(input,bars,{end:9000});
  assert.equal(result.outside,1);
  assert.deepEqual(copy(result.lines),['再见','重逢','再见','','']);
  assert.deepEqual(copy(L.align(input,bars,{shift:-1,end:9000}).lines),['再见重逢','再见','','','']);
  assert.deepEqual(copy(L.align(L.parse('[00:01]<00:01.2>天<00:01.75>空<00:04.005>蓝'),bars).lines),
    ['天','空','蓝','','']);
});

test('long line-level LRC can be distributed across bars or pinned as a phrase',()=>{
  const input=L.parse('[00:00.00]一二三四五六七八\n[00:04.00]晚安');
  const spread=L.align(input,bars,{end:9000});
  assert.equal(spread.lines.join(''),'一二三四五六七八晚安');
  assert.ok(spread.lines[0] && spread.lines[1]);
  assert.equal(spread.lines[2],'晚安');
  assert.equal(L.align(input,bars,{spread:false}).lines[0],'一二三四五六七八');
});

test('editing a single bar retains precise timings and a subsequent realignment uses them',()=>{
  const words=[{ms:31,text:'开'},{ms:500,text:'始'},{ms:2010,text:'中'},{ms:8075,text:'终'}];
  const next=L.revise(bars,words,['开始','变换','','','终']);
  assert.deepEqual(copy(next),[words[0],words[1],{ms:1750,text:'变换'},words[3]]);
  assert.deepEqual(copy(L.group([{time:0},{time:.5},{time:3}],next)),['开','始变换','终']);
  const patch=L.align(L.parse('只改一处'),bars,{start:1});
  assert.deepEqual(copy(L.merge(bars,next,patch,false)),[words[0],words[1],...copy(patch.events),words[3]]);
  assert.deepEqual(L.merge(bars,next,patch,true),patch.events);
  assert.deepEqual(copy(L.revise(bars,next,bars.map(()=>''))),[]);
});

test('invalid files, empty lyrics and positions outside the song cannot erase an arrangement',()=>{
  assert.throws(()=>L.parse('[ar:作者]'),/没找到/);
  assert.throws(()=>L.parse('[00:01.00]'.repeat(1000)+'词'.repeat(1000)),/重复/);
  assert.throws(()=>L.align(L.parse('文字'),bars,{start:5}),/起始小节/);
  assert.throws(()=>L.align(L.parse('[11:16.01]晚'),bars,{end:9000}),/超出/);
  assert.deepEqual(copy(L.normalize([{ms:-1,text:'坏'},{ms:20,pitch:63},{ms:.1,text:'错'},{ms:1600,text:'\n字'}])),
    [{ms:1600,text:'字'}]);
});

test('the measured bar clock remains increasing when the last pulse in the file is missing',()=>{
  const rows=L.rawBars({meter:4,tempo:120,bars:[{},{},{}],pulse:{ms:[0,580,1170,1750,2330,2910,3480,4060,4640]}});
  assert.deepEqual(copy(rows),[{time:0},{time:4.64},{time:6.64}]);
});

test('timed lyrics survive the JSON, note and chord import paths independently of the piano',()=>{
  const ms=Array.from({length:16},(_,i)=>i*280);
  const data=X.normalize({title:'样本',meter:4,tempo:120,lyricSource:'asr',
    lyrics:[{ms:2050,text:'一'},{ms:2240,text:'二'}],pulse:{ms,rows:ms.map(()=>Array(25).fill(1))},
    bars:[{notes:[{pitch:50,beat:0,duration:1}],changes:[{beat:0,name:'C'},{beat:2,name:'G'}]},
      {chord:'Am',notes:[{pitch:52,beat:2,duration:1}]}]});
  assert.equal(data.lyricSource,'asr');
  assert.deepEqual(X.normalize(copy(data)).lyrics,data.lyrics);
  for(const mode of ['notes','chords']){
    const seed=X.forEditor(data,mode,null,resolve,false);
    const track=timeline(seed.content,seed.pattern);
    assert.deepEqual(copy(track.bars.map(L.words)),['一','二']);
    assert.equal(track.beats,8);
    assert.equal(seed.lead,undefined);
  }
});

test('a partial pickup with two chord tokens prints one lyric, on one bar',()=>{
  const data={title:'试奏',meter:4,lyrics:[{ms:200,text:'起'},{ms:2500,text:'承'}]};
  const plan={bars:[{time:0,length:2.5,name:'C',pattern:24},{time:2.5,length:4,name:'F',pattern:24}],
    key:'C',shapeKey:'C',capo:0,tempo:60,pickup:2.5};
  const seed=E.draft(data,plan);
  assert.match(seed.content,/\[C:2\]起\[C:0\.5\]/);
  const track=timeline(seed.content,seed.pattern);
  assert.equal(track.beats,6.5);
  const rows=S.layout(track,track.sections,documentSize);
  assert.equal(rows.length,1);
  assert.equal(rows[0].group[0].cols.filter(s=>s.chord).length,1);
  assert.deepEqual(copy(rows[0].group.flatMap(b=>b.cols.map(c=>c.words).filter(Boolean))),['起','承']);
});

test('print sequence is based on sounded attacks, preserves pinned frets and partial gentle sweeps',()=>{
  const track=timeline('[C|4/4;0:品1.12,6:·,12:柔↓543,18:·,24:G>↑123,30:×,36:拨31.1=3,42:·]');
  const notes=S.sequence(track.bars[0]);
  assert.deepEqual(copy(notes.map(n=>n.tick)),[0,12,24,30,36]);
  assert.equal(T.fret(notes[0].c,1),12);
  assert.ok(notes[1].c.action.gentle);
  assert.deepEqual(copy(notes[1].c.strings),[5,4,3]);
  assert.deepEqual(copy(notes[2].c.strings),[1,2,3]);
  assert.equal(notes[2].c.name,'G');
  assert.equal(notes[3].c.action.symbol,'×');
  assert.ok(T.pinned(notes[4].c.action,1));
  assert.equal(notes[0].beams,0);
  assert.equal(notes[2].beams,1);
});

test('a rest, an open string, a sustained sweep, compound beats and triplets have distinct notation',()=>{
  const [tone,pause]=S.sequence(timeline('[@E4:2][@R:2]').bars[0]);
  assert.ok(!tone.rest && pause.rest && pause.half);
  assert.equal(T.fret(tone.c,1),0);
  const held=S.sequence(timeline('[G|4/4;0:柔↓654321,6:·,12:·,18:·,24:·,30:·,36:·,42:·]').bars[0]);
  assert.equal(held.length,1);
  assert.ok(held[0].whole);
  assert.ok(S.sequence(timeline('[C]',13).bars[0]).every(s=>!s.triplet && s.beams===1));
  assert.ok(S.sequence(timeline('[C]',29).bars[0]).every(s=>s.triplet && s.beams===1));
  assert.ok(S.sequence(timeline('[G]',17).bars[0]).some(s=>s.beams===2));
});

test('print layout keeps every bar in order and wraps long Chinese lyrics inside its own column',()=>{
  const text='{sov: 主歌}\n'+('[C][G][Am][F]').repeat(10)+'\n{soc: 副歌}\n[C:2]'+
    '一二三四五六七八九十'.repeat(4)+'[G:2]未完\n[Am][Em][F][G]';
  const track=timeline(text);
  const rows=S.layout(track,track.sections,documentSize);
  const all=rows.flatMap(r=>r.group);
  assert.equal(rows[0].group.length,4);
  assert.deepEqual(copy(all.map(b=>b.bar.index)),Array.from({length:45},(_,i)=>i));
  for(const row of rows){
    assert.ok(row.group.reduce((n,b)=>n+b.width,0)<=499);
    assert.ok(row.height>110 && row.height<700);
  }
  const first=all[40].cols.find(c=>c.lines);
  assert.ok(first.lines.length>1);
  assert.equal(first.lines.join(''),first.words);
  assert.ok(first.left+first.width<=all[40].width);
});

test('direct A4 PDF has valid offsets, page counts and searchable Unicode beyond one font subset',async()=>{
  // Use a tiny synthetic canvas here. Browser rendering is exercised
  // separately with real system fonts, including Chinese glyphs.
  const ctx={
    measureText:()=>({width:158,actualBoundingBoxLeft:0,actualBoundingBoxRight:12,
      actualBoundingBoxAscent:10,actualBoundingBoxDescent:4}),
    clearRect(){},fillText(){},
    getImageData:(x,y,w,h)=>({data:new Uint8Array(w*h*4).fill(255)})
  };
  const document={createElement:()=>({getContext:()=>ctx})};
  const sheet=vm.runInNewContext(js+'\nGuitarSheet',{document,Blob});
  const content=Array.from({length:64},(_,i)=>'[C]'+Array.from({length:5},(_,j)=>
    String.fromCharCode(0x4e00+i*5+j)).join('')).join('\n');
  const result=await sheet.fromDraft({title:'谱 / (中文)',content,tempo:78,key:'D',capo:'2',pattern:24},resolve);
  assert.equal(result.type,'application/pdf');
  const pdf=await result.text();
  assert.ok(pdf.startsWith('%PDF-1.4\n'));
  assert.ok(pdf.endsWith('%%EOF\n'));
  assert.equal(pdf.match(/\/Type \/Page\b/g).length,4);
  assert.match(pdf,/\/MediaBox \[0 0 595\.28 841\.89\]/);
  assert.ok(pdf.match(/\/ToUnicode/g).length>=3);
  assert.match(pdf,/<4e00>/);
  assert.match(pdf,/<4f3f>/);
  const start=Number(pdf.match(/startxref\n(\d+)/)[1]);
  const [xref,header,free,...entries]=pdf.slice(start).split('\n');
  assert.equal(xref,'xref');
  const count=Number(header.split(' ')[1])-1;
  for(const [i,line] of entries.slice(0,count).entries()){
    const offset=Number(line.slice(0,10));
    assert.ok(pdf.startsWith((i+1)+' 0 obj\n',offset));
  }
});
