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
