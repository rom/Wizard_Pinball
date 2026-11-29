import { Body, Box, Chain, Circle, Contact, Edge, Fixture, Polygon, Settings as PlanckSettings, Vec2, World } from 'planck';
import {
  ARCH,
  BALL_R,
  BOTTOM,
  CX,
  DRAIN_Y,
  OUTER_RIGHT,
  PF_LEFT,
  PF_RIGHT,
  SHOOTER,
  TABLE_H,
  TABLE_W,
  add,
  archPoints,
  archY,
  dot,
  len,
  norm,
  offsetPolyline,
  scale,
  segDistance,
  smoothPath,
  sub,
  v,
} from './geometry';
import { DIFFICULTY_PRESETS } from './settings';
import { FLIPPER_REST, FLIPPER_UP, buildLower, laneGuides, targetCorners } from './tables';
import type { FlipperGeom, LowerGeom, SlingGeom, ZoneGeom } from './tables';
import type { DifficultyPreset, Pt, Settings, TableLayout } from './types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
export const FIXED_DT = 1 / 240;
const MAX_STEPS_PER_UPDATE = 12;
const MAX_BALL_SPEED = 260;

const CAT_WALL = 0x0001;
const CAT_RAMP = 0x0002;
const CAT_BALL = 0x0004;
const CAT_RAMPBALL = 0x0008;
const MASK_FLOOR_BALL = CAT_WALL | CAT_BALL;
const MASK_RAMP_BALL = CAT_RAMP | CAT_RAMPBALL;

// Keep fast balls stable: allow up to MAX_BALL_SPEED in a single step.
PlanckSettings.maxTranslation = Math.max(PlanckSettings.maxTranslation, MAX_BALL_SPEED * FIXED_DT * 1.5);

export const BASE_POINTS = {
  bumper: 1000,
  sling: 100,
  target: 5000,
  lane: 2500,
  allLanes: 10000,
  inlane: 1000,
  outlane: 5000,
  ramp: 15000,
  saucer: 7500,
  jackpot: 100000,
  kickback: 500,
};

export type SoundName =
  | 'flipperUp'
  | 'flipperDown'
  | 'bumper'
  | 'sling'
  | 'target'
  | 'bankComplete'
  | 'lane'
  | 'lanesComplete'
  | 'wall'
  | 'rubber'
  | 'launch'
  | 'plungerPull'
  | 'drain'
  | 'ramp'
  | 'saucer'
  | 'eject'
  | 'multiball'
  | 'jackpot'
  | 'ballSave'
  | 'bonusTick'
  | 'extraBall'
  | 'tiltWarning'
  | 'tilt'
  | 'nudge'
  | 'gameOver'
  | 'start'
  | 'kickback'
  | 'outlane';

export interface EngineHooks {
  sound(name: SoundName, volume?: number): void;
  gameOver?(score: number): void;
}

export type Phase = 'attract' | 'playing' | 'bonus' | 'gameOver';

interface UD {
  kind: 'wall' | 'rubber' | 'bumper' | 'sling' | 'target' | 'flipper' | 'plunger' | 'gate' | 'post' | 'ramp' | 'ball';
  index?: number;
}

export interface Ball {
  id: number;
  body: Body;
  layer: 'floor' | 'ramp';
  rampIndex: number;
  alive: boolean;
  inShooter: boolean;
  held: { saucer: number; until: number } | null;
  ejectCooldownUntil: number;
  zones: Set<string>;
  trail: Pt[];
  stillTime: number;
  spin: number;
}

export interface FlipperState {
  geom: FlipperGeom;
  body: Body;
  pressed: boolean;
}

export interface Popup {
  x: number;
  y: number;
  text: string;
  color: string;
  born: number;
}

export interface Message {
  text: string;
  sub?: string;
  until: number;
}

export interface HudSnapshot {
  phase: Phase;
  paused: boolean;
  score: number;
  ball: number;
  ballsPerGame: number;
  extraBalls: number;
  bonus: number;
  bonusMultiplier: number;
  multiball: boolean;
  ballsInPlay: number;
  ballSave: boolean;
  tiltWarnings: number;
  tilted: boolean;
  message: string;
  subMessage: string;
  plungerCharge: number;
  multiballProgress: number;
  multiballTrigger: number;
  ballInShooter: boolean;
  /** '1'/'0' per top lane, per drop target. */
  lanesLit: string;
  targetsDown: string;
  bankCompletions: number;
  rampShots: number;
  kickbackLit: boolean;
}

interface Rng {
  (): number;
}

function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------
export class PinballEngine {
  readonly layout: TableLayout;
  readonly settings: Settings;
  readonly preset: DifficultyPreset;
  readonly lower: LowerGeom;
  readonly world: World;
  readonly hooks: EngineHooks;

  // Geometry kept for rendering
  readonly rampRails: { left: Pt[]; right: Pt[]; center: Pt[]; width: number; label?: string }[] = [];
  readonly gate = { a: v(PF_RIGHT, SHOOTER.wallTop), b: v(OUTER_RIGHT, archY(OUTER_RIGHT)) };
  readonly boundary: Pt[];
  readonly upperFlipperWalls: Pt[][] = [];

  // Bodies
  flippers: FlipperState[] = [];
  balls: Ball[] = [];
  plunger!: Body;
  targetBodies: Body[] = [];

  // Time and loop
  time = 0;
  paused = false;
  private accumulator = 0;
  private rng: Rng;
  private nextBallId = 1;
  private contactQueue: { ball: Ball; other: UD; normal: Pt; speed: number }[] = [];

  // Plunger
  plungerHeld = false;
  plungerCharge = 0;
  private plungerState: 'idle' | 'pull' | 'fire' = 'idle';
  private plungerFireSpeed = 0;
  private autoFireAt = -1;
  private autoFireCharge = 0.8;

  // Game state
  phase: Phase = 'attract';
  score = 0;
  ballNumber = 0;
  extraBalls = 0;
  bonus = 0;
  bonusMultiplier = 1;
  lanes: boolean[];
  targetsDown: boolean[] = [false, false, false];
  bankCompletions = 0;
  private bankResetAt = -1;
  multiballProgress = 0;
  multiballActive = false;
  pendingLaunches = 0;
  ballSaveUntil = 0;
  private ballSaveArmed = false;
  tiltMeter = 0;
  tiltWarnings = 0;
  tilted = false;
  private endGameAfterBall = false;
  private bonusPhaseEnd = 0;
  private bonusAwarded = false;
  private extraBallAwarded = false;
  private lastRampTime = -100;
  rampShots = 0;
  kickbackLit = false;
  private kickbackCooldown: Record<string, number> = {};
  ballsDrained = 0;
  ballsSaved = 0;
  /** Safety-net relocations (a ball found outside the cabinet). Should stay 0. */
  relocations = 0;
  private lastWallSound = 0;

