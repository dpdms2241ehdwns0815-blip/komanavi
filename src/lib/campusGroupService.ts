import { mergeClubExtras, type CampusGroupRoom, type CampusOpenChatMessage, type ClubExtrasData } from '@/lib/campusGroups';
import {
  buildChatSystemEventText,
  decodeRemoteChatBody,
  partitionMediaUrlsForEnvelopeLimit,
} from '@/lib/chatMessageEnvelope';
import { formatChatBubbleTime } from '@/lib/chatTimestamp';
import { prepareBrowserRenderableImageFile, verifyAndResolveImageBlob } from '@/lib/media/imageFileSupport';
import {
  processImageForUpload,
  type MediaPurpose,
  type MediaQualityMode,
  type ProcessedImageResult,
} from '@/lib/media/imageProcessor';
import {
  moderatePublicImageUpload,
  NSFW_BLOCKED_MESSAGE_JA,
  uploadImageHybrid,
} from '@/lib/media/mediaUploadClient';
import { triggerAdminAlertPush } from '@/lib/freshmanAdmission';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { formatSocialChatPushPreview } from '@/lib/pushNavigation';
import { sharedRealtimeManager } from '@/lib/realtimeManager';
import { withRequestTimeout } from '@/lib/requestTimeout';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { sortMessagesChronologically } from '@/lib/threadSort';
import type { ChatSystemEventKind } from '@/types/komanavi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_COVER_FILE_BYTES = 20 * 1024 * 1024;
const OPEN_CHAT_BODY_LIMIT = 490;

type LastMessageRow = {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_doodle_no?: number | null;
  sender_avatar_url?: string | null;
  body: string;
  is_safety_checkin?: boolean;
  created_at: string;
};

type MemberProfileRow = {
  id: string;
  name?: string | null;
  faculty?: string | null;
  grade?: string | null;
  doodle_no?: number | null;
  avatar_url?: string | null;
  role?: 'manager' | 'sub_manager' | 'member' | string | null;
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
  member_profiles?: MemberProfileRow[] | null;
  host_name: string;
  host_user_id: string;
  host_doodle_no?: number | null;
  host_avatar_url?: string | null;
  host_score: number;
  joined: boolean;
  checked_in: boolean;
  rated_by_me: boolean;
  is_archived: boolean;
  report_count?: number;
  is_blinded?: boolean;
  auto_archive_at: string;
  created_at: string;
  last_message?: LastMessageRow | null;
  extras?: ClubExtrasData | null;
};

const japanTime = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' });

type PublicProfileAvatarRow = {
  id: string;
  nickname?: string | null;
  faculty?: string | null;
  grade?: string | null;
  doodle_no?: number | null;
  custom_photo_key?: string | null;
};

function doodleIdxFromNo(raw?: number | null): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(0, Math.min(34, Math.round(raw) - 1));
}

