import type { KomaPhotoItem, KomaProfile, KomaSpecs } from '@/types/komanavi';

type DiscoveryProfileRow = {
  user_id: string;
  nickname?: string | null;
  faculty?: string | null;
  grade?: string | null;
  doodle_no?: number | null;
  custom_photo_key?: string | null;
  photos?: unknown;
  qa_answers?: unknown;
  tags?: unknown;
  gender?: string | null;
  show_gender?: boolean | null;
  free_slots?: unknown;
  specs?: Record<string, unknown> | null;
  liked?: boolean;
  likeMessage?: string;
  createdOrder?: number;
};

const isStringArray = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export function mapKomaDiscoveryProfile(row: DiscoveryProfileRow): KomaProfile {
  const specsRaw = row.specs ?? {};
  const value = (key: keyof KomaSpecs): string => typeof specsRaw[key] === 'string' ? String(specsRaw[key]) : '未設定';
  const faculty = row.faculty?.trim() || '';
  const grade = row.grade?.trim() || '';
  const tags = isStringArray(row.tags);
  const freeSlots = isStringArray(row.free_slots ?? specsRaw.freeSlots);
  const photos = Array.isArray(row.photos) ? row.photos as Array<Partial<KomaPhotoItem>> : [];
  const qa = Array.isArray(row.qa_answers) ? row.qa_answers as Array<{ q?: unknown; a?: unknown }> : [];
  return {
    id: row.user_id,
    name: row.nickname?.trim() || '学生',
    avatarUrl: row.custom_photo_key ?? null,
    ageOrYear: grade,
    sub: [faculty, grade].filter(Boolean).join(' · '),
    faculty: faculty || undefined,
    yearNum: Number(grade.match(/^([1-6])/u)?.[1]) || undefined,
    showFaculty: typeof specsRaw.showFaculty === 'boolean' ? specsRaw.showFaculty : Boolean(faculty),
    showGrade: typeof specsRaw.showGrade === 'boolean' ? specsRaw.showGrade : Boolean(grade),
    purposeBadge: (typeof specsRaw.purposeBadge === 'string' && specsRaw.purposeBadge !== '友だち探し' ? specsRaw.purposeBadge : '学内交流') as KomaProfile['purposeBadge'],
    doodleIdx: Math.max(0, Math.min(34, (row.doodle_no ?? 1) - 1)),
    liked: Boolean(row.liked),
    likeMessage: row.likeMessage,
    promotedToMap: false,
    createdOrder: row.createdOrder,
    freeMatch: freeSlots,
    konomiCards: tags,
    specs: {
      birthplace: value('birthplace'),
      mbti: value('mbti'),
      holiday: value('holiday'),
      meetPref: value('meetPref'),
      bio: value('bio'),
    },
    photos: photos.map((photo) => ({
      scene: photo.scene ?? 'campus_coffee', caption: photo.caption ?? '',
      ...(photo.customUrl ? { customUrl: photo.customUrl } : {}),
    })),
    qa: qa.map((item) => ({ q: typeof item.q === 'string' ? item.q : '', a: typeof item.a === 'string' ? item.a : '' })),
  };
}
