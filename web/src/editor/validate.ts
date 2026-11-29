/**
 * Layout validation for the table editor (pure logic, no DOM):
 *  - staticChecks(): bounds, overlaps, likely ball-trap gaps and element caps;
 *  - LayoutSimulator / simulateLayout(): a short headless game played by a bot
 *    that reports escaped balls, balls that come to rest and the average ball time.
 */
import { FIXED_DT, PinballEngine } from '../game/engine';
import { PF_LEFT, PF_RIGHT, archY, offsetPolyline, smoothPath } from '../game/geometry';
import type { Pt, Settings, TableLayout } from '../game/types';
import { NAME_MAX } from '../game/customTables';
import {
  CAPS,
  type Capsule,
  type ElRef,
  allRefs,
  boundaryCaps,
  elementCenter,
  fixedParts,
  footprint,
  isPassive,
  isSolid,
  lowerTop,
  minGap,
  rampEnds,
  sweptFootprint,
} from './model';

export type IssueLevel = 'error' | 'warning';

export interface Issue {
  level: IssueLevel;
  /** Message key (the editor translates `v.<code>`). */
  code: string;
  params?: Record<string, string | number>;
  /** Where to highlight on the preview. */
  at?: Pt;
  refs?: ElRef[];
}

/** Gaps in this range are narrower than a ball but wide enough for one to sit wedged in. */
export const TRAP_GAP_MIN = 0.62;
export const TRAP_GAP_MAX = 1.15;
/** Only gaps whose axis is within ~60° of horizontal can hold a ball against gravity. */
const TRAP_AXIS = 0.5;

const r1 = (n: number) => Math.round(n * 10) / 10;

function outOfBounds(caps: Capsule[]): 'left' | 'right' | 'top' | null {
  for (const c of caps) {
    for (const p of [c.a, c.b]) {
      if (p.x - c.r < PF_LEFT - 0.02) return 'left';
      if (p.x + c.r > PF_RIGHT + 0.02) return 'right';
      if (p.y < archY(p.x)) return 'top';
    }
  }
  if (minGap(caps, boundaryCaps()).gap < -0.02) return 'top';
  return null;
}

function maxY(caps: Capsule[]): number {
  return Math.max(...caps.map((c) => Math.max(c.a.y, c.b.y) + c.r));
}

const countLimits: { key: keyof TableLayout; kind: string; max: number }[] = [
  { key: 'bumpers', kind: 'bumper', max: CAPS.bumpers },
  { key: 'posts', kind: 'post', max: CAPS.posts },
  { key: 'saucers', kind: 'saucer', max: CAPS.saucers },
  { key: 'upperFlippers', kind: 'upperFlipper', max: CAPS.upperFlippers },
  { key: 'spinners', kind: 'spinner', max: CAPS.spinners },
  { key: 'toys', kind: 'toy', max: CAPS.toys },
  { key: 'standups', kind: 'standup', max: CAPS.standups },
  { key: 'ramps', kind: 'ramp', max: CAPS.ramps },
];

