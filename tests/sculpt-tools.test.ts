import { describe, expect, it, vi } from 'vitest';

import {
  parseSculpture,
  PhysicalSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';
import {
  applySculptTool,
  parseSculptTool,
  type SculptTool,
} from '../src/core/sculpt-tools';
import { createMaterialSculpture } from '../src/core/material-workspaces';
import { cameraBasis } from '../src/core/camera';
import { projectCutStroke } from '../src/core/cut-stroke';
import type { Vec3 } from '../src/core/project';
import { requestSculptTool } from '../src/platform/sculpt-service';
import { handleSculptRequest } from '../src/server/worker';

function row(): SculptSnapshot {
  const count = 32;
  const positions: number[] = [];
  const materials: number[] = [];
  const bonds: number[] = [];
  for (let i = 0; i < count; i++) {
    positions.push((i - 15.5) * 0.08, 0, 0);
    materials.push(i === 2 ? 2 : 1);
  }
  for (let i = 0; i < count - 1; i++) bonds.push(i, i + 1, 0.08, 1);
  const parsed = parseSculpture({
    version: 1,
    positions,
    velocities: new Array<number>(count * 3).fill(0),
    materials,
    temperatures: new Array<number>(count).fill(0.4),
    fired: new Array<number>(count).fill(0),
    bonds,
    radius: 0.05,
  });
  if (!parsed) throw new Error('fixture');
  return parsed;
}

const knife: SculptTool = {
  kind: 'knife',
  from: [0, -1, 0],
  to: [0, 1, 0],
  normal: [0, 0, 1],
  radius: 0.2,
};

describe('sculpt tools', () => {
  it('cuts only the bond the blade crosses', () => {
    const sculpture = row();
    const before = sculpture.bonds.slice();
    applySculptTool(sculpture, knife, 'hard');
    expect(sculpture.bonds[15 * 4 + 3]).toBe(0);
    expect(
      sculpture.bonds
        .filter((_, index) => index % 4 === 3)
        .filter((flag) => flag === 0),
    ).toHaveLength(1);
    // The cut disconnects the row: each half moves apart as a rigid whole,
    // so spacing inside a half is kept exactly and the halves stand clear.
    const start = row().positions;
    expect(sculpture.positions[15 * 3]!).toBeLessThan(start[15 * 3]!);
    expect(sculpture.positions[16 * 3]!).toBeGreaterThan(start[16 * 3]!);
    const shift = (i: number): number =>
      sculpture.positions[i * 3]! - start[i * 3]!;
    for (const i of [0, 5, 15]) expect(shift(i)).toBeCloseTo(shift(0), 12);
    for (const i of [16, 26, 31]) expect(shift(i)).toBeCloseTo(shift(31), 12);
    expect(
      sculpture.positions[16 * 3]! - sculpture.positions[15 * 3]!,
    ).toBeGreaterThanOrEqual(sculpture.radius * 4.5 - 1e-9);
    for (const i of [0, 31])
      expect(sculpture.positions.slice(i * 3 + 1, i * 3 + 3)).toEqual(
        start.slice(i * 3 + 1, i * 3 + 3),
      );
    expect(sculpture.materials).toEqual(row().materials);
    expect(sculpture.positions).toHaveLength(start.length);
    expect(before[15 * 4 + 3]).toBe(1);
  });

  it('leaves the sculpture alone when the blade misses or is tiny', () => {
    const sculpture = row();
    const bonds = sculpture.bonds.slice();
    applySculptTool(
      sculpture,
      { ...knife, from: [6, -1, 0], to: [6, 1, 0] },
      'hard',
    );
    applySculptTool(
      sculpture,
      { ...knife, from: [0, 0, 0], to: [0, 0.00001, 0] },
      'gentle',
    );
    expect(sculpture.bonds).toEqual(bonds);
    expect(sculpture.temperatures).toEqual(row().temperatures);
  });

  it('heats and pushes only the neighborhood, and fires clay there', () => {
    const sculpture = row();
    sculpture.temperatures[2] = 0.5;
    const far = sculpture.temperatures[31];
    applySculptTool(
      sculpture,
      {
        kind: 'fire',
        point: [(0 - 15.5) * 0.08, 0, 0],
        direction: [0, 1, 0],
        radius: 0.25,
      },
      'hard',
    );
    expect(sculpture.temperatures[0]).toBeGreaterThan(0.4);
    expect(sculpture.fired[0]).toBe(1);
    expect(sculpture.temperatures[31]).toBe(far);
    expect(sculpture.velocities[1]).toBeGreaterThan(0);
    expect(sculpture.velocities[31 * 3 + 1]).toBe(0);
    expect(sculpture.materials[2]).toBe(2);
    const iceBond = 2 * 4 + 3;
    expect(sculpture.bonds[iceBond]).toBe(0);
  });

  it('frosts only nearby ice and can bond that pair', () => {
    const sculpture = row();
    sculpture.materials[0] = 2;
    sculpture.materials[1] = 2;
    sculpture.temperatures[0] = 0.9;
    sculpture.temperatures[1] = 0.9;
    sculpture.bonds[3] = 0;
    const far = sculpture.temperatures[31];
    applySculptTool(
      sculpture,
      {
        kind: 'frost',
        point: [(0 - 15.5) * 0.08, 0, 0],
        direction: [1, 0, 0],
        radius: 0.2,
      },
      'extreme',
    );
    expect(sculpture.temperatures[0]).toBeLessThan(0.65);
    expect(sculpture.temperatures[31]).toBe(far);
    expect(sculpture.bonds[3]).toBe(1);
    expect(sculpture.materials[0]).toBe(2);
  });

  it('refuses tools outside the trust boundary', () => {
    expect(
      parseSculptTool({
        kind: 'knife',
        from: [0, 0, 0],
        to: [0, 1, 9],
        normal: [0, 0, 1],
        radius: 0.2,
      }),
    ).toBeUndefined();
    expect(
      parseSculptTool({
        kind: 'fire',
        point: [0, 0, 0],
        direction: [0, 0, 0],
        radius: 0.2,
      }),
    ).toBeUndefined();
    expect(
      parseSculptTool({
        kind: 'knife',
        from: [0, 0, 0],
        to: [1, 0, 0],
        normal: [0, 0, 0],
        radius: 0.05,
      }),
    ).toBeUndefined();
    expect(parseSculptTool({ kind: 'slice' })).toBeUndefined();
  });

  it('keeps the old action API and rejects a bad tool without using that action', async () => {
    const sculpture = row();
    const positions = sculpture.positions.slice();
    const bad = await handleSculptRequest(
      new Request('https://nacre.test/api/sculpt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sculpture,
          action: 'slice',
          preset: 'hard',
          tool: {
            kind: 'fire',
            point: [0, 0, 0],
            direction: [0, 0, 0],
            radius: 0.2,
          },
        }),
      }),
    );
    expect(bad.status).toBe(400);
    expect(sculpture.positions).toEqual(positions);
    const kept = await handleSculptRequest(
      new Request('https://nacre.test/api/sculpt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sculpture: row(),
          action: 'launch',
          preset: 'gentle',
        }),
      }),
    );
    expect(kept.status).toBe(200);
    const body = (await kept.json()) as { sculpture: SculptSnapshot };
    expect(body.sculpture.velocities[0]).not.toBe(0);
  });

  it('sends a tool and keeps matter identity, including cancellation', async () => {
    const sculpture = row();
    vi.stubGlobal('fetch', async (_url: string, options: RequestInit) =>
      handleSculptRequest(
        new Request('https://nacre.test/api/sculpt', options),
      ),
    );
    const result = await requestSculptTool(
      sculpture,
      knife,
      'hard',
      new AbortController().signal,
    );
    expect(result.materials).toEqual(sculpture.materials);
    expect(result.bonds[15 * 4 + 3]).toBe(0);
    expect(sculpture.bonds[15 * 4 + 3]).toBe(1);
    const controller = new AbortController();
    controller.abort();
    await expect(
      requestSculptTool(sculpture, knife, 'hard', controller.signal),
    ).rejects.toThrow();
    vi.unstubAllGlobals();
  });
});

