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

  it('drops a bond that only touches the plane', () => {
    expect(tool?.kind).toBe('knife');
    if (tool?.kind !== 'knife') return;
    const planted = clone(body);
    let bond = -1;
    for (let k = 0; k < planted.bonds.length; k += 4) {
      if (planted.bonds[k + 3] !== 1) continue;
      const a = planted.bonds[k]!;
      const b = planted.bonds[k + 1]!;
      const sa = side(at(planted.positions, a), tool);
      const sb = side(at(planted.positions, b), tool);
      if (!(sa * sb < 0)) continue;
      const t = sa / (sa - sb);
      const hit = at(planted.positions, a).map(
        (value, axis) => value + (at(planted.positions, b)[axis]! - value) * t,
      ) as Vec3;
      planted.positions[a * 3] = hit[0];
      planted.positions[a * 3 + 1] = hit[1];
      planted.positions[a * 3 + 2] = hit[2];
      bond = k;
      break;
    }
    expect(bond).toBeGreaterThanOrEqual(0);
    const opened = cutSculpture(planted, tool);
    expect(opened).toBeDefined();
    if (!opened || bond < 0) return;
    expect(opened.bonds[bond + 3]).toBe(0);
    expect(opened.materials).toEqual(planted.materials);
  }, 20000);
});
