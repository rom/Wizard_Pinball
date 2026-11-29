/**
 * Pure editing model for the table editor: element references, footprints
 * (as capsules) for hit testing and validation, and immutable edit operations.
 */
import { ARCH, BALL_R, CX, PF_LEFT, PF_RIGHT, SHOOTER, archPoints, len, offsetPolyline, smoothPath, sub } from '../game/geometry';
import { CENTER_RAMP, FLIPPER_REST, FLIPPER_UP, LEFT_RAMP, RIGHT_RAMP, buildLower, laneGuides } from '../game/tables';
import type { BashToyDef, Pt, RampDef, TableLayout, ToyDef } from '../game/types';

export type ElKind = 'bumper' | 'post' | 'saucer' | 'spinner' | 'standup' | 'toy' | 'upperFlipper' | 'bank' | 'lanes';

export interface ElRef {
  kind: ElKind;
  index: number;
}

/** A segment a–b with radius r (a circle when a = b). */
export interface Capsule {
  a: Pt;
  b: Pt;
  r: number;
}

export const sameRef = (a: ElRef | null | undefined, b: ElRef | null | undefined) => !!a && !!b && a.kind === b.kind && a.index === b.index;

/** Editor caps (validation reports more than this as an error; the palette stops adding). */
export const CAPS = {
  bumpers: 8,
  posts: 10,
  saucers: 4,
  upperFlippers: 4,
  spinners: 4,
  toys: 3,
  standups: 4,
  ramps: 3,
  bankMin: 3,
  bankMax: 5,
  lanesMin: 2,
  lanesMax: 5,
};

/** Upper edge of the generated lower playfield (flippers, slings, lanes). */
export const lowerTop = (layout: TableLayout) => layout.lower.flipperY - 8.8;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const P = (x: number, y: number): Pt => ({ x: r3(x), y: r3(y) });
const cap = (a: Pt, b: Pt, r: number): Capsule => ({ a, b, r });
const circ = (p: Pt, r: number): Capsule => ({ a: p, b: p, r });
const dirOf = (angle: number): Pt => ({ x: Math.cos(angle), y: Math.sin(angle) });
const along = (c: Pt, angle: number, d: number): Pt => ({ x: c.x + Math.cos(angle) * d, y: c.y + Math.sin(angle) * d });

export const BANK_SPACING = 1.3;
export const STANDUP_SPACING = 1.1;
export const SAUCER_R = 0.6;
export const UPPER_FLIPPER_R = 0.36;

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

// ---------------------------------------------------------------- element lists

export function elementCount(layout: TableLayout, kind: ElKind): number {
  switch (kind) {
    case 'bumper':
      return layout.bumpers.length;
    case 'post':
      return layout.posts.length;
    case 'saucer':
      return layout.saucers.length;
    case 'spinner':
      return layout.spinners?.length ?? 0;
    case 'standup':
      return layout.standups?.length ?? 0;
    case 'toy':
      return layout.toys?.length ?? 0;
    case 'upperFlipper':
      return layout.upperFlippers.length;
    case 'bank':
      return layout.targetBank.targets.length ? 1 : 0;
    case 'lanes':
      return layout.topLanes.xs.length ? 1 : 0;
  }
}

export function allRefs(layout: TableLayout): ElRef[] {
  const kinds: ElKind[] = ['bumper', 'post', 'saucer', 'spinner', 'standup', 'toy', 'upperFlipper', 'bank', 'lanes'];
  const out: ElRef[] = [];
  for (const kind of kinds) for (let i = 0; i < elementCount(layout, kind); i++) out.push({ kind, index: i });
  return out;
}

export function refExists(layout: TableLayout, ref: ElRef | null): ref is ElRef {
  return !!ref && ref.index >= 0 && ref.index < elementCount(layout, ref.kind);
}

export function toyOf(layout: TableLayout, ref: ElRef): ToyDef | undefined {
  return ref.kind === 'toy' ? layout.toys?.[ref.index] : undefined;
}

