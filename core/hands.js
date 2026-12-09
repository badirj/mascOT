// Hands for hose arms. Fist-like poses (relaxed, fist) show the real glove image from the
// picture; open poses (open palm, pointing, peace) crossfade to a drawn glove: capsules
// (cuff, palm, four two-joint fingers, thumb) in the glove's own colors with shading, so the
// hand can open, point, turn and wiggle its fingers. `vec` in a pose = how much of the drawn
// glove shows (0 image .. 1 drawn). Shared by the MCP renderer; mirrored in the Flutter
// package (hands.dart) and the web viewer.
//
// Hand-local frame: y runs from the wrist out along the hand, x across it (+x = thumb
// side when the palm faces the viewer). "turn" rotates the hand around the arm axis:
// 0 = palm to viewer, 1 = back of the hand to viewer (x is scaled by cos(turn·π)).

export const HAND_POSES = {
  relaxed: { curl: [0.85, 0.9, 0.95, 1], thumbAng: -40, thumbCurl: 0.3, spread: 0, turn: 0.7, vec: 0 },
  fist: { curl: [1, 1, 1, 1], thumbAng: -70, thumbCurl: 0.2, spread: 0, turn: 0.68, vec: 0 },
  open: { curl: [0.05, 0.05, 0.05, 0.05], thumbAng: 50, thumbCurl: 0, spread: 0.8, turn: 0.05, vec: 1 },
  point: { curl: [0, 1, 1, 1], thumbAng: -55, thumbCurl: 0.3, spread: 0.1, turn: 0.15, vec: 1 },
  peace: { curl: [0, 0, 1, 1], thumbAng: -55, thumbCurl: 0.3, spread: 1, turn: 0.1, vec: 1 },
};
export const HAND_POSE_NAMES = Object.keys(HAND_POSES);

const TAU = Math.PI * 2;
const copy = P => ({ ...P, curl: [...P.curl] });

/**
 * Hand pose for a limb action (or a fixed pose name in opts.pose).
 * @returns { curl: [4], thumbAng, thumbCurl, spread, turn }
 */
export function handPose(action, t, side, loop = 0, opts = {}) {
  const f = hz => (loop ? Math.max(1, Math.round(hz * loop)) / loop : hz);
  const ph = side === 'right' ? Math.PI : 0;
  const wiggle = (hz, amp) => [0, 1, 2, 3].map(i => amp * Math.max(0, Math.sin(TAU * f(hz) * t - i * 0.7 + ph)));
  if (opts.pose && HAND_POSES[opts.pose]) return copy(HAND_POSES[opts.pose]);
  let P;
  switch (action) {
    case 'wave':
      if (side === (opts.waveSide || 'right')) {
        P = copy(HAND_POSES.open);
        const w = wiggle(3.6, 0.14);
        P.curl = P.curl.map((c, i) => c + w[i]);
        P.turn = 0.04 + 0.06 * Math.sin(TAU * f(1.8) * t);
      } else P = copy(HAND_POSES.relaxed);
      break;
    case 'cheer': P = copy(HAND_POSES.fist); P.turn = 0.6 + 0.12 * Math.sin(TAU * f(2) * t + ph); break;
    case 'run': P = copy(HAND_POSES.fist); break;
    case 'dance': {
      P = copy(HAND_POSES.open); P.spread = 1;
      const w = wiggle(4, 0.12);
      P.curl = P.curl.map((c, i) => c + w[i]);
      P.turn = 0.1 + 0.32 * (0.5 + 0.5 * Math.sin(TAU * f(1) * t + ph));
      break;
    }
    default: {
      P = copy(HAND_POSES.relaxed);
      P.curl = P.curl.map((c, i) => c + 0.05 * Math.sin(TAU * f(0.25) * t + i + ph));
    }
  }
  return P;
}

export function mixHandPose(a, b, w) {
  const l = (x, y) => x + (y - x) * w;
  return { curl: a.curl.map((c, i) => l(c, b.curl[i])), thumbAng: l(a.thumbAng, b.thumbAng), thumbCurl: l(a.thumbCurl, b.thumbCurl), spread: l(a.spread, b.spread), turn: l(a.turn, b.turn), vec: l(a.vec, b.vec) };
}

