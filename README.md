# NACRE

Three interactive materials in a fullscreen WebGPU playground: stretch Slime,
shape Clay and fracture Ice.

Run `start-app.bat`, then open http://127.0.0.1:4386/.
Requires Node 24 and a current desktop browser with WebGPU. For development,
`npm ci` then `npm run dev` uses the same pinned port. `npm run verify` is the gate.

Each material has its own simulation rules. They share packed particle/mesh
buffers and a renderer, so changing material changes the behavior as well as
the shading. The camera moves only when you orbit or zoom.

Drag to interact, Shift for the scene's alternate action, right-drag to orbit,
and scroll to zoom. The controls reset, pause, inspect particles and enter
fullscreen. Keys 1, 2 and 3 select Slime, Clay and Ice; P toggles particles, Space pauses,
and R resets. Reduced motion starts paused; hidden tabs stop simulation and GPU work.

The main stage uses three unboxed, thin-rule bottom choices, matching the
portfolio's scene navigation. Removed material URLs return to Slime. The other
engines remain in source with their regression coverage; they are not exposed
by the playground. These local changes have not been published by this run.
The existing public release is at:
https://liquid-sculpture-studio.andreibautin94.chatgpt.site.

The Sculpture Archive control (`?studio=legacy`) preserves the existing IndexedDB and `.molt`, `.construct`
and `.nacre` backups. The new playground does not write project storage.
It is a static TypeScript/Vite app with no runtime dependencies, accounts,
telemetry, backend, or paid APIs. The simulations are artistic approximations.

See [architecture](docs/ARCHITECTURE.md), [testing](docs/TESTING.md),
[deployment](docs/DEPLOYMENT.md), [verification](docs/VERIFICATION.md),
and the [interview walkthrough](docs/INTERVIEW_GUIDE.md).
