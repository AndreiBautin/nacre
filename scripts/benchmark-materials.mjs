import { build } from 'vite';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';

await build({
  configFile: false,
  logLevel: 'error',
  build: {
    ssr: resolve('src/application/materials.ts'),
    outDir: resolve('artifacts/benchmark'),
    emptyOutDir: false,
    rollupOptions: { output: { entryFileNames: 'materials.mjs' } },
  },
});
const { materialScenes } = await import(
  pathToFileURL(resolve('artifacts/benchmark/materials.mjs')).href
);
const results = [];
for (const scene of materialScenes) {
  for (const budget of [1024, 2048, 4096]) {
    const engine = scene.create({ seed: 26, budget });
    for (let i = 0; i < 10; i++) engine.step(1 / 60);
    const samples = [];
    for (let i = 0; i < 30; i++) {
      const start = performance.now();
      engine.step(1 / 60);
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    results.push({
      material: scene.id,
      budget,
      count: engine.frame.count,
      meanMs: Number(
        (samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(3),
      ),
      p95Ms: Number(samples[Math.floor(samples.length * 0.95)].toFixed(3)),
    });
  }
}
const report = {
  generatedAt: new Date().toISOString(),
  cpu: cpus()[0]?.model ?? 'unknown',
  runtime: process.version,
  scope:
    'CPU solver only; 30 measured frames after 10 warmup frames, under current desktop load',
  results,
};
writeFileSync(
  'artifacts/benchmark/results.json',
  JSON.stringify(report, null, 2),
);
process.stdout.write(JSON.stringify(report, null, 2) + '\n');
