// Limb motions for cut-out parts (arms / legs), shared by the MCP renderer and
// mirrored in the Flutter package and the web viewer.
//
// Angles are "raise" degrees: 0 = hanging as drawn, positive = swung outward / up.
// A part on the image's left turns clockwise to raise, a part on the right turns
// counter-clockwise, so rot = side * raise with side = +1 (left) / -1 (right).
// dy is a fraction of the image height (negative = up).

export const LIMB_ACTIONS = ['idle', 'wave', 'cheer', 'run', 'walk', 'dance'];

const TAU = Math.PI * 2;

/**
 * @param action  one of LIMB_ACTIONS
 * @param t       seconds
 * @param parts   [{ kind: 'arm'|'leg'|..., side: 'left'|'right', bone?: 0|1|2, bones?: n }]
 *                bone 0 hangs from the body, bone 1 (elbow/knee) and 2 (wrist) turn relative to it
 * @param loop    optional loop length; frequencies snap to it so clips loop seamlessly
 * @param opts    { waveSide: 'left'|'right' }
 * @returns { parts: [{ rot, dy }], body: { jump, sway, squash } }
 */
export function limbPose(action, t, parts, loop = 0, opts = {}) {
  const f = hz => (loop ? Math.max(1, Math.round(hz * loop)) / loop : hz);
  const body = { jump: 0, sway: 0, squash: 0 };
  const waveSide = opts.waveSide || 'right';
  const out = parts.map(p => {
    const side = p.side === 'right' ? -1 : 1;
    const ph = p.side === 'right' ? Math.PI : 0;      // left/right alternate
    const s = (hz, k = 0) => Math.sin(TAU * f(hz) * t + ph + k);
    const bone = p.bone || 0, jointed = (p.bones || 1) > 1;
    let raise = 0, dy = 0;
    if (p.kind === 'arm' && jointed) {
      // shoulder / elbow / wrist, each relative to its parent bone ("raise" = outward-up)
      const waving = p.side === waveSide, w = Math.sin(TAU * f(1.8) * t);
      const A = {
        // totals stay under ~140° so the hand stays beside the head, not behind it
        wave: waving ? [78 + 5 * Math.sin(TAU * f(0.5) * t), 56 + 18 * w, 16 * Math.sin(TAU * f(1.8) * t + 0.7)]
                     : [6 + 3 * Math.sin(TAU * f(0.5) * t), 8, 2],
        cheer: [116 + 10 * s(2), 16 + 9 * s(2, 0.9), 12 * s(2, 1.8)],
        run: [24 + 26 * s(2.4, Math.PI), 58 + 24 * s(2.4, Math.PI + 0.7), 10 * s(2.4, Math.PI + 1.4)],
        walk: [8 + 12 * s(1.1, Math.PI), 12 + 9 * s(1.1, Math.PI + 0.8), 5 * s(1.1, Math.PI + 1.6)],
        dance: [55 + 45 * s(1), 32 + 28 * s(1, Math.PI / 2), 18 * s(1, Math.PI)],
      }[action] || [5 + 3 * Math.sin(TAU * f(0.25) * t + (p.side === 'right' ? 1.3 : 0)), 6 + 4 * s(0.25, 0.9), 3 * s(0.25, 1.8)];
      raise = A[Math.min(bone, 2)];
    } else if (p.kind === 'arm') {
      if (bone === 0) switch (action) {
        case 'wave':
          raise = p.side === waveSide ? 140 + 22 * Math.sin(TAU * f(1.8) * t) : 6 + 3 * Math.sin(TAU * f(0.5) * t);
          break;
        case 'cheer': raise = 145 + 15 * s(2); break;
        case 'run': raise = 20 + 28 * s(2.4, Math.PI); break;
        case 'walk': raise = 9 + 13 * s(1.1, Math.PI); break;
        case 'dance': raise = 70 + 55 * s(1); break;
        default: raise = 5 + 3 * Math.sin(TAU * f(0.25) * t + (p.side === 'right' ? 1.3 : 0));
      }
    } else if (p.kind === 'leg' && bone === 0) {
      switch (action) {
        case 'run': { const l = s(2.4); dy = -0.05 * Math.max(0, l); raise = -4 * l; break; }
        case 'walk': { const l = s(1.1); dy = -0.025 * Math.max(0, l); raise = -2 * l; break; }
        case 'dance': { const l = Math.max(0, s(1)); raise = 12 * l; dy = -0.02 * l; break; }
        case 'cheer': { const l = Math.max(0, s(2)); dy = -0.012 * l; break; }
      }
    } else if (p.kind === 'leg' && bone === 1) {
      // knee: bends when the leg lifts
      const l = action === 'run' ? Math.max(0, s(2.4)) * 25 : action === 'walk' ? Math.max(0, s(1.1)) * 12 : action === 'dance' ? Math.max(0, s(1)) * 15 : 0;
      raise = -l;
    }
    return { rot: side * raise, dy };
  });
  const p2 = hz => Math.sin(TAU * f(hz) * t);
  switch (action) {
    case 'run': body.jump = 0.014 * (1 - Math.cos(TAU * 2 * f(2.4) * t)) / 2; body.squash = 0.012 * Math.cos(TAU * 2 * f(2.4) * t); break;
    case 'walk': body.jump = 0.006 * (1 - Math.cos(TAU * 2 * f(1.1) * t)) / 2; body.sway = 0.01 * p2(1.1); break;
    case 'dance': body.sway = 0.06 * p2(1); body.jump = 0.012 * (1 - Math.cos(TAU * 2 * f(1) * t)) / 2; break;
    case 'cheer': body.jump = 0.02 * (1 - Math.cos(TAU * f(2) * t)) / 2; break;
    case 'wave': body.sway = 0.012 * p2(0.9); break;
  }
  return { parts: out, body };
}
