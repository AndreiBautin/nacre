import { expect, test } from 'vitest';
import {
  History,
  parseProject,
  PRESETS,
  MATERIALS,
  safeDt,
  validateSnapshot,
  type Snapshot,
} from '../src/core/project';
import { createPreset } from '../src/core/presets';
import {
  cameraBasis,
  dot,
  pointerRay,
  pointOnPlane,
  pickParticle,
} from '../src/core/camera';
import {
  BrowserStore,
  MemoryStore,
  deleteProject,
} from '../src/platform/storage';
import { IDBFactory } from 'fake-indexeddb';

test('an explicit material-stage look target shifts the eye without changing its viewing basis', () => {
  const camera = { yaw: 0.35, pitch: 0.23, distance: 6.4 };
  const original = cameraBasis(camera);
  const shifted = cameraBasis({ ...camera, targetY: -0.5 });
  expect(shifted.forward).toEqual(original.forward);
  expect(shifted.right).toEqual(original.right);
  expect(shifted.up).toEqual(original.up);
  expect(shifted.eye).toEqual([
    original.eye[0],
    original.eye[1] - 0.5,
    original.eye[2],
  ]);
  const ray = pointerRay({ ...camera, targetY: -0.5 }, 0, 0, 1);
  expect(ray.origin[0] + ray.direction[0] * camera.distance).toBeCloseTo(0);
  expect(ray.origin[1] + ray.direction[1] * camera.distance).toBeCloseTo(-0.5);
  expect(ray.origin[2] + ray.direction[2] * camera.distance).toBeCloseTo(0);
});

import {
  createSculptureConcept,
  SCULPTURE_CONCEPTS,
} from '../src/core/sculptures';

