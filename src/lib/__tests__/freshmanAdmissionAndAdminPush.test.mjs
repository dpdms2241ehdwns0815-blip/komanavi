import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

import {
  ADMISSION_CERT_UPLOAD_GUIDE_TEXT,
  PROVISIONAL_ACJP_DEADLINE_ISO,
  PROVISIONAL_UPGRADE_BANNER_TEXT,
  canPostFleaMarket,
  canWriteCourseReview,
  classifyFreshmanAdmissionDecision,
  isProvisionalFreshman,
  isProvisionalReadOnly,
  isVerifiedAdminAccount,
  normalizeExamNumberForHash,
} from '../freshmanAdmissionPolicy.ts';
import { buildAdminExternalUrl, parsePushNavigatePayload } from '../pushNavigation.ts';
import { LEGAL_DOCUMENTS } from '../../data/legalDocuments.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('provisional freshman access matrix and May 1 2027 deadline read-only transition', () => {
  assert.equal(isProvisionalFreshman('provisional_freshman'), true);
  assert.equal(isProvisionalFreshman('verified_student'), false);

  // Course reviews & flea market listings require completed .ac.jp verification
  assert.equal(canWriteCourseReview('provisional_freshman'), false);
  assert.equal(canPostFleaMarket('provisional_freshman'), false);
  assert.equal(canWriteCourseReview('verified_student'), true);
  assert.equal(canPostFleaMarket('verified_student'), true);

  // Before 2027-05-01T00:00:00+09:00: pending_review & approved provisional freshmen are writable
  const april30Ms = Date.parse('2027-04-30T23:59:59+09:00');
  assert.equal(
    isProvisionalReadOnly('provisional_freshman', 'pending_review', PROVISIONAL_ACJP_DEADLINE_ISO, april30Ms),
    false
  );
  assert.equal(
    isProvisionalReadOnly('provisional_freshman', 'approved', PROVISIONAL_ACJP_DEADLINE_ISO, april30Ms),
    false
  );

  // At/after 2027-05-01T00:00:00+09:00, or if rejected/expired: strictly read-only
  const may1Ms = Date.parse('2027-05-01T00:00:00+09:00');
  assert.equal(
    isProvisionalReadOnly('provisional_freshman', 'approved', PROVISIONAL_ACJP_DEADLINE_ISO, may1Ms),
    true
  );
  assert.equal(
    isProvisionalReadOnly('provisional_freshman', 'rejected', PROVISIONAL_ACJP_DEADLINE_ISO, april30Ms),
    true
  );
  assert.equal(
    isProvisionalReadOnly('provisional_freshman', 'expired', PROVISIONAL_ACJP_DEADLINE_ISO, april30Ms),
    true
  );
  // Verified students are never locked by provisional deadline
  assert.equal(
    isProvisionalReadOnly('verified_student', 'approved', PROVISIONAL_ACJP_DEADLINE_ISO, may1Ms),
    false
  );
});

test('exam number canonicalizer normalizes fullwidth/hyphenated variants to prevent duplicate registration bypasses', () => {
  assert.equal(normalizeExamNumberForHash('１２３４ー５６７８'), '12345678');
  assert.equal(normalizeExamNumberForHash('ab-12 34 / 56'), 'AB123456');
  assert.equal(normalizeExamNumberForHash('A001-2345'), normalizeExamNumberForHash('ａ００１　２３４５'));
  assert.equal(normalizeExamNumberForHash(''), '');
});

