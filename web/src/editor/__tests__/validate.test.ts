import { describe, expect, it } from 'vitest';
import { blankLayout } from '../../game/customTables';
import { DEFAULT_SETTINGS } from '../../game/settings';
import { TABLES, getTable } from '../../game/tables';
import type { TableLayout } from '../../game/types';
import { addElement, deleteElement, hitTest, moveElement, setLanes, toggleRamp, type AddKind } from '../model';
import { LayoutSimulator, hasErrors, simulateLayout, simulationIssues, staticChecks } from '../validate';

const codes = (l: TableLayout) => staticChecks(l).map((i) => `${i.level}:${i.code}`);

describe('static checks', () => {
  it('built-in tables and the blank template have no errors', () => {
    for (const t of [...TABLES, blankLayout()]) {
      const errors = staticChecks(t).filter((i) => i.level === 'error');
      expect(errors, t.id).toEqual([]);
    }
  });

  it('catches an out-of-bounds bumper', () => {
    const l = blankLayout();
    l.bumpers.push({ x: 0.6, y: 14, r: 0.9 });
    expect(codes(l)).toContain('error:outOfBounds');
    const issue = staticChecks(l).find((i) => i.code === 'outOfBounds')!;
    expect(issue.refs).toEqual([{ kind: 'bumper', index: 3 }]);
    const r = blankLayout();
    r.bumpers.push({ x: 18.6, y: 20, r: 0.9 });
    expect(codes(r)).toContain('error:shooterLane');
    const top = blankLayout();
    top.posts.push({ x: 2, y: 2, r: 0.3 });
    expect(codes(top)).toContain('error:outOfBounds');
  });

  it('catches elements in the lower playfield and overlapping elements', () => {
    const l = blankLayout();
    l.bumpers.push({ x: 9.6, y: 30, r: 0.9 });
    expect(codes(l)).toContain('error:inLower');
    const o = blankLayout();
    o.bumpers.push({ x: 8.2, y: 10, r: 0.9 });
    expect(codes(o)).toContain('error:overlap');
  });

  it('catches a trap-sized gap between two posts', () => {
    const l = blankLayout();
    // 0.9 between the post surfaces: narrower than the ball (1.06) but wide enough to wedge one
    l.posts.push({ x: 4, y: 16, r: 0.3 }, { x: 5.5, y: 16, r: 0.3 });
    const trap = staticChecks(l).find((i) => i.code === 'trapGap');
    expect(trap).toBeDefined();
    expect(trap!.level).toBe('warning');
    expect(trap!.at!.x).toBeCloseTo(4.75, 1);
    // a gap the ball cannot enter, or one it passes through freely, is fine
    for (const dx of [0.9, 2.4]) {
      const ok = blankLayout();
      ok.posts.push({ x: 4, y: 16, r: 0.3 }, { x: 4 + dx, y: 16, r: 0.3 });
      expect(codes(ok)).not.toContain('warning:trapGap');
    }
  });

  it('catches a post wedged next to the side wall', () => {
    const l = blankLayout();
    l.posts.push({ x: 1.45, y: 14, r: 0.3 });
    expect(codes(l)).toContain('warning:trapGapWall');
  });

  it('enforces element caps and a name', () => {
    const l = blankLayout();
    for (let i = 0; i < 9; i++) l.bumpers.push({ x: 2 + i * 1.9, y: 22, r: 0.4 });
    l.name = '  ';
    const c = codes(l);
    expect(c).toContain('error:tooMany');
    expect(c).toContain('error:nameRequired');
  });

  it('flags ramps that leave the cabinet', () => {
    const l = blankLayout();
    l.ramps.push({ path: [{ x: 6, y: 7 }, { x: 6, y: 9 }, { x: 4, y: 12 }, { x: 0.25, y: 15 }, { x: 0.25, y: 30 }], width: 2.2 });
    expect(codes(l)).toContain('error:rampOutOfBounds');
  });
});

