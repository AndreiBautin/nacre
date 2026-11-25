// Run through Vite's module runner so the benchmark imports the production TS
// engine. This is native offscreen GPU timing, not a browser frame-rate claim.
import { createServer } from 'vite';
import { create, globals } from 'webgpu';
import { mkdirSync, writeFileSync } from 'node:fs';
Object.assign(globalThis, globals);
const gpu = create(process.platform === 'linux' ? ['backend=vulkan'] : []);
const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
});
let device;
try {
  const { FluidGPU } = await server.ssrLoadModule('/src/platform/gpu.ts');
  const { createPreset } = await server.ssrLoadModule('/src/core/presets.ts');
  const adapter = await gpu.requestAdapter({
    powerPreference: 'high-performance',
  });
  if (!adapter) throw new Error('No GPU adapter for benchmark.');
  device = await adapter.requestDevice();
  const errors = [];
  device.addEventListener('uncapturederror', (event) =>
    errors.push(event.error.message),
  );
  const texture = device.createTexture({
    size: [1920, 1080],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const target = {
    width: 1920,
    height: 1080,
    getCurrentTexture: () => texture,
  };
  const engine = await FluidGPU.forTarget(device, target, 'rgba8unorm');
  const settings = {
    camera: { yaw: 0.35, pitch: 0.23, distance: 6.4 },
    material: 'chrome',
    gravity: false,
    light: 1,
  };
  const scenes = [];
  for (const preset of ['sentinel', 'bonsai', 'knot']) {
    engine.load(createPreset(preset));
    const timings = [];
    for (let frame = 0; frame < 100; frame++) {
      const start = performance.now();
      engine.draw(settings, 1 / 60, true);
      await device.queue.onSubmittedWorkDone();
      if (frame >= 10) timings.push(performance.now() - start);
    }
    timings.sort((a, b) => a - b);
    scenes.push({
      preset,
      particles: engine.count,
      frames: timings.length,
      medianMilliseconds: timings[Math.floor(timings.length * 0.5)],
      p95Milliseconds: timings[Math.floor(timings.length * 0.95)],
    });
  }
  if (errors.length) throw new Error(errors.join('\n'));
  const result = {
    kind: 'native-offscreen-gpu',
    resolution: '1920x1080',
    scenes,
    adapter: {
      vendor: adapter.info.vendor,
      architecture: adapter.info.architecture,
      device: adapter.info.device,
      description: adapter.info.description,
    },
  };
  mkdirSync('artifacts', { recursive: true });
  writeFileSync(
    'artifacts/gpu-benchmark.json',
    JSON.stringify(result, null, 2) + '\n',
  );
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} finally {
  device?.destroy();
  await server.close();
}
