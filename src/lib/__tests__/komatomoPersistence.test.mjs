import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const repoRoot = process.cwd();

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
      if (name === '@/lib/komanavi/workspaceAndRealtimeService' || name === '@/lib/komanavi/workspaceService' || name === '@/lib/komanavi/workspaceAndRealtimeTypes') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name.startsWith('@/')) {
        return new Proxy({}, { get: () => () => ({}) });
      }
      if (name === './social/socialInteractionService') return {};
      throw new Error(`Unexpected import: ${name}`);
    },
    process: { env: {} },
    Date,
    Intl,
    Map,
    Set,
    URL,
    AbortController,
    ...globals,
  });
  return mod.exports;
}

test('upsertLiveKomaProfile omits nonexistent show_gender column and upserts valid komatomo_profiles schema', async () => {
  const upsertCalls = [];
  const uid = '11111111-1111-4111-8111-111111111111';

  const fakeSupabase = {
    from(table) {
      if (table === 'komatomo_profiles') {
        return {
          upsert: async (payload, options) => {
            upsertCalls.push({ payload, options });
            return { error: null };
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  const liveSocial = loadTsModule('src/lib/liveSocialService.ts', {
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: fakeSupabase },
    '@/data/universities': { getSupportedUniversity: () => ({ id: 'ritsumeikan', name: '立命館大学' }) },
    '@/lib/komaProfileMapper': { mapKomaDiscoveryProfile: (x) => x },
    '@/lib/komaPresence': { isRecentLocationPing: () => false },
    '@/lib/realtimeManager': { sharedRealtimeManager: { subscribe: () => () => {} } },
    '@/lib/noticeDate': { formatNoticeRelativeDate: () => 'たった今' },
    '@/lib/appUrl': { sanitizeAppExternalUrl: (u) => u },
    '@/lib/campusIdentity': { fetchPublicUsersByIds: async () => [] },
    '@/lib/komanaviService': { getUniversityId: () => 'ritsumeikan' },
    '@/lib/campusFeed': { CampusFeedPost: {} },
  });

  const res = await liveSocial.upsertLiveKomaProfile({
    userId: uid,
    universityId: 'ritsumeikan',
    nickname: 'たろう',
    faculty: '情報理工学部',
    yearNum: 2,
    gender: '男性',
    showGender: true,
    showFaculty: true,
    showGrade: true,
    purposeBadge: 'テスト勉強仲間',
    konomiCards: ['プログラミング', 'カフェ巡り・珈琲'],
    specs: {
      age: '20歳',
      height: '175cm',
      birthplace: '京都府',
      bloodType: 'A型',
      mbti: 'INTJ',
      alcohol: '飲まない',
      smoking: '吸わない',
      holiday: 'カフェ / スポーツ',
      replyPace: 'マイペース',
      meetPref: '空きコマ中心に学内で',
      bio: 'よろしく！',
    },
    photos: [{ scene: 'campus_coffee', caption: 'KIC', customUrl: 'https://cdn.example.com/p1.webp' }],
    freeSlots: ['月曜 2限'],
    qa: [{ q: 'よくいる場所', a: 'BKCメディア' }],
  });

  assert.equal(res.ok, true);
  assert.equal(upsertCalls.length, 1);
  const { payload, options } = upsertCalls[0];
  assert.equal('show_gender' in payload, false);
  assert.equal('gender' in payload, false);
  assert.equal(payload.user_id, uid);
  assert.equal(payload.university_id, 'ritsumeikan');
  assert.equal(payload.is_active, true);
  assert.equal(payload.campus_purpose_category, 'study_group');
  assert.equal('showGender' in payload.specs, false);
  assert.equal('gender' in payload.specs, false);
  assert.equal(payload.specs.purposeBadge, 'テスト勉強仲間');
  assert.equal(payload.qa_answers.length, 1);
  assert.equal(options?.onConflict, 'user_id');
});

test('fetchRemoteWorkspace restores myKomaProfile from komatomo_profiles when localStorage is empty (logout/reinstall)', async () => {
  const uid = '22222222-2222-4222-8222-222222222222';
  const fakeSupabase = {
    from(table) {
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  university_id: 'ritsumeikan',
                  nickname: 'はなこ',
                  faculty: '文学部',
                  grade: '2年',
                  doodle_no: 3,
                  custom_photo_key: null,
                  exp_points: 50,
                  location_sharing_enabled: false,
                  push_enabled: true,
                  ad_free_until: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'komatomo_profiles') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({
                data: [
                  {
                    user_id: uid,
                    university_id: 'ritsumeikan',
                    is_active: true,
                    gender: '女性',
                    photos: [
                      {
                        scene: 'campus_coffee',
                        caption: 'テスト',
                        customUrl: 'https://cdn.example.com/koma_1.webp',
                      },
                    ],
                    konomi_cards: ['映画・ドラマ', 'カフェ巡り・珈琲'],
                    tags: ['映画・ドラマ'],
                    qa_answers: [{ q: '推しスポット', a: '図書館' }],
                    specs: {
                      age: '20歳',
                      height: '非公開',
                      birthplace: '大阪府',
                      bloodType: 'O型',
                      mbti: 'ENFP',
                      alcohol: '飲まない',
                      smoking: '吸わない',
                      holiday: '映画 / 音楽',
                      replyPace: '早め',
                      meetPref: '空きコマでゆっくり話したい',
                      bio: 'こんにちは！',
                      showGender: true,
                      showFaculty: false,
                      showGrade: true,
                      purposeBadge: 'ごはん・カフェ仲間',
                    },
                  },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        then: (resolve) => resolve({ data: [], error: null }),
      };
      return chain;
    },
    rpc: async () => ({ data: [], error: null }),
  };

  const service = loadTsModule('src/lib/komanaviService.ts', {
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: fakeSupabase },
    '@/lib/localJsonCache': { invalidateCachedStoragePrefix: () => {} },
    '@/data/universities': {
      getSupportedUniversity: () => ({ id: 'ritsumeikan', name: '立命館大学' }),
      getUniversityCatalogAliasIds: () => ['ritsumeikan'],
      matchesUniversityEmail: () => true,
      normalizeUniversityCatalogId: () => 'ritsumeikan',
      UNIVERSITIES: [{ id: 'ritsumeikan', name: '立命館大学' }],
    },
    '@/config/appMode': { getCurrentSemester: () => '2026_spring' },
    '@/data/seed': { IS_DEMO_SEED_ENABLED: false },
    '@/data/constants': { OFFICIAL_BOARDS: ['何でも板'], TT_COLORS: [] },
    '@/lib/anonymousAuthorMask': {
      collectNonAnonymousAuthorIds: () => [],
      mapMaskedCommentRow: (x) => x,
      mapMaskedPostRow: (x) => x,
    },
    '@/lib/komaProfileMapper': { mapKomaDiscoveryProfile: (x) => x },
    '@/lib/timetableSpan': { collapseConsecutiveTimetableCourses: (x) => x, getCourseCoveredPeriods: () => [] },
    '@/lib/threadSort': { sortMessagesChronologically: (x) => x },
  });

  const snap = await service.fetchRemoteWorkspace(uid, '立命館大学');
  assert.ok(snap?.myKomaProfile);
  assert.equal(snap.myKomaProfile.photos.length, 1);
  assert.equal(snap.myKomaProfile.photos[0].customUrl, 'https://cdn.example.com/koma_1.webp');
  assert.deepEqual([...snap.myKomaProfile.konomiCards], ['映画・ドラマ', 'カフェ巡り・珈琲']);
  assert.equal(snap.myKomaProfile.gender, undefined);
  assert.equal(snap.myKomaProfile.purposeBadge, 'ごはん・カフェ仲間');
  assert.equal(snap.myKomaProfile.showGender, undefined);
  assert.equal(snap.myKomaProfile.showFaculty, false);
  assert.equal(snap.myKomaProfile.showGrade, true);
  assert.equal(snap.myKomaProfile.specs.birthplace, '大阪府');
  assert.equal(snap.myKomaProfile.qa.length, 1);
});

test('page.tsx and KomaTomoChapter.tsx wire remote.myKomaProfile hydration, logout cleanup, and draft sync', () => {
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const workspaceSyncSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useKomaSync.ts'), 'utf8');
  const chatActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useKomaTomoActions.ts'), 'utf8');
  const komaSrc = fs.readFileSync(path.join(repoRoot, 'src/components/KomaTomoChapter.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/useKomaTomoProfileEditor.ts'), 'utf8');

  assert.match(pageSrc, /useWorkspaceSync\(/);
  assert.match(pageSrc, /onUpdateMyKomaProfile: handleUpdateMyKomaProfile,/);
  assert.match(workspaceSyncSrc, /if \(remote\.myKomaProfile\) \{[\s\S]*?setMyPhotos\(mk\.photos\)/);
  assert.match(workspaceSyncSrc, /setMyQaAnswers\(mk\.qa\)/);
  assert.match(chatActionsSrc, /プロフィールを保存できませんでした/);
  assert.match(komaSrc, /myQaAnswers\?:\s*Array<\{ q: string; a: string \}>/);
  assert.match(komaSrc, /setGatePhotos\(props\.myPhotos\.filter/);
  assert.match(komaSrc, /setDraftPhotos\(props\.myPhotos\)/);
});
