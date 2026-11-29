import { expect, test, vi } from 'vitest';
import type { SculptBrush } from '../src/core/sculpt-brush';
import { createMaterialPointer } from '../src/ui/playground-input';
import { advanceSculptFrame } from '../src/ui/sculpt-frame';

const sample = {
  pointerId: 7,
  button: 0,
  shiftKey: false,
  clientX: 10,
  clientY: 20,
  point: [0, 0, 0] as const,
};
const normal: [number, number, number] = [0, 0, 1];

test('a held brush does not also pull the material with the hand', () => {
  const pointers = createMaterialPointer();
  pointers.down(sample);
  const engine = {
    brush: vi.fn<(brush: SculptBrush, seconds: number) => boolean>(() => true),
    step: vi.fn(),
  };
  expect(
    advanceSculptFrame(engine, pointers, 'pinch', false, 1 / 60, normal),
  ).toBe(true);
  expect(engine.brush).toHaveBeenCalledWith(
    { kind: 'pinch', point: [0, 0, 0], normal, radius: 0.65 },
    1 / 60,
  );
  expect(engine.step.mock.calls).toEqual([[1 / 60]]);
  advanceSculptFrame(engine, pointers, 'pinch', false, 1 / 60, normal);
  expect(engine.brush).toHaveBeenCalledTimes(2);
  expect(engine.step.mock.calls).toEqual([[1 / 60], [1 / 60]]);
});

test('paused brush edits run without gravity; a released tap is not lost', () => {
  const pointers = createMaterialPointer();
  pointers.down(sample);
  pointers.end(sample.pointerId);
  const engine = {
    brush: vi.fn<(brush: SculptBrush, seconds: number) => boolean>(() => true),
    step: vi.fn(),
  };
  advanceSculptFrame(engine, pointers, 'smooth', true, 1 / 60, normal);
  expect(engine.brush).toHaveBeenCalledTimes(2);
  expect(engine.brush.mock.calls.map(([, seconds]) => seconds)).toEqual([
    1 / 120,
    1 / 120,
  ]);
  expect(engine.step).not.toHaveBeenCalled();
  engine.brush.mockClear();
  advanceSculptFrame(engine, pointers, 'smooth', true, 1 / 60, normal);
  expect(engine.brush).not.toHaveBeenCalled();
});

test('the paused hand keeps queued contacts for normal playback', () => {
  const pointers = createMaterialPointer();
  pointers.down(sample);
  const engine = {
    brush: vi.fn<(brush: SculptBrush, seconds: number) => boolean>(() => true),
    step: vi.fn(),
  };
  advanceSculptFrame(engine, pointers, 'hand', true, 1 / 60, normal);
  expect(engine.step).not.toHaveBeenCalled();
  expect(pointers.edgeCount).toBe(1);
  advanceSculptFrame(engine, pointers, 'hand', false, 1 / 60, normal);
  expect(engine.step).toHaveBeenCalledTimes(1);
  expect(engine.brush).not.toHaveBeenCalled();
});

test('a hidden pointer never edits or advances physics', () => {
  const pointers = createMaterialPointer();
  pointers.down(sample);
  pointers.hide();
  const engine = {
    brush: vi.fn<(brush: SculptBrush, seconds: number) => boolean>(() => true),
    step: vi.fn(),
  };
  advanceSculptFrame(engine, pointers, 'pinch', false, 1 / 60, normal);
  expect(engine.brush).not.toHaveBeenCalled();
  expect(engine.step).not.toHaveBeenCalled();
});