function mapMessageRow(
  row: LastMessageRow,
  viewerId: string,
  profilesById?: Map<string, PublicProfileAvatarRow>
): CampusOpenChatMessage {
  const decoded = decodeRemoteChatBody(row.body);
  const isSystem = Boolean(row.is_safety_checkin || decoded.extra.from === 'system');
  const prof = profilesById?.get(row.sender_id);
  const senderDoodleIdx = isSystem
    ? undefined
    : doodleIdxFromNo(row.sender_doodle_no ?? prof?.doodle_no);
  const senderAvatarUrl = isSystem
    ? null
    : (row.sender_avatar_url ?? prof?.custom_photo_key ?? null);
  return {
    id: row.id,
    senderId: row.sender_id,
    senderName: row.is_safety_checkin ? '安全チェックイン' : isSystem ? 'システム' : (prof?.nickname?.trim() || row.sender_name),
    senderMeta: row.is_safety_checkin ? 'システム' : isSystem ? 'グループチャット' : '',
    ...(typeof senderDoodleIdx === 'number' ? { senderDoodleIdx } : {}),
    ...(senderAvatarUrl ? { senderAvatarUrl } : {}),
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
    ...(decoded.extra.mediaUrls ? { mediaUrls: decoded.extra.mediaUrls } : {}),
    mediaWidth: decoded.extra.mediaWidth,
    mediaHeight: decoded.extra.mediaHeight,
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
  const rows = ((data ?? []) as GroupRow[]).filter((row) => !row.extras?.deletedOverride);
  const profileIds = Array.from(new Set(rows.flatMap((row) => [
    ...(UUID_RE.test(row.host_user_id) ? [row.host_user_id] : []),
    ...((row.member_profiles ?? []).map((member) => member.id).filter((id) => UUID_RE.test(id))),
    ...((row.extras?.members ?? []).map((member) => member.id).filter((id) => UUID_RE.test(id))),
    ...((row.extras?.pendingRequests ?? []).map((req) => req.userId).filter((id): id is string => Boolean(id && UUID_RE.test(id)))),
    ...(row.last_message?.sender_id && UUID_RE.test(row.last_message.sender_id) ? [row.last_message.sender_id] : []),
  ])));
  const profileRes = profileIds.length > 0
    ? await client.rpc('get_same_university_public_profiles', { p_user_ids: profileIds })
    : { data: [] as PublicProfileAvatarRow[] };
  const profilesById = new Map(
    ((profileRes.data ?? []) as PublicProfileAvatarRow[]).map((profile) => [profile.id, profile])
  );

  return rows.map((row): CampusGroupRoom => {
    const rawExtras = row.extras ? { ...row.extras } : null;
    if (rawExtras) {
      delete rawExtras.joinedOverride;
      delete rawExtras.myClubProfile;
      delete rawExtras.deletedOverride;
    }
    const extras = rawExtras ? {
      ...rawExtras,
      members: rawExtras.members?.map((member) => {
        const profile = profilesById.get(member.id);
        const doodleIdx = doodleIdxFromNo(profile?.doodle_no);
        return profile ? {
          ...member,
          name: profile.nickname || member.name,
          ...(typeof doodleIdx === 'number' ? { doodleIdx } : {}),
          avatarUrl: profile.custom_photo_key ?? member.avatarUrl ?? null,
        } : member;
      }),
      pendingRequests: rawExtras.pendingRequests?.map((req) => {
        const profile = req.userId ? profilesById.get(req.userId) : undefined;
        const doodleIdx = doodleIdxFromNo(profile?.doodle_no);
        return profile ? {
          ...req,
          name: profile.nickname || req.name,
          ...(typeof doodleIdx === 'number' ? { doodleIdx } : {}),
          avatarUrl: profile.custom_photo_key ?? req.avatarUrl ?? null,
        } : req;
      }),
    } : null;

    const hostProf = profilesById.get(row.host_user_id);
    const serverMembers = Array.isArray(row.member_profiles) && row.member_profiles.length > 0
      ? row.member_profiles.map((mp) => {
          const prof = profilesById.get(mp.id);
          const campusMeta = [prof?.faculty ?? mp.faculty, prof?.grade ?? mp.grade].filter(Boolean).join(' ') || '在学生';
          const doodleIdx = doodleIdxFromNo(mp.doodle_no ?? prof?.doodle_no);
          const cleanRole = mp.role === 'manager' || mp.role === 'sub_manager' ? mp.role : (mp.id === row.host_user_id ? 'manager' : 'member');
          return {
            id: mp.id,
            name: (prof?.nickname?.trim() || mp.name?.trim() || 'メンバー'),
            ...(typeof doodleIdx === 'number' ? { doodleIdx } : {}),
            avatarUrl: mp.avatar_url ?? prof?.custom_photo_key ?? null,
            campusMeta,
            role: cleanRole as 'manager' | 'sub_manager' | 'member',
            verifiedLabel: '在学メール認証済',
            joinedAt: (row.created_at || new Date().toISOString()).slice(0, 10),
          };
        })
      : undefined;

    return mergeClubExtras(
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
        // This RPC field is built from active campus_group_members rows; stale extras.members must not inflate it.
        memberNames: Array.isArray(row.member_names) ? row.member_names : [],
        ...(serverMembers ? { members: serverMembers } : {}),
        hasAuthoritativeMembership: true,
        hostName: hostProf?.nickname?.trim() || row.host_name,
        hostUserId: row.host_user_id,
        ...(typeof doodleIdxFromNo(row.host_doodle_no ?? hostProf?.doodle_no) === 'number'
          ? { hostDoodleIdx: doodleIdxFromNo(row.host_doodle_no ?? hostProf?.doodle_no) }
          : {}),
        hostAvatarUrl: row.host_avatar_url ?? hostProf?.custom_photo_key ?? null,
        hostTrustTemp: row.host_score,
        joined: row.joined,
        isHost: row.host_user_id === viewerId,
        autoArchiveAt: row.auto_archive_at,
        autoArchiveHours: row.extras?.isPersistentClub === false ? 48 : 0,
        safetyCheckedIn: row.checked_in,
        ratedByMe: row.rated_by_me,
        archived: row.is_archived,
        reportCount: Number(row.report_count ?? 0),
        isBlinded: Boolean(row.is_blinded),
        messages: row.joined && row.last_message ? [mapMessageRow(row.last_message, viewerId, profilesById)] : [],
        createdAt: row.created_at,
      },
      extras
    );
  });
}

