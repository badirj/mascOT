// Writes a Lottie (bodymovin 5.7) JSON from a baked clip.
// Structure: one null "body" layer carries breathing / sway / squash / jump;
// the mascot image, look-around copies (alpha matted), eyelid shapes and the
// mouth shape are its children, in image pixel space.
import { hexToRgb01, sphereStops } from './color.js';
import { HOSE_STROKES } from '../../core/limbs.js';
import { handStrokes } from '../../core/hands.js';

const R = v => Math.round(v * 1000) / 1000;
const K = 0.5522847498;

function prop(values) {
  // values: number[] or number[][] per frame -> static or animated Lottie property
  const arr = values.map(v => (Array.isArray(v) ? v.map(R) : [R(v)]));
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  if (arr.every(v => same(v, arr[0]))) {
    const v = arr[0];
    return { a: 0, k: Array.isArray(values[0]) ? v : v[0] };
  }
  const dims = arr[0].length, last = arr.length - 1, k = [];
  for (let f = 0; f <= last; f++) {
    const keep = f === 0 || f === last || !same(arr[f], arr[f - 1]) || !same(arr[f], arr[f + 1]);
    if (!keep) continue;
    k.push(f === last
      ? { t: f, s: arr[f] }
      : { t: f, s: arr[f], i: { x: Array(dims).fill(1), y: Array(dims).fill(1) }, o: { x: Array(dims).fill(0), y: Array(dims).fill(0) } });
  }
  return { a: 1, k };
}

const stat = k => ({ a: 0, k });

function ks({ o = stat(100), r = stat(0), p = stat([0, 0, 0]), a = stat([0, 0, 0]), s = stat([100, 100, 100]) } = {}) {
  return { o, r, p, a, s };
}

function ellipsePath(cx, cy, rx, ry) {
  return {
    c: true,
    v: [[cx, cy - ry], [cx + rx, cy], [cx, cy + ry], [cx - rx, cy]].map(p => p.map(R)),
    i: [[-K * rx, 0], [0, -K * ry], [K * rx, 0], [0, K * ry]].map(p => p.map(R)),
    o: [[K * rx, 0], [0, K * ry], [-K * rx, 0], [0, -K * ry]].map(p => p.map(R)),
  };
}

const mask = (e, scale = 1) => ({ inv: false, mode: 'a', pt: stat(ellipsePath(e.cx, e.cy, e.rx * scale, e.ry * scale)), o: stat(100), x: stat(0), nm: 'mask' });

const groupTr = (o = stat(100)) => ({ ty: 'tr', p: stat([0, 0]), a: stat([0, 0]), s: stat([100, 100]), r: stat(0), o, sk: stat(0), sa: stat(0), nm: 'tr' });

// radial "sphere" shading anchored to the eye, so lids look like they wrap the eyeball
function sphereFill(nm, e, hex) {
  const stops = sphereStops(hex);
  return {
    ty: 'gf', nm: nm + '-gf', o: stat(100), r: 1, bm: 0, t: 2, h: stat(0), a: stat(0),
    s: stat([R(e.shadeCenter[0]), R(e.shadeCenter[1])]),
    e: stat([R(e.shadeCenter[0] + e.shadeRadius), R(e.shadeCenter[1])]),
    g: { p: stops.length, k: stat(stops.flatMap(([o, c]) => [o, ...hexToRgb01(c)])) },
  };
}

function ellipseGroup(nm, p, s, { fill, stroke, strokeW, strokeOp, groupOp, sphere } = {}) {
  const it = [{ ty: 'el', d: 1, p, s, nm: nm + '-el' }];
  if (stroke) it.push({ ty: 'st', c: stat([...hexToRgb01(stroke), 1]), o: strokeOp || stat(100), w: stat(R(strokeW)), lc: 2, lj: 2, ml: 4, nm: nm + '-st' });
  if (sphere) it.push(sphereFill(nm, sphere.eye, sphere.color));
  else if (fill) it.push({ ty: 'fl', c: stat([...hexToRgb01(fill), 1]), o: stat(100), r: 1, nm: nm + '-fl' });
  it.push(groupTr(groupOp));
  return { ty: 'gr', it, nm, np: it.length - 1 };
}

