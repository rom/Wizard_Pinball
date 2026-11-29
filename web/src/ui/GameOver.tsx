import { useEffect, useRef, useState } from 'react';
import { addLocal, cleanName, fetchGlobal, localScores, qualifies, saveName, savedName, submitGlobal } from '../game/highscores';
import type { ScoreEntry } from '../game/highscores';
import type { Difficulty } from '../game/types';
import { ScoreList } from './HighScores';

export function GameOver({
  score,
  tableId,
  difficulty,
  onPlayAgain,
  onMenu,
  onNewHighScore,
}: {
  score: number;
  tableId: string;
  difficulty: Difficulty;
  onPlayAgain: () => void;
  onMenu: () => void;
  onNewHighScore: () => void;
}) {
  const [local, setLocal] = useState(() => localScores(tableId, difficulty));
  const [prevBest] = useState(() => localScores(tableId, difficulty)[0]?.score ?? 0);
  const [global, setGlobal] = useState<ScoreEntry[] | null>(null);
  const [name, setName] = useState(savedName());
  const [saved, setSaved] = useState<ScoreEntry | null>(null);
  const [entering, setEntering] = useState(() => qualifies(localScores(tableId, difficulty), score));
  const inputRef = useRef<HTMLInputElement>(null);
  const announced = useRef(false);

  useEffect(() => {
    let live = true;
    void fetchGlobal(tableId, difficulty).then((g) => {
      if (!live) return;
      setGlobal(g);
      if (g && qualifies(g, score)) setEntering((e) => e || !saved);
    });
    return () => {
      live = false;
    };
  }, [tableId, difficulty, score]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (entering && !announced.current) {
      announced.current = true;
      onNewHighScore();
    }
    if (entering) inputRef.current?.focus();
  }, [entering, onNewHighScore]);

  const submit = async () => {
    const n = cleanName(name) || 'WIZARD';
    saveName(n);
    const entry: ScoreEntry = { name: n, score, table: tableId, difficulty, date: new Date().toISOString() };
    addLocal(entry);
    setLocal(localScores(tableId, difficulty));
    setSaved(entry);
    setEntering(false);
    const res = await submitGlobal(entry);
    if (res) setGlobal(res.entries);
  };

  const isBest = score > prevBest;

  return (
    <div className="overlay gameover" role="dialog" aria-label="Game over">
      <div className="panel">
        <h1 className="neon-title">GAME OVER</h1>
        <div className="final-score">{score.toLocaleString('en-US')}</div>
        {entering ? (
          <form
            className="name-entry"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <p className="new-hs">{isBest ? '★ NEW HIGH SCORE ★' : 'You made the high score list!'}</p>
            <label>
              Enter your name
              <input ref={inputRef} value={name} maxLength={12} onChange={(e) => setName(e.target.value)} placeholder="WIZARD" autoComplete="nickname" />
            </label>
            <button className="btn primary" type="submit">
              Save score
            </button>
          </form>
        ) : (
          <div className="score-cols">
            <section>
              <h3>This device</h3>
              <ScoreList entries={local} highlight={saved} empty="" />
            </section>
            <section>
              <h3>Server</h3>
              <ScoreList entries={global} highlight={saved} empty="Server unavailable" />
            </section>
          </div>
        )}
        <div className="modal-actions center">
          <button className="btn primary" onClick={onPlayAgain} disabled={entering}>
            Play again
          </button>
          <button className="btn ghost" onClick={onMenu}>
            Main menu
          </button>
        </div>
      </div>
    </div>
  );
}
