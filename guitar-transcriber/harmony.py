"""Build one full-song beat grid shared by the guitar, chord chart and lead."""
import librosa
import numpy as np
from scipy.signal import find_peaks
from signal_analysis import RATE
from score_grid import beat_position

ROOTS = "C C# D Eb E F F# G Ab A Bb B".split()
KINDS = [("", [0,4,7]), ("m", [0,3,7]), ("7", [0,4,7,10]),
         ("m7", [0,3,7,10]), ("sus4", [0,5,7]), ("dim", [0,3,6])]
CHORDS = [(ROOTS[k]+suffix, k, [(k+d)%12 for d in shape])
          for suffix, shape in KINDS for k in range(12)]


def beat_grid(y, bpm=0):
    """Prefer a steady pulse when the recording supports it.

    A tracker can insert beats in a syncopated fill. Compare the strongest
    whole-song phases nearby before falling back to the local beat tracker.
    """
    hop = 256
    env = librosa.onset.onset_strength(y=y, sr=RATE, hop_length=hop)
    length = len(y)/RATE
    if length < 2 or not env.any():
        return int(bpm or 90), [], env
    if not bpm:
        estimate, times = librosa.beat.beat_track(onset_envelope=env, sr=RATE,
                                                 hop_length=hop, units="time")
        bpm0 = float(np.asarray(estimate).reshape(-1)[0])
        if not 35 <= bpm0 <= 260 or len(times) < 3:
            return 90, [], env
        # A quarter-note around 80 is easier to edit than double-time 160.
        if bpm0 >= 150:
            bpm0 /= 2
            times = times[::2]
    else:
        bpm0 = bpm
    peaks = find_peaks(env, distance=7, prominence=.10*env.max())[0]
    if len(peaks) < 4:
        return int(round(bpm0)), [], env
    t, weights = peaks*hop/RATE, np.minimum(env[peaks], np.percentile(env[peaks], 90))
    angles = 2j*np.pi*t/60
    def coherence(tempo, order):
        return np.sum(weights*np.exp(angles*(tempo*order)))/weights.sum()
    def strength(tempo):
        return max(abs(coherence(tempo,1)),.95*abs(coherence(tempo,2)))
    # When the eighth-note upbeats are as strong as the downbeats, their
    # phasors cancel. Estimate the tempo from both pulse levels.
    candidates = [bpm0] if bpm else np.arange(.96*bpm0,1.04*bpm0,max(.006,4/length))
    best = max(candidates, key=strength)
    if not bpm and strength(round(best)) >= strength(best)*.97:
        best = round(best)
    if not bpm and strength(best) < .26:
        return int(round(bpm0)), times.tolist(), env
    period = 60/best
    order = 1 if abs(coherence(best,1)) >= .22 else 2
    phase = np.angle(coherence(best,order))/(2*np.pi*order)*period-.015
    phases = [(phase+k*period/order+.04)%period-.04 for k in range(order)]
    offset = min(phases, key=abs)
    if order == 2 and not bpm and len(times):
        # Use tracker phase to distinguish an upbeat from a downbeat.
        def distance(p):
            return np.median(np.abs(((times-p)/period+.5)%1-.5))
        offset = min(phases, key=distance)
    return int(round(best)), np.arange(max(0,offset), length, period).tolist(), env