/** Physically solid elements (balls bounce off them). Saucers, spinners and vortex discs are not. */
export function isSolid(layout: TableLayout, ref: ElRef): boolean {
  if (ref.kind === 'saucer' || ref.kind === 'spinner') return false;
  if (ref.kind === 'toy') return toyOf(layout, ref)?.kind !== 'vortex';
  return true;
}

/** Passive solids can hold a ball in a narrow gap; bumpers, flippers and moving toys kick it free. */
export function isPassive(_layout: TableLayout, ref: ElRef): boolean {
  return ref.kind === 'post' || ref.kind === 'standup' || ref.kind === 'bank' || ref.kind === 'lanes';
}

export function canMove(layout: TableLayout, ref: ElRef): boolean {
  return !(ref.kind === 'toy' && toyOf(layout, ref)?.kind === 'captive');
}

// ---------------------------------------------------------------- footprints

function flipperCapsule(p: Pt, side: 'left' | 'right', length: number, angle: number, r = UPPER_FLIPPER_R): Capsule {
  const sx = side === 'left' ? 1 : -1;
  return cap(p, { x: p.x + sx * length * Math.cos(angle), y: p.y + sx * length * Math.sin(angle) }, r);
}

/** Footprint at rest (used for hit testing, drawing the selection and gap checks). */
export function footprint(layout: TableLayout, ref: ElRef): Capsule[] {
  switch (ref.kind) {
    case 'bumper': {
      const b = layout.bumpers[ref.index];
      return [circ(b, b.r)];
    }
    case 'post': {
      const p = layout.posts[ref.index];
      return [circ(p, p.r)];
    }
    case 'saucer':
      return [circ(layout.saucers[ref.index], SAUCER_R)];
    case 'spinner': {
      const s = layout.spinners![ref.index];
      return [cap(along(s, s.angle, -s.width / 2), along(s, s.angle, s.width / 2), 0.08)];
    }
    case 'standup': {
      const g = layout.standups![ref.index];
      return g.targets.map((t) => cap(along(t, g.angle, -0.29), along(t, g.angle, 0.29), 0.16));
    }
    case 'bank': {
      const g = layout.targetBank;
      return g.targets.map((t) => cap(along(t, g.angle, -0.42), along(t, g.angle, 0.42), 0.2));
    }
    case 'lanes':
      return laneGuides(layout).map(([a, b]) => cap(a, b, 0.16));
    case 'upperFlipper': {
      const f = layout.upperFlippers[ref.index];
      const rest = f.side === 'left' ? FLIPPER_REST : -FLIPPER_REST;
      return [flipperCapsule(f, f.side, f.length, rest)];
    }
    case 'toy': {
      const t = layout.toys![ref.index];
      if (t.kind === 'vortex') return [circ(t, t.r)];
      if (t.kind === 'captive') return [circ(t, BALL_R)];
      return [cap({ x: t.x - 0.4, y: t.y }, { x: t.x + 0.4, y: t.y }, 0.55)];
    }
  }
}

/** Everything the element can ever occupy (moving parts included), for bounds and overlap checks. */
export function sweptFootprint(layout: TableLayout, ref: ElRef): Capsule[] {
  if (ref.kind === 'upperFlipper') {
    const f = layout.upperFlippers[ref.index];
    const s = f.side === 'left' ? 1 : -1;
    return [0, 0.5, 1].map((k) => flipperCapsule(f, f.side, f.length, s * (FLIPPER_REST + (FLIPPER_UP - FLIPPER_REST) * k)));
  }
  if (ref.kind === 'toy') {
    const t = layout.toys![ref.index];
    if (t.kind === 'bash') {
      const d = dirOf(t.axis);
      const lo = { x: t.x - d.x * t.range, y: t.y - d.y * t.range };
      const hi = { x: t.x + d.x * t.range, y: t.y + d.y * t.range };
      return [
        cap({ x: lo.x - 0.4, y: lo.y }, { x: lo.x + 0.4, y: lo.y }, 0.55),
        cap({ x: hi.x - 0.4, y: hi.y }, { x: hi.x + 0.4, y: hi.y }, 0.55),
        cap(lo, hi, 0.55),
      ];
    }
    if (t.kind === 'captive') return [cap(t, { x: t.x, y: t.y - t.travel }, BALL_R)];
  }
  return footprint(layout, ref);
}

