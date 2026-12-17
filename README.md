# NACRE

A browser sculpture studio for shaping Slime, Clay and Ice with brushes and cuts.

**Live demo:** [NACRE sculpture studio](https://liquid-sculpture-studio.andreibautin94.chatgpt.site)

Requires a current desktop browser with WebGPU. The exact deployed build remains unresolved.

**Verify:** `npm run verify`

**Engineering decision and tradeoff:** Give each material a separate browser-saved
workspace, retaining geometry and motion without server storage. Earlier mixed
artwork stays in the legacy archive rather than being imported into these scenes.
Bonded-particle behavior is an artistic approximation, not a scientific solver.

## Sculpting

Pick Slime, Clay or Ice and work with one material at a time. Move is selected
by default: drag to grab and reposition a patch. Sculpt builds the surface
outward; hold Shift while brushing to press inward. Knife stretches through
Slime, slices Clay steadily and scores Ice before it fractures. Smooth softens
bumps. Sculpt reshapes existing material rather than adding particles.
No login; each material autosaves independently in this browser. One Undo step
restores a complete stroke.

The browser edits real bounded particles and their bonds, with continuous local
brushes and progressive through-cuts. Saves retain the resulting geometry and
motion. Slime stretches and rejoins, clay resists quick pulls and yields under
deliberate work, and cold ice lands as solid
pieces whose intact bonds hold their shape. Cuts release independent fragments.
The same-origin stateless backend retains validated knife and thermal-impact APIs
for compatibility; it does not store your artwork.

Tools equip without changing matter. Left-drag the material to work it, right-drag
to orbit, and scroll to zoom. The normal mouse pointer stays visible. Bottom tabs
restore each separately saved material. Pause holds gravity while still allowing
explicit brush edits and cuts. No dropdowns, spell projectiles or canned test buttons.
Keys 1-3 select materials, P inspects particles, Space pauses and R resets with
Undo available. Reduced motion starts paused; hidden tabs stop simulation/GPU work
and end active gestures.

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

## Run it

Run `start-app.bat`, then open http://127.0.0.1:4386/.
Requires Node 24 and a current desktop browser with WebGPU. For development,
`npm ci` then `npm run dev` uses the same pinned port. `npm run verify` is the gate.
