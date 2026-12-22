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
      if (name === '@/lib/komanavi/workspaceAndRealtimeService') {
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

test('0-2 & Item 4 contracts: migration timestamps unique, logout cancels timers and wipes optIn + IndexedDB', async () => {
  const migrations = fs.readdirSync(path.join(repoRoot, 'supabase/migrations'));
  assert.equal(migrations.includes('20261214010000_fix_e2e_backend_contracts.sql'), false);
  assert.ok(migrations.includes('20261214015000_fix_e2e_backend_contracts.sql'));
  assert.ok(migrations.includes('20261214010000_push_tokens_transit_favorites.sql'));

  const deletedDbs = [];
  const store = new Map([
    ['komanavi_state_v1', '{}'],
    ['kn.location.optIn.11111111-1111-4111-8111-111111111111', '1'],
    ['komanavi_deleted_cooldowns_v1', 'keep'],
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
    {
      window: fakeWindow,
      indexedDB: {
        deleteDatabase: (name) => {
          deletedDbs.push(name);
          const req = {};
          queueMicrotask(() => req.onsuccess?.());
          return req;
        },
      },
      setTimeout,
      clearTimeout,
    }
  );
  service.clearPersistedState();
  assert.equal(store.has('komanavi_state_v1'), false);
  assert.equal(store.has('kn.location.optIn.11111111-1111-4111-8111-111111111111'), false);
  assert.equal(store.get('komanavi_deleted_cooldowns_v1'), 'keep');

  await service.clearDeviceIndexedDbCaches();
  assert.ok(deletedDbs.includes('komanavi_device_gallery_v1'));
  assert.ok(deletedDbs.includes('komanavi_catalog_v3'));

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'), 'utf8');
  const cleanupHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useAccountCleanup.ts'), 'utf8');
  const cleanupSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/sessionCleanup.ts'), 'utf8');
  assert.ok(pageSrc.includes('useAccountSessionBootstrap('));
  assert.ok(fs.readFileSync(path.join(repoRoot, 'src/hooks/useAccountSessionBootstrap.ts'), 'utf8').includes('useAccountCleanup('));
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  assert.ok(overlaysSrc.includes('onLogout={handleLogout}'));
  const logoutSection = cleanupHookSrc.slice(
    cleanupHookSrc.indexOf('const handleLogout = useCallback(() =>'),
    cleanupHookSrc.indexOf('const handleDeleteAccount = useCallback(async')
  );
  assert.ok(logoutSection.includes('cancelPendingPersistedState()'));
  assert.ok(logoutSection.includes('runAccountExitCleanup('));
  assert.ok(logoutSection.includes('clearCampusLocationPing(prevUid)'));
  assert.ok(cleanupSrc.includes('kn.location.optIn.'));
  assert.ok(cleanupSrc.includes('clearPersistedState()'));
  assert.ok(cleanupSrc.includes('clearDeviceIndexedDbCaches()'));
  assert.ok(cleanupSrc.includes('clearTimetableWidgetSnapshot()'));
});

test('Item 1: liveLocationAndPush resolves registration vs transit favorites race and sync-transit checks all area troubles', async () => {
  const upsertedPayloads = [];
  let registrationHandler = null;
  const uid = '11111111-1111-4111-8111-111111111111';
  const fakeSupabase = {
    auth: { getSession: async () => ({ data: { session: { user: { id: uid } } } }) },
    from: () => ({
      update: () => ({
        eq: () => ({
          select: async () => ({ data: [], error: null }),
        }),
      }),
      upsert: async (payload) => {
        upsertedPayloads.push(payload);
        return { error: null };
      },
    }),
  };

  const mod = loadTsModule('src/lib/liveLocationAndPush.ts', {
    '@capacitor/core': {
      Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => true },
      registerPlugin: () => ({ isInitialized: async () => ({ initialized: true }) }),
    },
    '@capacitor/push-notifications': {
      PushNotifications: {
        checkPermissions: async () => ({ receive: 'granted' }),
        requestPermissions: async () => ({ receive: 'granted' }),
        register: async () => {},
        addListener: async (event, cb) => {
          if (event === 'registration') registrationHandler = cb;
          return { remove: () => {} };
        },
      },
    },
    '@capacitor/local-notifications': { LocalNotifications: { addListener: async () => ({ remove: () => {} }) } },
    '@capacitor/geolocation': { Geolocation: {} },
    '@/lib/firebaseRuntime': { FirebaseRuntime: { isInitialized: async () => ({ initialized: true }) } },
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: fakeSupabase },
    '@/lib/transitFollowService': { isCommuteWindowJst: () => true, doesTransitMatchKeywordList: () => true },
    '@/lib/pushNavigation': { formatCompactPushPreview: (t, b) => ({ title: t, body: b }), parsePushNavigatePayload: () => ({}), shouldSuppressForegroundBanner: () => false },
    '@/lib/safeLogger': { logSafeError: () => {} },
  });

  // Favorite sync arrives BEFORE native registration emits token
  await mod.syncTransitFavoritesToPushTokens({
    userId: uid,
    favoriteStations: ['南草津駅'],
    favoriteLines: ['大阪環状線'],
  });
  await mod.registerNativePushToken({
    userId: uid,
    universityId: 'ritsumei',
    firstPeriodEnabled: true,
    pushEnabled: true,
  });
  assert.ok(registrationHandler, 'registration listener must be registered');
  registrationHandler({ value: 'fcm-token-123' });
  await new Promise((resolve) => setTimeout(resolve, 25));

  assert.equal(upsertedPayloads.length, 1);
  assert.deepEqual([...upsertedPayloads[0].favorite_stations], ['南草津駅']);
  assert.deepEqual([...upsertedPayloads[0].favorite_lines], ['大阪環状線']);

  const transitEdgeSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/sync-transit-notices/index.ts'), 'utf8');
  assert.ok(transitEdgeSrc.includes('if (inCommuteHours && troubleRows.length > 0)'));
  assert.ok(transitEdgeSrc.includes('troubleRows.flatMap('));
  assert.equal(transitEdgeSrc.includes('matchedTroubles.slice(0, 6).flatMap'), false);
});

