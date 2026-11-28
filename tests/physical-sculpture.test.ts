import { expect, test } from 'vitest';
import {
  createMixedSculpture,
  parseSculpture,
  PhysicalSculpture,
  testSculpture,
} from '../src/core/physical-sculpture';
import { handleSculptRequest, MAX_REQUEST_BYTES } from '../src/server/worker';

const intact = (bonds: readonly number[]): number =>
  bonds.filter((value, index) => index % 4 === 3 && value === 1).length;
test('the complete mixed demo is bounded, reproducible, independently owned and valid', () => {
  const source = createMixedSculpture();
  expect(new Set(source.materials)).toEqual(new Set([0, 1, 2]));
  expect(source.materials.length).toBeLessThanOrEqual(1600);
  expect(source.bonds.length / 4).toBeLessThanOrEqual(24000);
  expect(source).toEqual(createMixedSculpture());
  const copy = parseSculpture(source)!;
  expect(copy).toEqual(source);
  copy.positions[0] = 2;
  expect(source.positions[0]).not.toBe(2);
});
test('malformed coordinates, topology, size and duplicate bonds are rejected', () => {
  const s = createMixedSculpture();
  for (const input of [
    null,
    [],
    { ...s, version: 2 },
    { ...s, positions: [NaN, ...s.positions.slice(1)] },
    { ...s, velocities: [] },
    { ...s, materials: new Array(1601).fill(0) },
    { ...s, bonds: [0, 9999, 0.1, 1] },
    { ...s, bonds: [...s.bonds, ...s.bonds.slice(0, 4)] },
    { ...s, radius: Infinity },
  ])
    expect(parseSculpture(input)).toBeUndefined();
});
test('gravity, sculpting and release move real state while GPU views stay stable', () => {
  const s = createMixedSculpture();
  const engine = new PhysicalSculpture(s);
  const buffer = engine.frame.positions;
  const original = [...s.positions];
  engine.step(1 / 60);
  expect(s.positions).not.toEqual(original);
  const point = s.positions.slice(0, 3) as [number, number, number];
  engine.step(1 / 60, {
    point,
    delta: [0, 0, 0],
    radius: 0.65,
    strength: 1,
    mode: 'primary',
    phase: 'start',
  });
  engine.step(1 / 60, {
    point: [point[0], point[1] + 0.3, point[2]],
    delta: [0, 0.3, 0],
    radius: 0.65,
    strength: 1,
    mode: 'primary',
    phase: 'move',
  });
  engine.release();
  expect(engine.frame.positions).toBe(buffer);
  expect([...buffer]).toEqual(s.positions.map(Math.fround));
  expect(parseSculpture(s)).toBeDefined();
});
test('slicing preserves matter and actual damage survives a JSON round trip', () => {
  const s = createMixedSculpture();
  const before = intact(s.bonds);
  const count = s.materials.length;
  testSculpture(s, 'slice', 'hard');
  expect(intact(s.bonds)).toBeLessThan(before);
  expect(s.materials.length).toBe(count);
  expect(parseSculpture(JSON.parse(JSON.stringify(s)))).toEqual(s);
});
test('heat melts ice bonds, firing is irreversible, and refreezing changes stiffness without deleting matter', () => {
  const s = createMixedSculpture();
  const before = intact(s.bonds);
  testSculpture(s, 'heat', 'extreme');
  expect(intact(s.bonds)).toBeLessThan(before);
  expect(s.fired.some(Boolean)).toBe(true);
  const fired = [...s.fired];
  const meltedBonds = intact(s.bonds);
  testSculpture(s, 'freeze', 'extreme');
  expect(intact(s.bonds)).toBeGreaterThan(meltedBonds);
  expect(s.fired).toEqual(fired);
  expect(s.temperatures.every((t) => t < 0.65)).toBe(true);
  expect(parseSculpture(s)).toBeDefined();
});
test('launch/crush/long-frame integration remains finite and bounded, never adds particles', () => {
  const s = createMixedSculpture();
  const count = s.materials.length;
  const engine = new PhysicalSculpture(s);
  testSculpture(s, 'launch', 'extreme');
  for (let i = 0; i < 30; i++) engine.step(1 / 30);
  testSculpture(s, 'crush', 'extreme');
  engine.step(999);
  engine.step(NaN);
  expect(s.materials.length).toBe(count);
  expect(parseSculpture(s)).toBeDefined();
}, 10000);

const post = (body: unknown, headers = {}): Request =>
  new Request('https://nacre.test/api/sculpt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
test('server performs the destructive action and preserves the caller snapshot', async () => {
  const sculpture = createMixedSculpture();
  const before = intact(sculpture.bonds);
  const response = await handleSculptRequest(
    post({ sculpture, action: 'slice', preset: 'hard' }),
  );
  expect(response.status).toBe(200);
  const data = (await response.json()) as { sculpture: unknown };
  const result = parseSculpture(data.sculpture)!;
  expect(intact(result.bonds)).toBeLessThan(before);
  expect(intact(sculpture.bonds)).toBe(before);
  expect(result.materials.length).toBe(sculpture.materials.length);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
});
test('API rejects wrong origins, methods, media, unknown actions and actual oversized streams', async () => {
  expect(
    (await handleSculptRequest(new Request('https://nacre.test/api/health')))
      .status,
  ).toBe(200);
  expect(
    (await handleSculptRequest(new Request('https://nacre.test/api/sculpt')))
      .status,
  ).toBe(405);
  expect(
    (await handleSculptRequest(post({}, { Origin: 'https://evil.test' })))
      .status,
  ).toBe(403);
  expect(
    (await handleSculptRequest(post({}, { 'Content-Type': 'text/plain' })))
      .status,
  ).toBe(415);
  expect(
    (
      await handleSculptRequest(
        post({
          sculpture: createMixedSculpture(),
          action: 'explode',
          preset: 'hard',
        }),
      )
    ).status,
  ).toBe(400);
  const oversized = new Request('https://nacre.test/api/sculpt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: ' '.repeat(MAX_REQUEST_BYTES + 1),
  });
  expect((await handleSculptRequest(oversized)).status).toBe(413);
});
