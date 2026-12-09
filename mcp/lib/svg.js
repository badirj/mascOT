// Renders one frame of the rig as SVG (mirrors the Lottie layer stack),
// plus helper overlays (grid, region outlines) for the agent to check its work.
import { sphereStops } from './color.js';
import { HOSE_STROKES } from '../../core/limbs.js';
import { handStrokes } from '../../core/hands.js';

const f = v => Math.round(v * 100) / 100;

export function frameSVG(rig, geo, { base, eyesAlt, mouthAlt, lash, mouthColor, outW, outH, background }) {
  const defs = [], body = [];
  const img = (href, extra = '') => `<image xlink:href="${href}" href="${href}" width="${rig.W}" height="${rig.H}" ${extra}/>`;
  const ell = (cx, cy, rx, ry, attrs) => `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(Math.max(0, rx))}" ry="${f(Math.max(0, ry))}" ${attrs}/>`;
  const grad = (id, e, hex) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(e.shadeCenter[0])}" cy="${f(e.shadeCenter[1])}" r="${f(e.shadeRadius)}">` +
    sphereStops(hex).map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('') + `</radialGradient>`;

  // geo.parts are absolute bone poses; hose arms are drawn as one shaded tube
  const hoseSvg = i => {
    const h = geo.hoses.find(x => x.i === i), st = rig.parts[i].hose;
    if (!h) return '';
    const d = `M${f(h.S[0])} ${f(h.S[1])} Q${f(h.Q[0])} ${f(h.Q[1])} ${f(h.W[0])} ${f(h.W[1])}`;
    return HOSE_STROKES(st).map(([c, w, o]) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${f(w)}" stroke-opacity="${o}" stroke-linecap="round"/>`).join('');
  };
  const handSvg = i => {
    const h = (geo.hands || []).find(x => x.i === i), hand = rig.parts[i].hand;
    if (!h || h.vec < 0.01) return '';
    return `<g opacity="${f(h.vec)}">` + h.units.map(un => handStrokes(hand, un.w).map(([key, w, o, off]) => {
      const d = un.segs.map(([a, b]) => `M${f(a[0] - off * 0.707)} ${f(a[1] - off * 0.707)}L${f(b[0] - off * 0.707)} ${f(b[1] - off * 0.707)}`).join('');
      return `<path d="${d}" fill="none" stroke="${hand[key]}" stroke-width="${f(w)}" stroke-opacity="${o}" stroke-linecap="round"/>`;
    }).join('')).join('') + '</g>';
  };
  const part = (p, i) => {
    if (!p.dataURL) return hoseSvg(i);
    const g = geo.parts[i], vec = p.hand ? ((geo.hands || []).find(x => x.i === i)?.vec ?? 0) : 0;
    if (vec > 0.99) return handSvg(i);
    return `<g opacity="${f(1 - vec)}" transform="translate(${f(g.pos[0])} ${f(g.pos[1])}) rotate(${f(g.rot)}) translate(${f(-p.pivot[0])} ${f(-p.pivot[1])})">` +
    `<image xlink:href="${p.dataURL}" href="${p.dataURL}" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/></g>` + (p.hand ? handSvg(i) : '');
  };
  rig.parts.forEach((p, i) => { if (p.layer !== 'front') body.push(part(p, i)); });
  body.push(img(base));

  // look-around
  rig.eyes.forEach((e, i) => {
    defs.push(`<clipPath id="eye${i}">${ell(e.cx, e.cy, e.rx * 1.06, e.ry * 1.06, '')}</clipPath>`);
    const g = geo.eyes[i];
    if (e.pupil) {
      defs.push(grad(`scl${i}`, e, e.sclera));
      defs.push(`<clipPath id="pup${i}">${ell(e.pupil.cx, e.pupil.cy, e.pupil.rx * 1.12, e.pupil.ry * 1.12, '')}</clipPath>`);
      if (g.look[0] || g.look[1]) {
        body.push(ell(e.cx, e.cy, e.rx * 0.8, e.ry * 0.8, `fill="url(#scl${i})"`));
        body.push(`<g transform="translate(${f(g.look[0])} ${f(g.look[1])})"><g clip-path="url(#pup${i})">${img(base)}</g></g>`);
      }
    } else {
      defs.push(`<clipPath id="eyeIn${i}">${ell(e.cx, e.cy, e.rx * 0.78, e.ry * 0.78, '')}</clipPath>`);
      if (g.look[0] || g.look[1]) body.push(`<g clip-path="url(#eyeIn${i})">${img(base, `x="${f(g.look[0])}" y="${f(g.look[1])}"`)}</g>`);
    }
  });

  // eyelids
  rig.eyes.forEach((e, i) => {
    const g = geo.eyes[i];
    if (eyesAlt) {
      if (geo.eyesAltOp > 0) body.push(`<g clip-path="url(#eye${i})">${img(eyesAlt)}</g>`);
      return;
    }
    if (g.lashOp <= 0 && g.upper[1] + g.upperSize[1] / 2 < e.cy - e.ry * 1.06) return;
    defs.push(grad(`lid${i}`, e, e.lid));
    const sw = Math.max(1.5, 0.12 * e.ry);
    body.push(`<g clip-path="url(#eye${i})">` +
      ell(g.lower[0], g.lower[1], g.lowerSize[0] / 2, g.lowerSize[1] / 2, `fill="url(#lid${i})"`) +
      ell(g.upper[0], g.upper[1], g.upperSize[0] / 2, g.upperSize[1] / 2, `fill="url(#lid${i})" stroke="${lash}" stroke-width="${f(sw)}" stroke-opacity="${f(g.lashOp / 100)}"`) +
      `</g>`);
  });

  if (rig.mouth) {
    const m = rig.mouth;
    defs.push(`<clipPath id="mouth">${ell(m.cx, m.cy, m.rx, m.ry, '')}</clipPath>`);
    if (mouthAlt) {
      if (geo.mouthAltOp > 0) body.push(`<g clip-path="url(#mouth)" opacity="${f(geo.mouthAltOp / 100)}">${img(mouthAlt)}</g>`);
    } else if (geo.mouth.op > 0) {
      const g = geo.mouth, sw = Math.max(1.5, 0.1 * m.ry);
      body.push(`<g clip-path="url(#mouth)">` +
        ell(g.inner[0], g.inner[1], g.innerSize[0] / 2, g.innerSize[1] / 2, `fill="${mouthColor}" stroke="${lash}" stroke-width="${f(sw)}"`) +
        ell(g.tongue[0], g.tongue[1], g.tongueSize[0] / 2, g.tongueSize[1] / 2, `fill="#db6170"`) +
        `</g>`);
    }
  }

  rig.parts.forEach((p, i) => { if (p.layer === 'front') body.push(part(p, i)); });

  const tr = `translate(${f(geo.px)} ${f(geo.py)}) rotate(${f(geo.rot)}) scale(${f(geo.sx / 100)} ${f(geo.sy / 100)}) translate(${f(-rig.ax)} ${f(-rig.ay)})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${outW || rig.CW}" height="${outH || rig.CH}" viewBox="0 0 ${rig.CW} ${rig.CH}">` +
    (background ? `<rect width="${rig.CW}" height="${rig.CH}" fill="${background}"/>` : '') +
    `<defs>${defs.join('')}</defs><g transform="${tr}">${body.join('')}</g></svg>`;
}