test('Item 2: noticeEngine filters by JST day cleanly and source_ref aligns across client and edge functions', () => {
  const noticeEngine = loadTsModule('src/lib/noticeEngine.ts', {
    '@/data/universities': {
      getUniversityMeta: () => ({
        id: 'ritsumei',
        name: '立命館大学',
        shortName: '立命館',
        region: '関西',
        syllabusUrl: 'https://ritsumei.ac.jp',
        campuses: [{ code: 'bkc', name: 'BKC', station: '南草津駅', nearbyStations: [], railLines: ['琵琶湖線'] }],
      }),
    },
    '@/data/universityFaculties': { resolveCampusForFaculty: () => 'BKC' },
    '@/lib/academicNoticeFilter': { isAcademicNoticePushWorthy: () => true },
    '@/lib/noticeDate': { formatNoticeRelativeDate: () => '今日' },
    '@/lib/transitFollowService': {
      doesTransitMatchKeywordList: () => false,
      formatLiveTransitHeadlineAndDetail: ({ lineName, status }) => ({ title: `${lineName}で${status}が発生`, detail: '' }),
      isCommuteWindowJst: () => true,
    },
  });

  const nowMs = Date.parse('2026-12-14T10:00:00+09:00');
  assert.equal(noticeEngine.isSameJstDay(null, nowMs), false);
  assert.equal(noticeEngine.isSameJstDay('', nowMs), false);
  assert.equal(noticeEngine.isSameJstDay('invalid-date', nowMs), false);
  assert.equal(noticeEngine.isSameJstDay('2026-12-13', nowMs), false);
  assert.equal(noticeEngine.isSameJstDay('2026-12-14', nowMs), true);

  const composed = noticeEngine.composeEffectiveNotices({
    uni: '立命館大学',
    remoteNotices: [],
    cancelNotices: [
      { id: 'old', university_id: 'ritsumei', course_title: '憲法Ⅰ', notice_type: 'cancelled', target_date: '2026-12-13', period: 1, detail: '昨日休講' },
      { id: 'nulldate', university_id: 'ritsumei', course_title: '憲法Ⅰ', notice_type: 'cancelled', target_date: '', period: 1, detail: '日付なし' },
      { id: 'today', university_id: 'ritsumei', course_title: '憲法Ⅰ', notice_type: 'cancelled', target_date: '2026-12-14', period: 1, detail: '本日休講' },
    ],
    enrolledCourses: [{ id: 'c1', day: 0, period: 1, name: '憲法Ⅰ', room: 'A101', prof: '佐藤', credits: 2, colorIdx: 0, grade: 'A', absences: 0, examInfo: '', reviews: [] }],
    nowMs,
  });
  assert.equal(composed.some((n) => n.id === 'cancel_matched_old'), false);
  assert.equal(composed.some((n) => n.id === 'cancel_matched_nulldate'), false);
  assert.equal(composed.some((n) => n.id === 'cancel_matched_today'), true);

  // source_ref parity between client builder & edge functions
  const sourceRef = loadTsModule('src/lib/noticeSourceRef.ts');
  assert.equal(sourceRef.buildTransitNotificationSourceRef('2026-12-14', 'JR京都線：列車遅延'), 'transit_notice_2026-12-14_JR京都線');
  assert.equal(sourceRef.buildTransitNotificationSourceRef('2026-12-14', 'JR京都線で信号確認のため遅延が発生'), 'transit_notice_2026-12-14_JR京都線');
  assert.equal(sourceRef.buildAcademicNotificationSourceRef('2026-12-14', 'Ritsumei', '履修登録 日程'), 'academic_2026-12-14_ritsumei_履修登録日程');

  const cancelEdgeSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/sync-cancel-notices/index.ts'), 'utf8');
  assert.ok(cancelEdgeSrc.includes(".eq('semester', currentSemester)"));
  assert.ok(cancelEdgeSrc.includes('range(offset, offset + PLAN_PAGE - 1)'));
});

