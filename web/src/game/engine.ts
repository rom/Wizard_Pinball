import { fmt, t as tr } from '../i18n';
import { Body, Box, Chain, Circle, Contact, Edge, Fixture, Polygon, PrismaticJoint, Settings as PlanckSettings, Vec2, World } from 'planck';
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
import { FLIPPER_REST, FLIPPER_UP, buildLower, laneGuides, standupCorners, targetCorners } from './tables';
import type { FlipperGeom, LowerGeom, SlingGeom, ZoneGeom } from './tables';
import type { BashToyDef, CaptiveToyDef, DifficultyPreset, Pt, Settings, SpinnerDef, StandupGroupDef, TableLayout, ToyDef, VortexToyDef } from './types';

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
  standup: 1500,
  standupGroup: 20000,
  spinner: 100,
  toyHit: 2500,
  toyDefeat: 50000,
  captive: 10000,
  vortex: 500,
  lock: 15000,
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
  | 'outlane'
  | 'standup'
  | 'standupGroup'
  | 'spinner'
  | 'toyHit'
  | 'toyDefeat'
  | 'captive'
  | 'vortex'
  | 'lock'
  | 'lockLit'
  | 'mission'
  | 'wizard';

export interface EngineHooks {
  sound(name: SoundName, volume?: number): void;
  /** Final scores, one per player. */
  gameOver?(scores: number[]): void;
}

/**
 * 'waiting' (turn-based online play only): a game is in progress but this
 * table is idle between the player's turns; resumeTurn() serves the next ball.
 * Treat it like "game in progress, no gameplay input".
 */
export type Phase = 'attract' | 'playing' | 'bonus' | 'waiting' | 'gameOver';

/** Reported when a turn ends in turn-based play (see PinballEngine.turnBased). */
export interface TurnEnd {
  score: number;
  /** Balls this player has finished (extra balls not counted). */
  ballsPlayed: number;
  /** The player's game is over (last ball, or tilted out). */
  done: boolean;
}

interface UD {
  kind: 'wall' | 'rubber' | 'bumper' | 'sling' | 'target' | 'flipper' | 'plunger' | 'gate' | 'post' | 'ramp' | 'ball' | 'standup' | 'toy' | 'captive';
  group?: number;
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

/** A backbox message: a translation key (msg.<key> / msg.<key>.sub) with parameters. */
export interface Message {
  key: string;
  params: Record<string, string | number>;
  until: number;
}

export interface HudSnapshot {
  phase: Phase;
  paused: boolean;
  score: number;
  playerCount: number;
  /** 0-based index of the player whose turn it is. */
  currentPlayer: number;
  /** All players' scores, comma separated (a string so snapshots compare cheaply). */
  scores: string;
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
  /** Current backbox message key ('' when none) and its parameters as JSON. */
  message: string;
  messageParams: string;
  plungerCharge: number;
  multiballProgress: number;
  multiballTrigger: number;
  ballInShooter: boolean;
  /** Attract-mode demo game in progress. */
  demo: boolean;
  missionIndex: number;
  missionsTotal: number;
  missionKind: string;
  missionToy: string;
  missionProgress: number;
  missionTarget: number;
  wizard: boolean;
  wizardTimeLeft: number;
  /** '1'/'0' per top lane, per drop target. */
  lanesLit: string;
  targetsDown: string;
  bankCompletions: number;
  rampShots: number;
  kickbackLit: boolean;
  /** '1'/'0' per stand-up, groups separated by '|'. */
  standupsLit: string;
  spinnerRevs: number;
  toyHits: number;
  toysDefeated: number;
  captiveHits: number;
  hasLock: boolean;
  lockLit: boolean;
  locks: number;
  locksNeeded: number;
  /** This engine is a spectator puppet showing someone else's table. */
  spectating: boolean;
}

/** Everything that belongs to one player and survives between their turns. */
export interface PlayerState {
  score: number;
  ballsPlayed: number;
  extraBalls: number;
  extraBallAwarded: boolean;
  /** Finished early (tilt with the "end game" penalty). */
  out: boolean;
  lanes: boolean[];
  targetsDown: boolean[];
  bankCompletions: number;
  multiballProgress: number;
  locks: number;
  lockLit: boolean;
  standupLit: boolean[][];
  toyHits: number[];
  toyHitsTotal: number;
  toysDefeated: number;
  captiveHits: number;
  rampShots: number;
  spinnerRevs: number;
  missionIndex: number;
  missionProgress: number;
}

export type MissionKind = 'bumpers' | 'lanes' | 'bank' | 'ramps' | 'spinners' | 'standups' | 'toy' | 'captive' | 'saucers' | 'multiball';

export interface Mission {
  kind: MissionKind;
  target: number;
  /** For 'toy' missions: the toy's name. */
  toy?: string;
}

/** Per-game counters (for stats and achievements). */
export interface GameStats {
  bumpers: number;
  slings: number;
  ramps: number;
  targets: number;
  banks: number;
  lanesComplete: number;
  spins: number;
  standupGroups: number;
  toyHits: number;
  toysDefeated: number;
  captive: number;
  saucers: number;
  locks: number;
  multiballs: number;
  jackpots: number;
  missions: number;
  wizardModes: number;
  tilts: number;
  tiltWarnings: number;
  ballSaves: number;
  extraBalls: number;
  balls: number;
}

export const emptyGameStats = (): GameStats => ({
  bumpers: 0,
  slings: 0,
  ramps: 0,
  targets: 0,
  banks: 0,
  lanesComplete: 0,
  spins: 0,
  standupGroups: 0,
  toyHits: 0,
  toysDefeated: 0,
  captive: 0,
  saucers: 0,
  locks: 0,
  multiballs: 0,
  jackpots: 0,
  missions: 0,
  wizardModes: 0,
  tilts: 0,
  tiltWarnings: 0,
  ballSaves: 0,
  extraBalls: 0,
  balls: 0,
});

/**
 * The mission ladder for a table: three basics, up to two table features, then
 * a multiball. Completing them all starts Wizard Mode.
 */
export function buildMissions(layout: TableLayout, multiball: boolean): Mission[] {
  const m: Mission[] = [
    { kind: 'bumpers', target: 15 },
    { kind: 'lanes', target: 2 },
    { kind: 'bank', target: 2 },
  ];
  const features: Mission[] = [];
  const bash = (layout.toys ?? []).find((t) => t.kind === 'bash') as BashToyDef | undefined;
  if (layout.ramps.length) features.push({ kind: 'ramps', target: 3 });
  if (bash) features.push({ kind: 'toy', target: 1, toy: bash.name });
  if ((layout.toys ?? []).some((t) => t.kind === 'captive')) features.push({ kind: 'captive', target: 2 });
  if (layout.spinners?.length) features.push({ kind: 'spinners', target: 30 });
  if (layout.standups?.length) features.push({ kind: 'standups', target: 2 });
  if (layout.saucers.length) features.push({ kind: 'saucers', target: 3 });
  m.push(...features.slice(0, 2));
  if (multiball) m.push({ kind: 'multiball', target: 1 });
  return m;
}

export const WIZARD_SECONDS = 45;

export interface SpinnerState {
  def: SpinnerDef;
  angle: number;
  w: number;
  revs: number;
}

export interface ToyState {
  def: ToyDef;
  body: Body | null;
  joint: PrismaticJoint | null;
  hits: number;
  armed: boolean;
  /** Bash toy: start time offset of the patrol. */
  phase: number;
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
  standups: StandupGroupDef[];
  standupLit: boolean[][];
  spinners: SpinnerState[];
  toys: ToyState[] = [];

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

