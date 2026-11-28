# NACRE

Sculpt slime, clay and ice together, then drop, launch, crush, slice, heat or
freeze your creation in the same fullscreen WebGPU scene. No login; artwork
autosaves in this browser. Undo keeps the pre-edit sculpture.

Run `start-app.bat`, then open http://127.0.0.1:4386/.
Requires Node 24 and a current desktop browser with WebGPU. For development,
`npm ci` then `npm run dev` uses the same pinned port. `npm run verify` is the gate.

The browser animates bounded particles under gravity. The same-origin backend
computes destructive tests and thermal changes from a validated snapshot; it
does not store your artwork. Slime stretches and rejoins, clay yields and keeps
dents, ice bonds fracture, and refreezing bonds nearby melted ice in its new shape.

Drag to sculpt, right-drag to orbit, and scroll to zoom. Bottom choices select
a material brush without replacing the sculpture; Sculpt all clears the filter.
Choose Gentle, Hard or Extreme for a test, then keep shaping the result or Undo.
Keys 1–3 select brushes, P inspects particles, Space pauses and R resets with
Undo available. Reduced motion starts paused; hidden tabs stop simulation/GPU work
and cancel unfinished tests.

The public Site is:
https://liquid-sculpture-studio.andreibautin94.chatgpt.site.

The Sculpture Archive control (`?studio=legacy`) preserves the existing IndexedDB and `.molt`, `.construct`
and `.nacre` backups. The mixed sculpture uses its own browser-storage namespace.
Legacy material engines and their tests remain in source. TypeScript/Vite builds
the frontend and a stateless Worker; no accounts, database, telemetry or paid API.
Bonded-particle materials and thermal thresholds are artistic approximations,
not a scientific fluid, fracture or kiln solver.

See [architecture](docs/ARCHITECTURE.md), [testing](docs/TESTING.md),
[deployment](docs/DEPLOYMENT.md), [verification](docs/VERIFICATION.md),
and the [interview walkthrough](docs/INTERVIEW_GUIDE.md).
