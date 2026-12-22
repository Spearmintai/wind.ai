/**
 * Multi-Channel Push Dispatcher & Daily Briefing Formatter (`src/notifier.mjs`)
 *
 * Delivers Wind Breaking Alerts & Scheduled Daily Briefings to:
 *   - Feishu / Lark Bot Webhook (`FEISHU_WEBHOOK_URL` / `feishuWebhook`)
 *   - WeCom / 企业微信 Bot Webhook (`WECOM_WEBHOOK_URL` / `wecomWebhook`)
 *   - DingTalk Bot Webhook (`DINGTALK_WEBHOOK_URL` / `dingtalkWebhook`)
 *   - Telegram Bot (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`)
 *   - Discord Webhook (`DISCORD_WEBHOOK_URL`)
 *   - Slack Webhook (`SLACK_WEBHOOK_URL`)
 *   - Generic JSON Webhook (`WIND_WEBHOOK_URL`)
 *   - Native Local OS Desktop Notification (Windows / macOS / Linux, zero deps)
 */

import { execFile } from 'node:child_process';
import { fetchWithTimeout, getSetting, clipText } from './utils.mjs';

export function listConfiguredChannels() {
  const channels = [
    { name: 'feishu', ready: Boolean(getSetting('FEISHU_WEBHOOK_URL', 'feishuWebhook')), env: 'FEISHU_WEBHOOK_URL' },
    { name: 'wecom', ready: Boolean(getSetting('WECOM_WEBHOOK_URL', 'wecomWebhook')), env: 'WECOM_WEBHOOK_URL' },
    { name: 'dingtalk', ready: Boolean(getSetting('DINGTALK_WEBHOOK_URL', 'dingtalkWebhook')), env: 'DINGTALK_WEBHOOK_URL' },
    {
      name: 'telegram',
      ready: Boolean(getSetting('TELEGRAM_BOT_TOKEN', 'telegramBotToken') && getSetting('TELEGRAM_CHAT_ID', 'telegramChatId')),
      env: 'TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID',
    },
    { name: 'discord', ready: Boolean(getSetting('DISCORD_WEBHOOK_URL', 'discordWebhook')), env: 'DISCORD_WEBHOOK_URL' },
    { name: 'slack', ready: Boolean(getSetting('SLACK_WEBHOOK_URL', 'slackWebhook')), env: 'SLACK_WEBHOOK_URL' },
    { name: 'webhook', ready: Boolean(getSetting('WIND_WEBHOOK_URL', 'windWebhook')), env: 'WIND_WEBHOOK_URL' },
    { name: 'desktop', ready: true, env: 'native OS notification (--desktop)' },
  ];
  return channels;
}

/**
 * Format a Feed / Breaking Alert report into crisp Markdown for daily briefings & chat bots.
 */
export function formatBriefingMarkdown(feedReport, { title = null, lang = 'zh' } = {}) {
  const items = feedReport?.items || [];
  const clusters = feedReport?.resonant_clusters || [];
  const stamp = (feedReport?.generated_at || new Date().toISOString()).slice(0, 16).replace('T', ' ');
  const heading = title || (lang === 'zh'
    ? `⚡ Wind.ai 每日一线情报速递 (${stamp} UTC)`
    : `⚡ Wind.ai Live Intelligence Briefing (${stamp} UTC)`);

  const lines = [`# ${heading}`, ''];

  if (clusters.length > 0) {
    lines.push(lang === 'zh' ? '## 🔥 跨平台共振异动（全网多源同时引爆）' : '## 🔥 Cross-Source Resonance');
    for (const c of clusters.slice(0, 4)) {
      lines.push(`- **${c.cluster_key}** — ${c.sources.join(' + ')} (${c.titles.length} hits)`);
    }
    lines.push('');
  }

  lines.push(lang === 'zh' ? '## 📰 为你精选 Top 情报' : '## 📰 Top For-You Signals');
  for (const item of items.slice(0, 10)) {
    const badge = item.resonance?.count >= 2 ? `🔥[${item.resonance.sources.join('+')}]` : `[${String(item.source || 'web').toUpperCase()}]`;
    const score = item.for_you_score !== undefined ? ` · score ${item.for_you_score}` : '';
    lines.push(`${item.rank || '•'}. ${badge} **${item.title}**${score}`);
    if (item.why_hot) lines.push(`   - ${clipText(item.why_hot, 140)}`);
    if (item.match_reasons?.length) lines.push(`   - 推荐理由: ${item.match_reasons.join(' | ')}`);
    if (item.url) lines.push(`   - ${item.url}`);
  }

  lines.push('');
  lines.push(`> Run \`wind sweep "<topic>" --deep --pretty\` or \`wind studio\` to inspect full threads & compile dossiers.`);
  return lines.join('\n');
}