  // Visual feedback
  flashes: Record<string, number> = {};
  popups: Popup[] = [];
  messages: Message[] = [];
  shake = { x: 0, y: 0, t: -10 };

  constructor(layout: TableLayout, settings: Settings, hooks: EngineHooks, seed = Date.now()) {
    this.layout = layout;
    this.settings = settings;
    this.hooks = hooks;
    this.rng = mulberry32(seed);
    this.preset = DIFFICULTY_PRESETS[settings.difficulty];
    this.lower = buildLower(layout.lower, this.preset.flipperLengthScale);
    this.lanes = layout.topLanes.xs.map(() => false);
    this.world = new World({ gravity: Vec2(0, this.preset.gravity) });
    this.boundary = [v(PF_LEFT, BOTTOM), v(PF_LEFT, ARCH.cy), ...archPoints(48).slice(1, -1), v(OUTER_RIGHT, ARCH.cy), v(OUTER_RIGHT, BOTTOM)];
    this.buildWorld();
    this.kickbackLit = this.preset.kickback;
  }

  // ------------------------------------------------------------------ build
  private staticBody(): Body {
    return this.world.createBody({ type: 'static' });
  }

  private buildWorld(): void {
    const w = this.world;
    const walls = this.staticBody();
    const wallFix = (shape: Edge | Chain | Polygon | Circle, ud: UD, restitution = 0.35, friction = 0.12) =>
      walls.createFixture({ shape, restitution, friction, filterCategoryBits: CAT_WALL, filterMaskBits: 0xffff, userData: ud });

    // Outer boundary (closed loop incl. bottom edge)
    wallFix(new Chain(this.boundary.map((p) => Vec2(p.x, p.y)), true), { kind: 'wall' }, 0.3);
    // Shooter lane inner wall
    wallFix(new Edge(Vec2(PF_RIGHT, SHOOTER.wallTop), Vec2(PF_RIGHT, BOTTOM)), { kind: 'wall' }, 0.2);
    wallFix(new Circle(Vec2(PF_RIGHT, SHOOTER.wallTop), 0.12), { kind: 'wall' });
    // One-way gate at the top of the shooter lane
    wallFix(new Edge(Vec2(this.gate.a.x, this.gate.a.y), Vec2(this.gate.b.x, this.gate.b.y)), { kind: 'gate' }, 0.1);

    // Inlane guides + table walls
    for (const g of [...this.lower.guides, ...this.layout.walls]) {
      const pts = g.points.map((p) => Vec2(p.x, p.y));
      wallFix(new Chain(pts, !!g.loop), { kind: g.rubber ? 'rubber' : 'wall' }, g.restitution ?? (g.rubber ? 0.6 : 0.3), g.restitution !== undefined ? 0.02 : 0.12);
      if (!g.loop) {
        for (const end of [g.points[0], g.points[g.points.length - 1]]) {
          if (end.x <= PF_LEFT + 0.01 || end.x >= PF_RIGHT - 0.01) continue; // attached to a wall
          wallFix(new Circle(Vec2(end.x, end.y), 0.15), { kind: 'wall' });
        }
      }
    }
    // Top rollover lane guides
    for (const [a, b] of laneGuides(this.layout)) {
      wallFix(new Edge(Vec2(a.x, a.y), Vec2(b.x, b.y)), { kind: 'wall' }, 0.3);
      wallFix(new Circle(Vec2(a.x, a.y), 0.16), { kind: 'post' }, 0.5);
      wallFix(new Circle(Vec2(b.x, b.y), 0.16), { kind: 'post' }, 0.5);
    }
    // Posts
    const posts = [...this.lower.posts, ...this.layout.posts];
    for (const p of posts) wallFix(new Circle(Vec2(p.x, p.y), p.r), { kind: 'post' }, 0.6, 0.2);
    if (this.preset.centerPost) {
      const c = this.lower.centerPost;
      wallFix(new Circle(Vec2(c.x, c.y), 0.3), { kind: 'post' }, 0.5, 0.2);
    }

    // Slingshots
    this.lower.slings.forEach((s, i) => {
      wallFix(new Polygon(s.tri.map((p) => Vec2(p.x, p.y))), { kind: 'sling', index: i }, 0.5, 0.2);
    });

    // Pop bumpers
    this.layout.bumpers.forEach((b, i) => {
      wallFix(new Circle(Vec2(b.x, b.y), b.r), { kind: 'bumper', index: i }, 0.5, 0.05);
    });

    // Drop targets (own bodies so they can be dropped)
    this.layout.targetBank.targets.forEach((t, i) => {
      const body = w.createBody({ type: 'static' });
      body.createFixture({
        shape: new Polygon(targetCorners(t, this.layout.targetBank.angle).map((p) => Vec2(p.x, p.y))),
        restitution: 0.25,
        friction: 0.2,
        filterCategoryBits: CAT_WALL,
        filterMaskBits: 0xffff,
        userData: { kind: 'target', index: i } satisfies UD,
      });
      this.targetBodies.push(body);
    });

    // Ramps: rails on the ramp layer + short floor flaps at the entrance.
    for (const r of this.layout.ramps) {
      const center = smoothPath(r.path, 6);
      const left = offsetPolyline(center, r.width / 2);
      const right = offsetPolyline(center, -r.width / 2);
      this.rampRails.push({ left, right, center, width: r.width, label: r.label });
      const rampBody = this.staticBody();
      for (const rail of [left, right]) {
        rampBody.createFixture({
          shape: new Chain(rail.map((p) => Vec2(p.x, p.y)), false),
          restitution: 0.2,
          friction: 0.05,
          filterCategoryBits: CAT_RAMP,
          filterMaskBits: 0xffff,
          userData: { kind: 'ramp' } satisfies UD,
        });
        // floor flap: first ~1.3 units of each rail are physical on the playfield too
        const flap: Pt[] = [rail[0]];
        let acc = 0;
        for (let i = 1; i < rail.length && acc < 1.3; i++) {
          acc += len(sub(rail[i], rail[i - 1]));
          flap.push(rail[i]);
        }
        wallFix(new Chain(flap.map((p) => Vec2(p.x, p.y)), false), { kind: 'wall' }, 0.3);
        wallFix(new Circle(Vec2(rail[0].x, rail[0].y), 0.14), { kind: 'wall' });
      }
    }

    // Plunger (kinematic)
    this.plunger = w.createBody({ type: 'kinematic', position: Vec2(SHOOTER.x, SHOOTER.plungerRestY + SHOOTER.plungerHalfH) });
    this.plunger.createFixture({
      shape: new Box(SHOOTER.plungerHalfW, SHOOTER.plungerHalfH),
      restitution: 0.05,
      friction: 0.4,
      filterCategoryBits: CAT_WALL,
      filterMaskBits: 0xffff,
      userData: { kind: 'plunger' } satisfies UD,
    });

    // Flippers (kinematic, driven by angular velocity so they transfer momentum)
    const geoms: FlipperGeom[] = [...this.lower.flippers];
    for (const uf of this.layout.upperFlippers) {
      const rest = uf.side === 'left' ? FLIPPER_REST : -FLIPPER_REST;
      const up = uf.side === 'left' ? FLIPPER_UP : -FLIPPER_UP;
      geoms.push({
        id: `upper-${geoms.length}`,
        side: uf.side,
        pivot: v(uf.x, uf.y),
        length: uf.length,
        baseR: 0.42,
        tipR: 0.22,
        restAngle: rest,
        upAngle: up,
        upper: true,
      });
    }
    for (const g of geoms) {
      const body = w.createBody({ type: 'kinematic', position: Vec2(g.pivot.x, g.pivot.y), angle: g.restAngle });
      const sx = g.side === 'left' ? 1 : -1;
      const fd = { restitution: 0.22, friction: 0.55, filterCategoryBits: CAT_WALL, filterMaskBits: 0xffff, userData: { kind: 'flipper' } as UD };
      body.createFixture({
        ...fd,
        shape: new Polygon([Vec2(0, -g.baseR), Vec2(sx * g.length, -g.tipR), Vec2(sx * g.length, g.tipR), Vec2(0, g.baseR)]),
      });
      body.createFixture({ ...fd, shape: new Circle(Vec2(0, 0), g.baseR) });
      body.createFixture({ ...fd, shape: new Circle(Vec2(sx * g.length, 0), g.tipR) });
      this.flippers.push({ geom: g, body, pressed: false });
    }

    // Contact listeners
    const gateSide = this.gateSide(v(SHOOTER.x, SHOOTER.wallTop + 2));
    w.on('pre-solve', (contact: Contact) => {
      const pair = this.ballPair(contact);
      if (!pair) return;
      if (pair.other.kind === 'gate') {
        const p = pair.ball.body.getPosition();
        // Ball coming up from the shooter lane passes, ball on the playfield side is blocked.
        if (Math.sign(this.gateSide(p)) === Math.sign(gateSide)) contact.setEnabled(false);
      }
    });
    w.on('begin-contact', (contact: Contact) => {
      const pair = this.ballPair(contact);
      if (!pair) return;
      const wm = contact.getWorldManifold(null);
      let n = wm ? v(wm.normal.x, wm.normal.y) : v(0, 0);
      if (pair.ballIsB) n = scale(n, -1); // normal from ball towards other
      const bv = pair.ball.body.getLinearVelocity();
      const speed = Math.max(0, dot(v(bv.x, bv.y), n));
      this.contactQueue.push({ ball: pair.ball, other: pair.other, normal: n, speed });
    });
  }

