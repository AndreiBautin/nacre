import type {
  MaterialEngine,
  MaterialFrame,
  MaterialInteraction,
  MaterialOptions,
} from './types';

/**
 * Ice: a crystal cluster (a slab with tilted hexagonal prisms) sampled as
 * volume particles on a lattice. Neighbouring particles are joined by explicit
 * bonds. Intact bonds define connected components; each component moves as a
 * rigid body through rigid shape matching (Mueller et al. 2005, rotation via
 * Mueller et al. 2016). A hit breaks bonds near the impact: bonds that cross a
 * seeded Voronoi grain boundary break over a wider, irregular reach than bonds
 * inside a grain, so fractures follow chunky facets. Released components
 * fall and collide with other components, the floor and the tray walls.
 */

/** Hard cap on particles regardless of the supplied budget. */
export const ICE_MAX_PARTICLES = 8192;
export const ICE_MIN_PARTICLES = 384;
const DEFAULT_PARTICLES = 4096;

export const ICE_BOUNDS = {
  min: [-2.4, -1.2, -2.4],
  max: [2.4, 2.6, 2.4],
} as const;

export const ICE_MAX_DT = 1 / 30;
const SUBSTEP = 1 / 120;
const MAX_SUBSTEPS = 4;
const ITERATIONS = 3;

const GRAVITY = -9.81;
const MU_STATIC = 0.3;
const MU_KINETIC = 0.18;
const FLOOR_MU_STATIC = 0.45;
const FLOOR_MU_KINETIC = 0.25;
const DAMPING = 0.25;
const MAX_SPEED = 6;
/**
 * Sleeping is decided per rigid fragment, from its fastest particle, so a
 * body never has some particles zeroed while others still move. Below
 * REST_SPEED the whole fragment also returns to its previous (already rigid)
 * pose; otherwise unconverged contact residuals keep resting fragments
 * creeping indefinitely. Free fall from rest (g * h = 0.08) still moves.
 */
const SLEEP_SPEED = 0.03;
const REST_SPEED = 0.02;
/** Contact distance between particles of different fragments, x spacing. */
const CONTACT = 0.92;
/** Rendered particle radius, x spacing; slightly overlapping for volume. */
const VISUAL_RADIUS = 0.62;
const IMPULSE = 2.4;
/** Fraction of hit reach within which intra-grain bonds also shatter. */
const CORE_REACH = 0.32;
const PARTICLES_PER_GRAIN = 42;
const ROTATION_ITERATIONS = 8;
/** Extra reach (x spacing) when listing contact candidates per substep. */
const PAIR_MARGIN = 0.25;
/** Pair list capacity per particle; cross-fragment faces need far fewer. */
const PAIRS_PER_PARTICLE = 8;

const ICE_DEEP: readonly [number, number, number] = [0.58, 0.84, 0.95];
const ICE_PALE: readonly [number, number, number] = [0.8, 0.94, 0.99];
const ICE_FRACTURE: readonly [number, number, number] = [0.92, 0.98, 1];

/** Bond lattice offsets (half of the 18 face/edge neighbours). */
const OFFSETS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 1, 0],
  [1, -1, 0],
  [1, 0, 1],
  [1, 0, -1],
  [0, 1, 1],
  [0, 1, -1],
];

