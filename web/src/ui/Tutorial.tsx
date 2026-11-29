import { useState } from 'react';
import { keyLabel } from '../game/settings';
import type { Action, Settings } from '../game/types';
import { t } from '../i18n';
import type { TKey } from '../i18n';
import { Modal } from './Modal';

const SEEN_KEY = 'wizard-pinball.tutorialSeen';

export function tutorialSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* ignore */
  }
}

const STEPS = [1, 2, 3, 4, 5, 6, 7] as const;
const ICONS = ['🎯', '🚀', '🦋', '🫸', '💥', '🧙', '🌟'];

/** A short how-to-play walkthrough, shown on the first visit and from Help / Settings. */
export function Tutorial({ settings, touch, onClose }: { settings: Settings; touch: boolean; onClose: () => void }) {
  const [i, setI] = useState(0);
  const k = (a: Action) => settings.keys[a].map(keyLabel).join(t('common.or')) || t('common.unbound');
  const n = STEPS[i];
  const params = { key: k('plunger'), left: n === 4 ? k('nudgeLeft') : k('leftFlipper'), right: n === 4 ? k('nudgeRight') : k('rightFlipper'), up: k('nudgeUp') };
  const close = () => {
    markSeen();
    onClose();
  };
  const last = i === STEPS.length - 1;
  return (
    <Modal title={t('tut.title')} onClose={close}>
      <div className="tutorial" aria-live="polite">
        <div className="tut-icon" aria-hidden="true">
          {ICONS[i]}
        </div>
        <h3>{t(`tut.s${n}.title` as TKey)}</h3>
        <p>{t(`tut.s${n}.text` as TKey, params)}</p>
        {touch && (n === 2 || n === 3) && <p className="hint">{t(`tut.s${n}.touch` as TKey)}</p>}
        <div className="tut-dots" aria-label={t('tut.step', { n: i + 1, total: STEPS.length })}>
          {STEPS.map((s, j) => (
            <button key={s} className={j === i ? 'active' : ''} aria-label={t('tut.step', { n: j + 1, total: STEPS.length })} onClick={() => setI(j)} />
          ))}
        </div>
      </div>
      <div className="modal-actions">
        {i > 0 ? (
          <button className="btn ghost" onClick={() => setI(i - 1)}>
            {t('common.back')}
          </button>
        ) : (
          <button className="btn ghost" onClick={close}>
            {t('common.skip')}
          </button>
        )}
        <button className="btn primary" onClick={() => (last ? close() : setI(i + 1))} autoFocus>
          {last ? t('tut.start') : t('common.next')}
        </button>
      </div>
    </Modal>
  );
}
