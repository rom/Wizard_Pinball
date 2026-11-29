import { describe, expect, it } from 'vitest';
import { BASE_POINTS, FIXED_DT, PinballEngine } from '../engine';
import type { Ball, SoundName } from '../engine';
import { BALL_R, DRAIN_Y, OUTER_RIGHT, PF_LEFT, PF_RIGHT, TABLE_H, archY } from '../geometry';
import { DEFAULT_SETTINGS, DIFFICULTIES } from '../settings';
import { TABLES } from '../tables';
import type { CaptiveToyDef, Settings } from '../types';
import { Vec2 } from 'planck';

function makeEngine(over: Partial<Settings> = {}, tableIdx = 0, seed = 1) {
  const sounds: SoundName[] = [];
  let gameOverScore: number[] | null = null;
  const settings: Settings = { ...structuredClone(DEFAULT_SETTINGS), ballSaveOverride: -1, ...over };
  const e = new PinballEngine(TABLES[tableIdx], settings, { sound: (n) => sounds.push(n), gameOver: (s) => (gameOverScore = s) }, seed);
  return { e, sounds, gameOver: () => gameOverScore };
}

const steps = (e: PinballEngine, seconds: number) => {
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) e.stepOnce();
};

function launch(e: PinballEngine, hold = 0.8) {
  e.setPlunger(true);
  steps(e, hold);
  e.setPlunger(false);
}

/** Put the (only) ball somewhere with a velocity. */
function place(ball: Ball, x: number, y: number, vx = 0, vy = 0) {
  ball.body.setPosition(Vec2(x, y));
  ball.body.setLinearVelocity(Vec2(vx, vy));
  ball.inShooter = x > PF_RIGHT;
  ball.trail = [];
}

