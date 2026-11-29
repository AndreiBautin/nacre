# Architecture

# Direct material workspaces

The current entry in `ui/playground.ts` selects one material. `core/material-workspaces.ts`
creates and validates a homogeneous particle sculpture; `platform/storage.ts`
persists three independent `nacre-material-<material>-v1` snapshots. The previous
mixed key is never overwritten. Each material also has its own six-state Undo
history for this session. Reset and switching release gestures; switching cancels
unfinished service requests before restoring the next material.

Cold ice needs a component-level solid constraint as well as local bonds.
`core/ice-solid.ts` fits each connected cold-ice component to its own editable
reference shape inside `PhysicalSculpture.step`. Gravity and collision still
move the particles; intact pieces hold their shape instead of folding into a
puddle. Broken bonds permit independent pieces. Material 2 at temperatures below
0.65 is eligible; melted ice and the soft materials keep their existing solver.
Public `PhysicalSculpture.sync()` accepts deliberate brush/knife edits as the new
reference, whereas the solver's internal frame update does not rebase it. Reload
and Undo capture the supplied edited geometry rather than restoring a seed.
The archived standalone `core/materials/ice.ts` engine remains preserved.

Unfired, unfrozen clay uses its own bond firmness, plastic-yield threshold and
viscous damping in `core/physical-sculpture.ts`. Ordinary settling should not
continually remold it; a deliberate pull can yield and retain a new form.
`core/sculpt-brush.ts` still commits brush edits directly to local geometry and
rest lengths, while the knife keeps its existing progressive cut path. Clay
uses the same gravity and snapshot/save format. The retained standalone
`core/materials/clay.ts` and `soft-body.ts` implementations remain unchanged.

Move applies a bounded time-based follow rate specifically to soft clay. It
feeds less grip displacement into momentum and adds friction in proportion to
the actual grip weight while held. Worked clay bonds adopt their new lengths
more readily, so sustained pulling molds rather than storing elastic recoil.
The friction ends on release; untouched clay settling, Slime, Ice and brushes
retain their existing behavior. No input samples are delayed or replayed.

A tool choice only equips. `core/cut-stroke.ts` projects the press and current
pointer positions onto a camera-facing plane through the press-time sculpture
bounds; the mean pointer-ray direction keeps the blade in the true perspective
slice plane. `ui/knife-contact.ts` coalesces pointer samples once per frame and
owns one pre-edit Undo checkpoint for the entire contact, including its short
settling tail. `core/progressive-knife.ts` uses `core/immediate-cut.ts` and the
bounded rules in `core/sculpt-tools.ts` to plan the swept cut, then applies only
new incremental damage and displacement to the live snapshot. It never restores
the press-time sculpture over ongoing physics. Slime stretches before letting
go, clay yields steadily, and ice scores before a faster brittle separation.
Mouse-up does not teleport the pieces: already-touched work finishes moving.
Changing tools/materials, Undo, capture loss or hiding cancels future work and
keeps only the partial edit actually made. Misses leave Undo untouched.
Cutting never creates a pending request or waits for a network. The retained
server knife API still applies its complete canonical cut at once; parity tests
cover that helper, not the new contact's intermediate states. The simulation
keeps running while the knife is held; explicit Pause stops gravity while still
allowing manual cutting. `ui/paint-save.ts` coalesces cut saves across
two injected frame callbacks so serialization no longer blocks the first edited
frame. Workspace switches, Undo, hiding and page exit flush immediately and
invalidate stale callbacks. Browser saves remain the durable source of truth.

`core/sculpt-brush.ts` implements raising, carving and smoothing as local particle
edits, retaining the rejected Pinch implementation only internally. Move uses the
original weighted grab through `PhysicalSculpture.step`. It is selected on load.
The separate Sculpt tool maps primary contact to `raise` and Shift contact to
`carve` in `ui/sculpt-frame.ts`. The adapter reverses the camera-forward vector to
supply the core's outward direction. A brush's falloff shapes a local bulge or
dent rather than translating the whole selected patch. It reshapes existing
particles; it does not create matter or perform a volumetric boolean carve.
`PhysicalSculpture.brush` refreshes the same particle frame used by the renderer.
The main UI feeds held pointer contacts into that brush API, then runs ordinary
physics separately; brush contact never also becomes the Move pull operation.
One pre-stroke checkpoint and the existing per-material save path retain edits.
Explicit brush strokes work while paused; gravity remains paused. Releasing,
changing tools, switching materials or leaving the page ends the owned stroke.

