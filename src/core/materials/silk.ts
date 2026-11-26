import type {
  MaterialEngine,
  MaterialFrame,
  MaterialInteraction,
  MaterialOptions,
} from './types';

/**
 * Suspended silk scarf: a fixed-topology triangulated cloth strip solved with
 * position-based dynamics (distance, shear and bending constraints), gravity,
 * per-triangle aerodynamic wind, local grabbing and localized gusts.
 *
 * The starting composition is physical: the flat strip is hung from a few
 * uneven anchors that are carried to their final places while the cloth
 * settles under gravity, so swags, folds and the loose tail are simulated,
 * not modelled. Pinned vertices then stay exactly fixed.
 */

/** Hard cap on cloth vertices regardless of the supplied budget. */
export const SILK_MAX_POINTS = 1600;
/** Smallest grid: columns run along the scarf, rows across it. */
export const SILK_MIN_COLUMNS = 16;
export const SILK_MIN_ROWS = 6;
const DEFAULT_POINTS = 1024;

/** Stage bounds the cloth is clamped into. */
export const SILK_BOUNDS = {
  min: [-2, -1.4, -2],
  max: [2, 2.2, 2],
} as const;

/** Largest host step accepted; longer frames are truncated. */
export const SILK_MAX_DT = 1 / 30;
const SUBSTEP = 1 / 120;
const MAX_SUBSTEPS = 4;
const ITERATIONS = 8;

/** Rest size of the scarf strip in world units. */
export const SILK_LENGTH = 5.4;
export const SILK_WIDTH = 1.45;
/** The flat strip starts slightly gathered so it fits inside the stage. */
const START_GATHER = 0.7;
const START_TOP = 2.05;
const TOTAL_MASS = 0.3;
const GRAVITY = -9.81;
const AERO = 0.11;
/** Peak ambient breeze speed before gusts, world units per second. */
const WIND_SPEED = 1.1;
const WIND_RAMP = 2;
const DAMPING = 0.55;
const SETTLE_DAMPING = 3;
const MAX_SPEED = 10;
/** Substeps used to carry the anchors into place, then to let folds rest. */
const DRAPE_STEPS = 150;
const PRESETTLE_STEPS = 270;

const STIFF_STRUCTURAL = 1;
const STIFF_SHEAR = 0.5;
const STIFF_BEND = 0.04;
/** Long-range attachment slack, relative to the flat distance to a pin. */
const TETHER_SLACK = 1.03;

/**
 * Anchors in material coordinates (u along the scarf, v across it, both 0..1)
 * with their world targets. `v1`/`target1` describe a gathered anchor: every
 * vertex of that column from v to v1 is pinned along the target segment.
 */
export interface SilkAnchor {
  readonly u: number;
  readonly v: number;
  readonly target: readonly [number, number, number];
  readonly v1?: number;
  readonly target1?: readonly [number, number, number];
}

export const SILK_ANCHORS: readonly SilkAnchor[] = [
  // Left end, gathered through its whole width into a tight knot.
  {
    u: 0,
    v: 0,
    target: [-1.32, 1.98, -0.12],
    v1: 1,
    target1: [-1.16, 1.74, 0.1],
  },
  // A single pinch a little off the centre line: folds radiate from it.
  { u: 0.3, v: 0.35, target: [-0.25, 1.45, 0.35] },
  // A high edge anchor; beyond it the long tail hangs loose in the wind.
  { u: 0.58, v: 0, target: [0.85, 1.95, -0.2] },
];

const LILAC: readonly [number, number, number] = [0.64, 0.5, 0.92];
const BLUE: readonly [number, number, number] = [0.34, 0.48, 0.9];
const SHEEN: readonly [number, number, number] = [0.82, 0.86, 1];

