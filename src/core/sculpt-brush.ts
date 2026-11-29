import type { SculptSnapshot } from './physical-sculpture';
import type { Vec3 } from './project';

/**
 * Continuous sculpting brushes, applied a time step at a time while the
 * pointer is held. Both are local, deterministic and bounded:
 *
 * - **Pinch** gathers matter toward the brush centre across the screen:
 *   each particle moves toward the brush's view axis, in the plane facing
 *   the viewer, so a pinch draws a ridge together without collapsing the
 *   body along its depth.
 * - **Raise** and **Carve** push the surface out along the brush's outward
 *   normal, or in against it, most at the centre and nothing at the edge:
 *   a bulge or a dent grows while held. Only the coordinate along the
 *   normal changes, so the surface does not slide sideways.
 * - **Smooth** relaxes roughness: each particle moves toward the average of
 *   the neighbours it is bonded to. Only intact bonds count, so separate
 *   pieces are never bridged, and nothing is bonded, heated, frozen or
 *   removed.
 *
 * The change is kept: every intact bond touching a moved particle takes its
 * new length as its rest length (at most 1), and moved particles lose most
 * of their velocity, so the solver neither springs the shape back nor
 * flings it. Particles outside the brush, temperatures, firing and
 * materials are untouched. No clock and no randomness.
 */

export type SculptBrushKind = 'pinch' | 'smooth' | 'raise' | 'carve';

export interface SculptBrush {
  kind: SculptBrushKind;
  point: Vec3;
  normal: Vec3;
  radius: number;
}

/** The largest time step one call applies, in seconds. */
const MAX_STEP = 1 / 30;
/** Brush radius bounds, in room units. */
const MIN_RADIUS = 0.05;
const MAX_RADIUS = 1.5;
/** How fast each brush works at its centre, as a share of the gap per second. */
const PINCH_RATE = 2.4;
const SMOOTH_RATE = 7;
/**
 * Raise and carve speed at the brush centre, as a share of the brush radius
 * per second: held for half a second to a second, a bulge or dent grows to
 * a sixth to a third of the brush, never in one step.
 */
const BUILD_RATE = 0.35;
/** However long a step, a particle moves at most this share of its gap. */
const MAX_SHARE = 0.45;
/** The room, as the solver bounds it (physical-sculpture.ts). */
const WALL = 2.55;
const FLOOR = -1.25;
/** Bond rest lengths a snapshot accepts. */
const REST_MIN = 0.0011;
const REST_MAX = 1;

/** How each material yields to a brush: slime most, unfired clay well, ice and fired clay a little. */
function yieldOf(snapshot: SculptSnapshot, i: number): number {
  if (snapshot.fired[i] === 1) return 0.3;
  const m = snapshot.materials[i];
  return m === 0 ? 1 : m === 1 ? 0.75 : 0.35;
}

const finite3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) &&
  v.length === 3 &&
  v.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * Apply one step of the brush to `snapshot`, in place. True if any
 * particle moved; false, and nothing changed, for an invalid brush or
 * step, or a brush over nothing.
 */
