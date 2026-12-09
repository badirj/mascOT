import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { loadImage, autoLid, analyzeEye, svgToPng, extractParts } from './image.js';
import { averageHex, hexDistance } from './color.js';
import { buildRig, bakeClip, clipParams, frameGeometry } from './rig.js';
import { mergeParams } from '../../core/animator.js';
import { buildLottie } from './lottie.js';
import { frameSVG, overlaySVG } from './svg.js';

export async function inspect(imagePath, previewWidth = 640) {
  const img = await loadImage(imagePath, 1024);
  const png = await svgToPng(overlaySVG(img, { outW: Math.min(previewWidth, img.width * 2) }));
  return { img, png };
}

export async function previewRegions(imagePath, regions, previewWidth = 640) {
  const img = await loadImage(imagePath, 1024);
  const png = await svgToPng(overlaySVG(img, { ...regions, outW: Math.min(previewWidth, img.width * 2) }));
  const crop = regionsCrop(regions);
  const zoom = crop ? await svgToPng(overlaySVG(img, { ...regions, crop, outW: 720 })) : null;
  const eyes = prepareEyes(img, regions.eyes);
  return { png, zoom, eyes: eyes.map(e => ({ lid: e.lid, pupil_found: !!e.pupil, sclera: e.sclera })) };
}

/** Lid colors (auto, unified when similar), pupil + sclera detection. */
export function prepareEyes(base, eyes = [], lookMode = 'auto') {
  const out = eyes.slice(0, 4).map(e => {
    const a = lookMode === 'whole' ? null : analyzeEye(base, e);
    return { ...e, lid: e.lid_color || autoLid(base, e), pupil: a?.pupil || null, sclera: a?.sclera || null, lidAuto: !e.lid_color };
  });
  const auto = out.filter(e => e.lidAuto);
  if (auto.length > 1 && auto.every(e => hexDistance(e.lid, auto[0].lid) < 0.18)) {
    const avg = averageHex(auto.map(e => e.lid));
    auto.forEach(e => (e.lid = avg));
  }
  return out;
}

