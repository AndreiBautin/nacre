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

test('the stage horizon stays seamless and contact sits on y=-1.25', async () => {
  const width = 512;
  const height = 384;
  const pixels = await capture(blankFrame('grains'), 'floor-stage');
  const { eye, forward, right, up } = cameraBasis(camera);
  const aspect = width / height;
  const hits: { radius: number; legacy: number; lum: number }[] = [];
  const rowMean: number[] = [];
  for (let py = 0; py < height; py += 1) {
    let sum = 0;
    for (let px = 0; px < width; px += 1) {
      const index = (py * width + px) * 4;
      sum += luma(pixels, index);
      // Image row 0 is the top; shader NDC +y is up.
      const nx = ((px + 0.5) / width) * 2 - 1;
      const ny = 1 - ((py + 0.5) / height) * 2;
      const rdx = forward[0] + (right[0] * nx * aspect + up[0] * ny) * 0.4142;
      const rdy = forward[1] + (right[1] * nx * aspect + up[1] * ny) * 0.4142;
      const rdz = forward[2] + (right[2] * nx * aspect + up[2] * ny) * 0.4142;
      const scale = Math.hypot(rdx, rdy, rdz);
      const dy = rdy / scale;
      if (dy > -0.02) continue;
      const dirx = rdx / scale;
      const dirz = rdz / scale;
      const t = (-1.25 - eye[1]) / dy;
      if (t <= 0) continue;
      const legacyT = (-1.42 - eye[1]) / dy;
      hits.push({
        radius: Math.hypot(eye[0] + dirx * t, eye[2] + dirz * t),
        legacy: Math.hypot(eye[0] + dirx * legacyT, eye[2] + dirz * legacyT),
        lum: luma(pixels, index),
      });
    }
    rowMean.push(sum / width);
  }
  expect(hits.length).toBeGreaterThan(8_000);
  const band = (min: number, max: number) => {
    let total = 0;
    let count = 0;
    let bright = 0;
    for (const hit of hits) {
      if (hit.radius < min || hit.radius >= max) continue;
      total += hit.lum;
      count += 1;
      if (hit.lum >= 70) bright += 1;
    }
    return { mean: count === 0 ? Number.NaN : total / count, count, bright };
  };
  const contact = band(0, 0.55);
  const inside = band(1.15, 1.7);
  const ring = band(1.9, 2.16);
  const outside = band(2.35, 2.9);
  expect(contact.count).toBeGreaterThan(80);
  expect(inside.count).toBeGreaterThan(80);
  expect(ring.count).toBeGreaterThan(80);
  expect(outside.count).toBeGreaterThan(40);
  expect(contact.mean).toBeLessThan(ring.mean - 1.5);
  expect(ring.mean).toBeLessThan(Math.max(inside.mean, outside.mean) + 2);
  expect(ring.mean).toBeLessThan(48);
  expect(ring.bright).toBe(0);
  let maxStep = 0;
  for (let y = 1; y < rowMean.length; y += 1) {
    maxStep = Math.max(maxStep, Math.abs(rowMean[y]! - rowMean[y - 1]!));
  }
  expect(maxStep).toBeLessThan(4);
  const radialMean = (plane: 'radius' | 'legacy', bin: number) => {
    let total = 0;
    let count = 0;
    for (const hit of hits) {
      if (hit.radius >= 4.2) continue;
      const radius = hit[plane];
      if (radius < bin * 0.35 || radius >= (bin + 1) * 0.35) continue;
      total += hit.lum;
      count += 1;
    }
    return { mean: count === 0 ? Number.NaN : total / count, count };
  };
  const center = radialMean('radius', 0);
  const shoulder = radialMean('radius', 4);
  expect(center.count).toBeGreaterThan(40);
  expect(center.mean).toBeLessThan(shoulder.mean - 2);
  // The contact pool is the Gaussian on the stage plane. The same pixels
  // fit y=-1.42 less tightly, so a restored project cannot slide the floor.
  const poolFit = (plane: 'radius' | 'legacy') => {
    let n = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (const hit of hits) {
      if (hit.radius >= 3.2) continue;
      const x = Math.exp(-hit[plane] * hit[plane] * 0.1);
      const y = hit.lum;
      n += 1;
      sx += x;
      sy += y;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
    }
    const cov = sxy - (sx * sy) / n;
    const vx = sxx - (sx * sx) / n;
    const vy = syy - (sy * sy) / n;
    return cov / Math.sqrt(vx * vy);
  };
  const onStage = poolFit('radius');
  const onLegacy = poolFit('legacy');
  expect(onStage).toBeLessThan(-0.75);
  expect(onStage).toBeLessThan(onLegacy - 0.08);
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

test('full-budget indexed normals fit the renderer buffers without GPU errors', async () => {
  const engine = createFerrofluid({ seed: 4, budget: 4096 });
  for (let frame = 0; frame < 3; frame += 1)
    renderer.draw(engine.frame, camera, false, true);
  await device.queue.onSubmittedWorkDone();
  expect(errors).toEqual([]);
}, 30000);
