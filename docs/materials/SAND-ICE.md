# Sand and ice engines

Owned by the Claude worker. Both engines implement the unchanged
`MaterialEngine` contract in `src/core/materials/types.ts`, live in core
(no DOM, clock, or `Math.random`), and are covered by `tests/sand-ice.test.ts`.

## Integration

```ts
import { createSand } from './core/materials/sand';
import { createIce } from './core/materials/ice';

const sand = createSand({ seed, budget }); // frame.style === 'grains'
const ice = createIce({ seed, budget }); // frame.style === 'volume'
engine.step(dtSeconds, interaction); // once per rendered frame
engine.reset(); // deterministic, no reallocation
```

- Positions are world units in a 4.8 x 3.8 x 4.8 tray: x/z in [-2.4, 2.4],
  y in [-1.2, 2.6]. The floor is y = -1.2.
- Buffers in `frame` are allocated once and mutated in place. Upload them
  every frame. `frame.count` is fixed for the engine's lifetime.
- `dt` is clamped to [0, 1/30] s and split into 1/120 s substeps (4 at most).
  Non-finite, negative, or non-numeric `dt` does nothing.
- Interactions are validated as untrusted. A bad mode or phase, or a non-finite
  point, is ignored. Radius is clamped to [0.05, 1.2], strength to [0, 3], and
  the delta length to the radius. The point is clamped into the tray.
- `delta` is treated as the pointer's world movement since the previous frame.
  Send one interaction per `step` while the pointer is down, then an `end`.
- Both engines cap allocations at 8192 particles no matter the budget.

## Sand (`sand.ts`)

**Model.** Every grain is a separate sphere with a world-space radius. The mean
radius depends on the budget: `sandGrainRadius(budget) = 0.034 ·
cbrt(8192 / grains)`, capped at 0.09, and each grain varies by ± 15 %. Total
grain volume therefore stays the same, so the dune keeps the same physical
size on the stage at every budget instead of shrinking with the point count.
The mean radius is 0.0857 at 512 grains, 0.054 at 2048 (the UI budget), and
0.034 at 8192. `engine.grainRadius` reports it. The pointer point and radius
are world units and unchanged. Contacts use position-based dynamics in the
style of Macklin et al. 2014's unified particle physics:

- Gravity is integrated as a prediction step.
- Three Gauss–Seidel contact iterations run per substep. Neighbours come from a
  dense uniform grid that is rebuilt each substep with a counting sort, so the
  search does not allocate.
- Contacts carry Coulomb friction (static 0.95, kinetic 0.7). The floor has its
  own friction (0.85 / 0.6).
- Shock propagation scales a grain's mass by `exp(-k·height)` with
  `k = 0.24 / grainRadius`. That gives the same mass ratio per grain layer at
  every budget, so deep small-grain piles hold their shape with few
  iterations.
- Positional sleeping (Macklin et al. 2014, §4.5): a grain whose substep
  speed is below 0.02 units/s returns to its previous position, and grains
  under 0.05 units/s lose their velocity. Before this, the unconverged contact
  residual let a "settled" pile creep outward for ever. At 2048 grains the old
  start lost 0.08 of its height over 20 s, and the median grain drifted 0.04
  units. Free fall from rest (0.08 units/s after one substep) and slopes well
  above repose still move. In testing, a 1.6-slope start still collapses and
  poured heaps still spread.

**There is no heightfield and no scripted mound.** Piles, avalanches, and
grooves all come out of the grain contacts.

**Composition.** The scene starts as one seeded barchan-like dune near the
tray centre. It is an elongated ridge (1.3–1.5 × along x) with a gentle
windward back, a steeper lee slip face, and a crest bowed by its horns. It is
built on a body-centred lattice whose layer pitch matches the contact
distance, so each grain starts nested in four grains below it instead of
dropping and spreading. It is pre-settled for 40 frames, and that settled state
is what `reset` returns to.

Settled shape, seed 26, after 5 s idle (height, 90th-percentile reach from the
centroid):

| grains | grain r | before      | now         |
| ------ | ------- | ----------- | ----------- |
| 512    | 0.086   | 0.19 × 0.54 | 0.68 × 1.26 |
| 2048   | 0.054   | 0.32 × 0.88 | 0.66 × 1.28 |
| 8192   | 0.034   | 0.50 × 1.42 | 0.68 × 1.24 |

