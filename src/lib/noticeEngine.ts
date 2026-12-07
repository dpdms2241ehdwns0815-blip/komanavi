import { getUniversityMeta } from '@/data/universities';
import type { NoticeItem, TimetableCourse, UniversityName } from '@/types/komanavi';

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

/**
 * Generates accurate university-specific fallback notices when offline or before remote sync.
 * Never fabricates fake transit delays or unrelated course notices.
 */
export function buildUniversityFallbackNotices(
  uni: UniversityName,
  enrolledCourses: TimetableCourse[]
): NoticeItem[] {
  const meta = getUniversityMeta(uni);
  const stations = meta.campuses.map((c) => c.station).filter(Boolean);
  const stationLabel = stations.length > 0 ? stations.join('・') : `${meta.shortName}周辺`;
  const areaCode = getYahooTransitAreaCode(uni);
  const items: NoticeItem[] = [
    {
      id: `fallback_transit_${meta.id}`,
      important: false,
      category: 'transit',
      tag: '交通情報',
      title: `${stationLabel}周辺の運行情報を確認`,
      time: '路線情報',
      detail: `${meta.name}の最寄り駅（${stationLabel}）周辺の列車運行状況はYahoo!路線情報から確認できます（自動同期待機中）。`,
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
export function composeEffectiveNotices(params: {
  uni: UniversityName;
  remoteNotices: NoticeItem[];
  cancelNotices: CancelNoticeLike[];
  enrolledCourses: TimetableCourse[];
  nowMs?: number;
}): NoticeItem[] {
  const { uni, remoteNotices, cancelNotices, enrolledCourses, nowMs = Date.now() } = params;
  const fallback = buildUniversityFallbackNotices(uni, enrolledCourses);

  const transitNotices = remoteNotices.filter(
    (n) => n.category === 'transit' && isFreshTransitNotice(n, nowMs)
  );
  const effectiveTransit =
    transitNotices.length > 0 ? transitNotices : fallback.filter((n) => n.category === 'transit');

  const uniNotices = remoteNotices.filter((n) => n.category === 'university' || n.category === 'circle');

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
      const action = inferNoticeAction(`${row.course_title} ${row.detail}`, row.notice_type);
      const actionLabel = action === 'cancelled' ? '休講' : action === 'makeup' ? '補講' : '教室変更';
      cancelMatchedCourseNotices.push({
        id: `cancel_matched_${row.id}`,
        important: action === 'cancelled',
        category: 'course',
        tag: `履修中 · ${actionLabel}`,
        title: `【${actionLabel}】${row.course_title}`,
        time: row.target_date || '最新',
        detail: row.detail || `${matched.name}に関する${actionLabel}連絡です。`,
        courseTitle: row.course_title,
        sourceUrl: row.source_url ?? null,
        matchedCourseId: matched.id,
        noticeAction: action,
      });
    } else if (row.notice_type === 'academic') {
      cancelAcademicNotices.push({
        id: `cancel_academic_${row.id}`,
        important: /(休校|警報|暴風|台風|締切|試験)/.test(`${row.course_title} ${row.detail}`),
        category: 'university',
        tag: '大学公式',
        title: row.course_title,
        time: row.target_date || '最新',
        detail: row.detail || row.course_title,
        sourceUrl: row.source_url ?? null,
      });
    }
  }

  const localCourseAlerts = buildEnrolledCourseLocalNotices(enrolledCourses);

  const effectiveUniversity =
    uniNotices.length > 0 || cancelAcademicNotices.length > 0
      ? [...uniNotices, ...cancelAcademicNotices]
      : fallback.filter((n) => n.category === 'university');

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
  return deduped.sort((a, b) => Number(b.important) - Number(a.important)).slice(0, 12);
}
