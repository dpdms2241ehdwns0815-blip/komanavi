'use client';

import { WallpaperChoices } from '@/components/chat/WallpaperChoices';
import { backgroundName, getChatWallpaperSystemColors } from '@/lib/chatWallpaper';
import { useReplySwipe } from '@/components/chat/MessageActions';
import { useGalleryPreview } from '@/hooks/useGalleryPreview';
import {
  isDirectPlayableMediaUrl,
  resolveChatMediaDisplayUrl,
  useResolvedChatMediaState,
} from '@/hooks/useResolvedChatMediaUrls';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { ChatFloatingDatePill, ChatInlineDateDivider } from '@/components/ChatFloatingDatePill';
import { ChatEmojiPicker } from '@/components/chat/ChatEmojiPicker';
import {
  TelegramAttachBottomDock,
  TelegramAttachSheetHeader,
  TelegramGalleryPanel,
} from '@/components/chat/TelegramGalleryPanel';
import { ChatSentPhotoThumb, ChatUploadingPhotoBubble } from '@/components/chat/ChatUploadingPhotoBubble';
import { ChatPhotoLightbox, type ChatLightboxItem } from '@/components/chat/ChatPhotoLightbox';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { CachedNativeImg } from '@/components/CachedImage';
import { UserAvatar } from '@/components/UserAvatar';
import { AppIcon } from '@/components/AppIcon';
import { CampusMapAdapter, type CampusMapAdapterHandle } from '@/components/map/CampusMapAdapter';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { ChatMessageContextMenu, type ChatContextMenuAction } from '@/components/chat/ChatMessageContextMenu';
import {
  CHAT_ATTACHMENT_ACCEPT,
  CHAT_DISPATCH_PHASE_PCT,
  CHAT_VISUAL_MEDIA_ACCEPT,
  finalizeChatPhotoUploadProgress,
  formatFileSizeLabel,
  getChatMediaSignedUrl,
  inferChatMediaTypeFromFile,
  scaleChatUploadProgress,
  uploadChatMediaFile,
} from '@/lib/chatMediaService';
import {
  prepareStagedChatPhoto,
  triggerGalleryCameraCapture,
} from '@/lib/media/chatCameraHelper';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { normalizeStoredChatMessage } from '@/lib/chatMessageEnvelope';
import {
  loadChatWallpaper,
  processChatWallpaperFile,
  saveChatWallpaper,
} from '@/lib/chatWallpaper';
import { triggerLightHaptic } from '@/lib/native';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { resolvePublicAppOrigin } from '@/lib/appUrl';
import { normalizeOfficialNoticeMessages } from '@/lib/universityNoticeService';
import {
  formatChatBubbleTime,
  formatChatDateDividerLabel,
  getChatDateBucketKey,
} from '@/lib/chatTimestamp';
import { isActionableScheduleNoticeMessage } from '@/lib/scheduleNoticeParser';
import { useChatClockTick, useChatFloatingDate } from '@/lib/useChatFloatingDate';
import { isAndroidNativeApp, saveMediaUrlFile } from '@/lib/nativeFileSaver';
import { hapticLight } from '@/lib/haptics';
import { buildGoogleMapsDirectionsUrl, openExternalMapUrl } from '@/lib/externalMapLinks';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import {
  readCachedJson,
  readCachedString,
  removeCachedStorageKey,
  writeCachedJson,
  writeCachedString,
} from '@/lib/localJsonCache';
import type { MediaQualityMode } from '@/lib/media/imageProcessor';
import { ChatLocationPicker } from '@/components/chat/ChatLocationPicker';
import { ChatInviteModal } from '@/components/chat/ChatInviteModal';
import {
  getFileExtensionBadge,
  recordRecentChatFile,
} from '@/lib/recentChatFiles';
import {
  cacheDeviceGalleryFile,
  resolveDeviceGalleryFile,
  type DeviceGalleryPhotoItem,
} from '@/lib/deviceGallery';
import { sortMessagesChronologically } from '@/lib/threadSort';
import {
  computeMessageClusters,
  findChatSearchMatchIds,
  findFirstUnreadMessageId,
} from '@/lib/chatEngine';
import type { RoomReadWatermark } from '@/lib/unreadState';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { MEETUP_PRESET_SPOTS, buildMeetupText, parseMeetupText } from '@/lib/meetupMessage';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { blockAuthorRemote } from '@/lib/liveSocialService';
import { submitChatSafetyReport } from '@/lib/komanaviService';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { prewarmPrivateChatThumbsFromDisk } from '@/lib/media/mediaUploadClient';
import { getStandaloneEmojiSizeClass, isStandaloneEmojiMessage } from '@/lib/chatEmoji';
import { getCircleBadgeClass } from '@/lib/campusGroups';
import { CircleBadgePicker } from '@/components/koma/CircleBadgePicker';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type {
  ChatDeliveryStatus,
  ChatMediaType,
  ChatSystemEventKind,
  ChatViewMode,
  CircleBadgeConfig,
  CircleBadgeTone,
  KomaPhotoItem,
} from '@/types/komanavi';

export interface UnifiedChatMessage {
  id: string;
  senderId?: string;
  from: 'me' | 'them' | 'system';
  senderName?: string;
  text: string;
  time: string;
  createdAtIso?: string | null;
  deliveryStatus?: ChatDeliveryStatus;
  sysKind?: ChatSystemEventKind;
  actorName?: string;
  mediaType?: ChatMediaType;
  mediaUrl?: string;
  mediaUrls?: string[];
  mediaWidth?: number;
  mediaHeight?: number;
  scene?: KomaPhotoItem['scene'];
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  voiceDurationSec?: number;
  viewMode?: ChatViewMode;
  maxViews?: number | null;
  viewCount?: number;
  replyToId?: string;
  replyPreview?: string;
  reactions?: Record<string, number>;
  myReaction?: string;
}

function getReplyPreviewText(target?: UnifiedChatMessage | null): string | undefined {
  if (!target) return undefined;
  const cleanText = target.text?.trim();
  if (cleanText && cleanText !== 'メディアを送信しました') return cleanText;
  if (target.fileName) return `[ファイル] ${target.fileName}`;
  if (target.mediaType === 'image') return '写真への返信';
  if (target.mediaType === 'video') return '動画への返信';
  if (target.mediaType === 'audio') return 'ボイスメッセージ';
  if (target.mediaType === 'file') return '添付ファイル';
  return undefined;
}

function renderHighlightedChatText(text: string, query: string): React.ReactNode {
  const cleanQuery = query.trim();
  if (!cleanQuery || !text) return text;
  const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!escaped) return text;
  const re = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(re);
  if (parts.length <= 1) return text;
  const targetLower = cleanQuery.toLowerCase();
  return parts.map((segment, idx) =>
    segment.toLowerCase() === targetLower ? (
      <mark key={idx} className="rounded px-0.5 bg-[#FFE066] text-[#191F28] font-semibold">
        {segment}
      </mark>
    ) : (
      <React.Fragment key={idx}>{segment}</React.Fragment>
    )
  );
}

interface RichChatThreadViewProps {
  threadId: string;
  userId?: string | null;
  partnerName: string;
  partnerSub: string;
  partnerAvatar?: React.ReactNode;
  headerRight?: React.ReactNode;
  subBanner?: React.ReactNode;
  mapCenter?: [number, number];
  messages: UnifiedChatMessage[];
  onBack: () => void;
  onMarkThreadRead?: (threadId: string) => void;
  onOpenPartnerProfile?: () => void;
  canRename?: boolean;
  onRenameThread?: (nextName: string) => void;
  circleBadge?: CircleBadgeConfig | null;
  canEditCircleBadge?: boolean;
  onUpdateCircleBadge?: (badge: CircleBadgeConfig | null) => void;
  isMuted?: boolean;
  onToggleMute?: () => void;
  isPinned?: boolean;
  onTogglePin?: () => void;
  inviteCandidates?: Array<{ id: string; name: string; sub: string; doodleIdx: number }>;
  onInviteFriends?: (friends: Array<{ id: string; name: string; sub: string; doodleIdx: number }>) => void;
  onJumpToMap?: () => void;
  onDeleteThread?: () => void;
  onLeaveThread?: () => void;
  isGroupRoom?: boolean;
  isRoomManager?: boolean;
  isReadOnlyChannel?: boolean;
  isOfficialNoticeChannel?: boolean;
  readOnlyNoticeText?: string;
  myMemberName?: string;
  myDoodleIdx?: number;
  myAvatarUrl?: string | null;
  members?: Array<{ id: string; name: string; sub: string; doodleIdx: number; avatarUrl?: string | null; role: 'manager' | 'member' }>;
  onKickMember?: (memberId: string) => void;
  onSendMessage: (msg: Omit<UnifiedChatMessage, 'id' | 'time'> & { id?: string }) => void | Promise<boolean>;
  /** Ensures a real persisted room/thread UUID exists before private chat media upload. */
  onEnsureThreadId?: () => Promise<string | null>;
  onUpdateMessage?: (msgId: string, patch: Partial<UnifiedChatMessage>) => void;
  onApplyNoticeToTimetable?: (noticeText: string) => void;
  externalPartnerTyping?: boolean;
  lastOutgoingRead?: boolean;
  readWatermark?: RoomReadWatermark | null;
  onRetryMessage?: (msg: UnifiedChatMessage) => void;
  onToast?: (msg: string) => void;
  blockedUserIds?: string[];
  universityId?: string;
  onBlockUser?: (userId: string, name: string) => Promise<void> | void;
  initialJumpMessageId?: string | null;
  initialSearchQuery?: string | null;
}

const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥'] as const;

const LEGACY_TO_EMOJI: Record<string, string> = {
  '❤️': '❤️',
  heart: '❤️',
  '👍': '👍',
  thumbsUp: '👍',
  '😂': '😂',
  smile: '😂',
  '🙏': '🙏',
  pray: '🙏',
  '🔥': '🔥',
  flame: '🔥',
  '😮': '😮',
  '😢': '😢',
};

function normalizeReactionEmoji(raw: string): string {
  return LEGACY_TO_EMOJI[raw] ?? raw;
}

const WAVE_BARS = [35, 65, 90, 50, 80, 40, 95, 70, 55, 85, 45, 75, 60, 40];

interface RichChatComposerProps {
  draftStorageKey: string;
  isEarlyChat: boolean;
  recording: boolean;
  recordSec: number;
  uploading: boolean;
  tgAttachTab: 'gallery' | 'file' | 'location' | null;
  spotDrawerOpen: boolean;
  onOpenAttachTab: (tab: 'gallery' | 'file' | 'location') => void;
  onStartVoiceRecording: () => void;
  onStopVoiceRecording: (send: boolean) => void;
  onBroadcastTyping: (typing: boolean) => void;
  onSendCleanText: (cleanText: string) => void;
  onToast?: (msg: string) => void;
  focusRef: React.MutableRefObject<(() => void) | null>;
}

