import { useCallback, useEffect, useRef, useState } from 'react';
import { addLocal, cleanName, fetchGlobal, localScores, qualifies, saveName, savedName, submitGlobal } from '../game/highscores';
import type { ScoreEntry } from '../game/highscores';
import type { Difficulty } from '../game/types';
import { ScoreList } from './HighScores';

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
}: {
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
    const n = cleanName(name) || (multi ? `PLAYER ${i + 1}` : 'WIZARD');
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
    <div className="overlay gameover" role="dialog" aria-label="Game over">
      <div className="panel">
        <h1 className="neon-title">GAME OVER</h1>
        {multi ? (
          <>
            <p className="winner">{winners.length > 1 ? `TIE · ${winners.map((i) => `PLAYER ${i + 1}`).join(' & ')}` : `PLAYER ${winners[0] + 1} WINS!`}</p>
            <ol className="player-results">
              {ranking.map(({ s, i }, rank) => (
                <li key={i} className={s === best ? 'win' : ''}>
                  <span className="rank">{rank + 1}</span>
                  <span className="name">Player {i + 1}</span>
                  <span className="score">{s.toLocaleString('en-US')}</span>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <div className="final-score">{scores[0].toLocaleString('en-US')}</div>
        )}
        {extra}
        {entering >= 0 ? (
          <form
            className="name-entry"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <p className="new-hs">
              {multi ? `PLAYER ${entering + 1} – ` : ''}
              {scores[entering] > prevBest ? '★ NEW HIGH SCORE ★' : 'You made the high score list!'}
            </p>
            <label>
              {multi ? `Player ${entering + 1}, enter your name` : 'Enter your name'}
              <input ref={inputRef} value={name} maxLength={12} onChange={(e) => setName(e.target.value)} placeholder={multi ? `PLAYER ${entering + 1}` : 'WIZARD'} autoComplete="nickname" />
            </label>
            <div className="modal-actions center">
              <button className="btn primary" type="submit">
                Save score
              </button>
              <button className="btn ghost" type="button" onClick={() => setDone((d) => [...d, entering])}>
                Skip
              </button>
            </div>
          </form>
        ) : (
          <div className="score-cols">
            <section>
              <h3>This device</h3>
              <ScoreList entries={local} highlight={highlight} empty="" />
            </section>
            <section>
              <h3>Server</h3>
              <ScoreList entries={global} highlight={highlight} empty="Server unavailable" />
              {serverNote && <p className="hint">{serverNote}</p>}
            </section>
          </div>
        )}
        <div className="modal-actions center">
          <button className="btn primary" onClick={onPlayAgain} disabled={entering >= 0}>
            Play again
          </button>
          <button className="btn ghost" onClick={onMenu}>
            Main menu <small>(Esc)</small>
          </button>
        </div>
      </div>
    </div>
  );
}
