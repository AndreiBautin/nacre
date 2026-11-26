import { describe, expect, it } from 'vitest';
import { createSlime } from '../src/core/materials/slime';
import { createClay } from '../src/core/materials/clay';
import { createLiquidMetal } from '../src/core/materials/liquid-metal';
import { createSoftBody } from '../src/core/materials/soft-body';
import type { MaterialInteraction } from '../src/core/materials/types';

const options = { seed: 26, budget: 256 };
const factories = [createSlime, createClay, createLiquidMetal];
it('idle gel stirring acts on actual local particles and resets its simulation clock', () => {
  const active = createSoftBody(options, false);
  const quiet = createSoftBody(options, false, false);
  for (let i = 0; i < 300; i++) {
    active.step(1 / 60);
    quiet.step(1 / 60);
  }
  const difference = active.frame.positions.reduce(
    (sum, value, i) => sum + Math.abs(value - quiet.frame.positions[i]!),
    0,
  );
  expect(difference).toBeGreaterThan(0.2);
  active.reset();
  const fresh = createSoftBody(options, false);
  for (let i = 0; i < 80; i++) {
    active.step(1 / 60);
    fresh.step(1 / 60);
  }
  expect(active.frame.positions).toEqual(fresh.frame.positions);
});
const pull: MaterialInteraction = {
  point: [0, 0.6, 0],
  delta: [0.25, 0.2, 0],
  radius: 1,
  strength: 1,
  mode: 'primary',
  phase: 'move',
};

describe.each(factories)('soft material %s', (create) => {
  it('resets the actual positions and velocity history deterministically', () => {
    const a = create(options);
    const b = create(options);
    const start = a.frame.positions.slice();
    for (let i = 0; i < 40; i++) a.step(1 / 60, pull);
    expect(a.frame.positions).not.toEqual(start);
    a.reset();
    expect(a.frame.positions).toEqual(start);
    for (let i = 0; i < 30; i++) {
      a.step(1 / 60);
      b.step(1 / 60);
    }
    expect(a.frame.positions).toEqual(b.frame.positions);
  });

  it('makes a local pull affect physics rather than only appearance', () => {
    const a = create(options);
    const b = create(options);
    for (let i = 0; i < 12; i++) {
      a.step(1 / 60, pull);
      b.step(1 / 60);
    }
    const distance = a.frame.positions.reduce(
      (sum, value, i) => sum + Math.abs(value - b.frame.positions[i]!),
      0,
    );
    expect(distance).toBeGreaterThan(1);
  });

  it('holds stable buffers and stays finite and bounded under difficult inputs', () => {
    const engine = create(options);
    const owned = engine.frame.positions;
    const start = owned.slice();
    for (const dt of [NaN, -1, Infinity, 0]) engine.step(dt, pull);
    expect(owned).toEqual(start);
    for (let i = 0; i < 240; i++) {
      engine.step(i % 2 ? 1 / 60 : 4, {
        ...pull,
        point: [NaN, Infinity, -Infinity],
        delta: [NaN, Infinity, -Infinity],
        radius: NaN,
        strength: Infinity,
      });
    }
    expect(engine.frame.positions).toBe(owned);
    expect(owned.every((v) => Number.isFinite(v) && Math.abs(v) <= 2.5)).toBe(
      true,
    );
    expect(engine.frame.count).toBeLessThanOrEqual(256);
  });
});

describe.each(factories)('a persistent grab in %s', (create) => {
  it('keeps the selected patch when the cursor jumps beyond the brush radius', () => {
    const engine = create(options);
    const start: MaterialInteraction = {
      ...pull,
      point: [0.3, 0.1, 0.6],
      delta: [0, 0, 0],
      radius: 0.5,
      phase: 'start',
    };
    const before = engine.frame.positions.slice();
    let closest = 0;
    let distance = Infinity;
    for (let i = 0; i < engine.frame.count; i++) {
      const d = Math.hypot(
        before[i * 3]! - start.point[0],
        before[i * 3 + 1]! - start.point[1],
        before[i * 3 + 2]! - start.point[2],
      );
      if (d < distance) {
        distance = d;
        closest = i;
      }
    }
    engine.step(1 / 60, start);
    engine.step(1 / 60, {
      ...start,
      point: [1.45, 0.6, 0.6],
      delta: [1.15, 0.5, 0],
      phase: 'move',
    });
    for (let i = 0; i < 12; i++) engine.step(1 / 60);
    expect(
      engine.frame.positions[closest * 3]! - before[closest * 3]!,
    ).toBeGreaterThan(0.65);
    engine.step(1 / 60, { ...start, phase: 'end' });
    engine.reset();
    const fresh = create(options);
    for (let i = 0; i < 20; i++) {
      engine.step(1 / 60);
      fresh.step(1 / 60);
    }
    expect(engine.frame.positions).toEqual(fresh.frame.positions);
  });
});