export function elementCenter(layout: TableLayout, ref: ElRef): Pt {
  switch (ref.kind) {
    case 'bumper':
      return layout.bumpers[ref.index];
    case 'post':
      return layout.posts[ref.index];
    case 'saucer':
      return layout.saucers[ref.index];
    case 'spinner':
      return layout.spinners![ref.index];
    case 'toy':
      return layout.toys![ref.index];
    case 'upperFlipper':
      return layout.upperFlippers[ref.index];
    case 'standup':
      return centroid(layout.standups![ref.index].targets);
    case 'bank':
      return centroid(layout.targetBank.targets);
    case 'lanes': {
      const xs = layout.topLanes.xs;
      return { x: xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length), y: layout.topLanes.y + layout.topLanes.length / 2 };
    }
  }
}

export function centroid(pts: Pt[]): Pt {
  if (!pts.length) return { x: CX, y: 15 };
  return { x: r3(pts.reduce((a, p) => a + p.x, 0) / pts.length), y: r3(pts.reduce((a, p) => a + p.y, 0) / pts.length) };
}

// ---------------------------------------------------------------- distances

function segSeg(p1: Pt, q1: Pt, p2: Pt, q2: Pt): { d: number; c1: Pt; c2: Pt } {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = d1.x * d1.x + d1.y * d1.y;
  const e = d2.x * d2.x + d2.y * d2.y;
  const f = d2.x * r.x + d2.y * r.y;
  let s = 0;
  let t = 0;
  const EPS = 1e-9;
  if (a <= EPS && e <= EPS) {
    s = t = 0;
  } else if (a <= EPS) {
    t = Math.min(1, Math.max(0, f / e));
  } else {
    const c = d1.x * r.x + d1.y * r.y;
    if (e <= EPS) {
      s = Math.min(1, Math.max(0, -c / a));
    } else {
      const b = d1.x * d2.x + d1.y * d2.y;
      const den = a * e - b * b;
      s = den > EPS ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.min(1, Math.max(0, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
  }
  const c1 = { x: p1.x + d1.x * s, y: p1.y + d1.y * s };
  const c2 = { x: p2.x + d2.x * t, y: p2.y + d2.y * t };
  return { d: len(sub(c1, c2)), c1, c2 };
}

/** Surface gap between two capsules (negative = overlap), with the closest points' midpoint and direction. */
export function capsuleGap(A: Capsule, B: Capsule): { gap: number; at: Pt; n: Pt } {
  const { d, c1, c2 } = segSeg(A.a, A.b, B.a, B.b);
  const n = d > 1e-9 ? { x: (c2.x - c1.x) / d, y: (c2.y - c1.y) / d } : { x: 0, y: 1 };
  const gap = d - A.r - B.r;
  const p1 = { x: c1.x + n.x * A.r, y: c1.y + n.y * A.r };
  const p2 = { x: c2.x - n.x * B.r, y: c2.y - n.y * B.r };
  return { gap, at: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }, n };
}

export function minGap(A: Capsule[], B: Capsule[]): { gap: number; at: Pt; n: Pt } {
  let best = { gap: Infinity, at: { x: 0, y: 0 }, n: { x: 0, y: 1 } };
  for (const a of A) for (const b of B) {
    const g = capsuleGap(a, b);
    if (g.gap < best.gap) best = g;
  }
  return best;
}

export function pointToCapsules(p: Pt, caps: Capsule[]): number {
  return minGap([circ(p, 0)], caps).gap;
}

// ---------------------------------------------------------------- fixed geometry

export interface FixedPart {
  kind: 'boundary' | 'wall' | 'ramp' | 'lower';
  /** Index of the wall / ramp it belongs to. */
  index: number;
  caps: Capsule[];
  /** Passive parts can trap a ball in a narrow gap (slings and flippers kick). */
  passive: boolean;
}

function polyCaps(points: Pt[], r: number, loop = false): Capsule[] {
  const out: Capsule[] = [];
  for (let i = 0; i + 1 < points.length; i++) out.push(cap(points[i], points[i + 1], r));
  if (loop && points.length > 2) out.push(cap(points[points.length - 1], points[0], r));
  return out;
}

/** The first ~1.3 units of each ramp rail lie on the playfield (the entrance flaps). */
export function rampFlaps(r: RampDef): Capsule[] {
  const center = smoothPath(r.path, 6);
  const out: Capsule[] = [];
  for (const rail of [offsetPolyline(center, r.width / 2), offsetPolyline(center, -r.width / 2)]) {
    const flap: Pt[] = [rail[0]];
    let acc = 0;
    for (let i = 1; i < rail.length && acc < 1.3; i++) {
      acc += len(sub(rail[i], rail[i - 1]));
      flap.push(rail[i]);
    }
    out.push(...polyCaps(flap, 0.05), circ(rail[0], 0.14));
  }
  return out;
}

/** Cabinet outline: left wall, top arch, shooter-lane wall. */
export function boundaryCaps(): Capsule[] {
  const arch = archPoints(48);
  return [
    cap({ x: PF_LEFT, y: 42 }, { x: PF_LEFT, y: ARCH.cy }, 0),
    ...polyCaps(arch, 0),
    cap({ x: PF_RIGHT, y: SHOOTER.wallTop }, { x: PF_RIGHT, y: 42 }, 0),
    circ({ x: PF_RIGHT, y: SHOOTER.wallTop }, 0.12),
  ];
}

export function fixedParts(layout: TableLayout): FixedPart[] {
  const out: FixedPart[] = [{ kind: 'boundary', index: 0, caps: boundaryCaps(), passive: true }];
  layout.walls.forEach((w, i) => {
    const caps = polyCaps(w.points, 0.05, !!w.loop);
    if (!w.loop) for (const end of [w.points[0], w.points[w.points.length - 1]]) caps.push(circ(end, 0.15));
    out.push({ kind: 'wall', index: i, caps, passive: !w.rubber });
  });
  layout.ramps.forEach((r, i) => out.push({ kind: 'ramp', index: i, caps: rampFlaps(r), passive: true }));
  const lower = buildLower(layout.lower, 1);
  const lowerPassive: Capsule[] = [];
  for (const g of lower.guides) lowerPassive.push(...polyCaps(g.points, 0.05));
  for (const p of lower.posts) lowerPassive.push(circ(p, p.r));
  out.push({ kind: 'lower', index: 0, caps: lowerPassive, passive: true });
  const lowerActive: Capsule[] = [];
  for (const s of lower.slings) lowerActive.push(...polyCaps(s.tri, 0, true));
  for (const f of lower.flippers) {
    lowerActive.push(flipperCapsule(f.pivot, f.side, f.length, f.restAngle, 0.4));
    lowerActive.push(flipperCapsule(f.pivot, f.side, f.length, f.upAngle, 0.4));
  }
  out.push({ kind: 'lower', index: 1, caps: lowerActive, passive: false });
  return out;
}

// ---------------------------------------------------------------- hit testing

/** The element under a table-space point (the closest one within a small tolerance). */
export function hitTest(layout: TableLayout, p: Pt, tolerance = 0.35): ElRef | null {
  let best: ElRef | null = null;
  let bestD = tolerance;
  for (const ref of allRefs(layout)) {
    let d = pointToCapsules(p, footprint(layout, ref));
    // small things win over the big lane block / vortex discs they sit on
    if (ref.kind === 'lanes' || (ref.kind === 'toy' && toyOf(layout, ref)?.kind === 'vortex')) d += 0.2;
    if (d < bestD) {
      bestD = d;
      best = ref;
    }
  }
  return best;
}

// ---------------------------------------------------------------- edits (all return a new layout)

const clampX = (x: number) => Math.min(PF_RIGHT - 0.3, Math.max(PF_LEFT + 0.3, x));
const clampY = (y: number) => Math.min(38, Math.max(0.8, y));

function shift(p: Pt, dx: number, dy: number): Pt {
  return P(clampX(p.x + dx), clampY(p.y + dy));
}

/** Move an element by (dx, dy). Groups (banks, stand-ups, lanes) move as a whole. */
export function moveElement(layout: TableLayout, ref: ElRef, dx: number, dy: number): TableLayout {
  if (!refExists(layout, ref) || !canMove(layout, ref)) return layout;
  const L = clone(layout);
  const moveGroup = (pts: Pt[]) => {
    const c = centroid(pts);
    const nc = shift(c, dx, dy);
    const ddx = nc.x - c.x;
    const ddy = nc.y - c.y;
    return pts.map((p) => P(p.x + ddx, p.y + ddy));
  };
  switch (ref.kind) {
    case 'bumper':
      Object.assign(L.bumpers[ref.index], shift(L.bumpers[ref.index], dx, dy));
      break;
    case 'post':
      Object.assign(L.posts[ref.index], shift(L.posts[ref.index], dx, dy));
      break;
    case 'saucer':
      Object.assign(L.saucers[ref.index], shift(L.saucers[ref.index], dx, dy));
      break;
    case 'spinner':
      Object.assign(L.spinners![ref.index], shift(L.spinners![ref.index], dx, dy));
      break;
    case 'toy':
      Object.assign(L.toys![ref.index], shift(L.toys![ref.index], dx, dy));
      break;
    case 'upperFlipper':
      Object.assign(L.upperFlippers[ref.index], shift(L.upperFlippers[ref.index], dx, dy));
      break;
    case 'standup':
      L.standups![ref.index].targets = moveGroup(L.standups![ref.index].targets);
      break;
    case 'bank':
      L.targetBank.targets = moveGroup(L.targetBank.targets);
      break;
    case 'lanes': {
      const xs = L.topLanes.xs;
      const lo = Math.min(...xs);
      const hi = Math.max(...xs);
      const sp = laneSpacing(L);
      const ddx = Math.min(PF_RIGHT - 1 - sp / 2 - hi, Math.max(PF_LEFT + 1 + sp / 2 - lo, dx));
      L.topLanes.xs = xs.map((x) => r3(x + ddx));
      L.topLanes.y = r3(Math.min(10, Math.max(1, L.topLanes.y + dy)));
      break;
    }
  }
  return L;
}

/** Row of n points centred on c along angle with the given spacing. */
export function row(c: Pt, angle: number, n: number, spacing: number): Pt[] {
  return Array.from({ length: n }, (_, i) => P(c.x + Math.cos(angle) * spacing * (i - (n - 1) / 2), c.y + Math.sin(angle) * spacing * (i - (n - 1) / 2)));
}

export function laneSpacing(layout: TableLayout): number {
  const xs = [...layout.topLanes.xs].sort((a, b) => a - b);
  return xs.length > 1 ? r3((xs[xs.length - 1] - xs[0]) / (xs.length - 1)) : 2.2;
}

export function setLanes(layout: TableLayout, o: { count?: number; spacing?: number; centerX?: number; y?: number; length?: number }): TableLayout {
  const L = clone(layout);
  const n = Math.round(Math.min(CAPS.lanesMax, Math.max(CAPS.lanesMin, o.count ?? Math.max(CAPS.lanesMin, L.topLanes.xs.length))));
  const sp = Math.min(3.2, Math.max(1.9, o.spacing ?? laneSpacing(layout)));
  let c = o.centerX ?? elementCenter(layout, { kind: 'lanes', index: 0 }).x;
  if (!L.topLanes.xs.length && o.centerX === undefined) c = CX;
  const half = (sp * n) / 2;
  c = Math.min(PF_RIGHT - 1 - half, Math.max(PF_LEFT + 1 + half, c));
  L.topLanes.xs = Array.from({ length: n }, (_, i) => r3(c + sp * (i - (n - 1) / 2)));
  if (o.y !== undefined) L.topLanes.y = r3(Math.min(10, Math.max(1, o.y)));
  if (o.length !== undefined) L.topLanes.length = r3(Math.min(3.5, Math.max(1, o.length)));
  return L;
}

export function setBank(layout: TableLayout, o: { count?: number; angle?: number; x?: number; y?: number }): TableLayout {
  const L = clone(layout);
  const c0 = centroid(L.targetBank.targets);
  const c = { x: o.x ?? c0.x, y: o.y ?? c0.y };
  const n = Math.round(Math.min(CAPS.bankMax, Math.max(1, o.count ?? L.targetBank.targets.length)));
  const angle = o.angle ?? L.targetBank.angle;
  L.targetBank = { targets: row(c, angle, n, BANK_SPACING), angle: r3(angle) };
  return L;
}

export function setStandup(layout: TableLayout, index: number, o: { angle?: number; x?: number; y?: number; label?: string }): TableLayout {
  const L = clone(layout);
  const g = L.standups![index];
  const c0 = centroid(g.targets);
  const angle = o.angle ?? g.angle;
  if (o.angle !== undefined || o.x !== undefined || o.y !== undefined) {
    g.targets = row({ x: o.x ?? c0.x, y: o.y ?? c0.y }, angle, g.targets.length, STANDUP_SPACING);
    g.angle = r3(angle);
  }
  if (o.label !== undefined) g.label = o.label;
  return L;
}

/** Generic field update for single-point elements. */
export function updateElement(layout: TableLayout, ref: ElRef, patch: Record<string, unknown>): TableLayout {
  if (!refExists(layout, ref)) return layout;
  if (ref.kind === 'bank') return setBank(layout, patch as Parameters<typeof setBank>[1]);
  if (ref.kind === 'standup') return setStandup(layout, ref.index, patch as Parameters<typeof setStandup>[2]);
  if (ref.kind === 'lanes') return setLanes(layout, patch as Parameters<typeof setLanes>[1]);
  const L = clone(layout);
  const target: Record<string, unknown> | undefined =
    ref.kind === 'bumper'
      ? (L.bumpers[ref.index] as unknown as Record<string, unknown>)
      : ref.kind === 'post'
        ? (L.posts[ref.index] as unknown as Record<string, unknown>)
        : ref.kind === 'saucer'
          ? (L.saucers[ref.index] as unknown as Record<string, unknown>)
          : ref.kind === 'spinner'
            ? (L.spinners![ref.index] as unknown as Record<string, unknown>)
            : ref.kind === 'upperFlipper'
              ? (L.upperFlippers[ref.index] as unknown as Record<string, unknown>)
              : (L.toys![ref.index] as unknown as Record<string, unknown>);
  if (!target) return layout;
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'kind') continue;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) continue;
      target[k] = k === 'x' ? r3(clampX(v)) : k === 'y' ? r3(clampY(v)) : r3(v);
    } else target[k] = v;
  }
  return L;
}

