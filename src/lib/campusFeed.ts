/**
 * KomaTomo Campus Feed, Profile Grid & 1-Shot Talk Request Domain Logic
 *
 * - Stories removed per user directive; focused on KomaNavi-style editorial photo/text feed + 3+ group links + spot filtering.
 * - Talk Request purpose tag starts EMPTY ('') and MUST be explicitly selected.
 * - Zero external imports so Node 26 unit tests verify every invariant directly.
 */

export type CampusFeedCategory =
  | '日常・スナップ'
  | 'カフェ・学食'
  | '勉強・ゼミ'
  | '就活・資格'
  | 'サークル・趣味'
  | '交流';

export type IcebreakerPurposeTag =
  | '学食・ランチ'
  | '空きコマカフェ'
  | '試験・レポート'
  | '就活・ES相談'
  | '趣味・サークル'
  | '交流';

export type PhotoFilterPreset = 'none' | 'mono' | 'film' | 'vivid';

export const CAMPUS_FEED_CATEGORIES: CampusFeedCategory[] = [
  '日常・スナップ',
  'カフェ・学食',
  '勉強・ゼミ',
  '就活・資格',
  'サークル・趣味',
  '交流',
];

export const ICEBREAKER_PURPOSE_TAGS: IcebreakerPurposeTag[] = [
  '学食・ランチ',
  '空きコマカフェ',
  '試験・レポート',
  '就活・ES相談',
  '趣味・サークル',
  '交流',
];

export const MAX_DAILY_ICEBREAKERS = 3;

export interface CampusFeedComment {
  id: string;
  authorId?: string;
  authorName: string;
  authorMeta: string;
  authorDoodleIdx?: number;
  authorAvatarUrl?: string | null;
  text: string;
  time: string;
  createdAtIso?: string;
  parentCommentId?: string;
  replyToAuthorName?: string;
}

export interface CampusFeedPost {
  id: string;
  universityName: string;
  authorId: string;
  authorName: string;
  authorFaculty: string;
  authorYear: string;
  authorDoodleIdx: number;
  authorAvatarUrl?: string;
  authorBio?: string;
  authorLifeStyle?: string;
  authorTemp: number;
  category: CampusFeedCategory;
  caption: string;
  photoUrl?: string;
  photoUrls?: string[];
  filterPreset?: PhotoFilterPreset;
  photoScene?: 'campus_coffee' | 'library_desk' | 'sunset_walk' | 'studio_camera' | 'circle_stage';
  spotLabel?: string;
  freePeriodLabel?: string;
  linkedGroupId?: string;
  linkedGroupTitle?: string;
  tags: string[];
  createdAt: string;
  createdAtIso?: string;
  likeCount?: number;
  likedByMe?: boolean;
  bookmarked?: boolean;
  hiddenByMe?: boolean;
  reportCount?: number;
  comments: CampusFeedComment[];
}

export interface CampusIcebreakerRequest {
  id: string;
  targetAuthorId: string;
  targetAuthorName: string;
  purpose: IcebreakerPurposeTag;
  message: string;
  status: 'pending' | 'accepted' | 'declined';
  declinedAt?: string;
  createdDateKey: string;
  createdAt: string;
}

const ICEBREAKER_VALID_MS = 3 * 24 * 60 * 60 * 1000;
const ICEBREAKER_REJECT_BLOCK_MS = 30 * 24 * 60 * 60 * 1000;

function formatCooldownRemainingJa(remainingMs: number): string {
  const days = Math.floor(Math.max(0, remainingMs) / 86_400_000);
  if (days >= 1) return `あと${days}日`;
  const hours = Math.max(1, Math.ceil(Math.max(0, remainingMs) / 3_600_000));
  return `あと${hours}時間`;
}

const FEED_SAFETY_RULES: Array<{ re: RegExp; message: string }> = [
  {
    re: /(パパ活|ママ活|援助交際|援交|ワンナイト|セフレ|裏垢|大人あり|プチあり|ホテル直行|彼氏募集|彼女募集|恋人募集|恋愛目的|婚活|デート相手)/i,
    message: '恋愛・出会い・不適切な交際を目的とする投稿・メッセージは規約により禁止されています。',
  },
  {
    re: /(マルチ商法|ネットワークビジネス|投資勧誘|副業案件|必ず儲かる|日給\d+万|口座買取|闇バイト)/i,
    message: '勧誘・副業・金融トラブルの恐れがある内容は送信できません。',
  },
  {
    re: /(line\s*(id|交換)|カカオ|telegram|テレグラム|0[789]0-?\d{4}-?\d{4})/i,
    message: '初回連絡での外部連絡先（LINE ID・電話番号等）の記載は安全のためブロックされています。',
  },
];

