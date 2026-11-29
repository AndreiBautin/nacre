import {
  SCULPT_LIMIT,
  type ForcePreset,
  type SculptSnapshot,
} from './physical-sculpture';
import type { Vec3 } from './project';

/** A dragged blade, or one aimed fire or frost shot. Not a canned test. */
export type SculptTool =
  | { kind: 'knife'; from: Vec3; to: Vec3; normal: Vec3; radius: number }
  | { kind: 'fire' | 'frost'; point: Vec3; direction: Vec3; radius: number };

const LO = -8;
const HI = 8;
const MIN_RADIUS = 0.1;
const MAX_RADIUS = 1;
const TINY = 1e-4;
/** As in physical-sculpture: the room's walls and floor, and its bond cap. */
const WALL = 2.55;
const FLOOR = -1.25;
const BOND_LIMIT = 24000;

const finite = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n);

const vec = (value: unknown): Vec3 | undefined => {
  if (!Array.isArray(value) || value.length !== 3) return;
  const [x, y, z] = value;
  if (!finite(x) || !finite(y) || !finite(z)) return;
  if (x < LO || x > HI || y < LO || y > HI || z < LO || z > HI) return;
  return [x, y, z];
};

const radiusOf = (value: unknown): number | undefined =>
  finite(value) && value >= MIN_RADIUS && value <= MAX_RADIUS
    ? value
    : undefined;

const length = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const scale = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];

const unit = (v: Vec3): Vec3 | undefined => {
  const n = length(v);
  if (n <= TINY) return;
  return scale(v, 1 / n);
};

/** Refuse a tool that is not a finite stroke or shot. Never invent one. */
export function parseSculptTool(input: unknown): SculptTool | undefined {
  if (!input || typeof input !== 'object') return;
  const raw = input as Record<string, unknown>;
  const radius = radiusOf(raw['radius']);
  if (radius === undefined) return;
  if (raw['kind'] === 'knife') {
    const from = vec(raw['from']);
    const to = vec(raw['to']);
    const normal = vec(raw['normal']);
    if (!from || !to || !normal || !unit(normal)) return;
    return { kind: 'knife', from, to, normal, radius };
  }
  if (raw['kind'] === 'fire' || raw['kind'] === 'frost') {
    const point = vec(raw['point']);
    const direction = vec(raw['direction']);
    if (!point || !direction || !unit(direction)) return;
    return { kind: raw['kind'], point, direction, radius };
  }
  return;
}

const at = (positions: readonly number[], i: number): Vec3 => [
  positions[i * 3]!,
  positions[i * 3 + 1]!,
  positions[i * 3 + 2]!,
];

const strengthOf = (preset: ForcePreset): number =>
  preset === 'gentle' ? 0.35 : preset === 'hard' ? 0.65 : 1;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** Room-scale reach of the blade along the view. Snapshots sit inside this. */
const SWEEP = 6;

type Blade = {
  view: Vec3;
  /** Stroke with its view component removed, so depth does not shorten it. */
  across: Vec3;
  /** Faces the cut. Perpendicular to both the screen stroke and the view. */
  plane: Vec3;
};

/**
 * The blade is the screen stroke extruded along the view, not a short
 * segment in space. A stroke parallel to the view has no screen direction.
 */
const bladeOf = (
  tool: Extract<SculptTool, { kind: 'knife' }>,
): Blade | undefined => {
  const view = unit(tool.normal);
  if (!view) return;
  const stroke = sub(tool.to, tool.from);
  if (length(stroke) <= TINY) return;
  const across = sub(stroke, scale(view, dot(stroke, view)));
  if (length(across) <= TINY) return;
  const plane = unit(cross(across, view));
  if (!plane) return;
  return { view, across, plane };
};

/** Signed side of the cut, progress along the stroke, and view depth. */
const placeOf = (
  point: Vec3,
  from: Vec3,
  blade: Blade,
): { side: number; along: number; lateral: number; depth: number } => {
  const rel = sub(point, from);
  const depth = dot(rel, blade.view);
  const flat = sub(rel, scale(blade.view, depth));
  const span = dot(blade.across, blade.across);
  const along = dot(flat, blade.across) / span;
  const closest = scale(blade.across, clamp01(along));
  return {
    side: dot(rel, blade.plane),
    along,
    lateral: length(sub(flat, closest)),
    depth,
  };
};

