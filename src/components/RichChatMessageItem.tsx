'use client';

import React from 'react';
import { useReplySwipe } from '@/components/chat/MessageActions';
import { ChatInlineDateDivider } from '@/components/ChatFloatingDatePill';
import { ChatSentPhotoThumb } from '@/components/chat/ChatUploadingPhotoBubble';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { CachedNativeImg } from '@/components/CachedImage';
import { AppIcon } from '@/components/AppIcon';
import { isDirectPlayableMediaUrl, resolveChatMediaDisplayUrl } from '@/hooks/useResolvedChatMediaUrls';
import { getChatMediaSignedUrl, formatFileSizeLabel } from '@/lib/chatMediaService';
import { formatChatBubbleTime } from '@/lib/chatTimestamp';
import { isAndroidNativeApp, saveMediaUrlFile } from '@/lib/nativeFileSaver';
import { isActionableScheduleNoticeMessage } from '@/lib/scheduleNoticeParser';
import { getStandaloneEmojiSizeClass, isStandaloneEmojiMessage } from '@/lib/chatEmoji';
import { parseMeetupText } from '@/lib/meetupMessage';
import type { MessageClusterFlags } from '@/lib/chatEngine';
import type { RichChatThreadViewProps, UnifiedChatMessage } from '@/components/RichChatThreadView';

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

export function normalizeReactionEmoji(raw: string): string {
  return LEGACY_TO_EMOJI[raw] ?? raw;
}

const WAVE_BARS = [35, 65, 90, 50, 80, 40, 95, 70, 55, 85, 45, 75, 60, 40];

export interface RichChatMessageItemProps {
  m: UnifiedChatMessage;
  absIdx: number;
  dateLabel: string;
  showDateDivider: boolean;
  cluster: MessageClusterFlags;
  isFirstUnread: boolean;
  isGroupRoom?: boolean;
  isReadOnlyChannel?: boolean;
  isLastLocalMessage: boolean;
  lastOutgoingRead?: boolean;
  chatNowMs: number;
  chatSearchQuery: string;
  measureChatRowRef: (absoluteIndex: number) => (node: HTMLElement | null) => void;
  msgRefs: React.RefObject<Record<string, HTMLDivElement | null>>;
  replySwipe: ReturnType<typeof useReplySwipe>;
  setReplyTarget: React.Dispatch<React.SetStateAction<UnifiedChatMessage | null>>;
  setContextMenuMsgId: React.Dispatch<React.SetStateAction<string | null>>;
  composerFocusRef: React.RefObject<(() => void) | null>;
  handleBubblePointerDown: (msgId: string) => void;
  handleBubblePointerUp: () => void;
  handleBubbleTap: (msg: UnifiedChatMessage, e?: React.MouseEvent) => void;
  scrollToMessage: (id: string, highlight?: boolean) => boolean;
  resolvedMediaMap: Record<string, string>;
  mediaProgressMap: Record<string, number>;
  mediaFailedMap: Record<string, boolean>;
  mediaExpiredMap: Record<string, boolean>;
  retryMediaRef: (ref: string) => void;
  openMediaBubble: (m: UnifiedChatMessage, initialIndex?: number) => Promise<void>;
  playingVoiceId: string | null;
  toggleVoicePlay: (m: UnifiedChatMessage) => Promise<void>;
  voiceSpeed: 1 | 1.5;
  setVoiceSpeed: React.Dispatch<React.SetStateAction<1 | 1.5>>;
  audioElRef: React.RefObject<HTMLAudioElement | null>;
  setViewingMeetupPin: React.Dispatch<React.SetStateAction<{ label: string; lat: number; lng: number } | null>>;
  onSendMessage: RichChatThreadViewProps['onSendMessage'];
  onApplyNoticeToTimetable: RichChatThreadViewProps['onApplyNoticeToTimetable'];
  serverReactionCounts: Record<string, Record<string, number>>;
  myReactions: Record<string, string>;
  toggleReaction: (msgId: string, emojiRaw: string) => void;
  onRetryMessage: RichChatThreadViewProps['onRetryMessage'];
}

export function RichChatMessageItem({
  m, absIdx, dateLabel, showDateDivider, cluster, isFirstUnread,
  isGroupRoom, isReadOnlyChannel, isLastLocalMessage, lastOutgoingRead,
  chatNowMs, chatSearchQuery, measureChatRowRef, msgRefs, replySwipe,
  setReplyTarget, setContextMenuMsgId, composerFocusRef,
  handleBubblePointerDown, handleBubblePointerUp, handleBubbleTap, scrollToMessage,
  resolvedMediaMap, mediaProgressMap, mediaFailedMap, mediaExpiredMap,
  retryMediaRef, openMediaBubble, playingVoiceId, toggleVoicePlay,
  voiceSpeed, setVoiceSpeed, audioElRef, setViewingMeetupPin,
  onSendMessage, onApplyNoticeToTimetable, serverReactionCounts,
  myReactions, toggleReaction, onRetryMessage,
}: RichChatMessageItemProps) {
  if (m.from === 'system') {
    return (
      <div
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
      {isGroupRoom && !isMe && cluster.showSenderHeader && incomingLabel && (
        <span className="text-[11px] font-semibold text-ink-secondary mb-1 ml-1">
          {incomingLabel}
        </span>
      )}

      <div
        {...replySwipe(() => {
            setReplyTarget(m);
            setContextMenuMsgId(null);
            composerFocusRef.current?.();
          }, handleBubblePointerUp, !isReadOnlyChannel)}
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
                          onSendMessage({ from: 'me', text: replyText, mediaType: 'text' });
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
            Boolean(onApplyNoticeToTimetable) && isActionableScheduleNoticeMessage(m);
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
                    onApplyNoticeToTimetable?.(m.text);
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
      {(cluster.showTimestamp || m.deliveryStatus === 'sending' || m.deliveryStatus === 'failed' || (isMe && isLastLocalMessage)) && (
        <div className="flex items-center gap-1.5 mt-0.5">
          {isMe && m.deliveryStatus === 'failed' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRetryMessage?.(m);
              }}
              className="px-1.5 py-0.5 kn-control crayon-pink-badge text-[11px] font-bold smooth-tap"
            >
              送信失敗 · 再送
            </button>
          )}
          {isMe && m.deliveryStatus === 'sending' && (
            <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">送信中...</span>
          )}
          {isMe && m.deliveryStatus !== 'failed' && m.deliveryStatus !== 'sending' && isLastLocalMessage && lastOutgoingRead !== false && (
            <span className="text-[11px] font-semibold text-ink-secondary">既読</span>
          )}
          <span className="font-num tabular-nums text-[11px] text-ink-secondary">
            {formatChatBubbleTime(m.createdAtIso, m.time, { now: chatNowMs })}
          </span>
        </div>
      )}
    </div>
  );
}
