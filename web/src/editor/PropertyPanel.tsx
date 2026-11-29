import { useId } from 'react';
import type { TableLayout } from '../game/types';
import { LABEL_MAX } from '../game/customTables';
import { NumberField, TextField, Toggle } from './fields';
import { te } from './i18n';
import { CAPS, type ElRef, allRefs, centroid, elementCenter, laneSpacing, refExists, setBank, setLanes, updateElement } from './model';

const DEG = 180 / Math.PI;
const toDeg = (r: number) => Math.round(r * DEG * 10) / 10;
const toRad = (d: number) => Math.round((d / DEG) * 10000) / 10000;

/** Human label for an element: "Pop bumper 2", "Vortex", "Drop targets"… */
export function refLabel(layout: TableLayout, ref: ElRef): string {
  if (ref.kind === 'bank' || ref.kind === 'lanes') return te(`kind.${ref.kind}`);
  if (ref.kind === 'toy') {
    const t = layout.toys?.[ref.index];
    if (!t) return te('kind.toy');
    if (t.kind === 'bash') return `${te('kind.bash')} “${t.name}”`;
    return te('elementN', { kind: te(t.kind === 'vortex' ? 'kind.vortex' : 'kind.captive'), n: ref.index + 1 });
  }
  if (ref.kind === 'standup') {
    const g = layout.standups?.[ref.index];
    if (g?.label) return `${te('kind.standup')} “${g.label}”`;
  }
  if (ref.kind === 'upperFlipper') {
    const f = layout.upperFlippers[ref.index];
    return te('elementN', { kind: te(f?.side === 'right' ? 'kind.upperRight' : 'kind.upperLeft'), n: ref.index + 1 });
  }
  return te('elementN', { kind: te(`kind.${ref.kind}`), n: ref.index + 1 });
}

const refKey = (r: ElRef) => `${r.kind}:${r.index}`;