export interface IceEngine extends MaterialEngine {
  readonly id: 'ice';
  /** Lattice spacing in world units. */
  readonly spacing: number;
  readonly bondCount: number;
  /** Packed particle pairs, two entries per bond. Read-only view. */
  readonly bonds: Uint32Array;
  /** 1 for intact bonds, 0 for broken. Read-only view. */
  readonly intact: Uint8Array;
  readonly brokenCount: number;
  /** Connected component per particle. Read-only view. */
  readonly component: Int32Array;
  readonly componentCount: number;
  /** Rest-pose positions, packed xyz. Read-only view. */
  readonly rest: Float64Array;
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

function hash01(a: number, b: number, seed: number): number {
  let h = Math.imul(a ^ 0x27d4eb2d, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b);
  h ^= seed;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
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

interface Crystal {
  bx: number;
  by: number;
  bz: number;
  ax: number;
  ay: number;
  az: number;
  radius: number;
  height: number;
  /** In-plane reference direction for the hexagon. */
  ux: number;
  uy: number;
  uz: number;
  vx: number;
  vy: number;
  vz: number;
}

const SLAB = { x: 1.3, y0: -1.2, y1: -0.84, z: 0.78 } as const;

function makeCrystals(seed: number): Crystal[] {
  const rand = mulberry32(seed ^ 0x1ce1ce);
  const template: readonly [number, number, number, number, number][] = [
    // base x, base z, tilt x, tilt z, height
    [-0.15, -0.05, 0.05, -0.08, 1.75],
    [0.45, 0.2, 0.42, 0.18, 1.25],
    [-0.65, 0.25, -0.45, 0.25, 1.1],
    [0.15, -0.45, 0.12, -0.5, 0.95],
    [-0.5, -0.4, -0.3, -0.45, 0.8],
    [0.85, -0.25, 0.55, -0.3, 0.7],
  ];
  const out: Crystal[] = [];
  for (const [bx, bz, tx, tz, h] of template) {
    const jx = tx + 0.12 * (rand() - 0.5);
    const jz = tz + 0.12 * (rand() - 0.5);
    let ax = jx;
    let ay = 1;
    let az = jz;
    const al = Math.hypot(ax, ay, az);
    ax /= al;
    ay /= al;
    az /= al;
    // u = normalize(cross(axis, z or x)), v = cross(axis, u).
    const twist = rand() * Math.PI;
    let rx = Math.cos(twist);
    const ry = 0;
    let rz = Math.sin(twist);
    const dot = rx * ax + ry * ay + rz * az;
    rx -= dot * ax;
    const ryy = ry - dot * ay;
    rz -= dot * az;
    const rl = Math.hypot(rx, ryy, rz) || 1;
    const ux = rx / rl;
    const uy = ryy / rl;
    const uz = rz / rl;
    out.push({
      bx: bx + 0.08 * (rand() - 0.5),
      by: SLAB.y1 - 0.18,
      bz: bz + 0.08 * (rand() - 0.5),
      ax,
      ay,
      az,
      radius: 0.2 + 0.1 * (h / 1.75) + 0.04 * rand(),
      height: h * (0.92 + 0.16 * rand()),
      ux,
      uy,
      uz,
      vx: ay * uz - az * uy,
      vy: az * ux - ax * uz,
      vz: ax * uy - ay * ux,
    });
  }
  return out;
}

function insideComposition(
  x: number,
  y: number,
  z: number,
  crystals: readonly Crystal[],
): boolean {
  if (Math.abs(x) <= SLAB.x && Math.abs(z) <= SLAB.z) {
    if (y >= SLAB.y0 && y <= SLAB.y1) {
      // Chamfered slab edges.
      const ex = SLAB.x - Math.abs(x);
      const ez = SLAB.z - Math.abs(z);
      const ey = SLAB.y1 - y;
      if (ex + ey > 0.08 && ez + ey > 0.08 && ex + ez > 0.12) return true;
    }
  }
  const cos30 = Math.sqrt(3) / 2;
  for (const c of crystals) {
    const px = x - c.bx;
    const py = y - c.by;
    const pz = z - c.bz;
    const t = px * c.ax + py * c.ay + pz * c.az;
    if (t < 0 || t > c.height) continue;
    const tip = c.radius * 1.4;
    const r = t > c.height - tip ? (c.radius * (c.height - t)) / tip : c.radius;
    const u = px * c.ux + py * c.uy + pz * c.uz;
    const v = px * c.vx + py * c.vy + pz * c.vz;
    // Hexagon: three slab constraints at 60 degree steps.
    const a0 = Math.abs(u);
    const a1 = Math.abs(0.5 * u + cos30 * v);
    const a2 = Math.abs(0.5 * u - cos30 * v);
    if (Math.max(a0, a1, a2) <= r * cos30) return true;
  }
  return false;
}

interface Lattice {
  spacing: number;
  points: number[];
  coords: number[];
}

function sampleLattice(s: number, crystals: readonly Crystal[]): Lattice {
  const points: number[] = [];
  const coords: number[] = [];
  const x0 = -1.8;
  const y0 = ICE_BOUNDS.min[1] + s * 0.5;
  const z0 = -1.4;
  const nx = Math.ceil(3.6 / s);
  const ny = Math.ceil(2.6 / s);
  const nz = Math.ceil(2.8 / s);
  for (let iy = 0; iy <= ny; iy++)
    for (let iz = 0; iz <= nz; iz++)
      for (let ix = 0; ix <= nx; ix++) {
        const x = x0 + ix * s;
        const y = y0 + iy * s;
        const z = z0 + iz * s;
        if (!insideComposition(x, y, z, crystals)) continue;
        points.push(x, y, z);
        coords.push(ix, iy, iz);
      }
  return { spacing: s, points, coords };
}

export function particlesForBudget(budget: unknown): number {
  const b = Math.floor(finiteOr(budget, DEFAULT_PARTICLES));
  return clamp(b, ICE_MIN_PARTICLES, ICE_MAX_PARTICLES);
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

function parseInteraction(value: unknown, out: ParsedInput): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<Record<keyof MaterialInteraction, unknown>>;
  if (v.mode !== 'primary' && v.mode !== 'secondary') return false;
  if (v.phase !== 'start' && v.phase !== 'move' && v.phase !== 'end')
    return false;
  const point = readVec(v.point);
  if (!point) return false;
  const delta = readVec(v.delta) ?? [0, 0, 0];
  out.px = clamp(point[0], ICE_BOUNDS.min[0], ICE_BOUNDS.max[0]);
  out.py = clamp(point[1], ICE_BOUNDS.min[1], ICE_BOUNDS.max[1]);
  out.pz = clamp(point[2], ICE_BOUNDS.min[2], ICE_BOUNDS.max[2]);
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

export function createIce(options: MaterialOptions): IceEngine {
  const opts: Partial<MaterialOptions> =
    typeof options === 'object' && options !== null ? options : {};
  const seed = Math.trunc(finiteOr(opts.seed, 0)) >>> 0;
  const target = particlesForBudget(opts.budget);
  const crystals = makeCrystals(seed);

  // Choose a lattice spacing whose sample count approaches the target.
  let s = Math.cbrt(2.9 / target);
  let lattice = sampleLattice(s, crystals);
  for (let n = 0; n < 5; n++) {
    const count = lattice.points.length / 3;
    if (count === 0) break;
    s *= Math.cbrt(count / target);
    lattice = sampleLattice(s, crystals);
  }
  while (lattice.points.length / 3 > target) {
    s *= 1.02;
    lattice = sampleLattice(s, crystals);
  }
  const count = lattice.points.length / 3;
  const spacing = s;
  const contact = spacing * CONTACT;
  const half = spacing * 0.5;

  const minX = ICE_BOUNDS.min[0];
  const minY = ICE_BOUNDS.min[1];
  const minZ = ICE_BOUNDS.min[2];
  const maxX = ICE_BOUNDS.max[0];
  const maxY = ICE_BOUNDS.max[1];
  const maxZ = ICE_BOUNDS.max[2];

  const rest = new Float64Array(lattice.points);
  // Seat the lowest particles exactly on the floor.
  {
    let lowest = Infinity;
    for (let i = 0; i < count; i++) lowest = Math.min(lowest, rest[i * 3 + 1]!);
    const lift = minY + half - lowest;
    for (let i = 0; i < count; i++) rest[i * 3 + 1] = rest[i * 3 + 1]! + lift;
  }

  // Voronoi grains decide where cracks prefer to run.
  const grainOf = new Int32Array(count);
  const grains = clamp(Math.round(count / PARTICLES_PER_GRAIN), 6, 256);
  const grainCentroid = new Float64Array(grains * 3);
  /** Fastest particle speed per fragment, for fragment-level sleeping. */
  const fragmentSpeed = new Float64Array(count);
  const grainSize = new Int32Array(grains);
  const grainReach = new Float64Array(grains);
  const grainReleased = new Uint8Array(grains);
  {
    const rand = mulberry32(seed ^ 0xc0ffee);
    const gx = new Float64Array(grains * 3);
    for (let g = 0; g < grains; g++) {
      const i = Math.min(count - 1, Math.floor(rand() * count));
      gx[g * 3] = rest[i * 3]!;
      gx[g * 3 + 1] = rest[i * 3 + 1]!;
      gx[g * 3 + 2] = rest[i * 3 + 2]!;
    }
    for (let i = 0; i < count; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let g = 0; g < grains; g++) {
        const d =
          (rest[i * 3]! - gx[g * 3]!) ** 2 +
          (rest[i * 3 + 1]! - gx[g * 3 + 1]!) ** 2 +
          (rest[i * 3 + 2]! - gx[g * 3 + 2]!) ** 2;
        if (d < bestD) {
          bestD = d;
          best = g;
        }
      }
      grainOf[i] = best;
      grainSize[best] = grainSize[best]! + 1;
    }
    for (let g = 0; g < grains; g++)
      grainReach[g] = 0.7 + 0.6 * hash01(g, 0x5eed, seed);
  }

  // Bonds between lattice neighbours.
  const bondList: number[] = [];
  const boundaryList: number[] = [];
  {
    const index = new Map<number, number>();
    const key = (x: number, y: number, z: number) => (y * 4096 + z) * 4096 + x;
    for (let i = 0; i < count; i++)
      index.set(
        key(
          lattice.coords[i * 3]!,
          lattice.coords[i * 3 + 1]!,
          lattice.coords[i * 3 + 2]!,
        ),
        i,
      );
    for (let i = 0; i < count; i++) {
      const cx = lattice.coords[i * 3]!;
      const cy = lattice.coords[i * 3 + 1]!;
      const cz = lattice.coords[i * 3 + 2]!;
      for (const [ox, oy, oz] of OFFSETS) {
        const j = index.get(key(cx + ox, cy + oy, cz + oz));
        if (j === undefined) continue;
        bondList.push(i, j);
        boundaryList.push(grainOf[i]! === grainOf[j]! ? 0 : 1);
      }
    }
  }
  const bondCount = bondList.length / 2;
  const bonds = new Uint32Array(bondList);
  const boundary = new Uint8Array(boundaryList);
  const intact = new Uint8Array(bondCount).fill(1);
  const brokenAt = new Uint8Array(count);
  let brokenCount = 0;

  // Dynamic state.
  const pos = new Float64Array(count * 3);
  const prev = new Float64Array(count * 3);
  const vel = new Float64Array(count * 3);

  // Components.
  const parent = new Int32Array(count);
  const component = new Int32Array(count);
  const oldComponent = new Int32Array(count);
  const compStart = new Int32Array(count + 1);
  const compOrder = new Int32Array(count);
  const restCentroid = new Float64Array(count * 3);
  let quat = new Float64Array(count * 4);
  let quatSpare = new Float64Array(count * 4);
  let componentCount = 0;

  // Grid for inter-fragment contacts.
  const cell = Math.max(contact, 1e-3);
  const gnx = Math.ceil((maxX - minX) / cell);
  const gny = Math.ceil((maxY - minY) / cell);
  const gnz = Math.ceil((maxZ - minZ) / cell);
  const nCells = gnx * gny * gnz;
  const cellStart = new Int32Array(nCells + 1);
  const cellOf = new Int32Array(count);
  const sorted = new Int32Array(count);
  const pairCapacity = count * PAIRS_PER_PARTICLE;
  const pairA = new Int32Array(pairCapacity);
  const pairB = new Int32Array(pairCapacity);
  let pairCount = 0;

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  const baseColor = new Float32Array(count * 3);
  {
    const rand = mulberry32(seed ^ 0xa11ce);
    let top = -Infinity;
    for (let i = 0; i < count; i++) top = Math.max(top, rest[i * 3 + 1]!);
    for (let i = 0; i < count; i++) {
      // Paler toward crystal tips, deeper cyan in the slab; grains tint.
      const h = clamp(
        (rest[i * 3 + 1]! - minY) / Math.max(1e-6, top - minY),
        0,
        1,
      );
      const g = hash01(grainOf[i]!, 7, seed) * 0.08;
      const n = 0.03 * (rand() - 0.5);
      for (let k = 0; k < 3; k++)
        baseColor[i * 3 + k] = clamp(
          ICE_DEEP[k]! +
            (ICE_PALE[k]! - ICE_DEEP[k]!) * (0.3 + 0.7 * h) +
            g +
            n,
          0,
          1,
        );
      radii[i] = spacing * VISUAL_RADIUS * (0.94 + 0.12 * rand());
    }
  }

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
  let lastHitX = 0;
  let lastHitY = 0;
  let lastHitZ = 0;
  let hitHeld = false;

  function find(i: number): number {
    let r = i;
    while (parent[r]! !== r) r = parent[r]!;
    while (parent[i]! !== r) {
      const n = parent[i]!;
      parent[i] = r;
      i = n;
    }
    return r;
  }

  /** Recompute connected components and their rest centroids. */
  function relabel(): void {
    oldComponent.set(component);
    for (let i = 0; i < count; i++) parent[i] = i;
    for (let b = 0; b < bondCount; b++) {
      if (!intact[b]) continue;
      const ra = find(bonds[b * 2]!);
      const rb = find(bonds[b * 2 + 1]!);
      if (ra !== rb) {
        if (ra < rb) parent[rb] = ra;
        else parent[ra] = rb;
      }
    }
    // Compact labels in order of first particle (deterministic).
    compStart.fill(0);
    let next = 0;
    for (let i = 0; i < count; i++) {
      const r = find(i);
      if (r === i) {
        compOrder[i] = next++;
      }
      component[i] = compOrder[find(i)]!;
    }
    componentCount = next;
    const swap = quat;
    quat = quatSpare;
    quatSpare = swap;
    for (let i = 0; i < count; i++) {
      const c = component[i]!;
      compStart[c + 1] = compStart[c + 1]! + 1;
    }
    for (let c = 0; c < componentCount; c++)
      compStart[c + 1] = compStart[c + 1]! + compStart[c]!;
    restCentroid.fill(0, 0, componentCount * 3);
    const fill = cellOf; // scratch cursor
    for (let c = 0; c < componentCount; c++) fill[c] = compStart[c]!;
    for (let i = 0; i < count; i++) {
      const c = component[i]!;
      const at = fill[c]!;
      fill[c] = at + 1;
      compOrder[at] = i;
      if (at === compStart[c]!) {
        // Inherit the rotation estimate of this particle's previous body.
        const o = oldComponent[i]!;
        for (let k = 0; k < 4; k++) quat[c * 4 + k] = quatSpare[o * 4 + k]!;
      }
      restCentroid[c * 3] = restCentroid[c * 3]! + rest[i * 3]!;
      restCentroid[c * 3 + 1] = restCentroid[c * 3 + 1]! + rest[i * 3 + 1]!;
      restCentroid[c * 3 + 2] = restCentroid[c * 3 + 2]! + rest[i * 3 + 2]!;
    }
    for (let c = 0; c < componentCount; c++) {
      const n = compStart[c + 1]! - compStart[c]!;
      restCentroid[c * 3] = restCentroid[c * 3]! / n;
      restCentroid[c * 3 + 1] = restCentroid[c * 3 + 1]! / n;
      restCentroid[c * 3 + 2] = restCentroid[c * 3 + 2]! / n;
    }
  }

  function updateColors(): void {
    for (let i = 0; i < count; i++) {
      const f = brokenAt[i]! > 0 ? Math.min(1, 0.35 + 0.15 * brokenAt[i]!) : 0;
      for (let k = 0; k < 3; k++)
        colors[i * 3 + k] =
          baseColor[i * 3 + k]! +
          (ICE_FRACTURE[k]! - baseColor[i * 3 + k]!) * f;
    }
  }

  /** Rigid shape matching: every component snaps to its best-fit rotation. */
  function shapeMatch(): void {
    for (let c = 0; c < componentCount; c++) {
      const s0 = compStart[c]!;
      const s1 = compStart[c + 1]!;
      const n = s1 - s0;
      if (n < 2) continue;
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let k = s0; k < s1; k++) {
        const i = compOrder[k]!;
        cx += pos[i * 3]!;
        cy += pos[i * 3 + 1]!;
        cz += pos[i * 3 + 2]!;
      }
      cx /= n;
      cy /= n;
      cz /= n;
      const rx0 = restCentroid[c * 3]!;
      const ry0 = restCentroid[c * 3 + 1]!;
      const rz0 = restCentroid[c * 3 + 2]!;
      // A = sum (p - c) (q)^T, stored by columns.
      let a00 = 0,
        a10 = 0,
        a20 = 0,
        a01 = 0,
        a11 = 0,
        a21 = 0,
        a02 = 0,
        a12 = 0,
        a22 = 0;
      for (let k = s0; k < s1; k++) {
        const i = compOrder[k]!;
        const px = pos[i * 3]! - cx;
        const py = pos[i * 3 + 1]! - cy;
        const pz = pos[i * 3 + 2]! - cz;
        const qx = rest[i * 3]! - rx0;
        const qy = rest[i * 3 + 1]! - ry0;
        const qz = rest[i * 3 + 2]! - rz0;
        a00 += px * qx;
        a10 += py * qx;
        a20 += pz * qx;
        a01 += px * qy;
        a11 += py * qy;
        a21 += pz * qy;
        a02 += px * qz;
        a12 += py * qz;
        a22 += pz * qz;
      }
      let qw = quat[c * 4]!;
      let qx = quat[c * 4 + 1]!;
      let qy = quat[c * 4 + 2]!;
      let qz = quat[c * 4 + 3]!;
      let r00 = 1,
        r10 = 0,
        r20 = 0,
        r01 = 0,
        r11 = 1,
        r21 = 0,
        r02 = 0,
        r12 = 0,
        r22 = 1;
      for (let it = 0; it < ROTATION_ITERATIONS; it++) {
        r00 = 1 - 2 * (qy * qy + qz * qz);
        r10 = 2 * (qx * qy + qw * qz);
        r20 = 2 * (qx * qz - qw * qy);
        r01 = 2 * (qx * qy - qw * qz);
        r11 = 1 - 2 * (qx * qx + qz * qz);
        r21 = 2 * (qy * qz + qw * qx);
        r02 = 2 * (qx * qz + qw * qy);
        r12 = 2 * (qy * qz - qw * qx);
        r22 = 1 - 2 * (qx * qx + qy * qy);
        const ox =
          r10 * a20 -
          r20 * a10 +
          (r11 * a21 - r21 * a11) +
          (r12 * a22 - r22 * a12);
        const oy =
          r20 * a00 -
          r00 * a20 +
          (r21 * a01 - r01 * a21) +
          (r22 * a02 - r02 * a22);
        const oz =
          r00 * a10 -
          r10 * a00 +
          (r01 * a11 - r11 * a01) +
          (r02 * a12 - r12 * a02);
        const den =
          Math.abs(
            r00 * a00 +
              r10 * a10 +
              r20 * a20 +
              (r01 * a01 + r11 * a11 + r21 * a21) +
              (r02 * a02 + r12 * a12 + r22 * a22),
          ) + 1e-9;
        const wx = ox / den;
        const wy = oy / den;
        const wz = oz / den;
        const w = Math.sqrt(wx * wx + wy * wy + wz * wz);
        if (!(w > 1e-9)) break;
        const sh = Math.sin(w * 0.5) / w;
        const dw = Math.cos(w * 0.5);
        const dx = wx * sh;
        const dy = wy * sh;
        const dz = wz * sh;
        // q = dq * q
        const nw = dw * qw - dx * qx - dy * qy - dz * qz;
        const nx = dw * qx + dx * qw + dy * qz - dz * qy;
        const ny = dw * qy - dx * qz + dy * qw + dz * qx;
        const nz = dw * qz + dx * qy - dy * qx + dz * qw;
        const nl = Math.hypot(nw, nx, ny, nz) || 1;
        qw = nw / nl;
        qx = nx / nl;
        qy = ny / nl;
        qz = nz / nl;
      }
      r00 = 1 - 2 * (qy * qy + qz * qz);
      r10 = 2 * (qx * qy + qw * qz);
      r20 = 2 * (qx * qz - qw * qy);
      r01 = 2 * (qx * qy - qw * qz);
      r11 = 1 - 2 * (qx * qx + qz * qz);
      r21 = 2 * (qy * qz + qw * qx);
      r02 = 2 * (qx * qz + qw * qy);
      r12 = 2 * (qy * qz - qw * qx);
      r22 = 1 - 2 * (qx * qx + qy * qy);
      quat[c * 4] = qw;
      quat[c * 4 + 1] = qx;
      quat[c * 4 + 2] = qy;
      quat[c * 4 + 3] = qz;
      for (let k = s0; k < s1; k++) {
        const i = compOrder[k]!;
        const ux = rest[i * 3]! - rx0;
        const uy = rest[i * 3 + 1]! - ry0;
        const uz = rest[i * 3 + 2]! - rz0;
        pos[i * 3] = cx + r00 * ux + r01 * uy + r02 * uz;
        pos[i * 3 + 1] = cy + r10 * ux + r11 * uy + r12 * uz;
        pos[i * 3 + 2] = cz + r20 * ux + r21 * uy + r22 * uz;
      }
    }
  }

  function buildGrid(): void {
    cellStart.fill(0);
    for (let i = 0; i < count; i++) {
      const ix = clamp(Math.floor((pos[i * 3]! - minX) / cell), 0, gnx - 1);
      const iy = clamp(Math.floor((pos[i * 3 + 1]! - minY) / cell), 0, gny - 1);
      const iz = clamp(Math.floor((pos[i * 3 + 2]! - minZ) / cell), 0, gnz - 1);
      const c = (iy * gnz + iz) * gnx + ix;
      cellOf[i] = c;
      cellStart[c] = cellStart[c]! + 1;
    }
    let total = 0;
    for (let c = 0; c < nCells; c++) {
      total += cellStart[c]!;
      cellStart[c] = total;
    }
    cellStart[nCells] = total;
    for (let i = count - 1; i >= 0; i--) {
      const c = cellOf[i]!;
      const at = cellStart[c]! - 1;
      cellStart[c] = at;
      sorted[at] = i;
    }
  }

  /** Contacts between particles of different fragments, with friction. */
  /** Contact and friction between particles of two different fragments. */
  function resolvePair(i: number, j: number): void {
    const i3 = i * 3;
    const j3 = j * 3;
    const dx = pos[i3]! - pos[j3]!;
    const dy = pos[i3 + 1]! - pos[j3 + 1]!;
    const dz = pos[i3 + 2]! - pos[j3 + 2]!;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= contact * contact || d2 < 1e-14) return;
    const d = Math.sqrt(d2);
    const pen = (contact - d) * 0.5;
    const nx = dx / d;
    const ny = dy / d;
    const nz = dz / d;
    pos[i3] = pos[i3]! + nx * pen;
    pos[i3 + 1] = pos[i3 + 1]! + ny * pen;
    pos[i3 + 2] = pos[i3 + 2]! + nz * pen;
    pos[j3] = pos[j3]! - nx * pen;
    pos[j3 + 1] = pos[j3 + 1]! - ny * pen;
    pos[j3 + 2] = pos[j3 + 2]! - nz * pen;
    const rx = pos[i3]! - prev[i3]! - (pos[j3]! - prev[j3]!);
    const ry = pos[i3 + 1]! - prev[i3 + 1]! - (pos[j3 + 1]! - prev[j3 + 1]!);
    const rz = pos[i3 + 2]! - prev[i3 + 2]! - (pos[j3 + 2]! - prev[j3 + 2]!);
    const rn = rx * nx + ry * ny + rz * nz;
    const tx = rx - rn * nx;
    const ty = ry - rn * ny;
    const tz = rz - rn * nz;
    const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (tl < 1e-12) return;
    const f =
      tl < MU_STATIC * 2 * pen ? 0.5 : Math.min(0.5, (MU_KINETIC * pen) / tl);
    pos[i3] = pos[i3]! - tx * f;
    pos[i3 + 1] = pos[i3 + 1]! - ty * f;
    pos[i3 + 2] = pos[i3 + 2]! - tz * f;
    pos[j3] = pos[j3]! + tx * f;
    pos[j3 + 1] = pos[j3 + 1]! + ty * f;
    pos[j3 + 2] = pos[j3 + 2]! + tz * f;
  }

