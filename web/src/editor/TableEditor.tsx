import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  NAME_MAX,
  PATTERNS,
  TAGLINE_MAX,
  LABEL_MAX,
  blankLayout,
  deleteCustomTable,
  getCustomTable,
  listCustomTables,
  newCustomId,
  sanitizeLayout,
  saveCustomTable,
} from '../game/customTables';
import { TABLES } from '../game/tables';
import type { Pt, Settings, TableLayout, Theme } from '../game/types';
import { ConfirmDialog, ExportDialog, ImportDialog, TablesDialog } from './EditorDialogs';
import { EditorPreview, type Marker } from './EditorPreview';
import { ColorField, SliderField, TextField, Toggle } from './fields';
import { historyReducer, initHistory } from './history';
import { errorText } from '../i18n/messages';
import { type EditorKey, te, teMaybe } from './i18n';
import {
  type AddKind,
  CAPS,
  type ElRef,
  RAMP_PRESETS,
  type RampPreset,
  addElement,
  canAdd,
  clone,
  deleteElement,
  hasRamp,
  moveElement,
  refExists,
  setBank,
  setLanes,
  toggleRamp,
} from './model';
import { PropertyPanel, refLabel } from './PropertyPanel';
import { type Issue, type SimReport, hasErrors, simulateLayoutAsync, simulationIssues, staticChecks } from './validate';
import './editor.css';

export interface TableEditorProps {
  settings: Settings;
  /** Open this table: a custom table is edited in place, a built-in one is copied. */
  initialTableId?: string;
  onClose: () => void;
  /** Called after the table has been saved; play it. */
  onPlay: (tableId: string) => void;
}

type Tab = 'selected' | 'theme' | 'checks';
type Dialog =
  | { kind: 'tables' }
  | { kind: 'export' }
  | { kind: 'import' }
  | { kind: 'confirm'; message: string; label: string; action: () => void }
  | null;

interface SimState {
  running: boolean;
  progress: number;
  report: SimReport | null;
  forJson: string;
}

const ADD_ITEMS: { kind: AddKind; label: EditorKey; glyph: string }[] = [
  { kind: 'bumper', label: 'kind.bumper', glyph: 'bumper' },
  { kind: 'post', label: 'kind.post', glyph: 'post' },
  { kind: 'saucer', label: 'kind.saucer', glyph: 'saucer' },
  { kind: 'spinner', label: 'kind.spinner', glyph: 'spinner' },
  { kind: 'standup', label: 'kind.standup', glyph: 'standup' },
  { kind: 'vortex', label: 'kind.vortex', glyph: 'vortex' },
  { kind: 'bash', label: 'kind.bash', glyph: 'bash' },
  { kind: 'upperLeft', label: 'kind.upperLeft', glyph: 'flipper-l' },
  { kind: 'upperRight', label: 'kind.upperRight', glyph: 'flipper-r' },
];

const COLOR_KEYS: (keyof Omit<Theme, 'pattern'>)[] = ['fieldTop', 'fieldBottom', 'neon', 'accent', 'glow', 'rubber'];
const RAMP_KEYS: { key: RampPreset; label: EditorKey }[] = [
  { key: 'left', label: 'rampLeft' },
  { key: 'center', label: 'rampCenter' },
  { key: 'right', label: 'rampRight' },
];

/** A copy of any table as a new, unsaved custom table. */
function copyOf(t: TableLayout): TableLayout {
  const l = sanitizeLayout(clone(t), { id: newCustomId() });
  let name = te('copyName', { name: t.name });
  if (Array.from(name).length > NAME_MAX) {
    const suffix = te('copyName', { name: '' });
    name = Array.from(t.name).slice(0, Math.max(1, NAME_MAX - Array.from(suffix).length)).join('').trimEnd() + suffix;
    name = Array.from(name).slice(0, NAME_MAX).join('');
  }
  l.name = name;
  return l;
}

function initialLayout(id?: string): { layout: TableLayout; showTables: boolean } {
  if (id) {
    const c = getCustomTable(id);
    if (c) return { layout: c, showTables: false };
    const b = TABLES.find((t) => t.id === id);
    if (b) return { layout: copyOf(b), showTables: false };
  }
  return { layout: blankLayout(), showTables: true };
}

