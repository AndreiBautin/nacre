import { describe, expect, it } from 'vitest';

import { projectCutStroke } from '../src/core/cut-stroke';
import { cutSculpture } from '../src/core/immediate-cut';
import { createMaterialSculpture } from '../src/core/material-workspaces';
import {
  PhysicalSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';
import type { Camera, Vec3 } from '../src/core/project';
import type { SculptTool } from '../src/core/sculpt-tools';

const camera: Camera = { yaw: 0.35, pitch: 0.23, distance: 6.4, targetY: -0.5 };
const view = { left: 0, top: 0, width: 900, height: 600 };
const through = [
  { x: 450, y: 30 },
  { x: 450, y: 570 },
] as const;
const nick = [
  { x: 450, y: 40 },
  { x: 450, y: 78 },
] as const;

const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
const unit = (v: Vec3): Vec3 => {
  const n = Math.hypot(v[0], v[1], v[2]);
  return scale(v, 1 / n);
};
const at = (positions: readonly number[], index: number): Vec3 => [
  positions[index * 3]!,
  positions[index * 3 + 1]!,
  positions[index * 3 + 2]!,
];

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

function settle(state: SculptSnapshot, steps: number): SculptSnapshot {
  const solver = new PhysicalSculpture(clone(state));
  for (let i = 0; i < steps; i++) solver.step(1 / 60);
  return solver.state;
}

function translate(state: SculptSnapshot, by: Vec3): SculptSnapshot {
  const next = clone(state);
  for (let i = 0; i < next.positions.length; i += 3) {
    next.positions[i]! += by[0];
    next.positions[i + 1]! += by[1];
    next.positions[i + 2]! += by[2];
  }
  return next;
}

/** 1 and 2 are the two largest intact-bond pieces. 0 is anything else. */
function pieces(state: SculptSnapshot): Int16Array {
  const count = state.materials.length;
  const parent = Array.from({ length: count }, (_, index) => index);
  const find = (index: number): number => {
    let at = index;
    while (parent[at] !== at) at = parent[at]!;
    return at;
  };
  for (let k = 0; k < state.bonds.length; k += 4) {
    if (state.bonds[k + 3] !== 1) continue;
    const a = find(state.bonds[k]!);
    const b = find(state.bonds[k + 1]!);
    if (a !== b) parent[a] = b;
  }
  const size = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const root = find(i);
    size.set(root, (size.get(root) ?? 0) + 1);
  }
  const ranked = [...size.entries()].sort((a, b) => b[1] - a[1]);
  const label = new Int16Array(count);
  const first = ranked[0]?.[0];
  const second = ranked[1]?.[0];
  for (let i = 0; i < count; i++) {
    const root = find(i);
    label[i] = root === first ? 1 : root === second ? 2 : 0;
  }
  return label;
}

function counts(label: Int16Array): { one: number; two: number } {
  let one = 0;
  let two = 0;
  for (const value of label) {
    if (value === 1) one += 1;
    else if (value === 2) two += 1;
  }
  return { one, two };
}

function side(
  point: Vec3,
  tool: Extract<SculptTool, { kind: 'knife' }>,
): number {
  const view = unit(tool.normal);
  const stroke = sub(tool.to, tool.from);
  const across = sub(stroke, scale(view, dot(stroke, view)));
  const plane = unit([
    across[1] * view[2] - across[2] * view[1],
    across[2] * view[0] - across[0] * view[2],
    across[0] * view[1] - across[1] * view[0],
  ]);
  return dot(sub(point, tool.from), plane);
}

function progress(
  point: Vec3,
  tool: Extract<SculptTool, { kind: 'knife' }>,
): number {
  const view = unit(tool.normal);
  const stroke = sub(tool.to, tool.from);
  const across = sub(stroke, scale(view, dot(stroke, view)));
  const rel = sub(point, tool.from);
  const flat = sub(rel, scale(view, dot(rel, view)));
  return dot(flat, across) / dot(across, across);
}

