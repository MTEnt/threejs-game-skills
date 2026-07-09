/**
 * Procedural WebAudio SFX (no external assets; asset-generation keys were
 * unavailable at build time — see docs/DESIGN.md). Every call is safe before
 * the context unlocks. Pitch variance flows through the injected rng so
 * playback stays deterministic under the seed() test hook.
 */
export class AudioSystem {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private unlocked = false;

  constructor(private rng: () => number) {
    const unlock = () => {
      void this.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  setRng(rng: () => number): void {
    this.rng = rng;
  }

  async unlock(): Promise<void> {
    if (this.unlocked) return;
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    this.context = new AudioContextClass();
    await this.context.resume();
    this.master = this.context.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.context.destination);

    const length = this.context.sampleRate * 0.5;
    this.noiseBuffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = this.rng() * 2 - 1;
    }
    this.unlocked = true;
  }

  swing(): void {
    this.noiseHit(900, 0.09, 0.05, 'highpass');
  }

  shot(): void {
    this.tone('square', 1400, 300, 0.07, 0.05);
    this.noiseHit(2400, 0.05, 0.02, 'highpass');
  }

  zap(): void {
    this.tone('sawtooth', 220, 1800, 0.16, 0.07);
    this.noiseHit(3200, 0.1, 0.03, 'highpass');
  }

  impact(heavy = false): void {
    this.tone('sine', heavy ? 160 : 220, 55, heavy ? 0.22 : 0.12, heavy ? 0.16 : 0.09);
    this.noiseHit(heavy ? 500 : 900, heavy ? 0.16 : 0.08, heavy ? 0.1 : 0.05, 'lowpass');
  }

  leap(): void {
    this.tone('triangle', 300, 640, 0.14, 0.045);
  }

  land(): void {
    this.noiseHit(420, 0.08, 0.05, 'lowpass');
  }

  death(): void {
    this.tone('sawtooth', 340, 40, 0.5, 0.12);
    this.noiseHit(300, 0.4, 0.1, 'lowpass');
  }

  levelUp(): void {
    this.arpeggio([420, 530, 640, 850], 0.07, 0.07);
  }

  surge(): void {
    this.arpeggio([180, 260, 380, 560, 820], 0.05, 0.1);
    this.noiseHit(1600, 0.35, 0.05, 'bandpass');
  }

  heal(): void {
    this.arpeggio([520, 660, 780], 0.09, 0.05);
  }

  pickup(): void {
    this.arpeggio([760, 1020], 0.06, 0.05);
  }

  uiClick(): void {
    this.tone('triangle', 640, 720, 0.05, 0.04);
  }

  dispose(): void {
    void this.context?.close();
    this.context = null;
    this.master = null;
  }

  private get ready(): boolean {
    return Boolean(this.context && this.master && this.context.state === 'running');
  }

  private vary(value: number): number {
    return value * (1 + (this.rng() - 0.5) * 0.12);
  }

  private tone(
    type: OscillatorType,
    fromHz: number,
    toHz: number,
    duration: number,
    gainPeak: number,
  ): void {
    if (!this.ready || !this.context || !this.master) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, this.vary(fromHz)), now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, this.vary(toHz)), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain).connect(this.master);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
  }

  private noiseHit(
    filterHz: number,
    duration: number,
    gainPeak: number,
    filterType: BiquadFilterType,
  ): void {
    if (!this.ready || !this.context || !this.master || !this.noiseBuffer) return;
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = 1 + (this.rng() - 0.5) * 0.2;
    const filter = this.context.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = this.vary(filterHz);
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(now);
    source.stop(now + duration + 0.02);
  }

  private arpeggio(freqs: number[], step: number, gainPeak: number): void {
    if (!this.ready || !this.context || !this.master) return;
    freqs.forEach((freq, index) => {
      if (!this.context || !this.master) return;
      const now = this.context.currentTime + index * step;
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.type = 'triangle';
      oscillator.frequency.setValueAtTime(this.vary(freq), now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + step * 2.4);
      oscillator.connect(gain).connect(this.master);
      oscillator.start(now);
      oscillator.stop(now + step * 2.6);
    });
  }
}