The older fire/frost service, protocol and projectile-view modules remain in
source and tests for compatibility. They are outside the main playground import
graph. The main toolbar exposes Move, Sculpt, Knife and Smooth. Pinch was removed
from the UI after user review; its core implementation and tests remain internal.
Cutting keeps the normal mouse pointer with no overlay, stroke line, trail or
knife model, even during a drag. Geometry and physics own the resulting
press-to-release separation. `core/sculpt-tools.ts` severs bonds using a
consistent side for particles exactly on the cutting plane, then labels intact
bond components. A pass that disconnects a body separates the resulting pieces
as whole shapes, targeting ten particle radii of clearance so soft surfaces can
settle separately, using uniform translations limited by each side's available
room. Each side can choose the cut normal, its horizontal projection or an
aligned room axis. A bounded search chooses the pair that opens the original
cut plane furthest, with total movement capped at twelve radii. This allows
sideways separation when an oblique normal would pin one half to the floor
and the other to a wall. A pinned side gives its unused separation to the
other side when possible; no per-particle clamping distorts a separated piece. A pass still joined around
its ends opens only a local groove.
An actual nearby pair, found with a spatial grid, is required to part touching
unbonded matter; unrelated fragments stay where they are. This is a physical
change to the particle snapshot, shared by local cuts and the stateless API.
The former GPU blade in
`platform/knife-renderer.ts` and `platform/knife-shader.ts` remains preserved and
tested, but is no longer imported by the playground or allocated at runtime.
The finite stroke is extruded parallel to the mean view, rather than fanned from
the eye: its plane is perspective-correct, while its endpoint coverage at other
depths is an approximation. It cuts directly occluded material in the bounded
sweep too. This is a through-body cutting gesture, not a resolved blade mesh.
Slime still welds on contact: gravity can drop a horizontally cut upper piece
back onto the lower one, or spreading surfaces can meet again. There is no
permanent separation flag; a through-cut detaches matter rather than changing
its material rules. If both sides fill the room, clearance is limited by the
available space instead of deforming pieces or moving them outside bounds.
The existing API and mixed renderer remain for compatibility and regression tests.
The older mixed-playground trace below describes that retained implementation.

## Portfolio return

Both the material playground and archive editor expose a same-tab Portfolio
anchor to `https://andreibautin.github.io/#nacre`. `src/ui/portfolio.ts` switches
to `http://127.0.0.1:4357/#nacre` only on this app's exact HTTP loopback origin
and pinned port 4386. The href is wired before GPU startup; failures leave it
usable. No referrer, arbitrary return URL, automatic reset or storage write is
involved. URL tests cover hosted and local destinations and lookalikes; native
navigation/fullscreen acceptance is separate.

## Entry presentation

`index.html` paints the portfolio's `#030907` boot background before loading scripts. The archive
route in `src/main.ts` removes that boot class and keeps its existing gallery.
The material playground mounts its return anchor before requesting a renderer.
`src/ui/playground-entry.ts` keeps the canvas transparent until the first
successful `renderer.draw` in `src/ui/playground.ts`, then reveals it with the
520ms opacity transition in `src/ui/playground.css`. Reduced motion, GPU failure
and a persisted page restore reveal immediately. An injected eight-second safety
timer prevents a missing first frame from holding the entry state indefinitely;
it does not delay a successful frame. The reveal only runs once.

## Material playground integration

The default is now a mixed-material sculpture. `?studio=legacy` opens the
preserved archive. `src/ui/playground.ts` restores a validated browser snapshot
or seeds the folded demo once through `core/physical-sculpture.ts`. Material
tabs filter the sculpting brush; they never reset or replace the object. Gravity
is always active while playing and no particles are pinned in this mode.

One Crush request: the UI releases its pointer and pauses physics, then
`platform/sculpt-service.ts` sends the snapshot, action and force preset to
`server/worker.ts` at `/api/sculpt`. The handler caps actual streamed bytes,
validates counts/topology/coordinates and calls `core/physical-sculpture.ts`.
Plastic clay changes bond rest lengths; brittle bonds break. Only a validated
response with the same matter count/material identities replaces the live
object. `core/sculpt-history.ts` owns up to six copied pre-edit states.
Timeout, hide, GPU failure and pagehide discard unfinished responses. A failed
test preserves the artwork and remains retryable, without a fake local result.

