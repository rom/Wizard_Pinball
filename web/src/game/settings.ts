import { detectLang, t } from '../i18n';
import type { Action, Difficulty, DifficultyPreset, Settings } from './types';

export const DIFFICULTIES: Difficulty[] = ['superEasy', 'easy', 'normal', 'hard', 'superHard', 'insane'];

export const DIFFICULTY_PRESETS: Record<Difficulty, DifficultyPreset> = {
  superEasy: {
    label: 'Super Easy',
    gravity: 40,
    flipperLengthScale: 1.1,
    flipperUpSpeed: 26,
    bumperKick: 26,
    slingKick: 26,
    ballSave: 30,
    centerPost: true,
    kickback: true,
    scoreMultiplier: 0.5,
    tiltSensitivity: 0.5,
  },
  easy: {
    label: 'Easy',
    gravity: 48,
    flipperLengthScale: 1.05,
    flipperUpSpeed: 27,
    bumperKick: 30,
    slingKick: 30,
    ballSave: 15,
    centerPost: true,
    kickback: false,
    scoreMultiplier: 0.75,
    tiltSensitivity: 0.75,
  },
  normal: {
    label: 'Normal',
    gravity: 58,
    flipperLengthScale: 1,
    flipperUpSpeed: 28,
    bumperKick: 34,
    slingKick: 34,
    ballSave: 8,
    centerPost: false,
    kickback: false,
    scoreMultiplier: 1,
    tiltSensitivity: 1,
  },
  hard: {
    label: 'Hard',
    gravity: 68,
    flipperLengthScale: 0.96,
    flipperUpSpeed: 29,
    bumperKick: 38,
    slingKick: 38,
    ballSave: 4,
    centerPost: false,
    kickback: false,
    scoreMultiplier: 1.25,
    tiltSensitivity: 1.25,
  },
  superHard: {
    label: 'Super Hard',
    gravity: 78,
    flipperLengthScale: 0.92,
    flipperUpSpeed: 30,
    bumperKick: 42,
    slingKick: 42,
    ballSave: 0,
    centerPost: false,
    kickback: false,
    scoreMultiplier: 1.6,
    tiltSensitivity: 1.5,
  },
  insane: {
    label: 'Insane',
    gravity: 92,
    flipperLengthScale: 0.86,
    flipperUpSpeed: 31,
    bumperKick: 48,
    slingKick: 48,
    ballSave: 0,
    centerPost: false,
    kickback: false,
    scoreMultiplier: 2,
    tiltSensitivity: 2,
  },
};

export const ACTIONS: { id: Action; label: string }[] = [
  { id: 'leftFlipper', label: 'Left flipper' },
  { id: 'rightFlipper', label: 'Right flipper' },
  { id: 'plunger', label: 'Plunger (hold & release)' },
  { id: 'nudgeLeft', label: 'Nudge left' },
  { id: 'nudgeRight', label: 'Nudge right' },
  { id: 'nudgeUp', label: 'Nudge up' },
  { id: 'start', label: 'Start game' },
  { id: 'pause', label: 'Pause / resume' },
  { id: 'mute', label: 'Mute all sound' },
  { id: 'music', label: 'Music on / off' },
  { id: 'view', label: 'Switch 2D / 3D view' },
];

export const DEFAULT_KEYS: Record<Action, string[]> = {
  leftFlipper: ['ShiftLeft', 'ArrowLeft'],
  rightFlipper: ['ShiftRight', 'ArrowRight'],
  plunger: ['Space', 'ArrowDown'],
  nudgeLeft: ['KeyZ'],
  nudgeRight: ['Slash'],
  nudgeUp: ['KeyX'],
  start: ['Enter', 'Digit1'],
  pause: ['KeyP', 'Escape'],
  mute: ['KeyM'],
  music: ['KeyN'],
  view: ['KeyV'],
};

export const DEFAULT_SETTINGS: Settings = {
  tableId: 'wizards-tower',
  difficulty: 'normal',
  ballsPerGame: 3,
  players: 1,
  multiball: true,
  multiballBalls: 3,
  multiballTrigger: 3,
  endOfBallBonus: true,
  targetBankBonus: 25000,
  maxBonusMultiplier: 5,
  extraBallScore: 0,
  tiltPenalty: 'loseBall',
  ballSaveOverride: 0,
  plungerPower: 1,
  keys: DEFAULT_KEYS,
  muted: false,
  volume: 0.7,
  view: '3d',
  style3d: 'realistic',
  quality3d: 'auto',
  showFps: false,
  reduceMotion: false,
  highContrast: false,
  largeText: false,
  announce: true,
  attractMode: true,
  language: 'en',
  vibration: true,
  musicEnabled: true,
  musicVolume: 0.5,
  showTouchHints: true,
};

