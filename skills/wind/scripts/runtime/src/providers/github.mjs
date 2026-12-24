/**
 * GitHub live provider (Repositories + Issues/PR discussions + .patch commit email probe).
 * Works zero-config unauthenticated (public API); auto-uses GITHUB_TOKEN if available for higher rate limits.
 */

import { fetchJson, fetchText, toIsoTime, clipText, getSetting } from '../utils.mjs';

export const name = 'github';
export const label = 'GitHub (Repos, Issues, Commits & .patch Receipts)';
export const requiresAuth = false;

function maskEmail(email) {
  if (process.env.WIND_SHOW_EMAILS === '1') return email;
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return '(masked)';
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}•••@${domain}`;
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

// Automated accounts that drown out human discussion in issue search
// (dependabot / renovate / github-actions / CI bots, plus any GitHub App with type "Bot").
const BOT_LOGIN_RE = /(?:^|[-_\[])bot(?:$|\]|[-_])|dependabot|renovate|github-actions|pre-commit-ci|codecov|netlify|vercel|snyk-bot|imgbot|deepsource|mergify|stale\b|allcontributors|greenkeeper|semantic-release|changeset-bot|\bbors\b|wip-bot|pull-request-bot|autofix|dependabot-preview/i;

export function isBotAuthor(user) {
  if (!user) return false;
  if (String(user.type || '').toLowerCase() === 'bot') return true;
  const login = String(user.login || '');
  return /\[bot\]$/i.test(login) || BOT_LOGIN_RE.test(login);
}

const AUTOMATED_ISSUE_TITLE_RE = /^(?:bump\s+\S+\s+(?:from|to)\s|chore\(deps\)|update\s+\S+\s+(?:to|from)\s+v?\d|\[?deps\]?\s*:|new issue from|weekly digest)/i;

export function isAutomatedIssue(it) {
  if (!it) return false;
  if (isBotAuthor(it.user)) return true;
  if (AUTOMATED_ISSUE_TITLE_RE.test(String(it.title || '').trim())) return true;
  return false;
}

// Broad / generic queries ("AI agent", "open source llm") match thousands of
// freshly-updated 0-star repos when sorted by `updated`. Best-match + a `stars:>10`
// floor surfaces the projects people actually use. Exact repo specs (owner/repo,
// github.com URLs) and single-token brand queries are left unfiltered.
const GENERIC_SINGLE_TOKENS = new Set([
  'ai', 'llm', 'llms', 'agent', 'agents', 'rag', 'mcp', 'vla', 'model', 'models',
  'framework', 'library', 'tool', 'tools', 'cli', 'api', 'sdk', 'python', 'javascript',
  'typescript', 'rust', 'golang', 'docker', 'kubernetes', 'database', 'server', 'web', 'app',
]);

export function isBroadRepoQuery(query) {
  const q = String(query || '').trim();
  if (!q) return false;
  if (/github\.com\//i.test(q)) return false;
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(q)) return false; // owner/repo
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return true;
  return GENERIC_SINGLE_TOKENS.has(q.toLowerCase());
}

export function buildRepoSearchQuery(query) {
  const q = String(query || '').trim();
  if (!q) return '';
  return isBroadRepoQuery(q) ? `${q} stars:>10` : q;
}

// Issue search: only human issues — no PRs, no dependabot/renovate/CI bots.
const ISSUE_EXCLUDE_QUALS = '-is:pr -author:app/dependabot -author:app/renovate -author:app/github-actions';

export function buildIssueSearchQuery(query) {
  const q = String(query || '').trim();
  return `${q} ${ISSUE_EXCLUDE_QUALS}`.trim();
}

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 10, 20);
  const perPage = Math.ceil(limit / 2);
  const headers = ghHeaders();
  const repoQuery = buildRepoSearchQuery(query);
  const repoUrl = (q) => `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=${perPage}`;
  const issueUrl = `https://api.github.com/search/issues?q=${encodeURIComponent(buildIssueSearchQuery(query))}&sort=comments&order=desc&per_page=${perPage}`;

  const [reposRes, issuesRes] = await Promise.allSettled([
    // No `sort` param → GitHub best-match relevance (weights stars/forks/recency)
    fetchJson(repoUrl(repoQuery), { headers }),
    fetchJson(issueUrl, { headers }),
  ]);

  // Broad query with the stars:>10 floor came back empty → retry unfiltered (e.g. a brand-new project)
  let reposValue = reposRes.status === 'fulfilled' ? reposRes.value : null;
  if (reposValue && Array.isArray(reposValue.items) && reposValue.items.length === 0 && repoQuery !== query) {
    try {
      reposValue = await fetchJson(repoUrl(query), { headers });
    } catch {
      // keep the empty result
    }
  }

  const items = [];

  if (reposValue && Array.isArray(reposValue.items)) {
    for (const r of reposValue.items) {
      items.push({
        source: 'github',
        kind: 'repo',
        id: `gh-repo-${r.id}`,
        title: r.full_name,
        author: r.owner?.login || 'unknown',
        published_at: toIsoTime(r.pushed_at || r.updated_at || r.created_at),
        created_at: toIsoTime(r.created_at),
        url: r.html_url,
        snippet: clipText(r.description || '(no description)', 450),
        metrics: {
          stars: r.stargazers_count ?? 0,
          forks: r.forks_count ?? 0,
          open_issues: r.open_issues_count ?? 0,
          language: r.language || null,
          license: r.license?.spdx_id || null,
        },
        signal_role: 'code_artifact',
      });
    }
  }

  if (issuesRes.status === 'fulfilled' && Array.isArray(issuesRes.value?.items)) {
    for (const it of issuesRes.value.items) {
      if (it.pull_request) continue;            // -is:pr qualifier + belt-and-braces
      if (isAutomatedIssue(it)) continue;       // dependabot / renovate / bot accounts
      items.push({
        source: 'github',
        kind: it.pull_request ? 'pr' : 'issue',
        id: `gh-issue-${it.id}`,
        title: it.title,
        author: it.user?.login || 'unknown',
        published_at: toIsoTime(it.updated_at || it.created_at),
        url: it.html_url,
        snippet: clipText(it.body || '', 550),
        metrics: {
          comments: it.comments ?? 0,
          state: it.state,
          reactions: it.reactions?.total_count ?? 0,
        },
        signal_role: 'comment_pushback',
      });
    }
  }

  return items.slice(0, limit);
}

