import { describe, expect, it } from 'vitest';

import {
  cameraBasis,
  dot,
  length,
  normalize,
  pointOnPlane,
  sub,
} from '../src/core/camera';
import {
  CUT_RADIUS,
  projectCutStroke,
  rayAt,
  sculptureCentre,
  type Viewport,
} from '../src/core/cut-stroke';
import type { SculptSnapshot } from '../src/core/physical-sculpture';
import type { Camera, Vec3 } from '../src/core/project';

/** A cloud of particles around `centre`; only positions matter here. */
function cloud(centre: Vec3, spread = 0.4): SculptSnapshot {
  const positions: number[] = [];
  for (let i = 0; i < 40; i++) {
    const a = i * 2.399963;
    positions.push(
      centre[0] + Math.cos(a) * spread * ((i % 5) / 4),
      centre[1] + Math.sin(a * 1.3) * spread * 0.6,
      centre[2] + Math.sin(a) * spread * ((i % 3) / 2),
    );
  }
  // The bounds must centre exactly on `centre`.
  positions.push(
    centre[0] - spread,
    centre[1] - spread,
    centre[2] - spread,
    centre[0] + spread,
    centre[1] + spread,
    centre[2] + spread,
  );
  const count = positions.length / 3;
  return {
    version: 1,
    positions,
    velocities: new Array<number>(count * 3).fill(0),
    materials: new Array<number>(count).fill(1),
    temperatures: new Array<number>(count).fill(0.4),
    fired: new Array<number>(count).fill(0),
    bonds: [],
    radius: 0.06,
  };
}

const VIEW: Viewport = { left: 30, top: 50, width: 800, height: 600 };
const FRONT: Camera = { yaw: 0, pitch: 0, distance: 4 };
const TURNED: Camera = { yaw: 0.9, pitch: -0.4, distance: 2.2, targetY: 0.3 };

const knife = (tool: ReturnType<typeof projectCutStroke>) => {
  if (tool?.kind !== 'knife') throw new Error('expected a knife');
  return tool;
};

/** The blade plane as sculpt-tools builds it: spanned by the stroke and the normal. */
const bladePlane = (tool: ReturnType<typeof knife>): Vec3 => {
  const s = sub(tool.to, tool.from);
  const n = tool.normal;
  return normalize([
    s[1] * n[2] - s[2] * n[1],
    s[2] * n[0] - s[0] * n[2],
    s[0] * n[1] - s[1] * n[0],
  ]);
};

/** How far a point is off a ray, perpendicular to it. */
const offRay = (p: Vec3, ray: { origin: Vec3; direction: Vec3 }): number => {
  const d = sub(p, ray.origin);
  const along = dot(d, ray.direction);
  return length(
    sub(d, [
      ray.direction[0] * along,
      ray.direction[1] * along,
      ray.direction[2] * along,
    ]),
  );
};