const STORAGE_KEY = 'wizard-pinball.settings.v1';

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(): Settings {
  const s = safeStorage();
  if (!s) return sanitizeSettings({});
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return sanitizeSettings({});
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return sanitizeSettings(parsed);
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: Settings): void {
  const s = safeStorage();
  if (!s) return;
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* storage full or blocked – ignore */
  }
}

function clamp(v: unknown, lo: number, hi: number, dflt: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : dflt;
  return Math.min(hi, Math.max(lo, n));
}

const bool = (v: unknown, dflt: boolean) => (typeof v === 'boolean' ? v : dflt);

/** The operating system's "reduce motion" preference (used as the default). */
export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function sanitizeSettings(p: Partial<Settings>): Settings {
  const d = DEFAULT_SETTINGS;
  const keys = { ...d.keys };
  if (p.keys && typeof p.keys === 'object') {
    for (const a of ACTIONS) {
      const v = (p.keys as Record<string, unknown>)[a.id];
      if (Array.isArray(v)) keys[a.id] = v.filter((k): k is string => typeof k === 'string').slice(0, 2);
    }
  }
  return {
    tableId: typeof p.tableId === 'string' ? p.tableId : d.tableId,
    difficulty: DIFFICULTIES.includes(p.difficulty as Difficulty) ? (p.difficulty as Difficulty) : d.difficulty,
    ballsPerGame: Math.round(clamp(p.ballsPerGame, 1, 9, d.ballsPerGame)),
    players: Math.round(clamp(p.players, 1, 4, d.players)),
    multiball: typeof p.multiball === 'boolean' ? p.multiball : d.multiball,
    multiballBalls: Math.round(clamp(p.multiballBalls, 2, 4, d.multiballBalls)),
    multiballTrigger: Math.round(clamp(p.multiballTrigger, 1, 6, d.multiballTrigger)),
    endOfBallBonus: typeof p.endOfBallBonus === 'boolean' ? p.endOfBallBonus : d.endOfBallBonus,
    targetBankBonus: clamp(p.targetBankBonus, 0, 1_000_000, d.targetBankBonus),
    maxBonusMultiplier: Math.round(clamp(p.maxBonusMultiplier, 1, 10, d.maxBonusMultiplier)),
    extraBallScore: clamp(p.extraBallScore, 0, 100_000_000, d.extraBallScore),
    tiltPenalty: p.tiltPenalty === 'off' || p.tiltPenalty === 'endGame' || p.tiltPenalty === 'loseBall' ? p.tiltPenalty : d.tiltPenalty,
    ballSaveOverride: clamp(p.ballSaveOverride, -1, 60, d.ballSaveOverride),
    plungerPower: clamp(p.plungerPower, 0.6, 1.4, d.plungerPower),
    keys,
    muted: typeof p.muted === 'boolean' ? p.muted : d.muted,
    volume: clamp(p.volume, 0, 1, d.volume),
    view: p.view === '2d' || p.view === '3d' ? p.view : d.view,
    style3d: p.style3d === 'arcade' || p.style3d === 'realistic' ? p.style3d : d.style3d,
    quality3d: (['auto', 'low', 'medium', 'high'] as const).includes(p.quality3d as never) ? (p.quality3d as Settings['quality3d']) : d.quality3d,
    showFps: bool(p.showFps, d.showFps),
    reduceMotion: bool(p.reduceMotion, prefersReducedMotion()),
    highContrast: bool(p.highContrast, d.highContrast),
    largeText: bool(p.largeText, d.largeText),
    announce: bool(p.announce, d.announce),
    attractMode: bool(p.attractMode, d.attractMode),
    language: p.language === 'sv' || p.language === 'en' ? p.language : detectLang(),
    vibration: bool(p.vibration, d.vibration),
    musicEnabled: typeof p.musicEnabled === 'boolean' ? p.musicEnabled : d.musicEnabled,
    musicVolume: clamp(p.musicVolume, 0, 1, d.musicVolume),
    showTouchHints: typeof p.showTouchHints === 'boolean' ? p.showTouchHints : d.showTouchHints,
  };
}

/** Human friendly name for a KeyboardEvent.code value. */
export function keyLabel(code: string): string {
  const map: Record<string, string> = {
    ShiftLeft: 'L-Shift',
    ShiftRight: 'R-Shift',
    ControlLeft: 'L-Ctrl',
    ControlRight: 'R-Ctrl',
    AltLeft: 'L-Alt',
    AltRight: 'R-Alt',
    MetaLeft: 'L-Cmd',
    MetaRight: 'R-Cmd',
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    Slash: '/',
    Backslash: '\\',
    Period: '.',
    Comma: ',',
    Semicolon: ';',
    Quote: "'",
    BracketLeft: '[',
    BracketRight: ']',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
    Escape: 'Esc',
  };
  if (code === 'Space') return t('key.space');
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}
