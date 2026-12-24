import { BALL_R, CX, OUTER_RIGHT, PF_RIGHT, SHOOTER, TABLE_H, TABLE_W, archY, mirror, v } from './geometry';
import { t as tr } from '../i18n';
import { tableLabel, toyName } from '../i18n/messages';
import type { PinballEngine } from './engine';
import { laneGuides, standupCorners, targetCorners } from './tables';
import type { BashToyDef, CaptiveToyDef, Pt, TableLayout, VortexToyDef } from './types';

const FONT = "'Orbitron', 'Rajdhani', system-ui, sans-serif";
const NUM_FONT = "'Audiowide', 'Orbitron', system-ui, sans-serif";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  color: string;
}

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Light positions derived from the layout (shared by renderer and previews). */
export function lightPositions(layout: TableLayout) {
  const bank = layout.targetBank;
  const tAngle = bank.angle;
  const towards = v(Math.sin(tAngle), Math.cos(tAngle)); // face normal (down for angle 0)
  return {
    lanes: layout.topLanes.xs.map((x) => v(x, layout.topLanes.y + layout.topLanes.length + 1.1)),
    targets: bank.targets.map((t) => v(t.x + towards.x * 1.15, t.y + towards.y * 1.15)),
    multipliers: [2, 3, 4, 5].map((m, i) => ({ m, p: v(CX - 2.4 + i * 1.6, 27.4) })),
    progress: [0, 1, 2, 3, 4, 5].map((i) => v(CX - 2.5 + i * 1.0, 25.4)),
    shootAgain: v(CX, 33.0),
  };
}

