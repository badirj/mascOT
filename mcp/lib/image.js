import sharp from 'sharp';

/** Load an image, downscale to maxSize, return PNG + raw RGBA + opaque bounds. */
export async function loadImage(path, maxSize = 512, size = null) {
  let pipe = sharp(path).rotate();
  pipe = size
    ? pipe.resize(size.width, size.height, { fit: 'fill' })
    : pipe.resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true });
  const { data, info } = await pipe.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (!size) removeFlatBackground({ raw: data, width: info.width, height: info.height });
  const png = await sharp(data, { raw: info }).png({ compressionLevel: 9, palette: false }).toBuffer();
  const img = { width: info.width, height: info.height, raw: data, png, dataURL: 'data:image/png;base64,' + png.toString('base64') };
  img.bounds = computeBounds(img);
  return img;
}

function computeBounds({ raw, width: w, height: h }) {
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (raw[(y * w + x) * 4 + 3] > 20) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return { cx: 0.5, top: 0, bottom: 1, left: 0, right: 1 };
  return { cx: (minX + maxX) / 2 / w, top: minY / h, bottom: Math.min(1, (maxY + 2) / h), left: minX / w, right: maxX / w };
}

/** Average opaque color around (u,v) in normalized coords, or null. */
export function sampleColor(img, u, v, r = 4) {
  const x0 = Math.round(u * img.width), y0 = Math.round(v * img.height);
  let R = 0, G = 0, B = 0, n = 0;
  for (let y = y0 - r; y <= y0 + r; y++) for (let x = x0 - r; x <= x0 + r; x++) {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
    const i = (y * img.width + x) * 4;
    if (img.raw[i + 3] > 128) { R += img.raw[i]; G += img.raw[i + 1]; B += img.raw[i + 2]; n++; }
  }
  if (!n) return null;
  const hx = c => Math.round(c / n).toString(16).padStart(2, '0');
  return '#' + hx(R) + hx(G) + hx(B);
}

/** Skin color for an eye's lid: sample just above the eye, then beside it. */
export function autoLid(img, e) {
  // Skin is usually a mid-tone; skip outlines, glasses frames (dark) and highlights (white).
  const cands = [[e.cx, e.cy - e.ry * 1.35], [e.cx - e.rx * 1.35, e.cy], [e.cx + e.rx * 1.35, e.cy], [e.cx, e.cy - e.ry * 1.7],
    [e.cx - e.rx * 1.25, e.cy + e.ry * 0.6], [e.cx + e.rx * 1.25, e.cy + e.ry * 0.6], [e.cx, e.cy + e.ry * 1.4], [e.cx, e.cy - e.ry * 2.2]];
  let fallback = null;
  for (const [u, v] of cands) {
    const c = sampleColor(img, u, v, 3);
    if (!c) continue;
    fallback ??= c;
    const n = parseInt(c.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255, sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    if (lum > 0.22 && lum < 0.9 && (sat > 0.12 || lum < 0.8)) return c;
  }
  return fallback || '#e0b090';
}

/**
 * Find the pupil/iris (dark blob) and sclera color inside an eye ellipse.
 * Returns { pupil:{cx,cy,rx,ry} normalized, sclera:'#hex' } or null when the eye
 * has no clear light sclera around a dark pupil (e.g. solid black cartoon eyes).
 */
export function analyzeEye(img, e) {
  const { raw, width: w, height: h } = img;
  const x0 = Math.max(0, Math.floor((e.cx - e.rx) * w)), x1 = Math.min(w - 1, Math.ceil((e.cx + e.rx) * w));
  const y0 = Math.max(0, Math.floor((e.cy - e.ry) * h)), y1 = Math.min(h - 1, Math.ceil((e.cy + e.ry) * h));
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, inner = 0;
  const light = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = (x / w - e.cx) / e.rx, dy = (y / h - e.cy) / e.ry, d = Math.hypot(dx, dy);
    if (d > 0.8) continue;
    const i = (y * w + x) * 4;
    if (raw[i + 3] < 128) continue;
    inner++;
    const lum = (0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2]) / 255;
    if (lum < 0.3 && d < 0.75) { n++; sx += dx; sy += dy; sxx += dx * dx; syy += dy * dy; }
    else if (lum > 0.55 && d > 0.3) light.push(i);
  }
  if (!inner || n < inner * 0.06 || n > inner * 0.8 || light.length < inner * 0.12) return null;
  const mx = sx / n, my = sy / n;
  const rx = Math.min(0.75, 2.1 * Math.sqrt(Math.max(1e-4, sxx / n - mx * mx)));
  const ry = Math.min(0.75, 2.1 * Math.sqrt(Math.max(1e-4, syy / n - my * my)));
  // sclera: median-ish of the brighter half of light pixels
  const lums = light.map(i => [raw[i] + raw[i + 1] + raw[i + 2], i]).sort((a, b) => a[0] - b[0]);
  const top = lums.slice(Math.floor(lums.length * 0.4), Math.floor(lums.length * 0.9));
  let R = 0, G = 0, B = 0;
  for (const [, i] of top) { R += raw[i]; G += raw[i + 1]; B += raw[i + 2]; }
  const hx = c => Math.round(c / top.length).toString(16).padStart(2, '0');
  return {
    pupil: { cx: e.cx + mx * e.rx, cy: e.cy + my * e.ry, rx: rx * e.rx, ry: ry * e.ry },
    sclera: '#' + hx(R) + hx(G) + hx(B),
  };
}

