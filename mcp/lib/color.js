export function hexToRgb01(hex) {
  const h = (hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map(v => Math.round(v * 1000) / 1000);
}

const toHex = rgb => '#' + rgb.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');

/** Multiply brightness (k < 1 darker, k > 1 lighter towards white). */
export function shade(hex, k) {
  const c = hexToRgb01(hex);
  return toHex(k <= 1 ? c.map(v => v * k) : c.map(v => v + (1 - v) * (k - 1)));
}

export function averageHex(list) {
  const cs = list.map(hexToRgb01);
  return toHex([0, 1, 2].map(i => cs.reduce((s, c) => s + c[i], 0) / cs.length));
}

export function hexDistance(a, b) {
  const x = hexToRgb01(a), y = hexToRgb01(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/**
 * Shading stops for a spherical part (eyelid / sclera): [offset, hex] from highlight to rim.
 * The gradient is centered up-left of the part and reaches past its edge.
 */
export function sphereStops(hex, strength = 1) {
  return [[0, shade(hex, 1 + 0.1 * strength)], [0.55, hex], [1, shade(hex, 1 - 0.22 * strength)]];
}
