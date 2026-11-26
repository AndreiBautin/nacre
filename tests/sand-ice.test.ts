import { expect, test } from 'vitest';
import {
  SAND_BOUNDS,
  SAND_GRAIN_RADIUS,
  SAND_MAX_GRAINS,
  createSand,
  sandGrainRadius,
  type SandEngine,
} from '../src/core/materials/sand';
import {
  ICE_BOUNDS,
  ICE_MAX_PARTICLES,
  createIce,
  type IceEngine,
} from '../src/core/materials/ice';
import type {
  MaterialEngine,
  MaterialInteraction,
  Vec3,
} from '../src/core/materials/types';

const input = (
  mode: MaterialInteraction['mode'],
  phase: MaterialInteraction['phase'],
  point: Vec3,
  delta: Vec3 = [0, 0, 0],
  radius = 0.3,
  strength = 1,
): MaterialInteraction => ({ point, delta, radius, strength, mode, phase });

const run = (
  engine: MaterialEngine,
  steps: number,
  i?: MaterialInteraction,
) => {
  for (let n = 0; n < steps; n++) engine.step(1 / 60, i);
};

const expectBoundedFinite = (
  engine: MaterialEngine,
  bounds: { min: readonly number[]; max: readonly number[] },
) => {
  const p = engine.frame.positions;
  for (let i = 0; i < engine.frame.count * 3; i++) {
    const v = p[i]!;
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(bounds.min[i % 3]! - 1e-5);
    expect(v).toBeLessThanOrEqual(bounds.max[i % 3]! + 1e-5);
  }
  for (let i = 0; i < engine.frame.count; i++)
    expect(Number.isFinite(engine.frame.radii[i]!)).toBe(true);
};

const malformed: unknown[] = [
  NaN,
  Infinity,
  -Infinity,
  -1,
  1e9,
  0,
  '0.016',
  null,
];
const badInputs: unknown[] = [
  null,
  42,
  'primary',
  { mode: 'primary', phase: 'start', point: [NaN, 0, 0] },
  {
    mode: 'secondary',
    phase: 'move',
    point: [0, 0, 0],
    delta: [1e30, -1e30, NaN],
    radius: Infinity,
    strength: 1e12,
  },
  {
    mode: 'primary',
    phase: 'start',
    point: [1e20, -1e20, 1e20],
    radius: -5,
    strength: -3,
  },
  { mode: 'tertiary', phase: 'start', point: [0, 0, 0] },
  { mode: 'primary', phase: 'held', point: [0, 0, 0] },
  { mode: 'primary', phase: 'start', point: 'center' },
];

const snapshot = (engine: MaterialEngine) => Array.from(engine.frame.positions);

// ---------------------------------------------------------------- Sand ---

const SAND_BUDGET = 2400;

/** Active grains whose xz lies within r of (x, z). */
const sandColumn = (sand: SandEngine, x: number, z: number, r: number) => {
  const p = sand.frame.positions;
  let n = 0;
  let top: number = SAND_BOUNDS.min[1];
  for (let i = 0; i < sand.capacity; i++) {
    if (!sand.active[i]) continue;
    if (Math.hypot(p[i * 3]! - x, p[i * 3 + 2]! - z) >= r) continue;
    n++;
    top = Math.max(top, p[i * 3 + 1]!);
  }
  return { n, height: top - SAND_BOUNDS.min[1] };
};

const pileCenter = (sand: SandEngine): [number, number, number] => {
  const p = sand.frame.positions;
  let top = -1;
  for (let i = 0; i < sand.capacity; i++)
    if (sand.active[i] && (top < 0 || p[i * 3 + 1]! > p[top * 3 + 1]!)) top = i;
  return [p[top * 3]!, p[top * 3 + 1]!, p[top * 3 + 2]!];
};

