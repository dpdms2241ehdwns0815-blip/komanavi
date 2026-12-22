'use client';

import React, { useRef } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ChatFloatingDatePill } from '@/components/ChatFloatingDatePill';
import { ChatUploadingPhotoBubble } from '@/components/chat/ChatUploadingPhotoBubble';
import { RichChatComposer } from '@/components/chat/RichChatComposer';
import { RichChatMessageList, type RichChatMessageListProps } from '@/components/RichChatMessageList';
import { CHAT_ATTACHMENT_ACCEPT, CHAT_VISUAL_MEDIA_ACCEPT } from '@/lib/chatMediaService';
import { evaluateChatScrollEvent } from '@/lib/chatScrollPin';
import { buildMeetupText, MEETUP_PRESET_SPOTS } from '@/lib/meetupMessage';
import type { RichChatThreadViewProps, UnifiedChatMessage } from '@/components/RichChatThreadView';

interface RichChatThreadConversationState {
  floatingDateLabel: string;
  floatingDateVisible: boolean;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  userTouchActiveRef: React.RefObject<boolean>;
  touchStartYRef: React.RefObject<number | null>;
  programmaticScrollBottomUntilRef: React.RefObject<number>;
  lastUserScrollGestureAtRef: React.RefObject<number>;
  entryPinToBottomRef: React.RefObject<boolean>;
  userScrolledUpRef: React.RefObject<boolean>;
  isNearBottomRef: React.RefObject<boolean>;
  repinBottomIfPinned: () => void;
  isNearBottom: boolean;
  scrolledNewCount: number;
  setIsNearBottom: React.Dispatch<React.SetStateAction<boolean>>;
  setScrolledNewCount: React.Dispatch<React.SetStateAction<number>>;
  handleChatScroll: () => void;
  handleChatTouchMove: () => void;
  hasMoreOlderMessages: boolean;
  loadMoreOlderMessages: () => void;
  prependAnchorRef: React.RefObject<{ prevScrollHeight: number; prevScrollTop: number } | null>;
  hiddenMessageCount: number;
  setContextMenuMsgId: React.Dispatch<React.SetStateAction<string | null>>;
  messageListProps: RichChatMessageListProps;
  localUploadingPhotos: Array<{
    id: string;
    previewUrl: string;
    previewUrls?: string[];
    progress: number;
    width?: number;
    height?: number;
    caption?: string;
  }>;
  partnerTyping: boolean;
  scrollThreadToBottom: (behavior?: ScrollBehavior) => void;
  replyTarget: UnifiedChatMessage | null;
  setReplyTarget: React.Dispatch<React.SetStateAction<UnifiedChatMessage | null>>;
  getReplyPreviewText: (target?: UnifiedChatMessage | null) => string | undefined;
  spotDrawerOpen: boolean;
  spotDrawerRef: React.RefObject<HTMLDivElement | null>;
  setSpotDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  customSpotDraft: string;
  setCustomSpotDraft: React.Dispatch<React.SetStateAction<string>>;
  defaultMapCenter: [number, number];
  setPickedPin: React.Dispatch<React.SetStateAction<[number, number]>>;
  setPickedPinLabel: React.Dispatch<React.SetStateAction<string>>;
  setMapPickerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  photoInputRef: React.RefObject<HTMLInputElement | null>;
  tgPhotoInputRef: React.RefObject<HTMLInputElement | null>;
  tgNativeCamInputRef: React.RefObject<HTMLInputElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handlePickPhoto: (event: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  handlePickTgPhotos: (event: React.ChangeEvent<HTMLInputElement>, fromCamera?: boolean) => Promise<void>;
  handlePickFile: (event: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  composerProps: React.ComponentProps<typeof RichChatComposer>;
}

interface RichChatThreadConversationProps {
  props: RichChatThreadViewProps;
  state: RichChatThreadConversationState;
  Composer: typeof RichChatComposer;
  onLoadCapture: React.ReactEventHandler<HTMLDivElement>;
}

export function RichChatThreadConversation({ props, state, Composer, onLoadCapture }: RichChatThreadConversationProps) {
  const {
    floatingDateLabel,
    floatingDateVisible,
    scrollContainerRef,
    userTouchActiveRef,
    touchStartYRef,
    programmaticScrollBottomUntilRef,
    lastUserScrollGestureAtRef,
    entryPinToBottomRef,
    userScrolledUpRef,
    isNearBottomRef,
    repinBottomIfPinned,
    isNearBottom,
    scrolledNewCount,
    setIsNearBottom,
    setScrolledNewCount,
    handleChatScroll,
    handleChatTouchMove,
    hasMoreOlderMessages,
    loadMoreOlderMessages,
    prependAnchorRef,
    hiddenMessageCount,
    setContextMenuMsgId,
    messageListProps,
    localUploadingPhotos,
    partnerTyping,
    scrollThreadToBottom,
    replyTarget,
    setReplyTarget,
    getReplyPreviewText,
    spotDrawerOpen,
    spotDrawerRef,
    setSpotDrawerOpen,
    customSpotDraft,
    setCustomSpotDraft,
    defaultMapCenter,
    setPickedPin,
    setPickedPinLabel,
    setMapPickerOpen,
    photoInputRef,
    tgPhotoInputRef,
    tgNativeCamInputRef,
    fileInputRef,
    handlePickPhoto,
    handlePickTgPhotos,
    handlePickFile,
    composerProps,
  } = state;

  const prevScrollMetricsRef = useRef<{ threadId: string; top: number; height: number } | null>(null);
  const isDraggingUpRef = useRef(false);

  return (
    <>
      {/* Message Thread — Transparent over Continuous Full-Bleed Background */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <ChatFloatingDatePill label={floatingDateLabel} visible={floatingDateVisible} />
        <div
          ref={scrollContainerRef}
          onTouchStartCapture={(e) => {
            userTouchActiveRef.current = true;
            isDraggingUpRef.current = false;
            touchStartYRef.current = e.touches[0]?.clientY ?? null;
            programmaticScrollBottomUntilRef.current = 0;
            lastUserScrollGestureAtRef.current = Date.now();
          }}
          onTouchMoveCapture={(e) => {
            lastUserScrollGestureAtRef.current = Date.now();
            const curY = e.touches[0]?.clientY;
            if (curY !== undefined) {
              if (touchStartYRef.current === null) {
                touchStartYRef.current = curY;
              } else if (curY - touchStartYRef.current > 6) {
                isDraggingUpRef.current = true;
                entryPinToBottomRef.current = false;
                userScrolledUpRef.current = true;
                isNearBottomRef.current = false;
                programmaticScrollBottomUntilRef.current = 0;
              } else if (touchStartYRef.current - curY > 6) {
                isDraggingUpRef.current = false;
              }
            }
            handleChatTouchMove();
          }}
          onTouchEndCapture={() => {
            userTouchActiveRef.current = false;
            isDraggingUpRef.current = false;
            touchStartYRef.current = null;
            lastUserScrollGestureAtRef.current = Date.now();
          }}
          onTouchCancelCapture={() => {
            userTouchActiveRef.current = false;
            isDraggingUpRef.current = false;
            touchStartYRef.current = null;
          }}
          onPointerDownCapture={() => {
            programmaticScrollBottomUntilRef.current = 0;
            lastUserScrollGestureAtRef.current = Date.now();
          }}
          onWheel={(e) => {
            programmaticScrollBottomUntilRef.current = 0;
            lastUserScrollGestureAtRef.current = Date.now();
            if (e.deltaY < 0) {
              entryPinToBottomRef.current = false;
              userScrolledUpRef.current = true;
              isNearBottomRef.current = false;
            }
          }}
          onLoadCapture={onLoadCapture}
          onLoadedMetadataCapture={() => {
            repinBottomIfPinned();
            window.requestAnimationFrame(repinBottomIfPinned);
          }}
          onErrorCapture={() => {
            repinBottomIfPinned();
          }}
          onScroll={(e) => {
            const el = e.currentTarget;
            const prev =
              prevScrollMetricsRef.current?.threadId === props.threadId
                ? prevScrollMetricsRef.current
                : null;
            const result = evaluateChatScrollEvent({
              scrollTop: el.scrollTop,
              scrollHeight: el.scrollHeight,
              clientHeight: el.clientHeight,
              prevScrollTop: prev?.top ?? null,
              prevScrollHeight: prev?.height ?? null,
              isTouchActive: userTouchActiveRef.current,
              isDraggingUp: isDraggingUpRef.current,
              nowMs: Date.now(),
              lastUserGestureAtMs: lastUserScrollGestureAtRef.current,
              programmaticScrollUntilMs: programmaticScrollBottomUntilRef.current,
              currentShowJumpToBottom: !isNearBottom,
            });
            prevScrollMetricsRef.current = {
              threadId: props.threadId,
              top: el.scrollTop,
              height: el.scrollHeight,
            };
            if (result.clearProgrammaticGuard) {
              programmaticScrollBottomUntilRef.current = 0;
            }
            if (result.pinnedToBottom === false) {
              isNearBottomRef.current = false;
              userScrolledUpRef.current = true;
              entryPinToBottomRef.current = false;
            } else if (result.pinnedToBottom === true) {
              isNearBottomRef.current = true;
              userScrolledUpRef.current = false;
              if (result.resetUnreadCount && scrolledNewCount !== 0) {
                setScrolledNewCount(0);
              }
            }
            const nextNearBottom = !result.showJumpToBottom;
            if (nextNearBottom !== isNearBottom) {
              setIsNearBottom(nextNearBottom);
            }
            handleChatScroll();
          }}
          onClick={() => setContextMenuMsgId(null)}
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain touch-pan-y no-scrollbar px-3 py-2.5 sm:p-4 space-y-1.5"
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
              className="px-3.5 py-1 kn-control bg-[var(--kn-surface-elevated)] border border-[var(--kn-border-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] smooth-tap"
            >
              以前のメッセージを表示（残り{hiddenMessageCount}件）
            </button>
          </div>
        )}
        <RichChatMessageList {...messageListProps} />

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
            <div className="px-3 py-2 rounded-2xl rounded-tl-sm bg-[var(--kn-surface-elevated)] shadow-[var(--kn-shadow-xs)] text-[11px] text-[var(--kn-text-primary)] inline-flex items-center gap-1.5">
              <span>入力中</span>
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                <span className="w-1 h-1 rounded-full bg-[var(--kn-text-muted)] kn-typing-dot [animation-delay:-0.25s]" />
                <span className="w-1 h-1 rounded-full bg-[var(--kn-text-muted)] kn-typing-dot [animation-delay:-0.12s]" />
                <span className="w-1 h-1 rounded-full bg-[var(--kn-text-muted)] kn-typing-dot" />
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
            className="absolute right-3.5 bottom-3 z-20 px-3 py-1.5 kn-control bg-[var(--kn-surface-elevated)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-sm)] text-[11px] font-bold text-[var(--kn-text-primary)] inline-flex items-center gap-1 smooth-tap"
          >
            {scrolledNewCount > 0 ? (
              <>
                <span className="text-[var(--kn-chat-accent)]">新着{scrolledNewCount}件</span>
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
        <div className="mx-3 mb-1.5 px-3.5 py-2 rounded-[18px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-xs)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 border-l-2 border-[var(--kn-border-strong)] pl-2">
            <div className="text-[11px] font-bold text-[var(--kn-text-primary)]">返信先</div>
            <div className="text-[11px] text-[var(--kn-text-muted)] truncate">
              {getReplyPreviewText(replyTarget) || 'メッセージ'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="w-6 h-6 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[11px] shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Karrot-Style Campus Meetup Spot Drawer (5 Presets + Free Text + KomaNavi Map Pin) */}
      {spotDrawerOpen && (
        <div
          ref={spotDrawerRef}
          className="mx-3 mb-1.5 px-3.5 py-2.5 rounded-[18px] bg-[var(--kn-surface-elevated)] shadow-[var(--kn-shadow-sm)] space-y-2 shrink-0 anim-fade"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[var(--kn-text-primary)] inline-flex items-center gap-1">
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
                className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] smooth-tap"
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
              className="flex-1 min-w-0 px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] focus:bg-[var(--kn-surface)] focus:ring-1 focus:ring-[var(--kn-border-focus)] text-[11px] text-[var(--kn-text-primary)] outline-none"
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
              className="px-2.5 py-1.5 kn-control bg-[var(--kn-surface)] border border-[var(--kn-border-strong)] text-[var(--kn-text-primary)] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 smooth-tap"
            >
              <AppIcon name="map" className="w-3.5 h-3.5" />
              <span>地図</span>
            </button>
          </div>
        </div>
      )}

      <input ref={photoInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} className="hidden" onChange={handlePickPhoto} />
      <input ref={tgPhotoInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} multiple className="hidden" onChange={(e) => void handlePickTgPhotos(e)} />
      <input ref={tgNativeCamInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handlePickTgPhotos(e, true)} />
      <input ref={fileInputRef} type="file" accept={CHAT_ATTACHMENT_ACCEPT} className="hidden" onChange={handlePickFile} />

      <footer className="px-4 pt-1.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shrink-0">
        {props.isReadOnlyChannel ? (
          <div className="w-full py-2.5 text-center text-[12px] font-semibold text-[var(--kn-text-secondary)] bg-[var(--kn-surface)] kn-control shadow-[var(--kn-shadow-xs)]">
            {props.readOnlyNoticeText || '配信専用チャンネル'}
          </div>
        ) : (
          <Composer {...composerProps} />
        )}
      </footer>
    </>
  );
}
