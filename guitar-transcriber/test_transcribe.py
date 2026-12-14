"""Run with python -m unittest discover -s guitar-transcriber (no recordings)."""
import io
import unittest
from threading import Event

import numpy as np
import pretty_midi

from harmony import chord_path
from lead import melody
from score_grid import STD_TUNING, attacks, beat_position, midi_to_fretboard, notes_to_bars
from signal_analysis import check_cancel, RATE
from transcribe import export_midi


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