test('sand is thousands of warm mineral grains within the cap', () => {
  const sand = createSand({ seed: 3, budget: SAND_BUDGET });
  const { frame } = sand;
  expect(sand.id).toBe('sand');
  expect(frame.style).toBe('grains');
  expect(frame.count).toBe(SAND_BUDGET);
  expect(sand.activeCount).toBeGreaterThan(1500);
  expect(sand.activeCount).toBeLessThan(sand.capacity);
  expect(frame.positions.length).toBe(frame.count * 3);
  expect(frame.colors.length).toBe(frame.count * 3);
  expect(frame.radii.length).toBe(frame.count);
  expect(frame.metalness).toBe(0);
  expect(frame.roughness).toBeGreaterThan(0.6);
  for (let i = 0; i < frame.count; i++) {
    const [r, g, b] = [
      frame.colors[i * 3]!,
      frame.colors[i * 3 + 1]!,
      frame.colors[i * 3 + 2]!,
    ];
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(0.2);
    // Active grains carry world-space radii; reservoir grains are hidden.
    const radius = frame.radii[i]!;
    if (sand.active[i]) {
      expect(radius).toBeGreaterThan(sand.grainRadius * 0.8);
      expect(radius).toBeLessThan(sand.grainRadius * 1.2);
    } else expect(radius).toBe(0);
  }
  const big = createSand({ seed: 3, budget: 1e9 });
  expect(big.frame.count).toBe(SAND_MAX_GRAINS);
  expect(createSand({ seed: 3, budget: NaN }).frame.count).toBeLessThanOrEqual(
    SAND_MAX_GRAINS,
  );
}, 30_000);

test('the starting dune holds a pile of non-overlapping grains', () => {
  const sand = createSand({ seed: 5, budget: SAND_BUDGET });
  const before = pileCenter(sand);
  run(sand, 240);
  const after = pileCenter(sand);
  const height = after[1] - SAND_BOUNDS.min[1];
  // Many grain diameters tall: grains stack instead of spreading to one layer.
  expect(height).toBeGreaterThan(8 * sand.grainRadius);
  expect(before[1] - after[1]).toBeLessThan(0.08);
  // Contacts keep grains apart (sampled brute force over active pairs).
  const p = sand.frame.positions;
  let worst = 0;
  for (let i = 0; i < sand.capacity; i += 3) {
    if (!sand.active[i]) continue;
    for (let j = 0; j < sand.capacity; j++) {
      if (j === i || !sand.active[j]) continue;
      const d = Math.hypot(
        p[i * 3]! - p[j * 3]!,
        p[i * 3 + 1]! - p[j * 3 + 1]!,
        p[i * 3 + 2]! - p[j * 3 + 2]!,
      );
      const overlap = sand.frame.radii[i]! + sand.frame.radii[j]! - d;
      worst = Math.max(worst, overlap);
    }
  }
  expect(worst).toBeLessThan(sand.grainRadius * 0.6);
  // At rest after settling: nothing still flying.
  const snap = snapshot(sand);
  run(sand, 30);
  let moved = 0;
  for (let i = 0; i < snap.length; i++)
    moved = Math.max(moved, Math.abs(snap[i]! - sand.frame.positions[i]!));
  expect(moved).toBeLessThan(0.05);
}, 30_000);

test('primary pours new grains that fall and heap beneath the pointer', () => {
  const sand = createSand({ seed: 7, budget: SAND_BUDGET });
  const target: Vec3 = [1.4, SAND_BOUNDS.min[1], 1.2];
  const empty = sandColumn(sand, target[0], target[2], 0.45);
  expect(empty.n).toBe(0);
  const before = sand.activeCount;
  run(sand, 1, input('primary', 'start', target));
  // Grains appear above the surface and are not yet on the floor.
  run(sand, 3, input('primary', 'move', target));
  expect(sand.activeCount).toBeGreaterThan(before);
  run(sand, 50, input('primary', 'move', target));
  run(sand, 1, input('primary', 'end', target));
  const poured = sand.activeCount - before;
  // The stream's volume flux matches 300+ grains of the reference size,
  // whatever grain size this budget uses.
  expect(poured * sand.grainRadius ** 3).toBeGreaterThan(
    300 * SAND_GRAIN_RADIUS ** 3,
  );
  run(sand, 150);
  // Grains are about 0.1 across at this budget, so the heap is wider.
  const heap = sandColumn(sand, target[0], target[2], 0.75);
  expect(heap.n).toBeGreaterThan(poured * 0.6);
  // A heap several grains tall, i.e. grains rest on grains.
  expect(heap.height).toBeGreaterThan(6 * sand.grainRadius);
  expectBoundedFinite(sand, SAND_BOUNDS);
}, 30_000);

