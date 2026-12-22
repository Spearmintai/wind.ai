/**
 * Stealth Edit & Snapshot Diff Engine (`src/snapshot.mjs`) — powers `wind diff`.
 *
 * Captures timestamped snapshots of any URL or GitHub `owner/repo` (README + description +
 * license + latest commit SHA) in the local World Ledger (`ledger.sqlite`) and computes
 * clean line-by-line diffs whenever someone stealth-edits claims, deletes notices, or force-pushes.
 */

import { openLedger } from './ledger.mjs';
import { readUrl } from './providers/web.mjs';
import { inspectRepoForPalette } from './providers/github.mjs';

/**
 * Clean line-based diff (zero dependencies).
 */
export function computeLineDiff(oldText, newText) {
  const oldLines = String(oldText || '').split(/\r?\n/).map((l) => l.trimEnd());
  const newLines = String(newText || '').split(/\r?\n/).map((l) => l.trimEnd());

  const oldSet = new Map();
  for (const l of oldLines) {
    if (!l.trim()) continue;
    oldSet.set(l, (oldSet.get(l) || 0) + 1);
  }
  const newSet = new Map();
  for (const l of newLines) {
    if (!l.trim()) continue;
    newSet.set(l, (newSet.get(l) || 0) + 1);
  }

  const added = [];
  const removed = [];

  for (const l of newLines) {
    if (!l.trim()) continue;
    const prev = oldSet.get(l) || 0;
    if (prev > 0) {
      oldSet.set(l, prev - 1);
    } else {
      added.push(l);
    }
  }

  const newSetForRem = new Map();
  for (const l of newLines) {
    if (!l.trim()) continue;
    newSetForRem.set(l, (newSetForRem.get(l) || 0) + 1);
  }
  for (const l of oldLines) {
    if (!l.trim()) continue;
    const cur = newSetForRem.get(l) || 0;
    if (cur > 0) {
      newSetForRem.set(l, cur - 1);
    } else {
      removed.push(l);
    }
  }

  const totalNonEmpty = Math.max(1, oldLines.filter((l) => l.trim()).length + newLines.filter((l) => l.trim()).length);
  const changedRatio = Number(((added.length + removed.length) / totalNonEmpty).toFixed(3));

  return {
    added_count: added.length,
    removed_count: removed.length,
    changed_ratio: changedRatio,
    added: added.slice(0, 40),
    removed: removed.slice(0, 40),
    summary: added.length === 0 && removed.length === 0
      ? 'No content changes detected since last snapshot.'
      : `+${added.length} lines added, -${removed.length} lines removed (${Math.round(changedRatio * 100)}% delta).`,
  };
}

function isGithubRepo(str) {
  return /^(https?:\/\/(www\.)?github\.com\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?\/?$/i.test(String(str).trim());
}

/**
 * Snapshot a URL or GitHub repo, store in World Ledger, and diff against the previous snapshot.
 */
export async function snapshotAndDiff(target, { dbPath = null, contentOverride = null, titleOverride = null } = {}) {
  const cleaned = String(target || '').trim();
  let url = cleaned;
  let title = titleOverride || cleaned;
  let content = contentOverride;

  if (content === null || content === undefined) {
    if (isGithubRepo(cleaned)) {
      const repo = await inspectRepoForPalette(cleaned);
      url = repo.url;
      title = `${repo.spec} (GitHub Repo Snapshot)`;
      const latestCommit = repo.recent_commits?.[0];
      content = [
        `REPO: ${repo.spec}`,
        `DESCRIPTION: ${repo.meta?.description || ''}`,
        `STARS: ${repo.meta?.stars ?? 0} | FORKS: ${repo.meta?.forks ?? 0}`,
        `LICENSE: ${repo.license_header?.spdx_id || repo.meta?.license || 'NONE'}`,
        `LATEST_COMMIT: ${latestCommit ? `${latestCommit.sha} (${latestCommit.date}) ${latestCommit.message}` : 'none'}`,
        `TOP_FILES: ${(repo.top_level_files || []).map((f) => f.name).join(', ')}`,
        `--- README ---`,
        repo.readme_excerpt || '',
      ].join('\n');
    } else if (/^https?:\/\//i.test(cleaned)) {
      const page = await readUrl(cleaned);
      url = cleaned;
      title = page.title || cleaned;
      content = page.full_text || page.snippet || '';
    } else {
      throw new Error(`wind diff expects a URL or GitHub owner/repo, got: ${cleaned}`);
    }
  }

  const ledger = await openLedger(dbPath);
  if (!ledger) {
    return {
      schema: 'wind.diff.v1',
      target: cleaned,
      url,
      title,
      error: 'node:sqlite unavailable on this Node version — upgrade to Node 22.13+ for persistent snapshots.',
    };
  }

  try {
    const snap = ledger.recordSnapshot(cleaned, url, title, content);
    const diff = snap.previous ? computeLineDiff(snap.previous.content, snap.current.content) : null;
    const history = ledger.getSnapshots(cleaned, 10);

    return {
      schema: 'wind.diff.v1',
      target: cleaned,
      url,
      title,
      is_first_snapshot: snap.is_first,
      changed: snap.changed,
      current_hash: snap.current.content_hash.slice(0, 12),
      previous_hash: snap.previous ? snap.previous.content_hash.slice(0, 12) : null,
      previous_captured_at: snap.previous?.captured_at || null,
      captured_at: snap.current.captured_at,
      snapshot_count: history.length,
      diff,
    };
  } finally {
    ledger.close();
  }
}