describe('a drag on the screen as a knife stroke', () => {
  for (const [name, camera, centre] of [
    ['front camera, translated sculpture', FRONT, [1.2, -0.4, -0.8]],
    ['rotated, zoomed, raised camera', TURNED, [0.3, 0.5, 0.2]],
  ] as const) {
    it(`cuts the slice the drag covers (${name})`, () => {
      const sculpture = cloud([...centre]);
      const from = { x: 230, y: 330 };
      const to = { x: 650, y: 380 };
      const tool = knife(projectCutStroke(sculpture, camera, VIEW, from, to));
      const { eye, forward } = cameraBasis(camera);
      const anchor = sculptureCentre(sculpture)!;
      for (let axis = 0; axis < 3; axis++)
        expect(anchor[axis]).toBeCloseTo(centre[axis]!, 12);
      // Each end is on its own pointer ray, on the camera-facing plane
      // through the sculpture's centre (not the origin).
      const rayA = rayAt(camera, VIEW, from);
      const rayB = rayAt(camera, VIEW, to);
      expect(offRay(tool.from, rayA)).toBeLessThan(1e-9);
      expect(offRay(tool.to, rayB)).toBeLessThan(1e-9);
      expect(Math.abs(dot(sub(tool.from, anchor), forward))).toBeLessThan(1e-9);
      expect(Math.abs(dot(sub(tool.to, anchor), forward))).toBeLessThan(1e-9);
      // The normal is the mean of the two rays, not the camera's forward.
      expect(tool.normal).toEqual(
        normalize([
          rayA.direction[0] + rayB.direction[0],
          rayA.direction[1] + rayB.direction[1],
          rayA.direction[2] + rayB.direction[2],
        ]),
      );
      expect(tool.radius).toBe(CUT_RADIUS);
      // The blade plane goes through the eye: it is the true camera slice.
      const plane = bladePlane(tool);
      expect(Math.abs(dot(sub(eye, tool.from), plane))).toBeLessThan(1e-9);
      // Every point the drag passes over, at any depth, is on that plane.
      for (const t of [0.1, 0.5, 0.9]) {
        const between = rayAt(camera, VIEW, {
          x: from.x + (to.x - from.x) * t,
          y: from.y + (to.y - from.y) * t,
        });
        for (const depth of [-0.6, 0, 0.6]) {
          const target = pointOnPlane(
            between.origin,
            between.direction,
            [
              anchor[0] + forward[0] * depth,
              anchor[1] + forward[1] * depth,
              anchor[2] + forward[2] * depth,
            ],
            forward,
          );
          expect(Math.abs(dot(sub(target, tool.from), plane))).toBeLessThan(
            1e-9,
          );
        }
      }
    });
  }

  it('uses the final pointerup position, and a changed direction changes the slice', () => {
    const sculpture = cloud([0, 0, 0]);
    const start = { x: 300, y: 300 };
    const across = knife(
      projectCutStroke(sculpture, FRONT, VIEW, start, { x: 600, y: 300 }),
    );
    const down = knife(
      projectCutStroke(sculpture, FRONT, VIEW, start, { x: 300, y: 600 }),
    );
    expect(
      offRay(across.to, rayAt(FRONT, VIEW, { x: 600, y: 300 })),
    ).toBeLessThan(1e-9);
    expect(
      offRay(down.to, rayAt(FRONT, VIEW, { x: 300, y: 600 })),
    ).toBeLessThan(1e-9);
    // Horizontal and vertical drags cut nearly perpendicular slices.
    expect(Math.abs(dot(bladePlane(across), bladePlane(down)))).toBeLessThan(
      0.2,
    );
    // Reversing the drag swaps the ends; the slice is the same plane.
    const back = knife(
      projectCutStroke(sculpture, FRONT, VIEW, { x: 600, y: 300 }, start),
    );
    expect(back.from).toEqual(across.to);
    expect(back.to).toEqual(across.from);
    expect(Math.abs(dot(bladePlane(back), bladePlane(across)))).toBeCloseTo(
      1,
      9,
    );
  });

  it('holds an end dragged off the canvas at its edge', () => {
    const sculpture = cloud([0, 0, 0]);
    const start = { x: 200, y: 300 };
    const outside = knife(
      projectCutStroke(sculpture, FRONT, VIEW, start, { x: 2000, y: -400 }),
    );
    const edge = knife(
      projectCutStroke(sculpture, FRONT, VIEW, start, {
        x: VIEW.left + VIEW.width,
        y: VIEW.top,
      }),
    );
    expect(outside).toEqual(edge);
  });

  it('follows the viewport offset: the same drag in canvas terms gives the same cut', () => {
    const sculpture = cloud([0.2, 0, -0.3]);
    const shifted: Viewport = { ...VIEW, left: 400, top: 10 };
    const here = knife(
      projectCutStroke(
        sculpture,
        FRONT,
        VIEW,
        { x: 230, y: 330 },
        { x: 650, y: 380 },
      ),
    );
    const there = knife(
      projectCutStroke(
        sculpture,
        FRONT,
        shifted,
        { x: 230 + 370, y: 330 - 40 },
        { x: 650 + 370, y: 380 - 40 },
      ),
    );
    for (const key of ['from', 'to', 'normal'] as const)
      for (let axis = 0; axis < 3; axis++)
        expect(there[key][axis]).toBeCloseTo(here[key][axis]!, 9);
  });

  it('refuses what is not a real drag over a real view, without inventing one', () => {
    const sculpture = cloud([0, 0, 0]);
    const a = { x: 300, y: 300 };
    const b = { x: 500, y: 320 };
    // A click, or a drag under 4 pixels.
    expect(
      projectCutStroke(sculpture, FRONT, VIEW, a, { x: 302, y: 302 }),
    ).toBeUndefined();
    // Non-finite points, viewport or camera.
    expect(
      projectCutStroke(sculpture, FRONT, VIEW, a, { x: Number.NaN, y: 1 }),
    ).toBeUndefined();
    expect(
      projectCutStroke(sculpture, FRONT, { ...VIEW, width: 0 }, a, b),
    ).toBeUndefined();
    expect(
      projectCutStroke(sculpture, FRONT, { ...VIEW, height: Infinity }, a, b),
    ).toBeUndefined();
    expect(
      projectCutStroke(sculpture, { ...FRONT, yaw: Number.NaN }, VIEW, a, b),
    ).toBeUndefined();
    expect(
      projectCutStroke(sculpture, { ...FRONT, distance: 0 }, VIEW, a, b),
    ).toBeUndefined();
    // No particles, or a broken one.
    expect(
      projectCutStroke({ ...sculpture, positions: [] }, FRONT, VIEW, a, b),
    ).toBeUndefined();
    const broken = { ...sculpture, positions: [...sculpture.positions] };
    broken.positions[4] = Number.NaN;
    expect(projectCutStroke(broken, FRONT, VIEW, a, b)).toBeUndefined();
    // A sculpture behind the eye.
    expect(
      projectCutStroke(cloud([0, 0, 6]), FRONT, VIEW, a, b),
    ).toBeUndefined();
    // Ends beyond the parser's bounds: refused, not clamped into a new cut.
    const far: Camera = { yaw: 0, pitch: 0, distance: 30 };
    expect(
      projectCutStroke(
        cloud([0, 0, 0]),
        far,
        VIEW,
        { x: 30, y: 50 },
        { x: 830, y: 650 },
      ),
    ).toBeUndefined();
  });

  it('returns exactly the existing knife protocol', () => {
    const tool = projectCutStroke(
      cloud([0, 0, 0]),
      FRONT,
      VIEW,
      { x: 300, y: 300 },
      { x: 500, y: 320 },
    );
    expect(Object.keys(tool ?? {}).sort()).toEqual([
      'from',
      'kind',
      'normal',
      'radius',
      'to',
    ]);
    expect(tool?.kind).toBe('knife');
  });
});
