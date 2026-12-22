import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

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

const { UNIVERSITIES } = await import('../../data/universities.ts');
const { resolveCampusForFaculty } = await import('../../data/universityFaculties.ts');
const { selectPopularComments, getPopularCommentThreshold } = await import('../../data/constants.ts');
const {
  buildUniversityFallbackNotices,
  buildUniversityConvenienceFallbackNotices,
  classifyNoticeKindAndTag,
  composeEffectiveNotices,
  findMatchingEnrolledCourse,
  formatHomeNoticeSummaryCard,
  isActiveUniversityNotice,
  resolveNoticeCardLineBudget,
} = await import('../noticeEngine.ts');
const { getCampusConvenienceSource } = await import('../../data/campusConvenienceSources.ts');
const {
  isAcademicNoticePushWorthy,
  isAcademicNoticeChannelRelevant,
} = await import('../academicNoticeFilter.ts');
const {
  DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS,
  normalizeConveniencePushPrefs,
} = await import('../../types/komanavi.ts');
const { resolveTargetChapterForPush } = await import('../pushNavigation.ts');
const {
  preserveMandatoryOfficialThread,
  ensureMandatoryUniversityNoticeThread,
  formatNoticeRowToMessage,
  formatUniversityNoticeToMessage,
  mergeOfficialNoticeMessages,
  normalizeOfficialNoticeMessages,
} = await import('../universityNoticeService.ts');
const {
  INITIAL_DM_THREADS,
  filterOutDemoDmThreads,
} = await import('../../data/seed.ts');

test.after(() => {
  resolveAliasHook.deregister();
});

test('1. Enrolled course matching accurately matches enrolled courses and excludes unrelated courses', () => {
  const enrolled = [
    {
      id: 'c1',
      day: 1,
      period: 2,
      name: '憲法Ⅰ',
      room: '1号館101',
      prof: '佐藤',
      credits: 2,
      colorIdx: 0,
      grade: 'A',
      absences: 0,
      examInfo: '',
      reviews: [],
    },
    {
      id: 'c2',
      day: 3,
      period: 1,
      name: 'データ構造とアルゴリズム',
      room: 'C201',
      prof: '田中',
      credits: 2,
      colorIdx: 1,
      grade: 'A',
      courseCode: 'CS2010',
      absences: 3,
      maxAbsences: 4,
      examInfo: '',
      reviews: [],
    },
  ];

  // Matches Roman numeral / fullwidth normalization
  assert.equal(findMatchingEnrolledCourse(enrolled, '憲法1（第5回休講）')?.id, 'c1');
  // Matches courseCode
  assert.equal(findMatchingEnrolledCourse(enrolled, '【休講】CS2010 教室変更')?.id, 'c2');
  // Unrelated course must NOT match
  assert.equal(findMatchingEnrolledCourse(enrolled, '量子力学特論 休講のお知らせ'), null);

  const composed = composeEffectiveNotices({
    uni: '立命館大学',
    remoteNotices: [
      {
        id: 'rn_transit',
        important: true,
        tag: '重要 · 交通',
        title: 'JR嵯峨野線：列車遅延',
        time: '08:15',
        detail: '信号確認のため約10分遅れ',
        category: 'transit',
      },
      {
        id: 'rn_unrelated_course',
        important: false,
        tag: '履修中',
        title: '量子力学特論 第3回レポート',
        time: '09:00',
        detail: '締切は金曜まで',
        category: 'course',
        courseTitle: '量子力学特論',
      },
    ],
    cancelNotices: [
      {
        id: 'cn_enrolled',
        university_id: 'ritsumei',
        course_title: '憲法Ⅰ',
        notice_type: 'cancelled',
        target_date: '2026-12-07',
        period: 2,
        detail: '来週火曜2限「憲法Ⅰ」は休講です。',
      },
      {
        id: 'cn_unrelated',
        university_id: 'ritsumei',
        course_title: '西洋史概論',
        notice_type: 'cancelled',
        target_date: '2026-12-07',
        period: 3,
        detail: '西洋史概論は休講です。',
      },
    ],
    enrolledCourses: enrolled,
    nowMs: Date.parse('2026-12-07T09:00:00+09:00'),
  });

  // Unrelated courses ('量子力学特論', '西洋史概論') must NOT appear in user's notices
  assert.equal(composed.some((n) => n.title.includes('量子力学特論')), false);
  assert.equal(composed.some((n) => n.title.includes('西洋史概論')), false);

  // Enrolled cancelled course MUST appear with matchedCourseId & noticeAction
  const matchedCancel = composed.find((n) => n.matchedCourseId === 'c1' && n.noticeAction === 'cancelled');
  assert.ok(matchedCancel, 'Matched enrolled course cancellation must surface in Home notices');
  assert.equal(matchedCancel.important, true);

  // Absence warning (3/4) for enrolled course c2 MUST surface
  assert.ok(
    composed.some((n) => n.id === 'local_course_absence_c2' && n.tag.includes('出席注意')),
    'Approaching maxAbsences must surface as enrolled course warning'
  );

  // Live transit alert MUST be preserved at top
  assert.equal(composed[0].category, 'transit');
  assert.equal(composed[0].important, true);
});

test('2. University fallback notices use actual university metadata with zero Ritsumeikan leak', () => {
  const tokyoNotices = buildUniversityFallbackNotices('東京大学', []);
  const transitFb = tokyoNotices.find((n) => n.category === 'transit');
  assert.ok(transitFb && transitFb.title === '主要駅・路線の運行情報をリアルタイムでお知らせします');
  assert.ok(transitFb && transitFb.detail.includes('本郷三丁目駅') && !transitFb.tag.includes('平常'));
  assert.ok(tokyoNotices.some((n) => n.category === 'university' && n.title.includes('東京大学')));
  assert.equal(tokyoNotices.some((n) => n.title.includes('憲法Ⅰ') || n.detail.includes('manaba+R')), false);
});

test('3. SQL migration fixes university_cancel_notices RLS, academic CHECK, course_status, dedup index, and Realtime', () => {
  const migrationSql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261207030000_fix_notices_and_cancel_rls.sql'),
    'utf8'
  );
  assert.ok(migrationSql.includes("check (notice_type in ('cancelled', 'makeup', 'room_change', 'academic'))"));
  assert.ok(migrationSql.includes('create policy "Allow read university_cancel_notices"'));
  assert.ok(migrationSql.includes("set university_id = 'ritsumei'"));
  assert.ok(migrationSql.includes("'university_notices', 'university_cancel_notices', 'in_app_notifications'"));
  assert.ok(migrationSql.includes('idx_in_app_notifications_user_source_ref'));
  assert.ok(migrationSql.includes('add column if not exists course_status text'));
});

test('4. Edge Functions cover all 55 universities with exact Yahoo line names, verified URLs, and noise filters', () => {
  const cancelFn = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/sync-cancel-notices/index.ts'),
    'utf8'
  );
  assert.equal(cancelFn.includes('/rss/news.xml'), false, 'Broken 404 /rss/news.xml URLs must be removed');
  assert.equal(cancelFn.includes('u-tokyo.ac.jp/ja/about/info/news.html'), false, '404 utokyo URL must not remain');
  assert.equal(cancelFn.includes('kobe-u.ac.jp/ja/NEWS/'), false, '404 kobe URL must not remain');
  assert.ok(cancelFn.includes("universityId: 'ritsumei'"));
  assert.ok(cancelFn.includes('isNavOrCategoryNoise'));
  assert.ok(cancelFn.includes('in_app_notifications'));
  assert.ok(cancelFn.includes('insertFreshInAppNotificationsAndDispatchPush'));
  assert.ok(cancelFn.includes('send-push-notification'));

  const transitFn = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/sync-transit-notices/index.ts'),
    'utf8'
  );
  assert.equal(transitFn.includes('中央・総武'), false, 'Yahoo uses 中央総武線 without middle dot');
  assert.ok(transitFn.includes('中央総武線'));
  assert.ok(transitFn.includes('大阪メトロ'));
  assert.ok(transitFn.includes('in_app_notifications'));
  assert.ok(transitFn.includes('insertFreshInAppNotificationsAndDispatchPush'));
  assert.ok(transitFn.includes('send-push-notification'));

  const pushDispatchFn = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/_shared/pushDispatch.ts'),
    'utf8'
  );
  assert.ok(pushDispatchFn.includes('/functions/v1/send-push-notification'));
  assert.ok(pushDispatchFn.includes("from('push_tokens')"));
  for (const uni of UNIVERSITIES) {
    assert.ok(
      cancelFn.includes(`universityId: '${uni.id}'`),
      `sync-cancel-notices must define a verified official feed for ${uni.id} (${uni.name})`
    );
    assert.ok(
      transitFn.includes(`id: '${uni.id}'`),
      `sync-transit-notices must define a nearby transit profile for ${uni.id} (${uni.name})`
    );
  }
});

