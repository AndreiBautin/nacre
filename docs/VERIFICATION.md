# Acceptance evidence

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

## Still required

- Final replacement name and full-sculpture lineup/design.
- Review the six draft sculpture subjects before calling the release lineup final.
  Rendered previews are generated from the editable models in public/previews/.
  Face detail and thin forms need further visual review.
- Browser checks for all revised tools/materials, partial anchors under moving
  liquid, controls hide/show, camera/brush input separation, backup import,
  malformed import recovery, audio mute, and final 4K capture quality.
- The complete verify gate after final source changes, launcher validation,
  documentation reconciliation, and deployment-gate rejection proof.
  The gate has now been observed rejecting the dirty checkout before building;
  an isolated clean Git fixture with a deliberately failing verify command also
  failed closed without authorizing a deployment artifact.
- start-app.bat correctly refused occupied port 4386. After the owned dev server
  was stopped, the launcher exited successfully, started Vite on 4386, opened
  Chrome, and served HTTP 200 containing the CONSTRUCT title. This launcher-owned
  process currently supplies the local preview.
- Windows Display settings shows physical order 3 / 1 / 2. Left display 3 is
  1920 x 1080 landscape at 100%; center display 1 is 2560 x 1440 at 100%; right
  display 2 is portrait. The studio's fullscreen screenshot is 1920 x 1080.
  Final live-origin fullscreen verification is still required.
- Public deployment, anonymous HTTP/source-commit checks, real live-origin
  interaction/persistence/capture checks, and verified left-monitor placement.
- No notification tool named PushNotification has been exposed in this session.

The goal is not complete until those delivery requirements have actual evidence.
