import { createSlime } from '../core/materials/slime';
import { createClay } from '../core/materials/clay';
import { createLiquidMetal } from '../core/materials/liquid-metal';
import { createFerrofluid } from '../core/materials/ferrofluid';
import { createMagneticParticles } from '../core/materials/magnetic-particles';
import { createSmoke } from '../core/materials/smoke';
import { createFoam } from '../core/materials/foam';
import { createSilk } from '../core/materials/silk';
import { createSand } from '../core/materials/sand';
import { createIce } from '../core/materials/ice';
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
export const materialScenes: readonly [MaterialScene, ...MaterialScene[]] = [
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
  {
    id: 'ferrofluid',
    name: 'FERROFLUID',
    color: '#586779',
    hint: 'Move the magnet · Shift to repel',
    hover: true,
    create: createFerrofluid,
  },
  {
    id: 'magnetic-particles',
    name: 'MAGNETIC PARTICLES',
    color: '#90b4cb',
    hint: 'Gather the filings · Shift to scatter',
    hover: true,
    create: createMagneticParticles,
  },
  {
    id: 'smoke',
    name: 'SMOKE',
    color: '#a49cda',
    hint: 'Sweep through the plume',
    hover: true,
    create: createSmoke,
  },
  {
    id: 'foam',
    name: 'FOAM',
    color: '#a2ddd2',
    hint: 'Pop a bubble · Shift to inflate',
    hover: false,
    create: createFoam,
  },
  {
    id: 'silk',
    name: 'SILK',
    color: '#b9ade8',
    hint: 'Lift a fold · Shift for a gust',
    hover: false,
    create: createSilk,
  },
  {
    id: 'sand',
    name: 'SAND',
    color: '#d6bd86',
    hint: 'Pour or rake the grains · Shift to carve a groove',
    hover: false,
    create: createSand,
  },
  {
    id: 'ice',
    name: 'ICE',
    color: '#ade6ed',
    hint: 'Click to fracture · Shift to push the pieces',
    hover: false,
    create: createIce,
  },
];
