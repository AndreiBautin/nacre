import { afterAll, beforeAll, expect, test } from 'vitest';
import { create, globals } from 'webgpu';
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { MaterialRenderer } from '../src/platform/material-renderer';
import { createSlime } from '../src/core/materials/slime';
import { createClay } from '../src/core/materials/clay';
import { materialScenes } from '../src/application/materials';
import type { MaterialFrame } from '../src/core/materials/types';

Object.assign(globalThis, globals);
const gpu = create(process.platform === 'linux' ? ['backend=vulkan'] : []);
let device: GPUDevice;
let texture: GPUTexture;
let renderer: MaterialRenderer;
const errors: string[] = [];
const camera = { yaw: 0.35, pitch: 0.23, distance: 6.4, targetY: -0.5 };
beforeAll(async () => {
  const adapter = await gpu.requestAdapter();
  if (!adapter) throw new Error('Native WebGPU required.');
  device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (event) =>
    errors.push(event.error.message),
  );
  texture = device.createTexture({
    size: [512, 384],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  renderer = await MaterialRenderer.forTarget(
    device,
    { width: 512, height: 384, getCurrentTexture: () => texture },
    'rgba8unorm',
  );
}, 30000);
afterAll(() => device?.destroy());

async function capture(
  frame: MaterialFrame,
  name: string,
  particles = false,
  changed = true,
): Promise<Uint8Array> {
  renderer.draw(frame, camera, particles, changed);
  const read = device.createBuffer({
    size: 512 * 384 * 4,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer(
    { texture },
    { buffer: read, bytesPerRow: 512 * 4 },
    [512, 384],
  );
  device.queue.submit([encoder.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const pixels = new Uint8Array(read.getMappedRange()).slice();
  read.unmap();
  read.destroy();
  const png = new PNG({ width: 512, height: 384 });
  png.data = Buffer.from(pixels);
  mkdirSync('artifacts/materials', { recursive: true });
  writeFileSync(`artifacts/materials/${name}.png`, PNG.sync.write(png));
  return pixels;
}

test('production paths draw volumes, opaque points, bubbles, vapor and triangles', async () => {
  for (const scene of materialScenes) {
    const engine = scene.create({ seed: 26, budget: 1024 });
    for (let i = 0; i < 90; i++) engine.step(1 / 60);
    const pixels = await capture(engine.frame, engine.id);
    const blank = await capture(
      {
        positions: new Float32Array([100, 100, 100]),
        colors: new Float32Array(3),
        radii: new Float32Array([0.01]),
        count: 1,
        style: engine.frame.style,
        roughness: engine.frame.roughness,
        metalness: engine.frame.metalness,
        transmission: engine.frame.transmission,
        opacity: engine.frame.opacity,
      },
      `${engine.id}-background`,
    );
    let visible = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (
        Math.abs(pixels[i]! - blank[i]!) +
          Math.abs(pixels[i + 1]! - blank[i + 1]!) +
          Math.abs(pixels[i + 2]! - blank[i + 2]!) >
        15
      )
        visible++;
    }
    expect(
      visible,
      `${engine.id} must be visible against its empty stage`,
    ).toBeGreaterThan(300);
  }
  const frame: MaterialFrame = {
    positions: new Float32Array([-0.5, -0.3, 0, 0.5, -0.3, 0, 0, 0.6, 0]),
    colors: new Float32Array([0.3, 0.7, 0.8, 0.3, 0.7, 0.8, 0.3, 0.7, 0.8]),
    radii: new Float32Array([0.35, 0.35, 0.35]),
    count: 3,
    style: 'grains',
    roughness: 0.2,
    metalness: 0,
    transmission: 0,
    opacity: 1,
  };
  const grains = await capture(frame, 'grains-path');
  const bubbles = await capture({ ...frame, style: 'bubbles' }, 'bubbles-path');
  const vapor = await capture({ ...frame, style: 'vapor' }, 'vapor-path');
  const mesh = await capture(
    { ...frame, style: 'surface', indices: new Uint32Array([0, 1, 2]) },
    'mesh-path',
  );
  expect(grains).not.toEqual(bubbles);
  expect(grains).not.toEqual(vapor);
  expect(grains).not.toEqual(mesh);
  await device.queue.onSubmittedWorkDone();
  expect(errors).toEqual([]);
}, 30000);

test('particle inspection preserves simulation state and restores a cached paused volume exactly', async () => {
  const engine = createSlime({ seed: 26, budget: 1024 });
  for (let i = 0; i < 30; i++) engine.step(1 / 60);
  const positions = engine.frame.positions.slice();
  const surface = await capture(engine.frame, 'inspect-surface');
  const points = await capture(engine.frame, 'inspect-particles', true, false);
  const restored = await capture(
    engine.frame,
    'inspect-restored',
    false,
    false,
  );
  expect(points).not.toEqual(surface);
  expect(restored).toEqual(surface);
  expect(engine.frame.positions).toEqual(positions);
  expect(errors).toEqual([]);
}, 30000);

test('rough clay suppresses the wet white studio reflections on the same geometry', async () => {
  const engine = createClay({ seed: 26, budget: 1024 });
  const rough = await capture(engine.frame, 'clay-matte');
  const glossy = await capture(
    { ...engine.frame, roughness: 0.02 },
    'clay-gloss-comparison',
  );
  const highlights = (pixels: Uint8Array): number => {
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4)
      if ((pixels[i]! + pixels[i + 1]! + pixels[i + 2]!) / 3 > 190) count++;
    return count;
  };
  expect(highlights(glossy)).toBeGreaterThan(highlights(rough) + 40);
  expect(engine.frame.roughness).toBe(0.65);
  expect(errors).toEqual([]);
}, 30000);