/**
 * A resting block of one material, bonded the way createMixedSculpture
 * bonds its sculpture: every pair closer than 1.9 radii, which takes in the
 * face diagonals, so the block holds its shape instead of slumping.
 */
function block(material: 1 | 2, temperature = 0.4): SculptSnapshot {
  const radius = 0.07;
  const spacing = 0.09;
  const [nx, ny, nz] = [12, 5, 4];
  const positions: number[] = [];
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++)
        positions.push(
          (x - (nx - 1) / 2) * spacing,
          -1.15 + y * spacing,
          (z - (nz - 1) / 2) * spacing,
        );
  const count = nx * ny * nz;
  const bonds: number[] = [];
  for (let a = 0; a < count; a++)
    for (let b = a + 1; b < count; b++) {
      const d = Math.hypot(
        positions[a * 3]! - positions[b * 3]!,
        positions[a * 3 + 1]! - positions[b * 3 + 1]!,
        positions[a * 3 + 2]! - positions[b * 3 + 2]!,
      );
      if (d < radius * 1.9) bonds.push(a, b, d, 1);
    }
  const parsed = parseSculpture({
    version: 1,
    positions,
    velocities: new Array<number>(count * 3).fill(0),
    materials: new Array<number>(count).fill(material),
    temperatures: new Array<number>(count).fill(temperature),
    fired: new Array<number>(count).fill(0),
    bonds,
    radius,
  });
  if (!parsed) throw new Error('block fixture');
  return parsed;
}

/** A blade straight down through the block's middle, across its whole depth. */
const through: SculptTool = {
  kind: 'knife',
  from: [0, -1.4, 0],
  to: [0, -0.6, 0],
  normal: [0, 0, 1],
  radius: 0.5,
};

/** Run the real solver, as the page does between requests. */
function settle(state: SculptSnapshot, seconds = 2): SculptSnapshot {
  const solver = new PhysicalSculpture(state);
  for (let t = 0; t < seconds * 60; t++) solver.step(1 / 60);
  return solver.state;
}

/**
 * How the two halves of the block stand after the solver has run: the
 * nearest pair with one particle from each half (by where it started),
 * and how many bonds still join the halves.
 */
const START = block(1).positions;
function across(state: SculptSnapshot): { gap: number; bonds: number } {
  const left = (i: number): boolean => START[i * 3]! < 0;
  const p = state.positions;
  let gap = Infinity;
  for (let a = 0; a < state.materials.length; a++)
    for (let b = 0; b < state.materials.length; b++) {
      if (!(left(a) && !left(b))) continue;
      gap = Math.min(
        gap,
        Math.hypot(
          p[a * 3]! - p[b * 3]!,
          p[a * 3 + 1]! - p[b * 3 + 1]!,
          p[a * 3 + 2]! - p[b * 3 + 2]!,
        ),
      );
    }
  let bonds = 0;
  for (let k = 0; k < state.bonds.length; k += 4)
    if (
      state.bonds[k + 3] === 1 &&
      left(state.bonds[k]!) !== left(state.bonds[k + 1]!)
    )
      bonds += 1;
  return { gap, bonds };
}