test('3-tier AI admission triage auto-approves high-confidence passes, auto-rejects fraud/duplicates, and sends only ambiguous cases to pending_review', () => {
  // Tier 1: Matching uni + passed + fresh exam hash + low risk + confidence >= 85 + clear faculty -> immediate approved + purge + NO admin push
  const tier1 = classifyFreshmanAdmissionDecision({
    universityMatchesSelected: true,
    aiIsPassed: true,
    hasExamNumberHash: true,
    isDuplicateExamHash: false,
    aiTamperingRisk: 'low',
    aiConfidence: 92,
    detectedFaculty: '情報理工学部',
  });
  assert.equal(tier1.status, 'approved');
  assert.equal(tier1.shouldEnqueueImmediatePurge, true);
  assert.equal(tier1.shouldNotifyAdmin, false);

  // Tier 2a: Duplicate exam number hash -> immediate ai_rejected + purge + NO admin push
  const dup = classifyFreshmanAdmissionDecision({
    universityMatchesSelected: true,
    aiIsPassed: true,
    hasExamNumberHash: true,
    isDuplicateExamHash: true,
    aiTamperingRisk: 'low',
    aiConfidence: 96,
    detectedFaculty: '法学部',
  });
  assert.equal(dup.status, 'ai_rejected');
  assert.equal(dup.rejectCode, 'DUPLICATE_EXAM_NUMBER');
  assert.equal(dup.shouldEnqueueImmediatePurge, true);
  assert.equal(dup.shouldNotifyAdmin, false);

  // Tier 2b: Different university / non-passed / high tampering risk -> immediate ai_rejected + purge + NO admin push
  for (const [overrides, expectedCode] of [
    [{ universityMatchesSelected: false }, 'UNIVERSITY_MISMATCH'],
    [{ aiIsPassed: false }, 'NOT_PASSED'],
    [{ aiTamperingRisk: 'high' }, 'TAMPERING_SUSPECTED'],
  ]) {
    const rej = classifyFreshmanAdmissionDecision({
      universityMatchesSelected: true,
      aiIsPassed: true,
      hasExamNumberHash: true,
      isDuplicateExamHash: false,
      aiTamperingRisk: 'low',
      aiConfidence: 95,
      detectedFaculty: '経済学部',
      ...overrides,
    });
    assert.equal(rej.status, 'ai_rejected');
    assert.equal(rej.rejectCode, expectedCode);
    assert.equal(rej.shouldEnqueueImmediatePurge, true);
    assert.equal(rej.shouldNotifyAdmin, false);
  }

  // Tier 3: Ambiguous cases (confidence < 85, medium risk, unclear faculty, or blurry unreadable exam no) -> pending_review + admin push + retain image
  for (const overrides of [
    { aiConfidence: 78 },
    { aiTamperingRisk: 'medium' },
    { detectedFaculty: '' },
    { hasExamNumberHash: false },
  ]) {
    const amb = classifyFreshmanAdmissionDecision({
      universityMatchesSelected: true,
      aiIsPassed: true,
      hasExamNumberHash: true,
      isDuplicateExamHash: false,
      aiTamperingRisk: 'low',
      aiConfidence: 90,
      detectedFaculty: '文学部',
      ...overrides,
    });
    assert.equal(amb.status, 'pending_review');
    assert.equal(amb.shouldEnqueueImmediatePurge, false);
    assert.equal(amb.shouldNotifyAdmin, true);
  }
});

test('isVerifiedAdminAccount (used by isSessionAdmin) strictly allows app_metadata.role=admin and excludes regular users and reviewer@komanavi.app', () => {
  assert.equal(isVerifiedAdminAccount({ email: 'ops@komanavi.app', app_metadata: { role: 'admin' } }), true);
  assert.equal(isVerifiedAdminAccount({ email: 'student@ed.ritsumei.ac.jp', app_metadata: {} }), false);
  assert.equal(isVerifiedAdminAccount({ email: 'reviewer@komanavi.app', app_metadata: { role: 'admin' } }), false);
  assert.equal(isVerifiedAdminAccount({ email: 'reviewer@komanavi.app', app_metadata: {} }), false);
  assert.equal(isVerifiedAdminAccount(null), false);
});

