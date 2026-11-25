import { ESLint } from 'eslint';

const eslint = new ESLint();
const probes = [
  "console.log('blocked');",
  'new Date();',
  'Date.now();',
  'Math.random();',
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
process.stdout.write(
  `Confirmed ${probes.length} architectural restrictions.\n`,
);