/** Walls that form a captive ball's channel (all their points lie close to it). */
export function captiveChannelWalls(layout: TableLayout, toyIndex: number): number[] {
  const t = layout.toys?.[toyIndex];
  if (!t || t.kind !== 'captive') return [];
  const out: number[] = [];
  layout.walls.forEach((w, i) => {
    const inside = w.points.every((p) => Math.abs(p.x - t.x) < 1.2 && p.y > t.y - t.travel - 1.5 && p.y < t.y + 2);
    if (inside) out.push(i);
  });
  return out;
}

export function deleteElement(layout: TableLayout, ref: ElRef): TableLayout {
  if (!refExists(layout, ref)) return layout;
  const L = clone(layout);
  const drop = <T>(a: T[] | undefined) => (a ?? []).filter((_, i) => i !== ref.index);
  switch (ref.kind) {
    case 'bumper':
      L.bumpers = drop(L.bumpers);
      break;
    case 'post':
      L.posts = drop(L.posts);
      break;
    case 'saucer':
      L.saucers = drop(L.saucers);
      if (L.lock) {
        if (L.lock.saucer === ref.index) delete L.lock;
        else if (L.lock.saucer > ref.index) L.lock = { saucer: L.lock.saucer - 1 };
      }
      break;
    case 'spinner':
      L.spinners = drop(L.spinners);
      break;
    case 'standup':
      L.standups = drop(L.standups);
      break;
    case 'upperFlipper':
      L.upperFlippers = drop(L.upperFlippers);
      break;
    case 'toy': {
      const walls = new Set(captiveChannelWalls(layout, ref.index));
      L.walls = L.walls.filter((_, i) => !walls.has(i));
      L.toys = drop(L.toys);
      break;
    }
    case 'bank':
    case 'lanes':
      return layout; // the bank and the lanes always exist; edit their count instead
  }
  return L;
}

