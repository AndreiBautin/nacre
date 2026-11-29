import type { ForcePreset, SculptSnapshot } from './physical-sculpture';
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

/** Bonds whose segment crosses the blade plane inside the stroke and its radius. */
function cutKnife(
  snapshot: SculptSnapshot,
  tool: Extract<SculptTool, { kind: 'knife' }>,
): void {
  const stroke = sub(tool.to, tool.from);
  if (length(stroke) <= TINY) return;
  const plane = unit(cross(stroke, tool.normal));
  if (!plane) return;
  const positions = snapshot.positions;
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
    const closest: Vec3 = [
      tool.from[0] + stroke[0] * along,
      tool.from[1] + stroke[1] * along,
      tool.from[2] + stroke[2] * along,
    ];
    if (length(sub(hit, closest)) <= tool.radius) snapshot.bonds[k + 3] = 0;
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
  for (const a of near) {
    if (snapshot.materials[a] !== 2 || snapshot.temperatures[a]! >= 0.65)
      continue;
    for (const b of near) {
      if (b <= a) continue;
      if (snapshot.materials[b] !== 2 || snapshot.temperatures[b]! >= 0.65)
        continue;
      const d = length(
        sub(at(snapshot.positions, a), at(snapshot.positions, b)),
      );
      if (d <= 0.001 || d > reach) continue;
      let found = false;
      for (let k = 0; k < snapshot.bonds.length; k += 4) {
        const left = snapshot.bonds[k]!;
        const right = snapshot.bonds[k + 1]!;
        if ((left === b && right === a) || (left === a && right === b)) {
          snapshot.bonds[k + 2] = d;
          snapshot.bonds[k + 3] = 1;
          found = true;
          break;
        }
      }
      if (!found && snapshot.bonds.length < 24000 * 4)
        snapshot.bonds.push(b, a, d, 1);
    }
  }
}

/** Mutates the snapshot in place. Invalid geometry is a no-op, not a global test. */
export function applySculptTool(
  snapshot: SculptSnapshot,
  tool: SculptTool,
  preset: ForcePreset,
): void {
  if (tool.kind === 'knife') cutKnife(snapshot, tool);
  else project(snapshot, tool, preset);
}
