import { materialScenes, type MaterialScene } from '../application/materials';
import type { MaterialId } from '../core/materials/types';

/**
 * The playground offers a curated subset of the registry, in this order.
 * Every other engine stays registered (stable indices, archive links) but
 * is not reachable from the playground UI, shortcuts or scene URLs.
 */
export const PLAYGROUND_SCENE_IDS = [
  'slime',
  'clay',
  'ice',
] as const satisfies readonly MaterialId[];

const byId = (id: MaterialId): MaterialScene => {
  const scene = materialScenes.find((item) => item.id === id);
  if (!scene) throw new Error(`Missing playground scene ${id}`);
  return scene;
};

export const playgroundScenes: readonly [MaterialScene, ...MaterialScene[]] = [
  byId(PLAYGROUND_SCENE_IDS[0]),
  ...PLAYGROUND_SCENE_IDS.slice(1).map(byId),
];

/** Unknown, missing or no-longer-offered scene ids resolve to Slime. */
export function resolvePlaygroundScene(
  id: string | null | undefined,
): MaterialScene {
  return (
    playgroundScenes.find((scene) => scene.id === id) ?? playgroundScenes[0]
  );
}

/** Zero-based shortcut index (key 1 → 0); keys past the curated list do nothing. */
export function playgroundSceneAt(index: number): MaterialScene | undefined {
  return Number.isInteger(index) && index >= 0
    ? playgroundScenes[index]
    : undefined;
}