// ---------------------------------------------------------------- adding

export type AddKind = 'bumper' | 'post' | 'saucer' | 'spinner' | 'standup' | 'vortex' | 'bash' | 'upperLeft' | 'upperRight';

export function canAdd(layout: TableLayout, kind: AddKind): boolean {
  switch (kind) {
    case 'bumper':
      return layout.bumpers.length < CAPS.bumpers;
    case 'post':
      return layout.posts.length < CAPS.posts;
    case 'saucer':
      return layout.saucers.length < CAPS.saucers;
    case 'spinner':
      return (layout.spinners?.length ?? 0) < CAPS.spinners;
    case 'standup':
      return (layout.standups?.length ?? 0) < CAPS.standups;
    case 'vortex':
    case 'bash':
      return (layout.toys?.length ?? 0) < CAPS.toys;
    case 'upperLeft':
    case 'upperRight':
      return layout.upperFlippers.length < CAPS.upperFlippers;
  }
}

function solidCaps(layout: TableLayout): Capsule[] {
  const out: Capsule[] = [];
  for (const ref of allRefs(layout)) out.push(...sweptFootprint(layout, ref));
  for (const f of fixedParts(layout)) if (f.kind !== 'boundary') out.push(...f.caps);
  return out;
}

function inside(layout: TableLayout, caps: Capsule[]): boolean {
  const bound = boundaryCaps();
  for (const c of caps) {
    for (const p of [c.a, c.b]) {
      if (p.x - c.r < PF_LEFT + 0.05 || p.x + c.r > PF_RIGHT - 0.05) return false;
      if (p.y + c.r > lowerTop(layout)) return false;
    }
  }
  return minGap(caps, bound).gap > 1.3;
}

