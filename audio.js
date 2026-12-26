/* SMC-PAD audio engine: starter kit, pad voices, Master FX, peak meter. */

export const PAD_COUNT = 32;
export const KNOB_COUNT = 8;

export const DEFAULT_PADS = [
  { name: "Kick", choke: "off" },
  { name: "Sub Kick", choke: "off" },
  { name: "Snare", choke: "off" },
  { name: "Tight Snare", choke: "off" },
  { name: "Clap", choke: "off" },
  { name: "Rimshot", choke: "off" },
  { name: "Closed Hat", choke: "A" },
  { name: "Pedal Hat", choke: "A" },
  { name: "Open Hat", choke: "A" },
  { name: "Low Tom", choke: "off" },
  { name: "Mid Tom", choke: "off" },
  { name: "High Tom", choke: "off" },
  { name: "Crash", choke: "off" },
  { name: "Ride", choke: "off" },
  { name: "Cowbell", choke: "off" },
  { name: "Shaker", choke: "off" },
  { name: "Dusty Kick", choke: "off" },
  { name: "Vinyl Snare", choke: "off" },
  { name: "Snap", choke: "off" },
  { name: "Woodblock", choke: "off" },
  { name: "Bongo Low", choke: "off" },
  { name: "Bongo High", choke: "off" },
  { name: "Conga", choke: "off" },
  { name: "Tambourine", choke: "off" },
  { name: "Perc Zap", choke: "off" },
  { name: "Reverse Swell", choke: "off" },
  { name: "Chord Stab 1", choke: "off" },
  { name: "Chord Stab 2", choke: "off" },
  { name: "Chord Stab 3", choke: "off" },
  { name: "Chord Stab 4", choke: "off" },
  { name: "FX Hit", choke: "off" },
  { name: "Noise Sweep", choke: "off" }
];

export const KNOB_META = [
  { id: 1, name: "Low-Pass", short: "LPF", cc: 30, def: 1 },
  { id: 2, name: "High-Pass", short: "HPF", cc: 31, def: 0 },
  { id: 3, name: "Resonance", short: "RES", cc: 32, def: (1 - 0.7) / (14 - 0.7) },
  { id: 4, name: "Drive", short: "DRV", cc: 33, def: 0 },
  { id: 5, name: "Reverb", short: "REV", cc: 34, def: 0.08 },
  { id: 6, name: "Delay", short: "DLY", cc: 35, def: 0 },
  { id: 7, name: "Tune", short: "TUN", cc: 36, def: 0.5 },
  { id: 8, name: "Master", short: "MST", cc: 37, def: 0.85 / 1.2 }
];

export function defaultPadState(index) {
  const d = DEFAULT_PADS[index];
  return {
    name: d.name,
    volume: 1,
    pitch: 0,
    trim: 0,
    decay: 1,
    choke: d.choke,
    velocity: true,
    custom: false
  };
}

export function defaultKit(id, name) {
  return {
    id,
    name,
    pads: Array.from({ length: PAD_COUNT }, (_, i) => defaultPadState(i)),
    knobs: KNOB_META.map((k) => k.def)
  };
}

function noiseBuffer(ctx, seconds) {
  const n = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function envGain(ctx, peak, attack, decay) {
  const g = ctx.createGain();
  const t = ctx.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

function osc(ctx, type, freq) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  return o;
}

function filter(ctx, type, freq, q) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q == null ? 0.7 : q;
  return f;
}

function playNoise(ctx, dest, seconds, peak, attack, decay, hp, lp) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, seconds);
  let node = src;
  if (hp) {
    const f = filter(ctx, "highpass", hp, 0.7);
    node.connect(f);
    node = f;
  }
  if (lp) {
    const f = filter(ctx, "lowpass", lp, 0.8);
    node.connect(f);
    node = f;
  }
  const g = envGain(ctx, peak, attack, decay);
  node.connect(g);
  g.connect(dest);
  src.start();
  src.stop(ctx.currentTime + seconds);
}

