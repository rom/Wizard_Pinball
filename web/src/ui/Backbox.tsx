import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GameController } from '../game/controller';
import { keyLabel } from '../game/settings';
import type { BashToyDef, Settings, TableLayout } from '../game/types';
import { fmt, t } from '../i18n';
import { messageText, missionDesc, missionTitle, toyName } from '../i18n/messages';
import { Logo } from './Logo';

export function useHud(c: GameController) {
  return useSyncExternalStore(c.subscribe, c.getHud, c.getHud);
}

export function Backbox({
  controller,
  settings,
  tableName,
  best,
  compact,
  table,
  online,
  banner,
}: {
  /** Live online-match scoreboard, if in a match. */
  online?: React.ReactNode;
  /** Extra line above the score (e.g. DAILY CHALLENGE). */
  banner?: string;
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
  const bash = toys.find((x): x is BashToyDef => x.kind === 'bash');
  const hud = useHud(controller);
  const playing = (hud.phase === 'playing' || hud.phase === 'bonus' || hud.phase === 'waiting') && !hud.demo;
  const k = (a: keyof Settings['keys']) => settings.keys[a].map(keyLabel).join(' / ') || '—';
  const msg = hud.message && hud.message !== 'gameOver' && !hud.demo ? messageText(hud.message, hud.messageParams) : null;
  // attract mode: cycle a few classic backbox messages
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!hud.demo) return;
    const id = setInterval(() => setTick((n) => n + 1), 2600);
    return () => clearInterval(id);
  }, [hud.demo]);
  const attractLines = [t('bb.pressStart', { key: k('start').toUpperCase() }), t('bb.highScore', { score: best }), tableName.toUpperCase(), t('bb.freePlay')];
  return (
    <aside className={`backbox ${compact ? 'compact' : ''}`} aria-label={t('bb.scoreDisplay')}>
      <div className="bb-title">
        <Logo layout="inline" className="bb-logotype" />
        {!compact && <span className="bb-table">{tableName}</span>}
      </div>

      <div className={`dmd ${msg ? 'has-msg' : ''}`}>
        {banner && <div className="dmd-player">{banner}</div>}
        {hud.playerCount > 1 && playing && <div className="dmd-player">{t('bb.player', { n: hud.currentPlayer + 1 })}</div>}
        <div className="dmd-score" data-testid="score">
          {hud.demo ? t('bb.demo') : fmt(hud.score)}
        </div>
        <div className="dmd-msg" key={hud.message + hud.messageParams}>
          {msg ? (
            <>
              <span className="dmd-msg-main">{msg.main}</span>
              {msg.sub && <span className="dmd-msg-sub">{msg.sub}</span>}
            </>
          ) : hud.demo ? (
            <span className="dmd-msg-main" key={tick}>
              {attractLines[tick % attractLines.length]}
            </span>
          ) : hud.phase === 'attract' ? (
            <span className="dmd-msg-sub blink">{t('bb.pressStart', { key: k('start').toUpperCase() })}</span>
          ) : hud.phase === 'gameOver' ? (
            <span className="dmd-msg-main">{t('bb.gameOver')}</span>
          ) : hud.ballInShooter ? (
            <span className="dmd-msg-sub">{t('bb.plungerHint', { key: k('plunger').toUpperCase() })}</span>
          ) : null}
        </div>
      </div>

      {online}

      {hud.playerCount > 1 && (
        <ol className="player-scores" aria-label={t('bb.playerScores')}>
          {hud.scores.split(',').map((sc, i) => (
            <li key={i} className={i === hud.currentPlayer && hud.phase !== 'gameOver' ? 'up' : ''}>
              <span>P{i + 1}</span>
              <b>{fmt(Number(sc))}</b>
            </li>
          ))}
        </ol>
      )}

      {hud.missionsTotal > 0 && !hud.demo && (
        <div className={`mission ${hud.wizard ? 'wizard' : ''}`} aria-label={hud.wizard ? t('bb.wizard') : missionTitle(hud.missionKind, hud.missionToy)}>
          {hud.wizard ? (
            <>
              <div className="mission-head">
                <span>{t('bb.wizard')}</span>
                <b>{t('bb.wizardTime', { s: hud.wizardTimeLeft })}</b>
              </div>
              <div className="mission-desc">{t('mission.wizard.desc')}</div>
            </>
          ) : (
            <>
              <div className="mission-head">
                <span>{t('bb.mission', { n: hud.missionIndex + 1, total: hud.missionsTotal })}</span>
                <b>{missionTitle(hud.missionKind, hud.missionToy)}</b>
              </div>
              {!compact && <div className="mission-desc">{missionDesc(hud.missionKind, hud.missionTarget, hud.missionToy)}</div>}
              <div className="mission-bar" role="progressbar" aria-valuemin={0} aria-valuemax={hud.missionTarget} aria-valuenow={hud.missionProgress}>
                <i style={{ width: `${Math.min(100, (hud.missionProgress / Math.max(1, hud.missionTarget)) * 100)}%` }} />
              </div>
            </>
          )}
          <div className="mission-ladder" aria-hidden="true">
            {Array.from({ length: hud.missionsTotal }, (_, i) => (
              <i key={i} className={i < hud.missionIndex || hud.wizard ? 'done' : i === hud.missionIndex ? 'now' : ''} />
            ))}
          </div>
        </div>
      )}

      <div className="bb-stats">
        <Stat label={t('bb.ball')} value={playing ? `${hud.ball} / ${hud.ballsPerGame}` : '—'} />
        <Stat label={t('bb.bonus')} value={`${fmt(hud.bonus)} ×${hud.bonusMultiplier}`} />
        <Stat label={t('bb.highScoreLabel')} value={fmt(hud.demo ? best : Math.max(best, ...hud.scores.split(',').map(Number)))} />
        <Stat label={t('bb.extraBalls')} value={String(hud.extraBalls)} />
      </div>

      <div className="bb-lights">
        <Lamp on={hud.ballSave} label={t('bb.ballSave')} color="red" />
        <Lamp on={hud.multiball} label={hud.multiball ? t('bb.multiballN', { n: hud.ballsInPlay }) : t('bb.multiball')} color="gold" />
        <Lamp on={hud.tiltWarnings > 0} label={hud.tilted ? t('bb.tilt') : t('bb.tiltN', { n: hud.tiltWarnings })} color={hud.tilted ? 'red' : 'orange'} />
      </div>
      {settings.multiball && (
        <div className="mb-progress" title={t('bb.multiballProgress')}>
          <span>{t('bb.multiball')}</span>
          {Array.from({ length: hud.multiballTrigger }, (_, i) => (
            <i key={i} className={i < hud.multiballProgress || hud.multiball ? 'on' : ''} />
          ))}
        </div>
      )}

      {!compact && (
        <div className="pf-status">
          <Dots label={t('bb.topLanes')} bits={hud.lanesLit} kind="" />
          <Dots label={t('bb.targets')} bits={hud.targetsDown} kind="t" />
          {standupGroups.map((g, gi) => (
            <Dots key={gi} label={g.label ?? t('bb.standups', { n: gi + 1 })} bits={hud.standupsLit.split('|')[gi] ?? ''} kind="s" />
          ))}
          <span>{t('bb.banksCleared')}</span>
          <span className="val">{fmt(hud.bankCompletions)}</span>
          {(table.spinners?.length ?? 0) > 0 && (
            <>
              <span>{t('bb.spins')}</span>
              <span className="val">{fmt(hud.spinnerRevs)}</span>
            </>
          )}
          {bash && (
            <>
              <span>{t('bb.toyHits', { name: toyName(bash.name) })}</span>
              <span className="val">
                {hud.toyHits} · ✕{hud.toysDefeated}
              </span>
            </>
          )}
          {toys.some((x) => x.kind === 'captive') && (
            <>
              <span>{t('bb.captive')}</span>
              <span className="val">{hud.captiveHits}</span>
            </>
          )}
          {hud.hasLock && (
            <>
              <span>{t('bb.lock')}</span>
              <span className="val">
                {hud.lockLit ? t('bb.lockLit') : ''}
                {hud.locks}/{hud.locksNeeded}
              </span>
            </>
          )}
          {hasRamps && (
            <>
              <span>{t('bb.ramps')}</span>
              <span className="val">{hud.rampShots}</span>
            </>
          )}
        </div>
      )}

      <div className="plunger-meter" aria-hidden="true">
        <div style={{ width: `${Math.round(hud.plungerCharge * 100)}%` }} />
      </div>

      {!compact && (
        <dl className="bb-keys">
          <dt>{t('bb.keysFlippers')}</dt>
          <dd>
            {k('leftFlipper')} · {k('rightFlipper')}
          </dd>
          <dt>{t('bb.keysPlunger')}</dt>
          <dd>{k('plunger')}</dd>
          <dt>{t('bb.keysNudge')}</dt>
          <dd>
            {k('nudgeLeft')} · {k('nudgeUp')} · {k('nudgeRight')}
          </dd>
          <dt>{t('bb.keysStart')}</dt>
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
