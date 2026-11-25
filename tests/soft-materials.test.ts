import { describe, expect, it } from 'vitest';
import { createSlime } from '../src/core/materials/slime';
import { createClay } from '../src/core/materials/clay';
import { createLiquidMetal } from '../src/core/materials/liquid-metal';
import type { MaterialInteraction } from '../src/core/materials/types';

const options = { seed: 26, budget: 256 };
const factories = [createSlime, createClay, createLiquidMetal];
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

it('plastic clay and elastic slime follow different trajectories after a pull', () => {
  const clay = createClay(options);
  const slime = createSlime(options);
  for (let i = 0; i < 30; i++) {
    clay.step(1 / 60, pull);
    slime.step(1 / 60, pull);
  }
  expect(clay.frame.positions).not.toEqual(slime.frame.positions);
});
