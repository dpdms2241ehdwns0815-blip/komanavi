#!/usr/bin/env node
/**
 * Unified Crawler & Workflow Failure Notifier for KomaNavi.
 *
 * Delivers deduplicated failure alerts to:
 *   1. Telegram Bot API (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`)
 *   2. Proton Mail / Official Gmail (`RESEND_API_KEY` directly, or existing `SUPABASE_URL/functions/v1/send-support-ticket-email`)
 *   3. GitHub Issue tracker (`GITHUB_TOKEN` + `GITHUB_REPOSITORY`) with `<!-- notified-run:ID -->` deduplication
 *
 * Supports:
 *   - Immediate failure reporting for a single failed run or soft-failure (`--workflow-name`, `--run-id`, ...)
 *   - Repository-wide sweep (`--sweep`) covering all existing & future `.github/workflows/*.yml` files automatically.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WATCHDOG_ISSUE_TITLE = '[Monitor] 크롤러・자동화 워크플로우 실패 알림';
const DEFAULT_RECIPIENTS = ['wootama0@protonmail.ch', 'komanavi.official@gmail.com'];
const WATCHDOG_WORKFLOW_PATH = '.github/workflows/crawl_failure_alert_watchdog.yml';

export function extractNotifiedRunIds(issueBody) {
  const ids = new Set();
  if (typeof issueBody !== 'string' || !issueBody) return ids;
  for (const m of issueBody.matchAll(/<!--\s*notified-run:([A-Za-z0-9_:-]+)\s*-->/g)) {
    ids.add(m[1]);
  }
  return ids;
}

export function findUnnotifiedFailedRuns({
  runs,
  notifiedRunIds,
  lookbackMs = 26 * 3600_000,
  nowMs = Date.now(),
}) {
  const cutoffMs = nowMs - lookbackMs;
  const out = [];
  for (const run of runs) {
    if (!run || typeof run !== 'object') continue;
    const runPath = String(run.path || '');
    if (runPath === WATCHDOG_WORKFLOW_PATH) continue;
    const conclusion = String(run.conclusion || '');
    if (conclusion !== 'failure' && conclusion !== 'timed_out' && conclusion !== 'startup_failure') {
      continue;
    }
    const createdMs = Date.parse(String(run.updated_at || run.created_at || ''));
    if (Number.isFinite(createdMs) && createdMs < cutoffMs) continue;
    const idStr = String(run.id || '');
    if (!idStr || notifiedRunIds.has(idStr)) continue;
    out.push(run);
  }
  return out;
}

export function formatCrawlFailureAlert({
  repo,
  workflowName,
  runId,
  runUrl,
  conclusion,
  failedSteps = [],
  detailsText = '',
  occurredAtIso = new Date().toISOString(),
}) {
  const jstTime = new Date(Date.parse(occurredAtIso) + 9 * 3600_000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 16);
  const subject = `[KomaNavi Alert] ${workflowName} (${conclusion || 'failure'})`.slice(0, 180);
  const stepLine =
    failedSteps.length > 0 ? `- 失敗ステップ: ${failedSteps.join(', ')}` : '- 失敗ステップ: (Actionsログを確認)';
  const trimmedDetails = detailsText.trim().slice(0, 1500);

  const lines = [
    `⚠️ KomaNavi 自動化・クローラー失敗検知`,
    `- リポジトリ: ${repo || 'komanavi'}`,
    `- ワークフロー: ${workflowName}`,
    `- 結果: ${conclusion || 'failure'}`,
    `- 時刻: ${jstTime} JST`,
    stepLine,
    runId ? `- Run ID: ${runId}` : '',
    runUrl ? `- Actions URL: ${runUrl}` : '',
  ].filter(Boolean);

  if (trimmedDetails) {
    lines.push('', '--- 詳細 ---', trimmedDetails);
  }

  return {
    subject,
    text: lines.join('\n'),
  };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 12_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text().catch(() => '');
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

async function githubRequest(repo, token, endpoint, method = 'GET', bodyObj = null) {
  const url = endpoint.startsWith('http')
    ? endpoint
    : `https://api.github.com/repos/${repo}${endpoint}`;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'KomaNavi-FailureWatchdog/1.0',
  };
  if (bodyObj) headers['Content-Type'] = 'application/json';
  return fetchJsonWithTimeout(url, {
    method,
    headers,
    body: bodyObj ? JSON.stringify(bodyObj) : undefined,
  });
}

async function fetchFailedJobSteps(repo, token, runId) {
  if (!repo || !token || !runId || !/^\d+$/.test(String(runId))) return [];
  const res = await githubRequest(repo, token, `/actions/runs/${runId}/jobs?per_page=30`);
  if (!res.ok || !res.json?.jobs) return [];
  const failed = [];
  for (const job of res.json.jobs) {
    if (job.conclusion !== 'failure' && job.conclusion !== 'timed_out') continue;
    const steps = Array.isArray(job.steps)
      ? job.steps.filter((s) => s.conclusion === 'failure').map((s) => s.name)
      : [];
    failed.push(steps.length > 0 ? `${job.name} (${steps.join(', ')})` : String(job.name));
  }
  return failed;
}

async function loadWatchdogIssue(repo, token) {
  if (!repo || !token) return null;
  const res = await githubRequest(
    repo,
    token,
    '/issues?state=open&labels=crawler-alert&per_page=20'
  );
  if (!res.ok || !Array.isArray(res.json)) return null;
  return res.json.find((issue) => issue.title === WATCHDOG_ISSUE_TITLE) ?? res.json[0] ?? null;
}

async function recordWatchdogIssue(repo, token, existingIssue, entries) {
  if (!repo || !token || entries.length === 0) return false;
  const appendBlock = entries
    .map(
      (e) =>
        `### ${e.workflowName} (${e.conclusion})\n${e.text}\n<!-- notified-run:${e.dedupeId} -->`
    )
    .join('\n\n');

  if (existingIssue) {
    await githubRequest(
      repo,
      token,
      `/issues/${existingIssue.number}/comments`,
      'POST',
      { body: appendBlock }
    );
    const mergedBody = `${existingIssue.body || ''}\n${entries
      .map((e) => `<!-- notified-run:${e.dedupeId} -->`)
      .join('\n')}`.slice(-25_000);
    await githubRequest(repo, token, `/issues/${existingIssue.number}`, 'PATCH', {
      body: mergedBody,
    });
    return true;
  }

  const body = [
    'クローラーまたは自動化ワークフローで失敗が検出されました。修正後にこのIssueをCloseできます。',
    '',
    appendBlock,
  ].join('\n');

  const created = await githubRequest(repo, token, '/issues', 'POST', {
    title: WATCHDOG_ISSUE_TITLE,
    body: body.slice(0, 60_000),
    labels: ['crawler-alert'],
  });
  return created.ok;
}

export async function sendTelegramAlert(text, env = process.env) {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const rawChatIds = (env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !rawChatIds) return { channel: 'telegram', sent: false, reason: 'not_configured' };

  const chatIds = rawChatIds
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let sentAny = false;
  let lastError = '';
  for (const chatId of chatIds) {
    const res = await fetchJsonWithTimeout(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 3900),
        disable_web_page_preview: true,
      }),
    });
    if (res.ok && res.json?.ok !== false) {
      sentAny = true;
    } else {
      lastError = `status=${res.status}:${res.text.slice(0, 160)}`;
    }
  }
  return { channel: 'telegram', sent: sentAny, error: lastError || undefined };
}

export async function sendProtonOrEmailAlert({ subject, text }, env = process.env) {
  const resendApiKey = (env.RESEND_API_KEY || '').trim();
  const recipients = (env.ALERT_EMAIL_TO || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const toList = recipients.length > 0 ? recipients : DEFAULT_RECIPIENTS;
  const fromEmail =
    (env.SUPPORT_FROM_EMAIL || env.OTP_FROM_EMAIL || '').trim() ||
    'KomaNavi Alert <onboarding@resend.dev>';

  if (resendApiKey) {
    const res = await fetchJsonWithTimeout('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: toList,
        subject,
        text,
      }),
    });
    return {
      channel: 'resend_proton',
      sent: res.ok,
      error: res.ok ? undefined : `status=${res.status}:${res.text.slice(0, 160)}`,
    };
  }

  // Fallback to existing Supabase `send-support-ticket-email` Edge Function (delivers to wootama0@protonmail.ch)
  const supabaseUrl = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  if (supabaseUrl) {
    const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || '').trim();
    const headers = { 'Content-Type': 'application/json' };
    if (serviceKey) {
      headers.Authorization = `Bearer ${serviceKey}`;
      headers.apikey = serviceKey;
    }
    const res = await fetchJsonWithTimeout(`${supabaseUrl}/functions/v1/send-support-ticket-email`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        subject,
        detail: text.slice(0, 4900),
        category: 'ops_crawler_alert',
      }),
    });
    const delivered = res.ok && res.json?.ok === true;
    return {
      channel: 'supabase_support_email_proton',
      sent: delivered,
      error: delivered ? undefined : `status=${res.status}:${res.text.slice(0, 160)}`,
    };
  }

  return { channel: 'email_proton', sent: false, reason: 'not_configured' };
}

function getArg(args, prefix) {
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : '';
}

async function main() {
  const args = process.argv.slice(2);
  const isSweep = args.includes('--sweep');
  const repo = (getArg(args, '--repo=') || process.env.GITHUB_REPOSITORY || '').trim();
  const token = (process.env.GITHUB_TOKEN || '').trim();
  const summaryFile = (getArg(args, '--summary-file=') || process.env.ALERT_SUMMARY_FILE || '').trim();

  const existingIssue = await loadWatchdogIssue(repo, token);
  const notifiedRunIds = extractNotifiedRunIds(existingIssue?.body || '');

  const candidates = [];

  if (isSweep) {
    if (!repo || !token) {
      console.log('Sweep skipped: GITHUB_REPOSITORY or GITHUB_TOKEN missing.');
      return;
    }
    const runsRes = await githubRequest(repo, token, '/actions/runs?per_page=40');
    const runs = Array.isArray(runsRes.json?.workflow_runs) ? runsRes.json.workflow_runs : [];
    const missed = findUnnotifiedFailedRuns({ runs, notifiedRunIds });
    for (const run of missed) {
      const failedSteps = await fetchFailedJobSteps(repo, token, run.id);
      const alert = formatCrawlFailureAlert({
        repo,
        workflowName: String(run.name || run.path || 'Unknown Workflow'),
        runId: String(run.id),
        runUrl: String(run.html_url || ''),
        conclusion: String(run.conclusion || 'failure'),
        failedSteps,
        occurredAtIso: String(run.updated_at || run.created_at || new Date().toISOString()),
      });
      candidates.push({
        dedupeId: String(run.id),
        workflowName: String(run.name || 'Workflow'),
        conclusion: String(run.conclusion || 'failure'),
        ...alert,
      });
    }
  } else {
    const workflowName = (
      getArg(args, '--workflow-name=') ||
      process.env.ALERT_WORKFLOW_NAME ||
      'KomaNavi Workflow'
    ).trim();
    const runId = (getArg(args, '--run-id=') || process.env.ALERT_RUN_ID || process.env.GITHUB_RUN_ID || '').trim();
    const conclusion = (
      getArg(args, '--conclusion=') ||
      process.env.ALERT_CONCLUSION ||
      'failure'
    ).trim();
    const runUrl = (
      getArg(args, '--run-url=') ||
      process.env.ALERT_RUN_URL ||
      (repo && runId ? `https://github.com/${repo}/actions/runs/${runId}` : '')
    ).trim();
    const dedupeId = getArg(args, '--dedupe-id=') || `${runId || Date.now()}:${conclusion}`;

    if (notifiedRunIds.has(dedupeId) || (runId && notifiedRunIds.has(runId))) {
      console.log(`Already notified for run ${dedupeId}; skipping duplicate alert.`);
      return;
    }

    let detailsText = '';
    if (summaryFile && fs.existsSync(summaryFile)) {
      detailsText = fs.readFileSync(summaryFile, 'utf8');
    }
    const failedSteps = await fetchFailedJobSteps(repo, token, runId);
    const alert = formatCrawlFailureAlert({
      repo,
      workflowName,
      runId,
      runUrl,
      conclusion,
      failedSteps,
      detailsText,
    });
    candidates.push({
      dedupeId,
      workflowName,
      conclusion,
      ...alert,
    });
  }

  if (candidates.length === 0) {
    console.log('No unnotified crawler/workflow failures found.');
    return;
  }

  const combinedSubject =
    candidates.length === 1
      ? candidates[0].subject
      : `[KomaNavi Alert] ${candidates.length}件のワークフロー失敗検知`;
  const combinedText = candidates.map((c) => c.text).join('\n\n====================\n\n');

  const [telegramResult, emailResult, issueRecorded] = await Promise.all([
    sendTelegramAlert(combinedText),
    sendProtonOrEmailAlert({ subject: combinedSubject, text: combinedText }),
    recordWatchdogIssue(repo, token, existingIssue, candidates).catch(() => false),
  ]);

  console.log(
    JSON.stringify(
      {
        notifiedCount: candidates.length,
        telegramResult,
        emailResult,
        issueRecorded,
      },
      null,
      2
    )
  );
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
