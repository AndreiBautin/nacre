import { expect, test } from 'vitest';
import {
  createFerrofluid,
  ferrofluidGrid,
} from '../src/core/materials/ferrofluid.ts';
import type { MaterialInteraction } from '../src/core/materials/types.ts';

function snapshot(engine: ReturnType<typeof createFerrofluid>): Float32Array {
  return new Float32Array(engine.frame.positions);
}

test('identical seeds stay identical and keep one buffer', () => {
  const a = createFerrofluid({ seed: 11, budget: 8000 });
  const b = createFerrofluid({ seed: 11, budget: 8000 });
  const positions = a.frame.positions;
  expect(a.frame.count).toBeLessThanOrEqual(4096);
  expect(a.frame.style).toBe('surface');
  expect(a.frame.indices?.length).toBeGreaterThan(0);
  expect(a.frame.roughness).toBeLessThan(0.28);
  expect(a.frame.metalness).toBeGreaterThan(0.6);
  expect(a.frame.metalness).toBeLessThan(0.9);
  expect(a.frame.positions.length).toBe(a.frame.count * 3);
  expect(Array.from(a.frame.positions)).toEqual(Array.from(b.frame.positions));
  const raised = maxHeight(a);
  expect(raised).toBeGreaterThan(-0.75); // A visible peak above the -1.25 pool.
  a.step(1 / 60);
  a.step(1 / 60);
  b.step(1 / 60);
  b.step(1 / 60);
  expect(a.frame.positions).toBe(positions);
  expect(Array.from(a.frame.positions)).toEqual(Array.from(b.frame.positions));
  const other = createFerrofluid({ seed: 99, budget: 8000 });
  expect(Array.from(other.frame.positions)).not.toEqual(
    Array.from(snapshot(a)),
  );
});

test('long and invalid steps stay finite and inside the stage', () => {
  const engine = createFerrofluid({ seed: 4, budget: 4096 });
  const steps = [Number.NaN, Number.POSITIVE_INFINITY, -5, 1e9, 0.5, 1 / 60];
  for (let i = 0; i < 240; i += 1) {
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
    expect(Math.abs(x)).toBeLessThanOrEqual(2.3);
    expect(y).toBeGreaterThanOrEqual(-1.26);
    expect(y).toBeLessThanOrEqual(1.8);
    expect(Math.abs(z)).toBeLessThanOrEqual(2.3);
    expect(Number.isFinite(colors[i * 3] ?? Number.NaN)).toBe(true);
    expect(Number.isFinite(radii[i] ?? Number.NaN)).toBe(true);
    expect((radii[i] ?? 0) > 0).toBe(true);
  }
});

test('a magnet moves nearby particles and reset restores the seed', () => {
  const engine = createFerrofluid({ seed: 7, budget: 4096 });
  const fresh = createFerrofluid({ seed: 7, budget: 4096 });
  const before = snapshot(engine);
  const magnet: MaterialInteraction = {
    point: [1.15, 0.85, 0.9],
    delta: [0.2, 0, 0.1],
    radius: 0.8,
    strength: 2,
    mode: 'primary',
    phase: 'move',
  };
  for (let i = 0; i < 90; i += 1) engine.step(1 / 60, magnet);
  const after = engine.frame.positions;
  let nearRise = -Infinity;
  let farRise = -Infinity;
  let moved = 0;
  for (let i = 0; i < engine.frame.count; i += 1) {
    const x0 = before[i * 3] ?? 0;
    const y0 = before[i * 3 + 1] ?? 0;
    const z0 = before[i * 3 + 2] ?? 0;
    const x1 = after[i * 3] ?? 0;
    const y1 = after[i * 3 + 1] ?? 0;
    const z1 = after[i * 3 + 2] ?? 0;
    const delta = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    if (delta > 1e-4) moved += 1;
    const dist = Math.hypot(x0 - magnet.point[0], z0 - magnet.point[2]);
    if (dist < 0.4) nearRise = Math.max(nearRise, y1 - y0);
    if (dist > 1.7) farRise = Math.max(farRise, y1 - y0);
  }
  expect(moved).toBeGreaterThan(8);
  expect(nearRise).toBeGreaterThan(0.08);
  expect(nearRise).toBeGreaterThan(farRise + 0.05);
  engine.reset();
  expect(Array.from(engine.frame.positions)).toEqual(
    Array.from(fresh.frame.positions),
  );
  expect(engine.frame.positions).toBe(after);
});

test('1024 and 2048 budgets cover the full pool in x and z', () => {
  for (const budget of [1024, 2048]) {
    const engine = createFerrofluid({ seed: 3, budget });
    const { positions, count, indices, colors } = engine.frame;
    const cols = ferrofluidGrid(budget);
    expect(cols).toBeGreaterThanOrEqual(30);
    expect(count).toBe(cols * cols + 4 * cols - 4);
    expect(count).toBeLessThanOrEqual(budget);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let darkest = Infinity;
    let brightest = 0;
    for (let i = 0; i < count; i += 1) {
      const x = positions[i * 3] ?? 0;
      const z = positions[i * 3 + 2] ?? 0;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
      const red = colors[i * 3] ?? 0;
      const green = colors[i * 3 + 1] ?? 0;
      const blue = colors[i * 3 + 2] ?? 0;
      darkest = Math.min(darkest, red, green, blue);
      brightest = Math.max(brightest, red, green, blue);
    }
    expect(maxX - minX).toBeGreaterThan(3.15);
    expect(maxZ - minZ).toBeGreaterThan(3.15);
    expect(minX).toBeLessThan(-1.5);
    expect(maxX).toBeGreaterThan(1.5);
    expect(minZ).toBeLessThan(-1.5);
    expect(maxZ).toBeGreaterThan(1.5);
    expect(indices).toBeDefined();
    expect((indices?.length ?? 0) > (cols - 1) * (cols - 1) * 6).toBe(true);
    for (const index of indices ?? []) expect(index).toBeLessThan(count);
    expect(brightest).toBeGreaterThan(0.08);
    expect(brightest).toBeLessThan(0.25);
    expect(darkest).toBeGreaterThan(0.015);
    const before = indices;
    engine.step(1 / 60);
    expect(engine.frame.indices).toBe(before);
  }
});

function maxHeight(engine: ReturnType<typeof createFerrofluid>): number {
  let top = -Infinity;
  const positions = engine.frame.positions;
  for (let i = 1; i < positions.length; i += 3) {
    top = Math.max(top, positions[i] ?? top);
  }
  return top;
}
