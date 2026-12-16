#!/usr/bin/env node
/**
 * Monthly bus/shuttle timetable sync & official URL monitor for all 55 supported universities.
 *
 * - Extracts structured official HTML timetables (starting with Kyoto City Bus Kita-3)
 *   and writes `data/bus_schedules_v1.json` (`ShuttleRemoteCatalogV1`).
 * - Optionally audits all curated `officialUrl` endpoints (`--check-links`) against
 *   `data/bus_schedule_monitor_state.json` to flag broken links or changed pages/PDFs.
 * - Optionally uploads `data/bus_schedules_v1.json` -> `catalog/shuttle_schedules_v1.json`
 *   to Cloudflare R2 via AWS SigV4 (`--upload-r2`) when R2 secrets are present.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

export const HTML_TIMETABLE_SOURCES = [
  {
    routeId: 'kyotosangyo_kitaoji_kita3',
    label: '京都産業大学 · 京都市バス 北3号系統（北大路BT ⇔ 京都産大前）',
    outboundUrl: 'https://www2.city.kyoto.lg.jp/kotsu/busdia/hyperdia/70711001.htm',
    inboundUrl: 'https://www2.city.kyoto.lg.jp/kotsu/busdia/hyperdia/47530001.htm',
    parser: 'kyoto_hyperdia',
  },
];

/**
 * Parses a Kyoto City Bus Hyperdia HTML timetable page (`hyperdia/*.htm`) into sorted `HH:MM` arrays.
 */
export function parseKyotoCityBusHyperdiaHtml(html) {
  const cleanText = (s) =>
    s
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const extractMins = (cellText) => {
    const body = cellText.replace(/^(平日|土曜日|休日)\d{1,2}時台\s*/, '');
    return (body.match(/\d{1,2}/g) || []).filter((m) => {
      const n = Number.parseInt(m, 10);
      return Number.isInteger(n) && n >= 0 && n <= 59;
    });
  };

  const weekdayTimes = [];
  const saturdayTimes = [];
  const holidayTimes = [];

  const rowMatches = html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const rowMatch of rowMatches) {
    const cells = [...rowMatch[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
      cleanText(c[1])
    );
    if (cells.length >= 5 && /^\d{1,2}$/.test(cells[1])) {
      const hourNum = Number.parseInt(cells[1], 10);
      if (hourNum < 0 || hourNum > 23) continue;
      const hh = String(hourNum).padStart(2, '0');
      for (const m of extractMins(cells[0])) weekdayTimes.push(`${hh}:${m.padStart(2, '0')}`);
      for (const m of extractMins(cells[2])) saturdayTimes.push(`${hh}:${m.padStart(2, '0')}`);
      for (const m of extractMins(cells[4])) holidayTimes.push(`${hh}:${m.padStart(2, '0')}`);
    }
  }

  return { weekdayTimes, saturdayTimes, holidayTimes };
}

/**
 * Extracts all unique `http(s)` bus/shuttle official URLs declared across the repo's curated files.
 */
export function collectCuratedBusUrls(repoRoot = REPO_ROOT) {
  const sourceFiles = [
    'src/lib/campusShuttleTimetable.ts',
    'src/data/universityBusRoutes40.ts',
    'src/data/campusConvenienceSources.ts',
  ];
  const urls = new Set();
  for (const rel of sourceFiles) {
    const full = path.join(repoRoot, rel);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    const urlFieldMatches = text.matchAll(/(?:officialUrl|shuttleUrl)\s*:\s*['"](https?:\/\/[^'"]+)['"]/g);
    for (const m of urlFieldMatches) {
      urls.add(m[1].trim());
    }
  }
  return Array.from(urls).sort();
}

