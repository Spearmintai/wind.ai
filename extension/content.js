/**
 * Wind.ai Passive Surf Capture (Zero-Bot, Zero-CAPTCHA):
 * Captures the rendered text of public pages YOU genuinely open in Chrome and posts
 * a lightweight snapshot to the local Wind Gateway (`http://127.0.0.1:8787/api/ingest/local`)
 * authenticated with your local `~/.wind/bridge-token` (stored in chrome.storage.local as `windBridgeToken`).
 * Skips private DMs / messages routes and fails silently if the local gateway is not running.
 */
(() => {
  const ENDPOINT = 'http://127.0.0.1:8787/api/ingest/local';
  const MIN_CHARS = 180;
  let lastUrl = '';

  function isPrivateRoute(pathname) {
    return /^\/(messages|settings|notifications|i\/bookmarks|login|account)/i.test(pathname);
  }

  function inferSource(hostname) {
    if (hostname.includes('x.com') || hostname.includes('twitter.com')) return 'x_tab';
    if (hostname.includes('xiaohongshu.com')) return 'xhs_tab';
    if (hostname.includes('zhihu.com')) return 'zhihu_tab';
    if (hostname.includes('ycombinator.com')) return 'hn_tab';
    if (hostname.includes('github.com')) return 'github_tab';
    if (hostname.includes('arxiv.org')) return 'arxiv_tab';
    return 'chrome_tab';
  }

  async function getToken() {
    try {
      const data = await chrome.storage.local.get(['windBridgeToken']);
      return data.windBridgeToken || '';
    } catch {
      return '';
    }
  }

  async function snapshot() {
    const url = location.href;
    if (url === lastUrl || isPrivateRoute(location.pathname)) return;
    const token = await getToken();
    if (!token) return;
    const text = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
    if (text.length < MIN_CHARS) return;
    lastUrl = url;

    fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Wind-Token': token,
      },
      body: JSON.stringify({
        source: inferSource(location.hostname),
        title: document.title || url,
        url,
        text: text.slice(0, 10_000),
      }),
    }).catch(() => {});
  }

  setTimeout(snapshot, 3000);
  setInterval(() => {
    if (location.href !== lastUrl) {
      setTimeout(snapshot, 2500);
    }
  }, 3000);
})();
