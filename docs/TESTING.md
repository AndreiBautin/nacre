# Testing

`npm run verify` runs typecheck, lint, format:check, test and build. The same
gate runs before a push and inside the deployment archive preparation. CI uses
`npm ci`, audits dependencies, scans source history, and runs the gate with
software Vulkan. Local tests use Dawn's native WebGPU binding; absence of an
adapter is a failure, not a skipped graphics test.

## What the checks protect

- Core tests exercise real material positions: deterministic seeds and reset,
  invalid numeric input, bounded allocations/stepping, persistent fast grabs,
  clay yield, magnetic alignment, bubble popping, smoke advection, cloth pins
  and gusts. They do not infer physics from a changing shader image.
- Native GPU tests execute the production renderer and WGSL. Every registered
  material must differ visibly from its empty stage, with no validation errors.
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
Sand/ice regression checks cover budget-aware dune volume, grain support and
settling, fracture/end semantics and resting fragments. GPU tests distinguish
crystalline transmission from the old chalk-like shading and silk satin from
the glass branch. The current URL-confidence restriction blocks further native
browser review; no alternate driver is used to work around it.
Current evidence belongs in [VERIFICATION.md](VERIFICATION.md).

## Deliberately not tested

CSS and individual DOM handlers are not mirrored in unit tests. Their useful
acceptance criteria are the actual rendered layout and interaction in Chrome.
Native graphics tests do not prove browser pointer capture or physical monitor
placement. Timing is measured locally rather than asserted against a universal
CI threshold; software rendering and desktop contention differ substantially.
No mobile performance or cross-browser support claim is made without testing.
Scientific CFD accuracy, polymer fracture and cloth self-collision are outside
this artistic demo's scope.
