import { resolveCampusConvenienceSourceFromMeta } from '@/data/campusConvenienceSources';
import { getUniversityMeta } from '@/data/universities';
import { resolveCampusForFaculty } from '@/data/universityFaculties';
import { isAcademicNoticePushWorthy } from '@/lib/academicNoticeFilter';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import {
  doesTransitMatchKeywordList,
  formatLiveTransitHeadlineAndDetail,
  isCommuteWindowJst,
} from '@/lib/transitFollowService';
import type { NoticeItem, NoticeKind, TimetableCourse, UniversityName } from '@/types/komanavi';

export interface CancelNoticeLike {
  id: string;
  university_id: string;
  course_title: string;
  notice_type: 'cancelled' | 'makeup' | 'room_change' | 'academic' | string;
  target_date: string;
  period: number;
  detail: string;
  source_url?: string | null;
  created_at?: string;
}

const REGION_TO_YAHOO_AREA: Record<string, number> = {
  '北海道・東北': 2,
  '関東': 4,
  '中部・北陸': 5,
  '関西': 6,
  '中国・四国': 7,
  '九州・沖縄': 9,
};

function getYahooTransitAreaCode(uni: UniversityName): number {
  const meta = getUniversityMeta(uni);
  if (meta.id === 'tohoku' || meta.id === 'tohokugakuin') return 3;
  return REGION_TO_YAHOO_AREA[meta.region] ?? 4;
}

export function normalizeCourseMatchText(input: string): string {
  return (input ?? '')
    .normalize('NFKC')
    .replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/g, '')
    .replace(/[\s　・:：\-_/()（）【】「」『』\[\]]/g, '')
    .replace(/[0-9A-Za-z]+$/g, '')
    .toLowerCase();
}

/**
 * Matches a notice title/detail/courseTitle against the user's enrolled timetable courses.
 */
export function findMatchingEnrolledCourse(
  enrolledCourses: TimetableCourse[],
  candidateTitle: string,
  candidateDetail?: string | null
): TimetableCourse | null {
  if (!enrolledCourses || enrolledCourses.length === 0) return null;
  const rawTitle = (candidateTitle ?? '').normalize('NFKC').trim();
  const rawDetail = (candidateDetail ?? '').normalize('NFKC').trim();
  const combined = `${rawTitle} ${rawDetail}`;
  const normCombined = normalizeCourseMatchText(combined);

  for (const course of enrolledCourses) {
    const courseName = (course.name ?? '').normalize('NFKC').trim();
    if (!courseName) continue;
    if (combined.includes(courseName)) return course;

    const code = (course.courseCode ?? '').normalize('NFKC').trim();
    if (code.length >= 4 && combined.toUpperCase().includes(code.toUpperCase())) {
      return course;
    }

    const core = normalizeCourseMatchText(courseName);
    if (core.length >= 2 && normCombined.includes(core)) {
      return course;
    }
  }
  return null;
}

function inferNoticeAction(text: string, noticeType?: string): 'cancelled' | 'makeup' | 'room_change' | null {
  if (noticeType === 'cancelled' || text.includes('休講')) return 'cancelled';
  if (noticeType === 'makeup' || text.includes('補講')) return 'makeup';
  if (noticeType === 'room_change' || text.includes('教室変更')) return 'room_change';
  return null;
}

export interface NoticeComposeOptions {
  faculty?: string | null;
  grade?: string | null;
  campusName?: string | null;
  favoriteStations?: string[];
  favoriteLines?: string[];
}

/**
 * Generates accurate university-specific fallback notices when offline or before remote sync.
 * Organizes commuter stations and rail lines per campus cleanly and highlights the student's
 * faculty-mapped campus + favorite lines.
 */
