import { length, scale, sub, add } from './camera';
import type { Vec3 } from './project';
export function advanceStroke(
  current: Vec3,
  target: Vec3,
  maximumStep: number,
): { point: Vec3; delta: Vec3; reached: boolean } {
  const remaining = sub(target, current);
  const distance = length(remaining);
  const delta =
    distance > maximumStep
      ? scale(remaining, maximumStep / distance)
      : remaining;
  return {
    point: add(current, delta),
    delta,
    reached: distance <= maximumStep,
  };
}