function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Cut limbs out of the image. Each part: { name, kind, side, layer, polygon:[[x,y]...], pivot:[x,y] } (normalized).
 * The base image loses those pixels; holes fully enclosed by the body are painted in
 * from their surroundings so nothing shows through when the limb moves.
 * Returns parts with pixel bbox, pivot and PNG.
 */
export async function extractParts(img, parts = []) {
  const { raw, width: w, height: h } = img;
  const removed = new Uint8Array(w * h);
  const out = [];
  for (const p of parts) {
    const poly = p.polygon.map(([x, y]) => [x * w, y * h]);
    const xs = poly.map(q => q[0]), ys = poly.map(q => q[1]);
    const mask = new Uint8Array(w * h);
    let frontier = [];
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(h - 1, Math.ceil(Math.max(...ys))); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(w - 1, Math.ceil(Math.max(...xs))); x++) {
        const q = y * w + x;
        if (raw[q * 4 + 3] === 0 || !inPolygon(x + 0.5, y + 0.5, poly)) continue;
        mask[q] = 1; frontier.push(q);
      }
    // Grow a little past the polygon into pixels of the limb's own color (and soft edge pixels),
    // so slivers hidden under the body edge or outside a rough polygon come along with the limb.
    // Each grown pixel is compared with the polygon pixel it started from (no color drift).
    const steps = p.grow ?? Math.round(0.018 * Math.max(w, h));
    let seeds = frontier.map(q => [q, q]);
    for (let s = 0; s < steps && seeds.length; s++) {
      const next = [];
      for (const [q, src] of seeds) {
        const x = q % w;
        for (const n of [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, q - w, q + w]) {
          if (n < 0 || n >= w * h || mask[n] || removed[n] || raw[n * 4 + 3] === 0) continue;
          const dr = raw[n * 4] - raw[src * 4], dg = raw[n * 4 + 1] - raw[src * 4 + 1], db = raw[n * 4 + 2] - raw[src * 4 + 2];
          if (Math.sqrt(dr * dr + dg * dg + db * db) < 48) { mask[n] = 1; next.push([n, src]); }
        }
      }
      seeds = next;
    }
    // then take the limb's soft anti-aliased rim (semi-transparent pixels touching it)
    for (let s = 0; s < 3; s++) {
      const add = [];
      for (let q = 0; q < w * h; q++) {
        if (mask[q] || removed[q] || raw[q * 4 + 3] === 0 || raw[q * 4 + 3] > 170) continue;
        const x = q % w;
        if ((x > 0 && mask[q - 1]) || (x < w - 1 && mask[q + 1]) || (q >= w && mask[q - w]) || (q < w * (h - 1) && mask[q + w])) add.push(q);
      }
      for (const q of add) mask[q] = 1;
    }
    const { segs, kept, half } = segmentLimb(mask, w, h, p);
    for (const q of kept) mask[q] = 0;
    if (!segs[0].px.length) throw new Error(`Part "${p.name}" has no visible pixels inside its polygon.`);
    const root = out.length;
    // A jointed arm (shoulder, elbow, wrist) becomes a "hose": the upper arm and forearm are
    // redrawn as one smooth shaded tube in the limb's own colors, only the hand stays an image.
    // Rigid cut-out segments look chopped off when the arm swings far from its rest pose.
    const hose = p.kind === 'arm' && segs.length === 3 && p.hose !== false ? tubeStyle(raw, [...segs[0].px, ...segs[1].px], half) : null;
    // The hand keeps its real image for fist-like poses and crossfades to a drawn glove for open
    // poses (open palm, pointing, peace), unless hand: 'image'
    const hand = hose && p.hand !== 'image' ? gloveStyle(raw, w, segs) : null;
    for (let b = 0; b < segs.length; b++) {
      const sg = segs[b];
      if (hose && b < 2) {
        out.push({
          name: `${p.name}.${b}`, chain: p.name, bone: b, bones: 3, parent: b ? root + b - 1 : -1,
          kind: 'arm', side: p.side || (p.pivot[0] < 0.5 ? 'left' : 'right'), layer: p.layer || 'behind',
          x: 0, y: 0, w: 0, h: 0, pivot: sg.pivot, pixels: sg.own, png: null, dataURL: null, ...(b === 0 ? { hose } : {}),
        });
        continue;
      }
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (const q of sg.px) {
        const x = q % w, y = (q / w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0) throw new Error(`Part "${p.name}" bone ${b} is empty: move its joint along the limb.`);
      const pw = x1 - x0 + 1, ph = y1 - y0 + 1, buf = Buffer.alloc(pw * ph * 4);
      for (const q of sg.px) raw.copy(buf, (((q / w) | 0) - y0) * pw * 4 + ((q % w) - x0) * 4, q * 4, q * 4 + 4);
      const png = await sharp(buf, { raw: { width: pw, height: ph, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
      out.push({
        name: segs.length > 1 ? `${p.name}.${b}` : p.name, chain: p.name, bone: b, bones: segs.length, parent: b ? root + b - 1 : -1,
        kind: p.kind || 'other', side: p.side || (p.pivot[0] < 0.5 ? 'left' : 'right'), layer: p.layer || 'behind',
        x: x0, y: y0, w: pw, h: ph, pivot: sg.pivot, pixels: sg.own,
        png, dataURL: 'data:image/png;base64,' + png.toString('base64'), ...(hand && b === 2 ? { hand } : {}),
      });
    }
    // cut the limb out of the body only after every bone copied its pixels (caps overlap)
    for (let q = 0; q < w * h; q++) if (mask[q]) { raw[q * 4 + 3] = 0; removed[q] = 1; }
  }
  removeSlivers(img, removed);
  const filled = inpaintEnclosed(img, removed);
  img.png = await sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
  img.dataURL = 'data:image/png;base64,' + img.png.toString('base64');
  return { parts: out, filled };
}

/** Size, rest direction and colors of the glove (hand bone), for the vector hand. */
function gloveStyle(raw, w, segs) {
  const [S, E, W] = segs.map(s => s.pivot);
  const Q = [2 * E[0] - (S[0] + W[0]) / 2, 2 * E[1] - (S[1] + W[1]) / 2];
  const l = Math.hypot(W[0] - Q[0], W[1] - Q[1]) || 1, u = [(W[0] - Q[0]) / l, (W[1] - Q[1]) / l];
  const st = tubeStyle(raw, segs[2].px, 0);
  const ref = parseInt(st.color.slice(1), 16), rc = [ref >> 16 & 255, ref >> 8 & 255, ref & 255];
  const ys = [], xs = [];
  for (const q of segs[2].px) {
    if (raw[q * 4 + 3] < 128 || Math.hypot(raw[q * 4] - rc[0], raw[q * 4 + 1] - rc[1], raw[q * 4 + 2] - rc[2]) > 90) continue;
    const dx = q % w + 0.5 - W[0], dy = ((q / w) | 0) + 0.5 - W[1];
    ys.push(dx * u[0] + dy * u[1]); xs.push(dx * u[1] - dy * u[0]);
  }
  const pct = (a, f) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(f * b.length))]; };
  const len = Math.max(4, pct(ys, 0.98));
  const far = xs.filter((_, k) => ys[k] > 0.3 * len);
  const width = Math.max(3, pct(far, 0.97) - pct(far, 0.03));
  const r = v => Math.round(v * 100) / 100;
  const lt = parseInt(st.light.slice(1), 16), spec = '#' + [lt >> 16 & 255, lt >> 8 & 255, lt & 255].map(v => Math.round(v + (255 - v) * 0.55).toString(16).padStart(2, '0')).join('');
  return { len: r(len), width: r(width), u0: u.map(v => Math.round(v * 1e4) / 1e4), dark: st.dark, color: st.color, light: st.light, spec };
}

