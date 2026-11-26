# Ten-scene integration

The application registry now includes sand and ice alongside the existing eight
materials. Sand uses the provider's granular contact solver and pour/rake/groove
inputs. Ice uses bonded particles with persistent fracture and moving fragments.
The same rendering/picking pipeline consumes their actual frames. These are not
color variants of the slime engine.

The previously unintegrated sand/ice implementation and subsequent contact/silk
improvements were integrated chronologically from 4429b74 and cddadcd. The updated
silk starts as a draped, pinned scarf. Actual native WebGPU rendering generated
the sand, ice and updated silk selector previews.

The full integration gate passed 140 tests in 12 files plus strict typecheck,
lint, formatting, 11 architecture probes, credential scan and production build.
Native browser interaction, final framing and material appearance remain separate
acceptance work. No live deployment has been made by this integration.

Existing sculpture storage and legacy backup paths are unchanged. Pre-existing
uncommitted documentation in the main checkout was preserved separately from
this code integration. Further renderer and solver refinement happens in isolated
provider worktrees and must pass the gate before it reaches this checkout.
