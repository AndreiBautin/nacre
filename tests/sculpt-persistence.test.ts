import { afterEach, expect, test, vi } from 'vitest';
import {
  createMixedSculpture,
  testSculpture,
} from '../src/core/physical-sculpture';
import { SculptHistory } from '../src/core/sculpt-history';
import {
  readPhysicalSculpture,
  savePhysicalSculpture,
} from '../src/platform/storage';
import { requestSculptTest } from '../src/platform/sculpt-service';
import { handleSculptRequest } from '../src/server/worker';

afterEach(() => vi.unstubAllGlobals());
test('browser save retains damage and temperatures without touching archive storage', () => {
  const entries = new Map<string, string>([['archive-sentinel', 'untouched']]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
  });
  const state = createMixedSculpture();
  testSculpture(state, 'slice', 'extreme');
  testSculpture(state, 'heat', 'extreme');
  expect(savePhysicalSculpture(state)).toBe(true);
  expect(readPhysicalSculpture()).toEqual(state);
  expect(entries.get('archive-sentinel')).toBe('untouched');
  expect(entries.size).toBe(2);
  const saved = entries.get('nacre-physical-sculpture-v1');
  expect(savePhysicalSculpture({ ...state, positions: [NaN] })).toBe(false);
  expect(entries.get('nacre-physical-sculpture-v1')).toBe(saved);
});
test('storage denial does not mutate the live artwork', () => {
  const state = createMixedSculpture();
  const before = JSON.stringify(state);
  vi.stubGlobal('localStorage', {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('quota');
    },
  });
  expect(readPhysicalSculpture()).toBeUndefined();
  expect(savePhysicalSculpture(state)).toBe(false);
  expect(JSON.stringify(state)).toBe(before);
});
test('undo owns the pre-test state, rejects invalid snapshots and caps memory', () => {
  const history = new SculptHistory();
  const state = createMixedSculpture();
  expect(history.remember(state)).toBe(true);
  const before = JSON.stringify(state);
  testSculpture(state, 'slice', 'hard');
  expect(JSON.stringify(history.restore())).toBe(before);
  for (let i = 0; i < 10; i++) history.remember(state);
  expect(history.length).toBe(6);
  expect(history.remember({})).toBe(false);
  expect(history.length).toBe(6);
});
test('transport consumes the real server result and rejects changed matter or oversized responses', async () => {
  const state = createMixedSculpture();
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) =>
    handleSculptRequest(new Request('https://nacre.test/api/sculpt', options)),
  );
  const result = await requestSculptTest(
    state,
    'slice',
    'hard',
    new AbortController().signal,
  );
  expect(result.positions).not.toEqual(state.positions);
  expect(result.materials).toEqual(state.materials);
  vi.stubGlobal('fetch', async () =>
    Response.json({
      sculpture: { ...state, materials: state.materials.map(() => 0) },
    }),
  );
  await expect(
    requestSculptTest(state, 'slice', 'hard', new AbortController().signal),
  ).rejects.toThrow('invalid sculpture');
  vi.stubGlobal('fetch', async () => new Response(' '.repeat(900001)));
  await expect(
    requestSculptTest(state, 'slice', 'hard', new AbortController().signal),
  ).rejects.toThrow('too large');
  const controller = new AbortController();
  controller.abort();
  await expect(
    requestSculptTest(state, 'slice', 'hard', controller.signal),
  ).rejects.toThrow();
});