  // Missions & wizard mode
  missions: Mission[] = [];
  missionIndex = 0;
  missionProgress = 0;
  wizardActive = false;
  private wizardUntil = 0;
  private wizardScoreStart = 0;
  private nextMissionMsgAt = -1;
  /** Counters for the current game (stats & achievements). */
  gameStats: GameStats = emptyGameStats();
  /** Engine time when the current game started. */
  gameStartTime = 0;

  // Game state
  phase: Phase = 'attract';
  players: PlayerState[] = [];
  currentPlayer = 0;
  score = 0;
  ballNumber = 0;
  extraBalls = 0;
  bonus = 0;
  bonusMultiplier = 1;
  lanes: boolean[];
  targetsDown: boolean[];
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
  spinnerRevs = 0;
  toyHits = 0;
  toysDefeated = 0;
  captiveHits = 0;
  lockLit = false;
  locks = 0;
  private standupResetAt: number[] = [];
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
    // the attract-mode demo game is silent and never reports a game over
    this.hooks = {
      sound: (n, v) => {
        if (this.demo) return;
        hooks.sound(n, v);
        this.soundTap?.(n, v);
      },
      gameOver: (scores) => {
        if (!this.demo) hooks.gameOver?.(scores);
      },
    };
    this.rng = mulberry32(seed);
    this.preset = DIFFICULTY_PRESETS[settings.difficulty];
    this.lower = buildLower(layout.lower, this.preset.flipperLengthScale);
    this.lanes = layout.topLanes.xs.map(() => false);
    this.targetsDown = layout.targetBank.targets.map(() => false);
    this.missions = buildMissions(layout, settings.multiball);
    this.standups = layout.standups ?? [];
    this.standupLit = this.standups.map((g) => g.targets.map(() => false));
    this.standupResetAt = this.standups.map(() => -1);
    this.spinners = (layout.spinners ?? []).map((def) => ({ def, angle: 0, w: 0, revs: 0 }));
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

    // Stand-up targets (stationary)
    this.standups.forEach((g, gi) => {
      g.targets.forEach((t, i) => {
        wallFix(new Polygon(standupCorners(t, g.angle).map((p) => Vec2(p.x, p.y))), { kind: 'standup', group: gi, index: i }, 0.3, 0.2);
      });
    });

    // Toys
    for (const def of this.layout.toys ?? []) this.toys.push(this.buildToy(def, walls));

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

