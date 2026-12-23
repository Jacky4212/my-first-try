// Keep the screen picker, microphone and file import as separate, explicit choices.
const GuitarRecorder = (() => {
  const maxBytes = 50 * 1024 * 1024;
  // Leave a little headroom for codec padding at the analyser's 15-minute limit.
  const maxMs = 899000;
  const formats = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/wav'];

  function requestSound(desktop) {
    if (!desktop) return navigator.mediaDevices.getUserMedia({audio:true});
    // Display capture requires a video track. The picker decides which audio
    // sources are available. Never substitute a microphone for a missing track.
    return navigator.mediaDevices.getDisplayMedia({
      video:{displaySurface:'window', frameRate:{ideal:1}},
      audio:{
        suppressLocalAudioPlayback:false, restrictOwnAudio:true,
        echoCancellation:false, noiseSuppression:false, autoGainControl:false
      },
      windowAudio:'window', systemAudio:'include',
      selfBrowserSurface:'exclude', surfaceSwitching:'exclude'
    });
  }

  function stopTracks(stream) {
    stream?.getTracks().forEach(track => track.stop());
  }

  function recordingFile(take) {
    const type = take.chunks[0]?.type || take.recorder.mimeType || take.type || 'audio/webm';
    const ext = ({'audio/mp4':'m4a', 'audio/ogg':'ogg', 'audio/wav':'wav'})[type.split(';')[0]] || 'webm';
    const name = take.desktop ? '电脑内录' : '麦克风录音';
    return new File(take.chunks, name + '.' + ext, {type});
  }

  // Read the signal without routing it to the speakers. Recording still works
  // if the browser does not let us run a level meter in the background.
  function levelMeter(stream, wave) {
    let context;
    try {
      context = new AudioContext();
      const input = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      const values = new Float32Array(analyser.fftSize);
      input.connect(analyser);
      if (context.state === 'suspended') context.resume().catch(() => {});
      wave.classList.add('meter');
      return {
        read() {
          if (context.state !== 'running') return null;
          analyser.getFloatTimeDomainData(values);
          let peak = 0;
          for (const sample of values) peak = Math.max(peak, Math.abs(sample));
          const level = Math.max(.08, Math.min(1.2, 1.15 + Math.log10(peak) * .36));
          wave.style.setProperty('--level', level.toFixed(2));
          return peak;
        },
        close() {
          input.disconnect();
          wave.classList.remove('meter');
          wave.style.removeProperty('--level');
          context.close().catch(() => {});
        }
      };
    } catch {
      context?.close().catch(() => {});
      return null;
    }
  }

  function attach(onFile) {
    const el = id => document.getElementById(id);
    const sources = el('tscSources'), desktop = el('tscDesktop'), mic = el('tscRec');
    const help = el('tscSourceHelp'), controls = el('tscRecording'), status = el('tscRecStatus');
    const source = el('tscRecSource'), clock = el('tscRecTime');
    const finish = el('tscRecFinish'), discard = el('tscRecDiscard');
    const wave = document.querySelector('#tscDropZone .wave-art');
    const config = document.querySelector('#tscDropZone .tsc-config');
    const locked = ['tscPick', 'tscDemo', 'tscImport', 'tscReconnect'].map(el);
    const unavailable = '当前浏览器不支持电脑内录。请在电脑上用新版 Edge 或 Chrome 打开此页。';
    const noAudio = '没有收到音轨。请重试并勾选共享音频。窗口没有声音选项时，可选「整个屏幕」并勾选共享系统音频。';
    let active = null;

    if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) {
      desktop.hidden = true;
      help.textContent = unavailable;
    }
    const hideHelp = desktop.hidden && matchMedia('(pointer:coarse)').matches;
    help.hidden = hideHelp;

    function message(text, warning = false) {
      if (status.textContent !== text) status.textContent = text;
      status.classList.toggle('warn', warning);
    }

    function busy(value) {
      sources.hidden = value;
      help.hidden = value || hideHelp;
      controls.hidden = !value;
      for (const node of locked) node.disabled = value;
      config.inert = el('tscExamples').inert = el('tscHistory').inert = value;
      el('tscDropZone').classList.remove('drag');
      el('tscError').style.display = 'none';
    }

    function release(take) {
      clearInterval(take.timer);
      clearTimeout(take.limit);
      take.listeners.abort();
      stopTracks(take.stream);
      take.meter?.close();
      take.meter = null;
    }

    function reset() {
      const take = active;
      active = null;
      message('');
      if (!take) return;
      release(take);
      if (take.recorder?.state === 'recording') take.recorder.stop();
      take.chunks.length = 0;
      busy(false);
    }

    function cancel(text, warning = false) {
      const button = active.desktop ? desktop : mic;
      reset();
      message(text, warning);
      button.focus({preventScroll:true});
    }

    function submit(take) {
      if (active !== take) return;
      if (!take.bytes) return cancel('这次没有录到声音，请重新录制。', true);
      const file = recordingFile(take);
      reset();
      onFile(file);
    }

    function end(take) {
      if (active !== take || take.ending) return;
      take.ending = true;
      finish.disabled = true;
      source.textContent = '正在整理录音…';
      message('');
      // Native “Stop sharing” may have already stopped MediaRecorder. In both
      // cases wait for its final dataavailable + stop before using the file.
      if (take.recorder.state !== 'inactive') take.recorder.stop();
      release(take);
    }

    function tick(take) {
      if (active !== take || take.ending) return;
      const elapsed = performance.now() - take.start;
      const seconds = Math.floor(elapsed / 1000);
      const time = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
      if (clock.textContent !== time) clock.textContent = time;
      const peak = take.meter?.read();
      if (peak == null || peak > .0001) take.lastSound = elapsed;
      const quiet = elapsed - take.lastSound >= 3000;
      if (quiet) {
        message(take.desktop ? '暂时没有声音，请确认视频正在播放，并检查共享的音源。' :
          '暂时没有声音，请检查麦克风是否静音。', true);
      } else if (elapsed > maxMs - 30000) {
        message('录音即将达到 15 分钟，稍后将自动停止并扒谱。');
      } else {
        message(take.desktop ? '请播放视频。仅录声音，最长 15 分钟。' :
          '正在使用麦克风，最长可录 15 分钟。');
      }
    }

    function record(take, stream) {
      if (active !== take) return stopTracks(stream);
      take.stream = stream;
      const audio = stream.getAudioTracks().find(track => track.readyState === 'live');
      if (!audio) return cancel(take.desktop ? noAudio : '没有找到可用的麦克风。', true);

      // Keep the browser's stop-sharing control alive, but immediately disable
      // video. Only this one audio track reaches the encoder and the meter.
      for (const track of stream.getVideoTracks()) track.enabled = false;
      const sound = new MediaStream([audio]);
      take.type = formats.find(type => MediaRecorder.isTypeSupported?.(type));
      const recorder = take.recorder = new MediaRecorder(sound, {
        ...(take.type && {mimeType:take.type}), audioBitsPerSecond:160000
      });
      recorder.ondataavailable = event => {
        if (active !== take || !event.data.size) return;
        take.bytes += event.data.size;
        if (take.bytes > maxBytes) return cancel('录音超过 50 MB，请缩短片段再试。', true);
        take.chunks.push(event.data);
        if (performance.now() - take.start >= maxMs) end(take);
      };
      recorder.onerror = () => {
        if (active === take) cancel('录音中断，请检查音源并重新录制。', true);
      };
      recorder.onstop = () => submit(take);
      const stopped = () => end(take);
      const options = {signal:take.listeners.signal};
      stream.addEventListener('inactive', stopped, options);
      for (const track of [audio, ...stream.getVideoTracks()]) {
        track.addEventListener('ended', stopped, options);
      }
      take.start = performance.now();
      recorder.start(1000);
      take.meter = levelMeter(sound, wave);
      take.limit = setTimeout(stopped, maxMs);
      take.timer = setInterval(() => tick(take), 125);
      source.textContent = take.desktop ? '电脑内录' : '麦克风录音';
      clock.hidden = finish.hidden = finish.disabled = false;
      discard.textContent = '放弃';
      tick(take);
      finish.focus({preventScroll:true});
    }

    async function start(fromDesktop) {
      if (active || !el('tscBpm').reportValidity()) return;
      const method = fromDesktop ? 'getDisplayMedia' : 'getUserMedia';
      if (!navigator.mediaDevices?.[method] || !window.MediaRecorder) {
        return message(fromDesktop ? unavailable : '此浏览器无法录音，请使用支持麦克风的浏览器。', true);
      }
      const take = active = {desktop:fromDesktop, chunks:[], bytes:0, lastSound:0, listeners:new AbortController()};
      busy(true);
      source.textContent = fromDesktop ? '等待选择共享音源' : '等待麦克风授权';
      discard.textContent = '取消';
      clock.hidden = finish.hidden = true;
      message(fromDesktop ? '请选择播放器窗口并勾选共享音频。若共享系统音频，其他应用的声音也会录入。' : '请在浏览器中允许使用麦克风。');
      try {
        // Call synchronously from the button so the picker has user activation.
        const stream = await requestSound(fromDesktop);
        record(take, stream);
      } catch (error) {
        if (active !== take) return;
        if (fromDesktop && ['NotAllowedError', 'AbortError'].includes(error.name)) {
          return cancel('未开始共享。要录视频的声音，请重新点「电脑内录」。');
        }
        cancel(fromDesktop ? '无法启动电脑内录。请检查共享权限，或用新版 Edge 或 Chrome 重试。' :
          '无法访问麦克风，请检查录音权限和设备。', true);
      }
    }

    desktop.onclick = () => start(true);
    mic.onclick = () => start(false);
    finish.onclick = () => { if (active?.recorder) end(active); };
    discard.onclick = () => { if (active) cancel(''); };
    window.addEventListener('pagehide', reset);
    window.addEventListener('hashchange', () => {
      if (location.hash !== '#transcribe') reset();
    });
    return {reset};
  }

  return {attach};
})();
