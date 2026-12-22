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
  applyRemoteShuttleOverrides,
  clearRemoteShuttleOverrides,
  formatShuttleCountdown,
  getNextShuttleDeparturesForUniversity,
  getShuttleRoutesForUniversity,
  getShuttleScheduleRevision,
} = await import('../campusShuttleTimetable.ts');
const {
  BUS_NOTIF_ID_MIN,
  BUS_NOTIF_ID_RANGE,
  DAILY_BUS_NOTIF_ID_MIN,
  DAILY_BUS_NOTIF_ID_RANGE,
  computeBusDepartureNotificationId,
  computeBusDepartureTimingJst,
  computeDailyBusFollowNotificationId,
  computeDailyBusTriggerClock,
  computeNextDailyTriggerMsJst,
  formatBusReminderNotificationCopy,
  formatDailyBusFollowNotificationCopy,
} = await import('../busDepartureReminders.ts');
const {
  collectCuratedBusUrls,
  parseKyotoCityBusHyperdiaHtml,
} = await import('../../../scripts/sync-bus-schedules.mjs');
const {
  extractNotifiedRunIds,
  findUnnotifiedFailedRuns,
  formatCrawlFailureAlert,
  sendProtonOrEmailAlert,
  sendTelegramAlert,
} = await import('../../../scripts/notify-crawl-failure.mjs');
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

