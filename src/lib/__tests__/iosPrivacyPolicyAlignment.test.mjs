import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { sanitizeWorkerErrorCode } from '../../../workers/media-api/src/cleanup.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

function readRepo(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

test('iOS PrivacyInfo.xcprivacy enforces non-tracking, required reason APIs, and App Store Connect data parity', () => {
  const manifest = readRepo('ios/App/App/PrivacyInfo.xcprivacy').replace(/\r\n/g, '\n');
  const pbxproj = readRepo('ios/App/App.xcodeproj/project.pbxproj');

  // Bundle ID & manifest inclusion in Xcode project
  assert.match(pbxproj, /PRODUCT_BUNDLE_IDENTIFIER\s*=\s*jp\.komanavi\.app;/);
  assert.match(pbxproj, /PrivacyInfo\.xcprivacy/);

  // Non-tracking guarantees
  assert.ok(manifest.includes('<key>NSPrivacyTracking</key>\n\t<false/>'));
  assert.ok(manifest.includes('<key>NSPrivacyTrackingDomains</key>\n\t<array/>'));
  assert.doesNotMatch(manifest, /<key>NSPrivacyCollectedDataTypeTracking<\/key>\s*<true\/>/);

  // Required reason APIs
  for (const apiToken of [
    'NSPrivacyAccessedAPICategoryUserDefaults',
    'CA92.1',
    'NSPrivacyAccessedAPICategoryFileTimestamp',
    'C617.1',
    'NSPrivacyAccessedAPICategoryDiskSpace',
    'E174.1',
    'NSPrivacyAccessedAPICategorySystemBootTime',
    '35F9.1',
  ]) {
    assert.ok(manifest.includes(apiToken), `Missing Required Reason API token: ${apiToken}`);
  }

  // Collected data types aligned with App Store Connect labels
  for (const dataType of [
    'NSPrivacyCollectedDataTypeName',
    'NSPrivacyCollectedDataTypeEmailAddress',
    'NSPrivacyCollectedDataTypeUserID',
    'NSPrivacyCollectedDataTypePhotosorVideos',
    'NSPrivacyCollectedDataTypeAudioData',
    'NSPrivacyCollectedDataTypePreciseLocation',
    'NSPrivacyCollectedDataTypeCoarseLocation',
    'NSPrivacyCollectedDataTypeOtherUserContent',
    'NSPrivacyCollectedDataTypeDeviceID',
    'NSPrivacyCollectedDataTypeOtherDiagnosticData',
  ]) {
    assert.ok(manifest.includes(dataType), `Missing collected data type: ${dataType}`);
  }

  // Diagnostic data must NOT be linked to user identity
  assert.match(
    manifest,
    /NSPrivacyCollectedDataTypeOtherDiagnosticData<\/string>\s*<key>NSPrivacyCollectedDataTypeLinked<\/key><false\/>/
  );
  // IAP disabled in v1 -> no PurchaseHistory declared
  assert.doesNotMatch(manifest, /NSPrivacyCollectedDataTypePurchaseHistory/);
});

test('iOS Info.plist and template keep only used permissions with minimal-collection usage descriptions', () => {
  const infoPlist = readRepo('ios/App/App/Info.plist');
  const template = readRepo('docs/IOS_INFO_PLIST_TEMPLATE.xml');

  const forbiddenKeys = [
    'NSUserTrackingUsageDescription',
    'NSLocationAlwaysUsageDescription',
    'NSLocationAlwaysAndWhenInUseUsageDescription',
    'NSContactsUsageDescription',
    'NSBluetoothAlwaysUsageDescription',
    'GADApplicationIdentifier',
    'SKAdNetworkItems',
  ];
  for (const key of forbiddenKeys) {
    assert.equal(infoPlist.includes(key), false, `Info.plist must not declare unused/tracking key: ${key}`);
    assert.equal(template.includes(key), false, `IOS_INFO_PLIST_TEMPLATE.xml must not declare unused/tracking key: ${key}`);
  }

  const requiredKeys = [
    'NSLocationWhenInUseUsageDescription',
    'NSMicrophoneUsageDescription',
    'NSCameraUsageDescription',
    'NSPhotoLibraryUsageDescription',
    'NSPhotoLibraryAddUsageDescription',
    'NSCalendarsUsageDescription',
    'NSCalendarsFullAccessUsageDescription',
  ];
  for (const key of requiredKeys) {
    assert.ok(infoPlist.includes(`<key>${key}</key>`), `Info.plist missing active permission key: ${key}`);
    assert.ok(template.includes(`<key>${key}</key>`), `IOS_INFO_PLIST_TEMPLATE.xml missing active permission key: ${key}`);
  }

  // Minimal-collection phrasing present
  assert.match(infoPlist, /常時追跡・広告利用は行いません/);
  assert.match(infoPlist, /端末内写真の自動収集は行いません/);
  assert.match(infoPlist, /既存写真の閲覧は行いません/);
  assert.match(infoPlist, /他の個人予定は収集しません/);
});

test('client hooks and media worker sanitize errors and never leak raw messages or PII into logs', () => {
  const cleanupHook = readRepo('src/hooks/useAccountCleanup.ts');
  const boardHook = readRepo('src/hooks/useBoardAndSafetyActions.ts');
  const workerCleanup = readRepo('workers/media-api/src/cleanup.ts');
  const workerIndex = readRepo('workers/media-api/src/index.ts');

  assert.doesNotMatch(cleanupHook, /console\.(log|warn|error|info|debug)\(/);
  assert.match(cleanupHook, /logSafeError\('account_cleanup_storage_error'/);
  assert.doesNotMatch(boardHook, /console\.(log|warn|error|info|debug)\(/);
  assert.match(boardHook, /logSafeError\('board_fav_storage_error'/);

  // Worker error sanitization unit checks
  assert.equal(sanitizeWorkerErrorCode(new Error('STORAGE_PURGE_FAILED:500')), 'STORAGE_PURGE_FAILED:500');
  assert.equal(sanitizeWorkerErrorCode(new TypeError('Failed to fetch https://secret.example/user@ac.jp')), 'TypeError');
  assert.equal(sanitizeWorkerErrorCode(new Error('SQL syntax error near user@example.ac.jp')), 'INTERNAL_ERROR');
  assert.equal(sanitizeWorkerErrorCode('raw secret payload with email@test.ac.jp'), 'INTERNAL_ERROR');
  assert.equal(sanitizeWorkerErrorCode({ secret: 'token' }), 'INTERNAL_ERROR');

  assert.doesNotMatch(workerCleanup, /err instanceof Error \? err\.message : String\(err\)/);
  assert.doesNotMatch(workerIndex, /result\.reason instanceof Error \? result\.reason\.message/);
  assert.match(workerIndex, /purge_expired_security_and_abuse_logs/);
});

test('SQL migration wires DB-to-storage purge triggers and automatic expiration for separated security logs', () => {
  const sql = readRepo('supabase/migrations/20261222010000_privacy_media_purge_triggers_and_log_ttl.sql');

  for (const symbol of [
    'public.enqueue_media_ref_for_purge',
    'public.enqueue_media_jsonb_for_purge',
    'trg_posts_enqueue_media_purge',
    'trg_campus_feed_posts_enqueue_media_purge',
    'trg_campus_groups_enqueue_media_purge',
    'trg_users_enqueue_avatar_purge',
    'trg_komatomo_profiles_enqueue_media_purge',
    'trg_student_profiles_enqueue_voice_purge',
    'public.purge_expired_security_and_abuse_logs',
    'delete from public.security_audit_logs',
    'delete from public.deleted_account_cooldowns',
    'delete from public.email_verification_codes',
    'komanavi-purge-expired-security-logs',
  ]) {
    assert.ok(sql.includes(symbol), `Missing DB purge/TTL construct: ${symbol}`);
  }

  assert.match(sql, /revoke all on function public\.purge_expired_security_and_abuse_logs\(integer\) from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.purge_expired_security_and_abuse_logs\(integer\) to service_role/i);
});

test('in-app privacy notices cover core principles, guest/block/deletion guidance, and explicit pre-release placeholders', () => {
  const legalDocs = readRepo('src/data/legalDocuments.ts');
  const supportSection = readRepo('src/components/mypage/MyPageSupportSection.tsx');

  // Legal document principles + placeholders
  assert.match(legalDocs, /基本原則（最小収集・非トラッキング・匿名\/機微情報の非保管・ログ分離）/);
  assert.match(legalDocs, /ゲストモード/);
  assert.match(legalDocs, /セキュリティ・障害ログの確定保管期間を入力/);
  assert.match(legalDocs, /プライバシー専用お問い合わせメールアドレスを入力/);
  assert.match(legalDocs, /通報・法令対応保全データの最大保管期間を入力/);
  assert.match(legalDocs, /配信地域の適用法令/);

  // In-app settings/support summary card
  assert.match(supportSection, /プライバシー保護の基本方針/);
  assert.match(supportSection, /最小収集・非トラッキング/);
  assert.match(supportSection, /匿名・機微情報の非保管/);
  assert.match(supportSection, /セキュリティ・障害ログの分離と自動期限切れ/);
  assert.match(supportSection, /ブロック・削除請求・お問い合わせ/);
  assert.doesNotMatch(supportSection, /var\(--kn-[^)]+\)\/\d+/);
});
