#!/usr/bin/env node
/**
 * Wind.ai CLI (`wind`) — Give your AI the same live internet speed as you.
 *
 * Commands:
 *   wind sweep <query> [--sources hn,github,arxiv,reddit,local,x,xhs,web] [--since 72h] [--limit 8] [--save] [--json]
 *   wind palette <targetA> [targetB] [--json]
 *   wind whois <handle-or-repo-or-name> [--json]
 *   wind recent [--query <q>] [--hours 72] [--limit 30] [--json]
 *   wind ingest <file-or-url> [--source chat|note|web] [--title <title>]
 *   wind compile <dossier.json> [--out-dir <dir>] [--global] [--open]
 *   wind render <dossier.json> [--out <file.html>] [--open]
 *   wind packs [list | show <slug>] [--global]
 *   wind doctor
 *   wind config set <key> <value>
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import {
  WIND_VERSION,
  parseArgs,
  readJsonFile,
  saveConfig,
  loadConfig,
  getSetting,
  getWindHome,
  ensureWindHome,
  slugify,
} from '../src/utils.mjs';
import { runHot } from '../src/hot.mjs';
import { runSweep, PROVIDERS } from '../src/sweep.mjs';
import { runPalette } from '../src/palette.mjs';
import { runWhois } from '../src/whois.mjs';
import { startMcpServer } from '../src/mcp.mjs';
import { compileDossierHtml, compileContextPackMarkdown, validateDossier } from '../src/compile.mjs';
import { saveCompiledPack, listPacks, readPackMarkdown } from '../src/packs.mjs';
import {
  readBrowserHistory,
  readPassiveFeed,
  appendPassiveFeed,
  detectBrowserHistoryPaths,
} from '../src/providers/local.mjs';
import { readUrl } from '../src/providers/web.mjs';

function openInBrowser(filePath) {
  const abs = path.resolve(filePath);
  if (process.platform === 'win32') {
    execFile('cmd', ['/c', 'start', '', abs], () => {});
  } else if (process.platform === 'darwin') {
    execFile('open', [abs], () => {});
  } else {
    execFile('xdg-open', [abs], () => {});
  }
}

function printHelp() {
  console.log(`
wind v${WIND_VERSION} — Give your AI the same live internet speed as you.

USAGE
  wind <command> [args] [flags]

COMMANDS
  hot                         Live Drama & Controversy Radar — Top N hottest tech topics right now
    --hours <n>               Lookback window in hours (default: 24)
    --top <n>                 Number of topics to surface (default: 5)
    --pretty                  Human-readable radar board (default: JSON)

  sweep <query>               Federated live sweep (HN + GitHub + ArXiv + Reddit + Local + Web + optional X/XHS)
    --sources <list>          Comma-separated sources (default: all available)
    --since <window>          Recency filter, e.g. 1h, 24h, 72h, 7d
    --limit <n>               Max items per source (default: 8)
    --save                    Persist raw sweep bundle to ~/.wind/sweeps/<slug>.json
    --json                    Output raw JSON (default for agent consumption)
    --pretty                  Output human-readable terminal summary

  palette <targetA> [targetB] Deep side-by-side "调色盘" probe (recursive file tree, deps, license, commits)
  whois <target>              GitHub (.patch emails) + Academic (Semantic Scholar/ArXiv) + HN probe
  recent                      Read your local Chrome/Edge/Brave recent history + ~/.wind/recent.jsonl
    --query <q>               Filter recent items by keyword
    --hours <n>               Lookback window in hours (default: 72)
    --limit <n>               Max items (default: 25)

  ingest <file-or-url>        Ingest a WeChat/Slack chat export, markdown note, or URL into ~/.wind/recent.jsonl
    --source <name>           Tag source (default: chat_drop or web)
    --title <title>           Custom title

  compile <dossier.json>      Compile Dual Payload: .wind.md (AI Pack) + .dossier.html (Hammer Pack + PNG Cards)
    --strict                  Enforce strict evidence-lock & anti-RLHF-slop validation
    --out-dir <dir>           Output directory (default: ./.wind/packs)
    --global                  Write to ~/.wind/packs instead of ./.wind/packs
    --open                    Open generated dossier.html in default browser

  render <dossier.json>       Render standalone dossier.html (or .wind.md with --md)
    --out <file>              Output path
    --md                      Render AI Context Pack markdown instead of HTML
    --open                    Open in browser

  packs [list | show <slug>]  List compiled Wind Packs or print a pack's .wind.md to stdout
  mcp                         Start zero-dependency stdio MCP server (Claude Code / Cursor / Codex / Claude Desktop)
  doctor                      Check runtime, detected browsers, configured API keys & gateway
  config set <key> <value>    Save setting to ~/.wind/config.json (e.g. windApiUrl, socialDataApiKey)

EXAMPLES
  wind hot --pretty
  wind sweep "Junhan Sun JEPA" --since 7d --pretty
  wind palette trypear/pearai-submodule continuedev/continue
  wind whois DavidSunok
  wind recent --hours 24 --pretty
  wind compile examples/junhan-sun-jepa-live-check.json --strict --open
  wind mcp
`);
}

function printSweepPretty(bundle) {
  console.log(`\n⚡ WIND SWEEP :: "${bundle.query}" (${bundle.total_items} signals in ${bundle.duration_ms}ms)\n`);
  const srcParts = Object.entries(bundle.sources).map(([k, v]) => {
    if (v.status === 'ok') return `${k}:${v.count}`;
    if (v.status === 'unconfigured') return `${k}:off`;
    return `${k}:err`;
  });
  console.log(`  Sources : ${srcParts.join(' · ')}`);
  console.log(
    `  Signals : primary=${bundle.signal_breakdown.primary_or_launch} | pushback=${bundle.signal_breakdown.comment_pushback} | local_memory=${bundle.signal_breakdown.user_browsing_memory}\n`
  );

  for (const item of bundle.items.slice(0, 20)) {
    const ts = item.published_at ? item.published_at.slice(0, 16).replace('T', ' ') : 'no-date         ';
    console.log(`  [${item.source.toUpperCase()}/${item.kind}] ${ts} · ${item.title}`);
    if (item.url) console.log(`    ↳ ${item.url}`);
    if (item.snippet) console.log(`    ${item.snippet.slice(0, 180)}`);
    console.log('');
  }

  const seeds = bundle.hop2_seeds;
  if (seeds.github_repos.length || seeds.arxiv_ids.length || seeds.handles.length) {
    console.log('  Hop-2 Seeds detected:');
    if (seeds.github_repos.length) console.log(`    Repos  : ${seeds.github_repos.join(', ')}`);
    if (seeds.arxiv_ids.length) console.log(`    ArXiv  : ${seeds.arxiv_ids.join(', ')}`);
    if (seeds.handles.length) console.log(`    Handles: ${seeds.handles.join(', ')}`);
    console.log('');
  }
}

function printHotPretty(report) {
  console.log(`\n🔥 WIND HOT RADAR :: Top ${report.top.length} Live Tech Topics (last ${report.window_hours}h · ${report.duration_ms}ms)\n`);
  const srcLine = Object.entries(report.sources)
    .map(([k, v]) => (v.status === 'ok' ? `${k}:${v.count}` : `${k}:err`))
    .join(' · ');
  console.log(`  Sources : ${srcLine}\n`);

  for (const item of report.top) {
    console.log(`  #${item.rank} [${item.category}] ${item.title}`);
    console.log(`     Heat : ${item.why_hot}`);
    console.log(`     URL  : ${item.url}`);
    console.log(`     Next : ${item.next_command}\n`);
  }
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];

  if (cmd === 'version' || flags.version || flags.v) {
    console.log(WIND_VERSION);
    process.exit(0);
  }
  if (!cmd || cmd === 'help' || flags.help || flags.h) {
    printHelp();
    process.exit(0);
  }

  if (cmd === 'mcp') {
    startMcpServer();
    return;
  }

  if (cmd === 'hot') {
    const hours = Number(flags.hours) || 24;
    const top = Number(flags.top) || 5;
    const report = await runHot({ hours, top });
    if (flags.pretty) {
      printHotPretty(report);
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
    return;
  }

  if (cmd === 'sweep') {
    const query = positionals.slice(1).join(' ').trim();
    if (!query) {
      console.error('Error: `wind sweep <query>` requires a query.');
      process.exit(1);
    }
    const bundle = await runSweep(query, {
      sources: flags.sources,
      since: flags.since,
      limit: flags.limit,
      hours: flags.hours,
      gateway: flags.gateway,
      localOnly: Boolean(flags['local-only']),
    });
    if (flags.save) {
      const home = ensureWindHome();
      const outPath = path.join(home, 'sweeps', `${slugify(query)}.json`);
      fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2) + '\n', 'utf8');
      bundle.saved_to = outPath;
    }
    if (flags.pretty) {
      printSweepPretty(bundle);
    } else {
      console.log(JSON.stringify(bundle, null, 2));
    }
    return;
  }

  if (cmd === 'palette') {
    const targetA = positionals[1];
    const targetB = positionals[2] || null;
    if (!targetA) {
      console.error('Error: `wind palette <targetA> [targetB]` requires at least one target.');
      process.exit(1);
    }
    const res = await runPalette(targetA, targetB);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'whois') {
    const target = positionals.slice(1).join(' ').trim();
    if (!target) {
      console.error('Error: `wind whois <handle|repo|name>` requires a target.');
      process.exit(1);
    }
    const res = await runWhois(target);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'recent') {
    const query = flags.query || flags.q || positionals.slice(1).join(' ').trim() || '';
    const hours = Number(flags.hours) || 72;
    const limit = Number(flags.limit) || 25;
    const [feed, history] = await Promise.all([
      Promise.resolve(readPassiveFeed({ query, limit })),
      readBrowserHistory({ query, hours, limit, customPath: flags.db || null }),
    ]);
    const payload = {
      schema: 'wind.recent.v1',
      query,
      hours,
      browsers_detected: detectBrowserHistoryPaths().map((b) => b.browser),
      passive_feed_count: feed.length,
      browser_history_count: history.length,
      items: [...feed, ...history].slice(0, limit),
    };
    if (flags.pretty) {
      console.log(`\n🧭 WIND RECENT MEMORY (${payload.items.length} items, last ${hours}h)\n`);
      for (const it of payload.items) {
        const ts = it.published_at ? it.published_at.slice(0, 16).replace('T', ' ') : 'no-date         ';
        console.log(`  [${it.source}] ${ts} · ${it.title}`);
        if (it.url) console.log(`    ↳ ${it.url}`);
      }
      console.log('');
    } else {
      console.log(JSON.stringify(payload, null, 2));
    }
    return;
  }

  if (cmd === 'ingest') {
    const target = positionals[1];
    if (!target) {
      console.error('Error: `wind ingest <file-or-url>` requires a path or URL.');
      process.exit(1);
    }
    let rec;
    if (/^https?:\/\//i.test(target)) {
      const page = await readUrl(target);
      rec = appendPassiveFeed({
        source: flags.source || 'web_ingest',
        kind: 'captured_page',
        title: flags.title || page.title,
        url: target,
        text: page.full_text || page.snippet,
        signal_role: 'user_browsing_memory',
      });
    } else {
      const abs = path.resolve(target);
      if (!fs.existsSync(abs)) {
        console.error(`Error: file not found: ${abs}`);
        process.exit(1);
      }
      const raw = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '');
      rec = appendPassiveFeed({
        source: flags.source || 'chat_drop',
        kind: 'ingested_file',
        title: flags.title || path.basename(abs),
        url: `file://${abs}`,
        text: raw,
        signal_role: 'private_group_intel',
      });
    }
    console.log(JSON.stringify({ ok: true, ingested: { id: rec.id, title: rec.title, chars: rec.text.length, feed: path.join(getWindHome(), 'recent.jsonl') } }, null, 2));
    return;
  }

  if (cmd === 'compile') {
    const input = positionals[1];
    if (!input) {
      console.error('Error: `wind compile <dossier.json>` requires a JSON file (or `-` for stdin).');
      process.exit(1);
    }
    const raw = input === '-'
      ? JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''))
      : readJsonFile(path.resolve(input));
    const check = validateDossier(raw, { strict: Boolean(flags.strict) });
    if (!check.ok) {
      console.error(JSON.stringify({ ok: false, errors: check.errors, warnings: check.warnings }, null, 2));
      process.exit(1);
    }
    const saved = saveCompiledPack(raw, {
      outDir: flags['out-dir'],
      global: Boolean(flags.global),
      slug: flags.slug,
    });
    if (flags.open) openInBrowser(saved.htmlPath);
    console.log(JSON.stringify({
      ok: true,
      slug: saved.slug,
      ai_context_pack: saved.mdPath,
      human_dossier_html: saved.htmlPath,
      dossier_json: saved.jsonPath,
      warnings: check.warnings,
    }, null, 2));
    return;
  }

  if (cmd === 'render') {
    const input = positionals[1];
    if (!input) {
      console.error('Error: `wind render <dossier.json>` requires a JSON file.');
      process.exit(1);
    }
    const absIn = path.resolve(input);
    const data = readJsonFile(absIn);
    if (flags.md) {
      const md = compileContextPackMarkdown(data);
      if (flags.out) {
        fs.writeFileSync(path.resolve(flags.out), md + '\n', 'utf8');
        console.log(JSON.stringify({ ok: true, out: path.resolve(flags.out) }));
      } else {
        process.stdout.write(md + '\n');
      }
      return;
    }
    const html = compileDossierHtml(data);
    const outPath = flags.out
      ? path.resolve(flags.out)
      : absIn.replace(/\.json$/i, '.html');
    fs.writeFileSync(outPath, html, 'utf8');
    if (flags.open) openInBrowser(outPath);
    console.log(JSON.stringify({ ok: true, out: outPath }));
    return;
  }

  if (cmd === 'packs') {
    const sub = positionals[1] || 'list';
    if (sub === 'show') {
      const slug = positionals[2];
      if (!slug) {
        console.error('Error: `wind packs show <slug>` requires a slug.');
        process.exit(1);
      }
      const pack = readPackMarkdown(slug, { global: Boolean(flags.global), outDir: flags['out-dir'] });
      process.stdout.write(pack.content);
      return;
    }
    const items = listPacks({ global: Boolean(flags.global), outDir: flags['out-dir'] });
    console.log(JSON.stringify({ count: items.length, packs: items }, null, 2));
    return;
  }

  if (cmd === 'config') {
    const sub = positionals[1];
    if (sub === 'set' && positionals[2] && positionals[3] !== undefined) {
      const updated = saveConfig({ [positionals[2]]: positionals[3] });
      const masked = Object.fromEntries(
        Object.entries(updated).map(([k, v]) => [k, /key|token/i.test(k) ? `${String(v).slice(0, 4)}••••` : v])
      );
      console.log(JSON.stringify({ ok: true, config: masked }, null, 2));
      return;
    }
    const cfg = loadConfig();
    const masked = Object.fromEntries(
      Object.entries(cfg).map(([k, v]) => [k, /key|token/i.test(k) ? `${String(v).slice(0, 4)}••••` : v])
    );
    console.log(JSON.stringify({ path: path.join(getWindHome(), 'config.json'), config: masked }, null, 2));
    return;
  }

  if (cmd === 'doctor') {
    let sqliteAvailable = false;
    try {
      await import('node:sqlite');
      sqliteAvailable = true;
    } catch {}
    const browsers = detectBrowserHistoryPaths();
    const feedPath = path.join(getWindHome(), 'recent.jsonl');
    const report = {
      wind_version: WIND_VERSION,
      node_version: process.version,
      platform: process.platform,
      node_sqlite_builtin: sqliteAvailable,
      wind_home: getWindHome(),
      passive_feed_exists: fs.existsSync(feedPath),
      browsers_detected: browsers.map((b) => ({ browser: b.browser, path: b.file })),
      providers: {
        hn: 'ready (zero-auth)',
        github: getSetting('GITHUB_TOKEN', 'githubToken') ? 'ready (authenticated)' : 'ready (public unauthenticated)',
        arxiv_semantic_scholar: 'ready (zero-auth)',
        reddit: 'best-effort (public JSON; may be rate-limited without proxy)',
        web_jina: getSetting('TAVILY_API_KEY', 'tavilyApiKey') ? 'ready (Tavily + Bing + Baidu + Direct HTML)' : 'ready (Bing RSS + Baidu + Direct HTML + Jina)',
        x: PROVIDERS.x.isConfigured() ? 'ready (SocialData/TwitterAPI.io)' : 'unconfigured (optional: set SOCIALDATA_API_KEY or WIND_API_URL)',
        xhs: PROVIDERS.xhs.isConfigured() ? 'ready (TikHub)' : 'unconfigured (optional: set TIKHUB_API_KEY or WIND_API_URL)',
        we2api: getSetting('WE2API_URL', 'we2apiUrl') ? 'ready' : 'unconfigured (optional: set WE2API_URL)',
        cloud_gateway: getSetting('WIND_API_URL', 'windApiUrl') || 'local-only (zero-config)',
      },
    };
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.error(`Unknown command: ${cmd}. Run \`wind --help\` for usage.`);
  process.exit(1);
}

main().catch((err) => {
  console.error(`Wind error: ${err.message}`);
  process.exit(1);
});