export function buildUniversityFallbackNotices(
  uni: UniversityName,
  enrolledCourses: TimetableCourse[],
  options?: NoticeComposeOptions
): NoticeItem[] {
  const meta = getUniversityMeta(uni);
  const mappedCampusName =
    options?.campusName ||
    resolveCampusForFaculty(uni, options?.faculty, meta.campuses.map((c) => c.name), options?.grade);
  const focusCampus =
    meta.campuses.find((c) => c.name === mappedCampusName) ?? meta.campuses[0];
  const favStations = (options?.favoriteStations ?? []).filter(Boolean);
  const favLines = (options?.favoriteLines ?? []).filter(Boolean);

  const focusStations = focusCampus
    ? Array.from(new Set([focusCampus.station, ...(focusCampus.nearbyStations ?? [])].filter(Boolean)))
    : [];
  const focusLines = focusCampus ? Array.from(new Set((focusCampus.railLines ?? []).filter(Boolean))) : [];

  const stationTitleLabel =
    favStations.length > 0
      ? `${favStations.slice(0, 2).join('・')}${favStations.length > 2 ? ` 他${favStations.length - 2}駅` : ''}`
      : focusCampus?.station
        ? `${focusCampus.name}（${focusCampus.station}）`
        : `${meta.shortName}周辺`;

  const stationsFormatted =
    focusStations.length > 3
      ? `${focusStations.slice(0, 3).join('・')} 他${focusStations.length - 3}駅`
      : focusStations.join('・');
  const linesFormatted =
    focusLines.length > 3
      ? `${focusLines.slice(0, 3).join(' / ')} 他${focusLines.length - 3}路線`
      : focusLines.join(' / ');

  const detailLines = [
    focusCampus
      ? `${focusCampus.name}キャンパスの最寄り・利用駅と対象路線の運行情報を自動同期しています。`
      : `${meta.name}周辺の運行情報を確認できます。`,
    ...(focusStations.length > 0 ? [`利用駅: ${stationsFormatted}`] : []),
    ...(focusLines.length > 0 ? [`対象路線: ${linesFormatted}`] : []),
    ...(favStations.length > 0 || favLines.length > 0
      ? [`フォロー中: ${[...favStations, ...favLines].join(' / ')}`]
      : []),
  ];

  const areaCode = getYahooTransitAreaCode(uni);
  const items: NoticeItem[] = [
    {
      id: `fallback_transit_${meta.id}_${focusCampus?.code ?? 'main'}`,
      important: false,
      category: 'transit',
      tag: favLines.length > 0 || favStations.length > 0 ? '★ 交通フォロー' : '交通情報',
      title: '主要駅・路線の運行情報をリアルタイムでお知らせします',
      time: focusCampus ? `${focusCampus.name} · ${stationTitleLabel}` : '路線情報',
      detail: detailLines.join('\n'),
      sourceUrl: `https://transit.yahoo.co.jp/diainfo/area/${areaCode}`,
    },
    {
      id: `fallback_uni_${meta.id}`,
      important: false,
      category: 'university',
      tag: '大学公式',
      title: `${meta.name} シラバス・学事案内`,
      time: '公式リンク',
      detail: `${meta.shortName}の履修要項・学年暦・最新学事連絡は公式ポータル／シラバスから確認できます。`,
      sourceUrl: meta.syllabusUrl,
    },
  ];

  const courseAlerts = buildEnrolledCourseLocalNotices(enrolledCourses);
  if (courseAlerts.length > 0) {
    items.push(...courseAlerts);
  } else if (enrolledCourses.length > 0) {
    const first = enrolledCourses[0];
    items.push({
      id: `fallback_course_summary_${first.id}`,
      important: false,
      category: 'course',
      tag: '履修中',
      title: `履修中 ${enrolledCourses.length}科目（${first.name} ほか）`,
      time: '時間割連動',
      detail: `登録中の時間割（${enrolledCourses.length}科目）の休講・補講・教室変更が配信されるとここに自動で優先表示されます。`,
      matchedCourseId: first.id,
      courseTitle: first.name,
    });
  }

  return items;
}

