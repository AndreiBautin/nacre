import { createPreset } from '../core/presets';
import {
  History,
  validateSnapshot,
  type Snapshot,
  type Preset,
} from '../core/project';
import type { FluidGPU } from '../platform/gpu';
import type { ProjectStore } from '../platform/storage';
export type Services = {
  now: () => number;
  id: () => string;
  store: ProjectStore;
};
export class Studio {
  readonly engine: FluidGPU;
  readonly history = new History<Snapshot>(16);
  project: Omit<Snapshot, 'particles'>;
  running = false;
  locked = false;
  dirty = true;
  unsaved = false;
  private services: Services;
  private particleLimit: number;
  constructor(engine: FluidGPU, services: Services, particleLimit = 4096) {
    this.engine = engine;
    this.services = services;
    this.particleLimit = particleLimit;
    this.project = {
      version: 1,
      id: services.id(),
      name: 'Untitled sculpture',
      updatedAt: services.now(),
      preset: 'sentinel',
      material: 'chrome',
      gravity: false,
      camera: { yaw: 0.35, pitch: 0.23, distance: 6.4 },
      light: 1,
    };
    engine.load(createPreset('sentinel', particleLimit));
  }
  touch(): void {
    this.dirty = true;
    this.unsaved = true;
  }
  async snapshot(): Promise<Snapshot> {
    const particles = await this.engine.readParticles();
    return validateSnapshot({
      ...this.project,
      updatedAt: this.services.now(),
      particles: Array.from(particles),
    });
  }
  async checkpoint(): Promise<void> {
    this.history.push(await this.snapshot());
  }
  restore(snapshot: Snapshot): void {
    const validated = validateSnapshot(snapshot);
    const { particles, ...settings } = validated;
    this.project = settings;
    this.engine.load(new Float32Array(particles));
    this.running = false;
    this.touch();
  }
  async preset(preset: Preset): Promise<void> {
    await this.checkpoint();
    this.engine.load(createPreset(preset, this.particleLimit));
    this.project.preset = preset;
    this.running = false;
    this.touch();
  }
  async undo(): Promise<boolean> {
    const previous = this.history.undo(await this.snapshot());
    if (!previous) return false;
    this.restore(previous);
    return true;
  }
  async redo(): Promise<boolean> {
    const next = this.history.redo(await this.snapshot());
    if (!next) return false;
    this.restore(next);
    return true;
  }
  async save(): Promise<Snapshot> {
    const snapshot = await this.snapshot();
    await this.services.store.save(snapshot);
    this.project.id = snapshot.id;
    this.project.updatedAt = snapshot.updatedAt;
    this.unsaved = false;
    return snapshot;
  }
  async saveCopy(): Promise<Snapshot> {
    const snapshot = { ...(await this.snapshot()), id: this.services.id() };
    await this.services.store.save(snapshot);
    this.project.id = snapshot.id;
    this.project.updatedAt = snapshot.updatedAt;
    this.unsaved = false;
    return snapshot;
  }
}
