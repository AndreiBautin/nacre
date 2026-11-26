# Slime, clay, and liquid metal

`src/core/materials/slime.ts` and `clay.ts` create the bounded bond solver in
`soft-body.ts`. Gravity and pointer displacement move actual particles; repeated
local distance constraints distribute those forces. Elastic gel keeps its rest
lengths. Clay yields its rest lengths once strain crosses the threshold, so an
edit changes the physical rest state. There is no camera or shader motion.

Gel receives a small periodic upward force in alternating local patches to keep
it subtly alive after settling. The force enters velocity before bond solving;
it never transforms the whole body. Its clock advances only through supplied
`dt`, stops with Pause, and resets with the material. Clay receives no idle force.
The pure solver's optional `idleStir` parameter allows an unforced comparison.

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

## Browser integration review

The local fullscreen stage now has persistent grabs. A start event stores a local
patch and its offsets; moving the cursor updates a target even if a fast drag
jumps beyond the brush radius. Release removes that constraint. Reset clears the
grab as well as positions, velocities and clay's plastic bond lengths. Tests
exercise that jump, hold and reset for all three engines. Actual browser dragging
was checked for gel; the other materials still need the same browser pass.

Gel starts as a low asymmetric mound and clay as a rounded block. A fixed
`targetY` on the playground camera centers the stage without changing the
archived editor's default camera basis. Surface reconstruction uses a larger
kernel and slightly smoother normals; none of this moves the camera over time.

## CPU measurements

Run `node scripts/benchmark-materials.mjs` from the repository root. It builds
only the pure scene registry into ignored `artifacts/benchmark/`, warms each
engine for ten frames and measures thirty solver frames. It leaves production
build output alone. Results include CPU/runtime and the scope of the measurement.

On the i5-10400F desktop with Node 24.18 under the current desktop load, at a
2048-point budget the mean solver times were 5.6 ms for gel, 4.3 ms for clay and
7.0 ms for metal. Metal initially took 46.6 ms: replacing string-keyed neighbor
maps with reusable numeric grid heads/links, avoiding unnecessary square roots
and using a second integration substep only on slow frames removed most of that
cost. At a 4096-point budget metal still took 17.3 ms before any rendering, so
that is deliberately not the default. These are solver measurements, not a
browser FPS or mobile performance guarantee.
