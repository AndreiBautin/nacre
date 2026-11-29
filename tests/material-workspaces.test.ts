import { afterEach, expect, test, vi } from 'vitest';
import {
  createMaterialSculpture,
  parseMaterialSculpture,
  workspaceMaterials,
} from '../src/core/material-workspaces';
import { createMixedSculpture } from '../src/core/physical-sculpture';
import {
  readMaterialSculpture,
  saveMaterialSculpture,
} from '../src/platform/storage';

afterEach(() => vi.unstubAllGlobals());

test('each workspace has one actual material, independent bonds and positions', () => {
  for (const [index, material] of workspaceMaterials.entries()) {
    const sculpture = createMaterialSculpture(material);
    expect(new Set(sculpture.materials)).toEqual(new Set([index]));
    expect(parseMaterialSculpture(sculpture, material)).toEqual(sculpture);
    expect(sculpture.bonds.length).toBeGreaterThan(0);
    const next = createMaterialSculpture(material);
    sculpture.positions[0] = 2;
    expect(next.positions[0]).not.toBe(2);
  }
  expect(
    parseMaterialSculpture(createMixedSculpture(), 'slime'),
  ).toBeUndefined();
});

test('material changes retain independent edits without touching old mixed artwork', () => {
  const old = JSON.stringify(createMixedSculpture());
  const values = new Map<string, string>([
    ['nacre-physical-sculpture-v1', old],
  ]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  for (const material of workspaceMaterials) {
    const sculpture = createMaterialSculpture(material);
    sculpture.positions[0] = 1.7;
    sculpture.temperatures[0] = 0.9;
    if (material === 'clay') sculpture.fired[0] = 1;
    sculpture.bonds[3] = 0;
    expect(saveMaterialSculpture(material, sculpture)).toBe(true);
    expect(readMaterialSculpture(material)).toEqual(sculpture);
  }
  expect(values.get('nacre-physical-sculpture-v1')).toBe(old);
  const wrong = createMaterialSculpture('ice');
  expect(saveMaterialSculpture('clay', wrong)).toBe(false);
  expect(readMaterialSculpture('clay')?.fired[0]).toBe(1);
  values.set('nacre-material-slime-v1', '{broken');
  expect(readMaterialSculpture('slime')).toBeUndefined();
});

test('blocked storage reports failure without crashing or erasing the current artwork', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('full');
    },
  });
  expect(readMaterialSculpture('slime')).toBeUndefined();
  expect(saveMaterialSculpture('slime', createMaterialSculpture('slime'))).toBe(
    false,
  );
});
