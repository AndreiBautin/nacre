# A one-minute walkthrough

Open NACRE and stretch Slime. Choose Knife and drag a straight cut through the
material. Switch to Ice and aim a Fireball at its surface, then chill that area
with Frost. Undo a cast, return to Slime and show that its edits were retained.
Pause and toggle particles to show the state behind the continuous surface.

The current design separates tool commands from continuous animation.
`src/ui/playground.ts` equips tools and projects gestures into bounded world
geometry. `src/server/worker.ts` validates snapshots and tool requests, then
`src/core/sculpt-tools.ts` applies local bond cuts or thermal impacts. The browser
advances `PhysicalSculpture` under gravity between commands; the renderer builds
its density surface from those actual particles. Each material has its own saved
snapshot and in-session Undo history. [ARCHITECTURE.md](ARCHITECTURE.md) traces it.

The retained legacy engines are a separate archive path. Gel uses elastic bonds, clay yields those bonds, and metal uses unbonded local
pressure/cohesion/viscosity. Grains form local magnetic chains. Silk is a pinned
position-based cloth with per-triangle aerodynamic forces. Ferrofluid is a
spring-driven heightfield. Smoke advects and recycles puffs through vortices;
foam resolves and pops individual bubbles. These are different state updates,
not a color selector around one moving mesh.

Sand pours and rakes separate grains into a budget-scaled dune. Ice breaks
stored bonds into moving fragments and uses a crystalline transmission path.
Sleeping thresholds stop settled sand/ice from creeping continuously; that is a
real-time approximation, not a claim of scientific granular or fracture accuracy.

Connected volumes become a density field and are ray marched. Discrete grains,
bubbles and vapor use impostors, while cloth and ferrofluid use indexed meshes.
Smooth normals, an analytic studio environment and material optics share a cool,
quiet stage. There is no automatic camera orbit or whole-body shader deformation.

The important trade-offs are explicit: artistic local rules instead of scientific
CFD, bounded particle budgets instead of unlimited detail, no cloth self-collision,
a single-valued ferrofluid sheet, approximate mesh transmission, and puff-based
smoke rather than a high-resolution fluid grid. Browser compatibility depends on
WebGPU. Describe measured desktop performance as measured desktop performance.

The archive remains available for saved sculptures and compatible backups.
The main playground has a real stateless backend and browser-local artwork; it
does not retain server records or personal accounts. Known import
boundaries are validated before replacing artwork, and source/GPU limits are
checked by the release gate. Tests execute actual production shaders; a separate
browser pass checks gestures and the deployed origin. See [verification](VERIFICATION.md)
for what has and has not been observed.