/** Image with a labeled 10% grid and optional region ellipses — for locating eyes/mouth. */
export function overlaySVG(img, { eyes = [], mouth = null, parts = [], outW, crop } = {}) {
  const W = img.width, H = img.height, fs = Math.max(10, W * 0.025);
  const vb = crop ? [crop.x * W, crop.y * H, crop.w * W, crop.h * H] : [0, 0, W, H];
  const k = (outW || vb[2]) / vb[2];
  const step = crop ? 0.02 : 0.1, lines = [], lfs = crop ? fs * crop.w : fs;
  for (let v = step; v < 1 - 1e-9; v += step) {
    const x = W * v, y = H * v, major = Math.abs(v * 10 - Math.round(v * 10)) < 1e-6;
    if (crop && (v < crop.x || v > crop.x + crop.w) && (v < crop.y || v > crop.y + crop.h)) continue;
    lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke-opacity="${major ? 1 : 0.45}"/><line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke-opacity="${major ? 1 : 0.45}"/>`);
    lines.push(`<text x="${x + 2 * (crop ? crop.w : 1)}" y="${vb[1] + lfs}">${v.toFixed(2)}</text><text x="${vb[0] + 2}" y="${y - 2}">${v.toFixed(2)}</text>`);
  }
  const sw = Math.max(1, (crop ? crop.w : 1) * W / 300);
  const ell = (r, color, label) => `<ellipse cx="${r.cx * W}" cy="${r.cy * H}" rx="${r.rx * W}" ry="${r.ry * H}" fill="none" stroke="${color}" stroke-width="${sw * 1.6}"/>` +
    `<text x="${(r.cx + r.rx) * W + 3}" y="${(r.cy - r.ry) * H}" fill="${color}" stroke="none" font-weight="bold">${label}</text>`;
  const partSvg = parts.map(p => {
    const pts = p.polygon.map(([x, y]) => `${x * W},${y * H}`).join(' ');
    const c = p.kind === 'leg' ? '#2bb24c' : '#7a3cff';
    return `<polygon points="${pts}" fill="${c}" fill-opacity=".18" stroke="${c}" stroke-width="${sw * 1.4}"/>` +
      `<circle cx="${p.pivot[0] * W}" cy="${p.pivot[1] * H}" r="${sw * 4}" fill="#fff" stroke="${c}" stroke-width="${sw * 1.4}"/>` +
      (p.joints || []).map(([x, y]) => `<circle cx="${x * W}" cy="${y * H}" r="${sw * 3}" fill="${c}" stroke="#fff" stroke-width="${sw}"/>`).join('') +
      (p.joints?.length ? `<polyline points="${[p.pivot, ...p.joints].map(([x, y]) => `${x * W},${y * H}`).join(' ')}" fill="none" stroke="#fff" stroke-width="${sw}" stroke-dasharray="${sw * 3}"/>` : '') +
      `<text x="${p.pivot[0] * W + sw * 6}" y="${p.pivot[1] * H}" fill="${c}" stroke="none" font-weight="bold">${p.name || p.kind}</text>`;
  }).join('');
  const regions = partSvg + eyes.map((e, i) => ell(e, '#00a8e8', 'eye' + i)).join('') + (mouth ? ell(mouth, '#e8007a', 'mouth') : '');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.round(vb[2] * k)}" height="${Math.round(vb[3] * k)}" viewBox="${vb.join(' ')}">` +
    `<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="#e9e9ee"/>` +
    `<image xlink:href="${img.dataURL}" href="${img.dataURL}" width="${W}" height="${H}"/>` +
    `<g stroke="rgba(255,0,80,.55)" stroke-width="${sw * 0.6}" fill="rgba(200,0,60,.9)" font-family="Arial, sans-serif" font-size="${lfs}">${lines.join('')}</g>` +
    `<g font-family="Arial, sans-serif" font-size="${lfs * 1.1}">${regions}</g></svg>`;
}
