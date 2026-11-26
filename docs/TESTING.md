# Testing

Run npm run verify: typecheck, lint, format:check, test, build.
Use npm run test:watch while developing and test:coverage for inspection.
CI and .githooks/pre-push execute the same gate. The documented emergency
escape is git push --no-verify; it does not authorize deploying unchecked code.

Prioritize silent failures: unbounded allocations, malformed imports, frozen
anchor drift, save round trips, and history correctness. Browser QA must
exercise actual GPU rendering and interaction on the user's machine.

The current suite has 77 checks across config, project/storage, gesture, and
GPU test files. The GPU suite uses the production WGSL and render adapter via
Dawn's Node bindings. It fails if no GPU adapter exists; CI installs software
Vulkan rather than silently skipping graphics tests. Render artifacts are
written under ignored artifacts/. Vite excludes this directory from its
watcher to avoid Windows EBUSY crashes when image viewers lock QA output.

`node scripts/benchmark-gpu.mjs` measures native offscreen rendering separately
from browser FPS. `node scripts/preview-sculptures.mjs` renders sculpture
concepts for design review; it does not select the final release lineup.

Chrome acceptance evidence and remaining checks are in VERIFICATION.md. No
native test result is used as a claim that a live-origin workflow passed.

## Deliberately not tested

Do not unit-test CSS styling or mirror every handler. Judge the rendered
materials, surface quality, and usability through real browser inspection.
Hardware performance is measured locally, not asserted as a universal CI
number. Scientific CFD accuracy is outside this artistic simulator's scope.

Animated-material tests compare actual GPU images at different times, require
visible pixel changes, and verify identical particle readback and camera state.
Repeated time produces the same still; classic Pearl remains static across time.
All seven material names round trip through project validation and backups.

Slime tests step the actual production solver: positions must deform but remain
bounded, a frozen anchor must stay exact, Pause must hold all particles, and a
pulled edit must remain in its new region rather than snap back. GPU-rendered
before/after frames are written to artifacts/. Browser interaction was not
rechecked for this change to avoid reactivating screen capture on the desktop.

With idle stirring disabled, Slime compares trajectories at unrelated presentation times: geometry must
be identical. A supplied impulse must lose total kinetic plus elastic energy,
so a recurring clock-driven wave cannot regress unnoticed.

The enabled idle-motion regression advances past initial settling, then requires
both bounded particle movement and visible pixel changes over another two
seconds with an unchanged camera. This catches the former settles-then-static
behavior while limiting exaggerated displacement.

# Material playground work in progress

`tests/soft-materials.test.ts` checks deterministic initialization/reset,
interaction-driven particle changes, bounded stepping and invalid numeric input.
`tests/material-renderer.test.ts` runs the production shader paths on native
WebGPU and captures ignored PNGs under `artifacts/materials/`. It exercises
connected volumes, opaque grains, translucent bubble/vapor rendering and indexed
triangles, and rejects GPU validation errors. This checks real rendered pixels;
it does not prove the interactive browser composition or its performance.

Browser pointer capture, fullscreen entry, responsive overlay layout and physical
monitor layout have not yet been verified for the experimental route. These
need a browser QA pass once the remaining material engines are integrated.
No DOM text snapshots are added: they would mirror markup without checking the
visual or physical behavior the project is intended to demonstrate.

The first browser pass confirmed the local stage loads fullscreen and renders
gel at approximately 60 FPS on the desktop. It exposed fast drags leaving the
brush, which is now covered by persistent-grab regression tests for gel, clay and
metal; gel's actual deformation was subsequently observed in Chrome. Clay,
metal, new worker scenes, reset/pause controls and responsive layout still need
their final browser QA. `node scripts/benchmark-materials.mjs` measures CPU solver
cost separately from rendering and records the current environment; timing is
not asserted in CI because desktop/GPU contention would make it unreliable.

All seven integrated scenes are now rendered through the production pipelines in
native tests and compared with their empty stage; a bright background alone is
not enough to pass. Particle inspection must change rendered pixels, preserve
simulation positions and restore the cached paused volume byte-for-byte.
