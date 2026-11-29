import { CX, PF_LEFT, add, mirror, norm, scale, sub, v } from './geometry';
import type { LowerDef, Pt, TableLayout, WallDef } from './types';
import { getCustomTable } from './customTables';

// ---------------------------------------------------------------------------
// Lower playfield generator: flippers, return lanes (inlanes), outlanes and
// slingshots are generated symmetrically from a few parameters so every table
// gets a correct, well-tested drain area.
// ---------------------------------------------------------------------------

export const FLIPPER_BASE_LENGTH = 3.2;
export const FLIPPER_REST = 0.5236; // 30° below horizontal
export const FLIPPER_UP = -0.4887; // 28° above horizontal
export const FLIPPER_BASE_R = 0.5;
export const FLIPPER_TIP_R = 0.26;

export interface FlipperGeom {
  id: string;
  side: 'left' | 'right';
  pivot: Pt;
  length: number;
  baseR: number;
  tipR: number;
  /** Angles are for the body: left flipper points along +x rotated by angle, right along -x. */
  restAngle: number;
  upAngle: number;
  upper: boolean;
}

export interface SlingGeom {
  side: 'left' | 'right';
  tri: [Pt, Pt, Pt];
  kickA: Pt;
  kickB: Pt;
  normal: Pt;
}

export interface ZoneGeom {
  id: string;
  kind: 'inlane' | 'outlane' | 'kickback';
  side: 'left' | 'right';
  at: Pt;
  r: number;
}

export interface LowerGeom {
  flippers: FlipperGeom[];
  guides: WallDef[];
  slings: SlingGeom[];
  posts: { x: number; y: number; r: number }[];
  zones: ZoneGeom[];
  centerPost: Pt;
  apron: Pt[][];
}

export function buildLower(lower: LowerDef, lengthScale: number): LowerGeom {
  const L0 = FLIPPER_BASE_LENGTH;
  const dx = L0 * Math.cos(FLIPPER_REST) + FLIPPER_TIP_R + lower.flipperGap / 2;
  const pivotL = v(CX - dx, lower.flipperY);
  const gx = PF_LEFT + lower.outlaneWidth;
  const guideTop = lower.flipperY - 9.5;
  const g1 = v(gx, lower.flipperY - 4.4);
  const g2 = v(pivotL.x - 0.45, pivotL.y - 0.62);
  const gd = norm(sub(g2, g1));
  const gn = v(gd.y, -gd.x);
  const p0 = add(g1, scale(gn, 1.45));
  const sx = gx + lower.inlaneWidth;
  const B = add(p0, scale(gd, (sx - p0.x) / gd.x));
  const C = add(p0, scale(gd, (pivotL.x - 0.75 - p0.x) / gd.x));
  const A = v(sx, B.y - 4.1);
  const e = norm(sub(C, A));
  const slingL: SlingGeom = { side: 'left', tri: [A, B, C], kickA: A, kickB: C, normal: v(e.y, -e.x) };
  const slingR: SlingGeom = {
    side: 'right',
    tri: [mirror(A), mirror(C), mirror(B)],
    kickA: mirror(A),
    kickB: mirror(C),
    normal: v(-slingL.normal.x, slingL.normal.y),
  };
  const guideL: Pt[] = [v(gx, guideTop), g1, g2];
  // Deflector on the outer wall so a ball rolling down the side wall is pushed back
  // into play instead of falling straight into the outlane.
  const defl: Pt[] = [v(PF_LEFT, lower.deflectorY), v(gx + 0.5, lower.deflectorY + 3.4)];
  const length = L0 * lengthScale;
  const flippers: FlipperGeom[] = [
    {
      id: 'left',
      side: 'left',
      pivot: pivotL,
      length,
      baseR: FLIPPER_BASE_R,
      tipR: FLIPPER_TIP_R,
      restAngle: FLIPPER_REST,
      upAngle: FLIPPER_UP,
      upper: false,
    },
    {
      id: 'right',
      side: 'right',
      pivot: mirror(pivotL),
      length,
      baseR: FLIPPER_BASE_R,
      tipR: FLIPPER_TIP_R,
      restAngle: -FLIPPER_REST,
      upAngle: -FLIPPER_UP,
      upper: false,
    },
  ];
  const outX = PF_LEFT + lower.outlaneWidth / 2;
  const inX = gx + lower.inlaneWidth / 2;
  const zones: ZoneGeom[] = [];
  for (const side of ['left', 'right'] as const) {
    const m = (p: Pt) => (side === 'left' ? p : mirror(p));
    zones.push({ id: `outlane-${side}`, kind: 'outlane', side, at: m(v(outX, lower.flipperY - 5.5)), r: 0.6 });
    zones.push({ id: `inlane-${side}`, kind: 'inlane', side, at: m(v(inX, lower.flipperY - 6.3)), r: 0.6 });
    zones.push({ id: `kickback-${side}`, kind: 'kickback', side, at: m(v(outX, lower.flipperY - 2.2)), r: 0.75 });
  }
  const apronL: Pt[] = [v(PF_LEFT, 39.3), v(pivotL.x - 0.2, pivotL.y + 1.2), v(CX - 1.7, 40.1), v(CX - 1.7, 42), v(PF_LEFT, 42)];
  return {
    flippers,
    guides: [{ points: guideL }, { points: guideL.map(mirror) }, { points: defl, restitution: 0.15 }, { points: defl.map(mirror), restitution: 0.15 }],
    slings: [slingL, slingR],
    posts: [
      { x: gx, y: guideTop, r: 0.28 },
      { ...mirror(v(gx, guideTop)), r: 0.28 },
    ],
    zones,
    centerPost: v(CX, lower.flipperY + 2.55),
    apron: [apronL, apronL.map(mirror)],
  };
}

