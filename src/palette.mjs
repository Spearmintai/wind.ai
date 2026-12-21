/**
 * Palette (调色盘) Evidence Collector — compares two targets side-by-side:
 *  - GitHub repo vs. GitHub repo (structural file overlap, README similarity, commit timeline)
 *  - URL vs. URL (via Jina Reader clean markdown extraction)
 *  - Single target vs. live prior art sweep
 */

import { inspectRepoForPalette } from './providers/github.mjs';
import { readUrl } from './providers/web.mjs';
import { runSweep } from './sweep.mjs';

function isGithubRepo(str) {
  return /^(https?:\/\/(www\.)?github\.com\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?\/?$/i.test(String(str).trim());
}

function isUrl(str) {
  return /^https?:\/\//i.test(String(str).trim());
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

export async function runPalette(targetA, targetB = null) {
  const startedAt = Date.now();
  const a = await fetchTarget(targetA);
  let b = null;
  let overlap = null;

  if (targetB) {
    b = await fetchTarget(targetB);
    overlap = computeOverlap(a, b);
  } else {
    // Auto-hunt prior art & skepticism around targetA
    const q = a.type === 'github_repo' ? a.spec.split('/')[1] : targetA;
    b = await fetchTarget(q);
  }

  return {
    schema: 'wind.palette.v1',
    generated_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    target_a: a,
    target_b: b,
    overlap,
  };
}