test('5. Client services fix official_accounts table typo, course_status sync, Realtime, and admin JWT guard', () => {
  const noticeSvc = fs.readFileSync(path.join(repoRoot, 'src/lib/universityNoticeService.ts'), 'utf8');
  assert.equal(noticeSvc.includes(".from('official_accounts')"), false);
  assert.ok(noticeSvc.includes(".from('university_official_accounts')"));

  const komanaviSvc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const workspaceSvc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/workspaceAndRealtimeService.ts'), 'utf8');
  const timetableSvc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/timetableCourseService.ts'), 'utf8');
  assert.ok(komanaviSvc.includes("export * from '@/lib/komanavi/workspaceAndRealtimeService'"));
  assert.ok(workspaceSvc.includes("table: 'university_notices'"));
  assert.ok(workspaceSvc.includes('fetchInAppNotifications'));
  assert.ok(workspaceSvc.includes('subscribeInAppNotifications'));
  assert.ok(timetableSvc.includes('course_status'));

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  assert.ok(pageSrc.includes('localAlertedRefsRef') && pageSrc.includes('persistedAlertRefsRef'));

  const msgChapter = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8') +
    fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesThreadModal.tsx'), 'utf8');
  assert.ok(msgChapter.includes('onApplyNoticeToTimetable={'));

  const richChat = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatMessageItem.tsx'), 'utf8');
  assert.ok(richChat.includes('時間割に反映'));

  const adminPage = fs.readFileSync(path.join(repoRoot, 'src/app/admin/page.tsx'), 'utf8');
  assert.ok(adminPage.includes("activeTab === 'notices'"));
  assert.ok(adminPage.includes('hasLiveJwt'));
});

test('6. official notice thread contains only its welcome message and database-backed notices', () => {
  const previousThreads = [{
    id: 'dm5', category: '公式・通知', name: '学事・休講お知らせ', sub: 'old', doodleIdx: 9,
    unread: false, time: '昨日', messages: [
      { from: 'them', text: '春学期の履修登録確認・修正期間が始まっています。詳細は大学ポータルをご確認ください。', time: '昨日' },
      { from: 'them', text: '来週火曜2限「憲法Ⅰ」（1号館101）は休講予定です。補講日は後日お知らせします。', time: '本日 08:15' },
      { id: 'uni_official_upgrade_old', from: 'them', text: '古い移行案内', time: '昨日' },
      { id: 'uni_notice_live_1', from: 'them', text: '【休講連絡】実DBの休講', time: '2026-12-07' },
    ],
  }];
  const filtered = filterOutDemoDmThreads(previousThreads);
  assert.equal(filtered.length, 1, 'official notice thread is protected from demo filtering');

  const preserved = preserveMandatoryOfficialThread({
    filteredThreads: filtered,
    previousThreads,
    uni: '立命館大学',
    officialVerified: false,
  });
  const dm5 = preserved.find((t) => t.id === 'dm5');
  assert.ok(dm5, 'dm5 must survive auth boot / demo filtering');
  assert.ok(dm5.messages.some((m) => m.id === 'uni_notice_live_1'), 'live database notice must be preserved');
  assert.equal(dm5.messages.some((m) => m.id === 'uni_official_upgrade_old'), false);
  assert.equal(dm5.messages.some((m) => /春学期の履修登録確認|憲法Ⅰ/.test(m.text)), false);
  assert.equal(dm5.messages.filter((m) => m.id?.startsWith('uni_notice_init_')).length, 1);
  assert.equal(dm5.messages[0].text.startsWith('【配信専用・ご案内】'), true);
  assert.equal(INITIAL_DM_THREADS.some((thread) => thread.id === 'dm5'), false);
  assert.equal(INITIAL_DM_THREADS.some((thread) => thread.messages.some((message) => /春学期の履修登録確認|憲法Ⅰ/.test(message.text))), false);

  for (const relPath of [
    'src/data/seedCore.ts',
    'src/data/seed.ts',
    'src/components/MessagesChapter.tsx',
    'src/components/RichChatThreadViewContent.tsx',
  ]) {
    const source = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
    assert.equal(/春学期の履修登録確認・修正期間が始まっています|来週火曜2限「憲法[ⅠI]」（1号館101）は休講予定です/.test(source), false, `${relPath} has no fake official notices`);
  }

  const serviceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/universityNoticeService.ts'), 'utf8');
  assert.ok(serviceSrc.includes(".from('university_cancel_notices')"));
  assert.ok(serviceSrc.includes(".from('university_notices')"));
  assert.ok(serviceSrc.includes("row.category === 'university'"));
  assert.ok(serviceSrc.includes('formatUniversityNoticeToMessage'));

  const universityMessage = formatUniversityNoticeToMessage({
    id: 'db_notice_1', university_id: 'ritsumei', category: 'university',
    title: '実DBの大学お知らせ', body: '実DB本文', published_at: '2026-12-07T00:00:00.000Z',
  });
  const withUniversityMessage = ensureMandatoryUniversityNoticeThread([dm5], '立命館大学');
  assert.ok(universityMessage.id.startsWith('uni_notice_university_'));
  assert.ok(universityMessage.text.includes('実DB本文'));
  assert.ok(withUniversityMessage[0].messages.some((message) => message.id === 'uni_notice_live_1'));
});

test('7. Stale (>18h) transit notices are excluded in favor of live station fallback', () => {
  const nowMs = Date.parse('2026-12-07T09:00:00+09:00');
  const staleIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
  const freshIso = new Date(nowMs - 2 * 60 * 60 * 1000).toISOString();

  const withStale = composeEffectiveNotices({
    uni: '立命館大学',
    remoteNotices: [
      {
        id: 't_stale',
        important: true,
        tag: '重要 · 交通',
        title: '昨日の遅延情報',
        time: '12/6 09:00',
        detail: '古い遅延情報',
        category: 'transit',
        publishedAtIso: staleIso,
      },
    ],
    cancelNotices: [],
    enrolledCourses: [],
    nowMs,
  });
  assert.equal(withStale.some((n) => n.id === 't_stale'), false, 'Stale >18h transit alert must be dropped');
  assert.ok(withStale.some((n) => n.category === 'transit' && n.id.startsWith('fallback_transit_')));

  const withFresh = composeEffectiveNotices({
    uni: '立命館大学',
    remoteNotices: [
      {
        id: 't_fresh',
        important: true,
        tag: '重要 · 交通',
        title: 'JR京都線：列車遅延',
        time: '07:00',
        detail: 'ただいま遅れが出ています',
        category: 'transit',
        publishedAtIso: freshIso,
      },
    ],
    cancelNotices: [],
    enrolledCourses: [],
    nowMs,
  });
  assert.ok(withFresh.some((n) => n.id === 't_fresh'), 'Fresh transit alert within 18h must be preserved');
});

