'use client';

import { DEFAULT_KOMA_CARD_OVERLAY_STYLE } from '@/data/komaOverlayConfig';
import { normalizeGradeForUni } from '@/data/constants';
import type { KomaPhotoItem, KomaProfile, KomaPurposeBadge, UniversityName } from '@/types/komanavi';

export const KOMA_QA_LEGACY_KEY = 'komanavi_my_koma_qa_v1';

export function getScopedKomaQaStorageKey(userId?: string | null): string {
  const clean = (userId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean ? `${KOMA_QA_LEGACY_KEY}_${clean}` : KOMA_QA_LEGACY_KEY;
}

export const KOMA_OVERLAY_STYLE = DEFAULT_KOMA_CARD_OVERLAY_STYLE;

/** Uses the account profile photo as the canonical avatar; Koma profile photos remain a separate gallery. */
export function getKomaAccountAvatarPhoto(
  profile: Pick<KomaProfile, 'avatarUrl' | 'photos'>
): KomaPhotoItem | undefined {
  if (profile.avatarUrl) {
    return { scene: 'campus_coffee', caption: '', customUrl: profile.avatarUrl };
  }
  return profile.photos.find((photo) => Boolean(photo?.customUrl)) ?? profile.photos[0];
}

export const KOMA_AGE_OPTIONS = [
  '18歳', '19歳', '20歳', '21歳', '22歳', '23歳',
  '24歳', '25歳', '26歳', '27歳', '28歳', '29歳',
] as const;

export const KOMA_PURPOSE_DESCRIPTIONS: Record<KomaPurposeBadge, string> = {
  '学内交流': '同じ大学の同級生・先輩後輩との交流',
  'ゼミ・研究仲間': '専攻・ゼミ・卒論・資格勉強の情報交換',
  'ごはん・カフェ仲間': '昼休み・空きコマの学食・カフェ',
  'テスト勉強仲間': '図書館・講義前後のノート共有や勉強会',
  '趣味・サークル仲間': '音楽・スポーツ・カメラなどの共通趣味',
  '空きコマ雑談': '次の授業までの空きコマ雑談・合流',
};

export const PREFECTURE_REGION_GROUPS = [
  { label: '関東', prefs: ['東京都', '神奈川県', '埼玉県', '千葉県', '茨城県', '栃木県', '群馬県'] },
  { label: '関西', prefs: ['大阪府', '京都府', '兵庫県', '滋賀県', '奈良県', '和歌山県'] },
  { label: '北海道・東北', prefs: ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県'] },
  { label: '中部', prefs: ['愛知県', '静岡県', '岐阜県', '三重県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県'] },
  { label: '中国・四国', prefs: ['広島県', '岡山県', '山口県', '鳥取県', '島根県', '香川県', '愛媛県', '徳島県', '高知県'] },
  { label: '九州・沖縄', prefs: ['福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'] },
  { label: '海外', prefs: ['中国', '韓国', 'アメリカ', 'ベトナム', '台湾', 'タイ', 'インドネシア', 'マレーシア', 'イギリス', 'オーストラリア'] },
] as const;

export function formatKomaProfileMetaLine(prof: KomaProfile, uni: UniversityName): string {
  const parts: string[] = [];
  if (prof.showFaculty !== false && prof.faculty) parts.push(prof.faculty);
  if (prof.showGrade !== false && prof.yearNum) {
    parts.push(normalizeGradeForUni(`${prof.yearNum}年`, uni));
  }
  return parts.length > 0 ? parts.join(' · ') : 'キャンパスメンバー';
}

export function StarConnectSvg({ filled = false, className = 'w-3.5 h-3.5' }: { filled?: boolean; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

export interface GroupMemberProfileHint {
  id: string;
  name: string;
  avatarUrl?: string | null;
  doodleIdx?: number;
  campusMeta?: string;
  intro?: string;
  role?: 'manager' | 'sub_manager' | 'member';
  isSelf?: boolean;
  groupTitle?: string;
  initialTab?: 'feeds' | 'groups' | 'info';
  openedFromMyTab?: boolean;
}

export function parseCampusMetaParts(campusMeta?: string): { faculty?: string; yearNum?: number; yearLabel?: string } {
  const clean = (campusMeta ?? '')
    .replace(/^(?:マネージャー|副マネージャー|管理者)\s*[·・]\s*/, '')
    .trim();
  if (!clean || clean === '自分' || clean === '在学生') return {};
  const tokens = clean.split(/\s*[·・/\s]+\s*/).filter(Boolean);
  let faculty: string | undefined;
  let yearNum: number | undefined;
  let yearLabel: string | undefined;
  for (const token of tokens) {
    const yearMatch = token.match(/^([1-6])(?:年|年生|回生)$/);
    if (yearMatch) {
      yearNum = Number(yearMatch[1]);
      yearLabel = token;
      continue;
    }
    if (/^(?:院生|修士|博士|M[12]|D[1-3])$/i.test(token)) {
      yearLabel = token;
      continue;
    }
    if (!faculty && token !== '自分' && token !== '在学生') {
      faculty = token;
    }
  }
  return { faculty, yearNum, yearLabel };
}

export function buildGroupMemberKomaProfile(
  hint: GroupMemberProfileHint,
  base?: KomaProfile | null,
): KomaProfile {
  const parsed = parseCampusMetaParts(hint.campusMeta);
  const avatarUrl = base?.avatarUrl ?? hint.avatarUrl ?? null;
  if (base) {
    return {
      ...base,
      avatarUrl,
      doodleIdx: typeof base.doodleIdx === 'number' ? base.doodleIdx : (hint.doodleIdx ?? 0),
      faculty: base.faculty || parsed.faculty,
      yearNum: base.yearNum ?? parsed.yearNum,
      specs: {
        ...base.specs,
        bio: base.specs.bio?.trim() ? base.specs.bio : (hint.intro?.trim() ?? ''),
      },
    };
  }
  const subParts = [parsed.faculty, parsed.yearLabel].filter(Boolean);
  const cleanSub = subParts.length > 0
    ? subParts.join(' · ')
    : (hint.campusMeta?.trim() && hint.campusMeta.trim() !== '自分' ? hint.campusMeta.trim() : 'キャンパスメンバー');
  return {
    id: hint.id,
    name: hint.name,
    avatarUrl,
    ageOrYear: parsed.yearLabel ?? '在学生',
    sub: cleanSub,
    faculty: parsed.faculty,
    yearNum: parsed.yearNum,
    showFaculty: Boolean(parsed.faculty),
    showGrade: Boolean(parsed.yearNum),
    doodleIdx: hint.doodleIdx ?? 0,
    liked: false,
    matched: true,
    promotedToMap: false,
    freeMatch: [],
    konomiCards: [],
    specs: {
      age: '',
      birthplace: '',
      mbti: '',
      holiday: '',
      meetPref: '',
      bio: hint.intro?.trim() ?? '',
    },
    photos: avatarUrl ? [{ scene: 'campus_coffee', caption: '', customUrl: avatarUrl }] : [],
    qa: [],
  };
}

export {
  KNOWN_KOMA_DOODLE_MAP,
  resolveKomaMemberAvatar,
  type KomaAvatarPeerHint,
} from '@/lib/komaAvatarResolver';