export interface SilkEngine extends MaterialEngine {
  readonly id: 'silk';
  /** Vertices along the scarf. Vertex index = row * columns + column. */
  readonly columns: number;
  /** Vertices across the scarf. */
  readonly rows: number;
  /** 1 for pinned vertices, 0 for free vertices. Read-only view. */
  readonly pinned: Uint8Array;
  /** Number of vertices held by the current grab, 0 when released. */
  readonly grabbedCount: number;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function length3(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

function addTo(
  target: Float64Array,
  at: number,
  x: number,
  y: number,
  z: number,
): void {
  target[at] = target[at]! + x;
  target[at + 1] = target[at + 1]! + y;
  target[at + 2] = target[at + 2]! + z;
}

function readVec(value: unknown): [number, number, number] | undefined {
  if (!Array.isArray(value) || value.length < 3) return undefined;
  const [x, y, z] = value as unknown[];
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof z !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z)
  )
    return undefined;
  return [x, y, z];
}

/** Grid chosen from the budget: near-square cells over the long strip. */
export function gridForBudget(budget: unknown): {
  columns: number;
  rows: number;
} {
  const b = Math.floor(finiteOr(budget, DEFAULT_POINTS));
  const n = clamp(b, SILK_MIN_COLUMNS * SILK_MIN_ROWS, SILK_MAX_POINTS);
  const rows = Math.max(
    SILK_MIN_ROWS,
    Math.floor(Math.sqrt((n * SILK_WIDTH) / SILK_LENGTH)),
  );
  const columns = Math.max(SILK_MIN_COLUMNS, Math.floor(n / rows));
  return { columns, rows };
}

/** Vertex index nearest to material coordinates (u, v) on a grid. */
export function silkVertexAt(
  columns: number,
  rows: number,
  u: number,
  v: number,
): number {
  const c = clamp(Math.round(u * (columns - 1)), 0, columns - 1);
  const r = clamp(Math.round(v * (rows - 1)), 0, rows - 1);
  return r * columns + c;
}

