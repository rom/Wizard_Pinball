/**
 * Custom (player-designed) tables: storage in localStorage, share codes and
 * import with strict validation. Every layout that comes from storage or from
 * an import goes through `sanitizeLayout`, so the engine and renderer only ever
 * see finite, clamped numbers, bounded counts and short strings.
 */
import { PF_LEFT, PF_RIGHT } from './geometry';
import { TABLES } from './tables';
import type {
  BumperDef,
  LowerDef,
  PostDef,
  Pt,
  RampDef,
  SaucerDef,
  SpinnerDef,
  StandupGroupDef,
  TableLayout,
  Theme,
  ToyDef,
  UpperFlipperDef,
  WallDef,
} from './types';

export const CUSTOM_TABLES_KEY = 'wizard-pinball.customTables.v1';
export const CUSTOM_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const SHARE_PREFIX = 'WPT1.';
/** Maximum number of custom tables kept in storage. */
export const MAX_CUSTOM_TABLES = 60;
/** Maximum size of an import (characters). */
export const MAX_IMPORT_CHARS = 200_000;
export const NAME_MAX = 24;
export const TAGLINE_MAX = 100;
export const LABEL_MAX = 12;

/** Hard limits applied when sanitizing (the editor's validation uses tighter, friendlier caps). */
export const LIMITS = {
  bumpers: 8,
  posts: 12,
  saucers: 4,
  ramps: 3,
  walls: 24,
  wallPoints: 40,
  rampPoints: 16,
  upperFlippers: 4,
  standups: 4,
  standupTargets: 5,
  spinners: 4,
  toys: 3,
  bankTargets: 5,
  lanes: 5,
};

export const PATTERNS: Theme['pattern'][] = ['stars', 'grid', 'runes', 'waves', 'hex', 'gears', 'nebula'];

export const DEFAULT_THEME: Theme = {
  fieldTop: '#1a0b3d',
  fieldBottom: '#07041a',
  neon: '#a879ff',
  accent: '#ffcc33',
  glow: '#ff4fd8',
  rubber: '#ffe9a8',
  pattern: 'runes',
};

export const DEFAULT_LOWER: LowerDef = { flipperGap: 1.4, outlaneWidth: 1.7, inlaneWidth: 1.4, flipperY: 36, deflectorY: 18.5 };

/** The blank template: 3 bumpers, a 3-target bank, 3 top lanes, no ramps. */
export function blankLayout(id = newCustomId()): TableLayout {
  return {
    id,
    name: 'My Table',
    tagline: '',
    tier: 'custom',
    theme: { ...DEFAULT_THEME },
    lower: { ...DEFAULT_LOWER },
    bumpers: [
      { x: 7.8, y: 9.6, r: 0.9 },
      { x: 11.8, y: 9.6, r: 0.9 },
      { x: 9.8, y: 12.6, r: 0.9 },
    ],
    targetBank: {
      targets: [
        { x: 8.5, y: 19.2 },
        { x: 9.8, y: 19.2 },
        { x: 11.1, y: 19.2 },
      ],
      angle: 0,
    },
    topLanes: { xs: [7.6, 9.8, 12.0], y: 3.0, length: 2.2 },
    ramps: [],
    saucers: [],
    walls: [],
    posts: [],
    upperFlippers: [],
    standups: [],
    spinners: [],
    toys: [],
  };
}

// ---------------------------------------------------------------- ids

export function newCustomId(): string {
  let r = '';
  try {
    const a = new Uint32Array(2);
    globalThis.crypto.getRandomValues(a);
    r = a[0].toString(36) + a[1].toString(36);
  } catch {
    r = Math.floor(Math.random() * 2 ** 52).toString(36) + Date.now().toString(36);
  }
  return `custom-${r.slice(0, 12)}`;
}

export function isBuiltinId(id: string): boolean {
  return TABLES.some((t) => t.id === id);
}

// ---------------------------------------------------------------- sanitizing

export class TableImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TableImportError';
  }
}

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

function num(v: unknown, lo: number, hi: number, def: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return round(clamp(Number.isFinite(n) ? n : def, lo, hi));
}

/** A required number: elements with a missing/non-finite coordinate are dropped. */
function reqNum(v: unknown, lo: number, hi: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return round(clamp(v, lo, hi));
}

function str(v: unknown, max: number, def = ''): string {
  if (typeof v !== 'string') return def;
  // strip control characters and angle brackets, collapse whitespace
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('');
}

