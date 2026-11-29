import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PinballEngine } from '../game/engine';
import { TABLE_H, TABLE_W } from '../game/geometry';
import { Renderer } from '../game/renderer';
import type { Pt, Settings, TableLayout } from '../game/types';
import { te } from './i18n';
import { type Capsule, type ElRef, canMove, footprint, hitTest, lowerTop, refExists, sameRef, sweptFootprint } from './model';

export interface Marker extends Pt {
  level: 'error' | 'warning';
  /** Simulation result (drawn as a pulsing ring). */
  sim?: boolean;
}

function Caps({ caps, className, pad = 0 }: { caps: Capsule[]; className: string; pad?: number }) {
  return (
    <g className={className}>
      {caps.map((c, i) =>
        Math.hypot(c.a.x - c.b.x, c.a.y - c.b.y) < 1e-6 ? (
          <circle key={i} cx={c.a.x} cy={c.a.y} r={c.r + pad} />
        ) : (
          <line key={i} x1={c.a.x} y1={c.a.y} x2={c.b.x} y2={c.b.y} strokeWidth={2 * (c.r + pad)} />
        ),
      )}
    </g>
  );
}

/**
 * The live 2D preview: the real renderer draws the static table, an SVG overlay
 * (in table units) shows the selection and problems and takes pointer input.
 */
export function EditorPreview({
  layout,
  settings,
  selected,
  markers,
  focus,
  onSelect,
  onDragStart,
  onDrag,
  onDragEnd,
  onPreviewError,
}: {
  layout: TableLayout;
  settings: Settings;
  selected: ElRef | null;
  markers: Marker[];
  focus: Pt | null;
  onSelect: (ref: ElRef | null) => void;
  onDragStart: (ref: ElRef) => void;
  onDrag: (dx: number, dy: number) => void;
  onDragEnd: () => void;
  onPreviewError: (msg: string | null) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<ElRef | null>(null);
  const drag = useRef<{ start: Pt; id: number; moved: boolean } | null>(null);

  // fit the table into the stage, keeping its proportions
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (!cw || !ch) return;
      const h = Math.floor(Math.min(ch, (cw * TABLE_H) / TABLE_W));
      const w = Math.floor((h * TABLE_W) / TABLE_H);
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // redraw the static table whenever the layout changes (at most once per frame)
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !size.w) return;
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        const engine = new PinballEngine(layout, settings, { sound() {} }, 7);
        const r = new Renderer(c, engine);
        r.resize(size.w, size.h, Math.min(2, window.devicePixelRatio || 1));
        r.draw();
        onPreviewError(null);
        void document.fonts?.ready.then(() => {
          if (cancelled) return;
          r.rebuild();
          r.draw();
        });
      } catch (err) {
        onPreviewError(err instanceof Error ? err.message : String(err));
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [layout, size.w, size.h, settings.difficulty, settings.highContrast, settings.reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  const toTable = (e: React.PointerEvent): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * TABLE_W, y: ((e.clientY - r.top) / r.height) * TABLE_H };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const p = toTable(e);
    const ref = hitTest(layout, p, e.pointerType === 'touch' ? 0.7 : 0.35);
    onSelect(ref);
    stageRef.current?.querySelector<HTMLElement>('.te-board')?.focus({ preventScroll: true });
    if (ref && canMove(layout, ref)) {
      e.preventDefault();
      svgRef.current?.setPointerCapture(e.pointerId);
      drag.current = { start: p, id: e.pointerId, moved: false };
      onDragStart(ref);
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = toTable(e);
    const d = drag.current;
    if (d && d.id === e.pointerId) {
      const snap = (v: number) => Math.round(v / 0.05) * 0.05;
      const dx = snap(p.x - d.start.x);
      const dy = snap(p.y - d.start.y);
      if (!d.moved && Math.hypot(dx, dy) < 0.1) return;
      d.moved = true;
      onDrag(dx, dy);
      return;
    }
    if (e.pointerType === 'mouse') {
      const h = hitTest(layout, p);
      setHover((old) => (sameRef(old, h) || (!old && !h) ? old : h));
    }
  };

  const endDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    svgRef.current?.releasePointerCapture?.(e.pointerId);
    onDragEnd();
  };

  const sel = refExists(layout, selected) ? selected : null;
  const hov = refExists(layout, hover) && !sameRef(hover, sel) ? hover : null;
  const top = lowerTop(layout);

  return (
    <div className="te-stage" ref={stageRef}>
      <div
        className="te-board"
        style={{ width: size.w, height: size.h }}
        tabIndex={0}
        role="application"
        aria-label={te('previewLabel')}
        aria-roledescription={te('title')}
      >
        <canvas ref={canvasRef} className="te-canvas" aria-hidden="true" />
        <svg
          ref={svgRef}
          className={`te-overlay ${hov ? 'hovering' : ''}`}
          viewBox={`0 0 ${TABLE_W} ${TABLE_H}`}
          preserveAspectRatio="none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={() => setHover(null)}
          aria-hidden="true"
        >
          <rect className="te-lower-zone" x={0} y={top} width={TABLE_W} height={TABLE_H - top} />
          <line className="te-lower-line" x1={0.25} y1={top} x2={18.95} y2={top} />
          {hov && <Caps caps={footprint(layout, hov)} className="te-hover" pad={0.12} />}
          {sel && (
            <>
              <Caps caps={sweptFootprint(layout, sel)} className="te-sel-swept" pad={0.05} />
              <Caps caps={footprint(layout, sel)} className="te-sel" pad={0.15} />
            </>
          )}
          {markers.map((m, i) => (
            <g key={i} className={`te-marker ${m.level} ${m.sim ? 'sim' : ''}`} transform={`translate(${m.x} ${m.y})`}>
              <circle r={m.sim ? 1.0 : 0.55} />
              {m.sim && <circle className="pulse" r={1.0} />}
            </g>
          ))}
          {focus && <circle className="te-focus" cx={focus.x} cy={focus.y} r={1.3} />}
        </svg>
      </div>
    </div>
  );
}
