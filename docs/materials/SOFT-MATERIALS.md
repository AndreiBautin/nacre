# Slime, clay, and liquid metal

`src/core/materials/slime.ts` and `clay.ts` create the bounded bond solver in
`soft-body.ts`. Gravity and pointer displacement move actual particles; repeated
local distance constraints distribute those forces. Elastic gel keeps its rest
lengths. Clay yields its rest lengths once strain crosses the threshold, so an
edit changes the physical rest state. There is no camera or shader motion.

`liquid-metal.ts` uses unbonded particles, a rebuilt spatial grid, local repulsion,
cohesion and viscosity. The three starting drops fall, gather and can be pulled
apart. It has no rest shape. The frame supplies silver color and low roughness;
the renderer owns the optical result. All engines consume the shared packed
frame from `types.ts`, initialize from a caller-supplied seed, and receive dt and
pointer input through `step`.

`numerics.ts` bounds budgets and dt and sanitizes interaction scalars. `reset`
restores positions, velocities and, for clay, yielded bond lengths. Frame buffers
are stable across stepping and resets. Tests in `tests/soft-materials.test.ts`
check actual interactions, deterministic restoration of velocity history, bad
inputs and bounded long stepping. The full verify gate passed 87 tests and 11
architecture probes at this milestone.

These are artistic approximations. Gel bonds currently model a cohesive soft
body rather than polymer fracture/rejoining. Clay retains deformation but does
not yet add/remove volume. Metal is a pressure/cohesion approximation, not an
incompressible CFD solver. No visual quality is claimed from these core-only
tests: the new renderer and pointer composition are still pending integration.