/**
 * A knife opens the bonds its blade plane crosses inside the stroke and its
 * radius, then parts the two faces it made. The stroke is extruded along
 * the view by a bounded room depth, so a drag cuts a settled body behind
 * the cursor instead of a band as thick as the radius. Breaking bonds
 * alone was not a cut: the soft solver welds touching clay back within a
 * few frames (contacts join soft surfaces closer than 1.76 particle
 * radii), and the density field never showed a gap. So every particle
 * near the plane and over the cut is moved off it, each to its own side,
 * until the faces stand a little more than that welding distance apart,
 * with a short falloff so neighbouring bonds shear rather than snap, and
 * given a small separating velocity. Matter that touches across the same
 * slab with no intact bond still parts; an empty miss or an already wide
 * gap does not. No particle is added or removed, and no material changes.
 */
function cutKnife(
  snapshot: SculptSnapshot,
  tool: Extract<SculptTool, { kind: 'knife' }>,
  preset: ForcePreset,
): void {
  const blade = bladeOf(tool);
  if (!blade) return;
  const positions = snapshot.positions;
  const over = (point: Vec3): boolean => {
    const place = placeOf(point, tool.from, blade);
    return (
      place.along >= 0 &&
      place.along <= 1 &&
      place.lateral <= tool.radius &&
      Math.abs(place.depth) <= SWEEP
    );
  };
  let cut = 0;
  for (let k = 0; k < snapshot.bonds.length; k += 4) {
    if (snapshot.bonds[k + 3] !== 1) continue;
    const a = at(positions, snapshot.bonds[k]!);
    const b = at(positions, snapshot.bonds[k + 1]!);
    const sideA = dot(sub(a, tool.from), blade.plane);
    const sideB = dot(sub(b, tool.from), blade.plane);
    if (!(sideA * sideB < 0)) continue;
    const t = sideA / (sideA - sideB);
    const hit: Vec3 = [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    if (!over(hit)) continue;
    snapshot.bonds[k + 3] = 0;
    cut += 1;
  }
  // No intact bond crossed. Part soft matter only when two particles in
  // this slab actually meet across the cut. Sides alone are not contact:
  // the nearest left and right faces may be units apart along the stroke.
  const weld = snapshot.radius * 1.76 + 1e-4;
  const slab: number[] = [];
  if (cut === 0) {
    for (let i = 0; i < snapshot.materials.length; i++) {
      const place = placeOf(at(positions, i), tool.from, blade);
      if (
        place.along < 0 ||
        place.along > 1 ||
        place.lateral > tool.radius ||
        Math.abs(place.depth) > SWEEP
      )
        continue;
      slab.push(i);
    }
    let touching = false;
    for (let a = 0; a < slab.length && !touching; a++) {
      for (let b = a + 1; b < slab.length; b++) {
        const left = placeOf(at(positions, slab[a]!), tool.from, blade).side;
        const right = placeOf(at(positions, slab[b]!), tool.from, blade).side;
        if (Math.min(left, right) > 0 || Math.max(left, right) < 0) continue;
        if (
          length(sub(at(positions, slab[a]!), at(positions, slab[b]!))) > weld
        )
          continue;
        touching = true;
        break;
      }
    }
    if (!touching) return;
  }
  // Each face ends at least `half` from the plane: together a gap wider
  // than the weld distance, bounded by the particle size, never the scene.
  const r = snapshot.radius;
  const half = r * 1.15;
  const band = r * 2.2;
  // The shift fades to nothing `band + fade` from the plane.
  const fade = r * 2.5;
  const speed = 0.25 + strengthOf(preset) * 0.45;
  for (let i = 0; i < snapshot.materials.length; i++) {
    const p = at(positions, i);
    const place = placeOf(p, tool.from, blade);
    const side = place.side;
    const depth = Math.abs(side);
    if (depth >= band + fade) continue;
    // Past the stroke, or outside the view sweep, nothing moves.
    if (Math.abs(place.depth) > SWEEP) continue;
    const inside = tool.radius - place.lateral;
    if (inside <= 0) continue;
    const reach = Math.min(1, inside / r);
    // A particle sitting in the plane takes the opposite side from the
    // neighbour it touches, so the pair actually parts.
    let sign = side > 0 ? 1 : -1;
    if (side === 0) {
      sign = 1;
      const here = p;
      for (const other of slab) {
        if (other === i) continue;
        if (length(sub(here, at(positions, other))) > weld) continue;
        const across = placeOf(at(positions, other), tool.from, blade).side;
        if (across < 0) {
          sign = 1;
          break;
        }
        if (across > 0) {
          sign = -1;
          break;
        }
        sign = other < i ? 1 : -1;
      }
    }
    // A shift of `half` at the plane fading linearly to nothing at
    // `band + fade`: every face particle ends at least `half` off the
    // plane, and since the fade is gentler than one, particles keep their
    // order across it, so neighbouring bonds shear rather than invert.
    const shift = half * (1 - depth / (band + fade));
    const move = Math.max(0, shift) * reach;
    if (move <= 0) continue;
    const k = i * 3;
    for (let axis = 0; axis < 3; axis++) {
      const lo = axis === 1 ? FLOOR + r * 0.7 : -WALL;
      positions[k + axis] = Math.min(
        WALL,
        Math.max(lo, positions[k + axis]! + blade.plane[axis]! * sign * move),
      );
      snapshot.velocities[k + axis] = Math.min(
        16,
        Math.max(
          -16,
          snapshot.velocities[k + axis]! +
            blade.plane[axis]! * sign * speed * (move / half),
        ),
      );
    }
  }
}

function hits(snapshot: SculptSnapshot, point: Vec3, radius: number): number[] {
  const found: number[] = [];
  for (let i = 0; i < snapshot.materials.length; i++) {
    if (length(sub(at(snapshot.positions, i), point)) <= radius) found.push(i);
  }
  return found;
}

/**
 * Local heat or frost. Temperatures, firing, melted ice bonds, a small
 * impulse, and frost rebonding stay inside the shot. Matter count and
 * material identity do not change. A miss changes nothing.
 */
function project(
  snapshot: SculptSnapshot,
  tool: Extract<SculptTool, { kind: 'fire' | 'frost' }>,
  preset: ForcePreset,
): void {
  const near = hits(snapshot, tool.point, tool.radius);
  if (near.length === 0) return;
  const strength = strengthOf(preset);
  const aim = unit(tool.direction);
  if (!aim) return;
  const kick = strength * 0.35;
  const heated = new Set(near);
  for (const i of near) {
    const delta = (tool.kind === 'fire' ? 1 : -1) * strength * 0.8;
    snapshot.temperatures[i] = clamp01(snapshot.temperatures[i]! + delta);
    if (snapshot.materials[i] === 1 && snapshot.temperatures[i]! >= 0.75)
      snapshot.fired[i] = 1;
    const k = i * 3;
    snapshot.velocities[k] = Math.min(
      16,
      Math.max(-16, snapshot.velocities[k]! + aim[0] * kick),
    );
    snapshot.velocities[k + 1] = Math.min(
      16,
      Math.max(-16, snapshot.velocities[k + 1]! + aim[1] * kick),
    );
    snapshot.velocities[k + 2] = Math.min(
      16,
      Math.max(-16, snapshot.velocities[k + 2]! + aim[2] * kick),
    );
  }
  if (tool.kind === 'fire') {
    for (let k = 0; k < snapshot.bonds.length; k += 4) {
      const a = snapshot.bonds[k]!;
      const b = snapshot.bonds[k + 1]!;
      if (!heated.has(a) && !heated.has(b)) continue;
      const melted = (i: number): boolean =>
        snapshot.materials[i] === 2 && snapshot.temperatures[i]! >= 0.65;
      if (melted(a) || melted(b)) snapshot.bonds[k + 3] = 0;
    }
    return;
  }
  const reach = snapshot.radius * 2;
  // Every existing bond by its pair, once: O(bonds), then O(1) a lookup.
  const pairOf = (a: number, b: number): number =>
    Math.min(a, b) * SCULPT_LIMIT + Math.max(a, b);
  const existing = new Map<number, number>();
  for (let k = 0; k < snapshot.bonds.length; k += 4)
    existing.set(pairOf(snapshot.bonds[k]!, snapshot.bonds[k + 1]!), k);
  const solid = (i: number): boolean =>
    snapshot.materials[i] === 2 && snapshot.temperatures[i]! < 0.65;
  const ice = near.filter(solid);
  for (let x = 0; x < ice.length; x++) {
    const a = ice[x]!;
    for (let y = x + 1; y < ice.length; y++) {
      const b = ice[y]!;
      const d = length(
        sub(at(snapshot.positions, a), at(snapshot.positions, b)),
      );
      if (d <= 0.001 || d > reach) continue;
      const key = pairOf(a, b);
      const old = existing.get(key);
      if (old !== undefined) {
        snapshot.bonds[old + 2] = d;
        snapshot.bonds[old + 3] = 1;
      } else if (snapshot.bonds.length < BOND_LIMIT * 4) {
        existing.set(key, snapshot.bonds.length);
        // The snapshot keeps each pair as (lower, higher): parseSculpture refuses
        // anything else, so a bond stored the other way round would make the
        // next request's sculpture unreadable.
        snapshot.bonds.push(Math.min(a, b), Math.max(a, b), d, 1);
      }
    }
  }
}

/** Mutates the snapshot in place. Invalid geometry is a no-op, not a global test. */
export function applySculptTool(
  snapshot: SculptSnapshot,
  tool: SculptTool,
  preset: ForcePreset,
): void {
  if (tool.kind === 'knife') cutKnife(snapshot, tool, preset);
  else project(snapshot, tool, preset);
}
