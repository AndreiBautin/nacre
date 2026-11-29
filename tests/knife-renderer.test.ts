import { afterAll, beforeAll, expect, test } from 'vitest';
import { create, globals } from 'webgpu';
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { KnifeRenderer } from '../src/platform/knife-renderer';
import { knifeShader } from '../src/platform/knife-shader';
import type { RenderTarget } from '../src/platform/gpu';

Object.assign(globalThis, globals);
const gpu = create(process.platform === 'linux' ? ['backend=vulkan'] : []);
const width = 160;
const height = 210;
const bytesPerRow = 768;
let device: GPUDevice;
let texture: GPUTexture;
let renderer: KnifeRenderer;
const errors: string[] = [];

beforeAll(async () => {
  const adapter = await gpu.requestAdapter();
  if (!adapter) throw new Error('Native WebGPU required.');
  device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (event) =>
    errors.push(event.error.message),
  );
  texture = device.createTexture({
    size: [width, height],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  const target: RenderTarget = {
    width,
    height,
    getCurrentTexture: () => texture,
  };
  renderer = new KnifeRenderer(device, target, 'rgba8unorm');
  const info = await device
    .createShaderModule({ code: knifeShader, label: 'nacre-knife-check' })
    .getCompilationInfo();
  const failures = info.messages.filter((message) => message.type === 'error');
  if (failures.length) {
    throw new Error(failures.map((message) => message.message).join('\n'));
  }
}, 30000);

afterAll(() => {
  renderer?.dispose();
  texture?.destroy();
  device?.destroy();
});

async function readPixels(name: string): Promise<Uint8Array> {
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
  await device.queue.onSubmittedWorkDone();
  await read.mapAsync(GPUMapMode.READ);
  const packed = new Uint8Array(read.getMappedRange());
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    pixels.set(
      packed.subarray(y * bytesPerRow, y * bytesPerRow + width * 4),
      y * width * 4,
    );
  }
  read.unmap();
  read.destroy();
  const png = new PNG({ width, height });
  png.data = Buffer.from(pixels);
  mkdirSync('artifacts/knife', { recursive: true });
  writeFileSync(`artifacts/knife/${name}.png`, PNG.sync.write(png));
  return pixels;
}

function alphaAt(pixels: Uint8Array, x: number, y: number): number {
  return pixels[(y * width + x) * 4 + 3] ?? 0;
}

function opaque(pixels: Uint8Array): number {
  let count = 0;
  for (let i = 3; i < pixels.length; i += 4) if ((pixels[i] ?? 0) > 24) count++;
  return count;
}

test('the blade is a bounded transparent silhouette and tilt keeps the tip', async () => {
  renderer.draw(0, false);
  const rest = await readPixels('blade-rest');
  renderer.draw(0.65, true);
  const tilted = await readPixels('blade-tilt');
  renderer.draw(-0.65, false);
  const other = await readPixels('blade-tilt-back');
  expect(errors).toEqual([]);
  const body = opaque(rest);
  expect(body).toBeGreaterThan(500);
  expect(body).toBeLessThan(width * 48);
  // The blade should read under the stage's display tone curve, rather than
  // becoming an unlit grey sliver against the near-black background.
  let highlights = 0;
  for (let i = 0; i < rest.length; i += 4)
    if (rest[i + 3]! > 200 && rest[i]! > 170) highlights++;
  expect(highlights).toBeGreaterThan(80);
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < width; x++) {
      expect(alphaAt(rest, x, y)).toBeLessThan(8);
      expect(alphaAt(tilted, x, y)).toBeLessThan(8);
    }
  }
  expect(alphaAt(rest, 80, 12)).toBeGreaterThan(100);
  expect(alphaAt(tilted, 80, 12)).toBeGreaterThan(100);
  expect(alphaAt(other, 80, 12)).toBeGreaterThan(100);
  let changed = 0;
  for (let i = 0; i < rest.length; i += 4) {
    if (Math.abs((rest[i] ?? 0) - (tilted[i] ?? 0)) > 12) changed++;
  }
  expect(changed).toBeGreaterThan(40);
  let wide = 0;
  for (let y = 12; y < height; y++) {
    let left = width;
    let right = -1;
    for (let x = 0; x < width; x++) {
      if (alphaAt(rest, x, y) > 24) {
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
    if (right >= 0) wide = Math.max(wide, right - left + 1);
  }
  expect(wide).toBeGreaterThan(4);
  expect(wide).toBeLessThan(28);
  renderer.dispose();
  renderer.draw(0, false);
  await device.queue.onSubmittedWorkDone();
  expect(errors).toEqual([]);
});
