import type {
  MaterialEngine,
  MaterialFrame,
  MaterialInteraction,
  MaterialOptions,
} from './types.ts';

const CAP = 4096;
const INDEX_CAP = 8192 * 6;
const FLOOR_Y = -1.25;
const REST_Y = -1.08;
const SPAN = 3.2;
const POOL_RADIUS = SPAN / 2;
const MAX_DT = 1 / 30;
const HOME_X = 0.32;
const HOME_Y = 0.62;
const HOME_Z = -0.18;

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/** Square grid coordinate in [-1, 1] mapped onto a disc of `radius`. */
export function ferrofluidDisc(
  gx: number,
  gz: number,
  radius: number,
): [number, number] {
  const x = gx * Math.sqrt(Math.max(0, 1 - (gz * gz) / 2)) * radius;
  const z = gz * Math.sqrt(Math.max(0, 1 - (gx * gx) / 2)) * radius;
  return [x, z];
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Largest square grid whose surface plus floor skirt fits the budget. */
export function ferrofluidGrid(budget: number): number {
  const cap = Math.max(0, Math.min(CAP, Math.floor(finite(budget, CAP))));
  let cols = 0;
  for (let n = 2; n <= 80; n += 1) {
    const vertices = n * n + 4 * n - 4;
    const indices = (n - 1) * (n - 1) * 6 + (4 * n - 4) * 6;
    if (vertices > cap || indices > INDEX_CAP) break;
    cols = n;
  }
  return cols;
}

interface Magnet {
  x: number;
  y: number;
  z: number;
  polarity: number;
  gain: number;
}

export function createFerrofluid(options: MaterialOptions): MaterialEngine {
  const cols = ferrofluidGrid(options.budget);
  const rows = cols;
  const cells = cols * rows;
  const skirtCount = cols >= 2 ? 4 * cols - 4 : 0;
  const count = cells + skirtCount;
  const random = mulberry32(finite(options.seed, 1) || 1);
  const phaseA = random() * Math.PI * 2;
  const phaseB = random() * Math.PI * 2;
  const phaseC = random() * Math.PI * 2;
  const phaseD = random() * Math.PI * 2;

  const cellX = new Float32Array(cells);
  const cellZ = new Float32Array(cells);
  const height = new Float32Array(cells);
  const velocity = new Float32Array(cells);
  const offsetX = new Float32Array(cells);
  const offsetZ = new Float32Array(cells);
  const velocityX = new Float32Array(cells);
  const velocityZ = new Float32Array(cells);
  const restHeight = new Float32Array(cells);
  const skirtTop = new Int32Array(skirtCount);

  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) {
      const cell = iz * cols + ix;
      const gx = (ix / (cols - 1)) * 2 - 1;
      const gz = (iz / (rows - 1)) * 2 - 1;
      const [x, z] = ferrofluidDisc(gx, gz, POOL_RADIUS);
      cellX[cell] = x;
      cellZ[cell] = z;
      const radial = Math.min(1, Math.hypot(x, z) / POOL_RADIUS);
      const lip = Math.min(1, Math.max(0, (1.04 - radial) / 0.18));
      restHeight[cell] =
        FLOOR_Y + 0.035 + lip * 0.045 + (random() - 0.5) * 0.006;
    }
  }

  let skirt = 0;
  for (let ix = 0; ix < cols; ix += 1) skirtTop[skirt++] = ix;
  for (let iz = 1; iz < rows; iz += 1) {
    skirtTop[skirt++] = iz * cols + (cols - 1);
  }
  for (let ix = cols - 2; ix >= 0; ix -= 1) {
    skirtTop[skirt++] = (rows - 1) * cols + ix;
  }
  for (let iz = rows - 2; iz >= 1; iz -= 1) skirtTop[skirt++] = iz * cols;

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  const indices = buildIndices(cols, rows, skirtTop);
  const magnet: Magnet = {
    x: HOME_X,
    y: HOME_Y,
    z: HOME_Z,
    polarity: 1,
    gain: 1,
  };

  const frame: MaterialFrame = {
    positions,
    colors,
    radii,
    count,
    style: 'surface',
    indices,
    roughness: 0.2,
    metalness: 0.72,
    transmission: 0.03,
    opacity: 1,
  };

  function pattern(x: number, z: number): number {
    const frequency = 10.4;
    const a =
      Math.sin(frequency * x + phaseA) *
      Math.cos(frequency * z * 0.866 + phaseB);
    const b = Math.sin(frequency * (0.5 * x + 0.866 * z) + phaseC);
    const c = Math.cos(frequency * (0.5 * x - 0.866 * z) + phaseD);
    const mixed =
      Math.max(0, a) + Math.max(0, b * 0.85) + Math.max(0, c * 0.85);
    // Smooth peaks preserve pointed tips; clipping the lattice made flat towers.
    return Math.pow(mixed / 2.7, 3.2);
  }

  function liftAt(x: number, z: number): number {
    const dx = x - magnet.x;
    const dz = z - magnet.z;
    const horiz2 = dx * dx + dz * dz;
    const gap = Math.max(0.22, magnet.y - REST_Y);
    const dome = Math.exp(-horiz2 / (2 * 0.34 * 0.34));
    const radial = Math.min(1, Math.hypot(x, z) / POOL_RADIUS);
    const lip = clamp((1.02 - radial) / 0.2, 0, 1);
    const spikes = pattern(x, z) * lip;
    const forest = spikes * 1.25;
    const magnetic = (dome * (0.16 + spikes * 1.85) * magnet.gain * 1.05) / gap;
    return clamp(forest + magnet.polarity * magnetic, -0.4, 1.5);
  }

  function shade(cell: number, top: number): void {
    const ix = cell % cols;
    const iz = Math.floor(cell / cols);
    const west = height[iz * cols + Math.max(0, ix - 1)] ?? top;
    const east = height[iz * cols + Math.min(cols - 1, ix + 1)] ?? top;
    const north = height[Math.max(0, iz - 1) * cols + ix] ?? top;
    const south = height[Math.min(rows - 1, iz + 1) * cols + ix] ?? top;
    const slope = Math.abs(east - west) + Math.abs(south - north);
    const shine = clamp((top - REST_Y) * 0.28 + slope * 1.15, 0, 1);
    colors[cell * 3] = 0.03 + shine * 0.05;
    colors[cell * 3 + 1] = 0.036 + shine * 0.055;
    colors[cell * 3 + 2] = 0.052 + shine * 0.09;
    radii[cell] = 0.02;
  }

  function settleInitial(): void {
    magnet.x = HOME_X;
    magnet.y = HOME_Y;
    magnet.z = HOME_Z;
    magnet.polarity = 1;
    magnet.gain = 1;
    for (let cell = 0; cell < cells; cell += 1) {
      const x = cellX[cell] ?? 0;
      const z = cellZ[cell] ?? 0;
      const rest = restHeight[cell] ?? REST_Y;
      height[cell] = clamp(rest + liftAt(x, z), FLOOR_Y + 0.03, 1.7);
      velocity[cell] = 0;
      offsetX[cell] = 0;
      offsetZ[cell] = 0;
      velocityX[cell] = 0;
      velocityZ[cell] = 0;
    }
    writeSurface();
  }

  function writeSurface(): void {
    for (let cell = 0; cell < cells; cell += 1) {
      const x = (cellX[cell] ?? 0) + (offsetX[cell] ?? 0);
      const z = (cellZ[cell] ?? 0) + (offsetZ[cell] ?? 0);
      const top = height[cell] ?? REST_Y;
      positions[cell * 3] = x;
      positions[cell * 3 + 1] = top;
      positions[cell * 3 + 2] = z;
      shade(cell, top);
    }
    for (let edge = 0; edge < skirtCount; edge += 1) {
      const topIndex = skirtTop[edge] ?? 0;
      const vertex = cells + edge;
      positions[vertex * 3] = positions[topIndex * 3] ?? 0;
      positions[vertex * 3 + 1] = FLOOR_Y;
      positions[vertex * 3 + 2] = positions[topIndex * 3 + 2] ?? 0;
      colors[vertex * 3] = (colors[topIndex * 3] ?? 0.03) * 0.72;
      colors[vertex * 3 + 1] = (colors[topIndex * 3 + 1] ?? 0.036) * 0.72;
      colors[vertex * 3 + 2] = (colors[topIndex * 3 + 2] ?? 0.052) * 0.78;
      radii[vertex] = 0.02;
    }
  }

  function integrate(dt: number): void {
    const stiffness = 34;
    const damping = 11;
    const tension = 1.8;
    for (let iz = 0; iz < rows; iz += 1) {
      for (let ix = 0; ix < cols; ix += 1) {
        const cell = iz * cols + ix;
        const x = cellX[cell] ?? 0;
        const z = cellZ[cell] ?? 0;
        const rest = restHeight[cell] ?? REST_Y;
        const h = height[cell] ?? rest;
        const west = height[iz * cols + Math.max(0, ix - 1)] ?? h;
        const east = height[iz * cols + Math.min(cols - 1, ix + 1)] ?? h;
        const north = height[Math.max(0, iz - 1) * cols + ix] ?? h;
        const south = height[Math.min(rows - 1, iz + 1) * cols + ix] ?? h;
        const laplacian = (west + east + north + south) * 0.25 - h;
        const target = rest + liftAt(x, z);
        let v = velocity[cell] ?? 0;
        const accel =
          (target - h) * stiffness + laplacian * tension - v * damping;
        v = clamp(v + accel * dt, -2.5, 2.5);
        velocity[cell] = v;
        height[cell] = clamp(h + v * dt, FLOOR_Y + 0.028, 1.75);

        const dx = magnet.x - x;
        const dz = magnet.z - z;
        const horiz2 = dx * dx + dz * dz;
        const local = Math.exp(-horiz2 / (2 * 0.55 * 0.55));
        const pull = clamp(magnet.polarity * magnet.gain * local, -1.4, 1.4);
        let vx = velocityX[cell] ?? 0;
        let vz = velocityZ[cell] ?? 0;
        const ox = offsetX[cell] ?? 0;
        const oz = offsetZ[cell] ?? 0;
        const leanX = clamp(dx, -0.8, 0.8);
        const leanZ = clamp(dz, -0.8, 0.8);
        vx = clamp(
          vx + (leanX * pull * 1.6 - ox * 10 - vx * 6) * dt,
          -1.5,
          1.5,
        );
        vz = clamp(
          vz + (leanZ * pull * 1.6 - oz * 10 - vz * 6) * dt,
          -1.5,
          1.5,
        );
        velocityX[cell] = vx;
        velocityZ[cell] = vz;
        offsetX[cell] = clamp(ox + vx * dt, -0.05, 0.05);
        offsetZ[cell] = clamp(oz + vz * dt, -0.05, 0.05);
      }
    }
  }

  function followMagnet(dt: number, interaction?: MaterialInteraction): void {
    let targetX = HOME_X;
    let targetY = HOME_Y;
    let targetZ = HOME_Z;
    let targetPolarity = 1;
    let targetGain = 1;
    if (interaction) {
      targetX = clamp(finite(interaction.point[0], HOME_X), -2.2, 2.2);
      targetY = clamp(finite(interaction.point[1], HOME_Y), -0.4, 2.4);
      targetZ = clamp(finite(interaction.point[2], HOME_Z), -2.2, 2.2);
      targetPolarity = interaction.mode === 'secondary' ? -1 : 1;
      const strength = clamp(finite(interaction.strength, 0), 0, 4);
      const radius = clamp(finite(interaction.radius, 1), 0.05, 4);
      targetGain = clamp(strength * (0.45 + radius * 0.25), 0, 3.5);
      if (interaction.phase === 'end') targetGain *= 0.35;
    }
    const blend = 1 - Math.exp(-dt * 6);
    const maxStep = 2.8 * dt;
    magnet.x += clamp((targetX - magnet.x) * blend, -maxStep, maxStep);
    magnet.y += clamp((targetY - magnet.y) * blend, -maxStep, maxStep);
    magnet.z += clamp((targetZ - magnet.z) * blend, -maxStep, maxStep);
    magnet.polarity += (targetPolarity - magnet.polarity) * blend;
    magnet.gain += (targetGain - magnet.gain) * blend;
  }

  settleInitial();

  return {
    id: 'ferrofluid',
    frame,
    step(dt: number, interaction?: MaterialInteraction): void {
      if (count === 0) return;
      const stepDt = clamp(finite(dt, 0), 0, MAX_DT);
      if (stepDt === 0) return;
      followMagnet(stepDt, interaction);
      integrate(stepDt);
      writeSurface();
    },
    reset(): void {
      if (count === 0) return;
      settleInitial();
    },
  };
}

function buildIndices(
  cols: number,
  rows: number,
  skirtTop: Int32Array,
): Uint32Array {
  if (cols < 2) return new Uint32Array(0);
  const cells = cols * rows;
  const skirtCount = skirtTop.length;
  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6 + skirtCount * 6);
  let write = 0;
  for (let iz = 0; iz < rows - 1; iz += 1) {
    for (let ix = 0; ix < cols - 1; ix += 1) {
      const i00 = iz * cols + ix;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      indices[write++] = i00;
      indices[write++] = i10;
      indices[write++] = i11;
      indices[write++] = i00;
      indices[write++] = i11;
      indices[write++] = i01;
    }
  }
  for (let edge = 0; edge < skirtCount; edge += 1) {
    const next = (edge + 1) % skirtCount;
    const topA = skirtTop[edge] ?? 0;
    const topB = skirtTop[next] ?? 0;
    const floorA = cells + edge;
    const floorB = cells + next;
    indices[write++] = topA;
    indices[write++] = topB;
    indices[write++] = floorB;
    indices[write++] = topA;
    indices[write++] = floorB;
    indices[write++] = floorA;
  }
  return indices;
}
