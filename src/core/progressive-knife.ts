import { cutSculpture } from './immediate-cut';
import { parseSculpture, type SculptSnapshot } from './physical-sculpture';
import type { SculptTool } from './sculpt-tools';

/**
 * A knife that cuts while it is drawn, rather than all at once. The cut it
 * makes is still exactly the canonical one: each time the stroke grows,
 * `cutSculpture` is run on the pass's own copy of the sculpture as it was
 * at the press, and its answer — which bonds open, how far each particle
 * moves — becomes the pass's target. `advance` then works toward that
 * target on the live sculpture, a time step at a time, as the material
 * allows, adding only the motion not yet applied. Gravity and the solver
 * carry on around it; the live sculpture is never replaced.
 *
 * Each material resists in its own way, in real geometry and bonds:
 *
 * - **Slime** is soft and slow: its faces draw apart before the bonds
 *   between them let go, so it visibly stretches, then parts.
 * - **Clay** gives steadily: bonds open and faces move at an even pace, a
 *   narrow slice that follows the blade.
 * - **Ice** is scored first, with no motion, then the whole scored line
 *   snaps at once and the pieces jump a short way apart.
 *
 * The pass only ever adds damage and motion: a stroke drawn back or redrawn
 * never heals a bond or undoes a displacement already made. Nothing is
 * created or removed and no material, heat or firing changes. No clock and
 * no randomness; every step is bounded.
 */

type Knife = Extract<SculptTool, { kind: 'knife' }>;

export interface KnifePass {
  /** The stroke so far, from the press to the pointer now. */
  update(tool: Knife): void;
  /** Work on the live sculpture for `seconds`; true if it changed. */
  advance(snapshot: SculptSnapshot, seconds: number): boolean;
  /** The pointer is up: no new stroke, but work begun is finished. */
  end(): void;
  /** Stop now: no further work; what is done stays. */
  cancel(): void;
  /** Real work is still to be done. */
  readonly pending: boolean;
}

/** How a material takes the blade. */
export interface KnifeProfile {
  /** Damage a touched bond takes per second, to 1 (open). */
  readonly sever: number;
  /** How far ahead of the bonds the faces may move: displacement = damage × lead. */
  readonly lead: number;
  /** Damage below which nothing moves yet (ice scores first). */
  readonly score: number;
  /** Fastest the faces move, in particle radii per second. */
  readonly speed: number;
  /**
   * How fast the blade works through the cut, in cut-lengths per second:
   * each touched bond starts to give only once the blade reaches it,
   * ordered along the stroke and then into the body away from the viewer.
   * 0 means the whole line is taken at once (ice is scored all along).
   */
  readonly sweep: number;
  /** Before it gives, ice yields this little (in particle radii) under the blade. */
  readonly prestrain: number;
}

export const KNIFE_PROFILES: Readonly<Record<number, KnifeProfile>> = {
  // Slime: faces lead the bonds, so the bridge stretches before it parts.
  0: { sever: 0.8, lead: 1.3, score: 0, speed: 5, sweep: 0.9, prestrain: 0 },
  // Clay: even, a little resistance, faces follow the bonds.
  1: { sever: 1.8, lead: 1, score: 0, speed: 8, sweep: 1.5, prestrain: 0 },
  // Ice: scored with no motion until it gives, then a short sharp snap.
  2: { sever: 2.6, lead: 1, score: 0.7, speed: 80, sweep: 0, prestrain: 0.25 },
};

/** The longest step `advance` applies, in seconds. */
const MAX_STEP = 1 / 30;
const WALL = 2.55;
const FLOOR = -1.25;
/** Below this, a remaining motion counts as done. */
const DONE = 1e-6;

const unitOf = (v: readonly number[]): [number, number, number] => {
  const n = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
  return [v[0]! / n, v[1]! / n, v[2]! / n];
};

const profileOf = (material: number | undefined): KnifeProfile =>
  KNIFE_PROFILES[material ?? 1] ?? KNIFE_PROFILES[1]!;

