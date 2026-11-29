/**
 * One original tune per table. Each song is plain data that the procedural
 * synthesizer in music.ts plays: tempo, key, a 4-bar chord progression, and
 * step patterns (16th notes) for bass, arpeggio, chord stabs and drums, plus a
 * lead melody (8th notes) that only plays during multiball.
 *
 * Notes are semitone offsets: chord tones from the chord root, bass from the
 * chord root, melody from the song's key root.
 */

type Rest = null;
const _: Rest = null;

export interface Chord {
  /** Chord root, semitones from the key root. */
  root: number;
  /** Chord tones, semitones from the chord root. */
  tones: number[];
}

export interface Song {
  title: string;
  /** Key root as a MIDI note (around octave 3). */
  key: number;
  bpm: number;
  /** Tempo during multiball. */
  bpmMultiball: number;
  /** 4 = common time, 3 = waltz. */
  beatsPerBar: 3 | 4;
  progression: Chord[];
  /** One entry per 16th step of a bar: semitones above the chord root (an octave below the key), or rest. */
  bass: (number | Rest)[];
  bassWave: OscillatorType;
  /** Index into the chord tones; indices past the end climb an octave. */
  arp: (number | Rest)[];
  arpWave: OscillatorType;
  /** Octaves above the key for the arpeggio. */
  arpOctave: number;
  /** Steps where the whole chord is struck briefly (e.g. the "pah-pah" of a waltz). */
  stabs?: number[];
  padWave: OscillatorType;
  kick: number[];
  snare: number[];
  hat: number[];
  /** Lead melody, one entry per 8th note across the whole progression. */
  lead: (number | Rest)[];
  leadWave: OscillatorType;
}

const MIN = [0, 3, 7];
const MAJ = [0, 4, 7];
const MIN7 = [0, 3, 7, 10];
const MAJ7 = [0, 4, 7, 11];
const POWER = [0, 7, 12];

