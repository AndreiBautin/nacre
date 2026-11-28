import { ESLint } from 'eslint';

const eslint = new ESLint();
const probes = [
  "console.log('blocked');",
  'new Date();',
  'Date.now();',
  'Math.random();',
  'crypto.randomUUID();',
  'void process.env;',
  'indexedDB.open("blocked");',
  'localStorage.clear();',
  'void import.meta.env;',
  "import '../platform/config';",
  "import 'three';",
];
for (const code of probes) {
  const [result] = await eslint.lintText(code, {
    filePath: 'src/core/probe.ts',
  });
  if (
    !result?.messages.some((message) =>
      message.ruleId?.startsWith('no-restricted-'),
    )
  ) {
    throw new Error(`Boundary did not reject: ${code}`);
  }
}
for (const file of [
  'src/platform/storage.ts',
  'src/platform/runtime.ts',
  'src/platform/config.ts',
]) {
  const [result] = await eslint.lintText("console.log('blocked');", {
    filePath: file,
  });
  if (
    !result?.messages.some(
      (message) => message.ruleId === 'no-restricted-syntax',
    )
  )
    throw new Error(`Raw logging escaped its sink in ${file}`);
}
process.stdout.write(
  `Confirmed ${probes.length} architectural restrictions.\n`,
);
for (const code of [
  "import '../ui/playground';",
  "import '../platform/storage';",
]) {
  const [result] = await eslint.lintText(code, {
    filePath: 'src/server/probe.ts',
  });
  if (
    !result?.messages.some(
      (message) => message.ruleId === 'no-restricted-imports',
    )
  )
    throw new Error(
      'Server dependency boundary did not reject its planted violation.',
    );
}
