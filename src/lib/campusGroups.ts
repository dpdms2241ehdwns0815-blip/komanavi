/**
 * Phase A3/A4: Daangn-Style 3+ Campus Groups & Open Chat Domain Logic
 *
 * Legal & Safety Invariant:
 * - Mixed-gender campus meetups/groups MUST have maxMembers >= 3 (2-person mixed matching is forbidden).
 * - Strictly non-dating academic / career / hobby / free-slot student community.
 * - Zero external imports so both Next.js TypeScript and Node 26 unit tests verify every invariant directly.
 */

const BLOCKED_GROUP_PATTERNS: Array<{ re: RegExp; message: string }> = [
  {
    re: /(パパ活|ママ活|援助交際|援交|ワンナイト|セフレ|裏垢|大人あり|プチあり|ホテル直行|彼氏募集|彼女募集|恋人募集|恋愛目的|婚活|デート相手)/i,
    message: '恋愛・出会い・不適切な交際を目的とする募集は作成できません（学習・交流目的のみ可）。',
  },
  {
    re: /(マルチ商法|ネットワークビジネス|投資勧誘|副業案件|必ず儲かる|日給\d+万|口座買取|闇バイト|飛ばし携帯)/i,
    message: '勧誘・副業・金融トラブルの恐れがある表現が含まれているため作成できません。',
  },
  {
    re: /(line\s*(id|交換)|インスタ\s*dm|カカオ|telegram|テレグラム|0[789]0-?\d{4}-?\d{4})/i,
    message: '外部連絡先（LINE ID・電話番号等）の記載は安全のためブロックされています。',
  },
];

export type CampusGroupCategory =
  | '勉強・試験'
  | '就活・ゼミ'
  | 'ごはん・カフェ'
  | '趣味・サークル'
  | '空きコマ';

export type CampusGroupGenderPolicy = 'mixed_3plus' | 'same_gender';

export interface CampusOpenChatMessage {
  id: string;
  senderName: string;
  senderMeta: string;
  text: string;
  time: string;
  isMe?: boolean;
}

export interface CampusGroupRoom {
  id: string;
  universityName: string;
  category: CampusGroupCategory;
  title: string;
  description: string;
  campusSpot: string;
  scheduleLabel: string;
  genderPolicy: CampusGroupGenderPolicy;
  minMembers: number;
  maxMembers: number; // 0 represents unlimited capacity when isUnlimited === true
  isUnlimited?: boolean;
  coverImageUrl?: string | null;
  memberNames: string[];
  hostName: string;
  hostTrustTemp: number; // Activity score (1-100, non-dating campus participation metric)
  joined: boolean;
  isHost?: boolean;
  autoArchiveHours: number;
  autoArchiveAt?: string;
  safetyCheckedIn?: boolean;
  ratedByMe?: boolean;
  archived?: boolean;
  messages: CampusOpenChatMessage[];
  createdAt: string;
}

export interface CreateCampusGroupInput {
  title: string;
  description: string;
  category: CampusGroupCategory;
  campusSpot: string;
  scheduleLabel: string;
  genderPolicy: CampusGroupGenderPolicy;
  maxMembers: number;
  isUnlimited?: boolean;
  coverImageUrl?: string | null;
}

export const CAMPUS_GROUP_CATEGORIES: CampusGroupCategory[] = [
  '勉強・試験',
  '就活・ゼミ',
  'ごはん・カフェ',
  '趣味・サークル',
  '空きコマ',
];

export const MIN_MIXED_GENDER_GROUP_MEMBERS = 3;

export function validateCampusGroupDraft(
  draft: CreateCampusGroupInput
): { ok: true } | { ok: false; code: string; error: string } {
  const title = (draft.title ?? '').trim();
  const desc = (draft.description ?? '').trim();

  if (title.length < 4 || title.length > 48) {
    return {
      ok: false,
      code: 'INVALID_TITLE_LENGTH',
      error: '募集タイトルは4〜48文字で入力してください。',
    };
  }
  if (desc.length < 8 || desc.length > 260) {
    return {
      ok: false,
      code: 'INVALID_DESC_LENGTH',
      error: '募集内容・活動メモは8〜260文字で入力してください。',
    };
  }

  const combined = `${title} ${desc}`;
  for (const rule of BLOCKED_GROUP_PATTERNS) {
    if (rule.re.test(combined)) {
      return {
        ok: false,
        code: 'SAFETY_POLICY_VIOLATION',
        error: rule.message,
      };
    }
  }

  const unlimited = Boolean(draft.isUnlimited || draft.maxMembers === 0);

  // Strict non-dating invariant: mixed-gender groups require at least 3 members (never 2-person matching)
  if (!unlimited && draft.genderPolicy === 'mixed_3plus' && draft.maxMembers < MIN_MIXED_GENDER_GROUP_MEMBERS) {
    return {
      ok: false,
      code: 'MIN_3_REQUIRED_FOR_MIXED',
      error: '男女混合の募集・グループチャットは3名以上（または無制限）でのみ作成できます。2名限定募集は不可です。',
    };
  }

  if (!unlimited && (!Number.isInteger(draft.maxMembers) || draft.maxMembers < 2 || draft.maxMembers > 2_147_483_647)) {
    return {
      ok: false,
      code: 'INVALID_CAPACITY',
      error: '募集人数は2名以上（男女混合は3名以上）の整数、または無制限に設定してください。',
    };
  }

  return { ok: true };
}