/** The cut as it was before: the crossed bonds opened, nothing parted. */
function bondsOnly(state: SculptSnapshot): SculptSnapshot {
  const p = state.positions;
  for (let k = 0; k < state.bonds.length; k += 4)
    if (p[state.bonds[k]! * 3]! * p[state.bonds[k + 1]! * 3]! < 0)
      state.bonds[k + 3] = 0;
  return state;
}

describe('a knife cut under the real solver', () => {
  it('stays open in soft clay, where opening bonds alone welds shut again', () => {
    const r = block(1).radius;
    const cut = block(1);
    applySculptTool(cut, through, 'hard');
    const after = across(settle(cut));
    // No bond across the cut, and the faces apart by more than the weld
    // distance (1.76 r) and the contact distance (1.2 r).
    expect(after.bonds).toBe(0);
    expect(after.gap).toBeGreaterThan(r * 1.76);
    // Opening the bonds alone: contacts weld the faces back together.
    const old = across(settle(bondsOnly(block(1))));
    expect(old.bonds).toBeGreaterThan(0);
  });

  it('shows a real gap in ice, wider than its untouched lattice spacing', () => {
    const r = block(2).radius;
    const cut = block(2);
    applySculptTool(cut, through, 'hard');
    const after = across(settle(cut));
    const old = across(settle(bondsOnly(block(2))));
    expect(after.bonds).toBe(0);
    expect(after.gap).toBeGreaterThan(r * 1.76);
    // Opened bonds alone leave the faces at the lattice spacing: no gap to see.
    expect(after.gap).toBeGreaterThan(old.gap + r * 0.5);
  });

  it('keeps every particle and its material, finite and inside the room', () => {
    for (const material of [1, 2] as const) {
      const cut = block(material);
      const count = cut.materials.length;
      applySculptTool(cut, through, 'extreme');
      const state = settle(cut, 1);
      expect(state.materials).toEqual(new Array<number>(count).fill(material));
      expect(state.positions).toHaveLength(count * 3);
      for (const value of state.positions) {
        expect(Number.isFinite(value)).toBe(true);
        expect(Math.abs(value)).toBeLessThanOrEqual(2.55);
      }
    }
  });

  it('cuts only as far as its stroke: a short blade leaves the far end joined', () => {
    // The blade reaches down only to y = -0.99: the top layers.
    const short: SculptTool = {
      kind: 'knife',
      from: [0, -0.99, 0],
      to: [0, -0.6, 0],
      normal: [0, 0, 1],
      radius: 0.1,
    };
    const cut = block(2);
    applySculptTool(cut, short, 'hard');
    const p = cut.positions;
    let low = 0;
    let high = 0;
    for (let k = 0; k < cut.bonds.length; k += 4) {
      const a = cut.bonds[k]!;
      const b = cut.bonds[k + 1]!;
      if (!(p[a * 3]! * p[b * 3]! < 0)) continue;
      if (p[a * 3 + 1]! < -1.06) low += cut.bonds[k + 3]!;
      else if (p[a * 3 + 1]! > -0.98) high += 1 - cut.bonds[k + 3]!;
    }
    // The bottom layers' bonds across the plane are intact; the top ones open.
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(0);
  });

  it('changes nothing at all when it misses', () => {
    for (const material of [1, 2] as const) {
      const cut = block(material);
      applySculptTool(
        cut,
        { ...through, from: [2, -1.4, 0], to: [2, -0.6, 0] },
        'extreme',
      );
      expect(cut).toEqual(block(material));
    }
  });
});

