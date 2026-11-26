import { expect, test } from 'vitest';
import { createFoam } from '../src/core/materials/foam.ts';
import { createSmoke } from '../src/core/materials/smoke.ts';
import type { MaterialInteraction } from '../src/core/materials/types.ts';

function copyPositions(positions: Float32Array): Float32Array {
  return new Float32Array(positions);
}

function meanY(positions: Float32Array): number {
  let total = 0;
  const count = positions.length / 3;
  for (let index = 0; index < count; index += 1) {
    total += positions[index * 3 + 1] ?? 0;
  }
  return count === 0 ? 0 : total / count;
}

test('smoke seeds match, stay vapor, and reuse one buffer', () => {
  const a = createSmoke({ seed: 11, budget: 9000 });
  const b = createSmoke({ seed: 11, budget: 9000 });
  const positions = a.frame.positions;
  expect(a.frame.count).toBeLessThanOrEqual(8192);
  expect(a.frame.count).toBeGreaterThan(64);
  expect(a.frame.style).toBe('vapor');
  expect(a.id).toBe('smoke');
  expect(Array.from(a.frame.positions)).toEqual(Array.from(b.frame.positions));
  a.step(1 / 60);
  b.step(1 / 60);
  expect(a.frame.positions).toBe(positions);
  expect(Array.from(a.frame.positions)).toEqual(Array.from(b.frame.positions));
  const other = createSmoke({ seed: 99, budget: 9000 });
  expect(Array.from(other.frame.positions)).not.toEqual(
    Array.from(a.frame.positions),
  );
});

test('smoke rises, curls locally, and survives a long malformed run', () => {
  const engine = createSmoke({ seed: 4, budget: 1536 });
  const before = copyPositions(engine.frame.positions);
  let low = 0;
  let lowRise = 0;
  for (let index = 0; index < engine.frame.count; index += 1) {
    const y = before[index * 3 + 1] ?? 0;
    if (y < -0.35) low += 1;
  }
  for (let step = 0; step < 45; step += 1) engine.step(1 / 60);
  const risen = engine.frame.positions;
  for (let index = 0; index < engine.frame.count; index += 1) {
    const y0 = before[index * 3 + 1] ?? 0;
    const y1 = risen[index * 3 + 1] ?? 0;
    if (y0 < -0.35 && y1 > y0 + 0.02) lowRise += 1;
  }
  expect(low).toBeGreaterThan(10);
  expect(lowRise).toBeGreaterThan(low * 0.35);

  const left = { x: 0, z: 0, n: 0 };
  const right = { x: 0, z: 0, n: 0 };
  const sweep: MaterialInteraction = {
    point: [0, 0.2, 0],
    delta: [0.42, 0, 0.02],
    radius: 0.95,
    strength: 1.6,
    mode: 'primary',
    phase: 'move',
  };
  const atSweep = copyPositions(engine.frame.positions);
  for (let step = 0; step < 24; step += 1) engine.step(1 / 60, sweep);
  for (let index = 0; index < engine.frame.count; index += 1) {
    const x0 = atSweep[index * 3] ?? 0;
    const z0 = atSweep[index * 3 + 2] ?? 0;
    const dx = (engine.frame.positions[index * 3] ?? 0) - x0;
    const dist = Math.hypot(x0 - sweep.point[0], z0 - sweep.point[2]);
    if (dist > 0.15 && dist < 0.7) {
      const bucket = z0 >= 0 ? right : left;
      bucket.x += dx;
      bucket.z += (engine.frame.positions[index * 3 + 2] ?? 0) - z0;
      bucket.n += 1;
    }
  }
  expect(left.n).toBeGreaterThan(8);
  expect(right.n).toBeGreaterThan(8);
  const leftMean = left.x / left.n;
  const rightMean = right.x / right.n;
  expect(
    leftMean * rightMean < 0 || Math.abs(leftMean - rightMean) > 0.01,
  ).toBe(true);

  const steps = [Number.NaN, Number.POSITIVE_INFINITY, -2, 1e9, 0.4, 1 / 60];
  for (let step = 0; step < 360; step += 1) {
    engine.step(steps[step % steps.length] ?? 0, {
      point: [Number.NaN, 0, 0],
      delta: [1e9, Number.NaN, -1e9],
      radius: 80,
      strength: Number.POSITIVE_INFINITY,
      mode: step % 2 === 0 ? 'primary' : 'secondary',
      phase: 'move',
    });
  }
  let floorHold = 0;
  let high = 0;
  for (let index = 0; index < engine.frame.count; index += 1) {
    const x = engine.frame.positions[index * 3] ?? 0;
    const y = engine.frame.positions[index * 3 + 1] ?? 0;
    const z = engine.frame.positions[index * 3 + 2] ?? 0;
    expect(Number.isFinite(x + y + z)).toBe(true);
    expect(Math.abs(x)).toBeLessThanOrEqual(1.7);
    expect(Math.abs(z)).toBeLessThanOrEqual(1.7);
    expect(y).toBeGreaterThanOrEqual(-1.15);
    expect(y).toBeLessThanOrEqual(1.75);
    expect(Number.isFinite(engine.frame.colors[index * 3] ?? Number.NaN)).toBe(
      true,
    );
    expect((engine.frame.radii[index] ?? 0) > 0).toBe(true);
    if (y < -0.45) floorHold += 1;
    if (y > 0.8) high += 1;
  }
  expect(floorHold).toBeGreaterThan(4);
  expect(high).toBeGreaterThan(4);
  expect(meanY(engine.frame.positions)).not.toBe(meanY(before));
});