  private buildToy(def: ToyDef, ground: Body): ToyState {
    const st: ToyState = { def, body: null, joint: null, hits: 0, armed: true, phase: 0 };
    if (def.kind === 'bash') {
      const body = this.world.createBody({ type: 'kinematic', position: Vec2(def.x, def.y) });
      body.createFixture({
        shape: new Box(0.95, 0.55),
        restitution: 0.45,
        friction: 0.2,
        filterCategoryBits: CAT_WALL,
        filterMaskBits: 0xffff,
        userData: { kind: 'toy', index: this.toys.length } satisfies UD,
      });
      st.body = body;
    } else if (def.kind === 'captive') {
      const body = this.world.createBody({ type: 'dynamic', position: Vec2(def.x, def.y), bullet: true, linearDamping: 0.3, allowSleep: false });
      body.createFixture({
        shape: new Circle(Vec2(0, 0), BALL_R),
        density: 1,
        friction: 0.1,
        restitution: 0.3,
        filterCategoryBits: CAT_WALL,
        filterMaskBits: 0xffff,
        userData: { kind: 'captive', index: this.toys.length } satisfies UD,
      });
      body.setFixedRotation(true);
      const joint = new PrismaticJoint(
        { enableLimit: true, lowerTranslation: 0, upperTranslation: def.travel },
        ground,
        body,
        Vec2(def.x, def.y),
        Vec2(0, -1),
      );
      this.world.createJoint(joint);
      st.body = body;
      st.joint = joint;
    }
    return st;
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
  /** Attract mode: a silent self-running demo game (driven by an auto-player). */
  demo = false;

  /**
   * Turn-based (online "turns" mode): when a ball is over (after the bonus and
   * any shoot-again), the engine enters 'waiting' and calls onTurnEnd instead
   * of serving the next ball; resumeTurn() serves it. The last ball still ends
   * in 'gameOver' (onTurnEnd is then called with done = true).
   */
  turnBased = false;
  onTurnEnd: ((t: TurnEnd) => void) | null = null;
  /** A puppet engine that is never stepped; its state is copied from another table (spectating). */
  puppet = false;
  /** Observes every sound the (non-demo) engine plays (used to forward sounds to spectators). */
  soundTap: ((name: SoundName, volume?: number) => void) | null = null;

  private turnInfo(done: boolean): TurnEnd {
    const p = this.players[this.currentPlayer];
    return { score: p?.score ?? this.score, ballsPlayed: p?.ballsPlayed ?? this.ballNumber, done };
  }

  /** Turn-based play: park the table between turns (no ball, no input). */
  waitForTurn(): void {
    if (this.phase === 'attract' || this.phase === 'gameOver') return;
    for (const b of [...this.balls]) this.removeBall(b);
    this.pendingLaunches = 0;
    this.multiballActive = false;
    this.flippers.forEach((f) => (f.pressed = false));
    this.plungerHeld = false;
    this.plungerCharge = 0;
    this.plungerState = 'idle';
    this.autoFireAt = -1;
    this.messages = [];
    this.phase = 'waiting';
  }

  /** Turn-based play: it is this player's turn again; serve their next ball. */
  resumeTurn(): void {
    if (this.phase !== 'waiting') return;
    this.phase = 'playing';
    this.paused = false;
    this.accumulator = 0;
    const last = this.ballNumber === this.settings.ballsPerGame;
    this.message(last ? 'nextBallLast' : 'nextBall', { ball: this.ballNumber }, 2.2);
    this.hooks.sound('start');
    this.newBall();
  }

  /** Spectator puppets: set the internals snapshot() derives from (not otherwise writable). */
  setPuppetState(s: { wizardUntil: number; plungerCharge: number }): void {
    this.wizardUntil = s.wizardUntil;
    this.plungerCharge = s.plungerCharge;
    this.plungerState = s.plungerCharge > 0 ? 'pull' : 'idle';
  }

  startDemo(): void {
    this.resetGame(1, true);
    this.messages = [];
  }

  startGame(playerCount = this.settings.players ?? 1): void {
    this.resetGame(playerCount, false);
  }

  private resetGame(playerCount: number, demo: boolean): void {
    this.demo = demo;
    for (const b of [...this.balls]) this.removeBall(b);
    const n = Math.max(1, Math.min(4, Math.round(playerCount)));
    this.players = Array.from({ length: n }, () => this.freshPlayer());
    this.currentPlayer = 0;
    this.score = 0;
    this.ballNumber = 1;
    this.extraBalls = 0;
    this.multiballProgress = 0;
    this.multiballActive = false;
    this.pendingLaunches = 0;
    this.bankCompletions = 0;
    this.rampShots = 0;
    this.spinnerRevs = 0;
    this.missions = buildMissions(this.layout, this.settings.multiball);
    this.missionIndex = 0;
    this.missionProgress = 0;
    this.wizardActive = false;
    this.nextMissionMsgAt = -1;
    this.gameStats = emptyGameStats();
    this.gameStartTime = this.time;
    this.toyHits = 0;
    this.toysDefeated = 0;
    this.captiveHits = 0;
    this.lockLit = false;
    this.locks = 0;
    this.standupLit = this.standups.map((g) => g.targets.map(() => false));
    this.toys.forEach((t) => (t.hits = 0));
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
    if (n > 1) this.message('firstBallMulti', { p: 1, ball: 1 }, 2.5);
    else this.message('firstBall', { ball: 1 }, 2.5);
    this.newBall();
  }

  private freshPlayer(): PlayerState {
    return {
      score: 0,
      ballsPlayed: 0,
      extraBalls: 0,
      extraBallAwarded: false,
      out: false,
      lanes: this.layout.topLanes.xs.map(() => false),
      targetsDown: this.layout.targetBank.targets.map(() => false),
      bankCompletions: 0,
      multiballProgress: 0,
      locks: 0,
      lockLit: false,
      standupLit: this.standups.map((g) => g.targets.map(() => false)),
      toyHits: this.toys.map(() => 0),
      toyHitsTotal: 0,
      toysDefeated: 0,
      captiveHits: 0,
      rampShots: 0,
      spinnerRevs: 0,
      missionIndex: 0,
      missionProgress: 0,
    };
  }

  get playerCount(): number {
    return Math.max(1, this.players.length);
  }

  /** Scores of all players (the current player's live score included). */
  get scores(): number[] {
    if (this.players.length === 0) return [this.score];
    return this.players.map((p, i) => (i === this.currentPlayer ? this.score : p.score));
  }

  /** Copy the live table state into the current player's record. */
  private saveProgress(): void {
    const p = this.players[this.currentPlayer];
    if (!p) return;
    // a completed bank / group that is waiting for its reset counts as reset
    const bankPending = this.bankResetAt > 0;
    p.score = this.score;
    p.extraBalls = this.extraBalls;
    p.extraBallAwarded = this.extraBallAwarded;
    p.lanes = [...this.lanes];
    p.targetsDown = bankPending ? this.targetsDown.map(() => false) : [...this.targetsDown];
    p.bankCompletions = this.bankCompletions;
    p.multiballProgress = this.multiballProgress;
    p.locks = this.locks;
    p.lockLit = this.lockLit;
    p.standupLit = this.standupLit.map((g, gi) => (this.standupResetAt[gi] > 0 ? g.map(() => false) : [...g]));
    p.toyHits = this.toys.map((t) => t.hits);
    p.toyHitsTotal = this.toyHits;
    p.toysDefeated = this.toysDefeated;
    p.captiveHits = this.captiveHits;
    p.rampShots = this.rampShots;
    p.spinnerRevs = this.spinnerRevs;
    p.missionIndex = this.missionIndex;
    p.missionProgress = this.missionProgress;
  }

  /** Restore a player's table state (lit lanes, dropped targets, locks…). */
  private loadProgress(i: number): void {
    const p = this.players[i];
    this.currentPlayer = i;
    this.score = p.score;
    this.ballNumber = p.ballsPlayed + 1;
    this.extraBalls = p.extraBalls;
    this.extraBallAwarded = p.extraBallAwarded;
    this.lanes = [...p.lanes];
    this.resetTargets();
    this.targetsDown = [...p.targetsDown];
    this.bankCompletions = p.bankCompletions;
    this.multiballProgress = p.multiballProgress;
    this.locks = p.locks;
    this.lockLit = p.lockLit;
    this.standupLit = p.standupLit.map((g) => [...g]);
    this.standupResetAt = this.standups.map(() => -1);
    this.toys.forEach((t, k) => (t.hits = p.toyHits[k] ?? 0));
    this.toyHits = p.toyHitsTotal;
    this.toysDefeated = p.toysDefeated;
    this.captiveHits = p.captiveHits;
    this.rampShots = p.rampShots;
    this.spinnerRevs = p.spinnerRevs;
    this.missionIndex = p.missionIndex;
    this.missionProgress = p.missionProgress;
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
      this.gameStats.ballSaves++;
      this.pendingLaunches++;
      this.hooks.sound('ballSave');
      this.message('ballSaved', {}, 1.8);
      return;
    }
    const remaining = this.ballsInPlay;
    if (remaining > 0) {
      if (this.multiballActive && remaining <= 1) {
        this.multiballActive = false;
        if (this.wizardActive) this.endWizard();
        else this.message('multiballOver', {}, 1.6);
      }
      this.hooks.sound('drain', 0.5);
      return;
    }
    // Ball over
    this.gameStats.balls++;
    if (this.wizardActive) this.endWizard();
    this.multiballActive = false;
    this.hooks.sound('drain');
    this.phase = 'bonus';
    const total = this.tilted || !this.settings.endOfBallBonus ? 0 : this.bonus * this.bonusMultiplier;
    this.bonusPhaseEnd = this.time + (total > 0 ? 2.6 : 1.4);
    this.bonusAwarded = false;
    if (this.tilted) this.message('tiltLost', {}, 2.4);
    else if (total > 0) this.message('bonus', { bonus: this.bonus, mult: this.bonusMultiplier, total }, 2.6);
    else this.message('ballOver', {}, 1.4);
    if (this.tilted && this.settings.tiltPenalty === 'endGame') this.endGameAfterBall = true;
  }

