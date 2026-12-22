import { decodeRemoteChatBody } from '@/lib/chatMessageEnvelope';
import { formatChatBubbleTime } from '@/lib/chatTimestamp';
import type { ChatMessage } from '@/types/komanavi';

export const DM_MESSAGE_BASE_SELECT = 'id, room_id, sender_id, body, created_at';
export const DM_MESSAGE_SELECT = 'id, client_message_id, room_id, sender_id, body, created_at';

let dmClientMessageIdColumnSupported: boolean | null = null;

export function hasDmClientMessageIdColumn(): boolean {
  return dmClientMessageIdColumnSupported !== false;
}

export function getDmMessageSelect(): string {
  return dmClientMessageIdColumnSupported === false ? DM_MESSAGE_BASE_SELECT : DM_MESSAGE_SELECT;
}

export function markDmClientMessageIdColumnMissing(): void {
  dmClientMessageIdColumnSupported = false;
}

export function resetDmClientMessageIdColumnSupportForTests(): void {
  dmClientMessageIdColumnSupported = null;
}

export type RemoteDmMessageRow = {
  id?: string;
  client_message_id?: string | null;
  sender_id?: string;
  body?: string | null;
  created_at?: string;
};

export function mapRemoteDmMessageRow(row: RemoteDmMessageRow, currentUserId?: string | null): ChatMessage | null {
  if (!row.id || !row.created_at) return null;
  const decoded = decodeRemoteChatBody(row.body);
  const isSystem = decoded.extra.from === 'system';
  return {
    ...decoded.extra,
    id: row.id,
    ...(row.client_message_id ? { clientMessageId: row.client_message_id } : {}),
    senderId: row.sender_id,
    text: decoded.text,
    from: isSystem ? 'system' : currentUserId && row.sender_id === currentUserId ? 'me' : 'them',
    ...(isSystem ? {} : { deliveryStatus: 'sent' as const }),
    time: formatChatBubbleTime(row.created_at),
    createdAtIso: row.created_at,
  };
}
