import { UNIVERSITY_BY_NAME, UNIVERSITIES } from '@/data/universities';
import type { CourseCategory, DoodleAsset, GpaScaleId, GradeLabel, PostComment, PostItem, RankTier } from '@/types/komanavi';

export const FONT_PRESETS = [
  {
    id: 'standard' as const,
    label: '端末フォント準拠',
    stack: 'var(--kn-device-font, "KomaNaviDeviceFont", "KomaNaviDeviceFontLatin", system-ui), "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
  },
];

export const RANKS: RankTier[] = [
  { lv: 1, label: '園児', exp: 0 },
  { lv: 2, label: '小学生', exp: 60 },
  { lv: 3, label: '中学生', exp: 130 },
  { lv: 4, label: '高校生', exp: 210 },
  { lv: 5, label: '浪人生', exp: 300 },
  { lv: 6, label: '新入生', exp: 400 },
  { lv: 7, label: '2回生', exp: 510 },
  { lv: 8, label: '3回生', exp: 630 },
  { lv: 9, label: '4回生', exp: 760 },
  { lv: 10, label: '留年', exp: 900 },
  { lv: 11, label: '院生', exp: 1050 },
  { lv: 12, label: '博士', exp: 1220 },
  { lv: 13, label: '助教', exp: 1400 },
  { lv: 14, label: '教授', exp: 1600 },
  { lv: 15, label: '総長', exp: 1850 },
];

export const UNIS = Object.fromEntries(
  UNIVERSITIES.map((u) => [
    u.name,
    { id: u.id, domain: u.domain, mono: u.mono, logoPath: u.logoPath ?? '' },
  ])
) as Record<string, { id: string; domain: string; mono: string; logoPath: string }>;

export function getUniInfo(name: string) {
  const meta = UNIVERSITY_BY_NAME[name] ?? UNIVERSITIES[0];
  return {
    id: meta.id,
    domain: meta.domain,
    mono: meta.mono,
    logoPath: meta.logoPath ?? '',
    gpaScale: meta.gpaScale,
  };
}

export const DOODLE_LIST: DoodleAsset[] = [
  { no: '01', name: 'もこもこ雲' }, { no: '02', name: 'おやすみ雲' }, { no: '03', name: 'ぽつぽつ雲' },
  { no: '04', name: 'ぷかぷか雲' }, { no: '05', name: 'おめめ星' }, { no: '06', name: 'びっくり星' },
  { no: '07', name: 'ながれ星' }, { no: '08', name: 'ぼうし星' }, { no: '09', name: 'ふたご星' },
  { no: '10', name: 'にっこり月' }, { no: '11', name: 'うたたね月' }, { no: '12', name: 'ほっぺ月' },
  { no: '13', name: 'ほし抱き月' }, { no: '14', name: 'ぽかぽか太陽' }, { no: '15', name: 'めがね太陽' },
  { no: '16', name: 'ぷくぷく太陽' }, { no: '17', name: 'かくれんぼ太陽' }, { no: '18', name: 'ひまわり' },
  { no: '19', name: 'コスモス' }, { no: '20', name: 'マーガレット' }, { no: '21', name: 'さくら' },
  { no: '22', name: 'よつば' }, { no: '23', name: 'わすれな草' }, { no: '24', name: 'ラベンダー' },
  { no: '25', name: 'さぼてん' }, { no: '26', name: 'すずらん' }, { no: '27', name: 'うさぎ' },
  { no: '28', name: 'ねこ' }, { no: '29', name: 'いぬ' }, { no: '30', name: 'くま' },
  { no: '31', name: 'ひよこ' }, { no: '32', name: 'パンダ' }, { no: '33', name: 'あざらし' },
  { no: '34', name: 'かえる' }, { no: '35', name: 'ぺんぎん' },
];

export const OFFICIAL_BOARDS = [
  '何でも板',
  '新入生板',
  '履修・過去問',
  'サークル・部活',
  'フリマ・譲ります',
  '留学生板',
  '就活・院試',
  'バイト・生活',
  '落とし物・情報',
  '運営・要望',
] as const;