export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private engine: PinballEngine;
  private scale = 10;
  private dpr = 1;
  private floorLayer: HTMLCanvasElement | null = null;
  private rampLayer: HTMLCanvasElement | null = null;
  private apronLayer: HTMLCanvasElement | null = null;
  private particles: Particle[] = [];
  private seenFlashes: Record<string, number> = {};
  private lights;

  /** Decal mode draws only what lies flat on the playfield (used as the 3D playfield texture). */
  readonly decal: boolean;

  constructor(canvas: HTMLCanvasElement, engine: PinballEngine, opts: { decal?: boolean } = {}) {
    this.decal = !!opts.decal;
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.engine = engine;
    this.lights = lightPositions(engine.layout);
  }

  /** Size an off-screen canvas to an exact number of pixels per table unit. */
  setPixelsPerUnit(ppu: number): void {
    this.dpr = 1;
    this.scale = ppu;
    this.canvas.width = Math.round(TABLE_W * ppu);
    this.canvas.height = Math.round(TABLE_H * ppu);
    this.buildLayers();
  }

  /** Size the canvas (CSS pixels) – keeps table proportions. */
  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.dpr = Math.min(2.5, Math.max(1, dpr));
    this.scale = Math.min(cssWidth / TABLE_W, cssHeight / TABLE_H);
    const w = Math.round(TABLE_W * this.scale);
    const h = Math.round(TABLE_H * this.scale);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.buildLayers();
  }

  rebuild(): void {
    this.buildLayers();
  }

  private makeLayer(): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const ctx = c.getContext('2d')!;
    const k = this.scale * this.dpr;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    return [c, ctx];
  }

  // ---------------------------------------------------------------- static layers
  private buildLayers(): void {
    const [floor, f] = this.makeLayer();
    drawFloor(f, this.engine);
    this.floorLayer = floor;
    const [ramp, r] = this.makeLayer();
    drawRamps(r, this.engine);
    this.rampLayer = ramp;
    const [apron, a] = this.makeLayer();
    drawApron(a, this.engine);
    this.apronLayer = apron;
  }

  // ---------------------------------------------------------------- frame
  draw(): void {
    const e = this.engine;
    const ctx = this.ctx;
    const t = e.time;
    const k = this.scale * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // shake
    const st = t - e.shake.t;
    const sk = st < 0.18 && !e.settings.reduceMotion ? Math.sin(st * 90) * (1 - st / 0.18) : 0;
    ctx.setTransform(k, 0, 0, k, e.shake.x * sk * k * 4, e.shake.y * sk * k * 4);
    if (this.floorLayer) ctx.drawImage(this.floorLayer, 0, 0, TABLE_W, TABLE_H);

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    this.spawnParticles();
    if (this.decal) {
      this.drawLights(ctx, t);
      this.drawSlings(ctx, t);
      this.drawStandups(ctx, t);
      this.drawToys(ctx, t);
      this.drawSaucers(ctx, t);
      this.drawLock(ctx, t);
      this.drawBumperHalos(ctx, t);
      this.drawApronLights(ctx, t);
      this.drawParticles(ctx, t);
      this.drawPopups(ctx, t);
      return;
    }
    this.drawLights(ctx, t);
    this.drawSlings(ctx, t);
    this.drawTargets(ctx, t);
    this.drawStandups(ctx, t);
    this.drawToys(ctx, t);
    this.drawBumpers(ctx, t);
    this.drawSaucers(ctx, t);
    this.drawLock(ctx, t);
    this.drawFlippers(ctx);
    this.drawPlunger(ctx);
    this.drawBalls(ctx, 'floor');
    this.drawSpinners(ctx, t);
    if (this.rampLayer) ctx.drawImage(this.rampLayer, 0, 0, TABLE_W, TABLE_H);
    this.drawRampLights(ctx, t);
    this.drawBalls(ctx, 'ramp');
    if (this.apronLayer) ctx.drawImage(this.apronLayer, 0, 0, TABLE_W, TABLE_H);
    this.drawApronLights(ctx, t);
    this.drawParticles(ctx, t);
    this.drawPopups(ctx, t);
  }

  private glow(ctx: CanvasRenderingContext2D, p: Pt, r: number, color: string, a: number): void {
    if (a <= 0.01) return;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, hexA(color, Math.min(1, a)));
    g.addColorStop(1, hexA(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  private flash(key: string, t: number, decay = 6): number {
    const f = this.engine.flashes[key];
    if (f === undefined) return 0;
    return Math.max(0, Math.exp(-(t - f) * decay));
  }

  private attract(t: number, i: number, n: number): number {
    const ph = this.engine.phase;
    if (ph !== 'attract' && ph !== 'gameOver') return 0;
    return 0.5 + 0.5 * Math.sin(t * 4 - (i / Math.max(1, n)) * Math.PI * 2);
  }

  private insert(ctx: CanvasRenderingContext2D, p: Pt, r: number, color: string, on: number, shape: 'circle' | 'arrow' | 'tri' = 'circle', angle = 0): void {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    ctx.beginPath();
    if (shape === 'circle') ctx.arc(0, 0, r, 0, Math.PI * 2);
    else if (shape === 'tri') {
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.9, r * 0.7);
      ctx.lineTo(-r * 0.9, r * 0.7);
      ctx.closePath();
    } else {
      ctx.moveTo(0, -r * 1.2);
      ctx.lineTo(r, 0);
      ctx.lineTo(r * 0.45, 0);
      ctx.lineTo(r * 0.45, r);
      ctx.lineTo(-r * 0.45, r);
      ctx.lineTo(-r * 0.45, 0);
      ctx.lineTo(-r, 0);
      ctx.closePath();
    }
    ctx.fillStyle = on > 0.05 ? hexA(color, 0.25 + 0.75 * on) : hexA(color, 0.14);
    ctx.fill();
    ctx.lineWidth = 0.06;
    ctx.strokeStyle = hexA(color, 0.5 + on * 0.5);
    ctx.stroke();
    ctx.restore();
    if (on > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      this.glow(ctx, p, r * 3, color, on * 0.55);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  private drawLights(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    const th = e.layout.theme;
    const L = this.lights;
    // reduce motion: blinking lamps stay steadily lit instead of strobing
    const blink = (hz: number) => (e.settings.reduceMotion ? 1 : Math.sin(t * Math.PI * 2 * hz) > 0 ? 1 : 0.15);
    // Top lanes
    L.lanes.forEach((p, i) => {
      const on = Math.max(e.lanes[i] ? 1 : 0, this.flash(`lane-${i}`, t, 3), this.flash('lanes', t, 1.5) * blink(6), this.attract(t, i, L.lanes.length));
      this.insert(ctx, p, 0.42, th.accent, on);
      const f = this.flash(`lane-${i}`, t, 4);
      if (f > 0.05) {
        const x = e.layout.topLanes.xs[i];
        ctx.globalCompositeOperation = 'lighter';
        this.glow(ctx, v(x, e.layout.topLanes.y + e.layout.topLanes.length / 2), 1.6, th.accent, f * 0.7);
        ctx.globalCompositeOperation = 'source-over';
      }
    });
    // Target bank inserts
    L.targets.forEach((p, i) => {
      const on = Math.max(e.targetsDown[i] ? 1 : 0, this.flash('bank', t, 1) * blink(8), this.attract(t, i + 3, 6));
      this.insert(ctx, p, 0.34, th.glow, on, 'tri', e.layout.targetBank.angle);
    });
    // Bonus multipliers
    L.multipliers.forEach(({ m, p }, i) => {
      const on = Math.max(e.bonusMultiplier >= m ? 1 : 0, this.attract(t, i, 4));
      this.insert(ctx, p, 0.55, th.accent, on);
      ctx.fillStyle = on > 0.3 ? '#1a0f00' : hexA(th.accent, 0.7);
      ctx.font = `700 0.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${m}X`, p.x, p.y + 0.03);
    });
    // Multiball progress
    const trig = e.settings.multiball ? e.settings.multiballTrigger : 0;
    L.progress.slice(0, trig).forEach((p, i) => {
      const off = (L.progress.length - trig) * 0.5;
      const pp = v(p.x + off, p.y);
      const on = e.multiballActive ? blink(4) : Math.max(i < e.multiballProgress ? 1 : 0, this.attract(t, i, trig));
      this.insert(ctx, pp, 0.3, th.neon, on);
    });
    // Inlane / outlane / kickback lights
    for (const z of e.lower.zones) {
      const col = z.kind === 'outlane' ? '#ff5d5d' : z.kind === 'inlane' ? th.accent : '#7dff9a';
      let on = this.flash(z.id, t, 3);
      if (z.kind === 'kickback') on = Math.max(on, e.kickbackLit ? 0.65 + 0.35 * blink(1.5) : 0);
      on = Math.max(on, this.attract(t, z.at.y, 40));
      this.insert(ctx, v(z.at.x, z.at.y + (z.kind === 'kickback' ? 0 : 1.2)), 0.32, col, on, z.kind === 'kickback' ? 'circle' : 'arrow', z.kind === 'kickback' ? 0 : Math.PI);
    }
    // Shoot again
    const sa = e.ballSaveActive ? (e.ballSaveUntil - t < 2 ? blink(5) : 1) : this.attract(t, 0, 1) * 0.6;
    this.insert(ctx, L.shootAgain, 0.48, '#ff5d5d', sa);
    ctx.fillStyle = sa > 0.3 ? '#2a0000' : 'rgba(255,120,120,0.6)';
    ctx.font = `700 0.22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(tr('field.shoot'), L.shootAgain.x, L.shootAgain.y - 0.08);
    ctx.fillText(tr('field.again'), L.shootAgain.x, L.shootAgain.y + 0.18);
  }

  private drawSlings(ctx: CanvasRenderingContext2D, t: number): void {
    const th = this.engine.layout.theme;
    this.engine.lower.slings.forEach((s, i) => {
      const f = this.flash(`sling-${i}`, t, 10);
      const mid = v((s.kickA.x + s.kickB.x) / 2, (s.kickA.y + s.kickB.y) / 2);
      // rubber band pushed out on kick
      const bulge = f * 0.35;
      ctx.beginPath();
      ctx.moveTo(s.kickA.x, s.kickA.y);
      ctx.quadraticCurveTo(mid.x + s.normal.x * (0.1 + bulge), mid.y + s.normal.y * (0.1 + bulge), s.kickB.x, s.kickB.y);
      ctx.lineWidth = 0.22;
      ctx.strokeStyle = f > 0.05 ? '#ffffff' : th.rubber;
      ctx.stroke();
      if (f > 0.02) {
        ctx.globalCompositeOperation = 'lighter';
        this.glow(ctx, mid, 2.6, th.rubber, f * 0.8);
        ctx.globalCompositeOperation = 'source-over';
      }
    });
  }

  private drawTargets(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    const th = e.layout.theme;
    e.layout.targetBank.targets.forEach((c, i) => {
      const down = e.targetsDown[i];
      const pts = targetCorners(c, e.layout.targetBank.angle);
      ctx.beginPath();
      pts.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      if (down) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fill();
        ctx.lineWidth = 0.05;
        ctx.strokeStyle = hexA(th.glow, 0.35);
        ctx.stroke();
      } else {
        const g = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[3].x, pts[3].y);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(1, th.glow);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.lineWidth = 0.06;
        ctx.strokeStyle = '#000';
        ctx.stroke();
      }
      const f = this.flash(`target-${i}`, t, 5);
      if (f > 0.03) {
        ctx.globalCompositeOperation = 'lighter';
        this.glow(ctx, c, 2, th.glow, f);
        ctx.globalCompositeOperation = 'source-over';
      }
    });
  }

  private drawBumpers(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    const th = e.layout.theme;
    e.layout.bumpers.forEach((b, i) => {
      const f = this.flash(`bumper-${i}`, t, 8);
      const idle = e.phase === 'playing' ? 0.25 + 0.1 * Math.sin(t * 3 + i) : 0.2 + this.attract(t, i, e.layout.bumpers.length) * 0.6;
      const lit = Math.max(idle, f);
      ctx.globalCompositeOperation = 'lighter';
      this.glow(ctx, b, b.r * 2.6, th.glow, lit * 0.7);
      ctx.globalCompositeOperation = 'source-over';
      // skirt
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r + 0.12 + f * 0.12, 0, Math.PI * 2);
      ctx.fillStyle = '#111';
      ctx.fill();
      ctx.lineWidth = 0.12;
      ctx.strokeStyle = hexA(th.glow, 0.6 + lit * 0.4);
      ctx.stroke();
      // cap
      const g = ctx.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.35, b.r * 0.1, b.x, b.y, b.r);
      g.addColorStop(0, f > 0.2 ? '#ffffff' : hexA('#ffffff', 0.85));
      g.addColorStop(0.45, hexA(th.glow, 0.6 + lit * 0.4));
      g.addColorStop(1, hexA(th.glow, 0.35 + lit * 0.3));
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * (0.82 - f * 0.06), 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      // star on cap
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(t * 0.6 + i);
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const rr = k % 2 ? b.r * 0.18 : b.r * 0.42;
        const a = (k / 10) * Math.PI * 2;
        ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fillStyle = hexA('#ffffff', 0.55 + f * 0.45);
      ctx.fill();
      ctx.restore();
      if (f > 0.05) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r + 0.3 + (1 - f) * 1.6, 0, Math.PI * 2);
        ctx.lineWidth = 0.1 * f;
        ctx.strokeStyle = hexA('#ffffff', f);
        ctx.stroke();
      }
    });
  }

  private drawStandups(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    const th = e.layout.theme;
    e.standups.forEach((g, gi) => {
      const groupFlash = this.flash(`standupGroup-${gi}`, t, 1.5);
      const normal = v(Math.sin(g.angle), Math.cos(g.angle));
      g.targets.forEach((c, i) => {
        const lit = e.standupLit[gi]?.[i] ?? false;
        const f = this.flash(`standup-${gi}-${i}`, t, 7);
        const blink = groupFlash > 0.05 && Math.sin(t * 40) > 0 ? 1 : 0;
        const on = Math.max(lit ? 1 : 0, blink, this.attract(t, gi * 3 + i, 9));
        // insert light in front of the target
        this.insert(ctx, v(c.x + normal.x * 0.75, c.y + normal.y * 0.75), 0.22, th.accent, on);
        if (this.decal) return;
        const pts = standupCorners(c, g.angle);
        const wobble = f * 0.08;
        ctx.save();
        ctx.translate(-normal.x * wobble, -normal.y * wobble);
        ctx.beginPath();
        pts.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        const gr = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[2].x, pts[2].y);
        gr.addColorStop(0, '#ffffff');
        gr.addColorStop(1, lit ? th.accent : hexA(th.accent, 0.55));
        ctx.fillStyle = f > 0.3 ? '#ffffff' : gr;
        ctx.fill();
        ctx.lineWidth = 0.05;
        ctx.strokeStyle = '#000';
        ctx.stroke();
        ctx.restore();
        if (f > 0.03) {
          ctx.globalCompositeOperation = 'lighter';
          this.glow(ctx, c, 1.4, th.accent, f);
          ctx.globalCompositeOperation = 'source-over';
        }
      });
    });
  }

  private drawSpinners(ctx: CanvasRenderingContext2D, t: number): void {
    const th = this.engine.layout.theme;
    this.engine.spinners.forEach((sp, i) => {
      const d = sp.def;
      const dir = v(Math.cos(d.angle), Math.sin(d.angle));
      const n = v(-dir.y, dir.x);
      const depth = 0.07 + 0.55 * Math.abs(Math.sin(sp.angle));
      const hw = d.width / 2 - 0.12;
      const f = this.flash(`spinner-${i}`, t, 5);
      // wire across the lane
      ctx.beginPath();
      ctx.moveTo(d.x - dir.x * (d.width / 2), d.y - dir.y * (d.width / 2));
      ctx.lineTo(d.x + dir.x * (d.width / 2), d.y + dir.y * (d.width / 2));
      ctx.lineWidth = 0.08;
      ctx.strokeStyle = '#c9ced9';
      ctx.stroke();
      // plate, seen from above it narrows and widens as it turns
      const side = Math.cos(sp.angle) >= 0 ? 1 : -1;
      const off = side * depth * 0.5;
      ctx.beginPath();
      const a = v(d.x - dir.x * hw, d.y - dir.y * hw);
      const b = v(d.x + dir.x * hw, d.y + dir.y * hw);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x + n.x * off * 2, b.y + n.y * off * 2);
      ctx.lineTo(a.x + n.x * off * 2, a.y + n.y * off * 2);
      ctx.closePath();
      const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      g.addColorStop(0, '#8d94a8');
      g.addColorStop(0.5, f > 0.2 ? '#ffffff' : '#eef1f8');
      g.addColorStop(1, '#8d94a8');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 0.04;
      ctx.strokeStyle = th.accent;
      ctx.stroke();
      if (f > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        this.glow(ctx, d, d.width * 0.9, th.accent, f * 0.5);
        ctx.globalCompositeOperation = 'source-over';
      }
    });
  }

  private drawToys(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    const th = e.layout.theme;
    e.toys.forEach((toy, i) => {
      if (this.decal && toy.def.kind !== 'vortex') return;
      if (toy.def.kind === 'bash' && toy.body) {
        const d = toy.def as BashToyDef;
        const p = toy.body.getPosition();
        const f = this.flash(`toy-${i}`, t, 6);
        const defeat = this.flash(`toyDefeat-${i}`, t, 1.2);
        ctx.save();
        ctx.translate(p.x + (f > 0.2 ? Math.sin(t * 90) * 0.08 : 0), p.y);
        ctx.globalCompositeOperation = 'lighter';
        this.glow(ctx, v(0, 0), 2.2, th.glow, 0.25 + f * 0.6 + defeat * 0.8);
        ctx.globalCompositeOperation = 'source-over';
        // shadow
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        roundRect(ctx, -0.95 + 0.15, -0.55 + 0.2, 1.9, 1.1, 0.35);
        ctx.fill();
        // horns
        ctx.fillStyle = '#e9dcc0';
        for (const sx of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(sx * 0.55, -0.45);
          ctx.lineTo(sx * 0.95, -1.05);
          ctx.lineTo(sx * 0.3, -0.5);
          ctx.closePath();
          ctx.fill();
        }
        // body
        const g = ctx.createLinearGradient(0, -0.55, 0, 0.55);
        g.addColorStop(0, f > 0.3 ? '#ffffff' : hexA(th.glow, 1));
        g.addColorStop(1, '#3a0a06');
        ctx.fillStyle = g;
        roundRect(ctx, -0.95, -0.55, 1.9, 1.1, 0.35);
        ctx.fill();
        ctx.lineWidth = 0.08;
        ctx.strokeStyle = th.accent;
        ctx.stroke();
        // eyes follow the ball
        const ball = e.balls[0]?.body.getPosition();
        const look = ball ? Math.atan2(ball.y - p.y, ball.x - p.x) : 0;
        for (const sx of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(sx * 0.38, -0.12, 0.18, 0, Math.PI * 2);
          ctx.fillStyle = '#fff6c8';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(sx * 0.38 + Math.cos(look) * 0.07, -0.12 + Math.sin(look) * 0.07, 0.08, 0, Math.PI * 2);
          ctx.fillStyle = '#1a0000';
          ctx.fill();
        }
        // teeth
        ctx.fillStyle = '#fff6c8';
        for (let k = -2; k <= 2; k++) {
          ctx.beginPath();
          ctx.moveTo(k * 0.14 - 0.06, 0.22);
          ctx.lineTo(k * 0.14 + 0.06, 0.22);
          ctx.lineTo(k * 0.14, 0.36);
          ctx.closePath();
          ctx.fill();
        }
        // health pips
        const left = d.hitsToDefeat - toy.hits;
        for (let k = 0; k < d.hitsToDefeat; k++) {
          ctx.beginPath();
          ctx.arc((k - (d.hitsToDefeat - 1) / 2) * 0.3, 0.85, 0.1, 0, Math.PI * 2);
          ctx.fillStyle = k < left ? th.accent : 'rgba(255,255,255,0.15)';
          ctx.fill();
        }
        ctx.font = `700 0.26px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = hexA(th.accent, 0.9);
        ctx.fillText(toyName(d.name), 0, -0.72);
        ctx.restore();
      } else if (toy.def.kind === 'captive' && toy.body) {
        const d = toy.def as CaptiveToyDef;
        const f = this.flash(`captive-${i}`, t, 2);
        const top = v(d.x, d.y - d.travel - 0.55);
        this.insert(ctx, top, 0.42, th.accent, Math.max(f, this.attract(t, i, 3)), 'tri', Math.PI);
        const p = toy.body.getPosition();
        const r = BALL_R;
        ctx.beginPath();
        ctx.arc(p.x + 0.12, p.y + 0.18, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fill();
        const g = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, r * 0.05, p.x, p.y, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.35, '#ffe7b0');
        g.addColorStop(0.8, '#a2793a');
        g.addColorStop(1, '#4a3415');
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
      } else if (toy.def.kind === 'vortex') {
        const d = toy.def as VortexToyDef;
        const f = this.flash(`vortex-${i}`, t, 2);
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.globalCompositeOperation = 'lighter';
        this.glow(ctx, v(0, 0), d.r * 1.5, th.accent, 0.25 + f * 0.6);
        ctx.globalCompositeOperation = 'source-over';
        ctx.rotate(-t * 3.2);
        for (let arm = 0; arm < 4; arm++) {
          ctx.beginPath();
          for (let k = 0; k <= 20; k++) {
            const rr = (k / 20) * d.r * 0.95;
            const a = (arm / 4) * Math.PI * 2 + (k / 20) * 2.4;
            ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
          }
          ctx.lineWidth = 0.12;
          ctx.strokeStyle = hexA(arm % 2 ? th.accent : th.neon, 0.55 + f * 0.45);
          ctx.stroke();
        }
        ctx.restore();
      }
    });
  }

  private drawLock(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    if (!e.layout.lock || !e.hasLock) return;
    const s = e.layout.saucers[e.layout.lock.saucer];
    if (!s) return;
    const th = e.layout.theme;
    const lit = e.lockLit ? (Math.sin(t * 10) > 0 ? 1 : 0.3) : this.attract(t, 0, 1) * 0.5;
    const p = v(s.x, s.y + 1.35);
    this.insert(ctx, p, 0.42, th.accent, Math.max(lit, this.flash('lock', t, 1.5)), 'arrow', 0);
    ctx.font = `800 0.3px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = lit > 0.5 ? '#001018' : hexA(th.accent, 0.8);
    ctx.fillText(tr('field.lock'), p.x, p.y + 0.2);
    for (let k = 0; k < e.locksNeeded; k++) {
      ctx.beginPath();
      ctx.arc(p.x + (k - (e.locksNeeded - 1) / 2) * 0.42, p.y + 0.75, 0.14, 0, Math.PI * 2);
      ctx.fillStyle = k < e.locks ? '#e6ecff' : 'rgba(255,255,255,0.15)';
      ctx.fill();
    }
  }

  /** Light that bumpers cast on the playfield (decal mode). */
  private drawBumperHalos(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    ctx.globalCompositeOperation = 'lighter';
    e.layout.bumpers.forEach((b, i) => {
      const f = this.flash(`bumper-${i}`, t, 8);
      const idle = e.phase === 'playing' ? 0.2 : 0.15 + this.attract(t, i, e.layout.bumpers.length) * 0.5;
      this.glow(ctx, b, b.r * 2.8, e.layout.theme.glow, Math.max(idle, f) * 0.8);
    });
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawSaucers(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    const th = e.layout.theme;
    e.layout.saucers.forEach((s, i) => {
      const f = this.flash(`saucer-${i}`, t, 2);
      const on = Math.max(f, e.multiballActive ? (Math.sin(t * 12) > 0 ? 1 : 0.2) : 0.15, this.attract(t, i, 2));
      ctx.globalCompositeOperation = 'lighter';
      this.glow(ctx, s, 1.8, th.accent, on * 0.6);
      ctx.globalCompositeOperation = 'source-over';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 0.72, 0, Math.PI * 2);
      ctx.fillStyle = '#050505';
      ctx.fill();
      ctx.lineWidth = 0.14;
      ctx.strokeStyle = hexA(th.accent, 0.5 + on * 0.5);
      ctx.stroke();
      // eject arrow
      const a = s.ejectAngle;
      ctx.beginPath();
      ctx.moveTo(s.x + Math.cos(a) * 0.95, s.y + Math.sin(a) * 0.95);
      ctx.lineTo(s.x + Math.cos(a) * 1.5, s.y + Math.sin(a) * 1.5);
      ctx.lineWidth = 0.1;
      ctx.stroke();
    });
  }

  private drawFlippers(ctx: CanvasRenderingContext2D): void {
    const th = this.engine.layout.theme;
    for (const f of this.engine.flippers) {
      const g = f.geom;
      const p = f.body.getPosition();
      const a = f.body.getAngle();
      const sx = g.side === 'left' ? 1 : -1;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(a);
      // shadow
      ctx.save();
      ctx.translate(0.12, 0.18);
      this.flipperPath(ctx, g.length, g.baseR, g.tipR, sx);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fill();
      ctx.restore();
      this.flipperPath(ctx, g.length, g.baseR, g.tipR, sx);
      const grad = ctx.createLinearGradient(0, -g.baseR, 0, g.baseR);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.5, '#e8e8f0');
      grad.addColorStop(1, '#9aa0b8');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 0.14;
      ctx.strokeStyle = th.neon;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#333';
      ctx.fill();
      ctx.restore();
    }
  }

  private flipperPath(ctx: CanvasRenderingContext2D, L: number, r0: number, r1: number, sx: number): void {
    const ang = Math.asin((r0 - r1) / L);
    ctx.beginPath();
    if (sx > 0) {
      ctx.arc(0, 0, r0, Math.PI / 2 + ang, Math.PI * 1.5 - ang);
      ctx.arc(L, 0, r1, -Math.PI / 2 - ang, Math.PI / 2 + ang);
    } else {
      ctx.arc(0, 0, r0, -Math.PI / 2 + ang, Math.PI / 2 - ang);
      ctx.arc(-L, 0, r1, Math.PI / 2 - ang, Math.PI * 1.5 + ang);
    }
    ctx.closePath();
  }

  private drawPlunger(ctx: CanvasRenderingContext2D): void {
    const e = this.engine;
    const top = e.plungerTopY();
    const x = SHOOTER.x;
    const hw = SHOOTER.plungerHalfW;
    // spring
    const bottom = TABLE_H - 0.3;
    ctx.beginPath();
    const coils = 9;
    for (let i = 0; i <= coils * 2; i++) {
      const y = top + 0.7 + ((bottom - top - 0.7) * i) / (coils * 2);
      const xx = x + (i % 2 ? hw * 0.8 : -hw * 0.8);
      ctx[i ? 'lineTo' : 'moveTo'](xx, y);
    }
    ctx.lineWidth = 0.08;
    ctx.strokeStyle = '#9aa3b5';
    ctx.stroke();
    // rod & tip
    ctx.fillStyle = '#c9ced9';
    ctx.fillRect(x - 0.12, top, 0.24, bottom - top);
    const g = ctx.createLinearGradient(x - hw, 0, x + hw, 0);
    g.addColorStop(0, '#6d7385');
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(1, '#6d7385');
    ctx.fillStyle = g;
    ctx.fillRect(x - hw, top, hw * 2, SHOOTER.plungerHalfH * 2);
    // charge meter next to the lane
    const c = e.snapshot().plungerCharge;
    const mh = 6;
    const my = TABLE_H - 0.6 - mh;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(OUTER_RIGHT + 0.02, my, 0.2, mh);
    if (c > 0) {
      const gg = ctx.createLinearGradient(0, my + mh, 0, my);
      gg.addColorStop(0, '#3cff8a');
      gg.addColorStop(0.6, '#ffd23f');
      gg.addColorStop(1, '#ff3b3b');
      ctx.fillStyle = gg;
      ctx.fillRect(OUTER_RIGHT + 0.02, my + mh * (1 - c), 0.2, mh * c);
    }
  }

  private drawBalls(ctx: CanvasRenderingContext2D, layer: 'floor' | 'ramp'): void {
    for (const b of this.engine.balls) {
      if (!b.alive || b.layer !== layer) continue;
      const p = b.body.getPosition();
      const s = layer === 'ramp' ? 1.14 : 1;
      const r = BALL_R * s;
      // motion trail
      const tr = b.trail;
      for (let i = 0; i < tr.length - 1; i++) {
        const a = (i / tr.length) * 0.22;
        const d = Math.hypot(tr[i].x - p.x, tr[i].y - p.y);
        if (d < 0.25) continue;
        ctx.beginPath();
        ctx.arc(tr[i].x, tr[i].y, r * (0.6 + (i / tr.length) * 0.4), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(200,215,255,${a})`;
        ctx.fill();
      }
      // shadow
      ctx.beginPath();
      ctx.ellipse(p.x + 0.16 * s * s, p.y + 0.22 * s * s, r * 0.95, r * 0.85, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fill();
      // chrome body
      const g = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, r * 0.05, p.x, p.y, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.3, '#e4e9f5');
      g.addColorStop(0.75, '#7f889e');
      g.addColorStop(1, '#3b4152');
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      // reflection of the playfield neon
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.78, 0.3, 1.3);
      ctx.lineWidth = r * 0.12;
      ctx.strokeStyle = hexA(this.engine.layout.theme.neon, 0.55);
      ctx.stroke();
      // high contrast: a bright ring makes the ball easy to follow
      if (this.engine.settings.highContrast) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 0.2, 0, Math.PI * 2);
        ctx.lineWidth = 0.2;
        ctx.strokeStyle = '#000';
        ctx.stroke();
        ctx.lineWidth = 0.12;
        ctx.strokeStyle = '#ffe600';
        ctx.stroke();
      }
      // rolling mark
      const sp = b.spin;
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(sp) * r * 0.45, p.y + Math.sin(sp * 0.7) * r * 0.45, r * 0.07, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(60,64,80,0.5)';
      ctx.fill();
    }
  }

  private drawRampLights(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    e.rampRails.forEach((r, i) => {
      const f = this.flash(`ramp-${i}`, t, 1.5);
      const c = r.center;
      // chasing arrows along the ramp
      const n = 5;
      for (let k = 0; k < n; k++) {
        const idx = Math.min(c.length - 2, Math.floor(((k + 0.5) / n) * (c.length * 0.45)));
        const p = c[idx];
        const q = c[idx + 1];
        const ang = Math.atan2(q.y - p.y, q.x - p.x) + Math.PI / 2;
        const chase = (Math.floor(t * 8) % n) === k ? 1 : 0.25;
        const on = Math.max(e.multiballActive ? (Math.sin(t * 14) > 0 ? 1 : 0.2) : chase * 0.6, f);
        this.insert(ctx, p, 0.3, e.layout.theme.neon, on, 'tri', ang);
      }
      if (f > 0.03) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.beginPath();
        c.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.lineWidth = r.width * 0.9;
        ctx.strokeStyle = hexA(e.layout.theme.neon, f * 0.35);
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      }
    });
  }

  private drawApronLights(ctx: CanvasRenderingContext2D, t: number): void {
    const e = this.engine;
    const f = this.flash('drain', t, 3);
    if (f > 0.03) {
      ctx.globalCompositeOperation = 'lighter';
      this.glow(ctx, v(CX, 41.2), 4, '#ff3b3b', f * 0.8);
      ctx.globalCompositeOperation = 'source-over';
    }
    const calm = e.settings.reduceMotion;
    if (e.tilted) {
      ctx.fillStyle = calm ? 'rgba(255,40,40,0.1)' : Math.sin(t * 8) > 0 ? 'rgba(255,40,40,0.18)' : 'rgba(255,40,40,0.05)';
      ctx.fillRect(0, 0, TABLE_W, TABLE_H);
    }
    const mb = this.flash('multiball', t, 0.6);
    const jp = this.flash('jackpot', t, 1.2);
    const big = Math.max(mb, jp);
    if (big > 0.03) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = hexA(e.layout.theme.accent, big * (calm ? 0.05 : 0.12 * (Math.sin(t * 20) > 0 ? 1 : 0.4)));
      ctx.fillRect(0, 0, TABLE_W, TABLE_H);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  private spawnParticles(): void {
    const e = this.engine;
    if (e.settings.reduceMotion) {
      // no particle bursts; just remember which flashes we have seen
      for (const [key, time] of Object.entries(e.flashes)) this.seenFlashes[key] = time;
      this.particles = [];
      return;
    }
    for (const [key, time] of Object.entries(e.flashes)) {
      if (this.seenFlashes[key] === time) continue;
      this.seenFlashes[key] = time;
      let at: Pt | null = null;
      let color = e.layout.theme.glow;
      let n = 10;
      if (key.startsWith('bumper-')) at = e.layout.bumpers[+key.slice(7)];
      else if (key.startsWith('target-')) {
        at = e.layout.targetBank.targets[+key.slice(7)];
        n = 14;
      } else if (key.startsWith('sling-')) {
        const s = e.lower.slings[+key.slice(6)];
        at = v((s.kickA.x + s.kickB.x) / 2, (s.kickA.y + s.kickB.y) / 2);
        color = e.layout.theme.rubber;
        n = 6;
      } else if (key.startsWith('lane-')) {
        at = v(e.layout.topLanes.xs[+key.slice(5)], e.layout.topLanes.y + 1);
        color = e.layout.theme.accent;
      } else if (key.startsWith('standup-')) {
        const [, g, i] = key.split('-');
        at = e.standups[+g]?.targets[+i] ?? null;
        color = e.layout.theme.accent;
        n = 6;
      } else if (key.startsWith('toy-') || key.startsWith('toyDefeat-')) {
        const toy = e.toys[+key.split('-')[1]];
        if (toy?.body) {
          const p = toy.body.getPosition();
          at = v(p.x, p.y);
        }
        n = key.startsWith('toyDefeat') ? 50 : 14;
      } else if (key.startsWith('captive-')) {
        const d = e.toys[+key.slice(8)]?.def;
        if (d) at = v(d.x, d.y - (d as CaptiveToyDef).travel);
        color = e.layout.theme.accent;
        n = 20;
      } else if (key === 'jackpot' || key === 'multiball') {
        at = v(CX, 20);
        color = '#ffe35c';
        n = 60;
      }
      if (!at) continue;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 4 + Math.random() * (n > 30 ? 22 : 10);
        this.particles.push({ x: at.x, y: at.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, born: time, life: 0.35 + Math.random() * 0.4, color });
      }
    }
    if (this.particles.length > 400) this.particles.splice(0, this.particles.length - 400);
  }

  private drawParticles(ctx: CanvasRenderingContext2D, t: number): void {
    ctx.globalCompositeOperation = 'lighter';
    this.particles = this.particles.filter((p) => t - p.born < p.life && t >= p.born);
    for (const p of this.particles) {
      const age = t - p.born;
      const k = 1 - age / p.life;
      const x = p.x + p.vx * age;
      const y = p.y + p.vy * age + 10 * age * age;
      ctx.fillStyle = hexA(p.color, k);
      ctx.fillRect(x - 0.07, y - 0.07, 0.14, 0.14);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawPopups(ctx: CanvasRenderingContext2D, t: number): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of this.engine.popups) {
      const age = t - p.born;
      if (age < 0 || age > 1.4) continue;
      const k = 1 - age / 1.4;
      const pop = age < 0.12 ? 0.6 + (age / 0.12) * 0.6 : 1.2 - Math.min(0.2, (age - 0.12) * 0.5);
      ctx.font = `400 ${0.62 * pop}px ${NUM_FONT}`;
      ctx.lineWidth = 0.14;
      ctx.strokeStyle = `rgba(0,0,0,${k * 0.8})`;
      const y = p.y - age * 2.2;
      ctx.strokeText(p.text, p.x, y);
      ctx.fillStyle = hexA(p.color.startsWith('#') ? p.color : '#ffffff', k);
      ctx.fillText(p.text, p.x, y);
    }
  }
}

