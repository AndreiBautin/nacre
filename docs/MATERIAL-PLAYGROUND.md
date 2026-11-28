# NACRE material playground

## Current curation, November 27

The main stage now offers Slime, Clay and Ice only, in that order, using three
equal-width bottom text choices with thin active rules. Keys 1–3 select those
same scenes; other digits do nothing. Removed or unknown scene URLs fall back
to Slime and are canonicalized. The internal registry and engine tests retain
all ten implementations. The archive, IndexedDB and backup formats are unchanged.

For this revision, Claude owns UI curation and navigation, Grok independently
reviews URL/keyboard/compatibility and the final frozen implementation, and
Codex owns docs, integration and native acceptance. Earlier assignments below
describe the original engine build, not current ownership.

## Original implementation, November 25

The user originally approved all ten material scenes: ferrofluid, slime, sand, liquid
metal, silk, foam, clay, smoke, ice, and magnetic particles. Each scene needs
recognizable physical behavior, immediate pointer interaction, and a useful
starting composition. A fullscreen stage, compact selector, reset, and a short
interaction hint replace the sculpture editor's crowded controls.

No automatic camera orbit or whole-object wobble may stand in for material
behavior. Existing sculpture projects and backups must remain recoverable.
This is an extension of the existing repository, not a new application scaffold.

## Parallel implementation boundary

`src/core/materials/types.ts` defines a portable simulation contract. Core engines
own deterministic bounded state and receive time and pointer input explicitly.
Their packed positions, colors, radii, and optional triangle indices are consumed
by a separate renderer. Cloth, vapor, grains, and connected liquids must use rules
appropriate to those materials rather than a single shader with color variants.

Codex owns composition, integration, renderer, UI, slime, liquid metal, and clay.
Grok owns ferrofluid, magnetic particles, smoke, and foam in an isolated worktree.
Claude owns silk, sand, and ice in another worktree, starting after 18:00 MST on
November 25. Workers add their own engine, tests, and material notes; they do not
edit shared contracts, UI, hosting, or deployment configuration. Only reviewed,
verified milestones are integrated and published by Codex.

Worker runs use existing subscription authentication, stop on quota or auth
failures, and never enable paid overages. Useful queued tasks may continue after
a milestone; completing the backlog is also a valid stop condition.

## Ten-scene integration, November 25

All ten actual engines are registered and the default entry now opens this
fullscreen material playground. The Sculpture Archive control opens
`?studio=legacy`, retaining the original editor, IndexedDB, backups and editing
tools. Opening the playground does not overwrite a restored archive project.
At that milestone, existing `?playground=1&scene=...` links remained valid;
the November 27 curation above supersedes that policy for removed scenes.

Sand now keeps a volumetric dune across particle budgets and settles without
continuous creep at the UI budget. Ice has actual bonded fracture, fragment-level
sleep and a crystalline transmission path. Silk has the improved pinned scarf
and satin lighting. Selector images were regenerated from the actual production
GPU paths after integration. The combined gate passed 146 tests in 12 files.
Native browser/touch and physical frame-budget acceptance remain pending; the
current browser URL-confidence block is not bypassed through another driver.
