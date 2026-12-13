import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const sql = fs.readFileSync(
  path.join(repoRoot, 'supabase/migrations/20261214015000_fix_e2e_backend_contracts.sql'),
  'utf8'
);
const otpEdgeSrc = fs.readFileSync(
  path.join(repoRoot, 'supabase/functions/send-university-otp/index.ts'),
  'utf8'
);
const workerSrc = fs.readFileSync(
  path.join(repoRoot, 'workers/media-api/src/index.ts'),
  'utf8'
);

test('[QA-001] get_masked_board_posts restores images, embed_url, and flea_* columns with anonymous masking', () => {
  const fnMatch = sql.match(
    /create or replace function public\.get_masked_board_posts\([\s\S]*?\$\$;/i
  );
  assert.ok(fnMatch, 'get_masked_board_posts must be defined in 20261214015000 migration');
  const fn = fnMatch[0];
  for (const col of ['images', 'embed_url', 'flea_status', 'flea_spot', 'flea_lat', 'flea_lng']) {
    assert.ok(fn.includes(col), `get_masked_board_posts must restore ${col}`);
  }
  assert.match(fn, /case when p\.is_anonymous then null else p\.author_id end/i);
  assert.match(fn, /case when p\.is_anonymous then null else u\.nickname end/i);
  assert.match(sql, /grant execute on function public\.get_masked_board_posts\([^)]+\) to authenticated, service_role/i);
});

test('[QA-002] posts and post_comments add owner DELETE/UPDATE RLS policies with immutable column guard', () => {
  assert.match(sql, /create policy "posts_delete_own"[\s\S]*?on public\.posts[\s\S]*?for delete/i);
  assert.match(sql, /create policy "posts_update_own"[\s\S]*?on public\.posts[\s\S]*?for update/i);
  assert.match(sql, /create policy "post_comments_delete_own"[\s\S]*?on public\.post_comments[\s\S]*?for delete/i);
  assert.match(sql, /POST_IMMUTABLE_COLUMN_UPDATE/);
});

