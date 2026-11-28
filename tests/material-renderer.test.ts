import { afterAll, beforeAll, expect, test } from 'vitest';
import { create, globals } from 'webgpu';
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { MaterialRenderer } from '../src/platform/material-renderer';
import { createSlime } from '../src/core/materials/slime';
import { createClay } from '../src/core/materials/clay';
import { createIce } from '../src/core/materials/ice';
import { createSand } from '../src/core/materials/sand';
import { createSilk } from '../src/core/materials/silk';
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

function channelMeans(pixels: Uint8Array): {
  r: number;
  g: number;
  b: number;
  n: number;
} {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = pixels[i]! + pixels[i + 1]! + pixels[i + 2]!;
    if (lum < 28) continue;
    r += pixels[i]!;
    g += pixels[i + 1]!;
    b += pixels[i + 2]!;
    n++;
  }
  return {
    r: r / Math.max(1, n),
    g: g / Math.max(1, n),
    b: b / Math.max(1, n),
    n,
  };
}

test('crystalline ice transmits the stage and stays cooler than an opaque chalk shade', async () => {
  const engine = createIce({ seed: 26, budget: 1024 });
  expect(engine.frame.transmission).toBe(0.85);
  expect(engine.frame.roughness).toBe(0.06);
  expect(engine.frame.style).toBe('volume');
  const ice = await capture(engine.frame, 'ice-crystal');
  const chalk = await capture(
    { ...engine.frame, transmission: 0, roughness: 0.65 },
    'ice-chalk-comparison',
  );
  const blank = await capture(
    {
      positions: new Float32Array([100, 100, 100]),
      colors: engine.frame.colors.slice(0, 3),
      radii: new Float32Array([0.01]),
      count: 1,
      style: 'volume',
      roughness: 0.06,
      metalness: 0,
      transmission: 0.85,
      opacity: 0.6,
    },
    'ice-blank',
  );
  let body = 0;
  let closerToStage = 0;
  let iceCool = 0;
  let chalkCool = 0;
  for (let i = 0; i < ice.length; i += 4) {
    const iceDelta =
      Math.abs(ice[i]! - blank[i]!) +
      Math.abs(ice[i + 1]! - blank[i + 1]!) +
      Math.abs(ice[i + 2]! - blank[i + 2]!);
    const chalkDelta =
      Math.abs(chalk[i]! - blank[i]!) +
      Math.abs(chalk[i + 1]! - blank[i + 1]!) +
      Math.abs(chalk[i + 2]! - blank[i + 2]!);
    if (chalkDelta < 15 && iceDelta < 15) continue;
    body++;
    if (iceDelta + 12 < chalkDelta) closerToStage++;
    iceCool += ice[i + 2]! - ice[i]!;
    chalkCool += chalk[i + 2]! - chalk[i]!;
  }
  expect(body).toBeGreaterThan(300);
  expect(closerToStage).toBeGreaterThan(body * 0.08);
  expect(iceCool / body).toBeGreaterThan(chalkCool / body + 4);
  const slime = createSlime({ seed: 26, budget: 1024 });
  for (let i = 0; i < 20; i++) slime.step(1 / 60);
  const slimePixels = await capture(slime.frame, 'slime-still-green');
  const mean = channelMeans(slimePixels);
  expect(mean.g).toBeGreaterThan(mean.r + 4);
  expect(slime.frame.roughness).toBeGreaterThan(0.09);
  expect(errors).toEqual([]);
}, 30000);