test('6. All 55 supported universities have real campus shuttle/bus routes and HomeBoard bus shortcut never falls back to rail transit', async () => {
  const { UNIVERSITIES } = await import('../../data/universities.ts');
  assert.equal(UNIVERSITIES.length, 55);

  for (const uni of UNIVERSITIES) {
    const routes = getShuttleRoutesForUniversity(uni.id);
    assert.ok(routes.length >= 1, `${uni.id} (${uni.name}) must have at least 1 curated bus/shuttle route`);
    assert.equal(
      routes[0].id.endsWith('_access_default'),
      false,
      `${uni.id} (${uni.name}) must not fall back to generic _access_default`
    );
    for (const camp of uni.campuses) {
      const sorted = getShuttleRoutesForUniversity(uni.id, camp.name);
      const hasCampusMatch = sorted[0]?.campusTags.some(
        (t) => camp.name.includes(t) || t.includes(camp.name)
      );
      assert.equal(
        hasCampusMatch,
        true,
        `${uni.id}:${camp.name} must match primary route campusTags`
      );
    }
  }

  // Bidirectional returnTrip & arrival clock computation work cleanly
  const sampleWed0800JstMs = Date.UTC(2026, 11, 16, -1, 0, 0); // 2026-12-16 08:00 JST

  // Every bus/shuttle route across all 55 universities must provide outbound & inbound weekday schedules
  for (const uni of UNIVERSITIES) {
    const outboundStates = getNextShuttleDeparturesForUniversity({
      uniOrId: uni.id,
      direction: 'outbound',
      nowMs: sampleWed0800JstMs,
    });
    const inboundStates = getNextShuttleDeparturesForUniversity({
      uniOrId: uni.id,
      direction: 'inbound',
      nowMs: sampleWed0800JstMs,
    });
    for (let i = 0; i < outboundStates.length; i += 1) {
      const outSt = outboundStates[i];
      const inSt = inboundStates[i];
      if (outSt.route.routeKind === 'station_walk') continue;
      assert.ok(
        outSt.effectiveWeekdayTimes.length > 0,
        `${uni.id}:${outSt.route.id} outbound weekdayTimes must not be empty`
      );
      assert.ok(
        inSt && inSt.effectiveWeekdayTimes.length > 0,
        `${uni.id}:${outSt.route.id} inbound weekdayTimes must not be empty`
      );
    }
  }
  const meijoOut = getNextShuttleDeparturesForUniversity({
    uniOrId: 'meijo',
    campusName: '天白',
    direction: 'outbound',
    nowMs: sampleWed0800JstMs,
  });
  assert.equal(meijoOut[0].nextDepartures[0].timeStr, '08:20');
  assert.equal(meijoOut[0].nextDepartures[0].arrivalTimeStr, '09:00');
  const meijoIn = getNextShuttleDeparturesForUniversity({
    uniOrId: 'meijo',
    campusName: '天白',
    direction: 'inbound',
    nowMs: sampleWed0800JstMs,
  });
  assert.equal(meijoIn[0].nextDepartures[0].timeStr, '10:55');
  assert.equal(meijoIn[0].nextDepartures[0].arrivalTimeStr, '11:35');
  assert.ok(meijoIn[0].effectiveOrigin.includes('ナゴヤドーム前'));

  const kansaiSakaiIn = getNextShuttleDeparturesForUniversity({
    uniOrId: 'kansai',
    campusName: '堺',
    direction: 'inbound',
    nowMs: sampleWed0800JstMs,
  });
  assert.equal(kansaiSakaiIn[0].nextDepartures[0].timeStr, '19:30');

  // Ritsumeikan KIC<->BKC and Kyoto intercampus return schedules show real inbound departures
  const ritsIn = getNextShuttleDeparturesForUniversity({
    uniOrId: '立命館大学',
    campusName: '衣笠',
    direction: 'inbound',
    nowMs: sampleWed0800JstMs,
  });
  const ritsShuttleIn = ritsIn.find((r) => r.route.id === 'rits_kic_bkc_shuttle');
  assert.ok(ritsShuttleIn && ritsShuttleIn.nextDepartures.length > 0);
  assert.equal(ritsShuttleIn.nextDepartures[0].timeStr, '15:00');
  assert.equal(ritsShuttleIn.nextDepartures[0].arrivalTimeStr, '15:55');

  // Tokyo Univ headway routes & Kyoto Sangyo official Kyoto City Bus Kita-3 schedules
  const utokyoHongoOut = getNextShuttleDeparturesForUniversity({
    uniOrId: '東京大学',
    campusName: '本郷',
    direction: 'outbound',
    nowMs: sampleWed0800JstMs,
  });
  assert.equal(utokyoHongoOut[0].route.id, 'utokyo_hongo_toei');
  assert.ok(utokyoHongoOut[0].route.routeName.includes('上01・茶07'));
  assert.equal(utokyoHongoOut[0].route.scheduleAccuracy, 'estimated');
  assert.ok(utokyoHongoOut[0].nextDepartures.length > 0);
  assert.ok(utokyoHongoOut[0].nextDepartures[0].arrivalTimeStr.length === 5);

  const ksuOut = getNextShuttleDeparturesForUniversity({
    uniOrId: '京都産業大学',
    campusName: '神山',
    direction: 'outbound',
    nowMs: sampleWed0800JstMs,
  });
  assert.equal(ksuOut[0].route.id, 'kyotosangyo_kitaoji_kita3');
  assert.equal(ksuOut[0].route.scheduleAccuracy, 'official');
  assert.equal(ksuOut[0].effectiveWeekdayTimes.length, 81);
  assert.equal(ksuOut[0].nextDepartures[0].timeStr, '08:02');
  assert.equal(ksuOut[0].nextDepartures[0].arrivalTimeStr, '08:22');
  const ksuIn = getNextShuttleDeparturesForUniversity({
    uniOrId: '京都産業大学',
    campusName: '神山',
    direction: 'inbound',
    nowMs: sampleWed0800JstMs,
  });
  assert.equal(ksuIn[0].effectiveWeekdayTimes.length, 81);
  assert.equal(ksuIn[0].nextDepartures[0].timeStr, '08:02');

  const hokudaiIn = getNextShuttleDeparturesForUniversity({
    uniOrId: 'hokudai',
    campusName: '函館',
    direction: 'inbound',
    nowMs: sampleWed0800JstMs,
  });
  const intercityIn = hokudaiIn.find((r) => r.route.id === 'hokudai_intercity_hakodate');
  assert.ok(intercityIn && intercityIn.route.scheduleAccuracy === 'official');
  assert.equal(intercityIn.nextDepartures[0].timeStr, '08:58');

  const utokyoKashiwa = getShuttleRoutesForUniversity('東京大学', '柏');
  assert.equal(utokyoKashiwa[0].id, 'utokyo_kashiwa_shuttle');

  // HomeBoardChapter bus shortcut must not fall back to rail transit notice
  const homeBoardSrc = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8');
  assert.equal(
    /shuttleNotice\s*=\s*findShortcutNotice\([\s\S]{0,120}\?\?\s*props\.notices\.find/.test(homeBoardSrc),
    false,
    'shuttleNotice must not fall back to rail category === transit'
  );

  // Tailwind CSS safety check on modified ShuttleTimetablePanel.tsx
  const shuttlePanelSrc = fs.readFileSync(path.join(repoRoot, 'src/components/ShuttleTimetablePanel.tsx'), 'utf8');
  assert.equal(/var\(--kn-[^)]+\)\//.test(shuttlePanelSrc), false);
  assert.ok(shuttlePanelSrc.includes('useChatClockTick(1_000)'), 'ShuttleTimetablePanel must tick every 1s for live countdown');

  // Real-time second-precision countdown formatting & exact-second departure rollover
  assert.equal(formatShuttleCountdown(15, { showSeconds: true }), 'まもなく');
  assert.equal(formatShuttleCountdown(45, { showSeconds: true }), 'あと45秒');
  assert.equal(formatShuttleCountdown(754, { showSeconds: true }), 'あと12分34秒');
  assert.equal(formatShuttleCountdown(3660, { showSeconds: true }), 'あと1時間1分');
  assert.equal(formatShuttleCountdown(45, { showSeconds: false }), 'まもなく');
  assert.equal(formatShuttleCountdown(61, { showSeconds: false }), 'あと2分');

  const ksuAt080200 = getNextShuttleDeparturesForUniversity({
    uniOrId: '京都産業大学',
    campusName: '神山',
    direction: 'outbound',
    nowMs: Date.UTC(2026, 11, 16, -1, 2, 0), // 08:02:00 JST
  });
  assert.equal(ksuAt080200[0].nextDepartures[0].timeStr, '08:02');
  assert.equal(ksuAt080200[0].nextDepartures[0].waitSeconds, 0);

  const ksuAt080201 = getNextShuttleDeparturesForUniversity({
    uniOrId: '京都産業大学',
    campusName: '神山',
    direction: 'outbound',
    nowMs: Date.UTC(2026, 11, 16, -1, 2, 1), // 08:02:01 JST (1s past 08:02)
  });
  assert.notEqual(ksuAt080201[0].nextDepartures[0].timeStr, '08:02');
  assert.ok(ksuAt080201[0].nextDepartures[0].waitSeconds > 0);
});

test('7. Remote shuttle schedule overrides, monthly HTML parser, and bus departure reminders behave accurately', () => {
  // 1) Remote override applies cleanly & restores baseline on clear
  const revBefore = getShuttleScheduleRevision();
  const applied = applyRemoteShuttleOverrides({
    schemaVersion: 1,
    updatedAt: '2026-12-16T00:00:00.000Z',
    routes: {
      utokyo_hongo_toei: {
        scheduleAccuracy: 'official',
        weekdayTimes: ['08:05', '08:25'],
        returnTrip: {
          weekdayTimes: ['17:10', '18:20'],
        },
      },
    },
  });
  assert.equal(applied, 1);
  assert.equal(getShuttleScheduleRevision(), revBefore + 1);
  const wed0800JstMs = Date.UTC(2026, 11, 16, -1, 0, 0);
  const overridden = getNextShuttleDeparturesForUniversity({
    uniOrId: 'utokyo',
    campusName: '本郷',
    direction: 'outbound',
    nowMs: wed0800JstMs,
  });
  assert.equal(overridden[0].route.scheduleAccuracy, 'official');
  assert.deepEqual(overridden[0].effectiveWeekdayTimes, ['08:05', '08:25']);
  assert.equal(overridden[0].nextDepartures[0].timeStr, '08:05');

  clearRemoteShuttleOverrides();
  const restored = getShuttleRoutesForUniversity('utokyo', '本郷');
  assert.equal(restored[0].scheduleAccuracy, 'estimated');
  assert.ok(restored[0].weekdayTimes.length > 2);

  // 2) Bus departure notification IDs stay isolated inside [10_000, 18_999]
  for (const dep of ['07:55', '08:20', '12:15', '18:30']) {
    const id = computeBusDepartureNotificationId('kyotosangyo_kitaoji_kita3', 'outbound', dep);
    assert.ok(id >= BUS_NOTIF_ID_MIN && id < BUS_NOTIF_ID_MIN + BUS_NOTIF_ID_RANGE);
  }

  // 3) JST trigger timing handles valid, too_soon, and passed departures
  const timingOk = computeBusDepartureTimingJst({
    depTimeStr: '08:20',
    leadMinutes: 10,
    nowMs: wed0800JstMs,
  });
  assert.equal('error' in timingOk, false);
  if (!('error' in timingOk)) {
    assert.equal(timingOk.depAtMs - timingOk.triggerAtMs, 10 * 60_000);
    assert.equal(new Date(timingOk.triggerAtMs + 9 * 3600_000).toISOString().slice(11, 16), '08:10');
  }
  const timingTooSoon = computeBusDepartureTimingJst({
    depTimeStr: '08:12',
    leadMinutes: 15,
    nowMs: wed0800JstMs,
  });
  assert.deepEqual(timingTooSoon, { error: 'too_soon' });
  const timingPassed = computeBusDepartureTimingJst({
    depTimeStr: '07:55',
    leadMinutes: 5,
    nowMs: wed0800JstMs,
  });
  assert.deepEqual(timingPassed, { error: 'passed' });

  // 4) Notification copy clearly separates official vs estimated schedules
  const estCopy = formatBusReminderNotificationCopy({
    routeName: '上野・御茶ノ水 ⇔ 東大構内（都営バス 上01・茶07）',
    origin: '上野公園山下',
    destination: '東大構内',
    depTimeStr: '08:20',
    arrivalTimeStr: '08:32',
    leadMinutes: 5,
    scheduleAccuracy: 'estimated',
  });
  assert.ok(estCopy.title.includes('5分前目安'));
  assert.ok(estCopy.body.includes('08:20頃発'));

  const offCopy = formatBusReminderNotificationCopy({
    routeName: '北大路BT ⇔ 京都産大前（北3号系統）',
    origin: '北大路BT',
    destination: '京都産大前',
    depTimeStr: '08:02',
    arrivalTimeStr: '08:22',
    leadMinutes: 5,
    scheduleAccuracy: 'official',
  });
  assert.equal(offCopy.title, '🚌 まもなく発車（5分前）');
  assert.ok(offCopy.body.includes('08:02発（08:22頃着）'));

  // 5) Kyoto Hyperdia HTML parser keeps minutes matching hour digits (8:08, 10:10) & strips prefix
  const parsedSample = parseKyotoCityBusHyperdiaHtml(`
    <table>
      <tr><td>平日8時台 2 8 (15)</td><td>8</td><td>土曜日8時台 10 30</td><td>8</td><td>休日8時台 10 50</td></tr>
      <tr><td>平日10時台 (0) 10 30</td><td>10</td><td>土曜日10時台 10 40</td><td>10</td><td>休日10時台 10</td></tr>
    </table>
  `);
  assert.deepEqual(parsedSample.weekdayTimes, ['08:02', '08:08', '08:15', '10:00', '10:10', '10:30']);
  assert.deepEqual(parsedSample.saturdayTimes, ['08:10', '08:30', '10:10', '10:40']);
  assert.deepEqual(parsedSample.holidayTimes, ['08:10', '08:50', '10:10']);

  // 6) URL collector gathers curated links across all 55 universities
  const curatedUrls = collectCuratedBusUrls(repoRoot);
  assert.ok(curatedUrls.length >= 60);
  assert.equal(curatedUrls.includes('https://www.kantobus.co.jp/navi/'), false);

  // 7) Daily bus time follow: isolated IDs [19_000..19_999], trigger clock, JST rollover, Japanese copy, and popup wiring
  for (const dep of ['07:55', '08:20', '12:15', '18:30']) {
    const dailyId = computeDailyBusFollowNotificationId('kyotosangyo_kitaoji_kita3', 'outbound', dep);
    assert.ok(dailyId >= DAILY_BUS_NOTIF_ID_MIN && dailyId < DAILY_BUS_NOTIF_ID_MIN + DAILY_BUS_NOTIF_ID_RANGE);
  }
  assert.deepEqual(computeDailyBusTriggerClock('08:20', 0), { hour: 8, minute: 20, triggerTimeStr: '08:20' });
  assert.deepEqual(computeDailyBusTriggerClock('08:00', 5), { hour: 7, minute: 55, triggerTimeStr: '07:55' });
  assert.deepEqual(computeDailyBusTriggerClock('00:05', 10), { hour: 23, minute: 55, triggerTimeStr: '23:55' });
  assert.deepEqual(computeDailyBusTriggerClock('25:99', 0), { error: 'invalid' });

  // At 08:00 JST, 08:20 fires today; 07:55 fires tomorrow (+24h)
  const nextFutureMs = computeNextDailyTriggerMsJst({ hour: 8, minute: 20, nowMs: wed0800JstMs });
  assert.equal(nextFutureMs - wed0800JstMs, 20 * 60_000);
  const nextPastMs = computeNextDailyTriggerMsJst({ hour: 7, minute: 55, nowMs: wed0800JstMs });
  assert.equal(nextPastMs - wed0800JstMs, (23 * 60 + 55) * 60_000);

  const dailyExactCopy = formatDailyBusFollowNotificationCopy({
    routeName: '北大路BT ⇔ 京都産大前（北3号系統）',
    origin: '北大路BT',
    destination: '京都産大前',
    depTimeStr: '08:02',
    arrivalTimeStr: '08:22',
    leadMinutes: 0,
    scheduleAccuracy: 'official',
  });
  assert.equal(dailyExactCopy.title, '🚌 発車時刻です（08:02発）');
  assert.ok(dailyExactCopy.body.includes('08:02発（08:22頃着）'));

  const dailyLeadCopy = formatDailyBusFollowNotificationCopy({
    routeName: '上野・御茶ノ水 ⇔ 東大構内（都営バス 上01・茶07）',
    origin: '上野公園山下',
    destination: '東大構内',
    depTimeStr: '08:20',
    arrivalTimeStr: '08:32',
    leadMinutes: 5,
    scheduleAccuracy: 'estimated',
  });
  assert.equal(dailyLeadCopy.title, '🚌 フォロー中のバス（5分前目安）');

  const followModalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/BusTimeFollowModal.tsx'), 'utf8');
  const shuttlePanelSrc = fs.readFileSync(path.join(repoRoot, 'src/components/ShuttleTimetablePanel.tsx'), 'utf8');
  assert.ok(followModalSrc.includes('この便の毎日通知を設定しますか？'));
  assert.ok(followModalSrc.includes('通知を設定'));
  assert.ok(followModalSrc.includes('通知を解除'));
  assert.equal(followModalSrc.includes('transition-' + 'all'), false);
  assert.equal(followModalSrc.includes('backdrop-' + 'blur'), false);
  assert.equal(/var\(--kn-[^)]+\)\//.test(followModalSrc), false);
  assert.ok(shuttlePanelSrc.includes('BusTimeFollowModal'));
  assert.ok(shuttlePanelSrc.includes('openBusTimeFollowPopup'));
  assert.ok(shuttlePanelSrc.includes('タップで毎日通知'));
});

test('8. Repo-wide crawler failure notifier covers all workflows and dispatches Telegram / Proton Mail alerts safely', async () => {
  // 1) Deduplication extracts previous run markers & ignores watchdog itself
  const notifiedIds = extractNotifiedRunIds('log <!-- notified-run:1001 --> and <!-- notified-run:1002:soft_failure -->');
  assert.equal(notifiedIds.has('1001'), true);
  assert.equal(notifiedIds.has('1002:soft_failure'), true);

  const nowMs = Date.UTC(2026, 11, 16, 18, 0, 0);
  const recentIso = new Date(nowMs - 3600_000).toISOString();
  const staleIso = new Date(nowMs - 40 * 3600_000).toISOString();
  const missed = findUnnotifiedFailedRuns({
    nowMs,
    notifiedRunIds: notifiedIds,
    runs: [
      { id: 1001, path: '.github/workflows/transit_notice_sync.yml', conclusion: 'failure', updated_at: recentIso },
      { id: 1003, path: '.github/workflows/crawl_failure_alert_watchdog.yml', conclusion: 'failure', updated_at: recentIso },
      { id: 1004, path: '.github/workflows/future_new_crawler.yml', conclusion: 'success', updated_at: recentIso },
      { id: 1005, path: '.github/workflows/future_new_crawler.yml', conclusion: 'failure', updated_at: staleIso },
      { id: 1006, path: '.github/workflows/future_new_crawler.yml', conclusion: 'failure', updated_at: recentIso, name: 'Future Crawler' },
      { id: 1007, path: '.github/workflows/another.yml', conclusion: 'timed_out', updated_at: recentIso, name: 'Another Sync' },
    ],
  });
  assert.deepEqual(
    missed.map((r) => r.id),
    [1006, 1007]
  );

  // 2) Alert formatting contains workflow, JST timestamp, failed steps, and link
  const formatted = formatCrawlFailureAlert({
    repo: 'owner/komanavi',
    workflowName: 'Monthly Bus Schedule Sync & Link Audit',
    runId: '9988',
    runUrl: 'https://github.com/owner/komanavi/actions/runs/9988',
    conclusion: 'failure',
    failedSteps: ['sync-bus-schedules (Run extractor)'],
    occurredAtIso: '2026-12-16T17:00:00.000Z',
  });
  assert.ok(formatted.subject.includes('Monthly Bus Schedule Sync & Link Audit'));
  assert.ok(formatted.text.includes('2026-12-17 02:00 JST'));
  assert.ok(formatted.text.includes('sync-bus-schedules (Run extractor)'));
  assert.ok(formatted.text.includes('https://github.com/owner/komanavi/actions/runs/9988'));

  // 3) Mocked Telegram + Proton Mail (Resend & Supabase fallback) dispatch cleanly
  const originalFetch = globalThis.fetch;
  const recordedCalls = [];
  globalThis.fetch = async (url, init) => {
    recordedCalls.push({ url: String(url), method: init?.method, body: init?.body, headers: init?.headers });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try {
    const tgRes = await sendTelegramAlert(formatted.text, {
      TELEGRAM_BOT_TOKEN: '123:abc',
      TELEGRAM_CHAT_ID: '111, 222',
    });
    assert.equal(tgRes.sent, true);
    assert.equal(recordedCalls.filter((c) => c.url.includes('api.telegram.org/bot123:abc/sendMessage')).length, 2);

    const resendRes = await sendProtonOrEmailAlert(formatted, {
      RESEND_API_KEY: 're_test_key',
    });
    assert.equal(resendRes.sent, true);
    assert.equal(resendRes.channel, 'resend_proton');
    const resendCall = recordedCalls.find((c) => c.url === 'https://api.resend.com/emails');
    assert.ok(resendCall);
    assert.ok(String(resendCall.body).includes('wootama0@protonmail.ch'));

    const edgeRes = await sendProtonOrEmailAlert(formatted, {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'srv_key',
    });
    assert.equal(edgeRes.sent, true);
    assert.equal(edgeRes.channel, 'supabase_support_email_proton');
    const edgeCall = recordedCalls.find((c) =>
      c.url === 'https://example.supabase.co/functions/v1/send-support-ticket-email'
    );
    assert.ok(edgeCall);
    assert.equal(edgeCall.headers.Authorization, 'Bearer srv_key');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 4) Guard: Every existing workflow file must be listed in crawl_failure_alert_watchdog.yml + sweep enabled
  const workflowDir = path.join(repoRoot, '.github/workflows');
  const watchdogFile = 'crawl_failure_alert_watchdog.yml';
  const watchdogSrc = fs.readFileSync(path.join(workflowDir, watchdogFile), 'utf8');
  assert.ok(watchdogSrc.includes('--sweep'), 'watchdog must run --sweep to monitor future workflows');
  for (const file of fs.readdirSync(workflowDir)) {
    if (!file.endsWith('.yml') && !file.endsWith('.yaml')) continue;
    if (file === watchdogFile) continue;
    const raw = fs.readFileSync(path.join(workflowDir, file), 'utf8');
    const nameMatch = raw.match(/^name:\s*(.+)$/m);
    assert.ok(nameMatch?.[1], `${file} must declare a workflow name`);
    const wfName = nameMatch[1].trim().replace(/^['"]|['"]$/g, '');
    assert.ok(
      watchdogSrc.includes(wfName),
      `Workflow "${wfName}" (${file}) must be registered in ${watchdogFile} for instant 0s alerts`
    );
  }
});
