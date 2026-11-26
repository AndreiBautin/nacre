import type {
  MaterialEngine,
  MaterialFrame,
  MaterialInteraction,
  MaterialOptions,
} from './types.ts';

const COLS = 32;
const ROWS = 32;
const LAYERS = 4;
const CELLS = COLS * ROWS;
const COUNT = CELLS * LAYERS;
const FLOOR_Y = -1.25;
const REST_Y = -0.55;
const SPAN = 3.2;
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

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Magnet {
  x: number;
  y: number;
  z: number;
  polarity: number;
  gain: number;
}

export function createFerrofluid(options: MaterialOptions): MaterialEngine {
  const budget = Math.max(0, Math.floor(finite(options.budget, COUNT)));
  const count = Math.min(COUNT, budget, 4096);
  const random = mulberry32(finite(options.seed, 1) || 1);
  const phaseA = random() * Math.PI * 2;
  const phaseB = random() * Math.PI * 2;
  const phaseC = random() * Math.PI * 2;
  const phaseD = random() * Math.PI * 2;

  const cellX = new Float32Array(CELLS);
  const cellZ = new Float32Array(CELLS);
  const height = new Float32Array(CELLS);
  const velocity = new Float32Array(CELLS);
  const offsetX = new Float32Array(CELLS);
  const offsetZ = new Float32Array(CELLS);
  const velocityX = new Float32Array(CELLS);
  const velocityZ = new Float32Array(CELLS);
  const restHeight = new Float32Array(CELLS);

  for (let iz = 0; iz < ROWS; iz += 1) {
    for (let ix = 0; ix < COLS; ix += 1) {
      const cell = iz * COLS + ix;
      cellX[cell] = -SPAN / 2 + (ix / (COLS - 1)) * SPAN;
      cellZ[cell] = -SPAN / 2 + (iz / (ROWS - 1)) * SPAN;
      restHeight[cell] = REST_Y + (random() - 0.5) * 0.012;
    }
  }

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const radii = new Float32Array(count);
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
    style: 'volume',
    roughness: 0.22,
    metalness: 0.88,
    transmission: 0.04,
    opacity: 1,
  };

  function pattern(x: number, z: number): number {
    const frequency = 4.35;
    const a =
      Math.sin(frequency * x + phaseA) *
      Math.cos(frequency * z * 0.866 + phaseB);
    const b = Math.sin(frequency * (0.5 * x + 0.866 * z) + phaseC);
    const c = Math.cos(frequency * (0.5 * x - 0.866 * z) + phaseD);
    const mixed = (a + b + c) / 3;
    return mixed > 0 ? mixed : mixed * 0.2;
  }

  function liftAt(x: number, z: number): number {
    const dx = x - magnet.x;
    const dz = z - magnet.z;
    const horiz2 = dx * dx + dz * dz;
    const gap = Math.max(0.28, magnet.y - REST_Y);
    const dome = Math.exp(-horiz2 / (2 * 0.5 * 0.5));
    const spikes = Math.max(0, pattern(x, z));
    const shape = dome * (0.42 + 0.58 * spikes);
    const field = (magnet.gain * 1.25 * shape) / gap;
    return clamp(magnet.polarity * field, -0.9, 1.6);
  }

  function settleInitial(): void {
    magnet.x = HOME_X;
    magnet.y = HOME_Y;
    magnet.z = HOME_Z;
    magnet.polarity = 1;
    magnet.gain = 1;
    for (let cell = 0; cell < CELLS; cell += 1) {
      const x = cellX[cell] ?? 0;
      const z = cellZ[cell] ?? 0;
      const rest = restHeight[cell] ?? REST_Y;
      height[cell] = clamp(rest + liftAt(x, z), FLOOR_Y + 0.08, 1.7);
      velocity[cell] = 0;
      offsetX[cell] = 0;
      offsetZ[cell] = 0;
      velocityX[cell] = 0;
      velocityZ[cell] = 0;
    }
    writeParticles();
  }

  function writeParticles(): void {
    for (let iz = 0; iz < ROWS; iz += 1) {
      for (let ix = 0; ix < COLS; ix += 1) {
        const cell = iz * COLS + ix;
        const x = (cellX[cell] ?? 0) + (offsetX[cell] ?? 0);
        const z = (cellZ[cell] ?? 0) + (offsetZ[cell] ?? 0);
        const top = height[cell] ?? REST_Y;
        const west = height[iz * COLS + Math.max(0, ix - 1)] ?? top;
        const east = height[iz * COLS + Math.min(COLS - 1, ix + 1)] ?? top;
        const north = height[Math.max(0, iz - 1) * COLS + ix] ?? top;
        const south = height[Math.min(ROWS - 1, iz + 1) * COLS + ix] ?? top;
        const slope = Math.abs(east - west) + Math.abs(south - north);
        const shine = clamp((top - REST_Y) * 0.45 + slope * 1.8, 0, 1);
        const red = 0.012 + shine * 0.07;
        const green = 0.016 + shine * 0.15;
        const blue = 0.024 + shine * 0.22;
        for (let layer = 0; layer < LAYERS; layer += 1) {
          const index = cell * LAYERS + layer;
          if (index >= count) return;
          const depth = (layer + 1) / LAYERS;
          const y = FLOOR_Y + (top - FLOOR_Y) * depth;
          positions[index * 3] = x;
          positions[index * 3 + 1] = y;
          positions[index * 3 + 2] = z;
          const shade = 0.45 + 0.55 * depth;
          colors[index * 3] = red * shade;
          colors[index * 3 + 1] = green * shade;
          colors[index * 3 + 2] = blue * shade;
          radii[index] = 0.045 + depth * 0.018;
        }
      }
    }
  }

  function integrate(dt: number): void {
    const stiffness = 22;
    const damping = 7.5;
    const tension = 14;
    for (let iz = 0; iz < ROWS; iz += 1) {
      for (let ix = 0; ix < COLS; ix += 1) {
        const cell = iz * COLS + ix;
        const x = cellX[cell] ?? 0;
        const z = cellZ[cell] ?? 0;
        const rest = restHeight[cell] ?? REST_Y;
        const h = height[cell] ?? rest;
        const west = height[iz * COLS + Math.max(0, ix - 1)] ?? h;
        const east = height[iz * COLS + Math.min(COLS - 1, ix + 1)] ?? h;
        const north = height[Math.max(0, iz - 1) * COLS + ix] ?? h;
        const south = height[Math.min(ROWS - 1, iz + 1) * COLS + ix] ?? h;
        const laplacian = (west + east + north + south) * 0.25 - h;
        const target = rest + liftAt(x, z);
        let v = velocity[cell] ?? 0;
        const accel =
          (target - h) * stiffness + laplacian * tension - v * damping;
        v = clamp(v + accel * dt, -2.5, 2.5);
        velocity[cell] = v;
        height[cell] = clamp(h + v * dt, FLOOR_Y + 0.06, 1.75);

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
        offsetX[cell] = clamp(ox + vx * dt, -0.28, 0.28);
        offsetZ[cell] = clamp(oz + vz * dt, -0.28, 0.28);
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
      const stepDt = clamp(finite(dt, 0), 0, MAX_DT);
      if (stepDt === 0) return;
      followMagnet(stepDt, interaction);
      integrate(stepDt);
      writeParticles();
    },
    reset(): void {
      settleInitial();
    },
  };
}