export const SONGS: Record<string, Song> = {
  'wizards-tower': {
    title: 'Spellbook',
    key: 57, // A minor
    bpm: 116,
    bpmMultiball: 132,
    beatsPerBar: 4,
    progression: [
      { root: 0, tones: MIN },
      { root: -4, tones: MAJ },
      { root: 3, tones: MAJ },
      { root: -2, tones: MAJ },
    ],
    bass: [0, _, 0, _, 0, _, 12, _, 0, _, 0, _, 0, _, 12, _],
    bassWave: 'sawtooth',
    arp: [0, 1, 2, 1, 2, 0, 1, 2, 3, 4, 5, 4, 5, 3, 4, 5],
    arpWave: 'square',
    arpOctave: 2,
    padWave: 'triangle',
    kick: [0, 8, 10],
    snare: [4, 12],
    hat: [0, 2, 4, 6, 8, 10, 12, 14],
    lead: [12, _, 15, 14, 12, _, 10, 12, 8, _, 12, 15, 17, 15, 12, _, 15, _, 19, 17, 15, _, 12, 15, 14, _, 12, 10, 7, _, 10, _],
    leadWave: 'sawtooth',
  },

  'crystal-cavern': {
    title: 'Crystal Echoes',
    key: 52, // E dorian
    bpm: 100,
    bpmMultiball: 116,
    beatsPerBar: 4,
    progression: [
      { root: 0, tones: MIN7 },
      { root: 5, tones: MAJ },
      { root: 0, tones: MIN7 },
      { root: -2, tones: MAJ },
    ],
    bass: [0, _, _, _, _, _, 7, _, 0, _, _, _, 12, _, _, _],
    bassWave: 'triangle',
    // bell-like notes with an echo three steps later
    arp: [0, _, _, 0, 2, _, _, 2, 4, _, _, 4, 3, _, _, 3],
    arpWave: 'sine',
    arpOctave: 3,
    padWave: 'sine',
    kick: [0, 10],
    snare: [8],
    hat: [2, 6, 10, 14],
    lead: [7, _, 10, 12, 14, _, 12, 10, 9, _, 12, 14, 12, 9, 5, _, 7, 10, 12, 15, 14, _, 12, _, 14, _, 10, 12, 14, 17, 14, _],
    leadWave: 'triangle',
  },

  'starfall-arcade': {
    title: 'Starfall',
    key: 48, // C major
    bpm: 128,
    bpmMultiball: 144,
    beatsPerBar: 4,
    progression: [
      { root: 0, tones: MAJ },
      { root: 7, tones: MAJ },
      { root: -3, tones: MIN },
      { root: 5, tones: MAJ },
    ],
    bass: [0, _, 12, _, 0, _, 12, _, 0, _, 12, _, 0, _, 12, _],
    bassWave: 'square',
    arp: [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 0, 1, 2, 3, 4, 5],
    arpWave: 'square',
    arpOctave: 2,
    padWave: 'triangle',
    kick: [0, 4, 8, 12],
    snare: [4, 12],
    hat: [2, 6, 10, 14],
    lead: [12, 12, 16, 12, 19, _, 16, 12, 14, _, 11, 14, 19, 17, 14, _, 12, 9, 12, 16, 21, _, 19, 16, 17, 16, 14, 12, 14, _, 12, _],
    leadWave: 'square',
  },

  'thunder-forge': {
    title: 'Thunder Forge',
    key: 50, // D phrygian
    bpm: 138,
    bpmMultiball: 156,
    beatsPerBar: 4,
    progression: [
      { root: 0, tones: POWER },
      { root: 1, tones: POWER },
      { root: 0, tones: POWER },
      { root: -2, tones: POWER },
    ],
    // chugging 16ths
    bass: [0, 0, 0, 0, 0, 0, 12, 0, 0, 0, 0, 0, 0, 0, 7, 0],
    bassWave: 'sawtooth',
    arp: [0, _, _, 1, _, _, 0, _, 2, _, _, 1, _, _, 0, _],
    arpWave: 'sawtooth',
    arpOctave: 1,
    padWave: 'sawtooth',
    kick: [0, 3, 6, 8, 11, 14],
    snare: [4, 12],
    hat: [0, 2, 4, 6, 8, 10, 12, 14],
    lead: [0, 0, 3, 5, 7, _, 5, 3, 8, 7, 8, 10, 13, _, 12, 8, 12, _, 10, 7, 8, 7, 5, 3, 5, 3, 1, 0, 1, _, 0, _],
    leadWave: 'sawtooth',
  },

  'dragons-keep': {
    title: 'Dragon March',
    key: 55, // G harmonic minor
    bpm: 96,
    bpmMultiball: 112,
    beatsPerBar: 4,
    progression: [
      { root: 0, tones: MIN },
      { root: 5, tones: MIN },
      { root: -5, tones: MAJ },
      { root: 0, tones: MIN },
    ],
    bass: [0, _, _, _, 7, _, _, _, 0, _, _, _, 7, _, 0, _],
    bassWave: 'sawtooth',
    arp: [0, _, _, 1, 2, _, _, _, 0, _, _, 1, 2, _, _, _],
    arpWave: 'sawtooth',
    arpOctave: 1,
    padWave: 'sawtooth',
    kick: [0, 8],
    // marching snare with a roll into the next bar
    snare: [4, 12, 13, 14, 15],
    hat: [0, 4, 8, 12],
    lead: [7, _, 7, 8, 7, 5, 3, 2, 5, _, 8, 12, 15, 12, 8, 5, 11, _, 14, 11, 7, _, 11, 14, 12, 11, 12, 15, 19, _, 12, _],
    leadWave: 'sawtooth',
  },

  'clockwork-observatory': {
    title: 'Clockwork',
    key: 53, // F lydian
    bpm: 108,
    bpmMultiball: 124,
    beatsPerBar: 4,
    progression: [
      { root: 0, tones: MAJ7 },
      { root: 2, tones: MAJ },
      { root: 5, tones: MAJ },
      { root: 0, tones: MAJ },
    ],
    // staccato root / fifth, like a ticking mechanism
    bass: [0, _, 7, _, 0, _, 7, _, 0, _, 7, _, 0, _, 7, _],
    bassWave: 'square',
    arp: [0, _, 2, _, 1, _, 3, _, 2, _, 4, _, 3, _, 5, _],
    arpWave: 'square',
    arpOctave: 2,
    padWave: 'triangle',
    kick: [0, 8],
    snare: [6, 14],
    hat: [0, 4, 8, 12],
    lead: [12, 16, 19, 16, 12, 16, 19, 24, 14, 18, 21, 18, 14, _, 18, _, 17, 21, 24, 21, 17, 14, 12, 9, 12, _, 7, _, 4, 7, 12, _],
    leadWave: 'square',
  },

  'arcane-carnival': {
    title: 'Arcane Carnival Waltz',
    key: 58, // B-flat major, 3/4
    bpm: 168,
    bpmMultiball: 184,
    beatsPerBar: 3,
    progression: [
      { root: 0, tones: MAJ },
      { root: 5, tones: MAJ },
      { root: -5, tones: MAJ },
      { root: 0, tones: MAJ },
    ],
    // oom …
    bass: [0, _, _, _, _, _, _, _, _, _, _, _],
    bassWave: 'triangle',
    arp: [_, _, 2, _, _, _, 1, _, _, _, 0, _],
    arpWave: 'triangle',
    arpOctave: 2,
    // … pah-pah
    stabs: [4, 8],
    padWave: 'square',
    kick: [0],
    snare: [4, 8],
    hat: [],
    lead: [12, _, 16, 19, 16, 12, 17, _, 21, 24, 21, 17, 19, 18, 19, 14, 11, 7, 12, 16, 19, 24, _, _],
    leadWave: 'square',
  },

  'celestial-citadel': {
    title: 'Celestial',
    key: 57, // A lydian
    bpm: 88,
    bpmMultiball: 104,
    beatsPerBar: 4,
    progression: [
      { root: 0, tones: MAJ7 },
      { root: 2, tones: MAJ },
      { root: 4, tones: MIN },
      { root: 2, tones: MAJ },
    ],
    bass: [0, _, _, _, _, _, _, _, 12, _, _, _, _, _, _, _],
    bassWave: 'sine',
    arp: [0, _, 1, _, 2, _, 3, _, 4, _, 5, _, 6, _, 5, _],
    arpWave: 'sine',
    arpOctave: 2,
    padWave: 'sine',
    kick: [0],
    snare: [],
    hat: [4, 12],
    lead: [16, _, _, 19, 18, _, 16, _, 18, _, 21, _, 23, 21, 18, _, 16, _, 19, 23, 21, _, 19, _, 18, _, 14, _, 11, _, _, _],
    leadWave: 'triangle',
  },

  'leviathan-depths': {
    title: 'Abyss',
    key: 48, // C minor
    bpm: 80,
    bpmMultiball: 96,
    beatsPerBar: 4,
    progression: [
      { root: 0, tones: MIN },
      { root: -4, tones: MAJ },
      { root: 5, tones: MIN },
      { root: -5, tones: MAJ },
    ],
    bass: [0, _, _, _, _, _, _, 0, _, _, 0, _, _, _, _, _],
    bassWave: 'sine',
    // a lonely sonar ping
    arp: [0, _, _, _, _, _, _, _, _, _, 3, _, _, _, _, _],
    arpWave: 'sine',
    arpOctave: 3,
    padWave: 'triangle',
    kick: [0, 7, 10],
    snare: [8],
    hat: [2, 6, 10, 14],
    lead: [0, _, _, 3, 2, _, 0, _, 3, _, 0, _, 8, 7, 3, _, 5, _, 8, _, 12, _, 8, 5, 7, _, 11, _, 14, 12, 11, _],
    leadWave: 'sawtooth',
  },

  'grand-arcanum': {
    title: 'Grand Arcanum',
    key: 50, // D minor, Andalusian cadence
    bpm: 124,
    bpmMultiball: 140,
    beatsPerBar: 4,
    progression: [
      { root: 0, tones: MIN },
      { root: -2, tones: MAJ },
      { root: -4, tones: MAJ },
      { root: -5, tones: MAJ },
    ],
    bass: [0, _, 0, 7, 0, _, 12, _, 0, _, 0, 7, 0, _, 12, 7],
    bassWave: 'sawtooth',
    arp: [0, 1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5, 6, 5, 4, 3],
    arpWave: 'square',
    arpOctave: 2,
    padWave: 'sawtooth',
    kick: [0, 6, 8, 14],
    snare: [4, 12],
    hat: [0, 2, 4, 6, 8, 10, 12, 14, 15],
    lead: [12, _, 15, 14, 12, 10, 12, 15, 17, _, 14, 10, 14, 17, 22, _, 20, 19, 17, 15, 12, _, 15, 17, 19, _, 14, 11, 7, 11, 14, _],
    leadWave: 'sawtooth',
  },
};

/** The tune for a table (falls back to the first song). */
export function songFor(tableId: string): Song {
  return SONGS[tableId] ?? SONGS['wizards-tower'];
}
