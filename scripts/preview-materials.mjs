import { createServer } from 'vite';
import { create, globals } from 'webgpu';
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';

Object.assign(globalThis, globals);
const gpu = create(process.platform === 'linux' ? ['backend=vulkan'] : []);
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
});
let device;
try {
  const { MaterialRenderer } = await server.ssrLoadModule(
    '/src/platform/material-renderer.ts',
  );
  const { materialScenes } = await server.ssrLoadModule(
    '/src/application/materials.ts',
  );
  const adapter = await gpu.requestAdapter();
  if (!adapter)
    throw new Error(
      'A WebGPU adapter is required to render material previews.',
    );
  device = await adapter.requestDevice();
  const errors = [];
  device.addEventListener('uncapturederror', (event) =>
    errors.push(event.error.message),
  );
  mkdirSync('public/materials', { recursive: true });
  for (const scene of materialScenes) {
    const engine = scene.create({ seed: 26, budget: 2048 });
    for (let frame = 0; frame < 120; frame++) engine.step(1 / 60);
    const camera = {
      yaw: 0.35,
      pitch: 0.23,
      distance: scene.id === 'smoke' ? 7.1 : 6.4,
      targetY: scene.id === 'smoke' ? 0.3 : scene.id === 'silk' ? 0.35 : -0.5,
    };
    const sizes =
      scene.id === 'slime'
        ? [
            [256, 192],
            [1280, 720],
          ]
        : [[256, 192]];
    for (const [width, height] of sizes) {
      const texture = device.createTexture({
        size: [width, height],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      });
      const renderer = await MaterialRenderer.forTarget(
        device,
        { width, height, getCurrentTexture: () => texture },
        'rgba8unorm',
      );
      renderer.draw(engine.frame, camera);
      const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
      const read = device.createBuffer({
        size: bytesPerRow * height,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture }, { buffer: read, bytesPerRow }, [
        width,
        height,
      ]);
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const mapped = new Uint8Array(read.getMappedRange());
      const png = new PNG({ width, height });
      for (let row = 0; row < height; row++)
        png.data.set(
          mapped.subarray(row * bytesPerRow, row * bytesPerRow + width * 4),
          row * width * 4,
        );
      writeFileSync(
        width === 1280
          ? 'public/nacre-preview.png'
          : `public/materials/${scene.id}.png`,
        PNG.sync.write(png),
      );
      read.unmap();
      read.destroy();
      texture.destroy();
    }
    process.stdout.write(`Rendered ${scene.id}\n`);
  }
  await device.queue.onSubmittedWorkDone();
  if (errors.length)
    throw new Error(`GPU validation failed: ${errors.join('; ')}`);
} finally {
  device?.destroy();
  await server.close();
}