test('smoke reset restores the seed after a sweep', () => {
  const engine = createSmoke({ seed: 7, budget: 1536 });
  const fresh = createSmoke({ seed: 7, budget: 1536 });
  const positions = engine.frame.positions;
  for (let step = 0; step < 40; step += 1) {
    engine.step(1 / 60, {
      point: [0.2, 0.3, -0.1],
      delta: [0.3, 0.02, -0.2],
      radius: 0.8,
      strength: 1.4,
      mode: 'primary',
      phase: 'move',
    });
  }
  engine.reset();
  expect(engine.frame.positions).toBe(positions);
  expect(Array.from(engine.frame.positions)).toEqual(
    Array.from(fresh.frame.positions),
  );
  engine.step(1 / 50);
  fresh.step(1 / 50);
  expect(Array.from(engine.frame.positions)).toEqual(
    Array.from(fresh.frame.positions),
  );
});

test('foam packs, pops, inflates, and stays bounded', () => {
  const engine = createFoam({ seed: 5, budget: 9000 });
  const other = createFoam({ seed: 8, budget: 9000 });
  const positions = engine.frame.positions;
  expect(engine.frame.style).toBe('bubbles');
  expect(engine.id).toBe('foam');
  expect(engine.frame.count).toBeLessThanOrEqual(8192);
  expect(engine.frame.count).toBeGreaterThan(32);
  expect(Array.from(engine.frame.positions)).not.toEqual(
    Array.from(other.frame.positions),
  );

  const start = copyPositions(engine.frame.positions);
  const startRadii = new Float32Array(engine.frame.radii);
  for (let step = 0; step < 70; step += 1) engine.step(1 / 60);
  let compressed = 0;
  for (let index = 0; index < engine.frame.count; index += 1) {
    if ((engine.frame.radii[index] ?? 0) < (startRadii[index] ?? 0) - 0.004) {
      compressed += 1;
    }
  }
  expect(compressed).toBeGreaterThan(12);
  let moved = 0;
  for (let index = 0; index < engine.frame.count; index += 1) {
    const dx =
      (engine.frame.positions[index * 3] ?? 0) - (start[index * 3] ?? 0);
    const dy =
      (engine.frame.positions[index * 3 + 1] ?? 0) -
      (start[index * 3 + 1] ?? 0);
    const dz =
      (engine.frame.positions[index * 3 + 2] ?? 0) -
      (start[index * 3 + 2] ?? 0);
    if (Math.hypot(dx, dy, dz) > 0.01) moved += 1;
  }
  expect(moved).toBeGreaterThan(8);

  let target = 0;
  let best = Infinity;
  for (let index = 0; index < engine.frame.count; index += 1) {
    const x = engine.frame.positions[index * 3] ?? 0;
    const y = engine.frame.positions[index * 3 + 1] ?? 0;
    const z = engine.frame.positions[index * 3 + 2] ?? 0;
    const dist = x * x + y * y + z * z;
    if (dist < best) {
      best = dist;
      target = index;
    }
  }
  const point: [number, number, number] = [
    engine.frame.positions[target * 3] ?? 0,
    engine.frame.positions[target * 3 + 1] ?? 0,
    engine.frame.positions[target * 3 + 2] ?? 0,
  ];
  const beforeRadius = engine.frame.radii[target] ?? 0;
  engine.step(1 / 60, {
    point,
    delta: [0, 0, 0],
    radius: 0.35,
    strength: 1,
    mode: 'primary',
    phase: 'end',
  });
  expect(engine.frame.radii[target] ?? 0).toBeLessThan(beforeRadius * 0.55);

  let grew = 0;
  const beforeRadii = new Float32Array(engine.frame.radii);
  for (let step = 0; step < 36; step += 1) {
    engine.step(1 / 60, {
      point: [0.1, 0, 0.05],
      delta: [0, 0, 0],
      radius: 0.7,
      strength: 2,
      mode: 'secondary',
      phase: 'move',
    });
  }
  for (let index = 0; index < engine.frame.count; index += 1) {
    const x = engine.frame.positions[index * 3] ?? 0;
    const y = engine.frame.positions[index * 3 + 1] ?? 0;
    const z = engine.frame.positions[index * 3 + 2] ?? 0;
    if (Math.hypot(x - 0.1, y, z - 0.05) < 0.45) {
      if ((engine.frame.radii[index] ?? 0) > (beforeRadii[index] ?? 0) + 0.01) {
        grew += 1;
      }
    }
  }
  expect(grew).toBeGreaterThan(2);

  const steps = [Number.NaN, -1, 4, 1 / 60, Number.POSITIVE_INFINITY];
  for (let step = 0; step < 300; step += 1) {
    engine.step(steps[step % steps.length] ?? 0, {
      point: [0, Number.NaN, 0],
      delta: [1e8, 0, -1e8],
      radius: Number.NaN,
      strength: -Number.POSITIVE_INFINITY,
      mode: 'primary',
      phase: 'move',
    });
  }
  for (let index = 0; index < engine.frame.count; index += 1) {
    const x = engine.frame.positions[index * 3] ?? 0;
    const y = engine.frame.positions[index * 3 + 1] ?? 0;
    const z = engine.frame.positions[index * 3 + 2] ?? 0;
    expect(Number.isFinite(x + y + z)).toBe(true);
    expect(Math.abs(x)).toBeLessThanOrEqual(1.51);
    expect(Math.abs(z)).toBeLessThanOrEqual(1.51);
    expect(y).toBeGreaterThanOrEqual(-0.98);
    expect(y).toBeLessThanOrEqual(1.51);
    expect((engine.frame.radii[index] ?? 0) > 0.015).toBe(true);
    expect((engine.frame.radii[index] ?? 1) < 0.4).toBe(true);
  }
  expect(engine.frame.positions).toBe(positions);
});

test('foam reset matches a fresh seed after pops', () => {
  const engine = createFoam({ seed: 3, budget: 480 });
  const fresh = createFoam({ seed: 3, budget: 480 });
  const twin = createFoam({ seed: 3, budget: 480 });
  for (let step = 0; step < 20; step += 1) {
    engine.step(1 / 60, {
      point: [0, 0, 0],
      delta: [0.1, 0, 0],
      radius: 0.6,
      strength: 1,
      mode: 'primary',
      phase: step === 19 ? 'end' : 'move',
    });
    twin.step(1 / 60, {
      point: [0, 0, 0],
      delta: [0.1, 0, 0],
      radius: 0.6,
      strength: 1,
      mode: 'primary',
      phase: step === 19 ? 'end' : 'move',
    });
  }
  expect(Array.from(engine.frame.positions)).toEqual(
    Array.from(twin.frame.positions),
  );
  expect(Array.from(engine.frame.radii)).toEqual(Array.from(twin.frame.radii));
  engine.reset();
  expect(Array.from(engine.frame.positions)).toEqual(
    Array.from(fresh.frame.positions),
  );
  expect(Array.from(engine.frame.radii)).toEqual(Array.from(fresh.frame.radii));
});