export function buildRemoteShuttleCatalog(routePatches, updatedAt = new Date().toISOString()) {
  return {
    schemaVersion: 1,
    updatedAt,
    routes: routePatches,
  };
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/** Uploads a UTF-8 JSON file to Cloudflare R2 using S3-compatible AWS SigV4 (`NODE` built-in crypto). */
async function uploadJsonToR2({ accountId, accessKeyId, secretAccessKey, bucket, objectKey, jsonText }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${bucket}/${objectKey.replace(/^\/+/, '')}`;
  const payloadHash = sha256Hex(jsonText);

  const canonicalHeaders =
    `content-type:application/json; charset=utf-8\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const region = 'auto';
  const service = 's3';
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(`https://${host}${canonicalUri}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      Authorization: authorization,
    },
    body: jsonText,
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`R2 PUT failed (${res.status}): ${body.slice(0, 300)}`);
  }
}

async function fetchHtmlTimetable(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'KomaNavi-ScheduleSync/1.0 (+https://komanavi.jp)' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return new TextDecoder('utf-8').decode(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

async function checkSingleOfficialUrl(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    let res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'KomaNavi-LinkMonitor/1.0 (+https://komanavi.jp)' },
    });
    if (res.status === 405 || res.status === 403 || res.status === 501) {
      res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': 'KomaNavi-LinkMonitor/1.0 (+https://komanavi.jp)' },
      });
    }
    const etag = res.headers.get('etag') || '';
    const lastModified = res.headers.get('last-modified') || '';
    const contentLength = res.headers.get('content-length') || '';
    const fingerprint = sha256Hex(`${res.status}|${etag}|${lastModified}|${contentLength}`).slice(0, 16);
    return {
      url,
      ok: res.ok,
      status: res.status,
      etag,
      lastModified,
      fingerprint,
    };
  } catch (err) {
    return {
      url,
      ok: false,
      status: 0,
      etag: '',
      lastModified: '',
      fingerprint: '',
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function checkUrlsWithConcurrency(urls, concurrency = 6) {
  const results = [];
  let cursor = 0;
  async function worker() {
    while (cursor < urls.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await checkSingleOfficialUrl(urls[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, () => worker()));
  return results;
}

async function main() {
  const rawArgs = process.argv.slice(2);
  const args = new Set(rawArgs);
  const checkLinks = args.has('--check-links');
  const shouldUploadR2 = args.has('--upload-r2');
  const reportArg = rawArgs.find((a) => a.startsWith('--report-path='));
  const reportOutPath = reportArg
    ? path.resolve(REPO_ROOT, reportArg.slice('--report-path='.length))
    : null;

  const catalogOutPath = path.join(REPO_ROOT, 'data/bus_schedules_v1.json');
  const stateOutPath = path.join(REPO_ROOT, 'data/bus_schedule_monitor_state.json');

  let prevCatalog = { schemaVersion: 1, updatedAt: '', routes: {} };
  if (fs.existsSync(catalogOutPath)) {
    try {
      prevCatalog = JSON.parse(fs.readFileSync(catalogOutPath, 'utf8'));
    } catch {
      // Ignore corrupt previous file
    }
  }

  const nextRoutes = { ...(prevCatalog.routes || {}) };
  const timetableChanges = [];
  const parseFailures = [];
  const reportLines = [
    '# Monthly Bus Schedule & Link Audit Report',
    '',
    `- Generated at: ${new Date().toISOString()}`,
    '',
    '## 1. Official HTML Timetable Extraction',
    '',
  ];

  for (const src of HTML_TIMETABLE_SOURCES) {
    try {
      const outHtml = await fetchHtmlTimetable(src.outboundUrl);
      const inHtml = await fetchHtmlTimetable(src.inboundUrl);
      const outParsed = parseKyotoCityBusHyperdiaHtml(outHtml);
      const inParsed = parseKyotoCityBusHyperdiaHtml(inHtml);

      if (outParsed.weekdayTimes.length === 0 || inParsed.weekdayTimes.length === 0) {
        parseFailures.push(`${src.routeId}:0_departures`);
        reportLines.push(`- ⚠️ **${src.label}**: parsed 0 weekday departures; preserved previous data.`);
        continue;
      }

      const patch = {
        scheduleAccuracy: 'official',
        weekdayTimes: outParsed.weekdayTimes,
        saturdayTimes: outParsed.saturdayTimes,
        holidayTimes: outParsed.holidayTimes,
        returnTrip: {
          weekdayTimes: inParsed.weekdayTimes,
          saturdayTimes: inParsed.saturdayTimes,
          holidayTimes: inParsed.holidayTimes,
        },
      };

      const prevJson = JSON.stringify(prevCatalog.routes?.[src.routeId] ?? null);
      const nextJson = JSON.stringify(patch);
      nextRoutes[src.routeId] = patch;
      if (prevJson !== nextJson) {
        timetableChanges.push(src.routeId);
        reportLines.push(
          `- 🔄 **${src.label}** (\`${src.routeId}\`): updated (outbound ${outParsed.weekdayTimes.length}/${outParsed.saturdayTimes.length}/${outParsed.holidayTimes.length}, inbound ${inParsed.weekdayTimes.length}/${inParsed.saturdayTimes.length}/${inParsed.holidayTimes.length}).`
        );
      } else {
        reportLines.push(
          `- ✅ **${src.label}** (\`${src.routeId}\`): unchanged (${outParsed.weekdayTimes.length} weekday outbound / ${inParsed.weekdayTimes.length} weekday inbound).`
        );
      }
    } catch (err) {
      parseFailures.push(`${src.routeId}:${err instanceof Error ? err.message : String(err)}`);
      reportLines.push(
        `- ❌ **${src.label}** (\`${src.routeId}\`): fetch failed (${err instanceof Error ? err.message : String(err)}).`
      );
    }
  }

  // Only update updatedAt when extracted routes actually changed (prevents noisy no-op PR diffs).
  const catalogUpdatedAt =
    timetableChanges.length > 0 || !prevCatalog.updatedAt
      ? new Date().toISOString()
      : prevCatalog.updatedAt;
  const catalogPayload = buildRemoteShuttleCatalog(nextRoutes, catalogUpdatedAt);
  const catalogText = `${JSON.stringify(catalogPayload, null, 2)}\n`;
  fs.mkdirSync(path.dirname(catalogOutPath), { recursive: true });
  fs.writeFileSync(catalogOutPath, catalogText, 'utf8');

  let brokenUrls = [];
  if (checkLinks) {
    reportLines.push('', '## 2. Official Bus / Shuttle URL Health Check', '');
    let prevState = { checkedAt: '', urls: {} };
    if (fs.existsSync(stateOutPath)) {
      try {
        prevState = JSON.parse(fs.readFileSync(stateOutPath, 'utf8'));
      } catch {
        // Ignore
      }
    }

    const urls = collectCuratedBusUrls(REPO_ROOT);
    const results = await checkUrlsWithConcurrency(urls);
    const nextUrlState = {};
    const changedUrls = [];
    brokenUrls = [];

    for (const r of results) {
      nextUrlState[r.url] = {
        status: r.status,
        ok: r.ok,
        lastModified: r.lastModified,
        fingerprint: r.fingerprint,
      };
      const prevEntry = prevState.urls?.[r.url];
      if (!r.ok) {
        brokenUrls.push(r);
      } else if (prevEntry?.fingerprint && prevEntry.fingerprint !== r.fingerprint) {
        changedUrls.push(r);
      }
    }

    reportLines.push(`- Checked unique official URLs: **${urls.length}**`);
    reportLines.push(`- Reachable (2xx/3xx): **${urls.length - brokenUrls.length}**`);
    reportLines.push(`- Broken / Unreachable: **${brokenUrls.length}**`);
    reportLines.push(`- Changed header/content fingerprint since last run: **${changedUrls.length}**`);

    if (brokenUrls.length > 0) {
      reportLines.push('', '### Broken URLs');
      for (const b of brokenUrls) {
        reportLines.push(`- ❌ ${b.url} (status=${b.status}${b.error ? `, err=${b.error}` : ''})`);
      }
    }
    if (changedUrls.length > 0) {
      reportLines.push('', '### Updated Official Pages / PDFs to Review');
      for (const c of changedUrls) {
        reportLines.push(`- 📝 ${c.url} (lastModified=${c.lastModified || 'n/a'})`);
      }
    }

    fs.writeFileSync(
      stateOutPath,
      `${JSON.stringify({ checkedAt: new Date().toISOString().slice(0, 10), urls: nextUrlState }, null, 2)}\n`,
      'utf8'
    );
  }

  if (shouldUploadR2) {
    const accountId = process.env.R2_ACCOUNT_ID?.trim() || '';
    const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || '';
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || '';
    const bucket = process.env.R2_BUCKET_CATALOG?.trim() || 'komanavi-catalog';

    reportLines.push('', '## 3. R2 Remote Catalog Publish', '');
    if (accountId && accessKeyId && secretAccessKey) {
      await uploadJsonToR2({
        accountId,
        accessKeyId,
        secretAccessKey,
        bucket,
        objectKey: 'catalog/shuttle_schedules_v1.json',
        jsonText: catalogText,
      });
      reportLines.push(`- ✅ Uploaded \`catalog/shuttle_schedules_v1.json\` to R2 bucket \`${bucket}\`.`);
    } else {
      reportLines.push('- ⏭️ Skipped R2 upload (R2 credentials not configured).');
    }
  }

  const reportText = `${reportLines.join('\n')}\n`;
  if (reportOutPath) {
    fs.mkdirSync(path.dirname(reportOutPath), { recursive: true });
    fs.writeFileSync(reportOutPath, reportText, 'utf8');
  }
  console.log(reportText);

  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      `timetable_changes=${timetableChanges.length}\nbroken_urls=${brokenUrls.length}\nparse_failures=${parseFailures.length}\n`
    );
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