test('sand grains keep dark crevices and silk cloth is not a glass slab', async () => {
  const sand = createSand({ seed: 26, budget: 1024 });
  const grains = await capture(sand.frame, 'sand-grains');
  let dark = 0;
  let bright = 0;
  let lit = 0;
  for (let i = 0; i < grains.length; i += 4) {
    const lum = (grains[i]! + grains[i + 1]! + grains[i + 2]!) / 3;
    if (lum < 18) continue;
    lit++;
    if (lum < 72) dark++;
    if (lum > 150) bright++;
  }
  expect(lit).toBeGreaterThan(300);
  expect(dark).toBeGreaterThan(80);
  expect(bright).toBeGreaterThan(20);
  const silk = createSilk({ seed: 26, budget: 1024 });
  for (let i = 0; i < 40; i++) silk.step(1 / 60);
  expect(silk.frame.style).toBe('surface');
  expect(silk.frame.indices?.length ?? 0).toBeGreaterThan(6);
  const cloth = await capture(silk.frame, 'silk-drape');
  const glass = await capture(
    { ...silk.frame, transmission: 0.85, roughness: 0.06 },
    'silk-glass-comparison',
  );
  let differ = 0;
  for (let i = 0; i < cloth.length; i += 4) {
    if (
      Math.abs(cloth[i]! - glass[i]!) +
        Math.abs(cloth[i + 1]! - glass[i + 1]!) +
        Math.abs(cloth[i + 2]! - glass[i + 2]!) >
      20
    )
      differ++;
  }
  expect(differ).toBeGreaterThan(200);
  expect(errors).toEqual([]);
}, 30000);

test('the empty stage is a continuous navy studio without a horizon seam or rim', async () => {
  const pixels = await capture(
    {
      positions: new Float32Array([100, 100, 100]),
      colors: new Float32Array([0, 0, 0]),
      radii: new Float32Array([0.01]),
      count: 1,
      style: 'volume',
      roughness: 0.12,
      metalness: 0,
      transmission: 0.35,
      opacity: 0.6,
    },
    'studio-backdrop',
  );
  const width = 512;
  const height = 384;
  const at = (x: number, y: number): [number, number, number] => {
    const i = (y * width + x) * 4;
    return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
  };
  const rowMean: number[] = [];
  let maxStep = 0;
  let darkest = 255;
  let brightest = 0;
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width; x += 4) {
      const [r, g, b] = at(x, y);
      const lum = (r + g + b) / 3;
      sum += lum;
      darkest = Math.min(darkest, lum);
      brightest = Math.max(brightest, lum);
    }
    const mean = sum / (width / 4);
    if (y > 0) maxStep = Math.max(maxStep, Math.abs(mean - rowMean[y - 1]!));
    rowMean.push(mean);
  }
  const upper = rowMean.slice(0, 80).reduce((a, b) => a + b, 0) / 80;
  const lower = rowMean.slice(height - 80).reduce((a, b) => a + b, 0) / 80;
  let teal = 0;
  let lilac = 0;
  let navy = 0;
  let samples = 0;
  for (let y = 8; y < height; y += 16) {
    for (let x = 8; x < width; x += 16) {
      const [r, g, b] = at(x, y);
      samples++;
      if (b > r + 4 && b > g) navy++;
      if (g > r + 1) teal++;
      if (r + 1 > g && b > r) lilac++;
    }
  }
  let contact = 0;
  let shoulder = 0;
  let n = 0;
  for (let y = height - 48; y < height - 8; y++) {
    for (let x = 200; x < 312; x += 4) {
      contact += (at(x, y)[0] + at(x, y)[1] + at(x, y)[2]) / 3;
      const s = at(x < 256 ? 24 : 480, y);
      shoulder += (s[0] + s[1] + s[2]) / 3;
      n++;
    }
  }
  expect(maxStep).toBeLessThan(4);
  expect(Math.abs(upper - lower)).toBeGreaterThan(3);
  expect(brightest).toBeLessThan(96);
  expect(darkest).toBeGreaterThan(4);
  expect(navy).toBeGreaterThan(samples * 0.7);
  expect(teal).toBeGreaterThan(20);
  expect(lilac).toBeGreaterThan(20);
  expect(contact / n).toBeLessThan(shoulder / n - 1);
  expect(errors).toEqual([]);
}, 30000);
