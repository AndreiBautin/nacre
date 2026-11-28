import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git('status', '--porcelain'))
  throw new Error('Commit the reviewed source before preparing a deployment.');
const commit = git('rev-parse', 'HEAD');
const result = spawnSync(
  process.platform === 'win32' ? 'npm.cmd' : 'npm',
  ['run', 'verify'],
  { stdio: 'inherit', shell: process.platform === 'win32' },
);
if (result.status !== 0)
  throw new Error(
    'Verification failed. No deployment artifact was authorized.',
  );
if (git('rev-parse', 'HEAD') !== commit || git('status', '--porcelain'))
  throw new Error(
    'Source changed during verification. Commit and verify again.',
  );
const files = {};
function digest(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (
      full.replaceAll('\\', '/') === 'dist/server/provenance.js' ||
      entry.name === 'molt-verification.json'
    )
      continue;
    if (entry.isDirectory()) digest(full);
    else
      files[full.replaceAll('\\', '/')] = createHash('sha256')
        .update(readFileSync(full))
        .digest('hex');
  }
}
digest('dist');
writeFileSync(
  'dist/molt-verification.json',
  JSON.stringify(
    { commit, gate: 'npm run verify', passed: true, files },
    null,
    2,
  ) + '\n',
);
// The self-describing receipt cannot hash itself. Every executable module and
// asset remains covered; the Worker serves this exact record on the live origin.
writeFileSync(
  'dist/server/provenance.js',
  `export default ${readFileSync('dist/molt-verification.json', 'utf8').trim()};\n`,
);
process.stdout.write(`Deployment gate passed for ${commit}.\n`);