function gap(state: SculptSnapshot, label: Int16Array): number {
  let best = Infinity;
  const a: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < label.length; i++) {
    if (label[i] === 1) a.push(i);
    else if (label[i] === 2) b.push(i);
  }
  for (const left of a) {
    for (const right of b) {
      const d = Math.hypot(
        state.positions[left * 3]! - state.positions[right * 3]!,
        state.positions[left * 3 + 1]! - state.positions[right * 3 + 1]!,
        state.positions[left * 3 + 2]! - state.positions[right * 3 + 2]!,
      );
      if (d < best) best = d;
    }
  }
  return best;
}

function joined(state: SculptSnapshot, label: Int16Array): number {
  let bonds = 0;
  for (let k = 0; k < state.bonds.length; k += 4) {
    if (state.bonds[k + 3] !== 1) continue;
    const a = label[state.bonds[k]!]!;
    const b = label[state.bonds[k + 1]!]!;
    if (a !== 0 && b !== 0 && a !== b) bonds += 1;
  }
  return bonds;
}

describe('a full slime cut stays two pieces', () => {
  const fresh = createMaterialSculpture('slime');
  const body = translate(settle(fresh, 48), [0.35, 0.12, -0.28]);
  const tool = projectCutStroke(body, camera, view, through[0], through[1]);

  it('moves both halves apart instead of opening a ribbon', () => {
    expect(fresh.materials.length).toBe(1247);
    expect(tool?.kind).toBe('knife');
    if (tool?.kind !== 'knife') return;
    const opened = cutSculpture(body, tool);
    expect(opened).toBeDefined();
    if (!opened) return;
    expect(opened.materials).toEqual(body.materials);
    expect(opened.temperatures).toEqual(body.temperatures);
    expect(opened.fired).toEqual(body.fired);
    const label = pieces(opened);
    const size = counts(label);
    expect(size.one).toBeGreaterThan(body.materials.length * 0.3);
    expect(size.two).toBeGreaterThan(body.materials.length * 0.3);
    expect(joined(opened, label)).toBe(0);
    let moved = 0;
    const members = size.one + size.two;
    for (let i = 0; i < label.length; i++) {
      if (label[i] === 0) continue;
      const d = Math.hypot(
        opened.positions[i * 3]! - body.positions[i * 3]!,
        opened.positions[i * 3 + 1]! - body.positions[i * 3 + 1]!,
        opened.positions[i * 3 + 2]! - body.positions[i * 3 + 2]!,
      );
      if (d > body.radius * 0.25) moved += 1;
    }
    expect(moved).toBeGreaterThan(members * 0.8);
    expect(gap(opened, label)).toBeGreaterThan(body.radius * 2.2);
  }, 20000);

  it('does not bond the two halves back together over 24 steps', () => {
    expect(tool?.kind).toBe('knife');
    if (tool?.kind !== 'knife') return;
    const opened = cutSculpture(body, tool);
    expect(opened).toBeDefined();
    if (!opened) return;
    const label = pieces(opened);
    const later = settle(opened, 24);
    expect(joined(later, label)).toBe(0);
    expect(gap(later, label)).toBeGreaterThan(body.radius * 1.9);
  }, 20000);

  it('a short stroke leaves the far half uncut and unmoved', () => {
    const knife = projectCutStroke(body, camera, view, nick[0], nick[1]);
    expect(knife?.kind).toBe('knife');
    if (knife?.kind !== 'knife') return;
    const opened = cutSculpture(body, knife) ?? body;
    const far: number[] = [];
    for (let i = 0; i < body.materials.length; i++) {
      const t = progress(at(body.positions, i), knife);
      if (t < -0.05 || t > 1.05) far.push(i);
    }
    expect(far.length).toBeGreaterThan(200);
    for (const index of far) {
      expect(opened.positions.slice(index * 3, index * 3 + 3)).toEqual(
        body.positions.slice(index * 3, index * 3 + 3),
      );
    }
    const farSet = new Set(far);
    for (let k = 0; k < body.bonds.length; k += 4) {
      if (!farSet.has(body.bonds[k]!) || !farSet.has(body.bonds[k + 1]!))
        continue;
      expect(opened.bonds[k + 3]).toBe(body.bonds[k + 3]);
    }
  }, 20000);

  it('severs a plane particle from the negative side and keeps its positive bond', () => {
    expect(tool?.kind).toBe('knife');
    if (tool?.kind !== 'knife') return;
    const hitOf = (a: number, b: number): Vec3 => {
      const sa = side(at(body.positions, a), tool);
      const sb = side(at(body.positions, b), tool);
      const t = sa / (sa - sb);
      return at(body.positions, a).map(
        (value, axis) => value + (at(body.positions, b)[axis]! - value) * t,
      ) as Vec3;
    };
    let negativeBond = -1;
    let positiveBond = -1;
    let negativeMover = -1;
    let positiveMover = -1;
    for (let k = 0; k < body.bonds.length; k += 4) {
      if (body.bonds[k + 3] !== 1) continue;
      const a = body.bonds[k]!;
      const b = body.bonds[k + 1]!;
      const sa = side(at(body.positions, a), tool);
      const sb = side(at(body.positions, b), tool);
      if (!(sa * sb < 0)) continue;
      if (negativeBond < 0 && sb < 0) {
        negativeBond = k;
        negativeMover = a;
      } else if (negativeBond < 0 && sa < 0) {
        negativeBond = k;
        negativeMover = b;
      }
      if (positiveBond < 0 && sb > 0) {
        positiveBond = k;
        positiveMover = a;
      } else if (positiveBond < 0 && sa > 0) {
        positiveBond = k;
        positiveMover = b;
      }
      if (negativeBond >= 0 && positiveBond >= 0) break;
    }
    expect(negativeBond).toBeGreaterThanOrEqual(0);
    expect(positiveBond).toBeGreaterThanOrEqual(0);
    const plant = (mover: number, other: number): SculptSnapshot => {
      const next = clone(body);
      const hit = hitOf(mover, other);
      next.positions[mover * 3] = hit[0];
      next.positions[mover * 3 + 1] = hit[1];
      next.positions[mover * 3 + 2] = hit[2];
      return next;
    };
    const negativeOther =
      body.bonds[
        negativeBond + (negativeMover === body.bonds[negativeBond] ? 1 : 0)
      ]!;
    const negativeBody = plant(negativeMover, negativeOther);
    // Exact plane membership. A negative residue is a projection bug, not a looser cut.
    expect(
      side(at(negativeBody.positions, negativeMover), tool),
    ).toBeGreaterThanOrEqual(0);
    const opened = cutSculpture(negativeBody, tool);
    expect(opened).toBeDefined();
    if (!opened) return;
    expect(opened.bonds[negativeBond + 3]).toBe(0);
    expect(opened.materials).toEqual(negativeBody.materials);
    expect(opened.positions.length).toBe(negativeBody.positions.length);
    const label = pieces(opened);
    expect(label[negativeMover]).not.toBe(0);
    expect(label[negativeMover]).not.toBe(label[negativeOther]);
    const positiveOther =
      body.bonds[
        positiveBond + (positiveMover === body.bonds[positiveBond] ? 1 : 0)
      ]!;
    const positiveBody = plant(positiveMover, positiveOther);
    expect(
      side(at(positiveBody.positions, positiveMover), tool),
    ).toBeGreaterThanOrEqual(0);
    const kept = cutSculpture(positiveBody, tool);
    expect(kept).toBeDefined();
    if (!kept) return;
    expect(kept.bonds[positiveBond + 3]).toBe(1);
    const keptPieces = pieces(kept);
    expect(keptPieces[positiveMover]).toBe(keptPieces[positiveOther]);
  }, 20000);
});

