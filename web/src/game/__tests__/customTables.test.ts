import { beforeEach, describe, expect, it } from 'vitest';
import {
  CUSTOM_ID_RE,
  CUSTOM_TABLES_KEY,
  LIMITS,
  SHARE_PREFIX,
  TableImportError,
  allTables,
  blankLayout,
  deleteCustomTable,
  exportTable,
  exportTableJson,
  importTable,
  listCustomTables,
  newCustomId,
  saveCustomTable,
} from '../customTables';
import { PF_LEFT, PF_RIGHT } from '../geometry';
import { TABLES, getTable } from '../tables';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  clear() {
    this.data.clear();
  }
}

let store: MemoryStorage;
beforeEach(() => {
  store = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = store;
});

/** Deep equality with numbers compared to 3 decimals (share codes round coordinates). */
function expectClose(a: unknown, b: unknown, path = '$'): void {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Math.abs(a - b) > 0.0006) throw new Error(`${path}: ${a} != ${b}`);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    expect(a.length, path).toBe(b.length);
    a.forEach((v, i) => expectClose(v, b[i], `${path}[${i}]`));
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    expect(Object.keys(a).sort(), path).toEqual(Object.keys(b).sort());
    for (const k of Object.keys(a)) expectClose((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
    return;
  }
  expect(a, path).toEqual(b);
}

const toBase64Url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('ids', () => {
  it('match the required format and are unique', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = newCustomId();
      expect(id).toMatch(CUSTOM_ID_RE);
      expect(id.startsWith('custom-')).toBe(true);
      ids.add(id);
    }
    expect(ids.size).toBe(200);
  });
});

describe('storage', () => {
  it('saves, lists, replaces and deletes custom tables', () => {
    expect(listCustomTables()).toEqual([]);
    const a = saveCustomTable({ ...blankLayout(), name: 'Alpha' });
    const b = saveCustomTable({ ...blankLayout(), name: 'Beta' });
    expect(listCustomTables().map((t) => t.name)).toEqual(['Alpha', 'Beta']);
    expect(a.tier).toBe('custom');
    saveCustomTable({ ...a, name: 'Alpha 2' });
    expect(listCustomTables().map((t) => t.name)).toEqual(['Beta', 'Alpha 2']);
    deleteCustomTable(b.id);
    expect(listCustomTables().map((t) => t.id)).toEqual([a.id]);
    expect(JSON.parse(store.getItem(CUSTOM_TABLES_KEY)!)).toHaveLength(1);
  });

  it('never stores a custom table under a built-in id', () => {
    const t = saveCustomTable({ ...TABLES[0], name: 'Copy' });
    expect(t.id).not.toBe(TABLES[0].id);
    expect(getTable(TABLES[0].id)).toBe(TABLES[0]);
  });

  it('getTable and allTables find custom tables', () => {
    const t = saveCustomTable({ ...blankLayout(), name: 'Findable' });
    expect(getTable(t.id).name).toBe('Findable');
    expect(getTable('no-such-table')).toBe(TABLES[0]);
    const all = allTables();
    expect(all.slice(0, TABLES.length)).toEqual(TABLES);
    expect(all.map((x) => x.id)).toContain(t.id);
  });

  it('survives garbage in storage', () => {
    store.setItem(CUSTOM_TABLES_KEY, '{not json');
    expect(listCustomTables()).toEqual([]);
    store.setItem(CUSTOM_TABLES_KEY, JSON.stringify([null, 42, { name: 'ok', bumpers: [] }, { nope: true }]));
    const list = listCustomTables();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('ok');
  });

  it('works without localStorage', () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    expect(listCustomTables()).toEqual([]);
    expect(getTable('custom-abc')).toBe(TABLES[0]);
  });
});