  private finishBonus(): void {
    if (!this.bonusAwarded) {
      this.bonusAwarded = true;
      if (!this.tilted && this.settings.endOfBallBonus) this.addRaw(this.bonus * this.bonusMultiplier);
    }
    const multi = this.playerCount > 1;
    const me = this.players[this.currentPlayer];
    if (this.endGameAfterBall) {
      // tilt with the "end game" penalty: this player's game is over
      this.endGameAfterBall = false;
      if (me) me.out = true;
    } else if (this.extraBalls > 0) {
      this.extraBalls--;
      this.phase = 'playing';
      this.message(multi ? 'shootAgainMulti' : 'shootAgain', { p: this.currentPlayer + 1, ball: this.ballNumber }, 2.2);
      this.newBall();
      return;
    }
    if (me) me.ballsPlayed = Math.max(me.ballsPlayed, this.ballNumber);
    this.saveProgress();
    if (this.demo) {
      // the demo never ends: serve another ball
      this.phase = 'playing';
      this.newBall();
      return;
    }
    const next = this.nextPlayer();
    if (next < 0) return this.gameOver();
    if (this.turnBased) {
      const ended = this.turnInfo(false);
      this.loadProgress(next);
      this.waitForTurn();
      this.onTurnEnd?.(ended);
      return;
    }
    this.loadProgress(next);
    this.phase = 'playing';
    const last = this.ballNumber === this.settings.ballsPerGame;
    if (multi) this.message(last ? 'nextPlayerLast' : 'nextPlayer', { p: next + 1, ball: this.ballNumber }, 2.4);
    else this.message(last ? 'nextBallLast' : 'nextBall', { ball: this.ballNumber }, 2.2);
    if (multi) this.hooks.sound('start');
    this.newBall();
  }