/** A free spot for a new element: away from everything else, as close to the preferred point as possible. */
function freeSpot(layout: TableLayout, make: (p: Pt) => TableLayout, ref: ElRef, prefer: Pt): Pt {
  const others = solidCaps(layout);
  const cands: Pt[] = [];
  for (let y = 4; y <= 25; y += 0.5) for (let x = 2; x <= 17.5; x += 0.5) cands.push({ x, y });
  cands.sort((a, b) => len(sub(a, prefer)) - len(sub(b, prefer)));
  for (const c of cands) {
    const L = make(c);
    const caps = sweptFootprint(L, ref);
    if (!inside(L, caps)) continue;
    if (minGap(caps, others).gap > 1.35) return c;
  }
  return prefer;
}

export function nextLabel(base: string, used: (string | undefined)[]): string {
  if (!used.includes(base)) return base;
  for (let i = 2; i < 10; i++) if (!used.includes(`${base}${i}`)) return `${base}${i}`;
  return base;
}

/** Add a new element at a free spot. Returns the new layout and a reference to the element. */
export function addElement(layout: TableLayout, kind: AddKind): { layout: TableLayout; ref: ElRef } | null {
  if (!canAdd(layout, kind)) return null;
  const build = (p: Pt): { layout: TableLayout; ref: ElRef } => {
    const L = clone(layout);
    L.spinners ??= [];
    L.standups ??= [];
    L.toys ??= [];
    const q = P(p.x, p.y);
    switch (kind) {
      case 'bumper':
        L.bumpers.push({ ...q, r: 0.9 });
        return { layout: L, ref: { kind: 'bumper', index: L.bumpers.length - 1 } };
      case 'post':
        L.posts.push({ ...q, r: 0.3 });
        return { layout: L, ref: { kind: 'post', index: L.posts.length - 1 } };
      case 'saucer':
        L.saucers.push({ ...q, ejectAngle: r3(Math.PI / 2), ejectSpeed: 24 });
        return { layout: L, ref: { kind: 'saucer', index: L.saucers.length - 1 } };
      case 'spinner':
        L.spinners.push({ ...q, angle: 0, width: 1.5 });
        return { layout: L, ref: { kind: 'spinner', index: L.spinners.length - 1 } };
      case 'standup':
        L.standups.push({
          targets: row(q, 0.29, 3, STANDUP_SPACING),
          angle: 0.29,
          label: nextLabel('RUNE', L.standups.map((g) => g.label)),
        });
        return { layout: L, ref: { kind: 'standup', index: L.standups.length - 1 } };
      case 'vortex':
        L.toys.push({ kind: 'vortex', ...q, r: 1.0, strength: 40 });
        return { layout: L, ref: { kind: 'toy', index: L.toys.length - 1 } };
      case 'bash': {
        const names = L.toys.filter((t): t is BashToyDef => t.kind === 'bash').map((t) => t.name);
        L.toys.push({ kind: 'bash', ...q, axis: 0, range: 1.5, period: 4, hitsToDefeat: 5, name: nextLabel('OGRE', names) });
        return { layout: L, ref: { kind: 'toy', index: L.toys.length - 1 } };
      }
      case 'upperLeft':
      case 'upperRight':
        L.upperFlippers.push({ ...q, side: kind === 'upperLeft' ? 'left' : 'right', length: 2.1 });
        return { layout: L, ref: { kind: 'upperFlipper', index: L.upperFlippers.length - 1 } };
    }
  };
  const prefer: Pt =
    kind === 'upperLeft' ? { x: 5.5, y: 23.2 } : kind === 'upperRight' ? { x: 13.7, y: 23.2 } : kind === 'standup' ? { x: CX, y: 7 } : { x: CX, y: 14 };
  const probe = build(prefer);
  const spot = freeSpot(layout, (p) => build(p).layout, probe.ref, prefer);
  return build(spot);
}

