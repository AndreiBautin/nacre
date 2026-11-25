export const runtime = {
  now: () => Date.now(),
  id: () => crypto.randomUUID(),
  frame: (callback: FrameRequestCallback) => requestAnimationFrame(callback),
};
