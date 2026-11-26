# Smoke and foam

`createSmoke` and `createFoam` implement the shared `MaterialEngine` contract. The host supplies `seed` and `budget`. Each engine returns one stable frame and writes later steps into those same typed arrays. `budget` is capped at 1536 wisps or 480 bubbles, and never above 8192. `reset` restores the seeded state without reallocating.

## Smoke

Smoke is a `vapor` volume of cool blue and lilac wisps. A spatial hash couples nearby wisps into a local velocity field. Two standing vortices of opposite spin sit in the plume, so the cloud curls as it rises. Buoyancy is stronger low in the stage and fades with height. Drag dissipates speed. Wisps that expire or leave the box respawn at the floor emitters, which keeps the small plume occupied.

A primary sweep stores a decaying vortex on the stroke and kicks nearby wisps tangentially. Opposite sides of the stroke move in opposite directions. Secondary input adds a local upward pulse. The plume is not rotated as one rigid body: falloff, age, and the two lobes keep neighboring velocities different.

## Foam

Foam is a `bubbles` cluster in seafoam with cyan accents. Bubbles in three overlapping groups repel when they overlap, shrink under that pressure, and relax back toward a rest size. Larger bubbles get a little more lift. Soft walls and a floor keep the pile inside the stage. A damped integrator and a speed cap hold the pile together over long runs.

A primary press pops bubbles inside the radius. They shrink, drift apart, and recycle into the cluster at a small size that grows back toward the original rest radius. A secondary hold inflates rest size near the pointer. That extra size then decays toward the seeded rest size. Primary drags during a move push the touched bubbles.

## Bounds

`dt`, pointer, radius, and strength pass through finite checks. Non-finite or non-positive `dt` is ignored. Larger steps clamp to 1/30 second. Pointer deltas, radii, and strengths clamp before they affect state. A non-finite pointer is ignored. Randomness is a mulberry32 stream used only while seeding. A non-finite seed becomes 1. Time comes only from `dt`.

## Limits

The smoke field is a short neighbor sample plus four vortex kernels, not a full grid Navier–Stokes solve. Foam contacts use a capped hash neighborhood, so a very dense overlap resolves over several frames. Neither engine allocates scratch buffers per step. Colors are linear RGB written by the simulation. Rendering, input gestures, and the material picker stay outside these files.
