import type { MaterialInteraction, Vec3 } from '../core/materials/types';

/** Phase edges queued while paused. Moves stay on the live contact. */
const EDGE_LIMIT = 16;

export interface PointerSample {
  readonly pointerId: number;
  readonly button: number;
  readonly shiftKey: boolean;
  readonly clientX: number;
  readonly clientY: number;
  readonly point: Vec3;
}

export interface PointerFrame {
  /** False while paused or hidden: the host must not call the solver. */
  readonly run: boolean;
  readonly steps: readonly MaterialInteraction[];
}

export interface MaterialPointer {
  hover: boolean;
  readonly ownerId: number | undefined;
  readonly dragging: boolean;
  readonly orbiting: boolean;
  readonly edgeCount: number;
  readonly hidden: boolean;
  acceptsDown(pointerId: number, button: number): boolean;
  down(
    sample: PointerSample,
  ): { capture: false } | { capture: true; pointerId: number; orbit: boolean };
  moveKind(pointerId: number): 'ignore' | 'orbit' | 'drag' | 'hover';
  orbitMove(clientX: number, clientY: number): { dx: number; dy: number };
  contactMove(sample: PointerSample): void;
  /** Ends the owned contact once. Returns the pointer whose capture should drop. */
  end(pointerId?: number): number | undefined;
  leave(): void;
  hide(): number | undefined;
  show(): void;
  /** Drops gesture state without a phase end. Reset and scene changes use this. */
  discard(): number | undefined;
  frame(paused: boolean): PointerFrame;
}

const contact = (
  point: Vec3,
  delta: Vec3,
  shiftKey: boolean,
  phase: MaterialInteraction['phase'],
): MaterialInteraction => ({
  point,
  delta,
  radius: 0.65,
  strength: 1,
  mode: shiftKey ? 'secondary' : 'primary',
  phase,
});

/**
 * One pointer owns a playground gesture. Other pointers, unsupported buttons,
 * and repeated blur/hide/lost-capture do not steal or end it twice.
 */
export function createMaterialPointer(): MaterialPointer {
  let hover = false;
  let ownerId: number | undefined;
  let dragging = false;
  let orbiting = false;
  let hidden = false;
  let interaction: MaterialInteraction | undefined;
  let lastX = 0;
  let lastY = 0;
  let lastPoint: Vec3 = [0, 0, 0];
  const pending: MaterialInteraction[] = [];

  const enqueue = (input: MaterialInteraction): void => {
    pending.push(input);
    while (pending.length > EDGE_LIMIT) pending.shift();
  };

  const finish = (): void => {
    if (!interaction || interaction.phase === 'end') return;
    const ended: MaterialInteraction = {
      ...interaction,
      delta: [0, 0, 0],
      phase: 'end',
    };
    interaction = ended;
    enqueue(ended);
  };

  const api: MaterialPointer = {
    get hover() {
      return hover;
    },
    set hover(value: boolean) {
      hover = value;
    },
    get ownerId() {
      return ownerId;
    },
    get dragging() {
      return dragging;
    },
    get orbiting() {
      return orbiting;
    },
    get edgeCount() {
      return pending.length;
    },
    get hidden() {
      return hidden;
    },
    acceptsDown(pointerId: number, button: number): boolean {
      if (ownerId !== undefined && ownerId !== pointerId) return false;
      return button === 0 || button === 2;
    },
    down(sample: PointerSample) {
      if (!api.acceptsDown(sample.pointerId, sample.button))
        return { capture: false };
      ownerId = sample.pointerId;
      lastX = sample.clientX;
      lastY = sample.clientY;
      if (sample.button === 2) {
        orbiting = true;
        dragging = false;
        return { capture: true, pointerId: sample.pointerId, orbit: true };
      }
      dragging = true;
      orbiting = false;
      lastPoint = sample.point;
      interaction = contact(sample.point, [0, 0, 0], sample.shiftKey, 'start');
      enqueue(interaction);
      return { capture: true, pointerId: sample.pointerId, orbit: false };
    },
    moveKind(pointerId: number) {
      if (ownerId !== undefined && pointerId !== ownerId) return 'ignore';
      if (orbiting) return 'orbit';
      if (dragging) return 'drag';
      if (ownerId === undefined && hover) return 'hover';
      return 'ignore';
    },
    orbitMove(clientX: number, clientY: number) {
      const dx = clientX - lastX;
      const dy = clientY - lastY;
      lastX = clientX;
      lastY = clientY;
      return { dx, dy };
    },
    contactMove(sample: PointerSample) {
      if (api.moveKind(sample.pointerId) === 'ignore') return;
      if (api.moveKind(sample.pointerId) === 'orbit') return;
      const point = sample.point;
      interaction = contact(
        point,
        [
          point[0] - lastPoint[0],
          point[1] - lastPoint[1],
          point[2] - lastPoint[2],
        ],
        sample.shiftKey,
        'move',
      );
      lastPoint = point;
      lastX = sample.clientX;
      lastY = sample.clientY;
    },
    end(pointerId?: number) {
      if (
        pointerId !== undefined &&
        ownerId !== undefined &&
        pointerId !== ownerId
      )
        return undefined;
      if (
        ownerId === undefined &&
        !dragging &&
        !orbiting &&
        (!interaction || interaction.phase === 'end')
      )
        return undefined;
      const releaseId = ownerId;
      const owned = dragging || orbiting;
      ownerId = undefined;
      dragging = false;
      orbiting = false;
      if (owned || (interaction && interaction.phase !== 'end')) finish();
      return releaseId;
    },
    leave() {
      if (dragging || orbiting || !hover) return;
      finish();
    },
    hide() {
      hidden = true;
      return api.end(undefined);
    },
    show() {
      hidden = false;
    },
    discard() {
      const releaseId = ownerId;
      ownerId = undefined;
      dragging = false;
      orbiting = false;
      interaction = undefined;
      pending.length = 0;
      lastPoint = [0, 0, 0];
      return releaseId;
    },
    frame(paused: boolean): PointerFrame {
      if (hidden || paused) return { run: false, steps: [] };
      const steps = pending.splice(0, pending.length);
      const live = interaction;
      if (steps.length) {
        const last = steps[steps.length - 1]!;
        if (live && live !== last && last.phase !== 'end') steps.push(live);
      } else if (live) steps.push(live);
      if (interaction?.phase === 'end') interaction = undefined;
      else if (interaction)
        interaction = { ...interaction, delta: [0, 0, 0], phase: 'move' };
      return { run: true, steps };
    },
  };
  return api;
}
