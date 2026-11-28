# Security and data handling

## Mixed-sculpture API

The stateless endpoint accepts numeric artwork snapshots, never credentials,
URLs or executable content. Actual streamed bodies are capped at 900,000 bytes,
particles at 1,600 and bonds at 24,000. Coordinates, velocities, indices, rest
lengths, phase values and duplicate bonds are validated before compute. Only
enumerated actions/presets are accepted. JSON media and same-origin browser
requests are required; API responses are not cached. The client caps response
bytes and refuses matter-identity changes. Bodies are not logged or persisted.
Browser saves use a separate namespace and do not overwrite archive projects.

This is a public stateless demo, not an authenticated competitive simulation.
There is no distributed application rate limiter. Hosting limits and per-request
caps bound ordinary use but do not guarantee abuse-free availability.

## Preserved archive

The archive has no runtime keys, accounts or central artwork
collection. The material playground has no persistence or user-content input.
The archive keeps browser-local projects. Imported archive files and GPU memory
allocations are the main trust boundaries. There is no server health endpoint,
database migration or authentication layer to configure.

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

The gate also scans reachable source history, the Git index and working tree for
known credential/private-key patterns, reporting paths without their values.
CI fetches complete reachable history. This bounded pattern scan cannot detect
every kind of sensitive data. Dependency auditing is configured in CI; this
integration does not claim a fresh remote audit result.
Material engines have individual caps; the renderer rejects invalid frame sizes
and indices before GPU upload. The playground defaults to at most 2048 points,
and malformed public settings degrade to documented defaults with closed warning
events. GPU failures stop the loop and offer Reload; driver diagnostic text can
be shown in the error panel.

Limits: browser data can be cleared/denied, drivers may fail, and a public
static app is not confidential multi-user storage. Export backups for portable
recovery. Deleted projects retain tombstones; a recovery UI is not yet provided.
