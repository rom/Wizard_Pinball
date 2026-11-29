/**
 * Spectating (online "turns" mode): the active player's engine is captured
 * into compact JSON frames (~15 per second); watchers apply them to a puppet
 * engine that is never stepped by physics, so the normal 2D/3D renderers and
 * the HUD simply draw it. Ball, flipper, plunger, toy and spinner motion is
 * interpolated between frames; everything else (lit lanes, targets, popups,
 * messages, flashes, sounds) is copied from the latest frame passed.
 */
import { Vec2 } from 'planck';
import { PinballEngine } from './engine';
import type { Ball, EngineHooks, Message, Phase, Popup, SoundName } from './engine';
import { PF_RIGHT, SHOOTER } from './geometry';
import { getTable } from './tables';
import type { Difficulty, Settings } from './types';

export const FRAME_VERSION = 1;
/** Frames per second sent while playing. */
export const FRAME_HZ = 15;

/** [id, x, y, layer (0 floor / 1 ramp), rampIndex, spin] */
export type FrameBall = [number, number, number, number, number, number];

export interface Frame {
  v: number;
  /** Source engine time (seconds). */
  t: number;
  table: string;
  diff: Difficulty;
  /** Rules that change what the HUD / renderers show. */
  cfg: { bpg: number; mb: boolean; mbb: number; mbt: number };
  ph: Phase;
  paused: boolean;
  score: number;
  ball: number;
  xb: number;
  bonus: number;
  bm: number;
  mba: boolean;
  tilt: boolean;
  tw: number;
  /** Ball save ends (source time). */
  bsu: number;
  balls: FrameBall[];
  pend: number;
  /** Flipper angles. */
  fl: number[];
  /** Plunger body y and pull charge (0 when not pulling). */
  pl: number;
  pc: number;
  /** Toy body positions ([] for toys without a body) and hit counts. */
  toys: number[][];
  th: number[];
  /** Spinner angles. */
  sp: number[];
  lanes: string;
  td: string;
  /** Stand-ups lit, groups separated by '|'. */
  su: string;
  kb: boolean;
  ll: boolean;
  lk: number;
  mbp: number;
  bank: number;
  ramps: number;
  revs: number;
  toyHits: number;
  toysDef: number;
  capt: number;
  mi: number;
  mp: number;
  wz: boolean;
  wzl: number;
  /** Recent flashes: key → source time. */
  fx: Record<string, number>;
  /** Popups: [x, y, text, color, born]. */
  pop: [number, number, string, string, number][];
  /** Live messages: [key, params, until]. */
  msg: [string, Record<string, string | number>, number][];
  /** Screen shake [x, y, t]. */
  sh: [number, number, number];
  /** Sounds played since the previous frame: [name, volume]. */
  snd: [SoundName, number][];
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const bits = (a: boolean[]) => a.map((b) => (b ? '1' : '0')).join('');
const unbits = (s: string | undefined, len: number) => Array.from({ length: len }, (_, i) => s?.[i] === '1');

/** Serialise everything the renderers and the HUD read from an engine. */
export function captureFrame(e: PinballEngine, sounds: [SoundName, number][] = []): Frame {
  const hud = e.snapshot();
  const t = e.time;
  const fx: Record<string, number> = {};
  for (const [k, at] of Object.entries(e.flashes)) if (t - at < 1.5) fx[k] = r3(at);
  return {
    v: FRAME_VERSION,
    t: r3(t),
    table: e.settings.tableId,
    diff: e.settings.difficulty,
    cfg: { bpg: e.settings.ballsPerGame, mb: e.settings.multiball, mbb: e.settings.multiballBalls, mbt: e.settings.multiballTrigger },
    ph: e.phase,
    paused: e.paused,
    score: e.score,
    ball: e.ballNumber,
    xb: e.extraBalls,
    bonus: e.bonus,
    bm: e.bonusMultiplier,
    mba: e.multiballActive,
    tilt: e.tilted,
    tw: e.tiltWarnings,
    bsu: r3(e.ballSaveUntil),
    balls: e.balls
      .filter((b) => b.alive)
      .map((b) => {
        const p = b.body.getPosition();
        return [b.id, r3(p.x), r3(p.y), b.layer === 'ramp' ? 1 : 0, b.rampIndex, r3(b.spin % (Math.PI * 200))];
      }),
    pend: e.pendingLaunches,
    fl: e.flippers.map((f) => r3(f.body.getAngle())),
    pl: r3(e.plunger.getPosition().y),
    pc: r3(hud.plungerCharge),
    toys: e.toys.map((toy) => {
      if (!toy.body) return [];
      const p = toy.body.getPosition();
      return [r3(p.x), r3(p.y)];
    }),
    th: e.toys.map((toy) => toy.hits),
    sp: e.spinners.map((s) => r3(s.angle)),
    lanes: bits(e.lanes),
    td: bits(e.targetsDown),
    su: e.standupLit.map(bits).join('|'),
    kb: e.kickbackLit,
    ll: e.lockLit,
    lk: e.locks,
    mbp: e.multiballProgress,
    bank: e.bankCompletions,
    ramps: e.rampShots,
    revs: e.spinnerRevs,
    toyHits: e.toyHits,
    toysDef: e.toysDefeated,
    capt: e.captiveHits,
    mi: e.missionIndex,
    mp: e.missionProgress,
    wz: e.wizardActive,
    wzl: hud.wizardTimeLeft,
    fx,
    pop: e.popups.filter((p) => t - p.born < 1.5).map((p) => [r3(p.x), r3(p.y), p.text, p.color, r3(p.born)]),
    msg: e.messages.filter((m) => m.until > t).map((m) => [m.key, m.params, m.until >= 9000 ? m.until : r3(m.until)]),
    sh: [r3(e.shake.x), r3(e.shake.y), r3(e.shake.t)],
    snd: sounds.slice(-24),
  };
}

/** Build a puppet engine for a frame's table (never call update() on it). */
export function createPuppet(base: Settings, frame: Pick<Frame, 'table' | 'diff' | 'cfg'>, hooks: EngineHooks = { sound: () => undefined }): PinballEngine {
  const settings: Settings = { ...base, tableId: frame.table, difficulty: frame.diff, players: 1 };
  applyCfg(settings, frame.cfg);
  const e = new PinballEngine(getTable(frame.table), settings, { sound: hooks.sound });
  e.puppet = true;
  e.players = [];
  return e;
}

function applyCfg(s: Settings, cfg: Frame['cfg']): void {
  s.ballsPerGame = cfg.bpg;
  s.multiball = cfg.mb;
  s.multiballBalls = cfg.mbb;
  s.multiballTrigger = cfg.mbt;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * Copy a frame into a puppet engine. With `next` and `alpha` (0..1) the moving
 * parts are interpolated towards the next frame.
 */
export function applyFrame(e: PinballEngine, f: Frame, next?: Frame | null, alpha = 0): void {
  const k = next ? Math.max(0, Math.min(1, alpha)) : 0;
  const n = next ?? f;
  e.time = lerp(f.t, n.t, k);
  applyCfg(e.settings, f.cfg);
  e.phase = f.ph;
  e.paused = false;
  e.score = f.score;
  e.ballNumber = f.ball;
  e.extraBalls = f.xb;
  e.bonus = f.bonus;
  e.bonusMultiplier = f.bm;
  e.multiballActive = f.mba;
  e.tilted = f.tilt;
  e.tiltWarnings = f.tw;
  e.ballSaveUntil = f.bsu;
  e.pendingLaunches = f.pend;
  e.lanes = unbits(f.lanes, e.lanes.length);
  e.targetsDown = unbits(f.td, e.targetsDown.length);
  const groups = f.su.split('|');
  e.standupLit = e.standupLit.map((g, gi) => unbits(groups[gi], g.length));
  e.kickbackLit = f.kb;
  e.lockLit = f.ll;
  e.locks = f.lk;
  e.multiballProgress = f.mbp;
  e.bankCompletions = f.bank;
  e.rampShots = f.ramps;
  e.spinnerRevs = f.revs;
  e.toyHits = f.toyHits;
  e.toysDefeated = f.toysDef;
  e.captiveHits = f.capt;
  e.missionIndex = f.mi;
  e.missionProgress = f.mp;
  e.wizardActive = f.wz;
  e.setPuppetState({ wizardUntil: f.t + f.wzl, plungerCharge: f.pc });
  for (const [key, at] of Object.entries(f.fx)) e.flashes[key] = at;
  e.popups = f.pop.map(([x, y, text, color, born]): Popup => ({ x, y, text, color, born }));
  e.messages = f.msg.map(([key, params, until]): Message => ({ key, params, until }));
  e.shake = { x: f.sh[0], y: f.sh[1], t: f.sh[2] };

  // flippers, plunger, spinners, toys
  e.flippers.forEach((fl, i) => {
    const a = f.fl[i];
    if (a === undefined) return;
    fl.body.setTransform(fl.body.getPosition(), lerp(a, n.fl[i] ?? a, k));
  });
  e.plunger.setPosition(Vec2(SHOOTER.x, lerp(f.pl, n.pl, k)));
  e.spinners.forEach((sp, i) => {
    const a = f.sp[i];
    if (a !== undefined) sp.angle = lerp(a, n.sp[i] ?? a, k);
  });
  e.toys.forEach((toy, i) => {
    toy.hits = f.th[i] ?? toy.hits;
    const p = f.toys[i];
    const q = n.toys[i];
    if (!toy.body || !p || p.length < 2) return;
    const x = q && q.length >= 2 ? lerp(p[0], q[0], k) : p[0];
    const y = q && q.length >= 2 ? lerp(p[1], q[1], k) : p[1];
    toy.body.setPosition(Vec2(x, y));
  });

  // balls (matched by id)
  const nextById = new Map(n.balls.map((b) => [b[0], b]));
  const want = new Set(f.balls.map((b) => b[0]));
  for (const b of [...e.balls]) {
    if (!want.has(b.id)) {
      e.world.destroyBody(b.body);
      e.balls.splice(e.balls.indexOf(b), 1);
    }
  }
  for (const fb of f.balls) {
    const [id, x0, y0, layer, rampIndex, spin0] = fb;
    const nb = nextById.get(id);
    // a ball that jumps (relocated / on a ramp switch) is not interpolated
    const ok = nb && Math.hypot(nb[1] - x0, nb[2] - y0) < 12;
    const x = ok ? lerp(x0, nb[1], k) : x0;
    const y = ok ? lerp(y0, nb[2], k) : y0;
    const spin = ok ? lerp(spin0, nb[5], k) : spin0;
    let ball = e.balls.find((b) => b.id === id);
    if (!ball) {
      ball = {
        id,
        body: e.world.createBody({ type: 'static', position: Vec2(x, y) }),
        layer: 'floor',
        rampIndex: -1,
        alive: true,
        inShooter: false,
        held: null,
        ejectCooldownUntil: 0,
        zones: new Set(),
        trail: [],
        stillTime: 0,
        spin: 0,
      } satisfies Ball;
      e.balls.push(ball);
    }
    ball.body.setPosition(Vec2(x, y));
    ball.layer = layer === 1 ? 'ramp' : 'floor';
    ball.rampIndex = rampIndex;
    ball.inShooter = x > PF_RIGHT;
    ball.spin = spin;
    const last = ball.trail[ball.trail.length - 1];
    if (!last || last.x !== x || last.y !== y) {
      if (last && Math.hypot(last.x - x, last.y - y) > 6) ball.trail = [];
      ball.trail.push({ x, y });
      if (ball.trail.length > 8) ball.trail.shift();
    }
  }
}

/** Collects the sounds an engine plays and captures frames at a fixed rate. */
export class FrameRecorder {
  private sounds: [SoundName, number][] = [];
  private lastAt = -Infinity;
  constructor(readonly engine: PinballEngine) {
    engine.soundTap = (name, volume) => {
      this.sounds.push([name, Math.round((volume ?? 1) * 100) / 100]);
      if (this.sounds.length > 48) this.sounds.shift();
    };
  }

  /** A frame when one is due (`now` in ms; ~FRAME_HZ, ~2 Hz while paused), else null. */
  poll(now: number): Frame | null {
    const interval = this.engine.paused ? 500 : 1000 / FRAME_HZ;
    if (now - this.lastAt < interval - 2) return null;
    this.lastAt = now;
    return this.capture();
  }

  capture(): Frame {
    const f = captureFrame(this.engine, this.sounds);
    this.sounds = [];
    return f;
  }

  dispose(): void {
    if (this.engine.soundTap) this.engine.soundTap = null;
  }
}

/** Playback delay behind the newest frame (seconds): enough to interpolate. */
const DELAY = 0.12;

/**
 * Plays received frames on a puppet engine with a small delay so that motion
 * can be interpolated. Call push() for each frame and tick() every animation frame.
 */
export class Spectator {
  engine: PinballEngine;
  private frames: Frame[] = [];
  private clock = 0;
  private soundsDone: Frame | null = null;
  private base: Settings;
  private play: (name: SoundName, volume?: number) => void;
  /** Called when the puppet is rebuilt for another table or difficulty. */
  onEngineChanged: (() => void) | null = null;

  constructor(base: Settings, play: (name: SoundName, volume?: number) => void = () => undefined) {
    this.base = base;
    this.play = play;
    this.engine = createPuppet(base, { table: base.tableId, diff: base.difficulty, cfg: { bpg: base.ballsPerGame, mb: base.multiball, mbb: base.multiballBalls, mbt: base.multiballTrigger } });
    this.engine.phase = 'waiting';
  }

  /** Whether any frame has arrived yet. */
  get live(): boolean {
    return this.frames.length > 0;
  }

  push(f: Frame): void {
    if (!f || f.v !== FRAME_VERSION || !Array.isArray(f.balls)) return;
    if (f.table !== this.engine.settings.tableId || f.diff !== this.engine.settings.difficulty) {
      this.engine = createPuppet(this.base, f);
      this.frames = [];
      this.onEngineChanged?.();
    }
    const last = this.frames[this.frames.length - 1];
    if (last && f.t <= last.t) {
      if (last.t - f.t < 0.001) return; // duplicate
      this.frames = []; // another engine (next player's turn): start over
    }
    if (last && f.t - last.t > 3) this.frames = [];
    if (this.frames.length === 0) {
      this.clock = f.t;
      this.soundsDone = null;
    }
    this.frames.push(f);
    if (this.frames.length > 30) this.frames.splice(0, this.frames.length - 30);
  }

  tick(dt: number): void {
    const fs = this.frames;
    if (fs.length === 0) return;
    const newest = fs[fs.length - 1];
    const target = newest.t - DELAY;
    this.clock += dt;
    if (this.clock < target - 0.4) this.clock = target; // fell behind (stall): catch up
    else this.clock += (target - this.clock) * Math.min(1, dt * 2);
    if (this.clock > newest.t) this.clock = newest.t;
    let i = 0;
    while (i + 1 < fs.length && fs[i + 1].t <= this.clock) i++;
    // sounds of every frame passed since the last tick
    const doneIdx = this.soundsDone ? fs.indexOf(this.soundsDone) : -1;
    for (let j = doneIdx + 1; j <= i; j++) for (const [name, vol] of fs[j].snd ?? []) this.play(name, vol);
    this.soundsDone = fs[i];
    if (i > 0) {
      fs.splice(0, i);
      i = 0;
    }
    const a = fs[0];
    const b = fs[1] ?? null;
    const alpha = b && b.t > a.t ? (this.clock - a.t) / (b.t - a.t) : 0;
    applyFrame(this.engine, a, b, alpha);
    this.engine.time = Math.max(a.t, Math.min(this.clock, b?.t ?? a.t));
  }
}
