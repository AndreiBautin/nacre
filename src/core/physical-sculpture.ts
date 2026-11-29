import { createPreset } from './presets';
import { IceShapes, isSolidIce } from './ice-solid';
import { applySculptBrush, type SculptBrush } from './sculpt-brush';
import type { MaterialFrame, MaterialInteraction } from './materials/types';

export const SCULPT_LIMIT = 1600;
const BOND_LIMIT = 24000;
const FLOOR = -1.25;
export type SculptAction =
  'drop' | 'launch' | 'crush' | 'slice' | 'heat' | 'freeze';
export type ForcePreset = 'gentle' | 'hard' | 'extreme';
export interface SculptSnapshot {
  version: 1;
  positions: number[];
  velocities: number[];
  /** 0 slime, 1 clay, 2 ice; melted ice retains its identity. */
  materials: number[];
  temperatures: number[];
  fired: number[];
  /** Repeated a, b, rest length, intact flag. */
  bonds: number[];
  radius: number;
}
const clamp = (n: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, n));
const numbers = (
  v: unknown,
  max: number,
  lo: number,
  hi: number,
): v is number[] => {
  if (!Array.isArray(v) || v.length > max) return false;
  // An indexed loop: this runs over every number of every snapshot read.
  for (let i = 0; i < v.length; i++) {
    const n: unknown = v[i];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi)
      return false;
  }
  return true;
};

/** Copy at the browser/server trust boundary; never retain untrusted arrays. */
export function parseSculpture(input: unknown): SculptSnapshot | undefined {
  if (!input || typeof input !== 'object') return;
  const s = input as Record<string, unknown>;
  if (
    s['version'] !== 1 ||
    !numbers(s['positions'], SCULPT_LIMIT * 3, -2.8, 2.8) ||
    !numbers(s['velocities'], SCULPT_LIMIT * 3, -16, 16) ||
    !numbers(s['materials'], SCULPT_LIMIT, 0, 2) ||
    !numbers(s['temperatures'], SCULPT_LIMIT, 0, 1) ||
    !numbers(s['fired'], SCULPT_LIMIT, 0, 1) ||
    !numbers(s['bonds'], BOND_LIMIT * 4, 0, SCULPT_LIMIT) ||
    typeof s['radius'] !== 'number' ||
    !Number.isFinite(s['radius']) ||
    s['radius'] < 0.025 ||
    s['radius'] > 0.2
  )
    return;
  const count = s['materials'].length;
  if (
    count < 32 ||
    s['positions'].length !== count * 3 ||
    s['velocities'].length !== count * 3 ||
    s['temperatures'].length !== count ||
    s['fired'].length !== count ||
    s['bonds'].length % 4 !== 0 ||
    !s['materials'].every(Number.isInteger) ||
    !s['fired'].every((n) => n === 0 || n === 1)
  )
    return;
  const pairs = new Set<number>();
  const bonds = s['bonds'];
  for (let k = 0; k < bonds.length; k += 4) {
    // Read in place: no array allocated per bond.
    const a = bonds[k]!;
    const b = bonds[k + 1]!;
    const length = bonds[k + 2]!;
    const active = bonds[k + 3]!;
    const key = a * SCULPT_LIMIT + b;
    if (
      !Number.isInteger(a) ||
      !Number.isInteger(b) ||
      a >= b ||
      b >= count ||
      length <= 0.001 ||
      length > 1 ||
      (active !== 0 && active !== 1) ||
      pairs.has(key)
    )
      return;
    pairs.add(key);
  }
  return {
    version: 1,
    positions: s['positions'].slice(),
    velocities: s['velocities'].slice(),
    materials: s['materials'].slice(),
    temperatures: s['temperatures'].slice(),
    fired: s['fired'].slice(),
    bonds: bonds.slice(),
    radius: s['radius'],
  };
}

