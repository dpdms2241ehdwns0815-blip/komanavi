import type {
  AppNotificationItem,
  BoardDirectoryItem,
  CampusMapData,
  CampusName,
  DmThread,
  FriendNote,
  GraduationSettings,
  KomaProfile,
  KomaThread,
  PlanCode,
  PostItem,
  TimetableCourse,
} from '@/types/komanavi';

// Explicit opt-in demo seed toggle (`NEXT_PUBLIC_ENABLE_DEMO_SEED=true`, e.g., QA builds):
// Local dev and production releases default to FALSE so newly signed-up users start with zero dummy data.
export const IS_DEMO_SEED_ENABLED: boolean =
  process.env.NEXT_PUBLIC_ENABLE_DEMO_SEED === 'true';

export const DEMO_MINOR_BOARD_IDS = new Set(['b9', 'b10']);

export function getInitialBoardDirectory(allowDemo = IS_DEMO_SEED_ENABLED): BoardDirectoryItem[] {
  if (allowDemo) {
    return [
      { id: 'b1', name: '何でも板', minor: false, fav: true },
      { id: 'b2', name: '新入生板', minor: false, fav: true },
      { id: 'b3', name: '履修・過去問', minor: false, fav: true },
      { id: 'b4', name: 'サークル・部活', minor: false, fav: false },
      { id: 'b5', name: 'フリマ・譲ります', minor: false, fav: false },
      { id: 'b6', name: '留学生板', minor: false, fav: false },
      { id: 'b7', name: 'バイト・生活', minor: false, fav: true },
      { id: 'b8', name: '落とし物・情報', minor: false, fav: false },
      { id: 'b9', name: '法学部・院試', minor: true, fav: true },
      { id: 'b10', name: 'カフェ巡り部', minor: true, fav: false },
      { id: 'b11', name: '就活・院試', minor: false, fav: false },
      { id: 'b12', name: '運営・要望', minor: false, fav: false },
    ];
  }
  return [
    { id: 'b1', name: '何でも板', minor: false, fav: false },
    { id: 'b2', name: '新入生板', minor: false, fav: false },
    { id: 'b3', name: '履修・過去問', minor: false, fav: false },
    { id: 'b4', name: 'サークル・部活', minor: false, fav: false },
    { id: 'b5', name: 'フリマ・譲ります', minor: false, fav: false },
    { id: 'b6', name: '留学生板', minor: false, fav: false },
    { id: 'b7', name: '就活・院試', minor: false, fav: false },
    { id: 'b8', name: 'バイト・生活', minor: false, fav: false },
    { id: 'b11', name: '落とし物・情報', minor: false, fav: false },
    { id: 'b12', name: '運営・要望', minor: false, fav: false },
  ];
}

export const INITIAL_BOARD_DIRECTORY: BoardDirectoryItem[] = getInitialBoardDirectory(IS_DEMO_SEED_ENABLED);

export function getInitialGraduationSettings(allowDemo = IS_DEMO_SEED_ENABLED): GraduationSettings {
  return {
    gpaScale: '5.0',
    requiredTotalCredits: 124,
    capLimit: 22,
    targetGpa: allowDemo ? 4.2 : 0,
    priorGpa: allowDemo ? 3.95 : 0,
    earnedByCategory: allowDemo
      ? {
          教養: 18,
          外国語: 8,
          専門必修: 16,
          専門選択: 12,
          自由: 6,
        }
      : {
          教養: 0,
          外国語: 0,
          専門必修: 0,
          専門選択: 0,
          自由: 0,
        },
  };
}

export const INITIAL_GRADUATION_SETTINGS: GraduationSettings = getInitialGraduationSettings(IS_DEMO_SEED_ENABLED);

export const DEMO_POST_IDS = new Set([
  'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8',
  'p9', 'p10', 'p11', 'p12', 'p13', 'p14', 'p15', 'p16',
  'p17', 'p18', 'p19', 'p20', 'p21', 'p22',
]);
export const DEMO_FRIEND_NOTE_IDS = new Set(['fn1', 'fn2', 'fn3', 'fn4', 'fn5', 'fn6', 'fn7', 'fn8', 'fn9', 'fn10']);
export const DEMO_DM_THREAD_IDS = new Set(['dm1', 'dm2', 'dm3', 'dm4', 'dm6', 'dm7', 'dm8', 'dm9', 'dm10']);
export const DEMO_KOMA_PROFILE_IDS = new Set(['kt1', 'kt2', 'kt3', 'kt4', 'kt5', 'kt6', 'kt7', 'kt8', 'kt9']);
export const DEMO_KOMA_THREAD_IDS = new Set(['kth1', 'kth2', 'kth3', 'kth4', 'kth5']);
export const DEMO_MAP_PIN_IDS = new Set([
  'mp1', 'mp2', 'mp3', 'mp4', 'mp5',
  'mp_bkc1', 'mp_bkc2', 'mp_bkc3',
  'mp_oic1', 'mp_oic2', 'mp_oic3',
  'mp_szk1',
]);

export function shouldUseDemoSeeds(sessionUserId?: string | null, _userEmail?: string | null): boolean {
  if (!IS_DEMO_SEED_ENABLED) return false;
  if (typeof sessionUserId === 'string' && sessionUserId.trim().length > 0) {
    return false;
  }
  return true;
}

