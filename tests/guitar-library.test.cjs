'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code=fs.readFileSync(path.join(__dirname,'..','guitar-library.js'),'utf8');
const Library=vm.runInNewContext(code+'\nGuitarLibrary');
const key='custom-tabs-data';
const source='[C] 旧词 [G|4/4;0:↓6543,12:品2.14,24:Am>捏,36:↑12] 春天 🎵  ';
const original={id:'old',title:'存档',artist:'原唱',tempo:'65',capo:'2',key:'C',pattern:24,content:source,
  createdAt:12,updatedAt:34,future:{custom:'不要丢'}};

function stores() {
  const primary=new Map(), copies=new Map();
  let n=0;
  const host={
    localStorage:{getItem:name=>primary.get(name)??null,setItem:(name,value)=>primary.set(name,value)},
    crypto:{randomUUID:()=>String(++n)}
  };
  const connectCopies=async()=>async(name,value)=>{
    if (value!==undefined) copies.set(name,value);
    return copies.get(name);
  };
  async function open(options={}) {
    const library=Library.open(host,{connectCopies,...options});
    await library.ready;
    return library;
  }
  return {host,primary,copies,open};
}

test('old data keeps its primary bytes, timestamps, source and other fields on upgrade',async()=>{
  const {primary,copies,open}=stores();
  const old=JSON.stringify({old:original},null,2);
  primary.set(key,old);
  const first=await open({snapshot:()=>({version:1,chords:{C:[-1,3,2,0,1,0]}})});
  assert.equal(Library.key,key);
  assert.equal(primary.get(key),old);
  assert.equal(first.recent(),'old');
  assert.equal(JSON.parse(copies.get('latest')).old.content,source);
  const next=await open({snapshot:()=>{throw new Error('must reuse saved definitions');}});
  const base=next.all().old;
  assert.equal(base.music.chords.C[1],3);
  assert.equal(primary.get(key),old);
  const {saved,conflict}=next.save({id:'old',content:source,title:'只改标题'},base);
  assert.equal(conflict,false);
  assert.equal(saved.createdAt,12);
  assert.equal(saved.future.custom,'不要丢');
  assert.equal(saved.content,source);
  assert.equal(saved.tempo,'65');
  assert.equal(saved.capo,'2');
  assert.equal(saved.music.version,1);
  assert.equal(primary.get(key),copies.get('latest'));
});

test('do not reuse stale definitions if a previous release edited the source or its preset',async()=>{
  const {primary,open}=stores();
  const snapshot=tab=>({source:tab.content,preset:tab.pattern});
  for (const row of [original,{...original,pattern:3},{...original,content:'[D]新词'}]) {
    primary.set(key,JSON.stringify({old:row}));
    const lib=await open({snapshot});
    assert.equal(lib.all().old.music.source,row.content);
    assert.equal(lib.all().old.music.preset,row.pattern);
  }
});

test('concurrent and stale edits fork and stale deletes cannot overwrite the other page',async()=>{
  const {primary,open}=stores();
  primary.set(key,JSON.stringify({old:original}));
  const a=await open(),b=await open();
  const first=a.all().old,second=b.all().old;
  const {saved}=a.save({...first,content:'[E]一'},first);
  assert.equal(b.remove('old',second),null);
  const fork=b.save({...second,content:'[F]二'},second);
  assert.equal(fork.conflict,true);
  assert.notEqual(fork.saved.id,'old');
  assert.equal(fork.saved.title,'存档（副本）');
  a.remember('old');
  b.remember(fork.saved.id);
  assert.equal(a.recent(),fork.saved.id);
  assert.equal(a.recent('old'),'old');
  assert.equal(b.all().old.content,'[E]一');
  assert.equal(a.all()[fork.saved.id].content,'[F]二');
  assert.ok(a.remove('old',saved));
  assert.equal(b.recent('old'),fork.saved.id);
  assert.equal(a.save({...saved,title:'恢复删除项'},saved).conflict,true);
  assert.equal(b.all().old,undefined);
});

test('missing or damaged primary is restored, explicit removal does not resurrect a song',async()=>{
  const {primary,copies,open}=stores();
  primary.set(key,JSON.stringify({old:original}));
  await open();
  primary.delete(key);
  const a=await open();
  assert.equal(a.recovered,true);
  assert.deepEqual(JSON.parse(primary.get(key)).old,original);
  primary.set(key,'{broken');
  const b=await open();
  assert.equal(b.recovered,true);
  assert.equal(copies.get('unreadable'),'{broken');
  assert.equal(b.all().old.content,source);
  assert.ok(b.remove('old',b.all().old));
  assert.equal(copies.get('latest'),'{}');
  assert.equal((await open()).recent(),null);
});

test('invalid, blocked or full storage never turns into a successful empty save',async()=>{
  const {host,primary,open}=stores();
  const offline={connectCopies:async()=>null};
  for (const value of ['null','[]','{bad','{"lost":null}',JSON.stringify({old:original,broken:{}})]) {
    primary.set(key,value);
    const lib=await open(offline);
    assert.equal(lib.save(original),null);
    assert.equal(lib.blocked,true);
    assert.equal(primary.get(key),value);
  }
  const old=JSON.stringify({old:original});
  primary.set(key,old);
  const lib=await open(offline);
  assert.equal(lib.recent(),'old');
  host.localStorage.setItem=()=>{throw new Error('quota');};
  assert.equal(lib.save({...original,title:'没写入'},lib.all().old),null);
  assert.equal(primary.get(key),old);
  assert.equal(lib.all().old.title,original.title);
  host.localStorage.getItem=()=>{throw new Error('permission');};
  assert.equal(lib.importSongs([original]),null);
  assert.equal(lib.all().old.content,source);
  assert.equal(lib.blocked,true);
});

test('backup import skips the same record and never replaces a different song with the same id',async()=>{
  const {primary,open}=stores();
  primary.set(key,JSON.stringify({old:original}));
  const lib=await open();
  assert.equal(lib.importSongs([original]).count,0);
  assert.equal(lib.importSongs([{...original,content:'[C]另一首'}]).count,1);
  assert.equal(lib.all().old.content,source);
  assert.equal(Object.keys(lib.all()).length,2);
});
test('listing is explicit, reflects manual edits and never applies an unsaved draft',async()=>{
  const {open,primary}=stores(), library=await open();
  const lead={capo:0,notes:[{beat:1,pitch:64,duration:.5}]};
  const created=library.save({...original,id:null,lead},null).saved;
  assert.ok(!created.listed);
  const listed=library.listSheet(created.id,created,true).saved;
  assert.equal(listed.listed,true);
  assert.equal(listed.content,original.content);
  assert.equal(library.listSheet(created.id,created,false),null);
  const saved=library.save({...listed,content:'[C]新歌词'},listed).saved;
  assert.equal(saved.listed,true);
  const other=library.save({id:created.id,content:'[G]不同版本'},listed);
  assert.equal(other.conflict,true);
  assert.ok(!other.saved.listed);
  const hidden=library.listSheet(saved.id,saved,false).saved;
  assert.equal(hidden.listed,false);
  assert.equal(hidden.content,'[C]新歌词');
  assert.deepEqual(JSON.parse(primary.get(key))[saved.id].lead,lead);
});