test('8. All 55 universities expose multi-campus coordinates, student commuter stations, and rail lines', () => {
  assert.equal(UNIVERSITIES.length, 55);
  for (const uni of UNIVERSITIES) {
    assert.ok(uni.campuses.length >= 1, `${uni.id} must have >=1 campus`);
    for (const c of uni.campuses) {
      assert.ok(Boolean(c.station), `${uni.id}/${c.code} must have primary station`);
      assert.ok(Array.isArray(c.nearbyStations) && c.nearbyStations.length >= 1, `${uni.id}/${c.code} must have nearbyStations`);
      assert.ok(Array.isArray(c.railLines) && c.railLines.length >= 1, `${uni.id}/${c.code} must have railLines`);
    }
  }

  const ritsumei = UNIVERSITIES.find((u) => u.id === 'ritsumei');
  assert.ok(ritsumei && ritsumei.campuses.some((c) => c.name === '衣笠' && c.nearbyStations?.includes('西院駅')));
  assert.ok(ritsumei && ritsumei.campuses.some((c) => c.name === 'BKC' && c.nearbyStations?.includes('南草津駅')));
  assert.ok(ritsumei && ritsumei.campuses.some((c) => c.name === 'OIC' && c.nearbyStations?.includes('南茨木駅')));
  assert.ok(ritsumei && ritsumei.campuses.some((c) => c.name === '朱雀' && c.station === '二条駅'));

  const doshisha = UNIVERSITIES.find((u) => u.id === 'doshisha');
  assert.ok(doshisha && doshisha.campuses.some((c) => c.name === '今出川') && doshisha.campuses.some((c) => c.name === '京田辺'));

  const utokyo = UNIVERSITIES.find((u) => u.id === 'utokyo');
  assert.ok(utokyo && utokyo.campuses.some((c) => c.name === '本郷') && utokyo.campuses.some((c) => c.name === '駒場') && utokyo.campuses.some((c) => c.name === '柏'));
});

test('9. Faculty-to-campus mapping, adaptive popular comments, multi-transit alerts & group/UI contracts', () => {
  // Faculty & grade-by-campus transition mapping
  assert.equal(resolveCampusForFaculty('立命館大学', '情報理工学部'), 'OIC');
  assert.equal(resolveCampusForFaculty('立命館大学', '経済学部'), 'BKC');
  assert.equal(resolveCampusForFaculty('立命館大学', '法学部'), '衣笠');
  assert.equal(resolveCampusForFaculty('同志社大学', '理工学部'), '京田辺');
  assert.equal(resolveCampusForFaculty('早稲田大学', '先進理工学部'), '西早稲田');
  assert.equal(resolveCampusForFaculty('明治大学', '情報コミュニケーション学部', undefined, '1年'), '和泉');
  assert.equal(resolveCampusForFaculty('明治大学', '情報コミュニケーション学部', undefined, '3年'), '駿河台');
  assert.equal(resolveCampusForFaculty('東京大学', '医学部', undefined, '1年生'), '駒場');
  assert.equal(resolveCampusForFaculty('東京大学', '医学部', undefined, '2年生'), '駒場');
  assert.equal(resolveCampusForFaculty('東京大学', '医学部', undefined, '3年生'), '本郷');
  assert.equal(resolveCampusForFaculty('東京大学', '法学部', undefined, '1年生'), '駒場');
  assert.equal(resolveCampusForFaculty('東京大学', '法学部', undefined, '4年生'), '本郷');
  assert.equal(resolveCampusForFaculty('京都大学', '工学部', undefined, '2回生'), '吉田');
  assert.equal(resolveCampusForFaculty('京都大学', '工学部', undefined, '4回生'), '桂');
  assert.equal(resolveCampusForFaculty('大阪大学', '外国語学部', undefined, '1回生'), '豊中');
  assert.equal(resolveCampusForFaculty('大阪大学', '外国語学部', undefined, '2回生'), '箕面');
  assert.equal(resolveCampusForFaculty('大阪大学', '医学部', undefined, '1回生'), '豊中');
  assert.equal(resolveCampusForFaculty('大阪大学', '医学部', undefined, '2回生'), '吹田');
  assert.equal(resolveCampusForFaculty('北海道大学', '水産学部', undefined, '2年生'), '札幌');
  assert.equal(resolveCampusForFaculty('北海道大学', '水産学部', undefined, '3年生'), '函館');
  assert.equal(resolveCampusForFaculty('東北大学', '工学部', undefined, '1年生'), '川内');
  assert.equal(resolveCampusForFaculty('東北大学', '工学部', undefined, '3年生'), '青葉山');
  assert.equal(resolveCampusForFaculty('千葉大学', '園芸学部', undefined, '1年生'), '西千葉');
  assert.equal(resolveCampusForFaculty('千葉大学', '園芸学部', undefined, '2年生'), '松戸');
  assert.equal(resolveCampusForFaculty('芝浦工業大学', '工学部', undefined, '2年生'), '大宮');
  assert.equal(resolveCampusForFaculty('芝浦工業大学', '工学部', undefined, '3年生'), '豊洲');
  assert.equal(resolveCampusForFaculty('千葉工業大学', '工学部', undefined, '1年生'), '新習志野');
  assert.equal(resolveCampusForFaculty('千葉工業大学', '工学部', undefined, '3年生'), '津田沼');
  assert.equal(resolveCampusForFaculty('龍谷大学', '文学部', undefined, '2回生'), '深草');
  assert.equal(resolveCampusForFaculty('龍谷大学', '文学部', undefined, '3回生'), '大宮');
  assert.equal(resolveCampusForFaculty('信州大学', '工学部', undefined, '1年生'), '松本');
  assert.equal(resolveCampusForFaculty('信州大学', '工学部', undefined, '2年生'), '長野（工学・教育）');
  assert.equal(resolveCampusForFaculty('九州大学', '医学部', undefined, '1年生'), '伊都');
  assert.equal(resolveCampusForFaculty('九州大学', '医学部', undefined, '2年生'), '病院');
  assert.equal(resolveCampusForFaculty('岡山大学', '薬学部', undefined, '2年生'), '津島');
  assert.equal(resolveCampusForFaculty('岡山大学', '医学部', undefined, '1年生'), '津島');
  assert.equal(resolveCampusForFaculty('岡山大学', '医学部', undefined, '2年生'), '鹿田');
  assert.equal(resolveCampusForFaculty('東京都立大学', 'システムデザイン学部', undefined, '2年生'), '南大沢');
  assert.equal(resolveCampusForFaculty('東京都立大学', 'システムデザイン学部', undefined, '3年生'), '日野');
  assert.equal(resolveCampusForFaculty('東京都立大学', '健康福祉学部', undefined, '1年生'), '南大沢');
  assert.equal(resolveCampusForFaculty('東京都立大学', '健康福祉学部', undefined, '2年生'), '荒川');

  // Popular comment algorithm: 1-vote comment must NOT qualify easily
  const lowPost = {
    likes: 2,
    views: 40,
    comments: [
      { id: 'c1', author: '匿名1', text: '参考になります', time: '1分前', upvotes: 1, downvotes: 0 },
      { id: 'c2', author: '匿名2', text: '了解です', time: '1分前', upvotes: 2, downvotes: 0 },
    ],
  };
  assert.equal(selectPopularComments(lowPost).length, 0);

  // High-engagement post scales up threshold and filters out divisive comments
  const bigPost = {
    likes: 40,
    views: 550,
    comments: Array.from({ length: 12 }, (_, i) => ({
      id: `c_${i}`,
      author: `匿名${i + 1}`,
      text: `講義の詳細アドバイス ${i}`,
      time: '10分前',
      upvotes: i === 0 ? 15 : i === 1 ? 10 : 2,
      downvotes: i === 1 ? 9 : 0, // c_1 has 10/19 ~ 52% ratio (< 0.65)
    })),
  };
  const thr = getPopularCommentThreshold(bigPost);
  assert.ok(thr.minNetVotes >= 10, 'Threshold must scale up with views/comments');
  const winners = selectPopularComments(bigPost);
  assert.equal(winners.length, 1);
  assert.equal(winners[0].id, 'c_0');

  // Multi-trouble transit notices + favorite prioritization + normal-operation suppression + single-campus-only 3-station/line cap fallback
  const fbOic = buildUniversityFallbackNotices('立命館大学', [], { faculty: '情報理工学部' });
  const transitFb = fbOic.find((n) => n.category === 'transit');
  assert.ok(
    transitFb &&
      transitFb.title === '主要駅・路線の運行情報をリアルタイムでお知らせします' &&
      !transitFb.tag.includes('平常') &&
      transitFb.detail.includes('OIC') &&
      !transitFb.detail.includes('BKC') &&
      !transitFb.detail.includes('衣笠')
  );
  const fbKinugasa = buildUniversityFallbackNotices('立命館大学', [], { faculty: '法学部' }).find((n) => n.category === 'transit');
  assert.ok(fbKinugasa && fbKinugasa.detail.includes('他4駅') && fbKinugasa.detail.includes('他3路線'));

  const multiTransit = composeEffectiveNotices({
    uni: '立命館大学',
    faculty: '情報理工学部',
    favoriteLines: ['阪急京都線'],
    liveTransitNotices: [
      {
        id: 't_normal',
        important: false,
        category: 'transit',
        tag: '交通情報',
        title: '京阪本線：平常運転',
        time: '08:15更新',
        detail: '現在、平常通り運転しています。',
        publishedAtIso: new Date().toISOString(),
      },
      {
        id: 't1',
        important: true,
        category: 'transit',
        tag: '重要 · 交通',
        title: 'JR琵琶湖線：列車遅延',
        time: '08:15更新',
        detail: '遅れ',
        publishedAtIso: new Date().toISOString(),
      },
      {
        id: 't2',
        important: true,
        category: 'transit',
        tag: '重要 · 交通',
        title: '阪急京都線：運転見合わせ',
        time: '08:15更新',
        detail: '運転見合わせ',
        publishedAtIso: new Date().toISOString(),
      },
    ],
    remoteNotices: [],
    cancelNotices: [],
    enrolledCourses: [],
  });
  const transitItems = multiTransit.filter((n) => n.category === 'transit');
  assert.equal(transitItems.length, 2, 'Normal operations must be omitted while both disrupted lines appear');
  assert.ok(transitItems[0].title.includes('阪急京都線') && transitItems[0].tag.includes('★'));

  const normalOnly = composeEffectiveNotices({
    uni: '立命館大学',
    faculty: '情報理工学部',
    liveTransitNotices: [
      {
        id: 't_normal_only',
        important: false,
        category: 'transit',
        tag: '交通情報',
        title: '京阪本線：平常運転',
        time: '08:15更新',
        detail: '平常運転',
        publishedAtIso: new Date().toISOString(),
      },
    ],
    remoteNotices: [],
    cancelNotices: [],
    enrolledCourses: [],
  });
  const normalFallback = normalOnly.filter((n) => n.category === 'transit');
  assert.equal(normalFallback.length, 1);
  assert.equal(normalFallback[0].title, '主要駅・路線の運行情報をリアルタイムでお知らせします');
  assert.equal(normalFallback[0].tag.includes('平常'), false);

  // Static UI & Group contracts
  const msgListSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesInboxList.tsx'), 'utf8');
  assert.ok(msgListSrc.includes('bg-[var(--kn-brand)]') && msgListSrc.includes('aria-label="未読"'), 'Unread status uses the current compact brand marker');
  const homeSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(homeSrcParent, /<BoardOverlays\b/);
  const homeSrc = homeSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8')
    + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardNoticePanes.tsx'), 'utf8');
  assert.ok(homeSrc.includes('crayon-yellow-badge') && homeSrc.includes('name="train"'), 'Board/popular badges must use pastel yellow crayon and train icon');
  assert.equal(homeSrc.includes('bg-[#FEFCE8]/55'), false, 'Pale yellow popular comment box must be removed');
  assert.equal(homeSrc.includes('bg-[#DBEAFE]/80'), false, 'Pinned popular comment container must match normal comments');
  const mapSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/MapChapterView.tsx'), 'utf8');
  assert.ok(mapSrc.includes('cInfoStations.slice(0, 3)') && mapSrc.includes('komanavi-marquee-loop') && mapSrc.includes('komanavi-marquee-mask'), 'Map bar must cap to 3 stations + seamless marquee');
  const grpSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8') + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/koma/campusGroupCreationHandlers.ts'), 'utf8');
  assert.equal(grpSrc.includes('GROUP_CATEGORY_ICON'), false, 'Category SVG icons must be removed');
  assert.equal(grpSrc.includes('常設グループ'), false, '常設グループ labels must be simplified to グループ');
  assert.ok(grpSrc.includes('グループの代表画像を設定してください'), 'Group cover image must be required');
});