export function shouldPreserveQaDemoData(
  allowDemo: boolean = IS_DEMO_SEED_ENABLED,
  isGuest: boolean = false,
  sessionUserId?: string | null
): boolean {
  return Boolean(allowDemo && !isGuest && !sessionUserId?.trim());
}

export function mergeQaDemoById<T extends { id: string }>(primary: T[], fallbackDemo: T[]): T[] {
  if (fallbackDemo.length === 0) return primary;
  if (primary.length === 0) return [...fallbackDemo];
  const seen = new Set(primary.map((item) => item.id));
  const additions = fallbackDemo.filter((item) => !seen.has(item.id));
  return additions.length > 0 ? [...primary, ...additions] : primary;
}

export function mergeQaCampusPins(
  campuses: Record<CampusName, CampusMapData>,
  demoCampuses: Record<CampusName, CampusMapData>
): Record<CampusName, CampusMapData> {
  const next: Record<string, CampusMapData> = {};
  for (const [k, val] of Object.entries(campuses)) {
    const demoEntry = demoCampuses[k];
    if (!demoEntry || !Array.isArray(demoEntry.pins) || demoEntry.pins.length === 0) {
      next[k] = val;
      continue;
    }
    next[k] = {
      ...val,
      pins: mergeQaDemoById(val.pins ?? [], demoEntry.pins),
    };
  }
  return next;
}

export function isDemoMapPinId(pinId: string): boolean {
  return (
    DEMO_MAP_PIN_IDS.has(pinId) ||
    pinId.startsWith('qa_pulse_') ||
    (/^mp_[a-z0-9]+_\d+$/i.test(pinId) && !pinId.startsWith('mp_promoted_'))
  );
}

export function stripDemoPinsFromCampusData(
  campusData: Record<CampusName, CampusMapData>
): Record<CampusName, CampusMapData> {
  const next: Record<CampusName, CampusMapData> = {};
  for (const [key, val] of Object.entries(campusData)) {
    next[key] = {
      ...val,
      pins: (val.pins ?? []).filter((pin) => !isDemoMapPinId(pin.id)),
    };
  }
  return next;
}

export function filterOutDemoPosts(posts: PostItem[]): PostItem[] {
  return posts.filter((p) => !DEMO_POST_IDS.has(p.id) && !p.id.startsWith('qa_pulse_'));
}

export function filterOutDemoFriendNotes(notes: FriendNote[]): FriendNote[] {
  return notes.filter((n) => !DEMO_FRIEND_NOTE_IDS.has(n.id) && !n.id.startsWith('qa_pulse_'));
}

export function isTutorialDemoDmThread(
  t: Pick<DmThread, 'id' | 'name' | 'sub' | 'profileId' | 'members'>
): boolean {
  return (
    t.id.startsWith('tutorial_') ||
    t.name === 'デモトーク（ガイド）' ||
    t.profileId === 'demo_peer' ||
    t.sub === '在学生 · ガイド体験用' ||
    Boolean(t.members?.some((m) => m.id === 'demo_peer'))
  );
}

export function filterOutDemoDmThreads(threads: DmThread[]): DmThread[] {
  return threads.filter(
    (t) =>
      !DEMO_DM_THREAD_IDS.has(t.id) &&
      !t.id.startsWith('qa_pulse_') &&
      !t.id.startsWith('dm_ai_') &&
      !isTutorialDemoDmThread(t)
  );
}

export function filterOutDemoKomaProfiles(profiles: KomaProfile[]): KomaProfile[] {
  return profiles.filter((p) => !DEMO_KOMA_PROFILE_IDS.has(p.id) && !p.id.startsWith('qa_pulse_'));
}

export function filterOutDemoKomaThreads(threads: KomaThread[]): KomaThread[] {
  return threads.filter((t) => !DEMO_KOMA_THREAD_IDS.has(t.id) && !t.id.startsWith('qa_pulse_'));
}

export const DEMO_PLAN_COURSE_IDS = new Set([
  't1', 't2', 't3', 't4', 't5', 't6',
  'tb1', 'tb2', 'tb3', 'tb4',
  'tc1', 'tc2',
]);

export function filterOutDemoPlans(
  plans: Record<PlanCode, TimetableCourse[]>
): Record<PlanCode, TimetableCourse[]> {
  return {
    A: (plans.A ?? []).filter((c) => !DEMO_PLAN_COURSE_IDS.has(c.id)),
    B: (plans.B ?? []).filter((c) => !DEMO_PLAN_COURSE_IDS.has(c.id)),
    C: (plans.C ?? []).filter((c) => !DEMO_PLAN_COURSE_IDS.has(c.id)),
  };
}

export function getInitialReleaseNotifications(): AppNotificationItem[] {
  if (!IS_DEMO_SEED_ENABLED) return [];
  return [
    {
      id: 'notif_welcome_1',
      kind: 'system',
      title: '初期設定が完了しました',
      body: '時間割・掲示板・マップの準備が整いました。',
      time: 'たった今',
      read: false,
      targetTab: 1,
    },
  ];
}
