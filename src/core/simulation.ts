export const FIELD_SIZE = 160;
export const NEIGHBOR_LIMIT = 256;
export const REST_DISTANCE = 0.137;
export const SUPPORT_RADIUS = 0.28;
export const PRESSURE = 420;
export const COHESION = 7;
export const VISCOSITY = 7;
export const DAMPING = 2.8;
export const GRAVITY = 3.6;
export const SLIME_STIFFNESS = 38;
export const SLIME_DAMPING = 5;

// Scalar reference for an isolated liquid particle. The GPU solver adds neighbor
// pressure/cohesion/viscosity; this establishes the integration and floor rules.
export function integrateIsolated(
  y: number,
  vy: number,
  dt: number,
  gravity: boolean,
  frozen: boolean,
): { y: number; vy: number } {
  if (frozen) return { y, vy: 0 };
  if (!Number.isFinite(dt) || dt <= 0) return { y, vy };
  const step = Math.min(dt, 1 / 60);
  let nextVy = Math.max(
    -4,
    Math.min(
      4,
      (vy - (gravity ? GRAVITY : 0) * step) * Math.exp(-DAMPING * step),
    ),
  );
  let nextY = y + nextVy * step;
  const floor = gravity ? -1.25 : -2.6;
  if (nextY < floor) {
    nextY = floor;
    nextVy = Math.abs(nextVy) * 0.12;
  }
  if (nextY > 2.65) {
    nextY = 2.65;
    nextVy *= -0.1;
  }
  return { y: nextY, vy: nextVy };
}
