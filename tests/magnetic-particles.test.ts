import { expect, test } from 'vitest';
import { createMagneticParticles } from '../src/core/materials/magnetic-particles.ts';
import type { MaterialInteraction } from '../src/core/materials/types.ts';

function snapshot(
  engine: ReturnType<typeof createMagneticParticles>,
): Float32Array {
  return new Float32Array(engine.frame.positions);
}

test('identical seeds stay identical and keep one grain buffer', () => {
  const a = createMagneticParticles({ seed: 11, budget: 8000 });
  const b = createMagneticParticles({ seed: 11, budget: 8000 });
  const positions = a.frame.positions;
  expect(a.frame.count).toBeLessThanOrEqual(4096);
  expect(a.frame.count).toBe(4096);
  expect(a.id).toBe('magnetic-particles');
  expect(a.frame.style).toBe('grains');
  expect(a.frame.positions.length).toBe(a.frame.count * 3);
  expect(a.frame.colors.length).toBe(a.frame.count * 3);
  expect(a.frame.radii.length).toBe(a.frame.count);
  expect(Array.from(a.frame.positions)).toEqual(Array.from(b.frame.positions));
  expect(Array.from(a.frame.colors)).toEqual(Array.from(b.frame.colors));
  a.step(1 / 60);
  a.step(1 / 60);
  b.step(1 / 60);
  b.step(1 / 60);
  expect(a.frame.positions).toBe(positions);
  expect(Array.from(a.frame.positions)).toEqual(Array.from(b.frame.positions));
  const other = createMagneticParticles({ seed: 99, budget: 8000 });
  expect(Array.from(other.frame.positions)).not.toEqual(
    Array.from(snapshot(a)),
  );
});

test('long and invalid steps stay finite and inside the stage', () => {
  const engine = createMagneticParticles({ seed: 4, budget: 900 });
  const steps = [Number.NaN, Number.POSITIVE_INFINITY, -5, 1e9, 0.5, 1 / 60];
  for (let i = 0; i < 180; i += 1) {
    const dt = steps[i % steps.length] ?? 0;
    engine.step(dt, {
      point: [Math.sin(i) * 3, 0.4, Math.cos(i) * 3],
      delta: [1e9, Number.NaN, -1e9],
      radius: i % 17 === 0 ? Number.NaN : 80,
      strength: i % 2 === 0 ? Number.POSITIVE_INFINITY : -4,
      mode: i % 2 === 0 ? 'primary' : 'secondary',
      phase: 'move',
    });
  }
  const { positions, colors, radii, count } = engine.frame;
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;
    expect(Number.isFinite(x)).toBe(true);
    expect(Number.isFinite(y)).toBe(true);
    expect(Number.isFinite(z)).toBe(true);
    expect(Math.abs(x)).toBeLessThanOrEqual(2.35);
    expect(y).toBeGreaterThanOrEqual(-1.25);
    expect(y).toBeLessThanOrEqual(2.15);
    expect(Math.abs(z)).toBeLessThanOrEqual(2.35);
    expect(Number.isFinite(colors[i * 3] ?? Number.NaN)).toBe(true);
    expect(Number.isFinite(radii[i] ?? Number.NaN)).toBe(true);
    expect((radii[i] ?? 0) > 0).toBe(true);
  }
});