/** Static checks of a layout. Errors block saving; warnings are advice. */
export function staticChecks(layout: TableLayout): Issue[] {
  const issues: Issue[] = [];
  const name = layout.name.trim();
  if (!name) issues.push({ level: 'error', code: 'nameRequired' });
  else if (Array.from(name).length > NAME_MAX) issues.push({ level: 'error', code: 'nameTooLong', params: { max: NAME_MAX } });

  for (const c of countLimits) {
    const n = ((layout[c.key] as unknown[] | undefined) ?? []).length;
    if (n > c.max) issues.push({ level: 'error', code: 'tooMany', params: { kind: c.kind, max: c.max, count: n } });
  }
  const bankN = layout.targetBank.targets.length;
  if (bankN < 1 || bankN > CAPS.bankMax) issues.push({ level: 'error', code: 'bankCount', params: { min: 1, max: CAPS.bankMax } });
  if (layout.topLanes.xs.length > CAPS.lanesMax) issues.push({ level: 'error', code: 'tooMany', params: { kind: 'lanes', max: CAPS.lanesMax, count: layout.topLanes.xs.length } });

  const refs = allRefs(layout);
  const swept = new Map(refs.map((r) => [r, sweptFootprint(layout, r)]));
  const rest = new Map(refs.map((r) => [r, footprint(layout, r)]));
  const top = lowerTop(layout);
  const fixed = fixedParts(layout);
  const center = (caps: Capsule[]): Pt => ({ x: (caps[0].a.x + caps[0].b.x) / 2, y: (caps[0].a.y + caps[0].b.y) / 2 });

  // bounds and the lower playfield
  const badPlace = new Set<ElRef>();
  for (const ref of refs) {
    const caps = swept.get(ref)!;
    const ob = outOfBounds(caps);
    if (ob) {
      badPlace.add(ref);
      issues.push({ level: 'error', code: ob === 'right' ? 'shooterLane' : 'outOfBounds', refs: [ref], at: center(caps) });
      continue;
    }
    if (maxY(caps) > top) {
      badPlace.add(ref);
      issues.push({ level: 'error', code: 'inLower', params: { y: r1(top) }, refs: [ref], at: center(caps) });
      continue;
    }
    for (const f of fixed) {
      if (f.kind !== 'lower') continue;
      // upper flippers are often hung right at the end of a side deflector
      if (ref.kind === 'upperFlipper' && f.index === 0) continue;
      const g = minGap(caps, f.caps);
      if (g.gap < -0.02) {
        badPlace.add(ref);
        issues.push({ level: 'error', code: 'inLower', params: { y: r1(top) }, refs: [ref], at: g.at });
        break;
      }
    }
  }

  // element vs element
  for (let i = 0; i < refs.length; i++) {
    for (let j = i + 1; j < refs.length; j++) {
      const A = refs[i];
      const B = refs[j];
      const g = minGap(swept.get(A)!, swept.get(B)!);
      const solid = isSolid(layout, A) && isSolid(layout, B);
      if (g.gap < -0.02) {
        if (solid) issues.push({ level: 'error', code: 'overlap', refs: [A, B], at: g.at });
        else if (softClash(layout, A, B, swept)) issues.push({ level: 'warning', code: 'overlapSoft', refs: [A, B], at: g.at });
        continue;
      }
      if (isPassive(layout, A) && isPassive(layout, B)) {
        const gr = minGap(rest.get(A)!, rest.get(B)!);
        if (gr.gap > TRAP_GAP_MIN && gr.gap < TRAP_GAP_MAX && Math.abs(gr.n.x) > TRAP_AXIS) {
          issues.push({ level: 'warning', code: 'trapGap', params: { gap: r1(gr.gap) }, refs: [A, B], at: gr.at });
        }
      }
    }
  }

  // element vs walls, ramp entrances and the cabinet
  for (const ref of refs) {
    if (badPlace.has(ref)) continue;
    const caps = swept.get(ref)!;
    for (const f of fixed) {
      if (f.kind === 'lower' && f.index === 1) continue; // slings/flippers were checked above
      const g = minGap(caps, f.caps);
      if (f.kind !== 'boundary' && f.kind !== 'lower' && g.gap < -0.02 && isSolid(layout, ref)) {
        // a patrolling toy passes through walls (it is kinematic); it only gets in the way now and then
        if (moving(layout, ref)) issues.push({ level: 'warning', code: 'toyClips', refs: [ref], at: g.at });
        else issues.push({ level: 'error', code: f.kind === 'ramp' ? 'rampBlocked' : 'overlapWall', refs: [ref], at: g.at });
        continue;
      }
      if (isPassive(layout, ref) && f.passive) {
        const gr = minGap(rest.get(ref)!, f.caps);
        // a ball rolling along the arch passes over the tops of the lane guides
        if (ref.kind === 'lanes' && f.kind === 'boundary') continue;
        if (gr.gap > TRAP_GAP_MIN && gr.gap < TRAP_GAP_MAX && Math.abs(gr.n.x) > TRAP_AXIS) {
          issues.push({ level: 'warning', code: f.kind === 'boundary' ? 'trapGapWall' : 'trapGap', params: { gap: r1(gr.gap) }, refs: [ref], at: gr.at });
        }
      }
    }
  }

  // ramp entrances and exits must stay clear
  layout.ramps.forEach((r) => {
    const ends = rampEnds(r);
    for (const ref of refs) {
      if (badPlace.has(ref) || !isSolid(layout, ref)) continue;
      const caps = swept.get(ref)!;
      const gEntrance = minGap(caps, ends.entranceCaps);
      const gExit = minGap(caps, [{ a: ends.exit, b: ends.exit, r: 0.9 }]);
      if (gEntrance.gap < 0 || gExit.gap < 0) {
        const at = gEntrance.gap < 0 ? gEntrance.at : ends.exit;
        if (moving(layout, ref)) issues.push({ level: 'warning', code: 'toyClips', refs: [ref], at });
        else issues.push({ level: 'error', code: 'rampBlocked', refs: [ref], at });
      }
    }
  });

  // ramp rails and copied walls must stay inside the cabinet
  layout.ramps.forEach((r, i) => {
    const center = smoothPath(r.path, 6);
    for (const rail of [offsetPolyline(center, r.width / 2), offsetPolyline(center, -r.width / 2)]) {
      const bad = rail.find(outside);
      if (bad) {
        issues.push({ level: 'error', code: 'rampOutOfBounds', params: { n: i + 1 }, at: bad });
        break;
      }
    }
  });
  layout.walls.forEach((w, i) => {
    const bad = w.points.find(outside);
    if (bad) issues.push({ level: 'error', code: 'wallOutOfBounds', params: { n: i + 1 }, at: bad });
  });

  // lock saucer
  if (layout.lock && !layout.saucers[layout.lock.saucer]) issues.push({ level: 'error', code: 'lockMissing' });
  // bash toys need a name
  (layout.toys ?? []).forEach((t, i) => {
    if (t.kind === 'bash' && !t.name.trim()) issues.push({ level: 'error', code: 'toyName', refs: [{ kind: 'toy', index: i }], at: t });
  });
  return dedupe(issues);
}

