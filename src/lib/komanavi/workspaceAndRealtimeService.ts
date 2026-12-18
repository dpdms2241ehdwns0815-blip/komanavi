import { dedupeOneTimeSystemMessages } from '@/lib/localChatMerge';
import { applyKakaoReinstallDmPolicy, getOrInitChatDeviceAnchorMs, type PolicyDmRoomMeta } from '@/lib/chatReinstallPolicy';
import { collectNonAnonymousAuthorIds, mapMaskedCommentRow, mapMaskedPostRow, type AuthorProfileLookup, type MaskedCommentRowInput, type MaskedPostRowInput } from '@/lib/anonymousAuthorMask';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import { formatChatBubbleTime } from '@/lib/chatTimestamp';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { OFFICIAL_BOARDS } from '@/data/constants';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { getCurrentSemester } from '@/config/appMode';
import { mapKomaDiscoveryProfile } from '@/lib/komaProfileMapper';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { decodeRemoteChatBody, decodeRemoteCircleBadge } from '@/lib/chatMessageEnvelope';
import { collapseConsecutiveTimetableCourses } from '@/lib/timetableSpan';
import { sortMessagesChronologically } from '@/lib/threadSort';
import { normalizeProvisionalStatus, normalizeVerificationTier } from '@/lib/freshmanAdmission';
import { normalizeConveniencePushPrefs } from '@/types/komanavi';
import type { AppNotificationItem, BoardDirectoryItem, CampusConveniencePushPrefs, CampusName, ChatMessage, CourseCategory, DmThread, DmThreadMember, GradeLabel, KomaPhotoItem, KomaProfile, KomaPurposeBadge, KomaSpecs, ProvisionalStatus, VerificationTier, NoticeItem, PlanCode, PostItem, TimetableCourse, UniversityName } from '@/types/komanavi';
import { fetchPublicUsersByIds } from '@/lib/komanavi/authProfileService';
import type { RemoteUserAppPrefs } from '@/lib/komanavi/authProfileService';
import { getUniversityId, getUniversityNameById, isMissingColumnPostgrestError } from '@/lib/komanavi/shared';
import { nextRealtimeChannelSeq } from '@/lib/komanavi/shared';
import { listRemoteChatInvitations, acceptRemoteChatInvitation } from '@/lib/komanavi/dmChatService';

export interface RemoteMyKomaProfile {
  photos: KomaPhotoItem[];
  konomiCards: string[];
  specs: KomaSpecs;
  gender?: '男性' | '女性' | '非公開';
  purposeBadge: KomaPurposeBadge;
  showGender?: boolean;
  showFaculty: boolean;
  showGrade: boolean;
  qa: Array<{ q: string; a: string }>;
}

export interface RemoteWorkspaceSnapshot {
  profile: {
    uni: UniversityName;
    nickname: string;
    customPhotoUrl: string | null;
    faculty: string;
    year: string;
    doodleIdx: number;
    exp: number;
    permLocation: boolean;
    permPush: boolean;
    adFreeContributor: boolean;
    initialSetupDone: boolean;
    selectedCampus: CampusName | null;
    favoriteStations: string[];
    favoriteLines: string[];
    firstPeriodReminder: boolean;
    academicNoticePush: boolean;
    conveniencePushPrefs: CampusConveniencePushPrefs;
    appPrefs: RemoteUserAppPrefs | null;
    verificationTier: VerificationTier;
    provisionalIntakeYear: number | null;
    acJpUpgradeDeadline: string | null;
    provisionalStatus: ProvisionalStatus;
  } | null;
  myKomaProfile?: RemoteMyKomaProfile | null;
  boardDirectory: BoardDirectoryItem[];
  notices: NoticeItem[];
  posts: PostItem[];
  syllabusCourses: SyllabusCourseEntry[];
  planIds: Partial<Record<PlanCode, string>>;
  plans: Record<PlanCode, TimetableCourse[]>;
  dmThreads: DmThread[];
  komaProfiles: KomaProfile[];
}

function mapNoticeCategory(category: string, isImportant: boolean, title?: string, campusCode?: string | null): string {
  if (category === 'transit') return isImportant ? '重要 · 交通' : '交通';
  if (category === 'course') return '履修中';
  if (category === 'circle') return 'サークル';
  if (category === 'university') {
    const cleanTitle = (title ?? '').trim();
    const code = (campusCode ?? '').trim().toLowerCase();
    if (code === 'cafeteria' || /^【(?:学食|生協食堂)】/.test(cleanTitle)) return '学食';
    if (code === 'academic_calendar' || /^【(?:学年暦|学事予定)】/.test(cleanTitle)) return '学年暦';
    if (code === 'shuttle' || /^【(?:シャトルバス|連絡バス|学内バス)】/.test(cleanTitle)) {
      return isImportant ? '重要 · バス' : 'シャトルバス';
    }
    if (code === 'campus_life' || /^【図書館】/.test(cleanTitle)) return '図書館';
    if (/^【(?:開館時間|学生生活|キャンパス案内)】/.test(cleanTitle)) return '学内案内';
    return '大学公式';
  }
  return 'お知らせ';
}

function formatRelativeJa(iso?: string | null): string {
  return formatNoticeRelativeDate(iso);
}

function formatNoticeTimestampJa(iso?: string | null): string {
  return formatNoticeRelativeDate(iso);
}

const BASE_USER_PROFILE_SELECT =
  'university_id, nickname, faculty, grade, doodle_no, avatar_type, custom_photo_key, exp_points, location_sharing_enabled, push_enabled, ad_free_until';
const EXTENDED_USER_PROFILE_SELECT = `${BASE_USER_PROFILE_SELECT}, initial_setup_done, selected_campus, favorite_stations, favorite_lines, first_period_reminder, academic_notice_push, app_prefs, verification_tier, provisional_intake_year, ac_jp_upgrade_deadline, provisional_status`;

type RemoteUserRow = {
  university_id: string | null;
  nickname: string;
  faculty: string;
  grade: string;
  doodle_no: number | null;
  avatar_type: string | null;
  custom_photo_key: string | null;
  exp_points: number | null;
  location_sharing_enabled: boolean | null;
  push_enabled: boolean | null;
  ad_free_until: string | null;
  initial_setup_done?: boolean | null;
  selected_campus?: string | null;
  favorite_stations?: string[] | null;
  favorite_lines?: string[] | null;
  first_period_reminder?: boolean | null;
  academic_notice_push?: boolean | null;
  app_prefs?: RemoteUserAppPrefs | null;
  verification_tier?: string | null;
  provisional_intake_year?: number | null;
  ac_jp_upgrade_deadline?: string | null;
  provisional_status?: string | null;
};