describe('game flow', () => {
  it('starts a game with a ball resting on the plunger', () => {
    const { e } = makeEngine();
    expect(e.phase).toBe('attract');
    e.startGame();
    expect(e.phase).toBe('playing');
    expect(e.ballNumber).toBe(1);
    steps(e, 1);
    expect(e.balls).toHaveLength(1);
    const p = e.balls[0].body.getPosition();
    expect(p.x).toBeGreaterThan(PF_RIGHT);
    expect(e.snapshot().ballInShooter).toBe(true);
  });

  it('launches the ball through the shooter lane into the playfield', () => {
    const { e } = makeEngine();
    e.startGame();
    steps(e, 0.3);
    launch(e, 0.8);
    let entered = false;
    for (let i = 0; i < 240 * 3; i++) {
      e.stepOnce();
      const b = e.balls[0];
      if (b && b.body.getPosition().x < PF_RIGHT - 1) entered = true;
    }
    expect(entered).toBe(true);
  });

  it('a weak plunge falls back to the plunger and can be relaunched', () => {
    const { e } = makeEngine();
    e.startGame();
    steps(e, 0.3);
    launch(e, 0.05);
    steps(e, 2);
    expect(e.balls[0].inShooter).toBe(true);
    expect(e.ballsDrained).toBe(0);
    launch(e, 1);
    steps(e, 1.5);
    expect(e.balls[0]?.inShooter ?? false).toBe(false);
  });

  it('operates both flippers independently', () => {
    const { e } = makeEngine();
    e.startGame();
    const [L, R] = e.flippers;
    const l0 = L.body.getAngle();
    const r0 = R.body.getAngle();
    e.setFlipper('left', true);
    steps(e, 0.1);
    expect(L.body.getAngle()).toBeCloseTo(L.geom.upAngle, 3);
    expect(R.body.getAngle()).toBeCloseTo(r0, 5);
    e.setFlipper('left', false);
    e.setFlipper('right', true);
    steps(e, 0.15);
    expect(L.body.getAngle()).toBeCloseTo(l0, 3);
    expect(R.body.getAngle()).toBeCloseTo(R.geom.upAngle, 3);
  });

  it('a moving flipper transfers momentum to the ball', () => {
    const { e } = makeEngine();
    e.startGame();
    const ball = e.balls[0];
    const f = e.flippers[0];
    // rest ball on the left flipper, near the tip
    const a = f.body.getAngle();
    const px = f.geom.pivot.x + Math.cos(a) * 2.2 - Math.sin(a) * -(BALL_R + 0.45);
    const py = f.geom.pivot.y + Math.sin(a) * 2.2 + Math.cos(a) * -(BALL_R + 0.45);
    place(ball, px, py - 0.05);
    steps(e, 0.05);
    e.setFlipper('left', true);
    let maxUp = 0;
    for (let i = 0; i < 48; i++) {
      e.stepOnce();
      maxUp = Math.max(maxUp, -ball.body.getLinearVelocity().y);
    }
    expect(maxUp).toBeGreaterThan(60);
  });

  it('counts each drained ball exactly once and ends after the last ball', () => {
    const { e, gameOver } = makeEngine({ ballsPerGame: 3, endOfBallBonus: true });
    e.startGame();
    for (let n = 1; n <= 3; n++) {
      expect(e.ballNumber).toBe(n);
      steps(e, 0.2);
      const ball = e.balls[0];
      place(ball, 9.6, DRAIN_Y - 2, 0, 40);
      e.ballSaveUntil = 0;
      steps(e, 0.6);
      expect(e.ballsDrained).toBe(n);
      expect(e.phase === 'bonus' || e.phase === 'gameOver').toBe(true);
      steps(e, 3.2); // bonus count
      expect(e.ballsDrained).toBe(n); // still counted once
    }
    expect(e.phase).toBe('gameOver');
    expect(gameOver()).toEqual([e.score]);
    expect(e.balls).toHaveLength(0);
  });

  it('restarts cleanly after game over', () => {
    const { e } = makeEngine({ ballsPerGame: 1 });
    e.startGame();
    e.award(5000, null);
    steps(e, 0.2);
    place(e.balls[0], 9.6, DRAIN_Y - 1, 0, 30);
    steps(e, 4);
    expect(e.phase).toBe('gameOver');
    e.startGame();
    expect(e.score).toBe(0);
    expect(e.ballNumber).toBe(1);
    expect(e.ballsDrained).toBe(0);
    expect(e.phase).toBe('playing');
    steps(e, 0.5);
    expect(e.balls).toHaveLength(1);
    expect(e.targetsDown.every((d) => !d)).toBe(true);
  });

  it('ball save returns a drained ball without using up a ball', () => {
    const { e } = makeEngine({ ballSaveOverride: 10 });
    e.startGame();
    steps(e, 0.2);
    launch(e, 0.8);
    steps(e, 1.5);
    expect(e.ballSaveActive).toBe(true);
    const ball = e.balls.find((b) => !b.inShooter)!;
    place(ball, 9.6, DRAIN_Y - 1, 0, 30);
    steps(e, 0.3);
    expect(e.ballsSaved).toBe(1);
    expect(e.ballNumber).toBe(1);
    expect(e.phase).toBe('playing');
    steps(e, 2);
    expect(e.balls.length).toBeGreaterThanOrEqual(1);
  });

  it('tilt with "endGame" penalty ends the game', () => {
    const { e } = makeEngine({ tiltPenalty: 'endGame', ballsPerGame: 3 });
    e.startGame();
    steps(e, 0.2);
    launch(e, 0.8);
    steps(e, 1.5);
    for (let i = 0; i < 12 && !e.tilted; i++) e.nudge('up');
    expect(e.tilted).toBe(true);
    for (const b of e.balls) place(b, 9.6, DRAIN_Y - 1, 0, 30);
    steps(e, 4);
    expect(e.phase).toBe('gameOver');
  });
});

