/**
 * KakaoTalk-style App Uninstall / Reinstall Chat Retention Policy
 *
 * Pure helpers (zero external runtime imports so Node 26 tests + Next.js share 100% logic):
 * - Existing installed device / app update:
 *     Preserves all local IndexedDB history and rooms (`anchorMs = 0`).
 * - Fresh install / uninstall -> reinstall / clean re-login:
 *     Sets a per-user device anchor (`komanavi_chat_device_anchor_v1_<uid>` = nowMs):
 *       1. Official university notice channel (`公式・通知`): always kept (governed by installAnchorIso).
 *       2. Group chats (`サークル`): room ALWAYS stays in the list; pre-reinstall read messages are
 *          omitted, while <=3d unread incoming messages + post-reinstall messages are delivered.
 *          When prior server history existed but was cleared by reinstall, adds a 1-line system divider.
 *       3. 1:1 DMs (`友だち`) & KomaTomo 1:1 threads:
 *          - Withdrawn peers (`peerWithdrawn === true`) with no post-reinstall messages: dropped.
 *          - Active anonymous Flea Market DMs (`フリマ: ...`): kept if active within 7 days or unread.
 *          - Regular 1:1 DMs: kept ONLY if >=1 retained message (<=3d unread incoming OR post-reinstall)
 *            or created at/after `anchorMs`; otherwise hidden from the list (DB membership stays intact
 *            so any future incoming message or re-initiated DM seamlessly resurfaces the room).
 *       4. Explicitly left/deleted rooms are already removed from DB (`chat_members`/`komatomo_threads`),
 *          so they never return after reinstall.
 */