export function createMixedSculpture(): SculptSnapshot {
  const preset = createPreset('fold', 1300);
  const count = preset.length / 8;
  const positions: number[] = [];
  const materials: number[] = [];
  const radius = preset[7]! > 0 ? preset[7]! : 0.12;
  for (let i = 0; i < count; i++) {
    positions.push(preset[i * 8]!, preset[i * 8 + 1]!, preset[i * 8 + 2]!);
    materials.push(preset[i * 8]! < -0.3 ? 0 : preset[i * 8]! > 0.3 ? 2 : 1);
  }
  const bonds: number[] = [];
  for (let a = 0; a < count; a++)
    for (let b = a + 1; b < count; b++) {
      const d = distance(positions, a, b);
      if (d < radius * 1.9 && bonds.length < BOND_LIMIT * 4)
        bonds.push(a, b, d, 1);
    }
  return {
    version: 1,
    positions,
    velocities: new Array<number>(count * 3).fill(0),
    materials,
    temperatures: new Array<number>(count).fill(0.4),
    fired: new Array<number>(count).fill(0),
    bonds,
    radius,
  };
}
function distance(p: readonly number[], a: number, b: number): number {
  const x = p[a * 3]! - p[b * 3]!,
    y = p[a * 3 + 1]! - p[b * 3 + 1]!,
    z = p[a * 3 + 2]! - p[b * 3 + 2]!;
  return Math.sqrt(x * x + y * y + z * z);
}
function brittle(s: SculptSnapshot, i: number): boolean {
  return (
    s.fired[i] === 1 ||
    s.temperatures[i]! < 0.2 ||
    (s.materials[i] === 2 && s.temperatures[i]! < 0.65)
  );
}
/**
 * Unfired, unfrozen clay: heavy and moldable. Its bonds are stiffer than
 * slime's, it yields plastically only to a deliberate pull (a strain past
 * CLAY_YIELD, not the steady load of its own weight), and its motion is
 * viscously damped, so it holds a form instead of slumping wet.
 */
const CLAY_RIGIDITY = 0.8;
const CLAY_YIELD = 0.22;
const CLAY_CREEP = 0.05;
/** Viscous damping of moving clay, per second (velocity × e^(-k dt)). */
const CLAY_DAMPING = 3;
/**
 * Clay is heavy against the hand. A Move grip pulls soft clay toward the
 * cursor at a bounded rate, a fraction 1 - e^(-CLAY_GRIP dt) of the way per
 * tick (slime and ice keep the fixed 0.55), so a flick moves it a little and
 * a sustained drag carries it the whole way, with no delay before it starts.
 * Only CLAY_CARRY of the hand's displacement becomes clay momentum, so clay
 * is not thrown on after release. While held, its worked bonds yield readily
 * (CLAY_WORK_YIELD, CLAY_WORK_CREEP), so the shape it is given stays rather
 * than springing back.
 */
const CLAY_GRIP = 12;
const CLAY_CARRY = 0.7;
/** Extra hand friction suppresses overshoot while actually gripping clay. */
const CLAY_HAND_DAMPING = 18;
const CLAY_WORK_YIELD = 0.03;
const CLAY_WORK_CREEP = 0.5;
const softClay = (s: SculptSnapshot, i: number): boolean =>
  s.materials[i] === 1 && !brittle(s, i);
function rigidity(s: SculptSnapshot, i: number): number {
  if (brittle(s, i)) return 0.92;
  if (s.materials[i] === 1) return CLAY_RIGIDITY;
  if (s.materials[i] === 2) return 0.025;
  return 0.18 * (1.2 - s.temperatures[i]!);
}

