import type { SoundName } from './engine';

type Ctx = AudioContext;

/**
 * Procedural sound effects using the Web Audio API – no audio files required.
 * The AudioContext is created/resumed lazily on the first user gesture, which
 * Safari and Chrome require.
 */
export class SoundFx {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private lastPlayed: Partial<Record<SoundName, number>> = {};
  muted = false;
  volume = 0.7;

  unlock(): void {
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined =
        (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      this.applyVolume();
      const len = this.ctx.sampleRate * 0.5;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyVolume();
  }

  setVolume(v: number): void {
    this.volume = v;
    this.applyVolume();
  }

  private applyVolume(): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.6, this.ctx.currentTime, 0.01);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, q = 1, delay = 0, type: BiquadFilterType = 'bandpass'): void {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.master!);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  private notes(freqs: number[], step: number, type: OscillatorType, vol: number, dur = 0.12): void {
    freqs.forEach((f, i) => this.tone(type, f, f * 1.001, dur, vol, i * step));
  }

  play(name: SoundName, intensity = 1): void {
    if (!this.ctx || !this.master || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // throttle identical sounds
    const last = this.lastPlayed[name] ?? -1;
    if (now - last < 0.03) return;
    this.lastPlayed[name] = now;
    const k = Math.max(0.05, Math.min(1, intensity));
    switch (name) {
      case 'flipperUp':
        this.noise(0.05, 0.5 * k, 1800, 0.8);
        this.tone('square', 140, 60, 0.07, 0.25 * k);
        break;
      case 'flipperDown':
        this.noise(0.04, 0.2 * k, 900, 1);
        break;
      case 'bumper':
        this.tone('square', 520, 180, 0.12, 0.3);
        this.noise(0.06, 0.35, 2500, 1.5);
        break;
      case 'sling':
        this.tone('sawtooth', 300, 90, 0.08, 0.25);
        this.noise(0.05, 0.4, 3500, 2);
        break;
      case 'target':
        this.tone('triangle', 880, 660, 0.1, 0.35);
        this.noise(0.04, 0.3, 1200, 2);
        break;
      case 'bankComplete':
        this.notes([523, 659, 784, 1047, 1319], 0.07, 'square', 0.18, 0.16);
        break;
      case 'lane':
        this.tone('sine', 1320 * (0.8 + k * 0.2), 1320, 0.14, 0.25 * k);
        this.tone('sine', 1980, 1980, 0.1, 0.12 * k, 0.04);
        break;
      case 'lanesComplete':
        this.notes([784, 988, 1175, 1568], 0.06, 'triangle', 0.25, 0.18);
        break;
      case 'wall':
        this.noise(0.03, 0.25 * k, 2600, 1.2);
        break;
      case 'rubber':
        this.tone('sine', 220, 120, 0.05, 0.2 * k);
        break;
      case 'launch':
        this.noise(0.25, 0.5 * k, 600, 0.6, 0, 'lowpass');
        this.tone('sawtooth', 90, 300, 0.18, 0.15 * k);
        break;
      case 'plungerPull':
        this.tone('sine', 200, 120, 0.25, 0.08);
        break;
      case 'drain':
        this.tone('sawtooth', 300, 50, 0.8, 0.22 * k);
        this.tone('square', 150, 40, 0.9, 0.12 * k, 0.05);
        break;
      case 'ramp':
        this.notes([392, 523, 659, 784, 1047], 0.05, 'square', 0.15, 0.1);
        break;
      case 'saucer':
        this.tone('sine', 160, 60, 0.3, 0.4);
        this.notes([660, 880], 0.1, 'triangle', 0.2);
        break;
      case 'eject':
        this.noise(0.1, 0.5, 700, 0.8, 0, 'lowpass');
        this.tone('square', 110, 220, 0.08, 0.2);
        break;
      case 'multiball':
        this.notes([262, 330, 392, 523, 392, 523, 659, 784, 1047], 0.09, 'square', 0.18, 0.2);
        break;
      case 'jackpot':
        this.notes([1047, 784, 1047, 1319, 1568, 2093], 0.07, 'square', 0.2, 0.18);
        this.noise(0.6, 0.2, 5000, 0.5, 0, 'highpass');
        break;
      case 'ballSave':
        this.notes([660, 880, 660, 880], 0.08, 'triangle', 0.25);
        break;
      case 'bonusTick':
        this.tone('square', 1200, 1200, 0.03, 0.12);
        break;
      case 'extraBall':
        this.notes([523, 784, 1047, 784, 1047, 1568], 0.08, 'triangle', 0.3, 0.2);
        break;
      case 'tiltWarning':
        this.tone('square', 220, 220, 0.25, 0.25);
        break;
      case 'tilt':
        this.tone('sawtooth', 160, 60, 1.2, 0.3);
        this.tone('square', 110, 40, 1.2, 0.2);
        break;
      case 'nudge':
        this.noise(0.08, 0.6 * k, 180, 0.7, 0, 'lowpass');
        break;
      case 'gameOver':
        this.notes([523, 494, 466, 440, 415, 392, 370, 330], 0.13, 'triangle', 0.25, 0.3);
        break;
      case 'start':
        this.notes([392, 523, 659, 784], 0.08, 'square', 0.2, 0.14);
        break;
      case 'kickback':
        this.noise(0.12, 0.6 * k, 400, 0.6, 0, 'lowpass');
        this.tone('square', 80, 200, 0.1, 0.25 * k);
        break;
      case 'outlane':
        this.tone('sawtooth', 440, 220, 0.3, 0.15);
        break;
    }
  }

  /** Short jingle for a new high score. */
  fanfare(): void {
    if (!this.ctx || this.muted) return;
    this.notes([523, 659, 784, 1047, 784, 1047, 1319, 1568, 2093], 0.1, 'square', 0.18, 0.25);
  }
}