export function applySculptBrush(
  snapshot: SculptSnapshot,
  brush: SculptBrush,
  seconds: number,
): boolean {
  if (!Number.isFinite(seconds) || seconds <= 0) return false;
  if (
    brush.kind !== 'pinch' &&
    brush.kind !== 'smooth' &&
    brush.kind !== 'raise' &&
    brush.kind !== 'carve'
  )
    return false;
  if (!finite3(brush.point) || !finite3(brush.normal)) return false;
  if (!Number.isFinite(brush.radius) || brush.radius <= 0) return false;
  const nl = Math.hypot(brush.normal[0], brush.normal[1], brush.normal[2]);
  if (!(nl > 1e-6)) return false;
  const n: Vec3 = [
    brush.normal[0] / nl,
    brush.normal[1] / nl,
    brush.normal[2] / nl,
  ];
  const radius = Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, brush.radius));
  const dt = Math.min(seconds, MAX_STEP);
  const p = snapshot.positions;
  const count = snapshot.materials.length;
  const [cx, cy, cz] = brush.point;

  // Who the brush touches, and how strongly: a smooth falloff to its edge.
  const weight = new Float64Array(count);
  const touched: number[] = [];
  for (let i = 0; i < count; i++) {
    const k = i * 3;
    const d = Math.hypot(p[k]! - cx, p[k + 1]! - cy, p[k + 2]! - cz);
    if (d >= radius) continue;
    const q = 1 - (d / radius) * (d / radius);
    weight[i] = q * q * yieldOf(snapshot, i);
    if (weight[i]! > 0) touched.push(i);
  }
  if (touched.length === 0) return false;

  // Where each touched particle is going, decided from the positions as
  // they were, so the result does not depend on particle order.
  const moves = new Float64Array(count * 3);
  if (brush.kind === 'raise' || brush.kind === 'carve') {
    // Along the outward normal (inward for carve), most at the centre; at
    // most half a particle's radius in any one step.
    const out = brush.kind === 'raise' ? 1 : -1;
    const reach = Math.min(BUILD_RATE * radius * dt, snapshot.radius * 0.5);
    for (const i of touched) {
      const k = i * 3;
      const f = out * reach * weight[i]!;
      moves[k] = n[0] * f;
      moves[k + 1] = n[1] * f;
      moves[k + 2] = n[2] * f;
    }
  } else if (brush.kind === 'pinch') {
    const share = Math.min(MAX_SHARE, PINCH_RATE * dt);
    for (const i of touched) {
      const k = i * 3;
      const rx = p[k]! - cx;
      const ry = p[k + 1]! - cy;
      const rz = p[k + 2]! - cz;
      // Toward the view axis through the centre: the depth part is kept.
      const along = rx * n[0] + ry * n[1] + rz * n[2];
      const f = share * weight[i]!;
      moves[k] = -(rx - n[0] * along) * f;
      moves[k + 1] = -(ry - n[1] * along) * f;
      moves[k + 2] = -(rz - n[2] * along) * f;
    }
  } else {
    // Each touched particle's bonded neighbours, through intact bonds only.
    const sum = new Float64Array(count * 3);
    const links = new Uint16Array(count);
    const bonds = snapshot.bonds;
    for (let b = 0; b < bonds.length; b += 4) {
      if (bonds[b + 3] !== 1) continue;
      const i = bonds[b]!;
      const j = bonds[b + 1]!;
      if (weight[i]! > 0) {
        sum[i * 3] = sum[i * 3]! + p[j * 3]!;
        sum[i * 3 + 1] = sum[i * 3 + 1]! + p[j * 3 + 1]!;
        sum[i * 3 + 2] = sum[i * 3 + 2]! + p[j * 3 + 2]!;
        links[i] = links[i]! + 1;
      }
      if (weight[j]! > 0) {
        sum[j * 3] = sum[j * 3]! + p[i * 3]!;
        sum[j * 3 + 1] = sum[j * 3 + 1]! + p[i * 3 + 1]!;
        sum[j * 3 + 2] = sum[j * 3 + 2]! + p[i * 3 + 2]!;
        links[j] = links[j]! + 1;
      }
    }
    const share = Math.min(MAX_SHARE, SMOOTH_RATE * dt);
    for (const i of touched) {
      // A particle with no intact neighbour has nothing to relax toward.
      if (links[i] === 0) continue;
      const k = i * 3;
      const f = share * weight[i]!;
      for (let axis = 0; axis < 3; axis++)
        moves[k + axis] = (sum[k + axis]! / links[i]! - p[k + axis]!) * f;
    }
  }

  // Apply, kept inside the room; a particle already outside is not pushed further out.
  const r = snapshot.radius;
  let moved = false;
  const shifted = new Uint8Array(count);
  for (const i of touched) {
    const k = i * 3;
    for (let axis = 0; axis < 3; axis++) {
      const old = p[k + axis]!;
      const lo = axis === 1 ? FLOOR + r * 0.7 : -WALL;
      const next = Math.min(
        Math.max(WALL, old),
        Math.max(Math.min(lo, old), old + moves[k + axis]!),
      );
      if (next !== old) {
        p[k + axis] = next;
        shifted[i] = 1;
        moved = true;
      }
    }
  }
  if (!moved) return false;

  // Keep the new shape: bonds touching moved particles rest at their new
  // length, and moved particles lose most of their speed.
  const bonds = snapshot.bonds;
  for (let b = 0; b < bonds.length; b += 4) {
    if (bonds[b + 3] !== 1) continue;
    const i = bonds[b]!;
    const j = bonds[b + 1]!;
    if (!shifted[i] && !shifted[j]) continue;
    const d = Math.hypot(
      p[i * 3]! - p[j * 3]!,
      p[i * 3 + 1]! - p[j * 3 + 1]!,
      p[i * 3 + 2]! - p[j * 3 + 2]!,
    );
    bonds[b + 2] = Math.min(REST_MAX, Math.max(REST_MIN, d));
  }
  const v = snapshot.velocities;
  for (const i of touched) {
    if (!shifted[i]) continue;
    const keep = 1 - 0.85 * Math.min(1, weight[i]! / yieldOf(snapshot, i));
    for (let axis = 0; axis < 3; axis++)
      v[i * 3 + axis] = v[i * 3 + axis]! * keep;
  }
  return true;
}