/** Server command: preserves particle/matter count; no cosmetic-only tests. */
export function testSculpture(
  s: SculptSnapshot,
  action: SculptAction,
  preset: ForcePreset,
): void {
  const strength = preset === 'gentle' ? 0.35 : preset === 'hard' ? 0.65 : 1;
  const p = s.positions;
  let cx = 0,
    cy = 0;
  for (let i = 0; i < s.materials.length; i++) {
    cx += p[i * 3]!;
    cy += p[i * 3 + 1]!;
  }
  cx /= s.materials.length;
  cy /= s.materials.length;
  for (let i = 0; i < s.materials.length; i++) {
    const k = i * 3;
    if (action === 'drop') {
      p[k + 1] = clamp(p[k + 1]! + strength * 1.8, FLOOR + s.radius, 2.55);
      s.velocities[k + 1] = 0;
    }
    if (action === 'launch') {
      s.velocities[k] = strength * 5;
      s.velocities[k + 1] = strength * 5;
    }
    if (action === 'crush') {
      p[k + 1] = clamp(
        cy + (p[k + 1]! - cy) * (1 - strength * 0.8),
        FLOOR + s.radius,
        2.55,
      );
      p[k] = clamp(cx + (p[k]! - cx) * (1 + strength * 0.2), -2.55, 2.55);
      s.velocities[k] = (p[k]! < cx ? -1 : 1) * strength;
    }
    if (action === 'slice') {
      const sign = p[k]! < cx ? -1 : 1;
      p[k] = clamp(p[k]! + sign * s.radius * 0.8, -2.55, 2.55);
      s.velocities[k] = sign * strength * 1.5;
    }
    if (action === 'heat' || action === 'freeze') {
      s.temperatures[i] = clamp(
        s.temperatures[i]! + (action === 'heat' ? 1 : -1) * strength * 0.8,
        0,
        1,
      );
      if (s.materials[i] === 1 && s.temperatures[i]! >= 0.75) s.fired[i] = 1;
    }
  }
  for (let k = 0; k < s.bonds.length; k += 4) {
    const a = s.bonds[k]!,
      b = s.bonds[k + 1]!;
    const crosses = (p[a * 3]! - cx) * (p[b * 3]! - cx) <= 0;
    if (
      (action === 'slice' && crosses) ||
      (action === 'heat' &&
        ((s.materials[a] === 2 && s.temperatures[a]! >= 0.65) ||
          (s.materials[b] === 2 && s.temperatures[b]! >= 0.65)))
    )
      s.bonds[k + 3] = 0;
    if (action === 'crush') {
      if (brittle(s, a) || brittle(s, b)) {
        if (Math.abs(distance(p, a, b) / s.bonds[k + 2]! - 1) > 0.12)
          s.bonds[k + 3] = 0;
      } else if (s.materials[a] === 1 || s.materials[b] === 1)
        s.bonds[k + 2] = distance(p, a, b);
    }
  }
  if (action === 'freeze') reformIce(s);
}

/** Freezing bonds nearby water in its CURRENT shape, never across empty space. */
function reformIce(s: SculptSnapshot): void {
  const lookup = new Map<number, number>();
  for (let k = 0; k < s.bonds.length; k += 4)
    lookup.set(s.bonds[k]! * SCULPT_LIMIT + s.bonds[k + 1]!, k);
  const cell = s.radius * 2;
  const side = Math.ceil(5.6 / cell) + 2;
  const cells = new Map<number, number[]>();
  for (let a = 0; a < s.materials.length; a++) {
    if (s.materials[a] !== 2 || s.temperatures[a]! >= 0.65) continue;
    const x = Math.floor((s.positions[a * 3]! + 2.8) / cell) + 1;
    const y = Math.floor((s.positions[a * 3 + 1]! + 2.8) / cell) + 1;
    const z = Math.floor((s.positions[a * 3 + 2]! + 2.8) / cell) + 1;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = cells.get(
            x + dx + (y + dy) * side + (z + dz) * side * side,
          );
          if (!bucket) continue;
          for (const b of bucket) {
            const d = distance(s.positions, a, b);
            if (d <= 0.001 || d > cell) continue;
            const old = lookup.get(b * SCULPT_LIMIT + a);
            if (old !== undefined) {
              s.bonds[old + 2] = d;
              s.bonds[old + 3] = 1;
            } else if (s.bonds.length < BOND_LIMIT * 4) {
              lookup.set(b * SCULPT_LIMIT + a, s.bonds.length);
              s.bonds.push(b, a, d, 1);
            }
          }
        }
    const key = x + y * side + z * side * side;
    const bucket = cells.get(key);
    if (bucket) bucket.push(a);
    else cells.set(key, [a]);
  }
}

