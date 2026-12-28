'use client';

import React, { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { formatCommunityRankLabel } from '@/data/constants';
import { getClassHours } from '@/data/classHours';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { getActiveDailyFreeRequestLimit } from '@/lib/iapService';
import { getUniversityId, saveMemberUserPrefs, updateRemoteUserSettings, type RemoteUserAppPrefs } from '@/lib/komanaviService';
import { HomeBoardChapter } from '@/components/HomeBoardChapter';
import { TabletNavRail } from '@/components/layout/TabletNavRail';
import { syncCafeteriaPrefsToPushTokens } from '@/lib/liveLocationAndPush';
import { normalizeCafeteriaUserPrefs, type CafeteriaUserPrefs } from '@/lib/cafeteriaPayload';
import { saveLocalCafeteriaUserPrefs } from '@/lib/cafeteriaCrowdService';
import { GUEST_TUTORIAL_STEP_META, INTERACTIVE_TUTORIAL_STEP_META } from '@/data/tutorialStepMeta';
import type { PlanCode, TimetableCourse, ProvisionalStatus, VerificationTier } from '@/types/komanavi';
import type { IncomingIcebreakerRequest } from '@/lib/campusFeedService';
import type { HomeNoticeDeepLinkTarget } from '@/lib/pushNavigation';
import type { ScheduleNoticeDraft } from '@/components/ScheduleNoticeApplyModal';

function DelayedChapterFallback({ variant }: { variant: 'timetable' | 'messages' | 'map' | 'komatomo' }) {
  const showSkeleton = useDelayedLoading(true);
  return showSkeleton ? <SkeletonLoader variant={variant} /> : null;
}

const TimetableChapter = dynamic(
  () => import('@/components/TimetableChapter').then((m) => m.TimetableChapter),
  { ssr: false, loading: () => <DelayedChapterFallback variant="timetable" /> }
);
const MessagesChapter = dynamic(
  () => import('@/components/MessagesChapter').then((m) => m.MessagesChapter),
  { ssr: false, loading: () => <DelayedChapterFallback variant="messages" /> }
);
const MapChapter = dynamic(
  () => import('@/components/MapChapter').then((m) => m.MapChapter),
  { ssr: false, loading: () => <DelayedChapterFallback variant="map" /> }
);
const KomaTomoChapter = dynamic(
  () => import('@/components/KomaTomoChapter').then((m) => m.KomaTomoChapter),
  { ssr: false, loading: () => <DelayedChapterFallback variant="komatomo" /> }
);

type HomeChapterViewportProps = {
  accountRoleMode: import("@/types/komanavi").AccountRoleMode;
  activeChapter: number;
  activeDmId: string | null;
  activePlan: PlanCode;
  assignedCampus: string;
  blockedPostIds: string[];
  blockedAuthors: string[];
  byokAiProvider: "gemini" | "openai";
  byokGeminiKey: string;
  cafeteriaPrefs: CafeteriaUserPrefs;
  campusData: Record<string, import("@/types/komanavi").CampusMapData>;
  changeSharing: (next: boolean) => Promise<boolean>;
  chapterViewportProps: { onScroll: (e: React.UIEvent<HTMLElement>) => void; onClickCapture: (e: React.MouseEvent<HTMLElement>) => void; onWheel: (e: React.WheelEvent<HTMLElement>) => void; onTouchStart: (e: React.TouchEvent<HTMLElement>) => void; onTouchMove: (e: React.TouchEvent<HTMLElement>) => void; onTouchEnd: () => void; onTouchCancel: () => void; onPointerDown: (e: React.PointerEvent<HTMLElement>) => void; onPointerMove: (e: React.PointerEvent<HTMLElement>) => void; onPointerUp: (e: React.PointerEvent<HTMLElement>) => void; onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void; };
  courseCatalog: import("@/data/courseCatalog").CourseCatalogItem[];
  currentUserPrefsSnapshot: RemoteUserAppPrefs;
  customPhotoUrl: string | null;
  dailyLikesUsed: number;
  dismissedTips: string[];
  dmWatermarks: Record<string, import("@/lib/unreadState").RoomReadWatermark>;
  doodleIdx: number;
  email: string;
  exp: number;
  externalKomaTarget: { seq: number; kind: "koma_dm" | "koma_match" | "talk_request" | "feed_comment"; threadId?: string; profileId?: string; postId?: string; } | null;
  faculty: string;
  favoriteLines: string[];
  favoriteStations: string[];
  friendNotes: import("@/types/komanavi").FriendNote[];
  graduationSettings: import("@/types/komanavi").GraduationSettings;
  onAddComment: (postId: string, text: string, replyToLabel?: string) => void;
  handleAddCourseReview: (courseCode: string, review: { overall: number; easiness: number; fulfillment: number; workload: number; attendance: string; examFormat: string; comment: string; }, options?: { persistedRemotely?: boolean; }) => void;
  handleAddCustomTransitFavorite: (kind: "station" | "line", value: string) => void;
  handleAddSingleCourse: (course: Omit<TimetableCourse, "id">, targetPlanParam?: PlanCode) => string;
  handleAddTimetableReview: (courseId: string, text: string) => void;
  handleApplyCancelNoticeToTimetable: (noticeText: string) => void;
  handleApplyOfficialAccount: (payload: { organizationName: string; departmentRole: string; officialEmail: string; }) => Promise<void>;
  handleBlockAuthor: (authorLabel: string, meta?: { postId?: string; authorId?: string | null; isAnon?: boolean; }) => void;
  handleBlockDmUser: (blockedId: string, blockedName: string) => Promise<void>;
  handleBlockKomaProfile: (profileId: string, name: string) => Promise<void> | undefined;
  handleChangeMapRadius: (r: import("@/types/komanavi").MapRadiusMeters) => void;
  handleClearExternalOpenGroupId: () => void;
  handleClearExternalOpenKomaTarget: () => void;
  handleCreateDmThread: (payload: { clientTempId?: string; category: "\u53CB\u3060\u3061" | "\u30B5\u30FC\u30AF\u30EB"; name: string; sub?: string; doodleIdx?: number; circleBadge?: import("@/types/komanavi").CircleBadgeConfig | null; members?: import("@/types/komanavi").DmThreadMember[]; initialMessage?: string; initialExtra?: Partial<import("@/types/komanavi").ChatMessage>; }) => Promise<null> | Promise<{ threadId: string; remoteRoomId: string | null; messageSent: boolean; }>;
  handleCreateMiniBoard: (name: string, meta?: import("@/lib/miniBoardSystem").MiniBoardMetaRecord) => void;
  onCreatePost: (board: string, anon: boolean, title: string, body: string, fleaSpot?: string, media?: { images?: import("@/types/komanavi").BoardPostImage[]; embedUrl?: string | null; courseTag?: string; fleaPrice?: number | null; }, fleaSpotCoords?: { lat: number; lng: number; } | null) => Promise<boolean>;
  handleCreatePrivateKonomiCard: (label: string) => void;
  handleCycleFleaStatus: (postId: string) => void;
  handleDeleteComment: (postId: string, commentId: string) => void;
  handleDeleteCourse: (courseId: string) => void;
  handleDeleteCourseReview: (courseCode: string, reviewId: string) => void;
  onDeleteThread: (threadId: string) => void;
  onDeletePost: (postId: string) => void;
  handleDeleteSemesterArchive: (archiveId: string) => void;
  handleEnsureDmRoomId: (threadId: string) => Promise<string | null>;
  handleEnsureKomaThreadId: (kthId: string) => Promise<string | null>;
  handleExitKomaChapter: () => void;
  onHidePost: (id: string) => void;
  handleInviteToDmThread: (threadId: string, members: Array<{ id: string; name: string; sub: string; doodleIdx: number; }>) => void;
  handleKickDmThreadMember: (threadId: string, memberId: string) => void;
  handleKomaSafetyReport: (profileId: string, name: string) => Promise<void>;
  onLeaveThread: (threadId: string) => void;
  handleMarkDmThreadRead: (id: string) => void;
  handleMarkKomaOneTimeOpened: (kthId: string, msgId: string) => void;
  handleMarkKomaThreadRead: (kthId: string) => void;
  onMessageFleaSeller: (post: import("@/types/komanavi").PostItem) => Promise<boolean>;
  handleOpenCourseSearchForUni: (uniName: string, liveCourses: import("@/lib/komanaviService").LiveCourseV6[]) => void;
  handleOpenDmThread: (id: string | null) => void;
  handleOpenPostView: (postId: string) => void;
  handlePromoteKomaToMap: (kthId: string) => void;
  handleRefreshHomeBoards: () => Promise<void>;
  handleRenameDmThread: (threadId: string, nextName: string) => void;
  handleRenameMiniBoard: (oldName: string, newName: string) => void;
  handleReplaceActivePlanCourses: (imported: Omit<TimetableCourse, "id">[], matchedCatalogItems?: import("@/data/courseCatalog").CourseCatalogItem[]) => Promise<boolean>;
  onReportPost: (id: string) => void;
  handleRespondIcebreakerRequest: (reqId: string) => void;
  handleRestoreHiddenPosts: () => void;
  handleRetryDmMessage: (threadId: string, failedMsg: import("@/types/komanavi").ChatMessage) => void;
  handleUnsendDmMessage: (threadId: string, msgId: string) => Promise<boolean>;
  handleSaveSemesterArchive: (semesterLabel?: string) => void;
  handleSelectBoardFromDrawer: (name: string) => void;
  handleSelectPlan: (plan: PlanCode) => void;
  handleSendDm: (threadId: string, text: string, extra?: Partial<import("@/types/komanavi").ChatMessage>) => Promise<boolean>;
  handleSendKomaOneTimePhoto: (kthId: string, mediaUrl?: string) => void;
  handleSendKomaText: (kthId: string, text: string, extra?: Partial<import("@/types/komanavi").ChatMessage>) => Promise<boolean>;
  handleUnsendKomaMessage: (kthId: string, msgId: string) => Promise<boolean>;
  handleSendMessageFromMap: (threadId: string, friendName: string, areaLabel?: string) => void;
  onStartChat: (profileId: string, peerFallback?: { name?: string; sub?: string; doodleIdx?: number; receivedRequest?: string; initialMessage?: string; onRemoteThreadReady?: (remoteThreadId: string) => void; }) => string;
  handleSubmitMiniBoardRequest: (appRecord: import("@/lib/miniBoardSystem").MiniBoardApplicationRecord) => void;
  onSwapCourses: (firstId: string, firstPatch: Partial<TimetableCourse>, secondId: string, secondPatch: Partial<TimetableCourse>) => void;
  handleToggleBoardFav: (id: string) => void;
  handleToggleFavoriteLine: (line: string) => void;
  handleToggleFavoriteStation: (station: string) => void;
  handleToggleKomaLike: (profileId: string, likeMessage?: string, isFreePick?: boolean) => void;
  handleToggleLocationSharing: () => void;
  handleTogglePostLike: (id: string) => void;
  handleUnblockAuthor: (authorKey: string) => Promise<boolean>;
  handleUnblockKomaProfile: (profileId: string) => Promise<boolean>;
  onUpdateCourse: (courseId: string, patch: Partial<TimetableCourse>) => void;
  handleUpdateCourseTips: (courseCode: string, aiStudyTips: string[], attribution?: string, extra?: { summaryJp?: string; tags?: string[]; sampleReview?: string; modelName?: string; qualityTier?: "standard" | "high"; billingSource?: "cache" | "server" | "byok"; }) => void;
  onUpdateThreadCircleBadge: (threadId: string, nextBadge: import("@/types/komanavi").CircleBadgeConfig | null) => void;
  handleUpdateGraduationSettings: (patch: Partial<import("@/types/komanavi").GraduationSettings>) => void;
  onUpdateMyKomaProfile: (next: { nickname?: string; konomiCards: string[]; specs: import("@/types/komanavi").KomaSpecs; photos: import("@/types/komanavi").KomaPhotoItem[]; gender?: "\u7537\u6027" | "\u5973\u6027" | "\u975E\u516C\u958B"; purposeBadge: import("@/types/komanavi").KomaPurposeBadge; showGender?: boolean; showFaculty: boolean; showGrade: boolean; qa?: Array<{ q: string; a: string; }>; }) => void;
  handleVoteComment: (postId: string, commentId: string, dir: "up" | "down") => void;
  homeRefreshSignal: number;
  homeSearchOpen: boolean;
  incomingIcebreakerRequests: IncomingIcebreakerRequest[];
  isAdminUser: boolean;
  isGuest: boolean;
  isMasterEmail: boolean;
  komaGenderSelf: "男性" | "女性" | "非公開";
  komaProfiles: import("@/types/komanavi").KomaProfile[];
  komaPurposeBadge: import("@/types/komanavi").KomaPurposeBadge;
  komaResetSignal: number;
  komaShowFaculty: boolean;
  komaShowGender: boolean;
  komaShowGrade: boolean;
  komaThreads: import("@/types/komanavi").KomaThread[];
  mapRadiusMeters: import("@/types/komanavi").MapRadiusMeters;
  msgResetToAllSignal: number;
  msgToggleFilterSignal: number;
  myKonomiCards: string[];
  myPhotos: import("@/types/komanavi").KomaPhotoItem[];
  myPrivateCustomCards: string[];
  myQaAnswers: { q: string; a: string; }[];
  mySpecs: import("@/types/komanavi").KomaSpecs;
  nickname: string;
  notices: import("@/types/komanavi").NoticeItem[];
  officialAccountVerified: boolean;
  offlineQueueScope: string;
  onboarded: true;
  openAcJpUpgradeModal: (reason?: string) => void;
  peerDriftPts: number;
  pendingBoardPostId: string | null;
  pendingGroupInviteId: string | null;
  pendingGroupOpenMode: "chat" | "detail";
  pendingHomeNoticeTarget: (HomeNoticeDeepLinkTarget & { token: string; }) | null;
  pendingMiniSlug: string | null;
  pendingTimetableCourseTarget: { courseName?: string; token: string; } | null;
  permCalendar: boolean;
  permLocation: boolean;
  plans: Record<PlanCode, TimetableCourse[]>;
  posts: import("@/types/komanavi").PostItem[];
  provisionalReadOnly: boolean;
  provisionalStatus: ProvisionalStatus;
  purchasedLikes: number;
  qaTypingThreadIds: Record<string, boolean>;
  qaUnreadPendingThreadIds: Record<string, boolean>;
  refreshLiveTransit: () => Promise<void>;
  releaseBoardDirectory: import("@/types/komanavi").BoardDirectoryItem[];
  remoteSyncInFlight: boolean;
  remoteSynced: boolean;
  requireAuthGate: (reasonText: string, title?: string) => void;
  selectedCampus: string;
  semesterArchives: import("@/types/komanavi").SemesterArchiveRecord[];
  sessionUserId: string | null;
  setCafeteriaPrefs: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<CafeteriaUserPrefs>>;
  setCourseSearchOpen: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<boolean>>;
  setCourseSearchQuery: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<string>>;
  setCourseSearchTargetCode: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<string | null>>;
  setCourseSearchTargetProfessor: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<string | null>>;
  setDismissedTips: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<string[]>>;
  setFocusMyPageSection: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<"byok" | "support" | null>>;
  setHomeSearchOpen: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<boolean>>;
  setLegalCenterState: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<{ tab: import("@/data/legalDocuments").LegalDocTab; reportTarget?: string | null; } | null>>;
  setMsgToggleFilterSignal: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<number>>;
  setPendingBoardPostId: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<string | null>>;
  setPendingHomeNoticeTarget: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<(HomeNoticeDeepLinkTarget & { token: string; }) | null>>;
  setPendingMiniSlug: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<string | null>>;
  setPendingTimetableCourseTarget: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<{ courseName?: string; token: string; } | null>>;
  setPosts: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<import("@/types/komanavi").PostItem[]>>;
  setScheduleNoticeDraft: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<ScheduleNoticeDraft | null>>;
  setSelectedCampus: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<string>>;
  setShowMyPage: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<boolean>>;
  setShowNotificationInbox: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<boolean>>;
  setShowRankSheet: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").Dispatch<import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").SetStateAction<boolean>>;
  sharingDisplay: boolean;
  sharingPending: boolean;
  showToast: (message: string) => void;
  showTutorial: boolean;
  switchChapter: (idx: number, snapDurationMs?: number) => void;
  syllabusCourses: import("@/data/syllabus").SyllabusCourseEntry[];
  trackRef: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").RefObject<HTMLDivElement | null>;
  tutorialLiveActive: boolean;
  tutorialLiveStepIdx: number;
  uni: string;
  unreadSummary: import("@/lib/unreadState").UnreadAggregationSummary;
  verificationTier: VerificationTier;
  viewportRef: import("C:/Users/user/.gemini/antigravity/scratch/komanavi/node_modules/.pnpm/@types+react@19.3.3/node_modules/@types/react/index").RefObject<HTMLDivElement | null>;
  welcomePackPurchased: boolean;
  year: string;
};

