import type { PhysicalSculpture } from '../core/physical-sculpture';
import type { Vec3 } from '../core/project';
import type { SculptBrushKind } from '../core/sculpt-brush';
import type { MaterialPointer } from './playground-input';

/** A contact belongs to either a sculpting brush or the hand, never both. */
export function advanceSculptFrame(
  engine: Pick<PhysicalSculpture, 'brush' | 'step'>,
  pointers: Pick<MaterialPointer, 'frame'>,
  tool: 'hand' | 'knife' | SculptBrushKind,
  paused: boolean,
  seconds: number,
  normal: Vec3,
): boolean {
  const brushing = tool === 'pinch' || tool === 'smooth';
  const gesture = pointers.frame(brushing ? false : paused);
  if (!gesture.run) return false;
  if (brushing) {
    let changed = false;
    for (const input of gesture.steps)
      changed =
        engine.brush(
          { kind: tool, point: [...input.point], normal, radius: input.radius },
          seconds / Math.max(1, gesture.steps.length),
        ) || changed;
    if (!paused) engine.step(seconds);
    return changed;
  }
  if (gesture.steps.length)
    for (const input of gesture.steps)
      engine.step(seconds / gesture.steps.length, input);
  else engine.step(seconds);
  return false;
}
