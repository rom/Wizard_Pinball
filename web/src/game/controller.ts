import { SoundFx } from './audio';
import { buzz, listGamepads, readGamepads } from './gamepad';
import { PinballEngine } from './engine';
import type { GameStats, HudSnapshot, TurnEnd } from './engine';
import { FrameRecorder, Spectator } from './spectate';
import type { Frame } from './spectate';
import { PF_RIGHT, TABLE_H, TABLE_W } from './geometry';
import { Renderer } from './renderer';
import type { Quality3D, Renderer3D, Style3D } from './renderer3d';
import { startSession } from './highscores';
import { getTable } from './tables';
import type { Action, Pt, Settings } from './types';

type Listener = () => void;

/** What a finished game looked like (for stats and achievements). */
export interface FinishedGame {
  tableId: string;
  difficulty: Settings['difficulty'];
  ballsPerGame: number;
  stats: GameStats;
  durationSec: number;
}

export interface StartOptions {
  /** Settings enforced for this game only (daily challenge). */
  overrides?: Partial<Settings>;
  /** High-score list the game is submitted to (defaults to the table id). */
  scoreTable?: string;
}

/** What the controller needs from a 2D or 3D table renderer. */
interface TableRenderer {
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  draw(): void;
  rebuild(): void;
  screenToTable?(clientX: number, clientY: number): Pt | null;
  dispose?(): void;
}

// three.js is only downloaded when the 3D view is first used
let renderer3dModule: Promise<typeof import('./renderer3d')> | null = null;
const load3D = () => (renderer3dModule ??= import('./renderer3d'));

/**
 * Owns the engine, renderer, audio and input, and runs the animation loop.
 * React talks to the game only through this class.
 */
export class GameController {
  engine: PinballEngine;
  readonly sound = new SoundFx();
  settings: Settings;
  private renderer: TableRenderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private canvas3d: HTMLCanvasElement | null = null;
  private size = { w: 0, h: 0 };
  private rendererGen = 0;
  /** The view actually on screen (3D falls back to 2D if WebGL is unavailable). */
  activeView: '2d' | '3d' = '2d';
  /** Set when the 3D view could not start (no WebGL). */
  view3dError: string | null = null;
  onViewChanged: (() => void) | null = null;

  // frame-rate monitoring (drives 'auto' 3D quality)
  /** Frames per second over the last second. */
  fps = 0;
  /** Quality chosen by 'auto' (remembered between visits). */
  autoQuality: Quality3D = loadAutoQuality();
  /** Set when even low 3D quality is too slow: the UI suggests 2D. */
  suggest2D = false;
  fpsEl: HTMLElement | null = null;
  /** Called on any key or tap while the attract demo runs (the UI shows the menu again). */
  onDemoInterrupt: (() => void) | null = null;
  private demoFlip: Record<'left' | 'right', number> = { left: -1, right: -1 };
  private demoPlungeUntil = -1;
  private fpsFrames = 0;
  private fpsWindowStart = 0;
  private slowSeconds = 0;
  private raf = 0;
  private lastTs: number | null = null;
  private listeners = new Set<Listener>();
  private hud: HudSnapshot;
  private held = new Set<Action>();
  private pointerActions = new Map<number, Action>();
  /** When true (menus / dialogs open) gameplay keys are ignored. */
  inputBlocked = false;
  onGameOver: ((scores: number[]) => void) | null = null;
  onUserPause: (() => void) | null = null;
  onStartRequest: (() => void) | null = null;
  /** Called when the controller itself changes a setting (mute / music keys). */
  onSettingsChanged: ((s: Settings) => void) | null = null;
  private musicOn = false;
  /** Server game session for the current game (needed to submit online high scores). */
  sessionId: Promise<string | null> = Promise.resolve(null);
  /** Settings enforced for the current game only (daily challenge), or null. */
  overrides: Partial<Settings> | null = null;
  /** Called when a gamepad connects (name) or disconnects (null). */
  onGamepad: ((name: string | null) => void) | null = null;
  private padHeld = new Set<Action>();

