import { afterAll, beforeAll, expect, test } from 'vitest';
import { create, globals } from 'webgpu';
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { MaterialRenderer } from '../src/platform/material-renderer';
import { createMaterialSculpture } from '../src/core/material-workspaces';
import { cutSculpture } from '../src/core/immediate-cut';
import { projectCutStroke } from '../src/core/cut-stroke';
import { createSlime } from '../src/core/materials/slime';
import { createClay } from '../src/core/materials/clay';
import { createIce } from '../src/core/materials/ice';
import { createSand } from '../src/core/materials/sand';
import { createSilk } from '../src/core/materials/silk';
import { materialScenes } from '../src/application/materials';
import type { MaterialFrame } from '../src/core/materials/types';
import {
  createMixedSculpture,
  PhysicalSculpture,
  testSculpture,
} from '../src/core/physical-sculpture';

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

test('mixed reconstruction preserves distinct material regions and responds to fired clay', async () => {
  const state = createMixedSculpture();
  const model = new PhysicalSculpture(state);
  const pixels = await capture(model.frame, 'mixed-sculpture');
  let green = 0,
    violet = 0,
    blue = 0;
  for (let k = 0; k < pixels.length; k += 4) {
    const r = pixels[k]!,
      g = pixels[k + 1]!,
      b = pixels[k + 2]!;
    if (g > r * 1.25 && g > b * 1.05 && g > 40) green++;
    if (r > g * 1.06 && b > g * 1.1 && r > 40) violet++;
    if (b > r * 1.12 && b > g && b > 40) blue++;
  }
  expect(green).toBeGreaterThan(100);
  expect(violet).toBeGreaterThan(100);
  expect(blue).toBeGreaterThan(100);
  testSculpture(state, 'heat', 'extreme');
  model.sync();
  const fired = await capture(model.frame, 'mixed-fired');
  expect(fired.some((value, k) => Math.abs(value - pixels[k]!) > 25)).toBe(
    true,
  );
  expect(errors).toEqual([]);
});