describe('scoring', () => {
  it('pop bumpers award points and kick the ball away', () => {
    const { e } = makeEngine();
    e.startGame();
    steps(e, 0.2);
    const b = e.layout.bumpers[0];
    place(e.balls[0], b.x, b.y - b.r - BALL_R - 0.6, 0, 30);
    steps(e, 0.1);
    expect(e.score).toBe(BASE_POINTS.bumper);
    expect(e.balls[0].body.getLinearVelocity().y).toBeLessThan(-10);
  });

  it('drop targets score, and completing the bank awards the bank bonus', () => {
    const { e } = makeEngine({ targetBankBonus: 25000 });
    e.startGame();
    steps(e, 0.2);
    const t = e.layout.targetBank.targets;
    for (let i = 0; i < 3; i++) {
      place(e.balls[0], t[i].x, t[i].y + 1.4, 0, -45);
      steps(e, 0.08);
      expect(e.targetsDown[i]).toBe(true);
    }
    expect(e.score).toBeGreaterThanOrEqual(3 * BASE_POINTS.target + 25000);
    expect(e.bankCompletions).toBe(1);
    expect(e.multiballProgress).toBe(1);
  });

  it('top rollover lanes light, award points and raise the bonus multiplier when complete', () => {
    const { e } = makeEngine();
    e.startGame();
    steps(e, 0.2);
    const tl = e.layout.topLanes;
    tl.xs.forEach((x, i) => {
      place(e.balls[0], x, tl.y - 0.2, 0, 15);
      steps(e, 0.25);
      if (i < tl.xs.length - 1) expect(e.lanes[i]).toBe(true);
    });
    expect(e.bonusMultiplier).toBe(2);
    expect(e.score).toBeGreaterThanOrEqual(tl.xs.length * BASE_POINTS.lane + BASE_POINTS.allLanes);
  });

  it('return lanes and outlanes award points', () => {
    const { e } = makeEngine();
    e.startGame();
    steps(e, 0.2);
    const inl = e.lower.zones.find((z) => z.id === 'inlane-left')!;
    place(e.balls[0], inl.at.x, inl.at.y - 1, 0, 10);
    steps(e, 0.15);
    expect(e.score).toBe(BASE_POINTS.inlane);
    const out = e.lower.zones.find((z) => z.id === 'outlane-right')!;
    place(e.balls[0], out.at.x, out.at.y - 1, 0, 10);
    steps(e, 0.15);
    expect(e.score).toBe(BASE_POINTS.inlane + BASE_POINTS.outlane);
  });

  it('a ramp shot is completed and scores', () => {
    const { e } = makeEngine();
    e.startGame();
    steps(e, 0.2);
    const r = e.rampRails[0];
    const p0 = r.center[0];
    const p1 = r.center[3];
    const d = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    place(e.balls[0], p0.x - ((p1.x - p0.x) / d) * 0.8, p0.y - ((p1.y - p0.y) / d) * 0.8, ((p1.x - p0.x) / d) * 110, ((p1.y - p0.y) / d) * 110);
    let sawRamp = false;
    for (let i = 0; i < 240 * 3; i++) {
      e.stepOnce();
      if (e.balls[0]?.layer === 'ramp') sawRamp = true;
    }
    expect(sawRamp).toBe(true);
    expect(e.score).toBeGreaterThanOrEqual(BASE_POINTS.ramp);
    expect(e.balls[0]?.layer ?? 'floor').toBe('floor');
  });

  it('difficulty multiplies scores', () => {
    const easy = makeEngine({ difficulty: 'superEasy' }).e;
    const insane = makeEngine({ difficulty: 'insane' }).e;
    easy.startGame();
    insane.startGame();
    expect(easy.award(1000, null)).toBe(500);
    expect(insane.award(1000, null)).toBe(2000);
  });

  it('multiball starts after the configured number of qualifying shots and doubles scoring', () => {
    const { e } = makeEngine({ multiballTrigger: 1, multiballBalls: 3 });
    e.startGame();
    steps(e, 0.2);
    launch(e, 0.8);
    steps(e, 1.5);
    const t = e.layout.targetBank.targets;
    const ball = e.balls[0];
    for (let i = 0; i < 3; i++) {
      place(ball, t[i].x, t[i].y + 1.4, 0, -45);
      steps(e, 0.08);
    }
    expect(e.multiballActive).toBe(true);
    steps(e, 6);
    expect(e.ballsInPlay).toBeGreaterThanOrEqual(2);
    expect(e.award(1000, null)).toBe(2000);
  });
});