The browser runs gravity, retained-cell contact lookup and bond constraints
with bounded elapsed time. Soft surfaces can rejoin on contact; broken brittle
surfaces do not heal automatically. Heating melts ice bonds and permanently
fires clay; freezing builds nearby ice bonds at current positions, never across
empty space. `platform/storage.ts` autosaves complete state in the separate
`nacre-physical-sculpture-v1` namespace. Archive IndexedDB and backup formats
are untouched. Browser saves are not server records.

`src/platform/material-renderer.ts` uploads those buffers. Connected volumes use
the density reconstruction in `gpu.ts` and the custom surface branch of
`shaders.ts`. The original editor's shader settings remain unchanged when no
custom surface is supplied. Individual grains/bubbles/vapor use sphere or soft
billboards in `material-shaders.ts`; cloth/fragment geometry uses actual indexed
triangles. The camera moves only on right-drag or scroll. Hidden tabs stop GPU
work; reduced-motion starts paused and can be overridden by an explicit Play.

The mixed volume uses four integer accumulators per voxel: total density,
legacy frozen density, clay density and ice density. `volumeShader` packs their
normalized weights into the existing RGBA texture. The ray marcher interpolates
material optics at the hit. Legacy freeze weights keep their channel. This
doubles the density-buffer allocation to about 66 MB at the existing 160-cubed
grid, without changing legacy solver anchors or adding mesh topology.

Ten engines remain registered internally: slime, clay, liquid metal, ferrofluid, magnetic
particles, smoke, foam, silk, sand and ice. Sand uses real grain contacts; ice
stores fracture bonds and moving fragments. Both settle with bounded sleeping.
Ferrofluid uses an indexed physical heightfield and floor skirt; it is a bounded
magnetic-pool approximation, separate from the editable free-liquid solver.
The particle toggle draws the same frame positions without changing simulation
state. Paused scenes redraw only after view, scene or mode changes, reusing the
existing density volume when geometry has not changed.
The playground background pass in `src/platform/material-shaders.ts` and the
custom-volume transmission background in `src/platform/shaders.ts` match the
portfolio's flat display color `#030907`. Material lighting remains separate
from the backdrop. There is no backdrop time input, texture download or separate
animation loop. The archive's original background function remains separate.
The mixed route never migrates archive IndexedDB or old sculpture snapshots.
The archive link opens the old editor and its saved projects.
A GPU failure is terminal for that page load. `createPlaygroundFailure` releases
a held gesture once, disables the material dock, reset, pause, and particle
controls, and ignores later material, reset, pause, and particle shortcuts.
The status stays `GPU DISCONNECTED`. Reload and the archive link stay usable.
The page does not reset or rebuild the engine on its own. The ten material
engines and the legacy editor are unchanged. Playground selection is a UI
curation over that registry; bottom choices, initial URL resolution and numeric
keys share the three-scene order. Dormant engines cannot be selected through
the playground's URLs or keyboard. Their simulation and GPU tests remain useful
regression coverage, not a claim that all ten are offered in the main UI.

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

## One archived sculpture edit, end to end

At `?studio=legacy`, `index.html` loads `src/main.ts`, which mounts `src/ui/app.ts`. Pointer down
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
camera, material, light, and gravity. Position checks use the ray-march box
`vec3f(2.9)` in `platform/shaders.ts`. That WGSL literal is `Math.fround(2.9)`,
which is slightly larger than the decimal 2.9, so a GPU readback of an anchor
authored at exactly 2.9 still validates. Values past that float32 edge are
rejected. The check copies the authored coordinate and does not round it.
The moving-particle solver is a different, tighter clamp: x/z and the ceiling
are ±2.65, and the floor is -1.25 with gravity or -2.6 without. Frozen
particles return before that clamp, so a frozen anchor may remain on the
float32 workspace edge. Ten-scene trays (sand, silk, smoke, and the others)
are separate and do not use this snapshot bound. `FluidGPU.load` writes the
float32 particle buffer as given. Capture uses an owned GPU texture and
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

The demo return is an unboxed chevron with a 44px hit area, keyboard focus ring,
accessible project-specific label and a Back to portfolio tooltip. Hover adds a
subtle glow; no persistent Portfolio text competes with the scene.