export async function fetchCampusGroupMessages(groupId: string, userId: string, cancellation: AbortSignal) {
  const client = supabase;
  if (!client) throw new Error('GROUP_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) => client.from('campus_group_messages')
    .select('id, sender_id, sender_name, body, is_safety_checkin, created_at')
    .eq('group_id', groupId).order('created_at', { ascending: false }).order('id', { ascending: false })
    .limit(120).abortSignal(signal), cancellation);
  if (error) throw error;
  const rows = (data ?? []) as LastMessageRow[];
  const senderIds = Array.from(new Set(rows.map((r) => r.sender_id).filter((id) => UUID_RE.test(id))));
  let profilesById = new Map<string, PublicProfileAvatarRow>();
  if (senderIds.length > 0) {
    try {
      const profileRes = await client.rpc('get_same_university_public_profiles', { p_user_ids: senderIds });
      profilesById = new Map(
        ((profileRes.data ?? []) as PublicProfileAvatarRow[]).map((profile) => [profile.id, profile])
      );
    } catch {
      // keep message fallback names/doodles when profile enrichment is unavailable
    }
  }
  const reactionMap = new Map<string, { counts: Record<string, number>; myReaction?: string }>();
  if (rows.length > 0 && UUID_RE.test(groupId)) {
    try {
      const rxRes = await client
        .from('message_reactions')
        .select('user_id, message_id, emoji')
        .eq('thread_id', groupId);
      if (!rxRes.error && Array.isArray(rxRes.data)) {
        for (const rx of rxRes.data as Array<{ user_id?: string | null; message_id?: string | null; emoji?: string | null }>) {
          const mid = rx.message_id ? String(rx.message_id) : '';
          const emoji = rx.emoji ? String(rx.emoji) : '';
          if (!mid || !emoji) continue;
          const entry = reactionMap.get(mid) ?? { counts: {} };
          entry.counts[emoji] = (entry.counts[emoji] ?? 0) + 1;
          if (rx.user_id === userId) {
            entry.myReaction = emoji;
          }
          reactionMap.set(mid, entry);
        }
      }
    } catch {
      // ignore reaction lookup fallback
    }
  }
  return sortMessagesChronologically(
    rows.reverse().map((row): CampusOpenChatMessage => {
      const mapped = mapMessageRow(row, userId, profilesById);
      const rx = reactionMap.get(mapped.id);
      if (!rx) return mapped;
      return {
        ...mapped,
        ...(Object.keys(rx.counts).length > 0 ? { reactions: rx.counts } : {}),
        ...(rx.myReaction ? { myReaction: rx.myReaction } : {}),
      };
    })
  );
}

export type GroupAction =
  | 'create'
  | 'join'
  | 'leave'
  | 'send'
  | 'check_in'
  | 'rate'
  | 'update_cover'
  | 'update_extras'
  | 'archive'
  | 'delete'
  | 'request_join'
  | 'approve_request'
  | 'reject_request'
  | 'kick_member';

function isRetryableGroupCreateError(error: unknown): boolean {
  const record = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const status = typeof record.status === 'number' ? record.status : 0;
  if (status >= 500 || status === 408 || status === 429) return true;
  if (status > 0) return false;
  const message = [record.message, record.details, record.code]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
    .toLowerCase();
  return (error instanceof DOMException && error.name === 'TimeoutError') ||
    record.name === 'TimeoutError' ||
    message.includes('failed to fetch') || message.includes('network') || message.includes('timeout') ||
    message.includes('connection refused') || message.includes('connection reset') ||
    message.includes('temporarily unavailable') || message.includes('econnreset') ||
    message.includes('econnrefused') || message.includes('socket hang up');
}