export function PropertyPanel({
  layout,
  selected,
  onSelect,
  onChange,
  onDelete,
}: {
  layout: TableLayout;
  selected: ElRef | null;
  onSelect: (r: ElRef | null) => void;
  onChange: (l: TableLayout, key: string) => void;
  onDelete: () => void;
}) {
  const selId = useId();
  const sel = refExists(layout, selected) ? selected : null;
  const refs = allRefs(layout);
  const k = sel ? refKey(sel) : '';
  const upd = (field: string, v: unknown) => sel && onChange(updateElement(layout, sel, { [field]: v }), `${k}:${field}`);

  const xy = () => {
    const c = sel ? elementCenter(layout, sel) : { x: 0, y: 0 };
    return (
      <div className="te-row2">
        <NumberField label={te('x')} value={c.x} min={0.25} max={18.95} step={0.1} onChange={(v) => upd('x', v)} />
        <NumberField label={te('y')} value={c.y} min={0.8} max={38} step={0.1} onChange={(v) => upd('y', v)} />
      </div>
    );
  };

  let body: React.ReactNode = <p className="hint">{te('noSelection')}</p>;
  if (sel) {
    switch (sel.kind) {
      case 'bumper': {
        const b = layout.bumpers[sel.index];
        body = (
          <>
            {xy()}
            <NumberField label={te('radius')} value={b.r} min={0.5} max={1.3} step={0.05} onChange={(v) => upd('r', v)} />
          </>
        );
        break;
      }
      case 'post': {
        const p = layout.posts[sel.index];
        body = (
          <>
            {xy()}
            <NumberField label={te('radius')} value={p.r} min={0.2} max={0.6} step={0.05} onChange={(v) => upd('r', v)} />
          </>
        );
        break;
      }
      case 'saucer': {
        const s = layout.saucers[sel.index];
        const isLock = layout.lock?.saucer === sel.index;
        body = (
          <>
            {xy()}
            <div className="te-row2">
              <NumberField label={te('ejectAngle')} value={toDeg(s.ejectAngle)} min={-360} max={360} step={5} onChange={(v) => upd('ejectAngle', toRad(v))} />
              <NumberField label={te('ejectSpeed')} value={s.ejectSpeed} min={10} max={40} step={1} onChange={(v) => upd('ejectSpeed', v)} />
            </div>
            <Toggle
              label={te('lockSaucer')}
              on={isLock}
              onChange={(on) => {
                const L = { ...layout };
                if (on) L.lock = { saucer: sel.index };
                else delete L.lock;
                onChange(L, `${k}:lock`);
              }}
            />
          </>
        );
        break;
      }
      case 'spinner': {
        const s = layout.spinners![sel.index];
        body = (
          <>
            {xy()}
            <div className="te-row2">
              <NumberField label={te('angle')} value={toDeg(s.angle)} min={-90} max={90} step={5} onChange={(v) => upd('angle', toRad(v))} />
              <NumberField label={te('width')} value={s.width} min={0.8} max={2.5} step={0.05} onChange={(v) => upd('width', v)} />
            </div>
          </>
        );
        break;
      }
      case 'standup': {
        const g = layout.standups![sel.index];
        body = (
          <>
            {xy()}
            <NumberField label={te('angle')} value={toDeg(g.angle)} min={-180} max={180} step={5} onChange={(v) => upd('angle', toRad(v))} />
            <TextField label={te('label')} value={g.label ?? ''} maxLength={LABEL_MAX} onChange={(v) => upd('label', v.toUpperCase())} />
          </>
        );
        break;
      }
      case 'bank': {
        const c = centroid(layout.targetBank.targets);
        const n = layout.targetBank.targets.length;
        body = (
          <>
            {xy()}
            <div className="te-row2">
              <NumberField label={te('count')} value={n} min={CAPS.bankMin} max={CAPS.bankMax} step={1} onChange={(v) => onChange(setBank(layout, { count: Math.round(v), x: c.x, y: c.y }), `${k}:count`)} />
              <NumberField label={te('angle')} value={toDeg(layout.targetBank.angle)} min={-180} max={180} step={5} onChange={(v) => onChange(setBank(layout, { angle: toRad(v) }), `${k}:angle`)} />
            </div>
          </>
        );
        break;
      }
      case 'lanes': {
        const xs = layout.topLanes.xs;
        const c = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
        body = (
          <>
            <div className="te-row2">
              <NumberField label={te('count')} value={xs.length} min={CAPS.lanesMin} max={CAPS.lanesMax} step={1} onChange={(v) => onChange(setLanes(layout, { count: Math.round(v) }), `${k}:count`)} />
              <NumberField label={te('spacing')} value={laneSpacing(layout)} min={1.9} max={3.2} step={0.05} onChange={(v) => onChange(setLanes(layout, { spacing: v }), `${k}:spacing`)} />
            </div>
            <div className="te-row2">
              <NumberField label={te('centerX')} value={c} min={2} max={17} step={0.1} onChange={(v) => onChange(setLanes(layout, { centerX: v }), `${k}:cx`)} />
              <NumberField label={te('laneY')} value={layout.topLanes.y} min={1} max={10} step={0.1} onChange={(v) => onChange(setLanes(layout, { y: v }), `${k}:y`)} />
            </div>
            <NumberField label={te('length')} value={layout.topLanes.length} min={1} max={3.5} step={0.1} onChange={(v) => onChange(setLanes(layout, { length: v }), `${k}:len`)} />
          </>
        );
        break;
      }
      case 'upperFlipper': {
        const f = layout.upperFlippers[sel.index];
        body = (
          <>
            {xy()}
            <NumberField label={te('length')} value={f.length} min={1.5} max={3} step={0.05} onChange={(v) => upd('length', v)} />
            <div className="te-field">
              <span className="te-field-label" id={`${selId}-side`}>
                {te('side')}
              </span>
              <div className="seg small" role="group" aria-labelledby={`${selId}-side`}>
                {(['left', 'right'] as const).map((s) => (
                  <button key={s} type="button" className={f.side === s ? 'active' : ''} aria-pressed={f.side === s} onClick={() => upd('side', s)}>
                    {te(s)}
                  </button>
                ))}
              </div>
            </div>
          </>
        );
        break;
      }
      case 'toy': {
        const t = layout.toys![sel.index];
        if (t.kind === 'vortex') {
          body = (
            <>
              {xy()}
              <div className="te-row2">
                <NumberField label={te('radius')} value={t.r} min={0.6} max={2} step={0.05} onChange={(v) => upd('r', v)} />
                <NumberField label={te('strength')} value={t.strength} min={10} max={70} step={1} onChange={(v) => upd('strength', v)} />
              </div>
            </>
          );
        } else if (t.kind === 'bash') {
          body = (
            <>
              {xy()}
              <TextField label={te('name')} value={t.name} maxLength={LABEL_MAX} required onChange={(v) => upd('name', v.toUpperCase())} />
              <div className="te-row2">
                <NumberField label={te('hits')} value={t.hitsToDefeat} min={1} max={20} step={1} onChange={(v) => upd('hitsToDefeat', Math.round(v))} />
                <NumberField label={te('range')} value={t.range} min={0} max={4} step={0.1} onChange={(v) => upd('range', v)} />
              </div>
              <div className="te-row2">
                <NumberField label={te('axis')} value={toDeg(t.axis)} min={-180} max={180} step={5} onChange={(v) => upd('axis', toRad(v))} />
                <NumberField label={te('period')} value={t.period} min={1.5} max={12} step={0.5} onChange={(v) => upd('period', v)} />
              </div>
            </>
          );
        } else {
          body = (
            <>
              <div className="te-row2">
                <NumberField label={te('x')} value={t.x} disabled onChange={() => {}} />
                <NumberField label={te('y')} value={t.y} disabled onChange={() => {}} />
              </div>
              <p className="hint">{te('captiveNote')}</p>
            </>
          );
        }
        break;
      }
    }
  }

  const canDelete = !!sel && sel.kind !== 'bank' && sel.kind !== 'lanes';
  return (
    <div className="te-props">
      <label className="te-text" htmlFor={selId}>
        <span>{te('element')}</span>
        <select
          id={selId}
          value={sel ? refKey(sel) : ''}
          onChange={(e) => {
            const r = refs.find((x) => refKey(x) === e.target.value) ?? null;
            onSelect(r);
          }}
        >
          <option value="">{te('choose')}</option>
          {refs.map((r) => (
            <option key={refKey(r)} value={refKey(r)}>
              {refLabel(layout, r)}
            </option>
          ))}
        </select>
      </label>
      {sel && <h3 className="te-h3">{refLabel(layout, sel)}</h3>}
      {body}
      {canDelete && (
        <button type="button" className="btn ghost te-danger" onClick={onDelete}>
          {te('deleteElement')}
        </button>
      )}
      <p className="hint te-small">{te('units')}</p>
    </div>
  );
}
