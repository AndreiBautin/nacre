import { createSoftBody } from './soft-body';
import type { MaterialEngine, MaterialOptions } from './types';

export function createSlime(options: MaterialOptions): MaterialEngine {
  return createSoftBody(options, false);
}
