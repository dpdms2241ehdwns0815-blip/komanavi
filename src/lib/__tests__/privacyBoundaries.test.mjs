import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const privacySql = read('../../../supabase/migrations/20261211070000_privacy_boundaries_minimal_logging.sql');
const locationClient = read('../liveLocationAndPush.ts');
const anonymousMapper = read('../anonymousAuthorMask.ts');
const edgeSecurity = read('../../../supabase/functions/_shared/security.ts');
const edgeLogger = read('../../../supabase/functions/_shared/structuredLog.ts');
const clientLogger = read('../safeLogger.ts');
const geminiHelper = read('../../../supabase/functions/_shared/gemini.ts');
const timetableFunction = read('../../../supabase/functions/parse-timetable/index.ts');
const legalDocs = read('../../data/legalDocuments.ts');
const mediaWorker = read('../../../workers/media-api/src/index.ts');
const mediaCleanup = read('../../../workers/media-api/src/cleanup.ts');
const purgeMigration = read('../../../supabase/migrations/20261209010000_lockdown_users_rls_and_media_purge.sql');
const groupAccessMigration = read('../../../supabase/migrations/20261211080000_scope_campus_group_admin_access.sql');
const voiceAdminMigration = read('../../../supabase/migrations/20261211090000_close_voice_storage_and_admin_gaps.sql');
const aiQuotaSecurity = read('../../../supabase/functions/_shared/aiQuota.ts');
const turnstileSecurity = read('../../../supabase/functions/_shared/turnstile.ts');
const studentIdPurgeMigration = read('../../../supabase/migrations/20261211100000_purge_student_id_legacy_and_enforce_privacy.sql');
const mobileRelease = read('../../../scripts/mobile-release.mjs');
const androidVariant = read('../../../scripts/build-android-variant.bat');
const packageJson = read('../../../package.json');
const mediaWrangler = read('../../../workers/media-api/wrangler.toml');

const { hmacGuestIpHash } = await import('../../../supabase/functions/_shared/aiQuotaCore.ts');