export function buildDefaultCampusGroups(universityName: string): CampusGroupRoom[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: 'cg_study_lib',
      universityName,
      category: '勉強・試験',
      title: '水曜3限 空きコマ図書館もくもく勉強会',
      description: 'テスト前・レポート課題を進めたい人同士で静かに作業する3〜6人グループです。途中参加・退出OK。',
      campusSpot: '中央図書館 2F ラーニングコモンズ',
      scheduleLabel: '水曜 3限 (13:00〜14:30)',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 6,
      memberNames: ['はるか（法3）', 'けんた（経済2）', 'みお（文2）'],
      hostName: 'はるか',
      hostTrustTemp: 84,
      joined: false,
      autoArchiveHours: 24,
      messages: [
        {
          id: 'cgm_1',
          senderName: 'はるか',
          senderMeta: '法学部 3年',
          text: 'こんにちは！今週水曜3限、2Fの窓側エリアにいます。課題ある人気軽にどうぞ！',
          time: '10:15',
        },
        {
          id: 'cgm_2',
          senderName: 'けんた',
          senderMeta: '経済学部 2年',
          text: '参加します！マクロ経済のレポート進めつつ休憩時間に情報交換したいです。',
          time: '10:28',
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_career_es',
      universityName,
      category: '就活・ゼミ',
      title: '27卒・28卒 ES添削＆インターン情報グループチャット',
      description: '志望業界不問でESの見せ合い・GD練習・院試相談をする学内限定グループチャットです。勧誘禁止。',
      campusSpot: 'キャリアセンター前ラウンジ / オンライン併用',
      scheduleLabel: '毎週木曜 5限後 / 随時チャット',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 12,
      memberNames: ['だいき（経営3）', 'あおい（国関3）', 'りく（理工3）', 'ゆい（法3）', 'はるか（法3）', 'たくみ（情報3）'],
      hostName: 'だいき',
      hostTrustTemp: 91,
      joined: false,
      autoArchiveHours: 168,
      messages: [
        {
          id: 'cgm_3',
          senderName: 'だいき',
          senderMeta: '経営学部 3年',
          text: '夏インターン締切カレンダーまとめました！ES相互チェックしたい人リプください。',
          time: '昨日',
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_lunch_cafe',
      universityName,
      category: 'ごはん・カフェ',
      title: '昼休み学食＆キャンパス周辺カフェ開拓メンバー',
      description: '1人飯になりがちな昼休みや空きコマに、3〜5人で気軽に学食や近くのカフェに行くグループです。',
      campusSpot: '生協カフェテラス集合',
      scheduleLabel: '火・木 12:15〜13:00',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 5,
      memberNames: ['さくら（産社2）', 'そうた（映像2）', 'ゆうな（心理1）'],
      hostName: 'さくら',
      hostTrustTemp: 79,
      joined: false,
      autoArchiveHours: 24,
      messages: [
        {
          id: 'cgm_4',
          senderName: 'さくら',
          senderMeta: '産業社会学部 2年',
          text: '今日の新作カフェラテ気になってます！3人以上揃ったら行きましょう〜',
          time: '11:05',
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_hobby_photo',
      universityName,
      category: '趣味・サークル',
      title: 'カメラ・建築散歩・コーヒー好きの放課後サークル',
      description: 'スマホ写真からフィルムカメラまでOK。放課後にキャンパス周辺を撮って共有するゆるい同好会です。',
      campusSpot: '正門前ロータリー集合',
      scheduleLabel: '金曜 16:30〜18:00',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 10,
      memberNames: ['れん（理工2）', 'ひかり（文2）', 'たくみ（情報3）'],
      hostName: 'れん',
      hostTrustTemp: 82,
      joined: false,
      autoArchiveHours: 72,
      messages: [
        {
          id: 'cgm_5',
          senderName: 'れん',
          senderMeta: '理工学部 2年',
          text: '今週金曜の夕方にキャンパス周辺で撮影散歩します！初心者の方も歓迎です。',
          time: '09:40',
        },
      ],
      createdAt: nowIso,
    },
  ];
}

export function normalizeActivityScore(raw: number): number {
  if (!Number.isFinite(raw)) return 70;
  // Smoothly migrate legacy fractional thermometer values (30.0..42.0°C) into 1..100 activity scores
  if (!Number.isInteger(raw) && raw >= 30 && raw <= 42) {
    const mapped = Math.round(((raw - 30) / 12) * 65 + 30);
    return Math.max(1, Math.min(100, mapped));
  }
  return Math.max(1, Math.min(100, Math.round(raw)));
}

export function loadCampusGroups(universityName: string): CampusGroupRoom[] {
  if (typeof window === 'undefined') return [];
  const key = `komanavi_campus_groups_v1_${universityName}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CampusGroupRoom[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((g) => g && typeof g.id === 'string' && /^cg_\d+$/.test(g.id) && Array.isArray(g.messages) && Array.isArray(g.memberNames)).map((g) => ({
      ...g,
      hostTrustTemp: normalizeActivityScore(g.hostTrustTemp),
    }));
  } catch {
    return [];
  }
}

export function saveCampusGroups(universityName: string, rooms: CampusGroupRoom[]): void {
  if (typeof window === 'undefined') return;
  const key = `komanavi_campus_groups_v1_${universityName}`;
  try {
    const localOnly = rooms.filter((g) => /^cg_\d+$/.test(g.id)).slice(0, 40);
    window.localStorage.setItem(key, JSON.stringify(localOnly));
  } catch {
    // ignore storage quota errors
  }
}

export type MannerFeedbackId = 'punctual' | 'friendly' | 'focused' | 'noshow';

export const MANNER_FEEDBACK_OPTIONS: Array<{
  id: MannerFeedbackId;
  label: string;
  delta: number;
  positive: boolean;
}> = [
  { id: 'punctual', label: '時間厳守だった', delta: 3, positive: true },
  { id: 'friendly', label: '話しやすかった', delta: 3, positive: true },
  { id: 'focused', label: '勉強・作業に集中できた', delta: 4, positive: true },
  { id: 'noshow', label: '無断欠席・不適切な言動', delta: -15, positive: false },
];

export const MIN_HOST_MANNER_TEMP = 35;

export function applyMannerFeedback(currentScore: number, feedbackId: MannerFeedbackId): number {
  const opt = MANNER_FEEDBACK_OPTIONS.find((o) => o.id === feedbackId);
  const base = normalizeActivityScore(currentScore);
  if (!opt) return base;
  return Math.max(1, Math.min(100, Math.round(base + opt.delta)));
}

export function canHostCampusGroup(activityScore: number): boolean {
  return normalizeActivityScore(activityScore) >= MIN_HOST_MANNER_TEMP;
}

export function isGroupAutoArchived(group: CampusGroupRoom, nowMs: number = Date.now()): boolean {
  if (group.archived) return true;
  return nowMs >= getGroupArchiveTime(group);
}

function getGroupArchiveTime(group: CampusGroupRoom): number {
  return group.autoArchiveAt ? Date.parse(group.autoArchiveAt)
    : Date.parse(group.createdAt) + Math.max(1, group.autoArchiveHours || 24) * 3_600_000;
}

export function formatArchiveStatus(group: CampusGroupRoom, nowMs: number = Date.now()): string {
  if (isGroupAutoArchived(group, nowMs)) return 'アーカイブ済み（閲覧専用）';
  const archiveTime = getGroupArchiveTime(group);
  if (Number.isNaN(archiveTime)) return `${group.autoArchiveHours}h後に自動アーカイブ`;
  const remainHours = Math.max(1, Math.ceil((archiveTime - nowMs) / 3_600_000));
  return remainHours <= 24 ? `残り約${remainHours}hで自動アーカイブ` : `${Math.ceil(remainHours / 24)}日後に自動アーカイブ`;
}

function normalizeSlotToken(raw: string): string {
  return (raw || '')
    .replace(/曜日?/g, '')
    .replace(/\s+/g, '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

export interface RankedCampusGroup {
  group: CampusGroupRoom;
  matchedFreeSlots: string[];
  matchedTags: string[];
  score: number;
}

export function rankCampusGroupsForStudent(
  groups: CampusGroupRoom[],
  myFreeSlotLabels: string[] = [],
  myInterestTags: string[] = []
): RankedCampusGroup[] {
  const normalizedSlots = myFreeSlotLabels.map((s) => ({
    raw: s,
    norm: normalizeSlotToken(s),
    dayChar: normalizeSlotToken(s).slice(0, 1),
  }));

  return groups
    .map((group) => {
      const hay = normalizeSlotToken(`${group.title} ${group.scheduleLabel} ${group.description} ${group.category}`);
      const matchedFreeSlots: string[] = [];
      for (const slot of normalizedSlots) {
        if (!slot.norm) continue;
        if (hay.includes(slot.norm)) {
          matchedFreeSlots.push(slot.raw);
        } else if (slot.dayChar && /[月火水木金土]/.test(slot.dayChar) && hay.includes(slot.dayChar) && group.scheduleLabel.includes('限')) {
          // Soft day match if period wasn't exact
          if (matchedFreeSlots.length === 0 && hay.includes(slot.norm.slice(0, 2))) {
            matchedFreeSlots.push(slot.raw);
          }
        }
      }

      const fullRaw = `${group.title} ${group.description} ${group.category}`;
      const matchedTags = myInterestTags.filter((tag) => {
        const clean = tag.trim();
        if (clean.length < 2) return false;
        const parts = clean.split(/[・/\s]+/).filter((p) => p.length >= 2);
        return parts.some((p) => fullRaw.includes(p));
      });

      const score = matchedFreeSlots.length * 10 + matchedTags.length * 4 + (group.joined ? 2 : 0);
      return { group, matchedFreeSlots, matchedTags, score };
    })
    .sort((a, b) => b.score - a.score);
}