/** Height and 90th-percentile horizontal reach of the active grains. */
const duneShape = (sand: SandEngine) => {
  const p = sand.frame.positions;
  let n = 0;
  let cx = 0;
  let cz = 0;
  let top = 0;
  for (let i = 0; i < sand.capacity; i++) {
    if (!sand.active[i]) continue;
    n++;
    cx += p[i * 3]!;
    cz += p[i * 3 + 2]!;
    top = Math.max(top, p[i * 3 + 1]! - SAND_BOUNDS.min[1]);
  }
  cx /= n;
  cz /= n;
  const d: number[] = [];
  for (let i = 0; i < sand.capacity; i++)
    if (sand.active[i]) d.push(Math.hypot(p[i * 3]! - cx, p[i * 3 + 2]! - cz));
  d.sort((a, b) => a - b);
  return { height: top, reach: d[Math.floor(d.length * 0.9)]! };
};

test('the dune keeps a useful stage volume at small and large budgets', () => {
  // Grain size scales with the budget so the sand volume stays constant.
  expect(sandGrainRadius(SAND_MAX_GRAINS)).toBeCloseTo(SAND_GRAIN_RADIUS, 9);
  expect(sandGrainRadius(2048)).toBeGreaterThan(SAND_GRAIN_RADIUS * 1.5);
  expect(sandGrainRadius(1e9)).toBeCloseTo(SAND_GRAIN_RADIUS, 9);
  expect(sandGrainRadius(NaN)).toBeGreaterThan(0);
  const shapes = [512, 2048, 8192].map((budget) => {
    const sand = createSand({ seed: 26, budget });
    run(sand, budget > 4096 ? 90 : 240);
    expect(sand.grainRadius).toBeCloseTo(sandGrainRadius(budget), 12);
    return duneShape(sand);
  });
  for (const { height, reach } of shapes) {
    // A volumetric dune, not a flat disk: the 2048-grain start used to
    // settle at 0.32 tall over a 0.88 reach (aspect 0.36).
    expect(height).toBeGreaterThan(0.55);
    expect(height / reach).toBeGreaterThan(0.45);
    expect(reach).toBeGreaterThan(1);
    // It still fits inside the tray rim used for recycling.
    expect(reach).toBeLessThan(1.6);
  }
  // The footprint does not shrink with the point count.
  const reaches = shapes.map((s) => s.reach);
  expect(Math.max(...reaches) / Math.min(...reaches)).toBeLessThan(1.15);
}, 30_000);

test('a settled dune stops creeping while poured sand still avalanches', () => {
  const sand = createSand({ seed: 26, budget: 2048 });
  run(sand, 300);
  const settled = snapshot(sand);
  const h0 = duneShape(sand).height;
  run(sand, 600);
  const moved: number[] = [];
  const p = sand.frame.positions;
  for (let i = 0; i < sand.capacity; i++)
    if (sand.active[i])
      moved.push(
        Math.hypot(
          p[i * 3]! - settled[i * 3]!,
          p[i * 3 + 1]! - settled[i * 3 + 1]!,
          p[i * 3 + 2]! - settled[i * 3 + 2]!,
        ),
      );
  moved.sort((a, b) => a - b);
  // Previously the median grain drifted about 0.04 over these ten seconds.
  expect(moved[moved.length >> 1]!).toBeLessThan(0.003);
  expect(h0 - duneShape(sand).height).toBeLessThan(0.02);
  // Resting sleep must not freeze unstable grains: a pour slumps into a
  // spread heap instead of standing as a column under the spout.
  const target: Vec3 = [1.45, SAND_BOUNDS.min[1], 1.35];
  for (let n = 0; n < 55; n++)
    sand.step(
      1 / 60,
      input('primary', n ? 'move' : 'start', target, [0, 0, 0], 0.65),
    );
  sand.step(1 / 60, input('primary', 'end', target));
  run(sand, 240);
  const heap = sandColumn(sand, target[0], target[2], 0.3);
  const wide = sandColumn(sand, target[0], target[2], 0.7);
  expect(wide.n).toBeGreaterThan(heap.n * 2);
  expect(heap.height).toBeLessThan(0.75);
  // Every grain rests on the floor or on another grain (none hang in air).
  const r = sand.frame.radii;
  for (let i = 0; i < sand.capacity; i++) {
    if (!sand.active[i]) continue;
    const y = p[i * 3 + 1]!;
    if (y - r[i]! - SAND_BOUNDS.min[1] < 0.01) continue;
    let supported = false;
    for (let j = 0; j < sand.capacity && !supported; j++) {
      if (j === i || !sand.active[j] || p[j * 3 + 1]! >= y) continue;
      const d = Math.hypot(
        p[i * 3]! - p[j * 3]!,
        y - p[j * 3 + 1]!,
        p[i * 3 + 2]! - p[j * 3 + 2]!,
      );
      supported = d < r[i]! + r[j]! + 0.01;
    }
    expect(supported).toBe(true);
  }
}, 30_000);

