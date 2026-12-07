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

  const transitFn = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/sync-transit-notices/index.ts'),
    'utf8'
  );
  assert.equal(transitFn.includes('中央・総武'), false, 'Yahoo uses 中央総武線 without middle dot');
  assert.ok(transitFn.includes('中央総武線'));
  assert.ok(transitFn.includes('大阪メトロ'));
  assert.ok(transitFn.includes('in_app_notifications'));
  for (const uni of UNIVERSITIES) {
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
