import { expect, test } from 'vitest';
import {
  SILK_ANCHORS,
  SILK_BOUNDS,
  SILK_LENGTH,
  SILK_MAX_POINTS,
  SILK_WIDTH,
  createSilk,
  gridForBudget,
  silkVertexAt,
  type SilkEngine,
} from '../src/core/materials/silk';
import type { MaterialInteraction, Vec3 } from '../src/core/materials/types';

const at = (engine: SilkEngine, i: number): Vec3 => {
  const p = engine.frame.positions;
  return [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
};

/** Vertex at material coordinates: u along the scarf, v across it. */
const vertex = (engine: SilkEngine, u: number, v: number): number =>
  silkVertexAt(engine.columns, engine.rows, u, v);

const distance = (a: Vec3, b: Vec3): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const input = (
  mode: MaterialInteraction['mode'],
  phase: MaterialInteraction['phase'],
  point: Vec3,
  delta: Vec3 = [0, 0, 0],
): MaterialInteraction => ({
  point,
  delta,
  radius: 0.3,
  strength: 1,
  mode,
  phase,
});

const phases = ['start', 'move', 'move', 'end'] as const;

const expectBoundedFinite = (engine: SilkEngine) => {
  const p = engine.frame.positions;
  for (let i = 0; i < engine.frame.count * 3; i++) {
    const v = p[i]!;
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(SILK_BOUNDS.min[i % 3]! - 1e-6);
    expect(v).toBeLessThanOrEqual(SILK_BOUNDS.max[i % 3]! + 1e-6);
  }
};

test('exposes a triangulated lilac surface within the allocation cap', () => {
  const silk = createSilk({ seed: 1, budget: 1024 });
  const { frame } = silk;
  expect(silk.id).toBe('silk');
  expect(frame.style).toBe('surface');
  expect(frame.count).toBe(silk.columns * silk.rows);
  expect(frame.positions.length).toBe(frame.count * 3);
  expect(frame.colors.length).toBe(frame.count * 3);
  expect(frame.radii.length).toBe(frame.count);
  expect(frame.roughness).toBeLessThan(0.4);
  expect(frame.indices!.length).toBe((silk.columns - 1) * (silk.rows - 1) * 6);
  for (const index of frame.indices!) expect(index).toBeLessThan(frame.count);
  // Cool lilac/blue: blue dominates red and green everywhere.
  for (let i = 0; i < frame.count; i++) {
    expect(frame.colors[i * 3 + 2]!).toBeGreaterThan(frame.colors[i * 3]!);
    expect(frame.colors[i * 3 + 2]!).toBeGreaterThan(frame.colors[i * 3 + 1]!);
  }
  for (const budget of [1e12, Infinity, NaN, -5, 0]) {
    const sized = createSilk({ seed: 1, budget });
    expect(sized.frame.count).toBeLessThanOrEqual(SILK_MAX_POINTS);
    expect(sized.frame.count).toBeLessThanOrEqual(8192);
    expectBoundedFinite(sized);
  }
});

test('identical seeds and inputs reproduce identical trajectories', () => {
  const run = (seed: number) => {
    const silk = createSilk({ seed, budget: 900 });
    const pick = at(silk, vertex(silk, 0.2, 0.9));
    silk.step(1 / 60, input('primary', 'start', pick));
    for (let f = 0; f < 20; f++)
      silk.step(
        1 / 60,
        input('primary', 'move', [pick[0], pick[1], pick[2] + f * 0.02]),
      );
    silk.step(1 / 60, input('primary', 'end', pick));
    silk.step(1 / 60, input('secondary', 'start', [0, 0.5, 0.3], [0, 0, -1]));
    for (let f = 0; f < 60; f++) silk.step(1 / 60);
    return Array.from(silk.frame.positions);
  };
  expect(run(42)).toEqual(run(42));
  expect(run(42)).not.toEqual(run(43));
  expect(
    Array.from(createSilk({ seed: 5, budget: 900 }).frame.positions),
  ).toEqual(Array.from(createSilk({ seed: 5, budget: 900 }).frame.positions));
});

/** Every pinned vertex with its expected world target, from SILK_ANCHORS. */
const expectedPins = (silk: SilkEngine): Map<number, Vec3> => {
  const pins = new Map<number, Vec3>();
  for (const anchor of SILK_ANCHORS) {
    const first = vertex(silk, anchor.u, anchor.v);
    const last = vertex(silk, anchor.u, anchor.v1 ?? anchor.v);
    const r0 = Math.floor(first / silk.columns);
    const r1 = Math.floor(last / silk.columns);
    const to1 = anchor.target1 ?? anchor.target;
    for (let r = r0; r <= r1; r++) {
      const f = r1 > r0 ? (r - r0) / (r1 - r0) : 0;
      pins.set(
        r * silk.columns + (first % silk.columns),
        anchor.target.map((v, k) => v + (to1[k]! - v) * f) as unknown as Vec3,
      );
    }
  }
  return pins;
};

const maxStrain = (silk: SilkEngine): number => {
  const { columns: c, rows: r } = silk;
  const dx = SILK_LENGTH / (c - 1);
  const dy = SILK_WIDTH / (r - 1);
  let worst = 0;
  for (let y = 0; y < r; y++)
    for (let x = 0; x < c; x++) {
      const i = y * c + x;
      if (x < c - 1)
        worst = Math.max(worst, distance(at(silk, i), at(silk, i + 1)) / dx);
      if (y < r - 1)
        worst = Math.max(worst, distance(at(silk, i), at(silk, i + c)) / dy);
    }
  return worst;
};

test('the budget picks a long scarf strip of near-square cells', () => {
  for (const budget of [96, 400, 1024, 1600, 4096, 1e9]) {
    const { columns, rows } = gridForBudget(budget);
    expect(columns * rows).toBeLessThanOrEqual(
      Math.min(SILK_MAX_POINTS, Math.max(96, budget)),
    );
    expect(columns).toBeGreaterThan(rows * 2.5);
    const cell = SILK_LENGTH / (columns - 1) / (SILK_WIDTH / (rows - 1));
    expect(cell).toBeGreaterThan(0.75);
    expect(cell).toBeLessThan(1.33);
  }
  expect(gridForBudget(4096)).toEqual(gridForBudget(SILK_MAX_POINTS));
});

test('pins are exactly the uneven anchors and sit on their targets', () => {
  for (const budget of [96, 400, 1024, 1600]) {
    const silk = createSilk({ seed: 3, budget });
    const pins = expectedPins(silk);
    const flagged: number[] = [];
    silk.pinned.forEach((flag, i) => {
      if (flag) flagged.push(i);
    });
    expect(flagged.sort((a, b) => a - b)).toEqual(
      [...pins.keys()].sort((a, b) => a - b),
    );
    // A gathered end through the whole width, plus two single anchors.
    expect(flagged.length).toBe(silk.rows + 2);
    for (const [i, target] of pins)
      expect(distance(at(silk, i), target)).toBeLessThan(1e-6);
  }
  // Anchors hang at different heights: the composition is asymmetric.
  const heights = SILK_ANCHORS.map((a) => a.target[1]);
  expect(new Set(heights).size).toBe(heights.length);
});

test('the scarf starts as a sculptural drape, not a flat curtain', () => {
  const silk = createSilk({ seed: 1, budget: 1024 });
  const [knot, pinch, high] = SILK_ANCHORS.map((a) => a.target);
  // The swag between the knot and the pinch sags below both anchors.
  const swag = at(silk, vertex(silk, 0.15, 1));
  expect(swag[1]).toBeLessThan(Math.min(knot![1], pinch![1]) - 0.4);
  // Between the pinch and the high anchor the lower hem sags too.
  const second = at(silk, vertex(silk, 0.45, 1));
  expect(second[1]).toBeLessThan(pinch![1] - 0.3);
  // The loose tail falls well below the anchor it hangs from.
  const tail = at(silk, vertex(silk, 1, 0.5));
  expect(tail[1]).toBeLessThan(high![1] - 1.6);
  // Folds give the sheet real depth.
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < silk.frame.count; i++) {
    zMin = Math.min(zMin, at(silk, i)[2]);
    zMax = Math.max(zMax, at(silk, i)[2]);
  }
  expect(zMax - zMin).toBeGreaterThan(0.4);
  // Settled cloth barely stretches, thanks to long-range attachments.
  expect(maxStrain(silk)).toBeLessThan(1.15);
  expect(
    maxStrain(createSilk({ seed: 1, budget: SILK_MAX_POINTS })),
  ).toBeLessThan(1.15);
});

