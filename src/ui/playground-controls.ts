/** Keyboard and fullscreen controls for the material playground. */

export interface MaterialShortcutCommands {
  selectIndex(index: number): void;
  reset(): void;
  toggleParticles(): void;
  togglePause(): void;
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

const tagNameOf = (target: EventTarget | null): string => {
  if (!target || typeof target !== 'object' || !('tagName' in target))
    return '';
  const tag = target.tagName;
  return typeof tag === 'string' ? tag.toUpperCase() : '';
};

/** Text fields keep their own typing. Material keys must not run there. */
export const isEditableShortcutTarget = (
  target: EventTarget | null,
): boolean => {
  if (EDITABLE_TAGS.has(tagNameOf(target))) return true;
  if (!target || typeof target !== 'object' || !('isContentEditable' in target))
    return false;
  return target.isContentEditable === true;
};

/**
 * Space and Enter activate a focused button on their own.
 * Global material commands stay out of that activation.
 */
export const isNativeButtonActivation = (
  target: EventTarget | null,
  code: string,
): boolean =>
  tagNameOf(target) === 'BUTTON' && (code === 'Space' || code === 'Enter');

/**
 * Binds 1–0, R, P and Space once per press. Repeats, modifier chords,
 * already-handled events and editable targets do nothing.
 * Returns the unbind function.
 */
export function bindMaterialShortcuts(
  target: EventTarget,
  commands: MaterialShortcutCommands,
): () => void {
  const onKeyDown = (event: Event): void => {
    if (event.type !== 'keydown') return;
    const key = event as KeyboardEvent;
    if (typeof key.key !== 'string' || typeof key.code !== 'string') return;
    if (
      key.repeat ||
      key.defaultPrevented ||
      key.altKey ||
      key.ctrlKey ||
      key.metaKey
    )
      return;
    if (isEditableShortcutTarget(key.target)) return;
    if (isNativeButtonActivation(key.target, key.code)) return;
    if (key.code === 'KeyP') {
      commands.toggleParticles();
      return;
    }
    if (/^[0-9]$/.test(key.key)) {
      const index = key.key === '0' ? 9 : Number(key.key) - 1;
      commands.selectIndex(index);
      return;
    }
    if (key.code === 'Space') {
      key.preventDefault();
      commands.togglePause();
      return;
    }
    if (key.code === 'KeyR') commands.reset();
  };
  target.addEventListener('keydown', onKeyDown);
  return () => target.removeEventListener('keydown', onKeyDown);
}

export interface FullscreenButton {
  setAttribute(name: string, value: string): void;
  addEventListener(type: 'click', listener: () => void): void;
  removeEventListener(type: 'click', listener: () => void): void;
}

export interface FullscreenSurface {
  fullscreenElement: EventTarget | null;
  exitFullscreen?: () => Promise<void>;
  addEventListener(type: 'fullscreenchange', listener: () => void): void;
  removeEventListener(type: 'fullscreenchange', listener: () => void): void;
}

export interface FullscreenHost {
  requestFullscreen?: () => Promise<void>;
}

/** Label, title and pressed state follow the live fullscreen element. */
export function applyFullscreenControl(
  button: FullscreenButton,
  active: boolean,
): void {
  button.setAttribute(
    'aria-label',
    active ? 'Exit fullscreen' : 'Enter fullscreen',
  );
  button.setAttribute('title', active ? 'Exit fullscreen' : 'Fullscreen');
  button.setAttribute('aria-pressed', String(active));
}

/**
 * Enters or leaves fullscreen from the current element. Rejected or missing
 * APIs report failure and leave the control unchanged until fullscreenchange.
 */
export function bindFullscreenControl(
  button: FullscreenButton,
  surface: FullscreenSurface,
  host: FullscreenHost,
  onUnavailable?: () => void,
): () => void {
  const sync = (): void => {
    applyFullscreenControl(button, Boolean(surface.fullscreenElement));
  };
  const onClick = (): void => {
    try {
      const active = Boolean(surface.fullscreenElement);
      const pending = active
        ? surface.exitFullscreen?.()
        : host.requestFullscreen?.();
      if (!pending || typeof pending.then !== 'function') {
        onUnavailable?.();
        return;
      }
      void pending.catch(() => onUnavailable?.());
    } catch {
      onUnavailable?.();
    }
  };
  sync();
  button.addEventListener('click', onClick);
  surface.addEventListener('fullscreenchange', sync);
  return () => {
    button.removeEventListener('click', onClick);
    surface.removeEventListener('fullscreenchange', sync);
  };
}