describe('a knife swept along the view', () => {
  const deepKnife: SculptTool = {
    kind: 'knife',
    from: [0, -1, 0],
    to: [0, 1, 0],
    normal: [0, 0, 1],
    radius: 0.3,
  };

  /** Pairs across x = 0, far along the view, plus one pair off the short stroke. */
  function deep(): SculptSnapshot {
    const count = 32;
    const positions: number[] = [];
    const bonds: number[] = [];
    for (let i = 0; i < 15; i++) {
      const z = -1.4 + i * 0.2;
      positions.push(-0.04, 0, z, 0.04, 0, z);
      bonds.push(i * 2, i * 2 + 1, 0.08, 1);
    }
    positions.push(-0.04, 1.6, 0, 0.04, 1.6, 0);
    bonds.push(30, 31, 0.08, 1);
    const parsed = parseSculpture({
      version: 1,
      positions,
      velocities: new Array<number>(count * 3).fill(0),
      materials: new Array<number>(count).fill(1),
      temperatures: new Array<number>(count).fill(0.4),
      fired: new Array<number>(count).fill(0),
      bonds,
      radius: 0.05,
    });
    if (!parsed) throw new Error('deep fixture');
    return parsed;
  }

  it('cuts clay past a 0.3 radius when the body sits back along the view', () => {
    for (const material of [0, 1, 2] as const) {
      const body = deep();
      body.materials.fill(material);
      const temperatures = body.temperatures.slice();
      const fired = body.fired.slice();
      applySculptTool(body, deepKnife, 'hard');
      for (let i = 0; i < 15; i++) expect(body.bonds[i * 4 + 3]).toBe(0);
      expect(body.bonds[15 * 4 + 3]).toBe(1);
      expect(body.temperatures).toEqual(temperatures);
      expect(body.fired).toEqual(fired);
      expect(body.materials.every((value) => value === material)).toBe(true);
    }
    const sculpture = deep();
    const temperatures = sculpture.temperatures.slice();
    const fired = sculpture.fired.slice();
    applySculptTool(sculpture, deepKnife, 'hard');
    for (let i = 0; i < 15; i++) expect(sculpture.bonds[i * 4 + 3]).toBe(0);
    expect(sculpture.bonds[15 * 4 + 3]).toBe(1);
    expect(sculpture.materials).toEqual(deep().materials);
    expect(sculpture.temperatures).toEqual(temperatures);
    expect(sculpture.fired).toEqual(fired);
    const moved = new PhysicalSculpture(sculpture);
    moved.step(1 / 60);
    expect(moved.state.positions[0]!).toBeLessThan(-0.04);
    expect(moved.state.positions[3]!).toBeGreaterThan(0.04);
  });

  it('cuts a sculpture translated along the view, and ignores a parallel stroke', () => {
    const sculpture = row();
    for (let i = 2; i < sculpture.positions.length; i += 3)
      sculpture.positions[i] = 1.4;
    applySculptTool(sculpture, { ...knife, radius: 0.3 }, 'hard');
    expect(sculpture.bonds[15 * 4 + 3]).toBe(0);
    const parallel = deep();
    const before = parallel.positions.slice();
    applySculptTool(
      parallel,
      { ...deepKnife, from: [0, 0, -1], to: [0, 0, 1] },
      'hard',
    );
    expect(parallel.positions).toEqual(before);
    expect(parallel.bonds).toEqual(deep().bonds);
  });

  it('parts unbonded matter that touches across the blade and leaves a wide gap', () => {
    const touch = deep();
    touch.bonds.fill(0);
    touch.radius = 0.05;
    for (let i = 0; i < 15; i++) {
      touch.positions[i * 6] = -0.03;
      touch.positions[i * 6 + 3] = 0.03;
    }
    const far = touch.positions.slice(30 * 3, 32 * 3);
    applySculptTool(touch, { ...deepKnife, radius: 0.4 }, 'gentle');
    expect(touch.positions[0]!).toBeLessThan(-0.03);
    expect(touch.positions[3]!).toBeGreaterThan(0.03);
    expect(touch.positions.slice(30 * 3, 32 * 3)).toEqual(far);
    expect(touch.materials).toEqual(deep().materials);
    const wide = deep();
    wide.bonds = [];
    for (let i = 0; i < 32; i++) wide.positions[i * 3] = i < 16 ? -0.45 : 0.45;
    const still = wide.positions.slice();
    applySculptTool(wide, { ...deepKnife, radius: 0.7 }, 'extreme');
    expect(wide.positions).toEqual(still);
  });

  it('does not treat distant unbonded faces as contact', () => {
    const loose = (
      pairs: ReadonlyArray<readonly [number, number, number]>,
    ): SculptSnapshot => {
      const body = deep();
      body.bonds = [];
      body.radius = 0.05;
      for (let i = 0; i < 32; i++) {
        body.positions[i * 3] = 2;
        body.positions[i * 3 + 1] = 0;
        body.positions[i * 3 + 2] = 0;
      }
      pairs.forEach(([x, y, z], index) => {
        body.positions[index * 3] = x;
        body.positions[index * 3 + 1] = y;
        body.positions[index * 3 + 2] = z;
      });
      return body;
    };
    const same = (body: SculptSnapshot, tool: SculptTool): void => {
      const before = structuredClone(body);
      applySculptTool(body, tool, 'hard');
      expect(body).toEqual(before);
    };
    same(
      loose([
        [-0.02, 0, -2],
        [0.02, 0, 2],
      ]),
      { ...deepKnife, radius: 0.4 },
    );
    same(
      loose([
        [-0.02, -0.9, 0],
        [0.02, 0.9, 0],
      ]),
      { ...deepKnife, radius: 0.4 },
    );
    const near = loose([
      [-0.02, 0, 0],
      [0.02, 0, 0],
    ]);
    applySculptTool(near, { ...deepKnife, radius: 0.4 }, 'gentle');
    expect(near.positions[0]!).toBeLessThan(-0.02);
    expect(near.positions[3]!).toBeGreaterThan(0.02);
    const onPlane = loose([
      [0, 0, 0],
      [-0.02, 0, 0],
    ]);
    applySculptTool(onPlane, { ...deepKnife, radius: 0.4 }, 'gentle');
    expect(onPlane.positions[0]!).toBeGreaterThan(0);
    expect(onPlane.positions[3]!).toBeLessThan(-0.02);
    const span: SculptTool = {
      kind: 'knife',
      from: [0, -8, 0],
      to: [0, 8, 0],
      normal: [0, 0, 1],
      radius: 0.4,
    };
    const ended = loose([
      [-0.02, 2, 0],
      [0.02, 2, 0],
      [-0.02, 2.4, 0],
      [0.02, 2.4, 0],
    ]);
    const past = ended.positions.slice(6, 12);
    applySculptTool(ended, { ...span, to: [0, 2, 0] }, 'hard');
    expect(ended.positions[0]!).toBeLessThan(-0.02);
    expect(ended.positions[3]!).toBeGreaterThan(0.02);
    expect(ended.positions.slice(6, 12)).toEqual(past);
  });
});

