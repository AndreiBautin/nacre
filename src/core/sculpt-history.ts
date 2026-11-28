import { parseSculpture, type SculptSnapshot } from './physical-sculpture';

/** Bounded, independently owned pre-edit states. Invalid edits cannot evict undo. */
export class SculptHistory {
  private readonly states: SculptSnapshot[] = [];
  get length(): number {
    return this.states.length;
  }
  remember(state: unknown): boolean {
    const snapshot = parseSculpture(state);
    if (!snapshot) return false;
    this.states.push(snapshot);
    if (this.states.length > 6) this.states.shift();
    return true;
  }
  restore(): SculptSnapshot | undefined {
    return this.states.pop();
  }
}
