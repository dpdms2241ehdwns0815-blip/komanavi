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
  consumeChatMediaViewRemote,
  formatFileSizeLabel,
  getChatMediaSignedUrl,
  inferChatMediaTypeFromFile,
  uploadChatMediaFile,
} from '@/lib/chatMediaService';
import { applyPrivacyCaptureProtection, triggerLightHaptic } from '@/lib/native';
import { hapticLight } from '@/lib/haptics';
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
  from: 'me' | 'them';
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
  onSendMessage: (msg: Omit<UnifiedChatMessage, 'id' | 'time'>) => void;
  onUpdateMessage?: (msgId: string, patch: Partial<UnifiedChatMessage>) => void;
  onApplyNoticeToTimetable?: (noticeText: string) => void;
  onToast?: (msg: string) => void;
}

const QUICK_REACTIONS: Array<{ key: string; icon: AppIconName; label: string }> = [
  { key: 'heart', icon: 'heart', label: 'いいね' },
  { key: 'thumbsUp', icon: 'thumbsUp', label: '最高' },
  { key: 'smile', icon: 'smile', label: '笑' },
  { key: 'pray', icon: 'pray', label: 'ありがとう' },
  { key: 'flame', icon: 'flame', label: '熱い' },
];
const QUICK_STAMPS: Array<{ icon: AppIconName; insertText: string; label: string }> = [
  { icon: 'thumbsUp', insertText: '了解！', label: '了解' },
  { icon: 'pray', insertText: 'ありがとう！', label: '感謝' },
  { icon: 'smile', insertText: 'いいね！', label: '笑顔' },
  { icon: 'coffee', insertText: 'カフェ行こう！', label: 'カフェ' },
  { icon: 'book', insertText: '勉強中！', label: '勉強' },
  { icon: 'sparkles', insertText: 'お疲れさま！', label: '労い' },
  { icon: 'flame', insertText: '応援してるよ！', label: '応援' },
];
const LEGACY_REACTION_ICON: Record<string, AppIconName> = {
  '❤️': 'heart',
  heart: 'heart',
  '👍': 'thumbsUp',
  thumbsUp: 'thumbsUp',
  '😂': 'smile',
  smile: 'smile',
  '🙏': 'pray',
  pray: 'pray',
  '🔥': 'flame',
  flame: 'flame',
};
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
  const [pendingViewMode, setPendingViewMode] = useState<ChatViewMode>('keep');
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
    viewMode: ChatViewMode;
    remainingAfterOpen: number;
    secLeft: number;
  } | null>(null);
  const [viewerPaused, setViewerPaused] = useState(false);
  const viewerSwipe = useSwipeToClose({ onClose: () => setViewer(null) });
  useOverlayLock(Boolean(viewer), () => setViewer(null));
  useOverlayLock(Boolean(pendingPhoto), () => setPendingPhoto(null));

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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

  useEffect(() => {
    applyPrivacyCaptureProtection(Boolean(viewer));
    if (!viewer || viewerPaused) return;
    if (viewer.viewMode === 'keep') return;
    if (viewer.secLeft <= 0) {
      setViewer(null);
      return;
    }
    const timer = setTimeout(() => {
      setViewer((prev) => (prev ? { ...prev, secLeft: prev.secLeft - 1 } : null));
    }, 1000);
    return () => {
      clearTimeout(timer);
      applyPrivacyCaptureProtection(false);
    };
  }, [viewer, viewerPaused]);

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

  const toggleReaction = (msgId: string, emoji: string) => {
    void triggerLightHaptic();
    const prevMine = myReactions[msgId];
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
        if (prevMine && nextRx[prevMine]) {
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
      toggleReaction(msg.id, 'heart');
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
    setPendingViewMode('keep');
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
    const maxViews = pendingViewMode === 'once' ? 1 : pendingViewMode === 'replay' ? 2 : null;
    props.onSendMessage({
      from: 'me',
      text: `[写真] ${pendingPhoto.file.name || '写真'}`,
      mediaType: 'image',
      mediaUrl: up.path && up.path.startsWith('r2chat:') ? up.previewUrl : up.previewUrl,
      fileName: pendingPhoto.file.name,
      fileSize: up.size,
      mimeType: up.mimeType || pendingPhoto.file.type || 'image/webp',
      viewMode: pendingViewMode,
      maxViews,
      viewCount: 0,
      replyToId: replyTarget?.id,
      replyPreview: replyTarget?.text,
    });
    setPhotoUploadError(null);
    setPendingPhoto(null);
    setReplyTarget(null);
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
    const maxViews = m.maxViews ?? (m.viewMode === 'once' ? 1 : m.viewMode === 'replay' ? 2 : null);
    const curCount = m.viewCount ?? 0;
    if (maxViews !== null && curCount >= maxViews) return;

    void triggerLightHaptic();
    const remote = await consumeChatMediaViewRemote(m.id);
    if (!remote.allowed) {
      setLocalMessages((prev) =>
        prev.map((item) => (item.id === m.id ? { ...item, viewCount: maxViews ?? curCount + 1 } : item))
      );
      props.onUpdateMessage?.(m.id, { viewCount: maxViews ?? curCount + 1 });
      return;
    }

    const nextCount = remote.viewCount ?? curCount + 1;
    setLocalMessages((prev) =>
      prev.map((item) => (item.id === m.id ? { ...item, viewCount: nextCount } : item))
    );
    props.onUpdateMessage?.(m.id, { viewCount: nextCount });

    const resolvedUrl = m.mediaUrl ? await getChatMediaSignedUrl(m.mediaUrl) : undefined;
    setViewerPaused(false);
    setViewer({
      msgId: m.id,
      url: resolvedUrl,
      scene: m.scene ?? 'vinyl_corner',
      viewMode: m.viewMode ?? 'once',
      remainingAfterOpen: maxViews !== null ? Math.max(0, maxViews - nextCount) : 99,
      secLeft: 10,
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

  const drawerMediaImages = React.useMemo(
    () =>
      localMessages.filter((m) => {
        if (m.mediaType !== 'image') return false;
        const maxViews = m.maxViews ?? (m.viewMode === 'once' ? 1 : m.viewMode === 'replay' ? 2 : null);
        const exhausted = maxViews !== null && (m.viewCount ?? 0) >= maxViews;
        return !exhausted;
      }),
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
          void hapticLight();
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
      className="relative w-full h-full bg-[#FFFFFF] flex flex-col overflow-hidden"
    >
      {/* Top Header with Clickable Profile + Search + Menu Drawer */}
      <header className="glass-bar px-3.5 py-2.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              onMarkReadRef.current?.(props.threadId);
              props.onBack();
            }}
            aria-label="戻る"
            className="p-1.5 rounded-full hover:bg-[#F4F4F5] shrink-0"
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
                  <span className="px-1.5 py-0.5 rounded-full bg-[#F4F4F5] text-[9px] font-semibold text-[#71717A] shrink-0">
                    通知OFF
                  </span>
                )}
              </div>
              <div className="text-[10px] text-[#71717A] truncate">{props.partnerSub}</div>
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
            className={`w-8 h-8 rounded-full border flex items-center justify-center smooth-tap ${
              chatSearchOpen
                ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#111111]'
            }`}
          >
            <AppIcon name="search" className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="トークメニュー"
            onClick={() => setDrawerOpen(true)}
            className="w-8 h-8 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] flex items-center justify-center smooth-tap"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="w-4 h-4">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </div>
      </header>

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

      {/* Message Thread */}
      <div
        ref={scrollContainerRef}
        onClick={() => setContextMenuMsgId(null)}
        className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-2.5 bg-[#FAFAFA]"
      >
        {visibleMessages.map((m) => {
          const isMe = m.from === 'me';
          const rxEntries = Object.entries(m.reactions ?? {}).filter(([, c]) => c > 0);
          const isHighlighted = highlightedMsgId === m.id;
          const maxViews = m.maxViews ?? (m.viewMode === 'once' ? 1 : m.viewMode === 'replay' ? 2 : null);
          const curViews = m.viewCount ?? 0;
          const exhausted = maxViews !== null && curViews >= maxViews;

          let mediaLabel = '写真';
          if (exhausted) mediaLabel = '開封済み';
          else if (m.viewMode === 'replay' && curViews === 1) mediaLabel = 'もう一度見る';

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
              {/* Long-Press Quick Reaction + Reply Menu */}
              {contextMenuMsgId === m.id && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`mb-1.5 px-2.5 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] shadow-md flex items-center gap-1.5 z-20 anim-pop ${
                    isMe ? 'self-end' : 'self-start'
                  }`}
                >
                  {QUICK_REACTIONS.map((rx) => {
                    const active = myReactions[m.id] === rx.key;
                    return (
                      <button
                        key={rx.key}
                        type="button"
                        aria-label={rx.label}
                        onClick={() => toggleReaction(m.id, rx.key)}
                        className={`p-1.5 hover:scale-110 transition-transform rounded-full text-[#111111] ${
                          active ? 'bg-[#111111]/10 ring-1 ring-[#111111]' : ''
                        }`}
                      >
                        <AppIcon name={rx.icon} className="w-3.5 h-3.5" />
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
                    className="text-[10.5px] font-bold text-[#111111] px-1.5 py-0.5 rounded-full bg-[#F4F4F5]"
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
                  m.viewMode === 'keep' && m.mediaUrl ? (
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openMediaBubble(m);
                        }}
                        className="rounded-2xl overflow-hidden border border-[#E4E4E7] block max-w-[230px] bg-[#FFFFFF]"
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
                        onClick={(e) => e.stopPropagation()}
                        className="inline-block text-[10px] font-semibold text-[#71717A] hover:text-[#111111] underline px-1"
                      >
                        画像を保存 ({formatFileSizeLabel(m.fileSize)})
                      </a>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={exhausted}
                      onClick={(e) => {
                        e.stopPropagation();
                        void openMediaBubble(m);
                      }}
                      className={`px-3.5 py-2.5 rounded-2xl border flex items-center gap-2.5 text-left smooth-tap ${
                        exhausted
                          ? 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A] cursor-default'
                          : 'bg-[#FFFFFF] border-[#111111] text-[#111111]'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center font-num text-[11px] font-bold shrink-0 ${
                          exhausted ? 'bg-[#E4E4E7]' : 'bg-[#111111] text-[#FFFFFF]'
                        }`}
                      >
                        {exhausted ? '✓' : m.viewMode === 'replay' ? '2' : '1'}
                      </span>
                      <div>
                        <div className="text-[12px] font-bold">{mediaLabel}</div>
                        <div className="font-num text-[10px] text-[#71717A]">
                          {exhausted
                            ? '閲覧終了'
                            : m.viewMode === 'replay'
                              ? `リプレイ可 · あと${(maxViews ?? 2) - curViews}回`
                              : 'タップで表示'}
                        </div>
                      </div>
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
                      if (!m.mediaUrl.startsWith('blob:') && !m.mediaUrl.startsWith('data:') && !m.mediaUrl.startsWith('http')) {
                        e.preventDefault();
                        const url = await getChatMediaSignedUrl(m.mediaUrl);
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }
                    }}
                    className={`px-3.5 py-2.5 rounded-2xl border flex items-center gap-2.5 text-left smooth-tap ${
                      isMe
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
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
                    className={`px-3 py-2 rounded-2xl border flex items-center gap-2.5 ${
                      isMe
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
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
                        className={`px-3.5 py-2.5 rounded-2xl border space-y-2 min-w-[200px] max-w-[240px] ${
                          isMe
                            ? 'rounded-br-sm bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'rounded-bl-sm bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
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
                      className={`px-3.5 py-2.5 rounded-2xl text-[12.5px] leading-relaxed whitespace-pre-wrap ${
                        isMe
                          ? 'rounded-br-sm bg-[#111111] text-[#FFFFFF]'
                          : 'rounded-bl-sm bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111]'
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
                      const active = myReactions[m.id] === em;
                      const iconName = LEGACY_REACTION_ICON[em] ?? 'heart';
                      return (
                        <button
                          key={em}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleReaction(m.id, em);
                          }}
                          className={`px-1.5 py-0.5 rounded-full border text-[10px] font-num shadow-sm inline-flex items-center gap-1 transition ${
                            active
                              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                              : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                          }`}
                        >
                          <AppIcon name={iconName} className="w-3 h-3" />
                          {count > 1 ? <span>{count}</span> : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                {isMe && localMessages[localMessages.length - 1]?.id === m.id && (
                  <span className="text-[9.5px] font-semibold text-[#71717A]">既読</span>
                )}
                <span className="font-num text-[9.5px] text-[#71717A]">{m.time}</span>
              </div>
            </div>
          );
        })}

        {partnerTyping && (
          <div className="flex items-start">
            <div className="px-3 py-1.5 rounded-2xl rounded-bl-sm bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] text-[#71717A]">
              入力中...
            </div>
          </div>
        )}
      </div>

      {/* First-Message Safety Warning Bar */}
      {safetyWarning && (
        <div className="px-4 py-2.5 bg-[#FFFBEB] border-t border-[#FDE68A] flex items-center justify-between gap-2 shrink-0">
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
        <div className="px-4 py-2 bg-[#FAFAFA] border-t border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 border-l-2 border-[#111111] pl-2">
            <div className="text-[10px] font-bold text-[#111111]">返信先</div>
            <div className="text-[11px] text-[#71717A] truncate">
              {getReplyPreviewText(replyTarget) || 'メッセージ'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="w-6 h-6 rounded-full bg-[#E4E4E7] text-[#111111] text-[11px] shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Karrot-Style Campus Meetup Spot Drawer (5 Presets + Free Text + KomaNavi Map Pin) */}
      {spotDrawerOpen && (
        <div className="px-3 py-2.5 bg-[#FAFAFA] border-t border-[#E4E4E7] space-y-2 shrink-0 anim-fade">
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
                className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[10.5px] font-bold text-[#111111] smooth-tap"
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
              className="flex-1 min-w-0 px-3 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] text-[11px] text-[#111111] outline-none"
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

      {/* Quick Illustrated Stamp Picker */}
      {emojiOpen && (
        <div className="px-3.5 py-2 bg-[#FFFFFF] border-t border-[#E4E4E7] flex items-center justify-between gap-1 overflow-x-auto no-scrollbar shrink-0">
          {QUICK_STAMPS.map((st) => (
            <button
              key={st.label}
              type="button"
              onClick={() => setText((prev) => `${prev}${prev ? ' ' : ''}${st.insertText}`)}
              className="px-2 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[10px] font-bold text-[#111111] inline-flex items-center gap-1 shrink-0 smooth-tap"
            >
              <AppIcon name={st.icon} className="w-3 h-3" />
              <span>{st.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Instagram + Telegram Hybrid Pill Input Bar */}
      <div className="px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-2.5 border-t border-[#E4E4E7] bg-[#FFFFFF] shrink-0">
        <input ref={photoInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} className="hidden" onChange={handlePickPhoto} />
        <input ref={fileInputRef} type="file" accept={CHAT_ATTACHMENT_ACCEPT} className="hidden" onChange={handlePickFile} />

        {recording ? (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-full bg-[#F4F4F5] border border-[#E4E4E7]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#111111] animate-pulse" />
              <span className="font-num text-[12px] font-bold text-[#111111]">録音中 {recordSec}s</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void stopVoiceRecording(false)}
                className="px-3 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] font-semibold text-[#71717A]"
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
          <div className="flex items-end gap-1.5 px-2 py-1.5 rounded-[26px] bg-[#F4F4F5] border border-[#E4E4E7]">
            <button
              type="button"
              disabled={uploading}
              onClick={() => photoInputRef.current?.click()}
              aria-label="写真・カメラ"
              className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] flex items-center justify-center shrink-0 smooth-tap"
            >
              <svg className="w-[17px] h-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              aria-label="ファイル添付"
              className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] flex items-center justify-center shrink-0 smooth-tap"
            >
              <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
            </button>
            <button
              type="button"
              data-tutorial-target="tutorial-meetup-pin-btn"
              onClick={() => setSpotDrawerOpen((v) => !v)}
              aria-label="学内待ち合わせスポット"
              className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 smooth-tap ${
                spotDrawerOpen ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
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
                className="w-full bg-transparent px-2 py-1.5 text-[12.5px] text-[#111111] placeholder:text-[#71717A] focus:outline-none resize-none max-h-[110px]"
              />
              <button
                type="button"
                onClick={() => setEmojiOpen((v) => !v)}
                aria-label="絵文字"
                className={`p-1.5 shrink-0 transition-colors ${emojiOpen ? 'text-[#111111]' : 'text-[#71717A] hover:text-[#111111]'}`}
              >
                <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                  <line x1="9" y1="9" x2="9.01" y2="9" />
                  <line x1="15" y1="9" x2="15.01" y2="9" />
                </svg>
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
                className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] flex items-center justify-center shrink-0 transition-[transform,opacity] smooth-tap"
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

      {/* Pre-Send Photo Mode Selector (Pure White Theme Matching Messages UI) */}
      {pendingPhoto && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] text-[#111111] flex flex-col justify-between p-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#E4E4E7]">
              <button
                type="button"
                onClick={() => setPendingPhoto(null)}
                className="w-8 h-8 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[13px] font-bold flex items-center justify-center smooth-tap"
              >
                ✕
              </button>
              <span className="text-[13px] font-bold text-[#111111]">送信設定を選択</span>
              <div className="w-8" />
            </div>
            <div className="flex-1 my-3 rounded-3xl overflow-hidden flex items-center justify-center bg-[#F4F4F5] border border-[#E4E4E7] p-2">
              <Image
                src={pendingPhoto.previewUrl}
                alt="送信写真"
                width={960}
                height={960}
                unoptimized
                className="w-auto h-auto max-h-full max-w-full object-contain rounded-2xl"
              />
            </div>
            <div className="space-y-2.5">
              {/* 2-Tier WebP Quality Selector (Standard vs HD — Light Card / Black Active) */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7]">
                {(
                  [
                    { id: 'standard' as const, label: '標準画質 (軽量)', sub: '最大200KB · WebP最適化' },
                    { id: 'hd' as const, label: '高画質 (ノート/板書)', sub: '最大500KB · 文字くっきり' },
                  ] as const
                ).map((q) => {
                  const selected = pendingQualityMode === q.id;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setPendingQualityMode(q.id)}
                      className={`py-2 px-2.5 rounded-xl text-left transition ${
                        selected
                          ? 'bg-[#111111] text-[#FFFFFF] shadow-sm'
                          : 'bg-transparent text-[#3F3F46] hover:bg-[#FFFFFF]/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10.5px] font-bold leading-tight">{q.label}</span>
                        {selected && (
                          <span className="text-[9.5px] font-bold text-[#10B981] shrink-0">✓</span>
                        )}
                      </div>
                      <div
                        className={`text-[9px] mt-0.5 ${
                          selected ? 'text-[#D4D4D8]' : 'text-[#71717A]'
                        }`}
                      >
                        {q.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'once' as const, label: '1回のみ表示' },
                  { id: 'replay' as const, label: 'リプレイを許可' },
                  { id: 'keep' as const, label: 'チャットに残す' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPendingViewMode(opt.id)}
                    className={`py-2 px-2 rounded-2xl text-[10.5px] font-bold border transition ${
                      pendingViewMode === opt.id
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B] hover:border-[#111111]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {photoUploadError && (
                <div className="px-3 py-2 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[10.5px] text-[#B91C1C] flex items-center justify-between gap-2">
                  <span className="truncate">{photoUploadError}</span>
                  <button
                    type="button"
                    onClick={() => void handleSendPendingPhoto()}
                    className="shrink-0 px-2.5 py-1 rounded-xl bg-[#111111] text-[#FFFFFF] font-bold text-[10px]"
                  >
                    再試行
                  </button>
                </div>
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleSendPendingPhoto()}
                className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap disabled:opacity-60"
              >
                {uploading ? '最適化・送信中...' : '送信する'}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Pure White Minimalist Insta Viewer */}
      {viewer && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center">
            <div
              ref={viewerSwipe.sheetRef}
              {...viewerSwipe.sheetHandlers}
              onPointerDown={() => setViewerPaused(true)}
              onPointerUp={() => setViewerPaused(false)}
              onPointerLeave={() => setViewerPaused(false)}
              onPointerCancel={() => setViewerPaused(false)}
              className="relative w-full h-full bg-[#09090B] text-[#FFFFFF] flex flex-col justify-between p-4 select-none"
            >
              <div className="space-y-2 pt-1">
                {viewer.viewMode !== 'keep' && (
                  <div className="w-full h-[2px] rounded-full overflow-hidden" style={{ backgroundColor: 'rgba(255,255,255,0.28)' }}>
                    <div
                      className="h-full w-full origin-left bg-[#FFFFFF] transition-transform duration-1000 ease-linear"
                      style={{ transform: `scaleX(${Math.max(0, Math.min(1, (viewer.secLeft * 10) / 100))})` }}
                    />
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="font-num text-[11px] font-semibold text-[#FFFFFF]/85">
                    {viewer.viewMode === 'once'
                      ? '1回表示 · スクショ通知対象'
                      : viewer.viewMode === 'replay'
                        ? `リプレイ可 · あと${viewer.remainingAfterOpen}回 · スクショ通知対象`
                        : '写真'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewer(null)}
                    className="w-8 h-8 rounded-full bg-[#FFFFFF]/15 text-[#FFFFFF] text-[13px] font-bold flex items-center justify-center"
                  >
                    ✕
                  </button>
                </div>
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

      {/* KomaNavi Map Meetup Pin Picker Modal (Vertical/horizontal swipe pans map; close via ✕ button only) */}
      {mapPickerOpen && (
        <ModalPortal>
          <div ref={mapPickerSheet.overlayRef} className={getExpandableSheetOverlayClass(mapPickerSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setMapPickerOpen(false)} className="absolute inset-0 bg-[#111111]/45 anim-fade" />
            <div
              ref={mapPickerSheet.sheetRef}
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
              <div ref={mapPickerSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-2.5">
                <div className="space-y-1.5">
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
                  data-no-chapter-swipe="strict"
                  style={{ touchAction: 'none' }}
                  className="relative w-full h-[240px] rounded-2xl overflow-hidden border border-[#E4E4E7]"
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
                <div className="space-y-2">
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

      {/* Meetup Pin Viewer Modal (KomaNavi Map — vertical swipe pans map, does not close modal) */}
      {viewingMeetupPin && (
        <ModalPortal>
          <div ref={meetupViewerSheet.overlayRef} className={getExpandableSheetOverlayClass(meetupViewerSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setViewingMeetupPin(null)} className="absolute inset-0 bg-[#111111]/45 anim-fade" />
            <div
              ref={meetupViewerSheet.sheetRef}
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
              <div ref={meetupViewerSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-3">
                <div
                  data-no-chapter-swipe="strict"
                  className="relative w-full h-[268px] rounded-2xl overflow-hidden border border-[#E4E4E7]"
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
                <div className="grid grid-cols-2 gap-2">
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
          className="relative z-10 w-[84%] max-w-[320px] h-full bg-[#FFFFFF] flex flex-col shadow-2xl border-l border-[#E4E4E7]"
        >
          <div className="px-4 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
            <span className="text-[14px] font-bold text-[#111111]">トーク設定・メニュー</span>
            <button
              type="button"
              aria-label="メニューを閉じる"
              onClick={() => {
                setDrawerOpen(false);
                setDrawerInviteOpen(false);
                setRenameEditing(false);
                setDeleteConfirm(false);
              }}
              className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#52525B] flex items-center justify-center smooth-tap"
            >
              <AppIcon name="close" className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-5">
            {/* Room Info & Group / Chat Name Editor */}
            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                {props.partnerAvatar}
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold text-[#111111] truncate">{props.partnerName}</div>
                  <div className="text-[10.5px] text-[#71717A] truncate">{props.partnerSub}</div>
                </div>
              </div>

              {props.canRename && props.onRenameThread && (
                renameEditing ? (
                  <div className="flex items-center gap-1.5 pt-1 border-t border-[#E4E4E7]">
                    <input
                      type="text"
                      maxLength={40}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      placeholder="トーク・グループ名を入力"
                      className="flex-1 min-w-0 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] px-2.5 py-1.5 text-[11.5px] outline-none"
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
                      className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 disabled:opacity-40"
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
                    className="w-full py-2 px-3 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[11.5px] font-bold text-[#111111] flex items-center justify-between smooth-tap"
                  >
                    <span>トーク名・グループ名を変更</span>
                    <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[#71717A]" />
                  </button>
                )
              )}
            </div>

            {/* Media / Files / Voice Archive */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#71717A]">メディア・ファイル</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setDrawerMediaTab('media')}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition ${
                      drawerMediaTab === 'media'
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                    }`}
                  >
                    写真 ({drawerMediaImages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerMediaTab('files')}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition ${
                      drawerMediaTab === 'files'
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                    }`}
                  >
                    ファイル・音声 ({drawerFiles.length + drawerVoices.length + drawerLinks.length})
                  </button>
                </div>
              </div>

              {drawerMediaTab === 'media' ? (
                drawerMediaImages.length === 0 ? (
                  <div className="py-5 text-center text-[11px] text-[#71717A] bg-[#FAFAFA] rounded-2xl border border-[#E4E4E7]">
                    共有された写真・画像はまだありません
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
                          className="aspect-square rounded-xl overflow-hidden bg-[#F4F4F5] border border-[#E4E4E7] relative smooth-tap"
                        >
                          {src && (src.startsWith('http') || src.startsWith('data:') || src.startsWith('blob:')) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={src} alt="共有メディア" className="w-full h-full object-cover" />
                          ) : m.scene ? (
                            <EditorialPhoto scene={m.scene} caption="" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] font-bold text-[#71717A]">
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
                    <div className="py-5 text-center text-[11px] text-[#71717A] bg-[#FAFAFA] rounded-2xl border border-[#E4E4E7]">
                      ファイル・音声・リンクはまだありません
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
                          className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] flex items-center justify-between gap-2 text-left"
                        >
                          <div className="min-w-0">
                            <div className="text-[11.5px] font-bold text-[#111111] truncate">
                              {f.fileName ?? f.text}
                            </div>
                            <div className="text-[9.5px] text-[#71717A]">
                              {f.fileSize ? formatFileSizeLabel(f.fileSize) : 'ファイル'} · {f.time}
                            </div>
                          </div>
                          <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                        </button>
                      ))}
                      {drawerVoices.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => void toggleVoicePlay(v)}
                          className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] flex items-center justify-between gap-2 text-left"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] flex items-center justify-center shrink-0">
                              {playingVoiceId === v.id ? '■' : '▶'}
                            </span>
                            <div className="min-w-0">
                              <div className="text-[11.5px] font-bold text-[#111111] truncate">
                                ボイスメッセージ ({v.voiceDurationSec ?? 3}秒)
                              </div>
                              <div className="text-[9.5px] text-[#71717A]">{v.time}</div>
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
                          className="block px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111]"
                        >
                          <div className="text-[11px] font-semibold text-[#2563EB] truncate">{lnk.url}</div>
                          <div className="text-[9.5px] text-[#71717A]">{lnk.time}</div>
                        </a>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Room Settings & Quick Actions */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-[#71717A]">トーク設定</div>

              {props.onToggleMute && (
                <button
                  type="button"
                  onClick={props.onToggleMute}
                  className="w-full py-2.5 px-3.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] flex items-center justify-between smooth-tap"
                >
                  <span>通知設定</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                      props.isMuted
                        ? 'bg-[#E4E4E7] text-[#52525B]'
                        : 'bg-[#111111] text-[#FFFFFF]'
                    }`}
                  >
                    {props.isMuted ? 'ミュート中' : '通知 ON'}
                  </span>
                </button>
              )}

              {props.onTogglePin && (
                <button
                  type="button"
                  onClick={props.onTogglePin}
                  className="w-full py-2.5 px-3.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] flex items-center justify-between smooth-tap"
                >
                  <span>トーク上部にピン留め</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                      props.isPinned
                        ? 'bg-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {props.isPinned ? 'ピン留め中' : 'OFF'}
                  </span>
                </button>
              )}

              {props.inviteCandidates && props.inviteCandidates.length > 0 && props.onInviteFriends && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerInviteQuery('');
                      setDrawerInviteSelectedIds([]);
                      setDrawerInviteOpen((v) => !v);
                    }}
                    className="w-full py-2.5 px-3.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] flex items-center justify-between smooth-tap"
                  >
                    <span>＋ 友だちを招待</span>
                    <AppIcon name={drawerInviteOpen ? 'chevronDown' : 'chevronRight'} className="w-4 h-4 text-[#71717A]" />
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
                      <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2 anim-fade">
                        <input
                          type="text"
                          value={drawerInviteQuery}
                          onChange={(e) => setDrawerInviteQuery(e.target.value)}
                          placeholder="友だちを検索..."
                          className="w-full rounded-full bg-[#FFFFFF] border border-[#E4E4E7] px-3 py-1.5 text-[11.5px] outline-none focus:border-[#111111]"
                        />
                        <div className="max-h-44 overflow-y-auto divide-y divide-[#EFEFEF] rounded-xl border border-[#E4E4E7] bg-[#FFFFFF]">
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
                                className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#FAFAFA]"
                              >
                                <div className="min-w-0">
                                  <div className="text-[11.5px] font-bold text-[#111111] truncate">{cand.name}</div>
                                  <div className="text-[9.5px] text-[#71717A] truncate">{cand.sub}</div>
                                </div>
                                <span
                                  className={`w-4 h-4 rounded-full border flex items-center justify-center text-[10px] font-bold shrink-0 ${
                                    checked
                                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                      : 'bg-[#FFFFFF] border-[#D4D4D8] text-transparent'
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
                          className="w-full py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold disabled:opacity-40"
                        >
                          {picked.length > 0 ? `${picked.length}名を招待` : '招待する相手を選択'}
                        </button>
                      </div>
                    );
                  })()}
                </>
              )}

              {props.onOpenPartnerProfile && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    props.onOpenPartnerProfile?.();
                  }}
                  className="w-full py-2.5 px-3.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] flex items-center justify-between smooth-tap"
                >
                  <span>相手の詳細プロフィール</span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#71717A]" />
                </button>
              )}

              {props.onJumpToMap && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    props.onJumpToMap?.();
                  }}
                  className="w-full py-2.5 px-3.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] flex items-center justify-between smooth-tap"
                >
                  <span>キャンパスマップを見る</span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#71717A]" />
                </button>
              )}

              {props.onDeleteThread && (
                <div className="pt-2">
                  {deleteConfirm ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirm(false)}
                        className="py-2 rounded-xl bg-[#F4F4F5] text-[#52525B] text-[11.5px] font-bold"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteConfirm(false);
                          setDrawerOpen(false);
                          props.onDeleteThread?.();
                        }}
                        className="py-2 rounded-xl bg-[#EF4444] text-[#FFFFFF] text-[11.5px] font-bold"
                      >
                        削除を実行
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDeleteConfirm(true)}
                      className="w-full py-2.5 px-3.5 rounded-xl bg-[#FFFFFF] border border-[#FCA5A5] text-[#DC2626] text-[12px] font-bold smooth-tap"
                    >
                      このトークを削除・退出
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
