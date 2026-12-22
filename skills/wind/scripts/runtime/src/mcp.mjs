/**
 * Wind.ai Zero-Dependency Stdio MCP Server (`wind mcp`)
 *
 * Implements JSON-RPC 2.0 Model Context Protocol over stdin/stdout (supports both
 * LSP Content-Length framing and newline-delimited JSON-RPC used by modern MCP hosts).
 * Works natively in Claude Code, Cursor, Codex, Windsurf, and Claude Desktop with 0 deps.
 *
 * Exposed tools:
 *   - wind_hot      : Live Drama & Controversy Radar (Top N hottest tech topics right now)
 *   - wind_sweep    : Federated live sweep (HN, GitHub, ArXiv, Bing/Baidu/Zhihu, Local, X/XHS)
 *   - wind_palette  : Side-by-side repo / URL / prior-art "调色盘" diff collector
 *   - wind_whois    : GitHub (.patch emails) + Semantic Scholar + ArXiv + HN identity probe
 *   - wind_recent   : Read local Chrome/Edge/Brave browsing history + ~/.wind/recent.jsonl
 *   - wind_compile  : Compile wind.dossier.v1 JSON into Dual Payloads (.wind.md + dossier.html)
 */

import { WIND_VERSION } from './utils.mjs';
import { runHot } from './hot.mjs';
import { runSweep } from './sweep.mjs';
import { runPalette } from './palette.mjs';
import { runWhois } from './whois.mjs';
import { readBrowserHistory, readPassiveFeed } from './providers/local.mjs';
import { validateDossier } from './compile.mjs';
import { saveCompiledPack } from './packs.mjs';

export const MCP_TOOLS = [
  {
    name: 'wind_hot',
    description: 'Scan HackerNews controversies, fast-rising GitHub repos, fresh ArXiv AI papers, and Zhihu/CN tech discussions to return the Top N hottest tech topics happening right now.',
    inputSchema: {
      type: 'object',
      properties: {
        hours: { type: 'number', description: 'Lookback window in hours (default: 24)' },
        top: { type: 'number', description: 'Number of top topics to return (default: 5)' },
      },
    },
  },
  {
    name: 'wind_sweep',
    description: 'Run a fast parallel federated live sweep across HackerNews (stories + pushback comments), GitHub (repos + issues), ArXiv/Semantic Scholar, Bing/Baidu/Zhihu, local browser memory, and optional X/Xiaohongshu.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (entity, claim, repo, paper, or drama topic)' },
        sources: { type: 'string', description: 'Optional comma-separated sources (hn,github,arxiv,reddit,local,web,x,xhs)' },
        since: { type: 'string', description: 'Optional recency filter like 24h, 72h, 7d' },
        limit: { type: 'number', description: 'Max signals per source (default: 8)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'wind_palette',
    description: 'Build side-by-side "Palette" (调色盘) comparison evidence between two GitHub repos, URLs, or a target and live prior art (recursive file tree overlap, dependencies, license mismatch, commit history).',
    inputSchema: {
      type: 'object',
      properties: {
        target_a: { type: 'string', description: 'Primary target (owner/repo, URL, or topic)' },
        target_b: { type: 'string', description: 'Optional comparison target (prior art repo or URL)' },
      },
      required: ['target_a'],
    },
  },
  {
    name: 'wind_whois',
    description: 'Probe identity & hard receipts for a GitHub handle, owner/repo, or researcher: profile metadata, repos, commit .patch real emails, Semantic Scholar/ArXiv publications, and HN mentions.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'GitHub handle, owner/repo, or author name' },
      },
      required: ['target'],
    },
  },
  {
    name: 'wind_recent',
    description: 'Read the user’s local Chrome/Edge/Brave recent browsing history (safe read-only temp copy) and passive capture feed (~/.wind/recent.jsonl).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword filter' },
        hours: { type: 'number', description: 'Lookback window in hours (default: 72)' },
        limit: { type: 'number', description: 'Max items (default: 20)' },
      },
    },
  },
  {
    name: 'wind_compile',
    description: 'Validate (with strict evidence-lock & anti-RLHF-slop checks) and compile a wind.dossier.v1 JSON object into Dual Payloads: .wind.md (AI Context Pack) + interactive dossier.html (with 1-click PNG Share Card).',
    inputSchema: {
      type: 'object',
      properties: {
        dossier: { type: 'object', description: 'wind.dossier.v1 JSON object' },
        strict: { type: 'boolean', description: 'Enforce strict evidence-lock & anti-slop rules (default: true)' },
        global: { type: 'boolean', description: 'Save to ~/.wind/packs instead of ./.wind/packs' },
      },
      required: ['dossier'],
    },
  },
];

