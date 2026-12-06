// Ambient sound and cues, synthesized with WebAudio (no audio files, nothing to license).
import { useEffect, useSyncExternalStore } from "react";

type Cue = "night" | "day" | "death" | "seal" | "reveal" | "jester";

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private crackleTimer: number | null = null;
  private wind: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private listeners = new Set<() => void>();
  enabled = (() => {
    try {
      return localStorage.getItem("cv:sound") === "on";
    } catch {
      return false;
    }
  })();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getEnabled = () => this.enabled;

  toggle() {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem("cv:sound", this.enabled ? "on" : "off");
    } catch {
      /* storage unavailable */
    }
    if (this.enabled) this.start();
    else this.stop();
    this.listeners.forEach((l) => l());
  }

  private ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    void this.ctx.resume();
    return { ctx: this.ctx, out: this.master! };
  }

  private noise(seconds: number) {
    const { ctx } = this.ensure();
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      // Brown-ish noise: softer than white noise.
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }
    return buf;
  }

  /** Fire crackle: short filtered noise bursts at random intervals. */
  private crackle() {
    if (!this.enabled) return;
    const { ctx, out } = this.ensure();
    const src = ctx.createBufferSource();
    src.buffer = this.noise(0.05);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1800 + Math.random() * 2500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05 + Math.random() * 0.12, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
    src.connect(band).connect(g).connect(out);
    src.start();
    this.crackleTimer = window.setTimeout(() => this.crackle(), 60 + Math.random() * 420);
  }

  start() {
    this.ensure();
    if (this.crackleTimer === null) this.crackle();
  }

  stop() {
    if (this.crackleTimer !== null) window.clearTimeout(this.crackleTimer);
    this.crackleTimer = null;
    this.setNight(false);
  }

  /** Night wind: looping low-passed noise with a slow swell. */
  setNight(on: boolean) {
    if (!this.enabled || !on) {
      if (this.wind && this.ctx) {
        this.wind.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.6);
        const w = this.wind;
        window.setTimeout(() => w.src.stop(), 2500);
      }
      this.wind = null;
      return;
    }
    if (this.wind) return;
    const { ctx, out } = this.ensure();
    const src = ctx.createBufferSource();
    src.buffer = this.noise(4);
    src.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 420;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.08;
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain).connect(low.frequency);
    lfo.start();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.22, ctx.currentTime, 1.2);
    src.connect(low).connect(gain).connect(out);
    src.start();
    this.wind = { src, gain };
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, glideTo?: number) {
    const { ctx, out } = this.ensure();
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + at);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, ctx.currentTime + at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
    g.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
    osc.connect(g).connect(out);
    osc.start(ctx.currentTime + at);
    osc.stop(ctx.currentTime + at + dur + 0.05);
  }

  /** Unlocks audio from a click, so an alert can still ring later from a background tab. */
  prime() {
    this.ensure();
  }

  /** A short two-note call for "your move", played for alerts even when ambience is off. */
  chime() {
    try {
      [880, 1320].forEach((f, i) => this.tone(f, i * 0.16, 0.7, "sine", 0.16));
    } catch {
      /* audio unavailable */
    }
  }

  /** A low two-oscillator drone through a low-pass filter, swelling in and out. */
  private drone(at: number, dur: number, freq: number, vol: number) {
    const { ctx, out } = this.ensure();
    const t = ctx.currentTime + at;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const [type, f] of [
      ["sawtooth", freq],
      ["sawtooth", freq * 1.006],
      ["sine", freq / 2],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(low);
      o.start(t);
      o.stop(t + dur + 0.1);
    }
    low.connect(g).connect(out);
  }

  /** Filtered noise sweeping from f0 to f1. */
  private burst(at: number, dur: number, f0: number, f1: number, vol: number, type: BiquadFilterType) {
    const { ctx, out } = this.ensure();
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(dur + 0.1);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.3, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t);
    src.stop(t + dur + 0.1);
  }

  /** The blood moon at dawn after a kill: drone, two heartbeats, the blood, the crumble, a minor bell. */
  bloodMoon() {
    if (!this.enabled) return;
    try {
      this.drone(0, 5.5, 41, 0.2);
      for (const [at, k] of [
        [1.5, 1],
        [2.3, 1.35],
      ]) {
        this.tone(74, at, 0.45, "sine", 0.5 * k, 30);
        this.tone(62, at + 0.23, 0.45, "sine", 0.32 * k, 30);
      }
      this.burst(2.6, 2.2, 300, 90, 0.5, "lowpass");
      this.burst(3.25, 0.6, 900, 200, 0.5, "bandpass");
      [220, 261.6, 329.6].forEach((f) => this.tone(f, 6.3, 4, "sine", 0.07));
      this.tone(440, 6.75, 3.2, "sine", 0.04);
    } catch {
      /* audio unavailable */
    }
  }

  play(cue: Cue) {
    if (!this.enabled) return;
    switch (cue) {
      case "night": // descending bell
        [523, 392, 311].forEach((f, i) => this.tone(f, i * 0.28, 1.6, "sine", 0.18));
        break;
      case "day": // rising bell
        [392, 494, 587].forEach((f, i) => this.tone(f, i * 0.22, 1.3, "triangle", 0.14));
        break;
      case "death": // low drop
        this.tone(140, 0, 1.4, "sine", 0.35, 48);
        this.tone(70, 0.05, 1.6, "triangle", 0.2, 40);
        break;
      case "jester": // mocking little tune
        [660, 880, 740, 990].forEach((f, i) => this.tone(f, i * 0.12, 0.25, "square", 0.05));
        break;
      case "seal": // wax press
        this.tone(220, 0, 0.18, "triangle", 0.15, 110);
        break;
      case "reveal": // soft shimmer
        [784, 988, 1175].forEach((f, i) => this.tone(f, i * 0.07, 0.9, "sine", 0.07));
        break;
    }
  }
}

export const sound = new SoundEngine();

export function useSoundEnabled() {
  return useSyncExternalStore(sound.subscribe, sound.getEnabled);
}

/** Keeps ambience in sync with the phase (night wind on/off). start() is idempotent. */
export function useAmbience(night: boolean) {
  const enabled = useSoundEnabled();
  useEffect(() => {
    if (!enabled) return;
    sound.start();
    sound.setNight(night);
  }, [enabled, night]);
}