/** Colors and width of a limb tube, for redrawing it as a shaded stroke. */
function tubeStyle(raw, px, half) {
  const lum = q => 0.299 * raw[q * 4] + 0.587 * raw[q * 4 + 1] + 0.114 * raw[q * 4 + 2];
  let solid = px.filter(q => raw[q * 4 + 3] > 200).sort((a, b) => lum(a) - lum(b));
  // keep only the tube's own color family (caps may hold cuff / body pixels)
  const m = solid[solid.length >> 1], dist = q => Math.hypot(raw[q * 4] - raw[m * 4], raw[q * 4 + 1] - raw[m * 4 + 1], raw[q * 4 + 2] - raw[m * 4 + 2]);
  const own = solid.filter(q => dist(q) < 70);
  if (own.length > 20) solid = own;
  const pick = f => { const q = solid[Math.min(solid.length - 1, Math.floor(f * solid.length))]; return '#' + [0, 1, 2].map(k => raw[q * 4 + k].toString(16).padStart(2, '0')).join(''); };
  return { width: Math.round(half * 2 * 100) / 100, dark: pick(0.06), color: pick(0.5), light: pick(0.97) };
}

/**
 * Split a limb mask into bones at its joints (elbow, wrist / knee, ankle).
 * Each joint is re-centered across the limb; the cut runs perpendicular to the bone
 * and both bones get a round cap of the limb's own pixels there, so the joint stays
 * closed at any bend (classic cut-out puppet joint).
 */