/** Zoomed crop (normalized) around all regions, with some margin. */
function regionsCrop(regions) {
  const all = [...(regions.eyes || []), ...(regions.mouth ? [regions.mouth] : [])];
  if (!all.length) return null;
  let x0 = Math.min(...all.map(r => r.cx - r.rx)), x1 = Math.max(...all.map(r => r.cx + r.rx));
  let y0 = Math.min(...all.map(r => r.cy - r.ry)), y1 = Math.max(...all.map(r => r.cy + r.ry));
  const m = Math.max(x1 - x0, y1 - y0) * 0.25;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(1, x1 + m); y1 = Math.min(1, y1 + m);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const PRESETS_ACTION = { wave: 'wave', cheer: 'cheer', run: 'run', walk: 'walk', dance: 'dance' };

/** Overlay of part polygons + pivots, and test renders: cut base, rest, cheer, run. */
export async function previewParts(imagePath, parts, eyes = [], mouth = null) {
  const img = await loadImage(imagePath, 768);
  const overlay = await svgToPng(overlaySVG(img, { eyes, mouth, parts, outW: 640 }));
  const cutImg = await loadImage(imagePath, 768);
  const cut = await extractParts(cutImg, parts);
  const rig = buildRig(cutImg, { eyes: prepareEyes(cutImg, eyes), mouth, parts: cut.parts });
  const media = { base: cutImg.dataURL, lash: '#2a1a1a', mouthColor: '#3b0d14' };
  const cell = 300, k = cell / Math.max(rig.CW, rig.CH), cw = Math.round(rig.CW * k), ch = Math.round(rig.CH * k);
  const rest = { blink: 0, look: [0, 0], talk: 0 };
  const poses = [
    // base with the limbs removed (check for leftovers / holes)
    { geo: frameGeometry({ ...rig, parts: [] }, { ...rest }), noParts: true },
    { geo: frameGeometry(rig, { ...rest, action: 'none', t: 0 }) },
    { geo: frameGeometry(rig, { ...rest, action: 'cheer', t: 0.125, loop: 2 }) },
    { geo: frameGeometry(rig, { ...rest, action: 'run', t: 0.1, loop: 2 }) },
  ];
  const tiles = [];
  for (let i = 0; i < poses.length; i++) {
    const r = poses[i].noParts ? { ...rig, parts: [] } : rig;
    tiles.push({ input: await svgToPng(frameSVG(r, poses[i].geo, { ...media, outW: cw, outH: ch, background: i ? '#f2f2f5' : '#dfe8f0' })), left: i * (cw + 6), top: 0 });
  }
  const sheet = await sharp({ create: { width: 4 * (cw + 6), height: ch, channels: 4, background: '#ffffff' } }).composite(tiles).png().toBuffer();
  return { overlay, sheet, parts: cut.parts.map(p => ({ name: p.name, kind: p.kind, side: p.side, layer: p.layer, bone: p.bone, pivot: p.pivot.map(Math.round), pixels: p.pixels })), filled: cut.filled };
}

const slug = s => String(s || 'clip').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'clip';

/**
 * opts: { image_path, eyes, mouth, eyes_closed_image, mouth_open_image, clips, output_dir,
 *         formats, fps, max_size, sprite_frame_size, lash_color, mouth_color, name }
 */
export async function animate(opts) {
  const fps = opts.fps || 24;
  const base = await loadImage(opts.image_path, opts.max_size || 512);
  const size = { width: base.width, height: base.height };
  const cut = opts.parts?.length ? await extractParts(base, opts.parts) : { parts: [] };
  const eyesAlt = opts.eyes_closed_image ? await loadImage(opts.eyes_closed_image, 0, size) : null;
  const mouthAlt = opts.mouth_open_image ? await loadImage(opts.mouth_open_image, 0, size) : null;

  const regions = { eyes: prepareEyes(base, opts.eyes, opts.look_mode), mouth: opts.mouth || null, parts: cut.parts };
  const lash = opts.lash_color || '#2a1a1a', mouthColor = opts.mouth_color || '#3b0d14';
  const rig = buildRig(base, regions, { alt: { eyes: !!eyesAlt, mouth: !!mouthAlt } });
  const formats = new Set(opts.formats || ['lottie', 'mascot', 'html']);
  const clips = opts.clips?.length ? opts.clips : [{ name: 'idle', preset: 'idle' }];
  const outDir = path.resolve(opts.output_dir);
  await fs.mkdir(outDir, { recursive: true });
  const prefix = slug(opts.name || 'mascot');
  const media = { base: base.dataURL, eyesAlt: eyesAlt?.dataURL, mouthAlt: mouthAlt?.dataURL, lash, mouthColor };

  let runtimeFile = null;
  if (formats.has('mascot')) {
    runtimeFile = path.join(outDir, `${prefix}.mascot.json`);
    await fs.writeFile(runtimeFile, JSON.stringify(runtimeDoc(prefix, rig, base, eyesAlt, mouthAlt, { lash, mouthColor })));
  }

  const results = [], sheetRows = [];
  for (const c of clips) {
    const limbAction = c.action || PRESETS_ACTION[c.preset];
    if (limbAction && limbAction !== 'idle' && !cut.parts.some(p => p.kind === 'arm' || p.kind === 'leg')) {
      throw new Error(`Clip "${c.name}" (${limbAction}) needs arm/leg parts. Define them with mascot_preview_parts first.`);
    }
    if ((c.preset === 'talking' || c.animations?.includes('talk')) && !regions.mouth) {
      throw new Error(`Clip "${c.name}" needs talking but no mouth region was given.`);
    }
    const params = clipParams(c, { lash, mouthColor });
    const clip = bakeClip(rig, params, fps);
    const name = slug(c.name || c.preset);
    const files = {};

    if (formats.has('lottie')) {
      const lottie = buildLottie(rig, clip, { name, ...media });
      files.lottie = path.join(outDir, `${prefix}_${name}.json`);
      await fs.writeFile(files.lottie, JSON.stringify(lottie));
    }
    if (formats.has('sprite')) {
      const fsz = opts.sprite_frame_size || 256;
      const k = fsz / Math.max(rig.CW, rig.CH);
      const fw = Math.round(rig.CW * k), fh = Math.round(rig.CH * k);
      const count = clip.n, cols = Math.ceil(Math.sqrt(count)), rows = Math.ceil(count / cols);
      const tiles = await Promise.all(clip.frames.slice(0, count).map(fr => svgToPng(frameSVG(rig, fr.geo, { ...media, outW: fw, outH: fh }))));
      files.sprite = path.join(outDir, `${prefix}_${name}_sprite.png`);
      await sharp({ create: { width: cols * fw, height: rows * fh, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite(tiles.map((t, i) => ({ input: t, left: (i % cols) * fw, top: Math.floor(i / cols) * fh })))
        .png().toFile(files.sprite);
      files.sprite_meta = files.sprite.replace(/\.png$/, '.json');
      await fs.writeFile(files.sprite_meta, JSON.stringify({ image: path.basename(files.sprite), frameWidth: fw, frameHeight: fh, frames: count, columns: cols, rows, fps, loop: true }, null, 2));
    }

    // key frames for the contact sheet: rest + the most "active" moments
    const pick = new Set([0]);
    const best = key => clip.frames.reduce((bi, fr, i, a) => (key(fr.state) > key(a[bi].state) ? i : bi), 0);
    if (params.blink.on) pick.add(best(s => s.blink));
    if (params.talk.on) pick.add(best(s => s.talk));
    if (params.look.on) pick.add(best(s => Math.hypot(...s.look)));
    if (params.bounce.on) { pick.add(best(s => s.jump)); pick.add(best(s => s.squash)); }
    if (params.sway.on) pick.add(best(s => s.sway));
    if (params.action && params.action !== 'idle') for (const k of [0.15, 0.35, 0.6, 0.85]) pick.add(Math.round(clip.n * k));
    for (let i = 1; pick.size < 6 && i < 6; i++) pick.add(Math.round((clip.n * i) / 6));
    sheetRows.push([...pick].slice(0, 6).sort((a, b) => a - b).map(i => clip.frames[i].geo));

    results.push({ name, loop_seconds: params.loop, frames: clip.n, fps, files });
  }

  if (formats.has('html')) {
    const file = path.join(outDir, `${prefix}_preview.html`);
    await fs.writeFile(file, previewHTML(prefix, results));
    results.forEach(r => (r.files.html = file));
  }

  // contact sheet: one row per clip
  const cell = 180, k = cell / Math.max(rig.CW, rig.CH), cw = Math.round(rig.CW * k), ch = Math.round(rig.CH * k);
  const comps = [];
  for (let r = 0; r < sheetRows.length; r++) for (let c = 0; c < sheetRows[r].length; c++) {
    comps.push({ input: await svgToPng(frameSVG(rig, sheetRows[r][c], { ...media, outW: cw, outH: ch, background: '#f2f2f5' })), left: c * (cw + 6), top: r * (ch + 6) });
  }
  const sheet = await sharp({ create: { width: 6 * (cw + 6), height: sheetRows.length * (ch + 6), channels: 4, background: '#ffffff' } }).composite(comps).png().toBuffer();
  const sheetPath = path.join(outDir, `${prefix}_keyframes.png`);
  await fs.writeFile(sheetPath, sheet);

  return { results, sheet, sheetPath, runtimeFile, regions, image: { width: base.width, height: base.height } };
}

/**
 * The live-runtime document (".mascot.json") read by the Flutter / web players.
 * All geometry is in pixels of the embedded image; the player animates it procedurally.
 */
function runtimeDoc(name, rig, base, eyesAlt, mouthAlt, style) {
  const b64 = im => im && im.png.toString('base64');
  const r = v => Math.round(v * 100) / 100;
  const ell = e => e && { cx: r(e.cx), cy: r(e.cy), rx: r(e.rx), ry: r(e.ry) };
  return {
    format: 'mascot', version: 1, name,
    image: { width: rig.W, height: rig.H, png: b64(base) },
    eyesClosed: eyesAlt ? { png: b64(eyesAlt) } : null,
    mouthOpen: mouthAlt ? { png: b64(mouthAlt) } : null,
    canvas: { width: rig.CW, height: rig.CH, padX: r(rig.padX), padY: r(rig.padY) },
    anchor: { x: r(rig.ax), y: r(rig.ay) }, span: r(rig.span),
    parts: rig.parts.map(p => ({
      name: p.name, chain: p.chain, kind: p.kind, side: p.side, layer: p.layer, parent: p.parent, bone: p.bone, bones: p.bones,
      x: p.x, y: p.y, w: p.w, h: p.h, pivot: p.pivot.map(r), png: p.png ? p.png.toString('base64') : null, ...(p.hose ? { hose: p.hose } : {}), ...(p.hand ? { hand: p.hand } : {}),
    })),
    eyes: rig.eyes.map(e => ({
      ...ell(e), lid: e.lid, sclera: e.sclera, pupil: ell(e.pupil),
      shadeCenter: e.shadeCenter.map(r), shadeRadius: r(e.shadeRadius),
    })),
    mouth: ell(rig.mouth),
    style: { lash: style.lash, mouth: style.mouthColor, tongue: '#db6170' },
  };
}

function previewHTML(prefix, results) {
  const items = results.filter(r => r.files.lottie).map(r => `{name:${JSON.stringify(r.name)},src:${JSON.stringify(path.basename(r.files.lottie))}}`).join(',');
  return `<!doctype html><meta charset="utf-8"><title>${prefix} preview</title>
<style>body{font-family:system-ui;background:#f4f4f7;margin:0;padding:24px;display:flex;flex-wrap:wrap;gap:16px}
.c{background:#fff;border-radius:14px;padding:12px;box-shadow:0 1px 4px #0001;text-align:center}.c div{width:260px;height:260px}</style>
<script src="https://cdnjs.cloudflare.com/ajax/libs/lottie-web/5.12.2/lottie.min.js"></script>
<body><script>
// Open through a local server (e.g. "npx serve" or "python -m http.server") so the JSON files can load.
[${items}].forEach(c=>{const d=document.createElement('section');d.className='c';d.innerHTML='<div></div><b>'+c.name+'</b>';document.body.append(d);
lottie.loadAnimation({container:d.firstChild,renderer:'svg',loop:true,autoplay:true,path:c.src});});
</script>`;
}
