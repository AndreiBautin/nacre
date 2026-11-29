import { describe, expect, it } from 'vitest';

import { createMaterialSculpture } from '../src/core/material-workspaces';
import {
  parseSculpture,
  PhysicalSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';

const FLOOR = -1.25;
const WALL = 2.55;
const DT = 1 / 60;

function block(temperature: number): SculptSnapshot {
  const radius = 0.05;
  const spacing = 0.09;
  const edge = 4;
  const positions: number[] = [];
  const materials: number[] = [];
  const temperatures: number[] = [];
  const fired: number[] = [];
  for (let z = 0; z < edge; z++)
    for (let y = 0; y < edge; y++)
      for (let x = 0; x < edge; x++) {
        positions.push(
          (x - (edge - 1) / 2) * spacing,
          y * spacing,
          (z - (edge - 1) / 2) * spacing,
        );
        materials.push(2);
        temperatures.push(temperature);
        fired.push(0);
      }
  const count = materials.length;
  const bonds: number[] = [];
  for (let a = 0; a < count; a++)
    for (let b = a + 1; b < count; b++) {
      const span = distance(positions, a, b);
      if (span < radius * 1.9) bonds.push(a, b, span, 1);
    }
  const snapshot = parseSculpture({
    version: 1,
    positions,
    velocities: new Array<number>(count * 3).fill(0),
    materials,
    temperatures,
    fired,
    bonds,
    radius,
  });
  if (!snapshot) throw new Error('ice block fixture is not a valid sculpture');
  return snapshot;
}

function distance(positions: readonly number[], a: number, b: number): number {
  const ax = a * 3;
  const bx = b * 3;
  return Math.hypot(
    positions[ax]! - positions[bx]!,
    positions[ax + 1]! - positions[bx + 1]!,
    positions[ax + 2]! - positions[bx + 2]!,
  );
}

function vertical(positions: readonly number[]): { low: number; span: number } {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i]!;
    if (y < low) low = y;
    if (y > high) high = y;
  }
  return { low, span: high - low };
}

function centroid(positions: readonly number[]): [number, number, number] {
  const count = positions.length / 3;
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < count; i++) {
    x += positions[i * 3]!;
    y += positions[i * 3 + 1]!;
    z += positions[i * 3 + 2]!;
  }
  return [x / count, y / count, z / count];
}

/** Body diagonal: a connected solid keeps this span; a splat does not. */
function farthestPair(positions: readonly number[]): {
  a: number;
  b: number;
  span: number;
} {
  const count = positions.length / 3;
  let a = 0;
  let b = 1;
  let span = 0;
  for (let i = 0; i < count; i++)
    for (let j = i + 1; j < count; j++) {
      const spanNow = distance(positions, i, j);
      if (spanNow > span) {
        span = spanNow;
        a = i;
        b = j;
      }
    }
  return { a, b, span };
}

function meanSpeed(velocities: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < velocities.length; i += 3)
    sum += Math.hypot(velocities[i]!, velocities[i + 1]!, velocities[i + 2]!);
  return sum / (velocities.length / 3);
}

function expectMatter(state: SculptSnapshot, count: number): void {
  const read = parseSculpture(state);
  expect(read).toBeDefined();
  expect(state.materials.length).toBe(count);
  expect(state.positions.length).toBe(count * 3);
  expect(state.materials.every((material) => material === 2)).toBe(true);
  expect(state.temperatures.every((temp) => temp >= 0 && temp <= 1)).toBe(true);
  const support = FLOOR + state.radius * 0.7;
  for (let i = 0; i < count; i++) {
    expect(state.positions[i * 3]!).toBeGreaterThanOrEqual(-WALL);
    expect(state.positions[i * 3]!).toBeLessThanOrEqual(WALL);
    expect(state.positions[i * 3 + 1]!).toBeGreaterThanOrEqual(support - 1e-9);
    expect(state.positions[i * 3 + 1]!).toBeLessThanOrEqual(WALL);
    expect(state.positions[i * 3 + 2]!).toBeGreaterThanOrEqual(-WALL);
    expect(state.positions[i * 3 + 2]!).toBeLessThanOrEqual(WALL);
    expect(Number.isFinite(state.velocities[i * 3]!)).toBe(true);
  }
}

