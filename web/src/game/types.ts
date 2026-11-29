// Shared types for table layouts and the game model.
// Table units: 1 unit ≈ 1 inch. The y axis points DOWN the table (towards the drain),
// which is also the direction gravity pulls in.

export interface Pt {
  x: number;
  y: number;
}

export interface Theme {
  /** Playfield base colours (gradient top → bottom). */
  fieldTop: string;
  fieldBottom: string;
  /** Primary neon used for walls / guides. */
  neon: string;
  /** Secondary accent for inserts and lights. */
  accent: string;
  /** Third colour used for bumpers and highlights. */
  glow: string;
  /** Colour for rubber parts (slings, posts). */
  rubber: string;
  /** Pattern drawn on the playfield art. */
  pattern: 'stars' | 'grid' | 'runes' | 'waves' | 'hex' | 'gears' | 'nebula';
}

export interface BumperDef extends Pt {
  r: number;
}

export interface PostDef extends Pt {
  r: number;
}

export interface WallDef {
  points: Pt[];
  /** Closed loop. */
  loop?: boolean;
  /** Rubber walls are bouncier and drawn in rubber colour. */
  rubber?: boolean;
  /** Override the bounce of this wall. */
  restitution?: number;
  /** Visual thickness only. */
  thickness?: number;
}

export interface TargetBankDef {
  /** Centre positions of the drop targets (exactly three for the classic bank). */
  targets: Pt[];
  /** Angle of the target faces in radians (0 = faces down the table). */
  angle: number;
}

export interface TopLanesDef {
  /** Lane centre x positions. */
  xs: number[];
  /** Top y of the lane guides. */
  y: number;
  /** Length of the lane guides. */
  length: number;
}

export interface RampDef {
  /** Centre line of the ramp from entrance to exit. */
  path: Pt[];
  width: number;
  /** Optional label drawn on the ramp. */
  label?: string;
}

export interface SaucerDef extends Pt {
  /** Direction the ball is kicked out, radians (y-down coords). */
  ejectAngle: number;
  ejectSpeed: number;
}

export interface UpperFlipperDef extends Pt {
  side: 'left' | 'right';
  length: number;
}

/** A group of stand-up (stationary) targets. Lit when hit; completing the group scores a bonus. */
export interface StandupGroupDef {
  targets: Pt[];
  /** Angle of the target faces in radians (0 = faces down the table). */
  angle: number;
  label?: string;
}

/** A spinner: a flat plate hung across a lane that spins when the ball rolls through. */
export interface SpinnerDef extends Pt {
  /** Direction of the plate across the lane (0 = horizontal). */
  angle: number;
  width: number;
}

/** A moving target that patrols back and forth and has to be hit several times. */
export interface BashToyDef extends Pt {
  kind: 'bash';
  /** Axis of travel in radians (0 = left/right). */
  axis: number;
  range: number;
  /** Seconds for one full back-and-forth. */
  period: number;
  hitsToDefeat: number;
  name: string;
}

/** A ball held in a short channel by a slide joint; knock it to the top to score. */
export interface CaptiveToyDef extends Pt {
  kind: 'captive';
  /** How far up the channel the captive ball can travel. */
  travel: number;
}

/** A spinning magnetic disc that whips the ball sideways. */
export interface VortexToyDef extends Pt {
  kind: 'vortex';
  r: number;
  strength: number;
}

export type ToyDef = BashToyDef | CaptiveToyDef | VortexToyDef;

export interface LockDef {
  /** Index of the saucer that locks balls when the lock is lit. */
  saucer: number;
}

export interface LowerDef {
  /** Gap between the flipper tips at rest. */
  flipperGap: number;
  /** Width of each outlane. */
  outlaneWidth: number;
  /** Width of each inlane (return lane). */
  inlaneWidth: number;
  /** y of the flipper pivots. */
  flipperY: number;
  /** y where the side-wall deflectors above the outlanes start. */
  deflectorY: number;
}

export interface TableLayout {
  id: string;
  name: string;
  tagline: string;
  theme: Theme;
  lower: LowerDef;
  bumpers: BumperDef[];
  targetBank: TargetBankDef;
  topLanes: TopLanesDef;
  ramps: RampDef[];
  saucers: SaucerDef[];
  walls: WallDef[];
  posts: PostDef[];
  upperFlippers: UpperFlipperDef[];
  standups?: StandupGroupDef[];
  spinners?: SpinnerDef[];
  toys?: ToyDef[];
  /** "premium" tables are the big, feature-packed ones (badge in the menu). */
  tier?: 'standard' | 'premium' | 'custom';
  /** Ball lock for multiball: qualifying shots light the lock, the lock saucer locks balls. */
  lock?: LockDef;
}

export type Difficulty = 'superEasy' | 'easy' | 'normal' | 'hard' | 'superHard' | 'insane';

export type Action =
  | 'leftFlipper'
  | 'rightFlipper'
  | 'plunger'
  | 'nudgeLeft'
  | 'nudgeRight'
  | 'nudgeUp'
  | 'start'
  | 'pause'
  | 'mute'
  | 'music'
  | 'view';

export type TiltPenalty = 'off' | 'loseBall' | 'endGame';

export interface Settings {
  tableId: string;
  difficulty: Difficulty;
  ballsPerGame: number;
  /** Number of players taking alternating turns (1–4). */
  players: number;
  multiball: boolean;
  multiballBalls: number;
  /** Number of qualifying shots (bank completions, ramps, saucers) that start multiball. */
  multiballTrigger: number;
  endOfBallBonus: boolean;
  targetBankBonus: number;
  maxBonusMultiplier: number;
  extraBallScore: number; // 0 = off
  tiltPenalty: TiltPenalty;
  /** 0 = use the difficulty default, otherwise seconds. -1 = disabled. */
  ballSaveOverride: number;
  plungerPower: number; // 0.6 .. 1.4
  keys: Record<Action, string[]>;
  muted: boolean;
  volume: number; // 0..1
  /** Table view: classic top-down 2D or 3D with a fixed camera. */
  view: '2d' | '3d';
  /** Look of the 3D view. */
  style3d: 'realistic' | 'arcade';
  /** 3D rendering quality; 'auto' starts high and steps down if the frame rate is low. */
  quality3d: 'auto' | 'low' | 'medium' | 'high';
  showFps: boolean;
  // accessibility
  /** No screen/camera shake, strobes or particle bursts. */
  reduceMotion: boolean;
  /** Bolder outlines and a highlight ring around the ball. */
  highContrast: boolean;
  largeText: boolean;
  /** Announce balls, turns and big events to screen readers. */
  announce: boolean;
  /** Let the table play itself on the menu after a short idle. */
  attractMode: boolean;
  /** User-interface language. */
  language: 'en' | 'sv';
  /** Vibrate phones / rumble gamepads on hits. */
  vibration: boolean;
  musicEnabled: boolean;
  musicVolume: number; // 0..1
  showTouchHints: boolean;
}

export interface DifficultyPreset {
  label: string;
  gravity: number;
  flipperLengthScale: number;
  flipperUpSpeed: number;
  bumperKick: number;
  slingKick: number;
  ballSave: number;
  centerPost: boolean;
  kickback: boolean;
  scoreMultiplier: number;
  tiltSensitivity: number;
}