export function HomeChapterViewport({ accountRoleMode, activeChapter, activeDmId, activePlan, assignedCampus, blockedPostIds: blockedAnonPostIds, blockedAuthors, byokAiProvider, byokGeminiKey, cafeteriaPrefs, campusData, changeSharing, chapterViewportProps, courseCatalog, currentUserPrefsSnapshot, customPhotoUrl, dailyLikesUsed, dismissedTips, dmWatermarks, doodleIdx, email, exp, externalKomaTarget, faculty, favoriteLines, favoriteStations, friendNotes, graduationSettings, onAddComment: handleAddComment, handleAddCourseReview, handleAddCustomTransitFavorite, handleAddSingleCourse, handleAddTimetableReview, handleApplyCancelNoticeToTimetable, handleApplyOfficialAccount, handleBlockAuthor, handleBlockDmUser, handleBlockKomaProfile, handleChangeMapRadius, handleClearExternalOpenGroupId, handleClearExternalOpenKomaTarget, handleCreateDmThread, handleCreateMiniBoard, onCreatePost: handleCreatePost, handleCreatePrivateKonomiCard, handleCycleFleaStatus, handleDeleteComment, handleDeleteCourse, handleDeleteCourseReview, onDeleteThread: handleDeleteDmThread, onDeletePost: handleDeletePost, handleDeleteSemesterArchive, handleEnsureDmRoomId, handleEnsureKomaThreadId, handleExitKomaChapter, onHidePost: handleHidePost, handleInviteToDmThread, handleKickDmThreadMember, handleKomaSafetyReport, onLeaveThread: handleLeaveDmThread, handleMarkDmThreadRead, handleMarkKomaOneTimeOpened, handleMarkKomaThreadRead, onMessageFleaSeller: handleMessageFleaSeller, handleOpenCourseSearchForUni, handleOpenDmThread, handleOpenPostView, handlePromoteKomaToMap, handleRefreshHomeBoards, handleRenameDmThread, handleRenameMiniBoard, handleReplaceActivePlanCourses, onReportPost: handleReportPost, handleRespondIcebreakerRequest, handleRestoreHiddenPosts, handleRetryDmMessage, handleUnsendDmMessage, handleSaveSemesterArchive, handleSelectBoardFromDrawer, handleSelectPlan, handleSendDm, handleSendKomaOneTimePhoto, handleSendKomaText, handleUnsendKomaMessage, handleSendMessageFromMap, onStartChat: handleStartKomaChat, handleSubmitMiniBoardRequest, onSwapCourses: handleSwapCourses, handleToggleBoardFav, handleToggleFavoriteLine, handleToggleFavoriteStation, handleToggleKomaLike, handleToggleLocationSharing, handleTogglePostLike, handleUnblockAuthor, handleUnblockKomaProfile, onUpdateCourse: handleUpdateCourse, handleUpdateCourseTips, onUpdateThreadCircleBadge: handleUpdateDmThreadCircleBadge, handleUpdateGraduationSettings, onUpdateMyKomaProfile: handleUpdateMyKomaProfile, handleVoteComment, homeRefreshSignal, homeSearchOpen, incomingIcebreakerRequests, isAdminUser, isGuest, isMasterEmail, komaGenderSelf, komaProfiles, komaPurposeBadge, komaResetSignal, komaShowFaculty, komaShowGender, komaShowGrade, komaThreads, mapRadiusMeters, msgResetToAllSignal, msgToggleFilterSignal, myKonomiCards, myPhotos, myPrivateCustomCards, myQaAnswers, mySpecs, nickname, notices, officialAccountVerified, offlineQueueScope, onboarded, openAcJpUpgradeModal, peerDriftPts, pendingBoardPostId, pendingGroupInviteId, pendingGroupOpenMode, pendingHomeNoticeTarget, pendingMiniSlug, pendingTimetableCourseTarget, permCalendar, permLocation, plans, posts, provisionalReadOnly, provisionalStatus, purchasedLikes, qaTypingThreadIds, qaUnreadPendingThreadIds, refreshLiveTransit, releaseBoardDirectory, remoteSyncInFlight, remoteSynced, requireAuthGate, selectedCampus, semesterArchives, sessionUserId, setCafeteriaPrefs, setCourseSearchOpen, setCourseSearchQuery, setCourseSearchTargetCode, setCourseSearchTargetProfessor, setDismissedTips, setFocusMyPageSection, setHomeSearchOpen, setLegalCenterState, setMsgToggleFilterSignal, setPendingBoardPostId, setPendingHomeNoticeTarget, setPendingMiniSlug, setPendingTimetableCourseTarget, setPosts, setScheduleNoticeDraft, setSelectedCampus, setShowMyPage, setShowNotificationInbox, setShowRankSheet, sharingDisplay, sharingPending, showToast, showTutorial, switchChapter, syllabusCourses, trackRef, tutorialLiveActive, tutorialLiveStepIdx, uni, unreadSummary, verificationTier, viewportRef, welcomePackPurchased, year }: HomeChapterViewportProps) {
  // Mount only active chapter on frame 0; lazily mount other chapters on first visit (or idle warm for MapChapter)
  // so cold startup never runs 5 heavy chapter trees + background network fetches simultaneously.
  const [mountedMask, setMountedMask] = useState<number>(() => (1 << 0) | (1 << activeChapter));

  useEffect(() => {
    setMountedMask((prev) => {
      let next = prev | (1 << activeChapter);
      if (pendingTimetableCourseTarget) next |= 1 << 1;
      if (activeDmId) next |= 1 << 2;
      if (pendingGroupInviteId || externalKomaTarget) next |= 1 << 4;
      return next === prev ? prev : next;
    });
  }, [activeChapter, pendingTimetableCourseTarget, activeDmId, pendingGroupInviteId, externalKomaTarget]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Prefetch dynamic chapter chunks and warm MapChapter cleanly during idle time after initial paint
    const warmTimer = window.setTimeout(() => {
      void import('@/components/TimetableChapter');
      void import('@/components/MessagesChapter');
      void import('@/components/MapChapter');
      void import('@/components/KomaTomoChapter');
      setMountedMask((prev) => prev | (1 << 3));
    }, 650);
    return () => window.clearTimeout(warmTimer);
  }, []);

  const activePlanCourses = useMemo(() => plans[activePlan] ?? [], [plans, activePlan]);
  const myCourseNames = useMemo(
    () => Array.from(new Set(activePlanCourses.map((c) => c.name).filter(Boolean))),
    [activePlanCourses]
  );
  const myFreeSlotLabels = useMemo(() => {
    const busy = new Set(activePlanCourses.flatMap((course) =>
      Array.from({ length: Math.max(1, Math.min(8, course.spanPeriods ?? 1)) },
        (_, offset) => `${course.day}-${course.period + offset}`)
    ));
    const orderedDays = ['月曜', '火曜', '水曜', '木曜', '金曜'];
    if (activePlanCourses.some((course) => course.day === 5)) orderedDays.push('土曜');
    const periodCount = getClassHours(uni, faculty)?.length ?? 6;
    const free: string[] = [];
    for (let d = 0; d < orderedDays.length; d += 1) {
      for (let p = 1; p <= periodCount; p += 1) {
        if (!busy.has(`${d}-${p}`)) free.push(`${orderedDays[d]} ${p}限`);
      }
    }
    return free;
  }, [activePlanCourses, faculty, uni]);
  const messagesSwipeEdges = useMemo(
    () => ({ right: () => switchChapter(1), left: () => switchChapter(3) }),
    [switchChapter]
  );

  const isTimetableMounted = (mountedMask & (1 << 1)) !== 0 || activeChapter === 1;
  const isMessagesMounted = (mountedMask & (1 << 2)) !== 0 || activeChapter === 2;
  const isMapMounted = (mountedMask & (1 << 3)) !== 0 || activeChapter === 3;
  const isKomaMounted = (mountedMask & (1 << 4)) !== 0 || activeChapter === 4;

  return (
    <div className="flex-1 min-h-0 min-w-0 w-full flex flex-row overflow-hidden">
      <TabletNavRail
        uni={uni}
        nickname={nickname}
        activeChapter={activeChapter}
        messageUnreadCount={unreadSummary.messageTabUnreadCount}
        komaUnreadCount={unreadSummary.komaTabUnreadCount}
        notificationUnreadCount={unreadSummary.unreadAppNotificationCount}
        doodleIdx={doodleIdx}
        customPhotoUrl={customPhotoUrl}
        onSelectChapter={(idx) => {
          if (idx === 2 && activeChapter === 2) {
            setMsgToggleFilterSignal((s) => s + 1);
          }
          switchChapter(idx);
        }}
        onOpenNotifications={() => setShowNotificationInbox(true)}
        onOpenMyPage={() => setShowMyPage(true)}
      />
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          <main
            ref={viewportRef}
            data-kn-main-viewport="true"
            style={{ touchAction: 'manipulation' }}
            className="flex-1 min-h-0 min-w-0 overflow-hidden bg-[#FFFFFF] relative select-none sm:select-text"
            {...chapterViewportProps}
          >
            <div
              ref={trackRef}
              style={{
                display: 'flex',
                width: '500%',
                height: '100%',
                transition: 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)',
                transform: `translate3d(${-activeChapter * 20}%, 0, 0)`,
              }}
            >
              <section
                data-chapter-active={activeChapter === 0 ? 'true' : 'false'}
                className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar flex flex-col bg-[var(--kn-bg)]"
              >
                <HomeBoardChapter
                  uni={uni}
                  resetSignal={homeRefreshSignal}
                  userId={offlineQueueScope}
                  isGuest={isGuest}
                  verificationTier={isMasterEmail ? 'verified_student' : verificationTier}
                  provisionalStatus={isMasterEmail ? 'approved' : provisionalStatus}
                  provisionalReadOnly={isMasterEmail ? false : provisionalReadOnly}
                  onOpenAcJpUpgrade={openAcJpUpgradeModal}
                  onRequireAuthGate={requireAuthGate}
                  onMergeGuestPostDetail={(detailPost) => {
                    setPosts((prev) => {
                      const exists = prev.some((p) => p.id === detailPost.id);
                      if (!exists) return [detailPost, ...prev];
                      return prev.map((p) => (p.id === detailPost.id ? { ...p, ...detailPost } : p));
                    });
                  }}
                  nickname={nickname}
                  faculty={faculty}
                  isMasterUser={isMasterEmail}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  exp={exp}
                  peerDriftPts={peerDriftPts}
                  accountRoleMode={accountRoleMode}
                  boardDirectory={releaseBoardDirectory}
                  myCourses={plans[activePlan] ?? []}
                  notices={notices}
                  posts={posts}
                  isLoadingFeed={remoteSyncInFlight && posts.length === 0}
                  blockedAuthors={blockedAuthors}
                  blockedPostIds={blockedAnonPostIds}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 0 && !dismissedTips.includes('board_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('board_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'board_modal_v1']);
                    }
                  }}
                  onOpenRank={() => setShowRankSheet(true)}
                  onOpenMyPage={() => setShowMyPage(true)}
                  onSearchOpenChange={setHomeSearchOpen}
                  isActive={activeChapter === 0}
                  unreadNotificationsCount={unreadSummary.unreadAppNotificationCount}
                  onOpenNotifications={() => setShowNotificationInbox(true)}
                  externalOpenPostId={pendingBoardPostId}
                  onClearExternalOpenPostId={() => setPendingBoardPostId(null)}
                  externalOpenNoticeTarget={pendingHomeNoticeTarget}
                  onClearExternalOpenNoticeTarget={() => setPendingHomeNoticeTarget(null)}
                  externalOpenMiniSlug={pendingMiniSlug}
                  onClearExternalOpenMiniSlug={() => setPendingMiniSlug(null)}
                  onApplyNoticeCourseStatus={(notice) => {
                    const noticeText = [notice.title, notice.detail, notice.sourceUrl]
                      .filter(Boolean)
                      .join('\n');
                    setScheduleNoticeDraft({
                      noticeText,
                      matchedCourseId: notice.matchedCourseId ?? undefined,
                      initialAction: notice.noticeAction ?? undefined,
                      closeDmOnApply: false,
                    });
                  }}
                  onRefresh={handleRefreshHomeBoards}
                  assignedCampus={
                    selectedCampus && campusData[selectedCampus]
                      ? selectedCampus
                      : assignedCampus
                  }
                  mapCenter={campusData[selectedCampus]?.center}
                  favoriteStations={favoriteStations}
                  favoriteLines={favoriteLines}
                  onToggleFavoriteStation={handleToggleFavoriteStation}
                  onToggleFavoriteLine={handleToggleFavoriteLine}
                  onAddCustomTransitFavorite={handleAddCustomTransitFavorite}
                  onRefreshTransit={refreshLiveTransit}
                  cafeteriaPrefs={cafeteriaPrefs}
                  onChangeCafeteriaPrefs={(nextPrefs: CafeteriaUserPrefs) => {
                    const normalized = normalizeCafeteriaUserPrefs(nextPrefs);
                    setCafeteriaPrefs(normalized);
                    saveLocalCafeteriaUserPrefs(offlineQueueScope, normalized);
                    if (sessionUserId && !isGuest) {
                      const nextAppPrefs: RemoteUserAppPrefs = {
                        ...currentUserPrefsSnapshot,
                        cafeteriaPrefs: normalized,
                      };
                      saveMemberUserPrefs(sessionUserId, nextAppPrefs);
                      void updateRemoteUserSettings(sessionUserId, { app_prefs: nextAppPrefs });
                      void syncCafeteriaPrefsToPushTokens({
                        userId: sessionUserId,
                        cafeteriaPrefs: normalized,
                      });
                    }
                  }}
                  onOpenLegalReport={(target) => setLegalCenterState({ tab: 'copyright', reportTarget: target })}
                  onMessageFleaSeller={handleMessageFleaSeller}
                  onBlockAuthor={handleBlockAuthor}
                  onUnblockAuthor={handleUnblockAuthor}
                  onOpenCourseSearch={(q) => {
                    setCourseSearchQuery(q ?? '');
                    setCourseSearchTargetCode(null);
                    setCourseSearchTargetProfessor(null);
                    setCourseSearchOpen(true);
                  }}
                  courseCatalog={courseCatalog}
                  onOpenCourseDetailFromSearch={(course) => {
                    setCourseSearchQuery(course.title);
                    setCourseSearchTargetCode(course.courseCode);
                    setCourseSearchTargetProfessor(null);
                    setCourseSearchOpen(true);
                  }}
                  onOpenProfessorFromSearch={(profName) => {
                    setCourseSearchQuery(profName);
                    setCourseSearchTargetCode(null);
                    setCourseSearchTargetProfessor(profName);
                    setCourseSearchOpen(true);
                  }}
                  onSelectBoardFromDrawer={handleSelectBoardFromDrawer}
                  onToggleBoardFav={handleToggleBoardFav}
                  onCreateMiniBoard={handleCreateMiniBoard}
                  onSubmitMiniBoardRequest={handleSubmitMiniBoardRequest}
                  onRenameMiniBoard={handleRenameMiniBoard}
                  onTogglePostLike={handleTogglePostLike}
                  onCycleFleaStatus={handleCycleFleaStatus}
                  onReportPost={handleReportPost}
                  onOpenPostView={handleOpenPostView}
                  onVoteComment={handleVoteComment}
                  onAddComment={handleAddComment}
                  onCreatePost={handleCreatePost}
                  onHidePost={handleHidePost}
                  onDeletePost={handleDeletePost}
                  onDeleteComment={handleDeleteComment}
                  onRestoreHiddenPosts={handleRestoreHiddenPosts}
                  onToast={showToast}
                />
              </section>

              <section
                data-chapter-active={activeChapter === 1 ? 'true' : 'false'}
                className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar bg-[var(--kn-bg)]"
              >
                {isTimetableMounted && (
                <TimetableChapter
                  uni={uni}
                  isActive={activeChapter === 1}
                  faculty={faculty}
                  year={year}
                  isGuest={isGuest}
                  verificationTier={isMasterEmail ? 'verified_student' : verificationTier}
                  onOpenAcJpUpgrade={openAcJpUpgradeModal}
                  onRequireAuthGate={requireAuthGate}
                  activePlan={activePlan}
                  plans={plans}
                  syllabusCourses={syllabusCourses}
                  courseCatalog={courseCatalog}
                  graduationSettings={graduationSettings}
                  accountRoleMode={accountRoleMode}
                  tutorialActive={tutorialLiveActive}
                  semesterArchives={semesterArchives}
                  onSaveSemesterArchive={handleSaveSemesterArchive}
                  onDeleteSemesterArchive={handleDeleteSemesterArchive}
                  permCalendar={permCalendar}
                  onOpenCalendarSettings={() => setShowMyPage(true)}
                  byokAiProvider={byokAiProvider}
                  byokGeminiKey={byokGeminiKey}
                  userId={sessionUserId}
                  userEmail={email}
                  isAdminUser={isAdminUser}
                  isMasterUser={isMasterEmail}
                  authorLabel={`匿名 · ${formatCommunityRankLabel(exp, uni, peerDriftPts)}`}
                  onAddCourseReview={handleAddCourseReview}
                  onDeleteCourseReview={handleDeleteCourseReview}
                  onToast={showToast}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 1 && !dismissedTips.includes('timetable_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('timetable_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'timetable_modal_v1']);
                    }
                  }}
                  externalOpenCourseTarget={pendingTimetableCourseTarget}
                  onClearExternalOpenCourseTarget={() => setPendingTimetableCourseTarget(null)}
                  onUpdateCourseTips={handleUpdateCourseTips}
                  onNavigateToAiSettings={() => {
                    setFocusMyPageSection('byok');
                    setShowMyPage(true);
                  }}
                  onOpenLegalReport={(target) => setLegalCenterState({ tab: 'copyright', reportTarget: target })}
                  onSelectPlan={handleSelectPlan}
                  remoteSynced={remoteSynced}
                  onImportCourses={handleReplaceActivePlanCourses}
                  onSwapCourses={handleSwapCourses}
                  onUpdateCourse={handleUpdateCourse}
                  onAddReview={handleAddTimetableReview}
                  onDeleteCourse={handleDeleteCourse}
                  onAddCourse={handleAddSingleCourse}
                  onUpdateGraduationSettings={handleUpdateGraduationSettings}
                  onOpenCourseSearch={(q, code) => {
                    setCourseSearchQuery(q ?? '');
                    setCourseSearchTargetCode(code ?? null);
                    setCourseSearchOpen(true);
                  }}
                />
                )}
              </section>

              <section
                data-chapter-active={activeChapter === 2 ? 'true' : 'false'}
                className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar flex flex-col bg-[var(--kn-surface)]"
              >
                {isMessagesMounted && (
                <MessagesChapter
                  isActive={activeChapter === 2}
                  swipeEdges={messagesSwipeEdges}
                  toggleFilterSignal={msgToggleFilterSignal}
                  resetToAllSignal={msgResetToAllSignal}
                  uni={uni}
                  userId={sessionUserId}
                  isGuest={isGuest}
                  tutorialActive={tutorialLiveActive}
                  tutorialStepId={
                    tutorialLiveActive
                      ? (isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META)[tutorialLiveStepIdx]?.id ?? null
                      : null
                  }
                  typingThreadIds={qaTypingThreadIds}
                  unreadPendingThreadIds={qaUnreadPendingThreadIds}
                  onRequireAuthGate={requireAuthGate}
                  myName={nickname}
                  myFaculty={faculty}
                  myYear={year}
                  mapCenter={campusData[selectedCampus]?.center}
                  myCourseNames={myCourseNames}
                  myDoodleIdx={doodleIdx}
                  myCustomPhotoUrl={customPhotoUrl}
                  mySpecs={mySpecs}
                  myPurposeBadge={komaPurposeBadge}
                  myFreeSlotLabels={myFreeSlotLabels}
                  friendNotes={friendNotes}
                  dmThreads={unreadSummary.reconciledDmThreads}
                  isLoadingThreads={remoteSyncInFlight && unreadSummary.reconciledDmThreads.length === 0}
                  komaProfiles={komaProfiles}
                  komaThreads={komaThreads}
                  activeThreadId={activeDmId}
                  blockedAuthors={blockedAuthors}
                  universityId={getUniversityId(uni)}
                  onBlockUser={handleBlockDmUser}
                  onCreateThread={handleCreateDmThread}
                  onDeleteThread={handleDeleteDmThread}
                  onLeaveThread={handleLeaveDmThread}
                  onRenameThread={handleRenameDmThread}
                  onUpdateThreadCircleBadge={handleUpdateDmThreadCircleBadge}
                  onInviteToThread={handleInviteToDmThread}
                  onKickThreadMember={handleKickDmThreadMember}
                  officialAccountVerified={officialAccountVerified}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 2 && !dismissedTips.includes('messages_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('messages_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'messages_modal_v1']);
                    }
                  }}
                  onApplyOfficialAccount={handleApplyOfficialAccount}
                  onOpenThread={handleOpenDmThread}
                  onMarkThreadRead={handleMarkDmThreadRead}
                  readWatermarks={dmWatermarks}
                  onEnsureDmRoomId={handleEnsureDmRoomId}
                  onRetryDmMessage={handleRetryDmMessage}
                  onUnsendDmMessage={handleUnsendDmMessage}
                  onSendDm={handleSendDm}
                  onApplyCancelNoticeToTimetable={handleApplyCancelNoticeToTimetable}
                  onJumpToMap={() => switchChapter(3)}
                  onOpenMyPage={() => setShowMyPage(true)}
                  onRefresh={handleRefreshHomeBoards}
                  onToast={showToast}
                />
                )}
              </section>

              <section
                data-chapter-active={activeChapter === 3 ? 'true' : 'false'}
                className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar flex flex-col"
              >
                {isMapMounted && (
                <MapChapter
                  uni={uni}
                  isActive={activeChapter === 3}
                  userId={sessionUserId || email || 'local-student'}
                  isGuest={isGuest}
                  onRequireAuthGate={requireAuthGate}
                  isAuthenticatedUser={Boolean(sessionUserId)}
                  isMasterUser={isMasterEmail}
                  nickname={nickname}
                  sharingDisplay={sharingDisplay}
                      sharingPending={sharingPending}
                      locationSharing={FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation && permLocation}
                  faculty={faculty}
                  assignedCampus={assignedCampus}
                  selectedCampus={selectedCampus}
                  campusData={campusData}
                  friendNotes={friendNotes}
                  radiusMeters={mapRadiusMeters}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  favoriteStations={favoriteStations}
                  favoriteLines={favoriteLines}
                  onToggleFavoriteStation={handleToggleFavoriteStation}
                  onToggleFavoriteLine={handleToggleFavoriteLine}
                  onAddCustomTransitFavorite={handleAddCustomTransitFavorite}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 3 && !dismissedTips.includes('map_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('map_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'map_modal_v1']);
                    }
                  }}
                  onChangeRadius={handleChangeMapRadius}
                  onToggleLocation={handleToggleLocationSharing}
                  onSetLocationSharing={changeSharing}
                  onSelectCampus={setSelectedCampus}
                  onOpenCourseSearchForUni={handleOpenCourseSearchForUni}
                  onSendMessageFromMap={handleSendMessageFromMap}
                />
                )}
              </section>

              <section
                data-chapter-active={activeChapter === 4 ? 'true' : 'false'}
                className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar flex flex-col bg-[var(--kn-surface)]"
              >
                {isKomaMounted && (
                <KomaTomoChapter
                  isActive={activeChapter === 4}
                  onSwipeToMap={() => switchChapter(3)}
                  onExit={handleExitKomaChapter}
                  resetSignal={komaResetSignal}
                  uni={uni}
                  userId={sessionUserId}
                  isGuest={isGuest}
                  typingThreadIds={qaTypingThreadIds}
                  unreadPendingThreadIds={qaUnreadPendingThreadIds}
                  onRequireAuthGate={requireAuthGate}
                  userEmail={email}
                  isAdminUser={isAdminUser}
                  isMasterUser={isMasterEmail}
                  externalOpenGroupId={pendingGroupInviteId}
                  externalOpenGroupMode={pendingGroupOpenMode}
                  onClearExternalOpenGroupId={handleClearExternalOpenGroupId}
                  externalOpenKomaTarget={externalKomaTarget}
                  onClearExternalOpenKomaTarget={handleClearExternalOpenKomaTarget}
                  accountRoleMode={accountRoleMode}
                  myName={nickname}
                  mapCenter={campusData[selectedCampus]?.center}
                  myFaculty={faculty}
                  byokAiProvider={byokAiProvider}
                  byokApiKey={byokGeminiKey}
                  myYear={year}
                  myGender={komaGenderSelf}
                  myCampus={assignedCampus}
                  myShowGender={komaShowGender}
                  myShowFaculty={komaShowFaculty}
                  myShowGrade={komaShowGrade}
                  myPurposeBadge={komaPurposeBadge}
                  myPrivateCustomCards={myPrivateCustomCards}
                  myCourseNames={myCourseNames}
                  myCourses={activePlanCourses}
                  blockedUserIds={blockedAuthors}
                  onBlockProfile={handleBlockKomaProfile}
                  onUnblockProfile={handleUnblockKomaProfile}
                  onSafetyReport={handleKomaSafetyReport}
                  myFreeSlotLabels={myFreeSlotLabels}
                  dailyLikesUsed={dailyLikesUsed}
                  dailyLikeLimit={getActiveDailyFreeRequestLimit()}
                  purchasedLikes={purchasedLikes}
                  welcomePackPurchased={welcomePackPurchased}
                  onOpenLegalCenter={(tab) => setLegalCenterState({ tab: tab ?? 'terms' })}
                  onOpenMyPage={() => setShowMyPage(true)}
                  profiles={komaProfiles}
                  threads={unreadSummary.reconciledKomaThreads}
                  incomingIcebreakerRequests={incomingIcebreakerRequests}
                  onRespondIcebreakerRequest={handleRespondIcebreakerRequest}
                  myKonomiCards={myKonomiCards}
                  mySpecs={mySpecs}
                  myPhotos={myPhotos}
                  myQaAnswers={myQaAnswers}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 4 && !dismissedTips.includes('komatomo_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('komatomo_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'komatomo_modal_v1']);
                    }
                  }}
                  onToggleLike={handleToggleKomaLike}
                  onCreatePrivateKonomiCard={handleCreatePrivateKonomiCard}
                  onUpdateMyKomaProfile={handleUpdateMyKomaProfile}
                  onToast={showToast}
                  onRefresh={handleRefreshHomeBoards}
                  onStartChat={handleStartKomaChat}
                  onEnsureThreadId={handleEnsureKomaThreadId}
                  onSendText={handleSendKomaText}
                  onUnsendMessage={handleUnsendKomaMessage}
                  onSendOneTimePhoto={handleSendKomaOneTimePhoto}
                  onMarkOneTimeOpened={handleMarkKomaOneTimeOpened}
                  onMarkThreadRead={handleMarkKomaThreadRead}
                  campusMapPins={campusData[selectedCampus]?.pins}
                  onPromoteToMap={handlePromoteKomaToMap}
                />
                )}
              </section>
            </div>
          </main>

          {activeChapter !== 4 && !homeSearchOpen && <nav aria-label="メイン" className="glass-bar lg:hidden w-full max-w-full overflow-x-hidden border-t border-[var(--kn-border-subtle)] px-1 pt-1 pb-[calc(0.25rem+var(--sab))] flex items-center justify-around shrink-0 z-30">
            {[
              {
                idx: 0,
                label: 'ホーム・掲示板',
                unreadCount: 0,
                icon: 'home' as const,
              },
              {
                idx: 1,
                label: '時間割',
                unreadCount: 0,
                icon: 'timetable' as const,
              },
              {
                idx: 2,
                label: 'メッセージ',
                unreadCount: unreadSummary.messageTabUnreadCount,
                icon: 'plane' as const,
              },
              {
                idx: 3,
                label: 'マップ',
                unreadCount: 0,
                icon: 'pin' as const,
              },
              {
                idx: 4,
                label: 'コマ友',
                unreadCount: unreadSummary.komaTabUnreadCount,
                icon: 'koma' as const,
              },
            ].map((nav) => {
              const active = activeChapter === nav.idx;
              return (
                <button
                  key={nav.idx}
                  data-tutorial-target={nav.idx === 4 ? 'tutorial-komatomo-entry' : undefined}
                  onClick={() => {
                    if (nav.idx === 2 && activeChapter === 2) {
                      setMsgToggleFilterSignal((s) => s + 1);
                    }
                    switchChapter(nav.idx);
                  }}
                  aria-label={nav.unreadCount > 0 ? `${nav.label}（未読${nav.unreadCount}件）` : nav.label}
                  aria-current={active ? 'page' : undefined}
                  className={`relative min-h-[50px] min-w-0 flex-1 max-w-[144px] flex flex-col items-center justify-center gap-1 text-[11px] leading-tight kn-press ${
                    active ? 'font-bold text-[var(--kn-link)]' : 'font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  <span
                    key={active ? `nav-active-${nav.idx}` : `nav-idle-${nav.idx}`}
                    className={`relative inline-flex items-center justify-center ${active ? 'kn-nav-icon-pop' : ''}`}
                  >
                    <CampusIcon name={nav.icon} className="w-[22px] h-[22px]" />
                    {nav.unreadCount > 0 && (
                      <span
                        className="absolute left-[94%] top-[6%] -translate-x-1/2 -translate-y-1/2 w-[6px] h-[6px] rounded-full bg-[#F04452] ring-[1.5px] ring-[var(--kn-surface)]"
                        aria-label={`未読${nav.unreadCount}件`}
                      />
                    )}
                  </span>
                  <span className="whitespace-nowrap">{nav.idx === 0 ? 'ホーム' : nav.label}</span>
                </button>
              );
            })}
          </nav>}
      </div>
    </div>
  );
}
