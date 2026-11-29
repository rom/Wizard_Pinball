/**
 * Procedural background music: a looping synthwave/chiptune track generated
 * with the Web Audio API (no audio files). Notes are scheduled slightly ahead
 * of time from a timer so playback stays steady even when frames drop.
 *
 * Intensity 0 = calm (bass, pads, soft drums), 1 = normal play (adds the
 * arpeggio and hats), 2 = multiball (adds a lead melody and plays faster).
 */

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// i - VI - III - VII progression (A minor: Am F C G), as semitone offsets from the key root.
const PROGRESSION: { root: number; chord: number[] }[] = [
  { root: 0, chord: [0, 3, 7] },
  { root: -4, chord: [0, 4, 7] },
  { root: 3, chord: [0, 4, 7] },
  { root: -2, chord: [0, 4, 7] },
];

// Lead melody for multiball: one entry per 8th note across the 4 bars (null = rest).
const LEAD: (number | null)[] = [
  12, null, 15, 14, 12, null, 10, 12,
  8, null, 12, 15, 17, 15, 12, null,
  15, null, 19, 17, 15, null, 12, 15,
  14, null, 12, 10, 7, null, 10, null,
];

export class Music {
  private ctx: AudioContext;
  private out: GainNode;
  private filter: BiquadFilterNode;
  private noise: AudioBuffer;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextTime = 0;
  private step = 0; // 16th-note counter
  private key = 57; // A3
  intensity = 1;
  playing = false;

  constructor(ctx: AudioContext, destination: AudioNode, noise: AudioBuffer) {
    this.ctx = ctx;
    this.noise = noise;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 5200;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.filter.connect(this.out);
    this.out.connect(destination);
  }

  setVolume(v: number, enabled: boolean): void {
    const target = enabled ? Math.max(0, Math.min(1, v)) * 0.55 : 0;
    this.out.gain.setTargetAtTime(target, this.ctx.currentTime, 0.15);
  }

  /** Transpose the track (semitones from A). Each table gets its own key. */
  setKey(semitones: number): void {
    this.key = 57 + semitones;
  }

  setIntensity(level: number): void {
    this.intensity = Math.max(0, Math.min(2, level));
    // brighter mix when things heat up
    this.filter.frequency.setTargetAtTime(this.intensity === 0 ? 1800 : this.intensity === 1 ? 5200 : 9000, this.ctx.currentTime, 0.3);
  }

  start(): void {
    if (this.playing) return;
    this.playing = true;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.schedule(), 40);
    this.schedule();
  }

  stop(): void {
    this.playing = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Restart the song from the first bar. */
  rewind(): void {
    this.step = 0;
  }

  private get stepDur(): number {
    const bpm = this.intensity === 2 ? 132 : 116;
    return 60 / bpm / 4;
  }

  private schedule(): void {
    if (!this.playing) return;
    // if the tab was throttled, skip ahead instead of firing a burst of notes
    if (this.nextTime < this.ctx.currentTime - 0.2) this.nextTime = this.ctx.currentTime + 0.05;
    while (this.nextTime < this.ctx.currentTime + 0.2) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += this.stepDur;
      this.step = (this.step + 1) % 64;
    }
  }

  private playStep(step: number, t: number): void {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const { root, chord } = PROGRESSION[bar];
    const base = this.key + root;
    const I = this.intensity;

    // drums
    if (s % 8 === 0) this.kick(t);
    if (s === 8 && I >= 1) this.kick(t + this.stepDur * 0.5);
    if (s % 8 === 4) this.snare(t, I === 0 ? 0.05 : 0.11);
    if (I >= 1 && s % 2 === 0) this.hat(t, s % 4 === 2 ? 0.05 : 0.025);
    if (I === 2 && s % 2 === 1) this.hat(t, 0.02);

    // bass: driving 8ths with an octave hop
    if (s % 2 === 0) {
      const n = base - 12 + (s % 8 === 6 ? 12 : 0);
      this.voice('sawtooth', midi(n), t, this.stepDur * 1.6, 0.11, 700);
    }

    // pad: whole-bar chord
    if (s === 0) {
      for (const c of chord) this.voice('triangle', midi(base + c + 12), t, this.stepDur * 15.5, I === 0 ? 0.05 : 0.035, 2400, 0.25);
    }

    // arpeggio
    if (I >= 1) {
      const seq = [0, 1, 2, 1, 2, 0, 1, 2];
      const c = chord[seq[s % 8]] + (s >= 8 ? 12 : 0);
      this.voice('square', midi(base + c + 24), t, this.stepDur * 0.9, 0.028, 3500);
    }

    // multiball lead
    if (I === 2 && s % 2 === 0) {
      const n = LEAD[bar * 8 + s / 2];
      if (n !== null) this.voice('sawtooth', midi(this.key + n + 12), t, this.stepDur * 1.8, 0.045, 4200, 0.01, true);
    }
  }

  private voice(type: OscillatorType, freq: number, t: number, dur: number, vol: number, cutoff: number, attack = 0.005, vibrato = false): void {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (vibrato) {
      const lfo = c.createOscillator();
      const lg = c.createGain();
      lfo.frequency.value = 5.5;
      lg.gain.value = freq * 0.008;
      lfo.connect(lg);
      lg.connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.05);
    }
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + Math.max(attack, dur * 0.6));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f);
    f.connect(g);
    g.connect(this.filter);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private kick(t: number): void {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g);
    g.connect(this.filter);
    o.start(t);
    o.stop(t + 0.2);
  }

  private snare(t: number, vol: number): void {
    this.noiseHit(t, vol, 1800, 0.12, 'bandpass');
  }

  private hat(t: number, vol: number): void {
    this.noiseHit(t, vol, 8000, 0.04, 'highpass');
  }

  private noiseHit(t: number, vol: number, freq: number, dur: number, type: BiquadFilterType): void {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.filter);
    src.start(t, Math.random() * 0.3);
    src.stop(t + dur + 0.02);
  }
}
