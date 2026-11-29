# Acceptance evidence

## Heavy clay interaction

On the preceding release (653fe0a), identical 1247-particle geometry and a
0.65-unit pointer step moved the Clay centroid by 0.161 units in the first frame
and 0.617 after three, compared with Slime's 0.161 and 0.627. This near-identical
initial response explains why better settling did not yet establish weight.
The next correction must show a distinct quick-tug response and useful sustained
manipulation. Actual measurements, integrated checks and native acceptance are
recorded with the published commit in the external control receipt.

## Clay firmness

Before this correction the untouched 1247-particle Clay seed settled from a
height span of 1.843 to 0.567 after 240 steps at 60 Hz. Acceptance must show more
body at rest while deliberate molding, cutting and smoothing still work, and
saved edits remain intact. The integrated gate, measured response and native
acceptance for the exact published commit are recorded in the external control
receipt after completion.

## Solid ice settling

The pre-change 1247-particle ice seed fell from a height span of 1.843 to 0.298
after 240 steps at 60 Hz, while its intact bonds fell from 12,379 to 9,885.
This is a physical collapse, not only an animated shading issue. The corrected
drop, independent fragments, editable reference shape and thermal behavior must
pass the integrated gate; final before/after measurements and native acceptance
are recorded in the external control receipt after completion.

## Progressive material knife

The contact path now deforms and separates actual matter during the drag instead
of applying a complete cut on release. Slime, Clay and Ice have distinct damage
and movement responses. The shared instantaneous helper and backend API remain
compatible. Automated and native acceptance for this revision, including the
exact published commit and any limits, are recorded in the external control
receipt after the integrated gate passes.

## Separate Move and Sculpt

Move retains the former grab/pull operation and is the page-load default. The
new Sculpt brush raises local existing material toward the viewer, with Shift
pressing inward; the smooth falloff changes the surface profile. It does not
add or delete particles. The brush uses the existing local rest-length, Undo
and per-material save path. Final integrated gate, native checks and publication
are recorded in the control receipt after completion.

## Sculpting toolkit

The main toolbar now offers Sculpt, Knife, Pinch and Smooth. Pinch gathers local
particles toward the view axis; Smooth relaxes intact-bond neighbourhoods. These
are continuous local geometry edits with per-stroke Undo and material saves.
Thermal service routes and the archived projectile modules stay compatible but
are outside the main UI import graph. Native local Chrome checks on paused Clay
confirmed both gestures changed the rendered surface and each Undo restored it.
The public deployment, gate and final acceptance are recorded in the control
receipt after completion.

## Continuous knife interaction

The prior knife held the simulation while tracing a stroke, then serialized a
validated save before the next frame. A local settled-Slime benchmark measured
24-42 ms for cut, Undo copy, engine adoption and serialization together. The
knife no longer holds the solver, and cut saves are coalesced after a frame
opportunity with synchronous lifecycle flushes. Parser and cut planning timing
evidence and final native acceptance are kept in the external control receipt.
These CPU measurements are not a universal browser-frame-rate guarantee.

## Floor and wall split regression

Native acceptance exposed a case the centred seed did not cover: a settled
sculpture against the floor and back wall. The oblique blade normal had small
vertical/depth components that pinned both rigid halves, leaving no visible
opening even though the cut severed bonds. The added production-renderer case
failed on 91cabb6 with one substantial silhouette. Its result after correction
and the saved-sculpture browser check belong in the external control receipt.

## Full physical slime split

The previous immediate cut produced a narrow groove. A new production-renderer
regression reproduced the failure as one connected silhouette. The topology
correction passes: two substantial reconstructed pieces, a clear gap and two
pieces after 900 physics steps (15 seconds), including a settled oblique-view
case. Domain tests check matter and temperature
preservation, internal shape, partial strokes, unrelated fragments and settling.
A later native check showed a narrow opening could close as soft faces spread;
the final through-cut clearance targets ten radii, still limited by whole-piece
room. This increases physical space rather than changing the renderer. Native
acceptance and the exact final gate are recorded in the control receipt.

## Immediate local cutting

The prior implementation displayed a cut only after a full snapshot made a
server round trip. Knife cuts now apply the same deterministic core rules
synchronously on release, with independent copies and the existing Undo/save
path. Fire/frost and the stateless knife API remain available on the backend.
Native and live acceptance results are recorded in the external control receipt.

## Latest November 28 correction: no cutting trace

The user rejected the drag line too. The cutting overlay and its SVG are removed
entirely; the normal pointer remains visible and real physical cutting is
unchanged. Earlier references to a drag preview below are historical.

