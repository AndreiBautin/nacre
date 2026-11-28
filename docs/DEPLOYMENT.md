# Deployment

The existing Site is public. A new source revision is considered deployed only
after its matching version succeeds and anonymous live acceptance passes.
Retain the opaque project ID in .openai/hosting.json. The live URL is
https://liquid-sculpture-studio.andreibautin94.chatgpt.site. The neutral slug
keeps the public URL independent of the provisional replacement name.
The initial verified release is commit 3e26a80d5acdcfbd613903f40c1ebe2195b64624.

Sites is already connected. The new build migrates this same Site to a Worker
ES module at `dist/server/index.js`, default-exporting fetch. The manifest keeps
its project ID and omits static. `scripts/build-worker.mjs` builds the pure API
and packages existing Vite assets into a bounded asset module, preserving the
frontend and archive. The same origin serves HTML/assets and `/api/sculpt`.
No new account, database, paid API or runtime secret is needed. Service-wide
quotas belong to the connected account; no unlimited-hosting claim is made.

## Release flow

1. Commit reviewed source. `node scripts/deployment-gate.mjs` refuses a dirty
   checkout, runs npm run verify, checks that source did not change, and writes
   a commit/hash record into dist/molt-verification.json.
2. Use the Sites source helper with a current session-only source credential,
   an archive path outside the checkout, and commands containing
   `["node", "scripts/deployment-gate.mjs"]`. The pre-push hook runs the same
   deployment gate, including verify, and recreates the hash record after Vite
   replaces dist. Inspect the final archive for the record before saving.
   The Worker serves the same record from `server/provenance.js`. The record
   excludes its own two representations to avoid a circular self-hash, while
   covering every executable module and frontend asset.
3. Save the returned exact pushed commit and matching archive with Sites.
   Public access is authorized by questionnaire choice 3; the registered Site
   now uses public access. Publish only the corresponding saved version.
4. Confirm succeeded status. Inspect the live HTML/assets and verification JSON
   without owner authentication. Compare commit/hash evidence. Cloudflare rejects
   the Python HTTP client with error 1010; do not change its identity to bypass
   that check. Fresh Chrome Incognito access and the public verification JSON
   were observed successfully instead.
5. Exercise editing, persistence, import/export, and capture on the live origin.
   Identify the left monitor and visibly deliver the deployed app there.

The build has no client routes or subdirectory base path. Vite writes a
molt-build metadata tag with the source commit. CI produces a verified-site
artifact; that alone is not publication. Source credentials belong only in
helper stdin/session memory, never files or command arguments.

Local Vite middleware runs the same fetch handler at port 4386; no second
service or API port is required. `/api/health` identifies the actual service.
The Worker has no database, timers, accounts or persistent sessions. Each test
carries a bounded sculpture snapshot and returns its physical edit.

## Configuration and recovery

Public VITE_LOG_LEVEL defaults to warn. VITE_MAX_PARTICLES defaults to 4096
and accepts 256–4096; invalid input degrades with a warning. No VITE_ variable
may contain credentials. Port 4386 is pinned in every local launch reference.

- GPU unavailable: use a current desktop browser with GPU access.
- GPU lost: reload from the last durable project; already-lost unsaved GPU
  state cannot be recovered.
- Save denied: keep the open artwork and export a backup file.
- Invalid import: preserve the open project and report the validation error.
- Port occupied: the launcher refuses to silently pick another port.
- Expired source credential: refresh for the same Site; keep its identity.
- Gate red: repair the failed check and regenerate the exact artifact.

Browser storage is specific to an origin/profile. Local preview and deployment
do not share projects; use backup files to move artwork. Clearing storage can
remove projects. New builds on the same origin preserve that storage.
