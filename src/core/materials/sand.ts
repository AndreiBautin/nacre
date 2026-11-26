import type {
  MaterialEngine,
  MaterialFrame,
  MaterialInteraction,
  MaterialOptions,
} from './types';

/**
 * Sand: thousands of individual spherical grains solved with position-based
 * granular contacts (Macklin et al. 2014 style). Every grain collides with its
 * neighbours through a dense uniform grid, contacts carry static and kinetic
 * Coulomb friction, and a height-dependent mass scale (shock propagation)
 * lets stacks hold an angle of repose with few solver iterations. There is no
 * heightfield and no procedural mound: piles, slides and grooves are emergent.
 *
 * A tail of the grain pool starts inactive (radius 0) as a pour reservoir.
 * When it is exhausted, pouring recycles resting grains from the outer rim of
 * the tray so the stream never allocates.
 */

/** Hard cap on grains regardless of the supplied budget. */
export const SAND_MAX_GRAINS = 8192;
export const SAND_MIN_GRAINS = 256;
const DEFAULT_GRAINS = 4096;

/** Tray bounds; the floor is the min y. */
export const SAND_BOUNDS = {
  min: [-2.4, -1.2, -2.4],
  max: [2.4, 2.6, 2.4],
} as const;

/** Largest host step accepted; longer frames are truncated. */
export const SAND_MAX_DT = 1 / 30;
const SUBSTEP = 1 / 120;
const MAX_SUBSTEPS = 4;
const ITERATIONS = 3;

/**
 * Mean grain radius in world units at the full 8192-grain cap. Smaller
 * budgets use proportionally larger grains (see sandGrainRadius) so the
 * physical volume of sand on the stage stays useful instead of the whole
 * dune shrinking with the point count. Individual grains vary by +-15 %.
 */
export const SAND_GRAIN_RADIUS = 0.034;
/** Largest mean grain radius used at tiny budgets. */
export const SAND_MAX_GRAIN_RADIUS = 0.09;
const RADIUS_JITTER = 0.15;

const GRAVITY = -9.81;
const MU_STATIC = 0.95;
const MU_KINETIC = 0.7;
const FLOOR_MU_STATIC = 0.85;
const FLOOR_MU_KINETIC = 0.6;
const DAMPING = 0.6;
const MAX_SPEED = 8;
const SLEEP_SPEED = 0.05;
/**
 * Positional sleeping (Macklin et al. 2014, sec. 4.5): a grain whose substep
 * displacement is below this speed returns to its previous position. Without
 * it, unconverged Gauss-Seidel residuals let a resting pile creep outward
 * indefinitely. Free fall from rest (g * h = 0.08 units/s per substep) and
 * slopes well above repose still move.
 */
const REST_SPEED = 0.02;
/**
 * Shock propagation: lower grains are heavier, exp(-k * height), with k per
 * mean grain radius so the mass ratio per layer is the same at every budget
 * (deep small-grain piles otherwise slump under unconverged contacts).
 */
const MASS_SCALE_PER_RADIUS = 0.24;
const INITIAL_FRACTION = 0.8;
const PRESETTLE_STEPS = 40;

/**
 * Grains emitted per second at strength 1 while pouring, for the reference
 * grain size. Larger budget-scaled grains pour fewer per second so the
 * volume flux of the stream stays the same at every budget.
 */
const POUR_RATE = 900;
const POUR_HEIGHT = 0.55;
const MAX_EMIT_PER_STEP = 64;
const RECYCLE_RIM = 1.85;
const RECYCLE_SCAN = 384;
/** Primary drags faster than this (units/s) rake instead of pour. */
const RAKE_SPEED = 0.6;
/** Extra reach when listing contact candidates once per substep. */
const PAIR_MARGIN_SCALE = 0.25;
/** Pair list capacity per grain; dense packing needs about six. */
const PAIRS_PER_GRAIN = 12;

const SAND_BASE: readonly [number, number, number] = [0.84, 0.72, 0.53];
const SAND_DARK: readonly [number, number, number] = [0.5, 0.4, 0.31];
const SAND_QUARTZ: readonly [number, number, number] = [0.93, 0.88, 0.78];

