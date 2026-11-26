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
  const grabWeights = new Float32Array(count);
  const grabOffsets = new Float32Array(count * 3);
  const grabTarget = new Float32Array(3);
  let grabbed = false;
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
  const inverseSupport = 1 / support;
  const inverseSpacing = 1 / spacing;
  const supportSquared = support * support;
  const dimension = Math.ceil(6 / support) + 3;
  const planeSize = dimension * dimension;
  const heads = new Int32Array(dimension ** 3);
  const links = new Int32Array(count);
  const cells = new Int32Array(count * 3);
  function integrate(dt: number, input?: MaterialInteraction): void {
    heads.fill(-1);
    forces.fill(0);
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      const x = Math.floor((positions[k]! + 3) * inverseSupport) + 1;
      const y = Math.floor((positions[k + 1]! + 3) * inverseSupport) + 1;
      const z = Math.floor((positions[k + 2]! + 3) * inverseSupport) + 1;
      cells[k] = x;
      cells[k + 1] = y;
      cells[k + 2] = z;
      const key = x + y * dimension + z * planeSize;
      links[i] = heads[key]!;
      heads[key] = i;
      forces[k + 1] = -2.8;
    }
    for (let i = 0; i < count; i++) {
      const a = i * 3;
      const cx = cells[a]!;
      const cy = cells[a + 1]!;
      const cz = cells[a + 2]!;
      let visited = 0;
      neighbors: for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const key = cx + dx + (cy + dy) * dimension + (cz + dz) * planeSize;
            for (let j = heads[key]!; j >= 0; j = links[j]!) {
              if (j <= i) continue;
              const b = j * 3;
              const rx = positions[b]! - positions[a]!;
              const ry = positions[b + 1]! - positions[a + 1]!;
              const rz = positions[b + 2]! - positions[a + 2]!;
              const squared = rx * rx + ry * ry + rz * rz;
              if (squared > supportSquared || squared < 1e-12) continue;
              const distance = Math.sqrt(squared);
              visited++;
              const q = distance * inverseSpacing;
              const magnitude =
                q < 0.85
                  ? -(0.85 - q) * 38
                  : (1 - distance * inverseSupport) * 3;
              const force = magnitude / distance;
              const viscosity = 0.22 * (1 - distance * inverseSupport);
              const fx = rx * force + (velocity[b]! - velocity[a]!) * viscosity;
              const fy =
                ry * force + (velocity[b + 1]! - velocity[a + 1]!) * viscosity;
              const fz =
                rz * force + (velocity[b + 2]! - velocity[a + 2]!) * viscosity;
              forces[a] = forces[a]! + fx;
              forces[b] = forces[b]! - fx;
              forces[a + 1] = forces[a + 1]! + fy;
              forces[b + 1] = forces[b + 1]! - fy;
              forces[a + 2] = forces[a + 2]! + fz;
              forces[b + 2] = forces[b + 2]! - fz;
              if (visited >= 96) break neighbors;
            }
          }
        }
      }
      if (input && input.phase !== 'end' && !grabbed) {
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
    const decay = Math.exp(-1.5 * dt);
    for (let i = 0; i < count; i++) {
      for (let axis = 0; axis < 3; axis++) {
        const k = i * 3 + axis;
        velocity[k] = clamp((velocity[k]! + forces[k]! * dt) * decay, -5, 5);
        const minimum = axis === 1 ? -1.25 : -2.3;
        const maximum = axis === 1 ? 2.5 : 2.3;
        const next = finite(positions[k]! + velocity[k]! * dt);
        positions[k] = clamp(next, minimum, maximum);
        if (next < minimum || next > maximum) velocity[k] *= -0.12;
        if (grabbed && grabWeights[i]! > 0) {
          const destination = clamp(
            grabTarget[axis]! + grabOffsets[k]!,
            minimum,
            maximum,
          );
          positions[k] =
            positions[k]! +
            (destination - positions[k]!) * grabWeights[i]! * 0.5;
        }
      }
    }
  }
  return {
    id: 'liquid-metal',
    frame,
    reset() {
      positions.set(initial);
      velocity.fill(0);
      grabWeights.fill(0);
      grabbed = false;
    },
    step(dt, input) {
      const bounded = timestep(dt);
      if (!bounded) return;
      if (input) {
        if (input.phase === 'end' || input.mode !== 'primary') {
          grabbed = false;
          grabWeights.fill(0);
        } else {
          for (let axis = 0; axis < 3; axis++)
            grabTarget[axis] = clamp(finite(input.point[axis]!), -2.2, 2.2);
          if (input.phase === 'start') {
            grabbed = true;
            for (let i = 0; i < count; i++) {
              const k = i * 3;
              grabWeights[i] = Math.sqrt(
                brushWeight(
                  positions[k]!,
                  positions[k + 1]!,
                  positions[k + 2]!,
                  input,
                ),
              );
              for (let axis = 0; axis < 3; axis++)
                grabOffsets[k + axis] =
                  positions[k + axis]! - grabTarget[axis]!;
            }
          }
        }
      }
      // The bounded force solver needs a second substep only on slower frames.
      const steps = bounded > 1 / 50 ? 2 : 1;
      integrate(bounded / steps, input);
      if (steps === 2) integrate(bounded / steps);
    },
  };
}
