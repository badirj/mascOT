// The "rig" turns an image + marked regions into per-frame geometry.
// Both the Lottie writer and the SVG frame renderer read from it, so the
// preview PNGs show exactly what the Lottie file will do.
import { createAnimator, mergeParams } from '../../core/animator.js';
import { limbPose, solveBones } from '../../core/limbs.js';
import { handPose, handUnits } from '../../core/hands.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const LOOK_SCALE = 0.6;        // whole-eye shift (no pupil found): stay inside the outline
const LOOK_SCALE_PUPIL = 0.9;  // pupil-only shift: the sclera behind it is redrawn

export const PRESETS = {
  idle:      { blink: { on: true, count: 2 }, look: { on: true }, breath: { on: true }, sway: { on: true }, bounce: { on: false }, talk: { on: false } },
  talking:   { blink: { on: true, count: 2 }, look: { on: true, amount: 0.12 }, breath: { on: true }, sway: { on: true, amount: 0.02 }, bounce: { on: false }, talk: { on: true } },
  happy:     { blink: { on: true, count: 1 }, look: { on: false }, breath: { on: false }, sway: { on: true, amount: 0.04 }, bounce: { on: true, amount: 0.07 }, talk: { on: false } },
  listening: { blink: { on: true, count: 2, double: 0.6 }, look: { on: true, amount: 0.15 }, breath: { on: true, amount: 0.015 }, sway: { on: true, amount: 0.015 }, bounce: { on: false }, talk: { on: false } },
  blink:     { blink: { on: true, count: 1, double: 0 }, look: { on: false }, breath: { on: false }, sway: { on: false }, bounce: { on: false }, talk: { on: false } },
  // limb presets: need arm / leg parts (cut-outs)
  wave:      { loop: 2, action: 'wave', blink: { on: true, count: 1 }, look: { on: false }, breath: { on: true }, sway: { on: false }, bounce: { on: false }, talk: { on: false } },
  cheer:     { loop: 2, action: 'cheer', blink: { on: true, count: 1 }, look: { on: false }, breath: { on: false }, sway: { on: false }, bounce: { on: false }, talk: { on: false } },
  run:       { loop: 2, action: 'run', blink: { on: true, count: 1 }, look: { on: false }, breath: { on: false }, sway: { on: false }, bounce: { on: false }, talk: { on: false } },
  walk:      { loop: 3.6, action: 'walk', blink: { on: true, count: 1 }, look: { on: true, amount: 0.12 }, breath: { on: false }, sway: { on: false }, bounce: { on: false }, talk: { on: false } },
  dance:     { loop: 4, action: 'dance', blink: { on: true, count: 2 }, look: { on: false }, breath: { on: false }, sway: { on: false }, bounce: { on: false }, talk: { on: false } },
};
export const ANIM_NAMES = ['blink', 'look', 'breath', 'sway', 'bounce', 'talk'];

/** Build animator params for a clip description. */
export function clipParams(clip = {}, style = {}) {
  const preset = PRESETS[clip.preset || (clip.animations ? '' : 'idle')] || {};
  // note: presets may set loop/action; explicit clip fields below win
  const p = mergeParams(structuredClone(preset));
  if (clip.animations) for (const n of ANIM_NAMES) p[n].on = clip.animations.includes(n);
  const k = clip.intensity ?? 1;
  for (const n of ['look', 'breath', 'sway', 'bounce']) p[n].amount *= k;
  if (clip.loop_seconds) p.loop = clip.loop_seconds;
  if (clip.blinks_per_loop != null) p.blink.count = clip.blinks_per_loop;
  if (clip.seed != null) p.seed = clip.seed;
  if (clip.action) p.action = clip.action;
  if (clip.wave_side) p.waveSide = clip.wave_side;
  if (clip.hands) p.hands = clip.hands;
  if (style.lash) p.lash = style.lash;
  if (style.mouthColor) p.mouthColor = style.mouthColor;
  return p;
}

