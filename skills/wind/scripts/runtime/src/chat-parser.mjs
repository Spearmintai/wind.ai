/**
 * Universal Private Chat Export Parser (`src/chat-parser.mjs`)
 *
 * Parses WeChat merged-forward / exported txt, Slack JSON, Discord JSON, Telegram JSON,
 * ChatGPT `conversations.json`, Claude exports, and generic chat logs into structured
 * timestamped messages + Wind-normalized Signal chunks for `wind ingest`.
 */

import crypto from 'node:crypto';
import { toIsoTime, clipText } from './utils.mjs';

export function detectChatFormat(rawText, filename = '') {
  const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
  const ext = String(filename || '').toLowerCase();

  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        if (parsed[0]?.mapping) return 'chatgpt_json';
        if (parsed[0]?.chat_messages) return 'claude_json';
        if (parsed[0]?.ts && (parsed[0]?.text !== undefined || parsed[0]?.user)) return 'slack_json';
      } else if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.messages)) {
          if (parsed.messages[0]?.author?.name || parsed.guild || parsed.channel) return 'discord_json';
          if (parsed.messages[0]?.from !== undefined || parsed.type === 'personal_chat' || parsed.type === 'public_supergroup') return 'telegram_json';
        }
        if (Array.isArray(parsed.history) && parsed.history[0]?.messages) return 'chatbot_ui_json';
      }
    } catch {
      // Not valid JSON, fall through to text heuristics
    }
  }

  // WeChat desktop copy-paste: Name\n2026年12月15日 13:18\nContent OR Name 2026-12-15 13:18:05
  if (
    /\d{4}年\d{1,2}月\d{1,2}日\s+\d{1,2}:\d{2}/.test(text) ||
    /^[^\n]{1,40}\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/m.test(text) ||
    /^\[\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?\]/m.test(text)
  ) {
    return 'wechat_txt';
  }

  return ext.endsWith('.json') ? 'generic_json' : 'generic_text';
}

function parseCnDate(str) {
  const m = String(str || '').match(/(\d{4})年(\d{1,2})月(\d{1,2})日\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const [, y, mo, d, h, mi, s = '00'] = m;
    return toIsoTime(`${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T${h.padStart(2, '0')}:${mi}:${s}+08:00`);
  }
  return toIsoTime(str);
}

