import { expect, test } from 'vitest';
import { bindMaterialShortcuts } from '../src/ui/playground-controls';
import {
  createPlaygroundFailure,
  GPU_DISCONNECTED_STATUS,
  guardSimulationCommands,
} from '../src/ui/playground-failure';
import { createMaterialPointer } from '../src/ui/playground-input';

class KeyPress extends Event {
  readonly key: string;
  readonly code: string;
  readonly repeat = false;
  readonly altKey = false;
  readonly ctrlKey = false;
  readonly metaKey = false;

  constructor(key: string, code: string) {
    super('keydown', { cancelable: true });
    this.key = key;
    this.code = code;
  }
}

const contact = {
  pointerId: 7,
  button: 0,
  shiftKey: false,
  clientX: 12,
  clientY: 20,
  point: [0.2, 0.1, 0] as [number, number, number],
};

test('failure is terminal: one release, disabled simulation controls, live reload, stable status', () => {
  const pointers = createMaterialPointer();
  const released: number[] = [];
  const controls = [
    { disabled: false },
    { disabled: false },
    { disabled: false },
  ];
  const archive = {
    href: './?studio=legacy',
    disabled: false,
    text: 'SCULPTURE ARCHIVE ↗',
  };
  const status = { textContent: 'CONNECTING TO GPU' };
  const presented: { message: string; onReload: () => void }[] = [];
  let reloads = 0;
  const failure = createPlaygroundFailure({
    status,
    controls,
    releaseHeld() {
      const id = pointers.end();
      if (id !== undefined) released.push(id);
    },
    presentError(message, onReload) {
      presented.push({ message, onReload });
    },
    reload() {
      reloads += 1;
    },
  });
  const calls: string[] = [];
  const keys = new EventTarget();
  bindMaterialShortcuts(
    keys,
    guardSimulationCommands(failure, {
      selectIndex: (index) => calls.push(`select:${index}`),
      reset: () => calls.push('reset'),
      togglePause: () => calls.push('pause'),
      toggleParticles: () => calls.push('particles'),
    }),
  );

  expect(failure.writeStatus('2048 PARTICLES · 60 FPS')).toBe(true);
  expect(status.textContent).toBe('2048 PARTICLES · 60 FPS');
  keys.dispatchEvent(new KeyPress('1', 'Digit1'));
  expect(calls).toEqual(['select:0']);

  const started = pointers.down(contact);
  expect(started.capture).toBe(true);
  expect(pointers.dragging).toBe(true);

  const message = 'The material stage stopped. Reload to reconnect.';
  expect(failure.enter(message)).toBe(true);
  expect(failure.failed).toBe(true);
  expect(pointers.dragging).toBe(false);
  expect(pointers.ownerId).toBeUndefined();
  expect(released).toEqual([7]);
  expect(pointers.edgeCount).toBe(2);
  expect(controls.map((control) => control.disabled)).toEqual([
    true,
    true,
    true,
  ]);
  expect(archive).toEqual({
    href: './?studio=legacy',
    disabled: false,
    text: 'SCULPTURE ARCHIVE ↗',
  });
  expect(presented).toHaveLength(1);
  expect(presented[0]?.message).toBe(message);
  expect(status.textContent).toBe(GPU_DISCONNECTED_STATUS);

  expect(failure.enter('WebGPU could not start.')).toBe(false);
  expect(presented).toHaveLength(1);
  expect(presented[0]?.message).toBe(message);
  expect(released).toEqual([7]);
  expect(pointers.edgeCount).toBe(2);
  expect(failure.writeStatus('12 PARTICLES · PAUSED')).toBe(false);
  expect(failure.writeStatus('FULLSCREEN UNAVAILABLE')).toBe(false);
  expect(status.textContent).toBe(GPU_DISCONNECTED_STATUS);

  keys.dispatchEvent(new KeyPress('2', 'Digit2'));
  keys.dispatchEvent(new KeyPress('r', 'KeyR'));
  keys.dispatchEvent(new KeyPress(' ', 'Space'));
  keys.dispatchEvent(new KeyPress('p', 'KeyP'));
  expect(calls).toEqual(['select:0']);
  expect(failure.acceptSolverCommand()).toBe(false);
  if (failure.acceptSolverCommand())
    pointers.down({ ...contact, pointerId: 9 });
  expect(pointers.ownerId).toBeUndefined();

  presented[0]?.onReload();
  expect(reloads).toBe(1);
  presented[0]?.onReload();
  expect(reloads).toBe(2);
});