// ===================================================================== static art

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: Pt[], close = false): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  if (close) ctx.closePath();
}

function neonStroke(ctx: CanvasRenderingContext2D, color: string, width: number): void {
  ctx.save();
  ctx.strokeStyle = hexA(color, 0.12);
  ctx.lineWidth = width * 4;
  ctx.stroke();
  ctx.strokeStyle = hexA(color, 0.25);
  ctx.lineWidth = width * 2.2;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = width * 0.3;
  ctx.stroke();
  ctx.restore();
}

export function drawFloor(ctx: CanvasRenderingContext2D, e: PinballEngine): void {
  const L = e.layout;
  const th = L.theme;
  // cabinet surround
  ctx.fillStyle = '#05030c';
  ctx.fillRect(0, 0, TABLE_W, TABLE_H);
  ctx.save();
  tracePoly(ctx, e.boundary, true);
  ctx.clip();
  const g = ctx.createLinearGradient(0, 0, 0, TABLE_H);
  g.addColorStop(0, th.fieldTop);
  g.addColorStop(1, th.fieldBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, TABLE_W, TABLE_H);
  drawPattern(ctx, th.pattern, th.neon, th.accent);
  // central sigil
  drawSigil(ctx, v(CX, 22.5), 5.2, th.neon, th.accent);
  // radial vignette
  const vg = ctx.createRadialGradient(CX, 20, 4, CX, 22, 26);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, TABLE_W, TABLE_H);
  // shooter lane strip
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(PF_RIGHT, SHOOTER.wallTop - 1, OUTER_RIGHT - PF_RIGHT, TABLE_H);
  for (let y = 16; y < 38; y += 3) {
    tracePoly(ctx, [v(SHOOTER.x - 0.35, y + 0.4), v(SHOOTER.x, y), v(SHOOTER.x + 0.35, y + 0.4)]);
    ctx.lineWidth = 0.1;
    ctx.strokeStyle = hexA(th.accent, 0.35);
    ctx.stroke();
  }
  // table title on playfield
  ctx.save();
  ctx.translate(CX, 30.6);
  ctx.font = `800 0.9px ${FONT}`;
  const nameW = ctx.measureText(L.name.toUpperCase()).width;
  if (nameW > 8.5) ctx.font = `800 ${(0.9 * 8.5) / nameW}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = hexA(th.accent, 0.18);
  ctx.fillText(L.name.toUpperCase(), 0, 0);
  ctx.restore();
  ctx.restore();

  // outer rail
  tracePoly(ctx, e.boundary, true);
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = '#1b1830';
  ctx.stroke();
  tracePoly(ctx, e.boundary, true);
  neonStroke(ctx, th.neon, 0.12);

  // shooter lane wall
  tracePoly(ctx, [v(PF_RIGHT, SHOOTER.wallTop), v(PF_RIGHT, TABLE_H)]);
  ctx.lineWidth = 0.26;
  ctx.strokeStyle = '#1b1830';
  ctx.stroke();
  neonStroke(ctx, th.neon, 0.1);
  // gate
  tracePoly(ctx, [e.gate.a, e.gate.b]);
  ctx.setLineDash([0.18, 0.12]);
  neonStroke(ctx, th.accent, 0.07);
  ctx.setLineDash([]);

  // guides and walls
  for (const w of [...e.lower.guides, ...L.walls]) {
    tracePoly(ctx, w.points, !!w.loop);
    ctx.lineWidth = w.thickness ?? 0.26;
    ctx.strokeStyle = '#151226';
    ctx.stroke();
    tracePoly(ctx, w.points, !!w.loop);
    if (w.rubber) {
      ctx.lineWidth = 0.18;
      ctx.strokeStyle = th.rubber;
      ctx.stroke();
    } else neonStroke(ctx, th.neon, 0.09);
  }
  for (const [a, b] of laneGuides(L)) {
    tracePoly(ctx, [a, b]);
    ctx.lineWidth = 0.32;
    ctx.strokeStyle = '#151226';
    ctx.stroke();
    tracePoly(ctx, [a, b]);
    neonStroke(ctx, th.accent, 0.1);
  }
  // posts
  const posts = [...e.lower.posts, ...L.posts];
  if (e.preset.centerPost) posts.push({ ...e.lower.centerPost, r: 0.3 });
  for (const p of posts) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = th.rubber;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = '#333';
    ctx.fill();
  }
  // sling bodies
  for (const s of e.lower.slings) {
    tracePoly(ctx, s.tri, true);
    const sg = ctx.createLinearGradient(s.tri[0].x, s.tri[0].y, s.tri[2].x, s.tri[2].y);
    sg.addColorStop(0, hexA(th.glow, 0.5));
    sg.addColorStop(1, hexA(th.neon, 0.3));
    ctx.fillStyle = sg;
    ctx.fill();
    tracePoly(ctx, s.tri, true);
    ctx.lineWidth = 0.12;
    ctx.strokeStyle = th.rubber;
    ctx.stroke();
    for (const c of s.tri) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 0.22, 0, Math.PI * 2);
      ctx.fillStyle = th.rubber;
      ctx.fill();
    }
  }
  // drop target bank plate
  const bank = L.targetBank;
  for (const t of bank.targets) {
    const pts = targetCorners(t, bank.angle).map((p) => v(t.x + (p.x - t.x) * 1.15, t.y + (p.y - t.y) * 1.6));
    tracePoly(ctx, pts, true);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fill();
  }
  // lane labels
  ctx.font = `700 0.42px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = hexA(th.accent, 0.55);
  const labels = 'WIZARD'.split('');
  L.topLanes.xs.forEach((x, i) => ctx.fillText(labels[i % labels.length], x, L.topLanes.y - 0.4 < archY(x) + 0.5 ? L.topLanes.y + L.topLanes.length + 2.2 : L.topLanes.y - 0.4));
  // in/out lane text
  ctx.font = `600 0.3px ${FONT}`;
  for (const z of e.lower.zones) {
    if (z.kind === 'kickback' && !e.preset.kickback) continue;
    ctx.save();
    ctx.translate(z.at.x, z.at.y + 2.4);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = hexA(z.kind === 'outlane' ? '#ff6b6b' : z.kind === 'inlane' ? th.accent : '#7dff9a', 0.5);
    ctx.fillText(z.kind === 'outlane' ? tr('field.out') : z.kind === 'inlane' ? tr('field.return') : '', 0, 0);
    ctx.restore();
  }
  // stand-up group labels and bases
  e.standups.forEach((g) => {
    for (const c of g.targets) {
      const pts = standupCorners(c, g.angle).map((p) => v(c.x + (p.x - c.x) * 1.2, c.y + (p.y - c.y) * 1.8));
      tracePoly(ctx, pts, true);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fill();
    }
    if (g.label) {
      const n = v(Math.sin(g.angle), Math.cos(g.angle));
      const mid = g.targets[Math.floor(g.targets.length / 2)];
      ctx.save();
      ctx.translate(mid.x + n.x * 1.5, mid.y + n.y * 1.5);
      const a = Math.atan2(g.targets[g.targets.length - 1].y - g.targets[0].y, g.targets[g.targets.length - 1].x - g.targets[0].x);
      ctx.rotate(Math.abs(a) > Math.PI / 2 ? a + Math.PI : a);
      ctx.font = `700 0.34px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = hexA(th.accent, 0.55);
      ctx.fillText(tableLabel(g.label), 0, 0);
      ctx.restore();
    }
  });
  // spinner brackets
  for (const sp of e.spinners) {
    const d = sp.def;
    const dir = v(Math.cos(d.angle), Math.sin(d.angle));
    for (const k of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(d.x + dir.x * k * (d.width / 2), d.y + dir.y * k * (d.width / 2), 0.12, 0, Math.PI * 2);
      ctx.fillStyle = '#c9ced9';
      ctx.fill();
    }
    ctx.font = `700 0.26px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = hexA(th.accent, 0.5);
    ctx.fillText(tr('field.spin'), d.x, d.y + 1.0);
  }
  // toys: captive channel floor and vortex disc
  for (const toy of e.toys) {
    if (toy.def.kind === 'captive') {
      const d = toy.def;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(d.x - 0.68, d.y - d.travel - 0.6, 1.36, d.travel + 1.2);
    } else if (toy.def.kind === 'vortex') {
      const d = toy.def;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r);
      g.addColorStop(0, '#000');
      g.addColorStop(1, hexA(th.accent, 0.25));
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 0.1;
      ctx.strokeStyle = hexA(th.accent, 0.7);
      ctx.stroke();
    } else if (toy.def.kind === 'bash') {
      const d = toy.def;
      const dir = v(Math.cos(d.axis), Math.sin(d.axis));
      tracePoly(ctx, [v(d.x - dir.x * (d.range + 1), d.y - dir.y * (d.range + 1)), v(d.x + dir.x * (d.range + 1), d.y + dir.y * (d.range + 1))]);
      ctx.lineWidth = 0.3;
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.stroke();
      ctx.lineWidth = 0.05;
      ctx.strokeStyle = hexA(th.accent, 0.35);
      ctx.stroke();
    }
  }
  // bumper bases
  for (const b of L.bumpers) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r + 0.45, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();
  }
  // flipper pivot plates
  for (const f of e.flippers) {
    ctx.beginPath();
    ctx.arc(f.geom.pivot.x, f.geom.pivot.y, f.geom.baseR + 0.25, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fill();
  }
}

