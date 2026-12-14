'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const player = require('../guitar-player.js');

test('written repeats get distinct seek targets on the performed timeline', () => {
  const bars = player.sheetBars([1, 2, 3, 2, 3, 4]);
  assert.deepEqual(bars.map(b => b.beat), [0, 4, 8, 12, 16, 20]);
  assert.equal(player.findBar(bars, 11.9999), 2);
  assert.equal(bars[player.findBar(bars, 12)].label, '第 2 小节 · 反复');
  assert.equal(player.clock(84*4, 75), '4:28');
  assert.equal(player.clock(3.999, 120), '0:01');
});

test('split chords, multi-bar notes and meter changes do not add phantom bars', () => {
  const make = (beat, phase, duration, meter) => ({beat, phase, duration, pattern:{meter}});
  const bars = player.draftBars([make(0, 0, 2, 4), make(2, 2, 4, 4),
    make(6, 0, 3, 3), make(9, 0, .25, 3), make(9.25, .25, 2.75, 3)]);
  assert.deepEqual(bars.map(b => b.beat), [0, 4, 6, 9]);
  assert.deepEqual(player.draftBars([]), []);
});

test('seeking into sustains resumes the sample without replaying expired attacks', () => {
  const queue = [{beat:0, end:1}, {beat:0, end:3}, {beat:2.5, end:4}, {beat:3.5, end:4}];
  const play = player.scheduler(queue, 1.5, null);
  const actual = [];
  const record = (voice, beat, skip) => actual.push([beat, skip]);
  assert.equal(play(1.4, 2, record), false);
  assert.equal(play(1.9, 3, record), false);
  assert.equal(play(3.9, 5, record), true);
  assert.deepEqual(actual, [[1.5,1.5],[2.5,0]]);
});

test('a repeated selection stays on the audio clock and clips both endpoints', () => {
  const range = {start:4, end:6};
  const play = player.scheduler([{beat:2,end:4}, {beat:3,end:5}, {beat:5,end:6}, {beat:6,end:7}], 4.5, range);
  const actual = [];
  const record = (voice, beat, skip) => actual.push([beat, skip]);
  assert.equal(play(4.45, 6.3, record), false);
  assert.equal(play(5, 8.1, record), false);
  assert.deepEqual(actual, [[4.5,1.5],[5,0],[6,1],[7,0],[8,1]]);
  assert.equal(player.wrapBeat(6,range), 4);
  assert.equal(player.wrapBeat(100001.75,range), 5.75);
  actual.length = 0;
  play(100000.5,100002.5,record);
  assert.deepEqual(actual, [[100001,0],[100002,1]]);
});

test('silent and quarter-beat loops work even when shorter than the scheduling lookahead', () => {
  const range = {start:0, end:.25};
  const hits = [];
  player.scheduler([{beat:0,end:.25}],0,range)(-.05,1.1,(_,beat) => hits.push(beat));
  assert.deepEqual(hits,[0,.25,.5,.75,1]);
  assert.equal(player.scheduler([],0,range)(0,2,assert.fail),false);
  assert.equal(player.scheduler([],0,null)(0,2,assert.fail),true);
});
test('a busy arranger cannot break a 16th-note sweep or shift an incoming repeat', () => {
  const spb=60/82, ahead=player.lookahead(spb);
  assert.equal(ahead,5);
  assert.equal(player.lookahead(60/300),1.6);
  assert.equal(player.lookahead(60/20),5);
  const queue=[];
  for (let step=0;step<32;step++) {
    for (let string=0;string<6;string++) {
      const beat=88+step/4+string*.01;
      queue.push({beat,end:beat+.24});
    }
  }
  const repeat={start:88,end:96};
  const dispatch=player.scheduler(queue,88,repeat);
  const actual=[];
  // Delay the main thread for longer than the old 1.5 second horizon.
  for (const sec of [-.1,.35,2.95,4,7.2,9.5]) {
    dispatch(88+(sec-.035)/spb,88+(sec+ahead)/spb,(voice,at,skip)=>{
      assert.equal(skip,0);
      actual.push(at);
    });
  }
  assert.deepEqual(actual.slice(0,queue.length*2),
    [...queue.map(v=>v.beat),...queue.map(v=>v.beat+8)]);
});