describe('editing model', () => {
  it('adds every palette element at a free, valid spot', () => {
    let l = blankLayout();
    const kinds: AddKind[] = ['bumper', 'post', 'saucer', 'spinner', 'standup', 'vortex', 'bash', 'upperLeft', 'upperRight'];
    for (const k of kinds) {
      const r = addElement(l, k);
      expect(r, k).not.toBeNull();
      l = r!.layout;
    }
    expect(staticChecks(l).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('moves, hit-tests and deletes elements', () => {
    let l = blankLayout();
    expect(hitTest(l, { x: 7.8, y: 9.6 })).toEqual({ kind: 'bumper', index: 0 });
    expect(hitTest(l, { x: 9.8, y: 19.2 })).toEqual({ kind: 'bank', index: 0 });
    l = moveElement(l, { kind: 'bumper', index: 0 }, 0.5, -0.25);
    expect(l.bumpers[0]).toEqual({ x: 8.3, y: 9.35, r: 0.9 });
    l = moveElement(l, { kind: 'bank', index: 0 }, 1, 1);
    expect(l.targetBank.targets.map((t) => t.y)).toEqual([20.2, 20.2, 20.2]);
    l = deleteElement(l, { kind: 'bumper', index: 1 });
    expect(l.bumpers).toHaveLength(2);
    l = setLanes(l, { count: 5 });
    expect(l.topLanes.xs).toHaveLength(5);
    l = toggleRamp(l, 'left', true);
    expect(l.ramps).toHaveLength(1);
    l = toggleRamp(l, 'left', false);
    expect(l.ramps).toHaveLength(0);
  });

  it('removes a copied captive ball together with its channel walls', () => {
    const src = getTable('clockwork-observatory');
    const i = src.toys!.findIndex((t) => t.kind === 'captive');
    const l = deleteElement(src, { kind: 'toy', index: i });
    expect(l.toys!.some((t) => t.kind === 'captive')).toBe(false);
    expect(l.walls).toHaveLength(src.walls.length - 1); // the orbit wall stays
  });
});

describe('simulation', () => {
  it("Wizard's Tower plays cleanly", () => {
    const r = simulateLayout(getTable('wizards-tower'), DEFAULT_SETTINGS, { rounds: 3, seconds: 40 });
    expect(r.error).toBeUndefined();
    expect(r.relocations).toBe(0);
    expect(r.traps).toEqual([]);
    expect(r.ballsPlayed).toBeGreaterThan(3);
    expect(r.avgBallTime).toBeGreaterThan(2);
    expect(simulationIssues(r)).toEqual([]);
  });

  it('finds a ball trap: a V-shaped cup in the middle of the table', () => {
    const l = blankLayout();
    l.walls = [{ points: [{ x: 3.5, y: 15 }, { x: 9.6, y: 19 }, { x: 15.7, y: 15 }] }];
    l.targetBank.targets = l.targetBank.targets.map((t) => ({ x: t.x, y: 23 }));
    const r = simulateLayout(l, DEFAULT_SETTINGS, { rounds: 2, seconds: 30 });
    expect(r.traps.length).toBeGreaterThan(0);
    expect(r.traps[0].x).toBeCloseTo(9.6, 0);
    expect(r.traps[0].y).toBeGreaterThan(17);
    expect(r.traps[0].y).toBeLessThan(19.5);
    const issues = simulationIssues(r);
    expect(issues.some((i) => i.code === 'simTrap' && i.level === 'warning' && i.at)).toBe(true);
  });

  it('finds an escape: a ramp that runs outside the cabinet', () => {
    const l = blankLayout();
    l.ramps = [{ path: [{ x: 6, y: 7 }, { x: 6, y: 9 }, { x: 4, y: 12 }, { x: 0.25, y: 15 }, { x: 0.25, y: 22 }, { x: 0.25, y: 30 }], width: 2.2 }];
    const r = simulateLayout(l, DEFAULT_SETTINGS, { rounds: 2, seconds: 30 });
    expect(r.relocations).toBeGreaterThan(0);
    expect(r.escapes.length).toBeGreaterThan(0);
    expect(hasErrors(simulationIssues(r))).toBe(true);
  });

  it('reports progress while running in chunks', () => {
    const sim = new LayoutSimulator(blankLayout(), DEFAULT_SETTINGS, { rounds: 2, seconds: 2 });
    const seen: number[] = [];
    while (!sim.done) {
      sim.run(100);
      seen.push(sim.progress);
    }
    expect(seen.length).toBeGreaterThan(5);
    expect(seen[0]).toBeGreaterThan(0);
    expect(seen[seen.length - 1]).toBe(1);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });
});
