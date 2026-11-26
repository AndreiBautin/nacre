import { spawnSync } from 'node:child_process';

// Fail with paths only: never reproduce a credential in build or CI logs.
const patterns = [
  'sk-(proj-|ant-api[0-9]+-)[A-Za-z0-9_-]{24,}',
  'xai-[A-Za-z0-9_-]{32,}',
  'gh[pousr]_[A-Za-z0-9]{36,}',
  'github_pat_[A-Za-z0-9_]{40,}',
  'AKIA[0-9A-Z]{16}',
  '-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----',
];
function git(args) {
  const result = spawnSync('git', args, {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status === null || result.status > 1)
    throw new Error('Unable to complete the repository credential scan.');
  return result;
}
const revisions = git(['rev-list', '--all'])
  .stdout.trim()
  .split(/\r?\n/)
  .filter(Boolean);
const finds = new Set();
for (const revision of [...revisions, '--cached', '--untracked']) {
  const result = git([
    'grep',
    '-I',
    '-l',
    '-E',
    ...patterns.flatMap((pattern) => ['-e', pattern]),
    revision,
    '--',
  ]);
  for (const line of result.stdout.trim().split(/\r?\n/).filter(Boolean))
    finds.add(line);
}
if (finds.size) {
  process.stderr.write(
    `Possible credentials found in ${finds.size} source locations. Inspect these paths locally; values are not logged.\n${[...finds].join('\n')}\n`,
  );
  process.exitCode = 1;
} else
  process.stdout.write(
    `Credential-pattern scan passed across ${revisions.length} reachable commits, the Git index and working tree.\n`,
  );
