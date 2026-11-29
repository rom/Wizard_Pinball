import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GameController } from '../game/controller';
import { Logo } from './Logo';
import { keyLabel } from '../game/settings';
import type { BashToyDef, Settings, TableLayout } from '../game/types';

export function useHud(c: GameController) {
  return useSyncExternalStore(c.subscribe, c.getHud, c.getHud);
}

function fmt(n: number) {
  return n.toLocaleString('en-US');
}

export function Backbox({
  controller,
  settings,
  tableName,
  best,
  compact,
  table,
  online,
}: {
  /** Live online-match scoreboard, if in a match. */
  online?: React.ReactNode;
  controller: GameController;
  settings: Settings;
  tableName: string;
  best: number;
  compact: boolean;
  table: TableLayout;
}) {
  const hasRamps = table.ramps.length > 0;
  const standupGroups = table.standups ?? [];
  const toys = table.toys ?? [];
  const bash = toys.find((t): t is BashToyDef => t.kind === 'bash');
  const hud = useHud(controller);
  const playing = (hud.phase === 'playing' || hud.phase === 'bonus') && !hud.demo;
  const k = (a: keyof Settings['keys']) => settings.keys[a].map(keyLabel).join(' / ') || '—';
  const message = hud.message && hud.message !== 'GAME OVER' && !hud.demo ? hud.message : '';
  // attract mode: cycle a few classic backbox messages
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!hud.demo) return;
    const id = setInterval(() => setTick((t) => t + 1), 2600);
    return () => clearInterval(id);
  }, [hud.demo]);
  const attractLines = [`PRESS ${k('start').toUpperCase()} TO START`, `HIGH SCORE ${fmt(best)}`, tableName.toUpperCase(), 'FREE PLAY'];
  return (
    <aside className={`backbox ${compact ? 'compact' : ''}`} aria-label="Score display">
      <div className="bb-title">
        <Logo layout="inline" className="bb-logotype" />
        {!compact && <span className="bb-table">{tableName}</span>}
      </div>

      <div className={`dmd ${message ? 'has-msg' : ''}`}>
        {hud.playerCount > 1 && playing && <div className="dmd-player">PLAYER {hud.currentPlayer + 1}</div>}
        <div className="dmd-score" data-testid="score">
          {hud.demo ? 'DEMO' : fmt(hud.score)}
        </div>
        <div className="dmd-msg" key={message + hud.subMessage}>
          {message ? (
            <>
              <span className="dmd-msg-main">{message}</span>
              {hud.subMessage && <span className="dmd-msg-sub">{hud.subMessage}</span>}
            </>
          ) : hud.demo ? (
            <span className="dmd-msg-main" key={tick}>
              {attractLines[tick % attractLines.length]}
            </span>
          ) : hud.phase === 'attract' ? (
            <span className="dmd-msg-sub blink">PRESS {k('start').toUpperCase()} TO START</span>
          ) : hud.phase === 'gameOver' ? (
            <span className="dmd-msg-main">GAME OVER</span>
          ) : hud.ballInShooter ? (
            <span className="dmd-msg-sub">HOLD {k('plunger').toUpperCase()} · RELEASE TO LAUNCH</span>
          ) : null}
        </div>
      </div>

      {online}

      {hud.playerCount > 1 && (
        <ol className="player-scores" aria-label="Player scores">
          {hud.scores.split(',').map((sc, i) => (
            <li key={i} className={i === hud.currentPlayer && hud.phase !== 'gameOver' ? 'up' : ''}>
              <span>P{i + 1}</span>
              <b>{fmt(Number(sc))}</b>
            </li>
          ))}
        </ol>
      )}

      <div className="bb-stats">
        <Stat label="Ball" value={playing ? `${hud.ball} / ${hud.ballsPerGame}` : '—'} />
        <Stat label="Bonus" value={`${fmt(hud.bonus)} ×${hud.bonusMultiplier}`} />
        <Stat label="High score" value={fmt(hud.demo ? best : Math.max(best, ...hud.scores.split(',').map(Number)))} />
        <Stat label="Extra balls" value={String(hud.extraBalls)} />
      </div>

      <div className="bb-lights">
        <Lamp on={hud.ballSave} label="Ball save" color="red" />
        <Lamp on={hud.multiball} label={hud.multiball ? `Multiball ×${hud.ballsInPlay}` : 'Multiball'} color="gold" />
        <Lamp on={hud.tiltWarnings > 0} label={hud.tilted ? 'TILT' : `Tilt ${hud.tiltWarnings}/3`} color={hud.tilted ? 'red' : 'orange'} />
      </div>
      {settings.multiball && (
        <div className="mb-progress" title="Multiball progress: target bank, ramps and saucers">
          <span>Multiball</span>
          {Array.from({ length: hud.multiballTrigger }, (_, i) => (
            <i key={i} className={i < hud.multiballProgress || hud.multiball ? 'on' : ''} />
          ))}
        </div>
      )}

      {!compact && (
        <div className="pf-status">
          <span>Top lanes</span>
          <span className="dots">
            {hud.lanesLit.split('').map((c, i) => (
              <i key={i} className={c === '1' ? 'on' : ''} />
            ))}
          </span>
          <span>Targets</span>
          <span className="dots t">
            {hud.targetsDown.split('').map((c, i) => (
              <i key={i} className={c === '1' ? 'on' : ''} />
            ))}
          </span>
          {standupGroups.map((g, gi) => (
            <Dots key={gi} label={g.label ?? `Stand-ups ${gi + 1}`} bits={hud.standupsLit.split('|')[gi] ?? ''} kind="s" />
          ))}
          <span>Banks cleared</span>
          <span className="val">{hud.bankCompletions}</span>
          {(table.spinners?.length ?? 0) > 0 && (
            <>
              <span>Spins</span>
              <span className="val">{hud.spinnerRevs}</span>
            </>
          )}
          {bash && (
            <>
              <span>{bash.name} hits</span>
              <span className="val">
                {hud.toyHits} · ✕{hud.toysDefeated}
              </span>
            </>
          )}
          {toys.some((t) => t.kind === 'captive') && (
            <>
              <span>Captive ball</span>
              <span className="val">{hud.captiveHits}</span>
            </>
          )}
          {hud.hasLock && (
            <>
              <span>Ball lock</span>
              <span className="val">
                {hud.lockLit ? 'LIT · ' : ''}
                {hud.locks}/{hud.locksNeeded}
              </span>
            </>
          )}
          {hasRamps && (
            <>
              <span>Ramp shots</span>
              <span className="val">{hud.rampShots}</span>
            </>
          )}
          {hud.kickbackLit && (
            <>
              <span>Kickback</span>
              <span className="val">LIT</span>
            </>
          )}
        </div>
      )}

      <div className="plunger-meter" aria-hidden="true">
        <div style={{ width: `${Math.round(hud.plungerCharge * 100)}%` }} />
      </div>

      {!compact && (
        <dl className="bb-keys">
          <dt>Flippers</dt>
          <dd>
            {k('leftFlipper')} · {k('rightFlipper')}
          </dd>
          <dt>Plunger</dt>
          <dd>{k('plunger')}</dd>
          <dt>Nudge</dt>
          <dd>
            {k('nudgeLeft')} · {k('nudgeUp')} · {k('nudgeRight')}
          </dd>
          <dt>Start / Pause</dt>
          <dd>
            {k('start')} · {k('pause')}
          </dd>
        </dl>
      )}
    </aside>
  );
}

function Dots({ label, bits, kind }: { label: string; bits: string; kind: string }) {
  return (
    <>
      <span>{label}</span>
      <span className={`dots ${kind}`}>
        {bits.split('').map((c, i) => (
          <i key={i} className={c === '1' ? 'on' : ''} />
        ))}
      </span>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
    </div>
  );
}

function Lamp({ on, label, color }: { on: boolean; label: string; color: string }) {
  return (
    <span className={`lamp lamp-${color} ${on ? 'on' : ''}`}>
      <i />
      {label}
    </span>
  );
}
