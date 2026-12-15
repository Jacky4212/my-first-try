"""Run with python -m unittest discover -s guitar-transcriber (no recordings)."""
import io
import unittest
from types import SimpleNamespace
from threading import Event
from unittest.mock import patch

import numpy as np
import pretty_midi

from harmony import chord_path, pulse_map, harmony
from lead import melody
from lyrics import words
from score_grid import STD_TUNING, attacks, beat_position, midi_to_fretboard, notes_to_bars
from signal_analysis import check_cancel, RATE
from transcribe import export_midi, transcribe


class TimingTests(unittest.TestCase):
    def test_fourth_beat_fraction_and_late_tail(self):
        events = [(50,.125,.3,86),(55,1.5,1.72,82),(60,1.875,2.,87),(56,220.,221.,81)]
        bars = notes_to_bars(midi_to_fretboard(events),4,120,[.5,1,1.5,2])
        self.assertEqual([n["beat"] for n in bars[0]["notes"]],[.25,3,3.75])
        self.assertEqual(len(bars),111)
        self.assertEqual(bars[110]["notes"][0]["pitch"],56)

    def test_irregular_beats_and_tail(self):
        position=beat_position([0,.54,1.04,1.48,2.0],120)
        self.assertAlmostEqual(position(1.26),2.5)
        self.assertGreater(position(3),5)
        self.assertEqual(beat_position([],60)(1.5),1.5)

    def test_half_beat_profile_keeps_low_bass_and_internal_rests_but_not_trailing_silence(self):
        seconds = np.arange(0, 10, .05)
        body = np.zeros((12, len(seconds)))
        body[[2, 6, 9], :] = 1
        bass = np.zeros_like(body)
        bass[9] = 1
        energy = np.where((seconds < .5) | ((seconds >= 1) & (seconds < 4)), .1, 0.)
        before = body.copy()
        profile = pulse_map((body, bass, energy, seconds), [], 60, 10, locked=60)
        self.assertIs(profile["locked"], True)
        rows = profile["rows"]
        self.assertEqual(len(rows), 8)
        self.assertEqual(profile["ms"], list(range(0,4000,500)))
        self.assertTrue(all(len(row)==25 for row in rows))
        self.assertTrue(all(type(v) is int and 0<=v<=255 for row in rows for v in row))
        self.assertEqual(rows[1][0], 0)
        self.assertEqual(rows[6][0], 255)
        self.assertEqual(rows[0][1+2], 85)
        self.assertEqual(rows[0][13+9], 255)
        np.testing.assert_array_equal(body, before)
        quiet = pulse_map((body, bass, energy*0, seconds), [], 60, 10)
        self.assertFalse(quiet["locked"])
        self.assertEqual(quiet["rows"][0][0], 0)

    def test_source_clock_uses_recorded_beat_times(self):
        times = [0, .56, 1.06, 1.54, 2.04]
        seconds = np.arange(0, 2.05, .01)
        body = np.ones((12, len(seconds)))
        profile = pulse_map((body,body,np.ones_like(seconds),seconds), times, 120, 2.04)
        self.assertEqual(profile["ms"], [0,280,560,810,1060,1300,1540,1790])

    def test_guitar_only_separates_once_and_skips_lead_inference(self):
        source = np.ones((2, 44100), dtype=np.float32)
        backing = source*.25
        times = np.arange(0, 1, .05)
        body = np.zeros((12,len(times)))
        body[[0,4,7],:] = 1
        bass = np.zeros_like(body)
        bass[0] = 1
        feats = (body,bass,np.ones_like(times),times)
        with patch('transcribe.VOCAL_MODEL') as model, \
             patch('transcribe.read_audio',return_value=source), \
             patch('transcribe.accompaniment',return_value=backing) as separate, \
             patch('transcribe.mono',side_effect=lambda s:s[0,::2]), \
             patch('transcribe.beat_grid',return_value=(120,[],None)), \
             patch('transcribe.inference') as infer, \
             patch('transcribe.note_events',return_value=[(48,0,.5,90)]), \
             patch('transcribe.features',return_value=feats), \
             patch('transcribe.melody',return_value=[dict(pitch=64,beat=0,duration=1)]) as vocal:
            model.is_file.return_value = True
            guitar = transcribe('input', '.', 'check', keep=False, include_lead=False)
            self.assertEqual(guitar["status"],"done")
            self.assertTrue(guitar["separated"])
            self.assertEqual(guitar["melody"],[])
            self.assertEqual(guitar["mode"],"song")
            self.assertEqual(separate.call_count,1)
            self.assertEqual(infer.call_count,1)
            np.testing.assert_array_equal(infer.call_args.args[0],backing[0,::2])
            vocal.assert_not_called()
            dual = transcribe('input', '.', 'check', keep=False)
            self.assertEqual(infer.call_count,3)
            self.assertEqual(len(dual["melody"]),1)
            self.assertEqual(dual["bars"],guitar["bars"])
            self.assertEqual(dual["pulse"],guitar["pulse"])
            # Optional words get the separated voice. Pitch inference must
            # still run exactly once, on the backing, without a piano track.
            cues = [{"ms": 375, "text": "测试"}]
            with patch('transcribe.recognize',return_value=cues) as asr:
                text = transcribe('input', '.', 'check', keep=False,
                                  include_lead=False, include_lyrics=True)
                self.assertEqual(asr.call_count,1)
                np.testing.assert_array_equal(asr.call_args.args[0],(source-backing)[0,::2])
                self.assertEqual(infer.call_count,4)
                self.assertEqual(text["lyrics"],cues)
                self.assertEqual(text["lyricSource"],"asr")
                self.assertEqual(text["melody"],[])
                self.assertEqual(text["bars"],guitar["bars"])
                self.assertEqual(text["pulse"],guitar["pulse"])
                asr.side_effect = RuntimeError("offline")
                with self.assertLogs(level='ERROR'):
                    partial = transcribe('input', '.', 'check', keep=False,
                                         include_lead=False, include_lyrics=True)
                self.assertNotIn("lyrics",partial)
                self.assertEqual(partial["bars"],guitar["bars"])
                self.assertIn("听词",partial["warnings"][0])
                asr.side_effect = InterruptedError()
                cancelled = transcribe('input', '.', 'check', keep=False,
                                       include_lead=False, include_lyrics=True)
                self.assertEqual(cancelled['status'],'cancelled')
                solo = transcribe('input', '.', 'check', keep=False, remove_vocals=False,
                                  include_lead=False, include_lyrics=True)
                self.assertEqual(solo["status"],"done")
                self.assertEqual(asr.call_count,3)
            model.is_file.return_value = False
            fallback = transcribe('input', '.', 'check', keep=False)
            self.assertFalse(fallback["separated"])
            self.assertTrue(fallback["warnings"])
            self.assertEqual(fallback["melody"],[])
            solo = transcribe('input', '.', 'check', keep=False, remove_vocals=False)
            self.assertEqual(solo["mode"],"guitar")
            self.assertFalse(solo["separated"])
            self.assertFalse(solo["warnings"])

    def test_timed_words_do_not_import_melody_or_false_silence(self):
        def segment(text, prob=0, logprob=-.4):
            return SimpleNamespace(text=text, end=3, no_speech_prob=prob, avg_logprob=logprob,
                                   words=[SimpleNamespace(word=c, start=1.875+i*.125)
                                          for i,c in enumerate(text)])
        segments = [segment("天气，",.93),segment("弱",.96,-1),segment("重复"*8),segment("演唱 测试")]
        self.assertEqual(words(segments,5,lambda _:None,None),[
            {"ms":1875,"text":"天"},{"ms":2000,"text":"气，"}])
        flag = Event()
        flag.set()
        with self.assertRaises(InterruptedError):
            words(segments,5,lambda _:None,flag)

    def test_fingering_does_not_correct_by_changing_pitches(self):
        events=[(p,0,.5,75) for p in (39,40,41,47,52,56,60,64,89)]
        chosen=midi_to_fretboard(events)
        self.assertEqual(len(chosen),6)
        self.assertEqual(len({n[4] for n in chosen}),6)
        for p,_,_,_,string,fret in chosen:
            self.assertEqual(STD_TUNING[string-1]+fret,p)
            self.assertTrue(0<=fret<=24)
        self.assertEqual(midi_to_fretboard([(33,0,1,70)]),[])

    def test_fast_run_not_chain_merged(self):
        events=[(48+i,i*.05,i*.05+.12,82) for i in range(7)]
        self.assertEqual([len(g) for g in attacks(events,.065)],[2,2,2,1])
        up=[(64,0,1,80),(59,.02,1,80),(55,.04,1,80)]
        down=[(55,0,1,80),(59,.02,1,80),(64,.04,1,80)]
        for chord,stroke in ((up,"up"),(down,"down")):
            bar=notes_to_bars(midi_to_fretboard(chord))[0]
            self.assertEqual({n["stroke"] for n in bar["notes"]},{stroke})

    def test_lead_preserves_silence_and_avoids_polyphonic_noise(self):
        n=300
        frames=np.zeros((n,88))
        frames[45:108,60-21]=.86
        frames[70:77,72-21]=.61
        frames[180:230,62-21]=.89
        f0=np.where(np.arange(n)<130,60,62)
        y=np.zeros(3*RATE,dtype=np.float32)
        y[RATE//3:RATE+RATE//5]=.08
        y[3*RATE//2:5*RATE//2]=.08
        notes=melody((frames,np.zeros_like(frames),.01),y,60,[],f0=f0)
        self.assertEqual([n["pitch"] for n in notes],[60,62])
        self.assertGreater(notes[1]["beat"]-notes[0]["beat"],1)
        self.assertEqual(melody((frames,np.zeros_like(frames),.01),np.zeros_like(y),60,[],f0=f0),[])

    def test_real_harmony_change_between_same_chords_and_silence(self):
        chroma=np.zeros((4,12))
        bass=np.zeros_like(chroma)
        for i,root in enumerate([0,7,0]):
            chroma[i,[root,(root+4)%12,(root+7)%12]]=1
            bass[i,root]=1
        path,_=chord_path(chroma,bass,np.array([False,False,False,True]))
        self.assertEqual([name for name,_ in path],["C","G","C","N.C."])

    def test_half_beat_change_requires_a_chord_and_not_just_a_bass_walk(self):
        for meter in (3, 4):
            t = np.arange(meter*20) / 20
            body = np.zeros((12, len(t)))
            bass = np.zeros_like(body)
            for i, root in enumerate([0, 7] + [9]*(meter*2-2)):
                span = slice(i*10, (i+1)*10)
                body[[root, (root+(3 if root == 9 else 4))%12, (root+7)%12], span] = 1
                bass[root, span] = 1
            feats = (body, bass, np.ones_like(t), t)
            _, bars = harmony(feats, [], 60, meter, 1)
            self.assertEqual([(c["beat"],c["name"]) for c in bars[0]],
                             [(0,"C"),(.5,"G"),(1,"Am")])
            body[:] = 0
            body[[0,4,7],:] = 1
            _, bars = harmony(feats, [], 60, meter, 1)
            self.assertFalse(any(c["beat"] == .5 for c in bars[0]))

    def test_midi_separates_vocal_and_guitar_with_correct_meter(self):
        target=io.BytesIO()
        export_midi(target,{"tempo":90,"meter":3,"bars":[{"index":1,"notes":[
            {"pitch":47,"velocity":90,"beat":.5,"duration":.25}]}],
            "melody":[{"pitch":63,"beat":3.5,"duration":1.5}]})
        target.seek(0)
        midi=pretty_midi.PrettyMIDI(target)
        self.assertEqual([i.program for i in midi.instruments],[25,0])
        self.assertEqual(midi.time_signature_changes[0].numerator,3)
        self.assertAlmostEqual(midi.instruments[0].notes[0].start,midi.instruments[1].notes[0].start)
        self.assertAlmostEqual(midi.instruments[0].notes[0].start,3.5*60/90,places=4)

    def test_cancelled_work(self):
        flag=Event()
        flag.set()
        with self.assertRaises(InterruptedError):
            check_cancel(flag)


if __name__=="__main__":
    unittest.main()