const VALID_KOMA_PURPOSE_BADGES = new Set<KomaPurposeBadge>([
  '学内交流',
  'ゼミ・研究仲間',
  'ごはん・カフェ仲間',
  'テスト勉強仲間',
  '趣味・サークル仲間',
  '空きコマ雑談',
]);

function mapRemoteMyKomaProfileRow(raw: Record<string, unknown> | null | undefined): RemoteMyKomaProfile | null {
  if (!raw || raw.is_active === false) return null;
  const rawPhotos = Array.isArray(raw.photos) ? raw.photos : [];
  const photos: KomaPhotoItem[] = rawPhotos
    .map((entry): KomaPhotoItem | null => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const rawUrl =
        typeof item.customUrl === 'string' && item.customUrl.trim()
          ? item.customUrl.trim()
          : typeof item.r2_key === 'string' && item.r2_key.trim()
            ? item.r2_key.trim()
            : '';
      const scene = (typeof item.scene === 'string' && item.scene.trim()
        ? item.scene.trim()
        : 'campus_coffee') as KomaPhotoItem['scene'];
      return {
        scene,
        caption: typeof item.caption === 'string' ? item.caption : '',
        ...(rawUrl ? { customUrl: rawUrl } : {}),
      };
    })
    .filter((p): p is KomaPhotoItem => Boolean(p));

  if (photos.length === 0) return null;

  const specsRaw = raw.specs && typeof raw.specs === 'object' ? (raw.specs as Record<string, unknown>) : {};
  const specStr = (key: keyof KomaSpecs, fallback = ''): string =>
    typeof specsRaw[key] === 'string' ? String(specsRaw[key]) : fallback;

  const rawPurpose = typeof specsRaw.purposeBadge === 'string' ? specsRaw.purposeBadge.trim() : '';
  const purposeBadge: KomaPurposeBadge = VALID_KOMA_PURPOSE_BADGES.has(rawPurpose as KomaPurposeBadge)
    ? (rawPurpose as KomaPurposeBadge)
    : '学内交流';

  const konomiPrimary = sanitizeStringArray(raw.konomi_cards);
  const konomiCards = konomiPrimary.length > 0 ? konomiPrimary : sanitizeStringArray(raw.tags);

  const qa = Array.isArray(raw.qa_answers)
    ? (raw.qa_answers as Array<Record<string, unknown>>)
        .map((item) => ({
          q: typeof item?.q === 'string' ? item.q : '',
          a: typeof item?.a === 'string' ? item.a : '',
        }))
        .filter((item) => item.q || item.a)
        .slice(0, 5)
    : [];

  return {
    photos,
    konomiCards,
    specs: {
      ...(typeof specsRaw.age === 'string' && specsRaw.age ? { age: specsRaw.age } : {}),
      birthplace: specStr('birthplace', ''),
      mbti: specStr('mbti', '未設定'),
      holiday: specStr('holiday', ''),
      meetPref: specStr('meetPref', ''),
      bio: specStr('bio', ''),
    },
    purposeBadge,
    showFaculty: typeof specsRaw.showFaculty === 'boolean' ? specsRaw.showFaculty : true,
    showGrade: typeof specsRaw.showGrade === 'boolean' ? specsRaw.showGrade : true,
    qa,
  };
}

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)));
}