function drawPattern(ctx: CanvasRenderingContext2D, pattern: string, neon: string, accent: string): void {
  const rnd = seeded(42);
  ctx.save();
  if (pattern === 'stars') {
    for (let i = 0; i < 260; i++) {
      const x = rnd() * TABLE_W;
      const y = rnd() * TABLE_H;
      const r = rnd() * 0.07 + 0.015;
      ctx.fillStyle = hexA(rnd() > 0.8 ? accent : '#ffffff', 0.25 + rnd() * 0.5);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 6; i++) {
      const x = rnd() * TABLE_W;
      const y = rnd() * TABLE_H * 0.7;
      ctx.strokeStyle = hexA(accent, 0.18);
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y + 1.8);
      ctx.stroke();
    }
  } else if (pattern === 'grid') {
    ctx.strokeStyle = hexA(neon, 0.09);
    ctx.lineWidth = 0.04;
    for (let x = 0; x < TABLE_W; x += 1.2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, TABLE_H);
      ctx.stroke();
    }
    for (let y = 0; y < TABLE_H; y += 1.2) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(TABLE_W, y);
      ctx.stroke();
    }
    ctx.strokeStyle = hexA(accent, 0.12);
    ctx.lineWidth = 0.12;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      let x = rnd() * TABLE_W;
      let y = 0;
      ctx.moveTo(x, y);
      while (y < TABLE_H) {
        y += 1 + rnd() * 2;
        x += (rnd() - 0.5) * 2.5;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (pattern === 'waves') {
    ctx.lineWidth = 0.06;
    for (let y = -2; y < TABLE_H + 2; y += 1.1) {
      ctx.strokeStyle = hexA(y % 3.3 < 1.1 ? accent : neon, 0.09);
      ctx.beginPath();
      for (let x = 0; x <= TABLE_W; x += 0.4) ctx.lineTo(x, y + Math.sin(x * 0.6 + y * 0.4) * 0.45);
      ctx.stroke();
    }
    for (let i = 0; i < 18; i++) {
      const x = rnd() * TABLE_W;
      const y = rnd() * TABLE_H;
      const r = 0.4 + rnd() * 0.9;
      ctx.fillStyle = hexA(neon, 0.06 + rnd() * 0.06);
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r * 0.6, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r * 0.6, y);
      ctx.closePath();
      ctx.fill();
    }
  } else if (pattern === 'hex') {
    ctx.lineWidth = 0.05;
    const R = 0.9;
    const h = Math.sqrt(3) * R;
    for (let row = -1; row * h * 0.5 < TABLE_H + 2; row++) {
      for (let col = -1; col * R * 1.5 < TABLE_W + 2; col++) {
        const cx = col * R * 1.5;
        const cy = row * h + (col % 2 ? h / 2 : 0);
        ctx.strokeStyle = hexA(rnd() > 0.85 ? accent : neon, 0.08 + rnd() * 0.06);
        ctx.beginPath();
        for (let k = 0; k <= 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * R * 0.92, cy + Math.sin(a) * R * 0.92);
        }
        ctx.stroke();
      }
    }
  } else if (pattern === 'gears') {
    for (let i = 0; i < 14; i++) {
      const cx = rnd() * TABLE_W;
      const cy = rnd() * TABLE_H;
      const r = 0.8 + rnd() * 2.2;
      const teeth = Math.round(r * 7);
      ctx.strokeStyle = hexA(i % 3 ? neon : accent, 0.1 + rnd() * 0.06);
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      for (let k = 0; k <= teeth * 4; k++) {
        const a = (k / (teeth * 4)) * Math.PI * 2;
        const rr = r * (Math.floor(k / 2) % 2 ? 1 : 0.88);
        ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.35, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (pattern === 'nebula') {
    // soft colour clouds with a sprinkle of stars
    for (let i = 0; i < 9; i++) {
      const x = rnd() * TABLE_W;
      const y = rnd() * TABLE_H;
      const r = 3 + rnd() * 6;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, hexA(i % 2 ? neon : accent, 0.13));
      g.addColorStop(1, hexA(i % 2 ? neon : accent, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 200; i++) {
      ctx.fillStyle = hexA('#ffffff', 0.15 + rnd() * 0.5);
      ctx.beginPath();
      ctx.arc(rnd() * TABLE_W, rnd() * TABLE_H, 0.02 + rnd() * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = hexA(neon, 0.1);
    ctx.lineWidth = 0.05;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      const cx = rnd() * TABLE_W;
      const cy = rnd() * TABLE_H;
      for (let k = 0; k < 60; k++) {
        const a = k * 0.25;
        const rr = 0.3 + k * 0.08;
        ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      ctx.stroke();
    }
  } else {
    // runes
    ctx.strokeStyle = hexA(neon, 0.13);
    ctx.lineWidth = 0.06;
    for (let i = 0; i < 70; i++) {
      const x = rnd() * TABLE_W;
      const y = rnd() * TABLE_H;
      const s = 0.25 + rnd() * 0.35;
      ctx.beginPath();
      const k = Math.floor(rnd() * 4);
      ctx.moveTo(x, y - s);
      ctx.lineTo(x, y + s);
      if (k === 0) ctx.lineTo(x + s * 0.7, y);
      if (k === 1) {
        ctx.moveTo(x - s * 0.6, y - s * 0.4);
        ctx.lineTo(x + s * 0.6, y + s * 0.4);
      }
      if (k === 2) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + s * 0.6, y - s * 0.6);
      }
      if (k === 3) {
        ctx.moveTo(x - s * 0.5, y + s * 0.2);
        ctx.lineTo(x + s * 0.5, y + s * 0.2);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = hexA(accent, 0.15 + rnd() * 0.25);
      ctx.beginPath();
      ctx.arc(rnd() * TABLE_W, rnd() * TABLE_H, 0.03 + rnd() * 0.04, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawSigil(ctx: CanvasRenderingContext2D, c: Pt, r: number, neon: string, accent: string): void {
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.strokeStyle = hexA(neon, 0.16);
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = hexA(accent, 0.14);
  ctx.beginPath();
  for (let i = 0; i <= 7; i++) {
    const a = -Math.PI / 2 + ((i * 3) % 7) * ((Math.PI * 2) / 7);
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8);
  }
  ctx.stroke();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.84, Math.sin(a) * r * 0.84);
    ctx.lineTo(Math.cos(a) * r * (i % 2 ? 0.92 : 0.97), Math.sin(a) * r * (i % 2 ? 0.92 : 0.97));
    ctx.stroke();
  }
  ctx.restore();
}

export function drawRamps(ctx: CanvasRenderingContext2D, e: PinballEngine): void {
  const th = e.layout.theme;
  for (const r of e.rampRails) {
    // translucent ramp bed
    const bed = [...r.left, ...[...r.right].reverse()];
    tracePoly(ctx, bed, true);
    ctx.fillStyle = hexA(th.neon, 0.16);
    ctx.fill();
    // drop shadow suggests height
    ctx.save();
    ctx.translate(0.35, 0.45);
    for (const rail of [r.left, r.right]) {
      tracePoly(ctx, rail);
      ctx.lineWidth = 0.22;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.stroke();
    }
    ctx.restore();
    for (const rail of [r.left, r.right]) {
      tracePoly(ctx, rail);
      ctx.lineWidth = 0.2;
      ctx.strokeStyle = '#d8dce8';
      ctx.stroke();
      tracePoly(ctx, rail);
      ctx.lineWidth = 0.07;
      ctx.strokeStyle = th.neon;
      ctx.stroke();
    }
    // ramp cross ribs
    for (let i = 2; i < r.left.length - 1; i += 3) {
      tracePoly(ctx, [r.left[i], r.right[i]]);
      ctx.lineWidth = 0.05;
      ctx.strokeStyle = hexA('#ffffff', 0.25);
      ctx.stroke();
    }
    // entrance lip
    tracePoly(ctx, [r.left[0], r.right[0]]);
    ctx.lineWidth = 0.14;
    ctx.strokeStyle = th.accent;
    ctx.stroke();
    if (r.label) {
      const mid = r.center[Math.floor(r.center.length * 0.62)];
      const nx = r.center[Math.floor(r.center.length * 0.62) + 1];
      ctx.save();
      ctx.translate(mid.x, mid.y);
      ctx.rotate(Math.atan2(nx.y - mid.y, nx.x - mid.x));
      ctx.font = `800 0.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = hexA('#ffffff', 0.55);
      ctx.fillText(tableLabel(r.label), 0, 0);
      ctx.restore();
    }
  }
}

export function drawApron(ctx: CanvasRenderingContext2D, e: PinballEngine): void {
  const th = e.layout.theme;
  for (const poly of e.lower.apron) {
    tracePoly(ctx, poly, true);
    const g = ctx.createLinearGradient(0, 38, 0, 42);
    g.addColorStop(0, '#25213d');
    g.addColorStop(1, '#0c0a18');
    ctx.fillStyle = g;
    ctx.fill();
    tracePoly(ctx, poly, true);
    ctx.lineWidth = 0.08;
    ctx.strokeStyle = hexA(th.neon, 0.8);
    ctx.stroke();
  }
  // drain mouth
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  ctx.fillRect(CX - 1.7, 40.6, 3.4, 1.4);
  ctx.font = `700 0.34px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = hexA(th.accent, 0.8);
  const left = e.lower.apron[0];
  ctx.fillText('WIZARD', (left[0].x + left[2].x) / 2 + 0.4, 41.1);
  const right = left.map(mirror);
  ctx.fillText('PINBALL', (right[0].x + right[2].x) / 2 - 0.4, 41.1);
  // cabinet lower bevel
  ctx.fillStyle = '#05030c';
  ctx.fillRect(0, TABLE_H - 0.25, OUTER_RIGHT, 0.25);
}