export const TT_COLORS = [
  { id: 0, name: 'Dusty Rose', bg: '#F6E6E8', ink: '#7F2D36' },
  { id: 1, name: 'Sage Mint', bg: '#E4EFE9', ink: '#26543D' },
  { id: 2, name: 'Sand Beige', bg: '#F3ECE1', ink: '#665032' },
  { id: 3, name: 'Slate Blue', bg: '#E5ECF4', ink: '#2B496B' },
  { id: 4, name: 'Mist Lavender', bg: '#ECE8F4', ink: '#47396B' },
  { id: 5, name: 'Warm Oat', bg: '#F4EFE6', ink: '#5E4E34' },
  { id: 6, name: 'Clay Peach', bg: '#F6EAE3', ink: '#754026' },
  { id: 7, name: 'Cloud Gray', bg: '#ECEEF0', ink: '#374151' },
];

export const TT_COLORS_DARK = [
  { id: 0, name: 'Dusty Rose', bg: '#321E22', ink: '#F5C2C7' },
  { id: 1, name: 'Sage Mint', bg: '#1A2D24', ink: '#B2DEC9' },
  { id: 2, name: 'Sand Beige', bg: '#30291E', ink: '#E6D6BC' },
  { id: 3, name: 'Slate Blue', bg: '#1D2936', ink: '#B9D1EC' },
  { id: 4, name: 'Mist Lavender', bg: '#282238', ink: '#D1C4F2' },
  { id: 5, name: 'Warm Oat', bg: '#2E281F', ink: '#E4D8C1' },
  { id: 6, name: 'Clay Peach', bg: '#33221B', ink: '#F0C7B4' },
  { id: 7, name: 'Cloud Gray', bg: '#24262B', ink: '#D4D8DF' },
];

export const COURSE_CATEGORIES: CourseCategory[] = ['教養', '外国語', '専門必修', '専門選択', '自由'];

export const GPA_SCALES: Record<GpaScaleId, { label: string; max: number; grades: { label: GradeLabel; pts: number | null }[] }> = {
  '5.0': {
    label: '5.0制 · 5段階評価',
    max: 5.0,
    grades: [
      { label: 'A+', pts: 5.0 },
      { label: 'A', pts: 4.0 },
      { label: 'B', pts: 3.0 },
      { label: 'C', pts: 2.0 },
      { label: 'F', pts: 0.0 },
      { label: 'P', pts: null },
    ],
  },
  '4.3': {
    label: '4.3制 · S/A+型',
    max: 4.3,
    grades: [
      { label: 'S', pts: 4.3 },
      { label: 'A', pts: 4.0 },
      { label: 'B', pts: 3.0 },
      { label: 'C', pts: 2.0 },
      { label: 'F', pts: 0.0 },
      { label: 'P', pts: null },
    ],
  },
  '4.0': {
    label: '4.0制 · 標準型',
    max: 4.0,
    grades: [
      { label: 'S', pts: 4.0 },
      { label: 'A', pts: 3.0 },
      { label: 'B', pts: 2.0 },
      { label: 'C', pts: 1.0 },
      { label: 'F', pts: 0.0 },
      { label: 'P', pts: null },
    ],
  },
};

export const GRADE_SCALE: { label: GradeLabel; pts: number }[] = [
  { label: 'A+', pts: 5.0 },
  { label: 'A', pts: 4.0 },
  { label: 'B', pts: 3.0 },
  { label: 'C', pts: 2.0 },
  { label: 'F', pts: 0.0 },
];

export function getGradePoints(grade: GradeLabel, scale: GpaScaleId, passFail?: boolean): number | null {
  if (passFail || grade === 'P') return null;
  const spec = GPA_SCALES[scale];
  const direct = spec.grades.find((g) => g.label === grade);
  if (direct) return direct.pts;
  if (grade === 'A+' || grade === 'S') return spec.max;
  if (grade === 'D') return scale === '4.0' ? 1.0 : 1.0;
  return 0.0;
}

export function getEffectiveCourseGrade(course: { grade: GradeLabel; actualGrade?: GradeLabel }): GradeLabel {
  return course.actualGrade ?? course.grade;
}

export const PROFESSOR_STYLE_TAGS = [
  '説明が丁寧',
  '質問しやすい',
  '板書・スライド明快',
  '出席厳格',
  '試験対策しやすい',
  '採点基準が明確',
  '配布資料が充実',
] as const;