def features(y, signals=None):
    """Keep bass/chord evidence separate. Chroma alone confuses inversions."""
    hop = 1024
    cqt = np.abs(librosa.cqt(y=y, sr=RATE, hop_length=hop, fmin=librosa.note_to_hz("C1"),
                             n_bins=72, bins_per_octave=12, tuning=0, filter_scale=1.1))
    mag = cqt.reshape(6, 12, -1)
    bass = mag[0]+mag[1]*.90+mag[2]*.12
    body = np.einsum("ijk,i->jk", mag, [.14,.55,1,1.2,1.05,.45])
    # A low guitar or bass pitch may straddle neighbouring CQT bands.
    # Blend the model's sustained pitch evidence with the spectrum to
    # distinguish a real bass change from a nearby harmonic or drum hit.
    if signals is not None:
        frames, _, dt = signals
        pitches = np.arange(28,84)
        idx = np.minimum(len(frames)-1,np.rint(np.arange(body.shape[1])*hop/(RATE*dt)).astype(int))
        profile = np.maximum(0,frames[idx][:,pitches-21]-.16)**1.4
        pcs = np.eye(12)[pitches%12]
        body_model = profile @ (pcs * np.where(pitches<40,.45,1)[:,None])
        bass_model = profile @ (pcs * np.clip((55-pitches)/10,0,1)[:,None])
        body = (.50*normalize(body.T)+.50*normalize(body_model)).T
        bass = (.4*normalize(bass.T)+.6*normalize(bass_model)).T
    # Smoothed relative energy gates silence independently of instrument timbre.
    energy = librosa.feature.rms(y=y, hop_length=hop, frame_length=4096)[0][:body.shape[1]]
    return body, bass, energy, np.arange(body.shape[1])*hop/RATE


def normalize(data):
    return data/np.maximum(1e-9, np.linalg.norm(data,axis=-1,keepdims=True))


def pulse_map(feats, times, bpm, duration, locked=False):
    """Half-beat evidence before fretting or chord quantisation.

    Keep the low octave even below the guitar's open E. A later change
    of downbeat or half-time feel can reuse this without decoding audio.
    Each row is level, 12 pitch classes, then 12 bass classes (C first).
    """
    body, bass, energy, seconds = feats
    pos = beat_position(times, bpm)
    active = np.flatnonzero(energy > max(.00002, np.percentile(energy,94)*.025))
    end = min(duration, seconds[active[-1]]) if len(active) else 0
    length = max(1, int(round(2*pos(end))))
    stop = np.searchsorted(seconds, end, side="right")
    positions = np.array([2*pos(t) for t in seconds[:stop]])
    slots = np.minimum(length-1, positions.astype(int))
    # Preserve the measured timing when a live take speeds up or slows down.
    # The browser can seek in the user's file without retaining an audio clip.
    ms = np.rint(1000*np.interp(np.arange(length), positions, seconds[:stop])).astype(int)
    ms[0] = 0
    level = np.bincount(slots, weights=energy[:stop], minlength=length)
    level /= np.maximum(1, np.bincount(slots, minlength=length))
    peak = max(.00002, np.percentile(level, 95))

    def classes(values):
        out = np.zeros((length, 12))
        np.add.at(out, slots, values[:, :stop].T)
        return out/np.maximum(1e-9, out.sum(axis=1, keepdims=True))

    rows = np.column_stack((level/peak, classes(body), classes(bass)))
    return {"locked":bool(locked), "ms":ms.tolist(),
            "rows":np.rint(np.clip(rows, 0, 1)*255).astype(np.uint8).tolist()}


