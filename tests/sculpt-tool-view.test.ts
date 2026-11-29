import { expect, test } from 'vitest';
import {
  KNIFE_CANVAS,
  KNIFE_TIP,
  knifeTilt,
  MAX_TILT,
  bladeAngle,
  extendTrail,
  flightMs,
  REST_ANGLE,
  TRAIL_POINTS,
  trailAttribute,
} from '../src/ui/sculpt-tool-view';

test('the knife trail keeps only the newest points and skips repeats', () => {
  let trail: readonly { x: number; y: number }[] = [];
  for (let k = 0; k < 40; k += 1)
    trail = extendTrail(trail, { x: k * 4, y: 10 });
  expect(trail).toHaveLength(TRAIL_POINTS);
  expect(trail[trail.length - 1]).toEqual({ x: 156, y: 10 });
  expect(trail[0]).toEqual({ x: (40 - TRAIL_POINTS) * 4, y: 10 });
  const same = extendTrail(trail, { x: 156.5, y: 10.5 });
  expect(same).toBe(trail);
  expect(
    trailAttribute([
      { x: 1, y: 2.25 },
      { x: 3.5, y: 4 },
    ]),
  ).toBe('1.0,2.3 3.5,4.0');
});

test('the blade turns towards the stroke with its handle trailing, gently', () => {
  // Dragging right: the handle settles pointing left (rotation +90).
  let angle = REST_ANGLE;
  for (let k = 0; k < 60; k += 1)
    angle = bladeAngle(
      angle,
      { x: k * 10, y: 0 },
      { x: k * 10 + 10, y: 0 },
      true,
    );
  expect(angle).toBeCloseTo(90, 0);
  // One move turns at most 14 degrees: no swing from a jitter or a flick.
  const flick = bladeAngle(0, { x: 0, y: 0 }, { x: 0, y: -50 }, true);
  expect(Math.abs(flick)).toBeLessThanOrEqual(14 + 1e-9);
  // Not cutting, or barely moving, leaves the angle alone.
  expect(bladeAngle(12, { x: 0, y: 0 }, { x: 40, y: 0 }, false)).toBe(12);
  expect(bladeAngle(12, { x: 0, y: 0 }, { x: 1, y: 1 }, true)).toBe(12);
});

test('the blade takes the short way round', () => {
  // From 170 towards -170 (190): turns +, not 340 degrees back.
  const next = bladeAngle(170, { x: 0, y: 0 }, { x: -10, y: 1.8 }, true);
  expect(next).toBeGreaterThan(170);
  expect(next - 170).toBeLessThanOrEqual(14 + 1e-9);
});

test('a throw flies longer for farther, within bounds', () => {
  expect(flightMs({ x: 0, y: 0 }, { x: 0, y: 0 })).toBe(160);
  expect(flightMs({ x: 0, y: 0 }, { x: 300, y: 400 })).toBe(375);
  expect(flightMs({ x: 0, y: 0 }, { x: 5000, y: 0 })).toBe(520);
});

test('the blade rolls gently with a sideways sweep, within bounds, and settles flat', () => {
  let tilt = 0;
  for (let k = 0; k < 40; k += 1) tilt = knifeTilt(tilt, 200, false);
  expect(tilt).toBeCloseTo(MAX_TILT, 4);
  for (let k = 0; k < 40; k += 1) tilt = knifeTilt(tilt, -200, false);
  expect(tilt).toBeCloseTo(-MAX_TILT, 4);
  // One small move rolls only a little: no flicker from a jitter.
  expect(Math.abs(knifeTilt(0, 4, false))).toBeLessThan(0.05);
  // Still, it settles back towards flat.
  let still = MAX_TILT;
  for (let k = 0; k < 40; k += 1) still = knifeTilt(still, 0, false);
  expect(Math.abs(still)).toBeLessThan(0.001);
  // Reduced motion, or a broken delta, holds it flat.
  expect(knifeTilt(0.4, 200, true)).toBe(0);
  expect(knifeTilt(0.4, Number.NaN, false)).toBe(0);
});

test('the knife canvas keeps its tip where the pointer is', () => {
  expect(KNIFE_CANVAS).toEqual({ width: 160, height: 210 });
  expect(KNIFE_TIP).toEqual({ x: 80, y: 12 });
});