export const DAYS = ['月', '火', '水', '木', '金'] as const;
export const PERIODS = [
  { num: 1, time: '09:00' },
  { num: 2, time: '10:40' },
  { num: 3, time: '13:00' },
  { num: 4, time: '14:40' },
  { num: 5, time: '16:20' },
  { num: 6, time: '18:00' },
] as const;

export const FALLBACK_PERIOD_START_TIMES: Readonly<Record<number, string>> = {
  1: '09:00',
  2: '10:40',
  3: '13:00',
  4: '14:40',
  5: '16:20',
  6: '18:00',
  7: '19:40',
};

export const KONOMI_CARD_CATALOG = [
  'カフェ巡り・珈琲',
  'インディーズ・邦ロック',
  '映画・深夜アニメ',
  '街歩き・路地裏散歩',
  '海外旅行・留学志向',
  '筋トレ・スポーツ観戦',
  '写真・フィルムカメラ',
  'ラーメン・学食開拓',
  '古着・モノトーンコーデ',
  '読書・ビジネス・法学',
  'ゲーム・ボドゲ',
  'バイト・インターン頑張り中',
  'K-POP・韓ドラ鑑賞',
  'スイーツ・抹茶・純喫茶',
  'ピアノ・楽器・軽音',
  '美術館・建築・ギャラリー',
  'プログラミング・ガジェット',
  '自然・キャンプ・ドライブ',
  '資格勉強・TOEIC・公務員',
  'ペット好き・動物カフェ',
] as const;

export const KOMA_PURPOSE_BADGES = [
  '友だち探し',
  'ゼミ・研究仲間',
  'ごはん・カフェ仲間',
  'テスト勉強仲間',
  '趣味・サークル仲間',
  '空きコマ雑談',
] as const;

export const KOMA_QA_PROMPTS = [
  '空きコマの過ごし方',
  '最近ハマっていること',
  '一緒にやってみたいこと',
  'キャンパスでよくいる場所',
  '休日の理想の過ごし方',
] as const;

export const BLOOD_TYPE_OPTIONS = ['A型', 'B型', 'O型', 'AB型', '不明'] as const;

export const FLEA_MEETUP_SPOTS = ['正門前', '図書館エントランス', '生協・購買前', '中央ラウンジ'] as const;

export const UNIVERSAL_STATUS_NOTE_PRESETS = [
  'いま暇してる',
  '作業・勉強集中モード',
  '誰かおしゃべりしよ',
  'ごはん・カフェ行きたい',
  '眠い…ちょっと休憩中',
  '移動中・お散歩なう',
] as const;

export const HEIGHT_OPTIONS = [
  '145cm', '150cm', '153cm', '155cm', '158cm', '160cm', '162cm', '165cm',
  '168cm', '170cm', '173cm', '175cm', '178cm', '180cm', '183cm', '185cm', '190cm以上', '非公開',
] as const;

export const PREFECTURES_47 = [
  '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
  '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県',
  '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県',
  '鳥取県', '島根県', '岡山県', '広島県', '山口県',
  '徳島県', '香川県', '愛媛県', '高知県',
  '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県', '海外',
] as const;

export const MBTI_OPTIONS = [
  'INTJ', 'INTP', 'ENTJ', 'ENTP',
  'INFJ', 'INFP', 'ENFJ', 'ENFP',
  'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ',
  'ISTP', 'ISFP', 'ESTP', 'ESFP', '未設定',
] as const;

export const ALCOHOL_OPTIONS = ['飲まない', 'ほとんど飲まない', 'ときどき飲む', '飲む'] as const;
export const SMOKING_OPTIONS = ['吸わない', '電子タバコ中心', 'ときどき吸う', '吸う'] as const;
export const HOLIDAY_OPTIONS = ['土日休み', 'シフト制', '授業・ゼミ次第', '不定期'] as const;
export const REPLY_PACE_OPTIONS = ['即レス派', '早めに返信する派', '1日に数回しっかり', 'マイペースにやりとり'] as const;

/**
 * Returns region-appropriate academic year labels: Kansai uses 「回生」, other JP regions use 「年生」.
 */
export function getGradeLabelsForUni(uniName: string): string[] {
  const meta = UNIVERSITY_BY_NAME[uniName] ?? UNIVERSITIES[0];
  if (meta.region === '関西') {
    return ['1回生', '2回生', '3回生', '4回生', '院生'];
  }
  return ['1年生', '2年生', '3年生', '4年生', '院生'];
}