test('location peers use a campus RPC with coarse coordinates and metadata-only realtime events', () => {
  assert.match(locationClient, /rpc\('get_coarsened_live_campus_pings'/);
  assert.doesNotMatch(locationClient, /from\('location_pings'\)\s*\.select/);
  assert.match(locationClient, /table: 'location_ping_events'/);
  assert.match(privacySql, /round\(p\.lat \/ cell\.lat_step\) \* cell\.lat_step/);
  assert.match(privacySql, /round\(p\.lng \/ cell\.lng_step\) \* cell\.lng_step/);
  assert.match(privacySql, /p\.expires_at > now\(\)/);
  assert.match(privacySql, /p\.updated_at > now\(\) - interval '24 hours'/);
  assert.match(privacySql, /new\.expires_at := now\(\) \+ interval '30 minutes'/);
  assert.match(privacySql, /LOCATION_UNIVERSITY_MISMATCH/);
  assert.match(privacySql, /drop table public\.location_pings/);
  assert.match(privacySql, /add table public\.location_ping_events/);
});

test('anonymous RPCs and client mapping hide author IDs, nicknames, and EXP while retaining relation flags', () => {
  assert.match(privacySql, /case when p\.is_anonymous then null else p\.author_id end/);
  assert.match(privacySql, /case when p\.is_anonymous then null else u\.nickname end/);
  assert.match(privacySql, /case when p\.is_anonymous then null else coalesce\(u\.exp_points, 0\) end/);
  assert.match(privacySql, /case when c\.is_anonymous then null else c\.author_id end/);
  assert.match(privacySql, /case when c\.is_anonymous then null else u\.nickname end/);
  assert.match(privacySql, /case when c\.is_anonymous then null else coalesce\(u\.exp_points, 0\) end/);
  assert.match(privacySql, /\(p\.author_id = v_uid\)/);
  assert.match(privacySql, /\(c\.author_id = p\.author_id\)/);
  assert.match(anonymousMapper, /author_exp_points: null/);
  assert.match(anonymousMapper, /const exp = isAnon \? 0/);
  assert.match(anonymousMapper, /\{ isOp: true \}/);
});

test('rate-limit persistence and logs use HMAC identifiers, not raw keys or provider messages', () => {
  assert.match(edgeSecurity, /const rateLimitHmac = await hmacLogIdentifier\(rateKey\)/);
  assert.match(edgeSecurity, /p_key: rateLimitHmac/);
  assert.doesNotMatch(edgeSecurity, /p_key: rateKey/);
  assert.match(edgeLogger, /name: 'HMAC'/);
  assert.doesNotMatch(edgeLogger, /console\.(log|warn|error)\([^\n]*(?:value|message|url|email|ip)/i);
  assert.doesNotMatch(clientLogger, /record\.message|error\.message|\.stack|authorization/i);
  assert.match(geminiHelper, /errorText: safeGeminiErrorCode/);
  assert.doesNotMatch(geminiHelper, /lastError\.slice/);
  assert.doesNotMatch(timetableFunction, /aiResult\.errorText[^\n]*detail/);
});

test('privacy copy covers minimized logs, auth email processing, account enumeration, and delayed media purge', () => {
  assert.match(legalDocs, /画面遷移・クリック履歴や行動プロファイルを目的として記録しません/);
  assert.match(legalDocs, /HMAC識別子/);
  assert.match(legalDocs, /SHA-256ハッシュ/);
  assert.match(legalDocs, /登録有無にかかわらず同一の受付応答/);
  assert.match(legalDocs, /media_purge_queue/);
  assert.match(legalDocs, /Resend/);
});

test('private chat media is membership-scoped and purge failures remain retryable', () => {
  assert.match(mediaWorker, /segments\.length !== 4/);
  assert.match(mediaWorker, /store\.isThreadParticipant\(threadId, auth\.userId\)/);
  assert.match(mediaWorker, /private, no-store/);
  assert.match(mediaWorker, /application\/octet-stream/);
  assert.match(mediaCleanup, /throw Object\.assign\(new Error\('MEDIA_PURGE_BATCH_FAILED'\)/);
  assert.match(mediaCleanup, /lastSuccessAt/);
  assert.match(purgeMigration, /insert into public\.media_purge_queue/);
  assert.ok(purgeMigration.indexOf('insert into public.media_purge_queue') < purgeMigration.indexOf('delete from auth.users'));
});

test('campus group admin access uses trusted app metadata and reflects current profile names', () => {
  assert.match(groupAccessMigration, /auth\.jwt\(\)->'app_metadata'->>'role'\) = 'admin'/);
  assert.doesNotMatch(groupAccessMigration, /auth\.jwt\(\)->>'email'/i);
  assert.match(groupAccessMigration, /nullif\(u\.nickname, ''\), m\.display_name/);
});

test('voice-intro storage policies are owner-folder scoped and replace the broad legacy policy', () => {
  assert.match(voiceAdminMigration, /drop policy if exists[\s\S]*koma-voice-intros/);
  assert.match(voiceAdminMigration, /Users manage own koma voice intro/);
  for (const command of ['select', 'insert', 'update', 'delete']) {
    assert.match(voiceAdminMigration, new RegExp(`on storage\\.objects for ${command} to authenticated`, 'i'));
  }
  const predicates = voiceAdminMigration.match(/bucket_id = 'koma-voice-intros'/g) ?? [];
  assert.ok(predicates.length >= 5, 'each CRUD policy must limit the target bucket');
  assert.ok((voiceAdminMigration.match(/\(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/g) ?? []).length >= 5);
  assert.doesNotMatch(voiceAdminMigration, /auth\.role\(\)\s*=\s*'authenticated'/);
});

test('Edge administrator checks use trusted app_metadata, and guest IP quota identifiers use HMAC', async () => {
  assert.doesNotMatch(edgeSecurity, /MASTER_UNIVERSITY_EMAIL|isMasterUniversityEmail/);
  assert.match(edgeSecurity, /data\.user\.app_metadata\?\.role === 'admin'/);
  assert.doesNotMatch(aiQuotaSecurity, /isMasterUniversityEmail|sha256Hex\(`komanavi-ip:/);
  assert.match(aiQuotaSecurity, /AI_GUEST_IP_HMAC_SECRET/);
  assert.match(aiQuotaSecurity, /AI_GUEST_IP_PEPPER/);
  assert.doesNotMatch(aiQuotaSecurity, /OTP_PEPPER/);
  const first = await hmacGuestIpHash('203.0.113.42', 'test-secret-a');
  const repeat = await hmacGuestIpHash('203.0.113.42', 'test-secret-a');
  const rotated = await hmacGuestIpHash('203.0.113.42', 'test-secret-b');
  assert.equal(first, repeat);
  assert.notEqual(first, rotated);
  assert.equal(await hmacGuestIpHash('203.0.113.42', ''), null);
});

test('Turnstile errors are fixed and student-ID verification has been purged', () => {
  assert.match(turnstileSecurity, /error: 'TURNSTILE_NETWORK_ERROR'/);
  assert.doesNotMatch(turnstileSecurity, /err\.message|error: `TURNSTILE_HTTP_\$\{/);
  assert.match(turnstileSecurity, /logStructured\('warn', 'turnstile_provider_request_failed'/);
  assert.throws(() => read('../../../supabase/functions/verify-koma-id/index.ts'));
  assert.match(studentIdPurgeMigration, /drop function if exists public\.admin_finalize_koma_id_v10\(uuid, text, text\)/);
  assert.match(studentIdPurgeMigration, /drop function if exists public\.purge_expired_koma_id_docs_v10\(\)/);
  assert.match(studentIdPurgeMigration, /drop table if exists public\.koma_id_verifications/);
  assert.match(studentIdPurgeMigration, /like '%koma-id-verify%'/);
  assert.doesNotMatch(studentIdPurgeMigration, /delete from storage\.objects/);
});

test('voice storage remains private and mobile admin assets are removed before cap sync', () => {
  assert.match(voiceAdminMigration, /media_purge_queue \(owner_id, object_key, bucket_type, storage_bucket\)/);
  assert.match(mediaWrangler, /crons\s*=\s*\["0 \*\/6 \* \* \*"\]/);
  assert.match(mobileRelease, /run\('pnpm build:release'\);\s*removeMobileAdminAssets\(\['out'\]\);\s*verifyMobileBundles\(\['out'\]\);\s*run\('npx cap sync android'\)/);
  assert.match(mobileRelease, /run\('pnpm build:qa'\);\s*removeMobileAdminAssets\(\['out'\]\);\s*verifyMobileBundles\(\['out'\]\);\s*run\('npx cap sync android'\)/);
  assert.match(androidVariant, /call pnpm build:release[\s\S]*strip-build-admin[\s\S]*verify-build-admin[\s\S]*call npx cap sync android/);
  assert.match(packageJson, /build:release && node scripts\/mobile-release\.mjs strip-build-admin && node scripts\/mobile-release\.mjs verify-build-admin && npx cap sync/);
});
