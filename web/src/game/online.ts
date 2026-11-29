/**
 * Online head-to-head matches (client side of internal/rooms).
 *
 * Everyone in a room plays the same table at the same time on their own
 * device. Each client reports its score and ball; the server streams the room
 * state to all players with server-sent events, so everyone sees a live
 * scoreboard.
 */
import type { Difficulty } from './types';

export interface OnlinePlayer {
  id: string;
  name: string;
  score: number;
  ball: number;
  done: boolean;
  connected: boolean;
  left: boolean;
}

export interface OnlineRoom {
  code: string;
  table: string;
  difficulty: Difficulty;
  balls: number;
  status: 'lobby' | 'playing' | 'finished';
  hostId: string;
  players: OnlinePlayer[];
  /** When play begins (server clock, unix ms). */
  startAt: number;
  serverNow: number;
}

type Listener = (room: OnlineRoom | null) => void;

async function api<T>(path: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the game server.');
  }
  if (!r.ok) {
    const err = (await r.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ? err.error.charAt(0).toUpperCase() + err.error.slice(1) : `Server error (${r.status})`);
  }
  return r.status === 204 ? (undefined as T) : ((await r.json()) as T);
}

export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
}

export class OnlineSession {
  readonly code: string;
  readonly token: string;
  readonly playerId: string;
  room: OnlineRoom;
  /** Server clock minus local clock (ms). */
  private offset = 0;
  private es: EventSource | null = null;
  private listeners = new Set<Listener>();
  private lastSent = { score: -1, ball: -1, done: false, at: 0 };
  private pending: ReturnType<typeof setTimeout> | null = null;
  closed = false;

  private constructor(res: { playerId: string; token: string; room: OnlineRoom }) {
    this.code = res.room.code;
    this.token = res.token;
    this.playerId = res.playerId;
    this.room = res.room;
    this.offset = res.room.serverNow - Date.now();
  }

  static async create(name: string, table: string, difficulty: Difficulty, balls: number): Promise<OnlineSession> {
    const res = await api<{ playerId: string; token: string; room: OnlineRoom }>('/api/rooms', { name, table, difficulty, balls });
    return new OnlineSession(res).connect();
  }

  static async join(code: string, name: string): Promise<OnlineSession> {
    const res = await api<{ playerId: string; token: string; room: OnlineRoom }>(`/api/rooms/${normalizeCode(code)}/join`, { name });
    return new OnlineSession(res).connect();
  }

  private connect(): this {
    const es = new EventSource(`/api/rooms/${this.code}/events?token=${encodeURIComponent(this.token)}`);
    es.addEventListener('room', (ev) => {
      try {
        const room = JSON.parse((ev as MessageEvent<string>).data) as OnlineRoom;
        this.room = room;
        this.offset = room.serverNow - Date.now();
        this.emit();
      } catch {
        /* ignore malformed events */
      }
    });
    es.addEventListener('closed', () => this.close());
    this.es = es;
    return this;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private emit(): void {
    for (const l of this.listeners) l(this.closed ? null : this.room);
  }

  get isHost(): boolean {
    return this.room.hostId === this.playerId;
  }

  get me(): OnlinePlayer | undefined {
    return this.room.players.find((p) => p.id === this.playerId);
  }

  /** Milliseconds until play starts (negative once it has started). */
  msUntilStart(): number {
    return this.room.startAt - (Date.now() + this.offset);
  }

  async start(): Promise<void> {
    await api(`/api/rooms/${this.code}/start`, { token: this.token });
  }

  /** Report score and ball; throttled to about once a second unless something important changed. */
  progress(score: number, ball: number, done: boolean): void {
    if (this.closed || this.room.status !== 'playing') return;
    const last = this.lastSent;
    if (score === last.score && ball === last.ball && done === last.done) return;
    const urgent = done || ball !== last.ball;
    const send = () => {
      this.pending = null;
      this.lastSent = { score, ball, done, at: Date.now() };
      void api(`/api/rooms/${this.code}/progress`, { token: this.token, score, ball, done }).catch(() => {
        /* the next update will retry */
        this.lastSent.score = -1;
      });
    };
    if (this.pending) clearTimeout(this.pending);
    const wait = urgent ? 0 : Math.max(0, 1000 - (Date.now() - last.at));
    this.pending = setTimeout(send, wait);
  }

  /** Leave the room (also used when the page closes). */
  leave(): void {
    if (this.closed) return;
    const body = JSON.stringify({ token: this.token });
    const url = `/api/rooms/${this.code}/leave`;
    if (!navigator.sendBeacon?.(url, new Blob([body], { type: 'application/json' }))) {
      void fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => undefined);
    }
    this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.pending) clearTimeout(this.pending);
    this.es?.close();
    this.es = null;
    this.emit();
    this.listeners.clear();
  }
}
