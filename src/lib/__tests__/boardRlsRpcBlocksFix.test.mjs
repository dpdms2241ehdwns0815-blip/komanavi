import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');

function loadTsModule(relativePath, imports = {}, globals = {}) {
  const fullPath = path.join(repoRoot, relativePath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, {
    module: mod,
    exports: mod.exports,
    require: (name) => {
      if (name in imports) return imports[name];
      if (name === '@/lib/komanavi/authProfileService' || name === '@/lib/komanavi/shared') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/komanavi/timetableCourseService') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/komanavi/boardCommunityService') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/komanavi/dmChatService') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/komanavi/workspaceAndRealtimeService') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name.startsWith('@/')) {
        return new Proxy({}, { get: () => () => ({}) });
      }
      if (name === './social/socialInteractionService') return {};
      throw new Error(`Unexpected import: ${name}`);
    },
    process: { env: {} },
    ...globals,
  });
  return mod.exports;
}

const VALID_UID = '11111111-1111-4111-8111-111111111111';
const PEER_UID = '22222222-2222-4222-8222-222222222222';
const POST_ID = '33333333-3333-4333-8333-333333333333';
const COMMENT_ID = '44444444-4444-4444-8444-444444444444';

test('mapMaskedPostRow restores media/embed/flea fields and exposes authorId only for non-anonymous posts', () => {
  const boardPostMeta = loadTsModule('src/lib/boardPostMeta.ts');
  const { mapMaskedPostRow } = loadTsModule('src/lib/anonymousAuthorMask.ts', {
    '@/data/constants': { getRankForExp: () => ({ lv: 2, label: 'ルーキー' }) },
    '@/lib/boardPostMeta': boardPostMeta,
    '@/lib/boardMedia': {
      normalizeBoardPostImages: (v) => (Array.isArray(v) ? v : []),
      sanitizeExternalMediaUrl: (v) => (typeof v === 'string' && v.startsWith('https://') ? v : null),
    },
    '@/lib/fleaMeetupSpot': {
      parseFleaSpotValue: (spot, lat, lng) => ({
        label: spot || '正門前',
        coords: typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : null,
      }),
    },
  });

  const anonPost = mapMaskedPostRow({
    row: {
      id: POST_ID,
      board_id: 'b-flea',
      author_id: null,
      is_mine: false,
      is_anonymous: true,
      author_nickname: null,
      author_exp_points: null,
      title: '教科書譲ります',
      body: '美品です',
      images: [{ url: 'https://cdn.example/a.webp', width: 400, height: 300 }],
      embed_url: 'https://youtu.be/abc',
      flea_status: '取引中',
      flea_spot: '中央図書館前',
      flea_lat: 35.03,
      flea_lng: 135.72,
      like_count: 1,
      report_count: 0,
      is_blinded: false,
      created_at: new Date().toISOString(),
    },
    boardName: 'フリマ・譲ります',
    currentUserId: VALID_UID,
    liked: false,
    reportedByMe: false,
    comments: [],
    formatTime: () => 'たった今',
  });

  assert.equal(anonPost.anon, true);
  assert.equal(anonPost.author, '匿名');
  assert.equal(anonPost.authorId, undefined);
  assert.equal(anonPost.images?.length, 1);
  assert.equal(anonPost.embedUrl, 'https://youtu.be/abc');
  assert.equal(anonPost.fleaStatus, '取引中');
  assert.equal(anonPost.fleaSpot, '中央図書館前');
  assert.deepEqual(anonPost.fleaSpotCoords, { lat: 35.03, lng: 135.72 });

  const namedPost = mapMaskedPostRow({
    row: {
      id: POST_ID,
      board_id: 'b1',
      author_id: PEER_UID,
      is_mine: false,
      is_anonymous: false,
      author_nickname: 'たろう',
      author_exp_points: 120,
      title: 'テスト',
      body: '本文',
      like_count: 0,
      report_count: 0,
      is_blinded: false,
      created_at: new Date().toISOString(),
    },
    boardName: '何でも板',
    currentUserId: VALID_UID,
    liked: false,
    reportedByMe: false,
    comments: [],
    formatTime: () => 'たった今',
  });

  assert.equal(namedPost.anon, false);
  assert.equal(namedPost.authorId, PEER_UID);
});

