# MOLT implementation and delivery plan

Status: approved by the user (reply 1). Implementation and verification underway.

## Intended result

A public, desktop-first browser studio for creating reflective liquid
sculptures. Dark gallery lighting, excellent materials, and direct manipulation
are the centerpiece. The deployed app must work on the user's actual browser
and be left open on the left monitor after verification.

## Architecture decision

Use a static TypeScript application with Vite, a lightweight UI, GPU compute
and rendering, and IndexedDB persistence. Three.js was the initial candidate;
the implemented adapter uses WebGPU directly because the simulation, density
field, and full-screen surface renderer share explicit buffers without a scene
graph. Production WGSL shaders also run unchanged in native Dawn tests.
Browser integration remains a separate acceptance check.

The domain has real invariants: frozen particle anchors, bounded force and
time-step inputs, particle conservation during splitting/merging, editable
project structure, and versioned history/snapshots. Keep pure rules and project
schemas in a small core. UI dispatches application commands; GPU, storage,
audio, file, clock, and random adapters implement the platform behavior.
The core must not import the UI or platform adapters. Enforce boundaries in
lint. Avoid an enterprise-style service/repository framework.

The static app needs no server-side simulation, user accounts, API keys, or
paid runtime. Projects are local to this browser, with backup/import files.
Create versioned records with update timestamps and explicit deletion metadata
to keep future migrations possible; no sync implementation is in this release.

## Milestone 1: foundations and runnable shell

- Initialize an isolated repository in this project folder and retain the
  existing design/idea records.
- Apply greenfield-foundations before feature code: strict compiler settings,
  lint boundaries, structured level-filtered logging, total configuration,
  injected clock/IDs/randomness, and deterministic test infrastructure.
- Establish npm run verify = typecheck + lint + format:check + test + build.
  Prove lint restrictions reject violations. Run the gate before the first
  implementation milestone commit.
- Wire verify into a versioned pre-push hook, CI with frozen dependencies, and
  the deployment workflow. Deployment must fail closed when checks fail.
- Provide start-app.bat, after checking for an unused port; pin that same port
  throughout. Preserve LF source files and explicit CRLF batch-file handling.
- Write README, ARCHITECTURE, TESTING, and project AGENTS instructions as the
  implementation develops. Commit coherent milestones with explanatory messages.

Exit: clean verification and a repeatable local launch.

## Milestone 2: prove the central interaction

- Check WebGPU capability in the real desktop browser. Show an actionable
  unsupported-browser state when unavailable; do not require custom browser
  flags or silently substitute a visually unrelated experience.
- Implement a bounded particle solver with neighbor lookup, density/separation
  constraints, cohesion, viscosity, collision handling, and stable time steps.
  Use GPU compute for the interactive workload and small deterministic reference
  cases to test the invariants. Establish a modest measured particle budget
  before increasing detail.
- Render a continuous liquid surface. Screen-space surface reconstruction is
  the initial candidate; validate silhouettes, thin connections, and glass
  behavior before committing to the final method.
- Prove a drag stretches a connected volume, it can separate into droplets,
  contacting droplets merge, and frozen regions remain anchored while nearby
  fluid moves. Include explicit GPU state diagnostics for development.
- Prove both tabletop collisions/gravity and bounded zero-gravity operation.

Exit: working split/merge and partial freeze/thaw with finite, stable state.
If the approach fails, revise the solver or surface method before adding scope.
Do not replace these behaviors with decorative mesh deformation.

## Milestone 3: the cinematic studio

- Build a full-viewport canvas, restrained typography, compact controls,
  contextual tool hints, and a clean capture mode.
- Implement chrome, gold, glass, and pearl with intentionally composed
  reflections, stage lighting, restrained bloom, and consistent color handling.
  Use physically inspired approximations where needed; do not claim offline
  path-tracing quality or strict scientific realism.
- Ship six deterministically generated starting sculptures, for example a
  droplet cluster, connected arch, ribbon, ring, suspended column, and pool.
  Stage initial shapes so gravity does not destroy the gallery composition
  before the user begins. Presets remain actual editable simulation state.
- Add orbit/zoom, pull/stretch, split/merge manipulation, freeze/thaw brushes,
  whole-sculpture freeze/thaw, brush size/strength, and gravity switching.
