import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';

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
      if (name === '@/lib/komanavi/authProfileService' || name === '@/lib/komanavi/authSettingsService' || name === '@/lib/komanavi/shared') {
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
      if (name === '@/lib/komanavi/workspaceAndRealtimeService' || name === '@/lib/komanavi/workspaceService') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name.startsWith('@/')) {
        return new Proxy({}, { get: () => () => ({}) });
      }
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

test('clearPersistedState preserves member setup/prefs across logout while clearMemberPreservedLocalState wipes on delete', () => {
  const uid = '11111111-1111-4111-8111-111111111111';
  const store = new Map([
    ['komanavi_state_v1', '{}'],
    [`komanavi_state_v1_${uid}`, '{"onboarded":true}'],
    ['komanavi_active_state_key_v1', `komanavi_state_v1_${uid}`],
    ['komanavi_byok_v1', 'secret'],
    [`kn.location.optIn.${uid}`, '1'],
    ['komanavi_deleted_cooldowns_v1', 'keep'],
    [`komanavi_initial_setup_done_v1_${uid}`, '1'],
    [`komanavi_tutorial_done_v1_${uid}`, '["home_step"]'],
    [`komanavi_transit_follow_v1_${uid}`, '{"favoriteStations":["南草津駅"],"favoriteLines":["JR東海道・山陽本線"]}'],
    [`komanavi_user_prefs_v1_${uid}`, '{"selectedCampus":"びわこ・くさつキャンパス(BKC)","themeMode":"light"}'],
    ['komanavi_initial_setup_done_v1_guest_dev1', '1'],
    ['komanavi_tutorial_done_v1_local', '["home"]'],
  ]);

  const fakeWindow = {
    localStorage: {
      get length() {
        return store.size;
      },
      key: (i) => Array.from(store.keys())[i] ?? null,
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    },
  };

  const service = loadTsModule(
    'src/lib/komanaviService.ts',
    {
      '@/lib/supabase': { isSupabaseConfigured: false, supabase: null },
      '@/lib/localJsonCache': { invalidateCachedStoragePrefix: () => {} },
    },
    { window: fakeWindow, setTimeout, clearTimeout }
  );

  service.clearPersistedState();

  assert.equal(store.has('komanavi_state_v1'), false);
  assert.equal(store.has(`komanavi_state_v1_${uid}`), false);
  assert.equal(store.has('komanavi_active_state_key_v1'), false);
  assert.equal(store.has('komanavi_byok_v1'), false);
  assert.equal(store.has(`kn.location.optIn.${uid}`), false);
  assert.equal(store.has('komanavi_initial_setup_done_v1_guest_dev1'), false);
  assert.equal(store.has('komanavi_tutorial_done_v1_local'), false);

  assert.equal(store.get('komanavi_deleted_cooldowns_v1'), 'keep');
  assert.equal(store.get(`komanavi_initial_setup_done_v1_${uid}`), '1');
  assert.equal(store.get(`komanavi_tutorial_done_v1_${uid}`), '["home_step"]');
  assert.equal(service.loadMemberUserPrefs(uid)?.selectedCampus, 'びわこ・くさつキャンパス(BKC)');
  assert.equal(service.loadMemberUserPrefs(uid)?.themeMode, 'light');

  service.clearMemberPreservedLocalState();
  assert.equal(store.has(`komanavi_initial_setup_done_v1_${uid}`), false);
  assert.equal(store.has(`komanavi_tutorial_done_v1_${uid}`), false);
  assert.equal(store.has(`komanavi_transit_follow_v1_${uid}`), false);
  assert.equal(store.has(`komanavi_user_prefs_v1_${uid}`), false);
});

