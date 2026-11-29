import { validateSnapshot, type Snapshot } from '../core/project';
export interface ProjectStore {
  list(): Promise<Snapshot[]>;
  save(project: Snapshot): Promise<void>;
}
export class MemoryStore implements ProjectStore {
  private projects = new Map<string, Snapshot>();
  async list(): Promise<Snapshot[]> {
    return [...this.projects.values()]
      .filter((p) => p.deletedAt === undefined)
      .map((p) => structuredClone(p));
  }
  async save(project: Snapshot): Promise<void> {
    this.projects.set(project.id, structuredClone(validateSnapshot(project)));
  }
}
export class BrowserStore implements ProjectStore {
  private db: Promise<IDBDatabase> | undefined;
  private connect(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('molt-studio', 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('projects'))
          request.result.createObjectStore('projects', { keyPath: 'id' });
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () =>
        reject(
          new Error(
            'Browser storage is unavailable. Export a backup to keep your work.',
          ),
        );
      request.onblocked = () =>
        reject(
          new Error(
            'Another studio tab is blocking storage. Close it and reload.',
          ),
        );
    });
    return this.db;
  }
  async save(project: Snapshot): Promise<void> {
    const validated = validateSnapshot(project);
    const db = await this.connect();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').put(validated);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(
          new Error(
            'Could not save. Export a backup; your open artwork is still available.',
          ),
        );
      tx.onabort = () =>
        reject(
          new Error('Save interrupted. Export a backup to keep your work.'),
        );
    });
  }
  async list(): Promise<Snapshot[]> {
    const db = await this.connect();
    return new Promise((resolve, reject) => {
      const req = db
        .transaction('projects', 'readonly')
        .objectStore('projects')
        .getAll();
      req.onsuccess = () => {
        const records: unknown = req.result;
        if (!Array.isArray(records))
          return reject(new Error('Cannot read saved projects.'));
        const projects: Snapshot[] = [];
        for (const item of records) {
          try {
            const p = validateSnapshot(item);
            if (p.deletedAt === undefined) projects.push(p);
          } catch {
            /* Retain invalid records without opening them. */
          }
        }
        resolve(projects.sort((a, b) => b.updatedAt - a.updatedAt));
      };
      req.onerror = () => reject(new Error('Cannot read saved projects.'));
    });
  }
}
export async function deleteProject(
  store: ProjectStore,
  project: Snapshot,
  now: number,
): Promise<void> {
  await store.save({ ...project, deletedAt: now, updatedAt: now });
}
import {
  parseSculpture,
  type SculptSnapshot,
} from '../core/physical-sculpture';
import {
  parseMaterialSculpture,
  type WorkspaceMaterial,
} from '../core/material-workspaces';

/** Separate per-material namespace; the earlier mixed artwork stays untouched. */
export function readMaterialSculpture(
  material: WorkspaceMaterial,
): SculptSnapshot | undefined {
  try {
    const raw = localStorage.getItem(`nacre-material-${material}-v1`);
    return raw && raw.length < 900_000
      ? parseMaterialSculpture(JSON.parse(raw) as unknown, material)
      : undefined;
  } catch {
    return;
  }
}
export function saveMaterialSculpture(
  material: WorkspaceMaterial,
  snapshot: SculptSnapshot,
): boolean {
  try {
    const valid = parseMaterialSculpture(snapshot, material);
    if (!valid) return false;
    const serialized = JSON.stringify(valid);
    if (serialized.length >= 900_000) return false;
    localStorage.setItem(`nacre-material-${material}-v1`, serialized);
    return true;
  } catch {
    return false;
  }
}

const PHYSICAL_SAVE_KEY = 'nacre-physical-sculpture-v1';
/** Separate namespace: never migrates or overwrites archive projects. */
export function readPhysicalSculpture(): SculptSnapshot | undefined {
  try {
    const raw = localStorage.getItem(PHYSICAL_SAVE_KEY);
    return raw && raw.length < 900_000
      ? parseSculpture(JSON.parse(raw) as unknown)
      : undefined;
  } catch {
    return;
  }
}
export function savePhysicalSculpture(snapshot: SculptSnapshot): boolean {
  try {
    const valid = parseSculpture(snapshot);
    if (!valid) return false;
    const serialized = JSON.stringify(valid);
    if (serialized.length >= 900_000) return false;
    localStorage.setItem(PHYSICAL_SAVE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}
