import { t } from '../i18n';
import { errorText } from '../i18n/messages';
import type { Difficulty } from './types';

export interface ScoreEntry {
  name: string;
  score: number;
  table: string;
  difficulty: Difficulty;
  date: string;
}

export const MAX_ENTRIES = 10;
const KEY = 'wizard-pinball.highscores.v1';
const NAME_KEY = 'wizard-pinball.player-name';

type Store = Record<string, ScoreEntry[]>;

const listKey = (table: string, difficulty: Difficulty) => `${table}|${difficulty}`;

function readStore(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function writeStore(s: Store): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function localScores(table: string, difficulty: Difficulty): ScoreEntry[] {
  const list = readStore()[listKey(table, difficulty)];
  return Array.isArray(list) ? list.filter((e) => typeof e.score === 'number').slice(0, MAX_ENTRIES) : [];
}

export function bestLocal(table: string, difficulty: Difficulty): number {
  return localScores(table, difficulty)[0]?.score ?? 0;
}

export function qualifies(list: ScoreEntry[], score: number): boolean {
  if (score <= 0) return false;
  return list.length < MAX_ENTRIES || score > list[list.length - 1].score;
}

/** Insert into the local list; returns the 0-based rank or -1. */
export function addLocal(entry: ScoreEntry): number {
  const s = readStore();
  const k = listKey(entry.table, entry.difficulty);
  const list = [...(s[k] ?? []), entry].sort((a, b) => b.score - a.score).slice(0, MAX_ENTRIES);
  s[k] = list;
  writeStore(s);
  return list.indexOf(entry);
}

export function clearLocal(): void {
  writeStore({});
}

/** Last name used by player `slot` (0-based). */
export function savedName(slot = 0): string {
  try {
    return localStorage.getItem(slot === 0 ? NAME_KEY : `${NAME_KEY}.${slot + 1}`) ?? '';
  } catch {
    return '';
  }
}

export function saveName(n: string, slot = 0): void {
  try {
    localStorage.setItem(slot === 0 ? NAME_KEY : `${NAME_KEY}.${slot + 1}`, n);
  } catch {
    /* ignore */
  }
}

export function cleanName(n: string): string {
  return n
    .replace(/[^\p{L}\p{N} _.\-!]/gu, '')
    .trim()
    .slice(0, 12);
}

// ----------------------------------------------------------------- server API

export async function fetchGlobal(table: string, difficulty: Difficulty): Promise<ScoreEntry[] | null> {
  try {
    const r = await fetch(`/api/highscores?table=${encodeURIComponent(table)}&difficulty=${encodeURIComponent(difficulty)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!r.ok) return null;
    const data = (await r.json()) as { entries?: ScoreEntry[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return null;
  }
}

/**
 * Ask the server for a one-time game session when a game starts. High scores are
 * only accepted with a valid session (see internal/scores/sessions.go).
 */
export async function startSession(table: string, difficulty: Difficulty, players: number): Promise<string | null> {
  try {
    const r = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ table, difficulty, players }),
    });
    if (!r.ok) return null;
    const data = (await r.json()) as { session?: string };
    return typeof data.session === 'string' ? data.session : null;
  } catch {
    return null;
  }
}

export type SubmitResult = { ok: true; rank: number; entries: ScoreEntry[] } | { ok: false; reason: string };

export async function submitGlobal(entry: ScoreEntry, session: string | null, player: number): Promise<SubmitResult> {
  if (!session) return { ok: false, reason: t('go.noSession') };
  try {
    const r = await fetch('/api/highscores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name: entry.name, score: entry.score, table: entry.table, difficulty: entry.difficulty, session, player }),
    });
    if (!r.ok) {
      const err = (await r.json().catch(() => ({}))) as { error?: string };
      return { ok: false, reason: err.error ? errorText(err.error) : t('go.refused', { status: r.status }) };
    }
    const data = (await r.json()) as { rank: number; entries: ScoreEntry[] };
    return { ok: true, rank: data.rank, entries: data.entries };
  } catch {
    return { ok: false, reason: t('go.serverDown') };
  }
}