test('pinned points never move, even under grabs, gusts and long runs', () => {
  const silk = createSilk({ seed: 3, budget: 1024 });
  const pins = [...expectedPins(silk).keys()];
  const before = pins.map((i) => at(silk, i));
  const pin = at(silk, vertex(silk, 0.3, 0.35));
  silk.step(1 / 60, input('primary', 'start', pin));
  expect(silk.grabbedCount).toBeGreaterThan(0);
  for (let f = 0; f < 40; f++) {
    silk.step(
      1 / 60,
      input('primary', 'move', [pin[0], pin[1] - f * 0.03, 0.5]),
    );
    silk.step(1 / 60, input('secondary', 'move', [0, 1.7, 0.2], [0.3, 0, -1]));
  }
  silk.step(1 / 60, input('primary', 'end', pin));
  for (let f = 0; f < 600; f++) silk.step(1 / 60);
  pins.forEach((i, n) => expect(at(silk, i)).toEqual(before[n]));
  expect(maxStrain(silk)).toBeLessThan(1.2);
});

test('the loose tail catches the ambient breeze', () => {
  const silk = createSilk({ seed: 12, budget: 900 });
  const tail: number[] = [];
  for (let r = 0; r < silk.rows; r++)
    for (let c = Math.round(0.8 * (silk.columns - 1)); c < silk.columns; c++)
      tail.push(r * silk.columns + c);
  const meanZ = () =>
    tail.reduce((sum, i) => sum + at(silk, i)[2], 0) / tail.length;
  const still = meanZ();
  let windy = 0;
  for (let f = 0; f < 360; f++) {
    silk.step(1 / 60);
    if (f >= 120) windy += meanZ() / 240;
  }
  // The breeze blows toward the viewer (+z) and the tail is carried with it.
  expect(windy).toBeGreaterThan(still + 0.05);
});