// ---------------------------------------------------------------- ramps

export type RampPreset = 'left' | 'center' | 'right';

export const RAMP_PRESETS: Record<RampPreset, { path: Pt[]; width: number; label: string }> = {
  left: { path: LEFT_RAMP, width: 1.6, label: 'SPELL' },
  center: { path: CENTER_RAMP, width: 1.5, label: 'ZENITH' },
  right: { path: RIGHT_RAMP, width: 1.6, label: 'COMET' },
};

export function rampPresetOf(r: RampDef): RampPreset | null {
  for (const key of Object.keys(RAMP_PRESETS) as RampPreset[]) {
    const p = RAMP_PRESETS[key].path;
    const first = len(sub(r.path[0], p[0]));
    const last = len(sub(r.path[r.path.length - 1], p[p.length - 1]));
    if (first < 0.8 && last < 0.8) return key;
  }
  return null;
}

export function hasRamp(layout: TableLayout, preset: RampPreset): number {
  return layout.ramps.findIndex((r) => rampPresetOf(r) === preset);
}

export function toggleRamp(layout: TableLayout, preset: RampPreset, on: boolean): TableLayout {
  const i = hasRamp(layout, preset);
  if (on === i >= 0) return layout;
  const L = clone(layout);
  if (on) {
    const p = RAMP_PRESETS[preset];
    L.ramps.push({ path: clone(p.path), width: p.width, label: p.label });
  } else L.ramps.splice(i, 1);
  return L;
}

/** Ramp entrance (the opening on the playfield) and exit (where the ball drops back). */
export function rampEnds(r: RampDef): { entrance: Pt; exit: Pt; entranceCaps: Capsule[] } {
  const c = smoothPath(r.path, 6);
  const entrance = c[0];
  const exit = c[c.length - 1];
  // the lane in front of and just inside the entrance must stay open
  const ahead: Pt[] = [entrance];
  let acc = 0;
  for (let i = 1; i < c.length && acc < 1.6; i++) {
    acc += len(sub(c[i], c[i - 1]));
    ahead.push(c[i]);
  }
  return { entrance, exit, entranceCaps: polyCaps(ahead, r.width / 2 - 0.3) };
}
