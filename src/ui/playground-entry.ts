/**
 * Entry reveal for the material stage. The opaque WebGPU canvas stays
 * transparent over the navy boot backdrop until its first successful
 * material frame, then fades in once. Failure, a persisted back/forward
 * cache restore or the safety bound end the pending entry immediately;
 * nothing ever hides the stage again.
 */
export const ENTERING_CLASS = 'is-entering';
export const IMMEDIATE_CLASS = 'entry-immediate';
/** Safety bound only; the normal reveal follows the first frame. */
export const ENTRY_FALLBACK_MS = 8000;

export interface PlaygroundEntryOptions {
  readonly target: { readonly classList: Pick<DOMTokenList, 'add' | 'remove'> };
  readonly reducedMotion: boolean;
  readonly setTimer: (callback: () => void, ms: number) => unknown;
  readonly clearTimer: (handle: unknown) => void;
  readonly fallbackMs?: number;
}

export interface PlaygroundEntry {
  readonly pending: boolean;
  /** First successful material frame: understated fade (or none if reduced). */
  presented(): boolean;
  /** GPU start or frame failure: reveal at once so the error reads cleanly. */
  failed(): boolean;
  /** Persisted page restore: never re-hide, never replay the fade. */
  restored(): boolean;
}

export function createPlaygroundEntry(
  options: PlaygroundEntryOptions,
): PlaygroundEntry {
  const { target } = options;
  let pending = true;
  target.classList.add(ENTERING_CLASS);
  if (options.reducedMotion) target.classList.add(IMMEDIATE_CLASS);
  const timer = options.setTimer(
    () => finish(true),
    options.fallbackMs ?? ENTRY_FALLBACK_MS,
  );
  function finish(immediate: boolean): boolean {
    if (!pending) return false;
    pending = false;
    options.clearTimer(timer);
    if (immediate) target.classList.add(IMMEDIATE_CLASS);
    target.classList.remove(ENTERING_CLASS);
    return true;
  }
  return {
    get pending() {
      return pending;
    },
    presented: () => finish(options.reducedMotion),
    failed: () => finish(true),
    restored: () => finish(true),
  };
}
