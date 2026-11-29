/**
 * Lifetime stats and achievements, stored on this device (localStorage).
 * `recordGame` is called once per finished game and returns the achievements
 * that were unlocked by it.
 */
import type { GameStats } from './engine';
import { emptyGameStats } from './engine';
import { TABLES } from './tables';
import type { Difficulty } from './types';

export type GameMode = 'solo' | 'local' | 'online' | 'daily';

export interface GameSummary {
  tableId: string;
  difficulty: Difficulty;
  /** All players' scores (local multi-player) – the device's best counts. */
  scores: number[];
  stats: GameStats;
  durationSec: number;
  ballsPerGame: number;
  mode: GameMode;
  /** Online matches: did this device's player win? */
  onlineWin?: boolean;
  /** The table is a custom (editor-made) table. */
  custom?: boolean;
}

export interface Profile {
  gamesPlayed: number;
  playTimeSec: number;
  bestScore: number;
  totalScore: number;
  gamesByTable: Record<string, number>;
  totals: GameStats;
  dailyPlayed: number;
  onlineMatches: number;
  onlineWins: number;
  unlocked: Record<string, string>; // achievement id -> ISO date
}

export interface Achievement {
  id: string;
  icon: string;
  /** Unlocked by this game (with the updated profile)? */
  check(game: GameSummary, p: Profile): boolean;
}

const premiumIds = TABLES.filter((t) => t.tier === 'premium').map((t) => t.id);
const best = (g: GameSummary) => Math.max(0, ...g.scores);

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_game', icon: '🎈', check: (_, p) => p.gamesPlayed >= 1 },
  { id: 'score_250k', icon: '🥉', check: (g) => best(g) >= 250_000 },
  { id: 'score_1m', icon: '🥈', check: (g) => best(g) >= 1_000_000 },
  { id: 'score_5m', icon: '🥇', check: (g) => best(g) >= 5_000_000 },
  { id: 'bumpers_100', icon: '💥', check: (g) => g.stats.bumpers >= 100 },
  { id: 'ramps_10', icon: '🛤️', check: (g) => g.stats.ramps >= 10 },
  { id: 'spins_200', icon: '🌀', check: (g) => g.stats.spins >= 200 },
  { id: 'multiball', icon: '🎱', check: (g) => g.stats.multiballs >= 1 },
  { id: 'jackpot', icon: '💰', check: (g) => g.stats.jackpots >= 1 },
  { id: 'lock', icon: '🔒', check: (g) => g.stats.locks >= 1 },
  { id: 'mission', icon: '📜', check: (g) => g.stats.missions >= 1 },
  { id: 'wizard', icon: '🧙', check: (g) => g.stats.wizardModes >= 1 },
  { id: 'toy', icon: '🐉', check: (g) => g.stats.toysDefeated >= 1 },
  { id: 'all_tables', icon: '🌍', check: (_, p) => TABLES.every((t) => (p.gamesByTable[t.id] ?? 0) > 0) },
  { id: 'premium', icon: '💎', check: (_, p) => premiumIds.length > 0 && premiumIds.every((id) => (p.gamesByTable[id] ?? 0) > 0) },
  { id: 'insane', icon: '🔥', check: (g) => g.difficulty === 'insane' && best(g) >= 500_000 },
  { id: 'steady', icon: '🧘', check: (g) => g.ballsPerGame >= 3 && g.stats.tiltWarnings === 0 && g.stats.balls >= 3 },
  { id: 'party', icon: '🎉', check: (g) => g.mode === 'local' },
  { id: 'online_win', icon: '🏆', check: (g) => g.mode === 'online' && !!g.onlineWin },
  { id: 'daily', icon: '📅', check: (g) => g.mode === 'daily' },
  { id: 'regular', icon: '⭐', check: (_, p) => p.gamesPlayed >= 50 },
  { id: 'builder', icon: '🛠️', check: (g) => !!g.custom },
];

const KEY = 'wizard-pinball.profile.v1';

export function emptyProfile(): Profile {
  return {
    gamesPlayed: 0,
    playTimeSec: 0,
    bestScore: 0,
    totalScore: 0,
    gamesByTable: {},
    totals: emptyGameStats(),
    dailyPlayed: 0,
    onlineMatches: 0,
    onlineWins: 0,
    unlocked: {},
  };
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyProfile();
    const p = JSON.parse(raw) as Partial<Profile>;
    const base = emptyProfile();
    return {
      ...base,
      ...p,
      totals: { ...base.totals, ...(p.totals ?? {}) },
      gamesByTable: { ...(p.gamesByTable ?? {}) },
      unlocked: { ...(p.unlocked ?? {}) },
    };
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage blocked */
  }
}

export function resetProfile(): void {
  saveProfile(emptyProfile());
}

/** Pure update: returns the new profile and the ids of newly unlocked achievements. */
export function applyGame(prev: Profile, g: GameSummary, now = new Date()): { profile: Profile; unlocked: string[] } {
  const p: Profile = {
    ...prev,
    totals: { ...prev.totals },
    gamesByTable: { ...prev.gamesByTable },
    unlocked: { ...prev.unlocked },
  };
  p.gamesPlayed++;
  p.playTimeSec += Math.max(0, Math.round(g.durationSec));
  p.bestScore = Math.max(p.bestScore, best(g));
  p.totalScore += g.scores.reduce((a, b) => a + b, 0);
  if (!g.custom) p.gamesByTable[g.tableId] = (p.gamesByTable[g.tableId] ?? 0) + 1;
  for (const k of Object.keys(p.totals) as (keyof GameStats)[]) p.totals[k] += g.stats[k] ?? 0;
  if (g.mode === 'daily') p.dailyPlayed++;
  if (g.mode === 'online') {
    p.onlineMatches++;
    if (g.onlineWin) p.onlineWins++;
  }
  const unlocked: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (p.unlocked[a.id]) continue;
    if (a.check(g, p)) {
      p.unlocked[a.id] = now.toISOString();
      unlocked.push(a.id);
    }
  }
  return { profile: p, unlocked };
}

/** Record a finished game on this device; returns newly unlocked achievement ids. */
export function recordGame(g: GameSummary): string[] {
  const { profile, unlocked } = applyGame(loadProfile(), g);
  saveProfile(profile);
  return unlocked;
}

export function favoriteTable(p: Profile): string | null {
  let bestId: string | null = null;
  let n = 0;
  for (const [id, c] of Object.entries(p.gamesByTable)) {
    if (c > n) {
      n = c;
      bestId = id;
    }
  }
  return bestId;
}
