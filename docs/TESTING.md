`slime-split.test.ts` independently follows a settled, translated full-size slime
through a screen-mapped cut and subsequent physics steps. It rejects a thin
ribbon, early rejoining and surviving negative-side bonds through an on-plane
particle, while preserving that particle's positive-side bond and local nicks.

The full-slice test in `material-renderer.test.ts` uses the actual production
volume renderer on native WebGPU. It starts with one substantial silhouette,
requires two after a full slime cut with a clean 24-pixel central gap at
512 by 384, then requires two again after 900 real solver steps (15 seconds). A second
case settles the body for 600 steps first and cuts from the normal oblique
interactive camera, then checks the rendered halves after another 900 steps. Captures under
`artifacts/materials/slime-*-slice.png`, `slime-two-cut-pieces.png` and
`slime-cut-after-playing.png` are generated locally. The test failed on the
previous slit implementation with one connected silhouette. It does not replace
native browser acceptance or assert a pixel-perfect golden image.

`immediate-cut.test.ts` compares synchronous local cuts against the real server
route, including copy ownership, misses and Undo safety. No network response is
needed to display a knife cut. Timing observations are external diagnostic
evidence, not machine-dependent pass/fail thresholds in the test suite.

`cut-gesture.test.ts` carries a screen drag through the real `/api/sculpt` route
for Slime, Clay and Ice under a translated scene and rotated camera. It verifies
bond opening, visible face separation, identity/thermal preservation, background
misses and the untouched far half of a short cut. Unbonded contact regressions
reject particles far apart along the stroke or view, even when their signed
sides are close.

The screen-to-cut regressions in `cut-stroke.test.ts` cover actual sculpture
bounds, perspective, rotated views, offsets, final endpoints and invalid drags.
The cut depth tests exercise material behind the stroke plane and finite misses.
Native browser acceptance remains separate from these mathematical checks.

# Testing

`knife-renderer.test.ts` executes the real blade WGSL on native WebGPU. Readback
protects transparent surroundings, bounded silhouette, visible highlights,
fixed tip alignment under roll, changed shading and safe draws after disposal.
It saves rest/tilt PNGs under `artifacts/knife` for visual review. Pointer helpers
cover bounded roll and reduced-motion behavior. These checks do not judge beauty
or certify high-DPI sharpness; actual tool use is reviewed separately in Chrome.
This retained renderer is no longer used by the normal-pointer cutting UI.

The single-material revision adds `material-workspaces.test.ts`: independent
homogeneous state, saved damage/temperature/fired progress, invalid cross-material
saves, corrupt/blocked storage, and preservation of the earlier mixed key.
Direct-tool tests protect bounded local cuts and thermal impacts, misses and HTTP
validation. Native interaction and appearance require separate acceptance; unit
tests cannot establish that a blade looks or feels convincing. The model remains
an artistic bonded-particle approximation, without chemical combustion or a
resolved knife/fluid collision mesh.

The mixed revision adds `physical-sculpture.test.ts` for bounded deterministic
matter, valid topology, real gravity/grabs, damage persistence, thermal phase
changes, refrozen bonds, firing irreversibility and HTTP rejection.
`sculpt-persistence.test.ts` protects copied bounded undo, browser-save isolation,
storage denial, actual server transport, response bounds and matter identity.
The native material-renderer test draws the mixed field and checks distinct
green/lilac/ice regions and a changed fired-clay response, alongside GPU errors.
Two planted imports prove the new server-to-core dependency boundary.

These protect behavior, not scientific accuracy. The bonded model approximates
elasticity, plastic yield, fracture and welding; coarse particles and a finite
density grid limit thin cuts and small details. GPU pixels do not establish
beauty or browser interaction. Native acceptance is recorded separately.

`npm run verify` runs typecheck, lint, format:check, test and build. The same
gate runs before a push and inside the deployment archive preparation. CI uses
`npm ci`, audits dependencies, scans source history, and runs the gate with
software Vulkan. Local tests use Dawn's native WebGPU binding; absence of an
adapter is a failure, not a skipped graphics test.

The density material/export test keeps every 1024-by-768 material capture and
the 3840-by-2160 export. Its bounded deadline is 120 seconds on Linux software
Vulkan and 30 seconds elsewhere: the first GitHub source-mirror run exceeded
the desktop deadline on its software adapter. This changes the time budget,
not the resolution, assertions or adapter requirement. The revised Linux run
must be checked separately from a local Windows gate.

