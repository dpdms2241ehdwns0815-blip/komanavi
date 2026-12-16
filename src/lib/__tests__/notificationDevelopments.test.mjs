import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

registerHooks({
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
  extractAcademicCalendarDdayAlert,
  isJapaneseHolidayJst,
  shouldDispatchConveniencePush,
} = await import('../../../supabase/functions/_shared/convenienceAlertPolicy.ts');
const serverTransitStations = await import('../../../supabase/functions/_shared/transitStationLines.ts');
const clientTransitStations = await import('../transitStationLines.ts');
const { doesTransitMatchKeywordList } = await import('../transitFollowService.ts');
const {
  buildCancelNoticeSourceRef,
  doesCancelNoticeMatchCourse,
  extractNoticeScheduleHints,
} = await import('../../../supabase/functions/_shared/cancelNoticeMatch.ts');
const { isAcademicNoticePushWorthy: edgeAcademicFilter } = await import(
  '../../../supabase/functions/_shared/academicNoticeFilter.ts'
);
const { isAcademicNoticePushWorthy: clientAcademicFilter } = await import('../academicNoticeFilter.ts');
const {
  formatAcademicPushCopy,
  formatCafeteriaDefaultBody,
  formatTransitPushCopy,
  isRealTransitDisruption,
} = await import('../../../supabase/functions/_shared/pushCopyFormat.ts');
const { resolveHomeNoticeDeepLinkForPush } = await import('../pushNavigation.ts');
const {
  getNextShuttleDeparturesForUniversity,
  getShuttleRoutesForUniversity,
} = await import('../campusShuttleTimetable.ts');
const {
  aggregateLocalCourseCancelSummaries,
  formatCourseReportLabel,
} = await import('../courseCancelReportService.ts');

test('1. Convenience alert policy filters weekends/holidays and triggers D-day academic milestones', () => {
  const jan1Jst = Date.UTC(2026, 0, 1, 0, 0, 0);
  const may5Jst = Date.UTC(2026, 4, 5, 0, 0, 0);
  const dec16WedJst = Date.UTC(2026, 11, 16, 0, 0, 0);
  const dec20SunJst = Date.UTC(2026, 11, 20, 0, 0, 0);

  assert.equal(isJapaneseHolidayJst(jan1Jst), true);
  assert.equal(isJapaneseHolidayJst(may5Jst), true);
  assert.equal(isJapaneseHolidayJst(dec16WedJst), false); // Wednesday

  // Milestone detection on 2026-12-16 JST -> D-0, D-1, D-3, D-7 vs far/past dates
  const hitToday = extractAcademicCalendarDdayAlert(
    ['12/16 履修登録変更最終日', '1/15 試験開始'],
    dec16WedJst
  );
  assert.ok(hitToday);
  assert.equal(hitToday.daysUntil, 0);
  assert.equal(hitToday.eventDateIso, '2026-12-16');

  const hitThree = extractAcademicCalendarDdayAlert(
    ['12月19日 後期レポート締切', '1月10日 冬休み終了'],
    dec16WedJst
  );
  assert.ok(hitThree);
  assert.equal(hitThree.daysUntil, 3);
  assert.equal(hitThree.eventDateIso, '2026-12-19');

  const farOnly = extractAcademicCalendarDdayAlert(['2027年2月2日 春休み開始'], dec16WedJst);
  assert.equal(farOnly, null);

  // Routine cafeteria/shuttle pushes suppressed on Sunday or closure notice; weekday open pushes allowed
  assert.equal(
    shouldDispatchConveniencePush({
      prefixKey: '【学食】',
      title: '本日営業メニュー更新',
      body: '11:00〜14:00 営業',
      isImportant: false,
      nowMs: dec16WedJst,
    }).shouldPush,
    true
  );
  assert.equal(
    shouldDispatchConveniencePush({
      prefixKey: '【学食】',
      title: '学食メニュー案内',
      body: '11:00〜14:00',
      isImportant: false,
      nowMs: dec20SunJst, // Sunday
    }).shouldPush,
    false
  );
  assert.equal(
    shouldDispatchConveniencePush({
      prefixKey: '【学食】',
      title: '年末年始休業のお知らせ',
      body: '本日は臨時休業です',
      isImportant: false,
      nowMs: dec16WedJst,
    }).shouldPush,
    false
  );
  assert.equal(
    shouldDispatchConveniencePush({
      prefixKey: '【学生生活】',
      title: '台風接近に伴う臨時閉館のお知らせ',
      body: '終日閉館となります',
      isImportant: true,
      nowMs: dec16WedJst,
    }).shouldPush,
    true
  );
  assert.equal(
    shouldDispatchConveniencePush({
      prefixKey: '【図書館】',
      title: '図書館 今日の開館時間',
      body: '9:00〜21:00 通常開館',
      isImportant: false,
      nowMs: dec16WedJst,
    }).shouldPush,
    false
  );
});

test('2. Station-to-line expansion matches commuter station favorites against rail disruption bulletins', () => {
  const serverSaiin = serverTransitStations.expandTransitKeywordsWithStations(['西院駅']);
  const clientSaiin = clientTransitStations.expandTransitKeywordsWithStations(['西院駅']);
  assert.deepEqual(clientSaiin, serverSaiin);
  assert.ok(clientSaiin.includes('阪急京都'));
  assert.ok(clientSaiin.includes('嵐電'));

  assert.equal(
    doesTransitMatchKeywordList('阪急京都線', '高槻市駅付近での線路内人立ち入りの影響で遅延', ['西院駅']),
    true
  );
  assert.equal(
    doesTransitMatchKeywordList('JR琵琶湖線', '大津駅での確認のため遅れ', ['南草津駅']),
    true
  );
  assert.equal(
    doesTransitMatchKeywordList('京阪本線', '枚方市での信号確認', ['南草津駅']),
    false
  );

  const wf = fs.readFileSync(path.join(repoRoot, '.github/workflows/transit_notice_sync.yml'), 'utf8');
  assert.ok(wf.includes('30 22,23 * * 5'), 'Saturday morning JST commute crons must exist');
  assert.ok(wf.includes('30 0 * * 6'), 'Saturday 09:30 JST commute cron must exist');
});

test('3. Cancel notice matching validates weekday/period/instructor and guards short course names', () => {
  const hints = extractNoticeScheduleHints('【休講】法学（月曜2限 山田教授）');
  assert.equal(hints.dayOfWeek, 0);
  assert.equal(hints.period, 2);

  // Exact slot & instructor match passes even for 2-char "法学"
  assert.equal(
    doesCancelNoticeMatchCourse('【休講】法学（月曜2限）', '担当：山田太郎', {
      userId: 'u1',
      courseName: '法学',
      dayOfWeek: 0,
      period: 2,
      instructor: '山田 太郎',
    }),
    true
  );

  // Conflicting slot rejects even when course name matches
  assert.equal(
    doesCancelNoticeMatchCourse('【休講】法学（月曜2限）', '担当：山田太郎', {
      userId: 'u2',
      courseName: '法学',
      dayOfWeek: 3,
      period: 4,
      instructor: '佐藤',
    }),
    false
  );

  // Short ambiguous substring inside unrelated compound word ("法学部") does not false-trigger
  assert.equal(
    doesCancelNoticeMatchCourse('法学部オリエンテーション中止・休講連絡', '', {
      userId: 'u3',
      courseName: '法学',
      dayOfWeek: 1,
      period: 1,
    }),
    false
  );

  // Stable source_ref remains identical even if notice title gets enriched later
  const refShort = buildCancelNoticeSourceRef({
    universityId: 'ritsumei',
    targetDate: '2026-12-16',
    link: 'https://www.ritsumei.ac.jp/news/detail/?id=9999',
    feedUrl: 'https://www.ritsumei.ac.jp/news/rss.xml',
    title: '【休講】民法総論…',
  });
  const refFull = buildCancelNoticeSourceRef({
    universityId: 'ritsumei',
    targetDate: '2026-12-16',
    link: 'https://www.ritsumei.ac.jp/news/detail/?id=9999',
    feedUrl: 'https://www.ritsumei.ac.jp/news/rss.xml',
    title: '【休講】民法総論（12月16日 3限 衣笠）',
  });
  assert.equal(refShort, refFull);
});

test('4. Push deep-link resolvers, shuttle live countdown, and peer cancel report aggregation work cleanly', () => {
  const cafTarget = resolveHomeNoticeDeepLinkForPush({
    type: 'cafeteria_notice',
    title: 'BKC生協食堂',
    body: '営業時間目安: 11:00〜14:00',
  });
  assert.equal(cafTarget?.noticeKind, 'cafeteria');

  const shuTarget = resolveHomeNoticeDeepLinkForPush({
    sourceRef: 'conv_shu_ritsumei_2026-12-16',
    title: '立命館シャトル',
    body: '平日ダイヤ運行',
  });
  assert.equal(shuTarget?.noticeKind, 'shuttle');

  const transitTarget = resolveHomeNoticeDeepLinkForPush({
    type: 'transit_notice',
    lineName: '阪急京都線',
    title: '阪急京都線で遅延が発生',
  });
  assert.equal(transitTarget?.category, 'transit');
  assert.equal(transitTarget?.lineName, '阪急京都線');

  // Shuttle live countdown at 2026-12-16 09:00 JST (UTC 00:00)
  const sampleWednesday0900JstMs = Date.UTC(2026, 11, 16, 0, 0, 0);
  const ritsRoutes = getShuttleRoutesForUniversity('立命館大学', '衣笠');
  assert.ok(ritsRoutes.length >= 2);
  const liveStates = getNextShuttleDeparturesForUniversity({
    uniOrId: '立命館大学',
    campusName: 'BKC',
    nowMs: sampleWednesday0900JstMs,
    limit: 3,
  });
  assert.ok(liveStates[0].nextDepartures.length > 0);
  assert.equal(liveStates[0].dayType, 'weekday');
  assert.ok(liveStates[0].nextDepartures[0].waitMinutes >= 0);

  // Crowdsource course cancel report aggregation
  const summary = aggregateLocalCourseCancelSummaries(
    [
      {
        courseTitle: '憲法I',
        dayOfWeek: 0,
        period: 2,
        reportType: 'room_change',
        detail: '以学館2号へ移動',
        targetDate: '2026-12-16',
        createdAtMs: 1000,
      },
      {
        courseTitle: '憲法I',
        dayOfWeek: 0,
        period: 2,
        reportType: 'room_change',
        detail: '',
        targetDate: '2026-12-16',
        createdAtMs: 2000,
      },
    ],
    '2026-12-16'
  );
  assert.equal(summary.length, 1);
  assert.equal(summary[0].reportCount, 2);
  assert.equal(summary[0].latestDetail, '以学館2号へ移動');
  assert.equal(formatCourseReportLabel('room_change'), '教室変更');

  // Static contract check for migrations, push allowlist, and UI wiring
  const sqlMigration = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261216080000_course_cancel_crowd_reports.sql'),
    'utf8'
  );
  assert.ok(sqlMigration.includes('create table if not exists public.course_cancel_reports'));
  assert.ok(sqlMigration.includes('submit_course_cancel_report'));
  assert.ok(sqlMigration.includes('get_course_cancel_crowd_summary'));

  const pushFn = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/send-push-notification/index.ts'),
    'utf8'
  );
  for (const key of ['sourceRef', 'noticeKind', 'courseName', 'lineName']) {
    assert.ok(pushFn.includes(`'${key}'`), `send-push-notification allowlist must include ${key}`);
  }
});