export async function updateCampusGroup(action: GroupAction, groupId: string, input: Record<string, unknown> = {}) {
  const client = supabase;
  if (!client) throw new Error('GROUP_AUTH_REQUIRED');
  const maxAttempts = action === 'create' ? 2 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const { error } = await withRequestTimeout(15_000, (signal) => client.rpc('mutate_campus_group', {
        p_action: action,
        p_group_id: groupId,
        p_input: input,
      }).abortSignal(signal));
      if (!error) break;
      if (attempt + 1 >= maxAttempts || !isRetryableGroupCreateError(error)) throw error;
    } catch (error) {
      if (attempt + 1 >= maxAttempts || !isRetryableGroupCreateError(error)) throw error;
    }
  }
  const decodedInputBody =
    typeof input.body === 'string' ? decodeRemoteChatBody(input.body) : null;
  if (action === 'send' && decodedInputBody?.extra.from !== 'system') {
    const rawFallback = typeof input.body === 'string' && !decodedInputBody ? input.body : '';
    void dispatchSocialPushEvent({
      eventType: 'group_chat',
      groupId,
      previewText: formatSocialChatPushPreview({
        text: decodedInputBody?.text ?? rawFallback,
        mediaType: decodedInputBody?.extra.mediaType,
        fileName: decodedInputBody?.extra.fileName,
        fallback: '',
      }),
    });
  } else if (action === 'join') {
    void dispatchSocialPushEvent({
      eventType: 'group_join',
      groupId,
    });
  } else if (action === 'approve_request') {
    const targetUserId =
      typeof input.target_user_id === 'string' && UUID_RE.test(input.target_user_id.trim())
        ? input.target_user_id.trim()
        : undefined;
    if (targetUserId) {
      void dispatchSocialPushEvent({
        eventType: 'group_approved',
        groupId,
        targetUserId,
      });
    }
  }
}

