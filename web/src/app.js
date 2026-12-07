import { MascotRenderer, REST_STATE } from './renderer.js';
import { createAnimator, mergeParams } from '../../core/animator.js';
import { drawDemoMascot } from './demo.js';

const $ = id => document.getElementById(id);
const MAX_SIDE = 1024;

const state = {
  images: { base: null, eyes: null, mouth: null },   // dataURLs
  imgEls: { base: null, eyes: null, mouth: null },
  regions: { eyes: [], mouth: null },
  params: mergeParams(),
  playing: false,
  tool: null,            // 'eye' | 'mouth' | null
  selected: null,        // { type:'eye', i } | { type:'mouth' }
  drag: null,
  mic: null,
  t0: 0,
};

const glCanvas = $('gl'), overlay = $('overlay'), octx = overlay.getContext('2d');
const renderer = new MascotRenderer(glCanvas);
let animator = createAnimator(state.params);

// ---------- image loading ----------
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

function fileToDataURL(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
}

async function normalizeImage(src) {
  const img = await loadImg(src);
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

async function applyImages() {
  const [b, e, m] = await Promise.all(['base', 'eyes', 'mouth'].map(k => state.images[k] ? loadImg(state.images[k]) : null));
  state.imgEls = { base: b, eyes: e, mouth: m };
  renderer.setImages(b, e, m);
  overlay.width = glCanvas.width; overlay.height = glCanvas.height;
  $('drop').hidden = true;
  $('canvasWrap').hidden = false;
  $('clearEyes').hidden = !e;
  $('clearMouth').hidden = !m;
  ['btnPlay', 'btnEye', 'btnMouth', 'btnSprite', 'btnWebm', 'btnSave', 'btnEmbed'].forEach(id => $(id).disabled = false);
  syncRegions();
}

async function setBase(src, regions) {
  state.images = { base: await normalizeImage(src), eyes: null, mouth: null };
  state.regions = regions || { eyes: [], mouth: null };
  state.selected = null;
  await applyImages();
  setPlaying(!!regions);
  hint(regions ? 'Hazır! Bölgeleri düzenlemek için ⏸ Durdur.' : '“＋ Göz” ile her gözün etrafına elips çiz, sonra “＋ Ağız”.');
}

async function setAlt(kind, file) {
  if (!state.images.base) return;
  state.images[kind] = file ? await normalizeImage(await fileToDataURL(file)) : null;
  await applyImages();
}

// ---------- regions ----------
function syncRegions() {
  renderer.setRegions(state.regions);
  renderer.setStyle({ lash: state.params.lash, mouthColor: state.params.mouthColor });
  const sel = state.selected;
  $('selNone').hidden = !!sel;
  $('selEye').hidden = !(sel && sel.type === 'eye');
  $('selMouth').hidden = !(sel && sel.type === 'mouth');
  $('btnDelete').disabled = !sel;
  if (sel && sel.type === 'eye') $('lidColor').value = state.regions.eyes[sel.i].lid || '#e0b090';
  $('mouthColor').value = state.params.mouthColor;
  $('lashColor').value = state.params.lash;
}

function autoLid(e) {
  // sample the skin just above the eye, then left/right as fallback
  const tries = [[e.cx, e.cy - e.ry * 1.35], [e.cx - e.rx * 1.4, e.cy], [e.cx + e.rx * 1.4, e.cy]];
  for (const [u, v] of tries) {
    const c = renderer.sampleColor(u, v, 4);
    if (c) return c;
  }
  return '#e0b090';
}

const pad = () => renderer.pad;
function toUV(ev) {
  const r = overlay.getBoundingClientRect();
  const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
  return [x * (1 + 2 * pad()) - pad(), y * (1 + 2 * pad()) - pad()];
}
function toPx(u, v) {
  const k = 1 + 2 * pad();
  return [((u + pad()) / k) * overlay.width, ((v + pad()) / k) * overlay.height];
}
const regionAt = sel => sel && (sel.type === 'eye' ? state.regions.eyes[sel.i] : state.regions.mouth);

function handlesOf(r) {
  return { e: [r.cx + r.rx, r.cy], w: [r.cx - r.rx, r.cy], s: [r.cx, r.cy + r.ry], n: [r.cx, r.cy - r.ry] };
}

function hitTest(u, v) {
  const sel = state.selected, r = regionAt(sel);
  if (r) {
    const [px, py] = toPx(u, v);
    for (const [k, [hu, hv]] of Object.entries(handlesOf(r))) {
      const [hx, hy] = toPx(hu, hv);
      if (Math.hypot(px - hx, py - hy) < 14 * (overlay.width / overlay.getBoundingClientRect().width)) return { sel, handle: k };
    }
  }
  const all = [...state.regions.eyes.map((r, i) => ({ r, sel: { type: 'eye', i } }))];
  if (state.regions.mouth) all.push({ r: state.regions.mouth, sel: { type: 'mouth' } });
  for (const { r, sel } of all.reverse()) {
    if (((u - r.cx) / r.rx) ** 2 + ((v - r.cy) / r.ry) ** 2 <= 1) return { sel, handle: null };
  }
  return null;
}

overlay.addEventListener('pointerdown', ev => {
  if (!state.images.base) return;
  if (state.playing) setPlaying(false);
  overlay.setPointerCapture(ev.pointerId);
  const [u, v] = toUV(ev);
  if (state.tool) {
    const r = { cx: u, cy: v, rx: 0.001, ry: 0.001 };
    if (state.tool === 'eye') {
      if (state.regions.eyes.length >= 4) { hint('En fazla 4 göz.'); return; }
      state.regions.eyes.push(r);
      state.selected = { type: 'eye', i: state.regions.eyes.length - 1 };
    } else {
      state.regions.mouth = r;
      state.selected = { type: 'mouth' };
    }
    state.drag = { mode: 'create', start: [u, v], r };
  } else {
    const hit = hitTest(u, v);
    state.selected = hit ? hit.sel : null;
    if (hit) {
      const r = regionAt(hit.sel);
      state.drag = hit.handle ? { mode: 'resize', handle: hit.handle, r } : { mode: 'move', off: [u - r.cx, v - r.cy], r };
    }
  }
  syncRegions();
});

overlay.addEventListener('pointermove', ev => {
  const d = state.drag;
  if (!d) {
    if (!state.tool && state.images.base) overlay.style.cursor = hitTest(...toUV(ev)) ? 'move' : 'default';
    return;
  }
  const [u, v] = toUV(ev), r = d.r;
  if (d.mode === 'create') {
    r.cx = (d.start[0] + u) / 2; r.cy = (d.start[1] + v) / 2;
    r.rx = Math.max(0.004, Math.abs(u - d.start[0]) / 2); r.ry = Math.max(0.004, Math.abs(v - d.start[1]) / 2);
  } else if (d.mode === 'move') {
    r.cx = u - d.off[0]; r.cy = v - d.off[1];
  } else {
    if (d.handle === 'e' || d.handle === 'w') r.rx = Math.max(0.004, Math.abs(u - r.cx));
    else r.ry = Math.max(0.004, Math.abs(v - r.cy));
  }
});

overlay.addEventListener('pointerup', () => {
  const d = state.drag;
  state.drag = null;
  if (!d) return;
  if (d.mode === 'create') {
    const sel = state.selected;
    if (d.r.rx < 0.01 || d.r.ry < 0.01) {           // tiny click → drop it
      deleteSelected();
    } else if (sel.type === 'eye') {
      d.r.lid = autoLid(d.r);
    }
    setTool(null);
    const n = state.regions.eyes.length;
    hint(n === 0 ? 'Gözlerin etrafına elips çiz.' : !state.regions.mouth ? `${n} göz tamam. İstersen “＋ Ağız” ekle, sonra ▶ Oynat.` : 'Tamam! ▶ Oynat ile izle.');
  } else if (d.mode !== 'create' && state.selected?.type === 'eye' && d.mode === 'move' && !d.r.lidManual) {
    d.r.lid = autoLid(d.r);
  }
  syncRegions();
});

function deleteSelected() {
  const s = state.selected;
  if (!s) return;
  if (s.type === 'eye') state.regions.eyes.splice(s.i, 1); else state.regions.mouth = null;
  state.selected = null;
  syncRegions();
}

window.addEventListener('keydown', ev => {
  if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.selected && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) deleteSelected();
  if (ev.key === 'Escape') { setTool(null); state.selected = null; syncRegions(); }
  if (ev.key === ' ' && document.activeElement === document.body && state.images.base) { ev.preventDefault(); setPlaying(!state.playing); }
});

