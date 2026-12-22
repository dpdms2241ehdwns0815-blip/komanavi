import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    const base = path.join(repoRoot, 'src', specifier.slice(2));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const MASTER_SHA256 = '29f47bb9c3f4768fc15e46498005ae5b3dc861db9a569ff65f2121529eacde02';
const REVIWER_SHA256 = 'ff7c945603e16dcc29e58d80a5e14083e35a4b9f347b37eb81fd181b20a03847';
const REVIEWER_SHA256 = '51b9eec589d581cd3e87cc196a51a7f57f53fa92fddd41048eecc994be8f02fb';

test('privileged emails unlock full in-app permissions and OTP/cooldown exemptions via SHA-256 hashes', async () => {
  const svc = await import('../komanaviService.ts');

  const masterEmail = ['wootama0', 'protonmail.ch'].join('@');
  const reviwerEmail = ['reviwer', 'komanavi.app'].join('@');
  const reviewerEmail = ['reviewer', 'komanavi.app'].join('@');
  const regularEmail = 'student2027@ed.ritsumei.ac.jp';

  assert.equal(crypto.createHash('sha256').update(masterEmail).digest('hex'), MASTER_SHA256);
  assert.equal(crypto.createHash('sha256').update(reviwerEmail).digest('hex'), REVIWER_SHA256);
  assert.equal(crypto.createHash('sha256').update(reviewerEmail).digest('hex'), REVIEWER_SHA256);

  for (const email of [masterEmail, reviwerEmail, reviewerEmail, reviwerEmail.toUpperCase()]) {
    assert.equal(await svc.isFullAccessAccountEmail(email), true, `${email} should have full app access`);
    assert.equal(await svc.isDeletionCooldownExemptEmail(email), true, `${email} should be OTP/cooldown exempt`);
  }

  assert.equal(await svc.isFullAccessAccountEmail(regularEmail), false);
  assert.equal(await svc.isFullAccessAccountEmail(''), false);
  assert.equal(await svc.isFullAccessAccountEmail(null), false);
});

test('frontend, Edge Function, and SQL migration unlock KomaTomo, CampusGroups, Feed, and verified-student writes without leaking plaintext personal emails', () => {
  const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

  const runtimeSrc = read('src/app/usePageRuntime.ts');
  const viewportSrc = read('src/components/HomeChapterViewport.tsx');
  const overlaysSrc = read('src/components/AppOverlaysHost.tsx');
  const komaSrc = read('src/components/KomaTomoChapter.tsx');
  const groupsSrc = read('src/components/koma/CampusGroupsAndOpenChat.tsx');
  const membershipSrc = read('src/components/koma/campusGroupMembershipHandlers.ts');
  const clubDetailSrc = read('src/components/koma/ClubDetailView.tsx');
  const aiQuotaSrc = read('supabase/functions/_shared/aiQuota.ts');
  const sql = read('supabase/migrations/20261222000000_unlock_full_permissions_for_privileged_emails.sql');

  // Frontend wiring
  assert.ok(runtimeSrc.includes('isFullAccessAccountEmail'));
  assert.ok(runtimeSrc.includes('const isMasterEmail = !isGuest && (isAdminUser || hasFullAccessEmail);'));
  assert.ok(viewportSrc.includes("verificationTier={isMasterEmail ? 'verified_student' : verificationTier}"));
  assert.ok(viewportSrc.includes('isMasterUser={isMasterEmail}'));
  assert.ok(overlaysSrc.includes('isMasterUser={Boolean(isMasterEmail)}'));
  assert.ok(komaSrc.includes('const isMasterUser = Boolean(props.isMasterUser || props.isAdminUser);'));
  assert.ok(komaSrc.includes('if (!komaTourActive && !isMasterUser && (!unlockLoaded || !unlockStatus.isUnlocked))'));
  assert.ok(komaSrc.includes('if (!isMasterUser && !hasRequiredKomaPhotos)'));
  assert.ok(groupsSrc.includes('if (isMasterUser) return true;'));
  assert.ok(membershipSrc.includes('if (!isMasterUser && room.recruitmentClosed)'));
  assert.ok(membershipSrc.includes('if (!isMasterUser && room.joinApprovalRequired && !isClubManager(room))'));
  assert.ok(clubDetailSrc.includes('{isManager && ('));

  // Edge AI quota privileged digest check
  assert.ok(aiQuotaSrc.includes(MASTER_SHA256));
  assert.ok(aiQuotaSrc.includes(REVIWER_SHA256));
  assert.ok(aiQuotaSrc.includes(REVIEWER_SHA256));

  // SQL migration contracts
  assert.ok(sql.includes(MASTER_SHA256));
  assert.ok(sql.includes(REVIWER_SHA256));
  assert.ok(sql.includes(REVIEWER_SHA256));
  assert.ok(sql.includes('create or replace function public.is_privileged_member_account()'));
  assert.ok(sql.includes('create or replace function public.get_university_komatomo_unlock_status(p_university_id text)'));
  assert.ok(sql.includes('v_is_unlocked := v_is_privileged or v_force_open'));
  assert.ok(sql.includes('create or replace function public.mutate_campus_group('));
  assert.ok(sql.includes('create or replace function public.list_campus_groups(p_group_id uuid default null)'));
  assert.ok(sql.includes('create trigger trg_auto_verify_privileged_users'));
  assert.ok(sql.includes('pg_catalog.sha256('), 'is_privileged_email_hash should use built-in pg_catalog.sha256 without extensions schema dependency');
  assert.ok(sql.includes('grant select on table public.campus_group_members to authenticated;'));
  assert.ok(sql.includes('grant select, delete on table public.campus_group_messages to authenticated;'));
  assert.ok(sql.includes('create policy "campus_group_messages_delete_own"'));
  assert.ok(sql.includes('create policy "campus_groups_select_same_uni"'));
  assert.ok(sql.includes('create or replace function public.report_campus_group(p_group_id uuid)'));

  // Zero plaintext personal email leak
  for (const content of [runtimeSrc, viewportSrc, overlaysSrc, komaSrc, groupsSrc, membershipSrc, clubDetailSrc, aiQuotaSrc, sql]) {
    assert.equal(content.includes('wootama0'), false, 'Personal email local-part must never be stored in plaintext');
    assert.equal(content.includes('protonmail.ch'), false, 'Personal email domain must never be stored in plaintext');
  }
});
