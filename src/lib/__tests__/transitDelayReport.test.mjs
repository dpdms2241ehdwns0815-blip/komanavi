import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  aggregateTransitDelayReports,
  buildOfficialYahooTransitUrl,
  checkTransitReportCooldown,
  normalizeTransitLineKey,
} from '../transitDelayReport.ts';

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
