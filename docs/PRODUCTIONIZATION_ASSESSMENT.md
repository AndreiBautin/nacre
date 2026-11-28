# Mixed-sculpture assessment

The existing app has a real WebGPU renderer, isolated tested material engines,
validated archive snapshots and a full verification/deployment gate. Preserve
those capabilities. Baseline: 172 tests across 18 files, including native GPU
validation, and a successful Vite build.

The approved change needs a same-origin physics endpoint and browser-owned
mixed state. Material rules remain in core, browser APIs in platform, and HTTP
in server. Lint rejects UI/platform imports from server. No framework replacement,
database, accounts or new external service is warranted.

The initial native composition exposed a 10 fps contact-allocation problem.
Retained typed-array grid lookup and fewer redundant contact sweeps replaced
per-pass string maps. Later local Chrome observations reported 59–60 fps and a
successful actual crush response. This is one desktop observation, not a benchmark.

Remaining acceptance: exact live deployed version, anonymous server action,
browser save/reload and broader interaction review. Mobile and other GPUs remain
unchecked. Pixel tests cannot establish material beauty. Public compute is
request-bounded and stateless, with no distributed application rate limiter.
