import { createSlime } from '../core/materials/slime';
import { createClay } from '../core/materials/clay';
import { createLiquidMetal } from '../core/materials/liquid-metal';
import type {
  MaterialEngine,
  MaterialId,
  MaterialOptions,
} from '../core/materials/types';

export interface MaterialScene {
  readonly id: MaterialId;
  readonly name: string;
  readonly color: string;
  readonly hint: string;
  readonly hover: boolean;
  readonly create: (options: MaterialOptions) => MaterialEngine;
}

/** Integration owns this registry; workers own independent engines only. */
export const materialScenes: readonly MaterialScene[] = [
  {
    id: 'slime',
    name: 'SLIME',
    color: '#6ee1b1',
    hint: 'Grab and stretch',
    hover: false,
    create: createSlime,
  },
  {
    id: 'liquid-metal',
    name: 'LIQUID METAL',
    color: '#b9cede',
    hint: 'Pull the drops together',
    hover: false,
    create: createLiquidMetal,
  },
  {
    id: 'clay',
    name: 'CLAY',
    color: '#b7a2d9',
    hint: 'Push it into shape',
    hover: false,
    create: createClay,
  },
];