function parseWeChatText(text) {
  const lines = text.split(/\r?\n/);
  const messages = [];
  let cur = null;

  const pushCur = () => {
    if (cur && cur.text.trim()) {
      cur.text = cur.text.trim();
      messages.push(cur);
    }
    cur = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Pattern 1: "Sender 2026-12-15 13:18:05" or "Sender 2026年12月15日 13:18"
    const inlineMatch = line.match(/^(.{1,40}?)\s+(\d{4}[年\-/]\d{1,2}[月\-/]\d{1,2}日?\s+\d{1,2}:\d{2}(?::\d{2})?)$/);
    if (inlineMatch) {
      pushCur();
      cur = {
        id: `wx-${messages.length}`,
        sender: inlineMatch[1].trim(),
        timestamp: parseCnDate(inlineMatch[2]),
        text: '',
        room: 'wechat',
      };
      continue;
    }

    // Pattern 2: "[2026-12-15 13:18] Sender: message"
    const bracketMatch = line.match(/^\[(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\]\s*([^:：]{1,40})[:：]\s*(.*)$/);
    if (bracketMatch) {
      pushCur();
      cur = {
        id: `wx-${messages.length}`,
        sender: bracketMatch[2].trim(),
        timestamp: parseCnDate(bracketMatch[1]),
        text: bracketMatch[3] || '',
        room: 'wechat',
      };
      continue;
    }

    // Pattern 3: Desktop WeChat copy-paste (Sender on line i, Chinese date on line i+1)
    const nextLine = (lines[i + 1] || '').trim();
    if (
      line.length <= 40 &&
      !/^\d{4}年/.test(line) &&
      /^\d{4}年\d{1,2}月\d{1,2}日\s+\d{1,2}:\d{2}/.test(nextLine)
    ) {
      pushCur();
      cur = {
        id: `wx-${messages.length}`,
        sender: line,
        timestamp: parseCnDate(nextLine),
        text: '',
        room: 'wechat',
      };
      i++; // consume timestamp line
      continue;
    }

    if (cur) {
      cur.text += (cur.text ? '\n' : '') + line;
    }
  }
  pushCur();
  return messages;
}

function parseJsonChats(rawText, format) {
  const data = JSON.parse(rawText.replace(/^\uFEFF/, ''));
  const messages = [];

  if (format === 'slack_json' && Array.isArray(data)) {
    for (const m of data) {
      if (!m?.text) continue;
      messages.push({
        id: `slack-${m.ts || messages.length}`,
        sender: m.user_profile?.real_name || m.username || m.user || 'slack_user',
        timestamp: m.ts ? toIsoTime(Number(m.ts) * 1000) : null,
        text: String(m.text),
        room: 'slack',
      });
    }
  } else if (format === 'discord_json' && Array.isArray(data?.messages)) {
    const room = data.channel?.name || 'discord';
    for (const m of data.messages) {
      if (!m?.content) continue;
      messages.push({
        id: `discord-${m.id || messages.length}`,
        sender: m.author?.nickname || m.author?.name || 'discord_user',
        timestamp: toIsoTime(m.timestamp),
        text: String(m.content),
        room,
      });
    }
  } else if (format === 'telegram_json' && Array.isArray(data?.messages)) {
    const room = data.name || 'telegram';
    for (const m of data.messages) {
      const text = Array.isArray(m.text)
        ? m.text.map((x) => (typeof x === 'string' ? x : x.text || '')).join('')
        : String(m.text || '');
      if (!text.trim()) continue;
      messages.push({
        id: `tg-${m.id || messages.length}`,
        sender: m.from || 'tg_user',
        timestamp: toIsoTime(m.date || (m.date_unixtime ? Number(m.date_unixtime) * 1000 : null)),
        text: text.trim(),
        room,
      });
    }
  } else if (format === 'chatgpt_json' && Array.isArray(data)) {
    for (const convo of data) {
      const room = convo.title || 'chatgpt';
      for (const node of Object.values(convo.mapping || {})) {
        const msg = node?.message;
        const parts = msg?.content?.parts;
        const text = Array.isArray(parts) ? parts.filter((p) => typeof p === 'string').join('\n') : '';
        if (!text.trim()) continue;
        messages.push({
          id: `gpt-${msg.id || messages.length}`,
          sender: msg.author?.role || 'user',
          timestamp: toIsoTime(msg.create_time),
          text: text.trim(),
          room,
        });
      }
    }
  } else if (format === 'claude_json' && Array.isArray(data)) {
    for (const convo of data) {
      const room = convo.name || 'claude';
      for (const m of convo.chat_messages || []) {
        const text = m.text || (Array.isArray(m.content) ? m.content.map((c) => c.text || '').join('\n') : '');
        if (!text.trim()) continue;
        messages.push({
          id: `claude-${m.uuid || messages.length}`,
          sender: m.sender || 'user',
          timestamp: toIsoTime(m.created_at),
          text: text.trim(),
          room,
        });
      }
    }
  } else if (format === 'chatbot_ui_json' && Array.isArray(data?.history)) {
    for (const h of data.history) {
      for (const m of h.messages || []) {
        const text = typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
        if (!text.trim()) continue;
        messages.push({
          id: `ui-${messages.length}`,
          sender: m.role || 'user',
          timestamp: null,
          text: text.trim(),
          room: h.name || 'chat',
        });
      }
    }
  }

  return messages;
}

/**
 * Parse any supported chat export into structured messages + grouped Wind Signal chunks.
 */
export function parseChatExport(rawText, { filename = '', sourceHint = null } = {}) {
  const cleanText = String(rawText || '').replace(/^\uFEFF/, '');
  const format = sourceHint || detectChatFormat(cleanText, filename);

  let messages = [];
  if (format === 'wechat_txt') {
    messages = parseWeChatText(cleanText);
  } else if (format.endsWith('_json')) {
    try {
      messages = parseJsonChats(cleanText, format);
    } catch {
      messages = [];
    }
  }

  if (messages.length === 0 && cleanText.trim()) {
    messages = [{
      id: 'txt-0',
      sender: 'note',
      timestamp: new Date().toISOString(),
      text: cleanText.trim(),
      room: filename || 'generic',
    }];
  }

  // Participant stats + URL extraction + time bounds
  const pCounts = new Map();
  const urls = new Set();
  const timestamps = [];

  for (const m of messages) {
    pCounts.set(m.sender, (pCounts.get(m.sender) || 0) + 1);
    if (m.timestamp) timestamps.push(m.timestamp);
    for (const u of m.text.matchAll(/https?:\/\/[^\s"'<>)\]]+/gi)) {
      urls.add(u[0]);
    }
  }

  timestamps.sort();
  const participants = [...pCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  // Group into readable Signal chunks (up to 15 messages per chunk so large 2,000-line group chats index cleanly!)
  const chunkSize = messages.length > 30 ? 15 : Math.max(1, messages.length);
  const signals = [];
  const fileHash = crypto.createHash('sha1').update(cleanText.slice(0, 2000)).digest('hex').slice(0, 8);

  for (let i = 0; i < messages.length; i += chunkSize) {
    const slice = messages.slice(i, i + chunkSize);
    const body = slice
      .map((m) => `${m.timestamp ? `[${m.timestamp.slice(0, 16).replace('T', ' ')}] ` : ''}${m.sender}: ${m.text}`)
      .join('\n');
    const speakers = [...new Set(slice.map((m) => m.sender))].slice(0, 4).join(', ');
    signals.push({
      source: format.startsWith('wechat') ? 'wechat' : format.replace(/_json$|_txt$/, ''),
      kind: 'group_chat',
      id: `chat-${fileHash}-${i}`,
      title: `[${slice[0].room || filename || 'Chat'}] ${speakers} (${slice.length} msgs)`,
      author: speakers,
      published_at: slice[slice.length - 1].timestamp || slice[0].timestamp || new Date().toISOString(),
      url: filename ? `file://${filename}#chunk-${i}` : '',
      snippet: clipText(body, 1200),
      full_text: body.slice(0, 10_000),
      metrics: { messages: slice.length, format },
      signal_role: 'private_group_intel',
    });
  }

  return {
    format,
    message_count: messages.length,
    participants: participants.slice(0, 30),
    time_range: {
      start: timestamps[0] || null,
      end: timestamps[timestamps.length - 1] || null,
    },
    extracted_urls: [...urls].slice(0, 50),
    messages,
    signals,
  };
}
