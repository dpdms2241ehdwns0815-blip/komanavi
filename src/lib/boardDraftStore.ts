/**
 * Multi-Draft Persistence Store for Board Post Composer.
 * Stores up to 10 saved board post drafts per account/university scope in localStorage.
 * Pure & browser-safe (gracefully no-ops in SSR/Node tests when storage is omitted).
 */

export interface SavedBoardDraft {
  id: string;
  board: string;
  title: string;
  body: string;
  courseTag: string;
  embedUrl: string;
  anon: boolean;
  updatedAtMs: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const BOARD_DRAFTS_KEY_PREFIX = 'kn.boardDrafts.v1:';
export const MAX_SAVED_BOARD_DRAFTS = 10;

function resolveStorage(custom?: StorageLike | null): StorageLike | null {
  if (custom) return custom;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function buildBoardDraftStorageKey(scope: string): string {
  const clean = (scope || 'default').replace(/[^a-zA-Z0-9._:-]/g, '_').slice(0, 80);
  return `${BOARD_DRAFTS_KEY_PREFIX}${clean}`;
}

export function listSavedBoardDrafts(
  scope: string,
  storage?: StorageLike | null
): SavedBoardDraft[] {
  const st = resolveStorage(storage);
  if (!st) return [];
  try {
    const raw = st.getItem(buildBoardDraftStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedBoardDraft =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.board === 'string' &&
          typeof item.title === 'string' &&
          typeof item.body === 'string' &&
          typeof item.updatedAtMs === 'number'
      )
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .slice(0, MAX_SAVED_BOARD_DRAFTS);
  } catch {
    return [];
  }
}

function writeDrafts(scope: string, drafts: SavedBoardDraft[], storage?: StorageLike | null): void {
  const st = resolveStorage(storage);
  if (!st) return;
  try {
    st.setItem(
      buildBoardDraftStorageKey(scope),
      JSON.stringify(drafts.slice(0, MAX_SAVED_BOARD_DRAFTS))
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Inserts or updates a saved board post draft and returns the persisted draft + updated list.
 * Rejects completely empty drafts (blank title and blank body).
 */
export function saveBoardDraft(params: {
  scope: string;
  draftId?: string | null;
  board: string;
  title: string;
  body: string;
  courseTag?: string;
  embedUrl?: string;
  anon: boolean;
  nowMs?: number;
  storage?: StorageLike | null;
}): { saved: SavedBoardDraft | null; drafts: SavedBoardDraft[] } {
  const existing = listSavedBoardDrafts(params.scope, params.storage);
  const cleanTitle = params.title.trim();
  const cleanBody = params.body.trim();
  if (!cleanTitle && !cleanBody) {
    return { saved: null, drafts: existing };
  }

  const nowMs = params.nowMs ?? Date.now();
  const id =
    params.draftId && existing.some((d) => d.id === params.draftId)
      ? params.draftId
      : `draft_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  const saved: SavedBoardDraft = {
    id,
    board: params.board,
    title: params.title,
    body: params.body,
    courseTag: params.courseTag ?? '',
    embedUrl: params.embedUrl ?? '',
    anon: Boolean(params.anon),
    updatedAtMs: nowMs,
  };

  const next = [saved, ...existing.filter((d) => d.id !== id)].slice(0, MAX_SAVED_BOARD_DRAFTS);
  writeDrafts(params.scope, next, params.storage);
  return { saved, drafts: next };
}

export function deleteSavedBoardDraft(
  scope: string,
  draftId: string,
  storage?: StorageLike | null
): SavedBoardDraft[] {
  const existing = listSavedBoardDrafts(scope, storage);
  const next = existing.filter((d) => d.id !== draftId);
  writeDrafts(scope, next, storage);
  return next;
}

export function formatDraftSavedAtLabel(updatedAtMs: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - updatedAtMs) / 1000));
  if (diffSec < 60) return 'たった今';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分前`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}時間前`;
  const d = new Date(updatedAtMs);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
