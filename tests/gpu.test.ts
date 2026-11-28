import { afterAll, beforeAll, expect, test } from 'vitest';
import { create, globals } from 'webgpu';
import {
  FluidGPU,
  type RenderTarget,
  type RenderSettings,
} from '../src/platform/gpu';
import { createPreset } from '../src/core/presets';
import {
  MATERIALS,
  ANIMATED_MATERIALS,
  PRESETS,
  parseProject,
  validateSnapshot,
  type Snapshot,
} from '../src/core/project';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { integrateIsolated } from '../src/core/simulation';

Object.assign(globalThis, globals);
const gpu = create(process.platform === 'linux' ? ['backend=vulkan'] : []);
let device: GPUDevice;
let engine: FluidGPU;
const errors: string[] = [];
function pngBytes(
  width: number,
  height: number,
  pixels: Uint8ClampedArray,
): Buffer {
  const png = new PNG({ width, height });
  png.data = Buffer.from(pixels);
  return PNG.sync.write(png);
}
const settings: RenderSettings = {
  camera: { yaw: 0.35, pitch: 0.23, distance: 6.4 },
  material: 'chrome',
  gravity: false,
  light: 1,
};
beforeAll(async () => {
  const adapter = await gpu.requestAdapter({
    powerPreference: 'high-performance',
  });
  if (!adapter) throw new Error('GPU validation requires a WebGPU adapter.');
  process.stdout.write(
    `GPU validation adapter: ${adapter.info.description || adapter.info.device || adapter.info.architecture}\n`,
  );
  device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (event) =>
    errors.push(event.error.message),
  );
  let texture: GPUTexture | undefined;
  const target: RenderTarget = {
    width: 64,
    height: 64,
    getCurrentTexture: () => {
      if (
        !texture ||
        texture.width !== target.width ||
        texture.height !== target.height
      ) {
        texture?.destroy();
        texture = device.createTexture({
          size: [target.width, target.height],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
      }
      return texture;
    },
  };
  engine = await FluidGPU.forTarget(device, target, 'rgba8unorm');
}, 30000);
afterAll(() => {
  device?.destroy();
});

test('Slime deforms real particles, retains its form, and keeps frozen anchors exact', async () => {
  mkdirSync('artifacts', { recursive: true });
  const initial = createPreset('fold', 1024);
  initial[3] = 1;
  engine.load(initial);
  engine.brush.active = false;
  const slime = { ...settings, material: 'slime' as const, gravity: true };
  const before = await engine.capture(slime, 320, 240);
  for (let frame = 1; frame <= 120; frame++)
    engine.draw({ ...slime, time: frame / 60 }, 1 / 60, true);
  const moved = await engine.readParticles();
  expect(Array.from(moved.slice(0, 4))).toEqual(
    Array.from(initial.slice(0, 4)),
  );
  let maximum = 0;
  for (let i = 0; i < moved.length; i += 8)
    maximum = Math.max(
      maximum,
      Math.hypot(
        moved[i]! - initial[i]!,
        moved[i + 1]! - initial[i + 1]!,
        moved[i + 2]! - initial[i + 2]!,
      ),
    );
  expect(maximum).toBeGreaterThan(0.025);
  expect(maximum).toBeLessThan(0.5);
  expect(moved.every(Number.isFinite)).toBe(true);
  const after = await engine.capture({ ...slime, time: 2 }, 320, 240);
  expect(after).not.toEqual(before);
  writeFileSync('artifacts/slime-before.png', pngBytes(320, 240, before));
  writeFileSync('artifacts/slime-moving.png', pngBytes(320, 240, after));
  engine.draw({ ...slime, time: 5 }, 1 / 60, false);
  expect(await engine.readParticles()).toEqual(moved);
  engine.freezeAll(true);
  engine.draw(slime, 0, false);
  const frozen = await engine.readParticles();
  for (let frame = 1; frame <= 20; frame++)
    engine.draw({ ...slime, time: 5 + frame / 60 }, 1 / 60, true);
  expect(await engine.readParticles()).toEqual(frozen);
  expect(errors).toEqual([]);
}, 30000);

test('Slime remembers a pulled edit instead of snapping back to its loaded shape', async () => {
  engine.load(new Float32Array([0, 0, 0, 0, 0, 0, 0, 0]));
  engine.brush = {
    ...engine.brush,
    active: true,
    tool: 'pull',
    point: [0, 0, 0],
    delta: [0.4, 0, 0],
    radius: 1,
    strength: 1,
  };
  const slime = { ...settings, material: 'slime' as const };
  engine.draw({ ...slime, time: 0 }, 1 / 60, true);
  engine.brush.active = false;
  for (let frame = 1; frame <= 100; frame++)
    engine.draw({ ...slime, time: frame / 60 }, 1 / 60, true);
  expect((await engine.readParticles())[0]).toBeGreaterThan(0.25);
  expect(errors).toEqual([]);
}, 30000);

test('Slime settles from supplied energy and has no time-driven breathing', async () => {
  const initial = new Float32Array([0, 0, 0, 0, 0.2, 0.1, 0, 0]);
  const run = async (timeOffset: number) => {
    engine.load(initial);
    engine.brush.active = false;
    let earlyEnergy = 0;
    for (let frame = 1; frame <= 120; frame++) {
      engine.draw(
        {
          ...settings,
          material: 'slime',
          slimeIdle: false,
          time: timeOffset + frame / 60,
        },
        1 / 60,
        true,
      );
      if (frame === 20) {
        const p = await engine.readParticles();
        earlyEnergy =
          8 * (p[0]! ** 2 + p[1]! ** 2 + p[2]! ** 2) +
          p[4]! ** 2 +
          p[5]! ** 2 +
          p[6]! ** 2;
      }
    }
    return { particles: await engine.readParticles(), earlyEnergy };
  };
  const first = await run(0),
    otherTime = await run(500);
  expect(otherTime.particles).toEqual(first.particles);
  const p = first.particles;
  const remainingEnergy =
    8 * (p[0]! ** 2 + p[1]! ** 2 + p[2]! ** 2) +
    p[4]! ** 2 +
    p[5]! ** 2 +
    p[6]! ** 2;
  expect(remainingEnergy).toBeLessThan(first.earlyEnergy * 0.3);
  expect(
    Math.hypot(first.particles[0]!, first.particles[1]!, first.particles[2]!),
  ).toBeLessThan(0.03);
  expect(errors).toEqual([]);
}, 30000);

test('Slime keeps subtle localized motion after initial settling, with an unchanged camera', async () => {
  const initial = createPreset('fold', 512);
  engine.load(initial);
  engine.brush.active = false;
  const slime = { ...settings, material: 'slime' as const, gravity: false };
  for (let frame = 1; frame <= 300; frame++)
    engine.draw({ ...slime, time: frame / 60 }, 1 / 60, true);
  const settled = await engine.readParticles();
  const before = await engine.capture({ ...slime, time: 5 }, 320, 240);
  for (let frame = 301; frame <= 420; frame++)
    engine.draw({ ...slime, time: frame / 60 }, 1 / 60, true);
  const later = await engine.readParticles();
  let maximum = 0,
    total = 0;
  for (let i = 0; i < later.length; i += 8) {
    const distance = Math.hypot(
      later[i]! - settled[i]!,
      later[i + 1]! - settled[i + 1]!,
      later[i + 2]! - settled[i + 2]!,
    );
    maximum = Math.max(maximum, distance);
    total += distance;
  }
  expect(maximum).toBeGreaterThan(0.025);
  expect(maximum).toBeLessThan(0.2);
  expect(total / engine.count).toBeGreaterThan(0.008);
  const after = await engine.capture({ ...slime, time: 7 }, 320, 240);
  let changed = 0;
  for (let i = 0; i < before.length; i += 4)
    if (
      Math.abs(before[i]! - after[i]!) +
        Math.abs(before[i + 1]! - after[i + 1]!) +
        Math.abs(before[i + 2]! - after[i + 2]!) >
      10
    )
      changed++;
  expect(changed).toBeGreaterThan(300);
  expect(slime.camera).toEqual(settings.camera);
  writeFileSync('artifacts/slime-idle-before.png', pngBytes(320, 240, before));
  writeFileSync('artifacts/slime-idle-after.png', pngBytes(320, 240, after));
  expect(errors).toEqual([]);
}, 30000);

test.each(ANIMATED_MATERIALS)(
  'paused %s visibly flows without moving particles or the camera',
  async (material) => {
    const particles = createPreset('fold');
    engine.load(particles);
    engine.brush.active = false;
    const camera = { ...settings.camera };
    const first = await engine.capture(
      { ...settings, camera, material, time: 0 },
      320,
      240,
    );
    const later = await engine.capture(
      { ...settings, camera, material, time: 3 },
      320,
      240,
    );
    let changed = 0;
    for (let i = 0; i < first.length; i += 4)
      if (
        Math.abs(first[i]! - later[i]!) +
          Math.abs(first[i + 1]! - later[i + 1]!) +
          Math.abs(first[i + 2]! - later[i + 2]!) >
        8
      )
        changed++;
    expect(changed).toBeGreaterThan(500);
    expect(await engine.readParticles()).toEqual(particles);
    expect(camera).toEqual(settings.camera);
    expect(
      await engine.capture(
        { ...settings, camera, material, time: 0 },
        320,
        240,
      ),
    ).toEqual(first);
    expect(errors).toEqual([]);
  },
);

test('classic Pearl remains still when only presentation time changes', async () => {
  engine.load(createPreset('fold'));
  engine.brush.active = false;
  const first = await engine.capture(
    { ...settings, material: 'pearl', time: 0 },
    160,
    120,
  );
  expect(
    await engine.capture({ ...settings, material: 'pearl', time: 3 }, 160, 120),
  ).toEqual(first);
});
test('all production shaders compile and frozen anchors remain exact under gravity', async () => {
  const initial = new Float32Array([
    0, 0.7, 0, 1, 0, 0, 0, 0, 0.15, 0.7, 0, 0, 0, 0, 0, 0,
  ]);
  engine.load(initial);
  for (let i = 0; i < 30; i++)
    engine.draw({ ...settings, gravity: true }, 1 / 60, true);
  const result = await engine.readParticles();
  expect(Array.from(result.slice(0, 4))).toEqual([0, Math.fround(0.7), 0, 1]);
  expect(result[9]).toBeLessThan(0.7);
  expect(Array.from(result).every(Number.isFinite)).toBe(true);
  expect(errors).toEqual([]);
}, 30000);
test('global thaw releases a frozen particle and freeze stops it exactly', async () => {
  engine.load(new Float32Array([0, 0.7, 0, 1, 0, 0, 0, 0]));
  engine.freezeAll(false);
  engine.draw(settings, 0, false);
  const thawed = await engine.readParticles();
  expect(thawed[3]).toBe(0);
  engine.draw({ ...settings, gravity: true }, 1 / 60, true);
  expect((await engine.readParticles())[1]).toBeLessThan(0.7);
  engine.freezeAll(true);
  engine.draw(settings, 0, false);
  const frozen = await engine.readParticles();
  for (let i = 0; i < 10; i++)
    engine.draw({ ...settings, gravity: true }, 1 / 60, true);
  expect(await engine.readParticles()).toEqual(frozen);
  expect(errors).toEqual([]);
}, 30000);
test('partial freeze anchors only selected particles while a pull moves liquid', async () => {
  engine.load(
    new Float32Array([-0.3, 0, 0, 0, 0, 0, 0, 0, 0.3, 0, 0, 0, 0, 0, 0, 0]),
  );
  engine.brush = {
    point: [-0.3, 0, 0],
    delta: [0, 0, 0],
    radius: 0.2,
    strength: 1,
    active: true,
    tool: 'freeze',
  };
  engine.draw(settings, 1 / 60, true);
  const initial = await engine.readParticles();
  expect(initial[3]).toBe(1);
  expect(initial[11]).toBe(0);
  engine.brush = {
    point: [0.3, 0, 0],
    delta: [0.1, 0.1, 0],
    radius: 0.4,
    strength: 1,
    active: true,
    tool: 'pull',
  };
  engine.draw(settings, 1 / 60, true);
  const result = await engine.readParticles();
  expect(result.slice(0, 4)).toEqual(initial.slice(0, 4));
  expect(result[8]).toBeGreaterThan(0.35);
  expect(result[9]).toBeGreaterThan(0.05);
  engine.brush.active = false;
  expect(errors).toEqual([]);
}, 30000);
test('GPU integration matches the scalar reference across free fall and floor collision', async () => {
  engine.load(new Float32Array([0, 0.7, 0, 0, 0, 0, 0, 0]));
  engine.brush.active = false;
  let ref = { y: Math.fround(0.7), vy: 0 };
  for (let i = 0; i < 120; i++) {
    ref = integrateIsolated(ref.y, ref.vy, 1 / 60, true, false);
    engine.draw({ ...settings, gravity: true }, 1 / 60, true);
  }
  const result = await engine.readParticles();
  expect(result[1]).toBeCloseTo(ref.y, 5);
  expect(result[5]).toBeCloseTo(ref.vy, 5);
  expect(errors).toEqual([]);
}, 30000);
test('split actually disconnects a connected particle volume and pulling reconnects pieces', async () => {
  const components = (data: Float32Array): number => {
    const unseen = new Set(
      Array.from({ length: data.length / 8 }, (_, i) => i),
    );
    let result = 0;
    while (unseen.size) {
      const first = unseen.values().next().value!;
      const stack = [first];
      unseen.delete(first);
      result++;
      while (stack.length) {
        const i = stack.pop()!;
        for (const j of unseen) {
          if (
            Math.hypot(
              data[i * 8]! - data[j * 8]!,
              data[i * 8 + 1]! - data[j * 8 + 1]!,
              data[i * 8 + 2]! - data[j * 8 + 2]!,
            ) < 0.28
          ) {
            unseen.delete(j);
            stack.push(j);
          }
        }
      }
    }
    return result;
  };
  const line = new Float32Array(
    Array.from({ length: 9 }, (_, i) => [
      (i - 4) * 0.12,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ]).flat(),
  );
  expect(components(line)).toBe(1);
  engine.load(line);
  engine.brush = {
    point: [0, 0, 0],
    delta: [0, 0, 0],
    radius: 0.8,
    strength: 2,
    active: true,
    tool: 'divide',
  };
  for (let i = 0; i < 45; i++)
    engine.draw(
      { ...settings, camera: { yaw: 0, pitch: 0, distance: 6 } },
      1 / 60,
      true,
    );
  const split = await engine.readParticles();
  expect(split.length).toBe(line.length);
  expect(components(split)).toBeGreaterThan(1);
  engine.load(
    new Float32Array([-0.18, 0, 0, 0, 0, 0, 0, 0, 0.18, 0, 0, 0, 0, 0, 0, 0]),
  );
  expect(components(await engine.readParticles())).toBe(2);
  engine.brush = {
    point: [-0.18, 0, 0],
    delta: [0.15, 0, 0],
    radius: 0.2,
    strength: 1,
    active: true,
    tool: 'pull',
  };
  engine.draw(settings, 1 / 60, true);
  engine.brush.active = false;
  for (let i = 0; i < 30; i++) engine.draw(settings, 1 / 60, true);
  expect(components(await engine.readParticles())).toBe(1);
  expect(errors).toEqual([]);
}, 30000);
test(
  'density rendering produces distinct materials and valid high-resolution pixels',
  async () => {
    mkdirSync('artifacts', { recursive: true });
    engine.load(createPreset('orbital'));
    engine.brush.active = false;
    let chrome: Uint8ClampedArray | undefined;
    for (const material of MATERIALS) {
      const pixels = await engine.capture({ ...settings, material }, 1024, 768);
      expect(pixels.length).toBe(1024 * 768 * 4);
      expect(pixels.filter((_, i) => i % 4 === 3).every((v) => v === 255)).toBe(
        true,
      );
      const colors = new Set<number>();
      for (let i = 0; i < pixels.length; i += 4)
        colors.add((pixels[i]! << 16) | (pixels[i + 1]! << 8) | pixels[i + 2]!);
      expect(colors.size).toBeGreaterThan(1000);
      if (material === 'chrome') chrome = pixels;
      else expect(pixels).not.toEqual(chrome);
      writeFileSync(`artifacts/${material}.png`, pngBytes(1024, 768, pixels));
    }
    const fourK = await engine.capture(settings, 3840, 2160);
    writeFileSync('artifacts/capture-4k.png', pngBytes(3840, 2160, fourK));
    expect(fourK.length).toBe(3840 * 2160 * 4);
    expect(errors).toEqual([]);
    // Dawn's software Vulkan path (GitHub run 46087200513) rendered every
    // material at 1024×768 plus a 3840×2160 frame past the 30s limit.
  },
  process.platform === 'linux' ? 120_000 : 30_000,
);
test.each(PRESETS)(
  '%s conserves particles and remains finite through sustained simulation',
  async (preset) => {
    const initial = createPreset(preset);
    engine.load(initial);
    engine.brush.active = false;
    for (let i = 0; i < 120; i++)
      engine.draw({ ...settings, gravity: preset === 'tide' }, 1 / 60, true);
    const result = await engine.readParticles();
    expect(result.length).toBe(initial.length);
    expect(Array.from(result).every(Number.isFinite)).toBe(true);
    for (let i = 0; i < result.length; i += 8) {
      expect(Math.abs(result[i]!)).toBeLessThanOrEqual(2.65);
      expect(result[i + 1]!).toBeGreaterThanOrEqual(
        preset === 'tide' ? -1.251 : -2.651,
      );
    }
    const pixels = await engine.capture(settings, 640, 480);
    writeFileSync(`artifacts/preset-${preset}.png`, pngBytes(640, 480, pixels));
    expect(errors).toEqual([]);
  },
  30000,
);
test('workspace-edge anchors survive GPU readback, archive restore, and reload', async () => {
  const edge = Math.fround(2.9);
  const authored = new Float32Array([
    2.9,
    -2.9,
    0,
    1,
    -0,
    0,
    0,
    0,
    -2.9,
    edge,
    -edge,
    1,
    0,
    0,
    0,
    Math.fround(0.15),
  ]);
  engine.load(authored);
  engine.brush.active = false;
  const read = await engine.readParticles();
  expect(Array.from(read)).toEqual([
    edge,
    -edge,
    0,
    1,
    -0,
    0,
    0,
    0,
    -edge,
    edge,
    -edge,
    1,
    0,
    0,
    0,
    Math.fround(0.15),
  ]);
  expect(Object.is(read[4], -0)).toBe(true);
  const snapshot: Snapshot = {
    version: 1,
    id: 'edge-readback',
    name: 'Edge readback',
    updatedAt: 1,
    preset: 'fold',
    material: 'slime',
    gravity: false,
    camera: { yaw: 0, pitch: 0, distance: 6 },
    light: 1,
    particles: Array.from(read),
  };
  const validated = validateSnapshot(snapshot);
  expect(validated.particles).toEqual(snapshot.particles);
  expect(Object.is(validated.particles[4], -0)).toBe(true);
  const fromFile = parseProject(JSON.stringify(snapshot)).particles;
  expect(fromFile[0]).toBe(edge);
  expect(fromFile[1]).toBe(-edge);
  expect(fromFile[8]).toBe(-edge);
  expect(fromFile[9]).toBe(edge);
  expect(fromFile[10]).toBe(-edge);
  expect(fromFile[3]).toBe(1);
  expect(fromFile[11]).toBe(1);
  expect(Object.is(fromFile[4], 0)).toBe(true);
  engine.load(read);
  expect(Array.from(await engine.readParticles())).toEqual(snapshot.particles);
  for (let frame = 0; frame < 5; frame++)
    engine.draw({ ...settings, material: 'slime' }, 1 / 60, true);
  const held = await engine.readParticles();
  expect(Array.from(held.slice(0, 4))).toEqual([edge, -edge, 0, 1]);
  expect(Array.from(held.slice(8, 12))).toEqual([-edge, edge, -edge, 1]);
  const beyond = new Float32Array(read);
  new Uint32Array(beyond.buffer)[0]! += 1;
  engine.load(beyond);
  const outside = await engine.readParticles();
  expect(outside[0]).toBeGreaterThan(edge);
  expect(() =>
    validateSnapshot({ ...snapshot, particles: Array.from(outside) }),
  ).toThrow('outside the workspace');
  expect(errors).toEqual([]);
}, 30000);

test('custom volume backdrop differs from the legacy editor and stays continuous', async () => {
  engine.load(new Float32Array([0, 30, 0, 0, 0, 0, 0, 0]));
  engine.brush.active = false;
  const view = { ...settings, material: 'chrome' as const, gravity: false };
  const legacy = await engine.capture(view, 160, 120);
  const custom = await engine.capture(
    {
      ...view,
      surface: {
        color: [0.1, 0.45, 0.32],
        roughness: 0.12,
        metalness: 0,
        transmission: 0.4,
      },
    },
    160,
    120,
  );
  let differ = 0;
  let maxStep = 0;
  let prev = 0;
  const width = 160;
  for (let y = 0; y < 120; y++) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const legacyLum = (legacy[i]! + legacy[i + 1]! + legacy[i + 2]!) / 3;
      const customLum = (custom[i]! + custom[i + 1]! + custom[i + 2]!) / 3;
      if (Math.abs(legacyLum - customLum) > 6) differ++;
      sum += customLum;
    }
    const mean = sum / width;
    if (y > 0) maxStep = Math.max(maxStep, Math.abs(mean - prev));
    prev = mean;
  }
  expect(differ).toBeGreaterThan(400);
  expect(maxStep).toBeLessThan(5);
  const again = await engine.capture(
    {
      ...view,
      surface: {
        color: [0.1, 0.45, 0.32],
        roughness: 0.12,
        metalness: 0,
        transmission: 0.4,
      },
    },
    160,
    120,
  );
  expect(Array.from(again)).toEqual(Array.from(custom));
  const side = await engine.capture(
    {
      ...view,
      camera: { yaw: Math.PI / 2, pitch: 0.23, distance: 6.4 },
      surface: {
        color: [0.1, 0.45, 0.32],
        roughness: 0.12,
        metalness: 0,
        transmission: 0.4,
      },
    },
    width,
    120,
  );
  const height = 120;
  let maxRow = 0;
  let prevRow = 0;
  const columnMean: number[] = [];
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4;
      sum += (side[i]! + side[i + 1]! + side[i + 2]!) / 3;
    }
    columnMean.push(sum / height);
  }
  let maxColumn = 0;
  for (let x = 1; x < width; x++) {
    maxColumn = Math.max(
      maxColumn,
      Math.abs(columnMean[x]! - columnMean[x - 1]!),
    );
  }
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      sum += (side[i]! + side[i + 1]! + side[i + 2]!) / 3;
    }
    const mean = sum / width;
    if (y > 0) maxRow = Math.max(maxRow, Math.abs(mean - prevRow));
    prevRow = mean;
  }
  expect(maxRow).toBeLessThan(3);
  expect(maxColumn).toBeLessThan(3);
  expect(errors).toEqual([]);
}, 30000);
