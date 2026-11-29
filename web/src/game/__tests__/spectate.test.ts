import { Vec2 } from 'planck';
import { describe, expect, it } from 'vitest';
import { FIXED_DT, PinballEngine } from '../engine';
import type { SoundName, TurnEnd } from '../engine';
import { DRAIN_Y } from '../geometry';
import { DEFAULT_SETTINGS } from '../settings';
import { FrameRecorder, Spectator, applyFrame, captureFrame, createPuppet } from '../spectate';
import type { Frame } from '../spectate';
import { TABLES } from '../tables';
import type { Settings } from '../types';

function makeEngine(over: Partial<Settings> = {}, tableIdx = 0) {
  const settings: Settings = { ...structuredClone(DEFAULT_SETTINGS), ballSaveOverride: -1, tableId: TABLES[tableIdx].id, ...over };
  const sounds: SoundName[] = [];
  const e = new PinballEngine(TABLES[tableIdx], settings, { sound: (n) => sounds.push(n) }, 7);
  return { e, settings, sounds };
}

const steps = (e: PinballEngine, seconds: number) => {
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) e.stepOnce();
};

function launch(e: PinballEngine) {
  e.setPlunger(true);
  steps(e, 0.8);
  e.setPlunger(false);
}

function drainAll(e: PinballEngine) {
  steps(e, 0.2);
  for (const b of e.balls) {
    b.body.setPosition(Vec2(9.6, DRAIN_Y - 1));
    b.body.setLinearVelocity(Vec2(0, 30));
    b.inShooter = false;
  }
  e.ballSaveUntil = 0;
  steps(e, 4);
}

describe('spectator frames', () => {
  it.each(TABLES.map((t, i) => [t.id, i] as const))('round-trips the visible table state (%s)', (_id, idx) => {
    const { e, settings } = makeEngine({}, idx);
    e.startGame(1);
    steps(e, 0.3);
    launch(e);
    steps(e, 1.5);
    e.setFlipper('left', true);
    steps(e, 0.1);
    // light / drop a few things so the discrete state is non-trivial
    e.lanes[0] = true;
    e.targetsDown[1] = true;
    if (e.standupLit[0]) e.standupLit[0][0] = true;
    e.award(5000, { x: 5, y: 10 }, '#fff');
    if (e.spinners[0]) e.spinners[0].angle = 1.234;

    const f = captureFrame(e);
    const json = JSON.stringify(f);
    expect(json.length).toBeLessThan(16 * 1024);
    const puppet = createPuppet(settings, f);
    applyFrame(puppet, JSON.parse(json) as Frame);

    expect(puppet.puppet).toBe(true);
    expect(puppet.layout.id).toBe(e.layout.id);
    const a = e.snapshot();
    const b = puppet.snapshot();
    for (const k of ['phase', 'score', 'ball', 'lanesLit', 'targetsDown', 'standupsLit', 'kickbackLit', 'multiball', 'ballsInPlay', 'missionIndex', 'message', 'messageParams', 'ballSave'] as const) {
      expect(b[k], k).toEqual(a[k]);
    }
    expect(b.spectating).toBe(true);
    expect(puppet.time).toBeCloseTo(e.time, 2);
    expect(puppet.balls).toHaveLength(e.balls.length);
    e.balls.forEach((ball, i) => {
      const p = ball.body.getPosition();
      const q = puppet.balls[i].body.getPosition();
      expect(q.x).toBeCloseTo(p.x, 2);
      expect(q.y).toBeCloseTo(p.y, 2);
      expect(puppet.balls[i].layer).toBe(ball.layer);
    });
    e.flippers.forEach((fl, i) => expect(puppet.flippers[i].body.getAngle()).toBeCloseTo(fl.body.getAngle(), 2));
    expect(puppet.plungerTopY()).toBeCloseTo(e.plungerTopY(), 2);
    e.spinners.forEach((s, i) => expect(puppet.spinners[i].angle).toBeCloseTo(s.angle, 2));
    e.toys.forEach((t, i) => {
      if (!t.body) return;
      expect(puppet.toys[i].body!.getPosition().x).toBeCloseTo(t.body.getPosition().x, 2);
      expect(puppet.toys[i].body!.getPosition().y).toBeCloseTo(t.body.getPosition().y, 2);
    });
    expect(puppet.popups.map((p) => p.text)).toEqual(e.popups.filter((p) => e.time - p.born < 1.5).map((p) => p.text));
  });

  it('interpolates ball positions between frames and removes drained balls', () => {
    const { e, settings } = makeEngine();
    e.startGame(1);
    steps(e, 0.3);
    launch(e);
    steps(e, 1);
    const f1 = captureFrame(e);
    steps(e, 1 / 15);
    const f2 = captureFrame(e);
    const puppet = createPuppet(settings, f1);
    applyFrame(puppet, f1, f2, 0.5);
    const mid = puppet.balls[0].body.getPosition();
    expect(mid.x).toBeCloseTo((f1.balls[0][1] + f2.balls[0][1]) / 2, 3);
    expect(mid.y).toBeCloseTo((f1.balls[0][2] + f2.balls[0][2]) / 2, 3);
    expect(puppet.time).toBeCloseTo((f1.t + f2.t) / 2, 3);
    applyFrame(puppet, { ...f2, balls: [] });
    expect(puppet.balls).toHaveLength(0);
  });

  it('records sounds once per frame and the spectator plays them', () => {
    const { e, settings } = makeEngine();
    const rec = new FrameRecorder(e);
    e.startGame(1);
    const f1 = rec.poll(0)!;
    expect(f1.snd.map((s) => s[0])).toContain('start');
    expect(rec.poll(10)).toBeNull(); // too soon
    steps(e, 0.3);
    launch(e);
    const f2 = rec.poll(100)!;
    expect(f2.snd.map((s) => s[0])).toContain('launch');
    expect(f2.snd.map((s) => s[0])).not.toContain('start');

    const played: string[] = [];
    const sp = new Spectator(settings, (n) => played.push(n));
    expect(sp.live).toBe(false);
    sp.push(f1);
    sp.push(f2);
    for (let i = 0; i < 120; i++) sp.tick(1 / 60);
    expect(played.filter((n) => n === 'start')).toHaveLength(1);
    expect(played).toContain('launch');
    expect(sp.engine.time).toBeCloseTo(f2.t, 1);
    expect(sp.engine.snapshot().score).toBe(e.score);
    rec.dispose();
    expect(e.soundTap).toBeNull();
  });

  it('rebuilds the puppet when frames come from another table', () => {
    const { e, settings } = makeEngine({}, 0);
    const sp = new Spectator(settings);
    let changed = 0;
    sp.onEngineChanged = () => changed++;
    const other = makeEngine({}, 1).e;
    other.startGame(1);
    sp.push(captureFrame(other));
    expect(changed).toBe(1);
    expect(sp.engine.layout.id).toBe(TABLES[1].id);
    void e;
  });
});

