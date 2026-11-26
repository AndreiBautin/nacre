import { afterAll, beforeAll, expect, test } from 'vitest';
import { create, globals } from 'webgpu';
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { MaterialRenderer } from '../src/platform/material-renderer';
import {
  createFerrofluid,
  ferrofluidGrid,
} from '../src/core/materials/ferrofluid';
import { createFoam } from '../src/core/materials/foam';
import { createSmoke } from '../src/core/materials/smoke';
import { cameraBasis } from '../src/core/camera';
import type { Camera } from '../src/core/project';
import type { MaterialFrame } from '../src/core/materials/types';

Object.assign(globalThis, globals);
const gpu = create(process.platform === 'linux' ? ['backend=vulkan'] : []);
let device: GPUDevice;
let texture: GPUTexture;
let renderer: MaterialRenderer;
const errors: string[] = [];
const camera: Camera = {
  yaw: 0.35,
  pitch: 0.23,
  distance: 6.4,
  targetY: -0.5,
};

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
): Promise<Uint8Array> {
  renderer.draw(frame, camera, false, true);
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

function blankFrame(style: MaterialFrame['style']): MaterialFrame {
  return {
    positions: new Float32Array([80, 80, 80]),
    colors: new Float32Array(3),
    radii: new Float32Array([0.01]),
    count: 1,
    style,
    roughness: 0.2,
    metalness: 0,
    transmission: 0,
    opacity: 1,
  };
}

function luma(pixels: Uint8Array, index: number): number {
  return (
    pixels[index]! * 0.2126 +
    pixels[index + 1]! * 0.7152 +
    pixels[index + 2]! * 0.0722
  );
}

test('ferrofluid settles into a shallow disc with separated spikes', () => {
  const engine = createFerrofluid({ seed: 26, budget: 1024 });
  for (let step = 0; step < 90; step += 1) engine.step(1 / 60);
  const { positions, count } = engine.frame;
  const cols = ferrofluidGrid(1024);
  let edge = 0;
  let corner = Infinity;
  let low = 0;
  let spikes = 0;
  let surface = 0;
  for (let iz = 0; iz < cols; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) {
      const cell = iz * cols + ix;
      if (cell >= count) continue;
      const x = positions[cell * 3] ?? 0;
      const y = positions[cell * 3 + 1] ?? 0;
      const z = positions[cell * 3 + 2] ?? 0;
      if (y < -1.23) continue;
      surface += 1;
      const radius = Math.hypot(x, z);
      if (iz === 0 && ix === Math.floor(cols / 2)) edge = radius;
      if (iz === 0 && ix === 0) corner = radius;
      if (y < -0.98) low += 1;
      if (ix > 0 && iz > 0 && ix < cols - 1 && iz < cols - 1 && y > -0.9) {
        const neighbors = [
          -cols - 1,
          -cols,
          -cols + 1,
          -1,
          1,
          cols - 1,
          cols,
          cols + 1,
        ];
        if (
          neighbors.every((offset) => y > positions[(cell + offset) * 3 + 1]!)
        )
          spikes += 1;
      }
    }
  }
  expect(edge).toBeGreaterThan(1.5);
  expect(corner).toBeGreaterThan(1.45);
  expect(corner).toBeLessThan(1.7);
  expect(Math.abs(corner - edge)).toBeLessThan(0.08);
  expect(low / surface).toBeGreaterThan(0.55);
  // Count separate local maxima, rather than many vertices on one tall plateau.
  expect(spikes).toBeGreaterThan(6);
  expect(spikes).toBeLessThan(50);
});

test('the stage floor is the fixed y=-1.25 plane', async () => {
  const pixels = await capture(blankFrame('grains'), 'floor-stage');
  const { eye, forward, right, up } = cameraBasis(camera);
  const aspect = 512 / 384;
  const medianOn = (flip: boolean, floorY: number): number => {
    const radii: number[] = [];
    for (let py = 2; py < 382; py += 1) {
      for (let px = 2; px < 510; px += 1) {
        const index = (py * 512 + px) * 4;
        const blue = pixels[index + 2] ?? 0;
        if (blue < 70) continue;
        const u = (px + 0.5) / 512;
        const v = flip ? 1 - (py + 0.5) / 384 : (py + 0.5) / 384;
        const xy = [(u * 2 - 1) * aspect, v * 2 - 1] as const;
        const rdx = forward[0] + (right[0] * xy[0] + up[0] * xy[1]) * 0.4142;
        const rdy = forward[1] + (right[1] * xy[0] + up[1] * xy[1]) * 0.4142;
        const rdz = forward[2] + (right[2] * xy[0] + up[2] * xy[1]) * 0.4142;
        const scale = Math.hypot(rdx, rdy, rdz);
        const dy = rdy / scale;
        if (dy > -0.001) continue;
        const t = (floorY - eye[1]) / dy;
        if (t <= 0) continue;
        radii.push(
          Math.hypot(eye[0] + (rdx / scale) * t, eye[2] + (rdz / scale) * t),
        );
      }
    }
    if (radii.length < 30) return Number.NaN;
    radii.sort((a, b) => a - b);
    return radii[Math.floor(radii.length / 2)] ?? Number.NaN;
  };
  const upright = medianOn(false, -1.25);
  const flipped = medianOn(true, -1.25);
  const useFlipped = Math.abs(flipped - 2.03) < Math.abs(upright - 2.03);
  const median = useFlipped ? flipped : upright;
  expect(median).toBeGreaterThan(1.95);
  expect(median).toBeLessThan(2.15);
  const legacyRadius = medianOn(useFlipped, -1.42);
  expect(Math.abs(legacyRadius - 2.03)).toBeGreaterThan(0.12);
  expect(errors).toEqual([]);
}, 30000);

