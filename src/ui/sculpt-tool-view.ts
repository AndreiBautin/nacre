import './sculpt-tool-view.css';

/**
 * The tool in the sculptor's hand, drawn over the canvas: a knife whose tip
 * is the pointer, or a fire or frost orb held beside it and thrown at what
 * it aims at. Presentation only — pointer-events none, no listeners on the
 * page, no timers. The playground calls in: `move` as the pointer moves,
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
}

/** How many recent pointer positions the knife's trail keeps. */
export const TRAIL_POINTS = 12;
/** The orb is held this far below and right of the aim, in CSS pixels. */
export const ORB_OFFSET = { x: 22, y: 20 } as const;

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

/** The knife: a steel blade with its tip at (0, 0), a bolster and a dark handle. */
function knifeGraphic(): SVGSVGElement {
  const graphic = svg('svg', {
    class: 'sculpt-tool-knife-art',
    viewBox: '-14 -2 28 132',
    width: '28',
    height: '132',
    'aria-hidden': 'true',
  });
  const defs = svg('defs', {});
  const steel = svg('linearGradient', {
    id: 'sculpt-tool-steel',
    x1: '0',
    y1: '0',
    x2: '1',
    y2: '0',
  });
  for (const [offset, colour] of [
    ['0', '#5b646c'],
    ['0.42', '#e9eef2'],
    ['0.55', '#aeb8c0'],
    ['1', '#4a535a'],
  ] as const)
    steel.append(svg('stop', { offset, 'stop-color': colour }));
  const grip = svg('linearGradient', {
    id: 'sculpt-tool-grip',
    x1: '0',
    y1: '0',
    x2: '1',
    y2: '0',
  });
  for (const [offset, colour] of [
    ['0', '#15110e'],
    ['0.5', '#3a2e25'],
    ['1', '#120e0b'],
  ] as const)
    grip.append(svg('stop', { offset, 'stop-color': colour }));
  defs.append(steel, grip);
  graphic.append(
    defs,
    // Blade: the tip at the origin, an edge down one side, a spine down the other.
    svg('path', {
      class: 'sculpt-tool-blade',
      d: 'M0 0 C 2.6 14, 6.4 34, 6.6 60 L -5.6 60 C -5.4 40, -3.6 18, 0 0 Z',
      fill: 'url(#sculpt-tool-steel)',
    }),
    svg('path', {
      class: 'sculpt-tool-edge',
      d: 'M0 1.5 C 2.2 15, 5.6 34, 5.8 58',
    }),
    svg('rect', {
      class: 'sculpt-tool-bolster',
      x: '-7.4',
      y: '59',
      width: '15.2',
      height: '6',
      rx: '1.6',
    }),
    svg('rect', {
      x: '-5.6',
      y: '64',
      width: '11.6',
      height: '60',
      rx: '4.4',
      fill: 'url(#sculpt-tool-grip)',
    }),
    svg('circle', {
      class: 'sculpt-tool-rivet',
      cx: '0.2',
      cy: '78',
      r: '1.3',
    }),
    svg('circle', {
      class: 'sculpt-tool-rivet',
      cx: '0.2',
      cy: '108',
      r: '1.3',
    }),
  );
  return graphic;
}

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
  knife.append(knifeGraphic());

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
  let trail: readonly Point[] = [];
  let disposed = false;

  const local = (x: number, y: number): Point => {
    const box = host.getBoundingClientRect();
    return { x: x - box.left, y: y - box.top };
  };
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
      clearTrail();
      // A throw in flight belongs to the tool that threw it.
      stopProjectile();
      stopBurst();
      show();
    },
    move(x, y, active) {
      if (disposed || !finite(x, y)) return;
      const p = local(x, y);
      const before = at;
      at = p;
      if (tool === 'knife') {
        if (before !== undefined) angle = bladeAngle(angle, before, p, active);
        if (!active) angle += (REST_ANGLE - angle) * 0.2;
        place(knife, p, ` rotate(${angle.toFixed(1)}deg)`);
        knife.classList.toggle('sculpt-tool-cutting', active);
        if (active && !reducedMotion) {
          trail = extendTrail(trail, p);
          trailLine.setAttribute('points', trailAttribute(trail));
        } else if (trail.length > 0) clearTrail();
      } else if (tool === 'fire' || tool === 'frost') {
        place(aim, p);
        place(orb, { x: p.x + ORB_OFFSET.x, y: p.y + ORB_OFFSET.y });
      }
      show();
    },
    leave() {
      if (disposed) return;
      at = undefined;
      clearTrail();
      knife.classList.remove('sculpt-tool-cutting');
      show();
    },
    launch(x, y) {
      if (disposed || !finite(x, y)) return;
      if (tool !== 'fire' && tool !== 'frost') return;
      const target = local(x, y);
      const from =
        at === undefined
          ? target
          : { x: at.x + ORB_OFFSET.x, y: at.y + ORB_OFFSET.y };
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
      knife.classList.remove('sculpt-tool-cutting');
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      burst.removeEventListener('animationend', finishBurst);
      root.remove();
    },
  };
}
