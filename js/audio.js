// Fully procedural forest audio built on WebAudio: wind, rain, crickets,
// birds, owls, thunder, and footsteps that change with the ground surface.
// No audio files are downloaded; everything is synthesized.
//
// Footsteps are physically-layered renders (heel thump, litter crackle,
// wet squelch) ported from the MIT-licensed jungle-trail project.
import { renderFootstep } from './vendor/steps.js';
import { makeRng, rrange, biquad, normalize, loopify, TAU } from './vendor/dsp.js';

const STEP_VARIANTS = 5;

/* Snow: a soft compressive crunch. A muffled heel thump under a dense burst
 * of tiny mid-band grains (ice crystals shearing), everything lowpassed; no
 * squelch, because snow is not wet mud. */
function renderSnowStep(sr, seed) {
  const rng = makeRng(seed);
  const n = Math.round(0.3 * sr);
  const out = new Float32Array(n);
  const f0 = rrange(rng, 46, 58);
  let ph = 0;
  const thumpN = Math.round(0.1 * sr);
  for (let i = 0; i < thumpN; i++) {
    const u = i / thumpN;
    ph += TAU * f0 * (1 - 0.3 * u) / sr;
    out[i] += Math.sin(ph) * Math.exp(-u * 6) * 0.55;
  }
  const grains = 46;
  for (let c = 0; c < grains; c++) {
    const t0 = Math.pow(rng(), 1.3) * 0.16;
    const i0 = Math.round(t0 * sr);
    const nn = Math.round(rrange(rng, 0.002, 0.006) * sr);
    const bp = biquad('bandpass', sr, rrange(rng, 420, 2100), 1.8);
    const a = Math.pow(rng(), 1.6) * 0.8 * (1 - t0 / 0.2);
    for (let i = 0; i < nn && i0 + i < n; i++) {
      out[i0 + i] += bp.step(rng() * 2 - 1) * a * (1 - i / nn);
    }
  }
  biquad('lowpass', sr, 2600, 0.707).process(out);
  biquad('highpass', sr, 30, 0.707).process(out);
  return normalize(out, 0.85);
}

/* Shallow-water wading: a broadband splash, a low surge of displaced water,
 * and a few rising bubble plinks trailing the impact. */
function renderWadeStep(sr, seed) {
  const rng = makeRng(seed);
  const n = Math.round(0.42 * sr);
  const out = new Float32Array(n);
  const splash = biquad('bandpass', sr, rrange(rng, 750, 1050), 0.7);
  const splashN = Math.round(0.09 * sr);
  for (let i = 0; i < splashN; i++) {
    const u = i / splashN;
    out[i] += splash.step(rng() * 2 - 1) * Math.exp(-u * 3.4) * 0.95;
  }
  const surge = biquad('lowpass', sr, 260, 0.8);
  const surgeN = Math.round(0.3 * sr);
  for (let i = 0; i < surgeN; i++) {
    const u = i / surgeN;
    out[i] += surge.step(rng() * 2 - 1) * Math.exp(-u * 3.0) * 0.5;
  }
  const plinks = 5 + ((rng() * 5) | 0);
  for (let c = 0; c < plinks; c++) {
    const t0 = rrange(rng, 0.05, 0.3);
    const i0 = Math.round(t0 * sr);
    const f = rrange(rng, 700, 2400);
    const tau = rrange(rng, 0.012, 0.035);
    const nn = Math.round(tau * 5 * sr);
    let p2 = TAU * rng();
    for (let i = 0; i < nn && i0 + i < n; i++) {
      const tt = i / sr;
      // Bubbles chirp upward as they shrink toward the surface.
      p2 += TAU * f * (1 + 0.5 * (tt / (tau * 5))) / sr;
      out[i0 + i] += Math.sin(p2) * Math.exp(-tt / tau) * 0.3;
    }
  }
  biquad('highpass', sr, 60, 0.707).process(out);
  return normalize(out, 0.85);
}

/* A continuous movement bed: sparse leaf crackles rendered into a seamless
 * loop whose volume follows how fast the player is actually moving. This
 * replaces discrete per-step sounds on land, which read as out of sync. */