export function createKnifePass(snapshot: SculptSnapshot): KnifePass {
  // The pass's own copy of the press-time sculpture: the canonical cut is
  // always computed from this, so the caller's checkpoint is never touched.
  const baseline = parseSculpture(snapshot);
  const count = baseline?.materials.length ?? 0;
  const bondCount = (baseline?.bonds.length ?? 0) / 4;
  /** Where each particle is going, relative to the press, and how far it has gone. */
  const goal = new Float64Array(count * 3);
  const applied = new Float64Array(count * 3);
  /** Damage of each baseline bond the canonical cut opens, and which those are. */
  const damage = new Float32Array(bondCount);
  const touched = new Uint8Array(bondCount);
  const cutBonds: number[] = [];
  /**
   * Where each touched bond lies in the cut, 0 to 1: how far along the
   * stroke, then how deep into the body from the viewer. The blade reaches
   * a bond once it has been in contact for `reach / sweep` seconds.
   */
  const reach = new Float32Array(bondCount);
  /**
   * How long each bond has been in contact with the blade, counted only
   * from the update that touched it. Time held before any contact, or
   * before a later stroke reaches a bond, never counts toward it.
   */
  const age = new Float32Array(bondCount);
  /** Particles at either end of a touched bond: the cut's faces. */
  const face = new Uint8Array(count);
  let accepting = baseline !== undefined;
  let cancelled = false;
  let lastStroke: Knife | undefined;
  let mean = 0;

  const remaining = (): boolean => {
    if (cancelled) return false;
    for (const b of cutBonds) if (damage[b]! < 1) return true;
    for (let i = 0; i < goal.length; i++)
      if (Math.abs(goal[i]! - applied[i]!) > DONE) return true;
    return false;
  };

  const sameStroke = (a: Knife, b: Knife, tolerance: number): boolean =>
    a.radius === b.radius &&
    [0, 1, 2].every(
      (axis) =>
        a.from[axis] === b.from[axis] &&
        a.normal[axis] === b.normal[axis] &&
        Math.abs(a.to[axis]! - b.to[axis]!) <= tolerance,
    );

  return {
    get pending() {
      return remaining();
    },
    update(tool) {
      if (!accepting || cancelled || !baseline) return;
      // A pointer that has barely moved asks for the same cut again.
      if (lastStroke && sameStroke(lastStroke, tool, baseline.radius * 0.5))
        return;
      lastStroke = {
        kind: 'knife',
        from: [...tool.from],
        to: [...tool.to],
        normal: [...tool.normal],
        radius: tool.radius,
      };
      const target = cutSculpture(baseline, lastStroke);
      if (!target) return;
      // Bonds only ever join the cut. Each is placed in the cut by its
      // midpoint at the press: along the stroke's screen direction, and in
      // depth along the view. Deterministic: position only.
      const view = unitOf(lastStroke.normal);
      const stroke: [number, number, number] = [
        lastStroke.to[0] - lastStroke.from[0],
        lastStroke.to[1] - lastStroke.from[1],
        lastStroke.to[2] - lastStroke.from[2],
      ];
      const sv =
        stroke[0] * view[0] + stroke[1] * view[1] + stroke[2] * view[2];
      const across: [number, number, number] = [
        stroke[0] - view[0] * sv,
        stroke[1] - view[1] * sv,
        stroke[2] - view[2] * sv,
      ];
      const span = Math.max(
        1e-12,
        across[0] * across[0] + across[1] * across[1] + across[2] * across[2],
      );
      const added: number[] = [];
      for (let b = 0; b < bondCount; b++) {
        if (touched[b]) continue;
        if (baseline.bonds[b * 4 + 3] === 1 && target.bonds[b * 4 + 3] === 0) {
          touched[b] = 1;
          cutBonds.push(b);
          added.push(b);
          face[baseline.bonds[b * 4]!] = 1;
          face[baseline.bonds[b * 4 + 1]!] = 1;
        }
      }
      const depths = added.map((b) => {
        const ia = baseline.bonds[b * 4]! * 3;
        const ib = baseline.bonds[b * 4 + 1]! * 3;
        const m = [0, 1, 2].map(
          (axis) =>
            (baseline.positions[ia + axis]! + baseline.positions[ib + axis]!) /
              2 -
            lastStroke!.from[axis]!,
        );
        const along =
          (m[0]! * across[0] + m[1]! * across[1] + m[2]! * across[2]) / span;
        const depth = m[0]! * view[0] + m[1]! * view[1] + m[2]! * view[2];
        return { b, along: Math.min(1, Math.max(0, along)), depth };
      });
      let nearest = Infinity;
      for (const d of depths) nearest = Math.min(nearest, d.depth);
      const keys = depths.map(({ along, depth }) =>
        Math.min(
          1,
          0.6 * along + 0.4 * Math.min(1, Math.max(0, depth - nearest)),
        ),
      );
      // Counted from the first bond the blade meets, so contact is prompt.
      let first = Infinity;
      for (const key of keys) first = Math.min(first, key);
      depths.forEach(({ b }, n) => {
        reach[b] = keys[n]! - first;
      });
      // Each particle keeps the larger of its old and new goals, so a stroke
      // drawn back never asks for motion to be undone.
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        const nx = target.positions[k]! - baseline.positions[k]!;
        const ny = target.positions[k + 1]! - baseline.positions[k + 1]!;
        const nz = target.positions[k + 2]! - baseline.positions[k + 2]!;
        const was = Math.hypot(goal[k]!, goal[k + 1]!, goal[k + 2]!);
        if (Math.hypot(nx, ny, nz) > was) {
          goal[k] = nx;
          goal[k + 1] = ny;
          goal[k + 2] = nz;
        }
      }
    },
    advance(live, seconds) {
      if (cancelled || !baseline) return false;
      if (!Number.isFinite(seconds) || seconds <= 0) return false;
      // The pass belongs to the sculpture it was pressed on.
      if (live.materials.length !== count || live.bonds.length < bondCount * 4)
        return false;
      const dt = Math.min(seconds, MAX_STEP);
      const r = baseline.radius;
      let changed = false;
      // Bonds: once the blade reaches a bond, its damage grows at the
      // material's pace; a bond at 1 opens, and while the pass runs, a bond
      // it opened stays open (no weld back).
      let sum = 0;
      for (const b of cutBonds) {
        const k = b * 4;
        // Only the same bond as at the press: never one the solver added.
        if (
          live.bonds[k] !== baseline.bonds[k] ||
          live.bonds[k + 1] !== baseline.bonds[k + 1]
        )
          continue;
        const profile = profileOf(baseline.materials[baseline.bonds[k]!]);
        age[b] = age[b]! + dt;
        const arrived =
          profile.sweep <= 0 || age[b]! * profile.sweep >= reach[b]!;
        if (arrived) damage[b] = Math.min(1, damage[b]! + profile.sever * dt);
        sum += damage[b]!;
      }
      mean = cutBonds.length === 0 ? 1 : sum / cutBonds.length;
      // Ice gives all at once: once the score is deep enough, the whole line goes.
      for (const b of cutBonds) {
        const k = b * 4;
        if (
          live.bonds[k] !== baseline.bonds[k] ||
          live.bonds[k + 1] !== baseline.bonds[k + 1]
        )
          continue;
        const profile = profileOf(baseline.materials[baseline.bonds[k]!]);
        const opens =
          damage[b]! >= 1 || (profile.score > 0 && mean >= profile.score);
        if (opens) {
          damage[b] = 1;
          if (live.bonds[k + 3] !== 0) {
            live.bonds[k + 3] = 0;
            changed = true;
          }
        }
      }
      // The solver welds touching soft faces with new bonds. While the pass
      // runs, a bond between two particles the cut sends different ways (by
      // more than a particle radius: across the cut, not along a groove)
      // is kept open, so the faces are not re-joined behind the blade. Only
      // those bonds, and only bonds the solver added after the press.
      // Only between the cut's own faces, and only once the blade has begun.
      const across = (ia: number, ib: number): boolean =>
        Math.hypot(
          goal[ia]! - goal[ib]!,
          goal[ia + 1]! - goal[ib + 1]!,
          goal[ia + 2]! - goal[ib + 2]!,
        ) > r;
      for (let k = bondCount * 4; mean > 0 && k < live.bonds.length; k += 4) {
        if (live.bonds[k + 3] !== 1) continue;
        const a = live.bonds[k]!;
        const b = live.bonds[k + 1]!;
        if (!face[a] || !face[b]) continue;
        if (across(a * 3, b * 3)) {
          live.bonds[k + 3] = 0;
          changed = true;
        }
      }
      // Faces: each particle moves toward its goal as far as its material's
      // progress allows, at its material's speed, never past the room.
      const p = live.positions;
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        const gx = goal[k]!;
        const gy = goal[k + 1]!;
        const gz = goal[k + 2]!;
        if (gx === 0 && gy === 0 && gz === 0) continue;
        const profile = profileOf(baseline.materials[i]);
        const size = Math.hypot(gx, gy, gz);
        // Ice: before the snap, a prestrain of at most a quarter radius
        // under the blade, growing with the score; then the whole way.
        const progress =
          profile.score > 0
            ? mean >= profile.score
              ? 1
              : Math.min(1, (profile.prestrain * r) / size) *
                Math.min(1, mean / profile.score)
            : Math.min(1, mean * profile.lead);
        const wantX = gx * progress - applied[k]!;
        const wantY = gy * progress - applied[k + 1]!;
        const wantZ = gz * progress - applied[k + 2]!;
        const want = Math.hypot(wantX, wantY, wantZ);
        if (want <= DONE) continue;
        // Toward the goal only: what is applied is never pulled back.
        const along =
          (wantX * gx + wantY * gy + wantZ * gz) /
          Math.max(1e-12, Math.hypot(gx, gy, gz));
        if (along <= 0) continue;
        const step = Math.min(1, (profile.speed * r * dt) / want);
        const moves = [wantX * step, wantY * step, wantZ * step];
        for (let axis = 0; axis < 3; axis++) {
          const old = p[k + axis]!;
          const lo = axis === 1 ? FLOOR + r * 0.7 : -WALL;
          const next = Math.min(
            Math.max(WALL, old),
            Math.max(Math.min(lo, old), old + moves[axis]!),
          );
          if (next !== old) {
            p[k + axis] = next;
            changed = true;
          }
          // What was asked is counted as applied even where the room held
          // it back, so a wall never makes the pass push again and again.
          applied[k + axis] = applied[k + axis]! + moves[axis]!;
        }
      }
      // A touched bond not yet open yields as it is drawn (after this
      // step's motion, so the motion itself is not undone): its rest length
      // follows its actual length, so the solver does not pull the faces
      // back together while the blade is still in it (slime stretches).
      for (const b of cutBonds) {
        const k = b * 4;
        if (damage[b]! >= 1 || live.bonds[k + 3] !== 1) continue;
        if (
          live.bonds[k] !== baseline.bonds[k] ||
          live.bonds[k + 1] !== baseline.bonds[k + 1]
        )
          continue;
        const ia = live.bonds[k]! * 3;
        const ib = live.bonds[k + 1]! * 3;
        const d = Math.hypot(
          live.positions[ia]! - live.positions[ib]!,
          live.positions[ia + 1]! - live.positions[ib + 1]!,
          live.positions[ia + 2]! - live.positions[ib + 2]!,
        );
        const rest = Math.min(1, Math.max(0.0011, d));
        // A changed rest length is a real edit: the caller must save it.
        if (Math.abs(rest - live.bonds[k + 2]!) > 1e-12) {
          live.bonds[k + 2] = rest;
          changed = true;
        }
      }
      return changed;
    },
    end() {
      accepting = false;
    },
    cancel() {
      accepting = false;
      cancelled = true;
    },
  };
}