/**
 * Synthesizes live alerts directly from the student's actual enrolled timetable state
 * (cancelled/makeup marks, absence threshold warnings, and exam dates).
 */
export function buildEnrolledCourseLocalNotices(enrolledCourses: TimetableCourse[]): NoticeItem[] {
  const alerts: NoticeItem[] = [];
  for (const c of enrolledCourses) {
    if (c.status === 'cancelled') {
      alerts.push({
        id: `local_course_cancel_${c.id}`,
        important: true,
        category: 'course',
        tag: '履修中 · 休講',
        title: `【休講】${c.name}（${c.room || '教室未定'}）`,
        time: `${['月', '火', '水', '木', '金', '土'][c.day] ?? ''}${c.period}限`,
        detail: `${c.name}（${c.prof || '担当教員'}）は現在「休講」として時間割にマークされています。`,
        courseTitle: c.name,
        matchedCourseId: c.id,
        noticeAction: 'cancelled',
      });
    } else if (c.status === 'makeup') {
      alerts.push({
        id: `local_course_makeup_${c.id}`,
        important: false,
        category: 'course',
        tag: '履修中 · 補講',
        title: `【補講】${c.name}（${c.room || '教室未定'}）`,
        time: `${['月', '火', '水', '木', '金', '土'][c.day] ?? ''}${c.period}限`,
        detail: `${c.name}は「補講」ステータスに設定されています。教室・日程を確認してください。`,
        courseTitle: c.name,
        matchedCourseId: c.id,
        noticeAction: 'makeup',
      });
    }

    const maxAbs = c.maxAbsences ?? 4;
    if (c.absences >= Math.max(1, maxAbs - 1)) {
      alerts.push({
        id: `local_course_absence_${c.id}`,
        important: c.absences >= maxAbs,
        category: 'course',
        tag: '履修中 · 出席注意',
        title: `${c.name}：欠席 ${c.absences}/${maxAbs}回`,
        time: '出席管理',
        detail:
          c.absences >= maxAbs
            ? `欠席回数が上限目安（${maxAbs}回）に達しています。レポート・追試条件を確認してください。`
            : `あと1回欠席すると上限目安（${maxAbs}回）に達します。`,
        courseTitle: c.name,
        matchedCourseId: c.id,
      });
    }
  }
  return alerts;
}

const TRANSIT_FRESH_MAX_AGE_MS = 18 * 60 * 60 * 1000;

function isFreshTransitNotice(notice: NoticeItem, nowMs: number): boolean {
  if (!notice.publishedAtIso) return true;
  const ts = Date.parse(notice.publishedAtIso);
  if (!Number.isFinite(ts)) return true;
  return nowMs - ts <= TRANSIT_FRESH_MAX_AGE_MS;
}

/**
 * Composes the unified, real-data-first Notice strip for HomeBoardChapter:
 *  - Live transit status (`university_notices` category='transit') or real station fallback
 *  - Live university official announcements (`university_notices` category='university' + academic cancel_notices)
 *  - Enrolled-course-matched notices (`university_notices` category='course' + `university_cancel_notices` matched against `enrolledCourses` + local course state alerts)
 */
export const MAX_UNIVERSITY_SCHOOL_NOTICES = 3;