/** Solver room: walls at ±2.55, floor clearance at -1.25 plus 0.7 radii. */
const WALL = 2.55;
const FLOOR = -1.25;

/**
 * Settled slime already rests on the floor. Slide it in +Z until the
 * furthest particle sits on the positive wall. The cut is the playground
 * stroke at 1920×1080, x = 770, y = 520 to 940.
 */
function againstFloorAndPositiveWall(state: SculptSnapshot): SculptSnapshot {
  const next = clone(state);
  let minY = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < next.positions.length; i += 3) {
    minY = Math.min(minY, next.positions[i + 1]!);
    maxZ = Math.max(maxZ, next.positions[i + 2]!);
  }
  const dy = FLOOR + next.radius * 0.7 - minY;
  const dz = WALL - maxZ;
  for (let i = 0; i < next.positions.length; i += 3) {
    next.positions[i + 1]! += dy;
    next.positions[i + 2]! += dz;
  }
  return next;
}

function insideRoom(state: SculptSnapshot): boolean {
  const floor = FLOOR + state.radius * 0.7;
  for (let i = 0; i < state.positions.length; i += 3) {
    if (Math.abs(state.positions[i]!) > WALL) return false;
    if (Math.abs(state.positions[i + 2]!) > WALL) return false;
    if (state.positions[i + 1]! < floor) return false;
    if (state.positions[i + 1]! > WALL) return false;
  }
  return true;
}

