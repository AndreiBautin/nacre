import './sculpt-tool-view.css';
import { KnifeRenderer } from '../platform/knife-renderer';

/**
 * The tool in the sculptor's hand, drawn over the canvas: a knife whose tip
 * is the pointer, or a fire or frost orb held beside it and thrown at what
 * it aims at. Presentation only — pointer-events none, no listeners on the
 * page, no timers. The knife is a small transparent WebGPU canvas drawn by
 * platform/knife-renderer on the playground's own device (`connectKnife`),
 * marked dirty by tool changes and flushed by the stage's existing frame,
 * at most once per frame, with no loop of its own. The
 * playground calls in: `move` as the pointer moves,
 * `launch` when a throw is sent, `impact` only once the backend has said
 * the throw landed, `cancel` when it did not. Everything moving is a CSS
 * animation on a fixed set of elements, so nothing outlives `dispose` and
 * nothing grows.
 */

export type EquippedTool = 'hand' | 'knife' | 'fire' | 'frost';

export interface SculptToolView {
  equip(tool: EquippedTool): void;
  move(x: number, y: number, active: boolean): void;
  leave(): void;
  launch(x: number, y: number): void;
  impact(x: number, y: number): void;
  cancel(): void;
  dispose(): void;
  /**
   * Draw the knife with the playground's GPU device, once it is ready. A
   * failure throws to the caller's own failure path. The device is
   * borrowed: dispose() releases the knife's resources, never the device.
   */
  connectKnife(device: GPUDevice): void;
  /** Flush a dirty blade at most once through the host's existing frame loop. */
  frame(): void;
}

/** The knife canvas, in CSS pixels, and where its tip is drawn in it. */
export const KNIFE_CANVAS = { width: 160, height: 210 } as const;
export const KNIFE_TIP = { x: 80, y: 12 } as const;
/** How far the blade may roll towards or away from the light, either way. */
export const MAX_TILT = 0.65;

/**
 * The blade's roll after a move: a horizontal sweep turns its face
 * towards the light, easing so a jitter does not flicker it, bounded both
 * ways; with no sideways movement it settles back flat. Reduced motion
 * holds it still.
 */
export function knifeTilt(
  current: number,
  dx: number,
  reduced: boolean,
): number {
  if (reduced || !Number.isFinite(dx)) return 0;
  const goal = Math.max(-MAX_TILT, Math.min(MAX_TILT, dx / 40));
  const next = current + (goal - current) * 0.3;
  return Math.max(-MAX_TILT, Math.min(MAX_TILT, next));
}

/** How many recent pointer positions the knife's trail keeps. */
export const TRAIL_POINTS = 12;

type Point = { readonly x: number; readonly y: number };

const finite = (x: number, y: number): boolean =>
  Number.isFinite(x) && Number.isFinite(y);

/** The trail after a move: newest last, at most `TRAIL_POINTS`, no repeats. */
export function extendTrail(
  trail: readonly Point[],
  next: Point,
): readonly Point[] {
  const last = trail[trail.length - 1];
  if (last !== undefined && Math.hypot(next.x - last.x, next.y - last.y) < 1.5)
    return trail;
  const grown = [...trail, next];
  return grown.length > TRAIL_POINTS
    ? grown.slice(grown.length - TRAIL_POINTS)
    : grown;
}

/** The SVG points attribute for a trail. */
export const trailAttribute = (trail: readonly Point[]): string =>
  trail.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

/**
 * Which way the blade leans, in degrees: along the stroke while cutting,
 * eased so a jitter does not swing it; resting at a held angle otherwise.
 */
export const REST_ANGLE = -38;
export function bladeAngle(
  current: number,
  from: Point,
  to: Point,
  active: boolean,
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (!active || Math.hypot(dx, dy) < 3) return current;
  // The tip leads: the blade points back along the way it came.
  const along = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
  let turn = ((((along - current) % 360) + 540) % 360) - 180;
  turn = Math.max(-40, Math.min(40, turn));
  return current + turn * 0.35;
}