  private gateSide(p: Pt): number {
    const { a, b } = this.gate;
    return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  }

  private ballPair(contact: Contact): { ball: Ball; other: UD; ballIsB: boolean } | null {
    const fa: Fixture = contact.getFixtureA();
    const fb: Fixture = contact.getFixtureB();
    const ba = fa.getBody().getUserData() as Ball | null;
    const bb = fb.getBody().getUserData() as Ball | null;
    if (ba && ba.body) return { ball: ba, other: (fb.getUserData() as UD) ?? { kind: 'wall' }, ballIsB: false };
    if (bb && bb.body) return { ball: bb, other: (fa.getUserData() as UD) ?? { kind: 'wall' }, ballIsB: true };
    return null;
  }

  // ------------------------------------------------------------------ balls
  private spawnBall(p: Pt, vel: Pt = v(0, 0)): Ball {
    const body = this.world.createBody({
      type: 'dynamic',
      position: Vec2(p.x, p.y),
      linearVelocity: Vec2(vel.x, vel.y),
      bullet: true,
      linearDamping: 0.06,
      angularDamping: 0.4,
      allowSleep: false,
    });
    const ball: Ball = {
      id: this.nextBallId++,
      body,
      layer: 'floor',
      rampIndex: -1,
      alive: true,
      inShooter: p.x > PF_RIGHT,
      held: null,
      ejectCooldownUntil: 0,
      zones: new Set(),
      trail: [],
      stillTime: 0,
      spin: 0,
    };
    body.createFixture({
      shape: new Circle(Vec2(0, 0), BALL_R),
      density: 1,
      friction: 0.15,
      restitution: 0.12,
      filterCategoryBits: CAT_BALL,
      filterMaskBits: MASK_FLOOR_BALL,
      userData: { kind: 'ball' } satisfies UD,
    });
    body.setUserData(ball);
    this.balls.push(ball);
    return ball;
  }

  private setLayer(ball: Ball, layer: 'floor' | 'ramp' | 'none'): void {
    const f = ball.body.getFixtureList();
    if (!f) return;
    if (layer === 'floor') f.setFilterData({ groupIndex: 0, categoryBits: CAT_BALL, maskBits: MASK_FLOOR_BALL });
    else if (layer === 'ramp') f.setFilterData({ groupIndex: 0, categoryBits: CAT_RAMPBALL, maskBits: MASK_RAMP_BALL });
    else f.setFilterData({ groupIndex: 0, categoryBits: CAT_BALL, maskBits: 0 });
    if (layer !== 'none') ball.layer = layer;
  }

  private removeBall(ball: Ball): void {
    ball.alive = false;
    this.world.destroyBody(ball.body);
    this.balls = this.balls.filter((b) => b !== ball);
  }

