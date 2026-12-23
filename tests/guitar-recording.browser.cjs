'use strict';
// Optional Playwright suite: node --test tests/guitar-recording.browser.cjs
// No desktop, microphone or external network access. Feed an existing isolated
// sample into an in-memory stream, never into the system sound output.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '..');
let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => { await browser?.close(); });

function fakeInput({mode, sample}) {
  const state = window.fixture = {mode, displays:[], microphones:[], streams:[], encoders:[], files:[]};
  const acquire = async desktop => {
    if (state.mode === 'denied') throw new DOMException('Cancelled', 'NotAllowedError');
    if (state.mode === 'pending') await new Promise(resolve => { state.grant = resolve; });
    const stream = new MediaStream();
    if (desktop) {
      const canvas = document.createElement('canvas');
      stream.addTrack(canvas.captureStream(1).getVideoTracks()[0]);
    }
    if (state.mode !== 'noAudio') {
      const context = new AudioContext();
      const sink = context.createMediaStreamDestination();
      if (sample) {
        const player = context.createBufferSource();
        player.buffer = await context.decodeAudioData(Uint8Array.from(atob(sample), c => c.charCodeAt(0)).buffer);
        player.connect(sink);
        player.start(context.currentTime + .25);
      }
      stream.addTrack(sink.stream.getAudioTracks()[0]);
      state.context = context;
    }
    state.streams.push(stream);
    return stream;
  };
  Object.defineProperty(navigator, 'mediaDevices', {value:{
    getDisplayMedia: mode === 'unsupported' ? undefined : options => {
      state.displays.push(options);
      return acquire(true);
    },
    getUserMedia: options => {
      state.microphones.push(options);
      return acquire(false);
    }
  }});
  window.MediaRecorder = class extends MediaRecorder {
    constructor(stream, options) {
      if (state.mode === 'encoderError') throw new Error('Encoder unavailable');
      super(stream, options);
      state.encoders.push(this);
    }
  };
  state.allStopped = () => state.streams.every(s => s.getTracks().every(t => t.readyState === 'ended'));
}

async function open(t, mode = 'silent', width = 900) {
  const ctx = await browser.newContext({viewport:{width, height:800}, locale:'zh-CN'});
  const errors = [];
  t.after(async () => {
    await ctx.close();
    assert.deepEqual(errors, []);
  });
  await ctx.route(/^https?:/, route => route.abort());
  const page = await ctx.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(7000);
  const sample = mode === 'sample' ? fs.readFileSync(path.join(root, 'guitar-samples/G3.mp3')).toString('base64') : null;
  await page.addInitScript(fakeInput, {mode, sample});
  await page.goto(pathToFileURL(path.join(root, 'guitar.html')).href + '#transcribe');
  await page.waitForSelector('#tscConnection[data-state=offline]');
  await page.evaluate(() => {
    const analyse = GuitarQuickTab.run;
    GuitarQuickTab.run = async (file, options, ...args) => {
      fixture.files.push({name:file.name, type:file.type, size:file.size, options});
      if (fixture.mode === 'sample') return analyse(file, options, ...args);
      throw new Error('Test finished at file handoff');
    };
  });
  return page;
}