test('pouring recycles rim grains once the reservoir is empty', () => {
  const sand = createSand({ seed: 8, budget: 600 });
  const target: Vec3 = [0.9, SAND_BOUNDS.min[1], -0.9];
  run(sand, 200, input('primary', 'move', target, [0, 0, 0], 0.3, 3));
  expect(sand.activeCount).toBe(sand.capacity);
  expectBoundedFinite(sand, SAND_BOUNDS);
}, 30_000);

test('primary drag rakes surface grains along the stroke', () => {
  const sand = createSand({ seed: 9, budget: SAND_BUDGET });
  run(sand, 60);
  const [cx, cy, cz] = pileCenter(sand);
  const p = sand.frame.positions;
  const near: number[] = [];
  for (let i = 0; i < sand.capacity; i++)
    if (
      sand.active[i] &&
      Math.hypot(p[i * 3]! - cx, p[i * 3 + 1]! - cy, p[i * 3 + 2]! - cz) < 0.25
    )
      near.push(i);
  expect(near.length).toBeGreaterThan(10);
  const meanX = () => near.reduce((s, i) => s + p[i * 3]!, 0) / near.length;
  const x0 = meanX();
  let x = cx;
  for (let n = 0; n < 12; n++) {
    sand.step(
      1 / 60,
      input('primary', n ? 'move' : 'start', [x, cy, cz], [0.04, 0, 0], 0.35),
    );
    x += 0.04;
  }
  sand.step(1 / 60, input('primary', 'end', [x, cy, cz]));
  run(sand, 60);
  expect(meanX() - x0).toBeGreaterThan(0.1);
}, 30_000);

test('secondary ploughs a groove and banks grains beside it', () => {
  const sand = createSand({ seed: 11, budget: SAND_BUDGET });
  run(sand, 60);
  const [cx, , cz] = pileCenter(sand);
  const before = sandColumn(sand, cx, cz, 0.18);
  const y = SAND_BOUNDS.min[1] + 0.05;
  for (let n = 0; n < 40; n++)
    sand.step(
      1 / 60,
      input(
        'secondary',
        n ? 'move' : 'start',
        [cx, y + 0.6, cz],
        [0, 0, 0],
        0.35,
      ),
    );
  sand.step(1 / 60, input('secondary', 'end', [cx, y, cz]));
  run(sand, 20);
  const after = sandColumn(sand, cx, cz, 0.18);
  expect(after.n).toBeLessThan(before.n * 0.6);
  // Grains are conserved: displaced, not deleted.
  expect(sand.activeCount).toBeGreaterThan(1500);
  expectBoundedFinite(sand, SAND_BOUNDS);
}, 30_000);

test('sand is deterministic per seed and reset restores the start', () => {
  const a = createSand({ seed: 21, budget: 1200 });
  const b = createSand({ seed: 21, budget: 1200 });
  const c = createSand({ seed: 22, budget: 1200 });
  expect(snapshot(a)).toEqual(snapshot(b));
  expect(snapshot(a)).not.toEqual(snapshot(c));
  const initial = snapshot(a);
  const initialActive = a.activeCount;
  const buffers = [a.frame.positions, a.frame.colors, a.frame.radii];
  const script = (e: SandEngine) => {
    run(e, 20, input('primary', 'move', [1, -1, 1]));
    run(e, 20, input('secondary', 'move', [-0.3, -0.8, -0.1], [0.02, 0, 0]));
    run(e, 30);
  };
  script(a);
  script(b);
  expect(snapshot(a)).toEqual(snapshot(b));
  a.reset();
  expect(snapshot(a)).toEqual(initial);
  expect(a.activeCount).toBe(initialActive);
  expect([a.frame.positions, a.frame.colors, a.frame.radii]).toEqual(buffers);
  expect(a.frame.positions).toBe(buffers[0]);
  // The replay after reset matches a fresh engine, including pour jitter.
  script(a);
  const fresh = createSand({ seed: 21, budget: 1200 });
  script(fresh);
  expect(snapshot(a)).toEqual(snapshot(fresh));
}, 30_000);

