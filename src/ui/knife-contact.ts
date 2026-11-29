import {
  parseSculpture,
  type SculptSnapshot,
} from '../core/physical-sculpture';
import type { KnifePass } from '../core/progressive-knife';
import type { SculptTool } from '../core/sculpt-tools';

type Knife = Extract<SculptTool, { kind: 'knife' }>;

/** Own one contact and its short settling tail, without replaying an Undo. */
export function createKnifeContact(options: {
  create(snapshot: SculptSnapshot): KnifePass;
  read(): SculptSnapshot;
  remember(snapshot: SculptSnapshot): void;
  changed(): void;
  save(): void;
}) {
  let pass: KnifePass | undefined;
  let before: SculptSnapshot | undefined;
  let edited = false;
  let held = false;
  let latest: Knife | undefined;
  const aim = (): void => {
    if (latest) pass?.update(latest);
    latest = undefined;
  };
  const cancel = (): void => {
    pass?.cancel();
    pass = undefined;
    before = undefined;
    held = false;
    latest = undefined;
    if (edited) options.save();
    edited = false;
  };
  return {
    begin(): SculptSnapshot | undefined {
      cancel();
      before = parseSculpture(options.read());
      if (!before) return;
      pass = options.create(before);
      held = true;
      return before;
    },
    update(tool: Knife): void {
      if (held) latest = tool;
    },
    advance(seconds: number): boolean {
      if (!pass) return false;
      aim();
      const changed = pass.advance(options.read(), seconds);
      if (changed) {
        if (!edited && before) options.remember(before);
        edited = true;
        options.changed();
      }
      if (!held && !pass.pending) cancel();
      return changed;
    },
    end(): void {
      aim();
      held = false;
      pass?.end();
      if (edited) options.save();
      if (!pass?.pending) cancel();
    },
    cancel,
    get pending(): boolean {
      return !!pass?.pending;
    },
  };
}