  // online "turns" mode
  /** Turn-based game: called when this player's turn ends (done = their game is over). */
  onTurnEnd: ((t: TurnEnd) => void) | null = null;
  /** Turn-based game: called ~15 times a second with a frame to relay to the watchers while it is our turn. */
  onTurnFrame: ((f: Frame) => void) | null = null;
  private recorder: FrameRecorder | null = null;
  private spectator: Spectator | null = null;
  private unsubFrames: (() => void) | null = null;

  constructor(settings: Settings) {
    this.settings = settings;
    this.sound.setMuted(settings.muted);
    this.sound.setVolume(settings.volume);
    this.sound.setMusic(settings.musicEnabled, settings.musicVolume);
    this.engine = this.createEngine();
    this.hud = this.engine.snapshot();
  }

  /** The settings the engine runs with: the player's, plus any per-game overrides. */
  get gameSettings(): Settings {
    return this.overrides ? { ...this.settings, ...this.overrides } : { ...this.settings };
  }

  private createEngine(): PinballEngine {
    const s = this.gameSettings;
    // every table has its own tune
    this.sound.setMusicSong(s.tableId);
    return new PinballEngine(getTable(s.tableId), s, {
      sound: (n, v) => {
        this.sound.play(n, v);
        if (this.settings.vibration) buzz(n, true);
      },
      gameOver: (scores) => this.onGameOver?.(scores),
    });
  }

  /** Stats of the game that just ended (or is running). */
  finishedGame(): FinishedGame {
    const e = this.engine;
    return {
      tableId: e.settings.tableId,
      difficulty: e.settings.difficulty,
      ballsPerGame: e.settings.ballsPerGame,
      stats: { ...e.gameStats },
      durationSec: Math.max(0, e.time - e.gameStartTime),
    };
  }