test('10. Academic notice keyword filter, Realtime subscription, foreground push banner, and sync-cancel-notices coverage', async () => {
  const { isImportantAcademicNotice } = await import('../../hooks/useLiveNoticeAlerts.ts');
  const { computeNoticeNotificationId, notifyAcademicOrCourseNotice } = await import('../taskNotifications.ts');

  assert.equal(isImportantAcademicNotice('【重要】春学期履修登録期間のお知らせ'), true);
  assert.equal(isImportantAcademicNotice('台風接近に伴う全学休講措置について'), true);
  assert.equal(isImportantAcademicNotice('奨学金・授業料免除申請の締切案内'), true);
  assert.equal(isImportantAcademicNotice('図書館展示コーナーのご紹介'), false);

  const idA = computeNoticeNotificationId('academic_notice_123');
  const idB = computeNoticeNotificationId('academic_notice_456');
  assert.ok(idA >= 20_000 && idA < 49_000);
  assert.ok(idB >= 20_000 && idB < 49_000);
  assert.notEqual(idA, idB);

  const deliveredNonNative = await notifyAcademicOrCourseNotice({
    sourceRef: 'academic_notice_123',
    title: '【重要・大学お知らせ】履修登録締切',
    body: '本日17時まで',
    kind: 'academic_notice',
    targetTab: 0,
  });
  assert.equal(deliveredNonNative, false);

  const alertsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useLiveNoticeAlerts.ts'), 'utf8');
  assert.ok(alertsSrc.includes("row.notice_type === 'academic'"));
  assert.ok(alertsSrc.includes('notifyAcademicOrCourseNotice'));
  assert.ok(alertsSrc.includes('onUniversityNoticeInserted'));

  const uniServiceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/universityNoticeService.ts'), 'utf8');
  assert.ok(uniServiceSrc.includes("table: 'university_notices'"));
  assert.ok(uniServiceSrc.includes('isRealtimeInsert: true'));

  const pushSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/liveLocationAndPush.ts'), 'utf8');
  assert.ok(pushSrc.includes('pushNotificationReceived'));
  assert.ok(pushSrc.includes('LocalNotifications.schedule'));
  assert.ok(pushSrc.includes('resolveNativePushPermissionGranted'));

  const syncFnSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/sync-cancel-notices/index.ts'), 'utf8');
  assert.ok(syncFnSrc.includes('isAcademicNoticePushWorthy'), 'sync-cancel-notices must use shared isAcademicNoticePushWorthy filter');
  const sharedFilterSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/_shared/academicNoticeFilter.ts'),
    'utf8'
  );
  assert.ok(sharedFilterSrc.includes('履修') && sharedFilterSrc.includes('奨学金') && sharedFilterSrc.includes('成績'));

  const sendPushSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/send-push-notification/index.ts'),
    'utf8'
  );
  assert.ok(sendPushSrc.includes('academic_notice_enabled'), 'send-push-notification must gate on academic_notice_enabled');
});