describe('a through cut in the floor and positive-z corner', () => {
  const cornerCamera: Camera = {
    yaw: 0.35,
    pitch: 0.23,
    distance: 6.4,
    targetY: -0.5,
  };
  const cornerView = { left: 0, top: 0, width: 1920, height: 1080 };
  const cornerStroke = [
    { x: 770, y: 520 },
    { x: 770, y: 940 },
  ] as const;
  const settled = settle(createMaterialSculpture('slime'), 48);
  const body = againstFloorAndPositiveWall(settled);
  const tool = projectCutStroke(
    body,
    cornerCamera,
    cornerView,
    cornerStroke[0],
    cornerStroke[1],
  );

  it('parts both pieces rigidly, with room to spare inside the walls', () => {
    expect(tool?.kind).toBe('knife');
    if (tool?.kind !== 'knife') return;
    for (const end of [tool.from, tool.to, tool.normal]) {
      for (const value of end) expect(Number.isFinite(value)).toBe(true);
    }
    for (const end of [tool.from, tool.to])
      for (const value of end) {
        expect(value).toBeGreaterThanOrEqual(-8);
        expect(value).toBeLessThanOrEqual(8);
      }
    const opened = cutSculpture(body, tool);
    expect(opened).toBeDefined();
    if (!opened) return;
    expect(opened.materials).toEqual(body.materials);
    const label = pieces(opened);
    const size = counts(label);
    expect(size.one).toBeGreaterThan(body.materials.length * 0.3);
    expect(size.two).toBeGreaterThan(body.materials.length * 0.3);
    expect(joined(opened, label)).toBe(0);
    for (const piece of [1, 2]) {
      let origin = -1;
      for (let i = 0; i < label.length; i++)
        if (label[i] === piece) {
          origin = i;
          break;
        }
      const shift = [0, 1, 2].map(
        (axis) =>
          opened.positions[origin * 3 + axis]! -
          body.positions[origin * 3 + axis]!,
      );
      for (let i = 0; i < label.length; i++) {
        if (label[i] !== piece) continue;
        for (let axis = 0; axis < 3; axis++)
          expect(
            opened.positions[i * 3 + axis]! - body.positions[i * 3 + axis]!,
          ).toBeCloseTo(shift[axis]!, 12);
      }
    }
    expect(insideRoom(opened)).toBe(true);
    expect(gap(opened, label)).toBeGreaterThan(body.radius * 2.2);
  }, 20000);
});