export function checkCampusFeedSafety(text: string): { ok: true } | { ok: false; error: string } {
  const clean = (text ?? '').trim();
  for (const rule of FEED_SAFETY_RULES) {
    if (rule.re.test(clean)) {
      return { ok: false, error: rule.message };
    }
  }
  return { ok: true };
}

export function validateCampusFeedPostDraft(input: {
  caption: string;
  hasPhoto?: boolean;
  category?: CampusFeedCategory;
  tags?: string[];
  maxLength?: number;
}): { ok: true } | { ok: false; code: string; error: string } {
  const caption = (input.caption ?? '').trim();
  const visibleCaption = caption.replace(/\r?\n?\[\[img:\d+\]\]\r?\n?/g, '\n').trim();
  const minLen = input.hasPhoto ? 1 : 2;
  const maxLen = Math.max(20, input.maxLength ?? 500);
  if (caption.length < minLen || visibleCaption.length > maxLen || caption.length > 500) {
    return {
      ok: false,
      code: 'INVALID_CAPTION_LENGTH',
      error: input.hasPhoto
        ? `キャプションは1〜${maxLen}文字で入力してください。`
        : `本文は2〜${maxLen}文字で入力してください。`,
    };
  }
  const combined = `${visibleCaption} ${(input.tags ?? []).join(' ')}`;
  const safety = checkCampusFeedSafety(combined);
  if (!safety.ok) {
    return { ok: false, code: 'SAFETY_POLICY_VIOLATION', error: safety.error };
  }
  return { ok: true };
}

export function validateIcebreakerRequest(input: {
  targetAuthorId: string;
  purpose?: IcebreakerPurposeTag | '';
  message: string;
  existingRequests: CampusIcebreakerRequest[];
  todayDateKey: string;
  isMaster?: boolean;
}): { ok: true } | { ok: false; code: string; error: string } {
  const msg = (input.message ?? '').trim();
  if (msg.length > 180) {
    return {
      ok: false,
      code: 'INVALID_MESSAGE_LENGTH',
      error: 'メッセージは180文字以内で入力してください。',
    };
  }

  if (msg.length > 0) {
    const safety = checkCampusFeedSafety(msg);
    if (!safety.ok) {
      return { ok: false, code: 'SAFETY_POLICY_VIOLATION', error: safety.error };
    }
  }

  const nowMs = Date.now();
  const declinedForTarget = input.existingRequests.find((r) => {
    if (r.targetAuthorId !== input.targetAuthorId || r.status !== 'declined') return false;
    const ts = Date.parse(r.declinedAt || r.createdAt || '');
    return !Number.isFinite(ts) || nowMs - ts < ICEBREAKER_REJECT_BLOCK_MS;
  });
  if (declinedForTarget) {
    const ts = Date.parse(declinedForTarget.declinedAt || declinedForTarget.createdAt || '');
    const remaining = Number.isFinite(ts) ? ts + ICEBREAKER_REJECT_BLOCK_MS - nowMs : ICEBREAKER_REJECT_BLOCK_MS;
    return {
      ok: false,
      code: 'REJECT_COOLDOWN_30D',
      error: `相手に辞退されたため1ヶ月間は再申請できません（${formatCooldownRemainingJa(remaining)}）。`,
    };
  }

  const hasPending = input.existingRequests.some((r) => {
    if (r.targetAuthorId !== input.targetAuthorId) return false;
    if (r.status === 'pending') {
      const ts = Date.parse(r.createdAt || '');
      return !Number.isFinite(ts) || nowMs - ts < ICEBREAKER_VALID_MS;
    }
    return false;
  });
  if (hasPending) {
    return {
      ok: false,
      code: 'DUPLICATE_PENDING_REQUEST',
      error: 'この相手には有効期限3日間のトークリクエストを送信済みです（承認されるか3日経過後に再送可能）。',
    };
  }

  const recentlySent = input.existingRequests.find((r) => {
    if (r.targetAuthorId !== input.targetAuthorId || r.status === 'accepted') return false;
    const ts = Date.parse(r.createdAt || '');
    return Number.isFinite(ts) && nowMs - ts < ICEBREAKER_VALID_MS;
  });
  if (recentlySent) {
    const ts = Date.parse(recentlySent.createdAt || '');
    const remaining = ts + ICEBREAKER_VALID_MS - nowMs;
    return {
      ok: false,
      code: 'SENT_COOLDOWN_3D',
      error: `同じ相手へのリクエストは3日間に1回までです（${formatCooldownRemainingJa(remaining)}）。`,
    };
  }

  const sentToday = input.existingRequests.filter((r) => r.createdDateKey === input.todayDateKey).length;
  if (!input.isMaster && sentToday >= MAX_DAILY_ICEBREAKERS) {
    return {
      ok: false,
      code: 'DAILY_LIMIT_REACHED',
      error: `安全対策のため、トークリクエストは1日${MAX_DAILY_ICEBREAKERS}回までです。明日また送れます。`,
    };
  }

  return { ok: true };
}