function renderCrackleBed(sr, seed, { seconds = 2.6, rate = 55, fmin = 900, fmax = 4200, lp = 5200, chirps = 0 }) {
  const rng = makeRng(seed);
  const n = Math.round(seconds * sr);
  const out = new Float32Array(n);
  const events = Math.round(seconds * rate);
  for (let c = 0; c < events; c++) {
    const i0 = Math.round(rng() * (n - 400));
    const nn = Math.round(rrange(rng, 0.0015, 0.006) * sr);
    const bp = biquad('bandpass', sr, rrange(rng, fmin, fmax), 2.0);
    const a = Math.pow(rng(), 1.7);
    for (let i = 0; i < nn && i0 + i < n; i++) {
      out[i0 + i] += bp.step(rng() * 2 - 1) * a * (1 - i / nn);
    }
  }
  // Wet ground adds slow downward squelch chirps under the crackle.
  for (let c = 0; c < chirps; c++) {
    const i0 = Math.round(rng() * (n - 4000));
    const f = rrange(rng, 300, 520);
    const tau = rrange(rng, 0.03, 0.06);
    const nn = Math.round(tau * 4 * sr);
    let ph = TAU * rng();
    for (let i = 0; i < nn && i0 + i < n; i++) {
      const tt = i / sr;
      ph += TAU * f * (1 - 0.5 * (tt / (tau * 4))) / sr;
      out[i0 + i] += Math.sin(ph) * Math.exp(-tt / tau) * 0.5;
    }
  }
  biquad('lowpass', sr, lp, 0.707).process(out);
  biquad('highpass', sr, 60, 0.707).process(out);
  return loopify(normalize(out, 0.7), sr, 0.12);
}

