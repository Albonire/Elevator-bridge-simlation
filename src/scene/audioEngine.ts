/**
 * 100% procedural Web Audio API sound engine for the drawbridge simulation.
 * Synthesizes hydraulic winch motor hum, meshing gear whine, warning bell chimes,
 * and gentle sunlit river breeze ambience. Zero external audio files.
 */

export class BridgeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private winchOsc1: OscillatorNode | null = null;
  private winchOsc2: OscillatorNode | null = null;
  private winchGain: GainNode | null = null;
  private enabled = false;
  private lastBellStep = -1;
  private lastInterlockAlertStep = -1;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next && !this.ctx) {
      this.init();
    }
    if (this.ctx && this.masterGain) {
      if (next && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(next ? 0.3 : 0.0, now, 0.08);
    }
  }

  private init(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 1. Hydraulic winch motor hum + reduction gear train whine
    const winchGain = ctx.createGain();
    winchGain.gain.value = 0;
    const winchFilter = ctx.createBiquadFilter();
    winchFilter.type = 'lowpass';
    winchFilter.frequency.value = 320;
    winchGain.connect(winchFilter);
    winchFilter.connect(master);
    this.winchGain = winchGain;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 60;
    osc1.connect(winchGain);
    osc1.start();
    this.winchOsc1 = osc1;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 210;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.24;
    osc2.connect(osc2Gain);
    osc2Gain.connect(winchGain);
    osc2.start();
    this.winchOsc2 = osc2;

    // 2. Gentle sunlit river breeze & water ripple ambience
    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 440;
    filter.Q.value = 0.75;

    const ambGain = ctx.createGain();
    ambGain.gain.value = 0.075;

    noiseSource.connect(filter);
    filter.connect(ambGain);
    ambGain.connect(master);
    noiseSource.start();
  }

  public update(
    angularSpeedAbs: number,
    warningActive: boolean,
    warningClock: number,
    boatInterlockActive = false,
  ): void {
    if (!this.enabled || !this.ctx || !this.winchGain || !this.winchOsc1 || !this.winchOsc2) {
      return;
    }

    const now = this.ctx.currentTime;
    const speedNorm = Math.min(1, angularSpeedAbs / 0.48);

    this.winchGain.gain.setTargetAtTime(speedNorm * 0.28, now, 0.06);
    this.winchOsc1.frequency.setTargetAtTime(56 + speedNorm * 46, now, 0.08);
    this.winchOsc2.frequency.setTargetAtTime(195 + speedNorm * 160, now, 0.08);

    if (boatInterlockActive) {
      const alertStep = Math.floor(warningClock / 2.2);
      if (alertStep !== this.lastInterlockAlertStep) {
        this.lastInterlockAlertStep = alertStep;
        this.playMaritimeInterlockTone();
      }
    } else {
      this.lastInterlockAlertStep = -1;
    }

    if (warningActive && (angularSpeedAbs > 0.01 || warningClock < 3.0)) {
      const bellStep = Math.floor(warningClock / 1.15);
      if (bellStep !== this.lastBellStep) {
        this.lastBellStep = bellStep;
        this.playWarningBell();
      }
    } else {
      this.lastBellStep = -1;
    }
  }

  private playMaritimeInterlockTone(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Gentle low maritime horn + high safety chirp so operator hears closing is paused for ship
    for (const [offset, freq, dur] of [
      [0, 185, 0.24],
      [0.28, 185, 0.24],
    ] as const) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + offset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.02);
    }
  }

  private playWarningBell(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const harm = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, now);
    harm.type = 'sine';
    harm.frequency.setValueAtTime(1568 * 1.41, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);

    const harmGain = this.ctx.createGain();
    harmGain.gain.value = 0.22;

    osc.connect(gain);
    harm.connect(harmGain);
    harmGain.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    harm.start(now);
    osc.stop(now + 0.68);
    harm.stop(now + 0.68);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.winchOsc1 = null;
    this.winchOsc2 = null;
    this.winchGain = null;
  }
}