/** Shared bounded particle solver. No fixed topology or body-wide wobble. */
export class PhysicalSculpture {
  readonly state: SculptSnapshot;
  readonly frame: MaterialFrame;
  private readonly before: Float64Array;
  private readonly grabbed: Float32Array;
  private readonly offsets: Float32Array;
  /** This tick's grip displacement of soft clay, kept out of its velocity. */
  private readonly handled: Float64Array;
  private grip = false;
  private readonly cells: Int32Array;
  private readonly next: Int32Array;
  private readonly gridSide: number;
  private readonly cellSize: number;
  private readonly bondLookup = new Map<number, number>();
  private weldTick = 0;
  /** Solid ice holds its shape (core/ice-solid.ts). */
  private readonly ice: IceShapes;
  changed = true;
  brushMaterial: number | undefined;
  constructor(state: SculptSnapshot) {
    this.state = state;
    const count = state.materials.length;
    this.before = new Float64Array(count * 3);
    this.grabbed = new Float32Array(count);
    this.offsets = new Float32Array(count * 3);
    this.handled = new Float64Array(count * 3);
    this.cellSize = Math.max(0.12, state.radius * 2);
    this.gridSide = Math.ceil(5.6 / this.cellSize) + 2;
    this.cells = new Int32Array(this.gridSide ** 3);
    this.next = new Int32Array(count);
    for (let k = 0; k < state.bonds.length; k += 4)
      this.bondLookup.set(
        state.bonds[k]! * SCULPT_LIMIT + state.bonds[k + 1]!,
        k,
      );
    this.frame = {
      positions: new Float32Array(state.positions),
      colors: new Float32Array(count * 3),
      radii: new Float32Array(count).fill(state.radius),
      count,
      style: 'volume',
      roughness: 0.16,
      metalness: 0,
      transmission: 0.6,
      opacity: 1,
      materialIndices: new Float32Array(state.materials),
      temperatures: new Float32Array(state.temperatures),
      firedClay: new Float32Array(state.fired),
    };
    // The shape solid ice keeps is the one this engine starts with: a saved
    // or undone sculpture stays as it was.
    this.ice = new IceShapes(state);
    this.render();
  }
  release(): void {
    this.grip = false;
    this.grabbed.fill(0);
  }
  /**
   * One step of a pinch or smooth brush (core/sculpt-brush.ts) on the live
   * sculpture: no gravity, no solver pass. The drawn frame follows at once.
   * True, and `changed` set, only if a particle moved.
   */
  brush(brush: SculptBrush, seconds: number): boolean {
    const moved = applySculptBrush(this.state, brush, seconds);
    if (!moved) return false;
    this.changed = true;
    this.sync();
    return true;
  }
  step(seconds: number, input?: MaterialInteraction): void {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const s = this.state,
      p = s.positions,
      v = s.velocities;
    const steps = Math.min(
      2,
      Math.max(1, Math.ceil(Math.min(seconds, 1 / 30) * 60)),
    );
    const dt = Math.min(seconds, 1 / 30) / steps;
    if (input?.phase === 'end') this.release();
    if (input?.phase === 'start') {
      this.grip = true;
      for (let i = 0; i < s.materials.length; i++) {
        const k = i * 3;
        this.grabbed[i] =
          this.brushMaterial !== undefined &&
          s.materials[i] !== this.brushMaterial
            ? 0
            : Math.max(
                0,
                1 -
                  Math.hypot(
                    p[k]! - input.point[0],
                    p[k + 1]! - input.point[1],
                    p[k + 2]! - input.point[2],
                  ) /
                    input.radius,
              );
        for (let axis = 0; axis < 3; axis++)
          this.offsets[k + axis] = p[k + axis]! - input.point[axis]!;
      }
    }
    const working = this.grip && input !== undefined && input.phase !== 'end';
    const clayFollow = 1 - Math.exp(-CLAY_GRIP * dt);
    for (let tick = 0; tick < steps; tick++) {
      this.before.set(p);
      this.handled.fill(0);
      const holding = this.ice.prepare();
      for (let i = 0; i < s.materials.length; i++) {
        const k = i * 3;
        v[k + 1] = clamp(v[k + 1]! - 9.81 * dt, -16, 16);
        for (let axis = 0; axis < 3; axis++)
          p[k + axis] = p[k + axis]! + v[k + axis]! * dt;
        if (working && this.grabbed[i]! > 0) {
          const clay = softClay(s, i);
          const follow = clay ? clayFollow : 0.55;
          for (let axis = 0; axis < 3; axis++) {
            const target = input.point[axis]! + this.offsets[k + axis]!;
            const shift = (target - p[k + axis]!) * this.grabbed[i]! * follow;
            p[k + axis] = p[k + axis]! + shift;
            if (clay) this.handled[k + axis] = shift * (1 - CLAY_CARRY);
          }
        }
      }
      for (let pass = 0; pass < 3; pass++) {
        for (let k = 0; k < s.bonds.length; k += 4) {
          if (s.bonds[k + 3] === 0) continue;
          const a = s.bonds[k]!,
            b = s.bonds[k + 1]!,
            rest = s.bonds[k + 2]!;
          const d = distance(p, a, b);
          const rigid = Math.min(rigidity(s, a), rigidity(s, b));
          const strain = Math.abs(d / rest - 1);
          // Solid ice cracks when pulled apart, not when squeezed: on a
          // landing the floor stops the bottom layer a tick before the
          // layers above, and that brief compression must not shear the
          // block into slabs. Contact and the ice's shape take compression;
          // the knife, a crush and a hard pull still break it.
          const solidPair = isSolidIce(s, a) && isSolidIce(s, b);
          const fails = solidPair
            ? d / rest - 1 > 0.28
            : strain > (brittle(s, a) || brittle(s, b) ? 0.28 : 2.5);
          if (fails) {
            s.bonds[k + 3] = 0;
            continue;
          }
          if (softClay(s, a) && softClay(s, b)) {
            // Clay in the hand is being worked: it takes the new shape.
            const worked =
              working && (this.grabbed[a]! > 0 || this.grabbed[b]! > 0);
            if (strain > (worked ? CLAY_WORK_YIELD : CLAY_YIELD))
              s.bonds[k + 2] = clamp(
                rest + (d - rest) * (worked ? CLAY_WORK_CREEP : CLAY_CREEP),
                0.01,
                1,
              );
          }
          if (d < 0.00001) continue;
          const correction = ((d - rest) / d) * rigid * 0.5;
          for (let axis = 0; axis < 3; axis++) {
            const delta = (p[b * 3 + axis]! - p[a * 3 + axis]!) * correction;
            p[a * 3 + axis] = p[a * 3 + axis]! + delta;
            p[b * 3 + axis] = p[b * 3 + axis]! - delta;
          }
        }
        if (pass === 0) this.contacts(this.weldTick++ % 12 === 0);
        if (holding) this.ice.match(p);
        for (let i = 0; i < s.materials.length; i++) {
          const k = i * 3;
          p[k] = clamp(p[k]!, -2.55, 2.55);
          p[k + 1] = clamp(p[k + 1]!, FLOOR + s.radius * 0.7, 2.55);
          p[k + 2] = clamp(p[k + 2]!, -2.55, 2.55);
        }
      }
      const clayDrag = Math.exp(-CLAY_DAMPING * dt);
      for (let i = 0; i < s.materials.length; i++) {
        // Only soft clay is damped further; every other material keeps
        // exactly the factors it had.
        const drag = softClay(s, i)
          ? clayDrag *
            (working ? Math.exp(-CLAY_HAND_DAMPING * this.grabbed[i]! * dt) : 1)
          : 1;
        for (let axis = 0; axis < 3; axis++) {
          const k = i * 3 + axis;
          const onFloor = p[i * 3 + 1]! < FLOOR + s.radius * 0.75;
          const base = onFloor ? 0.68 : 0.985;
          v[k] = clamp(
            ((p[k]! - this.before[k]! - this.handled[k]!) / dt) *
              (drag === 1 ? base : base * drag),
            -16,
            16,
          );
        }
      }
    }
    this.changed = p.some(
      (value, index) =>
        Math.abs(value - this.frame.positions[index]!) > 0.00001,
    );
    // The solver's own motion is drawn, but never becomes ice's reference.
    this.render();
  }
  private contacts(join: boolean): void {
    const s = this.state,
      p = s.positions,
      cell = s.radius * 2;
    this.cells.fill(-1);
    const side = this.gridSide;
    for (let a = 0; a < s.materials.length; a++) {
      const x = clamp(
          Math.floor((p[a * 3]! + 2.8) / this.cellSize) + 1,
          1,
          side - 2,
        ),
        y = clamp(
          Math.floor((p[a * 3 + 1]! + 2.8) / this.cellSize) + 1,
          1,
          side - 2,
        ),
        z = clamp(
          Math.floor((p[a * 3 + 2]! + 2.8) / this.cellSize) + 1,
          1,
          side - 2,
        );
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) {
            let b =
              this.cells[x + dx + (y + dy) * side + (z + dz) * side * side]!;
            let visited = 0;
            while (b !== -1 && visited++ < 64) {
              const neighbor = b;
              b = this.next[b]!;
              const other = neighbor;
              const d = distance(p, a, other);
              if (d < 0.00001 || d > cell) continue;
              const contact = s.radius * 1.2;
              if (d < contact)
                for (let axis = 0; axis < 3; axis++) {
                  const correction =
                    ((p[a * 3 + axis]! - p[other * 3 + axis]!) / d) *
                    (contact - d) *
                    0.25;
                  p[a * 3 + axis] = p[a * 3 + axis]! + correction;
                  p[other * 3 + axis] = p[other * 3 + axis]! - correction;
                }
              // Soft surfaces can weld on contact; broken ice/fired clay never heal.
              if (
                join &&
                d < cell * 0.88 &&
                !brittle(s, a) &&
                !brittle(s, other) &&
                s.materials[a] !== 2 &&
                s.materials[other] !== 2
              ) {
                const key = other * SCULPT_LIMIT + a;
                const old = this.bondLookup.get(key);
                if (old !== undefined) {
                  if (s.bonds[old + 3] === 0) {
                    s.bonds[old + 2] = d;
                    s.bonds[old + 3] = 1;
                  }
                } else if (s.bonds.length < BOND_LIMIT * 4) {
                  this.bondLookup.set(key, s.bonds.length);
                  s.bonds.push(other, a, d, 1);
                }
              }
            }
          }
      const key = x + y * side + z * side * side;
      this.next[a] = this.cells[key]!;
      this.cells[key] = a;
    }
  }
  /**
   * Draw the sculpture after an edit made outside the solver (a knife pass,
   * a brush): the edited shape becomes the shape solid ice keeps, so the
   * edit does not spring back.
   */
  sync(): void {
    this.ice.rebase();
    this.render();
  }
  private render(): void {
    this.frame.positions.set(this.state.positions);
    this.frame.temperatures?.set(this.state.temperatures);
    this.frame.firedClay?.set(this.state.fired);
    for (let i = 0; i < this.state.materials.length; i++) {
      const m = this.state.materials[i]!;
      this.frame.colors.set(
        m === 0
          ? [0.06, 0.42, 0.25]
          : m === 1
            ? this.state.fired[i]
              ? [0.5, 0.19, 0.09]
              : [0.34, 0.25, 0.43]
            : [0.55, 0.82, 0.94],
        i * 3,
      );
    }
  }
}