export async function deleteCampusGroup(groupId: string): Promise<void> {
  try {
    await updateCampusGroup('delete', groupId);
    return;
  } catch (error) {
    const raw = String((error as { message?: string } | null)?.message ?? error ?? '');
    if (!raw.includes('GROUP_INVALID_ACTION')) throw error;
    // Graceful fallback when remote DB has not yet applied the delete RPC migration:
    // mark soft-deleted in extras, archive the room, and leave active membership.
    await updateCampusGroup('update_extras', groupId, {
      deletedOverride: true,
      archivedOverride: true,
      recruitmentClosed: true,
    });
    await updateCampusGroup('archive', groupId);
    await updateCampusGroup('leave', groupId).catch(() => {});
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
    mediaUrls?: string[];
    mediaWidth?: number;
    mediaHeight?: number;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    voiceDurationSec?: number;
    replyToId?: string;
    replyPreview?: string;
  };
}): Promise<{ ok: boolean; error?: string }> {
  const chunks = partitionMediaUrlsForEnvelopeLimit(
    params.text.trim(),
    params.extra,
    OPEN_CHAT_BODY_LIMIT
  );
  try {
    for (let i = 0; i < chunks.length; i++) {
      const msgId = i === 0 ? params.messageId : crypto.randomUUID();
      await updateCampusGroup('send', params.groupId, {
        body: chunks[i].encoded,
        message_id: msgId,
      });
    }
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

export async function reportCampusGroup(
  groupId: string
): Promise<{ reportCount: number; isBlinded: boolean }> {
  const client = supabase;
  if (!client) throw new Error('GROUP_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) =>
    client.rpc('report_campus_group', { p_group_id: groupId }).abortSignal(signal)
  );
  if (error) throw error;
  void triggerAdminAlertPush({ eventKind: 'group_report', targetId: groupId });
  const row = (data ?? {}) as { report_count?: number; is_blinded?: boolean };
  return {
    reportCount: Number(row.report_count ?? 1),
    isBlinded: Boolean(row.is_blinded),
  };
}

export function subscribeCampusGroupRealtime(params: {
  groupId: string;
  userId?: string | null;
  onMessagesChanged: (senderId?: string) => void;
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
        (payload) => {
          const senderId = (payload?.new as { sender_id?: string } | undefined)?.sender_id;
          params.onMessagesChanged(senderId);
        }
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
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'message_reactions', filter: `thread_id=eq.${params.groupId}` },
        () => params.onMessagesChanged()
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

  let lastTypingSentAt = 0;
  let lastTypingState = false;
  return {
    sendTyping: (senderName: string, isTyping: boolean) => {
      if (!activeChannel) return;
      const now = Date.now();
      if (isTyping && lastTypingState && now - lastTypingSentAt < 1500) return;
      if (!isTyping && !lastTypingState) return;
      lastTypingState = isTyping;
      lastTypingSentAt = now;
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
  requireRemoteUrl = false,
  options?: {
    label?: string;
    purpose?: MediaPurpose;
    mode?: MediaQualityMode;
    pathPrefix?: string;
  }
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const targetLabel = options?.label ?? '代表画像';
  const purpose: MediaPurpose = options?.purpose ?? 'board';
  const mode: MediaQualityMode = purpose === 'avatar' ? 'standard' : (options?.mode ?? 'standard');
  const pathPrefix = options?.pathPrefix ?? 'group_cover';

  const check = await verifyAndResolveImageBlob(file, file.name);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  if (file.size <= 0) {
    return { ok: false, error: '空の画像ファイルは登録できません。' };
  }
  if (file.size > MAX_COVER_FILE_BYTES) {
    return { ok: false, error: '画像サイズは20MB以下にしてください。' };
  }

  let normalizedFile: File = file;
  try {
    normalizedFile = await prepareBrowserRenderableImageFile(file);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error && err.message ? err.message : 'この画像形式を読み込めませんでした。別の画像をお試しください。',
    };
  }

  let uploadBlob: Blob = normalizedFile;
  let uploadExt = check.mime.includes('png') ? 'png' : check.mime.includes('webp') ? 'webp' : 'jpg';
  let preprocessed: ProcessedImageResult | undefined;
  try {
    const processed = await processImageForUpload(normalizedFile, purpose, mode);
    preprocessed = processed;
    uploadBlob = processed.blob;
    uploadExt = processed.ext;
  } catch {
    // Non-destructive fallback to original blob only if already a direct JPEG/PNG/WebP under server cap
  }

  const uploadType = uploadBlob.type.toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(uploadType)) {
    return { ok: false, error: '画像をJPG・PNG・WebPに変換できませんでした。別の形式の画像をお試しください。' };
  }

  const canUploadRemote = Boolean(isSupabaseConfigured && supabase && userId && UUID_RE.test(userId));
  if (canUploadRemote && supabase && userId) {
    let workerFailure = '';
    try {
      const hybrid = await uploadImageHybrid({
        file: uploadBlob,
        purpose,
        mode,
        preprocessed,
      });
      if (hybrid.ok && hybrid.publicUrl) {
        return { ok: true, url: hybrid.publicUrl };
      }
      if (hybrid.nsfwBlocked) {
        return { ok: false, error: hybrid.error || NSFW_BLOCKED_MESSAGE_JA };
      }
      if (hybrid.processed?.blob) {
        uploadBlob = hybrid.processed.blob;
        uploadExt = hybrid.processed.ext;
      }
      workerFailure = hybrid.error ?? '';
    } catch (error) {
      // Fall through to Supabase Storage bucket upload
      workerFailure = error instanceof Error ? error.message : String(error);
    }

    // The public Storage fallback bucket has a 5 MB object limit.
    if (uploadBlob.size > 5 * 1024 * 1024) {
      return { ok: false, error: '画像を圧縮してもサーバーの保存上限を超えています。小さい画像をお試しください。' };
    }

    const objectPath = `${userId}/${pathPrefix}_${Date.now()}.${uploadExt}`;
    let storageFailure = '';
    try {
      const { error } = await supabase.storage
        .from('post-images')
        .upload(objectPath, uploadBlob, {
          upsert: true,
          contentType: uploadBlob.type || 'image/webp',
        });
      if (!error) {
        const mod = await moderatePublicImageUpload({
          purpose,
          blob: uploadBlob,
          contentType: uploadBlob.type || 'image/webp',
          storageBucket: 'post-images',
          storagePath: objectPath,
        });
        if (mod.isNsfw) {
          await supabase.storage.from('post-images').remove([objectPath]).catch(() => {});
          return { ok: false, error: mod.error || NSFW_BLOCKED_MESSAGE_JA };
        }
        const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
        if (data?.publicUrl) {
          return { ok: true, url: data.publicUrl };
        }
        storageFailure = 'PUBLIC_URL_MISSING';
      } else {
        storageFailure = error.message;
      }
    } catch (error) {
      storageFailure = error instanceof Error ? error.message : String(error);
    }

    if (requireRemoteUrl) {
      const normalizedFailure = `${workerFailure} ${storageFailure}`.toLowerCase();
      if (normalizedFailure.includes('row-level security') || normalizedFailure.includes('not authorized')) {
        return { ok: false, error: '画像の保存権限を確認できませんでした。ログイン状態を更新して再試行してください。' };
      }
      if (normalizedFailure.includes('mime') || normalizedFailure.includes('content type')) {
        return { ok: false, error: 'この画像形式はサーバーで保存できません。JPG・PNG・WebPをお試しください。' };
      }
      if (normalizedFailure.includes('payload too large') || normalizedFailure.includes('file size')) {
        return { ok: false, error: '画像がサーバーの上限を超えました。小さい画像をお試しください。' };
      }
      return { ok: false, error: `${targetLabel}のアップロードに失敗しました。通信環境を確認して再試行してください。` };
    }
  }

  if (requireRemoteUrl) {
    return { ok: false, error: `${targetLabel}を保存するにはログインが必要です。` };
  }

  try {
    const dataUrl = await blobToDataUrl(uploadBlob);
    return { ok: true, url: dataUrl };
  } catch {
    return { ok: false, error: '画像の読み込みに失敗しました。別の画像でお試しください。' };
  }
}

const GROUP_ERRORS: Record<string, string> = {
  GROUP_AUTH_REQUIRED: '大学アカウントでログインし、大学プロフィール設定を完了してください。',
  GROUP_NOT_FOUND: 'この募集は見つかりませんでした。',
  GROUP_GENDER_REQUIRED: '同性限定の募集にはマイコマ友プロフィールで性別の設定が必要です。',
  GROUP_GENDER_MISMATCH: 'この募集は同性限定のため参加条件が一致しません。',
  GROUP_APPROVAL_REQUIRED: 'このグループは承認制です。参加申請を送信してください。',
  GROUP_RECRUITMENT_CLOSED: '現在このグループは新規募集を停止しています。',
  GROUP_MEMBER_NOT_FOUND: '対象のメンバーまたは申請が見つかりませんでした。',
  GROUP_CANNOT_KICK_HOST: 'グループ作成者は退出させることができません。',
  GROUP_JOIN_FORBIDDEN: 'この募集の参加条件を満たしていません。',
  GROUP_ARCHIVED: 'この募集はアーカイブ済みです。',
  GROUP_FULL: 'この募集は定員に達しています。',
  GROUP_JOIN_REQUIRED: '先に募集に参加してください。',
  GROUP_SELF_RATING: 'ご自身の募集は評価できません。',
  GROUP_INVALID_FEEDBACK: '評価内容を確認して、もう一度お試しください。',
  GROUP_HOST_ONLY: 'この操作はマネージャー（作成者）のみ行えます。',
  GROUP_INVALID_COVER: '代表画像のURL形式が正しくありません。',
  GROUP_INVALID_ACTION: 'グループ機能のサーバー設定が未完了です。管理者にお知らせください。',
};

export function campusGroupError(error: unknown): string {
  const record = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const details = [record.message, record.details, record.hint, record.code]
    .filter((value): value is string => typeof value === 'string')
    .join(' ');
  const groupCode = details.match(/GROUP_[A-Z_]+/)?.[0];
  if (groupCode && GROUP_ERRORS[groupCode]) return GROUP_ERRORS[groupCode];

  const normalized = details.toLowerCase();
  if (normalized.includes('timeout') || normalized.includes('timed out')) {
    return 'サーバーの応答が時間切れになりました。通信状態を確認して再試行してください。';
  }
  if (normalized.includes('failed to fetch') || normalized.includes('networkerror') || normalized.includes('network request failed') || normalized.includes('connection refused') || normalized.includes('connection reset') || normalized.includes('econnreset') || normalized.includes('econnrefused')) {
    return 'サーバーに接続できませんでした。ネットワーク接続を確認して再試行してください。';
  }
  if (normalized.includes('campus_groups_mixed_min_3') || normalized.includes('campus_groups_max_members_check')) {
    return '参加人数の設定が正しくありません。定員を確認して再試行してください。';
  }
  if (record.code === '23514') {
    return '入力内容がサーバーの条件を満たしていません。タイトル・説明・参加人数を確認してください。';
  }
  if (normalized.includes('campus_groups_category_check')) {
    return 'この募集カテゴリはサーバーで未対応です。アプリを更新して再試行してください。';
  }
  if (normalized.includes('42501') || normalized.includes('row-level security')) {
    return 'この操作を保存する権限がありません。大学アカウントでログインし直してください。';
  }
  if (normalized.includes('42p01') || normalized.includes('42883') || normalized.includes('does not exist')) {
    return 'グループ機能のサーバー更新が必要です。管理者にお知らせください。';
  }
  return 'サーバーがグループを保存できませんでした。入力内容を確認し、通信状態を確認して再試行してください。';
}