test('sand stays finite and bounded under malformed and long input', () => {
  const sand = createSand({ seed: Number.NaN, budget: -50 } as never);
  expect(sand.frame.count).toBeGreaterThan(0);
  for (const dt of malformed) sand.step(dt as number);
  for (const bad of badInputs) sand.step(1 / 60, bad as MaterialInteraction);
  for (let n = 0; n < 400; n++)
    sand.step(
      n % 7 === 0 ? 1 : 1 / 60,
      input(
        n % 2 ? 'primary' : 'secondary',
        'move',
        [Math.sin(n) * 3, Math.cos(n) * 2, Math.sin(n * 0.3) * 3],
        [Math.cos(n) * 5, 1, -2],
        0.5,
        3,
      ),
    );
  expectBoundedFinite(sand, SAND_BOUNDS);
  expect(createSand(null as never).frame.count).toBeGreaterThan(0);
}, 30_000);

// ----------------------------------------------------------------- Ice ---

const ICE_BUDGET = 2400;

const topIndex = (ice: IceEngine) => {
  const p = ice.frame.positions;
  let top = 0;
  for (let i = 1; i < ice.frame.count; i++)
    if (p[i * 3 + 1]! > p[top * 3 + 1]!) top = i;
  return top;
};

const pointOf = (ice: IceEngine, i: number): Vec3 => {
  const p = ice.frame.positions;
  return [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
};

const componentSizes = (ice: IceEngine) => {
  const sizes = new Map<number, number>();
  for (let i = 0; i < ice.frame.count; i++)
    sizes.set(ice.component[i]!, (sizes.get(ice.component[i]!) ?? 0) + 1);
  return sizes;
};

/** Strike the side of the tallest crystal, a little below its tip. */
const strike = (ice: IceEngine, strength = 1.5) => {
  const [x, y, z] = pointOf(ice, topIndex(ice));
  const at: Vec3 = [x, y - 0.35, z];
  ice.step(1 / 60, input('primary', 'start', at, [0, 0, 0], 0.4, strength));
  ice.step(1 / 60, input('primary', 'end', at));
  return at;
};

test('ice is a bonded translucent pale cyan cluster within the cap', () => {
  const ice = createIce({ seed: 2, budget: ICE_BUDGET });
  const { frame } = ice;
  expect(ice.id).toBe('ice');
  expect(frame.style).toBe('volume');
  expect(frame.count).toBeGreaterThan(1500);
  expect(frame.count).toBeLessThanOrEqual(ICE_BUDGET);
  expect(frame.transmission).toBeGreaterThan(0.6);
  expect(frame.opacity).toBeLessThan(1);
  expect(frame.roughness).toBeLessThan(0.2);
  expect(ice.componentCount).toBe(1);
  expect(ice.brokenCount).toBe(0);
  expect(ice.bondCount).toBeGreaterThan(frame.count * 4);
  for (let b = 0; b < ice.bondCount; b++) {
    expect(ice.intact[b]).toBe(1);
    expect(ice.bonds[b * 2]!).toBeLessThan(frame.count);
    expect(ice.bonds[b * 2 + 1]!).toBeLessThan(frame.count);
  }
  for (let i = 0; i < frame.count; i++) {
    const [r, g, b] = [
      frame.colors[i * 3]!,
      frame.colors[i * 3 + 1]!,
      frame.colors[i * 3 + 2]!,
    ];
    expect(b).toBeGreaterThanOrEqual(g);
    expect(g).toBeGreaterThan(r);
    expect(r).toBeGreaterThan(0.45);
    expect(frame.radii[i]!).toBeGreaterThan(ice.spacing * 0.4);
  }
  // A composed cluster: crystals rise well above the slab on the floor.
  const minY = Math.min(
    ...Array.from(
      { length: frame.count },
      (_, i) => frame.positions[i * 3 + 1]!,
    ),
  );
  expect(minY).toBeCloseTo(ICE_BOUNDS.min[1] + ice.spacing / 2, 5);
  expect(pointOf(ice, topIndex(ice))[1] - minY).toBeGreaterThan(1.2);
  const big = createIce({ seed: 2, budget: 1e9 });
  expect(big.frame.count).toBeLessThanOrEqual(ICE_MAX_PARTICLES);
  expect(big.frame.count).toBeGreaterThan(6000);
}, 30_000);

test('the intact cluster rests on the floor without drifting', () => {
  const ice = createIce({ seed: 4, budget: ICE_BUDGET });
  run(ice, 600);
  let drift = 0;
  for (let i = 0; i < ice.frame.count * 3; i++)
    drift = Math.max(drift, Math.abs(ice.frame.positions[i]! - ice.rest[i]!));
  expect(drift).toBeLessThan(0.003);
  expect(ice.componentCount).toBe(1);
}, 30_000);

test('a primary hit breaks bonds locally and frees rigid fragments', () => {
  const ice = createIce({ seed: 6, budget: ICE_BUDGET });
  const at = strike(ice);
  expect(ice.brokenCount).toBeGreaterThan(50);
  expect(ice.componentCount).toBeGreaterThan(2);
  // Broken bonds lie near the impact; distant bonds are untouched.
  for (let b = 0; b < ice.bondCount; b++) {
    const a = ice.bonds[b * 2]!;
    const m: Vec3 = [
      ice.rest[a * 3]!,
      ice.rest[a * 3 + 1]!,
      ice.rest[a * 3 + 2]!,
    ];
    const d = Math.hypot(m[0] - at[0], m[1] - at[1], m[2] - at[2]);
    if (d > 1.4) expect(ice.intact[b]).toBe(1);
  }
  const sizes = componentSizes(ice);
  const largest = Math.max(...sizes.values());
  run(ice, 180);
  let moved = 0;
  for (let i = 0; i < ice.frame.count; i++) {
    const p = pointOf(ice, i);
    const d = Math.hypot(
      p[0] - ice.rest[i * 3]!,
      p[1] - ice.rest[i * 3 + 1]!,
      p[2] - ice.rest[i * 3 + 2]!,
    );
    if (d > 0.05 && sizes.get(ice.component[i]!) !== largest) moved++;
  }
  expect(moved).toBeGreaterThan(20);
  // Each released fragment keeps its rest shape: pairwise distances hold.
  for (const [c, size] of sizes) {
    if (size < 6 || size === largest) continue;
    const members: number[] = [];
    for (let i = 0; i < ice.frame.count; i++)
      if (ice.component[i] === c) members.push(i);
    const a = members[0]!;
    for (const b of members.slice(1)) {
      const now = Math.hypot(
        ice.frame.positions[a * 3]! - ice.frame.positions[b * 3]!,
        ice.frame.positions[a * 3 + 1]! - ice.frame.positions[b * 3 + 1]!,
        ice.frame.positions[a * 3 + 2]! - ice.frame.positions[b * 3 + 2]!,
      );
      const was = Math.hypot(
        ice.rest[a * 3]! - ice.rest[b * 3]!,
        ice.rest[a * 3 + 1]! - ice.rest[b * 3 + 1]!,
        ice.rest[a * 3 + 2]! - ice.rest[b * 3 + 2]!,
      );
      expect(Math.abs(now - was)).toBeLessThan(ice.spacing * 0.2);
    }
  }
  // Fragments collide rather than pass through each other.
  let worst = 0;
  const p = ice.frame.positions;
  for (let i = 0; i < ice.frame.count; i++)
    for (let j = i + 1; j < ice.frame.count; j++) {
      if (ice.component[i] === ice.component[j]) continue;
      const d = Math.hypot(
        p[i * 3]! - p[j * 3]!,
        p[i * 3 + 1]! - p[j * 3 + 1]!,
        p[i * 3 + 2]! - p[j * 3 + 2]!,
      );
      worst = Math.max(worst, ice.spacing * 0.92 - d);
    }
  expect(worst).toBeLessThan(ice.spacing * 0.45);
  expectBoundedFinite(ice, ICE_BOUNDS);
}, 30_000);

test('a held press hits once; pressing again after release hits anew', () => {
  const ice = createIce({ seed: 6, budget: ICE_BUDGET });
  const [x, y, z] = pointOf(ice, topIndex(ice));
  const at: Vec3 = [x, y - 0.35, z];
  ice.step(1 / 60, input('primary', 'start', at, [0, 0, 0], 0.65));
  const first = ice.brokenCount;
  expect(first).toBeGreaterThan(0);
  // Holding still (the UI re-sends 'move' with zero delta) never re-hits.
  for (let n = 0; n < 30; n++)
    ice.step(1 / 60, input('primary', 'move', at, [0, 0, 0], 0.65));
  expect(ice.brokenCount).toBe(first);
  ice.step(1 / 60, input('primary', 'end', at, [0, 0, 0], 0.65));
  run(ice, 10);
  expect(ice.brokenCount).toBe(first);
  // After release, a fresh press on the slab fractures again.
  const slab: Vec3 = [-0.9, ICE_BOUNDS.min[1] + 0.2, 0.3];
  ice.step(1 / 60, input('primary', 'start', slab, [0, 0, 0], 0.65));
  ice.step(1 / 60, input('primary', 'end', slab, [0, 0, 0], 0.65));
  expect(ice.brokenCount).toBeGreaterThan(first);
}, 30_000);

test('fragments keep their motion, then come fully to rest', () => {
  const ice = createIce({ seed: 26, budget: 2048 });
  const [x, y, z] = pointOf(ice, topIndex(ice));
  const at: Vec3 = [x, y - 0.35, z];
  // A UI-shaped click: start then end in one frame, radius 0.65.
  ice.step(1 / 120, input('primary', 'start', at, [0, 0, 0], 0.65));
  ice.step(1 / 120, input('primary', 'end', at, [0, 0, 0], 0.65));
  expect(ice.componentCount).toBeGreaterThan(10);
  const hitAt = snapshot(ice);
  run(ice, 60);
  let flying = 0;
  for (let i = 0; i < ice.frame.count; i++)
    if (
      Math.hypot(
        ice.frame.positions[i * 3]! - hitAt[i * 3]!,
        ice.frame.positions[i * 3 + 1]! - hitAt[i * 3 + 1]!,
        ice.frame.positions[i * 3 + 2]! - hitAt[i * 3 + 2]!,
      ) > 0.05
    )
      flying++;
  // Released chips really travel during the first second.
  expect(flying).toBeGreaterThan(100);
  run(ice, 720);
  // Every fragment then sleeps as a whole: nothing creeps or jitters
  // (fragments used to keep creeping about a centimetre per second).
  const rest = snapshot(ice);
  run(ice, 120);
  let moved = 0;
  for (let i = 0; i < rest.length; i++)
    moved = Math.max(moved, Math.abs(rest[i]! - ice.frame.positions[i]!));
  expect(moved).toBeLessThan(1e-6);
  // Sleeping does not hold fragments in mid-air: each one's lowest
  // particle is on the floor or touching another fragment.
  const p = ice.frame.positions;
  const lowest = new Map<number, number>();
  for (let i = 0; i < ice.frame.count; i++) {
    const c = ice.component[i]!;
    const l = lowest.get(c);
    if (l === undefined || p[i * 3 + 1]! < p[l * 3 + 1]!) lowest.set(c, i);
  }
  for (const i of lowest.values()) {
    if (p[i * 3 + 1]! - ICE_BOUNDS.min[1] < ice.spacing) continue;
    let touching = false;
    for (let j = 0; j < ice.frame.count && !touching; j++) {
      if (ice.component[j] === ice.component[i]) continue;
      const d = Math.hypot(
        p[i * 3]! - p[j * 3]!,
        p[i * 3 + 1]! - p[j * 3 + 1]!,
        p[i * 3 + 2]! - p[j * 3 + 2]!,
      );
      touching = d < ice.spacing * 1.3;
    }
    expect(touching).toBe(true);
  }
  expectBoundedFinite(ice, ICE_BOUNDS);
}, 30_000);

test('repeated hits keep fracturing and bonds never heal', () => {
  const ice = createIce({ seed: 6, budget: ICE_BUDGET });
  strike(ice);
  const first = ice.brokenCount;
  const intactAfterFirst = Uint8Array.from(ice.intact);
  run(ice, 30);
  strike(ice, 2.5);
  expect(ice.brokenCount).toBeGreaterThan(first);
  for (let b = 0; b < ice.bondCount; b++)
    if (!intactAfterFirst[b]) expect(ice.intact[b]).toBe(0);
}, 30_000);

test('secondary pushes a released fragment along the drag', () => {
  const ice = createIce({ seed: 6, budget: ICE_BUDGET });
  strike(ice, 2);
  run(ice, 240);
  const sizes = componentSizes(ice);
  const largest = Math.max(...sizes.values());
  // Pick the biggest loose fragment.
  let pick = -1;
  let pickSize = 0;
  for (const [c, size] of sizes)
    if (size !== largest && size > pickSize) {
      pick = c;
      pickSize = size;
    }
  expect(pickSize).toBeGreaterThan(5);
  const centroid = (): Vec3 => {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let i = 0; i < ice.frame.count; i++)
      if (ice.component[i] === pick) {
        x += ice.frame.positions[i * 3]!;
        y += ice.frame.positions[i * 3 + 1]!;
        z += ice.frame.positions[i * 3 + 2]!;
      }
    return [x / pickSize, y / pickSize, z / pickSize];
  };
  const c0 = centroid();
  // Push from the side facing away from the cluster centre.
  const dir = Math.hypot(c0[0], c0[2]) > 1e-3 ? [c0[0], c0[2]] : [1, 0];
  const dl = Math.hypot(dir[0]!, dir[1]!);
  const d: Vec3 = [(dir[0]! / dl) * 0.03, 0, (dir[1]! / dl) * 0.03];
  for (let n = 0; n < 20; n++)
    ice.step(
      1 / 60,
      input('secondary', n ? 'move' : 'start', centroid(), d, 0.3),
    );
  ice.step(1 / 60, input('secondary', 'end', centroid()));
  run(ice, 30);
  const c1 = centroid();
  const along = (c1[0] - c0[0]) * d[0] + (c1[2] - c0[2]) * d[2];
  expect(along / 0.03).toBeGreaterThan(0.1);
  expectBoundedFinite(ice, ICE_BOUNDS);
}, 30_000);