export function createSilk(options: MaterialOptions): SilkEngine {
  const opts: Partial<MaterialOptions> =
    typeof options === 'object' && options !== null ? options : {};
  const seed = Math.trunc(finiteOr(opts.seed, 0)) >>> 0;
  const { columns: cols, rows } = gridForBudget(opts.budget);
  const count = cols * rows;
  const dx = SILK_LENGTH / (cols - 1);
  const dy = SILK_WIDTH / (rows - 1);
  const invMassFree = count / TOTAL_MASS;

  // Owned state.
  const pos = new Float64Array(count * 3);
  const prev = new Float64Array(count * 3);
  const vel = new Float64Array(count * 3);
  const accel = new Float64Array(count * 3);
  const impulse = new Float64Array(count * 3);
  const normals = new Float64Array(count * 3);
  const initial = new Float64Array(count * 3);
  /** Current pin positions; final anchor targets once draping is done. */
  const pinAt = new Float64Array(count * 3);
  const pinFrom = new Float64Array(count * 3);
  const pinTo = new Float64Array(count * 3);
  const invMass = new Float64Array(count);
  const pinned = new Uint8Array(count);

  const grabIndex = new Int32Array(count);
  const grabWeight = new Float64Array(count);
  const grabOffset = new Float64Array(count * 3);
  let grabCount = 0;
  let grabStiffness = 1;
  const grabTarget = [0, 0, 0];
  const grabPick = [0, 0, 0];

  let time = 0;
  let gustLevel = 0;
  let damping = DAMPING;
  let windOn = 1;

  // Frame buffers.
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);

  // Topology.
  let t = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      if ((r + c) % 2 === 0) {
        indices.set([a, d, b, b, d, e], t);
      } else {
        indices.set([a, d, e, a, e, b], t);
      }
      t += 6;
    }
  }

  const constraintCount =
    rows * (cols - 1) +
    (rows - 1) * cols +
    2 * (rows - 1) * (cols - 1) +
    rows * (cols - 2) +
    (rows - 2) * cols;
  const ca = new Uint32Array(constraintCount);
  const cb = new Uint32Array(constraintCount);
  const crest = new Float64Array(constraintCount);
  const ck = new Float64Array(constraintCount);
  let k = 0;
  const perIteration = (stiff: number): number =>
    1 - Math.pow(1 - stiff, 1 / ITERATIONS);
  const addConstraint = (a: number, b: number, rest: number, s: number) => {
    ca[k] = a;
    cb[k] = b;
    crest[k] = rest;
    ck[k] = perIteration(s);
    k++;
  };
  const diag = Math.sqrt(dx * dx + dy * dy);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols - 1; c++)
      addConstraint(r * cols + c, r * cols + c + 1, dx, STIFF_STRUCTURAL);
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cols; c++)
      addConstraint(r * cols + c, (r + 1) * cols + c, dy, STIFF_STRUCTURAL);
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      addConstraint(a, a + cols + 1, diag, STIFF_SHEAR);
      addConstraint(a + 1, a + cols, diag, STIFF_SHEAR);
    }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols - 2; c++)
      addConstraint(r * cols + c, r * cols + c + 2, 2 * dx, STIFF_BEND);
  for (let r = 0; r < rows - 2; r++)
    for (let c = 0; c < cols; c++)
      addConstraint(r * cols + c, (r + 2) * cols + c, 2 * dy, STIFF_BEND);

  // Seeded wind phases and start ripples so different seeds differ.
  const rand = mulberry32(seed ^ 0x51a7c10d);
  const phaseA = rand() * Math.PI * 2;
  const phaseB = rand() * Math.PI * 2;
  const phaseC = rand() * Math.PI * 2;

  // The flat strip hangs in a vertical plane with a faint seeded ripple.
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i3 = (r * cols + c) * 3;
      const x = (-SILK_LENGTH / 2 + c * dx) * START_GATHER;
      initial[i3] = x;
      initial[i3 + 1] = START_TOP - r * dy;
      initial[i3 + 2] =
        0.03 * Math.sin(x * 6.5 + phaseC) + (rand() - 0.5) * 0.01;
    }
  }

  // Anchors: pinned vertices remember where they start and where they go.
  for (const anchor of SILK_ANCHORS) {
    const v1 = anchor.v1 ?? anchor.v;
    const to1 = anchor.target1 ?? anchor.target;
    const first = silkVertexAt(cols, rows, anchor.u, anchor.v);
    const last = silkVertexAt(cols, rows, anchor.u, v1);
    const r0 = Math.floor(first / cols);
    const r1 = Math.floor(last / cols);
    for (let r = r0; r <= r1; r++) {
      const i = r * cols + (first % cols);
      const f = r1 > r0 ? (r - r0) / (r1 - r0) : 0;
      pinned[i] = 1;
      for (let axis = 0; axis < 3; axis++) {
        pinFrom[i * 3 + axis] = initial[i * 3 + axis]!;
        pinTo[i * 3 + axis] =
          anchor.target[axis]! + (to1[axis]! - anchor.target[axis]!) * f;
      }
    }
  }
  for (let i = 0; i < count; i++) invMass[i] = pinned[i] ? 0 : invMassFree;
  pinAt.set(pinFrom);

  // Long-range attachments (Kim et al. 2012): each free vertex may not move
  // farther from its nearest pin than their distance across the flat strip.
  // This stops a hanging sheet from stretching where few PBD iterations
  // cannot carry the load, and never pulls the cloth toward a pin.
  const tetherPin = new Int32Array(count).fill(-1);
  const tetherRest = new Float64Array(count);
  {
    const pinList: number[] = [];
    for (let i = 0; i < count; i++) if (pinned[i]) pinList.push(i);
    for (let i = 0; i < count; i++) {
      if (pinned[i]) continue;
      const ci = i % cols;
      const ri = Math.floor(i / cols);
      let best = -1;
      let bestD = Infinity;
      for (const p of pinList) {
        const d = Math.hypot(
          (ci - (p % cols)) * dx,
          (ri - Math.floor(p / cols)) * dy,
        );
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      tetherPin[i] = best;
      tetherRest[i] = bestD * TETHER_SLACK;
    }
  }
  for (let i = 0; i < count; i++) radii[i] = Math.min(dx, dy) * 0.5;

  // Ambient breeze: a smooth travelling field in simulation time, mostly
  // toward the viewer and across the stage. Only faces turned into the
  // relative flow feel it, so the loose tail and hems catch it most.
  const windAt = (x: number, y: number, out: number[]) => {
    const m =
      0.6 +
      0.4 *
        Math.sin(1.1 * x - 1.3 * time + phaseA) *
        Math.sin(0.9 * y + 0.7 * time + phaseB);
    // The breeze picks up over the first seconds after (re)start.
    const ramp = windOn * Math.min(1, time / WIND_RAMP);
    const g = (1 + gustLevel) * WIND_SPEED * m * ramp;
    out[0] = 0.45 * g;
    out[1] = 0.12 * g * Math.sin(0.6 * time + phaseC);
    out[2] = g;
  };
  const wind = [0, 0, 0];

  const applyAero = () => {
    accel.fill(0);
    for (let tri = 0; tri < indices.length; tri += 3) {
      const a = indices[tri]! * 3;
      const b = indices[tri + 1]! * 3;
      const c = indices[tri + 2]! * 3;
      const e1x = pos[b]! - pos[a]!;
      const e1y = pos[b + 1]! - pos[a + 1]!;
      const e1z = pos[b + 2]! - pos[a + 2]!;
      const e2x = pos[c]! - pos[a]!;
      const e2y = pos[c + 1]! - pos[a + 1]!;
      const e2z = pos[c + 2]! - pos[a + 2]!;
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const len = length3(nx, ny, nz);
      if (!(len > 1e-12)) continue;
      const area = len * 0.5;
      nx /= len;
      ny /= len;
      nz /= len;
      const cx = (pos[a]! + pos[b]! + pos[c]!) / 3;
      const cy = (pos[a + 1]! + pos[b + 1]! + pos[c + 1]!) / 3;
      windAt(cx, cy, wind);
      const rvx = wind[0]! - (vel[a]! + vel[b]! + vel[c]!) / 3;
      const rvy = wind[1]! - (vel[a + 1]! + vel[b + 1]! + vel[c + 1]!) / 3;
      const rvz = wind[2]! - (vel[a + 2]! + vel[b + 2]! + vel[c + 2]!) / 3;
      const dot = rvx * nx + rvy * ny + rvz * nz;
      const f = (AERO * dot * area) / 3;
      addTo(accel, a, f * nx, f * ny, f * nz);
      addTo(accel, b, f * nx, f * ny, f * nz);
      addTo(accel, c, f * nx, f * ny, f * nz);
    }
  };

  const clampToStage = (i: number) => {
    for (let axis = 0; axis < 3; axis++) {
      const j = i * 3 + axis;
      const v = pos[j]!;
      pos[j] = Number.isFinite(v)
        ? clamp(v, SILK_BOUNDS.min[axis]!, SILK_BOUNDS.max[axis]!)
        : initial[j]!;
    }
  };

  const solveConstraints = () => {
    for (let n = 0; n < constraintCount; n++) {
      const a = ca[n]!;
      const b = cb[n]!;
      const wa = invMass[a]!;
      const wb = invMass[b]!;
      const w = wa + wb;
      if (w === 0) continue;
      const a3 = a * 3;
      const b3 = b * 3;
      const ddx = pos[b3]! - pos[a3]!;
      const ddy = pos[b3 + 1]! - pos[a3 + 1]!;
      const ddz = pos[b3 + 2]! - pos[a3 + 2]!;
      const len = length3(ddx, ddy, ddz);
      if (!(len > 1e-9)) continue;
      const s = (((len - crest[n]!) / len) * ck[n]!) / w;
      pos[a3] = pos[a3]! + wa * s * ddx;
      pos[a3 + 1] = pos[a3 + 1]! + wa * s * ddy;
      pos[a3 + 2] = pos[a3 + 2]! + wa * s * ddz;
      pos[b3] = pos[b3]! - wb * s * ddx;
      pos[b3 + 1] = pos[b3 + 1]! - wb * s * ddy;
      pos[b3 + 2] = pos[b3 + 2]! - wb * s * ddz;
    }
  };

  const solveTethers = () => {
    for (let i = 0; i < count; i++) {
      const p = tetherPin[i]!;
      if (p < 0) continue;
      const i3 = i * 3;
      const p3 = p * 3;
      const ddx = pos[i3]! - pos[p3]!;
      const ddy = pos[i3 + 1]! - pos[p3 + 1]!;
      const ddz = pos[i3 + 2]! - pos[p3 + 2]!;
      const len = length3(ddx, ddy, ddz);
      const rest = tetherRest[i]!;
      if (!(len > rest)) continue;
      const s = rest / len;
      pos[i3] = pos[p3]! + ddx * s;
      pos[i3 + 1] = pos[p3 + 1]! + ddy * s;
      pos[i3 + 2] = pos[p3 + 2]! + ddz * s;
    }
  };

  const solveGrab = (final: boolean) => {
    for (let g = 0; g < grabCount; g++) {
      const i = grabIndex[g]! * 3;
      const w = grabWeight[g]! * (final ? 1 : grabStiffness);
      for (let axis = 0; axis < 3; axis++) {
        const target = grabTarget[axis]! + grabOffset[g * 3 + axis]!;
        pos[i + axis] = pos[i + axis]! + (target - pos[i + axis]!) * w;
      }
    }
  };

  const substep = (h: number) => {
    time += h;
    gustLevel *= Math.exp(-1.2 * h);
    applyAero();
    const damp = Math.exp(-damping * h);
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      prev[i3] = pos[i3]!;
      prev[i3 + 1] = pos[i3 + 1]!;
      prev[i3 + 2] = pos[i3 + 2]!;
      if (pinned[i]) {
        vel[i3] = vel[i3 + 1] = vel[i3 + 2] = 0;
        continue;
      }
      const im = invMass[i]!;
      vel[i3] = (vel[i3]! + accel[i3]! * im * h + impulse[i3]!) * damp;
      vel[i3 + 1] =
        (vel[i3 + 1]! +
          (GRAVITY + accel[i3 + 1]! * im) * h +
          impulse[i3 + 1]!) *
        damp;
      vel[i3 + 2] =
        (vel[i3 + 2]! + accel[i3 + 2]! * im * h + impulse[i3 + 2]!) * damp;
      pos[i3] = pos[i3]! + vel[i3]! * h;
      pos[i3 + 1] = pos[i3 + 1]! + vel[i3 + 1]! * h;
      pos[i3 + 2] = pos[i3 + 2]! + vel[i3 + 2]! * h;
    }
    impulse.fill(0);
    for (let it = 0; it < ITERATIONS; it++) {
      solveConstraints();
      solveTethers();
      solveGrab(it === ITERATIONS - 1);
    }
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      if (pinned[i]) {
        pos[i3] = pinAt[i3]!;
        pos[i3 + 1] = pinAt[i3 + 1]!;
        pos[i3 + 2] = pinAt[i3 + 2]!;
        continue;
      }
      clampToStage(i);
      let vx = (pos[i3]! - prev[i3]!) / h;
      let vy = (pos[i3 + 1]! - prev[i3 + 1]!) / h;
      let vz = (pos[i3 + 2]! - prev[i3 + 2]!) / h;
      const speed = length3(vx, vy, vz);
      if (!Number.isFinite(speed)) {
        vx = vy = vz = 0;
      } else if (speed > MAX_SPEED) {
        const s = MAX_SPEED / speed;
        vx *= s;
        vy *= s;
        vz *= s;
      }
      vel[i3] = vx;
      vel[i3 + 1] = vy;
      vel[i3 + 2] = vz;
    }
  };

  const writeFrame = () => {
    normals.fill(0);
    for (let tri = 0; tri < indices.length; tri += 3) {
      const a = indices[tri]! * 3;
      const b = indices[tri + 1]! * 3;
      const c = indices[tri + 2]! * 3;
      const e1x = pos[b]! - pos[a]!;
      const e1y = pos[b + 1]! - pos[a + 1]!;
      const e1z = pos[b + 2]! - pos[a + 2]!;
      const e2x = pos[c]! - pos[a]!;
      const e2y = pos[c + 1]! - pos[a + 1]!;
      const e2z = pos[c + 2]! - pos[a + 2]!;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      addTo(normals, a, nx, ny, nz);
      addTo(normals, b, nx, ny, nz);
      addTo(normals, c, nx, ny, nz);
    }
    for (let r = 0; r < rows; r++) {
      const across = r / (rows - 1);
      for (let c = 0; c < cols; c++) {
        // Ombre along the scarf, slightly deeper toward the lower hem.
        const shade = clamp((c / (cols - 1)) * 0.8 + across * 0.25, 0, 1);
        const i3 = (r * cols + c) * 3;
        positions[i3] = pos[i3]!;
        positions[i3 + 1] = pos[i3 + 1]!;
        positions[i3 + 2] = pos[i3 + 2]!;
        const nl = length3(normals[i3]!, normals[i3 + 1]!, normals[i3 + 2]!);
        // Shot-silk tint: faces turned toward the viewer catch a cool sheen.
        const facing = nl > 1e-12 ? Math.abs(normals[i3 + 2]! / nl) : 1;
        const sheen = 0.28 * Math.pow(facing, 6);
        for (let ch = 0; ch < 3; ch++) {
          const base = LILAC[ch]! + (BLUE[ch]! - LILAC[ch]!) * shade;
          colors[i3 + ch] = base + (SHEEN[ch]! - base) * sheen;
        }
      }
    }
  };

  const release = () => {
    grabCount = 0;
  };

  const startGrab = (
    point: readonly number[],
    radius: number,
    strength: number,
  ) => {
    release();
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < count; i++) {
      if (pinned[i]) continue;
      const d = length3(
        pos[i * 3]! - point[0]!,
        pos[i * 3 + 1]! - point[1]!,
        pos[i * 3 + 2]! - point[2]!,
      );
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    if (best < 0 || bestDist > radius + 0.6) return;
    for (let axis = 0; axis < 3; axis++) grabPick[axis] = pos[best * 3 + axis]!;
    for (let axis = 0; axis < 3; axis++)
      grabTarget[axis] = clamp(
        grabPick[axis]!,
        SILK_BOUNDS.min[axis]!,
        SILK_BOUNDS.max[axis]!,
      );
    for (let i = 0; i < count; i++) {
      if (pinned[i]) continue;
      const ox = pos[i * 3]! - grabPick[0]!;
      const oy = pos[i * 3 + 1]! - grabPick[1]!;
      const oz = pos[i * 3 + 2]! - grabPick[2]!;
      const d = length3(ox, oy, oz);
      if (d > radius) continue;
      const fall = 1 - d / radius;
      grabIndex[grabCount] = i;
      grabWeight[grabCount] = i === best ? 1 : fall * fall;
      grabOffset[grabCount * 3] = ox;
      grabOffset[grabCount * 3 + 1] = oy;
      grabOffset[grabCount * 3 + 2] = oz;
      grabCount++;
    }
    grabStiffness = 0.25 + 0.75 * clamp(strength, 0, 1);
    // Point minus pick is remembered so the patch does not jump on move.
    grabPick[0] = grabTarget[0]! - point[0]!;
    grabPick[1] = grabTarget[1]! - point[1]!;
    grabPick[2] = grabTarget[2]! - point[2]!;
  };

  const moveGrab = (
    point: readonly number[] | undefined,
    delta: readonly number[] | undefined,
  ) => {
    if (grabCount === 0) return;
    for (let axis = 0; axis < 3; axis++) {
      const next = point
        ? point[axis]! + grabPick[axis]!
        : grabTarget[axis]! + (delta ? delta[axis]! : 0);
      grabTarget[axis] = clamp(
        next,
        SILK_BOUNDS.min[axis]!,
        SILK_BOUNDS.max[axis]!,
      );
    }
  };

  const gust = (
    point: readonly number[],
    delta: readonly number[] | undefined,
    radius: number,
    strength: number,
  ) => {
    let gx = 0;
    let gy = 0;
    let gz = -1;
    if (delta) {
      const l = length3(delta[0]!, delta[1]!, delta[2]!);
      if (l > 1e-6) {
        gx = delta[0]! / l;
        gy = delta[1]! / l;
        gz = delta[2]! / l;
      }
    }
    const s = clamp(strength, 0, 2);
    const reach = radius * 1.6;
    for (let i = 0; i < count; i++) {
      if (pinned[i]) continue;
      const d = length3(
        pos[i * 3]! - point[0]!,
        pos[i * 3 + 1]! - point[1]!,
        pos[i * 3 + 2]! - point[2]!,
      );
      if (d >= reach) continue;
      const fall = 1 - d / reach;
      const dv = 3.2 * s * fall;
      impulse[i * 3] = impulse[i * 3]! + gx * dv;
      impulse[i * 3 + 1] = impulse[i * 3 + 1]! + gy * dv;
      impulse[i * 3 + 2] = impulse[i * 3 + 2]! + gz * dv;
    }
    gustLevel = Math.min(2, gustLevel + 0.5 * s);
  };

  const interact = (input: MaterialInteraction | undefined) => {
    if (typeof input !== 'object' || input === null) return;
    const mode: unknown = input.mode;
    const phase: unknown = input.phase;
    const point = readVec(input.point);
    const delta = readVec(input.delta);
    const radius = clamp(finiteOr(input.radius, 0.35), 0.08, 1);
    const strength = finiteOr(input.strength, 1);
    if (mode === 'primary') {
      if (phase === 'start') {
        if (point) startGrab(point, radius, strength);
      } else if (phase === 'move') {
        moveGrab(point, delta);
      } else if (phase === 'end') {
        release();
      }
    } else if (mode === 'secondary') {
      if ((phase === 'start' || phase === 'move') && point)
        gust(point, delta, radius, strength);
    }
  };

  const restore = () => {
    pos.set(initial);
    prev.set(initial);
    vel.fill(0);
    accel.fill(0);
    impulse.fill(0);
    release();
    time = 0;
    gustLevel = 0;
    writeFrame();
  };

  // Drape once at construction: the flat strip hangs from its anchors at
  // their start positions; the anchors are carried to their targets while
  // gravity and the constraints form the swags, then the folds come to rest
  // in still air. The settled state is the reproducible reset snapshot.
  restore();
  damping = SETTLE_DAMPING;
  windOn = 0;
  for (let n = 0; n < PRESETTLE_STEPS; n++) {
    const f = Math.min(1, n / DRAPE_STEPS);
    const ease = f * f * (3 - 2 * f);
    for (let i = 0; i < count; i++) {
      if (!pinned[i]) continue;
      for (let axis = 0; axis < 3; axis++) {
        const j = i * 3 + axis;
        pinAt[j] = pinFrom[j]! + (pinTo[j]! - pinFrom[j]!) * ease;
      }
    }
    substep(SUBSTEP);
  }
  pinAt.set(pinTo);
  for (let i = 0; i < count; i++) {
    if (!pinned[i]) continue;
    for (let axis = 0; axis < 3; axis++)
      pos[i * 3 + axis] = pinTo[i * 3 + axis]!;
  }
  damping = DAMPING;
  windOn = 1;
  initial.set(pos);
  restore();

  const frame: MaterialFrame = {
    positions,
    colors,
    radii,
    count,
    style: 'surface',
    indices,
    roughness: 0.28,
    metalness: 0,
    transmission: 0.06,
    opacity: 0.97,
  };

  return {
    id: 'silk',
    frame,
    columns: cols,
    rows,
    pinned,
    get grabbedCount() {
      return grabCount;
    },
    step(dt: number, interaction?: MaterialInteraction) {
      interact(interaction);
      const d =
        typeof dt === 'number' && Number.isFinite(dt) && dt > 0
          ? Math.min(dt, SILK_MAX_DT)
          : 0;
      if (d > 0) {
        const steps = Math.min(
          MAX_SUBSTEPS,
          Math.max(1, Math.ceil(d / SUBSTEP - 1e-9)),
        );
        const h = d / steps;
        for (let n = 0; n < steps; n++) substep(h);
      }
      writeFrame();
    },
    reset() {
      restore();
    },
  };
}