describe('frost over many ice particles', () => {
  it('rebonds through one lookup, never duplicating a pair', () => {
    const ice = block(2, 0.4);
    for (let k = 3; k < ice.bonds.length; k += 8) ice.bonds[k] = 0;
    applySculptTool(
      ice,
      { kind: 'frost', point: [0, -1, 0], direction: [0, 1, 0], radius: 1 },
      'hard',
    );
    const pairs = new Set<string>();
    for (let k = 0; k < ice.bonds.length; k += 4) {
      const a = ice.bonds[k]!;
      const b = ice.bonds[k + 1]!;
      const key = String(Math.min(a, b)) + ':' + String(Math.max(a, b));
      expect(pairs.has(key)).toBe(false);
      pairs.add(key);
    }
    // Every nearby solid pair within two radii is bonded again.
    const p = ice.positions;
    let open = 0;
    for (let k = 0; k < ice.bonds.length; k += 4) {
      const a = ice.bonds[k]!;
      const b = ice.bonds[k + 1]!;
      const d = Math.hypot(
        p[a * 3]! - p[b * 3]!,
        p[a * 3 + 1]! - p[b * 3 + 1]!,
        p[a * 3 + 2]! - p[b * 3 + 2]!,
      );
      if (d <= ice.radius * 2 && ice.bonds[k + 3] === 0) open += 1;
    }
    expect(open).toBe(0);
  });

  it('adds new bonds the next request can still read', () => {
    const ice = block(2, 0.4);
    // Drop every fifth bond outright, so frost has to create them anew.
    const kept: number[] = [];
    for (let k = 0; k < ice.bonds.length; k += 4)
      if ((k / 4) % 5 !== 0) kept.push(...ice.bonds.slice(k, k + 4));
    const before = kept.length;
    ice.bonds = kept;
    applySculptTool(
      ice,
      { kind: 'frost', point: [0, -1, 0], direction: [0, 1, 0], radius: 1 },
      'hard',
    );
    expect(ice.bonds.length).toBeGreaterThan(before);
    // parseSculpture refuses a pair stored (higher, lower): it must accept this.
    expect(parseSculpture(ice)).toBeDefined();
  });
});

/** Which bond-connected piece each particle is in, by intact bonds. */
function piecesIn(s: SculptSnapshot): number[] {
  const parent = s.materials.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  for (let k = 0; k < s.bonds.length; k += 4)
    if (s.bonds[k + 3] === 1) {
      const a = find(s.bonds[k]!);
      const b = find(s.bonds[k + 1]!);
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    }
  return parent.map((_, i) => find(i));
}

/** The particles of the largest piece. */
function body(s: SculptSnapshot): number[] {
  const pieces = piecesIn(s);
  const sizes = new Map<number, number>();
  for (const id of pieces) sizes.set(id, (sizes.get(id) ?? 0) + 1);
  const biggest = [...sizes].sort((a, b) => b[1] - a[1])[0]![0];
  return pieces.flatMap((id, i) => (id === biggest ? [i] : []));
}

/** The nearest pair with one particle from each group. */
function nearest(
  s: SculptSnapshot,
  a: readonly number[],
  b: readonly number[],
): number {
  const p = s.positions;
  let best = Infinity;
  for (const i of a)
    for (const j of b)
      best = Math.min(
        best,
        Math.hypot(
          p[i * 3]! - p[j * 3]!,
          p[i * 3 + 1]! - p[j * 3 + 1]!,
          p[i * 3 + 2]! - p[j * 3 + 2]!,
        ),
      );
  return best;
}

/** The centre of a group's bounds. */
function centreOf(s: SculptSnapshot, group: readonly number[]): Vec3 {
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const i of group)
    for (let axis = 0; axis < 3; axis++) {
      lo[axis] = Math.min(lo[axis]!, s.positions[i * 3 + axis]!);
      hi[axis] = Math.max(hi[axis]!, s.positions[i * 3 + axis]!);
    }
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
}

/** A screen-height stroke straight down through x = `x`, seen from the front. */
const fullStroke = (x: number): Extract<SculptTool, { kind: 'knife' }> => ({
  kind: 'knife',
  from: [x, -3, 0],
  to: [x, 3, 0],
  normal: [0, 0, 1],
  radius: 0.3,
});

