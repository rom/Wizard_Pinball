import type { Pt } from './types';

// ---- Table frame constants (units ≈ inches, y points down the table) ----
export const TABLE_W = 20.5;
export const TABLE_H = 42;
export const PF_LEFT = 0.25;
/** Inner wall of the shooter lane, also the right edge of the playfield. */
export const PF_RIGHT = 18.95;
export const OUTER_RIGHT = 20.25;
export const CX = (PF_LEFT + PF_RIGHT) / 2;
export const BOTTOM = 41.75;
export const BALL_R = 0.53;
export const DRAIN_Y = 40.4;

export const ARCH = { cx: (PF_LEFT + OUTER_RIGHT) / 2, cy: 8.5, rx: (OUTER_RIGHT - PF_LEFT) / 2, ry: 8.25 };

export const SHOOTER = {
  x: (PF_RIGHT + OUTER_RIGHT) / 2,
  wallTop: 10.5,
  /** Top of the plunger tip at rest. */
  plungerRestY: 39.6,
  plungerTravel: 2.4,
  plungerHalfW: 0.58,
  plungerHalfH: 0.35,
};

export const v = (x: number, y: number): Pt => ({ x, y });
export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Pt, s: number): Pt => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
export const len = (a: Pt) => Math.hypot(a.x, a.y);
export const norm = (a: Pt): Pt => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Mirror a point across the playfield centre line. */
export const mirror = (p: Pt): Pt => ({ x: 2 * CX - p.x, y: p.y });

/** Point on the top arch for a given x. */
export function archY(x: number): number {
  const dx = (x - ARCH.cx) / ARCH.rx;
  return ARCH.cy - ARCH.ry * Math.sqrt(Math.max(0, 1 - dx * dx));
}

/** Points along the top arch from left to right. */
export function archPoints(segments = 40): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = Math.PI + (i / segments) * Math.PI;
    pts.push({ x: ARCH.cx + ARCH.rx * Math.cos(a), y: ARCH.cy + ARCH.ry * Math.sin(a) });
  }
  return pts;
}

/** Offset an open polyline by d (positive = left of direction of travel in y-down coords). */
export function offsetPolyline(path: Pt[], d: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < path.length; i++) {
    const prev = path[Math.max(0, i - 1)];
    const next = path[Math.min(path.length - 1, i + 1)];
    if (i === 0 || i === path.length - 1) {
      const dir = norm(sub(next, prev));
      out.push(add(path[i], scale({ x: dir.y, y: -dir.x }, d)));
      continue;
    }
    const d1 = norm(sub(path[i], prev));
    const d2 = norm(sub(next, path[i]));
    const n1 = { x: d1.y, y: -d1.x };
    const n2 = { x: d2.y, y: -d2.x };
    const m = norm(add(n1, n2));
    const c = Math.max(0.35, dot(m, n1));
    out.push(add(path[i], scale(m, d / c)));
  }
  return out;
}

/** Smooth a coarse polyline with Catmull-Rom interpolation. */
export function smoothPath(pts: Pt[], steps = 6): Pt[] {
  if (pts.length < 3) return pts.slice();
  const out: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance from p to segment ab, plus projection parameter t. */
export function segDistance(p: Pt, a: Pt, b: Pt): { d: number; t: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab) || 1;
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return { d: len(sub(p, add(a, scale(ab, t)))), t };
}
