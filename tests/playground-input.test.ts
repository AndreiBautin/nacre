import { expect, test } from 'vitest';
import { createClay } from '../src/core/materials/clay';
import { createMagneticParticles } from '../src/core/materials/magnetic-particles';
import { createSilk } from '../src/core/materials/silk';
import type {
  MaterialEngine,
  MaterialInteraction,
  Vec3,
} from '../src/core/materials/types';
import {
  createMaterialPointer,
  type MaterialPointer,
  type PointerSample,
} from '../src/ui/playground-input';

const sample = (
  pointerId: number,
  point: Vec3,
  extras: Partial<PointerSample> = {},
): PointerSample => ({
  pointerId,
  button: 0,
  shiftKey: false,
  clientX: point[0],
  clientY: point[1],
  point,
  ...extras,
});

const pump = (
  engine: MaterialEngine,
  pointer: MaterialPointer,
  paused: boolean,
): readonly MaterialInteraction[] => {
  const frame = pointer.frame(paused);
  if (!frame.run) return [];
  if (frame.steps.length === 0) engine.step(1 / 60);
  else
    for (const input of frame.steps)
      engine.step(1 / 60 / frame.steps.length, input);
  return frame.steps;
};

const pointOf = (engine: MaterialEngine, index: number): Vec3 => {
  const p = engine.frame.positions;
  return [p[index * 3]!, p[index * 3 + 1]!, p[index * 3 + 2]!];
};

const silkPoint = (): { silk: ReturnType<typeof createSilk>; point: Vec3 } => {
  const silk = createSilk({ seed: 26, budget: 900 });
  const index = silk.pinned.findIndex((pinned) => !pinned);
  return { silk, point: pointOf(silk, index) };
};

test('one pointer owns a silk grab and another pointer cannot take or end it', () => {
  const { silk, point } = silkPoint();
  const pointer = createMaterialPointer();
  expect(pointer.acceptsDown(4, 1)).toBe(false);
  expect(pointer.down(sample(4, point, { button: 1 })).capture).toBe(false);
  const owned = pointer.down(sample(1, point));
  expect(owned.capture).toBe(true);
  if (!owned.capture) return;
  expect(owned.orbit).toBe(false);
  expect(pump(silk, pointer, false).at(-1)?.phase).toBe('start');
  expect(silk.grabbedCount).toBeGreaterThan(0);
  const held = silk.grabbedCount;

  expect(pointer.down(sample(2, [1, 1, 1])).capture).toBe(false);
  expect(pointer.moveKind(2)).toBe('ignore');
  pointer.contactMove(sample(2, [2, 2, 2]));
  expect(pointer.end(2)).toBeUndefined();
  const moved = pump(silk, pointer, false);
  expect(moved.at(-1)?.phase).toBe('move');
  expect(moved.at(-1)?.point).toEqual(point);
  expect(silk.grabbedCount).toBe(held);

  expect(pointer.end(1)).toBe(1);
  const released = pump(silk, pointer, false);
  expect(released.at(-1)?.phase).toBe('end');
  expect(released.at(-1)?.delta).toEqual([0, 0, 0]);
  expect(silk.grabbedCount).toBe(0);
  expect(pump(silk, pointer, false)).toEqual([]);

  pointer.down(sample(3, point));
  pump(silk, pointer, false);
  expect(silk.grabbedCount).toBeGreaterThan(0);
});

test('blur, hide, and lost capture release silk once and do not step while hidden or paused', () => {
  const { silk, point } = silkPoint();
  const pointer = createMaterialPointer();
  pointer.down(sample(1, point));
  pump(silk, pointer, false);
  expect(silk.grabbedCount).toBeGreaterThan(0);
  const held = Float32Array.from(silk.frame.positions);

  expect(pointer.hide()).toBe(1);
  expect(pointer.end()).toBeUndefined();
  expect(pointer.end(1)).toBeUndefined();
  expect(pointer.edgeCount).toBe(1);
  for (let i = 0; i < 4; i++) expect(pointer.frame(false).run).toBe(false);
  expect(silk.frame.positions).toEqual(held);
  expect(silk.grabbedCount).toBeGreaterThan(0);

  pointer.show();
  const resumed = pump(silk, pointer, false);
  expect(resumed.map((input) => input.phase)).toEqual(['end']);
  expect(silk.grabbedCount).toBe(0);
  const after = Float32Array.from(silk.frame.positions);
  pointer.hide();
  pointer.show();
  expect(pointer.frame(true).run).toBe(false);
  expect(silk.frame.positions).toEqual(after);

  pointer.down(sample(7, point));
  pointer.contactMove(sample(7, [point[0] + 0.2, point[1], point[2]]));
  pointer.end(7);
  const beforePause = Float32Array.from(silk.frame.positions);
  for (let i = 0; i < 5; i++) expect(pump(silk, pointer, true)).toEqual([]);
  expect(silk.frame.positions).toEqual(beforePause);
  expect(silk.grabbedCount).toBe(0);
  const played = pump(silk, pointer, false);
  expect(played.at(0)?.phase).toBe('start');
  expect(played.at(-1)?.phase).toBe('end');
  expect(silk.grabbedCount).toBe(0);

  pointer.down(sample(8, point));
  expect(pointer.end(8)).toBe(8);
  const lost: number[] = [];
  lost.push(pointer.edgeCount);
  expect(pointer.end(8)).toBeUndefined();
  expect(pointer.edgeCount).toBe(lost[0]);
});

