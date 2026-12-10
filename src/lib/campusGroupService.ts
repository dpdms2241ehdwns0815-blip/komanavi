import { mergeClubExtras, type CampusGroupRoom, type CampusOpenChatMessage, type ClubExtrasData } from '@/lib/campusGroups';
import {
  buildChatSystemEventText,
  decodeRemoteChatBody,
  encodeRemoteChatBody,
} from '@/lib/chatMessageEnvelope';
import { formatChatBubbleTime } from '@/lib/chatTimestamp';
import { processImageForUpload } from '@/lib/media/imageProcessor';
import { uploadImageHybrid } from '@/lib/media/mediaUploadClient';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { sharedRealtimeManager } from '@/lib/realtimeManager';
import { withRequestTimeout } from '@/lib/requestTimeout';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { sortMessagesChronologically } from '@/lib/threadSort';
import type { ChatSystemEventKind } from '@/types/komanavi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_COVER_FILE_BYTES = 10 * 1024 * 1024;
const OPEN_CHAT_BODY_LIMIT = 490;

type LastMessageRow = {
  id: string;
  sender_id: string;
  sender_name: string;
  body: string;
  is_safety_checkin?: boolean;
  created_at: string;
};

type GroupRow = {
  id: string;
  category: CampusGroupRoom['category'];
  title: string;
  description: string;
  campus_spot: string;
  schedule_label: string;
  gender_policy: CampusGroupRoom['genderPolicy'];
  min_members: number;
  max_members: number;
  cover_image_url?: string | null;
  member_names: string[];
  host_name: string;
  host_user_id: string;
  host_score: number;
  joined: boolean;
  checked_in: boolean;
  rated_by_me: boolean;
  is_archived: boolean;
  auto_archive_at: string;
  created_at: string;
  last_message?: LastMessageRow | null;
  extras?: ClubExtrasData | null;
};

const japanTime = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' });

function mapMessageRow(row: LastMessageRow, viewerId: string): CampusOpenChatMessage {
  const decoded = decodeRemoteChatBody(row.body);
  const isSystem = Boolean(row.is_safety_checkin || decoded.extra.from === 'system');
  return {
    id: row.id,
    senderName: row.is_safety_checkin ? '安全チェックイン' : isSystem ? 'システム' : row.sender_name,
    senderMeta: row.is_safety_checkin ? 'システム' : isSystem ? 'グループチャット' : '',
    text: decoded.text,
    time: formatChatBubbleTime(row.created_at),
    createdAtIso: row.created_at,
    isMe: !isSystem && row.sender_id === viewerId,
    msgType: isSystem ? 'system' : 'text',
    sysKind: decoded.extra.sysKind,
    actorName: decoded.extra.actorName,
    deliveryStatus: 'sent',
    mediaType: decoded.extra.mediaType,
    mediaUrl: decoded.extra.mediaUrl,
    fileName: decoded.extra.fileName,
    fileSize: decoded.extra.fileSize,
    mimeType: decoded.extra.mimeType,
    voiceDurationSec: decoded.extra.voiceDurationSec,
    replyToId: decoded.extra.replyToId,
    replyPreview: decoded.extra.replyPreview,
  };
}

export async function fetchCampusGroups(universityName: string, viewerId: string, cancellation?: AbortSignal, groupId?: string) {
  const client = supabase;
  if (!client) throw new Error('GROUP_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) =>
    client.rpc('list_campus_groups', { p_group_id: groupId ?? null }).abortSignal(signal), cancellation);
  if (error) throw error;
  return ((data ?? []) as GroupRow[]).map((row): CampusGroupRoom =>
    mergeClubExtras(
      {
        id: row.id,
        universityName,
        category: row.category,
        title: row.title,
        description: row.description,
        campusSpot: row.campus_spot,
        scheduleLabel: row.schedule_label,
        genderPolicy: row.gender_policy,
        minMembers: row.min_members,
        maxMembers: row.max_members,
        isUnlimited: row.max_members === 0,
        coverImageUrl: row.cover_image_url ?? null,
        memberNames: row.member_names,
        hostName: row.host_name,
        hostTrustTemp: row.host_score,
        joined: row.joined,
        isHost: row.host_user_id === viewerId,
        autoArchiveAt: row.auto_archive_at,
        autoArchiveHours: row.extras?.isPersistentClub === false ? 48 : 0,
        safetyCheckedIn: row.checked_in,
        ratedByMe: row.rated_by_me,
        archived: row.is_archived,
        messages: row.last_message ? [mapMessageRow(row.last_message, viewerId)] : [],
        createdAt: row.created_at,
      },
      row.extras ?? null
    )
  );
}

