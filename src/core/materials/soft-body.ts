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

/** Bond constraints model gel; plastic yield makes the clay retain local edits. */
export function createSoftBody(
  options: MaterialOptions,
  plastic: boolean,
  idleStir = true,
): MaterialEngine {
  const maximum = budget(options);
  const side = Math.max(
    4,
    Math.floor(Math.cbrt(maximum * (plastic ? 1.12 : 1.8))),
  );
  const spacing = 2 / side;
  const initial: number[] = [];
  const lattice = new Map<string, number>();
  const random = seeded(options.seed);
  for (let y = 0; y < side; y++) {
    for (let z = 0; z < side; z++) {
      for (let x = 0; x < side; x++) {
        const px = (x + 0.5) * spacing - 1;
        const py = (y + 0.5) * spacing - 1;
        const pz = (z + 0.5) * spacing - 1;
        const outside = plastic
          ? Math.hypot(
              Math.max(0, Math.abs(px) - 0.63),
              Math.max(0, Math.abs(py) - 0.63),
              Math.max(0, Math.abs(pz) - 0.63),
            ) > 0.24
          : px * px + py * py + pz * pz > 0.98;
        if (outside || initial.length / 3 >= maximum) continue;
        lattice.set(`${x},${y},${z}`, initial.length / 3);
        initial.push(
          px * (plastic ? 1 : 1.28) + (random() - 0.5) * spacing * 0.15,
          py * (plastic ? 0.88 : 0.6) -
            0.2 +
            (plastic ? 0 : Math.sin(px * 2.1) * 0.14),
          pz * (plastic ? 1 : 0.94) + (random() - 0.5) * spacing * 0.15,
        );
      }
    }
  }
  const positions = new Float32Array(initial);
  const count = positions.length / 3;
  const previous = new Float32Array(positions);
  const velocity = new Float32Array(positions.length);
  const colors = new Float32Array(positions.length);
  const radii = new Float32Array(count).fill(spacing * 1.02);
  const grabWeights = new Float32Array(count);
  const grabOffsets = new Float32Array(count * 3);
  const target = new Float32Array(3);
  let grabbed = false;
  let simulatedTime = 0;
  for (let i = 0; i < count; i++) {
    colors.set(plastic ? [0.3, 0.23, 0.43] : [0.055, 0.4, 0.24], i * 3);
  }
  const bonds: number[] = [];
  const lengths: number[] = [];
  const offsets = [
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
  for (const [key, a] of lattice) {
    const [x = 0, y = 0, z = 0] = key.split(',').map(Number);
    for (const [dx = 0, dy = 0, dz = 0] of offsets) {
      const b = lattice.get(`${x + dx},${y + dy},${z + dz}`);
      if (b === undefined) continue;
      bonds.push(a, b);
      lengths.push(
        Math.hypot(
          positions[a * 3]! - positions[b * 3]!,
          positions[a * 3 + 1]! - positions[b * 3 + 1]!,
          positions[a * 3 + 2]! - positions[b * 3 + 2]!,
        ),
      );
    }
  }
  const rest = new Float32Array(lengths);
  const frame: MaterialFrame = {
    positions,
    colors,
    radii,
    count,
    style: 'volume',
    roughness: plastic ? 0.65 : 0.12,
    metalness: 0,
    transmission: plastic ? 0 : 0.9,
    opacity: 1,
  };
  function reset(): void {
    positions.set(initial);
    previous.set(initial);
    velocity.fill(0);
    rest.set(lengths);
    grabWeights.fill(0);
    grabbed = false;
    simulatedTime = 0;
  }
  function updateGrab(input: MaterialInteraction): void {
    if (input.phase === 'end') {
      grabbed = false;
      grabWeights.fill(0);
      return;
    }
    if (input.mode !== 'primary') {
      grabbed = false;
      return;
    }
    for (let axis = 0; axis < 3; axis++)
      target[axis] = clamp(finite(input.point[axis]!), -2.2, 2.2);
    if (input.phase !== 'start') return;
    grabbed = true;
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      grabWeights[i] = Math.sqrt(
        brushWeight(positions[k]!, positions[k + 1]!, positions[k + 2]!, input),
      );
      for (let axis = 0; axis < 3; axis++)
        grabOffsets[k + axis] = positions[k + axis]! - target[axis]!;
    }
  }
  function substep(dt: number, input?: MaterialInteraction): void {
    previous.set(positions);
    simulatedTime += dt;
    const cycle = Math.floor(simulatedTime / 3.4);
    const phase = simulatedTime % 3.4;
    const pulse =
      !plastic && idleStir && !grabbed && phase < 0.9
        ? Math.sin((phase / 0.9) * Math.PI) ** 2
        : 0;
    // Feed a small patch of the real solver. No camera or procedural body motion.
    const stirX = cycle % 2 === 0 ? -0.5 : 0.45;
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      const x = positions[k]!;
      const y = positions[k + 1]!;
      const z = positions[k + 2]!;
      velocity[k + 1] = velocity[k + 1]! - (plastic ? 0.9 : 2.6) * dt;
      if (pulse > 0) {
        const local = Math.exp(-((x - stirX) ** 2 + (z - 0.2) ** 2) / 0.14);
        velocity[k + 1] = velocity[k + 1]! + pulse * local * 9 * dt;
      }
      for (let axis = 0; axis < 3; axis++) {
        velocity[k + axis] =
          velocity[k + axis]! * Math.exp(-(plastic ? 9 : 3) * dt);
        positions[k + axis] = positions[k + axis]! + velocity[k + axis]! * dt;
      }
      if (input && input.phase !== 'end' && !grabbed) {
        const weight = brushWeight(x, y, z, input);
        const strength = clamp(finite(input.strength, 1), 0, 3);
        for (let axis = 0; axis < 3; axis++) {
          const displacement =
            input.mode === 'primary'
              ? clamp(finite(input.delta[axis]!), -0.4, 0.4)
              : (positions[k + axis]! - finite(input.point[axis]!)) * 0.06;
          positions[k + axis] =
            positions[k + axis]! + displacement * weight * strength;
        }
      }
    }
    for (let iteration = 0; iteration < 4; iteration++) {
      for (let b = 0; b < rest.length; b++) {
        const a = bonds[b * 2]! * 3;
        const c = bonds[b * 2 + 1]! * 3;
        const dx = positions[c]! - positions[a]!;
        const dy = positions[c + 1]! - positions[a + 1]!;
        const dz = positions[c + 2]! - positions[a + 2]!;
        const distance = Math.hypot(dx, dy, dz);
        if (distance < 1e-7) continue;
        if (plastic && Math.abs(distance - rest[b]!) > spacing * 0.08) {
          rest[b] = clamp(
            rest[b]! + (distance - rest[b]!) * 0.25,
            lengths[b]! * 0.35,
            lengths[b]! * 2.4,
          );
        }
        const correction =
          ((distance - rest[b]!) / distance) * (plastic ? 0.35 : 0.09);
        positions[a] = positions[a]! + dx * correction;
        positions[a + 1] = positions[a + 1]! + dy * correction;
        positions[a + 2] = positions[a + 2]! + dz * correction;
        positions[c] = positions[c]! - dx * correction;
        positions[c + 1] = positions[c + 1]! - dy * correction;
        positions[c + 2] = positions[c + 2]! - dz * correction;
      }
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        if (grabbed && grabWeights[i]! > 0) {
          const weight = grabWeights[i]! * 0.85;
          for (let axis = 0; axis < 3; axis++)
            positions[k + axis] =
              positions[k + axis]! +
              (target[axis]! + grabOffsets[k + axis]! - positions[k + axis]!) *
                weight;
        }
        positions[k] = clamp(finite(positions[k]!), -2.3, 2.3);
        positions[k + 1] = clamp(finite(positions[k + 1]!), -1.25, 2.5);
        positions[k + 2] = clamp(finite(positions[k + 2]!), -2.3, 2.3);
      }
    }
    for (let k = 0; k < positions.length; k++) {
      velocity[k] = clamp((positions[k]! - previous[k]!) / dt, -5, 5);
    }
  }
  return {
    id: plastic ? 'clay' : 'slime',
    frame,
    reset,
    step(dt, input) {
      const bounded = timestep(dt);
      if (!bounded) return;
      if (input) updateGrab(input);
      // Apply pointer delta once per host frame, not once per solver substep.
      substep(bounded / 2, input);
      substep(bounded / 2);
    },
  };
}
