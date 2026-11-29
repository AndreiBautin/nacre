import type { SculptSnapshot } from './physical-sculpture';

/**
 * Cold ice as a solid. The bond solver keeps each bond near its length but,
 * at three passes a step, a whole body still folds and squashes like jelly
 * when it lands. So each piece of solid ice — a connected component of its
 * INTACT ice-to-ice bonds — is also pulled toward its own reference shape,
 * rotated and translated to fit where the piece is now (shape matching:
 * Müller et al., "Meshless deformations based on shape matching"). The
 * fit keeps the piece's centre, so gravity, velocity and impacts still move
 * it; only its shape is held. Broken bonds split components at once, so
 * cut or fractured chunks move on their own. A piece of fewer than four
 * particles has no reliable rotation and is left to the bonds.
 *
 * The reference is the geometry as it was last made deliberately: when the
 * engine is created (so a saved or undone shape is kept as it is), after an
 * edit made outside the solver (a knife pass, a brush), and whenever which
 * particles are solid ice changes (melting, freezing). It is never replaced
 * by the solver's own motion, so a falling piece does not slowly become its
 * squashed self. Ice is material 2 below 0.65; nothing else is affected.
 */

/** How much of the way to its fitted shape a piece is pulled each pass. */
const STIFFNESS = 0.9;
/** Rotation fitting: iterations per pass, warm-started from the last. */
const ITERATIONS = 6;

export const isSolidIce = (s: SculptSnapshot, i: number): boolean =>
  s.materials[i] === 2 && s.temperatures[i]! < 0.65;

type Quat = [number, number, number, number];

function rotate(
  q: Quat,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  const [w, a, b, c] = q;
  // v + 2w(u × v) + 2u × (u × v), u = (a, b, c)
  const tx = 2 * (b * z - c * y);
  const ty = 2 * (c * x - a * z);
  const tz = 2 * (a * y - b * x);
  return [
    x + w * tx + (b * tz - c * ty),
    y + w * ty + (c * tx - a * tz),
    z + w * tz + (a * ty - b * tx),
  ];
}

export class IceShapes {
  private readonly reference: Float64Array;
  private readonly solid: Uint8Array;
  private readonly parent: Int32Array;
  private readonly members: Int32Array;
  private readonly start: Int32Array;
  private readonly rotations = new Map<number, Quat>();
  private components: { root: number; from: number; to: number }[] = [];

  private readonly state: SculptSnapshot;

  constructor(state: SculptSnapshot) {
    this.state = state;
    const count = state.materials.length;
    this.reference = new Float64Array(count * 3);
    this.solid = new Uint8Array(count);
    this.parent = new Int32Array(count);
    this.members = new Int32Array(count);
    this.start = new Int32Array(count + 1);
    this.rebase();
  }

  /** Take the sculpture as it is now as the shape solid ice keeps. */
  rebase(): void {
    const s = this.state;
    this.reference.set(s.positions);
    for (let i = 0; i < s.materials.length; i++)
      this.solid[i] = isSolidIce(s, i) ? 1 : 0;
    this.rotations.clear();
  }

  /**
   * Find the solid-ice pieces for this step. If any particle became or
   * stopped being solid ice, the current geometry becomes the reference.
   * False when there is no piece to hold.
   */
  prepare(): boolean {
    const s = this.state;
    const count = s.materials.length;
    let any = false;
    for (let i = 0; i < count; i++) {
      const now = isSolidIce(s, i) ? 1 : 0;
      if (now !== this.solid[i]) {
        this.rebase();
        break;
      }
      if (now) any = true;
    }
    if (!any) {
      for (let i = 0; i < count; i++) if (this.solid[i]) any = true;
      if (!any) {
        this.components = [];
        return false;
      }
    }
    // Union-find over intact bonds between solid ice.
    const parent = this.parent;
    for (let i = 0; i < count; i++) parent[i] = i;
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
    const bonds = s.bonds;
    for (let k = 0; k < bonds.length; k += 4) {
      if (bonds[k + 3] !== 1) continue;
      const a = bonds[k]!;
      const b = bonds[k + 1]!;
      if (!this.solid[a] || !this.solid[b]) continue;
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    }
    // Members of each piece, grouped by root (counting sort, no allocation per particle).
    const sizes = this.start;
    sizes.fill(0);
    for (let i = 0; i < count; i++) if (this.solid[i]) sizes[find(i) + 1]! += 1;
    for (let i = 0; i < count; i++) sizes[i + 1]! += sizes[i]!;
    const fill = sizes.slice(0, count);
    for (let i = 0; i < count; i++)
      if (this.solid[i]) this.members[fill[parent[i]!]!++] = i;
    const pieces: { root: number; from: number; to: number }[] = [];
    for (let r = 0; r < count; r++) {
      const from = sizes[r]!;
      const to = sizes[r + 1]!;
      if (to - from >= 4) pieces.push({ root: r, from, to });
    }
    this.components = pieces;
    return pieces.length > 0;
  }