describe('a full knife pass through slime', () => {
  const slime = (): SculptSnapshot => createMaterialSculpture('slime');

  it('cuts the body in two pieces that stand clearly apart', () => {
    const s = slime();
    const whole = body(s);
    const [x] = centreOf(s, whole);
    const thermal = [s.temperatures.slice(), s.fired.slice()];
    applySculptTool(s, fullStroke(x), 'hard');
    const pieces = piecesIn(s);
    const left = whole.filter((i) => pieces[i] === pieces[whole[0]!]);
    const parts = new Set(whole.map((i) => pieces[i]));
    // The one body is now separate pieces, each a real share of the slime.
    expect(parts.size).toBeGreaterThanOrEqual(2);
    const sizes = [...parts].map(
      (id) => whole.filter((i) => pieces[i] === id).length,
    );
    sizes.sort((a, b) => b - a);
    expect(sizes[1]!).toBeGreaterThan(whole.length * 0.2);
    // No bond joins the two largest, and they are apart by the clearance.
    const [first, second] = [...parts]
      .map((id) => whole.filter((i) => pieces[i] === id))
      .sort((a, b) => b.length - a.length);
    expect(nearest(s, first!, second!)).toBeGreaterThan(s.radius * 4.4);
    expect(left.length).toBeGreaterThan(0);
    expect(s.materials.every((m) => m === 0)).toBe(true);
    expect([s.temperatures, s.fired]).toEqual(thermal);
    expect(parseSculpture(s)).toBeDefined();
  });

  it('keeps each piece whole and rigid: its own bonds and shape unchanged', () => {
    const s = slime();
    const start = s.positions.slice();
    const [x] = centreOf(s, body(s));
    applySculptTool(s, fullStroke(x), 'hard');
    const pieces = piecesIn(s);
    // Within a piece every particle moved by the same amount.
    const moved = new Map<number, Vec3>();
    for (let i = 0; i < s.materials.length; i++) {
      const d: Vec3 = [
        s.positions[i * 3]! - start[i * 3]!,
        s.positions[i * 3 + 1]! - start[i * 3 + 1]!,
        s.positions[i * 3 + 2]! - start[i * 3 + 2]!,
      ];
      const first = moved.get(pieces[i]!);
      if (!first) moved.set(pieces[i]!, d);
      else
        for (let axis = 0; axis < 3; axis++)
          expect(d[axis]).toBeCloseTo(first[axis]!, 9);
    }
  });

  it('stays in two pieces under the solver', () => {
    const s = slime();
    const whole = body(s);
    const [x] = centreOf(s, whole);
    applySculptTool(s, fullStroke(x), 'hard');
    const pieces = piecesIn(s);
    const groups = [...new Set(whole.map((i) => pieces[i]))]
      .map((id) => whole.filter((i) => pieces[i] === id))
      .sort((a, b) => b.length - a.length);
    const solver = new PhysicalSculpture(s);
    for (let t = 0; t < 90; t++) solver.step(1 / 60);
    const after = solver.state;
    // No bond has re-joined the halves, and they have not flowed together.
    const label = new Map<number, number>();
    groups[0]!.forEach((i) => label.set(i, 0));
    groups[1]!.forEach((i) => label.set(i, 1));
    for (let k = 0; k < after.bonds.length; k += 4) {
      if (after.bonds[k + 3] !== 1) continue;
      const a = label.get(after.bonds[k]!);
      const b = label.get(after.bonds[k + 1]!);
      if (a !== undefined && b !== undefined) expect(a).toBe(b);
    }
    expect(nearest(after, groups[0]!, groups[1]!)).toBeGreaterThan(
      after.radius * 1.76,
    );
  });

  it('cuts a saved slime that has been moved, and leaves an unrelated fragment alone', () => {
    const base = slime();
    const count = base.materials.length;
    const shift: Vec3 = [0.45, 0.2, -0.6];
    const positions = base.positions.map((v, i) => v + shift[i % 3]!);
    positions.push(-2.3, 1.8, 1.2, -2.22, 1.8, 1.2);
    const s = parseSculpture({
      ...base,
      positions,
      velocities: [...base.velocities, 0, 0, 0, 0, 0, 0],
      materials: [...base.materials, 1, 1],
      temperatures: [...base.temperatures, 0.4, 0.4],
      fired: [...base.fired, 0, 0],
      bonds: [...base.bonds, count, count + 1, 0.08, 1],
    })!;
    const fragment = s.positions.slice(count * 3);
    const whole = body(s);
    const [x] = centreOf(s, whole);
    applySculptTool(s, fullStroke(x), 'hard');
    const pieces = piecesIn(s);
    expect(new Set(whole.map((i) => pieces[i])).size).toBeGreaterThanOrEqual(2);
    expect(s.positions.slice(count * 3)).toEqual(fragment);
    expect(s.bonds[s.bonds.length - 1]).toBe(1);
    expect(s.materials.slice(count)).toEqual([1, 1]);
  });

  it('parts an already broken but touching slime into its pieces', () => {
    const s = slime();
    const whole = body(s);
    const [x] = centreOf(s, whole);
    // Opened earlier but never parted: the halves still touch.
    for (let k = 0; k < s.bonds.length; k += 4) {
      const a = s.positions[s.bonds[k]! * 3]! - x;
      const b = s.positions[s.bonds[k + 1]! * 3]! - x;
      if (a >= 0 !== b >= 0) s.bonds[k + 3] = 0;
    }
    const halves = [
      whole.filter((i) => s.positions[i * 3]! >= x),
      whole.filter((i) => s.positions[i * 3]! < x),
    ];
    expect(nearest(s, halves[0]!, halves[1]!)).toBeLessThan(s.radius * 1.76);
    applySculptTool(s, fullStroke(x), 'hard');
    expect(nearest(s, halves[0]!, halves[1]!)).toBeGreaterThan(s.radius * 4.4);
  });

  it('a stroke through only the top of the body leaves a groove, not two pieces', () => {
    const s = slime();
    const whole = body(s);
    const [x, y] = centreOf(s, whole);
    const start = s.positions.slice();
    let top = -Infinity;
    for (const i of whole) top = Math.max(top, s.positions[i * 3 + 1]!);
    const groove: Extract<SculptTool, { kind: 'knife' }> = {
      ...fullStroke(x),
      from: [x, top - (top - y) * 0.5, 0],
      to: [x, top + 1, 0],
    };
    applySculptTool(s, groove, 'hard');
    // Still one body, and everything well below the stroke is where it was.
    const pieces = piecesIn(s);
    const ids = new Set(whole.map((i) => pieces[i]));
    expect(ids.size).toBe(1);
    expect(s.positions).not.toEqual(start);
    const low = groove.from[1] - 0.3 - s.radius * 5;
    for (const i of whole)
      if (start[i * 3 + 1]! < low)
        expect(s.positions.slice(i * 3, i * 3 + 3)).toEqual(
          start.slice(i * 3, i * 3 + 3),
        );
  });
});