export function buildDefaultCampusFeedPosts(universityName: string): CampusFeedPost[] {
  const u = universityName || 'キャンパス';
  return [
    {
      id: `feed_snap_${u}`,
      universityName: u,
      authorId: 'peer_ren',
      authorName: 'れん',
      authorFaculty: '情報理工学部',
      authorYear: '2回生',
      authorDoodleIdx: 34,
      authorBio: 'フィルムカメラと珈琲と深夜コーディングが好きです。放課後に散歩スナップ撮ってます。',
      authorLifeStyle: '学食・カフェでのんびり派',
      authorTemp: 37.6,
      category: 'カフェ・学食',
      caption:
        '3限空きのハンドドリップ休憩。キャンパスの木漏れ日がすごく綺麗だったのでフィルム風で1枚。コーヒー好き・カメラ好きの人いたら気軽にコメントください！',
      photoScene: 'campus_coffee',
      spotLabel: '正門前ロースタリー',
      linkedGroupId: 'cg_hobby_photo',
      linkedGroupTitle: 'カメラ・建築散歩・コーヒー好きの放課後サークル',
      tags: ['カフェ巡り・珈琲', '写真・フィルムカメラ', '空きコマ日常'],
      createdAt: '24分前',
      comments: [
        {
          id: 'fc_0',
          authorName: 'みお',
          authorMeta: '国関3回生',
          text: 'ここのラテ美味しいですよね！今度おすすめ豆教えてください',
          time: '10分前',
        },
      ],
    },
    {
      id: `feed_study_${u}`,
      universityName: u,
      authorId: 'peer_haruka',
      authorName: 'はるか',
      authorFaculty: '法学部',
      authorYear: '3回生',
      authorDoodleIdx: 26,
      authorBio: '憲法・行政法ゼミ所属。空きコマはだいたい中央図書館か生協カフェにいます！',
      authorLifeStyle: '図書館で静かに作業派',
      authorTemp: 38.0,
      category: '勉強・ゼミ',
      caption:
        '来週の憲法Iレポートに向けて判例百選まとめ完了！同じ授業履修してる人や法学部の人、参考文献の相談とか気軽にどうぞ！',
      photoScene: 'library_desk',
      spotLabel: `${u} 中央図書館 3F`,
      linkedGroupId: 'cg_study_lib',
      linkedGroupTitle: '水曜3限 空きコマ図書館もくもく勉強会',
      tags: ['期末試験・過去問対策', 'レポート・論文執筆', '図書館派'],
      createdAt: '1時間前',
      comments: [
        {
          id: 'fc_1',
          authorName: 'けんと',
          authorMeta: '法2回生',
          text: '判例まとめすごいです！4限終わりに図書館行きます',
          time: '45分前',
        },
      ],
    },
    {
      id: `feed_sky_${u}`,
      universityName: u,
      authorId: 'peer_mio',
      authorName: 'みお',
      authorFaculty: '国際関係学部',
      authorYear: '3回生',
      authorDoodleIdx: 18,
      authorBio: '英語ディベート＆海外バックパック旅行。TOEIC・就活仲間いつでも歓迎です。',
      authorLifeStyle: 'フットワーク軽め・当日合流OK',
      authorTemp: 38.2,
      category: '日常・スナップ',
      caption: '5限終わりのキャンパス夕焼けが綺麗すぎた！今週もお疲れさまでした！',
      photoScene: 'sunset_walk',
      spotLabel: '時計台前広場',
      tags: ['キャンパス日常', '夕焼け', '放課後'],
      createdAt: '3時間前',
      comments: [],
    },
    {
      id: `feed_circle_${u}`,
      universityName: u,
      authorId: 'peer_taichi',
      authorName: 'たいち',
      authorFaculty: '経営学部',
      authorYear: '2回生',
      authorDoodleIdx: 4,
      authorBio: 'アコースティック軽音＆ゆるランサークル代表。初心者・見学いつでも大歓迎！',
      authorLifeStyle: '放課後はサークル・部活中心',
      authorTemp: 37.4,
      category: 'サークル・趣味',
      caption:
        '今週金曜16:40〜学生会館B1でアコースティック練習会やります！見学だけ・楽器なしでも大歓迎！現在5名集まってます。',
      photoScene: 'circle_stage',
      spotLabel: '学生会館 B1 スタジオ',
      tags: ['学内サークル・インカレ', '音楽・バンド', '新歓'],
      createdAt: '5時間前',
      comments: [],
    },
    {
      id: `feed_career_${u}`,
      universityName: u,
      authorId: 'peer_daiki',
      authorName: 'だいき',
      authorFaculty: '政策科学部',
      authorYear: '3回生',
      authorDoodleIdx: 15,
      authorBio: '28卒就活とゼミ調査並行中。ES添削や模擬GDの練習仲間を増やしたいです！',
      authorLifeStyle: 'キャリアセンター・図書館派',
      authorTemp: 37.9,
      category: '就活・資格',
      caption:
        '冬インターンのES提出前にキャリアセンターで添削してもらったら、ガクチカの結論の書き方が一気にスッキリしました！28卒で模擬GD練習したい人いませんか？',
      photoScene: 'library_desk',
      spotLabel: 'キャリアセンター前ラウンジ',
      linkedGroupId: 'cg_career_es',
      linkedGroupTitle: '27卒・28卒 ES添削＆インターン情報モイム',
      tags: ['就活・インターン', 'ES添削', '28卒'],
      createdAt: '6時間前',
      comments: [
        {
          id: 'fc_2',
          authorName: 'あおい',
          authorMeta: '国関3回生',
          text: '金曜夕方の模擬GD練習、参加したいです！',
          time: '4時間前',
        },
      ],
    },
    {
      id: `feed_lunch_${u}`,
      universityName: u,
      authorId: 'peer_sakura',
      authorName: 'さくら',
      authorFaculty: '産業社会学部',
      authorYear: '1回生',
      authorDoodleIdx: 22,
      authorBio: '1回生です！京都の純喫茶めぐりと空きコマカフェが好きです。',
      authorLifeStyle: '学食・カフェでのんびり派',
      authorTemp: 37.5,
      category: 'カフェ・学食',
      caption:
        '生協カフェの抹茶ラテとベーグルで2限後のエネルギー補給🍵 1回生でも入りやすいカフェ巡りグループ作れたらいいなと思ってます！',
      photoScene: 'campus_coffee',
      spotLabel: '生協カフェテラス',
      linkedGroupId: 'cg_lunch_cafe',
      linkedGroupTitle: '昼休み学食＆キャンパス周辺カフェ開拓隊',
      tags: ['抹茶ラテ', '1回生', '生協カフェ'],
      createdAt: '7時間前',
      comments: [],
    },
    {
      id: `feed_exam_${u}`,
      universityName: u,
      authorId: 'peer_souta',
      authorName: 'そうた',
      authorFaculty: '映像学部',
      authorYear: '2回生',
      authorDoodleIdx: 29,
      authorBio: '映画・音楽・絵コンテ制作。水曜3限空きコマです！',
      authorLifeStyle: '空きコマ雑談・作業派',
      authorTemp: 38.1,
      category: '勉強・ゼミ',
      caption:
        '水曜3限の空きコマ、図書館のグループ学習室で動画編集とレポート同時進行中🎬 同じ時間に空きコマある人おつかれさまです！',
      photoScene: 'studio_camera',
      spotLabel: `${u} 映像スタジオ棟`,
      tags: ['水曜3限', '映像課題', '空きコマ'],
      createdAt: '昨日',
      comments: [
        {
          id: 'fc_3',
          authorName: 'ひなた',
          authorMeta: '経済2回生',
          text: '水曜3限こっちも空きコマです！課題お互いがんばりましょ〜',
          time: '昨日',
        },
      ],
    },
    {
      id: `feed_run_${u}`,
      universityName: u,
      authorId: 'peer_kenta',
      authorName: 'けんた',
      authorFaculty: '経済学部',
      authorYear: '2回生',
      authorDoodleIdx: 27,
      authorBio: 'マクロ経済と夕方ランニング。空きコマに図書館います。',
      authorLifeStyle: '夕方スポーツ・運動派',
      authorTemp: 37.7,
      category: '日常・スナップ',
      caption:
        '5限終わりに鴨川沿いを5kmランニングしてきた！涼しくて気持ちよかった〜。テスト前のリフレッシュに最高です🏃',
      photoScene: 'sunset_walk',
      spotLabel: '鴨川・出町柳周辺',
      linkedGroupId: 'cg_run_sports',
      linkedGroupTitle: '放課後ゆるラン＆体育館バドミントン部',
      tags: ['ランニング', '放課後リフレッシュ', '運動'],
      createdAt: '昨日',
      comments: [],
    },
  ];
}

