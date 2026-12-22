import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const mockSupabase = `data:text/javascript,${encodeURIComponent(`
  export const isSupabaseConfigured = true;
  export let calls = [];
  export let reply;
  export function reset(newReply) {
    calls = [];
    reply = newReply;
  }
  export const supabase = {
    rpc(name, params) {
      return { abortSignal(signal) {
        calls.push({ name, params, signal });
        return reply(signal);
      } };
    },
  };
`)}`;

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@/lib/supabase') return nextResolve(mockSupabase, context);
    if (specifier === '@/lib/requestTimeout') {
      return nextResolve(new URL('../requestTimeout.ts', import.meta.url).href, context);
    }
    return nextResolve(specifier, context);
  },
});
test.after(() => hooks.deregister());

const {
  aggregateTransitDelayReports,
  buildOfficialYahooTransitUrl,
  checkTransitReportCooldown,
  fetchTransitDelaySummaries,
  normalizeTransitLineKey,
  retainTransitDelaySummaries,
} = await import('../transitDelayReport.ts');
const rpc = await import(mockSupabase);

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('buildOfficialYahooTransitUrl maps known commuter lines and falls back cleanly to regional area URL', () => {
  assert.equal(
    buildOfficialYahooTransitUrl('JR京都線', 6),
    'https://transit.yahoo.co.jp/diainfo/267/0'
  );
  assert.equal(
    buildOfficialYahooTransitUrl('山手線', 4),
    'https://transit.yahoo.co.jp/diainfo/21/0'
  );
  assert.equal(
    buildOfficialYahooTransitUrl('阪急京都線', 6),
    'https://transit.yahoo.co.jp/diainfo/322/0'
  );
  assert.equal(
    buildOfficialYahooTransitUrl('未知のローカル線', 6),
    'https://transit.yahoo.co.jp/diainfo/area/6'
  );
  assert.equal(
    buildOfficialYahooTransitUrl(null, 99),
    'https://transit.yahoo.co.jp/diainfo/area/4'
  );
});

test('aggregateTransitDelayReports keeps only 60-minute window and reflects resumed recovery when predominant', () => {
  const now = Date.UTC(2026, 11, 14, 0, 0, 0);
  const key = normalizeTransitLineKey('JR京都線');

  const active = aggregateTransitDelayReports(
    [
      { lineKey: 'JR京都線', lineName: 'JR京都線', status: 'delayed', createdAtMs: now - 70 * 60_000 }, // expired
      { lineKey: 'JR京都線', lineName: 'JR京都線', status: 'delayed', createdAtMs: now - 12 * 60_000 },
      { lineKey: 'JR京都線', lineName: 'JR京都線', status: 'delayed', createdAtMs: now - 4 * 60_000 },
    ],
    now
  );
  assert.equal(active[key]?.delayedCount, 2);
  assert.equal(active[key]?.isDelayed, true);
  assert.equal(active[key]?.badgeLabel, '遅延報告 2件 · 4分前');

  const recovered = aggregateTransitDelayReports(
    [
      { lineKey: 'JR京都線', lineName: 'JR京都線', status: 'delayed', createdAtMs: now - 25 * 60_000 },
      { lineKey: 'JR京都線', lineName: 'JR京都線', status: 'resumed', createdAtMs: now - 2 * 60_000 },
    ],
    now
  );
  assert.equal(recovered[key]?.isDelayed, false);
  assert.equal(recovered[key]?.badgeLabel, null);
});

test('checkTransitReportCooldown enforces 15-minute cooldown per user and line', () => {
  const now = Date.UTC(2026, 11, 14, 0, 0, 0);
  assert.deepEqual(checkTransitReportCooldown(null, now), { allowed: true, remainingMinutes: 0 });
  assert.deepEqual(checkTransitReportCooldown(now - 5 * 60_000, now), {
    allowed: false,
    remainingMinutes: 10,
  });
  assert.deepEqual(checkTransitReportCooldown(now - 15 * 60_000, now), {
    allowed: true,
    remainingMinutes: 0,
  });
});

