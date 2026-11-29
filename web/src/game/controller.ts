import { SoundFx } from './audio';
import { PinballEngine } from './engine';
import type { HudSnapshot } from './engine';
import { PF_RIGHT, TABLE_H, TABLE_W } from './geometry';
import { Renderer } from './renderer';
import { TABLES, getTable } from './tables';
import type { Action, Settings } from './types';

type Listener = () => void;

/**
 * Owns the engine, renderer, audio and input, and runs the animation loop.
 * React talks to the game only through this class.
 */
export class GameController {
  engine: PinballEngine;
  readonly sound = new SoundFx();
  settings: Settings;
  private renderer: Renderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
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
  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.renderer = new Renderer(canvas, this.engine);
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
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.renderer = null;
    this.canvas = null;
  }

  resize(cssW: number, cssH: number): void {
    this.renderer?.resize(cssW, cssH, window.devicePixelRatio || 1);
  }

  private frame = (ts: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.lastTs === null ? 0 : Math.min(0.05, (ts - this.lastTs) / 1000);
    this.lastTs = ts;
    this.engine.update(dt);
    this.updateMusic();
    this.renderer?.draw();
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

  /** Apply new settings. Table or difficulty changes rebuild the table (and end any game). */
  applySettings(next: Settings): void {
    const rebuild = next.tableId !== this.settings.tableId || next.difficulty !== this.settings.difficulty;
    this.settings = next;
    this.sound.setMuted(next.muted);
    this.sound.setVolume(next.volume);
    this.sound.setMusic(next.musicEnabled, next.musicVolume);
    if (rebuild) {
      this.resetTable();
    } else {
      // rules are read live from the settings object
      Object.assign(this.engine.settings, next);
    }
    this.publish();
  }

  /** Throw away the current game and build a fresh table (attract mode). */
  resetTable(): void {
    this.held.clear();
    this.engine = this.createEngine();
    if (this.canvas) {
      this.renderer = new Renderer(this.canvas, this.engine);
      const r = this.canvas.parentElement?.getBoundingClientRect();
      if (r) this.resize(r.width, r.height);
    }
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
    const r = this.canvas.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * TABLE_W;
    const y = ((ev.clientY - r.top) / r.height) * TABLE_H;
    let action: Action;
    if (this.engine.phase === 'attract' || this.engine.phase === 'gameOver') return;
    if ((x > PF_RIGHT - 0.6 && y > 22) || (this.hud.ballInShooter && y > 38 && x > TABLE_W * 0.75)) action = 'plunger';
    else action = x < TABLE_W / 2 ? 'leftFlipper' : 'rightFlipper';
    this.pointerActions.set(ev.pointerId, action);
    try {
      this.canvas.setPointerCapture(ev.pointerId);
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
