import { useEffect, useState } from 'react';
import { savedName, saveName } from '../game/highscores';
import { OnlineSession, normalizeCode } from '../game/online';
import type { OnlineRoom } from '../game/online';
import { DIFFICULTY_PRESETS } from '../game/settings';
import { getTable } from '../game/tables';
import type { Settings } from '../game/types';
import { Modal } from './Modal';

/** Keep a React copy of the room state in sync with the session. */
export function useOnlineRoom(session: OnlineSession | null): OnlineRoom | null {
  const [room, setRoom] = useState<OnlineRoom | null>(session?.room ?? null);
  useEffect(() => {
    setRoom(session?.room ?? null);
    if (!session) return;
    return session.subscribe((r) => setRoom(r ? { ...r } : null));
  }, [session]);
  return room;
}

/** Create or join a room, then wait in the lobby until the host starts. */
export function OnlineDialog({
  settings,
  session,
  onSession,
  onClose,
  initialCode,
}: {
  settings: Settings;
  session: OnlineSession | null;
  onSession: (s: OnlineSession | null) => void;
  onClose: () => void;
  initialCode?: string;
}) {
  const room = useOnlineRoom(session);
  const [name, setName] = useState(savedName());
  const [code, setCode] = useState(initialCode ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const table = getTable(room?.table ?? settings.tableId);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const create = () =>
    run(async () => {
      saveName(name.trim());
      onSession(await OnlineSession.create(name, settings.tableId, settings.difficulty, settings.ballsPerGame));
    });
  const join = () =>
    run(async () => {
      saveName(name.trim());
      onSession(await OnlineSession.join(code, name));
    });

  const shareUrl = room ? `${location.origin}${location.pathname}?room=${room.code}` : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  if (session && room) {
    const host = session.isHost;
    const active = room.players.filter((p) => !p.left);
    return (
      <Modal title="Online match" onClose={onClose} wide>
        <div className="lobby">
          <div className="room-code">
            <span>Room code</span>
            <strong aria-label={`Room code ${room.code.split('').join(' ')}`}>{room.code}</strong>
            <button className="btn ghost" onClick={copy}>
              {copied ? 'Link copied!' : 'Copy invite link'}
            </button>
          </div>
          <p className="hint">
            {table.name} · {DIFFICULTY_PRESETS[room.difficulty].label} · {room.balls} balls. Everyone plays the same table at the same time on their own device; the
            highest score wins. Up to 4 players.
          </p>
          <ol className="lobby-players">
            {active.map((p) => (
              <li key={p.id}>
                <span className={`dot ${p.connected ? 'on' : ''}`} aria-hidden="true" />
                <span className="name">{p.name}</span>
                {p.id === room.hostId && <span className="tag">host</span>}
                {p.id === session.playerId && <span className="tag you">you</span>}
              </li>
            ))}
          </ol>
          {error && <p className="note">{error}</p>}
          <div className="modal-actions">
            <button
              className="btn ghost"
              onClick={() => {
                session.leave();
                onSession(null);
              }}
            >
              Leave room
            </button>
            {host ? (
              <button className="btn primary" disabled={busy || active.length < 2 || room.status !== 'lobby'} onClick={() => run(() => session.start())}>
                {active.length < 2 ? 'Waiting for players…' : 'Start match'}
              </button>
            ) : (
              <span className="hint">Waiting for the host to start…</span>
            )}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Online match" onClose={onClose} wide>
      <div className="online-start">
        <label className="field-stack">
          Your name
          <input value={name} maxLength={12} onChange={(e) => setName(e.target.value)} placeholder="WIZARD" autoComplete="nickname" />
        </label>
        <div className="online-cols">
          <section>
            <h3>Create a room</h3>
            <p className="hint">
              Uses your current table and settings: {getTable(settings.tableId).name}, {DIFFICULTY_PRESETS[settings.difficulty].label}, {settings.ballsPerGame} balls.
            </p>
            <button className="btn primary" disabled={busy} onClick={create}>
              Create room
            </button>
          </section>
          <section>
            <h3>Join a room</h3>
            <input
              className="code-input"
              value={code}
              onChange={(e) => setCode(normalizeCode(e.target.value))}
              placeholder="ABCDE"
              aria-label="Room code"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
            />
            <button className="btn" disabled={busy || code.length !== 5} onClick={join}>
              Join
            </button>
          </section>
        </div>
        {error && <p className="note">{error}</p>}
      </div>
    </Modal>
  );
}

/** Live standings of an online match. */
export function OnlineScoreboard({ room, me, final }: { room: OnlineRoom; me: string; final?: boolean }) {
  const players = [...room.players].sort((a, b) => b.score - a.score);
  const top = players[0]?.score ?? 0;
  const waiting = room.players.filter((p) => !p.done).length;
  return (
    <div className="online-board" aria-label="Online match standings">
      <div className="online-head">
        <span>ONLINE · {room.code}</span>
        <span>{room.status === 'finished' ? 'FINAL' : final && waiting ? `waiting for ${waiting}` : 'LIVE'}</span>
      </div>
      <ol>
        {players.map((p) => (
          <li key={p.id} className={`${p.id === me ? 'me' : ''} ${room.status === 'finished' && p.score === top ? 'win' : ''}`}>
            <span className="name">
              {room.status === 'finished' && p.score === top ? '★ ' : ''}
              {p.name}
            </span>
            <span className="state">{p.left ? 'left' : p.done ? 'done' : `ball ${p.ball}`}</span>
            <b>{p.score.toLocaleString('en-US')}</b>
          </li>
        ))}
      </ol>
    </div>
  );
}