## November 28 normal mouse and through-body cutting

Removed the custom cutting mark and cursor hiding. A faint straight line appears
only while dragging; it previews the same press-to-release pass sent to the
backend. Actual sculpture bounds and pointer rays determine its plane, and
the bounded blade sweep reaches through the body instead of a shallow 0.3 band.

Native Chrome local acceptance: on the settled Clay workspace, pause, equip
Knife, drag vertically from background through the body. The rendered clay
opened into two visible faces, the service reported a changed sculpture, and
Undo restored the original body. The native pointer remained visible with no
knife model or resting mark. Production refresh is recorded in the external
control receipt after publication.

## Earlier November 28 cutting cursor (superseded)

The user rejected the rendered knife as visually excessive. That revision used a one-pixel, 18-pixel-long neutral cutting mark and a faint stroke line.
No blade canvas, shader, material, handle or GPU allocation remains in the main
tool view. The prior renderer and tests stay preserved outside its import graph.
Physical cutting, material saves and Undo are unchanged. The rendered-blade
acceptance below is historical and does not describe the current cursor.

## November 28 rendered sculpting blade

The integrated revision passed `npm run verify`: 209 tests in 24 files,
including actual blade WGSL compilation/readback and the existing material GPU
checks. The blade shares the stage device, has a bounded 160-by-210 transparent
canvas, uses the material renderer's ACES/display response and four subpixel
samples for the outline, and redraws at most once through the existing stage
frame. Native captures record rest and both rolled views under `artifacts/knife`.

Fullscreen Chrome on port 4386 showed the pearl/silver blade with a seamless
dark grip against the Clay scene, with no wooden handle, rivets or opaque canvas
rectangle. The tip stayed at the end of a real drag; the local cut changed Clay
and enabled Undo. Undo restored the prior sculpture and the tool hid when moving
to the controls. The blade remained visible after a cut while the scene was
paused. The stage showed 1,247 particles and about 60 FPS before pausing.

The blade is shaded three-dimensional geometry in a transparent overlay, not an
object in the world's depth buffer. Cutting still uses the existing bounded
stroke proxy. High-DPI sharpness, mobile/touch and device-loss acceptance remain
unchecked. This is local desktop evidence; publication provenance and the final
public refresh belong to the external control receipt.

## November 28 single materials and direct tools

The integrated code passed `npm run verify`: 206 tests in 23 files, strict
typecheck, lint, formatting, secret/boundary probes, native D3D12 WebGPU readback,
and client/Worker builds. Seven added core regressions reproduce the former
invisible/rejoining knife cut and invalid frost bond order on the original code.
Frost pair lookup is now O(bonds + nearby particles squared), rather than scanning
all bonds for every pair. All previous engine and archive tests remain.

Native Chrome at loopback port 4386, in the existing fullscreen project tab,
showed homogeneous Slime, Clay and Ice workspaces. Choosing a tool caused no
effect. A visible knife dragged through Clay opened a local groove, which remained
visible after reload while the sculpture resumed settling under gravity. An aimed
fireball was observed in flight from the held orb to the material; the API result
enabled Undo, and Undo reported restoration. An aimed Frost request completed and
enabled Undo. Switching from edited Ice to fresh Clay and back retained the Ice
artwork. The displayed count stayed at 1,247 particles and about 60 FPS on this
desktop; this is an observation, not a performance guarantee.

Each knife gesture is a straight bounded blade pass from press to release, applied
on release, not a resolved curved knife mesh. Thin grooves are limited by the
particle/density resolution; soft pieces may join again when brought into contact.
Fire and Frost use artistic thermal thresholds, without combustion chemistry.
Mobile/touch, live reduced-motion changes, device-loss recovery and long sessions
were not accepted in the browser. Earlier mixed artwork stays in its old browser
key, not imported into the new material workspaces. Publication provenance and
post-publication browser evidence are recorded separately in the control receipt.

## November 28 mixed sculpture and stateless tests

Baseline verify passed 172 tests across 18 files, including native WebGPU.
The integrated revision then passed 185 tests across 20 files, strict typecheck,
lint, formatting, secret scan, planted architecture probes and client/Worker
builds. Built-artifact checks additionally exercise real HTML, hashed JS, HEAD,
missing-resource/method handling, API health and malformed-action rejection.

Native fullscreen Chrome rendered the mixed slime/clay/ice sculpture and an
actual Crush request succeeded, changed the visible geometry and enabled Undo.
The optimized solver reported 59–60 fps with 1,247 particles; the initial
allocation-heavy pass had reported 10 fps. This is one desktop observation.
GPU checks separately protect distinct material regions and fired-clay output.

