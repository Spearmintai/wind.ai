/**
 * Wind.ai Pack Store — manages compiled Dual Payloads (.wind.md + .json + .html)
 * in project-local `.wind/packs/` or global `~/.wind/packs/`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { getPacksDir, slugify, readJsonFile } from './utils.mjs';
import { compileContextPackMarkdown, compileDossierHtml, normalizeDossier } from './compile.mjs';

export function saveCompiledPack(dossierInput, opts = {}) {
  const dossier = normalizeDossier(dossierInput);
  const slug = slugify(opts.slug || dossier.slug || dossier.title);
  dossier.slug = slug;

  const dir = opts.outDir ? path.resolve(opts.outDir) : getPacksDir(process.cwd(), Boolean(opts.global));
  fs.mkdirSync(dir, { recursive: true });

  const jsonPath = path.join(dir, `${slug}.dossier.json`);
  const mdPath = path.join(dir, `${slug}.wind.md`);
  const htmlPath = path.join(dir, `${slug}.dossier.html`);

  const md = compileContextPackMarkdown(dossier);
  const html = compileDossierHtml(dossier);

  fs.writeFileSync(jsonPath, JSON.stringify(dossier, null, 2) + '\n', 'utf8');
  fs.writeFileSync(mdPath, md + '\n', 'utf8');
  fs.writeFileSync(htmlPath, html, 'utf8');

  return { slug, dir, jsonPath, mdPath, htmlPath, dossier };
}

export function listPacks(opts = {}) {
  const dir = opts.outDir ? path.resolve(opts.outDir) : getPacksDir(process.cwd(), Boolean(opts.global));
  if (!fs.existsSync(dir)) return [];

  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.dossier.json'));
  return files
    .map((f) => {
      const full = path.join(dir, f);
      try {
        const d = readJsonFile(full);
        return {
          slug: d.slug || f.replace(/\.dossier\.json$/, ''),
          title: d.title || f,
          verdict_badge: d.verdict_badge || '',
          generated_at: d.generated_at || fs.statSync(full).mtime.toISOString(),
          mdPath: full.replace(/\.dossier\.json$/, '.wind.md'),
          htmlPath: full.replace(/\.dossier\.json$/, '.dossier.html'),
          jsonPath: full,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => Date.parse(b.generated_at || 0) - Date.parse(a.generated_at || 0));
}

export function readPackMarkdown(slug, opts = {}) {
  const dir = opts.outDir ? path.resolve(opts.outDir) : getPacksDir(process.cwd(), Boolean(opts.global));
  const candidate = path.join(dir, `${slugify(slug)}.wind.md`);
  if (!fs.existsSync(candidate)) {
    throw new Error(`Pack not found: ${candidate}`);
  }
  return { path: candidate, content: fs.readFileSync(candidate, 'utf8') };
}