test('a missing summary RPC reports failure and retry can recover with an empty result', async () => {
  rpc.reset(async () => rpc.calls.length === 1
    ? { data: null, error: { code: 'PGRST202' } }
    : { data: [], error: null });

  assert.deepEqual(await fetchTransitDelaySummaries('ritsumei'), { status: 'error', summaries: {} });
  assert.deepEqual(await fetchTransitDelaySummaries('ritsumei'), { status: 'ready', summaries: {} });
  assert.equal(rpc.calls.length, 2);
  assert.equal(rpc.calls[1].name, 'get_transit_delay_summary');
  assert.deepEqual(rpc.calls[1].params, { p_university_id: 'ritsumei', p_window_minutes: 60 });
});

test('failed refresh preserves recent summaries and drops expired badges', async () => {
  const nowMs = Date.UTC(2026, 11, 14);
  const key = normalizeTransitLineKey('JR京都線');
  const row = {
    line_key: 'JR京都線',
    line_name: 'JR京都線',
    delayed_count: 2,
    latest_status: 'delayed',
    latest_reported_at: new Date(nowMs - 4 * 60_000).toISOString(),
  };
  rpc.reset(async () => rpc.calls.length === 1
    ? { data: [row], error: null }
    : Promise.reject(new TypeError('Failed to fetch')));
  const first = await fetchTransitDelaySummaries('ritsumei', { nowMs });
  assert.equal(first.status, 'ready');
  assert.equal(first.summaries[key].badgeLabel, '遅延報告 2件 · 4分前');
  const failure = await fetchTransitDelaySummaries('ritsumei', { nowMs });
  assert.equal(failure.status, 'error');
  const retryAt = nowMs + 2 * 60_000;
  const retained = retainTransitDelaySummaries(first.summaries, failure.summaries, retryAt);
  assert.equal(retained[key].badgeLabel, '遅延報告 2件 · 6分前');
  assert.deepEqual(retainTransitDelaySummaries(retained, {}, nowMs + 60 * 60_000), {});
});

test('offline summary uses local reports without a request and retries online', async (t) => {
  const nowMs = Date.UTC(2026, 11, 14);
  const key = normalizeTransitLineKey('JR京都線');
  let online = false;
  t.mock.getter(globalThis, 'navigator', () => ({ onLine: online }));
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: { getItem: (storageKey) => storageKey === 'komanavi_transit_delay_reports_v1_ritsumei'
      ? JSON.stringify([{ lineKey: key, lineName: 'JR京都線', status: 'delayed', createdAtMs: nowMs }])
      : null } },
  });
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  });
  rpc.reset(async () => ({ data: [], error: null }));

  const offline = await fetchTransitDelaySummaries('ritsumei', { nowMs });
  assert.equal(offline.status, 'offline');
  assert.equal(offline.summaries[key].delayedCount, 1);
  assert.equal(rpc.calls.length, 0);
  online = true;
  const recovered = await fetchTransitDelaySummaries('ritsumei', { nowMs });
  assert.equal(recovered.status, 'ready');
  assert.deepEqual(recovered.summaries, offline.summaries);
  assert.equal(rpc.calls.length, 1);
});

test('sync-transit-notices covers 07:00-21:30 JST commute window and migration defines RLS + 15-min cooldown', () => {
  const fnSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/sync-transit-notices/index.ts'),
    'utf8'
  );
  assert.match(fnSrc, /isCommuteWindowJst/);
  assert.match(fnSrc, /mins >= 7 \* 60 && mins <= 21 \* 60 \+ 30/);
  assert.match(fnSrc, /insertFreshInAppNotificationsAndDispatchPush/);

  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261214050000_add_transit_delay_reports.sql'),
    'utf8'
  );
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.transit_delay_reports/i);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /auth\.uid\(\)\s*=\s*reporter_id/i);
  assert.match(sql, /interval '15 minutes'/i);
  assert.match(sql, /get_transit_delay_summary/i);
  assert.match(sql, /submit_transit_delay_report/i);
});
