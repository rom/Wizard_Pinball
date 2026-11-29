import { useEffect, useState } from 'react';
import { fetchGlobal, localScores } from '../game/highscores';
import type { ScoreEntry } from '../game/highscores';
import { DIFFICULTIES } from '../game/settings';
import { fmt, t } from '../i18n';
import { allTables } from '../game/customTables';
import type { Difficulty } from '../game/types';
import { Modal } from './Modal';

export function ScoreList({ entries, highlight, empty }: { entries: ScoreEntry[] | null; highlight?: ScoreEntry | null; empty: string }) {
  if (entries === null) return <p className="hint">{empty}</p>;
  if (entries.length === 0) return <p className="hint">{t('hs.empty')}</p>;
  return (
    <ol className="score-list">
      {entries.map((e, i) => {
        const hi = highlight && e.name === highlight.name && e.score === highlight.score && e.date === highlight.date;
        return (
          <li key={`${e.name}-${e.score}-${e.date}-${i}`} className={hi ? 'hi' : ''}>
            <span className="rank">{i + 1}</span>
            <span className="name">{e.name}</span>
            <span className="score">{fmt(e.score)}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function HighScores({ tableId, difficulty, onClose }: { tableId: string; difficulty: Difficulty; onClose: () => void }) {
  const [table, setTable] = useState(tableId);
  const [diff, setDiff] = useState<Difficulty>(difficulty);
  const [global, setGlobal] = useState<ScoreEntry[] | null | undefined>(undefined);
  const local = localScores(table, diff);

  useEffect(() => {
    let live = true;
    setGlobal(undefined);
    void fetchGlobal(table, diff).then((g) => live && setGlobal(g));
    return () => {
      live = false;
    };
  }, [table, diff]);

  return (
    <Modal title={t('hs.title')} onClose={onClose} wide>
      <div className="tabs" role="tablist">
        {allTables().map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === table} className={t.id === table ? 'active' : ''} onClick={() => setTable(t.id)}>
            {t.name}
          </button>
        ))}
      </div>
      <div className="seg small">
        {DIFFICULTIES.map((d) => (
          <button key={d} className={d === diff ? 'active' : ''} onClick={() => setDiff(d)}>
            {t(`difficulty.${d}`)}
          </button>
        ))}
      </div>
      <div className="score-cols">
        <section>
          <h3>{t('hs.device')}</h3>
          <ScoreList entries={local} empty="" />
        </section>
        <section>
          <h3>{t('hs.server')}</h3>
          {global === undefined ? <p className="hint">{t('common.loading')}</p> : <ScoreList entries={global} empty={t('hs.unavailable')} />}
        </section>
      </div>
    </Modal>
  );
}