function color(v: unknown, def: string): string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : def;
}

function arr(v: unknown, max: number): unknown[] {
  return Array.isArray(v) ? v.slice(0, max) : [];
}

const X_MIN = PF_LEFT;
const X_MAX = PF_RIGHT;
const Y_MIN = 0.3;
const Y_MAX = 40;
const ANG = Math.PI * 2;

function pt(v: unknown): Pt | null {
  if (!isObj(v)) return null;
  const x = reqNum(v.x, X_MIN, X_MAX);
  const y = reqNum(v.y, Y_MIN, Y_MAX);
  return x === null || y === null ? null : { x, y };
}

function pts(v: unknown, max: number): Pt[] {
  return arr(v, max)
    .map(pt)
    .filter((p): p is Pt => p !== null);
}

const notNull = <T,>(v: T | null): v is T => v !== null;

function sanitizeTheme(v: unknown): Theme {
  const t = isObj(v) ? v : {};
  const d = DEFAULT_THEME;
  return {
    fieldTop: color(t.fieldTop, d.fieldTop),
    fieldBottom: color(t.fieldBottom, d.fieldBottom),
    neon: color(t.neon, d.neon),
    accent: color(t.accent, d.accent),
    glow: color(t.glow, d.glow),
    rubber: color(t.rubber, d.rubber),
    pattern: PATTERNS.includes(t.pattern as Theme['pattern']) ? (t.pattern as Theme['pattern']) : d.pattern,
  };
}

function sanitizeLower(v: unknown): LowerDef {
  const l = isObj(v) ? v : {};
  const d = DEFAULT_LOWER;
  return {
    flipperGap: num(l.flipperGap, 1.0, 2.2, d.flipperGap),
    outlaneWidth: num(l.outlaneWidth, 1.2, 2.6, d.outlaneWidth),
    inlaneWidth: num(l.inlaneWidth, 1.2, 1.8, d.inlaneWidth),
    flipperY: num(l.flipperY, 35, 37, d.flipperY),
    deflectorY: num(l.deflectorY, 16, 21, d.deflectorY),
  };
}

function circle(v: unknown, rMin: number, rMax: number, rDef: number): BumperDef | null {
  const p = pt(v);
  if (!p || !isObj(v)) return null;
  return { ...p, r: num(v.r, rMin, rMax, rDef) };
}

function sanitizeToy(v: unknown): ToyDef | null {
  const p = pt(v);
  if (!p || !isObj(v)) return null;
  if (v.kind === 'bash') {
    return {
      kind: 'bash',
      ...p,
      axis: num(v.axis, -ANG, ANG, 0),
      range: num(v.range, 0, 4, 1.5),
      period: num(v.period, 1.5, 12, 4),
      hitsToDefeat: Math.round(num(v.hitsToDefeat, 1, 20, 5)),
      name: str(v.name, LABEL_MAX, 'TOY') || 'TOY',
    };
  }
  if (v.kind === 'captive') return { kind: 'captive', ...p, travel: num(v.travel, 1, 8, 4) };
  if (v.kind === 'vortex') return { kind: 'vortex', ...p, r: num(v.r, 0.5, 2.2, 1), strength: num(v.strength, 5, 80, 40) };
  return null;
}

/**
 * Validate and sanitize anything that claims to be a table layout. Unknown
 * fields are dropped, numbers are clamped to the playfield, counts and strings
 * are limited. Throws a TableImportError when the input is not a table at all.
 */
