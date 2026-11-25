import type { MaterialInteraction, MaterialOptions } from './types';

export const finite = (value: number, fallback = 0): number =>
  Number.isFinite(value) ? value : fallback;
export const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));
export const timestep = (dt: number): number => clamp(finite(dt), 0, 1 / 30);
export const budget = (options: MaterialOptions): number =>
  Math.floor(clamp(finite(options.budget, 2048), 64, 4096));

export function seeded(seed: number): () => number {
  let state = finite(seed, 1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function brushWeight(
  x: number,
  y: number,
  z: number,
  input: MaterialInteraction,
): number {
  const radius = clamp(finite(input.radius, 0.5), 0.05, 2);
  const dx = x - finite(input.point[0]);
  const dy = y - finite(input.point[1]);
  const dz = z - finite(input.point[2]);
  const distance = Math.hypot(dx, dy, dz);
  return Math.max(0, 1 - distance / radius) ** 2;
}