export async function fetchCampusGroupMessages(groupId: string, userId: string, cancellation: AbortSignal) {
  const client = supabase;
  if (!client) throw new Error('GROUP_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) => client.from('campus_group_messages')
    .select('id, sender_id, sender_name, body, is_safety_checkin, created_at')
    .eq('group_id', groupId).order('created_at', { ascending: false }).order('id', { ascending: false })
    .limit(120).abortSignal(signal), cancellation);
  if (error) throw error;
  return sortMessagesChronologically(
    (data ?? []).reverse().map((row): CampusOpenChatMessage => mapMessageRow(row as LastMessageRow, userId))
  );
}

type GroupAction = 'create' | 'join' | 'leave' | 'send' | 'check_in' | 'rate' | 'update_cover' | 'update_extras' | 'archive';

export async function updateCampusGroup(action: GroupAction, groupId: string, input: Record<string, unknown> = {}) {
  const client = supabase;
  if (!client) throw new Error('GROUP_AUTH_REQUIRED');
  const { error } = await withRequestTimeout(15_000, (signal) => client.rpc('mutate_campus_group', {
    p_action: action,
    p_group_id: groupId,
    p_input: input,
  }).abortSignal(signal));
  if (error) throw error;
  const decodedInputBody =
    typeof input.body === 'string' ? decodeRemoteChatBody(input.body) : null;
  if (action === 'send' && decodedInputBody?.extra.from !== 'system') {
    void dispatchSocialPushEvent({
      eventType: 'group_chat',
      groupId,
      previewText: decodedInputBody?.text || (typeof input.body === 'string' ? input.body : undefined),
    });
  } else if (action === 'join') {
    void dispatchSocialPushEvent({
      eventType: 'group_join',
      groupId,
    });
  }
}

export async function sendCampusGroupMessage(params: {
  groupId: string;
  messageId: string;
  text: string;
  extra?: {
    from?: 'system';
    sysKind?: ChatSystemEventKind;
    actorName?: string;
    mediaType?: CampusOpenChatMessage['mediaType'];
    mediaUrl?: string;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    voiceDurationSec?: number;
    replyToId?: string;
    replyPreview?: string;
  };
}): Promise<{ ok: boolean; error?: string }> {
  const encodedBody = encodeRemoteChatBody(params.text.trim(), params.extra, {
    maxEnvelopeLength: OPEN_CHAT_BODY_LIMIT,
  });
  try {
    await updateCampusGroup('send', params.groupId, {
      body: encodedBody,
      message_id: params.messageId,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: campusGroupError(err) };
  }
}

export async function sendCampusGroupSystemEvent(params: {
  groupId: string;
  messageId?: string;
  kind: ChatSystemEventKind;
  actorName: string;
  detail?: string;
  text?: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.groupId)) return false;
  const text = (params.text ?? buildChatSystemEventText(params.kind, params.actorName, params.detail)).trim();
  if (!text) return false;
  const res = await sendCampusGroupMessage({
    groupId: params.groupId,
    messageId: params.messageId && UUID_RE.test(params.messageId) ? params.messageId : crypto.randomUUID(),
    text,
    extra: {
      from: 'system',
      sysKind: params.kind,
      actorName: params.actorName,
    },
  });
  return res.ok;
}

export function subscribeCampusGroupRealtime(params: {
  groupId: string;
  userId?: string | null;
  onMessagesChanged: () => void;
  onGroupChanged?: () => void;
  onTypingChange?: (peerName: string, isTyping: boolean) => void;
}): { sendTyping: (senderName: string, isTyping: boolean) => void; unsubscribe: () => void } {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.groupId)) {
    return { sendTyping: () => {}, unsubscribe: () => {} };
  }
  const client = supabase;
  let activeChannel: ReturnType<typeof client.channel> | null = null;
  const channelKey = `campus-group-live-${params.groupId}`;

  const unsub = sharedRealtimeManager.subscribe(channelKey, () => {
    const ch = client
      .channel(channelKey, { config: { broadcast: { self: false } } })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'campus_group_messages', filter: `group_id=eq.${params.groupId}` },
        () => params.onMessagesChanged()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'campus_group_members', filter: `group_id=eq.${params.groupId}` },
        () => params.onGroupChanged?.()
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'campus_groups', filter: `id=eq.${params.groupId}` },
        () => params.onGroupChanged?.()
      )
      .on('broadcast', { event: 'typing' }, (payload) => {
        const senderId = typeof payload?.payload?.userId === 'string' ? payload.payload.userId : '';
        const peerName = typeof payload?.payload?.senderName === 'string' ? payload.payload.senderName : '';
        if (senderId && senderId === params.userId) return;
        if (peerName) {
          params.onTypingChange?.(peerName, Boolean(payload?.payload?.typing));
        }
      })
      .subscribe();
    activeChannel = ch;
    return () => {
      activeChannel = null;
      void client.removeChannel(ch);
    };
  });

  return {
    sendTyping: (senderName: string, isTyping: boolean) => {
      if (!activeChannel) return;
      void activeChannel.send({
        type: 'broadcast',
        event: 'typing',
        payload: { userId: params.userId ?? 'anon', senderName, typing: isTyping },
      });
    },
    unsubscribe: () => {
      activeChannel = null;
      unsub();
    },
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('IMAGE_READ_FAILED'));
    };
    reader.onerror = () => reject(new Error('IMAGE_READ_FAILED'));
    reader.readAsDataURL(blob);
  });
}