## What the checks protect

- Playground curation tests protect the offered Slime/Clay/Ice order, numeric
  selection and the fallback for removed or unknown scene URLs. The full
  internal registry remains under simulation and GPU coverage, even for engines
  no longer offered in the UI. Tab appearance, focus and actual scene switching
  also require native acceptance; source checks alone do not prove the layout.

- Entry tests cover the first-frame reveal, immediate failure and reduced-motion
  paths, persisted restoration and the bounded fallback. They check that the
  document supplies the boot background and the return anchor precedes the brand.
  The fade's appearance and fullscreen navigation require native browser review.

- Core tests exercise real material positions: deterministic seeds and reset,
  invalid numeric input, bounded allocations/stepping, persistent fast grabs,
  clay yield, magnetic alignment, bubble popping, smoke advection, cloth pins
  and gusts. They do not infer physics from a changing shader image.
- Native GPU tests execute the production renderer and WGSL. Every registered
  material must differ visibly from its empty stage, with no validation errors.
  Empty-stage captures check the portfolio's display RGB `(3, 9, 7)` across
  both playground draw paths and camera angles. This replaces the superseded
  pearlescent gradient/contact-pool expectations; material checks remain.
  Additional checks cover matte clay, mesh transmission, distinct draw paths,
  particle inspection without state changes, and exact cached paused rendering.
- The archive suite retains import/storage round trips, bounded unknown input,
  undo history, frozen anchors, split/merge behavior, captures, and legacy
  material compatibility. Position checks accept the float32 workspace edge
  `Math.fround(2.9)` on each axis, including a Dawn readback of a decimal 2.9
  anchor, and reject the next float beyond that edge. They still reject
  nonfinite values, bad freeze flags, and out-of-range sizes. They do not apply
  the moving-particle solver clamp of 2.65, and they do not change ten-scene trays.
- Eleven deliberate lint violations prove that architecture boundaries, ambient
  services, raw logging, storage and configuration restrictions actually fail.
- `scripts/check-secrets.mjs` scans reachable commits, the index and working
  tree for known credential/private-key patterns. It prints paths only. A local
  isolated Git fixture proved rejection of working, staged and deleted-history
  fake credentials without printing their values. This is pattern detection,
  not proof that arbitrary sensitive prose or every possible credential is absent.

Artifacts go to ignored `artifacts/`. Run `node scripts/preview-materials.mjs`
to regenerate the checked-in material thumbnails and social preview from actual
simulation/rendering. `node scripts/benchmark-materials.mjs` records CPU solver
timings, runtime and CPU separately from browser FPS. It does not rebuild `dist`.

The integrated ten-scene gate passed 146 tests in 12 files on November 25.
Run it again after changes. Browser QA has checked local gel/clay/metal dragging,
magnetic chains, foam interaction, smoke framing, pause/reset and particle
inspection. Final silk interaction and live-origin acceptance remain pending.
Playground gestures have one pointer owner. Primary drag shapes the material,
right-drag orbits, and Shift selects the secondary action. Other mouse buttons
and later pointers cannot steal or end that stroke. Blur, a hidden page, and
lost pointer capture queue one zero-delta phase `end` and do not reset the
solver. Repeating that cancellation does not queue another end. Paused and
hidden frames do not step, so they add no simulated time. A start and end
queued while paused are applied together on the next playing frame and finish
on `end`, including silk, clay, and magnetic contacts. Hover materials still
follow an uncaptured pointer when no gesture is owned. Native browser touch
and appearance acceptance remain pending.
Material keys are bound through `bindMaterialShortcuts`. Numeric events resolve
through the curated list: 1–3 select Slime, Clay and Ice; other number keys do
nothing in the playground. R, P or Space runs once. Key repeat, modifier chords, `defaultPrevented` events,
and editable fields do not reset, pause or switch materials. Space and Enter
on a focused button stay with that button. The fullscreen control copies its
label, title and pressed state from `fullscreenchange`, including Escape and
other external exits. A missing or rejected fullscreen promise leaves that
control unchanged and does not report success. These checks use injectable
event targets. Native browser shortcut and fullscreen acceptance remain pending.
Playground GPU failure is terminal and idempotent through `createPlaygroundFailure`
and `guardSimulationCommands`, wired the same way as the page. A repeated
failure does not release the gesture again, add another Reload, or replace the
first message. A held contact is ended once. Material, reset, pause, and
particle keys do nothing afterward. Later status writes, including a fullscreen
unavailable report, leave `GPU DISCONNECTED` in place. The injected Reload
callback still runs. The archive link is not one of the disabled controls.
Healthy shortcuts still run before failure. Native GPU device-loss and browser
acceptance of this disconnected stage remain pending.
Sand/ice regression checks cover budget-aware dune volume, grain support and
settling, fracture/end semantics and resting fragments. GPU tests distinguish
crystalline transmission from the old chalk-like shading and silk satin from
the glass branch. The current URL-confidence restriction blocks further native
browser review; no alternate driver is used to work around it.
Current evidence belongs in [VERIFICATION.md](VERIFICATION.md).

