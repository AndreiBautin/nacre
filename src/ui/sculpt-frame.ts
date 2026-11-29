import type { PhysicalSculpture } from '../core/physical-sculpture';
import type { Vec3 } from '../core/project';
import type { MaterialPointer } from './playground-input';

/** A contact belongs to either a sculpting brush or the hand, never both. */
export function advanceSculptFrame(
  engine: Pick<PhysicalSculpture, 'brush' | 'step'>,
  pointers: Pick<MaterialPointer, 'frame'>,
  tool: 'hand' | 'move' | 'sculpt' | 'knife' | 'pinch' | 'smooth',
  paused: boolean,
  seconds: number,
  normal: Vec3,
): boolean {
  const brushing = tool === 'sculpt' || tool === 'pinch' || tool === 'smooth';
  const gesture = pointers.frame(brushing ? false : paused);
  if (!gesture.run) return false;
  if (brushing) {
    let changed = false;
    for (const input of gesture.steps)
      changed =
        engine.brush(
          {
            kind:
              tool === 'sculpt'
                ? input.mode === 'secondary'
                  ? 'carve'
                  : 'raise'
                : tool,
            point: [...input.point],
            // The camera's forward vector points into the surface. Sculpt's
            // core contract takes the outward direction toward the viewer.
            normal:
              tool === 'sculpt' ? [-normal[0], -normal[1], -normal[2]] : normal,
            radius: input.radius,
          },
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