/**
 * Fetch detailed GitHub identity receipts for a username or owner/repo:
 * - Profile metadata (name, bio, company, blog, twitter, email)
 * - Top repos + recent push timestamps
 * - .patch header extraction from recent commits (reveals real git commit author emails!)
 */
export async function probeIdentity(target) {
  const headers = ghHeaders();
  const cleaned = String(target)
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/^@/, '')
    .replace(/\/+$/, '');

  const parts = cleaned.split('/');
  const username = parts[0];
  const repoName = parts[1] || null;

  const result = {
    source: 'github',
    target: cleaned,
    username,
    repo: repoName ? `${username}/${repoName}` : null,
    profile: null,
    repos: [],
    commit_emails: [],
    recent_commits: [],
    errors: [],
  };

  try {
    const profile = await fetchJson(`https://api.github.com/users/${encodeURIComponent(username)}`, { headers });
    result.profile = {
      login: profile.login,
      name: profile.name,
      bio: profile.bio,
      company: profile.company,
      location: profile.location,
      blog: profile.blog,
      email: profile.email,
      twitter_username: profile.twitter_username,
      public_repos: profile.public_repos,
      followers: profile.followers,
      following: profile.following,
      created_at: profile.created_at,
      html_url: profile.html_url,
    };
  } catch (err) {
    result.errors.push(`profile: ${err.message}`);
  }

  let reposToInspect = [];
  if (repoName) {
    try {
      const r = await fetchJson(`https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}`, { headers });
      result.repos.push(summarizeRepo(r));
      reposToInspect = [r.full_name];
    } catch (err) {
      result.errors.push(`repo: ${err.message}`);
    }
  } else {
    try {
      const repos = await fetchJson(
        `https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=pushed&per_page=8`,
        { headers }
      );
      if (Array.isArray(repos)) {
        result.repos = repos.map(summarizeRepo);
        reposToInspect = repos.filter((r) => !r.fork).slice(0, 3).map((r) => r.full_name);
        if (reposToInspect.length === 0) {
          reposToInspect = repos.slice(0, 2).map((r) => r.full_name);
        }
      }
    } catch (err) {
      result.errors.push(`repos: ${err.message}`);
    }
  }

  const emailMap = new Map();
  for (const fullName of reposToInspect) {
    try {
      const commits = await fetchJson(
        `https://api.github.com/repos/${fullName}/commits?per_page=5`,
        { headers }
      );
      if (!Array.isArray(commits)) continue;
      for (const c of commits.slice(0, 3)) {
        const authorEmail = c.commit?.author?.email;
        const authorName = c.commit?.author?.name;
        const sha = c.sha;
        const entry = {
          repo: fullName,
          sha: sha?.slice(0, 8),
          date: c.commit?.author?.date,
          author_name: authorName,
          author_email: authorEmail && !authorEmail.endsWith('@users.noreply.github.com') ? maskEmail(authorEmail) : null,
          message: clipText(c.commit?.message || '', 160),
          url: c.html_url,
        };
        result.recent_commits.push(entry);
        if (authorEmail && !authorEmail.endsWith('@users.noreply.github.com')) {
          emailMap.set(authorEmail.toLowerCase(), {
            email: maskEmail(authorEmail),
            name: authorName,
            via: `commit-api (${fullName}@${sha?.slice(0, 7)})`,
          });
        }
      }

      // Also inspect .patch commit provenance header (masked by default for privacy)
      if (commits[0]?.html_url) {
        try {
          const patchText = await fetchText(`${commits[0].html_url}.patch`, {
            timeoutMs: 6000,
            headers: { Accept: 'text/plain' },
          });
          const fromMatch = patchText.match(/^From:\s*(.+?)\s*<([^>]+)>/m);
          if (fromMatch) {
            const patchEmail = fromMatch[2].trim();
            if (!patchEmail.endsWith('@users.noreply.github.com')) {
              emailMap.set(patchEmail.toLowerCase(), {
                email: maskEmail(patchEmail),
                name: fromMatch[1].trim(),
                via: `commit.patch (${fullName}@${commits[0].sha.slice(0, 7)})`,
              });
            }
          }
        } catch {
          // Non-fatal; API commit already inspected
        }
      }
    } catch (err) {
      result.errors.push(`commits(${fullName}): ${err.message}`);
    }
  }

  if (result.profile?.email) {
    emailMap.set(result.profile.email.toLowerCase(), {
      email: maskEmail(result.profile.email),
      name: result.profile.name || username,
      via: 'github-profile',
    });
  }

  result.commit_emails = [...emailMap.values()];
  return result;
}