test('primary drag moves a local patch, then releases it', () => {
  const silk = createSilk({ seed: 9, budget: 1024 });
  const grabbed = vertex(silk, 0.2, 0.9);
  const far = vertex(silk, 0.95, 0.8);
  const pick = at(silk, grabbed);
  const farStart = at(silk, far);

  silk.step(1 / 60, input('primary', 'start', pick));
  expect(silk.grabbedCount).toBeGreaterThan(1);
  expect(silk.grabbedCount).toBeLessThan(silk.frame.count / 4);
  let target: Vec3 = pick;
  for (let f = 1; f <= 30; f++) {
    target = [pick[0], pick[1], pick[2] + f * 0.02];
    silk.step(1 / 60, input('primary', 'move', target, [0, 0, 0.02]));
  }
  // The held vertex follows the pointer; the far side barely moves.
  expect(distance(at(silk, grabbed), target)).toBeLessThan(0.01);
  const farMotion = distance(at(silk, far), farStart);
  expect(farMotion).toBeLessThan(distance(at(silk, grabbed), pick) * 0.5);

  silk.step(1 / 60, input('primary', 'end', target));
  expect(silk.grabbedCount).toBe(0);
  // Further moves after release are ignored and the cloth falls back.
  for (let f = 0; f < 240; f++)
    silk.step(1 / 60, input('primary', 'move', [1.8, 2, 1.8], [0.1, 0.1, 0.1]));
  expect(distance(at(silk, grabbed), target)).toBeGreaterThan(0.3);
  expectBoundedFinite(silk);
});

test('a primary start far from the cloth grabs nothing', () => {
  const silk = createSilk({ seed: 2, budget: 400 });
  silk.step(1 / 60, input('primary', 'start', [1.9, -1.3, 1.9]));
  expect(silk.grabbedCount).toBe(0);
});

test('a secondary gust displaces cloth locally', () => {
  const calm = createSilk({ seed: 4, budget: 900 });
  const gusty = createSilk({ seed: 4, budget: 900 });
  const centre = vertex(calm, 0.45, 0.6);
  const point = at(calm, centre);
  gusty.step(1 / 60, input('secondary', 'start', point, [0, 0, -1]));
  calm.step(1 / 60);
  for (let f = 0; f < 10; f++) {
    calm.step(1 / 60);
    gusty.step(1 / 60);
  }
  expect(at(gusty, centre)[2]).toBeLessThan(at(calm, centre)[2] - 0.05);
});