function sendDesktopNotification(title, body) {
  return new Promise((resolve) => {
    const cleanTitle = String(title || 'Wind.ai Alert').replace(/["'`\r\n]/g, ' ').slice(0, 80);
    const cleanBody = String(body || '').replace(/["'`\r\n]/g, ' ').slice(0, 180);

    if (process.platform === 'darwin') {
      execFile('osascript', ['-e', `display notification "${cleanBody}" with title "${cleanTitle}"`], (err) => {
        resolve({ channel: 'desktop', ok: !err, error: err?.message });
      });
      return;
    }

    if (process.platform === 'linux') {
      execFile('notify-send', [cleanTitle, cleanBody], (err) => {
        resolve({ channel: 'desktop', ok: !err, error: err?.message });
      });
      return;
    }

    if (process.platform === 'win32') {
      const psScript = `
        [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null;
        $template = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02);
        $nodes = $template.GetElementsByTagName("text");
        $nodes.Item(0).AppendChild($template.CreateTextNode("${cleanTitle}")) > $null;
        $nodes.Item(1).AppendChild($template.CreateTextNode("${cleanBody}")) > $null;
        $toast = [Windows.UI.Notifications.ToastNotification]::new($template);
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("Wind.ai").Show($toast);
      `;
      execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 4000 }, (err) => {
        resolve({ channel: 'desktop', ok: !err, error: err?.message });
      });
      return;
    }

    resolve({ channel: 'desktop', ok: false, error: 'Unsupported OS' });
  });
}

async function postJson(url, body) {
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    timeoutMs: 8000,
  });
  return { ok: res.ok, status: res.status };
}

/**
 * Fan out a briefing or breaking alert to all configured push channels.
 * Pass `dryRun: true` to test formatting & channel routing without making external HTTP calls.
 */
export async function dispatchPush(payload, options = {}) {
  const title = payload.title || '⚡ Wind.ai Live Alert';
  const markdown = payload.markdown || formatBriefingMarkdown(payload.feedReport || { items: payload.items || [] }, { title });
  const shortSummary = payload.summary || (payload.items?.[0]?.title ? `${payload.items[0].title} (+${Math.max(0, (payload.items?.length || 1) - 1)} more)` : title);

  const tasks = [];
  const dryRun = Boolean(options.dryRun);

  const feishuUrl = options.feishuWebhook || getSetting('FEISHU_WEBHOOK_URL', 'feishuWebhook');
  if (feishuUrl) {
    tasks.push((async () => {
      if (dryRun) return { channel: 'feishu', ok: true, dry_run: true };
      const r = await postJson(feishuUrl, {
        msg_type: 'interactive',
        card: {
          header: {
            title: { tag: 'plain_text', content: title },
            template: 'orange',
          },
          elements: [
            { tag: 'markdown', content: markdown.slice(0, 3800) },
          ],
        },
      });
      return { channel: 'feishu', ...r };
    })());
  }

  const wecomUrl = options.wecomWebhook || getSetting('WECOM_WEBHOOK_URL', 'wecomWebhook');
  if (wecomUrl) {
    tasks.push((async () => {
      if (dryRun) return { channel: 'wecom', ok: true, dry_run: true };
      const r = await postJson(wecomUrl, {
        msgtype: 'markdown',
        markdown: { content: markdown.slice(0, 3800) },
      });
      return { channel: 'wecom', ...r };
    })());
  }

  const dingUrl = options.dingtalkWebhook || getSetting('DINGTALK_WEBHOOK_URL', 'dingtalkWebhook');
  if (dingUrl) {
    tasks.push((async () => {
      if (dryRun) return { channel: 'dingtalk', ok: true, dry_run: true };
      const r = await postJson(dingUrl, {
        msgtype: 'markdown',
        markdown: { title, text: markdown.slice(0, 3800) },
      });
      return { channel: 'dingtalk', ...r };
    })());
  }

  const tgToken = options.telegramBotToken || getSetting('TELEGRAM_BOT_TOKEN', 'telegramBotToken');
  const tgChat = options.telegramChatId || getSetting('TELEGRAM_CHAT_ID', 'telegramChatId');
  if (tgToken && tgChat) {
    tasks.push((async () => {
      if (dryRun) return { channel: 'telegram', ok: true, dry_run: true };
      const r = await postJson(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        chat_id: tgChat,
        text: markdown.slice(0, 3900),
        disable_web_page_preview: true,
      });
      return { channel: 'telegram', ...r };
    })());
  }

  const discordUrl = options.discordWebhook || getSetting('DISCORD_WEBHOOK_URL', 'discordWebhook');
  if (discordUrl) {
    tasks.push((async () => {
      if (dryRun) return { channel: 'discord', ok: true, dry_run: true };
      const r = await postJson(discordUrl, {
        content: `**${title}**\n${markdown.slice(0, 1850)}`,
      });
      return { channel: 'discord', ...r };
    })());
  }

  const slackUrl = options.slackWebhook || getSetting('SLACK_WEBHOOK_URL', 'slackWebhook');
  if (slackUrl) {
    tasks.push((async () => {
      if (dryRun) return { channel: 'slack', ok: true, dry_run: true };
      const r = await postJson(slackUrl, {
        text: `${title}\n${markdown.slice(0, 2900)}`,
      });
      return { channel: 'slack', ...r };
    })());
  }

  const genericUrl = options.windWebhook || getSetting('WIND_WEBHOOK_URL', 'windWebhook');
  if (genericUrl) {
    tasks.push((async () => {
      if (dryRun) return { channel: 'webhook', ok: true, dry_run: true };
      const r = await postJson(genericUrl, { title, summary: shortSummary, markdown, items: payload.items || [] });
      return { channel: 'webhook', ...r };
    })());
  }

  if (options.desktop) {
    tasks.push(dryRun
      ? Promise.resolve({ channel: 'desktop', ok: true, dry_run: true })
      : sendDesktopNotification(title, shortSummary)
    );
  }

  const settled = await Promise.allSettled(tasks);
  return settled.map((s) => (s.status === 'fulfilled' ? s.value : { channel: 'unknown', ok: false, error: s.reason?.message }));
}
