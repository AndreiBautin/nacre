import { describe, expect, it } from 'vitest';

import { createMaterialSculpture } from '../src/core/material-workspaces';
import {
  parseSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';
import { createKnifePass } from '../src/core/progressive-knife';
import type { SculptTool } from '../src/core/sculpt-tools';

const WALL = 2.55;
const FLOOR = -1.25;

type Knife = Extract<SculptTool, { kind: 'knife' }>;

const through: Knife = {
  kind: 'knife',
  from: [0, -1, 0],
  to: [0, 1, 0],
  normal: [0, 0, 1],
  radius: 0.35,
};

const miss: Knife = {
  kind: 'knife',
  from: [3, -1, 0],
  to: [3, 1, 0],
  normal: [0, 0, 1],
  radius: 0.2,
};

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

/** Thirty-two particles, several bonds crossing x = 0. Material 0, 1, or 2. */
function patch(material: number): SculptSnapshot {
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
    materials: new Array<number>(count).fill(material),
    temperatures: new Array<number>(count).fill(0.4),
    fired: new Array<number>(count).fill(0),
    bonds,
    radius: 0.05,
  });
  if (!parsed) throw new Error('patch fixture');
  return parsed;
}

function crossing(state: SculptSnapshot): number[] {
  const bonds: number[] = [];
  for (let k = 0; k < state.bonds.length; k += 4) {
    if (state.bonds[k + 3] !== 1) continue;
    const a = state.positions[state.bonds[k]! * 3]!;
    const b = state.positions[state.bonds[k + 1]! * 3]!;
    if (a * b < 0) bonds.push(k);
  }
  return bonds;
}

function intactCrossing(
  state: SculptSnapshot,
  keys: readonly number[],
): number {
  let count = 0;
  for (const k of keys) if (state.bonds[k + 3] === 1) count += 1;
  return count;
}

function gap(state: SculptSnapshot): number {
  const left: number[] = [];
  const right: number[] = [];
  for (let i = 0; i < state.materials.length; i++) {
    if (state.positions[i * 3]! < 0) left.push(i);
    else right.push(i);
  }
  let best = Infinity;
  for (const a of left)
    for (const b of right) {
      const d = Math.hypot(
        state.positions[a * 3]! - state.positions[b * 3]!,
        state.positions[a * 3 + 1]! - state.positions[b * 3 + 1]!,
        state.positions[a * 3 + 2]! - state.positions[b * 3 + 2]!,
      );
      if (d < best) best = d;
    }
  return best;
}

function maxMove(state: SculptSnapshot, start: SculptSnapshot): number {
  let best = 0;
  for (let i = 0; i < state.positions.length; i++)
    best = Math.max(best, Math.abs(state.positions[i]! - start.positions[i]!));
  return best;
}

function expectHeld(state: SculptSnapshot, start: SculptSnapshot): void {
  expect(state.materials).toEqual(start.materials);
  expect(state.temperatures).toEqual(start.temperatures);
  expect(state.fired).toEqual(start.fired);
  expect(state.materials).toHaveLength(start.materials.length);
  expect(state.positions).toHaveLength(start.positions.length);
  expect(parseSculpture(state)).toBeDefined();
  const floor = FLOOR + state.radius * 0.7;
  for (let i = 0; i < state.positions.length; i += 3) {
    expect(state.positions[i]!).toBeGreaterThanOrEqual(-WALL);
    expect(state.positions[i]!).toBeLessThanOrEqual(WALL);
    expect(state.positions[i + 1]!).toBeGreaterThanOrEqual(floor);
    expect(state.positions[i + 1]!).toBeLessThanOrEqual(WALL);
    expect(state.positions[i + 2]!).toBeGreaterThanOrEqual(-WALL);
    expect(state.positions[i + 2]!).toBeLessThanOrEqual(WALL);
  }
}

function hold(
  material: number,
  frames: number,
): { intact: number[]; gap: number[]; move: number } {
  const start = patch(material);
  const live = clone(start);
  const keys = crossing(start);
  const pass = createKnifePass(start);
  pass.update(through);
  const intact: number[] = [];
  const gaps: number[] = [];
  for (let frame = 0; frame < frames; frame++) {
    pass.advance(live, 1 / 60);
    intact.push(intactCrossing(live, keys));
    gaps.push(gap(live));
  }
  return { intact, gap: gaps, move: maxMove(live, start) };
}

