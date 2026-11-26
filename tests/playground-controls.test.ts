import { expect, test } from 'vitest';
import {
  bindFullscreenControl,
  bindMaterialShortcuts,
  type FullscreenHost,
  type MaterialShortcutCommands,
} from '../src/ui/playground-controls';

class ControlTarget extends EventTarget {
  readonly tagName: string;
  readonly isContentEditable: boolean;

  constructor(tagName = '', isContentEditable = false) {
    super();
    this.tagName = tagName;
    this.isContentEditable = isContentEditable;
  }
}

class FullscreenButtonTarget extends EventTarget {
  readonly attrs = new Map<string, string>();
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
}

class FullscreenSurfaceTarget extends EventTarget {
  fullscreenElement: EventTarget | null = null;
  exitFullscreen: () => Promise<void> = () => Promise.resolve();
}

class KeyPress extends Event {
  readonly key: string;
  readonly code: string;
  readonly repeat: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;

  constructor(init: {
    key: string;
    code: string;
    repeat?: boolean;
    altKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
  }) {
    super('keydown', { cancelable: true });
    this.key = init.key;
    this.code = init.code;
    this.repeat = init.repeat ?? false;
    this.altKey = init.altKey ?? false;
    this.ctrlKey = init.ctrlKey ?? false;
    this.metaKey = init.metaKey ?? false;
  }
}

const press = (
  target: EventTarget,
  init: {
    key: string;
    code: string;
    repeat?: boolean;
    altKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
  },
): KeyPress => {
  const event = new KeyPress(init);
  target.dispatchEvent(event);
  return event;
};

const commands = (): MaterialShortcutCommands & {
  readonly calls: string[];
} => {
  const calls: string[] = [];
  return {
    calls,
    selectIndex: (index) => calls.push(`select:${index}`),
    reset: () => calls.push('reset'),
    toggleParticles: () => calls.push('particles'),
    togglePause: () => calls.push('pause'),
  };
};

test('material keys run once and ignore repeats, edits, modifiers and handled events', () => {
  const target = new ControlTarget();
  const bound = commands();
  bindMaterialShortcuts(target, bound);

  press(target, { key: 'r', code: 'KeyR', repeat: true });
  press(target, { key: 'p', code: 'KeyP', repeat: true });
  press(target, { key: ' ', code: 'Space', repeat: true });
  press(target, { key: '1', code: 'Digit1', repeat: true });
  expect(bound.calls).toEqual([]);

  press(target, { key: '1', code: 'Digit1' });
  press(target, { key: '0', code: 'Digit0' });
  press(target, { key: 'r', code: 'KeyR' });
  press(target, { key: 'p', code: 'KeyP' });
  const space = press(target, { key: ' ', code: 'Space' });
  expect(space.defaultPrevented).toBe(true);
  expect(bound.calls).toEqual([
    'select:0',
    'select:9',
    'reset',
    'particles',
    'pause',
  ]);

  const again = commands();
  const edited = new ControlTarget('INPUT');
  bindMaterialShortcuts(edited, again);
  press(edited, { key: 'r', code: 'KeyR' });
  press(edited, { key: ' ', code: 'Space' });
  const area = new ControlTarget('TEXTAREA');
  bindMaterialShortcuts(area, again);
  press(area, { key: 'p', code: 'KeyP' });
  const menu = new ControlTarget('SELECT');
  bindMaterialShortcuts(menu, again);
  press(menu, { key: '2', code: 'Digit2' });
  const rich = new ControlTarget('DIV', true);
  bindMaterialShortcuts(rich, again);
  press(rich, { key: '0', code: 'Digit0' });
  expect(again.calls).toEqual([]);

  const handled = new ControlTarget();
  const handledCommands = commands();
  handled.addEventListener('keydown', (event) => event.preventDefault());
  bindMaterialShortcuts(handled, handledCommands);
  const blocked = press(handled, { key: 'r', code: 'KeyR' });
  expect(blocked.defaultPrevented).toBe(true);
  expect(handledCommands.calls).toEqual([]);

  const chord = new ControlTarget();
  const chordCommands = commands();
  bindMaterialShortcuts(chord, chordCommands);
  for (const extra of [
    { ctrlKey: true },
    { altKey: true },
    { metaKey: true },
  ] as const) {
    const event = press(chord, { key: 'r', code: 'KeyR', ...extra });
    expect(event.defaultPrevented).toBe(false);
  }
  expect(chordCommands.calls).toEqual([]);
});

