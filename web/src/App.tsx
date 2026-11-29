import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameController } from './game/controller';
import type { DailyChallenge } from './game/daily';
import { bestLocal } from './game/highscores';
import { DIFFICULTIES, keyLabel, loadSettings, saveSettings } from './game/settings';
import { songFor } from './game/songs';
import { recordGame } from './game/stats';
import type { GameMode } from './game/stats';
import { getTable } from './game/tables';
import { allTables } from './game/customTables';
import { TableEditor } from './editor/TableEditor';
import type { Action, Settings } from './game/types';
import { Backbox, useHud } from './ui/Backbox';
import { DailyPanel } from './ui/DailyPanel';
import { GameOver } from './ui/GameOver';
import { HighScores } from './ui/HighScores';
import { Logo, Emblem } from './ui/Logo';
import { Modal } from './ui/Modal';
import { OnlineDialog, OnlineScoreboard, useOnlineRoom } from './ui/Online';
import type { OnlineSession } from './game/online';
import { SettingsPanel } from './ui/SettingsPanel';
import { StatsPanel } from './ui/StatsPanel';
import { TablePreview } from './ui/TablePreview';
import { Tutorial, tutorialSeen } from './ui/Tutorial';
import { LANGUAGES, fmt, setLang, t, tMaybe } from './i18n';
import type { Lang, TKey } from './i18n';
import { messageText } from './i18n/messages';

type ModalKind = 'settings' | 'scores' | 'help' | 'online' | 'stats' | 'daily' | 'tutorial' | 'editor' | null;

/** What kind of game is running (for stats, high-score lists and "play again"). */
interface CurrentGame {
  mode: GameMode;
  daily?: DailyChallenge;
}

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

interface Toast {
  id: number;
  icon: string;
  text: string;
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  // the language is global state for t(); set it before rendering
  setLang(settings.language);
  const controller = useMemo(() => new GameController(settings), []); // eslint-disable-line react-hooks/exhaustive-deps
  const hud = useHud(controller);
  const [menuOpen, setMenuOpen] = useState(true);
  const [modal, setModal] = useState<ModalKind>(() => (tutorialSeen() || new URLSearchParams(location.search).has('room') ? null : 'tutorial'));
  const [gameOverScores, setGameOverScores] = useState<number[] | null>(null);
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [current, setCurrent] = useState<CurrentGame>({ mode: 'solo' });
  const currentRef = useRef(current);
  currentRef.current = current;
  const daily = current.daily;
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
  // phones held sideways: very little height, so the touch buttons go beside the table
  const landscapePhone = useMedia('(orientation: landscape) and (max-height: 560px)');
  const tableId = daily ? daily.tableId : settings.tableId;
  const difficulty = daily ? daily.difficulty : settings.difficulty;
  const table = getTable(tableId);
  // 'waiting': an online turns match, between our turns
  const inGame = (hud.phase === 'playing' || hud.phase === 'bonus' || hud.phase === 'waiting' || !!hud.spectating) && !hud.demo;
  const [pendingOver, setPendingOver] = useState<number[] | null>(null);
  const pendingRecord = useRef<((onlineWin?: boolean) => void) | null>(null);
  const [attractFull, setAttractFull] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [fullscreen, setFullscreen] = useState(false);
  // online head-to-head
  const [online, setOnline] = useState<OnlineSession | null>(null);
  const room = useOnlineRoom(online);
  const roomRef = useRef(room);
  roomRef.current = room;
  const [countdown, setCountdown] = useState<number | null>(null);
  const onlineStarted = useRef(false);
  const [inviteCode] = useState(() => new URLSearchParams(location.search).get('room') ?? '');
  const onMenu = menuOpen && !inGame && gameOverScores === null && modal === null;