function drawOverlay() {
  octx.clearRect(0, 0, overlay.width, overlay.height);
  if (state.playing) return;
  const sx = overlay.width / (1 + 2 * pad()), lw = Math.max(1.5, overlay.width / 400);
  const draw = (r, color, selected) => {
    const [x, y] = toPx(r.cx, r.cy);
    octx.beginPath();
    octx.ellipse(x, y, r.rx * sx, r.ry * overlay.height / (1 + 2 * pad()), 0, 0, Math.PI * 2);
    octx.strokeStyle = color; octx.lineWidth = selected ? lw * 2 : lw;
    octx.setLineDash(selected ? [] : [lw * 4, lw * 3]);
    octx.stroke();
    octx.setLineDash([]);
    if (selected) {
      for (const [hu, hv] of Object.values(handlesOf(r))) {
        const [hx, hy] = toPx(hu, hv), s = lw * 4;
        octx.fillStyle = '#fff'; octx.fillRect(hx - s, hy - s, s * 2, s * 2);
        octx.strokeStyle = color; octx.strokeRect(hx - s, hy - s, s * 2, s * 2);
      }
    }
  };
  state.regions.eyes.forEach((r, i) => draw(r, '#4cc9f0', state.selected?.type === 'eye' && state.selected.i === i));
  if (state.regions.mouth) draw(state.regions.mouth, '#f72585', state.selected?.type === 'mouth');
}