/**
 * Capsules for one hand, grouped in units drawn back to front.
 * @param hand { len, width }  glove size in image px
 * @param W    wrist point (body space)
 * @param u    unit vector from the wrist out along the hand
 * @param side 'left' | 'right' (image side of the arm)
 * @returns { facing, units: [{ name, w, segs: [[a, b], ...] }] }
 */
export function handUnits(hand, W, u, side, P) {
  const L = hand.len, Wd = hand.width;
  const inner = side === 'right' ? [-u[1], u[0]] : [u[1], -u[0]];
  const xs = Math.cos(Math.PI * Math.min(1, Math.max(0, P.turn)));
  const facing = xs >= 0 ? 1 : -1;
  const at = (x, y, scale = true) => [W[0] + inner[0] * x * (scale ? xs : 1) + u[0] * y, W[1] + inner[1] * x * (scale ? xs : 1) + u[1] * y];
  const seg = (a, b) => (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.3 ? [a, [b[0] + u[0] * 0.3, b[1] + u[1] * 0.3]] : [a, b]);
  const rad = d => (d * Math.PI) / 180;

  // sized like the real glove: a chunky cartoon hand, about as wide as the fist in the picture
  const cuff = { name: 'cuff', w: 0.26 * L, segs: [seg(at(-0.36 * Wd, 0.12 * L, false), at(0.36 * Wd, 0.12 * L, false))] };
  const hw = Math.max(Math.abs(xs) * 0.55 * Wd, 0.32 * Wd);
  const palm = { name: 'palm', w: 2 * hw, segs: [seg(at(0, 0.24 * L + hw * 0.5), at(0, 0.72 * L - hw * 0.55))] };

  const fingers = [0, 1, 2, 3].map(i => {
    const bx = [0.36, 0.12, -0.12, -0.36][i] * Wd, by = 0.66 * L, m = [0.96, 1.06, 1, 0.84][i];
    const l1 = 0.25 * L * m, l2 = 0.21 * L * m, sg = rad(P.spread * [12, 4, -4, -12][i]);
    const c = Math.min(1.15, Math.max(0, P.curl[i])), p1 = rad(c * 85), p2 = rad(c * 110);
    const k1 = [bx + l1 * Math.sin(sg) * Math.cos(p1), by + l1 * Math.cos(sg) * Math.cos(p1)];
    const k2 = [k1[0] + l2 * Math.sin(sg) * Math.cos(p1 + p2), k1[1] + l2 * Math.cos(sg) * Math.cos(p1 + p2)];
    return { name: `finger${i}`, w: 0.3 * Wd * (i === 3 ? 0.9 : 1), segs: [seg(at(bx, by), at(...k1)), seg(at(...k1), at(...k2))] };
  });

  const a1 = rad(P.thumbAng), a2 = rad(P.thumbAng - P.thumbCurl * 60);
  const tb = [0.44 * Wd, 0.4 * L], t1 = [tb[0] + 0.2 * L * Math.sin(a1), tb[1] + 0.2 * L * Math.cos(a1)];
  const t2 = [t1[0] + 0.17 * L * Math.sin(a2), t1[1] + 0.17 * L * Math.cos(a2)];
  const thumb = { name: 'thumb', w: 0.34 * Wd, segs: [seg(at(...tb), at(...t1)), seg(at(...t1), at(...t2))] };

  // palm to viewer: curled fingers and the thumb lie in front of the palm; back of the hand: behind it
  const units = facing > 0 ? [cuff, palm, ...fingers.reverse(), thumb] : [cuff, thumb, ...fingers, palm];
  return { facing, units };
}

/**
 * Strokes per unit, bottom to top: [color key, width, opacity, offset toward the light].
 * Thin dark rim, base color, a soft lit body and a small specular spot read as a round 3D glove.
 */
export function handStrokes(hand, unitW) {
  const ol = Math.max(1, 0.05 * hand.width);
  return [
    ['dark', unitW, 1, 0],
    ['color', Math.max(1, unitW - 2 * ol), 1, 0],
    ['light', unitW * 0.55, 0.45, 0.1 * unitW],
    ['spec', unitW * 0.18, 0.55, 0.22 * unitW],
  ];
}
