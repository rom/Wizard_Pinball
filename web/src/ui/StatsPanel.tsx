import { useState } from 'react';
import { ACHIEVEMENTS, favoriteTable, loadProfile, resetProfile } from '../game/stats';
import { getTable } from '../game/tables';
import { fmt, locale, t } from '../i18n';
import type { TKey } from '../i18n';
import { Modal } from './Modal';

function duration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

/** Lifetime stats and the achievement list (both stored on this device). */
export function StatsPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'stats' | 'ach'>('stats');
  const [p, setP] = useState(() => loadProfile());
  const fav = favoriteTable(p);
  const unlocked = ACHIEVEMENTS.filter((a) => p.unlocked[a.id]).length;
  const rows: [TKey, string][] = [
    ['st.games', fmt(p.gamesPlayed)],
    ['st.time', duration(p.playTimeSec)],
    ['st.best', fmt(p.bestScore)],
    ['st.total', fmt(p.totalScore)],
    ['st.balls', fmt(p.totals.balls)],
    ['st.bumpers', fmt(p.totals.bumpers)],
    ['st.ramps', fmt(p.totals.ramps)],
    ['st.spins', fmt(p.totals.spins)],
    ['st.banks', fmt(p.totals.banks)],
    ['st.multiballs', fmt(p.totals.multiballs)],
    ['st.jackpots', fmt(p.totals.jackpots)],
    ['st.missions', fmt(p.totals.missions)],
    ['st.wizards', fmt(p.totals.wizardModes)],
    ['st.toys', fmt(p.totals.toysDefeated)],
    ['st.tilts', fmt(p.totals.tilts)],
    ['st.daily', fmt(p.dailyPlayed)],
    ['st.online', `${fmt(p.onlineMatches)} (${fmt(p.onlineWins)})`],
    ['st.favorite', fav ? getTable(fav).name : t('st.none')],
  ];
  return (
    <Modal title={t('st.title')} onClose={onClose} wide>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'stats'} className={tab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>
          {t('st.tab.stats')}
        </button>
        <button role="tab" aria-selected={tab === 'ach'} className={tab === 'ach' ? 'active' : ''} onClick={() => setTab('ach')}>
          {t('st.tab.ach')} ({unlocked}/{ACHIEVEMENTS.length})
        </button>
      </div>
      {tab === 'stats' ? (
        <dl className="stats-grid">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{t(k)}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <>
          <p className="hint">{t('st.unlocked', { n: unlocked, total: ACHIEVEMENTS.length })}</p>
          <ul className="ach-list">
            {ACHIEVEMENTS.map((a) => {
              const when = p.unlocked[a.id];
              return (
                <li key={a.id} className={when ? 'got' : 'locked'}>
                  <span className="ach-icon" aria-hidden="true">
                    {when ? a.icon : '🔒'}
                  </span>
                  <span className="ach-text">
                    <b>{t(`ach.${a.id}` as TKey)}</b>
                    <small>{t(`ach.${a.id}.desc` as TKey)}</small>
                  </span>
                  <span className="ach-date">{when ? new Date(when).toLocaleDateString(locale()) : t('st.locked')}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="modal-actions">
        <button
          className="btn ghost"
          onClick={() => {
            if (!window.confirm(t('st.resetConfirm'))) return;
            resetProfile();
            setP(loadProfile());
          }}
        >
          {t('st.reset')}
        </button>
        <button className="btn primary" onClick={onClose}>
          {t('common.done')}
        </button>
      </div>
    </Modal>
  );
}