  /**
   * Lists cross-fragment candidate pairs once per substep, in grid order, so
   * solver iterations walk a flat list. The margin covers motion during the
   * iterations. Returns false when the bounded buffer overflows.
   */
  function buildPairs(): boolean {
    pairCount = 0;
    const reach = contact + PAIR_MARGIN * spacing;
    const reach2 = reach * reach;
    for (let s = 0; s < count; s++) {
      const i = sorted[s]!;
      const c = cellOf[i]!;
      const cx = c % gnx;
      const cz = Math.floor(c / gnx) % gnz;
      const cy = Math.floor(c / (gnx * gnz));
      const ci = component[i]!;
      const i3 = i * 3;
      const xi = pos[i3]!;
      const yi = pos[i3 + 1]!;
      const zi = pos[i3 + 2]!;
      for (let oy = cy - 1; oy <= cy + 1; oy++) {
        if (oy < 0 || oy >= gny) continue;
        for (let oz = cz - 1; oz <= cz + 1; oz++) {
          if (oz < 0 || oz >= gnz) continue;
          const row = (oy * gnz + oz) * gnx;
          const x0 = Math.max(0, cx - 1);
          const x1 = Math.min(gnx - 1, cx + 1);
          const end = cellStart[row + x1 + 1]!;
          for (let k = cellStart[row + x0]!; k < end; k++) {
            const j = sorted[k]!;
            if (j <= i || component[j]! === ci) continue;
            const j3 = j * 3;
            const dx = xi - pos[j3]!;
            const dy = yi - pos[j3 + 1]!;
            const dz = zi - pos[j3 + 2]!;
            if (dx * dx + dy * dy + dz * dz >= reach2) continue;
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
    for (let s = 0; s < count; s++) {
      const i = sorted[s]!;
      const c = cellOf[i]!;
      const cx = c % gnx;
      const cz = Math.floor(c / gnx) % gnz;
      const cy = Math.floor(c / (gnx * gnz));
      const ci = component[i]!;
      for (let oy = cy - 1; oy <= cy + 1; oy++) {
        if (oy < 0 || oy >= gny) continue;
        for (let oz = cz - 1; oz <= cz + 1; oz++) {
          if (oz < 0 || oz >= gnz) continue;
          const row = (oy * gnz + oz) * gnx;
          const x0 = Math.max(0, cx - 1);
          const x1 = Math.min(gnx - 1, cx + 1);
          const end = cellStart[row + x1 + 1]!;
          for (let k = cellStart[row + x0]!; k < end; k++) {
            const j = sorted[k]!;
            if (j > i && component[j]! !== ci) resolvePair(i, j);
          }
        }
      }
    }
  }

  function solveBounds(friction: boolean): void {
    const lo = minY + half;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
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
      pos[i3] = clamp(pos[i3]!, minX + half, maxX - half);
      pos[i3 + 1] = clamp(pos[i3 + 1]!, lo, maxY - half);
      pos[i3 + 2] = clamp(pos[i3 + 2]!, minZ + half, maxZ - half);
    }
  }

  function substep(h: number): void {
    const damp = Math.max(0, 1 - DAMPING * h);
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      vel[i3 + 1] = vel[i3 + 1]! + GRAVITY * h;
      prev[i3] = pos[i3]!;
      prev[i3 + 1] = pos[i3 + 1]!;
      prev[i3 + 2] = pos[i3 + 2]!;
      pos[i3] = pos[i3]! + vel[i3]! * h;
      pos[i3 + 1] = pos[i3 + 1]! + vel[i3 + 1]! * h;
      pos[i3 + 2] = pos[i3 + 2]! + vel[i3 + 2]! * h;
    }
    const fragmented = componentCount > 1;
    let listed = false;
    if (fragmented) {
      buildGrid();
      listed = buildPairs();
    }
    for (let it = 0; it < ITERATIONS; it++) {
      if (listed) solvePairs();
      else if (fragmented) solveContacts();
      solveBounds(true);
      shapeMatch();
    }
    solveBounds(false);
    const inv = 1 / h;
    fragmentSpeed.fill(0, 0, componentCount);
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      let vx = (pos[i3]! - prev[i3]!) * inv * damp;
      let vy = (pos[i3 + 1]! - prev[i3 + 1]!) * inv * damp;
      let vz = (pos[i3 + 2]! - prev[i3 + 2]!) * inv * damp;
      const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (sp > MAX_SPEED) {
        const k = MAX_SPEED / sp;
        vx *= k;
        vy *= k;
        vz *= k;
      }
      vel[i3] = vx;
      vel[i3 + 1] = vy;
      vel[i3 + 2] = vz;
      const c = component[i]!;
      if (sp > fragmentSpeed[c]!) fragmentSpeed[c] = sp;
    }
    for (let i = 0; i < count; i++) {
      const fast = fragmentSpeed[component[i]!]!;
      if (fast >= SLEEP_SPEED) continue;
      const i3 = i * 3;
      if (fast < REST_SPEED) {
        pos[i3] = prev[i3]!;
        pos[i3 + 1] = prev[i3 + 1]!;
        pos[i3 + 2] = prev[i3 + 2]!;
      }
      vel[i3] = 0;
      vel[i3 + 1] = 0;
      vel[i3 + 2] = 0;
    }
  }

  /** Break bonds around an impact and kick nearby particles outward. */
  function hit(): void {
    const reach = input.radius * (0.6 + 0.4 * Math.min(1.5, input.strength));
    // Grains whose current centroid lies inside their seeded reach are
    // released along their whole boundary; the impact core also shatters
    // bonds inside grains.
    grainCentroid.fill(0);
    for (let i = 0; i < count; i++) {
      const g = grainOf[i]!;
      grainCentroid[g * 3] = grainCentroid[g * 3]! + pos[i * 3]!;
      grainCentroid[g * 3 + 1] = grainCentroid[g * 3 + 1]! + pos[i * 3 + 1]!;
      grainCentroid[g * 3 + 2] = grainCentroid[g * 3 + 2]! + pos[i * 3 + 2]!;
    }
    for (let g = 0; g < grains; g++) {
      const n = Math.max(1, grainSize[g]!);
      const d = Math.hypot(
        grainCentroid[g * 3]! / n - input.px,
        grainCentroid[g * 3 + 1]! / n - input.py,
        grainCentroid[g * 3 + 2]! / n - input.pz,
      );
      grainReleased[g] =
        grainSize[g]! > 0 && d < reach * grainReach[g]! ? 1 : 0;
    }
    const core = reach * CORE_REACH;
    let changed = false;
    for (let b = 0; b < bondCount; b++) {
      if (!intact[b]) continue;
      const a = bonds[b * 2]!;
      const c = bonds[b * 2 + 1]!;
      if (boundary[b]) {
        if (!grainReleased[grainOf[a]!] && !grainReleased[grainOf[c]!])
          continue;
      } else {
        const mx = (pos[a * 3]! + pos[c * 3]!) * 0.5 - input.px;
        const my = (pos[a * 3 + 1]! + pos[c * 3 + 1]!) * 0.5 - input.py;
        const mz = (pos[a * 3 + 2]! + pos[c * 3 + 2]!) * 0.5 - input.pz;
        if (Math.sqrt(mx * mx + my * my + mz * mz) >= core) continue;
      }
      intact[b] = 0;
      brokenCount++;
      brokenAt[a] = Math.min(255, brokenAt[a]! + 1);
      brokenAt[c] = Math.min(255, brokenAt[c]! + 1);
      changed = true;
    }
    const kick = IMPULSE * input.strength;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const ox = pos[i3]! - input.px;
      const oy = pos[i3 + 1]! - input.py;
      const oz = pos[i3 + 2]! - input.pz;
      const d = Math.sqrt(ox * ox + oy * oy + oz * oz);
      if (d >= reach) continue;
      const w = (1 - d / reach) * kick;
      const inv = d > 1e-9 ? 1 / d : 0;
      vel[i3] = vel[i3]! + ox * inv * w;
      vel[i3 + 1] = vel[i3 + 1]! + oy * inv * w + 0.3 * w;
      vel[i3 + 2] = vel[i3 + 2]! + oz * inv * w;
    }
    if (changed) {
      relabel();
      updateColors();
    }
    lastHitX = input.px;
    lastHitY = input.py;
    lastHitZ = input.pz;
    hitHeld = true;
  }