const RichChatComposer = React.memo(function RichChatComposer({
  draftStorageKey,
  isEarlyChat,
  recording,
  recordSec,
  uploading,
  tgAttachTab,
  spotDrawerOpen,
  onOpenAttachTab,
  onStartVoiceRecording,
  onStopVoiceRecording,
  onBroadcastTyping,
  onSendCleanText,
  onToast,
  focusRef,
}: RichChatComposerProps) {
  const [text, setText] = useState(() => readCachedString(draftStorageKey, ''));
  const loadedDraftKeyRef = useRef(draftStorageKey);
  const [emojiOpen, setEmojiOpen] = useState(false);
  useOverlayLock(emojiOpen, () => setEmojiOpen(false));
  const [safetyWarning, setSafetyWarning] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const emojiTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    focusRef.current = () => {
      textareaRef.current?.focus();
    };
    return () => {
      focusRef.current = null;
    };
  }, [focusRef]);

  useEffect(() => {
    loadedDraftKeyRef.current = draftStorageKey;
    setText(readCachedString(draftStorageKey, ''));
  }, [draftStorageKey]);

  useEffect(() => {
    // Guard against writing previous thread's stale text into a newly switched draftStorageKey
    if (loadedDraftKeyRef.current !== draftStorageKey) return;
    if (text) {
      writeCachedString(draftStorageKey, text, { debounceMs: 350 });
    } else {
      removeCachedStorageKey(draftStorageKey);
    }
  }, [text, draftStorageKey]);

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = 'auto';
    textareaRef.current.style.height = `${Math.min(110, textareaRef.current.scrollHeight)}px`;
  }, [text]);

  const handleSendText = (forceSend = false) => {
    const clean = text.trim();
    if (!clean) return;
    const safety = detectCommunitySafetyViolation(clean, { isEarlyChat });
    if (safety.severity === 'block') {
      setSafetyWarning(null);
      onToast?.(
        safety.message || '利用規約に反する表現が含まれているため送れません'
      );
      return;
    }
    if (!forceSend && safety.severity === 'warn') {
      setSafetyWarning(
        safety.message ||
          '初回トークでの外部SNS・連絡先の交換にはご注意ください。このまま送りますか？'
      );
      return;
    }
    void hapticLight();
    setSafetyWarning(null);
    onBroadcastTyping(false);
    // Clear persisted draft synchronously BEFORE sending so threadId transitions (e.g. draft -> created) never leave stale text
    removeCachedStorageKey(draftStorageKey);
    setText('');
    setEmojiOpen(false);
    onSendCleanText(clean);
  };

  return (
    <>
      {safetyWarning && (
        <div className="mx-3 mb-1.5 px-3.5 py-2.5 rounded-[18px] bg-[#FFF9E7] border border-[#FFEFBF] flex items-center justify-between gap-2 shrink-0 shadow-xs">
          <div className="text-xs font-semibold text-[#333D4B] leading-snug">{safetyWarning}</div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSafetyWarning(null)}
              className="min-h-[36px] px-3.5 py-1.5 kn-control bg-[#FFFFFF] border border-[#FFEFBF] text-xs font-bold text-[#333D4B]"
            >
              やめる
            </button>
            <button
              type="button"
              onClick={() => handleSendText(true)}
                    className="min-h-[36px] px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-xs font-bold"
            >
              送信
            </button>
          </div>
        </div>
      )}

      <ChatEmojiPicker
        open={emojiOpen}
        onClose={() => setEmojiOpen(false)}
        onSelectEmoji={(em) => {
          setSafetyWarning(null);
          onBroadcastTyping(false);
          onSendCleanText(em);
          setEmojiOpen(false);
        }}
        triggerRef={emojiTriggerRef}
        enableOverlayLock={false}
      />

      <div className="px-3 pt-1.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-3 bg-transparent shrink-0">
        {recording ? (
          <div className="flex items-center justify-between gap-2 px-3 py-2 kn-control bg-[#FFFFFF] shadow-[0_2px_12px_rgba(25,31,40,0.08)]">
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
                className="w-9 h-9 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center shrink-0 smooth-tap"
              >
                <svg className="w-[21px] h-[21px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="12" y1="19" x2="12" y2="5" />
                  <polyline points="5 12 12 5 19 12" />
                </svg>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-end gap-1.5 px-2 py-1.5 rounded-[24px] bg-[#FFFFFF] shadow-[0_2px_14px_rgba(25,31,40,0.09)]">
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                setEmojiOpen(false);
                onOpenAttachTab('gallery');
              }}
              aria-label="写真・カメラ"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
                tgAttachTab === 'gallery' ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
              }`}
            >
              <svg className="w-[19px] h-[19px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                setEmojiOpen(false);
                onOpenAttachTab('file');
              }}
              aria-label="ファイル添付"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
                tgAttachTab === 'file' ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
              }`}
            >
              <svg className="w-[21px] h-[21px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
            </button>
            <button
              type="button"
              data-tutorial-target="tutorial-meetup-pin-btn"
              data-spot-drawer-trigger="true"
              onClick={() => {
                setEmojiOpen(false);
                onOpenAttachTab('location');
              }}
              aria-label="学内待ち合わせスポット"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
                tgAttachTab === 'location' || spotDrawerOpen ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
              }`}
            >
              <svg className="w-[21px] h-[21px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 21s-6-5.2-6-10.2a6 6 0 1 1 12 0c0 5-6 10.2-6 10.2Z" />
                <circle cx="12" cy="10.2" r="2.2" />
              </svg>
            </button>

            <div className="flex-1 flex items-center min-w-0 min-h-[36px]">
              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                onFocus={() => setEmojiOpen(false)}
                onChange={(e) => {
                  const val = e.target.value;
                  setText(val);
                  if (safetyWarning) setSafetyWarning(null);
                  onBroadcastTyping(val.trim().length > 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229 && text.trim()) {
                    e.preventDefault();
                    handleSendText();
                  }
                }}
                placeholder="メッセージ..."
                className="w-full bg-transparent px-2 py-[8px] text-[13px] leading-[20px] text-ink-primary placeholder:text-[#8B95A1] focus:outline-none resize-none max-h-[110px]"
              />
              <button
                ref={emojiTriggerRef}
                type="button"
                onClick={() => setEmojiOpen((v) => !v)}
                aria-label="絵文字"
                className={`w-9 h-9 flex items-center justify-center shrink-0 rounded-full transition smooth-tap ${
                  emojiOpen ? 'bg-surface-subtle scale-110' : 'hover:bg-[#F2F4F6]/70 opacity-85 hover:opacity-100'
                }`}
              >
                <span className="native-emoji text-[19px] leading-none block">😊</span>
              </button>
            </div>

            {text.trim().length > 0 ? (
              <button
                type="button"
                onClick={() => handleSendText()}
                aria-label="送信"
                className="w-9 h-9 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center shrink-0 transition-[transform,opacity] smooth-tap"
              >
                <svg className="w-[21px] h-[21px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="12" y1="19" x2="12" y2="5" />
                  <polyline points="5 12 12 5 19 12" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartVoiceRecording}
                aria-label="ボイスメッセージ"
                className={`w-9 h-9 rounded-full bg-surface-subtle text-ink-primary flex items-center justify-center shrink-0 transition-[transform,opacity] smooth-tap ${FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures ? '' : 'hidden'}`}
              >
                <svg className="w-[21px] h-[21px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" y1="19" x2="12" y2="22" />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
});

export function RichChatThreadView(props: RichChatThreadViewProps) {
  const userScope = (props.userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  const rxStorageKey = `komanavi_dm_my_rx_${userScope}_${props.threadId}`;
  const draftStorageKey = `komanavi_dm_draft_${userScope}_${props.threadId}`;
  const [localMessages, setLocalMessages] = useState<UnifiedChatMessage[]>(() =>
    sortMessagesChronologically(
      (props.isOfficialNoticeChannel ? normalizeOfficialNoticeMessages(props.messages) : props.messages).map(
        normalizeStoredChatMessage
      )
    )
  );
  const composerFocusRef = useRef<(() => void) | null>(null);
  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(() => loadChatWallpaper(userScope, props.threadId));
  useEffect(() => {
    setWallpaperUrl(loadChatWallpaper(userScope, props.threadId));
  }, [userScope, props.threadId]);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);
  const [replyTarget, setReplyTarget] = useState<UnifiedChatMessage | null>(null);
  const [contextMenuMsgId, setContextMenuMsgId] = useState<string | null>(null);
  const [locallyBlockedIds, setLocallyBlockedIds] = useState<string[]>([]);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(props.initialJumpMessageId ?? null);
  const [chatSearchOpen, setChatSearchOpen] = useState(Boolean(props.initialSearchQuery));
  const [chatSearchQuery, setChatSearchQuery] = useState(props.initialSearchQuery ?? '');

  // Slide-over chat menu drawer (hamburger button + left/right 120fps swipe)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerParticipantsExpanded, setDrawerParticipantsExpanded] = useState(false);
  const [drawerMediaTab, setDrawerMediaTab] = useState<'media' | 'files'>('media');
  const [renameEditing, setRenameEditing] = useState(false);
  const [renameDraft, setRenameDraft] = useState(props.partnerName);
  const [badgeEditing, setBadgeEditing] = useState(false);
  const [badgeEnabled, setBadgeEnabled] = useState(Boolean(props.circleBadge?.label));
  const [badgeLabel, setBadgeLabel] = useState(props.circleBadge?.label ?? '新歓中');
  const [badgeTone, setBadgeTone] = useState<CircleBadgeTone>(props.circleBadge?.tone ?? 'blue');
  const [drawerInviteOpen, setDrawerInviteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const drawerAsideRef = useRef<HTMLElement | null>(null);
  const drawerBackdropRef = useRef<HTMLDivElement | null>(null);
  const drawerSettingsRef = useRef<HTMLDivElement | null>(null);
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
  useOverlayLock(drawerOpen, () => {
    setDrawerOpen(false);
    setDrawerInviteOpen(false);
    setRenameEditing(false);
    setBadgeEditing(false);
    setDeleteConfirm(false);
  });
  useOverlayLock(drawerInviteOpen, () => setDrawerInviteOpen(false));
  useOverlayLock(deleteConfirm, () => setDeleteConfirm(false));
  useOverlayLock(chatSearchOpen, () => {
    setChatSearchOpen(false);
    setChatSearchQuery('');
  });

  useEffect(() => {
    setRenameDraft(props.partnerName);
  }, [props.partnerName]);

  useEffect(() => {
    setBadgeEnabled(Boolean(props.circleBadge?.label));
    setBadgeLabel(props.circleBadge?.label ?? '新歓中');
    setBadgeTone(props.circleBadge?.tone ?? 'blue');
    setBadgeEditing(false);
  }, [props.threadId, props.circleBadge]);

  const inlineMediaRefsKey = useMemo(() => {
    const refs: string[] = [];
    for (const m of localMessages) {
      if (m.mediaUrl) refs.push(m.mediaUrl);
      if (m.mediaUrls) {
        for (const u of m.mediaUrls) {
          if (u) refs.push(u);
        }
      }
    }
    return refs.join('\0');
  }, [localMessages]);
  const inlineMediaRefs = useMemo(
    () => (inlineMediaRefsKey ? inlineMediaRefsKey.split('\0') : []),
    [inlineMediaRefsKey]
  );
  const {
    resolvedMap: resolvedMediaMap,
    progressMap: mediaProgressMap,
    failedMap: mediaFailedMap,
    expiredMap: mediaExpiredMap,
    retryRef: retryMediaRef,
  } = useResolvedChatMediaState(inlineMediaRefs, { userId: props.userId });
  useEffect(() => {
    if (!props.userId || inlineMediaRefs.length === 0) return;
    void prewarmPrivateChatThumbsFromDisk(inlineMediaRefs, props.userId);
  }, [inlineMediaRefs, props.userId]);

  // Photo pre-send preview
  const [pendingPhoto, setPendingPhoto] = useState<{ file: File; previewUrl: string; width?: number; height?: number } | null>(null);
  const [pendingQualityMode, setPendingQualityMode] = useState<MediaQualityMode>('standard');
  const [groupStagedPhotos, setGroupStagedPhotos] = useState(true);
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  const [tgStagedUploadError, setTgStagedUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => props.onToast?.(msg));

  // Voice recording
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Voice playback
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [voiceSpeed, setVoiceSpeed] = useState<1 | 1.5>(1);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  // Fullscreen photo & album lightbox with isolated pinch/double-tap zoom
  const [viewer, setViewer] = useState<{
    msgId: string;
    items: ChatLightboxItem[];
    initialIndex: number;
  } | null>(null);
  useOverlayLock(Boolean(viewer), () => setViewer(null));
  useOverlayLock(Boolean(pendingPhoto), () => setPendingPhoto(null));

  const wallpaperSystemColors = getChatWallpaperSystemColors(wallpaperUrl);
  useSystemBarOverride(
    true,
    wallpaperSystemColors,
    {
      topColor: '#1C202B',
      bottomColor: '#1C202B',
    }
  );
  useSystemBarOverride(Boolean(pendingPhoto), { topColor: '#FFFFFF', bottomColor: '#FFFFFF', dark: false });
  useSystemBarOverride(Boolean(viewer), { topColor: '#000000', bottomColor: '#000000', dark: true });

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(!props.initialJumpMessageId);
  const [isNearBottom, setIsNearBottom] = useState(!props.initialJumpMessageId);
  const [scrolledNewCount, setScrolledNewCount] = useState(0);
  const userScrolledUpRef = useRef(Boolean(props.initialJumpMessageId));
  const entryPinToBottomRef = useRef(!props.initialJumpMessageId);
  const userTouchActiveRef = useRef(false);
  const touchStartYRef = useRef<number | null>(null);
  const lastUserScrollGestureAtRef = useRef(0);
  const programmaticScrollBottomUntilRef = useRef(0);
  const prevThreadScrollKeyRef = useRef<string>('');
  const prevTailMsgIdRef = useRef<string | null>(null);
  const prependAnchorRef = useRef<{ prevScrollHeight: number; prevScrollTop: number } | null>(null);
  const entryWatermarkRef = useRef<{ threadId: string; wm: RoomReadWatermark | null }>({
    threadId: props.threadId,
    wm: props.readWatermark ?? null,
  });
  if (entryWatermarkRef.current.threadId !== props.threadId) {
    entryWatermarkRef.current = { threadId: props.threadId, wm: props.readWatermark ?? null };
  }
  const scrollThreadToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    programmaticScrollBottomUntilRef.current = Date.now() + (behavior === 'smooth' ? 750 : 280);
    if (behavior === 'smooth') {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
    } else {
      scroller.scrollTop = scroller.scrollHeight;
    }
    isNearBottomRef.current = true;
    userScrolledUpRef.current = false;
    entryPinToBottomRef.current = true;
    setIsNearBottom(true);
    setScrolledNewCount(0);
  }, []);
  const chatNowMs = useChatClockTick();
  const {
    floatingDateLabel,
    floatingDateVisible,
    handleChatScroll,
    handleChatTouchMove,
  } = useChatFloatingDate(scrollContainerRef, `${props.threadId}::${chatSearchQuery}`);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const tgPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tgAttachTab, setTgAttachTab] = useState<'gallery' | 'file' | 'location' | null>(null);
  const [tgStagedPhotos, setTgStagedPhotos] = useState<Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }>>([]);
  const [localUploadingPhotos, setLocalUploadingPhotos] = useState<Array<{ id: string; previewUrl: string; previewUrls?: string[]; progress: number; width?: number; height?: number; caption?: string; pendingMessageId?: string }>>([]);
  const mountedRef = useRef(true);
  const activeTgBlobUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const nextUrls = new Set([
      ...(pendingPhoto?.previewUrl ? [pendingPhoto.previewUrl] : []),
      ...tgStagedPhotos.map((p) => p.previewUrl),
      ...localUploadingPhotos.flatMap((p) => [p.previewUrl, ...(p.previewUrls ?? [])]),
    ]);
    activeTgBlobUrlsRef.current.forEach((prevUrl) => {
      if (!nextUrls.has(prevUrl) && prevUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {
          // Ignore already-revoked object URLs
        }
      }
    });
    activeTgBlobUrlsRef.current = nextUrls;
  }, [pendingPhoto?.previewUrl, tgStagedPhotos, localUploadingPhotos]);

  const tgStagedPhotosRef = useRef(tgStagedPhotos);
  tgStagedPhotosRef.current = tgStagedPhotos;
  const onToastProp = props.onToast;
  const [inlineToast, setInlineToast] = useState<string | null>(null);
  const inlineToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifyChatToast = useCallback(
    (msg: string) => {
      if (onToastProp) {
        onToastProp(msg);
        return;
      }
      setInlineToast(msg);
      if (inlineToastTimerRef.current) clearTimeout(inlineToastTimerRef.current);
      inlineToastTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setInlineToast(null);
      }, 3600);
    },
    [onToastProp]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (inlineToastTimerRef.current) clearTimeout(inlineToastTimerRef.current);
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      const activeRec = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (activeRec) {
        try {
          if (activeRec.state !== 'inactive') activeRec.stop();
        } catch {
          // Ignore recorder stop errors on unmount
        }
        try {
          activeRec.stream.getTracks().forEach((t) => t.stop());
        } catch {
          // Ignore mic track teardown errors
        }
      }
      if (audioElRef.current) {
        try {
          audioElRef.current.pause();
          audioElRef.current.src = '';
        } catch {
          // Ignore audio cleanup errors
        }
        audioElRef.current = null;
      }
      activeTgBlobUrlsRef.current.forEach((url) => {
        if (url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // Ignore cleanup errors
          }
        }
      });
      activeTgBlobUrlsRef.current.clear();
    };
  }, []);
  const [tgCaption, setTgCaption] = useState('');
  const tgNativeCamInputRef = useRef<HTMLInputElement | null>(null);
  const [pinnedNoticeText, setPinnedNoticeText] = useState<string | null>(() => {
    const saved = readCachedString(`komanavi_thread_pin_notice_${props.threadId}`, '');
    return saved.trim() ? saved.trim() : null;
  });
  const [pinnedNoticeMsgId, setPinnedNoticeMsgId] = useState<string | null>(() => {
    const saved = readCachedString(`komanavi_thread_pin_notice_msg_${props.threadId}`, '');
    return saved.trim() ? saved.trim() : null;
  });

  useEffect(() => {
    const saved = readCachedString(`komanavi_thread_pin_notice_${props.threadId}`, '');
    setPinnedNoticeText(saved.trim() ? saved.trim() : null);
    const savedId = readCachedString(`komanavi_thread_pin_notice_msg_${props.threadId}`, '');
    setPinnedNoticeMsgId(savedId.trim() ? savedId.trim() : null);
  }, [props.threadId]);

  const canManagePinnedAnnouncement = !props.isGroupRoom || Boolean(props.isRoomManager);

  const setPinnedAnnouncementMessage = (rawText: string | null, msgId?: string | null) => {
    if (!canManagePinnedAnnouncement) {
      setContextMenuMsgId(null);
      props.onToast?.('グループのお知らせ固定はマネージャーのみ行えます');
      return;
    }
    const clean = (rawText ?? '').replace(/\s+/g, ' ').trim().slice(0, 180);
    setPinnedNoticeText(clean || null);
    setPinnedNoticeMsgId(clean && msgId ? msgId : null);
    if (clean) {
      writeCachedString(`komanavi_thread_pin_notice_${props.threadId}`, clean);
      if (msgId) {
        writeCachedString(`komanavi_thread_pin_notice_msg_${props.threadId}`, msgId);
      } else {
        removeCachedStorageKey(`komanavi_thread_pin_notice_msg_${props.threadId}`);
      }
    } else {
      removeCachedStorageKey(`komanavi_thread_pin_notice_${props.threadId}`);
      removeCachedStorageKey(`komanavi_thread_pin_notice_msg_${props.threadId}`);
    }
    setContextMenuMsgId(null);
  };

  const {
    videoRef: tgCameraVideoRef,
    bindVideo,
    cameraReady: tgCameraReady,
    deviceGalleryPhotos,
    loadingGallery,
    permissionRequired: galleryPermissionRequired,
    requestGalleryAccess,
    pauseCameraPreview,
    resumeCameraPreview,
  } = useGalleryPreview(tgAttachTab === 'gallery', props.userId);

  const handleToggleTgDevicePhoto = async (photo: DeviceGalleryPhotoItem) => {
    const targetId = `dev_${photo.id}`;
    if (tgStagedPhotos.some((p) => p.id === targetId)) {
      setTgStagedPhotos((prev) => prev.filter((p) => p.id !== targetId));
      return;
    }
    const file = await resolveDeviceGalleryFile(photo);
    if (!file) {
      props.onToast?.('画像の読み込みに失敗しました');
      return;
    }
    try {
      const staged = await prepareStagedChatPhoto(file, 'dev');
      void cacheDeviceGalleryFile(staged.file, props.userId || 'local');
      setTgStagedPhotos((prev) =>
        [...prev, { ...staged, id: targetId }].slice(0, 6)
      );
    } catch {
      props.onToast?.('画像の形式変換に失敗しました（別の写真をお試しください）');
    }
  };

  const handleCaptureTgCameraFrame = () => {
    triggerGalleryCameraCapture({
      video: tgCameraVideoRef.current,
      cameraReady: tgCameraReady,
      nativeInput: tgNativeCamInputRef.current,
      pauseCameraPreview,
      resumeCameraPreview,
      onCaptured: (item) => {
        void cacheDeviceGalleryFile(item.file, props.userId || 'local');
        if (tgStagedPhotosRef.current.length === 0) {
          void sendTgPhotoBatch([item]);
          return;
        }
        setTgStagedPhotos((prev) => [...prev, item].slice(0, 6));
      },
      onDeniedOrError: (message) => {
        notifyChatToast(message);
      },
    });
  };

  const tgAttachSheet = useExpandableSheet({
    onClose: () => {
      setTgAttachTab(null);
    },
  });
  useOverlayLock(Boolean(tgAttachTab), () => {
    setTgAttachTab(null);
  });
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [spotDrawerOpen, setSpotDrawerOpen] = useState(false);
  const spotDrawerRef = useRef<HTMLDivElement | null>(null);
  const [customSpotDraft, setCustomSpotDraft] = useState('');
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const mapPickerSheet = useExpandableSheet({ onClose: () => setMapPickerOpen(false) });
  const meetupViewerSheet = useExpandableSheet({ onClose: () => setViewingMeetupPin(null) });
  const meetupViewerMapRef = useRef<CampusMapAdapterHandle | null>(null);
  const defaultMapCenter: [number, number] = props.mapCenter ?? [35.0324, 135.7243];
  const [pickedPin, setPickedPin] = useState<[number, number]>(defaultMapCenter);
  const [pickedPinLabel, setPickedPinLabel] = useState('');
  const [viewingMeetupPin, setViewingMeetupPin] = useState<{ label: string; lat: number; lng: number } | null>(null);
  useOverlayLock(spotDrawerOpen, () => setSpotDrawerOpen(false));
  useOverlayLock(Boolean(contextMenuMsgId), () => setContextMenuMsgId(null));
  useDismissOnOutside(spotDrawerOpen, () => setSpotDrawerOpen(false), {
    ignoreRefs: [spotDrawerRef],
    ignoreSelectors: ['[data-spot-drawer-trigger]'],
    dismissOnScroll: true,
  });
  useDismissOnOutside(Boolean(contextMenuMsgId), () => setContextMenuMsgId(null), {
    ignoreSelectors: ['[data-rich-context-menu]'],
    dismissOnScroll: true,
  });
  useOverlayLock(mapPickerOpen, () => setMapPickerOpen(false));
  useOverlayLock(Boolean(viewingMeetupPin), () => setViewingMeetupPin(null));
  const [serverReactionCounts, setServerReactionCounts] = useState<Record<string, Record<string, number>>>({});
  const [myReactions, setMyReactions] = useState<Record<string, string>>(() => {
    const scoped = readCachedJson<Record<string, string> | null>(rxStorageKey, null);
    if (scoped && Object.keys(scoped).length > 0) return scoped;
    return readCachedJson<Record<string, string>>(`komanavi_dm_my_rx_${props.threadId}`, {});
  });

  const refreshThreadReactions = useCallback(async () => {
    const uid = props.userId;
    if (!isSupabaseConfigured || !supabase || !uid || !/^[0-9a-f-]{36}$/i.test(uid) || !props.threadId) return;
    const { data, error } = await supabase
      .from('message_reactions')
      .select('user_id, message_id, emoji')
      .eq('thread_id', props.threadId);
    if (error || !data) return;
    const countsByMsg: Record<string, Record<string, number>> = {};
    const mine: Record<string, string> = {};
    for (const r of data as Array<{ user_id?: string | null; message_id?: string | null; emoji?: string | null }>) {
      const mid = r.message_id ? String(r.message_id) : '';
      const emoji = r.emoji ? String(r.emoji) : '';
      if (!mid || !emoji) continue;
      if (!countsByMsg[mid]) countsByMsg[mid] = {};
      countsByMsg[mid][emoji] = (countsByMsg[mid][emoji] ?? 0) + 1;
      if (r.user_id === uid) {
        mine[mid] = emoji;
      }
    }
    setServerReactionCounts(countsByMsg);
    setMyReactions((prev) => {
      const merged = { ...prev, ...mine };
      writeCachedJson(rxStorageKey, merged, { debounceMs: 250 });
      return merged;
    });
  }, [props.threadId, props.userId, rxStorageKey]);

  useEffect(() => {
    setServerReactionCounts({});
    void refreshThreadReactions();
  }, [refreshThreadReactions]);
  const typingChannelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);

  const onMarkReadRef = useRef(props.onMarkThreadRead);
  useEffect(() => {
    onMarkReadRef.current = props.onMarkThreadRead;
  }, [props.onMarkThreadRead]);
  const onSendMessageRef = useRef(props.onSendMessage);
  onSendMessageRef.current = props.onSendMessage;

  const incomingMsgCount = useMemo(
    () => props.messages.reduce((acc, m) => (m.from === 'them' ? acc + 1 : acc), 0),
    [props.messages]
  );

  // Mark room read on thread enter/exit and when new incoming messages arrive (never on outgoing sends)
  useEffect(() => {
    const tid = props.threadId;
    if (!tid) return;
    onMarkReadRef.current?.(tid);
    return () => {
      onMarkReadRef.current?.(tid);
    };
  }, [props.threadId, incomingMsgCount]);

  useEffect(() => {
    const normalized = sortMessagesChronologically(
      (props.isOfficialNoticeChannel ? normalizeOfficialNoticeMessages(props.messages) : props.messages).map(
        normalizeStoredChatMessage
      )
    );
    setLocalMessages((prev) => {
      const incomingIds = new Set(normalized.map((m) => m.id));
      const pendingLocal = prev.filter((m) => m.deliveryStatus === 'sending' && !incomingIds.has(m.id));
      return pendingLocal.length > 0 ? [...normalized, ...pendingLocal] : normalized;
    });
  }, [props.messages, props.isOfficialNoticeChannel]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !props.threadId) return;
    const ch = supabase.channel(`koma_presence_${props.threadId}`, {
      config: { broadcast: { self: false } },
    });
    ch.on('broadcast', { event: 'typing' }, (payload) => {
      if (payload?.payload?.userId !== props.userId) {
        setPartnerTyping(Boolean(payload?.payload?.typing));
      }
    });
    if (/^[0-9a-f-]{36}$/i.test(props.threadId)) {
      ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'message_reactions', filter: `thread_id=eq.${props.threadId}` },
        () => {
          void refreshThreadReactions();
        }
      );
    }
    ch.subscribe();
    typingChannelRef.current = ch;
    return () => {
      void supabase?.removeChannel(ch);
      typingChannelRef.current = null;
    };
  }, [props.threadId, props.userId, refreshThreadReactions]);

  const lastTypingBroadcastRef = useRef<{ typing: boolean; at: number }>({ typing: false, at: 0 });
  const broadcastTyping = (isTyping: boolean) => {
    if (!typingChannelRef.current) return;
    const now = Date.now();
    const prev = lastTypingBroadcastRef.current;
    if (isTyping && prev.typing && now - prev.at < 1500) return;
    if (!isTyping && !prev.typing) return;
    lastTypingBroadcastRef.current = { typing: isTyping, at: now };
    void typingChannelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: { userId: props.userId ?? 'anon', typing: isTyping },
    });
  };

  // Keep message list anchored above mobile soft keyboard ONLY when the user has not scrolled up.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;
    const syncScrollOnKeyboard = () => {
      if (userScrolledUpRef.current || !isNearBottomRef.current) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const scroller = scrollContainerRef.current;
        if (!scroller || userScrolledUpRef.current || !isNearBottomRef.current) return;
        programmaticScrollBottomUntilRef.current = Date.now() + 120;
        scroller.scrollTop = scroller.scrollHeight;
      });
    };
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncScrollOnKeyboard);
    window.addEventListener('keyboardDidShow', syncScrollOnKeyboard);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', syncScrollOnKeyboard);
      window.removeEventListener('keyboardDidShow', syncScrollOnKeyboard);
    };
  }, []);

  const pendingScrollMsgRef = useRef<{ id: string; highlight: boolean } | null>(
    props.initialJumpMessageId ? { id: props.initialJumpMessageId, highlight: true } : null
  );
  const ensureVisibleMessageCountRef = useRef<(count: number) => void>(() => {});
  const visibleMessagesRef = useRef<UnifiedChatMessage[]>([]);
  const highlightTimerRef = useRef<number | null>(null);

  const triggerMessageHighlight = useCallback((id: string) => {
    setHighlightedMsgId(id);
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === id ? null : cur));
      highlightTimerRef.current = null;
    }, 1500);
  }, []);

  useEffect(() => () => {
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
  }, []);

  const scrollToMessage = useCallback((id: string, highlight = true) => {
    entryPinToBottomRef.current = false;
    userScrolledUpRef.current = true;
    const el = msgRefs.current[id];
    if (el) {
      pendingScrollMsgRef.current = null;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (highlight) triggerMessageHighlight(id);
      return true;
    }
    const list = visibleMessagesRef.current;
    const targetIdx = list.findIndex((msg) => msg.id === id);
    if (targetIdx < 0) return false;
    pendingScrollMsgRef.current = { id, highlight };
    const neededCount = list.length - targetIdx + 10;
    ensureVisibleMessageCountRef.current(neededCount);
    const scroller = scrollContainerRef.current;
    if (scroller && list.length > 0) {
      const ratio = targetIdx / Math.max(1, list.length - 1);
      scroller.scrollTop = Math.max(0, Math.round(ratio * Math.max(0, scroller.scrollHeight - scroller.clientHeight)));
    }
    return true;
  }, [triggerMessageHighlight]);

  const handleJumpToPinnedNotice = () => {
    if (!pinnedNoticeText) return;
    let targetId: string | null =
      pinnedNoticeMsgId && visibleMessages.some((msg) => msg.id === pinnedNoticeMsgId)
        ? pinnedNoticeMsgId
        : null;
    if (!targetId) {
      const normalizedPin = pinnedNoticeText.replace(/\s+/g, ' ').trim();
      for (let i = visibleMessages.length - 1; i >= 0; i -= 1) {
        const candidate = visibleMessages[i];
        const candidateText = (candidate.text || getReplyPreviewText(candidate) || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 180);
        if (candidateText && (candidateText === normalizedPin || candidateText.startsWith(normalizedPin))) {
          targetId = candidate.id;
          break;
        }
      }
    }
    if (targetId) {
      scrollToMessage(targetId, false);
    }
  };

  useEffect(() => {
    const scoped = readCachedJson<Record<string, string> | null>(rxStorageKey, null);
    if (scoped && Object.keys(scoped).length > 0) {
      setMyReactions(scoped);
      return;
    }
    setMyReactions(readCachedJson<Record<string, string>>(`komanavi_dm_my_rx_${props.threadId}`, {}));
  }, [props.threadId, rxStorageKey]);

  const toggleReaction = (msgId: string, emojiRaw: string) => {
    const emoji = normalizeReactionEmoji(emojiRaw);
    void triggerLightHaptic();
    const prevMineRaw = myReactions[msgId];
    const prevMine = prevMineRaw ? normalizeReactionEmoji(prevMineRaw) : undefined;
    const nextMineMap = { ...myReactions };
    if (prevMine === emoji) {
      delete nextMineMap[msgId];
    } else {
      nextMineMap[msgId] = emoji;
    }
    setMyReactions(nextMineMap);
    writeCachedJson(rxStorageKey, nextMineMap, { debounceMs: 250 });
    if (isSupabaseConfigured && supabase && props.userId && /^[0-9a-f-]{36}$/i.test(props.userId) && props.threadId) {
      if (prevMine === emoji) {
        void supabase
          .from('message_reactions')
          .delete()
          .eq('user_id', props.userId)
          .eq('thread_id', props.threadId)
          .eq('message_id', msgId);
      } else {
        void supabase.from('message_reactions').upsert({
          user_id: props.userId,
          thread_id: props.threadId,
          message_id: msgId,
          emoji,
          updated_at: new Date().toISOString(),
        });
      }
    }

    setServerReactionCounts((prev) => {
      const next = { ...prev };
      const msgRx = { ...(next[msgId] ?? {}) };
      if (prevMineRaw && msgRx[prevMineRaw]) {
        const dec = msgRx[prevMineRaw] - 1;
        if (dec <= 0) delete msgRx[prevMineRaw];
        else msgRx[prevMineRaw] = dec;
      } else if (prevMine && msgRx[prevMine]) {
        const dec = msgRx[prevMine] - 1;
        if (dec <= 0) delete msgRx[prevMine];
        else msgRx[prevMine] = dec;
      }
      if (prevMine !== emoji) {
        msgRx[emoji] = (msgRx[emoji] ?? 0) + 1;
      }
      next[msgId] = msgRx;
      return next;
    });

    setLocalMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        const nextRx = { ...(m.reactions ?? {}) };
        if (prevMineRaw && nextRx[prevMineRaw]) {
          const decremented = nextRx[prevMineRaw] - 1;
          if (decremented <= 0) delete nextRx[prevMineRaw];
          else nextRx[prevMineRaw] = decremented;
        } else if (prevMine && nextRx[prevMine]) {
          const decremented = nextRx[prevMine] - 1;
          if (decremented <= 0) delete nextRx[prevMine];
          else nextRx[prevMine] = decremented;
        }
        if (prevMine !== emoji) {
          nextRx[emoji] = (nextRx[emoji] ?? 0) + 1;
        }
        props.onUpdateMessage?.(msgId, {
          reactions: nextRx,
          myReaction: prevMine === emoji ? undefined : emoji,
        });
        return {
          ...m,
          reactions: nextRx,
          myReaction: prevMine === emoji ? undefined : emoji,
        };
      })
    );
    setContextMenuMsgId(null);
  };

  const handleBubblePointerDown = (msgId: string) => {
    longPressTriggeredRef.current = false;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      void triggerLightHaptic();
      setContextMenuMsgId(msgId);
    }, 450);
  };

  const handleBubblePointerUp = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handleBubbleTap = (msg: UnifiedChatMessage, e?: React.MouseEvent) => {
    if (longPressTriggeredRef.current) {
      e?.stopPropagation();
      longPressTriggeredRef.current = false;
      return;
    }
    if (contextMenuMsgId) {
      e?.stopPropagation();
      setContextMenuMsgId(null);
      return;
    }
    const now = Date.now();
    if (lastTapRef.current && lastTapRef.current.id === msg.id && now - lastTapRef.current.at < 280) {
      toggleReaction(msg.id, '❤️');
      lastTapRef.current = null;
      return;
    }
    lastTapRef.current = { id: msg.id, at: now };
  };

  const isEarlyChat = localMessages.filter((m) => m.from === 'me').length < 2;

  const handleSendCleanText = (clean: string) => {
    const clientMsgId = generateClientMessageUuid();
    const nowIso = new Date().toISOString();
    const replySnapshot = replyTarget;
    const replyPreview = replySnapshot ? getReplyPreviewText(replySnapshot) : undefined;
    userScrolledUpRef.current = false;
    isNearBottomRef.current = true;
    setLocalMessages((prev) => [
      ...prev,
      {
        id: clientMsgId,
        senderId: props.userId ?? undefined,
        from: 'me',
        text: clean,
        time: 'たった今',
        createdAtIso: nowIso,
        deliveryStatus: 'sending',
        mediaType: 'text',
        replyToId: replySnapshot?.id,
        replyPreview,
      },
    ]);
    setReplyTarget(null);
    props.onSendMessage({
      id: clientMsgId,
      from: 'me',
      text: clean,
      mediaType: 'text',
      replyToId: replySnapshot?.id,
      replyPreview,
    });
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;
    if (rawFile.size > 25 * 1024 * 1024) {
      props.onToast?.('25MB以下のファイルを選んでください');
      return;
    }
    const kind = inferChatMediaTypeFromFile(rawFile);
    if (kind === 'video') {
      setUploading(true);
      const targetThreadId = await resolveUploadThreadId();
      const up = await uploadChatMediaFile({
        threadId: targetThreadId,
        userId: props.userId,
        file: rawFile,
        fileName: rawFile.name,
        mimeType: rawFile.type || 'video/mp4',
      });
      setUploading(false);
      if (!up.ok || !up.path) {
        props.onToast?.(up.error ?? '動画を送れませんでした');
        return;
      }
      props.onSendMessage({
        from: 'me',
        text: `[動画] ${rawFile.name}`,
        mediaType: 'video',
        mediaUrl: up.path,
        fileName: rawFile.name,
        fileSize: up.size,
        mimeType: rawFile.type || 'video/mp4',
        viewMode: 'keep',
        maxViews: null,
      });
      return;
    }
    setPendingQualityMode('standard');
    setPhotoUploadError(null);
    try {
      const staged = await prepareStagedChatPhoto(rawFile, 'photo');
      setPendingPhoto({ file: staged.file, previewUrl: staged.previewUrl, width: staged.width, height: staged.height });
    } catch {
      props.onToast?.('この写真は読み込めませんでした。別の写真を選んでください');
    }
  };

  const resolveUploadThreadId = async (): Promise<string> => {
    if (!props.onEnsureThreadId) return props.threadId;
    try {
      const ensured = await props.onEnsureThreadId();
      return ensured || props.threadId;
    } catch {
      return props.threadId;
    }
  };

  const handleSendPendingPhoto = async () => {
    if (!pendingPhoto) return;
    const item = pendingPhoto;
    const qMode = pendingQualityMode;
    const replySnapshot = replyTarget;
    const uploadId = `opt_p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setPhotoUploadError(null);
    setPendingPhoto(null);
    setReplyTarget(null);
    setLocalUploadingPhotos((prev) => [
      ...prev,
      { id: uploadId, previewUrl: item.previewUrl, progress: 0, width: item.width, height: item.height },
    ]);
    requestAnimationFrame(() => scrollThreadToBottom('smooth'));
    let handedOff = false;
    try {
      const targetThreadId = await resolveUploadThreadId();
      const up = await uploadChatMediaFile({
        threadId: targetThreadId,
        userId: props.userId,
        file: item.file,
        fileName: item.file.name,
        mimeType: item.file.type || 'image/jpeg',
        qualityMode: qMode,
        onProgress: (pct) => {
          if (!mountedRef.current) return;
          const scaled = scaleChatUploadProgress(pct);
          setLocalUploadingPhotos((prev) =>
            prev.map((p) => (p.id === uploadId ? { ...p, progress: Math.max(p.progress, scaled) } : p))
          );
        },
      });
      if (!up.ok || !up.path) {
        const msg = up.error ?? '送信できませんでした。もう一度試してください';
        if (mountedRef.current) {
          setPendingPhoto(item);
          setPhotoUploadError(msg);
          setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== uploadId));
        }
        notifyChatToast(msg);
        return;
      }
      const clientMsgId = generateClientMessageUuid();
      handedOff = true;
      await finalizeChatPhotoUploadProgress({
        sendPromise: onSendMessageRef.current({
          id: clientMsgId,
          from: 'me',
          text: `[写真] ${item.file.name || '写真'}`,
          mediaType: 'image',
          mediaUrl: up.path,
          mediaWidth: up.width ?? item.width,
          mediaHeight: up.height ?? item.height,
          fileName: item.file.name,
          fileSize: up.size,
          mimeType: up.mimeType || item.file.type || 'image/webp',
          viewMode: 'keep',
          maxViews: null,
          viewCount: 0,
          replyToId: replySnapshot?.id,
          replyPreview: replySnapshot?.text,
        }),
        onDispatching: () => {
          if (!mountedRef.current) return;
          setLocalUploadingPhotos((prev) =>
            prev.map((p) =>
              p.id === uploadId
                ? { ...p, pendingMessageId: clientMsgId, progress: Math.max(p.progress, CHAT_DISPATCH_PHASE_PCT) }
                : p
            )
          );
        },
        onCompleted: () => {
          if (!mountedRef.current) return;
          setLocalUploadingPhotos((prev) =>
            prev.map((p) => (p.id === uploadId ? { ...p, progress: 100 } : p))
          );
        },
        onCleanup: () => {
          if (!mountedRef.current) return;
          setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== uploadId));
        },
      });
    } finally {
      if (!handedOff && mountedRef.current) {
        setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== uploadId));
      }
    }
  };

  const handlePickTgPhotos = async (e: React.ChangeEvent<HTMLInputElement>, fromCamera = false) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setTgStagedUploadError(null);
    const valid: Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }> = [];
    for (const rawFile of files.slice(0, 6)) {
      if (rawFile.size > 25 * 1024 * 1024) {
        notifyChatToast('メディアは25MB以下を選択してください');
        continue;
      }
      if (inferChatMediaTypeFromFile(rawFile) === 'video') {
        setUploading(true);
        const targetThreadId = await resolveUploadThreadId();
        const up = await uploadChatMediaFile({
          threadId: targetThreadId,
          userId: props.userId,
          file: rawFile,
          fileName: rawFile.name,
          mimeType: rawFile.type || 'video/mp4',
        });
        setUploading(false);
        if (!up.ok || !up.path) {
          notifyChatToast(up.error ?? '動画アップロードに失敗しました');
          continue;
        }
        props.onSendMessage({
          from: 'me',
          text: `[動画] ${rawFile.name}`,
          mediaType: 'video',
          mediaUrl: up.path,
          fileName: rawFile.name,
          fileSize: up.size,
          mimeType: rawFile.type || 'video/mp4',
          viewMode: 'keep',
          maxViews: null,
        });
        continue;
      }
      try {
        const staged = await prepareStagedChatPhoto(rawFile, fromCamera ? 'cam' : 'pick');
        void cacheDeviceGalleryFile(staged.file, props.userId || 'local');
        valid.push(staged);
      } catch {
        notifyChatToast('画像の形式変換に失敗しました（別の写真でお試しください）');
      }
    }
    if (valid.length > 0) {
      if (fromCamera && tgStagedPhotosRef.current.length === 0) {
        await sendTgPhotoBatch(valid);
        return;
      }
      setTgStagedPhotos((prev) => [...prev, ...valid].slice(0, 6));
      setTgAttachTab('gallery');
    }
  };

  const sendTgPhotoBatch = async (
    rawBatch: Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }>
  ) => {
    if (rawBatch.length === 0 || uploading) return;
    const batch = [...rawBatch];
    const captionTrim = tgCaption.trim();
    const qMode = pendingQualityMode;
    const replySnapshot = replyTarget;
    const bundlePhotos = groupStagedPhotos && batch.length >= 2;
    const bundleUploadId = `opt_album_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setTgStagedUploadError(null);
    setTgStagedPhotos([]);
    setTgCaption('');
    setReplyTarget(null);
    setTgAttachTab(null);
    if (bundlePhotos) {
      setLocalUploadingPhotos((prev) => [
        ...prev,
        {
          id: bundleUploadId,
          previewUrl: batch[0].previewUrl,
          previewUrls: batch.map((b) => b.previewUrl),
          progress: 0,
          caption: captionTrim || undefined,
        },
      ]);
    } else {
      setLocalUploadingPhotos((prev) => [
        ...prev,
        ...batch.map((item, i) => ({
          id: item.id,
          previewUrl: item.previewUrl,
          progress: 0,
          width: item.width,
          height: item.height,
          ...(i === 0 && captionTrim ? { caption: captionTrim } : {}),
        })),
      ]);
    }
    requestAnimationFrame(() => scrollThreadToBottom('smooth'));

    const cleanupIds = new Set(bundlePhotos ? [bundleUploadId] : batch.map((item) => item.id));
    const itemPcts = new Array<number>(batch.length).fill(0);
    const failedItems: Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }> = [];
    let firstUploadErr: string | null = null;
    try {
      const targetThreadId = await resolveUploadThreadId();
      const uploadedSlots: Array<{
        uploadId: string;
        path: string;
        fileName: string;
        size: number;
        width?: number;
        height?: number;
        mimeType: string;
      } | null> = new Array(batch.length).fill(null);

      await Promise.all(
        batch.map(async (item, i) => {
          try {
            const up = await uploadChatMediaFile({
              threadId: targetThreadId,
              userId: props.userId,
              file: item.file,
              fileName: item.file.name,
              mimeType: item.file.type || 'image/jpeg',
              qualityMode: qMode,
              onProgress: (pct) => {
                if (!mountedRef.current) return;
                if (bundlePhotos) {
                  itemPcts[i] = Math.max(itemPcts[i], pct);
                  const avg = itemPcts.reduce((sum, v) => sum + v, 0) / batch.length;
                  const scaled = scaleChatUploadProgress(avg);
                  setLocalUploadingPhotos((prev) =>
                    prev.map((p) => (p.id === bundleUploadId ? { ...p, progress: Math.max(p.progress, scaled) } : p))
                  );
                } else {
                  const scaled = scaleChatUploadProgress(pct);
                  setLocalUploadingPhotos((prev) =>
                    prev.map((p) => (p.id === item.id ? { ...p, progress: Math.max(p.progress, scaled) } : p))
                  );
                }
              },
            });
            if (!up.ok || !up.path) {
              const errMsg = up.error ?? '送信できませんでした。もう一度試してください';
              if (!firstUploadErr) firstUploadErr = errMsg;
              failedItems.push(item);
              return;
            }
            recordRecentChatFile({
              name: item.file.name || '写真.jpg',
              size: up.size ?? item.file.size,
              mimeType: up.mimeType || item.file.type || 'image/webp',
              mediaType: 'image',
              mediaUrl: up.path,
            });
            uploadedSlots[i] = {
              uploadId: bundlePhotos ? bundleUploadId : item.id,
              path: up.path,
              fileName: item.file.name || '写真',
              size: up.size ?? item.file.size,
              width: up.width ?? item.width,
              height: up.height ?? item.height,
              mimeType: up.mimeType || item.file.type || 'image/webp',
            };
          } catch {
            if (!firstUploadErr) firstUploadErr = '送信できませんでした。もう一度試してください';
            failedItems.push(item);
          }
        })
      );

      if (failedItems.length > 0 && mountedRef.current) {
        const errMsg = firstUploadErr ?? '送信できませんでした。もう一度試してください';
        // Restore failed items to tgStagedPhotos in the SAME synchronous tick as removing them from
        // localUploadingPhotos so activeTgBlobUrlsRef never prematurely revokes retry preview ObjectURLs.
        setTgStagedPhotos(failedItems);
        if (!bundlePhotos) {
          const failedIdSet = new Set(failedItems.map((fi) => fi.id));
          setLocalUploadingPhotos((prev) => prev.filter((p) => !failedIdSet.has(p.id)));
        }
        if (captionTrim) setTgCaption(captionTrim);
        setTgStagedUploadError(errMsg);
        setTgAttachTab('gallery');
        notifyChatToast(errMsg);
      }

      const uploaded = uploadedSlots.filter((u): u is NonNullable<typeof u> => Boolean(u));
      if (uploaded.length === 0) {
        if (bundlePhotos && mountedRef.current) {
          setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== bundleUploadId));
        }
        return;
      }

      if (bundlePhotos && uploaded.length >= 2) {
        const clientMsgId = generateClientMessageUuid();
        await finalizeChatPhotoUploadProgress({
          sendPromise: onSendMessageRef.current({
            id: clientMsgId,
            from: 'me',
            text: captionTrim || `[写真 ${uploaded.length}枚]`,
            mediaType: 'image',
            mediaUrl: uploaded[0].path,
            mediaUrls: uploaded.map((u) => u.path),
            mediaWidth: uploaded[0].width,
            mediaHeight: uploaded[0].height,
            fileName: uploaded[0].fileName,
            fileSize: uploaded.reduce((sum, u) => sum + u.size, 0),
            mimeType: uploaded[0].mimeType,
            viewMode: 'keep',
            maxViews: null,
            viewCount: 0,
            replyToId: replySnapshot?.id,
            replyPreview: replySnapshot?.text,
          }),
          onDispatching: () => {
            if (!mountedRef.current) return;
            setLocalUploadingPhotos((prev) =>
              prev.map((p) =>
                p.id === bundleUploadId
                  ? { ...p, pendingMessageId: clientMsgId, progress: Math.max(p.progress, CHAT_DISPATCH_PHASE_PCT) }
                  : p
              )
            );
          },
          onCompleted: () => {
            if (!mountedRef.current) return;
            setLocalUploadingPhotos((prev) =>
              prev.map((p) => (p.id === bundleUploadId ? { ...p, progress: 100 } : p))
            );
          },
          onCleanup: () => {
            if (!mountedRef.current) return;
            setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== bundleUploadId));
          },
        });
      } else {
        await Promise.all(
          uploaded.map((u, idx) => {
            const clientMsgId = generateClientMessageUuid();
            const targetUploadId = bundlePhotos ? bundleUploadId : u.uploadId;
            return finalizeChatPhotoUploadProgress({
              sendPromise: onSendMessageRef.current({
                id: clientMsgId,
                from: 'me',
                text: idx === 0 && captionTrim ? captionTrim : `[写真] ${u.fileName}`,
                mediaType: 'image',
                mediaUrl: u.path,
                mediaWidth: u.width,
                mediaHeight: u.height,
                fileName: u.fileName,
                fileSize: u.size,
                mimeType: u.mimeType,
                viewMode: 'keep',
                maxViews: null,
                viewCount: 0,
                replyToId: idx === 0 ? replySnapshot?.id : undefined,
                replyPreview: idx === 0 ? replySnapshot?.text : undefined,
              }),
              onDispatching: () => {
                if (!mountedRef.current) return;
                setLocalUploadingPhotos((prev) =>
                  prev.map((p) =>
                    p.id === targetUploadId
                      ? { ...p, pendingMessageId: clientMsgId, progress: Math.max(p.progress, CHAT_DISPATCH_PHASE_PCT) }
                      : p
                  )
                );
              },
              onCompleted: () => {
                if (!mountedRef.current) return;
                setLocalUploadingPhotos((prev) =>
                  prev.map((p) => (p.id === targetUploadId ? { ...p, progress: 100 } : p))
                );
              },
              onCleanup: () => {
                if (!mountedRef.current) return;
                setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== targetUploadId));
              },
            });
          })
        );
      }
    } catch {
      const errMsg = '写真を送れませんでした。もう一度試してください';
      if (mountedRef.current) {
        setTgStagedPhotos(batch);
        if (captionTrim) setTgCaption(captionTrim);
        setTgStagedUploadError(errMsg);
        setTgAttachTab('gallery');
        setLocalUploadingPhotos((prev) => prev.filter((p) => !cleanupIds.has(p.id)));
      }
      notifyChatToast(errMsg);
    }
  };

  const handleSendTgPhotos = () => sendTgPhotoBatch(tgStagedPhotos);

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const detectedType = inferChatMediaTypeFromFile(file);
    setUploading(true);
    const targetThreadId = await resolveUploadThreadId();
    const up = await uploadChatMediaFile({
      threadId: targetThreadId,
      userId: props.userId,
      file,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
    });
    setUploading(false);
    if (!up.ok || !up.path) {
      props.onToast?.(up.error ?? 'ファイルのアップロードに失敗しました');
      return;
    }
    recordRecentChatFile({
      name: file.name,
      size: up.size ?? file.size,
      mimeType: file.type || 'application/octet-stream',
      mediaType: detectedType,
      mediaUrl: up.path,
    });
    props.onSendMessage({
      from: 'me',
      text:
        detectedType === 'image'
          ? `[写真] ${file.name}`
          : detectedType === 'video'
            ? `[動画] ${file.name}`
            : detectedType === 'audio'
              ? `[音声] ${file.name}`
              : `[ファイル] ${file.name}`,
      mediaType: detectedType,
      mediaUrl: up.path,
      ...(detectedType === 'image' ? { mediaWidth: up.width, mediaHeight: up.height } : {}),
      fileName: file.name,
      fileSize: up.size,
      mimeType: file.type || 'application/octet-stream',
      viewMode: 'keep',
      maxViews: null,
    });
  };

  const startVoiceRecording = async () => {
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures) return;
    void triggerLightHaptic();
    setRecording(true);
    setRecordSec(0);
    audioChunksRef.current = [];
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    recordTimerRef.current = setInterval(() => {
      setRecordSec((s) => s + 1);
    }, 1000);

    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const rec = new MediaRecorder(stream);
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        rec.start();
        mediaRecorderRef.current = rec;
      }
    } catch {
      // Safe timer-only fallback if browser mic permission is unavailable
    }
  };

  const stopVoiceRecording = async (send: boolean) => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const dur = Math.max(1, recordSec);
    setRecording(false);
    setRecordSec(0);

    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        rec.onstop = () => resolve();
        rec.stop();
        rec.stream.getTracks().forEach((t) => t.stop());
      });
    }

    if (!send) return;
    const blob = audioChunksRef.current.length > 0 ? new Blob(audioChunksRef.current, { type: 'audio/webm' }) : null;
    let mediaUrl: string | undefined;
    if (blob) {
      const targetThreadId = await resolveUploadThreadId();
      const up = await uploadChatMediaFile({
        threadId: targetThreadId,
        userId: props.userId,
        file: blob,
        fileName: `voice_${Date.now()}.webm`,
        mimeType: 'audio/webm',
      });
      if (!up.ok || !up.path) {
        props.onToast?.(up.error ?? '音声アップロードに失敗しました');
        return;
      }
      mediaUrl = up.path;
    }
    props.onSendMessage({
      from: 'me',
      text: `ボイスメッセージ (${dur}秒)`,
      mediaType: 'voice',
      mediaUrl,
      voiceDurationSec: dur,
      viewMode: 'keep',
      maxViews: null,
    });
  };

  const openMediaBubble = async (m: UnifiedChatMessage, initialIndex = 0) => {
    void triggerLightHaptic();
    const rawList =
      m.mediaUrls && m.mediaUrls.length >= 2
        ? m.mediaUrls
        : m.mediaUrl
          ? [m.mediaUrl]
          : [];
    const resolvedSenderName =
      m.senderName || (m.from === 'me' ? props.myMemberName || '自分' : props.partnerName);
    const resolvedTimestamp = m.createdAtIso || m.time;
    if (rawList.length === 0) {
      setViewer({
        msgId: m.id,
        items: [{ scene: m.scene ?? 'vinyl_corner', fileName: m.fileName, senderName: resolvedSenderName, timestampLabel: resolvedTimestamp }],
        initialIndex: 0,
      });
      return;
    }
    // Open immediately with cached preview URLs, then swap in full-res originals seamlessly
    const immediateItems: ChatLightboxItem[] = rawList.map((ref) => ({
      url: resolveChatMediaDisplayUrl(ref, resolvedMediaMap),
      scene: m.scene ?? 'vinyl_corner',
      fileName: m.fileName,
      senderName: resolvedSenderName,
      timestampLabel: resolvedTimestamp,
    }));
    setViewer({
      msgId: m.id,
      items: immediateItems,
      initialIndex: Math.max(0, Math.min(initialIndex, rawList.length - 1)),
    });
    const fullUrls = await Promise.all(
      rawList.map((ref) => getChatMediaSignedUrl(ref, { preferThumb: false, userId: props.userId }).catch(() => ''))
    );
    setViewer((cur) => {
      if (!cur || cur.msgId !== m.id) return cur;
      return {
        ...cur,
        items: cur.items.map((item, idx) => ({
          ...item,
          url: isDirectPlayableMediaUrl(fullUrls[idx]) ? fullUrls[idx] : item.url,
        })),
      };
    });
  };

  const toggleVoicePlay = async (m: UnifiedChatMessage) => {
    if (playingVoiceId === m.id) {
      audioElRef.current?.pause();
      setPlayingVoiceId(null);
      return;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    setPlayingVoiceId(m.id);
    if (m.mediaUrl) {
      const url = await getChatMediaSignedUrl(m.mediaUrl);
      const audio = new Audio(url);
      audio.playbackRate = voiceSpeed;
      audio.onended = () => setPlayingVoiceId(null);
      audioElRef.current = audio;
      void audio.play().catch(() => setPlayingVoiceId(null));
    } else {
      setTimeout(() => setPlayingVoiceId((cur) => (cur === m.id ? null : cur)), (m.voiceDurationSec ?? 3) * 1000);
    }
  };

  const searchMatchIds = React.useMemo(
    () => findChatSearchMatchIds(localMessages, chatSearchQuery),
    [localMessages, chatSearchQuery]
  );
  const searchMatchSet = React.useMemo(() => new Set(searchMatchIds), [searchMatchIds]);
  const [activeSearchIdx, setActiveSearchIdx] = useState(0);

  const blockedUserSet = React.useMemo(
    () => new Set([...(props.blockedUserIds ?? []), ...locallyBlockedIds]),
    [props.blockedUserIds, locallyBlockedIds]
  );
  const pendingUploadingMsgIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of localUploadingPhotos) {
      if (item.pendingMessageId) ids.add(item.pendingMessageId);
    }
    return ids;
  }, [localUploadingPhotos]);
  const visibleMessages = localMessages.filter(
    (message) =>
      (!message.senderId || !blockedUserSet.has(message.senderId)) &&
      !pendingUploadingMsgIds.has(message.id)
  );
  visibleMessagesRef.current = visibleMessages;
  const progressiveInitialCount = chatSearchQuery.trim() && searchMatchIds.length > 0 ? Math.max(80, localMessages.length) : 50;

  const {
    visibleItems: progressiveMessages,
    hiddenCount: hiddenMessageCount,
    hasMore: hasMoreOlderMessages,
    loadMore: loadMoreOlderMessages,
    ensureVisibleCount: ensureVisibleMessageCount,
  } = useProgressiveList(visibleMessages, {
    initialCount: progressiveInitialCount,
    step: 40,
    direction: 'reverse',
    resetKey: `${props.threadId}::${chatSearchQuery.trim() ? 'search' : 'live'}`,
  });
  ensureVisibleMessageCountRef.current = ensureVisibleMessageCount;

  const clusterFlags = React.useMemo(
    () => computeMessageClusters(progressiveMessages, { refNowMs: chatNowMs }),
    [progressiveMessages, chatNowMs]
  );
  const firstUnreadMsgId = React.useMemo(
    () => findFirstUnreadMessageId(progressiveMessages, entryWatermarkRef.current.wm),
    [progressiveMessages]
  );

  const initialJumpHandledRef = useRef<string | null>(null);
  useEffect(() => {
    if (!props.initialJumpMessageId) return;
    if (initialJumpHandledRef.current === props.initialJumpMessageId) return;
    initialJumpHandledRef.current = props.initialJumpMessageId;
    if (props.initialSearchQuery) {
      setChatSearchOpen(true);
      setChatSearchQuery(props.initialSearchQuery);
    }
    scrollToMessage(props.initialJumpMessageId, true);
  }, [props.initialJumpMessageId, props.initialSearchQuery, scrollToMessage]);

  const prevSearchJumpKeyRef = useRef<string>('');
  useEffect(() => {
    const trimmed = chatSearchQuery.trim();
    if (!trimmed || searchMatchIds.length === 0) {
      prevSearchJumpKeyRef.current = '';
      setActiveSearchIdx(0);
      return;
    }
    const jumpKey = `${trimmed}::${props.initialJumpMessageId ?? ''}`;
    if (prevSearchJumpKeyRef.current === jumpKey) return;
    prevSearchJumpKeyRef.current = jumpKey;
    const preferredIdx = props.initialJumpMessageId
      ? searchMatchIds.indexOf(props.initialJumpMessageId)
      : -1;
    const targetIdx = preferredIdx >= 0 ? preferredIdx : searchMatchIds.length - 1;
    setActiveSearchIdx(targetIdx);
    const targetId = searchMatchIds[targetIdx];
    const raf = window.requestAnimationFrame(() => {
      scrollToMessage(targetId, true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [chatSearchQuery, searchMatchIds, props.initialJumpMessageId, scrollToMessage]);

  const jumpSearchMatch = (delta: number) => {
    if (searchMatchIds.length === 0) return;
    const nextIdx = (activeSearchIdx + delta + searchMatchIds.length) % searchMatchIds.length;
    setActiveSearchIdx(nextIdx);
    scrollToMessage(searchMatchIds[nextIdx]);
  };
  const {
    listWrapperRef: chatListWrapperRef,
    virtualItems: renderedMessages,
    startIndex: chatStartIdx,
    topSpacerPx: chatTopSpacerPx,
    bottomSpacerPx: chatBottomSpacerPx,
    measureRowRef: measureChatRowRef,
  } = useVirtualListWindow(progressiveMessages, {
    scrollContainerRef,
    estimatedHeight: 76,
    overscanPx: 1200,
    minItemsToVirtualize: 160,
    resetKey: `${props.threadId}::${chatSearchQuery}`,
    getItemKey: (m) => m.id,
  });

  const repinBottomIfPinned = useCallback(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    if (
      prependAnchorRef.current ||
      pendingScrollMsgRef.current ||
      userScrolledUpRef.current ||
      userTouchActiveRef.current ||
      chatSearchQuery.trim() ||
      (!entryPinToBottomRef.current && !isNearBottomRef.current)
    ) {
      return;
    }
    if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 1) {
      programmaticScrollBottomUntilRef.current = Date.now() + 220;
      scroller.scrollTop = scroller.scrollHeight;
      isNearBottomRef.current = true;
      setIsNearBottom(true);
      setScrolledNewCount(0);
    }
  }, [chatSearchQuery]);

  // Re-pin bottom automatically when late-decoding images, R2 URLs, or container resize change scrollHeight while pinned at bottom.
  useEffect(() => {
    const wrapper = chatListWrapperRef.current;
    const scroller = scrollContainerRef.current;
    if (!wrapper || !scroller || typeof ResizeObserver === 'undefined') return;
    let prevWrapperH = wrapper.getBoundingClientRect().height;
    let prevScrollerH = scroller.getBoundingClientRect().height;
    let raf = 0;
    const scheduleRepin = () => {
      if (prependAnchorRef.current || pendingScrollMsgRef.current || userScrolledUpRef.current || chatSearchQuery.trim()) return;
      if (!entryPinToBottomRef.current && !isNearBottomRef.current) return;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        repinBottomIfPinned();
      });
    };
    const ro = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        if (entry.target === wrapper) {
          const nextH = entry.contentRect.height;
          if (Math.abs(nextH - prevWrapperH) > 1) {
            prevWrapperH = nextH;
            changed = true;
          }
        } else if (entry.target === scroller) {
          const nextH = entry.contentRect.height;
          if (Math.abs(nextH - prevScrollerH) > 1) {
            prevScrollerH = nextH;
            changed = true;
          }
        }
      }
      if (changed) scheduleRepin();
    });
    ro.observe(wrapper);
    ro.observe(scroller);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [chatListWrapperRef, chatSearchQuery, props.threadId, repinBottomIfPinned]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      repinBottomIfPinned();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [resolvedMediaMap, repinBottomIfPinned]);

  useEffect(() => {
    const pending = pendingScrollMsgRef.current;
    if (!pending) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const el = msgRefs.current[pending.id];
        if (!el) return;
        pendingScrollMsgRef.current = null;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (pending.highlight) triggerMessageHighlight(pending.id);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [progressiveMessages.length, renderedMessages, triggerMessageHighlight]);

  const tailMessage = progressiveMessages[progressiveMessages.length - 1];
  const tailMessageId = tailMessage?.id ?? null;
  const tailMessageFrom = tailMessage?.from ?? null;
  const threadScrollKey = `${props.threadId}::${chatSearchQuery.trim() ? 'search' : 'live'}`;
  const isTypingActive = Boolean(partnerTyping || props.externalPartnerTyping);

  // Restore scroll anchor after loading older messages, or auto-scroll to newest message on open / send / receive
  useLayoutEffect(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;

    if (prependAnchorRef.current) {
      const { prevScrollHeight, prevScrollTop } = prependAnchorRef.current;
      prependAnchorRef.current = null;
      const delta = scroller.scrollHeight - prevScrollHeight;
      if (delta > 0) {
        scroller.scrollTop = prevScrollTop + delta;
      }
      prevTailMsgIdRef.current = tailMessageId;
      return;
    }

    const threadChanged = prevThreadScrollKeyRef.current !== threadScrollKey;
    const tailChanged = prevTailMsgIdRef.current !== tailMessageId;
    prevThreadScrollKeyRef.current = threadScrollKey;
    prevTailMsgIdRef.current = tailMessageId;

    if (threadChanged) {
      if (chatSearchQuery.trim() || pendingScrollMsgRef.current) return;
      userScrolledUpRef.current = false;
      isNearBottomRef.current = true;
      entryPinToBottomRef.current = true;
      scrollThreadToBottom('auto');
      let raf2 = 0;
      const pinIfStillEntered = () => {
        if (!userScrolledUpRef.current && entryPinToBottomRef.current && !pendingScrollMsgRef.current) {
          scrollThreadToBottom('auto');
        }
      };
      const raf1 = window.requestAnimationFrame(() => {
        pinIfStillEntered();
        raf2 = window.requestAnimationFrame(pinIfStillEntered);
      });
      const settleTimer1 = window.setTimeout(pinIfStillEntered, 90);
      const settleTimer2 = window.setTimeout(pinIfStillEntered, 240);
      const settleTimer3 = window.setTimeout(pinIfStillEntered, 480);
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
        window.clearTimeout(settleTimer1);
        window.clearTimeout(settleTimer2);
        window.clearTimeout(settleTimer3);
      };
    }

    if (tailChanged && tailMessageId && !chatSearchQuery.trim()) {
      if (tailMessageFrom === 'me' || isNearBottomRef.current) {
        if (tailMessageFrom === 'me') userScrolledUpRef.current = false;
        const useAutoScroll =
          tailMessageFrom === 'me' ||
          scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 28;
        const raf = window.requestAnimationFrame(() => {
          scrollThreadToBottom(useAutoScroll ? 'auto' : 'smooth');
        });
        return () => window.cancelAnimationFrame(raf);
      }
      if (tailMessageFrom === 'them') {
        setScrolledNewCount((c) => c + 1);
      }
    }
  }, [
    threadScrollKey,
    tailMessageId,
    tailMessageFrom,
    progressiveMessages.length,
    chatSearchQuery,
    scrollThreadToBottom,
  ]);

  useEffect(() => {
    if (!isTypingActive || chatSearchQuery.trim() || !isNearBottomRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      scrollThreadToBottom('smooth');
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isTypingActive, chatSearchQuery, scrollThreadToBottom]);

  const drawerMediaImages = React.useMemo(
    () => localMessages.filter((m) => m.mediaType === 'image'),
    [localMessages]
  );

  const drawerVoices = React.useMemo(
    () => localMessages.filter((m) => m.mediaType === 'voice'),
    [localMessages]
  );

  const drawerFiles = React.useMemo(
    () => localMessages.filter((m) => m.mediaType === 'file' || Boolean(m.fileName)),
    [localMessages]
  );

  const drawerLinks = React.useMemo(() => {
    const list: Array<{ id: string; url: string; time: string }> = [];
    for (const m of localMessages) {
      const urls = m.text.match(/https?:\/\/[^\s]+/gi);
      if (urls) {
        for (const u of urls) {
          list.push({
            id: `${m.id}_${u}`,
            url: u,
            time: formatChatBubbleTime(m.createdAtIso, m.time, { now: chatNowMs }),
          });
        }
      }
    }
    return list;
  }, [localMessages, chatNowMs]);

  const drawerParticipants = React.useMemo(() => {
    const source = props.members?.length ? [...props.members] : [];
    const selfName = props.myMemberName?.trim() || 'あなた';
    const selfMemberIndex = source.findIndex(
      (member) => member.id === props.userId || member.id === 'self' || member.name === selfName
    );
    if (selfMemberIndex < 0) {
      source.unshift({
        id: `self-${props.userId || 'local'}`,
        name: selfName,
        sub: '自分',
        doodleIdx: props.myDoodleIdx ?? 0,
        avatarUrl: props.myAvatarUrl,
        role: 'member',
      });
    } else {
      source[selfMemberIndex] = {
        ...source[selfMemberIndex],
        name: selfName,
        sub: '自分',
        doodleIdx: props.myDoodleIdx ?? 0,
        avatarUrl: props.myAvatarUrl ?? null,
      };
    }
    if (!props.isGroupRoom) {
      source.push({
        id: `partner-${props.threadId}`,
        name: props.partnerName,
        sub: props.partnerSub,
        doodleIdx: 0,
        role: 'member',
      });
    }
    return source.filter((member, index, all) => all.findIndex((candidate) => candidate.name === member.name) === index);
  }, [props.members, props.myMemberName, props.myDoodleIdx, props.myAvatarUrl, props.userId, props.isGroupRoom, props.partnerName, props.partnerSub, props.threadId]);

  const handleShareThread = async () => {
    const shareUrl = resolvePublicAppOrigin();
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `${props.partnerName} | コマナビ`,
          text: 'コマナビでトークを始めましょう。',
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      try {
        await navigator.clipboard.writeText(shareUrl);
      } catch {
        props.onToast?.('共有できませんでした');
      }
    }
  };

  const cancelDrawerSwipe = () => {
    for (const ref of [chatSwipeRef, drawerSwipeRef]) {
      ref.current.active = false;
      ref.current.dragging = false;
    }
    if (drawerAsideRef.current) {
      drawerAsideRef.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
      drawerAsideRef.current.parentElement?.classList.remove('kn-dragging-drawer');
      drawerAsideRef.current.style.transform = drawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
    }
    if (drawerBackdropRef.current) {
      drawerBackdropRef.current.style.transition = '';
      drawerBackdropRef.current.style.opacity = '';
    }
  };

  return (
    <div
      onTouchStart={(e) => {
        if (e.touches.length !== 1) { cancelDrawerSwipe(); return; }
        if (drawerOpen || viewer || mapPickerOpen || Boolean(viewingMeetupPin)) return;
        const tEl = e.target as HTMLElement | null;
        if (tEl?.closest('input, textarea, select, [data-no-chat-drawer-swipe]')) return;
        const t = e.touches[0];
        if (t) {
          chatSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
        }
      }}
      onTouchMove={(e) => {
        const sw = chatSwipeRef.current;
        if (!sw.active) return;
        if (e.touches.length !== 1) { cancelDrawerSwipe(); return; }
        const t = e.touches[0];
        if (!t) return;
        const dx = t.clientX - sw.x;
        const dy = t.clientY - sw.y;
        if (!sw.dragging) {
          if (Math.hypot(dx, dy) < 12) return;
          if (dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            sw.dragging = true;
            sw.t0 = Date.now();
          } else {
            sw.active = false;
            return;
          }
        }
        sw.dx = Math.min(0, dx);
        const aside = drawerAsideRef.current;
        const backdrop = drawerBackdropRef.current;
        if (aside) {
          const w = aside.offsetWidth || 300;
          const pct = Math.max(0, Math.min(100, 100 + (sw.dx / w) * 100));
          aside.parentElement?.classList.add('kn-dragging-drawer');
          aside.style.transition = 'none';
          aside.style.transform = `translate3d(${pct}%, 0, 0)`;
        }
        if (backdrop) {
          const w = drawerAsideRef.current?.offsetWidth || 300;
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
        const aside = drawerAsideRef.current;
        const backdrop = drawerBackdropRef.current;
        if (aside) {
          aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
          aside.parentElement?.classList.remove('kn-dragging-drawer');
          aside.style.transform = drawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
        }
        if (backdrop) {
          backdrop.style.transition = '';
          backdrop.style.opacity = '';
        }
        if ((wasDragging && (dx < -44 || fastFlick)) || (!wasDragging && dx < -44 && Math.abs(dx) > Math.abs(dy) * 1.5)) {
          setDrawerOpen(true);
        }
      }}
      onTouchCancel={cancelDrawerSwipe}
      data-paper={wallpaperUrl?.startsWith('data:') ? 'photo' : wallpaperUrl || 'grid'}
      style={
        wallpaperUrl?.startsWith('data:image/')
          ? {
              backgroundImage: `linear-gradient(rgba(255,255,255,0.22), rgba(255,255,255,0.22)), url(${wallpaperUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : undefined
      }
      className={`relative w-full h-full flex flex-col overflow-hidden kn-chat-grid-bg ${
        wallpaperUrl?.startsWith('data:image/') ? 'bg-[#FFFFFF]' : ''
      }`}
    >
      {/* Top Header with Clickable Profile + Search + Menu Drawer — White Top Bar */}
      <header className="px-2.5 sm:px-3.5 py-2.5 bg-[var(--kn-surface)] border-b border-black/[0.06] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 w-full max-w-full">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              onMarkReadRef.current?.(props.threadId);
              props.onBack();
            }}
            aria-label="戻る"
            className="p-1.5 rounded-full hover:bg-[#FFFFFF]/60 shrink-0"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <button
            type="button"
            onClick={props.onOpenPartnerProfile}
            disabled={!props.onOpenPartnerProfile}
            aria-label={`${props.partnerName}のプロフィールを開く`}
            className={`flex items-center gap-2 flex-1 min-w-0 text-left ${props.onOpenPartnerProfile ? 'cursor-pointer hover:opacity-80' : ''}`}
          >
            {props.partnerAvatar}
            <div className="min-w-0 flex-1">
              <div className="text-[13px] sm:text-[14px] font-bold text-ink-primary flex items-center flex-wrap gap-1 min-w-0">
                <span className="leading-[1.3] line-clamp-2 break-words [overflow-wrap:anywhere] [word-break:normal] min-w-0">{props.partnerName}</span>
                {props.circleBadge?.label && (
                  <span className={`px-2 py-0.5 kn-tag shrink-0 whitespace-nowrap ${getCircleBadgeClass(props.circleBadge.tone)}`}>
                    {props.circleBadge.label}
                  </span>
                )}
                {props.isMuted && (
                  <span className="px-1.5 py-0.5 kn-tag bg-[#FFFFFF]/75 text-[var(--kn-text-secondary)] shrink-0">
                    通知OFF
                  </span>
                )}
              </div>
              <div className="text-[11px] text-ink-secondary leading-[1.35] line-clamp-1 break-words [overflow-wrap:anywhere] [word-break:normal]">{props.partnerSub}</div>
            </div>
          </button>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {props.headerRight}
          <button
            type="button"
            aria-label="トーク内検索"
            onClick={() => {
              setChatSearchOpen((v) => !v);
              if (chatSearchOpen) setChatSearchQuery('');
            }}
            className={`w-8 h-8 rounded-full flex items-center justify-center smooth-tap ${
              chatSearchOpen
                ? 'bg-[#191F28] text-[#FFFFFF]'
                : 'bg-[#FFFFFF]/75 text-ink-primary'
            }`}
          >
            <AppIcon name="search" className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="トークメニュー"
            onClick={() => setDrawerOpen(true)}
            className="w-8 h-8 rounded-full bg-[#FFFFFF]/75 text-ink-primary flex items-center justify-center smooth-tap"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="w-4 h-4">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </div>
      </header>

      {chatSearchOpen && (
        <div className="px-3.5 py-2 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center gap-2 shrink-0 anim-fade">
          <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
          <input
            type="text"
            autoFocus
            value={chatSearchQuery}
            onChange={(e) => setChatSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchMatchIds.length > 0) {
                e.preventDefault();
                jumpSearchMatch(e.shiftKey ? 1 : -1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setChatSearchOpen(false);
                setChatSearchQuery('');
              }
            }}
            placeholder="トーク内のメッセージを検索..."
            className="flex-1 min-w-0 bg-transparent text-[13px] text-ink-primary placeholder:text-[#8B95A1] outline-none"
          />
          {chatSearchQuery && (
            <div className="flex items-center gap-1 shrink-0">
              <span className="font-num text-[11px] font-semibold text-[var(--kn-text-muted)] tabular-nums">
                {searchMatchIds.length > 0 ? `${activeSearchIdx + 1}/${searchMatchIds.length}` : '0件'}
              </span>
              {searchMatchIds.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="前の検索結果"
                    onClick={() => jumpSearchMatch(-1)}
                    className="w-6 h-6 rounded-full bg-surface-subtle hover:bg-[var(--kn-surface-hover)] text-ink-primary text-[11px] font-bold flex items-center justify-center transition-colors smooth-tap"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="次の検索結果"
                    onClick={() => jumpSearchMatch(1)}
                    className="w-6 h-6 rounded-full bg-surface-subtle hover:bg-[var(--kn-surface-hover)] text-ink-primary text-[11px] font-bold flex items-center justify-center transition-colors smooth-tap"
                  >
                    ↓
                  </button>
                </>
              )}
            </div>
          )}
          {chatSearchQuery ? (
            <button
              type="button"
              onClick={() => setChatSearchQuery('')}
              className="text-[11px] font-bold text-[var(--kn-text-secondary)] hover:text-ink-primary shrink-0 px-1.5 py-0.5 rounded-lg bg-[var(--kn-surface-subtle)] smooth-tap"
            >
              クリア
            </button>
          ) : null}
          <button
            type="button"
            aria-label="検索を閉じる"
            onClick={() => {
              setChatSearchOpen(false);
              setChatSearchQuery('');
            }}
            className="w-6 h-6 rounded-full text-[var(--kn-text-muted)] hover:text-ink-primary hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
          >
            <AppIcon name="close" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {props.subBanner}

      {pinnedNoticeText && (
        <div className="mx-3 mt-1.5 px-3.5 py-2 rounded-[12px] bg-[#FFFFFF] border border-line-subtle shadow-[0_2px_8px_rgba(25,31,40,0.06)] flex items-start gap-2 shrink-0">
          <button
            type="button"
            onClick={handleJumpToPinnedNotice}
            aria-label="お知らせのメッセージへ移動"
            className="flex items-start gap-2 flex-1 min-w-0 text-left smooth-tap"
          >
            <AppIcon name="bell" className="w-3.5 h-3.5 text-ink-primary shrink-0 mt-0.5" />
            <span className="text-[12px] font-semibold text-ink-primary leading-[1.35] break-words [overflow-wrap:anywhere] [word-break:normal] flex-1 min-w-0">{pinnedNoticeText}</span>
          </button>
          {canManagePinnedAnnouncement && (
            <button
              type="button"
              aria-label="お知らせ固定を解除"
              onClick={(e) => {
                e.stopPropagation();
                setPinnedAnnouncementMessage(null);
              }}
              className="text-[11px] font-bold text-[var(--kn-text-muted)] px-1 shrink-0"
            >
              ✕
            </button>
          )}
        </div>
      )}

      {/* Message Thread — Transparent over Continuous Full-Bleed Background */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <ChatFloatingDatePill label={floatingDateLabel} visible={floatingDateVisible} />
        <div
          ref={scrollContainerRef}
          onTouchStart={(e) => {
            userTouchActiveRef.current = true;
            touchStartYRef.current = e.touches[0]?.clientY ?? null;
            programmaticScrollBottomUntilRef.current = 0;
            lastUserScrollGestureAtRef.current = Date.now();
          }}
          onTouchEnd={() => {
            userTouchActiveRef.current = false;
            touchStartYRef.current = null;
            lastUserScrollGestureAtRef.current = Date.now();
          }}
          onTouchCancel={() => {
            userTouchActiveRef.current = false;
            touchStartYRef.current = null;
          }}
          onPointerDown={() => {
            lastUserScrollGestureAtRef.current = Date.now();
          }}
          onWheel={(e) => {
            programmaticScrollBottomUntilRef.current = 0;
            lastUserScrollGestureAtRef.current = Date.now();
            if (e.deltaY < 0) {
              entryPinToBottomRef.current = false;
              userScrolledUpRef.current = true;
            }
          }}
          onLoadCapture={() => {
            repinBottomIfPinned();
            window.requestAnimationFrame(repinBottomIfPinned);
          }}
          onLoadedMetadataCapture={() => {
            repinBottomIfPinned();
            window.requestAnimationFrame(repinBottomIfPinned);
          }}
          onErrorCapture={() => {
            repinBottomIfPinned();
          }}
          onScroll={(e) => {
            const el = e.currentTarget;
            const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            const nearBottom = distanceFromBottom <= 80;
            const userInitiatedScroll =
              (userTouchActiveRef.current || Date.now() - lastUserScrollGestureAtRef.current < 1500) &&
              Date.now() >= programmaticScrollBottomUntilRef.current;
            if (nearBottom) {
              programmaticScrollBottomUntilRef.current = 0;
              isNearBottomRef.current = true;
              userScrolledUpRef.current = false;
              if (!isNearBottom) setIsNearBottom(true);
              if (scrolledNewCount !== 0) setScrolledNewCount(0);
            } else if (userInitiatedScroll && distanceFromBottom > 120) {
              isNearBottomRef.current = false;
              userScrolledUpRef.current = true;
              entryPinToBottomRef.current = false;
              if (isNearBottom) setIsNearBottom(false);
            }
            handleChatScroll();
          }}
          onTouchMove={(e) => {
            lastUserScrollGestureAtRef.current = Date.now();
            const curY = e.touches[0]?.clientY;
            if (touchStartYRef.current !== null && curY !== undefined && curY - touchStartYRef.current > 10) {
              entryPinToBottomRef.current = false;
              userScrolledUpRef.current = true;
              programmaticScrollBottomUntilRef.current = 0;
            }
            handleChatTouchMove();
          }}
          onClick={() => setContextMenuMsgId(null)}
          className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-1.5 bg-transparent"
        >
        {hasMoreOlderMessages && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={() => {
                entryPinToBottomRef.current = false;
                userScrolledUpRef.current = true;
                const el = scrollContainerRef.current;
                if (el) {
                  prependAnchorRef.current = {
                    prevScrollHeight: el.scrollHeight,
                    prevScrollTop: el.scrollTop,
                  };
                }
                loadMoreOlderMessages();
              }}
              className="px-3.5 py-1 kn-control bg-[#FFFFFF]/90 border border-line-subtle text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-ink-primary smooth-tap"
            >
              以前のメッセージを表示（残り{hiddenMessageCount}件）
            </button>
          </div>
        )}
        <div
          ref={chatListWrapperRef}
          className="flex flex-col"
          style={
            chatTopSpacerPx > 0 || chatBottomSpacerPx > 0
              ? { paddingTop: chatTopSpacerPx, paddingBottom: chatBottomSpacerPx }
              : undefined
          }
        >
        {renderedMessages.map((m, idx) => {
          const absIdx = chatStartIdx + idx;
          const dateBucket = getChatDateBucketKey(m.createdAtIso, m.time, { now: chatNowMs });
          const prevMsg = absIdx > 0 ? progressiveMessages[absIdx - 1] : undefined;
          const prevDateBucket = prevMsg
            ? getChatDateBucketKey(prevMsg.createdAtIso, prevMsg.time, { now: chatNowMs })
            : null;
          const showDateDivider = dateBucket !== prevDateBucket;
          const dateLabel = formatChatDateDividerLabel(m.createdAtIso, m.time, { now: chatNowMs });
          const cluster = clusterFlags[absIdx] ?? {
            isClusterStart: true,
            isClusterEnd: true,
            showSenderHeader: false,
            showTimestamp: true,
          };
          const isFirstUnread = Boolean(firstUnreadMsgId && firstUnreadMsgId === m.id);

          if (m.from === 'system') {
            return (
              <div
                key={m.id}
                ref={measureChatRowRef(absIdx)}
                data-chat-date-label={dateLabel}
                className="w-full mt-2.5 first:mt-0"
              >
                {showDateDivider && <ChatInlineDateDivider label={dateLabel} />}
                <div className="flex justify-center my-1">
                  <span className="max-w-[88%] px-3.5 py-1 kn-tag bg-[#FFFFFF]/85 text-[var(--kn-text-secondary)] text-center shadow-[0_1px_2px_rgba(25,31,40,0.04)]">
                    {m.text}
                  </span>
                </div>
              </div>
            );
          }
          const isMe = m.from === 'me';
          const effectiveReactions =
            serverReactionCounts[m.id] !== undefined ? serverReactionCounts[m.id] : (m.reactions ?? {});
          const rxEntries = Object.entries(effectiveReactions).filter(([, c]) => c > 0);
          const incomingLabel = m.actorName || m.senderName;

          return (
            <div
              key={m.id}
              data-chat-date-label={dateLabel}
              ref={(el) => {
                msgRefs.current[m.id] = el;
                measureChatRowRef(absIdx)(el);
              }}
              className={`relative flex flex-col ${isMe ? 'items-end' : 'items-start'} ${
                absIdx === 0 ? '' : cluster.isClusterStart ? 'mt-2.5' : 'mt-1'
              }`}
            >
              {showDateDivider && <ChatInlineDateDivider label={dateLabel} />}
              {isFirstUnread && (
                <div className="w-full flex items-center gap-2 my-2" aria-label="ここから未読メッセージ">
                  <span className="h-[1px] flex-1 bg-brand/25" />
                  <span className="px-2.5 py-0.5 kn-tag crayon-blue-badge">
                    ここから未読メッセージ
                  </span>
                  <span className="h-[1px] flex-1 bg-brand/25" />
                </div>
              )}
              {props.isGroupRoom && !isMe && cluster.showSenderHeader && incomingLabel && (
                <span className="text-[11px] font-semibold text-ink-secondary mb-1 ml-1">
                  {incomingLabel}
                </span>
              )}

              <div
                {...replySwipe(() => {
                    setReplyTarget(m);
                    setContextMenuMsgId(null);
                    composerFocusRef.current?.();
                  }, handleBubblePointerUp, !props.isReadOnlyChannel)}
                  onPointerDown={() => handleBubblePointerDown(m.id)}
                onPointerUp={handleBubblePointerUp}
                onPointerCancel={handleBubblePointerUp}
                onClick={(e) => handleBubbleTap(m, e)}
                className="max-w-[80%] select-none"
              >
                {m.replyPreview && m.replyPreview !== 'メディア' && (m.replyToId || m.replyPreview.length > 0) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (m.replyToId) scrollToMessage(m.replyToId);
                    }}
                    className={`mb-1 px-2.5 py-1 rounded-xl border-l-2 text-left text-[11px] truncate block max-w-full ${
                      isMe
                        ? 'bg-[#191F28] border-[#FFFFFF]/60 text-[#E5E8EB]'
                        : 'bg-surface-subtle border-[#191F28] text-[var(--kn-text-muted)]'
                    }`}
                  >
                    {m.replyPreview}
                  </button>
                )}

                {m.mediaType === 'image' ? (
                  m.mediaUrls && m.mediaUrls.length >= 2 ? (
                    <div className="space-y-1">
                      <div
                        className="rounded-2xl overflow-hidden w-[min(68vw,272px)] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.06)]"
                      >
                        <div
                          className={`grid gap-[2px] bg-[#E5E8EB] ${
                            m.mediaUrls.length >= 5 ? 'grid-cols-3' : 'grid-cols-2'
                          }`}
                        >
                          {m.mediaUrls.slice(0, 6).map((ref, idx) => {
                            const tileSrc = resolveChatMediaDisplayUrl(ref, resolvedMediaMap);
                            const spanFull = m.mediaUrls!.length === 3 && idx === 0;
                            return (
                              <button
                                key={`${m.id}-album-${idx}`}
                                type="button"
                                aria-label={`写真 ${idx + 1}枚目を拡大`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void openMediaBubble(m, idx);
                                }}
                                className={`relative overflow-hidden bg-[#F2F4F6] smooth-tap ${
                                  spanFull ? 'col-span-2 aspect-[2/1]' : 'aspect-square'
                                }`}
                              >
                                {tileSrc ? (
                                  <CachedNativeImg
                                    src={tileSrc}
                                    alt={`${m.fileName || '写真'} (${idx + 1})`}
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
                        {m.text && !m.text.startsWith('[写真') && (
                          <div className="px-3 py-2 text-[13px] text-[var(--kn-text-primary)] leading-snug break-words">
                            {m.text}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : m.mediaUrl ? (
                    (() => {
                      const resolvedMediaUrl = resolveChatMediaDisplayUrl(m.mediaUrl, resolvedMediaMap);
                      return (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (m.mediaUrl && mediaExpiredMap[m.mediaUrl]) {
                              return;
                            }
                            if (m.mediaUrl && mediaFailedMap[m.mediaUrl]) {
                              retryMediaRef(m.mediaUrl);
                              return;
                            }
                            void openMediaBubble(m);
                          }}
                          className="rounded-2xl overflow-hidden block w-fit max-w-[min(66vw,280px)] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.06)]"
                        >
                          <ChatSentPhotoThumb
                            src={resolvedMediaUrl}
                            alt={m.fileName || '送信画像'}
                            mediaWidth={m.mediaWidth}
                            mediaHeight={m.mediaHeight}
                            downloadProgress={mediaProgressMap[m.mediaUrl] ?? 0}
                            failed={Boolean(mediaFailedMap[m.mediaUrl])}
                            expired={Boolean(mediaExpiredMap[m.mediaUrl])}
                            maxW={280}
                            maxH={320}
                          />
                        </button>
                      );
                    })()
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openMediaBubble(m);
                      }}
                      className="w-[180px] h-[220px] rounded-[18px] overflow-hidden relative shadow-[0_4px_14px_rgba(25,31,40,0.08)] smooth-tap block"
                    >
                      <EditorialPhoto scene={m.scene ?? 'vinyl_corner'} caption="" />
                    </button>
                  )
                ) : m.mediaType === 'video' ? (
                  (() => {
                    const resolvedVideoUrl = resolveChatMediaDisplayUrl(m.mediaUrl, resolvedMediaMap);
                    return (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="rounded-2xl overflow-hidden border border-line-subtle bg-[#191F28] w-[min(68vw,320px)] max-w-full"
                      >
                        {resolvedVideoUrl ? (
                          <video
                            src={resolvedVideoUrl}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full max-h-[260px] object-contain bg-[#191F28]"
                          />
                        ) : m.mediaUrl ? (
                          <div className="w-full h-[140px] flex items-center justify-center text-[11px] text-[#FFFFFF]/70">
                            動画を読み込み中...
                          </div>
                        ) : null}
                        <div className="px-3 py-1.5 bg-[#FFFFFF] flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-ink-primary truncate">{m.fileName || '動画'}</span>
                          {m.mediaUrl && (
                            <a
                              href={resolvedVideoUrl || '#'}
                              download={m.fileName || 'video.mp4'}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (!m.mediaUrl) {
                                  e.preventDefault();
                                  return;
                                }
                                const downloadUrl = isDirectPlayableMediaUrl(m.mediaUrl)
                                  ? m.mediaUrl
                                  : resolvedVideoUrl || (await getChatMediaSignedUrl(m.mediaUrl));
                                if (isAndroidNativeApp()) {
                                  e.preventDefault();
                                  await saveMediaUrlFile({
                                    url: downloadUrl,
                                    filename: m.fileName || 'video.mp4',
                                    mimeType: m.mimeType || 'video/mp4',
                                    showNativeToast: true,
                                  });
                                  return;
                                }
                                if (!isDirectPlayableMediaUrl(m.mediaUrl)) {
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
                  })()
                ) : m.mediaType === 'audio' ? (
                  (() => {
                    const resolvedAudioUrl = resolveChatMediaDisplayUrl(m.mediaUrl, resolvedMediaMap);
                    return (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`p-2.5 rounded-2xl border space-y-1.5 w-[min(70vw,320px)] max-w-full ${
                          isMe ? 'bg-[var(--kn-brand)] border-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]' : 'bg-[#FFFFFF] border-line-subtle text-ink-primary'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold truncate inline-flex items-center gap-1">
                            <AppIcon name="mic" className="w-3.5 h-3.5" />
                            <span>{m.fileName || '音声ファイル'}</span>
                          </span>
                          <span className="font-num text-[11px] shrink-0 text-ink-secondary">
                            {formatFileSizeLabel(m.fileSize)}
                          </span>
                        </div>
                        {resolvedAudioUrl && (
                          <audio src={resolvedAudioUrl} controls preload="metadata" className="w-full h-8" />
                        )}
                      </div>
                    );
                  })()
                ) : m.mediaType === 'file' ? (
                  <a
                    href={m.mediaUrl || '#'}
                    download={m.fileName || 'attachment'}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (!m.mediaUrl) {
                        e.preventDefault();
                        return;
                      }
                      const isDirectUrl =
                        m.mediaUrl.startsWith('blob:') ||
                        m.mediaUrl.startsWith('data:') ||
                        m.mediaUrl.startsWith('http');
                      if (isAndroidNativeApp()) {
                        e.preventDefault();
                        const resolved = isDirectUrl ? m.mediaUrl : await getChatMediaSignedUrl(m.mediaUrl);
                        await saveMediaUrlFile({
                          url: resolved,
                          filename: m.fileName || 'attachment',
                          mimeType: m.mimeType,
                          showNativeToast: true,
                        });
                        return;
                      }
                      if (!isDirectUrl) {
                        e.preventDefault();
                        const url = await getChatMediaSignedUrl(m.mediaUrl);
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }
                    }}
                    className={`px-4 py-2.5 rounded-[18px] flex items-center gap-2.5 text-left smooth-tap shadow-[0_2px_10px_rgba(25,31,40,0.06)] ${
                      isMe
                        ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-xl bg-surface-subtle text-ink-primary flex items-center justify-center shrink-0">
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="16" y1="13" x2="8" y2="13" />
                        <line x1="16" y1="17" x2="8" y2="17" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="text-[12px] font-bold truncate max-w-[170px]">{m.fileName || '添付ファイル'}</div>
                      <div className="font-num text-[11px] text-ink-secondary">
                        {formatFileSizeLabel(m.fileSize)} · タップで開く/保存
                      </div>
                    </div>
                  </a>
                ) : m.mediaType === 'voice' ? (
                  <div
                    className={`px-3.5 py-2.5 rounded-[18px] flex items-center gap-2.5 shadow-[0_2px_10px_rgba(25,31,40,0.06)] ${
                      isMe
                        ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleVoicePlay(m);
                      }}
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                        isMe ? 'bg-[#FFFFFF] text-ink-primary' : 'bg-[#191F28] text-[#FFFFFF]'
                      }`}
                    >
                      <AppIcon name={playingVoiceId === m.id ? 'pause' : 'play'} className="w-3 h-3" />
                    </button>
                    <div className="flex items-center gap-[2px] h-5">
                      {WAVE_BARS.map((h, idx) => (
                        <span
                          key={idx}
                          className={`w-[2.5px] rounded-full ${
                        'bg-[#191F28]/75'
                          }`}
                          style={{ height: `${Math.max(25, playingVoiceId === m.id ? ((h + idx * 17) % 90) + 10 : h)}%` }}
                        />
                      ))}
                    </div>
                    <span className="font-num text-[11px] shrink-0">{m.voiceDurationSec ?? 5}s</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = voiceSpeed === 1 ? 1.5 : 1;
                        setVoiceSpeed(next);
                        if (audioElRef.current) audioElRef.current.playbackRate = next;
                      }}
                      className={`px-1.5 py-0.5 kn-tag font-num ${
                        isMe ? 'bg-white/20 text-white' : 'bg-surface-subtle text-ink-primary'
                      }`}
                    >
                      {voiceSpeed}x
                    </button>
                  </div>
                ) : (() => {
                  const meetup = parseMeetupText(m.text);
                  if (meetup) {
                    return (
                      <div
                        className={`px-4 py-3 rounded-[18px] space-y-2 w-[min(68vw,310px)] min-w-[180px] max-w-full shadow-[0_2px_10px_rgba(25,31,40,0.06)] ${
                          isMe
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
                        <div className="text-[13px] font-bold leading-snug break-words">
                          {meetup.label}
                        </div>
                        {typeof meetup.lat === 'number' && typeof meetup.lng === 'number' && (
                          <button
                            type="button"
                            onClick={() =>
                              setViewingMeetupPin({
                                label: meetup.label,
                                lat: meetup.lat!,
                                lng: meetup.lng!,
                              })
                            }
                            className={`w-full py-1.5 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition smooth-tap ${
                              isMe
                                ? 'bg-[#FFFFFF] text-ink-primary'
                                : 'bg-surface-subtle text-ink-primary border border-line-subtle'
                            }`}
                          >
                            <AppIcon name="map" className="w-3.5 h-3.5" />
                            <span>コマナビマップで確認</span>
                          </button>
                        )}
                        {!isMe && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {['了解、向かいます', '時間や場所を少し相談したいです'].map((replyText) => (
                              <button
                                key={replyText}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  props.onSendMessage({ from: 'me', text: replyText, mediaType: 'text' });
                                }}
                                className="px-2 py-1 rounded-lg bg-surface-subtle border border-line-subtle hover:border-[#191F28] text-[11px] font-bold text-ink-primary smooth-tap"
                              >
                                {replyText}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  }
                  const isScheduleNotice =
                    Boolean(props.onApplyNoticeToTimetable) && isActionableScheduleNoticeMessage(m);
                  const standaloneEmoji = !isScheduleNotice
                    ? isStandaloneEmojiMessage(m.text)
                    : { isEmojiOnly: false, count: 0 };
                  if (standaloneEmoji.isEmojiOnly) {
                    return (
                      <div
                        className={`px-1 py-0.5 native-emoji select-none ${getStandaloneEmojiSizeClass(
                          standaloneEmoji.count
                        )} ${isMe ? 'text-right' : 'text-left'}`}
                      >
                        {m.text.trim()}
                      </div>
                    );
                  }
                  return (
                    <div
                      className={`px-4 py-2.5 rounded-[18px] text-[15px] leading-[1.55] whitespace-pre-wrap ${
                        isMe
                          ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shadow-[0_2px_10px_rgba(25,31,40,0.12)]'
                          : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary shadow-[0_2px_10px_rgba(25,31,40,0.06)]'
                      }`}
                    >
                      <div className="break-words whitespace-pre-wrap">
                        {m.text.split(/(https?:\/\/[^\s]+)/g).map((part, pIdx) =>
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
                            <React.Fragment key={pIdx}>
                              {renderHighlightedChatText(part, chatSearchQuery)}
                            </React.Fragment>
                          )
                        )}
                      </div>
                      {isScheduleNotice && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onApplyNoticeToTimetable?.(m.text);
                          }}
                          className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 kn-control crayon-yellow-badge text-[11px] font-bold hover:brightness-95 smooth-tap"
                        >
                          <AppIcon name="calendar" className="w-3 h-3" />
                          <span>時間割に反映 ›</span>
                        </button>
                      )}
                    </div>
                  );
                })()}

                {rxEntries.length > 0 && (
                  <div className={`flex flex-wrap gap-1 mt-1 ${isMe ? 'justify-end' : 'justify-start'}`}>
                    {rxEntries.map(([em, count]) => {
                      const displayEmoji = normalizeReactionEmoji(em);
                      const normalizedMine = myReactions[m.id] ? normalizeReactionEmoji(myReactions[m.id]) : '';
                      const active = normalizedMine === displayEmoji;
                      return (
                        <button
                          key={em}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleReaction(m.id, displayEmoji);
                          }}
                          className={`px-2 py-0.5 kn-control text-[13px] leading-none font-num shadow-[0_1px_4px_rgba(25,31,40,0.08)] inline-flex items-center gap-1 transition ${
                            active
                              ? 'bg-[#191F28] text-[#FFFFFF] ring-1 ring-[#191F28]'
                              : 'bg-[#FFFFFF] text-ink-primary ring-1 ring-black/[0.06]'
                          }`}
                        >
                          <span className="native-emoji">{displayEmoji}</span>
                          {count > 1 ? <span className="text-[11px] font-bold">{count}</span> : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              {(cluster.showTimestamp || m.deliveryStatus === 'sending' || m.deliveryStatus === 'failed' || (isMe && localMessages[localMessages.length - 1]?.id === m.id)) && (
                <div className="flex items-center gap-1.5 mt-0.5">
                  {isMe && m.deliveryStatus === 'failed' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onRetryMessage?.(m);
                      }}
                      className="px-1.5 py-0.5 kn-control crayon-pink-badge text-[11px] font-bold smooth-tap"
                    >
                      送信失敗 · 再送
                    </button>
                  )}
                  {isMe && m.deliveryStatus === 'sending' && (
                    <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">送信中...</span>
                  )}
                  {isMe && m.deliveryStatus !== 'failed' && m.deliveryStatus !== 'sending' && localMessages[localMessages.length - 1]?.id === m.id && props.lastOutgoingRead !== false && (
                    <span className="text-[11px] font-semibold text-ink-secondary">既読</span>
                  )}
                  <span className="font-num tabular-nums text-[11px] text-ink-secondary">
                    {formatChatBubbleTime(m.createdAtIso, m.time, { now: chatNowMs })}
                  </span>
                </div>
              )}
            </div>
          );
        })}
        </div>

        {localUploadingPhotos.map((opt) => (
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

        {(partnerTyping || props.externalPartnerTyping) && (
          <div className="flex items-start mt-2">
            <div className="px-4 py-2 rounded-[18px] rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.06)] text-[11px] text-[var(--kn-text-muted)] inline-flex items-center gap-1.5">
              <span>入力中</span>
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                <span className="w-1 h-1 rounded-full bg-[#6B7684] kn-typing-dot [animation-delay:-0.25s]" />
                <span className="w-1 h-1 rounded-full bg-[#6B7684] kn-typing-dot [animation-delay:-0.12s]" />
                <span className="w-1 h-1 rounded-full bg-[#6B7684] kn-typing-dot" />
              </span>
            </div>
          </div>
        )}
        </div>
        {!isNearBottom && (
          <button
            type="button"
            onClick={() => scrollThreadToBottom('smooth')}
            aria-label="最新メッセージへ移動"
            className="absolute right-3.5 bottom-3 z-20 px-3 py-1.5 kn-control bg-[#FFFFFF]/95 border border-line-subtle shadow-[0_4px_14px_rgba(25,31,40,0.12)] text-[11px] font-bold text-ink-primary inline-flex items-center gap-1 smooth-tap"
          >
            {scrolledNewCount > 0 ? (
              <>
                <span className="text-brand">新着{scrolledNewCount}件</span>
                <span>↓</span>
              </>
            ) : (
              <span>↓ 最新</span>
            )}
          </button>
        )}
      </div>

      {/* Reply Quote Bar */}
      {replyTarget && (
        <div className="mx-3 mb-1.5 px-3.5 py-2 rounded-[18px] bg-[#FFFFFF] border border-line-subtle shadow-[0_2px_10px_rgba(25,31,40,0.06)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 border-l-2 border-[#191F28] pl-2">
            <div className="text-[11px] font-bold text-ink-primary">返信先</div>
            <div className="text-[11px] text-[var(--kn-text-muted)] truncate">
              {getReplyPreviewText(replyTarget) || 'メッセージ'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="w-6 h-6 rounded-full bg-surface-subtle text-ink-primary text-[11px] shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Karrot-Style Campus Meetup Spot Drawer (5 Presets + Free Text + KomaNavi Map Pin) */}
      {spotDrawerOpen && (
        <div
          ref={spotDrawerRef}
          className="mx-3 mb-1.5 px-3.5 py-2.5 rounded-[18px] bg-[#FFFFFF]/95 shadow-[0_4px_16px_rgba(25,31,40,0.08)] space-y-2 shrink-0 anim-fade"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-ink-primary inline-flex items-center gap-1">
              <AppIcon name="pin" className="w-3.5 h-3.5" />
              <span>待ち合わせ場所を提案</span>
            </span>
          <button type="button" aria-label="待ち合わせ場所の提案を閉じる" onClick={() => setSpotDrawerOpen(false)} className="min-w-[44px] min-h-[44px] text-[11px] text-[var(--kn-text-muted)] px-1">
              ✕
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {MEETUP_PRESET_SPOTS.map((spot) => (
              <button
                key={spot}
                type="button"
                onClick={() => {
                  props.onSendMessage({
                    from: 'me',
                    text: buildMeetupText(spot),
                    mediaType: 'text',
                  });
                  setSpotDrawerOpen(false);
                }}
                className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[#E5E8EB] text-[11px] font-bold text-ink-primary smooth-tap"
              >
                {spot}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={customSpotDraft}
              onChange={(e) => setCustomSpotDraft(e.target.value)}
              placeholder="場所を入力"
              maxLength={40}
              className="flex-1 min-w-0 px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] focus:bg-[#FFFFFF] focus:ring-1 focus:ring-[#191F28] text-[11px] text-ink-primary outline-none"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && customSpotDraft.trim()) {
                  e.preventDefault();
                  props.onSendMessage({
                    from: 'me',
                    text: buildMeetupText(customSpotDraft),
                    mediaType: 'text',
                  });
                  setCustomSpotDraft('');
                  setSpotDrawerOpen(false);
                }
              }}
            />
            <button
              type="button"
              onClick={() => {
                if (!customSpotDraft.trim()) return;
                props.onSendMessage({
                  from: 'me',
                  text: buildMeetupText(customSpotDraft),
                  mediaType: 'text',
                });
                setCustomSpotDraft('');
                setSpotDrawerOpen(false);
              }}
              disabled={!customSpotDraft.trim()}
              className="px-3 py-1.5 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold disabled:opacity-35 shrink-0 smooth-tap"
            >
              送信
            </button>
            <button
              type="button"
              title="コマナビマップで正確なピンを指定"
              onClick={() => {
                setPickedPin(defaultMapCenter);
                setPickedPinLabel(customSpotDraft.trim());
                setMapPickerOpen(true);
              }}
              className="px-2.5 py-1.5 kn-control bg-[#FFFFFF] border border-[#191F28] text-ink-primary text-[11px] font-bold inline-flex items-center gap-1 shrink-0 smooth-tap"
            >
              <AppIcon name="map" className="w-3.5 h-3.5" />
              <span>地図</span>
            </button>
          </div>
        </div>
      )}

      {inlineToast && !props.onToast && (
        <div
          role="status"
          className="mx-3 mb-1.5 px-3.5 py-2 rounded-2xl bg-[#191F28] text-white text-[12px] font-semibold text-center shadow-lg shrink-0"
        >
          {inlineToast}
        </div>
      )}

      <input ref={photoInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} className="hidden" onChange={handlePickPhoto} />
      <input ref={tgPhotoInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} multiple className="hidden" onChange={(e) => void handlePickTgPhotos(e)} />
      <input ref={tgNativeCamInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handlePickTgPhotos(e, true)} />
      <input ref={fileInputRef} type="file" accept={CHAT_ATTACHMENT_ACCEPT} className="hidden" onChange={handlePickFile} />

      {props.isReadOnlyChannel ? (
        <div className="mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom,0px))] mt-1 px-4 py-3 rounded-2xl bg-[#FFFFFF] border border-black/[0.08] text-center text-[12px] font-semibold text-ink-secondary shadow-[0_2px_10px_rgba(25,31,40,0.04)] shrink-0">
          {props.readOnlyNoticeText || '配信専用チャンネル'}
        </div>
      ) : (
        <RichChatComposer
          draftStorageKey={draftStorageKey}
          isEarlyChat={isEarlyChat}
          recording={recording}
          recordSec={recordSec}
          uploading={uploading}
          tgAttachTab={tgAttachTab}
          spotDrawerOpen={spotDrawerOpen}
          onOpenAttachTab={(tab) => {
            setSpotDrawerOpen(false);
            if (tab === 'location') setPickedPin(defaultMapCenter);
            setTgAttachTab(tab);
          }}
          onStartVoiceRecording={() => void startVoiceRecording()}
          onStopVoiceRecording={(send) => void stopVoiceRecording(send)}
          onBroadcastTyping={broadcastTyping}
          onSendCleanText={handleSendCleanText}
          onToast={props.onToast}
          focusRef={composerFocusRef}
        />
      )}

      {/* Photo Preview & Quality Sheet (Apple x Setlog Clean Sheet — Permanent Photo) */}
      {pendingPhoto && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] text-ink-primary flex flex-col justify-between px-4 pt-3 pb-5">
            <div className="flex items-center justify-between py-1">
              <button
                type="button"
                onClick={() => setPendingPhoto(null)}
                aria-label="閉じる"
                className="w-8 h-8 rounded-full bg-surface-subtle text-ink-primary flex items-center justify-center smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
              <span className="text-[14px] font-bold tracking-tight text-ink-primary">写真を確認・送信</span>
              <button
                type="button"
                onClick={() =>
                  void openImagePreview(
                    pendingPhoto.file,
                    async (edited) => {
                      const nextFile = edited[0];
                      if (!nextFile) return;
                      const staged = await prepareStagedChatPhoto(nextFile, 'edit');
                      setPendingPhoto({
                        file: staged.file,
                        previewUrl: staged.previewUrl,
                        width: staged.width,
                        height: staged.height,
                      });
                    },
                    {
                      title: '写真の調整',
                      defaultAspect: 'original',
                      defaultMaxSide: pendingQualityMode === 'hd' ? 1920 : 1280,
                      confirmLabel: '適用',
                    }
                  )
                }
                className="px-2.5 py-1 rounded-full bg-surface-subtle hover:bg-surface-hover text-[11.5px] font-bold text-ink-primary smooth-tap"
              >
                サイズ・切り抜き
              </button>
            </div>
            <div className="flex-1 my-3 rounded-[24px] overflow-hidden flex items-center justify-center bg-[#F9FAFB] p-3">
              <Image
                src={pendingPhoto.previewUrl}
                alt="送信写真"
                width={960}
                height={960}
                unoptimized
                className="w-auto h-auto max-h-full max-w-full object-contain rounded-[18px]"
              />
            </div>
            <div className="space-y-3">
              {/* 2-Tier WebP Quality Selector (Apple Segmented Style) */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[18px] bg-surface-subtle">
                {(
                  [
                    { id: 'standard' as const, label: '標準画質', sub: '最大200KB · 軽量' },
                    { id: 'hd' as const, label: '高画質', sub: '最大500KB · 板書向け' },
                  ] as const
                ).map((q) => {
                  const selected = pendingQualityMode === q.id;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setPendingQualityMode(q.id)}
                      className={`py-2 px-3 rounded-[12px] text-left transition ${
                        selected
                          ? 'bg-[#FFFFFF] text-ink-primary shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                          : 'bg-transparent text-[var(--kn-text-muted)] hover:text-ink-primary'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[12px] font-bold leading-tight">{q.label}</span>
                        {selected && (
                          <span className="w-4 h-4 rounded-full bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold flex items-center justify-center shrink-0">
                            ✓
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] mt-0.5 text-[var(--kn-text-muted)]">
                        {q.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
              {photoUploadError && (
                <div role="alert" className="px-1 text-[12px] font-semibold text-[#BC1B2A] flex items-center justify-between gap-2">
                  <span className="truncate">{photoUploadError}</span>
                  <button
                    type="button"
                    onClick={() => void handleSendPendingPhoto()}
                    className="shrink-0 px-3 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold text-[11px]"
                  >
                    再試行
                  </button>
                </div>
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleSendPendingPhoto()}
                className="w-full h-[50px] rounded-[18px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[15px] font-bold smooth-tap disabled:opacity-60"
              >
                {uploading ? '送信中...' : '送信する'}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Fullscreen Photo & Album Lightbox (isolated pinch/double-tap zoom — never zooms app viewport) */}
      {viewer && (
        <ModalPortal>
          <ChatPhotoLightbox
            items={viewer.items}
            initialIndex={viewer.initialIndex}
            onClose={() => setViewer(null)}
          />
        </ModalPortal>
      )}

      {/* Telegram-Style Half-Screen Unified Attachment Sheet with Solid White Floating Islands */}
      {tgAttachTab && (
        <ModalPortal>
          <div ref={tgAttachSheet.overlayRef} className={getExpandableSheetOverlayClass(tgAttachSheet.isFullscreen, 'z-50')}>
            <div
              onClick={tgAttachSheet.animateClose}
              className="absolute inset-0 bg-[#191F28]/40 anim-fade"
            />
            <div
              ref={tgAttachSheet.sheetRef}
              {...tgAttachSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(
                tgAttachSheet.isFullscreen,
                tgAttachSheet.hasSheetInteracted,
                `kn-attach-size rounded-t-[24px] ${
                  tgAttachTab === 'file' ? 'bg-[var(--kn-bg)]' : 'bg-[var(--kn-surface)]'
                }`
              )} shadow-2xl`}
            >
              <TelegramAttachSheetHeader
                activeTab={tgAttachTab}
                selectedCount={tgStagedPhotos.length}
                isFullscreen={tgAttachSheet.isFullscreen}
                grabberProps={tgAttachSheet.grabberProps}
                headerDragZoneRef={tgAttachSheet.headerDragZoneRef}
                headerHandlers={tgAttachSheet.headerHandlers}
                onOpenAlbum={() => tgPhotoInputRef.current?.click()}
                onClose={tgAttachSheet.animateClose}
              />

              <div
                ref={tgAttachSheet.scrollRef}
                className={`relative flex-1 min-h-0 flex flex-col overflow-hidden ${
                  tgAttachTab === 'file' ? 'bg-[var(--kn-bg)]' : 'bg-[var(--kn-surface)]'
                }`}
              >
                {tgAttachTab === 'gallery' && (
                  <TelegramGalleryPanel
                    stagedPhotos={tgStagedPhotos}
                    deviceGalleryPhotos={deviceGalleryPhotos}
                    loadingGallery={loadingGallery}
                    permissionRequired={galleryPermissionRequired}
                    cameraReady={tgCameraReady}
                    bindVideo={bindVideo}
                    onCaptureCamera={handleCaptureTgCameraFrame}
                    onRequestGalleryAccess={() => void requestGalleryAccess()}
                    onOpenAlbum={() => tgPhotoInputRef.current?.click()}
                    onRemoveStagedPhoto={(id) =>
                      setTgStagedPhotos((prev) => prev.filter((p) => p.id !== id))
                    }
                    onToggleDevicePhoto={(photo) => void handleToggleTgDevicePhoto(photo)}
                    recentImages={localMessages
                      .filter((m) => m.mediaType === 'image' && m.mediaUrl)
                      .slice(-9)
                      .reverse()
                      .map((m) => ({
                        id: `hist-${m.id}`,
                        previewUrl: resolveChatMediaDisplayUrl(m.mediaUrl, resolvedMediaMap) ?? null,
                        label: m.fileName || '共有済み写真',
                        onSelect: () => {
                          setTgAttachTab(null);
                          void openMediaBubble(m);
                        },
                      }))}
                    qualityMode={pendingQualityMode}
                    onChangeQualityMode={setPendingQualityMode}
                    groupPhotos={groupStagedPhotos}
                    onChangeGroupPhotos={setGroupStagedPhotos}
                    caption={tgCaption}
                    onChangeCaption={setTgCaption}
                    uploading={uploading}
                    uploadError={tgStagedUploadError}
                    onSend={() => void handleSendTgPhotos()}
                  />
                )}

                {tgAttachTab === 'file' && (
                  <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar p-3 pb-[calc(76px+var(--sab))] gap-3">
                    <div className="rounded-[18px] bg-[var(--kn-surface)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setTgAttachTab(null);
                          fileInputRef.current?.click();
                        }}
                        className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition smooth-tap"
                      >
                        <div className="w-10 h-10 rounded-[12px] bg-[#E5F7F0] text-[#0F9D58] flex items-center justify-center shrink-0">
                          <AppIcon name="folder" className="w-5 h-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">端末のファイル</div>
                          <div className="text-[12px] text-[var(--kn-text-muted)] truncate">PDF · Office資料 · ZIP（最大25MB）</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPendingQualityMode('hd');
                          tgPhotoInputRef.current?.click();
                        }}
                        className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition smooth-tap"
                      >
                        <div className="w-10 h-10 rounded-[12px] bg-[#FFF2E2] text-[#D97706] flex items-center justify-center shrink-0">
                          <AppIcon name="image" className="w-5 h-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">ギャラリー</div>
                          <div className="text-[12px] text-[var(--kn-text-muted)] truncate">写真・動画を高画質で送信</div>
                        </div>
                      </button>

                      {FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures && (
                        <button
                          type="button"
                          onClick={() => {
                            setTgAttachTab(null);
                            void startVoiceRecording();
                          }}
                          className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition smooth-tap"
                        >
                          <div className="w-10 h-10 rounded-[12px] bg-[#E8F3FF] text-[#3182F6] flex items-center justify-center shrink-0">
                            <AppIcon name="mic" className="w-5 h-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">ボイスメッセージを録音</div>
                            <div className="text-[12px] text-[var(--kn-text-muted)] truncate">その場で録音してトークへ送信</div>
                          </div>
                        </button>
                      )}
                    </div>

                    {/* Recent Files Section */}
                    <div className="flex-1 flex flex-col rounded-[18px] bg-[var(--kn-surface)] p-3.5 space-y-2">
                      <div className="text-[13px] font-bold text-[#3182F6] px-1">最近のファイル</div>
                      {(() => {
                        const roomRecent: Array<{
                          id: string;
                          name: string;
                          size: number;
                          mimeType: string;
                          mediaType: ChatMediaType;
                          mediaUrl?: string;
                        }> = [];
                        for (const m of [...drawerFiles, ...drawerVoices].slice(-12).reverse()) {
                          const name = m.fileName || m.text.replace(/^\[.*?\]\s*/, '') || '共有ファイル';
                          const size = m.fileSize ?? 0;
                          if (roomRecent.some((g) => g.name === name && g.size === size)) continue;
                          roomRecent.push({
                            id: m.id,
                            name,
                            size,
                            mimeType: m.mimeType || 'application/octet-stream',
                            mediaType: (m.mediaType ?? 'file') as ChatMediaType,
                            mediaUrl: resolveChatMediaDisplayUrl(m.mediaUrl, resolvedMediaMap),
                          });
                        }
                        const mergedRecent = roomRecent;
                        if (mergedRecent.length === 0) {
                          return (
                            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                              <div className="w-10 h-10 rounded-2xl bg-[var(--kn-bg)] flex items-center justify-center text-[var(--kn-text-muted)] mb-2">
                                <AppIcon name="folder" className="w-5 h-5" />
                              </div>
                              <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">最近のファイルはありません</div>
                            </div>
                          );
                        }
                        return (
                          <div className="divide-y divide-[var(--kn-border-subtle)]">
                            {mergedRecent.slice(0, 12).map((rf) => {
                              const badge = getFileExtensionBadge(rf.name);
                              return (
                                <button
                                  key={rf.id}
                                  type="button"
                                  onClick={() => {
                                    if (!rf.mediaUrl) {
                                      fileInputRef.current?.click();
                                      return;
                                    }
                                    props.onSendMessage({
                                      from: 'me',
                                      text: `[ファイル] ${rf.name}`,
                                      mediaType: rf.mediaType,
                                      mediaUrl: rf.mediaUrl,
                                      fileName: rf.name,
                                      fileSize: rf.size,
                                      mimeType: rf.mimeType,
                                      viewMode: 'keep',
                                      maxViews: null,
                                    });
                                    setTgAttachTab(null);
                                  }}
                                  className="w-full py-2.5 px-1 flex items-center gap-3 text-left hover:bg-[var(--kn-surface-subtle)] rounded-xl transition smooth-tap"
                                >
                                  <div
                                    className="w-10 h-10 rounded-xl flex items-center justify-center text-[11px] font-extrabold shrink-0"
                                    style={{ backgroundColor: badge.bg, color: badge.fg }}
                                  >
                                    {badge.label}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{rf.name}</div>
                                    <div className="font-num text-[11px] text-[var(--kn-text-muted)]">
                                      {rf.size > 0 ? formatFileSizeLabel(rf.size) : '履歴ファイル'}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                )}

                {tgAttachTab === 'location' && (
                  <ChatLocationPicker
                    center={defaultMapCenter}
                    pin={pickedPin}
                    label={pickedPinLabel}
                    setPin={setPickedPin}
                    setLabel={setPickedPinLabel}
                    isFullscreen={tgAttachSheet.isFullscreen}
                    send={() => {
                      const text = buildMeetupText(pickedPinLabel.trim() || 'マップ指定の場所', pickedPin);
                      props.onSendMessage({ from: 'me', text, mediaType: 'text' });
                      setPickedPinLabel('');
                      setCustomSpotDraft('');
                      setTgAttachTab(null);
                      setSpotDrawerOpen(false);
                    }}
                  />
                )}

                {!(tgAttachTab === 'gallery' && tgStagedPhotos.length > 0) && (
                  <TelegramAttachBottomDock
                    activeTab={tgAttachTab}
                    onSelectTab={setTgAttachTab}
                    onOpenAlbum={() => tgPhotoInputRef.current?.click()}
                  />
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* KomaNavi Map Meetup Pin Picker Modal (Unlimited pan/zoom across map; close via ✕) */}
      {mapPickerOpen && (
        <ModalPortal>
          <div ref={mapPickerSheet.overlayRef} className={getExpandableSheetOverlayClass(mapPickerSheet.isFullscreen, 'z-50')}>
            <div onClick={mapPickerSheet.animateClose} className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
            <div
              ref={mapPickerSheet.sheetRef}
              {...mapPickerSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(mapPickerSheet.isFullscreen, mapPickerSheet.hasSheetInteracted, 'kn-attach-size')} p-4 space-y-2.5 shadow-2xl`}
            >
              <div
                ref={mapPickerSheet.headerDragZoneRef}
                {...mapPickerSheet.headerHandlers}
                className="shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={mapPickerSheet.grabberProps} isFullscreen={mapPickerSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-[14px] font-bold text-ink-primary flex items-center gap-1.5">
                      <AppIcon name="pin" className="w-4 h-4 shrink-0" />
                      <span>コマナビマップで待ち合わせ位置を指定</span>
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={mapPickerSheet.animateClose}
                    className="w-7 h-7 rounded-full bg-surface-subtle text-ink-primary text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <ChatLocationPicker center={defaultMapCenter} pin={pickedPin} label={pickedPinLabel}
                  setPin={setPickedPin} setLabel={setPickedPinLabel}
                  send={() => {
                    const text = buildMeetupText(pickedPinLabel.trim() || 'マップ指定の場所', pickedPin);
                    props.onSendMessage({ from: 'me', text, mediaType: 'text' });
                    setPickedPinLabel('');
                    setCustomSpotDraft(''); setMapPickerOpen(false); setSpotDrawerOpen(false);
                  }}
                />
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Meetup Pin Viewer Modal (KomaNavi Map — vertical/pinch swipe pans/zooms map freely) */}
      {viewingMeetupPin && (
        <ModalPortal>
          <div ref={meetupViewerSheet.overlayRef} className={getExpandableSheetOverlayClass(meetupViewerSheet.isFullscreen, 'z-50')}>
            <div onClick={meetupViewerSheet.animateClose} className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
            <div
              ref={meetupViewerSheet.sheetRef}
              {...meetupViewerSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(meetupViewerSheet.isFullscreen, meetupViewerSheet.hasSheetInteracted, 'h-[76dvh]')} p-4 space-y-3 shadow-2xl`}
            >
              <div
                ref={meetupViewerSheet.headerDragZoneRef}
                {...meetupViewerSheet.headerHandlers}
                className="shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={meetupViewerSheet.grabberProps} isFullscreen={meetupViewerSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold text-[var(--kn-text-muted)] flex items-center gap-1">
                      <AppIcon name="pin" className="w-3 h-3" />
                      <span>待ち合わせスポット</span>
                    </div>
                    <h4 className="text-[14px] font-bold text-ink-primary">{viewingMeetupPin.label}</h4>
                  </div>
                  <button
                    type="button"
                    onClick={meetupViewerSheet.animateClose}
                    className="w-7 h-7 rounded-full bg-surface-subtle text-ink-primary text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={meetupViewerSheet.scrollRef} className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto no-scrollbar">
                <div
                  data-native-map-modal="true"
                  data-no-sheet-drag="true"
                  data-no-chapter-swipe="strict"
                  style={{ touchAction: 'none' }}
                  className={`relative w-full rounded-2xl overflow-hidden border border-line-subtle ${
                    meetupViewerSheet.isFullscreen ? 'flex-1 min-h-[320px]' : 'h-[268px]'
                  }`}
                >
                  <CampusMapAdapter
                    ref={meetupViewerMapRef}
                    center={[viewingMeetupPin.lat, viewingMeetupPin.lng]}
                    totalRadiusMeters={0}
                    campusEdgeRadiusMeters={0}
                    radiusMeters={1000}
                    locationSharing={false}
                    pins={[]}
                    activePinId={null}
                    pickerPin={[viewingMeetupPin.lat, viewingMeetupPin.lng]}
                    freeZoom
                    initialZoom={16}
                    transparencyMode="modal"
                  />
                  <div className="absolute right-2.5 bottom-2.5 z-[400] flex flex-col gap-1">
                    <button
                      type="button"
                      aria-label="ピン位置へ戻る"
                      onClick={() => meetupViewerMapRef.current?.panTo(viewingMeetupPin.lat, viewingMeetupPin.lng)}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary shadow-md flex items-center justify-center smooth-tap"
                    >
                      <AppIcon name="pin" className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="マップを拡大"
                      onClick={() => meetupViewerMapRef.current?.zoomIn()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label="マップを縮小"
                      onClick={() => meetupViewerMapRef.current?.zoomOut()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                    >
                      −
                    </button>
                  </div>
                </div>
                <div className="space-y-2 shrink-0 mt-auto">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const { lat, lng, label } = viewingMeetupPin;
                        const isApple = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
                        const queryText = encodeURIComponent(label || `${lat},${lng}`);
                        const externalUrl = isApple
                          ? `https://maps.apple.com/?ll=${lat},${lng}&q=${queryText}`
                          : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
                        openExternalMapUrl(externalUrl);
                      }}
                      className="py-2.5 px-2 rounded-2xl bg-[#F9FAFB] border border-line-subtle text-ink-primary text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
                    >
                      <AppIcon name="map" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">地図アプリで開く</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const { lat, lng, label } = viewingMeetupPin;
                        const directionsUrl = buildGoogleMapsDirectionsUrl({
                          lat,
                          lng,
                          label,
                          travelMode: 'walking',
                        });
                        openExternalMapUrl(directionsUrl);
                      }}
                    className="py-2.5 px-2 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
                    >
                      <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">経路案内</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingMeetupPin(null)}
                    className="w-full py-2 rounded-2xl bg-[#F9FAFB] border border-line-subtle text-ink-secondary text-[12px] font-bold smooth-tap"
                  >
                    閉じる
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Slide-Over Chat Menu Drawer (≡ Button / Swipe Left) */}
      <div
        aria-hidden={!drawerOpen}
        className={`absolute inset-0 z-30 flex justify-end transition-opacity duration-300 ${
          drawerOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div
          ref={drawerBackdropRef}
          onClick={() => {
            setDrawerOpen(false);
            setDrawerInviteOpen(false);
            setRenameEditing(false);
            setDeleteConfirm(false);
          }}
          className="absolute inset-0 kn-overlay-scrim transition-opacity duration-300"
        />
        <aside
          ref={drawerAsideRef}
          onTouchStart={(e) => {
            if (e.touches.length !== 1) { cancelDrawerSwipe(); return; }
            const t = e.touches[0];
            if (t) {
              drawerSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
            }
          }}
          onTouchMove={(e) => {
            const sw = drawerSwipeRef.current;
            if (!sw.active) return;
            if (e.touches.length !== 1) { cancelDrawerSwipe(); return; }
            const t = e.touches[0];
            if (!t) return;
            const dx = t.clientX - sw.x;
            const dy = t.clientY - sw.y;
            if (!sw.dragging) {
              if (Math.hypot(dx, dy) < 12) return;
              if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                sw.dragging = true;
                sw.t0 = Date.now();
              } else {
                sw.active = false;
                return;
              }
            }
            sw.dx = Math.max(0, dx);
            const aside = drawerAsideRef.current;
            const backdrop = drawerBackdropRef.current;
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
            const aside = drawerAsideRef.current;
            const backdrop = drawerBackdropRef.current;
            if (aside) {
              aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
              aside.parentElement?.classList.remove('kn-dragging-drawer');
          aside.style.transform = drawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
            }
            if (backdrop) {
              backdrop.style.transition = '';
              backdrop.style.opacity = '';
            }
            if ((wasDragging && (dx > 44 || fastFlick)) || (!wasDragging && dx > 44 && Math.abs(dx) > Math.abs(dy) * 1.5)) {
              setDrawerOpen(false);
              setDrawerInviteOpen(false);
              setRenameEditing(false);
              setDeleteConfirm(false);
            }
          }}
          onTouchCancel={cancelDrawerSwipe}
          style={{
            transform: drawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)',
            transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform',
          }}
          className="relative z-10 w-[86%] max-w-[348px] h-full bg-[var(--kn-bg)] flex flex-col shadow-[-10px_0_34px_rgba(25,31,40,0.14)]"
        >
          <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              aria-label="閉じる"
              onClick={() => setDrawerOpen(false)}
              className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap"
            >
              <AppIcon name="chevronLeft" className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1">
              {props.onToggleMute && (
                <button
                  type="button"
                  aria-label={props.isMuted ? '通知をオンにする' : '通知をオフにする'}
                  aria-pressed={!props.isMuted}
                  onClick={props.onToggleMute}
                  className={`w-9 h-9 rounded-full flex items-center justify-center smooth-tap ${props.isMuted ? 'text-[var(--kn-text-muted)]' : 'text-[var(--kn-brand)]'}`}
                >
                  <AppIcon name="bell" className="w-5 h-5" />
                </button>
              )}
              <button
                type="button"
                aria-label="外部共有"
                onClick={() => void handleShareThread()}
                className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap"
              >
                <AppIcon name="share" className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="トーク設定へ"
                onClick={() => drawerSettingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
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
            {/* Setlog Warm Ivory Profile & Rename Block */}
            <div className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-3 text-center">
              <div className="flex flex-col items-center gap-2 min-w-0">
                {props.partnerAvatar}
                <div className="min-w-0 w-full">
                  <div className="text-[15px] font-bold text-ink-primary truncate">{props.partnerName}</div>
                  {props.circleBadge?.label && (
                    <div className="mt-1 flex justify-center">
                      <span className={`kn-tag px-2.5 py-0.5 shrink-0 whitespace-nowrap ${getCircleBadgeClass(props.circleBadge.tone)}`}>
                        {props.circleBadge.label}
                      </span>
                    </div>
                  )}
                  <div className="text-[12px] text-[var(--kn-text-muted)] truncate mt-0.5">{props.partnerSub}</div>
                </div>
              </div>

              {props.canRename && props.onRenameThread && (
                renameEditing ? (
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      maxLength={40}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      placeholder="トーク・グループ名"
                      className="flex-1 min-w-0 rounded-[12px] bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3 py-2 text-[13px] text-ink-primary outline-none"
                    />
                    <button
                      type="button"
                      disabled={!renameDraft.trim()}
                      onClick={() => {
                        const clean = renameDraft.trim();
                        if (!clean) return;
                        props.onRenameThread?.(clean);
                        setRenameEditing(false);
                      }}
                    className="px-3.5 py-2 rounded-[12px] bg-[#191F28] text-white text-[12px] font-bold shrink-0 disabled:opacity-40"
                    >
                      保存
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setRenameDraft(props.partnerName);
                      setRenameEditing(true);
                    }}
                    className="w-full py-2.5 px-3.5 rounded-[12px] bg-[#FFFFFF] hover:bg-surface-subtle text-[13px] font-semibold text-ink-primary flex items-center justify-between transition smooth-tap"
                  >
                    <span>トーク名を変更</span>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                  </button>
                )
              )}

              {props.canEditCircleBadge && props.onUpdateCircleBadge && (
                badgeEditing ? (
                  <div className="pt-1 space-y-2 text-left">
                    <CircleBadgePicker
                      enabled={badgeEnabled}
                      onToggleEnabled={setBadgeEnabled}
                      label={badgeLabel}
                      onChangeLabel={setBadgeLabel}
                      tone={badgeTone}
                      onChangeTone={setBadgeTone}
                      title="サークルバッジ"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBadgeEnabled(Boolean(props.circleBadge?.label));
                          setBadgeLabel(props.circleBadge?.label ?? '新歓中');
                          setBadgeTone(
                            props.circleBadge?.tone === 'purple' || props.circleBadge?.tone === 'neutral'
                              ? props.circleBadge.tone
                              : 'blue'
                          );
                          setBadgeEditing(false);
                        }}
                        className="px-3 py-1.5 rounded-[12px] bg-[var(--kn-surface-subtle)] text-[12px] font-semibold text-[var(--kn-text-secondary)] smooth-tap"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cleanLabel = (badgeLabel.trim() || 'サークル').slice(0, 14);
                          const nextBadge: CircleBadgeConfig | null = badgeEnabled
                            ? { label: cleanLabel, tone: badgeTone }
                            : null;
                          props.onUpdateCircleBadge?.(nextBadge);
                          setBadgeEditing(false);
                        }}
                        className="px-3.5 py-1.5 rounded-[12px] bg-[#191F28] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                      >
                        保存
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setBadgeEnabled(Boolean(props.circleBadge?.label));
                      setBadgeLabel(props.circleBadge?.label ?? '新歓中');
                      setBadgeTone(
                        props.circleBadge?.tone === 'purple' || props.circleBadge?.tone === 'neutral'
                          ? props.circleBadge.tone
                          : 'blue'
                      );
                      setBadgeEditing(true);
                    }}
                    className="w-full py-2.5 px-3.5 rounded-[12px] bg-[#FFFFFF] hover:bg-surface-subtle text-[13px] font-semibold text-ink-primary flex items-center justify-between gap-2 transition smooth-tap"
                  >
                    <span>サークルバッジを設定</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {props.circleBadge?.label ? (
                        <span className={`kn-tag px-2 py-0.5 whitespace-nowrap ${getCircleBadgeClass(props.circleBadge.tone)}`}>
                          {props.circleBadge.label}
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-[var(--kn-text-muted)]">なし</span>
                      )}
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                    </div>
                  </button>
                )
              )}
            </div>

            {/* Media / Files / Voice Archive */}
            <div className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--kn-text-muted)]">共有メディア</span>
                <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-[12px] bg-surface-subtle">
                  <button
                    type="button"
                    onClick={() => setDrawerMediaTab('media')}
                    className={`px-2.5 py-1 rounded-[12px] text-[11px] font-bold transition ${
                      drawerMediaTab === 'media'
                        ? 'bg-[#FFFFFF] text-ink-primary shadow-xs'
                        : 'text-[var(--kn-text-muted)]'
                    }`}
                  >
                    写真 ({drawerMediaImages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerMediaTab('files')}
                    className={`px-2.5 py-1 rounded-[12px] text-[11px] font-bold transition ${
                      drawerMediaTab === 'files'
                        ? 'bg-[#FFFFFF] text-ink-primary shadow-xs'
                        : 'text-[var(--kn-text-muted)]'
                    }`}
                  >
                    ファイル ({drawerFiles.length + drawerVoices.length + drawerLinks.length})
                  </button>
                </div>
              </div>

              {drawerMediaTab === 'media' ? (
                drawerMediaImages.length === 0 ? (
                  <div className="py-5 text-center text-[12px] text-[var(--kn-text-muted)] bg-[#F9FAFB] rounded-[18px]">
                    共有された写真はありません
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    {drawerMediaImages.map((m) => {
                      const src = resolveChatMediaDisplayUrl(m.mediaUrl, resolvedMediaMap);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setDrawerOpen(false);
                            void openMediaBubble(m);
                          }}
                          className="aspect-square rounded-[12px] overflow-hidden bg-surface-subtle relative smooth-tap"
                        >
                          {src && (src.startsWith('http') || src.startsWith('data:') || src.startsWith('blob:')) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={src} alt="共有メディア" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                          ) : m.scene ? (
                            <EditorialPhoto scene={m.scene} caption="" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[11px] font-semibold text-[var(--kn-text-muted)]">
                              画像
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="space-y-1.5">
                  {drawerFiles.length === 0 && drawerVoices.length === 0 && drawerLinks.length === 0 ? (
                    <div className="py-5 text-center text-[12px] text-[var(--kn-text-muted)] bg-[#F9FAFB] rounded-[18px]">
                      ファイル・音声はまだありません
                    </div>
                  ) : (
                    <>
                      {drawerFiles.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={async () => {
                            if (f.mediaUrl) {
                              const url = await getChatMediaSignedUrl(f.mediaUrl);
                              window.open(url, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className="w-full px-3.5 py-2.5 rounded-[12px] bg-[#F9FAFB] hover:bg-surface-subtle flex items-center justify-between gap-2 text-left transition"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-ink-primary truncate">
                              {f.fileName ?? f.text}
                            </div>
                            <div className="text-[11px] text-[var(--kn-text-muted)]">
                              {f.fileSize ? formatFileSizeLabel(f.fileSize) : 'ファイル'} · {f.time}
                            </div>
                          </div>
                          <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                        </button>
                      ))}
                      {drawerVoices.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => void toggleVoicePlay(v)}
                          className="w-full px-3.5 py-2.5 rounded-[12px] bg-[#F9FAFB] hover:bg-surface-subtle flex items-center justify-between gap-2 text-left transition"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-full bg-[#191F28] text-[#FFFFFF] text-[11px] flex items-center justify-center shrink-0">
                              {playingVoiceId === v.id ? '■' : '▶'}
                            </span>
                            <div className="min-w-0">
                              <div className="text-[13px] font-bold text-ink-primary truncate">
                                ボイスメッセージ ({v.voiceDurationSec ?? 3}秒)
                              </div>
                              <div className="text-[11px] text-[var(--kn-text-muted)]">{v.time}</div>
                            </div>
                          </div>
                        </button>
                      ))}
                      {drawerLinks.map((lnk) => (
                        <a
                          key={lnk.id}
                          href={lnk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block px-3.5 py-2.5 rounded-[12px] bg-[#F9FAFB] hover:bg-surface-subtle transition"
                        >
                          <div className="text-[12px] font-semibold text-brand truncate">{lnk.url}</div>
                          <div className="text-[11px] text-[var(--kn-text-muted)]">{lnk.time}</div>
                        </a>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Clean Borderless Apple Settings List */}
            <div ref={drawerSettingsRef} className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-1">
              <div className="text-[12px] font-semibold text-[var(--kn-text-muted)] pb-1">トーク設定</div>
              <div className="divide-y divide-[var(--kn-bg)]">
              {props.onToggleMute && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={!props.isMuted}
                  onClick={props.onToggleMute}
                  className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                >
                  <span>通知設定</span>
                  <span
                    className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${
                      !props.isMuted ? 'bg-[#03B26C]' : 'bg-[#E5E8EB]'
                    }`}
                  >
                    <span
                      className={`w-[22px] h-[22px] rounded-full bg-[#FFFFFF] shadow-[0_1px_3px_rgba(0,0,0,0.18)] transition-transform ${
                        !props.isMuted ? 'translate-x-[18px]' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              )}

              {props.onTogglePin && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(props.isPinned)}
                  onClick={props.onTogglePin}
                  className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                >
                  <span>ピン留め</span>
                  <span
                    className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${
                      props.isPinned ? 'bg-[#029359]' : 'bg-[#E5E8EB]'
                    }`}
                  >
                    <span
                      className={`w-[22px] h-[22px] rounded-full bg-[#FFFFFF] shadow-[0_1px_3px_rgba(0,0,0,0.18)] transition-transform ${
                        props.isPinned ? 'translate-x-[18px]' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleShareThread()}
                className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
              >
                <span>友だちに共有</span>
                <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
              </button>

              {props.inviteCandidates && props.inviteCandidates.length > 0 && props.onInviteFriends && (
                <div>
                  <button
                    type="button"
                    onClick={() => setDrawerInviteOpen(true)}
                    className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                  >
                    <span>友だちを招待</span>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                  </button>
                </div>
              )}

              {props.onOpenPartnerProfile && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    props.onOpenPartnerProfile?.();
                  }}
                  className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                >
                  <span>詳細プロフィール</span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                </button>
              )}

              {props.onJumpToMap && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    props.onJumpToMap?.();
                  }}
                  className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                >
                  <span>キャンパスマップを見る</span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                </button>
              )}

              <WallpaperChoices scope={userScope} room={props.threadId} value={wallpaperUrl} change={setWallpaperUrl} toast={props.onToast} />
                <div className="py-3.5 flex items-center justify-between gap-2">
                <input
                  ref={wallpaperInputRef}
                  type="file"
                  accept={UNIVERSAL_IMAGE_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    void openImagePreview(
                      file,
                      async (edited) => {
                        try {
                          const dataUrl = await processChatWallpaperFile(edited[0] ?? file);
                          if (!saveChatWallpaper(userScope, props.threadId, dataUrl)) { props.onToast?.('背景を保存できませんでした'); return; }
                          setWallpaperUrl(dataUrl);
                        } catch {
                          props.onToast?.('画像の読み込みに失敗しました');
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
                <button
                  type="button"
                  onClick={() => wallpaperInputRef.current?.click()}
                  className="text-[14px] font-semibold text-ink-primary flex-1 text-left flex items-center justify-between smooth-tap"
                >
                  <span>トーク背景を変更</span>
                  <span className="text-[12px] font-medium text-[var(--kn-text-muted)] inline-flex items-center gap-1">
                    {backgroundName(wallpaperUrl)}
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                  </span>
                </button>
                {wallpaperUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!saveChatWallpaper(userScope, props.threadId, null)) { props.onToast?.('背景を保存できませんでした'); return; }
                      setWallpaperUrl(null);
                    }}
                    className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0 smooth-tap"
                  >
                    戻す
                  </button>
                )}
              </div>
              </div>

              {drawerParticipants.length > 0 && (
                <div className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[var(--kn-text-muted)]">
                      メンバー <span className="tabular-nums">{drawerParticipants.length}</span>
                    </span>
                    {props.isRoomManager && (
                      <span className="px-2 py-0.5 kn-tag bg-[#191F28]/[0.07] text-ink-primary">
                        管理者
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[var(--kn-bg)] rounded-[18px] bg-[var(--kn-surface-subtle)] overflow-hidden">
                    {(drawerParticipantsExpanded ? drawerParticipants : drawerParticipants.slice(0, 6)).map((mem) => {
                      const isSelf = mem.sub === '自分' || Boolean(props.myMemberName && mem.name === props.myMemberName);
                      const participantAvatar = isSelf ? (
                        <UserAvatar doodleIdx={mem.doodleIdx} customPhotoUrl={mem.avatarUrl} sizeClass="w-9 h-9" />
                      ) : props.members?.some((member) => member.id === mem.id) ? (
                        <UserAvatar doodleIdx={mem.doodleIdx} customPhotoUrl={mem.avatarUrl} sizeClass="w-9 h-9" />
                      ) : props.partnerAvatar ? (
                        props.partnerAvatar
                      ) : (
                        <UserAvatar doodleIdx={mem.doodleIdx} customPhotoUrl={mem.avatarUrl} sizeClass="w-9 h-9" />
                      );
                      return (
                        <div key={mem.id} className="px-3.5 py-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {participantAvatar}
                              <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[13px] font-bold text-ink-primary truncate">{mem.name}</span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                                    自分
                                  </span>
                                )}
                                {mem.role === 'manager' && (
                                  <span className="px-2 py-0.5 kn-tag bg-[#191F28]/[0.07] text-ink-primary shrink-0">
                                    マネージャー
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[var(--kn-text-muted)] truncate">{mem.sub}</div>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {drawerParticipants.length > 6 && (
                    <button
                      type="button"
                      aria-expanded={drawerParticipantsExpanded}
                      onClick={() => setDrawerParticipantsExpanded((expanded) => !expanded)}
                      className="w-full py-1 text-[12px] font-semibold text-[var(--kn-text-muted)] smooth-tap"
                    >
                      {drawerParticipantsExpanded ? '閉じる' : 'メンバーをすべて表示'}
                    </button>
                  )}
                </div>
              )}

              {(props.onLeaveThread || props.onDeleteThread) && (
                <div className="p-3 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)]">
                  {deleteConfirm ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirm(false)}
                        className="py-2.5 rounded-[12px] bg-surface-subtle text-ink-secondary text-[13px] font-semibold"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteConfirm(false);
                          setDrawerOpen(false);
                          if (props.onLeaveThread) {
                            props.onLeaveThread();
                          } else {
                            props.onDeleteThread?.();
                          }
                        }}
                        className="py-2.5 rounded-[12px] bg-[#F04452] text-[#FFFFFF] text-[13px] font-bold"
                      >
                        {props.onLeaveThread ? '退出する' : '削除する'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDeleteConfirm(true)}
                      className="w-full py-3 rounded-[12px] text-[#D22030] hover:bg-[#FFEEEE] text-[13px] font-bold transition smooth-tap"
                    >
                      {props.onLeaveThread ? 'このトークから退出' : 'このトークを削除'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {contextMenuMsgId && (() => {
        const m = localMessages.find((item) => item.id === contextMenuMsgId);
        if (!m) return null;
        const isMeMsg = m.from === 'me';
        const actions: ChatContextMenuAction[] = [
          ...(!props.isReadOnlyChannel
            ? [
                {
                  key: 'reply',
                  label: '返信',
                  icon: 'reply' as const,
                  onClick: () => {
                    setReplyTarget(m);
                    setContextMenuMsgId(null);
                    composerFocusRef.current?.();
                  },
                },
              ]
            : []),
          ...(canManagePinnedAnnouncement
            ? [
                {
                  key: 'announce',
                  label: 'お知らせに固定',
                  icon: 'pin' as const,
                  onClick: () => setPinnedAnnouncementMessage(m.text || getReplyPreviewText(m) || 'お知らせ', m.id),
                },
              ]
            : []),
          ...(!isMeMsg && m.senderId && props.userId
            ? [
                {
                  key: 'report',
                  label: '通報する',
                  icon: 'report' as const,
                  tone: 'danger' as const,
                  onClick: async () => {
                    try {
                      await submitChatSafetyReport({
                        reporterId: props.userId!,
                        targetUserId: m.senderId!,
                        universityId: props.universityId ?? '',
                        messageId: m.id,
                        messageText: m.text,
                      });
                      setContextMenuMsgId(null);
                    } catch (error) {
                      props.onToast?.(error instanceof Error ? error.message : '通報に失敗しました');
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
                      if (props.onBlockUser) await props.onBlockUser(m.senderId!, m.senderName || props.partnerName);
                      else await blockAuthorRemote(props.userId!, props.universityId ?? '', m.senderName || props.partnerName, m.senderId);
                      setLocallyBlockedIds((prev) => (prev.includes(m.senderId!) ? prev : [...prev, m.senderId!]));
                      setContextMenuMsgId(null);
                      props.onBack();
                    } catch (error) {
                      props.onToast?.(error instanceof Error ? error.message : 'ブロックに失敗しました');
                    }
                  },
                },
              ]
            : []),
        ];
        const copyableText =
          m.text && !m.text.startsWith('[写真') && m.text !== 'メディアを送信しました'
            ? m.text
            : '';
        const normalizedMine = myReactions[m.id] ? normalizeReactionEmoji(myReactions[m.id]) : '';
        return (
          <ChatMessageContextMenu
            open
            isMe={isMeMsg}
            timestamp={m.time || undefined}
            reactions={QUICK_REACTIONS}
            activeReaction={normalizedMine}
            onSelectReaction={(em) => {
              toggleReaction(m.id, em);
              setContextMenuMsgId(null);
            }}
            copyText={copyableText}
            actions={actions}
            dataAttr={{ 'data-rich-context-menu': 'true' }}
            onToast={props.onToast}
            onClose={() => setContextMenuMsgId(null)}
          />
        );
      })()}

      {props.inviteCandidates && props.inviteCandidates.length > 0 && props.onInviteFriends && (
        <ChatInviteModal
          open={drawerInviteOpen}
          mode="invite"
          candidates={props.inviteCandidates}
          onClose={() => setDrawerInviteOpen(false)}
          onConfirmInvite={(picked) => {
            props.onInviteFriends?.(picked);
            setDrawerInviteOpen(false);
            setDrawerOpen(false);
          }}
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