  private shooterOccupied(): boolean {
    return this.balls.some((b) => b.alive && b.inShooter && b.body.getPosition().y > SHOOTER.wallTop + 2);
  }

  private placeBallInShooter(): Ball {
    return this.spawnBall(v(SHOOTER.x, SHOOTER.plungerRestY - BALL_R - 0.03));
  }

  // ------------------------------------------------------------------ game flow
  /** Start (or restart) a game cleanly. */
  startGame(): void {
    for (const b of [...this.balls]) this.removeBall(b);
    this.score = 0;
    this.ballNumber = 1;
    this.extraBalls = 0;
    this.multiballProgress = 0;
    this.multiballActive = false;
    this.pendingLaunches = 0;
    this.bankCompletions = 0;
    this.rampShots = 0;
    this.extraBallAwarded = false;
    this.endGameAfterBall = false;
    this.ballsDrained = 0;
    this.ballsSaved = 0;
    this.lanes = this.lanes.map(() => false);
    this.resetTargets();
    this.popups = [];
    this.messages = [];
    this.paused = false;
    this.accumulator = 0;
    this.plungerHeld = false;
    this.plungerCharge = 0;
    this.plungerState = 'idle';
    this.autoFireAt = -1;
    this.phase = 'playing';
    this.hooks.sound('start');
    this.message('BALL 1', 'Pull the plunger to launch', 2.5);
    this.newBall();
  }

  private newBall(): void {
    this.bonus = 0;
    this.bonusMultiplier = 1;
    this.tilted = false;
    this.tiltWarnings = 0;
    this.tiltMeter = 0;
    this.ballSaveArmed = true;
    this.ballSaveUntil = 0;
    this.bonusAwarded = false;
    this.kickbackLit = this.preset.kickback;
    this.placeBallInShooter();
  }

  private ballSaveSeconds(): number {
    const o = this.settings.ballSaveOverride;
    if (o < 0) return 0;
    if (o > 0) return o;
    return this.preset.ballSave;
  }

  get ballSaveActive(): boolean {
    return !this.tilted && this.time < this.ballSaveUntil;
  }

  get ballsInPlay(): number {
    return this.balls.filter((b) => b.alive).length + this.pendingLaunches;
  }

  private onDrain(ball: Ball): void {
    if (!ball.alive) return;
    this.removeBall(ball);
    this.ballsDrained++;
    this.flashes['drain'] = this.time;
    if (this.phase !== 'playing') return;

    if (this.ballSaveActive) {
      this.ballsSaved++;
      this.pendingLaunches++;
      this.hooks.sound('ballSave');
      this.message('BALL SAVED', '', 1.8);
      return;
    }
    const remaining = this.ballsInPlay;
    if (remaining > 0) {
      if (this.multiballActive && remaining <= 1) {
        this.multiballActive = false;
        this.message('MULTIBALL OVER', '', 1.6);
      }
      this.hooks.sound('drain', 0.5);
      return;
    }
    // Ball over
    this.multiballActive = false;
    this.hooks.sound('drain');
    this.phase = 'bonus';
    const total = this.tilted || !this.settings.endOfBallBonus ? 0 : this.bonus * this.bonusMultiplier;
    this.bonusPhaseEnd = this.time + (total > 0 ? 2.6 : 1.4);
    this.bonusAwarded = false;
    if (this.tilted) this.message('TILT', 'Bonus lost', 2.4);
    else if (total > 0) this.message(`BONUS ${this.bonus.toLocaleString('en-US')} × ${this.bonusMultiplier}`, `= ${total.toLocaleString('en-US')}`, 2.6);
    else this.message('BALL OVER', '', 1.4);
    if (this.tilted && this.settings.tiltPenalty === 'endGame') this.endGameAfterBall = true;
  }

  private finishBonus(): void {
    if (!this.bonusAwarded) {
      this.bonusAwarded = true;
      if (!this.tilted && this.settings.endOfBallBonus) this.addRaw(this.bonus * this.bonusMultiplier);
    }
    if (this.endGameAfterBall) return this.gameOver();
    if (this.extraBalls > 0) {
      this.extraBalls--;
      this.phase = 'playing';
      this.message('SHOOT AGAIN', `Ball ${this.ballNumber}`, 2.2);
      this.newBall();
      return;
    }
    if (this.ballNumber >= this.settings.ballsPerGame) return this.gameOver();
    this.ballNumber++;
    this.phase = 'playing';
    this.message(`BALL ${this.ballNumber}`, this.ballNumber === this.settings.ballsPerGame ? 'Last ball!' : '', 2.2);
    this.newBall();
  }

  private gameOver(): void {
    this.phase = 'gameOver';
    for (const b of [...this.balls]) this.removeBall(b);
    this.pendingLaunches = 0;
    this.flippers.forEach((f) => (f.pressed = false));
    this.message('GAME OVER', '', 9999);
    this.hooks.sound('gameOver');
    this.hooks.gameOver?.(this.score);
  }

  // ------------------------------------------------------------------ scoring
  private addRaw(points: number): void {
    this.score += Math.round(points);
    if (this.settings.extraBallScore > 0 && !this.extraBallAwarded && this.score >= this.settings.extraBallScore) {
      this.extraBallAwarded = true;
      this.extraBalls++;
      this.hooks.sound('extraBall');
      this.message('EXTRA BALL!', '', 2.2);
    }
  }

  /** Award points (scaled by difficulty and multiball) and show a popup. Returns awarded points. */
  award(base: number, at: Pt | null, color = '#ffffff', bonusAdd = 0): number {
    if (this.tilted || this.phase !== 'playing') return 0;
    const mult = this.preset.scoreMultiplier * (this.multiballActive ? 2 : 1);
    const pts = Math.max(10, Math.round((base * mult) / 10) * 10);
    this.addRaw(pts);
    this.bonus += bonusAdd;
    if (at) {
      this.popups.push({ x: at.x, y: at.y, text: pts.toLocaleString('en-US'), color, born: this.time });
      if (this.popups.length > 30) this.popups.shift();
    }
    return pts;
  }

  private message(text: string, sub = '', seconds = 2): void {
    this.messages = this.messages.filter((m) => m.until > this.time && m.until < 9000);
    this.messages.push({ text, sub, until: this.time + seconds });
  }

  private resetTargets(): void {
    this.targetsDown = this.targetsDown.map(() => false);
    this.targetBodies.forEach((b) => b.setActive(true));
    this.bankResetAt = -1;
  }