/**
 * Fetch deep repository receipts for Palette (调色盘) comparison:
 *  - Repo metadata (stars, forks, license, created_at, pushed_at)
 *  - Recursive git file tree (up to 400 paths for deep architectural diffing)
 *  - Dependency manifest (package.json / pyproject.toml / Cargo.toml)
 *  - LICENSE header excerpt
 *  - Recent 15 commits with author emails/dates + README
 */
export async function inspectRepoForPalette(repoSpec) {
  const headers = ghHeaders();
  const cleaned = String(repoSpec)
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  const [owner, repo] = cleaned.split('/');
  if (!owner || !repo) {
    throw new Error(`Invalid GitHub repo spec: ${repoSpec}`);
  }

  const [meta, readmeRes, treeRes, commitsRes, licenseRes] = await Promise.allSettled([
    fetchJson(`https://api.github.com/repos/${owner}/${repo}`, { headers }),
    fetchJson(`https://api.github.com/repos/${owner}/${repo}/readme`, { headers }),
    fetchJson(`https://api.github.com/repos/${owner}/${repo}/contents`, { headers }),
    fetchJson(`https://api.github.com/repos/${owner}/${repo}/commits?per_page=15`, { headers }),
    fetchJson(`https://api.github.com/repos/${owner}/${repo}/license`, { headers }),
  ]);

  let readme = '';
  if (readmeRes.status === 'fulfilled' && readmeRes.value?.content) {
    readme = Buffer.from(readmeRes.value.content, 'base64').toString('utf8');
  }

  const files = treeRes.status === 'fulfilled' && Array.isArray(treeRes.value)
    ? treeRes.value.map((f) => ({ name: f.name, type: f.type, size: f.size }))
    : [];

  const defaultBranch = meta.status === 'fulfilled' ? (meta.value?.default_branch || 'main') : 'main';

  // Recursive file tree + primary manifest fetch in parallel
  const manifestCandidate = files.find((f) => /^(package\.json|pyproject\.toml|Cargo\.toml|go\.mod)$/i.test(f.name));
  const [recTreeRes, manifestRes] = await Promise.allSettled([
    fetchJson(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`, { headers, timeoutMs: 8000 }),
    manifestCandidate
      ? fetchJson(`https://api.github.com/repos/${owner}/${repo}/contents/${encodeURIComponent(manifestCandidate.name)}`, { headers, timeoutMs: 6000 })
      : Promise.resolve(null),
  ]);

  const recursiveFiles = recTreeRes.status === 'fulfilled' && Array.isArray(recTreeRes.value?.tree)
    ? recTreeRes.value.tree.filter((n) => n.type === 'blob').map((n) => n.path).slice(0, 400)
    : files.map((f) => f.name);

  let manifest = null;
  if (manifestRes.status === 'fulfilled' && manifestRes.value?.content) {
    const rawManifest = Buffer.from(manifestRes.value.content, 'base64').toString('utf8');
    let dependencies = [];
    if (manifestCandidate.name === 'package.json') {
      try {
        const pkg = JSON.parse(rawManifest);
        dependencies = [
          ...Object.keys(pkg.dependencies || {}),
          ...Object.keys(pkg.devDependencies || {}),
        ].slice(0, 60);
      } catch {}
    } else {
      dependencies = [...rawManifest.matchAll(/^[A-Za-z0-9_.-]+(?=\s*[=<>~^])/gm)].map((m) => m[0]).slice(0, 60);
    }
    manifest = {
      file: manifestCandidate.name,
      dependencies,
      excerpt: clipText(rawManifest, 600),
    };
  }

  let licenseHeader = null;
  if (licenseRes.status === 'fulfilled' && licenseRes.value?.content) {
    const rawLic = Buffer.from(licenseRes.value.content, 'base64').toString('utf8');
    licenseHeader = {
      spdx_id: licenseRes.value?.license?.spdx_id || null,
      name: licenseRes.value?.license?.name || null,
      first_lines: rawLic.split(/\r?\n/).slice(0, 6).join(' ').trim(),
    };
  }

  const commits = commitsRes.status === 'fulfilled' && Array.isArray(commitsRes.value)
    ? commitsRes.value.map((c) => ({
        sha: c.sha?.slice(0, 8),
        date: c.commit?.author?.date,
        author: c.commit?.author?.name,
        email: c.commit?.author?.email && !c.commit.author.email.endsWith('@users.noreply.github.com')
          ? maskEmail(c.commit.author.email)
          : null,
        message: clipText(c.commit?.message || '', 120),
      }))
    : [];

  const repoMeta = meta.status === 'fulfilled' ? summarizeRepo(meta.value) : { full_name: `${owner}/${repo}` };

  return {
    type: 'github_repo',
    spec: `${owner}/${repo}`,
    url: `https://github.com/${owner}/${repo}`,
    meta: repoMeta,
    top_level_files: files,
    recursive_file_count: recursiveFiles.length,
    recursive_files: recursiveFiles,
    manifest,
    license_header: licenseHeader,
    recent_commits: commits,
    readme_excerpt: clipText(readme, 4000),
  };
}

function summarizeRepo(r) {
  return {
    full_name: r.full_name,
    url: r.html_url,
    description: r.description,
    stars: r.stargazers_count ?? 0,
    forks: r.forks_count ?? 0,
    language: r.language,
    license: r.license?.spdx_id || null,
    fork: Boolean(r.fork),
    created_at: r.created_at,
    pushed_at: r.pushed_at,
    topics: r.topics || [],
  };
}