Native Undo and broader sculpt/save/reload acceptance remain unchecked: a desktop
overlay intercepted parts of the follow-up interaction. Automated undo ownership,
damage/thermal snapshot retention and storage denial checks passed. No claim of
mobile acceptance, physical accuracy or public deployment follows from these
local results. Match a successful deployment receipt to its actual live commit.

## November 27 portfolio background match

The portfolio stylesheet defines its dark background as `#030907`. NACRE now
uses that color in the boot document, theme metadata and playground CSS. Both
GPU backdrop paths share `portfolioBackdrop` from `src/platform/shaders.ts`,
which inverts the existing tone curve to emit display bytes `(3, 9, 7)`.
Custom-volume misses skip the vignette; material lighting and the legacy
archive backdrop remain unchanged. The gradients and contact pool are removed.

Native Chrome showed the portfolio's NACRE scene, then Open NACRE navigated in
the same fullscreen window. The rendered Slime scene had a visually matching
flat background, with no navy/lilac field. This is visual acceptance, not a
colorimeter measurement. GPU captures check every empty pixel within one
channel of the target on five draw styles at four camera angles, plus the
custom-volume path at four angles. The superseded pool test was removed.

The sand contrast check previously counted backdrop pixels in its dark band.
With the flat backdrop excluded, its shaded-grain band is now below luma 100
rather than 72; coverage and bright-grain requirements remain. No grain shader
changed. The complete local gate passed 172 tests in 18 files. These changes
remain local; no public push or deployment was performed.

## November 27 three-material curation

The integrated local gate passed 173 tests in 18 files. The main playground
now exposes only Slime, Clay and Ice, in that order; internal engines and the
archive remain intact. Curated selection tests cover removed/unknown URL
fallback and indexing independently of the full registry.

Native Chrome was refreshed in the existing fullscreen window. The stage
showed exactly three equal-width thin-rule text choices without thumbnails or
a rounded dock. Ice, Clay and Slime were viewed; clicking Clay updated both
the scene and active rule. Keys 3, 2 and 1 selected Ice, Clay and Slime with
matching URL changes; keys 4 and 0 left Ice selected. Slime was left playing
in fullscreen. Native screenshots showed clear labels, interaction subtitles
and selected rules at the desktop size.

Grok's frozen implementation review caught a narrow-screen mismatch: hints
remained visible where the portfolio hides them. Integration now hides the
hints below 600px, uses 10px top padding there, and matches the combined short
phone inset. This CSS correction was reviewed in source; phone appearance
remains unverified natively.

A native attempt to enter a retired scene URL did not navigate successfully,
so retired-URL fallback is supported by automated tests and code inspection,
not claimed as browser acceptance. Mobile wrapping, device loss, OS reduced
motion and other browsers were not exercised in this revision. No public
push or deployment was performed.

## November 27 local entry and portfolio handoff

Native Chrome on the existing fullscreen window verified the revised return
chevron above the NACRE brand. It navigated in the same tab from port 4386 to
`http://127.0.0.1:4357/#nacre`; Open NACRE returned to the playground while browser
fullscreen remained active. The first observation showed the material partway
through its navy-backed reveal, followed by the fully visible material and
1,743 particles at the app's reported 60 FPS. That report is a local observation,
not a cross-device performance guarantee.

Failure, reduced-motion and persisted-restore entry behavior are covered by
the injected entry-controller tests. Native device loss, OS reduced-motion,
mobile layout and other browsers were not exercised in this pass. The current
design correction is local; the hosted Sites app has not been redeployed.

The final pearlescent backdrop was inspected with slime, translucent ice and
soft smoke in that same native window. The horizontal color split and bright
stage circle were absent. Pausing smoke and scrolling to zoom redrew the scene
while the status remained PAUSED; the default slime scene was restored to Play.
GPU tests separately capture the problematic side-facing camera angle and check
adjacent rows and columns for discontinuities. Native held-right-button orbit,
mobile layout and OS preference changes were not performed.

The integrated local `npm run verify` passed 168 tests in 17 files, including
production WGSL validation and the unchanged per-material and 4K export checks.
The old floor-ring test now checks the visible soft contact pool, no bright rim
and no horizon step. A plane-fitting statistic that could pass for the wrong
floor was removed; the image test does not claim to infer an exact floor height.

This file records observed results, not a completion claim. The user-directed
Matrix/fullscreen/sculpture revision in DESIGN-REVISION.md supersedes the
original visual direction. Name and sculpture lineup are still under discussion.

