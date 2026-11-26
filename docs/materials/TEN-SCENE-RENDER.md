# Ten-scene renderer notes

Native WebGPU frames for this pass are written by `tests/material-renderer.test.ts`
into ignored `artifacts/materials/`. The production shader paths are
`volumeShader` / `renderShader` in `src/platform/shaders.ts` (connected volumes)
and `materialShader` in `src/platform/material-shaders.ts` (grains and indexed meshes).

## Ice

Ice frames use `style: 'volume'` with roughness `0.06`, metalness `0`, and
transmission `0.85`. `MaterialRenderer` splats the real particle positions into
the existing density volume (4096-particle ceiling on that path, 8192 allocation
ceiling on the point path) and shades them with the surface optics block.

That block used to replace every playground volume with an opaque dielectric
`base * diffuse`, then mix a short beer-lambert term by transmission. Ice albedo
is pale cyan (`ICE_DEEP` / `ICE_PALE`), so the body term read as chalk. The
archive material-index branches are unchanged and run only when no surface
uniform is bound.

Crystalline shading applies only when transmission is above `0.5`, metalness is
below `0.2`, and roughness is below `0.09`. Slime stays on the previous
transmission mix (roughness `0.12`, transmission `0.9`). The ice march is still
at most 44 steps of `0.035`. If the ray does not leave the iso-surface, the
shader uses a dark blue core instead of sampling a false exit. Refraction uses
IOR `1.31`, a cool absorption `exp(-vec3(0.62, 0.28, 0.08) * thickness)`, and a
sharp environment highlight. Fragment separation is whatever gap the bonded
particles leave in the density field. There is no noise fracture and no extra mesh.

The volume uniform still carries only the first particle color. Per-particle
fracture tint therefore does not recolor the volume. Paused volume draws still
reuse the cached density when the frame reference and geometry flag are unchanged.

`ice-crystal.png` is the production ice frame. `ice-chalk-comparison.png` is the
same positions with transmission `0` and roughness `0.65`. The test requires the
crystal image to sit closer to the empty stage than the chalk image on more than
8% of body pixels, and to be cooler (blue minus red) by more than 4 levels.

## Sand

Sand stays on the grain point path (`style` code `4`), one camera-facing sphere
per simulated grain, depth-tested. Low-metalness grains darken at the silhouette
so neighboring spheres separate, and a roughness-scaled glint keeps a few quartz
highlights. Metalness above `0.5` (magnetic particles) keeps a broader metal
highlight instead of the sand rim. Positions and radii are the engine values.
`sand-grains.png` must contain both darker crevice pixels and brighter grain pixels.

## Silk

Silk is the indexed draped mesh. Transmission `0.06` used to cross the old
`0.04` glass threshold and replace fold lighting with a refractive slab. The
glass path now requires transmission above `0.45`. Silk uses the satin branch:
smooth vertex normals, a facing term for fold contrast, and a tight sheen.
Alpha stays `1` with depth writes. Overlapping cloth is not sorted as a
transparent stack. `silk-drape.png` must differ from the same mesh forced to
transmission `0.85` and roughness `0.06` (`silk-glass-comparison.png`).

## Not changed here

Camera, UI, thumbnails, engines, and shared frame contracts were left alone.
A single surface color for volumes, the 44-step thickness cap, and opaque cloth
compositing are the remaining appearance limits.