const FEED_STORAGE_PREFIX = 'komanavi_campus_feed_v3_';
const ICEBREAKER_STORAGE_PREFIX = 'komanavi_icebreakers_v1_';
const DEMO_FEED_ID_PREFIXES = [
  'feed_snap_',
  'feed_study_',
  'feed_sky_',
  'feed_circle_',
  'feed_career_',
  'feed_lunch_',
  'feed_exam_',
  'feed_run_',
  'feed_qa_',
  'qa_pulse_',
];

export function isDemoFeedEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_DEMO_SEED === 'true';
}

export function isDemoCampusFeedPostId(id: string): boolean {
  return DEMO_FEED_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}

export function loadCampusFeedPosts(
  universityName: string,
  allowDemo: boolean = isDemoFeedEnabled()
): CampusFeedPost[] {
  const defaults = allowDemo ? buildDefaultCampusFeedPosts(universityName) : [];
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(`${FEED_STORAGE_PREFIX}${universityName}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const list = (parsed as CampusFeedPost[]).filter((p) =>
        allowDemo ? true : !isDemoCampusFeedPostId(p.id)
      );
      if (list.length > 0) return list;
    }
  } catch {
    // ignore
  }
  return defaults;
}

export function saveCampusFeedPosts(universityName: string, posts: CampusFeedPost[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${FEED_STORAGE_PREFIX}${universityName}`, JSON.stringify(posts.slice(0, 60)));
  } catch {
    // ignore
  }
}

