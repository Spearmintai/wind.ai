/**
 * 7×24 Watch Clock & Proactive Breaking Sentinel (`src/watch.mjs`)
 *
 * Powers `wind watch` ("开挂钟，第一时间吃瓜 + 每日定时播报"):
 *   1. Breaking Resonance Sentinel: polls every `--interval <min>` minutes.
 *      Any unseen story that crosses `--min-score` OR hits cross-source resonance (>= 2 platforms)
 *      is pushed immediately via all configured channels (Feishu / WeCom / DingTalk / Telegram / Discord / Slack / Desktop).
 *   2. Daily Scheduled Clock (`--daily "09:00,21:00"`):
 *      At each scheduled local clock slot, compiles a full personalized Daily Briefing
 *      (`~/.wind/briefings/YYYY-MM-DD-HHmm.md`) and pushes it out.
 */

import fs from 'node:fs';
import path from 'node:path';
import { runFeed, saveDailyBriefing } from './feed.mjs';
import { dispatchPush, formatBriefingMarkdown } from './notifier.mjs';
import { ensureWindHome, getWindHome, readJsonFile } from './utils.mjs';

function getPushHistoryPath(customPath = null) {
  if (customPath) return path.resolve(customPath);
  ensureWindHome();
  return path.join(getWindHome(), 'push-history.json');
}

function loadPushHistory(customPath = null) {
  const fp = getPushHistoryPath(customPath);
  if (!fs.existsSync(fp)) return { pushed: {}, daily_fired: {} };
  try {
    const raw = readJsonFile(fp);
    return {
      pushed: raw.pushed && typeof raw.pushed === 'object' ? raw.pushed : {},
      daily_fired: raw.daily_fired && typeof raw.daily_fired === 'object' ? raw.daily_fired : {},
    };
  } catch {
    return { pushed: {}, daily_fired: {} };
  }
}

function savePushHistory(state, customPath = null) {
  const fp = getPushHistoryPath(customPath);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  // Keep last 1500 pushed keys
  const keys = Object.keys(state.pushed || {});
  if (keys.length > 1500) {
    const trimmed = {};
    for (const k of keys.slice(-1000)) trimmed[k] = state.pushed[k];
    state.pushed = trimmed;
  }
  fs.writeFileSync(fp, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

/**
 * Parse `--daily "09:00,21:30"` into normalized [{ label, hour, minute }] slots.
 */
export function parseDailySlots(str) {
  if (!str) return [];
  const out = [];
  for (const part of String(str).split(',')) {
    const m = part.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) continue;
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      out.push({
        label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        hour,
        minute,
      });
    }
  }
  return out;
}

/**
 * Check if any scheduled daily slot should fire at `now` (within a 20-minute catch-up window,
 * firing at most once per local calendar day per slot).
 */
export function shouldFireDailySlot(slots = [], now = new Date(), firedMap = {}) {
  const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  for (const slot of slots) {
    const slotKey = `${dateKey}@${slot.label}`;
    if (firedMap[slotKey]) continue;
    const slotMinutes = slot.hour * 60 + slot.minute;
    if (nowMinutes >= slotMinutes && nowMinutes <= slotMinutes + 20) {
      return { fire: true, slot, slotKey };
    }
  }
  return { fire: false, slot: null, slotKey: null };
}

/**
 * Execute one Watch Sentinel tick (also used for `--once`, cron, MCP `wind_watch_once`, and tests).
 */
