import { expect, test } from 'vitest';
import { materialScenes } from '../src/application/materials';
import {
  playgroundSceneAt,
  playgroundScenes,
  resolvePlaygroundScene,
} from '../src/ui/playground-scenes';

test('the playground offers only slime, clay and ice, in that order', () => {
  expect(playgroundScenes.map((scene) => scene.id)).toEqual([
    'slime',
    'clay',
    'ice',
  ]);
  for (const scene of playgroundScenes) expect(materialScenes).toContain(scene);
});

test('the full registry keeps its ten engines and stable indices', () => {
  expect(materialScenes.map((scene) => scene.id)).toEqual([
    'slime',
    'liquid-metal',
    'clay',
    'ferrofluid',
    'magnetic-particles',
    'smoke',
    'foam',
    'silk',
    'sand',
    'ice',
  ]);
});

test('offered scene URLs resolve to themselves', () => {
  expect(resolvePlaygroundScene('clay').id).toBe('clay');
  expect(resolvePlaygroundScene('ice').id).toBe('ice');
  expect(resolvePlaygroundScene('slime').id).toBe('slime');
});

test('removed, unknown and missing scene URLs fall back to slime', () => {
  for (const id of [
    'liquid-metal',
    'ferrofluid',
    'magnetic-particles',
    'smoke',
    'foam',
    'silk',
    'sand',
    'ICE',
    '',
    'constructor',
    null,
    undefined,
  ])
    expect(resolvePlaygroundScene(id).id).toBe('slime');
});

test('number keys follow the curated order, not registry positions', () => {
  expect(playgroundSceneAt(0)?.id).toBe('slime');
  expect(playgroundSceneAt(1)?.id).toBe('clay');
  expect(playgroundSceneAt(2)?.id).toBe('ice');
  // Key 4 used to open ferrofluid, key 0 used to open ice.
  expect(playgroundSceneAt(3)).toBeUndefined();
  expect(playgroundSceneAt(9)).toBeUndefined();
  expect(playgroundSceneAt(-1)).toBeUndefined();
  expect(playgroundSceneAt(1.5)).toBeUndefined();
});