const outside = (p: Pt) => p.x < PF_LEFT - 0.05 || p.x > PF_RIGHT + 0.05 || p.y < archY(p.x) - 0.05 || p.y > 40;

const moving = (layout: TableLayout, ref: ElRef) => ref.kind === 'toy' && layout.toys?.[ref.index]?.kind === 'bash';

/**
 * A non-solid element (saucer, spinner, vortex) under something else: only a
 * problem when a saucer is involved or its centre is covered.
 */
function softClash(layout: TableLayout, A: ElRef, B: ElRef, swept: Map<ElRef, Capsule[]>): boolean {
  if (A.kind === 'saucer' || B.kind === 'saucer') return true;
  for (const [x, y] of [
    [A, B],
    [B, A],
  ]) {
    if (isSolid(layout, x)) continue;
    const c = elementCenter(layout, x);
    if (minGap([{ a: c, b: c, r: 0 }], swept.get(y)!).gap < 0) return true;
  }
  return false;
}

function dedupe(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  return issues.filter((i) => {
    const k = `${i.code}|${(i.refs ?? []).map((r) => `${r.kind}${r.index}`).join(',')}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.level === 'error');

// ---------------------------------------------------------------- simulation

export interface SimTrap extends Pt {
  /** How many times a ball came to rest here (> 4 s each). */
  count: number;
}

export interface SimReport {
  rounds: number;
  secondsPerRound: number;
  /** Balls that left the cabinet and were put back by the safety net. */
  relocations: number;
  escapes: Pt[];
  traps: SimTrap[];
  /** Average time a launched ball stayed in play (s). */
  avgBallTime: number;
  ballsPlayed: number;
  score: number;
  /** Set when the engine could not even be built. */
  error?: string;
}

export interface SimOptions {
  rounds?: number;
  seconds?: number;
  seed?: number;
}

/** Resting longer than this (s) counts as a trap; the engine starts a ball search at 4 s. */
const TRAP_SECONDS = 3.9;

/**
 * Runs `rounds` short games of `seconds` each with a simple flipper bot.
 * Call `run(steps)` repeatedly (it is chunkable), then read `report()`.
 */
export class LayoutSimulator {
  readonly rounds: number;
  readonly seconds: number;
  private layout: TableLayout;
  private settings: Settings;
  private seed: number;
  private round = 0;
  private engine: PinballEngine | null = null;
  private roundTime = 0;
  private rnd = 1;
  private flipUntil = { left: -1, right: -1 };
  private coolUntil = { left: -1, right: -1 };
  private plungeUntil = -1;
  private launchedAt = new Map<number, number>();
  private lastPos = new Map<number, Pt>();
  private resting = new Set<number>();
  private totalBallTime = 0;
  private balls = 0;
  private relocations = 0;
  private escapes: Pt[] = [];
  private traps: SimTrap[] = [];
  private score = 0;
  private error: string | undefined;
  done = false;

  constructor(layout: TableLayout, settings: Settings, opts: SimOptions = {}) {
    this.layout = layout;
    this.rounds = Math.max(1, opts.rounds ?? 3);
    this.seconds = Math.max(1, opts.seconds ?? 40);
    this.seed = opts.seed ?? 1;
    this.settings = {
      ...settings,
      players: 1,
      ballsPerGame: 3,
      multiball: true,
      tiltPenalty: 'off',
      ballSaveOverride: 0,
      muted: true,
      musicEnabled: false,
      vibration: false,
      attractMode: false,
    };
  }

  get progress(): number {
    if (this.done) return 1;
    return Math.min(1, (this.round + this.roundTime / this.seconds) / this.rounds);
  }

  private rand(): number {
    this.rnd = (this.rnd * 1103515245 + 12345) & 0x7fffffff;
    return this.rnd / 0x7fffffff;
  }

  private startRound(): void {
    try {
      this.engine = new PinballEngine(this.layout, this.settings, { sound() {} }, this.seed * 7919 + this.round * 104729);
      this.engine.startGame(1);
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
      this.done = true;
      this.engine = null;
      return;
    }
    this.rnd = this.seed * 31 + this.round * 17 + 3;
    this.roundTime = 0;
    this.flipUntil = { left: -1, right: -1 };
    this.coolUntil = { left: -1, right: -1 };
    this.plungeUntil = -1;
    this.launchedAt.clear();
    this.lastPos.clear();
    this.resting.clear();
  }

  private endRound(): void {
    const e = this.engine;
    if (e) {
      for (const [, at] of this.launchedAt) {
        this.totalBallTime += e.time - at;
        this.balls++;
      }
      this.score += e.score;
      this.relocations += e.relocations;
    }
    this.launchedAt.clear();
    this.engine = null;
    this.round++;
    if (this.round >= this.rounds) this.done = true;
  }

  /** The bot: plunge with a random pull, flip when a ball comes near a flipper. */
  private bot(e: PinballEngine): void {
    const t = e.time;
    if (e.phase === 'gameOver') {
      for (const [, at] of this.launchedAt) {
        this.totalBallTime += t - at;
        this.balls++;
      }
      this.launchedAt.clear();
      this.score += e.score;
      this.relocations += e.relocations;
      e.relocations = 0;
      e.startGame(1);
      return;
    }
    const inShooter = e.balls.some((b) => b.inShooter && !b.held);
    if (inShooter && !e.plungerHeld && this.plungeUntil < 0) {
      e.setPlunger(true);
      this.plungeUntil = t + 0.55 + this.rand() * 0.5;
    }
    if (this.plungeUntil > 0 && t >= this.plungeUntil) {
      e.setPlunger(false);
      this.plungeUntil = -1;
    }
    for (const side of ['left', 'right'] as const) {
      if (this.flipUntil[side] > 0) {
        if (t >= this.flipUntil[side]) {
          e.setFlipper(side, false);
          this.flipUntil[side] = -1;
          this.coolUntil[side] = t + 0.2;
        }
        continue;
      }
      if (t < this.coolUntil[side]) continue;
      const near = e.balls.some((b) => {
        if (!b.alive || b.layer !== 'floor') return false;
        const p = b.body.getPosition();
        const v = b.body.getLinearVelocity();
        return e.flippers.some((f) => {
          if (f.geom.side !== side) return false;
          const a = f.body.getAngle();
          const sx = side === 'left' ? 1 : -1;
          const mx = f.geom.pivot.x + Math.cos(a) * sx * f.geom.length * 0.6;
          const my = f.geom.pivot.y + Math.sin(a) * sx * f.geom.length * 0.6;
          return Math.hypot(p.x - mx, p.y - my) < 1.6 && v.y > -2;
        });
      });
      if (near && this.rand() < 0.9) {
        e.setFlipper(side, true);
        this.flipUntil[side] = t + 0.16;
      }
    }
  }

  private track(e: PinballEngine): void {
    const alive = new Set<number>();
    for (const b of e.balls) {
      alive.add(b.id);
      if (!b.inShooter && !this.launchedAt.has(b.id)) this.launchedAt.set(b.id, e.time);
      if (b.stillTime > TRAP_SECONDS) {
        if (!this.resting.has(b.id)) {
          this.resting.add(b.id);
          const p = b.body.getPosition();
          this.addTrap(p.x, p.y);
        }
      } else if (b.stillTime < 0.5) this.resting.delete(b.id);
    }
    for (const [id, at] of this.launchedAt) {
      if (!alive.has(id)) {
        this.totalBallTime += e.time - at;
        this.balls++;
        this.launchedAt.delete(id);
      }
    }
  }

  private addTrap(x: number, y: number): void {
    const near = this.traps.find((t) => Math.hypot(t.x - x, t.y - y) < 1.0);
    if (near) {
      near.x = (near.x * near.count + x) / (near.count + 1);
      near.y = (near.y * near.count + y) / (near.count + 1);
      near.count++;
    } else this.traps.push({ x, y, count: 1 });
  }

  /** Advance by up to `maxSteps` physics steps. */
  run(maxSteps: number): void {
    let left = maxSteps;
    while (left > 0 && !this.done) {
      if (!this.engine) {
        this.startRound();
        if (!this.engine) return;
      }
      const e: PinballEngine = this.engine;
      const chunk = Math.min(left, 4);
      this.bot(e);
      for (let i = 0; i < chunk; i++) {
        const before = e.relocations;
        for (const b of e.balls) {
          const p = b.body.getPosition();
          this.lastPos.set(b.id, { x: p.x, y: p.y });
        }
        try {
          e.stepOnce();
        } catch (err) {
          this.error = err instanceof Error ? err.message : String(err);
          this.done = true;
          return;
        }
        if (e.relocations > before) {
          for (const b of e.balls) {
            const prev = this.lastPos.get(b.id);
            if (b.inShooter && prev && prev.x < PF_RIGHT) this.escapes.push({ x: prev.x, y: prev.y });
          }
          if (this.escapes.length === 0) this.escapes.push({ x: PF_RIGHT, y: 20 });
        }
      }
      left -= chunk;
      this.roundTime += chunk * FIXED_DT;
      this.track(e);
      if (this.roundTime >= this.seconds) this.endRound();
    }
  }

  report(): SimReport {
    return {
      rounds: this.rounds,
      secondsPerRound: this.seconds,
      relocations: this.relocations + (this.engine?.relocations ?? 0),
      escapes: this.escapes.slice(0, 20),
      traps: [...this.traps].sort((a, b) => b.count - a.count).map((t) => ({ x: Math.round(t.x * 10) / 10, y: Math.round(t.y * 10) / 10, count: t.count })),
      avgBallTime: this.balls ? Math.round((this.totalBallTime / this.balls) * 10) / 10 : 0,
      ballsPlayed: this.balls,
      score: this.score + (this.engine?.score ?? 0),
      ...(this.error ? { error: this.error } : {}),
    };
  }
}

/** Run the whole simulation synchronously (tests, workers). */
export function simulateLayout(layout: TableLayout, settings: Settings, opts: SimOptions = {}): SimReport {
  const sim = new LayoutSimulator(layout, settings, opts);
  while (!sim.done) sim.run(2400);
  return sim.report();
}

/** Run the simulation in small time slices so the page stays responsive. */
export function simulateLayoutAsync(
  layout: TableLayout,
  settings: Settings,
  opts: SimOptions & { onProgress?: (p: number) => void; signal?: AbortSignal; sliceMs?: number } = {},
): Promise<SimReport> {
  const sim = new LayoutSimulator(layout, settings, opts);
  const slice = opts.sliceMs ?? 12;
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (opts.signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const t0 = performance.now();
      while (!sim.done && performance.now() - t0 < slice) sim.run(120);
      opts.onProgress?.(sim.progress);
      if (sim.done) resolve(sim.report());
      else setTimeout(tick, 0);
    };
    setTimeout(tick, 0);
  });
}

/** Issues derived from a simulation report. */
export function simulationIssues(r: SimReport): Issue[] {
  const out: Issue[] = [];
  if (r.error) out.push({ level: 'error', code: 'simFailed', params: { error: r.error } });
  if (r.relocations > 0) out.push({ level: 'error', code: 'simEscaped', params: { count: r.relocations }, ...(r.escapes[0] ? { at: r.escapes[0] } : {}) });
  for (const t of r.traps) out.push({ level: 'warning', code: 'simTrap', params: { x: t.x, y: t.y, count: t.count }, at: { x: t.x, y: t.y } });
  return out;
}
