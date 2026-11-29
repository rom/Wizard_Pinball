/**
 * 3D table renderer (three.js) with a fixed camera.
 *
 * The physics stays 2D: this renderer only draws the same simulation in 3D.
 * Everything that lies flat on the playfield (art, inserts, light shows, score
 * pop-ups, particles) is painted by the 2D renderer in "decal" mode into an
 * off-screen canvas that becomes the playfield texture. Solid parts (rails,
 * posts, bumpers, slingshots, targets, flippers, ramps, toys, plunger, balls)
 * are real 3D meshes driven by the engine every frame.
 *
 * Two looks: "realistic" (wood cabinet, chrome, soft shadows, reflections)
 * and "arcade" (black cabinet, neon edges, bloom glow).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PinballEngine } from './engine';
import { BALL_R, BOTTOM, PF_RIGHT, SHOOTER, TABLE_H, TABLE_W } from './geometry';
import { Renderer } from './renderer';
import { laneGuides } from './tables';
import type { BashToyDef, CaptiveToyDef, Pt, VortexToyDef } from './types';

export type Style3D = 'realistic' | 'arcade';
export type Quality3D = 'low' | 'medium' | 'high';

/** What each quality level costs. */
export const QUALITY_PRESETS: Record<Quality3D, { shadows: number; maxPixelRatio: number; decalPpu: number; bloom: number; decalEvery: number; ballSegments: number }> = {
  // shadows: shadow-map size (0 = off); bloom: render-target scale (0 = off); decalEvery: redraw the playfield texture every N frames
  low: { shadows: 0, maxPixelRatio: 1, decalPpu: 16, bloom: 0, decalEvery: 2, ballSegments: 16 },
  medium: { shadows: 1024, maxPixelRatio: 1.5, decalPpu: 22, bloom: 0.35, decalEvery: 1, ballSegments: 24 },
  high: { shadows: 2048, maxPixelRatio: 2, decalPpu: 28, bloom: 0.5, decalEvery: 1, ballSegments: 32 },
};

const W2 = TABLE_W / 2;
const H2 = TABLE_H / 2;
/** Table slope: the far end of the playfield is raised (6.5°), as on a real machine. */
const SLOPE = (6.5 * Math.PI) / 180;
const RAIL_H = 1.0;
const RAMP_H = 2.6;

const to3 = (x: number, y: number, h = 0) => new THREE.Vector3(x - W2, h, y - H2);

/** Height of a ramp above the playfield at fraction u (0 = entrance, 1 = exit) of its length. */
export function rampHeight(u: number): number {
  const k = Math.min(1, Math.max(0, u));
  return RAMP_H * Math.pow(Math.sin(Math.PI * k), 0.75);
}

/** Cumulative length fractions along a polyline. */
export function lengthFractions(pts: Pt[]): number[] {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = acc[acc.length - 1] || 1;
  return acc.map((a) => a / total);
}

/** Extrude a table-space polygon upwards. */
function extrudePoly(points: Pt[], height: number, base = 0, bevel = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p.x - W2, -(p.y - H2))));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 12,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, base, 0);
  return g;
}

/** One box per polyline segment (rails, guides). */
function railBoxes(pts: Pt[], loop: boolean, height: number, thick: number, base = 0): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const n = loop ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-3) continue;
    const g = new THREE.BoxGeometry(len + thick * 0.9, height, thick);
    g.rotateY(-Math.atan2(b.y - a.y, b.x - a.x));
    g.translate((a.x + b.x) / 2 - W2, base + height / 2, (a.y + b.y) / 2 - H2);
    out.push(g);
  }
  return out;
}

function hexColor(c: string): THREE.Color {
  return new THREE.Color(c);
}

/** One WebGL renderer per canvas, reused across tables (browsers limit WebGL contexts). */
const glRenderers = new WeakMap<HTMLCanvasElement, THREE.WebGLRenderer>();

