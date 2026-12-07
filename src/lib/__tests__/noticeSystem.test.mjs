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

const { UNIVERSITIES } = await import('../../data/universities.ts');
const { resolveCampusForFaculty } = await import('../../data/universityFaculties.ts');
const { selectPopularComments, getPopularCommentThreshold } = await import('../../data/constants.ts');
const {
  buildUniversityFallbackNotices,
  composeEffectiveNotices,
  findMatchingEnrolledCourse,
} = await import('../noticeEngine.ts');
const {
  preserveMandatoryOfficialThread,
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
  assert.ok(tokyoNotices.some((n) => n.category === 'transit' && n.title.includes('本郷三丁目駅')));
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
  assert.ok(komanaviSvc.includes("table: 'university_notices'"));
  assert.ok(komanaviSvc.includes('fetchInAppNotifications'));
  assert.ok(komanaviSvc.includes('subscribeInAppNotifications'));
  assert.ok(komanaviSvc.includes('course_status'));

  const pageSrc = fs.readFileSync(path.join(repoRoot, 'src/app/page.tsx'), 'utf8');
  assert.ok(pageSrc.includes('localAlertedRefsRef') && pageSrc.includes('persistedAlertRefsRef'));

  const msgChapter = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8');
  assert.ok(msgChapter.includes('onApplyNoticeToTimetable={'));

  const richChat = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadView.tsx'), 'utf8');
  assert.ok(richChat.includes('時間割に反映'));

  const adminPage = fs.readFileSync(path.join(repoRoot, 'src/app/admin/page.tsx'), 'utf8');
  assert.ok(adminPage.includes("activeTab === 'notices'"));
  assert.ok(adminPage.includes('hasLiveJwt'));
});

test('6. preserveMandatoryOfficialThread preserves dm5 & live uni_notice_* messages while stripping demo messages', () => {
  const previousThreads = INITIAL_DM_THREADS.map((t) =>
    t.id === 'dm5'
      ? {
          ...t,
          messages: [
            ...t.messages,
            { id: 'uni_notice_live_1', from: 'them', text: '【休講連絡】本日の経済学入門は休講です', time: '2026-12-07' },
          ],
        }
      : t
  );
  const filtered = filterOutDemoDmThreads(previousThreads);
  assert.equal(filtered.length, 0, 'raw filterOutDemoDmThreads strips dm5');

  const preserved = preserveMandatoryOfficialThread({
    filteredThreads: filtered,
    previousThreads,
    uni: '立命館大学',
    officialVerified: false,
  });
  const dm5 = preserved.find((t) => t.id === 'dm5');
  assert.ok(dm5, 'dm5 must survive auth boot / demo filtering');
  assert.ok(dm5.messages.some((m) => m.id === 'uni_notice_live_1'), 'live cancel message must be preserved');
  assert.equal(
    dm5.messages.some((m) => m.text.includes('来週火曜2限「憲法Ⅰ」')),
    false,
    'demo seed message must be stripped from dm5 for real users'
  );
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

  // Multi-trouble transit notices + favorite prioritization + single-campus-only 3-station/line cap fallback
  const fbOic = buildUniversityFallbackNotices('立命館大学', [], { faculty: '情報理工学部' });
  const transitFb = fbOic.find((n) => n.category === 'transit');
  assert.ok(transitFb && transitFb.title.includes('OIC') && !transitFb.detail.includes('BKC') && !transitFb.detail.includes('衣笠'));
  const fbKinugasa = buildUniversityFallbackNotices('立命館大学', [], { faculty: '法学部' }).find((n) => n.category === 'transit');
  assert.ok(fbKinugasa && fbKinugasa.detail.includes('他4駅') && fbKinugasa.detail.includes('他3路線'));

  const multiTransit = composeEffectiveNotices({
    uni: '立命館大学',
    faculty: '情報理工学部',
    favoriteLines: ['阪急京都線'],
    liveTransitNotices: [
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
  assert.equal(transitItems.length, 2, 'Both disrupted lines must appear as separate notices');
  assert.ok(transitItems[0].title.includes('阪急京都線') && transitItems[0].tag.includes('★'));

  // Static UI & Group contracts
  const msgSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8');
  assert.ok(msgSrc.includes('note-twinkle-1') && msgSrc.includes('text-[#111111]'), 'Unread sparkle stars must be crisp black');
  const homeSrc = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8');
  assert.ok(homeSrc.includes('crayon-yellow-badge') && homeSrc.includes('name="train"'), 'Board/popular badges must use pastel yellow crayon and train icon');
  assert.equal(homeSrc.includes('bg-[#FEFCE8]/55'), false, 'Pale yellow popular comment box must be removed');
  assert.equal(homeSrc.includes('bg-[#DBEAFE]/80'), false, 'Pinned popular comment container must match normal comments');
  const mapSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8');
  assert.ok(mapSrc.includes('cInfoStations.slice(0, 3)') && mapSrc.includes('komanavi-marquee-loop') && mapSrc.includes('komanavi-marquee-mask'), 'Map bar must cap to 3 stations + seamless marquee');
  const grpSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  assert.equal(grpSrc.includes('GROUP_CATEGORY_ICON'), false, 'Category SVG icons must be removed');
  assert.equal(grpSrc.includes('常設グループ'), false, '常設グループ labels must be simplified to グループ');
  assert.ok(grpSrc.includes('グループの代表画像を設定してください'), 'Group cover image must be required');
});
