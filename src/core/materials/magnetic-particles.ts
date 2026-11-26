import type {
  MaterialEngine,
  MaterialFrame,
  MaterialInteraction,
  MaterialOptions,
} from './types.ts';

const CAP = 4096;
const FLOOR_Y = -1.25;
const HALF = 2.35;
const TOP_Y = 2.15;
const MAX_DT = 1 / 30;
const CELL = 0.26;
const GRID = 24;
const ORIGIN = -2.5;
const HEADS = GRID * GRID * GRID;
const LINK = 0.26;
const CORE = 0.072;
const RELAX_STEPS = 10;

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

export function createMagneticParticles(
  options: MaterialOptions,
): MaterialEngine {
  const budget = Math.max(0, Math.floor(finite(options.budget, CAP)));
  const count = Math.min(CAP, budget);
  const seed = finite(options.seed, 1) || 1;

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  const velocity = new Float32Array(count * 3);
  const force = new Float32Array(count * 3);
  const head = new Int32Array(HEADS);
  const next = new Int32Array(count);
  const nearest = new Int32Array(count);

  const frame: MaterialFrame = {
    positions,
    colors,
    radii,
    count,
    style: 'grains',
    roughness: 0.34,
    metalness: 0.94,
    transmission: 0.02,
    opacity: 1,
  };

  const magnet: Magnet = { x: 0, y: 0.4, z: 0, polarity: 0, gain: 0 };

  function cellIndex(x: number, y: number, z: number): number {
    const ix = clamp(Math.floor((x - ORIGIN) / CELL), 0, GRID - 1);
    const iy = clamp(Math.floor((y - ORIGIN) / CELL), 0, GRID - 1);
    const iz = clamp(Math.floor((z - ORIGIN) / CELL), 0, GRID - 1);
    return ix + GRID * (iy + GRID * iz);
  }

  function buildGrid(): void {
    head.fill(-1);
    for (let i = 0; i < count; i += 1) {
      const c = cellIndex(
        positions[i * 3] ?? 0,
        positions[i * 3 + 1] ?? 0,
        positions[i * 3 + 2] ?? 0,
      );
      next[i] = head[c] ?? -1;
      head[c] = i;
    }
  }

  function readMagnet(interaction?: MaterialInteraction): void {
    if (!interaction) {
      magnet.polarity = 0;
      magnet.gain = 0;
      return;
    }
    magnet.x = clamp(finite(interaction.point[0], 0), -HALF, HALF);
    magnet.y = clamp(finite(interaction.point[1], 0.2), FLOOR_Y, TOP_Y);
    magnet.z = clamp(finite(interaction.point[2], 0), -HALF, HALF);
    const radius = clamp(finite(interaction.radius, 0.6), 0.08, 2.4);
    const strength = clamp(Math.abs(finite(interaction.strength, 1)), 0, 6);
    magnet.polarity = interaction.mode === 'secondary' ? -1 : 1;
    const end = interaction.phase === 'end' ? 0.25 : 1;
    magnet.gain = strength * end * clamp(radius, 0.2, 1.4);
  }

  function accumulate(i: number): void {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;
    let ax = 0;
    let ay = -3.2;
    let az = 0;

    const mdx = magnet.x - x;
    const mdy = magnet.y - y;
    const mdz = magnet.z - z;
    const md = Math.sqrt(mdx * mdx + mdy * mdy + mdz * mdz) + 1e-4;
    const invMd = 1 / md;
    const bx = mdx * invMd;
    const by = mdy * invMd;
    const bz = mdz * invMd;
    if (magnet.gain > 0 && magnet.polarity !== 0) {
      const falloff = magnet.gain / (md + 0.45);
      let pull = magnet.polarity * falloff * 0.62;
      if (magnet.polarity > 0 && md < 0.12) pull = -(0.12 - md) * 90;
      ax += bx * pull;
      ay += by * pull;
      az += bz * pull;
    }

    const ix = clamp(Math.floor((x - ORIGIN) / CELL), 0, GRID - 1);
    const iy = clamp(Math.floor((y - ORIGIN) / CELL), 0, GRID - 1);
    const iz = clamp(Math.floor((z - ORIGIN) / CELL), 0, GRID - 1);
    let bestJ = -1;
    let bestS = -1;
    let secondJ = -1;
    let secondS = -1;
    for (let oz = -1; oz <= 1; oz += 1) {
      const gz = iz + oz;
      if (gz < 0 || gz >= GRID) continue;
      for (let oy = -1; oy <= 1; oy += 1) {
        const gy = iy + oy;
        if (gy < 0 || gy >= GRID) continue;
        for (let ox = -1; ox <= 1; ox += 1) {
          const gx = ix + ox;
          if (gx < 0 || gx >= GRID) continue;
          let j = head[gx + GRID * (gy + GRID * gz)] ?? -1;
          while (j !== -1) {
            const linked = next[j] ?? -1;
            if (j !== i) {
              const dx = (positions[j * 3] ?? 0) - x;
              const dy = (positions[j * 3 + 1] ?? 0) - y;
              const dz = (positions[j * 3 + 2] ?? 0) - z;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < LINK * LINK && d2 > 1e-8) {
                const dist = Math.sqrt(d2);
                const inv = 1 / dist;
                const nx = dx * inv;
                const ny = dy * inv;
                const nz = dz * inv;
                if (j > i && dist < CORE * 1.35) {
                  const push = (CORE * 1.35 - dist) * 90;
                  ax -= nx * push;
                  ay -= ny * push;
                  az -= nz * push;
                  force[j * 3] = (force[j * 3] ?? 0) + nx * push;
                  force[j * 3 + 1] = (force[j * 3 + 1] ?? 0) + ny * push;
                  force[j * 3 + 2] = (force[j * 3 + 2] ?? 0) + nz * push;
                }
                if (magnet.gain > 0) {
                  const score = Math.abs(nx * bx + ny * by + nz * bz);
                  if (j > i && score < 0.55 && dist < 0.17) {
                    const shove = (0.17 - dist) * 10 * (1 - score);
                    ax -= nx * shove;
                    ay -= ny * shove;
                    az -= nz * shove;
                    force[j * 3] = (force[j * 3] ?? 0) + nx * shove;
                    force[j * 3 + 1] = (force[j * 3 + 1] ?? 0) + ny * shove;
                    force[j * 3 + 2] = (force[j * 3 + 2] ?? 0) + nz * shove;
                  }
                  if (score > bestS) {
                    secondS = bestS;
                    secondJ = bestJ;
                    bestS = score;
                    bestJ = j;
                  } else if (score > secondS) {
                    secondS = score;
                    secondJ = j;
                  }
                }
              }
            }
            j = linked;
          }
        }
      }
    }
    if (magnet.gain > 0) {
      const bondK = 36 + magnet.gain * 24;
      for (const j of [bestJ, secondJ]) {
        if (j < 0) continue;
        const dx = (positions[j * 3] ?? 0) - x;
        const dy = (positions[j * 3 + 1] ?? 0) - y;
        const dz = (positions[j * 3 + 2] ?? 0) - z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6;
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;
        const dot = nx * bx + ny * by + nz * bz;
        const along = dot * dot;
        const sign = dot >= 0 ? 1 : -1;
        const spring = (dist - 0.1) * bondK * 0.5;
        const steer = (1 - along) * 28;
        const fx = nx * spring + (nx - bx * sign) * steer;
        const fy = ny * spring + (ny - by * sign) * steer;
        const fz = nz * spring + (nz - bz * sign) * steer;
        ax += fx;
        ay += fy;
        az += fz;
        force[j * 3] = (force[j * 3] ?? 0) - fx;
        force[j * 3 + 1] = (force[j * 3 + 1] ?? 0) - fy;
        force[j * 3 + 2] = (force[j * 3 + 2] ?? 0) - fz;
      }
    }

    const edgeX = Math.abs(x) - (HALF - 0.08);
    const edgeZ = Math.abs(z) - (HALF - 0.08);
    if (edgeX > 0) ax -= Math.sign(x) * edgeX * 40;
    if (edgeZ > 0) az -= Math.sign(z) * edgeZ * 40;
    if (y < FLOOR_Y + 0.05) ay += (FLOOR_Y + 0.05 - y) * 80;

    force[i * 3] = (force[i * 3] ?? 0) + ax;
    force[i * 3 + 1] = (force[i * 3 + 1] ?? 0) + ay;
    force[i * 3 + 2] = (force[i * 3 + 2] ?? 0) + az;
  }

  function integrate(dt: number): void {
    force.fill(0);
    buildGrid();
    for (let i = 0; i < count; i += 1) accumulate(i);
    const damp = Math.exp(-3.4 * dt);
    for (let i = 0; i < count; i += 1) {
      let vx = (velocity[i * 3] ?? 0) * damp + (force[i * 3] ?? 0) * dt;
      let vy = (velocity[i * 3 + 1] ?? 0) * damp + (force[i * 3 + 1] ?? 0) * dt;
      let vz = (velocity[i * 3 + 2] ?? 0) * damp + (force[i * 3 + 2] ?? 0) * dt;
      const speed = Math.hypot(vx, vy, vz);
      if (speed > 3.2) {
        const scale = 3.2 / speed;
        vx *= scale;
        vy *= scale;
        vz *= scale;
      }
      let x = (positions[i * 3] ?? 0) + vx * dt;
      let y = (positions[i * 3 + 1] ?? 0) + vy * dt;
      let z = (positions[i * 3 + 2] ?? 0) + vz * dt;
      x = clamp(x, -HALF, HALF);
      z = clamp(z, -HALF, HALF);
      if (y < FLOOR_Y) {
        y = FLOOR_Y;
        vy = Math.max(0, vy) * 0.15;
      } else if (y > TOP_Y) {
        y = TOP_Y;
        vy = Math.min(0, vy);
      }
      if (x === -HALF || x === HALF) vx *= 0.2;
      if (z === -HALF || z === HALF) vz *= 0.2;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      velocity[i * 3] = vx;
      velocity[i * 3 + 1] = vy;
      velocity[i * 3 + 2] = vz;
    }
    alignBonds();
  }

  function alignBonds(): void {
    if (!(magnet.gain > 0) || count === 0) return;
    buildGrid();
    nearest.fill(-1);
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const ix = clamp(Math.floor((x - ORIGIN) / CELL), 0, GRID - 1);
      const iy = clamp(Math.floor((y - ORIGIN) / CELL), 0, GRID - 1);
      const iz = clamp(Math.floor((z - ORIGIN) / CELL), 0, GRID - 1);
      let best = LINK * LINK;
      let bestJ = -1;
      for (let oz = -1; oz <= 1; oz += 1) {
        const gz = iz + oz;
        if (gz < 0 || gz >= GRID) continue;
        for (let oy = -1; oy <= 1; oy += 1) {
          const gy = iy + oy;
          if (gy < 0 || gy >= GRID) continue;
          for (let ox = -1; ox <= 1; ox += 1) {
            const gx = ix + ox;
            if (gx < 0 || gx >= GRID) continue;
            let j = head[gx + GRID * (gy + GRID * gz)] ?? -1;
            while (j !== -1) {
              const linked = next[j] ?? -1;
              if (j !== i) {
                const dx = (positions[j * 3] ?? 0) - x;
                const dy = (positions[j * 3 + 1] ?? 0) - y;
                const dz = (positions[j * 3 + 2] ?? 0) - z;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 < best && d2 > 1e-8) {
                  best = d2;
                  bestJ = j;
                }
              }
              j = linked;
            }
          }
        }
      }
      nearest[i] = bestJ;
    }
    for (let i = 0; i < count; i += 1) {
      const j = nearest[i] ?? -1;
      if (j < 0) continue;
      if (j < i && nearest[j] === i) continue;
      const x = positions[i * 3] ?? 0;
      const y = positions[i * 3 + 1] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      const jx = positions[j * 3] ?? 0;
      const jy = positions[j * 3 + 1] ?? 0;
      const jz = positions[j * 3 + 2] ?? 0;
      const mdx = magnet.x - x;
      const mdy = magnet.y - y;
      const mdz = magnet.z - z;
      const md = Math.hypot(mdx, mdy, mdz) + 1e-6;
      const bx = mdx / md;
      const by = mdy / md;
      const bz = mdz / md;
      const dx = jx - x;
      const dy = jy - y;
      const dz = jz - z;
      const along = dx * bx + dy * by + dz * bz;
      const px = dx - bx * along;
      const py = dy - by * along;
      const pz = dz - bz * along;
      const shift = 0.42;
      const ix = clamp(x + px * shift, -HALF, HALF);
      const iy = clamp(y + py * shift, FLOOR_Y, TOP_Y);
      const iz = clamp(z + pz * shift, -HALF, HALF);
      const kx = clamp(jx - px * shift, -HALF, HALF);
      const ky = clamp(jy - py * shift, FLOOR_Y, TOP_Y);
      const kz = clamp(jz - pz * shift, -HALF, HALF);
      positions[i * 3] = ix;
      positions[i * 3 + 1] = iy;
      positions[i * 3 + 2] = iz;
      positions[j * 3] = kx;
      positions[j * 3 + 1] = ky;
      positions[j * 3 + 2] = kz;
    }
  }

  function reset(): void {
    const random = mulberry32(seed);
    magnet.x = 0;
    magnet.y = 0.35;
    magnet.z = 0;
    magnet.polarity = 0;
    magnet.gain = 0;
    for (let i = 0; i < count; i += 1) {
      const ring = Math.sqrt(random());
      const angle = random() * Math.PI * 2;
      const radius = 0.25 + ring * 1.85;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = FLOOR_Y + 0.02 + random() * 0.28;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      velocity[i * 3] = 0;
      velocity[i * 3 + 1] = 0;
      velocity[i * 3 + 2] = 0;
      const tint = random();
      colors[i * 3] = 0.55 + tint * 0.18;
      colors[i * 3 + 1] = 0.66 + tint * 0.12;
      colors[i * 3 + 2] = 0.74 + (1 - tint) * 0.16;
      radii[i] = 0.03 + random() * 0.018;
    }
    for (let step = 0; step < RELAX_STEPS; step += 1) integrate(MAX_DT);
    velocity.fill(0);
  }

  reset();

  return {
    id: 'magnetic-particles',
    frame,
    step(dt: number, interaction?: MaterialInteraction): void {
      const bounded = clamp(finite(dt, 0), 0, MAX_DT);
      readMagnet(interaction);
      if (bounded === 0 || count === 0) return;
      integrate(bounded);
    },
    reset,
  };
}
