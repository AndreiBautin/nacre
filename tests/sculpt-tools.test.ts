import { describe, expect, it, vi } from 'vitest';

import {
  parseSculpture,
  type SculptSnapshot,
} from '../src/core/physical-sculpture';
import {
  applySculptTool,
  parseSculptTool,
  type SculptTool,
} from '../src/core/sculpt-tools';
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
    expect(sculpture.positions).toEqual(row().positions);
    expect(sculpture.materials).toEqual(row().materials);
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