export interface SandEngine extends MaterialEngine {
  readonly id: 'sand';
  /** Total grain slots, active or in the reservoir. */
  readonly capacity: number;
  /** Grains currently simulated and drawn. */
  readonly activeCount: number;
  /** 1 for simulated grains, 0 for reservoir grains. Read-only view. */
  readonly active: Uint8Array;
  /** Mean grain radius for this budget, in world units. */
  readonly grainRadius: number;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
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

interface ParsedInput {
  px: number;
  py: number;
  pz: number;
  dx: number;
  dy: number;
  dz: number;
  radius: number;
  strength: number;
  primary: boolean;
  phase: 'start' | 'move' | 'end';
}

/** Validates an untrusted interaction; returns false when unusable. */
function parseInteraction(value: unknown, out: ParsedInput): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<Record<keyof MaterialInteraction, unknown>>;
  if (v.mode !== 'primary' && v.mode !== 'secondary') return false;
  if (v.phase !== 'start' && v.phase !== 'move' && v.phase !== 'end')
    return false;
  const point = readVec(v.point);
  if (!point) return false;
  const delta = readVec(v.delta) ?? [0, 0, 0];
  out.px = clamp(point[0], SAND_BOUNDS.min[0], SAND_BOUNDS.max[0]);
  out.py = clamp(point[1], SAND_BOUNDS.min[1], SAND_BOUNDS.max[1]);
  out.pz = clamp(point[2], SAND_BOUNDS.min[2], SAND_BOUNDS.max[2]);
  out.radius = clamp(finiteOr(v.radius, 0.3), 0.05, 1.2);
  out.strength = clamp(finiteOr(v.strength, 1), 0, 3);
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  const scale = len > out.radius ? out.radius / len : 1;
  out.dx = delta[0] * scale;
  out.dy = delta[1] * scale;
  out.dz = delta[2] * scale;
  out.primary = v.mode === 'primary';
  out.phase = v.phase;
  return true;
}

export function grainsForBudget(budget: unknown): number {
  const b = Math.floor(finiteOr(budget, DEFAULT_GRAINS));
  return clamp(b, SAND_MIN_GRAINS, SAND_MAX_GRAINS);
}

/**
 * Mean grain radius for a grain count: constant total grain volume, so
 * radius scales with cbrt(cap / count), clamped for tiny budgets.
 */
export function sandGrainRadius(budget: unknown): number {
  const n = grainsForBudget(budget);
  return Math.min(
    SAND_MAX_GRAIN_RADIUS,
    SAND_GRAIN_RADIUS * Math.cbrt(SAND_MAX_GRAINS / n),
  );
}