def chord_path(chroma, bass, silent):
    """Viterbi decoding with a small diatonic prior, not a hard key filter."""
    x = normalize(np.maximum(0, chroma-.7*np.median(chroma,axis=1,keepdims=True)))
    lows = normalize(np.maximum(0, bass-np.median(bass,axis=1,keepdims=True)))
    key_weights = np.array([1,-.75,.4,-.7,.65,.65,-.65,.8,-.75,.6,-.65,.15])
    root = max(range(12), key=lambda i:np.dot(x.sum(axis=0),np.roll(key_weights,i)))
    profile = np.zeros((len(CHORDS),12))
    preference = np.zeros(len(CHORDS))
    for i, (_, p, tones) in enumerate(CHORDS):
        profile[i,tones] = [1,.95,.84,.75][:len(tones)]
        member = (p-root)%12
        if (i//12 == 0 and member in (0,5,7)) or (i//12 == 1 and member in (2,4,9)):
            preference[i] += .08
        if i//12 in (2,3):
            preference[i] -= .075
        if i//12 > 3:
            preference[i] -= .085
    bass_support = lows[:,np.arange(len(CHORDS))%12]
    scores = x @ normalize(profile).T + .28*bass_support+preference
    scores[silent] = 0
    history = []
    prev = np.zeros(len(CHORDS))
    for row in scores:
        winner = prev.argmax()
        stay = prev >= prev[winner]-.10
        history.append(np.where(stay, np.arange(len(CHORDS)), winner))
        prev = row+np.where(stay, prev, prev[winner]-.10)
    index = prev.argmax()
    path = []
    for i in reversed(range(len(scores))):
        path.append((CHORDS[index][0] if not silent[i] else "N.C.",
                     round(float(np.clip(scores[i,index],0,1)),2)))
        index = history[i][index]
    return path[::-1], ROOTS[root]


def passing_chords(body, bass, energy, beats, meter, count, gate):
    """Refine confident triads on eighth notes, leaving weak or solo bass alone."""
    width = meter * 2
    boundaries = np.searchsorted(beats, np.arange(count * width + 1) / 2)
    out = []
    for bar in range(count):
        changes = []
        for i in range(width):
            slot = bar * width + i
            begin, end = boundaries[slot:slot+2]
            if end <= begin or energy[begin:end].mean() < gate:
                continue
            low = bass[:, begin:end].sum(axis=1)
            root = int(low.argmax())
            if (low[root] <= 0 or low[root] < .31 * low.sum() or
                    np.partition(low, -2)[-2] > low[root] * .67):
                continue
            tones = np.roll(body[:, begin:end].sum(axis=1), -root)
            tones = tones / max(1e-9, tones.sum())
            minor = tones[3] > tones[4]
            third = tones[3 if minor else 4]
            score = tones[0] + third + tones[7]
            if (tones[0] < .10 or tones[7] < .09 or third < .09 or
                    tones[4 if minor else 3] > third * .62 or score < .65):
                continue
            name = ROOTS[root] + ("m" if minor else "")
            if not changes or name != changes[-1]["name"]:
                changes.append({"beat": i / 2, "name": name, "score": round(float(score), 2)})
        out.append(changes if len(changes) > 1 and changes[0]["beat"] == 0 else [])
    return out


def harmony(feats, times, bpm, meter, count):
    body, bass, energy, seconds = feats
    pos = beat_position(times,bpm)
    beats = np.array([pos(t) for t in seconds])
    size = 2 if meter==4 else 3
    boundaries = np.searchsorted(beats, np.arange(0,count*meter+1,size))
    gate = np.percentile(energy, 94)*.025
    e, c, b = [], [], []
    for start, stop in zip(boundaries,boundaries[1:]):
        if stop<=start:
            c.append(np.zeros(12))
            b.append(np.zeros(12))
            e.append(0.)
            continue
        step = slice(start, stop)
        c.append(np.mean(body[:,step],axis=1))
        b.append(np.mean(bass[:,step],axis=1))
        e.append(np.mean(energy[step]))
    path, key = chord_path(np.array(c),np.array(b),np.array(e) <= gate)
    passing = passing_chords(body, bass, energy, beats, meter, count, gate * 4)
    result = []
    for i in range(count):
        changes = []
        for k in range(meter//size):
            name, confidence = path[i*(meter//size)+k]
            if not changes or name != changes[-1]["name"]:
                changes.append({"beat":k*size,"name":name,"score":confidence})
        # Never replace a written rest or the richer harmony of a slow
        # change just to follow a different bass note.
        detail = passing[i]
        if (detail and len(detail) >= len(changes) and
                any(c["beat"] % size for c in detail) and
                all(c["name"] != "N.C." for c in changes)):
            changes = detail
        result.append(changes)
    return key, result
