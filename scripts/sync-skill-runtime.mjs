#!/usr/bin/env node
/**
 * Syncs `bin/` and `src/` into `skills/wind/scripts/runtime/` so `npx skills add Spearmintai/wind.ai -g`
 * ships a 100% self-contained runnable CLI with zero external dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const target = path.join(root, 'skills', 'wind', 'scripts', 'runtime');

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
fs.cpSync(path.join(root, 'bin'), path.join(target, 'bin'), { recursive: true });
fs.cpSync(path.join(root, 'src'), path.join(target, 'src'), { recursive: true });
console.log('Synced self-contained skill runtime to', target);
