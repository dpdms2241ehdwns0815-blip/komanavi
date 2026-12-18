'use client';
import { GroupAvatarTile } from './GroupAvatarTile';
import { CampusGroupOverlays } from './CampusGroupOverlays';
import { CampusGroupChatRoomView } from './CampusGroupChatRoomView';
import type { ChatLightboxItem } from '@/components/chat/ChatPhotoLightbox';
import { useCampusGroupRoom } from '@/hooks/useCampusGroupRoom';
import { CachedNativeImg } from '@/components/CachedImage';
import { groupSchedule } from '@/lib/groupSchedule';
import { meetupDate } from '@/lib/meetupDate';
import { useDraftText } from '@/hooks/useDraftText';
import {
  isDirectPlayableMediaUrl,
  resolveChatMediaDisplayUrl,
  useResolvedChatMediaState,
} from '@/hooks/useResolvedChatMediaUrls';
import { getChatWallpaperSystemColors } from '@/lib/chatWallpaper';
import { useReplySwipe } from '@/components/chat/MessageActions';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { Share } from '@capacitor/share';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { ChatFloatingDatePill, ChatInlineDateDivider } from '@/components/ChatFloatingDatePill';
import { ChatEmojiPicker } from '@/components/chat/ChatEmojiPicker';
import { prewarmPrivateChatThumbsFromDisk } from '@/lib/media/mediaUploadClient';
import { getStandaloneEmojiSizeClass, isStandaloneEmojiMessage } from '@/lib/chatEmoji';
import { setActiveForegroundGroupRoom } from '@/lib/pushNavigation';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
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
import { GROUP_FILTERS, type GroupFilter, groupTopic, MIN_MIXED_GENDER_GROUP_MEMBERS, applyMannerFeedback, buildDefaultCampusGroups, formatLastConversationLabel, getCircleBadgeClass, isDemoCampusGroupId, isGroupAutoArchived, loadCampusGroups, loadClubExtrasMap, mergeClubExtras, rankCampusGroupsForStudent, saveCampusGroups, saveClubExtrasMap, validateCampusGroupDraft, type CampusGroupCategory, type CampusGroupGenderPolicy, type CampusGroupRoom, type CampusOpenChatMessage, type CircleBadgeConfig, type CircleBadgeTone, type ClubExtrasData, type ClubMeetupSchedule, type ClubMemberRole, type ClubPoll, type MannerFeedbackId } from '@/lib/campusGroups';
import { loadChatWallpaper } from '@/lib/chatWallpaper';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import type { KomaProfile } from '@/types/komanavi';
import { campusGroupError, deleteCampusGroup, fetchCampusGroupMessages, fetchCampusGroups, sendCampusGroupSystemEvent, updateCampusGroup, uploadGroupCoverImage } from '@/lib/campusGroupService';
import { loadCachedGroupRooms, mergeCachedMessageList, readCachedGroupMessagesSync, readCachedGroupRoomsSync, removeCachedGroupRoom, saveCachedGroupMessages, saveCachedGroupRooms } from '@/lib/localChatStore';
import { supabase } from '@/lib/supabase';
import { cleanSearchInput } from '@/lib/searchInput';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { hapticLight } from '@/lib/haptics';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { AppIcon } from '@/components/AppIcon';
import { UserAvatar } from '@/components/UserAvatar';
import {
  resolveKomaMemberAvatar as resolveCampusMemberAvatar,
  type KomaAvatarPeerHint,
} from '@/components/koma/komaShared';
import { ModalPortal } from '@/components/ModalPortal';
import { useExpandableSheet } from '@/lib/useSwipeToClose';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { IS_DEMO_SEED_ENABLED, mergeQaDemoById } from '@/data/seedCore';
import {
  computeReadDelayMs,
  computeTypingDelayMs,
  generateQaGroupMemberReply,
  pickQaGroupPulseMessage,
} from '@/lib/qaLiveSimulation';
import { ChatSentPhotoThumb, ChatUploadingPhotoBubble } from '@/components/chat/ChatUploadingPhotoBubble';
import { CHAT_DISPATCH_PHASE_PCT, formatFileSizeLabel, getChatMediaSignedUrl } from '@/lib/chatMediaService';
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
  const [openChatMeetupPin, setOpenChatMeetupPin] = useState<{ label: string; lat: number; lng: number } | null>(null);
  const openChatComposerFocusRef = useRef<(() => void) | null>(null);
  const openChatTapRef = useRef<{ id: string; time: number } | null>(null);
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

  const currentRemoteRoomId = remoteGroups.some(
    (group) => group.id === activeRoomId && group.joined && clubExtrasMap[group.id]?.joinedOverride !== false
  )
    ? activeRoomId
    : null;
  const {
    remoteTypingPeers, remoteMessages, setRemoteMessages, remoteOptimisticMsgs, setRemoteOptimisticMsgs,
    openChatSendTypingRef, openChatRecording, openChatRecordSec, openChatPlayingVoiceId, setOpenChatPlayingVoiceId,
    openChatLongPressTimerRef, openChatLongPressTriggeredRef,
    openChatVoiceSpeed, setOpenChatVoiceSpeed, openChatAudioElRef, openChatUploadingPhotos, setOpenChatUploadingPhotos,
    appendRichOpenChatMessage, handleRetryOpenChatMessage, handleSendOpenChat, handleSendOpenChatAttachment,
    startOpenChatVoiceRecording, stopOpenChatVoiceRecording, toggleOpenChatVoicePlay,
  } = useCampusGroupRoom({
    activeRoomId, readRemoteUserId, currentRemoteRoomId, refreshKey, setRefreshKey, setChatError,
    setTgAttachTab, setOpenChatReplyTarget, setOpenChatContextMenuMsgId, setOpenChatViewerMedia,
    setOpenChatMeetupPin,
    getRoomContext: () => ({
      activeRoom, myName, myFaculty, myYear, remoteUserId, isRemoteGroupUuid, onToast, remoteGroups, groups,
      persistLocalOnly, isGroupAutoArchived, openChatReplyTarget, setOpenChatReplyTarget, setTgAttachTab,
      canUseLocalDemoGroups, practice, generateQaGroupMemberReply, computeReadDelayMs, computeTypingDelayMs,
      setQaTypingGroupPeers, setLocalGroups, uni, saveCampusGroups, getOpenChatReplyPreview,
    }),
  });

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

  const chatRoomViewValues = { AppIcon, CHAT_DISPATCH_PHASE_PCT, CachedNativeImg, ChatFloatingDatePill, ChatInlineDateDivider, ChatSentPhotoThumb, ChatUploadingPhotoBubble, GroupAvatarTile, ModalPortal, OPEN_CHAT_QUICK_REACTIONS, OPEN_CHAT_WAVE_BARS, OpenChatComposer, UserAvatar, actionError, activeRoom, activeRoomPeerHints, activeRoomSortedMessages, activeRoomWallpaper, blockedUserSet, chatDrawerAsideRef, chatDrawerBackdropRef, chatDrawerOpen, chatDrawerSettingsRef, chatEndRef, chatError, chatNowMs, chatScrollRef, chatSearchOpen, chatSearchQuery, chatSwipeRef, chatToolDrag, chatToolModal, chatToolSheet, computeMessageClusters, currentRemoteRoomId, drawerSwipeRef, expandedChatParticipantsRoomId, floatingDateLabel, floatingDateVisible, formatChatBubbleTime, formatChatDateDividerLabel, formatFileSizeLabel, getChatDateBucketKey, getChatMediaSignedUrl, getOpenChatReplyPreview, getStandaloneEmojiSizeClass, handleChatScroll, handleChatTouchMove, handleCreatePoll, handleCreateScheduleOrLightning, handleDirectJoin, handleLeaveRoom, handleRateManner, handleRetryOpenChatMessage, handleSaveManagerSettings, handleSendOpenChat, handleSendOpenChatAttachment, handleToggleJoinSchedule, handleUpdateRoomCover, handleVotePoll, hapticLight, isAndroidNativeApp, isClubManager, isDirectPlayableMediaUrl, isGroupAutoArchived, isOpenChatNearBottom, isOpenChatNearBottomRef, isStandaloneEmojiMessage, jumpOpenChatSearchMatch, mutedGroupRoomIds, myAvatarUrl, myDoodleIdx, myName, onBlockUser, onOpenMemberProfile, onShareToFeed, onToast, openChatAudioElRef, openChatComposerFocusRef, openChatContextMenuMsgId, openChatEffectiveLimit, openChatHighlightedMsgId, openChatLocallyBlockedIds, openChatLongPressTimerRef, openChatLongPressTriggeredRef, openChatMediaFailedMap, openChatMediaProgressMap, openChatMeetupPin, openChatMsgRefs, openChatNewCount, openChatPlayingVoiceId, openChatPrependAnchorRef, openChatProgrammaticScrollUntilRef, openChatRecordSec, openChatRecording, openChatReplyTarget, openChatSearchIdx, openChatSearchMatchIds, openChatSearchMatchSet, openChatSendTypingRef, openChatTapRef, openChatTypingPeer, openChatUploadingPhotos, openChatUserScrolledUpRef, openChatViewerMedia, openChatVoiceSpeed, openImagePreview, openOpenChatMediaBubble, parseMeetupText, pinOpenChatMessageAsAnnouncement, pinnedGroupRoomIds, pinnedOpenChatMsgIdsRef, practice, remoteUserId, replySwipe, requestShareGroupInvite, resolveCampusMemberAvatar, resolveChatMediaDisplayUrl, resolvedOpenChatMediaMap, retryOpenChatMediaRef, roomCoverUploading, roomWallpaperInputRef, saveMediaUrlFile, saving, scrollOpenChatToBottom, scrollToOpenChatMessage, setActiveRoomId, setActiveRoomWallpaper, setChatDrawerOpen, setChatSearchOpen, setChatSearchQuery, setChatToolModal, setDetailRoomId, setExpandedChatParticipantsRoomId, setIsOpenChatNearBottom, setManagerRoomId, setOpenChatContextMenuMsgId, setOpenChatLocallyBlockedIds, setOpenChatMeetupPin, setOpenChatNewCount, setOpenChatReplyTarget, setOpenChatUploadingPhotos, setOpenChatViewerMedia, setOpenChatVisibleLimit, setOpenChatVoiceSpeed, setPendingConfirm, setShowMannerPicker, setTgAttachTab, setToolNoticeDraft, setToolPollOpts, setToolPollQ, setToolSchDay, setToolSchLoc, setToolSchMax, setToolSchMonth, setToolSchTime, setToolSchTitle, setToolSchWeekday, showMannerPicker, startOpenChatVoiceRecording, stopOpenChatVoiceRecording, tgAttachTab, toggleGroupMute, toggleGroupPin, toggleOpenChatReaction, toggleOpenChatVoicePlay, toolNoticeDraft, toolPollOpts, toolPollQ, toolSchDay, toolSchLoc, toolSchMax, toolSchMonth, toolSchTime, toolSchTitle, toolSchWeekday, uni, userId, wallpaperScope };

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

