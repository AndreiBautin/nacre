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
 * A knife pass: every intact bond the blade plane crosses inside the swept
 * stroke is opened, and soft matter that already meets across it with no
 * bond counts as crossed too. Then the result is read as topology, not as
 * a band of particles:
 *
 * - Where the pass disconnected a body (the two sides of a crossing now
 *   lie in different bond-connected pieces), the pieces are moved apart
 *   as rigid wholes, the smaller further, until they stand `CLEAR` apart
 *   across the plane, with a small separating velocity. Their internal
 *   shape, bonds, matter and temperatures are unchanged; nothing else in
 *   the scene moves.
 * - Where the body is still joined around the stroke (a short or partial
 *   stroke), only a local groove is opened: particles over the cut move
 *   off the plane, the faces ending a little more than the solver's weld
 *   distance apart, fading so neighbouring bonds shear rather than snap.
 *
 * A particle exactly on the plane counts as the positive side, always, so
 * a bond through it is crossed and the two faces part. No particle is
 * added or removed, no material changes, and a miss changes nothing.
 */

/** Pieces of a through-cut end this far apart across the plane, in particle radii. */
// A thin weld-sized opening still lets settling slime spread back into
// contact and reconstruct as one volume. Leave room for both soft faces to
// relax, while the room budget below keeps every whole-piece shift bounded.
const CLEAR = 10;
/** However wrapped a piece is, it is never moved further than this, in radii. */
const MAX_SHIFT = 12;

/** Union-find over particles, joined by intact bonds. */
function piecesOf(snapshot: SculptSnapshot): Int32Array {
  const parent = new Int32Array(snapshot.materials.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r]!;
    while (parent[i] !== r) {
      const next = parent[i]!;
      parent[i] = r;
      i = next;
    }
    return r;
  };
  for (let k = 0; k < snapshot.bonds.length; k += 4) {
    if (snapshot.bonds[k + 3] !== 1) continue;
    const a = find(snapshot.bonds[k]!);
    const b = find(snapshot.bonds[k + 1]!);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  }
  for (let i = 0; i < parent.length; i++) parent[i] = find(i);
  return parent;
}

