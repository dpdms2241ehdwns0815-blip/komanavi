/**
 * KomaNavi Mini Board (ミニ板) Domain Logic
 *
 * Clean, operator-approved student sub-board system designed for KomaNavi:
 * - Visibility ('public' search-discoverable | 'private' invite/member-only)
 * - Optional member-only posting / viewing gate controllable by the manager
 * - Operator approval queue before public listing
 * - Zero external imports so Node 26 unit tests verify every invariant directly
 */

export const MINI_BOARD_NAME_MAX_LEN = 16;
export const MINI_BOARD_DESC_MAX_LEN = 200;
export const MINI_BOARD_SLUG_MAX_LEN = 24;
export const MINI_BOARD_REASON_MAX_LEN = 120;

export const MINI_BOARD_CATEGORIES = [
  '学部・ゼミ',
  '授業・試験',
  'サークル',
  '趣味・交流',
  '就活・キャリア',
  '学食・暮らし',
  'その他',
] as const;

export type MiniBoardCategory = (typeof MINI_BOARD_CATEGORIES)[number];
export type MiniBoardVisibility = 'public' | 'private';
export type MiniBoardRequestStatus = 'pending' | 'approved' | 'rejected';

export interface MiniBoardApplicationDraft {
  visibility: MiniBoardVisibility | null;
  memberOnly: boolean;
  privateMemberView?: boolean;
  agreedGuideline: boolean;
  name: string;
  description: string;
  slug?: string;
  category: string;
  reason: string;
}

export interface MiniBoardApplicationRecord {
  id: string;
  universityName: string;
  applicantId: string;
  applicantName: string;
  visibility: MiniBoardVisibility;
  memberOnly: boolean;
  privateMemberView: boolean;
  name: string;
  description: string;
  slug: string;
  category: string;
  reason: string;
  status: MiniBoardRequestStatus;
  rejectReason?: string;
  createdAt: string;
  reviewedAt?: string;
  boardId?: string;
}

export interface MiniBoardMetaRecord {
  boardId?: string;
  name: string;
  slug: string;
  description: string;
  category: string;
  visibility: MiniBoardVisibility;
  memberOnly: boolean;
  privateMemberView: boolean;
  managerId: string;
  managerName: string;
  subManagerIds: string[];
  subManagerNames?: string[];
  pinnedNoticePostId?: string | null;
  bannedAuthorNames?: string[];
  memberIds: string[];
  pendingMemberRequests: Array<{
    userId: string;
    name: string;
    faculty?: string;
    requestedAt: string;
  }>;
  createdAt: string;
}

const RESERVED_MINI_SLUGS = new Set([
  'admin',
  'official',
  'mini',
  'nandemo',
  'shinsei',
  'rishuu',
  'circle',
  'furima',
  'ryugakusei',
  'shukatsu',
  'baito',
  'otoshimono',
  'unei',
]);

export function normalizeMiniBoardSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MINI_BOARD_SLUG_MAX_LEN);
}

export function generateMiniBoardSlug(seed = ''): string {
  const base = normalizeMiniBoardSlug(seed);
  if (base.length >= 3 && !RESERVED_MINI_SLUGS.has(base)) return base;
  return `mini-${Date.now().toString(36).slice(-6)}`;
}

export function formatMiniBoardDisplayPath(slug: string): string {
  return `https://komanavi.app/?mini=${normalizeMiniBoardSlug(slug)}`;
}