test('admin push payload parsing and external /admin URL builder support members/reports/tickets deep links', () => {
  const parsed = parsePushNavigatePayload(
    {
      kind: 'admin_alert',
      type: 'admin_alert',
      adminTab: 'members',
      verificationId: 'ver-123',
    },
    '新入生合格証の検収待ち',
    '立命館大学 / AI判定: 合格確認'
  );
  assert.equal(parsed.type, 'admin_alert');
  assert.equal(parsed.adminTab, 'members');
  assert.equal(parsed.verificationId, 'ver-123');

  const urlMembers = buildAdminExternalUrl('members');
  const urlReports = buildAdminExternalUrl('reports');
  const urlTickets = buildAdminExternalUrl('tickets');
  assert.ok(urlMembers.endsWith('/admin?tab=members'));
  assert.ok(urlReports.endsWith('/admin?tab=reports'));
  assert.ok(urlTickets.endsWith('/admin?tab=tickets'));
  assert.ok(buildAdminExternalUrl().endsWith('/admin'));
});

test('DB migration, Edge Functions, UI, Admin Dashboard, and Legal Docs fulfill 2027 provisional freshman & admin push contracts', () => {
  const migrationSql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261217010000_freshman_provisional_and_admin_push.sql'),
    'utf8'
  );
  const verifyFnSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/verify-freshman-admission/index.ts'),
    'utf8'
  );
  const upgradeFnSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/upgrade-provisional-acjp/index.ts'),
    'utf8'
  );
  const notifyAdminFnSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/notify-admin-event/index.ts'),
    'utf8'
  );
  const adminPushHelperSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/_shared/adminPush.ts'),
    'utf8'
  );
  const sendPushSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/send-push-notification/index.ts'),
    'utf8'
  );
  const supportEmailSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/send-support-ticket-email/index.ts'),
    'utf8'
  );
  const onboardingSrc =
    fs.readFileSync(path.join(repoRoot, 'src/components/OnboardingView.tsx'), 'utf8') +
    fs.readFileSync(path.join(repoRoot, 'src/components/OnboardingAuthPanel.tsx'), 'utf8');
  const myPageSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageOverlay.tsx'), 'utf8');
  const myPageAccountSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageAccountSection.tsx'), 'utf8');
  const myPageMenuSrc = fs.readFileSync(path.join(repoRoot, 'src/components/mypage/MyPageMenuSection.tsx'), 'utf8');
  const adminPageSrc = fs.readFileSync(path.join(repoRoot, 'src/app/admin/page.tsx'), 'utf8');
  const adminWorkspaceSrc = fs.readFileSync(path.join(repoRoot, 'src/app/admin/AdminWorkspaceView.tsx'), 'utf8');
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'), 'utf8');

  // 1. DB migration contracts
  assert.ok(migrationSql.includes("verification_tier text not null default 'verified_student'"));
  assert.ok(migrationSql.includes('provisional_intake_year integer default 2027'));
  assert.ok(migrationSql.includes("2027-05-01T00:00:00+09:00"));
  assert.ok(migrationSql.includes("provisional_status text not null default 'approved'"));
  assert.ok(migrationSql.includes('create table if not exists public.freshman_admission_verifications'));
  assert.ok(migrationSql.includes('create table if not exists public.admission_number_hashes'));
  assert.ok(migrationSql.includes('uq_admission_number_hashes_uni_year_hmac'));
  assert.ok(migrationSql.includes('create or replace function public.admin_review_freshman_admission'));
  assert.ok(migrationSql.includes('security definer'));
  assert.ok(migrationSql.includes('set search_path = public, pg_temp'));
  assert.ok(migrationSql.includes('revoke all on function public.admin_review_freshman_admission(uuid, text, text) from public, anon'));
  assert.ok(migrationSql.includes('enqueue_stale_freshman_admission_purges'));
  assert.ok(migrationSql.includes('expire_overdue_provisional_freshmen'));
  assert.ok(migrationSql.includes('VERIFIED_STUDENT_REQUIRED_FOR_FLEA'));
  assert.ok(migrationSql.includes('VERIFIED_STUDENT_REQUIRED_FOR_REVIEW'));
  assert.ok(migrationSql.includes('PROVISIONAL_ACCOUNT_READ_ONLY'));
  assert.ok(migrationSql.includes('get_admin_push_user_ids'));

  // 2. Edge Function contracts (including 3-tier auto-triage & immediate purge)
  assert.ok(verifyFnSrc.includes("'gemini-2.5-flash'"));
  assert.ok(verifyFnSrc.includes('DUPLICATE_EXAM_NUMBER'));
  assert.ok(verifyFnSrc.includes('admission_number_hashes'));
  assert.ok(verifyFnSrc.includes('ai.confidence >= 85'));
  assert.ok(verifyFnSrc.includes("status: 'ai_rejected'"));
  assert.ok(verifyFnSrc.includes('enqueueImmediateR2Purge'));
  assert.ok(verifyFnSrc.includes('if (isAutoApproved)'));
  assert.ok(verifyFnSrc.includes('notifyAdminsViaPush'));
  assert.ok(upgradeFnSrc.includes('admin.auth.admin.updateUserById(userId'));
  assert.ok(upgradeFnSrc.includes("verification_tier: 'verified_student'"));
  assert.ok(notifyAdminFnSrc.includes('notifyAdminsViaPush'));
  assert.ok(adminPushHelperSrc.includes("kind: 'admin_alert'"));
  assert.ok(adminPushHelperSrc.includes('get_admin_push_user_ids'));
  assert.ok(sendPushSrc.includes("'admin_alert'"));
  assert.ok(sendPushSrc.includes("'adminTab'"));
  assert.ok(supportEmailSrc.includes('notifyAdminsViaPush'));

  // 3. UI & Admin Console contracts
  const guestEntrySrc = fs.readFileSync(path.join(repoRoot, 'src/components/GuestEntryPopup.tsx'), 'utf8');
  assert.ok(onboardingSrc.includes('今なら合格通知書で仮登録できます'));
  assert.ok(onboardingSrc.includes('freshman-provisional-appeal'));
  assert.ok(guestEntrySrc.includes('合格通知書の仮登録'));
  assert.ok(onboardingSrc.includes('在学生（.ac.jp メール認証）'));
  assert.ok(onboardingSrc.includes('2027年度 新入生（合格通知書で仮登録）'));
  assert.ok(ADMISSION_CERT_UPLOAD_GUIDE_TEXT.includes('確認完了後、画像は即時削除されます'));
  assert.ok(PROVISIONAL_UPGRADE_BANNER_TEXT.includes('2027年4月30日'));
  assert.ok(myPageSrc.includes('<MyPageAccountSection'));
  assert.ok(myPageAccountSrc.includes('<MyPageMenuSection'));
  assert.ok(myPageMenuSrc.includes('管理コンソールを開く (Web)'));
  assert.ok(myPageMenuSrc.includes('buildAdminExternalUrl'));
  assert.ok(myPageMenuSrc.includes('管理者プレビュー大学'));
  assert.ok(pageSrc.includes('useChatAndKomaActions('));
  const chatActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatAndKomaActions.ts'), 'utf8');
  assert.ok(chatActionsSrc.includes("eventKind === 'admin_alert'"));
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  assert.ok(overlaysSrc.includes('<AcJpUpgradeModal'));
  assert.ok(adminWorkspaceSrc.includes('2027年度 新入生 合格通知書 検収キュー'));
  assert.ok(adminPageSrc.includes('reviewAdminFreshmanAdmission'));
  assert.ok(adminPageSrc.includes("new URLSearchParams(window.location.search).get('tab')"));

  // 4. Legal Documents contracts
  const termsText = LEGAL_DOCUMENTS.terms.sections.map((s) => `${s.heading} ${s.body}`).join('\n');
  const privacyText = LEGAL_DOCUMENTS.privacy.sections.map((s) => `${s.heading} ${s.body}`).join('\n');
  assert.ok(termsText.includes('2027年度新入生仮登録特則'));
  assert.ok(termsText.includes('2027年4月30日'));
  assert.ok(termsText.includes('重複登録'));
  assert.ok(privacyText.includes('合格通知書画像のAI一次判定および即時破棄'));
  assert.ok(privacyText.includes('HMAC-SHA256'));
  assert.ok(privacyText.includes('72時間'));
});