## Verified locally

- The complete verify gate passed with 60 tests after the sculpture/detail
  refinements. Run it again after any subsequent source changes.
- Preset determinism, full-budget validation, and sustained GPU checks now
  report each preset separately. The former combined CPU test exceeded its
  five-second timeout under desktop load; no assertions were removed.
- Production WGSL shaders compile and execute through Dawn on the NVIDIA
  GeForce RTX 3060 Ti (D3D12 driver 32.0.16.1088).
- GPU checks cover exact frozen anchors, global/partial thaw/freeze, split
  disconnection and pull reconnection, particle conservation, finite state
  across the six draft sculptures and six legacy volumes, scalar-reference gravity integration,
  material variation, and 3840 x 2160 readback.
- Core/IndexedDB checks cover backup validation and round trips, import bounds,
  deterministic preset generation, camera picking, bounded history, and tombstones.
- On 2026-11-26, `npm run verify` passed 157 tests. A repeated playground GPU
  failure releases one held contact, disables the material dock, reset, pause,
  and particle controls, ignores later material, reset, pause, and particle
  keys, keeps `GPU DISCONNECTED`, and still invokes Reload. This is injected
  wiring, not native device-loss or browser acceptance. Archive and Dawn checks
  accept a GPU readback of anchors authored at ±2.9, which is `Math.fround(2.9)`,
  keep frozen positions and negative zero, and reject the next float past that
  edge. The moving solver still clamps mobile particles to ±2.65. This native
  GPU evidence is not browser appearance acceptance.
- A new regression check verifies that a rapid drag retains its full target
  displacement across bounded brush steps instead of losing the final movement.

## Verified in Chrome at http://127.0.0.1:4386/

The initial computer-use URL-identification block recovered after the local
studio became visible. Native Chrome accessibility now exposes the exact URL.

- The Matrix scene fills the page behind floating, perspective-styled panels.
  Code rain and the floor grid are rendered in the 3D view, not a background image.
- Clicking Fullscreen entered browser fullscreen; Chrome's exit notice and the
  changed Exit fullscreen button were observed. Source reloads exit fullscreen.
- The revised gallery loads Sentinel (3,305 particles) and Bonsai (3,780
  particles). Both modeled silhouettes were visually inspected in fullscreen.
- Hide controls removes the panels while preserving the recovery buttons.
- Show controls restores the sculpting/material panels while staying fullscreen.
- All six draft gallery selections were loaded and visually inspected. Oracle's
  face remains soft and needs design refinement. Pearl was visually inspected;
  muting changed the audio control to Enable sound. Audible output was not checked.
- Whole-scene freezing retained all 790 particle positions exactly in a browser
  export after running with gravity enabled, compared with the prior backup.
- Pulling on the gold ring visibly separated droplets. Undo restored its prior
  shape and enabled Redo. A fast-stroke input loss was found and corrected,
  then the corrected quick drag visibly deformed and separated the liquid.
- Chrome, gold, and glass rendering have been visually inspected in Chrome.
- A sculpture named QA liquid study was saved. The collection displayed its
  thumbnail, name, glass material, 790 particles, and zero gravity.
- A full Chrome page reload restored QA liquid study and ORBITAL / GLASS.
- Capture image downloaded QA liquid study.png. Its header confirms
  3840 x 2160; size was 3,263,108 bytes. The actual image was inspected and
  contains the rendered sculpture and environment without the control overlays.
- Export project backup downloaded QA liquid study.molt. Readback confirmed
  version 1, glass, 790 particles, and a bounded JPEG thumbnail.
- The exported backup was selected through Chrome's native file dialog and
  imported. QA liquid study / glass / 790 particles were restored, undo became
  available, and the imported artwork autosaved without a validation error.
- Paused status now explicitly says PAUSED rather than showing an initialized
  frame-rate number. During the gravity verification run, the actual frame
  callback measurement displayed 60 FPS with 790 frozen particles.

Generated exports were copied into ignored artifacts/ for local QA. They are
not part of the deployment source or a public user gallery.

## Native performance evidence

After the full sculpture refinement, native offscreen 1920 x 1080, 90 measured
frames per sculpture: Sentinel (3,305 particles) median 2.6835 ms/p95 4.1657 ms;
Bonsai (3,780) 2.5066/3.8314 ms; Knot (2,301) 2.2978/3.4359 ms. Same RTX 3060 Ti
adapter below. These are native workload measurements, not browser FPS.