  /** Next player (in turn order, wrapping) who still has balls left, or -1 when everyone is done. */
  private nextPlayer(): number {
    const n = this.players.length;
    for (let k = 1; k <= n; k++) {
      const i = (this.currentPlayer + k) % n;
      const p = this.players[i];
      if (!p.out && p.ballsPlayed < this.settings.ballsPerGame) return i;
    }
    return -1;
  }

  private gameOver(): void {
    this.phase = 'gameOver';
    for (const b of [...this.balls]) this.removeBall(b);
    this.pendingLaunches = 0;
    this.flippers.forEach((f) => (f.pressed = false));
    this.message('gameOver', {}, 9999);
    this.hooks.sound('gameOver');
    this.saveProgress();
    this.hooks.gameOver?.(this.scores);
    if (this.turnBased && !this.demo) this.onTurnEnd?.(this.turnInfo(true));
  }

  // ------------------------------------------------------------------ scoring
  private addRaw(points: number): void {
    this.score += Math.round(points);
    if (this.settings.extraBallScore > 0 && !this.extraBallAwarded && this.score >= this.settings.extraBallScore) {
      this.extraBallAwarded = true;
      this.extraBalls++;
      this.gameStats.extraBalls++;
      this.hooks.sound('extraBall');
      this.message('extraBall', {}, 2.2);
    }
  }

  /** Award points (scaled by difficulty and multiball) and show a popup. Returns awarded points. */
  award(base: number, at: Pt | null, color = '#ffffff', bonusAdd = 0): number {
    if (this.tilted || this.phase !== 'playing') return 0;
    const mult = this.preset.scoreMultiplier * (this.wizardActive ? 3 : this.multiballActive ? 2 : 1);
    const pts = Math.max(10, Math.round((base * mult) / 10) * 10);
    this.addRaw(pts);
    this.bonus += bonusAdd;
    if (at) {
      this.popups.push({ x: at.x, y: at.y, text: fmt(pts), color, born: this.time });
      if (this.popups.length > 30) this.popups.shift();
    }
    return pts;
  }

  private message(key: string, params: Record<string, string | number> = {}, seconds = 2): void {
    this.messages = this.messages.filter((m) => m.until > this.time && m.until < 9000);
    this.messages.push({ key, params, until: this.time + seconds });
  }

  private resetTargets(): void {
    this.targetsDown = this.targetsDown.map(() => false);
    this.targetBodies.forEach((b) => b.setActive(true));
    this.bankResetAt = -1;
  }

  get hasLock(): boolean {
    return !!this.layout.lock && this.settings.multiball;
  }

  get locksNeeded(): number {
    return Math.max(1, this.settings.multiballBalls - 1);
  }

  /** A qualifying shot: advances multiball, or lights the lock on tables with a ball lock. */
  private bumpMultiballProgress(): void {
    if (!this.settings.multiball || this.multiballActive) return;
    if (this.hasLock) {
      if (!this.lockLit) {
        this.lockLit = true;
        this.flashes['lockLit'] = this.time;
        this.hooks.sound('lockLit');
        this.message('lockLit', {}, 2);
      }
      return;
    }
    this.multiballProgress++;
    if (this.multiballProgress >= this.settings.multiballTrigger) {
      this.multiballProgress = 0;
      this.startMultiball(this.settings.multiballBalls - 1);
    }
  }

  private startMultiball(extraBalls: number): void {
    this.multiballActive = true;
    this.gameStats.multiballs++;
    this.missionEvent('multiball');
    this.pendingLaunches += extraBalls;
    this.ballSaveUntil = Math.max(this.ballSaveUntil, this.time + 6);
    this.hooks.sound('multiball');
    this.message('multiball', {}, 3);
    this.flashes['multiball'] = this.time;
  }

  /** Lock the ball in the lock saucer (virtual lock: a new ball is served). */
  private lockBall(ball: Ball, at: Pt): void {
    this.lockLit = false;
    this.locks++;
    this.gameStats.locks++;
    this.flashes['lock'] = this.time;
    this.award(BASE_POINTS.lock, v(at.x, at.y - 1.2), this.layout.theme.accent, 1000);
    this.pendingLaunches++;
    this.removeBall(ball);
    if (this.locks >= this.locksNeeded) {
      const n = this.locks;
      this.locks = 0;
      this.startMultiball(n);
    } else {
      this.hooks.sound('lock');
      this.message('ballLocked', { n: this.locks, left: this.locksNeeded - this.locks }, 2.2);
    }
  }

