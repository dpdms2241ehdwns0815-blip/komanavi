import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

const resolveAliasHook = registerHooks({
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

const {
  collectNonAnonymousAuthorIds,
  mapMaskedCommentRow,
  mapMaskedPostRow,
  sanitizePostRowForClient,
} = await import('../anonymousAuthorMask.ts');
const {
  INITIAL_CAMPUS_DATA,
  INITIAL_DM_THREADS,
  INITIAL_FRIEND_NOTES,
  INITIAL_KOMA_PROFILES,
  INITIAL_KOMA_THREADS,
  INITIAL_POSTS,
  filterOutDemoDmThreads,
  filterOutDemoFriendNotes,
  filterOutDemoKomaProfiles,
  filterOutDemoKomaThreads,
  filterOutDemoPosts,
  shouldUseDemoSeeds,
  stripDemoPinsFromCampusData,
} = await import('../../data/seed.ts');
const { getCurrentSemester } = await import('../../config/appMode.ts');
const { getCatalogAcademicYear } = await import('../catalog/catalogCache.ts');

test.after(() => {
  resolveAliasHook.deregister();
});

test('anonymous posts and comments never collect author_id for users lookup and mask author info', () => {
  const rows = [
    { id: 'post-anon', is_anonymous: true, author_id: 'secret-uuid-1', author_nickname: 'LeakedName', author_exp_points: 999 },
    { id: 'post-named', is_anonymous: false, author_id: 'public-uuid-2', author_nickname: null },
    { id: 'post-view-named', is_anonymous: false, author_id: 'public-uuid-3', author_nickname: 'ViewNamed' },
  ];

  const lookupIds = collectNonAnonymousAuthorIds(rows);
  assert.deepEqual(lookupIds, ['public-uuid-2']);

  const sanitized = sanitizePostRowForClient(rows[0]);
  assert.equal(sanitized.author_id, null);
  assert.equal(sanitized.author_nickname, null);
  assert.equal(sanitized.author_exp_points, null);

  const emptyAuthorMap = new Map();
  const mappedAnonPost = mapMaskedPostRow({
    row: {
      id: 'post-anon',
      board_id: 'b1',
      author_id: null,
      is_mine: true,
      is_anonymous: true,
      author_nickname: 'ShouldNeverAppear',
      author_exp_points: 450,
      title: 'テスト投稿',
      body: '本文',
      like_count: 3,
      report_count: 0,
      is_blinded: false,
      created_at: new Date().toISOString(),
    },
    boardName: '何でも板',
    currentUserId: 'viewer-uuid',
    authorMap: emptyAuthorMap,
    liked: false,
    reportedByMe: false,
    comments: [],
    formatTime: () => 'たった今',
    includeRankInAnonAuthor: true,
  });

  assert.equal(mappedAnonPost.author, '匿名');
  assert.equal(mappedAnonPost.anon, true);
  assert.equal(mappedAnonPost.isMine, true);
  assert.equal(mappedAnonPost.authorRankBadge, undefined);
  assert.ok(!mappedAnonPost.author.includes('ShouldNeverAppear'));

  const mappedAnonComment = mapMaskedCommentRow({
    row: {
      id: 'c-anon',
      post_id: 'post-anon',
      author_id: null,
      is_mine: false,
      is_op: true,
      is_anonymous: true,
      anon_label: '匿名2',
      author_nickname: 'SecretCommenter',
      author_exp_points: 100,
      body: '返信テスト',
      created_at: new Date().toISOString(),
    },
    currentUserId: 'viewer-uuid',
    authorMap: emptyAuthorMap,
    formatTime: () => '1分前',
    includeRankInAnonAuthor: true,
  });

  assert.equal(mappedAnonComment.author, '匿名2');
  assert.equal(mappedAnonComment.anonNum, 2);
  assert.equal(mappedAnonComment.isOp, true);
  assert.equal(mappedAnonComment.isMine, false);
  assert.equal(mappedAnonComment.authorRankBadge, undefined);
  assert.ok(!mappedAnonComment.author.includes('SecretCommenter'));
});

test('non-anonymous posts and comments resolve author nickname and isMine accurately', () => {
  const authorMap = new Map([['u-real', { nickname: 'たろう', exp: 520 }]]);
  const post = mapMaskedPostRow({
    row: {
      id: 'post-named',
      board_id: 'b1',
      author_id: 'u-real',
      is_mine: false,
      is_anonymous: false,
      author_nickname: null,
      title: 'サークル募集',
      body: 'よろしく',
      created_at: new Date().toISOString(),
    },
    boardName: 'サークル・部活',
    currentUserId: 'other-user',
    authorMap,
    liked: true,
    reportedByMe: false,
    comments: [],
    formatTime: () => 'たった今',
    includeRankInAnonAuthor: true,
  });

  assert.equal(post.anon, false);
  assert.equal(post.isMine, false);
  assert.ok(post.author.startsWith('たろう'));
});

test('authenticated Supabase users never receive demo seeds or fake map pins', () => {
  assert.equal(shouldUseDemoSeeds('00000000-0000-4000-8000-000000000001'), false);

  const stripped = stripDemoPinsFromCampusData({
    ...INITIAL_CAMPUS_DATA,
    custom: {
      ...INITIAL_CAMPUS_DATA['衣笠'],
      pins: [
        ...INITIAL_CAMPUS_DATA['衣笠'].pins,
        {
          id: 'mp_promoted_real_1',
          threadId: 'real_thread',
          name: 'リアル友だち',
          sub: '2回生',
          doodleIdx: 1,
          lat: 35.03,
          lng: 135.72,
          zoneLabel: 'キャンパス外周 500m圏内',
        },
      ],
    },
  });

  assert.equal(stripped['衣笠'].pins.length, 0);
  assert.equal(stripped['BKC'].pins.length, 0);
  assert.equal(stripped['OIC'].pins.length, 0);
  assert.equal(stripped.custom.pins.length, 1);
  assert.equal(stripped.custom.pins[0].id, 'mp_promoted_real_1');

  assert.equal(filterOutDemoPosts([...INITIAL_POSTS, { ...INITIAL_POSTS[0], id: 'real-post-1' }]).length, 1);
  assert.equal(
    filterOutDemoFriendNotes([...INITIAL_FRIEND_NOTES, { ...INITIAL_FRIEND_NOTES[0], id: 'real-note-1' }]).length,
    1
  );
  assert.equal(
    filterOutDemoDmThreads([...INITIAL_DM_THREADS, { ...INITIAL_DM_THREADS[0], id: 'real-dm-1' }]).length,
    1
  );
  assert.equal(
    filterOutDemoKomaProfiles([...INITIAL_KOMA_PROFILES, { ...INITIAL_KOMA_PROFILES[0], id: 'real-kp-1' }]).length,
    1
  );
  assert.equal(
    filterOutDemoKomaThreads([...INITIAL_KOMA_THREADS, { ...INITIAL_KOMA_THREADS[0], id: 'real-kt-1' }]).length,
    1
  );
});

test('semester selection follows current JST semester and NEXT_PUBLIC_CURRENT_SEMESTER override', () => {
  const prev = process.env.NEXT_PUBLIC_CURRENT_SEMESTER;
  try {
    delete process.env.NEXT_PUBLIC_CURRENT_SEMESTER;
    assert.match(getCurrentSemester(), /^\d{4}-(spring|fall)$/);

    process.env.NEXT_PUBLIC_CURRENT_SEMESTER = '2027-spring';
    assert.equal(getCurrentSemester(), '2027-spring');
    assert.equal(getCatalogAcademicYear(), 2027);
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_CURRENT_SEMESTER;
    else process.env.NEXT_PUBLIC_CURRENT_SEMESTER = prev;
  }
});

test('admin auth hardening, secret redaction, and anonymous SQL masking migration are in place', () => {
  const adminSrc = fs.readFileSync(path.join(repoRoot, 'src/app/admin/page.tsx'), 'utf8');
  assert.ok(!adminSrc.includes('MASTER_UNIVERSITY_EMAIL'), 'admin page must not expose MASTER_UNIVERSITY_EMAIL');
  assert.ok(!adminSrc.includes("komanavi_state_v1"), 'admin page must not auto-auth from localStorage');
  assert.ok(!adminSrc.includes('Offline MVP fallback'), 'admin page must not have offline passwordless bypass');
  assert.ok(adminSrc.includes('signInWithPassword'), 'admin page must require Supabase password auth');

  const planRoot = fs.readFileSync(path.join(repoRoot, 'PLAN_KomaNavi_47Univ_Execution.md'), 'utf8');
  const planNested = fs.readFileSync(path.join(repoRoot, 'komanavi/PLAN_KomaNavi_47Univ_Execution.md'), 'utf8');
  assert.ok(!planRoot.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'));
  assert.ok(!planNested.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'));
  assert.ok(planRoot.includes('<REDACTED_SERVICE_ROLE_KEY>'));

  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261207040000_mask_anonymous_authors.sql'),
    'utf8'
  );
  assert.ok(sql.includes('v_posts_masked'));
  assert.ok(sql.includes('v_post_comments_masked'));
  assert.ok(sql.includes('security_invoker = true'));
  assert.ok(sql.includes('case when p.is_anonymous then null else p.author_id end as author_id'));
  assert.ok(sql.includes('as is_mine'));

  const lockdownSql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261207050000_lockdown_anonymous_posts_rls.sql'),
    'utf8'
  );
  assert.ok(lockdownSql.includes('get_masked_board_posts'));
  assert.ok(lockdownSql.includes('get_masked_post_comments'));
  assert.ok(lockdownSql.includes('security definer'));
  assert.ok(lockdownSql.includes('revoke all on function public.get_masked_board_posts'));

  const serviceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const workspaceServiceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/workspaceService.ts'), 'utf8');
  const authSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/authProfileService.ts'), 'utf8');
  assert.ok(serviceSrc.includes("export * from '@/lib/komanavi/workspaceAndRealtimeService'"));
  assert.ok(workspaceServiceSrc.includes("rpc('get_masked_board_posts'"));
  assert.ok(workspaceServiceSrc.includes("rpc('get_masked_post_comments'"));
  assert.ok(serviceSrc.includes("export * from '@/lib/komanavi/authProfileService'"));
  assert.ok(authSrc.includes("process.env.NODE_ENV !== 'production'"));

  const homeViewSrc = fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeAppView.tsx'), 'utf8');
  assert.ok(homeViewSrc.includes("import dynamic from 'next/dynamic'"));
});
