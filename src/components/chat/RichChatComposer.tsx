'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChatEmojiPicker } from '@/components/chat/ChatEmojiPicker';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { hapticLight } from '@/lib/haptics';
import { removeCachedStorageKey } from '@/lib/localJsonCache';
import { useOverlayLock } from '@/lib/overlayNavigation';

interface RichChatComposerProps {
  draftStorageKey: string;
  text: string;
  setText: React.Dispatch<React.SetStateAction<string>>;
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

export const RichChatComposer = React.memo(function RichChatComposer({
  draftStorageKey,
  text,
  setText,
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
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--kn-status-warning)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] px-3 py-2">
          <div className="grow basis-36 text-xs font-semibold text-[var(--kn-text-primary)] leading-snug">{safetyWarning}</div>
          <div className="ml-auto flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSafetyWarning(null)}
              className="px-3 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] kn-press smooth-tap"
            >
              やめる
            </button>
            <button
              type="button"
              onClick={() => handleSendText(true)}
              className="px-3 py-1 kn-control bg-[var(--kn-chat-accent)] text-[var(--kn-brand-ink)] text-[11px] font-bold kn-press smooth-tap"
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
        className="mb-1.5"
      />

      {recording ? (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 kn-control bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)]">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--kn-status-danger)] kn-live-breathe" />
            <span className="font-num tabular-nums text-[12px] font-bold text-[var(--kn-text-primary)]">録音中 {recordSec}s</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onStopVoiceRecording(false)}
              className="px-3 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-secondary)] whitespace-nowrap kn-press smooth-tap"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={() => onStopVoiceRecording(true)}
              aria-label="送信"
              className="w-9 h-9 rounded-full bg-[var(--kn-chat-accent)] text-[var(--kn-brand-ink)] flex items-center justify-center shrink-0 kn-press smooth-tap"
            >
              <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-end gap-1 w-full max-w-full min-w-0 min-h-[52px] px-2 py-1.5 rounded-[28px] border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shadow-[0_2px_10px_rgba(25,31,40,0.06)]">
          <button
            type="button"
            disabled={uploading}
            onClick={() => {
              setEmojiOpen(false);
              onOpenAttachTab('gallery');
            }}
            aria-label="写真・カメラ"
            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
          >
            <span
              className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                tgAttachTab === 'gallery'
                  ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                  : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
              }`}
            >
              <svg className="w-[19px] h-[19px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            </span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => {
              setEmojiOpen(false);
              onOpenAttachTab('file');
            }}
            aria-label="ファイル添付"
            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
          >
            <span
              className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                tgAttachTab === 'file'
                  ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                  : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
              }`}
            >
              <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
            </span>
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
            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
          >
            <span
              className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                tgAttachTab === 'location' || spotDrawerOpen
                  ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                  : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
              }`}
            >
              <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
            </span>
          </button>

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
            aria-label="メッセージ"
            placeholder="メッセージ..."
            className="flex-1 min-w-0 bg-transparent px-2 py-2.5 text-[15.5px] leading-[1.45] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none resize-none max-h-[128px]"
          />

          <button
            ref={emojiTriggerRef}
            type="button"
            onClick={() => setEmojiOpen((v) => !v)}
            aria-label="絵文字"
            aria-expanded={emojiOpen}
            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
          >
            <span
              className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                emojiOpen
                  ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                  : 'text-[var(--kn-text-muted)] hover:bg-[var(--kn-surface-subtle)]'
              }`}
            >
              <svg className="w-[21px] h-[21px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                <line x1="9" y1="9" x2="9.01" y2="9" />
                <line x1="15" y1="9" x2="15.01" y2="9" />
              </svg>
            </span>
          </button>

          {text.trim().length > 0 ? (
            <button
              type="button"
              onClick={() => handleSendText()}
              aria-label="送信"
              className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
            >
              <span className="w-9 h-9 rounded-full bg-[var(--kn-chat-accent)] text-[var(--kn-brand-ink)] flex items-center justify-center">
                <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="12" y1="19" x2="12" y2="5" />
                  <polyline points="5 12 12 5 19 12" />
                </svg>
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartVoiceRecording}
              aria-label="ボイスメッセージ"
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap ${FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures ? '' : 'hidden'}`}
            >
              <span className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] flex items-center justify-center transition">
                <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" y1="19" x2="12" y2="23" />
                  <line x1="8" y1="23" x2="16" y2="23" />
                </svg>
              </span>
            </button>
          )}
        </div>
      )}
    </>
  );
});