function segmentLimb(mask, w, h, p) {
  let pivot = [p.pivot[0] * w, p.pivot[1] * h];
  let pts = [];
  for (let q = 0; q < w * h; q++) if (mask[q]) pts.push(q);
  const J = (p.joints || []).map(([x, y]) => [x * w, y * h]);
  const at = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return xi >= 0 && yi >= 0 && xi < w && yi < h && mask[yi * w + xi]; };
  const norm = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  const across = (j, u) => {
    const reach = sgn => { let d = 0, miss = 0, last = 0; while (d < Math.max(w, h) && miss < 3) { d += 0.5; if (at(j[0] + u[0] * d * sgn, j[1] + u[1] * d * sgn)) { last = d; miss = 0; } else miss++; } return last; };
    const a = reach(1), b = reach(-1);
    return { c: [j[0] + u[0] * (a - b) / 2, j[1] + u[1] * (a - b) / 2], half: (a + b) / 2 };
  };
  // Round the root end: the part of the limb hidden behind the body at rest (past the
  // pivot) would swing out as a square stub, so it stays in the body image instead.
  const kept = [];
  {
    let dir;
    if (J.length) dir = norm([J[0][0] - pivot[0], J[0][1] - pivot[1]]);
    else { let sx = 0, sy = 0; for (const q of pts) { sx += q % w; sy += (q / w) | 0; } dir = norm([sx / pts.length - pivot[0], sy / pts.length - pivot[1]]); }
    const x = across(pivot, [-dir[1], dir[0]]);
    if (x.half > 1) {
      pivot = x.c.map(v => Math.round(v * 100) / 100);
      const r = x.half;
      pts = pts.filter(q => {
        const px = q % w + 0.5 - pivot[0], py = ((q / w) | 0) + 0.5 - pivot[1];
        if (px * dir[0] + py * dir[1] >= 0 || px * px + py * py <= r * r) return true;
        kept.push(q); return false;
      });
    }
  }
  if (!J.length) return { segs: [{ px: pts, own: pts.length, pivot }], kept };
  const chain = [pivot, ...J];
  const joints = J.map((j, k) => {
    const din = [j[0] - chain[k][0], j[1] - chain[k][1]];
    const dout = k + 1 < J.length ? [J[k + 1][0] - j[0], J[k + 1][1] - j[1]] : din;
    const a1 = norm(din), a2 = norm(dout), n = norm([a1[0] + a2[0], a1[1] + a2[1]]), u = [-n[1], n[0]];
    const { c, half } = across(j, u);
    const len = Math.min(Math.hypot(...din), Math.hypot(...dout));
    return { c, n, half, r: Math.max(1.5, Math.min(half, 0.45 * len)) };
  });
  const segs = chain.map((_, b) => ({ px: [], own: 0, pivot: b ? joints[b - 1].c.map(v => Math.round(v * 100) / 100) : pivot }));
  for (const q of pts) {
    const x = q % w + 0.5, y = ((q / w) | 0) + 0.5;
    let b = 0;
    while (b < joints.length && (x - joints[b].c[0]) * joints[b].n[0] + (y - joints[b].c[1]) * joints[b].n[1] > 0) b++;
    segs[b].px.push(q); segs[b].own++;
    // caps: pixels near a joint belong to both bones that meet there
    for (let k = 0; k < joints.length; k++) {
      const jt = joints[k];
      if (Math.hypot(x - jt.c[0], y - jt.c[1]) > jt.r) continue;
      const other = b === k ? k + 1 : b === k + 1 ? k : -1;
      if (other >= 0) segs[other].px.push(q);
    }
  }
  return { segs, kept, half: joints[0].half };
}