export class Renderer3D {
  private canvas: HTMLCanvasElement;
  private engine: PinballEngine;
  private style: Style3D;
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.5, 400);
  private table = new THREE.Group();
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private decalCanvas: HTMLCanvasElement;
  private decal: Renderer;
  private decalTex: THREE.CanvasTexture;
  private playfield!: THREE.Mesh;
  private disposables: { dispose(): void }[] = [];
  private camBase = new THREE.Vector3();
  private camTarget = new THREE.Vector3();
  private raycaster = new THREE.Raycaster();
  private width = 1;
  private height = 1;

  // dynamic objects
  private flippers: THREE.Object3D[] = [];
  private balls: THREE.Mesh[] = [];
  /** High-contrast highlight rings around the balls. */
  private ballRings: THREE.Mesh[] = [];
  private ringGeo = new THREE.TorusGeometry(BALL_R + 0.16, 0.08, 8, 32);
  private ringMat = new THREE.MeshBasicMaterial({ color: 0xffe600, toneMapped: false });
  private ballGeo: THREE.SphereGeometry;
  private quality: Quality3D;
  private frameNo = 0;
  private ballMat: THREE.MeshStandardMaterial;
  private bumpers: { cap: THREE.Mesh; ring: THREE.Mesh; light: THREE.PointLight }[] = [];
  private targets: THREE.Mesh[] = [];
  private standups: THREE.Mesh[][] = [];
  private slingBands: THREE.Mesh[] = [];
  private spinners: THREE.Object3D[] = [];
  private toys: (THREE.Object3D | null)[] = [];
  private plunger!: THREE.Object3D;
  private rampProfiles: { center: Pt[]; heights: number[] }[] = [];

  constructor(canvas: HTMLCanvasElement, engine: PinballEngine, style: Style3D, quality: Quality3D = 'high') {
    this.quality = quality;
    const Q = QUALITY_PRESETS[quality];
    this.ballGeo = new THREE.SphereGeometry(BALL_R, Q.ballSegments, Math.round(Q.ballSegments * 0.65));
    this.canvas = canvas;
    this.engine = engine;
    this.style = style;
    let gl = glRenderers.get(canvas);
    if (!gl) {
      gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      glRenderers.set(canvas, gl);
    }
    this.gl = gl;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = style === 'arcade' ? 1.05 : 1.0;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.shadowMap.enabled = Q.shadows > 0;
    gl.shadowMap.type = THREE.PCFShadowMap;

    this.ballMat = new THREE.MeshStandardMaterial({ color: 0xdfe4ef, metalness: 1, roughness: style === 'arcade' ? 0.18 : 0.08 });
    this.track(this.ballGeo, this.ballMat, this.ringGeo, this.ringMat);

    // playfield texture painted by the 2D renderer
    this.decalCanvas = document.createElement('canvas');
    this.decal = new Renderer(this.decalCanvas, engine, { decal: true });
    this.decal.setPixelsPerUnit(Q.decalPpu);
    this.decalTex = new THREE.CanvasTexture(this.decalCanvas);
    this.decalTex.colorSpace = THREE.SRGBColorSpace;
    this.decalTex.anisotropy = gl.capabilities.getMaxAnisotropy();
    this.track(this.decalTex);

    this.buildScene();
  }

  private track(...items: { dispose(): void }[]): void {
    this.disposables.push(...items);
  }

  // ------------------------------------------------------------------ materials
  private mats() {
    const th = this.engine.layout.theme;
    const arcade = this.style === 'arcade';
    const m = {
      rail: arcade
        ? new THREE.MeshStandardMaterial({ color: 0x111118, emissive: hexColor(th.neon), emissiveIntensity: 0.75, roughness: 0.4 })
        : new THREE.MeshStandardMaterial({ color: 0xd8dde8, metalness: 1, roughness: 0.22 }),
      guide: arcade
        ? new THREE.MeshStandardMaterial({ color: 0x111118, emissive: hexColor(th.accent), emissiveIntensity: 0.7, roughness: 0.4 })
        : new THREE.MeshStandardMaterial({ color: 0xc9ced9, metalness: 1, roughness: 0.25 }),
      rubber: new THREE.MeshStandardMaterial({ color: hexColor(th.rubber), roughness: 0.75, emissive: hexColor(th.rubber), emissiveIntensity: arcade ? 0.15 : 0.04 }),
      postCore: new THREE.MeshStandardMaterial({ color: 0x8a8f9c, metalness: 0.9, roughness: 0.3 }),
      plastic: new THREE.MeshStandardMaterial({
        color: hexColor(th.glow),
        roughness: 0.2,
        transparent: true,
        opacity: arcade ? 0.8 : 0.72,
        emissive: hexColor(th.glow),
        emissiveIntensity: arcade ? 0.35 : 0.12,
      }),
      flipper: new THREE.MeshStandardMaterial({ color: 0xf4f4f8, roughness: 0.35 }),
      flipperRubber: new THREE.MeshStandardMaterial({ color: hexColor(th.neon), roughness: 0.6, emissive: hexColor(th.neon), emissiveIntensity: arcade ? 0.5 : 0.15 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x15131f, roughness: 0.6 }),
      cabinet: arcade
        ? new THREE.MeshStandardMaterial({ color: 0x07060c, roughness: 0.25, metalness: 0.2 })
        : new THREE.MeshStandardMaterial({ map: this.woodTexture(), roughness: 0.55 }),
      apron: new THREE.MeshStandardMaterial({ color: arcade ? 0x0d0b18 : 0x2a2540, roughness: 0.5, metalness: 0.2 }),
      neon: new THREE.MeshBasicMaterial({ color: hexColor(th.neon).multiplyScalar(0.75) }),
      neon2: new THREE.MeshBasicMaterial({ color: hexColor(th.glow) }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xe6e9f0, metalness: 1, roughness: 0.15 }),
      ramp: new THREE.MeshPhysicalMaterial({
        color: arcade ? hexColor(th.neon) : 0xcfe0ff,
        roughness: 0.1,
        transparent: true,
        opacity: arcade ? 0.2 : 0.3,
        side: THREE.DoubleSide,
        emissive: hexColor(th.neon),
        emissiveIntensity: arcade ? 0.25 : 0.05,
        depthWrite: false,
      }),
      target: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, emissive: hexColor(th.glow), emissiveIntensity: 0.35 }),
    };
    for (const mat of Object.values(m)) this.track(mat);
    return m;
  }

  private woodTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, '#4a2a14');
    g.addColorStop(0.5, '#5d3519');
    g.addColorStop(1, '#43250f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 512);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = `rgba(${rnd() > 0.5 ? '30,15,5' : '110,70,35'},${0.15 + rnd() * 0.2})`;
      ctx.lineWidth = 1 + rnd() * 2;
      ctx.beginPath();
      const x = rnd() * 256;
      ctx.moveTo(x, 0);
      for (let y = 0; y <= 512; y += 32) ctx.lineTo(x + Math.sin(y * 0.02 + i) * 6, y);
      ctx.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    this.track(t);
    return t;
  }

  // ------------------------------------------------------------------ scene
  private buildScene(): void {
    const e = this.engine;
    const th = e.layout.theme;
    const arcade = this.style === 'arcade';
    const M = this.mats();
    const scene = this.scene;
    scene.background = new THREE.Color(arcade ? 0x030208 : 0x0b0a12);
    scene.add(this.table);
    this.table.rotation.x = SLOPE;

    // environment reflections (chrome ball & rails)
    const pmrem = new THREE.PMREMGenerator(this.gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environment = env;
    scene.environmentIntensity = arcade ? 0.45 : 0.8;
    this.track(env);

    // lights
    scene.add(new THREE.HemisphereLight(arcade ? 0x6a5aa0 : 0xfff4e6, 0x101018, arcade ? 0.3 : 0.45));
    const key = new THREE.DirectionalLight(0xffffff, arcade ? 0.6 : 1.25);
    key.position.set(-6, 40, 18);
    key.target.position.set(0, 0, 0);
    const shadowSize = QUALITY_PRESETS[this.quality].shadows;
    key.castShadow = shadowSize > 0;
    key.shadow.mapSize.set(Math.max(256, shadowSize), Math.max(256, shadowSize));
    const sc = key.shadow.camera;
    sc.left = -16;
    sc.right = 16;
    sc.top = 26;
    sc.bottom = -26;
    sc.near = 10;
    sc.far = 80;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    scene.add(key, key.target);
    if (!arcade) {
      // warm "general illumination" bulbs along the sides
      for (const [x, z] of [
        [-W2 + 1, -10],
        [W2 - 2, -10],
        [-W2 + 1, 8],
        [W2 - 2, 8],
      ]) {
        const l = new THREE.PointLight(0xffd9a0, 6, 16, 2);
        l.position.set(x, 1.6, z);
        this.table.add(l);
      }
    }

    // playfield
    const pfGeo = new THREE.PlaneGeometry(TABLE_W, TABLE_H);
    pfGeo.rotateX(-Math.PI / 2);
    const pfMat = new THREE.MeshPhysicalMaterial({
      // the art carries its own lighting (inserts glow), so it is mostly emissive
      color: arcade ? 0x303030 : 0x9a9a9a,
      map: this.decalTex,
      emissiveMap: this.decalTex,
      emissive: 0xffffff,
      emissiveIntensity: arcade ? 0.95 : 0.7,
      roughness: arcade ? 0.5 : 0.35,
      clearcoat: arcade ? 0 : 1,
      clearcoatRoughness: 0.15,
    });
    this.track(pfGeo, pfMat);
    this.playfield = new THREE.Mesh(pfGeo, pfMat);
    this.playfield.receiveShadow = true;
    this.table.add(this.playfield);

    // cabinet
    const cab = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const g = new THREE.BoxGeometry(w, h, d);
      this.track(g);
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.table.add(mesh);
      return mesh;
    };
    const sideH = 3.2;
    cab(1.4, sideH, TABLE_H + 3, -W2 - 0.7, sideH / 2 - 1.2, 0.5, M.cabinet);
    cab(1.4, sideH, TABLE_H + 3, W2 + 0.7, sideH / 2 - 1.2, 0.5, M.cabinet);
    cab(TABLE_W + 2.8, sideH, 1.4, 0, sideH / 2 - 1.2, -H2 - 0.7, M.cabinet);
    cab(TABLE_W + 2.8, 1.2, TABLE_W + 30, 0, -1.8, 0.5, M.cabinet).scale.set(1, 1, (TABLE_H + 3) / (TABLE_W + 30));
    // front lockdown bar
    const bar = cab(TABLE_W + 2.8, 0.7, 2.2, 0, 0.6, H2 + 1.1, M.cabinet);
    bar.receiveShadow = false;
    const lock = new THREE.CylinderGeometry(0.28, 0.28, TABLE_W + 2.6, 20);
    lock.rotateZ(Math.PI / 2);
    this.track(lock);
    const lockMesh = new THREE.Mesh(lock, M.chrome);
    lockMesh.position.set(0, 1.0, H2 + 1.0);
    this.table.add(lockMesh);
    // side rail caps
    for (const x of [-W2 - 0.7, W2 + 0.7]) {
      const g = new THREE.BoxGeometry(1.5, 0.18, TABLE_H + 3);
      this.track(g);
      const m = new THREE.Mesh(g, arcade ? M.neon : M.chrome);
      m.position.set(x, sideH - 1.2 + 0.09, 0.5);
      this.table.add(m);
    }
    // backboard with the table name
    const bbTex = this.backboardTexture();
    const bbMat = new THREE.MeshStandardMaterial({ map: bbTex, emissiveMap: bbTex, emissive: 0xffffff, emissiveIntensity: 1, roughness: 0.4 });
    this.track(bbMat);
    const bb = cab(TABLE_W + 2.8, 7, 0.8, 0, 3.5 - 1.2, -H2 - 1.8, M.cabinet);
    const faceG = new THREE.PlaneGeometry(TABLE_W + 1.4, 5.8);
    this.track(faceG);
    const face = new THREE.Mesh(faceG, bbMat);
    face.position.set(0, 0, 0.41);
    bb.add(face);

    // rails and guides
    const railGeos: THREE.BufferGeometry[] = [];
    railGeos.push(...railBoxes(e.boundary, true, RAIL_H, 0.3));
    railGeos.push(...railBoxes([v2(PF_RIGHT, SHOOTER.wallTop), v2(PF_RIGHT, BOTTOM)], false, RAIL_H, 0.22));
    const guideGeos: THREE.BufferGeometry[] = [];
    for (const w of [...e.lower.guides, ...e.layout.walls]) guideGeos.push(...railBoxes(w.points, !!w.loop, RAIL_H * 0.85, w.thickness ?? 0.22));
    for (const [a, b] of laneGuides(e.layout)) guideGeos.push(...railBoxes([a, b], false, RAIL_H * 0.7, 0.24));
    const gateGeo = railBoxes([e.gate.a, e.gate.b], false, 0.35, 0.06, 0.55);
    this.addMerged(railGeos, M.rail, true);
    this.addMerged(guideGeos, M.guide, true);
    this.addMerged(gateGeo, M.chrome, false);

    // posts
    const postGeos: THREE.BufferGeometry[] = [];
    const posts = [...e.lower.posts, ...e.layout.posts];
    if (e.preset.centerPost) posts.push({ ...e.lower.centerPost, r: 0.3 });
    for (const p of posts) {
      const g = new THREE.CylinderGeometry(p.r, p.r, 0.9, 20);
      g.translate(p.x - W2, 0.45, p.y - H2);
      postGeos.push(g);
    }
    for (const s of e.lower.slings) {
      for (const c of s.tri) {
        const g = new THREE.CylinderGeometry(0.24, 0.24, 0.85, 16);
        g.translate(c.x - W2, 0.425, c.y - H2);
        postGeos.push(g);
      }
    }
    this.addMerged(postGeos, M.rubber, true);

    // slingshots: plastic body + rubber band
    e.lower.slings.forEach((s) => {
      const body = new THREE.Mesh(extrudePoly(s.tri, 0.75, 0.05), M.plastic);
      this.track(body.geometry);
      body.castShadow = true;
      this.table.add(body);
      const len = Math.hypot(s.kickB.x - s.kickA.x, s.kickB.y - s.kickA.y);
      const g = new THREE.BoxGeometry(len, 0.35, 0.14);
      this.track(g);
      const band = new THREE.Mesh(g, M.rubber);
      const mid = { x: (s.kickA.x + s.kickB.x) / 2 + s.normal.x * 0.12, y: (s.kickA.y + s.kickB.y) / 2 + s.normal.y * 0.12 };
      band.position.copy(to3(mid.x, mid.y, 0.45));
      band.rotation.y = -Math.atan2(s.kickB.y - s.kickA.y, s.kickB.x - s.kickA.x);
      band.userData = { base: band.position.clone() };
      this.table.add(band);
      this.slingBands.push(band);
    });

    // pop bumpers
    e.layout.bumpers.forEach((b) => {
      const group = new THREE.Group();
      group.position.copy(to3(b.x, b.y));
      const base = new THREE.Mesh(new THREE.CylinderGeometry(b.r + 0.22, b.r + 0.3, 0.2, 32), M.dark);
      base.position.y = 0.1;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.82, b.r * 0.9, 0.85, 32), M.chrome);
      body.position.y = 0.6;
      const ringMat = new THREE.MeshStandardMaterial({ color: hexColor(th.glow), emissive: hexColor(th.glow), emissiveIntensity: 0.6, roughness: 0.4 });
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(b.r + 0.08, b.r + 0.08, 0.18, 32), ringMat);
      ring.position.y = 0.35;
      const capMat = new THREE.MeshPhysicalMaterial({
        color: hexColor(th.glow),
        emissive: hexColor(th.glow),
        emissiveIntensity: 0.5,
        roughness: 0.2,
        clearcoat: 1,
        transparent: true,
        opacity: 0.92,
      });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r * 0.92, 0.32, 32), capMat);
      cap.position.y = 1.18;
      const star = new THREE.Mesh(new THREE.CircleGeometry(b.r * 0.45, 5), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      star.rotation.x = -Math.PI / 2;
      star.position.y = 1.345;
      for (const m of [base, body, ring, cap, star]) {
        m.castShadow = m !== star;
        this.track(m.geometry, m.material as THREE.Material);
        group.add(m);
      }
      const light = new THREE.PointLight(hexColor(th.glow), 0, 7, 2);
      light.position.y = 1.6;
      group.add(light);
      this.table.add(group);
      this.bumpers.push({ cap, ring, light });
    });

    // drop targets
    const bank = e.layout.targetBank;
    bank.targets.forEach((t) => {
      const g = new THREE.BoxGeometry(1.2, 0.9, 0.36);
      this.track(g);
      const mesh = new THREE.Mesh(g, M.target.clone());
      this.track(mesh.material as THREE.Material);
      mesh.position.copy(to3(t.x, t.y, 0.45));
      mesh.rotation.y = -bank.angle;
      mesh.castShadow = true;
      this.table.add(mesh);
      this.targets.push(mesh);
    });

    // stand-up targets
    e.standups.forEach((grp) => {
      const meshes: THREE.Mesh[] = [];
      for (const t of grp.targets) {
        const g = new THREE.BoxGeometry(0.88, 0.8, 0.26);
        this.track(g);
        const mat = new THREE.MeshStandardMaterial({ color: hexColor(th.accent), emissive: hexColor(th.accent), emissiveIntensity: 0.15, roughness: 0.4 });
        this.track(mat);
        const mesh = new THREE.Mesh(g, mat);
        mesh.position.copy(to3(t.x, t.y, 0.5));
        mesh.rotation.y = -grp.angle;
        mesh.castShadow = true;
        mesh.userData = { base: mesh.position.clone(), normal: new THREE.Vector3(Math.sin(grp.angle), 0, Math.cos(grp.angle)) };
        this.table.add(mesh);
        meshes.push(mesh);
      }
      this.standups.push(meshes);
    });

    // flippers
    for (const f of e.flippers) {
      const g = f.geom;
      const sx = g.side === 'left' ? 1 : -1;
      const outline = flipperOutline(g.length, g.baseR, g.tipR, sx);
      const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x, -p.y)));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.55, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 16 });
      geo.rotateX(-Math.PI / 2);
      const topShape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x * 0.96, -p.y * 0.7)));
      const topGeo = new THREE.ExtrudeGeometry(topShape, { depth: 0.08, bevelEnabled: false, curveSegments: 16 });
      topGeo.rotateX(-Math.PI / 2);
      topGeo.translate(0, 0.62, 0);
      this.track(geo, topGeo);
      const grp = new THREE.Group();
      const body = new THREE.Mesh(geo, M.flipper);
      body.position.y = 0.05;
      body.castShadow = true;
      const top = new THREE.Mesh(topGeo, M.flipperRubber);
      grp.add(body, top);
      grp.position.copy(to3(g.pivot.x, g.pivot.y));
      this.table.add(grp);
      this.flippers.push(grp);
    }

    // ramps: transparent bed + wire rails, raised along the path
    for (const r of e.rampRails) {
      const fr = lengthFractions(r.center);
      const heights = fr.map(rampHeight);
      this.rampProfiles.push({ center: r.center, heights });
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i < r.center.length; i++) {
        const h = heights[i] + 0.04;
        const L = to3(r.left[i].x, r.left[i].y, h);
        const R = to3(r.right[i].x, r.right[i].y, h);
        pos.push(L.x, L.y, L.z, R.x, R.y, R.z);
        if (i > 0) {
          const a = (i - 1) * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const bed = new THREE.BufferGeometry();
      bed.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      bed.setIndex(idx);
      bed.computeVertexNormals();
      this.track(bed);
      const bedMesh = new THREE.Mesh(bed, M.ramp);
      bedMesh.renderOrder = 2;
      this.table.add(bedMesh);
      for (const rail of [r.left, r.right]) {
        for (const lift of [0.25, 0.6]) {
          const curve = new THREE.CatmullRomCurve3(rail.map((p, i) => to3(p.x, p.y, heights[i] + lift)));
          const tube = new THREE.TubeGeometry(curve, rail.length * 3, 0.06, 6, false);
          this.track(tube);
          const m = new THREE.Mesh(tube, arcade ? M.neon : M.chrome);
          m.castShadow = true;
          this.table.add(m);
        }
      }
      // support posts
      for (let i = 2; i < r.center.length - 2; i += 5) {
        if (heights[i] < 0.6) continue;
        for (const rail of [r.left, r.right]) {
          const g = new THREE.CylinderGeometry(0.05, 0.05, heights[i], 6);
          g.translate(rail[i].x - W2, heights[i] / 2, rail[i].y - H2);
          this.track(g);
          this.table.add(new THREE.Mesh(g, M.chrome));
        }
      }
    }

    // spinners
    for (const sp of e.spinners) {
      const d = sp.def;
      const grp = new THREE.Group();
      grp.position.copy(to3(d.x, d.y));
      grp.rotation.y = -d.angle;
      const postG = new THREE.CylinderGeometry(0.06, 0.06, 1.2, 8);
      this.track(postG);
      for (const k of [-1, 1]) {
        const p = new THREE.Mesh(postG, M.chrome);
        p.position.set((k * d.width) / 2, 0.6, 0);
        grp.add(p);
      }
      const axleG = new THREE.CylinderGeometry(0.035, 0.035, d.width, 8);
      axleG.rotateZ(Math.PI / 2);
      this.track(axleG);
      const axle = new THREE.Mesh(axleG, M.chrome);
      axle.position.y = 1.1;
      grp.add(axle);
      const pivot = new THREE.Group();
      pivot.position.y = 1.1;
      const plateG = new THREE.BoxGeometry(d.width - 0.25, 0.7, 0.04);
      plateG.translate(0, -0.38, 0);
      this.track(plateG);
      const plateMat = new THREE.MeshStandardMaterial({ color: 0xe8ebf2, metalness: 0.85, roughness: 0.25, emissive: hexColor(th.accent), emissiveIntensity: 0 });
      this.track(plateMat);
      const plate = new THREE.Mesh(plateG, plateMat);
      plate.castShadow = true;
      pivot.add(plate);
      grp.add(pivot);
      this.table.add(grp);
      this.spinners.push(pivot);
    }

    // toys
    for (const toy of e.toys) {
      if (toy.def.kind === 'bash') this.toys.push(this.buildDragon(toy.def));
      else if (toy.def.kind === 'captive') {
        const d = toy.def as CaptiveToyDef;
        const mat = new THREE.MeshStandardMaterial({ color: 0xffd48a, metalness: 1, roughness: 0.2 });
        this.track(mat);
        const m = new THREE.Mesh(this.ballGeo, mat);
        m.castShadow = true;
        this.table.add(m);
        // target plate at the top of the channel
        const tg = new THREE.BoxGeometry(1.1, 0.8, 0.2);
        this.track(tg);
        const plate = new THREE.Mesh(tg, M.target);
        plate.position.copy(to3(d.x, d.y - d.travel - 0.62, 0.4));
        this.table.add(plate);
        this.toys.push(m);
      } else if (toy.def.kind === 'vortex') {
        const d = toy.def as VortexToyDef;
        const g = new THREE.TorusGeometry(d.r, 0.07, 8, 48);
        g.rotateX(Math.PI / 2);
        this.track(g);
        const ring = new THREE.Mesh(g, arcade ? M.neon : M.chrome);
        ring.position.copy(to3(d.x, d.y, 0.08));
        this.table.add(ring);
        this.toys.push(null);
      } else this.toys.push(null);
    }

    // apron
    for (const poly of e.lower.apron) {
      const m = new THREE.Mesh(extrudePoly(poly, 0.5), M.apron);
      this.track(m.geometry);
      m.receiveShadow = true;
      this.table.add(m);
    }

    // plunger: tip + rod + knob sticking out of the cabinet
    const plunger = new THREE.Group();
    const tipG = new THREE.BoxGeometry(SHOOTER.plungerHalfW * 2, 0.5, SHOOTER.plungerHalfH * 2);
    const rodG = new THREE.CylinderGeometry(0.12, 0.12, 6, 12);
    rodG.rotateX(Math.PI / 2);
    rodG.translate(0, 0, 3);
    const knobG = new THREE.SphereGeometry(0.55, 20, 14);
    knobG.translate(0, 0, 6.2);
    this.track(tipG, rodG, knobG);
    const tip = new THREE.Mesh(tipG, M.chrome);
    const rod = new THREE.Mesh(rodG, M.chrome);
    const knobMat = new THREE.MeshStandardMaterial({ color: hexColor(th.glow), roughness: 0.3, emissive: hexColor(th.glow), emissiveIntensity: arcade ? 0.5 : 0.15 });
    this.track(knobMat);
    const knob = new THREE.Mesh(knobG, knobMat);
    plunger.add(tip, rod, knob);
    plunger.position.y = 0.4;
    this.table.add(plunger);
    this.plunger = plunger;

    if (arcade && QUALITY_PRESETS[this.quality].bloom > 0) this.setupBloom();
  }

  private addMerged(geos: THREE.BufferGeometry[], mat: THREE.Material, shadows: boolean): void {
    if (!geos.length) return;
    const merged = mergeGeometries(geos.map((g) => g.toNonIndexed()));
    for (const g of geos) g.dispose();
    if (!merged) return;
    this.track(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    this.table.add(mesh);
  }

  private buildDragon(d: BashToyDef): THREE.Object3D {
    const th = this.engine.layout.theme;
    const grp = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: hexColor(th.glow), roughness: 0.45, metalness: 0.2, emissive: hexColor(th.glow), emissiveIntensity: 0.15 });
    const hornMat = new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.5 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfff6a0 });
    const pipMat = new THREE.MeshBasicMaterial({ color: hexColor(th.accent) });
    this.track(bodyMat, hornMat, eyeMat, pipMat);
    const bodyG = new THREE.BoxGeometry(1.9, 1.0, 1.1, 2, 2, 2);
    const hornG = new THREE.ConeGeometry(0.16, 0.7, 10);
    const eyeG = new THREE.SphereGeometry(0.14, 12, 8);
    const pipG = new THREE.SphereGeometry(0.09, 8, 6);
    this.track(bodyG, hornG, eyeG, pipG);
    const body = new THREE.Mesh(bodyG, bodyMat);
    body.position.y = 0.55;
    body.castShadow = true;
    grp.add(body);
    for (const sx of [-1, 1]) {
      const horn = new THREE.Mesh(hornG, hornMat);
      horn.position.set(sx * 0.65, 1.3, -0.1);
      horn.rotation.z = -sx * 0.5;
      grp.add(horn);
      const eye = new THREE.Mesh(eyeG, eyeMat);
      eye.position.set(sx * 0.38, 0.7, 0.56);
      grp.add(eye);
    }
    const pips = new THREE.Group();
    for (let k = 0; k < d.hitsToDefeat; k++) {
      const pip = new THREE.Mesh(pipG, pipMat);
      pip.position.set((k - (d.hitsToDefeat - 1) / 2) * 0.3, 1.2, 0.3);
      pips.add(pip);
    }
    grp.add(pips);
    grp.userData = { bodyMat, pips };
    this.table.add(grp);
    return grp;
  }

  private backboardTexture(): THREE.CanvasTexture {
    const th = this.engine.layout.theme;
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 280;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 280);
    g.addColorStop(0, th.fieldTop);
    g.addColorStop(1, '#000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 280);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = th.glow;
    ctx.shadowBlur = 24;
    ctx.fillStyle = th.accent;
    ctx.font = "900 74px 'Orbitron', sans-serif";
    ctx.fillText('WIZARD PINBALL', 512, 100);
    ctx.shadowColor = th.neon;
    ctx.fillStyle = '#ffffff';
    ctx.font = "700 46px 'Orbitron', sans-serif";
    ctx.fillText(this.engine.layout.name.toUpperCase(), 512, 200);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.track(t);
    return t;
  }

  private setupBloom(): void {
    const composer = new EffectComposer(this.gl);
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.35, 0.78);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  // ------------------------------------------------------------------ camera
  /**
   * Fixed camera at the player's position, looking down the table. On resize only
   * the distance changes, so the whole cabinet always fits and nothing is distorted.
   */
  private fitCamera(): void {
    const cam = this.camera;
    cam.aspect = this.width / Math.max(1, this.height);
    // steeper view on tall (portrait) screens so the table fills them better
    const elev = cam.aspect < 0.8 ? 1.75 : 1.2;
    const dir = new THREE.Vector3(0, elev, 1).normalize();
    this.table.updateMatrixWorld(true);
    const corners: THREE.Vector3[] = [];
    for (const x of [-W2 - 1.5, W2 + 1.5])
      for (const z of [-H2 - 2.3, H2 + 2.4])
        for (const y of [-0.6, z < 0 ? 5.8 : 1.4]) corners.push(this.table.localToWorld(new THREE.Vector3(x, y, z)));
    const target = new THREE.Vector3(0, 0, 1);
    const fits = (dist: number, tgt: THREE.Vector3) => {
      cam.position.copy(tgt).addScaledVector(dir, dist);
      cam.lookAt(tgt);
      cam.updateMatrixWorld(true);
      let minX = 1;
      let maxX = -1;
      let minY = 1;
      let maxY = -1;
      for (const c of corners) {
        const p = c.clone().project(cam);
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      return { ok: minX > -0.98 && maxX < 0.98 && minY > -0.98 && maxY < 0.98, cy: (minY + maxY) / 2 };
    };
    let dist = 60;
    for (let iter = 0; iter < 3; iter++) {
      let lo = 5;
      let hi = 300;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (fits(mid, target).ok) hi = mid;
        else lo = mid;
      }
      dist = hi;
      // centre the cabinet vertically on screen
      const { cy } = fits(dist, target);
      const halfH = dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
      target.addScaledVector(up, cy * halfH);
    }
    fits(dist, target);
    this.camBase.copy(cam.position);
    this.camTarget.copy(target);
  }

  // ------------------------------------------------------------------ public API
  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.width = Math.max(1, Math.round(cssWidth));
    this.height = Math.max(1, Math.round(cssHeight));
    const pr = Math.min(QUALITY_PRESETS[this.quality].maxPixelRatio, Math.max(1, dpr));
    this.gl.setPixelRatio(pr);
    this.gl.setSize(this.width, this.height, false);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(this.width, this.height);
    const bs = QUALITY_PRESETS[this.quality].bloom;
    this.bloom?.resolution.set(this.width * pr * bs, this.height * pr * bs);
    this.camera.updateProjectionMatrix();
    this.fitCamera();
    this.camera.updateProjectionMatrix();
  }

  rebuild(): void {
    this.decal.rebuild();
  }

  /** Map a screen point to table coordinates (for touch controls). */
  screenToTable(clientX: number, clientY: number): Pt | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.playfield, false)[0];
    if (!hit) return null;
    const local = this.table.worldToLocal(hit.point.clone());
    return { x: local.x + W2, y: local.z + H2 };
  }

  draw(): void {
    const e = this.engine;
    const t = e.time;
    const flash = (key: string, decay = 6) => {
      const f = e.flashes[key];
      return f === undefined ? 0 : Math.max(0, Math.exp(-(t - f) * decay));
    };

    // playfield art + lights
    if (this.frameNo++ % QUALITY_PRESETS[this.quality].decalEvery === 0) {
      this.decal.draw();
      this.decalTex.needsUpdate = true;
    }

    // flippers
    e.flippers.forEach((f, i) => (this.flippers[i].rotation.y = -f.body.getAngle()));

    // plunger
    const top = e.plungerTopY();
    this.plunger.position.x = SHOOTER.x - W2;
    this.plunger.position.z = top + SHOOTER.plungerHalfH - H2;

    // bumpers
    e.layout.bumpers.forEach((_, i) => {
      const b = this.bumpers[i];
      const f = flash(`bumper-${i}`, 8);
      const idle = e.phase === 'playing' ? 0.35 + 0.1 * Math.sin(t * 3 + i) : 0.3 + 0.5 * Math.max(0, Math.sin(t * 4 - i));
      (b.cap.material as THREE.MeshPhysicalMaterial).emissiveIntensity = idle + f * 3;
      (b.ring.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5 + f * 2;
      b.ring.position.y = 0.35 - f * 0.18; // skirt snaps down when the bumper fires
      b.light.intensity = f * 18;
    });

    // drop targets sink when hit
    this.targets.forEach((m, i) => {
      const goal = e.targetsDown[i] ? -0.5 : 0.45;
      m.position.y += (goal - m.position.y) * 0.35;
      m.visible = m.position.y > -0.45;
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.3 + flash(`target-${i}`, 5) * 2;
    });

    // stand-ups light and wobble
    this.standups.forEach((grp, gi) =>
      grp.forEach((m, i) => {
        const lit = e.standupLit[gi]?.[i];
        const f = flash(`standup-${gi}-${i}`, 7);
        (m.material as THREE.MeshStandardMaterial).emissiveIntensity = (lit ? 1.1 : 0.12) + f * 2;
        const { base, normal } = m.userData as { base: THREE.Vector3; normal: THREE.Vector3 };
        m.position.copy(base).addScaledVector(normal, -f * 0.12);
      }),
    );

    // sling rubber bands bulge when they kick
    e.lower.slings.forEach((s, i) => {
      const band = this.slingBands[i];
      const f = flash(`sling-${i}`, 10);
      const base = band.userData.base as THREE.Vector3;
      band.position.set(base.x + s.normal.x * f * 0.3, base.y, base.z + s.normal.y * f * 0.3);
    });

    // spinners
    e.spinners.forEach((sp, i) => {
      this.spinners[i].rotation.x = sp.angle;
      const plate = this.spinners[i].children[0] as THREE.Mesh;
      (plate.material as THREE.MeshStandardMaterial).emissiveIntensity = flash(`spinner-${i}`, 5) * 1.5;
    });

    // toys
    e.toys.forEach((toy, i) => {
      const obj = this.toys[i];
      if (!obj || !toy.body) return;
      const p = toy.body.getPosition();
      if (toy.def.kind === 'bash') {
        const f = flash(`toy-${i}`, 6);
        obj.position.copy(to3(p.x + (f > 0.2 ? Math.sin(t * 90) * 0.06 : 0), p.y));
        const { bodyMat, pips } = obj.userData as { bodyMat: THREE.MeshStandardMaterial; pips: THREE.Group };
        bodyMat.emissiveIntensity = 0.15 + f * 2 + flash(`toyDefeat-${i}`, 1.2) * 3;
        const left = (toy.def as BashToyDef).hitsToDefeat - toy.hits;
        pips.children.forEach((pip, k) => (pip.visible = k < left));
      } else if (toy.def.kind === 'captive') {
        obj.position.copy(to3(p.x, p.y, BALL_R));
      }
    });

    // balls
    const live = e.balls.filter((b) => b.alive);
    while (this.balls.length < live.length) {
      const m = new THREE.Mesh(this.ballGeo, this.ballMat);
      m.castShadow = true;
      this.table.add(m);
      this.balls.push(m);
      const ring = new THREE.Mesh(this.ringGeo, this.ringMat);
      ring.rotation.x = Math.PI / 2;
      this.table.add(ring);
      this.ballRings.push(ring);
    }
    const contrast = e.settings.highContrast;
    this.balls.forEach((m, i) => {
      const b = live[i];
      m.visible = !!b;
      this.ballRings[i].visible = !!b && contrast;
      if (!b) return;
      const p = b.body.getPosition();
      const h = b.layer === 'ramp' ? this.rampHeightAt(b.rampIndex, p.x, p.y) : 0;
      m.position.copy(to3(p.x, p.y, BALL_R + h));
      this.ballRings[i].position.copy(m.position);
    });

    // nudge shake
    const st = t - e.shake.t;
    const sk = st < 0.18 && !e.settings.reduceMotion ? Math.sin(st * 90) * (1 - st / 0.18) : 0;
    this.camera.position.set(this.camBase.x - e.shake.x * sk * 3, this.camBase.y, this.camBase.z - e.shake.y * sk * 3);
    this.camera.lookAt(this.camTarget);

    if (this.composer) this.composer.render();
    else this.gl.render(this.scene, this.camera);
  }

  private rampHeightAt(ri: number, x: number, y: number): number {
    const prof = this.rampProfiles[ri];
    if (!prof) return 0;
    let best = 0;
    let bd = Infinity;
    prof.center.forEach((c, i) => {
      const d = (c.x - x) ** 2 + (c.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return prof.heights[best];
  }

  dispose(): void {
    this.composer?.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.scene.clear();
  }
}

function v2(x: number, y: number): Pt {
  return { x, y };
}

/** Flipper outline in local coordinates (pivot at the origin). */
function flipperOutline(L: number, r0: number, r1: number, sx: number): Pt[] {
  const pts: Pt[] = [];
  const ang = Math.asin((r0 - r1) / L);
  const seg = 14;
  // base arc (back side)
  for (let i = 0; i <= seg; i++) {
    const a = Math.PI / 2 + ang + (i / seg) * (Math.PI - 2 * ang);
    pts.push({ x: sx * Math.cos(a) * r0, y: Math.sin(a) * r0 });
  }
  // tip arc
  for (let i = 0; i <= seg; i++) {
    const a = -Math.PI / 2 - ang + (i / seg) * (Math.PI + 2 * ang);
    pts.push({ x: sx * (L + Math.cos(a) * r1), y: Math.sin(a) * r1 });
  }
  return sx > 0 ? pts : pts.reverse();
}
