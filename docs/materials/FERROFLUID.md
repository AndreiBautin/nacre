# Ferrofluid

`createFerrofluid` in `src/core/materials/ferrofluid.ts` implements the shared `MaterialEngine` contract. The host supplies `seed` and `budget`. The engine returns a stable `surface` frame: packed positions, linear RGB colors, world radii, and triangle indices. It allocates those buffers once. `step` and `reset` write positions and colors into the same arrays and leave the index buffer in place. `budget` and a hard cap of 4096 limit the vertex count. `reset` restores the seeded pool without reallocating.

## Surface choice

The host density isosurface (iso 0.75) draws `volume` points as metaballs. A fixed 32 by 32 by 4 stack, truncated when `cell * layers` exceeds the budget, covered only part of the pool at 2048 and left vertical gaps between radii 0.045 and 0.063. This engine does not use that path.

The body is an indexed heightfield. Resolution is the largest square grid whose top vertices plus a floor skirt fit the budget, so 1024 and 2048 both span the full 3.2-unit pool in x and z. Typical fits are 30 by 30 (1016 vertices) at 1024, 43 by 43 (2017) at 2048, and 62 by 62 (4088) at 4096. Triangles tile the free surface and drop sidewalls from the perimeter down to the floor at y = -1.25. The mesh shader lights those triangles. This is a single-valued sheet with walls, not a fluid that splits or merges, and not a wobbling fixed-topology substitute for a liquid solver.

## Integration

Each top cell carries height, vertical velocity, and a small lateral offset with its own velocity. The skirt vertices copy the perimeter's x and z and sit on the floor. They are not simulated.

A movable magnet sets the spring target. Field strength falls with distance from the magnet to the cell. A seeded lattice of sine peaks breaks that dome into spikes. The initial magnet sits above the pool, so the first frame is already spiked. Primary input attracts (`polarity` positive, surface rises and leans toward the point). Secondary input repels. `phase: 'end'` weakens the gain. With no interaction the magnet eases back to its home pose and the spikes relax under the springs.

`dt`, point, radius, and strength pass through finite checks. `dt` is clamped to `[0, 1/30]`. Velocities, heights, and lateral offsets are clamped. Invalid steps do nothing. Randomness is a mulberry32 stream from `seed`. Time comes only from `dt`.

Neighbor forces are a four-tap Laplacian. There is no all-pairs loop.

## Physical limits

This is a heightfield with a local magnetic target, not Navier–Stokes or a measured Rosensweig instability. Spikes cannot overhang, split into droplets, or tunnel through the floor. Lateral lean is only a few tenths of a unit. The stage span is about 3.2 units inside a roughly 5-unit stage. Colors stay dark: linear RGB sits about 0.02 to 0.19, higher on steep spikes and lower on the floor skirt. Roughness is 0.16 and metalness is 0.78 so the host's cool room specular and fresnel read as wet black rather than a flat unlit body or a silver surface. Transmission is low. Pause is the host skipping `step`; frozen anchors are not retargeted inside this engine.

## Stepping cost

Measured with `artifacts/bench-materials.mjs` (Node 24.18, Windows, Intel Core i5-10400F at 2.90 GHz, one 1/60 s step alternating a primary magnet). This is a single desktop core with no GPU. A phone CPU is often several times slower, and the host still has to draw the mesh.

| Budget | Vertices | ms / step |
| ------ | -------- | --------- |
| 2048   | 2017     | 0.47      |
| 4096   | 4088     | 0.92      |

Both budgets are cheap on this CPU. A safe mobile budget is 2048 vertices: the grid still covers the pool, and the step stays under about 1 ms here, leaving room for a slower core and the triangle draw. 4096 remains inside the engine cap when the device can afford it.
