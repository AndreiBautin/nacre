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

/** Solver room, the same walls and floor the sculpture already steps inside. */
const WALL = 2.55;
const FLOOR = -1.25;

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

/** Signed motion along the supplied outward normal. */
function along(
  before: SculptSnapshot,
  after: SculptSnapshot,
  index: number,
  normal: Vec3,
): number {
  return dot(
    sub(at(after.positions, index), at(before.positions, index)),
    unit(normal),
  );
}

function nearestAndRim(
  state: SculptSnapshot,
  brush: SculptBrush,
): [number, number] {
  const inside = near(state, brush).sort(
    (a, b) =>
      length(sub(at(state.positions, a), brush.point)) -
      length(sub(at(state.positions, b), brush.point)),
  );
  return [inside[0]!, inside[inside.length - 1]!];
}

function expectTangentialStable(
  state: SculptSnapshot,
  before: SculptSnapshot,
  normal: Vec3,
): void {
  const n = unit(normal);
  for (let i = 0; i < state.materials.length; i++) {
    const delta = sub(at(state.positions, i), at(before.positions, i));
    const sideways = sub(delta, scale(n, dot(delta, n)));
    expect(length(sideways)).toBe(0);
  }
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

function expectMatterStable(
  state: SculptSnapshot,
  before: SculptSnapshot,
): void {
  expect(state.materials).toEqual(before.materials);
  expect(state.temperatures).toEqual(before.temperatures);
  expect(state.fired).toEqual(before.fired);
  expect(state.materials).toHaveLength(before.materials.length);
  expect(state.positions).toHaveLength(before.positions.length);
  expect(state.bonds).toHaveLength(before.bonds.length);
  const pairs = (bonds: readonly number[]): string[] => {
    const keys: string[] = [];
    for (let k = 0; k < bonds.length; k += 4)
      keys.push(`${bonds[k]}:${bonds[k + 1]}:${bonds[k + 3]}`);
    return keys;
  };
  expect(pairs(state.bonds)).toEqual(pairs(before.bonds));
}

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

function expectInRoom(state: SculptSnapshot): void {
  const floor = FLOOR + state.radius * 0.7;
  for (let i = 0; i < state.positions.length; i += 3) {
    expect(state.positions[i]!).toBeGreaterThanOrEqual(-WALL);
    expect(state.positions[i]!).toBeLessThanOrEqual(WALL);
    expect(state.positions[i + 1]!).toBeGreaterThanOrEqual(floor);
    expect(state.positions[i + 1]!).toBeLessThanOrEqual(WALL);
    expect(state.positions[i + 2]!).toBeGreaterThanOrEqual(-WALL);
    expect(state.positions[i + 2]!).toBeLessThanOrEqual(WALL);
    expect(Number.isFinite(state.positions[i]!)).toBe(true);
    expect(Number.isFinite(state.positions[i + 1]!)).toBe(true);
    expect(Number.isFinite(state.positions[i + 2]!)).toBe(true);
  }
  expect(parseSculpture(state)).toBeDefined();
}

function sheet(height = 0): SculptSnapshot {
  const count = 32;
  const positions: number[] = [];
  const bonds: number[] = [];
  const index = (x: number, z: number): number => z * 8 + x;
  for (let z = 0; z < 4; z++)
    for (let x = 0; x < 8; x++)
      positions.push((x - 3.5) * 0.1, height, (z - 1.5) * 0.1);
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

function brushAt(
  kind: 'raise' | 'carve',
  point: Vec3,
  normal: Vec3,
  radius: number,
): SculptBrush {
  return { kind, point, normal, radius };
}

describe('raise and carve', () => {
  const point: Vec3 = [0, 0, 0];
  const outward: Vec3 = [0, 1, 0];
  const radius = 0.32;

  it('raises a bulge and carves a dent, stronger at the centre than the rim', () => {
    const before = sheet();
    const raised = clone(before);
    const carved = clone(before);
    const up = brushAt('raise', point, outward, radius);
    const down = brushAt('carve', point, outward, radius);
    const inside = near(before, up);
    const outside = far(before, up);
    const [core, rim] = nearestAndRim(before, up);
    expect(inside.length).toBeGreaterThan(4);
    expect(outside.length).toBeGreaterThan(4);
    expect(core).not.toBe(rim);
    expect(applySculptBrush(raised, up, 0.5)).toBe(true);
    expect(applySculptBrush(carved, down, 0.5)).toBe(true);
    const raiseCore = along(before, raised, core, outward);
    const carveCore = along(before, carved, core, outward);
    expect(raiseCore).toBeGreaterThan(0);
    expect(carveCore).toBeLessThan(0);
    expect(raiseCore).toBeGreaterThan(
      Math.abs(along(before, raised, rim, outward)),
    );
    expect(Math.abs(carveCore)).toBeGreaterThan(
      Math.abs(along(before, carved, rim, outward)),
    );
    let raiseMean = 0;
    let carveMean = 0;
    for (const index of inside) {
      raiseMean += along(before, raised, index, outward);
      carveMean += along(before, carved, index, outward);
    }
    expect(raiseMean / inside.length).toBeGreaterThan(0);
    expect(carveMean / inside.length).toBeLessThan(0);
    expectTangentialStable(raised, before, outward);
    expectTangentialStable(carved, before, outward);
    expectFarUntouched(raised, before, outside);
    expectFarUntouched(carved, before, outside);
    expectMatterStable(raised, before);
    expectMatterStable(carved, before);
    expectRestsFollow(raised, before, inside);
    expectRestsFollow(carved, before, inside);
    expectInRoom(raised);
    expectInRoom(carved);
  });

  it('builds the real slime seed from a surface particle, not the empty fold centre', () => {
    const before = createMaterialSculpture('slime');
    const pointOnSurface: Vec3 = [
      before.positions[0]!,
      before.positions[1]!,
      before.positions[2]!,
    ];
    const normal: Vec3 = [0, 1, 0];
    const up = brushAt('raise', pointOnSurface, normal, 0.35);
    const raised = clone(before);
    const carved = clone(before);
    const inside = near(before, up);
    const outside = far(before, up);
    const [core, rim] = nearestAndRim(before, up);
    expect(before.materials.length).toBe(1247);
    expect(inside.length).toBeGreaterThan(8);
    expect(outside.length).toBeGreaterThan(8);
    expect(applySculptBrush(raised, up, 0.5)).toBe(true);
    expect(
      applySculptBrush(
        carved,
        brushAt('carve', pointOnSurface, normal, 0.35),
        0.5,
      ),
    ).toBe(true);
    expect(along(before, raised, core, normal)).toBeGreaterThan(0);
    expect(along(before, carved, core, normal)).toBeLessThan(0);
    expect(Math.abs(along(before, raised, core, normal))).toBeGreaterThan(
      Math.abs(along(before, raised, rim, normal)),
    );
    expectTangentialStable(raised, before, normal);
    expectFarUntouched(raised, before, outside);
    expectFarUntouched(carved, before, outside);
    expectMatterStable(raised, before);
    expectMatterStable(carved, before);
    expectInRoom(raised);
  });

  it('stops a raise at the room wall instead of leaving the snapshot', () => {
    const before = sheet(2.549);
    const state = clone(before);
    const up = brushAt('raise', [0, 2.549, 0], [0, 1, 0], 0.32);
    const outside = far(before, up);
    expect(outside.length).toBeGreaterThan(4);
    expect(applySculptBrush(state, up, 0.5)).toBe(true);
    expectInRoom(state);
    expectTangentialStable(state, before, [0, 1, 0]);
    expectFarUntouched(state, before, outside);
    expectMatterStable(state, before);
  });

  it('keeps a raised ridge after the solver runs, and the frame matches', () => {
    const before = sheet();
    const outwardX: Vec3 = [1, 0, 0];
    const up = brushAt('raise', [0, 0, 0], outwardX, 0.32);
    const [core] = nearestAndRim(before, up);
    const solver = new PhysicalSculpture(clone(before));
    expect(solver.brush(up, 0.5)).toBe(true);
    const lifted = along(before, solver.state, core, outwardX);
    expect(lifted).toBeGreaterThan(0);
    for (let i = 0; i < solver.state.positions.length; i++)
      expect(solver.frame.positions[i]).toBeCloseTo(
        solver.state.positions[i]!,
        5,
      );
    for (let step = 0; step < 12; step++) solver.step(1 / 60);
    expect(along(before, solver.state, core, outwardX)).toBeGreaterThan(0);
    expectInRoom(solver.state);
    expectMatterStable(solver.state, before);
  });
});

describe('a raise or carve that should do nothing', () => {
  it('rejects a bad brush or a non-positive duration and leaves the patch', () => {
    const before = sheet();
    const bad: SculptBrush[] = [
      brushAt('raise', [Number.NaN, 0, 0], [0, 1, 0], 0.32),
      brushAt('carve', [0, 0, 0], [0, 0, 0], 0.32),
      brushAt('raise', [0, 0, 0], [0, 1, 0], 0),
    ];
    for (const brush of bad) {
      const state = clone(before);
      expect(applySculptBrush(state, brush, 0.5)).toBe(false);
      expect(state.positions).toEqual(before.positions);
      expect(state.bonds).toEqual(before.bonds);
    }
    for (const seconds of [0, -0.5, Number.NaN]) {
      const state = clone(before);
      expect(
        applySculptBrush(
          state,
          brushAt('carve', [0, 0, 0], [0, 1, 0], 0.32),
          seconds,
        ),
      ).toBe(false);
      expect(state.positions).toEqual(before.positions);
      expect(state.bonds).toEqual(before.bonds);
    }
  });
});
