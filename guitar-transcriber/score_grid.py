"""Pitch-preserving fingering and beat alignment for recorded guitar parts."""
from bisect import bisect_right
from math import ceil, isfinite
from statistics import median

STD_TUNING = [64, 59, 55, 50, 45, 40]  # high E first
MAX_FRET = 24


def attacks(notes, window):
    """Cluster around the *first* attack. Never chain-merge a fast scale."""
    group = []
    for note in sorted(notes, key=lambda n: (n[1], n[0])):
        if group and (note[1] - group[0][1] > window or
                      any(n[0] == note[0] and note[1] - n[1] > .025 for n in group)):
            yield group
            group = []
        group.append(note)
    if group:
        yield group


def fingering(group, tuning, max_fret):
    """Match notes to guitar strings, with a cost for stretch and crossing.

    A string can sound only one pitch at an instant. Optimise over the 64
    possible string masks, prioritising coverage, then the stronger voices.
    Neither clipping a fret nor octave-shifting an outlier preserves pitch.
    """
    order = sorted(group, key=lambda n: (n[0], -n[3]))
    if len(order) == 1:
        note = order[0]
        choices = [(note[0]-base, i+1) for i, base in enumerate(tuning)
                   if 0 <= note[0]-base <= max_fret]
        if not choices:
            return []
        fret, string = min(choices)
        return [(*note[:4], string, fret)]

    # State value is a tuple of (cost, chosen assignments).
    states = {0: (0, [])}
    for note in order:
        candidates = dict(states)
        for index, base in enumerate(tuning):
            fret = note[0]-base
            if not 0 <= fret <= max_fret:
                continue
            bit = 1 << index
            for mask, (cost, chosen) in states.items():
                if mask & bit:
                    continue
                spread = max([abs(fret-n[5]) for n in chosen if n[5] and fret] or [0])
                crossing = (mask & (bit-1)).bit_count()
                extra = fret*.4 + max(0, spread-4)*6 + crossing*3 - min(127, note[3])*.08
                if mask | bit not in candidates or candidates[mask | bit][0] > cost + extra:
                    candidates[mask | bit] = cost + extra, chosen + [(*note[:4], index+1, fret)]
        states = candidates
    mask = min(states, key=lambda m: (-m.bit_count(), states[m][0]))
    return states[mask][1]


def midi_to_fretboard(notes, tuning=None, max_fret=MAX_FRET, chord_window=.065):
    tuning = tuning or STD_TUNING
    return [n for group in attacks(notes, chord_window)
            for n in fingering(group, tuning, max_fret)]


def beat_position(beat_times, tempo):
    """Build an interpolator that also covers pickups and the tail after detection."""
    times = []
    if beat_times is not None:
        for t in beat_times:
            if isfinite(t) and t >= 0 and (not times or t > times[-1]):
                times.append(float(t))
    if len(times) < 2:
        return lambda sec: max(0, sec*tempo/60)
    period = median(b-a for a,b in zip(times,times[1:]))
    # The first detected beat is often the second beat of the recording.
    # Keep the nearest preceding whole beats instead of deleting the lead-in.
    offset = round(times[0]/period)

    def locate(sec):
        i = bisect_right(times,sec)-1
        if i < 0:
            pos = (sec-times[0])/period
        elif i == len(times)-1:
            pos = i + (sec-times[i])/period
        else:
            pos = i + (sec-times[i])/(times[i+1]-times[i])
        return max(0, offset+pos)
    return locate


def notes_to_bars(notes_fb, beats_per_bar=4, beats_per_minute=120, beat_times=None,
                  chord_window=.065, tuning=None, max_fret=MAX_FRET):
    """Allow fractional beats including the last beat of every measure."""
    if not notes_fb:
        return []
    pos = beat_position(beat_times, beats_per_minute)
    tuning = tuning or STD_TUNING
    end = max(pos(n[2]) for n in notes_fb)
    count = max(1, ceil((end-1e-6)/beats_per_bar))
    bars = [{'index':i,'notes':[]} for i in range(count)]
    previous = -1
    for group in attacks(notes_fb, min(chord_window, 60/beats_per_minute*.18)):
        # Quantise to the editor's native 12 ticks per beat (triplets and
        # sixteenths). Near a clean subdivision, prefer the clean position.
        where = pos(group[0][1])*12
        tick = round(where/3)*3 if abs(where-round(where/3)*3) < .72 else round(where)
        tick = max(previous+1, tick)
        previous = tick
        index, local = divmod(tick, beats_per_bar*12)
        while index >= len(bars):
            bars.append({'index':len(bars),'notes':[]})
        if len(group) > 1:
            group = fingering(group, tuning, max_fret)
        ordered = sorted(group,key=lambda n:n[1])
        direction = None
        if len(ordered) >= 3 and ordered[-1][1]-ordered[0][1] > .014:
            delta = ordered[0][4] - ordered[-1][4]
            if abs(delta) >= 2:
                direction = 'down' if delta>0 else 'up'
        for pitch,start,stop,velocity,string,fret in ordered:
            item = {
                'beat':local/12, 'duration':round(max(1/12, pos(stop)-pos(start)),4),
                'string':int(string),'fret':int(fret),'pitch':int(pitch),
                'velocity':int(velocity),'start':round(float(start),4),
            }
            if direction:
                item['stroke'] = direction
            bars[index]['notes'].append(item)
    return bars
