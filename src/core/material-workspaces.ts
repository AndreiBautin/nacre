import {
  createMixedSculpture,
  parseSculpture,
  type SculptSnapshot,
} from './physical-sculpture';

export type WorkspaceMaterial = 'slime' | 'clay' | 'ice';
export const workspaceMaterials: readonly WorkspaceMaterial[] = [
  'slime',
  'clay',
  'ice',
];

/** Independent material, same real particle/bond solver as existing sculptures. */
export function createMaterialSculpture(
  material: WorkspaceMaterial,
): SculptSnapshot {
  const sculpture = createMixedSculpture();
  sculpture.materials.fill(workspaceMaterials.indexOf(material));
  return sculpture;
}

export function parseMaterialSculpture(
  value: unknown,
  material: WorkspaceMaterial,
): SculptSnapshot | undefined {
  const sculpture = parseSculpture(value);
  return sculpture?.materials.every(
    (entry) => entry === workspaceMaterials.indexOf(material),
  )
    ? sculpture
    : undefined;
}
