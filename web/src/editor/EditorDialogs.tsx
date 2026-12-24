import { useEffect, useId, useRef, useState } from 'react';
import { exportTable, exportTableJson, importTable } from '../game/customTables';
import { TABLES } from '../game/tables';
import type { TableLayout } from '../game/types';
import { Modal } from '../ui/Modal';
import { errorText } from '../i18n/messages';
import { te } from './i18n';

export function ConfirmDialog({ message, confirmLabel, onConfirm, onCancel }: { message: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Modal title={te('confirm')} onClose={onCancel}>
      <p className="te-confirm-msg">{message}</p>
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>
          {te('keepEditing')}
        </button>
        <button type="button" className="btn primary" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/** Start screen / table browser: blank template, copies of built-ins, saved custom tables. */
export function TablesDialog({
  custom,
  currentId,
  onBlank,
  onCopy,
  onOpen,
  onDelete,
  onClose,
}: {
  custom: TableLayout[];
  currentId: string;
  onBlank: () => void;
  onCopy: (t: TableLayout) => void;
  onOpen: (t: TableLayout) => void;
  onDelete: (t: TableLayout) => void;
  onClose: () => void;
}) {
  return (
    <Modal title={te('tablesTitle')} onClose={onClose} wide>
      <section className="te-dlg-section">
        <button type="button" className="btn primary te-blank" onClick={onBlank}>
          {te('newBlank')}
          <small>{te('newBlankHint')}</small>
        </button>
      </section>
      <section className="te-dlg-section" aria-labelledby="te-my-tables">
        <h3 id="te-my-tables" className="te-h3">
          {te('myTables')}
        </h3>
        {custom.length === 0 ? (
          <p className="hint">{te('noMyTables')}</p>
        ) : (
          <ul className="te-table-list">
            {custom.map((t) => (
              <li key={t.id} className={t.id === currentId ? 'current' : ''}>
                <span className="te-swatch" style={{ background: `linear-gradient(${t.theme.fieldTop}, ${t.theme.fieldBottom})`, borderColor: t.theme.neon }} aria-hidden="true" />
                <span className="te-tname">{t.name}</span>
                <span className="te-tactions">
                  <button type="button" className="btn" onClick={() => onOpen(t)} aria-label={`${te('open')}: ${t.name}`}>
                    {te('open')}
                  </button>
                  <button type="button" className="btn ghost" onClick={() => onCopy(t)} aria-label={`${te('copy')}: ${t.name}`}>
                    {te('copy')}
                  </button>
                  <button type="button" className="btn ghost te-danger" onClick={() => onDelete(t)} aria-label={`${te('delete')}: ${t.name}`}>
                    {te('delete')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="te-dlg-section" aria-labelledby="te-builtins">
        <h3 id="te-builtins" className="te-h3">
          {te('copyBuiltin')}
        </h3>
        <div className="te-builtin-grid">
          {TABLES.map((t) => (
            <button key={t.id} type="button" className="te-builtin" onClick={() => onCopy(t)} style={{ borderColor: t.theme.neon }}>
              <span className="te-swatch" style={{ background: `linear-gradient(${t.theme.fieldTop}, ${t.theme.fieldBottom})`, borderColor: t.theme.neon }} aria-hidden="true" />
              <span>
                {t.name}
                {t.tier === 'premium' && <small> ★ {te('premium')}</small>}
              </span>
            </button>
          ))}
        </div>
      </section>
    </Modal>
  );
}

function slug(name: string): string {
  return (
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'table'
  );
}

export function downloadJson(layout: TableLayout): void {
  const blob = new Blob([exportTableJson(layout)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug(layout.name)}.wizard-pinball.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string, fallback: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    if (fallback) {
      fallback.focus();
      fallback.select();
      return document.execCommand('copy');
    }
  } catch {
    /* ignore */
  }
  return false;
}

/** Export: copies the share code to the clipboard and offers a .json download. */
export function ExportDialog({ layout, onClose }: { layout: TableLayout; onClose: () => void }) {
  const id = useId();
  const [code] = useState(() => exportTable(layout));
  const [status, setStatus] = useState<'copied' | 'failed' | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    void copyText(code, null).then((ok) => setStatus(ok ? 'copied' : 'failed'));
  }, [code]);
  return (
    <Modal title={te('exportTitle')} onClose={onClose}>
      <p className="hint">{te('exportHint')}</p>
      <label htmlFor={id} className="te-field-label">
        {te('shareCode')}
      </label>
      <textarea id={id} ref={area} className="te-code" readOnly value={code} rows={5} onFocus={(e) => e.currentTarget.select()} />
      {status && (
        <p className={status === 'copied' ? 'hint' : 'note'} role="status">
          {te(status === 'copied' ? 'copied' : 'copyFailed')}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={() => void copyText(code, area.current).then((ok) => setStatus(ok ? 'copied' : 'failed'))}>
          {te('copyCode')}
        </button>
        <button type="button" className="btn primary" onClick={() => downloadJson(layout)}>
          {te('download')}
        </button>
      </div>
    </Modal>
  );
}

export function ImportDialog({ onImport, onClose }: { onImport: (l: TableLayout) => void; onClose: () => void }) {
  const id = useId();
  const fileId = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const run = (s: string) => {
    try {
      onImport(importTable(s));
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : String(err));
    }
  };
  return (
    <Modal title={te('importTitle')} onClose={onClose}>
      <p className="hint">{te('importHint')}</p>
      <label htmlFor={id} className="te-field-label">
        {te('importText')}
      </label>
      <textarea
        id={id}
        className="te-code"
        rows={6}
        value={text}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
      />
      <label htmlFor={fileId} className="te-file">
        <span>{te('importFile')}</span>
        <input
          id={fileId}
          type="file"
          accept=".json,application/json,text/plain"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (f.size > 400_000) {
              setError('file too large');
              return;
            }
            void f.text().then((s) => {
              setText(s);
              run(s);
            });
          }}
        />
      </label>
      {error && (
        <p className="note te-error" role="alert">
          {te('importFailed', { error })}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={onClose}>
          {te('cancel')}
        </button>
        <button type="button" className="btn primary" disabled={!text.trim()} onClick={() => run(text)}>
          {te('import')}
        </button>
      </div>
    </Modal>
  );
}
