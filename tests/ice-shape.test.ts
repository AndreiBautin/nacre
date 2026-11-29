import { expect, test } from 'vitest';
import { createMaterialSculpture } from '../src/core/material-workspaces';
import {
  parseSculpture,
  PhysicalSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';
import { createKnifePass } from '../src/core/progressive-knife';

const DT = 1 / 60;
function pairStrain(now: SculptSnapshot, reference: SculptSnapshot): number {
  const distance = (s: SculptSnapshot, a: number, b: number) =>
    Math.hypot(
      ...[0, 1, 2].map(
        (axis) => s.positions[a * 3 + axis]! - s.positions[b * 3 + axis]!,
      ),
    );
  let strain = 0;
  let pairs = 0;
  for (let a = 0; a < reference.materials.length; a += 71)
    for (let b = a + 113; b < reference.materials.length; b += 89) {
      const rest = distance(reference, a, b);
      if (rest <= 0.3) continue;
      strain += Math.abs(distance(now, a, b) - rest) / rest;
      pairs++;
    }
  return strain / pairs;
}

test('the real ice seed tips and lands without folding into a puddle', () => {
  const original = createMaterialSculpture('ice');
  const engine = new PhysicalSculpture(structuredClone(original));
  for (let i = 0; i < 240; i++) engine.step(DT);
  expect(pairStrain(engine.state, original)).toBeLessThan(0.03);
  const meanY = (s: SculptSnapshot) =>
    s.positions.filter((_, i) => i % 3 === 1).reduce((a, b) => a + b, 0) /
    s.materials.length;
  expect(meanY(original) - meanY(engine.state)).toBeGreaterThan(
    original.radius * 3,
  );
  expect(engine.state.materials).toEqual(original.materials);
  expect(engine.state.temperatures).toEqual(original.temperatures);
  expect(engine.state.fired).toEqual(original.fired);
  expect(parseSculpture(engine.state)).toBeDefined();
}, 10000);

test('the edited ice shape remains the reference after brushing and reloading', () => {
  const engine = new PhysicalSculpture(createMaterialSculpture('ice'));
  for (let i = 0; i < 120; i++) engine.step(DT);
  let top = 0;
  for (let i = 1; i < engine.state.materials.length; i++)
    if (
      engine.state.positions[i * 3 + 1]! > engine.state.positions[top * 3 + 1]!
    )
      top = i;
  const point: [number, number, number] = [
    engine.state.positions[top * 3]!,
    engine.state.positions[top * 3 + 1]!,
    engine.state.positions[top * 3 + 2]!,
  ];
  const before = structuredClone(engine.state);
  for (let i = 0; i < 40; i++)
    engine.brush({ kind: 'raise', point, normal: [0, 1, 0], radius: 0.45 }, DT);
  const edited = structuredClone(engine.state);
  expect(
    edited.positions[top * 3 + 1]! - before.positions[top * 3 + 1]!,
  ).toBeGreaterThan(0.02);
  const reloaded = new PhysicalSculpture(parseSculpture(edited)!);
  for (let i = 0; i < 120; i++) {
    engine.step(DT);
    reloaded.step(DT);
  }
  expect(pairStrain(engine.state, edited)).toBeLessThan(0.03);
  expect(reloaded.state).toEqual(engine.state);
}, 10000);

test('the progressive knife still releases ice halves under the live solid solver', () => {
  const engine = new PhysicalSculpture(createMaterialSculpture('ice'));
  for (let i = 0; i < 120; i++) engine.step(DT);
  const base = structuredClone(engine.state);
  const xs = base.positions.filter((_, i) => i % 3 === 0);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const left = xs.flatMap((v, i) => (v < x ? [i] : []));
  const right = xs.flatMap((v, i) => (v >= x ? [i] : []));
  const separation = () => {
    const centre = (ids: number[]) =>
      ids.reduce((sum, i) => sum + engine.state.positions[i * 3]!, 0) /
      ids.length;
    return centre(right) - centre(left);
  };
  const before = separation();
  const pass = createKnifePass(base);
  pass.update({
    kind: 'knife',
    from: [x, -2, 0],
    to: [x, 2, 0],
    normal: [0, 0, 1],
    radius: 0.3,
  });
  for (let i = 0; i < 120; i++) {
    engine.step(DT);
    if (pass.advance(engine.state, DT)) engine.sync();
    if (i === 20) pass.end();
  }
  expect(pass.pending).toBe(false);
  expect(separation() - before).toBeGreaterThan(base.radius * 2);
  expect(
    engine.state.bonds.some(
      (flag, k) => k % 4 === 3 && base.bonds[k] === 1 && flag === 0,
    ),
  ).toBe(true);
  expect(engine.state.materials).toEqual(base.materials);
  expect(parseSculpture(engine.state)).toBeDefined();
}, 10000);
