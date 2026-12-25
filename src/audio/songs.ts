import type { ThemeId } from '../sim/levels';

const NAMES: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

export function midi(note: string): number {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(note);
  if (!m) throw new Error(`bad note ${note}`);
  return NAMES[m[1]!]! + (Number(m[2]) + 1) * 12;
}
export const hz = (m: number): number => 440 * 2 ** ((m - 69) / 12);

export interface Chord {
  root: number;
  /** Pad voicing, low to high. */
  notes: number[];
}

/** "Am", "F", "Bdim"... voiced so that neighbouring chords stay close together. */
export function chord(name: string): Chord {
  const m = /^([A-G][#b]?)(m|dim|sus)?$/.exec(name);
  if (!m) throw new Error(`bad chord ${name}`);
  const pc = NAMES[m[1]!]!;
  const shape = m[2] === 'm' ? [0, 3, 7] : m[2] === 'dim' ? [0, 3, 6] : m[2] === 'sus' ? [0, 5, 7] : [0, 4, 7];
  const notes = shape.map((s) => 55 + ((pc + s - 55 + 120) % 12)).sort((a, b) => a - b);
  return { root: 36 + ((pc - 4 + 12) % 12) + 4 - 12, notes: [...notes, notes[0]! + 12] };
}

export interface Note {
  step: number;
  len: number;
  midi: number;
}
/** One string per bar: "E5:6 D5:2 -:8", lengths in sixteenths. */
export function melody(bars: string[]): Note[] {
  const out: Note[] = [];
  bars.forEach((bar, b) => {
    let step = b * 16;
    for (const token of bar.split(' ')) {
      const [n, l] = token.split(':') as [string, string];
      if (n !== '-') out.push({ step, len: Number(l), midi: midi(n) });
      step += Number(l);
    }
    if (step !== (b + 1) * 16) throw new Error(`bar ${b} "${bar}" is ${step - b * 16} steps long`);
  });
  return out;
}

export interface Song {
  bpm: number;
  chords: Chord[];
  lead: Note[];
  /** Sixteenths: chord-tone index, or -1 for a rest. */
  arp: number[];
  /** Semitones above the root for each sixteenth; null is a rest. */
  bass: (number | null)[];
  kick: number[];
  snare: number[];
  hat: string;
  drive: number;
  bright: number;
  leadTone: 'saw' | 'bell' | 'square';
  swing: number;
}

const _ = null;
const song = (s: Omit<Song, 'chords' | 'lead'> & { chords: string; lead: string[] }): Song => ({ ...s, chords: s.chords.split(' ').map(chord), lead: melody(s.lead) });

export const SONGS: Record<ThemeId, Song> = {
  sunset: song({
    bpm: 104,
    chords: 'Am F C G Am F Dm E',
    lead: ['E5:6 D5:2 C5:4 A4:4', 'C5:6 B4:2 A4:8', 'G4:4 C5:4 E5:4 G5:4', 'D5:12 -:4', 'E5:6 G5:2 A5:4 E5:4', 'F5:6 E5:2 C5:8', 'D5:4 E5:4 F5:4 A5:4', 'G#5:8 E5:6 -:2'],
    arp: [0, 2, 1, 3, 2, 4, 3, 5, 4, 3, 5, 4, 2, 3, 1, 2],
    bass: [0, _, 0, 0, _, 0, 0, 12, 0, _, 0, 0, _, 0, 12, 7],
    kick: [0, 4, 8, 12],
    snare: [4, 12],
    hat: '..x...x...x...xx',
    drive: 1.2,
    bright: 1,
    leadTone: 'saw',
    swing: 0,
  }),
  harbor: song({
    bpm: 88,
    chords: 'Dm Bb F C Dm Bb Gm A',
    lead: ['A4:6 F4:2 D5:8', 'C5:4 D5:4 Bb4:8', 'A4:6 G4:2 F4:4 A4:4', 'G4:12 -:4', 'D5:6 E5:2 F5:8', 'E5:4 D5:4 Bb4:8', 'G4:4 Bb4:4 D5:4 F5:4', 'E5:8 C#5:8'],
    arp: [0, -1, 2, 3, -1, 1, 4, -1, 2, -1, 5, 3, -1, 4, 2, -1],
    bass: [0, _, _, 0, _, _, 0, _, _, 0, _, 0, 12, _, 7, _],
    kick: [0, 7, 10],
    snare: [8],
    hat: 'x.xxx.xxx.xxx.xo',
    drive: 1,
    bright: 0.75,
    leadTone: 'bell',
    swing: 0.12,
  }),
  mainframe: song({
    bpm: 122,
    chords: 'Em Em F Em Em G F B',
    lead: ['E5:3 E5:3 G5:2 -:8', 'E5:3 D5:3 B4:2 -:8', 'F5:3 F5:3 A5:2 C6:4 A5:4', 'B5:8 -:8', 'E5:3 E5:3 G5:2 B5:4 G5:4', 'D5:3 D5:3 G5:2 -:8', 'C5:4 F5:4 A5:4 F5:4', 'D#5:6 F#5:6 B5:4'],
    arp: [0, 0, 3, 0, 0, 4, 0, 3, 0, 0, 5, 0, 4, 0, 3, 2],
    bass: [0, 0, 12, 0, 0, 12, 0, 0, 0, 12, 0, 0, 1, 0, 12, 10],
    kick: [0, 4, 8, 12, 14],
    snare: [4, 12],
    hat: 'x.o.x.o.x.o.x.ox',
    drive: 2.6,
    bright: 1.15,
    leadTone: 'square',
    swing: 0,
  }),
  horizon: song({
    bpm: 112,
    chords: 'F#m D A E F#m D Bm C#',
    lead: ['C#5:8 F#5:8', 'A5:6 G#5:2 F#5:8', 'E5:8 C#5:4 E5:4', 'B5:12 G#5:4', 'A5:6 G#5:2 F#5:4 C#5:4', 'D5:8 F#5:8', 'B4:4 D5:4 F#5:4 A5:4', 'G#5:10 F5:6'],
    arp: [0, 3, 2, 5, 1, 4, 3, 5, 0, 3, 2, 5, 4, 2, 3, 1],
    bass: [0, _, 0, 12, 0, _, 0, 12, 0, _, 0, 12, 0, 7, 12, 7],
    kick: [0, 4, 8, 12],
    snare: [4, 12],
    hat: '..x...x...x.x.x.',
    drive: 1.6,
    bright: 1.05,
    leadTone: 'saw',
    swing: 0,
  }),
};