  const toast = useCallback((icon: string, text: string) => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts.slice(-2), { id, icon, text }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 4500);
  }, []);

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

  useEffect(() => {
    controller.onGamepad = (name) => {
      if (name) toast('🎮', t('app.gamepadConnected', { name }));
    };
  }, [controller, toast]);

  const startGame = useCallback(
    (players?: number, game: CurrentGame = { mode: 'solo' }) => {
      setAttractFull(false);
      setMenuOpen(false);
      setGameOverScores(null);
      setUnlocked([]);
      setModal(null);
      const n = players ?? (game.daily ? 1 : undefined);
      const mode: GameMode = game.mode === 'solo' && (n ?? controller.settings.players) > 1 ? 'local' : game.mode;
      setCurrent({ ...game, mode });
      controller.startGame(n, game.daily ? { overrides: game.daily.overrides, scoreTable: game.daily.id } : {});
    },
    [controller],
  );

  const playDaily = useCallback((d: DailyChallenge) => startGame(1, { mode: 'daily', daily: d }), [startGame]);

  const leaveOnline = useCallback(() => {
    controller.stopSpectating();
    controller.onTurnFrame = null;
    controller.onTurnEnd = null;
    setPendingOver(null);
    online?.leave();
    setOnline(null);
    onlineStarted.current = false;
    setCountdown(null);
  }, [online, controller]);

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
        if (online.mode === 'turns') {
          // take turns: our table waits while we watch whoever is playing
          setAttractFull(false);
          setMenuOpen(false);
          setGameOverScores(null);
          setUnlocked([]);
          setCurrent({ mode: 'online' });
          controller.onTurnFrame = (f) => online.sendFrame(f);
          controller.onTurnEnd = ({ score, ballsPlayed, done }) => void online.endTurn(score, ballsPlayed, done).catch(() => {});
          controller.startTurnGame(online.isMyTurn);
          if (!online.isMyTurn) controller.spectate((cb) => online.onFrame((m) => cb(m.frame)));
        } else startGame(1, { mode: 'online' });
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

  // turns mode: play when it is our turn, otherwise watch the active player
  const roomTurn = room?.turn ?? 0;
  const turnsPlaying = !!online && online.mode === 'turns' && roomPlaying;
  useEffect(() => {
    if (!online || !turnsPlaying || !onlineStarted.current || countdown !== null) return;
    if (online.isMyTurn) controller.resumeTurn();
    else if (online.room.currentId) controller.spectate((cb) => online.onFrame((m) => cb(m.frame)));
  }, [online, turnsPlaying, roomTurn, countdown, controller]);

  // turns mode: the game-over screen waits until everybody has finished
  const roomFinished = room?.status === 'finished';
  useEffect(() => {
    if (!pendingOver || (online && !roomFinished)) return;
    controller.stopSpectating();
    const r = roomRef.current;
    const mine = r?.players.find((p) => p.id === online?.playerId)?.score ?? pendingOver[0] ?? 0;
    pendingRecord.current?.(r && online ? r.players.filter((p) => p.id !== online.playerId).every((p) => p.score < mine) : undefined);
    pendingRecord.current = null;
    setGameOverScores(pendingOver);
    setPendingOver(null);
  }, [pendingOver, roomFinished, online, controller]);

  // report our score to the room
  useEffect(() => {
    if (!online || online.mode === 'turns' || !room || room.status !== 'playing' || !onlineStarted.current || countdown !== null || hud.demo) return;
    online.progress(hud.score, Math.max(1, hud.ball), hud.phase === 'gameOver');
  }, [online, room, countdown, hud.score, hud.ball, hud.phase, hud.demo]);

  // game over: record stats, unlock achievements and show the game-over screen
  useEffect(() => {
    controller.onGameOver = (scores) => {
      const game = currentRef.current;
      const f = controller.finishedGame();
      const record = (onlineWin?: boolean) =>
        setUnlocked(
          recordGame({
            tableId: f.tableId,
            difficulty: f.difficulty,
            scores,
            stats: f.stats,
            durationSec: f.durationSec,
            ballsPerGame: f.ballsPerGame,
            mode: game.mode,
            onlineWin,
            custom: getTable(f.tableId).tier === 'custom',
          }),
        );
      if (game.mode === 'online' && online?.mode === 'turns') {
        // the others are still playing: decide the result when the room finishes
        pendingRecord.current = record;
        setTimeout(() => setPendingOver(scores), 900);
        return;
      }
      let onlineWin: boolean | undefined;
      const r = roomRef.current;
      if (game.mode === 'online' && r && online) onlineWin = r.players.filter((p) => p.id !== online.playerId).every((p) => p.score < (scores[0] ?? 0));
      record(onlineWin);
      setTimeout(() => setGameOverScores(scores), 900);
    };
    controller.onStartRequest = () => {
      const game = currentRef.current;
      if (game.daily) playDaily(game.daily);
      else startGame();
    };
  }, [controller, startGame, playDaily, online]);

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
    setBest(bestLocal(daily ? daily.id : tableId, difficulty));
  }, [tableId, difficulty, daily, gameOverScores]);

  // newly unlocked achievements pop up as toasts
  useEffect(() => {
    for (const id of unlocked) toast('🏅', t('app.achievementUnlocked', { title: t(`ach.${id}` as TKey) }));
  }, [unlocked, toast]);

  // the mute / music keys change settings inside the controller
  useEffect(() => {
    controller.onSettingsChanged = (next) => {
      setSettings(next);
      saveSettings(next);
    };
  }, [controller]);
  const muted = settings.muted;

  useEffect(() => {
    const f = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  const canFullscreen = typeof document !== 'undefined' && !!document.documentElement.requestFullscreen;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else
      void document.documentElement
        .requestFullscreen({ navigationUI: 'hide' })
        .then(() => {
          // phones: prefer portrait (the table is tall); ignored where unsupported
          const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          if (coarse && o?.lock) void o.lock('portrait').catch(() => {});
        })
        .catch(() => {});
  };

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
        setCurrent({ mode: 'solo' });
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

  const backToMenu = () => {
    setGameOverScores(null);
    setMenuOpen(true);
    setModal(null);
    if (currentRef.current.daily) {
      // rebuild the player's own table
      setCurrent({ mode: 'solo' });
      controller.resetTable();
    }
  };

  const quitToMenu = () => {
    controller.resetTable();
    setCurrent({ mode: 'solo' });
    setGameOverScores(null);
    setMenuOpen(true);
    setModal(null);
  };

  const k = (a: Action) => settings.keys[a].map(keyLabel).join(t('common.or')) || t('common.unbound');
  // built-in tables plus the ones made in the editor (re-read when the editor closes)
  const [tablesVersion, setTablesVersion] = useState(0);
  const tables = useMemo(() => allTables(), [tablesVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  // a custom table that was deleted falls back to the first table
  useEffect(() => {
    if (!tables.some((tb) => tb.id === settings.tableId)) updateSettings({ ...settings, tableId: tables[0].id });
  }, [tables, settings, updateSettings]);
  const tagline = (id: string, fallback: string) => tMaybe(`tagline.${id}`) ?? fallback;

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

  const langSelect = (
    <div className="seg lang" role="group" aria-label={t('menu.language')}>
      {LANGUAGES.map((l) => (
        <button key={l.id} lang={l.id} className={settings.language === l.id ? 'active' : ''} aria-pressed={settings.language === l.id} onClick={() => updateSettings({ ...settings, language: l.id as Lang })}>
          {l.label}
        </button>
      ))}
    </div>
  );

  const viewName = (v: '2d' | '3d') => v.toUpperCase();

  return (
    <div
      className={`app theme-${table.theme.pattern} ${settings.reduceMotion ? 'reduce-motion' : ''} ${settings.highContrast ? 'high-contrast' : ''} ${settings.largeText ? 'large-text' : ''} ${coarse ? 'touch' : ''} ${landscapePhone ? 'landscape-phone' : ''} ${inGame ? 'in-game' : ''}`}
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
          {daily ? `${t('menu.daily')} · ` : ''}
          {table.name} · {t(`difficulty.${difficulty}`)}
        </span>
        <nav className="topbar-actions">
          {inGame && (
            <button className="icon-btn" onClick={() => controller.togglePause()} aria-label={hud.paused ? t('app.resume') : t('app.pause')} title={`${t('app.pause')} (${k('pause')})`}>
              {hud.paused ? <IconPlay /> : <IconPause />}
            </button>
          )}
          <button className="icon-btn" onClick={toggleMute} aria-label={muted ? t('app.unmute') : t('app.mute')} aria-pressed={muted} title={`${t('app.mute')} (${k('mute')})`}>
            {muted ? <IconMuted /> : <IconSound />}
          </button>
          <button
            className={`icon-btn ${settings.musicEnabled ? '' : 'off'}`}
            onClick={toggleMusic}
            aria-label={settings.musicEnabled ? t('app.musicOff') : t('app.musicOn')}
            aria-pressed={settings.musicEnabled}
            title={`${t('action.music')} (${k('music')})`}
          >
            <IconMusic />
          </button>
          <button
            className="icon-btn view-btn"
            onClick={() => controller.setView(settings.view === '3d' ? '2d' : '3d')}
            aria-label={settings.view === '3d' ? t('app.to2d') : t('app.to3d')}
            title={t('app.viewTitle', { key: k('view') })}
          >
            {settings.view === '3d' ? '3D' : '2D'}
          </button>
          {canFullscreen && (
            <button className="icon-btn hide-narrow-desktop" onClick={toggleFullscreen} aria-label={t('app.fullscreen')} aria-pressed={fullscreen} title={t('app.fullscreen')}>
              <IconFullscreen />
            </button>
          )}
          <button className="icon-btn hide-phone" onClick={() => openModal('stats')} aria-label={t('app.stats')} title={t('app.stats')}>
            <IconMedal />
          </button>
          <button className="icon-btn hide-phone" onClick={() => openModal('scores')} aria-label={t('app.highScores')} title={t('app.highScores')}>
            <IconTrophy />
          </button>
          <button className="icon-btn" onClick={() => openModal('settings')} aria-label={t('app.settings')} title={t('app.settings')}>
            <IconGear />
          </button>
          <button className="icon-btn" onClick={() => openModal('help')} aria-label={t('app.help')} title={t('app.help')}>
            ?
          </button>
        </nav>
      </header>

      <main className={`stage ${compact ? 'compact' : ''} ${activeView === '3d' ? 'view3d' : ''}`}>
        <Backbox
          online={online && room && room.status !== 'lobby' ? <OnlineScoreboard room={room} me={online.playerId} /> : null}
          banner={daily && !hud.demo ? t('app.daily') : undefined}
          controller={controller}
          settings={settings}
          tableName={table.name}
          best={best}
          compact={compact || landscapePhone}
          table={table}
        />
        <div className="table-col">
          {coarse && landscapePhone && (
            <button className="touch-side left" {...touchBtn('leftFlipper')} aria-label={t('app.leftFlipper')}>
              {t('app.flipLeft')}
            </button>
          )}
          <div className="table-wrap" ref={wrapRef}>
            <canvas ref={canvasRef} className="table-canvas" role="img" aria-label={t('app.tableLabel', { name: table.name, view: viewName('2d') })} />
            <canvas ref={canvas3dRef} className="table-canvas3d" style={{ display: 'none' }} role="img" aria-label={t('app.tableLabel', { name: table.name, view: viewName('3d') })} />
            {viewError && settings.view === '3d' && <div className="view-error">{t('app.view3dError', { error: viewError })}</div>}
            {settings.showFps && <div className="fps-counter" ref={fpsRef} aria-hidden="true" />}
            {countdown !== null && (
              <div className="countdown" role="status" aria-live="assertive">
                <small>{t('app.onlineStartsIn')}</small>
                <strong key={countdown}>{countdown}</strong>
              </div>
            )}
            {suggest2D && settings.view === '3d' && (
              <div className="slow-toast" role="status">
                <span>{t('app.slow3d')}</span>
                <button className="btn primary" onClick={() => controller.setView('2d')}>
                  {t('app.switchTo2d')}
                </button>
                <button
                  className="btn ghost"
                  onClick={() => {
                    controller.suggest2D = false;
                    setSuggest2D(false);
                  }}
                >
                  {t('app.keep3d')}
                </button>
              </div>
            )}
            {hud.paused && modal === null && (
              <div className="overlay pause">
                <div className="panel small">
                  <h1 className="neon-title">{t('app.paused')}</h1>
                  <button className="btn primary" onClick={() => controller.setPaused(false)} autoFocus>
                    {t('app.resume')}
                  </button>
                  <button className="btn" onClick={() => (daily ? playDaily(daily) : startGame())}>
                    {t('app.restart')}
                  </button>
                  <button className="btn" onClick={() => openModal('settings')}>
                    {t('app.settings')}
                  </button>
                  <button className="btn ghost" onClick={quitToMenu}>
                    {t('app.quitToMenu')}
                  </button>
                </div>
              </div>
            )}
            {coarse && settings.showTouchHints && inGame && hud.ballInShooter && !hud.paused && <div className="touch-hint">{t('app.touchHint')}</div>}
          </div>
          {coarse && landscapePhone && (
            <div className="touch-side right">
              <button className="touch-side-btn launch" {...touchBtn('plunger')} aria-label={t('app.plunger')}>
                {t('app.launch')}
              </button>
              <button className="touch-side-btn" {...touchBtn('rightFlipper')} aria-label={t('app.rightFlipper')}>
                {t('app.flipRight')}
              </button>
            </div>
          )}
          {coarse && !landscapePhone && (
            <div className="touch-bar">
              <button className="touch-btn" {...touchBtn('leftFlipper')} aria-label={t('app.leftFlipper')}>
                {t('app.flipLeft')}
              </button>
              <button className="touch-btn launch" {...touchBtn('plunger')} aria-label={t('app.plunger')}>
                {t('app.launch')}
              </button>
              <button className="touch-btn" {...touchBtn('rightFlipper')} aria-label={t('app.rightFlipper')}>
                {t('app.flipRight')}
              </button>
            </div>
          )}
        </div>
      </main>

      {toasts.length > 0 && (
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((x) => (
            <div key={x.id} className="toast">
              <span aria-hidden="true">{x.icon}</span> {x.text}
            </div>
          ))}
        </div>
      )}

      {onMenu && attractFull && (
        <div className="attract" onPointerDown={() => setAttractFull(false)}>
          <div className="attract-logo">
            <Logo layout="stacked" />
          </div>
          <div className="attract-press">
            <span className="blink">{coarse ? t('app.tapToPlay') : t('app.pressStart', { key: k('start').toUpperCase() })}</span>
            <small>{t('app.anyKey')}</small>
          </div>
        </div>
      )}

      {onMenu && !attractFull && (
        <div className="overlay menu">
          <div className="panel menu-panel">
            <div className="menu-top">
              {langSelect}
            </div>
            <h1 className="logo">
              <Logo layout="stacked" />
            </h1>
            <p className="menu-sub">{t('menu.choose')}</p>
            <div className="table-cards">
              {tables.map((tb) => (
                <button
                  key={tb.id}
                  className={`table-card ${tb.id === settings.tableId ? 'selected' : ''}`}
                  onClick={() => updateSettings({ ...settings, tableId: tb.id })}
                  style={{ ['--card-neon' as string]: tb.theme.neon }}
                  aria-pressed={tb.id === settings.tableId}
                >
                  <TablePreview layout={tb} settings={settings} height={compact || landscapePhone ? 120 : 150} />
                  {tb.tier === 'premium' && <span className="card-badge">{t('menu.premium')}</span>}
                  {tb.tier === 'custom' && <span className="card-badge custom">{t('menu.custom')}</span>}
                  <span className="card-name">{tb.name}</span>
                  <span className="card-tag">{tagline(tb.id, tb.tagline)}</span>
                  <span className="card-tune">♪ {songFor(tb.id).title}</span>
                  <span className="card-best">{t('menu.best', { score: fmt(bestLocal(tb.id, settings.difficulty)) })}</span>
                </button>
              ))}
            </div>
            <div className="menu-options">
              <div className="seg players" role="group" aria-label={t('menu.numPlayers')}>
                {[1, 2, 3, 4].map((n) => (
                  <button key={n} className={settings.players === n ? 'active' : ''} aria-pressed={settings.players === n} onClick={() => updateSettings({ ...settings, players: n })}>
                    {n === 1 ? t('menu.player1') : t('menu.players', { n })}
                  </button>
                ))}
              </div>
              <div className="seg view" role="group" aria-label={t('menu.view')}>
                {(['3d', '2d'] as const).map((v) => (
                  <button key={v} className={settings.view === v ? 'active' : ''} aria-pressed={settings.view === v} onClick={() => controller.setView(v)}>
                    {viewName(v)}
                  </button>
                ))}
                {settings.view === '3d' &&
                  (['realistic', 'arcade'] as const).map((v) => (
                    <button key={v} className={`sub ${settings.style3d === v ? 'active' : ''}`} aria-pressed={settings.style3d === v} onClick={() => updateSettings({ ...settings, style3d: v })}>
                      {t(`menu.${v}`)}
                    </button>
                  ))}
              </div>
              <div className="seg diff">
                {DIFFICULTIES.map((d) => (
                  <button key={d} className={settings.difficulty === d ? 'active' : ''} onClick={() => updateSettings({ ...settings, difficulty: d })}>
                    {t(`difficulty.${d}`)}
                  </button>
                ))}
              </div>
            </div>
            <div className="menu-actions">
              <button className="btn primary big" onClick={() => startGame()} autoFocus>
                {t('menu.start')} {!coarse && <small>({k('start')})</small>}
              </button>
              <button className="btn daily-btn" onClick={() => setModal('daily')}>
                📅 {t('menu.daily')}
              </button>
              <button className="btn" onClick={() => setModal('online')}>
                {t('menu.online')}
              </button>
              <button className="btn" onClick={() => setModal('editor')}>
                🛠️ {t('menu.editor')}
              </button>
              <button className="btn" onClick={() => setModal('stats')}>
                {t('menu.stats')}
              </button>
              <button className="btn" onClick={() => setModal('scores')}>
                {t('app.highScores')}
              </button>
              <button className="btn" onClick={() => setModal('settings')}>
                {t('app.settings')}
              </button>
              <button className="btn ghost" onClick={() => setModal('help')}>
                {t('app.help')}
              </button>
            </div>
          </div>
        </div>
      )}

      {gameOverScores !== null && modal === null && (
        <GameOver
          key={gameOverScores.join(',') + tableId + (daily?.id ?? '')}
          scores={gameOverScores}
          tableId={daily ? daily.id : tableId}
          difficulty={difficulty}
          achievements={unlocked}
          onPlayAgain={() => {
            if (online) leaveOnline();
            if (daily) playDaily(daily);
            else startGame();
          }}
          onMenu={() => {
            if (online) leaveOnline();
            backToMenu();
          }}
          onNewHighScore={() => controller.sound.fanfare()}
          session={controller.sessionId}
          extra={online && room ? <OnlineScoreboard room={room} me={online.playerId} final /> : undefined}
        />
      )}

      {modal === 'settings' && (
        <SettingsPanel settings={settings} onChange={updateSettings} onClose={() => setModal(null)} inGame={inGame} viewError={viewError} onShowTutorial={() => setModal('tutorial')} />
      )}
      {modal === 'tutorial' && <Tutorial settings={settings} touch={coarse} onClose={() => setModal(null)} />}
      {modal === 'editor' && (
        <TableEditor
          settings={settings}
          initialTableId={settings.tableId}
          onClose={() => {
            setModal(null);
            setTablesVersion((v) => v + 1);
          }}
          onPlay={(id) => {
            setTablesVersion((v) => v + 1);
            const next = { ...settings, tableId: id };
            setSettings(next);
            saveSettings(next);
            controller.applySettings(next);
            controller.resetTable(); // the layout may have changed under the same id
            startGame();
          }}
        />
      )}
      {modal === 'stats' && <StatsPanel onClose={() => setModal(null)} />}
      {modal === 'daily' && <DailyPanel settings={settings} onPlay={playDaily} onClose={() => setModal(null)} />}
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
        <Modal title={t('help.title')} onClose={() => setModal(null)} wide>
          <div className="help">
            <section>
              <h3>{t('help.controls')}</h3>
              <ul>
                <li>
                  <b>{t('help.flippers')}</b> {t('help.flippersText', { left: k('leftFlipper'), right: k('rightFlipper') })}
                </li>
                <li>
                  <b>{t('help.plunger')}</b> {t('help.plungerText', { key: k('plunger') })}
                </li>
                <li>
                  <b>{t('help.nudge')}</b> {t('help.nudgeText', { left: k('nudgeLeft'), up: k('nudgeUp'), right: k('nudgeRight') })}
                </li>
                <li>{t('help.keys', { start: k('start'), pause: k('pause'), mute: k('mute'), music: k('music'), view: k('view') })}</li>
                <li>
                  <b>{t('help.touch')}</b> {t('help.touchText')}
                </li>
                <li>
                  <b>{t('help.gamepad')}</b> {t('help.gamepadText')}
                </li>
              </ul>
              <button className="btn ghost" onClick={() => setModal('tutorial')}>
                {t('help.tutorial')}
              </button>
            </section>
            <section>
              <h3>{t('help.rules')}</h3>
              <ul>
                {([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => (
                  <li key={n}>{t(`help.r${n}`)}</li>
                ))}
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
const IconMedal = () => (
  <svg {...svg}>
    <circle cx="12" cy="15" r="5" />
    <path d="M8.5 11L6 3h4l2 5 2-5h4l-2.5 8" />
  </svg>
);
const IconFullscreen = () => (
  <svg {...svg}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </svg>
);