function playTone(ctx, dest, type, f0, f1, peak, attack, decay, dur) {
  const o = osc(ctx, type, f0);
  const g = envGain(ctx, peak, attack, decay);
  o.connect(g);
  g.connect(dest);
  const t = ctx.currentTime;
  if (f1 != null) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  o.start(t);
  o.stop(t + dur + 0.02);
}

async function renderVoice(seconds, build) {
  const sr = 44100;
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * sr), sr);
  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(ctx.destination);
  build(ctx, out);
  return ctx.startRendering();
}

function hat(ctx, dest, open, pedal) {
  const dur = open ? 0.42 : pedal ? 0.09 : 0.055;
  playNoise(ctx, dest, dur + 0.02, open ? 0.38 : 0.42, 0.001, dur, open ? 6500 : 7800, 14000);
  playNoise(ctx, dest, dur + 0.02, 0.12, 0.001, dur * 0.7, 10000, null);
}

function tom(ctx, dest, freq, dur) {
  playTone(ctx, dest, "sine", freq * 1.6, freq, 0.85, 0.004, dur, dur);
  playTone(ctx, dest, "triangle", freq * 2.1, freq * 1.2, 0.18, 0.002, dur * 0.45, dur * 0.5);
  playNoise(ctx, dest, 0.04, 0.18, 0.001, 0.03, 800, 4000);
}

function chord(ctx, dest, freqs, dur) {
  freqs.forEach((f, i) => {
    playTone(ctx, dest, i % 2 ? "sawtooth" : "square", f, f, 0.16, 0.008, dur, dur);
  });
  const lp = filter(ctx, "lowpass", 2400, 1.1);
  /* tones already connected to dest; extra body */
  playNoise(ctx, dest, 0.05, 0.08, 0.001, 0.04, 400, 2000);
  void lp;
}

