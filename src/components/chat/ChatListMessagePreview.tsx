'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { decodeRemoteChatBody } from '@/lib/chatMessageEnvelope';
import { formatMeetupPreview, getChatListMediaPreview } from '@/lib/meetupMessage';

type PreviewMessage = Parameters<typeof getChatListMediaPreview>[0];

/** One quiet preview line, including media, without a second badge or duplicate label. */
export function ChatListMessagePreview({ message }: { message?: PreviewMessage }) {
  const decoded = message?.text ? decodeRemoteChatBody(message.text) : null;
  const normalizedMsg =
    message && decoded && decoded.text !== message.text
      ? { ...message, ...decoded.extra, text: decoded.text }
      : message;
  const media = getChatListMediaPreview(normalizedMsg);
  const text = media?.text ?? formatMeetupPreview(normalizedMsg?.text ?? '');

  return (
    <div className="flex items-center gap-1.5 min-w-0 flex-1 text-[13px] leading-[1.5] font-normal text-[var(--kn-text-secondary)]">
      {media && <AppIcon name={media.icon} className="w-[15px] h-[15px] shrink-0 opacity-70" />}
      <span className="truncate min-w-0">{text}</span>
    </div>
  );
}