describe('pause', () => {
  it('freezes play and resumes without a physics jump', () => {
    const { e } = makeEngine();
    e.startGame();
    steps(e, 0.2);
    launch(e, 0.9);
    steps(e, 0.6);
    const ball = e.balls[0];
    e.update(0.013);
    e.setPaused(true);
    const before = { ...ball.body.getPosition() };
    const t0 = e.time;
    for (let i = 0; i < 100; i++) e.update(1 / 60);
    e.update(30); // a huge gap (tab in background)
    expect(e.time).toBe(t0);
    expect(ball.body.getPosition().x).toBe(before.x);
    expect(ball.body.getPosition().y).toBe(before.y);
    e.setPaused(false);
    const v = ball.body.getLinearVelocity();
    e.update(1 / 60);
    const after = ball.body.getPosition();
    const moved = Math.hypot(after.x - before.x, after.y - before.y);
    // Only one frame of motion (no accumulated time)
    expect(moved).toBeLessThan(Math.hypot(v.x, v.y) / 60 + 0.5);
    expect(e.time - t0).toBeLessThan(1 / 60 + FIXED_DT);
  });

  it('a long frame is clamped rather than simulated in one jump', () => {
    const { e } = makeEngine();
    e.startGame();
    const t0 = e.time;
    e.update(5);
    expect(e.time - t0).toBeLessThanOrEqual(12 * FIXED_DT + 1e-9);
  });
});

describe('collision robustness', () => {
  it('very fast balls do not pass through walls', () => {
    const { e } = makeEngine();
    e.startGame();
    steps(e, 0.1);
    const ball = e.balls[0];
    for (const [vx, vy] of [
      [-260, 0],
      [0, -260],
      [180, -180],
      [-180, -180],
    ]) {
      place(ball, 9.6, 20, vx, vy);
      for (let i = 0; i < 240; i++) {
        e.stepOnce();
        const p = ball.body.getPosition();
        expect(p.x).toBeGreaterThan(PF_LEFT - 0.05);
        expect(p.x).toBeLessThan(OUTER_RIGHT + 0.05);
        expect(p.y).toBeGreaterThan(archY(p.x) - 0.1);
        if (!ball.alive) break;
      }
    }
    expect(e.relocations).toBe(0);
  });

  it('a fast ball cannot tunnel through a raised flipper', () => {
    const { e } = makeEngine();
    e.startGame();
    steps(e, 0.1);
    e.setFlipper('left', true);
    steps(e, 0.1);
    const f = e.flippers[0];
    const a = f.body.getAngle();
    const mid = { x: f.geom.pivot.x + Math.cos(a) * 1.6, y: f.geom.pivot.y + Math.sin(a) * 1.6 };
    const ball = e.balls[0];
    place(ball, mid.x, mid.y - 4, 0, 250);
    for (let i = 0; i < 30; i++) e.stepOnce();
    // ball must have bounced off and still be above the flipper line
    const p = ball.body.getPosition();
    const side = (p.x - f.geom.pivot.x) * Math.sin(a) - (p.y - f.geom.pivot.y) * Math.cos(a);
    expect(side).toBeGreaterThan(0);
  });
});

describe('stress: ball stays on the table', () => {
  for (const table of TABLES) {
    for (const diff of ['superEasy', 'normal', 'insane'] as const) {
      it(`${table.name} / ${diff}`, () => {
        const idx = TABLES.indexOf(table);
        const { e } = makeEngine({ difficulty: diff, ballsPerGame: 3, multiballTrigger: 2, ballSaveOverride: 0 }, idx, idx * 13 + DIFFICULTIES.indexOf(diff));
        e.startGame();
        let rnd = idx * 7 + 3;
        const r = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
        let time = 0;
        const drainedAt: number[] = [];
        while (time < 240 && e.phase !== 'gameOver') {
          // random but plausible play: launch when in shooter, flip when ball near flippers
          const hud = e.snapshot();
          if (hud.ballInShooter && !e.plungerHeld && r() < 0.02) e.setPlunger(true);
          if (e.plungerHeld && r() < 0.02) e.setPlunger(false);
          const low = e.balls.some((b) => b.body.getPosition().y > 31 && !b.inShooter);
          e.setFlipper('left', low && r() < 0.6);
          e.setFlipper('right', low && r() < 0.6);
          const before = e.ballsDrained;
          for (let i = 0; i < 4; i++) e.stepOnce();
          if (e.ballsDrained !== before) drainedAt.push(e.time);
          time += 4 * FIXED_DT;
          for (const b of e.balls) {
            const p = b.body.getPosition();
            expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
            expect(p.x).toBeGreaterThan(PF_LEFT - 0.1);
            expect(p.x).toBeLessThan(OUTER_RIGHT + 0.1);
            expect(p.y).toBeLessThan(TABLE_H);
            if (b.layer === 'floor') expect(p.y).toBeGreaterThan(archY(p.x) - 0.15);
          }
        }
        expect(e.relocations).toBe(0);
        expect(e.score).toBeGreaterThan(0);
      });
    }
  }
});

