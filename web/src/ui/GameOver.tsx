import { useCallback, useEffect, useRef, useState } from 'react';
import { addLocal, cleanName, fetchGlobal, localScores, qualifies, saveName, savedName, submitGlobal } from '../game/highscores';
import type { ScoreEntry } from '../game/highscores';
import type { Difficulty } from '../game/types';
import { ScoreList } from './HighScores';
import { ACHIEVEMENTS } from '../game/stats';
import { fmt, t } from '../i18n';

/**
 * Game-over screen. With several players it ranks them, names the winner and
 * lets every player who made a high-score list enter a name, one after another.
 */
export function GameOver({
  scores,
  tableId,
  difficulty,
  onPlayAgain,
  onMenu,
  onNewHighScore,
  session,
  extra,
  achievements = [],
}: {
  /** Achievements unlocked by this game. */
  achievements?: string[];
  /** Server game session (see highscores.startSession). */
  session: Promise<string | null>;
  /** Extra content (online match results). */
  extra?: React.ReactNode;
  scores: number[];
  tableId: string;
  difficulty: Difficulty;
  onPlayAgain: () => void;
  onMenu: () => void;
  onNewHighScore: () => void;
}) {
  const multi = scores.length > 1;
  const [local, setLocal] = useState(() => localScores(tableId, difficulty));
  const [prevBest] = useState(() => localScores(tableId, difficulty)[0]?.score ?? 0);
  const [global, setGlobal] = useState<ScoreEntry[] | null>(null);
  const [saved, setSaved] = useState<ScoreEntry[]>([]);
  /** Players already offered name entry (saved or skipped). */
  const [done, setDone] = useState<number[]>([]);
  const [name, setName] = useState('');
  const [serverNote, setServerNote] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const announced = useRef(false);

  // Esc leaves the game-over screen for the main menu
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onMenu();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onMenu]);

  useEffect(() => {
    let live = true;
    void fetchGlobal(tableId, difficulty).then((g) => live && setGlobal(g));
    return () => {
      live = false;
    };
  }, [tableId, difficulty]);

  // next player (in turn order) whose score makes a list
  const entering = scores.findIndex((s, i) => !done.includes(i) && (qualifies(local, s) || (global !== null && qualifies(global, s))));

  useEffect(() => {
    if (entering < 0) return;
    setName(savedName(entering));
    if (!announced.current) {
      announced.current = true;
      onNewHighScore();
    }
    inputRef.current?.focus();
  }, [entering, onNewHighScore]);

  const submit = useCallback(async () => {
    if (entering < 0) return;
    const i = entering;
    const n = cleanName(name) || (multi ? t('common.playerN', { n: i + 1 }).toUpperCase() : 'WIZARD');
    saveName(n, i);
    const entry: ScoreEntry = { name: n, score: scores[i], table: tableId, difficulty, date: new Date().toISOString() };
    addLocal(entry);
    setLocal(localScores(tableId, difficulty));
    setSaved((sv) => [...sv, entry]);
    setDone((d) => [...d, i]);
    const res = await submitGlobal(entry, await session, i);
    if (res.ok) setGlobal(res.entries);
    else setServerNote(res.reason);
  }, [entering, name, multi, scores, tableId, difficulty, session]);

  const best = Math.max(...scores);
  const winners = scores.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
  const ranking = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s);
  const highlight = saved[saved.length - 1] ?? null;

  return (
    <div className="overlay gameover" role="dialog" aria-label={t('go.title')}>
      <div className="panel">
        <h1 className="neon-title">{t('go.title')}</h1>
        {multi ? (
          <>
            <p className="winner">{winners.length > 1 ? t('go.tie', { names: winners.map((i) => t('common.playerN', { n: i + 1 }).toUpperCase()).join(' & ') }) : t('go.wins', { n: winners[0] + 1 })}</p>
            <ol className="player-results">
              {ranking.map(({ s, i }, rank) => (
                <li key={i} className={s === best ? 'win' : ''}>
                  <span className="rank">{rank + 1}</span>
                  <span className="name">{t('common.playerN', { n: i + 1 })}</span>
                  <span className="score">{fmt(s)}</span>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <div className="final-score">{fmt(scores[0])}</div>
        )}
        {extra}
        {achievements.length > 0 && (
          <div className="ach-unlocked" role="status">
            <h3>{t('go.achievements')}</h3>
            <ul>
              {achievements.map((id) => (
                <li key={id}>
                  <span className="ach-icon" aria-hidden="true">
                    {ACHIEVEMENTS.find((a) => a.id === id)?.icon}
                  </span>
                  <b>{t(`ach.${id}` as never)}</b> <small>{t(`ach.${id}.desc` as never)}</small>
                </li>
              ))}
            </ul>
          </div>
        )}
        {entering >= 0 ? (
          <form
            className="name-entry"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <p className="new-hs">
              {multi ? t('go.playerPrefix', { n: entering + 1 }) : ''}
              {scores[entering] > prevBest ? t('go.newHigh') : t('go.madeList')}
            </p>
            <label>
              {multi ? t('go.enterNamePlayer', { n: entering + 1 }) : t('go.enterName')}
              <input ref={inputRef} value={name} maxLength={12} onChange={(e) => setName(e.target.value)} placeholder={multi ? t('common.playerN', { n: entering + 1 }).toUpperCase() : 'WIZARD'} autoComplete="nickname" />
            </label>
            <div className="modal-actions center">
              <button className="btn primary" type="submit">
                {t('go.saveScore')}
              </button>
              <button className="btn ghost" type="button" onClick={() => setDone((d) => [...d, entering])}>
                {t('common.skip')}
              </button>
            </div>
          </form>
        ) : (
          <div className="score-cols">
            <section>
              <h3>{t('hs.device')}</h3>
              <ScoreList entries={local} highlight={highlight} empty="" />
            </section>
            <section>
              <h3>{t('hs.serverShort')}</h3>
              <ScoreList entries={global} highlight={highlight} empty={t('hs.serverUnavailable')} />
              {serverNote && <p className="hint">{serverNote}</p>}
            </section>
          </div>
        )}
        <div className="modal-actions center">
          <button className="btn primary" onClick={onPlayAgain} disabled={entering >= 0}>
            {t('go.playAgain')}
          </button>
          <button className="btn ghost" onClick={onMenu}>
            {t('go.mainMenu')} <small>(Esc)</small>
          </button>
        </div>
      </div>
    </div>
  );
}
