# Magnetic particles

`createMagneticParticles` in `src/core/materials/magnetic-particles.ts` implements the shared `MaterialEngine` contract. The host supplies `seed` and `budget`. The engine returns a stable `grains` frame: packed positions, linear RGB colors, and world radii. It allocates those buffers once. `step` and `reset` write into the same arrays. `budget` and a hard cap of 4096 limit the grain count. `reset` restores the seeded pile without reallocating.

## Integration

Each grain is a particle with position and velocity. The initial state is a seeded mound on the stage floor at y = -1.25, inside a roughly 5-unit stage (about ±2.35 in x and z). A short contact relaxation runs during `reset` with the same fixed substeps, then velocities are cleared. There is no camera orbit and no procedural motion of the whole body.

Neighbors come from a uniform spatial hash over the surrounding cells. Overlapping grains repel. While a magnet is live, each grain keeps up to two field-aligned partners on a short spring and shoves poorly aligned neighbors aside. A positional correction then slides that nearest pair onto the local field line, so filings form chains and branches instead of a single packed ball. Primary input pulls grains toward the cursor but holds a small shell open at the point. Secondary input pushes them away. `phase: 'end'` lowers the gain. With no interaction the field gain is zero and damping plus the floor settle the pile.

`dt`, point, radius, and strength pass through finite checks. `dt` is clamped to `[0, 1/30]`. Speeds and positions are clamped. Invalid steps do nothing. Randomness is a mulberry32 stream restarted from `seed` on every reset. Time comes only from `dt`.

## Look

Colors are cool silver with a cyan bias, written once per reset. Radii stay in a small grain range. Roughness is moderate, metalness is high, and transmission is low. The result is a sparse metallic powder, distinct from the ferrofluid heightfield pool.

## Physical limits

This is a damped particle model with a local dipole pair force, not Maxwell's equations or a measured ferrofluid. Chains cannot conduct current, and grains do not merge into a continuous surface. The neighbor cap can skip distant pairs inside a crowded cell. Pause is the host skipping `step`.
