#!/usr/bin/env node
/**
 * Official Guide external link health checker.
 * Extracts https:// and http:// URLs from:
 *   - src/data/campusConvenienceSources.ts
 *   - src/lib/campusGuidePosts.ts
 * Runs bounded-concurrency HTTP checks (HEAD with GET fallback on 405/403/501)
 * and classifies results into ok, broken (404/410/redirect_loop), waf_or_blocked,
 * timeout, network_error, or other_http.
 *
 * Usage:
 *   node scripts/check-guide-links.mjs
 *   node scripts/check-guide-links.mjs --strict
 *   node scripts/check-guide-links.mjs --concurrency=8 --timeout=10000
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SOURCE_FILES = [
  'src/data/campusConvenienceSources.ts',
  'src/lib/campusGuidePosts.ts',
  'src/lib/guide/universitySymbolProfiles.ts',
  'src/lib/guide/guideMediaAssets.ts',
  'src/lib/guide/guideTemplates/shared.ts',
  'src/lib/guide/guideTemplates/schoolIntroGuide.ts',
  'src/lib/guide/guideTemplates/rishuTextbookGuide.ts',
  'src/lib/guide/guideTemplates/campusLifeGuide.ts',
  'src/lib/guide/guideTemplates/howtoGuide.ts',
  'src/lib/guide/guideTemplates/housingGuide.ts',
];

const DEFAULT_CONCURRENCY = 8;
const DEFAULT_TIMEOUT_MS = 12000;
const USER_AGENT =
  'Mozilla/5.0 (compatible; KomaNaviGuideLinkCheck/1.0; +https://komanavi.app)';

function parseArgs(argv) {
  let strict = false;
  let concurrency = DEFAULT_CONCURRENCY;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  for (const arg of argv) {
    if (arg === '--strict') strict = true;
    else if (arg.startsWith('--concurrency=')) {
      const n = Number(arg.split('=')[1]);
      if (Number.isFinite(n) && n >= 1 && n <= 32) concurrency = Math.floor(n);
    } else if (arg.startsWith('--timeout=')) {
      const n = Number(arg.split('=')[1]);
      if (Number.isFinite(n) && n >= 1000 && n <= 60000) timeoutMs = Math.floor(n);
    }
  }
  return { strict, concurrency, timeoutMs };
}

function extractUrlsFromFile(relPath) {
  const fullPath = resolve(process.cwd(), relPath);
  const src = readFileSync(fullPath, 'utf8');
  const pattern = /https?:\/\/[^\s'"`<>\[\]{}]+/g;
  const cleaned = [];
  let match;
  while ((match = pattern.exec(src)) !== null) {
    const raw = match[0];
    const nextChar = src[match.index + raw.length] ?? '';
    // Skip template interpolation URLs like `https://.../${var}` (not concrete links)
    if (raw.includes('${') || (raw.endsWith('$') && nextChar === '{')) continue;
    let url = raw.replace(/[.,;]+$/, '');
    // Trim unmatched trailing parentheses from prose/code wrappers while keeping Wiki-style (...)
    while (url.endsWith(')')) {
      const opens = (url.match(/\(/g) ?? []).length;
      const closes = (url.match(/\)/g) ?? []).length;
      if (closes > opens) url = url.slice(0, -1);
      else break;
    }
    cleaned.push({ url, source: relPath });
  }
  return cleaned;
}

async function fetchWithTimeout(url, method, timeoutMs, accept) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function checkSingleUrl(url, timeoutMs) {
  try {
    const isApiLike = /\/\+\+api\+\+\/|\.json(?:$|\?)|\.xml(?:$|\?)/i.test(url);
    const defaultAccept = isApiLike
      ? 'application/json, application/xml, text/xml, */*;q=0.8'
      : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
    let res = await fetchWithTimeout(url, isApiLike ? 'GET' : 'HEAD', timeoutMs, defaultAccept);
    if (
      !isApiLike &&
      (res.status === 405 || res.status === 403 || res.status === 501 || res.status === 400 || res.status === 404)
    ) {
      res.body?.cancel?.().catch(() => {});
      res = await fetchWithTimeout(url, 'GET', timeoutMs, defaultAccept);
    }
    res.body?.cancel?.().catch(() => {});
    const status = res.status;
    if (status >= 200 && status < 400) {
      return { url, category: 'ok', status, finalUrl: res.url };
    }
    if (status === 404 || status === 410) {
      return { url, category: 'broken_404_410', status, finalUrl: res.url };
    }
    if (status === 401 || status === 403 || status === 429) {
      return { url, category: 'waf_or_blocked', status, finalUrl: res.url };
    }
    return { url, category: 'other_http', status, finalUrl: res.url };
  } catch (err) {
    const msg = String(err?.cause?.message || err?.message || err);
    if (err?.name === 'AbortError' || /aborted|timeout/i.test(msg)) {
      return { url, category: 'timeout', status: null, error: msg };
    }
    if (/redirect/i.test(msg)) {
      return { url, category: 'redirect_loop', status: null, error: msg };
    }
    return { url, category: 'network_error', status: null, error: msg };
  }
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

async function main() {
  const { strict, concurrency, timeoutMs } = parseArgs(process.argv.slice(2));
  const urlSources = new Map();
  for (const relPath of SOURCE_FILES) {
    for (const { url, source } of extractUrlsFromFile(relPath)) {
      if (!urlSources.has(url)) urlSources.set(url, new Set());
      urlSources.get(url).add(source);
    }
  }
  const urls = [...urlSources.keys()].sort();
  console.log(`Checking ${urls.length} unique URLs (concurrency=${concurrency}, timeout=${timeoutMs}ms)...`);

  const results = await runPool(urls, concurrency, (u) => checkSingleUrl(u, timeoutMs));
  const buckets = {
    ok: [],
    broken_404_410: [],
    redirect_loop: [],
    waf_or_blocked: [],
    timeout: [],
    network_error: [],
    other_http: [],
  };
  for (const r of results) buckets[r.category].push(r);

  console.log('\n=== Official Guide Link Health Summary ===');
  console.log(`Total unique URLs : ${urls.length}`);
  console.log(`OK (2xx/3xx)      : ${buckets.ok.length}`);
  console.log(`Broken (404/410)  : ${buckets.broken_404_410.length}`);
  console.log(`Redirect loop     : ${buckets.redirect_loop.length}`);
  console.log(`WAF/Blocked (401/403/429): ${buckets.waf_or_blocked.length}`);
  console.log(`Timeout           : ${buckets.timeout.length}`);
  console.log(`Network error     : ${buckets.network_error.length}`);
  console.log(`Other HTTP        : ${buckets.other_http.length}`);

  for (const key of ['broken_404_410', 'redirect_loop', 'other_http', 'waf_or_blocked', 'timeout', 'network_error']) {
    if (buckets[key].length === 0) continue;
    console.log(`\n--- ${key} (${buckets[key].length}) ---`);
    for (const item of buckets[key]) {
      const from = [...(urlSources.get(item.url) ?? [])].join(', ');
      const detail = item.status != null ? `HTTP ${item.status}` : item.error;
      console.log(`- [${detail}] ${item.url} (${from})`);
    }
  }

  const hardFailures = buckets.broken_404_410.length + buckets.redirect_loop.length;
  const softFailures = buckets.other_http.length + buckets.timeout.length + buckets.network_error.length;
  if (hardFailures > 0 || (strict && softFailures > 0)) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