export class ForestAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.underwater = false;
    this.ambience = { wind: 0.1, rain: 0, crickets: 0.2, birds: 0.5, owls: false, thunder: false };
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();

    this.master = this.ctx.createGain();
    this.master.gain.value = 0.85;
    this.waterFilter = this.ctx.createBiquadFilter();
    this.waterFilter.type = 'lowpass';
    this.waterFilter.frequency.value = 20000;
    this.master.connect(this.waterFilter);
    this.waterFilter.connect(this.ctx.destination);

    this.noiseBuffer = this.makeNoiseBuffer(2);
    this.buildWind();
    this.buildRain();
    this.buildPondLap();
    this.bakeFootsteps();
    this.buildWalkBeds();
    this.scheduler();
  }

  // Three looped movement beds (dry litter, snow, wet mud) crossfaded by
  // surface; overall level follows the player's measured speed.
  buildWalkBeds() {
    const sr = this.ctx.sampleRate;
    const specs = {
      dry: { seed: 1201, rate: 62, fmin: 900, fmax: 4400, lp: 5200 },
      snow: { seed: 1301, rate: 95, fmin: 380, fmax: 1900, lp: 2100 },
      wet: { seed: 1401, rate: 30, fmin: 500, fmax: 1600, lp: 1400, chirps: 26 },
    };
    this.walkGain = this.ctx.createGain();
    this.walkGain.gain.value = 0;
    this.walkGain.connect(this.master);
    this.beds = {};
    for (const [name, spec] of Object.entries(specs)) {
      const data = renderCrackleBed(sr, spec.seed, spec);
      const buf = this.ctx.createBuffer(1, data.length, sr);
      buf.copyToChannel(data, 0);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(this.walkGain);
      src.start();
      this.beds[name] = g;
    }
  }

  /**
   * @param {number} intensity 0..1, from measured movement speed
   * @param {string} surface what the player is walking on
   */
  setWalking(intensity, surface) {
    if (!this.ctx || !this.beds) return;
    const t = this.ctx.currentTime;
    const mix = { dry: 0, snow: 0, wet: 0 };
    let level = 0.34;
    if (surface === 'snow') mix.snow = 1;
    else if (surface === 'mud' || surface === 'water') { mix.wet = 1; level = 0.4; }
    else if (surface === 'grass') { mix.dry = 0.55; level = 0.24; }
    else mix.dry = 1;
    for (const [name, g] of Object.entries(this.beds)) {
      g.gain.setTargetAtTime(mix[name], t, 0.25);
    }
    this.walkGain.gain.setTargetAtTime(Math.min(1, intensity) * level, t, 0.12);
  }

  // Pre-render footstep variants at dry, damp, and soaked wetness levels.
  bakeFootsteps() {
    const sr = this.ctx.sampleRate;
    this.stepBank = new Map();
    const toBuf = (data) => {
      const buf = this.ctx.createBuffer(1, data.length, sr);
      buf.copyToChannel(data, 0);
      return buf;
    };
    for (const wet of [0, 1]) {
      for (let v = 0; v < STEP_VARIANTS; v++) {
        this.stepBank.set(`${wet}:${v}`, toBuf(renderFootstep(sr, 101 + v * 37 + wet * 700, wet)));
      }
    }
    for (let v = 0; v < STEP_VARIANTS; v++) {
      this.stepBank.set(`snow:${v}`, toBuf(renderSnowStep(sr, 501 + v * 53)));
      this.stepBank.set(`wade:${v}`, toBuf(renderWadeStep(sr, 801 + v * 41)));
    }
    this.lastVariant = -1;
  }

  playStep(wetness, { gain = 0.9, rate = 1, lowpass = 0 } = {}) {
    let v = (Math.random() * STEP_VARIANTS) | 0;
    if (v === this.lastVariant) v = (v + 1) % STEP_VARIANTS;
    this.lastVariant = v;
    const src = this.ctx.createBufferSource();
    src.buffer = this.stepBank.get(`${wetness}:${v}`);
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain();
    g.gain.value = gain * (0.85 + Math.random() * 0.3);
    src.connect(g);
    if (lowpass) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpass;
      g.connect(lp);
      lp.connect(this.master);
    } else {
      g.connect(this.master);
    }
    src.start();
  }

  makeNoiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  loopNoise() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.start();
    return src;
  }

  buildWind() {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 260;
    filter.Q.value = 0.5;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    this.loopNoise().connect(filter);
    filter.connect(this.windGain);
    this.windGain.connect(this.master);
  }

  buildRain() {
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    this.loopNoise().connect(hp);
    hp.connect(lp);
    lp.connect(this.rainGain);
    this.rainGain.connect(this.master);
  }

  // Gentle water lapping, audible only near the pond. Slow LFO on a
  // low bandpassed noise bed reads as calm shoreline water.
  buildPondLap() {
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 480;
    bp.Q.value = 0.8;
    this.lapGain = this.ctx.createGain();
    this.lapGain.gain.value = 0;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.28;
    const lfoDepth = this.ctx.createGain();
    lfoDepth.gain.value = 0.4;
    const lfoBase = this.ctx.createGain();
    lfoBase.gain.value = 1;
    lfo.connect(lfoDepth);
    lfoDepth.connect(lfoBase.gain);
    lfo.start();
    this.loopNoise().connect(bp);
    bp.connect(lfoBase);
    lfoBase.connect(this.lapGain);
    this.lapGain.connect(this.master);
    this.pondProximity = 0;
  }

  setPondDistance(distance) {
    if (!this.ctx) return;
    const proximity = Math.max(0, 1 - distance / 26);
    if (Math.abs(proximity - this.pondProximity) < 0.02) return;
    this.pondProximity = proximity;
    this.lapGain.gain.setTargetAtTime(proximity * 0.12, this.ctx.currentTime, 0.4);
  }

  setAmbience(mix) {
    this.ambience = mix;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(mix.wind * 0.5, t, 1.5);
    this.rainGain.gain.setTargetAtTime(mix.rain * 0.45, t, 1.5);
  }

  setUnderwater(under) {
    this.underwater = under;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.waterFilter.frequency.setTargetAtTime(under ? 480 : 20000, t, 0.15);
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.1);
  }

  // Central scheduler: every 300ms roll dice for one-shot ambience sounds.
  scheduler() {
    setInterval(() => {
      if (!this.ctx || this.muted || document.hidden) return;
      const a = this.ambience;
      const windMod = 0.7 + 0.3 * Math.sin(this.ctx.currentTime * 0.25);
      this.windGain.gain.setTargetAtTime(a.wind * 0.5 * windMod, this.ctx.currentTime, 0.8);
      if (Math.random() < a.crickets * 0.55) this.cricket();
      if (Math.random() < a.birds * 0.3) this.birdSong();
      if (a.owls && Math.random() < 0.02) this.owl();
      if (a.thunder && Math.random() < 0.012) this.thunder();
    }, 300);
  }

  panned(pan) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.master);
    return p;
  }

  envGain(dest, peak, attack, decay, when) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
    g.connect(dest);
    return g;
  }

  cricket() {
    const t = this.ctx.currentTime;
    const out = this.panned(Math.random() * 1.6 - 0.8);
    const freq = 4100 + Math.random() * 500;
    const pulses = 5 + Math.floor(Math.random() * 5);
    const vol = 0.008 + Math.random() * 0.014;
    for (let i = 0; i < pulses; i++) {
      const when = t + i * 0.028;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(this.envGain(out, vol, 0.004, 0.018, when));
      osc.start(when);
      osc.stop(when + 0.03);
    }
  }

  birdSong() {
    const t = this.ctx.currentTime;
    const out = this.panned(Math.random() * 1.6 - 0.8);
    const base = 2200 + Math.random() * 1400;
    const notes = 2 + Math.floor(Math.random() * 3);
    const vol = 0.015 + Math.random() * 0.03;
    for (let i = 0; i < notes; i++) {
      const when = t + i * (0.14 + Math.random() * 0.08);
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      const f0 = base * (0.9 + Math.random() * 0.25);
      osc.frequency.setValueAtTime(f0, when);
      osc.frequency.exponentialRampToValueAtTime(f0 * (Math.random() > 0.5 ? 1.5 : 0.65), when + 0.09);
      osc.connect(this.envGain(out, vol, 0.015, 0.09, when));
      osc.start(when);
      osc.stop(when + 0.13);
    }
  }

  owl() {
    const t = this.ctx.currentTime;
    const out = this.panned(Math.random() * 1.2 - 0.6);
    for (let i = 0; i < 2; i++) {
      const when = t + i * 0.55;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(390, when);
      osc.frequency.exponentialRampToValueAtTime(330, when + 0.35);
      osc.connect(this.envGain(out, 0.05, 0.06, 0.32, when));
      osc.start(when);
      osc.stop(when + 0.45);
    }
  }

  thunder() {
    const t = this.ctx.currentTime + 0.1;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(160, t);
    lp.frequency.exponentialRampToValueAtTime(60, t + 2.2);
    src.connect(lp);
    lp.connect(this.envGain(this.master, 0.4, 0.25, 2.1, t));
    src.start(t);
    src.stop(t + 2.6);
  }

  noiseBurst(dest, { dur, filterType, freq, freqEnd, q = 1, vol, when }) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, when);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, when + dur);
    src.connect(f);
    f.connect(this.envGain(dest, vol, dur * 0.2, dur * 0.8, when));
    src.start(when, Math.random());
    src.stop(when + dur + 0.05);
  }

  footstep(surface) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const out = this.master;
    // Land movement sound is the continuous rustle bed (setWalking); only
    // water keeps discrete events, which genuinely are discrete.
    switch (surface) {
      case 'water':
        this.playStep('wade', { gain: 0.7 });
        break;
      case 'swim':
        this.noiseBurst(out, { dur: 0.4, filterType: 'lowpass', freq: 650, freqEnd: 280, vol: 0.2, when: t });
        break;
      default:
        break;
    }
  }

  splash() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    this.noiseBurst(this.master, { dur: 0.35, filterType: 'bandpass', freq: 650, q: 0.6, vol: 0.4, when: t });
    this.noiseBurst(this.master, { dur: 0.15, filterType: 'highpass', freq: 1800, vol: 0.15, when: t + 0.08 });
  }
}