test('Item 3 & Item 5: timetable slot UUID update wired, March academic year consistent, and courses paginate beyond 1,000', async () => {
  const appMode = loadTsModule('src/config/appMode.ts');
  const catalogCache = loadTsModule('src/lib/catalog/catalogCache.ts', {
    '../../../data/univ_v2_55_manifest.json': { default: { permanently_excluded_univs: [], universities: [] } },
  });

  // Feb 28 JST -> prior academic year; Mar 1 JST -> new academic year (spring)
  const feb28Jst = new Date('2027-02-28T14:59:59Z'); // 2027-02-28 23:59:59 JST
  const mar01Jst = new Date('2027-02-28T15:00:00Z'); // 2027-03-01 00:00:00 JST
  assert.equal(appMode.getJstAcademicSemester(feb28Jst), '2026-fall');
  assert.equal(catalogCache.getCatalogAcademicYear(feb28Jst), 2026);
  assert.equal(appMode.getJstAcademicSemester(mar01Jst), '2027-spring');
  assert.equal(catalogCache.getCatalogAcademicYear(mar01Jst), 2027);

  // Page.tsx wires useTimetableActions which applies idBySlot on slot move / span resize
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const timetableActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useTimetableActions.ts'), 'utf8');
  assert.match(pageSrc, /onUpdateCourse: handleUpdateCourse,/);
  assert.match(timetableActionsSrc, /slotChanged[\s\S]*?replaceRemoteTimetablePlanAtomic[\s\S]*?curApplySyncedPlanSlotIds\(course,\s*result\.idBySlot\)/);

  // fetchLiveV6CoursesByUniversity paginates past 1,000 rows in lightweight & full modes
  const requestedRanges = [];
  const makeFakeRows = (start, count) =>
    Array.from({ length: count }, (_, idx) => ({
      id: `course-${start + idx}`,
      university_id: 'ritsumei',
      course_code: `C${String(start + idx).padStart(4, '0')}`,
      title: `Course ${start + idx}`,
    }));
  const fakeSb = {
    rpc: async () => ({ data: [], error: null }),
    from: () => {
      const builder = {
        select: () => builder,
        in: () => builder,
        order: () => builder,
        ilike: () => builder,
        range: async (from, to) => {
          requestedRanges.push([from, to]);
          if (from === 0) return { data: makeFakeRows(0, 1000), count: 1205, error: null };
          if (from === 1000) return { data: makeFakeRows(1000, 205), count: 1205, error: null };
          return { data: [], count: 1205, error: null };
        },
      };
      return builder;
    },
  };
  const service = loadTsModule('src/lib/komanaviService.ts', {
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: fakeSb },
    '@/data/universities': {
      getUniversityCatalogAliasIds: (id) => [id],
      UNIVERSITIES: [],
    },
  });

  const lightRes = await service.fetchLiveV6CoursesByUniversity('ritsumei', { lightweight: true });
  assert.equal(lightRes.courses.length, 1205);
  assert.deepEqual(requestedRanges, [[0, 999], [1000, 1999]]);

  requestedRanges.length = 0;
  const fullRes = await service.fetchLiveV6CoursesByUniversity('ritsumei');
  assert.equal(fullRes.courses.length, 1205);
  assert.equal(fullRes.count, 1205);
  assert.deepEqual(requestedRanges, [[0, 999], [1000, 1999]]);
});