export function normalizeGradeForUni(grade: string, uniName: string): string {
  if (!grade || grade === '院生') return grade || getGradeLabelsForUni(uniName)[2];
  const meta = UNIVERSITY_BY_NAME[uniName] ?? UNIVERSITIES[0];
  const num = grade.match(/^(\d)/)?.[1];
  if (!num) return getGradeLabelsForUni(uniName)[2];
  return meta.region === '関西' ? `${num}回生` : `${num}年生`;
}

/**
 * Scales HOT promotion like-threshold dynamically to university size/tier so small & mega campuses stay balanced.
 */
export function getHotThresholdForUni(uniName: string): number {
  const meta = UNIVERSITY_BY_NAME[uniName] ?? UNIVERSITIES[0];
  if (meta.tier === 'large' || ['nihon', 'waseda', 'meiji', 'kindai', 'ritsumei', 'hosei', 'chuo'].includes(meta.id)) {
    return 10;
  }
  return 6;
}

export const RANK_POINT_UNIT = '貢献Pt';

export const RANK_PERCENTILE_CUTOFFS = [
  { lv: 1, label: '園児', topPct: 100 },
  { lv: 2, label: '小学生', topPct: 90 },
  { lv: 3, label: '中学生', topPct: 78 },
  { lv: 4, label: '高校生', topPct: 65 },
  { lv: 5, label: '浪人生', topPct: 54 },
  { lv: 6, label: '新入生', topPct: 44 },
  { lv: 7, label: '2回生', topPct: 35 },
  { lv: 8, label: '3回生', topPct: 26 },
  { lv: 9, label: '4回生', topPct: 19 },
  { lv: 10, label: '留年', topPct: 13 },
  { lv: 11, label: '院生', topPct: 8 },
  { lv: 12, label: '博士', topPct: 5 },
  { lv: 13, label: '助教', topPct: 3 },
  { lv: 14, label: '教授', topPct: 1.8 },
  { lv: 15, label: '総長', topPct: 1.0 },
] as const;

function getUniversityRankParams(uniName: string): { activeUsers: number; top1ExpThreshold: number; isKansai: boolean } {
  const meta = UNIVERSITY_BY_NAME[uniName] ?? UNIVERSITIES[0];
  let hash = 0;
  for (let i = 0; i < meta.id.length; i++) {
    hash = (hash * 31 + meta.id.charCodeAt(i)) >>> 0;
  }
  const jitter = (hash % 400) - 180;
  const baseUsers = meta.tier === 'large' ? 5400 : meta.tier === 'both' ? 3600 : 1950;
  const baseThreshold = meta.tier === 'large' ? 2350 : meta.tier === 'both' ? 1900 : 1580;
  return {
    activeUsers: baseUsers + jitter * 2,
    top1ExpThreshold: baseThreshold + Math.round(jitter * 0.45),
    isKansai: meta.region === '関西',
  };
}

function formatRankLabelForRegion(rawLabel: string, isKansai: boolean): string {
  if (isKansai) return rawLabel;
  return rawLabel.replace('回生', '年生');
}

export function computeCampusRankProfile(exp: number, uniName = '立命館大学', peerDriftPts = 0) {
  const { activeUsers, top1ExpThreshold: baseTop1, isKansai } = getUniversityRankParams(uniName);
  const top1ExpThreshold = Math.max(800, baseTop1 + peerDriftPts);
  const ratio = Math.max(0, exp) / Math.max(1, top1ExpThreshold);
  const rawPct = 100 * Math.pow(0.01, Math.min(1.35, ratio));
  const topPercent = Number(Math.max(0.2, Math.min(99.9, rawPct)).toFixed(1));
  const estimatedRank = Math.max(1, Math.round((topPercent / 100) * activeUsers));

  const tierTable = RANK_PERCENTILE_CUTOFFS.map((t) => {
    const reqExp =
      t.topPct >= 100
        ? 0
        : Math.max(10, Math.round((top1ExpThreshold * Math.log(t.topPct / 100)) / Math.log(0.01)));
    return {
      lv: t.lv,
      label: formatRankLabelForRegion(t.label, isKansai),
      topPct: t.topPct,
      exp: reqExp,
    };
  });

  let current = tierTable[0];
  for (const tier of tierTable) {
    if (topPercent <= tier.topPct) {
      current = tier;
    }
  }
  const next = tierTable.find((t) => t.lv === current.lv + 1) ?? null;
  const prevTier = tierTable.find((t) => t.lv === current.lv - 1) ?? null;
  const demotionMarginPct = Number((current.topPct - topPercent).toFixed(1));
  const demotionRisk = current.lv > 1 && demotionMarginPct <= 2.2;

  return {
    current,
    next,
    prevTier,
    topPercent,
    estimatedRank,
    activeUsers,
    top1ExpThreshold,
    peerDriftPts,
    demotionMarginPct,
    demotionRisk,
    tierTable,
  };
}