export function getJstDayKey(nowMs: number = Date.now()): string {
  const shifted = new Date(nowMs + 9 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export function isSameJstDay(dateLike?: string | null, nowMs: number = Date.now()): boolean {
  if (!dateLike) return false;
  const trimmed = dateLike.trim();
  if (!trimmed) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed === getJstDayKey(nowMs);
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return false;
  return getJstDayKey(ms) === getJstDayKey(nowMs);
}

export function classifyNoticeKindAndTag(input: {
  category?: NoticeItem['category'];
  noticeKind?: NoticeKind;
  campusCode?: string | null;
  tag?: string | null;
  title?: string | null;
  important?: boolean;
}): { noticeKind: NoticeKind; tag: string } {
  if (input.category === 'transit') {
    return {
      noticeKind: 'transit',
      tag: input.tag || (input.important ? '重要 · 交通' : '交通'),
    };
  }
  if (input.category === 'course') {
    return { noticeKind: 'course', tag: input.tag || '履修中' };
  }
  if (input.category === 'circle') {
    return { noticeKind: 'circle', tag: input.tag || 'サークル' };
  }

  const title = (input.title ?? '').trim();
  const code = (input.campusCode ?? '').trim().toLowerCase();
  const explicitKind = input.noticeKind;

  if (explicitKind === 'cafeteria' || code === 'cafeteria' || /^【(?:学食|生協食堂)】/.test(title)) {
    return { noticeKind: 'cafeteria', tag: '学食' };
  }
  if (explicitKind === 'academic_calendar' || code === 'academic_calendar' || /^【(?:学年暦|学事予定)】/.test(title)) {
    return { noticeKind: 'academic_calendar', tag: '学年暦' };
  }
  if (explicitKind === 'shuttle' || code === 'shuttle' || /^【(?:シャトルバス|連絡バス|学内バス)】/.test(title)) {
    return { noticeKind: 'shuttle', tag: input.important ? '重要 · バス' : 'シャトルバス' };
  }
  if (explicitKind === 'campus_life' || code === 'campus_life' || /^【図書館】/.test(title)) {
    return { noticeKind: 'campus_life', tag: '図書館' };
  }
  if (/^【(?:開館時間|学生生活|キャンパス案内)】/.test(title)) {
    return { noticeKind: 'campus_life', tag: '学内案内' };
  }

  return { noticeKind: 'university', tag: input.tag || '大学公式' };
}

export function isActiveUniversityNotice(
  notice: Pick<NoticeItem, 'publishedAtIso' | 'expiresAtIso'>,
  nowMs: number = Date.now()
): boolean {
  if (notice.expiresAtIso) {
    const expMs = Date.parse(notice.expiresAtIso);
    if (Number.isFinite(expMs)) {
      return expMs > nowMs;
    }
  }
  return isSameJstDay(notice.publishedAtIso, nowMs);
}

function getJstScheduleModeLabel(nowMs: number = Date.now()): string {
  const dow = new Date(nowMs + 9 * 3600 * 1000).getUTCDay();
  if (dow === 0) return '日曜・祝日ダイヤ';
  if (dow === 6) return '土曜ダイヤ';
  return '平日ダイヤ';
}

export function buildUniversityConvenienceFallbackNotices(
  uni: UniversityName,
  nowMs: number = Date.now()
): NoticeItem[] {
  const meta = getUniversityMeta(uni);
  const src = resolveCampusConvenienceSourceFromMeta(meta);
  if (!src || !src.universityId || !src.cafeteriaUrl) return [];

  const items: NoticeItem[] = [
    {
      id: `fallback_cafeteria_${meta.id}`,
      important: false,
      category: 'university',
      noticeKind: 'cafeteria',
      campusCode: 'cafeteria',
      tag: '学食',
      title: `【学食】${src.cafeteriaLabel}`,
      time: '本日の食堂',
      detail: `${meta.shortName}の生協食堂メニュー・営業時間は公式生協ページで確認できます。`,
      sourceUrl: src.cafeteriaUrl,
    },
    {
      id: `fallback_calendar_${meta.id}`,
      important: false,
      category: 'university',
      noticeKind: 'academic_calendar',
      campusCode: 'academic_calendar',
      tag: '学年暦',
      title: `【学年暦】${meta.shortName} 学事スケジュール・日程案内`,
      time: '年間予定',
      detail: `${meta.shortName}の授業開始日・定期試験・休業期間・補講日は公式学年暦から確認できます。`,
      sourceUrl: src.calendarUrl || meta.syllabusUrl,
    },
  ];

  if (src.hasDedicatedShuttle) {
    const mode = getJstScheduleModeLabel(nowMs);
    items.push({
      id: `fallback_shuttle_${meta.id}`,
      important: false,
      category: 'university',
      noticeKind: 'shuttle',
      campusCode: 'shuttle',
      tag: 'シャトルバス',
      title: `【シャトルバス】${src.shuttleLabel}（${mode}）`,
      time: mode,
      detail: `本日の運行区分目安: ${mode}\n対象路線: ${src.shuttleSummary}`,
      sourceUrl: src.shuttleUrl || src.officialRootUrl,
    });
  }

  if (src.libraryUrl) {
    items.push({
      id: `fallback_library_${meta.id}`,
      important: false,
      category: 'university',
      noticeKind: 'campus_life',
      campusCode: 'campus_life',
      tag: '図書館',
      title: `【図書館】${meta.shortName} 図書館 開館・利用案内`,
      time: '施設案内',
      detail: `${meta.shortName}図書館の開館カレンダー・延長開館・休館日を確認できます。`,
      sourceUrl: src.libraryUrl,
    });
  }

  return items;
}

export function composeEffectiveNotices(params: {
  uni: UniversityName;
  remoteNotices: NoticeItem[];
  liveTransitNotices?: NoticeItem[];
  cancelNotices: CancelNoticeLike[];
  enrolledCourses: TimetableCourse[];
  faculty?: string | null;
  grade?: string | null;
  campusName?: string | null;
  favoriteStations?: string[];
  favoriteLines?: string[];
  nowMs?: number;
  commuteHoursOnly?: boolean;
}): NoticeItem[] {
  const {
    uni,
    remoteNotices,
    liveTransitNotices = [],
    cancelNotices,
    enrolledCourses,
    faculty,
    grade,
    campusName,
    favoriteStations = [],
    favoriteLines = [],
    nowMs = Date.now(),
    commuteHoursOnly = false,
  } = params;
  const fallback = buildUniversityFallbackNotices(uni, enrolledCourses, {
    faculty,
    grade,
    campusName,
    favoriteStations,
    favoriteLines,
  });

  const inCommuteHours = !commuteHoursOnly || isCommuteWindowJst(nowMs);
  const watchFavKeywords = [...favoriteLines, ...favoriteStations].filter(Boolean);
  const combinedRawTransit = [...liveTransitNotices, ...remoteNotices].filter(
    (n) => n.category === 'transit' && isFreshTransitNotice(n, nowMs)
  );
  const normalizedTransit: NoticeItem[] = combinedRawTransit.map((n) => {
    const colonMatch = n.title.match(/^(.+?)[:：]\s*(.+)$/);
    const rewritten =
      colonMatch && !n.title.includes('が発生')
        ? formatLiveTransitHeadlineAndDetail({
            lineName: colonMatch[1],
            status: colonMatch[2],
            detail: n.detail || '',
          })
        : null;
    const effectiveTitle = rewritten?.title ?? n.title;
    const effectiveDetail = rewritten ? (n.detail?.includes('『運転状況』') ? rewritten.detail : n.detail) : n.detail;
    const isNormalOperation = /平常運転|平常通り|現在、事故・遅延に関する情報はありません/.test(
      `${effectiveTitle} ${effectiveDetail ?? ''}`
    );
    const isFavHit =
      watchFavKeywords.length > 0 &&
      doesTransitMatchKeywordList(effectiveTitle, effectiveDetail, watchFavKeywords);
    if (!n.important || isNormalOperation) {
      return rewritten ? { ...n, important: false, title: effectiveTitle, detail: effectiveDetail } : { ...n, important: false };
    }
    // Highlight followed line/station disruptions first and preserve anomaly headline
    return {
      ...n,
      title: effectiveTitle,
      detail: effectiveDetail,
      important: true,
      tag: isFavHit ? '★ お気に入り · 交通' : n.tag || '重要 · 交通',
    };
  });

  const rawTransitTroubles = inCommuteHours ? normalizedTransit.filter((n) => n.important) : [];
  const seenTroubleTitles = new Set<string>();
  const transitTroubles = rawTransitTroubles
    .sort((a, b) => Number(b.tag.startsWith('★')) - Number(a.tag.startsWith('★')))
    .filter((n) => {
      const key = n.title.trim();
      if (seenTroubleTitles.has(key)) return false;
      seenTroubleTitles.add(key);
      return true;
    });
  const effectiveTransit =
    transitTroubles.length > 0
      ? transitTroubles
      : fallback.filter((n) => n.category === 'transit');

  const uniNotices: NoticeItem[] = remoteNotices
    .filter((n) => (n.category === 'university' || n.category === 'circle') && isActiveUniversityNotice(n, nowMs))
    .map((n) => {
      const classified = classifyNoticeKindAndTag(n);
      return {
        ...n,
        noticeKind: classified.noticeKind,
        tag: classified.tag,
      };
    });

  const enrolledRemoteCourseNotices: NoticeItem[] = [];
  for (const n of remoteNotices) {
    if (n.category !== 'course') continue;
    const matched = findMatchingEnrolledCourse(
      enrolledCourses,
      n.courseTitle || n.title,
      n.detail
    );
    if (!matched) continue;
    const action = inferNoticeAction(`${n.title} ${n.detail}`);
    enrolledRemoteCourseNotices.push({
      ...n,
      important: n.important || action === 'cancelled',
      tag: action === 'cancelled' ? '履修中 · 休講' : action === 'makeup' ? '履修中 · 補講' : '履修中',
      matchedCourseId: matched.id,
      noticeAction: action,
    });
  }

  const cancelMatchedCourseNotices: NoticeItem[] = [];
  const cancelAcademicNotices: NoticeItem[] = [];
  for (const row of cancelNotices) {
    const matched = findMatchingEnrolledCourse(enrolledCourses, row.course_title, row.detail);
    if (matched && row.notice_type !== 'academic') {
      const dateSource = row.created_at || row.target_date || null;
      const isTodayCancel =
        (row.target_date ? isSameJstDay(row.target_date, nowMs) : false) ||
        isSameJstDay(row.created_at, nowMs);
      if (!isTodayCancel) continue;
      const action = inferNoticeAction(`${row.course_title} ${row.detail}`, row.notice_type);
      const actionLabel = action === 'cancelled' ? '休講' : action === 'makeup' ? '補講' : '教室変更';
      cancelMatchedCourseNotices.push({
        id: `cancel_matched_${row.id}`,
        important: action === 'cancelled',
        category: 'course',
        tag: `履修中 · ${actionLabel}`,
        title: `【${actionLabel}】${row.course_title}`,
        time: formatNoticeRelativeDate(dateSource, { now: nowMs }),
        detail: row.detail || `${matched.name}に関する${actionLabel}連絡です。`,
        courseTitle: row.course_title,
        sourceUrl: row.source_url ?? null,
        publishedAtIso: dateSource,
        matchedCourseId: matched.id,
        noticeAction: action,
      });
    } else if (row.notice_type === 'academic') {
      const dateSource = row.created_at || row.target_date || null;
      if (!isSameJstDay(dateSource, nowMs)) continue;
      cancelAcademicNotices.push({
        id: `cancel_academic_${row.id}`,
        important: isAcademicNoticePushWorthy(row.course_title, row.detail),
        category: 'university',
        tag: '大学公式',
        title: row.course_title,
        time: formatNoticeRelativeDate(dateSource, { now: nowMs }),
        detail: row.detail || row.course_title,
        sourceUrl: row.source_url ?? null,
        publishedAtIso: dateSource,
      });
    }
  }

  const localCourseAlerts = buildEnrolledCourseLocalNotices(enrolledCourses);

  const rawBaseUniversity =
    uniNotices.length > 0 || cancelAcademicNotices.length > 0
      ? [...uniNotices, ...cancelAcademicNotices]
      : fallback.filter((n) => n.category === 'university');

  const schoolAnnouncements: NoticeItem[] = [];
  const otherUniversityNotices: NoticeItem[] = [];
  for (const item of rawBaseUniversity) {
    const resolvedKind = item.noticeKind ?? classifyNoticeKindAndTag(item).noticeKind;
    if (resolvedKind === 'university') {
      schoolAnnouncements.push(item);
    } else {
      otherUniversityNotices.push(item);
    }
  }

  const seenSchoolTitles = new Set<string>();
  const cappedSchoolAnnouncements = [...schoolAnnouncements]
    .sort((a, b) => {
      const aMs = a.publishedAtIso ? Date.parse(a.publishedAtIso) : NaN;
      const bMs = b.publishedAtIso ? Date.parse(b.publishedAtIso) : NaN;
      const safeA = Number.isFinite(aMs) ? aMs : 0;
      const safeB = Number.isFinite(bMs) ? bMs : 0;
      if (safeB !== safeA) return safeB - safeA;
      return Number(b.important) - Number(a.important);
    })
    .filter((item) => {
      const key = item.title.trim();
      if (!key || seenSchoolTitles.has(key)) return false;
      seenSchoolTitles.add(key);
      return true;
    })
    .slice(0, MAX_UNIVERSITY_SCHOOL_NOTICES);

  const baseUniversity = [...cappedSchoolAnnouncements, ...otherUniversityNotices];

  const presentKinds = new Set(baseUniversity.map((n) => n.noticeKind ?? classifyNoticeKindAndTag(n).noticeKind));
  const convenienceFallbacks = buildUniversityConvenienceFallbackNotices(uni, nowMs).filter(
    (fb) => fb.noticeKind && !presentKinds.has(fb.noticeKind)
  );
  const effectiveUniversity = [...baseUniversity, ...convenienceFallbacks];

  const combinedCourse = [...cancelMatchedCourseNotices, ...enrolledRemoteCourseNotices, ...localCourseAlerts];
  const effectiveCourse =
    combinedCourse.length > 0 ? combinedCourse : fallback.filter((n) => n.category === 'course');

  const merged = [...effectiveTransit, ...effectiveCourse, ...effectiveUniversity];
  const deduped: NoticeItem[] = [];
  const seenTitles = new Set<string>();
  for (const item of merged) {
    const key = `${item.category ?? item.tag}:${item.title.trim()}`;
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    deduped.push(item);
  }

  // Sort important alerts (e.g., rail disruptions, cancelled enrolled courses) first while preserving order
  return deduped.sort((a, b) => Number(b.important) - Number(a.important)).slice(0, 18);
}

export interface HomeNoticeCardDisplay {
  tag: string;
  headerRight: string;
  isSummaryLayout: boolean;
  titleLines: string[];
  subtitleLines: string[];
}

/**
 * Formats Home horizontal summary cards for 360px viewports without mid-phrase
 * line breaks, split parentheses, or premature ellipsis clipping.
 */
export function formatHomeNoticeSummaryCard(
  notice: NoticeItem,
  fallbackHeaderRight: string
): HomeNoticeCardDisplay {
  if (
    notice.id.startsWith('fallback_transit_') ||
    (notice.category === 'transit' && notice.title === '主要駅・路線の運行情報をリアルタイムでお知らせします')
  ) {
    const timeParts = (notice.time ?? '').split(' · ').map((s) => s.trim()).filter(Boolean);
    const campusFromTime = timeParts.length >= 2 ? timeParts[0] : '';
    const stationRawFromTime = timeParts.length >= 2 ? timeParts.slice(1).join(' · ') : '';
    const unwrappedTimeStation = stationRawFromTime
      .replace(/^[^（]+（([^）]+)）$/, '$1')
      .replace(/\s+他\d+駅$/, '')
      .trim();

    const campusDetailMatch = (notice.detail ?? '').match(/^(.+?)キャンパスの最寄り/);
    const rawCampus = campusDetailMatch?.[1]?.trim() || campusFromTime;
    const campusLabel = rawCampus
      ? `${rawCampus.replace(/キャンパス$/, '')}キャンパス`
      : '';

    const detailStationMatch = (notice.detail ?? '').match(/利用駅:\s*([^\n]+)/);
    const firstDetailStation = (detailStationMatch?.[1] ?? '')
      .split(/\s+他\d+駅|[・/]/)
      .map((s) => s.trim())
      .filter(Boolean)[0] ?? '';

    const timeStationTokens = unwrappedTimeStation
      .split('・')
      .map((s) => s.trim())
      .filter(Boolean);
    const preferredTimeStation =
      timeStationTokens.find((s) => s.endsWith('駅')) ?? timeStationTokens[0] ?? '';

    const headerRight = unwrappedTimeStation || firstDetailStation || fallbackHeaderRight;
    const nearestStation = preferredTimeStation || firstDetailStation;
    const subtitleLine =
      campusLabel && nearestStation
        ? `${campusLabel}最寄り駅 (${nearestStation})`
        : nearestStation
          ? `最寄り駅 (${nearestStation})`
          : campusLabel
            ? `${campusLabel}対象路線を同期中`
            : '主要駅・対象路線を同期中';

    return {
      tag: notice.tag,
      headerRight,
      isSummaryLayout: true,
      titleLines: ['主要駅・路線の運行情報', 'リアルタイムでお知らせ'],
      subtitleLines: [subtitleLine],
    };
  }

  if (notice.id.startsWith('fallback_course_summary_')) {
    const countMatch =
      notice.title.match(/(\d+\s*科目)/) ?? (notice.detail ?? '').match(/(\d+\s*科目)/);
    return {
      tag: notice.tag,
      headerRight: countMatch?.[1] ?? fallbackHeaderRight,
      isSummaryLayout: true,
      titleLines: ['登録中の時間割'],
      subtitleLines: ['履修科目の講義・教室情報', '時間割を確認する'],
    };
  }

  const rawBody = (notice.detail ?? '').replace(/\s+/g, ' ').trim();
  const displayTitle = notice.title.replace(/^【(?:学食|生協食堂|学年暦|学事予定|シャトルバス|連絡バス|学内バス|図書館|開館時間|学生生活|キャンパス案内)】\s*/, '').trim() || notice.title;
  const hasDistinctIntro = rawBody.length > 0 && rawBody !== notice.title.trim() && rawBody !== displayTitle;
  return {
    tag: notice.tag,
    headerRight: fallbackHeaderRight,
    isSummaryLayout: false,
    titleLines: [displayTitle],
    subtitleLines: hasDistinctIntro ? [rawBody] : [],
  };
}

/** Counts approximate full-width visual units so title + body always stay within 3 combined lines. */
export function estimateNoticeVisualUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += /[\u0020-\u007E]/.test(ch) ? 0.55 : 1;
  }
  return units;
}

/** Allocates max 2 lines for title and remaining 1-2 lines for body so combined lines equal 3. */
export function resolveNoticeCardLineBudget(
  card: Pick<HomeNoticeCardDisplay, 'isSummaryLayout' | 'titleLines'>,
  variant: 'strip' | 'list' = 'strip'
): { titleMaxLines: 1 | 2; bodyMaxLines: 1 | 2 } {
  if (card.isSummaryLayout) {
    return card.titleLines.length >= 2
      ? { titleMaxLines: 2, bodyMaxLines: 1 }
      : { titleMaxLines: 1, bodyMaxLines: 2 };
  }
  const fullTitle = card.titleLines.join(' ').trim();
  const singleLineUnitLimit = variant === 'strip' ? 16.5 : 22;
  const titleLinesCount = estimateNoticeVisualUnits(fullTitle) > singleLineUnitLimit ? 2 : 1;
  return titleLinesCount === 2
    ? { titleMaxLines: 2, bodyMaxLines: 1 }
    : { titleMaxLines: 1, bodyMaxLines: 2 };
}
