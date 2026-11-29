import { parseSculpture, type SculptSnapshot } from './physical-sculpture';
import {
  applySculptTool,
  parseSculptTool,
  type SculptTool,
} from './sculpt-tools';

/**
 * A knife cut applied at once, in the page, by exactly the rule the
 * /api/sculpt route applies (applySculptTool with the 'hard' preset), so a
 * cut can be adopted on pointerup with no request in between. The
 * sculpture and the tool are read through the same parsers the route uses.
 * The work happens on parseSculpture's own copy, so the caller's snapshot,
 * and any Undo checkpoint holding it, is never touched. Synchronous and
 * pure: no fetch, promise, clock, randomness or DOM.
 */

const KEYS = [
  'positions',
  'velocities',
  'materials',
  'temperatures',
  'fired',
  'bonds',
] as const;

const same = (a: SculptSnapshot, b: SculptSnapshot): boolean =>
  a.radius === b.radius &&
  KEYS.every(
    (key) =>
      a[key].length === b[key].length &&
      a[key].every((value, index) => value === b[key][index]),
  );

/**
 * The sculpture after the knife, as a new valid snapshot; or undefined for
 * an invalid sculpture or tool, a stroke that misses, or a cut that changes
 * nothing.
 */
export function cutSculpture(
  snapshot: SculptSnapshot,
  tool: Extract<SculptTool, { kind: 'knife' }>,
): SculptSnapshot | undefined {
  const working = parseSculpture(snapshot);
  const knife = parseSculptTool(tool);
  if (!working || knife?.kind !== 'knife') return;
  applySculptTool(working, knife, 'hard');
  if (same(working, snapshot)) return;
  // The route refuses a result it cannot read back; so does this.
  return parseSculpture(working) ? working : undefined;
}
