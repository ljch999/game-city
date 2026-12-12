import * as THREE from 'three';

/* Render-quality tiers. Resolution is only one lever; the others matter as
 * much: the pond reflection re-renders the whole scene (so at lower tiers it
 * refreshes every 2nd or 3rd frame), the shadow map shrinks, bloom drops,
 * and vegetation draw distances pull in.
 *
 * "auto" starts at high (medium on touch) and steps down whenever the
 * measured frame rate stays under 32 fps.
 */
const TIERS = {
  high: { dpr: 1.6, shadow: 2048, bloom: true, cull: 1.0, reflectEvery: 1 },
  medium: { dpr: 1.25, shadow: 1536, bloom: true, cull: 0.85, reflectEvery: 2 },
  low: { dpr: 1.0, shadow: 1024, bloom: false, cull: 0.7, reflectEvery: 3 },
};
const ORDER = ['high', 'medium', 'low'];

export class Quality {
  constructor({ renderer, post, foliage, water, weather, isTouch, onChange }) {
    this.renderer = renderer;
    this.post = post;
    this.foliage = foliage;
    this.water = water;
    this.weather = weather;
    this.isTouch = isTouch;
    this.onChange = onChange || (() => {});

    this.mode = localStorage.getItem('fw-quality') || 'auto';
    this.tier = this.mode === 'auto' ? (isTouch ? 'medium' : 'high') : this.mode;

    // Reflection frame-skipping: wrap the Water's pre-render hook once.
    this.reflectEvery = 1;
    let frame = 0;
    const surface = water.surface;
    const orig = surface.onBeforeRender;
    const self = this;
    surface.onBeforeRender = function (...args) {
      if (frame++ % self.reflectEvery === 0) orig.apply(this, args);
    };

    this.frames = 0;
    this.elapsed = 0;
    this.apply(this.tier);
  }

  setMode(mode) {
    this.mode = mode;
    localStorage.setItem('fw-quality', mode);
    this.tier = mode === 'auto' ? (this.isTouch ? 'medium' : 'high') : mode;
    this.frames = 0;
    this.elapsed = 0;
    this.apply(this.tier);
  }

  apply(tier) {
    const t = TIERS[tier];
    this.tier = tier;
    this.reflectEvery = t.reflectEvery;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, t.dpr));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.post.setSize(window.innerWidth, window.innerHeight);

    const sun = this.weather.sun;
    if (sun.shadow.mapSize.x !== t.shadow) {
      sun.shadow.mapSize.set(t.shadow, t.shadow);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
    if (this.post.bloom) this.post.bloom.enabled = t.bloom;
    this.foliage.setCullScale(t.cull);
    this.onChange(this.mode, tier);
  }

  // Called once per frame; in auto mode, steps the tier down when the
  // measured frame rate stays low over a 3-second window.
  tick(rawDt) {
    if (this.mode !== 'auto') return;
    this.frames++;
    this.elapsed += rawDt;
    if (this.elapsed < 3) return;
    const fps = this.frames / this.elapsed;
    this.frames = 0;
    this.elapsed = 0;
    if (fps < 32) {
      const i = ORDER.indexOf(this.tier);
      if (i < ORDER.length - 1) this.apply(ORDER[i + 1]);
    }
  }

  cycle() {
    const modes = ['auto', ...ORDER];
    const next = modes[(modes.indexOf(this.mode) + 1) % modes.length];
    this.setMode(next);
  }
}

export const QUALITY_LABELS = { auto: 'Auto', high: 'High', medium: 'Med', low: 'Low' };