describe('export / import', () => {
  it('round-trips a built-in layout through a share code and JSON', () => {
    for (const src of TABLES) {
      const code = exportTable(src);
      expect(code.startsWith(SHARE_PREFIX)).toBe(true);
      expect(code).toMatch(/^WPT1\.[A-Za-z0-9_-]+$/);
      const back = importTable(code);
      expect(back.id).toMatch(CUSTOM_ID_RE);
      expect(back.tier).toBe('custom');
      const strip = (t: object) => ({ standups: [], spinners: [], toys: [], ...t, id: 'x', tier: 'custom' });
      expectClose(strip(back), strip(JSON.parse(JSON.stringify(src))));
      expect(strip(importTable(exportTableJson(src)))).toEqual(strip(back));
    }
  });

  it('keeps the id of a custom table when asked to', () => {
    const t = { ...blankLayout(), name: 'Keep me' };
    expect(importTable(exportTable(t), { keepId: true }).id).toBe(t.id);
    expect(importTable(exportTable(t)).id).not.toBe(t.id);
  });

  it('handles unicode names', () => {
    const t = importTable(exportTable({ ...blankLayout(), name: 'Åsa’s Ö-bord ✨' }));
    expect(t.name).toBe('Åsa’s Ö-bord ✨');
  });

  it('rejects garbage with a readable error', () => {
    for (const bad of ['', '   ', 'hello world!', 'WPT1.!!!', SHARE_PREFIX + toBase64Url('not json'), '[1,2,3]', '{"foo":1}', '{"name":"x"}', 'null', '{']) {
      expect(() => importTable(bad)).toThrow(TableImportError);
    }
    try {
      importTable('{"bumpers": []}');
    } catch (e) {
      expect((e as Error).message).toMatch(/name/i);
    }
  });

  it('sanitizes malicious and huge input', () => {
    const evil = {
      id: '../../etc/passwd',
      name: '<img src=x onerror=alert(1)>' + 'A'.repeat(500),
      tagline: 'x'.repeat(10_000),
      tier: 'premium',
      __proto__: { polluted: true },
      extra: 'dropped',
      theme: { fieldTop: 'red; background:url(javascript:alert(1))', neon: '#12345', accent: '#ABCDEF', pattern: 'evil' },
      lower: { flipperGap: 1e9, outlaneWidth: -5, inlaneWidth: 'NaN', flipperY: Infinity },
      bumpers: Array.from({ length: 1000 }, (_, i) => ({ x: i * 1e6, y: -1e6, r: 1e9, hack: 1 })),
      posts: [{ x: 'NaN', y: 3, r: 1 }, { x: 5, y: 5 }],
      targetBank: { targets: Array.from({ length: 50 }, () => ({ x: 9, y: 19 })), angle: 1e9 },
      topLanes: { xs: [1, 2, 3, 4, 5, 6, 7, 8, 'x'], y: -100, length: 1e9 },
      ramps: [{ path: [{ x: 1, y: 1 }], width: 1 }, { path: Array.from({ length: 300 }, (_, i) => ({ x: i, y: i })), width: 99, label: 'L'.repeat(99) }],
      walls: Array.from({ length: 40 }, () => ({ points: Array.from({ length: 100 }, () => ({ x: 3, y: 3 })), loop: 'yes' })),
      saucers: [{ x: 5, y: 5, ejectAngle: NaN, ejectSpeed: 1e9 }],
      upperFlippers: Array.from({ length: 9 }, () => ({ x: 5, y: 20, side: 'evil', length: 99 })),
      standups: [{ targets: [], angle: 0 }, { targets: [{ x: 4, y: 7 }], angle: 0, label: 7 }],
      spinners: [{ x: 4, y: 7, angle: 0, width: 0 }],
      toys: [{ kind: 'bash', x: 5, y: 15, axis: 0, range: 99, period: 0, hitsToDefeat: 1e9, name: '' }, { kind: 'laser', x: 1, y: 1 }, { kind: 'vortex', x: 9, y: 9, r: 99, strength: -1 }],
      lock: { saucer: 5 },
    };
    const json = JSON.stringify(evil);
    expect(json.length).toBeLessThan(200_000);
    const t = importTable(json);
    expect(t.id).toMatch(CUSTOM_ID_RE);
    expect(t.tier).toBe('custom');
    expect(t.name.length).toBeLessThanOrEqual(24);
    expect(t.name).not.toMatch(/[<>]/);
    expect(t.tagline.length).toBeLessThanOrEqual(100);
    expect(Object.keys(t)).not.toContain('extra');
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(t.theme.fieldTop).toMatch(/^#[0-9a-f]{6}$/);
    expect(t.theme.neon).toMatch(/^#[0-9a-f]{6}$/);
    expect(t.theme.accent).toBe('#abcdef');
    expect(t.theme.pattern).toBe('runes');
    expect(t.lower.flipperGap).toBeLessThanOrEqual(2.2);
    expect(t.lower.outlaneWidth).toBeGreaterThanOrEqual(1.2);
    expect(Number.isFinite(t.lower.inlaneWidth) && Number.isFinite(t.lower.flipperY)).toBe(true);
    expect(t.bumpers.length).toBeLessThanOrEqual(LIMITS.bumpers);
    for (const b of t.bumpers) {
      expect(b.x).toBeLessThanOrEqual(PF_RIGHT);
      expect(b.x).toBeGreaterThanOrEqual(PF_LEFT);
      expect(b.y).toBeGreaterThan(0);
      expect(b.r).toBeLessThanOrEqual(1.4);
      expect(Object.keys(b).sort()).toEqual(['r', 'x', 'y']);
    }
    expect(t.posts).toHaveLength(1);
    expect(t.targetBank.targets.length).toBeLessThanOrEqual(5);
    expect(Math.abs(t.targetBank.angle)).toBeLessThanOrEqual(Math.PI * 2);
    expect(t.topLanes.xs.length).toBeLessThanOrEqual(5);
    expect(t.topLanes.y).toBeGreaterThanOrEqual(1);
    expect(t.ramps).toHaveLength(1);
    expect(t.ramps[0].path.length).toBeLessThanOrEqual(LIMITS.rampPoints);
    expect(t.ramps[0].label!.length).toBeLessThanOrEqual(12);
    expect(t.walls.length).toBeLessThanOrEqual(LIMITS.walls);
    expect(t.walls[0].points.length).toBeLessThanOrEqual(LIMITS.wallPoints);
    expect(t.walls[0].loop).toBeUndefined();
    expect(t.saucers[0].ejectSpeed).toBeLessThanOrEqual(40);
    expect(Number.isFinite(t.saucers[0].ejectAngle)).toBe(true);
    expect(t.upperFlippers.length).toBeLessThanOrEqual(4);
    expect(t.upperFlippers.every((f) => f.side === 'left' && f.length <= 3.2)).toBe(true);
    expect(t.standups).toHaveLength(1);
    expect(t.standups![0].label).toBeUndefined();
    expect(t.spinners![0].width).toBeGreaterThanOrEqual(0.8);
    expect(t.toys).toHaveLength(2);
    expect(t.toys![0]).toMatchObject({ kind: 'bash', name: 'TOY', range: 4, period: 1.5, hitsToDefeat: 20 });
    expect(t.toys![1]).toMatchObject({ kind: 'vortex', r: 2.2, strength: 5 });
    expect(t.lock).toBeUndefined();
    expect(JSON.stringify(t).length).toBeLessThan(20_000);
  });

  it('refuses input that is far too large', () => {
    expect(() => importTable('{"name":"x","bumpers":[' + '1,'.repeat(200_000) + '1]}')).toThrow(/too long/);
  });
});
