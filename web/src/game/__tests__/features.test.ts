import { describe, expect, it } from 'vitest';
import { dailyFor, msUntilNextDaily } from '../daily';
import { emptyGameStats } from '../engine';
import { applyGame, emptyProfile } from '../stats';
import type { GameSummary } from '../stats';
import { getTable } from '../tables';
import { en } from '../../i18n/en';
import { sv } from '../../i18n/sv';
import { fmt, setLang, t } from '../../i18n';
import { ACHIEVEMENTS } from '../stats';

const game = (over: Partial<GameSummary> = {}): GameSummary => ({
  tableId: 'wizards-tower',
  difficulty: 'normal',
  scores: [100_000],
  stats: emptyGameStats(),
  durationSec: 120,
  ballsPerGame: 3,
  mode: 'solo',
  ...over,
});

describe('stats & achievements', () => {
  it('records a game and unlocks first-game achievements once', () => {
    const r1 = applyGame(emptyProfile(), game());
    expect(r1.profile.gamesPlayed).toBe(1);
    expect(r1.profile.bestScore).toBe(100_000);
    expect(r1.unlocked).toContain('first_game');
    const r2 = applyGame(r1.profile, game({ scores: [1_200_000] }));
    expect(r2.unlocked).toContain('score_1m');
    expect(r2.unlocked).toContain('score_250k');
    expect(r2.unlocked).not.toContain('first_game');
    expect(r2.profile.totalScore).toBe(1_300_000);
  });

  it('adds up per-game stats and unlocks stat achievements', () => {
    const stats = { ...emptyGameStats(), bumpers: 120, jackpots: 2, multiballs: 1, balls: 3 };
    const r = applyGame(emptyProfile(), game({ stats }));
    expect(r.profile.totals.bumpers).toBe(120);
    expect(r.unlocked).toEqual(expect.arrayContaining(['bumpers_100', 'jackpot', 'multiball', 'steady']));
  });

  it('every achievement has an English and Swedish title and description', () => {
    for (const a of ACHIEVEMENTS) {
      for (const k of [`ach.${a.id}`, `ach.${a.id}.desc`]) {
        expect((en as Record<string, string>)[k], k).toBeTruthy();
        expect((sv as Record<string, string>)[k], k).toBeTruthy();
      }
    }
  });
});

describe('daily challenge', () => {
  it('is deterministic per date and uses a real table', () => {
    const a = dailyFor('2026-11-29');
    expect(dailyFor('2026-11-29')).toEqual(a);
    expect(a.id).toBe('daily-2026-11-29');
    expect(getTable(a.tableId).id).toBe(a.tableId);
    expect(a.overrides.players).toBe(1);
    // different days give different challenges at least sometimes
    const ids = new Set(Array.from({ length: 14 }, (_, i) => JSON.stringify(dailyFor(`2026-12-${String(i + 1).padStart(2, '0')}`).overrides)));
    expect(ids.size).toBeGreaterThan(3);
  });

  it('counts down to the next UTC midnight', () => {
    expect(msUntilNextDaily(new Date('2026-11-29T23:00:00Z'))).toBe(3600_000);
  });
});

describe('i18n', () => {
  it('Swedish has every English key', () => {
    const missing = Object.keys(en).filter((k) => !(k in sv));
    expect(missing).toEqual([]);
  });

  it('keeps the same {placeholders} in every translation', () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    const bad = Object.entries(en).filter(([k, v]) => ph(v) !== ph((sv as Record<string, string>)[k] ?? ''));
    expect(bad.map(([k]) => k)).toEqual([]);
  });

  it('translates and formats numbers per language', () => {
    setLang('sv');
    expect(t('common.close')).toBe((sv as Record<string, string>)['common.close']);
    expect(fmt(1234567).replace(/\s/g, ' ')).toBe('1 234 567');
    setLang('en');
    expect(fmt(1234567)).toBe('1,234,567');
  });
});
