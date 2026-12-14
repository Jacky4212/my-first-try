"""Monophonic singing guide from the separated vocal, in the band's beat space."""
import numpy as np
import librosa
from scipy.ndimage import median_filter
from score_grid import beat_position
from signal_analysis import RATE, check_cancel


def fundamental(y, length, dt, cancel=None):
    """A second estimator helps reject harmonics, doubled voices and slides."""
    hop = 256
    f0 = []
    # Work in bounded pieces so YIN's intermediate matrices fit on desktop CPUs.
    padded = np.pad(y,1024)
    step = hop*1024
    for start in range(0, len(y), step):
        check_cancel(cancel)
        part = padded[start:start+step+2048]
        values = librosa.yin(part, fmin=75, fmax=830, sr=RATE, frame_length=2048,
                             hop_length=hop, center=False)[:1024]
        f0.append(values)
    pitches = librosa.hz_to_midi(np.concatenate(f0))
    return np.interp(np.arange(length)*dt, np.arange(len(pitches))*hop/RATE,
                     median_filter(pitches,size=5))


def melody(signals, y, bpm, times, cancel=None, f0=None):
    """Choose one continuous pitch path (or silence), then split at attacks."""
    frames, starts, dt = signals
    if f0 is None:
        f0 = fundamental(y, len(frames), dt, cancel)
    pos = beat_position(times,bpm)
    t = np.arange(len(frames))*dt
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=256)[0]
    rms = np.interp(t, np.arange(len(rms))*256/RATE, rms)
    gate = max(.00003, np.percentile(rms,92)*.055)
    pitches = np.arange(39,81)
    weights = frames[:,pitches-21].copy()
    diff = np.abs(f0[:,None]-pitches)
    weights += .25*np.exp(-diff**2/1.5)
    weights -= .12*(diff>7)
    weights[rms<gate] = 0
    # State 0 denotes silence, with a mild bias against voiced noise.
    weights = np.column_stack((np.full(len(t),.435), weights))
    delta = np.abs(np.subtract.outer(np.arange(weights.shape[1]),np.arange(weights.shape[1])))
    cost = np.where(delta==0,0,.94+.065*np.minimum(delta,12))
    cost[0,1:] = cost[1:,0] = .76
    path = np.zeros_like(weights,dtype=np.int16)
    prev = np.zeros(weights.shape[1])
    cols = np.arange(len(prev))
    for i, row in enumerate(weights):
        scores = prev[:,None]-cost
        path[i] = np.argmax(scores,axis=0)
        prev = row + scores[path[i],cols]
    state = int(prev.argmax())
    line = np.zeros(len(t),dtype=int)
    for i in reversed(range(len(line))):
        line[i] = state
        state = path[i,state]
    events = []
    edges = np.r_[0, np.flatnonzero(np.diff(line))+1, len(line)]
    for begin, end in zip(edges, edges[1:]):
        if not line[begin] or (end-begin)*dt < .078:
            continue
        pitch = int(pitches[line[begin]-1])
        a = starts[:,pitch-21]
        # Preserve a second syllable on the same note, but not a vibrato peak.
        segments = [begin]
        for i in range(begin+10, end-7):
            if (i-segments[-1]>=10 and a[i]>.46 and a[i]>=a[i-1] and a[i]>a[i+1] and
                    (rms[i-4:i].min() < .72*rms[i:i+6].max() or a[i]>.64)):
                segments.append(i)
        segments.append(end)
        for i,j in zip(segments,segments[1:]):
            begin_tick, end_tick = round(pos(i*dt)*12), round(pos(j*dt)*12)
            if end_tick<=begin_tick:
                continue
            if events and events[-1][0]==pitch and begin_tick-events[-1][2]<=1 and i==begin:
                events[-1][2] = end_tick
            else:
                events.append([pitch, begin_tick, end_tick])
    if not events:
        return []
    # Leave the singer's real register intact. Brief isolated outliers in
    # long recordings are usually a backing voice or a harmonic.
    low, high = np.percentile([n[0] for n in events],[3,97])
    clean = []
    for p, start, end in events:
        if len(events)>40 and end-start<4 and (p<low-7 or p>high+7):
            continue
        if clean:
            prev, _, tail = clean[-1]
            if start-tail <= 1 and abs(prev-p)<=1 and end-start<3 and prev!=p:
                clean[-1][2] = end
                continue
            if start-tail<=1 and p==prev and min(end-start,tail-clean[-1][1])<3:
                clean[-1][2] = end
                continue
        if end-start>1:
            clean.append([p,start,end])
    return [{"pitch":p, "beat":start/12, "duration":(end-start)/12} for p,start,end in clean]