describe('new playfield features', () => {
  const idx = (id: string) => TABLES.findIndex((t) => t.id === id);

  it("Dragon's Keep has four independently driven flippers", () => {
    const { e } = makeEngine({}, idx('dragons-keep'));
    e.startGame();
    expect(e.flippers).toHaveLength(4);
    e.setFlipper('left', true);
    steps(e, 0.1);
    for (const f of e.flippers) {
      if (f.geom.side === 'left') expect(f.body.getAngle()).toBeCloseTo(f.geom.upAngle, 3);
      else expect(f.body.getAngle()).toBeCloseTo(f.geom.restAngle, 3);
    }
  });

  it('stand-up targets light, score and complete as a group', () => {
    const { e } = makeEngine({}, idx('dragons-keep'));
    e.startGame();
    steps(e, 0.2);
    const g = e.standups[0];
    const n = { x: Math.sin(g.angle), y: Math.cos(g.angle) };
    g.targets.forEach((t, i) => {
      place(e.balls[0], t.x + n.x * 1.3, t.y + n.y * 1.3, -n.x * 40, -n.y * 40);
      steps(e, 0.1);
      expect(e.standupLit[0][i] || e.snapshot().standupsLit.split('|')[0] === '000').toBe(true);
    });
    expect(e.score).toBeGreaterThanOrEqual(3 * BASE_POINTS.standup + BASE_POINTS.standupGroup);
    steps(e, 1.2);
    expect(e.standupLit[0].every((l) => !l)).toBe(true); // group resets
  });

  it('a ball rolling through a spinner spins it and scores per revolution', () => {
    const { e } = makeEngine({}, idx('clockwork-observatory'));
    e.startGame();
    steps(e, 0.2);
    const sp = e.spinners[0];
    place(e.balls[0], sp.def.x, sp.def.y + 1.5, 0, -70);
    steps(e, 2.5);
    expect(sp.revs).toBeGreaterThan(3);
    expect(e.score).toBeGreaterThanOrEqual(sp.revs * BASE_POINTS.spinner);
    // with no new pass it slows down and settles hanging straight down
    for (const b of e.balls) b.body.setPosition(Vec2(9.6, 20));
    sp.w = 20;
    steps(e, 4);
    expect(sp.w).toBe(0);
    expect(Math.abs(Math.sin(sp.angle))).toBeLessThan(1e-9);
  });

  it('the captive ball is knocked up its channel and scores', () => {
    const { e } = makeEngine({}, idx('clockwork-observatory'));
    e.startGame();
    steps(e, 0.2);
    const toy = e.toys.find((t) => t.def.kind === 'captive')!;
    const d = toy.def as CaptiveToyDef;
    place(e.balls[0], d.x, d.y + 2.2, 0, -150);
    steps(e, 1.2);
    expect(e.captiveHits).toBe(1);
    expect(e.score).toBeGreaterThanOrEqual(BASE_POINTS.captive);
    // captive ball returns to rest and never leaves its channel
    steps(e, 2);
    const p = toy.body!.getPosition();
    expect(Math.abs(p.x - d.x)).toBeLessThan(0.05);
    expect(p.y).toBeGreaterThan(d.y - d.travel - 0.1);
    expect(p.y).toBeLessThan(d.y + 0.1);
  });

  it('the vortex disc pushes the ball sideways and scores on entry', () => {
    const { e } = makeEngine({}, idx('clockwork-observatory'));
    e.startGame();
    steps(e, 0.2);
    const d = e.toys.find((t) => t.def.kind === 'vortex')!.def;
    place(e.balls[0], d.x, d.y - 2.2, 0, 8);
    steps(e, 0.35);
    expect(e.score).toBeGreaterThanOrEqual(BASE_POINTS.vortex);
    expect(Math.abs(e.balls[0].body.getLinearVelocity().x)).toBeGreaterThan(1);
  });

  it('the bash toy patrols, takes hits and is defeated', () => {
    const { e } = makeEngine({}, idx('dragons-keep'));
    e.startGame();
    steps(e, 0.2);
    const toy = e.toys.find((t) => t.def.kind === 'bash')!;
    const x0 = toy.body!.getPosition().x;
    steps(e, 0.5);
    expect(Math.abs(toy.body!.getPosition().x - x0)).toBeGreaterThan(0.3);
    const need = (toy.def as { hitsToDefeat: number }).hitsToDefeat;
    for (let i = 0; i < need; i++) {
      const p = toy.body!.getPosition();
      place(e.balls[0], p.x, p.y + 2.2, 0, -45);
      steps(e, 0.4);
    }
    expect(e.toysDefeated).toBe(1);
    expect(e.score).toBeGreaterThanOrEqual(need * BASE_POINTS.toyHit + BASE_POINTS.toyDefeat);
  });

  it('ball lock: qualifying shots light the lock, locked balls start multiball', () => {
    const { e } = makeEngine({ multiballBalls: 3 }, idx('arcane-carnival'));
    e.startGame();
    steps(e, 0.2);
    launch(e, 0.8);
    steps(e, 1.5);
    const saucer = e.layout.saucers[e.layout.lock!.saucer];
    const g = e.standups[0];
    const n = { x: Math.sin(g.angle), y: Math.cos(g.angle) };
    for (let lock = 1; lock <= 2; lock++) {
      // complete a stand-up group to light the lock
      const ball = e.balls.find((b) => !b.inShooter) ?? e.balls[0];
      for (const t of g.targets) {
        place(ball, t.x + n.x * 1.3, t.y + n.y * 1.3, -n.x * 40, -n.y * 40);
        steps(e, 0.1);
      }
      expect(e.lockLit).toBe(true);
      steps(e, 1.2); // group resets
      place(ball, saucer.x, saucer.y - 0.3, 0, 5);
      steps(e, 0.2);
      expect(e.lockLit).toBe(false);
      if (lock === 1) {
        expect(e.locks).toBe(1);
        expect(e.multiballActive).toBe(false);
        // a replacement ball is served and launched
        steps(e, 3);
        expect(e.balls.some((b) => !b.inShooter)).toBe(true);
      }
    }
    expect(e.multiballActive).toBe(true);
    let maxOnTable = 0;
    for (let i = 0; i < 240 * 6; i++) {
      e.stepOnce();
      maxOnTable = Math.max(maxOnTable, e.balls.length);
    }
    expect(maxOnTable).toBe(3);
  });
});