test('updateRemoteUserSettings & fetchRemoteWorkspace restore setup/prefs and fallback cleanly on 42703', async () => {
  const uid = '22222222-2222-4222-8222-222222222222';
  const updateCalls = [];
  let extendedColumnsExist = true;

  const baseUserRow = {
    university_id: 'ritsumeikan',
    nickname: 'テスト太郎',
    faculty: '情報理工学部',
    grade: '2年',
    doodle_no: 4,
    avatar_type: 'doodle',
    custom_photo_key: null,
    exp_points: 120,
    location_sharing_enabled: false,
    push_enabled: true,
    ad_free_until: null,
  };

  const fakeSupabase = {
    from(table) {
      if (table === 'users') {
        return {
          update(patch) {
            updateCalls.push(patch);
            return {
              eq: async () => {
                if (!extendedColumnsExist && 'initial_setup_done' in patch) {
                  return { error: { code: '42703', message: 'column "initial_setup_done" does not exist' } };
                }
                return { error: null };
              },
            };
          },
          select(cols) {
            return {
              eq() {
                return {
                  maybeSingle: async () => {
                    if (!extendedColumnsExist && String(cols).includes('initial_setup_done')) {
                      return { data: null, error: { code: '42703', message: 'column "initial_setup_done" does not exist' } };
                    }
                    return {
                      data: extendedColumnsExist
                        ? {
                            ...baseUserRow,
                            initial_setup_done: true,
                            selected_campus: '衣笠キャンパス(KIC)',
                            favorite_stations: ['二条駅'],
                            favorite_lines: ['JR山陰本線(嵯峨野線)'],
                            first_period_reminder: false,
                            academic_notice_push: false,
                            app_prefs: {
                              themeMode: 'light',
                              activePlan: 'B',
                              tutorialSeen: true,
                              tutorialCompletedSteps: ['home_card'],
                              mapRadiusMeters: 1000,
                            },
                          }
                        : baseUserRow,
                      error: null,
                    };
                  },
                };
              },
            };
          },
        };
      }
      if (table === 'push_tokens') {
        return {
          select() {
            return {
              eq: async () => ({
                data: extendedColumnsExist
                  ? []
                  : [{ favorite_stations: ['草津駅'], favorite_lines: ['JR琵琶湖線'] }],
                error: null,
              }),
            };
          },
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

  const okRes = await service.updateRemoteUserSettings(uid, {
    faculty: '情報理工学部',
    initial_setup_done: true,
    selected_campus: '衣笠キャンパス(KIC)',
  });
  assert.equal(okRes.ok, true);

  const snap = await service.fetchRemoteWorkspace(uid, '立命館大学');
  assert.equal(snap?.profile?.initialSetupDone, true);
  assert.equal(snap?.profile?.selectedCampus, '衣笠キャンパス(KIC)');
  assert.deepEqual([...(snap?.profile?.favoriteStations ?? [])], ['二条駅']);
  assert.deepEqual([...(snap?.profile?.favoriteLines ?? [])], ['JR山陰本線(嵯峨野線)']);
  assert.equal(snap?.profile?.firstPeriodReminder, false);
  assert.equal(snap?.profile?.academicNoticePush, false);
  assert.equal(snap?.profile?.appPrefs?.themeMode, 'light');
  assert.equal(snap?.profile?.appPrefs?.activePlan, 'B');

  // Verify graceful fallback when remote DB migration hasn't added columns yet (42703)
  extendedColumnsExist = false;
  updateCalls.length = 0;
  const fallbackWriteRes = await service.updateRemoteUserSettings(uid, {
    faculty: '法学部',
    initial_setup_done: true,
    selected_campus: '衣笠キャンパス(KIC)',
  });
  assert.equal(fallbackWriteRes.ok, true);
  assert.equal(updateCalls.length, 2);
  assert.deepEqual({ ...updateCalls[1] }, { faculty: '法学部' });

  const fallbackSnap = await service.fetchRemoteWorkspace(uid, '立命館大学');
  assert.equal(fallbackSnap?.profile?.initialSetupDone, true);
  assert.deepEqual([...(fallbackSnap?.profile?.favoriteStations ?? [])], ['草津駅']);
  assert.deepEqual([...(fallbackSnap?.profile?.favoriteLines ?? [])], ['JR琵琶湖線']);
});

test('Logout -> Login restore contracts exist in page.tsx, InitialSetupModal.tsx, useLiveNoticeAlerts.ts, and SQL migration', () => {
  const migrationSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261214035000_persist_user_setup_and_prefs.sql'),
    'utf8'
  );
  assert.ok(migrationSrc.includes('initial_setup_done boolean not null default false'));
  assert.ok(migrationSrc.includes('app_prefs jsonb not null default'));

  const modalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/InitialSetupModal.tsx'), 'utf8');
  assert.ok(modalSrc.includes('export interface InitialSetupCompletionPayload'));
  assert.ok(modalSrc.includes('selectedCampus: activeCampusName'));

  const alertsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useLiveNoticeAlerts.ts'), 'utf8');
  assert.ok(alertsSrc.includes('hydrateRemoteTransitFavorites'));
  assert.ok(alertsSrc.includes('if (!remoteSynced && favoriteStations.length === 0 && favoriteLines.length === 0) return;'));

  const pageSrc = fs.readFileSync(path.join(repoRoot, 'src/app/page.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const tutorialFlowSrc = fs.readFileSync(path.join(repoRoot, 'src/components/useTutorialFlow.ts'), 'utf8');
  const cleanupHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useAccountCleanup.ts'), 'utf8');
  assert.match(pageSrc, /maybeOpenInitialSetup[\s\S]*?\} = useTutorialFlow\(/);
  assert.ok(tutorialFlowSrc.includes('if (!isGuestRef.current && sessionUserId && !remoteSynced) return false;'));
  assert.ok(pageSrc.includes('useAccountSessionBootstrap('));
  assert.ok(fs.readFileSync(path.join(repoRoot, 'src/hooks/useAccountSessionBootstrap.ts'), 'utf8').includes('useAccountCleanup('));
  assert.ok(cleanupHookSrc.includes('flushPendingRemoteUserPrefs(prevUid)'));
  assert.ok(cleanupHookSrc.includes('clearMemberPreservedLocalState()'));

  const myPageSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageOverlay.tsx'), 'utf8');
  const myPageAccountSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageAccountSection.tsx'), 'utf8');
  const myPageMenuSrc = fs.readFileSync(path.join(repoRoot, 'src/components/mypage/MyPageMenuSection.tsx'), 'utf8');
  assert.ok(myPageSrc.includes('isGuest={props.isGuest}'));
  assert.ok(myPageSrc.includes('<MyPageAccountSection'));
  assert.ok(myPageAccountSrc.includes('onRequestDelete={() => setConfirmDelete(true)}'));
  assert.ok(myPageMenuSrc.includes('{!menuProps.isGuest && (\n          <button type="button" onClick={menuProps.onRequestDelete}') || myPageMenuSrc.includes('{!menuProps.isGuest && (\r\n          <button type="button" onClick={menuProps.onRequestDelete}'));
  assert.ok(myPageAccountSrc.includes('{!props.isGuest && confirmDelete && ('));
});

test('upsertRemoteProfile coerces valid DB grade, fetchRemoteWorkspace rescues unset faculty from app_prefs, and guest boot restores saved faculty', async () => {
  const uid = '33333333-3333-4333-8333-333333333333';
  const rpcCalls = [];
  const fakeSupabase = {
    rpc: async (fnName, params) => {
      rpcCalls.push({ fnName, params });
      return { data: [], error: null };
    },
    from(table) {
      if (table === 'users') {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({
                    data: {
                      university_id: 'waseda',
                      nickname: '早稲田生',
                      faculty: '未設定',
                      grade: '',
                      doodle_no: 2,
                      avatar_type: 'doodle',
                      custom_photo_key: null,
                      exp_points: 10,
                      location_sharing_enabled: false,
                      push_enabled: true,
                      ad_free_until: null,
                      initial_setup_done: true,
                      app_prefs: {
                        faculty: '基幹理工学部',
                        year: '3年生',
                      },
                    },
                    error: null,
                  }),
                };
              },
            };
          },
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
  };

  const service = loadTsModule('src/lib/komanaviService.ts', {
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: fakeSupabase },
    '@/lib/localJsonCache': { invalidateCachedStoragePrefix: () => {} },
    '@/data/universities': {
      getSupportedUniversity: (nameOrId) =>
        nameOrId === 'waseda' || nameOrId === '早稲田大学'
          ? { id: 'waseda', name: '早稲田大学', region: '関東' }
          : { id: 'ritsumeikan', name: '立命館大学', region: '関西' },
      getUniversityCatalogAliasIds: () => ['waseda'],
      matchesUniversityEmail: () => true,
      normalizeUniversityCatalogId: () => 'waseda',
      UNIVERSITIES: [
        { id: 'ritsumeikan', name: '立命館大学', region: '関西' },
        { id: 'waseda', name: '早稲田大学', region: '関東' },
      ],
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

  await service.upsertRemoteProfile({
    uni: '早稲田大学',
    nickname: '早稲田生',
    faculty: '',
    year: '',
    doodleIdx: 0,
    permLocation: false,
    permPush: true,
  });
  const upsertCall = rpcCalls.find((c) => c.fnName === 'upsert_my_profile');
  assert.ok(upsertCall);
  assert.equal(upsertCall.params.p_grade, '1年生');

  const snap = await service.fetchRemoteWorkspace(uid, '早稲田大学');
  assert.equal(snap?.profile?.faculty, '基幹理工学部');
  assert.equal(snap?.profile?.year, '3年生');

  const pageSrc = fs.readFileSync(path.join(repoRoot, 'src/app/page.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  assert.ok(fs.readFileSync(path.join(repoRoot, 'src/hooks/useAccountSessionBootstrap.ts'), 'utf8').includes('restoredGuestFaculty'));
  assert.ok(pageSrc.includes('pendingProfileFieldLockRef'));
});
