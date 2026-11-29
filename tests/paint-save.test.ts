import { expect, test } from 'vitest';
import { createPaintSave } from '../src/ui/paint-save';

test('coalesces edits after a frame opportunity and writes the latest state', () => {
  const frames: (() => void)[] = [];
  let state = 'first';
  const saved: string[] = [];
  const saves = createPaintSave(
    (callback) => frames.push(callback),
    () => saved.push(state),
  );
  saves.request();
  state = 'second';
  saves.request();
  expect(frames).toHaveLength(1);
  frames.shift()!();
  expect(saved).toEqual([]);
  expect(saves.pending).toBe(true);
  frames.shift()!();
  expect(saved).toEqual(['second']);
  expect(saves.pending).toBe(false);
});

test('an exit or workspace change flushes now and invalidates old callbacks', () => {
  const frames: (() => void)[] = [];
  const saved: string[] = [];
  let state = 'slime cut';
  const saves = createPaintSave(
    (callback) => frames.push(callback),
    () => saved.push(state),
  );
  saves.request();
  frames.shift()!();
  saves.flush();
  expect(saved).toEqual(['slime cut']);
  state = 'clay cut';
  saves.request();
  frames.shift()!(); // The stale second frame must not flush the new request.
  expect(saved).toEqual(['slime cut']);
  expect(saves.pending).toBe(true);
  frames.shift()!();
  frames.shift()!();
  expect(saved).toEqual(['slime cut', 'clay cut']);
});