describe('multi-player (alternating turns)', () => {
  /** Drain the current player's ball and run through the bonus count. */
  function drainTurn(e: PinballEngine) {
    steps(e, 0.2);
    for (const b of e.balls) place(b, 9.6, DRAIN_Y - 1, 0, 30);
    e.ballSaveUntil = 0;
    steps(e, 4);
  }

  it('two players alternate turns ball by ball and the game ends after both play every ball', () => {
    const { e, gameOver } = makeEngine({ ballsPerGame: 3, players: 2 });
    e.startGame();
    const order: string[] = [];
    while (e.phase !== 'gameOver' && order.length < 20) {
      order.push(`P${e.currentPlayer + 1}B${e.ballNumber}`);
      e.award(1000 * (e.currentPlayer + 1), null);
      drainTurn(e);
    }
    expect(order).toEqual(['P1B1', 'P2B1', 'P1B2', 'P2B2', 'P1B3', 'P2B3']);
    expect(e.ballsDrained).toBe(6);
    const scores = gameOver()!;
    expect(scores).toHaveLength(2);
    // each player keeps their own score
    expect(scores[1]).toBeGreaterThan(scores[0]);
    expect(scores[0]).toBeGreaterThanOrEqual(3000);
    expect(scores[1]).toBeGreaterThanOrEqual(6000);
  });

  it('each player keeps their own table progress between turns', () => {
    const { e } = makeEngine({ players: 2 });
    e.startGame();
    steps(e, 0.2);
    const t = e.layout.targetBank.targets;
    // player 1 knocks down one drop target and lights a lane
    place(e.balls[0], t[0].x, t[0].y + 1.4, 0, -45);
    steps(e, 0.1);
    expect(e.targetsDown[0]).toBe(true);
    e.lanes[0] = true;
    drainTurn(e);
    // player 2 starts with a fresh table
    expect(e.currentPlayer).toBe(1);
    expect(e.targetsDown.some(Boolean)).toBe(false);
    expect(e.lanes.some(Boolean)).toBe(false);
    expect(e.score).toBe(0);
    expect(e.targetBodies.every((b) => b.isActive())).toBe(true);
    drainTurn(e);
    // player 1's progress comes back, including the dropped target
    expect(e.currentPlayer).toBe(0);
    expect(e.targetsDown[0]).toBe(true);
    expect(e.lanes[0]).toBe(true);
    steps(e, 0.05);
    expect(e.targetBodies[0].isActive()).toBe(false);
  });

  it('an extra ball is shot again by the same player before the turn passes', () => {
    const { e } = makeEngine({ players: 2, extraBallScore: 10000 });
    e.startGame();
    steps(e, 0.2);
    e.award(20000, null);
    expect(e.extraBalls).toBe(1);
    drainTurn(e);
    expect(e.currentPlayer).toBe(0);
    expect(e.ballNumber).toBe(1);
    drainTurn(e);
    expect(e.currentPlayer).toBe(1);
    expect(e.ballNumber).toBe(1);
  });

  it('a tilt with the "end game" penalty only ends that player\'s game', () => {
    const { e } = makeEngine({ players: 2, ballsPerGame: 2, tiltPenalty: 'endGame' });
    e.startGame();
    steps(e, 0.2);
    launch(e, 0.8);
    steps(e, 1.5);
    for (let i = 0; i < 12 && !e.tilted; i++) e.nudge('up');
    expect(e.tilted).toBe(true);
    drainTurn(e);
    expect(e.phase).toBe('playing');
    expect(e.currentPlayer).toBe(1);
    drainTurn(e); // P2 ball 1
    expect(e.currentPlayer).toBe(1); // P1 is out, P2 continues
    expect(e.ballNumber).toBe(2);
    drainTurn(e);
    expect(e.phase).toBe('gameOver');
  });

  it('restarting resets every player', () => {
    const { e } = makeEngine({ players: 2 });
    e.startGame();
    e.award(5000, null);
    drainTurn(e);
    e.startGame();
    expect(e.currentPlayer).toBe(0);
    expect(e.scores).toEqual([0, 0]);
    expect(e.snapshot().playerCount).toBe(2);
  });
});

