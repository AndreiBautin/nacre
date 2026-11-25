export class StudioAudio {
  muted = false;
  private context: AudioContext | undefined;
  play(kind: 'touch' | 'freeze' | 'save'): void {
    if (this.muted) return;
    try {
      this.context ??= new AudioContext();
      const ctx = this.context;
      void ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const time = ctx.currentTime;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(
        kind === 'freeze' ? 420 : kind === 'save' ? 660 : 160,
        time,
      );
      osc.frequency.exponentialRampToValueAtTime(
        kind === 'touch' ? 70 : 240,
        time + 0.24,
      );
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(0.035, time + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.35);
    } catch {
      /* Audio is optional; restricted devices remain usable. */
    }
  }
}
