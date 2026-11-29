import { describe, expect, it } from 'vitest';

import { cameraBasis, dot, sub } from '../src/core/camera';
import { projectCutStroke, type Viewport } from '../src/core/cut-stroke';
import {
  createMaterialSculpture,
  workspaceMaterials,
} from '../src/core/material-workspaces';
import type { SculptSnapshot } from '../src/core/physical-sculpture';
import type { Camera, Vec3 } from '../src/core/project';
import type { SculptTool } from '../src/core/sculpt-tools';
import { handleSculptRequest } from '../src/server/worker';

/**
 * A screen drag, end to end: projectCutStroke turns it into the knife the
 * page sends, and the real /api/sculpt route applies it. The drag is placed
 * from the camera's own projection of the sculpture, not guessed.
 */
const VIEW: Viewport = { left: 40, top: 20, width: 900, height: 600 };
const CAMERA: Camera = { yaw: 0.7, pitch: -0.25, distance: 3.6, targetY: 0.1 };
const SHIFT: Vec3 = [0.55, 0.15, -0.7];

/** The inverse of pointerRay: where a world point is drawn, in client pixels. */
function screenOf(p: Vec3): { x: number; y: number } {
  const { eye, forward, right, up } = cameraBasis(CAMERA);
  const rel = sub(p, eye);
  const ahead = dot(rel, forward);
  const aspect = VIEW.width / VIEW.height;
  const nx = dot(rel, right) / (ahead * 0.4142 * aspect);
  const ny = dot(rel, up) / (ahead * 0.4142);
  return {
    x: VIEW.left + ((nx + 1) / 2) * VIEW.width,
    y: VIEW.top + ((1 - ny) / 2) * VIEW.height,
  };
}

/** One material's sculpture, moved off the origin and deeper into the room. */
function placed(index: number): SculptSnapshot {
  const sculpture = createMaterialSculpture(workspaceMaterials[index]!);
  for (let i = 0; i < sculpture.positions.length; i += 3)
    for (let axis = 0; axis < 3; axis++)
      sculpture.positions[i + axis] =
        sculpture.positions[i + axis]! + SHIFT[axis]!;
  return sculpture;
}

async function send(sculpture: SculptSnapshot, tool: SculptTool) {
  const response = await handleSculptRequest(
    new Request('https://nacre.test/api/sculpt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sculpture, preset: 'hard', tool }),
    }),
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { sculpture: SculptSnapshot }).sculpture;
}

const intact = (s: SculptSnapshot): number =>
  s.bonds.filter((_, k) => k % 4 === 3 && s.bonds[k] === 1).length;

/** Particles drawn on screen, their bounds and centre. */
function drawn(s: SculptSnapshot) {
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < s.positions.length; i += 3)
    points.push(
      screenOf([s.positions[i]!, s.positions[i + 1]!, s.positions[i + 2]!]),
    );
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    points,
    left: Math.min(...xs),
    right: Math.max(...xs),
    middle: (Math.min(...ys) + Math.max(...ys)) / 2,
    centre: (Math.min(...xs) + Math.max(...xs)) / 2,
  };
}

describe('a drag across the sculpture, through the real sculpt route', () => {
  for (let index = 0; index < workspaceMaterials.length; index++) {
    const material = workspaceMaterials[index]!;
    it(`cuts ${material} where it is drawn, and keeps its matter`, async () => {
      const before = placed(index);
      const screen = drawn(before);
      // Straight down through the middle of the drawn body, end to end.
      const tool = projectCutStroke(
        before,
        CAMERA,
        VIEW,
        { x: screen.centre, y: screen.middle - 260 },
        { x: screen.centre, y: screen.middle + 260 },
      );
      expect(tool).toBeDefined();
      const after = await send(before, tool!);
      expect(intact(after)).toBeLessThan(intact(before));
      expect(after.positions).not.toEqual(before.positions);
      expect(after.positions).toHaveLength(before.positions.length);
      expect(after.materials).toEqual(before.materials);
      expect(after.temperatures).toEqual(before.temperatures);
      expect(after.fired).toEqual(before.fired);
    });
  }

  it('changes nothing for a drag over the empty background', async () => {
    const before = placed(1);
    const screen = drawn(before);
    // Above and to the left of everything drawn.
    const top = VIEW.top + 20;
    expect(top).toBeLessThan(screen.middle - 200);
    const tool = projectCutStroke(
      before,
      CAMERA,
      VIEW,
      { x: VIEW.left + 20, y: top },
      { x: VIEW.left + 160, y: top + 10 },
    );
    expect(tool).toBeDefined();
    const after = await send(before, tool!);
    expect(after).toEqual(before);
  });

  it('a short stroke at one end leaves the far side of the body untouched', async () => {
    const before = placed(2);
    const screen = drawn(before);
    // A short drag across the left fifth of the drawn body only.
    const x = screen.left + (screen.right - screen.left) * 0.15;
    const tool = projectCutStroke(
      before,
      CAMERA,
      VIEW,
      { x, y: screen.middle - 40 },
      { x, y: screen.middle + 40 },
    );
    expect(tool).toBeDefined();
    const after = await send(before, tool!);
    expect(after.positions).not.toEqual(before.positions);
    // Nothing drawn in the right half moved.
    for (let i = 0; i < screen.points.length; i++) {
      if (screen.points[i]!.x < screen.centre) continue;
      expect(after.positions.slice(i * 3, i * 3 + 3)).toEqual(
        before.positions.slice(i * 3, i * 3 + 3),
      );
    }
  });
});
