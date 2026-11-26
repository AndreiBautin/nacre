export type Vec3 = [number, number, number];
export const ANIMATED_MATERIALS = ['mercury', 'aurora'] as const;
// Keep existing shader indices and backup names stable.
export const MATERIALS = [
  'chrome',
  'gold',
  'glass',
  'pearl',
  ...ANIMATED_MATERIALS,
  'slime',
] as const;
export type Material = (typeof MATERIALS)[number];
export const isAnimatedMaterial = (material: Material): boolean =>
  ANIMATED_MATERIALS.some((value) => value === material);
export const LEGACY_PRESETS = [
  'orbital',
  'ribbon',
  'arch',
  'confluence',
  'column',
  'tide',
] as const;
export type LegacyPreset = (typeof LEGACY_PRESETS)[number];
export const SCULPTURE_PRESETS = [
  'fold',
  'sentinel',
  'bonsai',
  'serpent',
  'phoenix',
  'oracle',
  'knot',
] as const;
export const PRESETS = [...SCULPTURE_PRESETS, ...LEGACY_PRESETS] as const;
export type Preset = (typeof PRESETS)[number];
export type Tool = 'pull' | 'divide' | 'freeze' | 'thaw' | 'orbit';
export type Camera = {
  yaw: number;
  pitch: number;
  distance: number;
  targetY?: number;
};
export type Snapshot = {
  version: 1;
  id: string;
  name: string;
  updatedAt: number;
  deletedAt?: number;
  preset: Preset;
  material: Material;
  gravity: boolean;
  camera: Camera;
  light: number;
  particles: number[];
  thumbnail?: string;
};
export const PARTICLE_STRIDE = 8;
export const MAX_PARTICLES = 4096;
export const MAX_FILE_BYTES = 2_000_000;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);
export function validateSnapshot(input: unknown): Snapshot {
  if (!isRecord(input) || input['version'] !== 1)
    throw new Error('This is not a supported sculpture project.');
  const {
    id,
    name,
    updatedAt,
    material,
    preset,
    gravity,
    camera,
    light,
    particles,
    deletedAt,
    thumbnail,
  } = input;
  if (
    typeof id !== 'string' ||
    id.length < 1 ||
    id.length > 100 ||
    typeof name !== 'string' ||
    name.trim().length < 1 ||
    name.length > 80 ||
    !finite(updatedAt) ||
    updatedAt < 0 ||
    !MATERIALS.some((v) => v === material) ||
    !PRESETS.some((v) => v === preset) ||
    typeof gravity !== 'boolean' ||
    !finite(light) ||
    light < 0.2 ||
    light > 3 ||
    !isRecord(camera) ||
    !finite(camera['yaw']) ||
    Math.abs(camera['yaw']) > 100 ||
    !finite(camera['pitch']) ||
    Math.abs(camera['pitch']) > 1.4 ||
    !finite(camera['distance']) ||
    camera['distance'] < 3 ||
    camera['distance'] > 12
  )
    throw new Error(
      'Project settings are invalid. Your current artwork is unchanged.',
    );
  if (
    !Array.isArray(particles) ||
    particles.length < 8 ||
    particles.length > MAX_PARTICLES * PARTICLE_STRIDE ||
    particles.length % 8 !== 0
  )
    throw new Error('Project particle data is invalid or too large.');
  for (let i = 0; i < particles.length; i++) {
    const value: unknown = particles[i];
    if (!finite(value) || Math.abs(value) > 30)
      throw new Error('Project contains invalid particle values.');
    const field = i % 8;
    // Ray-march workspace is WGSL vec3f(2.9). A float32 readback of the
    // decimal 2.9 is Math.fround(2.9), slightly larger than 2.9. Accept that
    // exact edge only. Keep the authored number, including negative zero.
    if (field < 3 && Math.abs(value) > Math.fround(2.9))
      throw new Error('A particle is outside the workspace.');
    if (field === 3 && value !== 0 && value !== 1)
      throw new Error('Project freeze data is invalid.');
    // GPU readback serializes float32: its representation of .15 is slightly
    // larger than the decimal literal. Accept the exact bounded GPU value.
    if (
      field === 7 &&
      value !== 0 &&
      (value < 0.035 || value > Math.fround(0.15))
    )
      throw new Error('Project particle sizing is invalid.');
  }
  if (deletedAt !== undefined && (!finite(deletedAt) || deletedAt < 0))
    throw new Error('Invalid deletion record.');
  if (
    thumbnail !== undefined &&
    (typeof thumbnail !== 'string' ||
      thumbnail.length > 150000 ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(thumbnail))
  )
    throw new Error('Invalid project preview.');
  return {
    version: 1,
    id,
    name: name.trim(),
    updatedAt,
    material: material as Material,
    preset: preset as Preset,
    gravity,
    camera: {
      yaw: camera['yaw'],
      pitch: camera['pitch'],
      distance: camera['distance'],
    },
    light,
    particles: [...particles] as number[],
    ...(deletedAt === undefined ? {} : { deletedAt }),
    ...(thumbnail === undefined ? {} : { thumbnail }),
  };
}
export function parseProject(text: string): Snapshot {
  if (text.length > MAX_FILE_BYTES)
    throw new Error('Project file is too large (2 MB maximum).');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(
      'This file is not a valid sculpture backup. Choose a project exported by this studio.',
    );
  }
  return validateSnapshot(value);
}
export function safeDt(dt: number): number {
  return Number.isFinite(dt) ? Math.max(0, Math.min(dt, 1 / 60)) : 0;
}
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private readonly limit: number;
  constructor(limit = 16) {
    this.limit = limit;
  }
  push(value: T): void {
    this.past.push(value);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }
  undo(current: T): T | undefined {
    const previous = this.past.pop();
    if (previous !== undefined) this.future.push(current);
    return previous;
  }
  redo(current: T): T | undefined {
    const next = this.future.pop();
    if (next !== undefined) this.past.push(current);
    return next;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
}