const SYNTH = [
  (ctx, dest) => {
    playTone(ctx, dest, "sine", 148, 42, 1, 0.003, 0.38, 0.42);
    playTone(ctx, dest, "sine", 70, 38, 0.45, 0.002, 0.22, 0.24);
    playNoise(ctx, dest, 0.03, 0.35, 0.001, 0.018, 1800, 6000);
  },
  (ctx, dest) => {
    playTone(ctx, dest, "sine", 92, 32, 1, 0.004, 0.55, 0.6);
    playTone(ctx, dest, "sine", 48, 28, 0.5, 0.003, 0.4, 0.45);
  },
  (ctx, dest) => {
    playTone(ctx, dest, "triangle", 196, 150, 0.55, 0.002, 0.16, 0.18);
    playNoise(ctx, dest, 0.22, 0.7, 0.001, 0.18, 1200, 7000);
  },
  (ctx, dest) => {
    playTone(ctx, dest, "triangle", 240, 190, 0.5, 0.001, 0.09, 0.1);
    playNoise(ctx, dest, 0.12, 0.62, 0.001, 0.09, 1800, 8500);
  },
  (ctx, dest) => {
    [0, 0.012, 0.024, 0.038].forEach((delay, i) => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, 0.18);
      const bp = filter(ctx, "bandpass", 1400, 0.9);
      const g = ctx.createGain();
      const t = ctx.currentTime + delay;
      const peak = 0.62 - i * 0.08;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(t);
      src.stop(t + 0.18);
    });
  },
  (ctx, dest) => {
    playTone(ctx, dest, "square", 820, 540, 0.28, 0.001, 0.05, 0.06);
    playNoise(ctx, dest, 0.06, 0.45, 0.001, 0.04, 2500, 9000);
  },
  (ctx, dest) => hat(ctx, dest, false, false),
  (ctx, dest) => hat(ctx, dest, false, true),
  (ctx, dest) => hat(ctx, dest, true, false),
  (ctx, dest) => tom(ctx, dest, 110, 0.38),
  (ctx, dest) => tom(ctx, dest, 160, 0.32),
  (ctx, dest) => tom(ctx, dest, 220, 0.26),
  (ctx, dest) => {
    playNoise(ctx, dest, 1.4, 0.42, 0.002, 1.2, 4000, 14000);
    playNoise(ctx, dest, 1.4, 0.18, 0.004, 1.1, 8000, null);
    playTone(ctx, dest, "square", 420, 380, 0.06, 0.002, 0.4, 0.45);
  },
  (ctx, dest) => {
    playNoise(ctx, dest, 0.9, 0.22, 0.002, 0.75, 5000, 12000);
    playTone(ctx, dest, "square", 540, 520, 0.08, 0.002, 0.5, 0.55);
    playTone(ctx, dest, "square", 810, 790, 0.05, 0.002, 0.4, 0.45);
  },
  (ctx, dest) => {
    playTone(ctx, dest, "square", 540, 540, 0.28, 0.002, 0.28, 0.3);
    playTone(ctx, dest, "square", 808, 808, 0.22, 0.002, 0.26, 0.28);
    const bp = filter(ctx, "bandpass", 800, 2.4);
    /* body */
    playNoise(ctx, dest, 0.08, 0.08, 0.001, 0.06, 600, 2000);
    void bp;
  },
  (ctx, dest) => {
    playNoise(ctx, dest, 0.28, 0.38, 0.004, 0.22, 4500, 11000);
  },
  (ctx, dest) => {
    playTone(ctx, dest, "sine", 120, 38, 0.9, 0.006, 0.42, 0.48);
    playNoise(ctx, dest, 0.2, 0.12, 0.002, 0.16, 200, 1800);
  },
  (ctx, dest) => {
    playTone(ctx, dest, "triangle", 170, 130, 0.4, 0.003, 0.18, 0.2);
    playNoise(ctx, dest, 0.24, 0.5, 0.002, 0.2, 700, 4200);
    playNoise(ctx, dest, 0.24, 0.08, 0.01, 0.22, 80, 400);
  },
  (ctx, dest) => {
    playNoise(ctx, dest, 0.08, 0.7, 0.001, 0.05, 2000, 8000);
    playTone(ctx, dest, "triangle", 900, 400, 0.2, 0.001, 0.04, 0.05);
  },
  (ctx, dest) => {
    playTone(ctx, dest, "sine", 880, 820, 0.55, 0.001, 0.08, 0.09);
    playTone(ctx, dest, "sine", 1320, 1200, 0.22, 0.001, 0.05, 0.06);
  },
  (ctx, dest) => tom(ctx, dest, 180, 0.28),
  (ctx, dest) => tom(ctx, dest, 260, 0.22),
  (ctx, dest) => {
    playTone(ctx, dest, "sine", 196, 150, 0.7, 0.004, 0.3, 0.34);
    playNoise(ctx, dest, 0.05, 0.16, 0.001, 0.04, 600, 2500);
  },
  (ctx, dest) => {
    playNoise(ctx, dest, 0.22, 0.4, 0.001, 0.16, 6000, 14000);
    playTone(ctx, dest, "square", 6200, 5400, 0.06, 0.001, 0.08, 0.1);
  },
  (ctx, dest) => {
    playTone(ctx, dest, "sawtooth", 1400, 180, 0.35, 0.002, 0.16, 0.18);
    playNoise(ctx, dest, 0.12, 0.2, 0.001, 0.1, 1500, 7000);
  },
  (ctx, dest) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, 0.7);
    const bp = filter(ctx, "bandpass", 800, 1.2);
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.68);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start();
    src.stop(t + 0.7);
  },
  (ctx, dest) => chord(ctx, dest, [220, 261.63, 329.63], 0.45),
  (ctx, dest) => chord(ctx, dest, [246.94, 311.13, 369.99], 0.42),
  (ctx, dest) => chord(ctx, dest, [196, 246.94, 293.66], 0.5),
  (ctx, dest) => chord(ctx, dest, [174.61, 220, 261.63, 329.63], 0.55),
  (ctx, dest) => {
    playTone(ctx, dest, "sawtooth", 80, 40, 0.5, 0.004, 0.5, 0.55);
    playNoise(ctx, dest, 0.4, 0.35, 0.002, 0.32, 400, 5000);
    playTone(ctx, dest, "square", 1200, 200, 0.12, 0.002, 0.2, 0.22);
  },
  (ctx, dest) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, 0.9);
    const bp = filter(ctx, "bandpass", 400, 0.8);
    const g = ctx.createGain();
    const t = ctx.currentTime;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(6000, t + 0.7);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start();
    src.stop(t + 0.9);
  }
];

