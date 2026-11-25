import { expect, test } from 'vitest';
import { advanceStroke } from '../src/core/gesture';
import type { Vec3 } from '../src/core/project';
test('a fast drag retains its entire displacement across bounded brush steps', () => {
  let current: Vec3 = [0, 0, 0];
  const target: Vec3 = [1.4, 0.8, -0.2];
  for (let frame = 0; frame < 50; frame++) {
    const next = advanceStroke(current, target, 0.1);
    expect(Math.hypot(...next.delta)).toBeLessThanOrEqual(0.100001);
    current = next.point;
    if (next.reached) break;
  }
  expect(current[0]).toBeCloseTo(target[0]);
  expect(current[1]).toBeCloseTo(target[1]);
  expect(current[2]).toBeCloseTo(target[2]);
});
