# Silk

`src/core/materials/silk.ts` simulates a suspended silk scarf: a fixed-topology
triangulated cloth strip solved with position-based dynamics. It is a cloth
engine only; it does not replace the split/merge liquid solvers.

## Exports

- `createSilk(options: MaterialOptions): SilkEngine` — `SilkEngine` extends
  `MaterialEngine` (id `'silk'`) with read-only `columns` (along the scarf),
  `rows` (across it), `pinned` (`Uint8Array`, 1 = pinned) and `grabbedCount`
  (0 when nothing is held).
- `SILK_MAX_POINTS` (1600), `SILK_MIN_COLUMNS` (16), `SILK_MIN_ROWS` (6),
  `SILK_LENGTH` (5.4), `SILK_WIDTH` (1.45), `SILK_BOUNDS` (x/z `[-2, 2]`,
  y `[-1.4, 2.2]`), `SILK_MAX_DT` (1/30 s).
- `SILK_ANCHORS` — the anchors in material coordinates (`u` along, `v` across,
  both 0..1) with their world targets.
- `gridForBudget(budget)` — near-square cells over the 5.4 × 1.45 strip, at
  most `min(budget, 1600)` vertices (non-finite budgets use 1024).
  1024 → 64 × 16; 1600 and any larger budget → 80 × 20.
- `silkVertexAt(columns, rows, u, v)` — vertex index nearest to (u, v).

## Starting composition

A suspended scarf on three uneven anchors, not a curtain:

1. The left end is gathered through its whole width into a tight knot high on
   the left (`u = 0`, every row pinned along a 0.36-long segment).
2. A single pinch slightly off the centre line (`u = 0.3, v = 0.35`), lower
   and forward, from which folds radiate.
3. A high edge anchor (`u = 0.58, v = 0`) set back in depth. The remaining
   42 % of the scarf hangs from it as a loose tail.

Neighbouring anchors are closer together than the cloth between them, so deep
swags form. The shape is simulated, not modelled. At construction the flat
strip hangs from its anchors at their start positions. The anchors are
carried to their targets over 150 substeps while gravity and the constraints
form the drape, then the folds rest for another 120 substeps in still air
with heavy damping. That settled state is the reset snapshot. From then on,
pinned vertices sit exactly on their targets. Nothing rotates the whole sheet
and no shader or procedural vertex motion is involved.

## Integration

- `frame.style` is `'surface'` with `frame.indices` holding triangles (two per
  grid quad, alternating diagonals). `positions`, `colors` and `radii` are
  allocated once and updated in place on every `step`/`reset`.
- Vertex `i = row * columns + column`; column 0 is the gathered knot.
- Colors are a linear lilac → cool blue ombre along the scarf, slightly deeper
  toward the lower hem, plus a view-facing sheen derived from vertex normals.
  `roughness` 0.28, `metalness` 0, `transmission` 0.06, `opacity` 0.97. The
  renderer computes shading normals from the triangles.
- Input:
  - primary `start`: picks the nearest free vertex (within `radius + 0.6`) and
    grabs every free vertex within `radius` of it, weighted by falloff. `move`
    drags the patch so it keeps its offset from the pointer `point` (or
    accumulates `delta` if `point` is malformed). `end` releases. `strength`
    (0..1) sets grab stiffness; the picked vertex always lands exactly on the
    target. Pinned vertices are never grabbed.
  - secondary `start`/`move`: a localized gust impulse along `delta` (default
    into the stage, −z) within `1.6 × radius`, plus a temporary boost to the
    ambient wind that decays exponentially.
  - `radius` is clamped to 0.08..1 and `strength` to 0..2. Non-finite fields,
    unknown modes/phases and non-object inputs are ignored.
- `step(dt)`: non-finite or non-positive `dt` advances nothing (input is still
  processed). `dt` is capped at 1/30 s and split into at most four substeps of
  ≤ 1/120 s.
- `reset()` restores the settled snapshot and clears velocities, impulses,
  wind time, gust level and any grab, without reallocating.

## Physical approximations

- PBD with 8 Gauss–Seidel iterations per substep over structural (stiffness
  1), shear (0.5) and skip-one bending (0.04) distance constraints.
  Per-iteration stiffness is corrected for the iteration count.
- Long-range attachments (Kim et al. 2012): every free vertex is tethered,
  unilaterally, to its nearest pin at 1.03 × their flat-strip distance.
  Without them the hanging weight stretched edges by up to 45 % at 1600
  vertices, worst at the single pinch. With them the worst edge is about
  7–10 % longer than rest, both settled and while blowing.
- Uniform mass (0.3 kg total), gravity −9.81 m/s², exponential velocity
  damping, speed cap 10 m/s.
- Wind is an aerodynamic per-triangle force `C · ((w − v) · n) n · area`, so
  only faces turned into the relative flow are pushed. The ambient breeze
  (peak 1.1 units/s, mostly +z toward the viewer, partly +x) varies smoothly
  in space and in the engine's own simulation time (seeded phases). It ramps
  in over the first 2 s after start or reset, so there is no jolt. The loose
  tail is carried about 0.15–0.25 units toward the viewer and keeps moving;
  the anchored swags move far less. There is no ambient clock or random
  source.
- No self-collision or cloth thickness; deep folds can locally interpenetrate
  when dragged hard. Positions are clamped to the stage box and non-finite
  values fall back to the settled snapshot.

## Determinism and cost

The same seed and the same `step` sequence give bit-identical frames. All
buffers, including constraints, tethers and grab bookkeeping, are sized from
the grid at construction (≤ 1600 vertices).

Measured in Node 24 on a desktop Intel i5-10400F (Windows 11), 1/60 s steps
over 600 frames:

| budget       | vertices | idle mean (p95) | dragging mean (p95) | construction |
| ------------ | -------- | --------------- | ------------------- | ------------ |
| 1024         | 1024     | 1.9 (2.2) ms    | 2.4 (2.7) ms        | ≈ 0.26 s     |
| 2048 or 4096 | 1600     | 3.7 (4.2) ms    | 3.8 (4.5) ms        | ≈ 0.5 s      |

Construction includes the drape settle. No mobile device was measured. Expect
several times these costs on phones; the 1600 cap is not known to be safe on
mobile.

Tests: `tests/silk.test.ts` covers grid sizing, the exact anchor set and
targets, the drape shape and strain bounds, the breeze on the tail,
determinism, pins under grabs/gusts/long runs, local grab and release, gusts,
bounded hostile stepping, invalid `dt`/input, and reproducible reset.