const DURATIONS = [
  0.5, 0.7, 0.28, 0.16, 0.22, 0.1, 0.08, 0.12, 0.48, 0.45, 0.38, 0.32, 1.5, 1.0, 0.35, 0.32,
  0.55, 0.3, 0.1, 0.12, 0.34, 0.28, 0.4, 0.26, 0.22, 0.75, 0.55, 0.52, 0.6, 0.65, 0.65, 0.95
];

export async function renderStarterKit() {
  const buffers = [];
  for (let i = 0; i < PAD_COUNT; i++) {
    buffers.push(await renderVoice(DURATIONS[i], SYNTH[i]));
  }
  return buffers;
}

function makeIR(ctx) {
  const seconds = 1.7;
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.8) * (c ? 0.92 : 1);
    }
  }
  return buf;
}

function driveCurve(amount) {
  const n = 2048;
  const curve = new Float32Array(n);
  const k = 1 + amount * 40;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return curve;
}

function logMap(t, min, max) {
  return min * Math.pow(max / min, Math.min(1, Math.max(0, t)));
}

export class SamplerEngine {
  constructor() {
    this.ctx = null;
    this.buffers = new Array(PAD_COUNT).fill(null);
    this.defaults = [];
    this.voices = [];
    this.knobs = KNOB_META.map((k) => k.def);
    this.peak = 0;
    this.ready = false;
  }

