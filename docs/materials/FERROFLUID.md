# Ferrofluid

`createFerrofluid` in `src/core/materials/ferrofluid.ts` implements the shared `MaterialEngine` contract. The host supplies `seed` and `budget`. The engine returns a stable `volume` frame: packed positions, linear RGB colors, and world radii. It allocates those buffers once. `step` and `reset` write into the same arrays. `budget` and a hard cap of 4096 limit the particle count. `reset` restores the seeded pool without reallocating.

## Integration

The body is a 32 by 32 spring heightfield. Each cell carries height, vertical velocity, and a small lateral offset with its own velocity. Four stacked particles fill the column from the stage floor at y = -1.25 up to the free surface, so the pool reads as volume.

A movable magnet sets the spring target. Field strength falls with distance from the magnet to the cell. A seeded lattice of sine peaks breaks that dome into spikes. The initial magnet sits above the pool, so the first frame is already spiked. Primary input attracts (`polarity` positive, surface rises and leans toward the point). Secondary input repels. `phase: 'end'` weakens the gain. With no interaction the magnet eases back to its home pose and the spikes relax under the springs.

`dt`, point, radius, and strength pass through finite checks. `dt` is clamped to `[0, 1/30]`. Velocities, heights, and lateral offsets are clamped. Invalid steps do nothing. Randomness is a mulberry32 stream from `seed`. Time comes only from `dt`.

Neighbor forces are a four-tap Laplacian. There is no all-pairs loop.

## Physical limits

This is a heightfield with a local magnetic target, not Navier–Stokes or a measured Rosensweig instability. Spikes cannot overhang, split into droplets, or tunnel through the floor. Lateral lean is only a few tenths of a unit. The stage span is about 3.2 units inside a roughly 5-unit stage. Colors stay near black with cool highlights driven by height and slope. Metalness is high and transmission is low. Pause is the host skipping `step`; frozen anchors are not retargeted inside this engine.