  private jackpot(at: Pt): void {
    if (this.multiballActive && !this.tilted) this.gameStats.jackpots++;
    if (!this.multiballActive) return;
    this.award(BASE_POINTS.jackpot, at, '#ffe35c');
    this.hooks.sound('jackpot');
    this.message('jackpot', {}, 1.8);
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
      this.gameStats.tiltWarnings++;
      this.tiltMeter = 0.8;
      if (this.tiltWarnings >= 3) {
        this.tilted = true;
        this.gameStats.tilts++;
        this.ballSaveUntil = 0;
        this.flippers.forEach((f) => (f.pressed = false));
        this.hooks.sound('tilt');
        this.message('tilt', {}, 3);
      } else {
        this.hooks.sound('tiltWarning');
        this.message('danger', { n: this.tiltWarnings }, 1.5);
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
    this.updateToys(dt);

    this.world.step(dt, 8, 3);

    this.processContacts();
    this.updateSpinners(dt);
    this.checkCaptives();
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
          this.gameStats.bumpers++;
          this.missionEvent('bumpers');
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
            this.gameStats.slings++;
          } else if (c.speed > 6) this.hooks.sound('rubber', Math.min(1, c.speed / 60));
          break;
        }
        case 'target': {
          const i = other.index ?? 0;
          if (this.targetsDown[i] || c.speed < 2.5) break;
          this.targetsDown[i] = true;
          this.gameStats.targets++;
          this.flashes[`target-${i}`] = this.time;
          this.award(BASE_POINTS.target, this.layout.targetBank.targets[i], this.layout.theme.accent, 1000);
          this.hooks.sound('target');
          if (this.targetsDown.every(Boolean)) {
            this.bankCompletions++;
            this.gameStats.banks++;
            this.missionEvent('bank');
            const t = this.layout.targetBank.targets[Math.floor(this.layout.targetBank.targets.length / 2)];
            this.award(this.settings.targetBankBonus * Math.min(this.bankCompletions, 4), v(t.x, t.y - 1.2), '#ffe35c', 5000);
            this.message('bank', { n: Math.min(this.bankCompletions, 4) }, 2);
            this.hooks.sound('bankComplete');
            this.flashes['bank'] = this.time;
            this.bankResetAt = this.time + 1.4;
            this.bumpMultiballProgress();
          }
          break;
        }
        case 'standup':
          this.onStandup(other.group ?? 0, other.index ?? 0, c.speed);
          break;
        case 'toy':
          this.onToyHit(other.index ?? 0, c.speed, v(p.x, p.y));
          break;
        case 'captive':
          if (c.speed > 4) this.hooks.sound('wall', Math.min(1, c.speed / 60));
          break;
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
        if (!ball.alive) continue;
        this.checkSpinners(ball, pos, vv);
        this.checkVortex(ball, pos, dt);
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
    this.gameStats.ramps++;
    this.missionEvent('ramps');
    this.lastRampTime = this.time;
    this.flashes[`ramp-${idx}`] = this.time;
    this.award(BASE_POINTS.ramp * (combo ? 2 : 1), v(at.x + 1.5, at.y - 2), this.layout.theme.neon, 2000);
    this.hooks.sound('ramp');
    if (combo) this.message('combo', {}, 1.4);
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
      this.gameStats.lanesComplete++;
      this.missionEvent('lanes');
      this.bonusMultiplier = Math.min(this.settings.maxBonusMultiplier, this.bonusMultiplier + 1);
      this.award(BASE_POINTS.allLanes, v(this.layout.topLanes.xs[Math.floor(this.layout.topLanes.xs.length / 2)], y + 4.5), '#ffe35c');
      this.message('lanes', { n: this.bonusMultiplier }, 1.6);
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

  // ------------------------------------------------------------------ stand-ups, spinners, toys
  private onStandup(gi: number, i: number, speed: number): void {
    const g = this.standups[gi];
    if (!g || speed < 2) return;
    const key = `standup-${gi}-${i}`;
    if (this.time - (this.flashes[key] ?? -1) < 0.15) return;
    this.flashes[key] = this.time;
    const t = g.targets[i];
    this.award(BASE_POINTS.standup, v(t.x, t.y - 0.9), this.layout.theme.accent, 300);
    this.hooks.sound('standup');
    if (this.standupLit[gi][i] || this.standupResetAt[gi] > 0) return;
    this.standupLit[gi][i] = true;
    if (this.standupLit[gi].every(Boolean)) {
      this.flashes[`standupGroup-${gi}`] = this.time;
      const mid = g.targets[Math.floor(g.targets.length / 2)];
      this.award(BASE_POINTS.standupGroup, v(mid.x, mid.y - 1.6), '#ffe35c', 3000);
      this.hooks.sound('standupGroup');
      this.message(g.label ? 'group' : 'groupNoLabel', { label: g.label ?? '', points: Math.round(BASE_POINTS.standupGroup * this.preset.scoreMultiplier) }, 1.8);
      this.standupResetAt[gi] = this.time + 1.0;
      this.gameStats.standupGroups++;
      this.missionEvent('standups');
      this.bumpMultiballProgress();
    }
  }

  private checkSpinners(ball: Ball, pos: Pt, vel: Pt): void {
    const prev = ball.trail.length > 1 ? ball.trail[ball.trail.length - 2] : null;
    if (!prev) return;
    for (const sp of this.spinners) {
      const d = sp.def;
      const dir = v(Math.cos(d.angle), Math.sin(d.angle));
      const n = v(-dir.y, dir.x);
      const s0 = dot(sub(prev, d), n);
      const s1 = dot(sub(pos, d), n);
      if (s0 === 0 || Math.sign(s0) === Math.sign(s1)) continue;
      if (Math.abs(dot(sub(pos, d), dir)) > d.width / 2 + 0.1) continue;
      const through = Math.abs(dot(vel, n));
      const w = Math.min(90, through * 1.5) * Math.sign(dot(vel, n) || 1);
      if (Math.abs(w) > Math.abs(sp.w)) sp.w = w;
      this.hooks.sound('spinner', 0.6);
    }
  }

  private updateSpinners(dt: number): void {
    this.spinners.forEach((sp, i) => {
      if (sp.w === 0) return;
      const before = Math.floor(sp.angle / Math.PI);
      sp.angle += sp.w * dt;
      sp.w *= Math.exp(-1.4 * dt);
      if (Math.abs(sp.w) < 1.2) {
        // settle to the nearest hanging position
        sp.w = 0;
        sp.angle = Math.round(sp.angle / Math.PI) * Math.PI;
      }
      const after = Math.floor(sp.angle / Math.PI);
      if (after !== before) {
        sp.revs++;
        this.spinnerRevs++;
        this.gameStats.spins++;
        this.missionEvent('spinners');
        this.flashes[`spinner-${i}`] = this.time;
        const pts = this.award(BASE_POINTS.spinner, null, '#fff', 20);
        if (pts > 0 && sp.revs % 5 === 0) this.popups.push({ x: sp.def.x, y: sp.def.y - 1, text: `${tr('field.spin')} ${sp.revs}`, color: this.layout.theme.accent, born: this.time });
        this.hooks.sound('spinner', 0.5);
      }
    });
  }

