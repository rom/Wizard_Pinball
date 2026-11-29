import { useEffect, useState } from 'react';
import { ACTIONS, DEFAULT_KEYS, DEFAULT_SETTINGS, DIFFICULTIES, DIFFICULTY_PRESETS, keyLabel } from '../game/settings';
import { listGamepads } from '../game/gamepad';
import { LANGUAGES, fmt, t } from '../i18n';
import type { Lang } from '../i18n';
import { songFor } from '../game/songs';
import { allTables } from '../game/customTables';
import type { Action, Settings, TiltPenalty } from '../game/types';
import { Modal } from './Modal';

type Tab = 'game' | 'display' | 'rules' | 'controls' | 'audio' | 'access';

export function SettingsPanel({
  settings,
  onChange,
  onClose,
  inGame,
  viewError,
  onShowTutorial,
}: {
  onShowTutorial?: () => void;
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
  const saveText = preset.ballSave ? t('common.seconds', { n: preset.ballSave }) : t('common.off');
  const [pads, setPads] = useState(() => listGamepads().map((g) => g.id));
  useEffect(() => {
    if (tab !== 'controls') return;
    const id = setInterval(() => setPads(listGamepads().map((g) => g.id)), 1000);
    return () => clearInterval(id);
  }, [tab]);

  return (
    <Modal title={t('set.title')} onClose={onClose} wide>
      <div className="tabs" role="tablist">
        {(
          [
            ['game', t('set.tab.game')],
            ['display', t('set.tab.display')],
            ['rules', t('set.tab.rules')],
            ['controls', t('set.tab.controls')],
            ['audio', t('set.tab.audio')],
            ['access', t('set.tab.access')],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'game' && (
        <div className="form">
          {inGame && <p className="note">{t('set.endsGame')}</p>}
          <Field label={t('set.language')}>
            <div className="seg">
              {LANGUAGES.map((l) => (
                <button key={l.id} lang={l.id} className={settings.language === l.id ? 'active' : ''} aria-pressed={settings.language === l.id} onClick={() => set('language', l.id as Lang)}>
                  {l.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t('set.table')}>
            <select value={settings.tableId} onChange={(e) => set('tableId', e.target.value)}>
              {allTables().map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('set.difficulty')}>
            <div className="seg">
              {DIFFICULTIES.map((d) => (
                <button key={d} className={settings.difficulty === d ? 'active' : ''} onClick={() => set('difficulty', d)}>
                  {t(`difficulty.${d}`)}
                </button>
              ))}
            </div>
          </Field>
          <p className="hint">
            {t('set.presetInfo', {
              label: t(`difficulty.${settings.difficulty}`),
              slope: Math.round((preset.gravity / 58) * 100),
              flippers: Math.round(preset.flipperLengthScale * 100),
              save: saveText,
            })}
            {preset.centerPost ? t('set.presetCentre') : ''}
            {preset.kickback ? t('set.presetKickback') : ''}
            {t('set.presetScore', { mult: preset.scoreMultiplier })}
          </p>
          <Field label={t('set.players')}>
            <div className="seg">
              {[1, 2, 3, 4].map((n) => (
                <button key={n} className={settings.players === n ? 'active' : ''} onClick={() => set('players', n)}>
                  {n}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t('set.balls', { n: settings.ballsPerGame })}>
            <input type="range" min={1} max={9} value={settings.ballsPerGame} onChange={(e) => set('ballsPerGame', +e.target.value)} />
          </Field>
          <Field label={t('set.ballSave')}>
            <select value={settings.ballSaveOverride} onChange={(e) => set('ballSaveOverride', +e.target.value)}>
              <option value={0}>{t('set.ballSaveDefault', { save: saveText })}</option>
              <option value={-1}>{t('common.off')}</option>
              {[5, 10, 15, 20, 30].map((s) => (
                <option key={s} value={s}>
                  {t('common.seconds', { n: s })}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('set.plunger', { n: Math.round(settings.plungerPower * 100) })}>
            <input type="range" min={0.6} max={1.4} step={0.05} value={settings.plungerPower} onChange={(e) => set('plungerPower', +e.target.value)} />
          </Field>
          <Field label={t('set.touchHints')}>
            <Toggle value={settings.showTouchHints} onChange={(v) => set('showTouchHints', v)} />
          </Field>
        </div>
      )}

      {tab === 'display' && (
        <div className="form">
          <Field label={t('set.view')}>
            <div className="seg">
              {(
                [
                  ['3d', t('set.view3d')],
                  ['2d', t('set.view2d')],
                ] as const
              ).map(([v, label]) => (
                <button key={v} className={settings.view === v ? 'active' : ''} onClick={() => set('view', v)}>
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t('set.style')}>
            <div className="seg">
              {(
                [
                  ['realistic', t('menu.realistic')],
                  ['arcade', t('menu.arcade')],
                ] as const
              ).map(([v, label]) => (
                <button key={v} className={settings.style3d === v ? 'active' : ''} disabled={settings.view !== '3d'} onClick={() => set('style3d', v)}>
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t('set.quality')}>
            <div className="seg">
              {(
                [
                  ['auto', t('set.q.auto')],
                  ['low', t('set.q.low')],
                  ['medium', t('set.q.medium')],
                  ['high', t('set.q.high')],
                ] as const
              ).map(([v, label]) => (
                <button key={v} className={settings.quality3d === v ? 'active' : ''} disabled={settings.view !== '3d'} onClick={() => set('quality3d', v)}>
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <p className="hint">
            {t('set.qualityHint')}
          </p>
          <Field label={t('set.showFps')}>
            <Toggle value={settings.showFps} onChange={(v) => set('showFps', v)} />
          </Field>
          <p className="hint">
            {t('set.styleHint')}
          </p>
          {viewError && <p className="note">{t('set.no3d', { error: viewError })}</p>}
        </div>
      )}

      {tab === 'rules' && (
        <div className="form">
          <Field label={t('set.multiball')}>
            <Toggle value={settings.multiball} onChange={(v) => set('multiball', v)} />
          </Field>
          <Field label={t('set.multiballBalls', { n: settings.multiballBalls })}>
            <input type="range" min={2} max={4} value={settings.multiballBalls} disabled={!settings.multiball} onChange={(e) => set('multiballBalls', +e.target.value)} />
          </Field>
          <Field label={t('set.multiballTrigger', { n: settings.multiballTrigger })}>
            <input type="range" min={1} max={6} value={settings.multiballTrigger} disabled={!settings.multiball} onChange={(e) => set('multiballTrigger', +e.target.value)} />
          </Field>
          <Field label={t('set.endBonus')}>
            <Toggle value={settings.endOfBallBonus} onChange={(v) => set('endOfBallBonus', v)} />
          </Field>
          <Field label={t('set.bankBonus')}>
            <select value={settings.targetBankBonus} onChange={(e) => set('targetBankBonus', +e.target.value)}>
              {[10000, 25000, 50000, 100000].map((v) => (
                <option key={v} value={v}>
                  {t('set.bankBonusOpt', { n: v })}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('set.maxMult', { n: settings.maxBonusMultiplier })}>
            <input type="range" min={1} max={10} value={settings.maxBonusMultiplier} onChange={(e) => set('maxBonusMultiplier', +e.target.value)} />
          </Field>
          <Field label={t('set.extraBall')}>
            <select value={settings.extraBallScore} onChange={(e) => set('extraBallScore', +e.target.value)}>
              {[0, 250000, 500000, 1000000, 2000000].map((v) => (
                <option key={v} value={v}>
                  {v ? fmt(v) : t('common.off')}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('set.tilt')}>
            <select value={settings.tiltPenalty} onChange={(e) => set('tiltPenalty', e.target.value as TiltPenalty)}>
              <option value="off">{t('set.tilt.off')}</option>
              <option value="loseBall">{t('set.tilt.loseBall')}</option>
              <option value="endGame">{t('set.tilt.endGame')}</option>
            </select>
          </Field>
          <div className="scoring-table">
            <h4>{t('set.scoring')}</h4>
            <ul>
              {([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((n) => (
                <li key={n}>{t(`set.scoring${n}`)}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {tab === 'controls' && (
        <div className="form">
          <p className="hint">{t('set.keysHint')}</p>
          <table className="keys-table">
            <tbody>
              {ACTIONS.map((a) => (
                <tr key={a.id}>
                  <th scope="row">{t(`action.${a.id}`)}</th>
                  {[0, 1].map((slot) => {
                    const code = settings.keys[a.id][slot];
                    const active = listening?.action === a.id && listening.slot === slot;
                    return (
                      <td key={slot}>
                        <button className={`keycap ${active ? 'listening' : ''}`} onClick={() => setListening({ action: a.id, slot })}>
                          {active ? t('set.pressKey') : code ? keyLabel(code) : '—'}
                        </button>
                        {code && !active && (
                          <button
                            className="keyclear"
                            aria-label={t('set.clearKey', { action: t(`action.${a.id}`), n: slot + 1 })}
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
            {t('set.resetKeys')}
          </button>
          <p className="hint">{t('set.touchHelp')}</p>
          <h4>{t('set.gamepad')}</h4>
          <p className="hint">{t('set.gamepadHelp')}</p>
          <p className="note">{pads.length ? t('set.gamepadFound', { name: pads.join(', ') }) : t('set.gamepadNone')}</p>
          <Field label={t('set.vibration')}>
            <Toggle value={settings.vibration} onChange={(v) => set('vibration', v)} />
          </Field>
        </div>
      )}

      {tab === 'access' && (
        <div className="form">
          <Field label={t('set.reduceMotion')}>
            <Toggle value={settings.reduceMotion} onChange={(v) => set('reduceMotion', v)} />
          </Field>
          <p className="hint">{t('set.reduceMotionHint')}</p>
          <Field label={t('set.highContrast')}>
            <Toggle value={settings.highContrast} onChange={(v) => set('highContrast', v)} />
          </Field>
          <p className="hint">{t('set.highContrastHint')}</p>
          <Field label={t('set.largeText')}>
            <Toggle value={settings.largeText} onChange={(v) => set('largeText', v)} />
          </Field>
          <Field label={t('set.announce')}>
            <Toggle value={settings.announce} onChange={(v) => set('announce', v)} />
          </Field>
          <p className="hint">{t('set.announceHint')}</p>
          <Field label={t('set.attract')}>
            <Toggle value={settings.attractMode} onChange={(v) => set('attractMode', v)} />
          </Field>
          <p className="hint">{t('set.attractHint')}</p>
          <p className="hint">{t('set.keyboardHint')}</p>
          {onShowTutorial && (
            <button className="btn ghost" onClick={onShowTutorial}>
              {t('set.showTutorial')}
            </button>
          )}
        </div>
      )}

      {tab === 'audio' && (
        <div className="form">
          <Field label={t('set.mute')}>
            <Toggle value={settings.muted} onChange={(v) => set('muted', v)} />
          </Field>
          <Field label={t('set.sfxVolume', { n: Math.round(settings.volume * 100) })}>
            <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => set('volume', +e.target.value)} />
          </Field>
          <Field label={t('set.music')}>
            <Toggle value={settings.musicEnabled} onChange={(v) => set('musicEnabled', v)} />
          </Field>
          <Field label={t('set.musicVolume', { n: Math.round(settings.musicVolume * 100) })}>
            <input type="range" min={0} max={1} step={0.05} value={settings.musicVolume} disabled={!settings.musicEnabled} onChange={(e) => set('musicVolume', +e.target.value)} />
          </Field>
          <p className="hint">{t('set.musicHint', { title: songFor(settings.tableId).title })}</p>
        </div>
      )}

      <div className="modal-actions">
        <button className="btn ghost" onClick={() => onChange({ ...structuredClone(DEFAULT_SETTINGS), tableId: settings.tableId, language: settings.language })}>
          {t('set.restore')}
        </button>
        <button className="btn primary" onClick={onClose}>
          {t('common.done')}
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
      <span>{value ? t('common.on') : t('common.off')}</span>
    </button>
  );
}