test('11. PR/research/event notices are excluded from push, unified switch & relative dates work across seed and UI', async () => {
  const { isAcademicNoticePushWorthy } = await import('../academicNoticeFilter.ts');
  const { formatNoticeRelativeDate } = await import('../noticeDate.ts');
  const { getInitialDemoNotices, getInitialDemoNotifications } = await import('../../data/seed.ts');

  // Student-academic-impact notices MUST qualify for push/banner
  for (const title of [
    '【休講】憲法Ⅰ（火2）休講のお知らせ',
    'データサイエンス入門 補講および教室変更について',
    '【重要】春学期 履修登録の確認・修正期間について',
    '秋学期 定期試験・追試験の時間割公開',
    '2026年度 春学期 成績発表とGPA確認',
    '日本学生支援機構 奨学金・授業料免除の申請案内',
    '暴風警報・台風接近に伴う全学休校措置について',
  ]) {
    assert.equal(isAcademicNoticePushWorthy(title), true, `Academic notice must qualify for push: ${title}`);
  }

  // PR, research highlights, and general campus events MUST be excluded from push (stay in-app only)
  for (const title of [
    '〇〇教授の研究成果が国際学術誌に掲載されました',
    '第15回国際シンポジウム・公開講演会開催のお知らせ',
    'オープンキャンパス2026・進学説明会の参加者募集',
    '図書館ギャラリー企画展「古典籍の世界」展示案内',
    '体育会ラグビー部 優勝祝賀会と広報誌最新号公開',
    '創立100周年記念事業クラウドファンディング開始',
    '公開授業・研究発表イベント開催のご案内',
  ]) {
    assert.equal(isAcademicNoticePushWorthy(title), false, `PR/research/event notice must NOT trigger push: ${title}`);
  }

  // Real-time relative timestamp formatting (<1m たった今, 1m..59m N分前, 1h..23h N時間前, 24h+ 昨日 / 12月6日)
  const localNow = new Date(2026, 11, 8, 20, 6, 0); // 2026-12-08 20:06 local
  const thirtySecsAgo = new Date(localNow.getTime() - 30_000);
  const sevenMinsAgo = new Date(localNow.getTime() - 7 * 60_000);
  const sameDayEarly = new Date(2026, 11, 8, 0, 10, 0); // 19h 56m ago -> 19時間前
  const yesterdayLate = new Date(2026, 11, 7, 23, 55, 0); // 20h 11m ago -> 20時間前
  const yesterdayMid = new Date(2026, 11, 7, 10, 0, 0); // 34h ago -> 昨日
  const twoDaysAgo = new Date(2026, 11, 6, 14, 0, 0); // 3rd day -> 12月6日
  const threeDaysAgo = new Date(2026, 11, 5, 9, 0, 0); // 12月5日
  const prevYearDay = new Date(2025, 11, 20, 12, 0, 0);

  assert.equal(formatNoticeRelativeDate(thirtySecsAgo, { now: localNow }), 'たった今');
  assert.equal(formatNoticeRelativeDate(sevenMinsAgo, { now: localNow }), '7分前');
  assert.equal(formatNoticeRelativeDate(sameDayEarly, { now: localNow }), '19時間前');
  assert.equal(formatNoticeRelativeDate(yesterdayLate, { now: localNow }), '20時間前');
  assert.equal(formatNoticeRelativeDate(yesterdayMid, { now: localNow }), '昨日');
  assert.equal(formatNoticeRelativeDate(twoDaysAgo, { now: localNow }), '12月6日');
  assert.equal(formatNoticeRelativeDate(threeDaysAgo, { now: localNow }), '12月5日');
  assert.equal(formatNoticeRelativeDate(prevYearDay, { now: localNow }), '2025/12/20');
  assert.equal(formatNoticeRelativeDate('2026-12-08', { now: localNow }), '今日');
  assert.equal(formatNoticeRelativeDate('2026-12-07', { now: localNow }), '昨日');
  assert.equal(formatNoticeRelativeDate('2026-12-06', { now: localNow }), '12月6日');
  assert.equal(formatNoticeRelativeDate(twoDaysAgo, { now: localNow, formatStyle: 'slash' }), '2026/12/06');

  // QA seed notices & notifications verify real-time / yesterday / 3rd-day branching
  const demoNotices = getInitialDemoNotices(localNow.getTime());
  assert.ok(demoNotices.some((n) => n.time === 'たった今'));
  assert.ok(demoNotices.some((n) => n.time === '昨日'));
  assert.ok(demoNotices.some((n) => n.time === '12月6日'));

  const demoNotifs = getInitialDemoNotifications(true, localNow.getTime());
  assert.ok(demoNotifs.some((n) => n.time === 'たった今'));
  assert.ok(demoNotifs.some((n) => n.time === '昨日'));
  assert.ok(demoNotifs.some((n) => n.time === '12月6日'));

  // All interactive notice/notification/message/feed surfaces subscribe to live clock ticks
  for (const relPath of [
    'src/components/NotificationInboxModal.tsx',
    'src/components/HomeBoardChapter.tsx',
    'src/components/MessagesChapter.tsx',
    'src/components/koma/KomaInboxModal.tsx',
    'src/components/koma/CampusInstagramFeed.tsx',
    'src/components/RichChatThreadViewContent.tsx',
    'src/components/koma/CampusGroupsAndOpenChat.tsx',
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
    assert.ok(src.includes('useChatClockTick'), `${relPath} must use live useChatClockTick updates`);
  }

  // Unified MyPage switch present once without fragmented sub-toggles
  const myPageSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageOverlay.tsx'), 'utf8');
  assert.ok(myPageSrc.includes('大学からのお知らせ'), 'MyPageOverlay must provide single unified academic notice switch');
  assert.ok(myPageSrc.includes('onToggleAcademicNoticePush'));
});

test('12. official academic chat filters PR, summarizes notices once, and collapses URL/title duplicates', async () => {
  const { isAcademicNoticeChannelRelevant } = await import('../academicNoticeFilter.ts');
  for (const title of [
    '春学期 履修登録の確認・修正期間について',
    '憲法I 休講のお知らせ',
    '秋学期 定期試験と追試日程について',
    '成績発表とGPA確認方法のお知らせ',
    '暴風警報に伴う全学休校',
    '感染症拡大に伴うオンライン授業への変更',
  ]) {
    assert.equal(isAcademicNoticeChannelRelevant(title), true, `${title} should appear in the registrar channel`);
  }
  for (const title of [
    '公開講座・講演会開催のお知らせ',
    '大学祭イベント参加者募集',
    '研究成果が国際学術誌に掲載されました',
    '教員の受賞について',
  ]) {
    assert.equal(isAcademicNoticeChannelRelevant(title), false, `${title} must stay out of the registrar channel`);
  }

  const byUrl = mergeOfficialNoticeMessages(
    [formatUniversityNoticeToMessage({
      id: 'article-1', university_id: 'ritsumei',
      title: '春学期 履修登録の確認・修正期間について',
      body: 'Web履修システムで登録内容を確認してください。修正期間は4月10日までです。',
      source_url: 'https://university.example/academic/registration',
    })],
    [formatNoticeRowToMessage({
      id: 'cancel-1', university_id: 'ritsumei', course_title: '春学期 履修登録の確認・修正期間について',
      notice_type: 'academic', target_date: '', period: 0,
      detail: '登録期間の案内です。 https://university.example/academic/registration',
      source_url: 'https://university.example/academic/registration',
    })]
  );
  assert.equal(byUrl.length, 1, 'same source URL must result in one bubble');
  assert.match(byUrl[0].text, /^【学事・教務通知】/);
  assert.equal(byUrl[0].text.split('\n').length, 4, 'title, two summary lines, and source URL');

  const byTitle = normalizeOfficialNoticeMessages([
    formatUniversityNoticeToMessage({
      id: 'title-a', university_id: 'ritsumei', title: '春学期 履修登録期間のお知らせ',
      body: '履修登録は4月1日から開始します。', source_url: 'https://university.example/a',
    }),
    formatUniversityNoticeToMessage({
      id: 'title-b', university_id: 'ritsumei', title: '春学期 履修登録期間のお知らせ',
      body: '履修登録は4月1日から開始します。', source_url: 'https://university.example/b',
    }),
    formatUniversityNoticeToMessage({
      id: 'pr-1', university_id: 'ritsumei', title: '公開講座開催のお知らせ',
      body: '公開講座の申し込みを受け付けます。', source_url: 'https://university.example/pr',
    }),
  ]);
  assert.equal(byTitle.length, 1, 'same normalized title must be collapsed and PR must be removed');
  assert.doesNotMatch(byTitle[0].text, /大学公式通知|学事・教務通知】.*\n【/);
});

test('12. Official academic notice DM messages carry bubble createdAtIso/HH:mm and filter pre-install notices in release', async () => {
  const {
    APP_INSTALL_ANCHOR_STORAGE_KEY,
    ensureMandatoryUniversityNoticeThread,
    formatNoticeRowToMessage,
    getOrInitAppInstallAnchorIso,
    isNoticeAtOrAfterAnchor,
    setAppInstallAnchorIso,
  } = await import('../universityNoticeService.ts');

  const nowMs = new Date(2026, 11, 8, 15, 30, 0).getTime();
  const anchorIso = new Date(2026, 11, 8, 12, 0, 0).toISOString();

  // Before vs after install/signup anchor
  assert.equal(isNoticeAtOrAfterAnchor(new Date(2026, 11, 8, 11, 59, 59).toISOString(), anchorIso), false);
  assert.equal(isNoticeAtOrAfterAnchor(anchorIso, anchorIso), true);
  assert.equal(isNoticeAtOrAfterAnchor(new Date(2026, 11, 8, 14, 5, 0).toISOString(), anchorIso), true);
  assert.equal(isNoticeAtOrAfterAnchor(null, anchorIso), false);

  // Storage helper persists first-install anchor cleanly
  const store = new Map();
  const mockStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  const firstAnchor = getOrInitAppInstallAnchorIso(mockStorage, nowMs);
  assert.equal(firstAnchor, new Date(nowMs).toISOString());
  assert.equal(store.get(APP_INSTALL_ANCHOR_STORAGE_KEY), firstAnchor);
  assert.equal(getOrInitAppInstallAnchorIso(mockStorage, nowMs + 60_000), firstAnchor);
  const updated = setAppInstallAnchorIso(anchorIso, mockStorage);
  assert.equal(updated, anchorIso);
  assert.equal(getOrInitAppInstallAnchorIso(mockStorage, nowMs + 60_000), anchorIso);

  // formatNoticeRowToMessage sets createdAtIso & real-time bubble labels (<1m たった今, 1m..59m N分前, 1h..23h N時間前, >=24h HH:mm)
  const oldMsg = formatNoticeRowToMessage(
    {
      id: 'n_old',
      university_id: 'ritsumei',
      course_title: '2026年度 春学期 履修登録案内',
      notice_type: 'academic',
      target_date: '2026-12-08',
      period: 0,
      detail: '詳細',
      source_url: 'https://www.ritsumei.ac.jp/',
      created_at: new Date(2026, 11, 8, 14, 5, 0).toISOString(),
    },
    { now: nowMs }
  );
  assert.equal(oldMsg.createdAtIso, new Date(2026, 11, 8, 14, 5, 0).toISOString());
  assert.equal(oldMsg.time, '1時間前');

  const dayOldMsg = formatNoticeRowToMessage(
    {
      id: 'n_day_old',
      university_id: 'ritsumei',
      course_title: '昨日の通知',
      notice_type: 'academic',
      target_date: '2026-12-07',
      period: 0,
      detail: '詳細',
      source_url: null,
      created_at: new Date(2026, 11, 7, 14, 5, 0).toISOString(),
    },
    { now: nowMs }
  );
  assert.equal(dayOldMsg.time, '14:05');

  const justNowMsg = formatNoticeRowToMessage(
    {
      id: 'n_just_now',
      university_id: 'ritsumei',
      course_title: '直前通知',
      notice_type: 'cancelled',
      target_date: '2026-12-08',
      period: 2,
      detail: '',
      source_url: null,
      created_at: new Date(nowMs - 20_000).toISOString(),
    },
    { now: nowMs }
  );
  assert.equal(justNowMsg.time, 'たった今');

  const recentMsg = formatNoticeRowToMessage(
    {
      id: 'n_recent',
      university_id: 'ritsumei',
      course_title: '休講通知',
      notice_type: 'cancelled',
      target_date: '2026-12-08',
      period: 2,
      detail: '',
      source_url: null,
      created_at: new Date(nowMs - 5 * 60_000).toISOString(),
    },
    { now: nowMs }
  );
  assert.equal(recentMsg.time, '5分前');

  const ensured = ensureMandatoryUniversityNoticeThread([], '立命館大学', false, { installAnchorIso: anchorIso });
  const dm5Init = ensured.find((t) => t.id === 'dm5')?.messages[0];
  assert.equal(dm5Init?.createdAtIso, anchorIso);

  const uniServiceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/universityNoticeService.ts'), 'utf8');
  assert.ok(uniServiceSrc.includes('isNoticeAtOrAfterAnchor(r.created_at, params.sinceIso)'));
  const alertsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useLiveNoticeAlerts.ts'), 'utf8');
  assert.ok(alertsSrc.includes('sinceIso: installAnchorIso'));
  assert.ok(alertsSrc.includes('!isNoticeAtOrAfterAnchor(row.created_at || row.target_date, installAnchorIso)'));
  assert.ok(alertsSrc.includes('!isNoticeAtOrAfterAnchor(n.publishedAtIso, installAnchorIso)'));
});

test('13. Schedule notice reflection excludes 【自動購読】 banners, parses room/makeup/cancel, and matches across plans', async () => {
  const {
    isActionableScheduleNoticeMessage,
    parseScheduleNotice,
    findScheduleNoticeMatchAcrossPlans,
    buildScheduleNoticeCoursePatch,
  } = await import('../scheduleNoticeParser.ts');

  assert.equal(
    isActionableScheduleNoticeMessage({
      id: 'uni_notice_init_ritsumei',
      from: 'them',
      text: '【自動購読】立命館大学の休講・補講・履修日程などの公開学事情報を自動でお届けします。',
    }),
    false,
    'System subscription intro banner must NEVER render 時間割に反映'
  );
  assert.equal(
    isActionableScheduleNoticeMessage({
      id: 'uni_official_upgrade_1',
      from: 'them',
      text: '【公式移行完了】公式認証アカウントによる直接配信に切り替わりました。休講情報も配信されます。',
    }),
    false
  );
  assert.equal(
    isActionableScheduleNoticeMessage({
      id: 'uni_notice_real_1',
      from: 'them',
      text: '【休講連絡】火曜2限「憲法Ⅰ」は休講です\nhttps://www.ritsumei.ac.jp/news/1',
    }),
    true
  );

  const parsedCancel = parseScheduleNotice('【休講連絡】火曜2限「憲法Ⅰ」は休講です\nhttps://www.ritsumei.ac.jp/news/1');
  assert.equal(parsedCancel.action, 'cancelled');
  assert.equal(parsedCancel.day, 1);
  assert.equal(parsedCancel.period, 2);
  assert.equal(parsedCancel.suggestedCourseName, '憲法I');

  const parsedRoom = parseScheduleNotice('【教室変更】法学概論 存心館301→末川記念会館202\nhttps://www.ritsumei.ac.jp/news/2');
  assert.equal(parsedRoom.action, 'room_change');
  assert.equal(parsedRoom.extractedRoom, '末川記念会館202');

  const samplePlans = {
    A: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        day: 1,
        period: 2,
        name: '憲法Ⅰ',
        room: '1号館101',
        prof: '佐藤',
        credits: 2,
        colorIdx: 0,
        grade: 'A',
        absences: 0,
        examInfo: '',
        reviews: [],
      },
    ],
    B: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        day: 3,
        period: 4,
        name: '法学概論',
        room: '存心館301',
        prof: '田中',
        credits: 2,
        colorIdx: 1,
        grade: 'A',
        absences: 0,
        examInfo: '',
        reviews: [],
      },
    ],
    C: [],
  };

  const matchPlanB = findScheduleNoticeMatchAcrossPlans(
    samplePlans,
    'A',
    '【教室変更】法学概論 存心館301→末川記念会館202'
  );
  assert.equal(matchPlanB?.planCode, 'B');
  assert.equal(matchPlanB?.course.id, '22222222-2222-4222-8222-222222222222');

  const roomPatch = buildScheduleNoticeCoursePatch({
    course: samplePlans.B[0],
    action: 'room_change',
    roomInput: parsedRoom.extractedRoom ?? '',
  });
  assert.equal(roomPatch.room, '末川記念会館202');

  const makeupPatch = buildScheduleNoticeCoursePatch({
    course: samplePlans.A[0],
    action: 'makeup',
    roomInput: '以学館201',
  });
  assert.equal(makeupPatch.status, 'makeup');
  assert.equal(makeupPatch.room, '以学館201');

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const timetableActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useTimetableActions.ts'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'), 'utf8');
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  assert.ok(overlaysSrc.includes('<ScheduleNoticeApplyModal'));
  assert.ok(pageSrc.includes('handleApplyScheduleNoticePayload'));
  assert.ok(timetableActionsSrc.includes('addRemoteTimetableCourse(remotePlanId, updatedCourse)'));
  const ttParent = fs.readFileSync(path.join(repoRoot, 'src/components/TimetableChapter.tsx'), 'utf8');
  const ttLayout = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableChapterLayout.tsx'), 'utf8');
  const ttGrid = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableMainGrid.tsx'), 'utf8');
  const ttOverlays = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableOverlays.tsx'), 'utf8');
  const courseDetail = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/CourseDetailOverlay.tsx'), 'utf8');
  assert.match(ttLayout, /<TimetableOverlays\b/);
  assert.match(ttLayout, /<TimetableMainGrid\b/);
  assert.match(ttOverlays, /<CourseDetailOverlay\b/);
  const ttSrc = `${ttParent}\n${ttLayout}\n${ttGrid}\n${ttOverlays}\n${courseDetail}`;
  assert.ok(ttSrc.includes("c.status === 'makeup'") && ttSrc.includes('補講'));
});