test('5. Push copy formatters polish titles/bodies and filter out administrative/non-disruption noise', () => {
  const wedMs = Date.UTC(2026, 11, 16, 0, 0, 0);

  // Routine static shuttle schedule stays quiet in push; urgent shuttle suspension pushes
  assert.equal(
    shouldDispatchConveniencePush({
      prefixKey: '【シャトルバス】',
      title: '【シャトルバス】衣笠⇔BKC（平日ダイヤ）',
      body: '本日の運行区分目安: 平日ダイヤ',
      isImportant: false,
      nowMs: wedMs,
    }).shouldPush,
    false
  );
  assert.equal(
    shouldDispatchConveniencePush({
      prefixKey: '【シャトルバス】',
      title: '【シャトルバス】衣笠⇔BKC（臨時・運休情報あり）',
      body: '悪天候のため一部便が運休',
      isImportant: true,
      nowMs: wedMs,
    }).shouldPush,
    true
  );

  // Generic low-value cafeteria blurb without menu/hours does not push
  assert.equal(
    shouldDispatchConveniencePush({
      prefixKey: '【学食】',
      title: '【学食】生協食堂',
      body: '生協食堂の営業時間・メニューを確認できます',
      isImportant: false,
      nowMs: wedMs,
    }).shouldPush,
    false
  );

  // Transit disruption filter excludes sightseeing/maintenance announcements while keeping 運転再開
  assert.equal(isRealTransitDisruption('列車情報', '臨時特急列車運転のお知らせ'), false);
  assert.equal(isRealTransitDisruption('その他', 'エレベーター点検工事に伴う一部通路変更'), false);
  assert.equal(isRealTransitDisruption('運転再開', '平常運転に戻りました'), true);
  assert.equal(isRealTransitDisruption('列車遅延', '信号確認の影響で一部列車に遅れ'), true);
  assert.equal(isRealTransitDisruption('運転状況', '人身事故のため一部区間で運転見合わせ'), true);

  // Transit & academic formatting removes boilerplate/brackets/truncated jargon
  const transitCopy = formatTransitPushCopy({
    lineName: '阪急京都線',
    status: '列車遅延',
    detail: '10:35頃、高槻市駅での信号関係点検の影響で、一部列車に遅れが出ています…',
    clock: '10:40',
  });
  assert.equal(transitCopy.title, '🚃 阪急京都線 · 遅延');
  assert.ok(transitCopy.body.includes('信号関係点検の影響で遅延が発生中'));
  assert.ok(transitCopy.body.includes('10:40時点'));

  const acadCopy = formatAcademicPushCopy(
    '【重要】2026年度 秋学期 定期試験時間割の公開について https://example.ac.jp/exam',
    '詳細はポータルへ'
  );
  assert.equal(acadCopy.title, '📝 試験・成績のお知らせ');
  assert.equal(acadCopy.body.includes('【重要】'), false);
  assert.equal(acadCopy.body.includes('https://'), false);

  const cafBody = formatCafeteriaDefaultBody(
    [
      {
        name: 'ユニオンカフェテリア',
        hours: '10:30〜20:30',
        items: [
          { name: '唐揚げ丼', price: '¥480' },
          { name: 'きつねうどん', price: '¥300' },
        ],
      },
      { name: 'OIC Cafeteria', hours: '11:00〜14:30', items: [] },
    ],
    'fallback'
  );
  assert.ok(cafBody.includes('ユニオンカフェテリア（10:30〜20:30）：唐揚げ丼(¥480)・きつねうどん(¥300) ほか1店舗'));

  // Noisy admin/survey/recruiting notices must stay out of pushes on both client & edge
  for (const noisy of [
    '学生生活実態アンケートご協力のお願い',
    '2027年卒向け 採用説明会・インターンシップ募集のお知らせ',
    '卒業アルバム個人写真撮影のご案内',
    'TOEIC公開テスト団体申込のご案内',
  ]) {
    assert.equal(edgeAcademicFilter(noisy), false, `edge filter must reject noise: ${noisy}`);
    assert.equal(clientAcademicFilter(noisy), false, `client filter must reject noise: ${noisy}`);
  }
  assert.equal(edgeAcademicFilter('秋学期 定期試験・追試日程について'), true);
  assert.equal(clientAcademicFilter('秋学期 定期試験・追試日程について'), true);

  // Realtime hook applies same convenience push policy filter
  const hookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useLiveNoticeAlerts.ts'), 'utf8');
  assert.ok(hookSrc.includes('shouldDispatchConveniencePush'));
  assert.ok(hookSrc.includes('isRealTransitDisruption'));
});