export async function fetchRemoteWorkspace(
  userId: string,
  fallbackUni: UniversityName
): Promise<RemoteWorkspaceSnapshot | null> {
  if (!isSupabaseConfigured || !supabase) return null;

  let userRow: RemoteUserRow | null = null;
  const extendedUserRes = await supabase
    .from('users')
    .select(EXTENDED_USER_PROFILE_SELECT)
    .eq('id', userId)
    .maybeSingle();
  if (!extendedUserRes.error) {
    userRow = (extendedUserRes.data as RemoteUserRow | null) ?? null;
  } else if (isMissingColumnPostgrestError(extendedUserRes.error)) {
    const baseUserRes = await supabase
      .from('users')
      .select(BASE_USER_PROFILE_SELECT)
      .eq('id', userId)
      .maybeSingle();
    userRow = (baseUserRes.data as RemoteUserRow | null) ?? null;
  }

  const uniId = userRow?.university_id ?? getUniversityId(fallbackUni);
  const resolvedUni = getUniversityNameById(uniId);

  const pendingInvitations = await listRemoteChatInvitations();
  if (pendingInvitations.length > 0) {
    await Promise.all(
      pendingInvitations.map((inv) => acceptRemoteChatInvitation(inv.room_id))
    );
  }

  const [
    boardsRes,
    favsRes,
    noticesRes,
    postsRes,
    likesRes,
    reportsRes,
    plansRes,
    roomsRes,
    komaRes,
    komaLikesRes,
    pushTokensRes,
    myKomaRes,
  ] = await Promise.all([
    supabase
      .from('boards')
      .select('id, name, is_official, is_minor, sort_order')
      .eq('university_id', uniId)
      .order('sort_order', { ascending: true }),
    supabase.from('board_favorites').select('board_id, is_favorite, last_visited_at').eq('user_id', userId),
    supabase
      .from('university_notices')
      .select('id, category, is_important, title, body, published_at, course_id, course_title, source_url, campus_code, expires_at, metadata')
      .eq('university_id', uniId)
      .order('published_at', { ascending: false })
      .limit(20),
    supabase.rpc('get_masked_board_posts', {
      p_university_id: uniId,
      p_board_id: null,
      p_before_created_at: null,
      p_limit: 50,
    }),
    supabase.from('post_likes').select('post_id').eq('user_id', userId),
    supabase.from('post_reports').select('post_id').eq('reporter_id', userId),
    supabase
      .from('timetable_plans')
      .select('id, plan_code')
      .eq('user_id', userId)
      .eq('semester', getCurrentSemester()),
    supabase
      .from('chat_rooms')
      .select('id, room_type, title, circle_badge, created_at, is_anonymous_peer, peer_withdrawn')
      .eq('university_id', uniId)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase.rpc('get_komatomo_discovery_profiles'),
    supabase.from('komatomo_likes').select('to_user_id').eq('from_user_id', userId),
    supabase.from('push_tokens').select('favorite_stations, favorite_lines').eq('user_id', userId),
    supabase
      .from('komatomo_profiles')
      .select('user_id, university_id, is_active, photos, qa_answers, tags, konomi_cards, specs, gender')
      .eq('user_id', userId)
      .limit(1),
  ]);

  let resolvedMyKomaRow = Array.isArray(myKomaRes?.data)
    ? (myKomaRes.data[0] as Record<string, unknown> | undefined) ?? null
    : null;
  if (myKomaRes?.error && isMissingColumnPostgrestError(myKomaRes.error)) {
    const fallbackMyKomaRes = await supabase
      .from('komatomo_profiles')
      .select('user_id, university_id, is_active, photos, qa_answers, tags, konomi_cards, specs')
      .eq('user_id', userId)
      .limit(1);
    resolvedMyKomaRow = Array.isArray(fallbackMyKomaRes?.data)
      ? (fallbackMyKomaRes.data[0] as Record<string, unknown> | undefined) ?? null
      : null;
  }
  const myKomaProfile = mapRemoteMyKomaProfileRow(resolvedMyKomaRow);

  const favMap = new Map<string, { is_favorite: boolean; last_visited_at: string }>();
  for (const f of favsRes.data ?? []) {
    favMap.set(f.board_id, { is_favorite: f.is_favorite, last_visited_at: f.last_visited_at });
  }

  const boardNameById = new Map<string, string>();
  const existingBoardNames = new Set<string>();
  const boardDirectory: BoardDirectoryItem[] = (boardsRes.data ?? []).map((b) => {
    boardNameById.set(b.id, b.name);
    existingBoardNames.add(b.name.trim());
    const favEntry = favMap.get(b.id);
    return {
      id: b.id,
      name: b.name,
      minor: Boolean(b.is_minor),
      fav: favEntry ? Boolean(favEntry.is_favorite) : false,
    };
  });
  for (const officialName of OFFICIAL_BOARDS) {
    if (!existingBoardNames.has(officialName)) {
      boardDirectory.push({
        id: `official_${officialName}`,
        name: officialName,
        minor: false,
        fav: false,
      });
    }
  }

  const resolvedNoticeRows =
    noticesRes.error && isMissingColumnPostgrestError(noticesRes.error)
      ? (
          await supabase
            .from('university_notices')
            .select('id, category, is_important, title, body, published_at, course_id, course_title, source_url, campus_code, expires_at')
            .eq('university_id', uniId)
            .order('published_at', { ascending: false })
            .limit(20)
        ).data ?? []
      : noticesRes.data ?? [];

  const notices: NoticeItem[] = resolvedNoticeRows.map((n) => {
    const rawCat = String(n.category ?? 'university');
    const category: NoticeItem['category'] =
      rawCat === 'transit' || rawCat === 'university' || rawCat === 'course' || rawCat === 'circle'
        ? rawCat
        : 'university';
    const campusCode = (n as { campus_code?: string | null }).campus_code ?? null;
    const expiresAtIso = (n as { expires_at?: string | null }).expires_at ?? null;
    return {
      id: n.id,
      important: Boolean(n.is_important),
      tag: mapNoticeCategory(category, Boolean(n.is_important), n.title, campusCode),
      title: n.title,
      time: formatNoticeTimestampJa(n.published_at),
      detail: n.body,
      category,
      campusCode,
      expiresAtIso,
      courseId: (n as { course_id?: string | null }).course_id ?? null,
      courseTitle: (n as { course_title?: string | null }).course_title ?? null,
      sourceUrl: (n as { source_url?: string | null }).source_url ?? null,
      publishedAtIso: n.published_at ?? null,
      metadata: (n as { metadata?: Record<string, unknown> | null }).metadata ?? null,
    };
  });

  const rawPosts: MaskedPostRowInput[] =
    !postsRes.error && postsRes.data ? (postsRes.data as MaskedPostRowInput[]) : [];
  const postIds = rawPosts.map((p) => p.id);

  let rawComments: MaskedCommentRowInput[] = [];
  if (postIds.length > 0) {
    const rpcCommentsRes = await supabase.rpc('get_masked_post_comments', { p_post_ids: postIds });
    rawComments = !rpcCommentsRes.error
      ? ((rpcCommentsRes.data ?? []) as MaskedCommentRowInput[])
      : [];
  }

  // Strictly exclude `is_anonymous = true` rows from any `users` table lookup
  const authorIds = collectNonAnonymousAuthorIds([...rawPosts, ...rawComments]);

  const authorMap = new Map<string, AuthorProfileLookup>();
  if (authorIds.length > 0) {
    const authorsData = await fetchPublicUsersByIds(authorIds);
    for (const a of authorsData) {
      authorMap.set(a.id, { nickname: a.nickname, exp: a.exp_points ?? 0 });
    }
  }

  const likedPostSet = new Set((likesRes.data ?? []).map((l) => l.post_id));
  const reportedPostSet = new Set((reportsRes.data ?? []).map((r) => r.post_id));
  const commentsByPost = new Map<string, PostItem['comments']>();

  for (const c of rawComments) {
    const list = commentsByPost.get(c.post_id) ?? [];
    list.push(
      mapMaskedCommentRow({
        row: c,
        currentUserId: userId,
        authorMap,
        formatTime: formatRelativeJa,
        includeRankInAnonAuthor: true,
      })
    );
    commentsByPost.set(c.post_id, list);
  }

  const posts: PostItem[] = rawPosts.map((p) =>
    mapMaskedPostRow({
      row: p,
      boardName: boardNameById.get(p.board_id) ?? '何でも板',
      currentUserId: userId,
      authorMap,
      liked: likedPostSet.has(p.id),
      reportedByMe: reportedPostSet.has(p.id),
      comments: commentsByPost.get(p.id) ?? [],
      formatTime: formatRelativeJa,
      includeRankInAnonAuthor: true,
    })
  );

  const syllabusCourses: SyllabusCourseEntry[] =
    IS_DEMO_SEED_ENABLED && resolvedUni === '立命館大学' ? RITSUMEI_SYLLABUS : [];

  const planIds: Partial<Record<PlanCode, string>> = {};
  const plans: Record<PlanCode, TimetableCourse[]> = { A: [], B: [], C: [] };
  const planIdToCode = new Map<string, PlanCode>();
  for (const pl of plansRes.data ?? []) {
    const rawCode = String(pl.plan_code ?? '').toUpperCase();
    const code: PlanCode | null = rawCode === 'A' || rawCode === 'B' || rawCode === 'C' ? rawCode : null;
    if (code) {
      planIds[code] = pl.id;
      planIdToCode.set(pl.id, code);
    }
  }

  const remotePlanUuidList = Object.values(planIds).filter((v): v is string => Boolean(v));
  if (remotePlanUuidList.length > 0) {
    const primaryRes = await supabase
      .from('timetable_items')
      .select('id, plan_id, day_of_week, period, custom_title, custom_room, custom_prof, credits, color_idx, target_grade, actual_grade, absences, course_status, category, pass_fail, color_locked')
      .in('plan_id', remotePlanUuidList);

    const itemsData =
      primaryRes.error && !primaryRes.data
        ? (
            await supabase
              .from('timetable_items')
              .select('id, plan_id, day_of_week, period, custom_title, custom_room, custom_prof, credits, color_idx, target_grade, absences')
              .in('plan_id', remotePlanUuidList)
          ).data
        : primaryRes.data;

    for (const item of (itemsData ?? []) as Array<Record<string, unknown>>) {
      const code = planIdToCode.get(String(item.plan_id ?? ''));
      if (!code) continue;
      const rawStatus = String(item.course_status ?? 'normal');
      const status: TimetableCourse['status'] =
        rawStatus === 'cancelled' || rawStatus === 'makeup' ? rawStatus : 'normal';
      const rawCat = typeof item.category === 'string' ? item.category : '';
      const validCat = (['教養', '外国語', '専門必修', '専門選択', '自由'] as const).includes(rawCat as CourseCategory)
        ? (rawCat as CourseCategory)
        : undefined;
      plans[code].push({
        id: String(item.id),
        day: Number(item.day_of_week ?? 0),
        period: Number(item.period ?? 1),
        name: String(item.custom_title ?? ''),
        room: String(item.custom_room ?? '未定'),
        prof: String(item.custom_prof ?? '担当教員'),
        credits: Number(item.credits) || 2,
        colorIdx: Number(item.color_idx ?? 0),
        ...(typeof item.color_locked === 'boolean' ? { colorLocked: item.color_locked } : {}),
        grade: (item.target_grade as GradeLabel) ?? 'A+',
        ...(item.actual_grade ? { actualGrade: item.actual_grade as GradeLabel } : {}),
        ...(validCat ? { category: validCat } : {}),
        ...(typeof item.pass_fail === 'boolean' ? { passFail: item.pass_fail } : {}),
        absences: Number(item.absences ?? 0),
        status,
        examInfo: '期末試験・レポート',
        reviews: [],
      });
    }
    plans.A = collapseConsecutiveTimetableCourses(plans.A);
    plans.B = collapseConsecutiveTimetableCourses(plans.B);
    plans.C = collapseConsecutiveTimetableCourses(plans.C);
  }

  let resolvedRoomsData = (roomsRes.data ?? []) as Array<{
    id: string;
    room_type: string;
    title: string | null;
    circle_badge: string | null;
    created_at: string;
    is_anonymous_peer?: boolean | null;
    peer_withdrawn?: boolean | null;
  }>;
  if (roomsRes.error && isMissingColumnPostgrestError(roomsRes.error)) {
    const fallbackWithAnon = await supabase
      .from('chat_rooms')
      .select('id, room_type, title, circle_badge, created_at, is_anonymous_peer')
      .eq('university_id', uniId)
      .order('created_at', { ascending: false })
      .limit(20);
    if (fallbackWithAnon.error && isMissingColumnPostgrestError(fallbackWithAnon.error)) {
      const fallbackRoomsRes = await supabase
        .from('chat_rooms')
        .select('id, room_type, title, circle_badge, created_at')
        .eq('university_id', uniId)
        .order('created_at', { ascending: false })
        .limit(20);
      resolvedRoomsData = (fallbackRoomsRes.data ?? []) as typeof resolvedRoomsData;
    } else {
      resolvedRoomsData = (fallbackWithAnon.data ?? []) as typeof resolvedRoomsData;
    }
  }
  const roomsData = resolvedRoomsData;
  const anonymousPeerRoomIds = new Set(
    roomsData
      .filter(
        (r) =>
          Boolean(r.is_anonymous_peer) ||
          (r.room_type === 'dm' && typeof r.title === 'string' && r.title.startsWith('フリマ: '))
      )
      .map((r) => r.id)
  );
  const roomIds = roomsData.map((r) => r.id);
  type DmPeerStateRow = {
    room_id: string;
    active_peer_count: number;
    pending_invite_count: number;
    peer_withdrawn: boolean;
    peer_left_room?: boolean;
    peer_id?: string | null;
    peer_name?: string | null;
    peer_avatar_url?: string | null;
    peer_doodle_no?: number | null;
  };
  type RoomMemberSelectRow = {
    room_id: string;
    user_id: string;
    role: string | null;
    last_read_at?: string | null;
    history_cleared_at?: string | null;
  };
  const fetchRoomMembersRows = async (): Promise<{ data: RoomMemberSelectRow[] }> => {
    if (!supabase) return { data: [] };
    const res = await supabase
      .from('chat_members')
      .select('room_id, user_id, role, last_read_at, history_cleared_at')
      .in('room_id', roomIds);
    if (res.error && isMissingColumnPostgrestError(res.error)) {
      const fb = await supabase
        .from('chat_members')
        .select('room_id, user_id, role, last_read_at')
        .in('room_id', roomIds);
      return { data: (fb.data ?? []) as RoomMemberSelectRow[] };
    }
    return { data: (res.data ?? []) as RoomMemberSelectRow[] };
  };
  const [msgsRes, roomMembersRes, peerStatesRes] =
    roomIds.length > 0
      ? await Promise.all([
          supabase
            .from('messages')
            .select('id, room_id, sender_id, body, created_at')
            .in('room_id', roomIds)
            .order('created_at', { ascending: false })
            .limit(1000)
            .then((res) => ({
              ...res,
              data: Array.isArray(res.data) ? [...res.data].reverse() : res.data,
            })),
          fetchRoomMembersRows(),
          supabase
            .rpc('get_my_dm_room_peer_states', { p_room_ids: roomIds })
            .then((res) => (res.error ? { data: null } : res)),
        ])
      : [
          { data: [] as { id: string; room_id: string; sender_id: string; body: string | null; created_at: string }[] },
          { data: [] as RoomMemberSelectRow[] },
          { data: null as DmPeerStateRow[] | null },
        ];
  const peerStateByRoom = new Map<string, DmPeerStateRow>(
    Array.isArray(peerStatesRes?.data)
      ? (peerStatesRes.data as DmPeerStateRow[]).map((row) => [row.room_id, row])
      : []
  );

  const memberUserIds = Array.from(
    new Set(
      (roomMembersRes.data ?? [])
        .filter((m) => !(anonymousPeerRoomIds.has(m.room_id) && m.user_id !== userId))
        .map((m) => m.user_id)
        .filter((id): id is string => Boolean(id && /^[0-9a-f-]{36}$/i.test(id)))
    )
  );
  const memberProfiles =
    memberUserIds.length > 0 ? await fetchPublicUsersByIds(memberUserIds) : [];
  const memberProfileMap = new Map(memberProfiles.map((u) => [u.id, u]));

  const membersByRoom = new Map<string, DmThreadMember[]>();
  const managersByRoom = new Map<string, string[]>();
  const myLastReadAtByRoom = new Map<string, number>();
  const myClearedAtByRoom = new Map<string, number>();
  const peerLastReadAtByRoom = new Map<string, number>();
  for (const row of roomMembersRes.data ?? []) {
    const isAnonPeerRow = anonymousPeerRoomIds.has(row.room_id) && row.user_id !== userId;
    const prof = isAnonPeerRow ? undefined : memberProfileMap.get(row.user_id);
    const isWithdrawnMember = !isAnonPeerRow && row.user_id !== userId && !prof;
    const displayName = isAnonPeerRow
      ? 'フリマ出品者'
      : isWithdrawnMember
        ? '退会済みユーザー'
        : (prof?.nickname?.trim() || 'キャンパスメンバー');
    const isMgr = row.role === 'owner' || row.role === 'admin';
    const rawReadIso = typeof row.last_read_at === 'string' ? row.last_read_at : null;
    const readAtMs = rawReadIso ? Date.parse(rawReadIso) : 0;
    if (Number.isFinite(readAtMs) && readAtMs > 0) {
      if (row.user_id === userId) {
        myLastReadAtByRoom.set(row.room_id, Math.max(myLastReadAtByRoom.get(row.room_id) ?? 0, readAtMs));
      } else {
        peerLastReadAtByRoom.set(row.room_id, Math.max(peerLastReadAtByRoom.get(row.room_id) ?? 0, readAtMs));
      }
    }
    if (row.user_id === userId && typeof row.history_cleared_at === 'string') {
      const clearedAtMs = Date.parse(row.history_cleared_at);
      if (Number.isFinite(clearedAtMs) && clearedAtMs > 0) {
        myClearedAtByRoom.set(row.room_id, Math.max(myClearedAtByRoom.get(row.room_id) ?? 0, clearedAtMs));
      }
    }
    const list = membersByRoom.get(row.room_id) ?? [];
    list.push({
      id: isAnonPeerRow ? `anon_peer_${row.room_id}` : row.user_id,
      name: displayName,
      avatarUrl: isAnonPeerRow || isWithdrawnMember ? null : (prof?.custom_photo_key ?? null),
      sub: isAnonPeerRow ? 'フリマ取引' : isWithdrawnMember ? '退会したユーザー' : isMgr ? 'マネージャー' : 'メンバー',
      doodleIdx: isAnonPeerRow || isWithdrawnMember ? 0 : Math.max(0, Math.min(34, (prof?.doodle_no ?? 1) - 1)),
      role: isMgr ? 'manager' : 'member',
      ...(isWithdrawnMember ? { isWithdrawn: true } : {}),
    });
    membersByRoom.set(row.room_id, list);
    if (isMgr && !isAnonPeerRow && !isWithdrawnMember) {
      const mgrs = managersByRoom.get(row.room_id) ?? [];
      if (!mgrs.includes(displayName)) mgrs.push(displayName);
      managersByRoom.set(row.room_id, mgrs);
    }
  }

  const msgsByRoom = new Map<string, DmThread['messages']>();
  for (const m of msgsRes.data ?? []) {
    const myClearedAtMs = myClearedAtByRoom.get(m.room_id) ?? 0;
    if (myClearedAtMs > 0) {
      const msgTs = Date.parse(m.created_at);
      if (Number.isFinite(msgTs) && msgTs <= myClearedAtMs) {
        continue;
      }
    }
    const list = msgsByRoom.get(m.room_id) ?? [];
    const decoded = decodeRemoteChatBody(m.body);
    const isSystem = decoded.extra.from === 'system';
    const resolvedFrom: ChatMessage['from'] = isSystem
      ? 'system'
      : m.sender_id === userId
        ? 'me'
        : 'them';
    list.push({
      id: m.id,
      senderId: m.sender_id,
      text: decoded.text,
      ...decoded.extra,
      from: resolvedFrom,
      ...(isSystem ? {} : { deliveryStatus: 'sent' as const }),
      time: formatChatBubbleTime(m.created_at),
      createdAtIso: m.created_at,
    });
    msgsByRoom.set(m.room_id, list);
  }

  const dmRoomMetaById = new Map<string, PolicyDmRoomMeta>(
    roomsData.map((r) => [
      r.id,
      {
        createdAtIso: r.created_at,
        myLastReadAtMs: myLastReadAtByRoom.get(r.id) ?? 0,
        isAnonFleaRoom: anonymousPeerRoomIds.has(r.id),
      },
    ])
  );
  const rawDmThreads: DmThread[] = roomsData
    .filter((r) => r.room_type !== 'komatomo')
    .map((r, idx) => {
      const msgs = dedupeOneTimeSystemMessages(sortMessagesChronologically(msgsByRoom.get(r.id) ?? []));
      const cat: DmThread['category'] =
        r.room_type === 'circle' ? 'サークル' : r.room_type === 'notice' ? '公式・通知' : '友だち';
      const circleBadge = decodeRemoteCircleBadge(r.circle_badge);
      const lastMsgIso = msgs.length > 0 ? msgs[msgs.length - 1].createdAtIso ?? r.created_at : r.created_at;
      const roomMembers = membersByRoom.get(r.id);
      const managerNames = managersByRoom.get(r.id);
      const isAnonFleaRoom = anonymousPeerRoomIds.has(r.id);
      const peerState = peerStateByRoom.get(r.id);
      const activeDirectPeer =
        cat === '友だち' && !isAnonFleaRoom
          ? roomMembers?.find((member) => member.id !== userId)
          : undefined;
      const rpcDirectPeer: DmThreadMember | undefined =
        cat === '友だち' &&
        !isAnonFleaRoom &&
        !activeDirectPeer &&
        peerState &&
        !peerState.peer_withdrawn &&
        peerState.peer_name
          ? {
              id: peerState.peer_id ?? `peer_${r.id}`,
              name: peerState.peer_name,
              avatarUrl: peerState.peer_avatar_url ?? null,
              sub: '友だち',
              doodleIdx: Math.max(0, Math.min(34, (peerState.peer_doodle_no ?? 1) - 1)),
              role: 'member',
            }
          : undefined;
      const directPeer = activeDirectPeer ?? rpcDirectPeer;
      const resolvedMembers =
        rpcDirectPeer && roomMembers
          ? [...roomMembers, rpcDirectPeer]
          : roomMembers;
      const rawRoomTitle = typeof r.title === 'string' ? r.title.trim() : '';
      const hasLivePeerState = Boolean(
        peerState &&
          !peerState.peer_withdrawn &&
          (peerState.peer_name ||
            peerState.peer_id ||
            peerState.peer_left_room ||
            peerState.active_peer_count > 0 ||
            peerState.pending_invite_count > 0)
      );
      const isWithdrawnDm =
        cat === '友だち' &&
        !hasLivePeerState &&
        (Boolean(peerState?.peer_withdrawn) ||
          Boolean(r.peer_withdrawn) ||
          Boolean(directPeer?.isWithdrawn) ||
          (!isAnonFleaRoom &&
            !directPeer &&
            !peerState &&
            (msgs.some((m) => m.from === 'them') ||
              rawRoomTitle === '学生' ||
              rawRoomTitle === '退会済みユーザー' ||
              rawRoomTitle === '')));
      const myReadAtMs = myLastReadAtByRoom.get(r.id) ?? 0;
      const myClearedAtMs = myClearedAtByRoom.get(r.id) ?? 0;
      const peerReadAtMs = peerLastReadAtByRoom.get(r.id) ?? 0;
      let latestIncomingMs = 0;
      for (const msg of msgs) {
        if (msg.from !== 'them' || !msg.createdAtIso) continue;
        const ts = Date.parse(msg.createdAtIso);
        if (Number.isFinite(ts) && ts > latestIncomingMs) latestIncomingMs = ts;
      }
      return {
        id: r.id,
        ...(!isAnonFleaRoom && !isWithdrawnDm && directPeer?.id ? { profileId: directPeer.id } : {}),
        category: cat,
        name: isWithdrawnDm
          ? '退会済みユーザー'
          : isAnonFleaRoom
            ? (rawRoomTitle || 'フリマ出品者')
            : (directPeer?.name ?? (rawRoomTitle && rawRoomTitle !== '学生' ? rawRoomTitle : 'キャンパスチャット')),
        avatarUrl: isAnonFleaRoom || isWithdrawnDm ? null : (directPeer?.avatarUrl ?? null),
        sub: isWithdrawnDm
          ? '退会したユーザー'
          : isAnonFleaRoom
            ? 'フリマ取引'
            : circleBadge?.label ??
              (cat === 'サークル'
                ? resolvedMembers && resolvedMembers.length > 0
                  ? `メンバー: ${resolvedMembers.map((m) => m.name).join('・')}`
                  : 'グループチャット'
                : cat),
        doodleIdx: isWithdrawnDm ? 0 : (directPeer?.doodleIdx ?? (idx * 5) % 35),
        unread: Boolean(latestIncomingMs > 0 && latestIncomingMs > myReadAtMs),
        ...(isAnonFleaRoom ? { isAnonymousPeer: true } : {}),
        ...(isWithdrawnDm ? { peerWithdrawn: true } : {}),
        ...(peerReadAtMs > 0 ? { peerLastReadAtMs: peerReadAtMs } : {}),
        ...(myClearedAtMs > 0 ? { historyClearedAtMs: myClearedAtMs } : {}),
        time: formatNoticeRelativeDate(lastMsgIso),
        lastMessageAt: lastMsgIso,
        circleBadge,
        ...(resolvedMembers && resolvedMembers.length > 0 ? { members: resolvedMembers } : {}),
        ...(managerNames && managerNames.length > 0 ? { managerNames } : {}),
        messages: msgs,
      };
    });
  const chatDeviceAnchorMs = getOrInitChatDeviceAnchorMs(userId);
  const dmThreads: DmThread[] = applyKakaoReinstallDmPolicy({
    threads: rawDmThreads,
    metaByRoomId: dmRoomMetaById,
    anchorMs: chatDeviceAnchorMs,
  });

  const komaLikedSet = new Set((komaLikesRes.data ?? []).map((l) => l.to_user_id));
  const komaRows = (komaRes.data ?? []) as Array<{
    user_id: string;
    nickname: string | null;
    faculty: string | null;
    grade: string | null;
    doodle_no: number | null;
    photos: unknown;
    qa_answers: unknown;
    tags: unknown;
    specs?: Record<string, unknown> | null;
    gender?: string | null;
    free_slots?: unknown;
  }>;
  const komaPublicProfiles = komaRows.length > 0
    ? await fetchPublicUsersByIds(komaRows.map((row) => row.user_id))
    : [];
  const komaPublicProfileById = new Map(komaPublicProfiles.map((profile) => [profile.id, profile]));
  const komaProfiles: KomaProfile[] = komaRows.map((kp, idx) => {
    const accountProfile = komaPublicProfileById.get(kp.user_id);
    return mapKomaDiscoveryProfile({ ...kp, nickname: accountProfile?.nickname || kp.nickname, faculty: accountProfile?.faculty || kp.faculty, grade: accountProfile?.grade || kp.grade, doodle_no: accountProfile?.doodle_no ?? kp.doodle_no, custom_photo_key: accountProfile?.custom_photo_key, liked: komaLikedSet.has(kp.user_id), createdOrder: idx + 1 });
  });

  const pushTokenRows = Array.isArray(pushTokensRes?.data)
    ? (pushTokensRes.data as Array<{ favorite_stations?: unknown; favorite_lines?: unknown }>)
    : [];
  const pushTokenStations = sanitizeStringArray(pushTokenRows.flatMap((row) => (Array.isArray(row.favorite_stations) ? row.favorite_stations : [])));
  const pushTokenLines = sanitizeStringArray(pushTokenRows.flatMap((row) => (Array.isArray(row.favorite_lines) ? row.favorite_lines : [])));
  const userStations = sanitizeStringArray(userRow?.favorite_stations);
  const userLines = sanitizeStringArray(userRow?.favorite_lines);
  const resolvedFavoriteStations = userStations.length > 0 ? userStations : pushTokenStations;
  const resolvedFavoriteLines = userLines.length > 0 ? userLines : pushTokenLines;
  const remoteAppPrefs =
    userRow?.app_prefs && typeof userRow.app_prefs === 'object' ? (userRow.app_prefs as RemoteUserAppPrefs) : null;
  const hasRemoteCourses = plans.A.length + plans.B.length + plans.C.length > 0;
  const resolvedInitialSetupDone =
    typeof userRow?.initial_setup_done === 'boolean'
      ? userRow.initial_setup_done || hasRemoteCourses || resolvedFavoriteStations.length > 0 || resolvedFavoriteLines.length > 0
      : hasRemoteCourses || resolvedFavoriteStations.length > 0 || resolvedFavoriteLines.length > 0;
  const rawSelectedCampus =
    typeof userRow?.selected_campus === 'string' && userRow.selected_campus.trim()
      ? (userRow.selected_campus.trim() as CampusName)
      : remoteAppPrefs?.selectedCampus && typeof remoteAppPrefs.selectedCampus === 'string'
        ? remoteAppPrefs.selectedCampus
        : null;

  const resolvedProfileFaculty = (() => {
    const rowFac = typeof userRow?.faculty === 'string' ? userRow.faculty.trim() : '';
    if (rowFac && rowFac !== '未設定') return rowFac;
    const prefFac = typeof remoteAppPrefs?.faculty === 'string' ? remoteAppPrefs.faculty.trim() : '';
    if (prefFac && prefFac !== '未設定') return prefFac;
    return '';
  })();
  const resolvedProfileYear = (() => {
    const rowGrade = typeof userRow?.grade === 'string' ? userRow.grade.trim() : '';
    if (rowGrade) return rowGrade;
    const prefYear = typeof remoteAppPrefs?.year === 'string' ? remoteAppPrefs.year.trim() : '';
    return prefYear;
  })();

  return {
    profile: userRow
      ? {
          uni: resolvedUni,
          nickname: userRow.nickname,
          customPhotoUrl: userRow.custom_photo_key ?? null,
          faculty: resolvedProfileFaculty,
          year: resolvedProfileYear,
          doodleIdx: Math.max(0, Math.min(34, (userRow.doodle_no ?? 1) - 1)),
          exp: userRow.exp_points ?? 0,
          permLocation: Boolean(userRow.location_sharing_enabled),
          permPush: Boolean(userRow.push_enabled),
          adFreeContributor: Boolean(userRow.ad_free_until && new Date(userRow.ad_free_until) > new Date()),
          initialSetupDone: resolvedInitialSetupDone,
          selectedCampus: rawSelectedCampus,
          favoriteStations: resolvedFavoriteStations,
          favoriteLines: resolvedFavoriteLines,
          firstPeriodReminder:
            typeof userRow.first_period_reminder === 'boolean'
              ? userRow.first_period_reminder
              : typeof remoteAppPrefs?.firstPeriodReminder === 'boolean'
                ? remoteAppPrefs.firstPeriodReminder
                : true,
          academicNoticePush:
            typeof userRow.academic_notice_push === 'boolean'
              ? userRow.academic_notice_push
              : typeof remoteAppPrefs?.academicNoticePush === 'boolean'
                ? remoteAppPrefs.academicNoticePush
                : true,
          conveniencePushPrefs: normalizeConveniencePushPrefs(remoteAppPrefs?.convenienceNoticePush),
          appPrefs: remoteAppPrefs,
          verificationTier: normalizeVerificationTier(userRow.verification_tier),
          provisionalIntakeYear:
            typeof userRow.provisional_intake_year === 'number' ? userRow.provisional_intake_year : null,
          acJpUpgradeDeadline:
            typeof userRow.ac_jp_upgrade_deadline === 'string' ? userRow.ac_jp_upgrade_deadline : null,
          provisionalStatus: normalizeProvisionalStatus(userRow.provisional_status),
        }
      : null,
    boardDirectory,
    notices,
    posts,
    syllabusCourses,
    planIds,
    plans,
    dmThreads,
    komaProfiles,
    myKomaProfile,
  };
}