// ---------- playback ----------
function setPlaying(on) {
  state.playing = on;
  if (on) { state.t0 = performance.now(); setTool(null); state.selected = null; syncRegions(); }
  $('btnPlay').textContent = on ? '⏸ Durdur' : '▶ Oynat';
  overlay.classList.toggle('idle', on);
}

function setTool(t) {
  state.tool = t;
  $('btnEye').classList.toggle('active', t === 'eye');
  $('btnMouth').classList.toggle('active', t === 'mouth');
  overlay.style.cursor = t ? 'crosshair' : 'default';
  if (t) hint(t === 'eye' ? 'Bir gözün etrafına sürükleyerek elips çiz (göz kapağının kapatacağı alan).' : 'Ağzın etrafına sürükleyerek elips çiz.');
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!state.images.base) return;
  let s = REST_STATE;
  if (state.playing) s = animator.sample((now - state.t0) / 1000);
  if (state.mic) {
    s = { ...s, talk: state.mic.level };
  }
  renderer.render(s);
  drawOverlay();
}
requestAnimationFrame(frame);

// ---------- animation controls ----------
const ANIMS = [
  { key: 'blink', label: '😑 Göz kırpma', field: 'count', name: 'Adet / döngü', min: 0, max: 6, step: 1 },
  { key: 'look', label: '👀 Bakınma', field: 'amount', name: 'Miktar', min: 0.05, max: 0.5, step: 0.01 },
  { key: 'breath', label: '🫁 Nefes', field: 'amount', name: 'Miktar', min: 0.005, max: 0.08, step: 0.005 },
  { key: 'sway', label: '🌿 Sallanma', field: 'amount', name: 'Miktar', min: 0.005, max: 0.12, step: 0.005 },
  { key: 'bounce', label: '🦘 Zıplama', field: 'amount', name: 'Yükseklik', min: 0.02, max: 0.2, step: 0.01 },
  { key: 'talk', label: '🗣️ Konuşma', field: 'amount', name: 'Ağız açıklığı', min: 0.2, max: 1, step: 0.05 },
];

function rebuild() { animator = createAnimator(state.params); syncRegions(); }

