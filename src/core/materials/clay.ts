import { createSoftBody } from './soft-body';
import type { MaterialEngine, MaterialOptions } from './types';

export function createClay(options: MaterialOptions): MaterialEngine {
  return createSoftBody(options, true);
}
