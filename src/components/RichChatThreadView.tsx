'use client';

import React, { useEffect, useRef, useState } from 'react';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { CampusMapAdapter } from '@/components/map/CampusMapAdapter';
import { ModalPortal } from '@/components/ModalPortal';
import {
  consumeChatMediaViewRemote,
  formatFileSizeLabel,
  getChatMediaSignedUrl,
  uploadChatMediaFile,
} from '@/lib/chatMediaService';
import { applyPrivacyCaptureProtection, compressImageFile, triggerLightHaptic } from '@/lib/native';
import { searchCampusNearbyPlaces, type CampusPlaceResult } from '@/lib/campusPlaceSearch';
import { buildMeetupText, MEETUP_PRESET_SPOTS, parseMeetupText } from '@/lib/meetupMessage';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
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
  voiceDurationSec?: number;
  viewMode?: ChatViewMode;
  maxViews?: number | null;
  viewCount?: number;
  replyToId?: string;
  replyPreview?: string;
  reactions?: Record<string, number>;
  myReaction?: string;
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
  onOpenPartnerProfile?: () => void;
  onSendMessage: (msg: Omit<UnifiedChatMessage, 'id' | 'time'>) => void;
  onUpdateMessage?: (msgId: string, patch: Partial<UnifiedChatMessage>) => void;
  onToast?: (msg: string) => void;
}

