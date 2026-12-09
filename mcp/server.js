#!/usr/bin/env node
// mascOT MCP server: lets a coding agent (Claude Code, Codex, Cursor...) turn a
// single mascot image into looping Lottie / sprite animations.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import path from 'node:path';
import { inspect, previewRegions, previewParts, animate } from './lib/pipeline.js';
import { PRESETS, ANIM_NAMES } from './lib/rig.js';
import { LIMB_ACTIONS } from '../core/limbs.js';

const server = new McpServer({ name: 'mascot', version: '0.1.0' });

const ellipse = z.object({
  cx: z.number().describe('center x, 0..1 of image width'),
  cy: z.number().describe('center y, 0..1 of image height (0 = top)'),
  rx: z.number().describe('horizontal radius, fraction of image width'),
  ry: z.number().describe('vertical radius, fraction of image height'),
});
const eyeShape = ellipse.extend({ lid_color: z.string().optional().describe('eyelid color hex; default = sampled skin above the eye') });

const img = png => ({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' });
const text = t => ({ type: 'text', text: t });
const fail = e => ({ isError: true, content: [text(String(e?.message || e))] });

server.registerTool('mascot_inspect', {
  title: 'Inspect mascot image',
  description:
    'Step 1. Loads a mascot image and returns it with a labeled 0.1 grid plus size and opaque bounds. ' +
    'Look at the returned picture to estimate each eye and the mouth as ellipses in normalized 0..1 image coordinates, ' +
    'then confirm them with mascot_preview_regions.',
  inputSchema: { image_path: z.string().describe('Absolute path to the mascot image (PNG with transparency is best; JPG/WebP OK)') },
}, async ({ image_path }) => {
  try {
    const { img: im, png } = await inspect(image_path);
    const b = im.bounds;
    return {
      content: [
        text(JSON.stringify({ width: im.width, height: im.height, opaque_bounds: { left: b.left, top: b.top, right: b.right, bottom: b.bottom }, has_transparency: b.left > 0.01 || b.top > 0.01 || b.right < 0.99 }, null, 2) +
          '\nGrid lines are every 0.1. Eye ellipses should wrap the whole eye including its outline (the eyelid fills this area). The mouth ellipse should wrap the mouth line with a little room to open.'),
        img(png),
      ],
    };
  } catch (e) { return fail(e); }
});

server.registerTool('mascot_preview_regions', {
  title: 'Preview eye / mouth regions',
  description: 'Step 2. Draws the proposed eye (blue) and mouth (pink) ellipses over the image so you can check and adjust them before animating. Iterate until each ellipse tightly wraps its eye/mouth.',
  inputSchema: {
    image_path: z.string(),
    eyes: z.array(ellipse).max(4),
    mouth: ellipse.optional(),
  },
}, async ({ image_path, eyes, mouth }) => {
  try {
    const { png, zoom, eyes: info } = await previewRegions(image_path, { eyes, mouth });
    const content = [text('Blue = eyes, pink = mouth. First image: whole mascot. Second: zoom on the face with a fine 0.02 grid. Adjust and re-run if anything is off.\n' +
      'Detected per eye: ' + JSON.stringify(info) + '\n(pupil_found=true -> look-around moves only the pupil; false -> the whole eye content shifts slightly.)'), img(png)];
    if (zoom) content.push(img(zoom));
    return { content };
  } catch (e) { return fail(e); }
});

const partSchema = z.object({
  name: z.string().describe('e.g. arm_left, leg_right'),
  kind: z.enum(['arm', 'leg', 'other']),
  side: z.enum(['left', 'right']).optional().describe('side of the IMAGE (not the character); default from pivot x'),
  layer: z.enum(['behind', 'front']).optional().describe('behind (default): limb is drawn under the body, e.g. arms hanging at the sides; front: limb crosses over the body'),
  pivot: z.tuple([z.number(), z.number()]).describe('joint the limb rotates around (shoulder / hip), normalized'),
  polygon: z.array(z.tuple([z.number(), z.number()])).min(3).describe('outline around the whole limb incl. hand/shoe, normalized. Keep the edge in empty space or along the body edge; it grows a little into the limb color automatically'),
  joints: z.array(z.tuple([z.number(), z.number()])).max(2).optional().describe('bend points along the limb after the pivot, normalized: arm [elbow, wrist], leg [knee]. Splits the limb into bones that bend (elbow, waving hand). Put the wrist where the hand/cuff starts. Strongly recommended for arms'),
  hand: z.enum(['vector', 'image']).optional().describe("hose arms: 'vector' (default) keeps the real hand image for fists and crossfades to a drawn glove for open poses (open palm, pointing, peace, wiggling fingers); 'image' always keeps the original hand pixels"),
  hose: z.boolean().optional().describe('arms with [elbow, wrist]: redraw upper arm + forearm as one smooth shaded tube in the arm color (default true; looks natural at any angle). false keeps rigid image segments, for textured or patterned sleeves'),
  grow: z.number().int().min(0).max(40).optional().describe('px the cut may grow past the polygon into limb-colored pixels (default ~2% of size)'),
});

server.registerTool('mascot_preview_parts', {
  title: 'Preview limb cut-outs',
  description:
    'Optional step for full-body motion (wave, cheer, run, walk, dance). Cuts the given arm/leg polygons out of the image and shows: ' +
    '1) the polygons and pivots on a grid, 2) four test renders: body with limbs removed (look for leftover slivers or holes), rest pose, arms raised (cheer), mid-run. ' +
    'Arms should swing from the shoulder and legs from the hip without tearing. Iterate on polygons/pivots, then pass the same parts to mascot_animate.',
  inputSchema: { image_path: z.string(), parts: z.array(partSchema).min(1).max(8), eyes: z.array(ellipse).max(4).optional(), mouth: ellipse.optional() },
}, async ({ image_path, parts, eyes, mouth }) => {
  try {
    const r = await previewParts(image_path, parts, eyes || [], mouth || null);
    return { content: [text(`Parts: ${JSON.stringify(r.parts)}
Enclosed pixels painted in: ${r.filled}.
Image 1: polygons (purple = arms, green = legs, white dot = pivot). Image 2: [limbs removed | rest | cheer | run].`), img(r.overlay), img(r.sheet)] };
  } catch (e) { return fail(e); }
});

const clipSchema = z.object({
  name: z.string().optional().describe('clip name, used in the file name, e.g. "idle"; default: the preset'),
  preset: z.enum(Object.keys(PRESETS)).optional().describe('face/body: idle | talking | happy | listening | blink. Full body (needs parts): wave | cheer | run | walk | dance'),
  action: z.enum(LIMB_ACTIONS).optional().describe('limb motion to combine with any preset, e.g. preset talking + action wave'),
  wave_side: z.enum(['left', 'right']).optional().describe('which image-side arm waves'),
  hands: z.enum(['relaxed', 'fist', 'open', 'point', 'peace']).optional().describe('fixed hand pose for vector hands (default: follows the action: open palm when waving, fists when running...)'),
  animations: z.array(z.enum(ANIM_NAMES)).optional().describe('explicit list instead of a preset: blink, look, breath, sway, bounce, talk'),
  loop_seconds: z.number().min(1).max(12).optional().describe('loop length; default 4'),
  intensity: z.number().min(0.2).max(3).optional().describe('scales look/breath/sway/bounce amounts; default 1'),
  blinks_per_loop: z.number().int().min(0).max(6).optional(),
  seed: z.number().int().optional().describe('change to vary blink / glance timing'),
});

server.registerTool('mascot_animate', {
  title: 'Generate mascot animations',
  description:
    'Step 3. Generates seamlessly looping animations from one mascot image and the eye/mouth regions. ' +
    'Outputs Lottie JSON (plays in Flutter `lottie`, React `lottie-react`, React Native `lottie-react-native`, web `lottie-web`), ' +
    'optional sprite sheets (PNG+JSON), and an HTML preview. Returns a key-frame contact sheet (one row per clip) so you can verify the result.',
  inputSchema: {
    image_path: z.string(),
    eyes: z.array(eyeShape).max(4),
    mouth: ellipse.optional().describe('required for talking clips'),
    parts: z.array(partSchema).max(8).optional().describe('arm/leg cut-outs (check them with mascot_preview_parts); enables wave/cheer/run/walk/dance and swinging arms in the live runtime'),
    output_dir: z.string().describe('where to write files, e.g. the app\'s assets/mascot folder'),
    clips: z.array(clipSchema).optional().describe('default: [{name:"idle", preset:"idle"}]'),
    name: z.string().optional().describe('file name prefix; default "mascot"'),
    formats: z.array(z.enum(['lottie', 'mascot', 'sprite', 'html'])).optional().describe('default ["lottie","mascot","html"]. "mascot" = <name>.mascot.json for the live, interactive Flutter runtime (follows finger, real-time talk level, reactions)'),
    fps: z.number().int().min(8).max(60).optional(),
    max_size: z.number().int().min(128).max(1024).optional().describe('longest side of the embedded image in px; default 512 (smaller = lighter JSON)'),
    sprite_frame_size: z.number().int().min(64).max(1024).optional(),
    eyes_closed_image: z.string().optional().describe('optional same-framed image with eyes closed; used instead of drawn eyelids'),
    mouth_open_image: z.string().optional().describe('optional same-framed image with mouth open; used instead of the drawn mouth'),
    lash_color: z.string().optional(),
    look_mode: z.enum(['auto', 'whole']).optional().describe('auto = move only the detected pupil when possible; whole = shift the whole eye content'),
    mouth_color: z.string().optional(),
  },
}, async (args) => {
  try {
    const r = await animate(args);
    const lines = r.results.map(c => `- ${c.name}: ${c.loop_seconds}s loop, ${c.frames} frames @ ${c.fps}fps\n` + Object.entries(c.files).map(([k, v]) => `    ${k}: ${v}`).join('\n'));
    const summary =
      `Generated ${r.results.length} clip(s) at ${r.image.width}x${r.image.height}:\n${lines.join('\n')}\n` +
      (r.runtimeFile ? `Live runtime file (Flutter package mascot_flutter: MascotView): ${r.runtimeFile}\n` : '') +
      `Key frames: ${r.sheetPath} (attached; each row = one clip, first column = rest pose).\n` +
      `Eyelid colors used: ${r.regions.eyes.map(e => e.lid).join(', ') || 'n/a'}. If a lid looks the wrong color, pass lid_color for that eye.\n` +
      `Use in Flutter: add \`lottie\` to pubspec, list the folder under flutter/assets, then Lottie.asset('${path.basename(r.results[0].files.lottie || '')}' path, repeat: true).`;
    return { content: [text(summary), img(r.sheet)] };
  } catch (e) { return fail(e); }
});

await server.connect(new StdioServerTransport());
