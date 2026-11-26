# Silk

`src/core/materials/silk.ts` simulates a suspended silk sheet: a fixed-topology
triangulated cloth solved with position-based dynamics. It is a cloth engine
only; it does not replace the split/merge liquid solvers.

## Exports

- `createSilk(options: MaterialOptions): SilkEngine` — `SilkEngine` extends
  `MaterialEngine` (id `'silk'`) with read-only `columns`, `rows`, `pinned`
  (`Uint8Array`, 1 = pinned) and `grabbedCount` (0 when nothing is held).
- `SILK_MAX_POINTS` (1600), `SILK_MIN_SIDE` (8), `SILK_MAX_SIDE` (40),
  `SILK_BOUNDS` (x/z `[-2, 2]`, y `[-1.4, 2.2]`), `SILK_MAX_DT` (1/30 s).
- `sideForBudget(budget)` — grid side chosen from the budget
  (`floor(sqrt(budget))`, clamped to 8..40; non-finite budgets use 32).

## Integration

- `frame.style` is `'surface'` with `frame.indices` holding triangles
  (two per grid quad, alternating diagonals). `positions`, `colors` and
  `radii` are allocated once and updated in place on every `step`/`reset`.
- Colors are linear lilac (top) to cool blue (bottom) with a view-facing
  sheen derived from vertex normals. `roughness` 0.28, `metalness` 0,
  `transmission` 0.06, `opacity` 0.97 so host lighting reveals the folds.
  The renderer should compute shading normals from the triangles.
- Vertex `i = row * columns + column`; row 0 is the pinned top edge.
- Input:
  - primary `start`: picks the nearest free vertex (within `radius + 0.6`)
    and grabs every free vertex within `radius` of it, weighted by falloff.
    `move` drags the patch so it keeps its offset from the pointer `point`
    (or accumulates `delta` if `point` is malformed). `end` releases.
    `strength` (0..1) sets grab stiffness; the picked vertex always lands
    exactly on the target.
  - secondary `start`/`move`: a localized gust impulse along `delta`
    (default into the stage, −z) within `1.6 × radius`, plus a temporary
    boost to ambient wind that decays exponentially.
  - `radius` is clamped to 0.08..1, `strength` to 0..2; non-finite fields,
    unknown modes/phases and non-object inputs are ignored.
- `step(dt)`: non-finite or non-positive `dt` advances nothing (input is
  still processed); `dt` is capped at 1/30 s and split into at most four
  substeps of ≤ 1/120 s.
- `reset()` restores the settled initial snapshot, clears velocities,
  impulses, wind time, gust level and any grab, without reallocating.

## Physical approximations

- PBD with 8 Gauss–Seidel iterations per substep over structural
  (stiffness 1), shear (0.5) and skip-one bending (0.06) distance
  constraints. Per-iteration stiffness is corrected for the iteration count.
- Uniform mass (0.3 kg total), gravity −9.81 m/s², exponential velocity
  damping, speed cap 10 m/s.
- Pinned vertices sit along the top edge every ~1/6 of the width, closer
  together than the rest width (gather 0.84), so the sheet hangs in folds.
  A seeded pleat bias and small seeded noise break symmetry; the sheet is
  pre-settled for 90 substeps at construction and that state is the reset
  snapshot.
- Wind is an aerodynamic per-triangle force `C · ((w − v) · n) n · area`,
  so only faces turned into the relative flow are pushed. The wind field
  varies smoothly in space and in the engine's own simulation time (seeded
  phases); there is no ambient clock, random source or procedural
  displacement of the whole body.
- No self-collision or cloth thickness; positions are clamped to the stage
  box and non-finite values fall back to the initial snapshot.

## Determinism and limits

Same seed + same `step` sequence gives bit-identical frames. All buffers,
including constraints and grab bookkeeping, are sized from the grid at
construction (≤ 1600 vertices). At the cap a 1/60 s step costs roughly
3–4 ms in Node on a laptop; the default 32 × 32 grid about 2 ms.

Tests: `tests/silk.test.ts` (determinism, pins, local grab/release, gust,
bounded hostile stepping, invalid `dt`/input, reproducible reset).