export function getRankForExp(exp: number, uniName = '立命館大学', peerDriftPts = 0): RankTier {
  const profile = computeCampusRankProfile(exp, uniName, peerDriftPts);
  return { lv: profile.current.lv, label: profile.current.label, exp: profile.current.exp };
}

export function formatRankTopBadge(exp: number, uniName = '立命館大学', peerDriftPts = 0): {
  lv: number;
  label: string;
  topPercent: number;
  pctOnly: string;
  compact: string;
  communityLabel: string;
} {
  const profile = computeCampusRankProfile(exp, uniName, peerDriftPts);
  return {
    lv: profile.current.lv,
    label: profile.current.label,
    topPercent: profile.topPercent,
    pctOnly: `上位 ${profile.topPercent}%`,
    compact: `${profile.current.label} · 上位 ${profile.topPercent}%`,
    communityLabel: `Lv.${profile.current.lv} ${profile.current.label}`,
  };
}

export function formatCommunityRankLabel(exp: number, uniName = '立命館大学', peerDriftPts = 0): string {
  const r = getRankForExp(exp, uniName, peerDriftPts);
  return `Lv.${r.lv} ${r.label}`;
}

/**
 * Adaptive HOT ranking & dynamic qualification engine:
 * Computes per-board like threshold from active board participants + post views,
 * and scores trending posts with time decay.
 */
export function getEffectivePostViews(
  post: Pick<PostItem, 'likes' | 'views' | 'comments'>
): number {
  return Math.max(post.views ?? 0, post.likes * 8 + post.comments.length * 10 + 12);
}

export function computeHotScore(
  likes: number,
  commentCount: number,
  createdMinutesAgo = 60,
  views = 0
): number {
  const hours = Math.max(0.5, createdMinutesAgo / 60);
  const viewMomentum = Math.log10(1 + Math.max(0, views)) * 1.6;
  const engagementRatioBonus = views > 10 ? Math.min(4, (likes / Math.max(1, views)) * 25) : 0;
  return (likes * 3.2 + commentCount * 2.6 + viewMomentum + engagementRatioBonus) / Math.pow(hours + 0.6, 1.2);
}

export interface BoardHotEvaluation {
  isHot: boolean;
  requiredLikes: number;
  effectiveViews: number;
  boardActiveUsers: number;
  score: number;
}

export function evaluateBoardHotPost(params: {
  post: Pick<PostItem, 'board' | 'likes' | 'views' | 'comments' | 'createdMinutesAgo' | 'blinded'>;
  boardPosts: ReadonlyArray<Pick<PostItem, 'author' | 'comments'>>;
  uniName: string;
  customBoardThreshold?: number | null;
  explicitBoardMemberCount?: number | null;
}): BoardHotEvaluation {
  const { post, boardPosts, uniName, customBoardThreshold, explicitBoardMemberCount } = params;
  const effectiveViews = getEffectivePostViews(post);

  const uniqueAuthors = new Set<string>();
  for (const bp of boardPosts) {
    if (bp.author) uniqueAuthors.add(bp.author);
    for (const c of bp.comments ?? []) {
      if (c.author) uniqueAuthors.add(c.author);
    }
  }
  const boardActiveUsers = Math.max(
    explicitBoardMemberCount ?? 0,
    uniqueAuthors.size * 3 + boardPosts.length
  );

  // Base threshold scaled by university tier & individual board active population
  const uniBase = getHotThresholdForUni(uniName);
  const userScaleRatio = Math.min(1.4, Math.max(0.3, Math.log2(2 + boardActiveUsers) / 5.2));
  const viewScaleBoost = effectiveViews >= 80 ? Math.min(4, Math.floor(Math.log2(effectiveViews / 40))) : 0;
  const adaptiveBase = Math.max(3, Math.min(18, Math.round(uniBase * userScaleRatio) + viewScaleBoost));
  const requiredLikes =
    typeof customBoardThreshold === 'number' && customBoardThreshold >= 2
      ? customBoardThreshold
      : adaptiveBase;

  const hasHealthyEngagementRate = effectiveViews <= 20 || post.likes / Math.max(1, effectiveViews) >= 0.03;
  const isHot = (post.likes >= requiredLikes && hasHealthyEngagementRate) || Boolean(post.blinded);
  const score = computeHotScore(
    post.likes,
    post.comments.length,
    post.createdMinutesAgo ?? 60,
    effectiveViews
  );

  return {
    isHot,
    requiredLikes,
    effectiveViews,
    boardActiveUsers,
    score,
  };
}

