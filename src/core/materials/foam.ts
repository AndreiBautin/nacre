import type {
  MaterialEngine,
  MaterialFrame,
  MaterialInteraction,
  MaterialOptions,
} from './types.ts';

const CAP = 480;
const HASH = 4096;
const MASK = HASH - 1;
const CELL = 0.42;
const MAX_DT = 1 / 30;
const MAX_SPEED = 1.6;
const FLOOR_Y = -0.95;
const CEIL_Y = 1.45;
const WALL = 1.45;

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

export function createFoam(options: MaterialOptions): MaterialEngine {
  const budget = Math.max(0, Math.floor(finite(options.budget, CAP)));
  const count = Math.min(CAP, budget, 8192);
  const seed = Number.isFinite(options.seed) ? options.seed >>> 0 : 1;

  const px = new Float32Array(count);
  const py = new Float32Array(count);
  const pz = new Float32Array(count);
  const vx = new Float32Array(count);
  const vy = new Float32Array(count);
  const vz = new Float32Array(count);
  const radius = new Float32Array(count);
  const rest = new Float32Array(count);
  const baseRest = new Float32Array(count);
  const tint = new Float32Array(count);
  const cool = new Float32Array(count);
  const homeX = new Float32Array(count);
  const homeY = new Float32Array(count);
  const homeZ = new Float32Array(count);
  const homeRadius = new Float32Array(count);
  const popped = new Float32Array(count);

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  const head = new Int32Array(HASH);
  const next = new Int32Array(count);
  const ax = new Float32Array(count);
  const ay = new Float32Array(count);
  const az = new Float32Array(count);
  const pressure = new Float32Array(count);

  const frame: MaterialFrame = {
    positions,
    colors,
    radii,
    count,
    style: 'bubbles',
    roughness: 0.08,
    metalness: 0.02,
    transmission: 0.72,
    opacity: 0.78,
  };

  function placeAll(random: () => number): void {
    for (let index = 0; index < count; index += 1) {
      const cluster = index % 3;
      const centerX = cluster === 0 ? -0.22 : cluster === 1 ? 0.28 : 0.02;
      const centerY = cluster === 2 ? 0.15 : -0.28;
      const centerZ = cluster === 1 ? 0.18 : cluster === 2 ? -0.2 : 0.02;
      const ang = random() * Math.PI * 2;
      const lift = Math.acos(clamp(random() * 2 - 1, -1, 1));
      const reach = 0.72 * Math.cbrt(random());
      const x = centerX + Math.sin(lift) * Math.cos(ang) * reach;
      const y = centerY + Math.cos(lift) * reach * 0.85;
      const z = centerZ + Math.sin(lift) * Math.sin(ang) * reach;
      const size = 0.055 + random() * 0.075;
      const accent = cluster === 1 || index % 11 === 0 ? 1 : 0;
      px[index] = x;
      py[index] = y;
      pz[index] = z;
      vx[index] = 0;
      vy[index] = 0;
      vz[index] = 0;
      radius[index] = size;
      rest[index] = size;
      baseRest[index] = size;
      tint[index] = accent;
      cool[index] = random();
      homeX[index] = x;
      homeY[index] = y;
      homeZ[index] = z;
      homeRadius[index] = size;
      popped[index] = 0;
    }
  }

  function publish(): void {
    for (let index = 0; index < count; index += 1) {
      const size = radius[index] ?? 0.06;
      const accent = tint[index] ?? 0;
      const mix = cool[index] ?? 0;
      positions[index * 3] = px[index] ?? 0;
      positions[index * 3 + 1] = py[index] ?? 0;
      positions[index * 3 + 2] = pz[index] ?? 0;
      const squeeze = clamp(
        size / Math.max(baseRest[index] ?? size, 0.04),
        0.45,
        1.35,
      );
      if (accent > 0.5) {
        colors[index * 3] = 0.25 + mix * 0.12;
        colors[index * 3 + 1] = 0.72 + squeeze * 0.12;
        colors[index * 3 + 2] = 0.78;
      } else {
        colors[index * 3] = 0.45 + mix * 0.15;
        colors[index * 3 + 1] = 0.82 * squeeze;
        colors[index * 3 + 2] = 0.62 + mix * 0.1;
      }
      radii[index] = size;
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

  function recycle(index: number): void {
    const ang = (index % 16) * 0.39;
    px[index] = (homeX[index] ?? 0) * 0.35 + Math.cos(ang) * 0.08;
    py[index] = FLOOR_Y + 0.12 + (index % 5) * 0.03;
    pz[index] = (homeZ[index] ?? 0) * 0.35 + Math.sin(ang) * 0.08;
    vx[index] = 0;
    vy[index] = 0.15;
    vz[index] = 0;
    const born = Math.max(0.04, (baseRest[index] ?? 0.08) * 0.45);
    radius[index] = born;
    rest[index] = baseRest[index] ?? born;
    popped[index] = 0;
  }

  function interact(interaction: MaterialInteraction, dt: number): void {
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
    const radiusReach = clamp(finite(interaction.radius, 0.45), 0.05, 2);
    const strength = clamp(finite(interaction.strength, 1), -4, 4);
    const deltaX = clamp(finite(interaction.delta[0], 0), -1.2, 1.2);
    const deltaY = clamp(finite(interaction.delta[1], 0), -1.2, 1.2);
    const deltaZ = clamp(finite(interaction.delta[2], 0), -1.2, 1.2);
    const reach2 = radiusReach * radiusReach;
    for (let index = 0; index < count; index += 1) {
      const dx = (px[index] ?? 0) - pointX;
      const dy = (py[index] ?? 0) - pointY;
      const dz = (pz[index] ?? 0) - pointZ;
      const dist2 = dx * dx + dy * dy + dz * dz;
      if (dist2 > reach2) continue;
      const dist = Math.sqrt(dist2);
      const fall = 1 - dist / radiusReach;
      if (interaction.mode === 'primary' && interaction.phase !== 'move') {
        radius[index] = 0.028;
        rest[index] = 0.04;
        popped[index] = 1;
        vy[index] = (vy[index] ?? 0) + 0.7 * fall;
        vx[index] = (vx[index] ?? 0) + (dx / Math.max(dist, 0.04)) * 0.25;
        vz[index] = (vz[index] ?? 0) + (dz / Math.max(dist, 0.04)) * 0.25;
      } else if (interaction.mode === 'primary') {
        vx[index] = (vx[index] ?? 0) + deltaX * fall * strength * 2.5;
        vy[index] = (vy[index] ?? 0) + deltaY * fall * strength * 2.5;
        vz[index] = (vz[index] ?? 0) + deltaZ * fall * strength * 2.5;
      } else {
        const grown =
          (rest[index] ?? 0.08) + Math.abs(strength) * fall * dt * 0.85;
        rest[index] = clamp(grown, 0.04, 0.34);
      }
    }
  }

  function integrate(dt: number): void {
    ax.fill(0);
    ay.fill(0);
    az.fill(0);
    pressure.fill(0);
    for (let index = 0; index < count; index += 1) {
      ay[index] = -1.35 + (radius[index] ?? 0.08) * 1.1;
      const x = px[index] ?? 0;
      const y = py[index] ?? 0;
      const z = pz[index] ?? 0;
      if (y < FLOOR_Y) ay[index] = (ay[index] ?? 0) + (FLOOR_Y - y) * 48;
      if (y > CEIL_Y) ay[index] = (ay[index] ?? 0) - (y - CEIL_Y) * 36;
      if (x > WALL) ax[index] = -(x - WALL) * 28;
      if (x < -WALL) ax[index] = -(x + WALL) * 28;
      if (z > WALL) az[index] = -(z - WALL) * 28;
      if (z < -WALL) az[index] = -(z + WALL) * 28;
      const ix = Math.floor(x / CELL);
      const iy = Math.floor(y / CELL);
      const iz = Math.floor(z / CELL);
      const selfR = radius[index] ?? 0.08;
      let seen = 0;
      for (let oz = -1; oz <= 1; oz += 1) {
        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            let cursor = head[hashCoord(ix + ox, iy + oy, iz + oz)] ?? -1;
            while (cursor >= 0 && seen < 16) {
              if (cursor > index) {
                seen += 1;
                const dx = x - (px[cursor] ?? 0);
                const dy = y - (py[cursor] ?? 0);
                const dz = z - (pz[cursor] ?? 0);
                const dist2 = dx * dx + dy * dy + dz * dz;
                const otherR = radius[cursor] ?? 0.08;
                const reach = selfR + otherR;
                if (dist2 < reach * reach && dist2 > 1e-8) {
                  const dist = Math.sqrt(dist2);
                  const overlap = reach - dist;
                  const nx = dx / dist;
                  const ny = dy / dist;
                  const nz = dz / dist;
                  const push = overlap * 42;
                  ax[index] = (ax[index] ?? 0) + nx * push;
                  ay[index] = (ay[index] ?? 0) + ny * push;
                  az[index] = (az[index] ?? 0) + nz * push;
                  ax[cursor] = (ax[cursor] ?? 0) - nx * push;
                  ay[cursor] = (ay[cursor] ?? 0) - ny * push;
                  az[cursor] = (az[cursor] ?? 0) - nz * push;
                  pressure[index] = (pressure[index] ?? 0) + overlap;
                  pressure[cursor] = (pressure[cursor] ?? 0) + overlap;
                }
              }
              cursor = next[cursor] ?? -1;
            }
          }
        }
      }
    }
    for (let index = 0; index < count; index += 1) {
      if ((popped[index] ?? 0) > 0.5) {
        popped[index] = (popped[index] ?? 0) + dt;
        radius[index] = Math.max(
          0.02,
          (radius[index] ?? 0.02) * Math.exp(-3 * dt),
        );
        if ((popped[index] ?? 0) > 0.28) recycle(index);
      } else {
        const crowded = pressure[index] ?? 0;
        const target = clamp(
          (rest[index] ?? 0.08) / (1 + crowded * 2.4),
          0.03,
          0.34,
        );
        const current = radius[index] ?? target;
        radius[index] = current + (target - current) * Math.min(1, 5 * dt);
        const relaxed = rest[index] ?? 0.08;
        const natural = baseRest[index] ?? relaxed;
        if (relaxed > natural) {
          rest[index] = relaxed + (natural - relaxed) * Math.min(1, 0.35 * dt);
        }
      }
      let nextVx = (vx[index] ?? 0) + (ax[index] ?? 0) * dt;
      let nextVy = (vy[index] ?? 0) + (ay[index] ?? 0) * dt;
      let nextVz = (vz[index] ?? 0) + (az[index] ?? 0) * dt;
      const drag = 1 / (1 + 3.4 * dt);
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
      const x = clamp(
        (px[index] ?? 0) + nextVx * dt,
        -WALL - 0.05,
        WALL + 0.05,
      );
      const y = clamp(
        (py[index] ?? 0) + nextVy * dt,
        FLOOR_Y - 0.02,
        CEIL_Y + 0.05,
      );
      const z = clamp(
        (pz[index] ?? 0) + nextVz * dt,
        -WALL - 0.05,
        WALL + 0.05,
      );
      px[index] = x;
      py[index] = y;
      pz[index] = z;
      vx[index] = nextVx;
      vy[index] = nextVy;
      vz[index] = nextVz;
    }
  }

  const random = mulberry32(seed || 1);
  placeAll(random);
  publish();

  return {
    id: 'foam',
    frame,
    step(dt: number, interaction?: MaterialInteraction): void {
      if (count === 0) return;
      if (!Number.isFinite(dt) || dt <= 0) return;
      const stepDt = Math.min(dt, MAX_DT);
      if (interaction) interact(interaction, stepDt);
      rebuild();
      integrate(stepDt);
      publish();
    },
    reset(): void {
      for (let index = 0; index < count; index += 1) {
        px[index] = homeX[index] ?? 0;
        py[index] = homeY[index] ?? 0;
        pz[index] = homeZ[index] ?? 0;
        vx[index] = 0;
        vy[index] = 0;
        vz[index] = 0;
        const size = homeRadius[index] ?? 0.08;
        radius[index] = size;
        rest[index] = size;
        popped[index] = 0;
      }
      publish();
    },
  };
}