The revised 160-cubed field and Matrix scene, 790 particles, native offscreen
1920 x 1080, 90 measured frames: median 2.7261 ms; p95 5.1268 ms. The adapter
identified NVIDIA / Ampere / nvidia-geforce-rtx-3060-ti. This is not browser FPS
or a guarantee under another workload. The earlier 96-cubed build measured
1.7146 ms median and is superseded. Remeasure after final sculpture changes.

## Verified on the public deployment

- Sites reported succeeded for saved version 2, source commit
  3e26a80d5acdcfbd613903f40c1ebe2195b64624. Access was read back as public.
- A newly opened Chrome Incognito window loaded and rendered Sentinel without
  signing in. Its public molt-verification.json displayed the same commit and
  nine asset hashes as the inspected deployment archive.
- Cloudflare rejects the Python HTTP client with error 1010. Independent HTTP
  downloads/hash recomputation are unchecked; the browser was used normally,
  without changing client identity or bypassing the service's check.
- Release anchor check exported 3,305 particles with 383 painted frozen anchors.
  After running with gravity enabled, a second live export retained every
  anchor coordinate exactly while all 2,922 mobile particles changed position.
  The browser displayed 60 FPS during this observed workload.
- A partial Thaw stroke released 274 anchors and retained 109, confirmed in a
  third exported backup. It did not indiscriminately thaw the entire artwork.
- The live split brush visibly widened the gold knot. Undo enabled Redo, and
  Redo reapplied the stroke; Undo returned to the original form.
- Gold knot was saved. A Chrome reload restored its name, gold material,
  zero gravity, and 2,301 particles on the deployed origin.
- Live Capture image downloaded Gold knot.png: 3,252,427 bytes, 3840 x 2160.
  The actual image was inspected: it contains the sculpture and environment
  without control overlays, browser chrome, or the desktop pet.
- A malformed backup left Gold knot/material/count intact. The error was
  initially obscured by the modal backdrop. Commit
  090b610d208e6562619c021d9bcd212f1af62c6a was published as saved version 3,
  deployment appgdep_6b07038b0be88191b5d11564d47cd53e, status succeeded. After
  refreshing the live page, the malformed fixture displayed a readable
  persistent error inside the dialog while retaining Gold knot/2,301 particles.
- Gold knot.construct was exported, Sentinel was selected (3,305 particles),
  then the exported backup was imported through the native picker. It restored
  Gold knot/gold/2,301 particles and autosaved successfully.
- Orbiting changed camera yaw from 0.35 to -0.232 and pitch from 0.23 to 0.47.
  A subsequent live backup retained all 2,301 particle records exactly compared
  with the imported backup. Camera input did not silently sculpt the artwork.
- The deployed studio was left in browser fullscreen. The accessibility tree
  identified the live HTTPS document and Exit fullscreen; Chrome's fullscreen
  notice named that same live domain. The 1920 x 1080 screenshot showed the
  rendered gold knot, gallery, and floating controls without browser chrome.

## Launch, gate, and display evidence

- The gate has been observed rejecting the dirty checkout before building;
  an isolated clean Git fixture with a deliberately failing verify command also
  failed closed without authorizing a deployment artifact.
- start-app.bat correctly refused occupied port 4386. After the owned dev server
  was stopped, the launcher exited successfully, started Vite on 4386, opened
  Chrome, and served HTTP 200 containing the CONSTRUCT title. This launcher-owned
  preview process was stopped after verification; port 4386 was confirmed free.
- Windows Display settings shows physical order 3 / 1 / 2. Left display 3 is
  1920 x 1080 landscape at 100%; center display 1 is 2560 x 1440 at 100%; right
  display 2 is portrait. The studio's fullscreen screenshot is 1920 x 1080.
  The live fullscreen outcome above matches the uniquely identified left
  landscape display's dimensions; the center display has different dimensions
  and the right display is portrait. No display arrangement was changed.
- No notification tool named PushNotification has been exposed in this session.

## Design choices and verification limits

- CONSTRUCT and the six subjects are working design choices, still open to
  user feedback. Oracle is a stylized mask/bust rather than a realistic portrait.
- Physical speaker output and other GPUs/browsers were not verified. Sound
  synthesis and the mute control were exercised, including Chrome's audio
  indicator; this does not establish a particular speaker/volume setting.
- The GitHub Actions configuration is present; its remote execution was not
  verified because this project's source is hosted in Sites' Git repository.

The last code-bearing release was verified in the live browser. Subsequent
documentation-only release bookkeeping must preserve its app asset hashes;
the final reply records the exact published commit and verification outcome.
