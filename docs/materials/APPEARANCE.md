# Material appearance

This note covers the rendering pass for ferrofluid, foam, smoke, mesh optics, and the stage floor. Images from the native WebGPU tests land in `artifacts/materials/`.

## Ferrofluid

The heightfield stays on the square index grid. World x and z use a disc map so the pool is round and the perimeter is still the grid border:

`gx, gz` in [-1, 1] go to `(gx * sqrt(1 - gz² / 2), gz * sqrt(1 - gx² / 2)) * radius` with radius 1.6.

The rest height sits just above y = -1.25, with a low lip at the rim. Spikes are a fixed spatial lattice (three angled sine products), normalized and raised to a power so tips remain smooth and pointed. Clamping that lattice created flat towers and was removed during browser review. A local magnet adds or removes height. Springs are stiff and heavily damped. Neighbor tension is small so peaks stay narrow instead of melting into one hill. Nothing in the shader scrolls or wobbles the body.

This is still a single-valued sheet. Spikes cannot overhang, fork, or become droplets. Lateral lean is only a few hundredths of a unit, so the disc holds. Colors stay dark (about 0.02 to 0.16 linear). Browser review replaced face normals with indexed smooth normals: this removes harsh triangular flashes while leaving the pointed silhouette intact. At 1024 vertices the tips are coarse pyramids, not hair-fine needles.

## Foam

Bubble impostors write depth. A later bubble behind a nearer one is hidden, so the stack is a froth of front surfaces instead of every back and front shell at once. The shader keeps the simulated radius. It paints a pearly body, a bright core, and a rim whose hue shifts with the sphere's facing term. That rim is shading, not a pop or an inflate.

Limits: there is no sorted transparency and no refraction through the cluster. A rim pixel still writes depth, so you do not see a bubble behind another bubble's edge. The foam solver's own floor is near y = -0.95, above the stage plane, so the pile can sit a little above the ring.

## Floor and studio

The material stage intersects the ground at y = -1.25, the same height as grain centers and ferrofluid skirt vertices. The plane does not follow the lowest particle, and the camera is not moved. A soft disc of shade sits at the origin. The ring is the circle at radius about 2.03 on that plane.

The legacy volume background is still y = -1.42. Only the custom-surface path (`optics` enabled) uses y = -1.25, including rays that the gel transmission looks along. Studio highlights are a wide key, a cooler fill, and a rim in an analytic room. They are not an image probe.

## Mesh optics

Indexed vertex normals live in a buffer beside the 8-float point packing. The legacy volume pack is untouched. All indexed meshes use those normals, so a satin sheet can bend light across a fold and a wet pool avoids visible triangular reflection patches.

Transmission above a small threshold, and only while metalness is low, mixes the opaque lighting with an ice response:

- reflection of the analytic room
- refraction at index 1.31 into that same room
- a fixed beer tint, not a march through the triangles

You do not see the floor or other meshes through the ice. There is no dispersion and no thickness taken from the silhouette. The gel volume path still marches its own density for transmission. That march is unchanged aside from the grounded custom-surface floor.

Drawing a 4096-vertex ferrofluid mesh, including the normal accumulate and the buffer upload, stayed under 12 ms per frame in `tests/material-appearance.test.ts` on this desktop. The pass is one walk of the index list.

## Smoke

Vapor keeps the advected positions and radii. Opacity falls smoothly to zero at each sprite boundary, held in a blue-lilac range so overlaps do not clip to white as quickly. Wisps do not write depth, so they still stack. There is no shader wind. A very deep plume can still go pale where many puffs share a pixel. The playground camera frames this tall scene separately, without moving over time.

Clay's custom volume path attenuates studio reflections strongly with roughness. This keeps its matte body distinct from the wet gel and reflective metal on the same stage. A native rendered-image regression compares rough and glossy versions of identical clay geometry.
