'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { ChatFloatingDatePill, ChatInlineDateDivider } from '@/components/ChatFloatingDatePill';
import { ChatEmojiPicker } from '@/components/chat/ChatEmojiPicker';
import { getStandaloneEmojiSizeClass, isStandaloneEmojiMessage } from '@/lib/chatEmoji';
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
import { createSystemChatEvent } from '@/lib/chatMessageEnvelope';
import {
  formatChatBubbleTime,
  formatChatDateDividerLabel,
  getChatDateBucketKey,
} from '@/lib/chatTimestamp';
import { useChatClockTick, useChatFloatingDate } from '@/lib/useChatFloatingDate';
import {
  CAMPUS_GROUP_CATEGORIES,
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
import type { KomaProfile } from '@/types/komanavi';
import {
  campusGroupError,
  fetchCampusGroupMessages,
  fetchCampusGroups,
  sendCampusGroupMessage,
  sendCampusGroupSystemEvent,
  subscribeCampusGroupRealtime,
  updateCampusGroup,
  uploadGroupCoverImage,
} from '@/lib/campusGroupService';
import { supabase } from '@/lib/supabase';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { hapticLight } from '@/lib/haptics';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { AppIcon } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { UserAvatar } from '@/components/UserAvatar';
import { resolveKomaMemberAvatar as resolveCampusMemberAvatar } from '@/components/koma/komaShared';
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
import { formatFileSizeLabel, getChatMediaSignedUrl, uploadChatMediaFile } from '@/lib/chatMediaService';
import { parseMeetupText } from '@/lib/meetupMessage';
import { isAndroidNativeApp, saveMediaUrlFile } from '@/lib/nativeFileSaver';
import { resolvePublicAppOrigin } from '@/lib/appUrl';
import type { UniversityName } from '@/types/komanavi';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isRemoteGroupUuid = (groupId: string): boolean => UUID_PATTERN.test(groupId);
const OPEN_CHAT_QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥'] as const;
const OPEN_CHAT_WAVE_BARS = [35, 65, 90, 50, 80, 40, 95, 70, 55, 85, 45, 75, 60, 40];

/** 10 cute text-free pastel gradient & illustration default group cover icons */
const GROUP_CUTE_DEFAULT_COVERS: string[] = [
  // 1. Peach-Sky Pastel Clouds & Sparkles
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FFE4E6"/><stop offset="55%" stop-color="#E8F3FF"/><stop offset="100%" stop-color="#E8F3FF"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><circle cx="242" cy="82" r="38" fill="#FEF08A" fill-opacity="0.78"/><circle cx="122" cy="186" r="46" fill="#FFFFFF" fill-opacity="0.9"/><circle cx="174" cy="168" r="54" fill="#FFFFFF" fill-opacity="0.92"/><circle cx="222" cy="192" r="40" fill="#FFFFFF" fill-opacity="0.88"/><rect x="92" y="176" width="156" height="56" rx="28" fill="#FFFFFF" fill-opacity="0.92"/><path d="M84 86l6 14 14 6-14 6-6 14-6-14-14-6 14-6z" fill="#FFFFFF" fill-opacity="0.95"/></svg>')}`,
  // 2. Mint-Cream Gentle Hills & Sunbeams
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#DCFCE7"/><stop offset="55%" stop-color="#FEF9C3"/><stop offset="100%" stop-color="#E8F3FF"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><circle cx="232" cy="90" r="42" fill="#FDE047" fill-opacity="0.72"/><path d="M0 232Q95 168 188 214T320 198V320H0Z" fill="#A7F3D0" fill-opacity="0.72"/><path d="M0 264Q120 212 220 248T320 236V320H0Z" fill="#FFFFFF" fill-opacity="0.76"/><circle cx="88" cy="112" r="18" fill="#FFFFFF" fill-opacity="0.65"/></svg>')}`,
  // 3. Lavender-Blush Floating Glass Orbs
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#EDE9FE"/><stop offset="50%" stop-color="#FCE7F3"/><stop offset="100%" stop-color="#FFEDD5"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><circle cx="110" cy="134" r="64" fill="#FFFFFF" fill-opacity="0.58"/><circle cx="212" cy="186" r="70" fill="#FBCFE8" fill-opacity="0.55"/><circle cx="188" cy="96" r="34" fill="#DDD6FE" fill-opacity="0.75"/><circle cx="122" cy="218" r="24" fill="#FFFFFF" fill-opacity="0.68"/></svg>')}`,
  // 4. Sage-Matcha Cozy Curves
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ECFDF5"/><stop offset="100%" stop-color="#D1FAE5"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><circle cx="160" cy="160" r="88" fill="#FFFFFF" fill-opacity="0.55"/><path d="M108 192C108 134 158 98 214 106C212 162 168 206 108 192Z" fill="#6EE7B7" fill-opacity="0.7"/><circle cx="96" cy="98" r="16" fill="#FDE68A" fill-opacity="0.85"/><circle cx="236" cy="222" r="22" fill="#A7F3D0" fill-opacity="0.75"/></svg>')}`,
  // 5. Sunset Coral & Serene Waves
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FDE68A"/><stop offset="55%" stop-color="#FECDD3"/><stop offset="100%" stop-color="#DDD6FE"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><circle cx="160" cy="148" r="56" fill="#FFFFFF" fill-opacity="0.72"/><path d="M0 218Q80 192 160 218T320 218V320H0Z" fill="#3182F6" fill-opacity="0.52"/><path d="M0 248Q90 224 180 248T320 244V320H0Z" fill="#FFFFFF" fill-opacity="0.68"/></svg>')}`,
  // 6. Baby Blue Moonlight & Twinkles
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#E8F3FF"/><stop offset="100%" stop-color="#E8F3FF"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><path d="M188 86A66 66 0 1 0 242 194A54 54 0 1 1 188 86Z" fill="#FEF08A" fill-opacity="0.92"/><path d="M98 118l7 16 16 7-16 7-7 16-7-16-16-7 16-7z" fill="#FFFFFF" fill-opacity="0.92"/><circle cx="238" cy="108" r="10" fill="#FFFFFF" fill-opacity="0.85"/><circle cx="96" cy="230" r="14" fill="#FFFFFF" fill-opacity="0.7"/></svg>')}`,
  // 7. Butter-Cream Petal Bloom
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FEFCE8"/><stop offset="100%" stop-color="#FEF08A"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><g fill="#FFFFFF" fill-opacity="0.88"><circle cx="160" cy="112" r="34"/><circle cx="206" cy="146" r="34"/><circle cx="188" cy="198" r="34"/><circle cx="132" cy="198" r="34"/><circle cx="114" cy="146" r="34"/></g><circle cx="160" cy="160" r="28" fill="#FBBF24" fill-opacity="0.85"/></svg>')}`,
  // 8. Sakura Mist & Floating Petals
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FFF1F2"/><stop offset="100%" stop-color="#FBCFE8"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><ellipse cx="122" cy="126" rx="28" ry="18" transform="rotate(-28 122 126)" fill="#FFFFFF" fill-opacity="0.86"/><ellipse cx="198" cy="142" rx="32" ry="20" transform="rotate(24 198 142)" fill="#FFFFFF" fill-opacity="0.82"/><ellipse cx="156" cy="204" rx="30" ry="18" transform="rotate(-12 156 204)" fill="#F9A8D4" fill-opacity="0.58"/><circle cx="238" cy="84" r="18" fill="#FFFFFF" fill-opacity="0.65"/></svg>')}`,
  // 9. Periwinkle Aurora & Diamond Prism
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#E8F3FF"/><stop offset="50%" stop-color="#E8F3FF"/><stop offset="100%" stop-color="#E8F3FF"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><circle cx="160" cy="160" r="96" fill="#FFFFFF" fill-opacity="0.34"/><polygon points="160,78 228,160 160,242 92,160" fill="#FFFFFF" fill-opacity="0.72"/><polygon points="160,108 202,160 160,212 118,160" fill="#E8F3FF" fill-opacity="0.45"/></svg>')}`,
  // 10. Warm Oatmilk & Soft Caramel Rings
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FAF6F0"/><stop offset="100%" stop-color="#FDE6D2"/></linearGradient></defs><rect width="320" height="320" rx="56" fill="url(#g)"/><circle cx="160" cy="160" r="82" fill="#FFFFFF" fill-opacity="0.72"/><circle cx="160" cy="160" r="56" fill="#FED7AA" fill-opacity="0.56"/><circle cx="160" cy="160" r="30" fill="#FFFFFF" fill-opacity="0.88"/><circle cx="88" cy="86" r="14" fill="#FFFFFF" fill-opacity="0.75"/></svg>')}`,
];

function GroupAvatarTile({
  memberNames,
  category,
  coverImageUrl,
  myName,
  myDoodleIdx,
  compact = false,
}: {
  memberNames: string[];
  category: CampusGroupCategory;
  coverImageUrl?: string | null;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  compact?: boolean;
  showBadge?: boolean;
}) {
  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => {
    setCoverFailed(false);
  }, [coverImageUrl]);

  // Never use a member's uploaded profile photo as a group's default cover thumbnail
  const avatars = memberNames
    .slice(0, 4)
    .map((m) => resolveCampusMemberAvatar(m, myName, myDoodleIdx, null));
  const hasCover = Boolean(coverImageUrl && !coverFailed);

  const frameCls = compact
    ? 'relative w-9 h-9 rounded-[12px] bg-[#F2F4F6] overflow-hidden shrink-0 flex items-center justify-center'
    : 'relative w-14 h-14 rounded-[18px] bg-[#F2F4F6] overflow-hidden shrink-0 flex items-center justify-center';

  return (
    <div className={frameCls}>
      {hasCover && coverImageUrl ? (
        <Image
          src={coverImageUrl}
          alt={`${category} グループ代表画像`}
          fill
          sizes={compact ? '36px' : '56px'}
          className="object-cover"
          onError={() => setCoverFailed(true)}
        />
      ) : (
        <div className={`w-full h-full flex items-center justify-center ${compact ? 'p-0.5' : 'p-1.5'}`}>
          {avatars.length <= 1 ? (
            <UserAvatar
              doodleIdx={avatars[0]?.doodleIdx ?? myDoodleIdx}
              sizeClass={compact ? 'w-7 h-7' : 'w-10 h-10'}
            />
          ) : avatars.length === 2 ? (
            <div className="relative w-full h-full">
              <div className="absolute top-0.5 left-0.5 rounded-full ring-2 ring-[#F2F4F6]">
                <UserAvatar
                  doodleIdx={avatars[0].doodleIdx}
                  sizeClass={compact ? 'w-5 h-5' : 'w-7 h-7'}
                />
              </div>
              <div className="absolute bottom-0.5 right-0.5 rounded-full ring-2 ring-[#F2F4F6]">
                <UserAvatar
                  doodleIdx={avatars[1].doodleIdx}
                  sizeClass={compact ? 'w-5 h-5' : 'w-7 h-7'}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-0.5 place-items-center w-full h-full">
              {avatars.slice(0, 4).map((av, idx) => (
                <UserAvatar
                  key={idx}
                  doodleIdx={av.doodleIdx}
                  sizeClass={compact ? 'w-3.5 h-3.5' : 'w-5.5 h-5.5'}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ParticipantAvatarStrip({
  memberNames,
  myName,
  myDoodleIdx,
  myAvatarUrl,
}: {
  memberNames: string[];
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
        const av = resolveCampusMemberAvatar(m, myName, myDoodleIdx, myAvatarUrl);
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
          className="text-[11px] font-bold text-[#71717A] tracking-[0.12em] pl-0.5 leading-none select-none shrink-0"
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
  onToast?: (msg: string) => void;
}

interface OpenChatComposerProps {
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
  const [chatDraft, setChatDraft] = useState('');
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
    onSend(clean, () => {
      setChatDraft((current) => (current.trim() === clean ? '' : current));
      setEmojiOpen(false);
    });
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
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-full bg-[#FFFFFF] shadow-[var(--kn-shadow-sm)]">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#111111] animate-pulse" />
            <span className="font-num text-[12px] font-bold text-[#111111]">録音中 {recordSec}s</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onStopVoiceRecording(false)}
              className="px-3 py-1 rounded-full bg-[#F4F4F5] text-[11px] font-semibold text-[#71717A]"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={() => onStopVoiceRecording(true)}
              className="w-8 h-8 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold flex items-center justify-center"
            >
              ↑
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-end gap-1.5 px-2 py-1.5 rounded-[28px] bg-[#FFFFFF] shadow-[var(--kn-shadow-sm)]">
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setEmojiOpen(false);
              onOpenAttachTab('gallery');
            }}
            aria-label="写真・カメラ"
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
              tgAttachTab === 'gallery' ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] text-[#111111]'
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
              tgAttachTab === 'file' ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] text-[#111111]'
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
              tgAttachTab === 'location' ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] text-[#111111]'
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
            className="flex-1 bg-transparent px-1.5 py-1.5 text-[13.5px] leading-[1.4] text-[#111111] placeholder:text-[#8E8E93] outline-none resize-none max-h-[110px]"
          />
          <button
            ref={emojiTriggerRef}
            type="button"
            aria-label="絵文字を開く"
            onClick={() => setEmojiOpen((v) => !v)}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap ${
              emojiOpen ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A] hover:bg-[#F4F4F5]'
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
              className="w-8 h-8 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold flex items-center justify-center shrink-0 smooth-tap"
            >
              ↑
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartVoiceRecording}
              aria-label="ボイスメッセージ"
              className="w-8 h-8 rounded-full bg-[#F4F4F5] hover:bg-[#E4E4E7] text-[#111111] flex items-center justify-center shrink-0 smooth-tap"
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
  onToast,
}: CampusGroupsAndOpenChatProps) {
  const remoteUserId = !practice && supabase ? userId : null;
  const canUseLocalDemoGroups = IS_DEMO_SEED_ENABLED && !isGuest;
  const [qaTypingGroupPeers, setQaTypingGroupPeers] = useState<Record<string, string>>({});
  const [remoteTypingPeers, setRemoteTypingPeers] = useState<Record<string, string>>({});
  const openChatSendTypingRef = useRef<((senderName: string, isTyping: boolean) => void) | null>(null);
  const [localGroups, setLocalGroups] = useState<CampusGroupRoom[]>(() => {
    if (practice) return buildDefaultCampusGroups(uni);
    const stored = loadCampusGroups(uni, canUseLocalDemoGroups);
    if (canUseLocalDemoGroups) {
      return mergeQaDemoById(stored, buildDefaultCampusGroups(uni));
    }
    return stored.filter((group) => !isDemoCampusGroupId(group.id) && (group.joined || group.isHost));
  });
  const [remoteGroups, setRemoteGroups] = useState<CampusGroupRoom[]>([]);
  const [remoteMessages, setRemoteMessages] = useState<{ groupId: string; messages: CampusOpenChatMessage[] } | null>(null);
  const [remoteOptimisticMsgs, setRemoteOptimisticMsgs] = useState<Record<string, CampusOpenChatMessage[]>>({});
  const [groupError, setGroupError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const showGroupsSkeleton = useDelayedLoading(Boolean(remoteUserId && !loaded));
  const [refreshKey, setRefreshKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [catFilter, setCatFilter] = useState<'すべて' | CampusGroupCategory>('すべて');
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
  const [detailRoomId, setDetailRoomId] = useState<string | null>(null);
  const [managerRoomId, setManagerRoomId] = useState<string | null>(null);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const groupMuteStorageKey = `komanavi_group_chat_mutes_v1_${uni}_${userId || 'guest'}`;
  const groupPinStorageKey = `komanavi_group_chat_pins_v1_${uni}_${userId || 'guest'}`;
  const [mutedGroupRoomIds, setMutedGroupRoomIds] = useState<string[]>([]);
  const [pinnedGroupRoomIds, setPinnedGroupRoomIds] = useState<string[]>([]);
  const [expandedChatParticipantsRoomId, setExpandedChatParticipantsRoomId] = useState<string | null>(null);
  const chatDrawerAsideRef = useRef<HTMLElement | null>(null);
  const chatDrawerSettingsRef = useRef<HTMLDivElement | null>(null);
  const chatDrawerBackdropRef = useRef<HTMLDivElement | null>(null);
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
  useOverlayLock(Boolean(openChatContextMenuMsgId), () => setOpenChatContextMenuMsgId(null));
  useDismissOnOutside(
    Boolean(openChatContextMenuMsgId),
    () => setOpenChatContextMenuMsgId(null),
    { ignoreSelectors: ['[data-openchat-context-menu]'], dismissOnScroll: true }
  );
  const [openChatViewerMedia, setOpenChatViewerMedia] = useState<{
    url?: string;
    fileName?: string;
    mimeType?: string;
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
  const [toolSchMonth, setToolSchMonth] = useState('12月');
  const [toolSchDay, setToolSchDay] = useState('10');
  const [toolSchWeekday, setToolSchWeekday] = useState('木');
  const [toolSchTime, setToolSchTime] = useState('13:00〜14:30（3限）');
  const [toolSchLoc, setToolSchLoc] = useState('');
  const [toolSchMax, setToolSchMax] = useState(6);
  const [toolPollQ, setToolPollQ] = useState('');
  const [toolPollOpts, setToolPollOpts] = useState<string[]>(['', '', '']);
  const [toolNoticeDraft, setToolNoticeDraft] = useState('');
  const [clubExtrasMap, setClubExtrasMap] = useState<Record<string, ClubExtrasData>>(() =>
    practice ? {} : loadClubExtrasMap(uni)
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [showMannerPicker, setShowMannerPicker] = useState(false);
  const [showCoverSettings, setShowCoverSettings] = useState(false);
  const [newApprovalRequired, setNewApprovalRequired] = useState(false);
  const [newTargetCondition, setNewTargetCondition] = useState('');
  const [newCircleBadgeEnabled, setNewCircleBadgeEnabled] = useState(false);
  const [newCircleBadgeLabel, setNewCircleBadgeLabel] = useState('新歓中');
  const [newCircleBadgeTone, setNewCircleBadgeTone] = useState<CircleBadgeTone>('green');

  // Create form state (default mixed_3plus with capacity >= 3; 2-person mixed forbidden)
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCat, setNewCat] = useState<CampusGroupCategory>('勉強・試験');
  const [newSpot, setNewSpot] = useState('');
  const [newSchedule, setNewSchedule] = useState('');
  const [newPolicy, setNewPolicy] = useState<CampusGroupGenderPolicy>('mixed_3plus');
  const [newMaxMembers, setNewMaxMembers] = useState<number>(6);
  const [newUnlimited, setNewUnlimited] = useState<boolean>(false);
  const [newCoverImageUrl, setNewCoverImageUrl] = useState<string | null>(
    GROUP_CUTE_DEFAULT_COVERS[0]
  );
  const [coverUploading, setCoverUploading] = useState(false);
  const [roomCoverUploading, setRoomCoverUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const openChatMsgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [openChatHighlightedMsgId, setOpenChatHighlightedMsgId] = useState<string | null>(null);
  const [openChatSearchIdx, setOpenChatSearchIdx] = useState(0);
  const isOpenChatNearBottomRef = useRef(true);
  const openChatUserScrolledUpRef = useRef(false);
  const [isOpenChatNearBottom, setIsOpenChatNearBottom] = useState(true);
  const [openChatNewCount, setOpenChatNewCount] = useState(0);
  const openChatPrependAnchorRef = useRef<{ prevScrollHeight: number; prevScrollTop: number } | null>(null);
  const openChatPrevRoomKeyRef = useRef<string>('');
  const openChatPrevTailMsgIdRef = useRef<string | null>(null);
  const scrollOpenChatToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const scroller = chatScrollRef.current;
    if (!scroller) return;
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
  const scrollToOpenChatMessage = useCallback((id: string) => {
    const el = openChatMsgRefs.current[id];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setOpenChatHighlightedMsgId(id);
    window.setTimeout(() => setOpenChatHighlightedMsgId(null), 1300);
  }, []);
  const chatNowMs = useChatClockTick();
  const catDrag = useHorizontalDragScroll();
  const subFilterDrag = useHorizontalDragScroll();
  const createCoverDrag = useHorizontalDragScroll();
  const createCatDrag = useHorizontalDragScroll();
  const joinedDrag = useHorizontalDragScroll();
  const chatToolDrag = useHorizontalDragScroll();
  const createSheet = useExpandableSheet({ onClose: () => setCreateOpen(false) });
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
    if (!remoteUserId) {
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
      const incoming = await fetchCampusGroups(uni, remoteUserId, controller.signal);
      setRemoteGroups((previous) => {
        const outsideList = previous.find(
          (room) => room.id === activeRoomId && !incoming.some((item) => item.id === room.id)
        );
        return outsideList ? [...incoming, outsideList] : incoming;
      });
      setGroupError(null);
      if (activeRoomId && incoming.some((r) => r.id === activeRoomId)) {
        const msgs = await fetchCampusGroupMessages(activeRoomId, remoteUserId, controller.signal);
        setRemoteMessages({ groupId: activeRoomId, messages: msgs });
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
    if (!remoteUserId) return;
    let request: AbortController | undefined;
    const refresh = async () => {
      if (document.hidden || request) return;
      const current = new AbortController();
      request = current;
      try {
        const incoming = await fetchCampusGroups(uni, remoteUserId, current.signal);
        if (current.signal.aborted) return;
        setRemoteGroups((previous) => {
          const outsideList = previous.find((room) => room.id === activeRoomId && !incoming.some((item) => item.id === room.id));
          return outsideList ? [...incoming, outsideList] : incoming;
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
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [activeRoomId, refreshKey, remoteUserId, uni]);

  const currentRemoteRoomId = remoteGroups.some((group) => group.id === activeRoomId) ? activeRoomId : null;
  useEffect(() => {
    if (!remoteUserId || !currentRemoteRoomId) {
      openChatSendTypingRef.current = null;
      return;
    }
    const controller = new AbortController();
    let loading = false;
    const refresh = async (force = false) => {
      if ((document.hidden && !force) || loading) return;
      loading = true;
      try {
        const messages = await fetchCampusGroupMessages(currentRemoteRoomId, remoteUserId, controller.signal);
        if (!controller.signal.aborted) {
          setRemoteMessages({ groupId: currentRemoteRoomId, messages });
          setRemoteOptimisticMsgs((prev) => {
            const pendingList = prev[currentRemoteRoomId];
            if (!pendingList || pendingList.length === 0) return prev;
            const remaining = pendingList.filter(
              (p) =>
                p.deliveryStatus === 'failed' ||
                !messages.some(
                  (m) =>
                    m.id === p.id ||
                    (m.isMe && m.text.trim() === p.text.trim())
                )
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
      userId: remoteUserId,
      onMessagesChanged: () => void refresh(true),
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
  }, [currentRemoteRoomId, refreshKey, remoteUserId]);

  useEffect(() => {
    if (externalOpenCreateSignal > 0) {
      setFormError(null);
      setNewCoverImageUrl((prev) => prev || GROUP_CUTE_DEFAULT_COVERS[0]);
      setCreateOpen(true);
      onConsumedCreate?.();
    }
  }, [externalOpenCreateSignal, onConsumedCreate]);

  useEffect(() => {
    if (!practice) {
      setClubExtrasMap(loadClubExtrasMap(uni));
    }
  }, [practice, uni]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(groupMuteStorageKey);
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      setMutedGroupRoomIds(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setMutedGroupRoomIds([]);
    }
  }, [groupMuteStorageKey]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(groupPinStorageKey);
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      setPinnedGroupRoomIds(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setPinnedGroupRoomIds([]);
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

  useEffect(() => {
    if (!externalOpenRoomId) return;
    const openResolvedRoom = (room: CampusGroupRoom) => {
      const merged = mergeClubExtras(room, clubExtrasMap[room.id]);
      if (externalOpenRoomMode === 'chat' && merged.joined) {
        setDetailRoomId(null);
        setActiveRoomId(room.id);
      } else {
        setDetailRoomId(room.id);
      }
    };
    const localHit = localGroups.find((g) => g.id === externalOpenRoomId);
    if (localHit) {
      openResolvedRoom(localHit);
      onClearExternalRoomId?.();
      return;
    }
    if (!remoteUserId) {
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
    void fetchCampusGroups(uni, remoteUserId, controller.signal, externalOpenRoomId).then(([room]) => {
      if (controller.signal.aborted) return;
      if (!room) {
        onToast?.('この募集は見つかりませんでした。');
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
  }, [canUseLocalDemoGroups, clubExtrasMap, externalOpenRoomId, externalOpenRoomMode, localGroups, onClearExternalRoomId, onToast, remoteUserId, uni]);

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
  useOverlayLock(createOpen, () => setCreateOpen(false));

  const persist = (next: CampusGroupRoom[]) => {
    setLocalGroups(next);
    if (!practice) {
      saveCampusGroups(uni, next, canUseLocalDemoGroups);
    }
  };
  const groups = [...remoteGroups, ...localGroups].map((room) =>
    mergeClubExtras(room, clubExtrasMap[room.id])
  );
  const selectedRoom = activeRoomId ? groups.find((g) => g.id === activeRoomId) ?? null : null;
  const activeRoom = (() => {
    if (!selectedRoom) return null;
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
        void updateCampusGroup('update_extras', groupId, sharedPatch as Record<string, unknown>).catch(() => {
          // Non-fatal: local clubExtrasMap retains state & next sync reconciles remote state
        });
      }
    }
  };

  const isClubManager = (room: CampusGroupRoom | null): boolean => {
    if (!room || !room.joined) return false;
    const myNick = (myName.trim() || room.myClubProfile?.nickname || '').trim();
    const members = room.members ?? [];
    if (members.length > 0) {
      if (!myNick) return false;
      return members.some(
        (m) => (m.role === 'manager' || m.role === 'sub_manager') && m.name === myNick
      );
    }
    return Boolean(room.isHost);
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

  useSystemBarOverride(
    Boolean(activeRoomKey),
    {
      topColor: activeRoomWallpaper ? '#FFFFFF' : '#E8F3FF',
      bottomColor: activeRoomWallpaper ? '#FFFFFF' : '#E8F3FF',
    },
    {
      topColor: activeRoomWallpaper ? '#1C202B' : '#192231',
      bottomColor: activeRoomWallpaper ? '#1C202B' : '#151C29',
    }
  );
  useSystemBarOverride(
    Boolean(openChatViewerMedia),
    { topColor: '#09090B', bottomColor: '#09090B', dark: true }
  );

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
        const raf = window.requestAnimationFrame(() => scrollOpenChatToBottom('smooth'));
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
    catFilter === 'すべて' ? groups : groups.filter((g) => g.category === catFilter);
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
        try {
          await updateCampusGroup('update_extras', groupId, initialExtras as Record<string, unknown>);
        } catch {
          // Non-fatal fallback: client also mirrors shared extras locally below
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
        setActionError(message);
        onToast?.(message);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSelectCreateCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    setCoverUploading(true);
    try {
      const result = await uploadGroupCoverImage(file, remoteUserId, Boolean(remoteUserId));
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      setNewCoverImageUrl(result.url);
      onToast?.('代表画像を設定しました');
    } finally {
      setCoverUploading(false);
    }
  };

  const handleUpdateRoomCover = async (room: CampusGroupRoom, file: File | null) => {
    if (!isClubManager(room) || isGroupAutoArchived(room)) {
      onToast?.('代表画像の変更はマネージャーのみ行えます');
      return;
    }
    setRoomCoverUploading(true);
    try {
      let nextCoverUrl = '';
      if (file) {
        const uploaded = await uploadGroupCoverImage(file, remoteUserId, Boolean(remoteUserId));
        if (!uploaded.ok) {
          setActionError(uploaded.error);
          onToast?.(uploaded.error);
          return;
        }
        nextCoverUrl = uploaded.url;
      }

      if (remoteUserId && currentRemoteRoomId === room.id) {
        await performRemoteAction(
          'update_cover',
          room.id,
          { cover_image_url: nextCoverUrl },
          () => {
            setShowCoverSettings(false);
            onToast?.(nextCoverUrl ? '代表画像を更新しました' : '代表画像をデフォルトに戻しました');
          }
        );
        return;
      }

      const next = groups.map((g) =>
        g.id === room.id ? { ...g, coverImageUrl: nextCoverUrl || null } : g
      );
      persistLocalOnly(next);
      setShowCoverSettings(false);
      onToast?.(nextCoverUrl ? '代表画像を更新しました' : '代表画像をデフォルトに戻しました');
    } finally {
      setRoomCoverUploading(false);
    }
  };

  const handleSafetyCheckIn = (roomId: string) => {
    if (remoteUserId && isRemoteGroupUuid(roomId)) {
      void performRemoteAction('check_in', roomId, { message_id: crypto.randomUUID() }, () => onToast?.('安全チェックインを記録しました'));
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
                text: `${myName.trim() || 'あなた'}さんが無事合流チェックインを完了しました。`,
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
    onToast?.('安全チェックインを記録しました');
  };

  const handleRateManner = (roomId: string, feedbackId: MannerFeedbackId) => {
    void hapticLight();
    const opt = MANNER_FEEDBACK_OPTIONS.find((o) => o.id === feedbackId);
    if (remoteUserId && isRemoteGroupUuid(roomId)) {
      void performRemoteAction('rate', roomId, { feedback_code: feedbackId }, () => {
        setShowMannerPicker(false);
        onToast?.(`匿名フィードバック「${opt?.label || ''}」を反映しました`);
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
    onToast?.(`匿名フィードバック「${opt?.label || ''}」を反映しました`);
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
      const alreadyMem = existingMembers.some((m) => m.name === nick);
      const nextMembers = alreadyMem
        ? existingMembers
        : [
            ...existingMembers,
            {
              id: `mem_${Date.now()}`,
              name: nick,
              campusMeta: attrSummary || '在学生',
              preferredTime: 'いつでも',
              role: 'member' as ClubMemberRole,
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

      return {
        ...prev,
        joinedOverride: true,
        members: nextMembers,
        extraMessages: welcomeMsgs,
        removedMemberNames: (prev.removedMemberNames ?? []).filter((n) => n !== memberTag && n !== nick),
        myClubProfile: {
          nickname: nick,
          intro: '',
          preferredTime: 'いつでも',
        },
      };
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
      setDetailRoomId(null);
      setActiveRoomId(room.id);
      return;
    }
    const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
    if (!unlimited && room.memberNames.length >= room.maxMembers) {
      onToast?.('このグループは定員に達しています');
      return;
    }

    const nick = myName.trim() || 'あなた';
    if (room.joinApprovalRequired && !isClubManager(room)) {
      const attrSummary = [myFaculty || '在学生', myYear].filter(Boolean).join(' · ');
      updateClubExtras(room.id, (prev, base) => ({
        ...prev,
        pendingRequests: [
          ...(prev.pendingRequests ?? base.pendingRequests ?? []),
          {
            id: `req_${Date.now()}`,
            name: nick,
            campusMeta: attrSummary || '在学生',
            intro: 'よろしくお願いします！',
            preferredTime: 'いつでも',
            attributeSummary: attrSummary,
            requestedAt: 'たった今',
          },
        ],
      }));
      onToast?.('参加申請を送信しました（承認後にチャットへ入れます）');
      return;
    }

    if (remoteUserId && isRemoteGroupUuid(room.id)) {
      void performRemoteAction('join', room.id, undefined, () => {
        applyJoinClubUpdates(room);
        setDetailRoomId(null);
        setActiveRoomId(room.id);
        onToast?.(`「${room.title}」に参加しました`);
      });
      return;
    }

    applyJoinClubUpdates(room);
    setDetailRoomId(null);
    setActiveRoomId(room.id);
    onToast?.(`「${room.title}」に参加しました`);
  };

  const handleJoinAndOpen = (room: CampusGroupRoom) => {
    if (catDrag.didDrag()) return;
    setDetailRoomId(room.id);
  };

  const handleToggleClubInterest = (room: CampusGroupRoom) => {
    void hapticLight();
    updateClubExtras(room.id, (prev, base) => {
      const curInterested = prev.interestedByMe ?? base.interestedByMe ?? false;
      const curCount = prev.interestCount ?? base.interestCount ?? Math.max(2, base.memberNames.length);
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
                  ? `突発集合「${input.title}」を立てました！（${input.location} / ${input.timeLabel}）`
                  : `新しい予定「${input.title}」を作成しました！（${input.dateMonth}${input.dateDay}日(${input.dateWeekday}) ${input.timeLabel}）`,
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
    onToast?.(input.kind === 'lightning' ? '突発集合をトークに共有しました' : '新しい日程を作成しました');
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
    onToast?.('投票をトークルームに送信しました');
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
    onToast?.('掲示板に投稿しました');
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
    onToast?.('グループ設定を保存しました');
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
    onToast?.(
      role === 'manager'
        ? `${target.name}さんをマネージャーに任命しました`
        : role === 'sub_manager'
          ? `${target.name}さんを副マネージャーに任命しました`
          : `${target.name}さんを通常メンバーに変更しました`
    );
  };

  const handleRemoveMember = (room: CampusGroupRoom, memberId: string) => {
    if (!isClubManager(room)) return;
    const myNick = (myName.trim() || room.myClubProfile?.nickname || '').trim();
    const membersList = room.members ?? [];
    const target = membersList.find((m) => m.id === memberId);
    if (!target || target.name === myNick) return;
    const managerCount = membersList.filter((m) => m.role === 'manager').length;
    if (target.role === 'manager' && managerCount <= 1) return;
    setPendingConfirm({
      title: `${target.name}さんをグループから退出させますか？`,
      message: 'マネージャー権限による退会処理を実行します。',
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
          void sendCampusGroupSystemEvent({
            groupId: room.id,
            messageId: kickEv.id,
            kind: 'kick',
            actorName: target.name,
            text: kickEv.text,
          });
        }
        onToast?.(`${target.name}さんを退出させました`);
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
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      pendingRequests: (prev.pendingRequests ?? base.pendingRequests ?? []).filter((r) => r.id !== reqId),
      members: [
        ...(prev.members ?? base.members ?? []),
        {
          id: `mem_${Date.now()}`,
          name: req.name,
          campusMeta: req.campusMeta,
          intro: req.intro || undefined,
          preferredTime: req.preferredTime,
          role: 'member',
          verifiedLabel: '在学メール認証済',
          attributeSummary: req.attributeSummary,
          joinedAt: new Date().toISOString().slice(0, 10),
        },
      ],
      extraMessages: isRemote
        ? prev.extraMessages
        : [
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
    if (isRemote) {
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        messageId: appEv.id,
        kind: 'approve',
        actorName: req.name,
        text: appEv.text,
      });
    }
    onToast?.(`${req.name}さんの参加を承認しました`);
  };

  const handleRejectJoinRequest = (room: CampusGroupRoom, reqId: string) => {
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      pendingRequests: (prev.pendingRequests ?? base.pendingRequests ?? []).filter((r) => r.id !== reqId),
    }));
    onToast?.('参加申請を却下しました');
  };

  const handleArchiveClub = (room: CampusGroupRoom) => {
    setPendingConfirm({
      title: `「${room.title}」を運営終了にしますか？`,
      message: 'アーカイブ後は閲覧専用になり、新規メッセージや日程作成ができなくなります。',
      confirmLabel: '運営終了にする',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        setManagerRoomId(null);
        setActiveRoomId(null);
        setDetailRoomId(null);
        if (remoteUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(room.id)) {
          setRemoteGroups((prev) =>
            prev.map((g) => (g.id === room.id ? { ...g, archived: true, recruitmentClosed: true } : g))
          );
          void updateCampusGroup('archive', room.id).catch(() => {});
        } else if (!remoteUserId) {
          persistLocalOnly(groups.map((g) => (g.id === room.id ? { ...g, archived: true } : g)));
        }
        updateClubExtras(room.id, (prev) => ({ ...prev, recruitmentClosed: true }));
        onToast?.('グループを運営終了にしました');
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
        onToast?.(`「${room.title}」の招待リンクをコピーしました`);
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
        setActiveRoomId(null);
        setDetailRoomId(null);
        onToast?.('グループから退出しました');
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
    onToast?.('グループから退出しました');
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
    msgFields: Omit<CampusOpenChatMessage, 'id' | 'senderName' | 'senderMeta' | 'time' | 'createdAtIso' | 'isMe'>
  ) => {
    const sender = myName.trim() || room.myClubProfile?.nickname || 'あなた';
    const nowIso = new Date().toISOString();
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const msgId = isRemote ? generateClientMessageUuid() : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextMessage: CampusOpenChatMessage = {
      id: msgId,
      senderName: sender,
      senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
      time: 'たった今',
      createdAtIso: nowIso,
      isMe: true,
      deliveryStatus: isRemote ? 'sending' : 'sent',
      ...msgFields,
    };

    if (isRemote) {
      setRemoteOptimisticMsgs((prev) => ({
        ...prev,
        [room.id]: [...(prev[room.id] ?? []), nextMessage],
      }));
      void sendCampusGroupMessage({
        groupId: room.id,
        messageId: msgId,
        text: msgFields.text,
        extra: {
          mediaType: msgFields.mediaType,
          mediaUrl: msgFields.mediaUrl,
          fileName: msgFields.fileName,
          fileSize: msgFields.fileSize,
          mimeType: msgFields.mimeType,
          voiceDurationSec: msgFields.voiceDurationSec,
          replyToId: msgFields.replyToId,
          replyPreview: msgFields.replyPreview,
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
      });
      return;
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

  const handleSendOpenChatAttachment = (payload: TelegramChatAttachmentPayload) => {
    if (!activeRoom?.joined || isGroupAutoArchived(activeRoom)) return;
    const reply = openChatReplyTarget;
    appendRichOpenChatMessage(activeRoom, {
      text: payload.text,
      mediaType: payload.mediaType,
      mediaUrl: payload.mediaUrl,
      fileName: payload.fileName,
      fileSize: payload.fileSize,
      mimeType: payload.mimeType,
      voiceDurationSec: payload.voiceDurationSec,
      replyToId: reply?.id,
      replyPreview: getOpenChatReplyPreview(reply),
    });
    setOpenChatReplyTarget(null);
    setTgAttachTab(null);
  };

  const startOpenChatVoiceRecording = async () => {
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
      if (up.ok) mediaUrl = up.previewUrl;
    }
    handleSendOpenChatAttachment({
      text: `ボイスメッセージ (${dur}秒)`,
      mediaType: 'voice',
      mediaUrl,
      voiceDurationSec: dur,
    });
  };

  const openOpenChatMediaBubble = async (msg: CampusOpenChatMessage) => {
    void hapticLight();
    const resolvedUrl = msg.mediaUrl ? await getChatMediaSignedUrl(msg.mediaUrl) : undefined;
    setOpenChatViewerMedia({
      url: resolvedUrl,
      fileName: msg.fileName,
      mimeType: msg.mimeType,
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
    if (!activeRoom) return;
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
    updateClubExtras(activeRoom.id, (prev) => ({
      ...prev,
      pinnedAnnouncement: cleanNotice,
    }));
    setOpenChatContextMenuMsgId(null);
    onToast?.('お知らせに固定しました');
  };

  const handleCreateGroup = () => {
    setFormError(null);
    if (!newCoverImageUrl) {
      setFormError('グループの代表画像を設定してください（必須）。写真がない場合は「テーマカバーを使用」も選べます。');
      return;
    }
    const effectiveMax = newUnlimited ? 0 : newMaxMembers;
    const check = validateCampusGroupDraft({
      title: newTitle,
      description: newDesc,
      category: newCat,
      campusSpot: newSpot.trim() || 'キャンパス内',
      scheduleLabel: newSchedule.trim() || '随時・空きコマ',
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
    const cleanBadgeLabel = newCircleBadgeLabel.trim().slice(0, 14);
    const nextCircleBadge: CircleBadgeConfig | null =
      newCircleBadgeEnabled && cleanBadgeLabel
        ? { label: cleanBadgeLabel, tone: newCircleBadgeTone }
        : null;
    const initialExtras: ClubExtrasData = {
      joinedOverride: true,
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
          ...initialExtras,
        }));
      }
      setCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      setNewSpot('');
      setNewSchedule('');
      setNewTargetCondition('');
      setNewUnlimited(false);
      setNewApprovalRequired(false);
      setNewCircleBadgeEnabled(false);
      setNewCircleBadgeLabel('新歓中');
      setNewCircleBadgeTone('green');
      setNewCoverImageUrl(GROUP_CUTE_DEFAULT_COVERS[0]);
      setDetailRoomId(groupId);
      onToast?.(newUnlimited ? '定員無制限のグループを作成しました' : 'グループを作成しました');
    };
    if (remoteUserId) {
      const id = crypto.randomUUID();
      const isRemoteHttpCover = /^https?:\/\//i.test(newCoverImageUrl);
      const payload: Record<string, string | number> = {
        category: newCat,
        title: newTitle.trim(),
        description: newDesc.trim(),
        campus_spot: newSpot.trim() || 'キャンパス内',
        schedule_label: newSchedule.trim() || '随時・空きコマ',
        gender_policy: newPolicy,
        max_members: effectiveMax,
      };
      if (isRemoteHttpCover) {
        payload.cover_image_url = newCoverImageUrl;
      } else if (newCoverImageUrl) {
        initialExtras.coverImageUrlOverride = newCoverImageUrl;
      }
      const createdTitle = newTitle.trim();
      void performRemoteAction(
        'create',
        id,
        payload,
        () => {
          finishCreate(id, true);
          void sendCampusGroupSystemEvent({
            groupId: id,
            kind: 'create',
            actorName: myName.trim() || 'あなた',
            detail: createdTitle,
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
      scheduleLabel: newSchedule.trim() || '随時・空きコマ',
      genderPolicy: newPolicy,
      minMembers: newPolicy === 'mixed_3plus' ? MIN_MIXED_GENDER_GROUP_MEMBERS : 2,
      maxMembers: newUnlimited
        ? 0
        : newPolicy === 'mixed_3plus'
          ? Math.max(MIN_MIXED_GENDER_GROUP_MEMBERS, newMaxMembers)
          : newMaxMembers,
      isUnlimited: newUnlimited,
      coverImageUrl: newCoverImageUrl,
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
          text: `「${newTitle.trim()}」のグループを作成しました！日程や掲示板で自由に集合予定を立てましょう。`,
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
        buildDefaultCampusGroups(uni).filter((g) => catFilter === 'すべて' || g.category === catFilter),
        myFreeSlotLabels,
        myInterestTags
      )
    : [];
  const baseVisibleGroups = isGuestPreview && rankedGroups.length === 0 ? previewGroups : rankedGroups;
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleGroups = baseVisibleGroups.filter(({ group: room }) => {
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

  return (
    <div ref={rootRef} className="bg-[var(--kn-bg)] min-h-full w-full max-w-full">
      {/* Apple iOS Native Floating Search + Single-Tier Pill Controls */}
      <div
        className={`sticky top-0 z-30 bg-[var(--kn-bg)] transition-transform duration-200 ease-out motion-reduce:transition-none focus-within:translate-y-0 ${
          toolsHidden && !searchOpen ? '-translate-y-full' : ''
        }`}
      >
        {searchOpen && (
          <div className="mx-4 mb-2 relative flex items-center">
            <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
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
            {...catDrag.handlers}
            className="flex items-center gap-1.5 overflow-x-auto px-4 no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing"
          >
          {(['すべて', ...CAMPUS_GROUP_CATEGORIES] as const).map((cat) => {
            const active = catFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                aria-pressed={active}
                className={`px-3 min-h-[32px] rounded-full text-[12px] whitespace-nowrap shrink-0 transition-colors smooth-tap ${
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

      {/* Joined Group Chats Quick Access Strip */}
      {joinedRooms.length > 0 && !normalizedQuery && quickFilter === 'all' && (
        <div className="mx-3.5 mt-3.5 px-3.5 sm:px-4 py-3 kn-section-card space-y-2.5 overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">参加中のグループ</span>
            <span className="font-num text-[11.5px] font-bold text-[#3182F6]">{joinedRooms.length}</span>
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
                  setActiveRoomId(room.id);
                }}
                className="pl-1.5 pr-3 py-1 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:scale-[0.98] flex items-center gap-2 shrink-0 max-w-[290px] transition-colors smooth-tap"
              >
                <GroupAvatarTile
                  memberNames={room.memberNames}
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
            <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">{!normalizedQuery && quickFilter === 'all' && catFilter === 'すべて' ? 'まだグループがありません' : '該当するグループがありません'}</div>
            <p className="text-[12px] text-[var(--kn-text-secondary)] leading-relaxed">
              {!normalizedQuery && quickFilter === 'all' && catFilter === 'すべて'
                ? '最初のグループを作って、仲間を集めましょう。'
                : '条件を変えて、もう一度探してみてください。'}
            </p>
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
          <div className="space-y-2.5">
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
                    void hapticLight();
                    if (isPreviewRow) {
                      onToast?.('大学アカウントにログインするとグループに参加できます');
                      return;
                    }
                    handleJoinAndOpen(room);
                  }}
                  className="bg-[#FFFFFF] rounded-[20px] p-3 sm:p-4 hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-hover)] transition-colors cursor-pointer flex items-start gap-2.5 kn-press komanavi-list-item"
                >
                  <GroupAvatarTile
                    memberNames={room.memberNames}
                    category={room.category}
                    coverImageUrl={room.coverImageUrl}
                    myName={myName}
                    myDoodleIdx={myDoodleIdx}
                    myAvatarUrl={myAvatarUrl}
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <h3 className="min-w-0 text-[14px] font-bold tracking-[-0.015em] text-[#191F28] leading-snug">
                        <button type="button" className="max-w-full text-left line-clamp-2 [overflow-wrap:anywhere] focus-visible:outline-[var(--kn-border-focus)]">
                          {room.title}
                        </button>
                      </h3>
                      <span className="font-num text-[11px] font-medium text-[var(--kn-text-secondary)] shrink-0 pt-0.5">
                        {formatLastConversationLabel(room, chatNowMs)}
                      </span>
                    </div>

                    {descriptionText && (
                      <p className="text-[12.5px] text-[#4E5968] leading-[1.45] line-clamp-1 [overflow-wrap:anywhere]">
                        {descriptionText}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1 flex-wrap">
                        {room.recruitmentClosed ? (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[11px] font-semibold">
                            募集停止
                          </span>
                        ) : room.joined ? (
                          <span className="px-2 py-0.5 rounded-md bg-[#ECFDF5] text-[#047857] text-[11px] font-semibold">
                            参加中
                          </span>
                        ) : isFull ? (
                          <span className="px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#B91C1C] text-[11px] font-semibold">
                            満員
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-[#E5E8EB] text-[#191F28] text-[11px] font-semibold">
                            募集中
                          </span>
                        )}
                        {room.circleBadge?.label && (
                          <span className={`${getCircleBadgeClass(room.circleBadge.tone)} px-2 py-0.5 rounded-md text-[11px] font-semibold max-w-full [overflow-wrap:anywhere]`}>
                            {room.circleBadge.label}
                          </span>
                        )}
                        <span className="font-num text-[11px] font-medium text-[var(--kn-text-secondary)] [overflow-wrap:anywhere] min-w-0">
                          {room.campusSpot} · <span className="whitespace-nowrap">{unlimited ? `${room.memberNames.length}名` : `${room.memberNames.length}/${room.maxMembers}名`}</span>
                          {openScheduleCount > 0 ? ` · 予定${openScheduleCount}` : ''}
                        </span>
                        {matchedTags.length > 0 && (
                          <span className="text-[11px] font-semibold text-[#3182F6] [overflow-wrap:anywhere]">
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
                              setActiveRoomId(room.id);
                            }}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-full hover:opacity-85 transition-opacity smooth-tap"
                          >
                            <span className="crayon-green-badge px-3 py-1 rounded-full text-[11px] font-bold">トーク</span>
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
                              <AppIcon name="share" className="w-[30px] h-[30px] p-1 rounded-full bg-[#F2F4F6]" />
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <ParticipantAvatarStrip
                        memberNames={room.memberNames}
                        myName={myName}
                        myDoodleIdx={myDoodleIdx}
                        myAvatarUrl={myAvatarUrl}
                      />
                      <span className="text-[11px] text-[#6B7684] text-right ml-auto leading-[1.35] [overflow-wrap:anywhere] min-w-0">{room.scheduleLabel}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Group Modal (Strict 3+ rule for mixed-gender) */}
      {createOpen && (
        <ModalPortal>
          <div ref={createSheet.overlayRef} className={getExpandableSheetOverlayClass(createSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setCreateOpen(false)} className="absolute inset-0 bg-black/35 anim-fade" />
            <div
              ref={createSheet.sheetRef}
              {...createSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(createSheet.isFullscreen, createSheet.hasSheetInteracted, 'max-h-[88dvh]')}
            >
              <div
                ref={createSheet.headerDragZoneRef}
                {...createSheet.headerHandlers}
                className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={createSheet.grabberProps} isFullscreen={createSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)]">グループを作成</h3>
                    <p className="text-[11px] text-[var(--kn-text-secondary)]">日程・集合を自由に立てられるグループ</p>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setCreateOpen(false)}
                    className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div
                ref={createSheet.scrollRef}
                className={`flex-1 overflow-y-auto no-scrollbar p-5 flex flex-col gap-4 ${
                  createSheet.isFullscreen ? 'pb-5' : ''
                }`}
              >
                {/* KakaoTalk / Karrot Style Centered Cover Hero */}
                <div className="w-full min-w-0 flex flex-col items-center gap-2.5 pt-1 shrink-0">
                  <div className="relative">
                    <div className="w-20 h-20 rounded-[26px] overflow-hidden border border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)] flex items-center justify-center">
                      <GroupAvatarTile
                        memberNames={[myDisplayTag]}
                        category={newCat}
                        coverImageUrl={newCoverImageUrl}
                        myName={myName}
                        myDoodleIdx={myDoodleIdx}
                        myAvatarUrl={myAvatarUrl}
                      />
                    </div>
                    <label
                      aria-label={newCoverImageUrl ? '代表画像を変更' : '代表画像を設定'}
                      className="absolute -right-1.5 -bottom-1.5 w-8 h-8 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center shadow-[var(--kn-shadow-sm)] cursor-pointer smooth-tap"
                    >
                      <AppIcon name="camera" className="w-4 h-4" />
                      <input
                        type="file"
                        accept="image/*"
                        disabled={coverUploading}
                        onChange={(e) => void handleSelectCreateCover(e)}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <div className="w-full min-w-0 space-y-2">
                    <div className="flex items-center justify-center gap-2 text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                      <span>{coverUploading ? 'アップロード中...' : 'デフォルトカバーまたは写真を選択'}</span>
                    </div>
                    <div
                      {...createCoverDrag.handlers}
                      className="w-full min-w-0 flex items-center gap-2 overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing px-1.5 py-1.5"
                    >
                      {GROUP_CUTE_DEFAULT_COVERS.map((presetUrl, idx) => {
                        const selected = newCoverImageUrl === presetUrl;
                        return (
                          <button
                            key={idx}
                            type="button"
                            aria-label={`デフォルトカバー ${idx + 1}`}
                            onClick={() => {
                              setNewCoverImageUrl(presetUrl);
                              setFormError(null);
                            }}
                            className={`relative w-11 h-11 rounded-[14px] overflow-hidden shrink-0 transition smooth-tap ${
                              selected
                                ? 'ring-[2px] ring-[var(--kn-brand)] ring-offset-2 scale-105'
                                : 'opacity-75 hover:opacity-100 ring-1 ring-[var(--kn-border-subtle)]'
                            }`}
                          >
                            <Image src={presetUrl} alt="" fill unoptimized sizes="44px" draggable={false} className="object-cover" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Single-Row Category Selector */}
                <div
                  {...createCatDrag.handlers}
                  className="w-full min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing py-0.5 shrink-0"
                >
                  {CAMPUS_GROUP_CATEGORIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewCat(c)}
                      className={`px-3.5 py-1.5 rounded-full text-[11.5px] font-semibold shrink-0 transition smooth-tap ${
                        newCat === c
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>

                {/* Clean Title + Description Canvas */}
                <div
                  className={`rounded-2xl bg-[var(--kn-surface-subtle)] border border-transparent divide-y divide-[var(--kn-border-subtle)] overflow-hidden focus-within:border-[var(--kn-border-focus)] focus-within:bg-[var(--kn-surface)] transition flex flex-col ${
                    createSheet.isFullscreen ? 'flex-1 min-h-[200px]' : 'shrink-0'
                  }`}
                >
                  <input
                    type="text"
                    maxLength={48}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="グループ名（4〜48字 · 例: 放課後TOEIC会）"
                    className={`w-full bg-transparent px-4 font-bold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none shrink-0 ${
                      createSheet.isFullscreen ? 'py-4 text-[16px]' : 'py-3.5 text-[14.5px]'
                    }`}
                  />
                  <textarea
                    rows={createSheet.isFullscreen ? 6 : 3}
                    maxLength={260}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="どんな活動をするか紹介を書こう（8〜260字 · 恋愛・勧誘は禁止）"
                    className={`w-full bg-transparent px-4 py-3 text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] leading-[1.65] outline-none resize-none ${
                      createSheet.isFullscreen ? 'flex-1 min-h-[130px] text-[14.5px]' : 'text-[13px]'
                    }`}
                  />
                </div>

                {/* Grouped Settings Card */}
                <div className="rounded-2xl bg-[var(--kn-surface-subtle)] border-0 divide-y divide-[var(--kn-border-subtle)] overflow-hidden shrink-0">
                  <div className="grid grid-cols-2 divide-x divide-[var(--kn-border-subtle)]">
                    <div className="px-4 py-3 space-y-0.5">
                      <span className="block text-[11px] font-semibold text-[var(--kn-text-secondary)]">活動場所</span>
                      <input
                        type="text"
                        value={newSpot}
                        onChange={(e) => setNewSpot(e.target.value)}
                        placeholder="例: 中央図書館"
                        className="w-full bg-transparent text-[12.5px] font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
                      />
                    </div>
                    <div className="px-4 py-3 space-y-0.5">
                      <span className="block text-[11px] font-semibold text-[var(--kn-text-secondary)]">時間帯</span>
                      <input
                        type="text"
                        value={newSchedule}
                        onChange={(e) => setNewSchedule(e.target.value)}
                        placeholder={myFreeSlotLabels[0] ? `${myFreeSlotLabels[0]} 空きコマ` : '平日 昼休み'}
                        className="w-full bg-transparent text-[12.5px] font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
                      />
                    </div>
                  </div>

                  <div className="px-4 py-3 flex items-center gap-3">
                    <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)] shrink-0">対象</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={newTargetCondition}
                      onChange={(e) => setNewTargetCondition(e.target.value)}
                      placeholder="例: 全学部 · 1〜4回生歓迎"
                      className="flex-1 bg-transparent text-[12.5px] font-medium text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] text-right outline-none"
                    />
                  </div>

                  <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">参加構成</span>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-[11px] bg-[var(--kn-surface-hover)]">
                      <button
                        type="button"
                        onClick={() => {
                          setNewPolicy('mixed_3plus');
                          if (newMaxMembers < 3) setNewMaxMembers(3);
                        }}
                        className={`px-3 py-1 rounded-[9px] text-[11px] font-bold transition ${
                          newPolicy === 'mixed_3plus'
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                            : 'text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        男女混合
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewPolicy('same_gender')}
                        className={`px-3 py-1 rounded-[9px] text-[11px] font-bold transition ${
                          newPolicy === 'same_gender'
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                            : 'text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        同性限定
                      </button>
                    </div>
                  </div>

                  <div className="px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">募集定員（無制限）</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={newUnlimited}
                        aria-label="定員を無制限にする"
                        onClick={() => setNewUnlimited((v) => !v)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                          newUnlimited ? 'bg-[var(--kn-status-success)] justify-end' : 'bg-[var(--kn-border-strong)] justify-start'
                        }`}
                      >
                        <span className="w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)]" />
                      </button>
                    </div>
                    {!newUnlimited && (
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <div className="flex items-center gap-1 flex-1 flex-wrap">
                          {[3, 5, 10, 20].map((cap) => (
                            <button
                              key={cap}
                              type="button"
                              onClick={() => setNewMaxMembers(cap)}
                              className={`px-2.5 py-1 rounded-full font-num text-[11px] font-bold transition ${
                                newMaxMembers === cap
                                  ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                                  : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)]'
                              }`}
                            >
                              {cap}名
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1 shrink-0 bg-[var(--kn-surface)] rounded-full px-2.5 py-1 border border-[var(--kn-border-subtle)]">
                          <input
                            type="number"
                            min={newPolicy === 'mixed_3plus' ? MIN_MIXED_GENDER_GROUP_MEMBERS : 2}
                            value={newMaxMembers}
                            onChange={(e) => {
                              const parsed = parseInt(e.target.value, 10);
                              setNewMaxMembers(Number.isFinite(parsed) ? parsed : MIN_MIXED_GENDER_GROUP_MEMBERS);
                            }}
                            aria-label="募集人数を直接入力"
                            className="w-10 bg-transparent font-num text-[11.5px] font-bold text-[var(--kn-text-primary)] text-center outline-none"
                          />
                          <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">名</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-semibold text-[var(--kn-text-primary)]">参加承認制</div>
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
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                        newApprovalRequired ? 'bg-[var(--kn-status-success)] justify-end' : 'bg-[var(--kn-border-strong)] justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)]" />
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

                {formError && (
                  <p role="alert" className="px-1 text-[11.5px] font-semibold text-[var(--kn-status-danger)] shrink-0">
                    {formError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleCreateGroup}
                  disabled={saving || coverUploading}
                  className="mt-auto shrink-0 w-full h-[50px] rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold disabled:opacity-45 smooth-tap"
                >
                  {saving ? '保存中…' : coverUploading ? '画像をアップロード中…' : practice ? '練習用チャットを作成' : 'グループを公開する'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Karrot-Style Persistent Club Group Chat Modal */}
      {activeRoom && (
        <ModalPortal>
          <div
            data-no-chapter-swipe="strict"
            onTouchStart={(e) => {
              if (chatDrawerOpen || chatToolModal) return;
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
                aside.style.transform = '';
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
                chatDrawerAsideRef.current.style.transform = '';
              }
              if (chatDrawerBackdropRef.current) {
                chatDrawerBackdropRef.current.style.transition = '';
                chatDrawerBackdropRef.current.style.opacity = '';
              }
            }}
            style={
              activeRoomWallpaper
                ? {
                    backgroundImage: `linear-gradient(rgba(255,255,255,0.22), rgba(255,255,255,0.22)), url(${activeRoomWallpaper})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }
                : undefined
            }
            className={`absolute inset-0 z-50 flex flex-col anim-slide overflow-hidden ${
              activeRoomWallpaper ? 'bg-[#FFFFFF]' : 'crayon-chat-blue-bg'
            }`}
          >
            {/* Header with Clean Club Info + Search + Menu Drawer — KakaoTalk Continuous Top */}
            <div className="px-2.5 sm:px-4 py-2.5 sm:py-3 border-b border-black/[0.06] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 w-full max-w-full">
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
                  className="w-8 h-8 rounded-full text-[#191F28] hover:bg-[#F2F4F6] flex items-center justify-center shrink-0 smooth-tap"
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
                      <span className="text-[13.5px] sm:text-[14.5px] font-bold text-[#111111] leading-[1.3] line-clamp-2 break-words [overflow-wrap:anywhere] [word-break:normal] min-w-0">
                        {activeRoom.title}
                      </span>
                      <span className="font-num text-[11px] sm:text-[11.5px] font-semibold text-[#3182F6] shrink-0 pt-0.5">
                        {activeRoom.isUnlimited || activeRoom.maxMembers === 0
                          ? `${activeRoom.memberNames.length}`
                          : `${activeRoom.memberNames.length}/${activeRoom.maxMembers}`}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#71717A] leading-[1.35] line-clamp-1 break-words [overflow-wrap:anywhere] [word-break:normal] mt-0.5">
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
                      ? 'bg-[#111111] text-[#FFFFFF]'
                      : 'text-[#52525B] hover:bg-[#F4F4F5]'
                  }`}
                >
                  <AppIcon name="search" className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="グループメニュー"
                  onClick={() => setChatDrawerOpen(true)}
                  className="relative w-8 h-8 rounded-full text-[#4E5968] hover:bg-[#F2F4F6] flex items-center justify-center smooth-tap"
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
              <div className="px-4 py-2 border-b border-[#E4E4E7] bg-[#FAFAFA] flex items-center gap-2 shrink-0 anim-fade">
                <AppIcon name="search" className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder="トーク内のメッセージを検索..."
                  className="flex-1 bg-transparent text-[12px] text-[#111111] placeholder:text-[#8E8E93] outline-none"
                />
                {chatSearchQuery && (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="font-num text-[10.5px] font-semibold text-[#71717A] tabular-nums">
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
                          className="w-6 h-6 rounded-full bg-[#F4F4F5] text-[#111111] text-[11px] font-bold flex items-center justify-center"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label="次の検索結果"
                          onClick={() => jumpOpenChatSearchMatch(1)}
                          className="w-6 h-6 rounded-full bg-[#F4F4F5] text-[#111111] text-[11px] font-bold flex items-center justify-center"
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
                    className="text-[11px] font-bold text-[#71717A]"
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
                    if (isClubManager(activeRoom)) {
                      setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                      setChatToolModal('notice');
                    } else {
                      setDetailRoomId(activeRoom.id);
                    }
                  }}
                  className="w-full px-3.5 py-2 rounded-[14px] bg-[#FFFFFF] hover:bg-[#FAFAFA] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] flex items-start gap-2 text-left transition smooth-tap"
                >
                  <AppIcon name="bell" className="w-3.5 h-3.5 text-[#111111] shrink-0 mt-0.5" />
                  <span className="text-[11.5px] font-semibold text-[#111111] leading-[1.35] break-words [overflow-wrap:anywhere] [word-break:normal] flex-1 min-w-0">
                    {activeRoom.pinnedAnnouncement}
                  </span>
                  <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0 mt-0.5" />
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
                  className="px-3.5 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#FAFAFA] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] text-[11px] font-semibold text-[#111111] shrink-0 inline-flex items-center gap-1.5 disabled:opacity-40 transition smooth-tap"
                >
                  <AppIcon name="calendar" className="w-3.5 h-3.5 text-[#111111]" />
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
                  className="px-3.5 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#FAFAFA] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] text-[11px] font-semibold text-[#111111] shrink-0 inline-flex items-center gap-1.5 disabled:opacity-40 transition smooth-tap"
                >
                  <AppIcon name="clipboard" className="w-3.5 h-3.5 text-[#111111]" />
                  <span>投票</span>
                </button>
                {isClubManager(activeRoom) && (
                  <button
                    type="button"
                    onClick={() => {
                      setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                      setChatToolModal('notice');
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#FAFAFA] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] text-[11px] font-semibold text-[#111111] shrink-0 inline-flex items-center gap-1.5 transition smooth-tap"
                  >
                    <AppIcon name="bell" className="w-3.5 h-3.5 text-[#111111]" />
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
                onScroll={(e) => {
                  const el = e.currentTarget;
                  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                  const nearBottom = distanceFromBottom <= 160;
                  isOpenChatNearBottomRef.current = nearBottom;
                  if (isOpenChatNearBottom !== nearBottom) setIsOpenChatNearBottom(nearBottom);
                  if (nearBottom) {
                    openChatUserScrolledUpRef.current = false;
                    if (openChatNewCount !== 0) setOpenChatNewCount(0);
                  } else {
                    openChatUserScrolledUpRef.current = true;
                  }
                  handleChatScroll();
                }}
                onTouchMove={handleChatTouchMove}
                onClick={() => setOpenChatContextMenuMsgId(null)}
                className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-1.5 bg-transparent"
              >
              <div className="flex justify-center pb-1">
                <span className="px-3 py-1 rounded-full bg-[#111111]/[0.05] text-[10.5px] font-medium text-[#71717A]">
                  メンバー同士で日程や投票を作成できます
                </span>
              </div>
              {(() => {
                if (activeRoomSortedMessages.length === 0) {
                  return (
                    <div className="py-10 text-center text-[12px] text-[#71717A]">
                      まだメッセージがありません
                    </div>
                  );
                }

                const windowed = sliceProgressiveWindow(activeRoomSortedMessages, openChatEffectiveLimit, 'reverse');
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
                          className="px-3.5 py-1 rounded-full bg-[#FFFFFF]/90 border border-[#E4E4E7] text-[10.5px] font-semibold text-[#52525B] hover:text-[#111111] smooth-tap"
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
                          <div className="max-w-[90%] px-3.5 py-1.5 rounded-full bg-[#111111]/[0.08] text-[11px] font-medium text-[#3F3F46] text-center">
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
                          <div className="w-full max-w-[min(92%,460px)] rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] p-3.5 space-y-2.5 shadow-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[10px] font-bold shadow-2xs">
                                <AppIcon name={sch.kind === 'lightning' ? 'zap' : 'calendar'} className="w-3 h-3" />
                                <span>{sch.kind === 'lightning' ? '突発集合' : 'グループ日程'}</span>
                              </span>
                              <span className="font-num tabular-nums text-[10px] text-[#71717A]">{bubbleTimeLabel}</span>
                            </div>
                            <div>
                              <div className="text-[13.5px] font-bold text-[#111111]">{sch.title}</div>
                              <div className="text-[11.5px] text-[#52525B] mt-1 flex items-center gap-2 flex-wrap">
                                <span>{sch.dateMonth}{sch.dateDay}日({sch.dateWeekday}) {sch.timeLabel}</span>
                                <span>·</span>
                                <span>{sch.location}</span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#F4F4F5]">
                              <span className="font-num text-[11px] font-semibold text-[#52525B]">
                                参加 {sch.participants.length}/{sch.maxParticipants}名
                              </span>
                              <button
                                type="button"
                                disabled={ended || full || !activeRoom.joined}
                                onClick={() => handleToggleJoinSchedule(activeRoom, sch.id)}
                                className={`px-3.5 py-1.5 rounded-xl text-[11.5px] font-bold transition-colors smooth-tap ${
                                  ended
                                    ? 'bg-[#F4F4F5] text-[#A1A1AA]'
                                    : joinedSch
                                      ? 'bg-[#FFFFFF] border border-[#111111] text-[#111111]'
                                      : full
                                        ? 'bg-[#F4F4F5] text-[#A1A1AA]'
                                        : 'bg-[#111111] text-[#FFFFFF]'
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
                          <div className="w-full max-w-[min(92%,460px)] rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] p-3.5 space-y-2.5 shadow-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[10px] font-bold shadow-2xs">
                                <AppIcon name="clipboard" className="w-3 h-3" />
                                <span>グループ投票 · {poll.creatorName}</span>
                              </span>
                              <span className="font-num text-[10px] text-[#71717A]">{totalVotes}票</span>
                            </div>
                            <div className="text-[13px] font-bold text-[#111111]">{poll.question}</div>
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
                                        ? 'border-[#111111] bg-[#FAFAFA]'
                                        : 'border-[#E4E4E7] bg-[#FFFFFF]'
                                    }`}
                                  >
                                    <div
                                      className="absolute inset-y-0 left-0 bg-[#111111]/[0.06] transition-[width] duration-200"
                                      style={{ width: `${ratio}%` }}
                                    />
                                    <div className="relative flex items-center justify-between gap-2 text-[12px]">
                                      <span className={`font-semibold ${voted ? 'text-[#111111]' : 'text-[#3F3F46]'}`}>
                                        {voted ? `✓ ${opt.label}` : opt.label}
                                      </span>
                                      <span className="font-num text-[11px] font-bold text-[#52525B]">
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
                          <div className="w-full max-w-[min(92%,460px)] rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] p-3.5 space-y-2 shadow-sm">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10.5px] font-bold text-[#111111] shadow-2xs">
                              <AppIcon name="bell" className="w-3 h-3" />
                              <span>マネージャーお知らせ</span>
                            </span>
                            <p className="text-[12.5px] text-[#111111] leading-relaxed whitespace-pre-line">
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
                    msg.isMe ? myAvatarUrl : null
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
                      return msg.mediaUrl ? (
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void openOpenChatMediaBubble(msg);
                            }}
                            className="relative w-[min(64vw,300px)] max-w-full rounded-[18px] overflow-hidden border border-[#E4E4E7] bg-[#FFFFFF] block smooth-tap"
                          >
                            <Image
                              src={msg.mediaUrl}
                              alt={msg.fileName || '添付写真'}
                              width={220}
                              height={260}
                              unoptimized
                              className="w-full h-auto max-h-[260px] object-cover"
                            />
                          </button>
                          {msg.text && !msg.text.startsWith('[写真]') && msg.text !== 'メディアを送信しました' && (
                            <div
                              className={`px-3.5 py-2 rounded-[18px] text-[13px] leading-snug break-words whitespace-pre-wrap ${
                                darkBg ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]' : 'bg-[#FFFFFF] text-[#111111]'
                              }`}
                            >
                              {msg.text}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div
                          className={`px-4 py-2.5 rounded-[22px] text-[13.5px] leading-[1.55] shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                              ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'rounded-tl-[6px] bg-[#FFFFFF] text-[#111111]'
                          }`}
                        >
                          {msg.text || '[写真]'}
                        </div>
                      );
                    }
                    if (msg.mediaType === 'video') {
                      return (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`rounded-2xl overflow-hidden border ${darkBg ? 'border-[var(--kn-brand)]' : 'border-[#E4E4E7]'} bg-[#09090B] w-[min(66vw,320px)] max-w-full`}
                        >
                          {msg.mediaUrl ? (
                            <video
                              src={msg.mediaUrl}
                              controls
                              playsInline
                              preload="metadata"
                              className="w-full max-h-[260px] object-contain bg-[#09090B]"
                            />
                          ) : null}
                          <div className="px-3 py-1.5 bg-[#FFFFFF] flex items-center justify-between gap-2 text-[10px]">
                            <span className="font-semibold text-[#111111] truncate">{msg.fileName || '動画'}</span>
                            {msg.mediaUrl && (
                              <a
                                href={msg.mediaUrl}
                                download={msg.fileName || 'video.mp4'}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isAndroidNativeApp() && msg.mediaUrl) {
                                    e.preventDefault();
                                    void saveMediaUrlFile({
                                      url: msg.mediaUrl,
                                      filename: msg.fileName || 'video.mp4',
                                      mimeType: msg.mimeType || 'video/mp4',
                                      showNativeToast: true,
                                    });
                                  }
                                }}
                                className="font-bold text-[#111111] underline shrink-0"
                              >
                                保存
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    }
                    if (msg.mediaType === 'audio') {
                      return (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`p-2.5 rounded-2xl border space-y-1.5 w-[min(68vw,320px)] max-w-full ${
                            darkBg
                              ? 'bg-[var(--kn-brand)] border-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                              : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10.5px]">
                            <span className="font-bold truncate inline-flex items-center gap-1">
                              <AppIcon name="mic" className="w-3.5 h-3.5" />
                              <span>{msg.fileName || '音声ファイル'}</span>
                            </span>
                            <span className="font-num text-[9.5px] shrink-0 text-[#52525B]">
                              {formatFileSizeLabel(msg.fileSize)}
                            </span>
                          </div>
                          {msg.mediaUrl && (
                            <audio src={msg.mediaUrl} controls preload="metadata" className="w-full h-8" />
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
                          className={`px-4 py-2.5 rounded-[22px] flex items-center gap-2.5 text-left smooth-tap shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                              ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'rounded-tl-[6px] bg-[#FFFFFF] text-[#111111]'
                          }`}
                        >
                          <span className="w-8 h-8 rounded-xl bg-[#F4F4F5] text-[#111111] flex items-center justify-center shrink-0">
                            <AppIcon name="folder" className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[12px] font-bold truncate max-w-[170px]">{msg.fileName || '添付ファイル'}</div>
                            <div className="font-num text-[10px] text-[#52525B]">
                              {formatFileSizeLabel(msg.fileSize)} · タップで開く
                            </div>
                          </div>
                        </a>
                      );
                    }
                    if (msg.mediaType === 'voice') {
                      return (
                        <div
                          className={`px-3.5 py-2.5 rounded-[22px] flex items-center gap-2.5 shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                              ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'rounded-tl-[6px] bg-[#FFFFFF] text-[#111111]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void toggleOpenChatVoicePlay(msg);
                            }}
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                              darkBg ? 'bg-white/20 text-white' : 'bg-[#111111] text-[#FFFFFF]'
                            }`}
                          >
                            <AppIcon name={openChatPlayingVoiceId === msg.id ? 'pause' : 'play'} className="w-3 h-3" />
                          </button>
                          <div className="flex items-center gap-[2px] h-5">
                            {OPEN_CHAT_WAVE_BARS.map((h, idx) => (
                              <span
                                key={idx}
                            className="w-[2.5px] rounded-full bg-[#111111]/75"
                                style={{
                                  height: `${Math.max(
                                    25,
                                    openChatPlayingVoiceId === msg.id ? ((h + idx * 17) % 90) + 10 : h
                                  )}%`,
                                }}
                              />
                            ))}
                          </div>
                          <span className="font-num text-[10px] shrink-0">{msg.voiceDurationSec ?? 5}s</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const next = openChatVoiceSpeed === 1 ? 1.5 : 1;
                              setOpenChatVoiceSpeed(next);
                              if (openChatAudioElRef.current) openChatAudioElRef.current.playbackRate = next;
                            }}
                            className={`px-1.5 py-0.5 rounded-full font-num text-[9.5px] font-bold ${
                              darkBg ? 'bg-white/20 text-white' : 'bg-[#F4F4F5] text-[#111111]'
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
                          className={`px-4 py-3 rounded-[22px] space-y-2 w-[min(66vw,310px)] min-w-[180px] max-w-full shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                                  ? 'rounded-tr-[6px] crayon-yellow-badge text-[#111111]'
                              : 'rounded-tl-[6px] bg-[#FFFFFF] text-[#111111]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <AppIcon name="pin" className="w-3.5 h-3.5 shrink-0" />
                            <span className="text-[10px] font-bold text-[#52525B]">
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
                                  ? 'bg-[#FFFFFF] text-[#111111]'
                                  : 'bg-[#F4F4F5] text-[#111111] border border-[#E4E4E7]'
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
                        className={`min-w-0 max-w-full px-4 py-2.5 rounded-[22px] text-[13.5px] leading-[1.55] break-words whitespace-pre-wrap ${
                          darkBg
                            ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shadow-[var(--kn-shadow-xs)]'
                            : 'rounded-tl-[6px] bg-[#FFFFFF] text-[#111111] shadow-[var(--kn-shadow-xs)]'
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
                              'text-[#3182F6]'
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
                              className={`px-2 py-0.5 rounded-full text-[13px] leading-none font-num shadow-[var(--kn-shadow-xs)] inline-flex items-center gap-1 transition ${
                                active
                                  ? 'bg-[#111111] text-[#FFFFFF] ring-1 ring-[#111111]'
                                  : 'bg-[#FFFFFF] text-[#111111] ring-1 ring-black/[0.06]'
                              }`}
                            >
                              <span className="native-emoji">{em}</span>
                              {count > 1 ? <span className="text-[10.5px] font-bold">{count}</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : null;
                  const renderLongPressMenu = (alignEnd: boolean) =>
                    openChatContextMenuMsgId === msg.id ? (
                      <div
                        data-openchat-context-menu="true"
                        onClick={(e) => e.stopPropagation()}
                        className={`mb-1.5 px-2.5 py-1.5 rounded-2xl bg-[#FFFFFF] shadow-[var(--kn-shadow-sm)] ring-1 ring-black/[0.06] flex flex-wrap items-center gap-1 max-w-[92%] z-20 anim-pop ${
                          alignEnd ? 'self-end' : 'self-start'
                        }`}
                      >
                        {OPEN_CHAT_QUICK_REACTIONS.map((em) => {
                          const active = msg.myReaction === em;
                          return (
                            <button
                              key={em}
                              type="button"
                              aria-label={`リアクション ${em}`}
                              onClick={() => toggleOpenChatReaction(msg.id, em)}
                              className={`native-emoji w-7 h-7 flex items-center justify-center hover:scale-125 transition-transform rounded-full text-[17px] leading-none ${
                                active ? 'bg-[#111111]/10 ring-1 ring-[#111111]' : ''
                              }`}
                            >
                              {em}
                            </button>
                          );
                        })}
                        <span className="w-[1px] h-4 bg-[#E4E4E7] mx-0.5" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenChatReplyTarget(msg);
                            setOpenChatContextMenuMsgId(null);
                            openChatComposerFocusRef.current?.();
                          }}
                          className="text-[10.5px] font-bold text-[#111111] px-2.5 py-1 rounded-full bg-[#F4F4F5]"
                        >
                          返信
                        </button>
                        {isClubManager(activeRoom) && (
                          <button
                            type="button"
                            onClick={() => pinOpenChatMessageAsAnnouncement(msg)}
                            className="text-[10.5px] font-bold text-[#111111] px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7]"
                          >
                            お知らせ
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard?.writeText(msg.text || '').catch(() => undefined);
                            setOpenChatContextMenuMsgId(null);
                            onToast?.('コピーしました');
                          }}
                          className="text-[10.5px] font-bold text-[#71717A] px-2 py-1 rounded-full bg-[#F4F4F5]"
                        >
                          コピー
                        </button>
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
                        } ${openChatHighlightedMsgId === msg.id ? 'bg-[#FEF08A]/70 p-1' : isHighlighted ? 'bg-[#FEF9C3]/55 p-1' : ''}`}
                      >
                        {renderDateDividerIfNeeded()}
                        {renderLongPressMenu(true)}
                        <div
                          onPointerDown={startLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onClick={handleBubbleTap}
                          className="flex flex-col items-end max-w-[78%] min-w-0 select-none"
                        >
                          {msg.replyPreview && (
                            <div className="mb-1 px-2.5 py-1 rounded-xl border-l-2 bg-[#27272A] border-[#FFFFFF]/60 text-[#E4E4E7] text-[10.5px] truncate max-w-full">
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
                                  className="px-1.5 py-0.5 rounded-full bg-[#FEE2E2] text-[#DC2626] text-[9.5px] font-bold smooth-tap"
                                >
                                  再送
                                </button>
                              )}
                              {msg.deliveryStatus === 'sending' && (
                                <span className="text-[9px] font-semibold text-[#71717A]">送信中</span>
                              )}
                              {(cluster.showTimestamp || msg.deliveryStatus === 'sending' || msg.deliveryStatus === 'failed') && (
                                <span className="font-num tabular-nums text-[10px] text-[#52525B]">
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
                      } ${openChatHighlightedMsgId === msg.id ? 'bg-[#FEF08A]/70 p-1' : isHighlighted ? 'bg-[#FEF9C3]/55 p-1' : ''}`}
                    >
                      {renderDateDividerIfNeeded()}
                      {renderLongPressMenu(false)}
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
                          onPointerDown={startLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onClick={handleBubbleTap}
                          className="flex-1 min-w-0 flex flex-col items-start select-none"
                        >
                          {(cluster.showSenderHeader || showDateDivider) && (
                          <div className="flex items-center gap-1.5 mb-1 flex-wrap min-w-0">
                            <span className="text-[11.5px] font-bold text-[#111111] truncate max-w-[140px]">
                              {msg.isMe ? (myName.trim() || msg.senderName) : msg.senderName}
                            </span>
                            {senderMember?.role === 'manager' && (
                              <span className="crayon-amber-badge px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0">
                                マネージャー
                              </span>
                            )}
                            {senderMember?.role === 'sub_manager' && (
                              <span className="crayon-blue-badge px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0">
                                副マネージャー
                              </span>
                            )}
                            {cleanedSenderMeta && (
                              <span className="text-[10.5px] text-[#52525B] truncate">{cleanedSenderMeta}</span>
                            )}
                          </div>
                          )}
                          {msg.replyPreview && (
                            <div className="mb-1 px-2.5 py-1 rounded-xl border-l-2 bg-[#F4F4F5] border-[#111111] text-[#71717A] text-[10.5px] truncate max-w-[78%]">
                              {msg.replyPreview}
                            </div>
                          )}
                          <div className="flex items-end gap-1.5 max-w-[78%] min-w-0">
                            {renderBubbleBody(false)}
                            {cluster.showTimestamp && (
                              <span className="font-num tabular-nums text-[10px] text-[#52525B] shrink-0 pb-0.5">{bubbleTimeLabel}</span>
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
              {openChatTypingPeer && (
                <div className="flex items-start gap-2 pt-2 anim-fade">
                  <div className="px-3.5 py-2 rounded-[18px] rounded-tl-[6px] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(17,17,17,0.06)] text-[11px] text-[#71717A] inline-flex items-center gap-1.5">
                    <span className="font-semibold text-[#111111]">{openChatTypingPeer}</span>
                    <span>が入力中</span>
                    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                      <span className="w-1 h-1 rounded-full bg-[#71717A] animate-bounce [animation-delay:-0.25s]" />
                      <span className="w-1 h-1 rounded-full bg-[#71717A] animate-bounce [animation-delay:-0.12s]" />
                      <span className="w-1 h-1 rounded-full bg-[#71717A] animate-bounce" />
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
                  className="absolute right-3.5 bottom-3 z-20 px-3 py-1.5 rounded-full bg-[#FFFFFF]/95 border border-[#E4E4E7] shadow-[0_4px_14px_rgba(17,17,17,0.12)] text-[11px] font-bold text-[#111111] inline-flex items-center gap-1 smooth-tap"
                >
                  {openChatNewCount > 0 ? (
                    <>
                      <span className="text-[#3182F6]">新着{openChatNewCount}件</span>
                      <span>↓</span>
                    </>
                  ) : (
                    <span>↓ 最新</span>
                  )}
                </button>
              )}
            </div>

            {openChatReplyTarget && (
              <div className="mx-3 mb-1 px-3.5 py-2 rounded-[18px] bg-[#FFFFFF]/95 shadow-[var(--kn-shadow-xs)] flex items-center justify-between gap-2 shrink-0 anim-fade">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-[#111111]">
                    {openChatReplyTarget.senderName} に返信
                  </div>
                  <div className="text-[11px] text-[#71717A] truncate">
                    {getOpenChatReplyPreview(openChatReplyTarget) || openChatReplyTarget.text}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="返信を取り消す"
                  onClick={() => setOpenChatReplyTarget(null)}
                  className="text-xs text-[#71717A] px-1.5"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Bottom Composer — Seamless Floating Pill over Continuous Background */}
            <div className="px-3 pt-1.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] space-y-2 shrink-0">
              {(actionError || chatError) && currentRemoteRoomId && (
                <p role="status" className="text-[11px] font-medium text-[#52525B] px-2">
                  {actionError || chatError}
                </p>
              )}
              {isGroupAutoArchived(activeRoom) ? (
                <div className="w-full py-2.5 text-center text-xs font-semibold text-[#71717A] bg-[#FFFFFF]/90 rounded-full shadow-xs">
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
                  className="w-full py-3 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-xs font-bold shadow-[var(--kn-shadow-sm)] smooth-tap"
                >
                  グループに参加してチャットを開く
                </button>
              ) : (
                <OpenChatComposer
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
                onStartVoiceRecording={() => void startOpenChatVoiceRecording()}
                onToast={onToast}
              />
            )}

            {openChatViewerMedia?.url && (
              <div
                onClick={() => setOpenChatViewerMedia(null)}
                className="fixed inset-0 z-[90] bg-[#09090B]/95 flex flex-col items-center justify-center p-4 anim-fade"
              >
                <div className="w-full max-w-full flex items-center justify-between pb-3">
                  <span className="text-[12px] font-semibold text-[#FFFFFF]/80 truncate">
                    {openChatViewerMedia.fileName || '画像'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isAndroidNativeApp()) {
                          void saveMediaUrlFile({
                            url: openChatViewerMedia.url!,
                            filename: openChatViewerMedia.fileName || 'image.jpg',
                            mimeType: openChatViewerMedia.mimeType || 'image/jpeg',
                            showNativeToast: true,
                          });
                        } else {
                          const a = document.createElement('a');
                          a.href = openChatViewerMedia.url!;
                          a.download = openChatViewerMedia.fileName || 'image.jpg';
                          a.click();
                        }
                      }}
                      className="px-3 py-1.5 rounded-full bg-[#FFFFFF]/15 text-[#FFFFFF] text-[11px] font-bold"
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenChatViewerMedia(null)}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/15 text-[#FFFFFF] text-xs font-bold flex items-center justify-center"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="relative w-full max-w-full flex-1 max-h-[75dvh] rounded-2xl overflow-hidden"
                >
                  <Image
                    src={openChatViewerMedia.url}
                    alt={openChatViewerMedia.fileName || '画像'}
                    fill
                    unoptimized
                    className="object-contain"
                  />
                </div>
              </div>
            )}

            {openChatMeetupPin && (
              <div
                onClick={() => setOpenChatMeetupPin(null)}
                className="fixed inset-0 z-[85] bg-[#111111]/40 flex items-center justify-center p-5 anim-fade"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-[330px] rounded-[24px] bg-[#FFFFFF] p-5 shadow-[var(--kn-shadow-sheet)] space-y-3 anim-pop"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#111111]">
                      <AppIcon name="pin" className="w-4 h-4" />
                      <span>待ち合わせ場所</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenChatMeetupPin(null)}
                      className="w-7 h-7 rounded-full bg-[#F4F4F5] text-xs text-[#52525B] flex items-center justify-center"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="text-[14px] font-bold text-[#111111]">{openChatMeetupPin.label}</div>
                  <div className="font-num text-[11px] text-[#71717A]">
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
                className="absolute inset-0 bg-black/40 transition-opacity duration-300"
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
                    aside.style.transform = '';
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
                    chatDrawerAsideRef.current.style.transform = '';
                  }
                  if (chatDrawerBackdropRef.current) {
                    chatDrawerBackdropRef.current.style.transition = '';
                    chatDrawerBackdropRef.current.style.opacity = '';
                  }
                }}
                style={{
                  transform: chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)',
                  transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'transform',
                }}
                  className="relative z-10 w-[84%] max-w-[340px] h-full bg-[var(--kn-bg)] flex flex-col shadow-none"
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
                      onClick={() => {
                        const nextMuted = mutedGroupRoomIds.includes(activeRoom.id)
                          ? mutedGroupRoomIds.filter((id) => id !== activeRoom.id)
                          : [...mutedGroupRoomIds, activeRoom.id];
                        setMutedGroupRoomIds(nextMuted);
                        try { window.localStorage.setItem(groupMuteStorageKey, JSON.stringify(nextMuted)); } catch { /* ignore restricted storage */ }
                        onToast?.(nextMuted.includes(activeRoom.id) ? '通知をオフにしました' : '通知をオンにしました');
                      }}
                      className={`w-9 h-9 rounded-full flex items-center justify-center smooth-tap ${mutedGroupRoomIds.includes(activeRoom.id) ? 'text-[var(--kn-text-muted)]' : 'text-[var(--kn-brand)]'}`}
                    >
                      <AppIcon name="bell" className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="フィードに共有"
                      disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom) || !onShareToFeed}
                      onClick={() => {
                        if (!activeRoom.joined || isGroupAutoArchived(activeRoom) || !onShareToFeed) return;
                        setChatDrawerOpen(false);
                        onShareToFeed(activeRoom);
                      }}
                      className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap disabled:opacity-40"
                    >
                      <AppIcon name="share" className="w-5 h-5" />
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
                  <div className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)]">
                    <div className="flex flex-col items-center gap-2 min-w-0 text-center">
                      <GroupAvatarTile
                        memberNames={activeRoom.memberNames}
                        category={activeRoom.category}
                        coverImageUrl={activeRoom.coverImageUrl}
                        myName={myName}
                        myDoodleIdx={myDoodleIdx}
                        myAvatarUrl={myAvatarUrl}
                        compact
                        showBadge={false}
                      />
                      <div className="min-w-0 w-full">
                        <div className="text-[14.5px] font-bold text-[#111111] truncate">{activeRoom.title}</div>
                        <div className="text-[11.5px] text-[#71717A] truncate">{activeRoom.campusSpot || activeRoom.category}</div>
                      </div>
                    </div>
                  </div>
                  <section className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)]">共有メディア</h3>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                    </div>
                    {activeRoomSortedMessages.some((message) => message.mediaType === 'image' && Boolean(message.mediaUrl)) ? (
                      <div className="grid grid-cols-4 gap-1.5">
                        {activeRoomSortedMessages.filter((message) => message.mediaType === 'image' && Boolean(message.mediaUrl)).slice(-4).reverse().map((message) => (
                          <button key={message.id} type="button" aria-label="共有写真を見る" onClick={() => { setChatDrawerOpen(false); void openOpenChatMediaBubble(message); }} className="aspect-square min-w-0 overflow-hidden rounded-xl bg-[var(--kn-surface-subtle)]">
                          <Image src={message.mediaUrl!} alt={message.fileName || '共有写真'} width={120} height={120} unoptimized className="h-full w-full object-cover" />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="py-2 text-center text-[12px] text-[var(--kn-text-muted)]">共有された写真はありません</p>
                    )}
                  </section>
                  <section className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-3">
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
                    <button type="button" disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)} onClick={() => { setToolSchTitle(''); setToolSchLoc(''); setChatDrawerOpen(false); setChatToolModal('schedule'); }} className="w-full rounded-xl bg-[#111111] px-3 py-3 text-[13px] font-bold text-white disabled:opacity-50">＋ 日程を作成</button>
                  </section>
                  <section className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-3">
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
                    <button type="button" disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)} onClick={() => { setToolPollQ(''); setToolPollOpts(['', '', '']); setChatDrawerOpen(false); setChatToolModal('poll'); }} className="w-full rounded-xl bg-[#111111] px-3 py-3 text-[13px] font-bold text-white disabled:opacity-50">＋ 投票を作成</button>
                  </section>
                  <div ref={chatDrawerSettingsRef} className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2">
                    <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">トーク設定</div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!mutedGroupRoomIds.includes(activeRoom.id)}
                      onClick={() => {
                        const nextMuted = mutedGroupRoomIds.includes(activeRoom.id)
                          ? mutedGroupRoomIds.filter((id) => id !== activeRoom.id)
                          : [...mutedGroupRoomIds, activeRoom.id];
                        setMutedGroupRoomIds(nextMuted);
                        try { window.localStorage.setItem(groupMuteStorageKey, JSON.stringify(nextMuted)); } catch { /* ignore restricted storage */ }
                        onToast?.(nextMuted.includes(activeRoom.id) ? '通知をオフにしました' : '通知をオンにしました');
                      }}
                      className="w-full py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap"
                    >
                      <span>通知設定</span>
                      <span className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${mutedGroupRoomIds.includes(activeRoom.id) ? 'bg-[#E4E4E7]' : 'bg-[#10B981]'}`}>
                        <span className={`w-[22px] h-[22px] rounded-full bg-white transition-transform ${mutedGroupRoomIds.includes(activeRoom.id) ? 'translate-x-0' : 'translate-x-[18px]'}`} />
                      </span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={pinnedGroupRoomIds.includes(activeRoom.id)}
                      onClick={() => {
                        const nextPinned = pinnedGroupRoomIds.includes(activeRoom.id)
                          ? pinnedGroupRoomIds.filter((id) => id !== activeRoom.id)
                          : [...pinnedGroupRoomIds, activeRoom.id];
                        setPinnedGroupRoomIds(nextPinned);
                        try { window.localStorage.setItem(groupPinStorageKey, JSON.stringify(nextPinned)); } catch { /* ignore restricted storage */ }
                        onToast?.(nextPinned.includes(activeRoom.id) ? 'トークをピン留めしました' : 'ピン留めを解除しました');
                      }}
                      className="w-full py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap"
                    >
                      <span>ピン留め</span>
                      <span className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${pinnedGroupRoomIds.includes(activeRoom.id) ? 'bg-[#10B981]' : 'bg-[#E4E4E7]'}`}>
                        <span className={`w-[22px] h-[22px] rounded-full bg-white transition-transform ${pinnedGroupRoomIds.includes(activeRoom.id) ? 'translate-x-[18px]' : 'translate-x-0'}`} />
                      </span>
                    </button>
                    {activeRoom.joined && !isGroupAutoArchived(activeRoom) && onShareToFeed && (
                      <button type="button" onClick={() => { setChatDrawerOpen(false); onShareToFeed(activeRoom); }} className="w-full py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap">
                        <span>友だちに共有</span><AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                      </button>
                    )}
                    <button type="button" onClick={() => roomWallpaperInputRef.current?.click()} className="w-full py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap">
                      <span>トーク背景を変更</span>
                      <span className="flex items-center gap-1 text-[12px] font-medium text-[var(--kn-text-secondary)]">{activeRoomWallpaper ? '画像設定中' : 'デフォルト'}<AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" /></span>
                    </button>
                    {activeRoomWallpaper && (
                      <button
                        type="button"
                        onClick={() => {
                          saveChatWallpaper(wallpaperScope, activeRoom.id, null);
                          setActiveRoomWallpaper(null);
                          onToast?.('デフォルトの背景に戻しました');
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
                            <span className="px-2 py-0.5 rounded-full bg-[var(--kn-status-danger)] text-white font-num text-[11px] font-bold">
                              申請 {activeRoom.pendingRequests?.length}
                            </span>
                          )}
                          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Quick Shortcuts Grid — Always Even 2-Col Pairs */}
                  <div className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2">
                    <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">ショートカット</div>
                    <input
                      ref={roomWallpaperInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || !activeRoom) return;
                        try {
                          const dataUrl = await processChatWallpaperFile(file);
                          saveChatWallpaper(wallpaperScope, activeRoom.id, dataUrl);
                          setActiveRoomWallpaper(dataUrl);
                          onToast?.('トーク背景を変更しました');
                        } catch {
                          onToast?.('画像の読み込みに失敗しました');
                        }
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
                              accept="image/*"
                              disabled={roomCoverUploading || saving}
                              onChange={(e) => {
                                const f = e.target.files?.[0] ?? null;
                                e.target.value = '';
                                if (f) void handleUpdateRoomCover(activeRoom, f);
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
                            className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold transition ${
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
                    const chatParticipants: Array<{ id: string; name: string; avatarUrl?: string | null; campusMeta: string; role: ClubMemberRole }> = (activeRoom.members && activeRoom.members.length > 0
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
                    if (!selfIsInMembership && !activeRoom.joined) {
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
                      <section className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2.5" aria-label="参加メンバー">
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-semibold text-[var(--kn-text-primary)]">メンバー <span className="tabular-nums">{chatParticipants.length}</span></span>
                          {isClubManager(activeRoom) && (
                            <span className="px-2 py-0.5 rounded-full bg-[#111111]/[0.07] text-[#111111] text-[10px] font-bold">管理者</span>
                          )}
                        </div>
                        <div className="divide-y divide-[var(--kn-bg)] rounded-[18px] bg-[var(--kn-surface)] overflow-hidden px-1">
                          {visibleParticipants.map((member) => {
                            const isSelf = selfAliases.has(member.name) || member.name === roomMyName || Boolean(remoteUserId && member.id === remoteUserId);
                            const avatar = isSelf
                              ? { doodleIdx: myDoodleIdx, photoUrl: myAvatarUrl }
                              : resolveCampusMemberAvatar(member.name, myName, myDoodleIdx, myAvatarUrl);
                            return (
                              <div key={member.id} className="flex items-center gap-2.5 px-2.5 py-2.5">
                                <UserAvatar doodleIdx={avatar.doodleIdx} customPhotoUrl={member.avatarUrl ?? avatar.photoUrl} sizeClass="w-9 h-9" />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-[13px] font-bold text-[#111111]">{isSelf ? roomMyName : member.name}</span>
                                    {isSelf && <span className="shrink-0 rounded-full bg-[#FFFFFF] px-1.5 py-0.5 text-[9px] font-bold text-[#71717A]">自分</span>}
                                    {member.role === 'manager' && <span className="shrink-0 rounded-full bg-[#111111]/[0.07] px-2 py-0.5 text-[9.5px] font-bold text-[#111111]">マネージャー</span>}
                                    {member.role === 'sub_manager' && <span className="shrink-0 rounded-full bg-[#FFFFFF] px-2 py-0.5 text-[9.5px] font-bold text-[#52525B]">副</span>}
                                  </div>
                                  <div className="truncate text-[11px] text-[#71717A]">{member.campusMeta}</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {chatParticipants.length > 6 && (
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => setExpandedChatParticipantsRoomId(expanded ? null : activeRoom.id)}
                            className="w-full py-1 text-[11.5px] font-semibold text-[#71717A] smooth-tap"
                          >
                            {expanded ? '閉じる' : 'メンバーをすべて表示'}
                          </button>
                        )}
                      </section>
                    );
                  })()}
                </div>

                {activeRoom.joined && (
                  <div className="p-3 shrink-0 mx-3 mb-3 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)]">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setChatDrawerOpen(false);
                        setPendingConfirm({
                          title: 'グループから退出しますか？',
                          message: `「${activeRoom.title}」のメンバーから抜けます。後から再参加も可能です。`,
                          confirmLabel: '退出する',
                          danger: true,
                          onConfirm: () => {
                            setPendingConfirm(null);
                            handleLeaveRoom(activeRoom.id);
                          },
                        });
                      }}
                      className="w-full py-3 rounded-[14px] text-[13px] font-bold text-[#DC2626] hover:bg-[#FEF2F2] transition smooth-tap"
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
                  onClick={() => setChatToolModal(null)}
                  className="absolute inset-0 bg-black/40 anim-fade"
                />
                <div
                  ref={chatToolSheet.sheetRef}
                  {...chatToolSheet.bodyHandlers}
                  className={`${getExpandableSheetFrameClass(chatToolSheet.isFullscreen, chatToolSheet.hasSheetInteracted, 'max-h-[86dvh]')} shadow-[var(--kn-shadow-sheet)]`}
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
                        onClick={() => setChatToolModal(null)}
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
                        titlePlaceholder={
                          chatToolModal === 'lightning'
                            ? '例: 今からカフェで勉強しませんか？'
                            : '例: 木曜5限 図書館グループワーク'
                        }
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
                        className="mt-auto shrink-0 w-full h-[50px] rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14.5px] font-bold disabled:bg-[var(--kn-surface-subtle)] disabled:text-[var(--kn-text-muted)] smooth-tap"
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
                        placeholder="投票の質問（例: 来週の勉強会、何曜がいいですか？）"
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
                            placeholder={
                              idx === 0
                                ? '選択肢 1（例: 中央図書館 2F）'
                                : idx === 1
                                  ? '選択肢 2（例: 生協カフェ）'
                                  : idx === 2
                                    ? '選択肢 3（例: オンライン）'
                                    : `選択肢 ${idx + 1}`
                            }
                            className={`w-full rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] px-3.5 text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition ${
                              chatToolSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[12.5px]'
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
                          placeholder="トーク上部に固定するマネージャーお知らせを入力..."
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
                        <div className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] border-0 text-[12.5px] text-[var(--kn-text-primary)] leading-relaxed whitespace-pre-wrap break-words">
                          {activeRoom.pinnedAnnouncement?.trim() || '現在、固定されたお知らせはありません。'}
                        </div>
                        <button
                          type="button"
                          onClick={() => setChatToolModal(null)}
                          className="w-full py-2.5 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12.5px] font-bold smooth-tap"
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
              (r) => r.name === (myName.trim() || 'あなた')
            )}
            canShare={canShare}
            onBack={() => setDetailRoomId(null)}
            onOpenChat={() => {
              setDetailRoomId(null);
              setActiveRoomId(detailRoom.id);
            }}
            onRequestJoin={() => handleDirectJoin(detailRoom)}
            onLeaveClub={() =>
              setPendingConfirm({
                title: 'グループから退出しますか？',
                message: `「${detailRoom.title}」から退出します。後から再参加も可能です。`,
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
            onCreateSchedule={(input) => handleCreateScheduleOrLightning(detailRoom, input, true)}
            onToggleJoinSchedule={(scheduleId) => handleToggleJoinSchedule(detailRoom, scheduleId)}
            onToggleEndSchedule={(scheduleId) => handleToggleEndSchedule(detailRoom, scheduleId)}
            onRefresh={manualRefreshGroups}
          />
        </ModalPortal>
      )}

      {/* Manager Control Console Modal (Strictly Manager-Only) */}
      {managerRoom && isClubManager(managerRoom) && (
        <ClubManagerModal
          room={managerRoom}
          myName={myName}
          myDoodleIdx={myDoodleIdx}
          myAvatarUrl={myAvatarUrl}
          saving={saving}
          coverUploading={roomCoverUploading}
          onClose={() => setManagerRoomId(null)}
          onSaveSettings={(patch) => handleSaveManagerSettings(managerRoom, patch)}
          onUpdateCoverFile={(file) => void handleUpdateRoomCover(managerRoom, file)}
          onChangeMemberRole={(memberId, role) => handleChangeMemberRole(managerRoom, memberId, role)}
          onRemoveMember={(memberId) => handleRemoveMember(managerRoom, memberId)}
          onApproveJoinRequest={(reqId) => handleApproveJoinRequest(managerRoom, reqId)}
          onRejectJoinRequest={(reqId) => handleRejectJoinRequest(managerRoom, reqId)}
          onArchiveClub={() => handleArchiveClub(managerRoom)}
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
    </div>
  );
}
