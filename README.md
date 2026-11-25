# CONSTRUCT (working title)

A cinematic liquid sculpture studio. Pull reflective liquid into new forms,
split and merge droplets, pin selected regions, and capture a clean 4K image.

Deployment target: https://liquid-sculpture-studio.andreibautin94.chatgpt.site
(not yet published). No account is needed for the planned public release.

Requires Node 24 and a desktop browser with WebGPU. Run `start-app.bat`, or
`npm ci` then `npm run dev`.
The local app uses http://127.0.0.1:4386. `npm run verify` gates changes.

The shape is particle state, not a fixed mesh: a GPU density field turns pieces
back into one surface when they meet. Four materials and six editable starting
sculptures share the solver. Pause, undo, and selectively freeze to compose a moment.

The Matrix-inspired scene fills the viewport; panels float above it. Use F for
browser fullscreen and H to hide or restore the controls. The current draft
sculptures are Sentinel, Bonsai, Serpent, Phoenix, Oracle, and Impossible Knot.
Their selection and the replacement name remain open for design review.

Projects stay in this browser's IndexedDB. Export a `.construct` backup to keep a
portable copy; clearing browser storage removes local projects. Local preview
and deployed origins have separate storage. Existing `.molt` backups still import.

The static TypeScript/Vite app has no runtime dependencies or paid APIs.
`npm run verify` includes production WGSL compilation/execution through Dawn,
core and IndexedDB tests, lint, formatting, and the production build. Tests need
a GPU adapter (or software Vulkan on Linux). Native GPU tests do not replace
browser interaction checks.

See [architecture](docs/ARCHITECTURE.md), [testing](docs/TESTING.md),
[deployment](docs/DEPLOYMENT.md), and [current acceptance evidence](docs/VERIFICATION.md).