function cutKnife(
  snapshot: SculptSnapshot,
  tool: Extract<SculptTool, { kind: 'knife' }>,
  preset: ForcePreset,
): void {
  const blade = bladeOf(tool);
  if (!blade) return;
  const positions = snapshot.positions;
  const count = snapshot.materials.length;
  const places = Array.from({ length: count }, (_, i) =>
    placeOf(at(positions, i), tool.from, blade),
  );
  const sign = (i: number): 1 | -1 => (places[i]!.side >= 0 ? 1 : -1);
  const swept = (place: {
    along: number;
    lateral: number;
    depth: number;
  }): boolean =>
    place.along >= 0 &&
    place.along <= 1 &&
    place.lateral <= tool.radius &&
    Math.abs(place.depth) <= SWEEP;
  // Each crossing, as (particle on the positive side, particle on the negative).
  const crossings: [number, number][] = [];
  for (let k = 0; k < snapshot.bonds.length; k += 4) {
    if (snapshot.bonds[k + 3] !== 1) continue;
    const ia = snapshot.bonds[k]!;
    const ib = snapshot.bonds[k + 1]!;
    if (sign(ia) === sign(ib)) continue;
    const sideA = places[ia]!.side;
    const sideB = places[ib]!.side;
    const t = sideA / (sideA - sideB);
    const a = at(positions, ia);
    const b = at(positions, ib);
    const hit: Vec3 = [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    if (!swept(placeOf(hit, tool.from, blade))) continue;
    snapshot.bonds[k + 3] = 0;
    crossings.push(sign(ia) > 0 ? [ia, ib] : [ib, ia]);
  }
  // Soft matter meeting across the blade with no bond: an actual pair
  // within weld distance, found through a grid over the swept particles.
  const weld = snapshot.radius * 1.76 + 1e-4;
  // Cells keyed by number, not string: positions are bounded (±2.8) and a
  // cell is at least 0.044 wide, so each index fits well inside ±1024.
  const cells = new Map<number, number[]>();
  const keyOf = (x: number, y: number, z: number): number =>
    ((x + 1024) * 2048 + (y + 1024)) * 2048 + (z + 1024);
  const cellOf = (i: number): [number, number, number] => {
    const k = i * 3;
    return [
      Math.floor(positions[k]! / weld),
      Math.floor(positions[k + 1]! / weld),
      Math.floor(positions[k + 2]! / weld),
    ];
  };
  const slab: number[] = [];
  for (let i = 0; i < count; i++) {
    if (!swept(places[i]!)) continue;
    slab.push(i);
    const c = cellOf(i);
    const key = keyOf(c[0], c[1], c[2]);
    const bucket = cells.get(key);
    if (bucket) bucket.push(i);
    else cells.set(key, [i]);
  }
  for (const i of slab) {
    if (sign(i) < 0) continue;
    const [cx, cy, cz] = cellOf(i);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const j of cells.get(keyOf(cx + dx, cy + dy, cz + dz)) ?? []) {
            if (sign(j) > 0) continue;
            if (length(sub(at(positions, i), at(positions, j))) > weld)
              continue;
            crossings.push([i, j]);
          }
  }
  if (crossings.length === 0) return;
  // What the pass did to each body it crossed.
  const piece = piecesOf(snapshot);
  const plus = new Set<number>();
  const minus = new Set<number>();
  const joined = new Set<number>();
  for (const [p, m] of crossings) {
    if (piece[p] === piece[m]) joined.add(piece[p]!);
    else {
      plus.add(piece[p]!);
      minus.add(piece[m]!);
    }
  }
  // A piece on both sides of some crossing is still one body: groove it.
  for (const id of [...plus]) {
    if (minus.has(id) || joined.has(id)) {
      plus.delete(id);
      minus.delete(id);
      joined.add(id);
    }
  }
  for (const id of [...minus]) if (joined.has(id)) minus.delete(id);
  const r = snapshot.radius;
  const speed = 0.25 + strengthOf(preset) * 0.45;
  const clampInto = (axis: number, value: number): number =>
    Math.min(WALL, Math.max(axis === 1 ? FLOOR + r * 0.7 : -WALL, value));
  if (plus.size > 0 || minus.size > 0) {
    // How far apart the parted pieces stand across the plane now.
    let nearPlus = Infinity;
    let nearMinus = -Infinity;
    let massPlus = 0;
    let massMinus = 0;
    for (let i = 0; i < count; i++) {
      const id = piece[i]!;
      if (plus.has(id)) {
        nearPlus = Math.min(nearPlus, places[i]!.side);
        massPlus += 1;
      } else if (minus.has(id)) {
        nearMinus = Math.max(nearMinus, places[i]!.side);
        massMinus += 1;
      }
    }
    // One side may be a body still grooved; measure against its crossing faces.
    if (massPlus === 0)
      for (const [p] of crossings)
        nearPlus = Math.min(nearPlus, places[p]!.side);
    if (massMinus === 0)
      for (const [, m] of crossings)
        nearMinus = Math.max(nearMinus, places[m]!.side);
    // The clearance still wanted across the cut plane.
    const need = Math.max(0, CLEAR * r - (nearPlus - nearMinus));
    // How far a whole side can travel along `u` before any of its particles
    // would leave the room: the solver's own bounds. A side never moves
    // further than that, so no piece is clamped out of shape, and a
    // particle already past a bound is never pushed further past it.
    // Each side's particles, gathered once; each side's room along each
    // candidate direction, computed once (the plan search asks repeatedly).
    const plusMembers: number[] = [];
    const minusMembers: number[] = [];
    for (let i = 0; i < count; i++) {
      if (plus.has(piece[i]!)) plusMembers.push(i);
      else if (minus.has(piece[i]!)) minusMembers.push(i);
    }
    const rooms = new Map<Vec3, number>();
    const roomOf = (u: Vec3, side: ReadonlySet<number>): number => {
      const known = rooms.get(u);
      if (known !== undefined) return known;
      let room = Infinity;
      for (const i of side === plus ? plusMembers : minusMembers) {
        for (let axis = 0; axis < 3; axis++) {
          const d = u[axis]!;
          if (Math.abs(d) < 1e-12) continue;
          const p = positions[i * 3 + axis]!;
          const lo = axis === 1 ? FLOOR + r * 0.7 : -WALL;
          room = Math.min(room, d > 0 ? (WALL - p) / d : (lo - p) / d);
        }
      }
      const result = Math.max(0, room);
      rooms.set(u, result);
      return result;
    };
    // Directions a side may travel to open the cut. The plane's own normal
    // first; then, for a body pinned by the floor or a wall, its horizontal
    // projection and the room axes along it. Each must open the cut
    // (point at least a little across the plane) on the side it moves.
    const n = blade.plane;
    const flat = unit([n[0], 0, n[2]]);
    const choices: Vec3[] = [n];
    if (flat) choices.push(flat);
    if (Math.abs(n[0]) > 1e-6) choices.push([Math.sign(n[0]), 0, 0]);
    if (Math.abs(n[2]) > 1e-6) choices.push([0, 0, Math.sign(n[2])]);
    const toward = (dir: 1 | -1): { u: Vec3; open: number }[] =>
      choices
        .map((c) => ({ u: scale(c, dir), open: dot(c, n) }))
        .filter(({ open }) => open > 0.2);
    const total = massPlus + massMinus;
    // For a pair of directions: how far each side moves, and the clearance
    // that buys. The lighter side takes the larger share, a pinned side's
    // share goes to the other, total movement stays within MAX_SHIFT.
    const plan = (
      up: { u: Vec3; open: number } | undefined,
      um: { u: Vec3; open: number } | undefined,
    ) => {
      const roomP = up ? roomOf(up.u, plus) : 0;
      const roomM = um ? roomOf(um.u, minus) : 0;
      const openP = up?.open ?? 1;
      const openM = um?.open ?? 1;
      let sp = up
        ? Math.min(
            roomP,
            (massMinus === 0 ? need : (need * massMinus) / total) / openP,
          )
        : 0;
      let sm = um
        ? Math.min(
            roomM,
            (massPlus === 0 ? need : (need * massPlus) / total) / openM,
          )
        : 0;
      let left = need - sp * openP - sm * openM;
      if (up && left > 0) {
        const more = Math.min(left / openP, roomP - sp);
        sp += more;
        left -= more * openP;
      }
      if (um && left > 0) sm += Math.min(left / openM, roomM - sm);
      const budget = MAX_SHIFT * r;
      if (sp + sm > budget) {
        const k = budget / (sp + sm);
        sp *= k;
        sm *= k;
      }
      return {
        up,
        um,
        sp,
        sm,
        roomP,
        roomM,
        gained: sp * openP + sm * openM,
      };
    };
    const ups = massPlus === 0 ? [undefined] : toward(1);
    const ums = massMinus === 0 ? [undefined] : toward(-1);
    // The plan that opens the cut the most; ties keep the earlier, plainer
    // direction (the plane normal first), and then the shorter movement.
    let best = plan(ups[0], ums[0]);
    for (const up of ups)
      for (const um of ums) {
        const next = plan(up, um);
        if (
          next.gained > best.gained + 1e-9 ||
          (Math.abs(next.gained - best.gained) <= 1e-9 &&
            next.sp + next.sm < best.sp + best.sm - 1e-9)
        )
          best = next;
      }
    for (let i = 0; i < count; i++) {
      const id = piece[i]!;
      const isPlus = plus.has(id);
      if (!isPlus && !minus.has(id)) continue;
      const way = isPlus ? best.up : best.um;
      if (!way) continue;
      const move = isPlus ? best.sp : best.sm;
      // A side pinned against the room is not given speed into the wall.
      const free = (isPlus ? best.roomP - best.sp : best.roomM - best.sm) > r;
      const k = i * 3;
      for (let axis = 0; axis < 3; axis++) {
        positions[k + axis] = positions[k + axis]! + way.u[axis]! * move;
        if (free)
          snapshot.velocities[k + axis] = Math.min(
            16,
            Math.max(
              -16,
              snapshot.velocities[k + axis]! + way.u[axis]! * speed,
            ),
          );
      }
    }
  }
  if (joined.size === 0) return;
  // Still one body: open a local groove in it, as far as the stroke reaches.
  const half = r * 1.15;
  const band = r * 2.2;
  const fade = r * 2.5;
  for (let i = 0; i < count; i++) {
    if (!joined.has(piece[i]!)) continue;
    const place = places[i]!;
    const depth = Math.abs(place.side);
    if (depth >= band + fade) continue;
    if (Math.abs(place.depth) > SWEEP) continue;
    const inside = tool.radius - place.lateral;
    if (inside <= 0) continue;
    const reach = Math.min(1, inside / r);
    // A shift of `half` at the plane fading linearly to nothing at
    // `band + fade`: particles keep their order across it.
    const move = Math.max(0, half * (1 - depth / (band + fade))) * reach;
    if (move <= 0) continue;
    const dir = sign(i);
    const k = i * 3;
    for (let axis = 0; axis < 3; axis++) {
      positions[k + axis] = clampInto(
        axis,
        positions[k + axis]! + blade.plane[axis]! * dir * move,
      );
      snapshot.velocities[k + axis] = Math.min(
        16,
        Math.max(
          -16,
          snapshot.velocities[k + axis]! +
            blade.plane[axis]! * dir * speed * (move / half),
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
