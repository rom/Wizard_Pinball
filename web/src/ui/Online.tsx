import { useEffect, useState } from 'react';
import { savedName, saveName } from '../game/highscores';
import { OnlineSession, normalizeCode } from '../game/online';
import type { OnlineMode, OnlinePlayer, OnlineRoom } from '../game/online';
import { getTable } from '../game/tables';
import type { Difficulty, Settings } from '../game/types';
import { fmt, t } from '../i18n';
import type { TKey } from '../i18n';
import { Modal } from './Modal';

const diffLabel = (d: Difficulty) => t(`difficulty.${d}` as TKey);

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

/** Turns mode: the player after the current one (in turn order) who still has balls to play. */
export function nextTurnPlayer(room: OnlineRoom): OnlinePlayer | undefined {
  const ps = room.players;
  const i = ps.findIndex((p) => p.id === room.currentId);
  if (i < 0) return undefined;
  for (let k = 1; k <= ps.length; k++) {
    const p = ps[(i + k) % ps.length];
    if (!p.done && !p.left && p.ballsPlayed < room.balls) return p;
  }
  return undefined;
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
  const [mode, setMode] = useState<OnlineMode>('simultaneous');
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
      onSession(await OnlineSession.create(name, settings.tableId, settings.difficulty, settings.ballsPerGame, mode));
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
    const turns = room.mode === 'turns';
    return (
      <Modal title={t('on.title')} onClose={onClose} wide>
        <div className="lobby">
          <div className="room-code">
            <span>{t('on.code')}</span>
            <strong aria-label={`${t('on.code')} ${room.code.split('').join(' ')}`}>{room.code}</strong>
            <button className="btn ghost" onClick={copy}>
              {copied ? t('on.copied') : t('on.copy')}
            </button>
          </div>
          <p className="hint">
            {t('on.info', { table: table.name, difficulty: diffLabel(room.difficulty), balls: room.balls })} {t('on.mode')}:{' '}
            {turns ? t('on.modeTurns') : t('on.modeSim')}. {turns ? t('on.infoTurns') : t('on.infoSim')}
          </p>
          <ol className="lobby-players">
            {active.map((p) => (
              <li key={p.id}>
                <span className={`dot ${p.connected ? 'on' : ''}`} aria-hidden="true" />
                <span className="name">{p.name}</span>
                {p.id === room.hostId && <span className="tag">{t('on.host')}</span>}
                {p.id === session.playerId && <span className="tag you">{t('on.you')}</span>}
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
              {t('on.leave')}
            </button>
            {host ? (
              <button className="btn primary" disabled={busy || active.length < 2 || room.status !== 'lobby'} onClick={() => run(() => session.start())}>
                {active.length < 2 ? t('on.waitingPlayers') : t('on.start')}
              </button>
            ) : (
              <span className="hint">{t('on.waitingHost')}</span>
            )}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={t('on.title')} onClose={onClose} wide>
      <div className="online-start">
        <label className="field-stack">
          {t('on.name')}
          <input value={name} maxLength={12} onChange={(e) => setName(e.target.value)} placeholder="WIZARD" autoComplete="nickname" />
        </label>
        <div className="online-cols">
          <section>
            <h3>{t('on.create')}</h3>
            <p className="hint">
              {t('on.createInfo', { table: getTable(settings.tableId).name, difficulty: diffLabel(settings.difficulty), balls: settings.ballsPerGame })}
            </p>
            <div className="seg small" role="radiogroup" aria-label={t('on.mode')}>
              {(['simultaneous', 'turns'] as const).map((m) => (
                <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
                  {m === 'turns' ? t('on.modeTurns') : t('on.modeSim')}
                </button>
              ))}
            </div>
            <p className="hint">{mode === 'turns' ? t('on.infoTurns') : t('on.infoSim')}</p>
            {getTable(settings.tableId).tier === 'custom' && <p className="note">{t('on.noCustom')}</p>}
            <button className="btn primary" disabled={busy || getTable(settings.tableId).tier === 'custom'} onClick={create}>
              {t('on.createBtn')}
            </button>
          </section>
          <section>
            <h3>{t('on.join')}</h3>
            <input
              className="code-input"
              value={code}
              onChange={(e) => setCode(normalizeCode(e.target.value))}
              placeholder="ABCDE"
              aria-label={t('on.roomCode')}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
            />
            <button className="btn" disabled={busy || code.length !== 5} onClick={join}>
              {t('on.joinBtn')}
            </button>
          </section>
        </div>
        {error && <p className="note">{error}</p>}
      </div>
    </Modal>
  );
}

/** Live standings of an online match (turns mode: whose turn it is, in turn order). */
export function OnlineScoreboard({ room, me, final }: { room: OnlineRoom; me: string; final?: boolean }) {
  const turns = room.mode === 'turns';
  const finished = room.status === 'finished';
  // turns mode keeps the turn order while playing
  const players = turns && !finished ? [...room.players] : [...room.players].sort((a, b) => b.score - a.score);
  const top = Math.max(0, ...room.players.map((p) => p.score));
  const waiting = room.players.filter((p) => !p.done).length;
  const current = turns && room.status === 'playing' ? room.players.find((p) => p.id === room.currentId) : undefined;
  let turnLine = '';
  if (current) {
    if (current.id === me) turnLine = t('on.yourTurn');
    else if (nextTurnPlayer(room)?.id === me) turnLine = t('on.watching', { name: current.name });
    else turnLine = t('bb.watching', { name: current.name });
  }
  const ballOf = (p: OnlinePlayer) => (turns ? Math.min(room.balls, p.ballsPlayed + 1) : p.ball);
  return (
    <div className="online-board" aria-label={t('on.standings')}>
      <div className="online-head">
        <span>ONLINE · {room.code}</span>
        <span>{finished ? t('on.final') : final && waiting && !turns ? t('on.waitingN', { n: waiting }) : t('on.live')}</span>
      </div>
      {turnLine && (
        <div className="online-head" role="status" aria-live="polite">
          <span>{turnLine}</span>
        </div>
      )}
      <ol>
        {players.map((p) => (
          <li key={p.id} className={`${p.id === me ? 'me' : ''} ${finished && p.score === top ? 'win' : ''}`}>
            <span className="name">
              {finished && p.score === top ? '★ ' : ''}
              {p.name}
            </span>
            <span className="state">
              {p.left ? t('on.left') : p.done ? t('on.done') : current?.id === p.id ? `${t('on.up')} · ${t('on.ballN', { n: ballOf(p) })}` : t('on.ballN', { n: ballOf(p) })}
            </span>
            <b>{fmt(p.score)}</b>
          </li>
        ))}
      </ol>
    </div>
  );
}