test('[QA-003] report_board_post_with_strike_v10 uses public.posts, fills ip_hash, blinds at 3, and strikes once', () => {
  const fnMatch = sql.match(
    /create or replace function public\.report_board_post_with_strike_v10\([\s\S]*?\$\$;/i
  );
  assert.ok(fnMatch);
  const fn = fnMatch[0];
  assert.equal(fn.includes('board_posts'), false, 'must never reference nonexistent public.board_posts');
  assert.match(fn, /from public\.posts p/i);
  assert.match(fn, /update public\.posts/i);
  assert.match(fn, /insert into public\.post_reports \(post_id, reporter_id, ip_hash/i);
  assert.match(fn, /v_reports >= 3/);
  assert.match(fn, /if v_now_blinded and not v_was_blinded and v_author_id is not null then/i);
  assert.match(sql, /when v_total >= 3 then true/i);
  assert.match(sql, /when v_severe >= 2 or v_total >= 3 then true/i);
});

test('[QA-004] SECURITY DEFINER RPC permissions and table targets are restored safely', () => {
  const upsertMatch = sql.match(/create or replace function public\.upsert_my_profile\([\s\S]*?\$\$;/i);
  assert.ok(upsertMatch);
  assert.equal(upsertMatch[0].includes('2027-spring'), false);
  assert.match(sql, /grant execute on function public\.upsert_my_profile\([^)]+\) to authenticated, service_role/i);

  const syncExpMatch = sql.match(/create or replace function public\.sync_user_rank_exp\([\s\S]*?\$\$;/i);
  assert.ok(syncExpMatch);
  assert.match(syncExpMatch[0], /FORBIDDEN_USER_MISMATCH/);
  assert.match(sql, /grant execute on function public\.sync_user_rank_exp\([^)]+\) to authenticated, service_role/i);

  const mediaViewMatch = sql.match(/create or replace function public\.consume_chat_media_view_v10\([\s\S]*?\$\$;/i);
  assert.ok(mediaViewMatch);
  assert.equal(mediaViewMatch[0].includes('dm_messages'), false);
  assert.match(mediaViewMatch[0], /from public\.messages/i);
  assert.match(mediaViewMatch[0], /from public\.chat_members/i);
  assert.match(sql, /grant execute on function public\.consume_chat_media_view_v10\(uuid\) to authenticated, service_role/i);

  assert.match(
    sql,
    /revoke all on function public\.grant_paid_iine_stock_v10\([^)]+\) from public, anon, authenticated/i
  );
  assert.match(
    sql,
    /grant execute on function public\.grant_paid_iine_stock_v10\([^)]+\) to service_role/i
  );
});

test('[QA-006 / QA-011] KomaTomo discovery and campus feed filter user_blocks bidirectionally and include specs/show_gender', () => {
  const viewMatch = sql.match(/create view public\.v_komatomo_discovery[\s\S]*?and f\.status in \('accepted', 'blocked'\)\s*\);/i);
  assert.ok(viewMatch);
  const viewSql = viewMatch[0];
  assert.match(viewSql, /as show_gender/i);
  assert.match(viewSql, /as specs/i);
  assert.match(viewSql, /coalesce\(kp\.specs,\s*'\{\}'::jsonb\)\s*-\s*'gender'/i);
  assert.match(viewSql, /from public\.user_blocks ub/i);
  assert.match(viewSql, /ub\.blocker_id = auth\.uid\(\) and ub\.blocked_user_id = kp\.user_id/i);
  assert.match(viewSql, /ub\.blocker_id = kp\.user_id and ub\.blocked_user_id = auth\.uid\(\)/i);

  const feedMatch = sql.match(/create or replace function public\.list_campus_feed_posts\([\s\S]*?\$\$;/i);
  assert.ok(feedMatch);
  assert.match(feedMatch[0], /from public\.user_blocks ub/i);
});

test('[QA-009] content_takedown_reports standardizes on target_ref without creating target column', () => {
  assert.doesNotMatch(sql, /add column(?:\s+if not exists)?\s+target\b(?!_ref)/i);
  assert.match(sql, /rename column target to target_ref/i);
  assert.match(sql, /add column target_ref text not null default ''/i);
});

test('[QA-010] delete_my_account_immediately_v10 queues all 5 Storage buckets and deletes bidirectional user_blocks', () => {
  const delMatch = sql.match(/create or replace function public\.delete_my_account_immediately_v10\([\s\S]*?\$\$;/i);
  assert.ok(delMatch);
  const fn = delMatch[0];
  for (const bucket of ['koma-voice-intros', 'avatars', 'post-images', 'komatomo-photos', 'chat-media']) {
    assert.ok(fn.includes(`'${bucket}'`), `purge RPC must include storage bucket ${bucket}`);
  }
  assert.match(fn, /delete from public\.user_blocks where blocker_id = v_uid or blocked_user_id = v_uid/i);
});

test('[QA-014 + Alias] timetable_items supports periods 1..14 and metadata, and search_courses_v9 expands university aliases bidirectionally', () => {
  assert.match(sql, /check \(period between 1 and 14\)/i);
  const replaceMatch = sql.match(/create or replace function public\.replace_timetable_plan\([\s\S]*?\$\$;/i);
  assert.ok(replaceMatch);
  assert.match(replaceMatch[0], /c\.period not between 1 and 14/i);
  assert.match(replaceMatch[0], /category,\s*pass_fail,\s*color_locked/i);

  const searchMatch = sql.match(/create or replace function public\.search_courses_v9\([\s\S]*?\$\$;/i);
  assert.ok(searchMatch);
  assert.match(searchMatch[0], /when 'aoyama' then array\['aoyama', 'aogaku'\]/i);
  assert.match(searchMatch[0], /when 'aogaku' then array\['aogaku', 'aoyama'\]/i);
  assert.match(searchMatch[0], /when 'kwansei' then array\['kwansei', 'kwangaku'\]/i);
  assert.match(searchMatch[0], /when 'kwangaku' then array\['kwangaku', 'kwansei'\]/i);
  assert.match(searchMatch[0], /when 'ritsumeikan' then array\['ritsumeikan', 'ritsumei'\]/i);
  assert.match(searchMatch[0], /when 'ritsumei' then array\['ritsumei', 'ritsumeikan'\]/i);
});

test('[QA-021] mutate_campus_group exempts persistent clubs from 48h expiry', () => {
  assert.match(sql, /add column if not exists is_persistent boolean/i);
  const groupMatch = sql.match(/create or replace function public\.mutate_campus_group\([\s\S]*?\$\$;/i);
  assert.ok(groupMatch);
  assert.match(groupMatch[0], /isPersistentClub/);
  assert.match(groupMatch[0], /not coalesce\(v_group\.is_persistent, false\)/i);
});

test('[QA-018] send-university-otp enforces university domain match, blocks password overwrite on complete_signup, and returns 5xx on reset failure', () => {
  assert.match(otpEdgeSrc, /UNIVERSITY_DOMAIN_MISMATCH/);
  assert.match(otpEdgeSrc, /select\('id, name, short_name, domain'\)/);
  assert.match(otpEdgeSrc, /admin\.auth\.admin\.createUser\(/);
  assert.match(otpEdgeSrc, /ACCOUNT_ALREADY_EXISTS/);
  assert.match(otpEdgeSrc, /RESET_STORE_FAILED[\s\S]*?500/);
  assert.match(otpEdgeSrc, /MAIL_ERROR[\s\S]*?502/);
  assert.match(otpEdgeSrc, /RESET_DELIVERY_FAILED[\s\S]*?502/);
  assert.match(otpEdgeSrc, /RESET_REQUEST_FAILED[\s\S]*?500/);
  const sendResetBlock = otpEdgeSrc.slice(
    otpEdgeSrc.indexOf("if (action === 'send_reset')"),
    otpEdgeSrc.indexOf("if (action === 'confirm_reset')")
  );
  assert.equal(
    sendResetBlock.includes('RESET_REQUEST_FAILED') && /catch[\s\S]*?jsonResponse\([\s\S]*?ok:\s*true/.test(sendResetBlock),
    false
  );
});

test('send-university-otp validates Turnstile once at edge AND forwards captchaToken to GoTrue fallback calls', () => {
  assert.match(otpEdgeSrc, /if \(isSendAction\) \{\s*const turnstileSecret =[\s\S]*?await verifyTurnstileToken\(/);
  assert.match(otpEdgeSrc, /admin\.auth\.resetPasswordForEmail\([\s\S]*?captchaToken:\s*gotrueCaptchaToken/);
  assert.match(otpEdgeSrc, /admin\.auth\.signInWithOtp\([\s\S]*?captchaToken:\s*gotrueCaptchaToken/);
});

test('[QA-007] media-api worker checks campus_group_members and user_blocks inside isThreadParticipant', () => {
  assert.match(workerSrc, /threadId\.startsWith\('group_'\)/);
  assert.match(workerSrc, /\/rest\/v1\/campus_group_members/);
  assert.match(workerSrc, /is_active=eq\.true/);
  assert.match(workerSrc, /\/rest\/v1\/campus_groups/);
  assert.match(workerSrc, /\/rest\/v1\/user_blocks/);
});
