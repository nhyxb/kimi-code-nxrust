const SONATA_SCALE_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 987.77, 1174.66] as const;

export class SonataAudioEngine {
  private ctx: AudioContext | null = null;
  private enabled = false;

  setEnabled(value: boolean): void {
    this.enabled = value;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  playKey(index: number, force = false): void {
    if (!this.enabled && !force) return;
    const freq = SONATA_SCALE_HZ[((index % SONATA_SCALE_HZ.length) + SONATA_SCALE_HZ.length) % SONATA_SCALE_HZ.length];
    if (freq === undefined) return;
    this.triggerTone(freq, 0.42, 0.055, 'triangle');
    this.triggerTone(freq * 2, 0.24, 0.018, 'sine');
  }

  playChord(force = false): void {
    if (!this.enabled && !force) return;
    const notes = [0, 2, 3, 6];
    notes.forEach((step, idx) => {
      setTimeout(() => {
        this.playKey(step, force);
      }, idx * 75);
    });
  }

  playSoftTick(): void {
    if (!this.enabled) return;
    this.triggerTone(880, 0.14, 0.025, 'sine');
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (typeof AudioCtor !== 'function') return null;
    if (this.ctx === null) {
      this.ctx = new AudioCtor();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private triggerTone(
    frequency: number,
    durationSec: number,
    peakGain: number,
    waveform: OscillatorType,
  ): void {
    const ctx = this.ensureContext();
    if (ctx === null) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = waveform;
    osc.frequency.setValueAtTime(frequency, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }
}
