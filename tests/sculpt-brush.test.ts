import { describe, expect, it } from 'vitest';

import { createMaterialSculpture } from '../src/core/material-workspaces';
import {
  parseSculpture,
  PhysicalSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';
import type { Vec3 } from '../src/core/project';
import { applySculptBrush, type SculptBrush } from '../src/core/sculpt-brush';

const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
const length = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);
const unit = (v: Vec3): Vec3 => scale(v, 1 / length(v));
const at = (positions: readonly number[], index: number): Vec3 => [
  positions[index * 3]!,
  positions[index * 3 + 1]!,
  positions[index * 3 + 2]!,
];

/** Distance from the brush point, measured in the plane perpendicular to its normal. */
function tangentDistance(point: Vec3, brush: SculptBrush): number {
  const normal = unit(brush.normal);
  const offset = sub(point, brush.point);
  return length(sub(offset, scale(normal, dot(offset, normal))));
}

function meanTangent(
  state: SculptSnapshot,
  brush: SculptBrush,
  inside: number[],
): number {
  let sum = 0;
  for (const index of inside)
    sum += tangentDistance(at(state.positions, index), brush);
  return sum / inside.length;
}

/** Mean distance from each particle to the average of its intact-bond neighbours. */
function roughness(state: SculptSnapshot, indexes: number[]): number {
  let sum = 0;
  let counted = 0;
  for (const index of indexes) {
    const neighbours: number[] = [];
    for (let k = 0; k < state.bonds.length; k += 4) {
      if (state.bonds[k + 3] !== 1) continue;
      const a = state.bonds[k]!;
      const b = state.bonds[k + 1]!;
      if (a === index) neighbours.push(b);
      else if (b === index) neighbours.push(a);
    }
    if (neighbours.length === 0) continue;
    const mean: Vec3 = [0, 0, 0];
    for (const neighbour of neighbours) {
      const there = at(state.positions, neighbour);
      mean[0] += there[0];
      mean[1] += there[1];
      mean[2] += there[2];
    }
    mean[0] /= neighbours.length;
    mean[1] /= neighbours.length;
    mean[2] /= neighbours.length;
    sum += length(sub(at(state.positions, index), mean));
    counted += 1;
  }
  return sum / counted;
}

function near(state: SculptSnapshot, brush: SculptBrush): number[] {
  const found: number[] = [];
  for (let i = 0; i < state.materials.length; i++)
    if (length(sub(at(state.positions, i), brush.point)) <= brush.radius)
      found.push(i);
  return found;
}

function far(state: SculptSnapshot, brush: SculptBrush): number[] {
  const found: number[] = [];
  for (let i = 0; i < state.materials.length; i++)
    if (length(sub(at(state.positions, i), brush.point)) > brush.radius)
      found.push(i);
  return found;
}

function expectSameMatter(state: SculptSnapshot, before: SculptSnapshot): void {
  expect(state.materials).toEqual(before.materials);
  expect(state.temperatures).toEqual(before.temperatures);
  expect(state.fired).toEqual(before.fired);
  expect(state.positions).toHaveLength(before.positions.length);
  expect(state.bonds).toHaveLength(before.bonds.length);
}

function expectSamePairs(state: SculptSnapshot, before: SculptSnapshot): void {
  const pair = (bonds: readonly number[]): string[] => {
    const keys: string[] = [];
    for (let k = 0; k < bonds.length; k += 4)
      keys.push(`${bonds[k]}:${bonds[k + 1]}:${bonds[k + 3]}`);
    return keys;
  };
  expect(pair(state.bonds)).toEqual(pair(before.bonds));
}

function expectFarUntouched(
  state: SculptSnapshot,
  before: SculptSnapshot,
  outside: number[],
): void {
  const outsideSet = new Set(outside);
  for (const index of outside)
    expect(state.positions.slice(index * 3, index * 3 + 3)).toEqual(
      before.positions.slice(index * 3, index * 3 + 3),
    );
  for (let k = 0; k < state.bonds.length; k += 4) {
    if (
      !outsideSet.has(state.bonds[k]!) ||
      !outsideSet.has(state.bonds[k + 1]!)
    )
      continue;
    expect(state.bonds.slice(k, k + 4)).toEqual(before.bonds.slice(k, k + 4));
  }
}

function expectFiniteAndReadable(state: SculptSnapshot): void {
  for (const value of [
    ...state.positions,
    ...state.velocities,
    ...state.bonds,
    ...state.temperatures,
  ])
    expect(Number.isFinite(value)).toBe(true);
  expect(parseSculpture(state)).toBeDefined();
}

