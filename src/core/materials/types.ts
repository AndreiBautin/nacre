/** Portable simulations share data, not one set of physical rules. */
export type MaterialId =
  | 'ferrofluid'
  | 'slime'
  | 'sand'
  | 'liquid-metal'
  | 'silk'
  | 'foam'
  | 'clay'
  | 'smoke'
  | 'ice'
  | 'magnetic-particles';

export type Vec3 = readonly [number, number, number];

export interface MaterialOptions {
  /** Supplied by the caller; identical seeds produce identical initial states. */
  readonly seed: number;
  /** Engines must cap allocations regardless of the supplied budget. */
  readonly budget: number;
}

export interface MaterialInteraction {
  readonly point: Vec3;
  readonly delta: Vec3;
  readonly radius: number;
  readonly strength: number;
  readonly mode: 'primary' | 'secondary';
  readonly phase: 'start' | 'move' | 'end';
}

export interface MaterialFrame {
  /** Packed xyz world coordinates, centered in a roughly 5-unit stage. */
  readonly positions: Float32Array;
  /** Packed linear rgb, one entry per position. */
  readonly colors: Float32Array;
  /** World-space radius per point; never a screen-space pixel size. */
  readonly radii: Float32Array;
  readonly count: number;
  /** Mixed sculpture: 0 slime, 1 clay, 2 ice; absent for legacy engines. */
  readonly materialIndices?: Float32Array;
  readonly temperatures?: Float32Array;
  readonly firedClay?: Float32Array;
  readonly style: 'surface' | 'grains' | 'volume' | 'bubbles' | 'vapor';
  /** Optional triangle geometry, indexing positions; useful for cloth/ice. */
  readonly indices?: Uint32Array;
  readonly roughness: number;
  readonly metalness: number;
  readonly transmission: number;
  readonly opacity: number;
}

export interface MaterialEngine {
  readonly id: MaterialId;
  /** Stable view over owned mutable buffers. Do not allocate every frame. */
  readonly frame: MaterialFrame;
  /** Seconds supplied by the host. Invalid/oversized steps must be bounded. */
  step(dt: number, interaction?: MaterialInteraction): void;
  /** Restore the deterministic initial state without reallocating buffers. */
  reset(): void;
}
