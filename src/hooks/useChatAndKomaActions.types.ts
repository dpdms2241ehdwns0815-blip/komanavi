import type React from 'react';
import type { ScheduleNoticeDraft } from '@/components/ScheduleNoticeApplyModal';
import type { IncomingIcebreakerRequest } from '@/lib/campusFeedService';
import type { HomeNoticeDeepLinkTarget, PushNavigatePayload } from '@/lib/pushNavigation';
import type { DmThreadPrefs } from '@/lib/unreadState';
import type { LegalDocTab } from '@/data/legalDocuments';
import type {
  CampusMapData, CampusName, DmThread, KomaPhotoItem, KomaProfile,
  KomaPurposeBadge, KomaSpecs, KomaThread, PlanCode, PostItem,
  TimetableCourse, UniversityName,
} from '@/types/komanavi';

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface ExternalKomaTarget {
  seq: number;
  kind: 'koma_dm' | 'koma_match' | 'talk_request' | 'feed_comment';
  threadId?: string;
  profileId?: string;
  postId?: string;
}

export interface UseChatAndKomaActionsParams {
  hydrated: boolean;
  onboarded: boolean;
  isGuest: boolean;
  isAdminUser: boolean;
  allowQaLocalDemo: boolean;
  sessionUserId: string | null;
  uni: UniversityName;
  email: string;
  nickname: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  selectedCampus: CampusName;
  campusData: Record<CampusName, CampusMapData>;
  activePlan: PlanCode;
  plans: Record<PlanCode, TimetableCourse[]>;
  posts: PostItem[];
  dmThreads: DmThread[];
  activeDmId: string | null;
  komaProfiles: KomaProfile[];
  komaThreads: KomaThread[];
  dailyLikesUsed: number;
  purchasedLikes: number;
  dmThreadsRef: React.MutableRefObject<DmThread[]>;
  dmPrefsRef: React.MutableRefObject<DmThreadPrefs>;
  activeDmIdRef: React.MutableRefObject<string | null>;
  dmTempIdMapRef: React.MutableRefObject<Map<string, string>>;
  pendingDmCreationRef: React.MutableRefObject<Map<string, Promise<string | null>>>;
  komaTempIdMapRef: React.MutableRefObject<Map<string, string>>;
  pendingKomaCreationRef: React.MutableRefObject<Map<string, Promise<string | null>>>;
  tutorialLiveRef: React.MutableRefObject<boolean>;
  previousMainChapter: React.MutableRefObject<number>;
  setPosts: StateSetter<PostItem[]>;
  setDmThreads: StateSetter<DmThread[]>;
  setActiveDmId: StateSetter<string | null>;
  setKomaProfiles: StateSetter<KomaProfile[]>;
  setKomaThreads: StateSetter<KomaThread[]>;
  setNickname: StateSetter<string>;
  setDoodleIdx: StateSetter<number>;
  setCustomPhotoUrl: StateSetter<string | null>;
  setDailyLikesUsed: StateSetter<number>;
  setPurchasedLikes: StateSetter<number>;
  setMyKonomiCards: StateSetter<string[]>;
  setMySpecs: StateSetter<KomaSpecs>;
  setMyPhotos: StateSetter<KomaPhotoItem[]>;
  setKomaGenderSelf: StateSetter<'男性' | '女性' | '非公開'>;
  setKomaPurposeBadge: StateSetter<KomaPurposeBadge>;
  setKomaShowGender: StateSetter<boolean>;
  setKomaShowFaculty: StateSetter<boolean>;
  setKomaShowGrade: StateSetter<boolean>;
  setMyQaAnswers: StateSetter<Array<{ q: string; a: string }>>;
  setMyPrivateCustomCards: StateSetter<string[]>;
  setCampusData: StateSetter<Record<CampusName, CampusMapData>>;
  setIncomingIcebreakerRequests: React.Dispatch<React.SetStateAction<IncomingIcebreakerRequest[]>>;
  setForegroundPushBanner: React.Dispatch<React.SetStateAction<PushNavigatePayload | null>>;
  setPendingBoardPostId: StateSetter<string | null>;
  setPendingGroupInviteId: StateSetter<string | null>;
  setPendingGroupOpenMode: React.Dispatch<React.SetStateAction<'chat' | 'detail'>>;
  setExternalKomaTarget: React.Dispatch<React.SetStateAction<ExternalKomaTarget | null>>;
  setPendingTimetableCourseTarget: React.Dispatch<React.SetStateAction<{ courseName?: string; token: string } | null>>;
  setPendingHomeNoticeTarget: React.Dispatch<React.SetStateAction<(HomeNoticeDeepLinkTarget & { token: string }) | null>>;
  setShowNotificationInbox: React.Dispatch<React.SetStateAction<boolean>>;
  setShowRankSheet: React.Dispatch<React.SetStateAction<boolean>>;
  setLegalCenterState: React.Dispatch<React.SetStateAction<{ tab: LegalDocTab; reportTarget?: string | null } | null>>;
  setCourseSearchOpen: StateSetter<boolean>;
  setShowAttModal: React.Dispatch<React.SetStateAction<boolean>>;
  setShowMyPage: React.Dispatch<React.SetStateAction<boolean>>;
  setFocusMyPageSection: React.Dispatch<React.SetStateAction<'byok' | 'support' | null>>;
  setScheduleNoticeDraft: React.Dispatch<React.SetStateAction<ScheduleNoticeDraft | null>>;
  markDmThreadRead: (threadId: string) => void;
  markKomaThreadRead: (threadId: string) => void;
  switchChapter: (targetIdx: number, durationMs?: number) => void;
  syncFromSupabase: (uid: string, fallbackUni: UniversityName) => Promise<void>;
  requireAuthGate: (reasonText: string, title?: string) => void;
  showToast: (msg: string) => void;
}

