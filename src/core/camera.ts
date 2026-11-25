import type { Camera, Vec3 } from './project';

/** Presentation changes the view, never the saved camera or simulation. */
export function presentationCamera(camera: Camera, phase: number): Camera {
  return { ...camera, yaw: camera.yaw + phase };
}

export function advancePresentation(
  phase: number,
  seconds: number,
  quietFor: number,
  enabled: boolean,
): number {
  if (
    !enabled ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(quietFor) ||
    seconds <= 0
  )
    return phase;
  const travel = (time: number): number => {
    const t = Math.max(0, time - 2),
      ramp = Math.min(1, t / 2);
    return 0.045 * (2 * (ramp ** 3 - 0.5 * ramp ** 4) + Math.max(0, t - 2));
  };
  return (
    (phase + travel(quietFor) - travel(quietFor - Math.min(seconds, 0.1))) %
    (Math.PI * 2)
  );
}
export const add = (a: Vec3, b: Vec3): Vec3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
export const sub = (a: Vec3, b: Vec3): Vec3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const scale = (a: Vec3, s: number): Vec3 => [
  a[0] * s,
  a[1] * s,
  a[2] * s,
];
export const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec3): number => Math.hypot(...a);
export const normalize = (a: Vec3): Vec3 =>
  scale(a, 1 / Math.max(0.00001, length(a)));
export function cameraBasis(camera: Camera): {
  eye: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
} {
  const eye: Vec3 = [
    Math.sin(camera.yaw) * Math.cos(camera.pitch) * camera.distance,
    Math.sin(camera.pitch) * camera.distance,
    Math.cos(camera.yaw) * Math.cos(camera.pitch) * camera.distance,
  ];
  const forward = normalize(scale(eye, -1));
  const right: Vec3 = [Math.cos(camera.yaw), 0, -Math.sin(camera.yaw)];
  const up: Vec3 = [
    -Math.sin(camera.yaw) * Math.sin(camera.pitch),
    Math.cos(camera.pitch),
    -Math.cos(camera.yaw) * Math.sin(camera.pitch),
  ];
  return { eye, forward, right, up };
}
export function pointerRay(
  camera: Camera,
  x: number,
  y: number,
  aspect: number,
): { origin: Vec3; direction: Vec3 } {
  const b = cameraBasis(camera);
  return {
    origin: b.eye,
    direction: normalize(
      add(
        b.forward,
        scale(add(scale(b.right, x * aspect), scale(b.up, y)), 0.4142),
      ),
    ),
  };
}
export function pickParticle(
  data: Float32Array,
  origin: Vec3,
  direction: Vec3,
): Vec3 | undefined {
  let nearest = Infinity;
  let hit: Vec3 | undefined;
  for (let i = 0; i < data.length; i += 8) {
    const p: Vec3 = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
    const offset = sub(p, origin);
    const t = dot(offset, direction);
    if (
      t > 0 &&
      length(sub(offset, scale(direction, t))) < 0.23 &&
      t < nearest
    ) {
      nearest = t;
      hit = add(origin, scale(direction, t));
    }
  }
  return hit;
}
export function pointOnPlane(
  origin: Vec3,
  direction: Vec3,
  point: Vec3,
  normal: Vec3,
): Vec3 {
  const denominator = dot(direction, normal);
  if (Math.abs(denominator) < 0.0001) return point;
  return add(
    origin,
    scale(direction, dot(sub(point, origin), normal) / denominator),
  );
}
