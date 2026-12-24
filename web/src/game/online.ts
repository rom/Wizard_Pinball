/**
 * Online head-to-head matches (client side of internal/rooms).
 *
 * Everyone in a room plays the same table at the same time on their own
 * device. Each client reports its score and ball; the server streams the room
 * state to all players with server-sent events, so everyone sees a live
 * scoreboard.
 *
 * In "turns" mode players instead take turns, one ball each (server keeps the
 * order); the active player sends table frames (sendFrame) that everybody
 * else receives through onFrame() and watches live, and ends each turn with
 * endTurn().
 */
import { t } from '../i18n';
import { errorText } from '../i18n/messages';
import type { Frame } from './spectate';
import type { Difficulty } from './types';

export type OnlineMode = 'simultaneous' | 'turns';

export interface OnlinePlayer {
  id: string;
  name: string;
  score: number;
  ball: number;
  done: boolean;
  connected: boolean;
  left: boolean;
  /** Balls finished (turns mode). */
  ballsPlayed: number;
}

export interface OnlineRoom {
  code: string;
  table: string;
  difficulty: Difficulty;
  balls: number;
  mode: OnlineMode;
  status: 'lobby' | 'playing' | 'finished';
  hostId: string;
  players: OnlinePlayer[];
  /** When play begins (server clock, unix ms). */
  startAt: number;
  serverNow: number;
  /** Turns mode: whose turn it is ('' when nobody's, e.g. before start or after the end). */
  currentId: string;
  /** Turns mode: number of turns started so far. */
  turn: number;
}

/** A relayed spectator frame. */
export interface FrameMessage {
  playerId: string;
  turn: number;
  seq: number;
  frame: Frame;
}

type FrameListener = (m: FrameMessage) => void;

type Listener = (room: OnlineRoom | null) => void;

/** The request never reached the server (offline, connection dropped). */
class NetworkError extends Error {}

async function api<T>(path: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new NetworkError(t('on.cannotReach'));
  }
  if (!r.ok) {
    const err = (await r.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ? errorText(err.error) : t('on.serverError', { status: r.status }));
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
  private frameListeners = new Set<FrameListener>();
  private frameInFlight = false;
  private queuedFrame: Frame | null = null;
  closed = false;

  private constructor(res: { playerId: string; token: string; room: OnlineRoom }) {
    this.code = res.room.code;
    this.token = res.token;
    this.playerId = res.playerId;
    this.room = OnlineSession.fill(res.room);
    this.offset = res.room.serverNow - Date.now();
  }

  /** Older servers omit the turn fields. */
  private static fill(room: OnlineRoom): OnlineRoom {
    room.mode ??= 'simultaneous';
    room.currentId ??= '';
    room.turn ??= 0;
    for (const p of room.players) p.ballsPlayed ??= 0;
    return room;
  }

  static async create(name: string, table: string, difficulty: Difficulty, balls: number, mode: OnlineMode = 'simultaneous'): Promise<OnlineSession> {
    const res = await api<{ playerId: string; token: string; room: OnlineRoom }>('/api/rooms', { name, table, difficulty, balls, mode });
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
        const room = OnlineSession.fill(JSON.parse((ev as MessageEvent<string>).data) as OnlineRoom);
        this.room = room;
        this.offset = room.serverNow - Date.now();
        this.emit();
      } catch {
        /* ignore malformed events */
      }
    });
    es.addEventListener('frame', (ev) => {
      let m: FrameMessage;
      try {
        m = JSON.parse((ev as MessageEvent<string>).data) as FrameMessage;
      } catch {
        return;
      }
      // never our own frames, never frames of an earlier turn
      if (!m || !m.frame || m.playerId === this.playerId || m.turn < this.room.turn) return;
      for (const l of this.frameListeners) l(m);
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

  get mode(): OnlineMode {
    return this.room.mode;
  }

  /** Turns mode: the player whose turn it is. */
  get currentPlayer(): OnlinePlayer | undefined {
    return this.room.currentId ? this.room.players.find((p) => p.id === this.room.currentId) : undefined;
  }

  /** Turns mode: it is our turn right now. */
  get isMyTurn(): boolean {
    return this.room.mode === 'turns' && this.room.status === 'playing' && this.room.currentId === this.playerId;
  }

  /** Receive the active player's frames (turns mode). Returns an unsubscribe function. */
  onFrame(l: FrameListener): () => void {
    this.frameListeners.add(l);
    return () => this.frameListeners.delete(l);
  }

  /** Relay a table frame to the watchers (only while it is our turn; at most one request in flight, latest wins). */
  sendFrame(frame: Frame): void {
    if (this.closed || !this.isMyTurn) return;
    if (typeof frame.score === 'number') this.sendProgress(frame.score, Math.max(1, frame.ball), false);
    if (this.frameInFlight) {
      this.queuedFrame = frame;
      return;
    }
    this.frameInFlight = true;
    void fetch(`/api/rooms/${this.code}/frame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: this.token, frame }),
    })
      .catch(() => undefined)
      .finally(() => {
        this.frameInFlight = false;
        const q = this.queuedFrame;
        this.queuedFrame = null;
        if (q) this.sendFrame(q);
      });
  }

  /**
   * End our turn (turns mode) with our score and finished balls; done when our
   * game is over. Retries a few times on network errors.
   */
  async endTurn(score: number, ballsPlayed: number, done: boolean): Promise<void> {
    this.queuedFrame = null;
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
    this.lastSent = { score, ball: ballsPlayed + 1, done, at: Date.now() };
    for (let attempt = 0; ; attempt++) {
      if (this.closed) return;
      try {
        await api(`/api/rooms/${this.code}/turn`, { token: this.token, score, ballsPlayed, done });
        return;
      } catch (e) {
        if (attempt >= 3 || !(e instanceof NetworkError)) throw e;
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }

  /** Milliseconds until play starts (negative once it has started). */
  msUntilStart(): number {
    return this.room.startAt - (Date.now() + this.offset);
  }

  async start(): Promise<void> {
    await api(`/api/rooms/${this.code}/start`, { token: this.token });
  }

  /**
   * Report score and ball; throttled to about once a second unless something
   * important changed. Ignored in turns mode: there sendFrame() reports the
   * live score and endTurn() the final one (the HUD may be showing someone
   * else's table while spectating, so its score must not be reported).
   */
  progress(score: number, ball: number, done: boolean): void {
    if (this.room.mode === 'turns') return;
    this.sendProgress(score, ball, done);
  }

  private sendProgress(score: number, ball: number, done: boolean): void {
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
    this.frameListeners.clear();
  }
}