<CampusGroupOverlays scope="create" values={{ coverUploading, createOpen, createScrollElRef, createSheet, createStep, formError, handleCreateGroup, handleNextCreateStep, handleSelectCreateCover, myAvatarUrl, myDisplayTag, myDoodleIdx, myName, newApprovalRequired, newCat, newCircleBadgeEnabled, newCircleBadgeLabel, newCircleBadgeTone, newCoverImageUrl, newDesc, newMaxMembers, newMaxMembersInput, newSchedule, newSpot, newTargetCondition, newTitle, newUnlimited, saving, setCreateOpen, setCreateStep, setFormError, setNewApprovalRequired, setNewCat, setNewCircleBadgeEnabled, setNewCircleBadgeLabel, setNewCircleBadgeTone, setNewDesc, setNewMaxMembers, setNewMaxMembersInput, setNewSchedule, setNewSpot, setNewTargetCondition, setNewTitle, setNewUnlimited }} />

      {/* Karrot-Style Persistent Club Group Chat Modal */}
      <CampusGroupChatRoomView values={chatRoomViewValues} />
<CampusGroupOverlays scope="late" values={{ canShare, closeImagePreview, confirmImagePreview, coverUploading, detailRoom, handleApproveJoinRequest, handleArchiveClub, handleChangeMemberRole, handleCreateScheduleOrLightning, handleDeleteClub, handleDirectJoin, handleLeaveRoom, handleRejectJoinRequest, handleRemoveMember, handleSaveManagerSettings, handleToggleClubInterest, handleToggleEndSchedule, handleToggleJoinSchedule, handleUpdateRoomCover, imagePreviewTask, isClubManager, isRemoteGroupUuid, managerRoom, manualRefreshGroups, myAvatarUrl, myDoodleIdx, myFaculty, myName, myYear, onOpenMemberProfile, onToast, openRoomChat, pendingConfirm, remoteUserId, requestShareGroupInvite, roomCoverError, roomCoverUploading, saving, setDetailRoomId, setManagerRoomId, setPendingConfirm, setRemoteGroups, setReportedGroupIds, setRoomCoverError }} />
    </div>
  );
}