describe('a knife held down', () => {
  it('changes the live patch before the stroke ends, and the first frame is not a 10 radius jump', () => {
    const start = patch(0);
    const saved = clone(start);
    const live = clone(start);
    const pass = createKnifePass(start);
    expect(start.positions).toEqual(saved.positions);
    expect(start.bonds).toEqual(saved.bonds);
    pass.update(through);
    expect(pass.pending).toBe(true);
    expect(pass.advance(live, 1 / 60)).toBe(true);
    expect(maxMove(live, start)).toBeGreaterThan(0);
    expect(maxMove(live, start)).toBeLessThan(start.radius * 10);
    expect(pass.pending).toBe(true);
    expect(start.positions).toEqual(saved.positions);
    expect(start.bonds).toEqual(saved.bonds);
    expectHeld(live, start);
  });

  it('eventually parts a through cut without dropping matter', () => {
    const start = patch(0);
    const live = clone(start);
    const keys = crossing(start);
    expect(keys.length).toBeGreaterThan(2);
    const pass = createKnifePass(start);
    pass.update(through);
    let parted = false;
    for (let frame = 0; frame < 600 && !parted; frame++) {
      pass.advance(live, 1 / 60);
      parted = intactCrossing(live, keys) === 0 && gap(live) > start.radius * 2;
    }
    expect(parted).toBe(true);
    expect(maxMove(live, start)).toBeLessThan(start.radius * 10);
    expectHeld(live, start);
  });

  it('stretches slime, slices clay, and snaps ice on different frames', () => {
    const frames = 240;
    const slime = hold(0, frames);
    const clay = hold(1, frames);
    const ice = hold(2, frames);
    const drop = (intact: number[]): number => {
      let best = 0;
      for (let i = 1; i < intact.length; i++)
        best = Math.max(best, intact[i - 1]! - intact[i]!);
      return best;
    };
    const iceDone = ice.intact.findIndex((count) => count === 0);
    expect(iceDone).toBeGreaterThan(0);
    expect(slime.intact[iceDone]!).toBeGreaterThan(0);
    expect(drop(ice.intact)).toBeGreaterThan(drop(slime.intact));
    const claySteps = clay.intact.filter(
      (count, index) => index > 0 && count < clay.intact[index - 1]!,
    ).length;
    expect(claySteps).toBeGreaterThan(1);
    expect(drop(clay.intact)).toBeLessThan(drop(ice.intact));
    expect(slime.gap[iceDone]!).toBeLessThan(ice.gap[iceDone]!);
    expect(slime.move).toBeLessThan(0.05 * 10);
    expect(clay.move).toBeLessThan(0.05 * 10);
    expect(ice.move).toBeLessThan(0.05 * 10);
  });

  it('parts the real slime seed without a first-frame teleport', () => {
    const start = createMaterialSculpture('slime');
    const live = clone(start);
    const x = start.positions[0]!;
    const knife: Knife = {
      kind: 'knife',
      from: [x, -1.5, 0],
      to: [x, 1.5, 0],
      normal: [0, 0, 1],
      radius: 0.4,
    };
    const pass = createKnifePass(start);
    pass.update(knife);
    expect(pass.advance(live, 1 / 60)).toBe(true);
    expect(maxMove(live, start)).toBeLessThan(start.radius * 10);
    let severed = 0;
    const before = start.bonds.slice();
    for (let frame = 0; frame < 180; frame++) pass.advance(live, 1 / 60);
    for (let k = 0; k < live.bonds.length; k += 4)
      if (before[k + 3] === 1 && live.bonds[k + 3] === 0) severed += 1;
    expect(severed).toBeGreaterThan(0);
    expect(live.materials).toHaveLength(1247);
    expectHeld(live, start);
  });
});

