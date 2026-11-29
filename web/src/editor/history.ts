/** Undo/redo history for the editor (a plain reducer). */
import type { TableLayout } from '../game/types';

export const HISTORY_LIMIT = 100;
/** Edits with the same key within this many ms merge into one undo step (typing, nudging). */
export const COALESCE_MS = 1000;

export interface History {
  past: TableLayout[];
  present: TableLayout;
  future: TableLayout[];
  lastKey: string | null;
  lastAt: number;
}

export type HistoryAction =
  /** A normal edit; edits with the same `key` in quick succession merge. */
  | { type: 'set'; layout: TableLayout; key?: string; now?: number }
  /** Replace the present without recording (live dragging). */
  | { type: 'replace'; layout: TableLayout }
  /** Record a finished drag that started from `base`. */
  | { type: 'commit'; base: TableLayout }
  | { type: 'undo' }
  | { type: 'redo' }
  /** Load another table: clears the history. */
  | { type: 'reset'; layout: TableLayout };

export function initHistory(layout: TableLayout): History {
  return { past: [], present: layout, future: [], lastKey: null, lastAt: 0 };
}

const push = (past: TableLayout[], l: TableLayout) => [...past, l].slice(-HISTORY_LIMIT);

export function historyReducer(h: History, a: HistoryAction): History {
  switch (a.type) {
    case 'set': {
      if (a.layout === h.present) return h;
      const now = a.now ?? Date.now();
      if (a.key && a.key === h.lastKey && now - h.lastAt < COALESCE_MS) return { ...h, present: a.layout, future: [], lastAt: now };
      return { past: push(h.past, h.present), present: a.layout, future: [], lastKey: a.key ?? null, lastAt: now };
    }
    case 'replace':
      return { ...h, present: a.layout };
    case 'commit':
      if (a.base === h.present) return h;
      return { past: push(h.past, a.base), present: h.present, future: [], lastKey: null, lastAt: 0 };
    case 'undo': {
      if (!h.past.length) return h;
      return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], lastKey: null, lastAt: 0 };
    }
    case 'redo': {
      if (!h.future.length) return h;
      return { past: push(h.past, h.present), present: h.future[0], future: h.future.slice(1), lastKey: null, lastAt: 0 };
    }
    case 'reset':
      return initHistory(a.layout);
  }
}