  private bumpMultiballProgress(): void {
    if (!this.settings.multiball || this.multiballActive) return;
    this.multiballProgress++;
    if (this.multiballProgress >= this.settings.multiballTrigger) {
      this.multiballProgress = 0;
      this.multiballActive = true;
      this.pendingLaunches += this.settings.multiballBalls - 1;
      this.ballSaveUntil = Math.max(this.ballSaveUntil, this.time + 6);
      this.hooks.sound('multiball');
      this.message('MULTIBALL!', 'Ramps & saucers score JACKPOT', 3);
      this.flashes['multiball'] = this.time;
    }
  }

  private jackpot(at: Pt): void {
    if (!this.multiballActive) return;
    this.award(BASE_POINTS.jackpot, at, '#ffe35c');
    this.hooks.sound('jackpot');
    this.message('JACKPOT!', '', 1.8);
    this.flashes['jackpot'] = this.time;
  }

  // ------------------------------------------------------------------ input
  setFlipper(side: 'left' | 'right', down: boolean): void {
    let changed = false;
    for (const f of this.flippers) {
      if (f.geom.side !== side) continue;
      if (f.pressed !== down) changed = true;
      f.pressed = down;
    }
    if (!changed) return;
    if (this.phase === 'playing' && !this.tilted && !this.paused) {
      this.hooks.sound(down ? 'flipperUp' : 'flipperDown', down ? 0.8 : 0.3);
      if (down) this.rotateLanes(side === 'left' ? -1 : 1);
    }
  }

  private rotateLanes(dir: number): void {
    const n = this.lanes.length;
    if (!this.lanes.some(Boolean) || this.lanes.every(Boolean)) return;
    const next = this.lanes.map((_, i) => this.lanes[(i - dir + n) % n]);
    this.lanes = next;
  }

  setPlunger(down: boolean): void {
    if (this.paused) return;
    if (down && !this.plungerHeld) {
      this.plungerHeld = true;
      if (this.plungerState !== 'fire') {
        this.plungerState = 'pull';
        this.hooks.sound('plungerPull', 0.4);
      }
    } else if (!down && this.plungerHeld) {
      this.plungerHeld = false;
      if (this.plungerState === 'pull') this.firePlunger(this.plungerCharge);
    }
  }

  private firePlunger(charge: number): void {
    this.plungerState = 'fire';
    const c = Math.max(0, Math.min(1, charge));
    this.plungerFireSpeed = (14 + c * 150) * this.settings.plungerPower * Math.sqrt(this.preset.gravity / 58);
    this.hooks.sound('launch', 0.3 + c * 0.7);
  }

  nudge(dir: 'left' | 'right' | 'up'): void {
    if (this.phase !== 'playing' || this.paused || this.tilted) return;
    const imp = dir === 'left' ? v(-9, -2) : dir === 'right' ? v(9, -2) : v(0, -11);
    for (const b of this.balls) {
      if (!b.alive || b.held || b.inShooter) continue;
      const vel = b.body.getLinearVelocity();
      b.body.setLinearVelocity(Vec2(vel.x + imp.x, vel.y + imp.y));
    }
    this.shake = { x: -imp.x * 0.02, y: -imp.y * 0.02, t: this.time };
    this.hooks.sound('nudge', 0.6);
    if (this.settings.tiltPenalty === 'off') return;
    this.tiltMeter += 0.9 * this.preset.tiltSensitivity;
    if (this.tiltMeter > 2.4) {
      this.tiltWarnings++;
      this.tiltMeter = 0.8;
      if (this.tiltWarnings >= 3) {
        this.tilted = true;
        this.ballSaveUntil = 0;
        this.flippers.forEach((f) => (f.pressed = false));
        this.hooks.sound('tilt');
        this.message('TILT', 'Flippers disabled', 3);
      } else {
        this.hooks.sound('tiltWarning');
        this.message('DANGER', `Tilt warning ${this.tiltWarnings} of 2`, 1.5);
      }
    }
  }

  setPaused(p: boolean): void {
    if (this.paused === p) return;
    this.paused = p;
    // Drop any partial frame time so resume never produces a physics jump.
    this.accumulator = 0;
    if (p) {
      this.flippers.forEach((f) => (f.pressed = false));
      this.plungerHeld = false;
      if (this.plungerState === 'pull') {
        this.plungerState = 'fire';
        this.plungerFireSpeed = 8;
      }
    }
  }

