import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEV_BYPASS_ALLOWED_HOSTNAMES, PRODUCTION_SUPABASE_HOSTNAME, isNonAcJpDevBypassAllowed } from '../../../supabase/functions/_shared/devBypass.ts';
import { resolveTurnstileAllowedHostnames, verifyTurnstileToken } from '../../../supabase/functions/_shared/turnstile.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const qaToken = ['QA', '_ALLOWLIST', '_EMAILS'].join('');

function walkFiles(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const filePath = path.join(root, entry.name);
    return entry.isDirectory() ? walkFiles(filePath) : [filePath];
  });
}

test('release source and existing export contain no QA allowlist identifier', () => {
  const sources = walkFiles(path.join(repoRoot, 'src'));
  const exports = walkFiles(path.join(repoRoot, 'out'));
  for (const filePath of [...sources, ...exports]) {
    const contents = fs.readFileSync(filePath, 'utf8');
    assert.equal(contents.includes(qaToken), false, `${path.relative(repoRoot, filePath)} exposes QA allowlist logic`);
  }
});

test('production Supabase project is excluded from non-ac.jp development bypass', () => {
  assert.equal(DEV_BYPASS_ALLOWED_HOSTNAMES.includes(PRODUCTION_SUPABASE_HOSTNAME), false);
  assert.equal(isNonAcJpDevBypassAllowed(true, `https://${PRODUCTION_SUPABASE_HOSTNAME}`), false);
  assert.equal(isNonAcJpDevBypassAllowed(true, 'https://remote.example.supabase.co'), false);
  assert.equal(isNonAcJpDevBypassAllowed(true, 'http://localhost:54321'), true);
  assert.equal(isNonAcJpDevBypassAllowed(false, 'http://localhost:54321'), false);
});

test('Turnstile requires the exact configured action and an allowed hostname', async () => {
  const fetcher = async () => new Response(JSON.stringify({ success: true, action: '', hostname: 'komanavi.app' }), { status: 200 });
  const result = await verifyTurnstileToken({
    token: 'one-time-test-token',
    secretKey: 'test-secret',
    expectedAction: 'auth_otp',
    allowedHostnames: ['komanavi.app'],
    fetcher,
  });
  assert.deepEqual(result, { ok: false, error: 'TURNSTILE_ACTION_MISMATCH' });
});

test('Turnstile rejects a hostname outside its allowlist and accepts configured hostnames case-insensitively', async () => {
  const makeFetcher = (data) => async () => new Response(JSON.stringify(data), { status: 200 });
  const rejected = await verifyTurnstileToken({
    token: 'one-time-test-token', secretKey: 'test-secret', expectedAction: 'auth_otp',
    allowedHostnames: ['komanavi.app'],
    fetcher: makeFetcher({ success: true, action: 'auth_otp', hostname: 'attacker.example' }),
  });
  assert.deepEqual(rejected, { ok: false, error: 'TURNSTILE_HOSTNAME_MISMATCH' });

  const accepted = await verifyTurnstileToken({
    token: 'one-time-test-token', secretKey: 'test-secret', expectedAction: 'auth_otp',
    allowedHostnames: ['KOMANAVI.APP'],
    fetcher: makeFetcher({ success: true, action: 'auth_otp', hostname: 'komanavi.app' }),
  });
  assert.equal(accepted.ok, true);
});

test('Turnstile fails closed on a missing secret unless explicitly bypassed', async () => {
  assert.deepEqual(await verifyTurnstileToken({ token: 'test-token' }), {
    ok: false,
    error: 'TURNSTILE_SECRET_MISSING',
  });
  assert.deepEqual(await verifyTurnstileToken({ allowBypass: true }), { ok: true, bypassed: true });
});

test('audit migration uses app_metadata and restricts direct user/post/comment SELECT', () => {
  const migration = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261211040000_close_audit_high_findings.sql'),
    'utf8'
  );
  assert.match(migration, /app_metadata[\s\S]{0,80}role[\s\S]{0,40}admin/i);
  assert.match(migration, /users_select_self_or_admin/i);
  assert.match(migration, /posts_select_self_or_admin/i);
  assert.match(migration, /post_comments_select_self_or_admin/i);
  assert.match(migration, /security_invoker\s*=\s*true/i);
  assert.match(migration, /get_komatomo_discovery_profiles/i);
});

test('release auth defaults exclude loopback and client feeds use only secured RPCs', () => {
  const turnstile = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/_shared/turnstile.ts'),
    'utf8'
  );
  assert.doesNotMatch(turnstile, /127\.0\.0\.1/);
  const service = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const workspaceService = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/workspaceService.ts'), 'utf8');
  const liveSocial = fs.readFileSync(path.join(repoRoot, 'src/lib/liveSocialService.ts'), 'utf8');
  const socialInteractions = fs.readFileSync(path.join(repoRoot, 'src/lib/social/socialInteractionService.ts'), 'utf8');
  const functionBody = (source, name) => {
    const start = source.indexOf(name);
    assert.notEqual(start, -1, `${name} should exist`);
    const next = source.indexOf('\nexport async function ', start + name.length);
    return source.slice(start, next === -1 ? undefined : next);
  };
  const securedReads = [
    functionBody(workspaceService, 'export async function fetchRemoteWorkspace'),
    functionBody(socialInteractions, 'export async function fetchLiveBoardPosts'),
    functionBody(socialInteractions, 'export async function fetchLiveKomaProfiles'),
  ].join('\n');
  for (const table of ['posts', 'post_comments', 'v_posts_masked', 'v_post_comments_masked', 'v_komatomo_discovery']) {
    assert.doesNotMatch(securedReads, new RegExp(`\\.from\\(['"]${table}['"]\\)\\s*\\.select`));
  }
  assert.match(service, /export \* from '@\/lib\/komanavi\/workspaceAndRealtimeService'/);
  assert.match(workspaceService, /get_komatomo_discovery_profiles/);
  assert.match(socialInteractions, /get_komatomo_discovery_profiles/);
  assert.match(liveSocial, /export \{ fetchLiveBoardPosts, fetchLiveKomaProfiles \} from '\.\/social\/socialInteractionService'/);
});