/** Rests of bonds that touch the brush move toward the distance the edit left. */
function expectRestsFollow(
  state: SculptSnapshot,
  before: SculptSnapshot,
  inside: number[],
): void {
  const touched = new Set(inside);
  let followed = 0;
  for (let k = 0; k < state.bonds.length; k += 4) {
    if (state.bonds[k + 3] !== 1) continue;
    const a = state.bonds[k]!;
    const b = state.bonds[k + 1]!;
    if (!touched.has(a) && !touched.has(b)) continue;
    const after = length(sub(at(state.positions, a), at(state.positions, b)));
    const prior = length(sub(at(before.positions, a), at(before.positions, b)));
    if (after === prior) continue;
    expect(Math.abs(state.bonds[k + 2]! - after)).toBeLessThan(
      Math.abs(before.bonds[k + 2]! - after),
    );
    followed += 1;
  }
  expect(followed).toBeGreaterThan(0);
}

function sheet(): SculptSnapshot {
  const count = 32;
  const positions: number[] = [];
  const bonds: number[] = [];
  const index = (x: number, z: number): number => z * 8 + x;
  for (let z = 0; z < 4; z++)
    for (let x = 0; x < 8; x++)
      positions.push((x - 3.5) * 0.1, 0, (z - 1.5) * 0.1);
  for (let z = 0; z < 4; z++)
    for (let x = 0; x < 8; x++) {
      if (x + 1 < 8) bonds.push(index(x, z), index(x + 1, z), 0.1, 1);
      if (z + 1 < 4) bonds.push(index(x, z), index(x, z + 1), 0.1, 1);
    }
  const parsed = parseSculpture({
    version: 1,
    positions,
    velocities: new Array<number>(count * 3).fill(0),
    materials: new Array<number>(count).fill(2),
    temperatures: new Array<number>(count).fill(0.4),
    fired: new Array<number>(count).fill(0),
    bonds,
    radius: 0.05,
  });
  if (!parsed) throw new Error('sheet fixture');
  return parsed;
}

/** Two ice patches with a gap and no bond between them. */
function apart(): SculptSnapshot {
  const positions: number[] = [];
  const bonds: number[] = [];
  const place = (originX: number): number => {
    const base = positions.length / 3;
    for (let z = 0; z < 4; z++)
      for (let x = 0; x < 4; x++)
        positions.push(originX + (x - 1.5) * 0.09, 0, (z - 1.5) * 0.09);
    for (let z = 0; z < 4; z++)
      for (let x = 0; x < 4; x++) {
        const here = base + z * 4 + x;
        if (x + 1 < 4) bonds.push(here, here + 1, 0.09, 1);
        if (z + 1 < 4) bonds.push(here, here + 4, 0.09, 1);
      }
    return base;
  };
  place(-1);
  place(1);
  const count = positions.length / 3;
  const parsed = parseSculpture({
    version: 1,
    positions,
    velocities: new Array<number>(count * 3).fill(0),
    materials: new Array<number>(count).fill(2),
    temperatures: new Array<number>(count).fill(0.4),
    fired: new Array<number>(count).fill(0),
    bonds,
    radius: 0.05,
  });
  if (!parsed) throw new Error('apart fixture');
  return parsed;
}

function clone(state: SculptSnapshot): SculptSnapshot {
  return {
    version: 1,
    positions: state.positions.slice(),
    velocities: state.velocities.slice(),
    materials: state.materials.slice(),
    temperatures: state.temperatures.slice(),
    fired: state.fired.slice(),
    bonds: state.bonds.slice(),
    radius: state.radius,
  };
}

const pinch: SculptBrush = {
  kind: 'pinch',
  point: [0, 0, 0],
  normal: [0, 1, 0],
  radius: 0.28,
};

describe('pinch', () => {
  it('draws nearby particles together in the tangent plane and leaves the rest', () => {
    const before = sheet();
    const state = clone(before);
    const inside = near(state, pinch);
    const outside = far(state, pinch);
    expect(inside.length).toBeGreaterThan(4);
    expect(outside.length).toBeGreaterThan(4);
    const opened = meanTangent(state, pinch, inside);
    expect(applySculptBrush(state, pinch, 0.5)).toBe(true);
    expect(meanTangent(state, pinch, inside)).toBeLessThan(opened);
    expectFarUntouched(state, before, outside);
    expectSameMatter(state, before);
    expectSamePairs(state, before);
    expectRestsFollow(state, before, inside);
    expectFiniteAndReadable(state);
  });

  it('pinches the real slime seed without moving particles outside the radius', () => {
    const before = createMaterialSculpture('slime');
    const state = clone(before);
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < state.materials.length; i++) {
      cx += state.positions[i * 3]!;
      cy += state.positions[i * 3 + 1]!;
      cz += state.positions[i * 3 + 2]!;
    }
    const brush: SculptBrush = {
      kind: 'pinch',
      point: [
        cx / state.materials.length,
        cy / state.materials.length,
        cz / state.materials.length,
      ],
      normal: [0, 1, 0],
      radius: 0.35,
    };
    const inside = near(state, brush);
    const outside = far(state, brush);
    expect(state.materials.length).toBe(1247);
    expect(inside.length).toBeGreaterThan(8);
    expect(outside.length).toBeGreaterThan(8);
    const opened = meanTangent(state, brush, inside);
    expect(applySculptBrush(state, brush, 0.5)).toBe(true);
    expect(meanTangent(state, brush, inside)).toBeLessThan(opened);
    expectFarUntouched(state, before, outside);
    expectSameMatter(state, before);
    expectSamePairs(state, before);
    expectFiniteAndReadable(state);
  });

  it('keeps the pinch after the solver runs, and the frame shows it', () => {
    const state = sheet();
    const brush = pinch;
    const inside = near(state, brush);
    const opened = meanTangent(state, brush, inside);
    const solver = new PhysicalSculpture(state);
    expect(solver.brush(brush, 0.5)).toBe(true);
    expect(meanTangent(solver.state, brush, inside)).toBeLessThan(opened);
    for (let i = 0; i < solver.state.positions.length; i++)
      expect(solver.frame.positions[i]).toBeCloseTo(
        solver.state.positions[i]!,
        5,
      );
    for (let step = 0; step < 12; step++) solver.step(1 / 60);
    expect(meanTangent(solver.state, brush, inside)).toBeLessThan(opened);
    expectFiniteAndReadable(solver.state);
  });
});

