# Magnetic particles

`createMagneticParticles` in `src/core/materials/magnetic-particles.ts` implements the shared `MaterialEngine` contract. The host supplies `seed` and `budget`. The engine returns a stable `grains` frame: packed positions, linear RGB colors, and world radii. It allocates those buffers once. `step` and `reset` write into the same arrays. `budget` and a hard cap of 4096 limit the grain count. `reset` restores the seeded pile without reallocating.

## Integration

Each grain is a particle with position and velocity. The initial state is a seeded mound on the stage floor at y = -1.25, inside a roughly 5-unit stage (about ±2.35 in x and z). A short contact relaxation runs during `reset` with the same fixed substeps, then velocities are cleared. There is no camera orbit and no procedural motion of the whole body.

Neighbors come from a uniform spatial hash. The cell is 0.26, the same as the link length, so a one-cell halo contains every pair the force uses. Overlapping grains repel. While a magnet is live, each grain keeps up to two field-aligned partners on a short spring and shoves poorly aligned neighbors aside. A positional correction then slides that nearest pair onto the local field line, so filings form chains and branches instead of a single packed ball. Primary input pulls grains toward the cursor but holds a small shell open at the point. Secondary input pushes them away. `phase: 'end'` lowers the gain. With no interaction the field gain is zero and damping plus the floor settle the pile.

`dt`, point, radius, and strength pass through finite checks. `dt` is clamped to `[0, 1/30]`. Speeds and positions are clamped. Invalid steps do nothing. Randomness is a mulberry32 stream restarted from `seed` on every reset. Time comes only from `dt`.

## Look

Colors are cool silver with a cyan bias, written once per reset. Radii stay in a small grain range. Roughness is moderate, metalness is high, and transmission is low. The result is a sparse metallic powder, distinct from the ferrofluid heightfield pool.

## Physical limits

This is a damped particle model with a local dipole pair force, not Maxwell's equations or a measured ferrofluid. Chains cannot conduct current, and grains do not merge into a continuous surface. Pairs farther than one cell are outside the link length, so the halo does not drop in-range contacts. A crowded cell is still walked in full. Pause is the host skipping `step`.

## Stepping cost

Same host and script as the ferrofluid note. The grain count follows the budget up to 4096. Each step builds the hash and walks a 3 by 3 by 3 halo, then again while a magnet is aligning chains.

| Budget | Grains | ms / step |
| ------ | ------ | --------- |
| 1024   | 1024   | 1.30      |
| 1536   | 1536   | 2.42      |
| 2048   | 2048   | 3.46      |
| 4096   | 4096   | 10.53     |

4096 is a desktop figure. At about 10 ms it already spends most of a 60 Hz frame before rendering, so it is a poor phone budget. A safe mobile budget is 1024 grains (about 1.3 ms here). 2048 is a reasonable desktop interactive budget.