export function loadIcebreakerRequests(userId: string): CampusIcebreakerRequest[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${ICEBREAKER_STORAGE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as CampusIcebreakerRequest[];
  } catch {
    // ignore
  }
  return [];
}

export function saveIcebreakerRequests(userId: string, requests: CampusIcebreakerRequest[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${ICEBREAKER_STORAGE_PREFIX}${userId}`, JSON.stringify(requests.slice(0, 100)));
  } catch {
    // ignore
  }
}

// Keep stored categories intact when combining topics in legacy/DB records.
export function feedTopic(category: CampusFeedCategory): CampusFeedCategory {
  return category === '交流' ? '日常・スナップ' : category;
}
export const FEED_TOPICS = Array.from(new Set(CAMPUS_FEED_CATEGORIES.map(feedTopic)));
export const FEED_FILTERS = ['すべて', 'おすすめ', 'フォロー中'] as const;
export type FeedFilter = typeof FEED_FILTERS[number] | '保存済み';

export function scoreRecommendedFeedPost(
  post: CampusFeedPost,
  followingIds: ReadonlySet<string>,
  nowMs: number
): number {
  const hasPhoto = Boolean(post.photoUrl || (post.photoUrls && post.photoUrls.length > 0));
  const createdMs = post.createdAtIso ? Date.parse(post.createdAtIso) : NaN;
  const ageHours = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 3_600_000) : 24;
  const recencyScore = 48 / (1 + ageHours / 12);
  const engagementScore =
    post.comments.length * 4 +
    (hasPhoto ? 6 : 0) +
    (post.linkedGroupId ? 3 : 0) +
    (post.spotLabel ? 2 : 0) +
    Math.min(post.tags.length, 3) +
    (followingIds.has(post.authorId) ? 3 : 0);
  return recencyScore + engagementScore;
}

const DEFAULT_PERIOD_WINDOWS: ReadonlyArray<readonly [string, string]> = [
  ['09:00', '10:30'],
  ['10:40', '12:10'],
  ['13:00', '14:30'],
  ['14:40', '16:10'],
  ['16:20', '17:50'],
  ['18:00', '19:30'],
];

const FREE_PERIOD_TAG_PREFIX = '__akikoma:';
const FREE_PERIOD_LABEL_RE = /^(\d{1,2}限空き)$/;

function parseHmMinutes(hm: string): number {
  const [hStr, mStr] = hm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

export interface FreePeriodCourseSlotInput {
  day: number;
  period: number;
  spanPeriods?: number;
}

export interface CurrentFreePeriodMatch {
  dayIndex: number;
  periodNum: number;
  label: string;
}

/**
 * Determines if the student is currently in a scheduled university class period (JST)
 * with no course scheduled (accounting for multi-period `spanPeriods`).
 */
export function resolveCurrentFreePeriodSlot(params: {
  courses: ReadonlyArray<FreePeriodCourseSlotInput>;
  classHours?: ReadonlyArray<readonly [string, string]>;
  nowMs?: number;
}): CurrentFreePeriodMatch | null {
  const nowMs = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const jstDate = new Date(nowMs + 9 * 3_600_000);
  const utcDay = jstDate.getUTCDay(); // 0 = Sun, 1 = Mon .. 6 = Sat
  if (utcDay === 0) return null;
  const dayIndex = utcDay - 1;
  // Saturday only counts as campus free period when the student actually attends Saturday classes
  if (dayIndex === 5 && !params.courses.some((c) => c.day === 5)) {
    return null;
  }

  const windows = params.classHours && params.classHours.length > 0 ? params.classHours : DEFAULT_PERIOD_WINDOWS;
  const curMinutes = jstDate.getUTCHours() * 60 + jstDate.getUTCMinutes();

  let activePeriodNum: number | null = null;
  for (let i = 0; i < windows.length; i++) {
    const startMin = parseHmMinutes(windows[i][0]);
    const endMin = parseHmMinutes(windows[i][1]);
    if (startMin >= 0 && endMin >= startMin && curMinutes >= startMin && curMinutes <= endMin) {
      activePeriodNum = i + 1;
      break;
    }
  }
  if (activePeriodNum === null) return null;

  const hasClassNow = params.courses.some((course) => {
    if (course.day !== dayIndex) return false;
    const span = Math.max(1, Math.min(8, Math.floor(course.spanPeriods ?? 1)));
    return activePeriodNum >= course.period && activePeriodNum < course.period + span;
  });
  if (hasClassNow) return null;

  return {
    dayIndex,
    periodNum: activePeriodNum,
    label: `${activePeriodNum}限空き`,
  };
}

export function extractFeedFreePeriodFromTags(rawTags?: ReadonlyArray<string> | null): {
  tags: string[];
  freePeriodLabel?: string;
} {
  const cleanTags: string[] = [];
  let freePeriodLabel: string | undefined;
  for (const tag of rawTags ?? []) {
    if (typeof tag !== 'string') continue;
    const trimmed = tag.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith(FREE_PERIOD_TAG_PREFIX)) {
      const candidate = trimmed.slice(FREE_PERIOD_TAG_PREFIX.length).trim();
      const matched = candidate.match(FREE_PERIOD_LABEL_RE);
      if (matched && !freePeriodLabel) {
        freePeriodLabel = matched[1];
      }
      continue;
    }
    cleanTags.push(trimmed);
  }
  return freePeriodLabel ? { tags: cleanTags, freePeriodLabel } : { tags: cleanTags };
}

export function encodeFeedFreePeriodTags(tags: ReadonlyArray<string>, freePeriodLabel?: string | null): string[] {
  const { tags: cleanTags } = extractFeedFreePeriodFromTags(tags);
  const label = freePeriodLabel?.trim().match(FREE_PERIOD_LABEL_RE)?.[1];
  return label ? [`${FREE_PERIOD_TAG_PREFIX}${label}`, ...cleanTags] : cleanTags;
}