test('电脑内录只编码音频并送入浏览器生成可编辑的谱面', async t => {
  const page = await open(t, 'sample');
  await page.selectOption('#tscMode', 'guitar');
  await page.fill('#tscBpm', '80');
  await page.click('#tscDesktop');
  await page.waitForSelector('#tscRecFinish');
  const recording = await page.evaluate(() => ({
    options:fixture.displays[0], mic:fixture.microphones.length,
    video:fixture.streams[0].getVideoTracks()[0].enabled,
    tracks:fixture.encoders[0].stream.getTracks().map(t => t.kind)
  }));
  assert.equal(recording.mic, 0);
  assert.equal(recording.options.windowAudio, 'window');
  assert.equal(recording.options.systemAudio, 'include');
  assert.equal(recording.options.audio.suppressLocalAudioPlayback, false);
  assert.equal(recording.video, false);
  assert.deepEqual(recording.tracks, ['audio']);
  await page.waitForFunction(() => Number(document.querySelector('.wave-art').style.getPropertyValue('--level')) > .15);
  await page.waitForFunction(() => document.getElementById('tscRecTime').textContent === '0:02');
  await page.click('#tscRecFinish');
  await page.waitForSelector('#tscResult.on');
  const data = await page.evaluate(() => ({
    files:fixture.files, stopped:fixture.allStopped(), notes:window._tscTabData.note_count,
    duration:window._tscTabData.duration
  }));
  assert.equal(data.files.length, 1);
  assert.match(data.files[0].type, /^audio\//);
  assert.equal(data.files[0].options.mode, 'guitar');
  assert.equal(data.files[0].options.bpm, 80);
  assert.ok(data.stopped && data.files[0].size > 0 && data.notes > 0 && data.duration > 1);
});

test('未选声音、拒绝授权和编码失败均不切到麦克风，重试可以恢复', async t => {
  const page = await open(t, 'noAudio');
  for (const [mode, message] of [['noAudio', '音轨'], ['denied', '未开始共享'], ['encoderError', '无法启动']]) {
    await page.evaluate(value => { fixture.mode = value; }, mode);
    await page.click('#tscDesktop');
    await page.waitForFunction(text => document.getElementById('tscRecStatus').textContent.includes(text), message);
    assert.ok(await page.evaluate(() => fixture.allStopped() && !fixture.microphones.length && !fixture.files.length));
    assert.ok(await page.isEnabled('#tscPick'));
  }
  await page.evaluate(() => { fixture.mode = 'silent'; });
  await page.click('#tscDesktop');
  await page.waitForSelector('#tscRecFinish');
  await page.click('#tscRecDiscard');
  assert.ok(await page.evaluate(() => fixture.allStopped() && !fixture.files.length));
});

test('关闭后才到达的授权结果被释放，也不会干扰下一次录音', async t => {
  const page = await open(t, 'pending');
  await page.click('#tscDesktop');
  await page.waitForFunction(() => !!fixture.grant);
  await page.click('#tscClose');
  await page.click('#tscCard');
  await page.evaluate(() => { fixture.mode = 'silent'; });
  await page.click('#tscRec');
  await page.waitForSelector('#tscRecFinish');
  await page.evaluate(() => fixture.grant());
  await page.waitForFunction(() => fixture.streams.length === 2);
  assert.deepEqual(await page.evaluate(() => fixture.streams.map(s => s.active)), [true, false]);
  assert.equal(await page.evaluate(() => fixture.encoders.length), 1);
  await page.keyboard.press('Escape');
  assert.ok(await page.evaluate(() => fixture.allStopped() && !fixture.files.length));
});

test('音轨没有输入时会提示，空文件不会送去转录', async t => {
  const page = await open(t);
  await page.click('#tscDesktop');
  await page.waitForSelector('#tscRecStatus.warn');
  assert.match(await page.innerText('#tscRecStatus'), /暂时没有声音/);
  await page.click('#tscRecFinish');
  await page.waitForFunction(() => document.getElementById('tscRecStatus').textContent.includes('没有录到声音'));
  assert.ok(await page.evaluate(() => fixture.allStopped() && !fixture.files.length));
});

test('浏览器停止共享也会收尾，多条轨道同时结束只转录一次', async t => {
  const page = await open(t, 'sample');
  await page.click('#tscDesktop');
  await page.waitForFunction(() => document.getElementById('tscRecTime').textContent === '0:01');
  await page.evaluate(() => {
    const stream = fixture.streams[0];
    stream.getVideoTracks()[0].dispatchEvent(new Event('ended'));
    stream.getAudioTracks()[0].dispatchEvent(new Event('ended'));
    stream.dispatchEvent(new Event('inactive'));
  });
  await page.waitForSelector('#tscResult.on');
  assert.ok(await page.evaluate(() => fixture.files.length === 1 && fixture.allStopped()));
});

test('无屏幕共享接口时，麦克风独立可用，离开页面不提交', async t => {
  const page = await open(t, 'unsupported', 360);
  assert.ok(await page.isHidden('#tscDesktop'));
  await page.click('#tscRec');
  await page.waitForSelector('#tscRecFinish');
  assert.deepEqual(await page.evaluate(() => fixture.microphones), [{audio:true}]);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.ok(await page.evaluate(() => fixture.allStopped() && !fixture.files.length && !fixture.displays.length));
  assert.ok(await page.isEnabled('#tscPick'));
});

test('窄屏录音、取消及重试不会横向溢出，也不会丢失选项', async t => {
  const page = await open(t, 'silent', 320);
  const fits = () => page.evaluate(() => {
    const body = document.getElementById('tscBody');
    return body.scrollWidth === body.clientWidth;
  });
  await page.selectOption('#tscMeter', '3');
  assert.ok(await fits());
  await page.click('#tscDesktop');
  await page.waitForSelector('#tscRecFinish');
  assert.ok(await fits());
  assert.ok(await page.isDisabled('#tscPick'));
  await page.click('#tscRecDiscard');
  assert.equal(await page.inputValue('#tscMeter'), '3');
  await page.click('#tscRec');
  await page.waitForSelector('#tscRecFinish');
  await page.click('#tscBack');
  assert.ok(await page.evaluate(() => fixture.allStopped() && !fixture.files.length));
});

test('连接本机服务时只提交音频和原有选项，服务中断仍可在浏览器分析', async t => {
  const page = await open(t, 'sample');
  const posts = [];
  await page.route('http://localhost:8765/api/**', route => {
    const request = route.request();
    if (request.method() === 'POST') {
      posts.push({url:request.url(), body:request.postDataBuffer().toString('latin1')});
      return route.abort();
    }
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},
      json:request.url().endsWith('/transcriptions') ? [] : {lyrics:false}});
  });
  if (await page.isVisible('#tscServiceHelp summary')) await page.click('#tscServiceHelp summary');
  await page.click('#tscReconnect');
  await page.waitForSelector('#tscConnection[data-state=online]');
  await page.selectOption('#tscMode', 'guitar');
  await page.fill('#tscBpm', '86');
  await page.click('#tscDesktop');
  await page.waitForFunction(() => document.getElementById('tscRecTime').textContent === '0:01');
  await page.click('#tscRecFinish');
  await page.waitForSelector('#tscResult.on');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, 'http://localhost:8765/api/transcribe');
  assert.match(posts[0].body, /name="audio"; filename="[^"]+\.webm"/);
  assert.match(posts[0].body, /Content-Type: audio\/webm/i);
  assert.doesNotMatch(posts[0].body, /Content-Type: video\//i);
  assert.match(posts[0].body, /name="mode"\s+guitar/);
  assert.match(posts[0].body, /name="bpm"\s+86/);
  assert.match(posts[0].body, /name="keep"\s+false/);
});

test('录完立即点放弃，迟到的录音片段和结束事件不会送去分析', async t => {
  const page = await open(t, 'sample');
  await page.click('#tscDesktop');
  await page.waitForFunction(() => document.getElementById('tscRecTime').textContent === '0:01');
  await page.evaluate(() => new Promise(resolve => {
    fixture.encoders[0].addEventListener('stop', () => resolve(), {once:true});
    document.getElementById('tscRecFinish').click();
    document.getElementById('tscRecDiscard').click();
  }));
  assert.ok(await page.evaluate(() => fixture.allStopped() && !fixture.files.length));
  assert.ok(await page.isVisible('#tscDesktop'));
  assert.ok(await page.isEnabled('#tscPick'));
});