describe('turn-based engine', () => {
  it('waits after each ball, resumes on request and ends the game after the last ball', () => {
    const { e } = makeEngine({ ballsPerGame: 3 });
    const turns: TurnEnd[] = [];
    e.turnBased = true;
    e.onTurnEnd = (t) => turns.push(t);
    e.startGame(1);
    e.award(1000, null);
    drainAll(e);
    expect(e.phase).toBe('waiting');
    expect(e.balls).toHaveLength(0);
    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({ ballsPlayed: 1, done: false });
    expect(turns[0].score).toBe(e.score);
    expect(e.snapshot().ball).toBe(2);
    // nothing happens while waiting
    steps(e, 2);
    expect(e.phase).toBe('waiting');
    expect(e.balls).toHaveLength(0);
    e.resumeTurn();
    expect(e.phase).toBe('playing');
    steps(e, 0.1);
    expect(e.snapshot().ballInShooter).toBe(true);
    drainAll(e);
    e.resumeTurn();
    drainAll(e);
    expect(e.phase).toBe('gameOver');
    expect(turns.map((t) => [t.ballsPlayed, t.done])).toEqual([
      [1, false],
      [2, false],
      [3, true],
    ]);
  });

  it('an extra ball is shot again within the same turn', () => {
    const { e } = makeEngine({ ballsPerGame: 2 });
    const turns: TurnEnd[] = [];
    e.turnBased = true;
    e.onTurnEnd = (t) => turns.push(t);
    e.startGame(1);
    e.extraBalls = 1;
    drainAll(e);
    expect(e.phase).toBe('playing');
    expect(turns).toHaveLength(0);
    drainAll(e);
    expect(e.phase).toBe('waiting');
    expect(turns).toHaveLength(1);
  });

  it('waitForTurn parks a freshly started game until resumeTurn', () => {
    const { e } = makeEngine();
    e.turnBased = true;
    e.startGame(1);
    e.waitForTurn();
    expect(e.phase).toBe('waiting');
    expect(e.balls).toHaveLength(0);
    expect(e.snapshot().ball).toBe(1);
    e.resumeTurn();
    expect(e.phase).toBe('playing');
    expect(e.balls).toHaveLength(1);
  });

  it('is off by default (normal single-player flow unchanged)', () => {
    const { e } = makeEngine({ ballsPerGame: 2 });
    e.startGame(1);
    drainAll(e);
    expect(e.phase).toBe('playing');
    expect(e.ballNumber).toBe(2);
  });
});
