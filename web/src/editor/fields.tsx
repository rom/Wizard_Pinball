import { useEffect, useId, useState } from 'react';
import { fmt } from '../i18n';

const round = (v: number, step: number) => {
  const d = Math.max(0, Math.min(4, Math.ceil(-Math.log10(step))));
  return Number(v.toFixed(d));
};

/** A labelled number input that tolerates half-typed values and clamps on commit. */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 0.1,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(round(value, step)));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(String(round(value, step)));
  }, [value, step, focused]);
  const commit = (s: string) => {
    const n = Number(s.replace(',', '.'));
    if (s.trim() === '' || !Number.isFinite(n)) return;
    const c = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
    if (c !== value) onChange(c);
  };
  return (
    <label className="te-num" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        value={draft}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setDraft(String(round(value, step)));
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          commit(e.target.value);
        }}
      />
    </label>
  );
}

/** A labelled slider with its value shown next to it. */
export function SliderField({ label, value, onChange, min, max, step }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number }) {
  const id = useId();
  return (
    <div className="te-slider">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <output htmlFor={id}>{fmt(round(value, step))}</output>
    </div>
  );
}

export function TextField({ label, value, onChange, maxLength, required }: { label: string; value: string; onChange: (v: string) => void; maxLength: number; required?: boolean }) {
  const id = useId();
  return (
    <label className="te-text" htmlFor={id}>
      <span>{label}</span>
      <input id={id} type="text" value={value} maxLength={maxLength} required={required} aria-required={required} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
    </label>
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <label className="te-color" htmlFor={id}>
      <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{label}</span>
    </label>
  );
}

export function Toggle({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}>
      <i aria-hidden="true" />
      {label}
    </button>
  );
}