test('a full paused queue still ends on the newest silk contact', () => {
  const { silk, point } = silkPoint();
  const pointer = createMaterialPointer();
  for (let i = 0; i < 20; i++) {
    pointer.down(sample(i + 1, point));
    pointer.end(i + 1);
  }
  expect(pointer.edgeCount).toBeLessThanOrEqual(16);
  expect(pointer.frame(true).run).toBe(false);
  expect(silk.grabbedCount).toBe(0);
  const played = pump(silk, pointer, false);
  expect(played.at(-1)?.phase).toBe('end');
  expect(silk.grabbedCount).toBe(0);
});

test('right-drag orbits and Shift stays secondary without a clay grab', () => {
  const pointer = createMaterialPointer();
  const begun = pointer.down(
    sample(1, [0, 0, 0], { button: 2, clientX: 10, clientY: 4 }),
  );
  expect(begun.capture).toBe(true);
  if (begun.capture) expect(begun.orbit).toBe(true);
  expect(pointer.orbitMove(16, 9)).toEqual({ dx: 6, dy: 5 });
  expect(pointer.moveKind(2)).toBe('ignore');
  expect(pointer.end(2)).toBeUndefined();
  expect(pointer.orbiting).toBe(true);
  pointer.end(1);

  const clay = createClay({ seed: 4, budget: 400 });
  const point = pointOf(clay, 0);
  pointer.down(sample(3, point, { shiftKey: true }));
  const steps = pump(clay, pointer, false);
  expect(steps[0]?.mode).toBe('secondary');
  pointer.contactMove(
    sample(3, [point[0] + 0.4, point[1] + 0.4, point[2]], { shiftKey: true }),
  );
  expect(pump(clay, pointer, false).at(-1)?.mode).toBe('secondary');
  pointer.end(3);
  expect(pump(clay, pointer, false).at(-1)?.phase).toBe('end');
});

test('clay and magnetic contacts release instead of keeping the pointer target', () => {
  const run = (release: boolean, pausedFlush: boolean): number => {
    const clay = createClay({ seed: 4, budget: 400 });
    const pointer = createMaterialPointer();
    const point = pointOf(clay, 20);
    const raised: Vec3 = [point[0], point[1] + 0.45, point[2]];
    pointer.down(sample(1, point));
    pump(clay, pointer, false);
    pointer.contactMove(sample(1, raised));
    for (let i = 0; i < 6; i++) pump(clay, pointer, false);
    if (release) {
      pointer.end(1);
      if (pausedFlush) expect(pump(clay, pointer, true)).toEqual([]);
      const ended = pump(clay, pointer, false);
      expect(ended.at(-1)?.phase).toBe('end');
    }
    for (let i = 0; i < 10; i++) pump(clay, pointer, false);
    const dx = clay.frame.positions[20 * 3]! - raised[0];
    const dy = clay.frame.positions[20 * 3 + 1]! - raised[1];
    const dz = clay.frame.positions[20 * 3 + 2]! - raised[2];
    return Math.hypot(dx, dy, dz);
  };
  expect(run(true, false)).toBeGreaterThan(run(false, false) + 0.05);
  expect(run(true, true)).toBeGreaterThan(run(false, false) + 0.05);

  const magnet = (hold: boolean): number => {
    const particles = createMagneticParticles({ seed: 5, budget: 500 });
    const pointer = createMaterialPointer();
    pointer.hover = true;
    const target: Vec3 = [0.15, 0.35, 0.05];
    pointer.down(sample(1, target));
    for (let i = 0; i < 40; i++) {
      pointer.contactMove(sample(1, target));
      pump(particles, pointer, false);
    }
    if (!hold) {
      const hidden = Float32Array.from(particles.frame.positions);
      pointer.hide();
      expect(pointer.frame(false).run).toBe(false);
      expect(particles.frame.positions).toEqual(hidden);
      pointer.show();
      const end = pump(particles, pointer, false);
      expect(end.at(-1)?.phase).toBe('end');
      expect(end.at(-1)?.delta).toEqual([0, 0, 0]);
      expect(pointer.end()).toBeUndefined();
    }
    for (let i = 0; i < 40; i++) pump(particles, pointer, false);
    let distance = 0;
    for (let i = 0; i < particles.frame.count; i++) {
      const dx = particles.frame.positions[i * 3]! - target[0];
      const dy = particles.frame.positions[i * 3 + 1]! - target[1];
      const dz = particles.frame.positions[i * 3 + 2]! - target[2];
      distance += Math.hypot(dx, dy, dz);
    }
    return distance / particles.frame.count;
  };
  expect(magnet(false)).toBeGreaterThan(magnet(true) + 0.02);
});
