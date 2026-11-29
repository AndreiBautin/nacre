import {
  cameraBasis,
  dot,
  normalize,
  pointerRay,
  pointOnPlane,
  sub,
} from './camera';
import type { SculptSnapshot } from './physical-sculpture';
import type { Camera, Vec3 } from './project';
import { parseSculptTool, type SculptTool } from './sculpt-tools';

/**
 * A knife stroke from a drag on the screen. The two pointer positions are
 * the ends of a line drawn over the sculpture; the cut is the slice of the
 * world that line covers: the plane through the eye containing both
 * pointer rays. The stroke's ends are where those rays meet a
 * camera-facing plane through the centre of the sculpture's own bounds
 * (never a fixed origin), and its normal is the mean of the two rays, so
 * the blade's plane — spanned by the stroke and that normal, as
 * core/sculpt-tools builds it — is exactly that slice, in perspective too.
 * Pure: no DOM, no clock.
 */

export interface Viewport {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** A drag shorter than this, in CSS pixels, is a click, not a cut. */
export const MIN_DRAG = 4;
/** The protocol's knife radius. */
export const CUT_RADIUS = 0.3;

const finite = (...values: number[]): boolean => values.every(Number.isFinite);
const clamp = (n: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, n));

/** The centre of the particles' bounding box, or nothing if there are none. */
export function sculptureCentre(sculpture: SculptSnapshot): Vec3 | undefined {
  const p = sculpture.positions;
  if (p.length < 3 || p.length % 3 !== 0) return;
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3)
    for (let axis = 0; axis < 3; axis++) {
      const v = p[i + axis]!;
      if (!Number.isFinite(v)) return;
      lo[axis] = Math.min(lo[axis]!, v);
      hi[axis] = Math.max(hi[axis]!, v);
    }
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
}

/** The pointer ray for a client point, as the playground casts it. */
export function rayAt(
  camera: Camera,
  viewport: Viewport,
  point: ScreenPoint,
): { origin: Vec3; direction: Vec3 } {
  return pointerRay(
    camera,
    ((point.x - viewport.left) / viewport.width) * 2 - 1,
    1 - ((point.y - viewport.top) / viewport.height) * 2,
    viewport.width / viewport.height,
  );
}

/**
 * The knife a drag from `from` to `to` (client CSS pixels) cuts, or
 * undefined for anything that is not a real drag over a real view: a bad
 * camera or viewport, an empty sculpture, a drag under `MIN_DRAG`, or a
 * stroke the tool parser would refuse. Ends dragged off the canvas are
 * held at its edge.
 */
export function projectCutStroke(
  sculpture: SculptSnapshot,
  camera: Camera,
  viewport: Viewport,
  from: ScreenPoint,
  to: ScreenPoint,
): SculptTool | undefined {
  const { left, top, width, height } = viewport;
  if (!finite(left, top, width, height) || !(width > 0) || !(height > 0))
    return;
  if (
    !finite(camera.yaw, camera.pitch, camera.distance, camera.targetY ?? 0) ||
    !(camera.distance > 0)
  )
    return;
  if (!finite(from.x, from.y, to.x, to.y)) return;
  const hold = (p: ScreenPoint): ScreenPoint => ({
    x: clamp(p.x, left, left + width),
    y: clamp(p.y, top, top + height),
  });
  const a = hold(from);
  const b = hold(to);
  if (Math.hypot(b.x - a.x, b.y - a.y) < MIN_DRAG) return;
  const centre = sculptureCentre(sculpture);
  if (!centre) return;
  const { eye, forward } = cameraBasis(camera);
  // The sculpture has to be in front of the eye for a drag to be over it.
  if (dot(sub(centre, eye), forward) <= 0) return;
  const rayA = rayAt(camera, viewport, a);
  const rayB = rayAt(camera, viewport, b);
  // Both rays meet the camera-facing plane through the centre ahead of the eye.
  for (const ray of [rayA, rayB])
    if (!(dot(ray.direction, forward) > 0.0001)) return;
  const start = pointOnPlane(rayA.origin, rayA.direction, centre, forward);
  const end = pointOnPlane(rayB.origin, rayB.direction, centre, forward);
  const normal = normalize([
    rayA.direction[0] + rayB.direction[0],
    rayA.direction[1] + rayB.direction[1],
    rayA.direction[2] + rayB.direction[2],
  ]);
  // The parser is the trust boundary: out-of-bounds ends or a degenerate
  // normal give no tool rather than a quietly repaired one.
  return parseSculptTool({
    kind: 'knife',
    from: start,
    to: end,
    normal,
    radius: CUT_RADIUS,
  });
}