const refKey = (r: ElRef) => `${r.kind}:${r.index}`;
const isTyping = (el: EventTarget | null) => {
  const h = el as HTMLElement | null;
  if (!h || !h.tagName) return false;
  const tag = h.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || h.isContentEditable;
};

export function TableEditor(props: TableEditorProps) {
  const { settings, initialTableId, onClose, onPlay } = props;
  const [init] = useState(() => initialLayout(initialTableId));
  const [hist, dispatch] = useReducer(historyReducer, init.layout, initHistory);
  const layout = hist.present;
  const [baseline, setBaseline] = useState(() => JSON.stringify(init.layout));
  const [selected, setSelected] = useState<ElRef | null>(null);
  const [tab, setTab] = useState<Tab>('selected');
  const [dialog, setDialog] = useState<Dialog>(init.showTables ? { kind: 'tables' } : null);
  const [custom, setCustom] = useState<TableLayout[]>(() => listCustomTables());
  const [status, setStatus] = useState('');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [focus, setFocus] = useState<Pt | null>(null);
  const [sim, setSim] = useState<SimState>({ running: false, progress: 0, report: null, forJson: '' });
  const simAbort = useRef<AbortController | null>(null);
  const dragBase = useRef<{ base: TableLayout; ref: ElRef } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const json = useMemo(() => JSON.stringify(layout), [layout]);
  const dirty = json !== baseline;
  const stored = custom.some((t) => t.id === layout.id);
  const issues = useMemo(() => staticChecks(layout), [layout]);
  const simFresh = !!sim.report && sim.forJson === json;
  const simIssues = useMemo(() => (sim.report && simFresh ? simulationIssues(sim.report) : []), [sim.report, simFresh]);
  const allIssues = useMemo(() => [...issues, ...simIssues], [issues, simIssues]);
  const errorCount = allIssues.filter((i) => i.level === 'error').length;
  const warningCount = allIssues.length - errorCount;
  const blocked = hasErrors(allIssues);

  const markers: Marker[] = useMemo(
    () => allIssues.filter((i) => i.at).map((i) => ({ x: i.at!.x, y: i.at!.y, level: i.level, sim: i.code.startsWith('sim') })),
    [allIssues],
  );

  // keep the selection valid after undo/delete
  useEffect(() => {
    if (selected && !refExists(layout, selected)) setSelected(null);
  }, [layout, selected]);

  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => setFocus(null), 2600);
    return () => clearTimeout(t);
  }, [focus]);

  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(''), 4000);
    return () => clearTimeout(t);
  }, [status]);

  useEffect(() => () => simAbort.current?.abort(), []);

  // warn before leaving the page with unsaved work
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  // ------------------------------------------------------------ edits
  const edit = useCallback((l: TableLayout, key?: string) => dispatch({ type: 'set', layout: l, key }), []);

  const load = (l: TableLayout) => {
    simAbort.current?.abort();
    dispatch({ type: 'reset', layout: l });
    setBaseline(JSON.stringify(l));
    setSelected(null);
    setSim({ running: false, progress: 0, report: null, forJson: '' });
    setDialog(null);
  };

  /** Run an action that replaces the current table, asking first if there are unsaved changes. */
  const guard = (action: () => void) => {
    if (!dirty) action();
    else setDialog({ kind: 'confirm', message: te('confirmDiscard'), label: te('discard'), action });
  };

  const select = (r: ElRef | null) => {
    setSelected(r);
    if (r) setTab('selected');
  };

  const add = (kind: AddKind) => {
    const r = addElement(layout, kind);
    if (!r) return;
    edit(r.layout);
    select(r.ref);
  };

  const removeSelected = () => {
    if (!selected || !refExists(layout, selected)) return;
    const next = deleteElement(layout, selected);
    if (next !== layout) {
      edit(next);
      setSelected(null);
    }
  };

  const setTheme = (patch: Partial<Theme>, key: string) => edit({ ...layout, theme: { ...layout.theme, ...patch } }, `theme:${key}`);

  // ------------------------------------------------------------ actions
  const save = (): TableLayout | null => {
    if (blocked) return null;
    try {
      const clean = saveCustomTable(layout);
      dispatch({ type: 'replace', layout: clean });
      setBaseline(JSON.stringify(clean));
      setCustom(listCustomTables());
      if (simFresh) setSim((s) => ({ ...s, forJson: JSON.stringify(clean) }));
      setStatus(te('savedAt', { name: clean.name }));
      return clean;
    } catch (err) {
      setStatus(te('saveFailed', { error: err instanceof Error ? errorText(err.message) : String(err) }));
      return null;
    }
  };

  const play = () => {
    const saved = save();
    if (saved) onPlay(saved.id);
  };

  const close = () => guard(onClose);

  const runTest = () => {
    if (sim.running) {
      simAbort.current?.abort();
      setSim((s) => ({ ...s, running: false }));
      return;
    }
    const ctrl = new AbortController();
    simAbort.current = ctrl;
    const forJson = json;
    const snapshot = layout;
    setTab('checks');
    setSim((s) => ({ running: true, progress: 0, report: s.report, forJson: s.forJson }));
    simulateLayoutAsync(snapshot, settings, {
      signal: ctrl.signal,
      onProgress: (p) => setSim((s) => (s.running ? { ...s, progress: p } : s)),
    })
      .then((report) => {
        if (ctrl.signal.aborted) return;
        setSim({ running: false, progress: 1, report, forJson });
      })
      .catch(() => {
        /* cancelled */
      });
  };

  const deleteCurrent = () => {
    if (!stored) return;
    setDialog({
      kind: 'confirm',
      message: te('confirmDelete', { name: layout.name }),
      label: te('delete'),
      action: () => {
        deleteCustomTable(layout.id);
        setCustom(listCustomTables());
        load(blankLayout());
        setDialog({ kind: 'tables' });
      },
    });
  };

  const showIssue = (i: Issue) => {
    if (i.refs?.[0] && refExists(layout, i.refs[0])) setSelected(i.refs[0]);
    if (i.at) setFocus({ ...i.at });
  };

  const issueText = (i: Issue): string => {
    const p: Record<string, string | number> = { ...(i.params ?? {}) };
    if (i.refs?.[0]) p.a = refLabel(layout, i.refs[0]);
    if (i.refs?.[1]) p.b = refLabel(layout, i.refs[1]);
    if (typeof p.kind === 'string') p.kind = teMaybe(`kind.${p.kind}`) ?? p.kind;
    return teMaybe(`v.${i.code}`, p) ?? i.code;
  };

  // ------------------------------------------------------------ keyboard
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (dialog) return; // dialogs handle their own keys (Escape, Tab)
    e.stopPropagation(); // keep the game's key bindings out of the editor
    if (isTyping(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'z') {
      e.preventDefault();
      dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      return;
    }
    if (mod && k === 'y') {
      e.preventDefault();
      dispatch({ type: 'redo' });
      return;
    }
    if (mod) return;
    if (e.key === 'Escape' && selected) {
      e.preventDefault();
      setSelected(null);
      return;
    }
    if (!selected || !refExists(layout, selected)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      removeSelected();
      return;
    }
    const step = e.shiftKey ? 0.5 : 0.1;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const mv = d[e.key];
    if (mv) {
      e.preventDefault();
      edit(moveElement(layout, selected, mv[0], mv[1]), `nudge:${refKey(selected)}`);
    }
  };

  // ------------------------------------------------------------ render helpers
  const bankN = layout.targetBank.targets.length;
  const laneN = layout.topLanes.xs.length;
  const saveTitle = blocked ? te('saveBlocked', { count: errorCount }) : undefined;

  const buildPanel = (
    <aside className="te-panel te-build" aria-label={te('build')}>
      <section className="te-section" aria-labelledby="te-add">
        <h2 id="te-add" className="te-h2">
          {te('add')}
        </h2>
        <div className="te-palette">
          {ADD_ITEMS.map((it) => {
            const ok = canAdd(layout, it.kind);
            return (
              <button
                key={it.kind}
                type="button"
                className="te-pal-btn"
                disabled={!ok}
                title={ok ? te('addItem', { name: te(it.label) }) : te('capReached')}
                aria-label={te('addItem', { name: te(it.label) })}
                onClick={() => add(it.kind)}
              >
                <i className={`te-glyph ${it.glyph}`} aria-hidden="true" />
                <span>{te(it.label)}</span>
              </button>
            );
          })}
        </div>
        <p className="hint te-small">{te('addHint')}</p>
      </section>

      <section className="te-section" aria-labelledby="te-bank">
        <h2 id="te-bank" className="te-h2">
          {te('bank')}
        </h2>
        <div className="te-inline">
          <div className="seg small" role="group" aria-label={te('count')}>
            {Array.from({ length: CAPS.bankMax - CAPS.bankMin + 1 }, (_, i) => CAPS.bankMin + i).map((n) => (
              <button key={n} type="button" className={bankN === n ? 'active' : ''} aria-pressed={bankN === n} onClick={() => edit(setBank(layout, { count: n }))}>
                {n}
              </button>
            ))}
          </div>
          <button type="button" className="btn ghost te-sm-btn" onClick={() => select({ kind: 'bank', index: 0 })}>
            {te('selectBank')}
          </button>
        </div>
      </section>

      <section className="te-section" aria-labelledby="te-lanes">
        <h2 id="te-lanes" className="te-h2">
          {te('lanes')}
        </h2>
        <div className="te-inline">
          <div className="seg small" role="group" aria-label={te('count')}>
            {Array.from({ length: CAPS.lanesMax - CAPS.lanesMin + 1 }, (_, i) => CAPS.lanesMin + i).map((n) => (
              <button key={n} type="button" className={laneN === n ? 'active' : ''} aria-pressed={laneN === n} onClick={() => edit(setLanes(layout, { count: n }))}>
                {n}
              </button>
            ))}
          </div>
          <button type="button" className="btn ghost te-sm-btn" onClick={() => select({ kind: 'lanes', index: 0 })}>
            {te('selectLanes')}
          </button>
        </div>
      </section>

      <section className="te-section" aria-labelledby="te-ramps">
        <h2 id="te-ramps" className="te-h2">
          {te('ramps')}
        </h2>
        <div className="te-ramps">
          {RAMP_KEYS.map((r) => {
            const idx = hasRamp(layout, r.key);
            return (
              <div key={r.key} className="te-ramp">
                <Toggle label={te(r.label)} on={idx >= 0} onChange={(on) => edit(toggleRamp(layout, r.key, on))} disabled={idx < 0 && layout.ramps.length >= CAPS.ramps} />
                {idx >= 0 && (
                  <TextField
                    label={te('rampLabel')}
                    value={layout.ramps[idx].label ?? ''}
                    maxLength={LABEL_MAX}
                    onChange={(v) => {
                      const L = clone(layout);
                      L.ramps[idx].label = v.toUpperCase() || RAMP_PRESETS[r.key].label;
                      edit(L, `ramp:${r.key}:label`);
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="te-section" aria-labelledby="te-lower">
        <h2 id="te-lower" className="te-h2">
          {te('lower')}
        </h2>
        <SliderField label={te('flipperGap')} value={layout.lower.flipperGap} min={1.1} max={2.0} step={0.05} onChange={(v) => edit({ ...layout, lower: { ...layout.lower, flipperGap: v } }, 'lower:gap')} />
        <SliderField label={te('outlaneWidth')} value={layout.lower.outlaneWidth} min={1.3} max={2.4} step={0.05} onChange={(v) => edit({ ...layout, lower: { ...layout.lower, outlaneWidth: v } }, 'lower:out')} />
      </section>
    </aside>
  );

  const themePanel = (
    <div className="te-theme">
      <TextField label={te('tableName')} value={layout.name} maxLength={NAME_MAX} required onChange={(v) => edit({ ...layout, name: v }, 'name')} />
      <TextField label={te('tagline')} value={layout.tagline} maxLength={TAGLINE_MAX} onChange={(v) => edit({ ...layout, tagline: v }, 'tagline')} />
      <div className="te-colors">
        {COLOR_KEYS.map((c) => (
          <ColorField key={c} label={te(c)} value={layout.theme[c]} onChange={(v) => setTheme({ [c]: v }, c)} />
        ))}
      </div>
      <label className="te-text" htmlFor="te-pattern">
        <span>{te('pattern')}</span>
        <select id="te-pattern" value={layout.theme.pattern} onChange={(e) => setTheme({ pattern: e.target.value as Theme['pattern'] }, 'pattern')}>
          {PATTERNS.map((p) => (
            <option key={p} value={p}>
              {te(`pattern.${p}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  const sorted = [...allIssues].sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  const checksPanel = (
    <div className="te-checks">
      <div className="te-test">
        <button type="button" className="btn" onClick={runTest}>
          {sim.running ? te('cancel') : te('test')}
        </button>
        {sim.running && (
          <div className="te-progress">
            <progress max={1} value={sim.progress} aria-label={te('testProgress')} />
            <span>{te('testing', { pct: Math.round(sim.progress * 100) })}</span>
          </div>
        )}
      </div>
      <p className="hint te-small">{te('testHint')}</p>
      {!sim.running && (
        <p className="hint" role="status">
          {sim.report ? (
            <>
              {te('testResult', { balls: sim.report.ballsPlayed, time: sim.report.avgBallTime })}{' '}
              {simFresh ? (simIssues.length === 0 ? te('testClean') : '') : <em>{te('testStale')}</em>}
            </>
          ) : (
            te('testNone')
          )}
        </p>
      )}
      <p className="te-counts">
        <span className={errorCount ? 'err' : ''}>{te('errors', { count: errorCount })}</span>
        <span className={warningCount ? 'warn' : ''}>{te('warnings', { count: warningCount })}</span>
      </p>
      {sorted.length === 0 ? (
        <p className="te-ok">{te('checksOk')}</p>
      ) : (
        <ul className="te-issues">
          {sorted.map((i, n) => (
            <li key={n} className={i.level}>
              <button type="button" onClick={() => showIssue(i)} aria-label={`${issueText(i)} ${i.at ? te('showOnTable') : ''}`}>
                <b aria-hidden="true">{i.level === 'error' ? '✕' : '!'}</b>
                <span>{issueText(i)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const TABS: { id: Tab; label: string; badge?: number; cls?: string }[] = [
    { id: 'selected', label: te('selected') },
    { id: 'theme', label: te('theme') },
    { id: 'checks', label: te('checks'), badge: errorCount || warningCount || undefined, cls: errorCount ? 'err' : 'warn' },
  ];

  return (
    <div className="te-root" ref={rootRef} onKeyDown={onKeyDown} role="region" aria-label={te('title')}>
      <header className="te-top">
        <div className="te-title">
          <h1>{te('title')}</h1>
          <span className="te-name">
            {layout.name.trim() || te('untitled')}
            {dirty ? <em className="te-dirty"> • {te('unsaved')}</em> : stored ? <em className="te-clean"> • {te('saved')}</em> : null}
          </span>
        </div>
        <nav className="te-toolbar" aria-label={te('title')}>
          <button type="button" className="btn" onClick={() => setDialog({ kind: 'tables' })} title={te('tablesHint')}>
            {te('tables')}
          </button>
          <span className="te-group">
            <button type="button" className="btn ghost" onClick={() => dispatch({ type: 'undo' })} disabled={!hist.past.length} title={`${te('undo')} (Ctrl+Z)`}>
              ↶ {te('undo')}
            </button>
            <button type="button" className="btn ghost" onClick={() => dispatch({ type: 'redo' })} disabled={!hist.future.length} title={`${te('redo')} (Ctrl+Shift+Z)`}>
              ↷ {te('redo')}
            </button>
          </span>
          <button type="button" className="btn" onClick={runTest} aria-pressed={sim.running}>
            {sim.running ? te('testing', { pct: Math.round(sim.progress * 100) }) : te('test')}
          </button>
          <span className="te-group">
            <button type="button" className="btn" onClick={() => save()} disabled={blocked} title={saveTitle} aria-describedby={blocked ? 'te-save-reason' : undefined}>
              {te('save')}
            </button>
            <button type="button" className="btn primary" onClick={play} disabled={blocked} title={saveTitle} aria-describedby={blocked ? 'te-save-reason' : undefined}>
              ▶ {te('play')}
            </button>
          </span>
          <span className="te-group">
            <button type="button" className="btn ghost" onClick={() => setDialog({ kind: 'export' })}>
              {te('export')}
            </button>
            <button type="button" className="btn ghost" onClick={() => setDialog({ kind: 'import' })}>
              {te('import')}
            </button>
            {stored && (
              <button type="button" className="btn ghost te-danger" onClick={deleteCurrent}>
                {te('delete')}
              </button>
            )}
          </span>
          <button type="button" className="btn ghost" onClick={close}>
            ✕ {te('close')}
          </button>
        </nav>
        <div className="te-statusbar" aria-live="polite">
          {blocked && (
            <button type="button" id="te-save-reason" className="te-reason" onClick={() => setTab('checks')}>
              {te('saveBlocked', { count: errorCount })}
            </button>
          )}
          {status && <span className="te-status">{status}</span>}
        </div>
      </header>

      <div className="te-main">
        {buildPanel}
        <main className="te-center">
          <EditorPreview
            layout={layout}
            settings={settings}
            selected={selected}
            markers={markers}
            focus={focus}
            onSelect={select}
            onDragStart={(ref) => {
              dragBase.current = { base: layout, ref };
            }}
            onDrag={(dx, dy) => {
              const d = dragBase.current;
              if (d) dispatch({ type: 'replace', layout: moveElement(d.base, d.ref, dx, dy) });
            }}
            onDragEnd={() => {
              const d = dragBase.current;
              dragBase.current = null;
              if (d) dispatch({ type: 'commit', base: d.base });
            }}
            onPreviewError={setPreviewError}
          />
          {previewError && (
            <p className="note te-error" role="alert">
              {te('v.previewFailed', { error: previewError })}
            </p>
          )}
        </main>
        <aside className="te-panel te-side" aria-label={te('panels')}>
          <div className="tabs" role="tablist" aria-label={te('panels')}>
            {TABS.map((tb) => (
              <button
                key={tb.id}
                type="button"
                role="tab"
                id={`te-tab-${tb.id}`}
                aria-selected={tab === tb.id}
                aria-controls={`te-tabpanel-${tb.id}`}
                className={tab === tb.id ? 'active' : ''}
                onClick={() => setTab(tb.id)}
              >
                {tb.label}
                {tb.badge ? <span className={`te-badge ${tb.cls}`}>{tb.badge}</span> : null}
              </button>
            ))}
          </div>
          <div className="te-tabpanel" role="tabpanel" id={`te-tabpanel-${tab}`} aria-labelledby={`te-tab-${tab}`}>
            {tab === 'selected' && <PropertyPanel layout={layout} selected={selected} onSelect={select} onChange={edit} onDelete={removeSelected} />}
            {tab === 'theme' && themePanel}
            {tab === 'checks' && checksPanel}
          </div>
        </aside>
      </div>

      {dialog?.kind === 'tables' && (
        <TablesDialog
          custom={custom}
          currentId={layout.id}
          onClose={() => setDialog(null)}
          onBlank={() => guard(() => load(blankLayout()))}
          onCopy={(t) => guard(() => load(copyOf(t)))}
          onOpen={(t) => guard(() => load(t))}
          onDelete={(t) =>
            setDialog({
              kind: 'confirm',
              message: te('confirmDelete', { name: t.name }),
              label: te('delete'),
              action: () => {
                deleteCustomTable(t.id);
                setCustom(listCustomTables());
                if (t.id === layout.id) setBaseline('');
                setDialog({ kind: 'tables' });
              },
            })
          }
        />
      )}
      {dialog?.kind === 'export' && <ExportDialog layout={layout} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'import' && (
        <ImportDialog
          onClose={() => setDialog(null)}
          onImport={(l) =>
            guard(() => {
              load(l);
              setBaseline('');
            })
          }
        />
      )}
      {dialog?.kind === 'confirm' && (
        <ConfirmDialog
          message={dialog.message}
          confirmLabel={dialog.label}
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            dialog.action();
          }}
        />
      )}
    </div>
  );
}
