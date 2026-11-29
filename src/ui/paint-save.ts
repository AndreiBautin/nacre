/** Let an edit reach a frame before serializing it; lifecycle exits flush now. */
export function createPaintSave(
  nextFrame: (callback: () => void) => void,
  save: () => void,
) {
  let pending = false;
  let revision = 0;
  const flush = (): void => {
    pending = false;
    revision++;
    save();
  };
  return {
    get pending() {
      return pending;
    },
    request(): void {
      if (pending) return;
      pending = true;
      const requested = ++revision;
      nextFrame(() =>
        nextFrame(() => {
          if (pending && requested === revision) flush();
        }),
      );
    },
    flush,
  };
}
