import {
  brushWeight,
  budget,
  clamp,
  finite,
  seeded,
  timestep,
} from './numerics';
import type {
  MaterialEngine,
  MaterialFrame,
  MaterialInteraction,
  MaterialOptions,
} from './types';

/** Unbonded cohesive grains can separate into drops and join again. */
export function createLiquidMetal(options: MaterialOptions): MaterialEngine {
  const count = budget(options);
  const positions = new Float32Array(count * 3);
  const initial = new Float32Array(count * 3);
  const velocity = new Float32Array(count * 3);
  const forces = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const spacing = 1.5 / Math.cbrt(count / 3);
  const support = spacing * 2.2;
  const radii = new Float32Array(count).fill(spacing * 0.72);
  const random = seeded(options.seed);
  for (let i = 0; i < count; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    do {
      x = random() * 2 - 1;
      y = random() * 2 - 1;
      z = random() * 2 - 1;
    } while (x * x + y * y + z * z > 1);
    const drop = i % 3;
    initial.set(
      [x * 0.57 + (drop - 1) * 0.95, y * 0.57 + drop * 0.28, z * 0.57],
      i * 3,
    );
    colors.set([0.56, 0.65, 0.75], i * 3);
  }
  positions.set(initial);
  const frame: MaterialFrame = {
    positions,
    colors,
    radii,
    count,
    style: 'volume',
    roughness: 0.09,
    metalness: 1,
    transmission: 0,
    opacity: 1,
  };
  const cells = new Map<string, number[]>();
  const cellKey = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  function integrate(dt: number, input?: MaterialInteraction): void {
    cells.clear();
    forces.fill(0);
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      const key = cellKey(
        Math.floor(positions[k]! / support),
        Math.floor(positions[k + 1]! / support),
        Math.floor(positions[k + 2]! / support),
      );
      const list = cells.get(key);
      if (list) list.push(i);
      else cells.set(key, [i]);
      forces[k + 1] = -2.8;
    }
    for (let i = 0; i < count; i++) {
      const a = i * 3;
      const cx = Math.floor(positions[a]! / support);
      const cy = Math.floor(positions[a + 1]! / support);
      const cz = Math.floor(positions[a + 2]! / support);
      let visited = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const near = cells.get(cellKey(cx + dx, cy + dy, cz + dz));
            if (!near) continue;
            for (const j of near) {
              if (j <= i || visited >= 96) continue;
              const b = j * 3;
              const rx = positions[b]! - positions[a]!;
              const ry = positions[b + 1]! - positions[a + 1]!;
              const rz = positions[b + 2]! - positions[a + 2]!;
              const distance = Math.hypot(rx, ry, rz);
              if (distance > support || distance < 1e-6) continue;
              visited++;
              const q = distance / spacing;
              const magnitude =
                q < 0.85 ? -(0.85 - q) * 38 : (1 - distance / support) * 3;
              const force = magnitude / distance;
              const viscosity = 0.22 * (1 - distance / support);
              for (let axis = 0; axis < 3; axis++) {
                const direction = positions[b + axis]! - positions[a + axis]!;
                const f =
                  direction * force +
                  (velocity[b + axis]! - velocity[a + axis]!) * viscosity;
                forces[a + axis] = forces[a + axis]! + f;
                forces[b + axis] = forces[b + axis]! - f;
              }
            }
          }
        }
      }
      if (input && input.phase !== 'end') {
        const w =
          brushWeight(
            positions[a]!,
            positions[a + 1]!,
            positions[a + 2]!,
            input,
          ) * clamp(finite(input.strength, 1), 0, 3);
        for (let axis = 0; axis < 3; axis++) {
          const direction = positions[a + axis]! - finite(input.point[axis]!);
          velocity[a + axis] =
            velocity[a + axis]! +
            (input.mode === 'primary'
              ? clamp(finite(input.delta[axis]!), -0.4, 0.4) * 24
              : direction * 3) *
              w;
        }
      }
    }
    for (let i = 0; i < count; i++) {
      for (let axis = 0; axis < 3; axis++) {
        const k = i * 3 + axis;
        velocity[k] = clamp(
          (velocity[k]! + forces[k]! * dt) * Math.exp(-1.5 * dt),
          -5,
          5,
        );
        const minimum = axis === 1 ? -1.25 : -2.3;
        const maximum = axis === 1 ? 2.5 : 2.3;
        const next = finite(positions[k]! + velocity[k]! * dt);
        positions[k] = clamp(next, minimum, maximum);
        if (next < minimum || next > maximum) velocity[k] *= -0.12;
      }
    }
  }
  return {
    id: 'liquid-metal',
    frame,
    reset() {
      positions.set(initial);
      velocity.fill(0);
    },
    step(dt, input) {
      const bounded = timestep(dt);
      if (!bounded) return;
      integrate(bounded / 2, input);
      integrate(bounded / 2);
    },
  };
}
