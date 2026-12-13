interface WebkitAudioWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface FlightSound {
  oscillator: OscillatorNode;
  gain: GainNode;
}

export class SoundEngine {
  private context: AudioContext | null = null;

  private enabled = true;

  private flightSound: FlightSound | null = null;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;

    if (!enabled) {
      this.stopFlight();
    }
  }

  public playLaunch(): void {
    const context = this.getContext();

    if (!context) {
      return;
    }

    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(170, now);
    oscillator.frequency.exponentialRampToValueAtTime(52, now + 0.24);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.26);
    this.playNoise(context, now, 0.16, 0.09, 720);
  }

  public startFlight(): void {
    const context = this.getContext();

    if (!context) {
      return;
    }

    this.stopFlight();
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(420, now);
    oscillator.frequency.exponentialRampToValueAtTime(210, now + 1.4);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.035, now + 0.12);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    this.flightSound = { oscillator, gain };
  }

  public stopFlight(): void {
    if (!this.flightSound || !this.context) {
      return;
    }

    const now = this.context.currentTime;
    this.flightSound.gain.gain.cancelScheduledValues(now);
    this.flightSound.gain.gain.setValueAtTime(
      Math.max(this.flightSound.gain.gain.value, 0.001),
      now,
    );
    this.flightSound.gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    this.flightSound.oscillator.stop(now + 0.06);
    this.flightSound = null;
  }

  public playLand(hit: boolean): void {
    this.stopFlight();
    const context = this.getContext();

    if (!context) {
      return;
    }

    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(hit ? 130 : 95, now);
    oscillator.frequency.exponentialRampToValueAtTime(38, now + 0.32);
    gain.gain.setValueAtTime(hit ? 0.18 : 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.38);
    this.playNoise(context, now, hit ? 0.48 : 0.28, hit ? 0.16 : 0.1, 420);

    if (hit) {
      this.playSuccessNotes(context, now + 0.12);
    }
  }

  private getContext(): AudioContext | null {
    if (!this.enabled) {
      return null;
    }

    if (!this.context) {
      const audioWindow = window as WebkitAudioWindow;
      const AudioContextConstructor = window.AudioContext || audioWindow.webkitAudioContext;

      if (!AudioContextConstructor) {
        return null;
      }

      this.context = new AudioContextConstructor();
    }

    if (this.context.state === 'suspended') {
      this.context.resume().catch(() => undefined);
    }

    return this.context;
  }

  private playNoise(
    context: AudioContext,
    startTime: number,
    duration: number,
    volume: number,
    cutoff: number,
  ): void {
    const frameCount = Math.floor(context.sampleRate * duration);
    const buffer = context.createBuffer(1, frameCount, context.sampleRate);
    const channel = buffer.getChannelData(0);

    for (let index = 0; index < frameCount; index += 1) {
      channel[index] = Math.random() * 2 - 1;
    }

    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, startTime);
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    source.start(startTime);
  }

  private playSuccessNotes(context: AudioContext, startTime: number): void {
    const notes = [523.25, 659.25, 783.99];

    notes.forEach((frequency, index) => {
      const noteStart = startTime + index * 0.13;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, noteStart);
      gain.gain.setValueAtTime(0.001, noteStart);
      gain.gain.linearRampToValueAtTime(0.08, noteStart + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, noteStart + 0.28);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(noteStart);
      oscillator.stop(noteStart + 0.3);
    });
  }
}