describe('cold ice stays a solid while it falls and lands', () => {
  it('falls under gravity and keeps its height and distant shape', () => {
    const start = block(0.4);
    const dropped = vertical(start.positions).span;
    const diagonal = farthestPair(start.positions);
    const engine = new PhysicalSculpture(start);
    const y0 = centroid(engine.state.positions)[1];
    for (let frame = 0; frame < 15; frame++) engine.step(DT);
    const fallen = y0 - centroid(engine.state.positions)[1];
    expect(fallen).toBeGreaterThan(start.radius);

    const support = FLOOR + start.radius * 0.7;
    let contacted = false;
    const settledHeights: number[] = [];
    for (let frame = 0; frame < 180; frame++) {
      engine.step(DT);
      const low = vertical(engine.state.positions).low;
      if (low < support + start.radius * 2) contacted = true;
      if (contacted) settledHeights.push(vertical(engine.state.positions).span);
    }
    expect(contacted).toBe(true);
    const landed = vertical(engine.state.positions).span;
    const span = distance(engine.state.positions, diagonal.a, diagonal.b);
    expect(landed).toBeGreaterThan(dropped * 0.7);
    expect(span).toBeGreaterThan(diagonal.span * 0.8);
    expect(span).toBeLessThan(diagonal.span * 1.2);
    const tail = settledHeights.slice(-30);
    const wobble = Math.max(...tail) - Math.min(...tail);
    expect(wobble).toBeLessThan(dropped * 0.15);
    expect(meanSpeed(engine.state.velocities)).toBeLessThan(0.5);
    expectMatter(engine.state, 64);
  });

  it('a warm block is not held in a rigid lock', () => {
    const start = block(0.7);
    const dropped = vertical(start.positions).span;
    const engine = new PhysicalSculpture(start);
    for (let frame = 0; frame < 180; frame++) engine.step(DT);
    expect(vertical(engine.state.positions).span).toBeLessThan(
      dropped - start.radius * 2,
    );
    expect(engine.state.temperatures.every((temp) => temp >= 0.65)).toBe(true);
    expectMatter(engine.state, 64);
  });
});

describe('separated ice and edited ice are not restored', () => {
  it('two cut pieces keep moving apart', () => {
    const start = block(0.4);
    for (let k = 0; k < start.bonds.length; k += 4) {
      const a = start.bonds[k]!;
      const b = start.bonds[k + 1]!;
      if (start.positions[a * 3]! < 0 !== start.positions[b * 3]! < 0)
        start.bonds[k + 3] = 0;
    }
    for (let i = 0; i < 64; i++)
      if (start.positions[i * 3]! >= 0) {
        start.positions[i * 3]! += 0.8;
        start.velocities[i * 3] = 1.5;
      }
    const engine = new PhysicalSculpture(parseSculpture(start)!);
    const gap = (): number => {
      let left = 0;
      let right = 0;
      let ln = 0;
      let rn = 0;
      for (let i = 0; i < 64; i++) {
        const x = engine.state.positions[i * 3]!;
        if (start.positions[i * 3]! < 0.4) {
          left += x;
          ln++;
        } else {
          right += x;
          rn++;
        }
      }
      return right / rn - left / ln;
    };
    const opened = gap();
    for (let frame = 0; frame < 20; frame++) engine.step(DT);
    expect(gap()).toBeGreaterThan(opened);
    expectMatter(engine.state, 64);
  });

  it('a moved sculpture stays where sync left it', () => {
    const start = block(0.4);
    const spawn = centroid(start.positions);
    for (let i = 0; i < 64; i++) {
      start.positions[i * 3]! += 0.35;
      start.positions[i * 3 + 2]! += 0.35;
    }
    const engine = new PhysicalSculpture(parseSculpture(start)!);
    const parked = centroid(engine.state.positions);
    engine.sync();
    for (let frame = 0; frame < 30; frame++) engine.step(DT);
    const here = centroid(engine.state.positions);
    expect(Math.hypot(here[0] - parked[0], here[2] - parked[2])).toBeLessThan(
      0.08,
    );
    expect(Math.hypot(here[0] - spawn[0], here[2] - spawn[2])).toBeGreaterThan(
      0.2,
    );
    expectMatter(engine.state, 64);
  });
});

describe('seed ice diagnostic', () => {
  it('the workspace ice seed falls and stays a valid sculpture', () => {
    const seed = createMaterialSculpture('ice');
    expect(seed.materials.length).toBeGreaterThanOrEqual(32);
    const y0 = centroid(seed.positions)[1];
    const h0 = vertical(seed.positions).span;
    const engine = new PhysicalSculpture(seed);
    for (let frame = 0; frame < 45; frame++) engine.step(DT);
    const fallen = y0 - centroid(engine.state.positions)[1];
    const ratio = vertical(engine.state.positions).span / h0;
    expect(fallen).toBeGreaterThan(seed.radius);
    expect(ratio).toBeGreaterThan(0);
    expectMatter(engine.state, seed.materials.length);
  });
});