export interface PopularCommentThreshold {
  minNetVotes: number;
  minUpvotes: number;
  minApprovalRatio: number;
  minThreadComments: number;
  effectiveViews: number;
}

/**
 * Computes an adaptive threshold for Popular Comments linked to thread views,
 * comment volume, and post likes so low-engagement / 1-vote replies never qualify easily.
 */
export function getPopularCommentThreshold(
  post: Pick<PostItem, 'likes' | 'views' | 'comments'>
): PopularCommentThreshold {
  const totalComments = post.comments.length;
  const effectiveViews = Math.max(post.views ?? 0, post.likes * 10 + totalComments * 14);
  const viewTier = Math.floor(effectiveViews / 55);
  const commentTier = Math.floor(totalComments / 4);
  const minNetVotes = Math.max(3, Math.min(25, Math.max(viewTier, commentTier)));
  const minUpvotes = Math.max(3, Math.ceil(minNetVotes * 1.1));
  return {
    minNetVotes,
    minUpvotes,
    minApprovalRatio: 0.65,
    minThreadComments: 3,
    effectiveViews,
  };
}

/**
 * Selects up to 4 truly stand-out Popular Comments based on thread scale & vote quality.
 */
export function selectPopularComments(
  post: Pick<PostItem, 'likes' | 'views' | 'comments'>,
  maxCount = 4
): PostComment[] {
  const comments = post.comments ?? [];
  if (comments.length === 0) return [];
  const threshold = getPopularCommentThreshold(post);

  const scored = comments
    .map((c, idx) => {
      const up = c.upvotes ?? 0;
      const down = c.downvotes ?? 0;
      const net = up - down;
      const ratio = up / Math.max(1, up + down);
      const lengthBonus = Math.min(1.5, (c.text ?? '').trim().length / 80);
      const score = net * 2 + up * 0.6 - down * 1.2 + lengthBonus;
      const qualifies =
        (comments.length >= threshold.minThreadComments || net >= 5) &&
        net >= threshold.minNetVotes &&
        up >= threshold.minUpvotes &&
        ratio >= threshold.minApprovalRatio;
      return { comment: c, idx, net, up, score, qualifies };
    })
    .filter((entry) => entry.qualifies);

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.net - a.net ||
      b.up - a.up ||
      a.idx - b.idx
  );
  return scored.slice(0, maxCount).map((s) => s.comment);
}

/**
 * Picks a random timetable color index (0..7) avoiding colors already used on the same day.
 */
export function pickDistinctDayColor(
  existingCourses: { day: number; colorIdx: number }[],
  day: number,
  extraUsedOnDay: number[] = []
): number {
  const used = new Set<number>([
    ...existingCourses.filter((c) => c.day === day).map((c) => c.colorIdx),
    ...extraUsedOnDay,
  ]);
  const all = [0, 1, 2, 3, 4, 5, 6, 7];
  const available = all.filter((id) => !used.has(id));
  if (available.length > 0) {
    return available[Math.floor(Math.random() * available.length)];
  }
  // If all 8 colors are already used on that day, pick least-used color
  const counts = all.map((id) => ({
    id,
    n: existingCourses.filter((c) => c.day === day && c.colorIdx === id).length,
  }));
  counts.sort((a, b) => a.n - b.n);
  return counts[0].id;
}
