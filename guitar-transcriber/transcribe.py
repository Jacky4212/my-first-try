"""Local audio -> guitar, harmonic map and optional independent vocal line."""
from pathlib import Path
import logging

import librosa
import numpy as np
import pretty_midi

from harmony import beat_grid, features, harmony, pulse_map
from lead import melody
from lyrics import recognize
from score_grid import beat_position, midi_to_fretboard, notes_to_bars
from signal_analysis import (RATE, VOCAL_MODEL, accompaniment, check_cancel,
                             inference, note_events, read_audio)


def mono(signal):
    return librosa.resample(signal.mean(axis=0), orig_sr=44100, target_sr=RATE)


def export_midi(path, result):
    """Write two independently editable tracks on the same tempo and meter."""
    bpm, meter = result["tempo"], result["meter"]
    midi = pretty_midi.PrettyMIDI(initial_tempo=bpm)
    midi.time_signature_changes.append(pretty_midi.TimeSignature(meter, 4, 0))
    guitar = pretty_midi.Instrument(25, name="Acoustic guitar")
    piano = pretty_midi.Instrument(0, name="Vocal melody")
    for bar in result["bars"]:
        for note in bar["notes"]:
            start = (bar["index"]*meter+note["beat"])*60/bpm
            guitar.notes.append(pretty_midi.Note(note["velocity"], note["pitch"], start,
                                                  start+note["duration"]*60/bpm))
    for note in result.get("melody", []):
        start = note["beat"]*60/bpm
        piano.notes.append(pretty_midi.Note(83, note["pitch"], start,
                                             start+note["duration"]*60/bpm))
    midi.instruments.append(guitar)
    if piano.notes:
        midi.instruments.append(piano)
    midi.write(str(path) if isinstance(path,Path) else path)


def build_score(notes, lead, feats, times, tempo, meter, duration):
    fingering = midi_to_fretboard(notes)
    bars = notes_to_bars(fingering, meter, tempo, times)
    last = max((n["beat"]+n["duration"] for n in lead), default=0)
    # Keep audible endings even if the last quiet attack is below the model
    # threshold. Trim only near-silence after the last detected event.
    if feats is not None:
        energy, secs = feats[2:]
        active = secs[energy > max(.00002, np.percentile(energy,94)*.025)]
        if len(active):
            last = max(last,beat_position(times,tempo)(active[-1]))
    if not fingering and not lead:
        raise ValueError("没有辨认出可演奏的音符，请换一段更清楚的录音")
    while len(bars)*meter < last-1e-6:
        bars.append({"index":len(bars),"notes":[]})
    key, changes = harmony(feats,times,tempo,meter,len(bars))
    for bar, row in zip(bars,changes):
        bar["changes"] = row
        bar["chord"] = row[0]["name"]
    count = sum(len(bar["notes"]) for bar in bars)
    return {
        "status":"done", "version":2, "key":key, "tempo":tempo, "meter":meter,
        "num_bars":len(bars), "bars":bars, "note_count":count,
        "omitted":len(notes)-count,
        "chord_count":sum(c["name"]!="N.C." for row in changes for c in row),
        "duration":round(float(duration),2), "melody":lead,
        "tuning":["E4","B3","G3","D3","A2","E2"]
    }


def transcribe(audio_path, output_dir, task_id, remove_vocals=True,
               progress_callback=None, cancel_event=None, bpm=0, meter=4, keep=True,
               include_lead=True, include_lyrics=False):
    """Run locally. Keep imported audio read-only and stems in memory."""
    report = progress_callback or (lambda *_:None)
    try:
        check_cancel(cancel_event)
        report(6, "解码音频")
        signal = read_audio(audio_path)
        duration = signal.shape[-1]/44100
        warnings = []
        voice = None
        separated = False
        if remove_vocals and VOCAL_MODEL.is_file():
            try:
                backing = accompaniment(signal, report, cancel_event)
                if include_lead or include_lyrics:
                    voice = mono(signal-backing)
                signal = backing
                separated = True
                del backing
            except InterruptedError:
                raise
            except Exception:
                logging.exception("Local separation failed")
                warnings.append("分离失败，使用混音估算和弦，没有生成钢琴主唱。")
        elif remove_vocals:
            warnings.append("本机缺少人声分离模型，使用混音估算和弦，没有生成钢琴主唱。")
        check_cancel(cancel_event)
        y = mono(signal)
        del signal
        report(46, "对齐整首歌的节拍")
        tempo, times, _ = beat_grid(y, bpm)
        signals = inference(y, report, cancel_event)
        notes = note_events(signals, y, remove_vocals)
        check_cancel(cancel_event)
        report(78, "分析低音与换和弦位置")
        feats = features(y,signals)
        del signals
        lead = []
        if voice is not None and include_lead:
            report(80, "识别主唱旋律")
            def progress(p, _):
                report(80+int((p-48)*.4), "识别主唱旋律")
            prediction = inference(voice, progress, cancel_event)
            report(92, "核对主唱音高与停顿")
            lead = melody(prediction, voice, tempo, times, cancel_event)
            if not lead:
                warnings.append("未辨认出清晰的主唱，已保留伴奏。")
        check_cancel(cancel_event)
        lyrics = []
        if include_lyrics and remove_vocals:
            if voice is not None:
                start = 92 if include_lead else 80

                def lyric_progress(fraction):
                    report(start+int((95-start)*fraction), "听写中文歌词，定位到小节")

                lyric_progress(0)
                try:
                    lyrics = recognize(voice, lyric_progress, cancel_event)
                except InterruptedError:
                    raise
                except Exception:
                    logging.exception("Local lyric recognition failed")
            if not lyrics:
                warnings.append("听词未得到可靠结果，可用「配歌词」导入 LRC 或手动填词。")
        check_cancel(cancel_event)
        report(96, "安排吉他弦位，生成分轨 MIDI")
        result = build_score(notes, lead, feats, times, tempo, meter, duration)
        if lyrics:
            result["lyrics"] = lyrics
            result["lyricSource"] = "asr"
        result["pulse"] = pulse_map(feats, times, tempo, duration, locked=bpm)
        result["separated"] = separated
        result["mode"] = "song" if remove_vocals else "guitar"
        result["warnings"] = warnings
        result["engine"] = "local"
        check_cancel(cancel_event)
        if keep:
            export_midi(Path(output_dir)/f"{task_id}.mid",result)
        result["midi_url"] = f"/outputs/{task_id}.mid"
        return result
    except InterruptedError:
        return {"status":"cancelled", "message":"转录已取消"}
    except (ValueError, RuntimeError) as exc:
        logging.exception("Transcription error")
        return {"status":"error", "message":str(exc)}
    except Exception:
        logging.exception("Transcription failed")
        return {"status":"error", "message":"无法完成转录，请检查音频和本机模型。"}
