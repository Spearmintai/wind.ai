/**
 * World Ledger (`src/ledger.mjs`) — Persistent Local Reality Memory for AI Agents (Chronos v0).
 *
 * Zero external dependencies — uses Node's built-in `node:sqlite` (`DatabaseSync`) with FTS5.
 * Stores:
 *   - signals & FTS5 full-text search index (every sweep/thread/ingest builds cumulative memory)
 *   - entity graph (handles, GitHub repos, arXiv IDs, orgs/topics & relational edges)
 *   - snapshots (content hashes & full snapshots to detect stealth edits, deleted tweets, force-pushes)
 *   - interest weights & push history (for ByteDance-style recommender + 7x24 watch clock deduplication)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getWindHome, ensureWindHome, clipText } from './utils.mjs';

let sqliteModPromise = null;
async function loadSqlite() {
  if (!sqliteModPromise) {
    sqliteModPromise = import('node:sqlite').catch(() => null);
  }
  return sqliteModPromise;
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function extractEntitiesFromSignal(item) {
  const text = `${item.title || ''} ${item.snippet || ''} ${item.url || ''}`;
  const found = [];
  const seen = new Set();

  const add = (id, name, type) => {
    const key = id.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ id: key, name, type });
  };

  for (const m of text.matchAll(/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/gi)) {
    const repo = m[1].replace(/\.git$|\/$/, '');
    if (!repo.includes('/issues') && !repo.includes('/pull')) {
      add(`repo:${repo}`, repo, 'repo');
    }
  }
  for (const m of text.matchAll(/\b(?:arxiv\.org\/(?:abs|pdf|html)\/|arxiv[:\s]+)(\d{4}\.\d{4,5})/gi)) {
    add(`arxiv:${m[1]}`, `arXiv:${m[1]}`, 'paper');
  }
  for (const m of text.matchAll(/(?:^|[\s(])@([A-Za-z0-9_]{3,24})\b/g)) {
    add(`handle:@${m[1]}`, `@${m[1]}`, 'handle');
  }
  if (item.author && item.author.length >= 2 && item.author.length <= 40 && !/^unknown|web|local$/i.test(item.author)) {
    add(`author:${item.author}`, item.author, 'author');
  }

  return found;
}

function initSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS signals (
      id TEXT PRIMARY KEY,
      source TEXT,
      kind TEXT,
      title TEXT,
      author TEXT,
      url TEXT,
      snippet TEXT,
      full_text TEXT,
      published_at TEXT,
      captured_at TEXT,
      signal_role TEXT,
      wind_score REAL DEFAULT 0,
      sentiment TEXT,
      raw_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_signals_captured ON signals(captured_at DESC);
    CREATE INDEX IF NOT EXISTS idx_signals_source ON signals(source);

    CREATE VIRTUAL TABLE IF NOT EXISTS signals_fts USING fts5(
      id UNINDEXED,
      title,
      snippet,
      full_text,
      author,
      source
    );

    CREATE TABLE IF NOT EXISTS entities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      aliases_json TEXT DEFAULT '[]',
      first_seen TEXT,
      last_seen TEXT,
      mention_count INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS edges (
      src_id TEXT NOT NULL,
      rel TEXT NOT NULL,
      dst_id TEXT NOT NULL,
      evidence_url TEXT,
      created_at TEXT,
      PRIMARY KEY (src_id, rel, dst_id)
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_key TEXT NOT NULL,
      url TEXT,
      content_hash TEXT NOT NULL,
      title TEXT,
      content TEXT NOT NULL,
      captured_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_snapshots_target ON snapshots(target_key, id DESC);

    CREATE TABLE IF NOT EXISTS interest_weights (
      topic TEXT PRIMARY KEY,
      weight REAL DEFAULT 1.0,
      likes INTEGER DEFAULT 0,
      mutes INTEGER DEFAULT 0,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS push_log (
      item_key TEXT PRIMARY KEY,
      title TEXT,
      channel TEXT,
      pushed_at TEXT
    );
  `);
}

/**
 * Open the local World Ledger SQLite database.
 * Returns null cleanly if `node:sqlite` is unavailable (e.g. Node 20 without sqlite).
 */
