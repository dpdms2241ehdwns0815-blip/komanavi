'use client';
import React, { useEffect, useRef, useState } from 'react';
import { ChatEmojiPicker } from '@/components/chat/ChatEmojiPicker';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { useDraftText } from '@/hooks/useDraftText';

interface OpenChatComposerProps {
  draftKey: string;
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

export function OpenChatComposer({
  draftKey,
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
  const [chatDraft, setChatDraft] = useDraftText(draftKey);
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
    setChatDraft((current) => (current.trim() === clean ? '' : current));
    setEmojiOpen(false);
    onSend(clean, () => {});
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
        <div className="flex items-center justify-between gap-2 px-3 py-2 kn-control bg-[#FFFFFF] shadow-[var(--kn-shadow-sm)]">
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
              className="w-8 h-8 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center shrink-0 smooth-tap"
            >
              <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-end gap-1.5 w-full max-w-full min-w-0 px-2 py-1.5 rounded-[24px] bg-[#FFFFFF] shadow-[var(--kn-shadow-sm)]">
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setEmojiOpen(false);
              onOpenAttachTab('gallery');
            }}
            aria-label="写真・カメラ"
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap transition ${
              tgAttachTab === 'gallery' ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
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
              tgAttachTab === 'file' ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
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
              tgAttachTab === 'location' ? 'bg-[#191F28] text-[#FFFFFF]' : 'bg-surface-subtle text-ink-primary'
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
            className="flex-1 min-w-0 bg-transparent px-1.5 py-1.5 text-[14px] leading-[1.4] text-ink-primary placeholder:text-[#8B95A1] outline-none resize-none max-h-[110px]"
          />
          <button
            ref={emojiTriggerRef}
            type="button"
            aria-label="絵文字を開く"
            onClick={() => setEmojiOpen((v) => !v)}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 smooth-tap ${
              emojiOpen ? 'bg-[#191F28] text-[#FFFFFF]' : 'text-[var(--kn-text-muted)] hover:bg-surface-subtle'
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
              className="w-8 h-8 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center shrink-0 smooth-tap"
            >
              <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartVoiceRecording}
              aria-label="ボイスメッセージ"
              className={`w-8 h-8 rounded-full bg-surface-subtle hover:bg-[#E5E8EB] text-ink-primary flex items-center justify-center shrink-0 smooth-tap ${FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures ? '' : 'hidden'}`}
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
}

