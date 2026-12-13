import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

const resolveHook = registerHooks({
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

const { FEED_FILTERS } = await import('../campusFeed.ts');
const {
  fetchFollowSummaryRemote,
  fetchMyFollowingIdsRemote,
  listCampusFollowsRemote,
  toggleCampusFollowRemote,
} = await import('../campusFollowService.ts');

test.after(() => {
  resolveHook.deregister();
});

test('SQL migration enforces user_follows RLS, block cleanup trigger, and hardened SECURITY DEFINER RPCs', () => {
  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261214030000_campus_feed_follows.sql'),
    'utf8'
  );

  assert.ok(sql.includes('create table if not exists public.user_follows'));
  assert.ok(sql.includes('primary key (follower_id, following_id)'));
  assert.ok(sql.includes('check (follower_id <> following_id)'));
  assert.ok(sql.includes('alter table public.user_follows enable row level security'));
  assert.ok(sql.includes('follower_id = (select auth.uid())'));
  assert.ok(sql.includes('trg_cleanup_user_follows_on_block'));
  assert.ok(sql.includes('after insert on public.user_blocks'));

  for (const fn of [
    'toggle_campus_follow(uuid)',
    'get_campus_follow_summary(uuid)',
    'list_campus_follows(uuid, text, int, int)',
  ]) {
    assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon;`), `Must revoke ${fn}`);
    assert.ok(sql.includes(`grant execute on function public.${fn} to authenticated, service_role;`), `Must grant ${fn}`);
  }
  assert.ok(sql.includes('set search_path = public, pg_temp'));
  assert.ok(sql.includes('SELF_FOLLOW_FORBIDDEN'));
  assert.ok(sql.includes('UNIVERSITY_MISMATCH'));
  assert.ok(sql.includes('BLOCKED_USER'));
});

test('Guest mode short-circuits all follow remote calls safely', async () => {
  assert.deepEqual(await fetchMyFollowingIdsRemote({ isGuest: true }), []);
  const summary = await fetchFollowSummaryRemote('11111111-1111-4111-8111-111111111111', { isGuest: true });
  assert.equal(summary.followingCount, 0);
  assert.equal(summary.followerCount, 0);
  assert.equal(summary.isFollowing, false);
  assert.deepEqual(await listCampusFollowsRemote(null, 'following', { isGuest: true }), []);
  const toggleRes = await toggleCampusFollowRemote('11111111-1111-4111-8111-111111111111', { isGuest: true });
  assert.equal(toggleRes.ok, false);
  assert.equal(toggleRes.error, 'AUTH_REQUIRED');
});

test('Feed filters include フォロー中 and follow UI files contain zero var(--kn-*)/NN modifiers', () => {
  assert.ok(FEED_FILTERS.includes('フォロー中'));

  const files = [
    'src/lib/campusFollowService.ts',
    'src/components/koma/CampusFollowListSheet.tsx',
    'src/components/koma/CampusInstagramFeed.tsx',
    'src/components/KomaTomoChapter.tsx',
    'src/components/koma/KomaProfileDetailModal.tsx',
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(/var\(--kn-[^)]+\)\//.test(content), false, `${rel} must not use var(--kn-*)/NN`);
  }
});
