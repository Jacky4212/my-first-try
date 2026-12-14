"""Offline signal analysis. Audio and model inference stay on this computer."""
import os
import subprocess
from importlib.util import find_spec
from pathlib import Path

import librosa
import numpy as np
import onnxruntime as ort
import soundfile as sf

HERE = Path(__file__).resolve().parent
RATE = 22050
MAX_SECONDS = 15 * 60
VOCAL_MODEL = HERE / ".models" / "UVR_MDXNET_Main.onnx"


def check_cancel(flag):
    if flag and flag.is_set():
        raise InterruptedError("已取消")


def read_audio(path):
    """Decode to stereo 44.1 kHz without creating intermediate audio files."""
    try:
        with sf.SoundFile(path) as stream:
            if stream.frames / stream.samplerate > MAX_SECONDS:
                raise ValueError("音频过长，请分成 15 分钟以内的片段")
            if stream.channels > 8:
                raise ValueError("请使用单声道或立体声音频")
            signal = stream.read(dtype="float32", always_2d=True)[:, :2].T
            if stream.samplerate != 44100:
                signal = librosa.resample(signal, orig_sr=stream.samplerate, target_sr=44100)
    except sf.LibsndfileError:
        import imageio_ffmpeg
        exe = HERE / "ffmpeg.exe"
        command = [str(exe) if exe.is_file() else imageio_ffmpeg.get_ffmpeg_exe(),
                   "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
                   "-i", str(path), "-vn", "-t", str(MAX_SECONDS+1),
                   "-ac", "2", "-ar", "44100", "-f", "f32le", "pipe:1"]
        result = subprocess.run(command, capture_output=True, timeout=120,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if result.returncode != 0:
            raise ValueError("无法解码音频，请改用 WAV、FLAC 或 MP3")
        signal = np.frombuffer(result.stdout, dtype="<f4").reshape(-1, 2).T
    if signal.shape[-1] > MAX_SECONDS*44100:
        raise ValueError("音频过长，请分成 15 分钟以内的片段")
    if signal.shape[-1] < 4410 or not np.isfinite(signal).all() or np.max(np.abs(signal)) < .00001:
        raise ValueError("录音太短或没有声音，请检查录音设备")
    return np.broadcast_to(signal, (2, signal.shape[-1]))


def session(model):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = min(4, os.cpu_count() or 1)
    opts.inter_op_num_threads = 1
    return ort.InferenceSession(str(model), sess_options=opts, providers=["CPUExecutionProvider"])


def accompaniment(mix, report, cancel):
    """Run the optional local MDX-Net Main (vocal stem) model on stereo windows."""
    net = session(VOCAL_MODEL)
    name = net.get_inputs()[0].name
    hop, fft, size = 1024, 7680, 255*1024
    step = 3*size//4
    margin = size-step
    count = mix.shape[-1]
    # Crossfade overlapping centres to avoid window seams. Discard padding.
    x = np.pad(mix, ((0, 0), (margin, size)))
    weight = np.hanning(size).astype("float32")
    summed = np.zeros_like(x)
    scale = np.zeros(x.shape[1], dtype="float32")
    for start in range(0, count+margin, step):
        check_cancel(cancel)
        report(12+int(33*min(1,start/count)), f"分离人声 · {int(min(1,start/count)*100)}%")
        win = slice(start, start+size)
        spec = librosa.stft(x[:, win], n_fft=fft, hop_length=hop, pad_mode="reflect")
        data = np.stack([spec.real, spec.imag], axis=1)[:, :, :3072]
        data[:, :, :3] = 0
        out = net.run(None, {name: data.reshape(1, 4, 3072, 256)})[0][0]
        spec.fill(0)
        spec[:, :3072] = out[::2] + 1j*out[1::2]
        summed[:, win] += weight * librosa.istft(spec, hop_length=hop, length=size)
        scale[win] += weight
    crop = slice(margin, margin+count)
    return mix - 1.043 * summed[:, crop]/np.maximum(scale[crop], 1e-6)


def pitch_model():
    model = HERE / ".models" / "nmp.onnx"
    if not model.is_file():
        package = find_spec("basic_pitch")
        if not package:
            raise RuntimeError("缺少 Basic Pitch 模型，请运行启动脚本安装依赖")
        model = Path(package.origin).parent / "saved_models/icassp_2022/nmp.onnx"
    return model


def inference(y, report, cancel):
    """Stream Basic Pitch in overlapping ~2 s windows, excluding context frames."""
    net = session(pitch_model())
    name = net.get_inputs()[0].name
    hop, trim, size = 256, 15, 43844
    stride = size-2*trim*hop
    padded = np.pad(y, (hop*trim, size))
    frames, onsets = [], []
    for i in range(0, len(y), stride):
        check_cancel(cancel)
        report(48+int(29*i/len(y)), f"识别音符 · {int(i/len(y)*100)}%")
        batch = padded[i:i+size].reshape(1, size, 1)
        note, onset = net.run(["StatefulPartitionedCall:1", "StatefulPartitionedCall:2"], {name: batch})
        frames.append(note[0, trim:-trim])
        onsets.append(onset[0, trim:-trim])
    # Keep the exact hop-to-duration ratio. Rounding to 86 fps introduces
    # seconds of drift in a complete song.
    seconds = stride / (len(frames[0])*RATE)
    limit = int(np.ceil(len(y)/RATE/seconds))
    return np.vstack(frames)[:limit], np.vstack(onsets)[:limit], seconds


def note_events(signals, y, song):
    """Pick sustained activations and re-attacks, with an absolute silence gate."""
    frames, starts, dt = signals
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=256)[0]
    energy = np.interp(np.arange(len(frames))*dt, np.arange(len(rms))*256/RATE, rms)
    gate = max(.00001, np.percentile(energy, 94)*.012)
    notes = []
    for pitch in range(40, 89):
        f, a = frames[:, pitch-21], starts[:, pitch-21]
        active = (f >= (.28 if song else .23)) & (energy >= gate)
        edges = np.flatnonzero(np.diff(np.r_[False, active, False])).reshape(-1, 2)
        restarts = np.flatnonzero((a[1:-1] > .50) & (a[1:-1] > a[:-2]) &
                                  (a[1:-1] >= a[2:]))+1
        for first, last in edges:
            attacks = [first]
            for t in restarts[(restarts >= first+7) & (restarts <= last-6)]:
                if t-attacks[-1] >= 7:
                    attacks.append(t)
            attacks.append(last)
            for i, j in zip(attacks, attacks[1:]):
                if j-i < (7 if song else 5):
                    continue
                strength = float(np.mean(f[i:j]))
                confidence = max(float(np.max(a[max(0,i-2):i+4])), float(np.max(f[i:j])))
                if confidence < (.49 if song else .39):
                    continue
                notes.append((pitch, i*dt, min(j*dt, len(y)/RATE), round(30+94*strength)))
    return sorted(notes, key=lambda n: n[1])