const QUICK_REACTIONS = ['❤️', '👍', '😂', '🙏', '🔥'] as const;
const QUICK_EMOJIS = ['😊', '😂', '❤️', '👍', '🙏', '🔥', '✨', '📚', '☕'] as const;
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

  // Photo pre-send preview
  const [pendingPhoto, setPendingPhoto] = useState<{ file: File; previewUrl: string } | null>(null);
  const [pendingViewMode, setPendingViewMode] = useState<ChatViewMode>('once');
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
  const defaultMapCenter: [number, number] = props.mapCenter ?? [35.0324, 135.7243];
  const [pickedPin, setPickedPin] = useState<[number, number]>(defaultMapCenter);
  const [pickedPinLabel, setPickedPinLabel] = useState('');
  const [placeSearchQuery, setPlaceSearchQuery] = useState('');
  const [placeSearchResults, setPlaceSearchResults] = useState<CampusPlaceResult[]>([]);
  const [placeSearching, setPlaceSearching] = useState(false);
  const [viewingMeetupPin, setViewingMeetupPin] = useState<{ label: string; lat: number; lng: number } | null>(null);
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
  const typingChannelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);
  useOverlayLock(mapPickerOpen, () => setMapPickerOpen(false));
  useOverlayLock(Boolean(viewingMeetupPin), () => setViewingMeetupPin(null));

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
      toggleReaction(msg.id, '❤️');
      lastTapRef.current = null;
      return;
    }
    lastTapRef.current = { id: msg.id, at: now };
  };

  const handleSendText = (forceSend = false) => {
    const clean = text.trim();
    if (!clean) return;
    const isUnsafeOrExternal = /(line\s*id|ライン|カカオ|insta|@[\w.]{2,}|0[789]0[-\s]?\d{4}|t\.me\/|discord\.gg)/i.test(clean);
    const isEarlyChat = localMessages.filter((m) => m.from === 'me').length < 2;
    if (!forceSend && isUnsafeOrExternal && isEarlyChat) {
      setSafetyWarning('安全ガイド：初回メッセージでの外部SNS・連絡先交換にはご注意ください。そのまま送信しますか？');
      return;
    }
    setSafetyWarning(null);
    broadcastTyping(false);
    props.onSendMessage({
      from: 'me',
      text: clean,
      mediaType: 'text',
      replyToId: replyTarget?.id,
      replyPreview: replyTarget?.text || (replyTarget?.fileName ? `📎 ${replyTarget.fileName}` : 'メディア'),
    });
    setText('');
    setEmojiOpen(false);
    setReplyTarget(null);
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;
    if (rawFile.size > 12 * 1024 * 1024) {
      props.onToast?.('画像は12MB以下を選択してください');
      return;
    }
    const compressed = await compressImageFile(rawFile, 1280, 0.82);
    setPendingViewMode('once');
    setPendingPhoto({ file: compressed, previewUrl: URL.createObjectURL(compressed) });
  };

  const handleSendPendingPhoto = async () => {
    if (!pendingPhoto) return;
    setUploading(true);
    const up = await uploadChatMediaFile({
      threadId: props.threadId,
      userId: props.userId,
      file: pendingPhoto.file,
      fileName: pendingPhoto.file.name,
      mimeType: pendingPhoto.file.type || 'image/jpeg',
    });
    setUploading(false);
    if (!up.ok) {
      props.onToast?.(up.error ?? 'アップロードに失敗しました');
      return;
    }
    const maxViews = pendingViewMode === 'once' ? 1 : pendingViewMode === 'replay' ? 2 : null;
    props.onSendMessage({
      from: 'me',
      text: pendingViewMode === 'keep' ? '写真' : '写真',
      mediaType: 'image',
      mediaUrl: up.path || up.previewUrl,
      viewMode: pendingViewMode,
      maxViews,
      viewCount: 0,
      replyToId: replyTarget?.id,
      replyPreview: replyTarget?.text,
    });
    setPendingPhoto(null);
    setReplyTarget(null);
  };

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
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
      props.onToast?.(up.error ?? 'ファイルサイズは10MB以下にしてください');
      return;
    }
    props.onSendMessage({
      from: 'me',
      text: `📎 ${file.name}`,
      mediaType: 'file',
      mediaUrl: up.path || up.previewUrl,
      fileName: file.name,
      fileSize: up.size,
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
      if (up.ok) mediaUrl = up.path || up.previewUrl;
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

  return (
    <div className="relative w-full h-full bg-[#FFFFFF] flex flex-col overflow-hidden">
      {/* Top Header with Clickable Profile */}
      <header className="glass-bar px-3.5 py-2.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={props.onBack}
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
              <div className="text-[13.5px] font-bold text-[#111111] truncate">{props.partnerName}</div>
              <div className="text-[10px] text-[#71717A] truncate">{props.partnerSub}</div>
            </div>
          </button>
        </div>
        {props.headerRight}
      </header>

      {props.subBanner}

      {/* Message Thread */}
      <div
        ref={scrollContainerRef}
        onClick={() => setContextMenuMsgId(null)}
        className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-2.5 bg-[#FAFAFA]"
      >
        {localMessages.map((m) => {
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
                  {QUICK_REACTIONS.map((em) => {
                    const active = myReactions[m.id] === em;
                    return (
                      <button
                        key={em}
                        type="button"
                        onClick={() => toggleReaction(m.id, em)}
                        className={`text-[15px] hover:scale-125 transition-transform px-1 rounded-full ${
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
                {m.replyPreview && (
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
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openMediaBubble(m);
                      }}
                      className="rounded-2xl overflow-hidden border border-[#E4E4E7] block max-w-[220px]"
                    >
                      <img src={m.mediaUrl} alt="送信画像" className="w-full max-h-[220px] object-cover" />
                    </button>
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
                ) : m.mediaType === 'file' ? (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (!m.mediaUrl) return;
                      const url = await getChatMediaSignedUrl(m.mediaUrl);
                      window.open(url, '_blank', 'noopener,noreferrer');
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
                        {formatFileSizeLabel(m.fileSize)} · ダウンロード
                      </div>
                    </div>
                  </button>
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
                      {playingVoiceId === m.id ? '❚❚' : '▶'}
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
                          <span className="text-[12px] leading-none">📍</span>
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
                            <span>🗺️</span>
                            <span>コマナビマップで確認</span>
                          </button>
                        )}
                        {!isMe && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {['了解！そこへ向かいます 👍', '少し時間・場所を調整したいです'].map((replyText) => (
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
                  return (
                    <div
                      className={`px-3.5 py-2.5 rounded-2xl text-[12.5px] leading-relaxed whitespace-pre-wrap ${
                        isMe
                          ? 'rounded-br-sm bg-[#111111] text-[#FFFFFF]'
                          : 'rounded-bl-sm bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111]'
                      }`}
                    >
                      {m.text}
                    </div>
                  );
                })()}

                {rxEntries.length > 0 && (
                  <div className={`flex flex-wrap gap-1 mt-1 ${isMe ? 'justify-end' : 'justify-start'}`}>
                    {rxEntries.map(([em, count]) => {
                      const active = myReactions[m.id] === em;
                      return (
                        <button
                          key={em}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleReaction(m.id, em);
                          }}
                          className={`px-1.5 py-0.5 rounded-full border text-[10px] font-num shadow-sm transition ${
                            active
                              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                              : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                          }`}
                        >
                          {em} {count > 1 ? count : ''}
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
              {replyTarget.text || replyTarget.fileName || 'メディア'}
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
            <span className="text-[10.5px] font-bold text-[#111111]">📍 待ち合わせ場所を提案</span>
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
              title="コマナビマップで正確なピンを指定"
              onClick={() => {
                setPickedPin(defaultMapCenter);
                setPickedPinLabel(customSpotDraft.trim());
                setMapPickerOpen(true);
              }}
              className="px-2.5 py-1.5 rounded-full bg-[#FFFFFF] border border-[#111111] text-[#111111] text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 smooth-tap"
            >
              <span>🗺️</span>
              <span>地図</span>
            </button>
          </div>
        </div>
      )}

      {/* Emoji Quick Picker */}
      {emojiOpen && (
        <div className="px-4 py-2 bg-[#FFFFFF] border-t border-[#E4E4E7] flex items-center justify-between gap-1 shrink-0">
          {QUICK_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setText((prev) => prev + em)}
              className="text-[18px] p-1 hover:scale-110 transition-transform"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {/* Instagram + Telegram Hybrid Pill Input Bar */}
      <div className="px-3 py-2.5 border-t border-[#E4E4E7] bg-[#FFFFFF] shrink-0">
        <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={handlePickPhoto} />
        <input ref={fileInputRef} type="file" className="hidden" onChange={handlePickFile} />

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
                className="w-8 h-8 rounded-full bg-[#111111] text-[#FFFFFF] flex items-center justify-center shrink-0 transition-all smooth-tap"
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
                className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] flex items-center justify-center shrink-0 transition-all smooth-tap"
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

      {/* Pre-Send Photo Mode Selector (3 Modes) */}
      {pendingPhoto && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#09090B] text-[#FFFFFF] flex flex-col justify-between p-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setPendingPhoto(null)}
                className="w-8 h-8 rounded-full bg-[#FFFFFF]/15 text-[#FFFFFF] text-[13px] font-bold"
              >
                ✕
              </button>
              <span className="text-[12px] font-bold">送信設定を選択</span>
              <div className="w-8" />
            </div>
            <div className="flex-1 my-3 rounded-3xl overflow-hidden flex items-center justify-center bg-[#18181B]">
              <img src={pendingPhoto.previewUrl} alt="プレビュー" className="max-h-full max-w-full object-contain" />
            </div>
            <div className="space-y-2.5">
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
                        ? 'bg-[#FFFFFF] border-[#FFFFFF] text-[#111111]'
                        : 'bg-[#18181B] border-[#3F3F46] text-[#E4E4E7]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleSendPendingPhoto()}
                className="w-full py-3 rounded-2xl bg-[#FFFFFF] text-[#111111] text-[13px] font-bold smooth-tap"
              >
                {uploading ? '送信中...' : '送信する'}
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
              className="relative w-full h-full bg-[#09090B] text-[#FFFFFF] flex flex-col justify-between p-4 select-none will-change-transform"
            >
              <div className="space-y-2 pt-1">
                {viewer.viewMode !== 'keep' && (
                  <div className="w-full h-[2px] rounded-full overflow-hidden" style={{ backgroundColor: 'rgba(255,255,255,0.28)' }}>
                    <div
                      className="h-full bg-[#FFFFFF] transition-all duration-1000 ease-linear"
                      style={{ width: `${Math.max(0, Math.min(100, viewer.secLeft * 10))}%` }}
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
                  <img src={viewer.url} alt="表示画像" className="max-h-full max-w-full object-contain" />
                ) : (
                  <EditorialPhoto scene={viewer.scene ?? 'vinyl_corner'} caption="" />
                )}
              </div>
              <div className="pb-1" />
            </div>
          </div>
        </ModalPortal>
      )}

      {/* KomaNavi Map Pin Picker Modal (Search Nearby Places + Direct Map Tap) */}
      {mapPickerOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div onClick={() => setMapPickerOpen(false)} className="absolute inset-0 bg-[#111111]/45 backdrop-blur-[2px]" />
            <div className="relative w-full max-w-[430px] max-h-[90dvh] overflow-y-auto no-scrollbar bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#E4E4E7] p-4 space-y-2.5 shadow-2xl anim-up">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-[14px] font-bold text-[#111111]">📍 コマナビマップで待ち合わせ位置を指定</h4>
                  <p className="text-[10.5px] text-[#71717A]">周辺スポット検索または地図タップでピンを指定</p>
                </div>
                <button
                  type="button"
                  onClick={() => setMapPickerOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#111111] text-[12px] shrink-0"
                >
                  ✕
                </button>
              </div>

              {/* Nearby Place Search inside Campus Radius */}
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
                  <div className="max-h-[115px] overflow-y-auto no-scrollbar space-y-1 p-1 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
                    {placeSearchResults.map((res) => (
                      <button
                        key={res.id}
                        type="button"
                        onClick={() => {
                          setPickedPin([res.lat, res.lng]);
                          setPickedPinLabel(res.name.slice(0, 40));
                        }}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] flex items-center justify-between gap-2 text-left smooth-tap"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-[#111111] truncate">📍 {res.name}</div>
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

              <div className="w-full h-[230px] rounded-2xl overflow-hidden border border-[#E4E4E7]">
                <CampusMapAdapter
                  center={pickedPin}
                  totalRadiusMeters={1000}
                  campusEdgeRadiusMeters={400}
                  radiusMeters={1000}
                  locationSharing={false}
                  pins={[]}
                  activePinId={null}
                  pickerPin={pickedPin}
                  onMapClick={(lat, lng) => setPickedPin([lat, lng])}
                  onSelectPin={() => {}}
                />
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
        </ModalPortal>
      )}

      {/* Meetup Pin Viewer Modal (KomaNavi Map) */}
      {viewingMeetupPin && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div onClick={() => setViewingMeetupPin(null)} className="absolute inset-0 bg-[#111111]/45 backdrop-blur-[2px]" />
            <div className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#E4E4E7] p-4 space-y-3 shadow-2xl anim-up">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-bold text-[#71717A]">📍 待ち合わせスポット</div>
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
              <div className="w-full h-[260px] rounded-2xl overflow-hidden border border-[#E4E4E7]">
                <CampusMapAdapter
                  center={[viewingMeetupPin.lat, viewingMeetupPin.lng]}
                  totalRadiusMeters={1000}
                  campusEdgeRadiusMeters={400}
                  radiusMeters={1000}
                  locationSharing={false}
                  pins={[]}
                  activePinId={null}
                  pickerPin={[viewingMeetupPin.lat, viewingMeetupPin.lng]}
                  onSelectPin={() => {}}
                />
              </div>
              <button
                type="button"
                onClick={() => setViewingMeetupPin(null)}
                className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
              >
                閉じる
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