/** Drop hairline leftovers (1–2 px wide edges of a cut limb) near the cut. */
function removeSlivers(img, removed) {
  const { raw, width: w, height: h } = img, R = 3, near = new Uint8Array(w * h);
  for (let q = 0; q < w * h; q++) if (removed[q]) {
    const x = q % w, y = (q / w) | 0;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) near[yy * w + xx] = 1;
    }
  }
  const drop = [];
  for (let q = 0; q < w * h; q++) {
    if (!near[q] || removed[q] || raw[q * 4 + 3] < 20) continue;
    const x = q % w, y = (q / w) | 0;
    let n = 0, tot = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      tot++; if (raw[(yy * w + xx) * 4 + 3] >= 20) n++;
    }
    if (n < tot * 0.3) drop.push(q);
  }
  for (const q of drop) { raw[q * 4 + 3] = 0; removed[q] = 1; }
  return drop.length;
}

/** Fill removed pixels that are enclosed by the body (not connected to the outside) by growing inward. */
function inpaintEnclosed(img, removed) {
  const { raw, width: w, height: h } = img;
  const outside = new Uint8Array(w * h), stack = [];
  const open = p => raw[p * 4 + 3] < 20;
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop();
    if (outside[p] || !open(p)) continue;
    outside[p] = 1;
    const x = p % w;
    if (x > 0) stack.push(p - 1); if (x < w - 1) stack.push(p + 1);
    if (p >= w) stack.push(p - w); if (p < w * (h - 1)) stack.push(p + w);
  }
  let hole = [];
  for (let p = 0; p < w * h; p++) if (removed[p] && !outside[p]) hole.push(p);
  const total = hole.length;
  const isHole = new Uint8Array(w * h);
  for (const p of hole) isHole[p] = 1;
  while (hole.length) {
    const next = [], fills = [];
    for (const p of hole) {
      const x = p % w; let r = 0, g = 0, b = 0, n = 0;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q < 0 || q >= w * h || isHole[q] || raw[q * 4 + 3] < 128) continue;
        r += raw[q * 4]; g += raw[q * 4 + 1]; b += raw[q * 4 + 2]; n++;
      }
      if (n) fills.push([p, r / n, g / n, b / n]); else next.push(p);
    }
    if (!fills.length) break;
    for (const [p, r, g, b] of fills) { raw[p * 4] = r; raw[p * 4 + 1] = g; raw[p * 4 + 2] = b; raw[p * 4 + 3] = 255; isHole[p] = 0; }
    hole = next;
  }
  return total;
}

/** Make a flat background transparent (flood fill from the borders). No-op if the image already has transparency. */
export function removeFlatBackground(img, tolerance = 28) {
  const { raw, width: w, height: h } = img;
  let transparentEdge = 0;
  for (let x = 0; x < w; x++) if (raw[x * 4 + 3] < 20) transparentEdge++;
  if (transparentEdge > w * 0.5) return false;
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => (y * w + x) * 4);
  const ref = corners.map(i => [raw[i], raw[i + 1], raw[i + 2]]);
  const near = (i, c) => Math.abs(raw[i] - c[0]) + Math.abs(raw[i + 1] - c[1]) + Math.abs(raw[i + 2] - c[2]) < tolerance * 3;
  if (!corners.every((i, k) => near(i, ref[0]))) return false;   // corners disagree: not a flat background
  const seen = new Uint8Array(w * h), stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop();
    if (seen[p] || !near(p * 4, ref[0])) continue;
    seen[p] = 1;
    raw[p * 4 + 3] = 0;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) stack.push(p - 1); if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w); if (y < h - 1) stack.push(p + w);
  }
  // soften the cut edge by one pixel
  for (let p = 0; p < w * h; p++) {
    if (seen[p]) continue;
    const x = p % w, y = (p / w) | 0;
    if ((x > 0 && seen[p - 1]) || (x < w - 1 && seen[p + 1]) || (y > 0 && seen[p - w]) || (y < h - 1 && seen[p + w])) raw[p * 4 + 3] = Math.min(raw[p * 4 + 3], 140);
  }
  return true;
}

export async function svgToPng(svg, width, height) {
  let p = sharp(Buffer.from(svg));
  if (width) p = p.resize(width, height, { fit: 'fill' });
  return p.png().toBuffer();
}
