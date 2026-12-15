"""Optional offline word timings, independent of pitch and MIDI inference."""
from importlib.util import find_spec
import re

import librosa
import numpy as np

from fetch_lyrics import FILES, MODEL
from signal_analysis import RATE, VOCAL_MODEL, check_cancel


def available():
    return (VOCAL_MODEL.is_file() and all((MODEL / f).is_file() for f in FILES)
            and find_spec("faster_whisper") is not None)


def words(segments, duration, report, cancel):
    """Keep source timestamps, including silence before the first lyric."""
    cues = []
    for segment in segments:
        check_cancel(cancel)
        report(min(1, segment.end/duration))
        # Long sung vowels can have a high speech-detector rejection score.
        # Only use that score together with weak transcript evidence.
        if segment.avg_logprob < -1.1 or (
                segment.no_speech_prob > .85 and segment.avg_logprob < -.8):
            continue
        # Long repetitions at low signal levels are a common decoder failure.
        if re.search(r"(.{1,10})\1{6,}", segment.text.strip()) or re.match(
                r"^\s*(作[词詞曲]|[编編]曲|演唱|字幕|翻[译譯])\s*[:：\s]", segment.text):
            continue
        for word in segment.words or ():
            text = word.word.strip()
            if not text or word.start < 0 or word.start >= duration:
                continue
            ms = int(round(word.start*1000))
            if cues and re.fullmatch(r"[，。！？；：、,.!?;…）”’]+", text):
                cues[-1]["text"] += text
            else:
                cues.append({"ms": ms, "text": text})
    return cues


def recognize(voice, report, cancel):
    """Use the separated voice only. No recording, stem or model leaves the PC."""
    if not available():
        raise RuntimeError("Lyrics model not installed")
    check_cancel(cancel)
    from faster_whisper import WhisperModel

    samples = librosa.resample(voice, orig_sr=RATE, target_sr=16000)
    if not samples.size or np.max(np.abs(samples)) < .001:
        return []
    model = WhisperModel(str(MODEL), device="cpu", compute_type="int8",
                         cpu_threads=4, local_files_only=True)
    check_cancel(cancel)
    # Preserve the clock and quiet phrases between spoken passages. Short
    # independent windows limit repetition after instrumental breaks.
    segments, _ = model.transcribe(
        np.ascontiguousarray(samples, dtype=np.float32), language="zh",
        word_timestamps=True, temperature=0, beam_size=5, chunk_length=15,
        condition_on_previous_text=False, vad_filter=False, no_repeat_ngram_size=4,
        repetition_penalty=1.05, hallucination_silence_threshold=1.5)
    return words(segments, samples.size/16000, report, cancel)
