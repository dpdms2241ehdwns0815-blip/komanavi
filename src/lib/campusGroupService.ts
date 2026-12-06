import type { CampusGroupRoom, CampusOpenChatMessage } from '@/lib/campusGroups';
import { withRequestTimeout } from '@/lib/requestTimeout';
import { supabase } from '@/lib/supabase';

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
};

export async function fetchCampusGroups(universityName: string, viewerId: string, cancellation?: AbortSignal, groupId?: string) {
  const client = supabase;
  if (!client) throw new Error('GROUP_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) =>
    client.rpc('list_campus_groups', { p_group_id: groupId ?? null }).abortSignal(signal), cancellation);
  if (error) throw error;
  return ((data ?? []) as GroupRow[]).map((row): CampusGroupRoom => ({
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
    memberNames: row.member_names,
    hostName: row.host_name,
    hostTrustTemp: row.host_score,
    joined: row.joined,
    isHost: row.host_user_id === viewerId,
    autoArchiveAt: row.auto_archive_at,
    autoArchiveHours: 48,
    safetyCheckedIn: row.checked_in,
    ratedByMe: row.rated_by_me,
    archived: row.is_archived,
    messages: [],
    createdAt: row.created_at,
  }));
}

const japanTime = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' });

export async function fetchCampusGroupMessages(groupId: string, userId: string, cancellation: AbortSignal) {
  const client = supabase;
  if (!client) throw new Error('GROUP_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) => client.from('campus_group_messages')
    .select('id, sender_id, sender_name, body, is_safety_checkin, created_at')
    .eq('group_id', groupId).order('created_at', { ascending: false }).order('id', { ascending: false })
    .limit(100).abortSignal(signal), cancellation);
  if (error) throw error;
  return (data ?? []).reverse().map((row): CampusOpenChatMessage => ({
    id: row.id,
    senderName: row.sender_name,
    senderMeta: row.is_safety_checkin ? '安全チェックイン' : '',
    text: row.body,
    time: japanTime.format(new Date(row.created_at)),
    isMe: row.sender_id === userId,
  }));
}

type GroupAction = 'create' | 'join' | 'leave' | 'send' | 'check_in' | 'rate';

export async function updateCampusGroup(action: GroupAction, groupId: string, input: Record<string, string | number> = {}) {
  const client = supabase;
  if (!client) throw new Error('GROUP_AUTH_REQUIRED');
  const { error } = await withRequestTimeout(15_000, (signal) => client.rpc('mutate_campus_group', {
    p_action: action,
    p_group_id: groupId,
    p_input: input,
  }).abortSignal(signal));
  if (error) throw error;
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
};

export function campusGroupError(error: unknown): string {
  const code = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
  return GROUP_ERRORS[code] ?? '募集・オープンチャットの通信に失敗しました。時間をおいて再試行してください。';
}
