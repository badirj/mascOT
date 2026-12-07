import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { loadImage, autoLid, svgToPng } from './image.js';
import { buildRig, bakeClip, clipParams } from './rig.js';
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
  return { png };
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
  const eyesAlt = opts.eyes_closed_image ? await loadImage(opts.eyes_closed_image, 0, size) : null;
  const mouthAlt = opts.mouth_open_image ? await loadImage(opts.mouth_open_image, 0, size) : null;

  const regions = {
    eyes: (opts.eyes || []).slice(0, 4).map(e => ({ ...e, lid: e.lid_color || autoLid(base, e) })),
    mouth: opts.mouth || null,
  };
  const lash = opts.lash_color || '#2a1a1a', mouthColor = opts.mouth_color || '#3b0d14';
  const rig = buildRig(base, regions, { alt: { eyes: !!eyesAlt, mouth: !!mouthAlt } });
  const formats = new Set(opts.formats || ['lottie', 'html']);
  const clips = opts.clips?.length ? opts.clips : [{ name: 'idle', preset: 'idle' }];
  const outDir = path.resolve(opts.output_dir);
  await fs.mkdir(outDir, { recursive: true });
  const prefix = slug(opts.name || 'mascot');
  const media = { base: base.dataURL, eyesAlt: eyesAlt?.dataURL, mouthAlt: mouthAlt?.dataURL, lash, mouthColor };

  const results = [], sheetRows = [];
  for (const c of clips) {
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

  return { results, sheet, sheetPath, regions, image: { width: base.width, height: base.height } };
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
