# Deployment

Status: publicly deployed. Live-origin acceptance checks are being completed.
Retain the opaque project ID in .openai/hosting.json. The live URL is
https://liquid-sculpture-studio.andreibautin94.chatgpt.site. The neutral slug
keeps the public URL independent of the provisional replacement name.
The initial verified release is commit 3e26a80d5acdcfbd613903f40c1ebe2195b64624.

Sites is already connected and accepts the static dist build. No new hosting
account, backend, database service, paid API, or app runtime secret is needed.
Other static hosts could serve dist but add deployment/account setup without
helping the requested experience. Service-wide quotas belong to the connected
Sites account; no unlimited-hosting promise is made.

## Release flow

1. Commit reviewed source. `node scripts/deployment-gate.mjs` refuses a dirty
   checkout, runs npm run verify, checks that source did not change, and writes
   a commit/hash record into dist/molt-verification.json.
2. Use the Sites source helper with a current session-only source credential,
   an archive path outside the checkout, and commands containing
   `["node", "scripts/deployment-gate.mjs"]`. The pre-push hook runs the same
   deployment gate, including verify, and recreates the hash record after Vite
   replaces dist. Inspect the final archive for the record before saving.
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
