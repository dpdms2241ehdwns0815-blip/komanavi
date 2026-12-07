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
  | 'サークル・趣味';

export type IcebreakerPurposeTag =
  | '学食・ランチ'
  | '空きコマカフェ'
  | '試験・レポート'
  | '就活・ES相談'
  | '趣味・サークル';

export type PhotoFilterPreset = 'none' | 'mono' | 'film' | 'vivid';

export const CAMPUS_FEED_CATEGORIES: CampusFeedCategory[] = [
  '日常・スナップ',
  'カフェ・学食',
  '勉強・ゼミ',
  '就活・資格',
  'サークル・趣味',
];

export const ICEBREAKER_PURPOSE_TAGS: IcebreakerPurposeTag[] = [
  '学食・ランチ',
  '空きコマカフェ',
  '試験・レポート',
  '就活・ES相談',
  '趣味・サークル',
];

export const MAX_DAILY_ICEBREAKERS = 3;

export interface CampusFeedComment {
  id: string;
  authorName: string;
  authorMeta: string;
  text: string;
  time: string;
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
  linkedGroupId?: string;
  linkedGroupTitle?: string;
  tags: string[];
  createdAt: string;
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
  status: 'pending' | 'accepted';
  createdDateKey: string;
  createdAt: string;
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
}): { ok: true } | { ok: false; code: string; error: string } {
  const caption = (input.caption ?? '').trim();
  const minLen = input.hasPhoto ? 1 : 2;
  if (caption.length < minLen || caption.length > 500) {
    return {
      ok: false,
      code: 'INVALID_CAPTION_LENGTH',
      error: input.hasPhoto
        ? 'キャプションは1〜500文字で入力してください。'
        : '写真または本文（2〜500文字）を入力してください。',
    };
  }
  const combined = `${caption} ${(input.tags ?? []).join(' ')}`;
  const safety = checkCampusFeedSafety(combined);
  if (!safety.ok) {
    return { ok: false, code: 'SAFETY_POLICY_VIOLATION', error: safety.error };
  }
  return { ok: true };
}

export function validateIcebreakerRequest(input: {
  targetAuthorId: string;
  purpose: IcebreakerPurposeTag | '';
  message: string;
  existingRequests: CampusIcebreakerRequest[];
  todayDateKey: string;
  isMaster?: boolean;
}): { ok: true } | { ok: false; code: string; error: string } {
  if (!input.purpose || !(ICEBREAKER_PURPOSE_TAGS as readonly string[]).includes(input.purpose)) {
    return {
      ok: false,
      code: 'PURPOSE_TAG_REQUIRED',
      error: '目的タグを1つ選択してください。',
    };
  }

  const msg = (input.message ?? '').trim();
  if (msg.length < 4 || msg.length > 180) {
    return {
      ok: false,
      code: 'INVALID_MESSAGE_LENGTH',
      error: 'メッセージは4〜180文字で入力してください。',
    };
  }

  const safety = checkCampusFeedSafety(msg);
  if (!safety.ok) {
    return { ok: false, code: 'SAFETY_POLICY_VIOLATION', error: safety.error };
  }

  const hasPending = input.existingRequests.some(
    (r) => r.targetAuthorId === input.targetAuthorId && r.status === 'pending'
  );
  if (hasPending) {
    return {
      ok: false,
      code: 'DUPLICATE_PENDING_REQUEST',
      error: 'この相手には承認待ちのトークリクエストが送信済みです（返信・承認後に続けて話せます）。',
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
      authorDoodleIdx: 11,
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
  ];
}

const FEED_STORAGE_PREFIX = 'komanavi_campus_feed_v3_';
const ICEBREAKER_STORAGE_PREFIX = 'komanavi_icebreakers_v1_';

export function loadCampusFeedPosts(universityName: string): CampusFeedPost[] {
  const defaults = buildDefaultCampusFeedPosts(universityName);
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(`${FEED_STORAGE_PREFIX}${universityName}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as CampusFeedPost[];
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