export async function uploadGroupCoverImage(
  file: File,
  userId?: string | null,
  requireRemoteUrl = false
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (!file.type || !file.type.startsWith('image/')) {
    return { ok: false, error: '画像ファイル（JPG・PNG・WebP等）を選択してください。' };
  }
  if (file.size > MAX_COVER_FILE_BYTES) {
    return { ok: false, error: '画像サイズは10MB以下にしてください。' };
  }

  let uploadBlob: Blob = file;
  let uploadExt = file.type.includes('png') ? 'png' : file.type.includes('webp') ? 'webp' : 'jpg';
  try {
    const processed = await processImageForUpload(file, 'board', 'standard');
    uploadBlob = processed.blob;
    uploadExt = processed.ext;
  } catch {
    // Non-destructive fallback to original blob if browser Canvas/WebP fails
  }

  const canUploadRemote = Boolean(isSupabaseConfigured && supabase && userId && UUID_RE.test(userId));
  if (canUploadRemote && supabase && userId) {
    try {
      const hybrid = await uploadImageHybrid({
        file: uploadBlob,
        purpose: 'board',
        mode: 'standard',
      });
      if (hybrid.ok && hybrid.publicUrl) {
        return { ok: true, url: hybrid.publicUrl };
      }
      if (hybrid.processed?.blob) {
        uploadBlob = hybrid.processed.blob;
        uploadExt = hybrid.processed.ext;
      }
    } catch {
      // Fall through to Supabase Storage bucket upload
    }

    const objectPath = `${userId}/group_cover_${Date.now()}.${uploadExt}`;
    try {
      const { error } = await supabase.storage
        .from('post-images')
        .upload(objectPath, uploadBlob, {
          upsert: true,
          contentType: uploadBlob.type || 'image/webp',
        });
      if (!error) {
        const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
        if (data?.publicUrl) {
          return { ok: true, url: data.publicUrl };
        }
      }
    } catch {
      // Fall through to error or local preview
    }

    if (requireRemoteUrl) {
      return { ok: false, error: '代表画像のアップロードに失敗しました。通信環境を確認して再試行してください。' };
    }
  }

  if (requireRemoteUrl) {
    return { ok: false, error: '代表画像を保存するにはログインが必要です。' };
  }

  try {
    const dataUrl = await blobToDataUrl(uploadBlob);
    return { ok: true, url: dataUrl };
  } catch {
    return { ok: false, error: '画像の読み込みに失敗しました。別の画像でお試しください。' };
  }
}

const GROUP_ERRORS: Record<string, string> = {
  GROUP_AUTH_REQUIRED: '募集に参加するには大学アカウントでログインしてください。',
  GROUP_NOT_FOUND: 'この募集は見つかりませんでした。',
  GROUP_GENDER_REQUIRED: '同性限定の募集にはマイコマ友プロフィールで性別の設定が必要です。',
  GROUP_JOIN_FORBIDDEN: 'この募集の参加条件を満たしていません。',
  GROUP_ARCHIVED: 'この募集はアーカイブ済みです。',
  GROUP_FULL: 'この募集は定員に達しています。',
  GROUP_JOIN_REQUIRED: '先に募集に参加してください。',
  GROUP_SELF_RATING: 'ご自身の募集は評価できません。',
  GROUP_HOST_ONLY: '代表画像の変更は作成者（ホスト）のみ行えます。',
  GROUP_INVALID_COVER: '代表画像のURL形式が正しくありません。',
  GROUP_INVALID_ACTION: 'サーバー側マイグレーション適用後に利用できます。',
};

export function campusGroupError(error: unknown): string {
  const code = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
  return GROUP_ERRORS[code] ?? '募集・グループチャットの通信に失敗しました。時間をおいて再試行してください。';
}