const project = (): Snapshot => ({
  version: 1,
  id: 'test-art',
  name: 'A held moment',
  updatedAt: 123,
  preset: 'orbital',
  material: 'gold',
  gravity: true,
  camera: { yaw: 0.3, pitch: 0.4, distance: 6 },
  light: 1.2,
  particles: [0.1, 0.2, 0.3, 1, 0, 0, 0, 0, 0.3, 0.2, 0.3, 0, 0.01, 0, 0, 0],
});
test.each(MATERIALS)(
  'material %s round trips without changing editable state',
  (material) => {
    const snapshot = { ...project(), material };
    expect(parseProject(JSON.stringify(snapshot))).toEqual(snapshot);
  },
);
test('backup round trips every editable setting including pinned positions', () => {
  const p = project();
  expect(parseProject(JSON.stringify(p))).toEqual(p);
  const restored = validateSnapshot(p);
  restored.particles[0] = 2;
  expect(p.particles[0]).toBe(0.1);
});
function nextFloat32Away(value: number): number {
  const bits = new Uint32Array(new Float32Array([value]).buffer);
  bits[0] = (bits[0] ?? 0) + 1;
  return new Float32Array(bits.buffer)[0]!;
}
test('float32 workspace edges round-trip and the next float stays outside', () => {
  const edge = Math.fround(2.9);
  const between = (2.9 + edge) / 2;
  const particles = [between, -edge, 2.9, 1, -0, 0, 0, Math.fround(0.15)];
  const snapshot = { ...project(), particles };
  const restored = validateSnapshot(snapshot);
  expect(restored.particles[0]).toBe(between);
  expect(restored.particles[1]).toBe(-edge);
  expect(restored.particles[2]).toBe(2.9);
  expect(restored.particles[3]).toBe(1);
  expect(Object.is(restored.particles[4], -0)).toBe(true);
  expect(
    parseProject(
      JSON.stringify({
        ...snapshot,
        particles: [edge, -2.9, -edge, 1, 0, 0, 0, 0],
      }),
    ).particles,
  ).toEqual([edge, -2.9, -edge, 1, 0, 0, 0, 0]);
  expect(snapshot.particles[0]).toBe(between);
  expect(() =>
    validateSnapshot({
      ...project(),
      particles: [nextFloat32Away(edge), 0, 0, 0, 0, 0, 0, 0],
    }),
  ).toThrow('outside the workspace');
  expect(() =>
    validateSnapshot({
      ...project(),
      particles: [0, nextFloat32Away(-edge), 0, 1, 0, 0, 0, 0],
    }),
  ).toThrow('outside the workspace');
  expect(() =>
    validateSnapshot({
      ...project(),
      particles: [0, 0, edge + 1e-9, 0, 0, 0, 0, 0],
    }),
  ).toThrow('outside the workspace');
});
test.each([
  { version: 2 },
  { material: 'unknown' },
  { gravity: 'false' },
  { particles: [0, 0, 0, 0] },
  { particles: [0, 0, 0, 0.5, 0, 0, 0, 0] },
  { particles: [3, 0, 0, 0, 0, 0, 0, 0] },
  { particles: [0, 0, NaN, 0, 0, 0, 0, 0] },
  { particles: [0, 0, Infinity, 0, 0, 0, 0, 0] },
  { particles: Array(4097 * 8).fill(0) },
  { camera: { yaw: 0, pitch: 0, distance: 0 } },
  { thumbnail: 'data:image/svg+xml,<svg onload="alert(1)" />' },
])(
  'untrusted project data is rejected without mutating the open project: %j',
  (patch) => {
    const current = project();
    const before = structuredClone(current);
    expect(() => validateSnapshot({ ...current, ...patch })).toThrow();
    expect(current).toEqual(before);
  },
);
test('oversized and malformed files fail before opening', () => {
  expect(() => parseProject(' '.repeat(2_000_001))).toThrow('too large');
  expect(() => parseProject('{broken')).toThrow('not a valid sculpture backup');
});
test.each(PRESETS)(
  '%s is deterministic, valid, and honors the particle budget',
  (preset) => {
    const data = createPreset(preset, 512);
    expect(data).toEqual(createPreset(preset, 512));
    expect(data.length / 8).toBeGreaterThan(100);
    expect(data.length / 8).toBeLessThanOrEqual(512);
    expect(() =>
      validateSnapshot({ ...project(), preset, particles: Array.from(data) }),
    ).not.toThrow();
  },
);
test('lower particle budgets preserve the complete height instead of truncating the top', () => {
  const p = createPreset('ribbon', 256);
  const y = Array.from({ length: p.length / 8 }, (_, i) => p[i * 8 + 1]!);
  expect(Math.min(...y)).toBeLessThan(-0.8);
  expect(Math.max(...y)).toBeGreaterThan(0.8);
});
test.each(SCULPTURE_CONCEPTS)(
  '%s remains editable, finite, bounded, and serializable',
  (concept) => {
    const p = createSculptureConcept(concept, 4096);
    expect(p.length / 8).toBeGreaterThan(1000);
    expect(p.length / 8).toBeLessThanOrEqual(4096);
    expect(() =>
      validateSnapshot({
        ...project(),
        preset: concept,
        particles: Array.from(p),
      }),
    ).not.toThrow();
  },
);
test('camera picking and drag planes agree at rotated viewpoints', () => {
  const camera = { yaw: 1.3, pitch: 0.5, distance: 6 };
  const b = cameraBasis(camera);
  const ray = pointerRay(camera, 0, 0, 1.7);
  expect(dot(b.forward, b.right)).toBeCloseTo(0);
  expect(dot(b.forward, b.up)).toBeCloseTo(0);
  expect(
    pointOnPlane(ray.origin, ray.direction, [0, 0, 0], b.forward).every(
      (v) => Math.abs(v) < 1e-10,
    ),
  ).toBe(true);
  expect(
    pickParticle(
      new Float32Array([0, 0, 0, 0, 0, 0, 0, 0]),
      ray.origin,
      ray.direction,
    ),
  ).toBeDefined();
});
test('history branches discard stale redo and evict old snapshots at the limit', () => {
  const history = new History<number>(2);
  history.push(1);
  history.push(2);
  history.push(3);
  expect(history.undo(4)).toBe(3);
  expect(history.redo(3)).toBe(4);
  expect(history.undo(4)).toBe(3);
  history.push(9);
  expect(history.redo(10)).toBeUndefined();
  expect(history.undo(10)).toBe(9);
  expect(history.undo(9)).toBe(2);
  expect(history.undo(2)).toBeUndefined();
});
test.each([NaN, Infinity, -1])(
  'invalid timesteps cannot destabilize the solver: %s',
  (dt) => expect(safeDt(dt)).toBe(0),
);
test('stalled frames are bounded', () => expect(safeDt(60)).toBe(1 / 60));
test('in-memory persistence isolates snapshots and records deletions as tombstones', async () => {
  const store = new MemoryStore();
  const p = project();
  await store.save(p);
  p.particles[0] = 2;
  expect((await store.list())[0]!.particles[0]).toBe(0.1);
  await deleteProject(store, p, 456);
  expect(await store.list()).toEqual([]);
});
test('real IndexedDB transactions retain all state across store instances', async () => {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    configurable: true,
  });
  const store = new BrowserStore();
  await store.save(project());
  const reopened = new BrowserStore();
  expect(await reopened.list()).toEqual([project()]);
  await deleteProject(reopened, project(), 789);
  expect(await store.list()).toEqual([]);
});