  // ------------------------------------------------------------- lifecycle
  attach(canvas: HTMLCanvasElement, canvas3d: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.canvas3d = canvas3d;
    canvas3d.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    this.createRenderer();
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp, { passive: false });
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    canvas.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.lastTs = null;
    this.raf = requestAnimationFrame(this.frame);
    if (document.fonts?.ready) void document.fonts.ready.then(() => this.renderer?.rebuild());
    window.addEventListener('gamepadconnected', this.onPadConnected);
    window.addEventListener('gamepaddisconnected', this.onPadDisconnected);
  }

  private onPadConnected = (ev: GamepadEvent) => this.onGamepad?.(ev.gamepad.id.replace(/\s*\(.*$/, '') || 'Gamepad');
  private onPadDisconnected = () => this.onGamepad?.(listGamepads().length ? listGamepads()[0].id : null);

  /** Poll the gamepads once per frame and turn button edges into actions. */
  private pollGamepads(): void {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const now = this.inputBlocked ? new Set<Action>() : readGamepads();
    if (now.size === 0 && this.padHeld.size === 0) return;
    for (const a of now) {
      if (this.padHeld.has(a)) continue;
      this.sound.unlock();
      if (a === 'start') {
        const e = this.engine;
        // Start: pause / resume during a game, start one otherwise
        this.press((e.phase === 'playing' || e.phase === 'bonus') && !e.demo ? 'pause' : 'start', true);
      } else this.press(a, true);
    }
    for (const a of this.padHeld) {
      if (now.has(a)) continue;
      if (a === 'start') {
        this.held.delete('pause');
        this.held.delete('start');
      } else this.press(a, false);
    }
    this.padHeld = now;
  }

  detach(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas?.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas3d?.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer?.dispose?.();
    this.rendererGen++;
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('gamepadconnected', this.onPadConnected);
    window.removeEventListener('gamepaddisconnected', this.onPadDisconnected);
    this.renderer = null;
    this.canvas = null;
    this.canvas3d = null;
  }

  resize(cssW: number, cssH: number): void {
    this.size = { w: cssW, h: cssH };
    this.renderer?.resize(cssW, cssH, window.devicePixelRatio || 1);
  }

  /** Build the renderer for the current engine and view setting (2D, or 3D loaded on demand). */
  private createRenderer(): void {
    const gen = ++this.rendererGen;
    const engine = this.viewEngine;
    const use = (r: TableRenderer, view: '2d' | '3d') => {
      this.renderer?.dispose?.();
      this.renderer = r;
      this.activeView = view;
      if (this.canvas) this.canvas.style.display = view === '2d' ? '' : 'none';
      if (this.canvas3d) this.canvas3d.style.display = view === '3d' ? '' : 'none';
      if (this.size.w > 0) r.resize(this.size.w, this.size.h, window.devicePixelRatio || 1);
      this.onViewChanged?.();
    };
    if (this.settings.view !== '3d' || !this.canvas3d) {
      if (this.canvas) use(new Renderer(this.canvas, engine), '2d');
      return;
    }
    // keep showing 2D until three.js has loaded
    if (!this.renderer && this.canvas) use(new Renderer(this.canvas, engine), '2d');
    const style: Style3D = this.settings.style3d;
    const quality = this.effectiveQuality;
    this.slowSeconds = 0;
    void load3D()
      .then((mod) => {
        if (gen !== this.rendererGen || !this.canvas3d) return;
        let r: Renderer3D;
        try {
          r = new mod.Renderer3D(this.canvas3d, engine, style, quality);
        } catch (err) {
          throw err instanceof Error ? err : new Error(String(err));
        }
        this.view3dError = null;
        use(r, '3d');
      })
      .catch((err: unknown) => {
        if (gen !== this.rendererGen) return;
        this.view3dError = err instanceof Error ? err.message : 'WebGL is not available';
        if (this.canvas) use(new Renderer(this.canvas, engine), '2d');
      });
  }

  /** The 3D quality actually in use. */
  get effectiveQuality(): Quality3D {
    return this.settings.quality3d === 'auto' ? this.autoQuality : this.settings.quality3d;
  }

  /**
   * Count frames; once a second check whether 3D keeps up. On 'auto', a few slow
   * seconds of actual play step the quality down (high → medium → low); if low is
   * still too slow the UI suggests the 2D view.
   */
  private monitorFps(ts: number): void {
    this.fpsFrames++;
    if (this.fpsWindowStart === 0) this.fpsWindowStart = ts;
    const span = ts - this.fpsWindowStart;
    if (span < 1000) return;
    this.fps = Math.round((this.fpsFrames * 1000) / span);
    this.fpsFrames = 0;
    this.fpsWindowStart = ts;
    if (this.fpsEl) this.fpsEl.textContent = `${this.fps} FPS · ${this.activeView.toUpperCase()}${this.activeView === '3d' ? ` ${this.effectiveQuality}` : ''}`;
    const e = this.engine;
    const playing = (e.phase === 'playing' || e.phase === 'bonus') && !e.paused && !document.hidden;
    if (this.activeView !== '3d' || !playing) {
      this.slowSeconds = 0;
      return;
    }
    if (this.fps < 45) this.slowSeconds++;
    else this.slowSeconds = Math.max(0, this.slowSeconds - 1);
    if (this.slowSeconds < 3) return;
    this.slowSeconds = 0;
    if (this.settings.quality3d === 'auto' && this.autoQuality !== 'low') {
      this.autoQuality = this.autoQuality === 'high' ? 'medium' : 'low';
      saveAutoQuality(this.autoQuality);
      this.createRenderer();
    } else if (this.effectiveQuality === 'low' && this.fps < 30 && !this.suggest2D) {
      this.suggest2D = true;
      this.onViewChanged?.();
    }
  }

  private frame = (ts: number) => {
    this.raf = requestAnimationFrame(this.frame);
    this.monitorFps(ts);
    const dt = this.lastTs === null ? 0 : Math.min(0.05, (ts - this.lastTs) / 1000);
    this.lastTs = ts;
    this.pollGamepads();
    if (this.engine.demo) this.demoPlayer();
    this.engine.update(dt);
    this.spectator?.tick(dt);
    this.sendTurnFrame(ts);
    this.updateMusic();
    try {
      this.renderer?.draw();
    } catch (err) {
      // a lost WebGL context or similar: fall back to the 2D view
      if (this.activeView === '3d' && this.canvas) {
        this.view3dError = err instanceof Error ? err.message : '3D view failed';
        this.renderer?.dispose?.();
        this.renderer = null;
        this.settings = { ...this.settings, view: '2d' };
        this.createRenderer();
      } else throw err;
    }
    this.publish();
  };

  // ------------------------------------------------------------- attract mode
  startDemo(): void {
    if (this.engine.demo) return;
    this.held.clear();
    this.engine.startDemo();
    this.demoPlungeUntil = -1;
    this.publish();
  }

  stopDemo(): void {
    if (!this.engine.demo) return;
    this.resetTable();
  }

  /** A simple auto-player for the demo: plunges, and flips when a ball comes down near a flipper. */
  private demoPlayer(): void {
    const e = this.engine;
    const t = e.time;
    if (e.snapshot().ballInShooter && !e.plungerHeld && this.demoPlungeUntil < 0) {
      e.setPlunger(true);
      this.demoPlungeUntil = t + 0.55 + Math.random() * 0.5;
    }
    if (this.demoPlungeUntil > 0 && t >= this.demoPlungeUntil) {
      e.setPlunger(false);
      this.demoPlungeUntil = -1;
    }
    for (const side of ['left', 'right'] as const) {
      const pressedUntil = this.demoFlip[side];
      if (pressedUntil > 0) {
        if (t >= pressedUntil) {
          e.setFlipper(side, false);
          this.demoFlip[side] = -(t + 0.2); // short cool-down
        }
        continue;
      }
      if (pressedUntil < -1 && t < -pressedUntil) continue;
      const near = e.balls.some((b) => {
        if (!b.alive || b.layer !== 'floor') return false;
        const p = b.body.getPosition();
        const v = b.body.getLinearVelocity();
        return e.flippers.some((f) => {
          if (f.geom.side !== side) return false;
          const a = f.body.getAngle();
          const mid = { x: f.geom.pivot.x + Math.cos(a) * (side === 'left' ? 1 : -1) * f.geom.length * 0.6, y: f.geom.pivot.y + Math.sin(a) * (side === 'left' ? 1 : -1) * f.geom.length * 0.6 };
          return Math.hypot(p.x - mid.x, p.y - mid.y) < 1.6 && v.y > -2;
        });
      });
      if (near) {
        e.setFlipper(side, true);
        this.demoFlip[side] = t + 0.16;
      }
    }
  }

  /** Music plays during a game, pauses with the game and gets more intense in multiball. */
  private updateMusic(): void {
    const e = this.viewEngine;
    const want = (e.phase === 'playing' || e.phase === 'bonus') && !e.paused && !e.demo;
    if (want !== this.musicOn) {
      this.musicOn = want;
      if (want) this.sound.playMusic();
      else this.sound.stopMusic();
    }
    if (want) this.sound.setMusicIntensity(e.multiballActive ? 2 : e.phase === 'bonus' || e.tilted ? 0 : 1);
  }

  // ------------------------------------------------------------- HUD store
  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getHud = () => this.hud;

  private publish(): void {
    const s = this.viewEngine.snapshot();
    const h = this.hud;
    let changed = false;
    for (const k of Object.keys(s) as (keyof HudSnapshot)[]) {
      if (s[k] !== h[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.hud = s;
    this.listeners.forEach((l) => l());
  }

  // ------------------------------------------------------------- commands
  /** Start a game; `players` overrides the setting (online matches are always single-player locally). */
  startGame(players?: number, opts: StartOptions = {}): void {
    this.sound.unlock();
    this.held.clear();
    this.stopSpectating();
    this.stopTurnFrames();
    const overrides = opts.overrides ?? null;
    if (overrides || this.overrides) {
      // a challenge game (or the first normal game after one) needs a freshly built table
      this.overrides = overrides;
      this.resetTable(false);
    }
    this.engine.turnBased = false;
    this.engine.startGame(players);
    const s = this.engine.settings;
    // custom tables only exist in this browser, so they get no server high scores
    this.sessionId = getTable(s.tableId).tier === 'custom' ? Promise.resolve(null) : startSession(opts.scoreTable ?? s.tableId, s.difficulty, this.engine.playerCount);
    this.sound.playMusic(true);
    this.musicOn = true;
    this.lastTs = null;
    this.publish();
  }

  setPaused(p: boolean): void {
    if (this.engine.phase === 'attract' || this.engine.phase === 'gameOver' || this.engine.demo) p = false;
    this.engine.setPaused(p);
    this.held.clear();
    // Discard the time spent paused: the next frame advances by 0.
    this.lastTs = null;
    this.publish();
  }

  togglePause(): void {
    this.setPaused(!this.engine.paused);
  }

  setMuted(m: boolean): void {
    this.settings = { ...this.settings, muted: m };
    this.engine.settings.muted = m;
    this.sound.unlock();
    this.sound.setMuted(m);
    this.onSettingsChanged?.(this.settings);
  }

  setMusicEnabled(on: boolean): void {
    this.settings = { ...this.settings, musicEnabled: on };
    this.engine.settings.musicEnabled = on;
    this.sound.unlock();
    this.sound.setMusic(on, this.settings.musicVolume);
    this.onSettingsChanged?.(this.settings);
  }

  setView(view: '2d' | '3d'): void {
    if (view === '2d') this.suggest2D = false;
    this.settings = { ...this.settings, view };
    this.engine.settings.view = view;
    this.createRenderer();
    this.onSettingsChanged?.(this.settings);
  }

  /** Apply new settings. Table or difficulty changes rebuild the table (and end any game). */
  applySettings(next: Settings): void {
    const rebuild = next.tableId !== this.settings.tableId || next.difficulty !== this.settings.difficulty;
    if (rebuild) this.overrides = null;
    const newView = next.view !== this.settings.view || next.style3d !== this.settings.style3d || next.quality3d !== this.settings.quality3d;
    const newLang = next.language !== this.settings.language;
    if (next.quality3d !== this.settings.quality3d) this.suggest2D = false;
    this.settings = next;
    this.sound.setMuted(next.muted);
    this.sound.setVolume(next.volume);
    this.sound.setMusic(next.musicEnabled, next.musicVolume);
    if (rebuild) {
      this.resetTable();
    } else {
      // rules are read live from the settings object
      Object.assign(this.engine.settings, next, this.overrides ?? {});
      if (newView || newLang) this.createRenderer(); // the table has words painted on it
    }
    this.publish();
  }

  /** Throw away the current game and build a fresh table (attract mode). */
  resetTable(clearOverrides = true): void {
    if (clearOverrides) this.overrides = null;
    this.held.clear();
    this.engine = this.createEngine();
    if (this.canvas) this.createRenderer();
    this.lastTs = null;
    this.publish();
  }

  // ------------------------------------------------------------- input
  private actionFor(code: string): Action | null {
    for (const [action, codes] of Object.entries(this.settings.keys) as [Action, string[]][]) {
      if (codes.includes(code)) return action;
    }
    return null;
  }

  private press(action: Action, down: boolean): void {
    const e = this.engine;
    // watching someone else's turn: only sound / view keys do anything
    if (this.spectator && down && action !== 'mute' && action !== 'music' && action !== 'view') return;
    if (e.demo) {
      // the demo plays itself: start begins a real game, anything else brings back the menu
      if (down && action === 'start') {
        if (this.onStartRequest) this.onStartRequest();
        else this.startGame();
      } else if (down && action !== 'mute' && action !== 'music' && action !== 'view') this.onDemoInterrupt?.();
      if (action === 'mute' || action === 'music' || action === 'view') {
        /* handled below */
      } else return;
    }
    const wasDown = this.held.has(action);
    if (down) this.held.add(action);
    else this.held.delete(action);
    const edge = down && !wasDown;
    switch (action) {
      case 'leftFlipper':
        if (!e.paused) e.setFlipper('left', down);
        break;
      case 'rightFlipper':
        if (!e.paused) e.setFlipper('right', down);
        break;
      case 'plunger':
        if (e.phase === 'playing') e.setPlunger(down);
        break;
      case 'nudgeLeft':
        if (edge) e.nudge('left');
        break;
      case 'nudgeRight':
        if (edge) e.nudge('right');
        break;
      case 'nudgeUp':
        if (edge) e.nudge('up');
        break;
      case 'start':
        if (edge && !e.paused && (e.phase === 'attract' || e.phase === 'gameOver' || e.demo)) {
          if (this.onStartRequest) this.onStartRequest();
          else this.startGame();
        }
        break;
      case 'pause':
        if (edge && (e.phase === 'playing' || e.phase === 'bonus')) {
          this.togglePause();
          this.onUserPause?.();
        }
        break;
      case 'mute':
        if (edge) this.setMuted(!this.sound.muted);
        break;
      case 'music':
        if (edge) this.setMusicEnabled(!this.settings.musicEnabled);
        break;
      case 'view':
        if (edge) this.setView(this.settings.view === '3d' ? '2d' : '3d');
        break;
    }
  }

  private onKeyDown = (ev: KeyboardEvent) => {
    if (this.inputBlocked) return;
    const t = ev.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    const a = this.actionFor(ev.code);
    if (!a) return;
    ev.preventDefault();
    this.sound.unlock();
    if (ev.repeat && this.held.has(a)) return;
    this.press(a, true);
  };

  private onKeyUp = (ev: KeyboardEvent) => {
    const a = this.actionFor(ev.code);
    if (!a) return;
    ev.preventDefault();
    if (this.held.has(a)) this.press(a, false);
  };

  private releaseAll(): void {
    for (const a of [...this.held]) this.press(a, false);
    this.pointerActions.clear();
  }

  private onBlur = () => {
    this.releaseAll();
    if (this.engine.phase === 'playing' && !this.engine.paused && !this.engine.demo) {
      this.setPaused(true);
      this.onUserPause?.();
    }
  };

  private onVisibility = () => {
    if (document.hidden) this.onBlur();
    this.lastTs = null;
  };

  /** Touch / mouse: left half = left flipper, right half = right flipper, shooter lane = plunger. */
  private onPointerDown = (ev: PointerEvent) => {
    if (this.inputBlocked || !this.canvas) return;
    ev.preventDefault();
    this.sound.unlock();
    let x: number;
    let y: number;
    const hit = this.renderer?.screenToTable?.(ev.clientX, ev.clientY);
    if (this.renderer?.screenToTable) {
      // 3D: use the point on the playfield under the finger, or the screen half if off-table
      const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
      x = hit ? hit.x : ((ev.clientX - r.left) / r.width) * TABLE_W;
      y = hit ? hit.y : TABLE_H / 2;
    } else {
      const r = this.canvas.getBoundingClientRect();
      x = ((ev.clientX - r.left) / r.width) * TABLE_W;
      y = ((ev.clientY - r.top) / r.height) * TABLE_H;
    }
    let action: Action;
    if (this.engine.demo) {
      this.onDemoInterrupt?.();
      return;
    }
    if (this.engine.phase === 'attract' || this.engine.phase === 'gameOver') return;
    if ((x > PF_RIGHT - 0.6 && y > 22) || (this.hud.ballInShooter && y > 38 && x > TABLE_W * 0.75)) action = 'plunger';
    else action = x < TABLE_W / 2 ? 'leftFlipper' : 'rightFlipper';
    this.pointerActions.set(ev.pointerId, action);
    try {
      (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    this.press(action, true);
  };

  private onPointerUp = (ev: PointerEvent) => {
    const a = this.pointerActions.get(ev.pointerId);
    if (!a) return;
    this.pointerActions.delete(ev.pointerId);
    if (![...this.pointerActions.values()].includes(a)) this.press(a, false);
  };

  // ------------------------------------------------------------- online turns
  /** The engine on screen: the spectator puppet while watching, else our own. */
  get viewEngine(): PinballEngine {
    return this.spectator?.engine ?? this.engine;
  }

  /** Watching another player's table (see spectate()). */
  get spectating(): boolean {
    return this.spectator !== null;
  }

  /**
   * Start a turn-based online game (one local player). With myTurn false the
   * table waits (phase 'waiting') until resumeTurn(); call spectate() to watch.
   */
  startTurnGame(myTurn: boolean): void {
    this.startGame(1);
    const e = this.engine;
    e.turnBased = true;
    e.onTurnEnd = (t) => {
      // the last frame shows the table at the end of the turn
      if (this.recorder) this.onTurnFrame?.(this.recorder.capture());
      this.stopTurnFrames();
      this.onTurnEnd?.(t);
    };
    if (myTurn) this.startTurnFrames();
    else {
      e.waitForTurn();
      this.publish();
    }
  }

  /** It is our turn (again): stop watching and serve our next ball. */
  resumeTurn(): void {
    this.stopSpectating();
    if (this.engine.phase !== 'waiting') return;
    this.held.clear();
    this.engine.resumeTurn();
    this.startTurnFrames();
    this.lastTs = null;
    this.publish();
  }

  /**
   * Show another player's table: frames from `source` drive a puppet engine
   * that is drawn instead of ours. `source` subscribes a callback and returns an
   * unsubscribe function (e.g. `(cb) => online.onFrame((m) => cb(m.frame))`).
   */
  spectate(source: (cb: (f: Frame) => void) => () => void): void {
    this.stopSpectating();
    const sp = new Spectator(this.settings, (n, v) => this.sound.play(n, v));
    sp.onEngineChanged = () => {
      if (this.spectator === sp && this.canvas) this.createRenderer();
    };
    this.spectator = sp;
    this.unsubFrames = source((f) => sp.push(f));
    this.held.clear();
    if (this.canvas) this.createRenderer();
    this.publish();
  }

  /** Stop watching and show our own table again. */
  stopSpectating(): void {
    if (!this.spectator) return;
    this.unsubFrames?.();
    this.unsubFrames = null;
    this.spectator = null;
    if (this.canvas) this.createRenderer();
    this.publish();
  }

  private startTurnFrames(): void {
    this.stopTurnFrames();
    this.recorder = new FrameRecorder(this.engine);
  }

  private stopTurnFrames(): void {
    this.recorder?.dispose();
    this.recorder = null;
  }

  private sendTurnFrame(ts: number): void {
    const r = this.recorder;
    if (!r || !this.onTurnFrame) return;
    if (r.engine !== this.engine) return this.stopTurnFrames();
    const f = r.poll(ts);
    if (f) this.onTurnFrame(f);
  }

  /** Used by on-screen buttons. */
  virtualPress(action: Action, down: boolean): void {
    this.sound.unlock();
    this.press(action, down);
  }
}

const AUTO_QUALITY_KEY = 'wizard-pinball.autoQuality';

function loadAutoQuality(): Quality3D {
  try {
    const v = localStorage.getItem(AUTO_QUALITY_KEY);
    if (v === 'low' || v === 'medium' || v === 'high') return v;
  } catch {
    /* ignore */
  }
  // phones and tablets start one step lower
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  return coarse ? 'medium' : 'high';
}

function saveAutoQuality(q: Quality3D): void {
  try {
    localStorage.setItem(AUTO_QUALITY_KEY, q);
  } catch {
    /* ignore */
  }
}
