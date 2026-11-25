# Explaining the studio

The core idea: liquid shape is particle state, not a fixed mesh. A density
field makes separate pieces merge visually and physically when they meet.
Frozen positions are an explicit solver invariant. The exact production
shaders execute in native GPU tests; browser integration is checked separately.

An edit/save trace naming actual files is in ARCHITECTURE.md. Important
trade-offs are artistic neighbor forces instead of scientific CFD, finite
volume resolution instead of arbitrary geometric detail, and local saves plus
backups instead of accounts/cloud sync.

Trust boundary: imported local files. Validate before replacement, bound GPU
allocation, and retain current artwork after failure. A public app does not
make browser-local projects public.

The renderer manages particle buffers, a filtered density texture, and a
ray-marched surface directly through WebGPU. Captures use an owned texture and
readback buffer so canvas swapchain expiry cannot erase the output.

Do not describe the studio as physically exact CFD, offline path tracing,
universal browser support, cloud-synced storage, or a finished public deployment
until the matching current evidence exists. Current limits and incomplete
acceptance checks are recorded in VERIFICATION.md.
