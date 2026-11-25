import { expect, test } from 'vitest';
import { parseConfig } from '../src/platform/config';
test('malformed particle limits cannot allocate unbounded GPU memory', () => {
  expect(
    parseConfig({ VITE_MAX_PARTICLES: 'Infinity' }).config.maxParticles,
  ).toBe(4096);
  expect(parseConfig({ VITE_MAX_PARTICLES: '-1' }).warnings).toEqual([
    'invalid_particle_limit',
  ]);
  expect(
    parseConfig({ VITE_MAX_PARTICLES: '1024', VITE_LOG_LEVEL: 'debug' }).config,
  ).toEqual({ maxParticles: 1024, logLevel: 'debug' });
});