/** How long a throw flies, in milliseconds: longer for farther, within bounds. */
export function flightMs(from: Point, to: Point): number {
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  return Math.round(Math.min(520, Math.max(160, 150 + d * 0.45)));
}

const SVG = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Readonly<Record<string, string>>,
): SVGElementTagNameMap[K] => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes))
    node.setAttribute(name, value);
  return node;
};
const div = (className: string): HTMLDivElement => {
  const node = document.createElement('div');
  node.className = className;
  return node;
};

/**
 * Attach the overlay to `host` (the full-viewport `.playground`). x and y
 * everywhere are client CSS pixels; they are made relative to the host here.
 */
export function createSculptToolView(
  host: HTMLElement,
  reducedMotion: boolean,
): SculptToolView {
  const root = div('sculpt-tool-layer');
  root.setAttribute('aria-hidden', 'true');
  if (reducedMotion) root.classList.add('sculpt-tool-reduced');

  const trailArt = svg('svg', { class: 'sculpt-tool-trail' });
  const trailLine = svg('polyline', { points: '' });
  trailArt.append(trailLine);

  const knife = div('sculpt-tool-knife');
  const blade = document.createElement('canvas');
  blade.className = 'sculpt-tool-knife-canvas';
  blade.width = KNIFE_CANVAS.width;
  blade.height = KNIFE_CANVAS.height;
  knife.append(blade);
  let renderer: KnifeRenderer | undefined;
  let knifeDirty = false;

  const aim = div('sculpt-tool-aim');
  const orb = div('sculpt-tool-orb');
  orb.append(div('sculpt-tool-orb-core'));
  const projectile = div('sculpt-tool-projectile');
  projectile.append(div('sculpt-tool-orb-core'));
  const burst = div('sculpt-tool-burst');
  for (let k = 0; k < 6; k += 1) burst.append(div('sculpt-tool-spark'));

  root.append(trailArt, burst, projectile, knife, aim, orb);
  host.append(root);

  let tool: EquippedTool = 'hand';
  let at: Point | undefined;
  let angle = REST_ANGLE;
  let tilt = 0;
  let cutting = false;
  let trail: readonly Point[] = [];
  let disposed = false;

  const local = (x: number, y: number): Point => {
    const box = host.getBoundingClientRect();
    return { x: x - box.left, y: y - box.top };
  };
  // A held spell sits near the lower-right hand position, separate from its
  // aimed impact. This gives an aimed cast a readable flight across the stage.
  const heldOrb = (): Point => ({
    x: host.clientWidth * 0.78,
    y: host.clientHeight * 0.78,
  });
  const place = (node: HTMLElement, p: Point, extra = ''): void => {
    node.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)${extra}`;
  };
  const clearTrail = (): void => {
    trail = [];
    trailLine.setAttribute('points', '');
  };
  // Restart a CSS animation on an element the same frame it is retriggered.
  const replay = (node: HTMLElement, className: string): void => {
    node.classList.remove(className);
    void node.offsetWidth;
    node.classList.add(className);
  };
  const stopProjectile = (): void => {
    projectile.classList.remove('sculpt-tool-flying', 'sculpt-tool-pending');
  };
  const stopBurst = (): void => {
    burst.classList.remove('sculpt-tool-bursting');
  };
  const finishBurst = (): void => {
    stopBurst();
  };
  burst.addEventListener('animationend', finishBurst);

  // The blade is drawn only when it is shown and something about it changed.
  const drawKnife = (): void => {
    if (renderer === undefined || knife.hidden) return;
    knifeDirty = true;
  };

  const show = (): void => {
    root.dataset.tool = tool;
    const visible = at !== undefined;
    knife.hidden = !(visible && tool === 'knife');
    const throwing = tool === 'fire' || tool === 'frost';
    orb.hidden = !(visible && throwing);
    aim.hidden = !(visible && throwing);
  };
  show();

  return {
    equip(next) {
      if (disposed || next === tool) return;
      tool = next;
      angle = REST_ANGLE;
      tilt = 0;
      cutting = false;
      clearTrail();
      // A throw in flight belongs to the tool that threw it.
      stopProjectile();
      stopBurst();
      show();
      if (tool === 'knife') drawKnife();
    },
    move(x, y, active) {
      if (disposed || !finite(x, y)) return;
      const p = local(x, y);
      const before = at;
      at = p;
      if (tool === 'knife') {
        if (before !== undefined) angle = bladeAngle(angle, before, p, active);
        if (!active) angle += (REST_ANGLE - angle) * 0.2;
        tilt = knifeTilt(
          tilt,
          before === undefined ? 0 : p.x - before.x,
          reducedMotion,
        );
        cutting = active;
        place(knife, p, ` rotate(${angle.toFixed(1)}deg)`);
        knife.classList.toggle('sculpt-tool-cutting', active);
        if (active && !reducedMotion) {
          trail = extendTrail(trail, p);
          trailLine.setAttribute('points', trailAttribute(trail));
        } else if (trail.length > 0) clearTrail();
      } else if (tool === 'fire' || tool === 'frost') {
        place(aim, p);
        place(orb, heldOrb());
      }
      show();
      if (tool === 'knife') drawKnife();
    },
    leave() {
      if (disposed) return;
      at = undefined;
      cutting = false;
      clearTrail();
      knife.classList.remove('sculpt-tool-cutting');
      show();
    },
    launch(x, y) {
      if (disposed || !finite(x, y)) return;
      if (tool !== 'fire' && tool !== 'frost') return;
      const target = local(x, y);
      const from = heldOrb();
      stopBurst();
      projectile.dataset.tool = tool;
      projectile.style.setProperty(
        '--sculpt-tool-from-x',
        `${from.x.toFixed(1)}px`,
      );
      projectile.style.setProperty(
        '--sculpt-tool-from-y',
        `${from.y.toFixed(1)}px`,
      );
      projectile.style.setProperty(
        '--sculpt-tool-to-x',
        `${target.x.toFixed(1)}px`,
      );
      projectile.style.setProperty(
        '--sculpt-tool-to-y',
        `${target.y.toFixed(1)}px`,
      );
      projectile.style.setProperty(
        '--sculpt-tool-flight',
        `${String(flightMs(from, target))}ms`,
      );
      // Reduced motion: no flight, only a marker waiting at the target.
      stopProjectile();
      if (reducedMotion) replay(projectile, 'sculpt-tool-pending');
      else replay(projectile, 'sculpt-tool-flying');
    },
    impact(x, y) {
      if (disposed || !finite(x, y)) return;
      stopProjectile();
      const p = local(x, y);
      burst.dataset.tool = projectile.dataset.tool ?? tool;
      place(burst, p);
      replay(burst, 'sculpt-tool-bursting');
    },
    cancel() {
      if (disposed) return;
      stopProjectile();
      stopBurst();
      clearTrail();
      cutting = false;
      knife.classList.remove('sculpt-tool-cutting');
      // Hidden until the pointer moves again; the next move redraws it.
      at = undefined;
      show();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      burst.removeEventListener('animationend', finishBurst);
      // The knife's own GPU resources go; the borrowed device stays.
      renderer?.dispose();
      renderer = undefined;
      root.remove();
    },
    connectKnife(device) {
      if (disposed || renderer !== undefined) return;
      // Throws to the caller, which owns the failure path.
      renderer = KnifeRenderer.forCanvas(device, blade);
      drawKnife();
    },
    frame() {
      if (disposed || !knifeDirty || knife.hidden || renderer === undefined)
        return;
      renderer.draw(reducedMotion ? 0 : tilt, cutting);
      knifeDirty = false;
    },
  };
}