describe('a full cut beside the walls and floor', () => {
  /** The slime seed moved so its extreme along `axis` sits `gap` inside the bound. */
  function against(axis: 0 | 1, gap: number): SculptSnapshot {
    const s = createMaterialSculpture('slime');
    let lo = Infinity;
    for (let i = axis; i < s.positions.length; i += 3)
      lo = Math.min(lo, s.positions[i]!);
    const bound = axis === 1 ? -1.25 + s.radius * 0.7 : -2.55;
    for (let i = axis; i < s.positions.length; i += 3)
      s.positions[i] = s.positions[i]! + (bound + gap - lo);
    return s;
  }

  /** The two largest pieces of the main body, and each one's single displacement. */
  function parted(s: SculptSnapshot, start: readonly number[]) {
    const pieces = piecesIn(s);
    const sizes = new Map<number, number>();
    for (const id of pieces) sizes.set(id, (sizes.get(id) ?? 0) + 1);
    const [a, b] = [...sizes].sort((x, y) => y[1] - x[1]);
    const groups = [a![0], b![0]].map((id) =>
      pieces.flatMap((p, i) => (p === id ? [i] : [])),
    );
    const shifts = groups.map((group) => {
      const first = group[0]!;
      const d: Vec3 = [0, 1, 2].map(
        (axis) => s.positions[first * 3 + axis]! - start[first * 3 + axis]!,
      ) as Vec3;
      // Rigid: every member moved by exactly this vector.
      for (const i of group)
        for (let axis = 0; axis < 3; axis++)
          expect(s.positions[i * 3 + axis]! - start[i * 3 + axis]!).toBeCloseTo(
            d[axis]!,
            9,
          );
      return d;
    });
    return { groups, shifts };
  }

  const inRoom = (s: SculptSnapshot): void => {
    for (let i = 0; i < s.positions.length; i += 3) {
      expect(Math.abs(s.positions[i]!)).toBeLessThanOrEqual(2.55 + 1e-9);
      expect(Math.abs(s.positions[i + 2]!)).toBeLessThanOrEqual(2.55 + 1e-9);
      expect(s.positions[i + 1]!).toBeGreaterThanOrEqual(
        -1.25 + s.radius * 0.7 - 1e-9,
      );
    }
  };

  it('against the left wall, the free side takes the whole separation', () => {
    const s = against(0, 0.02);
    const start = s.positions.slice();
    const [x] = centreOf(s, body(s));
    applySculptTool(s, fullStroke(x), 'hard');
    const { groups, shifts } = parted(s, start);
    // The piece by the wall can move at most its 0.02; the other moves right.
    const byWall = shifts.find((d) => d[0] <= 0)!;
    const free = shifts.find((d) => d[0] > 0)!;
    expect(-byWall[0]).toBeLessThanOrEqual(0.02 + 1e-9);
    expect(free[0]).toBeGreaterThan(0);
    expect(nearest(s, groups[0]!, groups[1]!)).toBeGreaterThan(
      s.radius * 4.5 - 1e-6,
    );
    inRoom(s);
  });

  it('on the floor, a horizontal cut lifts the top piece the whole way', () => {
    const s = against(1, 0);
    const start = s.positions.slice();
    const [x, y] = centreOf(s, body(s));
    applySculptTool(
      s,
      {
        kind: 'knife',
        from: [x - 3, y, 0],
        to: [x + 3, y, 0],
        normal: [0, 0, 1],
        radius: 0.3,
      },
      'hard',
    );
    const { groups, shifts } = parted(s, start);
    const bottom = shifts.find((d) => d[1] <= 0)!;
    expect(bottom[1]).toBeCloseTo(0, 9);
    expect(shifts.some((d) => d[1] > 0)).toBe(true);
    expect(nearest(s, groups[0]!, groups[1]!)).toBeGreaterThan(
      s.radius * 4.5 - 1e-6,
    );
    inRoom(s);
  });

  it('with no room either side, opens the widest gap the room allows, without bending a piece', () => {
    // A bonded row from wall to wall, a hair inside each.
    const count = 32;
    const positions: number[] = [];
    const bonds: number[] = [];
    const step = 5.08 / (count - 1);
    for (let i = 0; i < count; i++) positions.push(-2.54 + i * step, 0, 0);
    for (let i = 0; i < count - 1; i++) bonds.push(i, i + 1, step, 1);
    const s = parseSculpture({
      version: 1,
      positions,
      velocities: new Array<number>(count * 3).fill(0),
      materials: new Array<number>(count).fill(0),
      temperatures: new Array<number>(count).fill(0.4),
      fired: new Array<number>(count).fill(0),
      bonds,
      radius: 0.1,
    })!;
    const start = s.positions.slice();
    applySculptTool(s, fullStroke(step * 0.5 - 2.54 + 15 * step), 'hard');
    const { groups } = parted(s, start);
    // Each half moved its 0.01 to the wall and no more: the gap is the row's
    // own spacing plus the two hairs, less than the 4.5 r it would want.
    const gap = nearest(s, groups[0]!, groups[1]!);
    expect(gap).toBeCloseTo(step + 0.02, 9);
    expect(gap).toBeLessThan(s.radius * 4.5);
    inRoom(s);
  });
});