At 2048 grains the old pile settled to a 0.36 aspect (a flat disk filling a
fifth of the tray's width). It now stands about twice as tall, with a 0.52
aspect and the same footprint at every budget.

**Reservoir.** 80 % of the budget starts active. The remaining 20 % is a pour
reservoir, parked inside the pile core with radius 0.

**Interaction.**

- **Primary, slow (under 0.6 units/s):** pours. Grains fall from 0.55 units
  above the pointer in a jittered stream, and they land and heap. The rate is
  900 × (0.034 / grainRadius)³ grains per second (× strength), which keeps
  the volume flux constant: 225 grains/s at 2048. The reservoir then lasts
  about 1.8 s of pouring before recycling starts. When the reservoir is empty, pouring recycles resting
  grains from the tray rim (more than 1.85 units from the centre, on the floor,
  away from the pointer).
- **Primary, fast drag:** rakes. Grains inside the pointer sphere blend toward
  the drag velocity, with a small lift so they ride over the surface.
- **Secondary:** ploughs a groove. Grains in a vertical column under the pointer
  are shoved outward with an upward kick and bank up beside the column. While
  dragging, the push is perpendicular to the stroke. With no drag, it pushes
  radially away from the pointer.

**Look.** Warm pale mineral grains (red > green > blue in every grain): 8 %
darker grains and 7 % pale quartz grains. Roughness is 0.88, metalness 0, and
the material is opaque. The engine leaves the cool environmental contrast to the
renderer's lighting.

**Cost.** Each substep lists contact candidates from the grid once (reach plus
a quarter grain radius) into a bounded buffer of 12 pairs per grain. The three
iterations then walk that flat list. If the buffer ever overflows, the substep
falls back to the full grid walk; measured peak use is under four pairs per
grain. Pour slots come from a forward-only reservoir cursor.

Grain scaling allocates nothing extra. The grid is coarser for larger
grains, and the pair buffer is unchanged at 12 per grain. Measured peak use
is 2.8 / 3.3 / 3.8 pairs per grain at 512 / 2048 / 8192, and it never
overflowed.

Measured in Node 24 on a desktop Intel i5-10400F (Windows 11), 1/60 s frames
(2 substeps), 600 frames each after a 2 s settle, mean (p95). Pouring orbits
the pointer around the dune, and grooving sweeps the radius-0.65 UI pointer
across it. The machine was noisier than in the previous table, so old and
new were measured in the same session:

| grains | idle (old)  | idle        | pouring     | grooving    |
| ------ | ----------- | ----------- | ----------- | ----------- |
| 512    | 0.83 (0.98) | 0.49 (0.59) | 0.63 (0.76) | 0.62 (0.73) |
| 2048   | 3.50 (4.75) | 2.89 (3.23) | 3.49 (3.85) | 3.47 (3.90) |
| 8192   | 15.3 (24.6) | 13.3 (14.8) | 16.7 (20.6) | 16.8 (20.4) |

Construction, including the 40-frame presettle, takes 33 / 125 / 480 ms.
These are single-thread core costs on one desktop only. This is not an FPS
claim, and no mobile device was measured.

**Honest limits.**

- Grains are spheres with no rotational degrees of freedom. Friction stands in
  for rolling resistance.
- The dynamic angle of repose has not been measured separately. A
  241-grain pour at 2400 grains settles 0.52 tall with a 0.70 90th-percentile
  reach. The starting dune's lee face (slope 0.75, about 37°) holds partly
  because positional sleeping keeps its settled grains at rest. A disturbed
  face can relax to a shallower angle.
- Positional sleeping is a threshold rule. Grains on a slope just past repose
  can stay where they are until something disturbs them.
- Gauss–Seidel with three iterations leaves small residual overlap (well under
  one radius) in deep piles.
- Grains are much larger than real sand (0.034–0.09 units), so you see a
  stylised granular scale, not a physical one. Lower budgets trade grain
  count for grain size rather than for dune size.
- There is no cohesion and no moisture.
- Rim recycling means the total amount of sand is conserved but not
  location-preserving once the reservoir runs out.

## Ice (`ice.ts`)

**Model.** The cluster is sampled as volume particles on a cubic lattice. The
spacing (about 0.08 at the default budget) is chosen so the count approaches the
budget. The composition is:

- a chamfered slab, 2.6 × 0.36 × 1.56, resting on the floor;
- six tilted hexagonal prism crystals with pointed tips, rising up to about
  1.9 units above the floor. Tilt, twist, radius, and height are seeded.

**Bonds.** Lattice neighbours are joined by explicit bonds: face and edge
diagonals, about 7 per particle. Bond state lives in a `Uint8Array` (`intact`).
Union-find turns the intact bonds into connected components (`component`,
`componentCount`).

**Rigid fragments.** Each component is a rigid fragment, solved by rigid shape
matching against its rest pose. Mueller et al. 2005 supplies the matching, and
the rotation is extracted with the Mueller et al. 2016 quaternion iteration,
warm-started per fragment. Fragments collide with each other through a
uniform-grid particle contact (contact distance 0.92 × spacing, friction
0.3 / 0.18). They also collide with the floor (0.45 / 0.25) and the tray walls.

**Fracture.** The cluster is partitioned into seeded Voronoi grains of about 42
particles each. A primary hit with reach `r = radius · (0.6 + 0.4·min(strength,
1.5))` does three things:

- It releases every grain whose current centroid lies within `r ·
(0.7…1.3, seeded per grain)`, breaking all of that grain's boundary bonds.
- It shatters the bonds inside grains within `0.32 r` of the impact.
- It kicks nearby particles outward.

So cracks follow chunky facets, chips come away as whole grains, and the impact
core powders. Bonds never heal. The particles on broken faces brighten toward
white, a colour that comes from the bond state, not from a pattern.

**Interaction.**

- **Primary `start`:** hits. Dragging while held hits again each time the
  pointer travels more than one radius.
- **Secondary:** pushes. Particles under the pointer blend toward the drag
  velocity (capped at 3 units/s), or get a radial nudge if there is no drag. The
  rigid matching spreads the push over the whole fragment, so a big body barely
  moves while a chip slides away.

**Sleeping.** Sleep is decided per rigid fragment, from its fastest particle.
A fragment whose fastest particle is under 0.03 units/s loses its velocity.
Under 0.02 units/s, the whole fragment also returns to its previous pose,
which is already rigid. Before this, sleep was decided per particle, so a
slowly turning body had its near-axis particles zeroed while the rest moved.
Fragments also never came to rest. After a UI click (radius 0.65) at 2048,
15 s later 1 827 of 1 899 particles still moved every frame, and bodies
drifted 1–2.7 cm per 2 s. Now every fragment is still by about 8 s. Motion in
the first second is unchanged: the same 155 particles move more than 0.05 as
before. Sleeping fragments still rest on the floor or on another fragment.

**Interaction semantics.** A primary `start` hits once. Holding still (the UI
re-sends `move` with zero delta) never re-hits. Moving more than one pointer
radius hits again, and an `end` re-arms the next `start`.

**Reset.** Restores every bond, the rest positions, zero velocities, the single
component, and the original colours. It does not reallocate.

**Look.** Pale cyan (blue ≥ green > red), paler toward the crystal tips, with
subtle per-grain tint. Style is `volume`, transmission 0.85, opacity 0.6,
roughness 0.06, metalness 0. Particle radii are 0.62 × spacing, so neighbours
overlap into a continuous translucent body. No triangle indices are provided.
Fracture changes topology, so a static surface mesh would be wrong after the
first hit.

**Cost.** Contacts are skipped while there is one component. Once fragmented,
each substep lists cross-fragment candidate pairs once (reach plus a quarter
spacing), bounded at 8 per particle with a grid-walk fallback. Same desktop
and method as sand, mean (p95):

| particles (budget) | intact       | after 10 hits |
| ------------------ | ------------ | ------------- |
| 1959 (2048)        | 0.3 (0.4) ms | 1.6 (2.0) ms  |
| 4084 (4096)        | 0.9 (1.1) ms | 3.3 (3.8) ms  |
| 7676 (8192)        | 1.6 (1.8) ms | 6.8 (7.7) ms  |

Before the pair list, the fragmented case cost 2.9 / 5.8 / 11.8 ms. No mobile
device was measured.

The fragment-level sleep adds one pass over the particles and a
`Float64Array(count)`. Re-measured in a noisier session, old → new, mean (p95),
ten radius-0.65 hits:

| particles (budget) | intact                    | after 10 hits             |
| ------------------ | ------------------------- | ------------------------- |
| 484 (512)          | 0.10 (0.20) → 0.12 (0.23) | 0.35 (0.48) → 0.34 (0.48) |
| 1899 (2048)        | 0.46 (0.55) → 0.58 (0.89) | 1.85 (2.12) → 1.96 (2.46) |
| 7665 (8192)        | 1.62 (1.91) → 1.86 (2.46) | 8.2 (8.7) → 8.8 (10.4)    |

Sleeping fragments still enter the contact list. It does not reduce the
fragmented cost.

**Honest limits.**

- Fracture comes from interaction only. There is no stress-based breaking, so an
  overhang held by a few bonds stays up as long as those bonds are intact.
- Fragments are rigid, with no elastic flex.
- Collisions are particle-sampled, so a fragment's faces are slightly bumpy at
  lattice scale.
- A deep hit inside a thick crystal can free grains that stay jammed in place
  until they are hit again or pushed.
- Very small fragments (1–2 particles) behave like loose pellets.
- The intact cluster settles by about a millimetre over its first seconds
  while the floor contacts and rigid matching reach equilibrium. After that,
  whole-fragment sleep holds it exactly.
- A fragment whose fastest particle is under 0.02 units/s is held where it
  is. A very slow slide on a shallow incline can therefore stop a little
  early.

## Determinism

Both engines derive every random choice from the injected seed: layout,
colours, Voronoi grains, crystal shapes, and the sand pour jitter. The runtime
pour RNG is restored on `reset`. The same seed with the same inputs gives
bit-identical frames, and a run replayed after `reset` matches a fresh engine.
