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

/**
 * How far one point on the blade plane is from the stroke, measured in the
 * plane: zero on the segment, growing to either side and past its ends.
 */
const fromStroke = (point: Vec3, from: Vec3, stroke: Vec3): number => {
  const along = clamp01(dot(sub(point, from), stroke) / dot(stroke, stroke));
  return length(
    sub(point, [
      from[0] + stroke[0] * along,
      from[1] + stroke[1] * along,
      from[2] + stroke[2] * along,
    ]),
  );
};

/**
 * A knife opens the bonds its blade plane crosses inside the stroke and its
 * radius, then parts the two faces it made. Breaking bonds alone was not
 * a cut: the soft solver welds touching clay back within a few frames
 * (contacts join soft surfaces closer than 1.76 particle radii), and the
 * density field never showed a gap. So every particle near the plane and
 * over the cut is moved off it, each to its own side, until the faces
 * stand a little more than that welding distance apart, with a short
 * falloff so neighbouring bonds shear rather than snap, and given a small
 * separating velocity. Only the cut region moves: no particle is added or
 * removed, no material changes, and a stroke that cuts nothing moves
 * nothing.
 */
function cutKnife(
  snapshot: SculptSnapshot,
  tool: Extract<SculptTool, { kind: 'knife' }>,
  preset: ForcePreset,
): void {
  const stroke = sub(tool.to, tool.from);
  if (length(stroke) <= TINY) return;
  const plane = unit(cross(stroke, tool.normal));
  if (!plane) return;
  const positions = snapshot.positions;
  let cut = 0;
  for (let k = 0; k < snapshot.bonds.length; k += 4) {
    if (snapshot.bonds[k + 3] !== 1) continue;
    const a = at(positions, snapshot.bonds[k]!);
    const b = at(positions, snapshot.bonds[k + 1]!);
    const sideA = dot(sub(a, tool.from), plane);
    const sideB = dot(sub(b, tool.from), plane);
    if (!(sideA * sideB < 0)) continue;
    const t = sideA / (sideA - sideB);
    const hit: Vec3 = [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    const along = dot(sub(hit, tool.from), stroke) / dot(stroke, stroke);
    if (along < 0 || along > 1) continue;
    if (fromStroke(hit, tool.from, stroke) > tool.radius) continue;
    snapshot.bonds[k + 3] = 0;
    cut += 1;
  }
  if (cut === 0) return;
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
    const side = dot(sub(p, tool.from), plane);
    const depth = Math.abs(side);
    if (depth >= band + fade) continue;
    // Where the particle meets the plane, and how far that is from the cut.
    const onPlane = sub(p, scale(plane, side));
    // Only over the cut: past the stroke's radius nothing moves, so bonds
    // the blade did not cross are never stretched (brittle ice would crack
    // past the stroke). The opening tapers over the last particle radius.
    const inside = tool.radius - fromStroke(onPlane, tool.from, stroke);
    if (inside <= 0) continue;
    const reach = Math.min(1, inside / r);
    const sign = side >= 0 ? 1 : -1;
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
        Math.max(lo, positions[k + axis]! + plane[axis]! * sign * move),
      );
      snapshot.velocities[k + axis] = Math.min(
        16,
        Math.max(
          -16,
          snapshot.velocities[k + axis]! +
            plane[axis]! * sign * speed * (move / half),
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
