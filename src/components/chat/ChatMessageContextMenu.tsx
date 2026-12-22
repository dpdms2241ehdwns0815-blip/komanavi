'use client';

import React, { useState } from 'react';
import { ModalPortal } from '@/components/ModalPortal';

export type ChatContextMenuActionIcon = 'reply' | 'copy' | 'pin' | 'unsend' | 'report' | 'block';

export interface ChatContextMenuAction {
  key: string;
  label: string;
  icon: ChatContextMenuActionIcon;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  onClick: () => void | Promise<void>;
}

interface ChatMessageContextMenuProps {
  open: boolean;
  isMe?: boolean;
  timestamp?: string;
  reactions: ReadonlyArray<string>;
  extraReactions?: ReadonlyArray<string>;
  activeReaction?: string;
  onSelectReaction: (emoji: string) => void;
  copyText?: string;
  actions: ReadonlyArray<ChatContextMenuAction>;
  dataAttr?: Record<string, string>;
  onToast?: (message: string) => void;
  onClose: () => void;
}

const DEFAULT_EXTRA_REACTIONS = ['🔥', '🙏', '👏', '🎉', '💯', '🫶', '✨', '🤩'] as const;

function ActionIcon({ name }: { name: ChatContextMenuActionIcon }) {
  const common = {
    className: 'w-[19px] h-[19px] shrink-0',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };

  if (name === 'reply') {
    return (
      <svg {...common}>
        <polyline points="9 14 4 9 9 4" />
        <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
      </svg>
    );
  }
  if (name === 'copy') {
    return (
      <svg {...common}>
        <rect x="9" y="9" width="12" height="12" rx="2.5" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </svg>
    );
  }
  if (name === 'pin') {
    return (
      <svg {...common}>
        <path d="M12 17v5" />
        <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
      </svg>
    );
  }
  if (name === 'unsend') {
    return (
      <svg {...common}>
        <path d="M3 7v6h6" />
        <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
      </svg>
    );
  }
  if (name === 'report') {
    return (
      <svg {...common}>
        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
        <line x1="4" y1="22" x2="4" y2="15" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="9" />
      <line x1="5.7" y1="5.7" x2="18.3" y2="18.3" />
    </svg>
  );
}

/**
 * Instagram DM-style floating message context overlay:
 * - Soft dimmed scrim (no blur filter)
 * - Floating white reaction pill above (with expandable + picker)
 * - Compact white action card below with muted timestamp & crisp icon rows
 */
export function ChatMessageContextMenu({
  open,
  isMe = false,
  timestamp,
  reactions,
  extraReactions = DEFAULT_EXTRA_REACTIONS,
  activeReaction,
  onSelectReaction,
  copyText,
  actions,
  dataAttr,
  onToast,
  onClose,
}: ChatMessageContextMenuProps) {
  const [expanded, setExpanded] = useState(false);
  const [manualCopyText, setManualCopyText] = useState<string | null>(null);

  if (!open) return null;

  const cleanCopy = (copyText ?? '').trim();
  const primaryReactions = reactions.slice(0, 6);
  const moreReactions = Array.from(
    new Set([...reactions.slice(6), ...extraReactions])
  ).filter((em) => !primaryReactions.includes(em));

  const handleCopy = async () => {
    if (!cleanCopy) return;
    try {
      await navigator.clipboard.writeText(cleanCopy);
      onClose();
    } catch {
      setManualCopyText(cleanCopy);
      onToast?.('テキストを選択してコピーしてください');
    }
  };

  return (
    <ModalPortal>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[95] flex items-center justify-center px-5"
      >
        <div
          aria-hidden="true"
          style={{ backgroundColor: 'rgba(25, 31, 40, 0.34)' }}
          className="absolute inset-0 anim-fade"
        />

        <div
          {...(dataAttr ?? {})}
          role="dialog"
          aria-modal="true"
          aria-label="メッセージメニュー"
          onClick={(e) => e.stopPropagation()}
          className={`relative w-full max-w-[320px] flex flex-col gap-2.5 anim-pop ${
            isMe ? 'items-end' : 'items-start'
          }`}
        >
          {/* Floating Emoji Reaction Pill */}
          <div className="w-full flex flex-col gap-2 rounded-[24px] bg-[var(--kn-surface)] px-3 py-2 shadow-[0_10px_28px_rgba(25,31,40,0.18)]">
            <div className="flex items-center justify-between gap-1">
              {primaryReactions.map((em) => {
                const active = activeReaction === em;
                return (
                  <button
                    key={em}
                    type="button"
                    aria-label={`リアクション ${em}`}
                    onClick={() => onSelectReaction(em)}
                    className={`native-emoji w-10 h-10 rounded-full flex items-center justify-center text-[25px] leading-none transition-transform duration-150 hover:scale-110 smooth-tap ${
                      active ? 'bg-[var(--kn-surface-subtle)] ring-1 ring-[var(--kn-border-subtle)]' : ''
                    }`}
                  >
                    {em}
                  </button>
                );
              })}
              {moreReactions.length > 0 && (
                <button
                  type="button"
                  aria-label="その他のリアクション"
                  aria-expanded={expanded}
                  onClick={() => setExpanded((prev) => !prev)}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap shrink-0"
                >
                  <svg
                    className="w-5 h-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </button>
              )}
            </div>

            {expanded && moreReactions.length > 0 && (
              <div className="flex items-center flex-wrap gap-1 pt-1 border-t border-[var(--kn-border-subtle)]">
                {moreReactions.map((em) => {
                  const active = activeReaction === em;
                  return (
                    <button
                      key={em}
                      type="button"
                      aria-label={`リアクション ${em}`}
                      onClick={() => onSelectReaction(em)}
                      className={`native-emoji w-9 h-9 rounded-full flex items-center justify-center text-[22px] leading-none transition-transform duration-150 hover:scale-110 smooth-tap ${
                        active ? 'bg-[var(--kn-surface-subtle)] ring-1 ring-[var(--kn-border-subtle)]' : ''
                      }`}
                    >
                      {em}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Floating Compact Action Card (no dividers, no bottom cancel bar) */}
          <div className="w-[min(238px,76vw)] rounded-[18px] bg-[var(--kn-surface)] shadow-[0_14px_38px_rgba(25,31,40,0.2)] py-2 overflow-hidden">
            {timestamp && (
              <div className="px-4 pt-1.5 pb-1 text-[12px] font-medium text-[var(--kn-text-muted)]">
                {timestamp}
              </div>
            )}

            <div className="flex flex-col">
              {actions.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => void item.onClick()}
                  className={`w-full px-4 h-[44px] flex items-center gap-3.5 text-left text-[15px] font-medium hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap disabled:opacity-40 ${
                    item.tone === 'danger' ? 'text-[#F04452]' : 'text-[var(--kn-text-primary)]'
                  }`}
                >
                  <ActionIcon name={item.icon} />
                  <span className="truncate">{item.label}</span>
                </button>
              ))}

              {cleanCopy && !manualCopyText && (
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="w-full px-4 h-[44px] flex items-center gap-3.5 text-left text-[15px] font-medium text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap"
                >
                  <ActionIcon name="copy" />
                  <span>コピー</span>
                </button>
              )}

              {manualCopyText && (
                <div className="px-3.5 py-2 space-y-1.5">
                  <textarea
                    aria-label="コピーするテキスト"
                    readOnly
                    autoFocus
                    rows={Math.min(5, Math.max(2, Math.ceil(manualCopyText.length / 18)))}
                    value={manualCopyText}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full rounded-xl bg-[var(--kn-surface-subtle)] p-2.5 text-[13px] text-[var(--kn-text-primary)] outline-none resize-none"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