function buildAnimUI() {
  const host = $('anims');
  host.innerHTML = '';
  for (const a of ANIMS) {
    const p = state.params[a.key];
    const el = document.createElement('div');
    el.className = 'anim' + (p.on ? '' : ' off');
    el.innerHTML = `<header><label><input type="checkbox" ${p.on ? 'checked' : ''}/> ${a.label}</label></header>
      <div class="field"><span class="note">${a.name}</span><span class="val"><input type="range" min="${a.min}" max="${a.max}" step="${a.step}" value="${p[a.field]}"/><output></output></span></div>`;
    const cb = el.querySelector('input[type=checkbox]'), rg = el.querySelector('input[type=range]'), out = el.querySelector('output');
    const fmt = () => out.textContent = a.step >= 1 ? rg.value : Math.round((rg.value / a.max) * 100);
    fmt();
    cb.onchange = () => { p.on = cb.checked; el.classList.toggle('off', !p.on); rebuild(); };
    rg.oninput = () => { p[a.field] = +rg.value; fmt(); rebuild(); };
    host.appendChild(el);
  }
  $('loop').value = state.params.loop;
  $('loop').nextElementSibling.textContent = state.params.loop;
}
$('loop').oninput = e => { state.params.loop = +e.target.value; e.target.nextElementSibling.textContent = e.target.value; rebuild(); };
$('btnShuffle').onclick = () => { state.params.seed = Math.floor(Math.random() * 1e6); rebuild(); };

$('lidColor').oninput = e => { const r = regionAt(state.selected); if (r) { r.lid = e.target.value; r.lidManual = true; } };
$('btnPickLid').onclick = () => { const r = regionAt(state.selected); if (r) { r.lid = autoLid(r); r.lidManual = false; syncRegions(); } };
$('mouthColor').oninput = e => { state.params.mouthColor = e.target.value; syncRegions(); };
$('lashColor').oninput = e => { state.params.lash = e.target.value; syncRegions(); };

// ---------- microphone lip-sync ----------
$('btnMic').onclick = async () => {
  if (state.mic) {
    state.mic.stream.getTracks().forEach(t => t.stop());
    state.mic.ctx.close();
    state.mic = null;
    $('btnMic').classList.remove('active');
    return;
  }
  if (!state.regions.mouth) { hint('Önce “＋ Ağız” ile ağız bölgesini işaretle.'); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new AudioContext(), an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    state.mic = { stream, ctx, level: 0 };
    const loop = () => {
      if (!state.mic) return;
      an.getFloatTimeDomainData(buf);
      let sum = 0; for (const x of buf) sum += x * x;
      const target = Math.min(1, Math.max(0, (Math.sqrt(sum / buf.length) - 0.01) * 12));
      state.mic.level += (target - state.mic.level) * (target > state.mic.level ? 0.6 : 0.25);
      requestAnimationFrame(loop);
    };
    loop();
    $('btnMic').classList.add('active');
    if (!state.playing) setPlaying(true);
    hint('Konuş — maskot seninle birlikte konuşacak.');
  } catch (e) { hint('Mikrofon izni alınamadı.'); }
};

// ---------- toolbar / files ----------
$('btnPlay').onclick = () => setPlaying(!state.playing);
$('btnEye').onclick = () => { setPlaying(false); setTool(state.tool === 'eye' ? null : 'eye'); };
$('btnMouth').onclick = () => { setPlaying(false); setTool(state.tool === 'mouth' ? null : 'mouth'); };
$('btnDelete').onclick = deleteSelected;
$('btnDemo').onclick = () => { const d = drawDemoMascot(); setBase(d.dataURL, d.regions); };

const onBase = async e => { const f = e.target.files[0]; if (f) await setBase(await fileToDataURL(f)); e.target.value = ''; };
$('fileBase').onchange = onBase;
$('fileBase2').onchange = onBase;
$('fileEyes').onchange = async e => { await setAlt('eyes', e.target.files[0]); e.target.value = ''; };
$('fileMouth').onchange = async e => { await setAlt('mouth', e.target.files[0]); e.target.value = ''; };
$('clearEyes').onclick = () => setAlt('eyes', null);
$('clearMouth').onclick = () => setAlt('mouth', null);

