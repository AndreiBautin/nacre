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