export function validateMiniBoardApplication(params: {
  draft: MiniBoardApplicationDraft;
  existingBoards: Array<{ name: string; slug?: string }>;
  existingApplications: MiniBoardApplicationRecord[];
}): { ok: true; cleanSlug: string; cleanName: string } | { ok: false; error: string } {
  const { draft, existingBoards, existingApplications } = params;

  if (draft.visibility !== 'public' && draft.visibility !== 'private') {
    return { ok: false, error: '公開設定を選択してください。' };
  }

  const cleanName = draft.name.trim();
  if (!cleanName) {
    return { ok: false, error: 'ミニ板のタイトルを入力してください。' };
  }
  if (Array.from(cleanName).length > MINI_BOARD_NAME_MAX_LEN) {
    return { ok: false, error: `タイトルは${MINI_BOARD_NAME_MAX_LEN}文字以内で入力してください。` };
  }

  const cleanDesc = draft.description.trim();
  if (Array.from(cleanDesc).length > MINI_BOARD_DESC_MAX_LEN) {
    return { ok: false, error: `紹介・説明は${MINI_BOARD_DESC_MAX_LEN}文字以内で入力してください。` };
  }

  if (!draft.category.trim()) {
    return { ok: false, error: 'カテゴリーを選択してください。' };
  }

  const cleanReason = draft.reason.trim();
  if (!cleanReason) {
    return { ok: false, error: '申請理由を入力してください。' };
  }
  if (Array.from(cleanReason).length > MINI_BOARD_REASON_MAX_LEN) {
    return { ok: false, error: `申請理由は${MINI_BOARD_REASON_MAX_LEN}文字以内で入力してください。` };
  }

  if (!draft.agreedGuideline) {
    return { ok: false, error: 'コミュニティガイドラインへの同意が必要です。' };
  }

  const candidateSlug = draft.slug?.trim()
    ? normalizeMiniBoardSlug(draft.slug)
    : generateMiniBoardSlug(cleanName);
  const cleanSlug = candidateSlug.length >= 2 && !RESERVED_MINI_SLUGS.has(candidateSlug)
    ? candidateSlug
    : `mini-${Date.now().toString(36)}`;

  const nameTaken =
    existingBoards.some((b) => b.name.trim().toLowerCase() === cleanName.toLowerCase()) ||
    existingApplications.some(
      (a) => a.status !== 'rejected' && a.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
  if (nameTaken) {
    return { ok: false, error: '同じタイトルの掲示板がすでに存在または申請中です。' };
  }

  return { ok: true, cleanSlug, cleanName };
}

export function canRenameMiniBoard(
  meta: Pick<MiniBoardMetaRecord, 'managerId'>,
  actorId: string
): { allowed: boolean; reason?: string } {
  if (!actorId || meta.managerId !== actorId) {
    return { allowed: false, reason: 'タイトルの変更はマネージャーのみ行えます。' };
  }
  return { allowed: true };
}

export function isMiniBoardMember(
  meta: Pick<MiniBoardMetaRecord, 'managerId' | 'subManagerIds' | 'memberIds'> | undefined,
  actorId?: string | null
): boolean {
  if (!meta || !actorId) return false;
  return (
    meta.managerId === actorId ||
    meta.subManagerIds.includes(actorId) ||
    meta.memberIds.includes(actorId)
  );
}

export function canViewMiniBoardInSearch(
  meta: Pick<MiniBoardMetaRecord, 'visibility' | 'managerId' | 'subManagerIds' | 'memberIds'> | undefined,
  actorId?: string | null,
  isMaster = false
): boolean {
  if (!meta || meta.visibility === 'public') return true;
  if (isMaster) return true;
  return isMiniBoardMember(meta, actorId);
}

export function canReadMiniBoardPosts(
  meta: Pick<MiniBoardMetaRecord, 'visibility' | 'memberOnly' | 'privateMemberView' | 'managerId' | 'subManagerIds' | 'memberIds'> | undefined,
  actorId?: string | null,
  isMaster = false
): boolean {
  if (!meta) return true;
  if (isMaster) return true;
  if (meta.visibility === 'public') return true;
  if (meta.memberOnly && meta.privateMemberView) {
    return isMiniBoardMember(meta, actorId);
  }
  return true;
}

export function getMiniBoardRole(
  meta: Pick<MiniBoardMetaRecord, 'managerId' | 'managerName' | 'subManagerIds' | 'subManagerNames'> | undefined,
  actorId?: string | null,
  actorName?: string | null
): 'manager' | 'sub_manager' | null {
  if (!meta) return null;
  const cleanId = (actorId ?? '').trim();
  const cleanName = (actorName ?? '').trim();
  if ((cleanId && meta.managerId === cleanId) || (cleanName && meta.managerName === cleanName)) {
    return 'manager';
  }
  if (
    (cleanId && meta.subManagerIds.includes(cleanId)) ||
    (cleanName && (meta.subManagerNames ?? []).includes(cleanName))
  ) {
    return 'sub_manager';
  }
  return null;
}

export function canPostInMiniBoard(
  meta: Pick<MiniBoardMetaRecord, 'memberOnly' | 'managerId' | 'subManagerIds' | 'memberIds' | 'bannedAuthorNames'> | undefined,
  actorId?: string | null,
  isMaster = false,
  actorName?: string | null
): boolean {
  if (!meta) return true;
  if (
    !isMaster &&
    actorName &&
    (meta.bannedAuthorNames ?? []).includes(actorName.trim())
  ) {
    return false;
  }
  if (!meta.memberOnly) return true;
  if (isMaster) return true;
  return isMiniBoardMember(meta, actorId);
}

const MINI_REQ_KEY_PREFIX = 'komanavi_mini_board_requests_v1_';
const MINI_META_KEY_PREFIX = 'komanavi_mini_board_meta_v1_';
export const MINI_BOARD_SYNC_EVENT = 'komanavi-mini-boards-updated';

export function loadMiniBoardApplications(universityName: string): MiniBoardApplicationRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${MINI_REQ_KEY_PREFIX}${universityName}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MiniBoardApplicationRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveMiniBoardApplications(universityName: string, rows: MiniBoardApplicationRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${MINI_REQ_KEY_PREFIX}${universityName}`, JSON.stringify(rows));
    window.dispatchEvent(new CustomEvent(MINI_BOARD_SYNC_EVENT, { detail: { universityName } }));
  } catch {
    // ignore storage quota errors
  }
}

export function loadMiniBoardMetaMap(universityName: string): Record<string, MiniBoardMetaRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${MINI_META_KEY_PREFIX}${universityName}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, MiniBoardMetaRecord>)
      : {};
  } catch {
    return {};
  }
}

export function saveMiniBoardMetaMap(universityName: string, map: Record<string, MiniBoardMetaRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${MINI_META_KEY_PREFIX}${universityName}`, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent(MINI_BOARD_SYNC_EVENT, { detail: { universityName } }));
  } catch {
    // ignore storage quota errors
  }
}

export function loadAllMiniBoardApplications(): MiniBoardApplicationRecord[] {
  if (typeof window === 'undefined') return [];
  const all: MiniBoardApplicationRecord[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(MINI_REQ_KEY_PREFIX)) continue;
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object' && typeof item.id === 'string') {
            all.push(item as MiniBoardApplicationRecord);
          }
        }
      }
    }
  } catch {
    return all;
  }
  return all.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export const MINI_BOARD_TICKET_PREFIX = '[MINI_BOARD_REQUEST] ';

export function encodeMiniBoardTicketDetail(record: MiniBoardApplicationRecord): string {
  return `${MINI_BOARD_TICKET_PREFIX}${JSON.stringify(record)}`;
}

export function parseMiniBoardTicketDetail(detail?: string | null): MiniBoardApplicationRecord | null {
  if (!detail || !detail.startsWith(MINI_BOARD_TICKET_PREFIX)) return null;
  try {
    const parsed = JSON.parse(detail.slice(MINI_BOARD_TICKET_PREFIX.length));
    if (parsed && typeof parsed === 'object' && typeof parsed.id === 'string' && typeof parsed.name === 'string') {
      return parsed as MiniBoardApplicationRecord;
    }
  } catch {
    return null;
  }
  return null;
}