test('14. Home horizontal summary cards format 交通フォロー & 履修中 without awkward wraps or ellipses on 360px', () => {
  const transitWithFav = buildUniversityFallbackNotices('立命館大学', [], {
    faculty: '法学部',
    favoriteStations: ['西院駅'],
  }).find((n) => n.category === 'transit');
  assert.ok(transitWithFav);
  const transitCard = formatHomeNoticeSummaryCard(transitWithFav, transitWithFav.time);
  assert.equal(transitCard.tag, '★ 交通フォロー');
  assert.equal(transitCard.headerRight, '西院駅');
  assert.deepEqual(transitCard.titleLines, ['主要駅・路線の運行情報', 'リアルタイムでお知らせ']);
  assert.deepEqual(transitCard.subtitleLines, ['衣笠キャンパス最寄り駅 (西院駅)']);

  const enrolledCourseNotices = buildUniversityFallbackNotices(
    '立命館大学',
    Array.from({ length: 10 }, (_, idx) => ({
      id: `c_${idx}`,
      day: idx % 5,
      period: 1,
      name: `科目${idx + 1}`,
      room: '101',
      prof: '担当',
      credits: 2,
      colorIdx: 0,
      grade: 'A',
      absences: 0,
      examInfo: '',
      reviews: [],
    }))
  );
  const courseSummaryNotice = enrolledCourseNotices.find((n) => n.id.startsWith('fallback_course_summary_'));
  assert.ok(courseSummaryNotice);
  const courseCard = formatHomeNoticeSummaryCard(courseSummaryNotice, courseSummaryNotice.time);
  assert.equal(courseCard.tag, '履修中');
  assert.equal(courseCard.headerRight, '10科目');
  assert.deepEqual(courseCard.titleLines, ['登録中の時間割']);
  assert.deepEqual(courseCard.subtitleLines, ['履修科目の講義・教室情報', '時間割を確認する']);

  const homeSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(homeSrcParent, /<BoardOverlays\b/);
  const homeSrc = homeSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeNoticeStrip.tsx'), 'utf8')
    + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8');
  assert.ok(homeSrc.includes('w-[272px] sm:w-[300px]'));
  assert.ok(homeSrc.includes('formatHomeNoticeSummaryCard'));
  assert.ok(homeSrc.includes('resolveNoticeCardLineBudget'));

  assert.deepEqual(resolveNoticeCardLineBudget(transitCard, 'strip'), { titleMaxLines: 2, bodyMaxLines: 1 });
  assert.deepEqual(resolveNoticeCardLineBudget(courseCard, 'strip'), { titleMaxLines: 1, bodyMaxLines: 2 });
  const shortTitleBudget = resolveNoticeCardLineBudget({ isSummaryLayout: false, titleLines: ['東大生協食堂'] }, 'strip');
  assert.deepEqual(shortTitleBudget, { titleMaxLines: 1, bodyMaxLines: 2 });
  const longTitleBudget = resolveNoticeCardLineBudget(
    { isSummaryLayout: false, titleLines: ['暴風警報発表に伴う本日全学休講および補講措置のお知らせ'] },
    'strip'
  );
  assert.deepEqual(longTitleBudget, { titleMaxLines: 2, bodyMaxLines: 1 });
});

