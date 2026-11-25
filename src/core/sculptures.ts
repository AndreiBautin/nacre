import { seededRandom, SCULPTURE_PRESETS, type Vec3 } from './project';

// This draft sculpture lineup remains replaceable during design review.
// Every model produces editable volume particles, not a static display mesh.
export const SCULPTURE_CONCEPTS = SCULPTURE_PRESETS;
export type SculptureConcept = (typeof SCULPTURE_CONCEPTS)[number];
type Field = (x: number, y: number, z: number) => number;
type Part = { center: Vec3; bound: number; field: Field };
const sphere = (center: Vec3, radius: number): Part => ({
  center,
  bound: radius,
  field: (x, y, z) =>
    Math.hypot(x - center[0], y - center[1], z - center[2]) - radius,
});
function ellipsoid(center: Vec3, radii: Vec3): Part {
  return {
    center,
    bound: Math.max(...radii),
    field: (x, y, z) =>
      (Math.hypot(
        (x - center[0]) / radii[0],
        (y - center[1]) / radii[1],
        (z - center[2]) / radii[2],
      ) -
        1) *
      Math.min(...radii),
  };
}
function capsule(a: Vec3, b: Vec3, radius: number): Part {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const norm = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return {
    center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    bound: Math.sqrt(norm) / 2 + radius,
    field: (x, y, z) => {
      const t = Math.max(
        0,
        Math.min(
          1,
          ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) /
            Math.max(norm, 0.00001),
        ),
      );
      return (
        Math.hypot(
          x - a[0] - t * d[0],
          y - a[1] - t * d[1],
          z - a[2] - t * d[2],
        ) - radius
      );
    },
  };
}
function tube(
  parts: Part[],
  points: Vec3[],
  radius: (t: number) => number,
): void {
  for (let i = 1; i < points.length; i++)
    parts.push(
      capsule(points[i - 1]!, points[i]!, radius(i / (points.length - 1))),
    );
}
function curve(count: number, point: (t: number) => Vec3): Vec3[] {
  return Array.from({ length: count }, (_, i) => point(i / (count - 1)));
}
function model(concept: SculptureConcept): Field {
  if (concept === 'fold') {
    return (x, y, z) => {
      const angle = Math.atan2(y / 0.8, x);
      const radial = Math.hypot(x, y / 0.8) - 0.85;
      const across = radial * Math.cos(angle / 2) + z * Math.sin(angle / 2);
      const normal = -radial * Math.sin(angle / 2) + z * Math.cos(angle / 2);
      return Math.hypot(Math.max(0, Math.abs(across) - 0.36), normal) - 0.11;
    };
  }
  const parts: Part[] = [];
  switch (concept) {
    case 'sentinel': {
      parts.push(
        ellipsoid([0, 0.66, 0], [0.49, 0.43, 0.57]),
        ellipsoid([0, 0.32, -0.09], [0.33, 0.3, 0.43]),
      );
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        tube(
          parts,
          curve(22, (t) => {
            const reach = 0.23 + 1.08 * Math.sin(t * Math.PI * 0.64);
            const sweep =
              angle + 0.65 * t + Math.sin(t * Math.PI * 1.5 + i) * 0.18;
            return [
              Math.cos(sweep) * reach,
              0.3 - 1.48 * t + 0.2 * Math.sin(t * Math.PI * 2 + i),
              Math.sin(sweep) * reach * 0.7,
            ];
          }),
          (t) => 0.145 - 0.063 * t,
        );
      }
      for (let i = 0; i < 5; i++) {
        const a = (i - 2) * 0.34;
        parts.push(
          sphere([Math.sin(a) * 0.4, 0.7 + Math.cos(a) * 0.1, 0.48], 0.1),
        );
      }
      break;
    }
    case 'bonsai': {
      parts.push(ellipsoid([0, -1.12, 0], [0.65, 0.16, 0.46]));
      tube(
        parts,
        curve(22, (t) => [
          0.2 * Math.sin(t * 5) - 0.05,
          -1.0 + 1.62 * t,
          0.1 * Math.sin(t * 4),
        ]),
        (t) => 0.22 - 0.1 * t,
      );
      for (let i = 0; i < 6; i++) {
        const angle = i * 2.4;
        const rootY = -0.42 + i * 0.19;
        const end: Vec3 = [
          Math.cos(angle) * (0.7 + i * 0.055),
          rootY + 0.48,
          Math.sin(angle) * 0.62,
        ];
        tube(
          parts,
          curve(9, (t) => [
            end[0] * t,
            rootY + 0.48 * t + 0.13 * Math.sin(t * Math.PI),
            end[2] * t,
          ]),
          (t) => 0.14 - 0.05 * t,
        );
        parts.push(ellipsoid(end, [0.45, 0.19, 0.36]));
        for (let j = 0; j < 3; j++) {
          const a = angle + j * 2;
          parts.push(
            sphere(
              [
                end[0] + Math.cos(a) * 0.28,
                end[1] + 0.1,
                end[2] + Math.sin(a) * 0.23,
              ],
              0.17,
            ),
          );
        }
      }
      break;
    }
    case 'serpent': {
      tube(
        parts,
        curve(90, (t) => {
          if (t < 0.67) {
            const q = t / 0.67;
            const a = q * Math.PI * 3.5;
            const r = 0.92 - 0.42 * q;
            return [Math.cos(a) * r, -0.95 + 0.48 * q, Math.sin(a) * r];
          }
          const q = (t - 0.67) / 0.33;
          return [
            0.05 + 0.28 * Math.sin(q * 3.1),
            -0.63 + 1.67 * q,
            -0.5 + 0.72 * q,
          ];
        }),
        (t) => 0.18 - 0.055 * t,
      );
      parts.push(ellipsoid([0.06, 1.02, 0.37], [0.25, 0.17, 0.34]));
      parts.push(ellipsoid([0.03, 0.7, 0.03], [0.38, 0.47, 0.14]));
      parts.push(
        sphere([-0.14, 1.1, 0.56], 0.085),
        sphere([0.18, 1.1, 0.56], 0.085),
      );
      break;
    }
    case 'phoenix': {
      parts.push(
        ellipsoid([0, -0.08, 0], [0.24, 0.55, 0.26]),
        ellipsoid([0, 0.57, 0.12], [0.18, 0.23, 0.18]),
      );
      parts.push(capsule([0, 0.55, 0.22], [0, 0.52, 0.5], 0.075));
      for (const sign of [-1, 1]) {
        tube(
          parts,
          curve(12, (t) => [
            sign * (0.16 + 1.15 * t),
            0.08 + 0.84 * Math.sin(t * Math.PI * 0.7),
            -0.08 - 0.18 * t,
          ]),
          (t) => 0.17 - 0.055 * t,
        );
        for (let feather = 0; feather < 5; feather++) {
          const f = feather / 4;
          const root: Vec3 = [sign * (0.38 + 0.75 * f), 0.3 + 0.56 * f, -0.08];
          tube(
            parts,
            curve(10, (t) => [
              root[0] + sign * (0.2 + 0.23 * f) * t,
              root[1] - (0.65 - 0.15 * f) * t,
              root[2] - 0.3 * t + 0.08 * Math.sin(t * 3),
            ]),
            (t) => 0.105 - 0.025 * t,
          );
        }
      }
      for (let i = 0; i < 3; i++)
        tube(
          parts,
          curve(15, (t) => [
            (i - 1) * 0.25 * t,
            -0.4 - 0.8 * t,
            -0.18 - 0.4 * t,
          ]),
          (t) => 0.12 - 0.04 * t,
        );
      break;
    }
    case 'oracle': {
      parts.push(
        ellipsoid([0, 0.47, -0.06], [0.54, 0.64, 0.43]),
        ellipsoid([0, -0.04, 0.02], [0.42, 0.48, 0.36]),
        ellipsoid([0, -0.63, -0.1], [0.23, 0.41, 0.25]),
        ellipsoid([0, -1.07, -0.16], [0.85, 0.22, 0.4]),
      );
      parts.push(
        ellipsoid([0, 0.32, 0.4], [0.085, 0.28, 0.14]),
        ellipsoid([0, 0.1, 0.47], [0.12, 0.1, 0.13]),
      );
      parts.push(
        ellipsoid([-0.25, 0.47, 0.35], [0.2, 0.075, 0.095]),
        ellipsoid([0.25, 0.47, 0.35], [0.2, 0.075, 0.095]),
        ellipsoid([-0.29, 0.06, 0.29], [0.16, 0.15, 0.14]),
        ellipsoid([0.29, 0.06, 0.29], [0.16, 0.15, 0.14]),
      );
      parts.push(
        ellipsoid([0, -0.16, 0.345], [0.19, 0.07, 0.095]),
        ellipsoid([0, -0.27, 0.32], [0.17, 0.07, 0.1]),
      );
      parts.push(
        ellipsoid([0, -0.39, 0.19], [0.23, 0.15, 0.18]),
        ellipsoid([-0.5, 0.23, -0.04], [0.09, 0.2, 0.13]),
        ellipsoid([0.5, 0.23, -0.04], [0.09, 0.2, 0.13]),
      );
      break;
    }
    case 'knot': {
      tube(
        parts,
        curve(100, (t) => {
          const a = t * Math.PI * 2;
          return [
            (0.68 + 0.24 * Math.cos(3 * a)) * Math.cos(2 * a),
            (0.68 + 0.24 * Math.cos(3 * a)) * Math.sin(2 * a),
            0.4 * Math.sin(3 * a),
          ];
        }),
        () => 0.16,
      );
      break;
    }
  }
  return (x, y, z) => {
    let nearest = 100;
    for (const part of parts) {
      if (
        Math.hypot(x - part.center[0], y - part.center[1], z - part.center[2]) -
          part.bound >
        nearest
      )
        continue;
      nearest = Math.min(nearest, part.field(x, y, z));
    }
    if (concept === 'oracle') {
      for (const sign of [-1, 1])
        nearest = Math.max(
          nearest,
          -ellipsoid([sign * 0.23, 0.3, 0.4], [0.18, 0.115, 0.17]).field(
            x,
            y,
            z,
          ),
        );
      nearest = Math.max(
        nearest,
        -ellipsoid([0, -0.215, 0.4], [0.2, 0.035, 0.09]).field(x, y, z),
      );
    }
    return nearest;
  };
}
export function createSculptureConcept(
  concept: SculptureConcept,
  limit = 2048,
): Float32Array {
  if (!Number.isInteger(limit) || limit < 256 || limit > 4096)
    throw new Error('Invalid sculpture particle budget.');
  const field = model(concept);
  let spacing = 0.072;
  for (let attempt = 0; attempt < 8; attempt++) {
    const random = seededRandom(1453);
    const particles: number[] = [];
    for (let y = -1.3; y <= 1.35; y += spacing)
      for (let z = -1.55; z <= 1.55; z += spacing)
        for (let x = -1.55; x <= 1.55; x += spacing) {
          if (field(x, y, z) > 0) continue;
          particles.push(
            x + (random() - 0.5) * 0.002,
            y + (random() - 0.5) * 0.002,
            z + (random() - 0.5) * 0.002,
            0,
            0,
            0,
            0,
            Math.max(0.035, Math.min(0.15, spacing * 1.08)),
          );
        }
    if (particles.length / 8 <= limit) return new Float32Array(particles);
    spacing *= Math.cbrt(particles.length / (limit * 8)) * 1.015;
  }
  throw new Error(
    'Could not sample this sculpture within the particle budget.',
  );
}
