// End-to-end smoke test: draws a sample mascot, starts the MCP server over stdio,
// and calls all three tools like an agent would. Output goes to examples/out.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ex = path.join(root, 'examples');
const out = path.join(ex, 'out');
await fs.mkdir(out, { recursive: true });

const S = 512, body = '#ff9a3c', line = '#3a2212';
const eye = x => `<ellipse cx="${x}" cy="220" rx="38" ry="46" fill="#fff" stroke="${line}" stroke-width="6"/>
  <ellipse cx="${x + 4}" cy="226" rx="20" ry="25" fill="#1d1410"/><ellipse cx="${x + 11}" cy="215" rx="7" ry="8" fill="#fff"/>`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">
<g stroke="${line}" stroke-width="8" stroke-linejoin="round">
  <ellipse cx="190" cy="470" rx="46" ry="24" fill="#e07a22"/><ellipse cx="322" cy="470" rx="46" ry="24" fill="#e07a22"/>
  <path d="M176 120 L106 40 L96 150 Z" fill="${body}"/><path d="M336 120 L406 40 L416 150 Z" fill="${body}"/>
  <path d="M256 90 C400 90 440 220 430 330 C420 440 340 470 256 470 C172 470 92 440 82 330 C72 220 112 90 256 90 Z" fill="${body}"/>
</g>
<ellipse cx="256" cy="370" rx="105" ry="80" fill="#ffd29a"/>
<ellipse cx="150" cy="280" rx="26" ry="16" fill="rgba(255,90,90,.35)"/><ellipse cx="362" cy="280" rx="26" ry="16" fill="rgba(255,90,90,.35)"/>
${eye(196)}${eye(316)}
<path d="M 284.5 287.3 A 30 30 0 0 1 227.5 287.3" fill="none" stroke="${line}" stroke-width="7" stroke-linecap="round"/>
</svg>`;
const imgPath = path.join(ex, 'demo-mascot.png');
await sharp(Buffer.from(svg)).png().toFile(imgPath);

const client = new Client({ name: 'mascot-test', version: '0.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, 'mcp', 'server.js')] }));
const { tools } = await client.listTools();
console.log('tools:', tools.map(t => t.name).join(', '));

const save = async (res, file) => {
  const im = res.content.find(c => c.type === 'image');
  if (im) await fs.writeFile(path.join(out, file), Buffer.from(im.data, 'base64'));
  const t = res.content.find(c => c.type === 'text');
  console.log(`\n[${file}]${res.isError ? ' ERROR' : ''}\n${t?.text}`);
  if (res.isError) process.exitCode = 1;
};

await save(await client.callTool({ name: 'mascot_inspect', arguments: { image_path: imgPath } }), 'inspect.png');

const eyes = [{ cx: 196 / S, cy: 220 / S, rx: 42 / S, ry: 50 / S }, { cx: 316 / S, cy: 220 / S, rx: 42 / S, ry: 50 / S }];
const mouth = { cx: 256 / S, cy: 300 / S, rx: 36 / S, ry: 26 / S };
await save(await client.callTool({ name: 'mascot_preview_regions', arguments: { image_path: imgPath, eyes, mouth } }), 'regions.png');

await save(await client.callTool({
  name: 'mascot_animate',
  arguments: {
    image_path: imgPath, eyes, mouth, output_dir: out, name: 'demo',
    clips: [{ name: 'idle', preset: 'idle' }, { name: 'talking', preset: 'talking' }, { name: 'happy', preset: 'happy' }],
    formats: ['lottie', 'mascot', 'sprite', 'html'], sprite_frame_size: 128,
  },
}), 'keyframes_from_tool.png');

// limbs: the brain example rig (jointed arms) through the parts tool, then one limb clip
const brain = path.join(root, 'examples', 'brain', 'brain.png');
if (existsSync(brain)) {
  const rig = JSON.parse(readFileSync(path.join(root, 'examples', 'brain', 'rig.json'), 'utf8'));
  await save(await client.callTool({ name: 'mascot_preview_parts', arguments: { image_path: brain, parts: rig.parts, eyes: rig.eyes, mouth: rig.mouth } }), 'parts.png');
  await save(await client.callTool({
    name: 'mascot_animate',
    arguments: { image_path: brain, ...rig, output_dir: out, name: 'brain_test', max_size: 320, clips: [{ preset: 'wave' }], formats: ['lottie', 'mascot'] },
  }), 'brain_wave_keyframes.png');
}

await client.close();
