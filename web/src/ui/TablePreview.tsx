import { useEffect, useRef } from 'react';
import { PinballEngine } from '../game/engine';
import { Renderer } from '../game/renderer';
import { TABLE_H, TABLE_W } from '../game/geometry';
import type { Settings, TableLayout } from '../game/types';

/** Static miniature render of a table layout. */
export function TablePreview({ layout, settings, height }: { layout: TableLayout; settings: Settings; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const engine = new PinballEngine(layout, settings, { sound() {} }, 7);
    const r = new Renderer(c, engine);
    const w = (height * TABLE_W) / TABLE_H;
    r.resize(w, height, Math.min(2, window.devicePixelRatio || 1));
    r.draw();
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (cancelled) return;
      r.rebuild();
      r.draw();
    });
    return () => {
      cancelled = true;
    };
  }, [layout, settings.difficulty, height]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} className="preview-canvas" aria-label={`${layout.name} layout preview`} />;
}