export function sanitizeLayout(raw: unknown, opts: { id?: string } = {}): TableLayout {
  if (!isObj(raw)) throw new TableImportError('This is not a table: expected a JSON object.');
  const name = str(raw.name, NAME_MAX);
  if (!name) throw new TableImportError('The table has no name.');
  const known = ['bumpers', 'targetBank', 'topLanes', 'lower', 'theme'];
  if (!known.some((k) => k in raw)) throw new TableImportError('This does not look like a Wizard Pinball table.');

  let id = opts.id ?? (typeof raw.id === 'string' ? raw.id : '');
  if (!CUSTOM_ID_RE.test(id) || isBuiltinId(id)) id = newCustomId();

  const bank = isObj(raw.targetBank) ? raw.targetBank : {};
  let bankTargets = pts(bank.targets, LIMITS.bankTargets);
  if (bankTargets.length === 0) bankTargets = blankLayout('x').targetBank.targets;

  const lanes = isObj(raw.topLanes) ? raw.topLanes : {};
  const laneXs = arr(lanes.xs, LIMITS.lanes)
    .map((x) => reqNum(x, X_MIN + 1, X_MAX - 1))
    .filter(notNull)
    .sort((a, b) => a - b);

  const ramps: RampDef[] = arr(raw.ramps, LIMITS.ramps)
    .map((r): RampDef | null => {
      if (!isObj(r)) return null;
      const path = pts(r.path, LIMITS.rampPoints);
      if (path.length < 3) return null;
      const label = str(r.label, LABEL_MAX);
      return { path, width: num(r.width, 1.0, 2.2, 1.6), ...(label ? { label } : {}) };
    })
    .filter(notNull);

  const saucers: SaucerDef[] = arr(raw.saucers, LIMITS.saucers)
    .map((s): SaucerDef | null => {
      const p = pt(s);
      if (!p || !isObj(s)) return null;
      return { ...p, ejectAngle: num(s.ejectAngle, -ANG, ANG, Math.PI / 2), ejectSpeed: num(s.ejectSpeed, 10, 40, 24) };
    })
    .filter(notNull);

  const walls: WallDef[] = arr(raw.walls, LIMITS.walls)
    .map((w): WallDef | null => {
      if (!isObj(w)) return null;
      const points = pts(w.points, LIMITS.wallPoints);
      if (points.length < 2) return null;
      const out: WallDef = { points };
      if (w.loop === true && points.length >= 3) out.loop = true;
      if (w.rubber === true) out.rubber = true;
      if (w.restitution !== undefined) out.restitution = num(w.restitution, 0, 1, 0.3);
      if (w.thickness !== undefined) out.thickness = num(w.thickness, 0.05, 0.8, 0.3);
      return out;
    })
    .filter(notNull);

  const posts: PostDef[] = arr(raw.posts, LIMITS.posts)
    .map((p) => circle(p, 0.15, 0.7, 0.3))
    .filter(notNull);

  const upperFlippers: UpperFlipperDef[] = arr(raw.upperFlippers, LIMITS.upperFlippers)
    .map((f): UpperFlipperDef | null => {
      const p = pt(f);
      if (!p || !isObj(f)) return null;
      return { ...p, side: f.side === 'right' ? 'right' : 'left', length: num(f.length, 1.5, 3.2, 2.1) };
    })
    .filter(notNull);

  const standups: StandupGroupDef[] = arr(raw.standups, LIMITS.standups)
    .map((g): StandupGroupDef | null => {
      if (!isObj(g)) return null;
      const targets = pts(g.targets, LIMITS.standupTargets);
      if (!targets.length) return null;
      const label = str(g.label, LABEL_MAX);
      return { targets, angle: num(g.angle, -ANG, ANG, 0), ...(label ? { label } : {}) };
    })
    .filter(notNull);

  const spinners: SpinnerDef[] = arr(raw.spinners, LIMITS.spinners)
    .map((s): SpinnerDef | null => {
      const p = pt(s);
      if (!p || !isObj(s)) return null;
      return { ...p, angle: num(s.angle, -ANG, ANG, 0), width: num(s.width, 0.8, 2.6, 1.5) };
    })
    .filter(notNull);

  const toys = arr(raw.toys, LIMITS.toys).map(sanitizeToy).filter(notNull);

  const layout: TableLayout = {
    id,
    name,
    tagline: str(raw.tagline, TAGLINE_MAX),
    tier: 'custom',
    theme: sanitizeTheme(raw.theme),
    lower: sanitizeLower(raw.lower),
    bumpers: arr(raw.bumpers, LIMITS.bumpers)
      .map((b) => circle(b, 0.4, 1.4, 0.9))
      .filter(notNull),
    targetBank: { targets: bankTargets, angle: num(bank.angle, -ANG, ANG, 0) },
    topLanes: { xs: laneXs, y: num(lanes.y, 1.0, 10, 3.0), length: num(lanes.length, 1.0, 3.5, 2.2) },
    ramps,
    saucers,
    walls,
    posts,
    upperFlippers,
    standups,
    spinners,
    toys,
  };
  if (isObj(raw.lock)) {
    const s = raw.lock.saucer;
    if (typeof s === 'number' && Number.isInteger(s) && s >= 0 && s < saucers.length) layout.lock = { saucer: s };
  }
  return layout;
}