test('Space and Enter on a button stay native and do not run material commands', () => {
  const button = new ControlTarget('BUTTON');
  const bound = commands();
  bindMaterialShortcuts(button, bound);
  const space = press(button, { key: ' ', code: 'Space' });
  const enter = press(button, { key: 'Enter', code: 'Enter' });
  expect(space.defaultPrevented).toBe(false);
  expect(enter.defaultPrevented).toBe(false);
  expect(bound.calls).toEqual([]);
  press(button, { key: 'p', code: 'KeyP' });
  press(button, { key: 'r', code: 'KeyR' });
  expect(bound.calls).toEqual(['particles', 'reset']);
});

test('fullscreen label follows fullscreenchange and ignores rejected entry and exit', async () => {
  const button = new FullscreenButtonTarget();
  const surface = new FullscreenSurfaceTarget();
  const host: FullscreenHost = {};
  const failures: string[] = [];
  bindFullscreenControl(button, surface, host, () =>
    failures.push('unavailable'),
  );
  expect(button.attrs.get('aria-label')).toBe('Enter fullscreen');
  expect(button.attrs.get('title')).toBe('Fullscreen');
  expect(button.attrs.get('aria-pressed')).toBe('false');

  button.dispatchEvent(new Event('click'));
  await Promise.resolve();
  expect(failures).toEqual(['unavailable']);
  expect(button.attrs.get('aria-pressed')).toBe('false');
  expect(button.attrs.get('aria-label')).toBe('Enter fullscreen');

  let rejectEntry = (): void => undefined;
  host.requestFullscreen = () =>
    new Promise<void>((_resolve, reject) => {
      rejectEntry = () => reject(new Error('denied'));
    });
  button.attrs.set('aria-pressed', 'sentinel');
  button.dispatchEvent(new Event('click'));
  rejectEntry();
  await Promise.resolve();
  expect(button.attrs.get('aria-pressed')).toBe('sentinel');
  expect(failures).toEqual(['unavailable', 'unavailable']);

  let allowEntry = (): void => undefined;
  host.requestFullscreen = () =>
    new Promise<void>((resolve) => {
      allowEntry = resolve;
    });
  button.dispatchEvent(new Event('click'));
  await Promise.resolve();
  expect(button.attrs.get('aria-pressed')).toBe('sentinel');
  surface.fullscreenElement = host as EventTarget;
  surface.dispatchEvent(new Event('fullscreenchange'));
  allowEntry();
  await Promise.resolve();
  expect(button.attrs.get('aria-label')).toBe('Exit fullscreen');
  expect(button.attrs.get('title')).toBe('Exit fullscreen');
  expect(button.attrs.get('aria-pressed')).toBe('true');

  surface.exitFullscreen = () => Promise.reject(new Error('stuck'));
  button.dispatchEvent(new Event('click'));
  await Promise.resolve();
  expect(button.attrs.get('aria-pressed')).toBe('true');
  expect(button.attrs.get('aria-label')).toBe('Exit fullscreen');
  expect(failures).toHaveLength(3);

  surface.fullscreenElement = null;
  surface.dispatchEvent(new Event('fullscreenchange'));
  expect(button.attrs.get('aria-label')).toBe('Enter fullscreen');
  expect(button.attrs.get('title')).toBe('Fullscreen');
  expect(button.attrs.get('aria-pressed')).toBe('false');

  surface.fullscreenElement = new EventTarget();
  surface.exitFullscreen = () => {
    throw new Error('missing');
  };
  const activeButton = new FullscreenButtonTarget();
  const activeFailures: string[] = [];
  bindFullscreenControl(activeButton, surface, host, () =>
    activeFailures.push('unavailable'),
  );
  expect(activeButton.attrs.get('aria-pressed')).toBe('true');
  activeButton.attrs.set('aria-label', 'keep');
  activeButton.dispatchEvent(new Event('click'));
  expect(activeFailures).toEqual(['unavailable']);
  expect(activeButton.attrs.get('aria-label')).toBe('keep');
  expect(activeButton.attrs.get('aria-pressed')).toBe('true');
});
