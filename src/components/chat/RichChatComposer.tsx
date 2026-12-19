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
