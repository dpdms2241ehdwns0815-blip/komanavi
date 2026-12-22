'use client';

import { RichChatThreadViewContent } from '@/components/RichChatThreadViewContent';
import type React from 'react';
import type { RoomReadWatermark } from '@/lib/unreadState';
import type {
  ChatDeliveryStatus,
  ChatMediaType,
  ChatSystemEventKind,
  ChatViewMode,
  CircleBadgeConfig,
  CircleBadgeTone,
  KomaPhotoItem,
} from '@/types/komanavi';

export interface UnifiedChatMessage {
  id: string;
  clientMessageId?: string;
  senderId?: string;
  from: 'me' | 'them' | 'system';
  senderName?: string;
  text: string;
  time: string;
  createdAtIso?: string | null;
  deliveryStatus?: ChatDeliveryStatus;
  sysKind?: ChatSystemEventKind;
  actorName?: string;
  mediaType?: ChatMediaType;
  mediaUrl?: string;
  mediaUrls?: string[];
  mediaWidth?: number;
  mediaHeight?: number;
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

export interface RichChatThreadViewProps {
  threadId: string;
  userId?: string | null;
  partnerName: string;
  partnerSub: string;
  partnerAvatar?: React.ReactNode;
  headerRight?: React.ReactNode;
  subBanner?: React.ReactNode;
  mapCenter?: [number, number];
  messages: UnifiedChatMessage[];
  onBack: () => void;
  onMarkThreadRead?: (threadId: string) => void;
  onOpenPartnerProfile?: () => void;
  onOpenMemberProfile?: (member: {
    id: string;
    name: string;
    sub?: string;
    doodleIdx?: number;
    avatarUrl?: string | null;
    role?: 'manager' | 'member';
    isSelf?: boolean;
  }) => void;
  canRename?: boolean;
  onRenameThread?: (nextName: string) => void;
  circleBadge?: CircleBadgeConfig | null;
  canEditCircleBadge?: boolean;
  onUpdateCircleBadge?: (badge: CircleBadgeConfig | null) => void;
  isMuted?: boolean;
  onToggleMute?: () => void;
  isPinned?: boolean;
  onTogglePin?: () => void;
  inviteCandidates?: Array<{ id: string; name: string; sub: string; doodleIdx: number }>;
  onInviteFriends?: (friends: Array<{ id: string; name: string; sub: string; doodleIdx: number }>) => void;
  onJumpToMap?: () => void;
  onDeleteThread?: () => void;
  onLeaveThread?: () => void;
  isGroupRoom?: boolean;
  isRoomManager?: boolean;
  isReadOnlyChannel?: boolean;
  isOfficialNoticeChannel?: boolean;
  readOnlyNoticeText?: string;
  myMemberName?: string;
  myDoodleIdx?: number;
  myAvatarUrl?: string | null;
  members?: Array<{ id: string; name: string; sub: string; doodleIdx: number; avatarUrl?: string | null; role: 'manager' | 'member' }>;
  onKickMember?: (memberId: string) => void;
  onSendMessage: (msg: Omit<UnifiedChatMessage, 'id' | 'time'> & { id?: string }) => void | Promise<boolean>;
  /** Ensures a real persisted room/thread UUID exists before private chat media upload. */
  onEnsureThreadId?: () => Promise<string | null>;
  onUpdateMessage?: (msgId: string, patch: Partial<UnifiedChatMessage>) => void;
  onUnsendMessage?: (msgId: string) => void | Promise<boolean>;
  onApplyNoticeToTimetable?: (noticeText: string) => void;
  externalPartnerTyping?: boolean;
  lastOutgoingRead?: boolean;
  readWatermark?: RoomReadWatermark | null;
  onRetryMessage?: (msg: UnifiedChatMessage) => void;
  onToast?: (msg: string) => void;
  blockedUserIds?: string[];
  universityId?: string;
  onBlockUser?: (userId: string, name: string) => Promise<void> | void;
  initialJumpMessageId?: string | null;
  initialSearchQuery?: string | null;
}

export function RichChatThreadView(props: RichChatThreadViewProps) {
  return <RichChatThreadViewContent {...props} />;
}