function opticSheet(transmission: number, metalness: number): MaterialFrame {
  return {
    positions: new Float32Array([
      -0.9, -0.45, 0.15, 0.85, -0.4, -0.2, 0.05, 0.95, 0.05, -0.15, -0.2, 0.85,
    ]),
    colors: new Float32Array([
      0.62, 0.82, 0.96, 0.62, 0.82, 0.96, 0.7, 0.88, 0.98, 0.55, 0.76, 0.94,
    ]),
    radii: new Float32Array([0.05, 0.05, 0.05, 0.05]),
    count: 4,
    style: 'surface',
    indices: new Uint32Array([0, 1, 2, 0, 3, 1]),
    roughness: 0.06,
    metalness,
    transmission,
    opacity: 1,
  };
}

test('mesh transmission reads as ice and smooth satin differs from a sharp metal', async () => {
  const ice = await capture(opticSheet(0.92, 0.02), 'ice-transmission');
  const opaque = await capture(opticSheet(0, 0.02), 'satin-sheet');
  const metal = await capture(opticSheet(0, 0.8), 'metal-sheet');
  expect(ice).not.toEqual(opaque);
  expect(opaque).not.toEqual(metal);
  let iceBlue = 0;
  let iceRed = 0;
  let samples = 0;
  for (let i = 0; i < ice.length; i += 4) {
    const delta =
      Math.abs(ice[i]! - opaque[i]!) +
      Math.abs(ice[i + 1]! - opaque[i + 1]!) +
      Math.abs(ice[i + 2]! - opaque[i + 2]!);
    if (delta < 12) continue;
    iceBlue += ice[i + 2]!;
    iceRed += ice[i]!;
    samples += 1;
  }
  expect(samples).toBeGreaterThan(80);
  expect(iceBlue / samples).toBeGreaterThan(iceRed / samples + 4);
  expect(errors).toEqual([]);
}, 30000);

test('foam stays a filled froth and smoke keeps a soft lilac body', async () => {
  const foam = createFoam({ seed: 26, budget: 480 });
  const smoke = createSmoke({ seed: 26, budget: 1024 });
  for (let step = 0; step < 40; step += 1) {
    foam.step(1 / 60);
    smoke.step(1 / 60);
  }
  const foamPixels = await capture(foam.frame, 'foam-filled');
  const smokePixels = await capture(smoke.frame, 'smoke-plume');
  const stage = await capture(blankFrame('bubbles'), 'foam-stage');
  let foamLit = 0;
  let minX = 512;
  let maxX = 0;
  let minY = 384;
  let maxY = 0;
  for (let py = 0; py < 384; py += 1) {
    for (let px = 0; px < 512; px += 1) {
      const index = (py * 512 + px) * 4;
      const delta =
        Math.abs(foamPixels[index]! - stage[index]!) +
        Math.abs(foamPixels[index + 1]! - stage[index + 1]!) +
        Math.abs(foamPixels[index + 2]! - stage[index + 2]!);
      if (delta < 18) continue;
      foamLit += 1;
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minY = Math.min(minY, py);
      maxY = Math.max(maxY, py);
    }
  }
  const box = Math.max(1, (maxX - minX) * (maxY - minY));
  expect(foamLit).toBeGreaterThan(2500);
  expect(foamLit / box).toBeGreaterThan(0.28);
  let tinted = 0;
  let lilac = 0;
  for (let i = 0; i < smokePixels.length; i += 4) {
    if (luma(smokePixels, i) < 18) continue;
    if (
      Math.abs(smokePixels[i]! - stage[i % stage.length]!) +
        Math.abs(smokePixels[i + 1]! - stage[(i + 1) % stage.length]!) <
      8
    ) {
      continue;
    }
    tinted += 1;
    if (
      (smokePixels[i + 2] ?? 0) + (smokePixels[i] ?? 0) >
      (smokePixels[i + 1] ?? 0) * 1.15
    )
      lilac += 1;
  }
  expect(tinted).toBeGreaterThan(1500);
  expect(lilac / tinted).toBeGreaterThan(0.45);
  expect(errors).toEqual([]);
}, 30000);

test('indexed normals for a full ferrofluid mesh stay cheap', async () => {
  const engine = createFerrofluid({ seed: 4, budget: 4096 });
  const started = performance.now();
  for (let frame = 0; frame < 20; frame += 1)
    renderer.draw(engine.frame, camera, false, true);
  await device.queue.onSubmittedWorkDone();
  const perFrame = (performance.now() - started) / 20;
  expect(perFrame).toBeLessThan(12);
  expect(errors).toEqual([]);
}, 30000);