export const CHAT_DEVICE_ANCHOR_PREFIX = 'komanavi_chat_device_anchor_v1_';
export const KAKAO_UNREAD_CATCHUP_WINDOW_MS = 3 * 24 * 60 * 60 * 1000; // 3 days
export const KAKAO_FLEA_ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const EXISTING_INSTALL_GRACE_MS = 5 * 60 * 1000; // 5 minutes
export const REINSTALL_HISTORY_CLEARED_TEXT = '再インストール前のトーク履歴は表示されません';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function sanitizeUserScope(userId: string): string {
  return String(userId ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'guest';
}

export function getChatDeviceAnchorStorageKey(userId: string): string {
  return `${CHAT_DEVICE_ANCHOR_PREFIX}${sanitizeUserScope(userId)}`;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function parseIsoMs(iso?: string | number | null): number {
  if (typeof iso === 'number') return Number.isFinite(iso) ? iso : Number.NaN;
  if (!iso || typeof iso !== 'string') return Number.NaN;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

/**
 * Returns the chat sync anchor timestamp (ms) for this device + account:
 * - `0` means an existing installation upgraded to this version (preserve full history).
 * - `> 0` means a fresh install / reinstall / clean login at that epoch ms.
 */
export function getOrInitChatDeviceAnchorMs(
  userId: string,
  options?: { storage?: StorageLike | null; nowMs?: number }
): number {
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) return 0;
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  if (!storage) return 0;

  const key = getChatDeviceAnchorStorageKey(cleanUid);
  const nowMs = options?.nowMs ?? Date.now();
  try {
    const existingRaw = storage.getItem(key);
    if (existingRaw !== null && existingRaw.trim() !== '') {
      const parsed = Number(existingRaw);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }

    // Detect an existing app install receiving an app update (must NEVER lose prior chats):
    const scope = sanitizeUserScope(cleanUid);
    const hasLocalHotCache =
      storage.getItem(`komanavi_chat_hot_v1_dm_${scope}`) !== null ||
      storage.getItem(`komanavi_chat_hot_v1_koma_${scope}`) !== null;
    const firstInstallIso = storage.getItem('komanavi_first_install_at');
    const firstInstallMs = parseIsoMs(firstInstallIso);
    const isOlderExistingInstall =
      Number.isFinite(firstInstallMs) && nowMs - firstInstallMs > EXISTING_INSTALL_GRACE_MS;

    const resolvedAnchor = hasLocalHotCache || isOlderExistingInstall ? 0 : nowMs;
    storage.setItem(key, String(resolvedAnchor));
    return resolvedAnchor;
  } catch {
    return 0;
  }
}

export function clearChatDeviceAnchor(
  userId?: string | null,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    if (userId && userId.trim()) {
      storage.removeItem(getChatDeviceAnchorStorageKey(userId));
    }
  } catch {
    // ignore storage errors
  }
}

export interface PolicyMessageLike {
  id?: string;
  from: 'me' | 'them' | 'system';
  text?: string;
  time: string;
  createdAtIso?: string | null;
}

export function filterMessagesForDeviceAnchor<M extends PolicyMessageLike>(params: {
  messages: readonly M[];
  anchorMs: number;
  myLastReadAtMs?: number;
  isAnonFleaRoom?: boolean;
  nowMs?: number;
}): M[] {
  const { messages, anchorMs, myLastReadAtMs = 0, isAnonFleaRoom = false } = params;
  if (anchorMs <= 0 || messages.length === 0) return [...messages];

  const unreadFloorMs = anchorMs - KAKAO_UNREAD_CATCHUP_WINDOW_MS;
  const fleaFloorMs = anchorMs - KAKAO_FLEA_ACTIVE_WINDOW_MS;

  return messages.filter((msg) => {
    const msgMs = parseIsoMs(msg.createdAtIso);
    if (!Number.isFinite(msgMs)) return true;

    // 1. Any message created at/after this device install/reinstall is always kept
    if (msgMs >= anchorMs) return true;

    // 2. KakaoTalk 3-day undelivered unread catch-up buffer (incoming unread from peer)
    if (msg.from === 'them' && msgMs > myLastReadAtMs && msgMs >= unreadFloorMs) {
      return true;
    }

    // 3. Active anonymous Flea Market trade context (within 7 days of reinstall)
    if (isAnonFleaRoom && msgMs >= fleaFloorMs) {
      return true;
    }

    return false;
  });
}

export interface PolicyDmRoomInput<M extends PolicyMessageLike> {
  id: string;
  category: '友だち' | 'サークル' | '公式・通知';
  name: string;
  peerWithdrawn?: boolean;
  unread: boolean;
  lastMessageAt?: number | string;
  messages: M[];
}

export interface PolicyDmRoomMeta {
  createdAtIso?: string | null;
  myLastReadAtMs?: number;
  isAnonFleaRoom?: boolean;
}

export function applyKakaoReinstallDmPolicy<
  M extends PolicyMessageLike,
  T extends PolicyDmRoomInput<M>
>(params: {
  threads: readonly T[];
  metaByRoomId: ReadonlyMap<string, PolicyDmRoomMeta>;
  anchorMs: number;
  nowMs?: number;
}): T[] {
  const { threads, metaByRoomId, anchorMs } = params;
  if (anchorMs <= 0) return [...threads];

  const kept: T[] = [];
  for (const thread of threads) {
    // 1. Official university notice channel always remains
    if (thread.category === '公式・通知') {
      kept.push(thread);
      continue;
    }

    const meta = metaByRoomId.get(thread.id);
    const myLastReadAtMs = meta?.myLastReadAtMs ?? 0;
    const isAnonFleaRoom = Boolean(meta?.isAnonFleaRoom);
    const roomCreatedMs = parseIsoMs(meta?.createdAtIso);
    const rawCount = thread.messages.length;

    const retainedMessages = filterMessagesForDeviceAnchor({
      messages: thread.messages,
      anchorMs,
      myLastReadAtMs,
      isAnonFleaRoom,
    });

    const hasUnreadRetained = retainedMessages.some((m) => {
      if (m.from !== 'them') return false;
      const ms = parseIsoMs(m.createdAtIso);
      return Number.isFinite(ms) && ms > myLastReadAtMs;
    });

    // 2. Group chats (`サークル`): KakaoTalk ALWAYS keeps the room in the list,
    //    with pre-reinstall read history cleared + optional 1-line system divider.
    if (thread.category === 'サークル') {
      const nextMessages: M[] =
        retainedMessages.length > 0
          ? retainedMessages
          : rawCount > 0
            ? [
                {
                  id: `sys_reinstall_${thread.id}`,
                  from: 'system',
                  text: REINSTALL_HISTORY_CLEARED_TEXT,
                  time: '',
                  createdAtIso: new Date(anchorMs).toISOString(),
                } as unknown as M,
              ]
            : [];
      kept.push({
        ...thread,
        unread: hasUnreadRetained,
        messages: nextMessages,
      });
      continue;
    }

    // 3. 1:1 DM (`友だち`):
    //    - Withdrawn peer room with no post-reinstall activity is dropped on reinstall.
    if (thread.peerWithdrawn) {
      const hasPostReinstallMsg = retainedMessages.some((m) => {
        const ms = parseIsoMs(m.createdAtIso);
        return Number.isFinite(ms) && ms >= anchorMs;
      });
      if (!hasPostReinstallMsg) continue;
    }

    //    - Keep 1:1 DM only if it has retained messages (<=3d unread, <=7d active Flea,
    //      or post-reinstall) OR was newly created at/after reinstall.
    const createdAfterAnchor = Number.isFinite(roomCreatedMs) && roomCreatedMs >= anchorMs;
    if (retainedMessages.length === 0 && !createdAfterAnchor) {
      continue;
    }

    kept.push({
      ...thread,
      unread: hasUnreadRetained,
      messages: retainedMessages,
    });
  }

  return kept;
}

export interface PolicyKomaThreadInput<M extends PolicyMessageLike> {
  id: string;
  peerWithdrawn?: boolean;
  unread: boolean;
  messages: M[];
}

export function applyKakaoReinstallKomaPolicy<
  M extends PolicyMessageLike,
  T extends PolicyKomaThreadInput<M>
>(params: {
  threads: readonly T[];
  createdAtByThreadId?: ReadonlyMap<string, string | null | undefined>;
  myLastReadAtByThreadId?: ReadonlyMap<string, number>;
  anchorMs: number;
}): T[] {
  const { threads, createdAtByThreadId, myLastReadAtByThreadId, anchorMs } = params;
  if (anchorMs <= 0) return [...threads];

  const kept: T[] = [];
  for (const thread of threads) {
    const myLastReadAtMs = myLastReadAtByThreadId?.get(thread.id) ?? 0;
    const createdMs = parseIsoMs(createdAtByThreadId?.get(thread.id));
    const retainedMessages = filterMessagesForDeviceAnchor({
      messages: thread.messages,
      anchorMs,
      myLastReadAtMs,
    });

    if (thread.peerWithdrawn) {
      const hasPostReinstallMsg = retainedMessages.some((m) => {
        const ms = parseIsoMs(m.createdAtIso);
        return Number.isFinite(ms) && ms >= anchorMs;
      });
      if (!hasPostReinstallMsg) continue;
    }

    const createdAfterAnchor = Number.isFinite(createdMs) && createdMs >= anchorMs;
    if (retainedMessages.length === 0 && !createdAfterAnchor) {
      continue;
    }

    const hasUnreadRetained = retainedMessages.some((m) => {
      if (m.from !== 'them') return false;
      const ms = parseIsoMs(m.createdAtIso);
      return Number.isFinite(ms) && ms > myLastReadAtMs;
    });

    kept.push({
      ...thread,
      unread: hasUnreadRetained,
      messages: retainedMessages,
    });
  }
  return kept;
}
