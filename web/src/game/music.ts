/**
 * Procedural background music: a looping synthwave/chiptune track generated
 * with the Web Audio API (no audio files). Notes are scheduled slightly ahead
 * of time from a timer so playback stays steady even when frames drop.
 *
 * Intensity 0 = calm (bass, pads, soft drums), 1 = normal play (adds the
 * arpeggio and hats), 2 = multiball (adds a lead melody and plays faster).
 */

import { SONGS } from './songs';
import type { Song } from './songs';

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Softer waveforms need more gain to sound equally loud. */
const WAVE_GAIN: Record<OscillatorType, number> = { sine: 1.6, triangle: 1.3, square: 0.8, sawtooth: 0.8, custom: 1 };

export class Music {
  private ctx: AudioContext;
  private out: GainNode;
  private filter: BiquadFilterNode;
  private noise: AudioBuffer;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextTime = 0;
  private step = 0; // 16th-note counter
  private song: Song = SONGS['wizards-tower'];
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

  /** Switch to another table's tune (starts from its first bar). */
  setSong(song: Song): void {
    if (song === this.song) return;
    this.song = song;
    this.step = 0;
  }

  get title(): string {
    return this.song.title;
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

  private get stepsPerBar(): number {
    return this.song.beatsPerBar * 4;
  }

  private get stepDur(): number {
    const bpm = this.intensity === 2 ? this.song.bpmMultiball : this.song.bpm;
    return 60 / bpm / 4;
  }

  private schedule(): void {
    if (!this.playing) return;
    // if the tab was throttled, skip ahead instead of firing a burst of notes
    if (this.nextTime < this.ctx.currentTime - 0.2) this.nextTime = this.ctx.currentTime + 0.05;
    const loop = this.stepsPerBar * this.song.progression.length;
    while (this.nextTime < this.ctx.currentTime + 0.2) {
      this.playStep(this.step % loop, this.nextTime);
      this.nextTime += this.stepDur;
      this.step = (this.step + 1) % loop;
    }
  }

  private playStep(step: number, t: number): void {
    const S = this.song;
    const spb = this.stepsPerBar;
    const bar = Math.floor(step / spb);
    const s = step % spb;
    const chord = S.progression[bar];
    const base = S.key + chord.root;
    const I = this.intensity;
    const d = this.stepDur;
    const tone = (k: number) => chord.tones[k % chord.tones.length] + 12 * Math.floor(k / chord.tones.length);

    // drums (hats join in from normal intensity, extra 16th hats in multiball)
    if (S.kick.includes(s)) this.kick(t);
    if (S.snare.includes(s)) this.snare(t, I === 0 ? 0.05 : 0.1);
    if (I >= 1 && S.hat.includes(s)) this.hat(t, s % 4 === 2 ? 0.05 : 0.03);
    if (I === 2 && s % 2 === 1 && !S.hat.includes(s)) this.hat(t, 0.018);

    // bass
    const b = S.bass[s];
    if (b !== null && b !== undefined) this.voice(S.bassWave, midi(base - 12 + b), t, d * 1.6, 0.1 * WAVE_GAIN[S.bassWave], 700);

    // pad: the whole chord held for the bar
    if (s === 0) {
      for (const c of chord.tones) this.voice(S.padWave, midi(base + c + 12), t, d * (spb - 0.5), (I === 0 ? 0.045 : 0.03) * WAVE_GAIN[S.padWave], 2200, 0.25);
    }

    if (I >= 1) {
      // arpeggio
      const a = S.arp[s];
      if (a !== null && a !== undefined) this.voice(S.arpWave, midi(base + 12 * S.arpOctave + tone(a)), t, d * 0.9, 0.026 * WAVE_GAIN[S.arpWave], 3600);
      // chord stabs
      if (S.stabs?.includes(s)) for (const c of chord.tones) this.voice(S.padWave, midi(base + c + 12), t, d * 1.2, 0.03 * WAVE_GAIN[S.padWave], 3000);
    }

    // multiball lead melody (8th notes)
    if (I === 2 && s % 2 === 0) {
      const n = S.lead[bar * (spb / 2) + s / 2];
      if (n !== null && n !== undefined) this.voice(S.leadWave, midi(S.key + n + 12), t, d * 1.8, 0.042 * WAVE_GAIN[S.leadWave], 4200, 0.01, true);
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