  async unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      this.buildGraph();
    }
    if (this.ctx.state !== "running") await this.ctx.resume();
    return this.ctx;
  }

  buildGraph() {
    const ctx = this.ctx;
    this.dry = ctx.createGain();
    this.revSend = ctx.createGain();
    this.dlySend = ctx.createGain();
    this.hp = ctx.createBiquadFilter();
    this.lp = ctx.createBiquadFilter();
    this.hp.type = "highpass";
    this.lp.type = "lowpass";
    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = "2x";
    this.driveWet = ctx.createGain();
    this.driveDry = ctx.createGain();
    this.master = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 4;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.12;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.meterBuf = new Uint8Array(this.analyser.fftSize);

    this.convolver = ctx.createConvolver();
    this.convolver.buffer = makeIR(ctx);
    this.revWet = ctx.createGain();
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = 0.25;
    this.feedback = ctx.createGain();
    this.feedback.gain.value = 0.32;
    this.dlyWet = ctx.createGain();
    this.dlyFilter = ctx.createBiquadFilter();
    this.dlyFilter.type = "lowpass";
    this.dlyFilter.frequency.value = 4200;

    this.dry.connect(this.hp);
    this.revSend.connect(this.convolver);
    this.convolver.connect(this.revWet);
    this.revWet.connect(this.hp);
    this.dlySend.connect(this.delay);
    this.delay.connect(this.dlyFilter);
    this.dlyFilter.connect(this.feedback);
    this.feedback.connect(this.delay);
    this.dlyFilter.connect(this.dlyWet);
    this.dlyWet.connect(this.hp);

    this.hp.connect(this.lp);
    this.lp.connect(this.driveDry);
    this.lp.connect(this.shaper);
    this.shaper.connect(this.driveWet);
    this.driveDry.connect(this.master);
    this.driveWet.connect(this.master);
    this.master.connect(this.limiter);
    this.limiter.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    this.applyKnobs();
  }

  applyKnobs() {
    if (!this.ctx) return;
    const k = this.knobs;
    const now = this.ctx.currentTime;
    this.lp.frequency.setTargetAtTime(logMap(k[0], 80, 20000), now, 0.02);
    this.hp.frequency.setTargetAtTime(logMap(k[1], 20, 4000), now, 0.02);
    const q = 0.7 + k[2] * (14 - 0.7);
    this.lp.Q.setTargetAtTime(q, now, 0.02);
    this.hp.Q.setTargetAtTime(q, now, 0.02);
    this.shaper.curve = driveCurve(k[3]);
    this.driveWet.gain.setTargetAtTime(k[3], now, 0.02);
    this.driveDry.gain.setTargetAtTime(1 - k[3] * 0.65, now, 0.02);
    this.revWet.gain.setTargetAtTime(k[4], now, 0.02);
    this.revSend.gain.setTargetAtTime(0.85, now, 0.02);
    this.dlyWet.gain.setTargetAtTime(k[5], now, 0.02);
    this.dlySend.gain.setTargetAtTime(0.8, now, 0.02);
    this.master.gain.setTargetAtTime(k[7] * 1.2, now, 0.02);
  }

  setKnob(index, value) {
    this.knobs[index] = Math.min(1, Math.max(0, value));
    this.applyKnobs();
  }

  globalTune() {
    return (this.knobs[6] - 0.5) * 24;
  }

  async loadDefaults() {
    this.defaults = await renderStarterKit();
    for (let i = 0; i < PAD_COUNT; i++) {
      if (!this.buffers[i]) this.buffers[i] = this.defaults[i];
    }
    this.ready = true;
  }

  setBuffer(index, buffer) {
    this.buffers[index] = buffer;
  }

  restorePad(index) {
    this.buffers[index] = this.defaults[index];
  }

  async decode(arrayBuffer) {
    await this.unlock();
    return this.ctx.decodeAudioData(arrayBuffer.slice(0));
  }

  choke(group, exceptPad) {
    if (!group || group === "off") return;
    const now = this.ctx.currentTime;
    this.voices.forEach((v) => {
      if (v.group === group && v.pad !== exceptPad && !v.stopped) {
        try {
          v.gain.gain.cancelScheduledValues(now);
          v.gain.gain.setTargetAtTime(0.0001, now, 0.012);
          v.src.stop(now + 0.05);
        } catch (e) {}
        v.stopped = true;
      }
    });
  }

  trigger(index, velocity, pad) {
    if (!this.ctx || !this.buffers[index]) return 0;
    const buf = this.buffers[index];
    const vel = pad.velocity ? Math.max(1, velocity) / 127 : 1;
    const amp = Math.max(0, pad.volume) * vel;
    if (amp <= 0) return vel;

    this.choke(pad.choke, index);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const semis = (pad.pitch || 0) + this.globalTune();
    src.playbackRate.value = Math.pow(2, semis / 12);

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    const startOff = Math.min(0.9, Math.max(0, pad.trim || 0)) * buf.duration;
    const remain = Math.max(0.02, buf.duration - startOff);
    const playDur = Math.max(0.03, remain * Math.min(1, Math.max(0.05, pad.decay == null ? 1 : pad.decay)));

    gain.gain.setValueAtTime(amp, now);
    gain.gain.setValueAtTime(amp, now + Math.max(0.01, playDur - 0.02));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + playDur);

    src.connect(gain);
    gain.connect(this.dry);
    gain.connect(this.revSend);
    gain.connect(this.dlySend);

    try {
      src.start(now, startOff, playDur + 0.03);
    } catch (e) {
      src.start(now);
    }

    const voice = { pad: index, group: pad.choke, src, gain, stopped: false };
    this.voices.push(voice);
    src.onended = () => {
      voice.stopped = true;
      this.voices = this.voices.filter((v) => v !== voice);
    };
    if (this.voices.length > 24) {
      const old = this.voices.shift();
      try { old.src.stop(); } catch (e) {}
    }
    return vel;
  }

  readPeak() {
    if (!this.analyser) return 0;
    this.analyser.getByteTimeDomainData(this.meterBuf);
    let peak = 0;
    for (let i = 0; i < this.meterBuf.length; i++) {
      const v = Math.abs(this.meterBuf[i] - 128) / 128;
      if (v > peak) peak = v;
    }
    this.peak = Math.max(peak, this.peak * 0.86);
    return this.peak;
  }
}
