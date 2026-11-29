/**
 * Gamepad input (standard mapping) and haptic feedback.
 *
 * Buttons: LB / LT = left flipper, RB / RT = right flipper, A or D-pad down =
 * plunger, D-pad left / right = nudge, Y = nudge up, Start = start / pause,
 * Back (View) = 2D / 3D view.
 */
import type { SoundName } from './engine';
import type { Action } from './types';

export const GAMEPAD_BUTTONS: Partial<Record<Action, number[]>> = {
  leftFlipper: [4, 6],
  rightFlipper: [5, 7],
  plunger: [0, 13],
  nudgeLeft: [14],
  nudgeRight: [15],
  nudgeUp: [3],
  view: [8],
};
/** Start: starts a game when none is running, otherwise pauses. */
export const START_BUTTON = 9;

const pressed = (b: GamepadButton | undefined) => !!b && (b.pressed || b.value > 0.5);

export function listGamepads(): Gamepad[] {
  try {
    return (navigator.getGamepads?.() ?? []).filter((g): g is Gamepad => !!g && g.connected);
  } catch {
    return [];
  }
}

/** The set of actions held on any connected gamepad (plus 'start' for the Start button). */
export function readGamepads(): Set<Action> {
  const out = new Set<Action>();
  for (const g of listGamepads()) {
    for (const [action, idx] of Object.entries(GAMEPAD_BUTTONS) as [Action, number[]][]) {
      if (idx.some((i) => pressed(g.buttons[i]))) out.add(action);
    }
    // analogue stick as a fallback for the D-pad nudges
    const x = g.axes[0] ?? 0;
    if (x < -0.8) out.add('nudgeLeft');
    if (x > 0.8) out.add('nudgeRight');
    if (pressed(g.buttons[START_BUTTON])) out.add('start');
  }
  return out;
}

// ------------------------------------------------------------------ haptics

/** Vibration pattern (ms, strength 0..1) for game events. */
const HAPTICS: Partial<Record<SoundName, [number, number]>> = {
  bumper: [25, 0.5],
  sling: [18, 0.4],
  flipperUp: [12, 0.25],
  kickback: [40, 0.7],
  launch: [35, 0.6],
  drain: [120, 0.6],
  tiltWarning: [80, 0.8],
  tilt: [300, 1],
  multiball: [200, 0.9],
  jackpot: [180, 1],
  toyDefeat: [220, 1],
  extraBall: [160, 0.8],
  mission: [120, 0.7],
  wizard: [350, 1],
  nudge: [30, 0.5],
  lock: [90, 0.7],
};

let lastBuzz = 0;

/** Rumble the gamepad(s) and vibrate the phone for a game event. */
export function buzz(name: SoundName, phone: boolean): void {
  const h = HAPTICS[name];
  if (!h) return;
  const now = performance.now();
  // keep rapid-fire events (bumper chains) from merging into one long buzz
  if (h[1] < 0.6 && now - lastBuzz < 60) return;
  lastBuzz = now;
  const [ms, strength] = h;
  let rumbled = false;
  for (const g of listGamepads()) {
    const act = (g as Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }).vibrationActuator;
    if (act?.playEffect) {
      rumbled = true;
      act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: Math.min(1, strength + 0.2) }).catch(() => {});
    }
  }
  // phones: flipper taps are frequent – only buzz for the bigger events
  if (phone && !rumbled && name !== 'flipperUp' && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(ms);
    } catch {
      /* not allowed */
    }
  }
}
