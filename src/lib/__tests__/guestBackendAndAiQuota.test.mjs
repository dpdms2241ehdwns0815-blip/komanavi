import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_AI_QUOTA_CAPS,
  evaluateReserveAiQuotaInMemory,
  isValidGuestDeviceId,
  mapAiQuotaRejection,
  resolveAiQuotaCaps,
} from '../../../supabase/functions/_shared/aiQuotaCore.ts';
import { verifyTurnstileToken } from '../../../supabase/functions/_shared/turnstile.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

test('Phase 1 SQL migration: guest board list & 4-post read metering enforce strict privacy & 5th-post block', () => {
  const sql = fs.readFileSync(
    path.join(REPO_ROOT, 'supabase/migrations/20261209040000_guest_mode_and_ai_caps.sql'),
    'utf8'
  );

  // 1. Public board list metadata RPC
  assert.match(sql, /create or replace function public\.get_guest_board_list/i);
  assert.match(sql, /greatest\(1,\s*least\(50,\s*coalesce\(p_limit,\s*30\)\)\)/i);
  assert.match(sql, /left\(regexp_replace\(coalesce\(p\.body,\s*''\),.*60\)\s+as\s+excerpt/i);
  assert.match(sql, /public\.is_guest_public_board\(b\.name,\s*b\.is_minor\)/i);
  assert.match(sql, /\(フリマ\|譲ります\|譲渡\|過去問\|取引\|連絡\)/);
  assert.match(sql, /grant execute on function public\.get_guest_board_list\(text, text, integer, integer\) to anon, authenticated, service_role/i);

  // Never expose author_id / author_nickname / email in guest_board_list return columns
  const listFnMatch = sql.match(/create or replace function public\.get_guest_board_list[\s\S]*?returns table \(([\s\S]*?)\)/i);
  assert.ok(listFnMatch, 'get_guest_board_list must define explicit return table');
  assert.equal(/\b(author_id|author_nickname|email|content)\b/i.test(listFnMatch[1]), false);

  // 2. Guest post_reads table & 4-read limit RPC
  assert.match(sql, /create table if not exists public\.guest_post_reads/i);
  assert.match(sql, /primary key \(device_hash, post_id\)/i);
  assert.match(sql, /create policy "guest_post_reads_deny_all" on public\.guest_post_reads/i);
  assert.match(sql, /create or replace function public\.purge_expired_guest_post_reads/i);
  assert.match(sql, /create or replace function public\.get_guest_post_detail/i);
  assert.match(sql, /v_read_limit constant integer := 4/i);
  assert.match(sql, /GUEST_READ_LIMIT_REACHED/);
  assert.match(sql, /'author_id', null/);
  assert.match(sql, /'author_nickname', null/);
  assert.match(sql, /'is_op', \(c\.author_id = v_post\.raw_author_id\)/);

  // 3. Unified AI quota tables & atomic RPC locked to service_role only
  assert.match(sql, /create or replace function public\.reserve_ai_quota/i);
  assert.match(sql, /p_monthly_max integer default 10000/i);
  assert.match(sql, /p_daily_burst_max integer default 1200/i);
  assert.match(sql, /p_guest_ip_daily_limit integer default 100/i);
  assert.match(sql, /for update;/i);
  assert.match(sql, /MONTHLY_CAP_REACHED/);
  assert.match(sql, /DAILY_BURST_CAP_REACHED/);
  assert.match(sql, /IP_RATE_LIMIT_REACHED/);
  assert.match(sql, /GUEST_DAILY_LIMIT_REACHED/);
  assert.match(sql, /MEMBER_DAILY_LIMIT_REACHED/);
  assert.match(sql, /revoke all on function public\.reserve_ai_quota[\s\S]*?from public, anon, authenticated;/i);
  assert.match(sql, /grant execute on function public\.reserve_ai_quota[\s\S]*?to service_role;/i);
});

test('reserve_ai_quota semantics: guest 5/day, member 10/day, campus Wi-Fi IP 100/day, global daily 1200 & monthly 10000', () => {
  const caps = resolveAiQuotaCaps(() => undefined);
  assert.deepEqual(caps, DEFAULT_AI_QUOTA_CAPS);
  assert.deepEqual(caps, {
    monthlyMax: 10000,
    dailyBurstMax: 1200,
    memberDailyLimit: 10,
    guestDailyLimit: 5,
    guestIpDailyLimit: 100,
  });

  // Custom env overrides work
  const custom = resolveAiQuotaCaps((k) => ({
    AI_MONTHLY_MAX_CALLS: '25000',
    AI_DAILY_MAX_CALLS: '2000',
    AI_MEMBER_DAILY_LIMIT: '15',
    AI_GUEST_DAILY_LIMIT: '7',
    AI_GUEST_IP_DAILY_LIMIT: '150',
  }[k]));
  assert.equal(custom.monthlyMax, 25000);
  assert.equal(custom.dailyBurstMax, 2000);
  assert.equal(custom.memberDailyLimit, 15);
  assert.equal(custom.guestDailyLimit, 7);
  assert.equal(custom.guestIpDailyLimit, 150);

  // Simulate campus Wi-Fi (eduroam): 20 distinct guests on same IP * 5 calls = 100 calls -> ALL succeed!
  const state = {
    monthlyCount: 0,
    dailyCount: 0,
    actorCounts: new Map(),
    ipCounts: new Map(),
  };

  for (let guestIdx = 1; guestIdx <= 20; guestIdx += 1) {
    const actorKey = `guest:device-${guestIdx}`;
    for (let call = 1; call <= 5; call += 1) {
      const res = evaluateReserveAiQuotaInMemory(state, {
        actorType: 'guest',
        actorKey,
        ipHash: 'campus-eduroam-ip',
        feature: 'parse-timetable',
        caps,
      });
      assert.equal(res.allowed, true, `guest-${guestIdx} call ${call} should pass on campus IP`);
      assert.equal(res.remaining, 5 - call);
    }
  }

  assert.equal(state.ipCounts.get('ip:campus-eduroam-ip'), 100);
  assert.equal(state.dailyCount, 100);

  // Guest #1's 6th call fails with GUEST_DAILY_LIMIT_REACHED (if checked before IP, or IP if IP hit first)
  const freshState = {
    monthlyCount: 0,
    dailyCount: 0,
    actorCounts: new Map([['guest:solo', 5]]),
    ipCounts: new Map([['ip:home-ip', 5]]),
  };
  const guestBlocked = evaluateReserveAiQuotaInMemory(freshState, {
    actorType: 'guest',
    actorKey: 'guest:solo',
    ipHash: 'home-ip',
    feature: 'course-ai-tips',
    caps,
  });
  assert.equal(guestBlocked.allowed, false);
  assert.equal(guestBlocked.code, 'GUEST_DAILY_LIMIT_REACHED');
  assert.equal(freshState.dailyCount, 0, 'Rejected reservation must not increment global counter');

  // 21st guest on saturated campus IP hits IP_RATE_LIMIT_REACHED (without touching counters)
  const ipBlocked = evaluateReserveAiQuotaInMemory(state, {
    actorType: 'guest',
    actorKey: 'guest:device-21',
    ipHash: 'campus-eduroam-ip',
    feature: 'timetable-ocr-import',
    caps,
  });
  assert.equal(ipBlocked.allowed, false);
  assert.equal(ipBlocked.code, 'IP_RATE_LIMIT_REACHED');
  assert.equal(state.dailyCount, 100);

  // Member allows 10/day (independent of guest IP count) and rejects 11th
  const memberState = {
    monthlyCount: 0,
    dailyCount: 0,
    actorCounts: new Map(),
    ipCounts: new Map(),
  };
  for (let i = 1; i <= 10; i += 1) {
    const r = evaluateReserveAiQuotaInMemory(memberState, {
      actorType: 'member',
      actorKey: 'user:mem-1',
      feature: 'course-ai-tips',
      caps,
    });
    assert.equal(r.allowed, true);
    assert.equal(r.remaining, 10 - i);
  }
  const member11 = evaluateReserveAiQuotaInMemory(memberState, {
    actorType: 'member',
    actorKey: 'user:mem-1',
    feature: 'course-ai-tips',
    caps,
  });
  assert.equal(member11.allowed, false);
  assert.equal(member11.code, 'MEMBER_DAILY_LIMIT_REACHED');

  // Daily burst & Monthly cap checks
  const burstState = {
    monthlyCount: 1200,
    dailyCount: 1200,
    actorCounts: new Map(),
    ipCounts: new Map(),
  };
  const burstBlocked = evaluateReserveAiQuotaInMemory(burstState, {
    actorType: 'member',
    actorKey: 'user:mem-2',
    caps,
  });
  assert.equal(burstBlocked.allowed, false);
  assert.equal(burstBlocked.code, 'DAILY_BURST_CAP_REACHED');

  const monthState = {
    monthlyCount: 10000,
    dailyCount: 50,
    actorCounts: new Map(),
    ipCounts: new Map(),
  };
  const monthBlocked = evaluateReserveAiQuotaInMemory(monthState, {
    actorType: 'guest',
    actorKey: 'guest:other',
    ipHash: 'other-ip',
    caps,
  });
  assert.equal(monthBlocked.allowed, false);
  assert.equal(monthBlocked.code, 'MONTHLY_CAP_REACHED');

  for (const code of [
    'MONTHLY_CAP_REACHED',
    'DAILY_BURST_CAP_REACHED',
    'IP_RATE_LIMIT_REACHED',
    'GUEST_DAILY_LIMIT_REACHED',
    'MEMBER_DAILY_LIMIT_REACHED',
  ]) {
    const mapped = mapAiQuotaRejection({ code, limit: 5, remaining: 0 }, caps);
    assert.equal(mapped.httpStatus, 429);
    assert.equal(mapped.payload.code, code);
  }
});

test('Guest device ID validation & Turnstile fail-closed behavior in production', async () => {
  assert.equal(isValidGuestDeviceId('guest-device-uuid-1234'), true);
  assert.equal(isValidGuestDeviceId('short'), false);
  assert.equal(isValidGuestDeviceId('bad spaces !@#'), false);

  const noSecret = await verifyTurnstileToken({ token: '', secretKey: '' });
  assert.equal(noSecret.ok, false);
  assert.equal(noSecret.error, 'TURNSTILE_SECRET_MISSING');

  const devBypass = await verifyTurnstileToken({ token: '', secretKey: '', allowBypass: true });
  assert.equal(devBypass.ok, true);
  assert.equal(devBypass.bypassed, true);

  const prodMissing = await verifyTurnstileToken({ token: '', secretKey: 'prod-secret' });
  assert.equal(prodMissing.ok, false);
  assert.equal(prodMissing.error, 'TURNSTILE_TOKEN_MISSING');
});

test('Edge functions integrate guest quota, Turnstile, cache-0-cost, DB write protection, and No-Silent-BYOK-Fallback', () => {
  const securityTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/_shared/security.ts'), 'utf8');
  assert.match(securityTs, /x-guest-device-id/);
  assert.match(securityTs, /x-turnstile-token/);
  assert.match(securityTs, /x-byok-gemini-key/);
  const turnstileTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/_shared/turnstile.ts'), 'utf8');
  assert.match(turnstileTs, /allowBypass === true/);
  assert.match(turnstileTs, /TURNSTILE_SECRET_MISSING/);

  const tipsTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/course-ai-tips/index.ts'), 'utf8');
  assert.match(tipsTs, /resolveAiCallerContext/);
  assert.match(tipsTs, /enforceGuestTurnstile/);
  assert.match(tipsTs, /reserveAiQuotaOrReject/);
  assert.match(tipsTs, /billingSource:\s*"cache"/);
  assert.match(tipsTs, /if \(hasByokKey\) return buildByokErrorResponse\(err\);/);

  const parseTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/parse-timetable/index.ts'), 'utf8');
  assert.match(parseTs, /resolveAiCallerContext/);
  assert.match(parseTs, /enforceGuestTurnstile/);
  assert.match(parseTs, /reserveAiQuotaOrReject/);
  assert.match(parseTs, /classifyByokGeminiError/);
  assert.doesNotMatch(parseTs, /consume_ai_daily_quota\b/);

  const ocrTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/timetable-ocr-import/index.ts'), 'utf8');
  assert.match(ocrTs, /resolveAiCallerContext/);
  assert.match(ocrTs, /enforceGuestTurnstile/);
  assert.match(ocrTs, /reserveAiQuotaOrReject/);
  assert.match(ocrTs, /caller\.actorType === 'member'/);
  assert.match(ocrTs, /classifyByokGeminiError/);
  assert.doesNotMatch(ocrTs, /consume_ai_daily_quota\b/);
});