test('explicitly configured Turnstile hostnames override safe defaults', () => {
  assert.deepEqual(resolveTurnstileAllowedHostnames('stage.komanavi.app, localhost,stage.komanavi.app'), [
    'stage.komanavi.app',
    'localhost',
  ]);
  assert.ok(resolveTurnstileAllowedHostnames().includes('komanavi.app'));
});

test('security migration covers every public SECURITY DEFINER function and idempotent pg_cron setup', () => {
  const migration = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261210030000_audit_all_security_definer_and_rls.sql'),
    'utf8'
  );
  assert.match(migration, /n\.nspname\s*=\s*'public'[\s\S]*p\.prosecdef[\s\S]*p\.prokind\s*=\s*'f'/);
  assert.match(migration, /alter function %s set search_path = public, pg_temp/i);
  assert.match(migration, /revoke all on function %s from public, anon/i);
  assert.match(migration, /if exists \(select 1 from pg_extension where extname = 'pg_cron'\)/i);
  assert.match(migration, /where jobname = 'komanavi-cleanup-expired-location-pings'/i);
});

test('guest and pre-registration RPCs retain only their explicitly required roles after the function lockdown', () => {
  const migration = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261211030000_restore_explicit_guest_rpc_grants.sql'),
    'utf8'
  );
  assert.match(migration, /get_guest_board_list\(text, text, integer, integer\)[\s\S]*to anon, authenticated, service_role/i);
  assert.match(migration, /get_guest_post_detail\(uuid, text, text\)[\s\S]*to anon, authenticated, service_role/i);
  assert.match(migration, /check_deletion_cooldown_v1\(text\)[\s\S]*to anon, authenticated, service_role/i);
  assert.match(migration, /current_user_university\(\)[\s\S]*to authenticated/i);
  assert.match(migration, /is_chat_member\(uuid\)[\s\S]*to authenticated/i);
  assert.match(migration, /get_my_review_reward_status\(\)[\s\S]*to authenticated/i);
  assert.match(migration, /submit_verified_review_v10\(uuid, integer, integer, integer, integer, text, text, text, text\)[\s\S]*to authenticated/i);
  assert.doesNotMatch(migration, /to\s+public\s*;/i);
});

test('Android declared permissions are backed by app features or platform requirements', () => {
  const manifest = fs.readFileSync(path.join(repoRoot, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  const source = walkFiles(path.join(repoRoot, 'src'))
    .filter((filePath) => /\.(ts|tsx|java|kt)$/.test(filePath))
    .map((filePath) => fs.readFileSync(filePath, 'utf8'))
    .join('\n');
  const evidence = new Map([
    ['android.permission.INTERNET', /SUPABASE_URL|https:\/\//],
    ['android.permission.FOREGROUND_SERVICE', /TimedLocationShare|startTimedLocationShare/],
    ['android.permission.FOREGROUND_SERVICE_LOCATION', /FOREGROUND_SERVICE_LOCATION|TimedLocationShare/],
    ['android.permission.ACCESS_COARSE_LOCATION', /Geolocation|Location/],
    ['android.permission.ACCESS_FINE_LOCATION', /Geolocation/],
    ['android.permission.POST_NOTIFICATIONS', /Notifications\.requestPermissions|PushNotifications\.requestPermissions/],
    ['android.permission.CAMERA', /Camera\.requestPermissions|Camera\.getPhoto|Camera\.pickImages/],
    ['android.permission.RECORD_AUDIO', /MediaRecorder|getUserMedia/],
    // Capacitor BridgeWebChromeClient requests this alongside RECORD_AUDIO.
    ['android.permission.MODIFY_AUDIO_SETTINGS', /MediaRecorder|getUserMedia/],
    ['android.permission.READ_CALENDAR', /CalendarSync/],
    ['android.permission.WRITE_CALENDAR', /CalendarSync/],
    ['android.permission.READ_MEDIA_IMAGES', /Camera\.requestPermissions|Camera\.pickImages/],
    ['android.permission.READ_MEDIA_VISUAL_USER_SELECTED', /Camera\.requestPermissions|Camera\.pickImages/],
    ['android.permission.READ_EXTERNAL_STORAGE', /Camera\.requestPermissions|Camera\.pickImages/],
  ]);
  for (const match of manifest.matchAll(/<uses-permission\s+android:name="([^"]+)"/g)) {
    const permission = match[1];
    assert.ok(evidence.has(permission), `Unexpected Android permission: ${permission}`);
    assert.match(source, evidence.get(permission), `No feature call site found for ${permission}`);
  }
});
