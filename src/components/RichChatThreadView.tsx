'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { EditorialPhoto } from '@/components/EditorialPhoto';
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
import { isAndroidNativeApp, saveMediaUrlFile } from '@/lib/nativeFileSaver';
import { hapticLight } from '@/lib/haptics';
import { useProgressiveList } from '@/hooks/useProgressiveList';
import type { MediaQualityMode } from '@/lib/media/imageProcessor';
import { searchCampusNearbyPlaces, type CampusPlaceResult } from '@/lib/campusPlaceSearch';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { buildMeetupText, MEETUP_PRESET_SPOTS, parseMeetupText } from '@/lib/meetupMessage';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
  useSwipeToClose,
} from '@/lib/useSwipeToClose';
import type { ChatMediaType, ChatViewMode, KomaPhotoItem } from '@/types/komanavi';

export interface UnifiedChatMessage {
  id: string;
  from: 'me' | 'them' | 'system';
  text: string;
  time: string;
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
  partnerAvatar: React.ReactNode;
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
  myMemberName?: string;
  members?: Array<{ id: string; name: string; sub: string; doodleIdx: number; role: 'manager' | 'member' }>;
  onToggleMemberManager?: (memberId: string) => void;
  onKickMember?: (memberId: string) => void;
  onSendMessage: (msg: Omit<UnifiedChatMessage, 'id' | 'time'>) => void;
  onUpdateMessage?: (msgId: string, patch: Partial<UnifiedChatMessage>) => void;
  onApplyNoticeToTimetable?: (noticeText: string) => void;
  onToast?: (msg: string) => void;
}

const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥'] as const;

const COMPOSER_EMOJIS = [
  '😂', '❤️', '👍', '🥹', '🥰', '🙏', '🔥', '✨',
  '🎉', '😭', '👏', '🤝', '🫡', '😮', '😅', '🙌',
  '🫶', '💯', '☕', '📚', '🎵', '🏃', '💭', '😴',
] as const;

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