export async function executeMcpTool(toolName, args = {}) {
  switch (toolName) {
    case 'wind_hot':
      return runHot({ hours: Number(args.hours) || 24, top: Number(args.top) || 5 });
    case 'wind_sweep':
      if (!args.query) throw new Error('query is required');
      return runSweep(args.query, {
        sources: args.sources,
        since: args.since,
        limit: Number(args.limit) || 8,
      });
    case 'wind_palette':
      if (!args.target_a) throw new Error('target_a is required');
      return runPalette(args.target_a, args.target_b || null);
    case 'wind_whois':
      if (!args.target) throw new Error('target is required');
      return runWhois(args.target);
    case 'wind_recent': {
      const query = args.query || '';
      const hours = Number(args.hours) || 72;
      const limit = Number(args.limit) || 20;
      const [feed, hist] = await Promise.all([
        Promise.resolve(readPassiveFeed({ query, limit })),
        readBrowserHistory({ query, hours, limit }),
      ]);
      return {
        schema: 'wind.recent.v1',
        query,
        hours,
        items: [...feed, ...hist].slice(0, limit),
      };
    }
    case 'wind_compile': {
      if (!args.dossier || typeof args.dossier !== 'object') {
        throw new Error('dossier object is required');
      }
      const strict = args.strict !== false;
      const check = validateDossier(args.dossier, { strict });
      if (!check.ok) {
        return { ok: false, errors: check.errors, warnings: check.warnings };
      }
      const saved = saveCompiledPack(args.dossier, { global: Boolean(args.global) });
      return {
        ok: true,
        slug: saved.slug,
        ai_context_pack: saved.mdPath,
        human_dossier_html: saved.htmlPath,
        dossier_json: saved.jsonPath,
        warnings: check.warnings,
      };
    }
    default:
      throw new Error(`Unknown Wind MCP tool: ${toolName}`);
  }
}

export async function handleJsonRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;

  // Notifications have no id and expect no response
  if (method === 'notifications/initialized' || id === undefined) {
    return null;
  }

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'wind-ai', version: WIND_VERSION },
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const data = await executeMcpTool(toolName, toolArgs);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          isError: data && data.ok === false ? true : false,
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32000, message: err.message || String(err) },
    };
  }
}

/**
 * Start the stdio JSON-RPC loop (auto-detects newline-delimited JSON vs Content-Length framing).
 */
export function startMcpServer() {
  let buffer = Buffer.alloc(0);
  let useContentLength = false;

  function writeMessage(payload) {
    const json = JSON.stringify(payload);
    if (useContentLength) {
      const bytes = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${bytes}\r\n\r\n${json}`);
    } else {
      process.stdout.write(json + '\n');
    }
  }

  async function processBuffer() {
    while (buffer.length > 0) {
      const head = buffer.toString('utf8', 0, Math.min(buffer.length, 64));
      if (/^Content-Length:\s*\d+/i.test(head)) {
        useContentLength = true;
        const sepIdx = buffer.indexOf('\r\n\r\n');
        if (sepIdx === -1) return;
        const headerStr = buffer.toString('utf8', 0, sepIdx);
        const lenMatch = headerStr.match(/Content-Length:\s*(\d+)/i);
        if (!lenMatch) return;
        const bodyLen = Number(lenMatch[1]);
        const total = sepIdx + 4 + bodyLen;
        if (buffer.length < total) return;
        const raw = buffer.toString('utf8', sepIdx + 4, total);
        buffer = buffer.subarray(total);
        try {
          const reply = await handleJsonRpcMessage(JSON.parse(raw));
          if (reply) writeMessage(reply);
        } catch {}
      } else {
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx === -1) return;
        const line = buffer.toString('utf8', 0, nlIdx).trim();
        buffer = buffer.subarray(nlIdx + 1);
        if (!line) continue;
        try {
          const reply = await handleJsonRpcMessage(JSON.parse(line));
          if (reply) writeMessage(reply);
        } catch {}
      }
    }
  }

  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    processBuffer();
  });
}