// ---------------------------------------------------------------------------
// Ramps shared between layouts
// ---------------------------------------------------------------------------
export const LEFT_RAMP: Pt[] = [
  v(4.7, 19.2),
  v(4.6, 13.5),
  v(4.3, 9.4),
  v(3.4, 7.0),
  v(2.0, 6.8),
  v(1.35, 8.6),
  v(1.3, 19.5),
  v(2.3, 23.0),
  v(2.6, 25.6),
];

/** A short ramp straight up the middle that drops the ball out at the top, into the upper playfield. */
export const CENTER_RAMP: Pt[] = [v(9.6, 21.1), v(9.65, 17.5), v(9.85, 13.5), v(9.75, 10.0), v(9.6, 7.5)];

export const LEFT_ORBIT: Pt[] = [v(2.5, 9.6), v(2.5, 16), v(3.2, 18.2)];

export const RIGHT_RAMP: Pt[] = LEFT_RAMP.map((p) => mirror(p)).map((p, i) => (i >= 6 ? v(p.x - 0.0, p.y) : p));

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------
export const TABLES: TableLayout[] = [
  {
    id: 'wizards-tower',
    name: "Wizard's Tower",
    tagline: 'A classic spell-slinger: one ramp, one saucer, triple bumper storm.',
    theme: {
      fieldTop: '#1a0b3d',
      fieldBottom: '#07041a',
      neon: '#a879ff',
      accent: '#ffcc33',
      glow: '#ff4fd8',
      rubber: '#ffe9a8',
      pattern: 'runes',
    },
    lower: { flipperGap: 1.3, outlaneWidth: 1.65, inlaneWidth: 1.4, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 8.0, y: 9.4, r: 0.95 },
      { x: 12.2, y: 9.4, r: 0.95 },
      { x: 10.1, y: 12.6, r: 0.95 },
    ],
    targetBank: { targets: [v(8.5, 18.6), v(10.1, 18.6), v(11.7, 18.6)], angle: 0 },
    topLanes: { xs: [7.8, 10.1, 12.4], y: 3.0, length: 2.2 },
    ramps: [{ path: LEFT_RAMP, width: 1.6, label: 'ARCANA' }],
    saucers: [{ x: 15.0, y: 14.6, ejectAngle: 2.2, ejectSpeed: 30 }],
    walls: [
      // right orbit guide
      { points: [v(16.9, 9.6), v(16.9, 16.0), v(16.2, 18.2)], thickness: 0.3 },
    ],
    posts: [{ x: 6.4, y: 22.5, r: 0.3 }],
    upperFlippers: [],
  },
  {
    id: 'crystal-cavern',
    name: 'Crystal Cavern',
    tagline: 'Four lanes, four bumpers and a right-hand crystal ramp.',
    theme: {
      fieldTop: '#03263a',
      fieldBottom: '#01070f',
      neon: '#3cf2ff',
      accent: '#7dff9a',
      glow: '#4f8bff',
      rubber: '#d8fbff',
      pattern: 'waves',
    },
    lower: { flipperGap: 1.4, outlaneWidth: 1.75, inlaneWidth: 1.42, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 6.2, y: 10.2, r: 0.9 },
      { x: 9.3, y: 8.8, r: 0.9 },
      { x: 12.4, y: 10.2, r: 0.9 },
      { x: 9.3, y: 13.1, r: 0.9 },
    ],
    targetBank: { targets: [v(1.05, 12.6), v(1.05, 14.2), v(1.05, 15.8)], angle: Math.PI / 2 },
    topLanes: { xs: [5.6, 8.0, 10.4, 12.8], y: 3.4, length: 2.1 },
    ramps: [{ path: RIGHT_RAMP, width: 1.6, label: 'CRYSTAL' }],
    saucers: [{ x: 4.0, y: 20.5, ejectAngle: 1.05, ejectSpeed: 28 }],
    walls: [{ points: [v(2.6, 9.0), v(2.6, 12.0)], thickness: 0.3 }],
    posts: [{ x: 9.3, y: 22.0, r: 0.3 }],
    upperFlippers: [],
  },
  {
    id: 'starfall-arcade',
    name: 'Starfall Arcade',
    tagline: 'Five bumper constellation, a comet ramp and an upper flipper.',
    theme: {
      fieldTop: '#3a0627',
      fieldBottom: '#12020c',
      neon: '#ff5ca8',
      accent: '#ffa23a',
      glow: '#ffe35c',
      rubber: '#ffd6ec',
      pattern: 'stars',
    },
    lower: { flipperGap: 1.5, outlaneWidth: 1.85, inlaneWidth: 1.42, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 8.2, y: 9.6, r: 0.85 },
      { x: 11.3, y: 9.0, r: 0.85 },
      { x: 14.3, y: 10.0, r: 0.85 },
      { x: 9.7, y: 12.6, r: 0.85 },
      { x: 12.8, y: 13.2, r: 0.85 },
    ],
    targetBank: {
      targets: [v(6.6, 20.4), v(7.9, 19.6), v(9.2, 18.8)],
      angle: -0.55,
    },
    topLanes: { xs: [8.6, 10.8, 13.0], y: 3.2, length: 2.2 },
    ramps: [{ path: LEFT_RAMP, width: 1.6, label: 'COMET' }],
    saucers: [],
    walls: [],
    posts: [],
    upperFlippers: [{ x: 16.75, y: 22.35, side: 'right', length: 2.4 }],
  },
  {
    id: 'thunder-forge',
    name: 'Thunder Forge',
    tagline: 'No ramps, twin saucers, orbit loops and wide-open outlanes.',
    theme: {
      fieldTop: '#2e0b02',
      fieldBottom: '#0d0300',
      neon: '#ff6a1f',
      accent: '#ffd23f',
      glow: '#ff2e2e',
      rubber: '#ffe0c2',
      pattern: 'grid',
    },
    lower: { flipperGap: 1.45, outlaneWidth: 2.0, inlaneWidth: 1.4, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 6.4, y: 13.2, r: 1.05 },
      { x: 9.6, y: 11.0, r: 1.05 },
      { x: 12.8, y: 13.2, r: 1.05 },
    ],
    targetBank: { targets: [v(17.95, 12.4), v(17.95, 14.0), v(17.95, 15.6)], angle: -Math.PI / 2 },
    topLanes: { xs: [7.3, 9.6, 11.9], y: 3.0, length: 2.2 },
    ramps: [],
    saucers: [
      { x: 4.3, y: 8.6, ejectAngle: 1.1, ejectSpeed: 30 },
      { x: 9.6, y: 18.6, ejectAngle: Math.PI / 2, ejectSpeed: 22 },
    ],
    walls: [
      { points: [v(2.7, 10.2), v(2.7, 17.5), v(3.6, 19.8)], thickness: 0.3 },
    ],
    posts: [
      { x: 6.0, y: 22.6, r: 0.32 },
      { x: 13.2, y: 22.6, r: 0.32 },
    ],
    upperFlippers: [],
  },
  {
    id: 'dragons-keep',
    name: "Dragon's Keep",
    tagline: 'Four flippers, a patrolling dragon, spinner orbit and ball-lock multiball.',
    theme: {
      fieldTop: '#06261a',
      fieldBottom: '#020a06',
      neon: '#3dff8f',
      accent: '#ffb12e',
      glow: '#ff3b30',
      rubber: '#e8ffd9',
      pattern: 'hex',
    },
    lower: { flipperGap: 1.35, outlaneWidth: 1.7, inlaneWidth: 1.4, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 7.0, y: 10.2, r: 0.9 },
      { x: 11.0, y: 10.2, r: 0.9 },
      { x: 9.0, y: 13.2, r: 0.9 },
    ],
    targetBank: { targets: [v(7.7, 20.6), v(9.0, 20.6), v(10.3, 20.6)], angle: 0 },
    topLanes: { xs: [6.6, 8.8, 11.0], y: 3.0, length: 2.2 },
    ramps: [{ path: RIGHT_RAMP, width: 1.6, label: 'DRAGON' }],
    saucers: [{ x: 4.6, y: 15.2, ejectAngle: 0.9, ejectSpeed: 26 }],
    lock: { saucer: 0 },
    walls: [{ points: LEFT_ORBIT, thickness: 0.3 }],
    posts: [],
    upperFlippers: [
      { x: 2.45, y: 22.35, side: 'left', length: 2.4 },
      { x: 13.6, y: 22.9, side: 'right', length: 2.2 },
    ],
    standups: [
      { targets: [v(12.7, 12.4), v(12.7, 13.8), v(12.7, 15.2)], angle: -Math.PI / 2, label: 'FIRE' },
      { targets: [v(6.6, 6.7), v(8.8, 7.35), v(11.0, 8.0)], angle: 0.29, label: 'GOLD' },
    ],
    spinners: [{ x: 1.37, y: 12.6, angle: 0, width: 1.95 }],
    toys: [{ kind: 'bash', x: 9.0, y: 17.0, axis: 0, range: 2.0, period: 4.5, hitsToDefeat: 5, name: 'DRAGON' }],
  },
  {
    id: 'clockwork-observatory',
    name: 'Clockwork Observatory',
    tagline: 'Captive ball, twin spinners, a vortex disc and nine stand-up targets.',
    theme: {
      fieldTop: '#2a1e08',
      fieldBottom: '#0b0703',
      neon: '#ffc96b',
      accent: '#4ff0e0',
      glow: '#ff8f3a',
      rubber: '#fff1d6',
      pattern: 'gears',
    },
    lower: { flipperGap: 1.4, outlaneWidth: 1.75, inlaneWidth: 1.42, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 8.0, y: 9.6, r: 0.9 },
      { x: 11.6, y: 9.6, r: 0.9 },
      { x: 9.8, y: 12.6, r: 0.9 },
    ],
    targetBank: { targets: [v(8.5, 19.4), v(9.8, 19.4), v(11.1, 19.4)], angle: 0 },
    topLanes: { xs: [7.6, 9.8, 12.0], y: 3.0, length: 2.2 },
    ramps: [],
    saucers: [],
    walls: [
      { points: LEFT_ORBIT, thickness: 0.3 },
      // right orbit wall doubles as the right side of the captive-ball channel
      { points: [v(16.9, 9.6), v(16.9, 18.4)], thickness: 0.3 },
      { points: [v(15.52, 17.6), v(15.52, 11.4), v(16.9, 10.6)], thickness: 0.3 },
    ],
    posts: [],
    upperFlippers: [{ x: 2.45, y: 22.35, side: 'left', length: 2.4 }],
    standups: [
      { targets: [v(4.4, 15.8), v(5.5, 16.4), v(6.6, 17.0)], angle: 0.5, label: 'SUN' },
      { targets: [v(11.6, 17.8), v(12.7, 17.2), v(13.8, 16.6)], angle: -0.5, label: 'MOON' },
      { targets: [v(7.6, 7.3), v(9.8, 6.65), v(12.0, 6.0)], angle: -0.29, label: 'STAR' },
    ],
    spinners: [
      { x: 1.37, y: 12.6, angle: 0, width: 1.95 },
      { x: 17.92, y: 13.0, angle: 0, width: 1.85 },
    ],
    toys: [
      { kind: 'captive', x: 16.21, y: 17.0, travel: 5.3 },
      { kind: 'vortex', x: 5.4, y: 12.0, r: 1.5, strength: 45 },
    ],
  },
  {
    id: 'arcane-carnival',
    name: 'Arcane Carnival',
    tagline: 'Two ramps with spinners, four flippers, six stand-ups and ball-lock multiball.',
    theme: {
      fieldTop: '#14063a',
      fieldBottom: '#05010f',
      neon: '#ff3df2',
      accent: '#3dd9ff',
      glow: '#ffe03d',
      rubber: '#f3e1ff',
      pattern: 'stars',
    },
    lower: { flipperGap: 1.4, outlaneWidth: 1.7, inlaneWidth: 1.4, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 7.6, y: 9.2, r: 0.85 },
      { x: 11.6, y: 9.2, r: 0.85 },
      { x: 9.6, y: 11.9, r: 0.85 },
    ],
    targetBank: { targets: [v(8.3, 20.4), v(9.6, 20.4), v(10.9, 20.4)], angle: 0 },
    topLanes: { xs: [7.4, 9.6, 11.8], y: 3.0, length: 2.2 },
    ramps: [
      { path: LEFT_RAMP, width: 1.6, label: 'MAGIC' },
      { path: RIGHT_RAMP, width: 1.6, label: 'CARNIVAL' },
    ],
    saucers: [{ x: 9.6, y: 15.6, ejectAngle: Math.PI / 2, ejectSpeed: 22 }],
    lock: { saucer: 0 },
    walls: [],
    posts: [],
    upperFlippers: [
      { x: 6.0, y: 23.6, side: 'left', length: 2.1 },
      { x: 13.2, y: 23.6, side: 'right', length: 2.1 },
    ],
    standups: [
      { targets: [v(6.4, 13.4), v(6.4, 14.8), v(6.4, 16.2)], angle: Math.PI / 2, label: 'HEX' },
      { targets: [v(12.8, 13.4), v(12.8, 14.8), v(12.8, 16.2)], angle: -Math.PI / 2, label: 'ORB' },
    ],
    spinners: [
      { x: 4.7, y: 19.7, angle: 0, width: 1.5 },
      { x: 14.5, y: 19.7, angle: 0, width: 1.5 },
    ],
  },
  // ------------------------------------------------------------------ premium tables
  {
    id: 'celestial-citadel',
    name: 'Celestial Citadel',
    tagline: 'Three ramps, six bumpers, four flippers, three spinners and ball-lock multiball.',
    tier: 'premium',
    theme: {
      fieldTop: '#0b1a3a',
      fieldBottom: '#02050f',
      neon: '#8ec5ff',
      accent: '#ffd86b',
      glow: '#ff7ad9',
      rubber: '#eef4ff',
      pattern: 'stars',
    },
    lower: { flipperGap: 1.35, outlaneWidth: 1.7, inlaneWidth: 1.4, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 7.2, y: 9.0, r: 0.72 },
      { x: 7.2, y: 11.8, r: 0.72 },
      { x: 7.2, y: 14.6, r: 0.72 },
      { x: 12.0, y: 9.0, r: 0.72 },
      { x: 12.0, y: 11.8, r: 0.72 },
      { x: 12.0, y: 14.6, r: 0.72 },
    ],
    // four drop targets guard the centre ramp
    targetBank: { targets: [v(7.65, 23.4), v(8.95, 23.4), v(10.25, 23.4), v(11.55, 23.4)], angle: 0 },
    topLanes: { xs: [5.8, 7.7, 9.6, 11.5, 13.4], y: 3.0, length: 2.2 },
    ramps: [
      { path: LEFT_RAMP, width: 1.6, label: 'NOVA' },
      { path: CENTER_RAMP, width: 1.5, label: 'ZENITH' },
      { path: RIGHT_RAMP, width: 1.6, label: 'ORBIT' },
    ],
    saucers: [
      { x: 7.2, y: 18.2, ejectAngle: 1.0, ejectSpeed: 24 },
      { x: 12.0, y: 18.2, ejectAngle: Math.PI - 1.0, ejectSpeed: 24 },
    ],
    lock: { saucer: 0 },
    walls: [],
    posts: [],
    upperFlippers: [
      { x: 4.6, y: 25.6, side: 'left', length: 1.9 },
      { x: 14.6, y: 25.6, side: 'right', length: 1.9 },
    ],
    standups: [
      { targets: [v(4.4, 7.4), v(5.5, 7.08), v(6.6, 6.76)], angle: -0.29, label: 'SUN' },
      { targets: [v(12.6, 6.76), v(13.7, 7.08), v(14.8, 7.4)], angle: 0.29, label: 'MOON' },
    ],
    spinners: [
      { x: 4.7, y: 19.7, angle: 0, width: 1.5 },
      { x: 9.6, y: 21.8, angle: 0, width: 1.4 },
      { x: 14.5, y: 19.7, angle: 0, width: 1.5 },
    ],
    toys: [{ kind: 'vortex', x: 9.6, y: 6.2, r: 0.9, strength: 40 }],
  },
  {
    id: 'leviathan-depths',
    name: 'Leviathan Depths',
    tagline: 'A kraken that fights back, a captive pearl, two ramps and a five-bumper reef.',
    tier: 'premium',
    theme: {
      fieldTop: '#012a2e',
      fieldBottom: '#000a0c',
      neon: '#2ff3d0',
      accent: '#ff8a5c',
      glow: '#38a3ff',
      rubber: '#d9fff7',
      pattern: 'waves',
    },
    lower: { flipperGap: 1.4, outlaneWidth: 1.7, inlaneWidth: 1.4, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 10.9, y: 7.7, r: 0.7 },
      { x: 12.6, y: 8.9, r: 0.7 },
      { x: 12.0, y: 10.9, r: 0.7 },
      { x: 9.8, y: 10.9, r: 0.7 },
      { x: 9.2, y: 8.9, r: 0.7 },
    ],
    targetBank: { targets: [v(7.65, 20.8), v(8.95, 20.8), v(10.25, 20.8), v(11.55, 20.8)], angle: 0 },
    topLanes: { xs: [7.0, 9.2, 11.4, 13.6], y: 3.0, length: 2.2 },
    ramps: [
      { path: LEFT_RAMP, width: 1.6, label: 'ABYSS' },
      { path: RIGHT_RAMP, width: 1.6, label: 'TIDE' },
    ],
    saucers: [{ x: 9.4, y: 14.4, ejectAngle: Math.PI / 2 + 0.25, ejectSpeed: 22 }],
    lock: { saucer: 0 },
    walls: [
      // captive pearl channel (left wall, slanted roof) and its right wall
      { points: [v(6.9, 17.6), v(6.9, 12.4), v(8.28, 11.6)], thickness: 0.3 },
      { points: [v(8.28, 11.6), v(8.28, 18.4)], thickness: 0.3 },
    ],
    posts: [],
    upperFlippers: [
      { x: 6.0, y: 23.6, side: 'left', length: 2.1 },
      { x: 13.2, y: 23.6, side: 'right', length: 2.1 },
    ],
    standups: [
      { targets: [v(16.0, 9.6), v(16.0, 11.0), v(16.0, 12.4)], angle: -Math.PI / 2, label: 'PEARL' },
      { targets: [v(6.2, 7.1), v(7.3, 7.42), v(8.4, 7.74)], angle: 0.29, label: 'CORAL' },
    ],
    spinners: [
      { x: 4.7, y: 19.7, angle: 0, width: 1.5 },
      { x: 14.5, y: 19.7, angle: 0, width: 1.5 },
    ],
    toys: [
      { kind: 'captive', x: 7.59, y: 17.0, travel: 4.3 },
      { kind: 'bash', x: 11.8, y: 17.2, axis: 0, range: 1.3, period: 3.6, hitsToDefeat: 6, name: 'KRAKEN' },
    ],
  },
  {
    id: 'grand-arcanum',
    name: 'Grand Arcanum',
    tagline: 'The ultimate machine: golem, captive orb, vortex, ramps, orbit and five drop targets.',
    tier: 'premium',
    theme: {
      fieldTop: '#220a3d',
      fieldBottom: '#07020f',
      neon: '#c48bff',
      accent: '#ffd24a',
      glow: '#41e6ff',
      rubber: '#fff3d1',
      pattern: 'nebula',
    },
    lower: { flipperGap: 1.35, outlaneWidth: 1.7, inlaneWidth: 1.4, flipperY: 36, deflectorY: 18.5 },
    bumpers: [
      { x: 7.1, y: 9.4, r: 0.8 },
      { x: 7.1, y: 12.6, r: 0.8 },
      { x: 11.5, y: 9.2, r: 0.8 },
      { x: 13.6, y: 9.8, r: 0.8 },
      { x: 12.5, y: 12.2, r: 0.8 },
    ],
    targetBank: { targets: [v(7.1, 22.8), v(8.35, 22.8), v(9.6, 22.8), v(10.85, 22.8), v(12.1, 22.8)], angle: 0 },
    topLanes: { xs: [6.4, 8.5, 10.7, 12.8], y: 3.0, length: 2.2 },
    ramps: [
      { path: LEFT_RAMP, width: 1.6, label: 'SPELL' },
      { path: [v(9.6, 21.0), ...CENTER_RAMP.slice(1)], width: 1.5, label: 'ARCANUM' },
    ],
    saucers: [
      { x: 6.8, y: 19.6, ejectAngle: 0.9, ejectSpeed: 24 },
      { x: 12.4, y: 19.6, ejectAngle: Math.PI - 0.9, ejectSpeed: 24 },
    ],
    lock: { saucer: 1 },
    walls: [
      // right orbit wall doubles as the captive-orb channel wall
      { points: [v(16.9, 9.6), v(16.9, 18.4)], thickness: 0.3 },
      { points: [v(15.52, 17.6), v(15.52, 11.4), v(16.9, 10.6)], thickness: 0.3 },
    ],
    posts: [],
    upperFlippers: [
      { x: 4.3, y: 25.2, side: 'left', length: 1.9 },
      { x: 14.9, y: 25.2, side: 'right', length: 1.9 },
    ],
    standups: [
      { targets: [v(6.6, 15.8), v(7.7, 15.48), v(8.8, 15.16)], angle: -0.29, label: 'RUNE' },
      { targets: [v(11.4, 7.0), v(12.5, 7.32), v(13.6, 7.64)], angle: 0.29, label: 'STAR' },
    ],
    spinners: [
      { x: 4.7, y: 19.7, angle: 0, width: 1.5 },
      { x: 9.6, y: 21.7, angle: 0, width: 1.4 },
      { x: 17.92, y: 13.0, angle: 0, width: 1.85 },
    ],
    toys: [
      { kind: 'captive', x: 16.21, y: 17.0, travel: 5.3 },
      { kind: 'bash', x: 12.5, y: 16.4, axis: 0, range: 1.2, period: 4.0, hitsToDefeat: 6, name: 'GOLEM' },
      { kind: 'vortex', x: 9.6, y: 6.3, r: 1.0, strength: 42 },
    ],
  },
];