export async function toggleRemoteKomaLike(
  fromUserId: string,
  toUserId: string,
  liked: boolean,
  likeMessage?: string,
  isMutualMatch?: boolean
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  if (liked) {
    const { error } = await supabase
      .from('komatomo_likes')
      .upsert({ from_user_id: fromUserId, to_user_id: toUserId, ...(likeMessage ? { like_message: likeMessage } : {}) });
    if (!error) {
      void dispatchSocialPushEvent({
        eventType: isMutualMatch ? 'koma_match' : 'talk_request',
        targetUserId: toUserId,
        previewText: likeMessage,
      });
    }
  } else {
    await supabase.from('komatomo_likes').delete().eq('from_user_id', fromUserId).eq('to_user_id', toUserId);
  }
}

export interface RemoteUpdateEventInfo {
  table?: string;
  senderId?: string;
  roomId?: string;
}

export function subscribeRemoteUpdates(
  uni: UniversityName,
  onRefreshNeeded: (info?: RemoteUpdateEventInfo) => void,
  userId?: string | null
): () => void {
  if (!isSupabaseConfigured || !supabase) return () => {};
  const client = supabase;
  const uniId = getUniversityId(uni);
  const safeUid =
    typeof userId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)
      ? userId
      : null;

  let channel = client
    .channel(`komanavi-live-${uniId}-${safeUid ?? 'anon'}-${nextRealtimeChannelSeq()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'posts', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'boards', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'university_notices', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, () => onRefreshNeeded())
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'chat_rooms', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'course_reviews' }, () => onRefreshNeeded())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'course_ai_insights' }, () => onRefreshNeeded());

  if (safeUid) {
    channel = channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'timetable_plans', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'timetable_items' }, () => onRefreshNeeded())
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'board_favorites', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_members', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_invitations', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const row = payload?.new as { sender_id?: string; room_id?: string } | undefined;
        onRefreshNeeded({ table: 'messages', senderId: row?.sender_id, roomId: row?.room_id });
      })
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'komatomo_likes' }, () => onRefreshNeeded());
  }

  channel.subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

function isMessageInAppNotificationRow(row: Record<string, unknown>): boolean {
  const rawKind = String(row.kind ?? '').trim().toLowerCase();
  const sourceRef = typeof row.source_ref === 'string' ? row.source_ref.trim().toLowerCase() : '';
  const targetTab = typeof row.target_tab === 'number' ? row.target_tab : Number(row.target_tab);
  return (
    rawKind === 'dm' ||
    rawKind === 'koma_msg' ||
    rawKind === 'match' ||
    rawKind === 'chat' ||
    rawKind === 'message' ||
    rawKind === 'group_chat' ||
    rawKind === 'group_invite' ||
    rawKind === 'chat_invite' ||
    sourceRef.startsWith('dm:') ||
    sourceRef.startsWith('koma_dm:') ||
    sourceRef.startsWith('group:') ||
    sourceRef.startsWith('group_chat:') ||
    sourceRef.startsWith('chat:') ||
    sourceRef.startsWith('room:') ||
    sourceRef.startsWith('msg:') ||
    sourceRef.startsWith('message:') ||
    sourceRef.startsWith('talk_req:') ||
    sourceRef.startsWith('koma_match:') ||
    targetTab === 2
  );
}

function mapInAppNotificationRow(row: Record<string, unknown>): AppNotificationItem {
  const rawKind = String(row.kind ?? 'system');
  const allowedKinds: AppNotificationItem['kind'][] = [
    'reply',
    'match',
    'cancel',
    'verify',
    'system',
    'like',
    'footprint',
    'koma_msg',
  ];
  const kind = allowedKinds.includes(rawKind as AppNotificationItem['kind'])
    ? (rawKind as AppNotificationItem['kind'])
    : 'system';
  const sourceRef = typeof row.source_ref === 'string' ? row.source_ref.trim() : '';
  const targetPostId = sourceRef.match(/^post:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetThreadId = sourceRef.match(/^dm:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetGroupId = sourceRef.match(/^group:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetFeedId = sourceRef.match(/^feed:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetTicketId = sourceRef.match(/^ticket:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const createdAtIso = row.created_at ? String(row.created_at) : null;
  return {
    id: String(row.id),
    ...(sourceRef ? { sourceRef } : {}),
    kind,
    title: String(row.title ?? ''),
    body: String(row.body ?? ''),
    time: formatNoticeRelativeDate(createdAtIso),
    createdAtIso,
    read: Boolean(row.is_read),
    targetTab:
      typeof row.target_tab === 'number'
        ? row.target_tab
        : targetFeedId
          ? 4
          : targetTicketId
            ? 0
            : undefined,
    targetPostId,
    targetThreadId,
    targetGroupId,
    targetFeedId,
    targetTicketId,
  };
}

export async function fetchInAppNotifications(userId: string): Promise<AppNotificationItem[]> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return [];
  try {
    const { data, error } = await supabase
      .from('in_app_notifications')
      .select('id, kind, title, body, is_read, target_tab, source_ref, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error || !Array.isArray(data)) return [];
    return data
      .filter((r) => !isMessageInAppNotificationRow(r as Record<string, unknown>))
      .map((r) => mapInAppNotificationRow(r as Record<string, unknown>));
  } catch {
    return [];
  }
}

export async function insertInAppNotification(params: {
  userId: string;
  kind: AppNotificationItem['kind'];
  title: string;
  body: string;
  targetTab?: number;
  sourceRef?: string;
}): Promise<AppNotificationItem | null> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(params.userId)) return null;
  try {
    if (params.sourceRef) {
      const { data: existing } = await supabase
        .from('in_app_notifications')
        .select('id, kind, title, body, is_read, target_tab, source_ref, created_at')
        .eq('user_id', params.userId)
        .eq('source_ref', params.sourceRef)
        .limit(1)
        .maybeSingle();
      if (existing?.id) return mapInAppNotificationRow(existing as Record<string, unknown>);
    }
    const { data, error } = await supabase
      .from('in_app_notifications')
      .insert({
        user_id: params.userId,
        kind: params.kind,
        title: params.title,
        body: params.body,
        target_tab: params.targetTab ?? null,
        source_ref: params.sourceRef ?? null,
        is_read: false,
      })
      .select('id, kind, title, body, is_read, target_tab, source_ref, created_at')
      .single();
    if (error || !data) return null;
    return mapInAppNotificationRow(data as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function markInAppNotificationReadRemote(notificationId: string, userId: string): Promise<void> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !/^[0-9a-f-]{36}$/i.test(userId) ||
    !/^[0-9a-f-]{36}$/i.test(notificationId)
  ) {
    return;
  }
  try {
    await supabase
      .from('in_app_notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('user_id', userId);
  } catch {
    // ignore
  }
}

export async function markAllInAppNotificationsReadRemote(userId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return;
  try {
    await supabase
      .from('in_app_notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);
  } catch {
    // ignore
  }
}

export async function deleteInAppNotificationRemote(notificationId: string, userId: string): Promise<void> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !/^[0-9a-f-]{36}$/i.test(userId) ||
    !/^[0-9a-f-]{36}$/i.test(notificationId)
  ) {
    return;
  }
  try {
    await supabase
      .from('in_app_notifications')
      .delete()
      .eq('id', notificationId)
      .eq('user_id', userId);
  } catch {
    // ignore
  }
}

export async function deleteAllInAppNotificationsRemote(userId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return;
  try {
    await supabase
      .from('in_app_notifications')
      .delete()
      .eq('user_id', userId);
  } catch {
    // ignore
  }
}

export function subscribeInAppNotifications(
  userId: string,
  onNewNotification: (item: AppNotificationItem) => void
): () => void {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return () => {};
  const client = supabase;
  const ch = client
    .channel(`komanavi-inapp-notif-${userId}-${nextRealtimeChannelSeq()}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'in_app_notifications', filter: `user_id=eq.${userId}` },
      (payload) => {
        if (payload.new && typeof payload.new === 'object') {
          const row = payload.new as Record<string, unknown>;
          if (isMessageInAppNotificationRow(row)) return;
          onNewNotification(mapInAppNotificationRow(row));
        }
      }
    )
    .subscribe();
  return () => {
    void client.removeChannel(ch);
  };
}

export async function applyRemoteOfficialAccount(params: {
  userId: string | null;
  uni: UniversityName;
  organizationName: string;
  departmentRole: string;
  officialEmail: string;
  badgeTier: 'official_verified' | 'club_certified';
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.from('university_official_accounts').insert({
    university_id: getUniversityId(params.uni),
    admin_user_id: params.userId,
    organization_name: params.organizationName,
    department_role: params.departmentRole,
    official_email: params.officialEmail,
    badge_tier: params.badgeTier,
  });
  if (error) throw new Error(error.message);
}