The full-slice GPU regression also settles real Slime against the floor and
back wall, projects an oblique screen gesture, and requires two substantial
reconstructed silhouettes. This catches intact-looking cuts caused by a rigid
piece having no room along the exact blade normal; centred seeds alone miss it.
The old 91cabb6 implementation fails that case with one silhouette.

Cut-save scheduling tests verify that no serialization happens before the frame
opportunity, repeated cuts coalesce to the latest state, and a lifecycle flush
invalidates old callbacks even when a new workspace queues another edit.

## Direct sculpting brushes

`sculpt-brush.test.ts` exercises actual Pinch and Smooth outcomes: gathering in
the view plane, reduced neighbourhood roughness, untouched distant particles,
no new bonds between disconnected pieces, preserved matter/thermal identities,
valid bounds and a changed frame that remains edited under the solver. The real
folded seed has an empty centre; the integration fixture aims at a real particle
like the browser picker rather than accidentally checking an empty-space miss.
`sculpt-frame.test.ts` verifies continuous contacts, paused brush edits without
gravity, hidden input and isolation from the hand/pull operation. Native preview
checks cover both brushes and one Undo per stroke on paused Clay. Final public
acceptance is recorded separately in the control receipt.

## Move and surface building

Frame-composition tests keep Move on the original grab interaction and verify
that Sculpt maps ordinary contact to raise and Shift contact to carve, with the
outward camera direction and no grab or gravity pass while paused. Changing the
modifier on a stationary contact changes the next brush sample. Domain tests
check the resulting local bulge/dent, falloff, unchanged remote matter, bounded
positions and retained edits. Native browser checks are recorded separately.

## Clay firmness

Weight acceptance compares identical geometry under identical pointer input
across Clay and Slime. Measure the first few frames, sustained movement and
release separately: a material can hold its resting shape while still responding
like weightless gel to a tug. A heavier response must remain editable and keep
saved geometry. These comparisons assess artistic interaction, not calibrated mass.

Firmness checks compare actual settling and retained geometry, rather than
asserting tuning constants. Deliberate molding, brush edits and cutting must
remain functional; material identity, thermal state and valid bounds must be
preserved. Numeric acceptance and native feel checks are recorded separately.

## Solid ice settling

Drop tests compare actual cold-ice particle geometry before and after gravity
and floor contact. They check shape retention, bounded settling, independent cut
pieces, editable reference geometry and melted-ice eligibility. Existing knife,
brush, thermal, save and legacy-engine tests remain part of the full gate.
Native renderer acceptance is separate from these numerical checks.

## Progressive knife contact

Progressive knife tests check actual intermediate geometry, damage, bounded
eventual separation and material differences. `knife-contact.test.ts` checks
that edits occur before release, one Undo spans the settling tail, dense pointer
events coalesce, misses create no checkpoint and cancellation cannot spill work
into another material. Native visual acceptance remains separate: these tests
do not establish the subjective feel of slicing or touch input.

## Deliberately not tested

CSS layout and the playground's inline pointer handlers are checked through
rendered interaction in Chrome. Entry tests inspect only critical boot markup
and the return control's size contract, not computed layout. Shortcut and
fullscreen behavior is covered through the extracted binders.
Native graphics tests do not prove browser pointer capture or physical monitor
placement. Timing is measured locally rather than asserted against a universal
CI threshold; software rendering and desktop contention differ substantially.
No mobile performance or cross-browser support claim is made without testing.
Scientific CFD accuracy, polymer fracture and cloth self-collision are outside
this artistic demo's scope.
