// WebGL renderer: draws a single mascot image on a deformable mesh and
// applies blink / look / talk effects inside the marked eye & mouth regions.
// All region coordinates are normalized image UVs (0..1, y down).

const VERT = `
attribute vec2 a_uv;
uniform vec2 u_anchor;     // x = body center x, y = feet line (uv)
uniform float u_top;       // top of opaque content (uv)
uniform float u_pad;
uniform float u_breath;    // vertical stretch amount
uniform float u_sway;      // horizontal lean at the top
uniform float u_squash;    // + squash / - stretch
uniform float u_jump;      // lift (uv units)
varying vec2 v_uv;
void main() {
  vec2 p = a_uv;
  float H = u_anchor.y;
  float span = max(H - u_top, 0.01);
  float h = clamp((H - p.y) / span, 0.0, 1.2);   // 0 at feet, 1 at top
  float ax = u_anchor.x;

  // breathing: grow upward, slightly narrower
  p.y = H - (H - p.y) * (1.0 + u_breath * h);
  p.x = ax + (p.x - ax) * (1.0 - u_breath * 0.45 * h);

  // squash & stretch around the feet
  p.y = H - (H - p.y) * (1.0 - u_squash);
  p.x = ax + (p.x - ax) * (1.0 + u_squash * 0.6);

  // sway: lean grows with height (feet stay planted)
  p.x += u_sway * h * h * span;

  p.y -= u_jump;

  v_uv = a_uv;
  vec2 c = (p + u_pad) / (1.0 + 2.0 * u_pad);
  gl_Position = vec4(c.x * 2.0 - 1.0, 1.0 - c.y * 2.0, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform sampler2D u_texEyes;
uniform sampler2D u_texMouth;
uniform float u_hasEyesTex;
uniform float u_hasMouthTex;
uniform int u_eyeCount;
uniform vec4 u_eye[4];
uniform vec3 u_lid[4];
uniform vec3 u_lash;
uniform float u_blink;
uniform vec2 u_look;
uniform vec4 u_mouth;
uniform float u_hasMouth;
uniform float u_talk;
uniform vec3 u_mouthColor;

void main() {
  vec2 uv = v_uv;
  vec4 col = texture2D(u_tex, uv);

  for (int i = 0; i < 4; i++) {
    if (i >= u_eyeCount) break;
    vec4 e = u_eye[i];
    vec2 d = (uv - e.xy) / e.zw;
    float r = length(d);
    if (r < 1.0) {
      float edge = 1.0 - smoothstep(0.94, 1.0, r);

      // look around: shift the eye's inner content, keep the outline
      if (dot(u_look, u_look) > 0.00001) {
        vec2 q = d - u_look;
        float lq = length(q);
        if (lq > 0.78) q *= 0.78 / lq;
        vec4 sh = texture2D(u_tex, e.xy + q * e.zw);
        float w = 1.0 - smoothstep(0.68, 0.9, r);
        col = mix(col, sh, w);
      }

      // blink: upper lid sweeps down, lower lid comes up a little
      if (u_blink > 0.001) {
        float s = sqrt(max(1.0 - d.x * d.x, 0.0));
        float m = 0.3 * s;
        float up = mix(-s - 0.06, m, u_blink);
        float lo = mix(s + 0.06, m, u_blink);
        float aa = 0.06;
        float cov = max(1.0 - smoothstep(up - aa, up + aa, d.y),
                        smoothstep(lo - aa, lo + aa, d.y));
        vec3 lidc = u_hasEyesTex > 0.5 ? texture2D(u_texEyes, uv).rgb : u_lid[i];
        col.rgb = mix(col.rgb, lidc, cov * edge);
        if (u_hasEyesTex < 0.5) {
          float th = 0.07 + 0.06 * u_blink;
          float lash = (1.0 - smoothstep(th * 0.5, th, abs(d.y - up)))
                     * smoothstep(0.15, 0.5, u_blink)
                     * smoothstep(0.0, 0.35, s);
          col.rgb = mix(col.rgb, u_lash, lash * edge);
        }
      }
    }
  }

  if (u_hasMouth > 0.5 && u_talk > 0.01) {
    vec2 d = (uv - u_mouth.xy) / u_mouth.zw;
    if (u_hasMouthTex > 0.5) {
      float rr = length(vec2(d.x, d.y / max(u_talk, 0.05)));
      float mk = 1.0 - smoothstep(0.85, 1.0, rr);
      vec4 alt = texture2D(u_texMouth, uv);
      col.rgb = mix(col.rgb, alt.rgb, mk);
    } else {
      float oy = 0.85 * u_talk;
      float ny = d.y / max(oy, 0.03);
      float rr = length(vec2(d.x / 0.8, ny));
      float mk = 1.0 - smoothstep(0.82, 1.0, rr);
      vec3 inner = u_mouthColor;
      float tongue = smoothstep(0.1, 0.65, ny) * (1.0 - smoothstep(0.45, 0.85, abs(d.x / 0.8)));
      inner = mix(inner, vec3(0.86, 0.38, 0.42), tongue * 0.85);
      inner = mix(inner, u_lash, smoothstep(0.72, 0.9, rr) * 0.85);
      col.rgb = mix(col.rgb, inner, mk);
      col.a = max(col.a, mk);
    }
  }

  gl_FragColor = vec4(col.rgb * col.a, col.a);
}`;

