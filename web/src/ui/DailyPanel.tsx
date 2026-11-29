import { useEffect, useState } from 'react';
import { dailyFor, msUntilNextDaily } from '../game/daily';
import type { DailyChallenge } from '../game/daily';
import { fetchGlobal, localScores } from '../game/highscores';
import type { ScoreEntry } from '../game/highscores';
import { getTable } from '../game/tables';
import type { Settings } from '../game/types';
import { fmt, locale, t } from '../i18n';
import { ScoreList } from './HighScores';
import { Modal } from './Modal';
import { TablePreview } from './TablePreview';

/** Today's daily challenge: the table, the twist, your best and the leaderboard. */
export function DailyPanel({ settings, onPlay, onClose }: { settings: Settings; onPlay: (d: DailyChallenge) => void; onClose: () => void }) {
  const [daily] = useState(() => dailyFor());
  const [global, setGlobal] = useState<ScoreEntry[] | null | undefined>(undefined);
  const [left, setLeft] = useState(() => msUntilNextDaily());
  const table = getTable(daily.tableId);
  const best = localScores(daily.id, daily.difficulty)[0]?.score ?? 0;

  useEffect(() => {
    let live = true;
    void fetchGlobal(daily.id, daily.difficulty).then((g) => live && setGlobal(g));
    const id = setInterval(() => setLeft(msUntilNextDaily()), 30_000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [daily]);

  const date = new Date(`${daily.date}T12:00:00Z`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const mins = Math.floor(left / 60000);

  return (
    <Modal title={t('daily.title')} onClose={onClose} wide>
      <div className="daily">
        <div className="daily-card" style={{ ['--card-neon' as string]: table.theme.neon }}>
          <TablePreview layout={table} settings={{ ...settings, ...daily.overrides }} height={190} />
          <div className="daily-info">
            <p className="daily-date">{t('daily.date', { date })}</p>
            <h3 className="daily-table">
              {table.name} · {t(`difficulty.${daily.difficulty}`)}
            </h3>
            <div className="daily-twist">
              <small>{t('daily.twist')}</small>
              <b>{t(`twist.${daily.twist}`)}</b>
              <span>{t(`twist.${daily.twist}.desc`)}</span>
            </div>
            <p className="hint">{t('daily.rules')}</p>
            <p className="daily-best">{best > 0 ? t('daily.best', { score: fmt(best) }) : t('daily.noBest')}</p>
            <button className="btn primary big" onClick={() => onPlay(daily)} autoFocus>
              {t('daily.play')}
            </button>
            <p className="hint">{t('daily.next', { h: Math.floor(mins / 60), m: mins % 60 })}</p>
          </div>
        </div>
        <section>
          <h3>{t('daily.board')}</h3>
          {global === undefined ? <p className="hint">{t('common.loading')}</p> : <ScoreList entries={global} empty={t('hs.unavailable')} />}
        </section>
      </div>
    </Modal>
  );
}
