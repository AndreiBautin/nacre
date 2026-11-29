import { describe, expect, it } from 'vitest';

import { cutSculpture } from '../src/core/immediate-cut';
import {
  createMaterialSculpture,
  workspaceMaterials,
} from '../src/core/material-workspaces';
import {
  parseSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';
import type { SculptTool } from '../src/core/sculpt-tools';
import { handleSculptRequest } from '../src/server/worker';

type Knife = Extract<SculptTool, { kind: 'knife' }>;

/** Straight down through the middle of the body, seen from the front. */
const through: Knife = {
  kind: 'knife',
  from: [0, -2, 0],
  to: [0, 2, 0],
  normal: [0, 0, 1],
  radius: 0.3,
};
/** The same stroke, well to the side of everything. */
const miss: Knife = { ...through, from: [2.7, -2, 0], to: [2.7, 2, 0] };

const copy = (s: SculptSnapshot): SculptSnapshot =>
  JSON.parse(JSON.stringify(s)) as SculptSnapshot;
const intact = (s: SculptSnapshot): number =>
  s.bonds.filter((flag, k) => k % 4 === 3 && flag === 1).length;

async function route(
  sculpture: SculptSnapshot,
  tool: Knife,
): Promise<SculptSnapshot> {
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

describe('a knife cut applied at once', () => {
  for (const material of workspaceMaterials) {
    it(`cuts ${material} exactly as the sculpt route does, on its own copy`, async () => {
      const original = createMaterialSculpture(material);
      const checkpoint = copy(original);
      const cut = cutSculpture(original, through);
      expect(cut).toBeDefined();
      // A genuine cut: bonds opened, faces parted, matter kept.
      expect(intact(cut!)).toBeLessThan(intact(original));
      expect(cut!.positions).not.toEqual(original.positions);
      expect(cut!.materials).toEqual(original.materials);
      expect(cut!.temperatures).toEqual(original.temperatures);
      expect(cut!.fired).toEqual(original.fired);
      expect(parseSculpture(cut)).toBeDefined();
      // The caller's snapshot, and an Undo checkpoint of it, are untouched.
      expect(original).toEqual(checkpoint);
      // Same numbers as the backend for the same sculpture, knife and preset.
      expect(cut).toEqual(await route(checkpoint, through));
    });
  }

  it('shares no array with its input, so later edits never leak back', () => {
    const original = createMaterialSculpture('clay');
    const checkpoint = copy(original);
    const cut = cutSculpture(original, through)!;
    for (const key of [
      'positions',
      'velocities',
      'materials',
      'temperatures',
      'fired',
      'bonds',
    ] as const) {
      expect(cut[key]).not.toBe(original[key]);
      cut[key][0] = 99;
    }
    expect(original).toEqual(checkpoint);
  });

  it('gives nothing for a miss, an invalid tool or an invalid sculpture, and changes nothing', () => {
    const original = createMaterialSculpture('ice');
    const checkpoint = copy(original);
    expect(cutSculpture(original, miss)).toBeUndefined();
    expect(cutSculpture(original, { ...through, radius: 5 })).toBeUndefined();
    expect(
      cutSculpture(original, { ...through, normal: [0, 0, 0] }),
    ).toBeUndefined();
    expect(
      cutSculpture(original, { ...through, to: [0, 0, Number.NaN] }),
    ).toBeUndefined();
    expect(
      cutSculpture(
        { ...original, positions: original.positions.slice(3) },
        through,
      ),
    ).toBeUndefined();
    expect(original).toEqual(checkpoint);
  });

  it('cutting again through the opened gap changes nothing', async () => {
    const first = cutSculpture(createMaterialSculpture('slime'), through)!;
    const saved = structuredClone(first);
    expect(cutSculpture(first, through)).toBeUndefined();
    expect(first).toEqual(saved);
    expect(await route(first, through)).toEqual(saved);
  });

  it('a follow-up cut on an already cut result still matches the backend', async () => {
    const first = cutSculpture(createMaterialSculpture('slime'), through)!;
    // Pick the middle of the moved right piece, not a fixed point that
    // a complete split may have turned into empty space.
    const right = first.positions.filter(
      (x, index) => index % 3 === 0 && x > 0,
    );
    const x = (Math.min(...right) + Math.max(...right)) / 2;
    const beside: Knife = { ...through, from: [x, -2, 0], to: [x, 2, 0] };
    const again = cutSculpture(first, beside);
    expect(again).toBeDefined();
    expect(again).toEqual(await route(first, beside));
  });
});