// ---------------------------------------------------------------- storage

function storage(): Storage | null {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

let cacheRaw: string | null | undefined;
let cacheList: TableLayout[] = [];

/** All custom tables saved in this browser (sanitized). */
export function listCustomTables(): TableLayout[] {
  const s = storage();
  let raw: string | null = null;
  try {
    raw = s?.getItem(CUSTOM_TABLES_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (raw === cacheRaw) return cacheList;
  let list: TableLayout[] = [];
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      const seen = new Set<string>();
      for (const item of arr(parsed, MAX_CUSTOM_TABLES)) {
        try {
          const id = isObj(item) && typeof item.id === 'string' ? item.id : undefined;
          const t = sanitizeLayout(item, id && CUSTOM_ID_RE.test(id) && !isBuiltinId(id) ? { id } : {});
          if (seen.has(t.id)) continue;
          seen.add(t.id);
          list.push(t);
        } catch {
          /* skip broken entries */
        }
      }
    } catch {
      list = [];
    }
  }
  cacheRaw = raw;
  cacheList = list;
  return list;
}

function writeAll(list: TableLayout[]): void {
  const s = storage();
  if (!s) throw new Error('Local storage is not available.');
  s.setItem(CUSTOM_TABLES_KEY, JSON.stringify(list));
}

export function getCustomTable(id: string): TableLayout | undefined {
  return listCustomTables().find((t) => t.id === id);
}

/** Save (insert or replace by id). Returns the sanitized layout that was stored. */
export function saveCustomTable(layout: TableLayout): TableLayout {
  const id = CUSTOM_ID_RE.test(layout.id) && !isBuiltinId(layout.id) ? layout.id : newCustomId();
  const clean = sanitizeLayout(layout, { id });
  const list = listCustomTables().filter((t) => t.id !== clean.id);
  if (list.length >= MAX_CUSTOM_TABLES) throw new Error(`You can keep at most ${MAX_CUSTOM_TABLES} custom tables.`);
  writeAll([...list, clean]);
  return clean;
}

export function deleteCustomTable(id: string): void {
  const list = listCustomTables();
  if (!list.some((t) => t.id === id)) return;
  writeAll(list.filter((t) => t.id !== id));
}

/** Built-in tables followed by the custom tables saved in this browser. */
export function allTables(): TableLayout[] {
  return [...TABLES, ...listCustomTables()];
}

// ---------------------------------------------------------------- share codes

function toBase64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** Plain JSON for a .json download (sanitized, pretty-printed). */
export function exportTableJson(layout: TableLayout): string {
  return JSON.stringify(sanitizeLayout(layout, { id: CUSTOM_ID_RE.test(layout.id) && !isBuiltinId(layout.id) ? layout.id : undefined }), null, 2);
}

/** A compact share code: "WPT1." + base64url(JSON). */
export function exportTable(layout: TableLayout): string {
  const clean = sanitizeLayout(layout, { id: CUSTOM_ID_RE.test(layout.id) && !isBuiltinId(layout.id) ? layout.id : undefined });
  return SHARE_PREFIX + toBase64Url(JSON.stringify(clean));
}

/**
 * Read a share code or JSON text. The result is always a sanitized custom
 * table; by default it gets a fresh id so it never overwrites a saved table.
 */
export function importTable(text: string, opts: { keepId?: boolean } = {}): TableLayout {
  if (typeof text !== 'string') throw new TableImportError('Nothing to import.');
  const s = text.trim();
  if (!s) throw new TableImportError('Nothing to import.');
  if (s.length > MAX_IMPORT_CHARS) throw new TableImportError('The table code is too long.');
  let json: string;
  if (s.startsWith('{')) json = s;
  else {
    const code = (s.startsWith(SHARE_PREFIX) ? s.slice(SHARE_PREFIX.length) : s).replace(/\s+/g, '');
    if (!/^[A-Za-z0-9_-]+$/.test(code)) throw new TableImportError('This is not a valid table code.');
    try {
      json = fromBase64Url(code);
    } catch {
      throw new TableImportError('This is not a valid table code.');
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new TableImportError('The table data is damaged (invalid JSON).');
  }
  const layout = sanitizeLayout(parsed);
  if (!opts.keepId) layout.id = newCustomId();
  return layout;
}