export function createSand(options: MaterialOptions): SandEngine {
  const opts: Partial<MaterialOptions> =
    typeof options === 'object' && options !== null ? options : {};
  const seed = Math.trunc(finiteOr(opts.seed, 0)) >>> 0;
  const capacity = grainsForBudget(opts.budget);
  const grainRadius = sandGrainRadius(capacity);
  const MAX_RADIUS = grainRadius * (1 + RADIUS_JITTER);
  const PAIR_MARGIN = PAIR_MARGIN_SCALE * grainRadius;
  const massScale = MASS_SCALE_PER_RADIUS / grainRadius;
  const pourRate = POUR_RATE * (SAND_GRAIN_RADIUS / grainRadius) ** 3;

  const minX = SAND_BOUNDS.min[0];
  const minY = SAND_BOUNDS.min[1];
  const minZ = SAND_BOUNDS.min[2];
  const maxX = SAND_BOUNDS.max[0];
  const maxY = SAND_BOUNDS.max[1];
  const maxZ = SAND_BOUNDS.max[2];
  const floor = minY;

  // Owned state; nothing below allocates after construction.
  const pos = new Float64Array(capacity * 3);
  const prev = new Float64Array(capacity * 3);
  const vel = new Float64Array(capacity * 3);
  const rad = new Float64Array(capacity);
  const invMass = new Float64Array(capacity);
  const active = new Uint8Array(capacity);
  const initPos = new Float64Array(capacity * 3);
  const initActive = new Uint8Array(capacity);

  const positions = new Float32Array(capacity * 3);
  const colors = new Float32Array(capacity * 3);
  const radii = new Float32Array(capacity);

  // Dense uniform grid with cell >= largest contact distance.
  const cell = 2 * MAX_RADIUS;
  const nx = Math.ceil((maxX - minX) / cell);
  const ny = Math.ceil((maxY - minY) / cell);
  const nz = Math.ceil((maxZ - minZ) / cell);
  const nCells = nx * ny * nz;
  const cellStart = new Int32Array(nCells + 1);
  const cellOf = new Int32Array(capacity);
  const sorted = new Int32Array(capacity);
  let sortedCount = 0;
  // Bounded per-substep contact candidate list (see buildPairs).
  const pairCapacity = capacity * PAIRS_PER_GRAIN;
  const pairA = new Int32Array(pairCapacity);
  const pairB = new Int32Array(pairCapacity);
  let pairCount = 0;

  // Runtime seeded randomness (pour jitter); restored by reset.
  const runtimeSeed = (seed ^ 0x5a4d1e55) >>> 0;
  let rngState = runtimeSeed;
  const rand = (): number => {
    rngState = (rngState + 0x6d2b79f5) >>> 0;
    let t = rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  let activeCount = 0;
  let pourCarry = 0;
  let recycleCursor = 0;
  let reservoirCursor = 0;
  const input: ParsedInput = {
    px: 0,
    py: 0,
    pz: 0,
    dx: 0,
    dy: 0,
    dz: 0,
    radius: 0.3,
    strength: 1,
    primary: true,
    phase: 'end',
  };

  // --- Initial composition: one seeded, asymmetric dune pile near repose. ---
  {
    rngState = (seed ^ 0x9e3779b9) >>> 0;
    for (let i = 0; i < capacity; i++) {
      const roll = rand();
      rad[i] = grainRadius * (1 + RADIUS_JITTER * (2 * rand() - 1));
      const tint = 0.9 + 0.16 * rand();
      const base =
        roll < 0.08 ? SAND_DARK : roll > 0.93 ? SAND_QUARTZ : SAND_BASE;
      colors[i * 3] = Math.min(1, base[0] * tint);
      colors[i * 3 + 1] = Math.min(1, base[1] * tint);
      colors[i * 3 + 2] = Math.min(1, base[2] * tint);
    }
    const initialActive = Math.floor(capacity * INITIAL_FRACTION);
    // Offset (body-centred) lattice whose layer pitch matches the contact
    // distance, so each grain starts nested in the hollow of four below it
    // instead of dropping and spreading the dune during the presettle.
    const spacing = 2 * MAX_RADIUS * 1.01;
    const layer = spacing * 0.72;
    // A seeded barchan-like dune: an elongated ridge with a gentle windward
    // back, a steeper lee slip face just under the measured repose, and a
    // crest curved by its horns. Volume ~ n * spacing^2 * layer / 2 (BCC).
    const slope = 0.75;
    const stretch = 1.3 + 0.2 * rand();
    const windward = 0.78;
    const lee = 1.12;
    const curve = 0.12 + 0.08 * rand();
    const sign = rand() < 0.5 ? -1 : 1;
    const cellVolume = (spacing * spacing * layer) / 2;
    const coneR = Math.cbrt(
      (3 * initialActive * cellVolume * windward * lee) /
        (Math.PI * slope * stretch),
    );
    const coneH = coneR * slope;
    const cx = 0.25 * (rand() - 0.5);
    const cz = 0.25 * (rand() - 0.5);
    const reach = coneR * stretch * 1.4;
    const span = Math.ceil(reach / spacing);
    const cand: number[] = [];
    const score: number[] = [];
    for (let ly = 0; ly * layer < coneH * 1.5; ly++) {
      const y = floor + MAX_RADIUS + ly * layer;
      const off = (ly & 1) * spacing * 0.5;
      for (let iz = -span; iz <= span; iz++) {
        for (let ix = -span; ix <= span; ix++) {
          const x = cx + ix * spacing + off;
          const z = cz + iz * spacing + off;
          if (x < minX + MAX_RADIUS || x > maxX - MAX_RADIUS) continue;
          if (z < minZ + MAX_RADIUS || z > maxZ - MAX_RADIUS) continue;
          const rx = (x - cx) / stretch;
          // Horns trail downwind: the crest bows toward the windward side.
          const bz = (z - cz) * sign + (curve * (rx * rx)) / coneR;
          const rz = bz * (bz > 0 ? lee : windward);
          const f = Math.hypot(rx, rz) / coneR + (y - floor) / coneH;
          if (f > 1.6) continue;
          cand.push(x, y, z);
          score.push(f);
        }
      }
    }
    const order = score.map((_, i) => i);
    order.sort((a, b) => score[a]! - score[b]! || a - b);
    const filled = Math.min(initialActive, order.length);
    for (let k = 0; k < filled; k++) {
      const c = order[k]!;
      const i3 = k * 3;
      const j = spacing * 0.03;
      initPos[i3] = cand[c * 3]! + j * (rand() - 0.5);
      initPos[i3 + 1] = cand[c * 3 + 1]!;
      initPos[i3 + 2] = cand[c * 3 + 2]! + j * (rand() - 0.5);
      initActive[k] = 1;
    }
    // Reservoir grains park hidden inside the pile core.
    for (let k = filled; k < capacity; k++) {
      initPos[k * 3] = cx;
      initPos[k * 3 + 1] = floor + MAX_RADIUS;
      initPos[k * 3 + 2] = cz;
    }
  }

  function buildGrid(): void {
    cellStart.fill(0);
    for (let i = 0; i < capacity; i++) {
      if (!active[i]) continue;
      const ix = clamp(Math.floor((pos[i * 3]! - minX) / cell), 0, nx - 1);
      const iy = clamp(Math.floor((pos[i * 3 + 1]! - minY) / cell), 0, ny - 1);
      const iz = clamp(Math.floor((pos[i * 3 + 2]! - minZ) / cell), 0, nz - 1);
      const c = (iy * nz + iz) * nx + ix;
      cellOf[i] = c;
      cellStart[c] = cellStart[c]! + 1;
    }
    let total = 0;
    for (let c = 0; c < nCells; c++) {
      total += cellStart[c]!;
      cellStart[c] = total;
    }
    cellStart[nCells] = total;
    for (let i = capacity - 1; i >= 0; i--) {
      if (!active[i]) continue;
      const c = cellOf[i]!;
      const at = cellStart[c]! - 1;
      cellStart[c] = at;
      sorted[at] = i;
    }
    sortedCount = total;
  }

  /** Resolves overlap and Coulomb friction for one grain pair. */
  function resolvePair(i: number, j: number): void {
    const i3 = i * 3;
    const j3 = j * 3;
    const dx = pos[i3]! - pos[j3]!;
    const dy = pos[i3 + 1]! - pos[j3 + 1]!;
    const dz = pos[i3 + 2]! - pos[j3 + 2]!;
    const rr = rad[i]! + rad[j]!;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= rr * rr || d2 < 1e-14) return;
    const d = Math.sqrt(d2);
    const pen = rr - d;
    const nxv = dx / d;
    const nyv = dy / d;
    const nzv = dz / d;
    const wi = invMass[i]!;
    const wj = invMass[j]!;
    const ws = wi + wj;
    const ci = wi / ws;
    const cj = wj / ws;
    pos[i3] = pos[i3]! + nxv * pen * ci;
    pos[i3 + 1] = pos[i3 + 1]! + nyv * pen * ci;
    pos[i3 + 2] = pos[i3 + 2]! + nzv * pen * ci;
    pos[j3] = pos[j3]! - nxv * pen * cj;
    pos[j3 + 1] = pos[j3 + 1]! - nyv * pen * cj;
    pos[j3 + 2] = pos[j3 + 2]! - nzv * pen * cj;
    // Coulomb friction on the relative tangential displacement.
    const rx = pos[i3]! - prev[i3]! - (pos[j3]! - prev[j3]!);
    const ry = pos[i3 + 1]! - prev[i3 + 1]! - (pos[j3 + 1]! - prev[j3 + 1]!);
    const rz = pos[i3 + 2]! - prev[i3 + 2]! - (pos[j3 + 2]! - prev[j3 + 2]!);
    const rn = rx * nxv + ry * nyv + rz * nzv;
    const tx = rx - rn * nxv;
    const ty = ry - rn * nyv;
    const tz = rz - rn * nzv;
    const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (tl < 1e-12) return;
    const f = tl < MU_STATIC * pen ? 1 : Math.min(1, (MU_KINETIC * pen) / tl);
    pos[i3] = pos[i3]! - tx * f * ci;
    pos[i3 + 1] = pos[i3 + 1]! - ty * f * ci;
    pos[i3 + 2] = pos[i3 + 2]! - tz * f * ci;
    pos[j3] = pos[j3]! + tx * f * cj;
    pos[j3 + 1] = pos[j3 + 1]! + ty * f * cj;
    pos[j3 + 2] = pos[j3 + 2]! + tz * f * cj;
  }

  /**
   * Gathers candidate pairs once per substep, in grid order, so the solver
   * iterations walk a flat list instead of 27 grid cells each time. The
   * margin covers how far grains move during the iterations. Returns false
   * when the bounded pair buffer overflows; the caller then uses the grid.
   */
  function buildPairs(): boolean {
    pairCount = 0;
    for (let s = 0; s < sortedCount; s++) {
      const i = sorted[s]!;
      const c = cellOf[i]!;
      const cx = c % nx;
      const cz = Math.floor(c / nx) % nz;
      const cy = Math.floor(c / (nx * nz));
      const ri = rad[i]! + PAIR_MARGIN;
      const i3 = i * 3;
      const xi = pos[i3]!;
      const yi = pos[i3 + 1]!;
      const zi = pos[i3 + 2]!;
      for (let oy = cy - 1; oy <= cy + 1; oy++) {
        if (oy < 0 || oy >= ny) continue;
        for (let oz = cz - 1; oz <= cz + 1; oz++) {
          if (oz < 0 || oz >= nz) continue;
          const row = (oy * nz + oz) * nx;
          const x0 = Math.max(0, cx - 1);
          const x1 = Math.min(nx - 1, cx + 1);
          const end = cellStart[row + x1 + 1]!;
          for (let k = cellStart[row + x0]!; k < end; k++) {
            const j = sorted[k]!;
            if (j <= i) continue;
            const j3 = j * 3;
            const dx = xi - pos[j3]!;
            const dy = yi - pos[j3 + 1]!;
            const dz = zi - pos[j3 + 2]!;
            const rr = ri + rad[j]!;
            if (dx * dx + dy * dy + dz * dz >= rr * rr) continue;
            if (pairCount === pairCapacity) return false;
            pairA[pairCount] = i;
            pairB[pairCount] = j;
            pairCount++;
          }
        }
      }
    }
    return true;
  }

  function solvePairs(): void {
    for (let p = 0; p < pairCount; p++) resolvePair(pairA[p]!, pairB[p]!);
  }

  function solveContacts(): void {
    for (let s = 0; s < sortedCount; s++) {
      const i = sorted[s]!;
      const c = cellOf[i]!;
      const cx = c % nx;
      const cz = Math.floor(c / nx) % nz;
      const cy = Math.floor(c / (nx * nz));
      for (let oy = cy - 1; oy <= cy + 1; oy++) {
        if (oy < 0 || oy >= ny) continue;
        for (let oz = cz - 1; oz <= cz + 1; oz++) {
          if (oz < 0 || oz >= nz) continue;
          const row = (oy * nz + oz) * nx;
          const x0 = Math.max(0, cx - 1);
          const x1 = Math.min(nx - 1, cx + 1);
          const end = cellStart[row + x1 + 1]!;
          for (let k = cellStart[row + x0]!; k < end; k++) {
            const j = sorted[k]!;
            if (j > i) resolvePair(i, j);
          }
        }
      }
    }
  }

  function solveBounds(friction: boolean): void {
    for (let i = 0; i < capacity; i++) {
      if (!active[i]) continue;
      const i3 = i * 3;
      const r = rad[i]!;
      const lo = floor + r;
      const y = pos[i3 + 1]!;
      if (y < lo) {
        const pen = lo - y;
        pos[i3 + 1] = lo;
        if (friction) {
          const tx = pos[i3]! - prev[i3]!;
          const tz = pos[i3 + 2]! - prev[i3 + 2]!;
          const tl = Math.hypot(tx, tz);
          if (tl > 1e-12) {
            const f =
              tl < FLOOR_MU_STATIC * pen
                ? 1
                : Math.min(1, (FLOOR_MU_KINETIC * pen) / tl);
            pos[i3] = pos[i3]! - tx * f;
            pos[i3 + 2] = pos[i3 + 2]! - tz * f;
          }
        }
      }
      pos[i3] = clamp(pos[i3]!, minX + r, maxX - r);
      pos[i3 + 1] = clamp(pos[i3 + 1]!, lo, maxY - r);
      pos[i3 + 2] = clamp(pos[i3 + 2]!, minZ + r, maxZ - r);
    }
  }

  function substep(h: number): void {
    const damp = Math.max(0, 1 - DAMPING * h);
    for (let i = 0; i < capacity; i++) {
      if (!active[i]) continue;
      const i3 = i * 3;
      vel[i3 + 1] = vel[i3 + 1]! + GRAVITY * h;
      prev[i3] = pos[i3]!;
      prev[i3 + 1] = pos[i3 + 1]!;
      prev[i3 + 2] = pos[i3 + 2]!;
      pos[i3] = pos[i3]! + vel[i3]! * h;
      pos[i3 + 1] = pos[i3 + 1]! + vel[i3 + 1]! * h;
      pos[i3 + 2] = pos[i3 + 2]! + vel[i3 + 2]! * h;
      const height = clamp(pos[i3 + 1]! - floor, 0, 3);
      invMass[i] = Math.exp(massScale * height);
    }
    solveBounds(true);
    buildGrid();
    const listed = buildPairs();
    for (let it = 0; it < ITERATIONS; it++) {
      if (listed) solvePairs();
      else solveContacts();
      solveBounds(true);
    }
    const inv = 1 / h;
    for (let i = 0; i < capacity; i++) {
      if (!active[i]) continue;
      const i3 = i * 3;
      let vx = (pos[i3]! - prev[i3]!) * inv * damp;
      let vy = (pos[i3 + 1]! - prev[i3 + 1]!) * inv * damp;
      let vz = (pos[i3 + 2]! - prev[i3 + 2]!) * inv * damp;
      const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (sp < REST_SPEED) {
        pos[i3] = prev[i3]!;
        pos[i3 + 1] = prev[i3 + 1]!;
        pos[i3 + 2] = prev[i3 + 2]!;
        vx = 0;
        vy = 0;
        vz = 0;
      } else if (sp < SLEEP_SPEED) {
        vx = 0;
        vy = 0;
        vz = 0;
      } else if (sp > MAX_SPEED) {
        const k = MAX_SPEED / sp;
        vx *= k;
        vy *= k;
        vz *= k;
      }
      vel[i3] = vx;
      vel[i3 + 1] = vy;
      vel[i3 + 2] = vz;
    }
  }

  /** Picks a grain slot for pouring: reservoir first, then rim recycling. */
  function takeGrain(px: number, pz: number): number {
    // Grains never deactivate, so the reservoir scan only moves forward.
    if (activeCount < capacity) {
      for (; reservoirCursor < capacity; reservoirCursor++) {
        const i = reservoirCursor;
        if (!active[i]) {
          active[i] = 1;
          activeCount++;
          reservoirCursor++;
          return i;
        }
      }
    }
    for (let n = 0; n < RECYCLE_SCAN; n++) {
      const i = recycleCursor;
      recycleCursor = (recycleCursor + 1) % capacity;
      const i3 = i * 3;
      const x = pos[i3]!;
      const z = pos[i3 + 2]!;
      if (Math.hypot(x, z) < RECYCLE_RIM) continue;
      if (Math.hypot(x - px, z - pz) < 0.8) continue;
      if (pos[i3 + 1]! > floor + 3 * MAX_RADIUS) continue;
      return i;
    }
    return -1;
  }

  function pour(dt: number): void {
    pourCarry += pourRate * input.strength * dt;
    let emit = Math.min(MAX_EMIT_PER_STEP, Math.floor(pourCarry));
    pourCarry -= emit;
    if (pourCarry > 4) pourCarry = 4;
    const spread = 0.12 + 0.25 * input.radius;
    const top = clamp(input.py + POUR_HEIGHT, floor + 0.2, maxY - 0.1);
    while (emit-- > 0) {
      const i = takeGrain(input.px, input.pz);
      if (i < 0) break;
      const a = rand() * Math.PI * 2;
      const r = spread * Math.sqrt(rand());
      const i3 = i * 3;
      pos[i3] = clamp(
        input.px + Math.cos(a) * r,
        minX + MAX_RADIUS,
        maxX - MAX_RADIUS,
      );
      pos[i3 + 1] = top + rand() * 0.12;
      pos[i3 + 2] = clamp(
        input.pz + Math.sin(a) * r,
        minZ + MAX_RADIUS,
        maxZ - MAX_RADIUS,
      );
      vel[i3] = 0.1 * (rand() - 0.5);
      vel[i3 + 1] = -1.2 - 0.4 * rand();
      vel[i3 + 2] = 0.1 * (rand() - 0.5);
    }
  }

  /** Surface grains inside the rake sphere are carried along the drag. */
  function rake(dt: number): void {
    const R = input.radius;
    const inv = 1 / dt;
    const lift = 0.35 * Math.hypot(input.dx, input.dz) * inv;
    for (let i = 0; i < capacity; i++) {
      if (!active[i]) continue;
      const i3 = i * 3;
      const ox = pos[i3]! - input.px;
      const oy = pos[i3 + 1]! - input.py;
      const oz = pos[i3 + 2]! - input.pz;
      const d = Math.sqrt(ox * ox + oy * oy + oz * oz);
      if (d >= R) continue;
      const w = clamp((1 - d / R) * input.strength, 0, 1);
      vel[i3] = vel[i3]! + (input.dx * inv - vel[i3]!) * w;
      vel[i3 + 1] = vel[i3 + 1]! + (input.dy * inv + lift - vel[i3 + 1]!) * w;
      vel[i3 + 2] = vel[i3 + 2]! + (input.dz * inv - vel[i3 + 2]!) * w;
    }
  }

  /** Secondary: plough a groove, shoving grains sideways out of a column. */
  function groove(dt: number): void {
    const R = input.radius;
    const dl = Math.hypot(input.dx, input.dz);
    const ux = dl > 1e-6 ? input.dx / dl : 0;
    const uz = dl > 1e-6 ? input.dz / dl : 0;
    const speed = 2.4 * input.strength;
    const carry = dt > 0 ? (0.4 * dl) / dt : 0;
    for (let i = 0; i < capacity; i++) {
      if (!active[i]) continue;
      const i3 = i * 3;
      const ox = pos[i3]! - input.px;
      const oz = pos[i3 + 2]! - input.pz;
      if (pos[i3 + 1]! > input.py + R) continue;
      const d = Math.hypot(ox, oz);
      if (d >= R) continue;
      // Outward direction: across the drag line when moving, else radial.
      let ex: number;
      let ez: number;
      if (dl > 1e-6) {
        const side = ox * -uz + oz * ux;
        const sgn = side >= 0 ? 1 : -1;
        ex = -uz * sgn;
        ez = ux * sgn;
      } else if (d > 1e-9) {
        ex = ox / d;
        ez = oz / d;
      } else {
        ex = 1;
        ez = 0;
      }
      const w = clamp(1 - d / R, 0, 1) * 0.5 + 0.5;
      vel[i3] = ex * speed * w + ux * carry;
      vel[i3 + 1] = Math.max(vel[i3 + 1]!, 0.9 * speed * w);
      vel[i3 + 2] = ez * speed * w + uz * carry;
    }
  }

  function writeFrame(): void {
    for (let i = 0; i < capacity; i++) {
      const i3 = i * 3;
      positions[i3] = pos[i3]!;
      positions[i3 + 1] = pos[i3 + 1]!;
      positions[i3 + 2] = pos[i3 + 2]!;
      radii[i] = active[i] ? rad[i]! : 0;
    }
  }

  function restore(): void {
    pos.set(initPos);
    prev.set(initPos);
    vel.fill(0);
    active.set(initActive);
    activeCount = 0;
    for (let i = 0; i < capacity; i++) activeCount += active[i]!;
    pourCarry = 0;
    recycleCursor = 0;
    reservoirCursor = 0;
    rngState = runtimeSeed;
  }

  // Settle the generated lattice once, then record it as the reset state.
  restore();
  for (let n = 0; n < PRESETTLE_STEPS; n++) {
    substep(SUBSTEP);
    substep(SUBSTEP);
  }
  initPos.set(pos);
  restore();
  writeFrame();

  const frame: MaterialFrame = {
    positions,
    colors,
    radii,
    count: capacity,
    style: 'grains',
    roughness: 0.88,
    metalness: 0,
    transmission: 0,
    opacity: 1,
  };

  return {
    id: 'sand',
    frame,
    capacity,
    active,
    grainRadius,
    get activeCount() {
      return activeCount;
    },
    step(dt: number, interaction?: MaterialInteraction) {
      const t = clamp(finiteOr(dt, 0), 0, SAND_MAX_DT);
      if (t <= 0) return;
      if (interaction !== undefined && parseInteraction(interaction, input)) {
        if (input.phase !== 'end' && input.strength > 0) {
          if (!input.primary) groove(t);
          else if (Math.hypot(input.dx, input.dy, input.dz) < RAKE_SPEED * t)
            pour(t);
          else rake(t);
        }
      }
      const steps = clamp(Math.ceil(t / SUBSTEP - 1e-9), 1, MAX_SUBSTEPS);
      const h = t / steps;
      for (let n = 0; n < steps; n++) substep(h);
      writeFrame();
    },
    reset() {
      restore();
      writeFrame();
    },
  };
}
