'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {revise,requireOwner}=require('../scripts/publish-guitar-rhythm.cjs');
const owner={
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY_ID:'1236750135',GITHUB_REF:'refs/heads/main',
  GITHUB_REPOSITORY:'Jacky4212/my-first-try',GITHUB_REPOSITORY_OWNER_ID:'282657650',
  GITHUB_ACTOR_ID:'282657650',GITHUB_ACTOR:'Jacky4212',GITHUB_TRIGGERING_ACTOR:'Jacky4212'
};
const empty={version:1,revision:0,patterns:[]};
const original='4/4 · 练习 | ↓·↓↑·↑↓↑';
const replacement='4/4 · 练习 | @0:↓654,3:拨2,6:低,12:·~0:↑12,6:·,18:交,36:3';
const incoming='发布 #0 '+original;

test('only the repository owner can publish, including on rerun and in a fork',()=>{
  assert.doesNotThrow(()=>requireOwner(owner));
  for (const field of Object.keys(owner)) {
    for (const value of [undefined,'other']) assert.throws(
      ()=>revise(empty,incoming,{...owner,[field]:value}),/所有者/,field);
  }
  for (const patch of [
    {GITHUB_TRIGGERING_ACTOR:'reader'}, {GITHUB_EVENT_NAME:'pull_request'},
    {GITHUB_ACTOR_ID:'1',GITHUB_REPOSITORY_OWNER_ID:'1'},
    {GITHUB_REF:'refs/heads/preview'}, {GITHUB_REPOSITORY:'visitor/my-first-try'}
  ]) assert.throws(()=>revise(empty,incoming,{...owner,...patch}),/所有者/);
  assert.deepEqual(empty.patterns,[]);
});
test('publish, update and unlist change one definition, with optimistic locking',()=>{
  const first=revise(empty,incoming,owner);
  assert.deepEqual(first,{version:1,revision:1,patterns:[original]});
  const extra='3/4 · 练习 | @0:捏,12:3,24:交';
  const two=revise(first,'发布 #1 '+extra,owner);
  assert.throws(()=>revise(two,'更新 #1 '+replacement,owner),/刷新/);
  assert.throws(()=>revise(two,'发布 #2 '+replacement,owner),/同名/);
  const updated=revise(two,'更新 #2 '+replacement,owner);
  assert.deepEqual(updated,{version:1,revision:3,patterns:[extra,replacement]});
  assert.throws(()=>revise(updated,'下架 #3 '+original,owner),/找不到/);
  assert.deepEqual(revise(updated,'下架 #3 '+replacement,owner),{version:1,revision:4,patterns:[extra]});
  assert.deepEqual(first.patterns,[original]);
});
test('a public entry cannot include a chord, typed fret, complete song, or extra request',()=>{
  for (const invalid of ['发布 #0 [G]歌词',incoming+'\n'+incoming,'发布 #0 '+original+'|'+original,
    '发布 #0 4/4 · X | @0:品1.5','发布 #0 4/4 · X | @0:拨1.1=3',
    '发布 #0 4/4 · X | @0:低,12:G>↑','发布 #0 4/4 · X | @0:·',
    '发布 #0 4/4 · X | @0:↓,48:3','发布 #0 4/4 · X | @0:低~0:低~0:低',
    '发布 #0 4/4 · X | @0:拨66','发布 #0 4/4 · X | @0:拨7',
    '发布 #0 4/4 · X | @0:↑,0:↓','发布 #0 4/4 · X | ↓·↓↑·↑↓↑; git status',null])
    assert.throws(()=>revise(empty,invalid,owner));
  assert.throws(()=>revise({version:1,revision:0,patterns:['bad']},incoming,owner));
  assert.deepEqual(empty.patterns,[]);
});
test('the publication job is manual, checks identity before checkout and handles the request as data',()=>{
  const workflow=fs.readFileSync(path.resolve(__dirname,'../.github/workflows/publish-guitar-rhythm.yml'),'utf8');
  assert.match(workflow,/on:\s+workflow_dispatch:/);
  assert.doesNotMatch(workflow,/pull_request|issue_comment|schedule:|push:/);
  for(const field of ['github.actor_id == github.repository_owner_id','github.triggering_actor == github.actor',
    owner.GITHUB_REPOSITORY_ID,owner.GITHUB_REPOSITORY_OWNER_ID,owner.GITHUB_REPOSITORY,owner.GITHUB_REF])
    assert.ok(workflow.includes(field) && workflow.indexOf(field)<workflow.indexOf('steps:'));
  assert.equal(workflow.split('inputs.change').length-1,1);
  assert.match(workflow,/RHYTHM_CHANGE: \$\{\{ inputs.change \}\}/);
  assert.match(workflow,/git commit --only .+ -- guitar-public-rhythms\.json/);
  assert.match(workflow,/actions\/checkout@[a-f0-9]{40}/);
  const front=fs.readFileSync(path.resolve(__dirname,'../guitar-public.js'),'utf8');
  assert.doesNotMatch(front,/authorization|github\.token|innerHTML|api\.github\.com|\.cookie\b/i);
});