  /** Position of a bash toy at the current time. */
  toyPosition(t: ToyState): Pt {
    const d = t.def as BashToyDef;
    const k = Math.sin(((this.time - t.phase) / d.period) * Math.PI * 2) * d.range;
    return v(d.x + Math.cos(d.axis) * k, d.y + Math.sin(d.axis) * k);
  }

  private updateToys(dt: number): void {
    for (const t of this.toys) {
      if (t.def.kind !== 'bash' || !t.body) continue;
      // next position one step ahead → velocity for the kinematic body
      this.time += dt;
      const target = this.toyPosition(t);
      this.time -= dt;
      const p = t.body.getPosition();
      t.body.setLinearVelocity(Vec2((target.x - p.x) / dt, (target.y - p.y) / dt));
    }
  }

  private onToyHit(i: number, speed: number, at: Pt): void {
    const t = this.toys[i];
    if (!t || t.def.kind !== 'bash' || speed < 3) return;
    const key = `toy-${i}`;
    if (this.time - (this.flashes[key] ?? -1) < 0.25) return;
    this.flashes[key] = this.time;
    if (this.tilted || this.phase !== 'playing') return;
    t.hits++;
    this.toyHits++;
    this.gameStats.toyHits++;
    const d = t.def;
    this.award(BASE_POINTS.toyHit, v(at.x, at.y - 1), this.layout.theme.glow, 500);
    if (t.hits >= d.hitsToDefeat) {
      t.hits = 0;
      this.toysDefeated++;
      this.gameStats.toysDefeated++;
      this.missionEvent('toy');
      this.flashes[`toyDefeat-${i}`] = this.time;
      this.award(BASE_POINTS.toyDefeat, v(d.x, d.y - 2), '#ffe35c', 5000);
      this.hooks.sound('toyDefeat');
      this.message('toyDefeated', { name: d.name }, 2.2);
      if (this.multiballActive) this.jackpot(v(d.x, d.y));
      else this.bumpMultiballProgress();
    } else {
      this.hooks.sound('toyHit');
      this.message('toyHit', { name: d.name, left: d.hitsToDefeat - t.hits }, 1.2);
    }
  }

  private checkCaptives(): void {
    this.toys.forEach((t, i) => {
      if (t.def.kind !== 'captive' || !t.joint) return;
      const d = t.def as CaptiveToyDef;
      const tr = t.joint.getJointTranslation();
      if (t.armed && tr > d.travel - 0.45) {
        t.armed = false;
        t.hits++;
        this.captiveHits++;
        this.gameStats.captive++;
        this.missionEvent('captive');
        this.flashes[`captive-${i}`] = this.time;
        this.award(BASE_POINTS.captive, v(d.x - 1.2, d.y - d.travel), this.layout.theme.accent, 2000);
        this.hooks.sound('captive');
        this.message('captive', {}, 1.4);
        if (this.multiballActive) this.jackpot(v(d.x, d.y - d.travel));
        else if (t.hits % 2 === 0) this.bumpMultiballProgress();
      } else if (!t.armed && tr < 1.0) t.armed = true;
    });
  }

  private checkVortex(ball: Ball, pos: Pt, dt: number): void {
    this.toys.forEach((t, i) => {
      if (t.def.kind !== 'vortex') return;
      const d = t.def as VortexToyDef;
      const rel = sub(pos, d);
      const dist = len(rel);
      const inside = dist < d.r;
      if (this.inZone(ball, `vortex-${i}`, inside)) {
        this.flashes[`vortex-${i}`] = this.time;
        this.award(BASE_POINTS.vortex, v(d.x, d.y - d.r - 0.4), this.layout.theme.accent, 100);
        this.hooks.sound('vortex', 0.6);
      }
      if (!inside || dist < 0.05 || this.tilted) return;
      // counter-clockwise (on screen) tangential push, strongest near the rim
      const tan = v(rel.y / dist, -rel.x / dist);
      const k = d.strength * dt * (0.4 + 0.6 * (dist / d.r));
      const vel = ball.body.getLinearVelocity();
      ball.body.setLinearVelocity(Vec2(vel.x + tan.x * k, vel.y + tan.y * k));
    });
  }

  private checkSaucers(ball: Ball, pos: Pt, speed: number): void {
    if (this.time < ball.ejectCooldownUntil) return;
    this.layout.saucers.forEach((s, i) => {
      if (ball.held || !ball.alive) return;
      if (len(sub(pos, s)) < 0.55 && speed < 75) {
        if (this.balls.some((b) => b.held && b.held.saucer === i)) return;
        if (this.layout.lock?.saucer === i && this.lockLit && this.hasLock && !this.multiballActive && !this.tilted) {
          this.hooks.sound('saucer');
          this.lockBall(ball, s);
          return;
        }
        ball.held = { saucer: i, until: this.time + 1.1 };
        ball.body.setGravityScale(0);
        ball.body.setLinearVelocity(Vec2(0, 0));
        this.setLayer(ball, 'none');
        this.flashes[`saucer-${i}`] = this.time;
        this.award(BASE_POINTS.saucer, v(s.x, s.y - 1.2), this.layout.theme.glow, 1000);
        this.gameStats.saucers++;
        this.missionEvent('saucers');
        this.hooks.sound('saucer');
        if (this.multiballActive) this.jackpot(s);
        else {
          this.bumpMultiballProgress();
          if (this.multiballActive) ball.held.until = this.time + 2.0;
        }
      }
    });
  }