describe('attract mode demo', () => {
  it('is silent, never ends the game and does not leak into a real game', () => {
    const { e, sounds, gameOver } = makeEngine({ ballsPerGame: 1 });
    e.startDemo();
    expect(e.demo).toBe(true);
    expect(e.snapshot().demo).toBe(true);
    for (let round = 0; round < 3; round++) {
      steps(e, 0.2);
      for (const b of e.balls) place(b, 9.6, DRAIN_Y - 1, 0, 30);
      e.ballSaveUntil = 0;
      steps(e, 4);
      expect(e.phase).toBe('playing'); // a new ball is served instead of game over
      expect(e.balls.length).toBeGreaterThan(0);
    }
    expect(gameOver()).toBeNull();
    expect(sounds).toHaveLength(0);
    e.award(5000, null);
    e.startGame();
    expect(e.demo).toBe(false);
    expect(e.score).toBe(0);
    expect(e.ballsDrained).toBe(0);
  });
});

describe('missions and Wizard Mode', () => {
  it('builds a mission ladder for every table that ends with a multiball', async () => {
    const { buildMissions } = await import('../engine');
    for (const t of TABLES) {
      const m = buildMissions(t, true);
      expect(m.length, t.id).toBeGreaterThanOrEqual(4);
      expect(m[0].kind).toBe('bumpers');
      expect(m[m.length - 1].kind).toBe('multiball');
    }
  });

  it('completing every mission starts Wizard Mode with triple scoring', () => {
    const { e, sounds } = makeEngine();
    e.startGame();
    steps(e, 0.5);
    const eng = e as unknown as { missions: { kind: string; target: number }[]; missionEvent(k: string, n?: number): void; wizardActive: boolean };
    const before = e.score;
    for (const m of [...eng.missions]) eng.missionEvent(m.kind, m.target);
    expect(e.score).toBeGreaterThan(before);
    expect(eng.wizardActive).toBe(true);
    expect(sounds).toContain('wizard');
    const snap = e.snapshot();
    expect(snap.wizard).toBe(true);
    expect(e.gameStats.missions).toBe(eng.missions.length);
    expect(e.gameStats.wizardModes).toBe(1);
  });
});
