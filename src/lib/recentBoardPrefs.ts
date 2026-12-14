import { OFFICIAL_BOARDS } from '@/data/constants';
import type { BoardDirectoryItem } from '@/types/komanavi';

const OFFICIAL_BOARD_SET = new Set<string>(OFFICIAL_BOARDS);

export const HIDDEN_OFFICIAL_DIRECTORY_BOARDS = new Set<string>(['落とし物・情報', '運営・要望']);

export const DEFAULT_RECENT_FALLBACK_BOARDS = ['話題', '何でも板', '新入生板', '履修・過去問'] as const;

export function resolveOfficialBoardDirectoryItems(
  boardDirectory: BoardDirectoryItem[],
  includeFleaMarket = true
): BoardDirectoryItem[] {
  const byName = new Map(boardDirectory.map((b) => [b.name.trim(), b]));
  return OFFICIAL_BOARDS
    .filter((name) => !HIDDEN_OFFICIAL_DIRECTORY_BOARDS.has(name) && (includeFleaMarket || name !== 'フリマ・譲ります'))
    .map((name) => byName.get(name) ?? {
      id: `official_${name}`,
      name,
      minor: false,
      fav: false,
    });
}

export function resolveFavoriteBoardItems(
  boardDirectory: BoardDirectoryItem[],
  pinnedNames: string[],
  includeFleaMarket = true,
  maxSlots = 8
): BoardDirectoryItem[] {
  const favs = boardDirectory.filter(
    (b) =>
      b.fav &&
      !HIDDEN_OFFICIAL_DIRECTORY_BOARDS.has(b.name.trim()) &&
      (includeFleaMarket || b.name !== 'フリマ・譲ります')
  );
  const rank = new Map(pinnedNames.map((name, idx) => [name.trim(), idx]));
  return [...favs].sort((a, b) => {
    const ra = rank.get(a.name.trim());
    const rb = rank.get(b.name.trim());
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return 0;
  }).slice(0, maxSlots);
}

export function resolveRecentBoardItems(
  recentNames: string[],
  pinnedNames: string[],
  boardDirectory: BoardDirectoryItem[],
  maxSlots = 10
): BoardDirectoryItem[] {
  const byName = new Map(boardDirectory.map((b) => [b.name.trim(), b]));
  const seen = new Set<string>();
  const resolved: BoardDirectoryItem[] = [];

  const getOrBuildEntry = (rawName: string): BoardDirectoryItem | null => {
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name || seen.has(name)) return null;
    const existing = byName.get(name);
    if (existing) return existing;
    return {
      id: `board_${name}`,
      name,
      minor: !OFFICIAL_BOARD_SET.has(name),
      fav: false,
    };
  };

  for (const name of pinnedNames) {
    const entry = getOrBuildEntry(name);
    if (entry) {
      seen.add(entry.name);
      resolved.push(entry);
    }
  }

  for (const name of recentNames) {
    const entry = getOrBuildEntry(name);
    if (entry) {
      seen.add(entry.name);
      resolved.push(entry);
    }
  }

  return resolved.slice(0, maxSlots);
}

export function recordRecentBoardVisit(
  recentNames: string[],
  boardName: string,
  maxSlots = 10
): string[] {
  return [boardName, ...recentNames.filter((n) => n !== boardName)].slice(0, maxSlots);
}

export function togglePinnedRecentBoard(
  pinnedNames: string[],
  recentNames: string[],
  boardName: string
): { nextPinned: string[]; nextRecent: string[]; pinnedNow: boolean } {
  if (pinnedNames.includes(boardName)) {
    const nextPinned = pinnedNames.filter((n) => n !== boardName);
    const nextRecent = recentNames.includes(boardName)
      ? recentNames
      : [boardName, ...recentNames].slice(0, 10);
    return { nextPinned, nextRecent, pinnedNow: false };
  }
  const nextPinned = [boardName, ...pinnedNames.filter((n) => n !== boardName)];
  return { nextPinned, nextRecent: recentNames, pinnedNow: true };
}

export function removeRecentBoardEntry(
  recentNames: string[],
  pinnedNames: string[],
  boardName: string
): { nextRecent: string[]; nextPinned: string[] } {
  return {
    nextRecent: recentNames.filter((n) => n !== boardName),
    nextPinned: pinnedNames.filter((n) => n !== boardName),
  };
}