- Include pause/resume, reset with a recoverable previous state, bounded
  undo/redo for sculpting actions, and a visible save indicator.
- Add subtle synthesized interaction audio, enabled only following a user
  gesture, with an obvious mute control and no autoplay soundtrack.

Exit: all selected tools and materials work coherently in the finished layout.

## Milestone 4: durable projects and captures

- Save named editable projects in IndexedDB, with thumbnails and autosave after
  settled interactions. Snapshots include particle state, frozen anchors,
  material, gravity, camera, and lighting so reopening restores the artwork.
- Keep save, create-copy, delete, and replace operations explicitly distinct.
- Export/import a documented versioned project format. Validate imported data
  as unknown, impose size/count bounds, reject malformed/non-finite data, and
  preserve the current project on failure.
- Export a clean PNG at up to 3840 x 2160, subject to verified device limits.
  Pause simulation while taking an immutable capture snapshot. Increase render
  quality for capture and restore interactive settings afterward.
- Handle storage failures and GPU loss with a clear recovery path, using the
  last durable checkpoint when exact in-memory recovery is unavailable.

Exit: reload and backup round trips preserve editable work; exported images
are inspected at their actual dimensions and contain the selected sculpture.

## Milestone 5: correctness, visual review, and performance

- Test silent failures: invalid imports, save migrations, frozen anchor drift,
  invalid time steps, coordinate mapping, history restoration, and dropped
  particle data. Validate CPU reference/GPU results on small controlled cases.
- Exercise every tool in the actual browser, including pointer/camera conflicts,
  project save/reload, import/export, audio mute, and capture.
- Inspect all four materials and all six presets at desktop resolutions.
  Check smooth connected surfaces, convincing separation/merging, visibility
  of thin shapes, readable controls, and clean images without control overlays.
- Measure rather than assume performance on the reported RTX 3060 Ti. Target
  60 fps at approximately 1080p when resources permit; use adaptive render
  resolution and bounded simulation budgets under concurrent gaming load.
  Keep idle rendering/simulation economical and pause when hidden. Report
  actual frame-time results and workload, not a guaranteed GPU-wide benchmark.
- Run a sustained sculpting/save/reload session and inspect shader/console
  errors. Document browser compatibility and deliberately untested areas.

Exit: npm run verify passes and acceptance actions pass in the browser.
Visual regressions or unmet selected features trigger another implementation
and verification pass; build success alone is insufficient.

## Milestone 6: public deployment and desktop delivery

- Use Sites static hosting with the build output in dist. Registration starts
  private; change to public because the user explicitly selected a public
  showcase. Add no paid services.
- Persist the Site identity, retain source provenance, and package only the
  exact verified commit. Run the deployment gate before publishing.
- Verify the live HTTPS URL, public access, GPU startup, editing, saving,
  and image capture. Test public access separately from an owner session.
  Browser-local data belongs to the deployed origin, not the local preview.
- Inspect current monitor/window state, identify the physically left monitor,
  and open the deployed studio there while preserving unrelated windows.
- Deliver the live link, local startup file, verification evidence, measured
  performance, and any actual remaining limitations. Send a completion push
  notification if PushNotification is available; do not substitute an
  unsolicited email/message when unavailable.

Exit: deployed status succeeded; live interactions verified; deployed URL
visibly open on the left monitor. Report any unavailable verification honestly
rather than asserting completion of an unobserved requirement.

## Scope and decision handling

Included: all 13 questionnaire decisions, six presets, bounded undo/redo,
editable local saves/backups, and high-resolution stills.

Deferred: phone editing, device sync, accounts, user uploads/gallery, video
export, transparent exports, 3D model export, new simulation material families,
and the separately saved black hole observatory.

After approval, make routine implementation and refinement decisions
autonomously. Seek a new decision only for a material scope change, paid
service, or an external prerequisite that cannot be satisfied locally.

## Technical references consulted during planning

- https://threejs.org/manual/pages/webgpurenderer
- https://threejs.org/docs/pages/StorageInstancedBufferAttribute.html
- https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API
- https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/lost

These confirm the candidate GPU path and recovery responsibilities; they do
not prove the proposed simulation's quality or this browser's capability.
