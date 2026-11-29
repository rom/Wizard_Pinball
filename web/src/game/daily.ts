/**
 * Daily challenge: everyone gets the same table, difficulty and "twist" on a
 * given UTC date. The challenge is derived deterministically from the date, so
 * the server and every client agree without any coordination. Scores go to a
 * per-day high-score list named `daily-YYYY-MM-DD`.
 */
import { TABLES } from './tables';
import type { Difficulty, Settings } from './types';

export type TwistId = 'classic' | 'noSave' | 'quickMultiball' | 'twoBalls' | 'fiveBalls' | 'bigBonus';

export interface DailyChallenge {
  /** High-score list id, e.g. daily-2026-11-29. */
  id: string;
  date: string;
  tableId: string;
  difficulty: Difficulty;
  twist: TwistId;
  /** Settings the challenge enforces on top of the player's own settings. */
  overrides: Partial<Settings>;
}

export const TWISTS: TwistId[] = ['classic', 'noSave', 'quickMultiball', 'twoBalls', 'fiveBalls', 'bigBonus'];
const DAILY_DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'normal', 'hard', 'hard', 'superHard'];

function hash(s: string): number {
  // FNV-1a
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function utcDate(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function twistOverrides(twist: TwistId): Partial<Settings> {
  switch (twist) {
    case 'noSave':
      return { ballSaveOverride: -1 };
    case 'quickMultiball':
      return { multiball: true, multiballTrigger: 1, multiballBalls: 4 };
    case 'twoBalls':
      return { ballsPerGame: 2, extraBallScore: 300_000 };
    case 'fiveBalls':
      return { ballsPerGame: 5 };
    case 'bigBonus':
      return { targetBankBonus: 100_000, maxBonusMultiplier: 10 };
    default:
      return {};
  }
}

export function dailyFor(date = utcDate()): DailyChallenge {
  const h = hash(`wizard-pinball/${date}`);
  const builtIn = TABLES; // built-in tables only (custom tables live in one browser)
  const tableId = builtIn[h % builtIn.length].id;
  const difficulty = DAILY_DIFFICULTIES[(h >>> 8) % DAILY_DIFFICULTIES.length];
  const twist = TWISTS[(h >>> 16) % TWISTS.length];
  const overrides: Partial<Settings> = {
    // everyone plays under the same rules
    tableId,
    difficulty,
    players: 1,
    ballsPerGame: 3,
    ballSaveOverride: 0,
    multiball: true,
    multiballTrigger: 3,
    multiballBalls: 3,
    endOfBallBonus: true,
    targetBankBonus: 25_000,
    maxBonusMultiplier: 5,
    extraBallScore: 0,
    tiltPenalty: 'loseBall',
    plungerPower: 1,
    ...twistOverrides(twist),
  };
  return { id: `daily-${date}`, date, tableId, difficulty, twist, overrides };
}

/** Milliseconds until the next challenge (next UTC midnight). */
export function msUntilNextDaily(now = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return next - now.getTime();
}