describe('smooth', () => {
  it('reduces a local bump and does not reach the far side of the sheet', () => {
    const state = sheet();
    let particle = 0;
    let best = Infinity;
    for (let i = 0; i < state.materials.length; i++) {
      const distance = length(at(state.positions, i));
      if (distance < best) {
        best = distance;
        particle = i;
      }
    }
    state.positions[particle * 3 + 1] = 0.12;
    const before = clone(state);
    const brush: SculptBrush = {
      kind: 'smooth',
      point: at(state.positions, particle),
      normal: [0, 1, 0],
      radius: 0.25,
    };
    const inside = near(before, brush);
    const outside = far(before, brush);
    expect(outside.length).toBeGreaterThan(4);
    const opened = roughness(state, inside);
    expect(applySculptBrush(state, brush, 0.5)).toBe(true);
    expect(roughness(state, inside)).toBeLessThan(opened);
    expectFarUntouched(state, before, outside);
    expectSameMatter(state, before);
    expectSamePairs(state, before);
    expectRestsFollow(state, before, inside);
    expectFiniteAndReadable(state);
  });

  it('does not join a separate fragment or move it', () => {
    const before = apart();
    const state = clone(before);
    const brush: SculptBrush = {
      kind: 'smooth',
      point: [-1, 0, 0],
      normal: [0, 1, 0],
      radius: 0.3,
    };
    const right = far(state, brush).filter(
      (index) => state.positions[index * 3]! > 0,
    );
    expect(right).toHaveLength(16);
    const inside = near(state, brush);
    const opened = roughness(state, inside);
    expect(applySculptBrush(state, brush, 0.5)).toBe(true);
    expect(roughness(state, inside)).toBeLessThan(opened);
    expectFarUntouched(state, before, right);
    expectSamePairs(state, before);
    for (let k = 0; k < state.bonds.length; k += 4) {
      const a = state.bonds[k]!;
      const b = state.bonds[k + 1]!;
      expect(state.positions[a * 3]! > 0).toBe(state.positions[b * 3]! > 0);
    }
    expectFiniteAndReadable(state);
  });
});

describe('a brush that should do nothing', () => {
  it('misses when the radius reaches no particle', () => {
    const before = sheet();
    const state = clone(before);
    const brush: SculptBrush = {
      kind: 'pinch',
      point: [2, 2, 2],
      normal: [0, 1, 0],
      radius: 0.2,
    };
    expect(near(state, brush)).toHaveLength(0);
    expect(applySculptBrush(state, brush, 0.5)).toBe(false);
    expect(state.positions).toEqual(before.positions);
    expect(state.velocities).toEqual(before.velocities);
    expect(state.bonds).toEqual(before.bonds);
  });

  it('rejects a brush or a duration that is not a real edit', () => {
    const before = sheet();
    const bad: SculptBrush[] = [
      {
        kind: 'pinch',
        point: [Number.NaN, 0, 0],
        normal: [0, 1, 0],
        radius: 0.2,
      },
      { kind: 'smooth', point: [0, 0, 0], normal: [0, 0, 0], radius: 0.2 },
      { kind: 'pinch', point: [0, 0, 0], normal: [0, 1, 0], radius: 0 },
    ];
    for (const brush of bad) {
      const state = clone(before);
      expect(applySculptBrush(state, brush, 0.5)).toBe(false);
      expect(state.positions).toEqual(before.positions);
      expect(state.bonds).toEqual(before.bonds);
    }
    const state = clone(before);
    expect(applySculptBrush(state, pinch, 0)).toBe(false);
    expect(applySculptBrush(state, pinch, -0.5)).toBe(false);
    expect(state.positions).toEqual(before.positions);
    expect(state.bonds).toEqual(before.bonds);
  });
});