  /** Secondary: shove particles under the pointer; bodies follow rigidly. */
  function push(dt: number): void {
    const R = input.radius;
    const dl = Math.hypot(input.dx, input.dy, input.dz);
    const maxPush = 3;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const ox = pos[i3]! - input.px;
      const oy = pos[i3 + 1]! - input.py;
      const oz = pos[i3 + 2]! - input.pz;
      const d = Math.sqrt(ox * ox + oy * oy + oz * oz);
      if (d >= R) continue;
      const w = clamp((1 - d / R) * input.strength, 0, 1);
      if (dl > 1e-6) {
        const sp = Math.min(maxPush, dl / dt);
        const k = sp / dl;
        vel[i3] = vel[i3]! + (input.dx * k - vel[i3]!) * w;
        vel[i3 + 1] = vel[i3 + 1]! + (input.dy * k - vel[i3 + 1]!) * w;
        vel[i3 + 2] = vel[i3 + 2]! + (input.dz * k - vel[i3 + 2]!) * w;
      } else {
        const hl = Math.hypot(ox, oz);
        if (hl < 1e-9) continue;
        vel[i3] = vel[i3]! + (ox / hl) * 1.2 * w;
        vel[i3 + 2] = vel[i3 + 2]! + (oz / hl) * 1.2 * w;
      }
    }
  }

  function writeFrame(): void {
    for (let i = 0; i < count * 3; i++) positions[i] = pos[i]!;
  }

  function restore(): void {
    pos.set(rest);
    prev.set(rest);
    vel.fill(0);
    intact.fill(1);
    brokenAt.fill(0);
    brokenCount = 0;
    component.fill(0);
    quatSpare.fill(0);
    quat.fill(0);
    for (let c = 0; c < count; c++) {
      quat[c * 4] = 1;
      quatSpare[c * 4] = 1;
    }
    relabel();
    updateColors();
    hitHeld = false;
  }

  restore();
  writeFrame();

  const frame: MaterialFrame = {
    positions,
    colors,
    radii,
    count,
    style: 'volume',
    roughness: 0.06,
    metalness: 0,
    transmission: 0.85,
    opacity: 0.6,
  };

  return {
    id: 'ice',
    frame,
    spacing,
    bondCount,
    bonds,
    intact,
    component,
    rest,
    get brokenCount() {
      return brokenCount;
    },
    get componentCount() {
      return componentCount;
    },
    step(dt: number, interaction?: MaterialInteraction) {
      const t = clamp(finiteOr(dt, 0), 0, ICE_MAX_DT);
      if (t <= 0) return;
      if (interaction !== undefined && parseInteraction(interaction, input)) {
        if (input.phase === 'end') hitHeld = false;
        else if (input.strength > 0) {
          if (!input.primary) push(t);
          else if (input.phase === 'start' || !hitHeld) hit();
          else if (
            Math.hypot(
              input.px - lastHitX,
              input.py - lastHitY,
              input.pz - lastHitZ,
            ) > input.radius
          )
            hit();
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
