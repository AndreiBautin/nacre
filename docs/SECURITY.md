# Security and data handling

This static studio has browser-local projects and no server API, runtime keys,
accounts, or central artwork collection. Imported project files and GPU memory
allocations are the main trust boundaries.

Imports are read as unknown and capped at 2 MB. Validation bounds particle
counts, finite coordinates/velocities, freeze flags, particle sizing, camera,
material, and lighting. Invalid data is rejected before changing the open
artwork. Names use textContent/input values, not HTML. Preview images must be
bounded base64 JPEG data URLs; SVG and HTML URLs are rejected.

Local IndexedDB and downloaded artwork are excluded from deployment. Generated
starting coordinates contain no personal data. Logs accept a closed event
union and numeric particle counts; raw console calls outside the sink are
rejected by lint. No artwork is sent to analytics or third-party APIs.

VITE_ settings are public. Sites source credentials are session-only. The
lockfile pins development dependencies and CI audits at high severity. There
are no production npm dependencies. The revised UI uses system fonts.

Limits: browser data can be cleared/denied, drivers may fail, and a public
static app is not confidential multi-user storage. Export backups for portable
recovery. Deleted projects retain tombstones; a recovery UI is not yet provided.