  // ------------------------------------------------------------------ update
  /**
   * Advance by real elapsed seconds. Uses a fixed time-step accumulator; long
   * frames are clamped so the simulation never jumps.
   */
  update(dtSeconds: number): void {
    if (this.paused) return;
    const dt = Math.min(Math.max(0, dtSeconds), MAX_STEPS_PER_UPDATE * FIXED_DT);
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_STEPS_PER_UPDATE) {
      this.stepOnce();
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps >= MAX_STEPS_PER_UPDATE) this.accumulator = 0;
  }

  /** Exactly one fixed physics step. */
  stepOnce(): void {
    const dt = FIXED_DT;
    this.time += dt;
    this.updateFlippers(dt);
    this.updatePlunger(dt);
    this.updateHeldBalls();

    this.world.step(dt, 8, 3);

    this.processContacts();
    this.updateBalls(dt);
    this.updateTimers();
  }

  private updateFlippers(dt: number): void {
    for (const f of this.flippers) {
      const active = f.pressed && !this.tilted && this.phase === 'playing';
      const target = active ? f.geom.upAngle : f.geom.restAngle;
      const angle = f.body.getAngle();
      const diff = target - angle;
      const maxW = active ? this.preset.flipperUpSpeed : 17;
      const w = Math.max(-maxW, Math.min(maxW, diff / dt));
      f.body.setAngularVelocity(Math.abs(diff) < 1e-5 ? 0 : w);
    }
  }

  private updatePlunger(dt: number): void {
    const restY = SHOOTER.plungerRestY + SHOOTER.plungerHalfH;
    const y = this.plunger.getPosition().y;
    if (this.autoFireAt > 0 && this.time >= this.autoFireAt && this.plungerState === 'idle') {
      this.autoFireAt = -1;
      this.plungerState = 'pull';
      this.plungerCharge = 0;
    }
    if (this.plungerState === 'pull') {
      if (this.plungerHeld) this.plungerCharge = Math.min(1, this.plungerCharge + dt / 1.1);
      else if (this.autoFireAt === -1 && this.plungerCharge < this.autoFireCharge) this.plungerCharge = Math.min(1, this.plungerCharge + dt / 0.35);
      const target = restY + this.plungerCharge * SHOOTER.plungerTravel;
      const vy = Math.max(-40, Math.min(40, (target - y) / dt));
      this.plunger.setLinearVelocity(Vec2(0, vy));
      if (!this.plungerHeld && this.plungerCharge >= this.autoFireCharge) this.firePlunger(this.autoFireCharge);
    } else if (this.plungerState === 'fire') {
      const vy = Math.max(-this.plungerFireSpeed, (restY - y) / dt);
      if (y - restY <= 1e-4) {
        this.plunger.setLinearVelocity(Vec2(0, 0));
        this.plunger.setPosition(Vec2(SHOOTER.x, restY));
        this.plungerState = 'idle';
        this.plungerCharge = 0;
        if (this.plungerHeld) this.plungerState = 'pull';
      } else {
        this.plunger.setLinearVelocity(Vec2(0, vy));
      }
    } else {
      this.plunger.setLinearVelocity(Vec2(0, 0));
    }
  }

  private updateHeldBalls(): void {
    for (const b of this.balls) {
      if (!b.held) continue;
      const s = this.layout.saucers[b.held.saucer];
      if (this.time >= b.held.until) {
        const ang = s.ejectAngle + (this.rng() - 0.5) * 0.25;
        b.held = null;
        b.body.setGravityScale(1);
        this.setLayer(b, 'floor');
        b.body.setLinearVelocity(Vec2(Math.cos(ang) * s.ejectSpeed, Math.sin(ang) * s.ejectSpeed));
        b.ejectCooldownUntil = this.time + 0.6;
        this.hooks.sound('eject');
        this.flashes[`saucer-${this.layout.saucers.indexOf(s)}`] = this.time;
      } else {
        b.body.setPosition(Vec2(s.x, s.y));
        b.body.setLinearVelocity(Vec2(0, 0));
      }
    }
  }

  /** Rotate a unit vector by a random angle in [-maxAngle, maxAngle]. */
  private jitter(n: Pt, maxAngle: number): Pt {
    const a = (this.rng() * 2 - 1) * maxAngle;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return v(n.x * c - n.y * s, n.x * s + n.y * c);
  }

  private processContacts(): void {
    const q = this.contactQueue;
    this.contactQueue = [];
    for (const c of q) {
      const { ball, other } = c;
      if (!ball.alive) continue;
      const vel = ball.body.getLinearVelocity();
      const p = ball.body.getPosition();
      switch (other.kind) {
        case 'bumper': {
          const b = this.layout.bumpers[other.index ?? 0];
          const key = `bumper-${other.index}`;
          if (this.time - (this.flashes[key] ?? -1) < 0.04) break;
          this.flashes[key] = this.time;
          if (this.tilted) break;
          const n = this.jitter(norm(sub(v(p.x, p.y), b)), 0.08);
          const vn = dot(v(vel.x, vel.y), n);
          const kick = this.preset.bumperKick * (0.9 + this.rng() * 0.2);
          const add2 = Math.max(kick - vn, kick * 0.5);
          ball.body.setLinearVelocity(Vec2(vel.x + n.x * add2, vel.y + n.y * add2));
          this.award(BASE_POINTS.bumper, v(b.x, b.y - b.r - 0.3), this.layout.theme.glow, 100);
          this.hooks.sound('bumper');
          break;
        }
        case 'sling': {
          const s: SlingGeom = this.lower.slings[other.index ?? 0];
          const key = `sling-${other.index}`;
          const sd = segDistance(v(p.x, p.y), s.kickA, s.kickB);
          const side = dot(sub(v(p.x, p.y), s.kickA), s.normal);
          if (sd.t > 0.06 && sd.t < 0.94 && side > 0 && this.time - (this.flashes[key] ?? -1) > 0.08) {
            this.flashes[key] = this.time;
            if (this.tilted) break;
            // Real slingshots are never perfectly repeatable: vary strength and angle a little,
            // which also prevents endless sling-to-sling ping-pong.
            const kick = this.preset.slingKick * (0.85 + this.rng() * 0.3);
            const n = this.jitter(s.normal, 0.14);
            const vn = dot(v(vel.x, vel.y), n);
            const add2 = Math.max(kick - vn, kick * 0.4);
            ball.body.setLinearVelocity(Vec2(vel.x + n.x * add2, vel.y + n.y * add2));
            this.award(BASE_POINTS.sling, add(s.kickA, scale(sub(s.kickB, s.kickA), 0.5)), this.layout.theme.rubber, 10);
            this.hooks.sound('sling');
          } else if (c.speed > 6) this.hooks.sound('rubber', Math.min(1, c.speed / 60));
          break;
        }
        case 'target': {
          const i = other.index ?? 0;
          if (this.targetsDown[i] || c.speed < 2.5) break;
          this.targetsDown[i] = true;
          this.flashes[`target-${i}`] = this.time;
          this.award(BASE_POINTS.target, this.layout.targetBank.targets[i], this.layout.theme.accent, 1000);
          this.hooks.sound('target');
          if (this.targetsDown.every(Boolean)) {
            this.bankCompletions++;
            const t = this.layout.targetBank.targets[1];
            this.award(this.settings.targetBankBonus * Math.min(this.bankCompletions, 4), v(t.x, t.y - 1.2), '#ffe35c', 5000);
            this.message('TARGET BANK!', `Bonus ×${Math.min(this.bankCompletions, 4)}`, 2);
            this.hooks.sound('bankComplete');
            this.flashes['bank'] = this.time;
            this.bankResetAt = this.time + 1.4;
            this.bumpMultiballProgress();
          }
          break;
        }
        case 'post':
        case 'rubber':
          if (c.speed > 6) this.hooks.sound('rubber', Math.min(1, c.speed / 60));
          break;
        case 'wall':
        case 'ramp':
        case 'plunger':
        case 'gate':
          if (c.speed > 14 && this.time - this.lastWallSound > 0.05) {
            this.lastWallSound = this.time;
            this.hooks.sound('wall', Math.min(1, c.speed / 120));
          }
          break;
        default:
          break;
      }
    }
  }

  private inZone(ball: Ball, id: string, inside: boolean): boolean {
    // returns true on entering
    if (inside) {
      if (ball.zones.has(id)) return false;
      ball.zones.add(id);
      return true;
    }
    ball.zones.delete(id);
    return false;
  }

  private updateBalls(dt: number): void {
    for (const ball of [...this.balls]) {
      if (!ball.alive) continue;
      const body = ball.body;
      const p = body.getPosition();
      const vel = body.getLinearVelocity();
      const pos = v(p.x, p.y);
      const vv = v(vel.x, vel.y);
      const speed = len(vv);

      // Speed clamp keeps the solver stable
      if (speed > MAX_BALL_SPEED) body.setLinearVelocity(Vec2((vel.x / speed) * MAX_BALL_SPEED, (vel.y / speed) * MAX_BALL_SPEED));

      // Safety: ball must remain inside the cabinet. If it ever escapes (should not happen),
      // put it back in the shooter lane instead of losing it.
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < PF_LEFT - 0.2 || p.x > OUTER_RIGHT + 0.2 || p.y > TABLE_H + 0.5 || p.y < archY(p.x) - 0.6) {
        this.relocateToShooter(ball);
        continue;
      }

      // Visual trail / spin
      ball.trail.push(pos);
      if (ball.trail.length > 8) ball.trail.shift();
      ball.spin += (speed * dt) / BALL_R;

      // Shooter lane tracking
      const wasInShooter = ball.inShooter;
      ball.inShooter = p.x > PF_RIGHT;
      if (wasInShooter && !ball.inShooter) this.onLaunched();

      if (ball.held) continue;

      if (ball.layer === 'floor') {
        // Drain
        if (p.y > DRAIN_Y && p.x < PF_RIGHT) {
          this.onDrain(ball);
          continue;
        }
        this.checkRampEntry(ball, pos, vv);
        this.checkZones(ball, pos, vv);
        this.checkSaucers(ball, pos, speed);
      } else {
        this.checkRampProgress(ball, pos);
      }

      // Stuck detection ("ball search")
      if (speed < 1.2 && !ball.inShooter && !ball.held && !this.cradled(pos)) {
        ball.stillTime += dt;
        if (ball.stillTime > 4) {
          ball.stillTime = 0;
          body.setLinearVelocity(Vec2((this.rng() - 0.5) * 30, -20 - this.rng() * 15));
          this.hooks.sound('kickback', 0.4);
        }
      } else ball.stillTime = 0;
    }
  }

  private cradled(p: Pt): boolean {
    return this.flippers.some((f) => f.pressed && len(sub(p, f.geom.pivot)) < f.geom.length + 1.2);
  }

  private relocateToShooter(ball: Ball): void {
    this.relocations++;
    ball.held = null;
    ball.body.setGravityScale(1);
    this.setLayer(ball, 'floor');
    ball.body.setPosition(Vec2(SHOOTER.x, SHOOTER.plungerRestY - BALL_R - 2));
    ball.body.setLinearVelocity(Vec2(0, 0));
    ball.inShooter = true;
    ball.trail = [];
    if (this.autoFireAt < 0) this.autoFireAt = this.time + 0.8;
  }

  private onLaunched(): void {
    if (this.ballSaveArmed && this.phase === 'playing') {
      this.ballSaveArmed = false;
      const s = this.ballSaveSeconds();
      if (s > 0) this.ballSaveUntil = this.time + s;
    }
  }

  private checkRampEntry(ball: Ball, pos: Pt, vel: Pt): void {
    for (let i = 0; i < this.rampRails.length; i++) {
      const r = this.rampRails[i];
      const p0 = r.center[0];
      const dir = norm(sub(r.center[2], p0));
      const rel = sub(pos, p0);
      const u = dot(rel, dir);
      const w = rel.x * -dir.y + rel.y * dir.x;
      if (u >= -0.1 && u <= 1.0 && Math.abs(w) < r.width / 2 - 0.15 && dot(vel, dir) > 3) {
        ball.rampIndex = i;
        this.setLayer(ball, 'ramp');
        ball.zones.clear();
        return;
      }
    }
  }

  private checkRampProgress(ball: Ball, pos: Pt): void {
    const r = this.rampRails[ball.rampIndex];
    if (!r) {
      this.setLayer(ball, 'floor');
      return;
    }
    const c = r.center;
    const p0 = c[0];
    const dir = norm(sub(c[2], p0));
    const u = dot(sub(pos, p0), dir);
    const w0 = Math.abs(sub(pos, p0).x * -dir.y + sub(pos, p0).y * dir.x);
    if (u < -0.35 && w0 < r.width) {
      // rolled back down the entrance
      this.setLayer(ball, 'floor');
      ball.rampIndex = -1;
      return;
    }
    const pe = c[c.length - 1];
    const de = norm(sub(pe, c[c.length - 3]));
    const ue = dot(sub(pos, pe), de);
    if (ue >= -0.05) {
      this.setLayer(ball, 'floor');
      const idx = ball.rampIndex;
      ball.rampIndex = -1;
      this.onRampComplete(idx, pos);
    }
  }

  private onRampComplete(idx: number, at: Pt): void {
    const combo = this.time - this.lastRampTime < 5;
    this.rampShots++;
    this.lastRampTime = this.time;
    this.flashes[`ramp-${idx}`] = this.time;
    this.award(BASE_POINTS.ramp * (combo ? 2 : 1), v(at.x + 1.5, at.y - 2), this.layout.theme.neon, 2000);
    this.hooks.sound('ramp');
    if (combo) this.message('COMBO!', 'Ramp ×2', 1.4);
    if (this.multiballActive) this.jackpot(at);
    else this.bumpMultiballProgress();
  }

  private checkZones(ball: Ball, pos: Pt, vel: Pt): void {
    // Top rollover lanes
    const tl = this.layout.topLanes;
    tl.xs.forEach((x, i) => {
      const inside = Math.abs(pos.x - x) < 0.55 && Math.abs(pos.y - (tl.y + tl.length * 0.55)) < 0.5;
      if (this.inZone(ball, `lane-${i}`, inside)) this.onTopLane(i);
    });
    // Inlanes / outlanes / kickbacks
    for (const z of this.lower.zones) {
      const inside = len(sub(pos, z.at)) < z.r;
      if (!this.inZone(ball, z.id, inside)) continue;
      this.onLowerZone(ball, z, vel);
    }
  }

  private onTopLane(i: number): void {
    const x = this.layout.topLanes.xs[i];
    const y = this.layout.topLanes.y;
    this.flashes[`lane-${i}`] = this.time;
    this.award(BASE_POINTS.lane, v(x, y + 3.2), this.layout.theme.accent, 500);
    this.lanes[i] = true;
    this.hooks.sound('lane');
    if (this.lanes.every(Boolean)) {
      this.lanes = this.lanes.map(() => false);
      this.bonusMultiplier = Math.min(this.settings.maxBonusMultiplier, this.bonusMultiplier + 1);
      this.award(BASE_POINTS.allLanes, v(this.layout.topLanes.xs[Math.floor(this.layout.topLanes.xs.length / 2)], y + 4.5), '#ffe35c');
      this.message(`BONUS ×${this.bonusMultiplier}`, 'Lanes complete', 1.6);
      this.hooks.sound('lanesComplete');
      this.flashes['lanes'] = this.time;
    }
  }

  private onLowerZone(ball: Ball, z: ZoneGeom, vel: Pt): void {
    this.flashes[z.id] = this.time;
    if (z.kind === 'inlane') {
      if (vel.y > 0) {
        this.award(BASE_POINTS.inlane, v(z.at.x, z.at.y - 1), this.layout.theme.accent, 200);
        this.hooks.sound('lane', 0.5);
      }
    } else if (z.kind === 'outlane') {
      if (vel.y > 0) {
        this.award(BASE_POINTS.outlane, v(z.at.x + (z.side === 'left' ? 1.2 : -1.2), z.at.y - 1), '#ff6b6b', 500);
        this.hooks.sound('outlane');
      }
    } else if (z.kind === 'kickback') {
      if (this.kickbackLit && !this.tilted && this.time > (this.kickbackCooldown[z.id] ?? 0)) {
        this.kickbackCooldown[z.id] = this.time + 1.5;
        ball.body.setLinearVelocity(Vec2(0, -95 * Math.sqrt(this.preset.gravity / 58)));
        this.award(BASE_POINTS.kickback, z.at, '#7dff9a');
        this.hooks.sound('kickback');
      }
    }
  }

  private checkSaucers(ball: Ball, pos: Pt, speed: number): void {
    if (this.time < ball.ejectCooldownUntil) return;
    this.layout.saucers.forEach((s, i) => {
      if (ball.held) return;
      if (len(sub(pos, s)) < 0.55 && speed < 75) {
        if (this.balls.some((b) => b.held && b.held.saucer === i)) return;
        ball.held = { saucer: i, until: this.time + 1.1 };
        ball.body.setGravityScale(0);
        ball.body.setLinearVelocity(Vec2(0, 0));
        this.setLayer(ball, 'none');
        this.flashes[`saucer-${i}`] = this.time;
        this.award(BASE_POINTS.saucer, v(s.x, s.y - 1.2), this.layout.theme.glow, 1000);
        this.hooks.sound('saucer');
        if (this.multiballActive) this.jackpot(s);
        else {
          this.bumpMultiballProgress();
          if (this.multiballActive) ball.held.until = this.time + 2.0;
        }
      }
    });
  }

  private updateTimers(): void {
    // Drop targets reset after completion, but never into a ball.
    if (this.bankResetAt > 0 && this.time >= this.bankResetAt) {
      const blocked = this.balls.some((b) =>
        this.layout.targetBank.targets.some((t) => len(sub(v(b.body.getPosition().x, b.body.getPosition().y), t)) < 1.3),
      );
      if (blocked) this.bankResetAt = this.time + 0.3;
      else this.resetTargets();
    }
    // Deactivate targets that were dropped (outside the world step)
    this.targetsDown.forEach((d, i) => {
      if (d && this.targetBodies[i].isActive()) this.targetBodies[i].setActive(false);
    });
    // Tilt meter decay
    this.tiltMeter = Math.max(0, this.tiltMeter - FIXED_DT * 0.7);

    // Auto launch queued balls (multiball / ball save)
    if (this.phase === 'playing' && this.pendingLaunches > 0 && !this.shooterOccupied() && this.plungerState === 'idle' && this.autoFireAt < 0) {
      this.pendingLaunches--;
      this.placeBallInShooter();
      this.autoFireAt = this.time + 0.45;
    }
    if (this.phase === 'bonus') {
      if (this.time >= this.bonusPhaseEnd) this.finishBonus();
      else if (Math.floor(this.time * 12) !== Math.floor((this.time - FIXED_DT) * 12) && this.bonus > 0 && !this.tilted) this.hooks.sound('bonusTick', 0.3);
    }
    // Old popups
    if (this.popups.length && this.time - this.popups[0].born > 1.4) this.popups.shift();
  }

  // ------------------------------------------------------------------ HUD
  snapshot(): HudSnapshot {
    const live = this.messages.filter((m) => m.until > this.time);
    const msg = live[live.length - 1];
    return {
      phase: this.phase,
      paused: this.paused,
      score: this.score,
      ball: this.ballNumber,
      ballsPerGame: this.settings.ballsPerGame,
      extraBalls: this.extraBalls,
      bonus: this.bonus,
      bonusMultiplier: this.bonusMultiplier,
      multiball: this.multiballActive,
      ballsInPlay: this.ballsInPlay,
      ballSave: this.ballSaveActive,
      tiltWarnings: this.tiltWarnings,
      tilted: this.tilted,
      message: msg?.text ?? '',
      subMessage: msg?.sub ?? '',
      plungerCharge: this.plungerState === 'pull' ? this.plungerCharge : 0,
      multiballProgress: this.multiballProgress,
      multiballTrigger: this.settings.multiballTrigger,
      ballInShooter: this.shooterOccupied(),
      lanesLit: this.lanes.map((l) => (l ? '1' : '0')).join(''),
      targetsDown: this.targetsDown.map((d) => (d ? '1' : '0')).join(''),
      bankCompletions: this.bankCompletions,
      rampShots: this.rampShots,
      kickbackLit: this.kickbackLit,
    };
  }

  /** Plunger tip y position (for rendering). */
  plungerTopY(): number {
    return this.plunger.getPosition().y - SHOOTER.plungerHalfH;
  }

  /** Expose a few internals for tests/debug. */
  debug() {
    return { CX, TABLE_W, gateSide: (p: Pt) => this.gateSide(p) };
  }
}
