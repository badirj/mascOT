// Deterministic, seamlessly looping animation curves.
// sample(t) returns the renderer state for time t (seconds); everything repeats every `loop` seconds.

export const DEFAULT_PARAMS = {
  loop: 4,
  seed: 7,
  blink: { on: true, count: 2, double: 0.3 },
  look: { on: true, amount: 0.22 },
  breath: { on: true, amount: 0.025 },
  sway: { on: true, amount: 0.03 },
  bounce: { on: false, amount: 0.06 },
  talk: { on: false, amount: 1 },
  lash: '#2a1a1a',
  mouthColor: '#3b0d14',
  action: 'idle',      // limb motion for cut-out arms / legs (see core/limbs.js)
  waveSide: 'right',
  hands: null,         // fixed hand pose for vector hands (see core/hands.js); null = follows the action
};

export function mergeParams(p = {}) {
  const out = structuredClone(DEFAULT_PARAMS);
  for (const k of Object.keys(p)) {
    if (out[k] && typeof out[k] === 'object') Object.assign(out[k], p[k]);
    else out[k] = p[k];
  }
  return out;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

export function createAnimator(params) {
  const P = mergeParams(params);
  const L = Math.max(0.5, P.loop);
  const rand = rng(P.seed);

  // blink events, kept away from the loop seam
  const blinks = [];
  const n = Math.max(0, Math.round(P.blink.count));
  for (let i = 0; i < n; i++) {
    const t0 = ((i + 0.15 + rand() * 0.55) / n) * L;
    blinks.push(t0);
    if (rand() < P.blink.double && t0 + 0.5 < L) blinks.push(t0 + 0.26);
  }
  const BLINK_DUR = 0.18;

  // look-around keyframes (first one is straight ahead, so the loop is seamless)
  const m = Math.max(2, Math.round(L / 1.4));
  const looks = [];
  for (let i = 0; i < m; i++) {
    const time = i === 0 ? 0 : ((i + (rand() - 0.5) * 0.5) / m) * L;
    const ang = rand() * TAU, rad = i === 0 ? 0 : 0.5 + rand() * 0.5;
    looks.push({ time, v: [Math.cos(ang) * rad, Math.sin(ang) * rad * 0.6] });
  }

  // talk: integer harmonics of the loop so it repeats exactly
  const h = f => Math.max(1, Math.round(f * L)) / L;
  const f1 = h(4.3), f2 = h(6.7), f3 = h(1.7);

  function sample(time) {
    const t = ((time % L) + L) % L;
    const s = { blink: 0, look: [0, 0], breath: 0, sway: 0, squash: 0, jump: 0, talk: 0, t, loop: L, action: P.action, waveSide: P.waveSide, hands: P.hands };

    if (P.blink.on) {
      for (const t0 of blinks) {
        const x = t - t0;
        if (x >= 0 && x < BLINK_DUR) {
          const v = x < BLINK_DUR * 0.4 ? smooth(0, BLINK_DUR * 0.4, x) : 1 - smooth(BLINK_DUR * 0.4, BLINK_DUR, x);
          s.blink = Math.max(s.blink, v);
        }
      }
    }

    if (P.look.on) {
      let i = 0;
      for (let k = 0; k < looks.length; k++) if (looks[k].time <= t) i = k;
      const prev = looks[(i - 1 + looks.length) % looks.length].v, cur = looks[i].v;
      const k = smooth(0, 0.14, t - looks[i].time);
      s.look = [(prev[0] + (cur[0] - prev[0]) * k) * P.look.amount, (prev[1] + (cur[1] - prev[1]) * k) * P.look.amount];
    }

    if (P.breath.on) s.breath = (1 - Math.cos((TAU * 2 * t) / L)) * 0.5 * P.breath.amount;
    if (P.sway.on) s.sway = Math.sin((TAU * t) / L) * P.sway.amount;

    if (P.bounce.on) {
      const A = P.bounce.amount;
      const ph = ((2 * t) / L) % 1;
      if (ph < 0.15) s.squash += 0.5 * A * Math.sin((Math.PI * ph) / 0.15);
      else if (ph < 0.65) {
        const x = (ph - 0.15) / 0.5;
        s.jump = A * 4 * x * (1 - x);
        s.squash -= 0.35 * A * Math.sin(Math.PI * x);
      } else if (ph < 0.8) s.squash += 0.7 * A * Math.sin((Math.PI * (ph - 0.65)) / 0.15);
    }

    if (P.talk.on) {
      const v = 0.5 + 0.32 * Math.sin(TAU * f1 * t) + 0.22 * Math.sin(TAU * f2 * t + 1.3);
      const gate = smooth(-0.2, 0.3, Math.sin(TAU * f3 * t));
      s.talk = Math.min(1, Math.max(0, v * gate)) * P.talk.amount;
    }
    return s;
  }

  return { sample, loop: L, params: P };
}