test('15. Campus convenience notices (cafeteria, academic calendar, shuttle, library) cover 55 unis, expire cleanly, and stay out of push/DM5 spam', () => {
  for (const uni of UNIVERSITIES) {
    const src = getCampusConvenienceSource(uni.id);
    assert.equal(src.universityId, uni.id);
    assert.ok(src.cafeteriaUrl.startsWith('https://'));
    assert.ok(src.calendarUrl.startsWith('https://'));
    assert.ok(src.shuttleUrl.startsWith('https://'));
  }

  // Routine cafeteria/calendar/library/shuttle notices must NOT trigger push or spam dm5
  assert.equal(isAcademicNoticePushWorthy('【学食】立命館生協ユニオンカフェテリア', '定期試験応援フェア ¥385'), false);
  assert.equal(isAcademicNoticeChannelRelevant('【学食】立命館生協ユニオンカフェテリア', '定期試験応援フェア ¥385'), false);
  assert.equal(isAcademicNoticePushWorthy('【学年暦】立命館 学事スケジュール・日程案内', '4月 授業開始・定期試験日程'), false);
  assert.equal(isAcademicNoticeChannelRelevant('【学年暦】立命館 学事スケジュール・日程案内', '4月 授業開始・定期試験日程'), false);
  assert.equal(isAcademicNoticePushWorthy('【シャトルバス】キャンパス間シャトル・アクセスバス（平日ダイヤ）', '衣笠〜BKC運行'), false);
  assert.equal(isAcademicNoticePushWorthy('【図書館】早稲田 図書館 開館案内', '開館 9:00-22:00'), false);
  // Genuine emergency closures/bus suspensions remain pushworthy
  assert.equal(isAcademicNoticePushWorthy('【シャトルバス】全線運休のお知らせ', '台風のため運休'), true);

  // Expiration retention: multi-day expiresAtIso survives midnight; expired items drop; legacy items without expiresAtIso keep JST-day rule
  const nowMs = Date.parse('2026-12-16T10:00:00+09:00');
  const activeCalendar = {
    id: 'live_cal_1',
    important: false,
    tag: '学年暦',
    title: '【学年暦】2026年度 秋学期スケジュール',
    time: '昨日',
    detail: '12/25 冬期休業開始',
    category: 'university',
    campusCode: 'academic_calendar',
    publishedAtIso: '2026-12-15T07:15:00+09:00',
    expiresAtIso: '2026-12-30T23:59:59+09:00',
  };
  const expiredCafeteria = {
    id: 'live_caf_old',
    important: false,
    tag: '学食',
    title: '【学食】昨日のメニュー',
    time: '昨日',
    detail: '昨日のメニュー',
    category: 'university',
    campusCode: 'cafeteria',
    publishedAtIso: '2026-12-15T07:15:00+09:00',
    expiresAtIso: '2026-12-15T23:59:59+09:00',
  };
  assert.equal(isActiveUniversityNotice(activeCalendar, nowMs), true);
  assert.equal(isActiveUniversityNotice(expiredCafeteria, nowMs), false);

  const composed = composeEffectiveNotices({
    uni: '立命館大学',
    remoteNotices: [activeCalendar, expiredCafeteria],
    cancelNotices: [],
    enrolledCourses: [],
    nowMs,
  });
  assert.ok(composed.some((n) => n.id === 'live_cal_1'), 'Non-expired calendar notice must remain visible across days');
  assert.equal(composed.some((n) => n.id === 'live_caf_old'), false, 'Expired cafeteria notice must be hidden');
  assert.ok(composed.some((n) => n.id === 'fallback_cafeteria_ritsumei'), 'Fallback cafeteria card fills missing live cafeteria');
  assert.ok(composed.some((n) => n.id === 'fallback_shuttle_ritsumei'), 'Shuttle card renders for shuttle-equipped universities');
  assert.equal(composed.some((n) => n.id === 'fallback_calendar_ritsumei'), false, 'Live DB calendar notice suppresses fallback calendar');

  const cardDisplay = formatHomeNoticeSummaryCard(
    { ...activeCalendar, ...classifyNoticeKindAndTag(activeCalendar) },
    '昨日'
  );
  assert.equal(cardDisplay.tag, '学年暦');
  assert.deepEqual(cardDisplay.titleLines, ['2026年度 秋学期スケジュール']);

  // Verify fallback builder does not leak into non-shuttle urban campus inappropriately
  const utokyoFallback = buildUniversityConvenienceFallbackNotices('東京大学', nowMs);
  assert.ok(utokyoFallback.some((n) => n.noticeKind === 'cafeteria'));
  assert.ok(utokyoFallback.some((n) => n.noticeKind === 'campus_life' && n.tag === '図書館'));

  // Edge Function, Cron Workflow, SSRF Guard, and Home UI Contracts
  const secSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/_shared/security.ts'), 'utf8');
  assert.ok(secSrc.includes('isSafeCampusConvenienceUrl'));
  const convFn = fs.readFileSync(path.join(repoRoot, 'supabase/functions/sync-campus-convenience/index.ts'), 'utf8');
  assert.ok(convFn.includes('parseWest2CafeteriaHtml'));
  assert.ok(convFn.includes('parseCoMenuHtml'));
  for (const uni of UNIVERSITIES) {
    assert.ok(convFn.includes(`universityId: '${uni.id}'`), `sync-campus-convenience must include ${uni.id}`);
  }
  const convWf = fs.readFileSync(path.join(repoRoot, '.github/workflows/campus_convenience_sync.yml'), 'utf8');
  assert.ok(convWf.includes('sync-campus-convenience'));
  const homeSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(homeSrcParent, /<BoardOverlays\b/);
  const homeSrc = homeSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeNoticeStrip.tsx'), 'utf8')
    + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8');
  assert.ok(homeSrc.includes('HOME_NOTICE_FILTER_TABS') && homeSrc.includes('すべて見る'));
});