test('ice is deterministic per seed and reset restores every bond', () => {
  const a = createIce({ seed: 31, budget: 1600 });
  const b = createIce({ seed: 31, budget: 1600 });
  const c = createIce({ seed: 32, budget: 1600 });
  expect(snapshot(a)).toEqual(snapshot(b));
  expect(Array.from(a.frame.colors)).not.toEqual(Array.from(c.frame.colors));
  const initial = snapshot(a);
  const colors = Array.from(a.frame.colors);
  const buffers = [a.frame.positions, a.frame.colors, a.intact, a.component];
  strike(a);
  strike(b);
  run(a, 60);
  run(b, 60);
  expect(snapshot(a)).toEqual(snapshot(b));
  expect(Array.from(a.intact)).toEqual(Array.from(b.intact));
  expect(a.brokenCount).toBeGreaterThan(0);
  a.reset();
  expect(snapshot(a)).toEqual(initial);
  expect(Array.from(a.frame.colors)).toEqual(colors);
  expect(a.brokenCount).toBe(0);
  expect(a.componentCount).toBe(1);
  expect(a.intact.every((v) => v === 1)).toBe(true);
  expect(a.frame.positions).toBe(buffers[0]);
  expect(a.frame.colors).toBe(buffers[1]);
  expect(a.intact).toBe(buffers[2]);
  expect(a.component).toBe(buffers[3]);
  // Replay after reset matches a fresh engine exactly.
  strike(a);
  run(a, 60);
  expect(snapshot(a)).toEqual(snapshot(b));
}, 30_000);

test('ice stays finite and bounded under malformed and long input', () => {
  const ice = createIce({ seed: Infinity, budget: 'many' } as never);
  expect(ice.frame.count).toBeGreaterThan(0);
  expect(createIce(undefined as never).frame.count).toBeGreaterThan(0);
  for (const dt of malformed) ice.step(dt as number);
  for (const bad of badInputs) ice.step(1 / 60, bad as MaterialInteraction);
  for (let n = 0; n < 400; n++)
    ice.step(
      n % 9 === 0 ? 5 : 1 / 60,
      input(
        n % 3 ? 'secondary' : 'primary',
        n % 5 ? 'move' : 'start',
        [Math.sin(n) * 1.5, Math.cos(n * 0.7) - 0.4, Math.sin(n * 0.3)],
        [Math.cos(n) * 9, 2, -4],
        0.45,
        3,
      ),
    );
  expectBoundedFinite(ice, ICE_BOUNDS);
  expect(ice.componentCount).toBeGreaterThan(1);
}, 30_000);