  /** Pull each solid-ice piece toward its reference shape, fitted where it is. */
  match(positions: number[]): void {
    const ref = this.reference;
    const members = this.members;
    const kept = new Map<number, Quat>();
    for (const { root, from, to } of this.components) {
      const n = to - from;
      // Centres of the piece now and in its reference.
      let cx = 0,
        cy = 0,
        cz = 0,
        rx = 0,
        ry = 0,
        rz = 0;
      for (let m = from; m < to; m++) {
        const k = members[m]! * 3;
        cx += positions[k]!;
        cy += positions[k + 1]!;
        cz += positions[k + 2]!;
        rx += ref[k]!;
        ry += ref[k + 1]!;
        rz += ref[k + 2]!;
      }
      cx /= n;
      cy /= n;
      cz /= n;
      rx /= n;
      ry /= n;
      rz /= n;
      // A = Σ p qᵀ, columns kept separately.
      let a00 = 0,
        a01 = 0,
        a02 = 0,
        a10 = 0,
        a11 = 0,
        a12 = 0,
        a20 = 0,
        a21 = 0,
        a22 = 0;
      for (let m = from; m < to; m++) {
        const k = members[m]! * 3;
        const px = positions[k]! - cx;
        const py = positions[k + 1]! - cy;
        const pz = positions[k + 2]! - cz;
        const qx = ref[k]! - rx;
        const qy = ref[k + 1]! - ry;
        const qz = ref[k + 2]! - rz;
        a00 += px * qx;
        a01 += px * qy;
        a02 += px * qz;
        a10 += py * qx;
        a11 += py * qy;
        a12 += py * qz;
        a20 += pz * qx;
        a21 += pz * qy;
        a22 += pz * qz;
      }
      // Rotation of A (Müller et al. 2016), warm-started from this piece's last.
      let q: Quat = this.rotations.get(root) ?? [1, 0, 0, 0];
      for (let it = 0; it < ITERATIONS; it++) {
        const c0 = rotate(q, 1, 0, 0);
        const c1 = rotate(q, 0, 1, 0);
        const c2 = rotate(q, 0, 0, 1);
        const ox =
          c0[1] * a20 -
          c0[2] * a10 +
          (c1[1] * a21 - c1[2] * a11) +
          (c2[1] * a22 - c2[2] * a12);
        const oy =
          c0[2] * a00 -
          c0[0] * a20 +
          (c1[2] * a01 - c1[0] * a21) +
          (c2[2] * a02 - c2[0] * a22);
        const oz =
          c0[0] * a10 -
          c0[1] * a00 +
          (c1[0] * a11 - c1[1] * a01) +
          (c2[0] * a12 - c2[1] * a02);
        const denom =
          Math.abs(
            c0[0] * a00 +
              c0[1] * a10 +
              c0[2] * a20 +
              (c1[0] * a01 + c1[1] * a11 + c1[2] * a21) +
              (c2[0] * a02 + c2[1] * a12 + c2[2] * a22),
          ) + 1e-9;
        const wx = ox / denom,
          wy = oy / denom,
          wz = oz / denom;
        const angle = Math.hypot(wx, wy, wz);
        if (!(angle > 1e-9) || !Number.isFinite(angle)) break;
        const h = Math.min(angle, Math.PI) / 2;
        const sh = Math.sin(h) / angle;
        const d: Quat = [Math.cos(h), wx * sh, wy * sh, wz * sh];
        q = [
          d[0] * q[0] - d[1] * q[1] - d[2] * q[2] - d[3] * q[3],
          d[0] * q[1] + d[1] * q[0] + d[2] * q[3] - d[3] * q[2],
          d[0] * q[2] - d[1] * q[3] + d[2] * q[0] + d[3] * q[1],
          d[0] * q[3] + d[1] * q[2] - d[2] * q[1] + d[3] * q[0],
        ];
        const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
        q = [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
      }
      kept.set(root, q);
      // Each particle toward its place in the fitted shape.
      for (let m = from; m < to; m++) {
        const k = members[m]! * 3;
        const g = rotate(q, ref[k]! - rx, ref[k + 1]! - ry, ref[k + 2]! - rz);
        positions[k] = positions[k]! + (cx + g[0] - positions[k]!) * STIFFNESS;
        positions[k + 1] =
          positions[k + 1]! + (cy + g[1] - positions[k + 1]!) * STIFFNESS;
        positions[k + 2] =
          positions[k + 2]! + (cz + g[2] - positions[k + 2]!) * STIFFNESS;
      }
    }
    this.rotations.clear();
    for (const [root, q] of kept) this.rotations.set(root, q);
  }
}
