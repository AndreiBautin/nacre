import type {
  MaterialEngine,
  MaterialFrame,
  MaterialInteraction,
  MaterialOptions,
} from './types.ts';

const CAP = 1536;
const HASH = 4096;
const MASK = HASH - 1;
const CELL = 0.34;
const MAX_DT = 1 / 30;
const MAX_SPEED = 1.85;
const BOUND_X = 1.7;
const BOUND_Z = 1.7;
const FLOOR_Y = -1.15;
const CEIL_Y = 1.75;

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

function hashCoord(ix: number, iy: number, iz: number): number {
  const h = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791);
  return (h >>> 0) & MASK;
}

interface Vortex {
  x: number;
  y: number;
  z: number;
  spin: number;
  radius: number;
}

export function createSmoke(options: MaterialOptions): MaterialEngine {
  const budget = Math.max(0, Math.floor(finite(options.budget, CAP)));
  const count = Math.min(CAP, budget, 8192);
  const seed = Number.isFinite(options.seed) ? options.seed >>> 0 : 1;

  const px = new Float32Array(count);
  const py = new Float32Array(count);
  const pz = new Float32Array(count);
  const vx = new Float32Array(count);
  const vy = new Float32Array(count);
  const vz = new Float32Array(count);
  const age = new Float32Array(count);
  const life = new Float32Array(count);
  const phase = new Float32Array(count);
  const lobe = new Float32Array(count);
  const homeX = new Float32Array(count);
  const homeY = new Float32Array(count);
  const homeZ = new Float32Array(count);
  const homeVx = new Float32Array(count);
  const homeVy = new Float32Array(count);
  const homeVz = new Float32Array(count);
  const homeAge = new Float32Array(count);

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  const head = new Int32Array(HASH);
  const next = new Int32Array(count);
  const field = new Float32Array(3);

  const vortices: Vortex[] = [
    { x: -0.38, y: 0.1, z: 0.05, spin: 0.55, radius: 0.72 },
    { x: 0.42, y: 0.25, z: -0.08, spin: -0.48, radius: 0.68 },
    { x: 0, y: 0.4, z: 0, spin: 0, radius: 0.55 },
    { x: 0, y: 0.4, z: 0, spin: 0, radius: 0.55 },
  ];
  const homeSpin = [0.55, -0.48, 0, 0];
  let cursorSlot = 2;

  const frame: MaterialFrame = {
    positions,
    colors,
    radii,
    count,
    style: 'vapor',
    roughness: 0.92,
    metalness: 0,
    transmission: 0.22,
    opacity: 0.42,
  };

  function place(index: number, random: () => number): void {
    const maxAge = 3.1 + random() * 1.7;
    const born = random() * maxAge;
    const side = index % 2 === 0 ? -1 : 1;
    const ang = random() * Math.PI * 2;
    const rise = born / maxAge;
    const rad = 0.08 + rise * (0.28 + random() * 0.45);
    const curl = side * rise * 2.6;
    const x = Math.cos(ang + curl) * rad + side * 0.28;
    const z = Math.sin(ang + curl) * rad * 0.85;
    const y = FLOOR_Y + 0.08 + rise * 2.35;
    life[index] = maxAge;
    phase[index] = ang;
    lobe[index] = side;
    age[index] = born;
    px[index] = x;
    py[index] = y;
    pz[index] = z;
    vx[index] = -Math.sin(ang + curl) * side * 0.18;
    vz[index] = Math.cos(ang + curl) * side * 0.12;
    vy[index] = 0.22 + random() * 0.28;
    homeX[index] = x;
    homeY[index] = y;
    homeZ[index] = z;
    homeVx[index] = vx[index] ?? 0;
    homeVy[index] = vy[index] ?? 0;
    homeVz[index] = vz[index] ?? 0;
    homeAge[index] = born;
  }

  function seedState(): void {
    const random = mulberry32(seed || 1);
    vortices[0] = {
      x: -0.38,
      y: 0.1,
      z: 0.05,
      spin: homeSpin[0] ?? 0,
      radius: 0.72,
    };
    vortices[1] = {
      x: 0.42,
      y: 0.25,
      z: -0.08,
      spin: homeSpin[1] ?? 0,
      radius: 0.68,
    };
    vortices[2] = { x: 0, y: 0.4, z: 0, spin: 0, radius: 0.55 };
    vortices[3] = { x: 0, y: 0.4, z: 0, spin: 0, radius: 0.55 };
    cursorSlot = 2;
    for (let index = 0; index < count; index += 1) place(index, random);
    publish();
  }

  function respawn(index: number): void {
    const ang = phase[index] ?? 0;
    const side = lobe[index] ?? 1;
    const rad = 0.06 + (index % 7) * 0.012;
    px[index] = Math.cos(ang) * rad + side * 0.22;
    py[index] = FLOOR_Y + 0.06;
    pz[index] = Math.sin(ang) * rad * 0.8;
    vx[index] = -Math.sin(ang) * side * 0.12;
    vz[index] = Math.cos(ang) * side * 0.1;
    vy[index] = 0.32 + (index % 5) * 0.03;
    age[index] = 0;
  }

  function publish(): void {
    for (let index = 0; index < count; index += 1) {
      const y = py[index] ?? 0;
      const lived = age[index] ?? 0;
      const span = life[index] ?? 1;
      const fade = clamp(lived / span, 0, 1);
      const lift = clamp((y - FLOOR_Y) / (CEIL_Y - FLOOR_Y), 0, 1);
      positions[index * 3] = px[index] ?? 0;
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = pz[index] ?? 0;
      colors[index * 3] = 0.32 + lift * 0.28 + fade * 0.12;
      colors[index * 3 + 1] = 0.42 + (1 - fade) * 0.16;
      colors[index * 3 + 2] = 0.78 + (1 - lift) * 0.14;
      const puff = 0.055 + fade * 0.07 + (index % 4) * 0.008;
      radii[index] = puff;
    }
  }

  function rebuild(): void {
    head.fill(-1);
    for (let index = 0; index < count; index += 1) {
      const ix = Math.floor((px[index] ?? 0) / CELL);
      const iy = Math.floor((py[index] ?? 0) / CELL);
      const iz = Math.floor((pz[index] ?? 0) / CELL);
      const slot = hashCoord(ix, iy, iz);
      next[index] = head[slot] ?? -1;
      head[slot] = index;
    }
  }

  function sampleField(index: number): void {
    const x = px[index] ?? 0;
    const y = py[index] ?? 0;
    const z = pz[index] ?? 0;
    const ix = Math.floor(x / CELL);
    const iy = Math.floor(y / CELL);
    const iz = Math.floor(z / CELL);
    let mx = 0;
    let my = 0;
    let mz = 0;
    let weight = 0;
    let seen = 0;
    for (let oz = -1; oz <= 1; oz += 1) {
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          let cursor = head[hashCoord(ix + ox, iy + oy, iz + oz)] ?? -1;
          while (cursor >= 0 && seen < 24) {
            seen += 1;
            if (cursor !== index) {
              const dx = x - (px[cursor] ?? 0);
              const dy = y - (py[cursor] ?? 0);
              const dz = z - (pz[cursor] ?? 0);
              const dist2 = dx * dx + dy * dy + dz * dz;
              if (dist2 < 0.42 * 0.42) {
                const influence = 1 - Math.sqrt(dist2) / 0.42;
                mx += (vx[cursor] ?? 0) * influence;
                my += (vy[cursor] ?? 0) * influence;
                mz += (vz[cursor] ?? 0) * influence;
                weight += influence;
              }
            }
            cursor = next[cursor] ?? -1;
          }
        }
      }
    }
    const inv = weight > 1e-4 ? 1 / weight : 0;
    let fx = (vx[index] ?? 0) * 0.45 + mx * inv * 0.55;
    let fy = (vy[index] ?? 0) * 0.45 + my * inv * 0.55;
    let fz = (vz[index] ?? 0) * 0.45 + mz * inv * 0.55;
    for (let vortex = 0; vortex < vortices.length; vortex += 1) {
      const field = vortices[vortex];
      if (!field || Math.abs(field.spin) < 1e-4) continue;
      const dx = x - field.x;
      const dy = y - field.y;
      const dz = z - field.z;
      const reach = field.radius;
      const dist2 = dx * dx + dy * dy + dz * dz;
      const fall = Math.exp(-dist2 / (2 * reach * reach));
      fx += -dz * field.spin * fall;
      fz += dx * field.spin * fall;
      fy += -dy * Math.abs(field.spin) * 0.08 * fall;
    }
    const height = clamp((y - FLOOR_Y) / (CEIL_Y - FLOOR_Y), 0, 1);
    fy += 0.42 * (1.05 - height * 0.75);
    const drift = phase[index] ?? 0;
    const lived = age[index] ?? 0;
    fx += Math.cos(drift + lived * 0.9) * 0.05 * (lobe[index] ?? 1);
    fz += Math.sin(drift * 1.3 + lived * 0.7) * 0.04;
    field[0] = fx;
    field[1] = fy;
    field[2] = fz;
  }

  function inject(interaction: MaterialInteraction): void {
    const pointX = interaction.point[0];
    const pointY = interaction.point[1];
    const pointZ = interaction.point[2];
    if (
      !Number.isFinite(pointX) ||
      !Number.isFinite(pointY) ||
      !Number.isFinite(pointZ)
    ) {
      return;
    }
    const deltaX = clamp(finite(interaction.delta[0], 0), -1.5, 1.5);
    const deltaY = clamp(finite(interaction.delta[1], 0), -1.5, 1.5);
    const deltaZ = clamp(finite(interaction.delta[2], 0), -1.5, 1.5);
    const radius = clamp(finite(interaction.radius, 0.6), 0.08, 2.2);
    const strength = clamp(finite(interaction.strength, 1), -4, 4);
    const sweep = Math.hypot(deltaX, deltaZ);
    if (
      interaction.mode === 'primary' &&
      interaction.phase === 'move' &&
      sweep > 1e-4
    ) {
      const slot = cursorSlot;
      cursorSlot = slot === 2 ? 3 : 2;
      const field = vortices[slot];
      if (field) {
        field.x = clamp(pointX, -BOUND_X, BOUND_X);
        field.y = clamp(pointY, FLOOR_Y, CEIL_Y);
        field.z = clamp(pointZ, -BOUND_Z, BOUND_Z);
        field.radius = radius;
        const sign = deltaX * 0.65 + deltaZ * 0.35 >= 0 ? 1 : -1;
        field.spin = clamp(sign * sweep * strength * 3.2, -2.4, 2.4);
      }
    }
    if (interaction.mode === 'secondary') {
      const field = vortices[2];
      if (field) {
        field.x = clamp(pointX, -BOUND_X, BOUND_X);
        field.y = clamp(pointY, FLOOR_Y, CEIL_Y);
        field.z = clamp(pointZ, -BOUND_Z, BOUND_Z);
        field.spin += clamp(strength, -2, 2) * 0.15;
        field.spin = clamp(field.spin, -2.4, 2.4);
      }
    }
    const reach2 = radius * radius;
    for (let index = 0; index < count; index += 1) {
      const dx = (px[index] ?? 0) - pointX;
      const dy = (py[index] ?? 0) - pointY;
      const dz = (pz[index] ?? 0) - pointZ;
      const dist2 = dx * dx + dy * dy + dz * dz;
      if (dist2 > reach2) continue;
      const fall = 1 - Math.sqrt(dist2) / radius;
      if (interaction.mode === 'primary') {
        vx[index] =
          (vx[index] ?? 0) +
          (-dz * Math.sign(strength || 1) * 1.4 + deltaX) * fall;
        vz[index] =
          (vz[index] ?? 0) +
          (dx * Math.sign(strength || 1) * 1.4 + deltaZ) * fall;
        vy[index] = (vy[index] ?? 0) + deltaY * 0.35 * fall;
      } else {
        vy[index] = (vy[index] ?? 0) + 0.85 * fall * Math.sign(strength || 1);
      }
    }
  }

  function integrate(dt: number): void {
    for (let vortex = 0; vortex < vortices.length; vortex += 1) {
      const field = vortices[vortex];
      if (!field) continue;
      if (vortex >= 2) field.spin *= Math.exp(-0.85 * dt);
      else
        field.spin +=
          ((homeSpin[vortex] ?? 0) - field.spin) * Math.min(1, dt * 0.35);
    }
    for (let index = 0; index < count; index += 1) {
      sampleField(index);
      const fx = field[0] ?? 0;
      const fy = field[1] ?? 0;
      const fz = field[2] ?? 0;
      let nextVx =
        (vx[index] ?? 0) + (fx - (vx[index] ?? 0)) * Math.min(1, 2.4 * dt);
      let nextVy =
        (vy[index] ?? 0) + (fy - (vy[index] ?? 0)) * Math.min(1, 2.4 * dt);
      let nextVz =
        (vz[index] ?? 0) + (fz - (vz[index] ?? 0)) * Math.min(1, 2.4 * dt);
      const drag = Math.exp(-0.28 * dt);
      nextVx *= drag;
      nextVy *= drag;
      nextVz *= drag;
      const speed = Math.hypot(nextVx, nextVy, nextVz);
      if (speed > MAX_SPEED) {
        const scale = MAX_SPEED / speed;
        nextVx *= scale;
        nextVy *= scale;
        nextVz *= scale;
      }
      let x = (px[index] ?? 0) + nextVx * dt;
      let y = (py[index] ?? 0) + nextVy * dt;
      let z = (pz[index] ?? 0) + nextVz * dt;
      const lived = (age[index] ?? 0) + dt;
      const span = life[index] ?? 1;
      const outside =
        Math.abs(x) > BOUND_X ||
        Math.abs(z) > BOUND_Z ||
        y > CEIL_Y ||
        y < FLOOR_Y;
      if (lived > span || outside) {
        respawn(index);
      } else {
        if (Math.abs(x) > BOUND_X - 0.15) nextVx -= x * 0.8;
        if (Math.abs(z) > BOUND_Z - 0.15) nextVz -= z * 0.8;
        x = clamp(x, -BOUND_X, BOUND_X);
        y = clamp(y, FLOOR_Y, CEIL_Y);
        z = clamp(z, -BOUND_Z, BOUND_Z);
        px[index] = x;
        py[index] = y;
        pz[index] = z;
        vx[index] = nextVx;
        vy[index] = nextVy;
        vz[index] = nextVz;
        age[index] = lived;
      }
    }
  }

  seedState();

  return {
    id: 'smoke',
    frame,
    step(dt: number, interaction?: MaterialInteraction): void {
      if (count === 0) return;
      if (!Number.isFinite(dt) || dt <= 0) return;
      const stepDt = Math.min(dt, MAX_DT);
      if (interaction) inject(interaction);
      rebuild();
      integrate(stepDt);
      publish();
    },
    reset(): void {
      vortices[0] = {
        x: -0.38,
        y: 0.1,
        z: 0.05,
        spin: homeSpin[0] ?? 0,
        radius: 0.72,
      };
      vortices[1] = {
        x: 0.42,
        y: 0.25,
        z: -0.08,
        spin: homeSpin[1] ?? 0,
        radius: 0.68,
      };
      vortices[2] = { x: 0, y: 0.4, z: 0, spin: 0, radius: 0.55 };
      vortices[3] = { x: 0, y: 0.4, z: 0, spin: 0, radius: 0.55 };
      cursorSlot = 2;
      for (let index = 0; index < count; index += 1) {
        px[index] = homeX[index] ?? 0;
        py[index] = homeY[index] ?? 0;
        pz[index] = homeZ[index] ?? 0;
        vx[index] = homeVx[index] ?? 0;
        vy[index] = homeVy[index] ?? 0;
        vz[index] = homeVz[index] ?? 0;
        age[index] = homeAge[index] ?? 0;
      }
      publish();
    },
  };
}