describe('the pass keeps its baseline and the live world', () => {
  it.each([0, 1, 2])(
    'idle holding does not precharge material %i before contact',
    (material) => {
      const start = patch(material);
      const immediate = clone(start);
      const waited = clone(start);
      const a = createKnifePass(start);
      const b = createKnifePass(start);
      for (let i = 0; i < 120; i++)
        expect(b.advance(waited, 1 / 60)).toBe(false);
      expect(waited).toEqual(start);
      a.update(through);
      b.update(through);
      for (let i = 0; i < 60; i++) {
        a.advance(immediate, 1 / 60);
        b.advance(waited, 1 / 60);
        expect(waited).toEqual(immediate);
      }
    },
  );

  it.each([0, 1, 2])(
    'reports every actual edit for material %i so Undo can capture it',
    (material) => {
      const live = patch(material);
      const pass = createKnifePass(live);
      pass.update(through);
      for (let frame = 0; frame < 8; frame++) {
        const before = clone(live);
        const changed = pass.advance(live, 1 / 60);
        expect(changed).toBe(JSON.stringify(live) !== JSON.stringify(before));
      }
    },
  );

  it('does not move the canonical snapshot, and a repeated update does not stack clearance', () => {
    const start = patch(1);
    const saved = clone(start);
    const once = clone(start);
    const many = clone(start);
    const single = createKnifePass(start);
    single.update(through);
    single.advance(once, 1 / 60);
    const repeated = createKnifePass(start);
    for (let i = 0; i < 5; i++) repeated.update(through);
    repeated.advance(many, 1 / 60);
    expect(once.positions).toEqual(many.positions);
    expect(once.bonds).toEqual(many.bonds);
    expect(start.positions).toEqual(saved.positions);
    expect(start.bonds).toEqual(saved.bonds);
  });

  it('keeps an unrelated shift of the live patch', () => {
    const start = patch(0);
    const plain = clone(start);
    const shifted = clone(start);
    for (let i = 1; i < shifted.positions.length; i += 3)
      shifted.positions[i]! += 0.15;
    const offset = clone(shifted);
    const a = createKnifePass(start);
    const b = createKnifePass(start);
    a.update(through);
    b.update(through);
    expect(a.advance(plain, 1 / 60)).toBe(true);
    expect(b.advance(shifted, 1 / 60)).toBe(true);
    for (let i = 1; i < shifted.positions.length; i += 3)
      expect(shifted.positions[i]! - plain.positions[i]!).toBe(
        offset.positions[i]! - start.positions[i]!,
      );
    expect(shifted.positions).not.toEqual(offset.positions);
  });

  it('a miss, a cancel, and a bad time do not keep editing', () => {
    const start = patch(2);
    const live = clone(start);
    const pass = createKnifePass(start);
    pass.update(miss);
    expect(pass.advance(live, 1 / 60)).toBe(false);
    expect(live.positions).toEqual(start.positions);
    expect(live.bonds).toEqual(start.bonds);
    pass.update(through);
    expect(pass.advance(live, 0)).toBe(false);
    expect(pass.advance(live, -0.2)).toBe(false);
    expect(pass.advance(live, Number.NaN)).toBe(false);
    expect(live.positions).toEqual(start.positions);
    // Scoring can consume contact work before a visible ice fracture.
    for (let i = 0; i < 30; i++) pass.advance(live, 1 / 60);
    expect(live.positions).not.toEqual(start.positions);
    const mid = clone(live);
    pass.cancel();
    expect(pass.pending).toBe(false);
    expect(pass.advance(live, 1 / 60)).toBe(false);
    expect(live.positions).toEqual(mid.positions);
    expect(live.bonds).toEqual(mid.bonds);
    const again = clone(start);
    const closed = createKnifePass(start);
    closed.update(through);
    for (let i = 0; i < 30; i++) closed.advance(again, 1 / 60);
    closed.end();
    // End finishes touched work; only cancel abandons future work.
    closed.update(miss);
    for (let i = 0; i < 240 && closed.pending; i++)
      closed.advance(again, 1 / 60);
    expect(closed.pending).toBe(false);
    const after = clone(again);
    expect(closed.advance(again, 1 / 60)).toBe(false);
    expect(again).toEqual(after);
    expect(maxMove(after, start)).toBeLessThan(start.radius * 10);
  });
});
