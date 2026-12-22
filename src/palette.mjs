/**
 * Palette (调色盘) Evidence Collector (`src/palette.mjs`) — compares two targets side-by-side:
 *  - GitHub repo vs. GitHub repo (recursive file tree overlap, dependency Jaccard, license mismatch,
 *    commit timeline, AND `--deep` AST/structural code clone detection via `src/ast-diff.mjs`!)
 *  - URL vs. URL (via direct HTML / Jina Reader clean extraction)
 *  - Single target vs. live prior art sweep
 */

import { inspectRepoForPalette } from './providers/github.mjs';
import { readUrl } from './providers/web.mjs';
import { runSweep } from './sweep.mjs';
import { compareFileSets } from './ast-diff.mjs';
import { fetchJson, getSetting } from './utils.mjs';

function isGithubRepo(str) {
  return /^(https?:\/\/(www\.)?github\.com\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?\/?$/i.test(String(str).trim());
}

function isUrl(str) {
  return /^https?:\/\//i.test(String(str).trim());
}

function ghHeaders() {
  const token = getSetting('GITHUB_TOKEN', 'githubToken');
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function pickSourceFiles(recursiveFiles = [], sharedPaths = [], maxFiles = 6) {
  const isCode = (p) => /\.(mjs|js|ts|tsx|py|rs|go|java|cpp|c|h)$/i.test(p);
  const isNoise = (p) => /(^|\/)(test|tests|__tests__|spec|node_modules|dist|build|vendor|migrations|fixtures|examples)\b|\.min\.|\.d\.ts$/i.test(p);

  const sharedSet = new Set(sharedPaths.map((p) => p.toLowerCase()));
  const candidates = recursiveFiles.filter((p) => isCode(p) && !isNoise(p));

  candidates.sort((a, b) => {
    const aShared = sharedSet.has(a.toLowerCase()) ? 2 : 0;
    const bShared = sharedSet.has(b.toLowerCase()) ? 2 : 0;
    const aCore = /^(src|core|lib|pkg|packages|app)\//i.test(a) ? 1 : 0;
    const bCore = /^(src|core|lib|pkg|packages|app)\//i.test(b) ? 1 : 0;
    return (bShared + bCore) - (aShared + aCore);
  });

  return candidates.slice(0, maxFiles);
}

async function fetchRepoSourceFiles(spec, paths = []) {
  const headers = ghHeaders();
  const [owner, repo] = spec.split('/');
  const results = await Promise.allSettled(
    paths.map(async (p) => {
      const encoded = p.split('/').map(encodeURIComponent).join('/');
      const data = await fetchJson(`https://api.github.com/repos/${owner}/${repo}/contents/${encoded}`, {
        headers,
        timeoutMs: 7000,
      });
      if (!data?.content) return null;
      const content = Buffer.from(data.content, 'base64').toString('utf8');
      return { path: p, content: content.slice(0, 24_000) };
    })
  );
  return results.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value);
}

async function fetchTarget(spec) {
  if (isGithubRepo(spec)) {
    return inspectRepoForPalette(spec);
  }
  if (isUrl(spec)) {
    const page = await readUrl(spec);
    return {
      type: 'web_url',
      spec,
      url: spec,
      title: page.title,
      excerpt: page.full_text || page.snippet,
    };
  }
  const sweep = await runSweep(spec, { limit: 6, sources: 'hn,github,arxiv,reddit,local' });
  return {
    type: 'topic_sweep',
    spec,
    sweep_summary: {
      total_items: sweep.total_items,
      sources: sweep.sources,
      top_items: sweep.items.slice(0, 8),
    },
  };
}

/**
 * Compute structural, dependency, license, and lexical overlap signals between two targets.
 */
function computeOverlap(a, b) {
  const overlap = {
    shared_top_level_files: [],
    shared_recursive_paths: [],
    recursive_path_jaccard: null,
    shared_dependencies: [],
    dependency_jaccard: null,
    license_mismatch: null,
    token_jaccard: null,
    created_gap_days: null,
  };

  if (a.type === 'github_repo' && b.type === 'github_repo') {
    const filesA = new Set((a.top_level_files || []).map((f) => f.name.toLowerCase()));
    const filesB = new Set((b.top_level_files || []).map((f) => f.name.toLowerCase()));
    overlap.shared_top_level_files = [...filesA].filter((f) => filesB.has(f));

    const recA = new Set((a.recursive_files || []).map((p) => p.toLowerCase()));
    const recB = new Set((b.recursive_files || []).map((p) => p.toLowerCase()));
    const sharedRec = [...recA].filter((p) => recB.has(p));
    overlap.shared_recursive_paths = sharedRec.slice(0, 40);
    const recUnion = recA.size + recB.size - sharedRec.length;
    overlap.recursive_path_jaccard = recUnion > 0 ? Number((sharedRec.length / recUnion).toFixed(3)) : 0;

    const depA = new Set((a.manifest?.dependencies || []).map((d) => d.toLowerCase()));
    const depB = new Set((b.manifest?.dependencies || []).map((d) => d.toLowerCase()));
    if (depA.size > 0 && depB.size > 0) {
      const sharedDep = [...depA].filter((d) => depB.has(d));
      overlap.shared_dependencies = sharedDep;
      const depUnion = depA.size + depB.size - sharedDep.length;
      overlap.dependency_jaccard = depUnion > 0 ? Number((sharedDep.length / depUnion).toFixed(3)) : 0;
    }

    const licA = a.license_header?.spdx_id || a.meta?.license || 'NONE';
    const licB = b.license_header?.spdx_id || b.meta?.license || 'NONE';
    overlap.license_mismatch = licA !== licB ? `${licA} vs ${licB}` : null;

    if (a.meta?.created_at && b.meta?.created_at) {
      const diffMs = Date.parse(a.meta.created_at) - Date.parse(b.meta.created_at);
      overlap.created_gap_days = Math.round(diffMs / 86400000);
    }
  }

  const textA = a.readme_excerpt || a.excerpt || '';
  const textB = b.readme_excerpt || b.excerpt || '';
  if (textA && textB) {
    const tok = (t) => new Set(t.toLowerCase().match(/[a-z0-9_]{4,}/g) || []);
    const sA = tok(textA);
    const sB = tok(textB);
    let inter = 0;
    for (const w of sA) if (sB.has(w)) inter++;
    const union = sA.size + sB.size - inter;
    overlap.token_jaccard = union > 0 ? Number((inter / union).toFixed(3)) : 0;
  }

  return overlap;
}

export async function runPalette(targetA, targetB = null, opts = {}) {
  const startedAt = Date.now();
  const a = await fetchTarget(targetA);
  let b = null;
  let overlap = null;
  let codeAudit = null;

  if (targetB) {
    b = await fetchTarget(targetB);
    overlap = computeOverlap(a, b);

    // Deep AST/structural code clone detection between two GitHub repos
    if (opts.deep && a.type === 'github_repo' && b.type === 'github_repo') {
      const pathsA = pickSourceFiles(a.recursive_files || [], overlap.shared_recursive_paths || [], 6);
      const pathsB = pickSourceFiles(b.recursive_files || [], overlap.shared_recursive_paths || [], 6);
      const [srcA, srcB] = await Promise.all([
        fetchRepoSourceFiles(a.spec, pathsA),
        fetchRepoSourceFiles(b.spec, pathsB),
      ]);
      if (srcA.length > 0 && srcB.length > 0) {
        codeAudit = compareFileSets(srcA, srcB);
      }
    }
  } else {
    const q = a.type === 'github_repo' ? a.spec.split('/')[1] : targetA;
    b = await fetchTarget(q);
  }

  return {
    schema: 'wind.palette.v1',
    generated_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    deep: Boolean(opts.deep),
    target_a: a,
    target_b: b,
    overlap,
    code_audit: codeAudit,
  };
}
