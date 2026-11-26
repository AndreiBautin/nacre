/** Terminal failure for the material playground. One entry ends the session. */

import type { MaterialShortcutCommands } from './playground-controls';

export const GPU_DISCONNECTED_STATUS = 'GPU DISCONNECTED';

export interface FailureControl {
  disabled: boolean;
}

export interface FailureStatusSlot {
  textContent: string | null;
}

export interface PlaygroundFailureHost {
  status: FailureStatusSlot;
  /** Dock, reset, pause, and particle inspection. Not Reload or the archive link. */
  controls: readonly FailureControl[];
  /** Drops a held pointer once. Must be safe to run while capture is already gone. */
  releaseHeld(): void;
  /** Shows the truthful message and exactly one working Reload control. */
  presentError(message: string, onReload: () => void): void;
  reload(): void;
}

export interface PlaygroundFailure {
  readonly failed: boolean;
  /** Enters the terminal state. Later calls do not change the message, controls, or gesture. */
  enter(message: string): boolean;
  /** False after failure, so solver and playback commands do not run. */
  acceptSolverCommand(): boolean;
  /** False after failure, leaving the disconnected status in place. */
  writeStatus(text: string): boolean;
}

/**
 * Marks the stage disconnected. Reload stays on the error panel the host
 * presents. Nothing here starts a new simulation or reloads by itself.
 */
export function createPlaygroundFailure(
  host: PlaygroundFailureHost,
): PlaygroundFailure {
  let failed = false;
  return {
    get failed() {
      return failed;
    },
    enter(message: string): boolean {
      if (failed) return false;
      failed = true;
      host.status.textContent = GPU_DISCONNECTED_STATUS;
      for (const control of host.controls) control.disabled = true;
      try {
        host.releaseHeld();
      } finally {
        host.presentError(message, host.reload);
      }
      return true;
    },
    acceptSolverCommand(): boolean {
      return !failed;
    },
    writeStatus(text: string): boolean {
      if (failed) return false;
      host.status.textContent = text;
      return true;
    },
  };
}

/**
 * Material keys, reset, pause, and particle inspection stop changing the
 * session after failure. Fullscreen and the archive link are not these commands.
 */
export function guardSimulationCommands(
  failure: PlaygroundFailure,
  commands: MaterialShortcutCommands,
): MaterialShortcutCommands {
  return {
    selectIndex(index: number): void {
      if (failure.acceptSolverCommand()) commands.selectIndex(index);
    },
    reset(): void {
      if (failure.acceptSolverCommand()) commands.reset();
    },
    togglePause(): void {
      if (failure.acceptSolverCommand()) commands.togglePause();
    },
    toggleParticles(): void {
      if (failure.acceptSolverCommand()) commands.toggleParticles();
    },
  };
}
