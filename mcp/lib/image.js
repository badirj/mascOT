import sharp from 'sharp';

/** Load an image, downscale to maxSize, return PNG + raw RGBA + opaque bounds. */
export async function loadImage(path, maxSize = 512, size = null) {
  let pipe = sharp(path).rotate();
  pipe = size
    ? pipe.resize(size.width, size.height, { fit: 'fill' })
    : pipe.resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true });
  const { data, info } = await pipe.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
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
  for (const [u, v] of [[e.cx, e.cy - e.ry * 1.35], [e.cx, e.cy - e.ry * 1.7], [e.cx - e.rx * 1.4, e.cy], [e.cx + e.rx * 1.4, e.cy]]) {
    const c = sampleColor(img, u, v);
    if (c) return c;
  }
  return '#e0b090';
}

export async function svgToPng(svg, width, height) {
  let p = sharp(Buffer.from(svg));
  if (width) p = p.resize(width, height, { fit: 'fill' });
  return p.png().toBuffer();
}
