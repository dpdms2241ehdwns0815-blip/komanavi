'use client';

import { GroupScheduleField } from './GroupScheduleField';
import { GroupAvatarTile } from './GroupAvatarTile';
import { CachedNativeImg } from '@/components/CachedImage';
import { ChatMessageContextMenu, type ChatContextMenuAction } from '@/components/chat/ChatMessageContextMenu';
import { groupSchedule } from '@/lib/groupSchedule';
import { meetupDate } from '@/lib/meetupDate';
import { useDraftText } from '@/hooks/useDraftText';
import {
  isDirectPlayableMediaUrl,
  resolveChatMediaDisplayUrl,
  useResolvedChatMediaState,
} from '@/hooks/useResolvedChatMediaUrls';
import { WallpaperChoices } from '@/components/chat/WallpaperChoices';
import { backgroundName, getChatWallpaperSystemColors } from '@/lib/chatWallpaper';
import { useReplySwipe } from '@/components/chat/MessageActions';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { Capacitor } from '@capacitor/core';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { Share } from '@capacitor/share';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { ChatFloatingDatePill, ChatInlineDateDivider } from '@/components/ChatFloatingDatePill';
import { ChatEmojiPicker } from '@/components/chat/ChatEmojiPicker';
import { ChatPhotoLightbox, type ChatLightboxItem } from '@/components/chat/ChatPhotoLightbox';
import { prewarmPrivateChatThumbsFromDisk } from '@/lib/media/mediaUploadClient';
import { getStandaloneEmojiSizeClass, isStandaloneEmojiMessage } from '@/lib/chatEmoji';
import { setActiveForegroundGroupRoom } from '@/lib/pushNavigation';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import { sliceProgressiveWindow } from '@/hooks/useProgressiveList';
import { getThreadLastMessageTimestamp, sortMessagesChronologically } from '@/lib/threadSort';
import {
  computeMessageClusters,
  findChatSearchMatchIds,
  generateClientMessageUuid,
  hasRecentSystemNotice,
  reconcileOptimisticChatMessages,
} from '@/lib/chatEngine';
import { buildChatSystemEventText, createSystemChatEvent } from '@/lib/chatMessageEnvelope';
import {
  formatChatBubbleTime,
  formatChatDateDividerLabel,
  getChatDateBucketKey,
} from '@/lib/chatTimestamp';
import { useChatClockTick, useChatFloatingDate } from '@/lib/useChatFloatingDate';
import {
  GROUP_TOPICS,
  GROUP_FILTERS,
  type GroupFilter,
  groupTopic,
  MANNER_FEEDBACK_OPTIONS,
  MIN_MIXED_GENDER_GROUP_MEMBERS,
  applyMannerFeedback,
  buildDefaultCampusGroups,
  formatLastConversationLabel,
  getCircleBadgeClass,
  isDemoCampusGroupId,
  isGroupAutoArchived,
  loadCampusGroups,
  loadClubExtrasMap,
  mergeClubExtras,
  rankCampusGroupsForStudent,
  saveCampusGroups,
  saveClubExtrasMap,
  validateCampusGroupDraft,
  type CampusGroupCategory,
  type CampusGroupGenderPolicy,
  type CampusGroupRoom,
  type CampusOpenChatMessage,
  type CircleBadgeConfig,
  type CircleBadgeTone,
  type ClubBoardPost,
  type ClubExtrasData,
  type ClubMeetupSchedule,
  type ClubMemberRole,
  type ClubPoll,
  type MannerFeedbackId,
} from '@/lib/campusGroups';
import {
  loadChatWallpaper,
  processChatWallpaperFile,
  saveChatWallpaper,
} from '@/lib/chatWallpaper';
import { CircleBadgePicker } from '@/components/koma/CircleBadgePicker';
import { ClubDetailView } from '@/components/koma/ClubDetailView';
import { ClubManagerModal } from '@/components/koma/ClubManagerModal';
import { ScheduleFormFields } from '@/components/koma/ScheduleFormFields';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import type { KomaProfile } from '@/types/komanavi';
import {
  campusGroupError,
  deleteCampusGroup,
  fetchCampusGroupMessages,
  fetchCampusGroups,
  reportCampusGroup,
  sendCampusGroupMessage,
  sendCampusGroupSystemEvent,
  subscribeCampusGroupRealtime,
  updateCampusGroup,
  uploadGroupCoverImage,
} from '@/lib/campusGroupService';
import {
  loadCachedGroupMessages,
  loadCachedGroupRooms,
  mergeCachedMessageList,
  readCachedGroupMessagesSync,
  readCachedGroupRoomsSync,
  removeCachedGroupRoom,
  saveCachedGroupMessages,
  saveCachedGroupRooms,
} from '@/lib/localChatStore';
import { supabase } from '@/lib/supabase';
import { getUniversityId, submitChatSafetyReport } from '@/lib/komanaviService';
import { cleanSearchInput } from '@/lib/searchInput';
import { blockAuthorRemote } from '@/lib/liveSocialService';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { hapticLight } from '@/lib/haptics';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { AppIcon } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { UserAvatar } from '@/components/UserAvatar';
import {
  resolveKomaMemberAvatar as resolveCampusMemberAvatar,
  type KomaAvatarPeerHint,
} from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { IS_DEMO_SEED_ENABLED, mergeQaDemoById } from '@/data/seedCore';
import {
  computeReadDelayMs,
  computeTypingDelayMs,
  generateQaGroupMemberReply,
  pickQaGroupPulseMessage,
} from '@/lib/qaLiveSimulation';
import {
  TelegramAttachSheetModal,
  type TelegramChatAttachmentPayload,
} from '@/components/chat/TelegramAttachSheetModal';
import { ChatSentPhotoThumb, ChatUploadingPhotoBubble } from '@/components/chat/ChatUploadingPhotoBubble';
import { CHAT_DISPATCH_PHASE_PCT, formatFileSizeLabel, getChatMediaSignedUrl, uploadChatMediaFile } from '@/lib/chatMediaService';
import { parseMeetupText } from '@/lib/meetupMessage';
import { isAndroidNativeApp, saveMediaUrlFile } from '@/lib/nativeFileSaver';
import { resolvePublicAppOrigin } from '@/lib/appUrl';
import type { UniversityName } from '@/types/komanavi';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isRemoteGroupUuid = (groupId: string): boolean => UUID_PATTERN.test(groupId);
const OPEN_CHAT_QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥'] as const;
const OPEN_CHAT_WAVE_BARS = [35, 65, 90, 50, 80, 40, 95, 70, 55, 85, 45, 75, 60, 40];

const GROUP_DEFAULT_COVER = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#F2F4F6"/><g transform="translate(27 27) scale(1.75)" fill="none" stroke="#6B7684" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5"/></g></svg>'
);


function ParticipantAvatarStrip({
  memberNames,
  members,
  myName,
  myDoodleIdx,
  myAvatarUrl,
}: {
  memberNames: string[];
  members?: readonly KomaAvatarPeerHint[];
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
}) {
  if (memberNames.length === 0) return null;
  const shown = memberNames.slice(0, 5);
  const hasOverflow = memberNames.length >= 6;
  return (
    <div className="flex items-center gap-0.5 shrink-0" aria-label={`参加者 ${memberNames.length}名`}>
      {shown.map((m, idx) => {
        const av = resolveCampusMemberAvatar(m, myName, myDoodleIdx, myAvatarUrl, members);
        return (
          <div key={`${m}-${idx}`} className="shrink-0">
            <UserAvatar
              doodleIdx={av.doodleIdx}
              customPhotoUrl={av.photoUrl}
              sizeClass="w-[17px] h-[17px]"
            />
          </div>
        );
      })}
      {hasOverflow && (
        <span
          className="text-[11px] font-bold text-[var(--kn-text-muted)] tracking-[0.12em] pl-0.5 leading-none select-none shrink-0"
          aria-label={`ほか${memberNames.length - 5}名`}
        >
          ...
        </span>
      )}
    </div>
  );
}

export function getPastelMannerTempBadgeClass(_score: number): string {
  // Clean editorial monochrome ink typography across all activity levels (no loud blue/red badges)
  return 'bg-[var(--kn-surface-subtle)] border-transparent text-[var(--kn-text-primary)]';
}

interface CampusGroupsAndOpenChatProps {
  isActive: boolean;
  catFilter: GroupFilter;
  setCatFilter: (filter: GroupFilter) => void;
  searchOpen: boolean;
  uni: UniversityName;
  userId?: string | null;
  isGuest?: boolean;
  isMasterUser?: boolean;
  practice?: boolean;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx?: number;
  myAvatarUrl?: string | null;
  myFreeSlotLabels?: string[];
  myInterestTags?: string[];
  komaProfiles?: KomaProfile[];
  externalOpenCreateSignal?: number;
  onConsumedCreate?: () => void;
  externalOpenRoomId?: string | null;
  externalOpenRoomMode?: 'chat' | 'detail';
  externalCloseModalsSignal?: number;
  onClearExternalRoomId?: () => void;
  onRegisterRefresh?: (fn: (() => Promise<void>) | null) => void;
  onShareToFeed?: (room: CampusGroupRoom) => void;
  onJoinedRoomsChange?: (rooms: CampusGroupRoom[]) => void;
  pinnedGroupRoomIds?: string[];
  mutedGroupRoomIds?: string[];
  unreadGroupIds?: Set<string> | readonly string[];
  onRoomRead?: (groupId: string, latestIso?: string) => void;
  onOpenMemberProfile?: (memberId: string, memberName: string) => void;
  onTogglePinGroupRoom?: (roomId: string) => void;
  onToggleMuteGroupRoom?: (roomId: string) => void;
  onToast?: (msg: string) => void;
  blockedUserIds?: string[];
  onBlockUser?: (userId: string, name: string) => Promise<void> | void;
  resetSignal?: number;
}

interface OpenChatComposerProps {
  draftKey: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  saving: boolean;
  recording: boolean;
  recordSec: number;
  tgAttachTab: 'gallery' | 'file' | 'location' | null;
  focusRef: React.MutableRefObject<(() => void) | null>;
  onOpenAttachTab: (tab: 'gallery' | 'file' | 'location') => void;
  onStartVoiceRecording: () => void;
  onStopVoiceRecording: (send: boolean) => void;
  onTypingChange?: (typing: boolean) => void;
  onSend: (cleanText: string, clearIfUnchanged: () => void) => void;
}

const OpenChatComposer = React.memo(function OpenChatComposer({
  draftKey,
  saving,
  recording,
  recordSec,
  tgAttachTab,
  focusRef,
  onOpenAttachTab,
  onStartVoiceRecording,
  onStopVoiceRecording,
  onTypingChange,
  onSend,
}: OpenChatComposerProps) {
  const [chatDraft, setChatDraft] = useDraftText(draftKey);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const emojiTriggerRef = useRef<HTMLButtonElement | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    focusRef.current = () => {
      textareaRef.current?.focus();
    };
    return () => {
      focusRef.current = null;
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, [focusRef]);

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = 'auto';
    textareaRef.current.style.height = `${Math.min(110, textareaRef.current.scrollHeight)}px`;
  }, [chatDraft]);

  const submit = () => {
    const clean = chatDraft.trim();
    if (!clean) return;
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    onTypingChange?.(false);
    setChatDraft((current) => (current.trim() === clean ? '' : current));
    setEmojiOpen(false);
    onSend(clean, () => {});
  };

  return (
    <>
      <ChatEmojiPicker
        open={emojiOpen}
        onClose={() => setEmojiOpen(false)}
        onSelectEmoji={(em) => {
          onSend(em, () => {});
          setEmojiOpen(false);
        }}
        triggerRef={emojiTriggerRef}
        className="mb-1.5"
      />

      {recording ? (
        <div className="flex items-center justify-between gap-2 px-3 py-2 kn-control bg-[#FFFFFF] shadow-[var(--kn-shadow-sm)]">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#191F28] kn-live-breathe" />
            <span className="font-num text-[12px] font-bold text-ink-primary">録音中 {recordSec}s</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onStopVoiceRecording(false)}
              className="px-3 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)]"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={() => onStopVoiceRecording(true)}
              aria-label="送信"
              className="w-8 h-8 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center shrink-0 smooth-tap"
            >
              <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-end gap-1.5 px-2 py-1.5 rounded-[24px] bg-[#FFFFFF] shadow-[var(--kn-shadow-sm)]">
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setEmojiOpen(false);
              onOpenAttachTab('gallery');
            }}
            aria-label="写真・カメラ"
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
              tgAttachTab === 'gallery' ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
            }`}
          >
            <svg className="w-[17px] h-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setEmojiOpen(false);
              onOpenAttachTab('file');
            }}
            aria-label="ファイルを添付"
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
              tgAttachTab === 'file' ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
            }`}
          >
            <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setEmojiOpen(false);
              onOpenAttachTab('location');
            }}
            aria-label="位置情報を共有"
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
              tgAttachTab === 'location' ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
            }`}
          >
            <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
              <circle cx="12" cy="10" r="3" />
            </svg>
          </button>
          <textarea
            ref={textareaRef}
            rows={1}
            value={chatDraft}
            onFocus={() => setEmojiOpen(false)}
            onChange={(e) => {
              const val = e.target.value;
              setChatDraft(val);
              if (onTypingChange) {
                onTypingChange(val.trim().length > 0);
                if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
                if (val.trim().length > 0) {
                  typingTimerRef.current = setTimeout(() => onTypingChange(false), 1800);
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="メッセージ..."
            className="flex-1 bg-transparent px-1.5 py-1.5 text-[14px] leading-[1.4] text-ink-primary placeholder:text-[#8B95A1] outline-none resize-none max-h-[110px]"
          />
          <button
            ref={emojiTriggerRef}
            type="button"
            aria-label="絵文字を開く"
            onClick={() => setEmojiOpen((v) => !v)}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap ${
              emojiOpen ? 'bg-[#191F28] text-[#FFFFFF]' : 'text-[var(--kn-text-muted)] hover:bg-surface-subtle'
            }`}
          >
            <svg className="w-[19px] h-[19px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M8 14s1.5 2 4 2 4-2 4-2" />
              <line x1="9" y1="9" x2="9.01" y2="9" />
              <line x1="15" y1="9" x2="15.01" y2="9" />
            </svg>
          </button>
          {chatDraft.trim() ? (
            <button
              type="button"
              onClick={submit}
              aria-label="送信"
              className="w-8 h-8 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center shrink-0 smooth-tap"
            >
              <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartVoiceRecording}
              aria-label="ボイスメッセージ"
              className={`w-8 h-8 rounded-full bg-surface-subtle hover:bg-[#E5E8EB] text-ink-primary flex items-center justify-center shrink-0 smooth-tap ${FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures ? '' : 'hidden'}`}
            >
              <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="23" />
                <line x1="8" y1="23" x2="16" y2="23" />
              </svg>
            </button>
          )}
        </div>
      )}
    </>
  );
});

