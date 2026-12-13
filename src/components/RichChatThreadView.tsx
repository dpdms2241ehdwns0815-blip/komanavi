'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { ChatFloatingDatePill, ChatInlineDateDivider } from '@/components/ChatFloatingDatePill';
import { ChatEmojiPicker } from '@/components/chat/ChatEmojiPicker';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { UserAvatar } from '@/components/UserAvatar';
import { AppIcon, type AppIconName } from '@/components/AppIcon';
import { CampusMapAdapter, type CampusMapAdapterHandle } from '@/components/map/CampusMapAdapter';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  CHAT_ATTACHMENT_ACCEPT,
  CHAT_VISUAL_MEDIA_ACCEPT,
  formatFileSizeLabel,
  getChatMediaSignedUrl,
  inferChatMediaTypeFromFile,
  uploadChatMediaFile,
} from '@/lib/chatMediaService';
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
import { searchCampusNearbyPlaces, type CampusPlaceResult } from '@/lib/campusPlaceSearch';
import {
  getFileExtensionBadge,
  loadRecentChatFiles,
  recordRecentChatFile,
} from '@/lib/recentChatFiles';
import {
  cacheDeviceGalleryFile,
  loadDeviceGalleryPhotos,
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
import { getStandaloneEmojiSizeClass, isStandaloneEmojiMessage } from '@/lib/chatEmoji';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
  useSwipeToClose,
} from '@/lib/useSwipeToClose';
import type {
  ChatDeliveryStatus,
  ChatMediaType,
  ChatSystemEventKind,
  ChatViewMode,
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
  onSendMessage: (msg: Omit<UnifiedChatMessage, 'id' | 'time'>) => void;
  onUpdateMessage?: (msgId: string, patch: Partial<UnifiedChatMessage>) => void;
  onApplyNoticeToTimetable?: (noticeText: string) => void;
  externalPartnerTyping?: boolean;
  lastOutgoingRead?: boolean;
  readWatermark?: RoomReadWatermark | null;
  onRetryMessage?: (msg: UnifiedChatMessage) => void;
  onToast?: (msg: string) => void;
  onBlockUser?: (userId: string, name: string) => Promise<void> | void;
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
        safety.message || '利用規約に反する勧誘・不適切な表現が含まれているため送信できません。'
      );
      return;
    }
    if (!forceSend && safety.severity === 'warn') {
      setSafetyWarning(
        safety.message ||
          '安全ガイド：初回メッセージでの外部SNS・連絡先交換にはご注意ください。そのまま送信しますか？'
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
              <span className="w-2.5 h-2.5 rounded-full bg-[#191F28] animate-pulse" />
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
                className="min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold flex items-center justify-center"
              >
                ↑
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-end gap-1.5 px-2 py-1.5 rounded-[28px] bg-[#FFFFFF] shadow-[0_2px_14px_rgba(25,31,40,0.09)]">
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                setEmojiOpen(false);
                onOpenAttachTab('gallery');
              }}
              aria-label="写真・カメラ"
              className={`w-[34px] h-[34px] rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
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
              className={`min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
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
              className={`min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
                tgAttachTab === 'location' || spotDrawerOpen ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
              }`}
            >
              <svg className="w-[21px] h-[21px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 21s-6-5.2-6-10.2a6 6 0 1 1 12 0c0 5-6 10.2-6 10.2Z" />
                <circle cx="12" cy="10.2" r="2.2" />
              </svg>
            </button>

            <div className="flex-1 flex items-end min-w-0">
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
                  if (e.key === 'Enter' && !e.shiftKey && text.trim()) {
                    e.preventDefault();
                    handleSendText();
                  }
                }}
                placeholder="メッセージ..."
                className="w-full bg-transparent px-2 py-1.5 text-[13px] text-ink-primary placeholder:text-[#8B95A1] focus:outline-none resize-none max-h-[110px]"
              />
              <button
                ref={emojiTriggerRef}
                type="button"
                onClick={() => setEmojiOpen((v) => !v)}
                aria-label="絵文字"
                className={`min-w-[36px] min-h-[36px] flex items-center justify-center shrink-0 rounded-full transition smooth-tap ${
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
                className="w-8 h-8 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center shrink-0 transition-[transform,opacity] smooth-tap"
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
                className={`min-w-[36px] min-h-[36px] rounded-full bg-surface-subtle text-ink-primary flex items-center justify-center shrink-0 transition-[transform,opacity] smooth-tap ${FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures ? '' : 'hidden'}`}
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
      props.isOfficialNoticeChannel ? normalizeOfficialNoticeMessages(props.messages) : props.messages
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
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');

  // Slide-over chat menu drawer (hamburger button + left/right 120fps swipe)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerParticipantsExpanded, setDrawerParticipantsExpanded] = useState(false);
  const [drawerMediaTab, setDrawerMediaTab] = useState<'media' | 'files'>('media');
  const [renameEditing, setRenameEditing] = useState(false);
  const [renameDraft, setRenameDraft] = useState(props.partnerName);
  const [drawerInviteOpen, setDrawerInviteOpen] = useState(false);
  const [drawerInviteQuery, setDrawerInviteQuery] = useState('');
  const [drawerInviteSelectedIds, setDrawerInviteSelectedIds] = useState<string[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const drawerAsideRef = useRef<HTMLElement | null>(null);
  const drawerBackdropRef = useRef<HTMLDivElement | null>(null);
  const drawerSettingsRef = useRef<HTMLDivElement | null>(null);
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
    setDeleteConfirm(false);
  });
  useOverlayLock(drawerInviteOpen, () => setDrawerInviteOpen(false));
  useOverlayLock(deleteConfirm, () => setDeleteConfirm(false));
  useOverlayLock(chatSearchOpen, () => setChatSearchOpen(false));

  useEffect(() => {
    setRenameDraft(props.partnerName);
  }, [props.partnerName]);

  const [drawerResolvedUrls, setDrawerResolvedUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!drawerOpen) return;
    let cancelled = false;
    const targets = localMessages.filter(
      (m) => m.mediaType === 'image' && m.mediaUrl && !drawerResolvedUrls[m.id]
    );
    if (targets.length === 0) return;
    void Promise.all(
      targets.map(async (m) => {
        const url = await getChatMediaSignedUrl(m.mediaUrl!);
        return [m.id, url] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      setDrawerResolvedUrls((prev) => {
        const next = { ...prev };
        for (const [id, u] of entries) {
          if (u) next[id] = u;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [drawerOpen, localMessages, drawerResolvedUrls]);

  // Photo pre-send preview
  const [pendingPhoto, setPendingPhoto] = useState<{ file: File; previewUrl: string } | null>(null);
  const [pendingQualityMode, setPendingQualityMode] = useState<MediaQualityMode>('standard');
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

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

  // Pure white media viewer
  const [viewer, setViewer] = useState<{
    msgId: string;
    url?: string;
    scene?: KomaPhotoItem['scene'];
  } | null>(null);
  const viewerSwipe = useSwipeToClose({ onClose: () => setViewer(null) });
  useOverlayLock(Boolean(viewer), () => setViewer(null));
  useOverlayLock(Boolean(pendingPhoto), () => setPendingPhoto(null));

  useSystemBarOverride(
    true,
    {
      topColor: '#FFFFFF',
      bottomColor: '#FFFFFF',
    },
    {
      topColor: '#1C202B',
      bottomColor: '#1C202B',
    }
  );
  useSystemBarOverride(Boolean(pendingPhoto), { topColor: '#FFFFFF', bottomColor: '#FFFFFF', dark: false });
  useSystemBarOverride(Boolean(viewer), { topColor: '#000000', bottomColor: '#000000', dark: true });

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [scrolledNewCount, setScrolledNewCount] = useState(0);
  const userScrolledUpRef = useRef(false);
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
    if (behavior === 'smooth') {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
    } else {
      scroller.scrollTop = scroller.scrollHeight;
    }
    isNearBottomRef.current = true;
    userScrolledUpRef.current = false;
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
  const [tgStagedPhotos, setTgStagedPhotos] = useState<Array<{ id: string; file: File; previewUrl: string }>>([]);
  const [deviceGalleryPhotos, setDeviceGalleryPhotos] = useState<DeviceGalleryPhotoItem[]>([]);
  const activeTgBlobUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const url = pendingPhoto?.previewUrl;
    if (!url || !url.startsWith('blob:')) return;
    return () => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked object URLs
      }
    };
  }, [pendingPhoto?.previewUrl]);

  useEffect(() => {
    const nextUrls = new Set(tgStagedPhotos.map((p) => p.previewUrl));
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
  }, [tgStagedPhotos]);

  useEffect(() => {
    return () => {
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
  const [tgCameraReady, setTgCameraReady] = useState(false);
  const [tgCameraError, setTgCameraError] = useState<string | null>(null);
  const tgCameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const tgCameraStreamRef = useRef<MediaStream | null>(null);
  const tgNativeCamInputRef = useRef<HTMLInputElement | null>(null);
  const [pinnedNoticeText, setPinnedNoticeText] = useState<string | null>(() => {
    const saved = readCachedString(`komanavi_thread_pin_notice_${props.threadId}`, '');
    return saved.trim() ? saved.trim() : null;
  });

  useEffect(() => {
    const saved = readCachedString(`komanavi_thread_pin_notice_${props.threadId}`, '');
    setPinnedNoticeText(saved.trim() ? saved.trim() : null);
  }, [props.threadId]);

  const canManagePinnedAnnouncement = !props.isGroupRoom || Boolean(props.isRoomManager);

  const setPinnedAnnouncementMessage = (rawText: string | null) => {
    if (!canManagePinnedAnnouncement) {
      setContextMenuMsgId(null);
      props.onToast?.('グループのお知らせ固定はマネージャーのみ行えます');
      return;
    }
    const clean = (rawText ?? '').replace(/\s+/g, ' ').trim().slice(0, 180);
    setPinnedNoticeText(clean || null);
    if (clean) {
      writeCachedString(`komanavi_thread_pin_notice_${props.threadId}`, clean);
      props.onToast?.('お知らせに固定しました');
    } else {
      removeCachedStorageKey(`komanavi_thread_pin_notice_${props.threadId}`);
    }
    setContextMenuMsgId(null);
  };

  useEffect(() => {
    if (tgAttachTab !== 'gallery') {
      tgCameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      tgCameraStreamRef.current = null;
      if (tgCameraVideoRef.current) tgCameraVideoRef.current.srcObject = null;
      setTgCameraReady(false);
      setTgCameraError(null);
      return;
    }
    let cancelled = false;
    const bootCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setTgCameraError('カメラ非対応');
        return;
      }
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        tgCameraStreamRef.current = stream;
        if (tgCameraVideoRef.current) {
          tgCameraVideoRef.current.srcObject = stream;
          await tgCameraVideoRef.current.play().catch(() => undefined);
        }
        if (!cancelled) {
          setTgCameraReady(true);
          setTgCameraError(null);
        }
      } catch {
        if (!cancelled) setTgCameraError('カメラ権限未許可');
      }
    };
    void bootCamera();
    void loadDeviceGalleryPhotos(60).then((res) => {
      if (cancelled) return;
      setDeviceGalleryPhotos(res.photos);
    });
    const videoEl = tgCameraVideoRef.current;
    return () => {
      cancelled = true;
      tgCameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      tgCameraStreamRef.current = null;
      if (videoEl) videoEl.srcObject = null;
      setTgCameraReady(false);
    };
  }, [tgAttachTab]);

  const handleCaptureTgCameraFrame = () => {
    const video = tgCameraVideoRef.current;
    if (!video || !tgCameraReady || video.videoWidth === 0 || video.videoHeight === 0) {
      tgNativeCamInputRef.current?.click();
      return;
    }
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const fileName = `camera_${Date.now()}.jpg`;
        const file = new File([blob], fileName, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(file);
        setTgStagedPhotos((prev) => [...prev, { id: `cam_${Date.now()}`, file, previewUrl }].slice(0, 8));
      },
      'image/jpeg',
      0.88
    );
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
  const meetupPickerMapRef = useRef<CampusMapAdapterHandle | null>(null);
  const meetupViewerMapRef = useRef<CampusMapAdapterHandle | null>(null);
  const defaultMapCenter: [number, number] = props.mapCenter ?? [35.0324, 135.7243];
  const [pickedPin, setPickedPin] = useState<[number, number]>(defaultMapCenter);
  const [pickedPinLabel, setPickedPinLabel] = useState('');
  const [placeSearchQuery, setPlaceSearchQuery] = useState('');
  const [placeSearchResults, setPlaceSearchResults] = useState<CampusPlaceResult[]>([]);
  const [placeSearching, setPlaceSearching] = useState(false);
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
  const [myReactions, setMyReactions] = useState<Record<string, string>>(() => {
    const scoped = readCachedJson<Record<string, string> | null>(rxStorageKey, null);
    if (scoped && Object.keys(scoped).length > 0) return scoped;
    return readCachedJson<Record<string, string>>(`komanavi_dm_my_rx_${props.threadId}`, {});
  });

  useEffect(() => {
    const uid = props.userId;
    if (!isSupabaseConfigured || !supabase || !uid || !/^[0-9a-f-]{36}$/i.test(uid) || !props.threadId) return;
    let cancelled = false;
    void supabase
      .from('message_reactions')
      .select('message_id, emoji')
      .eq('user_id', uid)
      .eq('thread_id', props.threadId)
      .then(({ data }) => {
        if (cancelled || !data || data.length === 0) return;
        setMyReactions((prev) => {
          const next = { ...prev };
          for (const r of data) {
            if (r.message_id && r.emoji) next[String(r.message_id)] = String(r.emoji);
          }
          writeCachedJson(rxStorageKey, next, { debounceMs: 250 });
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
  }, [props.userId, props.threadId, rxStorageKey]);
  const typingChannelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);

  const onMarkReadRef = useRef(props.onMarkThreadRead);
  useEffect(() => {
    onMarkReadRef.current = props.onMarkThreadRead;
  }, [props.onMarkThreadRead]);

  // Mark room read on enter, when new messages arrive while open, and on exit/unmount (closing enter/exit race)
  useEffect(() => {
    const tid = props.threadId;
    if (!tid) return;
    onMarkReadRef.current?.(tid);
    return () => {
      onMarkReadRef.current?.(tid);
    };
  }, [props.threadId, props.messages.length]);

  useEffect(() => {
    setLocalMessages(sortMessagesChronologically(
      props.isOfficialNoticeChannel ? normalizeOfficialNoticeMessages(props.messages) : props.messages
    ));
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
    ch.subscribe();
    typingChannelRef.current = ch;
    return () => {
      void supabase?.removeChannel(ch);
      typingChannelRef.current = null;
    };
  }, [props.threadId, props.userId]);

  const broadcastTyping = (isTyping: boolean) => {
    if (!typingChannelRef.current) return;
    void typingChannelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: { userId: props.userId ?? 'anon', typing: isTyping },
    });
  };

  // Keep message list smoothly anchored above mobile soft keyboard (visualViewport + Capacitor Keyboard)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;
    const syncScrollOnKeyboard = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const scroller = scrollContainerRef.current;
        if (scroller) {
          scroller.scrollTop = scroller.scrollHeight;
        }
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

  const scrollToMessage = (id: string) => {
    const el = msgRefs.current[id];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(id);
    setTimeout(() => setHighlightedMsgId(null), 1300);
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

  const handleSearchMapPlaces = async () => {
    setPlaceSearching(true);
    try {
      const results = await searchCampusNearbyPlaces(placeSearchQuery, defaultMapCenter);
      setPlaceSearchResults(results);
    } finally {
      setPlaceSearching(false);
    }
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
    props.onSendMessage({
      from: 'me',
      text: clean,
      mediaType: 'text',
      replyToId: replyTarget?.id,
      replyPreview: replyTarget ? getReplyPreviewText(replyTarget) : undefined,
    });
    setReplyTarget(null);
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;
    if (rawFile.size > 25 * 1024 * 1024) {
      props.onToast?.('メディアは25MB以下を選択してください');
      return;
    }
    const kind = inferChatMediaTypeFromFile(rawFile);
    if (kind === 'video') {
      setUploading(true);
      const up = await uploadChatMediaFile({
        threadId: props.threadId,
        userId: props.userId,
        file: rawFile,
        fileName: rawFile.name,
        mimeType: rawFile.type || 'video/mp4',
      });
      setUploading(false);
      if (!up.ok) {
        props.onToast?.(up.error ?? '動画アップロードに失敗しました');
        return;
      }
      props.onSendMessage({
        from: 'me',
        text: `[動画] ${rawFile.name}`,
        mediaType: 'video',
        mediaUrl: up.previewUrl,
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
    setPendingPhoto({ file: rawFile, previewUrl: URL.createObjectURL(rawFile) });
  };

  const handleSendPendingPhoto = async () => {
    if (!pendingPhoto) return;
    setUploading(true);
    setPhotoUploadError(null);
    const up = await uploadChatMediaFile({
      threadId: props.threadId,
      userId: props.userId,
      file: pendingPhoto.file,
      fileName: pendingPhoto.file.name,
      mimeType: pendingPhoto.file.type || 'image/jpeg',
      qualityMode: pendingQualityMode,
    });
    setUploading(false);
    if (!up.ok) {
      const msg = up.error ?? 'アップロードに失敗しました。通信状況を確認して再試行してください。';
      setPhotoUploadError(msg);
      props.onToast?.(msg);
      return;
    }
    props.onSendMessage({
      from: 'me',
      text: `[写真] ${pendingPhoto.file.name || '写真'}`,
      mediaType: 'image',
      mediaUrl: up.path && up.path.startsWith('r2chat:') ? up.previewUrl : up.previewUrl,
      fileName: pendingPhoto.file.name,
      fileSize: up.size,
      mimeType: up.mimeType || pendingPhoto.file.type || 'image/webp',
      viewMode: 'keep',
      maxViews: null,
      viewCount: 0,
      replyToId: replyTarget?.id,
      replyPreview: replyTarget?.text,
    });
    setPhotoUploadError(null);
    setPendingPhoto(null);
    setReplyTarget(null);
  };

  const handlePickTgPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const valid: Array<{ id: string; file: File; previewUrl: string }> = [];
    for (const rawFile of files.slice(0, 6)) {
      if (rawFile.size > 25 * 1024 * 1024) {
        props.onToast?.('メディアは25MB以下を選択してください');
        continue;
      }
      if (inferChatMediaTypeFromFile(rawFile) === 'video') {
        void (async () => {
          setUploading(true);
          const up = await uploadChatMediaFile({
            threadId: props.threadId,
            userId: props.userId,
            file: rawFile,
            fileName: rawFile.name,
            mimeType: rawFile.type || 'video/mp4',
          });
          setUploading(false);
          if (!up.ok) {
            props.onToast?.(up.error ?? '動画アップロードに失敗しました');
            return;
          }
          props.onSendMessage({
            from: 'me',
            text: `[動画] ${rawFile.name}`,
            mediaType: 'video',
            mediaUrl: up.previewUrl,
            fileName: rawFile.name,
            fileSize: up.size,
            mimeType: rawFile.type || 'video/mp4',
            viewMode: 'keep',
            maxViews: null,
          });
        })();
        continue;
      }
      void cacheDeviceGalleryFile(rawFile);
      valid.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file: rawFile,
        previewUrl: URL.createObjectURL(rawFile),
      });
    }
    if (valid.length > 0) {
      setTgStagedPhotos((prev) => [...prev, ...valid].slice(0, 8));
      setTgAttachTab('gallery');
    }
  };

  const handleSendTgPhotos = async () => {
    if (tgStagedPhotos.length === 0 || uploading) return;
    setUploading(true);
    const captionTrim = tgCaption.trim();
    for (let i = 0; i < tgStagedPhotos.length; i++) {
      const item = tgStagedPhotos[i];
      const up = await uploadChatMediaFile({
        threadId: props.threadId,
        userId: props.userId,
        file: item.file,
        fileName: item.file.name,
        mimeType: item.file.type || 'image/jpeg',
        qualityMode: pendingQualityMode,
      });
      if (!up.ok) {
        props.onToast?.(up.error ?? 'アップロードに失敗しました。');
        continue;
      }
      recordRecentChatFile({
        name: item.file.name || '写真.jpg',
        size: up.size ?? item.file.size,
        mimeType: up.mimeType || item.file.type || 'image/webp',
        mediaType: 'image',
        mediaUrl: up.previewUrl,
      });
      props.onSendMessage({
        from: 'me',
        text: i === 0 && captionTrim ? captionTrim : `[写真] ${item.file.name || '写真'}`,
        mediaType: 'image',
        mediaUrl: up.previewUrl,
        fileName: item.file.name,
        fileSize: up.size,
        mimeType: up.mimeType || item.file.type || 'image/webp',
        viewMode: 'keep',
        maxViews: null,
        viewCount: 0,
        replyToId: i === 0 ? replyTarget?.id : undefined,
        replyPreview: i === 0 ? replyTarget?.text : undefined,
      });
    }
    setUploading(false);
    setTgStagedPhotos([]);
    setTgCaption('');
    setReplyTarget(null);
    setTgAttachTab(null);
  };

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const detectedType = inferChatMediaTypeFromFile(file);
    setUploading(true);
    const up = await uploadChatMediaFile({
      threadId: props.threadId,
      userId: props.userId,
      file,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
    });
    setUploading(false);
    if (!up.ok) {
      props.onToast?.(up.error ?? 'ファイルサイズは25MB以下にしてください');
      return;
    }
    recordRecentChatFile({
      name: file.name,
      size: up.size ?? file.size,
      mimeType: file.type || 'application/octet-stream',
      mediaType: detectedType,
      mediaUrl: up.previewUrl,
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
      mediaUrl: up.previewUrl,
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
      const up = await uploadChatMediaFile({
        threadId: props.threadId,
        userId: props.userId,
        file: blob,
        fileName: `voice_${Date.now()}.webm`,
        mimeType: 'audio/webm',
      });
      if (up.ok) mediaUrl = up.previewUrl;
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

  const openMediaBubble = async (m: UnifiedChatMessage) => {
    void triggerLightHaptic();
    const resolvedUrl = m.mediaUrl ? await getChatMediaSignedUrl(m.mediaUrl) : undefined;
    setViewer({
      msgId: m.id,
      url: resolvedUrl,
      scene: m.scene ?? 'vinyl_corner',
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

  const visibleMessages = localMessages.filter((message) => !message.senderId || !locallyBlockedIds.includes(message.senderId));
  const progressiveInitialCount = chatSearchQuery.trim() && searchMatchIds.length > 0 ? Math.max(80, localMessages.length) : 50;

  const {
    visibleItems: progressiveMessages,
    hiddenCount: hiddenMessageCount,
    hasMore: hasMoreOlderMessages,
    loadMore: loadMoreOlderMessages,
  } = useProgressiveList(visibleMessages, {
    initialCount: progressiveInitialCount,
    step: 40,
    direction: 'reverse',
    resetKey: `${props.threadId}::${chatSearchQuery.trim() ? 'search' : 'live'}`,
  });

  const clusterFlags = React.useMemo(
    () => computeMessageClusters(progressiveMessages, { refNowMs: chatNowMs }),
    [progressiveMessages, chatNowMs]
  );
  const firstUnreadMsgId = React.useMemo(
    () => findFirstUnreadMessageId(progressiveMessages, entryWatermarkRef.current.wm),
    [progressiveMessages]
  );

  useEffect(() => {
    if (!chatSearchQuery.trim() || searchMatchIds.length === 0) {
      setActiveSearchIdx(0);
      return;
    }
    const lastIdx = searchMatchIds.length - 1;
    setActiveSearchIdx(lastIdx);
    const targetId = searchMatchIds[lastIdx];
    const raf = window.requestAnimationFrame(() => {
      const el = msgRefs.current[targetId];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedMsgId(targetId);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [chatSearchQuery, searchMatchIds]);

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
    minItemsToVirtualize: 60,
    resetKey: `${props.threadId}::${chatSearchQuery}`,
  });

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
      if (chatSearchQuery.trim()) return;
      userScrolledUpRef.current = false;
      isNearBottomRef.current = true;
      scrollThreadToBottom('auto');
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        if (!userScrolledUpRef.current) scrollThreadToBottom('auto');
        raf2 = window.requestAnimationFrame(() => {
          if (!userScrolledUpRef.current) scrollThreadToBottom('auto');
        });
      });
      const settleTimer = window.setTimeout(() => {
        if (!userScrolledUpRef.current) scrollThreadToBottom('auto');
      }, 120);
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
        window.clearTimeout(settleTimer);
      };
    }

    if (tailChanged && tailMessageId && !chatSearchQuery.trim()) {
      if (tailMessageFrom === 'me' || isNearBottomRef.current) {
        if (tailMessageFrom === 'me') userScrolledUpRef.current = false;
        const raf = window.requestAnimationFrame(() => {
          scrollThreadToBottom('smooth');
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
      props.onToast?.('アプリのリンクをコピーしました');
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      try {
        await navigator.clipboard.writeText(shareUrl);
        props.onToast?.('アプリのリンクをコピーしました');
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
      drawerAsideRef.current.style.transform = '';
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
          aside.style.transform = '';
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
      style={
        wallpaperUrl
          ? {
              backgroundImage: `linear-gradient(rgba(255,255,255,0.22), rgba(255,255,255,0.22)), url(${wallpaperUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : undefined
      }
      className={`relative w-full h-full flex flex-col overflow-hidden ${
        wallpaperUrl ? 'bg-[#FFFFFF]' : 'kn-chat-paper-bg'
      }`}
    >
      {/* Top Header with Clickable Profile + Search + Menu Drawer — KakaoTalk Continuous Top */}
      <header className="px-2.5 sm:px-3.5 py-2.5 border-b border-black/[0.06] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 w-full max-w-full">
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
              <div className="text-[13px] sm:text-[13.5px] font-bold text-ink-primary flex items-start gap-1 min-w-0">
                <span className="leading-[1.3] line-clamp-2 break-words [overflow-wrap:anywhere] [word-break:normal] min-w-0">{props.partnerName}</span>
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
        <div className="px-4 py-2 border-b border-black/[0.06] bg-[#FFFFFF]/75 flex items-center gap-2 shrink-0 anim-fade">
          <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
          <input
            type="text"
            autoFocus
            value={chatSearchQuery}
            onChange={(e) => setChatSearchQuery(e.target.value)}
            placeholder="トーク内のメッセージを検索..."
            className="flex-1 bg-transparent text-[12px] text-ink-primary placeholder:text-[#8B95A1] outline-none"
          />
          {chatSearchQuery && (
            <div className="flex items-center gap-1 shrink-0">
              <span className="font-num text-[10.5px] font-semibold text-[var(--kn-text-muted)] tabular-nums">
                {searchMatchIds.length > 0 ? `${activeSearchIdx + 1}/${searchMatchIds.length}` : '0件'}
              </span>
              {searchMatchIds.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="前の検索結果"
                    onClick={() => jumpSearchMatch(-1)}
                    className="w-6 h-6 rounded-full bg-surface-subtle text-ink-primary text-[11px] font-bold flex items-center justify-center"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="次の検索結果"
                    onClick={() => jumpSearchMatch(1)}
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

      {props.subBanner}

      {pinnedNoticeText && (
        <div className="mx-3 mt-1.5 px-3.5 py-2 rounded-[14px] bg-[#FFFFFF] border border-line-subtle shadow-[0_2px_8px_rgba(25,31,40,0.06)] flex items-start gap-2 shrink-0">
          <AppIcon name="bell" className="w-3.5 h-3.5 text-ink-primary shrink-0 mt-0.5" />
          <span className="text-[11.5px] font-semibold text-ink-primary leading-[1.35] break-words [overflow-wrap:anywhere] [word-break:normal] flex-1 min-w-0">{pinnedNoticeText}</span>
          {canManagePinnedAnnouncement && (
            <button
              type="button"
              aria-label="お知らせ固定を解除"
              onClick={() => setPinnedAnnouncementMessage(null)}
              className="text-[11px] font-bold text-[var(--kn-text-muted)] px-1 shrink-0"
            >
              ✕
            </button>
          )}
        </div>
      )}

      {/* Message Thread — Transparent over Continuous Full-Bleed Background */}
      <div className={`relative flex-1 min-h-0 flex flex-col ${wallpaperUrl ? '' : 'kn-chat-grid-bg'}`}>
        <ChatFloatingDatePill label={floatingDateLabel} visible={floatingDateVisible} />
        <div
          ref={scrollContainerRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            const nearBottom = distanceFromBottom <= 160;
            isNearBottomRef.current = nearBottom;
            if (isNearBottom !== nearBottom) setIsNearBottom(nearBottom);
            if (nearBottom) {
              userScrolledUpRef.current = false;
              if (scrolledNewCount !== 0) setScrolledNewCount(0);
            } else {
              userScrolledUpRef.current = true;
            }
            handleChatScroll();
          }}
          onTouchMove={handleChatTouchMove}
          onClick={() => setContextMenuMsgId(null)}
          className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-1.5 bg-transparent"
        >
        {hasMoreOlderMessages && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={() => {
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
          const rxEntries = Object.entries(m.reactions ?? {}).filter(([, c]) => c > 0);
          const isSearchMatch = Boolean(chatSearchQuery.trim() && searchMatchSet.has(m.id));
          const isHighlighted = highlightedMsgId === m.id || isSearchMatch;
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
              } transition-colors rounded-xl ${
                highlightedMsgId === m.id
                  ? 'bg-[#FFEFBF]/70 p-1'
                  : isHighlighted
                    ? 'bg-[#FFF9E7]/55 p-1'
                    : ''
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
                <span className="text-[10.5px] font-semibold text-ink-secondary mb-1 ml-1">
                  {incomingLabel}
                </span>
              )}
              {/* Long-Press Real Emoji Reaction + Reply + Announcement Menu */}
              {contextMenuMsgId === m.id && (
                <div
                  data-rich-context-menu="true"
                  onClick={(e) => e.stopPropagation()}
                  className={`mb-1.5 px-2.5 py-1.5 rounded-2xl bg-[#FFFFFF] shadow-[0_6px_22px_rgba(25,31,40,0.14)] ring-1 ring-black/[0.06] flex flex-wrap items-center gap-1 max-w-[92%] z-20 anim-pop ${
                    isMe ? 'self-end' : 'self-start'
                  }`}
                >
                  {QUICK_REACTIONS.map((em) => {
                    const normalizedMine = myReactions[m.id] ? normalizeReactionEmoji(myReactions[m.id]) : '';
                    const active = normalizedMine === em;
                    return (
                      <button
                        key={em}
                        type="button"
                        aria-label={`リアクション ${em}`}
                        onClick={() => toggleReaction(m.id, em)}
                        className={`native-emoji w-7 h-7 flex items-center justify-center hover:scale-125 transition-transform rounded-full text-[17px] leading-none ${
                          active ? 'bg-[#191F28]/10 ring-1 ring-[#191F28]' : ''
                        }`}
                      >
                        {em}
                      </button>
                    );
                  })}
                  {!isMe && m.senderId && props.userId && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await submitChatSafetyReport({ reporterId: props.userId!, targetUserId: m.senderId!, universityId: '', messageId: m.id, messageText: m.text });
                            setContextMenuMsgId(null);
                            props.onToast?.('メッセージを運営に通報しました');
                          } catch (error) { props.onToast?.(error instanceof Error ? error.message : '通報に失敗しました'); }
                        }}
                        className="text-[11px] font-bold text-[var(--kn-status-danger)] px-2 py-1 kn-control bg-[var(--kn-surface-subtle)]"
                      >通報する</button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            if (props.onBlockUser) await props.onBlockUser(m.senderId!, m.senderName || props.partnerName);
                            else await blockAuthorRemote(props.userId!, '', m.senderName || props.partnerName, m.senderId);
                            setLocallyBlockedIds((prev) => prev.includes(m.senderId!) ? prev : [...prev, m.senderId!]);
                            setContextMenuMsgId(null);
                            props.onToast?.('ユーザーをブロックしました');
                            props.onBack();
                          } catch (error) { props.onToast?.(error instanceof Error ? error.message : 'ブロックに失敗しました'); }
                        }}
                        className="text-[11px] font-bold text-[var(--kn-status-danger)] px-2 py-1 kn-control bg-[var(--kn-surface-subtle)]"
                      >ブロックする</button>
                    </>
                  )}
                  {!props.isReadOnlyChannel && (
                    <>
                      <span className="w-[1px] h-4 bg-[#E5E8EB] mx-0.5" />
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTarget(m);
                          setContextMenuMsgId(null);
                          composerFocusRef.current?.();
                        }}
                        className="text-[11px] font-bold text-ink-primary px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)]"
                      >
                        返信
                      </button>
                    </>
                  )}
                  {canManagePinnedAnnouncement && (
                    <button
                      type="button"
                      onClick={() => setPinnedAnnouncementMessage(m.text || getReplyPreviewText(m) || 'お知らせ')}
                      className="text-[11px] font-bold text-ink-primary px-2.5 py-1 kn-control bg-[#FFFFFF] border border-line-subtle"
                    >
                      お知らせ
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(m.text || '').catch(() => undefined);
                      setContextMenuMsgId(null);
                      props.onToast?.('コピーしました');
                    }}
                    className="text-[11px] font-bold text-[var(--kn-text-secondary)] px-2 py-1 kn-control bg-[var(--kn-surface-subtle)]"
                  >
                    コピー
                  </button>
                </div>
              )}

              <div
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
                    className={`mb-1 px-2.5 py-1 rounded-xl border-l-2 text-left text-[10.5px] truncate block max-w-full ${
                      isMe
                        ? 'bg-[#191F28] border-[#FFFFFF]/60 text-[#E5E8EB]'
                        : 'bg-surface-subtle border-[#191F28] text-[var(--kn-text-muted)]'
                    }`}
                  >
                    {m.replyPreview}
                  </button>
                )}

                {m.mediaType === 'image' ? (
                  m.mediaUrl ? (
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openMediaBubble(m);
                        }}
                        className={`rounded-2xl overflow-hidden block w-[min(66vw,320px)] max-w-full bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.06)] ${isMe ? 'ring-2 ring-[var(--kn-brand)]' : ''}`}
                      >
                        <Image
                          src={m.mediaUrl}
                          alt={m.fileName || '送信画像'}
                          width={460}
                          height={480}
                          unoptimized
                          loading="lazy"
                          decoding="async"
                          className="w-full h-auto max-h-[240px] object-cover"
                        />
                      </button>
                      <a
                        href={m.mediaUrl}
                        download={m.fileName || 'image.jpg'}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isAndroidNativeApp() && m.mediaUrl) {
                            e.preventDefault();
                            void saveMediaUrlFile({
                              url: m.mediaUrl,
                              filename: m.fileName || 'image.png',
                              mimeType: m.mimeType || 'image/png',
                              showNativeToast: true,
                            });
                          }
                        }}
                        className="inline-block text-[10.5px] font-medium text-[var(--kn-text-muted)] hover:text-ink-primary px-1"
                      >
                        画像を保存 ({formatFileSizeLabel(m.fileSize)})
                      </a>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openMediaBubble(m);
                      }}
                    className={`w-[180px] h-[220px] rounded-[20px] overflow-hidden relative shadow-[0_4px_14px_rgba(25,31,40,0.08)] smooth-tap block ${isMe ? 'ring-2 ring-[var(--kn-brand)]' : ''}`}
                    >
                      <EditorialPhoto scene={m.scene ?? 'vinyl_corner'} caption="" />
                    </button>
                  )
                ) : m.mediaType === 'video' ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className={`rounded-2xl overflow-hidden border ${isMe ? 'border-[var(--kn-brand)]' : 'border-line-subtle'} bg-[#191F28] w-[min(68vw,320px)] max-w-full`}
                  >
                    {m.mediaUrl ? (
                      <video
                        src={m.mediaUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full max-h-[260px] object-contain bg-[#191F28]"
                      />
                    ) : null}
                    <div className="px-3 py-1.5 bg-[#FFFFFF] flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-semibold text-ink-primary truncate">{m.fileName || '動画'}</span>
                      {m.mediaUrl && (
                        <a
                          href={m.mediaUrl}
                          download={m.fileName || 'video.mp4'}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isAndroidNativeApp() && m.mediaUrl) {
                              e.preventDefault();
                              void saveMediaUrlFile({
                                url: m.mediaUrl,
                                filename: m.fileName || 'video.mp4',
                                mimeType: m.mimeType || 'video/mp4',
                                showNativeToast: true,
                              });
                            }
                          }}
                          className="font-bold text-ink-primary underline shrink-0"
                        >
                          保存
                        </a>
                      )}
                    </div>
                  </div>
                ) : m.mediaType === 'audio' ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className={`p-2.5 rounded-2xl border space-y-1.5 w-[min(70vw,320px)] max-w-full ${
                      isMe ? 'bg-[var(--kn-brand)] border-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]' : 'bg-[#FFFFFF] border-line-subtle text-ink-primary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-bold truncate inline-flex items-center gap-1">
                        <AppIcon name="mic" className="w-3.5 h-3.5" />
                        <span>{m.fileName || '音声ファイル'}</span>
                      </span>
                      <span className="font-num text-[11px] shrink-0 text-ink-secondary">
                        {formatFileSizeLabel(m.fileSize)}
                      </span>
                    </div>
                    {m.mediaUrl && (
                      <audio src={m.mediaUrl} controls preload="metadata" className="w-full h-8" />
                    )}
                  </div>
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
                    className={`px-4 py-2.5 rounded-[22px] flex items-center gap-2.5 text-left smooth-tap shadow-[0_2px_10px_rgba(25,31,40,0.06)] ${
                      isMe
                        ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        : 'rounded-tl-[6px] bg-[#FFFFFF] text-ink-primary'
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
                      <div className="font-num text-[10px] text-ink-secondary">
                        {formatFileSizeLabel(m.fileSize)} · タップで開く/保存
                      </div>
                    </div>
                  </a>
                ) : m.mediaType === 'voice' ? (
                  <div
                    className={`px-3.5 py-2.5 rounded-[22px] flex items-center gap-2.5 shadow-[0_2px_10px_rgba(25,31,40,0.06)] ${
                      isMe
                        ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        : 'rounded-tl-[6px] bg-[#FFFFFF] text-ink-primary'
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
                    <span className="font-num text-[10px] shrink-0">{m.voiceDurationSec ?? 5}s</span>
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
                        className={`px-4 py-3 rounded-[22px] space-y-2 w-[min(68vw,310px)] min-w-[180px] max-w-full shadow-[0_2px_10px_rgba(25,31,40,0.06)] ${
                          isMe
                            ? 'rounded-tr-[6px] kn-chat-outgoing'
                            : 'rounded-tl-[6px] bg-[#FFFFFF] text-ink-primary'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <AppIcon name="pin" className="w-3.5 h-3.5 shrink-0" />
                          <span className="text-[10px] font-bold text-ink-secondary">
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
                            {['了解！そこへ向かいます', '少し時間・場所を調整したいです'].map((replyText) => (
                              <button
                                key={replyText}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  props.onSendMessage({ from: 'me', text: replyText, mediaType: 'text' });
                                }}
                                className="px-2 py-1 rounded-lg bg-surface-subtle border border-line-subtle hover:border-[#191F28] text-[10px] font-bold text-ink-primary smooth-tap"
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
                      className={`px-4 py-2.5 rounded-[22px] text-[13.5px] leading-[1.55] whitespace-pre-wrap ${
                        isMe
                          ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shadow-[0_2px_10px_rgba(25,31,40,0.12)]'
                          : 'rounded-tl-[6px] bg-[#FFFFFF] text-ink-primary shadow-[0_2px_10px_rgba(25,31,40,0.06)]'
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
                            <React.Fragment key={pIdx}>{part}</React.Fragment>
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
                          {count > 1 ? <span className="text-[10.5px] font-bold">{count}</span> : null}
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
                    <span className="text-[9.5px] font-semibold text-[var(--kn-text-muted)]">送信中...</span>
                  )}
                  {isMe && m.deliveryStatus !== 'failed' && m.deliveryStatus !== 'sending' && localMessages[localMessages.length - 1]?.id === m.id && props.lastOutgoingRead !== false && (
                    <span className="text-[9.5px] font-semibold text-ink-secondary">既読</span>
                  )}
                  <span className="font-num tabular-nums text-[9.5px] text-ink-secondary">
                    {formatChatBubbleTime(m.createdAtIso, m.time, { now: chatNowMs })}
                  </span>
                </div>
              )}
            </div>
          );
        })}
        </div>

        {(partnerTyping || props.externalPartnerTyping) && (
          <div className="flex items-start mt-2">
            <div className="px-4 py-2 rounded-[20px] rounded-tl-[6px] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.06)] text-[11px] text-[var(--kn-text-muted)] inline-flex items-center gap-1.5">
              <span>入力中</span>
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                <span className="w-1 h-1 rounded-full bg-[#6B7684] animate-bounce [animation-delay:-0.25s]" />
                <span className="w-1 h-1 rounded-full bg-[#6B7684] animate-bounce [animation-delay:-0.12s]" />
                <span className="w-1 h-1 rounded-full bg-[#6B7684] animate-bounce" />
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
        <div className="mx-3 mb-1.5 px-3.5 py-2 rounded-[18px] bg-[#FFFFFF]/92 shadow-[0_2px_10px_rgba(25,31,40,0.06)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 border-l-2 border-[#191F28] pl-2">
            <div className="text-[10px] font-bold text-ink-primary">返信先</div>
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
          className="mx-3 mb-1.5 px-3.5 py-2.5 rounded-[20px] bg-[#FFFFFF]/95 shadow-[0_4px_16px_rgba(25,31,40,0.08)] space-y-2 shrink-0 anim-fade"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-bold text-ink-primary inline-flex items-center gap-1">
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
              placeholder="自由入力（例：○号館 2Fエレベーター前）"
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
              data-tutorial-target="tutorial-meetup-open-map"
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

      <input ref={photoInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} className="hidden" onChange={handlePickPhoto} />
      <input ref={tgPhotoInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} multiple className="hidden" onChange={handlePickTgPhotos} />
      <input ref={fileInputRef} type="file" accept={CHAT_ATTACHMENT_ACCEPT} className="hidden" onChange={handlePickFile} />

      {props.isReadOnlyChannel ? (
        <div className="mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom,0px))] mt-1 px-4 py-3 rounded-2xl bg-[#FFFFFF] border border-black/[0.08] text-center text-[12px] font-semibold text-ink-secondary shadow-[0_2px_10px_rgba(25,31,40,0.04)] shrink-0">
          {props.readOnlyNoticeText || '配信専用チャンネル（メッセージ送信はできません）'}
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
              <div className="w-8" />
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
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[16px] bg-surface-subtle">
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
                          <span className="w-4 h-4 rounded-full bg-[#191F28] text-[#FFFFFF] text-[9px] font-bold flex items-center justify-center shrink-0">
                            ✓
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] mt-0.5 text-[var(--kn-text-muted)]">
                        {q.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
              {photoUploadError && (
                <div role="alert" className="px-1 text-[11.5px] font-semibold text-[#BC1B2A] flex items-center justify-between gap-2">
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
                className="w-full h-[50px] rounded-[16px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[14.5px] font-bold smooth-tap disabled:opacity-60"
              >
                {uploading ? '送信中...' : '送信する'}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Clean Minimalist Photo Viewer (No 10s Disappearing Timer) */}
      {viewer && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center">
            <div
              ref={viewerSwipe.sheetRef}
              {...viewerSwipe.sheetHandlers}
              className="relative w-full h-full bg-[#191F28] text-[#FFFFFF] flex flex-col justify-between p-4 select-none"
            >
              <div className="flex items-center justify-between pt-1">
                <span className="text-[12px] font-semibold text-[#FFFFFF]/80">写真</span>
                <button
                  type="button"
                  onClick={() => setViewer(null)}
                  aria-label="閉じる"
                  className="w-8 h-8 rounded-full bg-[#FFFFFF]/15 text-[#FFFFFF] flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 my-3 rounded-3xl overflow-hidden flex items-center justify-center">
                {viewer.url ? (
                  <Image
                    src={viewer.url}
                    alt="表示画像"
                    width={1200}
                    height={1200}
                    unoptimized
                    className="w-auto h-auto max-h-full max-w-full object-contain"
                  />
                ) : (
                  <EditorialPhoto scene={viewer.scene ?? 'vinyl_corner'} caption="" />
                )}
              </div>
              <div className="pb-1" />
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Telegram-Style Half-Screen Unified Attachment Sheet with Solid White Floating Islands */}
      {tgAttachTab && (
        <ModalPortal>
          <div ref={tgAttachSheet.overlayRef} className={getExpandableSheetOverlayClass(tgAttachSheet.isFullscreen, 'z-50')}>
            <div
              onClick={() => {
                setTgAttachTab(null);
              }}
              className="absolute inset-0 bg-[#191F28]/40 anim-fade"
            />
            <div
              ref={tgAttachSheet.sheetRef}
              {...tgAttachSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(
                tgAttachSheet.isFullscreen,
                tgAttachSheet.hasSheetInteracted,
                'h-[60%] max-h-[66%] min-h-[min(320px,56%)]'
              )} shadow-2xl`}
            >
              <input
                ref={tgNativeCamInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (files.length === 0) return;
                  const next = files.map((file) => ({
                    id: `cam_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    file,
                    previewUrl: URL.createObjectURL(file),
                  }));
                  setTgStagedPhotos((prev) => [...prev, ...next].slice(0, 8));
                }}
              />

              <div
                ref={tgAttachSheet.headerDragZoneRef}
                {...tgAttachSheet.headerHandlers}
                className="px-4 pt-2.5 pb-2 border-b border-black/[0.06] bg-[#FFFFFF] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={tgAttachSheet.grabberProps} isFullscreen={tgAttachSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="w-7" />
                  <h4 className="text-[14.5px] font-bold text-ink-primary tracking-tight">
                    {tgAttachTab === 'gallery'
                      ? 'ギャラリー'
                      : tgAttachTab === 'file'
                        ? 'ファイル'
                        : '位置情報'}
                  </h4>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => {
                      setTgAttachTab(null);
                    }}
                    className="w-7 h-7 rounded-full bg-surface-subtle text-ink-secondary text-[12px] flex items-center justify-center shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div
                ref={tgAttachSheet.scrollRef}
                className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-[#FFFFFF]"
              >
                {tgAttachTab === 'gallery' && (
                  <div className="flex-1 min-h-0 flex flex-col">
                    <div
                      className={`flex-1 overflow-y-auto no-scrollbar p-1 ${
                        tgStagedPhotos.length > 0 ? 'pb-[148px]' : 'pb-[84px]'
                      }`}
                    >
                      <div className="grid grid-cols-3 gap-0.5 auto-rows-fr">
                        {/* Telegram-style 2-row Tall Live Camera Preview (Top-Left) */}
                        <button
                          type="button"
                          onClick={handleCaptureTgCameraFrame}
                          className="row-span-2 relative rounded-[10px] overflow-hidden bg-[#191F28] min-h-[210px] smooth-tap"
                        >
                          <video
                            ref={tgCameraVideoRef}
                            autoPlay
                            playsInline
                            muted
                            className={`absolute inset-0 w-full h-full object-cover transition-opacity ${
                              tgCameraReady ? 'opacity-100' : 'opacity-0'
                            }`}
                          />
                          <span className="absolute top-2.5 right-2.5 z-10 w-8 h-8 rounded-full bg-[#191F28]/45 text-[#FFFFFF] flex items-center justify-center">
                            <AppIcon name="camera" className="w-4 h-4" />
                          </span>
                          {!tgCameraReady && (
                            <span className="absolute inset-x-2 bottom-3 z-10 text-[10px] font-semibold text-[#FFFFFF]/85 text-center leading-tight">
                              {tgCameraError ? 'カメラを開く' : 'カメラ起動中'}
                            </span>
                          )}
                        </button>

                        {tgStagedPhotos
                          .filter((item) => !item.id.startsWith('dev_'))
                          .map((item, idx) => (
                            <div
                              key={item.id}
                              className="relative aspect-square rounded-[4px] overflow-hidden bg-surface-subtle"
                            >
                              <Image
                                src={item.previewUrl}
                                alt={item.file.name}
                                fill
                                unoptimized
                                sizes="150px"
                                className="object-cover"
                              />
                              <button
                                type="button"
                                aria-label="選択を解除"
                                onClick={() =>
                                  setTgStagedPhotos((prev) => prev.filter((p) => p.id !== item.id))
                                }
                                className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#191F28] text-[#FFFFFF] font-num text-[11px] font-bold ring-2 ring-[#FFFFFF] flex items-center justify-center shadow"
                              >
                                {idx + 1}
                              </button>
                            </div>
                          ))}

                        {deviceGalleryPhotos.map((photo) => {
                          const stagedIdx = tgStagedPhotos.findIndex((p) => p.id === `dev_${photo.id}`);
                          return (
                            <button
                              key={photo.id}
                              type="button"
                              onClick={async () => {
                                if (stagedIdx >= 0) {
                                  setTgStagedPhotos((prev) =>
                                    prev.filter((p) => p.id !== `dev_${photo.id}`)
                                  );
                                  return;
                                }
                                const file = await resolveDeviceGalleryFile(photo);
                                if (!file) {
                                  props.onToast?.('画像の読み込みに失敗しました');
                                  return;
                                }
                                void cacheDeviceGalleryFile(file);
                                setTgStagedPhotos((prev) =>
                                  [
                                    ...prev,
                                    {
                                      id: `dev_${photo.id}`,
                                      file,
                                      previewUrl: URL.createObjectURL(file),
                                    },
                                  ].slice(0, 8)
                                );
                              }}
                              className="relative aspect-square rounded-[4px] overflow-hidden bg-surface-subtle smooth-tap"
                            >
                              <Image
                                src={photo.previewUrl}
                                alt={photo.fileName}
                                fill
                                unoptimized
                                sizes="150px"
                                className="object-cover"
                              />
                              <span
                                className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full font-num text-[11px] font-bold flex items-center justify-center shadow ${
                                  stagedIdx >= 0
                                    ? 'bg-[#191F28] text-[#FFFFFF] ring-2 ring-[#FFFFFF]'
                                    : 'bg-[#191F28]/25 ring-[1.5px] ring-[#FFFFFF]/90 text-transparent'
                                }`}
                              >
                                {stagedIdx >= 0 ? stagedIdx + 1 : '✓'}
                              </span>
                            </button>
                          );
                        })}

                        {localMessages
                          .filter((m) => m.mediaType === 'image' && m.mediaUrl)
                          .slice(-9)
                          .reverse()
                          .map((m) => {
                            const thumbUrl = drawerResolvedUrls[m.id] || m.mediaUrl!;
                            const isDirect =
                              thumbUrl.startsWith('http') ||
                              thumbUrl.startsWith('blob:') ||
                              thumbUrl.startsWith('data:');
                            if (!isDirect) return null;
                            return (
                              <button
                                key={`hist-${m.id}`}
                                type="button"
                                onClick={() => {
                                  setTgAttachTab(null);
                                  void openMediaBubble(m);
                                }}
                                className="relative aspect-square rounded-[4px] overflow-hidden bg-surface-subtle"
                              >
                                <Image
                                  src={thumbUrl}
                                  alt={m.fileName || '共有済み写真'}
                                  fill
                                  unoptimized
                                  sizes="150px"
                                  className="object-cover"
                                />
                              </button>
                            );
                          })}
                      </div>
                    </div>

                    {tgStagedPhotos.length > 0 && (
                      <div className="absolute inset-x-3 bottom-[76px] z-20 p-2.5 rounded-[22px] bg-[#FFFFFF] border border-line-subtle shadow-[0_8px_24px_rgba(25,31,40,0.14)] space-y-2">
                        <div className="flex items-center justify-between text-[10.5px] text-[var(--kn-text-muted)] px-1">
                          <span>画質</span>
                          <div className="flex items-center gap-1 bg-surface-subtle p-0.5 rounded-[var(--kn-radius-sm)]">
                            {(['standard', 'hd'] as const).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => setPendingQualityMode(mode)}
                                className={`px-2.5 py-0.5 kn-tag transition ${
                                  pendingQualityMode === mode
                                    ? 'bg-[#191F28] text-[#FFFFFF]'
                                    : 'text-[var(--kn-text-muted)]'
                                }`}
                              >
                                {mode === 'standard' ? '標準' : '高画質'}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={tgCaption}
                            onChange={(e) => setTgCaption(e.target.value)}
                            placeholder="キャプションを追加..."
                            className="flex-1 kn-control bg-[var(--kn-surface-subtle)] px-3.5 py-1.5 text-[12.5px] text-ink-primary placeholder:text-[#8B95A1] outline-none"
                          />
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => void handleSendTgPhotos()}
                            aria-label="写真を送信"
                            className="w-8 h-8 rounded-full bg-[#191F28] text-[#FFFFFF] flex items-center justify-center shrink-0 disabled:opacity-45 smooth-tap"
                          >
                            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                              <line x1="12" y1="19" x2="12" y2="5" />
                              <polyline points="5 12 12 5 19 12" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {tgAttachTab === 'file' && (
                  <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar p-3 pb-[88px] gap-3">
                    <div className="rounded-[20px] bg-[#F9FAFB] border border-line-subtle divide-y divide-[#F2F4F6] overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setTgAttachTab(null);
                          fileInputRef.current?.click();
                        }}
                        className="w-full px-4 py-3 hover:bg-surface-subtle flex items-center gap-3 text-left transition smooth-tap"
                      >
                        <div className="w-9 h-9 rounded-full bg-[#191F28] text-[#FFFFFF] flex items-center justify-center shrink-0">
                          <AppIcon name="folder" className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[13.5px] font-bold text-ink-primary">内部ストレージ・ファイル</div>
                          <div className="text-[11px] text-[var(--kn-text-muted)]">PDF · Office資料 · ZIP（最大25MB）</div>
                        </div>
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPendingQualityMode('hd');
                          tgPhotoInputRef.current?.click();
                        }}
                        className="w-full px-4 py-3 hover:bg-surface-subtle flex items-center gap-3 text-left transition smooth-tap"
                      >
                        <div className="w-9 h-9 rounded-full bg-[#FE9800] text-[#FFFFFF] flex items-center justify-center shrink-0">
                          <AppIcon name="image" className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[13.5px] font-bold text-ink-primary">ギャラリー（無圧縮・高画質）</div>
                          <div className="text-[11px] text-[var(--kn-text-muted)]">写真・動画を高画質で送信</div>
                        </div>
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setTgAttachTab(null);
                          void startVoiceRecording();
                        }}
                        className="w-full px-4 py-3 hover:bg-surface-subtle flex items-center gap-3 text-left transition smooth-tap"
                      >
                        <div className="w-9 h-9 rounded-full bg-brand text-[#FFFFFF] flex items-center justify-center shrink-0">
                          <AppIcon name="mic" className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[13.5px] font-bold text-ink-primary">ボイスメッセージを録音</div>
                          <div className="text-[11px] text-[var(--kn-text-muted)]">その場で録音してトークへ送信</div>
                        </div>
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                      </button>
                    </div>

                    {/* Telegram-Style Recent Files Section Filling the Sheet */}
                    <div className="flex-1 flex flex-col rounded-[20px] bg-[#F9FAFB] border border-line-subtle p-3.5 space-y-2">
                      <div className="text-[11.5px] font-bold text-brand px-0.5">最近のファイル</div>
                      {(() => {
                        const globalRecent = loadRecentChatFiles();
                        const roomRecent = [...drawerFiles, ...drawerVoices]
                          .slice(-10)
                          .reverse()
                          .map((m) => ({
                            id: m.id,
                            name: m.fileName || m.text.replace(/^\[.*?\]\s*/, '') || '共有ファイル',
                            size: m.fileSize ?? 0,
                            mimeType: m.mimeType || 'application/octet-stream',
                            mediaType: (m.mediaType ?? 'file') as ChatMediaType,
                            mediaUrl: drawerResolvedUrls[m.id] || m.mediaUrl,
                          }));
                        const mergedRecent = [...globalRecent];
                        for (const rr of roomRecent) {
                          if (!mergedRecent.some((g) => g.name === rr.name && g.size === rr.size)) {
                            mergedRecent.push({ ...rr, addedAtIso: new Date().toISOString() });
                          }
                        }
                        if (mergedRecent.length === 0) {
                          return (
                            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                              <div className="w-10 h-10 rounded-2xl bg-[#FFFFFF] border border-line-subtle flex items-center justify-center text-[#8B95A1] mb-2">
                                <AppIcon name="folder" className="w-5 h-5" />
                              </div>
                              <div className="text-[12px] font-semibold text-ink-secondary">最近のファイルはありません</div>
                              <div className="text-[10.5px] text-[#8B95A1] mt-0.5">送信した資料や画像がここに表示されます</div>
                            </div>
                          );
                        }
                        return (
                          <div className="divide-y divide-[#F2F4F6]">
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
                                  className="w-full py-2.5 px-1 flex items-center gap-3 text-left hover:bg-[#FFFFFF] rounded-xl transition smooth-tap"
                                >
                                  <div
                                    className="w-10 h-10 rounded-xl flex items-center justify-center text-[10.5px] font-extrabold shrink-0"
                                    style={{ backgroundColor: badge.bg, color: badge.fg }}
                                  >
                                    {badge.label}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-[12.5px] font-bold text-ink-primary truncate">{rf.name}</div>
                                    <div className="font-num text-[10.5px] text-[var(--kn-text-muted)]">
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
                  <div className="relative flex-1 min-h-0">
                    {/* Interactive Worldwide Map (Touch Swipe & Pinch-Zoom Enabled) */}
                    <div
                      data-no-sheet-drag="true"
                      data-no-chapter-swipe="strict"
                      style={{ touchAction: 'none' }}
                      className="w-full h-full relative"
                    >
                      <CampusMapAdapter
                        ref={meetupPickerMapRef}
                        center={defaultMapCenter}
                        totalRadiusMeters={0}
                        campusEdgeRadiusMeters={0}
                        radiusMeters={1000}
                        locationSharing={false}
                        pins={[]}
                        activePinId={null}
                        pickerPin={pickedPin}
                        freeZoom
                        initialZoom={16}
                        onMapClick={(lat, lng) => {
                          setPickedPin([lat, lng]);
                        }}
                      />
                    </div>

                    {/* Solid White Search Pill at Top of Map */}
                    <div className="absolute top-2.5 inset-x-3 z-[410] space-y-1.5 pointer-events-none">
                      <div className="flex items-center gap-1.5 pointer-events-auto">
                        <input
                          type="text"
                          value={placeSearchQuery}
                          onChange={(e) => setPlaceSearchQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSearchMapPlaces();
                            }
                          }}
                          placeholder="場所・スポットを検索..."
                          className="flex-1 min-w-0 px-3.5 py-2 kn-control bg-[#FFFFFF] border border-line-subtle shadow-[0_4px_14px_rgba(25,31,40,0.12)] text-[12px] text-ink-primary placeholder:text-[#8B95A1] outline-none"
                        />
                        <button
                          type="button"
                          disabled={placeSearching}
                          onClick={() => void handleSearchMapPlaces()}
                          className="px-3.5 py-2 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11.5px] font-bold shadow-[var(--kn-shadow-sm)] shrink-0 disabled:opacity-50 smooth-tap"
                        >
                          {placeSearching ? '検索中' : '検索'}
                        </button>
                      </div>
                      {placeSearchResults.length > 0 && (
                        <div className="max-h-[120px] overflow-y-auto no-scrollbar space-y-1 p-1.5 rounded-[18px] bg-[#FFFFFF] border border-line-subtle shadow-[0_8px_24px_rgba(25,31,40,0.14)] pointer-events-auto">
                          {placeSearchResults.map((res) => (
                            <button
                              key={res.id}
                              type="button"
                              onClick={() => {
                                setPickedPin([res.lat, res.lng]);
                                setPickedPinLabel(res.name.slice(0, 40));
                                meetupPickerMapRef.current?.panTo(res.lat, res.lng);
                                setPlaceSearchResults([]);
                              }}
                              className="w-full px-3 py-2 rounded-[12px] bg-[#F9FAFB] hover:bg-surface-subtle flex items-center justify-between gap-2 text-left smooth-tap"
                            >
                              <div className="min-w-0">
                                <div className="text-[11.5px] font-bold text-ink-primary truncate inline-flex items-center gap-1">
                                  <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{res.name}</span>
                                </div>
                                <div className="text-[10px] text-[var(--kn-text-muted)] truncate">{res.subtitle}</div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Solid White Right-Side Map Controls */}
                    <div className="absolute right-3 bottom-[calc(max(0.5rem,env(safe-area-inset-bottom,0px))+98px)] z-[410] flex flex-col gap-1.5">
                      <button
                        type="button"
                        aria-label="元の位置へ戻る"
                        onClick={() => {
                          setPickedPin(defaultMapCenter);
                          meetupPickerMapRef.current?.panTo(defaultMapCenter[0], defaultMapCenter[1]);
                        }}
                        className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-line-subtle text-ink-primary shadow-md flex items-center justify-center smooth-tap"
                      >
                        <AppIcon name="pin" className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="マップを拡大"
                        onClick={() => meetupPickerMapRef.current?.zoomIn()}
                        className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        aria-label="マップを縮小"
                        onClick={() => meetupPickerMapRef.current?.zoomOut()}
                        className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center"
                      >
                        −
                      </button>
                    </div>

                    {/* Solid White Location Name + Send Card (No Long-Press Presets) */}
                    <div
                      data-no-sheet-drag="true"
                      className="absolute inset-x-3 bottom-[calc(max(0.5rem,env(safe-area-inset-bottom,0px))+50px)] z-[420] p-1 pl-3 rounded-full bg-[#FFFFFF] border border-line-subtle shadow-[0_6px_22px_rgba(25,31,40,0.16)] flex items-center gap-2"
                    >
                      <AppIcon name="pin" className="w-3.5 h-3.5 text-ink-primary shrink-0" />
                      <input
                        type="text"
                        value={pickedPinLabel}
                        onChange={(e) => setPickedPinLabel(e.target.value)}
                        maxLength={40}
                        placeholder="場所名を入力（任意）"
                        className="flex-1 min-w-0 bg-transparent py-1 text-[11.5px] font-medium text-ink-primary placeholder:text-[#8B95A1] outline-none"
                      />
                      <button
                        type="button"
                        data-tutorial-target="tutorial-meetup-send-btn"
                        onClick={() => {
                          const label = pickedPinLabel.trim() || 'マップ指定の場所';
                          props.onSendMessage({
                            from: 'me',
                            text: buildMeetupText(label, pickedPin),
                            mediaType: 'text',
                          });
                          setPickedPinLabel('');
                          setPlaceSearchQuery('');
                          setPlaceSearchResults([]);
                          setCustomSpotDraft('');
                          setTgAttachTab(null);
                          setSpotDrawerOpen(false);
                        }}
                        className="crayon-blue-badge px-3 py-1.5 kn-control text-[11px] font-bold shrink-0 smooth-tap"
                      >
                        この位置を送信
                      </button>
                    </div>
                  </div>
                )}

                {/* Solid White Bottom Floating Island Dock */}
                <div className="absolute inset-x-3 bottom-[max(0.5rem,env(safe-area-inset-bottom,0px))] z-[430] px-1.5 py-1 kn-control bg-[#FFFFFF] border border-line-subtle shadow-[0_8px_28px_rgba(25,31,40,0.16)] grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'gallery', label: 'ギャラリー', icon: 'image' },
                      { id: 'file', label: 'ファイル', icon: 'clipboard' },
                      { id: 'location', label: '位置', icon: 'pin' },
                    ] as const
                  ).map((tab) => {
                    const active = tgAttachTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setTgAttachTab(tab.id);
                        }}
                        className={`py-1.5 kn-control flex items-center justify-center gap-1.5 transition smooth-tap ${
                          active ? 'bg-[#191F28] text-[#FFFFFF]' : 'text-ink-secondary hover:bg-surface-subtle'
                        }`}
                      >
                        <AppIcon name={tab.icon as AppIconName} className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-[11px] font-bold">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* KomaNavi Map Meetup Pin Picker Modal (Unlimited pan/zoom across map; close via ✕) */}
      {mapPickerOpen && (
        <ModalPortal>
          <div ref={mapPickerSheet.overlayRef} className={getExpandableSheetOverlayClass(mapPickerSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setMapPickerOpen(false)} className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
            <div
              ref={mapPickerSheet.sheetRef}
              {...mapPickerSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(mapPickerSheet.isFullscreen, mapPickerSheet.hasSheetInteracted, 'max-h-[90dvh]')} p-4 space-y-2.5 shadow-2xl`}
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
                    <p className="text-[10.5px] text-[var(--kn-text-muted)]">自由にスワイプ・拡大縮小してピンを指定できます</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMapPickerOpen(false)}
                    className="w-7 h-7 rounded-full bg-surface-subtle text-ink-primary text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Nearby Place Search */}
              <div ref={mapPickerSheet.scrollRef} className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-y-auto no-scrollbar">
                <div className="space-y-1.5 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={placeSearchQuery}
                      onChange={(e) => setPlaceSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSearchMapPlaces();
                        }
                      }}
                      placeholder="周辺検索（例：スターバックス・図書館・駅）"
                      className="flex-1 min-w-0 px-3 py-2 rounded-2xl bg-[#F9FAFB] border border-line-subtle focus:border-[#191F28] text-[11.5px] text-ink-primary outline-none"
                    />
                    <button
                      type="button"
                      disabled={placeSearching}
                      onClick={() => void handleSearchMapPlaces()}
                      className="px-3.5 py-2 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
                    >
                      {placeSearching ? '検索中' : '検索'}
                    </button>
                  </div>
                  {placeSearchResults.length > 0 && (
                    <div
                      className={`${
                        mapPickerSheet.isFullscreen ? 'max-h-[38dvh]' : 'max-h-[115px]'
                      } overflow-y-auto no-scrollbar space-y-1 p-1 rounded-2xl bg-[#F9FAFB] border border-line-subtle`}
                    >
                      {placeSearchResults.map((res) => (
                        <button
                          key={res.id}
                          type="button"
                          onClick={() => {
                            setPickedPin([res.lat, res.lng]);
                            setPickedPinLabel(res.name.slice(0, 40));
                            meetupPickerMapRef.current?.panTo(res.lat, res.lng);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-line-subtle hover:border-[#191F28] flex items-center justify-between gap-2 text-left smooth-tap"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-ink-primary truncate inline-flex items-center gap-1">
                              <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                              <span className="truncate">{res.name}</span>
                            </div>
                            <div className="text-[9.5px] text-[var(--kn-text-muted)] truncate">{res.subtitle}</div>
                          </div>
                          <span className="font-num text-[9.5px] font-semibold text-[var(--kn-text-muted)] shrink-0">
                            約{res.distanceMeters}m
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  data-no-sheet-drag="true"
                  data-no-chapter-swipe="strict"
                  style={{ touchAction: 'none' }}
                  className={`relative w-full rounded-2xl overflow-hidden border border-line-subtle ${
                    mapPickerSheet.isFullscreen ? 'flex-1 min-h-[320px]' : 'h-[240px]'
                  }`}
                >
                  <CampusMapAdapter
                    ref={meetupPickerMapRef}
                    center={defaultMapCenter}
                    totalRadiusMeters={0}
                    campusEdgeRadiusMeters={0}
                    radiusMeters={1000}
                    locationSharing={false}
                    pins={[]}
                    activePinId={null}
                    pickerPin={pickedPin}
                    freeZoom
                    initialZoom={16}
                    onMapClick={(lat, lng) => {
                      setPickedPin([lat, lng]);
                    }}
                  />
                  <div className="absolute right-2.5 bottom-2.5 z-[400] flex flex-col gap-1">
                    <button
                      type="button"
                      aria-label="マップを拡大"
                      onClick={() => meetupPickerMapRef.current?.zoomIn()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label="マップを縮小"
                      onClick={() => meetupPickerMapRef.current?.zoomOut()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center"
                    >
                      −
                    </button>
                  </div>
                </div>
                <div className="space-y-2 shrink-0 mt-auto">
                  <input
                    type="text"
                    value={pickedPinLabel}
                    onChange={(e) => setPickedPinLabel(e.target.value)}
                    maxLength={40}
                    placeholder="場所名を入力（検索選択で自動入力されます）"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F9FAFB] border border-line-subtle focus:border-[#191F28] text-[12px] text-ink-primary outline-none"
                  />
                  <button
                    type="button"
                    data-tutorial-target="tutorial-meetup-send-btn"
                    onClick={() => {
                      const label = pickedPinLabel.trim() || 'マップ指定の待ち合わせ場所';
                      props.onSendMessage({
                        from: 'me',
                        text: buildMeetupText(label, pickedPin),
                        mediaType: 'text',
                      });
                      setPickedPinLabel('');
                      setPlaceSearchQuery('');
                      setPlaceSearchResults([]);
                      setCustomSpotDraft('');
                      setMapPickerOpen(false);
                      setSpotDrawerOpen(false);
                    }}
                    className="w-full py-2.5 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12.5px] font-bold smooth-tap"
                  >
                    この待ち合わせ場所を送信する
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Meetup Pin Viewer Modal (KomaNavi Map — vertical/pinch swipe pans/zooms map freely) */}
      {viewingMeetupPin && (
        <ModalPortal>
          <div ref={meetupViewerSheet.overlayRef} className={getExpandableSheetOverlayClass(meetupViewerSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setViewingMeetupPin(null)} className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
            <div
              ref={meetupViewerSheet.sheetRef}
              {...meetupViewerSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(meetupViewerSheet.isFullscreen, meetupViewerSheet.hasSheetInteracted, 'max-h-[86dvh]')} p-4 space-y-3 shadow-2xl`}
            >
              <div
                ref={meetupViewerSheet.headerDragZoneRef}
                {...meetupViewerSheet.headerHandlers}
                className="shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={meetupViewerSheet.grabberProps} isFullscreen={meetupViewerSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold text-[var(--kn-text-muted)] flex items-center gap-1">
                      <AppIcon name="pin" className="w-3 h-3" />
                      <span>待ち合わせスポット</span>
                    </div>
                    <h4 className="text-[14px] font-bold text-ink-primary">{viewingMeetupPin.label}</h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingMeetupPin(null)}
                    className="w-7 h-7 rounded-full bg-surface-subtle text-ink-primary text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={meetupViewerSheet.scrollRef} className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto no-scrollbar">
                <div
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
          className="absolute inset-0 bg-black/40 transition-opacity duration-300"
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
              aside.style.transform = '';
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
            transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform',
          }}
          className="relative z-10 w-[84%] max-w-[340px] h-full bg-[var(--kn-bg)] flex flex-col shadow-none"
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
            <div className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-3 text-center">
              <div className="flex flex-col items-center gap-2 min-w-0">
                {props.partnerAvatar}
                <div className="min-w-0 w-full">
                  <div className="text-[14.5px] font-bold text-ink-primary truncate">{props.partnerName}</div>
                  <div className="text-[11.5px] text-[var(--kn-text-muted)] truncate">{props.partnerSub}</div>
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
                      className="flex-1 min-w-0 rounded-[12px] bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3 py-2 text-[12.5px] text-ink-primary outline-none"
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
                    className="w-full py-2.5 px-3.5 rounded-[14px] bg-[#FFFFFF] hover:bg-surface-subtle text-[12.5px] font-semibold text-ink-primary flex items-center justify-between transition smooth-tap"
                  >
                    <span>トーク名を変更</span>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                  </button>
                )
              )}
            </div>

            {/* Media / Files / Voice Archive */}
            <div className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--kn-text-muted)]">共有メディア</span>
                <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-[11px] bg-surface-subtle">
                  <button
                    type="button"
                    onClick={() => setDrawerMediaTab('media')}
                    className={`px-2.5 py-1 rounded-[9px] text-[11px] font-bold transition ${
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
                    className={`px-2.5 py-1 rounded-[9px] text-[11px] font-bold transition ${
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
                  <div className="py-5 text-center text-[12px] text-[var(--kn-text-muted)] bg-[#F9FAFB] rounded-[16px]">
                    共有された写真はありません
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    {drawerMediaImages.map((m) => {
                      const src = drawerResolvedUrls[m.id] ?? m.mediaUrl;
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
                    <div className="py-5 text-center text-[12px] text-[var(--kn-text-muted)] bg-[#F9FAFB] rounded-[16px]">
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
                          className="w-full px-3.5 py-2.5 rounded-[14px] bg-[#F9FAFB] hover:bg-surface-subtle flex items-center justify-between gap-2 text-left transition"
                        >
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-bold text-ink-primary truncate">
                              {f.fileName ?? f.text}
                            </div>
                            <div className="text-[10.5px] text-[var(--kn-text-muted)]">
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
                          className="w-full px-3.5 py-2.5 rounded-[14px] bg-[#F9FAFB] hover:bg-surface-subtle flex items-center justify-between gap-2 text-left transition"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-full bg-[#191F28] text-[#FFFFFF] text-[10px] flex items-center justify-center shrink-0">
                              {playingVoiceId === v.id ? '■' : '▶'}
                            </span>
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-bold text-ink-primary truncate">
                                ボイスメッセージ ({v.voiceDurationSec ?? 3}秒)
                              </div>
                              <div className="text-[10.5px] text-[var(--kn-text-muted)]">{v.time}</div>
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
                          className="block px-3.5 py-2.5 rounded-[14px] bg-[#F9FAFB] hover:bg-surface-subtle transition"
                        >
                          <div className="text-[12px] font-semibold text-brand truncate">{lnk.url}</div>
                          <div className="text-[10.5px] text-[var(--kn-text-muted)]">{lnk.time}</div>
                        </a>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Clean Borderless Apple Settings List */}
            <div ref={drawerSettingsRef} className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-1">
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
                    onClick={() => {
                      setDrawerInviteQuery('');
                      setDrawerInviteSelectedIds([]);
                      setDrawerInviteOpen((v) => !v);
                    }}
                    className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                  >
                    <span>友だちを招待</span>
                    <AppIcon name={drawerInviteOpen ? 'chevronDown' : 'chevronRight'} className="w-4 h-4 text-[#8B95A1]" />
                  </button>
                  {drawerInviteOpen && (() => {
                    const qInv = drawerInviteQuery.trim().toLowerCase();
                    const filteredInv = qInv
                      ? props.inviteCandidates!.filter(
                          (c) => c.name.toLowerCase().includes(qInv) || c.sub.toLowerCase().includes(qInv)
                        )
                      : props.inviteCandidates!;
                    const picked = props.inviteCandidates!.filter((c) => drawerInviteSelectedIds.includes(c.id));
                    return (
                      <div className="p-3 mb-2 rounded-[18px] bg-[#F9FAFB] space-y-2.5 anim-fade">
                        <input
                          type="text"
                          value={drawerInviteQuery}
                          onChange={(e) => setDrawerInviteQuery(e.target.value)}
                          placeholder="友だちを検索"
                          className="w-full rounded-[12px] bg-[#FFFFFF] px-3 py-2 text-[12.5px] text-ink-primary outline-none focus:ring-1.5 focus:ring-[#191F28]"
                        />
                        <div className="max-h-44 overflow-y-auto divide-y divide-[#F2F4F6] rounded-[14px] bg-[#FFFFFF]">
                          {filteredInv.map((cand) => {
                            const checked = drawerInviteSelectedIds.includes(cand.id);
                            return (
                              <button
                                key={cand.id}
                                type="button"
                                onClick={() =>
                                  setDrawerInviteSelectedIds((prev) =>
                                    prev.includes(cand.id)
                                      ? prev.filter((x) => x !== cand.id)
                                      : [...prev, cand.id]
                                  )
                                }
                                className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--kn-surface-hover)]"
                              >
                                <div className="min-w-0">
                                  <div className="text-[12.5px] font-bold text-ink-primary truncate">{cand.name}</div>
                                  <div className="text-[10.5px] text-[var(--kn-text-muted)] truncate">{cand.sub}</div>
                                </div>
                                <span
                                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition ${
                                    checked
                                      ? 'bg-[#191F28] text-[#FFFFFF]'
                                      : 'bg-surface-subtle text-transparent'
                                  }`}
                                >
                                  ✓
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          disabled={picked.length === 0}
                          onClick={() => {
                            props.onInviteFriends?.(picked);
                            setDrawerInviteSelectedIds([]);
                            setDrawerInviteOpen(false);
                          }}
                          className="w-full py-2.5 rounded-[12px] bg-[#191F28] text-white text-[12.5px] font-bold disabled:bg-[var(--kn-surface-subtle)] disabled:text-[var(--kn-text-muted)]"
                        >
                          {picked.length > 0 ? `${picked.length}名を招待` : '招待する相手を選択'}
                        </button>
                      </div>
                    );
                  })()}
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

              <div className="py-3.5 flex items-center justify-between gap-2">
                <input
                  ref={wallpaperInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      const dataUrl = await processChatWallpaperFile(file);
                      saveChatWallpaper(userScope, props.threadId, dataUrl);
                      setWallpaperUrl(dataUrl);
                      props.onToast?.('トーク背景を変更しました');
                    } catch {
                      props.onToast?.('画像の読み込みに失敗しました');
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => wallpaperInputRef.current?.click()}
                  className="text-[14px] font-semibold text-ink-primary flex-1 text-left flex items-center justify-between smooth-tap"
                >
                  <span>トーク背景を変更</span>
                  <span className="text-[12px] font-medium text-[var(--kn-text-muted)] inline-flex items-center gap-1">
                    {wallpaperUrl ? '画像設定中' : 'ホワイト方眼'}
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                  </span>
                </button>
                {wallpaperUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      saveChatWallpaper(userScope, props.threadId, null);
                      setWallpaperUrl(null);
                      props.onToast?.('白い方眼背景に戻しました');
                    }}
                    className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0 smooth-tap"
                  >
                    戻す
                  </button>
                )}
              </div>
              </div>

              {drawerParticipants.length > 0 && (
                <div className="p-3.5 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2.5">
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
                      className="w-full py-1 text-[11.5px] font-semibold text-[var(--kn-text-muted)] smooth-tap"
                    >
                      {drawerParticipantsExpanded ? '閉じる' : 'メンバーをすべて表示'}
                    </button>
                  )}
                </div>
              )}

              {(props.onLeaveThread || props.onDeleteThread) && (
                <div className="p-3 rounded-[20px] border-0 shadow-none bg-[var(--kn-surface)]">
                  {deleteConfirm ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirm(false)}
                        className="py-2.5 rounded-[14px] bg-surface-subtle text-ink-secondary text-[12.5px] font-semibold"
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
                        className="py-2.5 rounded-[14px] bg-[#F04452] text-[#FFFFFF] text-[12.5px] font-bold"
                      >
                        {props.isGroupRoom ? '退出する' : '削除を実行'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDeleteConfirm(true)}
                      className="w-full py-3 rounded-[14px] text-[#D22030] hover:bg-[#FFEEEE] text-[13px] font-bold transition smooth-tap"
                    >
                      {props.isGroupRoom ? 'このトークから退出' : 'このトークを退出・削除'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