async function capture(
  frame: MaterialFrame,
  name: string,
  particles = false,
  changed = true,
  view = camera,
): Promise<Uint8Array> {
  renderer.draw(frame, view, particles, changed);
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
    // Grain pixels only; the flat backdrop is [3, 9, 7]. The old 18..72
    // band mostly counted the former lit studio backdrop, not crevices.
    if (lum < 18) continue;
    lit++;
    if (lum < 100) dark++;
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

test('the empty stage is the portfolio background on every playground path and angle', async () => {
  const styles: MaterialFrame['style'][] = [
    'volume',
    'grains',
    'bubbles',
    'vapor',
    'surface',
  ];
  const views = [
    camera,
    { yaw: Math.PI / 2, pitch: 0.23, distance: 6.4, targetY: -0.5 },
    { yaw: -2.4, pitch: 1.15, distance: 4, targetY: 0.35 },
    { yaw: 1.1, pitch: -0.65, distance: 10, targetY: -0.5 },
  ];
  for (const style of styles) {
    for (const [v, view] of views.entries()) {
      const pixels = await capture(
        {
          positions: new Float32Array([100, 100, 100]),
          colors: new Float32Array([0, 0, 0]),
          radii: new Float32Array([0.01]),
          count: 1,
          style,
          ...(style === 'surface' ? { indices: new Uint32Array(0) } : {}),
          roughness: 0.12,
          metalness: 0,
          transmission: 0.35,
          opacity: 0.6,
        },
        `backdrop-${style}-${v}`,
        false,
        true,
        view,
      );
      let worst = 0;
      for (let i = 0; i < pixels.length; i += 4)
        worst = Math.max(
          worst,
          Math.abs(pixels[i]! - 3),
          Math.abs(pixels[i + 1]! - 9),
          Math.abs(pixels[i + 2]! - 7),
        );
      expect(worst, `${style} view ${v}`).toBeLessThanOrEqual(1);
    }
  }
  expect(errors).toEqual([]);
}, 60000);

// A real topology cut also needs two separate reconstructed silhouettes. Merely
// breaking bonds or drawing a dark groove can pass domain checks and still look
// like one volume in the production Gaussian-density renderer.
test('a full slime slice reconstructs two substantial separate pieces', async () => {
  const view = { yaw: 0, pitch: 0, distance: 6.4, targetY: 0 };
  const before = createMaterialSculpture('slime');
  const original = new PhysicalSculpture(before);
  const blank = await capture(
    {
      ...original.frame,
      positions: new Float32Array([100, 100, 100]),
      count: 1,
    },
    'split-background',
    false,
    true,
    view,
  );
  const mask = (pixels: Uint8Array): Uint8Array => {
    const result = new Uint8Array(512 * 384);
    for (let i = 0; i < result.length; i++) {
      const k = i * 4;
      if (
        Math.abs(pixels[k]! - blank[k]!) +
          Math.abs(pixels[k + 1]! - blank[k + 1]!) +
          Math.abs(pixels[k + 2]! - blank[k + 2]!) >
        20
      )
        result[i] = 1;
    }
    return result;
  };
  const areas = (occupied: Uint8Array): number[] => {
    const sizes: number[] = [];
    for (let i = 0; i < occupied.length; i++) {
      if (!occupied[i]) continue;
      const queue = [i];
      occupied[i] = 0;
      for (let next = 0; next < queue.length; next++) {
        const current = queue[next]!;
        const x = current % 512;
        for (const neighbor of [
          x > 0 ? current - 1 : -1,
          x < 511 ? current + 1 : -1,
          current - 512,
          current + 512,
        ]) {
          if (
            neighbor < 0 ||
            neighbor >= occupied.length ||
            !occupied[neighbor]
          )
            continue;
          occupied[neighbor] = 0;
          queue.push(neighbor);
        }
      }
      sizes.push(queue.length);
    }
    return sizes.filter((size) => size > 150).sort((a, b) => b - a);
  };
  const uncut = await capture(
    original.frame,
    'slime-before-full-slice',
    false,
    true,
    view,
  );
  expect(areas(mask(uncut))).toHaveLength(1);
  const cut = cutSculpture(before, {
    kind: 'knife',
    from: [0, -2.5, 0],
    to: [0, 2.5, 0],
    normal: [0, 0, 1],
    radius: 0.3,
  });
  expect(cut).toBeDefined();
  const model = new PhysicalSculpture(cut!);
  const sliced = await capture(
    model.frame,
    'slime-two-cut-pieces',
    false,
    true,
    view,
  );
  expect(areas(mask(sliced))).toHaveLength(2);
  // A useful gap, not a one-pixel dark seam, passes through the silhouette.
  const occupied = mask(sliced);
  let bridgePixels = 0;
  for (let y = 150; y < 235; y++)
    for (let x = 244; x < 268; x++) bridgePixels += occupied[y * 512 + x]!;
  expect(bridgePixels).toBe(0);
  for (let step = 0; step < 900; step++) model.step(1 / 60);
  const playing = await capture(
    model.frame,
    'slime-cut-after-playing',
    false,
    true,
    { ...view, targetY: -1.2 },
  );
  expect(areas(mask(playing))).toHaveLength(2);
  // The interactive view cuts an already settled body at an oblique angle.
  // A straight-on fresh seed alone misses reconnecting silhouettes in play.
  const settled = new PhysicalSculpture(createMaterialSculpture('slime'));
  for (let step = 0; step < 600; step++) settled.step(1 / 60);
  const oblique = { yaw: 0.35, pitch: 0.23, distance: 6.4, targetY: -0.5 };
  const stroke = projectCutStroke(
    settled.state,
    oblique,
    { left: 0, top: 0, width: 512, height: 384 },
    { x: 267, y: 100 },
    { x: 267, y: 350 },
  );
  expect(stroke?.kind).toBe('knife');
  if (stroke?.kind !== 'knife') throw new Error('Expected full screen slice');
  const separated = cutSculpture(settled.state, stroke);
  expect(separated).toBeDefined();
  const live = new PhysicalSculpture(separated!);
  const justCut = await capture(
    live.frame,
    'slime-settled-oblique-cut',
    false,
    true,
    oblique,
  );
  expect(areas(mask(justCut))).toHaveLength(2);
  for (let step = 0; step < 900; step++) live.step(1 / 60);
  const afterPlay = await capture(
    live.frame,
    'slime-settled-oblique-after-play',
    false,
    true,
    oblique,
  );
  expect(areas(mask(afterPlay))).toHaveLength(2);
  // A settled body at the back wall has room sideways, but a small downward
  // component of an oblique cut can pin an entire side against the floor.
  const corner = new PhysicalSculpture(createMaterialSculpture('slime'));
  for (let step = 0; step < 600; step++) corner.step(1 / 60);
  let maxZ = -Infinity;
  for (let k = 2; k < corner.state.positions.length; k += 3)
    maxZ = Math.max(maxZ, corner.state.positions[k]!);
  for (let k = 2; k < corner.state.positions.length; k += 3)
    corner.state.positions[k]! += 2.55 - maxZ;
  const cornerStroke = projectCutStroke(
    corner.state,
    oblique,
    { left: 0, top: 0, width: 1920, height: 1080 },
    { x: 850, y: 300 },
    { x: 850, y: 940 },
  );
  expect(cornerStroke?.kind).toBe('knife');
  if (cornerStroke?.kind !== 'knife') throw new Error('Expected corner slice');
  const cornerCut = cutSculpture(corner.state, cornerStroke);
  expect(cornerCut).toBeDefined();
  const cornerPieces = new PhysicalSculpture(cornerCut!);
  const cornerPixels = await capture(
    cornerPieces.frame,
    'slime-floor-wall-split',
    false,
    true,
    oblique,
  );
  expect(areas(mask(cornerPixels))).toHaveLength(2);
  expect(errors).toEqual([]);
}, 30000);