export function buildRig(img, regions, { pad = 0.12, alt = {} } = {}) {
  const { width: W, height: H, bounds } = img;
  const CW = Math.round(W * (1 + 2 * pad)), CH = Math.round(H * (1 + 2 * pad));
  const toPx = r => ({ cx: r.cx * W, cy: r.cy * H, rx: r.rx * W, ry: r.ry * H });
  return {
    W, H, CW, CH,
    padX: (CW - W) / 2, padY: (CH - H) / 2,
    ax: bounds.cx * W, ay: bounds.bottom * H, span: (bounds.bottom - bounds.top) * H,
    eyes: (regions.eyes || []).map(e => ({
      ...toPx(e), lid: e.lid, sclera: e.sclera || null,
      pupil: e.pupil ? toPx(e.pupil) : null,
      // spherical shading for lids / sclera: highlight up-left, darker rim
      shadeCenter: [e.cx * W - 0.3 * e.rx * W, e.cy * H - 0.35 * e.ry * H],
      shadeRadius: 1.45 * Math.max(e.rx * W, e.ry * H),
    })),
    mouth: regions.mouth ? toPx(regions.mouth) : null,
    hasEyesAlt: !!alt.eyes, hasMouthAlt: !!alt.mouth,
    parts: regions.parts || [],   // already in pixels (from extractParts)
  };
}

/** Geometry for one animator state. */
export function frameGeometry(rig, s0) {
  let s = s0, limbs = null;
  if (rig.parts.length) {
    limbs = limbPose(s0.action || 'idle', s0.t || 0, rig.parts, s0.loop || 0, { waveSide: s0.waveSide });
    s = { ...s0, jump: (s0.jump || 0) + limbs.body.jump, sway: (s0.sway || 0) + limbs.body.sway, squash: (s0.squash || 0) + limbs.body.squash };
  }
  const b = s.breath || 0, q = s.squash || 0;
  const g = {
    px: rig.padX + rig.ax,
    py: rig.padY + rig.ay - (s.jump || 0) * rig.H,
    rot: (Math.atan(s.sway || 0) * 180) / Math.PI,
    sx: 100 * (1 - 0.45 * b) * (1 + 0.6 * q),
    sy: 100 * (1 + b) * (1 - q),
    eyes: [],
    mouth: null,
    eyesAltOp: s.blink >= 0.45 ? 100 : 0,
    mouthAltOp: clamp((s.talk || 0) * 2) * 100,
    parts: [],
    hoses: [],
  };
  if (limbs) {
    const solved = solveBones(rig.parts, limbs.parts, rig.H);
    g.parts = solved.abs;
    g.hoses = solved.hoses;
    g.hands = [];
    rig.parts.forEach((p, i) => {
      if (!p.hand) return;
      const a = solved.abs[i], r = (a.rot * Math.PI) / 180, u0 = p.hand.u0;
      const u = [u0[0] * Math.cos(r) - u0[1] * Math.sin(r), u0[0] * Math.sin(r) + u0[1] * Math.cos(r)];
      const P = handPose(s0.action || 'idle', s0.t || 0, p.side, s0.loop || 0, { waveSide: s0.waveSide, pose: s0.hands });
      g.hands.push({ i, vec: Math.min(1, Math.max(0, P.vec)), ...handUnits(p.hand, a.pos, u, p.side, P) });
    });
  }
  const bl = s.blink || 0, look = s.look || [0, 0];
  for (const e of rig.eyes) {
    const upperEdge = lerp(e.cy - 1.08 * e.ry, e.cy + 0.55 * e.ry, bl);
    const lowerEdge = lerp(e.cy + 1.08 * e.ry, e.cy + 0.12 * e.ry, bl);
    g.eyes.push({
      upper: [e.cx, upperEdge - 1.3 * e.ry], upperSize: [3.2 * e.rx, 2.6 * e.ry],
      lower: [e.cx, lowerEdge + 1.3 * e.ry], lowerSize: [4 * e.rx, 2.6 * e.ry],
      lashOp: clamp((bl - 0.15) / 0.35) * 100,
      look: [look[0] * (e.pupil ? LOOK_SCALE_PUPIL : LOOK_SCALE) * e.rx, look[1] * (e.pupil ? LOOK_SCALE_PUPIL : LOOK_SCALE) * e.ry],
    });
  }
  if (rig.mouth) {
    const m = rig.mouth, t = s.talk || 0, hh = 0.85 * m.ry * t;
    g.mouth = {
      inner: [m.cx, m.cy], innerSize: [1.6 * m.rx, 2 * hh],
      tongue: [m.cx, m.cy + 0.45 * hh], tongueSize: [0.9 * m.rx, 0.8 * hh],
      op: t > 0.03 ? 100 : 0,
    };
  }
  return g;
}

/** Sample a clip into per-frame geometry. */
export function bakeClip(rig, params, fps) {
  const anim = createAnimator(params);
  const n = Math.max(1, Math.round(anim.loop * fps));
  const frames = [];
  for (let f = 0; f <= n; f++) {
    const state = anim.sample(f / fps);
    frames.push({ state, geo: frameGeometry(rig, state) });
  }
  return { frames, n, fps, params: anim.params };
}
