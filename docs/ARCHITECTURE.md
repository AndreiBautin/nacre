# Architecture

Core rules hold versioned project schemas, anchored particle invariants, and
history. Application commands connect those rules to platform GPU, file, and
storage adapters. UI dispatches commands; adapters do not import the UI.
ESLint rejects forbidden core imports and direct ambient services.

```
ui/app.ts -> application/studio.ts -> core project/preset rules
    |                |
    +---------- platform GPU, storage, image, audio, runtime adapters
```

Core contains versioned snapshot validation, bounded history, camera math,
deterministic preset volumes, and simulation parameters/reference integration.
It has no browser or rendering dependencies. The UI composes services and
passes clock/ID/storage into Studio. Lint enforces the dependency boundaries.

## One edit, end to end

`index.html` loads `src/main.ts`, which mounts `src/ui/app.ts`. Pointer down
on the sculpture reads GPU positions through `FluidGPU.readParticles` in
`src/platform/gpu.ts`. `src/core/camera.ts` maps the pointer to a camera ray,
finds a particle under it, and establishes a camera-facing drag plane.

`Studio.checkpoint` in `src/application/studio.ts` captures a validated snapshot
for undo. Pointer moves update the GPU brush point and displacement. Each
active frame dispatches the neighbor-grid and solver shaders from
`src/platform/shaders.ts`, ping-ponging particle buffers. Frozen particles
copy positions exactly and zero velocity; mobile particles receive neighbor
forces, brush input, gravity, and bounded integration.

Particles splat density and frozen weights into a 160-cubed field. A conversion
pass writes a filtered 3D texture. A full-screen ray march finds the surface,
estimates normals, and evaluates a procedural studio environment. Pieces
separate and merge through density; there is no fixed-topology sculpture mesh.

Autosave calls `Studio.save`. `validateSnapshot` in `src/core/project.ts`
checks the state; `BrowserStore` in `src/platform/storage.ts` writes one
IndexedDB transaction. Snapshots include positions, velocities, freeze flags,
camera, material, light, and gravity. Capture uses an owned GPU texture and
readback buffer, avoiding reliance on the canvas swapchain lifetime.
`src/platform/image.ts` encodes pixels using an offscreen 2D canvas.

## Trade-offs

- Direct WebGPU allows the exact shaders to run in native tests but requires
  a capable browser and more explicit resource management.
- Neighbor pressure, cohesion, viscosity, and damping create artistic liquid;
  this is not a scientific incompressible CFD solver.
- Density ray marching supports topology changes, but field resolution limits
  thin details and glass uses real-time optical approximations.
- Local storage needs no account/server; backups provide portability, not sync.
- Animated materials redraw at a capped 30 fps while the fluid is paused.
  `ui/app.ts` supplies material time to the production shader and image capture.
  `platform/shaders.ts` animates reflection normals for Mercury and color bands
  for Aurora. Camera, saved settings and particle state stay unchanged. Reduced
  motion supplies a fixed time; hidden tabs stop drawing. The original four
  material indices and imported backups remain compatible.

## Slime behavior

`platform/gpu.ts` keeps an elastic rest-particle buffer initialized from loaded
positions. `platform/shaders.ts` adds a weak elastic return, stronger
damping and gravity to the neighbor solver for Slime, with no procedural
position changes. Two weak, localized force envelopes keep small regions
moving after settling; they pick actual rest particles and ease in and out.
The force passes through the same damped integration, never direct scaling
or displacement. Reduced motion disables the idle stirring. Pull and split also update rest anchors,
so edited volumes keep their new form. Frozen particles return before any
integration. Saving still serializes actual positions; loading rebases elastic
memory there. Thickness-dependent refraction, absorption and scattering give
the gel its translucent body. The material never moves the camera or substitutes
a fixed mesh.
`ui/app.ts` starts Slime playback unless reduced motion is set; Pause stops the
solver, and an explicit `?material=slime` link selects it for an existing project.
