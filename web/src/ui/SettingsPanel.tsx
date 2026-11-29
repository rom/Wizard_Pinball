import { useEffect, useState } from 'react';
import { ACTIONS, DEFAULT_KEYS, DEFAULT_SETTINGS, DIFFICULTIES, DIFFICULTY_PRESETS, keyLabel } from '../game/settings';
import { songFor } from '../game/songs';
import { TABLES } from '../game/tables';
import type { Action, Settings, TiltPenalty } from '../game/types';
import { Modal } from './Modal';

type Tab = 'game' | 'display' | 'rules' | 'controls' | 'audio' | 'access';

export function SettingsPanel({
  settings,
  onChange,
  onClose,
  inGame,
  viewError,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
  inGame: boolean;
  viewError?: string | null;
}) {
  const [tab, setTab] = useState<Tab>('game');
  const [listening, setListening] = useState<{ action: Action; slot: number } | null>(null);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });

  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setListening(null);
        return;
      }
      const keys: Record<Action, string[]> = { ...settings.keys };
      // a key can only drive one action
      for (const a of ACTIONS) keys[a.id] = keys[a.id].filter((c) => c !== e.code);
      const list = [...keys[listening.action]];
      list[listening.slot] = e.code;
      keys[listening.action] = list.filter(Boolean).slice(0, 2);
      onChange({ ...settings, keys });
      setListening(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listening, settings, onChange]);

  const preset = DIFFICULTY_PRESETS[settings.difficulty];

  return (
    <Modal title="Settings" onClose={onClose} wide>
      <div className="tabs" role="tablist">
        {(
          [
            ['game', 'Gameplay'],
            ['display', 'Display'],
            ['rules', 'Rules & scoring'],
            ['controls', 'Controls'],
            ['audio', 'Sound'],
            ['access', 'Accessibility'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'game' && (
        <div className="form">
          {inGame && <p className="note">Changing the table or difficulty ends the current game.</p>}
          <Field label="Table">
            <select value={settings.tableId} onChange={(e) => set('tableId', e.target.value)}>
              {TABLES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Difficulty">
            <div className="seg">
              {DIFFICULTIES.map((d) => (
                <button key={d} className={settings.difficulty === d ? 'active' : ''} onClick={() => set('difficulty', d)}>
                  {DIFFICULTY_PRESETS[d].label}
                </button>
              ))}
            </div>
          </Field>
          <p className="hint">
            {preset.label}: table slope {Math.round((preset.gravity / 58) * 100)}% · flippers {Math.round(preset.flipperLengthScale * 100)}% · ball save{' '}
            {preset.ballSave ? `${preset.ballSave}s` : 'off'} · {preset.centerPost ? 'centre post · ' : ''}
            {preset.kickback ? 'outlane kickbacks · ' : ''}score ×{preset.scoreMultiplier}
          </p>
          <Field label="Players">
            <div className="seg">
              {[1, 2, 3, 4].map((n) => (
                <button key={n} className={settings.players === n ? 'active' : ''} onClick={() => set('players', n)}>
                  {n}
                </button>
              ))}
            </div>
          </Field>
          <Field label={`Balls per game: ${settings.ballsPerGame}`}>
            <input type="range" min={1} max={9} value={settings.ballsPerGame} onChange={(e) => set('ballsPerGame', +e.target.value)} />
          </Field>
          <Field label="Ball save">
            <select value={settings.ballSaveOverride} onChange={(e) => set('ballSaveOverride', +e.target.value)}>
              <option value={0}>Difficulty default ({preset.ballSave ? `${preset.ballSave}s` : 'off'})</option>
              <option value={-1}>Off</option>
              {[5, 10, 15, 20, 30].map((s) => (
                <option key={s} value={s}>
                  {s} seconds
                </option>
              ))}
            </select>
          </Field>
          <Field label={`Plunger power: ${Math.round(settings.plungerPower * 100)}%`}>
            <input type="range" min={0.6} max={1.4} step={0.05} value={settings.plungerPower} onChange={(e) => set('plungerPower', +e.target.value)} />
          </Field>
          <Field label="Touch hints">
            <Toggle value={settings.showTouchHints} onChange={(v) => set('showTouchHints', v)} />
          </Field>
        </div>
      )}

      {tab === 'display' && (
        <div className="form">
          <Field label="View">
            <div className="seg">
              {(
                [
                  ['3d', '3D (fixed camera)'],
                  ['2d', '2D (top-down)'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} className={settings.view === v ? 'active' : ''} onClick={() => set('view', v)}>
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="3D style">
            <div className="seg">
              {(
                [
                  ['realistic', 'Realistic'],
                  ['arcade', 'Arcade'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} className={settings.style3d === v ? 'active' : ''} disabled={settings.view !== '3d'} onClick={() => set('style3d', v)}>
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="3D quality">
            <div className="seg">
              {(
                [
                  ['auto', 'Auto'],
                  ['low', 'Low'],
                  ['medium', 'Medium'],
                  ['high', 'High'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} className={settings.quality3d === v ? 'active' : ''} disabled={settings.view !== '3d'} onClick={() => set('quality3d', v)}>
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <p className="hint">
            Low: no shadows or glow, lower resolution. Medium: soft shadows, lighter glow. High: full shadows, sharpest playfield. Auto starts high and steps down if the
            frame rate stays under 45 FPS during play; the level it settles on is remembered.
          </p>
          <Field label="Show FPS counter">
            <Toggle value={settings.showFps} onChange={(v) => set('showFps', v)} />
          </Field>
          <p className="hint">
            Realistic: wood cabinet, chrome rails, reflective ball and soft shadows. Arcade: black cabinet with neon edges and a bloom glow. The 3D camera stays fixed at
            the player&apos;s position and only zooms to fit the window. The physics is identical in both views.
          </p>
          {viewError && <p className="note">3D is not available on this device ({viewError}), so the 2D view is shown.</p>}
        </div>
      )}

      {tab === 'rules' && (
        <div className="form">
          <Field label="Multiball">
            <Toggle value={settings.multiball} onChange={(v) => set('multiball', v)} />
          </Field>
          <Field label={`Multiball balls: ${settings.multiballBalls}`}>
            <input type="range" min={2} max={4} value={settings.multiballBalls} disabled={!settings.multiball} onChange={(e) => set('multiballBalls', +e.target.value)} />
          </Field>
          <Field label={`Shots to start multiball: ${settings.multiballTrigger}`}>
            <input type="range" min={1} max={6} value={settings.multiballTrigger} disabled={!settings.multiball} onChange={(e) => set('multiballTrigger', +e.target.value)} />
          </Field>
          <Field label="End-of-ball bonus">
            <Toggle value={settings.endOfBallBonus} onChange={(v) => set('endOfBallBonus', v)} />
          </Field>
          <Field label="Target bank bonus">
            <select value={settings.targetBankBonus} onChange={(e) => set('targetBankBonus', +e.target.value)}>
              {[10000, 25000, 50000, 100000].map((v) => (
                <option key={v} value={v}>
                  {v.toLocaleString('en-US')} (×1 … ×4 for repeat completions)
                </option>
              ))}
            </select>
          </Field>
          <Field label={`Max bonus multiplier: ×${settings.maxBonusMultiplier}`}>
            <input type="range" min={1} max={10} value={settings.maxBonusMultiplier} onChange={(e) => set('maxBonusMultiplier', +e.target.value)} />
          </Field>
          <Field label="Extra ball at score">
            <select value={settings.extraBallScore} onChange={(e) => set('extraBallScore', +e.target.value)}>
              {[0, 250000, 500000, 1000000, 2000000].map((v) => (
                <option key={v} value={v}>
                  {v ? v.toLocaleString('en-US') : 'Off'}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tilt penalty (game-over condition)">
            <select value={settings.tiltPenalty} onChange={(e) => set('tiltPenalty', e.target.value as TiltPenalty)}>
              <option value="off">Off – nudge freely</option>
              <option value="loseBall">Lose ball and bonus</option>
              <option value="endGame">Tilt ends the game</option>
            </select>
          </Field>
          <div className="scoring-table">
            <h4>Scoring (before difficulty multiplier)</h4>
            <ul>
              <li>Pop bumper 1,000 · Slingshot 100 · Drop target 5,000</li>
              <li>Top lane 2,500 · all lanes 10,000 + bonus multiplier</li>
              <li>Return lane 1,000 · Outlane 5,000 · Ramp 15,000 (combo ×2)</li>
              <li>Saucer 7,500 · Jackpot (multiball ramps/saucers) 100,000</li>
              <li>Stand-up target 1,500 · complete a group 20,000</li>
              <li>Spinner 100 per spin · Captive ball 10,000 · Vortex 500</li>
              <li>Moving toy 2,500 per hit, 50,000 when defeated · Ball lock 15,000</li>
              <li>Everything scores ×2 during multiball</li>
            </ul>
          </div>
        </div>
      )}

      {tab === 'controls' && (
        <div className="form">
          <p className="hint">Click a slot, then press the key you want. Esc cancels. Each action can have two keys.</p>
          <table className="keys-table">
            <tbody>
              {ACTIONS.map((a) => (
                <tr key={a.id}>
                  <th scope="row">{a.label}</th>
                  {[0, 1].map((slot) => {
                    const code = settings.keys[a.id][slot];
                    const active = listening?.action === a.id && listening.slot === slot;
                    return (
                      <td key={slot}>
                        <button className={`keycap ${active ? 'listening' : ''}`} onClick={() => setListening({ action: a.id, slot })}>
                          {active ? 'press a key…' : code ? keyLabel(code) : '—'}
                        </button>
                        {code && !active && (
                          <button
                            className="keyclear"
                            aria-label={`Clear ${a.label} key ${slot + 1}`}
                            onClick={() => set('keys', { ...settings.keys, [a.id]: settings.keys[a.id].filter((_, i) => i !== slot) })}
                          >
                            ×
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn ghost" onClick={() => set('keys', structuredClone(DEFAULT_KEYS))}>
            Reset keys to defaults
          </button>
          <p className="hint">Touch / mouse: tap the left or right half of the table for the flippers, and hold the shooter lane (bottom right) to pull the plunger.</p>
        </div>
      )}

      {tab === 'access' && (
        <div className="form">
          <Field label="Reduce motion">
            <Toggle value={settings.reduceMotion} onChange={(v) => set('reduceMotion', v)} />
          </Field>
          <p className="hint">No screen or camera shake, no particle bursts and no strobing: blinking lamps and full-screen flashes are shown steadily. Follows your system setting by default.</p>
          <Field label="High contrast">
            <Toggle value={settings.highContrast} onChange={(v) => set('highContrast', v)} />
          </Field>
          <p className="hint">A bright yellow ring around every ball, stronger outlines and brighter text in the menus and score display.</p>
          <Field label="Larger text">
            <Toggle value={settings.largeText} onChange={(v) => set('largeText', v)} />
          </Field>
          <Field label="Screen reader announcements">
            <Toggle value={settings.announce} onChange={(v) => set('announce', v)} />
          </Field>
          <p className="hint">Announces new balls, player turns, multiball, jackpots, tilt warnings and the final score through a live region.</p>
          <Field label="Attract mode">
            <Toggle value={settings.attractMode} onChange={(v) => set('attractMode', v)} />
          </Field>
          <p className="hint">The table plays a silent demo game behind the menu and goes full screen after 20 seconds without input.</p>
          <p className="hint">All controls can be remapped under Controls, and every screen works with the keyboard alone (Tab, Enter, Esc).</p>
        </div>
      )}

      {tab === 'audio' && (
        <div className="form">
          <Field label="Mute">
            <Toggle value={settings.muted} onChange={(v) => set('muted', v)} />
          </Field>
          <Field label={`Sound effects volume: ${Math.round(settings.volume * 100)}%`}>
            <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => set('volume', +e.target.value)} />
          </Field>
          <Field label="Background music">
            <Toggle value={settings.musicEnabled} onChange={(v) => set('musicEnabled', v)} />
          </Field>
          <Field label={`Music volume: ${Math.round(settings.musicVolume * 100)}%`}>
            <input type="range" min={0} max={1} step={0.05} value={settings.musicVolume} disabled={!settings.musicEnabled} onChange={(e) => set('musicVolume', +e.target.value)} />
          </Field>
          <p className="hint">
            Every table has its own tune, synthesized live; it speeds up and adds a lead melody during multiball. This table plays <b>“{songFor(settings.tableId).title}”</b>.
          </p>
        </div>
      )}

      <div className="modal-actions">
        <button className="btn ghost" onClick={() => onChange({ ...structuredClone(DEFAULT_SETTINGS), tableId: settings.tableId })}>
          Restore defaults
        </button>
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <span className="field-control">{children}</span>
    </div>
  );
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={value} className={`toggle ${value ? 'on' : ''}`} onClick={() => onChange(!value)}>
      <i />
      <span>{value ? 'On' : 'Off'}</span>
    </button>
  );
}