test('primary gathers chains, secondary pushes grains out, reset restores the seed', () => {
  const engine = createMagneticParticles({ seed: 7, budget: 220 });
  const fresh = createMagneticParticles({ seed: 7, budget: 220 });
  const before = snapshot(engine);
  const magnet: MaterialInteraction = {
    point: [0.4, -0.95, 0.15],
    delta: [0.02, 0, 0],
    radius: 0.9,
    strength: 2.4,
    mode: 'primary',
    phase: 'move',
  };
  let startNear = 0;
  let nearCount = 0;
  for (let i = 0; i < engine.frame.count; i += 1) {
    const dist = Math.hypot(
      (before[i * 3] ?? 0) - magnet.point[0],
      (before[i * 3 + 1] ?? 0) - magnet.point[1],
      (before[i * 3 + 2] ?? 0) - magnet.point[2],
    );
    if (dist < 1) {
      startNear += dist;
      nearCount += 1;
    }
  }
  expect(nearCount).toBeGreaterThan(12);
  startNear /= nearCount;
  for (let i = 0; i < 240; i += 1) engine.step(1 / 60, magnet);
  const after = engine.frame.positions;
  let moved = 0;
  let near = 0;
  for (let i = 0; i < engine.frame.count; i += 1) {
    const x0 = before[i * 3] ?? 0;
    const y0 = before[i * 3 + 1] ?? 0;
    const z0 = before[i * 3 + 2] ?? 0;
    const x1 = after[i * 3] ?? 0;
    const y1 = after[i * 3 + 1] ?? 0;
    const z1 = after[i * 3 + 2] ?? 0;
    if (Math.hypot(x1 - x0, y1 - y0, z1 - z0) > 1e-3) moved += 1;
    if (
      Math.hypot(
        x0 - magnet.point[0],
        y0 - magnet.point[1],
        z0 - magnet.point[2],
      ) < 1
    ) {
      near += Math.hypot(
        x1 - magnet.point[0],
        y1 - magnet.point[1],
        z1 - magnet.point[2],
      );
    }
  }
  near /= nearCount;
  expect(moved).toBeGreaterThan(20);
  expect(near).toBeLessThan(startNear - 0.05);
  expect(chainAlignment(engine, magnet.point)).toBeGreaterThan(0.62);

  engine.reset();
  expect(Array.from(engine.frame.positions)).toEqual(
    Array.from(fresh.frame.positions),
  );
  expect(engine.frame.positions).toBe(after);

  const repel: MaterialInteraction = { ...magnet, mode: 'secondary' };
  const settled = snapshot(engine);
  let settledMean = 0;
  for (let i = 0; i < engine.frame.count; i += 1) {
    settledMean += Math.hypot(
      (settled[i * 3] ?? 0) - repel.point[0],
      (settled[i * 3 + 1] ?? 0) - repel.point[1],
      (settled[i * 3 + 2] ?? 0) - repel.point[2],
    );
  }
  settledMean /= engine.frame.count;
  for (let i = 0; i < 90; i += 1) engine.step(1 / 60, repel);
  let pushed = 0;
  const positions = engine.frame.positions;
  for (let i = 0; i < engine.frame.count; i += 1) {
    pushed += Math.hypot(
      (positions[i * 3] ?? 0) - repel.point[0],
      (positions[i * 3 + 1] ?? 0) - repel.point[1],
      (positions[i * 3 + 2] ?? 0) - repel.point[2],
    );
  }
  pushed /= engine.frame.count;
  expect(pushed).toBeGreaterThan(settledMean + 0.05);
});

function chainAlignment(
  engine: ReturnType<typeof createMagneticParticles>,
  point: readonly [number, number, number],
): number {
  const { positions, count } = engine.frame;
  let sum = 0;
  let samples = 0;
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 1] ?? 0;
    const z = positions[i * 3 + 2] ?? 0;
    const rx = x - point[0];
    const ry = y - point[1];
    const rz = z - point[2];
    const radial = Math.hypot(rx, ry, rz);
    if (radial < 0.08 || radial > 0.48) continue;
    let best = 1;
    let bx = 0;
    let by = 0;
    let bz = 0;
    for (let j = 0; j < count; j += 1) {
      if (j === i) continue;
      const dx = (positions[j * 3] ?? 0) - x;
      const dy = (positions[j * 3 + 1] ?? 0) - y;
      const dz = (positions[j * 3 + 2] ?? 0) - z;
      const d = Math.hypot(dx, dy, dz);
      if (d < best && d > 1e-4) {
        best = d;
        bx = dx;
        by = dy;
        bz = dz;
      }
    }
    if (best > 0.14) continue;
    const align = Math.abs((bx * rx + by * ry + bz * rz) / (best * radial));
    sum += align;
    samples += 1;
  }
  return samples > 8 ? sum / samples : 0;
}
