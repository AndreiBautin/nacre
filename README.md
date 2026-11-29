# NACRE

Pick Slime, Clay or Ice and work with one material at a time. Shape it by hand,
drag a minimal cutting cursor through it, or aim fireballs and frost at its surface.
No login; each material autosaves independently in this browser. Undo keeps the
pre-edit sculpture.

Run `start-app.bat`, then open http://127.0.0.1:4386/.
Requires Node 24 and a current desktop browser with WebGPU. For development,
`npm ci` then `npm run dev` uses the same pinned port. `npm run verify` is the gate.

The browser animates bounded particles under gravity. The same-origin backend
computes localized blade cuts and thermal impacts from a validated snapshot; it
does not store your artwork. Slime stretches and rejoins, clay yields and keeps
dents, ice bonds fracture, and refreezing bonds nearby melted ice in its new shape.

Drag with Sculpt to shape, right-drag to orbit, and scroll to zoom. Bottom choices
switch between separately saved materials. Tool choices equip without applying
an effect: drag Knife across the material, or click its surface to cast Fireball
or Frost. Tools use a consistent balanced strength, with no power dropdown.
Missed shots leave the artwork unchanged.
Keys 1–3 select materials, P inspects particles, Space pauses and R resets with
Undo available. Reduced motion starts paused; hidden tabs stop simulation/GPU work
and cancel unfinished tests.

The public Site is:
https://liquid-sculpture-studio.andreibautin94.chatgpt.site.

The Sculpture Archive control (`?studio=legacy`) preserves the existing IndexedDB and `.molt`, `.construct`
and `.nacre` backups. Earlier mixed artwork remains untouched in its original
`nacre-physical-sculpture-v1` browser key; the new workspaces use separate keys.
It is retained for compatibility, rather than imported into a single-material scene.
Legacy material engines and their tests remain in source. TypeScript/Vite builds
the frontend and a stateless Worker; no accounts, database, telemetry or paid API.
Bonded-particle materials and thermal thresholds are artistic approximations,
not a scientific fluid, fracture or kiln solver.

See [architecture](docs/ARCHITECTURE.md), [testing](docs/TESTING.md),
[deployment](docs/DEPLOYMENT.md), [verification](docs/VERIFICATION.md),
and the [interview walkthrough](docs/INTERVIEW_GUIDE.md).
