# Liquid sculpture studio invariants

- Follow docs/DESIGN-BRIEF.md and the approved docs/PLAN.md.
- docs/DESIGN-REVISION.md supersedes their name, theme, layout, and preset details.
- NACRE is the display name. Preserve the legacy IndexedDB name
  and .molt import compatibility when changing the visible identity.
- Run npm run verify before reporting completion and before publication.
- Finish visible browser work with the left-monitor Chrome window in browser-level fullscreen (F11). Preserve the other monitor's CLI view. Two active providers get equal-height panes; do not reserve space for a provider that has not started. Use the actual interactive provider CLI, and verify edits or commits before describing a worker as making implementation progress.
- Core owns project/simulation rules. Platform owns browser/GPU/storage APIs.
- Frozen particles retain their exact anchors; do not implement freeze as a
  visual material switch or stop motion globally for partial freeze.
- Never replace split/merge fluid with a fixed-topology wobbling mesh.
- Validate imported snapshots as unknown and cap memory allocations.
- Latest approved direction adds a real stateless physics backend: no secrets,
  accounts, telemetry or paid APIs. Browser saves are the only durable state.
  `core/physical-sculpture.ts` is the mixed sculpture; `server/worker.ts` owns
  bounded destructive-test requests. Preserve all legacy engines/archive data.
  The build keeps Vite assets and emits the same-site Worker at dist/server.
- Use structured logging and injected clock/random/IDs.
- Preserve Site identity in .openai/hosting.json.
- Maintain start-app.bat with CRLF and port 4386 everywhere.
- Commit at coherent verified milestones. No subagents are required.
- The pre-push hook runs the deployment gate, which includes npm run verify.
  Do not replace it with a bare verify: Vite rebuilds dist and erases the
  commit/hash record required by the archive's live provenance check.

- The November 28 single-material direction supersedes the mixed playground.
  Bottom tabs switch independent Slime/Clay/Ice saves and undo histories. Never
  overwrite another material or the older mixed-save key. Tools equip on selection;
  knife gestures apply the shared core rules synchronously in the browser;
  fire/frost gestures send bounded localized impacts to the stateless backend.
  Preserve the old API and archive formats. Reset affects only the active material.

- Slime uses elastic particle physics while playing, including on startup. Pause holds its actual particles still. Other animated finishes use shading. Never auto-orbit the camera; frozen anchors stay exact. Keep legacy material indices stable.

- Slime idle motion uses weak, localized physical impulses after the user requested continued subtle motion. Never scale, rotate, or displace the whole body procedurally. With idle stirring disabled, supplied energy must decay naturally. Keep the material viscous and translucent.

- Cold ice must keep a solid component shape during ordinary gravity and floor
  contact. Base components on intact cold-ice bonds so cuts release independent
  pieces; never lock all ice together or disable gravity. Manual edits and reload
  establish the current editable reference, not the original seed. Melted ice and
  the other materials retain their own behavior and existing save identities.

- Unfired clay should hold its form more firmly at rest while remaining
  moldable under deliberate work. Do not make it an ice-like rigid body or let
  retained edits spring back. Keep brush, Move, knife and smoothing behavior,
  save identities, and the established Slime and Ice responses intact.

- The latest knife direction uses the normal mouse pointer, without a cutting line
  or trail, including during a drag. No custom cursor or knife model. Screen endpoints
  project through the actual sculpture bounds; cutting sweeps through its depth
  while remaining bounded along the stroke. Keep the former GPU blade modules
  and tests preserved outside the main UI import graph.

- Never put the knife behind a network wait or spell-flight delay. Local cuts use
  the same core rules as the retained server knife API, copy before changing,
  checkpoint only actual changes, and preserve per-material saves and Undo.
- The latest knife feel is progressive during contact, not an instant release
  cut. `progressive-knife.ts` plans from its owned baseline but applies only new
  deltas to live physics. Slime stretches, clay yields, ice scores then fractures.
  Do not restore frozen snapshots over solver motion or replay separation on
  repeated samples. One Undo covers contact plus settling; cancelling drops
  future work without reverting or completing unseen cuts in another workspace.

- A complete through-cut must physically detach and visibly separate whole
  pieces; opening a local groove alone is insufficient. Partial strokes remain
  local. Preserve internal piece shape, matter, saves and Undo. Slime may rejoin
  when the separated surfaces are deliberately brought back into contact.

- The latest approved main toolkit is Move (default), Sculpt, Knife and Smooth. Pinch was
  rejected after use and must not return to the main UI. Smooth is a continuous
  local particle/bond edit, not a thermal action or canned effect. Preserve the old thermal API and projectile modules outside the main
  UI import graph. Brush contact must not also invoke the hand/pull interaction.
  Manual brush edits work while paused; one Undo checkpoint covers each stroke.
- Move keeps the original weighted grab/pull and is selected on every page load.
  Clay must offer distinctly heavier resistance than Slime to the same brief
  pull while remaining movable under sustained work. Do not approximate this
  with input delay, more gravity or globally weaker pointer controls. Preserve
  the Slime and Ice paths and the knife's existing material-specific contact.
  Sculpt is a separate local surface brush: raise outward, Shift to press inward.
  Never relabel the Move operation as Sculpt or bring back the rejected Pinch UI.