test('liveSocialService verifies affected rows on flea update, prevents literal 匿名 blocks, and routes blocks via RPC', async () => {
  const rpcCalls = [];
  let fleaRows = [];
  let blockRows = [
    { blocked_label: '匿名', blocked_user_id: null },
    { blocked_label: `anon_post:${POST_ID}`, blocked_user_id: PEER_UID },
    { blocked_label: '悪質ユーザー', blocked_user_id: null },
  ];

  const fakeSupabase = {
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      if (name === 'get_my_blocked_user_ids') return { data: [PEER_UID], error: null };
      if (name === 'clear_my_user_blocks') {
        blockRows = [];
        return { data: null, error: null };
      }
      return { data: null, error: null };
    },
    from: (table) => {
      if (table === 'posts') {
        return {
          update: () => ({
            eq: () => ({
              select: async () => ({ data: fleaRows, error: null }),
            }),
          }),
        };
      }
      if (table === 'user_blocks') {
        return {
          select: () => ({
            eq: async () => ({ data: blockRows, error: null }),
          }),
          upsert: async () => ({ error: null }),
          delete: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  const liveSocial = loadTsModule('src/lib/liveSocialService.ts', {
    '@/lib/requestTimeout': { withRequestTimeout: async (_ms, fn) => fn(new AbortController().signal) },
    '@/lib/textNormalize': { normalizeWhitespace: (x) => x },
    '@/lib/aiModelPolicy': { isAiFeatureEnabled: () => false },
    '@/lib/komaProfileMapper': { buildKomaProfilePayload: (x) => x, mapKomaProfileRow: (x) => x },
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: fakeSupabase },
    '@/lib/liveLocationAndPush': { dispatchSocialPushEvent: async () => {} },
    '@/lib/realtimeManager': { sharedRealtimeManager: { subscribe: () => () => {} } },
    '@/lib/anonymousAuthorMask': {
      collectNonAnonymousAuthorIds: () => [],
      mapMaskedCommentRow: () => ({}),
      mapMaskedPostRow: () => ({}),
    },
    '@/lib/chatMessageEnvelope': { decodeRemoteChatBody: () => ({ text: '', extra: {} }), encodeRemoteChatBody: (t) => t },
    '@/lib/chatTimestamp': { formatChatBubbleTime: () => '' },
    '@/lib/media/mediaUploadClient': { deleteR2MediaKeys: async () => ({ ok: true }) },
    '@/lib/komaProfileMapper': { buildKomaProfilePayload: (x) => x, mapKomaProfileRow: (x) => x },
    '@/lib/statusNoteTimer': { isStatusNoteActive: () => false },
    '@/lib/noticeDate': { formatNoticeRelativeDate: () => '' },
    '@/lib/threadSort': { sortMessagesChronologically: (x) => x },
    '@/data/constants': { getRankForExp: () => ({ lv: 1, label: '新入生' }) },
  });

  // 0 rows updated -> must return false
  fleaRows = [];
  assert.equal(await liveSocial.updatePostFleaStatusRemote(POST_ID, '取引中'), false);

  // 1 row updated -> returns true
  fleaRows = [{ id: POST_ID }];
  assert.equal(await liveSocial.updatePostFleaStatusRemote(POST_ID, '取引中'), true);

  // fetchBlockedAuthorsRemote strips literal '匿名' and 'anon_post:*'
  const blocked = await liveSocial.fetchBlockedAuthorsRemote(VALID_UID);
  assert.equal(blocked.includes('匿名'), false);
  assert.equal(blocked.includes(`anon_post:${POST_ID}`), false);
  assert.ok(blocked.includes(PEER_UID));
  assert.ok(blocked.includes('悪質ユーザー'));

  // Literal '匿名' without UUID must throw
  await assert.rejects(
    () => liveSocial.blockAuthorRemote(VALID_UID, 'ritsumei', '匿名'),
    /ブロックを保存できませんでした/
  );

  // Post-ID anonymous block & clear use SECURITY DEFINER RPCs
  await liveSocial.blockPostAuthorRemote(POST_ID);
  assert.equal(rpcCalls.some((c) => c.name === 'block_post_author' && c.args.p_post_id === POST_ID), true);

  assert.equal(await liveSocial.clearBlockedAuthorsRemote(VALID_UID), true);
  assert.equal(rpcCalls.some((c) => c.name === 'clear_my_user_blocks'), true);
});

test('komanaviService checks affected rows on post/comment delete and avoids direct posts fallback on report error', async () => {
  let deletedRows = [];
  let reportError = { message: 'POST_NOT_FOUND' };
  const fromSelectTables = [];

  const fakeSupabase = {
    rpc: async (name) => {
      if (name === 'report_board_post_with_strike_v10') {
        return reportError ? { data: null, error: reportError } : { data: { report_count: 3, is_blinded: true }, error: null };
      }
      return { data: null, error: null };
    },
    from: (table) => ({
      delete: () => ({
        eq: () => ({
          select: async () => ({ data: deletedRows, error: null }),
        }),
      }),
      select: () => {
        fromSelectTables.push(table);
        throw new Error(`Unexpected direct select on ${table}`);
      },
    }),
  };

  const service = loadTsModule('src/lib/komanaviService.ts', {
    '@/config/appMode': { getCurrentSemester: () => '2026-fall', isFirstReleaseFeatureEnabled: () => true },
    '@/data/constants': { OFFICIAL_BOARDS: [], TT_COLORS: ['#111'], formatCommunityRankLabel: () => 'Lv.1' },
    '@/data/seed': { IS_DEMO_SEED_ENABLED: false },
    '@/data/syllabus': { RITSUMEI_SYLLABUS: [] },
    '@/data/universities': {
      getSupportedUniversity: () => ({ id: 'ritsumei', name: '立命館大学' }),
      getUniversityCatalogAliasIds: (id) => [id],
      matchesUniversityEmail: () => true,
      normalizeUniversityCatalogId: (x) => x,
      UNIVERSITIES: [],
    },
    '@/lib/anonymousAuthorMask': {
      collectNonAnonymousAuthorIds: () => [],
      mapMaskedCommentRow: () => ({}),
      mapMaskedPostRow: () => ({}),
    },
    '@/lib/appUrl': { resolvePublicAppOrigin: () => 'https://komanavi.app' },
    '@/lib/boardMedia': { normalizeBoardPostImages: () => [], sanitizeExternalMediaUrl: () => null },
    '@/lib/chatMessageEnvelope': { decodeRemoteCircleBadge: () => null, decodeRemoteChatBody: () => ({ text: '', extra: {} }), encodeRemoteCircleBadge: () => null, encodeRemoteChatBody: (t) => t, buildChatSystemEventText: () => '' },
    '@/lib/chatTimestamp': { formatChatBubbleTime: () => '' },
    '@/lib/cleanRoomLabel': { cleanRoomLabel: (x) => x },
    '@/lib/fleaMeetupSpot': { parseFleaSpotValue: () => ({ label: '', coords: null }) },
    '@/lib/liveLocationAndPush': { dispatchSocialPushEvent: async () => {}, unregisterNativePushToken: async () => {} },
    '@/lib/localJsonCache': { invalidateCachedStoragePrefix: () => {} },
    '@/lib/media/mediaUploadClient': { deleteR2MediaKeys: async () => ({ ok: true }) },
    '@/lib/komaProfileMapper': { buildKomaProfilePayload: (x) => x, mapKomaProfileRow: (x) => x },
    '@/lib/statusNoteTimer': { isStatusNoteActive: () => false },
    '@/lib/noticeDate': { formatNoticeRelativeDate: () => '' },
    '@/lib/requestTimeout': { withRequestTimeout: async (_ms, fn) => fn(new AbortController().signal) },
    '@/lib/textNormalize': { normalizeWhitespace: (x) => x },
    '@/lib/aiModelPolicy': { isAiFeatureEnabled: () => false },
    '@/lib/komaProfileMapper': { buildKomaProfilePayload: (x) => x, mapKomaProfileRow: (x) => x },
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: fakeSupabase },
    '@/lib/threadSort': { sortMessagesChronologically: (x) => x },
    '@/lib/timetableSpan': { getCourseCoveredPeriods: () => [1] },
  });

  // 0 rows deleted -> false
  deletedRows = [];
  assert.equal(await service.deleteRemotePost(POST_ID, VALID_UID), false);
  assert.equal(await service.deleteRemotePostComment(COMMENT_ID, VALID_UID), false);

  // 1 row deleted -> true
  deletedRows = [{ id: POST_ID }];
  assert.equal(await service.deleteRemotePost(POST_ID, VALID_UID), true);
  deletedRows = [{ id: COMMENT_ID }];
  assert.equal(await service.deleteRemotePostComment(COMMENT_ID, VALID_UID), true);

  // Report failure throws without hitting posts.select
  await assert.rejects(() => service.submitRemotePostReport(POST_ID, VALID_UID));
  assert.deepEqual(fromSelectTables, []);

  reportError = null;
  const rep = await service.submitRemotePostReport(POST_ID, VALID_UID);
  assert.deepEqual({ ...rep }, { reportCount: 3, blinded: true, authorStrikes: undefined });
});

test('SQL migration 20261214020000 and UI align all 5 P0 fixes and preserve anonymous masking & RPC grants', () => {
  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261214020000_fix_board_rls_rpc_blocks.sql'),
    'utf8'
  );
  const serviceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const boardUiSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(boardUiSrcParent, /<BoardOverlays\b/);
  const boardUiSrc = boardUiSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8');

  for (const col of ['images', 'embed_url', 'flea_status', 'flea_spot', 'flea_lat', 'flea_lng']) {
    assert.ok(sql.includes(col), `migration must include ${col}`);
  }
  assert.match(sql, /case when p\.is_anonymous then null else p\.author_id end/i);
  assert.match(sql, /case when p\.is_anonymous then null else u\.nickname end/i);
  assert.match(sql, /case when p\.is_anonymous then null else coalesce\(u\.exp_points, 0\) end/i);
  assert.match(sql, /create policy "posts_delete_own"/i);
  assert.match(sql, /create policy "posts_update_own"/i);
  assert.match(sql, /create policy "post_comments_delete_own"/i);
  assert.match(sql, /create policy "user_blocks_select_own"/i);
  assert.match(sql, /create policy "user_blocks_delete_own"/i);
  assert.match(sql, /create or replace function public\.block_post_author\(p_post_id uuid\)/i);
  assert.match(sql, /create or replace function public\.clear_my_user_blocks\(\)/i);
  assert.match(sql, /grant execute on function public\.upsert_my_profile\(/i);
  assert.match(sql, /grant execute on function public\.sync_user_rank_exp\(/i);
  assert.match(sql, /grant execute on function public\.consume_chat_media_view_v10\(/i);
  assert.doesNotMatch(sql, /\bpublic\.board_posts\b/i);

  // fetchRemoteWorkspace must not query obsolete v1 courses columns
  const workspaceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/workspaceService.ts'), 'utf8');
  const wsStart = workspaceSrc.indexOf('export async function fetchRemoteWorkspace');
  const wsEnd = workspaceSrc.indexOf('\nexport async function ', wsStart + 20);
  const wsBody = workspaceSrc.slice(wsStart, wsEnd);
  assert.equal(wsBody.includes(".from('courses')"), false);
  assert.equal(wsBody.includes('period_slot'), false);

  // UI auto-blind threshold aligned to 3 (not 30)
  assert.equal(boardUiSrc.includes('reports + 1 >= 30'), false);
  assert.ok(boardUiSrc.includes('reports + 1 >= 3'));
});
