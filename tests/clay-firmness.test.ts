import { describe, expect, it } from 'vitest';

import { createMaterialSculpture } from '../src/core/material-workspaces';
import {
  parseSculpture,
  PhysicalSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';
import { applySculptBrush } from '../src/core/sculpt-brush';
import type { MaterialInteraction } from '../src/core/materials/types';

const FLOOR = -1.25;
const WALL = 2.55;
const DT = 1 / 60;

/** Four-by-four-by-four block with face-diagonal shear support, like the workspace neighborhood. */
function block(material: number, temperature = 0.4): SculptSnapshot {
  const radius = 0.07;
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
        materials.push(material);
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
  if (!snapshot) throw new Error('block fixture is not a valid sculpture');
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

function expectMatter(
  state: SculptSnapshot,
  count: number,
  material: number,
): void {
  expect(parseSculpture(state)).toBeDefined();
  expect(state.materials.length).toBe(count);
  expect(state.materials.every((entry) => entry === material)).toBe(true);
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

function land(engine: PhysicalSculpture, frames: number): number[] {
  const support = FLOOR + engine.state.radius * 0.7;
  const heights: number[] = [];
  let contacted = false;
  for (let frame = 0; frame < frames; frame++) {
    engine.step(DT);
    const span = vertical(engine.state.positions);
    if (span.low < support + engine.state.radius * 2) contacted = true;
    if (contacted) heights.push(span.span);
  }
  expect(contacted).toBe(true);
  return heights;
}

describe('clay holds a soft solid under gravity', () => {
  it('a dropped block keeps most of its height and its far span', () => {
    const start = block(1);
    const dropped = vertical(start.positions).span;
    const diagonal = farthestPair(start.positions);
    const engine = new PhysicalSculpture(start);
    const y0 = centroid(engine.state.positions)[1];
    for (let frame = 0; frame < 15; frame++) engine.step(DT);
    expect(y0 - centroid(engine.state.positions)[1]).toBeGreaterThan(
      start.radius,
    );
    const settled = land(engine, 180);
    const landed = vertical(engine.state.positions).span;
    const span = distance(engine.state.positions, diagonal.a, diagonal.b);
    // Firmer than putty, short of a rigid ice block (that gate was 70%).
    expect(landed).toBeGreaterThan(dropped * 0.5);
    expect(span).toBeLessThan(diagonal.span * 1.35);
    const tail = settled.slice(-30);
    const creep = Math.max(...tail) - Math.min(...tail);
    expect(creep).toBeLessThan(dropped * 0.12);
    expectMatter(engine.state, 64, 1);
    expect(engine.state.temperatures.every((temp) => temp === 0.4)).toBe(true);
  });
});

describe('clay still takes a sculpt and a cut', () => {
  it('a raise stays after release and a reloaded engine', () => {
    const start = block(1);
    const plain = parseSculpture(start)!;
    const top = centroid(start.positions);
    const brush = {
      kind: 'raise' as const,
      point: [top[0], top[1], top[2]] as [number, number, number],
      normal: [0, 1, 0] as [number, number, number],
      radius: 0.25,
    };
    let moved = false;
    for (let frame = 0; frame < 45; frame++)
      moved = applySculptBrush(start, brush, DT) || moved;
    expect(moved).toBe(true);
    expect(vertical(start.positions).span).toBeGreaterThan(
      vertical(plain.positions).span + start.radius * 0.2,
    );
    const edited = new PhysicalSculpture(parseSculpture(start)!);
    const untouched = new PhysicalSculpture(parseSculpture(plain)!);
    edited.sync();
    for (let frame = 0; frame < 15; frame++) {
      edited.step(DT);
      untouched.step(DT);
    }
    const kept = parseSculpture(edited.state)!;
    const reloaded = new PhysicalSculpture(kept);
    const twin = new PhysicalSculpture(parseSculpture(untouched.state)!);
    for (let frame = 0; frame < 15; frame++) {
      reloaded.step(DT);
      twin.step(DT);
    }
    expect(vertical(reloaded.state.positions).span).toBeGreaterThan(
      vertical(twin.state.positions).span + start.radius * 0.15,
    );
    expectMatter(reloaded.state, 64, 1);
  });

  it('a drag moves clay and the release does not restore the start', () => {
    const start = block(1);
    const engine = new PhysicalSculpture(start);
    const origin = centroid(engine.state.positions);
    let grip: MaterialInteraction = {
      point: [origin[0], origin[1], origin[2]],
      delta: [0, 0, 0],
      radius: 0.4,
      strength: 1,
      mode: 'primary',
      phase: 'start',
    };
    engine.step(DT, grip);
    for (let frame = 0; frame < 12; frame++) {
      grip = {
        ...grip,
        point: [origin[0] + 0.3, origin[1], origin[2]],
        phase: 'move',
      };
      engine.step(DT, grip);
    }
    engine.step(DT, { ...grip, phase: 'end' });
    const shifted = centroid(engine.state.positions)[0] - origin[0];
    expect(shifted).toBeGreaterThan(0.12);
    for (let frame = 0; frame < 20; frame++) engine.step(DT);
    expect(centroid(engine.state.positions)[0] - origin[0]).toBeGreaterThan(
      0.08,
    );
    expectMatter(engine.state, 64, 1);
  });

  it('cut halves stay apart', () => {
    const start = block(1);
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
    expectMatter(engine.state, 64, 1);
  });
});

describe('slime and ice are not the clay rule', () => {
  it('slime still slumps and cold ice does not use this clay gate', () => {
    const slime = new PhysicalSculpture(block(0));
    const ice = new PhysicalSculpture(block(2, 0.4));
    const slimeH = vertical(slime.state.positions).span;
    const iceH = vertical(ice.state.positions).span;
    land(slime, 180);
    land(ice, 180);
    expect(vertical(slime.state.positions).span).toBeLessThan(slimeH * 0.5);
    expect(vertical(ice.state.positions).span).toBeGreaterThan(iceH * 0.7);
    expectMatter(slime.state, 64, 0);
    expectMatter(ice.state, 64, 2);
  });
});

describe('workspace clay seed', () => {
  it('falls, stays clay, and remains a valid sculpture', () => {
    const seed = createMaterialSculpture('clay');
    expect(seed.materials.length).toBeGreaterThanOrEqual(32);
    const h0 = vertical(seed.positions).span;
    const y0 = centroid(seed.positions)[1];
    const engine = new PhysicalSculpture(seed);
    for (let frame = 0; frame < 240; frame++) engine.step(DT);
    const landed = vertical(engine.state.positions).span;
    expect(y0 - centroid(engine.state.positions)[1]).toBeGreaterThan(
      seed.radius,
    );
    expect(landed).toBeLessThan(h0);
    expect(landed).toBeGreaterThan(0);
    expectMatter(engine.state, seed.materials.length, 1);
  });
});
