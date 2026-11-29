import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameController } from './game/controller';
import { bestLocal } from './game/highscores';
import { DIFFICULTIES, DIFFICULTY_PRESETS, keyLabel, loadSettings, saveSettings } from './game/settings';
import { songFor } from './game/songs';
import { TABLES, getTable } from './game/tables';
import type { Action, Settings } from './game/types';
import { Backbox, useHud } from './ui/Backbox';
import { GameOver } from './ui/GameOver';
import { HighScores } from './ui/HighScores';
import { Logo, Emblem } from './ui/Logo';
import { Modal } from './ui/Modal';
import { OnlineDialog, OnlineScoreboard, useOnlineRoom } from './ui/Online';
import type { OnlineSession } from './game/online';
import { SettingsPanel } from './ui/SettingsPanel';
import { TablePreview } from './ui/TablePreview';
import { fmt, setLang, t } from './i18n';
import { messageText } from './i18n/messages';

type ModalKind = 'settings' | 'scores' | 'help' | 'online' | null;

function useMedia(q: string) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const f = () => setM(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, [q]);
  return m;
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  // the language is global state for t(); set it before rendering
  setLang(settings.language);
  const controller = useMemo(() => new GameController(settings), []); // eslint-disable-line react-hooks/exhaustive-deps
  const hud = useHud(controller);
  const [menuOpen, setMenuOpen] = useState(true);
  const [modal, setModal] = useState<ModalKind>(null);
  const [gameOverScores, setGameOverScores] = useState<number[] | null>(null);
  const [best, setBest] = useState(() => bestLocal(settings.tableId, settings.difficulty));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvas3dRef = useRef<HTMLCanvasElement>(null);
  const [activeView, setActiveView] = useState<'2d' | '3d'>('2d');
  const [viewError, setViewError] = useState<string | null>(null);
  const [suggest2D, setSuggest2D] = useState(false);
  const fpsRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const compact = useMedia('(max-aspect-ratio: 1/1)');
  const coarse = useMedia('(pointer: coarse)');
  const table = getTable(settings.tableId);
  const inGame = (hud.phase === 'playing' || hud.phase === 'bonus') && !hud.demo;
  const [attractFull, setAttractFull] = useState(false);
  // online head-to-head
  const [online, setOnline] = useState<OnlineSession | null>(null);
  const room = useOnlineRoom(online);
  const [countdown, setCountdown] = useState<number | null>(null);
  const onlineStarted = useRef(false);
  const [inviteCode] = useState(() => new URLSearchParams(location.search).get('room') ?? '');
  const onMenu = menuOpen && !inGame && gameOverScores === null && modal === null;

  // --- controller wiring
  useEffect(() => {
    const c = canvasRef.current;
    const c3 = canvas3dRef.current;
    const w = wrapRef.current;
    if (!c || !c3 || !w) return;
    controller.onViewChanged = () => {
      setActiveView(controller.activeView);
      setViewError(controller.view3dError);
      setSuggest2D(controller.suggest2D);
    };
    controller.attach(c, c3);
    const ro = new ResizeObserver(() => {
      const r = w.getBoundingClientRect();
      controller.resize(r.width, r.height);
    });
    ro.observe(w);
    return () => {
      ro.disconnect();
      controller.detach();
    };
  }, [controller]);

  const startGame = useCallback(
    (players?: number) => {
      setAttractFull(false);
      setMenuOpen(false);
      setGameOverScores(null);
      setModal(null);
      controller.startGame(players);
    },
    [controller],
  );

  const leaveOnline = useCallback(() => {
    online?.leave();
    setOnline(null);
    onlineStarted.current = false;
    setCountdown(null);
  }, [online]);

  // an invite link (?room=CODE) opens the online dialog with the code filled in
  useEffect(() => {
    if (inviteCode) setModal('online');
  }, [inviteCode]);

  // leave the room when the page closes
  useEffect(() => {
    if (!online) return;
    const bye = () => online.leave();
    window.addEventListener('pagehide', bye);
    return () => window.removeEventListener('pagehide', bye);
  }, [online]);

  // the host started the match: load the room's table and count down together
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const roomPlaying = room?.status === 'playing';
  useEffect(() => {
    if (!online || !roomPlaying || onlineStarted.current) return;
    onlineStarted.current = true;
    setModal(null);
    setGameOverScores(null);
    const r = online.room;
    const cur = settingsRef.current;
    if (r.table !== cur.tableId || r.difficulty !== cur.difficulty || r.balls !== cur.ballsPerGame) {
      const next = { ...cur, tableId: r.table, difficulty: r.difficulty, ballsPerGame: r.balls };
      setSettings(next);
      saveSettings(next);
      controller.applySettings(next);
    }
    let timer: ReturnType<typeof setTimeout>;
    let finished = false;
    const tick = () => {
      const ms = online.msUntilStart();
      if (ms <= 0) {
        finished = true;
        setCountdown(null);
        startGame(1);
        return;
      }
      setCountdown(Math.ceil(ms / 1000));
      timer = setTimeout(tick, Math.min(250, ms));
    };
    timer = setTimeout(tick, 0);
    return () => {
      clearTimeout(timer);
      // interrupted before play began (e.g. React re-running effects): allow a restart
      if (!finished) onlineStarted.current = false;
    };
  }, [online, roomPlaying, controller, startGame]);

  // report our score to the room
  useEffect(() => {
    if (!online || !room || room.status !== 'playing' || !onlineStarted.current || countdown !== null || hud.demo) return;
    online.progress(hud.score, Math.max(1, hud.ball), hud.phase === 'gameOver');
  }, [online, room, countdown, hud.score, hud.ball, hud.phase, hud.demo]);

  useEffect(() => {
    controller.onGameOver = (scores) => setTimeout(() => setGameOverScores(scores), 900);
    controller.onStartRequest = startGame;
  }, [controller, startGame]);

  useEffect(() => {
    controller.inputBlocked = modal !== null;
  }, [controller, modal]);

  // Attract mode: the demo plays behind the menu; after 20 s idle it goes full screen.
  useEffect(() => {
    const wantDemo = settings.attractMode && menuOpen && !inGame && gameOverScores === null;
    if (wantDemo) controller.startDemo();
    else if (!inGame) controller.stopDemo();
  }, [controller, settings.attractMode, menuOpen, inGame, gameOverScores, settings.tableId, settings.difficulty]);

  useEffect(() => {
    controller.onDemoInterrupt = () => setAttractFull(false);
    if (!onMenu || !settings.attractMode) {
      setAttractFull(false);
      return;
    }
    let timer = setTimeout(() => setAttractFull(true), 20000);
    const activity = (ev: Event) => {
      clearTimeout(timer);
      if (ev.type !== 'pointermove') setAttractFull(false);
      timer = setTimeout(() => setAttractFull(true), 20000);
    };
    const evs = ['keydown', 'pointerdown', 'pointermove', 'wheel'];
    evs.forEach((n) => window.addEventListener(n, activity));
    return () => {
      clearTimeout(timer);
      evs.forEach((n) => window.removeEventListener(n, activity));
    };
  }, [controller, onMenu, settings.attractMode]);

  useEffect(() => {
    setBest(bestLocal(settings.tableId, settings.difficulty));
  }, [settings.tableId, settings.difficulty, gameOverScores]);

  // the mute / music keys change settings inside the controller
  useEffect(() => {
    controller.onSettingsChanged = (next) => {
      setSettings(next);
      saveSettings(next);
    };
  }, [controller]);
  const muted = settings.muted;

  // Screen-reader announcements: game messages, turns and the final result (never the demo).
  const [announcement, setAnnouncement] = useState('');
  const lastAnnounced = useRef('');
  useEffect(() => {
    if (!settings.announce || hud.demo) return;
    let text = '';
    if (hud.phase === 'gameOver') {
      const scores = hud.scores.split(',').map(Number);
      text = `${t('go.title')}. ${scores.map((sc, i) => (scores.length > 1 ? `${t('common.playerN', { n: i + 1 })}: ${fmt(sc)}` : fmt(sc))).join('. ')}.`;
    } else if (hud.message) {
      const m = messageText(hud.message, hud.messageParams);
      text = `${m.main}${m.sub ? `. ${m.sub}` : ''}.`;
      if (/^(firstBall|nextBall|nextPlayer|shootAgain)/.test(hud.message)) text += ` ${fmt(hud.score)}.`;
    }
    if (text && text !== lastAnnounced.current) {
      lastAnnounced.current = text;
      setAnnouncement(text);
    }
  }, [settings.announce, hud.demo, hud.phase, hud.message, hud.messageParams, hud.score, hud.scores]);

  useEffect(() => {
    controller.fpsEl = settings.showFps ? fpsRef.current : null;
  }, [controller, settings.showFps]);

  const updateSettings = useCallback(
    (next: Settings) => {
      const structural = next.tableId !== settings.tableId || next.difficulty !== settings.difficulty;
      setSettings(next);
      saveSettings(next);
      controller.applySettings(next);
      if (structural) {
        setGameOverScores(null);
        if (!menuOpen) setMenuOpen(true);
      }
    },
    [controller, settings, menuOpen],
  );

  const openModal = (m: ModalKind) => {
    if (inGame && !hud.paused) controller.setPaused(true);
    setModal(m);
  };

  const toggleMute = () => controller.setMuted(!settings.muted);
  const toggleMusic = () => controller.setMusicEnabled(!settings.musicEnabled);

  const quitToMenu = () => {
    controller.resetTable();
    setGameOverScores(null);
    setMenuOpen(true);
    setModal(null);
  };

  const k = (a: Action) => settings.keys[a].map(keyLabel).join(' or ') || 'unbound';

  const touchBtn = (a: Action) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      controller.virtualPress(a, true);
    },
    onPointerUp: () => controller.virtualPress(a, false),
    onPointerCancel: () => controller.virtualPress(a, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  return (
    <div
      className={`app theme-${table.theme.pattern} ${settings.reduceMotion ? 'reduce-motion' : ''} ${settings.highContrast ? 'high-contrast' : ''} ${settings.largeText ? 'large-text' : ''}`}
      style={{ ['--neon' as string]: table.theme.neon, ['--accent' as string]: table.theme.accent, ['--glow' as string]: table.theme.glow }}>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {settings.announce ? announcement : ''}
      </div>
      <header className="topbar">
        <button className="brand" onClick={() => (inGame ? openModal('help') : setMenuOpen(true))} aria-label="Wizard Pinball">
          <Emblem size={26} className="brand-emblem" />
          <span>Wizard Pinball</span>
        </button>
        <span className="topbar-table">
          {table.name} · {DIFFICULTY_PRESETS[settings.difficulty].label}
        </span>
        <nav className="topbar-actions">
          {inGame && (
            <button className="icon-btn" onClick={() => controller.togglePause()} aria-label={hud.paused ? 'Resume' : 'Pause'} title={`Pause (${k('pause')})`}>
              {hud.paused ? <IconPlay /> : <IconPause />}
            </button>
          )}
          <button className="icon-btn" onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} title={`Mute (${k('mute')})`}>
            {muted ? <IconMuted /> : <IconSound />}
          </button>
          <button
            className={`icon-btn ${settings.musicEnabled ? '' : 'off'}`}
            onClick={toggleMusic}
            aria-label={settings.musicEnabled ? 'Turn music off' : 'Turn music on'}
            aria-pressed={settings.musicEnabled}
            title={`Music (${k('music')})`}
          >
            <IconMusic />
          </button>
          <button
            className="icon-btn view-btn"
            onClick={() => controller.setView(settings.view === '3d' ? '2d' : '3d')}
            aria-label={settings.view === '3d' ? 'Switch to 2D view' : 'Switch to 3D view'}
            title={`2D / 3D view (${k('view')})`}
          >
            {settings.view === '3d' ? '3D' : '2D'}
          </button>
          <button className="icon-btn" onClick={() => openModal('scores')} aria-label="High scores" title="High scores">
            <IconTrophy />
          </button>
          <button className="icon-btn" onClick={() => openModal('settings')} aria-label="Settings" title="Settings">
            <IconGear />
          </button>
          <button className="icon-btn" onClick={() => openModal('help')} aria-label="How to play" title="How to play">
            ?
          </button>
        </nav>
      </header>

      <main className={`stage ${compact ? 'compact' : ''} ${activeView === '3d' ? 'view3d' : ''}`}>
        <Backbox online={online && room && room.status !== 'lobby' ? <OnlineScoreboard room={room} me={online.playerId} /> : null} controller={controller} settings={settings} tableName={table.name} best={best} compact={compact} table={table} />
        <div className="table-col">
          <div className="table-wrap" ref={wrapRef}>
            <canvas ref={canvasRef} className="table-canvas" role="img" aria-label={`${table.name} pinball table (2D)`} />
            <canvas ref={canvas3dRef} className="table-canvas3d" style={{ display: 'none' }} role="img" aria-label={`${table.name} pinball table (3D)`} />
            {viewError && settings.view === '3d' && <div className="view-error">3D view unavailable ({viewError}) – showing 2D</div>}
            {settings.showFps && <div className="fps-counter" ref={fpsRef} aria-hidden="true" />}
            {countdown !== null && (
              <div className="countdown" role="status" aria-live="assertive">
                <small>Online match starts in</small>
                <strong key={countdown}>{countdown}</strong>
              </div>
            )}
            {suggest2D && settings.view === '3d' && (
              <div className="slow-toast" role="status">
                <span>3D is running slowly on this device, even at low quality.</span>
                <button className="btn primary" onClick={() => controller.setView('2d')}>
                  Switch to 2D
                </button>
                <button
                  className="btn ghost"
                  onClick={() => {
                    controller.suggest2D = false;
                    setSuggest2D(false);
                  }}
                >
                  Keep 3D
                </button>
              </div>
            )}
            {hud.paused && modal === null && (
              <div className="overlay pause">
                <div className="panel small">
                  <h1 className="neon-title">PAUSED</h1>
                  <button className="btn primary" onClick={() => controller.setPaused(false)} autoFocus>
                    Resume
                  </button>
                  <button className="btn" onClick={() => startGame()}>
                    Restart game
                  </button>
                  <button className="btn" onClick={() => openModal('settings')}>
                    Settings
                  </button>
                  <button className="btn ghost" onClick={quitToMenu}>
                    Quit to menu
                  </button>
                </div>
              </div>
            )}
            {coarse && settings.showTouchHints && inGame && hud.ballInShooter && !hud.paused && (
              <div className="touch-hint">Tap left / right half for flippers · hold LAUNCH to pull the plunger</div>
            )}
          </div>
          {coarse && (
            <div className="touch-bar">
              <button className="touch-btn" {...touchBtn('leftFlipper')} aria-label="Left flipper">
                ◀ FLIP
              </button>
              <button className="touch-btn launch" {...touchBtn('plunger')} aria-label="Plunger">
                LAUNCH
              </button>
              <button className="touch-btn" {...touchBtn('rightFlipper')} aria-label="Right flipper">
                FLIP ▶
              </button>
            </div>
          )}
        </div>
      </main>

      {onMenu && attractFull && (
        <div className="attract" onPointerDown={() => setAttractFull(false)}>
          <div className="attract-logo">
            <Logo layout="stacked" />
          </div>
          <div className="attract-press">
            <span className="blink">PRESS {k('start').toUpperCase()} TO PLAY</span>
            <small>any key or tap for the menu</small>
          </div>
        </div>
      )}

      {onMenu && !attractFull && (
        <div className="overlay menu">
          <div className="panel menu-panel">
            <h1 className="logo">
              <Logo layout="stacked" />
            </h1>
            <p className="menu-sub">Choose your table</p>
            <div className="table-cards">
              {TABLES.map((t) => (
                <button
                  key={t.id}
                  className={`table-card ${t.id === settings.tableId ? 'selected' : ''}`}
                  onClick={() => updateSettings({ ...settings, tableId: t.id })}
                  style={{ ['--card-neon' as string]: t.theme.neon }}
                  aria-pressed={t.id === settings.tableId}
                >
                  <TablePreview layout={t} settings={settings} height={compact ? 120 : 150} />
                  {t.tier === 'premium' && <span className="card-badge">Premium</span>}
                  <span className="card-name">{t.name}</span>
                  <span className="card-tag">{t.tagline}</span>
                  <span className="card-tune">♪ {songFor(t.id).title}</span>
                  <span className="card-best">Best: {bestLocal(t.id, settings.difficulty).toLocaleString('en-US')}</span>
                </button>
              ))}
            </div>
            <div className="menu-options">
            <div className="seg players" role="group" aria-label="Number of players">
              {[1, 2, 3, 4].map((n) => (
                <button key={n} className={settings.players === n ? 'active' : ''} aria-pressed={settings.players === n} onClick={() => updateSettings({ ...settings, players: n })}>
                  {n} {n === 1 ? 'Player' : 'Players'}
                </button>
              ))}
            </div>
            <div className="seg view" role="group" aria-label="View">
              {(
                [
                  ['3d', '3D'],
                  ['2d', '2D'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} className={settings.view === v ? 'active' : ''} aria-pressed={settings.view === v} onClick={() => controller.setView(v)}>
                  {label}
                </button>
              ))}
              {settings.view === '3d' &&
                (
                  [
                    ['realistic', 'Realistic'],
                    ['arcade', 'Arcade'],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    className={`sub ${settings.style3d === v ? 'active' : ''}`}
                    aria-pressed={settings.style3d === v}
                    onClick={() => updateSettings({ ...settings, style3d: v })}
                  >
                    {label}
                  </button>
                ))}
            </div>
            <div className="seg diff">
              {DIFFICULTIES.map((d) => (
                <button key={d} className={settings.difficulty === d ? 'active' : ''} onClick={() => updateSettings({ ...settings, difficulty: d })}>
                  {DIFFICULTY_PRESETS[d].label}
                </button>
              ))}
            </div>
            </div>
            <div className="menu-actions">
              <button className="btn primary big" onClick={() => startGame()} autoFocus>
                Start game <small>({k('start')})</small>
              </button>
              <button className="btn" onClick={() => setModal('online')}>
                Play online
              </button>
              <button className="btn" onClick={() => setModal('scores')}>
                High scores
              </button>
              <button className="btn" onClick={() => setModal('settings')}>
                Settings
              </button>
              <button className="btn ghost" onClick={() => setModal('help')}>
                How to play
              </button>
            </div>
          </div>
        </div>
      )}

      {gameOverScores !== null && modal === null && (
        <GameOver
          key={gameOverScores.join(',') + settings.tableId}
          scores={gameOverScores}
          tableId={settings.tableId}
          difficulty={settings.difficulty}
          onPlayAgain={() => {
            if (online) leaveOnline();
            startGame();
          }}
          onMenu={() => {
            if (online) leaveOnline();
            setGameOverScores(null);
            setMenuOpen(true);
          }}
          onNewHighScore={() => controller.sound.fanfare()}
          session={controller.sessionId}
          extra={online && room ? <OnlineScoreboard room={room} me={online.playerId} final /> : undefined}
        />
      )}

      {modal === 'settings' && <SettingsPanel settings={settings} onChange={updateSettings} onClose={() => setModal(null)} inGame={inGame} viewError={viewError} />}
      {modal === 'online' && (
        <OnlineDialog
          settings={settings}
          session={online}
          onSession={(sess) => {
            onlineStarted.current = false;
            setOnline(sess);
          }}
          onClose={() => setModal(null)}
          initialCode={inviteCode}
        />
      )}
      {modal === 'scores' && <HighScores tableId={settings.tableId} difficulty={settings.difficulty} onClose={() => setModal(null)} />}
      {modal === 'help' && (
        <Modal title="How to play" onClose={() => setModal(null)} wide>
          <div className="help">
            <section>
              <h3>Controls</h3>
              <ul>
                <li>
                  <b>Flippers:</b> {k('leftFlipper')} (left), {k('rightFlipper')} (right)
                </li>
                <li>
                  <b>Plunger:</b> hold {k('plunger')} to pull back – the longer you hold, the harder the launch. Release to fire.
                </li>
                <li>
                  <b>Nudge:</b> {k('nudgeLeft')} / {k('nudgeUp')} / {k('nudgeRight')} – careful, too many nudges TILT.
                </li>
                <li>
                  <b>Start:</b> {k('start')} · <b>Pause:</b> {k('pause')} · <b>Mute:</b> {k('mute')} · <b>Music:</b> {k('music')} · <b>2D/3D:</b> {k('view')}
                </li>
                <li>
                  <b>Touch:</b> tap the left/right half of the table for the flippers; hold the shooter lane or the LAUNCH button for the plunger.
                </li>
              </ul>
            </section>
            <section>
              <h3>Rules</h3>
              <ul>
                <li>Light all top rollover lanes to raise the end-of-ball bonus multiplier. Flippers rotate the lit lanes.</li>
                <li>Knock down all three drop targets for the target bank bonus (grows with each completion).</li>
                <li>Bank and stand-up group completions, ramp shots, saucers, toys and the captive ball advance multiball. During multiball everything scores double and ramps, saucers and toys award a JACKPOT.</li>
                <li>On tables with a ball lock, those shots light the LOCK instead. Shoot the lock saucer to lock balls; when enough are locked, multiball starts.</li>
                <li>Spinners score for every revolution, stand-up targets stay up and light, and the dragon has to be hit several times to defeat it.</li>
                <li>A ball drained in the ball-save window is returned. Outlanes are dangerous – return lanes feed the flippers.</li>
                <li>The game ends when your last ball drains. Beat the high score to enter your name.</li>
                <li>Multi-player: choose 2–4 players on the menu. Players take turns, one ball each, and keep their own score, lit lanes, targets and locks between turns. Highest score wins.</li>
              </ul>
            </section>
          </div>
        </Modal>
      )}
    </div>
  );
}

const svg = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const IconPause = () => (
  <svg {...svg}>
    <path d="M8 5v14M16 5v14" />
  </svg>
);
const IconPlay = () => (
  <svg {...svg}>
    <path d="M7 5l12 7-12 7z" />
  </svg>
);
const IconSound = () => (
  <svg {...svg}>
    <path d="M4 9v6h4l5 4V5L8 9z" />
    <path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" />
  </svg>
);
const IconMuted = () => (
  <svg {...svg}>
    <path d="M4 9v6h4l5 4V5L8 9z" />
    <path d="M17 9l5 6M22 9l-5 6" />
  </svg>
);
const IconMusic = () => (
  <svg {...svg}>
    <path d="M9 18V5l11-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="17" cy="16" r="3" />
  </svg>
);
const IconTrophy = () => (
  <svg {...svg}>
    <path d="M8 4h8v5a4 4 0 01-8 0zM8 6H4a3 3 0 004 4M16 6h4a3 3 0 01-4 4M12 13v4M8 20h8M9 17h6" />
  </svg>
);
const IconGear = () => (
  <svg {...svg}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
  </svg>
);
