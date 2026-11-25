import { createServer } from 'vite';
import { create, globals } from 'webgpu';
import { PNG } from 'pngjs';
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
  const { createSculptureConcept, SCULPTURE_CONCEPTS } =
    await server.ssrLoadModule('/src/core/sculptures.ts');
  const adapter = await gpu.requestAdapter({
    powerPreference: 'high-performance',
  });
  if (!adapter) throw new Error('GPU unavailable.');
  device = await adapter.requestDevice();
  const targetTexture = device.createTexture({
    size: [64, 64],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const engine = await FluidGPU.forTarget(
    device,
    { width: 64, height: 64, getCurrentTexture: () => targetTexture },
    'rgba8unorm',
  );
  mkdirSync('artifacts/concepts', { recursive: true });
  mkdirSync('public/previews', { recursive: true });
  const requested = process.argv.slice(2);
  for (const concept of SCULPTURE_CONCEPTS.filter(
    (name) => !requested.length || requested.includes(name),
  )) {
    const particles = createSculptureConcept(concept, 4096);
    engine.load(particles);
    const pixels = await engine.capture(
      {
        camera: { yaw: 0.24, pitch: 0.13, distance: 5.6 },
        material: concept === 'fold' ? 'mercury' : 'chrome',
        gravity: false,
        light: 1,
      },
      1024,
      1024,
    );
    const image = new PNG({ width: 1024, height: 1024 });
    image.data = Buffer.from(pixels);
    writeFileSync(`artifacts/concepts/${concept}.png`, PNG.sync.write(image));
    if (concept === 'knot') {
      const gold = new PNG({ width: 1024, height: 1024 });
      gold.data = Buffer.from(
        await engine.capture(
          {
            camera: { yaw: 0.24, pitch: 0.13, distance: 5.6 },
            material: 'gold',
            gravity: false,
            light: 1,
          },
          1024,
          1024,
        ),
      );
      writeFileSync('artifacts/concepts/knot-gold.png', PNG.sync.write(gold));
    }
    const thumbnail = new PNG({ width: 256, height: 192 });
    thumbnail.data = Buffer.from(
      await engine.capture(
        {
          camera: { yaw: 0.24, pitch: 0.13, distance: 5.6 },
          material: concept === 'fold' ? 'mercury' : 'chrome',
          gravity: false,
          light: 1,
        },
        256,
        192,
      ),
    );
    writeFileSync(`public/previews/${concept}.png`, PNG.sync.write(thumbnail));
    process.stdout.write(
      `${concept}: ${particles.length / 8} editable particles\n`,
    );
  }
} finally {
  device?.destroy();
  await server.close();
}