describe('a full cut in the corner of floor and wall', () => {
  /**
   * Slime settled into a corner: on the floor, against the +z wall and the
   * +x wall. A vertical screen cut there has a normal that drives one piece
   * into the +x wall and the other into the +z wall: pinned both ways.
   */
  function cornered(): SculptSnapshot {
    const s = createMaterialSculpture('slime');
    let low = Infinity;
    let back = -Infinity;
    let right = -Infinity;
    for (let i = 0; i < s.positions.length; i += 3) {
      right = Math.max(right, s.positions[i]!);
      low = Math.min(low, s.positions[i + 1]!);
      back = Math.max(back, s.positions[i + 2]!);
    }
    for (let i = 0; i < s.positions.length; i += 3) {
      s.positions[i] = s.positions[i]! + (2.55 - 0.005 - right);
      s.positions[i + 1] = s.positions[i + 1]! + (-1.25 + s.radius * 0.7 - low);
      s.positions[i + 2] = s.positions[i + 2]! + (2.55 - 0.005 - back);
    }
    return s;
  }
  const camera = { yaw: 0.35, pitch: 0.23, distance: 6.4, targetY: -0.5 };
  const view = { left: 0, top: 0, width: 1540, height: 860 };

  /** How far a group can travel along u before a member leaves the room. */
  const room = (
    s: SculptSnapshot,
    group: readonly number[],
    u: Vec3,
  ): number => {
    let best = Infinity;
    for (const i of group)
      for (let axis = 0; axis < 3; axis++) {
        const d = u[axis]!;
        if (Math.abs(d) < 1e-12) continue;
        const p = s.positions[i * 3 + axis]!;
        const lo = axis === 1 ? -1.25 + s.radius * 0.7 : -2.55;
        best = Math.min(best, d > 0 ? (2.55 - p) / d : (lo - p) / d);
      }
    return Math.max(0, best);
  };

  it('parts the slime as two rigid pieces where the exact normal is pinned both ways', () => {
    const s = cornered();
    const start = s.positions.slice();
    // Down through where the body's centre is drawn, the whole view height.
    const { eye, forward, right, up } = cameraBasis(camera);
    const [cx, cy, cz] = centreOf(s, body(s));
    const rel: Vec3 = [cx - eye[0], cy - eye[1], cz - eye[2]];
    const ahead =
      rel[0] * forward[0] + rel[1] * forward[1] + rel[2] * forward[2];
    const sx =
      ((rel[0] * right[0] + rel[1] * right[1] + rel[2] * right[2]) /
        (ahead * 0.4142 * (view.width / view.height)) +
        1) *
      (view.width / 2);
    const tool = projectCutStroke(
      s,
      camera,
      view,
      { x: sx, y: 10 },
      { x: sx, y: 850 },
    );
    void up;
    expect(tool?.kind).toBe('knife');
    const knife = tool as Extract<SculptTool, { kind: 'knife' }>;
    // The exact cut normal, as sculpt-tools builds it: not horizontal.
    const view3 = knife.normal;
    const stroke: Vec3 = [
      knife.to[0] - knife.from[0],
      knife.to[1] - knife.from[1],
      knife.to[2] - knife.from[2],
    ];
    const along =
      stroke[0] * view3[0] + stroke[1] * view3[1] + stroke[2] * view3[2];
    const across: Vec3 = [
      stroke[0] - view3[0] * along,
      stroke[1] - view3[1] * along,
      stroke[2] - view3[2] * along,
    ];
    const c: Vec3 = [
      across[1] * view3[2] - across[2] * view3[1],
      across[2] * view3[0] - across[0] * view3[2],
      across[0] * view3[1] - across[1] * view3[0],
    ];
    const len = Math.hypot(...c);
    const n: Vec3 = [c[0] / len, c[1] / len, c[2] / len];
    // Horizontal for a vertical screen stroke, but oblique to both walls.
    expect(Math.abs(n[0])).toBeGreaterThan(0.2);
    expect(Math.abs(n[2])).toBeGreaterThan(0.1);
    applySculptTool(s, knife, 'hard');
    const pieces = piecesIn(s);
    const sizes = new Map<number, number>();
    for (const id of pieces) sizes.set(id, (sizes.get(id) ?? 0) + 1);
    const [a, b] = [...sizes].sort((x, y) => y[1] - x[1]);
    expect(b![1]).toBeGreaterThan(s.materials.length * 0.15);
    const groups = [a![0], b![0]].map((id) =>
      pieces.flatMap((p, i) => (p === id ? [i] : [])),
    );
    // Along the exact normal, from where they started, both pieces were
    // pinned: together they could not have opened the clearance.
    const before = { ...s, positions: start };
    const sideOf = (i: number): number =>
      (start[i * 3]! - knife.from[0]) * n[0] +
      (start[i * 3 + 1]! - knife.from[1]) * n[1] +
      (start[i * 3 + 2]! - knife.from[2]) * n[2];
    const [pos, neg] =
      sideOf(groups[0]![0]!) >= 0
        ? [groups[0]!, groups[1]!]
        : [groups[1]!, groups[0]!];
    const pinned =
      room(before, pos, n) + room(before, neg, [-n[0], -n[1], -n[2]]);
    expect(pinned).toBeLessThan(s.radius * 4.5);
    // Each piece moved as one rigid whole, inside the room.
    for (const group of groups) {
      const first = group[0]!;
      for (const i of group)
        for (let axis = 0; axis < 3; axis++)
          expect(s.positions[i * 3 + axis]! - start[i * 3 + axis]!).toBeCloseTo(
            s.positions[first * 3 + axis]! - start[first * 3 + axis]!,
            9,
          );
    }
    for (let i = 0; i < s.positions.length; i += 3) {
      expect(Math.abs(s.positions[i]!)).toBeLessThanOrEqual(2.55 + 1e-9);
      expect(Math.abs(s.positions[i + 2]!)).toBeLessThanOrEqual(2.55 + 1e-9);
      expect(s.positions[i + 1]!).toBeGreaterThanOrEqual(
        -1.25 + s.radius * 0.7 - 1e-9,
      );
    }
    // And they now stand clearly apart.
    expect(nearest(s, groups[0]!, groups[1]!)).toBeGreaterThan(s.radius * 4.5);
    expect(parseSculpture(s)).toBeDefined();
  });
});