export function hexToRgb(hex) {
  const h = (hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const REST_STATE = { blink: 0, look: [0, 0], breath: 0, sway: 0, squash: 0, jump: 0, talk: 0 };

export class MascotRenderer {
  constructor(canvas, { pad = 0.12 } = {}) {
    this.canvas = canvas;
    this.pad = pad;
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, alpha: true, antialias: true });
    if (!gl) throw new Error('WebGL desteklenmiyor');
    this.gl = gl;
    this.prog = this._program(VERT, FRAG);
    gl.useProgram(this.prog);
    this.loc = {};
    const n = gl.getProgramParameter(this.prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(this.prog, i).name.replace('[0]', '');
      this.loc[name] = gl.getUniformLocation(this.prog, name);
    }
    this._buildMesh(48);
    this.tex = { base: this._emptyTex(), eyes: this._emptyTex(), mouth: this._emptyTex() };
    this.has = { eyes: false, mouth: false };
    this.regions = { eyes: [], mouth: null };
    this.style = { lash: '#2a1a1a', mouthColor: '#3b0d14' };
    this.bounds = { cx: 0.5, top: 0, bottom: 1 };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  _shader(type, src) {
    const gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  _program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    gl.attachShader(p, this._shader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, this._shader(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  _buildMesh(n) {
    const gl = this.gl, verts = [], idx = [];
    for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) verts.push(x / n, y / n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const a = y * (n + 1) + x, b = a + 1, c = a + n + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(this.prog, 'a_uv');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    this.indexCount = idx.length;
  }

  _emptyTex() {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    this._texParams();
    return t;
  }

  _texParams() {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  _upload(tex, source, w, h) {
    // Alt images are stretched to the base image size so they line up.
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(source, 0, 0, w, h);
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    this._texParams();
    return c;
  }

  /** base is required; eyes / mouth are optional alternate images (same framing). */
  setImages(base, eyes, mouth) {
    const w = base.naturalWidth || base.width, h = base.naturalHeight || base.height;
    this.width = w; this.height = h;
    this.canvas.width = Math.round(w * (1 + 2 * this.pad));
    this.canvas.height = Math.round(h * (1 + 2 * this.pad));
    const c = this._upload(this.tex.base, base, w, h);
    this.baseCanvas = c;
    this.bounds = computeBounds(c);
    if (eyes) this._upload(this.tex.eyes, eyes, w, h);
    if (mouth) this._upload(this.tex.mouth, mouth, w, h);
    this.has = { eyes: !!eyes, mouth: !!mouth };
  }

  setRegions(regions) { this.regions = regions; }
  setStyle(style) { Object.assign(this.style, style); }

  render(s = REST_STATE) {
    const gl = this.gl, L = this.loc;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.width) return;
    gl.useProgram(this.prog);

    gl.uniform2f(L.u_anchor, this.bounds.cx, this.bounds.bottom);
    gl.uniform1f(L.u_top, this.bounds.top);
    gl.uniform1f(L.u_pad, this.pad);
    gl.uniform1f(L.u_breath, s.breath || 0);
    gl.uniform1f(L.u_sway, s.sway || 0);
    gl.uniform1f(L.u_squash, s.squash || 0);
    gl.uniform1f(L.u_jump, s.jump || 0);

    const eyes = (this.regions.eyes || []).slice(0, 4);
    const eyeArr = new Float32Array(16), lidArr = new Float32Array(12);
    eyes.forEach((e, i) => {
      eyeArr.set([e.cx, e.cy, Math.max(e.rx, 1e-4), Math.max(e.ry, 1e-4)], i * 4);
      lidArr.set(hexToRgb(e.lid || '#e0b090'), i * 3);
    });
    gl.uniform1i(L.u_eyeCount, eyes.length);
    gl.uniform4fv(L.u_eye, eyeArr);
    gl.uniform3fv(L.u_lid, lidArr);
    gl.uniform3fv(L.u_lash, hexToRgb(this.style.lash));
    gl.uniform1f(L.u_blink, s.blink || 0);
    gl.uniform2f(L.u_look, (s.look || [0, 0])[0], (s.look || [0, 0])[1]);

    const m = this.regions.mouth;
    gl.uniform1f(L.u_hasMouth, m ? 1 : 0);
    gl.uniform4f(L.u_mouth, m ? m.cx : 0, m ? m.cy : 0, m ? Math.max(m.rx, 1e-4) : 1, m ? Math.max(m.ry, 1e-4) : 1);
    gl.uniform1f(L.u_talk, s.talk || 0);
    gl.uniform3fv(L.u_mouthColor, hexToRgb(this.style.mouthColor));

    gl.uniform1f(L.u_hasEyesTex, this.has.eyes ? 1 : 0);
    gl.uniform1f(L.u_hasMouthTex, this.has.mouth ? 1 : 0);
    [['base', 'u_tex'], ['eyes', 'u_texEyes'], ['mouth', 'u_texMouth']].forEach(([k, u], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.tex[k]);
      gl.uniform1i(L[u], i);
    });
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
  }

  /** Average color of the base image in a small patch (uv coords). */
  sampleColor(u, v, radiusPx = 3) {
    const c = this.baseCanvas;
    if (!c) return null;
    const x = Math.round(u * c.width), y = Math.round(v * c.height);
    const x0 = Math.max(0, x - radiusPx), y0 = Math.max(0, y - radiusPx);
    const w = Math.min(c.width - x0, radiusPx * 2 + 1), h = Math.min(c.height - y0, radiusPx * 2 + 1);
    if (w <= 0 || h <= 0) return null;
    const d = c.getContext('2d').getImageData(x0, y0, w, h).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    if (!n) return null;
    const hx = v => Math.round(v / n).toString(16).padStart(2, '0');
    return '#' + hx(r) + hx(g) + hx(b);
  }
}

function computeBounds(c) {
  const { width: w, height: h } = c;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (d[(y * w + x) * 4 + 3] > 20) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return { cx: 0.5, top: 0, bottom: 1 };
  return { cx: (minX + maxX) / 2 / w, top: minY / h, bottom: Math.min(1, (maxY + 2) / h) };
}
