// <mascot-player src="maskot.json"></mascot-player>
// Embeddable runtime: plays an exported project live in any web page.
// JS API: el.talk = 0..1 (override mouth, e.g. for lip-sync), el.play(), el.pause(), el.project = {...}
import { MascotRenderer } from './renderer.js';
import { createAnimator } from '../../core/animator.js';

const loadImg = src => new Promise((res, rej) => {
  if (!src) return res(null);
  const i = new Image();
  i.onload = () => res(i);
  i.onerror = rej;
  i.src = src;
});

class MascotPlayer extends HTMLElement {
  static get observedAttributes() { return ['src']; }

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>:host{display:inline-block}canvas{width:100%;height:auto;display:block}</style><canvas></canvas>`;
    this.canvas = root.querySelector('canvas');
    this.talk = null;
    this._playing = true;
    this._tick = this._tick.bind(this);
  }

  connectedCallback() { if (this.getAttribute('src')) this._load(this.getAttribute('src')); }
  disconnectedCallback() { cancelAnimationFrame(this._raf); }
  attributeChangedCallback(n, o, v) { if (n === 'src' && v && v !== o && this.isConnected) this._load(v); }

  async _load(src) {
    const res = await fetch(src);
    this.project = await res.json();
  }

  set project(p) {
    this._project = p;
    this._init(p);
  }
  get project() { return this._project; }

  async _init(p) {
    const [base, eyes, mouth] = await Promise.all([loadImg(p.images.base), loadImg(p.images.eyes), loadImg(p.images.mouth)]);
    if (!this.renderer) this.renderer = new MascotRenderer(this.canvas);
    this.renderer.setImages(base, eyes, mouth);
    this.renderer.setRegions(p.regions);
    this.renderer.setStyle({ lash: p.params.lash, mouthColor: p.params.mouthColor });
    this.animator = createAnimator(p.params);
    this._t0 = performance.now();
    cancelAnimationFrame(this._raf);
    this._raf = requestAnimationFrame(this._tick);
    this.dispatchEvent(new Event('ready'));
  }

  play() { if (!this._playing) { this._playing = true; this._t0 = performance.now() - (this._pausedAt || 0); } }
  pause() { if (this._playing) { this._playing = false; this._pausedAt = performance.now() - this._t0; } }

  _tick(now) {
    this._raf = requestAnimationFrame(this._tick);
    const t = this._playing ? (now - this._t0) / 1000 : (this._pausedAt || 0) / 1000;
    const s = this.animator.sample(t);
    if (typeof this.talk === 'number') s.talk = this.talk;
    this.renderer.render(s);
  }
}

if (!customElements.get('mascot-player')) customElements.define('mascot-player', MascotPlayer);
