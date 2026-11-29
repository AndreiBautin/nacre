import { expect, test, vi } from 'vitest';
import { createMaterialSculpture } from '../src/core/material-workspaces';
import type { KnifePass } from '../src/core/progressive-knife';
import { createKnifePass } from '../src/core/progressive-knife';
import {
  PhysicalSculpture,
  parseSculpture,
} from '../src/core/physical-sculpture';
import { SculptHistory } from '../src/core/sculpt-history';
import { createKnifeContact } from '../src/ui/knife-contact';

const tool = {
  kind: 'knife' as const,
  from: [0, -2, 0] as [number, number, number],
  to: [0, 2, 0] as [number, number, number],
  normal: [0, 0, 1] as [number, number, number],
  radius: 0.3,
};

function setup() {
  const state = createMaterialSculpture('clay');
  const history = new SculptHistory();
  let pending = true;
  let touches = false;
  const pass: KnifePass = {
    update: vi.fn(),
    advance: vi.fn((snapshot, seconds) => {
      if (!touches || seconds <= 0) return false;
      snapshot.positions[0] = snapshot.positions[0]! + 0.001;
      return true;
    }),
    end: vi.fn(),
    cancel: vi.fn(() => {
      pending = false;
    }),
    get pending() {
      return pending;
    },
  };
  const save = vi.fn();
  const changed = vi.fn();
  const contact = createKnifeContact({
    create: () => pass,
    read: () => state,
    remember: (before) => {
      history.remember(before);
    },
    changed,
    save,
  });
  return {
    state,
    history,
    pass,
    save,
    changed,
    contact,
    touch: () => {
      touches = true;
    },
    settled: () => {
      pending = false;
    },
  };
}

test('live contact edits precede release and a whole stroke has one pre-edit Undo', () => {
  const f = setup();
  const original = structuredClone(f.state);
  const projection = f.contact.begin()!;
  f.contact.update(tool);
  f.contact.advance(1 / 60);
  expect(f.history.length).toBe(0);
  f.touch();
  f.contact.advance(1 / 60);
  f.contact.advance(1 / 60);
  expect(f.pass.end).not.toHaveBeenCalled();
  expect(f.changed).toHaveBeenCalledTimes(2);
  expect(projection).toEqual(original);
  expect(f.state.positions).not.toEqual(original.positions);
  expect(f.history.length).toBe(1);
  f.contact.end();
  f.contact.advance(1 / 60);
  expect(f.history.length).toBe(1);
  expect(f.history.restore()).toEqual(original);
  f.settled();
  f.contact.advance(1 / 60);
  expect(f.contact.pending).toBe(false);
  expect(f.save).toHaveBeenCalled();
});

test('a miss does not make Undo or save an edit', () => {
  const f = setup();
  f.contact.begin();
  f.contact.update(tool);
  f.contact.advance(1 / 60);
  f.settled();
  f.contact.end();
  expect(f.history.length).toBe(0);
  expect(f.changed).not.toHaveBeenCalled();
  expect(f.save).not.toHaveBeenCalled();
});

test('dense pointer samples are coalesced, including a release before the first frame', () => {
  const f = setup();
  f.contact.begin();
  f.contact.update(tool);
  const final = { ...tool, to: [0, 1, 0] as [number, number, number] };
  f.contact.update(final);
  expect(f.pass.update).not.toHaveBeenCalled();
  f.contact.end();
  expect(f.pass.update).toHaveBeenCalledExactlyOnceWith(final);
  f.contact.advance(1 / 60);
  expect(f.pass.update).toHaveBeenCalledTimes(1);
});

test('cancel keeps partial work but prevents later mutation in another workspace', () => {
  const f = setup();
  f.contact.begin();
  f.touch();
  f.contact.advance(1 / 60);
  f.contact.cancel();
  const partial = structuredClone(f.state);
  f.contact.advance(1 / 60);
  f.contact.update(tool);
  expect(f.state).toEqual(partial);
  expect(f.pass.cancel).toHaveBeenCalledTimes(1);
  expect(f.save).toHaveBeenCalledTimes(1);
  expect(f.contact.pending).toBe(false);
});

test('a fresh contact discards the old settling tail before its checkpoint', () => {
  const f = setup();
  f.contact.begin();
  f.touch();
  f.contact.advance(1 / 60);
  f.contact.end();
  const beforeNext = structuredClone(f.state);
  expect(f.contact.begin()).toEqual(beforeNext);
  expect(f.pass.cancel).toHaveBeenCalledTimes(1);
  f.contact.advance(1 / 60);
  expect(f.history.length).toBe(2);
  expect(f.history.restore()).toEqual(beforeNext);
});

test('the real contact composes with live physics and saves one complete stroke', () => {
  const engine = new PhysicalSculpture(createMaterialSculpture('clay'));
  for (let i = 0; i < 90; i++) engine.step(1 / 60);
  const before = structuredClone(engine.state);
  const history = new SculptHistory();
  const save = vi.fn();
  const contact = createKnifeContact({
    create: createKnifePass,
    read: () => engine.state,
    remember: (snapshot) => {
      history.remember(snapshot);
    },
    changed: () => {
      engine.changed = true;
      engine.sync();
    },
    save,
  });
  contact.begin();
  contact.update(tool);
  for (let i = 0; i < 150; i++) {
    engine.step(1 / 60);
    contact.advance(1 / 60);
    if (i === 30) contact.end();
  }
  expect(contact.pending).toBe(false);
  expect(history.length).toBe(1);
  expect(history.restore()).toEqual(before);
  expect(save).toHaveBeenCalled();
  expect(
    engine.state.bonds.some(
      (flag, k) => k % 4 === 3 && before.bonds[k] === 1 && flag === 0,
    ),
  ).toBe(true);
  expect(engine.state.materials).toEqual(before.materials);
  expect(parseSculpture(engine.state)).toBeDefined();
  expect([...engine.frame.positions]).toEqual(
    engine.state.positions.map(Math.fround),
  );
});