test('Item 6: transit_notice push reception and matching strictly require favorited stations or lines', async () => {
  const transitStationLines = loadTsModule('src/lib/transitStationLines.ts');
  const transitFollow = loadTsModule('src/lib/transitFollowService.ts', {
    '@/data/universities': { getUniversityMeta: () => ({ id: 'ritsumei', region: '関西', campuses: [] }) },
    '@/lib/transitStationLines': transitStationLines,
  });
  assert.equal(
    transitFollow.doesTransitMatchKeywordList('', '関係ない本文', ['山手線']),
    false,
    'Empty lineName must never falsely match a favorited line'
  );
  assert.equal(
    transitFollow.doesTransitMatchKeywordList('中央線', '中央線で遅延', ['山手線', '南草津駅']),
    false,
    'Unfavorited line must not match'
  );
  assert.equal(
    transitFollow.doesTransitMatchKeywordList('山手線', '山手線で遅延', ['山手線']),
    true,
    'Favorited line must match'
  );
  assert.equal(
    transitFollow.doesTransitMatchKeywordList('琵琶湖線', '遅延が発生', ['南草津駅']),
    true,
    'Line serving a favorited station must match'
  );

  const uid = '33333333-3333-4333-8333-333333333333';
  const livePush = loadTsModule('src/lib/liveLocationAndPush.ts', {
    '@capacitor/core': {
      Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web', isPluginAvailable: () => false },
      registerPlugin: () => ({ isInitialized: async () => ({ initialized: false }) }),
    },
    '@capacitor/push-notifications': { PushNotifications: {} },
    '@capacitor/local-notifications': { LocalNotifications: {} },
    '@/lib/nativePermissions': { AppPermissions: {}, checkRealOsPermissions: async () => ({}) },
    '@/lib/supabase': { isSupabaseConfigured: false, supabase: null },
    '@/lib/safeLogger': { logSafeError: () => {} },
    '@/lib/transitFollowService': transitFollow,
  });

  // No favorites -> transit_notice must be blocked
  assert.equal(
    livePush.isFavoriteTransitPushAllowed(
      { type: 'transit_notice', kind: 'transit_notice', lineName: '山手線', title: '山手線 遅延', body: '遅延' },
      uid
    ),
    false
  );

  // Register favorite station & line -> matching passes, non-matching blocked
  await livePush.syncTransitFavoritesToPushTokens({
    userId: uid,
    favoriteStations: ['南草津駅'],
    favoriteLines: ['山手線'],
  });
  assert.equal(
    livePush.isFavoriteTransitPushAllowed(
      { type: 'transit_notice', kind: 'transit_notice', lineName: '山手線', title: '山手線 遅延', body: '遅延' },
      uid
    ),
    true
  );
  assert.equal(
    livePush.isFavoriteTransitPushAllowed(
      { type: 'transit_notice', kind: 'transit_notice', lineName: '琵琶湖線', title: '琵琶湖線 遅延', body: '遅延' },
      uid
    ),
    true
  );
  assert.equal(
    livePush.isFavoriteTransitPushAllowed(
      { type: 'transit_notice', kind: 'transit_notice', lineName: '中央線', title: '中央線 遅延', body: '遅延' },
      uid
    ),
    false
  );

  // Clearing all favorites -> transit_notice blocked again
  await livePush.syncTransitFavoritesToPushTokens({
    userId: uid,
    favoriteStations: [],
    favoriteLines: [],
  });
  assert.equal(
    livePush.isFavoriteTransitPushAllowed(
      { type: 'transit_notice', kind: 'transit_notice', lineName: '山手線', title: '山手線 遅延', body: '遅延' },
      uid
    ),
    false
  );
});