const stage = $('stage');
stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('dragover'); });
stage.addEventListener('dragleave', () => stage.classList.remove('dragover'));
stage.addEventListener('drop', async e => {
  e.preventDefault(); stage.classList.remove('dragover');
  const f = [...e.dataTransfer.files].find(f => f.type.startsWith('image/'));
  if (f) setBase(await fileToDataURL(f));
});

function hint(t) { $('hint').textContent = t; }
function status(t) { $('status').textContent = t; }

// ---------- export ----------
function download(name, blobOrUrl) {
  const a = document.createElement('a');
  a.href = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  a.download = name;
  a.click();
  if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function projectJSON() {
  const regions = {
    eyes: state.regions.eyes.map(({ cx, cy, rx, ry, lid }) => ({ cx, cy, rx, ry, lid })),
    mouth: state.regions.mouth ? (({ cx, cy, rx, ry }) => ({ cx, cy, rx, ry }))(state.regions.mouth) : null,
  };
  return { app: 'mascOT', version: 1, images: state.images, regions, params: state.params };
}

$('btnSave').onclick = () => download('maskot.json', new Blob([JSON.stringify(projectJSON())], { type: 'application/json' }));

$('fileProject').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const p = JSON.parse(await f.text());
    state.images = p.images;
    state.regions = p.regions;
    state.params = mergeParams(p.params);
    state.selected = null;
    buildAnimUI(); rebuild();
    await applyImages();
    setPlaying(true);
    hint('Proje açıldı.');
  } catch { hint('Proje dosyası okunamadı.'); }
};

$('btnSprite').onclick = async () => {
  const fps = +$('expFps').value, size = +$('expSize').value;
  const n = Math.round(animator.loop * fps);
  const k = size / Math.max(glCanvas.width, glCanvas.height);
  const fw = Math.round(glCanvas.width * k), fh = Math.round(glCanvas.height * k);
  const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
  const sheet = document.createElement('canvas');
  sheet.width = cols * fw; sheet.height = rows * fh;
  const g = sheet.getContext('2d');
  const wasPlaying = state.playing; state.playing = false;
  for (let i = 0; i < n; i++) {
    renderer.render(animator.sample(i / fps));
    g.drawImage(glCanvas, (i % cols) * fw, Math.floor(i / cols) * fh, fw, fh);
  }
  state.playing = wasPlaying;
  const meta = { image: 'maskot-sprite.png', frameWidth: fw, frameHeight: fh, frames: n, columns: cols, rows, fps, loop: true };
  sheet.toBlob(b => download('maskot-sprite.png', b), 'image/png');
  setTimeout(() => download('maskot-sprite.json', new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' })), 300);
  status(`Sprite sheet: ${n} kare, ${fw}×${fh}px, ${cols}×${rows} grid.`);
};

$('btnWebm').onclick = async () => {
  if (!window.MediaRecorder) { status('Bu tarayıcı video kaydını desteklemiyor.'); return; }
  const fps = +$('expFps').value;
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  const stream = glCanvas.captureStream(fps);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6e6 });
  const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.onstop = () => { download('maskot.webm', new Blob(chunks, { type: 'video/webm' })); status('Video hazır (VP9 ile şeffaf arka plan korunur).'); $('btnWebm').disabled = false; };
  setPlaying(true);
  $('btnWebm').disabled = true;
  status(`Kaydediliyor… (${animator.loop}s)`);
  rec.start();
  setTimeout(() => rec.stop(), animator.loop * 1000 + 120);
};

$('btnEmbed').onclick = () => {
  const pre = $('embedCode');
  pre.hidden = false;
  pre.textContent =
`<!-- 1) "Projeyi kaydet" ile maskot.json'u sitene koy
     2) src/player.js, renderer.js, animator.js dosyalarını da koy -->
<script type="module" src="/mascot/player.js"></script>
<mascot-player src="/mascot/maskot.json" style="width:220px"></mascot-player>

<!-- Konuşturmak için (0..1):
document.querySelector('mascot-player').talk = 0.7; -->`;
};

buildAnimUI();
syncRegions();
window.__mascot = { renderer, state, get animator() { return animator; } };