test('16. Campus convenience push notifications default ON for all 4 categories and support per-category opt-out end-to-end', () => {
  assert.deepEqual(DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS, {
    cafeteria: true,
    academicCalendar: true,
    shuttle: true,
    campusLife: true,
  });

  // Missing/partial configs keep remaining categories ON by default
  assert.deepEqual(normalizeConveniencePushPrefs(null), DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS);
  assert.deepEqual(normalizeConveniencePushPrefs({ cafeteria: false }), {
    cafeteria: false,
    academicCalendar: true,
    shuttle: true,
    campusLife: true,
  });
  assert.deepEqual(normalizeConveniencePushPrefs({ shuttle: false, campus_life: false }), {
    cafeteria: true,
    academicCalendar: true,
    shuttle: false,
    campusLife: false,
  });

  for (const kind of ['cafeteria_notice', 'calendar_notice', 'shuttle_notice', 'campus_life_notice']) {
    assert.equal(resolveTargetChapterForPush({ kind, type: kind }), 0);
  }

  const migrationSql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261216050000_campus_convenience_push_prefs.sql'),
    'utf8'
  );
  assert.ok(migrationSql.includes('convenience_push_prefs'));
  assert.ok(migrationSql.includes('"cafeteria":true') && migrationSql.includes('"campusLife":true'));

  const dispatchSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/_shared/pushDispatch.ts'), 'utf8');
  assert.ok(dispatchSrc.includes("'cafeteria_notice'") && dispatchSrc.includes("'shuttle_notice'"));

  const sendPushSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/send-push-notification/index.ts'), 'utf8');
  assert.ok(sendPushSrc.includes('convenience_push_prefs'));
  assert.ok(sendPushSrc.includes('isConvenienceCategoryEnabled'));

  const convFnSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/sync-campus-convenience/index.ts'), 'utf8');
  assert.ok(convFnSrc.includes('insertFreshInAppNotificationsAndDispatchPush'));
  assert.ok(convFnSrc.includes('fannedOutNotifications') && convFnSrc.includes('pushNotificationsSent'));

  const pushClientSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/liveLocationAndPush.ts'), 'utf8');
  assert.ok(pushClientSrc.includes('setConveniencePushPreferences'));
  assert.ok(pushClientSrc.includes('isConvenienceNativePushAllowed'));

  const myPageSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageOverlay.tsx'), 'utf8');
  assert.ok(myPageSrc.includes('学食メニュー通知'));
  assert.ok(myPageSrc.includes('学年暦・学事日程通知'));
  assert.ok(myPageSrc.includes('シャトル・連絡バス通知'));
  assert.ok(myPageSrc.includes('図書館・生活案内通知'));
  assert.ok(myPageSrc.includes('onToggleConveniencePushKind'));
});

test('17. University school notices cap at latest 3 while preserving convenience slots and pruning excess DB rows', () => {
  const nowMs = Date.parse('2026-12-16T12:00:00+09:00');
  const composed = composeEffectiveNotices({
    uni: '立命館大学',
    nowMs,
    enrolledCourses: [],
    cancelNotices: [],
    remoteNotices: [
      {
        id: 'uni_1',
        important: false,
        tag: '大学公式',
        title: '最も古い学校お知らせ',
        time: '08:00',
        detail: '1',
        category: 'university',
        publishedAtIso: '2026-12-16T08:00:00+09:00',
      },
      {
        id: 'uni_2',
        important: false,
        tag: '大学公式',
        title: '2番目に古い学校お知らせ',
        time: '09:00',
        detail: '2',
        category: 'university',
        publishedAtIso: '2026-12-16T09:00:00+09:00',
      },
      {
        id: 'uni_3',
        important: false,
        tag: '大学公式',
        title: '最新の学校お知らせA',
        time: '10:00',
        detail: '3',
        category: 'university',
        publishedAtIso: '2026-12-16T10:00:00+09:00',
      },
      {
        id: 'uni_4',
        important: false,
        tag: '大学公式',
        title: '最新の学校お知らせB',
        time: '11:00',
        detail: '4',
        category: 'university',
        publishedAtIso: '2026-12-16T11:00:00+09:00',
      },
      {
        id: 'uni_5',
        important: true,
        tag: '大学公式',
        title: '最新の学校お知らせC',
        time: '11:30',
        detail: '5',
        category: 'university',
        publishedAtIso: '2026-12-16T11:30:00+09:00',
      },
      {
        id: 'caf_1',
        important: false,
        tag: '学食',
        title: '【学食】ユニオンカフェテリア',
        time: '07:15',
        detail: '唐揚げ丼 ¥528',
        category: 'university',
        noticeKind: 'cafeteria',
        campusCode: 'cafeteria',
        publishedAtIso: '2026-12-16T07:15:00+09:00',
        expiresAtIso: '2026-12-16T23:59:59+09:00',
      },
    ],
  });

  const schoolNotices = composed.filter((n) => n.noticeKind === 'university');
  assert.equal(schoolNotices.length, 3);
  assert.deepEqual(
    schoolNotices.map((n) => n.id),
    ['uni_5', 'uni_4', 'uni_3']
  );
  assert.ok(composed.some((n) => n.noticeKind === 'cafeteria' && n.id === 'caf_1'));

  const cancelFnSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/sync-cancel-notices/index.ts'),
    'utf8'
  );
  assert.ok(cancelFnSrc.includes('MAX_SCHOOL_NOTICES_PER_UNI = 3'));
  assert.ok(cancelFnSrc.includes('pruneExcessUniversitySchoolNotices'));
  assert.ok(cancelFnSrc.includes('isConvenienceNoticeRow'));
});