test('long, hostile stepping stays finite and inside the stage', () => {
  const silk = createSilk({ seed: 11, budget: 1024 });
  for (let f = 0; f < 900; f++) {
    const angle = f * 0.37;
    const point: Vec3 = [Math.cos(angle) * 3, Math.sin(angle) * 3, 1];
    silk.step(f % 7 === 0 ? 10 : 1 / 60, {
      point,
      delta: [5, -5, 5],
      radius: f % 3 === 0 ? 1e6 : 0.4,
      strength: f % 5 === 0 ? 1e6 : 1,
      mode: f % 2 === 0 ? 'primary' : 'secondary',
      phase: phases[f % 4]!,
    });
  }
  expectBoundedFinite(silk);
});

test('invalid dt and malformed input neither advance nor corrupt state', () => {
  const silk = createSilk({ seed: 6, budget: 900 });
  const start = Array.from(silk.frame.positions);
  for (const dt of [NaN, -1, 0, -Infinity]) silk.step(dt);
  expect(Array.from(silk.frame.positions)).toEqual(start);
  silk.step(Infinity);
  silk.step(1e9);
  silk.step(Number.MAX_VALUE);
  const malformed = {
    point: [NaN, 1, 0],
    delta: [Infinity, 0, 0],
    radius: NaN,
    strength: -Infinity,
    mode: 'tertiary',
    phase: 'later',
  } as unknown as MaterialInteraction;
  silk.step(1 / 60, malformed);
  silk.step(1 / 60, null as unknown as MaterialInteraction);
  silk.step(1 / 60, {
    mode: 'primary',
    phase: 'start',
  } as unknown as MaterialInteraction);
  silk.step('fast' as unknown as number);
  expect(silk.grabbedCount).toBe(0);
  expectBoundedFinite(silk);
  expectBoundedFinite(createSilk({ seed: NaN, budget: NaN }));
});

test('reset restores the initial state without reallocating buffers', () => {
  const silk = createSilk({ seed: 8, budget: 1024 });
  const fresh = Array.from(silk.frame.positions);
  const freshColors = Array.from(silk.frame.colors);
  const { positions, colors, radii, indices } = silk.frame;
  const pick = at(silk, vertex(silk, 0.85, 0.5));
  silk.step(1 / 60, input('primary', 'start', pick));
  for (let f = 0; f < 50; f++)
    silk.step(1 / 60, input('primary', 'move', [pick[0] + 0.4, pick[1], 0.6]));
  silk.step(1 / 60, input('secondary', 'start', [0, 0, 0]));
  expect(Array.from(silk.frame.positions)).not.toEqual(fresh);

  silk.reset();
  expect(silk.grabbedCount).toBe(0);
  expect(Array.from(silk.frame.positions)).toEqual(fresh);
  expect(Array.from(silk.frame.colors)).toEqual(freshColors);
  expect(silk.frame.positions).toBe(positions);
  expect(silk.frame.colors).toBe(colors);
  expect(silk.frame.radii).toBe(radii);
  expect(silk.frame.indices).toBe(indices);

  // Post-reset trajectories match a brand-new engine.
  const twin = createSilk({ seed: 8, budget: 1024 });
  for (let f = 0; f < 30; f++) {
    silk.step(1 / 60);
    twin.step(1 / 60);
  }
  expect(Array.from(silk.frame.positions)).toEqual(
    Array.from(twin.frame.positions),
  );
});

test('ambient wind keeps the free cloth gently moving under physics', () => {
  const silk = createSilk({ seed: 12, budget: 900 });
  const i = vertex(silk, 1, 1);
  const samples: number[] = [];
  for (let f = 0; f < 240; f++) {
    silk.step(1 / 60);
    samples.push(at(silk, i)[2]);
  }
  const spread = Math.max(...samples) - Math.min(...samples);
  expect(spread).toBeGreaterThan(1e-3);
  expect(spread).toBeLessThan(1);
});
