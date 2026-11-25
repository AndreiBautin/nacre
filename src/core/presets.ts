import {
  seededRandom,
  SCULPTURE_PRESETS,
  type Preset,
  type LegacyPreset,
} from './project';
import { createSculptureConcept, type SculptureConcept } from './sculptures';

function distance(
  preset: LegacyPreset,
  x: number,
  y: number,
  z: number,
): number {
  switch (preset) {
    case 'orbital': {
      const y2 = y * Math.cos(1.05) - z * Math.sin(1.05);
      const z2 = y * Math.sin(1.05) + z * Math.cos(1.05);
      return Math.hypot(Math.hypot(x, z2) - 0.82, y2) - 0.32;
    }
    case 'confluence':
      return Math.min(
        Math.hypot(x + 0.47, y + 0.05, z) - 0.62,
        Math.hypot(x - 0.48, y - 0.24, z + 0.05) - 0.56,
        Math.hypot(x - 0.95, y - 0.85, z) - 0.2,
      );
    case 'column':
      return (
        Math.hypot(
          Math.hypot(x - 0.23 * Math.sin(y * 3), z) - 0.12,
          Math.max(0, Math.abs(y) - 0.78),
        ) - 0.3
      );
    case 'tide':
      return Math.hypot(x / 1.35, (y + 0.75) / 0.28, z / 0.85) - 1;
    case 'arch':
      return (
        Math.hypot(Math.hypot(x, y + 0.65) - 0.85, z) -
        0.29 +
        Math.max(0, -y - 0.65) * 2
      );
    case 'ribbon': {
      let best = 100;
      for (let i = 0; i < 25; i++) {
        const t = (i / 24 - 0.5) * Math.PI * 1.7;
        best = Math.min(
          best,
          Math.hypot(
            x - 0.68 * Math.cos(t),
            y - t * 0.41,
            z - 0.48 * Math.sin(t),
          ) - 0.3,
        );
      }
      return best;
    }
  }
}
export function createPreset(preset: Preset, limit = 4096): Float32Array {
  if (!Number.isInteger(limit) || limit < 1 || limit > 4096)
    throw new Error('Invalid sculpture particle budget.');
  if (SCULPTURE_PRESETS.some((name) => name === preset))
    return createSculptureConcept(preset as SculptureConcept, limit);
  let spacing = 0.128;
  for (let attempt = 0; attempt < 8; attempt++) {
    const data = samplePreset(preset as LegacyPreset, spacing);
    if (data.length / 8 <= limit) return data;
    spacing *= Math.cbrt(data.length / (limit * 8)) * 1.02;
  }
  throw new Error('Could not sample the complete form within its budget.');
}
function samplePreset(preset: LegacyPreset, spacing: number): Float32Array {
  const random = seededRandom(831);
  const data: number[] = [];
  for (let y = -1.2; y <= 1.4; y += spacing) {
    for (let z = -1.45; z <= 1.45; z += spacing) {
      for (let x = -1.45; x <= 1.45; x += spacing) {
        if (distance(preset, x, y, z) > 0) continue;
        data.push(
          x + (random() - 0.5) * 0.012,
          y + (random() - 0.5) * 0.012,
          z + (random() - 0.5) * 0.012,
          0,
          0,
          0,
          0,
          0,
        );
      }
    }
  }
  return new Float32Array(data);
}