export function CampusGroupsAndOpenChat({
  isActive,
  catFilter,
  setCatFilter,
  searchOpen,
  uni,
  userId,
  isGuest = false,
  isMasterUser = false,
  practice = false,
  myName,
  myFaculty,
  myYear,
  myDoodleIdx = 0,
  myAvatarUrl = null,
  myFreeSlotLabels = [],
  myInterestTags = [],
  komaProfiles = [],
  externalOpenCreateSignal = 0,
  onConsumedCreate,
  externalOpenRoomId = null,
  externalOpenRoomMode = 'detail',
  externalCloseModalsSignal = 0,
  onClearExternalRoomId,
  onRegisterRefresh,
  onShareToFeed,
  onJoinedRoomsChange,
  pinnedGroupRoomIds: controlledPinnedIds,
  mutedGroupRoomIds: controlledMutedIds,
  unreadGroupIds,
  onRoomRead,
  onOpenMemberProfile,
  onTogglePinGroupRoom,
  onToggleMuteGroupRoom,
  onToast,
  blockedUserIds,
  onBlockUser,
  resetSignal = 0,
}: CampusGroupsAndOpenChatProps) {
  const blockedUserSet = React.useMemo(() => new Set(blockedUserIds ?? []), [blockedUserIds]);
  const readRemoteUserId = supabase ? userId : null;
  const remoteUserId = !practice && supabase ? userId : null;
  const prevCatRef = useRef(catFilter);
  const [groupCatAnimClass, setGroupCatAnimClass] = useState<'koma-subtab-enter-right' | 'koma-subtab-enter-left' | ''>('');
  useEffect(() => {
    if (prevCatRef.current !== catFilter) {
      const prevIdx = GROUP_FILTERS.indexOf(prevCatRef.current);
      const nextIdx = GROUP_FILTERS.indexOf(catFilter);
      setGroupCatAnimClass(
        nextIdx !== -1 && prevIdx !== -1 && nextIdx < prevIdx
          ? 'koma-subtab-enter-left'
          : 'koma-subtab-enter-right'
      );
      prevCatRef.current = catFilter;
    }
  }, [catFilter]);
  const canUseLocalDemoGroups = IS_DEMO_SEED_ENABLED && !isGuest;
  const [qaTypingGroupPeers, setQaTypingGroupPeers] = useState<Record<string, string>>({});
  const [remoteTypingPeers, setRemoteTypingPeers] = useState<Record<string, string>>({});
  const openChatSendTypingRef = useRef<((senderName: string, isTyping: boolean) => void) | null>(null);
  const [localGroups, setLocalGroups] = useState<CampusGroupRoom[]>(() => {
    const stored = loadCampusGroups(uni, !practice && canUseLocalDemoGroups);
    if (practice) {
      return readRemoteUserId
        ? []
        : stored.filter((group) => !isDemoCampusGroupId(group.id) && (group.joined || group.isHost));
    }
    if (canUseLocalDemoGroups) {
      return mergeQaDemoById(stored, buildDefaultCampusGroups(uni));
    }
    return stored.filter((group) => !isDemoCampusGroupId(group.id) && (group.joined || group.isHost));
  });
  const [remoteGroups, setRemoteGroups] = useState<CampusGroupRoom[]>(() =>
    readRemoteUserId ? readCachedGroupRoomsSync(readRemoteUserId, uni) : []
  );
  const [remoteMessages, setRemoteMessages] = useState<{ groupId: string; messages: CampusOpenChatMessage[] } | null>(null);
  const [remoteOptimisticMsgs, setRemoteOptimisticMsgs] = useState<Record<string, CampusOpenChatMessage[]>>({});
  const [groupError, setGroupError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(() =>
    Boolean(readRemoteUserId && readCachedGroupRoomsSync(readRemoteUserId, uni).length > 0)
  );
  const showGroupsSkeleton = useDelayedLoading(Boolean(readRemoteUserId && !loaded));
  const [refreshKey, setRefreshKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  useEffect(() => {
    if (!isActive) return;
    const selected = rootRef.current?.querySelector<HTMLElement>('.kn-topics [aria-pressed=true]');
    if (selected?.parentElement) {
      const strip = selected.parentElement;
      strip.scrollLeft += selected.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - selected.offsetWidth) / 2;
    }
  }, [catFilter, isActive]);
  const [quickFilter, setQuickFilter] = useState<'all' | 'joined' | 'open'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  useEffect(() => { if (!searchOpen) setSearchQuery(''); }, [searchOpen]);
  const rootRef = useRef<HTMLDivElement>(null);
  const [toolsHidden, setToolsHidden] = useState(false);
  useEffect(() => {
    const scroller = rootRef.current?.closest('[data-campus-feed-scroll]');
    if (!scroller) return;
    let anchor = scroller.scrollTop;
    let hidden = false;
    const updateHidden = (next: boolean) => {
      if (next === hidden) return;
      hidden = next;
      setToolsHidden(next);
    };
    let scrollFrame: number | null = null;
    const updateFromScroll = () => {
      scrollFrame = null;
      const position = scroller.scrollTop;
      if (position <= 8) {
        updateHidden(false);
        anchor = position;
      } else if (Math.abs(position - anchor) >= 20) {
        updateHidden(position > anchor);
        anchor = position;
      }
    };
    const onScroll = () => {
      if (scrollFrame === null) scrollFrame = requestAnimationFrame(updateFromScroll);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
    };
  }, []);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  useEffect(() => {
    setActiveForegroundGroupRoom(activeRoomId);
    return () => setActiveForegroundGroupRoom(null);
  }, [activeRoomId]);
  useEffect(() => {
    if (!resetSignal) return;
    setQuickFilter('all');
    setSearchQuery('');
    setActiveRoomId(null);
  }, [resetSignal]);
  const [detailRoomId, setDetailRoomId] = useState<string | null>(null);
  const [managerRoomId, setManagerRoomId] = useState<string | null>(null);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const groupMuteStorageKey = `komanavi_group_chat_mutes_v1_${uni}_${userId || 'guest'}`;
  const groupPinStorageKey = `komanavi_group_chat_pins_v1_${uni}_${userId || 'guest'}`;
  const [localMutedGroupRoomIds, setLocalMutedGroupRoomIds] = useState<string[]>([]);
  const [localPinnedGroupRoomIds, setLocalPinnedGroupRoomIds] = useState<string[]>([]);
  const mutedGroupRoomIds = controlledMutedIds ?? localMutedGroupRoomIds;
  const pinnedGroupRoomIds = controlledPinnedIds ?? localPinnedGroupRoomIds;
  const toggleGroupMute = (roomId: string) => {
    if (onToggleMuteGroupRoom) {
      onToggleMuteGroupRoom(roomId);
      return;
    }
    const nextMuted = mutedGroupRoomIds.includes(roomId)
      ? mutedGroupRoomIds.filter((id) => id !== roomId)
      : [...mutedGroupRoomIds, roomId];
    setLocalMutedGroupRoomIds(nextMuted);
    try { window.localStorage.setItem(groupMuteStorageKey, JSON.stringify(nextMuted)); } catch { /* ignore restricted storage */ }
  };
  const toggleGroupPin = (roomId: string) => {
    if (onTogglePinGroupRoom) {
      onTogglePinGroupRoom(roomId);
      return;
    }
    const nextPinned = pinnedGroupRoomIds.includes(roomId)
      ? pinnedGroupRoomIds.filter((id) => id !== roomId)
      : [...pinnedGroupRoomIds, roomId];
    setLocalPinnedGroupRoomIds(nextPinned);
    try { window.localStorage.setItem(groupPinStorageKey, JSON.stringify(nextPinned)); } catch { /* ignore restricted storage */ }
  };
  const [expandedChatParticipantsRoomId, setExpandedChatParticipantsRoomId] = useState<string | null>(null);
  const chatDrawerAsideRef = useRef<HTMLElement | null>(null);
  const chatDrawerSettingsRef = useRef<HTMLDivElement | null>(null);
  const chatDrawerBackdropRef = useRef<HTMLDivElement | null>(null);
  const replySwipe = useReplySwipe();
  const chatSwipeRef = useRef<{ x: number; y: number; dx: number; t0: number; active: boolean; dragging: boolean }>({
    x: 0,
    y: 0,
    dx: 0,
    t0: 0,
    active: false,
    dragging: false,
  });
  const drawerSwipeRef = useRef<{ x: number; y: number; dx: number; t0: number; active: boolean; dragging: boolean }>({
    x: 0,
    y: 0,
    dx: 0,
    t0: 0,
    active: false,
    dragging: false,
  });
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [openChatVisibleLimit, setOpenChatVisibleLimit] = useState(50);
  const [tgAttachTab, setTgAttachTab] = useState<'gallery' | 'file' | 'location' | null>(null);
  const [openChatRecording, setOpenChatRecording] = useState(false);
  const [openChatRecordSec, setOpenChatRecordSec] = useState(0);
  const [openChatReplyTarget, setOpenChatReplyTarget] = useState<CampusOpenChatMessage | null>(null);
  const [openChatContextMenuMsgId, setOpenChatContextMenuMsgId] = useState<string | null>(null);
  const [openChatLocallyBlockedIds, setOpenChatLocallyBlockedIds] = useState<string[]>([]);
  useOverlayLock(Boolean(openChatContextMenuMsgId), () => setOpenChatContextMenuMsgId(null));
  useDismissOnOutside(
    Boolean(openChatContextMenuMsgId),
    () => setOpenChatContextMenuMsgId(null),
    { ignoreSelectors: ['[data-openchat-context-menu]'], dismissOnScroll: true }
  );
  const [openChatViewerMedia, setOpenChatViewerMedia] = useState<{
    items: ChatLightboxItem[];
    initialIndex: number;
  } | null>(null);
  const [openChatPlayingVoiceId, setOpenChatPlayingVoiceId] = useState<string | null>(null);
  const [openChatVoiceSpeed, setOpenChatVoiceSpeed] = useState<1 | 1.5>(1);
  const [openChatMeetupPin, setOpenChatMeetupPin] = useState<{ label: string; lat: number; lng: number } | null>(null);
  const openChatComposerFocusRef = useRef<(() => void) | null>(null);
  const openChatMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const openChatAudioChunksRef = useRef<BlobPart[]>([]);
  const openChatRecordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const openChatAudioElRef = useRef<HTMLAudioElement | null>(null);
  const openChatTapRef = useRef<{ id: string; time: number } | null>(null);
  const openChatLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openChatLongPressTriggeredRef = useRef(false);
  const [chatToolModal, setChatToolModal] = useState<'schedule' | 'lightning' | 'poll' | 'notice' | null>(null);
  const [toolSchTitle, setToolSchTitle] = useState('');
  const [toolSchMonth, setToolSchMonth] = useState(() => meetupDate().month);
  const [toolSchDay, setToolSchDay] = useState(() => meetupDate().day);
  const [toolSchWeekday, setToolSchWeekday] = useState(() => meetupDate().weekday);
  const [toolSchTime, setToolSchTime] = useState('時間相談');
  const [toolSchLoc, setToolSchLoc] = useState('');
  const [toolSchMax, setToolSchMax] = useState(6);
  const [toolPollQ, setToolPollQ] = useState('');
  const [toolPollOpts, setToolPollOpts] = useState<string[]>(['', '', '']);
  const [toolNoticeDraft, setToolNoticeDraft] = useState('');
  const [clubExtrasMap, setClubExtrasMap] = useState<Record<string, ClubExtrasData>>(() =>
    practice ? {} : loadClubExtrasMap(uni)
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [createStep, setCreateStep] = useState<1 | 2>(1);
  const [showMannerPicker, setShowMannerPicker] = useState(false);
  const [showCoverSettings, setShowCoverSettings] = useState(false);
  const [newApprovalRequired, setNewApprovalRequired] = useState(false);
  const draftScope = practice ? '' : 'komanavi.group.' + (userId || 'local') + '.' + uni;
  const [newTargetCondition, setNewTargetCondition] = useDraftText(draftScope && draftScope + '.newTargetCondition');
  const [newCircleBadgeEnabled, setNewCircleBadgeEnabled] = useState(false);
  const [newCircleBadgeLabel, setNewCircleBadgeLabel] = useState('新歓中');
  const [newCircleBadgeTone, setNewCircleBadgeTone] = useState<CircleBadgeTone>('neutral');

  // Create form state (default mixed_3plus with capacity >= 3; 2-person mixed forbidden)
  const [newTitle, setNewTitle] = useDraftText(draftScope && draftScope + '.newTitle');
  const [newDesc, setNewDesc] = useDraftText(draftScope && draftScope + '.newDesc');
  const [newCat, setNewCat] = useState<CampusGroupCategory>('勉強・試験');
  const [newSpot, setNewSpot] = useDraftText(draftScope && draftScope + '.newSpot');
  const [newSchedule, setNewSchedule] = useDraftText(draftScope && draftScope + '.newSchedule');
  const [newPolicy] = useState<CampusGroupGenderPolicy>('mixed_3plus');
  const [newMaxMembers, setNewMaxMembers] = useState<number>(6);
  const [newMaxMembersInput, setNewMaxMembersInput] = useState<string>('6');
  const [newUnlimited, setNewUnlimited] = useState<boolean>(false);
  const [newCoverImageUrl, setNewCoverImageUrl] = useState<string | null>(
    GROUP_DEFAULT_COVER
  );
  const [coverUploading, setCoverUploading] = useState(false);
  const [roomCoverUploading, setRoomCoverUploading] = useState(false);
  const [roomCoverError, setRoomCoverError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => onToast?.(msg));
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const openChatMsgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [openChatHighlightedMsgId, setOpenChatHighlightedMsgId] = useState<string | null>(null);
  const [openChatSearchIdx, setOpenChatSearchIdx] = useState(0);
  const isOpenChatNearBottomRef = useRef(true);
  const openChatUserScrolledUpRef = useRef(false);
  const openChatProgrammaticScrollUntilRef = useRef(0);
  const [isOpenChatNearBottom, setIsOpenChatNearBottom] = useState(true);
  const [openChatNewCount, setOpenChatNewCount] = useState(0);
  const openChatPrependAnchorRef = useRef<{ prevScrollHeight: number; prevScrollTop: number } | null>(null);
  const openChatPrevRoomKeyRef = useRef<string>('');
  const openChatPrevTailMsgIdRef = useRef<string | null>(null);
  const scrollOpenChatToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const scroller = chatScrollRef.current;
    if (!scroller) return;
    openChatProgrammaticScrollUntilRef.current = Date.now() + (behavior === 'smooth' ? 750 : 120);
    if (behavior === 'smooth') {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
    } else {
      scroller.scrollTop = scroller.scrollHeight;
    }
    isOpenChatNearBottomRef.current = true;
    openChatUserScrolledUpRef.current = false;
    setIsOpenChatNearBottom(true);
    setOpenChatNewCount(0);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;
    const syncOpenChatOnKeyboard = () => {
      if (openChatUserScrolledUpRef.current || !isOpenChatNearBottomRef.current) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const scroller = chatScrollRef.current;
        if (!scroller || openChatUserScrolledUpRef.current || !isOpenChatNearBottomRef.current) return;
        openChatProgrammaticScrollUntilRef.current = Date.now() + 120;
        scroller.scrollTop = scroller.scrollHeight;
      });
    };
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncOpenChatOnKeyboard);
    window.addEventListener('keyboardDidShow', syncOpenChatOnKeyboard);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', syncOpenChatOnKeyboard);
      window.removeEventListener('keyboardDidShow', syncOpenChatOnKeyboard);
    };
  }, []);
  const openChatHighlightTimerRef = useRef<number | null>(null);
  const openChatPendingJumpMsgRef = useRef<{ id: string; highlight: boolean } | null>(null);
  const pinnedOpenChatMsgIdsRef = useRef<Record<string, string>>({});

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem('komanavi_openchat_pin_msg_ids_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object') {
          pinnedOpenChatMsgIdsRef.current = parsed as Record<string, string>;
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return () => {
      if (openChatHighlightTimerRef.current !== null) {
        window.clearTimeout(openChatHighlightTimerRef.current);
      }
    };
  }, []);

  const triggerOpenChatHighlight = useCallback((id: string) => {
    setOpenChatHighlightedMsgId(id);
    if (openChatHighlightTimerRef.current !== null) {
      window.clearTimeout(openChatHighlightTimerRef.current);
    }
    openChatHighlightTimerRef.current = window.setTimeout(() => {
      setOpenChatHighlightedMsgId((cur) => (cur === id ? null : cur));
      openChatHighlightTimerRef.current = null;
    }, 1500);
  }, []);

  const scrollToOpenChatMessage = useCallback(
    (id: string, totalMessages?: readonly CampusOpenChatMessage[], highlight = true) => {
      const el = openChatMsgRefs.current[id];
      if (el) {
        openChatPendingJumpMsgRef.current = null;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (highlight) triggerOpenChatHighlight(id);
        return true;
      }
      if (!totalMessages || totalMessages.length === 0) return false;
      const targetIdx = totalMessages.findIndex((m) => m.id === id);
      if (targetIdx < 0) return false;
      openChatPendingJumpMsgRef.current = { id, highlight };
      const neededLimit = totalMessages.length - targetIdx + 10;
      setOpenChatVisibleLimit((prev) => Math.max(prev, neededLimit));
      return true;
    },
    [triggerOpenChatHighlight]
  );

  useEffect(() => {
    const pending = openChatPendingJumpMsgRef.current;
    if (!pending) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const el = openChatMsgRefs.current[pending.id];
        if (!el) return;
        openChatPendingJumpMsgRef.current = null;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (pending.highlight) triggerOpenChatHighlight(pending.id);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [openChatVisibleLimit, activeRoomId, triggerOpenChatHighlight]);
  const chatNowMs = useChatClockTick();
  const topicDrag = useHorizontalDragScroll();
  const subFilterDrag = useHorizontalDragScroll();
  const joinedDrag = useHorizontalDragScroll();
  const chatToolDrag = useHorizontalDragScroll();
  const createSheet = useExpandableSheet({ onClose: () => setCreateOpen(false) });
  const createScrollElRef = useRef<HTMLDivElement | null>(null);
  const chatToolSheet = useExpandableSheet({ onClose: () => setChatToolModal(null) });
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    if (practice) return;
    const stored = loadCampusGroups(uni, canUseLocalDemoGroups);
    if (canUseLocalDemoGroups) {
      setLocalGroups(mergeQaDemoById(stored, buildDefaultCampusGroups(uni)));
    } else {
      setLocalGroups(stored.filter((group) => !isDemoCampusGroupId(group.id) && (group.joined || group.isHost)));
    }
  }, [canUseLocalDemoGroups, practice, uni]);

  useEffect(() => {
    if (!canUseLocalDemoGroups || practice || typeof window === 'undefined') return;
    const timers: number[] = [];
    const onGroupPulse = (ev: Event) => {
      const detail = (ev as CustomEvent<{ stepSeed?: number }>).detail;
      const stepSeed = typeof detail?.stepSeed === 'number' ? detail.stepSeed : Math.floor(Math.random() * 100);
      setLocalGroups((prev) => {
        const candidates = prev.filter((g) => !isRemoteGroupUuid(g.id) && !g.archived);
        if (candidates.length === 0) return prev;
        const picked =
          (activeRoomId ? candidates.find((g) => g.id === activeRoomId) : null) ??
          candidates[stepSeed % candidates.length];
        const roomMembers =
          picked.members && picked.members.length > 0
            ? picked.members.map((m) => ({ name: m.name, campusMeta: m.campusMeta }))
            : picked.memberNames.map((n) => ({ name: n.replace(/（.*$/, '').trim(), campusMeta: '在学生' }));
        const lastSender = picked.messages[picked.messages.length - 1]?.senderName;
        const sim = pickQaGroupPulseMessage(picked.title, roomMembers, stepSeed, lastSender ? [lastSender] : []);
        const senderLabel = sim.senderName || 'はるか';
        if (picked.id === activeRoomId) {
          setQaTypingGroupPeers((tPrev) => ({ ...tPrev, [picked.id]: senderLabel }));
          const typingMs = computeTypingDelayMs(sim.text);
          const deliverTimer = window.setTimeout(() => {
            setQaTypingGroupPeers((tPrev) => {
              const next = { ...tPrev };
              delete next[picked.id];
              return next;
            });
            setLocalGroups((latest) => {
              const updated = latest.map((g) =>
                g.id === picked.id
                  ? {
                      ...g,
                      messages: [
                        ...g.messages,
                        {
                          id: `msg_qa_pulse_${Date.now()}`,
                          senderName: senderLabel,
                          senderMeta: sim.senderMeta || '在学生',
                          text: sim.text,
                          time: 'たった今',
                          createdAtIso: new Date().toISOString(),
                        },
                      ],
                    }
                  : g
              );
              saveCampusGroups(uni, updated, canUseLocalDemoGroups);
              return updated;
            });
          }, typingMs);
          timers.push(deliverTimer);
          return prev;
        }
        const updated = prev.map((g) =>
          g.id === picked.id
            ? {
                ...g,
                messages: [
                  ...g.messages,
                  {
                    id: `msg_qa_pulse_${Date.now()}`,
                    senderName: senderLabel,
                    senderMeta: sim.senderMeta || '在学生',
                    text: sim.text,
                    time: 'たった今',
                    createdAtIso: new Date().toISOString(),
                  },
                ],
              }
            : g
        );
        saveCampusGroups(uni, updated, canUseLocalDemoGroups);
        return updated;
      });
    };
    window.addEventListener('komanavi-qa-group-pulse', onGroupPulse as EventListener);
    return () => {
      window.removeEventListener('komanavi-qa-group-pulse', onGroupPulse as EventListener);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [activeRoomId, canUseLocalDemoGroups, practice, uni]);

  useEffect(() => {
    setTgAttachTab(null);
    setOpenChatReplyTarget(null);
    setOpenChatContextMenuMsgId(null);
    setOpenChatViewerMedia(null);
    setOpenChatMeetupPin(null);
    openChatAudioElRef.current?.pause();
    setOpenChatPlayingVoiceId(null);
  }, [activeRoomId]);

  useEffect(() => {
    return () => {
      if (openChatRecordTimerRef.current) clearInterval(openChatRecordTimerRef.current);
      if (openChatLongPressTimerRef.current) clearTimeout(openChatLongPressTimerRef.current);
      openChatAudioElRef.current?.pause();
      if (openChatMediaRecorderRef.current && openChatMediaRecorderRef.current.state !== 'inactive') {
        openChatMediaRecorderRef.current.stop();
        openChatMediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const manualRefreshGroups = async () => {
    if (!readRemoteUserId) {
      if (!practice) {
        const stored = loadCampusGroups(uni, canUseLocalDemoGroups);
        if (canUseLocalDemoGroups) {
          setLocalGroups(mergeQaDemoById(stored, buildDefaultCampusGroups(uni)));
        } else {
          setLocalGroups(stored.filter((group) => !isDemoCampusGroupId(group.id) && (group.joined || group.isHost)));
        }
      }
      return;
    }
    const controller = new AbortController();
    try {
      const incoming = await fetchCampusGroups(uni, readRemoteUserId, controller.signal);
      setRemoteGroups((previous) => {
        const outsideList = previous.find(
          (room) => room.id === activeRoomId && !incoming.some((item) => item.id === room.id)
        );
        const nextRooms = outsideList ? [...incoming, outsideList] : incoming;
        saveCachedGroupRooms(readRemoteUserId, uni, nextRooms);
        return nextRooms;
      });
      setGroupError(null);
      if (activeRoomId && incoming.some((r) => r.id === activeRoomId && r.joined)) {
        const msgs = await fetchCampusGroupMessages(activeRoomId, readRemoteUserId, controller.signal);
        setRemoteMessages((prev) => {
          const cached = prev?.groupId === activeRoomId ? prev.messages : readCachedGroupMessagesSync(readRemoteUserId, activeRoomId);
          const merged = mergeCachedMessageList(cached, msgs);
          saveCachedGroupMessages(readRemoteUserId, activeRoomId, merged);
          return { groupId: activeRoomId, messages: merged };
        });
        setChatError(null);
      }
    } catch (error) {
      const msg = campusGroupError(error);
      setGroupError(msg);
      onToast?.(msg);
    } finally {
      setLoaded(true);
    }
  };

  const manualRefreshRef = useRef(manualRefreshGroups);
  manualRefreshRef.current = manualRefreshGroups;

  useEffect(() => {
    onRegisterRefresh?.(() => manualRefreshRef.current());
    return () => onRegisterRefresh?.(null);
  }, [onRegisterRefresh]);

  useEffect(() => {
    if (!readRemoteUserId) return;
    let cancelled = false;
    const syncCached = readCachedGroupRoomsSync(readRemoteUserId, uni);
    if (syncCached.length > 0) {
      setRemoteGroups((prev) => (prev.length > 0 ? prev : syncCached));
      setLoaded(true);
    }
    void loadCachedGroupRooms(readRemoteUserId, uni).then((cachedRooms) => {
      if (cancelled || cachedRooms.length === 0) return;
      setRemoteGroups((prev) => (prev.length > 0 ? prev : cachedRooms));
      setLoaded(true);
    });
    let request: AbortController | undefined;
    const refresh = async () => {
      if (document.hidden || request) return;
      const current = new AbortController();
      request = current;
      try {
        const incoming = await fetchCampusGroups(uni, readRemoteUserId, current.signal);
        if (current.signal.aborted) return;
        setRemoteGroups((previous) => {
          const outsideList = previous.find((room) => room.id === activeRoomId && !incoming.some((item) => item.id === room.id));
          const nextRooms = outsideList ? [...incoming, outsideList] : incoming;
          saveCachedGroupRooms(readRemoteUserId, uni, nextRooms);
          return nextRooms;
        });
        setGroupError(null);
      } catch (error) {
        if (!current.signal.aborted) setGroupError(campusGroupError(error));
      } finally {
        request = undefined;
        if (!current.signal.aborted) setLoaded(true);
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, activeRoomId ? 9_000 : 35_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelled = true;
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [activeRoomId, refreshKey, readRemoteUserId, uni]);

  const currentRemoteRoomId = remoteGroups.some(
    (group) => group.id === activeRoomId && group.joined && clubExtrasMap[group.id]?.joinedOverride !== false
  )
    ? activeRoomId
    : null;
  useEffect(() => {
    if (!readRemoteUserId || !currentRemoteRoomId) {
      openChatSendTypingRef.current = null;
      return;
    }
    const controller = new AbortController();
    const syncCachedMsgs = readCachedGroupMessagesSync(readRemoteUserId, currentRemoteRoomId);
    if (syncCachedMsgs.length > 0) {
      setRemoteMessages((prev) =>
        prev?.groupId === currentRemoteRoomId && prev.messages.length >= syncCachedMsgs.length
          ? prev
          : { groupId: currentRemoteRoomId, messages: syncCachedMsgs }
      );
    }
    void loadCachedGroupMessages(readRemoteUserId, currentRemoteRoomId).then((cachedMsgs) => {
      if (controller.signal.aborted || cachedMsgs.length === 0) return;
      setRemoteMessages((prev) => {
        if (prev?.groupId === currentRemoteRoomId) {
          const merged = mergeCachedMessageList(cachedMsgs, prev.messages);
          return { groupId: currentRemoteRoomId, messages: merged };
        }
        return { groupId: currentRemoteRoomId, messages: cachedMsgs };
      });
    });
    let loading = false;
    const refresh = async (force = false) => {
      if ((document.hidden && !force) || loading) return;
      loading = true;
      try {
        const messages = await fetchCampusGroupMessages(currentRemoteRoomId, readRemoteUserId, controller.signal);
        if (!controller.signal.aborted) {
          setRemoteMessages((prev) => {
            const base = prev?.groupId === currentRemoteRoomId ? prev.messages : syncCachedMsgs;
            const merged = mergeCachedMessageList(base, messages);
            saveCachedGroupMessages(readRemoteUserId, currentRemoteRoomId, merged);
            return { groupId: currentRemoteRoomId, messages: merged };
          });
          setRemoteOptimisticMsgs((prev) => {
            const pendingList = prev[currentRemoteRoomId];
            if (!pendingList || pendingList.length === 0) return prev;
            const remaining = pendingList.filter(
              (p) =>
                p.deliveryStatus === 'failed' ||
                !messages.some((m) => m.id === p.id)
            );
            if (remaining.length === pendingList.length) return prev;
            const next = { ...prev };
            if (remaining.length === 0) delete next[currentRemoteRoomId];
            else next[currentRemoteRoomId] = remaining;
            return next;
          });
          setChatError(null);
        }
      } catch (error) {
        if (!controller.signal.aborted) setChatError(campusGroupError(error));
      } finally {
        loading = false;
      }
    };
    void refresh(true);

    const rt = subscribeCampusGroupRealtime({
      groupId: currentRemoteRoomId,
      userId: readRemoteUserId,
      onMessagesChanged: (senderId) => {
        if (senderId && senderId === readRemoteUserId) return;
        void refresh(true);
      },
      onGroupChanged: () => setRefreshKey((key) => key + 1),
      onTypingChange: (peerName, isTyping) => {
        setRemoteTypingPeers((prev) => {
          if (isTyping) {
            return prev[currentRemoteRoomId] === peerName ? prev : { ...prev, [currentRemoteRoomId]: peerName };
          }
          if (!(currentRemoteRoomId in prev)) return prev;
          const next = { ...prev };
          delete next[currentRemoteRoomId];
          return next;
        });
      },
    });
    openChatSendTypingRef.current = rt.sendTyping;

    const timer = window.setInterval(() => void refresh(false), 20_000);
    const onVisibility = () => {
      if (!document.hidden) void refresh(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      controller.abort();
      rt.unsubscribe();
      openChatSendTypingRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [currentRemoteRoomId, refreshKey, readRemoteUserId]);

  useEffect(() => {
    if (!createOpen) {
      setCreateStep(1);
    }
  }, [createOpen]);

  useEffect(() => {
    if (externalOpenCreateSignal > 0) {
      setFormError(null);
      setActiveRoomId(null);
      setDetailRoomId(null);
      setManagerRoomId(null);
      setCreateStep(1);
      setNewCoverImageUrl((prev) => prev || GROUP_DEFAULT_COVER);
      setCreateOpen(true);
      onConsumedCreate?.();
    }
  }, [externalOpenCreateSignal, onConsumedCreate]);

  useEffect(() => {
    setClubExtrasMap(loadClubExtrasMap(uni));
  }, [uni]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(groupMuteStorageKey);
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      setLocalMutedGroupRoomIds(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setLocalMutedGroupRoomIds([]);
    }
  }, [groupMuteStorageKey]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(groupPinStorageKey);
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      setLocalPinnedGroupRoomIds(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setLocalPinnedGroupRoomIds([]);
    }
  }, [groupPinStorageKey]);

  useEffect(() => {
    if (externalCloseModalsSignal > 0) {
      setCreateOpen(false);
      setActiveRoomId(null);
      setDetailRoomId(null);
      setManagerRoomId(null);
      setChatDrawerOpen(false);
      setChatToolModal(null);
      setShowCoverSettings(false);
      setPendingConfirm(null);
    }
  }, [externalCloseModalsSignal]);

  useEffect(() => {
    setShowCoverSettings(false);
    setShowMannerPicker(false);
    setChatSearchOpen(false);
    setChatSearchQuery('');
    setChatDrawerOpen(false);
    setChatToolModal(null);
  }, [activeRoomId]);

  const groups = useMemo(() => {
    const remoteIds = new Set(remoteGroups.map((r) => r.id));
    return [...remoteGroups, ...localGroups.filter((g) => !remoteIds.has(g.id))]
      .filter((room) => !clubExtrasMap[room.id]?.deletedOverride)
      .map((room) => mergeClubExtras(room, clubExtrasMap[room.id]));
  }, [remoteGroups, localGroups, clubExtrasMap]);

  useEffect(() => {
    if (!externalOpenRoomId) return;
    const openResolvedRoom = (room: CampusGroupRoom) => {
      const merged = mergeClubExtras(room, clubExtrasMap[room.id]);
      if (externalOpenRoomMode === 'chat' && merged.joined) {
        setDetailRoomId(null);
        setActiveRoomId(room.id);
      } else {
        if (externalOpenRoomMode === 'chat' && !merged.joined) {
          onToast?.('グループに参加するとトークを利用できます');
        }
        setActiveRoomId(null);
        setDetailRoomId(room.id);
      }
    };
    const localHit = localGroups.find((g) => g.id === externalOpenRoomId) ?? remoteGroups.find((g) => g.id === externalOpenRoomId);
    if (localHit) {
      openResolvedRoom(localHit);
      onClearExternalRoomId?.();
      return;
    }
    if (!readRemoteUserId) {
      const previewHit = IS_DEMO_SEED_ENABLED
        ? buildDefaultCampusGroups(uni).find((g) => g.id === externalOpenRoomId)
        : undefined;
      if (previewHit) {
        if (canUseLocalDemoGroups) {
          setLocalGroups((prev) => (prev.some((g) => g.id === previewHit.id) ? prev : [previewHit, ...prev]));
          openResolvedRoom(previewHit);
        } else {
          onToast?.('大学アカウントにログインすると関連グループチャットに参加できます');
        }
      }
      onClearExternalRoomId?.();
      return;
    }
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(externalOpenRoomId)) {
      onToast?.('この関連グループチャットは現在表示できません');
      onClearExternalRoomId?.();
      return;
    }
    const controller = new AbortController();
    void fetchCampusGroups(uni, readRemoteUserId, controller.signal, externalOpenRoomId).then(([room]) => {
      if (controller.signal.aborted) return;
      if (!room) {
        onToast?.('この募集は見つかりません');
      } else {
        setRemoteGroups((previous) => previous.some((item) => item.id === room.id) ? previous : [...previous, room]);
        openResolvedRoom(room);
      }
      onClearExternalRoomId?.();
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        onToast?.(campusGroupError(error));
        onClearExternalRoomId?.();
      }
    });
    return () => controller.abort();
  }, [canUseLocalDemoGroups, clubExtrasMap, externalOpenRoomId, externalOpenRoomMode, localGroups, onClearExternalRoomId, onToast, readRemoteUserId, remoteGroups, uni]);

  useOverlayLock(Boolean(managerRoomId), () => setManagerRoomId(null));
  useOverlayLock(Boolean(activeRoomId), () => setActiveRoomId(null));
  useOverlayLock(chatDrawerOpen, () => setChatDrawerOpen(false));
  useOverlayLock(showCoverSettings, () => setShowCoverSettings(false));
  useOverlayLock(showMannerPicker, () => setShowMannerPicker(false));
  useOverlayLock(chatSearchOpen, () => setChatSearchOpen(false));
  useOverlayLock(Boolean(chatToolModal), () => setChatToolModal(null));
  useOverlayLock(Boolean(openChatViewerMedia), () => setOpenChatViewerMedia(null));
  useOverlayLock(Boolean(openChatMeetupPin), () => setOpenChatMeetupPin(null));
  useOverlayLock(Boolean(detailRoomId), () => setDetailRoomId(null));
  useOverlayLock(createOpen, () => {
    if (createStep === 2) {
      setFormError(null);
      setCreateStep(1);
    } else {
      setCreateOpen(false);
    }
  });

  const persist = (next: CampusGroupRoom[]) => {
    setLocalGroups(next);
    if (!practice) {
      saveCampusGroups(uni, next, canUseLocalDemoGroups);
    }
  };
  const selectedRoom = activeRoomId ? groups.find((g) => g.id === activeRoomId) ?? null : null;
  const activeRoom = (() => {
    if (!selectedRoom || !selectedRoom.joined) return null;
    if (remoteMessages?.groupId === selectedRoom.id) {
      const pending = remoteOptimisticMsgs[selectedRoom.id] ?? [];
      const reconciled = reconcileOptimisticChatMessages(
        remoteMessages.messages.map((m) => ({ ...m, from: m.msgType === 'system' ? ('system' as const) : m.isMe ? ('me' as const) : ('them' as const) })),
        pending.map((m) => ({ ...m, from: m.msgType === 'system' ? ('system' as const) : m.isMe ? ('me' as const) : ('them' as const) }))
      ).map(({ from: _from, ...rest }) => {
        void _from;
        return rest as CampusOpenChatMessage;
      });
      return mergeClubExtras({ ...selectedRoom, messages: reconciled }, clubExtrasMap[selectedRoom.id]);
    }
    return selectedRoom;
  })();
  const detailRoom = detailRoomId ? groups.find((g) => g.id === detailRoomId) ?? null : null;
  const managerRoom = managerRoomId ? groups.find((g) => g.id === managerRoomId) ?? null : null;

  useEffect(() => {
    if (!activeRoomId || !selectedRoom) return;
    if (!selectedRoom.joined) {
      setActiveRoomId(null);
      setChatDrawerOpen(false);
      setDetailRoomId(selectedRoom.id);
      onToast?.('グループに参加するとトークを利用できます');
    }
  }, [activeRoomId, onToast, selectedRoom]);

  const openRoomChat = (room: CampusGroupRoom) => {
    if (!room.joined) {
      setActiveRoomId(null);
      setDetailRoomId(room.id);
      onToast?.('グループに参加するとトークを利用できます');
      return;
    }
    setDetailRoomId(null);
    setActiveRoomId(room.id);
  };

  const activeRoomPeerHints = useMemo<KomaAvatarPeerHint[]>(() => {
    if (!activeRoom) return [];
    const hints: KomaAvatarPeerHint[] = [];
    if (activeRoom.hostUserId || activeRoom.hostAvatarUrl || typeof activeRoom.hostDoodleIdx === 'number') {
      hints.push({
        id: activeRoom.hostUserId,
        name: activeRoom.hostName,
        doodleIdx: activeRoom.hostDoodleIdx,
        avatarUrl: activeRoom.hostAvatarUrl,
      });
    }
    for (const member of activeRoom.members ?? []) {
      hints.push({
        id: member.id,
        name: member.name,
        doodleIdx: member.doodleIdx,
        avatarUrl: member.avatarUrl,
      });
    }
    for (const msg of activeRoom.messages) {
      if (msg.msgType !== 'system' && (msg.senderAvatarUrl || typeof msg.senderDoodleIdx === 'number')) {
        hints.push({
          id: msg.senderId,
          name: msg.senderName,
          doodleIdx: msg.senderDoodleIdx,
          avatarUrl: msg.senderAvatarUrl,
        });
      }
    }
    return hints;
  }, [activeRoom]);

  const updateClubExtras = (
    groupId: string,
    updater: (prev: ClubExtrasData, room: CampusGroupRoom) => ClubExtrasData
  ) => {
    const baseRoom = groups.find((g) => g.id === groupId);
    if (!baseRoom) return;
    const current = clubExtrasMap[groupId] ?? {};
    const nextEntry = updater(current, baseRoom);
    const isRemoteUuid = Boolean(remoteUserId && isRemoteGroupUuid(groupId));

    // Persist joinedOverride, myClubProfile, reactions/extraMessages, etc. locally across reloads
    setClubExtrasMap((prev) => {
      const nextMap = { ...prev, [groupId]: nextEntry };
      if (!practice) saveClubExtrasMap(uni, nextMap);
      return nextMap;
    });

    if (isRemoteUuid) {
      const {
        myClubProfile: _myClubProfile,
        interestedByMe: _interestedByMe,
        interestCount: _interestCount,
        joinedOverride: _joinedOverride,
        ...sharedPatch
      } = nextEntry;
      void _myClubProfile;
      void _interestedByMe;
      void _interestCount;
      void _joinedOverride;
      if (Object.keys(sharedPatch).length > 0) {
        setRemoteGroups((prev) =>
          prev.map((r) => (r.id === groupId ? mergeClubExtras(r, sharedPatch) : r))
        );
        void updateCampusGroup('update_extras', groupId, sharedPatch as Record<string, unknown>).catch((err) => {
          onToast?.(campusGroupError(err));
        });
      }
    }
  };

  const isClubManager = (room: CampusGroupRoom | null): boolean => {
    if (!room || !room.joined) return false;
    if (room.isHost) return true;
    const members = room.members ?? [];
    if (remoteUserId && members.some((m) => m.id === remoteUserId && (m.role === 'manager' || m.role === 'sub_manager'))) {
      return true;
    }
    const myNick = (myName.trim() || room.myClubProfile?.nickname || '').trim();
    if (members.length > 0 && myNick) {
      return members.some(
        (m) => (m.role === 'manager' || m.role === 'sub_manager') && m.name === myNick
      );
    }
    return false;
  };

  const activeRoomKey = activeRoom?.id ?? null;
  const activeRoomSortedMessages = useMemo(
    () =>
      activeRoom
        ? sortMessagesChronologically(
            activeRoom.messages.filter((m) => m.msgType !== 'bot_welcome'),
            chatNowMs
          )
        : [],
    [activeRoom, chatNowMs]
  );
  const openChatMediaRefsKey = useMemo(() => {
    const refs: string[] = [];
    for (const m of activeRoomSortedMessages) {
      if (m.mediaUrl) refs.push(m.mediaUrl);
      if (m.mediaUrls) {
        for (const u of m.mediaUrls) {
          if (u) refs.push(u);
        }
      }
    }
    return refs.join('\0');
  }, [activeRoomSortedMessages]);
  const openChatMediaRefs = useMemo(
    () => (openChatMediaRefsKey ? openChatMediaRefsKey.split('\0') : []),
    [openChatMediaRefsKey]
  );
  const {
    resolvedMap: resolvedOpenChatMediaMap,
    progressMap: openChatMediaProgressMap,
    failedMap: openChatMediaFailedMap,
    retryRef: retryOpenChatMediaRef,
  } = useResolvedChatMediaState(openChatMediaRefs, { userId: remoteUserId });
  useEffect(() => {
    if (!remoteUserId || openChatMediaRefs.length === 0) return;
    void prewarmPrivateChatThumbsFromDisk(openChatMediaRefs, remoteUserId);
  }, [openChatMediaRefs, remoteUserId]);
  const openChatSearchMatchIds = useMemo(
    () => findChatSearchMatchIds(activeRoomSortedMessages.map((m) => ({ ...m, from: m.msgType === 'system' ? ('system' as const) : m.isMe ? ('me' as const) : ('them' as const) })), chatSearchQuery),
    [activeRoomSortedMessages, chatSearchQuery]
  );
  const openChatSearchMatchSet = useMemo(() => new Set(openChatSearchMatchIds), [openChatSearchMatchIds]);
  const openChatEffectiveLimit =
    chatSearchQuery.trim() && openChatSearchMatchIds.length > 0
      ? Math.max(80, activeRoomSortedMessages.length)
      : openChatVisibleLimit;
  const activeRoomTailMsg = activeRoomSortedMessages[activeRoomSortedMessages.length - 1] ?? null;
  const activeRoomTailId = activeRoomTailMsg?.id ?? null;
  const activeRoomTailIsMe = Boolean(activeRoomTailMsg?.isMe);
  const activeRoomTailIsSystem =
    activeRoomTailMsg?.msgType === 'system' ||
    activeRoomTailMsg?.senderName === 'システム' ||
    activeRoomTailMsg?.senderName === '安全チェックイン';
  const [openChatUploadingPhotos, setOpenChatUploadingPhotos] = useState<
    Array<{ id: string; roomId: string; previewUrl: string; previewUrls?: string[]; progress: number; width?: number; height?: number; caption?: string; pendingMessageId?: string }>
  >([]);
  const activeOpenChatBlobUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const nextUrls = new Set(openChatUploadingPhotos.flatMap((p) => [p.previewUrl, ...(p.previewUrls ?? [])]));
    activeOpenChatBlobUrlsRef.current.forEach((prevUrl) => {
      if (!nextUrls.has(prevUrl) && prevUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {
          // ignore
        }
      }
    });
    activeOpenChatBlobUrlsRef.current = nextUrls;
  }, [openChatUploadingPhotos]);
  useEffect(() => {
    return () => {
      activeOpenChatBlobUrlsRef.current.forEach((url) => {
        if (url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
        }
      });
      activeOpenChatBlobUrlsRef.current.clear();
    };
  }, []);
  const openChatTypingPeer =
    (activeRoomKey ? qaTypingGroupPeers[activeRoomKey] || remoteTypingPeers[activeRoomKey] : undefined) || null;
  const {
    floatingDateLabel,
    floatingDateVisible,
    handleChatScroll,
    handleChatTouchMove,
  } = useChatFloatingDate(chatScrollRef, `${activeRoomKey ?? ''}::${chatSearchQuery}`);
  const [activeRoomWallpaper, setActiveRoomWallpaper] = useState<string | null>(null);
  const roomWallpaperInputRef = useRef<HTMLInputElement | null>(null);
  const wallpaperScope = (userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');

  useEffect(() => {
    if (!activeRoomKey) {
      setActiveRoomWallpaper(null);
      return;
    }
    setActiveRoomWallpaper(loadChatWallpaper(wallpaperScope, activeRoomKey));
  }, [activeRoomKey, wallpaperScope]);

  const roomWallpaperSystemColors = getChatWallpaperSystemColors(activeRoomWallpaper);
  useSystemBarOverride(
    Boolean(activeRoomKey),
    roomWallpaperSystemColors,
    {
      topColor: activeRoomWallpaper ? '#1C202B' : '#181C26',
      bottomColor: activeRoomWallpaper ? '#1C202B' : '#181C26',
    }
  );
  useSystemBarOverride(
    Boolean(openChatViewerMedia),
    { topColor: '#191F28', bottomColor: '#191F28', dark: true }
  );

  const prevOpenChatCountRef = useRef(0);
  const prevOpenChatRoomIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevOpenChatRoomIdRef.current !== activeRoomKey) {
      prevOpenChatRoomIdRef.current = activeRoomKey;
      prevOpenChatCountRef.current = activeRoomSortedMessages.length;
      setOpenChatVisibleLimit(50);
      return;
    }
    const prevCount = prevOpenChatCountRef.current;
    prevOpenChatCountRef.current = activeRoomSortedMessages.length;
    // Grow the reverse window on new outgoing/incoming messages so older visible messages don't vanish.
    if (prevCount > 0 && activeRoomSortedMessages.length > prevCount) {
      const delta = activeRoomSortedMessages.length - prevCount;
      if (delta <= 20) {
        setOpenChatVisibleLimit((prev) => Math.max(prev + delta, 50));
      }
    }
  }, [activeRoomKey, activeRoomSortedMessages.length]);

  useLayoutEffect(() => {
    const scroller = chatScrollRef.current;
    if (!scroller || !activeRoomKey) return;

    if (openChatPrependAnchorRef.current) {
      const { prevScrollHeight, prevScrollTop } = openChatPrependAnchorRef.current;
      openChatPrependAnchorRef.current = null;
      const delta = scroller.scrollHeight - prevScrollHeight;
      if (delta > 0) {
        scroller.scrollTop = prevScrollTop + delta;
      }
      openChatPrevTailMsgIdRef.current = activeRoomTailId;
      return;
    }

    const roomChanged = openChatPrevRoomKeyRef.current !== activeRoomKey;
    const tailChanged = openChatPrevTailMsgIdRef.current !== activeRoomTailId;
    openChatPrevRoomKeyRef.current = activeRoomKey;
    openChatPrevTailMsgIdRef.current = activeRoomTailId;

    if (roomChanged) {
      openChatUserScrolledUpRef.current = false;
      isOpenChatNearBottomRef.current = true;
      setIsOpenChatNearBottom(true);
      setOpenChatNewCount(0);
      scrollOpenChatToBottom('auto');
      const raf1 = window.requestAnimationFrame(() => {
        if (!openChatUserScrolledUpRef.current) scrollOpenChatToBottom('auto');
      });
      const settle = window.setTimeout(() => {
        if (!openChatUserScrolledUpRef.current) scrollOpenChatToBottom('auto');
      }, 120);
      return () => {
        window.cancelAnimationFrame(raf1);
        window.clearTimeout(settle);
      };
    }

    if (tailChanged && activeRoomTailId && !chatSearchQuery.trim()) {
      if (activeRoomTailIsMe || isOpenChatNearBottomRef.current) {
        if (activeRoomTailIsMe) openChatUserScrolledUpRef.current = false;
        const useAutoScroll =
          activeRoomTailIsMe ||
          scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 28;
        const raf = window.requestAnimationFrame(() => scrollOpenChatToBottom(useAutoScroll ? 'auto' : 'smooth'));
        return () => window.cancelAnimationFrame(raf);
      }
      if (!activeRoomTailIsSystem) {
        setOpenChatNewCount((c) => c + 1);
      }
    }
  }, [
    activeRoomKey,
    activeRoomTailId,
    activeRoomTailIsMe,
    activeRoomTailIsSystem,
    activeRoomSortedMessages.length,
    chatSearchQuery,
    scrollOpenChatToBottom,
  ]);

  useEffect(() => {
    if (!openChatTypingPeer || chatSearchQuery.trim() || !isOpenChatNearBottomRef.current) return;
    const raf = window.requestAnimationFrame(() => scrollOpenChatToBottom('smooth'));
    return () => window.cancelAnimationFrame(raf);
  }, [openChatTypingPeer, chatSearchQuery, scrollOpenChatToBottom]);

  useEffect(() => {
    if (!chatSearchQuery.trim() || openChatSearchMatchIds.length === 0) {
      setOpenChatSearchIdx(0);
      return;
    }
    const lastIdx = openChatSearchMatchIds.length - 1;
    setOpenChatSearchIdx(lastIdx);
    const targetId = openChatSearchMatchIds[lastIdx];
    const raf = window.requestAnimationFrame(() => {
      scrollToOpenChatMessage(targetId);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [chatSearchQuery, openChatSearchMatchIds, scrollToOpenChatMessage]);

  const jumpOpenChatSearchMatch = (delta: number) => {
    if (openChatSearchMatchIds.length === 0) return;
    const nextIdx = (openChatSearchIdx + delta + openChatSearchMatchIds.length) % openChatSearchMatchIds.length;
    setOpenChatSearchIdx(nextIdx);
    scrollToOpenChatMessage(openChatSearchMatchIds[nextIdx]);
  };

  const filteredGroups =
    catFilter === 'すべて' ? groups : groups.filter((g) => groupTopic(g.category) === catFilter);
  const rankedGroups = rankCampusGroupsForStudent(filteredGroups, myFreeSlotLabels, myInterestTags);
  const canShare = true;

  const performRemoteAction = async (
    action: Parameters<typeof updateCampusGroup>[0],
    groupId: string,
    input: Parameters<typeof updateCampusGroup>[2],
    onSuccess: () => void,
    initialExtras?: ClubExtrasData
  ) => {
    if (!remoteUserId || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setActionError(null);
    try {
      await updateCampusGroup(action, groupId, input);
      if (action === 'create' && initialExtras && Object.keys(initialExtras).length > 0) {
        const {
          joinedOverride: _joinedOverride,
          deletedOverride: _deletedOverride,
          myClubProfile: _myClubProfile,
          ...shareableInitialExtras
        } = initialExtras;
        void _joinedOverride;
        void _deletedOverride;
        void _myClubProfile;
        if (Object.keys(shareableInitialExtras).length > 0) {
          try {
            await updateCampusGroup('update_extras', groupId, shareableInitialExtras as Record<string, unknown>);
          } catch {
            // Non-fatal fallback: client also mirrors shared extras locally below
          }
        }
      }
      try {
        const [room] = await fetchCampusGroups(uni, remoteUserId, undefined, groupId);
        if (room) {
          const hydratedRoom = initialExtras ? mergeClubExtras(room, initialExtras) : room;
          setRemoteGroups((previous) => {
            const exists = previous.some((item) => item.id === groupId);
            if (action === 'create' || !exists) {
              return [hydratedRoom, ...previous.filter((item) => item.id !== groupId)];
            }
            return previous.map((item) => (item.id === groupId ? hydratedRoom : item));
          });
        }
        if (action === 'send' || action === 'check_in' || action === 'join') {
          const controller = new AbortController();
          const freshMessages = await fetchCampusGroupMessages(groupId, remoteUserId, controller.signal);
          setRemoteMessages({ groupId, messages: freshMessages });
          setChatError(null);
        }
      } catch (error) {
        setGroupError(campusGroupError(error));
      }
      onSuccess();
      setRefreshKey((key) => key + 1);
    } catch (error) {
      const message = campusGroupError(error);
      if (action === 'create') setFormError(message);
      else {
        if (action === 'update_cover') setRoomCoverError(message);
        setActionError(message);
        onToast?.(message);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const applyCreateCoverFile = async (file: File) => {
    setFormError(null);
    setCoverUploading(true);
    try {
      const result = await uploadGroupCoverImage(file, remoteUserId, Boolean(remoteUserId));
      if (!result.ok) {
        setFormError(result.error);
        onToast?.(result.error);
        return;
      }
      setNewCoverImageUrl(result.url);
    } finally {
      setCoverUploading(false);
    }
  };

  const handleSelectCreateCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void openImagePreview(
      file,
      (edited) => applyCreateCoverFile(edited[0]),
      {
        title: 'グループ代表画像の調整',
        defaultAspect: '1:1',
        allowAspectPresets: ['1:1', '4:3', '16:9', 'original'],
        defaultMaxSide: 1280,
      }
    );
  };

  const commitRoomCoverFile = async (room: CampusGroupRoom, file: File | null) => {
    if (!isClubManager(room) || isGroupAutoArchived(room)) {
      const msg = '代表画像の変更はマネージャーのみ行えます';
      setRoomCoverError(msg);
      onToast?.(msg);
      return;
    }
    setRoomCoverError(null);
    setRoomCoverUploading(true);
    try {
      let nextCoverUrl = '';
      if (file) {
        const uploaded = await uploadGroupCoverImage(file, remoteUserId, Boolean(remoteUserId));
        if (!uploaded.ok) {
          setRoomCoverError(uploaded.error);
          setActionError(uploaded.error);
          onToast?.(uploaded.error);
          return;
        }
        nextCoverUrl = uploaded.url;
      }

      if (remoteUserId && isRemoteGroupUuid(room.id)) {
        await performRemoteAction(
          'update_cover',
          room.id,
          { cover_image_url: nextCoverUrl },
          () => {
            setShowCoverSettings(false);
            onToast?.(nextCoverUrl ? '代表画像を更新しました' : '代表画像を削除しました');
          }
        );
        return;
      }

      const next = groups.map((g) =>
        g.id === room.id ? { ...g, coverImageUrl: nextCoverUrl || null } : g
      );
      persistLocalOnly(next);
      setShowCoverSettings(false);
      onToast?.(nextCoverUrl ? '代表画像を更新しました' : '代表画像を削除しました');
    } finally {
      setRoomCoverUploading(false);
    }
  };

  const handleUpdateRoomCover = (room: CampusGroupRoom, file: File | null) => {
    if (!file) {
      void commitRoomCoverFile(room, null);
      return;
    }
    void openImagePreview(
      file,
      (edited) => commitRoomCoverFile(room, edited[0]),
      {
        title: 'グループ代表画像の調整',
        defaultAspect: '1:1',
        allowAspectPresets: ['1:1', '4:3', '16:9', 'original'],
        defaultMaxSide: 1280,
      }
    );
  };

  const handleSafetyCheckIn = (roomId: string) => {
    if (remoteUserId && isRemoteGroupUuid(roomId)) {
      void performRemoteAction('check_in', roomId, { message_id: crypto.randomUUID() }, () => {});
      return;
    }
    const nowIso = new Date().toISOString();
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            safetyCheckedIn: true,
            messages: [
              ...g.messages,
              {
                id: `safe_${Date.now()}`,
                senderName: '安全チェックイン',
                senderMeta: 'システム',
                text: `${myName.trim() || 'あなた'}さんが合流チェックインしました。`,
                time: 'たった今',
                createdAtIso: nowIso,
                msgType: 'system' as const,
                sysKind: 'safety' as const,
              },
            ],
          }
        : g
    );
    persistLocalOnly(next);
  };

  const handleRateManner = (roomId: string, feedbackId: MannerFeedbackId) => {
    void hapticLight();
    if (remoteUserId && isRemoteGroupUuid(roomId)) {
      void performRemoteAction('rate', roomId, { feedback_code: feedbackId }, () => {
        setShowMannerPicker(false);
      });
      return;
    }
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            ratedByMe: true,
            hostTrustTemp: applyMannerFeedback(g.hostTrustTemp, feedbackId),
          }
        : g
    );
    persistLocalOnly(next);
    setShowMannerPicker(false);
  };

  const myDisplayTag = `${myName.trim() || 'あなた'}（${myFaculty ? myFaculty.slice(0, 3) : '在学生'}${myYear ? myYear.slice(0, 1) : ''}）`;
  const persistLocalOnly = (nextAll: CampusGroupRoom[]) => {
    persist(nextAll.filter((g) => !remoteGroups.some((rg) => rg.id === g.id)));
  };

  const applyJoinClubUpdates = (room: CampusGroupRoom) => {
    const nick = myName.trim() || 'あなた';
    const memberTag = `${nick}（${myFaculty ? myFaculty.slice(0, 3) : '在学生'}${myYear ? myYear.slice(0, 1) : ''}）`;
    const attrSummary = [myFaculty || '在学生', myYear].filter(Boolean).join(' · ');
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const sysEvent = createSystemChatEvent({
      id: isRemote ? generateClientMessageUuid() : `sys_${Date.now()}`,
      kind: 'join',
      actorName: nick,
    });

    if (isRemote) {
      setRemoteOptimisticMsgs((prev) => {
        const list = prev[room.id] ?? [];
        if (hasRecentSystemNotice(list.map((m) => ({ ...m, from: 'system' as const })), sysEvent.text)) {
          return prev;
        }
        return {
          ...prev,
          [room.id]: [
            ...list,
            {
              id: sysEvent.id,
              senderName: 'システム',
              senderMeta: 'グループチャット',
              text: sysEvent.text,
              time: sysEvent.time,
              createdAtIso: sysEvent.createdAtIso,
              msgType: 'system',
              sysKind: 'join',
              actorName: nick,
              deliveryStatus: 'sending',
            },
          ],
        };
      });
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        messageId: sysEvent.id,
        kind: 'join',
        actorName: nick,
        text: sysEvent.text,
      }).then((ok) => {
        setRemoteOptimisticMsgs((prev) => {
          const list = prev[room.id];
          if (!list) return prev;
          return {
            ...prev,
            [room.id]: list.map((m) =>
              m.id === sysEvent.id ? { ...m, deliveryStatus: ok ? ('sent' as const) : ('sent' as const) } : m
            ),
          };
        });
      });
    }

    updateClubExtras(room.id, (prev, base) => {
      const existingMembers = prev.members ?? base.members ?? [];
      const alreadyMem = existingMembers.some(
        (m) => (isRemote && remoteUserId && m.id === remoteUserId) || m.name === nick
      );
      const nextMembers = alreadyMem
        ? existingMembers.map((m) =>
            (isRemote && remoteUserId && m.id === remoteUserId) || m.name === nick
              ? { ...m, doodleIdx: myDoodleIdx, avatarUrl: myAvatarUrl ?? m.avatarUrl ?? null }
              : m
          )
        : [
            ...existingMembers,
            {
              id: isRemote && remoteUserId ? remoteUserId : `mem_me_${Date.now()}`,
              name: nick,
              doodleIdx: myDoodleIdx,
              avatarUrl: myAvatarUrl ?? null,
              campusMeta: attrSummary || '在学生',
              preferredTime: 'いつでも',
              role: (room.isHost ? 'manager' : 'member') as ClubMemberRole,
              verifiedLabel: '在学メール認証済',
              attributeSummary: attrSummary,
              joinedAt: new Date().toISOString().slice(0, 10),
            },
          ];

      const existingExtra = prev.extraMessages ?? [];
      const allMsgs = [...base.messages, ...existingExtra].map((m) => ({
        ...m,
        from: (m.msgType === 'system' ? 'system' : m.isMe ? 'me' : 'them') as 'me' | 'them' | 'system',
      }));
      const alreadyJoinedNotice = hasRecentSystemNotice(allMsgs, sysEvent.text);
      const welcomeMsgs: CampusOpenChatMessage[] =
        isRemote || alreadyMem || alreadyJoinedNotice
          ? existingExtra
          : [
              ...existingExtra,
              {
                id: sysEvent.id,
                senderName: 'システム',
                senderMeta: 'グループチャット',
                text: sysEvent.text,
                time: sysEvent.time,
                createdAtIso: sysEvent.createdAtIso,
                msgType: 'system',
                sysKind: 'join',
                actorName: nick,
              },
            ];

      const nextJoinedEntry: ClubExtrasData = {
        ...prev,
        members: nextMembers,
        extraMessages: welcomeMsgs,
        removedMemberNames: (prev.removedMemberNames ?? []).filter((n) => n !== memberTag && n !== nick),
        myClubProfile: {
          nickname: nick,
          intro: '',
          preferredTime: 'いつでも',
        },
      };
      if (isRemote) {
        delete nextJoinedEntry.joinedOverride;
      } else {
        nextJoinedEntry.joinedOverride = true;
      }
      return nextJoinedEntry;
    });

    if (!isRemote) {
      const existsInGroups = groups.some((g) => g.id === room.id);
      const source = existsInGroups ? groups : [room, ...groups];
      const next = source.map((g) =>
        g.id === room.id
          ? {
              ...g,
              joined: true,
              archived: false,
              memberNames: g.memberNames.includes(memberTag)
                ? g.memberNames
                : [...g.memberNames, memberTag],
            }
          : g
      );
      persistLocalOnly(next);
    }
  };

  const handleDirectJoin = (room: CampusGroupRoom) => {
    if (room.joined) {
      openRoomChat(room);
      return;
    }
    if (room.recruitmentClosed) {
      onToast?.('現在新規メンバーの募集を停止しています');
      return;
    }
    const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
    if (!unlimited && room.memberNames.length >= room.maxMembers) {
      onToast?.('このグループは定員に達しています');
      return;
    }

    const nick = myName.trim() || 'あなた';
    if (room.joinApprovalRequired && !isClubManager(room)) {
      const alreadyPending = (room.pendingRequests ?? []).some(
        (req) => (remoteUserId && req.userId === remoteUserId) || req.name === nick
      );
      if (alreadyPending) {
        onToast?.('すでに参加申請を送信済みです（承認待ち）');
        return;
      }
      const attrSummary = [myFaculty || '在学生', myYear].filter(Boolean).join(' · ');
      const newReq = {
        id: `req_${Date.now()}`,
        ...(remoteUserId ? { userId: remoteUserId } : {}),
        name: nick,
        doodleIdx: myDoodleIdx,
        avatarUrl: myAvatarUrl ?? null,
        campusMeta: attrSummary || '在学生',
        intro: 'よろしくお願いします！',
        preferredTime: 'いつでも',
        attributeSummary: attrSummary,
        requestedAt: 'たった今',
      };
      if (remoteUserId && isRemoteGroupUuid(room.id)) {
        void (async () => {
          try {
            await updateCampusGroup('request_join', room.id, newReq);
          } catch (err) {
            const raw = String((err as { message?: string } | null)?.message ?? err ?? '');
            if (raw.includes('GROUP_INVALID_ACTION')) {
              await updateCampusGroup('update_extras', room.id, {
                pendingRequests: [...(room.pendingRequests ?? []), newReq],
              });
            } else {
              onToast?.(campusGroupError(err));
              return;
            }
          }
          setRemoteGroups((prev) =>
            prev.map((r) =>
              r.id === room.id
                ? { ...r, pendingRequests: [newReq, ...(r.pendingRequests ?? []).filter((x) => x.userId !== newReq.userId && x.name !== newReq.name)] }
                : r
            )
          );
          setRefreshKey((k) => k + 1);
          onToast?.('参加申請を送信しました（承認後にチャットへ入れます）');
        })();
        return;
      }
      updateClubExtras(room.id, (prev, base) => ({
        ...prev,
        pendingRequests: [...(prev.pendingRequests ?? base.pendingRequests ?? []), newReq],
      }));
      onToast?.('参加申請を送信しました（承認後にチャットへ入れます）');
      return;
    }

    if (remoteUserId && isRemoteGroupUuid(room.id)) {
      void performRemoteAction('join', room.id, undefined, () => {
        applyJoinClubUpdates(room);
        setDetailRoomId(null);
        setActiveRoomId(room.id);
      });
      return;
    }

    applyJoinClubUpdates(room);
    setDetailRoomId(null);
    setActiveRoomId(room.id);
  };

  const handleJoinAndOpen = (room: CampusGroupRoom) => {
    setDetailRoomId(room.id);
  };

  const handleToggleClubInterest = (room: CampusGroupRoom) => {
    void hapticLight();
    updateClubExtras(room.id, (prev, base) => {
      const curInterested = prev.interestedByMe ?? base.interestedByMe ?? false;
      const curCount = prev.interestCount ?? base.interestCount ?? 0;
      return {
        ...prev,
        interestedByMe: !curInterested,
        interestCount: Math.max(0, curCount + (curInterested ? -1 : 1)),
      };
    });
  };

  const handleCreateScheduleOrLightning = (
    room: CampusGroupRoom,
    input: {
      title: string;
      dateMonth: string;
      dateDay: string;
      dateWeekday: string;
      timeLabel: string;
      location: string;
      maxParticipants: number;
      kind: 'schedule' | 'lightning';
    },
    announceInChat = true
  ) => {
    const creator = myName.trim() || room.myClubProfile?.nickname || 'あなた';
    const schId = `sch_${Date.now()}`;
    const newSch: ClubMeetupSchedule = {
      id: schId,
      title: input.title,
      dateMonth: input.dateMonth,
      dateDay: input.dateDay,
      dateWeekday: input.dateWeekday,
      timeLabel: input.timeLabel,
      location: input.location,
      maxParticipants: Math.max(3, input.maxParticipants),
      participants: [creator],
      creatorName: creator,
      kind: input.kind,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    const nowIso = new Date().toISOString();
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      schedules: [newSch, ...(prev.schedules ?? base.schedules ?? [])],
      extraMessages: announceInChat
        ? [
            ...(prev.extraMessages ?? []),
            {
              id: `msg_sch_${Date.now()}`,
              senderName: creator,
              senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
              text:
                input.kind === 'lightning'
                  ? `突発集合「${input.title}」を作りました（${input.location} / ${input.timeLabel}）`
                  : `予定「${input.title}」を作成しました（${input.dateMonth}${input.dateDay}日(${input.dateWeekday}) ${input.timeLabel}）`,
              time: 'たった今',
              createdAtIso: nowIso,
              msgType: input.kind === 'lightning' ? 'lightning_card' : 'schedule_card',
              refId: schId,
            },
          ]
        : prev.extraMessages,
    }));
    if (announceInChat && remoteUserId && isRemoteGroupUuid(room.id)) {
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        kind: 'schedule',
        actorName: creator,
        detail: input.title,
      });
      void dispatchSocialPushEvent({
        eventType: 'group_event',
        groupId: room.id,
        previewText:
          input.kind === 'lightning'
            ? `突発集合「${input.title}」（${input.location} / ${input.timeLabel}）`
            : `新しい予定「${input.title}」（${input.dateMonth}/${input.dateDay} ${input.timeLabel}）`,
      });
    }
  };

  const handleToggleJoinSchedule = (room: CampusGroupRoom, scheduleId: string) => {
    void hapticLight();
    const myNick = (myName.trim() || room.myClubProfile?.nickname || 'あなた').trim();
    updateClubExtras(room.id, (prev, base) => {
      const list = prev.schedules ?? base.schedules ?? [];
      return {
        ...prev,
        schedules: list.map((s) => {
          if (s.id !== scheduleId || s.status === 'ended') return s;
          const joined = s.participants.includes(myNick);
          if (!joined && s.participants.length >= s.maxParticipants) return s;
          return {
            ...s,
            participants: joined
              ? s.participants.filter((p) => p !== myNick)
              : [...s.participants, myNick],
          };
        }),
      };
    });
  };

  const handleToggleEndSchedule = (room: CampusGroupRoom, scheduleId: string) => {
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      schedules: (prev.schedules ?? base.schedules ?? []).map((s) =>
        s.id === scheduleId ? { ...s, status: s.status === 'ended' ? 'open' : 'ended' } : s
      ),
    }));
  };

  const handleCreatePoll = (room: CampusGroupRoom, question: string, optionLabels: string[]) => {
    const cleanQ = question.trim();
    const opts = optionLabels.map((o) => o.trim()).filter(Boolean).slice(0, 5);
    if (!cleanQ || opts.length < 2) return;
    const creator = myName.trim() || room.myClubProfile?.nickname || 'あなた';
    const pollId = `poll_${Date.now()}`;
    const poll: ClubPoll = {
      id: pollId,
      question: cleanQ,
      creatorName: creator,
      options: opts.map((label, idx) => ({ id: `opt_${idx}_${Date.now()}`, label, voters: [] })),
      createdAt: new Date().toISOString(),
    };
    const nowIso = new Date().toISOString();
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      polls: [poll, ...(prev.polls ?? base.polls ?? [])],
      extraMessages: [
        ...(prev.extraMessages ?? []),
        {
          id: `msg_poll_${Date.now()}`,
          senderName: creator,
          senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
          text: `投票を作成しました：「${cleanQ}」`,
          time: 'たった今',
          createdAtIso: nowIso,
          msgType: 'poll_card',
          refId: pollId,
        },
      ],
    }));
    if (remoteUserId && isRemoteGroupUuid(room.id)) {
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        kind: 'poll',
        actorName: creator,
        detail: cleanQ,
      });
    }
  };

  const handleVotePoll = (room: CampusGroupRoom, pollId: string, optionId: string) => {
    void hapticLight();
    const voter = (myName.trim() || room.myClubProfile?.nickname || 'あなた').trim();
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      polls: (prev.polls ?? base.polls ?? []).map((p) => {
        if (p.id !== pollId || p.closed) return p;
        return {
          ...p,
          options: p.options.map((opt) => {
            const withoutMe = opt.voters.filter((v) => v !== voter);
            if (opt.id === optionId && !opt.voters.includes(voter)) {
              return { ...opt, voters: [...withoutMe, voter] };
            }
            return { ...opt, voters: withoutMe };
          }),
        };
      }),
    }));
  };

  const handleCreateBoardPost = (
    room: CampusGroupRoom,
    input: { category: '自由掲示板' | '参加あいさつ'; body: string; questionPrompt?: string }
  ) => {
    const author = myName.trim() || room.myClubProfile?.nickname || 'あなた';
    const meta = [myFaculty || '在学生', myYear].filter(Boolean).join(' ');
    const post: ClubBoardPost = {
      id: `bp_${Date.now()}`,
      category: input.category,
      authorName: author,
      authorMeta: meta,
      timeLabel: 'たった今',
      questionPrompt: input.questionPrompt,
      body: input.body,
      likes: 0,
      views: 1,
      comments: [],
    };
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      boardPosts: [post, ...(prev.boardPosts ?? base.boardPosts ?? [])],
    }));
  };

  const handleToggleLikeBoardPost = (room: CampusGroupRoom, postId: string) => {
    void hapticLight();
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      boardPosts: (prev.boardPosts ?? base.boardPosts ?? []).map((p) => {
        if (p.id !== postId) return p;
        const nextLiked = !p.likedByMe;
        return { ...p, likedByMe: nextLiked, likes: Math.max(0, p.likes + (nextLiked ? 1 : -1)) };
      }),
    }));
  };

  const handleAddBoardComment = (room: CampusGroupRoom, postId: string, body: string) => {
    const author = myName.trim() || room.myClubProfile?.nickname || 'あなた';
    const meta = [myFaculty || '在学生', myYear].filter(Boolean).join(' ');
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      boardPosts: (prev.boardPosts ?? base.boardPosts ?? []).map((p) =>
        p.id === postId
          ? {
              ...p,
              comments: [
                ...p.comments,
                { id: `bc_${Date.now()}`, authorName: author, authorMeta: meta, body, timeLabel: 'たった今' },
              ],
            }
          : p
      ),
    }));
  };

  const handleSaveManagerSettings = (
    room: CampusGroupRoom,
    patch: {
      title: string;
      description: string;
      campusSpot: string;
      targetConditionLabel: string;
      maxMembers: number;
      isUnlimited: boolean;
      joinApprovalRequired: boolean;
      recruitmentClosed: boolean;
      pinnedAnnouncement: string | null;
      circleBadge: CircleBadgeConfig | null;
    }
  ) => {
    const prevNotice = room.pinnedAnnouncement ?? null;
    const nowIso = new Date().toISOString();
    updateClubExtras(room.id, (prev) => ({
      ...prev,
      titleOverride: patch.title,
      descriptionOverride: patch.description,
      campusSpotOverride: patch.campusSpot,
      targetConditionLabel: patch.targetConditionLabel,
      maxMembersOverride: patch.maxMembers,
      isUnlimitedOverride: patch.isUnlimited,
      joinApprovalRequired: patch.joinApprovalRequired,
      recruitmentClosed: patch.recruitmentClosed,
      pinnedAnnouncement: patch.pinnedAnnouncement,
      circleBadge: patch.circleBadge,
      extraMessages:
        patch.pinnedAnnouncement && patch.pinnedAnnouncement !== prevNotice
          ? [
              ...(prev.extraMessages ?? []),
              {
                id: `notice_${Date.now()}`,
                senderName: 'マネージャーお知らせ',
                senderMeta: room.hostName,
                text: patch.pinnedAnnouncement,
                time: 'たった今',
                createdAtIso: nowIso,
                msgType: 'notice_card',
              },
            ]
          : prev.extraMessages,
    }));
    if (remoteUserId && isRemoteGroupUuid(room.id) && patch.pinnedAnnouncement && patch.pinnedAnnouncement !== prevNotice) {
      const actor = (myName.trim() || room.myClubProfile?.nickname || room.hostName || 'マネージャー').trim();
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        kind: 'notice',
        actorName: actor,
        detail: patch.pinnedAnnouncement.slice(0, 60),
      });
    }
  };

  const handleChangeMemberRole = (room: CampusGroupRoom, memberId: string, role: ClubMemberRole) => {
    if (!isClubManager(room)) return;
    const currentMembers = room.members ?? [];
    const target = currentMembers.find((m) => m.id === memberId);
    if (!target || target.role === role) return;
    const managerCount = currentMembers.filter((m) => m.role === 'manager').length;
    if (target.role === 'manager' && role !== 'manager' && managerCount <= 1) {
      onToast?.('最後のマネージャー権限は解除できません');
      return;
    }
    const roleMsg =
      role === 'manager'
        ? `${target.name}さんがマネージャーに任命されました。`
        : role === 'sub_manager'
          ? `${target.name}さんが副マネージャーに任命されました。`
          : `${target.name}さんの管理者権限が解除されました。`;
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const roleSys = createSystemChatEvent({
      id: isRemote ? generateClientMessageUuid() : `sys_role_${Date.now()}`,
      kind: 'role',
      actorName: target.name,
      text: roleMsg,
    });
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      members: (prev.members ?? base.members ?? []).map((m) =>
        m.id === memberId ? { ...m, role } : m
      ),
      extraMessages: isRemote
        ? prev.extraMessages
        : [
            ...(prev.extraMessages ?? []),
            {
              id: roleSys.id,
              senderName: 'システム',
              senderMeta: '権限変更',
              text: roleSys.text,
              time: roleSys.time,
              createdAtIso: roleSys.createdAtIso,
              msgType: 'system',
              sysKind: 'role',
              actorName: target.name,
            },
          ],
    }));
    if (isRemote) {
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        messageId: roleSys.id,
        kind: 'role',
        actorName: target.name,
        text: roleSys.text,
      });
    }
  };

  const handleRemoveMember = (room: CampusGroupRoom, memberId: string) => {
    if (!isClubManager(room)) return;
    const myNick = (myName.trim() || room.myClubProfile?.nickname || '').trim();
    const membersList = room.members ?? [];
    const target = membersList.find((m) => m.id === memberId);
    const isSelf = Boolean(remoteUserId && target?.id === remoteUserId) || target?.name === myNick;
    if (!target || isSelf) return;
    const managerCount = membersList.filter((m) => m.role === 'manager').length;
    if (target.role === 'manager' && managerCount <= 1) return;
    setPendingConfirm({
      title: `${target.name}さんをグループから退出させますか？`,
      message: 'このメンバーをグループから退出させます。',
      confirmLabel: '退出させる',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
        const kickEv = createSystemChatEvent({
          id: isRemote ? generateClientMessageUuid() : `sys_rem_${Date.now()}`,
          kind: 'kick',
          actorName: target.name,
        });
        updateClubExtras(room.id, (prev, base) => ({
          ...prev,
          members: (prev.members ?? base.members ?? []).filter((m) => m.id !== memberId),
          removedMemberNames: Array.from(new Set([...(prev.removedMemberNames ?? []), target.name])),
          extraMessages: isRemote
            ? prev.extraMessages
            : [
                ...(prev.extraMessages ?? []),
                {
                  id: kickEv.id,
                  senderName: 'システム',
                  senderMeta: 'マネージャー管理',
                  text: kickEv.text,
                  time: kickEv.time,
                  createdAtIso: kickEv.createdAtIso,
                  msgType: 'system',
                  sysKind: 'kick',
                  actorName: target.name,
                },
              ],
        }));
        if (isRemote) {
          void (async () => {
            await sendCampusGroupSystemEvent({
              groupId: room.id,
              messageId: kickEv.id,
              kind: 'kick',
              actorName: target.name,
              text: kickEv.text,
            }).catch(() => false);
            await updateCampusGroup('kick_member', room.id, { target_user_id: memberId }).catch((err) => {
              onToast?.(campusGroupError(err));
            });
            setRefreshKey((k) => k + 1);
          })();
        }
      },
    });
  };

  const handleApproveJoinRequest = (room: CampusGroupRoom, reqId: string) => {
    const req = (room.pendingRequests ?? []).find((r) => r.id === reqId);
    if (!req) return;
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const appEv = createSystemChatEvent({
      id: isRemote ? generateClientMessageUuid() : `sys_app_${Date.now()}`,
      kind: 'approve',
      actorName: req.name,
    });
    if (isRemote) {
      void (async () => {
        try {
          await updateCampusGroup('approve_request', room.id, {
            request_id: reqId,
            ...(req.userId ? { target_user_id: req.userId } : {}),
          });
          setRemoteGroups((prev) =>
            prev.map((r) =>
              r.id === room.id
                ? {
                    ...r,
                    pendingRequests: (r.pendingRequests ?? []).filter((item) => item.id !== reqId),
                    members: [
                      ...(r.members ?? []).filter((m) => m.id !== (req.userId || '')),
                      {
                        id: req.userId || `mem_${Date.now()}`,
                        name: req.name,
                        doodleIdx: req.doodleIdx,
                        avatarUrl: req.avatarUrl ?? null,
                        campusMeta: req.campusMeta,
                        intro: req.intro || undefined,
                        preferredTime: req.preferredTime,
                        role: 'member',
                        verifiedLabel: '在学メール認証済',
                        attributeSummary: req.attributeSummary,
                        joinedAt: new Date().toISOString().slice(0, 10),
                      },
                    ],
                  }
                : r
            )
          );
          await sendCampusGroupSystemEvent({
            groupId: room.id,
            messageId: appEv.id,
            kind: 'approve',
            actorName: req.name,
            text: appEv.text,
          }).catch(() => false);
          setRefreshKey((k) => k + 1);
          onToast?.(`${req.name}さんの参加を承認しました`);
        } catch (err) {
          onToast?.(campusGroupError(err));
        }
      })();
      return;
    }
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      pendingRequests: (prev.pendingRequests ?? base.pendingRequests ?? []).filter((r) => r.id !== reqId),
      members: [
        ...(prev.members ?? base.members ?? []),
        {
          id: req.userId || `mem_${Date.now()}`,
          name: req.name,
          doodleIdx: req.doodleIdx,
          avatarUrl: req.avatarUrl ?? null,
          campusMeta: req.campusMeta,
          intro: req.intro || undefined,
          preferredTime: req.preferredTime,
          role: 'member',
          verifiedLabel: '在学メール認証済',
          attributeSummary: req.attributeSummary,
          joinedAt: new Date().toISOString().slice(0, 10),
        },
      ],
      extraMessages: [
        ...(prev.extraMessages ?? []),
        {
          id: appEv.id,
          senderName: 'システム',
          senderMeta: '承認完了',
          text: appEv.text,
          time: appEv.time,
          createdAtIso: appEv.createdAtIso,
          msgType: 'system',
          sysKind: 'approve',
          actorName: req.name,
        },
      ],
    }));
  };

  const handleRejectJoinRequest = (room: CampusGroupRoom, reqId: string) => {
    const req = (room.pendingRequests ?? []).find((r) => r.id === reqId);
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    if (isRemote) {
      void (async () => {
        try {
          await updateCampusGroup('reject_request', room.id, {
            request_id: reqId,
            ...(req?.userId ? { target_user_id: req.userId } : {}),
          });
          setRemoteGroups((prev) =>
            prev.map((r) =>
              r.id === room.id
                ? { ...r, pendingRequests: (r.pendingRequests ?? []).filter((item) => item.id !== reqId) }
                : r
            )
          );
          setRefreshKey((k) => k + 1);
        } catch (err) {
          onToast?.(campusGroupError(err));
        }
      })();
      return;
    }
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      pendingRequests: (prev.pendingRequests ?? base.pendingRequests ?? []).filter((r) => r.id !== reqId),
    }));
  };

  const handleArchiveClub = (room: CampusGroupRoom) => {
    if (isGroupAutoArchived(room)) {
      onToast?.('このグループはすでに終了しています');
      return;
    }
    setPendingConfirm({
      title: `「${room.title}」を終了しますか？`,
      message: '終了後は閲覧のみになり、メッセージや日程の作成ができなくなります。',
      confirmLabel: '終了する',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        setManagerRoomId(null);
        setActiveRoomId(null);
        setDetailRoomId(null);
        const isRemoteUuid = Boolean(
          remoteUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(room.id)
        );
        if (isRemoteUuid) {
          setRemoteGroups((prev) => {
            const next = prev.map((g) => (g.id === room.id ? { ...g, archived: true, recruitmentClosed: true } : g));
            saveCachedGroupRooms(readRemoteUserId, uni, next);
            return next;
          });
          void updateCampusGroup('archive', room.id).catch((error) => {
            onToast?.(campusGroupError(error));
          });
        }
        if (localGroups.some((g) => g.id === room.id)) {
          persistLocalOnly(
            localGroups.map((g) => (g.id === room.id ? { ...g, archived: true, recruitmentClosed: true } : g))
          );
        }
        updateClubExtras(room.id, (prev) => ({
          ...prev,
          archivedOverride: true,
          recruitmentClosed: true,
        }));
        onToast?.(`「${room.title}」を終了しました`);
      },
    });
  };

  const handleDeleteClub = (room: CampusGroupRoom) => {
    setPendingConfirm({
      title: `「${room.title}」を完全に削除しますか？`,
      message: 'グループ情報・参加メンバー・日程・トーク履歴がすべて完全に削除され、元に戻せません。',
      confirmLabel: '完全に削除する',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        setManagerRoomId(null);
        setActiveRoomId(null);
        setDetailRoomId(null);
        const isRemoteUuid = Boolean(
          remoteUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(room.id)
        );
        const prevRemote = remoteGroups;
        const prevLocal = localGroups;
        setRemoteGroups((prev) => {
          const next = prev.filter((g) => g.id !== room.id);
          saveCachedGroupRooms(readRemoteUserId, uni, next);
          return next;
        });
        removeCachedGroupRoom(readRemoteUserId, uni, room.id);
        if (localGroups.some((g) => g.id === room.id)) {
          persistLocalOnly(localGroups.filter((g) => g.id !== room.id));
        }
        setClubExtrasMap((prev) => {
          const next = {
            ...prev,
            [room.id]: {
              ...(prev[room.id] ?? {}),
              deletedOverride: true,
              archivedOverride: true,
              recruitmentClosed: true,
            },
          };
          saveClubExtrasMap(uni, next);
          return next;
        });
        if (remoteMessages?.groupId === room.id) {
          setRemoteMessages(null);
        }
        if (isRemoteUuid) {
          void deleteCampusGroup(room.id)
            .then(() => {
              onToast?.(`「${room.title}」を完全に削除しました`);
            })
            .catch((error) => {
              setRemoteGroups(prevRemote);
              if (prevLocal.some((g) => g.id === room.id)) {
                persistLocalOnly(prevLocal);
              }
              setClubExtrasMap((prev) => {
                const next = { ...prev };
                if (next[room.id]) {
                  const rest = { ...next[room.id] };
                  delete rest.deletedOverride;
                  next[room.id] = rest;
                }
                saveClubExtrasMap(uni, next);
                return next;
              });
              onToast?.(campusGroupError(error));
            });
        } else {
          onToast?.(`「${room.title}」を完全に削除しました`);
        }
      },
    });
  };

  const shareGroupInviteLink = async (room: CampusGroupRoom) => {
    const shareUrl = `${resolvePublicAppOrigin()}/?group=${encodeURIComponent(room.id)}`;
    const shareTitle = `「${room.title}」の招待リンク`;
    const shareText = `「${room.title}」に参加しませんか？`;
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
          dialogTitle: '共有先を選択',
        });
        return;
      } catch {
        // Fall through to the Web Share API or clipboard if native sharing fails.
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        return;
      } catch (error) {
        // Canceling the native share sheet is an expected user action.
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        return;
      }
    } catch {
      // Fallback below
    }
    onToast?.(`招待URL: ${shareUrl}`);
  };

  const requestShareGroupInvite = (room: CampusGroupRoom) => void shareGroupInviteLink(room);

  const handleLeaveRoom = async (roomId: string) => {
    const targetRoom = groups.find((g) => g.id === roomId);
    const nick = myName.trim() || targetRoom?.myClubProfile?.nickname || 'あなた';
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(roomId));
    const leaveEv = createSystemChatEvent({
      id: isRemote ? generateClientMessageUuid() : `sys_leave_${Date.now()}`,
      kind: 'leave',
      actorName: nick,
    });
    updateClubExtras(roomId, (prev, base) => ({
      ...prev,
      joinedOverride: false,
      members: (prev.members ?? base.members ?? []).filter((m) => m.name !== nick),
      extraMessages: isRemote
        ? prev.extraMessages
        : [
            ...(prev.extraMessages ?? []),
            {
              id: leaveEv.id,
              senderName: 'システム',
              senderMeta: 'グループチャット',
              text: leaveEv.text,
              time: leaveEv.time,
              createdAtIso: leaveEv.createdAtIso,
              msgType: 'system',
              sysKind: 'leave',
              actorName: nick,
            },
          ],
    }));
    if (isRemote) {
      // Send the system notice BEFORE leaving while membership check still permits `send`
      await sendCampusGroupSystemEvent({
        groupId: roomId,
        messageId: leaveEv.id,
        kind: 'leave',
        actorName: nick,
        text: leaveEv.text,
      }).catch(() => false);
      void performRemoteAction('leave', roomId, undefined, () => {
        setClubExtrasMap((prev) => {
          const entry = prev[roomId];
          if (!entry || entry.joinedOverride === undefined) return prev;
          const nextEntry = { ...entry };
          delete nextEntry.joinedOverride;
          const nextMap = { ...prev, [roomId]: nextEntry };
          if (!practice) saveClubExtrasMap(uni, nextMap);
          return nextMap;
        });
        setActiveRoomId(null);
        setDetailRoomId(null);
      });
      return;
    }
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            joined: false,
            memberNames: g.memberNames.filter((m) => m !== myDisplayTag && !m.startsWith(`${nick}（`)),
          }
        : g
    );
    persistLocalOnly(next);
    setActiveRoomId(null);
    setDetailRoomId(null);
  };

  const getOpenChatReplyPreview = (target?: CampusOpenChatMessage | null): string | undefined => {
    if (!target) return undefined;
    const cleanText = target.text?.trim();
    if (cleanText && cleanText !== 'メディアを送信しました') return cleanText;
    if (target.fileName) return `[ファイル] ${target.fileName}`;
    if (target.mediaType === 'image') return '写真への返信';
    if (target.mediaType === 'video') return '動画への返信';
    if (target.mediaType === 'voice' || target.mediaType === 'audio') return 'ボイスメッセージ';
    if (target.mediaType === 'file') return '添付ファイル';
    return undefined;
  };

  const appendRichOpenChatMessage = (
    room: CampusGroupRoom,
    msgFields: Omit<CampusOpenChatMessage, 'id' | 'senderName' | 'senderMeta' | 'time' | 'createdAtIso' | 'isMe'> & { id?: string }
  ): Promise<boolean> => {
    const sender = myName.trim() || room.myClubProfile?.nickname || 'あなた';
    const nowIso = new Date().toISOString();
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const { id: clientId, ...restMsgFields } = msgFields;
    const msgId = clientId
      ? clientId
      : isRemote
        ? generateClientMessageUuid()
        : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextMessage: CampusOpenChatMessage = {
      id: msgId,
      senderName: sender,
      senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
      time: 'たった今',
      createdAtIso: nowIso,
      isMe: true,
      deliveryStatus: isRemote ? 'sending' : 'sent',
      ...restMsgFields,
    };

    if (isRemote) {
      setRemoteOptimisticMsgs((prev) => ({
        ...prev,
        [room.id]: [...(prev[room.id] ?? []), nextMessage],
      }));
      return sendCampusGroupMessage({
        groupId: room.id,
        messageId: msgId,
        text: restMsgFields.text,
        extra: {
          mediaType: restMsgFields.mediaType,
          mediaUrl: restMsgFields.mediaUrl,
          ...(restMsgFields.mediaUrls ? { mediaUrls: restMsgFields.mediaUrls } : {}),
          mediaWidth: restMsgFields.mediaWidth,
          mediaHeight: restMsgFields.mediaHeight,
          fileName: restMsgFields.fileName,
          fileSize: restMsgFields.fileSize,
          mimeType: restMsgFields.mimeType,
          voiceDurationSec: restMsgFields.voiceDurationSec,
          replyToId: restMsgFields.replyToId,
          replyPreview: restMsgFields.replyPreview,
        },
      }).then((res) => {
        setRemoteOptimisticMsgs((prev) => {
          const list = prev[room.id];
          if (!list) return prev;
          return {
            ...prev,
            [room.id]: list.map((m) =>
              m.id === msgId
                ? { ...m, deliveryStatus: res.ok ? ('sent' as const) : ('failed' as const) }
                : m
            ),
          };
        });
        if (!res.ok && res.error) {
          onToast?.(res.error);
        }
        return res.ok;
      });
    }

    if (remoteGroups.some((rg) => rg.id === room.id)) {
      setRemoteOptimisticMsgs((prev) => ({
        ...prev,
        [room.id]: [...(prev[room.id] ?? []), { ...nextMessage, deliveryStatus: 'sent' as const }],
      }));
      return Promise.resolve(true);
    }

    const next = groups.map((g) =>
      g.id === room.id
        ? {
            ...g,
            joined: true,
            messages: [...g.messages, nextMessage],
          }
        : g
    );
    persistLocalOnly(next);
    return Promise.resolve(true);
  };

  const handleRetryOpenChatMessage = (room: CampusGroupRoom, failedMsg: CampusOpenChatMessage) => {
    if (!remoteUserId || !isRemoteGroupUuid(room.id)) return;
    setRemoteOptimisticMsgs((prev) => {
      const list = prev[room.id] ?? [];
      return {
        ...prev,
        [room.id]: list.map((m) =>
          m.id === failedMsg.id ? { ...m, deliveryStatus: 'sending' as const } : m
        ),
      };
    });
    void sendCampusGroupMessage({
      groupId: room.id,
      messageId: failedMsg.id,
      text: failedMsg.text,
      extra: {
        mediaType: failedMsg.mediaType,
        mediaUrl: failedMsg.mediaUrl,
        ...(failedMsg.mediaUrls ? { mediaUrls: failedMsg.mediaUrls } : {}),
        mediaWidth: failedMsg.mediaWidth,
        mediaHeight: failedMsg.mediaHeight,
        fileName: failedMsg.fileName,
        fileSize: failedMsg.fileSize,
        mimeType: failedMsg.mimeType,
        voiceDurationSec: failedMsg.voiceDurationSec,
        replyToId: failedMsg.replyToId,
        replyPreview: failedMsg.replyPreview,
      },
    }).then((res) => {
      setRemoteOptimisticMsgs((prev) => {
        const list = prev[room.id];
        if (!list) return prev;
        return {
          ...prev,
          [room.id]: list.map((m) =>
            m.id === failedMsg.id
              ? { ...m, deliveryStatus: res.ok ? ('sent' as const) : ('failed' as const) }
              : m
          ),
        };
      });
      if (!res.ok && res.error) onToast?.(res.error);
    });
  };

  const handleSendOpenChat = (clean: string, clearIfUnchanged: () => void) => {
    if (!activeRoom?.joined || isGroupAutoArchived(activeRoom) || !clean) return;
    const safety = detectCommunitySafetyViolation(clean);
    if (!safety.ok && safety.severity === 'block') {
      onToast?.(safety.message || '利用規約に反する表現のため送信できません');
      return;
    }
    const reply = openChatReplyTarget;
    const sender = myName.trim() || activeRoom.myClubProfile?.nickname || 'あなた';
    appendRichOpenChatMessage(activeRoom, {
      text: clean,
      replyToId: reply?.id,
      replyPreview: getOpenChatReplyPreview(reply),
    });
    setOpenChatReplyTarget(null);
    clearIfUnchanged();
    if (!isRemoteGroupUuid(activeRoom.id) && canUseLocalDemoGroups && !practice) {
      const targetRoomId = activeRoom.id;
      const roomMembers = activeRoom.members ?? activeRoom.memberNames.map((n) => ({ name: n.replace(/（.*$/, '').trim(), campusMeta: '在学生' }));
      const recentHistory = activeRoom.messages.slice(-5).map((m) => ({
        from: m.senderName,
        senderName: m.senderName,
        text: m.text,
      }));
      const sim1 = generateQaGroupMemberReply(roomMembers, sender, clean, recentHistory);
      const responder1 = sim1.senderName || 'はるか';
      const readMs = computeReadDelayMs(clean);
      const typingMs = computeTypingDelayMs(sim1.text);
      window.setTimeout(() => {
        setQaTypingGroupPeers((tPrev) => ({ ...tPrev, [targetRoomId]: responder1 }));
        window.setTimeout(() => {
          setQaTypingGroupPeers((tPrev) => {
            const next = { ...tPrev };
            delete next[targetRoomId];
            return next;
          });
          setLocalGroups((prev) => {
            const updated = prev.map((g) =>
              g.id === targetRoomId
                ? {
                    ...g,
                    messages: [
                      ...g.messages,
                      {
                        id: `msg_qa_${Date.now()}`,
                        senderName: responder1,
                        senderMeta: sim1.senderMeta || '在学生',
                        text: sim1.text,
                        time: 'たった今',
                        createdAtIso: new Date().toISOString(),
                      },
                    ],
                  }
                : g
            );
            if (!practice) saveCampusGroups(uni, updated, canUseLocalDemoGroups);
            return updated;
          });

          // ~35% chance a second AI member chimes in after reading responder1
          if (roomMembers.length >= 2 && Math.random() < 0.35) {
            const sim2 = generateQaGroupMemberReply(roomMembers, sender, sim1.text, [
              ...recentHistory,
              { from: responder1, senderName: responder1, text: sim1.text },
            ]);
            const responder2 = sim2.senderName || 'けんた';
            if (responder2 !== responder1) {
              const gap2 = 900 + Math.round(Math.random() * 1100);
              const typeMs2 = computeTypingDelayMs(sim2.text);
              window.setTimeout(() => {
                setQaTypingGroupPeers((tPrev) => ({ ...tPrev, [targetRoomId]: responder2 }));
                window.setTimeout(() => {
                  setQaTypingGroupPeers((tPrev) => {
                    const next = { ...tPrev };
                    delete next[targetRoomId];
                    return next;
                  });
                  setLocalGroups((prev) => {
                    const updated = prev.map((g) =>
                      g.id === targetRoomId
                        ? {
                            ...g,
                            messages: [
                              ...g.messages,
                              {
                                id: `msg_qa2_${Date.now()}`,
                                senderName: responder2,
                                senderMeta: sim2.senderMeta || '在学生',
                                text: sim2.text,
                                time: 'たった今',
                                createdAtIso: new Date().toISOString(),
                              },
                            ],
                          }
                        : g
                    );
                    if (!practice) saveCampusGroups(uni, updated, canUseLocalDemoGroups);
                    return updated;
                  });
                }, typeMs2);
              }, gap2);
            }
          }
        }, typingMs);
      }, readMs);
    }
  };

  const handleSendOpenChatAttachment = (payload: TelegramChatAttachmentPayload): Promise<boolean> => {
    if (!activeRoom?.joined || isGroupAutoArchived(activeRoom)) return Promise.resolve(false);
    const reply = openChatReplyTarget;
    const sendDone = appendRichOpenChatMessage(activeRoom, {
      ...(payload.clientMessageId ? { id: payload.clientMessageId } : {}),
      text: payload.text,
      mediaType: payload.mediaType,
      mediaUrl: payload.mediaUrl,
      ...(payload.mediaUrls ? { mediaUrls: payload.mediaUrls } : {}),
      mediaWidth: payload.mediaWidth,
      mediaHeight: payload.mediaHeight,
      fileName: payload.fileName,
      fileSize: payload.fileSize,
      mimeType: payload.mimeType,
      voiceDurationSec: payload.voiceDurationSec,
      replyToId: reply?.id,
      replyPreview: getOpenChatReplyPreview(reply),
    });
    setOpenChatReplyTarget(null);
    setTgAttachTab(null);
    return sendDone;
  };

  const startOpenChatVoiceRecording = async () => {
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures) return;
    void hapticLight();
    setOpenChatRecording(true);
    setOpenChatRecordSec(0);
    openChatAudioChunksRef.current = [];
    if (openChatRecordTimerRef.current) clearInterval(openChatRecordTimerRef.current);
    openChatRecordTimerRef.current = setInterval(() => {
      setOpenChatRecordSec((s) => s + 1);
    }, 1000);
    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream);
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) openChatAudioChunksRef.current.push(ev.data);
        };
        rec.start();
        openChatMediaRecorderRef.current = rec;
      }
    } catch {
      // Safe timer-only fallback if browser mic permission is unavailable
    }
  };

  const stopOpenChatVoiceRecording = async (send: boolean) => {
    if (openChatRecordTimerRef.current) {
      clearInterval(openChatRecordTimerRef.current);
      openChatRecordTimerRef.current = null;
    }
    const dur = Math.max(1, openChatRecordSec);
    setOpenChatRecording(false);
    setOpenChatRecordSec(0);

    const rec = openChatMediaRecorderRef.current;
    openChatMediaRecorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        rec.onstop = () => resolve();
        rec.stop();
        rec.stream.getTracks().forEach((t) => t.stop());
      });
    }

    if (!send || !activeRoom) return;
    const blob =
      openChatAudioChunksRef.current.length > 0
        ? new Blob(openChatAudioChunksRef.current, { type: 'audio/webm' })
        : null;
    let mediaUrl: string | undefined;
    if (blob) {
      const up = await uploadChatMediaFile({
        threadId: `group_${activeRoom.id}`,
        userId: remoteUserId,
        file: blob,
        fileName: `voice_${Date.now()}.webm`,
        mimeType: 'audio/webm',
      });
      if (!up.ok || !up.path) {
        onToast?.(up.error ?? '音声アップロードに失敗しました');
        return;
      }
      mediaUrl = up.path;
    }
    handleSendOpenChatAttachment({
      text: `ボイスメッセージ (${dur}秒)`,
      mediaType: 'voice',
      mediaUrl,
      voiceDurationSec: dur,
    });
  };

  const openOpenChatMediaBubble = async (msg: CampusOpenChatMessage, initialIndex = 0) => {
    void hapticLight();
    const refs =
      msg.mediaUrls && msg.mediaUrls.length >= 2
        ? msg.mediaUrls
        : msg.mediaUrl
          ? [msg.mediaUrl]
          : [];
    if (refs.length === 0) return;
    const items: ChatLightboxItem[] = await Promise.all(
      refs.map(async (ref, idx) => {
        const cached = resolveChatMediaDisplayUrl(ref, resolvedOpenChatMediaMap);
        const url = cached || (await getChatMediaSignedUrl(ref, { userId: remoteUserId }));
        return {
          url,
          fileName: refs.length > 1 ? `${msg.fileName || '写真'} (${idx + 1}/${refs.length})` : msg.fileName,
          senderName: msg.senderName,
          timestampLabel: msg.createdAtIso || msg.time,
        };
      })
    );
    setOpenChatViewerMedia({
      items,
      initialIndex: Math.max(0, Math.min(items.length - 1, initialIndex)),
    });
  };

  const toggleOpenChatVoicePlay = async (msg: CampusOpenChatMessage) => {
    if (openChatPlayingVoiceId === msg.id) {
      openChatAudioElRef.current?.pause();
      setOpenChatPlayingVoiceId(null);
      return;
    }
    openChatAudioElRef.current?.pause();
    setOpenChatPlayingVoiceId(msg.id);
    if (msg.mediaUrl) {
      const url = await getChatMediaSignedUrl(msg.mediaUrl);
      const audio = new Audio(url);
      audio.playbackRate = openChatVoiceSpeed;
      audio.onended = () => setOpenChatPlayingVoiceId(null);
      openChatAudioElRef.current = audio;
      void audio.play().catch(() => setOpenChatPlayingVoiceId(null));
    } else {
      window.setTimeout(
        () => setOpenChatPlayingVoiceId((cur) => (cur === msg.id ? null : cur)),
        (msg.voiceDurationSec ?? 3) * 1000
      );
    }
  };

  const toggleOpenChatReaction = (msgId: string, emoji: string) => {
    if (!activeRoom || !activeRoom.joined) return;
    void hapticLight();
    const target = activeRoom.messages.find((m) => m.id === msgId);
    if (!target) return;
    const prevMine = target.myReaction;
    const baseReactions = { ...(target.reactions ?? {}) };
    if (prevMine) {
      const dec = (baseReactions[prevMine] ?? 1) - 1;
      if (dec <= 0) delete baseReactions[prevMine];
      else baseReactions[prevMine] = dec;
    }
    let nextMine: string | undefined;
    if (prevMine !== emoji) {
      baseReactions[emoji] = (baseReactions[emoji] ?? 0) + 1;
      nextMine = emoji;
    }
    const patchMsg = (m: CampusOpenChatMessage): CampusOpenChatMessage =>
      m.id === msgId ? { ...m, reactions: baseReactions, myReaction: nextMine } : m;

    if (isRemoteGroupUuid(activeRoom.id)) {
      if (remoteUserId && supabase) {
        if (nextMine) {
          void supabase
            .from('message_reactions')
            .upsert({
              user_id: remoteUserId,
              thread_id: activeRoom.id,
              message_id: msgId,
              emoji: nextMine,
              updated_at: new Date().toISOString(),
            })
            .then(({ error }) => {
              if (error) onToast?.('リアクションの保存に失敗しました');
            });
        } else {
          void supabase
            .from('message_reactions')
            .delete()
            .eq('user_id', remoteUserId)
            .eq('thread_id', activeRoom.id)
            .eq('message_id', msgId)
            .then(({ error }) => {
              if (error) onToast?.('リアクションの削除に失敗しました');
            });
        }
      }
      updateClubExtras(activeRoom.id, (prev) => ({
        ...prev,
        extraMessages: (prev.extraMessages ?? []).map(patchMsg),
      }));
      setRemoteMessages((prev) =>
        prev && prev.groupId === activeRoom.id
          ? { ...prev, messages: prev.messages.map(patchMsg) }
          : prev
      );
    } else {
      const next = groups.map((g) =>
        g.id === activeRoom.id ? { ...g, messages: g.messages.map(patchMsg) } : g
      );
      persistLocalOnly(next);
    }
    setOpenChatContextMenuMsgId(null);
  };

  useEffect(() => {
    if (!activeRoom || !activeRoom.joined) return;
    const latestMsg = activeRoom.messages[activeRoom.messages.length - 1];
    onRoomRead?.(activeRoom.id, latestMsg?.createdAtIso || new Date().toISOString());
  }, [activeRoom, onRoomRead]);

  const pinOpenChatMessageAsAnnouncement = (msg: CampusOpenChatMessage) => {
    if (!activeRoom) return;
    if (!isClubManager(activeRoom)) {
      setOpenChatContextMenuMsgId(null);
      onToast?.('お知らせの固定はマネージャーのみ行えます');
      return;
    }
    const cleanNotice = (
      (msg.text && msg.text !== 'メディアを送信しました' ? msg.text : getOpenChatReplyPreview(msg)) ||
      'お知らせ'
    ).slice(0, 200);
    pinnedOpenChatMsgIdsRef.current = {
      ...pinnedOpenChatMsgIdsRef.current,
      [activeRoom.id]: msg.id,
    };
    try {
      window.localStorage.setItem(
        'komanavi_openchat_pin_msg_ids_v1',
        JSON.stringify(pinnedOpenChatMsgIdsRef.current)
      );
    } catch {
      // Ignore storage write errors
    }
    updateClubExtras(activeRoom.id, (prev) => ({
      ...prev,
      pinnedAnnouncement: cleanNotice,
      pinnedMessageId: msg.id,
    }));
    setOpenChatContextMenuMsgId(null);
  };

  const handleNextCreateStep = () => {
    setFormError(null);
    if (!newCoverImageUrl) {
      setFormError('グループの代表画像を設定してください。');
      return;
    }
    const stepOneCheck = validateCampusGroupDraft({
      title: newTitle,
      description: newDesc,
      category: newCat,
      campusSpot: 'キャンパス内',
      scheduleLabel: '随時',
      genderPolicy: 'mixed_3plus',
      maxMembers: 6,
      isUnlimited: false,
    });
    if (!stepOneCheck.ok) {
      setFormError(stepOneCheck.error);
      return;
    }
    setCreateStep(2);
    createScrollElRef.current?.scrollTo({ top: 0 });
  };

  const handleCreateGroup = () => {
    setFormError(null);
    if (!newCoverImageUrl) {
      setFormError('グループの代表画像を設定してください。');
      return;
    }
    const schedule = groupSchedule(newSchedule);
    if (!schedule.label) { setFormError(schedule.error || '活動日時を確認してください。'); return; }
    const parsedMax = Number.parseInt(newMaxMembersInput, 10);
    const effectiveMax = newUnlimited ? 0 : (Number.isFinite(parsedMax) ? parsedMax : 0);
    const check = validateCampusGroupDraft({
      title: newTitle,
      description: newDesc,
      category: newCat,
      campusSpot: newSpot.trim() || 'キャンパス内',
      scheduleLabel: schedule.label,
      genderPolicy: newPolicy,
      maxMembers: effectiveMax,
      isUnlimited: newUnlimited,
    });
    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    if (!practice && !remoteUserId && !canUseLocalDemoGroups) {
      setFormError('グループを作成するには大学アカウントでログインしてください。');
      return;
    }
    const cleanBadgeLabel = (newCircleBadgeLabel.trim() || 'サークル').slice(0, 14);
    const nextCircleBadge: CircleBadgeConfig | null =
      newCircleBadgeEnabled
        ? { label: cleanBadgeLabel, tone: newCircleBadgeTone }
        : null;
    const initialExtras: ClubExtrasData = {
      isPersistentClub: true,
      targetConditionLabel: newTargetCondition.trim() || '全学部 · 1〜4回生歓迎',
      joinApprovalRequired: newApprovalRequired,
      circleBadge: nextCircleBadge,
      establishedLabel: `${new Date().getFullYear()}年${new Date().getMonth() + 1}月 開設`,
    };
    const finishCreate = (groupId: string, skipRemoteExtras = false) => {
      if (!skipRemoteExtras) {
        updateClubExtras(groupId, (prev) => ({
          ...prev,
          joinedOverride: true,
          ...initialExtras,
        }));
      }
      setCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      setNewSpot('');
      setNewSchedule('');
      setNewTargetCondition('');
      setNewMaxMembers(6);
      setNewMaxMembersInput('6');
      setNewUnlimited(false);
      setNewApprovalRequired(false);
      setNewCircleBadgeEnabled(false);
      setNewCircleBadgeLabel('新歓中');
      setNewCircleBadgeTone('neutral');
      setNewCoverImageUrl(GROUP_DEFAULT_COVER);
      setDetailRoomId(groupId);
    };
    if (remoteUserId) {
      const id = crypto.randomUUID();
      const isRemoteHttpCover = /^https?:\/\//i.test(newCoverImageUrl);
      const payload: Record<string, string | number | boolean> = {
        category: newCat,
        title: newTitle.trim(),
        description: newDesc.trim(),
        campus_spot: newSpot.trim() || 'キャンパス内',
        schedule_label: schedule.label,
        gender_policy: newPolicy,
        max_members: effectiveMax,
        is_persistent: Boolean(initialExtras.isPersistentClub),
        isPersistentClub: Boolean(initialExtras.isPersistentClub),
      };
      if (isRemoteHttpCover) {
        payload.cover_image_url = newCoverImageUrl;
      } else if (newCoverImageUrl) {
        initialExtras.coverImageUrlOverride = newCoverImageUrl;
      }
      const createdTitle = newTitle.trim();
      const actorName = myName.trim() || 'あなた';
      const createSysId = generateClientMessageUuid();
      const createSysIso = new Date().toISOString();
      const createSysText = buildChatSystemEventText('create', actorName, createdTitle);
      void performRemoteAction(
        'create',
        id,
        payload,
        () => {
          setRemoteOptimisticMsgs((prev) => ({
            ...prev,
            [id]: [
              {
                id: createSysId,
                senderName: 'システム',
                senderMeta: 'グループチャット',
                text: createSysText,
                time: 'たった今',
                createdAtIso: createSysIso,
                isMe: false,
                msgType: 'system',
                sysKind: 'create',
                actorName,
                deliveryStatus: 'sent',
              },
              ...(prev[id] ?? []),
            ],
          }));
          finishCreate(id, true);
          void sendCampusGroupSystemEvent({
            groupId: id,
            messageId: createSysId,
            kind: 'create',
            actorName,
            detail: createdTitle,
            text: createSysText,
          });
        },
        initialExtras
      );
      return;
    }

    const hostNick = myName.trim() || 'あなた';
    const created: CampusGroupRoom = {
      id: `cg_${Date.now()}`,
      universityName: uni,
      category: newCat,
      title: newTitle.trim(),
      description: newDesc.trim(),
      campusSpot: newSpot.trim() || 'キャンパス内',
      scheduleLabel: schedule.label,
      genderPolicy: newPolicy,
      minMembers: MIN_MIXED_GENDER_GROUP_MEMBERS,
      maxMembers: newUnlimited
        ? 0
        : Math.max(MIN_MIXED_GENDER_GROUP_MEMBERS, newMaxMembers),
      isUnlimited: newUnlimited,
      coverImageUrl: newCoverImageUrl === GROUP_DEFAULT_COVER ? null : newCoverImageUrl,
      memberNames: [myDisplayTag],
      hostName: hostNick,
      hostTrustTemp: 75,
      joined: true,
      autoArchiveHours: 0,
      isPersistentClub: true,
      targetConditionLabel: newTargetCondition.trim() || '全学部 · 1〜4回生歓迎',
      joinApprovalRequired: newApprovalRequired,
      circleBadge: nextCircleBadge,
      isHost: true,
      members: [
        {
          id: `mem_host_${Date.now()}`,
          name: hostNick,
          campusMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim() || '在学生',
          role: 'manager',
          verifiedLabel: '在学メール認証済',
          joinedAt: new Date().toISOString().slice(0, 10),
        },
      ],
      schedules: [],
      boardPosts: [],
      polls: [],
      messages: [
        {
          id: `init_${Date.now()}`,
          senderName: hostNick,
          senderMeta: `マネージャー · ${myFaculty || '在学生'} ${myYear || ''}`.trim(),
          text: `「${newTitle.trim()}」を作成しました。日程や掲示板で集合予定を立てましょう。`,
          time: 'たった今',
          createdAtIso: new Date().toISOString(),
          isMe: true,
        },
      ],
      createdAt: new Date().toISOString(),
    };
    persistLocalOnly([created, ...groups]);
    finishCreate(created.id);
  };

  const isGuestPreview = IS_DEMO_SEED_ENABLED && !practice && !remoteUserId && !canUseLocalDemoGroups;
  const previewGroups = isGuestPreview
    ? rankCampusGroupsForStudent(
        buildDefaultCampusGroups(uni).filter((g) => catFilter === 'すべて' || groupTopic(g.category) === catFilter),
        myFreeSlotLabels,
        myInterestTags
      )
    : [];
  const [reportedGroupIds, setReportedGroupIds] = useState<string[]>([]);
  const baseVisibleGroups = isGuestPreview && rankedGroups.length === 0 ? previewGroups : rankedGroups;
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleGroups = baseVisibleGroups.filter(({ group: room }) => {
    if (room.isBlinded || (room.reportCount ?? 0) >= 3 || reportedGroupIds.includes(room.id)) return false;
    if (quickFilter === 'joined' && !room.joined) return false;
    if (quickFilter === 'open') {
      const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
      const isFull = !unlimited && room.memberNames.length >= room.maxMembers && !room.joined;
      if (isFull || isGroupAutoArchived(room) || room.recruitmentClosed) return false;
    }
    if (!normalizedQuery) return true;
    const hay = `${room.title} ${room.description} ${room.campusSpot} ${room.scheduleLabel} ${room.category} ${room.hostName}`.toLowerCase();
    return hay.includes(normalizedQuery);
  });
  const joinedRooms = groups
    .filter((g) => g.joined)
    .sort((a, b) =>
      Number(pinnedGroupRoomIds.includes(b.id)) - Number(pinnedGroupRoomIds.includes(a.id)) ||
      getThreadLastMessageTimestamp(b, chatNowMs) - getThreadLastMessageTimestamp(a, chatNowMs)
    );
  const lastJoinedRoomsSigRef = useRef('');
  const onJoinedRoomsChangeRef = useRef(onJoinedRoomsChange);
  onJoinedRoomsChangeRef.current = onJoinedRoomsChange;
  useEffect(() => {
    const sig = joinedRooms
      .map((r) => {
        const last = r.messages[r.messages.length - 1];
        return `${r.id}:${r.title}:${r.memberNames.length}:${r.coverImageUrl ?? ''}:${r.messages.length}:${last?.id ?? ''}:${last?.text ?? ''}`;
      })
      .join('|');
    if (sig === lastJoinedRoomsSigRef.current) return;
    lastJoinedRoomsSigRef.current = sig;
    onJoinedRoomsChangeRef.current?.(joinedRooms);
  }, [joinedRooms]);

  return (
    <div ref={rootRef} className="bg-[var(--kn-surface)] min-h-full w-full max-w-full">
      {/* Apple iOS Native Floating Search + Single-Tier Pill Controls */}
      <div
        className={`sticky top-0 z-30 bg-[var(--kn-surface)] transition-transform duration-200 ease-out motion-reduce:transition-none focus-within:translate-y-0 ${
          toolsHidden && !searchOpen ? '-translate-y-full' : ''
        }`}
      >
        {searchOpen && (
          <div className="mx-4 mb-2 relative flex items-center">
            <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] absolute left-3.5 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              name="komanavi-group-search"
              autoComplete="new-password"
              onFocus={(e) => { if (e.currentTarget.value.trim() && cleanSearchInput(e.currentTarget.value) === '') setSearchQuery(''); }}
              onChange={(e) => setSearchQuery(cleanSearchInput(e.target.value))}
              autoFocus
              placeholder="グループ・場所を検索"
              aria-label="グループ・場所を検索"
              className="w-full min-h-[44px] pl-9 pr-10 rounded-2xl bg-[var(--kn-surface)] border border-transparent focus:border-[var(--kn-border-focus)] text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="検索クリア"
                onClick={() => setSearchQuery('')}
                className="absolute right-0 w-[44px] h-[44px] rounded-full text-[var(--kn-text-secondary)] flex items-center justify-center"
              >
                <AppIcon name="close" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="pb-2">
          <div
            {...topicDrag.handlers}
            onClickCapture={(e) => {
              if (topicDrag.didDrag()) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            style={{ WebkitOverflowScrolling: 'touch' }}
            className="kn-topics flex items-center gap-1.5 overflow-x-auto px-4 no-scrollbar touch-pan-x touch-pan-y select-none cursor-grab active:cursor-grabbing"
          >
          {GROUP_FILTERS.map((cat) => {
            const active = catFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                aria-pressed={active}
                className={`px-3 min-h-[32px] kn-control text-[12px] whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                  active
                    ? 'bg-[#191F28] text-white font-bold'
                    : 'bg-[var(--kn-surface)] border-0 font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {cat}
              </button>
            );
          })}
          </div>
        </div>
      </div>

      {/* Status & Error Banners */}
      {actionError && !activeRoom && <p role="alert" className="px-4 pt-2.5 text-xs text-[var(--kn-status-danger)]">{actionError}</p>}
      {groupError ? (
        <div role="status" className="mx-3.5 mt-3.5 px-4 py-3 kn-section-card flex items-center justify-between gap-2 text-xs text-[var(--kn-text-secondary)]">
          <p>{groupError}</p>
          <button type="button" onClick={() => setRefreshKey((key) => key + 1)} className="font-bold text-[var(--kn-text-primary)] underline shrink-0">再試行</button>
        </div>
      ) : null}

      <div key={catFilter} className={groupCatAnimClass}>
      {/* Joined Group Chats Quick Access Strip */}
      {joinedRooms.length > 0 && catFilter === 'すべて' && !normalizedQuery && quickFilter === 'all' && (
        <div className="mx-3.5 mt-3.5 px-3.5 sm:px-4 py-3 kn-section-card space-y-2.5 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">参加中のグループ</span>
              <span className="font-num text-[12px] font-bold text-brand">{joinedRooms.length}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                void hapticLight();
                setQuickFilter('joined');
              }}
              className="text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
            >
              すべて見る
            </button>
          </div>
          <div
            {...joinedDrag.handlers}
            className="flex items-center gap-2 overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing"
          >
            {joinedRooms.map((room) => (
              <button
                key={`joined-${room.id}`}
                type="button"
                onClick={() => {
                  void hapticLight();
                  openRoomChat(room);
                }}
                className="pl-1.5 pr-3 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:scale-[0.98] flex items-center gap-2 shrink-0 max-w-[290px] transition-colors smooth-tap"
              >
                <GroupAvatarTile
                  memberNames={room.memberNames}
                  members={room.members}
                  category={room.category}
                  coverImageUrl={room.coverImageUrl}
                  myName={myName}
                  myDoodleIdx={myDoodleIdx}
                  myAvatarUrl={myAvatarUrl}
                  compact
                  showBadge={false}
                />
                <span className="text-[12px] font-semibold text-[var(--kn-text-primary)] truncate">{room.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mx-4 mt-3">
        <div className="pb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="kn-h2 truncate">
              {catFilter === 'すべて' ? 'グループ一覧' : catFilter}
            </h2>
            <span className="shrink-0 font-num text-[12px] font-bold text-[var(--kn-text-secondary)]">
              {visibleGroups.length}
            </span>
          </div>
          <div className="relative shrink-0 -my-[6px] flex items-center text-[var(--kn-text-secondary)]">
            <select
              aria-label="グループ表示フィルター"
              value={quickFilter}
              onChange={(event) => setQuickFilter(event.target.value as typeof quickFilter)}
              className="min-h-[44px] appearance-none bg-transparent border-0 pl-2 pr-5 text-[12px] font-semibold text-right [text-align-last:right] cursor-pointer"
            >
              <option value="all">おすすめ</option>
              <option value="open">募集中のみ</option>
              <option value="joined">参加中{joinedRooms.length > 0 ? ` ${joinedRooms.length}` : ''}</option>
            </select>
            <AppIcon name="chevronDown" className="absolute right-0 w-[16px] h-[16px] pointer-events-none" />
          </div>
        </div>
        {isGuestPreview && (
          <p className="pb-2 text-[11px] text-[var(--kn-text-secondary)]">ログイン後に参加可</p>
        )}

        {remoteUserId && !loaded ? (
          showGroupsSkeleton ? <SkeletonLoader variant="groups" /> : null
        ) : visibleGroups.length === 0 ? (
          <div className="kn-section-card px-6 py-12 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-2xl bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-muted)]">
              <AppIcon name="users" className="w-5 h-5" />
            </div>
            <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">{!normalizedQuery && quickFilter === 'all' && catFilter === 'すべて' ? 'まだグループがありません' : '一致するグループがありません'}</div>
            {(normalizedQuery || quickFilter !== 'all' || catFilter !== 'すべて') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setQuickFilter('all');
                  setCatFilter('すべて');
                }}
                className="mt-1 py-1 text-[12px] font-bold text-[var(--kn-text-primary)] underline smooth-tap"
              >
                フィルターをリセット
              </button>
            )}
          </div>
        ) : (
          <div className="kn-recruit-list">
            {visibleGroups.map(({ group: room, matchedTags }) => {
              const isPreviewRow = isGuestPreview && rankedGroups.length === 0;
              const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
              const isFull = !unlimited && room.memberNames.length >= room.maxMembers && !room.joined;
              const archived = isGroupAutoArchived(room);
              const openScheduleCount = (room.schedules ?? []).filter((s) => s.status === 'open').length;
              const descriptionText =
                room.description?.trim() ||
                room.aiSummaryHeadline?.trim() ||
                room.scheduleLabel ||
                '';
              return (
                <article
                  key={room.id}
                  onClick={() => {
                    if (window.getSelection()?.toString()) return;
                    void hapticLight();
                    if (isPreviewRow) {
                      onToast?.('大学アカウントにログインするとグループに参加できます');
                      return;
                    }
                    handleJoinAndOpen(room);
                  }}
                  className="bg-[var(--kn-surface)] py-4 hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-hover)] transition-colors cursor-pointer flex items-start gap-2.5 kn-press komanavi-list-item"
                >
                  <GroupAvatarTile
                    memberNames={room.memberNames}
                    members={room.members}
                    category={room.category}
                    coverImageUrl={room.coverImageUrl}
                    myName={myName}
                    myDoodleIdx={myDoodleIdx}
                    myAvatarUrl={myAvatarUrl}
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <h3 className="min-w-0 text-[14px] font-bold tracking-[-0.015em] text-ink-primary leading-snug">
                        <button type="button" className="max-w-full text-left line-clamp-2 [overflow-wrap:anywhere] focus-visible:outline-[var(--kn-border-focus)]">
                          {room.title}
                        </button>
                      </h3>
                      <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                        {room.joined && !mutedGroupRoomIds.includes(room.id) && (unreadGroupIds instanceof Set ? unreadGroupIds.has(room.id) : Array.isArray(unreadGroupIds) && unreadGroupIds.includes(room.id)) && (
                          <span className="w-[7px] h-[7px] rounded-full bg-[var(--kn-brand)] shrink-0" aria-label="未読" />
                        )}
                        <span className="font-num text-[11px] font-medium text-[var(--kn-text-secondary)]">
                          {formatLastConversationLabel(room, chatNowMs)}
                        </span>
                      </div>
                    </div>

                    {descriptionText && (
                      <p className="text-[13px] text-ink-secondary leading-[1.45] line-clamp-1 [overflow-wrap:anywhere]">
                        {descriptionText}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1 flex-wrap">
                        {room.recruitmentClosed ? (
                          <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">募集停止 ·</span>
                        ) : room.joined ? (
                          <span className="text-[12px] font-semibold text-[var(--kn-status-danger)]">参加中 ·</span>
                        ) : archived ? (
                          <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">募集終了 ·</span>
                        ) : isFull ? (
                          <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">満員 ·</span>
                        ) : (
                          <span className="text-[12px] font-semibold text-[var(--kn-brand)]">募集中 ·</span>
                        )}
                        {room.circleBadge?.label && (
                          <span className={`${getCircleBadgeClass(room.circleBadge.tone)} px-2 py-0.5 kn-tag shrink-0 whitespace-nowrap`}>
                            {room.circleBadge.label}
                          </span>
                        )}
                        <span className="font-num text-[12px] font-medium text-[var(--kn-text-secondary)] [overflow-wrap:anywhere] min-w-0">
                          {room.campusSpot} · <span className="whitespace-nowrap">{(() => {
                            const count = Math.max(room.memberNames.length, room.members?.length ?? 0, room.joined ? 1 : 0);
                            return unlimited ? `${count}名` : `${count}/${room.maxMembers}名`;
                          })()}</span>
                          {openScheduleCount > 0 ? ` · 予定${openScheduleCount}` : ''}
                        </span>
                        {matchedTags.length > 0 && (
                          <span className="text-[11px] font-semibold text-brand [overflow-wrap:anywhere]">
                            #{matchedTags[0]}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {room.joined && !isPreviewRow && !archived ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void hapticLight();
                              openRoomChat(room);
                            }}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-full hover:opacity-85 transition-opacity smooth-tap"
                          >
                            <span className="crayon-green-badge px-3 py-1 kn-tag">トーク</span>
                          </button>
                        ) : (
                          canShare && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                requestShareGroupInvite(room);
                              }}
                              aria-label="招待共有"
                              className="w-[44px] h-[44px] -mr-2 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap"
                            >
                              <AppIcon name="share" className="w-[30px] h-[30px] p-1 rounded-full bg-surface-subtle" />
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <ParticipantAvatarStrip
                        memberNames={room.memberNames}
                        members={room.members}
                        myName={myName}
                        myDoodleIdx={myDoodleIdx}
                        myAvatarUrl={myAvatarUrl}
                      />
                      <span className="text-[11px] text-[var(--kn-text-muted)] text-right ml-auto leading-[1.35] [overflow-wrap:anywhere] min-w-0">{room.scheduleLabel}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
      </div>

      {/* Create Group Modal (Strict 3+ rule for mixed-gender) */}
      {createOpen && (
        <ModalPortal>
          <div ref={createSheet.overlayRef} className="fixed inset-0 z-[100] bg-[var(--kn-surface)]">
            <div
              ref={createSheet.sheetRef}
              data-editor="group"
              {...createSheet.bodyHandlers}
              className="absolute inset-0 flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden rounded-none bg-[var(--kn-surface)] pb-[var(--sab)]"
            >
              <div
                ref={createSheet.headerDragZoneRef}
                {...createSheet.headerHandlers}
                className="px-5 pt-[calc(var(--sat)+10px)] pb-4 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 select-none"
              >
                <div className="kn-compose-head">
                  <button
                    type="button"
                    aria-label={createStep === 2 ? '基本情報に戻る' : 'グループ作成を閉じる'}
                    onClick={() => {
                      setFormError(null);
                      if (createStep === 2) {
                        setCreateStep(1);
                        createScrollElRef.current?.scrollTo({ top: 0 });
                      } else {
                        setCreateOpen(false);
                      }
                    }}
                  >
                    <AppIcon name="chevronLeft" className="w-6 h-6" />
                  </button>
                  <h3>グループ募集</h3>
                  <span className="justify-self-end font-num text-[12px] font-bold text-[var(--kn-text-muted)]">
                    {createStep}/2
                  </span>
                </div>
              </div>
              <div
                ref={(node) => {
                  createScrollElRef.current = node;
                  createSheet.scrollRef(node);
                }}
                className="kn-group-form flex-1 min-h-0 overflow-y-auto no-scrollbar"
              >
                {createStep === 1 ? (
                  <>
                    <div className="flex items-center gap-4">
                      <label className="relative shrink-0 cursor-pointer">
                        <GroupAvatarTile
                          memberNames={[myDisplayTag]} category={newCat} coverImageUrl={newCoverImageUrl}
                          myName={myName} myDoodleIdx={myDoodleIdx} myAvatarUrl={myAvatarUrl}
                          sizeClass="w-16 h-16 rounded-[18px] bg-[var(--kn-surface-subtle)]"
                        />
                        <span className="kn-cover-camera"><AppIcon name="camera" className="w-4 h-4" /></span>
                        <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} aria-label="グループの写真を選ぶ" disabled={coverUploading}
                          onChange={(e) => handleSelectCreateCover(e)} className="sr-only" />
                      </label>
                      <div className="min-w-0 flex-1">
                        <input type="text" maxLength={48} value={newTitle} aria-label="グループ名" placeholder="グループ名"
                          onChange={e => { setNewTitle(e.target.value); setFormError(null); }}
                          className="w-full text-[18px] font-bold bg-transparent outline-none" />
                      </div>
                    </div>
                    <div className="mt-4">
                      <div className="text-[12px] font-bold text-[var(--kn-text-secondary)] mb-2">
                        カテゴリーを選択 <span className="text-[var(--kn-brand)]">必須</span>
                      </div>
                      <div role="radiogroup" aria-label="グループカテゴリー" className="flex flex-wrap gap-1.5">
                        {GROUP_TOPICS.map((category) => {
                          const active = newCat === category;
                          return (
                            <button
                              key={category}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => setNewCat(category as CampusGroupCategory)}
                              className={`px-3.5 py-2 rounded-full text-[13px] font-bold transition-colors smooth-tap ${
                                active
                                  ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shadow-sm'
                                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              {category}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <textarea rows={4} maxLength={500} value={newDesc} aria-label="グループの紹介" placeholder="活動内容や募集したいメンバーについて"
                      onChange={e => { setNewDesc(e.target.value); setFormError(null); }}
                      className="w-full mt-5 resize-none bg-transparent outline-none" />
                    <div className="kn-count">{newDesc.length}/500</div>
                  </>
                ) : (
                  <>
                    <section className="kn-group-section !mt-0 !border-t-0 [&>h4]:!pt-0">
                      <h4>活動</h4>
                      <GroupScheduleField value={newSchedule} onChange={value => { setNewSchedule(value); setFormError(null); }} />
                      <label className="kn-form-row">場所<input type="text" maxLength={40} placeholder="キャンパス内" value={newSpot} onChange={e => setNewSpot(e.target.value)} /></label>
                    </section>
                    <section className="kn-group-section">
                      <h4>参加条件</h4>
                    <div className="divide-y divide-[var(--kn-border-subtle)] overflow-hidden shrink-0">
                      <div className="py-3 flex items-center gap-3">
                        <span className="text-[14px] font-normal text-[var(--kn-text-primary)] shrink-0">参加対象</span>
                        <input
                          type="text"
                          aria-label="参加対象" maxLength={40}
                          value={newTargetCondition}
                          onChange={(e) => setNewTargetCondition(e.target.value)}
                          placeholder="全学部・全学年"
                          className="flex-1 bg-transparent text-[14px] font-normal text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] text-right outline-none"
                        />
                      </div>

                      <div className="py-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[14px] font-normal text-[var(--kn-text-primary)]">定員なし</div>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={newUnlimited}
                            aria-label="定員を無制限にする"
                            onClick={() => setNewUnlimited((v) => !v)}
                            className={`w-[46px] h-7 rounded-full p-0.5 transition-colors flex items-center ${
                              newUnlimited ? 'bg-[var(--kn-status-success)] justify-end' : 'bg-[var(--kn-border-strong)] justify-start'
                            }`}
                          >
                            <span className="w-6 h-6 rounded-full bg-white shadow-[var(--kn-shadow-xs)]" />
                          </button>
                        </div>
                        {!newUnlimited && (
                          <div className="flex items-center gap-1.5 pt-0.5">
                            <div className="flex items-center gap-1 flex-1 flex-wrap">
                              {[3, 5, 10, 20].map((cap) => (
                                <button
                                  key={cap}
                                  type="button"
                                  onClick={() => {
                                    setNewMaxMembers(cap);
                                    setNewMaxMembersInput(String(cap));
                                  }}
                                  className={`px-3 py-2 rounded-[12px] font-num text-[12px] font-medium transition ${
                                    newMaxMembers === cap && newMaxMembersInput === String(cap)
                                      ? 'bg-[var(--brand-soft)] text-[var(--kn-text-primary)]'
                                      : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)]'
                                  }`}
                                >
                                  {cap}名
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-1 shrink-0 bg-[var(--kn-surface)] kn-control px-2.5 py-1 border border-[var(--kn-border-subtle)]">
                              <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                maxLength={4}
                                value={newMaxMembersInput}
                                onChange={(e) => {
                                  const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
                                  setNewMaxMembersInput(digits);
                                  if (digits) {
                                    setNewMaxMembers(Number.parseInt(digits, 10));
                                  }
                                }}
                                onBlur={() => {
                                  const parsed = Number.parseInt(newMaxMembersInput, 10);
                                  const clamped = Math.min(
                                    999,
                                    Math.max(
                                      MIN_MIXED_GENDER_GROUP_MEMBERS,
                                      Number.isFinite(parsed) ? parsed : MIN_MIXED_GENDER_GROUP_MEMBERS
                                    )
                                  );
                                  setNewMaxMembers(clamped);
                                  setNewMaxMembersInput(String(clamped));
                                }}
                                aria-label="募集人数を直接入力"
                                className="w-12 bg-transparent font-num text-[12px] font-bold text-[var(--kn-text-primary)] text-center outline-none"
                              />
                              <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">名</span>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="py-3 flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[14px] font-normal text-[var(--kn-text-primary)]">参加承認制</div>
                          <div className="text-[11px] text-[var(--kn-text-secondary)]">
                            {newApprovalRequired ? 'マネージャー承認後に入室できます' : '誰でもすぐ参加できます'}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={newApprovalRequired}
                          aria-label="参加承認制を切り替え"
                          onClick={() => setNewApprovalRequired((v) => !v)}
                          className={`w-[46px] h-7 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                            newApprovalRequired ? 'bg-[var(--kn-status-success)] justify-end' : 'bg-[var(--kn-border-strong)] justify-start'
                          }`}
                        >
                          <span className="w-6 h-6 rounded-full bg-white shadow-[var(--kn-shadow-xs)]" />
                        </button>
                      </div>
                    </div>

                    <div className="shrink-0">
                      <CircleBadgePicker
                        enabled={newCircleBadgeEnabled}
                        onToggleEnabled={setNewCircleBadgeEnabled}
                        label={newCircleBadgeLabel}
                        onChangeLabel={setNewCircleBadgeLabel}
                        tone={newCircleBadgeTone}
                        onChangeTone={setNewCircleBadgeTone}
                      />
                    </div>
                    </section>
                  </>
                )}
              </div>
              <div className="shrink-0 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] px-5 pt-3 pb-[max(14px,var(--sab))] space-y-2">
                {formError && <p role="alert" className="text-[13px] text-[var(--kn-status-danger)]">{formError}</p>}
                {createStep === 1 ? (
                  <button
                    type="button"
                    disabled={coverUploading}
                    onClick={handleNextCreateStep}
                    className="w-full h-12 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-45 transition-colors smooth-tap"
                  >
                    {coverUploading ? '準備中…' : '次へ'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving || coverUploading}
                    onClick={handleCreateGroup}
                    className="w-full h-12 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-45 transition-colors smooth-tap"
                  >
                    {saving ? '作成中…' : coverUploading ? '準備中…' : '作成する'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Karrot-Style Persistent Club Group Chat Modal */}
      {activeRoom && activeRoom.joined && (
        <ModalPortal>
          <div
            data-no-chapter-swipe="strict"
            onTouchStart={(e) => {
              if (chatDrawerOpen || chatToolModal || e.touches.length !== 1 ||
                  (e.target as Element).closest('input, textarea, select, [data-no-chat-drawer-swipe]')) return;
              const t = e.touches[0];
              if (!t) return;
              chatSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
            }}
            onTouchMove={(e) => {
              const sw = chatSwipeRef.current;
              if (!sw.active || chatDrawerOpen || chatToolModal) return;
              const t = e.touches[0];
              if (!t) return;
              const dx = t.clientX - sw.x;
              const dy = t.clientY - sw.y;
              if (!sw.dragging) {
                if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
                if (dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                  sw.dragging = true;
                  sw.t0 = Date.now();
                } else {
                  sw.active = false;
                  return;
                }
              }
              sw.dx = Math.min(0, dx);
              const aside = chatDrawerAsideRef.current;
              const backdrop = chatDrawerBackdropRef.current;
              if (aside) {
                const w = aside.offsetWidth || 300;
                const pct = Math.max(0, Math.min(100, 100 + (sw.dx / w) * 100));
                aside.parentElement?.classList.add('kn-dragging-drawer');
          aside.style.transition = 'none';
                aside.style.transform = `translate3d(${pct}%, 0, 0)`;
              }
              if (backdrop) {
                const w = chatDrawerAsideRef.current?.offsetWidth || 300;
                backdrop.style.transition = 'none';
                backdrop.style.opacity = String(Math.min(1, Math.abs(sw.dx) / w));
              }
            }}
            onTouchEnd={(e) => {
              const sw = chatSwipeRef.current;
              if (!sw.active) return;
              const wasDragging = sw.dragging;
              sw.active = false;
              sw.dragging = false;
              const t = e.changedTouches[0];
              const dx = t ? t.clientX - sw.x : sw.dx;
              const dy = t ? t.clientY - sw.y : 0;
              const velocity = Math.abs(dx) / Math.max(1, Date.now() - sw.t0);
              const fastFlick = dx < -24 && velocity >= 0.32;
              const aside = chatDrawerAsideRef.current;
              const backdrop = chatDrawerBackdropRef.current;
              if (aside) {
                aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                aside.parentElement?.classList.remove('kn-dragging-drawer');
          aside.style.transform = chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
              }
              if (backdrop) {
                backdrop.style.transition = '';
                backdrop.style.opacity = '';
              }
              if ((wasDragging && (dx < -44 || fastFlick)) || (!wasDragging && dx < -44 && Math.abs(dx) > Math.abs(dy) * 1.2)) {
                setChatDrawerOpen(true);
              }
            }}
            onTouchCancel={() => {
              chatSwipeRef.current.active = false;
              chatSwipeRef.current.dragging = false;
              if (chatDrawerAsideRef.current) {
                chatDrawerAsideRef.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                chatDrawerAsideRef.current.parentElement?.classList.remove('kn-dragging-drawer');
      chatDrawerAsideRef.current.style.transform = chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
              }
              if (chatDrawerBackdropRef.current) {
                chatDrawerBackdropRef.current.style.transition = '';
                chatDrawerBackdropRef.current.style.opacity = '';
              }
            }}
            data-paper={activeRoomWallpaper?.startsWith('data:') ? 'photo' : activeRoomWallpaper || 'grid'}
            style={
              activeRoomWallpaper?.startsWith('data:image/')
                ? {
                    backgroundImage: `linear-gradient(rgba(255,255,255,0.22), rgba(255,255,255,0.22)), url(${activeRoomWallpaper})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }
                : undefined
            }
            className={`absolute inset-0 z-50 flex flex-col anim-slide overflow-hidden kn-chat-grid-bg ${
              activeRoomWallpaper?.startsWith('data:image/') ? 'bg-[#FFFFFF]' : ''
            }`}
          >
            {/* Header with Clean Club Info + Search + Menu Drawer — White Top Bar */}
            <div className="px-2.5 sm:px-4 py-2.5 sm:py-3 bg-[var(--kn-surface)] border-b border-black/[0.06] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 w-full max-w-full">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  aria-label="一覧に戻る"
                  onClick={() => {
                    setActiveRoomId(null);
                    setChatDrawerOpen(false);
                    setChatSearchOpen(false);
                    setChatSearchQuery('');
                    setChatToolModal(null);
                  }}
                  className="w-8 h-8 rounded-full text-ink-primary hover:bg-surface-subtle flex items-center justify-center shrink-0 smooth-tap"
                >
                  <AppIcon name="chevronLeft" className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDetailRoomId(activeRoom.id)}
                  className="flex items-center gap-2 sm:gap-2.5 flex-1 min-w-0 text-left smooth-tap"
                >
                  <GroupAvatarTile
                    memberNames={activeRoom.memberNames}
                    members={activeRoom.members}
                    category={activeRoom.category}
                    coverImageUrl={activeRoom.coverImageUrl}
                    myName={myName}
                    myDoodleIdx={myDoodleIdx}
                    myAvatarUrl={myAvatarUrl}
                    compact
                    showBadge={false}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1.5 min-w-0">
                      <span className="text-[14px] sm:text-[15px] font-bold text-ink-primary leading-[1.3] line-clamp-2 break-words [overflow-wrap:anywhere] [word-break:normal] min-w-0">
                        {activeRoom.title}
                      </span>
                      <span className="font-num text-[11px] sm:text-[12px] font-semibold text-brand shrink-0 pt-0.5">
                        {(() => {
                          const count = Math.max(activeRoom.memberNames.length, activeRoom.members?.length ?? 0, activeRoom.joined ? 1 : 0);
                          return activeRoom.isUnlimited || activeRoom.maxMembers === 0
                            ? `${count}`
                            : `${count}/${activeRoom.maxMembers}`;
                        })()}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-muted)] leading-[1.35] line-clamp-1 break-words [overflow-wrap:anywhere] [word-break:normal] mt-0.5">
                      {activeRoom.campusSpot || activeRoom.category}
                    </div>
                  </div>
                </button>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label="トーク内検索"
                  onClick={() => {
                    setChatSearchOpen((v) => !v);
                    if (chatSearchOpen) setChatSearchQuery('');
                  }}
                  className={`w-8 h-8 rounded-full flex items-center justify-center smooth-tap transition ${
                    chatSearchOpen
                      ? 'bg-[#191F28] text-[#FFFFFF]'
                      : 'text-ink-secondary hover:bg-surface-subtle'
                  }`}
                >
                  <AppIcon name="search" className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="グループメニュー"
                  onClick={() => setChatDrawerOpen(true)}
                  className="relative w-8 h-8 rounded-full text-ink-secondary hover:bg-surface-subtle flex items-center justify-center smooth-tap"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="w-4.5 h-4.5">
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                  {isClubManager(activeRoom) && (activeRoom.pendingRequests?.length ?? 0) > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#F04452]" />
                  )}
                </button>
              </div>
            </div>

            {/* Inline Chat Message Search Bar */}
            {chatSearchOpen && (
              <div className="px-4 py-2 border-b border-line-subtle bg-[var(--kn-surface)] flex items-center gap-2 shrink-0 anim-fade">
                <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
                <input
                  type="text"
                  autoFocus
                  name="komanavi-chat-search"
                  autoComplete="off"
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder="トーク内のメッセージを検索..."
                  className="flex-1 bg-transparent text-[12px] text-ink-primary placeholder:text-[#8B95A1] outline-none"
                />
                {chatSearchQuery && (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="font-num text-[11px] font-semibold text-[var(--kn-text-muted)] tabular-nums">
                      {openChatSearchMatchIds.length > 0
                        ? `${openChatSearchIdx + 1}/${openChatSearchMatchIds.length}`
                        : '0件'}
                    </span>
                    {openChatSearchMatchIds.length > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label="前の検索結果"
                          onClick={() => jumpOpenChatSearchMatch(-1)}
                          className="w-6 h-6 rounded-full bg-surface-subtle text-ink-primary text-[11px] font-bold flex items-center justify-center"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label="次の検索結果"
                          onClick={() => jumpOpenChatSearchMatch(1)}
                          className="w-6 h-6 rounded-full bg-surface-subtle text-ink-primary text-[11px] font-bold flex items-center justify-center"
                        >
                          ↓
                        </button>
                      </>
                    )}
                  </div>
                )}
                {chatSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setChatSearchQuery('')}
                    className="text-[11px] font-bold text-[var(--kn-text-muted)]"
                  >
                    クリア
                  </button>
                )}
              </div>
            )}

            {/* Top Action Strip: 日程 · 投票 · お知らせ — Crisp White Badges over Continuous Canvas */}
            <div className="px-4 py-2 border-b border-black/[0.05] space-y-2 shrink-0">
              {activeRoom.pinnedAnnouncement && (
                <button
                  type="button"
                  onClick={() => {
                    const storedPinId = activeRoom.pinnedMessageId ?? pinnedOpenChatMsgIdsRef.current[activeRoom.id];
                    let targetMsgId: string | null =
                      storedPinId && activeRoomSortedMessages.some((m) => m.id === storedPinId)
                        ? storedPinId
                        : null;
                    if (!targetMsgId) {
                      const normalizedNotice = (activeRoom.pinnedAnnouncement ?? '').replace(/\s+/g, ' ').trim();
                      for (let i = activeRoomSortedMessages.length - 1; i >= 0; i -= 1) {
                        const candidate = activeRoomSortedMessages[i];
                        const candidateText = (
                          (candidate.text && candidate.text !== 'メディアを送信しました'
                            ? candidate.text
                            : getOpenChatReplyPreview(candidate)) || ''
                        )
                          .replace(/\s+/g, ' ')
                          .trim()
                          .slice(0, 200);
                        if (
                          candidateText &&
                          (candidateText === normalizedNotice || candidateText.startsWith(normalizedNotice))
                        ) {
                          targetMsgId = candidate.id;
                          break;
                        }
                      }
                    }
                    if (targetMsgId && scrollToOpenChatMessage(targetMsgId, activeRoomSortedMessages, false)) {
                      return;
                    }
                    if (isClubManager(activeRoom)) {
                      setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                      setChatToolModal('notice');
                    } else {
                      setDetailRoomId(activeRoom.id);
                    }
                  }}
                  className="w-full px-3.5 py-2 rounded-[12px] bg-[#FFFFFF] hover:bg-[#F9FAFB] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] flex items-start gap-2 text-left transition smooth-tap"
                >
                  <AppIcon name="bell" className="w-3.5 h-3.5 text-ink-primary shrink-0 mt-0.5" />
                  <span className="text-[12px] font-semibold text-ink-primary leading-[1.35] break-words [overflow-wrap:anywhere] [word-break:normal] flex-1 min-w-0">
                    {activeRoom.pinnedAnnouncement}
                  </span>
                  <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[#8B95A1] shrink-0 mt-0.5" />
                </button>
              )}

              <div
                {...chatToolDrag.handlers}
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing pt-0.5"
              >
                <button
                  type="button"
                  disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)}
                  onClick={() => {
                    setToolSchTitle('');
                    setToolSchLoc('');
                    setChatToolModal('schedule');
                  }}
                  className="px-3.5 py-1.5 kn-control bg-[#FFFFFF] hover:bg-[#F9FAFB] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] text-[11px] font-semibold text-ink-primary shrink-0 inline-flex items-center gap-1.5 disabled:opacity-40 transition smooth-tap"
                >
                  <AppIcon name="calendar" className="w-3.5 h-3.5 text-ink-primary" />
                  <span>日程</span>
                </button>
                <button
                  type="button"
                  disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)}
                  onClick={() => {
                    setToolPollQ('');
                    setToolPollOpts(['', '', '']);
                    setChatToolModal('poll');
                  }}
                  className="px-3.5 py-1.5 kn-control bg-[#FFFFFF] hover:bg-[#F9FAFB] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] text-[11px] font-semibold text-ink-primary shrink-0 inline-flex items-center gap-1.5 disabled:opacity-40 transition smooth-tap"
                >
                  <AppIcon name="clipboard" className="w-3.5 h-3.5 text-ink-primary" />
                  <span>投票</span>
                </button>
                {isClubManager(activeRoom) && (
                  <button
                    type="button"
                    onClick={() => {
                      setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                      setChatToolModal('notice');
                    }}
                    className="px-3.5 py-1.5 kn-control bg-[#FFFFFF] hover:bg-[#F9FAFB] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] text-[11px] font-semibold text-ink-primary shrink-0 inline-flex items-center gap-1.5 transition smooth-tap"
                  >
                    <AppIcon name="bell" className="w-3.5 h-3.5 text-ink-primary" />
                    <span>お知らせ</span>
                  </button>
                )}
              </div>
            </div>

            {/* Message Canvas — Transparent over Continuous Background */}
            <div className="relative flex-1 min-h-0 flex flex-col">
              <ChatFloatingDatePill label={floatingDateLabel} visible={floatingDateVisible} />
              <div
                ref={chatScrollRef}
                onTouchStart={() => {
                  openChatProgrammaticScrollUntilRef.current = 0;
                }}
                onWheel={() => {
                  openChatProgrammaticScrollUntilRef.current = 0;
                }}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                  const nearBottom = distanceFromBottom <= 160;
                  if (nearBottom) {
                    openChatProgrammaticScrollUntilRef.current = 0;
                    isOpenChatNearBottomRef.current = true;
                    openChatUserScrolledUpRef.current = false;
                    if (!isOpenChatNearBottom) setIsOpenChatNearBottom(true);
                    if (openChatNewCount !== 0) setOpenChatNewCount(0);
                  } else if (Date.now() >= openChatProgrammaticScrollUntilRef.current) {
                    isOpenChatNearBottomRef.current = false;
                    openChatUserScrolledUpRef.current = true;
                    if (isOpenChatNearBottom) setIsOpenChatNearBottom(false);
                  }
                  handleChatScroll();
                }}
                onTouchMove={handleChatTouchMove}
                onClick={() => setOpenChatContextMenuMsgId(null)}
                className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-1.5 bg-transparent"
              >
              <div className="flex justify-center pb-1">
                <span className="px-3 py-1 kn-tag bg-[#191F28]/[0.05] text-[var(--kn-text-secondary)]">
                  メンバー同士で日程や投票を作成できます
                </span>
              </div>
              {(() => {
                if (activeRoomSortedMessages.length === 0) {
                  return (
                    <div className="py-10 text-center text-[12px] text-[var(--kn-text-muted)]">
                      まだメッセージがありません
                    </div>
                  );
                }

                const pendingUploadMsgIds = new Set(
                  openChatUploadingPhotos
                    .filter((opt) => opt.roomId === activeRoom.id && opt.pendingMessageId)
                    .map((opt) => opt.pendingMessageId!)
                );
                const unblockedChatMessages = activeRoomSortedMessages.filter(
                  (msg) =>
                    (!msg.senderId || (!openChatLocallyBlockedIds.includes(msg.senderId) && !blockedUserSet.has(msg.senderId))) &&
                    !pendingUploadMsgIds.has(msg.id)
                );
                const windowed = sliceProgressiveWindow(unblockedChatMessages, openChatEffectiveLimit, 'reverse');
                const openClusters = computeMessageClusters(
                  windowed.visibleItems.map((m) => ({
                    ...m,
                    from: (
                      m.msgType === 'system' || m.senderName === 'システム' || m.senderName === '安全チェックイン'
                        ? 'system'
                        : m.isMe
                          ? 'me'
                          : 'them'
                    ) as 'me' | 'them' | 'system',
                  })),
                  { refNowMs: chatNowMs }
                );

                return (
                  <>
                    {windowed.hasMore && (
                      <div className="flex justify-center pb-1">
                        <button
                          type="button"
                          onClick={() => {
                            const el = chatScrollRef.current;
                            if (el) {
                              openChatPrependAnchorRef.current = {
                                prevScrollHeight: el.scrollHeight,
                                prevScrollTop: el.scrollTop,
                              };
                            }
                            setOpenChatVisibleLimit((prev) => prev + 40);
                          }}
                          className="px-3.5 py-1 kn-control bg-[#FFFFFF]/90 border border-line-subtle text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-ink-primary smooth-tap"
                        >
                          以前のメッセージを表示（残り{windowed.hiddenCount}件）
                        </button>
                      </div>
                    )}
                    {windowed.visibleItems.map((msg, msgIdx) => {
                  const cluster = openClusters[msgIdx] ?? {
                    isClusterStart: true,
                    isClusterEnd: true,
                    showSenderHeader: true,
                    showTimestamp: true,
                  };
                  const isSearchMatch = Boolean(chatSearchQuery.trim() && openChatSearchMatchSet.has(msg.id));
                  const isHighlighted = openChatHighlightedMsgId === msg.id || isSearchMatch;
                  const msgDateBucket = getChatDateBucketKey(msg.createdAtIso, msg.time, { now: chatNowMs });
                  const prevGroupMsg = msgIdx > 0 ? windowed.visibleItems[msgIdx - 1] : undefined;
                  const prevGroupBucket = prevGroupMsg
                    ? getChatDateBucketKey(prevGroupMsg.createdAtIso, prevGroupMsg.time, { now: chatNowMs })
                    : null;
                  const showDateDivider = msgDateBucket !== prevGroupBucket;
                  const dateLabel = formatChatDateDividerLabel(msg.createdAtIso, msg.time, { now: chatNowMs });
                  const bubbleTimeLabel = formatChatBubbleTime(msg.createdAtIso, msg.time, { now: chatNowMs });

                  const renderDateDividerIfNeeded = () =>
                    showDateDivider ? <ChatInlineDateDivider label={dateLabel} /> : null;

                  const isSystemNotice =
                    msg.msgType === 'system' ||
                    msg.senderName === 'システム' ||
                    msg.senderName === '安全チェックイン';
                  if (isSystemNotice) {
                    return (
                      <div key={msg.id} data-chat-date-label={dateLabel}>
                        {renderDateDividerIfNeeded()}
                        <div className="flex justify-center">
                          <div className="max-w-[90%] px-3.5 py-1.5 kn-control bg-[#191F28]/[0.08] text-[11px] font-medium text-[#333D4B] text-center">
                            {msg.text}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if ((msg.msgType === 'schedule_card' || msg.msgType === 'lightning_card') && msg.refId) {
                    const sch = (activeRoom.schedules ?? []).find((s) => s.id === msg.refId);
                    if (sch) {
                      const myNick = (myName.trim() || activeRoom.myClubProfile?.nickname || 'あなた').trim();
                      const joinedSch = sch.participants.includes(myNick);
                      const ended = sch.status === 'ended';
                      const full = !joinedSch && sch.participants.length >= sch.maxParticipants;
                      return (
                        <div key={msg.id} data-chat-date-label={dateLabel}>
                          {renderDateDividerIfNeeded()}
                          <div className="flex justify-center">
                          <div className="w-full max-w-[min(92%,460px)] rounded-2xl bg-[#FFFFFF] border border-line-subtle p-3.5 space-y-2.5 shadow-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                                <AppIcon name={sch.kind === 'lightning' ? 'zap' : 'calendar'} className="w-3 h-3" />
                                <span>{sch.kind === 'lightning' ? '突発集合' : 'グループ日程'}</span>
                              </span>
                              <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">{bubbleTimeLabel}</span>
                            </div>
                            <div>
                              <div className="text-[14px] font-bold text-ink-primary">{sch.title}</div>
                              <div className="text-[12px] text-ink-secondary mt-1 flex items-center gap-2 flex-wrap">
                                <span>{sch.dateMonth}{sch.dateDay}日({sch.dateWeekday}) {sch.timeLabel}</span>
                                <span>·</span>
                                <span>{sch.location}</span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#F2F4F6]">
                              <span className="font-num text-[11px] font-semibold text-ink-secondary">
                                参加 {sch.participants.length}/{sch.maxParticipants}名
                              </span>
                              <button
                                type="button"
                                disabled={ended || full || !activeRoom.joined}
                                onClick={() => handleToggleJoinSchedule(activeRoom, sch.id)}
                                className={`px-3.5 py-1.5 rounded-xl text-[12px] font-bold transition-colors smooth-tap ${
                                  ended
                                    ? 'bg-surface-subtle text-[#8B95A1]'
                                    : joinedSch
                                      ? 'bg-[#FFFFFF] border border-[#191F28] text-ink-primary'
                                      : full
                                        ? 'bg-surface-subtle text-[#8B95A1]'
                                        : 'bg-[#191F28] text-[#FFFFFF]'
                                }`}
                              >
                                {ended ? '終了' : joinedSch ? '参加中 ✓' : full ? '満員' : '参加する'}
                              </button>
                            </div>
                          </div>
                          </div>
                        </div>
                      );
                    }
                  }

                  if (msg.msgType === 'poll_card' && msg.refId) {
                    const poll = (activeRoom.polls ?? []).find((p) => p.id === msg.refId);
                    if (poll) {
                      const voter = (myName.trim() || activeRoom.myClubProfile?.nickname || 'あなた').trim();
                      const totalVotes = poll.options.reduce((acc, o) => acc + o.voters.length, 0);
                      return (
                        <div key={msg.id} data-chat-date-label={dateLabel}>
                          {renderDateDividerIfNeeded()}
                          <div className="flex justify-center">
                          <div className="w-full max-w-[min(92%,460px)] rounded-2xl bg-[#FFFFFF] border border-line-subtle p-3.5 space-y-2.5 shadow-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                                <AppIcon name="clipboard" className="w-3 h-3" />
                                <span>グループ投票 · {poll.creatorName}</span>
                              </span>
                              <span className="font-num text-[11px] text-[var(--kn-text-muted)]">{totalVotes}票</span>
                            </div>
                            <div className="text-[13px] font-bold text-ink-primary">{poll.question}</div>
                            <div className="space-y-1.5">
                              {poll.options.map((opt) => {
                                const voted = opt.voters.includes(voter);
                                const ratio = totalVotes > 0 ? Math.round((opt.voters.length / totalVotes) * 100) : 0;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    disabled={!activeRoom.joined}
                                    onClick={() => handleVotePoll(activeRoom, poll.id, opt.id)}
                                    className={`relative w-full text-left px-3 py-2 rounded-xl border overflow-hidden transition-colors smooth-tap ${
                                      voted
                                        ? 'border-[#191F28] bg-[#F9FAFB]'
                                        : 'border-line-subtle bg-[#FFFFFF]'
                                    }`}
                                  >
                                    <div
                                      className="absolute inset-y-0 left-0 bg-[#191F28]/[0.06] transition-[width] duration-200"
                                      style={{ width: `${ratio}%` }}
                                    />
                                    <div className="relative flex items-center justify-between gap-2 text-[12px]">
                                      <span className={`font-semibold ${voted ? 'text-ink-primary' : 'text-[#333D4B]'}`}>
                                        {voted ? `✓ ${opt.label}` : opt.label}
                                      </span>
                                      <span className="font-num text-[11px] font-bold text-ink-secondary">
                                        {opt.voters.length}票
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          </div>
                        </div>
                      );
                    }
                  }

                  if (msg.msgType === 'notice_card') {
                    return (
                      <div key={msg.id} data-chat-date-label={dateLabel}>
                        {renderDateDividerIfNeeded()}
                        <div className="flex justify-center">
                          <div className="w-full max-w-[min(92%,460px)] rounded-2xl bg-[#FFFFFF] border border-line-subtle p-3.5 space-y-2 shadow-sm">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                              <AppIcon name="bell" className="w-3 h-3" />
                              <span>マネージャーお知らせ</span>
                            </span>
                            <p className="text-[13px] text-ink-primary leading-relaxed whitespace-pre-line">
                              {msg.text}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const msgAv = resolveCampusMemberAvatar(
                    msg.senderName,
                    myName,
                    myDoodleIdx,
                    msg.isMe ? myAvatarUrl : null,
                    activeRoomPeerHints,
                    msg.isMe
                      ? { id: remoteUserId ?? undefined, doodleIdx: myDoodleIdx, avatarUrl: myAvatarUrl }
                      : { id: msg.senderId, doodleIdx: msg.senderDoodleIdx, avatarUrl: msg.senderAvatarUrl }
                  );
                  const rxEntries = Object.entries(msg.reactions ?? {}).filter(([, count]) => count > 0);
                  const startLongPress = () => {
                    openChatLongPressTriggeredRef.current = false;
                    if (openChatLongPressTimerRef.current) clearTimeout(openChatLongPressTimerRef.current);
                    openChatLongPressTimerRef.current = setTimeout(() => {
                      openChatLongPressTriggeredRef.current = true;
                      void hapticLight();
                      setOpenChatContextMenuMsgId((cur) => (cur === msg.id ? null : msg.id));
                    }, 450);
                  };
                  const cancelLongPress = () => {
                    if (openChatLongPressTimerRef.current) {
                      clearTimeout(openChatLongPressTimerRef.current);
                      openChatLongPressTimerRef.current = null;
                    }
                  };
                  const handleBubbleTap = () => {
                    if (openChatLongPressTriggeredRef.current) {
                      openChatLongPressTriggeredRef.current = false;
                      return;
                    }
                    if (openChatContextMenuMsgId) {
                      setOpenChatContextMenuMsgId(null);
                      return;
                    }
                    const now = Date.now();
                    if (
                      openChatTapRef.current &&
                      openChatTapRef.current.id === msg.id &&
                      now - openChatTapRef.current.time < 280
                    ) {
                      openChatTapRef.current = null;
                      toggleOpenChatReaction(msg.id, '❤️');
                      return;
                    }
                    openChatTapRef.current = { id: msg.id, time: now };
                  };
                  const renderBubbleBody = (darkBg: boolean) => {
                    if (msg.mediaType === 'image') {
                      if (msg.mediaUrls && msg.mediaUrls.length >= 2) {
                        return (
                          <div className="space-y-1">
                            <div
                              className="rounded-2xl overflow-hidden w-[min(68vw,272px)] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.06)]"
                            >
                              <div
                                className={`grid gap-[2px] bg-[#E5E8EB] ${
                                  msg.mediaUrls.length >= 5 ? 'grid-cols-3' : 'grid-cols-2'
                                }`}
                              >
                                {msg.mediaUrls.slice(0, 6).map((ref, idx) => {
                                  const tileSrc = resolveChatMediaDisplayUrl(ref, resolvedOpenChatMediaMap);
                                  const spanFull = msg.mediaUrls!.length === 3 && idx === 0;
                                  return (
                                    <button
                                      key={`${msg.id}-album-${idx}`}
                                      type="button"
                                      aria-label={`写真 ${idx + 1}枚目を拡大`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void openOpenChatMediaBubble(msg, idx);
                                      }}
                                      className={`relative overflow-hidden bg-[#F2F4F6] smooth-tap ${
                                        spanFull ? 'col-span-2 aspect-[2/1]' : 'aspect-square'
                                      }`}
                                    >
                                      {tileSrc ? (
                                        <CachedNativeImg
                                          src={tileSrc}
                                          alt={`${msg.fileName || '写真'} (${idx + 1})`}
                                          loading="eager"
                                          decoding={tileSrc.startsWith('blob:') || tileSrc.startsWith('data:') ? 'sync' : 'async'}
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <div className="w-full h-full bg-[#F2F4F6]" />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                              {msg.text && !msg.text.startsWith('[写真') && msg.text !== 'メディアを送信しました' && (
                                <div className="px-3 py-2 text-[13px] text-[var(--kn-text-primary)] leading-snug break-words whitespace-pre-wrap">
                                  {msg.text}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }
                      const resolvedImageUrl = resolveChatMediaDisplayUrl(msg.mediaUrl, resolvedOpenChatMediaMap);
                      return msg.mediaUrl ? (
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (msg.mediaUrl && openChatMediaFailedMap[msg.mediaUrl]) {
                                retryOpenChatMediaRef(msg.mediaUrl);
                                return;
                              }
                              void openOpenChatMediaBubble(msg);
                            }}
                            className="relative w-fit max-w-[min(64vw,280px)] rounded-[18px] overflow-hidden border border-line-subtle bg-[#FFFFFF] block smooth-tap"
                          >
                            <ChatSentPhotoThumb
                              src={resolvedImageUrl}
                              alt={msg.fileName || '添付写真'}
                              mediaWidth={msg.mediaWidth}
                              mediaHeight={msg.mediaHeight}
                              downloadProgress={openChatMediaProgressMap[msg.mediaUrl] ?? 0}
                              failed={Boolean(openChatMediaFailedMap[msg.mediaUrl])}
                              maxW={280}
                              maxH={320}
                            />
                          </button>
                          {msg.text && !msg.text.startsWith('[写真]') && msg.text !== 'メディアを送信しました' && (
                            <div
                              className={`px-3.5 py-2 rounded-[18px] text-[13px] leading-snug break-words whitespace-pre-wrap ${
                                darkBg ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]' : 'bg-[#FFFFFF] text-ink-primary'
                              }`}
                            >
                              {msg.text}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div
                          className={`px-4 py-2.5 rounded-[18px] text-[14px] leading-[1.55] shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                              ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                          }`}
                        >
                          {msg.text || '[写真]'}
                        </div>
                      );
                    }
                    if (msg.mediaType === 'video') {
                      const resolvedVideoUrl = resolveChatMediaDisplayUrl(msg.mediaUrl, resolvedOpenChatMediaMap);
                      return (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`rounded-2xl overflow-hidden border ${darkBg ? 'border-[var(--kn-brand)]' : 'border-line-subtle'} bg-[#191F28] w-[min(66vw,320px)] max-w-full`}
                        >
                          {resolvedVideoUrl ? (
                            <video
                              src={resolvedVideoUrl}
                              controls
                              playsInline
                              preload="metadata"
                              className="w-full max-h-[260px] object-contain bg-[#191F28]"
                            />
                          ) : msg.mediaUrl ? (
                            <div className="w-full h-[140px] flex items-center justify-center text-[11px] text-[#FFFFFF]/70">
                              動画を読み込み中...
                            </div>
                          ) : null}
                          <div className="px-3 py-1.5 bg-[#FFFFFF] flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-ink-primary truncate">{msg.fileName || '動画'}</span>
                            {msg.mediaUrl && (
                              <a
                                href={resolvedVideoUrl || '#'}
                                download={msg.fileName || 'video.mp4'}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (!msg.mediaUrl) {
                                    e.preventDefault();
                                    return;
                                  }
                                  const downloadUrl = isDirectPlayableMediaUrl(msg.mediaUrl)
                                    ? msg.mediaUrl
                                    : resolvedVideoUrl || (await getChatMediaSignedUrl(msg.mediaUrl));
                                  if (isAndroidNativeApp()) {
                                    e.preventDefault();
                                    await saveMediaUrlFile({
                                      url: downloadUrl,
                                      filename: msg.fileName || 'video.mp4',
                                      mimeType: msg.mimeType || 'video/mp4',
                                      showNativeToast: true,
                                    });
                                    return;
                                  }
                                  if (!isDirectPlayableMediaUrl(msg.mediaUrl)) {
                                    e.preventDefault();
                                    if (downloadUrl) window.open(downloadUrl, '_blank', 'noopener,noreferrer');
                                  }
                                }}
                                className="font-bold text-ink-primary underline shrink-0"
                              >
                                保存
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    }
                    if (msg.mediaType === 'audio') {
                      const resolvedAudioUrl = resolveChatMediaDisplayUrl(msg.mediaUrl, resolvedOpenChatMediaMap);
                      return (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`p-2.5 rounded-2xl border space-y-1.5 w-[min(68vw,320px)] max-w-full ${
                            darkBg
                              ? 'bg-[var(--kn-brand)] border-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                              : 'bg-[#FFFFFF] border-line-subtle text-ink-primary'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-bold truncate inline-flex items-center gap-1">
                              <AppIcon name="mic" className="w-3.5 h-3.5" />
                              <span>{msg.fileName || '音声ファイル'}</span>
                            </span>
                            <span className="font-num text-[11px] shrink-0 text-ink-secondary">
                              {formatFileSizeLabel(msg.fileSize)}
                            </span>
                          </div>
                          {resolvedAudioUrl && (
                            <audio src={resolvedAudioUrl} controls preload="metadata" className="w-full h-8" />
                          )}
                        </div>
                      );
                    }
                    if (msg.mediaType === 'file') {
                      return (
                        <a
                          href={msg.mediaUrl || '#'}
                          download={msg.fileName || 'attachment'}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (!msg.mediaUrl) {
                              e.preventDefault();
                              return;
                            }
                            const isDirectUrl =
                              msg.mediaUrl.startsWith('blob:') ||
                              msg.mediaUrl.startsWith('data:') ||
                              msg.mediaUrl.startsWith('http');
                            if (isAndroidNativeApp()) {
                              e.preventDefault();
                              const resolved = isDirectUrl ? msg.mediaUrl : await getChatMediaSignedUrl(msg.mediaUrl);
                              await saveMediaUrlFile({
                                url: resolved,
                                filename: msg.fileName || 'attachment',
                                mimeType: msg.mimeType,
                                showNativeToast: true,
                              });
                              return;
                            }
                            if (!isDirectUrl) {
                              e.preventDefault();
                              const url = await getChatMediaSignedUrl(msg.mediaUrl);
                              window.open(url, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className={`px-4 py-2.5 rounded-[18px] flex items-center gap-2.5 text-left smooth-tap shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                              ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                          }`}
                        >
                          <span className="w-8 h-8 rounded-xl bg-surface-subtle text-ink-primary flex items-center justify-center shrink-0">
                            <AppIcon name="folder" className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[12px] font-bold truncate max-w-[170px]">{msg.fileName || '添付ファイル'}</div>
                            <div className="font-num text-[11px] text-ink-secondary">
                              {formatFileSizeLabel(msg.fileSize)} · タップで開く
                            </div>
                          </div>
                        </a>
                      );
                    }
                    if (msg.mediaType === 'voice') {
                      return (
                        <div
                          className={`px-3.5 py-2.5 rounded-[18px] flex items-center gap-2.5 shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                              ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void toggleOpenChatVoicePlay(msg);
                            }}
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                              darkBg ? 'bg-white/20 text-white' : 'bg-[#191F28] text-[#FFFFFF]'
                            }`}
                          >
                            <AppIcon name={openChatPlayingVoiceId === msg.id ? 'pause' : 'play'} className="w-3 h-3" />
                          </button>
                          <div className="flex items-center gap-[2px] h-5">
                            {OPEN_CHAT_WAVE_BARS.map((h, idx) => (
                              <span
                                key={idx}
                            className="w-[2.5px] rounded-full bg-[#191F28]/75"
                                style={{
                                  height: `${Math.max(
                                    25,
                                    openChatPlayingVoiceId === msg.id ? ((h + idx * 17) % 90) + 10 : h
                                  )}%`,
                                }}
                              />
                            ))}
                          </div>
                          <span className="font-num text-[11px] shrink-0">{msg.voiceDurationSec ?? 5}s</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const next = openChatVoiceSpeed === 1 ? 1.5 : 1;
                              setOpenChatVoiceSpeed(next);
                              if (openChatAudioElRef.current) openChatAudioElRef.current.playbackRate = next;
                            }}
                            className={`px-1.5 py-0.5 kn-tag font-num ${
                              darkBg ? 'bg-white/20 text-white' : 'bg-surface-subtle text-ink-primary'
                            }`}
                          >
                            {openChatVoiceSpeed}x
                          </button>
                        </div>
                      );
                    }
                    const meetup = parseMeetupText(msg.text);
                    if (meetup) {
                      return (
                        <div
                          className={`px-4 py-3 rounded-[18px] space-y-2 w-[min(66vw,310px)] min-w-[180px] max-w-full shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                                  ? 'rounded-tr-[6px] kn-chat-outgoing'
                              : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <AppIcon name="pin" className="w-3.5 h-3.5 shrink-0" />
                            <span className="text-[11px] font-bold text-ink-secondary">
                              待ち合わせ場所
                            </span>
                          </div>
                          <div className="text-[13px] font-bold leading-snug break-words">{meetup.label}</div>
                          {typeof meetup.lat === 'number' && typeof meetup.lng === 'number' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenChatMeetupPin({
                                  label: meetup.label,
                                  lat: meetup.lat!,
                                  lng: meetup.lng!,
                                });
                              }}
                              className={`w-full py-1.5 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition smooth-tap ${
                                darkBg
                                  ? 'bg-[#FFFFFF] text-ink-primary'
                                  : 'bg-surface-subtle text-ink-primary border border-line-subtle'
                              }`}
                            >
                              <AppIcon name="map" className="w-3.5 h-3.5" />
                              <span>ピン位置を確認</span>
                            </button>
                          )}
                        </div>
                      );
                    }
                    const standaloneEmoji = isStandaloneEmojiMessage(msg.text);
                    if (standaloneEmoji.isEmojiOnly) {
                      return (
                        <div
                          className={`px-1 py-0.5 native-emoji select-none ${getStandaloneEmojiSizeClass(
                            standaloneEmoji.count
                          )} ${darkBg ? 'text-right' : 'text-left'}`}
                        >
                          {msg.text.trim()}
                        </div>
                      );
                    }
                    return (
                      <div
                        className={`min-w-0 max-w-full px-4 py-2.5 rounded-[18px] text-[14px] leading-[1.55] break-words whitespace-pre-wrap ${
                          darkBg
                            ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shadow-[var(--kn-shadow-xs)]'
                            : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary shadow-[var(--kn-shadow-xs)]'
                        }`}
                      >
                        {msg.text.split(/(https?:\/\/[^\s]+)/g).map((part, pIdx) =>
                          /^https?:\/\/[^\s]+$/i.test(part) ? (
                            <a
                              key={pIdx}
                              href={part}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className={`underline font-semibold break-all ${
                              'text-brand'
                              }`}
                            >
                              {part}
                            </a>
                          ) : (
                            <React.Fragment key={pIdx}>{part}</React.Fragment>
                          )
                        )}
                      </div>
                    );
                  };
                  const renderReactionChips = (alignEnd: boolean) =>
                    rxEntries.length > 0 ? (
                      <div className={`flex flex-wrap gap-1 mt-1 ${alignEnd ? 'justify-end' : 'justify-start'}`}>
                        {rxEntries.map(([em, count]) => {
                          const active = msg.myReaction === em;
                          return (
                            <button
                              key={em}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleOpenChatReaction(msg.id, em);
                              }}
                              className={`px-2 py-0.5 kn-control text-[13px] leading-none font-num shadow-[var(--kn-shadow-xs)] inline-flex items-center gap-1 transition ${
                                active
                                  ? 'bg-[#191F28] text-[#FFFFFF] ring-1 ring-[#191F28]'
                                  : 'bg-[#FFFFFF] text-ink-primary ring-1 ring-black/[0.06]'
                              }`}
                            >
                              <span className="native-emoji">{em}</span>
                              {count > 1 ? <span className="text-[11px] font-bold">{count}</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : null;

                  if (msg.isMe) {
                    return (
                      <div
                        key={msg.id}
                        ref={(el) => {
                          openChatMsgRefs.current[msg.id] = el;
                        }}
                        data-chat-date-label={dateLabel}
                        className={`flex flex-col items-end rounded-xl transition-colors ${
                          msgIdx === 0 ? '' : cluster.isClusterStart ? 'mt-2.5' : 'mt-1'
                        } ${openChatHighlightedMsgId === msg.id ? 'bg-[#FFEFBF]/70 p-1' : isHighlighted ? 'bg-[#FFF9E7]/55 p-1' : ''}`}
                      >
                        {renderDateDividerIfNeeded()}
                        <div
                          {...replySwipe(() => {
                            setOpenChatReplyTarget(msg);
                            setOpenChatContextMenuMsgId(null);
                            openChatComposerFocusRef.current?.();
                          }, cancelLongPress)}
                          onPointerDown={startLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onClick={handleBubbleTap}
                          className="flex flex-col items-end max-w-[78%] min-w-0 select-none"
                        >
                          {msg.replyPreview && (
                            <div className="mb-1 px-2.5 py-1 rounded-xl border-l-2 bg-[#191F28] border-[#FFFFFF]/60 text-[#E5E8EB] text-[11px] truncate max-w-full">
                              {msg.replyPreview}
                            </div>
                          )}
                          <div className="flex items-end gap-1.5 min-w-0 flex-row-reverse">
                            {renderBubbleBody(true)}
                            <div className="flex flex-col items-end shrink-0 pb-0.5 gap-0.5">
                              {msg.deliveryStatus === 'failed' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRetryOpenChatMessage(activeRoom, msg);
                                  }}
                                  className="px-1.5 py-0.5 kn-control crayon-pink-badge text-[11px] font-bold smooth-tap"
                                >
                                  再送
                                </button>
                              )}
                              {msg.deliveryStatus === 'sending' && (
                                <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">送信中</span>
                              )}
                              {(cluster.showTimestamp || msg.deliveryStatus === 'sending' || msg.deliveryStatus === 'failed') && (
                                <span className="font-num tabular-nums text-[11px] text-ink-secondary">
                                  {bubbleTimeLabel}
                                </span>
                              )}
                            </div>
                          </div>
                          {renderReactionChips(true)}
                        </div>
                      </div>
                    );
                  }
                  const senderMember = (activeRoom.members ?? []).find((m) => m.name === msg.senderName || (msg.isMe && m.id === userId));
                  const cleanedSenderMeta = msg.senderMeta
                    ? msg.senderMeta.replace(/^(マネージャー|副マネージャー)\s*·\s*/, '').trim()
                    : '';
                  return (
                    <div
                      key={msg.id}
                      ref={(el) => {
                        openChatMsgRefs.current[msg.id] = el;
                      }}
                      data-chat-date-label={dateLabel}
                      className={`flex flex-col items-start rounded-xl transition-colors ${
                        msgIdx === 0 ? '' : cluster.isClusterStart ? 'mt-2.5' : 'mt-1'
                      } ${openChatHighlightedMsgId === msg.id ? 'bg-[#FFEFBF]/70 p-1' : isHighlighted ? 'bg-[#FFF9E7]/55 p-1' : ''}`}
                    >
                      {renderDateDividerIfNeeded()}
                      <div className="flex items-start gap-2.5 min-w-0 w-full">
                        {cluster.showSenderHeader || showDateDivider ? (
                          <UserAvatar
                            doodleIdx={msgAv.doodleIdx}
                            customPhotoUrl={msgAv.photoUrl}
                            sizeClass="w-8 h-8 mt-0.5 shrink-0"
                          />
                        ) : (
                          <div className="w-8 shrink-0" aria-hidden="true" />
                        )}
                        <div
                          {...replySwipe(() => {
                            setOpenChatReplyTarget(msg);
                            setOpenChatContextMenuMsgId(null);
                            openChatComposerFocusRef.current?.();
                          }, cancelLongPress)}
                          onPointerDown={startLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onClick={handleBubbleTap}
                          className="flex-1 min-w-0 flex flex-col items-start select-none"
                        >
                          {(cluster.showSenderHeader || showDateDivider) && (
                          <div className="flex items-center gap-1.5 mb-1 flex-wrap min-w-0">
                            <span className="text-[12px] font-bold text-ink-primary truncate max-w-[140px]">
                              {msg.isMe ? (myName.trim() || msg.senderName) : msg.senderName}
                            </span>
                            {senderMember?.role === 'manager' && (
                              <span className="inline-flex items-center rounded-[5px] bg-brand px-1.5 py-0.5 text-[11px] font-bold text-white shrink-0">
                                マネージャー
                              </span>
                            )}
                            {senderMember?.role === 'sub_manager' && (
                              <span className="inline-flex items-center rounded-[5px] kn-chat-sub-manager px-1.5 py-0.5 text-[11px] font-bold shrink-0">
                                副マネージャー
                              </span>
                            )}
                            {cleanedSenderMeta && (
                              <span className="text-[11px] text-ink-secondary truncate">{cleanedSenderMeta}</span>
                            )}
                          </div>
                          )}
                          {msg.replyPreview && (
                            <div className="mb-1 px-2.5 py-1 rounded-xl border-l-2 bg-surface-subtle border-[#191F28] text-[var(--kn-text-muted)] text-[11px] truncate max-w-[78%]">
                              {msg.replyPreview}
                            </div>
                          )}
                          <div className="flex items-end gap-1.5 max-w-[78%] min-w-0">
                            {renderBubbleBody(false)}
                            {cluster.showTimestamp && (
                              <span className="font-num tabular-nums text-[11px] text-ink-secondary shrink-0 pb-0.5">{bubbleTimeLabel}</span>
                            )}
                          </div>
                          {renderReactionChips(false)}
                        </div>
                      </div>
                    </div>
                  );
                })}
                  </>
                );
              })()}
              {openChatUploadingPhotos
                .filter((opt) => opt.roomId === activeRoom.id)
                .map((opt) => (
                <ChatUploadingPhotoBubble
                  key={opt.id}
                  previewUrl={opt.previewUrl}
                  previewUrls={opt.previewUrls}
                  progress={opt.progress}
                  width={opt.width}
                  height={opt.height}
                  caption={opt.caption}
                />
              ))}
              {openChatTypingPeer && (
                <div className="flex items-start gap-2 pt-2 anim-fade">
                  <div className="px-3.5 py-2 rounded-[18px] rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.06)] text-[11px] text-[var(--kn-text-muted)] inline-flex items-center gap-1.5">
                    <span className="font-semibold text-ink-primary">{openChatTypingPeer}</span>
                    <span>が入力中</span>
                    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                      <span className="w-1 h-1 rounded-full bg-[#6B7684] kn-typing-dot [animation-delay:-0.25s]" />
                      <span className="w-1 h-1 rounded-full bg-[#6B7684] kn-typing-dot [animation-delay:-0.12s]" />
                      <span className="w-1 h-1 rounded-full bg-[#6B7684] kn-typing-dot" />
                    </span>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
              </div>
              {!isOpenChatNearBottom && (
                <button
                  type="button"
                  onClick={() => scrollOpenChatToBottom('smooth')}
                  aria-label="最新メッセージへ移動"
                  className="absolute right-3.5 bottom-3 z-20 px-3 py-1.5 kn-control bg-[#FFFFFF]/95 border border-line-subtle shadow-[0_4px_14px_rgba(25,31,40,0.12)] text-[11px] font-bold text-ink-primary inline-flex items-center gap-1 smooth-tap"
                >
                  {openChatNewCount > 0 ? (
                    <>
                      <span className="text-brand">新着{openChatNewCount}件</span>
                      <span>↓</span>
                    </>
                  ) : (
                    <span>↓ 最新</span>
                  )}
                </button>
              )}
            </div>

            {openChatReplyTarget && (
              <div className="mx-3 mb-1 px-3.5 py-2 rounded-[18px] bg-[#FFFFFF] border border-line-subtle shadow-[var(--kn-shadow-xs)] flex items-center justify-between gap-2 shrink-0 anim-fade">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-ink-primary">
                    {openChatReplyTarget.senderName} に返信
                  </div>
                  <div className="text-[11px] text-[var(--kn-text-muted)] truncate">
                    {getOpenChatReplyPreview(openChatReplyTarget) || openChatReplyTarget.text}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="返信を取り消す"
                  onClick={() => setOpenChatReplyTarget(null)}
                  className="text-xs text-[var(--kn-text-muted)] px-1.5"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Bottom Composer — Seamless Floating Pill over Continuous Background */}
            <div className="px-3 pt-1.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] space-y-2 shrink-0">
              {(actionError || chatError) && currentRemoteRoomId && (
                <p role="status" className="text-[11px] font-medium text-ink-secondary px-2">
                  {actionError || chatError}
                </p>
              )}
              {isGroupAutoArchived(activeRoom) ? (
                <div className="w-full py-2.5 text-center text-xs font-semibold text-[var(--kn-text-secondary)] bg-[#FFFFFF]/90 kn-control shadow-xs">
                  アーカイブ済み（閲覧専用）
                </div>
              ) : !activeRoom.joined ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    setPendingConfirm({
                      title: 'グループに参加しますか？',
                      message: `「${activeRoom.title}」に参加するとメンバーとのトーク・位置・メディア共有ができます。`,
                      confirmLabel: '参加する',
                      onConfirm: () => {
                        setPendingConfirm(null);
                        handleDirectJoin(activeRoom);
                      },
                    })
                  }
                  className="w-full py-3 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-xs font-bold shadow-[var(--kn-shadow-sm)] smooth-tap"
                >
                  グループに参加してチャットを開く
                </button>
              ) : (
                <OpenChatComposer
                  draftKey={practice ? '' : 'komanavi.talk.' + wallpaperScope + '.' + activeRoom.id}
                  key={activeRoom.id}
                  myDoodleIdx={myDoodleIdx}
                  myAvatarUrl={myAvatarUrl}
                  saving={saving}
                  recording={openChatRecording}
                  recordSec={openChatRecordSec}
                  tgAttachTab={tgAttachTab}
                  focusRef={openChatComposerFocusRef}
                  onOpenAttachTab={(tab) => {
                    setTgAttachTab((cur) => (cur === tab ? null : tab));
                  }}
                  onStartVoiceRecording={() => void startOpenChatVoiceRecording()}
                  onStopVoiceRecording={(sendVoice) => void stopOpenChatVoiceRecording(sendVoice)}
                  onTypingChange={(typing) => {
                    const senderNick = myName.trim() || activeRoom.myClubProfile?.nickname || 'あなた';
                    openChatSendTypingRef.current?.(senderNick, typing);
                  }}
                  onSend={handleSendOpenChat}
                />
              )}
            </div>

            {activeRoom.joined && !isGroupAutoArchived(activeRoom) && (
              <TelegramAttachSheetModal
                openTab={tgAttachTab}
                threadId={`group_${activeRoom.id}`}
                userId={remoteUserId}
                recentImages={activeRoom.messages
                  .filter((m) => m.mediaType === 'image' && Boolean(m.mediaUrl))
                  .map((m) => ({
                    id: m.id,
                    url: m.mediaUrl!,
                    fileName: m.fileName,
                  }))}
                recentFiles={activeRoom.messages
                  .filter(
                    (m) =>
                      Boolean(m.mediaUrl) &&
                      (m.mediaType === 'file' || m.mediaType === 'audio' || m.mediaType === 'video')
                  )
                  .map((m) => ({
                    id: m.id,
                    name: m.fileName || '添付ファイル',
                    size: m.fileSize ?? 0,
                    mimeType: m.mimeType || 'application/octet-stream',
                    mediaType: m.mediaType || 'file',
                    mediaUrl: m.mediaUrl,
                  }))}
                onChangeTab={setTgAttachTab}
                onSendAttachment={handleSendOpenChatAttachment}
                onBeginPhotoUploads={(items) => {
                  const targetRoomId = activeRoom.id;
                  setOpenChatUploadingPhotos((prev) => [
                    ...prev,
                    ...items.map((item) => ({ ...item, roomId: targetRoomId, progress: 0 })),
                  ]);
                  requestAnimationFrame(() => scrollOpenChatToBottom('smooth'));
                }}
                onPhotoUploadProgress={(id, progress) => {
                  setOpenChatUploadingPhotos((prev) =>
                    prev.map((p) => (p.id === id ? { ...p, progress: Math.max(p.progress, progress) } : p))
                  );
                }}
                onPhotoSending={(ids, pendingMessageId) => {
                  const idSet = new Set(ids);
                  setOpenChatUploadingPhotos((prev) =>
                    prev.map((p) =>
                      idSet.has(p.id)
                        ? { ...p, pendingMessageId, progress: Math.max(p.progress, CHAT_DISPATCH_PHASE_PCT) }
                        : p
                    )
                  );
                }}
                onEndPhotoUpload={(id) => {
                  setOpenChatUploadingPhotos((prev) => prev.filter((p) => p.id !== id));
                }}
                onStartVoiceRecording={() => void startOpenChatVoiceRecording()}
                onToast={onToast}
              />
            )}

            {openChatViewerMedia && (
              <ModalPortal>
                <ChatPhotoLightbox
                  items={openChatViewerMedia.items}
                  initialIndex={openChatViewerMedia.initialIndex}
                  onClose={() => setOpenChatViewerMedia(null)}
                />
              </ModalPortal>
            )}

            {openChatMeetupPin && (
              <div
                onClick={() => setOpenChatMeetupPin(null)}
                className="fixed inset-0 z-[85] bg-[#191F28]/40 flex items-center justify-center p-5 anim-fade"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-[330px] rounded-[24px] bg-[#FFFFFF] p-5 shadow-[var(--kn-shadow-sheet)] space-y-3 anim-pop"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-ink-primary">
                      <AppIcon name="pin" className="w-4 h-4" />
                      <span>待ち合わせ場所</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenChatMeetupPin(null)}
                      className="w-7 h-7 rounded-full bg-surface-subtle text-xs text-ink-secondary flex items-center justify-center"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="text-[14px] font-bold text-ink-primary">{openChatMeetupPin.label}</div>
                  <div className="font-num text-[11px] text-[var(--kn-text-muted)]">
                    {openChatMeetupPin.lat.toFixed(5)}, {openChatMeetupPin.lng.toFixed(5)}
                  </div>
                  <a
                    href={`https://maps.google.com/?q=${openChatMeetupPin.lat},${openChatMeetupPin.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold flex items-center justify-center gap-1.5"
                  >
                    <AppIcon name="map" className="w-4 h-4" />
                    <span>Googleマップで開く</span>
                  </a>
                </div>
              </div>
            )}

            {openChatContextMenuMsgId && (() => {
              const msg = activeRoomSortedMessages.find((item) => item.id === openChatContextMenuMsgId);
              if (!msg) return null;
              const actions: ChatContextMenuAction[] = [
                {
                  key: 'reply',
                  label: '返信',
                  icon: 'reply' as const,
                  onClick: () => {
                    setOpenChatReplyTarget(msg);
                    setOpenChatContextMenuMsgId(null);
                    openChatComposerFocusRef.current?.();
                  },
                },
                ...(isClubManager(activeRoom)
                  ? [
                      {
                        key: 'announce',
                        label: 'お知らせに固定',
                        icon: 'pin' as const,
                        onClick: () => pinOpenChatMessageAsAnnouncement(msg),
                      },
                    ]
                  : []),
                ...(!msg.isMe && msg.senderId && remoteUserId
                  ? [
                      {
                        key: 'report',
                        label: '通報する',
                        icon: 'report' as const,
                        tone: 'danger' as const,
                        onClick: async () => {
                          try {
                            await submitChatSafetyReport({
                              reporterId: remoteUserId,
                              targetUserId: msg.senderId!,
                              universityId: getUniversityId(uni),
                              messageId: msg.id,
                              messageText: msg.text,
                            });
                            setOpenChatContextMenuMsgId(null);
                          } catch (error) {
                            onToast?.(error instanceof Error ? error.message : '通報に失敗しました');
                          }
                        },
                      },
                      {
                        key: 'block',
                        label: 'ブロックする',
                        icon: 'block' as const,
                        tone: 'danger' as const,
                        onClick: async () => {
                          try {
                            if (onBlockUser) await onBlockUser(msg.senderId!, msg.senderName);
                            else await blockAuthorRemote(remoteUserId, getUniversityId(uni), msg.senderName, msg.senderId);
                            setOpenChatLocallyBlockedIds((prev) =>
                              prev.includes(msg.senderId!) ? prev : [...prev, msg.senderId!]
                            );
                            setOpenChatContextMenuMsgId(null);
                          } catch (error) {
                            onToast?.(error instanceof Error ? error.message : 'ブロックに失敗しました');
                          }
                        },
                      },
                    ]
                  : []),
              ];
              const copyableText =
                msg.text && !msg.text.startsWith('[写真') && msg.text !== 'メディアを送信しました'
                  ? msg.text
                  : '';
              return (
                <ChatMessageContextMenu
                  open
                  isMe={msg.isMe}
                  timestamp={msg.time || undefined}
                  reactions={OPEN_CHAT_QUICK_REACTIONS}
                  activeReaction={msg.myReaction}
                  onSelectReaction={(em) => {
                    toggleOpenChatReaction(msg.id, em);
                    setOpenChatContextMenuMsgId(null);
                  }}
                  copyText={copyableText}
                  actions={actions}
                  dataAttr={{ 'data-openchat-context-menu': 'true' }}
                  onToast={onToast}
                  onClose={() => setOpenChatContextMenuMsgId(null)}
                />
              );
            })()}

            {/* Chat Room Slide-Over Drawer (☰ / Swipe): Always mounted inside activeRoom for 120fps GPU slide */}
            <div
              data-chat-drawer="group"
              aria-hidden={!chatDrawerOpen}
              className={`absolute inset-0 z-20 flex justify-end transition-opacity duration-300 ${
                chatDrawerOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <div
                ref={chatDrawerBackdropRef}
                onClick={() => {
                  setChatDrawerOpen(false);
                }}
                className="absolute inset-0 kn-overlay-scrim transition-opacity duration-300"
              />
              <aside
                ref={chatDrawerAsideRef}
                onTouchStart={(e) => {
                  const t = e.touches[0];
                  if (t) {
                    drawerSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
                  }
                }}
                onTouchMove={(e) => {
                  const sw = drawerSwipeRef.current;
                  if (!sw.active) return;
                  const t = e.touches[0];
                  if (!t) return;
                  const dx = t.clientX - sw.x;
                  const dy = t.clientY - sw.y;
                  if (!sw.dragging) {
                    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
                    if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                      sw.dragging = true;
                      sw.t0 = Date.now();
                    } else {
                      sw.active = false;
                      return;
                    }
                  }
                  sw.dx = Math.max(0, dx);
                  const aside = chatDrawerAsideRef.current;
                  const backdrop = chatDrawerBackdropRef.current;
                  if (aside) {
                    aside.parentElement?.classList.add('kn-dragging-drawer');
          aside.style.transition = 'none';
                    aside.style.transform = `translate3d(${sw.dx}px, 0, 0)`;
                  }
                  if (backdrop) {
                    const w = aside?.offsetWidth || 300;
                    backdrop.style.transition = 'none';
                    backdrop.style.opacity = String(Math.max(0, 1 - sw.dx / w));
                  }
                }}
                onTouchEnd={(e) => {
                  const sw = drawerSwipeRef.current;
                  if (!sw.active) return;
                  const wasDragging = sw.dragging;
                  sw.active = false;
                  sw.dragging = false;
                  const t = e.changedTouches[0];
                  const dx = t ? t.clientX - sw.x : sw.dx;
                  const dy = t ? t.clientY - sw.y : 0;
                  const velocity = Math.abs(dx) / Math.max(1, Date.now() - sw.t0);
                  const fastFlick = dx > 24 && velocity >= 0.32;
                  const aside = chatDrawerAsideRef.current;
                  const backdrop = chatDrawerBackdropRef.current;
                  if (aside) {
                    aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                    aside.parentElement?.classList.remove('kn-dragging-drawer');
          aside.style.transform = chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
                  }
                  if (backdrop) {
                    backdrop.style.transition = '';
                    backdrop.style.opacity = '';
                  }
                  if ((wasDragging && (dx > 44 || fastFlick)) || (!wasDragging && dx > 44 && Math.abs(dx) > Math.abs(dy) * 1.2)) {
                    setChatDrawerOpen(false);
                  }
                }}
                onTouchCancel={() => {
                  drawerSwipeRef.current.active = false;
                  drawerSwipeRef.current.dragging = false;
                  if (chatDrawerAsideRef.current) {
                    chatDrawerAsideRef.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                    chatDrawerAsideRef.current.parentElement?.classList.remove('kn-dragging-drawer');
                    chatDrawerAsideRef.current.style.transform = 'translate3d(0%, 0, 0)';
                  }
                  if (chatDrawerBackdropRef.current) {
                    chatDrawerBackdropRef.current.style.transition = '';
                    chatDrawerBackdropRef.current.style.opacity = '';
                  }
                }}
                style={{
                  transform: chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)',
                  transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'transform',
                }}
                  className="relative z-10 w-[86%] max-w-[348px] h-full bg-[var(--kn-bg)] flex flex-col shadow-[-10px_0_34px_rgba(25,31,40,0.14)]"
              >
                <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
                  <button type="button" aria-label="閉じる" onClick={() => setChatDrawerOpen(false)} className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap">
                    <AppIcon name="chevronLeft" className="w-5 h-5" />
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={mutedGroupRoomIds.includes(activeRoom.id) ? '通知をオンにする' : '通知をオフにする'}
                      aria-pressed={!mutedGroupRoomIds.includes(activeRoom.id)}
                      onClick={() => toggleGroupMute(activeRoom.id)}
                      className={`w-9 h-9 rounded-full flex items-center justify-center smooth-tap ${mutedGroupRoomIds.includes(activeRoom.id) ? 'text-[var(--kn-text-muted)]' : 'text-[var(--kn-brand)]'}`}
                    >
                      <AppIcon name="bell" className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="グループ設定を開く"
                      onClick={() => chatDrawerSettingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                      className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5" aria-hidden="true">
                        <circle cx="12" cy="12" r="3" />
                        <path d="m19.4 15 .1.1 1.4 1.1-1.5 2.6-1.7-.7a8 8 0 0 1-1.6.9l-.3 1.8h-3l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.7-1.5-2.6 1.4-1.1a7 7 0 0 1 0-1.9l-1.4-1.1 1.5-2.6 1.7.7a8 8 0 0 1 1.6-.9l.3-1.8h3l.3 1.8a8 8 0 0 1 1.6.9l1.7-.7 1.5 2.6-1.4 1.1a7 7 0 0 1 0 1.9Z" />
                      </svg>
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto no-scrollbar px-3 py-2 space-y-3">
                  <div className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)]">
                    <div className="flex flex-col items-center gap-2 min-w-0 text-center">
                      <GroupAvatarTile
                        memberNames={activeRoom.memberNames}
                        members={activeRoom.members}
                        category={activeRoom.category}
                        coverImageUrl={activeRoom.coverImageUrl}
                        myName={myName}
                        myDoodleIdx={myDoodleIdx}
                        myAvatarUrl={myAvatarUrl}
                        compact
                        showBadge={false}
                      />
                      <div className="min-w-0 w-full">
                        <div className="text-[15px] font-bold text-ink-primary truncate">{activeRoom.title}</div>
                        <div className="text-[12px] text-[var(--kn-text-muted)] truncate">{activeRoom.campusSpot || activeRoom.category}</div>
                      </div>
                    </div>
                  </div>
                  <section className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)]">共有メディア</h3>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                    </div>
                    {activeRoomSortedMessages.some((message) => message.mediaType === 'image' && Boolean(message.mediaUrl)) ? (
                      <div className="grid grid-cols-4 gap-1.5">
                        {activeRoomSortedMessages.filter((message) => message.mediaType === 'image' && Boolean(message.mediaUrl)).slice(-4).reverse().map((message) => {
                          const drawerImageUrl = resolveChatMediaDisplayUrl(message.mediaUrl, resolvedOpenChatMediaMap);
                          return (
                            <button key={message.id} type="button" aria-label="共有写真を見る" onClick={() => { setChatDrawerOpen(false); void openOpenChatMediaBubble(message); }} className="aspect-square min-w-0 overflow-hidden rounded-xl bg-[var(--kn-surface-subtle)]">
                              {drawerImageUrl ? (
                                <Image src={drawerImageUrl} alt={message.fileName || '共有写真'} width={120} height={120} unoptimized className="h-full w-full object-cover" />
                              ) : (
                                <div className="h-full w-full flex items-center justify-center text-[11px] text-[var(--kn-text-muted)]">画像</div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="py-2 text-center text-[12px] text-[var(--kn-text-muted)]">共有された写真はありません</p>
                    )}
                  </section>
                  <section className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)]">今後の日程</h3>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                    </div>
                    {(activeRoom.schedules ?? []).filter((schedule) => schedule.status === 'open').length ? (
                      <div className="space-y-2">
                        {(activeRoom.schedules ?? []).filter((schedule) => schedule.status === 'open').slice(0, 2).map((schedule) => (
                          <div key={schedule.id} className="rounded-xl bg-[var(--kn-surface-subtle)] p-2.5 min-w-0">
                            <div className="truncate text-[12px] font-semibold text-[var(--kn-text-primary)]">{schedule.title}</div>
                            <div className="truncate text-[11px] text-[var(--kn-text-muted)]">{schedule.dateMonth}{schedule.dateDay}日({schedule.dateWeekday}) · {schedule.timeLabel}</div>
                          </div>
                        ))}
                      </div>
                    ) : <p className="py-1 text-center text-[12px] text-[var(--kn-text-muted)]">今後の日程はありません</p>}
                    <button type="button" disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)} onClick={() => { setToolSchTitle(''); setToolSchLoc(''); setChatDrawerOpen(false); setChatToolModal('schedule'); }} className="w-full rounded-xl bg-[#191F28] px-3 py-3 text-[13px] font-bold text-white disabled:opacity-50">＋ 日程を作成</button>
                  </section>
                  <section className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)]">進行中の投票</h3>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                    </div>
                    {(activeRoom.polls ?? []).filter((poll) => !poll.closed).length ? (
                      <div className="space-y-2">
                        {(activeRoom.polls ?? []).filter((poll) => !poll.closed).slice(0, 2).map((poll) => (
                          <div key={poll.id} className="rounded-xl bg-[var(--kn-surface-subtle)] p-2.5 min-w-0 text-[12px] font-semibold text-[var(--kn-text-primary)] break-words">{poll.question}</div>
                        ))}
                      </div>
                    ) : <p className="py-1 text-center text-[12px] text-[var(--kn-text-muted)]">進行中の投票はありません</p>}
                    <button type="button" disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)} onClick={() => { setToolPollQ(''); setToolPollOpts(['', '', '']); setChatDrawerOpen(false); setChatToolModal('poll'); }} className="w-full rounded-xl bg-[#191F28] px-3 py-3 text-[13px] font-bold text-white disabled:opacity-50">＋ 投票を作成</button>
                  </section>
                  <div ref={chatDrawerSettingsRef} className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2">
                    <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">トーク設定</div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!mutedGroupRoomIds.includes(activeRoom.id)}
                      onClick={() => toggleGroupMute(activeRoom.id)}
                      className="w-full py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap"
                    >
                      <span>通知設定</span>
                      <span className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${mutedGroupRoomIds.includes(activeRoom.id) ? 'bg-[#E5E8EB]' : 'bg-[#03B26C]'}`}>
                        <span className={`w-[22px] h-[22px] rounded-full bg-white transition-transform ${mutedGroupRoomIds.includes(activeRoom.id) ? 'translate-x-0' : 'translate-x-[18px]'}`} />
                      </span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={pinnedGroupRoomIds.includes(activeRoom.id)}
                      onClick={() => toggleGroupPin(activeRoom.id)}
                      className="w-full py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap"
                    >
                      <span>ピン留め</span>
                      <span className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${pinnedGroupRoomIds.includes(activeRoom.id) ? 'bg-[#03B26C]' : 'bg-[#E5E8EB]'}`}>
                        <span className={`w-[22px] h-[22px] rounded-full bg-white transition-transform ${pinnedGroupRoomIds.includes(activeRoom.id) ? 'translate-x-[18px]' : 'translate-x-0'}`} />
                      </span>
                    </button>
                    {activeRoom.joined && !isGroupAutoArchived(activeRoom) && onShareToFeed && (
                      <button
                        type="button"
                        onClick={() => {
                          setChatDrawerOpen(false);
                          setActiveRoomId(null);
                          onShareToFeed(activeRoom);
                        }}
                        className="w-full py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap"
                      >
                        <span className="inline-flex items-center gap-2">
                          <span>フィードに共有</span>
                        </span>
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setChatDrawerOpen(false);
                        requestShareGroupInvite(activeRoom);
                      }}
                      className="w-full py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap"
                    >
                      <span>友だちに共有</span><AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                    </button>
                    <WallpaperChoices scope={wallpaperScope} room={activeRoom.id} value={activeRoomWallpaper} change={setActiveRoomWallpaper} toast={onToast} />
                    <button type="button" onClick={() => roomWallpaperInputRef.current?.click()} className="w-full py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap">
                      <span>トーク背景を変更</span>
                      <span className="flex items-center gap-1 text-[12px] font-medium text-[var(--kn-text-secondary)]">{backgroundName(activeRoomWallpaper)}<AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" /></span>
                    </button>
                    {activeRoomWallpaper && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!saveChatWallpaper(wallpaperScope, activeRoom.id, null)) { onToast?.('背景を保存できませんでした'); return; }
                          setActiveRoomWallpaper(null);
                        }}
                        className="w-full py-2 text-left text-[12px] font-semibold text-[var(--kn-text-secondary)] smooth-tap"
                      >
                        背景をデフォルトに戻す
                      </button>
                    )}
                    {isClubManager(activeRoom) && (
                      <button
                        type="button"
                        onClick={() => {
                          setChatDrawerOpen(false);
                          setManagerRoomId(activeRoom.id);
                        }}
                        className="w-full py-3.5 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap"
                      >
                        <span className="inline-flex items-center gap-2">
                          <span>マネージャー管理</span>
                        </span>
                        <span className="inline-flex items-center gap-2">
                          {(activeRoom.pendingRequests?.length ?? 0) > 0 && (
                            <span className="px-2 py-0.5 kn-tag bg-[var(--kn-status-danger)] text-white font-num">
                              申請 {activeRoom.pendingRequests?.length}
                            </span>
                          )}
                          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Quick Shortcuts Grid — Always Even 2-Col Pairs */}
                  <div className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2">
                    <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">ショートカット</div>
                    <input
                      ref={roomWallpaperInputRef}
                      type="file"
                      accept={UNIVERSAL_IMAGE_ACCEPT}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || !activeRoom) return;
                        void openImagePreview(
                          file,
                          async (edited) => {
                            try {
                              const dataUrl = await processChatWallpaperFile(edited[0]);
                              if (!saveChatWallpaper(wallpaperScope, activeRoom.id, dataUrl)) { onToast?.('背景を保存できませんでした'); return; }
                              setActiveRoomWallpaper(dataUrl);
                            } catch {
                              onToast?.('画像の読み込みに失敗しました');
                            }
                          },
                          {
                            title: 'トーク背景の調整',
                            defaultAspect: 'original',
                            defaultMaxSide: 1280,
                          }
                        );
                      }}
                    />
                    {(() => {
                      const tileButtons: React.ReactNode[] = [];
                      if (!activeRoom.isHost && activeRoom.joined) {
                        tileButtons.push(
                          <button
                            key="manner"
                            type="button"
                            disabled={Boolean(activeRoom.ratedByMe)}
                            onClick={() => setShowMannerPicker((v) => !v)}
                            className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] disabled:opacity-45 text-left flex items-center justify-between transition smooth-tap"
                          >
                            <span className="truncate">{activeRoom.ratedByMe ? 'マナー評価済' : 'マナー評価'}</span>
                            <AppIcon name="star" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)] shrink-0" />
                          </button>
                        );
                      }
                      if (isClubManager(activeRoom) && !isGroupAutoArchived(activeRoom)) {
                        tileButtons.push(
                          <label
                            key="cover"
                            className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] cursor-pointer flex items-center justify-between transition smooth-tap"
                          >
                            <span className="truncate">{roomCoverUploading ? '変更中...' : '代表画像を変更'}</span>
                            <AppIcon name="camera" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)] shrink-0" />
                            <input
                              type="file"
                              accept={UNIVERSAL_IMAGE_ACCEPT}
                              disabled={roomCoverUploading || saving}
                              onChange={(e) => {
                                const f = e.target.files?.[0] ?? null;
                                e.target.value = '';
                                if (f) handleUpdateRoomCover(activeRoom, f);
                              }}
                              className="hidden"
                            />
                          </label>
                        );
                      }
                      if (tileButtons.length % 2 === 1) {
                        tileButtons.push(
                          <button
                            key="search-chat"
                            type="button"
                            onClick={() => {
                              setChatDrawerOpen(false);
                              setChatSearchOpen(true);
                            }}
                            className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] text-left flex items-center justify-between transition smooth-tap"
                          >
                            <span className="truncate">トーク内検索</span>
                            <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)] shrink-0" />
                          </button>
                        );
                      }
                      return <div className="grid grid-cols-2 gap-2">{tileButtons}</div>;
                    })()}

                    {showMannerPicker && !activeRoom.ratedByMe && (
                      <div className="pt-1 flex flex-wrap gap-1.5 anim-fade">
                        {MANNER_FEEDBACK_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleRateManner(activeRoom.id, opt.id)}
                            className={`px-3 py-1.5 kn-control text-[12px] font-semibold transition ${
                              opt.positive
                                ? 'bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {(() => {
                    const chatParticipants: Array<{ id: string; name: string; doodleIdx?: number; avatarUrl?: string | null; campusMeta: string; role: ClubMemberRole }> = (activeRoom.members && activeRoom.members.length > 0
                      ? activeRoom.members
                      : activeRoom.memberNames.map((name, index) => ({
                          id: `chat_member_${index}`,
                          name,
                          avatarUrl: null,
                          campusMeta: '在学生',
                          role: (index === 0 ? 'manager' : 'member') as ClubMemberRole,
                        }))
                    ).slice();
                    const roomMyName = myName.trim() || activeRoom.myClubProfile?.nickname.trim() || 'あなた';
                    const selfAliases = new Set([myName.trim(), activeRoom.myClubProfile?.nickname.trim()].filter(Boolean));
                    const selfIsInMembership = chatParticipants.some(
                      (member) => selfAliases.has(member.name) || (remoteUserId && member.id === remoteUserId)
                    );
                    if (!selfIsInMembership && activeRoom.joined) {
                      chatParticipants.unshift({
                        id: 'chat_self',
                        name: roomMyName,
                        avatarUrl: myAvatarUrl,
                        campusMeta: '自分',
                        role: 'member' as ClubMemberRole,
                      });
                    }
                    const expanded = expandedChatParticipantsRoomId === activeRoom.id;
                    const visibleParticipants = expanded ? chatParticipants : chatParticipants.slice(0, 6);
                    return (
                      <section className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2.5" aria-label="参加メンバー">
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-semibold text-[var(--kn-text-primary)]">メンバー <span className="tabular-nums">{chatParticipants.length}</span></span>
                          {isClubManager(activeRoom) && (
                            <span className="inline-flex items-center rounded-[5px] bg-brand px-2 py-0.5 text-[11px] font-bold text-white">管理者</span>
                          )}
                        </div>
                        <div className="divide-y divide-[var(--kn-bg)] rounded-[18px] bg-[var(--kn-surface)] overflow-hidden px-1">
                          {visibleParticipants.map((member) => {
                            const isSelf = selfAliases.has(member.name) || member.name === roomMyName || Boolean(remoteUserId && member.id === remoteUserId);
                            const avatar = isSelf
                              ? { doodleIdx: myDoodleIdx, photoUrl: myAvatarUrl }
                              : resolveCampusMemberAvatar(
                                  member.name,
                                  myName,
                                  myDoodleIdx,
                                  myAvatarUrl,
                                  activeRoomPeerHints,
                                  { id: member.id, doodleIdx: member.doodleIdx, avatarUrl: member.avatarUrl }
                                );
                            return (
                              <button
                                key={member.id}
                                type="button"
                                disabled={isSelf || !onOpenMemberProfile || !member.id}
                                onClick={() => {
                                  if (!isSelf && onOpenMemberProfile) {
                                    setChatDrawerOpen(false);
                                    onOpenMemberProfile(member.id, member.name);
                                  }
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2.5 text-left hover:bg-[var(--kn-surface-subtle)] disabled:hover:bg-transparent transition-colors"
                              >
                                <UserAvatar doodleIdx={avatar.doodleIdx} customPhotoUrl={member.avatarUrl ?? avatar.photoUrl} sizeClass="w-9 h-9" />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-[13px] font-bold text-ink-primary">{isSelf ? roomMyName : member.name}</span>
                                    {isSelf && <span className="shrink-0 kn-tag bg-[#FFFFFF] px-1.5 py-0.5 text-[var(--kn-text-secondary)]">自分</span>}
                                    {member.role === 'manager' && <span className="inline-flex items-center rounded-[5px] bg-brand px-2 py-0.5 text-[11px] font-bold text-white shrink-0">マネージャー</span>}
                                    {member.role === 'sub_manager' && <span className="inline-flex items-center rounded-[5px] kn-chat-sub-manager px-2 py-0.5 text-[11px] font-bold shrink-0">副マネージャー</span>}
                                  </div>
                                  <div className="truncate text-[11px] text-[var(--kn-text-muted)]">{member.campusMeta}</div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                        {chatParticipants.length > 6 && (
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => setExpandedChatParticipantsRoomId(expanded ? null : activeRoom.id)}
                            className="w-full py-1 text-[12px] font-semibold text-[var(--kn-text-muted)] smooth-tap"
                          >
                            {expanded ? '閉じる' : 'メンバーをすべて表示'}
                          </button>
                        )}
                      </section>
                    );
                  })()}
                </div>

                {activeRoom.joined && (
                  <div className="p-3 shrink-0 mx-3 mb-3 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)]">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setChatDrawerOpen(false);
                        setPendingConfirm({
                          title: 'グループから退出しますか？',
                          message: `「${activeRoom.title}」から退出します。あとから再参加できます。`,
                          confirmLabel: '退出する',
                          danger: true,
                          onConfirm: () => {
                            setPendingConfirm(null);
                            handleLeaveRoom(activeRoom.id);
                          },
                        });
                      }}
                      className="w-full py-3 rounded-[12px] text-[13px] font-bold text-[#D22030] hover:bg-[#FFEEEE] transition smooth-tap"
                    >
                      グループから退出
                    </button>
                  </div>
                )}
              </aside>
            </div>

            {/* Chat Action Tool Bottom Sheet (Schedule / Lightning / Poll / Manager Notice) */}
            {chatToolModal && (
              <div ref={chatToolSheet.overlayRef} className={getExpandableSheetOverlayClass(chatToolSheet.isFullscreen, 'z-30')}>
                <div
                  onClick={chatToolSheet.animateClose}
                  className="absolute inset-0 bg-black/40 anim-fade"
                />
                <div
                  ref={chatToolSheet.sheetRef}
                  {...chatToolSheet.bodyHandlers}
                  className={`${getExpandableSheetFrameClass(chatToolSheet.isFullscreen, chatToolSheet.hasSheetInteracted, 'h-[76dvh]')} shadow-[var(--kn-shadow-sheet)]`}
                >
                  <div
                    ref={chatToolSheet.headerDragZoneRef}
                    {...chatToolSheet.headerHandlers}
                    className="px-5 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
                  >
                    <SheetGrabberBar grabberProps={chatToolSheet.grabberProps} isFullscreen={chatToolSheet.isFullscreen} />
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-[16px] font-bold text-[var(--kn-text-primary)] tracking-tight">
                        {chatToolModal === 'lightning'
                          ? '突発集合を立てる'
                          : chatToolModal === 'schedule'
                            ? '新しい日程を作る'
                            : chatToolModal === 'poll'
                              ? 'グループ投票を作成'
                              : isClubManager(activeRoom)
                                ? 'マネージャーお知らせ'
                                : 'グループのお知らせ'}
                      </h4>
                      <button
                        type="button"
                        aria-label="閉じる"
                        onClick={chatToolSheet.animateClose}
                        className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
                      >
                        <AppIcon name="close" className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div
                    ref={chatToolSheet.scrollRef}
                    className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 py-4 flex flex-col gap-4 ${
                      chatToolSheet.isFullscreen ? 'pb-5' : 'safe-sheet-pb'
                    }`}
                  >

                  {(chatToolModal === 'schedule' || chatToolModal === 'lightning') && (
                    <div className="flex-1 flex flex-col gap-4">
                      <ScheduleFormFields
                        title={toolSchTitle}
                        onChangeTitle={setToolSchTitle}
                        titlePlaceholder="タイトル"
                        dateMonth={toolSchMonth}
                        onChangeDateMonth={setToolSchMonth}
                        dateDay={toolSchDay}
                        onChangeDateDay={setToolSchDay}
                        dateWeekday={toolSchWeekday}
                        onChangeDateWeekday={setToolSchWeekday}
                        timeLabel={toolSchTime}
                        onChangeTimeLabel={setToolSchTime}
                        maxParticipants={toolSchMax}
                        onChangeMaxParticipants={setToolSchMax}
                        location={toolSchLoc}
                        onChangeLocation={setToolSchLoc}
                      />
                      <button
                        type="button"
                        disabled={!toolSchTitle.trim()}
                        onClick={() => {
                          handleCreateScheduleOrLightning(
                            activeRoom,
                            {
                              title: toolSchTitle.trim(),
                              dateMonth: toolSchMonth,
                              dateDay: toolSchDay,
                              dateWeekday: toolSchWeekday,
                              timeLabel: toolSchTime.trim() || '時間相談',
                              location: toolSchLoc.trim() || activeRoom.campusSpot,
                              maxParticipants: toolSchMax,
                              kind: chatToolModal === 'lightning' ? 'lightning' : 'schedule',
                            },
                            true
                          );
                          setChatToolModal(null);
                        }}
                        className="mt-auto shrink-0 w-full h-[50px] rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:bg-[var(--kn-surface-subtle)] disabled:text-[var(--kn-text-muted)] smooth-tap"
                      >
                        トークに投稿して募集する
                      </button>
                    </div>
                  )}

                  {chatToolModal === 'poll' && (
                    <div className="flex-1 flex flex-col gap-3">
                      <input
                        type="text"
                        maxLength={60}
                        value={toolPollQ}
                        onChange={(e) => setToolPollQ(e.target.value)}
                        placeholder="質問を入力"
                        className={`w-full rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] px-4 font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition ${
                          chatToolSheet.isFullscreen ? 'py-3.5 text-[15px]' : 'py-2.5 text-[13px]'
                        }`}
                      />
                      <div className="space-y-2">
                        {toolPollOpts.map((opt, idx) => (
                          <input
                            key={idx}
                            type="text"
                            value={opt}
                            onChange={(e) =>
                              setToolPollOpts((prev) =>
                                prev.map((v, i) => (i === idx ? e.target.value : v))
                              )
                            }
                            placeholder={`選択肢 ${idx + 1}`}
                            className={`w-full rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] px-3.5 text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition ${
                              chatToolSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
                            }`}
                          />
                        ))}
                        {toolPollOpts.length < 5 && (
                          <button
                            type="button"
                            onClick={() => setToolPollOpts((prev) => [...prev, ''])}
                            className="text-[12px] font-bold text-[var(--kn-text-primary)] hover:underline px-1"
                          >
                            ＋ 選択肢を追加
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!toolPollQ.trim() || toolPollOpts.filter((o) => o.trim()).length < 2}
                        onClick={() => {
                          handleCreatePoll(activeRoom, toolPollQ, toolPollOpts);
                          setChatToolModal(null);
                        }}
                        className="mt-auto shrink-0 w-full h-[50px] rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold disabled:opacity-40 smooth-tap"
                      >
                        投票をトークに送信
                      </button>
                    </div>
                  )}

                  {chatToolModal === 'notice' && (
                    isClubManager(activeRoom) ? (
                      <div className="flex-1 flex flex-col gap-3">
                        <textarea
                          rows={chatToolSheet.isFullscreen ? 10 : 4}
                          maxLength={220}
                          value={toolNoticeDraft}
                          onChange={(e) => setToolNoticeDraft(e.target.value)}
                          placeholder="お知らせを入力"
                          className={`w-full rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] p-4 text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] resize-none transition ${
                            chatToolSheet.isFullscreen ? 'flex-1 min-h-[200px] text-[15px] leading-relaxed' : 'text-[13px]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            handleSaveManagerSettings(activeRoom, {
                              title: activeRoom.title,
                              description: activeRoom.description,
                              campusSpot: activeRoom.campusSpot,
                              targetConditionLabel: activeRoom.targetConditionLabel || '全学部歓迎',
                              maxMembers: activeRoom.maxMembers,
                              isUnlimited: Boolean(activeRoom.isUnlimited || activeRoom.maxMembers === 0),
                              joinApprovalRequired: Boolean(activeRoom.joinApprovalRequired),
                              recruitmentClosed: Boolean(activeRoom.recruitmentClosed),
                              pinnedAnnouncement: toolNoticeDraft.trim() || null,
                              circleBadge: activeRoom.circleBadge ?? null,
                            });
                            setChatToolModal(null);
                          }}
                          className="mt-auto shrink-0 w-full h-[50px] rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold smooth-tap"
                        >
                          お知らせを固定保存する
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] border-0 text-[13px] text-[var(--kn-text-primary)] leading-relaxed whitespace-pre-wrap break-words">
                          {activeRoom.pinnedAnnouncement?.trim() || '現在、固定されたお知らせはありません。'}
                        </div>
                        <button
                          type="button"
                          onClick={() => setChatToolModal(null)}
                          className="w-full py-2.5 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
                        >
                          閉じる
                        </button>
                      </div>
                    )
                  )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </ModalPortal>
      )}

      {/* Slim 3-Section Club Home / Detail View */}
      {detailRoom && (
        <ModalPortal>
          <ClubDetailView
            room={detailRoom}
            myName={myName}
            myFaculty={myFaculty}
            myYear={myYear}
            myDoodleIdx={myDoodleIdx}
            myAvatarUrl={myAvatarUrl}
            isManager={isClubManager(detailRoom)}
            hasPendingRequest={(detailRoom.pendingRequests ?? []).some(
              (r) => (remoteUserId && r.userId === remoteUserId) || r.name === (myName.trim() || 'あなた')
            )}
            canShare={canShare}
            onBack={() => setDetailRoomId(null)}
            onOpenChat={() => openRoomChat(detailRoom)}
            onRequestJoin={() => handleDirectJoin(detailRoom)}
            onLeaveClub={() =>
              setPendingConfirm({
                title: 'グループから退出しますか？',
                message: `「${detailRoom.title}」から退出します。あとから再参加できます。`,
                confirmLabel: '退出する',
                danger: true,
                onConfirm: () => {
                  setPendingConfirm(null);
                  handleLeaveRoom(detailRoom.id);
                },
              })
            }
            onOpenManager={() => setManagerRoomId(detailRoom.id)}
            onToggleInterest={() => handleToggleClubInterest(detailRoom)}
            onShareClub={() => requestShareGroupInvite(detailRoom)}
            onReportClub={() => {
              const targetId = detailRoom.id;
              setReportedGroupIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
              setDetailRoomId(null);
              if (remoteUserId && isRemoteGroupUuid(targetId)) {
                void reportCampusGroup(targetId)
                  .then((res) => {
                    setRemoteGroups((prev) =>
                      prev.map((r) =>
                        r.id === targetId
                          ? { ...r, reportCount: res.reportCount, isBlinded: res.isBlinded }
                          : r
                      )
                    );
                    onToast?.(
                      res.isBlinded
                        ? '通報が3件に達したため、この募集を非表示にしました。'
                        : 'この募集を通報しました。運営が確認します。'
                    );
                  })
                  .catch((err) => {
                    setReportedGroupIds((prev) => prev.filter((id) => id !== targetId));
                    onToast?.(campusGroupError(err));
                  });
              } else {
                onToast?.('この募集を通報しました。');
              }
            }}
            onCreateSchedule={(input) => handleCreateScheduleOrLightning(detailRoom, input, true)}
            onToggleJoinSchedule={(scheduleId) => handleToggleJoinSchedule(detailRoom, scheduleId)}
            onToggleEndSchedule={(scheduleId) => handleToggleEndSchedule(detailRoom, scheduleId)}
            onOpenMemberProfile={onOpenMemberProfile}
            onRefresh={manualRefreshGroups}
          />
        </ModalPortal>
      )}

      {/* Manager Control Console Modal (Strictly Manager-Only) */}
      {managerRoom && isClubManager(managerRoom) && (
        <ClubManagerModal
          room={managerRoom}
          myUserId={remoteUserId ?? undefined}
          myName={myName}
          myDoodleIdx={myDoodleIdx}
          myAvatarUrl={myAvatarUrl}
          saving={saving}
          coverUploading={roomCoverUploading}
          coverError={roomCoverError}
          onClose={() => {
            setRoomCoverError(null);
            setManagerRoomId(null);
          }}
          onSaveSettings={(patch) => handleSaveManagerSettings(managerRoom, patch)}
          onUpdateCoverFile={(file) => handleUpdateRoomCover(managerRoom, file)}
          onChangeMemberRole={(memberId, role) => handleChangeMemberRole(managerRoom, memberId, role)}
          onRemoveMember={(memberId) => handleRemoveMember(managerRoom, memberId)}
          onApproveJoinRequest={(reqId) => handleApproveJoinRequest(managerRoom, reqId)}
          onRejectJoinRequest={(reqId) => handleRejectJoinRequest(managerRoom, reqId)}
          onArchiveClub={() => handleArchiveClub(managerRoom)}
          onDeleteClub={() => handleDeleteClub(managerRoom)}
        />
      )}

      {pendingConfirm && (
        <ConfirmDialog
          open
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          danger={pendingConfirm.danger}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={pendingConfirm.onConfirm}
        />
      )}

      {imagePreviewTask && (
        <ImageUploadPreviewModal
          files={imagePreviewTask.files}
          options={imagePreviewTask.options}
          onConfirm={confirmImagePreview}
          onCancel={closeImagePreview}
        />
      )}
    </div>
  );
}
