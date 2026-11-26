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

**Model.** Every grain is a separate sphere. Grain radii are 0.034 ± 15 %, and
the radii are in world space. Contacts use position-based dynamics in the style
of Macklin et al. 2014's unified particle physics:

- Gravity is integrated as a prediction step.
- Three Gauss–Seidel contact iterations run per substep. Neighbours come from a
  dense uniform grid that is rebuilt each substep with a counting sort, so the
  search does not allocate.
- Contacts carry Coulomb friction (static 0.95, kinetic 0.7). The floor has its
  own friction (0.85 / 0.6).
- Shock propagation scales a grain's mass by `exp(-3·height)`. This lets tall
  stacks hold their shape with few iterations.
- Slow grains (under 0.05 units/s) go to sleep, so a settled pile stays still.

**There is no heightfield and no scripted mound.** Piles, avalanches, and
grooves all come out of the grain contacts.

**Composition.** The scene starts as one seeded, slightly asymmetric dune. It is
built on an offset lattice and pre-settled for 40 frames, and that settled
state is what `reset` returns to.

**Reservoir.** 80 % of the budget starts active. The remaining 20 % is a pour
reservoir, parked inside the pile core with radius 0.

**Interaction.**

- **Primary, slow (under 0.6 units/s):** pours. Up to 900 grains per second
  (× strength) fall from 0.55 units above the pointer in a jittered stream, and
  they land and heap. When the reservoir is empty, pouring recycles resting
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

Measured in Node 24 on a desktop Intel i5-10400F (Windows 11), 1/60 s frames
(2 substeps), 600 frames, mean (p95):

| grains | idle           | pouring        | grooving       |
| ------ | -------------- | -------------- | -------------- |
| 2048   | 2.7 (3.2) ms   | 3.7 (4.3) ms   | 3.1 (3.5) ms   |
| 4096   | 6.1 (6.8) ms   | 7.4 (8.0) ms   | 6.1 (6.8) ms   |
| 8192   | 12.3 (13.4) ms | 15.1 (16.2) ms | 12.1 (13.1) ms |

Before the pair list, idle cost 4.1 / 9.2 / 19.1 ms. No mobile device was
measured; 4096 grains is not known to be safe on phones.

**Honest limits.**

- Grains are spheres with no rotational degrees of freedom. Friction stands in
  for rolling resistance.
- The angle of repose is about 20°, shallower than real dry sand (about 34°).
- Gauss–Seidel with three iterations leaves small residual overlap (well under
  one radius) in deep piles.
- The 0.034 grain is much larger than real sand, so you see a stylised
  granular scale, not a physical one.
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

**Honest limits.**

- Fracture comes from interaction only. There is no stress-based breaking, so an
  overhang held by a few bonds stays up as long as those bonds are intact.
- Fragments are rigid, with no elastic flex.
- Collisions are particle-sampled, so a fragment's faces are slightly bumpy at
  lattice scale.
- A deep hit inside a thick crystal can free grains that stay jammed in place
  until they are hit again or pushed.
- Very small fragments (1–2 particles) behave like loose pellets.
- The intact cluster settles by about a millimetre over its first seconds while
  the floor contacts and rigid matching reach equilibrium.

## Determinism

Both engines derive every random choice from the injected seed: layout,
colours, Voronoi grains, crystal shapes, and the sand pour jitter. The runtime
pour RNG is restored on `reset`. The same seed with the same inputs gives
bit-identical frames, and a run replayed after `reset` matches a fresh engine.
