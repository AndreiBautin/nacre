# NACRE

Liquid sculpture studio.

A cinematic liquid sculpture studio. Pull reflective liquid into new forms,
split and merge droplets, pin selected regions, and capture a clean 4K image.

Live: https://liquid-sculpture-studio.andreibautin94.chatgpt.site
Public access is verified in a fresh Incognito session; no account is needed.

Requires Node 24 and a desktop browser with WebGPU. Run `start-app.bat`, or
`npm ci` then `npm run dev`.
The local app uses http://127.0.0.1:4386. `npm run verify` gates changes.

The shape is particle state, not a fixed mesh: a GPU density field turns pieces
back into one surface when they meet. Four materials and seven editable starting
sculptures share the solver. Pause, undo, and selectively freeze to compose a moment.

The neutral gray gallery fills the viewport, with broad white softboxes and a
matte pedestal; controls float above it. Use F for browser fullscreen and H to
hide or restore controls. Starting sculptures are Sentinel, Bonsai, Serpent,
Phoenix, Oracle, and Impossible Knot.

Projects stay in this browser's IndexedDB. Export a `.nacre` backup to keep a
portable copy; clearing browser storage removes local projects. Local preview
and deployed origins have separate storage. Existing `.molt` backups still import.

The static TypeScript/Vite app has no runtime dependencies or paid APIs.
`npm run verify` includes production WGSL compilation/execution through Dawn,
core and IndexedDB tests, lint, formatting, and the production build. Tests need
a GPU adapter (or software Vulkan on Linux). Native GPU tests do not replace
browser interaction checks.

See [architecture](docs/ARCHITECTURE.md), [testing](docs/TESTING.md),
[deployment](docs/DEPLOYMENT.md), and [current acceptance evidence](docs/VERIFICATION.md).

Fresh workspaces open with a Slime ribbon. NACRE retains the existing local database and accepts legacy .construct and .molt backups; new downloads use .nacre.

Mercury ripples with moving silver reflections; Aurora flows in teal and violet.
Both animate while the fluid is paused. The camera and particle state stay still.
Reduced motion holds the finish still. Chrome, Gold, Glass and Pearl remain available.

Slime is the default: translucent, viscous particles sag and settle under their own
weight. Pause holds the shape; frozen regions stay pinned. Pulling updates
the elastic resting shape, so edits do not snap back. The camera stays put.
Gentle local stirring keeps small regions slowly moving after settling;
the whole sculpture does not pulse or rotate. Reduced motion disables automatic playback.

# Material playground preview

The ten-material redesign is in progress. Start the app with the existing
`start-app.bat`, then visit `http://127.0.0.1:4386/?playground=1` for the experimental
fullscreen stage. Three material engines are integrated locally so far; the
remaining scenes are being built in isolated worker checkouts. The regular URL
still opens the saved sculpture editor. This preview has not been deployed.