  // ------------------------------------------------------------------ missions & wizard mode
  get currentMission(): Mission | undefined {
    return this.missions[this.missionIndex];
  }

  /** A switch event that may advance the current mission. */
  private missionEvent(kind: MissionKind, amount = 1): void {
    if (this.wizardActive || this.tilted || this.phase !== 'playing') return;
    const m = this.currentMission;
    if (!m || m.kind !== kind) return;
    this.missionProgress += amount;
    if (this.missionProgress >= m.target) this.completeMission();
  }

  private completeMission(): void {
    const m = this.currentMission;
    if (!m) return;
    const pts = this.award(25000 * (this.missionIndex + 1), null, '#ffe35c');
    this.gameStats.missions++;
    this.flashes['mission'] = this.time;
    this.hooks.sound('mission');
    this.message('missionComplete', { kind: m.kind, toy: m.toy ?? '', points: pts }, 2.4);
    this.missionIndex++;
    this.missionProgress = 0;
    if (this.missionIndex >= this.missions.length) this.startWizard();
    else this.nextMissionMsgAt = this.time + 2.4;
  }

  /** All missions done: a 3-ball multiball where everything scores ×3 for a while. */
  private startWizard(): void {
    this.wizardActive = true;
    this.wizardUntil = this.time + WIZARD_SECONDS;
    this.wizardScoreStart = this.score;
    this.gameStats.wizardModes++;
    this.multiballActive = true;
    this.pendingLaunches += 2;
    this.ballSaveUntil = Math.max(this.ballSaveUntil, this.time + 10);
    this.flashes['multiball'] = this.time;
    this.flashes['jackpot'] = this.time;
    this.hooks.sound('wizard');
    this.message('wizard', {}, 3.5);
  }

  private endWizard(): void {
    if (!this.wizardActive) return;
    this.wizardActive = false;
    this.message('wizardOver', { points: this.score - this.wizardScoreStart }, 3);
    // a new round of missions
    this.missionIndex = 0;
    this.missionProgress = 0;
    this.nextMissionMsgAt = this.time + 3;
  }

  private updateTimers(): void {
    if (this.wizardActive && this.time >= this.wizardUntil) this.endWizard();
    if (this.nextMissionMsgAt > 0 && this.time >= this.nextMissionMsgAt) {
      this.nextMissionMsgAt = -1;
      const m = this.currentMission;
      if (m && this.phase === 'playing' && !this.wizardActive) this.message('missionStart', { n: this.missionIndex + 1, kind: m.kind, toy: m.toy ?? '' }, 2.2);
    }
    // Drop targets reset after completion, but never into a ball.
    if (this.bankResetAt > 0 && this.time >= this.bankResetAt) {
      const blocked = this.balls.some((b) =>
        this.layout.targetBank.targets.some((t) => len(sub(v(b.body.getPosition().x, b.body.getPosition().y), t)) < 1.3),
      );
      if (blocked) this.bankResetAt = this.time + 0.3;
      else this.resetTargets();
    }
    this.standupResetAt.forEach((at, gi) => {
      if (at > 0 && this.time >= at) {
        this.standupResetAt[gi] = -1;
        this.standupLit[gi] = this.standupLit[gi].map(() => false);
      }
    });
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
    const scores = this.scores;
    const live = this.messages.filter((m) => m.until > this.time);
    const msg = live[live.length - 1];
    return {
      phase: this.phase,
      paused: this.paused,
      score: this.score,
      playerCount: this.playerCount,
      currentPlayer: this.currentPlayer,
      scores: scores.join(','),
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
      message: msg?.key ?? '',
      messageParams: msg ? JSON.stringify(msg.params) : '{}',
      plungerCharge: this.plungerState === 'pull' ? this.plungerCharge : 0,
      multiballProgress: this.multiballProgress,
      multiballTrigger: this.settings.multiballTrigger,
      ballInShooter: this.shooterOccupied(),
      demo: this.demo,
      missionIndex: this.missionIndex,
      missionsTotal: this.missions.length,
      missionKind: this.currentMission?.kind ?? '',
      missionToy: this.currentMission?.toy ?? '',
      missionProgress: this.missionProgress,
      missionTarget: this.currentMission?.target ?? 1,
      wizard: this.wizardActive,
      wizardTimeLeft: this.wizardActive ? Math.max(0, Math.ceil(this.wizardUntil - this.time)) : 0,
      lanesLit: this.lanes.map((l) => (l ? '1' : '0')).join(''),
      targetsDown: this.targetsDown.map((d) => (d ? '1' : '0')).join(''),
      bankCompletions: this.bankCompletions,
      rampShots: this.rampShots,
      kickbackLit: this.kickbackLit,
      standupsLit: this.standupLit.map((g) => g.map((l) => (l ? '1' : '0')).join('')).join('|'),
      spinnerRevs: this.spinnerRevs,
      toyHits: this.toyHits,
      toysDefeated: this.toysDefeated,
      captiveHits: this.captiveHits,
      hasLock: this.hasLock,
      lockLit: this.lockLit,
      locks: this.locks,
      locksNeeded: this.locksNeeded,
      spectating: this.puppet,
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
