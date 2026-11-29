import { expect, test } from 'vitest';
import { createMaterialSculpture } from '../src/core/material-workspaces';
import {
  parseSculpture,
  PhysicalSculpture,
} from '../src/core/physical-sculpture';

const DT = 1 / 60;
const height = (positions: readonly number[]) => {
  const ys = positions.filter((_, i) => i % 3 === 1);
  return Math.max(...ys) - Math.min(...ys);
};

test('the real clay workspace has body after settling without becoming rigid ice', () => {
  const seed = createMaterialSculpture('clay');
  const original = structuredClone(seed);
  const engine = new PhysicalSculpture(seed);
  for (let i = 0; i < 240; i++) engine.step(DT);
  // The previous shared solver left only 0.567 of this 1.843-tall shape.
  expect(height(engine.state.positions)).toBeGreaterThan(0.72);
  expect(height(engine.state.positions)).toBeLessThan(
    height(original.positions) * 0.8,
  );
  let strain = 0;
  let pairs = 0;
  const distance = (p: readonly number[], a: number, b: number) =>
    Math.hypot(...[0, 1, 2].map((axis) => p[a * 3 + axis]! - p[b * 3 + axis]!));
  for (let a = 0; a < seed.materials.length; a += 71)
    for (let b = a + 113; b < seed.materials.length; b += 89) {
      const rest = distance(original.positions, a, b);
      if (rest <= 0.3) continue;
      strain += Math.abs(distance(engine.state.positions, a, b) - rest) / rest;
      pairs++;
    }
  // It settles and yields, but loses substantially less form than wet putty.
  expect(strain / pairs).toBeGreaterThan(0.02);
  expect(strain / pairs).toBeLessThan(0.19);
  expect(engine.state.materials).toEqual(original.materials);
  expect(engine.state.temperatures).toEqual(original.temperatures);
  expect(engine.state.fired).toEqual(original.fired);
  expect(parseSculpture(engine.state)).toBeDefined();
}, 10000);
