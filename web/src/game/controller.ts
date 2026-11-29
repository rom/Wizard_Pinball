import { SoundFx } from './audio';
import { PinballEngine } from './engine';
import type { HudSnapshot } from './engine';
import { PF_RIGHT, TABLE_H, TABLE_W } from './geometry';
import { Renderer } from './renderer';
import type { Renderer3D, Style3D } from './renderer3d';
import { TABLES, getTable } from './tables';
import type { Action, Pt, Settings } from './types';

type Listener = () => void;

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

  constructor(settings: Settings) {
    this.settings = settings;
    this.sound.setMuted(settings.muted);
    this.sound.setVolume(settings.volume);
    this.sound.setMusic(settings.musicEnabled, settings.musicVolume);
    this.engine = this.createEngine();
    this.hud = this.engine.snapshot();
  }

  private createEngine(): PinballEngine {
    // every table plays the soundtrack in its own key
    const keys = [0, -2, 3, -5, 2, -3, 5];
    const idx = Math.max(0, TABLES.findIndex((t) => t.id === this.settings.tableId));
    this.sound.setMusicKey(keys[idx % keys.length]);
    return new PinballEngine(getTable(this.settings.tableId), this.settings, {
      sound: (n, v) => this.sound.play(n, v),
      gameOver: (scores) => this.onGameOver?.(scores),
    });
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
    const engine = this.engine;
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
    void load3D()
      .then((mod) => {
        if (gen !== this.rendererGen || !this.canvas3d) return;
        let r: Renderer3D;
        try {
          r = new mod.Renderer3D(this.canvas3d, engine, style);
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

  private frame = (ts: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.lastTs === null ? 0 : Math.min(0.05, (ts - this.lastTs) / 1000);
    this.lastTs = ts;
    this.engine.update(dt);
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

  /** Music plays during a game, pauses with the game and gets more intense in multiball. */
  private updateMusic(): void {
    const e = this.engine;
    const want = (e.phase === 'playing' || e.phase === 'bonus') && !e.paused;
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
    const s = this.engine.snapshot();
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
  startGame(): void {
    this.sound.unlock();
    this.held.clear();
    this.engine.startGame();
    this.sound.playMusic(true);
    this.musicOn = true;
    this.lastTs = null;
    this.publish();
  }

  setPaused(p: boolean): void {
    if (this.engine.phase === 'attract' || this.engine.phase === 'gameOver') p = false;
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
    this.settings = { ...this.settings, view };
    this.engine.settings.view = view;
    this.createRenderer();
    this.onSettingsChanged?.(this.settings);
  }

  /** Apply new settings. Table or difficulty changes rebuild the table (and end any game). */
  applySettings(next: Settings): void {
    const rebuild = next.tableId !== this.settings.tableId || next.difficulty !== this.settings.difficulty;
    const newView = next.view !== this.settings.view || next.style3d !== this.settings.style3d;
    this.settings = next;
    this.sound.setMuted(next.muted);
    this.sound.setVolume(next.volume);
    this.sound.setMusic(next.musicEnabled, next.musicVolume);
    if (rebuild) {
      this.resetTable();
    } else {
      // rules are read live from the settings object
      Object.assign(this.engine.settings, next);
      if (newView) this.createRenderer();
    }
    this.publish();
  }

  /** Throw away the current game and build a fresh table (attract mode). */
  resetTable(): void {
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
        if (edge && !e.paused && (e.phase === 'attract' || e.phase === 'gameOver')) {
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
    if (this.engine.phase === 'playing' && !this.engine.paused) {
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

  /** Used by on-screen buttons. */
  virtualPress(action: Action, down: boolean): void {
    this.sound.unlock();
    this.press(action, down);
  }
}
