import { describe, expect, it } from 'vitest';

import type { MaterialInteraction } from '../src/core/materials/types';
import {
  parseSculpture,
  PhysicalSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';
import { applySculptBrush } from '../src/core/sculpt-brush';

const DT = 1 / 60;

/** Same braced block for clay and slime. Face diagonals bond; not an axial lattice. */
function block(material: number): SculptSnapshot {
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
        temperatures.push(0.4);
        fired.push(0);
      }
  const count = materials.length;
  const bonds: number[] = [];
  for (let a = 0; a < count; a++)
    for (let b = a + 1; b < count; b++) {
      const span = Math.hypot(
        positions[a * 3]! - positions[b * 3]!,
        positions[a * 3 + 1]! - positions[b * 3 + 1]!,
        positions[a * 3 + 2]! - positions[b * 3 + 2]!,
      );
      if (span < radius * 1.9) bonds.push(a, b, span, 1);
    }
  const face = Math.hypot(spacing, spacing);
  expect(face).toBeLessThan(radius * 1.9);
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
  if (!snapshot) throw new Error('braced block is not a valid sculpture');
  return snapshot;
}

function centroidX(positions: readonly number[]): number {
  let x = 0;
  const count = positions.length / 3;
  for (let i = 0; i < count; i++) x += positions[i * 3]!;
  return x / count;
}

function meanShift(from: readonly number[], to: readonly number[]): number {
  const count = from.length / 3;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    sum += Math.hypot(
      to[i * 3]! - from[i * 3]!,
      to[i * 3 + 1]! - from[i * 3 + 1]!,
      to[i * 3 + 2]! - from[i * 3 + 2]!,
    );
  }
  return sum / count;
}

function tug(
  material: number,
  frames: number,
  travel: number,
): {
  engine: PhysicalSculpture;
  start: number[];
  atRelease: number;
} {
  const engine = new PhysicalSculpture(block(material));
  const start = engine.state.positions.slice();
  const origin = centroidX(start);
  let grip: MaterialInteraction = {
    point: [origin, 0.14, 0],
    delta: [0, 0, 0],
    radius: 0.45,
    strength: 1,
    mode: 'primary',
    phase: 'start',
  };
  engine.step(DT, grip);
  for (let frame = 1; frame <= frames; frame++) {
    grip = {
      ...grip,
      point: [origin + (travel * frame) / frames, 0.14, 0],
      phase: 'move',
    };
    engine.step(DT, grip);
  }
  const atRelease = centroidX(engine.state.positions);
  engine.step(DT, { ...grip, phase: 'end' });
  return { engine, start, atRelease };
}

describe('clay is heavier than slime under the same hand', () => {
  it('a short tug shifts slime markedly more than clay', () => {
    const clay = tug(1, 4, 0.35);
    const slime = tug(0, 4, 0.35);
    const clayShift = meanShift(clay.start, clay.engine.state.positions);
    const slimeShift = meanShift(slime.start, slime.engine.state.positions);
    expect(slimeShift).toBeGreaterThan(clayShift * 1.8);
  });

  it('a sustained pull still carries clay, and release does not sling it', () => {
    const clay = tug(1, 36, 0.55);
    const carried = clay.atRelease - centroidX(clay.start);
    expect(carried).toBeGreaterThan(0.12);
    for (let frame = 0; frame < 20; frame++) clay.engine.step(DT);
    const after = centroidX(clay.engine.state.positions);
    const rebound = Math.abs(after - clay.atRelease);
    expect(rebound).toBeLessThan(Math.abs(carried) * 0.35);
    expect(after).toBeGreaterThan(centroidX(clay.start) + carried * 0.5);
  });
});

describe('weight does not drop sculpt, reload, or a cut', () => {
  it('a raise on clay outlasts reload against an unsulpted twin', () => {
    const start = block(1);
    const plain = parseSculpture(start)!;
    let y = 0;
    for (let i = 1; i < start.positions.length; i += 3)
      y += start.positions[i]!;
    y /= 64;
    const brush = {
      kind: 'raise' as const,
      point: [0, y, 0] as [number, number, number],
      normal: [0, 1, 0] as [number, number, number],
      radius: 0.25,
    };
    let moved = false;
    for (let frame = 0; frame < 45; frame++)
      moved = applySculptBrush(start, brush, DT) || moved;
    expect(moved).toBe(true);
    const height = (positions: readonly number[]) => {
      let low = Infinity;
      let high = -Infinity;
      for (let i = 1; i < positions.length; i += 3) {
        const sample = positions[i]!;
        if (sample < low) low = sample;
        if (sample > high) high = sample;
      }
      return high - low;
    };
    const edited = new PhysicalSculpture(parseSculpture(start)!);
    const untouched = new PhysicalSculpture(parseSculpture(plain)!);
    edited.sync();
    for (let frame = 0; frame < 12; frame++) {
      edited.step(DT);
      untouched.step(DT);
    }
    const reloaded = new PhysicalSculpture(parseSculpture(edited.state)!);
    const twin = new PhysicalSculpture(parseSculpture(untouched.state)!);
    for (let frame = 0; frame < 12; frame++) {
      reloaded.step(DT);
      twin.step(DT);
    }
    expect(height(reloaded.state.positions)).toBeGreaterThan(
      height(twin.state.positions),
    );
  });

  it('cut clay halves keep moving apart', () => {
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
    const gap = () => {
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
    expect(parseSculpture(engine.state)).toBeDefined();
  });
});