export function RichChatThreadView(props: RichChatThreadViewProps) {
  const userScope = (props.userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  const rxStorageKey = `komanavi_dm_my_rx_${userScope}_${props.threadId}`;
  const draftStorageKey = `komanavi_dm_draft_${userScope}_${props.threadId}`;
  const [localMessages, setLocalMessages] = useState<UnifiedChatMessage[]>(props.messages);
  const [text, setText] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem(draftStorageKey) ?? '';
    } catch {
      return '';
    }
  });
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(() => loadChatWallpaper(userScope, props.threadId));
  useEffect(() => {
    setWallpaperUrl(loadChatWallpaper(userScope, props.threadId));
  }, [userScope, props.threadId]);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);
  const [replyTarget, setReplyTarget] = useState<UnifiedChatMessage | null>(null);
  const [contextMenuMsgId, setContextMenuMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');

  // Slide-over chat menu drawer (hamburger button + left/right 120fps swipe)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMediaTab, setDrawerMediaTab] = useState<'media' | 'files'>('media');
  const [renameEditing, setRenameEditing] = useState(false);
  const [renameDraft, setRenameDraft] = useState(props.partnerName);
  const [drawerInviteOpen, setDrawerInviteOpen] = useState(false);
  const [drawerInviteQuery, setDrawerInviteQuery] = useState('');
  const [drawerInviteSelectedIds, setDrawerInviteSelectedIds] = useState<string[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const drawerAsideRef = useRef<HTMLElement | null>(null);
  const drawerBackdropRef = useRef<HTMLDivElement | null>(null);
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
  useOverlayLock(drawerOpen, () => setDrawerOpen(false));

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

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const tgPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tgAttachTab, setTgAttachTab] = useState<'gallery' | 'file' | 'location' | null>(null);
  const [tgStagedPhotos, setTgStagedPhotos] = useState<Array<{ id: string; file: File; previewUrl: string }>>([]);
  const [tgCaption, setTgCaption] = useState('');
  const tgAttachSheet = useExpandableSheet({ onClose: () => setTgAttachTab(null) });
  useOverlayLock(Boolean(tgAttachTab), () => setTgAttachTab(null));
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [safetyWarning, setSafetyWarning] = useState<string | null>(null);
  const [spotDrawerOpen, setSpotDrawerOpen] = useState(false);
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
  useOverlayLock(mapPickerOpen, () => setMapPickerOpen(false));
  useOverlayLock(Boolean(viewingMeetupPin), () => setViewingMeetupPin(null));
  const [myReactions, setMyReactions] = useState<Record<string, string>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw =
        window.localStorage.getItem(rxStorageKey) ??
        window.localStorage.getItem(`komanavi_dm_my_rx_${props.threadId}`);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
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
          try {
            window.localStorage.setItem(rxStorageKey, JSON.stringify(next));
          } catch {
            // ignore
          }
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
    setLocalMessages(props.messages);
  }, [props.messages]);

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

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = 'auto';
    textareaRef.current.style.height = `${Math.min(110, textareaRef.current.scrollHeight)}px`;
  }, [text]);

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
    if (typeof window === 'undefined') return;
    try {
      const raw =
        window.localStorage.getItem(rxStorageKey) ??
        window.localStorage.getItem(`komanavi_dm_my_rx_${props.threadId}`);
      setMyReactions(raw ? (JSON.parse(raw) as Record<string, string>) : {});
    } catch {
      setMyReactions({});
    }
  }, [props.threadId, rxStorageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      setText(window.localStorage.getItem(draftStorageKey) ?? '');
    } catch {
      setText('');
    }
  }, [draftStorageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (text) {
        window.localStorage.setItem(draftStorageKey, text);
      } else {
        window.localStorage.removeItem(draftStorageKey);
      }
    } catch {
      // ignore storage errors
    }
  }, [text, draftStorageKey]);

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
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(rxStorageKey, JSON.stringify(nextMineMap));
      } catch {
        // ignore storage errors
      }
    }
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
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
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

  const handleBubbleTap = (msg: UnifiedChatMessage) => {
    const now = Date.now();
    if (lastTapRef.current && lastTapRef.current.id === msg.id && now - lastTapRef.current.at < 280) {
      toggleReaction(msg.id, '❤️');
      lastTapRef.current = null;
      return;
    }
    lastTapRef.current = { id: msg.id, at: now };
  };

  const handleSendText = (forceSend = false) => {
    const clean = text.trim();
    if (!clean) return;
    const isEarlyChat = localMessages.filter((m) => m.from === 'me').length < 2;
    const safety = detectCommunitySafetyViolation(clean, { isEarlyChat });
    if (safety.severity === 'block') {
      setSafetyWarning(null);
      props.onToast?.(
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
    broadcastTyping(false);
    props.onSendMessage({
      from: 'me',
      text: clean,
      mediaType: 'text',
      replyToId: replyTarget?.id,
      replyPreview: replyTarget ? getReplyPreviewText(replyTarget) : undefined,
    });
    setText('');
    setEmojiOpen(false);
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

  const visibleMessages = React.useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return localMessages;
    return localMessages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        (m.fileName ?? '').toLowerCase().includes(q)
    );
  }, [localMessages, chatSearchQuery]);

  const {
    visibleItems: renderedMessages,
    hiddenCount: hiddenMessageCount,
    hasMore: hasMoreOlderMessages,
    loadMore: loadMoreOlderMessages,
  } = useProgressiveList(visibleMessages, {
    initialCount: 50,
    step: 40,
    direction: 'reverse',
    resetKey: `${props.threadId}::${chatSearchQuery}`,
  });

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
          list.push({ id: `${m.id}_${u}`, url: u, time: m.time });
        }
      }
    }
    return list;
  }, [localMessages]);

  return (
    <div
      onTouchStart={(e) => {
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
        const t = e.touches[0];
        if (!t) return;
        const dx = t.clientX - sw.x;
        const dy = t.clientY - sw.y;
        if (!sw.dragging) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          if (dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.15) {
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
        if ((wasDragging && (dx < -44 || fastFlick)) || (!wasDragging && dx < -44 && Math.abs(dx) > Math.abs(dy) * 1.2)) {
          setDrawerOpen(true);
        }
      }}
      onTouchCancel={() => {
        chatSwipeRef.current.active = false;
        chatSwipeRef.current.dragging = false;
        if (drawerAsideRef.current) {
          drawerAsideRef.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
          drawerAsideRef.current.style.transform = '';
        }
        if (drawerBackdropRef.current) {
          drawerBackdropRef.current.style.transition = '';
          drawerBackdropRef.current.style.opacity = '';
        }
      }}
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
        wallpaperUrl ? 'bg-[#FFFFFF]' : 'crayon-chat-blue-bg'
      }`}
    >
      {/* Top Header with Clickable Profile + Search + Menu Drawer — KakaoTalk Continuous Top */}
      <header className="px-3.5 py-2.5 border-b border-black/[0.06] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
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
            className={`flex items-center gap-2 min-w-0 text-left ${props.onOpenPartnerProfile ? 'cursor-pointer hover:opacity-80' : ''}`}
          >
            {props.partnerAvatar}
            <div className="min-w-0">
              <div className="text-[13.5px] font-bold text-[#111111] truncate flex items-center gap-1">
                <span className="truncate">{props.partnerName}</span>
                {props.isMuted && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#FFFFFF]/75 text-[9px] font-semibold text-[#71717A] shrink-0">
                    通知OFF
                  </span>
                )}
              </div>
              <div className="text-[10px] text-[#52525B] truncate">{props.partnerSub}</div>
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
                ? 'bg-[#111111] text-[#FFFFFF]'
                : 'bg-[#FFFFFF]/75 text-[#111111]'
            }`}
          >
            <AppIcon name="search" className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="トークメニュー"
            onClick={() => setDrawerOpen(true)}
            className="w-8 h-8 rounded-full bg-[#FFFFFF]/75 text-[#111111] flex items-center justify-center smooth-tap"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="w-4 h-4">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </div>
      </header>

      {chatSearchOpen && (
        <div className="px-4 py-2 border-b border-black/[0.06] bg-[#FFFFFF]/75 flex items-center gap-2 shrink-0 anim-fade">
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
            <span className="font-num text-[10.5px] font-semibold text-[#71717A] shrink-0">
              {visibleMessages.length}件
            </span>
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

      {props.subBanner}

      {/* Message Thread — Transparent over Continuous Full-Bleed Background */}
      <div
        ref={scrollContainerRef}
        onClick={() => setContextMenuMsgId(null)}
        className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-2.5 bg-transparent"
      >
        {hasMoreOlderMessages && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={loadMoreOlderMessages}
              className="px-3.5 py-1 rounded-full bg-[#FFFFFF]/90 border border-[#E4E4E7] text-[10.5px] font-semibold text-[#52525B] hover:text-[#111111] smooth-tap"
            >
              以前のメッセージを表示（残り{hiddenMessageCount}件）
            </button>
          </div>
        )}
        {renderedMessages.map((m) => {
          if (m.from === 'system') {
            return (
              <div key={m.id} className="flex justify-center my-1">
                <span className="max-w-[88%] px-3.5 py-1 rounded-full bg-[#FFFFFF]/80 text-[10.5px] font-medium text-[#52525B] text-center shadow-[0_1px_2px_rgba(17,17,17,0.04)]">
                  {m.text}
                </span>
              </div>
            );
          }
          const isMe = m.from === 'me';
          const rxEntries = Object.entries(m.reactions ?? {}).filter(([, c]) => c > 0);
          const isHighlighted = highlightedMsgId === m.id;

          return (
            <div
              key={m.id}
              ref={(el) => {
                msgRefs.current[m.id] = el;
              }}
              className={`relative flex flex-col ${isMe ? 'items-end' : 'items-start'} transition-colors rounded-xl ${
                isHighlighted ? 'bg-[#FEF9C3]/60 p-1' : ''
              }`}
            >
              {/* Long-Press Real Emoji Reaction + Reply Menu */}
              {contextMenuMsgId === m.id && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`mb-1.5 px-2.5 py-1.5 rounded-full bg-[#FFFFFF] shadow-[0_6px_22px_rgba(17,17,17,0.14)] ring-1 ring-black/[0.06] flex items-center gap-1 z-20 anim-pop ${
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
                        className={`native-emoji w-8 h-8 flex items-center justify-center hover:scale-125 transition-transform rounded-full text-[18px] leading-none ${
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
                      setReplyTarget(m);
                      setContextMenuMsgId(null);
                      textareaRef.current?.focus();
                    }}
                    className="text-[11px] font-bold text-[#111111] px-2.5 py-1 rounded-full bg-[#F4F4F5]"
                  >
                    返信
                  </button>
                </div>
              )}

              <div
                onPointerDown={() => handleBubblePointerDown(m.id)}
                onPointerUp={handleBubblePointerUp}
                onPointerCancel={handleBubblePointerUp}
                onClick={() => handleBubbleTap(m)}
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
                        ? 'bg-[#27272A] border-[#FFFFFF]/60 text-[#E4E4E7]'
                        : 'bg-[#F4F4F5] border-[#111111] text-[#71717A]'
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
                        className="rounded-2xl overflow-hidden block max-w-[230px] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(17,17,17,0.06)]"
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
                        className="inline-block text-[10.5px] font-medium text-[#71717A] hover:text-[#111111] px-1"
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
                      className="w-[180px] h-[220px] rounded-[20px] overflow-hidden relative shadow-[0_4px_14px_rgba(17,17,17,0.08)] smooth-tap block"
                    >
                      <EditorialPhoto scene={m.scene ?? 'vinyl_corner'} caption="" />
                    </button>
                  )
                ) : m.mediaType === 'video' ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="rounded-2xl overflow-hidden border border-[#E4E4E7] bg-[#09090B] max-w-[240px]"
                  >
                    {m.mediaUrl ? (
                      <video
                        src={m.mediaUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full max-h-[260px] object-contain bg-[#09090B]"
                      />
                    ) : null}
                    <div className="px-3 py-1.5 bg-[#FFFFFF] flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-semibold text-[#111111] truncate">{m.fileName || '動画'}</span>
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
                          className="font-bold text-[#111111] underline shrink-0"
                        >
                          保存
                        </a>
                      )}
                    </div>
                  </div>
                ) : m.mediaType === 'audio' ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className={`p-2.5 rounded-2xl border space-y-1.5 max-w-[250px] ${
                      isMe ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-bold truncate inline-flex items-center gap-1">
                        <AppIcon name="mic" className="w-3.5 h-3.5" />
                        <span>{m.fileName || '音声ファイル'}</span>
                      </span>
                      <span className={`font-num text-[9.5px] shrink-0 ${isMe ? 'text-[#FFFFFF]/70' : 'text-[#71717A]'}`}>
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
                    className={`px-4 py-2.5 rounded-[22px] flex items-center gap-2.5 text-left smooth-tap shadow-[0_2px_10px_rgba(17,17,17,0.06)] ${
                      isMe
                        ? 'rounded-tr-[6px] bg-[#111111] text-[#FFFFFF]'
                        : 'rounded-tl-[6px] bg-[#FFFFFF] text-[#111111]'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-xl bg-[#F4F4F5] text-[#111111] flex items-center justify-center shrink-0">
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="16" y1="13" x2="8" y2="13" />
                        <line x1="16" y1="17" x2="8" y2="17" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="text-[12px] font-bold truncate max-w-[170px]">{m.fileName || '添付ファイル'}</div>
                      <div className={`font-num text-[10px] ${isMe ? 'text-[#FFFFFF]/70' : 'text-[#71717A]'}`}>
                        {formatFileSizeLabel(m.fileSize)} · タップで開く/保存
                      </div>
                    </div>
                  </a>
                ) : m.mediaType === 'voice' ? (
                  <div
                    className={`px-3.5 py-2.5 rounded-[22px] flex items-center gap-2.5 shadow-[0_2px_10px_rgba(17,17,17,0.06)] ${
                      isMe
                        ? 'rounded-tr-[6px] bg-[#111111] text-[#FFFFFF]'
                        : 'rounded-tl-[6px] bg-[#FFFFFF] text-[#111111]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleVoicePlay(m);
                      }}
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                        isMe ? 'bg-[#FFFFFF] text-[#111111]' : 'bg-[#111111] text-[#FFFFFF]'
                      }`}
                    >
                      <AppIcon name={playingVoiceId === m.id ? 'pause' : 'play'} className="w-3 h-3" />
                    </button>
                    <div className="flex items-center gap-[2px] h-5">
                      {WAVE_BARS.map((h, idx) => (
                        <span
                          key={idx}
                          className={`w-[2.5px] rounded-full ${
                            isMe ? 'bg-[#FFFFFF]/80' : 'bg-[#111111]/75'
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
                      className={`px-1.5 py-0.5 rounded-full font-num text-[9.5px] font-bold ${
                        isMe ? 'bg-[#FFFFFF]/20 text-[#FFFFFF]' : 'bg-[#F4F4F5] text-[#111111]'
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
                        className={`px-4 py-3 rounded-[22px] space-y-2 min-w-[205px] max-w-[245px] shadow-[0_2px_10px_rgba(17,17,17,0.06)] ${
                          isMe
                            ? 'rounded-tr-[6px] bg-[#111111] text-[#FFFFFF]'
                            : 'rounded-tl-[6px] bg-[#FFFFFF] text-[#111111]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <AppIcon name="pin" className="w-3.5 h-3.5 shrink-0" />
                          <span className={`text-[10px] font-bold ${isMe ? 'text-[#A1A1AA]' : 'text-[#71717A]'}`}>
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
                                ? 'bg-[#FFFFFF] text-[#111111]'
                                : 'bg-[#F4F4F5] text-[#111111] border border-[#E4E4E7]'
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
                                className="px-2 py-1 rounded-lg bg-[#F4F4F5] border border-[#E4E4E7] hover:border-[#111111] text-[10px] font-bold text-[#111111] smooth-tap"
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
                    Boolean(props.onApplyNoticeToTimetable) &&
                    !isMe &&
                    (m.text.includes('休講') || m.text.includes('補講') || m.text.includes('教室変更'));
                  return (
                    <div
                      className={`px-4 py-2.5 rounded-[22px] text-[13.5px] leading-[1.55] whitespace-pre-wrap ${
                        isMe
                          ? 'rounded-tr-[6px] bg-[#111111] text-[#FFFFFF] shadow-[0_2px_10px_rgba(17,17,17,0.12)]'
                          : 'rounded-tl-[6px] bg-[#FFFFFF] text-[#111111] shadow-[0_2px_10px_rgba(17,17,17,0.06)]'
                      }`}
                    >
                      <div>{m.text}</div>
                      {isScheduleNotice && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onApplyNoticeToTimetable?.(m.text);
                          }}
                          className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold hover:opacity-90 smooth-tap"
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
                          className={`px-2 py-0.5 rounded-full text-[13px] leading-none font-num shadow-[0_1px_4px_rgba(17,17,17,0.08)] inline-flex items-center gap-1 transition ${
                            active
                              ? 'bg-[#111111] text-[#FFFFFF] ring-1 ring-[#111111]'
                              : 'bg-[#FFFFFF] text-[#111111] ring-1 ring-black/[0.06]'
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
              <div className="flex items-center gap-1.5 mt-0.5">
                {isMe && localMessages[localMessages.length - 1]?.id === m.id && (
                  <span className="text-[9.5px] font-semibold text-[#52525B]">既読</span>
                )}
                <span className="font-num text-[9.5px] text-[#52525B]">{m.time}</span>
              </div>
            </div>
          );
        })}

        {partnerTyping && (
          <div className="flex items-start">
            <div className="px-4 py-2 rounded-[20px] rounded-tl-[6px] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(17,17,17,0.06)] text-[11px] text-[#71717A]">
              入力中...
            </div>
          </div>
        )}
      </div>

      {/* First-Message Safety Warning Bar */}
      {safetyWarning && (
        <div className="mx-3 mb-1.5 px-3.5 py-2.5 rounded-[18px] bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-between gap-2 shrink-0 shadow-xs">
          <div className="text-[10.5px] font-semibold text-[#92400E] leading-snug">{safetyWarning}</div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSafetyWarning(null)}
              className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#FDE68A] text-[10px] font-bold text-[#92400E]"
            >
              やめる
            </button>
            <button
              type="button"
              onClick={() => handleSendText(true)}
              className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold"
            >
              送信
            </button>
          </div>
        </div>
      )}

      {/* Reply Quote Bar */}
      {replyTarget && (
        <div className="mx-3 mb-1.5 px-3.5 py-2 rounded-[18px] bg-[#FFFFFF]/92 shadow-[0_2px_10px_rgba(17,17,17,0.06)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 border-l-2 border-[#111111] pl-2">
            <div className="text-[10px] font-bold text-[#111111]">返信先</div>
            <div className="text-[11px] text-[#71717A] truncate">
              {getReplyPreviewText(replyTarget) || 'メッセージ'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="w-6 h-6 rounded-full bg-[#F4F4F5] text-[#111111] text-[11px] shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Karrot-Style Campus Meetup Spot Drawer (5 Presets + Free Text + KomaNavi Map Pin) */}
      {spotDrawerOpen && (
        <div className="mx-3 mb-1.5 px-3.5 py-2.5 rounded-[20px] bg-[#FFFFFF]/95 shadow-[0_4px_16px_rgba(17,17,17,0.08)] space-y-2 shrink-0 anim-fade">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-bold text-[#111111] inline-flex items-center gap-1">
              <AppIcon name="pin" className="w-3.5 h-3.5" />
              <span>待ち合わせ場所を提案</span>
            </span>
            <button type="button" onClick={() => setSpotDrawerOpen(false)} className="text-[11px] text-[#71717A] px-1">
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
                className="px-2.5 py-1 rounded-full bg-[#F4F4F5] hover:bg-[#EAEAEF] text-[10.5px] font-bold text-[#111111] smooth-tap"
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
              className="flex-1 min-w-0 px-3 py-1.5 rounded-full bg-[#F4F4F5] focus:bg-[#FFFFFF] focus:ring-1 focus:ring-[#111111] text-[11px] text-[#111111] outline-none"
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
              className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold disabled:opacity-35 shrink-0 smooth-tap"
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
              className="px-2.5 py-1.5 rounded-full bg-[#FFFFFF] border border-[#111111] text-[#111111] text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 smooth-tap"
            >
              <AppIcon name="map" className="w-3.5 h-3.5" />
              <span>地図</span>
            </button>
          </div>
        </div>
      )}

      {/* Native OS Emoji Keyboard Grid */}
      {emojiOpen && (
        <div className="mx-3 mb-1.5 px-3 py-2.5 rounded-[22px] bg-[#FFFFFF] shadow-[0_6px_22px_rgba(17,17,17,0.1)] shrink-0 anim-fade">
          <div className="grid grid-cols-8 gap-1">
            {COMPOSER_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                aria-label={`絵文字 ${em}`}
                onClick={() => {
                  const el = textareaRef.current;
                  if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    setText((prev) => `${prev.slice(0, start)}${em}${prev.slice(end)}`);
                    window.requestAnimationFrame(() => {
                      el.focus();
                      const pos = start + em.length;
                      el.setSelectionRange(pos, pos);
                    });
                  } else {
                    setText((prev) => `${prev}${em}`);
                  }
                }}
                className="native-emoji h-9 rounded-xl hover:bg-[#F4F4F5] active:scale-90 text-[21px] leading-none flex items-center justify-center transition"
              >
                {em}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Floating Hybrid Pill Input Bar over Continuous KakaoTalk Canvas */}
      <div className="px-3 pt-1.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-3 bg-transparent shrink-0">
        <input ref={photoInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} className="hidden" onChange={handlePickPhoto} />
        <input ref={tgPhotoInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} multiple className="hidden" onChange={handlePickTgPhotos} />
        <input ref={fileInputRef} type="file" accept={CHAT_ATTACHMENT_ACCEPT} className="hidden" onChange={handlePickFile} />

        {recording ? (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-full bg-[#FFFFFF] shadow-[0_2px_12px_rgba(17,17,17,0.08)]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#111111] animate-pulse" />
              <span className="font-num text-[12px] font-bold text-[#111111]">録音中 {recordSec}s</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void stopVoiceRecording(false)}
                className="px-3 py-1 rounded-full bg-[#F4F4F5] text-[11px] font-semibold text-[#71717A]"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => void stopVoiceRecording(true)}
                className="w-8 h-8 rounded-full bg-[#111111] text-[#FFFFFF] text-[13px] font-bold flex items-center justify-center"
              >
                ↑
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-end gap-1.5 px-2 py-1.5 rounded-[28px] bg-[#FFFFFF] shadow-[0_2px_14px_rgba(17,17,17,0.09)]">
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                setEmojiOpen(false);
                setSpotDrawerOpen(false);
                setTgAttachTab('gallery');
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
              disabled={uploading}
              onClick={() => {
                setEmojiOpen(false);
                setSpotDrawerOpen(false);
                setTgAttachTab('file');
              }}
              aria-label="ファイル添付"
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
                tgAttachTab === 'file' ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] text-[#111111]'
              }`}
            >
              <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
            </button>
            <button
              type="button"
              data-tutorial-target="tutorial-meetup-pin-btn"
              onClick={() => {
                setEmojiOpen(false);
                setSpotDrawerOpen(false);
                setPickedPin(defaultMapCenter);
                setTgAttachTab('location');
              }}
              aria-label="学内待ち合わせスポット"
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
                tgAttachTab === 'location' || spotDrawerOpen ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] text-[#111111]'
              }`}
            >
              <svg className="w-[15.5px] h-[15.5px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 21s-6-5.2-6-10.2a6 6 0 1 1 12 0c0 5-6 10.2-6 10.2Z" />
                <circle cx="12" cy="10.2" r="2.2" />
              </svg>
            </button>

            <div className="flex-1 flex items-end min-w-0">
              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                onChange={(e) => {
                  const val = e.target.value;
                  setText(val);
                  if (safetyWarning) setSafetyWarning(null);
                  broadcastTyping(val.trim().length > 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && text.trim()) {
                    e.preventDefault();
                    handleSendText();
                  }
                }}
                placeholder="メッセージ..."
                className="w-full bg-transparent px-2 py-1.5 text-[13px] text-[#111111] placeholder:text-[#8E8E93] focus:outline-none resize-none max-h-[110px]"
              />
              <button
                type="button"
                onClick={() => setEmojiOpen((v) => !v)}
                aria-label="絵文字"
                className={`p-1.5 shrink-0 rounded-full transition smooth-tap ${
                  emojiOpen ? 'bg-[#F4F4F5] scale-110' : 'hover:bg-[#F4F4F5]/70 opacity-85 hover:opacity-100'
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
                className="w-8 h-8 rounded-full bg-[#111111] text-[#FFFFFF] flex items-center justify-center shrink-0 transition-[transform,opacity] smooth-tap"
              >
                <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="12" y1="19" x2="12" y2="5" />
                  <polyline points="5 12 12 5 19 12" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startVoiceRecording()}
                aria-label="ボイスメッセージ"
                className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#111111] flex items-center justify-center shrink-0 transition-[transform,opacity] smooth-tap"
              >
                <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" y1="19" x2="12" y2="22" />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Photo Preview & Quality Sheet (Apple x Setlog Clean Sheet — Permanent Photo) */}
      {pendingPhoto && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] text-[#111111] flex flex-col justify-between px-4 pt-3 pb-5">
            <div className="flex items-center justify-between py-1">
              <button
                type="button"
                onClick={() => setPendingPhoto(null)}
                aria-label="閉じる"
                className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#111111] flex items-center justify-center smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
              <span className="text-[14px] font-bold tracking-tight text-[#111111]">写真を確認・送信</span>
              <div className="w-8" />
            </div>
            <div className="flex-1 my-3 rounded-[24px] overflow-hidden flex items-center justify-center bg-[#FAF9F6] p-3">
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
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[16px] bg-[#F4F4F5]">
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
                          ? 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                          : 'bg-transparent text-[#71717A] hover:text-[#111111]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[12px] font-bold leading-tight">{q.label}</span>
                        {selected && (
                          <span className="w-4 h-4 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold flex items-center justify-center shrink-0">
                            ✓
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] mt-0.5 text-[#71717A]">
                        {q.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
              {photoUploadError && (
                <div className="px-3.5 py-2.5 rounded-[14px] bg-[#FEF2F2] text-[11px] font-medium text-[#B91C1C] flex items-center justify-between gap-2">
                  <span className="truncate">{photoUploadError}</span>
                  <button
                    type="button"
                    onClick={() => void handleSendPendingPhoto()}
                    className="shrink-0 px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] font-bold text-[10.5px]"
                  >
                    再試行
                  </button>
                </div>
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleSendPendingPhoto()}
                className="w-full h-[50px] rounded-[16px] bg-[#111111] text-[#FFFFFF] text-[14.5px] font-bold smooth-tap disabled:opacity-60"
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
              className="relative w-full h-full bg-[#09090B] text-[#FFFFFF] flex flex-col justify-between p-4 select-none"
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

      {/* Telegram-Style Unified Attachment Sheet (ギャラリー | ファイル | 位置) */}
      {tgAttachTab && (
        <ModalPortal>
          <div ref={tgAttachSheet.overlayRef} className={getExpandableSheetOverlayClass(tgAttachSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setTgAttachTab(null)} className="absolute inset-0 bg-[#111111]/40 anim-fade" />
            <div
              ref={tgAttachSheet.sheetRef}
              {...tgAttachSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(
                tgAttachSheet.isFullscreen,
                tgAttachSheet.hasSheetInteracted,
                'h-[84dvh] max-h-[90dvh] sm:h-[760px]'
              )} shadow-2xl`}
            >
              <div
                ref={tgAttachSheet.headerDragZoneRef}
                {...tgAttachSheet.headerHandlers}
                className="px-4 pt-3 pb-2.5 border-b border-black/[0.06] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={tgAttachSheet.grabberProps} isFullscreen={tgAttachSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="w-7" />
                  <h4 className="text-[15px] font-bold text-[#111111] tracking-tight">
                    {tgAttachTab === 'gallery'
                      ? 'ギャラリー · 写真'
                      : tgAttachTab === 'file'
                        ? 'ファイル · 音声'
                        : '位置情報を送信'}
                  </h4>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setTgAttachTab(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#52525B] text-[12px] flex items-center justify-center shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Body Content Area */}
              <div
                ref={tgAttachSheet.scrollRef}
                className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar"
              >
                {tgAttachTab === 'gallery' && (
                  <div className="flex-1 min-h-0 flex flex-col">
                    <div className="flex-1 overflow-y-auto no-scrollbar p-1.5">
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() => tgPhotoInputRef.current?.click()}
                          className="aspect-square rounded-[12px] bg-[#18181B] text-[#FFFFFF] flex flex-col items-center justify-center gap-1.5 smooth-tap"
                        >
                          <AppIcon name="camera" className="w-6 h-6" />
                          <span className="text-[10.5px] font-bold">カメラ / アルバム</span>
                        </button>

                        {tgStagedPhotos.map((item, idx) => (
                          <div
                            key={item.id}
                            className="relative aspect-square rounded-[12px] overflow-hidden bg-[#F4F4F5]"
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
                              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#111111] text-[#FFFFFF] font-num text-[11px] font-bold ring-2 ring-[#FFFFFF] flex items-center justify-center shadow"
                            >
                              {idx + 1}
                            </button>
                          </div>
                        ))}

                        {localMessages
                          .filter((m) => m.mediaType === 'image' && m.mediaUrl)
                          .slice(-8)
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
                                className="relative aspect-square rounded-[12px] overflow-hidden bg-[#F4F4F5] group"
                              >
                                <Image
                                  src={thumbUrl}
                                  alt={m.fileName || '共有済み写真'}
                                  fill
                                  unoptimized
                                  sizes="150px"
                                  className="object-cover"
                                />
                                <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-full bg-[#111111]/65 text-[#FFFFFF] text-[9px] font-semibold">
                                  履歴
                                </span>
                              </button>
                            );
                          })}
                      </div>

                      {tgStagedPhotos.length === 0 && (
                        <div className="px-4 py-6 text-center space-y-1.5">
                          <div className="text-[12.5px] font-semibold text-[#52525B]">
                            「カメラ / アルバム」から写真・動画を選択
                          </div>
                          <div className="text-[11px] text-[#8E8E93]">
                            最大6枚までまとめて送信できます（高画質モード切替可）
                          </div>
                        </div>
                      )}
                    </div>

                    {tgStagedPhotos.length > 0 && (
                      <div className="px-3.5 py-2.5 border-t border-black/[0.06] bg-[#FFFFFF] space-y-2 shrink-0">
                        <div className="flex items-center justify-between text-[11px] text-[#71717A] px-1">
                          <span>画質モード</span>
                          <div className="flex items-center gap-1 bg-[#F4F4F5] p-0.5 rounded-full">
                            {(['standard', 'hd'] as const).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => setPendingQualityMode(mode)}
                                className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold transition ${
                                  pendingQualityMode === mode
                                    ? 'bg-[#111111] text-[#FFFFFF]'
                                    : 'text-[#71717A]'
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
                            className="flex-1 rounded-full bg-[#F4F4F5] px-4 py-2 text-[13px] text-[#111111] placeholder:text-[#8E8E93] outline-none"
                          />
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => void handleSendTgPhotos()}
                            aria-label="写真を送信"
                            className="w-9 h-9 rounded-full bg-[#111111] text-[#FFFFFF] flex items-center justify-center shrink-0 disabled:opacity-45 smooth-tap"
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
                  <div className="p-4 space-y-3 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        setTgAttachTab(null);
                        fileInputRef.current?.click();
                      }}
                      className="w-full p-4 rounded-[20px] bg-[#FAF9F6] hover:bg-[#F4F4F5] flex items-center gap-3.5 text-left transition smooth-tap"
                    >
                      <div className="w-11 h-11 rounded-full bg-[#111111] text-[#FFFFFF] flex items-center justify-center shrink-0">
                        <AppIcon name="clipboard" className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-bold text-[#111111]">ファイル・資料を選択</div>
                        <div className="text-[11.5px] text-[#71717A] mt-0.5">
                          PDF · Office資料 · ZIP · 音声（最大25MB）
                        </div>
                      </div>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setTgAttachTab(null);
                        void startVoiceRecording();
                      }}
                      className="w-full p-4 rounded-[20px] bg-[#FAF9F6] hover:bg-[#F4F4F5] flex items-center gap-3.5 text-left transition smooth-tap"
                    >
                      <div className="w-11 h-11 rounded-full bg-[#E4E4E7] text-[#111111] flex items-center justify-center shrink-0">
                        <AppIcon name="mic" className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-bold text-[#111111]">ボイスメッセージを録音</div>
                        <div className="text-[11.5px] text-[#71717A] mt-0.5">
                          その場で録音してトークへ送信できます
                        </div>
                      </div>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                    </button>
                  </div>
                )}

                {tgAttachTab === 'location' && (
                  <div className="flex-1 min-h-0 flex flex-col p-3.5 gap-2.5">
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
                          placeholder="場所・カフェ・図書館を検索..."
                          className="flex-1 min-w-0 px-3.5 py-2 rounded-full bg-[#F4F4F5] focus:bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111] text-[12px] text-[#111111] outline-none transition"
                        />
                        <button
                          type="button"
                          disabled={placeSearching}
                          onClick={() => void handleSearchMapPlaces()}
                          className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
                        >
                          {placeSearching ? '検索中' : '検索'}
                        </button>
                      </div>
                      {placeSearchResults.length > 0 && (
                        <div className="max-h-[120px] overflow-y-auto no-scrollbar space-y-1 p-1.5 rounded-[18px] bg-[#FAF9F6]">
                          {placeSearchResults.map((res) => (
                            <button
                              key={res.id}
                              type="button"
                              onClick={() => {
                                setPickedPin([res.lat, res.lng]);
                                setPickedPinLabel(res.name.slice(0, 40));
                                meetupPickerMapRef.current?.panTo(res.lat, res.lng);
                              }}
                              className="w-full px-3 py-2 rounded-[12px] bg-[#FFFFFF] flex items-center justify-between gap-2 text-left smooth-tap"
                            >
                              <div className="min-w-0">
                                <div className="text-[11.5px] font-bold text-[#111111] truncate inline-flex items-center gap-1">
                                  <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{res.name}</span>
                                </div>
                                <div className="text-[10px] text-[#71717A] truncate">{res.subtitle}</div>
                              </div>
                              <span className="font-num text-[10px] font-semibold text-[#71717A] shrink-0">
                                約{res.distanceMeters}m
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Interactive Full-Touch Map (1-finger pan + 2-finger pinch-zoom on mobile) */}
                    <div
                      data-no-sheet-drag="true"
                      data-no-chapter-swipe="strict"
                      style={{ touchAction: 'none' }}
                      className={`relative w-full rounded-[22px] overflow-hidden ring-1 ring-black/[0.08] ${
                        tgAttachSheet.isFullscreen ? 'flex-1 min-h-[280px]' : 'flex-1 min-h-[220px]'
                      }`}
                    >
                      <CampusMapAdapter
                        ref={meetupPickerMapRef}
                        center={defaultMapCenter}
                        totalRadiusMeters={1000}
                        campusEdgeRadiusMeters={1000}
                        radiusMeters={1000}
                        locationSharing={false}
                        pins={[]}
                        activePinId={null}
                        pickerPin={pickedPin}
                        freeZoom
                        initialZoom={16}
                        onMapClick={(lat, lng) => {
                          const dLatM = (lat - defaultMapCenter[0]) * 111320;
                          const dLngM =
                            (lng - defaultMapCenter[1]) * 111320 * Math.max(0.25, Math.cos((defaultMapCenter[0] * Math.PI) / 180));
                          const distM = Math.hypot(dLatM, dLngM);
                          if (distM > 1000) {
                            const ratio = 1000 / distM;
                            const clampedLat = defaultMapCenter[0] + (lat - defaultMapCenter[0]) * ratio;
                            const clampedLng = defaultMapCenter[1] + (lng - defaultMapCenter[1]) * ratio;
                            setPickedPin([clampedLat, clampedLng]);
                            props.onToast?.('待ち合わせ地点はキャンパス半径1km以内に収めています');
                          } else {
                            setPickedPin([lat, lng]);
                          }
                        }}
                      />
                      <div className="absolute right-2.5 bottom-2.5 z-[400] flex flex-col gap-1.5">
                        <button
                          type="button"
                          aria-label="キャンパス中心へ戻る"
                          onClick={() => {
                            setPickedPin(defaultMapCenter);
                            meetupPickerMapRef.current?.panTo(defaultMapCenter[0], defaultMapCenter[1]);
                          }}
                          className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 text-[#111111] shadow-md flex items-center justify-center smooth-tap"
                        >
                          <AppIcon name="pin" className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="マップを拡大"
                          onClick={() => meetupPickerMapRef.current?.zoomIn()}
                          className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 text-[#111111] font-bold text-[15px] shadow-md flex items-center justify-center"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          aria-label="マップを縮小"
                          onClick={() => meetupPickerMapRef.current?.zoomOut()}
                          className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 text-[#111111] font-bold text-[15px] shadow-md flex items-center justify-center"
                        >
                          −
                        </button>
                      </div>
                    </div>

                    {/* Quick Presets + Floating Telegram Send Action */}
                    <div className="shrink-0 space-y-2">
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {MEETUP_PRESET_SPOTS.map((spot) => (
                          <button
                            key={spot}
                            type="button"
                            onClick={() => setPickedPinLabel(spot)}
                            className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 transition smooth-tap ${
                              pickedPinLabel === spot
                                ? 'bg-[#111111] text-[#FFFFFF]'
                                : 'bg-[#F4F4F5] text-[#52525B]'
                            }`}
                          >
                            {spot}
                          </button>
                        ))}
                      </div>
                      <div className="p-2.5 rounded-[20px] bg-[#FAF9F6] ring-1 ring-black/[0.06] flex items-center gap-2">
                        <div className="w-9 h-9 rounded-full bg-[#111111] text-[#FFFFFF] flex items-center justify-center shrink-0">
                          <AppIcon name="pin" className="w-4 h-4" />
                        </div>
                        <input
                          type="text"
                          value={pickedPinLabel}
                          onChange={(e) => setPickedPinLabel(e.target.value)}
                          maxLength={40}
                          placeholder="スポット名（例：図書館1F入口）"
                          className="flex-1 min-w-0 bg-transparent text-[12.5px] font-semibold text-[#111111] placeholder:text-[#8E8E93] outline-none"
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
                            setTgAttachTab(null);
                            setSpotDrawerOpen(false);
                          }}
                          className="px-3.5 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[12px] font-bold shrink-0 smooth-tap"
                        >
                          この位置を送信
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Telegram Bottom Switcher Dock: ギャラリー | ファイル | 位置 */}
              <div className="px-4 pt-2 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] border-t border-black/[0.06] bg-[#FFFFFF] grid grid-cols-3 gap-2 shrink-0">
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
                      onClick={() => setTgAttachTab(tab.id)}
                      className={`py-1.5 rounded-[16px] flex flex-col items-center justify-center gap-0.5 transition smooth-tap ${
                        active ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A] hover:bg-[#F4F4F5]'
                      }`}
                    >
                      <AppIcon name={tab.icon as AppIconName} className="w-4 h-4" />
                      <span className="text-[10.5px] font-bold">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* KomaNavi Map Meetup Pin Picker Modal (Vertical/horizontal swipe pans map; close via ✕ button only) */}
      {mapPickerOpen && (
        <ModalPortal>
          <div ref={mapPickerSheet.overlayRef} className={getExpandableSheetOverlayClass(mapPickerSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setMapPickerOpen(false)} className="absolute inset-0 bg-[#111111]/45 anim-fade" />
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
                    <h4 className="text-[14px] font-bold text-[#111111] flex items-center gap-1.5">
                      <AppIcon name="pin" className="w-4 h-4 shrink-0" />
                      <span>コマナビマップで待ち合わせ位置を指定</span>
                    </h4>
                    <p className="text-[10.5px] text-[#71717A]">半径1km圏内で上下左右スワイプ・拡大・ピン設定が可能です</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMapPickerOpen(false)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#111111] text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Nearby Place Search inside Campus Radius */}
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
                      className="flex-1 min-w-0 px-3 py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] focus:border-[#111111] text-[11.5px] text-[#111111] outline-none"
                    />
                    <button
                      type="button"
                      disabled={placeSearching}
                      onClick={() => void handleSearchMapPlaces()}
                      className="px-3.5 py-2 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
                    >
                      {placeSearching ? '検索中' : '検索'}
                    </button>
                  </div>
                  {placeSearchResults.length > 0 && (
                    <div
                      className={`${
                        mapPickerSheet.isFullscreen ? 'max-h-[38dvh]' : 'max-h-[115px]'
                      } overflow-y-auto no-scrollbar space-y-1 p-1 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]`}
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
                          className="w-full px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] flex items-center justify-between gap-2 text-left smooth-tap"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-[#111111] truncate inline-flex items-center gap-1">
                              <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                              <span className="truncate">{res.name}</span>
                            </div>
                            <div className="text-[9.5px] text-[#71717A] truncate">{res.subtitle}</div>
                          </div>
                          <span className="font-num text-[9.5px] font-semibold text-[#71717A] shrink-0">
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
                  className={`relative w-full rounded-2xl overflow-hidden border border-[#E4E4E7] ${
                    mapPickerSheet.isFullscreen ? 'flex-1 min-h-[320px]' : 'h-[240px]'
                  }`}
                >
                  <CampusMapAdapter
                    ref={meetupPickerMapRef}
                    center={defaultMapCenter}
                    totalRadiusMeters={1000}
                    campusEdgeRadiusMeters={1000}
                    radiusMeters={1000}
                    locationSharing={false}
                    pins={[]}
                    activePinId={null}
                    pickerPin={pickedPin}
                    freeZoom
                    initialZoom={16}
                    onMapClick={(lat, lng) => {
                      const dLatM = (lat - defaultMapCenter[0]) * 111320;
                      const dLngM =
                        (lng - defaultMapCenter[1]) * 111320 * Math.max(0.25, Math.cos((defaultMapCenter[0] * Math.PI) / 180));
                      const distM = Math.hypot(dLatM, dLngM);
                      if (distM > 1000) {
                        const ratio = 1000 / distM;
                        const clampedLat = defaultMapCenter[0] + (lat - defaultMapCenter[0]) * ratio;
                        const clampedLng = defaultMapCenter[1] + (lng - defaultMapCenter[1]) * ratio;
                        setPickedPin([clampedLat, clampedLng]);
                        props.onToast?.('待ち合わせ地点はキャンパス半径1km以内に収めています');
                      } else {
                        setPickedPin([lat, lng]);
                      }
                    }}
                  />
                  <div className="absolute right-2.5 bottom-2.5 z-[400] flex flex-col gap-1">
                    <button
                      type="button"
                      aria-label="マップを拡大"
                      onClick={() => meetupPickerMapRef.current?.zoomIn()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[#111111] font-bold text-[15px] shadow-md flex items-center justify-center"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label="マップを縮小"
                      onClick={() => meetupPickerMapRef.current?.zoomOut()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[#111111] font-bold text-[15px] shadow-md flex items-center justify-center"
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
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] focus:border-[#111111] text-[12px] text-[#111111] outline-none"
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
                    className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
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
            <div onClick={() => setViewingMeetupPin(null)} className="absolute inset-0 bg-[#111111]/45 anim-fade" />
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
                    <div className="text-[10px] font-bold text-[#71717A] flex items-center gap-1">
                      <AppIcon name="pin" className="w-3 h-3" />
                      <span>待ち合わせスポット（1km圏内）</span>
                    </div>
                    <h4 className="text-[14px] font-bold text-[#111111]">{viewingMeetupPin.label}</h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingMeetupPin(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#111111] text-[12px] shrink-0"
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
                  className={`relative w-full rounded-2xl overflow-hidden border border-[#E4E4E7] ${
                    meetupViewerSheet.isFullscreen ? 'flex-1 min-h-[320px]' : 'h-[268px]'
                  }`}
                >
                  <CampusMapAdapter
                    ref={meetupViewerMapRef}
                    center={[viewingMeetupPin.lat, viewingMeetupPin.lng]}
                    totalRadiusMeters={1000}
                    campusEdgeRadiusMeters={1000}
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
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[#111111] shadow-md flex items-center justify-center smooth-tap"
                    >
                      <AppIcon name="pin" className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="マップを拡大"
                      onClick={() => meetupViewerMapRef.current?.zoomIn()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[#111111] font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label="マップを縮小"
                      onClick={() => meetupViewerMapRef.current?.zoomOut()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[#111111] font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                    >
                      −
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 shrink-0 mt-auto">
                  <button
                    type="button"
                    onClick={() => setViewingMeetupPin(null)}
                    className="py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111] text-[12px] font-bold smooth-tap"
                  >
                    閉じる
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const { lat, lng, label } = viewingMeetupPin;
                      const isApple = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
                      const queryText = encodeURIComponent(label || `${lat},${lng}`);
                      const externalUrl = isApple
                        ? `https://maps.apple.com/?ll=${lat},${lng}&q=${queryText}`
                        : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
                      window.open(externalUrl, '_blank', 'noopener,noreferrer');
                    }}
                    className="py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
                  >
                    <AppIcon name="map" className="w-3.5 h-3.5" />
                    <span>地図アプリで開く</span>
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
          className="absolute inset-0 bg-[#111111]/35 transition-opacity duration-300"
        />
        <aside
          ref={drawerAsideRef}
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
            if ((wasDragging && (dx > 44 || fastFlick)) || (!wasDragging && dx > 44 && Math.abs(dx) > Math.abs(dy) * 1.2)) {
              setDrawerOpen(false);
              setDrawerInviteOpen(false);
              setRenameEditing(false);
              setDeleteConfirm(false);
            }
          }}
          onTouchCancel={() => {
            drawerSwipeRef.current.active = false;
            drawerSwipeRef.current.dragging = false;
            if (drawerAsideRef.current) {
              drawerAsideRef.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
              drawerAsideRef.current.style.transform = '';
            }
            if (drawerBackdropRef.current) {
              drawerBackdropRef.current.style.transition = '';
              drawerBackdropRef.current.style.opacity = '';
            }
          }}
          style={{
            transform: drawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)',
            transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform',
          }}
          className="relative z-10 w-[84%] max-w-[320px] h-full bg-[#FFFFFF] flex flex-col shadow-2xl"
        >
          <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
            <span className="text-[16px] font-bold text-[#111111] tracking-tight">トークメニュー</span>
            <button
              type="button"
              aria-label="メニューを閉じる"
              onClick={() => {
                setDrawerOpen(false);
                setDrawerInviteOpen(false);
                setRenameEditing(false);
                setDeleteConfirm(false);
              }}
              className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#52525B] flex items-center justify-center smooth-tap"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar px-5 py-2 space-y-5">
            {/* Setlog Warm Ivory Profile & Rename Block */}
            <div className="p-3.5 rounded-[20px] bg-[#FAF9F6] space-y-3">
              <div className="flex items-center gap-3 min-w-0">
                {props.partnerAvatar}
                <div className="min-w-0 flex-1">
                  <div className="text-[14.5px] font-bold text-[#111111] truncate">{props.partnerName}</div>
                  <div className="text-[11.5px] text-[#71717A] truncate">{props.partnerSub}</div>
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
                      className="flex-1 min-w-0 rounded-[12px] bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#111111] px-3 py-2 text-[12.5px] text-[#111111] outline-none"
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
                      className="px-3.5 py-2 rounded-[12px] bg-[#111111] text-[#FFFFFF] text-[12px] font-bold shrink-0 disabled:opacity-40"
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
                    className="w-full py-2.5 px-3.5 rounded-[14px] bg-[#FFFFFF] hover:bg-[#F4F4F5] text-[12.5px] font-semibold text-[#111111] flex items-center justify-between transition smooth-tap"
                  >
                    <span>トーク名を変更</span>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#A1A1AA]" />
                  </button>
                )
              )}
            </div>

            {/* Media / Files / Voice Archive */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#71717A]">共有メディア</span>
                <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-[11px] bg-[#F4F4F5]">
                  <button
                    type="button"
                    onClick={() => setDrawerMediaTab('media')}
                    className={`px-2.5 py-1 rounded-[9px] text-[11px] font-bold transition ${
                      drawerMediaTab === 'media'
                        ? 'bg-[#FFFFFF] text-[#111111] shadow-xs'
                        : 'text-[#71717A]'
                    }`}
                  >
                    写真 ({drawerMediaImages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerMediaTab('files')}
                    className={`px-2.5 py-1 rounded-[9px] text-[11px] font-bold transition ${
                      drawerMediaTab === 'files'
                        ? 'bg-[#FFFFFF] text-[#111111] shadow-xs'
                        : 'text-[#71717A]'
                    }`}
                  >
                    ファイル ({drawerFiles.length + drawerVoices.length + drawerLinks.length})
                  </button>
                </div>
              </div>

              {drawerMediaTab === 'media' ? (
                drawerMediaImages.length === 0 ? (
                  <div className="py-5 text-center text-[12px] text-[#71717A] bg-[#FAF9F6] rounded-[16px]">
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
                          className="aspect-square rounded-[12px] overflow-hidden bg-[#F4F4F5] relative smooth-tap"
                        >
                          {src && (src.startsWith('http') || src.startsWith('data:') || src.startsWith('blob:')) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={src} alt="共有メディア" className="w-full h-full object-cover" />
                          ) : m.scene ? (
                            <EditorialPhoto scene={m.scene} caption="" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[11px] font-semibold text-[#71717A]">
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
                    <div className="py-5 text-center text-[12px] text-[#71717A] bg-[#FAF9F6] rounded-[16px]">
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
                          className="w-full px-3.5 py-2.5 rounded-[14px] bg-[#FAF9F6] hover:bg-[#F4F4F5] flex items-center justify-between gap-2 text-left transition"
                        >
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-bold text-[#111111] truncate">
                              {f.fileName ?? f.text}
                            </div>
                            <div className="text-[10.5px] text-[#71717A]">
                              {f.fileSize ? formatFileSizeLabel(f.fileSize) : 'ファイル'} · {f.time}
                            </div>
                          </div>
                          <AppIcon name="chevronRight" className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                        </button>
                      ))}
                      {drawerVoices.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => void toggleVoicePlay(v)}
                          className="w-full px-3.5 py-2.5 rounded-[14px] bg-[#FAF9F6] hover:bg-[#F4F4F5] flex items-center justify-between gap-2 text-left transition"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] flex items-center justify-center shrink-0">
                              {playingVoiceId === v.id ? '■' : '▶'}
                            </span>
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-bold text-[#111111] truncate">
                                ボイスメッセージ ({v.voiceDurationSec ?? 3}秒)
                              </div>
                              <div className="text-[10.5px] text-[#71717A]">{v.time}</div>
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
                          className="block px-3.5 py-2.5 rounded-[14px] bg-[#FAF9F6] hover:bg-[#F4F4F5] transition"
                        >
                          <div className="text-[12px] font-semibold text-[#2563EB] truncate">{lnk.url}</div>
                          <div className="text-[10.5px] text-[#71717A]">{lnk.time}</div>
                        </a>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Clean Borderless Apple Settings List */}
            <div className="space-y-1">
              <div className="text-[12px] font-semibold text-[#71717A] pb-1">トーク設定</div>
              <div className="divide-y divide-[#F1F1F3]">
              {props.onToggleMute && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={!props.isMuted}
                  onClick={props.onToggleMute}
                  className="w-full py-3.5 text-[14px] font-semibold text-[#111111] flex items-center justify-between smooth-tap"
                >
                  <span>通知設定</span>
                  <span
                    className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${
                      !props.isMuted ? 'bg-[#10B981]' : 'bg-[#E4E4E7]'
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
                  className="w-full py-3.5 text-[14px] font-semibold text-[#111111] flex items-center justify-between smooth-tap"
                >
                  <span>ピン留め</span>
                  <span
                    className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${
                      props.isPinned ? 'bg-[#111111]' : 'bg-[#E4E4E7]'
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

              {props.inviteCandidates && props.inviteCandidates.length > 0 && props.onInviteFriends && (
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerInviteQuery('');
                      setDrawerInviteSelectedIds([]);
                      setDrawerInviteOpen((v) => !v);
                    }}
                    className="w-full py-3.5 text-[14px] font-semibold text-[#111111] flex items-center justify-between smooth-tap"
                  >
                    <span>友だちを招待</span>
                    <AppIcon name={drawerInviteOpen ? 'chevronDown' : 'chevronRight'} className="w-4 h-4 text-[#A1A1AA]" />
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
                      <div className="p-3 mb-2 rounded-[18px] bg-[#FAF9F6] space-y-2.5 anim-fade">
                        <input
                          type="text"
                          value={drawerInviteQuery}
                          onChange={(e) => setDrawerInviteQuery(e.target.value)}
                          placeholder="友だちを検索"
                          className="w-full rounded-[12px] bg-[#FFFFFF] px-3 py-2 text-[12.5px] text-[#111111] outline-none focus:ring-1.5 focus:ring-[#111111]"
                        />
                        <div className="max-h-44 overflow-y-auto divide-y divide-[#F1F1F3] rounded-[14px] bg-[#FFFFFF]">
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
                                className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#FAF9F6]"
                              >
                                <div className="min-w-0">
                                  <div className="text-[12.5px] font-bold text-[#111111] truncate">{cand.name}</div>
                                  <div className="text-[10.5px] text-[#71717A] truncate">{cand.sub}</div>
                                </div>
                                <span
                                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition ${
                                    checked
                                      ? 'bg-[#111111] text-[#FFFFFF]'
                                      : 'bg-[#F4F4F5] text-transparent'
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
                          className="w-full py-2.5 rounded-[12px] bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold disabled:bg-[#F4F4F5] disabled:text-[#A1A1AA]"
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
                  className="w-full py-3.5 text-[14px] font-semibold text-[#111111] flex items-center justify-between smooth-tap"
                >
                  <span>詳細プロフィール</span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#A1A1AA]" />
                </button>
              )}

              {props.onJumpToMap && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    props.onJumpToMap?.();
                  }}
                  className="w-full py-3.5 text-[14px] font-semibold text-[#111111] flex items-center justify-between smooth-tap"
                >
                  <span>キャンパスマップを見る</span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#A1A1AA]" />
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
                  className="text-[14px] font-semibold text-[#111111] flex-1 text-left flex items-center justify-between smooth-tap"
                >
                  <span>トーク背景を変更</span>
                  <span className="text-[12px] font-medium text-[#71717A] inline-flex items-center gap-1">
                    {wallpaperUrl ? '画像設定中' : 'パステルブルー'}
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#A1A1AA]" />
                  </span>
                </button>
                {wallpaperUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      saveChatWallpaper(userScope, props.threadId, null);
                      setWallpaperUrl(null);
                      props.onToast?.('パステルブルーのクレヨン背景に戻しました');
                    }}
                    className="px-2.5 py-1 rounded-full bg-[#F4F4F5] text-[11px] font-semibold text-[#52525B] shrink-0 smooth-tap"
                  >
                    戻す
                  </button>
                )}
              </div>
              </div>

              {props.members && props.members.length > 0 && (
                <div className="space-y-2.5 pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[#71717A]">
                      メンバー ({props.members.length})
                    </span>
                    {props.isRoomManager && (
                      <span className="px-2 py-0.5 rounded-full bg-[#111111]/[0.07] text-[#111111] text-[10px] font-bold">
                        管理者
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[#F1F1F3] rounded-[18px] bg-[#FAF9F6] overflow-hidden">
                    {props.members.map((mem) => {
                      const isSelf = Boolean(props.myMemberName && mem.name === props.myMemberName);
                      const managerCount = props.members!.filter((x) => x.role === 'manager').length;
                      const canToggleRole =
                        Boolean(props.isRoomManager) &&
                        !isSelf &&
                        (mem.role !== 'manager' || managerCount > 1);
                      const canKick =
                        Boolean(props.isRoomManager) &&
                        !isSelf &&
                        (mem.role !== 'manager' || managerCount > 1);
                      return (
                        <div key={mem.id} className="px-3.5 py-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[13px] font-bold text-[#111111] truncate">{mem.name}</span>
                                {mem.role === 'manager' && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#111111]/[0.07] text-[#111111] text-[9.5px] font-bold shrink-0">
                                    マネージャー
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#71717A] truncate">{mem.sub}</div>
                            </div>
                          </div>
                          {props.isRoomManager && (canToggleRole || canKick) && (
                            <div className="flex items-center justify-end gap-1.5 pt-0.5">
                              {canToggleRole && props.onToggleMemberManager && (
                                <button
                                  type="button"
                                  onClick={() => props.onToggleMemberManager?.(mem.id)}
                                  className="px-3 py-1 rounded-full bg-[#FFFFFF] ring-1 ring-black/[0.08] text-[10.5px] font-semibold text-[#111111] smooth-tap"
                                >
                                  {mem.role === 'manager' ? 'マネージャー解除' : 'マネージャー任命'}
                                </button>
                              )}
                              {canKick && props.onKickMember && (
                                <button
                                  type="button"
                                  onClick={() => props.onKickMember?.(mem.id)}
                                  className="px-3 py-1 rounded-full bg-[#FEF2F2] text-[10.5px] font-semibold text-[#DC2626] smooth-tap"
                                >
                                  退出させる
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {(props.onLeaveThread || props.onDeleteThread) && (
                <div className="pt-4">
                  {deleteConfirm ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirm(false)}
                        className="py-2.5 rounded-[14px] bg-[#F4F4F5] text-[#52525B] text-[12.5px] font-semibold"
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
                        className="py-2.5 rounded-[14px] bg-[#EF4444] text-[#FFFFFF] text-[12.5px] font-bold"
                      >
                        {props.isGroupRoom ? '退出する' : '削除を実行'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDeleteConfirm(true)}
                      className="w-full py-3 rounded-[14px] text-[#DC2626] hover:bg-[#FEF2F2] text-[13px] font-bold transition smooth-tap"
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
