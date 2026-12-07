// Renders one frame of the rig as SVG (mirrors the Lottie layer stack),
// plus helper overlays (grid, region outlines) for the agent to check its work.
const f = v => Math.round(v * 100) / 100;

export function frameSVG(rig, geo, { base, eyesAlt, mouthAlt, lash, mouthColor, outW, outH, background }) {
  const defs = [], body = [];
  const img = (href, extra = '') => `<image xlink:href="${href}" href="${href}" width="${rig.W}" height="${rig.H}" ${extra}/>`;
  const ell = (cx, cy, rx, ry, attrs) => `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(Math.max(0, rx))}" ry="${f(Math.max(0, ry))}" ${attrs}/>`;

  body.push(img(base));

  rig.eyes.forEach((e, i) => {
    defs.push(`<clipPath id="eye${i}">${ell(e.cx, e.cy, e.rx * 1.06, e.ry * 1.06, '')}</clipPath>`);
    defs.push(`<clipPath id="eyeIn${i}">${ell(e.cx, e.cy, e.rx * 0.78, e.ry * 0.78, '')}</clipPath>`);
    const g = geo.eyes[i];
    if (g.look[0] || g.look[1]) body.push(`<g clip-path="url(#eyeIn${i})">${img(base, `x="${f(g.look[0])}" y="${f(g.look[1])}"`)}</g>`);
  });
  rig.eyes.forEach((e, i) => {
    const g = geo.eyes[i];
    if (eyesAlt) {
      if (geo.eyesAltOp > 0) body.push(`<g clip-path="url(#eye${i})">${img(eyesAlt)}</g>`);
      return;
    }
    const sw = Math.max(1.5, 0.12 * e.ry);
    body.push(`<g clip-path="url(#eye${i})">` +
      ell(g.lower[0], g.lower[1], g.lowerSize[0] / 2, g.lowerSize[1] / 2, `fill="${e.lid}"`) +
      ell(g.upper[0], g.upper[1], g.upperSize[0] / 2, g.upperSize[1] / 2, `fill="${e.lid}" stroke="${lash}" stroke-width="${f(sw)}" stroke-opacity="${f(g.lashOp / 100)}"`) +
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

  const tr = `translate(${f(geo.px)} ${f(geo.py)}) rotate(${f(geo.rot)}) scale(${f(geo.sx / 100)} ${f(geo.sy / 100)}) translate(${f(-rig.ax)} ${f(-rig.ay)})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${outW || rig.CW}" height="${outH || rig.CH}" viewBox="0 0 ${rig.CW} ${rig.CH}">` +
    (background ? `<rect width="${rig.CW}" height="${rig.CH}" fill="${background}"/>` : '') +
    `<defs>${defs.join('')}</defs><g transform="${tr}">${body.join('')}</g></svg>`;
}

/** Image with a labeled 10% grid and optional region ellipses — for locating eyes/mouth. */
export function overlaySVG(img, { eyes = [], mouth = null, outW } = {}) {
  const W = img.width, H = img.height, k = (outW || W) / W, fs = Math.max(10, W * 0.025);
  const lines = [];
  for (let i = 1; i < 10; i++) {
    const x = (W * i) / 10, y = (H * i) / 10;
    lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}"/><line x1="0" y1="${y}" x2="${W}" y2="${y}"/>`);
    lines.push(`<text x="${x + 2}" y="${fs}">${(i / 10).toFixed(1)}</text><text x="2" y="${y - 2}">${(i / 10).toFixed(1)}</text>`);
  }
  const ell = (r, color, label) => `<ellipse cx="${r.cx * W}" cy="${r.cy * H}" rx="${r.rx * W}" ry="${r.ry * H}" fill="none" stroke="${color}" stroke-width="${Math.max(2, W / 250)}"/>` +
    `<text x="${(r.cx + r.rx) * W + 3}" y="${(r.cy - r.ry) * H}" fill="${color}" stroke="none" font-weight="bold">${label}</text>`;
  const regions = eyes.map((e, i) => ell(e, '#00a8e8', 'eye' + i)).join('') + (mouth ? ell(mouth, '#e8007a', 'mouth') : '');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W * k}" height="${H * k}" viewBox="0 0 ${W} ${H}">` +
    `<rect width="${W}" height="${H}" fill="#e9e9ee"/>` +
    `<image xlink:href="${img.dataURL}" href="${img.dataURL}" width="${W}" height="${H}"/>` +
    `<g stroke="rgba(255,0,80,.45)" stroke-width="${Math.max(1, W / 600)}" fill="rgba(200,0,60,.9)" font-family="Arial, sans-serif" font-size="${fs}">${lines.join('')}</g>` +
    `<g font-family="Arial, sans-serif" font-size="${fs * 1.1}">${regions}</g></svg>`;
}
