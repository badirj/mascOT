#!/usr/bin/env node
// Plugin entry point: installs dependencies on first run (plugins are copied
// without node_modules), then starts the MCP server. Never writes to stdout,
// which belongs to the MCP protocol.
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!existsSync(path.join(root, 'node_modules', 'sharp')) || !existsSync(path.join(root, 'node_modules', '@modelcontextprotocol'))) {
  process.stderr.write('[mascot] installing dependencies (first run)...\n');
  execSync('npm install --omit=dev --no-audit --no-fund', { cwd: root, stdio: ['ignore', 2, 2] });
}
await import('./server.js');