export function buildLottie(rig, clip, { name, base, eyesAlt, mouthAlt, lash, mouthColor }) {
  const { frames, n, fps } = clip;
  const G = frames.map(f => f.geo);
  const layers = [];
  let ind = 1;
  const BODY = ind++;
  const common = (extra) => ({ ddd: 0, sr: 1, ao: 0, ip: 0, op: n, st: 0, bm: 0, parent: BODY, ...extra });

  const assets = [{ id: 'base', w: rig.W, h: rig.H, u: '', p: base, e: 1 }];
  if (eyesAlt) assets.push({ id: 'eyes', w: rig.W, h: rig.H, u: '', p: eyesAlt, e: 1 });
  if (mouthAlt) assets.push({ id: 'mouth', w: rig.W, h: rig.H, u: '', p: mouthAlt, e: 1 });

  rig.parts.forEach((p, i) => { if (p.dataURL) assets.push({ id: `part${i}`, w: p.w, h: p.h, u: '', p: p.dataURL, e: 1 }); });
  // geo.parts are absolute bone poses in body space, so every part hangs straight from the body
  const partLayer = (p, i) => {
    if (!p.dataURL) return p.hose ? hoseLayer(p, i) : null;
    const img = common({
      ind: ind++, ty: 2, nm: p.name || `part${i}`, refId: `part${i}`,
      ks: ks({
        a: stat([R(p.pivot[0] - p.x), R(p.pivot[1] - p.y), 0]),
        p: prop(G.map(g => [g.parts[i].pos[0], g.parts[i].pos[1], 0])),
        r: prop(G.map(g => g.parts[i].rot)),
        ...(p.hand ? { o: prop(G.map(g => 100 * (1 - (g.hands.find(x => x.i === i)?.vec ?? 0)))) } : {}),
      }),
    });
    // real glove image for fists, crossfading to the drawn glove for open poses (drawn on top)
    if (!p.hand || G.every(g => (g.hands.find(x => x.i === i)?.vec ?? 0) < 0.01)) return img;
    return [handLayer(p, i), img];
  };
  // vector glove: capsules (cuff, palm, fingers, thumb) as stroked two-point paths.
  // Layer order can't change inside a Lottie, so units are stacked as in most frames.
  const handLayer = (p, i) => {
    const H = G.map(g => g.hands.find(x => x.i === i));
    const ref = H[0] && H.filter(h => h.facing > 0).length >= H.length / 2 ? H.find(h => h.facing > 0) : H.find(h => h.facing < 0) || H[0];
    if (!ref) return null;
    const keyFrames = G.map((_, f) => f).filter(f => f % 2 === 0 || f === G.length - 1);
    const tr = { ty: 'tr', p: stat([0, 0]), a: stat([0, 0]), s: stat([100, 100]), r: stat(0), o: stat(100), sk: stat(0), sa: stat(0) };
    const pathK = (name, s, off) => ({
      a: 1,
      k: keyFrames.map((f, n) => {
        const [a, b] = H[f].units.find(un => un.name === name).segs[s];
        const r1 = x => Math.round(x * 10) / 10;   // 0.1 px is plenty and keeps hand-heavy clips small
        const v = [[r1(a[0] - off * 0.707), r1(a[1] - off * 0.707)], [r1(b[0] - off * 0.707), r1(b[1] - off * 0.707)]];
        const sh = [{ c: false, v, i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]] }];
        return n === keyFrames.length - 1 ? { t: f, s: sh } : { t: f, s: sh, i: { x: [1], y: [1] }, o: { x: [0], y: [0] } };
      }),
    });
    const groups = ref.units.slice().reverse().map(un => {
      const [dark, base, ...lit] = handStrokes(p.hand, un.w);
      const st = ([key, w, o]) => ({ ty: 'st', c: stat([...hexToRgb01(p.hand[key] || p.hand.light), 1]), o: stat(R(o * 100)), w: stat(R(w)), lc: 2, lj: 2, ml: 4 });
      const paths = off => un.segs.map((_, s) => ({ ty: 'sh', ks: pathK(un.name, s, off) }));
      const lights = lit.reverse().map(l => ({ ty: 'gr', nm: `${un.name}-${l[0]}`, np: un.segs.length + 1, it: [...paths(l[3]), st(l), tr] }));
      return { ty: 'gr', nm: un.name, np: un.segs.length + 2 + lights.length, it: [...lights, ...paths(0), st(base), st(dark), tr] };
    });
    const op = prop(G.map(g => 100 * (g.hands.find(x => x.i === i)?.vec ?? 0)));
    return common({ ind: ind++, ty: 4, nm: `${p.chain || p.name}-hand`, ks: ks({ o: op }), shapes: groups });
  };
  // hose arm: one quadratic curve shoulder → elbow → wrist, stroked three times for shading
  const hoseLayer = (p, i) => {
    const path = g => {
      const h = g.hoses.find(x => x.i === i), { S, Q, W } = h;
      return { c: false, v: [S, W].map(v => v.map(R)), i: [[0, 0], [2 / 3 * (Q[0] - W[0]), 2 / 3 * (Q[1] - W[1])].map(R)], o: [[2 / 3 * (Q[0] - S[0]), 2 / 3 * (Q[1] - S[1])].map(R), [0, 0]] };
    };
    const k = G.map((g, f) => (f === G.length - 1 ? { t: f, s: [path(g)] } : { t: f, s: [path(g)], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }));
    const strokes = HOSE_STROKES(p.hose).reverse().map(([c, w, o], n) => ({
      ty: 'st', nm: `hose-st${n}`, c: stat([...hexToRgb01(c), 1]), o: stat(R(o * 100)), w: stat(R(w)), lc: 2, lj: 2, ml: 4,
    }));
    const tr = { ty: 'tr', p: stat([0, 0]), a: stat([0, 0]), s: stat([100, 100]), r: stat(0), o: stat(100), sk: stat(0), sa: stat(0) };
    return common({
      ind: ind++, ty: 4, nm: `${p.chain || p.name}-arm`, ks: ks(),
      shapes: [{ ty: 'gr', nm: 'hose', np: strokes.length + 1, it: [{ ty: 'sh', nm: 'curve', ks: { a: 1, k } }, ...strokes, tr] }],
    });
  };
  // Lottie draws earlier layers on top: the hand goes above its arm
  const partOrder = rig.parts.map((_, i) => i).reverse();

  // ---- limbs in front of the body (top-most) ----
  partOrder.forEach(i => { if (rig.parts[i].layer === 'front') { const l = partLayer(rig.parts[i], i); if (l) layers.push(...[l].flat()); } });

  // ---- mouth ----
  if (rig.mouth && mouthAlt) {
    layers.push(common({ ind: ind++, ty: 2, nm: 'mouth-open', refId: 'mouth', hasMask: true, masksProperties: [mask(rig.mouth)], ks: ks({ o: prop(G.map(g => g.mouthAltOp)) }) }));
  } else if (rig.mouth && G.some(g => g.mouth.op > 0)) {
    const sw = Math.max(1.5, 0.1 * rig.mouth.ry);
    layers.push(common({
      ind: ind++, ty: 4, nm: 'mouth', hasMask: true, masksProperties: [mask(rig.mouth)], ks: ks(),
      shapes: [
        ellipseGroup('tongue', prop(G.map(g => g.mouth.tongue)), prop(G.map(g => g.mouth.tongueSize)), { fill: '#db6170', groupOp: prop(G.map(g => g.mouth.op)) }),
        ellipseGroup('inner', prop(G.map(g => g.mouth.inner)), prop(G.map(g => g.mouth.innerSize)), { fill: mouthColor, stroke: lash, strokeW: sw, groupOp: prop(G.map(g => g.mouth.op)) }),
      ],
    }));
  }

  // ---- eyelids ----
  rig.eyes.forEach((e, i) => {
    if (eyesAlt) {
      layers.push(common({ ind: ind++, ty: 2, nm: `eye${i}-closed`, refId: 'eyes', hasMask: true, masksProperties: [mask(e, 1.02)], ks: ks({ o: prop(G.map(g => g.eyesAltOp)) }) }));
      return;
    }
    if (!G.some(g => g.eyes[i].lashOp > 0 || g.eyes[i].upper[1] !== G[0].eyes[i].upper[1])) return;
    layers.push(common({
      ind: ind++, ty: 4, nm: `eye${i}-lids`, hasMask: true, masksProperties: [mask(e, 1.06)], ks: ks(),
      shapes: [
        ellipseGroup('upper', prop(G.map(g => g.eyes[i].upper)), prop(G.map(g => g.eyes[i].upperSize)), {
          sphere: { eye: e, color: e.lid }, stroke: lash, strokeW: Math.max(1.5, 0.12 * e.ry), strokeOp: prop(G.map(g => g.eyes[i].lashOp)),
        }),
        ellipseGroup('lower', prop(G.map(g => g.eyes[i].lower)), prop(G.map(g => g.eyes[i].lowerSize)), { sphere: { eye: e, color: e.lid } }),
      ],
    }));
  });

  // ---- look-around: matte + shifted copy of the image per eye ----
  rig.eyes.forEach((e, i) => {
    const look = G.map(g => g.eyes[i].look);
    if (look.every(v => v[0] === 0 && v[1] === 0)) return;
    if (e.pupil) {
      // pupil-only: matte + copy move together over a redrawn sclera
      const p = e.pupil, pos = prop(look.map(v => [v[0], v[1], 0]));
      layers.push(common({
        ind: ind++, ty: 4, nm: `eye${i}-pupil-matte`, td: 1, ks: ks({ p: pos }),
        shapes: [ellipseGroup('m', stat([R(p.cx), R(p.cy)]), stat([R(p.rx * 2.24), R(p.ry * 2.24)]), { fill: '#ffffff' })],
      }));
      layers.push(common({ ind: ind++, ty: 2, nm: `eye${i}-pupil`, refId: 'base', tt: 1, ks: ks({ p: pos }) }));
      layers.push(common({
        ind: ind++, ty: 4, nm: `eye${i}-sclera`, ks: ks(),
        shapes: [ellipseGroup('sclera', stat([R(e.cx), R(e.cy)]), stat([R(e.rx * 1.6), R(e.ry * 1.6)]), {
          sphere: { eye: e, color: e.sclera }, groupOp: prop(look.map(v => (v[0] || v[1] ? 100 : 0))),
        })],
      }));
      return;
    }
    layers.push(common({
      ind: ind++, ty: 4, nm: `eye${i}-matte`, td: 1, ks: ks(),
      shapes: [ellipseGroup('m', stat([R(e.cx), R(e.cy)]), stat([R(e.rx * 1.56), R(e.ry * 1.56)]), { fill: '#ffffff' })],
    }));
    layers.push(common({ ind: ind++, ty: 2, nm: `eye${i}-look`, refId: 'base', tt: 1, ks: ks({ p: prop(look.map(v => [v[0], v[1], 0])) }) }));
  });

  layers.push(common({ ind: ind++, ty: 2, nm: 'mascot', refId: 'base', ks: ks() }));

  // ---- limbs behind the body ----
  partOrder.forEach(i => { if (rig.parts[i].layer !== 'front') { const l = partLayer(rig.parts[i], i); if (l) layers.push(...[l].flat()); } });

  layers.push({
    ddd: 0, ind: BODY, ty: 3, nm: 'body', sr: 1, ao: 0, ip: 0, op: n, st: 0, bm: 0,
    ks: ks({
      a: stat([R(rig.ax), R(rig.ay), 0]),
      p: prop(G.map(g => [g.px, g.py, 0])),
      r: prop(G.map(g => g.rot)),
      s: prop(G.map(g => [g.sx, g.sy, 100])),
      o: stat(0),
    }),
  });

  return { v: '5.7.4', fr: fps, ip: 0, op: n, w: rig.CW, h: rig.CH, nm: name, ddd: 0, assets, layers, markers: [] };
}