export async function openLedger(customDbPath = null) {
  const sqlite = await loadSqlite();
  if (!sqlite?.DatabaseSync) {
    return null;
  }

  let dbPath = customDbPath;
  if (!dbPath) {
    ensureWindHome();
    dbPath = path.join(getWindHome(), 'ledger.sqlite');
  } else {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }

  const db = new sqlite.DatabaseSync(dbPath);
  initSchema(db);

  const stmtUpsertSignal = db.prepare(`
    INSERT INTO signals (id, source, kind, title, author, url, snippet, full_text, published_at, captured_at, signal_role, wind_score, sentiment, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = COALESCE(NULLIF(excluded.title, ''), signals.title),
      snippet = CASE WHEN length(excluded.snippet) > length(signals.snippet) THEN excluded.snippet ELSE signals.snippet END,
      full_text = CASE WHEN length(excluded.full_text) > length(signals.full_text) THEN excluded.full_text ELSE signals.full_text END,
      wind_score = MAX(signals.wind_score, excluded.wind_score),
      sentiment = COALESCE(excluded.sentiment, signals.sentiment),
      captured_at = excluded.captured_at
  `);
  const stmtDeleteFts = db.prepare(`DELETE FROM signals_fts WHERE id = ?`);
  const stmtInsertFts = db.prepare(`
    INSERT INTO signals_fts (id, title, snippet, full_text, author, source)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const stmtUpsertEntity = db.prepare(`
    INSERT INTO entities (id, name, type, first_seen, last_seen, mention_count)
    VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT(id) DO UPDATE SET
      last_seen = excluded.last_seen,
      mention_count = entities.mention_count + 1
  `);
  const stmtUpsertEdge = db.prepare(`
    INSERT OR IGNORE INTO edges (src_id, rel, dst_id, evidence_url, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  function upsertSignals(items = []) {
    const now = new Date().toISOString();
    let upserted = 0;

    db.exec('BEGIN');
    try {
      for (const item of items) {
        if (!item) continue;
        const id = String(item.id || `${item.source || 'sig'}-${sha256(item.url || item.title || String(Math.random())).slice(0, 12)}`);
        const title = String(item.title || '');
        const snippet = String(item.snippet || item.text || '');
        const fullText = String(item.full_text || '');
        const author = String(item.author || '');
        const source = String(item.source || 'web');

        stmtUpsertSignal.run(
          id,
          source,
          String(item.kind || 'signal'),
          title,
          author,
          String(item.url || ''),
          clipText(snippet, 1200),
          fullText.slice(0, 16_000),
          item.published_at || null,
          now,
          String(item.signal_role || 'web_context'),
          Number(item.wind_score || 0),
          item.sentiment || null,
          JSON.stringify(item).slice(0, 8000)
        );

        stmtDeleteFts.run(id);
        stmtInsertFts.run(id, title, clipText(snippet, 1200), fullText.slice(0, 8000), author, source);

        const entities = extractEntitiesFromSignal(item);
        for (const e of entities) {
          stmtUpsertEntity.run(e.id, e.name, e.type, now, now);
        }
        for (let i = 0; i < entities.length && i < 4; i++) {
          for (let j = i + 1; j < entities.length && j < 4; j++) {
            stmtUpsertEdge.run(entities[i].id, 'co_mentioned', entities[j].id, item.url || '', now);
          }
        }
        upserted += 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }

    const totalRow = db.prepare('SELECT COUNT(*) as c FROM signals').get();
    return { upserted, total: Number(totalRow?.c || 0) };
  }

  function searchSignals(query, { limit = 25, source = null } = {}) {
    const q = String(query || '').trim();
    if (!q) return recentSignals({ limit, source });

    // Build safe FTS5 match expression (quote tokens so punctuation doesn't break FTS syntax)
    const tokens = q.split(/\s+/).filter(Boolean).map((t) => `"${t.replace(/"/g, '""')}"`);
    const ftsQuery = tokens.join(' OR ');

    try {
      const sql = source
        ? `SELECT s.* FROM signals_fts f JOIN signals s ON s.id = f.id WHERE signals_fts MATCH ? AND s.source = ? ORDER BY bm25(signals_fts), s.captured_at DESC LIMIT ?`
        : `SELECT s.* FROM signals_fts f JOIN signals s ON s.id = f.id WHERE signals_fts MATCH ? ORDER BY bm25(signals_fts), s.captured_at DESC LIMIT ?`;
      const rows = source
        ? db.prepare(sql).all(ftsQuery, source, limit)
        : db.prepare(sql).all(ftsQuery, limit);
      if (rows.length > 0) return rows;
    } catch {
      // Fall through to LIKE search
    }

    const like = `%${q}%`;
    const sql = source
      ? `SELECT * FROM signals WHERE source = ? AND (title LIKE ? OR snippet LIKE ? OR full_text LIKE ? OR author LIKE ?) ORDER BY captured_at DESC LIMIT ?`
      : `SELECT * FROM signals WHERE (title LIKE ? OR snippet LIKE ? OR full_text LIKE ? OR author LIKE ?) ORDER BY captured_at DESC LIMIT ?`;
    return source
      ? db.prepare(sql).all(source, like, like, like, like, limit)
      : db.prepare(sql).all(like, like, like, like, limit);
  }

  function recentSignals({ limit = 30, hours = 168, source = null } = {}) {
    const cutoff = new Date(Date.now() - hours * 3_600_000).toISOString();
    if (source) {
      return db.prepare(
        `SELECT * FROM signals WHERE source = ? AND captured_at >= ? ORDER BY captured_at DESC LIMIT ?`
      ).all(source, cutoff, limit);
    }
    return db.prepare(
      `SELECT * FROM signals WHERE captured_at >= ? ORDER BY captured_at DESC LIMIT ?`
    ).all(cutoff, limit);
  }

  function getEntityGraph({ limit = 40 } = {}) {
    const entities = db.prepare(
      `SELECT id, name, type, first_seen, last_seen, mention_count FROM entities ORDER BY mention_count DESC, last_seen DESC LIMIT ?`
    ).all(limit);
    const idSet = new Set(entities.map((e) => e.id));
    const allEdges = db.prepare(
      `SELECT src_id, rel, dst_id, evidence_url, created_at FROM edges ORDER BY created_at DESC LIMIT ?`
    ).all(limit * 3);
    const edges = allEdges.filter((ed) => idSet.has(ed.src_id) && idSet.has(ed.dst_id));
    return { entities, edges };
  }

  function recordSnapshot(targetKey, url, title, content) {
    const key = String(targetKey).trim().toLowerCase();
    const now = new Date().toISOString();
    const text = String(content || '');
    const hash = sha256(text);
    const previous = db.prepare(
      `SELECT id, target_key, url, content_hash, title, content, captured_at FROM snapshots WHERE target_key = ? ORDER BY id DESC LIMIT 1`
    ).get(key) || null;

    const changed = !previous || previous.content_hash !== hash;
    if (changed) {
      db.prepare(
        `INSERT INTO snapshots (target_key, url, content_hash, title, content, captured_at) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(key, url || '', hash, title || key, text, now);
    }

    const current = {
      target_key: key,
      url: url || '',
      content_hash: hash,
      title: title || key,
      content: text,
      captured_at: now,
    };

    return { changed, is_first: !previous, current, previous };
  }

  function getSnapshots(targetKey, limit = 10) {
    const key = String(targetKey).trim().toLowerCase();
    return db.prepare(
      `SELECT id, target_key, url, content_hash, title, length(content) as chars, captured_at FROM snapshots WHERE target_key = ? ORDER BY id DESC LIMIT ?`
    ).all(key, limit);
  }

  function adjustInterest(topic, delta = 0.5, kind = 'like') {
    const key = String(topic || '').trim().toLowerCase();
    if (!key) return null;
    const now = new Date().toISOString();
    const existing = db.prepare(`SELECT * FROM interest_weights WHERE topic = ?`).get(key);
    const nextWeight = Math.max(-5, Math.min(10, Number(existing?.weight ?? 1.0) + Number(delta)));
    const likes = Number(existing?.likes || 0) + (kind === 'like' ? 1 : 0);
    const mutes = Number(existing?.mutes || 0) + (kind === 'mute' ? 1 : 0);
    db.prepare(`
      INSERT INTO interest_weights (topic, weight, likes, mutes, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(topic) DO UPDATE SET
        weight = excluded.weight,
        likes = excluded.likes,
        mutes = excluded.mutes,
        updated_at = excluded.updated_at
    `).run(key, nextWeight, likes, mutes, now);
    return { topic: key, weight: nextWeight, likes, mutes, updated_at: now };
  }

  function getInterestWeights() {
    return db.prepare(`SELECT * FROM interest_weights ORDER BY weight DESC`).all();
  }

  function hasPushed(itemKey) {
    const row = db.prepare(`SELECT item_key FROM push_log WHERE item_key = ?`).get(String(itemKey));
    return Boolean(row);
  }

  function recordPush(itemKey, title, channel = 'default') {
    const now = new Date().toISOString();
    db.prepare(
      `INSERT OR REPLACE INTO push_log (item_key, title, channel, pushed_at) VALUES (?, ?, ?, ?)`
    ).run(String(itemKey), String(title || ''), String(channel), now);
  }

  function getPushLog(limit = 30) {
    return db.prepare(`SELECT * FROM push_log ORDER BY pushed_at DESC LIMIT ?`).all(limit);
  }

  function getStats() {
    const count = (tbl) => Number(db.prepare(`SELECT COUNT(*) as c FROM ${tbl}`).get()?.c || 0);
    return {
      db_path: dbPath,
      signals: count('signals'),
      entities: count('entities'),
      edges: count('edges'),
      snapshots: count('snapshots'),
      interests: count('interest_weights'),
      pushes: count('push_log'),
    };
  }

  /**
   * Every URL captured by sweeps (signal url + discussion_url) — used by
   * `wind compile --strict` to verify cited receipt URLs exist in the sweep result set.
   */
  function listSignalUrls({ limit = 8000 } = {}) {
    try {
      const rows = db.prepare('SELECT url, raw_json FROM signals ORDER BY captured_at DESC LIMIT ?').all(limit);
      const urls = [];
      for (const r of rows) {
        if (r.url) urls.push(r.url);
        try {
          const raw = r.raw_json ? JSON.parse(r.raw_json) : null;
          if (raw && raw.discussion_url) urls.push(raw.discussion_url);
        } catch {}
      }
      return urls;
    } catch {
      return [];
    }
  }

  function close() {
    try { db.close(); } catch {}
  }

  return {
    dbPath,
    upsertSignals,
    searchSignals,
    recentSignals,
    getEntityGraph,
    recordSnapshot,
    getSnapshots,
    adjustInterest,
    getInterestWeights,
    hasPushed,
    recordPush,
    getPushLog,
    getStats,
    listSignalUrls,
    close,
  };
}