export async function runWatchTick(opts = {}) {
  const hours = Number(opts.hours) || 24;
  const minScore = Number(opts.minScore ?? 2.2);
  const maxAlerts = Number(opts.maxAlerts) || 5;
  const dailySlots = parseDailySlots(opts.daily || '');
  const now = opts.now instanceof Date ? opts.now : new Date();

  const feedImpl = opts.feedImpl || runFeed;
  const pushImpl = opts.pushImpl || dispatchPush;

  const state = loadPushHistory(opts.historyPath || null);
  const feedReport = await feedImpl({
    hours,
    limit: Math.max(12, maxAlerts * 2),
    topics: opts.topics,
    learnHistory: opts.learnHistory !== false,
    profilePath: opts.profilePath || null,
    noLedger: Boolean(opts.noLedger),
  });

  // 1) Check scheduled daily clock slot
  let dailyBriefing = null;
  const slotCheck = shouldFireDailySlot(dailySlots, now, state.daily_fired);
  if (slotCheck.fire || opts.forceBriefing) {
    const saved = saveDailyBriefing(feedReport, { outDir: opts.briefingDir || null, lang: opts.lang || 'zh' });
    const title = `⏰ Wind.ai 定时情报播报 (${slotCheck.slot ? slotCheck.slot.label : 'Manual'})`;
    const deliveries = await pushImpl(
      { title, markdown: saved.markdown, items: feedReport.items.slice(0, 8), feedReport },
      { desktop: Boolean(opts.desktop), dryRun: Boolean(opts.dryRun) }
    );
    if (slotCheck.slotKey) state.daily_fired[slotCheck.slotKey] = now.toISOString();
    dailyBriefing = {
      slot: slotCheck.slot?.label || 'manual',
      path: saved.path,
      deliveries,
    };
  }

  // 2) Check breaking / cross-source resonance alerts (deduplicated against push-history)
  const freshAlerts = [];
  for (const item of feedReport.items || []) {
    const itemKey = String(item.url || item.title || '').toLowerCase().trim();
    if (!itemKey || state.pushed[itemKey]) continue;
    const isResonant = (item.resonance?.count || 0) >= 2;
    const isHighScore = Number(item.for_you_score || 0) >= minScore;
    if (isResonant || isHighScore) {
      freshAlerts.push({ ...item, _key: itemKey });
    }
    if (freshAlerts.length >= maxAlerts) break;
  }

  let alertDeliveries = [];
  if (freshAlerts.length > 0 && !opts.briefingOnly) {
    const alertTitle = freshAlerts.some((a) => (a.resonance?.count || 0) >= 2)
      ? `🔥 Wind.ai 突发跨源共振 (${freshAlerts.length} 条一手热瓜)`
      : `⚡ Wind.ai 重点关注动态 (${freshAlerts.length} 条)`;
    const markdown = formatBriefingMarkdown(
      { ...feedReport, items: freshAlerts },
      { title: alertTitle, lang: opts.lang || 'zh' }
    );
    alertDeliveries = await pushImpl(
      { title: alertTitle, markdown, items: freshAlerts },
      { desktop: Boolean(opts.desktop), dryRun: Boolean(opts.dryRun) }
    );
    for (const a of freshAlerts) {
      state.pushed[a._key] = { title: a.title, pushed_at: now.toISOString() };
    }
  }

  savePushHistory(state, opts.historyPath || null);

  return {
    schema: 'wind.watch-tick.v1',
    checked_at: now.toISOString(),
    candidates_scanned: feedReport.candidate_count ?? (feedReport.items?.length || 0),
    resonant_clusters: feedReport.resonant_clusters || [],
    new_alerts_count: freshAlerts.length,
    new_alerts: freshAlerts.map(({ _key, ...rest }) => rest),
    alert_deliveries: alertDeliveries,
    daily_briefing: dailyBriefing,
  };
}

/**
 * Start the live 7×24 Watch Clock Daemon in the terminal.
 */
export async function startWatchDaemon(opts = {}) {
  const intervalMin = Math.max(1, Number(opts.interval) || 15);
  const dailyStr = opts.daily || '09:00,21:00';
  let stopped = false;
  let timer = null;

  console.log(`\n⏰ WIND WATCH CLOCK STARTED`);
  console.log(`   Polling every ${intervalMin} min · Daily briefings: ${dailyStr} · Desktop notify: ${opts.desktop ? 'ON' : 'OFF'}`);
  console.log(`   Press Ctrl+C to stop.\n`);

  const tick = async () => {
    if (stopped) return;
    const stamp = new Date().toLocaleTimeString();
    try {
      const res = await runWatchTick({ ...opts, daily: dailyStr });
      console.log(
        `[${stamp}] Scanned ${res.candidates_scanned} items · New alerts: ${res.new_alerts_count} · Resonant clusters: ${res.resonant_clusters.length}${res.daily_briefing ? ` · Daily briefing saved -> ${res.daily_briefing.path}` : ''}`
      );
      for (const a of res.new_alerts) {
        const resTag = a.resonance?.count >= 2 ? `🔥[${a.resonance.sources.join('+')}]` : `[${String(a.source).toUpperCase()}]`;
        console.log(`   → ${resTag} ${a.title} (score ${a.for_you_score})`);
      }
    } catch (err) {
      console.error(`[${stamp}] Watch tick error: ${err.message}`);
    }
  };

  await tick();
  timer = setInterval(tick, intervalMin * 60_000);

  const shutdown = () => {
    stopped = true;
    if (timer) clearInterval(timer);
    console.log('\n⏹ Wind Watch Clock stopped cleanly.');
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