/** Vertical guide segments separating the top rollover lanes. */
export function laneGuides(layout: TableLayout): [Pt, Pt][] {
  const xs = [...layout.topLanes.xs].sort((a, b) => a - b);
  if (xs.length === 0) return [];
  const spacing = xs.length > 1 ? xs[1] - xs[0] : 2.3;
  const gxs = [xs[0] - spacing / 2, ...xs.slice(1).map((x, i) => (x + xs[i]) / 2), xs[xs.length - 1] + spacing / 2];
  const { y, length } = layout.topLanes;
  return gxs.map((gx) => [v(gx, y), v(gx, y + length)]);
}

/** A built-in table, or a custom table saved in this browser; falls back to the first built-in. */
export function getTable(id: string): TableLayout {
  return TABLES.find((t) => t.id === id) ?? getCustomTable(id) ?? TABLES[0];
}

/** Geometry for a stand-up target. */
export function standupCorners(c: Pt, angle: number): Pt[] {
  return targetCorners(c, angle, 0.45, 0.16);
}

/** Geometry for the drop targets of a bank. */
export function targetCorners(c: Pt, angle: number, hw = 0.62, hh = 0.2): Pt[] {
  const cs = Math.cos(angle);
  const sn = Math.sin(angle);
  return [v(-hw, -hh), v(hw, -hh), v(hw, hh), v(-hw, hh)].map((p) => v(c.x + p.x * cs - p.y * sn, c.y + p.x * sn + p.y * cs));
}
